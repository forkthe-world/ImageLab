// Imperative WebGL2 Viewport & HiDPI Overlay
// ------------------------------------------
// Description: Full-bleed GPU canvas with zero-rerender drag drafts, alpha-aware hit testing,
// live 8-handle resize & rotate, snap guides, dynamic cursors, color loupe, 3D light Z-height,
// live mask brush, inline text editing, and canvas context menu.

import { Loader2, Maximize2, Minus, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { resolvePressureScale } from '../../lib/brushGeometry'
import { parseCropAspect, updateCropRectByHandle } from '../../lib/canvasCrop'
import { loadProjectContainerAsync } from '../../lib/containerClient'
import { useT } from '../../lib/i18n'
import { normalizeSelectedIds } from '../../lib/layerSelection'
import { fileToDataUrl, measureImageDataUrl } from '../../lib/localFiles'
import { formatUsd } from '../../lib/pricing'
import { isDirectoryPickerSupported } from '../../lib/shootLibrary'
import {
	clampSelectionToCanvas,
	normalizeLassoSelection,
	normalizeSelectionRect
} from '../../lib/selectionOps'
import { getToolCssCursor } from '../../lib/toolCursors'
import type { Layer } from '../../lib/types'
import { ImageLabCompositor, type InspectPixelSample } from '../../lib/webgl/compositor'
import { StrokePaintEngine } from '../../lib/webgl/maskCanvas'
import { useShootStore } from '../../store/shootStore'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { ScopesPanel } from './ScopesPanel'
import { AtelierIconImg } from './StudioIcons'
import { drawViewportOverlay } from './viewport/drawViewportOverlay'
import { FloatingOpCard } from './viewport/FloatingOpCard'
import { InspectChannelBanner } from './viewport/InspectChannelBanner'
import { SelectionFloatingPill } from './viewport/SelectionFloatingPill'
import { ViewportContextMenu } from './viewport/ViewportContextMenu'
import {
	artToLayerPx,
	buildEffectiveDoc,
	clampViewportZoom,
	computeWheelZoomFactor,
	createInitialViewportDraft,
	cursorForCropHandle,
	cursorForHandle,
	getLayerGeometry,
	getLayerHandles,
	getWorkspaceBgHex,
	hitTestCropHandle,
	isLightsVisible,
	RULER_PX,
	type ViewportDraft,
	type ViewportDragState
} from './viewport/viewportGeometry'

let activeCompositorRef: ImageLabCompositor | null = null
let activeDoodleEngineRef: StrokePaintEngine | null = null
let activeViewportZoomStepRef: ((targetZoom: number, isAbsolute?: boolean) => void) | null = null

export function getActiveCompositor(): ImageLabCompositor | null {
	return activeCompositorRef
}

export function stepActiveViewportZoom(targetZoom: number, isAbsolute = false): void {
	activeViewportZoomStepRef?.(targetZoom, isAbsolute)
}

export function exportActiveDoodleDataUrl(): string | undefined {
	if (!activeDoodleEngineRef || !useStudioStore.getState().hasDoodleOverlay) return undefined
	return activeDoodleEngineRef.exportDataUrl()
}

export function Viewport() {
	const t = useT()
	const containerRef = useRef<HTMLDivElement>(null)
	const glCanvasRef = useRef<HTMLCanvasElement>(null)
	const overlayRef = useRef<HTMLCanvasElement>(null)
	const compositorRef = useRef<ImageLabCompositor | null>(null)
	const maskEngineRef = useRef<StrokePaintEngine | null>(null)
	const paintEngineRef = useRef<StrokePaintEngine | null>(null)
	const doodleEngineRef = useRef<StrokePaintEngine | null>(null)

	const camRef = useRef({ panX: 120, panY: 48, zoom: 0.65 })
	const pointerArtRef = useRef<{ x: number; y: number; sx: number; sy: number } | null>(null)
	const spaceHeldRef = useRef(false)
	const shiftHeldRef = useRef(false)
	const altHeldRef = useRef(false)
	const lastCursorEmitRef = useRef(0)

	// Imperative draft state for zero-rerender 60-120 FPS interactions
	const draftRef = useRef<ViewportDraft>(createInitialViewportDraft())

	const dragStateRef = useRef<ViewportDragState>(null)

	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)
	const activeTool = useStudioStore((s) => s.activeTool)
	const workspaceMode = useStudioStore((s) => s.workspaceMode)
	const inspectorTab = useStudioStore((s) => s.inspectorTab)
	const viewChannel = useStudioStore((s) => s.viewChannel)
	const inspectSoloSelected = useStudioStore((s) => s.inspectSoloSelected)
	const depthColormap = useStudioStore((s) => s.depthColormap)
	const normalDiagOverlay = useStudioStore((s) => s.normalDiagOverlay)
	const inspectOverlayOpacity = useStudioStore((s) => s.inspectOverlayOpacity)
	const wipeEnabled = useStudioStore((s) => s.wipeEnabled)
	const wipeX = useStudioStore((s) => s.wipeX)
	const wipeMode = useStudioStore((s) => s.wipeMode)
	const selectedLightId = useStudioStore((s) => s.selectedLightId)
	const pickingFocus = useStudioStore((s) => s.pickingFocus)
	const setPickingFocus = useStudioStore((s) => s.setPickingFocus)
	const segPickAction = useStudioStore((s) => s.segPickAction)
	const setSegPickAction = useStudioStore((s) => s.setSegPickAction)
	const applySegmentationPick = useStudioStore((s) => s.applySegmentationPick)
	const updateDepthFx = useStudioStore((s) => s.updateDepthFx)
	const brushSize = useStudioStore((s) => s.brushSize)
	const brushHardness = useStudioStore((s) => s.brushHardness)
	const brushOpacity = useStudioStore((s) => s.brushOpacity)
	const brushColor = useStudioStore((s) => s.brushColor)
	const brushPreset = useStudioStore((s) => s.brushPreset)
	const symmetryMode = useStudioStore((s) => s.symmetryMode)
	const doodleColor = useStudioStore((s) => s.doodleColor)
	const activeSelection = useStudioStore((s) => s.activeSelection)
	const marqueeShape = useStudioStore((s) => s.marqueeShape)
	const cropRect = useStudioStore((s) => s.cropRect)
	const cropAspect = useStudioStore((s) => s.cropAspect)
	const shapeKind = useStudioStore((s) => s.shapeKind)
	const shapeDrawMode = useStudioStore((s) => s.shapeDrawMode)
	const shapeFill = useStudioStore((s) => s.shapeFill)
	const shapeFill2 = useStudioStore((s) => s.shapeFill2)
	const shapeUseGradient = useStudioStore((s) => s.shapeUseGradient)
	const shapeStroke = useStudioStore((s) => s.shapeStroke)
	const shapeStrokeWidth = useStudioStore((s) => s.shapeStrokeWidth)
	const doodleClearSeq = useStudioStore((s) => s.doodleClearSeq)
	const fitRequestSeq = useStudioStore((s) => s.fitRequestSeq)
	const zoom = useStudioStore((s) => s.zoom)
	const scopesOpen = useStudioStore((s) => s.scopesOpen)
	const activeOpCard = useStudioStore((s) => s.activeOpCard)
	const busyJob = useStudioStore((s) => s.busyJob)
	const compositorBackend = useStudioStore((s) => s.compositorBackend)
	const settings = useStudioStore((s) => s.settings)

	const setZoom = useStudioStore((s) => s.setZoom)
	const requestFitView = useStudioStore((s) => s.requestFitView)
	const setCompositorBackend = useStudioStore((s) => s.setCompositorBackend)
	const setCursorPos = useStudioStore((s) => s.setCursorPos)
	const setSelectedLightId = useStudioStore((s) => s.setSelectedLightId)
	const setWipeX = useStudioStore((s) => s.setWipeX)
	const setHasDoodleOverlay = useStudioStore((s) => s.setHasDoodleOverlay)
	const setEyedropperHex = useStudioStore((s) => s.setEyedropperHex)
	const showToast = useStudioStore((s) => s.showToast)
	const selectLayer = useStudioStore((s) => s.selectLayer)
	const toggleLayerSelection = useStudioStore((s) => s.toggleLayerSelection)
	const setSelectedLayerIds = useStudioStore((s) => s.setSelectedLayerIds)
	const updateLayer = useStudioStore((s) => s.updateLayer)
	const updateLayersBatch = useStudioStore((s) => s.updateLayersBatch)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const updateLight = useStudioStore((s) => s.updateLight)
	const addLightAt = useStudioStore((s) => s.addLightAt)
	const addTextLayerAt = useStudioStore((s) => s.addTextLayerAt)
	const addBlankPaintLayer = useStudioStore((s) => s.addBlankPaintLayer)
	const addVectorShapeLayer = useStudioStore((s) => s.addVectorShapeLayer)
	const stampVectorShapeOnLayer = useStudioStore((s) => s.stampVectorShapeOnLayer)
	const rasterizeLayer = useStudioStore((s) => s.rasterizeLayer)
	const updateTextStyle = useStudioStore((s) => s.updateTextStyle)
	const addGuide = useStudioStore((s) => s.addGuide)
	const updateGuide = useStudioStore((s) => s.updateGuide)
	const removeGuide = useStudioStore((s) => s.removeGuide)
	const setActiveSelection = useStudioStore((s) => s.setActiveSelection)
	const setCropRect = useStudioStore((s) => s.setCropRect)
	const applyActiveCrop = useStudioStore((s) => s.applyActiveCrop)
	const setBrush = useStudioStore((s) => s.setBrush)
	const setShapeOptions = useStudioStore((s) => s.setShapeOptions)
	const abortActiveJob = useStudioStore((s) => s.abortActiveJob)
	const setInspectorTab = useStudioStore((s) => s.setInspectorTab)
	const setNewDocOpen = useStudioStore((s) => s.setNewDocOpen)
	const addDocument = useStudioStore((s) => s.addDocument)
	const addRasterLayer = useStudioStore((s) => s.addRasterLayer)
	const emptyImportInputRef = useRef<HTMLInputElement>(null)
	const emptyFolderInputRef = useRef<HTMLInputElement>(null)
	const openFolderWithPicker = useShootStore((s) => s.openFolderWithPicker)
	const openFolderFromFileList = useShootStore((s) => s.openFolderFromFileList)

	const [elapsedSec, setElapsedSec] = useState(0)
	const [inspectSample, setInspectSample] = useState<InspectPixelSample | null>(null)
	const lastInspectMsRef = useRef(0)
	const pointerDownActiveRef = useRef(false)
	const [inlineEdit, setInlineEdit] = useState<{
		layerId: string
		text: string
		screenX: number
		screenY: number
		screenW: number
		screenH: number
		fontSizePx: number
		color: string
		fontFamily: string
	} | null>(null)
	const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)
	const [isDraggingOverlay, setIsDraggingOverlay] = useState(false)

	useEffect(() => {
		if (!busyJob) {
			setElapsedSec(0)
			return
		}
		const id = setInterval(() => {
			setElapsedSec((Date.now() - busyJob.startedAt) / 1000)
		}, 100)
		return () => clearInterval(id)
	}, [busyJob])

	const pushSceneToCompositor = () => {
		const st = useStudioStore.getState()
		const baseDoc = getActiveDocument(st)
		const effectiveDoc = buildEffectiveDoc(baseDoc, draftRef.current)
		const prevOp =
			baseDoc.historyIndex > 0
				? baseDoc.history[baseDoc.historyIndex - 1]?.snapshot.layers
				: undefined

		compositorRef.current?.updateScene(effectiveDoc, camRef.current, {
			channel: st.viewChannel,
			inspectSoloSelected: st.inspectSoloSelected,
			depthColormap: st.depthColormap,
			normalDiagOverlay: st.normalDiagOverlay,
			inspectOverlayOpacity: st.inspectOverlayOpacity,
			wipeEnabled: st.wipeEnabled,
			wipeX: draftRef.current.wipeX ?? st.wipeX,
			wipeMode: st.wipeMode,
			historyPrevLayers: prevOp,
			compareUnlit: draftRef.current.compareUnlit,
			liveMaskOverride: draftRef.current.liveMaskOverride,
			liveRasterOverride: draftRef.current.liveRasterOverride,
			workspaceBgHex: getWorkspaceBgHex(st.settings.colorScheme)
		})
	}

	const updateCursorStyle = () => {
		const overlay = overlayRef.current
		if (!overlay) return
		const st = useStudioStore.getState()
		const drag = dragStateRef.current
		const d = draftRef.current

		if (drag?.kind === 'pan') {
			overlay.style.cursor = getToolCssCursor('hand', 'grabbing', updateCursorStyle)
			return
		}
		if (st.activeTool === 'hand' || spaceHeldRef.current) {
			overlay.style.cursor = getToolCssCursor('hand', 'default', updateCursorStyle)
			return
		}
		if (drag?.kind === 'wipe' || d.hoverWipe) {
			overlay.style.cursor = 'col-resize'
			return
		}
		if (drag?.kind === 'guide') {
			overlay.style.cursor = drag.axis === 'x' ? 'col-resize' : 'row-resize'
			return
		}
		if (d.hoverGuideAxis) {
			overlay.style.cursor = d.hoverGuideAxis === 'x' ? 'col-resize' : 'row-resize'
			return
		}
		if (drag?.kind === 'light') {
			overlay.style.cursor = drag.zMode ? 'ns-resize' : 'grabbing'
			return
		}
		if (d.hoverLightId) {
			overlay.style.cursor = shiftHeldRef.current ? 'ns-resize' : 'grab'
			return
		}
		if (st.activeTool === 'zoom') {
			overlay.style.cursor = getToolCssCursor(
				'zoom',
				altHeldRef.current ? 'zoom-out' : 'default',
				updateCursorStyle
			)
			return
		}
		if (altHeldRef.current && (st.activeTool === 'paint' || st.activeTool === 'shape')) {
			overlay.style.cursor = 'crosshair'
			return
		}
		if (
			st.activeTool === 'mask-brush' ||
			st.activeTool === 'mask-eraser' ||
			st.activeTool === 'paint' ||
			st.activeTool === 'doodle'
		) {
			overlay.style.cursor = 'none'
			return
		}
		if (
			st.activeTool === 'eyedropper' ||
			st.activeTool === 'marquee' ||
			st.activeTool === 'shape' ||
			st.activeTool === 'text' ||
			st.activeTool === 'cutout' ||
			st.activeTool === 'light' ||
			st.activeTool === 'wipe'
		) {
			overlay.style.cursor = getToolCssCursor(st.activeTool, 'default', updateCursorStyle)
			return
		}
		if (st.activeTool === 'crop') {
			overlay.style.cursor = cursorForCropHandle(
				drag?.kind === 'crop' ? drag.handle : d.hoverCropHandle
			)
			return
		}
		if (st.activeTool === 'select') {
			const doc = buildEffectiveDoc(getActiveDocument(st), draftRef.current)
			const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
			if (drag?.kind === 'resize') {
				overlay.style.cursor = cursorForHandle(drag.handle, sel?.rotation ?? 0)
				return
			}
			if (drag?.kind === 'rotate') {
				overlay.style.cursor = 'grabbing'
				return
			}
			if (d.hoverHandle && sel) {
				overlay.style.cursor = cursorForHandle(d.hoverHandle, sel.rotation)
				return
			}
			if (drag?.kind === 'layer') {
				overlay.style.cursor = 'move'
				return
			}
			if (d.hoverLayer) {
				overlay.style.cursor = d.hoverLayer.locked ? 'not-allowed' : 'move'
				return
			}
			overlay.style.cursor = getToolCssCursor('select', 'default', updateCursorStyle)
			return
		}
		overlay.style.cursor = getToolCssCursor('select', 'default', updateCursorStyle)
	}

	const drawOverlay = () => {
		const overlay = overlayRef.current
		const container = containerRef.current
		if (!overlay || !container) return
		const st = useStudioStore.getState()
		drawViewportOverlay({
			overlay,
			container,
			cam: camRef.current,
			draft: draftRef.current,
			pointerArt: pointerArtRef.current,
			isDragging: Boolean(dragStateRef.current),
			doodleCanvas: doodleEngineRef.current?.canvas ?? null,
			state: st,
			baseDoc: getActiveDocument(st),
			colorScheme: st.settings.colorScheme,
			onCursorIconReady: drawOverlay
		})
	}

	// Initialize WebGL2 compositor + resize observer
	useEffect(() => {
		const glCanvas = glCanvasRef.current
		const container = containerRef.current
		if (!glCanvas || !container) return

		const comp = new ImageLabCompositor(glCanvas, (b) => setCompositorBackend(b))
		compositorRef.current = comp
		activeCompositorRef = comp

		maskEngineRef.current = new StrokePaintEngine(activeDoc.width, activeDoc.height)
		paintEngineRef.current = new StrokePaintEngine(activeDoc.width, activeDoc.height)
		doodleEngineRef.current = new StrokePaintEngine(activeDoc.width, activeDoc.height)
		activeDoodleEngineRef = doodleEngineRef.current

		const syncSize = () => {
			const dpr = window.devicePixelRatio || 1
			const cw = Math.max(100, container.clientWidth)
			const ch = Math.max(100, container.clientHeight)
			glCanvas.width = Math.round(cw * dpr)
			glCanvas.height = Math.round(ch * dpr)
			pushSceneToCompositor()
			drawOverlay()
		}

		const ro = new ResizeObserver(syncSize)
		ro.observe(container)
		syncSize()

		return () => {
			ro.disconnect()
			comp.dispose()
			if (activeCompositorRef === comp) activeCompositorRef = null
			activeDoodleEngineRef = null
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [])

	// Sync scene on document/view/settings changes
	useEffect(() => {
		pushSceneToCompositor()
		drawOverlay()
		updateCursorStyle()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [
		activeDoc,
		rawSelectedIds,
		viewChannel,
		inspectSoloSelected,
		depthColormap,
		normalDiagOverlay,
		inspectOverlayOpacity,
		wipeEnabled,
		wipeX,
		wipeMode,
		selectedLightId,
		activeTool,
		cropRect,
		workspaceMode,
		inspectorTab,
		settings.colorScheme
	])

	useEffect(() => {
		if (viewChannel === 'composite') setInspectSample(null)
	}, [viewChannel])

	// Animate marching ants only while a pixel selection is active
	useEffect(() => {
		drawOverlay()
		if (!activeSelection) return
		let raf = 0
		let lastTick = 0
		const tick = (now: number) => {
			if (now - lastTick >= 90) {
				lastTick = now
				drawOverlay()
			}
			raf = requestAnimationFrame(tick)
		}
		raf = requestAnimationFrame(tick)
		return () => cancelAnimationFrame(raf)
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [activeSelection])

	// Clear doodle engine on demand
	useEffect(() => {
		if (!doodleEngineRef.current) return
		doodleEngineRef.current.resize(activeDoc.width, activeDoc.height, false)
		doodleEngineRef.current.clearTransparent()
		drawOverlay()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [doodleClearSeq, activeDoc.id])

	// Fit artboard inside visible area
	useEffect(() => {
		const container = containerRef.current
		if (!container) return
		const availW = Math.max(240, container.clientWidth - 80)
		const availH = Math.max(240, container.clientHeight - 70)
		const nextZoom = Math.min(1.5, Math.min(availW / activeDoc.width, availH / activeDoc.height))
		const panX = (container.clientWidth - activeDoc.width * nextZoom) * 0.5
		const panY = (container.clientHeight - activeDoc.height * nextZoom) * 0.5
		camRef.current = { panX, panY, zoom: nextZoom }
		setZoom(nextZoom)
		pushSceneToCompositor()
		drawOverlay()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [fitRequestSeq, activeDoc.id])

	// Modifier key listeners (Space, Shift, Alt) to keep cursors live
	useEffect(() => {
		const down = (e: KeyboardEvent) => {
			if (
				e.code === 'Space' &&
				!e.repeat &&
				document.activeElement?.tagName !== 'TEXTAREA' &&
				document.activeElement?.tagName !== 'INPUT'
			) {
				spaceHeldRef.current = true
				updateCursorStyle()
			}
			if (e.key === 'Shift') {
				shiftHeldRef.current = true
				updateCursorStyle()
			}
			if (e.key === 'Alt') {
				altHeldRef.current = true
				updateCursorStyle()
			}
			if (e.key === 'Escape' && useStudioStore.getState().pickingFocus) {
				setPickingFocus(false)
			}
			if (e.key === 'Escape' && useStudioStore.getState().segPickAction) {
				setSegPickAction(null)
			}
			if (
				e.key === '\\' &&
				!e.repeat &&
				document.activeElement?.tagName !== 'TEXTAREA' &&
				document.activeElement?.tagName !== 'INPUT' &&
				!document.querySelector('dialog[open]')
			) {
				draftRef.current.compareUnlit = true
				draftRef.current.hudText = 'Before (Unlit)'
				pushSceneToCompositor()
				drawOverlay()
			}
		}
		const up = (e: KeyboardEvent) => {
			if (e.code === 'Space') {
				spaceHeldRef.current = false
				updateCursorStyle()
			}
			if (e.key === 'Shift') {
				shiftHeldRef.current = false
				updateCursorStyle()
			}
			if (e.key === 'Alt') {
				altHeldRef.current = false
				updateCursorStyle()
			}
			if (e.key === '\\' && draftRef.current.compareUnlit) {
				draftRef.current.compareUnlit = false
				draftRef.current.hudText = null
				pushSceneToCompositor()
				drawOverlay()
			}
		}
		const resetHeld = () => {
			spaceHeldRef.current = false
			shiftHeldRef.current = false
			altHeldRef.current = false
			if (draftRef.current.compareUnlit) {
				draftRef.current.compareUnlit = false
				draftRef.current.hudText = null
				pushSceneToCompositor()
				drawOverlay()
			}
			updateCursorStyle()
		}
		window.addEventListener('keydown', down)
		window.addEventListener('keyup', up)
		window.addEventListener('blur', resetHeld)
		return () => {
			window.removeEventListener('keydown', down)
			window.removeEventListener('keyup', up)
			window.removeEventListener('blur', resetHeld)
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [])

	const screenToArt = (clientX: number, clientY: number) => {
		const rect = containerRef.current!.getBoundingClientRect()
		const sx = clientX - rect.left
		const sy = clientY - rect.top
		const ax = (sx - camRef.current.panX) / camRef.current.zoom
		const ay = (sy - camRef.current.panY) / camRef.current.zoom
		return { sx, sy, ax, ay }
	}

	const openInlineTextForLayer = (layer: Layer) => {
		if (!layer.textStyle) return
		const cam = camRef.current
		setInlineEdit({
			layerId: layer.id,
			text: layer.textStyle.text,
			screenX: cam.panX + layer.x * cam.zoom,
			screenY: cam.panY + layer.y * cam.zoom,
			screenW: Math.max(120, layer.width * Math.abs(layer.scaleX) * cam.zoom),
			screenH: Math.max(40, layer.height * Math.abs(layer.scaleY) * cam.zoom),
			fontSizePx: Math.max(12, layer.textStyle.fontSize * Math.abs(layer.scaleY) * cam.zoom),
			color: layer.textStyle.color,
			fontFamily: layer.textStyle.fontFamily
		})
	}

	const handlePointerDown = async (e: React.PointerEvent<HTMLCanvasElement>) => {
		setContextMenu(null)
		if (e.button === 2) return
		pointerDownActiveRef.current = true
		const { sx, sy, ax, ay } = screenToArt(e.clientX, e.clientY)
		if (pickingFocus) {
			const sampled = compositorRef.current?.sampleWorldDepth(activeDoc, ax, ay)
			if (sampled !== null && sampled !== undefined) {
				updateDepthFx({ dofEnabled: true, focusDepth: Number(sampled.toFixed(3)) })
				commitHistory('Pick Focus Depth', 'relight')
				showToast(`${t('focusPicked')} (${sampled.toFixed(2)})`, 'success')
			}
			setPickingFocus(false)
			pointerDownActiveRef.current = false
			return
		}
		if (segPickAction && viewChannel === 'segmentation') {
			const sel = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
			if (sel) {
				const { w: lw, h: lh, cx, cy, rad } = getLayerGeometry(sel)
				const dx = ax - cx
				const dy = ay - cy
				const c = Math.cos(-rad)
				const s = Math.sin(-rad)
				const rx = dx * c - dy * s
				const ry = dx * s + dy * c
				const normX = rx / (Math.max(1, lw) * (sel.scaleX < 0 ? -1 : 1)) + 0.5
				const normY = ry / (Math.max(1, lh) * (sel.scaleY < 0 ? -1 : 1)) + 0.5
				void applySegmentationPick(sel.id, normX, normY, segPickAction)
			}
			pointerDownActiveRef.current = false
			return
		}
		e.currentTarget.setPointerCapture(e.pointerId)

		// Drag off horizontal/vertical rulers to create a new guide
		if (sy < RULER_PX && sx >= RULER_PX) {
			setIsDraggingOverlay(true)
			dragStateRef.current = { kind: 'guide', guideId: null, axis: 'y', pos: ay }
			draftRef.current.draftGuide = { guideId: null, axis: 'y', pos: Math.round(ay) }
			draftRef.current.hudText = `Y: ${Math.round(ay)} px`
			updateCursorStyle()
			drawOverlay()
			return
		}
		if (sx < RULER_PX && sy >= RULER_PX) {
			setIsDraggingOverlay(true)
			dragStateRef.current = { kind: 'guide', guideId: null, axis: 'x', pos: ax }
			draftRef.current.draftGuide = { guideId: null, axis: 'x', pos: Math.round(ax) }
			draftRef.current.hudText = `X: ${Math.round(ax)} px`
			updateCursorStyle()
			drawOverlay()
			return
		}

		if (e.button === 1 || activeTool === 'hand' || spaceHeldRef.current) {
			dragStateRef.current = {
				kind: 'pan',
				startX: sx,
				startY: sy,
				origPanX: camRef.current.panX,
				origPanY: camRef.current.panY
			}
			updateCursorStyle()
			return
		}

		if (activeTool === 'zoom') {
			const factor = e.altKey ? 0.8 : 1.25
			const nextZoom = clampViewportZoom(camRef.current.zoom * factor)
			camRef.current = { panX: sx - ax * nextZoom, panY: sy - ay * nextZoom, zoom: nextZoom }
			setZoom(nextZoom)
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (activeTool === 'eyedropper') {
			const hex = compositorRef.current?.samplePixelHex(sx, sy)
			if (hex) {
				setEyedropperHex(hex)
				showToast(`Sampled ${hex}`, 'info')
			}
			return
		}

		if (activeTool === 'text') {
			const newId = addTextLayerAt(ax, ay, 'TEXT')
			const created = getActiveDocument(useStudioStore.getState()).layers.find(
				(l) => l.id === newId
			)
			if (created) openInlineTextForLayer(created)
			return
		}

		if (activeTool === 'marquee') {
			if (marqueeShape === 'lasso') {
				const startPt = { x: ax, y: ay }
				dragStateRef.current = {
					kind: 'pixel-marquee',
					startAx: ax,
					startAy: ay,
					points: [startPt]
				}
				draftRef.current.draftSelection = {
					shape: 'lasso',
					x: Math.round(ax),
					y: Math.round(ay),
					width: 1,
					height: 1,
					points: [startPt]
				}
			} else {
				dragStateRef.current = { kind: 'pixel-marquee', startAx: ax, startAy: ay }
				draftRef.current.draftSelection = {
					shape: marqueeShape,
					x: Math.round(ax),
					y: Math.round(ay),
					width: 0,
					height: 0
				}
			}
			drawOverlay()
			return
		}

		if (activeTool === 'crop') {
			const currentCrop = cropRect ?? {
				x: 0,
				y: 0,
				width: activeDoc.width,
				height: activeDoc.height
			}
			const hit = hitTestCropHandle(currentCrop, sx, sy, camRef.current)
			if (hit) {
				dragStateRef.current = {
					kind: 'crop',
					handle: hit,
					startAx: ax,
					startAy: ay,
					origRect: { ...currentCrop }
				}
				draftRef.current.draftCrop = { ...currentCrop }
			} else {
				dragStateRef.current = {
					kind: 'crop',
					handle: 'se',
					startAx: ax,
					startAy: ay,
					origRect: { ...currentCrop },
					newDraw: true
				}
				draftRef.current.draftCrop = null
			}
			updateCursorStyle()
			drawOverlay()
			return
		}

		if (activeTool === 'shape') {
			if (e.altKey) {
				const hex = compositorRef.current?.samplePixelHex(sx, sy)
				if (hex) {
					setShapeOptions({ fill: hex })
					setEyedropperHex(hex)
					showToast(`Sampled ${hex}`, 'info')
				}
				return
			}
			dragStateRef.current = { kind: 'shape', startAx: ax, startAy: ay }
			draftRef.current.draftShape = { x0: ax, y0: ay, x1: ax, y1: ay }
			drawOverlay()
			return
		}

		// Hit-test split wipe divider
		if (wipeEnabled) {
			const wx = camRef.current.panX + wipeX * activeDoc.width * camRef.current.zoom
			if (Math.abs(sx - wx) < 16) {
				dragStateRef.current = { kind: 'wipe' }
				updateCursorStyle()
				return
			}
		}

		// Hit-test 3D light gizmos (skip while actively using brush/eraser/paint/doodle)
		const isPaintingTool =
			activeTool === 'mask-brush' ||
			activeTool === 'mask-eraser' ||
			activeTool === 'paint' ||
			activeTool === 'doodle'
		if (!isPaintingTool && isLightsVisible(useStudioStore.getState(), activeDoc)) {
			for (const l of activeDoc.relight.lights) {
				if (!l.enabled) continue
				const gx = camRef.current.panX + l.x * activeDoc.width * camRef.current.zoom
				const gy = camRef.current.panY + l.y * activeDoc.height * camRef.current.zoom
				if (Math.hypot(sx - gx, sy - gy) <= 24) {
					setSelectedLightId(l.id)
					dragStateRef.current = {
						kind: 'light',
						lightId: l.id,
						zMode: e.shiftKey,
						startSy: sy,
						origZ: l.z
					}
					updateCursorStyle()
					return
				}
			}
		}

		// Mask brush / eraser / doodle (live canvas override, zero toDataURL per frame!)
		const selLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
		if ((activeTool === 'mask-brush' || activeTool === 'mask-eraser') && selLayer) {
			if (selLayer.locked) {
				showToast(`"${selLayer.name}" is locked`, 'info')
				return
			}
			if (selLayer.alphaLock && selLayer.maskMode === 'opacity') {
				showToast(`"${selLayer.name}" has Alpha Lock enabled`, 'info')
				return
			}
			const isEraser = activeTool === 'mask-eraser'
			const eng = maskEngineRef.current!
			eng.resize(selLayer.width, selLayer.height, false)
			if (selLayer.maskDataUrl) {
				await eng.loadMaskDataUrl(selLayer.maskDataUrl)
			}

			let nextMaskMode = selLayer.maskMode ?? 'ai-edit'
			if (
				isEraser &&
				(!selLayer.maskDataUrl ||
					!selLayer.maskMode ||
					(selLayer.maskMode === 'ai-edit' && eng.isMaskBlank()))
			) {
				eng.fillWhite()
				nextMaskMode = 'opacity'
			} else if (!selLayer.maskDataUrl) {
				if (nextMaskMode === 'opacity') eng.fillWhite()
				else eng.fillBlack()
			}

			if (selLayer.maskMode !== nextMaskMode) {
				updateLayer(selLayer.id, { maskMode: nextMaskMode })
			}

			const { lx, ly } = artToLayerPx(selLayer, ax, ay)
			eng.beginStroke(lx, ly, {
				size: brushSize,
				hardness: brushHardness,
				opacity: brushOpacity,
				color: '#ffffff',
				erase: isEraser,
				eraseToBlack: true
			})

			if (!pointerDownActiveRef.current) {
				eng.endStroke()
				draftRef.current.liveMaskOverride = null
				updateLayer(
					selLayer.id,
					{ maskDataUrl: eng.exportDataUrl() },
					true,
					isEraser ? 'Erase Mask' : 'Paint Mask'
				)
				pushSceneToCompositor()
				drawOverlay()
				return
			}

			draftRef.current.liveMaskOverride = { layerId: selLayer.id, canvas: eng.canvas }
			dragStateRef.current = {
				kind: 'paint',
				mode: isEraser ? 'erase' : 'mask',
				layerId: selLayer.id
			}
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (activeTool === 'doodle') {
			const deng = doodleEngineRef.current!
			deng.resize(activeDoc.width, activeDoc.height, true)
			deng.beginStroke(ax, ay, {
				size: Math.max(6, brushSize * 0.35),
				hardness: 0.9,
				opacity: 0.95,
				color: doodleColor
			})
			setHasDoodleOverlay(true)
			dragStateRef.current = { kind: 'paint', mode: 'doodle', layerId: selLayer?.id ?? '' }
			drawOverlay()
			return
		}

		if (activeTool === 'paint') {
			if (e.altKey) {
				const hex = compositorRef.current?.samplePixelHex(sx, sy)
				if (hex) {
					setBrush({ color: hex })
					setEyedropperHex(hex)
					showToast(`Sampled ${hex}`, 'info')
				}
				return
			}
			let targetLayer: Layer | null = selLayer ?? null
			if (targetLayer?.locked) {
				showToast(`"${targetLayer.name}" is locked`, 'info')
				return
			}
			if (targetLayer && targetLayer.kind !== 'raster') {
				const origName = targetLayer.name
				targetLayer = await rasterizeLayer(targetLayer.id, false)
				if (targetLayer) {
					showToast(`Rasterized "${origName}" · Ctrl+Z to undo`, 'info')
				}
			} else if (!targetLayer) {
				const newId = addBlankPaintLayer()
				targetLayer =
					getActiveDocument(useStudioStore.getState()).layers.find((l) => l.id === newId) ?? null
			}
			if (!targetLayer) return

			const peng = paintEngineRef.current!
			peng.resize(targetLayer.width, targetLayer.height, false)
			if (targetLayer.srcDataUrl) {
				await peng.loadDataUrl(targetLayer.srcDataUrl)
			} else {
				peng.clearTransparent()
			}

			const { lx, ly } = artToLayerPx(targetLayer, ax, ay)
			const pScale = resolvePressureScale(e.pressure, e.pointerType)
			peng.beginStroke(lx, ly, {
				size: brushSize * pScale,
				hardness: brushHardness,
				opacity: brushOpacity,
				color: brushColor,
				preset: brushPreset,
				symmetry: symmetryMode,
				alphaLock: targetLayer.alphaLock
			})

			if (!pointerDownActiveRef.current) {
				peng.endStroke()
				draftRef.current.liveRasterOverride = null
				updateLayer(targetLayer.id, { srcDataUrl: peng.exportDataUrl() }, true, 'Paint Stroke')
				pushSceneToCompositor()
				drawOverlay()
				return
			}

			draftRef.current.liveRasterOverride = { layerId: targetLayer.id, canvas: peng.canvas }
			dragStateRef.current = {
				kind: 'paint',
				mode: 'color',
				layerId: targetLayer.id
			}
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		// Select tool: first check 8 handles + rotate knob when a single layer is selected
		if (activeTool === 'select') {
			setIsDraggingOverlay(true)
			// Hit-test existing user guides
			const guides = activeDoc.guides ?? []
			for (const g of guides) {
				const screenPos =
					g.axis === 'x'
						? camRef.current.panX + g.pos * camRef.current.zoom
						: camRef.current.panY + g.pos * camRef.current.zoom
				const dist = g.axis === 'x' ? Math.abs(sx - screenPos) : Math.abs(sy - screenPos)
				if (dist <= 5) {
					dragStateRef.current = { kind: 'guide', guideId: g.id, axis: g.axis, pos: g.pos }
					draftRef.current.draftGuide = { guideId: g.id, axis: g.axis, pos: g.pos }
					draftRef.current.hudText = `${g.axis.toUpperCase()}: ${Math.round(g.pos)} px`
					updateCursorStyle()
					drawOverlay()
					return
				}
			}
			const selIds = normalizeSelectedIds(
				activeDoc.layers.map((l) => l.id),
				rawSelectedIds,
				activeDoc.selectedLayerId
			)
			if (selIds.length === 1 && selLayer && !selLayer.locked) {
				const handles = getLayerHandles(selLayer, camRef.current.zoom)
				for (const hp of handles) {
					const hx = camRef.current.panX + hp.ax * camRef.current.zoom
					const hy = camRef.current.panY + hp.ay * camRef.current.zoom
					if (Math.hypot(sx - hx, sy - hy) <= 9) {
						if (hp.kind === 'rot') {
							const { cx, cy } = getLayerGeometry(selLayer)
							dragStateRef.current = {
								kind: 'rotate',
								layerId: selLayer.id,
								cx,
								cy,
								startAngle: Math.atan2(ay - cy, ax - cx),
								origRot: selLayer.rotation
							}
						} else {
							dragStateRef.current = {
								kind: 'resize',
								layerId: selLayer.id,
								handle: hp.kind,
								startAx: ax,
								startAy: ay,
								origLayer: structuredClone(selLayer)
							}
						}
						updateCursorStyle()
						return
					}
				}
			}

			// Alpha-aware hit test across all visible layers top-to-bottom
			const hit = compositorRef.current?.hitTestLayerAt(activeDoc, ax, ay) ?? null
			if (hit) {
				if (e.shiftKey || e.ctrlKey || e.metaKey) {
					toggleLayerSelection(hit.id)
					drawOverlay()
					return
				}
				const alreadyInMulti = selIds.length > 1 && selIds.includes(hit.id)
				if (!alreadyInMulti) {
					selectLayer(hit.id)
				}
				const dragIds = alreadyInMulti ? selIds : [hit.id]
				const items = dragIds
					.map((id) => activeDoc.layers.find((l) => l.id === id))
					.filter((l): l is Layer => Boolean(l && !l.locked))
					.map((l) => ({ id: l.id, origX: l.x, origY: l.y }))

				if (items.length === 0) {
					showToast(`"${hit.name}" is locked`, 'info')
					return
				}
				dragStateRef.current = {
					kind: 'layer',
					primaryId: hit.id,
					startX: ax,
					startY: ay,
					moved: false,
					collapseOnClickId: alreadyInMulti ? hit.id : null,
					items
				}
				updateCursorStyle()
				return
			}

			// Empty canvas drag starts marquee selection
			dragStateRef.current = {
				kind: 'marquee',
				startAx: ax,
				startAy: ay,
				additive: e.shiftKey || e.ctrlKey || e.metaKey,
				baseIds: selIds
			}
			draftRef.current.marquee = { x0: ax, y0: ay, x1: ax, y1: ay }
			drawOverlay()
		}
	}

	const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
		const { sx, sy, ax, ay } = screenToArt(e.clientX, e.clientY)
		pointerArtRef.current = { x: ax, y: ay, sx, sy }
		shiftHeldRef.current = e.shiftKey
		altHeldRef.current = e.altKey

		const now = performance.now()
		if (now - lastCursorEmitRef.current > 60) {
			lastCursorEmitRef.current = now
			setCursorPos(Math.round(ax), Math.round(ay))
		}

		const drag = dragStateRef.current
		const d = draftRef.current

		// Hover progressive discovery when not dragging
		if (!drag) {
			if (activeTool === 'eyedropper') {
				d.loupeHex = compositorRef.current?.samplePixelHex(sx, sy) ?? null
			} else {
				d.loupeHex = null
			}

			if (viewChannel !== 'composite' && now - lastInspectMsRef.current > 60) {
				lastInspectMsRef.current = now
				if (ax >= 0 && ay >= 0 && ax <= activeDoc.width && ay <= activeDoc.height) {
					setInspectSample(
						compositorRef.current?.inspectPixelAt(
							activeDoc,
							viewChannel,
							ax,
							ay,
							inspectSoloSelected
						) ?? null
					)
				} else {
					setInspectSample(null)
				}
			}

			if (activeDoc.depthFx.parallaxEnabled) {
				const rect = containerRef.current!.getBoundingClientRect()
				d.parallaxX = (sx / Math.max(1, rect.width) - 0.5) * 2
				d.parallaxY = (sy / Math.max(1, rect.height) - 0.5) * 2
				pushSceneToCompositor()
			}

			d.hoverWipe =
				wipeEnabled &&
				Math.abs(sx - (camRef.current.panX + wipeX * activeDoc.width * camRef.current.zoom)) < 14

			d.hoverLightId = null
			const isPaintingHover =
				activeTool === 'crop' ||
				activeTool === 'mask-brush' ||
				activeTool === 'mask-eraser' ||
				activeTool === 'paint' ||
				activeTool === 'doodle'
			if (!isPaintingHover && isLightsVisible(useStudioStore.getState(), activeDoc)) {
				for (const l of activeDoc.relight.lights) {
					if (!l.enabled) continue
					const gx = camRef.current.panX + l.x * activeDoc.width * camRef.current.zoom
					const gy = camRef.current.panY + l.y * activeDoc.height * camRef.current.zoom
					if (Math.hypot(sx - gx, sy - gy) <= 24) {
						d.hoverLightId = l.id
						break
					}
				}
			}

			d.hoverGuideAxis = null
			if (activeTool === 'select') {
				for (const g of activeDoc.guides ?? []) {
					const sp =
						g.axis === 'x'
							? camRef.current.panX + g.pos * camRef.current.zoom
							: camRef.current.panY + g.pos * camRef.current.zoom
					const dist = g.axis === 'x' ? Math.abs(sx - sp) : Math.abs(sy - sp)
					if (dist <= 5) {
						d.hoverGuideAxis = g.axis
						break
					}
				}
			}

			d.hoverCropHandle =
				activeTool === 'crop' && cropRect
					? hitTestCropHandle(cropRect, sx, sy, camRef.current)
					: null

			d.hoverHandle = null
			d.hoverLayer = null
			if (activeTool === 'select') {
				const sel = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
				if (sel && !sel.locked) {
					for (const hp of getLayerHandles(sel, camRef.current.zoom)) {
						const hx = camRef.current.panX + hp.ax * camRef.current.zoom
						const hy = camRef.current.panY + hp.ay * camRef.current.zoom
						if (Math.hypot(sx - hx, sy - hy) <= 9) {
							d.hoverHandle = hp.kind
							break
						}
					}
				}
				if (!d.hoverHandle) {
					d.hoverLayer = compositorRef.current?.hitTestLayerAt(activeDoc, ax, ay) ?? null
				}
			}

			updateCursorStyle()
			drawOverlay()
			return
		}

		// Active drags (imperative, zero Zustand writes per frame!)
		if (drag.kind === 'pan') {
			camRef.current.panX = drag.origPanX + (sx - drag.startX)
			camRef.current.panY = drag.origPanY + (sy - drag.startY)
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (drag.kind === 'wipe') {
			const nextWipe = Math.min(0.98, Math.max(0.02, ax / activeDoc.width))
			d.wipeX = nextWipe
			d.hudText = `Wipe ${Math.round(nextWipe * 100)}%`
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (drag.kind === 'guide') {
			const rawPos = drag.axis === 'x' ? Math.round(ax) : Math.round(ay)
			drag.pos = rawPos
			d.draftGuide = { guideId: drag.guideId, axis: drag.axis, pos: rawPos }
			const onRuler = drag.axis === 'x' ? sx < RULER_PX : sy < RULER_PX
			d.hudText = onRuler ? 'Release to remove guide' : `${drag.axis.toUpperCase()}: ${rawPos} px`
			drawOverlay()
			return
		}

		if (drag.kind === 'light') {
			if (drag.zMode || e.shiftKey) {
				const nextZ = Math.min(1.6, Math.max(0, drag.origZ + (drag.startSy - sy) * 0.005))
				d.lightPatch[drag.lightId] = { z: Number(nextZ.toFixed(2)) }
				d.hudText = `Z: ${nextZ.toFixed(2)}`
			} else {
				const nx = Math.min(1.25, Math.max(-0.25, ax / activeDoc.width))
				const ny = Math.min(1.25, Math.max(-0.25, ay / activeDoc.height))
				d.lightPatch[drag.lightId] = { x: Number(nx.toFixed(3)), y: Number(ny.toFixed(3)) }
				d.hudText = `X:${nx.toFixed(2)} Y:${ny.toFixed(2)}`
			}
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (drag.kind === 'layer') {
			const primaryItem = drag.items[0]
			const layer = primaryItem ? activeDoc.layers.find((l) => l.id === primaryItem.id) : undefined
			if (!primaryItem || !layer) return
			const rawDx = Math.round(ax - drag.startX)
			const rawDy = Math.round(ay - drag.startY)
			if (Math.hypot(rawDx, rawDy) >= 2) drag.moved = true

			let nextX = primaryItem.origX + rawDx
			let nextY = primaryItem.origY + rawDy
			const lw = layer.width * Math.abs(layer.scaleX)
			const lh = layer.height * Math.abs(layer.scaleY)
			const thresh = 6 / Math.max(0.2, camRef.current.zoom)
			d.snapX = null
			d.snapY = null

			if (!e.altKey) {
				if (Math.abs(nextX) < thresh) {
					nextX = 0
					d.snapX = 0
				} else if (Math.abs(nextX + lw * 0.5 - activeDoc.width * 0.5) < thresh) {
					nextX = Math.round(activeDoc.width * 0.5 - lw * 0.5)
					d.snapX = activeDoc.width * 0.5
				} else if (Math.abs(nextX + lw - activeDoc.width) < thresh) {
					nextX = Math.round(activeDoc.width - lw)
					d.snapX = activeDoc.width
				}

				if (Math.abs(nextY) < thresh) {
					nextY = 0
					d.snapY = 0
				} else if (Math.abs(nextY + lh * 0.5 - activeDoc.height * 0.5) < thresh) {
					nextY = Math.round(activeDoc.height * 0.5 - lh * 0.5)
					d.snapY = activeDoc.height * 0.5
				} else if (Math.abs(nextY + lh - activeDoc.height) < thresh) {
					nextY = Math.round(activeDoc.height - lh)
					d.snapY = activeDoc.height
				}

				for (const g of activeDoc.guides ?? []) {
					if (g.axis === 'x' && d.snapX === null) {
						if (Math.abs(nextX - g.pos) < thresh) {
							nextX = Math.round(g.pos)
							d.snapX = g.pos
						} else if (Math.abs(nextX + lw * 0.5 - g.pos) < thresh) {
							nextX = Math.round(g.pos - lw * 0.5)
							d.snapX = g.pos
						} else if (Math.abs(nextX + lw - g.pos) < thresh) {
							nextX = Math.round(g.pos - lw)
							d.snapX = g.pos
						}
					} else if (g.axis === 'y' && d.snapY === null) {
						if (Math.abs(nextY - g.pos) < thresh) {
							nextY = Math.round(g.pos)
							d.snapY = g.pos
						} else if (Math.abs(nextY + lh * 0.5 - g.pos) < thresh) {
							nextY = Math.round(g.pos - lh * 0.5)
							d.snapY = g.pos
						} else if (Math.abs(nextY + lh - g.pos) < thresh) {
							nextY = Math.round(g.pos - lh)
							d.snapY = g.pos
						}
					}
				}
			}

			const snapDx = nextX - primaryItem.origX
			const snapDy = nextY - primaryItem.origY
			for (const item of drag.items) {
				d.layerPatch[item.id] = { x: item.origX + snapDx, y: item.origY + snapDy }
			}
			d.hudText =
				drag.items.length > 1
					? `ΔX:${snapDx} ΔY:${snapDy} (${drag.items.length})`
					: `X:${nextX} Y:${nextY}`
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (drag.kind === 'marquee') {
			d.marquee = { x0: drag.startAx, y0: drag.startAy, x1: ax, y1: ay }
			drawOverlay()
			return
		}

		if (drag.kind === 'pixel-marquee') {
			if (drag.points) {
				const last = drag.points[drag.points.length - 1]
				const minStep = 2 / Math.max(0.25, camRef.current.zoom)
				if (!last || Math.hypot(ax - last.x, ay - last.y) >= minStep) {
					drag.points.push({ x: ax, y: ay })
				}
				let minX = Infinity
				let minY = Infinity
				let maxX = -Infinity
				let maxY = -Infinity
				for (const pt of drag.points) {
					if (pt.x < minX) minX = pt.x
					if (pt.y < minY) minY = pt.y
					if (pt.x > maxX) maxX = pt.x
					if (pt.y > maxY) maxY = pt.y
				}
				d.draftSelection = {
					shape: 'lasso',
					x: Math.round(minX),
					y: Math.round(minY),
					width: Math.max(1, Math.round(maxX - minX)),
					height: Math.max(1, Math.round(maxY - minY)),
					points: drag.points
				}
				d.hudText = `Lasso · ${drag.points.length} pts`
			} else {
				const rect = normalizeSelectionRect(
					drag.startAx,
					drag.startAy,
					ax,
					ay,
					e.shiftKey,
					e.altKey
				)
				d.draftSelection = { shape: marqueeShape, ...rect }
				d.hudText = `${rect.width} × ${rect.height} px`
			}
			drawOverlay()
			return
		}

		if (drag.kind === 'crop') {
			const dx = ax - drag.startAx
			const dy = ay - drag.startAy
			const presetRatio = parseCropAspect(cropAspect)
			if (drag.newDraw) {
				if (Math.hypot(dx, dy) < 8) {
					d.draftCrop = null
					d.hudText = null
				} else {
					const lockedRatio = presetRatio ?? (e.shiftKey ? 1 : null)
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
					const x = dx < 0 ? drag.startAx - spanW : drag.startAx
					const y = dy < 0 ? drag.startAy - spanH : drag.startAy
					const next = {
						x: Math.round(x),
						y: Math.round(y),
						width: Math.round(spanW),
						height: Math.round(spanH)
					}
					d.draftCrop = next
					d.hudText = `${next.width} × ${next.height} px`
				}
			} else {
				const lockedRatio =
					presetRatio ??
					(e.shiftKey && drag.origRect.height > 0 ? drag.origRect.width / drag.origRect.height : null)
				const next = updateCropRectByHandle(drag.origRect, drag.handle, dx, dy, lockedRatio)
				d.draftCrop = next
				d.hudText =
					drag.handle === 'move'
						? `X:${next.x} Y:${next.y} · ${next.width} × ${next.height} px`
						: `${next.width} × ${next.height} px`
			}
			drawOverlay()
			return
		}

		if (drag.kind === 'resize') {
			const ol = drag.origLayer
			const rad = (ol.rotation * Math.PI) / 180
			const cos = Math.cos(-rad)
			const sin = Math.sin(-rad)
			const dx = ax - drag.startAx
			const dy = ay - drag.startAy
			const ldx = dx * cos - dy * sin
			const ldy = dx * sin + dy * cos

			const origW = ol.width * Math.abs(ol.scaleX)
			const origH = ol.height * Math.abs(ol.scaleY)
			let newW = origW
			let newH = origH
			let shiftX = 0
			let shiftY = 0
			const mult = e.altKey ? 2 : 1

			if (drag.handle.includes('e')) newW = Math.max(16, origW + ldx * mult)
			if (drag.handle.includes('w')) {
				newW = Math.max(16, origW - ldx * mult)
				if (!e.altKey) shiftX = origW - newW
			}
			if (drag.handle.includes('s')) newH = Math.max(16, origH + ldy * mult)
			if (drag.handle.includes('n')) {
				newH = Math.max(16, origH - ldy * mult)
				if (!e.altKey) shiftY = origH - newH
			}

			if (e.shiftKey && origW > 0 && origH > 0) {
				const ratio = Math.max(newW / origW, newH / origH)
				newW = Math.max(16, origW * ratio)
				newH = Math.max(16, origH * ratio)
				if (drag.handle.includes('w') && !e.altKey) shiftX = origW - newW
				if (drag.handle.includes('n') && !e.altKey) shiftY = origH - newH
			}

			const sgnX = ol.scaleX < 0 ? -1 : 1
			const sgnY = ol.scaleY < 0 ? -1 : 1
			const nextX = e.altKey ? ol.x + (origW - newW) * 0.5 : ol.x + shiftX
			const nextY = e.altKey ? ol.y + (origH - newH) * 0.5 : ol.y + shiftY

			d.layerPatch[drag.layerId] = {
				x: Math.round(nextX),
				y: Math.round(nextY),
				scaleX: sgnX * (newW / ol.width),
				scaleY: sgnY * (newH / ol.height)
			}
			d.hudText = `${Math.round(newW)} × ${Math.round(newH)} px`
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (drag.kind === 'rotate') {
			const curAngle = Math.atan2(ay - drag.cy, ax - drag.cx)
			let deg = drag.origRot + ((curAngle - drag.startAngle) * 180) / Math.PI
			if (e.shiftKey) deg = Math.round(deg / 15) * 15
			deg = Math.round(deg)
			d.layerPatch[drag.layerId] = { rotation: deg }
			d.hudText = `${deg}°`
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (drag.kind === 'shape') {
			let x1 = ax
			let y1 = ay
			if (e.shiftKey) {
				const side = Math.max(Math.abs(ax - drag.startAx), Math.abs(ay - drag.startAy))
				x1 = drag.startAx + Math.sign(ax - drag.startAx || 1) * side
				y1 = drag.startAy + Math.sign(ay - drag.startAy || 1) * side
			}
			d.draftShape = { x0: drag.startAx, y0: drag.startAy, x1, y1 }
			d.hudText = `${Math.round(Math.abs(x1 - drag.startAx))} × ${Math.round(Math.abs(y1 - drag.startAy))} px`
			drawOverlay()
			return
		}

		if (drag.kind === 'paint') {
			if (drag.mode === 'doodle') {
				doodleEngineRef.current?.moveStroke(ax, ay, {
					size: Math.max(6, brushSize * 0.35),
					hardness: 0.9,
					opacity: 0.95,
					color: doodleColor
				})
				drawOverlay()
			} else if (drag.mode === 'color') {
				const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
				if (!layer || !paintEngineRef.current) return
				const { lx, ly } = artToLayerPx(layer, ax, ay)
				const pScale = resolvePressureScale(e.pressure, e.pointerType)
				paintEngineRef.current.moveStroke(lx, ly, {
					size: brushSize * pScale,
					hardness: brushHardness,
					opacity: brushOpacity,
					color: brushColor,
					preset: brushPreset,
					symmetry: symmetryMode,
					alphaLock: layer.alphaLock
				})
				pushSceneToCompositor()
				drawOverlay()
			} else {
				const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
				if (!layer || !maskEngineRef.current) return
				const { lx, ly } = artToLayerPx(layer, ax, ay)
				maskEngineRef.current.moveStroke(lx, ly, {
					size: brushSize,
					hardness: brushHardness,
					opacity: brushOpacity,
					color: '#ffffff',
					erase: drag.mode === 'erase',
					eraseToBlack: true
				})
				pushSceneToCompositor()
				drawOverlay()
			}
		}
	}

	const handlePointerUp = () => {
		pointerDownActiveRef.current = false
		setIsDraggingOverlay(false)
		const drag = dragStateRef.current
		dragStateRef.current = null
		const d = draftRef.current
		const shapeBox = d.draftShape
		d.snapX = null
		d.snapY = null
		d.hudText = null
		d.draftGuide = null
		d.draftShape = null

		if (!drag) return

		if (drag.kind === 'guide') {
			const ptr = pointerArtRef.current
			const onRuler = ptr ? (drag.axis === 'x' ? ptr.sx < RULER_PX : ptr.sy < RULER_PX) : false
			if (onRuler) {
				if (drag.guideId) removeGuide(drag.guideId)
			} else if (drag.guideId) {
				updateGuide(drag.guideId, drag.pos)
			} else {
				addGuide(drag.axis, drag.pos)
			}
		} else if (drag.kind === 'wipe' && d.wipeX !== null) {
			setWipeX(d.wipeX)
			d.wipeX = null
		} else if (drag.kind === 'layer') {
			const patches: Record<string, Partial<Layer>> = {}
			for (const item of drag.items) {
				if (d.layerPatch[item.id]) {
					patches[item.id] = d.layerPatch[item.id]
					delete d.layerPatch[item.id]
				}
			}
			if (!drag.moved && drag.collapseOnClickId) {
				selectLayer(drag.collapseOnClickId)
			} else if (Object.keys(patches).length > 0) {
				updateLayersBatch(
					patches,
					true,
					drag.items.length > 1 ? `Move ${drag.items.length} Layers` : 'Move Layer'
				)
			}
		} else if (drag.kind === 'marquee') {
			const m = d.marquee
			d.marquee = null
			if (m && Math.hypot(m.x1 - m.x0, m.y1 - m.y0) > 4) {
				const minX = Math.min(m.x0, m.x1)
				const maxX = Math.max(m.x0, m.x1)
				const minY = Math.min(m.y0, m.y1)
				const maxY = Math.max(m.y0, m.y1)
				const hits = activeDoc.layers
					.filter((l) => {
						if (!l.visible || l.locked) return false
						const lw = l.width * Math.abs(l.scaleX)
						const lh = l.height * Math.abs(l.scaleY)
						return l.x <= maxX && l.x + lw >= minX && l.y <= maxY && l.y + lh >= minY
					})
					.map((l) => l.id)
				const nextIds = drag.additive ? Array.from(new Set([...drag.baseIds, ...hits])) : hits
				if (nextIds.length > 0 || !drag.additive) {
					setSelectedLayerIds(nextIds)
				}
			}
		} else if (drag.kind === 'pixel-marquee') {
			const draftSel = d.draftSelection
			d.draftSelection = null
			const normalized = drag.points ? normalizeLassoSelection(drag.points) : draftSel
			const clamped = normalized
				? clampSelectionToCanvas(normalized, activeDoc.width, activeDoc.height)
				: null
			setActiveSelection(clamped)
		} else if (drag.kind === 'crop') {
			const nextCrop = d.draftCrop
			d.draftCrop = null
			if (nextCrop) {
				setCropRect({
					x: Math.round(nextCrop.x),
					y: Math.round(nextCrop.y),
					width: Math.max(64, Math.min(16384, Math.round(nextCrop.width))),
					height: Math.max(64, Math.min(16384, Math.round(nextCrop.height)))
				})
			}
		} else if (drag.kind === 'resize' && d.layerPatch[drag.layerId]) {
			const patch = d.layerPatch[drag.layerId]
			delete d.layerPatch[drag.layerId]
			updateLayer(drag.layerId, patch, true, 'Resize Layer')
		} else if (drag.kind === 'rotate' && d.layerPatch[drag.layerId]) {
			const patch = d.layerPatch[drag.layerId]
			delete d.layerPatch[drag.layerId]
			updateLayer(drag.layerId, patch, true, 'Rotate Layer')
		} else if (drag.kind === 'light' && d.lightPatch[drag.lightId]) {
			const patch = d.lightPatch[drag.lightId]
			delete d.lightPatch[drag.lightId]
			updateLight(drag.lightId, patch, true)
		} else if (drag.kind === 'shape') {
			const box = shapeBox ?? {
				x0: drag.startAx,
				y0: drag.startAy,
				x1: drag.startAx,
				y1: drag.startAy
			}
			let x = Math.min(box.x0, box.x1)
			let y = Math.min(box.y0, box.y1)
			let w = Math.abs(box.x1 - box.x0)
			let h = Math.abs(box.y1 - box.y0)
			if (w < 8 && h < 8) {
				w = 180
				h = 180
				x = drag.startAx - w * 0.5
				y = drag.startAy - h * 0.5
			}
			const shapePayload = {
				kind: shapeKind,
				width: Math.round(w),
				height: Math.round(h),
				fillColor: shapeFill,
				fillColor2: shapeFill2,
				useGradient: shapeUseGradient,
				strokeColor: shapeStroke,
				strokeWidth: shapeStrokeWidth,
				x: Math.round(x),
				y: Math.round(y)
			}
			const activeTarget = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
			if (shapeDrawMode === 'pixels' && activeTarget && !activeTarget.locked) {
				void stampVectorShapeOnLayer(activeTarget.id, shapePayload)
			} else {
				addVectorShapeLayer(shapePayload)
			}
		} else if (drag.kind === 'paint' && drag.mode === 'color' && paintEngineRef.current) {
			paintEngineRef.current.endStroke()
			d.liveRasterOverride = null
			const srcDataUrl = paintEngineRef.current.exportDataUrl()
			updateLayer(drag.layerId, { srcDataUrl }, true, 'Paint Stroke')
			pushSceneToCompositor()
		} else if (
			drag.kind === 'paint' &&
			(drag.mode === 'mask' || drag.mode === 'erase') &&
			maskEngineRef.current
		) {
			maskEngineRef.current.endStroke()
			d.liveMaskOverride = null
			const dataUrl = maskEngineRef.current.exportDataUrl()
			updateLayer(
				drag.layerId,
				{ maskDataUrl: dataUrl },
				true,
				drag.mode === 'erase' ? 'Erase Mask' : 'Paint Mask'
			)
		}

		updateCursorStyle()
		drawOverlay()
	}

	const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
		const { ax, ay } = screenToArt(e.clientX, e.clientY)
		if (activeTool === 'crop' && cropRect) {
			if (
				ax >= cropRect.x &&
				ax <= cropRect.x + cropRect.width &&
				ay >= cropRect.y &&
				ay <= cropRect.y + cropRect.height
			) {
				applyActiveCrop()
			}
			return
		}
		if (isLightsVisible(useStudioStore.getState(), activeDoc)) {
			addLightAt(ax / activeDoc.width, ay / activeDoc.height)
			showToast('Added 3D Light', 'info')
			return
		}
		if (activeTool === 'select') {
			const hit = compositorRef.current?.hitTestLayerAt(activeDoc, ax, ay)
			if (hit && hit.kind === 'text') {
				selectLayer(hit.id)
				openInlineTextForLayer(hit)
			}
		}
	}

	const wheelHandlerRef = useRef<(e: WheelEvent) => void>(() => {})
	wheelHandlerRef.current = (e: WheelEvent) => {
		e.preventDefault()
		const { sx, sy, ax, ay } = screenToArt(e.clientX, e.clientY)
		if (e.altKey && draftRef.current.hoverLightId) {
			const light = activeDoc.relight.lights.find((l) => l.id === draftRef.current.hoverLightId)
			if (light) {
				const nextZ = Math.min(1.6, Math.max(0, light.z + (e.deltaY < 0 ? 0.06 : -0.06)))
				updateLight(light.id, { z: Number(nextZ.toFixed(2)) }, true)
				return
			}
		}
		const factor = computeWheelZoomFactor(e.deltaY, e.ctrlKey || e.metaKey)
		const nextZoom = clampViewportZoom(camRef.current.zoom * factor)
		camRef.current = { panX: sx - ax * nextZoom, panY: sy - ay * nextZoom, zoom: nextZoom }
		setZoom(nextZoom)
		pushSceneToCompositor()
		drawOverlay()
	}

	const applyStepZoom = (targetZoom: number, isAbsolute = false) => {
		const container = containerRef.current
		if (!container) return
		const cx = container.clientWidth * 0.5
		const cy = container.clientHeight * 0.5
		const ax = (cx - camRef.current.panX) / camRef.current.zoom
		const ay = (cy - camRef.current.panY) / camRef.current.zoom
		const nextZoom = clampViewportZoom(isAbsolute ? targetZoom : camRef.current.zoom * targetZoom)
		camRef.current = { panX: cx - ax * nextZoom, panY: cy - ay * nextZoom, zoom: nextZoom }
		setZoom(nextZoom)
		pushSceneToCompositor()
		drawOverlay()
	}

	const stepZoomRef = useRef(applyStepZoom)
	stepZoomRef.current = applyStepZoom

	useEffect(() => {
		const overlay = overlayRef.current
		if (!overlay) return
		const onWheel = (e: WheelEvent) => wheelHandlerRef.current(e)
		overlay.addEventListener('wheel', onWheel, { passive: false })
		activeViewportZoomStepRef = (targetZoom, isAbsolute) =>
			stepZoomRef.current(targetZoom, isAbsolute)
		return () => {
			overlay.removeEventListener('wheel', onWheel)
			activeViewportZoomStepRef = null
		}
	}, [])

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)
	const multiSelected = selectedIds.length > 1

	return (
		<div
			ref={containerRef}
			className="bg-well relative h-full w-full flex-1 overflow-hidden select-none"
		>
			<canvas ref={glCanvasRef} className="block h-full w-full" />
			<canvas
				ref={overlayRef}
				style={
					pickingFocus || (segPickAction && viewChannel === 'segmentation')
						? { cursor: 'crosshair' }
						: undefined
				}
				className="absolute inset-0 h-full w-full touch-none"
				onPointerDown={(e) => void handlePointerDown(e)}
				onPointerMove={handlePointerMove}
				onPointerUp={handlePointerUp}
				onPointerCancel={handlePointerUp}
				onPointerLeave={() => {
					if (viewChannel !== 'composite') setInspectSample(null)
				}}
				onDoubleClick={handleDoubleClick}
				onContextMenu={(e) => {
					e.preventDefault()
					const rect = containerRef.current!.getBoundingClientRect()
					setContextMenu({ x: e.clientX - rect.left, y: e.clientY - rect.top })
				}}
			/>

			{/* Inline Live Text Editor Overlay */}
			{inlineEdit && (
				<textarea
					autoFocus
					value={inlineEdit.text}
					onChange={(e) => {
						const val = e.target.value
						setInlineEdit({ ...inlineEdit, text: val })
						updateTextStyle(inlineEdit.layerId, { text: val })
					}}
					onBlur={() => {
						updateTextStyle(inlineEdit.layerId, { text: inlineEdit.text }, true)
						setInlineEdit(null)
					}}
					onKeyDown={(e) => {
						if (e.key === 'Escape') {
							updateTextStyle(inlineEdit.layerId, { text: inlineEdit.text }, true)
							setInlineEdit(null)
						}
					}}
					style={{
						left: inlineEdit.screenX,
						top: inlineEdit.screenY,
						width: inlineEdit.screenW,
						minHeight: inlineEdit.screenH,
						fontSize: `${inlineEdit.fontSizePx}px`,
						color: inlineEdit.color,
						fontFamily: inlineEdit.fontFamily
					}}
					className="border-accent bg-surface/80 absolute z-30 resize-none rounded border px-1 leading-tight outline-none"
				/>
			)}

			{/* Canvas Right-Click Context Menu */}
			{contextMenu && (
				<ViewportContextMenu
					contextMenu={contextMenu}
					containerWidth={containerRef.current?.clientWidth ?? 400}
					containerHeight={containerRef.current?.clientHeight ?? 400}
					activeDoc={activeDoc}
					selectedLayer={selectedLayer}
					selectedIds={selectedIds}
					multiSelected={multiSelected}
					compositorRef={compositorRef}
					onClose={() => setContextMenu(null)}
				/>
			)}

			{/* Empty canvas starter card */}
			{activeDoc.layers.length === 0 && !busyJob && (
				<div className="pointer-events-none absolute inset-0 flex items-center justify-center">
					<div className="floating-panel pointer-events-auto max-w-md p-4 text-center">
						<p className="text-ink-muted mb-3 text-xs">{t('emptyCanvasHint')}</p>
						<div className="flex flex-wrap justify-center gap-2">
							<button
								type="button"
								onClick={() => emptyImportInputRef.current?.click()}
								className="ds-btn ds-btn-secondary h-7 gap-1.5 px-2.5 text-xs"
							>
								<AtelierIconImg name="image-plus" className="h-3.5 w-3.5" />
								<span>{t('importImage')}</span>
							</button>
							<button
								type="button"
								onClick={() => {
									if (isDirectoryPickerSupported()) {
										void openFolderWithPicker()
									} else {
										emptyFolderInputRef.current?.click()
									}
								}}
								className="ds-btn ds-btn-secondary h-7 gap-1.5 px-2.5 text-xs"
							>
								<AtelierIconImg name="folder-plus" className="h-3.5 w-3.5" />
								<span>{t('openShootFolder')}</span>
							</button>
							<button
								type="button"
								onClick={() => setNewDocOpen(true)}
								className="ds-btn ds-btn-secondary h-7 gap-1.5 px-2.5 text-xs"
							>
								<AtelierIconImg name="create" className="h-3.5 w-3.5" />
								<span>{t('newProject')}</span>
							</button>
							<button
								type="button"
								onClick={() => setInspectorTab('ai')}
								className="ds-btn ds-btn-primary h-7 gap-1.5 px-3 text-xs"
							>
								<AtelierIconImg name="generate" className="h-3.5 w-3.5" />
								<span>{t('modeGenerate')}</span>
							</button>
						</div>
						<input
							ref={emptyFolderInputRef}
							type="file"
							multiple
							{...({ webkitdirectory: '' } as Record<string, string>)}
							className="hidden"
							onChange={(e) => {
								if (e.target.files?.length) void openFolderFromFileList(e.target.files)
								e.target.value = ''
							}}
						/>
						<input
							ref={emptyImportInputRef}
							type="file"
							accept="image/*,.imagelab"
							multiple
							className="hidden"
							onChange={(e) => {
								const files = e.target.files
								if (!files || files.length === 0) return
								void (async () => {
									for (const file of Array.from(files)) {
										if (file.name.toLowerCase().endsWith('.imagelab')) {
											try {
												const buf = new Uint8Array(await file.arrayBuffer())
												const loaded = await loadProjectContainerAsync(buf)
												loaded.sourceFileName = file.name
												addDocument(loaded)
											} catch (err) {
												showToast(err instanceof Error ? err.message : t('openFailed'), 'error')
											}
										} else if (file.type.startsWith('image/')) {
											const dataUrl = await fileToDataUrl(file)
											const dims = await measureImageDataUrl(dataUrl)
											addRasterLayer({
												name: file.name,
												srcDataUrl: dataUrl,
												width: dims.width,
												height: dims.height
											})
										}
									}
								})()
								e.target.value = ''
							}}
						/>
					</div>
				</div>
			)}

			{/* Floating Channel Inspection Banner */}
			{viewChannel !== 'composite' && (
				<InspectChannelBanner
					activeDoc={activeDoc}
					selectedLayer={selectedLayer}
					viewChannel={viewChannel}
					compositorRef={compositorRef}
					inspectSample={inspectSample}
					hasBusyJob={Boolean(busyJob)}
				/>
			)}

			{/* Canvas2D Fallback Notice */}
			{compositorBackend === 'canvas2d' && (
				<div className="floating-panel border-amber/50 text-amber absolute top-8 left-1/2 -translate-x-1/2 border px-3 py-1 text-[11px] font-medium">
					{t('canvas2dBanner')}
				</div>
			)}

			{/* Click-to-Focus Picker Hint */}
			{pickingFocus && (
				<div className="floating-panel border-accent text-accent-ink absolute top-8 left-1/2 flex -translate-x-1/2 items-center gap-2 border px-3 py-1 text-[11px] font-medium">
					<span>{t('pickFocusHint')}</span>
					<button
						type="button"
						onClick={() => setPickingFocus(false)}
						className="text-ink-muted hover:text-ink"
						aria-label={t('cancelJob')}
					>
						<X className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>
			)}

			{/* Busy AI Progress Pill */}
			{busyJob && (
				<div className="floating-panel absolute top-8 left-1/2 flex -translate-x-1/2 items-center gap-3 px-3 py-1.5 text-xs">
					<Loader2 className="text-amber h-3.5 w-3.5 animate-spin" aria-hidden="true" />
					<span className="font-medium">{busyJob.label}</span>
					<span className="font-mono-num text-ink-muted">{elapsedSec.toFixed(1)}s</span>
					<span className="font-mono-num text-amber">~{formatUsd(busyJob.estimatedCostUsd)}</span>
					<button
						type="button"
						onClick={abortActiveJob}
						className="text-danger hover:bg-hover flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px]"
					>
						<X className="h-3 w-3" aria-hidden="true" />
						<span>{t('cancelJob')}</span>
					</button>
				</div>
			)}

			{/* Contextual Floating Selection Pill (static beneath single selected layer) */}
			{activeTool === 'select' &&
				selectedIds.length === 1 &&
				selectedLayer &&
				selectedLayer.visible &&
				!isDraggingOverlay &&
				!inlineEdit &&
				!busyJob &&
				containerRef.current && (
					<SelectionFloatingPill
						activeDoc={activeDoc}
						selectedLayer={selectedLayer}
						cam={camRef.current}
						containerWidth={containerRef.current.clientWidth}
						containerHeight={containerRef.current.clientHeight}
					/>
				)}

			{scopesOpen && <ScopesPanel compositorRef={compositorRef} />}

			{/* Fusion 360-style Floating Operation Parameter Card */}
			{activeOpCard && !isDraggingOverlay && !busyJob && (
				<FloatingOpCard
					activeDoc={activeDoc}
					selectedLayer={selectedLayer}
					containerWidth={containerRef.current?.clientWidth ?? 800}
					containerHeight={containerRef.current?.clientHeight ?? 600}
				/>
			)}

			{/* Bottom-Center Camera Pill */}
			<div className="floating-panel absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 px-2 py-1 text-[11px]">
				<button
					type="button"
					aria-label="Zoom out"
					onClick={() => applyStepZoom(0.8)}
					className="hover:bg-hover rounded p-1"
				>
					<Minus className="h-3 w-3" aria-hidden="true" />
				</button>
				<span className="font-mono-num w-11 text-center">{Math.round(zoom * 100)}%</span>
				<button
					type="button"
					aria-label="Zoom in"
					onClick={() => applyStepZoom(1.25)}
					className="hover:bg-hover rounded p-1"
				>
					<Plus className="h-3 w-3" aria-hidden="true" />
				</button>
				<button
					type="button"
					onClick={() => applyStepZoom(1, true)}
					className="hover:bg-hover border-border-subtle ml-0.5 rounded border px-1.5 py-0.5 font-mono"
				>
					100%
				</button>
				<button
					type="button"
					onClick={requestFitView}
					className="hover:bg-hover border-border-subtle ml-0.5 flex items-center gap-1 rounded border px-1.5 py-0.5"
				>
					<Maximize2 className="h-3 w-3" aria-hidden="true" />
					<span>{t('fitView')}</span>
				</button>
				<button
					type="button"
					aria-pressed={activeDoc.depthFx.parallaxEnabled}
					onClick={() =>
						useStudioStore
							.getState()
							.updateDepthFx({ parallaxEnabled: !activeDoc.depthFx.parallaxEnabled })
					}
					className={`ml-0.5 rounded px-1.5 py-0.5 ${
						activeDoc.depthFx.parallaxEnabled
							? 'bg-accent-soft text-accent'
							: 'hover:bg-hover text-ink-muted'
					}`}
				>
					2.5D
				</button>
			</div>
		</div>
	)
}
