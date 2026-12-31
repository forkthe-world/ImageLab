// Complete Sunmill Guide Builder, Reference Selector, Prompt Composer & Prop Atlas Engine
// ---------------------------------------------------------------------------------------
// Faithful client-side TypeScript port of sprite_creator/backend/app/generator.py.
// Runs 100% locally in Browser + Tauri (using /sprite-forge/template-sunmill/ static assets).

import { flattenStyleBiblePalette, hexToRgb, pickChromaKey } from './oklabPalette'
import {
	computeBodySpineAndFoot,
	cropRgbaRect,
	decodeDataUrlToRgba,
	encodeRgbaToDataUrl,
	type RgbaBuffer
} from './pixelPipeline'
import { blitOverRgba, chooseClosestBlueprintAspect, resizeNearestRgba } from './spriteBlueprint'
import {
	ACTIVE_CROPS,
	CHAR_TIGHT_CROP,
	MEADOW_CLIFF_RECT,
	MEADOW_PATH_OUTER,
	MEADOW_POND_RECT,
	MEADOW_SOIL_OUTER,
	MEADOW_WATER_BRIDGE_RECT,
	recommendedGuideMode,
	WORLD_CATALOG_BY_ID,
	type CatalogItem,
	type CatalogSubSpec,
	type GuideMode,
	type MoodboardAfterHeroesPolicy,
	type WorldAssetSlotState
} from './spriteCatalog'
import {
	extractFenceCompactSourceRgba,
	extractMeadowDecosSourceRgba,
	extractMeadowStonesSourceRgba,
	makeEmptyRgba,
	resizeBilinearRgba,
	sourceOpaqueBoxRgba,
	stripSourceShadowRgba
} from './spriteWorldPipeline'
import type { AspectRatio, ReferenceSlot, StyleBible } from './types'

export const TEMPLATE_BASE_URL = '/sprite-forge/template-sunmill'
export const WORLD_GRID_PAD_PX = 4

export interface WorldGridGeometry {
	mode: 'single' | 'grid'
	w?: number
	h?: number
	cols?: number
	rows?: number
	cellW?: number
	cellH?: number
	pad: number
	transparent: boolean
	seamless?: boolean
	fenceRing?: boolean
	singleBladeCross?: boolean
	cellAnchor?: [number, number]
	maxShift?: number
	npcWalkOnly?: boolean
}

export interface WorldGuideBuildResult {
	guide: RgbaBuffer | null
	aspectRatio: AspectRatio
	targetRoi: [number, number, number, number] | null
	stageLogicalSize: [number, number] | null
}

// --- Static Template RGBA Cache (Browser + Tauri) ---

const templateRgbaCache = new Map<string, Promise<RgbaBuffer>>()

export function getTemplateAssetUrl(relPath: string): string {
	return `${TEMPLATE_BASE_URL}/${relPath.replace(/^\/+/, '')}`
}

export function loadTemplateRgba(relPath: string): Promise<RgbaBuffer> {
	const clean = relPath.replace(/^\/+/, '')
	const existing = templateRgbaCache.get(clean)
	if (existing) return existing
	const promise = decodeDataUrlToRgba(getTemplateAssetUrl(clean)).catch((err) => {
		templateRgbaCache.delete(clean)
		throw err
	})
	templateRgbaCache.set(clean, promise)
	return promise
}

function getSubSpec(item: CatalogItem, subId: string): CatalogSubSpec {
	const sub = item.subSpecs.find((s) => s.subId === subId)
	if (!sub) throw new Error(`Unknown sub-asset "${subId}" for "${item.id}"`)
	return sub
}

function pasteRawRgba(dst: RgbaBuffer, src: RgbaBuffer, dx: number, dy: number): void {
	const ix = Math.round(dx)
	const iy = Math.round(dy)
	for (let y = 0; y < src.height; y++) {
		const ty = iy + y
		if (ty < 0 || ty >= dst.height) continue
		for (let x = 0; x < src.width; x++) {
			const tx = ix + x
			if (tx < 0 || tx >= dst.width) continue
			const sOff = (y * src.width + x) * 4
			const dOff = (ty * dst.width + tx) * 4
			dst.data[dOff] = src.data[sOff]!
			dst.data[dOff + 1] = src.data[sOff + 1]!
			dst.data[dOff + 2] = src.data[sOff + 2]!
			dst.data[dOff + 3] = src.data[sOff + 3]!
		}
	}
}

function extractGridFromSheetRgba(
	sheet: RgbaBuffer,
	fw: number,
	fh: number,
	cropBox: readonly [number, number, number, number] | undefined,
	cols: number,
	rows: number,
	sourceCells: ReadonlyArray<readonly [number, number]> = [],
	targetRows: readonly number[] = [],
	sampleFromCounts: readonly number[] = []
): RgbaBuffer {
	const [x0, y0, x1, y1] = cropBox ?? [0, 0, fw, fh]
	const cw = x1 - x0
	const ch = y1 - y0
	const out = makeEmptyRgba(cols * cw, rows * ch)
	if (sourceCells.length > 0) {
		sourceCells.forEach(([sc, sr], idx) => {
			const gc = idx % cols
			const gr = Math.floor(idx / cols)
			const cell = cropRgbaRect(sheet, sc * fw + x0, sr * fh + y0, sc * fw + x1, sr * fh + y1)
			pasteRawRgba(out, cell, gc * cw, gr * ch)
		})
		return out
	}
	const sheetCols = Math.max(1, Math.floor(sheet.width / fw))
	targetRows.forEach((sr, gr) => {
		const avail = Math.max(
			1,
			Math.min(gr < sampleFromCounts.length ? sampleFromCounts[gr]! : cols, sheetCols)
		)
		for (let gc = 0; gc < cols; gc++) {
			const sc =
				avail >= cols ? (cols > 1 ? Math.round((gc * (avail - 1)) / (cols - 1)) : 0) : gc % avail
			const cell = cropRgbaRect(sheet, sc * fw + x0, sr * fh + y0, sc * fw + x1, sr * fh + y1)
			pasteRawRgba(out, cell, gc * cw, gr * ch)
		}
	})
	return out
}

/** Loads the exact native source template sprite or compact sub-grid for any catalog slot. */
export async function getWorldSourceRgba(
	item: CatalogItem,
	subId: string | null = null
): Promise<RgbaBuffer> {
	if (item.family === 'char_turnaround') {
		const [x0, y0, x1, y1] = CHAR_TIGHT_CROP
		const cw = x1 - x0
		const ch = y1 - y0
		const out = makeEmptyRgba(cw * 3, ch)
		const dirs = ['down', 'side', 'up'] as const
		for (let idx = 0; idx < dirs.length; idx++) {
			const im = await loadTemplateRgba(`player/idle-${dirs[idx]}.png`)
			const cell = cropRgbaRect(im, x0, y0, x1, y1)
			pasteRawRgba(out, cell, idx * cw, 0)
		}
		return out
	}

	if (item.family === 'vfx_strip') {
		const fw = item.frameW ?? 16
		const fh = item.frameH ?? 16
		const out = makeEmptyRgba(fw * item.outputs.length, fh)
		for (let idx = 0; idx < item.outputs.length; idx++) {
			const im = await loadTemplateRgba(item.outputs[idx]!)
			pasteRawRgba(out, im, idx * fw, 0)
		}
		return out
	}

	const base = await loadTemplateRgba(item.outputs[0]!)

	if (item.family === 'terrain_meadow' && subId) {
		if (subId === 'grass') return cropRgbaRect(base, 80, 0, 96, 16)
		if (subId === 'path') {
			return cropRgbaRect(
				base,
				MEADOW_PATH_OUTER[0],
				MEADOW_PATH_OUTER[1],
				MEADOW_PATH_OUTER[0] + 48,
				MEADOW_PATH_OUTER[1] + 48
			)
		}
		if (subId === 'soil') {
			return cropRgbaRect(
				base,
				MEADOW_SOIL_OUTER[0],
				MEADOW_SOIL_OUTER[1],
				MEADOW_SOIL_OUTER[0] + 48,
				MEADOW_SOIL_OUTER[1] + 48
			)
		}
		if (subId === 'pond') {
			const [px, py, pw, ph] = MEADOW_POND_RECT
			return cropRgbaRect(base, px, py, px + pw, py + ph)
		}
		if (subId === 'decos') return extractMeadowDecosSourceRgba(base)
		if (subId === 'cliffs') {
			const [cx, cy, cw, ch] = MEADOW_CLIFF_RECT
			return cropRgbaRect(base, cx, cy, cx + cw, cy + ch)
		}
		if (subId === 'stones') return extractMeadowStonesSourceRgba(base)
		if (subId === 'water_bridge') {
			const [wx, wy, ww, wh] = MEADOW_WATER_BRIDGE_RECT
			return cropRgbaRect(base, wx, wy, wx + ww, wy + wh)
		}
	}

	if (item.family === 'npc_sheet' && subId) {
		const sub = getSubSpec(item, subId)
		return extractGridFromSheetRgba(
			base,
			item.frameW ?? 59,
			item.frameH ?? 49,
			sub.cropBox,
			sub.cols,
			sub.rows,
			sub.sourceCells,
			sub.targetRows
		)
	}

	if (item.family === 'animal_sheet' && subId) {
		const sub = getSubSpec(item, subId)
		return extractGridFromSheetRgba(
			base,
			item.frameW ?? 33,
			item.frameH ?? 26,
			sub.cropBox,
			sub.cols,
			sub.rows,
			sub.sourceCells,
			sub.targetRows,
			sub.loopToCounts
		)
	}

	return base
}

export async function getCropsCompactSourceRgba(): Promise<RgbaBuffer> {
	const base = await loadTemplateRgba('farm/crops.png')
	const out = makeEmptyRgba(16 * 4, 16 * ACTIVE_CROPS.length)
	ACTIVE_CROPS.forEach((crop, r) => {
		const strip = cropRgbaRect(
			base,
			crop.baseCol * 16,
			crop.row * 16,
			(crop.baseCol + 4) * 16,
			(crop.row + 1) * 16
		)
		pasteRawRgba(out, strip, 0, r * 16)
	})
	return out
}

export async function getPlayerCompactSourceRgba(item: CatalogItem): Promise<RgbaBuffer> {
	const base = await loadTemplateRgba(item.outputs[0]!)
	const fw = item.frameW ?? 59
	const fh = item.frameH ?? 49
	const [x0, y0, x1, y1] = item.cropBox ?? [0, 0, fw, fh]
	const cw = x1 - x0
	const ch = y1 - y0
	const frames =
		item.activeFrames.length > 0
			? item.activeFrames
			: Array.from({ length: item.frameCount ?? 4 }, (_, i) => i)
	const out = makeEmptyRgba(cw * frames.length, ch)
	frames.forEach((fc, idx) => {
		const cell = cropRgbaRect(base, fc * fw + x0, y0, fc * fw + x1, y1)
		pasteRawRgba(out, cell, idx * cw, 0)
	})
	return out
}

