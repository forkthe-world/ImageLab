// Viewport Layer Transform & Crop Math
// ------------------------------------
// Description: Pure imperative drag computation for layer Move, 8-handle Resize,
// Rotate, and interactive Crop with sibling Smart Guides & equal-spacing magnetic snapping.

import {
	parseCropAspect,
	updateCropRectByHandle,
	type CropAspectPreset,
	type CropHandleKind,
	type CropRect
} from '../../../lib/canvasCrop'
import {
	computeMoveSnap,
	computeResizeSnap,
	getLayerSnapBox,
	type SmartAlignGuide,
	type SmartSpacingGuide,
	type SnapBox
} from '../../../lib/smartGuides'
import type { CanvasGuide, Layer } from '../../../lib/types'
import type { HandleKind } from './viewportGeometry'

export interface LayerMoveDragItem {
	id: string
	origX: number
	origY: number
}

export interface LayerMoveDragResult {
	moved: boolean
	patches: Record<string, Partial<Layer>>
	snapX: number | null
	snapY: number | null
	smartGuides: SmartAlignGuide[]
	spacingGuides: SmartSpacingGuide[]
	hudText: string
}

export function computeLayerMoveDrag(params: {
	items: LayerMoveDragItem[]
	primaryLayer: Layer
	allLayers: Layer[]
	rawDx: number
	rawDy: number
	docWidth: number
	docHeight: number
	guides: CanvasGuide[]
	zoom: number
	altKey: boolean
	snapEnabled: boolean
}): LayerMoveDragResult {
	const {
		items,
		primaryLayer,
		allLayers,
		rawDx,
		rawDy,
		docWidth,
		docHeight,
		guides,
		zoom,
		altKey,
		snapEnabled
	} = params
	const primaryItem = items[0]!
	const moved = Math.hypot(rawDx, rawDy) >= 2

	let nextX = primaryItem.origX + rawDx
	let nextY = primaryItem.origY + rawDy
	const lw = primaryLayer.width * Math.abs(primaryLayer.scaleX)
	const lh = primaryLayer.height * Math.abs(primaryLayer.scaleY)
	const thresh = 6 / Math.max(0.2, zoom)

	let smartGuides: SmartAlignGuide[] = []
	let spacingGuides: SmartSpacingGuide[] = []

	if (snapEnabled && !altKey) {
		const movingIds = new Set(items.map((it) => it.id))
		const siblings: SnapBox[] = allLayers
			.filter((l) => l.visible && !movingIds.has(l.id))
			.map(getLayerSnapBox)

		const snap = computeMoveSnap(
			{ x: nextX, y: nextY, width: lw, height: lh },
			siblings,
			guides,
			docWidth,
			docHeight,
			thresh
		)
		nextX = snap.x
		nextY = snap.y
		smartGuides = snap.alignGuides
		spacingGuides = snap.spacingGuides
	}

	const snapX = smartGuides.find((g) => g.axis === 'x')?.pos ?? null
	const snapY = smartGuides.find((g) => g.axis === 'y')?.pos ?? null

	const snapDx = nextX - primaryItem.origX
	const snapDy = nextY - primaryItem.origY
	const patches: Record<string, Partial<Layer>> = {}
	for (const item of items) {
		patches[item.id] = { x: item.origX + snapDx, y: item.origY + snapDy }
	}
	const hudText =
		items.length > 1 ? `ΔX:${snapDx} ΔY:${snapDy} (${items.length})` : `X:${nextX} Y:${nextY}`

	return { moved, patches, snapX, snapY, smartGuides, spacingGuides, hudText }
}

export interface LayerResizeDragResult {
	patch: Partial<Layer>
	smartGuides: SmartAlignGuide[]
	hudText: string
}

