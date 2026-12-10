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