export function computeWorldGridGeometry(
	item: CatalogItem,
	subId: string | null = null,
	guideMode: GuideMode | null = null,
	npcWalkOnly = false
): WorldGridGeometry {
	if (item.family === 'terrain_meadow' && subId) {
		const sub = getSubSpec(item, subId)
		if (sub.kind === 'deco_grid') {
			return {
				mode: 'grid',
				cols: sub.cols,
				rows: sub.rows,
				cellW: sub.cellW,
				cellH: sub.cellH,
				pad: WORLD_GRID_PAD_PX,
				transparent: true
			}
		}
		return {
			mode: 'single',
			w: sub.width,
			h: sub.height,
			pad: 0,
			transparent: sub.hasTransparentBg,
			seamless: sub.kind === 'tile_seamless'
		}
	}

	if (item.family === 'terrain_fence') {
		if (guideMode === 'blueprint') {
			return {
				mode: 'single',
				w: 64,
				h: 64,
				pad: 0,
				transparent: true,
				seamless: false,
				fenceRing: true
			}
		}
		return {
			mode: 'grid',
			cols: 2,
			rows: 4,
			cellW: 16,
			cellH: 16,
			pad: WORLD_GRID_PAD_PX,
			transparent: true
		}
	}

	if (item.family === 'crops_sheet') {
		return {
			mode: 'grid',
			cols: 4,
			rows: ACTIVE_CROPS.length,
			cellW: 16,
			cellH: 16,
			pad: WORLD_GRID_PAD_PX,
			transparent: true
		}
	}

	if (item.family === 'vfx_strip') {
		return {
			mode: 'grid',
			cols: item.outputs.length,
			rows: 1,
			cellW: item.frameW ?? 16,
			cellH: item.frameH ?? 16,
			pad: WORLD_GRID_PAD_PX,
			transparent: true
		}
	}

	if (item.family === 'char_turnaround') {
		return {
			mode: 'grid',
			cols: 3,
			rows: 1,
			cellW: 29,
			cellH: 38,
			pad: WORLD_GRID_PAD_PX,
			transparent: true,
			cellAnchor: [14, 35],
			maxShift: 4
		}
	}

	if (item.family === 'player_strip') {
		const [x0, y0, x1, y1] = item.cropBox ?? CHAR_TIGHT_CROP
		const frames =
			item.activeFrames.length > 0
				? item.activeFrames
				: Array.from({ length: item.frameCount ?? 4 }, (_, i) => i)
		const isAction = x1 - x0 > 35
		return {
			mode: 'grid',
			cols: frames.length,
			rows: 1,
			cellW: x1 - x0,
			cellH: y1 - y0,
			pad: WORLD_GRID_PAD_PX,
			transparent: true,
			cellAnchor: [(item.anchorX ?? 29) - x0, (item.anchorY ?? 35) - y0],
			maxShift: isAction ? 8 : 4
		}
	}

	if ((item.family === 'npc_sheet' || item.family === 'animal_sheet') && subId) {
		const sub = getSubSpec(item, subId)
		const [x0, y0] = sub.cropBox ?? [0, 0, item.frameW ?? 33, item.frameH ?? 26]
		const walkOnly = Boolean(
			npcWalkOnly &&
			item.family === 'npc_sheet' &&
			(subId === 'down' || subId === 'up' || subId === 'side')
		)
		return {
			mode: 'grid',
			cols: sub.cols,
			rows: walkOnly ? 1 : sub.rows,
			cellW: sub.cellW,
			cellH: sub.cellH,
			pad: WORLD_GRID_PAD_PX,
			transparent: true,
			cellAnchor: [(item.anchorX ?? 16) - x0, (item.anchorY ?? 22) - y0],
			maxShift: 4,
			npcWalkOnly: walkOnly
		}
	}

	if (item.singleBladeCross && guideMode !== 'retexture') {
		return {
			mode: 'single',
			w: 22,
			h: 52,
			pad: 0,
			transparent: true,
			seamless: false,
			singleBladeCross: true
		}
	}

	return {
		mode: 'single',
		w: item.width,
		h: item.height,
		pad: 0,
		transparent: true,
		seamless: false
	}
}

export function resolveWorldGuideMode(
	item: CatalogItem,
	state: WorldAssetSlotState | undefined,
	subId: string | null,
	defaultGuideMode: GuideMode,
	override?: GuideMode | null
): GuideMode {
	if (override) return override
	if (state?.guideMode) return state.guideMode
	if (defaultGuideMode === 'retexture') return 'retexture'
	if (defaultGuideMode === 'silhouette') return 'silhouette'
	return recommendedGuideMode(item, subId)
}

// --- Pure RGBA Drawing Primitives for Blueprint & Silhouette Guides ---

function makeSolidRgbBuffer(
	width: number,
	height: number,
	rgb: readonly [number, number, number]
): RgbaBuffer {
	const data = new Uint8ClampedArray(width * height * 4)
	for (let i = 0; i < data.length; i += 4) {
		data[i] = rgb[0]
		data[i + 1] = rgb[1]
		data[i + 2] = rgb[2]
		data[i + 3] = 255
	}
	return { width, height, data }
}

function guideLineRgb(bg: readonly [number, number, number]): [number, number, number] {
	const lum = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2]
	return lum > 105 ? [25, 10, 30] : [245, 245, 245]
}

function rampMidRgb(
	bible: StyleBible | undefined | null,
	names: readonly string[],
	fallbackHex: string
): [number, number, number] {
	if (bible) {
		for (const target of names) {
			const found = bible.paletteRamps.find(
				(r) => r.name.toLowerCase() === target && r.colors.length > 0
			)
			if (found) {
				const mid = found.colors[Math.floor(found.colors.length / 2)]!
				return hexToRgb(mid)
			}
		}
	}
	return hexToRgb(fallbackHex)
}

function drawHLine(
	buf: RgbaBuffer,
	x0: number,
	x1: number,
	y: number,
	rgb: readonly [number, number, number],
	thickness = 2,
	dash = 0,
	gap = 0
): void {
	const ix0 = Math.max(0, Math.round(x0))
	const ix1 = Math.min(buf.width, Math.round(x1))
	const period = dash > 0 ? dash + gap : 0
	for (let dy = 0; dy < thickness; dy++) {
		const py = Math.round(y) + dy
		if (py < 0 || py >= buf.height) continue
		for (let x = ix0; x < ix1; x++) {
			if (period > 0 && (x - ix0) % period >= dash) continue
			const off = (py * buf.width + x) * 4
			buf.data[off] = rgb[0]
			buf.data[off + 1] = rgb[1]
			buf.data[off + 2] = rgb[2]
			buf.data[off + 3] = 255
		}
	}
}

function drawVLine(
	buf: RgbaBuffer,
	x: number,
	y0: number,
	y1: number,
	rgb: readonly [number, number, number],
	thickness = 2,
	dash = 0,
	gap = 0
): void {
	const iy0 = Math.max(0, Math.round(y0))
	const iy1 = Math.min(buf.height, Math.round(y1))
	const period = dash > 0 ? dash + gap : 0
	for (let dx = 0; dx < thickness; dx++) {
		const px = Math.round(x) + dx
		if (px < 0 || px >= buf.width) continue
		for (let y = iy0; y < iy1; y++) {
			if (period > 0 && (y - iy0) % period >= dash) continue
			const off = (y * buf.width + px) * 4
			buf.data[off] = rgb[0]
			buf.data[off + 1] = rgb[1]
			buf.data[off + 2] = rgb[2]
			buf.data[off + 3] = 255
		}
	}
}

function drawDashedRectRgba(
	buf: RgbaBuffer,
	x0: number,
	y0: number,
	x1: number,
	y1: number,
	rgb: readonly [number, number, number],
	width = 2,
	dash = 12,
	gap = 10
): void {
	if (x1 <= x0 || y1 <= y0) return
	drawHLine(buf, x0, x1, y0, rgb, width, dash, gap)
	drawHLine(buf, x0, x1, y1 - width, rgb, width, dash, gap)
	drawVLine(buf, x0, y0, y1, rgb, width, dash, gap)
	drawVLine(buf, x1 - width, y0, y1, rgb, width, dash, gap)
}

function fillRoundedRectRgba(
	buf: RgbaBuffer,
	x0: number,
	y0: number,
	x1: number,
	y1: number,
	radius: number,
	fillRgb: readonly [number, number, number] | null,
	outlineRgb: readonly [number, number, number] | null = null,
	outlineWidth = 2
): void {
	const ix0 = Math.max(0, Math.floor(x0))
	const iy0 = Math.max(0, Math.floor(y0))
	const ix1 = Math.min(buf.width, Math.ceil(x1))
	const iy1 = Math.min(buf.height, Math.ceil(y1))
	const w = x1 - x0
	const h = y1 - y0
	const r = Math.max(0, Math.min(radius, w * 0.5, h * 0.5))
	const rIn = Math.max(0, r - outlineWidth)

	for (let y = iy0; y < iy1; y++) {
		const py = y + 0.5
		const dyOut = Math.max(0, Math.max(y0 + r - py, py - (y1 - r)))
		const dyIn = Math.max(0, Math.max(y0 + outlineWidth + rIn - py, py - (y1 - outlineWidth - rIn)))
		for (let x = ix0; x < ix1; x++) {
			const px = x + 0.5
			const dxOut = Math.max(0, Math.max(x0 + r - px, px - (x1 - r)))
			if (dxOut * dxOut + dyOut * dyOut > r * r) continue
			const dxIn = Math.max(
				0,
				Math.max(x0 + outlineWidth + rIn - px, px - (x1 - outlineWidth - rIn))
			)
			const insideInner =
				px >= x0 + outlineWidth &&
				px <= x1 - outlineWidth &&
				py >= y0 + outlineWidth &&
				py <= y1 - outlineWidth &&
				dxIn * dxIn + dyIn * dyIn <= rIn * rIn

			const col = !insideInner && outlineRgb ? outlineRgb : fillRgb
			if (!col) continue
			const off = (y * buf.width + x) * 4
			buf.data[off] = col[0]
			buf.data[off + 1] = col[1]
			buf.data[off + 2] = col[2]
			buf.data[off + 3] = 255
		}
	}
}

/** Deterministic PRNG (Mulberry32) so path cobblestone guides are reproducible. */
function mulberry32(seed: number): () => number {
	let a = seed >>> 0
	return () => {
		a = (a + 0x6d2b79f5) >>> 0
		let t = Math.imul(a ^ (a >>> 15), 1 | a)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

/** Converts a template sprite into a neutral top-light/bottom-dark soft silhouette mass. */
export function toSoftSilhouetteRgba(img: RgbaBuffer): RgbaBuffer {
	const stripped = stripSourceShadowRgba(img, 180)
	const { width: w, height: h, data } = stripped
	let yMin = h
	let yMax = -1
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			if (data[(y * w + x) * 4 + 3]! >= 128) {
				if (y < yMin) yMin = y
				if (y > yMax) yMax = y
			}
		}
	}
	const out = makeEmptyRgba(w, h)
	if (yMax < yMin) return out
	const span = Math.max(1, yMax - yMin)
	for (let y = 0; y < h; y++) {
		const t = Math.max(0, Math.min(1, (y - yMin) / span))
		const val = Math.round(205 - t * 90)
		for (let x = 0; x < w; x++) {
			const off = (y * w + x) * 4
			if (data[off + 3]! >= 128) {
				out.data[off] = val
				out.data[off + 1] = val
				out.data[off + 2] = val
				out.data[off + 3] = 255
			}
		}
	}
	// Slight 3x3 box soften via bilinear round-trip to strip pixel-art micro-contours
	const up = resizeBilinearRgba(out, w * 2, h * 2)
	return resizeBilinearRgba(up, w, h)
}

