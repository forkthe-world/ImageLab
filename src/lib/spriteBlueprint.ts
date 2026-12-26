// Co-Scaled Stage Blueprint & Grass-Rim Autotile Guide Engine
// -----------------------------------------------------------
// Description: 100% client-side pure RGBA compositor porting sprite_creator's co-scaled
// blueprint strategy ([1:1 Anchor | Chroma Gutter | Target Slot(s)]), turnaround slot locking,
// grass-rim autotile guides, exact ROI extraction, and Prop Atlas cell slicing.

import { hexToRgb } from './oklabPalette'
import { cropRgbaRect, cropToAspectRatioRgba, type RgbaBuffer } from './pixelPipeline'
import type { AspectRatio } from './types'

export type NormalizedRect = [number, number, number, number] // [rx0, ry0, rx1, ry1]

export interface CoScaledBlueprintResult {
	guide: RgbaBuffer
	aspectRatio: AspectRatio
	targetRoi: NormalizedRect
	logicalSize: [number, number]
	scale: number
}

const SUPPORTED_ASPECTS: ReadonlyArray<{ label: AspectRatio; ratio: number }> = [
	{ label: '1:1', ratio: 1 },
	{ label: '4:3', ratio: 4 / 3 },
	{ label: '3:4', ratio: 3 / 4 },
	{ label: '3:2', ratio: 3 / 2 },
	{ label: '2:3', ratio: 2 / 3 },
	{ label: '16:9', ratio: 16 / 9 },
	{ label: '9:16', ratio: 9 / 16 },
	{ label: '21:9', ratio: 21 / 9 },
	{ label: '4:1', ratio: 4 }
]

export function chooseClosestBlueprintAspect(
	w: number,
	h: number
): {
	label: AspectRatio
	ratio: number
} {
	const target = w / Math.max(1, h)
	let best = SUPPORTED_ASPECTS[0]!
	let bestErr = Number.POSITIVE_INFINITY
	for (const cand of SUPPORTED_ASPECTS) {
		const err = Math.abs(Math.log(target / cand.ratio))
		if (err < bestErr) {
			bestErr = err
			best = cand
		}
	}
	return best
}

function createSolidRgba(
	width: number,
	height: number,
	rgb: [number, number, number],
	a = 255
): RgbaBuffer {
	const data = new Uint8ClampedArray(width * height * 4)
	for (let i = 0; i < data.length; i += 4) {
		data[i] = rgb[0]
		data[i + 1] = rgb[1]
		data[i + 2] = rgb[2]
		data[i + 3] = a
	}
	return { width, height, data }
}

export function resizeNearestRgba(src: RgbaBuffer, dstW: number, dstH: number): RgbaBuffer {
	const w = Math.max(1, Math.round(dstW))
	const h = Math.max(1, Math.round(dstH))
	const out = new Uint8ClampedArray(w * h * 4)
	for (let y = 0; y < h; y++) {
		const sy = Math.min(src.height - 1, Math.floor((y * src.height) / h))
		for (let x = 0; x < w; x++) {
			const sx = Math.min(src.width - 1, Math.floor((x * src.width) / w))
			const sOff = (sy * src.width + sx) * 4
			const dOff = (y * w + x) * 4
			out[dOff] = src.data[sOff]!
			out[dOff + 1] = src.data[sOff + 1]!
			out[dOff + 2] = src.data[sOff + 2]!
			out[dOff + 3] = src.data[sOff + 3]!
		}
	}
	return { width: w, height: h, data: out }
}

