// Multi-Pane Viewport Registry & Shared Camera Helpers
// ----------------------------------------------------
// Extracted from Viewport.tsx to track live mounted panes and route active-pane
// compositor access, zoom steps, and camera synchronization without circular deps.

import { emitCameraMatchSync } from '../../../lib/multiWindowController'
import type { ToolId, ViewChannel } from '../../../lib/types'
import type { ImageLabCompositor } from '../../../lib/webgl/compositor'
import { useStudioStore } from '../../../store/studioStore'

export function isSelectionToolId(tool: ToolId): boolean {
	return tool === 'marquee' || tool === 'lasso' || tool === 'smart-select'
}

export interface ViewportProps {
	paneId?: string
	docId?: string
	isActivePane?: boolean
	channelOverride?: ViewChannel | null
	onFocusPane?: () => void
	onZoomChange?: (zoom: number) => void
}

export interface ViewportRegistryEntry {
	paneId: string
	docId: string
	compositor: ImageLabCompositor | null
	stepZoom: (targetZoom: number, isAbsolute?: boolean) => void
	getCamera: () => { panX: number; panY: number; zoom: number }
	setCamera: (patch: Partial<{ panX: number; panY: number; zoom: number }>) => void
	fitView: () => void
}

export const viewportRegistry = new Map<string, ViewportRegistryEntry>()

function getActiveRegistryEntry(): ViewportRegistryEntry | null {
	const activePaneId = useStudioStore.getState().viewportLayout.activePaneId
	if (activePaneId && viewportRegistry.has(activePaneId)) {
		return viewportRegistry.get(activePaneId)!
	}
	const first = viewportRegistry.values().next()
	return first.done ? null : first.value
}

export function getActiveCompositor(): ImageLabCompositor | null {
	return getActiveRegistryEntry()?.compositor ?? null
}

export function stepActiveViewportZoom(targetZoom: number, isAbsolute = false): void {
	getActiveRegistryEntry()?.stepZoom(targetZoom, isAbsolute)
}

export function getViewportZoomForPane(paneId: string): number | null {
	return viewportRegistry.get(paneId)?.getCamera().zoom ?? null
}

export function matchViewportCameras(mode: 'zoom' | 'location' | 'all'): void {
	const source = getActiveRegistryEntry()
	if (!source) return
	const cam = source.getCamera()
	for (const entry of viewportRegistry.values()) {
		if (entry.paneId === source.paneId) continue
		if (mode === 'zoom') entry.setCamera({ zoom: cam.zoom })
		else if (mode === 'location') entry.setCamera({ panX: cam.panX, panY: cam.panY })
		else entry.setCamera({ panX: cam.panX, panY: cam.panY, zoom: cam.zoom })
	}
	emitCameraMatchSync(mode, cam)
}