function buildPaddedGridRgba(
	compact: RgbaBuffer,
	cols: number,
	rows: number,
	cellW: number,
	cellH: number,
	bgRgb: readonly [number, number, number],
	padPx = WORLD_GRID_PAD_PX
): RgbaBuffer {
	const lw = cols * cellW + (cols + 1) * padPx
	const lh = rows * cellH + (rows + 1) * padPx
	const canvas = makeSolidRgbBuffer(lw, lh, bgRgb)
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const cell = cropRgbaRect(compact, c * cellW, r * cellH, (c + 1) * cellW, (r + 1) * cellH)
			blitOverRgba(canvas, cell, (c + 1) * padPx + c * cellW, (r + 1) * padPx + r * cellH)
		}
	}
	return canvas
}

function letterboxUpscaledRgba(
	upscaled: RgbaBuffer,
	bgRgb: readonly [number, number, number],
	pad: boolean
): { canvas: RgbaBuffer; aspectRatio: AspectRatio; ox: number; oy: number } {
	const chosen = chooseClosestBlueprintAspect(upscaled.width, upscaled.height)
	const curRatio = upscaled.width / Math.max(1, upscaled.height)
	if (!pad || Math.abs(curRatio - chosen.ratio) / chosen.ratio < 0.008) {
		return { canvas: upscaled, aspectRatio: chosen.label, ox: 0, oy: 0 }
	}
	const cw = curRatio < chosen.ratio ? Math.round(upscaled.height * chosen.ratio) : upscaled.width
	const ch = curRatio < chosen.ratio ? upscaled.height : Math.round(upscaled.width / chosen.ratio)
	const canvas = makeSolidRgbBuffer(cw, ch, bgRgb)
	const ox = Math.floor((cw - upscaled.width) / 2)
	const oy = Math.floor((ch - upscaled.height) / 2)
	blitOverRgba(canvas, upscaled, ox, oy)
	return { canvas, aspectRatio: chosen.label, ox, oy }
}

function upscaleAndLetterboxRgba(
	logical: RgbaBuffer,
	bgRgb: readonly [number, number, number],
	hasTransparentBg: boolean,
	targetLongEdge = 768
): { canvas: RgbaBuffer; aspectRatio: AspectRatio } {
	const scale = Math.max(
		2,
		Math.min(32, Math.round(targetLongEdge / Math.max(logical.width, logical.height)))
	)
	let flat: RgbaBuffer
	if (hasTransparentBg) {
		flat = makeSolidRgbBuffer(logical.width, logical.height, bgRgb)
		blitOverRgba(flat, logical, 0, 0)
	} else {
		flat = logical
	}
	const up = resizeNearestRgba(flat, logical.width * scale, logical.height * scale)
	const { canvas, aspectRatio } = letterboxUpscaledRgba(up, bgRgb, hasTransparentBg)
	return { canvas, aspectRatio }
}

// --- Turnaround Row Anchors & Target Heights ---

export interface TurnaroundDirSpec {
	turnItemId: string
	turnSubId: string | null
	dirs: Array<[number, string]>
	viewW: number
	viewH: number
	turnAnchorY: number
}

export function getTurnaroundDirectionSpec(
	item: CatalogItem,
	subId: string | null,
	npcWalkOnly = false
): TurnaroundDirSpec | null {
	if (item.family === 'player_strip') {
		const dir: [number, string] = item.id.endsWith('-side')
			? [1, 'SIDE PROFILE facing right']
			: item.id.endsWith('-up')
				? [2, 'BACK facing up']
				: [0, 'FRONT facing down']
		return {
			turnItemId: 'player--turnaround',
			turnSubId: null,
			dirs: [dir],
			viewW: 29,
			viewH: 38,
			turnAnchorY: 35
		}
	}
	if (item.family === 'npc_sheet' && (subId === 'down' || subId === 'up' || subId === 'side')) {
		const d: [number, string] =
			subId === 'up'
				? [1, 'BACK facing up']
				: subId === 'side'
					? [2, 'SIDE PROFILE facing right']
					: [0, 'FRONT facing down']
		return {
			turnItemId: item.id,
			turnSubId: 'turnaround',
			dirs: npcWalkOnly ? [d] : [d, d],
			viewW: 29,
			viewH: 38,
			turnAnchorY: 35
		}
	}
	if (
		item.family === 'animal_sheet' &&
		(subId === 'idle' || subId === 'walk' || subId === 'eat' || subId === 'sit')
	) {
		const tSub = getSubSpec(item, 'turnaround')
		const y0 = tSub.cropBox ? tSub.cropBox[1] : 0
		return {
			turnItemId: item.id,
			turnSubId: 'turnaround',
			dirs: [
				[0, 'SIDE PROFILE facing right'],
				[1, 'FRONT facing down'],
				[2, 'BACK facing up']
			],
			viewW: tSub.cellW,
			viewH: tSub.cellH,
			turnAnchorY: (item.anchorY ?? 22) - y0
		}
	}
	return null
}

export type ProcessedRgbaResolver = (
	itemId: string,
	subId?: string | null
) => Promise<RgbaBuffer | null>

export async function getTurnaroundRowAnchorsRgba(
	item: CatalogItem,
	subId: string | null,
	resolveProcessed: ProcessedRgbaResolver,
	npcWalkOnly = false
): Promise<Array<{ img: RgbaBuffer; turnAnchorY: number; dirLabel: string }> | null> {
	const spec = getTurnaroundDirectionSpec(item, subId, npcWalkOnly)
	if (!spec) return null
	const rawSheet = await resolveProcessed(spec.turnItemId, spec.turnSubId)
	if (!rawSheet) return null
	const sheet = stripSourceShadowRgba(rawSheet, 180)
	const out: Array<{ img: RgbaBuffer; turnAnchorY: number; dirLabel: string }> = []
	for (const [colIdx, dirLabel] of spec.dirs) {
		const x0 = colIdx * spec.viewW
		if (x0 + spec.viewW > sheet.width || spec.viewH > sheet.height) return null
		out.push({
			img: cropRgbaRect(sheet, x0, 0, x0 + spec.viewW, spec.viewH),
			turnAnchorY: spec.turnAnchorY,
			dirLabel
		})
	}
	return out
}

export async function computeAnimRowTargetHeights(
	item: CatalogItem,
	subId: string | null,
	geom: WorldGridGeometry,
	resolveProcessed: ProcessedRgbaResolver
): Promise<number[] | null> {
	const npcWalkOnly = Boolean(geom.npcWalkOnly)
	const spec = getTurnaroundDirectionSpec(item, subId, npcWalkOnly)
	const rowAnchors = await getTurnaroundRowAnchorsRgba(item, subId, resolveProcessed, npcWalkOnly)
	if (!spec || !rowAnchors) return null
	const turnItem = WORLD_CATALOG_BY_ID[spec.turnItemId]
	if (!turnItem) return null
	const srcTurnSheet = await getWorldSourceRgba(turnItem, spec.turnSubId)
	const srcAnimCompact =
		item.family === 'player_strip'
			? await getPlayerCompactSourceRgba(item)
			: await getWorldSourceRgba(item, subId)

	const cols = geom.cols ?? 1
	const rows = geom.rows ?? 1
	const cw = geom.cellW ?? 29
	const ch = geom.cellH ?? 38

	const targets: number[] = []
	for (let r = 0; r < rows; r++) {
		const turnH = Math.max(6, computeBodySpineAndFoot(rowAnchors[r]!.img).coreHeight)
		const colIdx = spec.dirs[r]![0]
		const srcTurnCell = cropRgbaRect(
			srcTurnSheet,
			colIdx * spec.viewW,
			0,
			(colIdx + 1) * spec.viewW,
			spec.viewH
		)
		const srcTurnH = Math.max(
			6,
			computeBodySpineAndFoot(stripSourceShadowRgba(srcTurnCell, 180)).coreHeight
		)
		const srcR = npcWalkOnly && r === 0 ? 1 : r
		const hs: number[] = []
		for (let c = 0; c < cols; c++) {
			const cell = cropRgbaRect(srcAnimCompact, c * cw, srcR * ch, (c + 1) * cw, (srcR + 1) * ch)
			const stripped = stripSourceShadowRgba(cell, 180)
			const sp = computeBodySpineAndFoot(stripped)
			if (sp.coreHeight > 1) hs.push(sp.coreHeight)
		}
		hs.sort((a, b) => a - b)
		const isWideAction = item.family === 'player_strip' && cw > 35
		const pct = isWideAction ? 50 : 75
		const pctIdx = hs.length > 0 ? Math.floor(((hs.length - 1) * pct) / 100) : 0
		const srcAnimH = hs.length > 0 ? hs[pctIdx]! : srcTurnH
		const rawRatio = srcAnimH / Math.max(1, srcTurnH)
		const ratio = isWideAction
			? Math.max(0.94, Math.min(1.06, rawRatio))
			: Math.max(0.88, Math.min(1.12, rawRatio))
		targets.push(Number(Math.max(8, Math.min(ch - 2, turnH * ratio)).toFixed(2)))
	}
	return targets
}

// --- Co-Scaled Anchor Selection & Guide Builders ---

async function pickScaleAnchorRgba(
	item: CatalogItem,
	subId: string | null,
	resolveProcessed: ProcessedRgbaResolver
): Promise<{ img: RgbaBuffer; desc: string } | null> {
	if (item.isOverlay) return null
	const loadReady = async (aid: string, sid?: string | null) => {
		const buf = await resolveProcessed(aid, sid ?? null)
		return buf ? stripSourceShadowRgba(buf, 180) : null
	}

	const isTurnaround =
		item.family === 'char_turnaround' ||
		((item.family === 'npc_sheet' || item.family === 'animal_sheet') && subId === 'turnaround')

	if (isTurnaround) {
		const cab = await loadReady('structures--cabin')
		if (cab) {
			const cx0 = Math.max(0, Math.floor((cab.width - 64) / 2))
			const cy0 = Math.max(0, cab.height - 56)
			return {
				img: cropRgbaRect(cab, cx0, cy0, Math.min(cab.width, cx0 + 64), cab.height),
				desc: 'cabin door facade'
			}
		}
		const oak = await loadReady('props--tree-oak')
		if (oak) return { img: oak, desc: 'hero oak tree' }
		return null
	}

	if (item.id === 'structures--cabin') {
		const g = await resolveProcessed('tiles--meadow', 'grass')
		if (g) {
			const tile = cropRgbaRect(g, 0, 0, Math.min(32, g.width), Math.min(32, g.height))
			const stage = makeEmptyRgba(32, 40)
			blitOverRgba(stage, tile, 0, 8)
			fillRoundedRectRgba(stage, 10, 14, 22, 36, 4, [32, 34, 42])
			return { img: stage, desc: '2x2 grass floor + 16px villager height marker' }
		}
		return null
	}

	if (item.id === 'props--tree-oak') {
		const cab = await loadReady('structures--cabin')
		if (cab) return { img: cab, desc: 'hero cabin' }
		return null
	}

	if (item.family === 'static_prop' && Math.max(item.width, item.height) <= 32) {
		const turn = await loadReady('player--turnaround')
		if (turn && turn.width >= 29) {
			return {
				img: cropRgbaRect(turn, 0, 0, Math.min(29, turn.width), turn.height),
				desc: 'hero player front view (29x38)'
			}
		}
		for (const [midId, desc] of [
			['props--bush', 'shrub prop'],
			['props--campfire', 'campfire prop'],
			['props--hay-square', 'hay bale prop']
		] as const) {
			if (midId !== item.id) {
				const mid = await loadReady(midId)
				if (mid) return { img: mid, desc }
			}
		}
	}

	if (item.family === 'static_structure' || item.family === 'static_prop') {
		const oak = await loadReady('props--tree-oak')
		const cab = await loadReady('structures--cabin')
		if (oak && cab) {
			return Math.abs(item.height - oak.height) <= Math.abs(item.height - cab.height)
				? { img: oak, desc: 'hero oak tree' }
				: { img: cab, desc: 'hero cabin' }
		}
		if (oak) return { img: oak, desc: 'hero oak tree' }
		if (cab) return { img: cab, desc: 'hero cabin' }
	}

	return null
}

