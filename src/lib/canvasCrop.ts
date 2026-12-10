// Non-Destructive Canvas Crop & Resize Engine
// ---------------------------------------------
// Description: Pure geometry transforms for artboard cropping, tight visible-layer trim, and proportional canvas scaling.

import type { CanvasGuide, Layer, StudioDocument } from './types'

export interface CropRect {
	x: number
	y: number
	width: number
	height: number
}

const MIN_DIM = 64
const MAX_DIM = 16384

function clampDim(v: number): number {
	return Math.max(MIN_DIM, Math.min(MAX_DIM, Math.round(v)))
}

export function computeVisibleLayersBounds(layers: Layer[]): CropRect | null {
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity

	for (const layer of layers) {
		if (!layer.visible || layer.opacity <= 0.001) continue
		const w = layer.width * Math.abs(layer.scaleX)
		const h = layer.height * Math.abs(layer.scaleY)
		if (w <= 0 || h <= 0) continue
		if (layer.x < minX) minX = layer.x
		if (layer.y < minY) minY = layer.y
		if (layer.x + w > maxX) maxX = layer.x + w
		if (layer.y + h > maxY) maxY = layer.y + h
	}

	if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null
	return {
		x: Math.round(minX),
		y: Math.round(minY),
		width: Math.max(MIN_DIM, Math.round(maxX - minX)),
		height: Math.max(MIN_DIM, Math.round(maxY - minY))
	}
}

export function applyCanvasCrop(
	doc: StudioDocument,
	rect: CropRect
): Pick<StudioDocument, 'width' | 'height' | 'layers' | 'guides'> {
	const nextW = clampDim(rect.width)
	const nextH = clampDim(rect.height)
	const dx = Math.round(rect.x)
	const dy = Math.round(rect.y)

	const nextLayers: Layer[] = doc.layers.map((layer) => ({
		...layer,
		x: Math.round(layer.x - dx),
		y: Math.round(layer.y - dy)
	}))

	const nextGuides: CanvasGuide[] | undefined = doc.guides?.map((g) => ({
		...g,
		pos: Math.round(g.pos - (g.axis === 'x' ? dx : dy))
	}))

	return {
		width: nextW,
		height: nextH,
		layers: nextLayers,
		guides: nextGuides
	}
}

export function applyCanvasResize(
	doc: StudioDocument,
	newWidth: number,
	newHeight: number
): Pick<StudioDocument, 'width' | 'height' | 'layers' | 'guides'> {
	const nextW = clampDim(newWidth)
	const nextH = clampDim(newHeight)
	const sx = nextW / Math.max(1, doc.width)
	const sy = nextH / Math.max(1, doc.height)

	const nextLayers: Layer[] = doc.layers.map((layer) => ({
		...layer,
		x: Math.round(layer.x * sx),
		y: Math.round(layer.y * sy),
		scaleX: Number((layer.scaleX * sx).toFixed(4)),
		scaleY: Number((layer.scaleY * sy).toFixed(4))
	}))

	const nextGuides: CanvasGuide[] | undefined = doc.guides?.map((g) => ({
		...g,
		pos: Math.round(g.pos * (g.axis === 'x' ? sx : sy))
	}))

	return {
		width: nextW,
		height: nextH,
		layers: nextLayers,
		guides: nextGuides
	}
}

