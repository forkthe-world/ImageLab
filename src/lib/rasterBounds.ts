// Unbounded Paintable Raster Canvas Expansion Helper
// --------------------------------------------------
// Description: Eliminates invisible clipping walls on cropped cutouts, imported PNGs,
// and moved raster layers by seamlessly expanding a raster layer's backing buffer to
// cover the union of its existing pixels, the document workspace, and active stroke point
// (preserving pixels, masks, impasto heightmaps, and perception maps 1:1).

import { updateCachedContentBoundsFromCanvas } from './contentBounds'
import type { Layer } from './types'

const MAX_EXPAND_DIM = 4096

export interface ExpandedRect {
	x: number
	y: number
	width: number
	height: number
}

function loadImgSafe(url: string): Promise<HTMLImageElement | null> {
	return new Promise((resolve) => {
		const img = new Image()
		img.crossOrigin = 'anonymous'
		img.onload = () => resolve(img)
		img.onerror = () => resolve(null)
		img.src = url
	})
}

/**
 * Computes the axis-aligned artboard bounding box of a layer (accounting for scale & rotation).
 */
export function getLayerArtboardAabb(layer: Layer): ExpandedRect {
	const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
	const w = layer.width * absSx
	const h = layer.height * absSy
	const cx = layer.x + w * 0.5
	const cy = layer.y + h * 0.5
	const rad = ((layer.rotation || 0) * Math.PI) / 180
	const c = Math.abs(Math.cos(rad))
	const s = Math.abs(Math.sin(rad))
	const aabbW = w * c + h * s
	const aabbH = w * s + h * c
	return {
		x: Math.floor(cx - aabbW * 0.5),
		y: Math.floor(cy - aabbH * 0.5),
		width: Math.max(1, Math.ceil(aabbW)),
		height: Math.max(1, Math.ceil(aabbH))
	}
}

/**
 * Pure geometry check: returns the target workspace-covering expanded rectangle if the
 * raster layer cannot currently accept paint across the full workspace (and optional stroke
 * point), or `null` if its backing buffer already covers everything natively at 1:1.
 */
export function computeExpandedPaintRect(
	layer: Layer,
	docWidth: number,
	docHeight: number,
	strokeArtPt?: { ax: number; ay: number; marginPx?: number }
): ExpandedRect | null {
	if (layer.kind !== 'raster') return null
	const isSimpleAxisAligned =
		Math.abs((layer.rotation || 0) % 360) < 0.01 &&
		Math.abs(layer.scaleX - 1) < 1e-3 &&
		Math.abs(layer.scaleY - 1) < 1e-3

	const margin = Math.max(0, Math.ceil(strokeArtPt?.marginPx ?? 0))
	const ptCovers =
		!strokeArtPt ||
		(strokeArtPt.ax - margin >= layer.x &&
			strokeArtPt.ay - margin >= layer.y &&
			strokeArtPt.ax + margin <= layer.x + layer.width &&
			strokeArtPt.ay + margin <= layer.y + layer.height)

	if (
		isSimpleAxisAligned &&
		layer.x <= 0 &&
		layer.y <= 0 &&
		layer.x + layer.width >= docWidth &&
		layer.y + layer.height >= docHeight &&
		ptCovers
	) {
		return null
	}

	// Only expand when layer doesn't cover the workspace OR the user is painting outside the layer rect
	const layerAabb = getLayerArtboardAabb(layer)
	let minX = Math.min(0, layerAabb.x)
	let minY = Math.min(0, layerAabb.y)
	let maxX = Math.max(docWidth, layerAabb.x + layerAabb.width)
	let maxY = Math.max(docHeight, layerAabb.y + layerAabb.height)

	if (strokeArtPt) {
		minX = Math.min(minX, Math.floor(strokeArtPt.ax - margin))
		minY = Math.min(minY, Math.floor(strokeArtPt.ay - margin))
		maxX = Math.max(maxX, Math.ceil(strokeArtPt.ax + margin))
		maxY = Math.max(maxY, Math.ceil(strokeArtPt.ay + margin))
	}

	let width = Math.max(1, Math.round(maxX - minX))
	let height = Math.max(1, Math.round(maxY - minY))
	if (width > MAX_EXPAND_DIM || height > MAX_EXPAND_DIM) {
		// Clamp conservatively around workspace + stroke without exceeding GPU texture ceiling
		minX = Math.min(0, strokeArtPt ? Math.floor(strokeArtPt.ax - margin) : 0)
		minY = Math.min(0, strokeArtPt ? Math.floor(strokeArtPt.ay - margin) : 0)
		maxX = Math.max(docWidth, strokeArtPt ? Math.ceil(strokeArtPt.ax + margin) : docWidth)
		maxY = Math.max(docHeight, strokeArtPt ? Math.ceil(strokeArtPt.ay + margin) : docHeight)
		width = Math.min(MAX_EXPAND_DIM, Math.max(1, Math.round(maxX - minX)))
		height = Math.min(MAX_EXPAND_DIM, Math.max(1, Math.round(maxY - minY)))
	}

	return { x: Math.round(minX), y: Math.round(minY), width, height }
}

