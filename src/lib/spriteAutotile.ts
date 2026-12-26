// Deterministic 16px Terrain Autotile Processor & Combined Atlas Packer
// ---------------------------------------------------------------------
// Description: 100% client-side TypeScript port of sprite_creator's autotile.py.
// Runs OKLab median grass-theme extraction, center radial-vignette flattening, rim alignment,
// outer-grass keying, $0 concave inner-corner synthesis (32x32), 16x48 vertical strip synthesis,
// and combined tileset.png atlas packing with Godot / Tiled metadata.

import { hexToRgb, oklabPixelToSrgb, rgbToHex, srgbPixelToOklab } from './oklabPalette'
import { cloneRgbaBuffer, cropRgbaRect, type RgbaBuffer } from './pixelPipeline'
import { blitOverRgba, resizeNearestRgba } from './spriteBlueprint'

export interface GrassThemeMeta {
	grassHex: string
	grassDarkHex: string
	grassLightHex: string
	borderHex: string
	shadowHex?: string
	hasGrassPatch64: boolean
}

export interface AutotileProcessedPack {
	outer48: RgbaBuffer
	inner32: RgbaBuffer
	strip16x48: RgbaBuffer
	theme: GrassThemeMeta
}

export interface CombinedTilesetAtlasEntry {
	id: string
	kind: 'grass-patch' | 'autotile-outer' | 'autotile-inner' | 'autotile-strip' | 'decos'
	terrainRole?: 'grass' | 'path' | 'soil' | 'pond'
	x: number
	y: number
	width: number
	height: number
	tileSize: number
}

export interface CombinedTilesetAtlasResult {
	atlas: RgbaBuffer
	entries: CombinedTilesetAtlasEntry[]
	theme: GrassThemeMeta
}

function medianSorted(values: number[]): number {
	if (values.length === 0) return 0
	const s = values.slice().sort((a, b) => a - b)
	const mid = s.length >>> 1
	return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) * 0.5
}

function shiftLightnessHex(hex: string, deltaL: number, chromaScale = 1.0): string {
	const [r, g, b] = hexToRgb(hex)
	const [L, a, bCh] = srgbPixelToOklab(r, g, b)
	const nextL = Math.max(0.05, Math.min(0.98, L + deltaL))
	const [nr, ng, nb] = oklabPixelToSrgb(nextL, a * chromaScale, bCh * chromaScale)
	return rgbToHex(nr, ng, nb)
}

function oklabDist3(a: [number, number, number], b: [number, number, number]): number {
	const dL = a[0] - b[0]
	const dA = a[1] - b[1]
	const dB = a[2] - b[2]
	return Math.sqrt(dL * dL + dA * dA + dB * dB)
}

/** Extracts cohesive grass theme palette metadata from an approved grass tile/patch in OKLab. */
export function deriveGrassThemeRgba(grassTile: RgbaBuffer): GrassThemeMeta {
	const ls: number[] = []
	const as: number[] = []
	const bs: number[] = []
	for (let i = 0; i < grassTile.data.length; i += 4) {
		if (grassTile.data[i + 3]! < 128) continue
		const [L, a, b] = srgbPixelToOklab(
			grassTile.data[i]!,
			grassTile.data[i + 1]!,
			grassTile.data[i + 2]!
		)
		ls.push(L)
		as.push(a)
		bs.push(b)
	}
	const medL = ls.length > 0 ? medianSorted(ls) : 0.65
	const medA = as.length > 0 ? medianSorted(as) : -0.08
	const medB = bs.length > 0 ? medianSorted(bs) : 0.11
	const [r, g, b] = oklabPixelToSrgb(medL, medA, medB)
	const grassHex = rgbToHex(r, g, b)
	return {
		grassHex,
		grassDarkHex: shiftLightnessHex(grassHex, -0.055),
		grassLightHex: shiftLightnessHex(grassHex, 0.055),
		borderHex: shiftLightnessHex(grassHex, -0.17, 0.85),
		hasGrassPatch64: grassTile.width >= 64 && grassTile.height >= 64
	}
}

