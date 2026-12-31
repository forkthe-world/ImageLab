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
	getLayerContentSnapBox,
	getLayerSnapBox,
	type SmartAlignGuide,
	type SmartSpacingGuide,
	type SnapBox
} from '../../../lib/smartGuides'
import type { CanvasGuide, Layer } from '../../../lib/types'
import {
	getLayerContentFrame,
	layerPxToArt,
	solveLayerOriginForAnchor,
	type HandleKind
} from './viewportGeometry'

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
	const thresh = 6 / Math.max(0.2, zoom)

	let smartGuides: SmartAlignGuide[] = []
	let spacingGuides: SmartSpacingGuide[] = []

	if (snapEnabled && !altKey) {
		const movingIds = new Set(items.map((it) => it.id))
		const siblings: SnapBox[] = allLayers
			.filter((l) => l.visible && !movingIds.has(l.id))
			.map(getLayerContentSnapBox)
			.filter((b): b is SnapBox => b !== null)

		const movingBox = getLayerSnapBox({ ...primaryLayer, x: nextX, y: nextY })
		const snap = computeMoveSnap(movingBox, siblings, guides, docWidth, docHeight, thresh)
		nextX = Math.round(nextX + snap.dx)
		nextY = Math.round(nextY + snap.dy)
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
	const hudBox = getLayerSnapBox({ ...primaryLayer, x: nextX, y: nextY })
	const hudText =
		items.length > 1
			? `ΔX:${snapDx} ΔY:${snapDy} (${items.length})`
			: `X:${Math.round(hudBox.x)} Y:${Math.round(hudBox.y)}`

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

	const frame = getLayerContentFrame(ol)
	const localRect = frame?.localRect ?? {
		x: 0,
		y: 0,
		width: Math.max(1, ol.width),
		height: Math.max(1, ol.height)
	}
	const origW = frame ? frame.w : ol.width * Math.abs(ol.scaleX)
	const origH = frame ? frame.h : ol.height * Math.abs(ol.scaleY)
	const minDim = Math.min(16, Math.max(4, Math.min(origW, origH)))
	let newW = origW
	let newH = origH
	const mult = altKey ? 2 : 1

	if (handle.includes('e')) newW = Math.max(minDim, origW + ldx * mult)
	if (handle.includes('w')) newW = Math.max(minDim, origW - ldx * mult)
	if (handle.includes('s')) newH = Math.max(minDim, origH + ldy * mult)
	if (handle.includes('n')) newH = Math.max(minDim, origH - ldy * mult)

	if (shiftKey && origW > 0 && origH > 0) {
		const ratio = Math.max(newW / origW, newH / origH)
		newW = Math.max(minDim, origW * ratio)
		newH = Math.max(minDim, origH * ratio)
	}

	let smartGuides: SmartAlignGuide[] = []
	const isAxisAligned = Math.abs(ol.rotation % 360) < 0.01

	// Axis-aligned magnetic edge snap during non-rotated, non-Alt, non-aspect-locked resize
	if (snapEnabled && !altKey && !shiftKey && isAxisAligned) {
		const thresh = 6 / Math.max(0.2, zoom)
		const siblings = allLayers
			.filter((l) => l.visible && l.id !== ol.id)
			.map(getLayerContentSnapBox)
			.filter((b): b is SnapBox => b !== null)
		const origBoxX = frame ? frame.cx - origW * 0.5 : ol.x
		const origBoxY = frame ? frame.cy - origH * 0.5 : ol.y
		const tentativeX = handle.includes('w') ? origBoxX + (origW - newW) : origBoxX
		const tentativeY = handle.includes('n') ? origBoxY + (origH - newH) : origBoxY
		const snapped = computeResizeSnap(
			{ x: tentativeX, y: tentativeY, width: newW, height: newH },
			handle,
			siblings,
			guides,
			docWidth,
			docHeight,
			thresh
		)
		newW = snapped.box.width
		newH = snapped.box.height
		smartGuides = snapped.alignGuides
	}

	const sgnX = ol.scaleX < 0 ? -1 : 1
	const sgnY = ol.scaleY < 0 ? -1 : 1
	const nextScaleX = sgnX * (newW / Math.max(1e-4, localRect.width))
	const nextScaleY = sgnY * (newH / Math.max(1e-4, localRect.height))

	// Pin the opposite content corner/edge (or content center when Alt is held) in artboard space
	let anchorLx = localRect.x + localRect.width * 0.5
	let anchorLy = localRect.y + localRect.height * 0.5
	if (!altKey) {
		if (handle.includes('e')) {
			anchorLx = ol.scaleX >= 0 ? localRect.x : localRect.x + localRect.width
		} else if (handle.includes('w')) {
			anchorLx = ol.scaleX >= 0 ? localRect.x + localRect.width : localRect.x
		}
		if (handle.includes('s')) {
			anchorLy = ol.scaleY >= 0 ? localRect.y : localRect.y + localRect.height
		} else if (handle.includes('n')) {
			anchorLy = ol.scaleY >= 0 ? localRect.y + localRect.height : localRect.y
		}
	}
	const pinnedArt = layerPxToArt(ol, anchorLx, anchorLy)
	const origin = solveLayerOriginForAnchor(
		{
			width: ol.width,
			height: ol.height,
			scaleX: nextScaleX,
			scaleY: nextScaleY,
			rotation: ol.rotation
		},
		anchorLx,
		anchorLy,
		pinnedArt.ax,
		pinnedArt.ay
	)

	return {
		patch: {
			x: isAxisAligned ? Math.round(origin.x) : Math.round(origin.x * 100) / 100,
			y: isAxisAligned ? Math.round(origin.y) : Math.round(origin.y * 100) / 100,
			scaleX: nextScaleX,
			scaleY: nextScaleY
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
	origLayer?: Layer
	pivotLocal?: { lx: number; ly: number }
}): { x?: number; y?: number; rotation: number; hudText: string } {
	const { origRot, cx, cy, startAngle, ax, ay, shiftKey, origLayer, pivotLocal } = params
	const curAngle = Math.atan2(ay - cy, ax - cx)
	let deg = origRot + ((curAngle - startAngle) * 180) / Math.PI
	if (shiftKey) deg = Math.round(deg / 15) * 15
	deg = Math.round(deg)
	if (origLayer && pivotLocal) {
		const origin = solveLayerOriginForAnchor(
			{
				width: origLayer.width,
				height: origLayer.height,
				scaleX: origLayer.scaleX,
				scaleY: origLayer.scaleY,
				rotation: deg
			},
			pivotLocal.lx,
			pivotLocal.ly,
			cx,
			cy
		)
		return {
			x: Math.round(origin.x * 100) / 100,
			y: Math.round(origin.y * 100) / 100,
			rotation: deg,
			hudText: `${deg}°`
		}
	}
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