async function buildCoscaledBlueprintRgba(
	item: CatalogItem,
	subId: string | null,
	chromaHex: string,
	resolveProcessed: ProcessedRgbaResolver
): Promise<WorldGuideBuildResult | null> {
	const anchor = await pickScaleAnchorRgba(item, subId, resolveProcessed)
	if (!anchor) return null

	const bgRgb = hexToRgb(chromaHex)
	const lineRgb = guideLineRgb(bgRgb)
	const geom = computeWorldGridGeometry(item, subId, 'blueprint')

	const targetW =
		geom.mode === 'single'
			? (geom.w ?? item.width)
			: (geom.cols ?? 1) * (geom.cellW ?? 16) + ((geom.cols ?? 1) + 1) * geom.pad
	const targetH =
		geom.mode === 'single'
			? (geom.h ?? item.height)
			: (geom.rows ?? 1) * (geom.cellH ?? 16) + ((geom.rows ?? 1) + 1) * geom.pad

	const aw = anchor.img.width
	const ah = anchor.img.height
	const padOuter = 6
	const gutter = 14
	const stageH = Math.max(ah, targetH) + padOuter * 2
	const rawLogicalW = padOuter * 2 + aw + gutter + targetW
	const logicalW = Math.max(128, rawLogicalW)
	const logicalH = stageH
	const baselineY = logicalH - padOuter

	const scale = Math.max(2, Math.min(16, Math.round(896 / Math.max(logicalW, logicalH))))
	const stage = makeSolidRgbBuffer(logicalW * scale, logicalH * scale, bgRgb)

	const anchorUp = resizeNearestRgba(anchor.img, aw * scale, ah * scale)
	blitOverRgba(stage, anchorUp, padOuter * scale, (baselineY - ah) * scale)

	const tx0L = padOuter + aw + gutter
	const ty0L = baselineY - targetH
	const { canvas, aspectRatio, ox, oy } = letterboxUpscaledRgba(stage, bgRgb, true)
	const tx0 = ox + tx0L * scale
	const ty0 = oy + ty0L * scale

	if (geom.mode === 'single') {
		const src = await getWorldSourceRgba(item, subId)
		const [x0, y0, x1, y1] = sourceOpaqueBoxRgba(src)
		const bx0 = tx0 + Math.max(2, Math.round(x0 * scale))
		const by0 = ty0 + Math.max(2, Math.round(y0 * scale))
		const bx1 = tx0 + Math.min(targetW * scale - 2, Math.round((x1 + 1) * scale))
		const by1 = ty0 + Math.min(targetH * scale - 2, Math.round((y1 + 1) * scale))
		drawDashedRectRgba(canvas, bx0, by0, bx1, by1, lineRgb, 2, 12, 8)
		drawHLine(canvas, bx0, bx1, by1 - 2, lineRgb, 3)
		if (item.id === 'structures--shop') {
			drawDashedRectRgba(
				canvas,
				tx0 + Math.round(12 * scale),
				ty0 + Math.round(20 * scale),
				tx0 + Math.round(39 * scale),
				ty0 + Math.round(36 * scale),
				[0, 240, 255],
				2,
				6,
				6
			)
		}
	} else {
		const cols = geom.cols ?? 1
		const rows = geom.rows ?? 1
		const cw = geom.cellW ?? 29
		const ch = geom.cellH ?? 38
		const padG = geom.pad
		const srcCompact = await getWorldSourceRgba(item, subId)
		const isTurnaround = item.family === 'char_turnaround' || subId === 'turnaround'
		const tint: [number, number, number] = [
			Math.round(bgRgb[0] * 0.72 + lineRgb[0] * 0.28),
			Math.round(bgRgb[1] * 0.72 + lineRgb[1] * 0.28),
			Math.round(bgRgb[2] * 0.72 + lineRgb[2] * 0.28)
		]

		for (let r = 0; r < rows; r++) {
			for (let c = 0; c < cols; c++) {
				const px0 = tx0 + ((c + 1) * padG + c * cw) * scale
				const py0 = ty0 + ((r + 1) * padG + r * ch) * scale
				const px1 = px0 + cw * scale
				const py1 = py0 + ch * scale
				if (isTurnaround) {
					const cell = cropRgbaRect(srcCompact, c * cw, r * ch, (c + 1) * cw, (r + 1) * ch)
					const [sx0, sy0, sx1, sy1] = sourceOpaqueBoxRgba(cell)
					const cx0 = px0 + Math.round(sx0 * scale)
					const cy0 = py0 + Math.round(sy0 * scale)
					const cx1 = px0 + Math.round((sx1 + 1) * scale)
					const cy1 = py0 + Math.round((sy1 + 1) * scale)
					fillRoundedRectRgba(
						canvas,
						cx0,
						cy0,
						cx1,
						cy1,
						Math.max(10, Math.floor((cx1 - cx0) / 2)),
						null,
						tint,
						3
					)
					drawHLine(canvas, cx0, cx1, cy1 - 2, lineRgb, 3)
				} else {
					drawDashedRectRgba(canvas, px0 + 2, py0 + 2, px1 - 2, py1 - 2, lineRgb, 2, 10, 8)
				}
			}
		}
	}

	return {
		guide: canvas,
		aspectRatio,
		targetRoi: [
			Number((tx0L / logicalW).toFixed(4)),
			Number((ty0L / logicalH).toFixed(4)),
			Number(((tx0L + targetW) / logicalW).toFixed(4)),
			Number(((ty0L + targetH) / logicalH).toFixed(4))
		],
		stageLogicalSize: [logicalW, logicalH]
	}
}

async function buildTurnaroundAnchoredAnimGuideRgba(
	item: CatalogItem,
	subId: string | null,
	compactSoft: RgbaBuffer,
	geom: WorldGridGeometry,
	chromaHex: string,
	resolveProcessed: ProcessedRgbaResolver
): Promise<WorldGuideBuildResult | null> {
	const rowAnchors = await getTurnaroundRowAnchorsRgba(
		item,
		subId,
		resolveProcessed,
		Boolean(geom.npcWalkOnly)
	)
	const cols = geom.cols ?? 1
	const rows = geom.rows ?? 1
	const cw = geom.cellW ?? 29
	const ch = geom.cellH ?? 38
	const padG = geom.pad
	if (!rowAnchors || rowAnchors.length !== rows) return null

	const bgRgb = hexToRgb(chromaHex)
	const lineRgb = guideLineRgb(bgRgb)
	const targetW = cols * cw + (cols + 1) * padG
	const targetH = rows * ch + (rows + 1) * padG
	const aw = Math.max(...rowAnchors.map((a) => a.img.width))
	const padOuter = 4
	const gutter = 12
	const logicalW = padOuter * 2 + aw + gutter + targetW
	const logicalH = padOuter * 2 + targetH
	const scale = Math.max(2, Math.min(16, Math.round(960 / Math.max(logicalW, logicalH))))
	const stage = makeSolidRgbBuffer(logicalW * scale, logicalH * scale, bgRgb)

	const tx0L = padOuter + aw + gutter
	const ty0L = padOuter
	const cellAy = geom.cellAnchor ? geom.cellAnchor[1] : ch - 3

	for (let r = 0; r < rows; r++) {
		const { img: anchorImg, turnAnchorY } = rowAnchors[r]!
		const cellLy0 = ty0L + (r + 1) * padG + r * ch
		const ay0L = Math.max(0, Math.min(logicalH - anchorImg.height, cellLy0 + cellAy - turnAnchorY))
		const ax0L = padOuter + Math.floor((aw - anchorImg.width) / 2)
		const anchorUp = resizeNearestRgba(anchorImg, anchorImg.width * scale, anchorImg.height * scale)
		blitOverRgba(stage, anchorUp, ax0L * scale, ay0L * scale)

		for (let c = 0; c < cols; c++) {
			const cellSoft = cropRgbaRect(compactSoft, c * cw, r * ch, (c + 1) * cw, (r + 1) * ch)
			const cellUp = resizeNearestRgba(cellSoft, cw * scale, ch * scale)
			blitOverRgba(stage, cellUp, (tx0L + (c + 1) * padG + c * cw) * scale, cellLy0 * scale)
		}
	}

	const { canvas, aspectRatio, ox, oy } = letterboxUpscaledRgba(stage, bgRgb, true)
	const tx0 = ox + tx0L * scale
	const ty0 = oy + ty0L * scale
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const px0 = tx0 + ((c + 1) * padG + c * cw) * scale
			const py0 = ty0 + ((r + 1) * padG + r * ch) * scale
			const px1 = px0 + cw * scale
			const py1 = py0 + ch * scale
			drawDashedRectRgba(canvas, px0 + 1, py0 + 1, px1 - 1, py1 - 1, lineRgb, 1, 8, 8)
			const fy = py0 + Math.round((cellAy + 1) * scale)
			drawHLine(canvas, px0 + 4, px1 - 4, fy, lineRgb, 2)
		}
	}

	return {
		guide: canvas,
		aspectRatio,
		targetRoi: [
			Number((tx0L / logicalW).toFixed(4)),
			Number((ty0L / logicalH).toFixed(4)),
			Number(((tx0L + targetW) / logicalW).toFixed(4)),
			Number(((ty0L + targetH) / logicalH).toFixed(4))
		],
		stageLogicalSize: [logicalW, logicalH]
	}
}

