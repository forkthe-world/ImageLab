// Pure SAM / EdgeTAM Logit Mask Decoder
// -------------------------------------
// Description: Extracts the winning 256x256 logit mask slice from SAM / EdgeTAM `pred_masks`
// directly in pure JS (avoiding Transformers.js's extra ONNX WASM `bilinear_interpolate_4d` session),
// crops aspect-ratio padding accurately, applies soft sigmoid, and bilinearly resizes to target size.

export function computeValidMaskFraction(
	reshapedInputSizes: unknown,
	padW = 1024,
	padH = 1024
): { fracW: number; fracH: number } {
	let reshapedH = padH
	let reshapedW = padW
	if (Array.isArray(reshapedInputSizes) && reshapedInputSizes.length > 0) {
		const first = reshapedInputSizes[0]
		if (Array.isArray(first) && first.length >= 2) {
			const h = Number(first[0])
			const w = Number(first[1])
			if (Number.isFinite(h) && h > 0 && Number.isFinite(w) && w > 0) {
				reshapedH = h
				reshapedW = w
			}
		}
	}
	const fracW = Math.max(0.05, Math.min(1, reshapedW / Math.max(1, padW)))
	const fracH = Math.max(0.05, Math.min(1, reshapedH / Math.max(1, padH)))
	return { fracW, fracH }
}

/**
 * Extracts a single mask slice (`bestIdx`) from a SAM/EdgeTAM `pred_masks` tensor
 * of shape `[..., numMasks, maskH, maskW]`, crops its valid unpadded fraction `[0..fracW, 0..fracH]`,
 * converts logits via crisp sigmoid into smooth `[0..255]` alpha, and bilinearly resizes to `(dstW, dstH)`.
 */
export function decodeSamPredMaskToAlpha(
	raw: ArrayLike<number | boolean>,
	dims: number[],
	bestIdx: number,
	dstW: number,
	dstH: number,
	validFracW = 1,
	validFracH = 1,
	logitGain = 1.35
): Uint8Array {
	const maskH = Math.max(1, dims[dims.length - 2] ?? 1)
	const maskW = Math.max(1, dims[dims.length - 1] ?? 1)
	const stride = maskW * maskH
	const totalSlices = Math.max(1, Math.floor(raw.length / stride))
	const safeIdx = Math.max(0, Math.min(totalSlices - 1, bestIdx))
	const baseOffset = safeIdx * stride

	// Detect whether values are raw logits (negative/large values) vs already [0, 1] / boolean
	let minV = Infinity
	let maxV = -Infinity
	let isBool = false
	for (let i = 0; i < stride; i++) {
		const item = raw[baseOffset + i]
		if (typeof item === 'boolean') {
			isBool = true
			break
		}
		const v = Number(item ?? 0)
		if (v < minV) minV = v
		if (v > maxV) maxV = v
	}
	const isLogit = !isBool && (minV < -0.05 || maxV > 1.05)

	const slice = new Float32Array(stride)
	for (let i = 0; i < stride; i++) {
		const item = raw[baseOffset + i]
		if (typeof item === 'boolean') {
			slice[i] = item ? 1 : 0
		} else {
			const v = Number(item ?? 0)
			slice[i] = isLogit ? 1 / (1 + Math.exp(-v * logitGain)) : Math.max(0, Math.min(1, v))
		}
	}

	const validW = Math.max(1, maskW * Math.max(0.05, Math.min(1, validFracW)))
	const validH = Math.max(1, maskH * Math.max(0.05, Math.min(1, validFracH)))
	const out = new Uint8Array(dstW * dstH)
	const scaleX = validW / Math.max(1, dstW)
	const scaleY = validH / Math.max(1, dstH)

	for (let y = 0; y < dstH; y++) {
		const fy = Math.max(0, Math.min(maskH - 1, (y + 0.5) * scaleY - 0.5))
		const y0 = Math.floor(fy)
		const y1 = Math.min(maskH - 1, y0 + 1)
		const wy = fy - y0
		const row0 = y0 * maskW
		const row1 = y1 * maskW
		for (let x = 0; x < dstW; x++) {
			const fx = Math.max(0, Math.min(maskW - 1, (x + 0.5) * scaleX - 0.5))
			const x0 = Math.floor(fx)
			const x1 = Math.min(maskW - 1, x0 + 1)
			const wx = fx - x0
			const v00 = slice[row0 + x0]!
			const v10 = slice[row0 + x1]!
			const v01 = slice[row1 + x0]!
			const v11 = slice[row1 + x1]!
			const v = (v00 * (1 - wx) + v10 * wx) * (1 - wy) + (v01 * (1 - wx) + v11 * wx) * wy
			out[y * dstW + x] = Math.max(0, Math.min(255, Math.round(v * 255)))
		}
	}
	return out
}