/** Alpha-over composites `src` onto `dst` at `(dx, dy)` in place. */
export function blitOverRgba(dst: RgbaBuffer, src: RgbaBuffer, dx: number, dy: number): void {
	const ix = Math.round(dx)
	const iy = Math.round(dy)
	for (let y = 0; y < src.height; y++) {
		const ty = iy + y
		if (ty < 0 || ty >= dst.height) continue
		for (let x = 0; x < src.width; x++) {
			const tx = ix + x
			if (tx < 0 || tx >= dst.width) continue
			const sOff = (y * src.width + x) * 4
			const sa = src.data[sOff + 3]!
			if (sa === 0) continue
			const dOff = (ty * dst.width + tx) * 4
			if (sa === 255) {
				dst.data[dOff] = src.data[sOff]!
				dst.data[dOff + 1] = src.data[sOff + 1]!
				dst.data[dOff + 2] = src.data[sOff + 2]!
				dst.data[dOff + 3] = 255
			} else {
				const a = sa / 255
				const inv = 1 - a
				dst.data[dOff] = Math.round(src.data[sOff]! * a + dst.data[dOff]! * inv)
				dst.data[dOff + 1] = Math.round(src.data[sOff + 1]! * a + dst.data[dOff + 1]! * inv)
				dst.data[dOff + 2] = Math.round(src.data[sOff + 2]! * a + dst.data[dOff + 2]! * inv)
				dst.data[dOff + 3] = Math.min(255, Math.round(sa + dst.data[dOff + 3]! * inv))
			}
		}
	}
}

function guideLineRgb(bg: [number, number, number]): [number, number, number] {
	const lum = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2]
	return lum > 130 ? [28, 24, 34] : [245, 245, 250]
}

function drawHorizontalLine(
	buf: RgbaBuffer,
	x0: number,
	x1: number,
	y: number,
	rgb: [number, number, number],
	thickness = 2,
	dash = 0,
	gap = 0
): void {
	const period = dash > 0 ? dash + gap : 0
	const startX = Math.max(0, Math.round(Math.min(x0, x1)))
	const endX = Math.min(buf.width - 1, Math.round(Math.max(x0, x1)))
	for (let x = startX; x <= endX; x++) {
		if (period > 0 && (x - startX) % period >= dash) continue
		for (let t = 0; t < thickness; t++) {
			const py = Math.round(y) + t
			if (py < 0 || py >= buf.height) continue
			const off = (py * buf.width + x) * 4
			buf.data[off] = rgb[0]
			buf.data[off + 1] = rgb[1]
			buf.data[off + 2] = rgb[2]
			buf.data[off + 3] = 255
		}
	}
}

function drawVerticalLine(
	buf: RgbaBuffer,
	x: number,
	y0: number,
	y1: number,
	rgb: [number, number, number],
	thickness = 2,
	dash = 0,
	gap = 0
): void {
	const period = dash > 0 ? dash + gap : 0
	const startY = Math.max(0, Math.round(Math.min(y0, y1)))
	const endY = Math.min(buf.height - 1, Math.round(Math.max(y0, y1)))
	for (let y = startY; y <= endY; y++) {
		if (period > 0 && (y - startY) % period >= dash) continue
		for (let t = 0; t < thickness; t++) {
			const px = Math.round(x) + t
			if (px < 0 || px >= buf.width) continue
			const off = (y * buf.width + px) * 4
			buf.data[off] = rgb[0]
			buf.data[off + 1] = rgb[1]
			buf.data[off + 2] = rgb[2]
			buf.data[off + 3] = 255
		}
	}
}

function drawDashedRect(
	buf: RgbaBuffer,
	x0: number,
	y0: number,
	x1: number,
	y1: number,
	rgb: [number, number, number],
	thickness = 2,
	dash = 10,
	gap = 8
): void {
	drawHorizontalLine(buf, x0, x1, y0, rgb, thickness, dash, gap)
	drawHorizontalLine(buf, x0, x1, y1 - thickness, rgb, thickness, dash, gap)
	drawVerticalLine(buf, x0, y0, y1, rgb, thickness, dash, gap)
	drawVerticalLine(buf, x1 - thickness, y0, y1, rgb, thickness, dash, gap)
}