async function buildBlueprintGuideRgba(
	item: CatalogItem,
	subId: string | null,
	bible: StyleBible | undefined | null,
	chromaHex: string,
	useScaleStage: boolean,
	npcWalkOnly: boolean,
	resolveProcessed: ProcessedRgbaResolver,
	grassHexFallback = '#5b7444'
): Promise<WorldGuideBuildResult> {
	const bgRgb = hexToRgb(chromaHex)
	const lineRgb = guideLineRgb(bgRgb)
	const allowStage = useScaleStage && !item.isOverlay
	const geom = computeWorldGridGeometry(item, subId, 'blueprint', npcWalkOnly)

	if (item.family === 'terrain_meadow' && subId) {
		if (subId === 'grass') {
			return { guide: null, aspectRatio: '1:1', targetRoi: null, stageLogicalSize: null }
		}
		if (subId === 'water_bridge') {
			const waterRgb = rampMidRgb(bible, ['water'], '#375a6e')
			const grassRgb = hexToRgb(grassHexFallback)
			const canvas = makeSolidRgbBuffer(640, 256, waterRgb)
			fillRoundedRectRgba(canvas, 64, 48, 176, 176, 32, grassRgb)
			fillRoundedRectRgba(canvas, 336, 16, 448, 144, 32, grassRgb)
			return {
				guide: canvas,
				aspectRatio: chooseClosestBlueprintAspect(640, 256).label,
				targetRoi: null,
				stageLogicalSize: null
			}
		}

		if (subId === 'path' || subId === 'soil' || subId === 'pond') {
			const size = 512
			const grassRgb = hexToRgb(grassHexFallback)
			const gPatch = await resolveProcessed('tiles--meadow', 'grass')
			let canvas: RgbaBuffer
			if (gPatch) {
				const logical48 = makeSolidRgbBuffer(48, 48, grassRgb)
				for (let ty = 0; ty < 48; ty += gPatch.height) {
					for (let tx = 0; tx < 48; tx += gPatch.width) {
						blitOverRgba(logical48, gPatch, tx, ty)
					}
				}
				canvas = resizeNearestRgba(logical48, size, size)
			} else {
				canvas = makeSolidRgbBuffer(size, size, grassRgb)
			}

			const m = Math.round(size * (5 / 48))
			if (subId === 'pond') {
				const innerRgb = rampMidRgb(bible, ['water'], '#375a6e')
				fillRoundedRectRgba(canvas, m - 6, m - 2, size - m + 6, size - m + 4, 72, innerRgb)
			} else if (subId === 'path') {
				const innerRgb = rampMidRgb(bible, ['dirt', 'stone', 'wood'], '#7b6550')
				const stoneRgb = rampMidRgb(bible, ['stone', 'roof'], '#58616d')
				const lightDirt: [number, number, number] = [
					Math.min(255, Math.round(innerRgb[0] * 1.24)),
					Math.min(255, Math.round(innerRgb[1] * 1.24)),
					Math.min(255, Math.round(innerRgb[2] * 1.24))
				]
				const darkDirt: [number, number, number] = [
					Math.max(0, Math.round(innerRgb[0] * 0.72)),
					Math.max(0, Math.round(innerRgb[1] * 0.72)),
					Math.max(0, Math.round(innerRgb[2] * 0.72))
				]
				fillRoundedRectRgba(canvas, m, m, size - m, size - m, 36, innerRgb)
				const rand = mulberry32(42)
				for (let i = 0; i < 38; i++) {
					const cx = Math.floor(m + 24 + rand() * (size - 2 * m - 48))
					const cy = Math.floor(m + 24 + rand() * (size - 2 * m - 48))
					const rx = Math.floor(14 + rand() * 20)
					const ry = Math.floor(10 + rand() * 14)
					const col = rand() < 0.45 ? stoneRgb : lightDirt
					fillRoundedRectRgba(canvas, cx - rx, cy - ry, cx + rx, cy + ry, 8, col, darkDirt, 3)
				}
			} else {
				const innerRgb = rampMidRgb(bible, ['soil', 'dirt'], '#463226')
				fillRoundedRectRgba(canvas, m, m, size - m, size - m, 40, innerRgb)
			}
			return { guide: canvas, aspectRatio: '1:1', targetRoi: null, stageLogicalSize: null }
		}
	}

	if (geom.fenceRing) {
		const size = 64 * 12
		const canvas = makeSolidRgbBuffer(size, size, bgRgb)
		const padIn = 16 * 12
		drawDashedRectRgba(canvas, 4, 4, size - 4, size - 4, lineRgb, 3, 14, 10)
		drawDashedRectRgba(canvas, padIn, padIn, size - padIn, size - padIn, lineRgb, 3, 14, 10)
		return { guide: canvas, aspectRatio: '1:1', targetRoi: null, stageLogicalSize: null }
	}

	if (geom.singleBladeCross) {
		const lw = geom.w ?? 22
		const lh = geom.h ?? 52
		const padOuter = 6
		const clw = lw + padOuter * 2
		const clh = lh + padOuter * 2
		const scale = Math.max(2, Math.min(32, Math.round(768 / Math.max(clw, clh))))
		const up = makeSolidRgbBuffer(clw * scale, clh * scale, bgRgb)
		const { canvas, aspectRatio, ox, oy } = letterboxUpscaledRgba(up, bgRgb, true)
		const sx0 = ox + (padOuter + 4) * scale
		const sy0 = oy + (padOuter + 1) * scale
		const sx1 = ox + (padOuter + 9) * scale
		const sy1 = oy + (padOuter + 51) * scale
		const flx0 = ox + (padOuter + 9) * scale
		const fly0 = oy + (padOuter + 2) * scale
		const flx1 = ox + (padOuter + 20) * scale
		const fly1 = oy + (padOuter + 39) * scale
		drawDashedRectRgba(canvas, sx0, sy0, sx1, sy1, lineRgb, 3, 12, 8)
		drawDashedRectRgba(canvas, flx0, fly0, flx1, fly1, lineRgb, 2, 10, 8)
		const tint: [number, number, number] = [
			Math.round(bgRgb[0] * 0.65 + lineRgb[0] * 0.35),
			Math.round(bgRgb[1] * 0.65 + lineRgb[1] * 0.35),
			Math.round(bgRgb[2] * 0.65 + lineRgb[2] * 0.35)
		]
		for (const ry of [11, 20, 29]) {
			drawHLine(canvas, flx0 + 4, flx1 - 4, oy + (padOuter + ry) * scale, tint, 2)
		}
		drawHLine(canvas, sx0, sx1, sy1 - 3, lineRgb, 4)
		return { guide: canvas, aspectRatio, targetRoi: null, stageLogicalSize: null }
	}

	if (
		allowStage &&
		(item.family === 'static_structure' ||
			item.family === 'static_prop' ||
			item.family === 'char_turnaround' ||
			((item.family === 'npc_sheet' || item.family === 'animal_sheet') && subId === 'turnaround'))
	) {
		const staged = await buildCoscaledBlueprintRgba(item, subId, chromaHex, resolveProcessed)
		if (staged) return staged
	}

	if (geom.mode === 'single') {
		const lw = geom.w ?? item.width
		const lh = geom.h ?? item.height
		const padOuter = geom.transparent ? 6 : 0
		const clw = lw + padOuter * 2
		const clh = lh + padOuter * 2
		const scale = Math.max(2, Math.min(32, Math.round(768 / Math.max(clw, clh))))
		const up = makeSolidRgbBuffer(clw * scale, clh * scale, bgRgb)
		const { canvas, aspectRatio, ox, oy } = letterboxUpscaledRgba(up, bgRgb, true)
		const src = await getWorldSourceRgba(item, subId)
		const [x0, y0, x1, y1] = sourceOpaqueBoxRgba(src)
		const bx0 = ox + Math.round((padOuter + x0) * scale)
		const by0 = oy + Math.round((padOuter + y0) * scale)
		const bx1 = ox + Math.round((padOuter + x1 + 1) * scale)
		const by1 = oy + Math.round((padOuter + y1 + 1) * scale)
		drawDashedRectRgba(canvas, bx0, by0, bx1, by1, lineRgb, 2, 14, 10)
		drawHLine(canvas, bx0, bx1, by1 - 2, lineRgb, 3)
		if (item.id === 'structures--shop') {
			drawDashedRectRgba(
				canvas,
				ox + Math.round((padOuter + 12) * scale),
				oy + Math.round((padOuter + 20) * scale),
				ox + Math.round((padOuter + 39) * scale),
				oy + Math.round((padOuter + 36) * scale),
				[0, 240, 255],
				2,
				6,
				6
			)
		}
		return { guide: canvas, aspectRatio, targetRoi: null, stageLogicalSize: null }
	}

	const cols = geom.cols ?? 1
	const rows = geom.rows ?? 1
	const cw = geom.cellW ?? 16
	const ch = geom.cellH ?? 16
	const pad = geom.pad
	const lw = cols * cw + (cols + 1) * pad
	const lh = rows * ch + (rows + 1) * pad
	const scale = Math.max(2, Math.min(32, Math.round(896 / Math.max(lw, lh))))
	const up = makeSolidRgbBuffer(lw * scale, lh * scale, bgRgb)
	const { canvas, aspectRatio, ox, oy } = letterboxUpscaledRgba(up, bgRgb, true)

	const srcCompact =
		item.family === 'crops_sheet'
			? await getCropsCompactSourceRgba()
			: item.family === 'player_strip'
				? await getPlayerCompactSourceRgba(item)
				: item.family === 'terrain_fence'
					? extractFenceCompactSourceRgba(await loadTemplateRgba(item.outputs[0]!))
					: await getWorldSourceRgba(item, subId)

	const isTurnaround = item.family === 'char_turnaround' || subId === 'turnaround'
	const tint: [number, number, number] = [
		Math.round(bgRgb[0] * 0.72 + lineRgb[0] * 0.28),
		Math.round(bgRgb[1] * 0.72 + lineRgb[1] * 0.28),
		Math.round(bgRgb[2] * 0.72 + lineRgb[2] * 0.28)
	]

	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const px0 = ox + Math.round(((c + 1) * pad + c * cw) * scale)
			const py0 = oy + Math.round(((r + 1) * pad + r * ch) * scale)
			const px1 = ox + Math.round(((c + 1) * pad + (c + 1) * cw) * scale)
			const py1 = oy + Math.round(((r + 1) * pad + (r + 1) * ch) * scale)
			if (isTurnaround) {
				const cell = cropRgbaRect(srcCompact, c * cw, r * ch, (c + 1) * cw, (r + 1) * ch)
				const [sx0, sy0, sx1, sy1] = sourceOpaqueBoxRgba(cell)
				const cx0 = px0 + Math.round(sx0 * scale)
				const cy0 = py0 + Math.round(sy0 * scale)
				const cx1 = px0 + Math.round((sx1 + 1) * scale)
				const cy1 = py0 + Math.round((sy1 + 1) * scale)
				fillRoundedRectRgba(
					canvas,
					cx0,
					cy0,
					cx1,
					cy1,
					Math.max(12, Math.floor((cx1 - cx0) / 2)),
					null,
					tint,
					3
				)
				drawHLine(canvas, cx0, cx1, cy1 - 2, lineRgb, 3)
			} else {
				drawDashedRectRgba(canvas, px0 + 2, py0 + 2, px1 - 2, py1 - 2, lineRgb, 2, 10, 8)
				if (geom.cellAnchor) {
					const fy = py0 + Math.round((geom.cellAnchor[1] + 1) * scale)
					drawHLine(canvas, px0 + 8, px1 - 8, fy, lineRgb, 2)
				}
			}
		}
	}

	return { guide: canvas, aspectRatio, targetRoi: null, stageLogicalSize: null }
}

