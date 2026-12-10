// Click-to-Mask & Cutout from Instance Segmentation
// -------------------------------------------------
// Description: Converts a clicked instance-ID color in a Segmentation map into a clean opacity/AI
// mask or an extracted RGBA cutout layer with zero extra API calls.

import { applyPerceptionUv } from './perceptionAlign'
import type { PerceptionUvTransform } from './types'

export function buildMaskFromSegColorRgba(
	segRgba: Uint8ClampedArray,
	width: number,
	height: number,
	targetRgb: [number, number, number],
	tolerance = 28
): { maskRgba: Uint8ClampedArray; matchedPixels: number } {
	const total = width * height
	const maskRgba = new Uint8ClampedArray(total * 4)
	const tolSq = tolerance * tolerance
	const [tr, tg, tb] = targetRgb
	let matchedPixels = 0

	for (let i = 0; i < total; i++) {
		const o = i * 4
		if (segRgba[o + 3] <= 20) continue
		const dr = segRgba[o] - tr
		const dg = segRgba[o + 1] - tg
		const db = segRgba[o + 2] - tb
		if (dr * dr + dg * dg + db * db <= tolSq) {
			maskRgba[o] = 255
			maskRgba[o + 1] = 255
			maskRgba[o + 2] = 255
			maskRgba[o + 3] = 255
			matchedPixels++
		}
	}

	return { maskRgba, matchedPixels }
}

export function extractCutoutFromMaskRgba(
	srcRgba: Uint8ClampedArray,
	maskRgba: Uint8ClampedArray
): Uint8ClampedArray {
	const out = new Uint8ClampedArray(srcRgba.length)
	for (let i = 0; i < srcRgba.length; i += 4) {
		const mAlpha = maskRgba[i + 3] / 255
		const finalAlpha = Math.round(srcRgba[i + 3] * mAlpha)
		if (finalAlpha > 0) {
			out[i] = srcRgba[i]
			out[i + 1] = srcRgba[i + 1]
			out[i + 2] = srcRgba[i + 2]
			out[i + 3] = finalAlpha
		}
	}
	return out
}

function loadImg(url: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image()
		img.crossOrigin = 'anonymous'
		img.onload = () => resolve(img)
		img.onerror = () => reject(new Error('Failed to load image for segmentation mask'))
		img.src = url
	})
}

export async function createMaskFromSegmentationClick(
	segDataUrl: string,
	normX: number,
	normY: number,
	tolerance = 28,
	segTransform?: PerceptionUvTransform
): Promise<{ maskDataUrl: string; matchedPixels: number; sampledHex: string } | null> {
	const img = await loadImg(segDataUrl)
	const w = img.naturalWidth || img.width
	const h = img.naturalHeight || img.height
	if (w <= 0 || h <= 0) return null

	const canvas = document.createElement('canvas')
	canvas.width = w
	canvas.height = h
	const ctx = canvas.getContext('2d')!
	ctx.drawImage(img, 0, 0, w, h)
	const imgData = ctx.getImageData(0, 0, w, h)

	const [su, sv] = applyPerceptionUv(normX, normY, segTransform)
	if (su < 0 || su > 1 || sv < 0 || sv > 1) return null
	const px = Math.min(w - 1, Math.max(0, Math.floor(su * w)))
	const py = Math.min(h - 1, Math.max(0, Math.floor(sv * h)))
	const idx = (py * w + px) * 4
	if (imgData.data[idx + 3] <= 20) return null

	const tr = imgData.data[idx]
	const tg = imgData.data[idx + 1]
	const tb = imgData.data[idx + 2]
	if (tr <= 8 && tg <= 8 && tb <= 8) return null

	const { maskRgba, matchedPixels } = buildMaskFromSegColorRgba(
		imgData.data,
		w,
		h,
		[tr, tg, tb],
		tolerance
	)
	if (matchedPixels === 0) return null

	const outCanvas = document.createElement('canvas')
	outCanvas.width = w
	outCanvas.height = h
	outCanvas
		.getContext('2d')!
		.putImageData(new ImageData(new Uint8ClampedArray(maskRgba), w, h), 0, 0)

	const toHex = (n: number) => n.toString(16).padStart(2, '0')
	return {
		maskDataUrl: outCanvas.toDataURL('image/png'),
		matchedPixels,
		sampledHex: `#${toHex(tr)}${toHex(tg)}${toHex(tb)}`
	}
}

export async function extractCutoutDataUrlFromMask(
	srcDataUrl: string,
	maskDataUrl: string
): Promise<string> {
	const [srcImg, maskImg] = await Promise.all([loadImg(srcDataUrl), loadImg(maskDataUrl)])
	const w = srcImg.naturalWidth || srcImg.width
	const h = srcImg.naturalHeight || srcImg.height

	const srcCanvas = document.createElement('canvas')
	srcCanvas.width = w
	srcCanvas.height = h
	const srcCtx = srcCanvas.getContext('2d')!
	srcCtx.drawImage(srcImg, 0, 0, w, h)
	const srcData = srcCtx.getImageData(0, 0, w, h)

	const maskCanvas = document.createElement('canvas')
	maskCanvas.width = w
	maskCanvas.height = h
	const maskCtx = maskCanvas.getContext('2d')!
	maskCtx.drawImage(maskImg, 0, 0, w, h)
	const maskData = maskCtx.getImageData(0, 0, w, h)

	const cutoutRgba = extractCutoutFromMaskRgba(srcData.data, maskData.data)
	srcCtx.putImageData(new ImageData(new Uint8ClampedArray(cutoutRgba), w, h), 0, 0)
	return srcCanvas.toDataURL('image/png')
}
