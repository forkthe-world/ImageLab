// Shared Pointer Controller Context for Viewport
// ----------------------------------------------
// Bridges Viewport.tsx refs and imperative rendering callbacks into modular
// pointer controllers (viewportPointerDown, viewportPointerMove, viewportPointerUp)
// without triggering React re-renders during 60-120 FPS interactions.

import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { useT } from '../../../lib/i18n'
import type { Layer, StudioDocument } from '../../../lib/types'
import type { ImageLabCompositor, InspectPixelSample } from '../../../lib/webgl/compositor'
import type { StrokePaintEngine } from '../../../lib/webgl/maskCanvas'
import type { StudioState } from '../../../store/studioStore'
import type { ViewportDraft, ViewportDragState } from './viewportGeometry'

export interface LastStrokeAnchor {
	layerId: string
	mode: 'mask' | 'erase-mask' | 'color' | 'erase-pixel'
	lx: number
	ly: number
}

export interface SmartHoverState {
	encodedKey: string | null
	bufW: number
	bufH: number
	scaleX: number
	scaleY: number
	lastRunMs: number
	inFlight: boolean
}

export interface ViewportContextMenuState {
	x: number
	y: number
	kind: 'tool' | 'layer'
}

export interface ViewportPointerContext {
	t: ReturnType<typeof useT>
	containerRef: RefObject<HTMLDivElement | null>
	compositorRef: RefObject<ImageLabCompositor | null>
	maskEngineRef: RefObject<StrokePaintEngine | null>
	paintEngineRef: RefObject<StrokePaintEngine | null>
	camRef: RefObject<{ panX: number; panY: number; zoom: number }>
	userAdjustedCamRef: RefObject<boolean>
	pointerArtRef: RefObject<{ x: number; y: number; sx: number; sy: number } | null>
	spaceHeldRef: RefObject<boolean>
	shiftHeldRef: RefObject<boolean>
	altHeldRef: RefObject<boolean>
	lastCursorEmitRef: RefObject<number>
	isActivePaneRef: RefObject<boolean>
	onFocusPaneRef: RefObject<(() => void) | undefined>
	draftRef: RefObject<ViewportDraft>
	dragStateRef: RefObject<ViewportDragState>
	lastInspectMsRef: RefObject<number>
	pointerDownActiveRef: RefObject<boolean>
	suppressNextContextMenuRef: RefObject<boolean>
	lastStrokeAnchorRef: RefObject<LastStrokeAnchor | null>
	smartHoverRef: RefObject<SmartHoverState>
	setContextMenu: Dispatch<SetStateAction<ViewportContextMenuState | null>>
	setIsDraggingOverlay: Dispatch<SetStateAction<boolean>>
	setInspectSample: Dispatch<SetStateAction<InspectPixelSample | null>>
	resolvePaneDoc: (st: StudioState) => StudioDocument
	commitPaneZoom: (nextZoom: number) => void
	pushSceneToCompositor: () => void
	updateCursorStyle: () => void
	drawOverlay: () => void
	commitPenDraft: (closeLoop: boolean) => void
	snapMagneticArtPoint: (ax: number, ay: number) => { x: number; y: number }
	screenToArt: (
		clientX: number,
		clientY: number
	) => { sx: number; sy: number; ax: number; ay: number }
	openInlineTextForLayer: (layer: Layer) => void
	cancelPendingPaintFlush: () => void
	schedulePaintFlush: (pushCompositor: boolean) => void
}