function drawTransformedSourceIntoExpanded(
	img: HTMLImageElement,
	layer: Layer,
	nextRect: ExpandedRect,
	fillBg?: string
): HTMLCanvasElement | null {
	if (typeof document === 'undefined') return null
	const c = document.createElement('canvas')
	c.width = nextRect.width
	c.height = nextRect.height
	const ctx = c.getContext('2d')
	if (!ctx) return null
	if (fillBg) {
		ctx.fillStyle = fillBg
		ctx.fillRect(0, 0, nextRect.width, nextRect.height)
	}
	const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
	const isSimple =
		Math.abs((layer.rotation || 0) % 360) < 0.01 &&
		Math.abs(layer.scaleX - 1) < 1e-3 &&
		Math.abs(layer.scaleY - 1) < 1e-3

	if (isSimple) {
		ctx.drawImage(
			img,
			Math.round(layer.x - nextRect.x),
			Math.round(layer.y - nextRect.y),
			layer.width,
			layer.height
		)
		return c
	}

	const cx = layer.x + layer.width * absSx * 0.5 - nextRect.x
	const cy = layer.y + layer.height * absSy * 0.5 - nextRect.y
	ctx.save()
	ctx.translate(cx, cy)
	if (layer.rotation) ctx.rotate((layer.rotation * Math.PI) / 180)
	ctx.scale(layer.scaleX < 0 ? -absSx : absSx, layer.scaleY < 0 ? -absSy : absSy)
	ctx.drawImage(img, -layer.width * 0.5, -layer.height * 0.5, layer.width, layer.height)
	ctx.restore()
	return c
}

/**
 * Transparently expands a cropped, pasted, or moved raster layer's backing buffer to cover
 * the workspace (and stroke point) so brush/eraser/retouch strokes are never clipped at
 * selection or layer edges. Returns `null` when no expansion is needed.
 */
export async function expandRasterLayerForPainting(
	layer: Layer,
	docWidth: number,
	docHeight: number,
	strokeArtPt?: { ax: number; ay: number; marginPx?: number }
): Promise<{ patch: Partial<Layer>; expandedCanvas: HTMLCanvasElement | null } | null> {
	const nextRect = computeExpandedPaintRect(layer, docWidth, docHeight, strokeArtPt)
	if (!nextRect) return null
	if (typeof document === 'undefined') return null

	let nextSrcUrl = layer.srcDataUrl
	let expandedCanvas: HTMLCanvasElement | null = null
	if (layer.srcDataUrl) {
		const img = await loadImgSafe(layer.srcDataUrl)
		if (img) {
			expandedCanvas = drawTransformedSourceIntoExpanded(img, layer, nextRect)
			if (expandedCanvas) {
				nextSrcUrl = expandedCanvas.toDataURL('image/png')
				updateCachedContentBoundsFromCanvas(
					layer.id,
					nextSrcUrl,
					expandedCanvas,
					nextRect.width,
					nextRect.height
				)
			}
		}
	}

	const expandAuxUrl = async (url?: string, fillBg?: string): Promise<string | undefined> => {
		if (!url) return undefined
		const img = await loadImgSafe(url)
		if (!img) return url
		const c = drawTransformedSourceIntoExpanded(img, layer, nextRect, fillBg)
		return c ? c.toDataURL('image/png') : url
	}

	// Opacity masks outside original rect default to opaque white so newly painted areas stay visible!
	const maskBg =
		layer.maskMode === 'ai-edit' ? '#000000' : layer.maskInverted ? '#000000' : '#ffffff'
	const [nextMaskUrl, nextImpastoUrl, nextNormUrl, nextDepthUrl, nextSegUrl, nextAlbedoUrl] =
		await Promise.all([
			expandAuxUrl(layer.maskDataUrl, maskBg),
			expandAuxUrl(layer.impastoHeightDataUrl),
			expandAuxUrl(layer.perception.normalDataUrl),
			expandAuxUrl(layer.perception.depthDataUrl),
			expandAuxUrl(layer.perception.segmentationDataUrl),
			expandAuxUrl(layer.perception.albedoDataUrl)
		])

	const nextPerception = { ...layer.perception }
	if (nextNormUrl) nextPerception.normalDataUrl = nextNormUrl
	if (nextDepthUrl) nextPerception.depthDataUrl = nextDepthUrl
	if (nextSegUrl) nextPerception.segmentationDataUrl = nextSegUrl
	if (nextAlbedoUrl) nextPerception.albedoDataUrl = nextAlbedoUrl

	return {
		expandedCanvas,
		patch: {
			x: nextRect.x,
			y: nextRect.y,
			width: nextRect.width,
			height: nextRect.height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			...(nextSrcUrl ? { srcDataUrl: nextSrcUrl } : {}),
			...(nextMaskUrl ? { maskDataUrl: nextMaskUrl } : {}),
			...(nextImpastoUrl ? { impastoHeightDataUrl: nextImpastoUrl } : {}),
			perception: nextPerception
		}
	}
}
