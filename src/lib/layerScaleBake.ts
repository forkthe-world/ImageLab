// Raster Layer Scale Bake Helper
// --------------------------------
// Description: Detects upscaled raster layers and resamples color, impasto height,
// impasto normal, and mask buffers to their displayed artboard pixel resolution so
// GPU brush strokes never paint onto a stretched, low-resolution texture grid.

import type { Layer } from './types'

export const MAX_BAKED_LAYER_DIM = 4096
export const AUTO_BAKE_SCALE_THRESHOLD = 1.25

export interface LayerScaleInfo {
	nativeW: number
	nativeH: number
	effW: number
	effH: number
	absScaleX: number
	absScaleY: number
	maxScale: number
	targetW: number
	targetH: number
	nextScaleX: number
	nextScaleY: number
	isScaled: boolean
	isUpscaled: boolean
	isPixelArt: boolean
	canBake: boolean
	canAutoBake: boolean
}

export function isLayerPixelArtSampling(layer: Layer, docPixelArtMode = false): boolean {
	if (layer.pixelSampling === 'nearest') return true
	if (layer.pixelSampling === 'smooth') return false
	return Boolean(docPixelArtMode || layer.pixelSpec)
}

/**
 * Pure scale analysis matching `invertAffine3x3` center-preserving geometry.
 * Preserves flip signs (`scaleX < 0` / `scaleY < 0`) and caps baked bitmap dimensions
 * proportionally at `MAX_BAKED_LAYER_DIM` so visual size never shifts.
 */
export function computeLayerScaleInfo(layer: Layer, docPixelArtMode = false): LayerScaleInfo {
	const nativeW = Math.max(1, Math.round(layer.width || 1))
	const nativeH = Math.max(1, Math.round(layer.height || 1))
	const signX = (layer.scaleX || 1) < 0 ? -1 : 1
	const signY = (layer.scaleY || 1) < 0 ? -1 : 1
	const absScaleX = Math.max(0.01, Math.abs(layer.scaleX || 1))
	const absScaleY = Math.max(0.01, Math.abs(layer.scaleY || 1))
	const maxScale = Math.max(absScaleX, absScaleY)

	const rawEffW = Math.max(1, layer.width * absScaleX)
	const rawEffH = Math.max(1, layer.height * absScaleY)
	const cap = Math.min(1, MAX_BAKED_LAYER_DIM / Math.max(rawEffW, rawEffH))
	const targetW = Math.max(1, Math.round(rawEffW * cap))
	const targetH = Math.max(1, Math.round(rawEffH * cap))

	// Keep exact displayed dimensions if capped above MAX_BAKED_LAYER_DIM or rounded slightly
	const nextScaleX = cap < 1 ? signX * Number((rawEffW / targetW).toFixed(4)) : signX
	const nextScaleY = cap < 1 ? signY * Number((rawEffH / targetH).toFixed(4)) : signY

	const isScaled = Math.abs(absScaleX - 1) > 0.02 || Math.abs(absScaleY - 1) > 0.02
	const isUpscaled = maxScale > AUTO_BAKE_SCALE_THRESHOLD
	const isPixelArt = isLayerPixelArtSampling(layer, docPixelArtMode)
	const dimsWouldChange = targetW !== nativeW || targetH !== nativeH

	const blockedBase =
		layer.kind !== 'raster' ||
		Boolean(layer.locked) ||
		Boolean(layer.rawSpec) ||
		Boolean(layer.vectorBrushStrokes?.length)

	const canBake = !blockedBase && isScaled && dimsWouldChange
	const canAutoBake = canBake && !isPixelArt && isUpscaled

	return {
		nativeW,
		nativeH,
		effW: Math.max(1, Math.round(rawEffW)),
		effH: Math.max(1, Math.round(rawEffH)),
		absScaleX,
		absScaleY,
		maxScale,
		targetW,
		targetH,
		nextScaleX,
		nextScaleY,
		isScaled,
		isUpscaled,
		isPixelArt,
		canBake,
		canAutoBake
	}
}

/**
 * Re-normalizes bilinearly resampled tangent-space normal RGB vectors back to unit length
 * while leaving alpha (cavity AO / validity) untouched.
 */