function estimateCornerMedianOklab(buf: RgbaBuffer): [number, number, number] {
	const ls: number[] = []
	const as: number[] = []
	const bs: number[] = []
	const w = buf.width
	const h = buf.height
	const patch = Math.min(4, Math.floor(w / 4), Math.floor(h / 4))
	const corners: Array<[number, number]> = [
		[0, 0],
		[w - patch, 0],
		[0, h - patch],
		[w - patch, h - patch]
	]
	for (const [cx, cy] of corners) {
		for (let y = cy; y < cy + patch; y++) {
			for (let x = cx; x < cx + patch; x++) {
				const off = (y * w + x) * 4
				const [L, a, b] = srgbPixelToOklab(buf.data[off]!, buf.data[off + 1]!, buf.data[off + 2]!)
				ls.push(L)
				as.push(a)
				bs.push(b)
			}
		}
	}
	return [medianSorted(ls), medianSorted(as), medianSorted(bs)]
}

/**
 * Attenuates radial vignetting across the inner 32×32 core (8..40) of a 48×48 autotile block
 * in OKLab L only (preserving cobble/pebble micro-details) and softly blends opposite 1px edges.
 */
export function flattenAutotileCenterRgba(block48: RgbaBuffer): RgbaBuffer {
	const src =
		block48.width === 48 && block48.height === 48
			? cloneRgbaBuffer(block48)
			: resizeNearestRgba(block48, 48, 48)
	const size = 32
	const labs: Array<[number, number, number]> = new Array(size * size)
	const lVals: number[] = []

	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const off = ((y + 8) * 48 + (x + 8)) * 4
			const lab = srgbPixelToOklab(src.data[off]!, src.data[off + 1]!, src.data[off + 2]!)
			labs[y * size + x] = lab
			lVals.push(lab[0])
		}
	}
	const medL = medianSorted(lVals)

	// 9×9 wrapped local average in L only
	const corrected: Array<[number, number, number]> = new Array(size * size)
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			let sumL = 0
			for (let dy = -4; dy <= 4; dy++) {
				const wy = (y + dy + size) % size
				for (let dx = -4; dx <= 4; dx++) {
					const wx = (x + dx + size) % size
					sumL += labs[wy * size + wx]![0]
				}
			}
			const lowL = sumL / 81
			const orig = labs[y * size + x]!
			const nextL = Math.max(0, Math.min(1, orig[0] - 0.5 * (lowL - medL)))
			corrected[y * size + x] = [nextL, orig[1], orig[2]]
		}
	}

	// Soft 1px opposite-edge seam blend for clean 2×2 interior tiling
	for (let y = 0; y < size; y++) {
		const left = corrected[y * size]!
		const right = corrected[y * size + (size - 1)]!
		corrected[y * size] = [
			left[0] * 0.6 + right[0] * 0.4,
			left[1] * 0.6 + right[1] * 0.4,
			left[2] * 0.6 + right[2] * 0.4
		]
		corrected[y * size + (size - 1)] = [
			right[0] * 0.6 + left[0] * 0.4,
			right[1] * 0.6 + left[1] * 0.4,
			right[2] * 0.6 + left[2] * 0.4
		]
	}
	for (let x = 0; x < size; x++) {
		const top = corrected[x]!
		const bottom = corrected[(size - 1) * size + x]!
		corrected[x] = [
			top[0] * 0.6 + bottom[0] * 0.4,
			top[1] * 0.6 + bottom[1] * 0.4,
			top[2] * 0.6 + bottom[2] * 0.4
		]
		corrected[(size - 1) * size + x] = [
			bottom[0] * 0.6 + top[0] * 0.4,
			bottom[1] * 0.6 + top[1] * 0.4,
			bottom[2] * 0.6 + top[2] * 0.4
		]
	}

	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const [L, a, b] = corrected[y * size + x]!
			const [r, g, bl] = oklabPixelToSrgb(L, a, b)
			const off = ((y + 8) * 48 + (x + 8)) * 4
			src.data[off] = r
			src.data[off + 1] = g
			src.data[off + 2] = bl
			src.data[off + 3] = 255
		}
	}
	return src
}

/**
 * Re-frames the non-grass terrain footprint of a 48×48 autotile block so its transition rim
 * lands cleanly inside the active 3..7 / 40..44px band.
 */
