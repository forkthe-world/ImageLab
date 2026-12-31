// Magic Object Removal & Generative Expand Helpers
// ------------------------------------------------
// Description: Pure geometry, outpaint mask generation (with exact-0 byte-preserving
// interior), selection halo dilation, and edge-clamped canvas staging for NB3 inpaint/outpaint.

import type { CropRect } from './canvasCrop'
import { morphAlphaBuffer } from './selectionMask'

export interface OutpaintExpandPlan {
	isExpanding: boolean
	outWidth: number
	outHeight: number
	/** Top-left placement of the original document inside the expanded canvas */
	offsetX: number
	offsetY: number
	/** Which sides of the original canvas are actually exposed to new exterior space */
	expandsLeft: boolean
	expandsRight: boolean
	expandsTop: boolean
	expandsBottom: boolean
	maskWidth: number
	maskHeight: number
	/** 8-bit outpaint mask (0 = strictly byte-preserved interior, 255 = newly expanded exterior) */
	maskAlpha: Uint8Array
}

export function isCropExpandingCanvas(
	docWidth: number,
	docHeight: number,
	cropRect: CropRect | null | undefined
): boolean {
	if (!cropRect) return false
	return (
		cropRect.x < 0 ||
		cropRect.y < 0 ||
		cropRect.x + cropRect.width > docWidth ||
		cropRect.y + cropRect.height > docHeight
	)
}

/**
 * Computes the exact canvas expansion geometry and byte-preserving outpaint mask.
 * Pixels strictly inside the original image (beyond `seamOverlapPx` of any actually-expanded edge)
 * are guaranteed exact `0` so `compositeMaskedRgba` preserves them bit-for-bit.
 */
export function buildOutpaintExpandPlan(
	docWidth: number,
	docHeight: number,
	cropRect: CropRect,
	options: { seamOverlapPx?: number; maskWidth?: number; maskHeight?: number } = {}
): OutpaintExpandPlan {
	const outWidth = Math.max(64, Math.round(cropRect.width))
	const outHeight = Math.max(64, Math.round(cropRect.height))
	const offsetX = Math.round(-cropRect.x) || 0
	const offsetY = Math.round(-cropRect.y) || 0

	const expandsLeft = cropRect.x < 0
	const expandsTop = cropRect.y < 0
	const expandsRight = cropRect.x + cropRect.width > docWidth
	const expandsBottom = cropRect.y + cropRect.height > docHeight
	const isExpanding = expandsLeft || expandsRight || expandsTop || expandsBottom

	const maskWidth = Math.max(1, Math.round(options.maskWidth ?? outWidth))
	const maskHeight = Math.max(1, Math.round(options.maskHeight ?? outHeight))
	const seam = Math.max(0, Math.round(options.seamOverlapPx ?? 10))
	const maskAlpha = new Uint8Array(maskWidth * maskHeight)

	const scaleX = outWidth / maskWidth
	const scaleY = outHeight / maskHeight

	// Original document footprint inside expanded canvas coordinates
	const origX0 = offsetX
	const origY0 = offsetY
	const origX1 = offsetX + docWidth
	const origY1 = offsetY + docHeight

	for (let my = 0; my < maskHeight; my++) {
		const y = (my + 0.5) * scaleY
		const rowOff = my * maskWidth
		for (let mx = 0; mx < maskWidth; mx++) {
			const x = (mx + 0.5) * scaleX
			const insideOrig = x >= origX0 && x < origX1 && y >= origY0 && y < origY1
			if (!insideOrig) {
				maskAlpha[rowOff + mx] = 255
				continue
			}

			if (seam <= 0) {
				maskAlpha[rowOff + mx] = 0
				continue
			}

			// Distance to the nearest ACTUALLY-expanded edge (non-expanded edges stay exact 0)
			let distToExpanded = Infinity
			if (expandsLeft) distToExpanded = Math.min(distToExpanded, x - origX0)
			if (expandsRight) distToExpanded = Math.min(distToExpanded, origX1 - x)
			if (expandsTop) distToExpanded = Math.min(distToExpanded, y - origY0)
			if (expandsBottom) distToExpanded = Math.min(distToExpanded, origY1 - y)

			if (distToExpanded >= seam) {
				maskAlpha[rowOff + mx] = 0
			} else {
				const t = Math.max(0, Math.min(1, 1 - distToExpanded / seam))
				maskAlpha[rowOff + mx] = Math.round(t * 255)
			}
		}
	}

	return {
		isExpanding,
		outWidth,
		outHeight,
		offsetX,
		offsetY,
		expandsLeft,
		expandsRight,
		expandsTop,
		expandsBottom,
		maskWidth,
		maskHeight,
		maskAlpha
	}
}

/**
 * Dilates a selection alpha mask slightly before object removal so foreground edge halos
 * and cast contact fringes are cleanly removed by inpainting.
 */
export function dilateSelectionMaskForRemoval(
	alpha: Uint8Array,
	width: number,
	height: number,
	expandPx = 6
): Uint8Array {
	const r = Math.max(0, Math.round(expandPx))
	if (r === 0) return new Uint8Array(alpha)
	return morphAlphaBuffer(alpha, width, height, r)
}

/**
 * Encodes an 8-bit grayscale mask buffer (0 = keep, 255 = edit) to a lossless PNG data URL.
 */