function letterboxStageRgba(
	stage: RgbaBuffer,
	bgRgb: [number, number, number]
): { canvas: RgbaBuffer; aspectRatio: AspectRatio; offsetX: number; offsetY: number } {
	const chosen = chooseClosestBlueprintAspect(stage.width, stage.height)
	const curRatio = stage.width / Math.max(1, stage.height)
	if (Math.abs(curRatio - chosen.ratio) / chosen.ratio < 0.008) {
		return { canvas: stage, aspectRatio: chosen.label, offsetX: 0, offsetY: 0 }
	}
	let canvasW = stage.width
	let canvasH = stage.height
	if (curRatio < chosen.ratio) {
		canvasW = Math.round(stage.height * chosen.ratio)
	} else {
		canvasH = Math.round(stage.width / chosen.ratio)
	}
	const canvas = createSolidRgba(canvasW, canvasH, bgRgb, 255)
	const offsetX = Math.floor((canvasW - stage.width) / 2)
	const offsetY = Math.floor((canvasH - stage.height) / 2)
	blitOverRgba(canvas, stage, offsetX, offsetY)
	return { canvas, aspectRatio: chosen.label, offsetX, offsetY }
}

/**
 * Builds a 1:1 co-scaled blueprint stage:
 *   [pad | Approved 1:1 Anchor on baseline | chroma gutter | dashed targetW×targetH box on baseline | pad]
 * Upscaled nearest-neighbor (~896px) so multimodal models lock identical pixel density & proportions.
 */
export function buildCoScaledSingleBlueprintRgba(
	anchor: RgbaBuffer,
	targetW: number,
	targetH: number,
	chromaHex: string
): CoScaledBlueprintResult {
	const bgRgb = hexToRgb(chromaHex)
	const lineRgb = guideLineRgb(bgRgb)
	const aw = anchor.width
	const ah = anchor.height
	const tw = Math.max(8, Math.round(targetW))
	const th = Math.max(8, Math.round(targetH))

	const padOuter = 6
	const gutter = 14
	const stageH = Math.max(ah, th) + padOuter * 2
	const rawLogicalW = padOuter * 2 + aw + gutter + tw
	const logicalW = Math.max(96, rawLogicalW)
	const logicalH = stageH
	const baselineY = logicalH - padOuter

	const scale = Math.max(2, Math.min(16, Math.round(896 / Math.max(logicalW, logicalH))))
	const stage = createSolidRgba(logicalW * scale, logicalH * scale, bgRgb, 255)

	// Paste 1:1 Anchor on left standing on baselineY
	const anchorUp = resizeNearestRgba(anchor, aw * scale, ah * scale)
	blitOverRgba(stage, anchorUp, padOuter * scale, (baselineY - ah) * scale)

	const tx0L = padOuter + aw + gutter
	const ty0L = baselineY - th

	// Draw dashed target box + solid baseline on right
	const tx0 = tx0L * scale
	const ty0 = ty0L * scale
	const tx1 = tx0 + tw * scale
	const ty1 = ty0 + th * scale
	drawDashedRect(stage, tx0 + 2, ty0 + 2, tx1 - 2, ty1 - 2, lineRgb, 2, 10, 8)
	drawHorizontalLine(stage, tx0 + 2, tx1 - 2, ty1 - 3, lineRgb, 3)

	const { canvas, aspectRatio } = letterboxStageRgba(stage, bgRgb)
	const targetRoi: NormalizedRect = [
		Number((tx0L / logicalW).toFixed(4)),
		Number((ty0L / logicalH).toFixed(4)),
		Number(((tx0L + tw) / logicalW).toFixed(4)),
		Number(((ty0L + th) / logicalH).toFixed(4))
	]

	return {
		guide: canvas,
		aspectRatio,
		targetRoi,
		logicalSize: [logicalW, logicalH],
		scale
	}
}

/**
 * Builds a 1:1 co-scaled multi-slot blueprint stage for:
 *  - Turnarounds (`lockSlot0: true`): pastes Front anchor directly into Slot 0 (Down) and draws
 *    dashed Side & Up slots at identical height on the shared baseline.
 *  - Animation strips & Prop Atlases (`lockSlot0: false`): pastes Anchor on the left reference
 *    column + chroma gutter + `cols × rows` dashed grid on the right.
 */