/** Master guide dispatcher supporting `blueprint`, `silhouette` (pose-locked), and `retexture`. */
export async function buildWorldGuideRgba(
	item: CatalogItem,
	subId: string | null,
	chromaHex: string,
	guideMode: GuideMode,
	bible: StyleBible | undefined | null,
	useScaleStage: boolean,
	npcWalkOnly: boolean,
	resolveProcessed: ProcessedRgbaResolver,
	grassHexFallback = '#5b7444'
): Promise<WorldGuideBuildResult> {
	if (guideMode === 'blueprint' || (item.singleBladeCross && guideMode === 'silhouette')) {
		return buildBlueprintGuideRgba(
			item,
			subId,
			bible,
			chromaHex,
			item.singleBladeCross ? false : useScaleStage,
			npcWalkOnly,
			resolveProcessed,
			grassHexFallback
		)
	}

	const bgRgb = hexToRgb(chromaHex)
	const geom = computeWorldGridGeometry(item, subId, guideMode, npcWalkOnly)
	const soft = guideMode === 'silhouette'

	const prepCells = (compact: RgbaBuffer, cols: number, rows: number, cw: number, ch: number) => {
		if (!soft) return compact
		const out = makeEmptyRgba(compact.width, compact.height)
		for (let r = 0; r < rows; r++) {
			for (let c = 0; c < cols; c++) {
				const cell = cropRgbaRect(compact, c * cw, r * ch, (c + 1) * cw, (r + 1) * ch)
				pasteRawRgba(out, toSoftSilhouetteRgba(cell), c * cw, r * ch)
			}
		}
		return out
	}

	if (item.family === 'terrain_meadow' && subId) {
		let src = await getWorldSourceRgba(item, subId)
		if (geom.mode === 'grid') {
			src = prepCells(src, geom.cols!, geom.rows!, geom.cellW!, geom.cellH!)
			const logical = buildPaddedGridRgba(
				src,
				geom.cols!,
				geom.rows!,
				geom.cellW!,
				geom.cellH!,
				bgRgb
			)
			const { canvas, aspectRatio } = upscaleAndLetterboxRgba(logical, bgRgb, true)
			return { guide: canvas, aspectRatio, targetRoi: null, stageLogicalSize: null }
		}
		if (soft) {
			if (geom.transparent) {
				const { canvas, aspectRatio } = upscaleAndLetterboxRgba(
					toSoftSilhouetteRgba(src),
					bgRgb,
					true,
					768
				)
				return { guide: canvas, aspectRatio, targetRoi: null, stageLogicalSize: null }
			}
			return buildBlueprintGuideRgba(
				item,
				subId,
				bible,
				chromaHex,
				false,
				npcWalkOnly,
				resolveProcessed,
				grassHexFallback
			)
		}
		const { canvas, aspectRatio } = upscaleAndLetterboxRgba(src, bgRgb, geom.transparent, 512)
		return { guide: canvas, aspectRatio, targetRoi: null, stageLogicalSize: null }
	}

	if (item.family === 'terrain_fence') {
		const rawFence = await loadTemplateRgba(item.outputs[0]!)
		const compact = prepCells(
			stripSourceShadowRgba(extractFenceCompactSourceRgba(rawFence), 180),
			2,
			4,
			16,
			16
		)
		const logical = buildPaddedGridRgba(compact, 2, 4, 16, 16, bgRgb)
		const { canvas, aspectRatio } = upscaleAndLetterboxRgba(logical, bgRgb, true)
		return { guide: canvas, aspectRatio, targetRoi: null, stageLogicalSize: null }
	}

	if (item.family === 'crops_sheet') {
		const compact = prepCells(await getCropsCompactSourceRgba(), 4, ACTIVE_CROPS.length, 16, 16)
		const logical = buildPaddedGridRgba(compact, 4, ACTIVE_CROPS.length, 16, 16, bgRgb)
		const { canvas, aspectRatio } = upscaleAndLetterboxRgba(logical, bgRgb, true)
		return { guide: canvas, aspectRatio, targetRoi: null, stageLogicalSize: null }
	}

	if (item.family === 'player_strip') {
		const compact = prepCells(
			await getPlayerCompactSourceRgba(item),
			geom.cols!,
			geom.rows!,
			geom.cellW!,
			geom.cellH!
		)
		if (soft && useScaleStage) {
			const staged = await buildTurnaroundAnchoredAnimGuideRgba(
				item,
				subId,
				compact,
				geom,
				chromaHex,
				resolveProcessed
			)
			if (staged) return staged
		}
		const logical = buildPaddedGridRgba(
			compact,
			geom.cols!,
			geom.rows!,
			geom.cellW!,
			geom.cellH!,
			bgRgb
		)
		const { canvas, aspectRatio } = upscaleAndLetterboxRgba(logical, bgRgb, true, 896)
		return { guide: canvas, aspectRatio, targetRoi: null, stageLogicalSize: null }
	}

	if (
		item.family === 'char_turnaround' ||
		item.family === 'vfx_strip' ||
		item.family === 'npc_sheet' ||
		item.family === 'animal_sheet'
	) {
		let srcGrid = await getWorldSourceRgba(item, subId)
		if (geom.npcWalkOnly && srcGrid.height >= geom.cellH! * 2) {
			srcGrid = cropRgbaRect(srcGrid, 0, geom.cellH!, geom.cols! * geom.cellW!, geom.cellH! * 2)
		}
		const compact = prepCells(srcGrid, geom.cols!, geom.rows!, geom.cellW!, geom.cellH!)
		if (
			soft &&
			useScaleStage &&
			(item.family === 'npc_sheet' || item.family === 'animal_sheet') &&
			subId !== 'turnaround'
		) {
			const staged = await buildTurnaroundAnchoredAnimGuideRgba(
				item,
				subId,
				compact,
				geom,
				chromaHex,
				resolveProcessed
			)
			if (staged) return staged
		}
		const logical = buildPaddedGridRgba(
			compact,
			geom.cols!,
			geom.rows!,
			geom.cellW!,
			geom.cellH!,
			bgRgb
		)
		const { canvas, aspectRatio } = upscaleAndLetterboxRgba(logical, bgRgb, true, 896)
		return { guide: canvas, aspectRatio, targetRoi: null, stageLogicalSize: null }
	}

	const base = stripSourceShadowRgba(await getWorldSourceRgba(item, subId), 200)
	const { canvas, aspectRatio } = upscaleAndLetterboxRgba(
		soft ? toSoftSilhouetteRgba(base) : base,
		bgRgb,
		true,
		768
	)
	return { guide: canvas, aspectRatio, targetRoi: null, stageLogicalSize: null }
}

// --- Reference Selection & Prompt Composition (exact generator.py port) ---

function upscaleNearestToUrl(
	buf: RgbaBuffer,
	targetEdge = 384,
	minScale = 1,
	maxScale = 6
): string {
	const sc = Math.max(
		minScale,
		Math.min(maxScale, Math.floor(targetEdge / Math.max(buf.width, buf.height, 1)))
	)
	const up = sc > 1 ? resizeNearestRgba(buf, buf.width * sc, buf.height * sc) : buf
	return encodeRgbaToDataUrl(up)
}