export function alignAutotileRimRgba(
	block48: RgbaBuffer,
	grassRgb: [number, number, number],
	targetMargin = 3
): RgbaBuffer {
	const src =
		block48.width === 48 && block48.height === 48
			? cloneRgbaBuffer(block48)
			: resizeNearestRgba(block48, 48, 48)
	const cornerLab = estimateCornerMedianOklab(src)
	const grassLab = srgbPixelToOklab(grassRgb[0], grassRgb[1], grassRgb[2])

	const nonGrass = new Uint8Array(48 * 48)
	for (let y = 0; y < 48; y++) {
		for (let x = 0; x < 48; x++) {
			const off = (y * 48 + x) * 4
			const lab = srgbPixelToOklab(src.data[off]!, src.data[off + 1]!, src.data[off + 2]!)
			if (oklabDist3(lab, cornerLab) > 0.085 && oklabDist3(lab, grassLab) > 0.075) {
				nonGrass[y * 48 + x] = 1
			}
		}
	}

	let y0 = -1
	let y1 = -1
	for (let y = 0; y < 48; y++) {
		let count = 0
		for (let x = 12; x < 36; x++) count += nonGrass[y * 48 + x]!
		if (count / 24 >= 0.25) {
			if (y0 < 0) y0 = y
			y1 = y
		}
	}
	let x0 = -1
	let x1 = -1
	for (let x = 0; x < 48; x++) {
		let count = 0
		for (let y = 12; y < 36; y++) count += nonGrass[y * 48 + x]!
		if (count / 24 >= 0.25) {
			if (x0 < 0) x0 = x
			x1 = x
		}
	}

	if (x0 < 0 || y0 < 0) return src
	if (Math.max(x0, y0, 47 - x1, 47 - y1) <= targetMargin + 1) return src

	const cx0 = Math.max(0, x0 - targetMargin)
	const cy0 = Math.max(0, y0 - targetMargin)
	const cx1 = Math.min(48, x1 + 1 + targetMargin)
	const cy1 = Math.min(48, y1 + 1 + targetMargin)
	if (cx1 - cx0 < 16 || cy1 - cy0 < 16) return src

	const cropped = cropRgbaRect(src, cx0, cy0, cx1, cy1)
	return resizeNearestRgba(cropped, 48, 48)
}

/**
 * Keys the outer grass border of a 48×48 autotile block transparent so it overlays seamlessly
 * on top of any grass tile while keeping the inner 32×32 core (8..40) 100% opaque.
 */
export function keyOuterGrassTransparentRgba(
	block48: RgbaBuffer,
	grassRgb: [number, number, number],
	ringPx = 1
): RgbaBuffer {
	const out =
		block48.width === 48 && block48.height === 48
			? cloneRgbaBuffer(block48)
			: resizeNearestRgba(block48, 48, 48)
	const cornerLab = estimateCornerMedianOklab(out)
	const grassLab = srgbPixelToOklab(grassRgb[0], grassRgb[1], grassRgb[2])

	for (let y = 0; y < 48; y++) {
		for (let x = 0; x < 48; x++) {
			const off = (y * 48 + x) * 4
			// Inner 32×32 core stays strictly opaque
			if (x >= 8 && x < 40 && y >= 8 && y < 40) {
				out.data[off + 3] = 255
				continue
			}
			const edgeDist = Math.min(x, 47 - x, y, 47 - y)
			const lab = srgbPixelToOklab(out.data[off]!, out.data[off + 1]!, out.data[off + 2]!)
			const isOuterGrass =
				edgeDist < ringPx ||
				(edgeDist < 6 && (oklabDist3(lab, cornerLab) < 0.085 || oklabDist3(lab, grassLab) < 0.075))
			if (isOuterGrass) {
				out.data[off] = 0
				out.data[off + 1] = 0
				out.data[off + 2] = 0
				out.data[off + 3] = 0
			} else {
				out.data[off + 3] = 255
			}
		}
	}
	return out
}

/**
 * $0 procedural synthesis of the 32×32 concave inner-corner autotile block (centered transparent
 * grass island at +8..+24 bordered by a darkened transition rim sampled from the outer 48×48 block).
 */