export function buildCoScaledGridBlueprintRgba(
	anchor: RgbaBuffer | null,
	cols: number,
	rows: number,
	cellW: number,
	cellH: number,
	chromaHex: string,
	opts: { padPx?: number; lockSlot0?: boolean } = {}
): CoScaledBlueprintResult {
	const bgRgb = hexToRgb(chromaHex)
	const lineRgb = guideLineRgb(bgRgb)
	const c = Math.max(1, Math.round(cols))
	const r = Math.max(1, Math.round(rows))
	const cw = Math.max(8, Math.round(cellW))
	const ch = Math.max(8, Math.round(cellH))
	const padG = opts.padPx ?? 4
	const lockSlot0 = Boolean(opts.lockSlot0 && anchor)

	const gridW = c * cw + (c + 1) * padG
	const gridH = r * ch + (r + 1) * padG
	const padOuter = 6
	const gutter = 12

	let logicalW = gridW + padOuter * 2
	let logicalH = gridH + padOuter * 2
	let tx0L = padOuter
	let ty0L = padOuter

	if (anchor && !lockSlot0) {
		const aw = anchor.width
		const ah = anchor.height
		logicalW = padOuter * 2 + aw + gutter + gridW
		logicalH = Math.max(ah, gridH) + padOuter * 2
		tx0L = padOuter + aw + gutter
		ty0L = logicalH - padOuter - gridH
	}

	const scale = Math.max(2, Math.min(16, Math.round(920 / Math.max(logicalW, logicalH))))
	const stage = createSolidRgba(logicalW * scale, logicalH * scale, bgRgb, 255)

	if (anchor && !lockSlot0) {
		const aw = anchor.width
		const ah = anchor.height
		const anchorUp = resizeNearestRgba(anchor, aw * scale, ah * scale)
		const baselineY = logicalH - padOuter
		blitOverRgba(stage, anchorUp, padOuter * scale, (baselineY - ah) * scale)
	}

	for (let row = 0; row < r; row++) {
		for (let col = 0; col < c; col++) {
			const cellLx = tx0L + (col + 1) * padG + col * cw
			const cellLy = ty0L + (row + 1) * padG + row * ch
			const px0 = cellLx * scale
			const py0 = cellLy * scale
			const px1 = px0 + cw * scale
			const py1 = py0 + ch * scale

			if (lockSlot0 && anchor && row === 0 && col === 0) {
				const fitW = Math.min(cw, anchor.width)
				const fitH = Math.min(ch, anchor.height)
				const anchorUp = resizeNearestRgba(anchor, fitW * scale, fitH * scale)
				const ox = px0 + Math.floor(((cw - fitW) * scale) / 2)
				const oy = py1 - fitH * scale
				blitOverRgba(stage, anchorUp, ox, oy)
			} else {
				drawDashedRect(stage, px0 + 1, py0 + 1, px1 - 1, py1 - 1, lineRgb, 2, 8, 6)
			}
			// Shared ground baseline stroke per cell
			drawHorizontalLine(stage, px0 + 4, px1 - 4, py1 - 3, lineRgb, 2)
		}
	}

	const { canvas, aspectRatio } = letterboxStageRgba(stage, bgRgb)
	const targetRoi: NormalizedRect = [
		Number((tx0L / logicalW).toFixed(4)),
		Number((ty0L / logicalH).toFixed(4)),
		Number(((tx0L + gridW) / logicalW).toFixed(4)),
		Number(((ty0L + gridH) / logicalH).toFixed(4))
	]

	return {
		guide: canvas,
		aspectRatio,
		targetRoi,
		logicalSize: [logicalW, logicalH],
		scale
	}
}

/**
 * Builds a 48×48 terrain autotile layout guide framed with a 5px outer rim of your actual
 * approved Grass tile, plus an organic inner layout tint (`path` | `soil` | `pond`), upscaled
 * nearest-neighbor to 768×768 (`1:1`).
 */
