// Real-Time RGB & Rec. 709 Luma Scopes
// --------------------------------------
// Description: Pure RGBA histogram computation with shadow/highlight clipping diagnostics.

export interface HistogramReport {
	bins: number
	r: number[]
	g: number[]
	b: number[]
	luma: number[]
	avgLuma: number
	clippedShadowsPct: number
	clippedHighlightsPct: number
	sampleCount: number
}

export function computeHistogramBins(rgba: Uint8ClampedArray, bins = 64): HistogramReport {
	const nBins = Math.max(8, Math.min(256, Math.round(bins)))
	const rRaw = new Uint32Array(nBins)
	const gRaw = new Uint32Array(nBins)
	const bRaw = new Uint32Array(nBins)
	const lRaw = new Uint32Array(nBins)

	let sampleCount = 0
	let lumaSum = 0
	let shadowClipCount = 0
	let highlightClipCount = 0

	for (let i = 0; i + 3 < rgba.length; i += 4) {
		const a = rgba[i + 3]
		if (a < 8) continue
		const r = rgba[i]
		const g = rgba[i + 1]
		const b = rgba[i + 2]
		const y = 0.2126 * r + 0.7152 * g + 0.0722 * b

		sampleCount++
		lumaSum += y / 255
		if (y <= 4) shadowClipCount++
		if (y >= 251) highlightClipCount++

		const ri = Math.min(nBins - 1, Math.floor((r / 256) * nBins))
		const gi = Math.min(nBins - 1, Math.floor((g / 256) * nBins))
		const bi = Math.min(nBins - 1, Math.floor((b / 256) * nBins))
		const li = Math.min(nBins - 1, Math.floor((y / 256) * nBins))
		rRaw[ri]++
		gRaw[gi]++
		bRaw[bi]++
		lRaw[li]++
	}

	let maxPeak = 1
	for (let k = 0; k < nBins; k++) {
		if (rRaw[k] > maxPeak) maxPeak = rRaw[k]
		if (gRaw[k] > maxPeak) maxPeak = gRaw[k]
		if (bRaw[k] > maxPeak) maxPeak = bRaw[k]
		if (lRaw[k] > maxPeak) maxPeak = lRaw[k]
	}

	const rNorm = new Array<number>(nBins)
	const gNorm = new Array<number>(nBins)
	const bNorm = new Array<number>(nBins)
	const lNorm = new Array<number>(nBins)
	for (let k = 0; k < nBins; k++) {
		rNorm[k] = rRaw[k] / maxPeak
		gNorm[k] = gRaw[k] / maxPeak
		bNorm[k] = bRaw[k] / maxPeak
		lNorm[k] = lRaw[k] / maxPeak
	}

	return {
		bins: nBins,
		r: rNorm,
		g: gNorm,
		b: bNorm,
		luma: lNorm,
		avgLuma: sampleCount > 0 ? lumaSum / sampleCount : 0,
		clippedShadowsPct: sampleCount > 0 ? (shadowClipCount / sampleCount) * 100 : 0,
		clippedHighlightsPct: sampleCount > 0 ? (highlightClipCount / sampleCount) * 100 : 0,
		sampleCount
	}
}

export interface ParadeReport {
	cols: number
	rows: number
	r: Float32Array
	g: Float32Array
	b: Float32Array
	sampleCount: number
}

/**
 * Computes 3-channel RGB Waveform Parade density maps (horizontal column x channel intensity).
 */
export function computeParadeBins(
	rgba: Uint8ClampedArray,
	srcWidth: number,
	srcHeight: number,
	cols = 64,
	rows = 48
): ParadeReport {
	const c = Math.max(8, Math.min(128, Math.round(cols)))
	const rBins = Math.max(8, Math.min(96, Math.round(rows)))
	const r = new Float32Array(c * rBins)
	const g = new Float32Array(c * rBins)
	const b = new Float32Array(c * rBins)
	if (srcWidth <= 0 || srcHeight <= 0) {
		return { cols: c, rows: rBins, r, g, b, sampleCount: 0 }
	}
	let sampleCount = 0
	for (let y = 0; y < srcHeight; y++) {
		for (let x = 0; x < srcWidth; x++) {
			const idx = (y * srcWidth + x) * 4
			if (idx + 3 >= rgba.length || rgba[idx + 3]! < 8) continue
			const col = Math.min(c - 1, Math.floor((x / srcWidth) * c))
			const ri = Math.min(rBins - 1, Math.floor((rgba[idx]! / 256) * rBins))
			const gi = Math.min(rBins - 1, Math.floor((rgba[idx + 1]! / 256) * rBins))
			const bi = Math.min(rBins - 1, Math.floor((rgba[idx + 2]! / 256) * rBins))
			r[col * rBins + ri]++
			g[col * rBins + gi]++
			b[col * rBins + bi]++
			sampleCount++
		}
	}
	let maxV = 1
	for (let i = 0; i < r.length; i++) {
		if (r[i]! > maxV) maxV = r[i]!
		if (g[i]! > maxV) maxV = g[i]!
		if (b[i]! > maxV) maxV = b[i]!
	}
	const inv = 1 / maxV
	for (let i = 0; i < r.length; i++) {
		r[i] = Math.min(1, Math.sqrt(r[i]! * inv))
		g[i] = Math.min(1, Math.sqrt(g[i]! * inv))
		b[i] = Math.min(1, Math.sqrt(b[i]! * inv))
	}
	return { cols: c, rows: rBins, r, g, b, sampleCount }
}

export interface VectorscopeReport {
	size: number
	density: Float32Array
	sampleCount: number
}

/**
 * Computes Rec. 709 Cb/Cr chroma density scatter for a polar Vectorscope display.
 */
export function computeVectorscopeBins(rgba: Uint8ClampedArray, size = 96): VectorscopeReport {
	const s = Math.max(32, Math.min(160, Math.round(size)))
	const density = new Float32Array(s * s)
	let sampleCount = 0
	const half = s * 0.5
	const radius = half * 0.88
	for (let i = 0; i + 3 < rgba.length; i += 4) {
		if (rgba[i + 3]! < 8) continue
		const rn = rgba[i]! / 255
		const gn = rgba[i + 1]! / 255
		const bn = rgba[i + 2]! / 255
		const y = 0.2126 * rn + 0.7152 * gn + 0.0722 * bn
		const cb = (bn - y) / 1.8556 // [-0.5, +0.5]
		const cr = (rn - y) / 1.5748 // [-0.5, +0.5]
		const px = Math.round(half + cb * 2 * radius)
		const py = Math.round(half - cr * 2 * radius)
		if (px >= 0 && px < s && py >= 0 && py < s) {
			density[py * s + px]++
			sampleCount++
		}
	}
	let maxV = 1
	for (let i = 0; i < density.length; i++) {
		if (density[i]! > maxV) maxV = density[i]!
	}
	const inv = 1 / Math.log1p(maxV)
	for (let i = 0; i < density.length; i++) {
		density[i] = density[i]! > 0 ? Math.log1p(density[i]!) * inv : 0
	}
	return { size: s, density, sampleCount }
}
