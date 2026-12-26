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

export type CropAspectPreset = 'free' | '1:1' | '4:5' | '3:4' | '4:3' | '16:9' | '9:16'
export type CropHandleKind = 'move' | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

export const CROP_ASPECT_PRESETS: ReadonlyArray<{ id: CropAspectPreset; label: string }> = [
	{ id: 'free', label: 'Free' },
	{ id: '1:1', label: '1:1 Square' },
	{ id: '4:5', label: '4:5 Portrait' },
	{ id: '3:4', label: '3:4' },
	{ id: '4:3', label: '4:3' },
	{ id: '16:9', label: '16:9 Wide' },
	{ id: '9:16', label: '9:16 Story' }
]

export function parseCropAspect(preset: CropAspectPreset): number | null {
	if (preset === 'free') return null
	const [w, h] = preset.split(':').map(Number)
	return w > 0 && h > 0 ? w / h : null
}

export function fitCropRectToAspect(
	baseW: number,
	baseH: number,
	ratio: number,
	originX = 0,
	originY = 0
): CropRect {
	const safeW = Math.max(MIN_DIM, baseW)
	const safeH = Math.max(MIN_DIM, baseH)
	let w = safeW
	let h = safeW / ratio
	if (h > safeH) {
		h = safeH
		w = safeH * ratio
	}
	const rw = clampDim(w)
	const rh = clampDim(h)
	return {
		x: Math.round(originX + (safeW - rw) * 0.5),
		y: Math.round(originY + (safeH - rh) * 0.5),
		width: rw,
		height: rh
	}
}

export function updateCropRectByHandle(
	orig: CropRect,
	handle: CropHandleKind,
	dx: number,
	dy: number,
	lockedRatio: number | null = null
): CropRect {
	if (handle === 'move') {
		return {
			x: Math.round(orig.x + dx),
			y: Math.round(orig.y + dy),
			width: Math.round(orig.width),
			height: Math.round(orig.height)
		}
	}
	let left = orig.x
	let right = orig.x + orig.width
	let top = orig.y
	let bottom = orig.y + orig.height

	const hasW = handle.includes('w')
	const hasE = handle.includes('e')
	const hasN = handle.includes('n')
	const hasS = handle.includes('s')

	if (hasW) left = Math.min(right - MIN_DIM, orig.x + dx)
	if (hasE) right = Math.max(left + MIN_DIM, orig.x + orig.width + dx)
	if (hasN) top = Math.min(bottom - MIN_DIM, orig.y + dy)
	if (hasS) bottom = Math.max(top + MIN_DIM, orig.y + orig.height + dy)

	let w = clampDim(right - left)
	let h = clampDim(bottom - top)

	if (lockedRatio && lockedRatio > 0) {
		if ((hasW || hasE) && !(hasN || hasS)) {
			h = clampDim(w / lockedRatio)
			const cy = orig.y + orig.height * 0.5
			top = cy - h * 0.5
		} else if ((hasN || hasS) && !(hasW || hasE)) {
			w = clampDim(h * lockedRatio)
			const cx = orig.x + orig.width * 0.5
			left = cx - w * 0.5
		} else {
			const candidateH = w / lockedRatio
			if (Math.abs(dx) >= Math.abs(dy)) {
				h = clampDim(candidateH)
				w = clampDim(h * lockedRatio)
			} else {
				w = clampDim(h * lockedRatio)
				h = clampDim(w / lockedRatio)
			}
			if (hasW) left = right - w
			if (hasN) top = bottom - h
		}
	} else {
		if (hasW) left = right - w
		if (hasN) top = bottom - h
	}

	return {
		x: Math.round(left),
		y: Math.round(top),
		width: Math.round(w),
		height: Math.round(h)
	}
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

export type CanvasAnchor = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br'

export function resolveAnchorOffset(
	deltaW: number,
	deltaH: number,
	anchor: CanvasAnchor
): { ox: number; oy: number } {
	const fx = anchor[1] === 'l' ? 0 : anchor[1] === 'r' ? 1 : 0.5
	const fy = anchor[0] === 't' ? 0 : anchor[0] === 'b' ? 1 : 0.5
	return {
		ox: Math.round(deltaW * fx),
		oy: Math.round(deltaH * fy)
	}
}

export function applyCanvasResize(
	doc: StudioDocument,
	newWidth: number,
	newHeight: number,
	anchor?: CanvasAnchor
): Pick<StudioDocument, 'width' | 'height' | 'layers' | 'guides'> {
	const nextW = clampDim(newWidth)
	const nextH = clampDim(newHeight)
	// When an anchor is provided, expand/crop canvas bounds without stretching existing layers
	if (anchor) {
		const { ox, oy } = resolveAnchorOffset(nextW - doc.width, nextH - doc.height, anchor)
		return {
			width: nextW,
			height: nextH,
			layers: doc.layers.map((layer) => ({
				...layer,
				x: Math.round(layer.x + ox),
				y: Math.round(layer.y + oy)
			})),
			guides: doc.guides?.map((g) => ({
				...g,
				pos: Math.round(g.pos + (g.axis === 'x' ? ox : oy))
			}))
		}
	}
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