export function renormalizeNormalRgba(data: Uint8ClampedArray): void {
	for (let i = 0; i < data.length; i += 4) {
		const nx = (data[i]! / 255) * 2 - 1
		const ny = (data[i + 1]! / 255) * 2 - 1
		const nz = (data[i + 2]! / 255) * 2 - 1
		const len = Math.hypot(nx, ny, nz)
		// Guard 8-bit rounded zero vectors (e.g. [128,128,128] -> len ~0.007)
		if (len < 0.05) {
			data[i] = 128
			data[i + 1] = 128
			data[i + 2] = 255
			continue
		}
		const inv = 1 / len
		data[i] = Math.max(0, Math.min(255, Math.round((nx * inv * 0.5 + 0.5) * 255)))
		data[i + 1] = Math.max(0, Math.min(255, Math.round((ny * inv * 0.5 + 0.5) * 255)))
		data[i + 2] = Math.max(0, Math.min(255, Math.round((nz * inv * 0.5 + 0.5) * 255)))
	}
}

function loadImageElement(dataUrl: string): Promise<HTMLImageElement | null> {
	return new Promise((resolve) => {
		const img = new Image()
		img.crossOrigin = 'anonymous'
		img.onload = () => resolve(img)
		img.onerror = () => resolve(null)
		img.src = dataUrl
	})
}

async function resampleDataUrl(
	dataUrl: string,
	targetW: number,
	targetH: number,
	opts: { smooth: boolean; renormalizeNormal?: boolean }
): Promise<string | null> {
	const img = await loadImageElement(dataUrl)
	if (!img) return null
	const canvas = document.createElement('canvas')
	canvas.width = targetW
	canvas.height = targetH
	const ctx = canvas.getContext('2d')
	if (!ctx) return null
	ctx.clearRect(0, 0, targetW, targetH)
	ctx.imageSmoothingEnabled = opts.smooth
	if (opts.smooth) ctx.imageSmoothingQuality = 'high'
	ctx.drawImage(img, 0, 0, targetW, targetH)
	if (opts.renormalizeNormal) {
		const imgData = ctx.getImageData(0, 0, targetW, targetH)
		renormalizeNormalRgba(imgData.data)
		ctx.putImageData(imgData, 0, 0)
	}
	return canvas.toDataURL('image/png')
}

/**
 * Resamples a raster layer's pixel buffers (`srcDataUrl`, optional `impastoHeightDataUrl`,
 * impasto-coupled `perception.normalDataUrl`, and `maskDataUrl`) to its displayed artboard
 * resolution (capped at `MAX_BAKED_LAYER_DIM`) while preserving flips, rotation, and center.
 */
export async function bakeRasterLayerScale(
	layer: Layer,
	docPixelArtMode = false
): Promise<Layer | null> {
	const info = computeLayerScaleInfo(layer, docPixelArtMode)
	if (!info.canBake) return null
	if (typeof document === 'undefined') return null

	const smooth = !info.isPixelArt
	const [nextSrc, nextImpasto, nextImpastoNorm, nextMask] = await Promise.all([
		layer.srcDataUrl
			? resampleDataUrl(layer.srcDataUrl, info.targetW, info.targetH, { smooth })
			: Promise.resolve(undefined),
		layer.impastoHeightDataUrl
			? resampleDataUrl(layer.impastoHeightDataUrl, info.targetW, info.targetH, { smooth: true })
			: Promise.resolve(undefined),
		layer.impastoHeightDataUrl && layer.perception.normalDataUrl
			? resampleDataUrl(layer.perception.normalDataUrl, info.targetW, info.targetH, {
					smooth: true,
					renormalizeNormal: true
				})
			: Promise.resolve(undefined),
		layer.maskDataUrl
			? resampleDataUrl(layer.maskDataUrl, info.targetW, info.targetH, { smooth })
			: Promise.resolve(undefined)
	])

	if (layer.srcDataUrl && !nextSrc) return null

	const rawEffW = layer.width * info.absScaleX
	const rawEffH = layer.height * info.absScaleY
	const newEffW = info.targetW * Math.abs(info.nextScaleX)
	const newEffH = info.targetH * Math.abs(info.nextScaleY)

	return {
		...layer,
		x: layer.x + (rawEffW - newEffW) * 0.5,
		y: layer.y + (rawEffH - newEffH) * 0.5,
		width: info.targetW,
		height: info.targetH,
		scaleX: info.nextScaleX,
		scaleY: info.nextScaleY,
		...(nextSrc ? { srcDataUrl: nextSrc } : {}),
		...(nextImpasto ? { impastoHeightDataUrl: nextImpasto } : {}),
		...(nextMask ? { maskDataUrl: nextMask } : {}),
		...(nextImpastoNorm
			? {
					perception: {
						...layer.perception,
						normalDataUrl: nextImpastoNorm
					}
				}
			: {})
	}
}
