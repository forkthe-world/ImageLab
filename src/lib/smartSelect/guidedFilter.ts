// Fast Guided Filter Edge Matting & Trimap Boundary Refine (0 MB, O(W*H))
// -----------------------------------------------------------------------
// Description: He-Sun-Tang O(1)-per-pixel Guided Image Filter that aligns rough binary or
// neural selection masks onto fine hair strands, glass edges, and high-contrast contours
// across an automatically computed trimap boundary band.

import { morphAlphaBuffer } from '../selectionMask'

/**
 * Separable O(W*H) box mean filter using sliding sums.
 */
function boxMean(src: Float32Array, w: number, h: number, r: number): Float32Array {
	const tmp = new Float32Array(w * h)
	const out = new Float32Array(w * h)
	const rad = Math.max(1, Math.round(r))

	// Horizontal running sum
	for (let y = 0; y < h; y++) {
		const row = y * w
		let sum = 0
		const initEnd = Math.min(w - 1, rad)
		for (let x = 0; x <= initEnd; x++) sum += src[row + x]!
		for (let x = 0; x < w; x++) {
			const x0 = Math.max(0, x - rad)
			const x1 = Math.min(w - 1, x + rad)
			if (x > 0) {
				const addX = x + rad
				if (addX < w) sum += src[row + addX]!
				const remX = x - rad - 1
				if (remX >= 0) sum -= src[row + remX]!
			}
			tmp[row + x] = sum / (x1 - x0 + 1)
		}
	}

	// Vertical running sum
	for (let x = 0; x < w; x++) {
		let sum = 0
		const initEnd = Math.min(h - 1, rad)
		for (let y = 0; y <= initEnd; y++) sum += tmp[y * w + x]!
		for (let y = 0; y < h; y++) {
			const y0 = Math.max(0, y - rad)
			const y1 = Math.min(h - 1, y + rad)
			if (y > 0) {
				const addY = y + rad
				if (addY < h) sum += tmp[addY * w + x]!
				const remY = y - rad - 1
				if (remY >= 0) sum -= tmp[remY * w + x]!
			}
			out[y * w + x] = sum / (y1 - y0 + 1)
		}
	}

	return out
}

/**
 * Runs a single-channel luminance-guided Fast Guided Filter on a normalized alpha mask.
 * Smoothly transfers sharp image edges (hair, foliage, product silhouettes) into the mask.
 */
export function guidedFilterAlpha(
	guideRgba: Uint8ClampedArray,
	rawAlpha: Uint8Array,
	w: number,
	h: number,
	radius = 6,
	eps = 0.0025
): Uint8Array {
	const total = w * h
	if (total < 4 || guideRgba.length < total * 4 || rawAlpha.length < total) {
		return new Uint8Array(rawAlpha)
	}

	const I = new Float32Array(total)
	const P = new Float32Array(total)
	const II = new Float32Array(total)
	const IP = new Float32Array(total)

	for (let i = 0; i < total; i++) {
		const o = i * 4
		const g =
			(0.2126 * guideRgba[o]! + 0.7152 * guideRgba[o + 1]! + 0.0722 * guideRgba[o + 2]!) / 255
		const p = rawAlpha[i]! / 255
		I[i] = g
		P[i] = p
		II[i] = g * g
		IP[i] = g * p
	}

	const r = Math.max(1, Math.min(24, Math.round(radius)))
	const meanI = boxMean(I, w, h, r)
	const meanP = boxMean(P, w, h, r)
	const meanII = boxMean(II, w, h, r)
	const meanIP = boxMean(IP, w, h, r)

	const A = new Float32Array(total)
	const B = new Float32Array(total)
	const safeEps = Math.max(1e-5, eps)

	for (let i = 0; i < total; i++) {
		const varI = Math.max(0, meanII[i]! - meanI[i]! * meanI[i]!)
		const covIP = meanIP[i]! - meanI[i]! * meanP[i]!
		const a = covIP / (varI + safeEps)
		A[i] = a
		B[i] = meanP[i]! - a * meanI[i]!
	}

	const meanA = boxMean(A, w, h, r)
	const meanB = boxMean(B, w, h, r)

	const out = new Uint8Array(total)
	for (let i = 0; i < total; i++) {
		const q = meanA[i]! * I[i]! + meanB[i]!
		out[i] = Math.max(0, Math.min(255, Math.round(q * 255)))
	}
	return out
}

export interface RefineEdgeOptions {
	/** Guided filter window radius in pixels (default 6). */
	radius?: number
	/** Edge-preservation regularization (smaller = sharper edge snap, default 0.002). */
	eps?: number
	/** Optional Expand (>0) / Contract (<0) edge shift in pixels before matting. */
	shiftPx?: number
	/** Trimap band width around contour (preserves solid interior/exterior, default = radius + 2). */
	bandPx?: number
	/** Optional S-curve edge contrast boost (0..1, default 0.15). */
	contrast?: number
}

/**
 * Studio "Refine Edges" pipeline:
 * 1. Optional Shift Edge (expand/contract).
 * 2. Auto-computes a narrow boundary trimap band (dilate - erode).
 * 3. Runs Fast Guided Filter using the layer's actual RGB pixels across the trimap band,
 *    preserving 100% solid interior and 0% exterior while snapping boundary strands cleanly.
 */
export function refineSelectionEdgeAlpha(
	guideRgba: Uint8ClampedArray,
	rawAlpha: Uint8Array,
	w: number,
	h: number,
	opts: RefineEdgeOptions = {}
): Uint8Array {
	const shifted =
		opts.shiftPx && Math.abs(opts.shiftPx) >= 0.5
			? morphAlphaBuffer(rawAlpha, w, h, opts.shiftPx)
			: rawAlpha

	const radius = Math.max(2, Math.min(20, Math.round(opts.radius ?? 6)))
	const eps = opts.eps ?? 0.002
	const band = Math.max(2, Math.min(24, Math.round(opts.bandPx ?? radius + 2)))
	const contrast = Math.max(0, Math.min(1, opts.contrast ?? 0.15))

	const filtered = guidedFilterAlpha(guideRgba, shifted, w, h, radius, eps)
	const dilated = morphAlphaBuffer(shifted, w, h, band)
	const eroded = morphAlphaBuffer(shifted, w, h, -band)

	const out = new Uint8Array(w * h)
	const gain = 1 + contrast * 2.2
	for (let i = 0; i < out.length; i++) {
		const isBand = dilated[i]! > eroded[i]!
		if (!isBand) {
			out[i] = shifted[i]!
		} else {
			let v = filtered[i]! / 255
			if (contrast > 0.01) {
				v = Math.max(0, Math.min(1, (v - 0.5) * gain + 0.5))
			}
			out[i] = Math.round(v * 255)
		}
	}
	return out
}