export function synthesizeInnerCornerBlockRgba(
	outer48: RgbaBuffer,
	grassRgb: [number, number, number]
): RgbaBuffer {
	const center16 = cropRgbaRect(outer48, 16, 16, 32, 32)
	for (let i = 3; i < center16.data.length; i += 4) center16.data[i] = 255

	const block: RgbaBuffer = {
		width: 32,
		height: 32,
		data: new Uint8ClampedArray(32 * 32 * 4)
	}
	blitOverRgba(block, center16, 0, 0)
	blitOverRgba(block, center16, 16, 0)
	blitOverRgba(block, center16, 0, 16)
	blitOverRgba(block, center16, 16, 16)

	// Estimate transition rim color from the left outer rim strip (x: 4..15, y: 20..28)
	const cLs: number[] = []
	const cAs: number[] = []
	const cBs: number[] = []
	for (let i = 0; i < center16.data.length; i += 4) {
		const [L, a, b] = srgbPixelToOklab(
			center16.data[i]!,
			center16.data[i + 1]!,
			center16.data[i + 2]!
		)
		cLs.push(L)
		cAs.push(a)
		cBs.push(b)
	}
	const cLab: [number, number, number] = [medianSorted(cLs), medianSorted(cAs), medianSorted(cBs)]
	const gLab = srgbPixelToOklab(grassRgb[0], grassRgb[1], grassRgb[2])

	let rimRgb: [number, number, number] | null = null
	let darkestL = Number.POSITIVE_INFINITY
	for (let y = 20; y < 28; y++) {
		for (let x = 4; x < 15; x++) {
			const off = (y * 48 + x) * 4
			if (outer48.data[off + 3]! < 128) continue
			const r = outer48.data[off]!
			const g = outer48.data[off + 1]!
			const b = outer48.data[off + 2]!
			const lab = srgbPixelToOklab(r, g, b)
			if (oklabDist3(lab, gLab) > 0.05 && oklabDist3(lab, cLab) > 0.04 && lab[0] < darkestL) {
				darkestL = lab[0]
				rimRgb = [r, g, b]
			}
		}
	}
	if (!rimRgb) {
		rimRgb = oklabPixelToSrgb(Math.max(0.08, cLab[0] - 0.14), cLab[1], cLab[2])
	}

	for (let y = 0; y < 32; y++) {
		for (let x = 0; x < 32; x++) {
			const dx = Math.abs(x - 15.5) / 5.0
			const dy = Math.abs(y - 15.5) / 4.4
			const metric = Math.pow(dx, 2.8) + Math.pow(dy, 2.8)
			const off = (y * 32 + x) * 4
			if (metric <= 0.88) {
				block.data[off] = 0
				block.data[off + 1] = 0
				block.data[off + 2] = 0
				block.data[off + 3] = 0
			} else if (metric <= 1.32) {
				block.data[off] = rimRgb[0]
				block.data[off + 1] = rimRgb[1]
				block.data[off + 2] = rimRgb[2]
				block.data[off + 3] = 255
			} else {
				block.data[off + 3] = 255
			}
		}
	}
	return block
}

/** $0 synthesis of a 16×48 1-tile-wide vertical strip from outer columns 0..8 and 40..48. */
export function synthesizeVerticalStripRgba(outer48: RgbaBuffer): RgbaBuffer {
	const strip: RgbaBuffer = {
		width: 16,
		height: 48,
		data: new Uint8ClampedArray(16 * 48 * 4)
	}
	const left = cropRgbaRect(outer48, 0, 0, 8, 48)
	const right = cropRgbaRect(outer48, 40, 0, 48, 48)
	blitOverRgba(strip, left, 0, 0)
	blitOverRgba(strip, right, 8, 0)
	return strip
}

/** Full deterministic terrain autotile post-processor (outer 48×48 + inner 32×32 + strip 16×48). */
export function processTerrainAutotileRgba(
	raw48: RgbaBuffer,
	grassTile: RgbaBuffer | null,
	opts: { flattenCenter?: boolean; alignRim?: boolean; fallbackGrassHex?: string } = {}
): AutotileProcessedPack {
	const theme: GrassThemeMeta = grassTile
		? deriveGrassThemeRgba(grassTile)
		: {
				grassHex: opts.fallbackGrassHex ?? '#75a743',
				grassDarkHex: shiftLightnessHex(opts.fallbackGrassHex ?? '#75a743', -0.055),
				grassLightHex: shiftLightnessHex(opts.fallbackGrassHex ?? '#75a743', 0.055),
				borderHex: shiftLightnessHex(opts.fallbackGrassHex ?? '#75a743', -0.17, 0.85),
				hasGrassPatch64: false
			}
	const grassRgb = hexToRgb(theme.grassHex)

	let arr =
		raw48.width === 48 && raw48.height === 48
			? cloneRgbaBuffer(raw48)
			: resizeNearestRgba(raw48, 48, 48)
	if (opts.alignRim !== false) {
		arr = alignAutotileRimRgba(arr, grassRgb)
	}
	if (opts.flattenCenter !== false) {
		arr = flattenAutotileCenterRgba(arr)
	}
	const outer48 = keyOuterGrassTransparentRgba(arr, grassRgb)
	const inner32 = synthesizeInnerCornerBlockRgba(outer48, grassRgb)
	const strip16x48 = synthesizeVerticalStripRgba(outer48)

	return { outer48, inner32, strip16x48, theme }
}