export async function selectWorldReferences(opts: {
	item: CatalogItem
	subId: string | null
	state: WorldAssetSlotState | undefined
	allStates: Readonly<Record<string, WorldAssetSlotState>>
	moodboardRefs: readonly ReferenceSlot[]
	moodboardAfterHeroes: MoodboardAfterHeroesPolicy
	guideImg: RgbaBuffer | null
	mode: 'fresh' | 'edit'
	prevRawDataUrl?: string | null
	guideMode: GuideMode
	hasScaleStage: boolean
	resolveProcessed: ProcessedRgbaResolver
}): Promise<ReferenceSlot[]> {
	const {
		item,
		subId,
		state,
		allStates,
		moodboardRefs,
		guideImg,
		mode,
		guideMode,
		hasScaleStage,
		resolveProcessed
	} = opts
	const refs: ReferenceSlot[] = []

	if (mode === 'edit') {
		if (opts.prevRawDataUrl) {
			refs.push({
				id: 'edit_raw',
				label:
					'CURRENT GENERATED SPRITE TO REFINE (preserve overall framing & flat background color)',
				role: 'subject',
				dataUrl: opts.prevRawDataUrl,
				enabled: true
			})
		}
		if (guideImg) {
			refs.push({
				id: 'edit_guide',
				label: 'SPATIAL PLACEMENT GUIDE (stay inside dashed box / grid slots)',
				role: 'layout',
				dataUrl: encodeRgbaToDataUrl(guideImg),
				enabled: true
			})
		}
		return refs
	}

	if (guideMode === 'retexture' && guideImg) {
		refs.push({
			id: 'retex_guide',
			label: 'SOURCE PIXEL-ART TEMPLATE (match exact cell grid, placement, and silhouette)',
			role: 'layout',
			dataUrl: encodeRgbaToDataUrl(guideImg),
			enabled: true
		})
	}

	// 1. Strict Turnaround Direction & Design Lock for animations
	if (
		item.family === 'player_strip' ||
		(item.family === 'npc_sheet' && (subId === 'down' || subId === 'up' || subId === 'side'))
	) {
		const anchors = await getTurnaroundRowAnchorsRgba(item, subId, resolveProcessed)
		if (anchors && anchors[0]) {
			const { img, dirLabel } = anchors[0]
			refs.push({
				id: 'turn_dir_lock',
				label: `PRIMARY CHARACTER VIEW (${dirLabel}) — STRICT DIRECTION & DESIGN LOCK (EVERY animation frame MUST face ${dirLabel}; copy this exact hood/hair, outfit, weapon/item, pixel height & palette — DO NOT switch facing direction)`,
				role: 'subject',
				dataUrl: upscaleNearestToUrl(img, img.width * 8, 8, 8),
				enabled: true
			})
		}
	} else if (item.family === 'animal_sheet' && subId !== 'turnaround') {
		const tp = await resolveProcessed(item.id, 'turnaround')
		if (tp) {
			refs.push({
				id: 'animal_turn_lock',
				label:
					'PRIMARY CREATURE TURNAROUND (left = row 1 SIDE facing right, center = row 2 FRONT facing down, right = row 3 BACK facing up) — keep identical design, proportions, pixel height & colors',
				role: 'subject',
				dataUrl: upscaleNearestToUrl(tp, tp.width * 6, 6, 6),
				enabled: true
			})
		}
	}

	// 2. Hero 4x4 Grass floor anchor for all other meadow sub-parts
	if (item.family === 'terrain_meadow' && subId && subId !== 'grass') {
		const gp = await resolveProcessed('tiles--meadow', 'grass')
		if (gp) {
			refs.push({
				id: 'meadow_grass_anchor',
				label:
					'PRIMARY TERRAIN ANCHOR — HERO 4x4 GRASS FLOOR (match this exact grass hue, grain & mood seamlessly)',
				role: 'style',
				dataUrl: upscaleNearestToUrl(gp, 256, 2, 4),
				enabled: true
			})
		}
	}

	const maxStyleRefs = guideMode !== 'retexture' && guideImg ? 5 : 6
	const addedAssets = new Set<string>()
	const addedMbs = new Set<string>()

	if (item.singleBladeCross) {
		const tower = await resolveProcessed('village--mill-tower', null)
		if (tower) {
			refs.push({
				id: 'mill_tower_ref',
				label:
					'COLOR & MATERIAL REFERENCE ONLY — DO NOT draw the tower, house, roof, window, balcony, or ground. Match ONLY its wood/stone hue harmony and outline weight while painting ONE isolated upright vertical windmill blade arm.',
				role: 'style',
				dataUrl: upscaleNearestToUrl(tower, 320, 1, 4),
				enabled: true
			})
			addedAssets.add('village--mill-tower')
		}
	}

	// User explicit context refs
	for (const refKey of state?.contextRefs ?? []) {
		if (refs.length >= maxStyleRefs) break
		if (refKey.startsWith('mb:')) {
			const mb = moodboardRefs.find((m) => m.id === refKey.slice(3))
			if (mb) {
				refs.push({
					id: `ctx_mb_${mb.id}`,
					label: `USER CONTEXT MOODBOARD (${mb.label})`,
					role: 'style',
					dataUrl: mb.dataUrl,
					enabled: true
				})
				addedMbs.add(mb.id)
			}
		} else if (refKey !== item.id && !addedAssets.has(refKey)) {
			const ap = await resolveProcessed(refKey, null)
			if (ap) {
				refs.push({
					id: `ctx_${refKey}`,
					label: `USER CONTEXT STYLE ANCHOR (${refKey}) — match this exact pixel density, outline & flat 3/4 angle`,
					role: 'style',
					dataUrl: upscaleNearestToUrl(ap, 384, 1, 6),
					enabled: true
				})
				addedAssets.add(refKey)
			}
		}
	}

	const hasTurn =
		(item.family === 'player_strip' && Boolean(allStates['player--turnaround']?.hasProcessed)) ||
		((item.family === 'npc_sheet' || item.family === 'animal_sheet') &&
			subId !== 'turnaround' &&
			Boolean(allStates[item.id]?.subStates.turnaround?.hasProcessed))

	// Approved Hero Style Anchors
	if (!hasTurn && !(item.singleBladeCross && addedAssets.has('village--mill-tower'))) {
		const heroOrder =
			item.category === 'npcs' || item.category === 'animals'
				? ['player--turnaround', 'props--tree-oak', 'structures--cabin']
				: ['structures--cabin', 'props--tree-oak', 'village--house-wide-red', 'tiles--meadow']
		for (const hid of heroOrder) {
			if (refs.length >= maxStyleRefs) break
			if (hid === item.id || addedAssets.has(hid)) continue
			const hst = allStates[hid]
			if (!hst || (!hst.approved && !hst.pinnedAnchor)) continue
			const hp = await resolveProcessed(hid, null)
			if (hp) {
				refs.push({
					id: `hero_${hid}`,
					label: `APPROVED HERO STYLE ANCHOR (${hid}) — match this brushwork, shading, outline, flat 3/4 angle & pixel density`,
					role: 'style',
					dataUrl: upscaleNearestToUrl(hp, 384, 1, 6),
					enabled: true
				})
				addedAssets.add(hid)
			}
		}
		for (const [aid, ast] of Object.entries(allStates)) {
			if (refs.length >= maxStyleRefs) break
			if (aid === item.id || !ast.pinnedAnchor || addedAssets.has(aid)) continue
			const ap = await resolveProcessed(aid, null)
			if (ap) {
				refs.push({
					id: `pin_${aid}`,
					label: `PINNED STYLE ANCHOR (${aid}) — match this exact art style`,
					role: 'style',
					dataUrl: upscaleNearestToUrl(ap, 384, 1, 6),
					enabled: true
				})
				addedAssets.add(aid)
			}
		}
	}

	// Moodboard filtered by moodboardAfterHeroes policy
	const hasApprovedHeroes = ['structures--cabin', 'props--tree-oak', 'player--turnaround'].some(
		(hid) => Boolean(allStates[hid]?.approved)
	)
	const includeMb =
		!hasTurn &&
		!item.singleBladeCross &&
		!(hasApprovedHeroes && opts.moodboardAfterHeroes === 'none')
	if (includeMb && refs.length < maxStyleRefs) {
		for (const mb of moodboardRefs) {
			if (refs.length >= maxStyleRefs) break
			if (!mb.enabled || addedMbs.has(mb.id)) continue
			refs.push({
				id: `mb_${mb.id}`,
				label: `PRIMARY MOODBOARD ART STYLE (${mb.label}) — adopt its shape language, textures & mood (translated strictly to flat 3/4 top-down orthographic 16px)`,
				role: 'style',
				dataUrl: mb.dataUrl,
				enabled: true
			})
		}
	}

	// Spatial Diagram / Co-Scaled Stage Blueprint / Turnaround Pose Guide LAST
	if (guideImg && guideMode !== 'retexture') {
		const geom = computeWorldGridGeometry(item, subId, guideMode)
		let label: string
		if (guideMode === 'blueprint') {
			if (hasScaleStage) {
				label =
					'CO-SCALED 1:1 STAGE & TARGET SLOT DIAGRAM — The LEFT half shows an ALREADY FINISHED 1:1 scale reference sprite on the ground baseline. Keep the left sprite untouched, leave the vertical chroma gutter empty, and paint ONLY your new sprite inside the RIGHT dashed box at the EXACT SAME pixel scale, outline thickness, and flat 3/4 top-down angle; ERASE all dashed boxes and ground lines completely.'
			} else if (item.singleBladeCross) {
				label =
					'SINGLE UPRIGHT VERTICAL WINDMILL BLADE DIAGRAM (22x52) — Paint ONE isolated upright vertical wooden windmill blade arm ONLY: the vertical wooden spar fills the narrow LEFT dashed rectangle down to the bare bottom hub stub, and the rectangular cloth/lattice sail panel fills the RIGHT dashed rectangle. Leave all surrounding area pure flat chroma-key. STRICTLY NO tower, NO house, NO roof, NO crossed or second blade. ERASE all dashed lines completely.'
			} else if (item.family === 'terrain_fence') {
				label =
					'CONTINUOUS 4-SIDED FENCE RING DIAGRAM — Paint ONE continuous closed 4x4-tile wooden/palisade fence perimeter occupying the outer dashed ring (top/bottom horizontal rails, left/right continuous vertical rails), leaving the center courtyard and outer margin pure flat chroma-key; ERASE all dashed lines.'
			} else if (!geom.transparent) {
				label =
					'ABSTRACT SPATIAL ZONE MASK OVER HERO GRASS — keep the thin outer grass border matching the hero grass floor, paint rich hand-pixeled surface detail evenly across the inner terrain (styled flagstones/pebbles/packed earth for paths, furrows for soil, calm ripples for water — NEVER a plain flat solid color, and NO single bright central bullseye).'
			} else {
				label =
					'ABSTRACT BOUNDING-BOX / SLOT LAYOUT DIAGRAM ONLY — DO NOT draw dashed lines, capsules, or boxes in the final image; invent completely original pixel-art silhouettes in the moodboard style fitting neatly inside these marked bounds and resting on the solid ground line'
			}
		} else if (hasScaleStage) {
			label =
				"CO-SCALED TURNAROUND-ANCHORED POSE STAGE — The LEFT column shows the EXACT 1:1 finished character/creature for each row standing on its foot baseline. Keep the left column untouched, leave the vertical chroma gutter empty, and paint ONLY the RIGHT animation pose slots at the EXACT SAME pixel height, head-to-body ratio, colors, outfit, and facing direction as that row's left anchor; ERASE all dashed boxes and foot baseline strokes completely."
		} else {
			label =
				'SOFT GREY POSE & TIMING GUIDE ONLY — use strictly for rough limb pose, facing direction, slot position & foot baseline; DO NOT copy grey colors, blurry blobs, or any generic cartoon haircut'
		}
		refs.push({
			id: `guide_${item.id}_${subId ?? 'root'}`,
			label,
			role: 'layout',
			dataUrl: encodeRgbaToDataUrl(guideImg),
			enabled: true
		})
	}

	return refs.slice(0, 14)
}

export function composeWorldPrompt(opts: {
	item: CatalogItem
	subId: string | null
	bible: StyleBible | undefined | null
	chromaHex: string
	mode: 'fresh' | 'edit'
	guideMode: GuideMode
	correctionPrompt?: string
	customNote?: string
	worldLore?: string
	hasGuideImg: boolean
	hasScaleStage: boolean
	npcWalkOnly?: boolean
}): string {
	const { item, subId, bible, chromaHex, mode, guideMode, hasGuideImg, hasScaleStage } = opts
	const geom = computeWorldGridGeometry(item, subId, guideMode, Boolean(opts.npcWalkOnly))
	const targetHint =
		subId && item.subSpecs.length > 0 ? getSubSpec(item, subId).promptHint : item.promptHint
	const chromaUp = chromaHex.toUpperCase()
	const rampLines = (bible?.paletteRamps ?? [])
		.filter((r) => r.colors.length > 0)
		.map((r) => `- ${r.name}: ${r.colors.join(', ')}`)

	let lead: string
	let freedomRule: string
	if (guideMode === 'blueprint') {
		lead =
			'Design and paint a BRAND-NEW, ORIGINAL 16px-scale indie RPG pixel-art sprite that looks hand-crafted directly by the artist of the MOODBOARD ART STYLE and APPROVED HERO STYLE references above.'
		freedomRule =
			'CREATIVE DIRECTION (ORIGINAL MOODBOARD DESIGN — NO TRACING): Invent fresh, expressive, organic silhouettes, roof eaves, timber/stone wear, gnarled foliage, clothing folds/hoods, and world-accurate details drawn from the moodboard references and world lore.'
		if (hasScaleStage) {
			freedomRule += ` CO-SCALED REFERENCE STAGE: The LAST reference image shows a finished 1:1 reference sprite on the LEFT standing on the exact ground baseline. Preserve that left sprite as-is, keep the vertical chroma-key gutter empty ${chromaUp}, and paint your new subject ONLY inside the RIGHT dashed box at the EXACT SAME logical pixel size, line weight, and perspective. ERASE all dashed lines and ground baseline strokes completely.`
		} else if (hasGuideImg) {
			freedomRule += geom.transparent
				? ` Treat the LAST reference image strictly as an invisible-after-drawing bounding/slot template: keep your sprite cleanly centered inside each dashed box resting on its bottom ground line, and ERASE all dashed lines, baseline strokes, and capsule ovals completely so only pure flat ${chromaUp} surrounds your art.`
				: ' Treat the LAST reference image strictly as a rough inner-vs-outer layout mask: keep the thin outer ~10% border matching the hero grass floor seamlessly, break up the transition edge organically with grass tufts and mossy pebbles, and paint authentic rich multi-tone 16px pixel-art surface texture evenly across the inner terrain (NEVER leave it as a plain solid single color).'
		}
	} else if (guideMode === 'silhouette') {
		lead =
			'Animate the APPROVED TURNAROUND character/creature reference as authentic, clean 16px indie RPG pixel art in the exact style, costume, colors, and proportions established by Reference Image 1.'
		freedomRule =
			'POSE GUIDANCE (SILHOUETTE & SCALE LOCK): Copy identity, hood/hair, outfit, weapon/staff, eyes, facing direction, and colors STRICTLY from Reference Image 1. Use the blurred grey silhouettes (LAST reference image) solely for each frame subtle stride/breathing/action posture, slot position, and foot baseline.'
		if (hasScaleStage) {
			freedomRule += ` CO-SCALED TURNAROUND ANCHOR: The LEFT column of the LAST reference image shows the exact 1:1 finished sprite for each row on the exact ground baseline. Preserve the left column untouched, keep the vertical chroma-key gutter empty ${chromaUp}, and paint EVERY right-hand animation frame at the EXACT SAME pixel height and scale as the left anchor (ZERO shrinking or enlarging between frames or rows). ERASE all dashed boxes and baseline strokes.`
		}
	} else {
		lead =
			'Redraw Reference Image 1 in-place as clean 16px indie RPG pixel art while keeping its exact composition and geometry.'
		freedomRule =
			'TRANSFORMATION LEVEL (STRICT RETEXTURE): Preserve every silhouette contour, cell alignment, pose, and structural outline of Reference Image 1 while updating materials, shading, and colors to match the Style Bible.'
	}

	const bgRule = geom.transparent
		? `BACKGROUND: Fill 100% of the empty background and outer margin with ONE completely flat, uniform chroma-key color ${chromaUp} (zero gradients, zero vignette, zero checkerboard, zero drop shadow on the floor, zero soft outer glow bleeding onto ${chromaUp}, zero dashed guide marks, zero divider lines or labels). FRAMING SAFETY: Keep the ENTIRE subject 100% inside the frame with clear empty chroma-key breathing margin on ALL FOUR sides — NEVER touch, crop, or clip the top canopy, roof ridge, head, or outer edges against the image border.`
		: `BACKGROUND: Fill 100% of the entire image edge-to-edge with crisp opaque pixel terrain (NO border, NO margin, NO frame, NO shadow overlay).${geom.seamless ? ' Left edge MUST wrap seamlessly into right edge, and top edge MUST wrap seamlessly into bottom edge.' : ''}`

	const gridRule =
		geom.mode === 'grid'
			? `STRICT GRID SLOTS: Output a clean ${geom.cols} columns x ${geom.rows} rows layout matching the slot coordinates of the layout guide (${geom.cellW}x${geom.cellH} logical pixels per sprite with ${geom.pad}px empty ${chromaUp} spacing). Keep each sprite completely inside its own slot with clear ${chromaUp} separation — never overlap, reorder, or merge neighboring slots.`
			: `TARGET NATIVE PIXEL RESOLUTION: Draw on a crisp uniform ${geom.w}x${geom.h} logical pixel grid (chunky authentic 16px pixel-art clusters rendered sharp and scaled evenly, zero mixels, zero smooth airbrushing or anti-aliasing).`

	let orthoLock = ''
	if (item.family === 'static_structure' || item.family === 'static_prop') {
		orthoLock =
			'ORTHOGRAPHIC ALIGNMENT LOCK: Front facade and roof eaves MUST run strictly horizontal/parallel to the bottom ground line, with strictly vertical side walls — ZERO 30-degree isometric diamond rotation or angled corner perspective.'
	}
	if (item.id === 'structures--shop') {
		orthoLock += ` OPEN COUNTER WINDOW: The cyan dashed rectangle in the center between awning and counter MUST remain 100% pure flat ${chromaUp} background (completely see-through, NO dark interior wall behind the counter).`
	}
	if (
		item.family === 'player_strip' &&
		(item.id.includes('-axe-') || item.id.includes('-hoe-') || item.id.includes('-pickaxe-'))
	) {
		orthoLock = `ACTION SCALE & GROUND LOCK: Keep the character's head width, torso height, and body pixel scale 100% IDENTICAL 1:1 to Reference Image 1 in EVERY SINGLE FRAME (NEVER zoom in, balloon the head, or enlarge the body mid-swing). Paint ONLY clean wood + matte steel/copper tool pixels with ZERO glowing aura or magic halo, and draw ZERO horizontal floor lines, baseline strokes, or dirt strips beneath the feet (100% pure flat ${chromaUp} under the boots).`
	}

	const outlineDesc =
		bible?.outlineStyle === 'pure_black'
			? 'crisp pure black #000000 1px outer pixel outline'
			: bible?.outlineStyle === 'none'
				? 'no outer outline (clean silhouette value separation)'
				: `crisp dark hue-shifted 1px outer pixel outline anchored around ${bible?.outlineColor || '#1f1a24'}`

	const parts: string[] = [lead, `SUBJECT: ${targetHint}`]
	if (opts.worldLore?.trim()) parts.push(`WORLD LORE / THEME: ${opts.worldLore.trim()}`)
	if (orthoLock) parts.push(orthoLock)
	if (opts.customNote?.trim()) parts.push(`USER NOTE: ${opts.customNote.trim()}`)
	if (bible) {
		parts.push(
			`ART DIRECTION: ${bible.summary || bible.name}`,
			`PERSPECTIVE (MANDATORY): ${bible.perspectiveRule} Even if a moodboard photo is isometric or side-view, translate it cleanly to flat horizontal-baseline 3/4 top-down orthographic RPG perspective.`,
			`16PX SIMPLIFICATION: ${bible.simplificationRules.join('; ')}`,
			`OUTLINES: ${outlineDesc}`,
			`SHADING & LIGHTING: ${bible.lightDirection} ${bible.ditheringPolicy}`,
			`TARGET PALETTE:\n${rampLines.join('\n')}`,
			`FORBIDDEN: ${bible.negativeRules.join(', ')}`
		)
	}
	parts.push(freedomRule, gridRule, bgRule)
	if (mode === 'edit' && opts.correctionPrompt?.trim()) {
		parts.push(
			`TARGETED CORRECTION REQUEST (modify Reference Image 1 according to this instruction while keeping the rest cohesive): ${opts.correctionPrompt.trim()}`
		)
	}
	return parts.filter(Boolean).join('\n\n')
}