export function alphaBufferToMaskPngDataUrl(
	alpha: Uint8Array,
	width: number,
	height: number
): string {
	const canvas = document.createElement('canvas')
	canvas.width = width
	canvas.height = height
	const ctx = canvas.getContext('2d')!
	const img = ctx.createImageData(width, height)
	const data = img.data
	for (let i = 0; i < width * height; i++) {
		const v = alpha[i] ?? 0
		const o = i * 4
		data[o] = v
		data[o + 1] = v
		data[o + 2] = v
		data[o + 3] = 255
	}
	ctx.putImageData(img, 0, 0)
	return canvas.toDataURL('image/png')
}

/**
 * Renders an expanded source canvas for Generative Expand by placing `sourceCanvas`
 * at `(plan.offsetX, plan.offsetY)` and softly clamping border edge pixels outward so
 * the AI model sees continuous tone/context instead of hard black borders.
 */
export function buildExpandedSourceDataUrl(
	sourceCanvas: HTMLCanvasElement,
	plan: OutpaintExpandPlan
): string {
	const out = document.createElement('canvas')
	out.width = plan.outWidth
	out.height = plan.outHeight
	const ctx = out.getContext('2d')!

	const sw = sourceCanvas.width
	const sh = sourceCanvas.height
	const ox = plan.offsetX
	const oy = plan.offsetY

	// Soft edge-bleed fill for exterior margins so model has seamless color context
	ctx.save()
	ctx.filter = 'blur(12px)'
	ctx.drawImage(sourceCanvas, 0, 0, sw, sh, 0, 0, plan.outWidth, plan.outHeight)
	ctx.restore()

	// Stamp crisp untouched original image into its exact interior coordinates
	ctx.drawImage(sourceCanvas, 0, 0, sw, sh, ox, oy, sw, sh)
	return out.toDataURL('image/png')
}

export interface HighResRoiCropPlan {
	/** Crop origin & size in full document pixel coordinates (1:1 native resolution). */
	x: number
	y: number
	width: number
	height: number
	/** Tight mask bounding box in document coordinates. */
	maskX: number
	maskY: number
	maskWidth: number
	maskHeight: number
}

/**
 * Computes a native 1:1 local Region-Of-Interest (ROI) crop around an active removal mask
 * on high-resolution photos (`> maxEdge` px, e.g., 24-45 MP RAW camera images).
 *
 * Returns `null` when the canvas already fits within `maxEdge` or when the mask covers >= 50%
 * of the canvas (where full-frame processing is already optimal).
 */
export function computeHighResRoiCrop(
	docWidth: number,
	docHeight: number,
	maskAlpha: Uint8Array,
	maskW: number,
	maskH: number,
	maxEdge = 1536
): HighResRoiCropPlan | null {
	if (Math.max(docWidth, docHeight) <= maxEdge) return null

	let mx0 = maskW
	let my0 = maskH
	let mx1 = -1
	let my1 = -1
	for (let y = 0; y < maskH; y++) {
		const row = y * maskW
		for (let x = 0; x < maskW; x++) {
			if (maskAlpha[row + x]! > 0) {
				if (x < mx0) mx0 = x
				if (x > mx1) mx1 = x
				if (y < my0) my0 = y
				if (y > my1) my1 = y
			}
		}
	}
	if (mx1 < mx0 || my1 < my0) return null

	const sx = docWidth / Math.max(1, maskW)
	const sy = docHeight / Math.max(1, maskH)
	const maskX = Math.floor(mx0 * sx)
	const maskY = Math.floor(my0 * sy)
	const maskWidth = Math.max(1, Math.ceil((mx1 + 1) * sx) - maskX)
	const maskHeight = Math.max(1, Math.ceil((my1 + 1) * sy) - maskY)

	// If selection already covers >= 50% of the document area, full-frame AI edit is preferable
	if ((maskWidth * maskHeight) / Math.max(1, docWidth * docHeight) >= 0.5) {
		return null
	}

	// Pad ~2.2x around the mask (at least 192px context) while clamping within document bounds
	const cx = maskX + maskWidth * 0.5
	const cy = maskY + maskHeight * 0.5
	const targetW = Math.min(docWidth, Math.max(maskWidth + 192, Math.round(maskWidth * 2.2), 512))
	const targetH = Math.min(docHeight, Math.max(maskHeight + 192, Math.round(maskHeight * 2.2), 512))

	// Prefer native 1:1 crop <= maxEdge when the mask itself fits cleanly inside maxEdge
	const finalW =
		maskWidth + 64 <= maxEdge
			? Math.min(docWidth, Math.min(maxEdge, targetW))
			: Math.min(docWidth, targetW)
	const finalH =
		maskHeight + 64 <= maxEdge
			? Math.min(docHeight, Math.min(maxEdge, targetH))
			: Math.min(docHeight, targetH)

	let x = Math.round(cx - finalW * 0.5)
	let y = Math.round(cy - finalH * 0.5)
	x = Math.max(0, Math.min(docWidth - finalW, x))
	y = Math.max(0, Math.min(docHeight - finalH, y))

	return {
		x,
		y,
		width: Math.max(64, finalW),
		height: Math.max(64, finalH),
		maskX,
		maskY,
		maskWidth,
		maskHeight
	}
}