export function computeLayerResizeDrag(params: {
	origLayer: Layer
	allLayers: Layer[]
	handle: HandleKind
	ax: number
	ay: number
	startAx: number
	startAy: number
	docWidth: number
	docHeight: number
	guides: CanvasGuide[]
	zoom: number
	shiftKey: boolean
	altKey: boolean
	snapEnabled: boolean
}): LayerResizeDragResult {
	const {
		origLayer: ol,
		allLayers,
		handle,
		ax,
		ay,
		startAx,
		startAy,
		docWidth,
		docHeight,
		guides,
		zoom,
		shiftKey,
		altKey,
		snapEnabled
	} = params
	const rad = (ol.rotation * Math.PI) / 180
	const cos = Math.cos(-rad)
	const sin = Math.sin(-rad)
	const dx = ax - startAx
	const dy = ay - startAy
	const ldx = dx * cos - dy * sin
	const ldy = dx * sin + dy * cos

	const origW = ol.width * Math.abs(ol.scaleX)
	const origH = ol.height * Math.abs(ol.scaleY)
	let newW = origW
	let newH = origH
	let shiftX = 0
	let shiftY = 0
	const mult = altKey ? 2 : 1

	if (handle.includes('e')) newW = Math.max(16, origW + ldx * mult)
	if (handle.includes('w')) {
		newW = Math.max(16, origW - ldx * mult)
		if (!altKey) shiftX = origW - newW
	}
	if (handle.includes('s')) newH = Math.max(16, origH + ldy * mult)
	if (handle.includes('n')) {
		newH = Math.max(16, origH - ldy * mult)
		if (!altKey) shiftY = origH - newH
	}

	if (shiftKey && origW > 0 && origH > 0) {
		const ratio = Math.max(newW / origW, newH / origH)
		newW = Math.max(16, origW * ratio)
		newH = Math.max(16, origH * ratio)
		if (handle.includes('w') && !altKey) shiftX = origW - newW
		if (handle.includes('n') && !altKey) shiftY = origH - newH
	}

	const sgnX = ol.scaleX < 0 ? -1 : 1
	const sgnY = ol.scaleY < 0 ? -1 : 1
	let nextX = altKey ? ol.x + (origW - newW) * 0.5 : ol.x + shiftX
	let nextY = altKey ? ol.y + (origH - newH) * 0.5 : ol.y + shiftY
	let smartGuides: SmartAlignGuide[] = []

	// Axis-aligned magnetic edge snap during non-rotated, non-Alt, non-aspect-locked resize
	if (snapEnabled && !altKey && !shiftKey && Math.abs(ol.rotation % 360) < 0.01) {
		const thresh = 6 / Math.max(0.2, zoom)
		const siblings = allLayers.filter((l) => l.visible && l.id !== ol.id).map(getLayerSnapBox)
		const snapped = computeResizeSnap(
			{ x: nextX, y: nextY, width: newW, height: newH },
			handle,
			siblings,
			guides,
			docWidth,
			docHeight,
			thresh
		)
		nextX = snapped.box.x
		nextY = snapped.box.y
		newW = snapped.box.width
		newH = snapped.box.height
		smartGuides = snapped.alignGuides
	}

	return {
		patch: {
			x: Math.round(nextX),
			y: Math.round(nextY),
			scaleX: sgnX * (newW / ol.width),
			scaleY: sgnY * (newH / ol.height)
		},
		smartGuides,
		hudText: `${Math.round(newW)} × ${Math.round(newH)} px`
	}
}

export function computeLayerRotateDrag(params: {
	origRot: number
	cx: number
	cy: number
	startAngle: number
	ax: number
	ay: number
	shiftKey: boolean
}): { rotation: number; hudText: string } {
	const { origRot, cx, cy, startAngle, ax, ay, shiftKey } = params
	const curAngle = Math.atan2(ay - cy, ax - cx)
	let deg = origRot + ((curAngle - startAngle) * 180) / Math.PI
	if (shiftKey) deg = Math.round(deg / 15) * 15
	deg = Math.round(deg)
	return { rotation: deg, hudText: `${deg}°` }
}

export function computeCropDrag(params: {
	origRect: CropRect
	handle: CropHandleKind
	newDraw: boolean
	startAx: number
	startAy: number
	ax: number
	ay: number
	cropAspect: CropAspectPreset
	shiftKey: boolean
}): { draftCrop: CropRect | null; hudText: string | null } {
	const { origRect, handle, newDraw, startAx, startAy, ax, ay, cropAspect, shiftKey } = params
	const dx = ax - startAx
	const dy = ay - startAy
	const presetRatio = parseCropAspect(cropAspect)

	if (newDraw) {
		if (Math.hypot(dx, dy) < 8) {
			return { draftCrop: null, hudText: null }
		}
		const lockedRatio = presetRatio ?? (shiftKey ? 1 : null)
		let spanW = Math.max(64, Math.min(16384, Math.abs(dx)))
		let spanH = Math.max(64, Math.min(16384, Math.abs(dy)))
		if (lockedRatio && lockedRatio > 0) {
			if (Math.abs(dx) >= Math.abs(dy)) {
				spanH = Math.max(64, Math.min(16384, spanW / lockedRatio))
				spanW = Math.max(64, Math.min(16384, spanH * lockedRatio))
			} else {
				spanW = Math.max(64, Math.min(16384, spanH * lockedRatio))
				spanH = Math.max(64, Math.min(16384, spanW / lockedRatio))
			}
		}
		const x = dx < 0 ? startAx - spanW : startAx
		const y = dy < 0 ? startAy - spanH : startAy
		const next: CropRect = {
			x: Math.round(x),
			y: Math.round(y),
			width: Math.round(spanW),
			height: Math.round(spanH)
		}
		return { draftCrop: next, hudText: `${next.width} × ${next.height} px` }
	}

	const lockedRatio =
		presetRatio ?? (shiftKey && origRect.height > 0 ? origRect.width / origRect.height : null)
	const next = updateCropRectByHandle(origRect, handle, dx, dy, lockedRatio)
	return {
		draftCrop: next,
		hudText:
			handle === 'move'
				? `X:${next.x} Y:${next.y} · ${next.width} × ${next.height} px`
				: `${next.width} × ${next.height} px`
	}
}
