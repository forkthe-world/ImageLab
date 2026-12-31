// Multi-Layer Retouch Sampling & Live Clone Ghost Preview Helpers
// ---------------------------------------------------------------
// Description: Captures Current / Current & Below / All Layers into layer-local
// RgbaBuffers for non-destructive blank-layer retouching, plus fast artboard-space
// source canvases for the live transformed Clone/Heal ghost brush cursor overlay.

import type { RgbaBuffer } from '../../../lib/pixelPipeline'
import type { Layer, RetouchSampleMode, StudioDocument } from '../../../lib/types'
import type { ImageLabCompositor } from '../../../lib/webgl/compositor'

export interface RetouchSamplingBuffers {
	sourceSnapshot: RgbaBuffer
	referenceBg: RgbaBuffer
	artCanvas: HTMLCanvasElement | null
}

/**
 * Projects an artboard-space composite canvas into `targetLayer`'s exact local pixel grid
 * `(dstW × dstH)` honoring layer position, scale, flip, and rotation.
 */
export function projectArtboardCanvasToLayerBuffer(
	artCanvas: HTMLCanvasElement,
	doc: StudioDocument,
	targetLayer: Layer,
	dstW: number,
	dstH: number
): RgbaBuffer {
	const tmp = document.createElement('canvas')
	tmp.width = dstW
	tmp.height = dstH
	const ctx = tmp.getContext('2d', { willReadFrequently: true })!

	const absSx = Math.max(0.01, Math.abs(targetLayer.scaleX))
	const absSy = Math.max(0.01, Math.abs(targetLayer.scaleY))
	const cx = targetLayer.x + targetLayer.width * absSx * 0.5
	const cy = targetLayer.y + targetLayer.height * absSy * 0.5
	const rad = (targetLayer.rotation * Math.PI) / 180
	const signX = targetLayer.scaleX < 0 ? -1 : 1
	const signY = targetLayer.scaleY < 0 ? -1 : 1

	// Inverse of layer->artboard transform: maps artboard pixels into [0..dstW, 0..dstH]
	ctx.save()
	ctx.translate(dstW * 0.5, dstH * 0.5)
	ctx.scale(
		(dstW / Math.max(1, targetLayer.width * absSx)) * signX,
		(dstH / Math.max(1, targetLayer.height * absSy)) * signY
	)
	ctx.rotate(-rad)
	ctx.translate(-cx, -cy)
	ctx.drawImage(artCanvas, 0, 0, doc.width, doc.height)
	ctx.restore()

	const img = ctx.getImageData(0, 0, dstW, dstH)
	return {
		width: dstW,
		height: dstH,
		data: new Uint8ClampedArray(img.data)
	}
}

/**
 * Builds `sourceSnapshot` & `referenceBg` buffers matching `dstBuf` dimensions for
 * `'current'`, `'current-and-below'`, or `'all'` non-destructive retouch sampling.
 */
export async function buildRetouchSamplingBuffers(
	compositor: ImageLabCompositor | null,
	doc: StudioDocument,
	targetLayer: Layer,
	dstBuf: RgbaBuffer,
	sampleMode: RetouchSampleMode
): Promise<RetouchSamplingBuffers> {
	if (sampleMode === 'current' || !compositor) {
		const snap: RgbaBuffer = {
			width: dstBuf.width,
			height: dstBuf.height,
			data: new Uint8ClampedArray(dstBuf.data)
		}
		return { sourceSnapshot: snap, referenceBg: snap, artCanvas: null }
	}

	const artCanvas = await compositor.renderCompositeSliceToCanvas(doc, sampleMode, targetLayer.id)
	const projected = projectArtboardCanvasToLayerBuffer(
		artCanvas,
		doc,
		targetLayer,
		dstBuf.width,
		dstBuf.height
	)
	return {
		sourceSnapshot: projected,
		referenceBg: projected,
		artCanvas
	}
}

/**
 * Captures a lightweight artboard-space canvas (max 1536px edge) for the 120fps
 * live ghosted Clone/Heal source preview inside the brush cursor.
 */
export async function captureClonePreviewCanvas(
	compositor: ImageLabCompositor | null,
	doc: StudioDocument,
	activeLayerId: string | null,
	sampleMode: RetouchSampleMode
): Promise<HTMLCanvasElement | null> {
	if (!compositor) return null
	if (sampleMode === 'current' && activeLayerId) {
		const layer = doc.layers.find((l) => l.id === activeLayerId)
		if (!layer) return null
		const isolated: StudioDocument = { ...doc, layers: [layer] }
		return compositor.renderCompositeSliceToCanvas(isolated, 'all', null, { maxEdge: 1536 })
	}
	return compositor.renderCompositeSliceToCanvas(
		doc,
		sampleMode === 'all' ? 'all' : 'current-and-below',
		activeLayerId,
		{ maxEdge: 1536 }
	)
}
