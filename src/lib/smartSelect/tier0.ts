// Tier-0 Instant Smart Selection Engines (< 5 ms, 0 MB download)
// --------------------------------------------------------------
// Description: Perceptual CIELAB ΔE Smart Wand, edge-snapping Quick Select Brush,
// Color/Luminosity Range, and ImageLab-exclusive 3D Depth Slice & Surface-Normal selectors.

import type { SelectionPoint } from '../types'

// Precomputed sRGB byte -> linear lookup table for fast CIELAB conversion
const SRGB_TO_LIN = new Float32Array(256)
for (let i = 0; i < 256; i++) {
	const c = i / 255
	SRGB_TO_LIN[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function labF(t: number): number {
	return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116
}

/**
 * Converts 8-bit sRGB (0..255) into perceptual D65 CIE L*a*b* ([0..100, -128..127, -128..127]).
 */
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
	const rl = SRGB_TO_LIN[r & 255]!
	const gl = SRGB_TO_LIN[g & 255]!
	const bl = SRGB_TO_LIN[b & 255]!

	// sRGB D65 -> XYZ normalized by D65 white point (0.95047, 1.0, 1.08883)
	const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047
	const y = rl * 0.2126729 + gl * 0.7151522 + bl * 0.072175
	const z = (rl * 0.0193339 + gl * 0.119192 + bl * 0.9503041) / 1.08883

	const fx = labF(x)
	const fy = labF(y)
	const fz = labF(z)
	return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

export function deltaE76(
	labA: readonly [number, number, number],
	labB: readonly [number, number, number]
): number {
	const dL = labA[0] - labB[0]
	const da = labA[1] - labB[1]
	const db = labA[2] - labB[2]
	return Math.sqrt(dL * dL + da * da + db * db)
}

function smoothRamp(dist: number, hardMax: number, softMax: number): number {
	if (dist <= hardMax) return 255
	if (dist >= softMax || softMax <= hardMax) return 0
	const t = (dist - hardMax) / (softMax - hardMax)
	// Smooth Hermite falloff
	const s = 1 - t * t * (3 - 2 * t)
	return Math.max(0, Math.min(255, Math.round(s * 255)))
}

export interface SmartWandOptions {
	/** Perceptual ΔE tolerance (1..100, default 24). */
	tolerance?: number
	/** Flood-fill connected pixels only (true) or match whole image (false). */
	contiguous?: boolean
	/** Anti-aliased softness ratio around threshold (0..0.5, default 0.18). */
	softness?: number
}

/**
 * Perceptual CIELAB Smart Wand: flood-fills or globally matches perceptually similar colors
 * with anti-aliased edge ramp and transparent-region awareness.
 */
export function computeSmartWandAlpha(
	rgba: Uint8ClampedArray,
	w: number,
	h: number,
	seedX: number,
	seedY: number,
	opts: SmartWandOptions = {}
): Uint8Array {
	const total = w * h
	const out = new Uint8Array(total)
	const sx = Math.max(0, Math.min(w - 1, Math.round(seedX)))
	const sy = Math.max(0, Math.min(h - 1, Math.round(seedY)))
	if (w < 1 || h < 1 || rgba.length < total * 4) return out

	const tol = Math.max(1, Math.min(100, opts.tolerance ?? 24))
	const contiguous = opts.contiguous ?? true
	const softRatio = Math.max(0, Math.min(0.6, opts.softness ?? 0.18))
	const hardMax = tol * (1 - softRatio * 0.5)
	const softMax = tol * (1 + softRatio)

	const seedOff = (sy * w + sx) * 4
	const seedA = rgba[seedOff + 3]!
	const matchingTransparent = seedA < 16
	const seedLab = rgbToLab(rgba[seedOff]!, rgba[seedOff + 1]!, rgba[seedOff + 2]!)

	const evalPixel = (idx: number): number => {
		const o = idx * 4
		const a = rgba[o + 3]!
		if (matchingTransparent) {
			return a < 16 ? 255 : a < 48 ? Math.round(((48 - a) / 32) * 255) : 0
		}
		if (a < 16) return 0
		const lab = rgbToLab(rgba[o]!, rgba[o + 1]!, rgba[o + 2]!)
		const d = deltaE76(seedLab, lab)
		return smoothRamp(d, hardMax, softMax)
	}

	if (!contiguous) {
		for (let i = 0; i < total; i++) out[i] = evalPixel(i)
		return out
	}

	const visited = new Uint8Array(total)
	const queue = new Int32Array(total)
	let head = 0
	let tail = 0
	const startIdx = sy * w + sx
	visited[startIdx] = 1
	out[startIdx] = 255
	queue[tail++] = startIdx

	while (head < tail) {
		const idx = queue[head++]!
		const x = idx % w
		const y = (idx - x) / w

		// 4-connected neighbors
		if (x > 0) {
			const n = idx - 1
			if (!visited[n]) {
				visited[n] = 1
				const score = evalPixel(n)
				if (score > 0) {
					out[n] = score
					if (score >= 96) queue[tail++] = n
				}
			}
		}
		if (x + 1 < w) {
			const n = idx + 1
			if (!visited[n]) {
				visited[n] = 1
				const score = evalPixel(n)
				if (score > 0) {
					out[n] = score
					if (score >= 96) queue[tail++] = n
				}
			}
		}
		if (y > 0) {
			const n = idx - w
			if (!visited[n]) {
				visited[n] = 1
				const score = evalPixel(n)
				if (score > 0) {
					out[n] = score
					if (score >= 96) queue[tail++] = n
				}
			}
		}
		if (y + 1 < h) {
			const n = idx + w
			if (!visited[n]) {
				visited[n] = 1
				const score = evalPixel(n)
				if (score > 0) {
					out[n] = score
					if (score >= 96) queue[tail++] = n
				}
			}
		}
	}

	return out
}

export interface SmartBrushOptions {
	/** Perceptual edge tolerance (6..70, default 22). */
	tolerance?: number
	/** Maximum expansion radius beyond stroke footprint in buffer pixels (default 42). */
	maxGrowPx?: number
}

/**
 * Quick Select Edge-Snapping Brush:
 * Samples representative CIELAB swatches along the user's brush path and grows outward while
 * halting on local perceptual color gradients (magnetic edge-snap).
 */
export function computeSmartBrushAlpha(
	rgba: Uint8ClampedArray,
	w: number,
	h: number,
	strokePts: SelectionPoint[],
	brushRadiusPx: number,
	opts: SmartBrushOptions = {}
): Uint8Array {
	const total = w * h
	const out = new Uint8Array(total)
	if (w < 1 || h < 1 || strokePts.length === 0 || rgba.length < total * 4) return out

	const tol = Math.max(6, Math.min(70, opts.tolerance ?? 22))
	const r = Math.max(2, Math.round(brushRadiusPx))
	const maxGrow = Math.max(r + 6, Math.min(120, opts.maxGrowPx ?? r * 3))
	const maxGrowSq = maxGrow * maxGrow

	// Collect up to 16 perceptual seed clusters along the stroke
	const seeds: Array<[number, number, number]> = []
	const step = Math.max(1, Math.floor(strokePts.length / 16))
	for (let i = 0; i < strokePts.length; i += step) {
		const pt = strokePts[i]!
		const px = Math.max(0, Math.min(w - 1, Math.round(pt.x)))
		const py = Math.max(0, Math.min(h - 1, Math.round(pt.y)))
		const o = (py * w + px) * 4
		if (rgba[o + 3]! >= 16) {
			const lab = rgbToLab(rgba[o]!, rgba[o + 1]!, rgba[o + 2]!)
			// Keep distinct clusters only (ΔE > 5) for speed
			if (!seeds.some((s) => deltaE76(s, lab) < 5)) {
				seeds.push(lab)
			}
		}
	}
	if (seeds.length === 0) return out

	// Mark direct stroke footprint as seeds & track nearest stroke anchor distance
	const visited = new Uint8Array(total)
	const queue = new Int32Array(total)
	const originIdx = new Int32Array(total)
	let head = 0
	let tail = 0

	const pushSeed = (px: number, py: number) => {
		const idx = py * w + px
		if (visited[idx]) return
		visited[idx] = 1
		out[idx] = 255
		originIdx[idx] = idx
		queue[tail++] = idx
	}

	for (const pt of strokePts) {
		const cx = Math.max(0, Math.min(w - 1, Math.round(pt.x)))
		const cy = Math.max(0, Math.min(h - 1, Math.round(pt.y)))
		const x0 = Math.max(0, cx - r)
		const x1 = Math.min(w - 1, cx + r)
		const y0 = Math.max(0, cy - r)
		const y1 = Math.min(h - 1, cy + r)
		const rSq = r * r
		for (let y = y0; y <= y1; y++) {
			const dy = y - cy
			for (let x = x0; x <= x1; x++) {
				const dx = x - cx
				if (dx * dx + dy * dy <= rSq) {
					pushSeed(x, y)
				}
			}
		}
	}

	const minClusterDist = (lab: [number, number, number]): number => {
		let best = Infinity
		for (let i = 0; i < seeds.length; i++) {
			const d = deltaE76(seeds[i]!, lab)
			if (d < best) best = d
		}
		return best
	}

	const edgeStop = tol * 0.85

	while (head < tail) {
		const idx = queue[head++]!
		const x = idx % w
		const y = (idx - x) / w
		const o = idx * 4
		const curLab = rgbToLab(rgba[o]!, rgba[o + 1]!, rgba[o + 2]!)
		const anchor = originIdx[idx]!
		const ax = anchor % w
		const ay = (anchor - ax) / w

		const tryNeighbor = (nx: number, ny: number) => {
			const nIdx = ny * w + nx
			if (visited[nIdx]) return
			const dx = nx - ax
			const dy = ny - ay
			if (dx * dx + dy * dy > maxGrowSq) return
			visited[nIdx] = 1
			const no = nIdx * 4
			if (rgba[no + 3]! < 16) return
			const nLab = rgbToLab(rgba[no]!, rgba[no + 1]!, rgba[no + 2]!)
			// Stop if we cross a sharp local contrast boundary OR drift far from stroke color clusters
			const stepDelta = deltaE76(curLab, nLab)
			if (stepDelta > edgeStop) return
			const clusterDelta = minClusterDist(nLab)
			const score = smoothRamp(clusterDelta, tol * 0.78, tol * 1.18)
			if (score > 0) {
				out[nIdx] = score
				if (score >= 112) {
					originIdx[nIdx] = anchor
					queue[tail++] = nIdx
				}
			}
		}

		if (x > 0) tryNeighbor(x - 1, y)
		if (x + 1 < w) tryNeighbor(x + 1, y)
		if (y > 0) tryNeighbor(x, y - 1)
		if (y + 1 < h) tryNeighbor(x, y + 1)
	}

	return out
}

/**
 * Perceptual CIELAB Color Range selector with smooth fuzziness falloff.
 */
export function computeColorRangeAlpha(
	rgba: Uint8ClampedArray,
	w: number,
	h: number,
	targetRgb: readonly [number, number, number],
	fuzziness = 28
): Uint8Array {
	const total = w * h
	const out = new Uint8Array(total)
	if (w < 1 || h < 1 || rgba.length < total * 4) return out

	const targetLab = rgbToLab(targetRgb[0], targetRgb[1], targetRgb[2])
	const tol = Math.max(2, Math.min(100, fuzziness))
	const hardMax = tol * 0.55
	const softMax = tol * 1.35

	for (let i = 0; i < total; i++) {
		const o = i * 4
		if (rgba[o + 3]! < 16) continue
		const d = deltaE76(targetLab, rgbToLab(rgba[o]!, rgba[o + 1]!, rgba[o + 2]!))
		out[i] = smoothRamp(d, hardMax, softMax)
	}
	return out
}

/**
 * Smooth Rec. 709 Luminosity Mask / Range selector (e.g., Shadows, Midtones, Highlights).
 */
export function computeLuminosityRangeAlpha(
	rgba: Uint8ClampedArray,
	w: number,
	h: number,
	minLuma: number,
	maxLuma: number,
	softness = 0.12
): Uint8Array {
	const total = w * h
	const out = new Uint8Array(total)
	if (w < 1 || h < 1 || rgba.length < total * 4) return out

	const lo = Math.max(0, Math.min(1, Math.min(minLuma, maxLuma)))
	const hi = Math.max(0, Math.min(1, Math.max(minLuma, maxLuma)))
	const soft = Math.max(0.01, Math.min(0.45, softness))

	for (let i = 0; i < total; i++) {
		const o = i * 4
		const a = rgba[o + 3]!
		if (a < 16) continue
		const luma = (0.2126 * rgba[o]! + 0.7152 * rgba[o + 1]! + 0.0722 * rgba[o + 2]!) / 255
		let weight = 1
		if (luma < lo) {
			weight = Math.max(0, 1 - (lo - luma) / soft)
		} else if (luma > hi) {
			weight = Math.max(0, 1 - (luma - hi) / soft)
		}
		if (weight > 0) {
			const s = weight * weight * (3 - 2 * weight)
			out[i] = Math.round(s * (a / 255) * 255)
		}
	}
	return out
}

/**
 * ImageLab-exclusive 3D Depth Slice selector using a layer's normalized depth map (0=far, 1=near).
 */
export function computeDepthRangeAlpha(
	depthRgba: Uint8ClampedArray,
	w: number,
	h: number,
	minDepth: number,
	maxDepth: number,
	softness = 0.08
): Uint8Array {
	const total = w * h
	const out = new Uint8Array(total)
	if (w < 1 || h < 1 || depthRgba.length < total * 4) return out

	const lo = Math.max(0, Math.min(1, Math.min(minDepth, maxDepth)))
	const hi = Math.max(0, Math.min(1, Math.max(minDepth, maxDepth)))
	const soft = Math.max(0.01, Math.min(0.4, softness))

	for (let i = 0; i < total; i++) {
		const o = i * 4
		if (depthRgba[o + 3]! < 16) continue
		const d = depthRgba[o]! / 255
		let weight = 1
		if (d < lo) weight = Math.max(0, 1 - (lo - d) / soft)
		else if (d > hi) weight = Math.max(0, 1 - (d - hi) / soft)
		if (weight > 0) {
			const s = weight * weight * (3 - 2 * weight)
			out[i] = Math.round(s * 255)
		}
	}
	return out
}

/**
 * ImageLab-exclusive 3D Surface-Normal selector: selects pixels whose 3D surface orientation
 * falls within `maxAngleDeg` of the clicked seed normal.
 */
export function computeNormalAngleAlpha(
	normalRgba: Uint8ClampedArray,
	w: number,
	h: number,
	seedX: number,
	seedY: number,
	maxAngleDeg = 28,
	softnessDeg = 10
): Uint8Array {
	const total = w * h
	const out = new Uint8Array(total)
	if (w < 1 || h < 1 || normalRgba.length < total * 4) return out

	const sx = Math.max(0, Math.min(w - 1, Math.round(seedX)))
	const sy = Math.max(0, Math.min(h - 1, Math.round(seedY)))
	const so = (sy * w + sx) * 4
	if (normalRgba[so + 3]! < 16) return out

	const decodeVec = (o: number): [number, number, number] => {
		const nx = (normalRgba[o]! / 255) * 2 - 1
		const ny = (normalRgba[o + 1]! / 255) * 2 - 1
		const nz = (normalRgba[o + 2]! / 255) * 2 - 1
		const len = Math.hypot(nx, ny, nz)
		if (len < 1e-4) return [0, 0, 1]
		return [nx / len, ny / len, nz / len]
	}

	const ref = decodeVec(so)
	const hardDeg = Math.max(2, Math.min(120, maxAngleDeg))
	const softDeg = hardDeg + Math.max(2, Math.min(45, softnessDeg))

	for (let i = 0; i < total; i++) {
		const o = i * 4
		if (normalRgba[o + 3]! < 16) continue
		const v = decodeVec(o)
		const dot = Math.max(-1, Math.min(1, ref[0] * v[0] + ref[1] * v[1] + ref[2] * v[2]))
		const angleDeg = (Math.acos(dot) * 180) / Math.PI
		out[i] = smoothRamp(angleDeg, hardDeg, softDeg)
	}
	return out
}
