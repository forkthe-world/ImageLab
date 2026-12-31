// 1-Click Frequency Separation (Gaussian & Edge-Preserving Bilateral) & 50%-Gray D&B
// ----------------------------------------------------------------------------------
// Description: Pure typed-array signal separation engine for portrait skin & luxury jewelry retouching.
// Computes Low-Frequency (Tone & Color) + High-Frequency (Texture) layers calibrated 1:1 to ImageLab's
// WebGL2 `linear-light` shader (`clamp(low + 2*high - 1, 0, 1)`) with <= 1/255 max reconstruction error.

export type FrequencySeparationMethod = 'gaussian' | 'bilateral'

export interface FrequencySeparationOptions {
	method: FrequencySeparationMethod
	/** Blur radius in pixels (1..24). Skin pores typically 3-8px; macro jewelry 2-6px. */
	radius: number
	/** Edge-preserving range sigma in 0..100 gray levels (used when method === 'bilateral'). Default 28. */
	edgeThreshold?: number
}

export interface FrequencySeparationResult {
	lowRgba: Uint8ClampedArray
	highRgba: Uint8ClampedArray
	width: number
	height: number
}

function clampByte(v: number): number {
	return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v)
}

function buildGaussianKernel(radius: number): Float32Array {
	const r = Math.max(1, Math.min(32, Math.round(radius)))
	const sigma = Math.max(0.5, r * 0.48)
	const inv2s2 = 1 / (2 * sigma * sigma)
	const size = r * 2 + 1
	const k = new Float32Array(size)
	let sum = 0
	for (let i = -r; i <= r; i++) {
		const w = Math.exp(-(i * i) * inv2s2)
		k[i + r] = w
		sum += w
	}
	for (let i = 0; i < size; i++) k[i] = k[i]! / sum
	return k
}

/** Separable 1D Gaussian low-pass filter (edge-clamped, alpha-preserved). */
export function computeGaussianLowPass(
	src: Uint8ClampedArray,
	width: number,
	height: number,
	radius: number
): Uint8ClampedArray {
	const r = Math.max(1, Math.min(32, Math.round(radius)))
	const kernel = buildGaussianKernel(r)
	const tmp = new Float32Array(width * height * 3)
	const out = new Uint8ClampedArray(width * height * 4)

	// Horizontal pass
	for (let y = 0; y < height; y++) {
		const row = y * width
		for (let x = 0; x < width; x++) {
			let sr = 0
			let sg = 0
			let sb = 0
			for (let d = -r; d <= r; d++) {
				const nx = x + d < 0 ? 0 : x + d >= width ? width - 1 : x + d
				const w = kernel[d + r]!
				const p = (row + nx) * 4
				sr += src[p]! * w
				sg += src[p + 1]! * w
				sb += src[p + 2]! * w
			}
			const t = (row + x) * 3
			tmp[t] = sr
			tmp[t + 1] = sg
			tmp[t + 2] = sb
		}
	}

	// Vertical pass
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			let sr = 0
			let sg = 0
			let sb = 0
			for (let d = -r; d <= r; d++) {
				const ny = y + d < 0 ? 0 : y + d >= height ? height - 1 : y + d
				const w = kernel[d + r]!
				const t = (ny * width + x) * 3
				sr += tmp[t]! * w
				sg += tmp[t + 1]! * w
				sb += tmp[t + 2]! * w
			}
			const p = (y * width + x) * 4
			out[p] = clampByte(sr)
			out[p + 1] = clampByte(sg)
			out[p + 2] = clampByte(sb)
			out[p + 3] = src[p + 3]!
		}
	}

	return out
}

/**
 * Separable Edge-Preserving Bilateral / Surface Blur:
 * Smooths tonal blotches within homogeneous regions while preserving razor-sharp edges
 * (gold bezels, gemstone facets, eyelashes, hairlines) with zero dark/bright haloing!
 */