// --- 1-Call Co-Scaled Prop Atlas Builder (Nature 6 / Village 8) ---

export interface PropAtlasBuildResult {
	items: CatalogItem[]
	cols: number
	rows: number
	cellW: number
	cellH: number
	padG: number
	gridW: number
	gridH: number
	chromaHex: string
	guide: RgbaBuffer
	aspectRatio: AspectRatio
	targetRoi: [number, number, number, number] | null
	stageLogicalSize: [number, number]
	prompt: string
	anchorLabel: string
}

export async function buildWorldPropAtlasPlan(opts: {
	itemIds: readonly string[]
	bible: StyleBible | undefined | null
	allStates: Readonly<Record<string, WorldAssetSlotState>>
	worldLore?: string
	resolveProcessed: ProcessedRgbaResolver
}): Promise<PropAtlasBuildResult> {
	const items = opts.itemIds
		.map((id) => WORLD_CATALOG_BY_ID[id])
		.filter((it): it is CatalogItem => Boolean(it && it.family === 'static_prop'))
		.slice(0, 8)
	if (items.length === 0) throw new Error('No eligible props for Prop Atlas')

	const chromaHex = pickChromaKey(flattenStyleBiblePalette(opts.bible ?? undefined))
	const bgRgb = hexToRgb(chromaHex)
	const lineRgb = guideLineRgb(bgRgb)

	// Pick 1:1 medium scale anchor (Hero Player Front 29x38 preferred, else Oak / Cabin)
	let anchorImg: RgbaBuffer | null = null
	let anchorLabel = ''
	const turn = await opts.resolveProcessed('player--turnaround', null)
	if (turn && turn.width >= 29) {
		anchorImg = cropRgbaRect(stripSourceShadowRgba(turn, 180), 0, 0, 29, turn.height)
		anchorLabel = 'hero player front view (29x38)'
	}
	if (!anchorImg) {
		for (const [aid, desc] of [
			['props--tree-oak', 'hero oak tree'],
			['structures--cabin', 'hero cabin']
		] as const) {
			const a = await opts.resolveProcessed(aid, null)
			if (a) {
				anchorImg = stripSourceShadowRgba(a, 180)
				anchorLabel = desc
				break
			}
		}
	}

	const n = items.length
	const cols = n <= 4 ? n : n <= 6 ? 3 : 4
	const rows = Math.ceil(n / cols)
	const cellW = Math.max(...items.map((it) => it.width)) + 4
	const cellH = Math.max(...items.map((it) => it.height)) + 4
	const padG = 6
	const gridW = cols * cellW + (cols + 1) * padG
	const gridH = rows * cellH + (rows + 1) * padG

	const padOuter = 6
	const gutter = 14
	let logicalW = gridW
	let logicalH = gridH
	let baselineY = gridH
	let tx0L = 0
	let ty0L = 0
	let targetRoi: [number, number, number, number] | null = null

	if (anchorImg) {
		const aw = anchorImg.width
		const ah = anchorImg.height
		logicalW = padOuter * 2 + aw + gutter + gridW
		logicalH = Math.max(ah, gridH) + padOuter * 2
		baselineY = logicalH - padOuter
		tx0L = padOuter + aw + gutter
		ty0L = baselineY - gridH
		targetRoi = [
			Number((tx0L / logicalW).toFixed(4)),
			Number((ty0L / logicalH).toFixed(4)),
			Number(((tx0L + gridW) / logicalW).toFixed(4)),
			Number(((ty0L + gridH) / logicalH).toFixed(4))
		]
	}

	const scale = Math.max(2, Math.min(16, Math.round(960 / Math.max(logicalW, logicalH))))
	const stage = makeSolidRgbBuffer(logicalW * scale, logicalH * scale, bgRgb)
	if (anchorImg) {
		const anchorUp = resizeNearestRgba(anchorImg, anchorImg.width * scale, anchorImg.height * scale)
		blitOverRgba(stage, anchorUp, padOuter * scale, (baselineY - anchorImg.height) * scale)
	}

	const { canvas, aspectRatio, ox, oy } = letterboxUpscaledRgba(stage, bgRgb, true)
	const tx0 = ox + tx0L * scale
	const ty0 = oy + ty0L * scale

	const slotLines: string[] = []
	for (let idx = 0; idx < items.length; idx++) {
		const it = items[idx]!
		const r = Math.floor(idx / cols)
		const c = idx % cols
		const px0 = tx0 + ((c + 1) * padG + c * cellW) * scale
		const py0 = ty0 + ((r + 1) * padG + r * cellH) * scale
		const src = await getWorldSourceRgba(it, null)
		const [sx0, sy0, sx1, sy1] = sourceOpaqueBoxRgba(src)
		const sw = Math.max(6, sx1 - sx0 + 1)
		const sh = Math.max(6, sy1 - sy0 + 1)
		const offX = (cellW - sw) * 0.5
		const offY = Math.max(2, cellH - 2 - sh)
		const bx0 = px0 + Math.round(offX * scale)
		const by0 = py0 + Math.round(offY * scale)
		const bx1 = px0 + Math.round((offX + sw) * scale)
		const by1 = py0 + Math.round((offY + sh) * scale)
		drawDashedRectRgba(canvas, bx0, by0, bx1, by1, lineRgb, 2, 8, 6)
		drawHLine(canvas, bx0, bx1, by1 - 2, lineRgb, 3)

		const note = opts.allStates[it.id]?.customPromptNote?.trim()
		let desc = `Row ${r + 1}, Col ${c + 1} (${it.width}x${it.height}px) — ${it.label}: ${it.promptHint}`
		if (note) desc += ` User note: ${note}`
		slotLines.push(`- ${desc}`)
	}

	const rampLines = (opts.bible?.paletteRamps ?? [])
		.filter((r) => r.colors.length > 0)
		.map((r) => `- ${r.name}: ${r.colors.join(', ')}`)
	const chromaUp = chromaHex.toUpperCase()
	const promptParts = [
		'Design and paint a clean CO-SCALED 16px-scale indie RPG pixel-art PROP ATLAS SHEET containing distinct small world props.',
		`PROP SLOTS (strictly ${cols} columns x ${rows} rows, reading left-to-right, top-to-bottom):\n${slotLines.join('\n')}`,
		'ORTHOGRAPHIC ALIGNMENT LOCK: Every prop MUST use strictly horizontal-baseline 3/4 top-down orthographic perspective matching the hero anchors — ZERO isometric diamond rotation.'
	]
	if (opts.worldLore?.trim()) promptParts.push(`WORLD LORE / THEME: ${opts.worldLore.trim()}`)
	if (opts.bible) {
		promptParts.push(
			`ART DIRECTION: ${opts.bible.summary || opts.bible.name}`,
			`16PX SIMPLIFICATION: ${opts.bible.simplificationRules.join('; ')}`,
			`SHADING & LIGHTING: ${opts.bible.lightDirection} ${opts.bible.ditheringPolicy}`,
			`TARGET PALETTE:\n${rampLines.join('\n')}`,
			`FORBIDDEN: ${opts.bible.negativeRules.join(', ')}`
		)
	}
	promptParts.push(
		`STRICT SEPARATION & BACKGROUND: Fill 100% of empty background, vertical gutter, and spacing between cells with ONE completely flat uniform ${chromaUp} (zero drop shadow, zero labels, zero divider lines, zero dashed box strokes). Keep EVERY prop 100% inside its own dashed box with clear ${chromaUp} breathing margin on all four sides — NEVER clip or merge neighboring props.`
	)

	return {
		items,
		cols,
		rows,
		cellW,
		cellH,
		padG,
		gridW,
		gridH,
		chromaHex,
		guide: canvas,
		aspectRatio,
		targetRoi,
		stageLogicalSize: [logicalW, logicalH],
		prompt: promptParts.join('\n\n'),
		anchorLabel
	}
}