export interface CombinedAtlasInputTerrain {
	id: string
	terrainRole: 'path' | 'soil' | 'pond'
	outer48: RgbaBuffer
	inner32?: RgbaBuffer
	strip16x48?: RgbaBuffer
}

/**
 * Packs the Grass 64×64 patch, all terrain autotile blocks (outer 48×48 + inner 32×32 +
 * vertical 16×48 strip), and optional 4×4 ground decos onto a single 16px-aligned `tileset.png`
 * atlas with exact Godot / Tiled coordinate metadata.
 */
export function packCombinedTerrainAtlasRgba(input: {
	grass?: RgbaBuffer | null
	terrains: CombinedAtlasInputTerrain[]
	decos?: RgbaBuffer | null
}): CombinedTilesetAtlasResult {
	const tileSize = 16
	const entries: CombinedTilesetAtlasEntry[] = []

	// Layout:
	// Row 0 (y=0..64): Grass 64×64 at x=0, Decos (64×64 max) at x=64
	// Rows below (y=64 + idx*48): each terrain gets [outer48 (0..48), inner32 (48..80), strip16x48 (80..96)]
	const topRowH = input.grass || input.decos ? 64 : 0
	const terrainsH = input.terrains.length * 48
	const atlasW = Math.max(128, input.decos ? 64 + input.decos.width : 128)
	const atlasH = Math.max(64, topRowH + terrainsH)

	const atlas: RgbaBuffer = {
		width: atlasW,
		height: atlasH,
		data: new Uint8ClampedArray(atlasW * atlasH * 4)
	}

	let theme: GrassThemeMeta = {
		grassHex: '#75a743',
		grassDarkHex: shiftLightnessHex('#75a743', -0.055),
		grassLightHex: shiftLightnessHex('#75a743', 0.055),
		borderHex: shiftLightnessHex('#75a743', -0.17, 0.85),
		hasGrassPatch64: false
	}

	if (input.grass) {
		const g64: RgbaBuffer = {
			width: 64,
			height: 64,
			data: new Uint8ClampedArray(64 * 64 * 4)
		}
		if (input.grass.width === 64 && input.grass.height === 64) {
			blitOverRgba(g64, input.grass, 0, 0)
		} else {
			for (let ty = 0; ty < 64; ty += input.grass.height) {
				for (let tx = 0; tx < 64; tx += input.grass.width) {
					blitOverRgba(g64, input.grass, tx, ty)
				}
			}
		}
		theme = deriveGrassThemeRgba(g64)
		blitOverRgba(atlas, g64, 0, 0)
		entries.push({
			id: 'grass-patch',
			kind: 'grass-patch',
			terrainRole: 'grass',
			x: 0,
			y: 0,
			width: 64,
			height: 64,
			tileSize
		})
	}

	if (input.decos) {
		blitOverRgba(atlas, input.decos, 64, 0)
		entries.push({
			id: 'ground-decos',
			kind: 'decos',
			x: 64,
			y: 0,
			width: input.decos.width,
			height: input.decos.height,
			tileSize
		})
	}

	input.terrains.forEach((t, idx) => {
		const y = topRowH + idx * 48
		const o48 =
			t.outer48.width === 48 && t.outer48.height === 48
				? t.outer48
				: resizeNearestRgba(t.outer48, 48, 48)
		blitOverRgba(atlas, o48, 0, y)
		entries.push({
			id: `${t.id}-outer`,
			kind: 'autotile-outer',
			terrainRole: t.terrainRole,
			x: 0,
			y,
			width: 48,
			height: 48,
			tileSize
		})
		if (t.inner32) {
			blitOverRgba(atlas, t.inner32, 48, y)
			entries.push({
				id: `${t.id}-inner`,
				kind: 'autotile-inner',
				terrainRole: t.terrainRole,
				x: 48,
				y,
				width: 32,
				height: 32,
				tileSize
			})
		}
		if (t.strip16x48) {
			blitOverRgba(atlas, t.strip16x48, 80, y)
			entries.push({
				id: `${t.id}-strip`,
				kind: 'autotile-strip',
				terrainRole: t.terrainRole,
				x: 80,
				y,
				width: 16,
				height: 48,
				tileSize
			})
		}
	})

	return { atlas, entries, theme }
}