export function buildGrassRimAutotileGuideRgba(
	grassAnchor: RgbaBuffer,
	innerKind: 'path' | 'soil' | 'pond'
): { guide: RgbaBuffer; aspectRatio: AspectRatio } {
	const logical = createSolidRgba(48, 48, [117, 167, 67], 255)
	// Tile the approved Grass anchor across the entire 48×48 base
	for (let y = 0; y < 48; y++) {
		const sy = y % grassAnchor.height
		for (let x = 0; x < 48; x++) {
			const sx = x % grassAnchor.width
			const sOff = (sy * grassAnchor.width + sx) * 4
			const dOff = (y * 48 + x) * 4
			logical.data[dOff] = grassAnchor.data[sOff]!
			logical.data[dOff + 1] = grassAnchor.data[sOff + 1]!
			logical.data[dOff + 2] = grassAnchor.data[sOff + 2]!
			logical.data[dOff + 3] = 255
		}
	}

	const innerFill: [number, number, number] =
		innerKind === 'pond' ? [66, 136, 168] : innerKind === 'soil' ? [118, 78, 52] : [164, 142, 114]
	const rimColor: [number, number, number] =
		innerKind === 'pond' ? [46, 98, 128] : innerKind === 'soil' ? [82, 54, 36] : [116, 98, 76]

	// Rounded squircle inner mask keeping a 5px outer border of authentic grass
	for (let y = 0; y < 48; y++) {
		for (let x = 0; x < 48; x++) {
			const dx = Math.abs(x - 23.5) / 18.5
			const dy = Math.abs(y - 23.5) / 18.5
			const m = Math.pow(dx, 3.2) + Math.pow(dy, 3.2)
			if (m <= 1.0) {
				const off = (y * 48 + x) * 4
				const col = m > 0.84 ? rimColor : innerFill
				logical.data[off] = col[0]
				logical.data[off + 1] = col[1]
				logical.data[off + 2] = col[2]
				logical.data[off + 3] = 255
			}
		}
	}

	const guide = resizeNearestRgba(logical, 768, 768)
	return { guide, aspectRatio: '1:1' }
}

/**
 * Un-letterboxes a raw AI generation to match `logicalSize` and crops the exact `targetRoi`
 * rectangle (stripping away the left-hand 1:1 scale anchor and gutter).
 */
export function extractBlueprintTargetRoiRgba(
	generatedRaw: RgbaBuffer,
	targetRoi: NormalizedRect,
	logicalSize: [number, number]
): RgbaBuffer {
	const unletterboxed = cropToAspectRatioRgba(generatedRaw, logicalSize[0], logicalSize[1])
	const [rx0, ry0, rx1, ry1] = targetRoi
	const x0 = Math.floor(rx0 * unletterboxed.width)
	const y0 = Math.floor(ry0 * unletterboxed.height)
	const x1 = Math.max(x0 + 1, Math.ceil(rx1 * unletterboxed.width))
	const y1 = Math.max(y0 + 1, Math.ceil(ry1 * unletterboxed.height))
	return cropRgbaRect(unletterboxed, x0, y0, x1, y1)
}

/**
 * Slices a generated Prop Atlas ROI into individual cell buffers corresponding to the
 * padded `cols × rows` logical grid (`cellW × cellH` + `padPx` gutters).
 */
export function sliceAtlasGridCellsRgba(
	atlasRoi: RgbaBuffer,
	cols: number,
	rows: number,
	cellW: number,
	cellH: number,
	padPx = 4
): RgbaBuffer[] {
	const c = Math.max(1, cols)
	const r = Math.max(1, rows)
	const totalLogicalW = c * cellW + (c + 1) * padPx
	const totalLogicalH = r * cellH + (r + 1) * padPx
	const cells: RgbaBuffer[] = []
	for (let row = 0; row < r; row++) {
		for (let col = 0; col < c; col++) {
			const lx0 = (col + 1) * padPx + col * cellW
			const ly0 = (row + 1) * padPx + row * cellH
			const x0 = Math.floor((lx0 / totalLogicalW) * atlasRoi.width)
			const y0 = Math.floor((ly0 / totalLogicalH) * atlasRoi.height)
			const x1 = Math.max(x0 + 1, Math.ceil(((lx0 + cellW) / totalLogicalW) * atlasRoi.width))
			const y1 = Math.max(y0 + 1, Math.ceil(((ly0 + cellH) / totalLogicalH) * atlasRoi.height))
			cells.push(cropRgbaRect(atlasRoi, x0, y0, x1, y1))
		}
	}
	return cells
}
