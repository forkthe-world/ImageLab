// Viewport Dynamic Cursor Resolver
// --------------------------------
// Pure CSS cursor resolution for all 19 studio tools, drag states, hover handles,
// guides, lights, smart selection states, and modifier overrides.

import { getToolCssCursor } from '../../../lib/toolCursors'
import type { StudioDocument } from '../../../lib/types'
import type { StudioState } from '../../../store/studioStore'
import {
	buildEffectiveDoc,
	cursorForCropHandle,
	cursorForHandle,
	type ViewportDraft,
	type ViewportDragState
} from './viewportGeometry'
import { isSelectionToolId } from './viewportRegistry'

export interface ViewportCursorParams {
	state: StudioState
	baseDoc: StudioDocument
	drag: ViewportDragState
	draft: ViewportDraft
	spaceHeld: boolean
	shiftHeld: boolean
	altHeld: boolean
	onIconReady: () => void
}

export function computeViewportCursorStyle({
	state: st,
	baseDoc,
	drag,
	draft: d,
	spaceHeld,
	shiftHeld,
	altHeld,
	onIconReady
}: ViewportCursorParams): string {
	if (drag?.kind === 'pan') {
		return getToolCssCursor('hand', 'grabbing', onIconReady)
	}
	if (st.activeTool === 'hand' || spaceHeld) {
		return getToolCssCursor('hand', 'default', onIconReady)
	}
	if (drag?.kind === 'wipe' || d.hoverWipe) {
		return 'col-resize'
	}
	if (drag?.kind === 'guide') {
		return drag.axis === 'x' ? 'col-resize' : 'row-resize'
	}
	if (drag?.kind === 'table-divider') {
		return drag.axis === 'col' ? 'col-resize' : 'row-resize'
	}
	if (d.hoverTableDivider) {
		return d.hoverTableDivider.axis === 'col' ? 'col-resize' : 'row-resize'
	}
	if (d.hoverGuideAxis) {
		return d.hoverGuideAxis === 'x' ? 'col-resize' : 'row-resize'
	}
	if (drag?.kind === 'light') {
		return drag.zMode ? 'ns-resize' : 'grabbing'
	}
	if (drag?.kind === 'perspective-grid-handle') {
		return 'grabbing'
	}
	if (d.hoverPerspectiveHandle) {
		return 'grab'
	}
	if (d.hoverLightId) {
		return shiftHeld ? 'ns-resize' : 'grab'
	}
	if (st.activeTool === 'zoom') {
		return getToolCssCursor('zoom', altHeld ? 'zoom-out' : 'default', onIconReady)
	}
	if (
		st.pickingFocus ||
		st.pickingWhiteBalance ||
		st.pickingFilterTarget ||
		(st.segPickAction && st.viewChannel === 'segmentation')
	) {
		return 'crosshair'
	}
	if (
		altHeld &&
		(st.activeTool === 'paint' ||
			st.activeTool === 'pixel-pencil' ||
			st.activeTool === 'heal' ||
			st.activeTool === 'clone' ||
			st.activeTool === 'shape' ||
			st.activeTool === 'fill')
	) {
		return 'crosshair'
	}
	if (
		st.activeTool === 'paint' ||
		st.activeTool === 'eraser' ||
		st.activeTool === 'heal' ||
		st.activeTool === 'clone' ||
		st.activeTool === 'tone-brush' ||
		st.activeTool === 'symbol-sprayer' ||
		(isSelectionToolId(st.activeTool) && st.marqueeShape === 'smart-brush')
	) {
		return 'none'
	}
	if (isSelectionToolId(st.activeTool) && d.polyDraft?.nearStart) {
		return 'pointer'
	}
	if (st.activeTool === 'pen' && d.penDraft?.nearStart) {
		return 'pointer'
	}
	if ((st.activeTool === 'pen' || st.activeTool === 'direct-select') && d.vectorSegmentHover) {
		if (d.vectorSegmentHover.kind === 'anchor') {
			return 'move'
		}
		if (d.vectorSegmentHover.kind === 'segment') {
			return 'grab'
		}
		return 'pointer'
	}
	if (st.smartSelectBusy && isSelectionToolId(st.activeTool)) {
		return 'progress'
	}
	if (
		isSelectionToolId(st.activeTool) &&
		(st.marqueeShape === 'smart-wand' ||
			st.marqueeShape === 'smart-object' ||
			st.marqueeShape === 'smart-range')
	) {
		return 'crosshair'
	}
	if (
		st.activeTool === 'eyedropper' ||
		st.activeTool === 'pixel-pencil' ||
		isSelectionToolId(st.activeTool) ||
		st.activeTool === 'pen' ||
		st.activeTool === 'direct-select' ||
		st.activeTool === 'shape' ||
		st.activeTool === 'shape-builder' ||
		st.activeTool === 'width' ||
		st.activeTool === 'blend' ||
		st.activeTool === 'mesh' ||
		st.activeTool === 'live-paint' ||
		st.activeTool === 'intertwine' ||
		st.activeTool === 'perspective-grid' ||
		st.activeTool === 'graph' ||
		st.activeTool === 'fill' ||
		st.activeTool === 'text' ||
		st.activeTool === 'light'
	) {
		return getToolCssCursor(st.activeTool, 'default', onIconReady)
	}
	if (st.activeTool === 'crop') {
		return cursorForCropHandle(drag?.kind === 'crop' ? drag.handle : d.hoverCropHandle)
	}
	if (st.activeTool === 'select') {
		const doc = buildEffectiveDoc(baseDoc, d)
		const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (drag?.kind === 'resize') {
			return cursorForHandle(drag.handle, sel?.rotation ?? 0)
		}
		if (drag?.kind === 'rotate') {
			return 'grabbing'
		}
		if (d.hoverHandle && sel) {
			return cursorForHandle(d.hoverHandle, sel.rotation)
		}
		if (drag?.kind === 'layer') {
			return 'move'
		}
		if (d.hoverLayer) {
			return d.hoverLayer.locked ? 'not-allowed' : 'move'
		}
		return getToolCssCursor('select', 'default', onIconReady)
	}
	return getToolCssCursor('select', 'default', onIconReady)
}