export function computeBilateralLowPass(
	src: Uint8ClampedArray,
	width: number,
	height: number,
	radius: number,
	edgeThreshold = 28
): Uint8ClampedArray {
	const r = Math.max(1, Math.min(24, Math.round(radius)))
	const spatialKernel = buildGaussianKernel(r)
	const sigmaRange = Math.max(4, Math.min(120, edgeThreshold))
	const inv2sr2 = 1 / (2 * sigmaRange * sigmaRange)

	// Precompute range-weight LUT for squared RGB distance (fast O(1) lookup!)
	const maxDistSq = 255 * 255 * 3
	const lutSize = 4096
	const lutScale = (lutSize - 1) / maxDistSq
	const rangeLut = new Float32Array(lutSize)
	for (let i = 0; i < lutSize; i++) {
		const distSq = i / lutScale
		// Average per-channel squared difference (distSq / 3)
		rangeLut[i] = Math.exp(-(distSq / 3) * inv2sr2)
	}

	const tmp = new Float32Array(width * height * 3)
	const out = new Uint8ClampedArray(width * height * 4)

	// Horizontal edge-preserving pass
	for (let y = 0; y < height; y++) {
		const row = y * width
		for (let x = 0; x < width; x++) {
			const cp = (row + x) * 4
			const cr = src[cp]!
			const cg = src[cp + 1]!
			const cb = src[cp + 2]!
			let sr = 0
			let sg = 0
			let sb = 0
			let sw = 0
			for (let d = -r; d <= r; d++) {
				const nx = x + d < 0 ? 0 : x + d >= width ? width - 1 : x + d
				const np = (row + nx) * 4
				const nr = src[np]!
				const ng = src[np + 1]!
				const nb = src[np + 2]!
				const dr = nr - cr
				const dg = ng - cg
				const db = nb - cb
				const dSq = dr * dr + dg * dg + db * db
				const rw = rangeLut[Math.min(lutSize - 1, Math.round(dSq * lutScale))]!
				const w = spatialKernel[d + r]! * rw
				sr += nr * w
				sg += ng * w
				sb += nb * w
				sw += w
			}
			const t = (row + x) * 3
			const inv = sw > 1e-6 ? 1 / sw : 1
			tmp[t] = sr * inv
			tmp[t + 1] = sg * inv
			tmp[t + 2] = sb * inv
		}
	}

	// Vertical edge-preserving pass
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const ct = (y * width + x) * 3
			const cr = tmp[ct]!
			const cg = tmp[ct + 1]!
			const cb = tmp[ct + 2]!
			let sr = 0
			let sg = 0
			let sb = 0
			let sw = 0
			for (let d = -r; d <= r; d++) {
				const ny = y + d < 0 ? 0 : y + d >= height ? height - 1 : y + d
				const nt = (ny * width + x) * 3
				const nr = tmp[nt]!
				const ng = tmp[nt + 1]!
				const nb = tmp[nt + 2]!
				const dr = nr - cr
				const dg = ng - cg
				const db = nb - cb
				const dSq = dr * dr + dg * dg + db * db
				const rw = rangeLut[Math.min(lutSize - 1, Math.round(dSq * lutScale))]!
				const w = spatialKernel[d + r]! * rw
				sr += nr * w
				sg += ng * w
				sb += nb * w
				sw += w
			}
			const p = (y * width + x) * 4
			const inv = sw > 1e-6 ? 1 / sw : 1
			out[p] = clampByte(sr * inv)
			out[p + 1] = clampByte(sg * inv)
			out[p + 2] = clampByte(sb * inv)
			out[p + 3] = src[p + 3]!
		}
	}

	return out
}

/**
 * Separates an RGBA image into Low (Tone & Color) and High (Texture, Linear Light) layers.
 * Calibrated 1:1 to `clamp(low + 2 * high - 255, 0, 255)` (max error <= 1/255 everywhere!).
 */
export function computeFrequencySeparation(
	sourceRgba: Uint8ClampedArray,
	width: number,
	height: number,
	opts: FrequencySeparationOptions
): FrequencySeparationResult {
	const lowRgba =
		opts.method === 'bilateral'
			? computeBilateralLowPass(sourceRgba, width, height, opts.radius, opts.edgeThreshold ?? 28)
			: computeGaussianLowPass(sourceRgba, width, height, opts.radius)

	const highRgba = new Uint8ClampedArray(width * height * 4)
	for (let i = 0; i < width * height; i++) {
		const p = i * 4
		highRgba[p] = clampByte(Math.round((sourceRgba[p]! - lowRgba[p]! + 255) * 0.5))
		highRgba[p + 1] = clampByte(Math.round((sourceRgba[p + 1]! - lowRgba[p + 1]! + 255) * 0.5))
		highRgba[p + 2] = clampByte(Math.round((sourceRgba[p + 2]! - lowRgba[p + 2]! + 255) * 0.5))
		highRgba[p + 3] = sourceRgba[p + 3]!
	}

	return { lowRgba, highRgba, width, height }
}

/** Exact CPU reference of ImageLab WebGL2 `linear-light` blend (`clamp(low + 2*high - 1, 0, 1)`). */
export function reconstructLinearLightRgba(
	lowRgba: Uint8ClampedArray,
	highRgba: Uint8ClampedArray,
	width: number,
	height: number
): Uint8ClampedArray {
	const out = new Uint8ClampedArray(width * height * 4)
	for (let i = 0; i < width * height; i++) {
		const p = i * 4
		out[p] = clampByte(lowRgba[p]! + 2 * highRgba[p]! - 255)
		out[p + 1] = clampByte(lowRgba[p + 1]! + 2 * highRgba[p + 1]! - 255)
		out[p + 2] = clampByte(lowRgba[p + 2]! + 2 * highRgba[p + 2]! - 255)
		out[p + 3] = lowRgba[p + 3]!
	}
	return out
}

/** Builds a 50%-gray (`#808080`) RGBA buffer for non-destructive Soft Light Dodge & Burn layers. */
export function buildNeutralGrayRgba(width: number, height: number): Uint8ClampedArray {
	const out = new Uint8ClampedArray(width * height * 4)
	for (let i = 0; i < width * height; i++) {
		const p = i * 4
		out[p] = 128
		out[p + 1] = 128
		out[p + 2] = 128
		out[p + 3] = 255
	}
	return out
}
