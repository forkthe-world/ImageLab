// Imperative WebGL2 Viewport & HiDPI Overlay
// ------------------------------------------
// Description: Full-bleed GPU canvas with zero-rerender drag drafts, alpha-aware hit testing,
// live 8-handle resize & rotate, snap guides, dynamic cursors, color loupe, 3D light Z-height,
// live mask brush, inline text editing, and canvas context menu.

import { Loader2, Maximize2, Minus, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
	compensateLayerBrushSize,
	computeAdaptiveBrushMax,
	computeAdaptiveSmartBrushMax,
	computeAltDragBrushPatch,
	resolvePressureScale
} from '../../lib/brushGeometry'
import { colorHexToMaskGray } from '../../lib/maskOps'
import { snapGradientEnd45 } from '../../lib/fillEngine'
import { getHistoryStateAt } from '../../lib/historyDelta'
import { useT } from '../../lib/i18n'
import { makeId } from '../../lib/id'
import { normalizeSelectedIds } from '../../lib/layerSelection'
import { formatUsd } from '../../lib/pricing'
import { buildRasterSelectionFromAlpha } from '../../lib/selectionMask'
import {
	clampSelectionToCanvas,
	normalizeLassoSelection,
	normalizeSelectionRect,
	renderSelectionAlphaCanvasAsync,
	snapPointToLocalEdge,
	snapSegmentAngle45
} from '../../lib/selectionOps'
import {
	runNeuralSmartObjectSelection,
	runSmartBrushSelection,
	runSmartWandSelection
} from '../../lib/smartSelect/engine'
import {
	cancelActiveNeuralRequests,
	decodeSmartObjectInWorker,
	NeuralCancelledError,
	subscribeNeuralProgress
} from '../../lib/smartSelect/neuralClient'
import { getToolCssCursor } from '../../lib/toolCursors'
import {
	emitCameraMatchSync,
	subscribeRemoteCameraMatch,
	subscribeRemoteLiveDraft
} from '../../lib/multiWindowController'
import { hexToRgb } from '../../lib/oklabPalette'
import {
	bresenhamLine,
	decodeDataUrlToRgba,
	filterLCornerPixelPerfect,
	type RgbaBuffer,
	stampPixelBrush
} from '../../lib/pixelPipeline'
import { applyCloneStampDab, applySpotHealDab, applyToneBrushDab } from '../../lib/retouchEngine'
import type {
	Layer,
	SelectionBooleanOp,
	SmartObjectPin,
	ToolId,
	VectorAnchorNode,
	VectorPathSpec,
	ViewChannel
} from '../../lib/types'
import {
	applyAnchorHandleDrag,
	applyCurvatureAutoHandles,
	bendCubicSegment,
	collectVisibleHandleNodeIds,
	convertShapeSpecToPath,
	createCornerNode,
	hitTestVectorPath,
	insertAnchorOnSubPath,
	reframeVectorPathBounds,
	reverseSubPath,
	toggleNodeAnchorKind
} from '../../lib/vectorPath'
import { buildVectorShapeSvgDataUrl } from '../../lib/vectorShapes'
import { ImageLabCompositor, type InspectPixelSample } from '../../lib/webgl/compositor'
import { StrokePaintEngine } from '../../lib/webgl/maskCanvas'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { drawViewportOverlay } from './viewport/drawViewportOverlay'
import { FloatingOpCard } from './viewport/FloatingOpCard'
import { InspectChannelBanner } from './viewport/InspectChannelBanner'
import { SmartBreadcrumbBar } from './viewport/SmartBreadcrumbBar'
import { SelectionFloatingPill } from './viewport/SelectionFloatingPill'
import { hasToolQuickParams, ToolQuickPopover } from './viewport/ToolQuickPopover'
import { ViewportContextMenu } from './viewport/ViewportContextMenu'
import {
	computeCropDrag,
	computeLayerMoveDrag,
	computeLayerResizeDrag,
	computeLayerRotateDrag
} from './viewport/viewportTransform'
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
	layerPxToArt,
	RULER_PX,
	type ViewportDraft,
	type ViewportDragState
} from './viewport/viewportGeometry'

function isSelectionToolId(tool: ToolId): boolean {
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

interface ViewportRegistryEntry {
	paneId: string
	docId: string
	compositor: ImageLabCompositor | null
	stepZoom: (targetZoom: number, isAbsolute?: boolean) => void
	getCamera: () => { panX: number; panY: number; zoom: number }
	setCamera: (patch: Partial<{ panX: number; panY: number; zoom: number }>) => void
	fitView: () => void
}

const viewportRegistry = new Map<string, ViewportRegistryEntry>()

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

export function Viewport({
	paneId = 'pane-main',
	docId,
	isActivePane = true,
	channelOverride = null,
	onFocusPane,
	onZoomChange
}: ViewportProps = {}) {
	const t = useT()
	const containerRef = useRef<HTMLDivElement>(null)
	const glCanvasRef = useRef<HTMLCanvasElement>(null)
	const overlayRef = useRef<HTMLCanvasElement>(null)
	const compositorRef = useRef<ImageLabCompositor | null>(null)
	const maskEngineRef = useRef<StrokePaintEngine | null>(null)
	const paintEngineRef = useRef<StrokePaintEngine | null>(null)
	const magneticSnapCacheRef = useRef<{
		key: string
		docId: string
		rgba: Uint8ClampedArray
		width: number
		height: number
		sx: number
		sy: number
	} | null>(null)

	const camRef = useRef({ panX: 120, panY: 48, zoom: 0.65 })
	const userAdjustedCamRef = useRef(false)
	const lastFitBoxRef = useRef({ w: 0, h: 0 })
	const [paneZoom, setPaneZoom] = useState(0.65)
	const [contextLost, setContextLost] = useState(false)
	const [layerDropHover, setLayerDropHover] = useState<string | null>(null)
	const pointerArtRef = useRef<{ x: number; y: number; sx: number; sy: number } | null>(null)
	const spaceHeldRef = useRef(false)
	const shiftHeldRef = useRef(false)
	const altHeldRef = useRef(false)
	const lastCursorEmitRef = useRef(0)
	const isActivePaneRef = useRef(isActivePane)
	isActivePaneRef.current = isActivePane
	const docIdPropRef = useRef(docId)
	docIdPropRef.current = docId
	const channelOverrideRef = useRef(channelOverride)
	channelOverrideRef.current = channelOverride
	const onFocusPaneRef = useRef(onFocusPane)
	onFocusPaneRef.current = onFocusPane
	const onZoomChangeRef = useRef(onZoomChange)
	onZoomChangeRef.current = onZoomChange

	const resolvePaneDoc = (st: ReturnType<typeof useStudioStore.getState>) =>
		(docIdPropRef.current ? st.documents.find((d) => d.id === docIdPropRef.current) : undefined) ??
		getActiveDocument(st)

	// Imperative draft state for zero-rerender 60-120 FPS interactions
	const draftRef = useRef<ViewportDraft>(createInitialViewportDraft())

	const dragStateRef = useRef<ViewportDragState>(null)

	const activeDoc = useStudioStore(
		(s) => (docId ? s.documents.find((d) => d.id === docId) : undefined) ?? getActiveDocument(s)
	)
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
	const compareSnapshotId = useStudioStore((s) => s.compareSnapshotId)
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
	const brushFlow = useStudioStore((s) => s.brushFlow)
	const brushSmoothing = useStudioStore((s) => s.brushSmoothing)
	const brushSpacing = useStudioStore((s) => s.brushSpacing)
	const brushColor = useStudioStore((s) => s.brushColor)
	const maskBrushColor = useStudioStore((s) => s.maskBrushColor)
	const layerEditTarget = useStudioStore((s) => s.layerEditTarget)
	const maskRubylithOverlay = useStudioStore((s) => s.maskRubylithOverlay)
	const setLayerEditTarget = useStudioStore((s) => s.setLayerEditTarget)
	const brushPreset = useStudioStore((s) => s.brushPreset)
	const brushTargetMode = useStudioStore((s) => s.brushTargetMode)
	const eraserMode = useStudioStore((s) => s.eraserMode)
	const penMode = useStudioStore((s) => s.penMode)
	const selectedNodeIds = useStudioStore((s) => s.selectedNodeIds)
	const symmetryMode = useStudioStore((s) => s.symmetryMode)
	const activeSelection = useStudioStore((s) => s.activeSelection)
	const marqueeShape = useStudioStore((s) => s.marqueeShape)
	const selectionBooleanOp = useStudioStore((s) => s.selectionBooleanOp)
	const selectionOverlayTint = useStudioStore((s) => s.selectionOverlayTint)
	const smartTolerance = useStudioStore((s) => s.smartTolerance)
	const smartContiguous = useStudioStore((s) => s.smartContiguous)
	const smartSampleAllLayers = useStudioStore((s) => s.smartSampleAllLayers)
	const smartBrushSize = useStudioStore((s) => s.smartBrushSize)
	const smartRangeKind = useStudioStore((s) => s.smartRangeKind)
	const smartObjectPins = useStudioStore((s) => s.smartObjectPins)
	const smartSelectBusy = useStudioStore((s) => s.smartSelectBusy)
	const lassoSmoothing = useStudioStore((s) => s.lassoSmoothing)
	const selectionFeather = useStudioStore((s) => s.selectionFeather)
	const cropRect = useStudioStore((s) => s.cropRect)
	const cropAspect = useStudioStore((s) => s.cropAspect)
	const shapeKind = useStudioStore((s) => s.shapeKind)
	const shapeDrawMode = useStudioStore((s) => s.shapeDrawMode)
	const shapeFill = useStudioStore((s) => s.shapeFill)
	const shapeFill2 = useStudioStore((s) => s.shapeFill2)
	const shapeUseGradient = useStudioStore((s) => s.shapeUseGradient)
	const shapePatternFill = useStudioStore((s) => s.shapePatternFill)
	const shapeStroke = useStudioStore((s) => s.shapeStroke)
	const shapeStrokeWidth = useStudioStore((s) => s.shapeStrokeWidth)
	const canvasWrapMode = useStudioStore((s) => s.canvasWrapMode)
	const generateStageMode = useStudioStore((s) => s.generateStageMode)
	const pixelPencilSize = useStudioStore((s) => s.pixelPencilSize)
	const pixelPerfectMode = useStudioStore((s) => s.pixelPerfectMode)
	const pixelMirrorX = useStudioStore((s) => s.pixelMirrorX)
	const pixelGridVisible = useStudioStore((s) => s.pixelGridVisible)
	const showClippingZebras = useStudioStore((s) => s.showClippingZebras)
	const pickingWhiteBalance = useStudioStore((s) => s.pickingWhiteBalance)
	const setPickingWhiteBalance = useStudioStore((s) => s.setPickingWhiteBalance)
	const applyNeutralWhiteBalanceSample = useStudioStore((s) => s.applyNeutralWhiteBalanceSample)
	const healMode = useStudioStore((s) => s.healMode)
	const cloneSourcePt = useStudioStore((s) => s.cloneSourcePt)
	const toneBrushMode = useStudioStore((s) => s.toneBrushMode)
	const toneBrushRange = useStudioStore((s) => s.toneBrushRange)
	const toneBrushStrength = useStudioStore((s) => s.toneBrushStrength)
	const spongeSaturate = useStudioStore((s) => s.spongeSaturate)
	const setRetouchOptions = useStudioStore((s) => s.setRetouchOptions)
	const fitRequestSeq = useStudioStore((s) => s.fitRequestSeq)
	const activeOpCard = useStudioStore((s) => s.activeOpCard)
	const busyJob = useStudioStore((s) => s.busyJob)
	const compositorBackend = useStudioStore((s) => s.compositorBackend)
	const settings = useStudioStore((s) => s.settings)

	const setZoom = useStudioStore((s) => s.setZoom)
	const setCompositorBackend = useStudioStore((s) => s.setCompositorBackend)
	const setCursorPos = useStudioStore((s) => s.setCursorPos)
	const setSelectedLightId = useStudioStore((s) => s.setSelectedLightId)
	const setWipeX = useStudioStore((s) => s.setWipeX)
	const setEyedropperHex = useStudioStore((s) => s.setEyedropperHex)
	const showToast = useStudioStore((s) => s.showToast)
	const selectLayer = useStudioStore((s) => s.selectLayer)
	const toggleLayerSelection = useStudioStore((s) => s.toggleLayerSelection)
	const setSelectedLayerIds = useStudioStore((s) => s.setSelectedLayerIds)
	const setSelectedNodeIds = useStudioStore((s) => s.setSelectedNodeIds)
	const updateLayer = useStudioStore((s) => s.updateLayer)
	const updateLayersBatch = useStudioStore((s) => s.updateLayersBatch)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const updateLight = useStudioStore((s) => s.updateLight)
	const addLightAt = useStudioStore((s) => s.addLightAt)
	const addTextLayerAt = useStudioStore((s) => s.addTextLayerAt)
	const addBlankPaintLayer = useStudioStore((s) => s.addBlankPaintLayer)
	const addVectorShapeLayer = useStudioStore((s) => s.addVectorShapeLayer)
	const updateVectorPathSpec = useStudioStore((s) => s.updateVectorPathSpec)
	const stampVectorShapeOnLayer = useStudioStore((s) => s.stampVectorShapeOnLayer)
	const rasterizeLayer = useStudioStore((s) => s.rasterizeLayer)
	const updateTextStyle = useStudioStore((s) => s.updateTextStyle)
	const addGuide = useStudioStore((s) => s.addGuide)
	const updateGuide = useStudioStore((s) => s.updateGuide)
	const removeGuide = useStudioStore((s) => s.removeGuide)
	const commitCanvasSelection = useStudioStore((s) => s.commitCanvasSelection)
	const setSmartObjectPins = useStudioStore((s) => s.setSmartObjectPins)
	const setSmartSelectOptions = useStudioStore((s) => s.setSmartSelectOptions)
	const setSmartSelectBusy = useStudioStore((s) => s.setSmartSelectBusy)
	const applySmartRangeSelection = useStudioStore((s) => s.applySmartRangeSelection)
	const setCropRect = useStudioStore((s) => s.setCropRect)
	const applyActiveCrop = useStudioStore((s) => s.applyActiveCrop)
	const setBrush = useStudioStore((s) => s.setBrush)
	const setShapeOptions = useStudioStore((s) => s.setShapeOptions)
	const abortActiveJob = useStudioStore((s) => s.abortActiveJob)

	const [elapsedSec, setElapsedSec] = useState(0)
	const [smartElapsedSec, setSmartElapsedSec] = useState(0)
	const smartBusyStartRef = useRef(0)
	const [inspectSample, setInspectSample] = useState<InspectPixelSample | null>(null)
	const lastInspectMsRef = useRef(0)
	const pointerDownActiveRef = useRef(false)
	const paintRafRef = useRef<number | null>(null)
	const suppressNextContextMenuRef = useRef(false)
	const lastStrokeAnchorRef = useRef<{
		layerId: string
		mode: 'mask' | 'erase-mask' | 'color' | 'erase-pixel'
		lx: number
		ly: number
	} | null>(null)
	const smartHoverRef = useRef<{
		encodedKey: string | null
		bufW: number
		bufH: number
		scaleX: number
		scaleY: number
		lastRunMs: number
		inFlight: boolean
	}>({
		encodedKey: null,
		bufW: 0,
		bufH: 0,
		scaleX: 1,
		scaleY: 1,
		lastRunMs: 0,
		inFlight: false
	})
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
	const [contextMenu, setContextMenu] = useState<{
		x: number
		y: number
		kind: 'tool' | 'layer'
	} | null>(null)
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

	const isSmartBusy = Boolean(smartSelectBusy)
	useEffect(() => {
		if (!isSmartBusy) {
			setSmartElapsedSec(0)
			smartBusyStartRef.current = 0
			updateCursorStyle()
			drawOverlay()
			return
		}
		smartBusyStartRef.current = Date.now()
		updateCursorStyle()
		let raf = 0
		let lastTick = 0
		const tick = (now: number) => {
			if (now - lastTick >= 60) {
				lastTick = now
				setSmartElapsedSec((Date.now() - smartBusyStartRef.current) / 1000)
				drawOverlay()
			}
			raf = requestAnimationFrame(tick)
		}
		raf = requestAnimationFrame(tick)
		return () => cancelAnimationFrame(raf)
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [isSmartBusy])

	const commitPaneZoom = (nextZoom: number) => {
		setPaneZoom(nextZoom)
		onZoomChangeRef.current?.(nextZoom)
		if (isActivePaneRef.current) setZoom(nextZoom)
	}

	const pushSceneToCompositor = () => {
		const st = useStudioStore.getState()
		const baseDoc = resolvePaneDoc(st)
		const effectiveDoc = buildEffectiveDoc(baseDoc, draftRef.current)
		const effectiveChannel = channelOverrideRef.current ?? st.viewChannel
		let prevOp: typeof baseDoc.layers | undefined
		if (st.wipeEnabled && st.wipeMode === 'history') {
			if (st.compareSnapshotId) {
				const matchedSnap = baseDoc.snapshots?.find((sn) => sn.id === st.compareSnapshotId)
				if (matchedSnap) {
					prevOp = matchedSnap.snapshot.layers
				} else if (baseDoc.history.length > 0) {
					prevOp = getHistoryStateAt(baseDoc, 0).layers
				}
			} else if (baseDoc.historyIndex > 0) {
				prevOp = getHistoryStateAt(baseDoc, baseDoc.historyIndex - 1).layers
			}
		}

		compositorRef.current?.updateScene(effectiveDoc, camRef.current, {
			channel: effectiveChannel,
			inspectSoloSelected: st.inspectSoloSelected,
			depthColormap: st.depthColormap,
			normalDiagOverlay: st.normalDiagOverlay,
			inspectOverlayOpacity: st.inspectOverlayOpacity,
			wipeEnabled: st.wipeEnabled,
			wipeX: draftRef.current.wipeX ?? st.wipeX,
			wipeMode: st.wipeMode,
			historyPrevLayers: prevOp,
			compareUnlit: draftRef.current.compareUnlit,
			maskRubylithOverlay: st.maskRubylithOverlay,
			liveMaskOverride: draftRef.current.liveMaskOverride,
			liveRasterOverride: draftRef.current.liveRasterOverride,
			workspaceBgHex: getWorkspaceBgHex(st.settings.colorScheme),
			wrapMode: st.canvasWrapMode,
			showZebras: st.showClippingZebras,
			pixelArtMode: Boolean(
				effectiveDoc.pixelArtMode ||
				(st.workspaceMode === 'generate' && st.generateStageMode === 'pixel')
			)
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
		if (st.pickingWhiteBalance) {
			overlay.style.cursor = 'crosshair'
			return
		}
		if (
			altHeldRef.current &&
			(st.activeTool === 'paint' ||
				st.activeTool === 'pixel-pencil' ||
				st.activeTool === 'heal' ||
				st.activeTool === 'shape' ||
				st.activeTool === 'fill')
		) {
			overlay.style.cursor = 'crosshair'
			return
		}
		if (
			st.activeTool === 'paint' ||
			st.activeTool === 'eraser' ||
			st.activeTool === 'heal' ||
			st.activeTool === 'tone-brush' ||
			(isSelectionToolId(st.activeTool) && st.marqueeShape === 'smart-brush')
		) {
			overlay.style.cursor = 'none'
			return
		}
		if (isSelectionToolId(st.activeTool) && d.polyDraft?.nearStart) {
			overlay.style.cursor = 'pointer'
			return
		}
		if (st.activeTool === 'pen' && d.penDraft?.nearStart) {
			overlay.style.cursor = 'pointer'
			return
		}
		if ((st.activeTool === 'pen' || st.activeTool === 'direct-select') && d.vectorSegmentHover) {
			if (d.vectorSegmentHover.kind === 'anchor') {
				overlay.style.cursor = 'move'
			} else if (d.vectorSegmentHover.kind === 'segment') {
				overlay.style.cursor = 'grab'
			} else {
				overlay.style.cursor = 'pointer'
			}
			return
		}
		if (st.smartSelectBusy && isSelectionToolId(st.activeTool)) {
			overlay.style.cursor = 'progress'
			return
		}
		if (
			isSelectionToolId(st.activeTool) &&
			(st.marqueeShape === 'smart-wand' ||
				st.marqueeShape === 'smart-object' ||
				st.marqueeShape === 'smart-range')
		) {
			overlay.style.cursor = 'crosshair'
			return
		}
		if (
			st.activeTool === 'eyedropper' ||
			st.activeTool === 'pixel-pencil' ||
			isSelectionToolId(st.activeTool) ||
			st.activeTool === 'pen' ||
			st.activeTool === 'direct-select' ||
			st.activeTool === 'shape' ||
			st.activeTool === 'fill' ||
			st.activeTool === 'text' ||
			st.activeTool === 'light'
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
			const doc = buildEffectiveDoc(resolvePaneDoc(st), draftRef.current)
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
			state: st,
			baseDoc: resolvePaneDoc(st),
			colorScheme: st.settings.colorScheme,
			onCursorIconReady: drawOverlay
		})
	}

	const commitPenDraft = (closeLoop: boolean) => {
		const pd = draftRef.current.penDraft
		draftRef.current.penDraft = null
		draftRef.current.hudText = null
		if (!pd || pd.nodes.length < 2) {
			updateCursorStyle()
			drawOverlay()
			return
		}
		const st = useStudioStore.getState()
		let sub = {
			id: pd.resume?.subPathId ?? makeId('sub'),
			closed: closeLoop,
			nodes: pd.nodes.map((n) => ({ ...n }))
		}
		if (st.penMode === 'curvature') {
			sub = applyCurvatureAutoHandles(sub)
		}

		// Extending an existing open subpath on an existing vector layer
		if (pd.resume) {
			const doc = resolvePaneDoc(st)
			const targetLayer = doc.layers.find((l) => l.id === pd.resume!.layerId)
			if (targetLayer?.shapeSpec) {
				const basePath: VectorPathSpec = targetLayer.shapeSpec.path
					? structuredClone(targetLayer.shapeSpec.path)
					: convertShapeSpecToPath(targetLayer.shapeSpec)
				const mappedNodes = sub.nodes.map((n) => {
					const aPt = artToLayerPx(targetLayer, n.x, n.y)
					const inTip = artToLayerPx(targetLayer, n.x + n.inX, n.y + n.inY)
					const outTip = artToLayerPx(targetLayer, n.x + n.outX, n.y + n.outY)
					return {
						...n,
						x: aPt.lx,
						y: aPt.ly,
						inX: inTip.lx - aPt.lx,
						inY: inTip.ly - aPt.ly,
						outX: outTip.lx - aPt.lx,
						outY: outTip.ly - aPt.ly
					}
				})
				const nextPath: VectorPathSpec = {
					...basePath,
					subPaths: basePath.subPaths.map((sp) =>
						sp.id === pd.resume!.subPathId ? { ...sp, closed: closeLoop, nodes: mappedNodes } : sp
					)
				}
				const lastNode = mappedNodes[mappedNodes.length - 1]
				if (lastNode) st.setSelectedNodeIds([lastNode.id])
				st.updateVectorPathSpec(targetLayer.id, nextPath, {
					reframe: true,
					commit: true,
					label: closeLoop ? 'Close Path' : 'Extend Path'
				})
				updateCursorStyle()
				pushSceneToCompositor()
				drawOverlay()
				return
			}
		}

		const isPathOnly = st.penOutputMode === 'path'
		const strokeW = isPathOnly
			? 0
			: closeLoop
				? st.shapeStrokeWidth
				: Math.max(2, st.shapeStrokeWidth)
		const reframed = reframeVectorPathBounds({ subPaths: [sub] }, 0, 0, Math.max(1, strokeW))
		st.addVectorPathLayer({
			...(isPathOnly ? { name: 'Work Path' } : {}),
			path: reframed.path,
			x: reframed.x,
			y: reframed.y,
			width: reframed.width,
			height: reframed.height,
			fillColor: st.shapeFill,
			fillOpacity: isPathOnly ? 0 : closeLoop ? 1 : 0,
			strokeColor: st.shapeStroke,
			strokeWidth: strokeW
		})
		updateCursorStyle()
		pushSceneToCompositor()
		drawOverlay()
	}

	const snapMagneticArtPoint = (ax: number, ay: number): { x: number; y: number } => {
		const cache = magneticSnapCacheRef.current
		const doc = resolvePaneDoc(useStudioStore.getState())
		if (!cache || cache.docId !== doc.id) return { x: ax, y: ay }
		const px = Math.max(0, Math.min(cache.width - 1, ax * cache.sx))
		const py = Math.max(0, Math.min(cache.height - 1, ay * cache.sy))
		const avgScale = (cache.sx + cache.sy) * 0.5
		const rad = Math.max(2, Math.round(useStudioStore.getState().magneticSnapRadius * avgScale))
		const snapped = snapPointToLocalEdge(cache.rgba, cache.width, cache.height, px, py, rad)
		return {
			x: snapped.x / cache.sx,
			y: snapped.y / cache.sy
		}
	}

	// Initialize WebGL2 compositor + resize observer
	useEffect(() => {
		const glCanvas = glCanvasRef.current
		const container = containerRef.current
		if (!glCanvas || !container) return

		const comp = new ImageLabCompositor(
			glCanvas,
			(b) => setCompositorBackend(b),
			(st) => setContextLost(st === 'lost')
		)
		compositorRef.current = comp

		maskEngineRef.current = new StrokePaintEngine(activeDoc.width, activeDoc.height)
		paintEngineRef.current = new StrokePaintEngine(activeDoc.width, activeDoc.height)

		const syncSize = () => {
			const dpr = window.devicePixelRatio || 1
			const rect = container.getBoundingClientRect()
			const cw = Math.max(100, rect.width || container.clientWidth)
			const ch = Math.max(100, rect.height || container.clientHeight)
			glCanvas.width = Math.round(cw * dpr)
			glCanvas.height = Math.round(ch * dpr)
			if (
				!userAdjustedCamRef.current &&
				(Math.abs(cw - lastFitBoxRef.current.w) > 4 || Math.abs(ch - lastFitBoxRef.current.h) > 4)
			) {
				fitPaneRef.current()
				return
			}
			pushSceneToCompositor()
			drawOverlay()
		}

		// Re-sync backing buffer when dragging across 1x / 2x HiDPI displays
		let removeDprListener: (() => void) | undefined
		const watchDpr = () => {
			removeDprListener?.()
			if (typeof window.matchMedia !== 'function') return
			const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
			const onDprChange = () => {
				syncSize()
				watchDpr()
			}
			mq.addEventListener('change', onDprChange, { once: true })
			removeDprListener = () => mq.removeEventListener('change', onDprChange)
		}
		watchDpr()

		const ro = new ResizeObserver(syncSize)
		ro.observe(container)
		window.addEventListener('resize', syncSize)
		syncSize()

		const unsubDraft = subscribeRemoteLiveDraft((patch) => {
			const curDoc = resolvePaneDoc(useStudioStore.getState())
			if (!patch) {
				if (Object.keys(draftRef.current.layerPatch).length > 0 && !dragStateRef.current) {
					draftRef.current.layerPatch = {}
					pushSceneToCompositor()
					drawOverlay()
				}
				return
			}
			if (patch.docId !== curDoc.id || dragStateRef.current) return
			draftRef.current.layerPatch[patch.layerId] = {
				...(patch.x !== undefined ? { x: patch.x } : {}),
				...(patch.y !== undefined ? { y: patch.y } : {}),
				...(patch.width !== undefined ? { width: patch.width } : {}),
				...(patch.height !== undefined ? { height: patch.height } : {}),
				...(patch.scaleX !== undefined ? { scaleX: patch.scaleX } : {}),
				...(patch.scaleY !== undefined ? { scaleY: patch.scaleY } : {}),
				...(patch.rotation !== undefined ? { rotation: patch.rotation } : {}),
				...(patch.opacity !== undefined ? { opacity: patch.opacity } : {}),
				...(patch.blendMode !== undefined ? { blendMode: patch.blendMode } : {})
			}
			pushSceneToCompositor()
			drawOverlay()
		})

		const unsubCam = subscribeRemoteCameraMatch((mode, cam) => {
			userAdjustedCamRef.current = true
			if (mode === 'zoom') camRef.current = { ...camRef.current, zoom: cam.zoom }
			else if (mode === 'location')
				camRef.current = { ...camRef.current, panX: cam.panX, panY: cam.panY }
			else camRef.current = { panX: cam.panX, panY: cam.panY, zoom: cam.zoom }
			commitPaneZoom(camRef.current.zoom)
			pushSceneToCompositor()
			drawOverlay()
		})

		return () => {
			unsubDraft()
			unsubCam()
			removeDprListener?.()
			ro.disconnect()
			window.removeEventListener('resize', syncSize)
			comp.dispose()
			compositorRef.current = null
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
		compareSnapshotId,
		selectedLightId,
		selectedNodeIds,
		activeTool,
		brushTargetMode,
		eraserMode,
		penMode,
		marqueeShape,
		selectionBooleanOp,
		selectionOverlayTint,
		smartBrushSize,
		smartObjectPins,
		cropRect,
		workspaceMode,
		inspectorTab,
		layerEditTarget,
		maskRubylithOverlay,
		canvasWrapMode,
		generateStageMode,
		pixelPencilSize,
		pixelMirrorX,
		pixelGridVisible,
		showClippingZebras,
		pickingWhiteBalance,
		healMode,
		cloneSourcePt,
		channelOverride,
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

	// Clear unclosed selection / pen drafts & warm hover state if tool, mode, or document changes
	useEffect(() => {
		let dirty = false
		const isPolyOrMag =
			isSelectionToolId(activeTool) &&
			(marqueeShape === 'poly-lasso' || marqueeShape === 'magnetic-lasso')
		if (!isPolyOrMag) {
			if (draftRef.current.polyDraft) {
				draftRef.current.polyDraft = null
				draftRef.current.hudText = null
				dirty = true
			}
		}
		if (!isSelectionToolId(activeTool) || marqueeShape !== 'smart-object') {
			if (draftRef.current.smartHoverSelection || draftRef.current.smartObjectBox) {
				draftRef.current.smartHoverSelection = null
				draftRef.current.smartObjectBox = null
				dirty = true
			}
		}
		if (!isSelectionToolId(activeTool) || marqueeShape !== 'smart-brush') {
			if (draftRef.current.smartBrushPts) {
				draftRef.current.smartBrushPts = null
				dirty = true
			}
		}
		if (activeTool !== 'pen' && draftRef.current.penDraft) {
			if (draftRef.current.penDraft.nodes.length >= 2) {
				commitPenDraft(false)
			} else {
				draftRef.current.penDraft = null
				draftRef.current.hudText = null
			}
			dirty = true
		}
		if (activeTool !== 'pen' && activeTool !== 'direct-select') {
			if (draftRef.current.vectorSegmentHover || draftRef.current.nodeMarquee) {
				draftRef.current.vectorSegmentHover = null
				draftRef.current.nodeMarquee = null
				dirty = true
			}
		}
		if (dirty) drawOverlay()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [activeTool, marqueeShape, activeDoc.id])

	// Warm lightweight RGBA composite snapshot for instant Sobel Magnetic Edge Lasso snapping
	useEffect(() => {
		if (!isSelectionToolId(activeTool) || marqueeShape !== 'magnetic-lasso') return
		const cacheKey = `${activeDoc.id}:${activeDoc.historyIndex}:${activeDoc.width}x${activeDoc.height}`
		if (magneticSnapCacheRef.current?.key === cacheKey) return
		const comp = compositorRef.current
		if (!comp) return
		let cancelled = false
		const img = new Image()
		img.onload = () => {
			if (cancelled) return
			const maxDim = 1024
			const scale = Math.min(1, maxDim / Math.max(1, activeDoc.width, activeDoc.height))
			const cw = Math.max(4, Math.round(activeDoc.width * scale))
			const ch = Math.max(4, Math.round(activeDoc.height * scale))
			const c = document.createElement('canvas')
			c.width = cw
			c.height = ch
			const cctx = c.getContext('2d')
			if (!cctx) return
			cctx.drawImage(img, 0, 0, cw, ch)
			const imgData = cctx.getImageData(0, 0, cw, ch)
			magneticSnapCacheRef.current = {
				key: cacheKey,
				docId: activeDoc.id,
				rgba: imgData.data,
				width: cw,
				height: ch,
				sx: cw / Math.max(1, activeDoc.width),
				sy: ch / Math.max(1, activeDoc.height)
			}
		}
		void comp.exportCanvasDataUrl(activeDoc, false).then((dataUrl) => {
			if (!cancelled) img.src = dataUrl
		})
		return () => {
			cancelled = true
		}
	}, [activeTool, marqueeShape, activeDoc])

	useEffect(() => {
		smartHoverRef.current.encodedKey = null
	}, [activeDoc.id, activeDoc.selectedLayerId, smartSampleAllLayers])

	// Capture-phase keyboard controls while sketching an in-progress Polygonal/Magnetic Lasso or Pen Path
	useEffect(() => {
		const onDraftKeyDown = (e: KeyboardEvent) => {
			if (!isActivePaneRef.current) return
			const tag = (document.activeElement as HTMLElement | null)?.tagName
			if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

			const penDraft = draftRef.current.penDraft
			if (penDraft) {
				if (e.key === 'Escape' || e.key === 'Enter') {
					e.preventDefault()
					e.stopPropagation()
					if (penDraft.nodes.length >= 2) {
						commitPenDraft(false)
					} else {
						draftRef.current.penDraft = null
						draftRef.current.hudText = null
						updateCursorStyle()
						drawOverlay()
					}
					return
				}
				if (e.key === 'Backspace' || e.key === 'Delete') {
					e.preventDefault()
					e.stopPropagation()
					if (penDraft.nodes.length <= 1) {
						draftRef.current.penDraft = null
						draftRef.current.hudText = null
					} else {
						penDraft.nodes.pop()
						penDraft.nearStart = false
						draftRef.current.hudText = `Pen · ${penDraft.nodes.length} pts`
					}
					updateCursorStyle()
					drawOverlay()
					return
				}
			}

			const pd = draftRef.current.polyDraft
			if (!pd) return

			if (e.key === 'Escape') {
				e.preventDefault()
				e.stopPropagation()
				draftRef.current.polyDraft = null
				draftRef.current.hudText = null
				updateCursorStyle()
				drawOverlay()
			} else if (e.key === 'Enter') {
				e.preventDefault()
				e.stopPropagation()
				if (pd.points.length >= 3) {
					const st = useStudioStore.getState()
					const doc = resolvePaneDoc(st)
					const shape = st.marqueeShape === 'magnetic-lasso' ? 'magnetic-lasso' : 'poly-lasso'
					const norm = normalizeLassoSelection(pd.points, {
						shape,
						featherPx: st.selectionFeather
					})
					const clamped = norm ? clampSelectionToCanvas(norm, doc.width, doc.height) : null
					void st.commitCanvasSelection(clamped)
				}
				draftRef.current.polyDraft = null
				draftRef.current.hudText = null
				updateCursorStyle()
				drawOverlay()
			} else if (e.key === 'Backspace' || e.key === 'Delete') {
				e.preventDefault()
				e.stopPropagation()
				if (pd.points.length <= 1) {
					draftRef.current.polyDraft = null
					draftRef.current.hudText = null
				} else {
					pd.points.pop()
					pd.nearStart = false
					const prefix =
						useStudioStore.getState().marqueeShape === 'magnetic-lasso' ? 'Magnetic' : 'Poly'
					draftRef.current.hudText = `${prefix} · ${pd.points.length} pts`
				}
				updateCursorStyle()
				drawOverlay()
			}
		}
		window.addEventListener('keydown', onDraftKeyDown, true)
		return () => window.removeEventListener('keydown', onDraftKeyDown, true)
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [])

	const fitPaneToArtboard = () => {
		const container = containerRef.current
		if (!container) return
		const cw = container.clientWidth
		const ch = container.clientHeight
		if (cw < 40 || ch < 40) return
		const doc = resolvePaneDoc(useStudioStore.getState())
		const availW = Math.max(180, cw - 72)
		const availH = Math.max(160, ch - 64)
		const rawFit = Math.min(availW / doc.width, availH / doc.height)
		const isSmallSprite = doc.width <= 128 && doc.height <= 128
		const nextZoom =
			rawFit >= 2 && (isSmallSprite || doc.pixelArtMode)
				? Math.min(isSmallSprite ? 28 : 12, Math.max(1, Math.floor(rawFit * 0.86)))
				: Math.min(1.5, rawFit)
		const panX = (cw - doc.width * nextZoom) * 0.5
		const panY = (ch - doc.height * nextZoom) * 0.5
		userAdjustedCamRef.current = false
		lastFitBoxRef.current = { w: cw, h: ch }
		camRef.current = { panX, panY, zoom: nextZoom }
		commitPaneZoom(nextZoom)
		pushSceneToCompositor()
		drawOverlay()
	}

	const fitPaneRef = useRef(fitPaneToArtboard)
	fitPaneRef.current = fitPaneToArtboard

	// Fit artboard on doc change (always) or fitRequestSeq (active pane only)
	const prevFitSeqRef = useRef(fitRequestSeq)
	useEffect(() => {
		const seqChanged = prevFitSeqRef.current !== fitRequestSeq
		prevFitSeqRef.current = fitRequestSeq
		if (seqChanged && !isActivePaneRef.current) return
		fitPaneRef.current()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [fitRequestSeq, activeDoc.id])

	// Sync bottom status bar zoom whenever this pane becomes active
	useEffect(() => {
		if (isActivePane) setZoom(camRef.current.zoom)
	}, [isActivePane, setZoom])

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
			if (e.key === 'Escape' && useStudioStore.getState().pickingWhiteBalance) {
				setPickingWhiteBalance(false)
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
			if (paintRafRef.current !== null) {
				window.cancelAnimationFrame(paintRafRef.current)
				paintRafRef.current = null
			}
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

	const cancelPendingPaintFlush = () => {
		if (paintRafRef.current !== null) {
			window.cancelAnimationFrame(paintRafRef.current)
			paintRafRef.current = null
		}
	}

	const schedulePaintFlush = (pushCompositor: boolean) => {
		if (paintRafRef.current !== null) return
		paintRafRef.current = window.requestAnimationFrame(() => {
			paintRafRef.current = null
			if (pushCompositor) pushSceneToCompositor()
			drawOverlay()
		})
	}

	const handlePointerDown = async (e: React.PointerEvent<HTMLCanvasElement>) => {
		if (!isActivePaneRef.current) {
			onFocusPaneRef.current?.()
		}
		setContextMenu(null)
		const { sx, sy, ax, ay } = screenToArt(e.clientX, e.clientY)
		const isBrushAdjustable =
			activeTool === 'paint' ||
			activeTool === 'eraser' ||
			activeTool === 'heal' ||
			activeTool === 'tone-brush' ||
			(isSelectionToolId(activeTool) && marqueeShape === 'smart-brush')
		const isAltBrushResize =
			isBrushAdjustable &&
			((e.button === 2 && e.altKey) || (e.button === 0 && e.altKey && e.ctrlKey))

		if (isAltBrushResize) {
			e.preventDefault()
			if (e.button === 2) suppressNextContextMenuRef.current = true
			e.currentTarget.setPointerCapture(e.pointerId)
			const isSmart = isSelectionToolId(activeTool) && marqueeShape === 'smart-brush'
			const startSz = isSmart ? smartBrushSize : brushSize
			const maxSz = isSmart
				? computeAdaptiveSmartBrushMax(activeDoc.width, activeDoc.height)
				: computeAdaptiveBrushMax(activeDoc.width, activeDoc.height)
			dragStateRef.current = {
				kind: 'brush-resize',
				startClientX: e.clientX,
				startClientY: e.clientY,
				anchorSx: sx,
				anchorSy: sy,
				startSize: startSz,
				startHardness: brushHardness,
				target: isSmart ? 'smart-brush' : 'brush',
				maxSize: maxSz,
				color: brushColor
			}
			draftRef.current.brushResizePreview = {
				sx,
				sy,
				size: startSz,
				hardness: brushHardness,
				color: brushColor,
				isSmartBrush: isSmart
			}
			draftRef.current.hudText = isSmart
				? `${Math.round(startSz)} px`
				: `${Math.round(startSz)} px · ${Math.round(brushHardness * 100)}% Hard`
			drawOverlay()
			return
		}

		if (e.button === 2) return
		pointerDownActiveRef.current = true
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
		if (pickingWhiteBalance) {
			const hex = compositorRef.current?.samplePixelHex(sx, sy)
			const targetSel =
				activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId) ??
				activeDoc.layers[activeDoc.layers.length - 1]
			if (hex && targetSel) {
				applyNeutralWhiteBalanceSample(targetSel.id, hex)
			} else {
				setPickingWhiteBalance(false)
			}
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
			userAdjustedCamRef.current = true
			camRef.current = { panX: sx - ax * nextZoom, panY: sy - ay * nextZoom, zoom: nextZoom }
			commitPaneZoom(nextZoom)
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

		if (isSelectionToolId(activeTool)) {
			const resolveOp = (
				ev: { shiftKey: boolean; altKey: boolean },
				baseOp: SelectionBooleanOp
			): SelectionBooleanOp => {
				if (ev.shiftKey && ev.altKey) return 'intersect'
				if (ev.shiftKey) return 'add'
				if (ev.altKey) return 'subtract'
				return baseOp
			}

			if (marqueeShape === 'smart-wand') {
				const op = resolveOp(e, selectionBooleanOp)
				const selLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId) ?? null
				const nextSel = await runSmartWandSelection(activeDoc, selLayer, ax, ay, {
					tolerance: smartTolerance,
					contiguous: smartContiguous,
					sampleAllLayers: smartSampleAllLayers,
					featherPx: selectionFeather,
					compositor: compositorRef.current
				})
				if (!nextSel) {
					showToast('No matching pixels at cursor', 'info')
				} else {
					await commitCanvasSelection(nextSel, op)
				}
				pointerDownActiveRef.current = false
				return
			}

			if (marqueeShape === 'smart-range') {
				const op = resolveOp(e, selectionBooleanOp)
				await applySmartRangeSelection(compositorRef.current, {
					kind: smartRangeKind,
					seedArtX: ax,
					seedArtY: ay,
					booleanOp: op
				})
				pointerDownActiveRef.current = false
				return
			}

			if (marqueeShape === 'smart-brush') {
				const baseOp: SelectionBooleanOp =
					selectionBooleanOp === 'replace' && activeSelection ? 'add' : selectionBooleanOp
				const op = resolveOp(e, baseOp)
				const startPt = { x: ax, y: ay }
				dragStateRef.current = {
					kind: 'smart-brush',
					points: [startPt],
					booleanOp: op
				}
				draftRef.current.smartBrushPts = [startPt]
				draftRef.current.hudText =
					op === 'subtract'
						? 'Smart Brush (−)'
						: op === 'intersect'
							? 'Smart Brush (∩)'
							: 'Smart Brush (+)'
				drawOverlay()
				return
			}

			if (marqueeShape === 'smart-object') {
				if (useStudioStore.getState().smartSelectBusy) {
					pointerDownActiveRef.current = false
					return
				}
				dragStateRef.current = {
					kind: 'smart-object-box',
					startAx: ax,
					startAy: ay,
					dragged: false,
					isNegative: e.altKey || selectionBooleanOp === 'subtract',
					isAdditive: e.shiftKey || selectionBooleanOp === 'add'
				}
				draftRef.current.smartHoverSelection = null
				draftRef.current.hudText =
					e.altKey || selectionBooleanOp === 'subtract'
						? 'Smart Object · Exclude (−)'
						: 'Smart Object · Click or drag box'
				drawOverlay()
				return
			}

			if (marqueeShape === 'poly-lasso' || marqueeShape === 'magnetic-lasso') {
				const isMagnetic = marqueeShape === 'magnetic-lasso'
				const pd = draftRef.current.polyDraft
				const last = pd?.points[pd.points.length - 1]
				const rawPt =
					e.shiftKey && last ? snapSegmentAngle45(last, { x: ax, y: ay }) : { x: ax, y: ay }
				const pt = isMagnetic ? snapMagneticArtPoint(rawPt.x, rawPt.y) : rawPt

				if (pd && pd.points.length >= 3) {
					const startSx = camRef.current.panX + pd.points[0]!.x * camRef.current.zoom
					const startSy = camRef.current.panY + pd.points[0]!.y * camRef.current.zoom
					if (Math.hypot(sx - startSx, sy - startSy) <= 11) {
						const norm = normalizeLassoSelection(pd.points, {
							shape: isMagnetic ? 'magnetic-lasso' : 'poly-lasso',
							featherPx: selectionFeather
						})
						const clamped = norm
							? clampSelectionToCanvas(norm, activeDoc.width, activeDoc.height)
							: null
						draftRef.current.polyDraft = null
						draftRef.current.hudText = null
						void commitCanvasSelection(clamped)
						updateCursorStyle()
						drawOverlay()
						return
					}
				}

				let nextPoly = pd
				if (!nextPoly) {
					nextPoly = { points: [pt], cursor: pt, nearStart: false }
					draftRef.current.polyDraft = nextPoly
				} else if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 1) {
					nextPoly.points.push(pt)
					nextPoly.cursor = pt
					nextPoly.nearStart = false
				}
				draftRef.current.hudText = `${isMagnetic ? 'Magnetic' : 'Poly'} · ${nextPoly.points.length} pts`
				dragStateRef.current = {
					kind: 'poly-lasso-seg',
					startAx: pt.x,
					startAy: pt.y,
					dragged: false
				}
				updateCursorStyle()
				drawOverlay()
				return
			}
			if (marqueeShape === 'lasso') {
				const op = resolveOp(e, selectionBooleanOp)
				const startPt = { x: ax, y: ay }
				dragStateRef.current = {
					kind: 'pixel-marquee',
					startAx: ax,
					startAy: ay,
					points: [startPt],
					booleanOp: op
				}
				draftRef.current.draftSelection = {
					shape: 'lasso',
					x: Math.floor(ax),
					y: Math.floor(ay),
					width: 1,
					height: 1,
					points: [startPt],
					smoothed: lassoSmoothing > 0
				}
			} else {
				const op = activeSelection ? resolveOp(e, selectionBooleanOp) : selectionBooleanOp
				dragStateRef.current = {
					kind: 'pixel-marquee',
					startAx: ax,
					startAy: ay,
					booleanOp: op
				}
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

		if (activeTool === 'fill') {
			const st = useStudioStore.getState()
			if (e.altKey) {
				const hex = compositorRef.current?.samplePixelHex(sx, sy)
				if (hex) {
					setBrush({ color: hex })
					setEyedropperHex(hex)
					showToast(`Sampled ${hex}`, 'info')
				}
				return
			}
			if (st.fillToolMode === 'bucket') {
				void st.applyFloodFillAt(ax, ay)
				return
			}
			dragStateRef.current = {
				kind: 'gradient',
				startAx: ax,
				startAy: ay,
				gradKind: st.fillToolMode
			}
			draftRef.current.draftGradient = {
				x0: ax,
				y0: ay,
				x1: ax,
				y1: ay,
				kind: st.fillToolMode
			}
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

		// Hit-test 3D light gizmos (skip while actively using brush or eraser)
		const isPaintingTool =
			activeTool === 'paint' ||
			activeTool === 'eraser' ||
			activeTool === 'pixel-pencil' ||
			activeTool === 'heal' ||
			activeTool === 'tone-brush'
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

		const selLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)

		// Illustrator Cubic Bézier Pen Tool (P)
		if (activeTool === 'pen') {
			const d = draftRef.current
			const isEditSubMode =
				!d.penDraft &&
				(penMode === 'add-anchor' || penMode === 'delete-anchor' || penMode === 'convert-anchor')

			if (isEditSubMode) {
				if (!selLayer || selLayer.kind !== 'svg' || !selLayer.shapeSpec) {
					showToast('Select a vector layer first', 'info')
					return
				}
				if (selLayer.locked) {
					showToast(`"${selLayer.name}" is locked`, 'info')
					return
				}
				const basePath: VectorPathSpec = selLayer.shapeSpec.path
					? structuredClone(selLayer.shapeSpec.path)
					: convertShapeSpecToPath(selLayer.shapeSpec)
				const { lx, ly } = artToLayerPx(selLayer, ax, ay)
				const minScale = Math.max(
					0.1,
					Math.min(Math.abs(selLayer.scaleX || 1), Math.abs(selLayer.scaleY || 1))
				)
				const tol = 10 / Math.max(0.1, camRef.current.zoom * minScale)
				const visHandles = collectVisibleHandleNodeIds(basePath, selectedNodeIds)
				const hit = hitTestVectorPath(basePath, lx, ly, tol, visHandles)
				if (!hit) return

				if (penMode === 'add-anchor' && hit.kind === 'segment') {
					let insertedId = ''
					const nextPath: VectorPathSpec = {
						...basePath,
						subPaths: basePath.subPaths.map((sub) => {
							if (sub.id !== hit.subPathId) return sub
							const res = insertAnchorOnSubPath(sub, hit.segIndex, hit.t)
							insertedId = res.insertedNodeId
							return res.subPath
						})
					}
					if (insertedId) setSelectedNodeIds([insertedId])
					updateVectorPathSpec(selLayer.id, nextPath, {
						reframe: true,
						commit: true,
						label: 'Add Anchor'
					})
					d.vectorSegmentHover = null
					drawOverlay()
					return
				}

				if (penMode === 'delete-anchor' && hit.kind === 'anchor') {
					const nextSubs = basePath.subPaths
						.map((sub) =>
							sub.id === hit.subPathId
								? { ...sub, nodes: sub.nodes.filter((n) => n.id !== hit.nodeId) }
								: sub
						)
						.filter((sub) => sub.nodes.length >= 2)
					if (nextSubs.length === 0) {
						showToast('Path needs at least 2 anchor points', 'info')
						return
					}
					setSelectedNodeIds(selectedNodeIds.filter((id) => id !== hit.nodeId))
					updateVectorPathSpec(
						selLayer.id,
						{ ...basePath, subPaths: nextSubs },
						{ reframe: true, commit: true, label: 'Delete Anchor' }
					)
					d.vectorSegmentHover = null
					drawOverlay()
					return
				}

				if (penMode === 'convert-anchor') {
					if (hit.kind === 'handle') {
						setSelectedNodeIds([hit.nodeId])
						dragStateRef.current = {
							kind: 'vector-handle-drag',
							layerId: selLayer.id,
							subPathId: hit.subPathId,
							nodeId: hit.nodeId,
							which: hit.which,
							basePath,
							moved: false
						}
						return
					}
					if (hit.kind === 'anchor') {
						setSelectedNodeIds([hit.nodeId])
						dragStateRef.current = {
							kind: 'vector-handle-drag',
							layerId: selLayer.id,
							subPathId: hit.subPathId,
							nodeId: hit.nodeId,
							which: 'out',
							basePath,
							pullFromAnchor: true,
							moved: false
						}
						drawOverlay()
						return
					}
				}
				return
			}

			// Seamless Pen Reselection & Handle Editing on existing vector paths (when not mid-draft)
			if (!d.penDraft) {
				let targetVec: Layer | null =
					selLayer && selLayer.kind === 'svg' && selLayer.shapeSpec && !selLayer.locked
						? selLayer
						: null
				const hitTolFor = (layer: Layer) => {
					const minScale = Math.max(
						0.1,
						Math.min(Math.abs(layer.scaleX || 1), Math.abs(layer.scaleY || 1))
					)
					return 10 / Math.max(0.1, camRef.current.zoom * minScale)
				}
				const tryHitLayer = (layer: Layer, selIdsForHandles: readonly string[]) => {
					const bp: VectorPathSpec = layer.shapeSpec!.path
						? structuredClone(layer.shapeSpec!.path)
						: convertShapeSpecToPath(layer.shapeSpec!)
					const loc = artToLayerPx(layer, ax, ay)
					const vis = collectVisibleHandleNodeIds(bp, selIdsForHandles)
					const h = hitTestVectorPath(bp, loc.lx, loc.ly, hitTolFor(layer), vis)
					return { basePath: bp, localPt: loc, hit: h }
				}

				let res = targetVec ? tryHitLayer(targetVec, selectedNodeIds) : null

				// Ctrl/Cmd+Click can also pick any unselected vector layer under the cursor
				if ((!res || !res.hit) && (e.ctrlKey || e.metaKey)) {
					const picked = compositorRef.current?.hitTestLayerAt(activeDoc, ax, ay) ?? null
					if (picked && picked.kind === 'svg' && picked.shapeSpec && !picked.locked) {
						if (picked.id !== targetVec?.id) {
							selectLayer(picked.id)
							setSelectedNodeIds([])
						}
						targetVec = picked
						res = tryHitLayer(picked, [])
					}
				}

				if (targetVec && res?.hit) {
					const { basePath, localPt, hit } = res
					if (hit.kind === 'handle') {
						setSelectedNodeIds([hit.nodeId])
						dragStateRef.current = {
							kind: 'vector-handle-drag',
							layerId: targetVec.id,
							subPathId: hit.subPathId,
							nodeId: hit.nodeId,
							which: hit.which,
							basePath,
							moved: false
						}
						drawOverlay()
						return
					}

					if (hit.kind === 'anchor') {
						// Alt+Click toggles Corner/Smooth; Alt+Drag pulls fresh symmetric handles from the anchor
						if (e.altKey) {
							setSelectedNodeIds([hit.nodeId])
							dragStateRef.current = {
								kind: 'vector-handle-drag',
								layerId: targetVec.id,
								subPathId: hit.subPathId,
								nodeId: hit.nodeId,
								which: 'out',
								basePath,
								pullFromAnchor: true,
								moved: false
							}
							drawOverlay()
							return
						}

						// Clicking an open path endpoint (without Ctrl/Shift) resumes extending that open subpath
						if (
							!e.ctrlKey &&
							!e.metaKey &&
							!e.shiftKey &&
							(hit.isFirstOfOpen || hit.isLastOfOpen)
						) {
							const origSub = basePath.subPaths.find((s) => s.id === hit.subPathId)
							if (origSub && origSub.nodes.length >= 2) {
								const orderedSub = hit.isFirstOfOpen ? reverseSubPath(origSub) : origSub
								const artNodes = orderedSub.nodes.map((n) => {
									const aPt = layerPxToArt(targetVec!, n.x, n.y)
									const inTip = layerPxToArt(targetVec!, n.x + n.inX, n.y + n.inY)
									const outTip = layerPxToArt(targetVec!, n.x + n.outX, n.y + n.outY)
									return {
										...n,
										x: aPt.ax,
										y: aPt.ay,
										inX: inTip.ax - aPt.ax,
										inY: inTip.ay - aPt.ay,
										outX: outTip.ax - aPt.ax,
										outY: outTip.ay - aPt.ay
									}
								})
								const tail = artNodes[artNodes.length - 1]!
								d.penDraft = {
									nodes: artNodes,
									cursor: { x: tail.x, y: tail.y },
									nearStart: false,
									resume: { layerId: targetVec.id, subPathId: origSub.id }
								}
								setSelectedNodeIds([tail.id])
								d.hudText = `Extend Path · ${artNodes.length} pts`
								updateCursorStyle()
								drawOverlay()
								return
							}
						}

						// Reselect existing anchor point (reveals handles & allows immediate dragging!)
						let nextSelected: string[]
						if (e.shiftKey) {
							nextSelected = selectedNodeIds.includes(hit.nodeId)
								? selectedNodeIds.filter((id) => id !== hit.nodeId)
								: [...selectedNodeIds, hit.nodeId]
						} else if (selectedNodeIds.includes(hit.nodeId)) {
							nextSelected = selectedNodeIds
						} else {
							nextSelected = [hit.nodeId]
						}
						setSelectedNodeIds(nextSelected)
						const origPositions: Record<string, { x: number; y: number }> = {}
						const nextSet = new Set(nextSelected)
						for (const sub of basePath.subPaths) {
							for (const node of sub.nodes) {
								if (nextSet.has(node.id)) {
									origPositions[node.id] = { x: node.x, y: node.y }
								}
							}
						}
						dragStateRef.current = {
							kind: 'vector-node-move',
							layerId: targetVec.id,
							startLx: localPt.lx,
							startLy: localPt.ly,
							basePath,
							origPositions,
							moved: false
						}
						drawOverlay()
						return
					}

					if (hit.kind === 'segment') {
						if (e.altKey) {
							let insertedId = ''
							const nextPath: VectorPathSpec = {
								...basePath,
								subPaths: basePath.subPaths.map((sub) => {
									if (sub.id !== hit.subPathId) return sub
									const ins = insertAnchorOnSubPath(sub, hit.segIndex, hit.t)
									insertedId = ins.insertedNodeId
									return ins.subPath
								})
							}
							if (insertedId) setSelectedNodeIds([insertedId])
							updateVectorPathSpec(targetVec.id, nextPath, {
								reframe: true,
								commit: true,
								label: 'Add Anchor'
							})
							drawOverlay()
							return
						}
						if (e.ctrlKey || e.metaKey) {
							const sub = basePath.subPaths.find((s) => s.id === hit.subPathId)
							if (sub && sub.nodes.length >= 2) {
								const a = sub.nodes[hit.segIndex]!
								const b = sub.nodes[(hit.segIndex + 1) % sub.nodes.length]!
								setSelectedNodeIds([a.id, b.id])
								dragStateRef.current = {
									kind: 'vector-segment-bend',
									layerId: targetVec.id,
									subPathId: hit.subPathId,
									segIndex: hit.segIndex,
									t: hit.t,
									startLx: localPt.lx,
									startLy: localPt.ly,
									basePath,
									moved: false
								}
								drawOverlay()
								return
							}
						}
					}
				}
			}

			// Pen / Curvature path sketching
			if (!d.penDraft && selectedNodeIds.length > 0) {
				setSelectedNodeIds([])
			}
			if (d.penDraft && d.penDraft.nodes.length >= 2) {
				const first = d.penDraft.nodes[0]!
				const firstSx = camRef.current.panX + first.x * camRef.current.zoom
				const firstSy = camRef.current.panY + first.y * camRef.current.zoom
				if (Math.hypot(sx - firstSx, sy - firstSy) <= 11) {
					commitPenDraft(true)
					return
				}
			}

			const lastNode = d.penDraft?.nodes[d.penDraft.nodes.length - 1]
			const pt =
				e.shiftKey && lastNode
					? snapSegmentAngle45({ x: lastNode.x, y: lastNode.y }, { x: ax, y: ay })
					: { x: ax, y: ay }
			const newNode: VectorAnchorNode = {
				...createCornerNode(pt.x, pt.y),
				kind: penMode === 'curvature' ? 'smooth' : 'corner'
			}
			if (!d.penDraft) {
				d.penDraft = { nodes: [newNode], cursor: pt, nearStart: false }
			} else {
				d.penDraft.nodes.push(newNode)
				d.penDraft.cursor = pt
				d.penDraft.nearStart = false
			}

			if (penMode === 'curvature') {
				const solved = applyCurvatureAutoHandles({
					id: 'draft',
					closed: false,
					nodes: d.penDraft.nodes
				})
				d.penDraft.nodes = solved.nodes
			} else {
				dragStateRef.current = {
					kind: 'pen-new-node',
					nodeIndex: d.penDraft.nodes.length - 1,
					startAx: pt.x,
					startAy: pt.y
				}
			}
			d.hudText = `Pen · ${d.penDraft.nodes.length} pts`
			updateCursorStyle()
			drawOverlay()
			return
		}

		// Illustrator Direct Select / Node Editor (A)
		if (activeTool === 'direct-select') {
			let vecLayer: Layer | null =
				selLayer && selLayer.kind === 'svg' && selLayer.shapeSpec ? selLayer : null
			const hitToleranceFor = (layer: Layer) => {
				const minScale = Math.max(
					0.1,
					Math.min(Math.abs(layer.scaleX || 1), Math.abs(layer.scaleY || 1))
				)
				return 10 / Math.max(0.1, camRef.current.zoom * minScale)
			}

			let basePath: VectorPathSpec | null = vecLayer?.shapeSpec
				? vecLayer.shapeSpec.path
					? structuredClone(vecLayer.shapeSpec.path)
					: convertShapeSpecToPath(vecLayer.shapeSpec)
				: null
			const visHandles = basePath
				? collectVisibleHandleNodeIds(basePath, selectedNodeIds)
				: undefined
			let localPt = vecLayer ? artToLayerPx(vecLayer, ax, ay) : null
			let hit =
				vecLayer && basePath && localPt
					? hitTestVectorPath(
							basePath,
							localPt.lx,
							localPt.ly,
							hitToleranceFor(vecLayer),
							visHandles
						)
					: null

			if (!hit) {
				const hitLayer = compositorRef.current?.hitTestLayerAt(activeDoc, ax, ay) ?? null
				if (hitLayer && hitLayer.kind === 'svg' && hitLayer.shapeSpec) {
					if (hitLayer.id !== vecLayer?.id) {
						selectLayer(hitLayer.id)
						setSelectedNodeIds([])
					}
					vecLayer = hitLayer
					basePath = hitLayer.shapeSpec.path
						? structuredClone(hitLayer.shapeSpec.path)
						: convertShapeSpecToPath(hitLayer.shapeSpec)
					localPt = artToLayerPx(hitLayer, ax, ay)
					hit = hitTestVectorPath(
						basePath,
						localPt.lx,
						localPt.ly,
						hitToleranceFor(hitLayer),
						collectVisibleHandleNodeIds(basePath, [])
					)
				}
			}

			if (vecLayer && vecLayer.locked) {
				showToast(`"${vecLayer.name}" is locked`, 'info')
				return
			}

			if (vecLayer && basePath && localPt && hit) {
				if (hit.kind === 'handle') {
					setSelectedNodeIds([hit.nodeId])
					dragStateRef.current = {
						kind: 'vector-handle-drag',
						layerId: vecLayer.id,
						subPathId: hit.subPathId,
						nodeId: hit.nodeId,
						which: hit.which,
						basePath,
						moved: false
					}
					drawOverlay()
					return
				}

				if (hit.kind === 'anchor') {
					if (e.altKey) {
						setSelectedNodeIds([hit.nodeId])
						dragStateRef.current = {
							kind: 'vector-handle-drag',
							layerId: vecLayer.id,
							subPathId: hit.subPathId,
							nodeId: hit.nodeId,
							which: 'out',
							basePath,
							pullFromAnchor: true,
							moved: false
						}
						drawOverlay()
						return
					}
					let nextSelected: string[]
					if (e.shiftKey) {
						nextSelected = selectedNodeIds.includes(hit.nodeId)
							? selectedNodeIds.filter((id) => id !== hit.nodeId)
							: [...selectedNodeIds, hit.nodeId]
					} else if (selectedNodeIds.includes(hit.nodeId)) {
						nextSelected = selectedNodeIds
					} else {
						nextSelected = [hit.nodeId]
					}
					setSelectedNodeIds(nextSelected)
					const origPositions: Record<string, { x: number; y: number }> = {}
					const nextSet = new Set(nextSelected)
					for (const sub of basePath.subPaths) {
						for (const node of sub.nodes) {
							if (nextSet.has(node.id)) {
								origPositions[node.id] = { x: node.x, y: node.y }
							}
						}
					}
					dragStateRef.current = {
						kind: 'vector-node-move',
						layerId: vecLayer.id,
						startLx: localPt.lx,
						startLy: localPt.ly,
						basePath,
						origPositions,
						moved: false
					}
					drawOverlay()
					return
				}

				if (hit.kind === 'segment') {
					const sub = basePath.subPaths.find((s) => s.id === hit.subPathId)
					if (sub && sub.nodes.length >= 2) {
						const a = sub.nodes[hit.segIndex]!
						const b = sub.nodes[(hit.segIndex + 1) % sub.nodes.length]!
						const segIds = [a.id, b.id]
						setSelectedNodeIds(segIds)
						if (e.shiftKey) {
							dragStateRef.current = {
								kind: 'vector-node-move',
								layerId: vecLayer.id,
								startLx: localPt.lx,
								startLy: localPt.ly,
								basePath,
								origPositions: {
									[a.id]: { x: a.x, y: a.y },
									[b.id]: { x: b.x, y: b.y }
								},
								moved: false
							}
						} else {
							dragStateRef.current = {
								kind: 'vector-segment-bend',
								layerId: vecLayer.id,
								subPathId: hit.subPathId,
								segIndex: hit.segIndex,
								t: hit.t,
								startLx: localPt.lx,
								startLy: localPt.ly,
								basePath,
								moved: false
							}
						}
						drawOverlay()
						return
					}
				}
			}

			if (vecLayer) {
				dragStateRef.current = {
					kind: 'vector-node-marquee',
					layerId: vecLayer.id,
					startAx: ax,
					startAy: ay,
					additive: e.shiftKey,
					baseNodeIds: selectedNodeIds
				}
				draftRef.current.nodeMarquee = { x0: ax, y0: ay, x1: ax, y1: ay }
				drawOverlay()
				return
			}
			if (!e.shiftKey && selectedNodeIds.length > 0) {
				setSelectedNodeIds([])
			}
			return
		}

		// Real Pixel Alpha Eraser & Non-Destructive Layer Mask Eraser (E)
		// Integer Pixel Pencil (N) — 1x1 / 2x2 Bresenham + Aseprite L-Corner + Frame Mirror-X
		if (activeTool === 'pixel-pencil') {
			if (e.altKey) {
				const hex = compositorRef.current?.samplePixelHex(sx, sy)
				if (hex) {
					setBrush({ color: hex })
					setEyedropperHex(hex)
					showToast(`Sampled ${hex}`, 'info')
				}
				pointerDownActiveRef.current = false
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

			let buf: RgbaBuffer
			if (targetLayer.srcDataUrl) {
				try {
					buf = await decodeDataUrlToRgba(targetLayer.srcDataUrl)
				} catch {
					buf = {
						width: targetLayer.width,
						height: targetLayer.height,
						data: new Uint8ClampedArray(targetLayer.width * targetLayer.height * 4)
					}
				}
			} else {
				buf = {
					width: targetLayer.width,
					height: targetLayer.height,
					data: new Uint8ClampedArray(targetLayer.width * targetLayer.height * 4)
				}
			}

			const pCanvas = document.createElement('canvas')
			pCanvas.width = buf.width
			pCanvas.height = buf.height
			const pCtx = pCanvas.getContext('2d')!
			const snapshot = new Uint8ClampedArray(buf.data)

			const { lx, ly } = artToLayerPx(targetLayer, ax, ay)
			const ix = Math.floor(lx)
			const iy = Math.floor(ly)
			const isErase = e.ctrlKey || e.metaKey
			const [cr, cg, cb] = hexToRgb(brushColor)
			const colorTuple: [number, number, number, number] = isErase
				? [0, 0, 0, 0]
				: [cr, cg, cb, 255]
			const frameW = targetLayer.pixelSpec?.frameW ?? null

			stampPixelBrush(buf, ix, iy, colorTuple, pixelPencilSize, pixelMirrorX, frameW)
			const flushBuf = new Uint8ClampedArray(buf.data.length)
			flushBuf.set(buf.data)
			pCtx.putImageData(new ImageData(flushBuf, buf.width, buf.height), 0, 0)

			if (!pointerDownActiveRef.current) {
				draftRef.current.liveRasterOverride = null
				updateLayer(
					targetLayer.id,
					{ srcDataUrl: pCanvas.toDataURL('image/png') },
					true,
					'Pixel Pencil'
				)
				pushSceneToCompositor()
				drawOverlay()
				return
			}

			draftRef.current.liveRasterOverride = { layerId: targetLayer.id, canvas: pCanvas }
			dragStateRef.current = {
				kind: 'pixel-pencil',
				layerId: targetLayer.id,
				canvas: pCanvas,
				buf,
				snapshot,
				rawPoints: [[ix, iy]],
				colorTuple,
				frameW
			}
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		// Local $0 Photographic Retouch Tools: Spot Heal & Clone Stamp (J), Dodge / Burn / Sponge (O)
		if (activeTool === 'heal' || activeTool === 'tone-brush') {
			if (activeTool === 'heal' && healMode === 'clone' && e.altKey) {
				setRetouchOptions({ cloneSourcePt: { x: ax, y: ay } })
				showToast(`Clone source set (${Math.round(ax)}, ${Math.round(ay)})`, 'info')
				pointerDownActiveRef.current = false
				drawOverlay()
				return
			}
			if (!selLayer) return
			if (selLayer.locked) {
				showToast(`"${selLayer.name}" is locked`, 'info')
				return
			}
			if (activeTool === 'heal' && healMode === 'clone' && !cloneSourcePt) {
				showToast('Alt+Click on the photo first to set Clone Stamp source', 'info')
				pointerDownActiveRef.current = false
				return
			}

			let targetLayer: Layer | null = selLayer
			if (targetLayer.kind !== 'raster') {
				const origName = targetLayer.name
				targetLayer = await rasterizeLayer(targetLayer.id, false)
				if (targetLayer) {
					showToast(`Rasterized "${origName}" · Ctrl+Z to undo`, 'info')
				}
			}
			if (!targetLayer || !targetLayer.srcDataUrl) return

			const buf = await decodeDataUrlToRgba(targetLayer.srcDataUrl)
			const sourceSnapshot: RgbaBuffer = {
				width: buf.width,
				height: buf.height,
				data: new Uint8ClampedArray(buf.data)
			}
			const rCanvas = document.createElement('canvas')
			rCanvas.width = buf.width
			rCanvas.height = buf.height
			const rCtx = rCanvas.getContext('2d')!

			const { lx, ly } = artToLayerPx(targetLayer, ax, ay)
			const compRadius = Math.max(
				1.5,
				compensateLayerBrushSize(brushSize, targetLayer.scaleX, targetLayer.scaleY) * 0.5
			)
			let cloneOffX = 0
			let cloneOffY = 0
			if (activeTool === 'heal' && healMode === 'clone' && cloneSourcePt) {
				const srcLocal = artToLayerPx(targetLayer, cloneSourcePt.x, cloneSourcePt.y)
				cloneOffX = srcLocal.lx - lx
				cloneOffY = srcLocal.ly - ly
			}

			if (activeTool === 'heal') {
				if (healMode === 'clone') {
					applyCloneStampDab(
						buf,
						sourceSnapshot,
						lx,
						ly,
						lx + cloneOffX,
						ly + cloneOffY,
						compRadius,
						brushHardness,
						brushOpacity
					)
				} else {
					applySpotHealDab(buf, lx, ly, compRadius, brushHardness)
				}
			} else {
				applyToneBrushDab(
					buf,
					lx,
					ly,
					compRadius,
					toneBrushMode,
					toneBrushRange,
					toneBrushStrength,
					brushHardness,
					spongeSaturate
				)
			}

			const flushCopy = new Uint8ClampedArray(buf.data.length)
			flushCopy.set(buf.data)
			rCtx.putImageData(new ImageData(flushCopy, buf.width, buf.height), 0, 0)

			if (!pointerDownActiveRef.current) {
				draftRef.current.liveRasterOverride = null
				const opLabel =
					activeTool === 'heal'
						? healMode === 'clone'
							? 'Clone Stamp'
							: 'Spot Heal'
						: 'Dodge & Burn'
				updateLayer(targetLayer.id, { srcDataUrl: rCanvas.toDataURL('image/png') }, true, opLabel)
				pushSceneToCompositor()
				drawOverlay()
				return
			}

			draftRef.current.liveRasterOverride = { layerId: targetLayer.id, canvas: rCanvas }
			dragStateRef.current = {
				kind: 'retouch',
				tool: activeTool,
				layerId: targetLayer.id,
				canvas: rCanvas,
				buf,
				sourceSnapshot,
				lastLx: lx,
				lastLy: ly,
				cloneOffX,
				cloneOffY,
				hasCloneSource: Boolean(cloneSourcePt)
			}
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (activeTool === 'eraser') {
			if (!selLayer) return
			if (selLayer.locked) {
				showToast(`"${selLayer.name}" is locked`, 'info')
				return
			}
			const useMaskEraser =
				eraserMode === 'mask' || (layerEditTarget === 'mask' && Boolean(selLayer.maskDataUrl))

			if (useMaskEraser) {
				const eng = maskEngineRef.current!
				eng.resize(selLayer.width, selLayer.height, false)
				if (selLayer.maskDataUrl) {
					await eng.loadMaskDataUrl(selLayer.maskDataUrl)
				}
				let nextMaskMode = selLayer.maskMode ?? 'opacity'
				if (
					!selLayer.maskDataUrl ||
					!selLayer.maskMode ||
					(selLayer.maskMode === 'ai-edit' && eng.isMaskBlank())
				) {
					eng.fillWhite()
					nextMaskMode = 'opacity'
				}
				if (selLayer.maskMode !== nextMaskMode) {
					updateLayer(selLayer.id, { maskMode: nextMaskMode })
				}
				setLayerEditTarget('mask', selLayer.id)

				const { lx, ly } = artToLayerPx(selLayer, ax, ay)
				const pScale = resolvePressureScale(e.pressure, e.pointerType)
				const maskEraseOpts = {
					size: compensateLayerBrushSize(brushSize * pScale, selLayer.scaleX, selLayer.scaleY),
					hardness: brushHardness,
					opacity: brushOpacity,
					flow: brushFlow,
					smoothing: brushSmoothing,
					spacing: brushSpacing,
					color: '#ffffff',
					erase: true,
					eraseToBlack: true,
					preset: brushPreset,
					symmetry: symmetryMode,
					wrapMode: canvasWrapMode
				}
				const anchor = lastStrokeAnchorRef.current
				if (
					e.shiftKey &&
					anchor &&
					anchor.layerId === selLayer.id &&
					anchor.mode === 'erase-mask'
				) {
					eng.beginLineStroke(anchor.lx, anchor.ly, lx, ly, maskEraseOpts)
				} else {
					eng.beginStroke(lx, ly, maskEraseOpts)
				}
				lastStrokeAnchorRef.current = { layerId: selLayer.id, mode: 'erase-mask', lx, ly }

				if (!pointerDownActiveRef.current) {
					eng.endStroke()
					draftRef.current.liveMaskOverride = null
					updateLayer(
						selLayer.id,
						{ maskDataUrl: eng.exportDataUrl(), maskMode: nextMaskMode },
						true,
						'Erase Mask'
					)
					setLayerEditTarget('mask', selLayer.id)
					pushSceneToCompositor()
					drawOverlay()
					return
				}

				draftRef.current.liveMaskOverride = { layerId: selLayer.id, canvas: eng.canvas }
				dragStateRef.current = {
					kind: 'paint',
					mode: 'erase-mask',
					layerId: selLayer.id,
					maskColor: '#ffffff',
					useBrushPreset: true
				}
				pushSceneToCompositor()
				drawOverlay()
				return
			}

			// Destructive destination-out Pixel Alpha Eraser
			let targetLayer: Layer | null = selLayer
			if (targetLayer.kind !== 'raster') {
				const origName = targetLayer.name
				targetLayer = await rasterizeLayer(targetLayer.id, false)
				if (targetLayer) {
					showToast(`Rasterized "${origName}" · Ctrl+Z to undo`, 'info')
				}
			}
			if (!targetLayer) return

			const peng = paintEngineRef.current!
			peng.resize(targetLayer.width, targetLayer.height, false)
			if (targetLayer.srcDataUrl) {
				await peng.loadDataUrl(targetLayer.srcDataUrl)
			} else {
				peng.clearTransparent()
			}
			const clipCanvas = activeSelection
				? await renderSelectionAlphaCanvasAsync(
						targetLayer.width,
						targetLayer.height,
						activeSelection,
						targetLayer
					)
				: null
			peng.attachSelectionMask(clipCanvas)

			const { lx, ly } = artToLayerPx(targetLayer, ax, ay)
			const pScale = resolvePressureScale(e.pressure, e.pointerType)
			const erasePixelOpts = {
				size: compensateLayerBrushSize(brushSize * pScale, targetLayer.scaleX, targetLayer.scaleY),
				hardness: brushHardness,
				opacity: brushOpacity,
				flow: brushFlow,
				smoothing: brushSmoothing,
				spacing: brushSpacing,
				color: '#000000',
				erase: true,
				eraseToBlack: false,
				preset: brushPreset,
				symmetry: symmetryMode,
				wrapMode: canvasWrapMode
			}
			const anchor = lastStrokeAnchorRef.current
			if (
				e.shiftKey &&
				anchor &&
				anchor.layerId === targetLayer.id &&
				anchor.mode === 'erase-pixel'
			) {
				peng.beginLineStroke(anchor.lx, anchor.ly, lx, ly, erasePixelOpts)
			} else {
				peng.beginStroke(lx, ly, erasePixelOpts)
			}
			lastStrokeAnchorRef.current = { layerId: targetLayer.id, mode: 'erase-pixel', lx, ly }

			if (!pointerDownActiveRef.current) {
				peng.endStroke()
				peng.attachSelectionMask(null)
				draftRef.current.liveRasterOverride = null
				updateLayer(targetLayer.id, { srcDataUrl: peng.exportDataUrl() }, true, 'Erase Pixels')
				pushSceneToCompositor()
				drawOverlay()
				return
			}

			draftRef.current.liveRasterOverride = { layerId: targetLayer.id, canvas: peng.canvas }
			dragStateRef.current = {
				kind: 'paint',
				mode: 'erase-pixel',
				layerId: targetLayer.id
			}
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (activeTool === 'paint') {
			if (e.altKey) {
				const hex = compositorRef.current?.samplePixelHex(sx, sy)
				if (hex) {
					if (layerEditTarget === 'mask' && selLayer?.maskDataUrl) {
						const gHex = colorHexToMaskGray(hex)
						setBrush({ maskColor: gHex })
						setEyedropperHex(gHex)
						showToast(`Sampled mask gray ${gHex}`, 'info')
					} else {
						setBrush({ color: hex })
						setEyedropperHex(hex)
						showToast(`Sampled ${hex}`, 'info')
					}
				}
				return
			}

			// Target Mode 1: Dedicated AI Inpaint Mask (paints white on black 'ai-edit' mask)
			if (brushTargetMode === 'ai-mask' && selLayer) {
				if (selLayer.locked) {
					showToast(`"${selLayer.name}" is locked`, 'info')
					return
				}
				const eng = maskEngineRef.current!
				eng.resize(selLayer.width, selLayer.height, false)
				if (selLayer.maskDataUrl && selLayer.maskMode === 'ai-edit') {
					await eng.loadMaskDataUrl(selLayer.maskDataUrl)
				} else {
					eng.fillBlack()
				}
				if (selLayer.maskMode !== 'ai-edit') {
					updateLayer(selLayer.id, { maskMode: 'ai-edit' })
				}
				setLayerEditTarget('mask', selLayer.id)

				const { lx, ly } = artToLayerPx(selLayer, ax, ay)
				const pScale = resolvePressureScale(e.pressure, e.pointerType)
				const aiMaskOpts = {
					size: compensateLayerBrushSize(brushSize * pScale, selLayer.scaleX, selLayer.scaleY),
					hardness: brushHardness,
					opacity: brushOpacity,
					flow: brushFlow,
					smoothing: brushSmoothing,
					spacing: brushSpacing,
					color: '#ffffff',
					preset: brushPreset,
					symmetry: symmetryMode,
					wrapMode: canvasWrapMode
				}
				const anchor = lastStrokeAnchorRef.current
				if (e.shiftKey && anchor && anchor.layerId === selLayer.id && anchor.mode === 'mask') {
					eng.beginLineStroke(anchor.lx, anchor.ly, lx, ly, aiMaskOpts)
				} else {
					eng.beginStroke(lx, ly, aiMaskOpts)
				}
				lastStrokeAnchorRef.current = { layerId: selLayer.id, mode: 'mask', lx, ly }
				if (!pointerDownActiveRef.current) {
					eng.endStroke()
					draftRef.current.liveMaskOverride = null
					updateLayer(
						selLayer.id,
						{ maskDataUrl: eng.exportDataUrl(), maskMode: 'ai-edit' },
						true,
						'Paint AI Mask'
					)
					pushSceneToCompositor()
					drawOverlay()
					return
				}
				draftRef.current.liveMaskOverride = { layerId: selLayer.id, canvas: eng.canvas }
				dragStateRef.current = {
					kind: 'paint',
					mode: 'mask',
					layerId: selLayer.id,
					maskColor: '#ffffff',
					useBrushPreset: true
				}
				pushSceneToCompositor()
				drawOverlay()
				return
			}

			// Target Mode 2: Photoshop-style mask targeting (when layer mask thumbnail is active)
			if (layerEditTarget === 'mask' && selLayer?.maskDataUrl) {
				if (selLayer.locked) {
					showToast(`"${selLayer.name}" is locked`, 'info')
					return
				}
				if (selLayer.maskDisabled) {
					showToast('Mask is disabled — Shift+Click mask thumbnail to preview', 'info')
				}
				const eng = maskEngineRef.current!
				eng.resize(selLayer.width, selLayer.height, false)
				await eng.loadMaskDataUrl(selLayer.maskDataUrl)
				const strokeMaskColor = colorHexToMaskGray(maskBrushColor)
				const { lx, ly } = artToLayerPx(selLayer, ax, ay)
				const pScale = resolvePressureScale(e.pressure, e.pointerType)
				const paintMaskOpts = {
					size: compensateLayerBrushSize(brushSize * pScale, selLayer.scaleX, selLayer.scaleY),
					hardness: brushHardness,
					opacity: brushOpacity,
					flow: brushFlow,
					smoothing: brushSmoothing,
					spacing: brushSpacing,
					color: strokeMaskColor,
					preset: brushPreset,
					symmetry: symmetryMode,
					wrapMode: canvasWrapMode
				}
				const anchor = lastStrokeAnchorRef.current
				if (e.shiftKey && anchor && anchor.layerId === selLayer.id && anchor.mode === 'mask') {
					eng.beginLineStroke(anchor.lx, anchor.ly, lx, ly, paintMaskOpts)
				} else {
					eng.beginStroke(lx, ly, paintMaskOpts)
				}
				lastStrokeAnchorRef.current = { layerId: selLayer.id, mode: 'mask', lx, ly }
				if (!pointerDownActiveRef.current) {
					eng.endStroke()
					draftRef.current.liveMaskOverride = null
					updateLayer(selLayer.id, { maskDataUrl: eng.exportDataUrl() }, true, 'Paint Layer Mask')
					pushSceneToCompositor()
					drawOverlay()
					return
				}
				draftRef.current.liveMaskOverride = { layerId: selLayer.id, canvas: eng.canvas }
				dragStateRef.current = {
					kind: 'paint',
					mode: 'mask',
					layerId: selLayer.id,
					maskColor: strokeMaskColor,
					useBrushPreset: true
				}
				pushSceneToCompositor()
				drawOverlay()
				return
			}

			// Target Mode 3: Layer pixel content (including non-exporting AI Guide layers)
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
			const clipCanvas = activeSelection
				? await renderSelectionAlphaCanvasAsync(
						targetLayer.width,
						targetLayer.height,
						activeSelection,
						targetLayer
					)
				: null
			peng.attachSelectionMask(clipCanvas)

			const { lx, ly } = artToLayerPx(targetLayer, ax, ay)
			const pScale = resolvePressureScale(e.pressure, e.pointerType)
			const colorStrokeOpts = {
				size: compensateLayerBrushSize(brushSize * pScale, targetLayer.scaleX, targetLayer.scaleY),
				hardness: brushHardness,
				opacity: brushOpacity,
				flow: brushFlow,
				smoothing: brushSmoothing,
				spacing: brushSpacing,
				color: brushColor,
				preset: brushPreset,
				symmetry: symmetryMode,
				alphaLock: targetLayer.alphaLock,
				wrapMode: canvasWrapMode
			}
			const anchor = lastStrokeAnchorRef.current
			if (e.shiftKey && anchor && anchor.layerId === targetLayer.id && anchor.mode === 'color') {
				peng.beginLineStroke(anchor.lx, anchor.ly, lx, ly, colorStrokeOpts)
			} else {
				peng.beginStroke(lx, ly, colorStrokeOpts)
			}
			lastStrokeAnchorRef.current = { layerId: targetLayer.id, mode: 'color', lx, ly }

			if (!pointerDownActiveRef.current) {
				peng.endStroke()
				peng.attachSelectionMask(null)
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
				activeTool === 'paint' ||
				activeTool === 'eraser' ||
				activeTool === 'pixel-pencil' ||
				activeTool === 'heal' ||
				activeTool === 'tone-brush'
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

			if (
				isSelectionToolId(activeTool) &&
				(marqueeShape === 'poly-lasso' || marqueeShape === 'magnetic-lasso') &&
				d.polyDraft
			) {
				const isMagnetic = marqueeShape === 'magnetic-lasso'
				const pts = d.polyDraft.points
				const last = pts[pts.length - 1]
				const rawCursor =
					e.shiftKey && last ? snapSegmentAngle45(last, { x: ax, y: ay }) : { x: ax, y: ay }
				const nextCursor = isMagnetic ? snapMagneticArtPoint(rawCursor.x, rawCursor.y) : rawCursor
				let nearStart = false
				if (pts.length >= 3) {
					const startSx = camRef.current.panX + pts[0]!.x * camRef.current.zoom
					const startSy = camRef.current.panY + pts[0]!.y * camRef.current.zoom
					nearStart = Math.hypot(sx - startSx, sy - startSy) <= 11
				}
				d.polyDraft.cursor = nextCursor
				d.polyDraft.nearStart = nearStart
				d.hudText = nearStart
					? 'Click to close loop'
					: `${isMagnetic ? 'Magnetic' : 'Poly'} · ${pts.length} pts`
			}

			if (activeTool === 'pen' && d.penDraft) {
				const nodes = d.penDraft.nodes
				const last = nodes[nodes.length - 1]
				const nextCursor =
					e.shiftKey && last
						? snapSegmentAngle45({ x: last.x, y: last.y }, { x: ax, y: ay })
						: { x: ax, y: ay }
				let nearStart = false
				if (nodes.length >= 2) {
					const startSx = camRef.current.panX + nodes[0]!.x * camRef.current.zoom
					const startSy = camRef.current.panY + nodes[0]!.y * camRef.current.zoom
					nearStart = Math.hypot(sx - startSx, sy - startSy) <= 11
				}
				d.penDraft.cursor = nextCursor
				d.penDraft.nearStart = nearStart
				d.hudText = nearStart ? 'Click to close path' : `Pen · ${nodes.length} pts`
			}

			d.vectorSegmentHover = null
			if ((activeTool === 'pen' && !d.penDraft) || activeTool === 'direct-select') {
				const vecSel = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
				if (vecSel && vecSel.kind === 'svg' && vecSel.shapeSpec && !vecSel.locked) {
					const basePath = vecSel.shapeSpec.path ?? convertShapeSpecToPath(vecSel.shapeSpec)
					const { lx, ly } = artToLayerPx(vecSel, ax, ay)
					const minScale = Math.max(
						0.1,
						Math.min(Math.abs(vecSel.scaleX || 1), Math.abs(vecSel.scaleY || 1))
					)
					const tol = 10 / Math.max(0.1, camRef.current.zoom * minScale)
					const visHandles = collectVisibleHandleNodeIds(basePath, selectedNodeIds)
					const hit = hitTestVectorPath(basePath, lx, ly, tol, visHandles)
					if (hit) {
						if (activeTool === 'direct-select') {
							if (hit.kind === 'handle' || hit.kind === 'anchor') {
								const node = basePath.subPaths
									.find((s) => s.id === hit.subPathId)
									?.nodes.find((n) => n.id === hit.nodeId)
								if (node) {
									const ptX =
										hit.kind === 'handle'
											? node.x + (hit.which === 'out' ? node.outX : node.inX)
											: node.x
									const ptY =
										hit.kind === 'handle'
											? node.y + (hit.which === 'out' ? node.outY : node.inY)
											: node.y
									const art = layerPxToArt(vecSel, ptX, ptY)
									d.vectorSegmentHover = { ax: art.ax, ay: art.ay, kind: hit.kind }
								}
							} else if (hit.kind === 'segment') {
								const art = layerPxToArt(vecSel, hit.x, hit.y)
								d.vectorSegmentHover = { ax: art.ax, ay: art.ay, kind: 'segment' }
							}
						} else if (penMode === 'add-anchor' && hit.kind === 'segment') {
							const art = layerPxToArt(vecSel, hit.x, hit.y)
							d.vectorSegmentHover = { ax: art.ax, ay: art.ay, kind: 'add' }
						} else if (
							(penMode === 'delete-anchor' || penMode === 'convert-anchor') &&
							(hit.kind === 'anchor' || (penMode === 'convert-anchor' && hit.kind === 'handle'))
						) {
							const node = basePath.subPaths
								.find((s) => s.id === hit.subPathId)
								?.nodes.find((n) => n.id === hit.nodeId)
							if (node) {
								const ptX =
									hit.kind === 'handle'
										? node.x + (hit.which === 'out' ? node.outX : node.inX)
										: node.x
								const ptY =
									hit.kind === 'handle'
										? node.y + (hit.which === 'out' ? node.outY : node.inY)
										: node.y
								const art = layerPxToArt(vecSel, ptX, ptY)
								d.vectorSegmentHover = {
									ax: art.ax,
									ay: art.ay,
									kind:
										penMode === 'delete-anchor'
											? 'delete'
											: hit.kind === 'handle'
												? 'handle'
												: 'convert'
								}
							}
						} else if (hit.kind === 'handle' || hit.kind === 'anchor') {
							const node = basePath.subPaths
								.find((s) => s.id === hit.subPathId)
								?.nodes.find((n) => n.id === hit.nodeId)
							if (node) {
								const ptX =
									hit.kind === 'handle'
										? node.x + (hit.which === 'out' ? node.outX : node.inX)
										: node.x
								const ptY =
									hit.kind === 'handle'
										? node.y + (hit.which === 'out' ? node.outY : node.inY)
										: node.y
								const art = layerPxToArt(vecSel, ptX, ptY)
								d.vectorSegmentHover = { ax: art.ax, ay: art.ay, kind: hit.kind }
							}
						} else if (hit.kind === 'segment' && (e.altKey || e.ctrlKey || e.metaKey)) {
							const art = layerPxToArt(vecSel, hit.x, hit.y)
							d.vectorSegmentHover = {
								ax: art.ax,
								ay: art.ay,
								kind: e.altKey ? 'add' : 'segment'
							}
						}
					}
				}
			}

			if (isSelectionToolId(activeTool) && marqueeShape === 'smart-object') {
				const sh = smartHoverRef.current
				const inBounds = ax >= 0 && ay >= 0 && ax <= activeDoc.width && ay <= activeDoc.height
				if (!inBounds || useStudioStore.getState().smartSelectBusy) {
					d.smartHoverSelection = null
				} else if (sh.encodedKey && !sh.inFlight && now - sh.lastRunMs > 90) {
					sh.inFlight = true
					sh.lastRunMs = now
					const key = sh.encodedKey
					const bx = Math.max(0, Math.min(sh.bufW - 1, ax / sh.scaleX))
					const by = Math.max(0, Math.min(sh.bufH - 1, ay / sh.scaleY))
					const docW = activeDoc.width
					const docH = activeDoc.height
					void decodeSmartObjectInWorker(key, [[bx, by]], [1])
						.then((res) => {
							const curSt = useStudioStore.getState()
							if (
								!isSelectionToolId(curSt.activeTool) ||
								curSt.marqueeShape !== 'smart-object' ||
								dragStateRef.current ||
								smartHoverRef.current.encodedKey !== key
							) {
								return
							}
							draftRef.current.smartHoverSelection = buildRasterSelectionFromAlpha(
								res.alpha,
								res.width,
								res.height,
								docW,
								docH
							)
							drawOverlay()
						})
						.catch(() => {
							// Keep hover silent if worker cache was invalidated
						})
						.finally(() => {
							smartHoverRef.current.inFlight = false
						})
				}
			}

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
		if (drag.kind === 'brush-resize') {
			const dx = e.clientX - drag.startClientX
			const dy = e.clientY - drag.startClientY
			const minSz = drag.target === 'smart-brush' ? 4 : 1
			const next = computeAltDragBrushPatch(
				drag.startSize,
				drag.startHardness,
				dx,
				dy,
				drag.maxSize,
				minSz
			)
			if (drag.target === 'smart-brush') {
				setSmartSelectOptions({ brushSize: next.size })
			} else {
				setBrush({ size: next.size, hardness: next.hardness })
			}
			d.brushResizePreview = {
				sx: drag.anchorSx,
				sy: drag.anchorSy,
				size: next.size,
				hardness: next.hardness,
				color: drag.color,
				isSmartBrush: drag.target === 'smart-brush'
			}
			d.hudText =
				drag.target === 'smart-brush'
					? `${next.size} px`
					: `${next.size} px · ${Math.round(next.hardness * 100)}% Hard`
			drawOverlay()
			return
		}

		if (drag.kind === 'pan') {
			userAdjustedCamRef.current = true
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
			const res = computeLayerMoveDrag({
				items: drag.items,
				primaryLayer: layer,
				allLayers: activeDoc.layers,
				rawDx: Math.round(ax - drag.startX),
				rawDy: Math.round(ay - drag.startY),
				docWidth: activeDoc.width,
				docHeight: activeDoc.height,
				guides: activeDoc.guides ?? [],
				zoom: camRef.current.zoom,
				altKey: e.altKey,
				snapEnabled: useStudioStore.getState().snapEnabled
			})
			if (res.moved) drag.moved = true
			d.snapX = res.snapX
			d.snapY = res.snapY
			d.smartGuides = res.smartGuides
			d.spacingGuides = res.spacingGuides
			Object.assign(d.layerPatch, res.patches)
			d.hudText = res.hudText
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (drag.kind === 'marquee') {
			d.marquee = { x0: drag.startAx, y0: drag.startAy, x1: ax, y1: ay }
			drawOverlay()
			return
		}

		if (drag.kind === 'smart-brush') {
			const coalesced =
				typeof e.nativeEvent.getCoalescedEvents === 'function'
					? e.nativeEvent.getCoalescedEvents()
					: []
			const rawEvents = coalesced.length > 0 ? coalesced : [e.nativeEvent]
			const minStep = Math.max(2, smartBrushSize * 0.16)
			for (const ev of rawEvents) {
				const mapped = screenToArt(ev.clientX, ev.clientY)
				const last = drag.points[drag.points.length - 1]
				if (!last || Math.hypot(mapped.ax - last.x, mapped.ay - last.y) >= minStep) {
					drag.points.push({ x: mapped.ax, y: mapped.ay })
				}
			}
			d.smartBrushPts = drag.points
			drawOverlay()
			return
		}

		if (drag.kind === 'smart-object-box') {
			const dragThresh = 8 / Math.max(0.25, camRef.current.zoom)
			if (drag.dragged || Math.hypot(ax - drag.startAx, ay - drag.startAy) >= dragThresh) {
				drag.dragged = true
				d.smartObjectBox = { x0: drag.startAx, y0: drag.startAy, x1: ax, y1: ay }
				const bw = Math.round(Math.abs(ax - drag.startAx))
				const bh = Math.round(Math.abs(ay - drag.startAy))
				d.hudText = `Object Box · ${bw} × ${bh} px`
				drawOverlay()
			}
			return
		}

		if (drag.kind === 'poly-lasso-seg') {
			const pd = d.polyDraft
			if (!pd) return
			const isMagnetic = marqueeShape === 'magnetic-lasso'
			const dragThresh = 5 / Math.max(0.25, camRef.current.zoom)
			if (drag.dragged || Math.hypot(ax - drag.startAx, ay - drag.startAy) >= dragThresh) {
				drag.dragged = true
				const coalesced =
					typeof e.nativeEvent.getCoalescedEvents === 'function'
						? e.nativeEvent.getCoalescedEvents()
						: []
				const rawEvents = coalesced.length > 0 ? coalesced : [e.nativeEvent]
				const minStep = isMagnetic
					? Math.max(4, 7 / Math.max(0.35, camRef.current.zoom))
					: 1.4 / Math.max(0.25, camRef.current.zoom)
				for (const ev of rawEvents) {
					const mapped = screenToArt(ev.clientX, ev.clientY)
					const last = pd.points[pd.points.length - 1]
					if (!last || Math.hypot(mapped.ax - last.x, mapped.ay - last.y) >= minStep) {
						const pt = isMagnetic
							? snapMagneticArtPoint(mapped.ax, mapped.ay)
							: { x: mapped.ax, y: mapped.ay }
						pd.points.push(pt)
					}
				}
				let nearStart = false
				if (pd.points.length >= 5) {
					const startSx = camRef.current.panX + pd.points[0]!.x * camRef.current.zoom
					const startSy = camRef.current.panY + pd.points[0]!.y * camRef.current.zoom
					nearStart = Math.hypot(sx - startSx, sy - startSy) <= 11
				}
				pd.cursor = isMagnetic ? snapMagneticArtPoint(ax, ay) : { x: ax, y: ay }
				pd.nearStart = nearStart
				d.hudText = nearStart
					? 'Release to close loop'
					: `${isMagnetic ? 'Magnetic' : 'Poly'} · ${pd.points.length} pts`
				drawOverlay()
			}
			return
		}

		if (drag.kind === 'pen-new-node') {
			const pd = d.penDraft
			const node = pd?.nodes[drag.nodeIndex]
			if (!pd || !node) return
			const target = e.shiftKey
				? snapSegmentAngle45({ x: drag.startAx, y: drag.startAy }, { x: ax, y: ay })
				: { x: ax, y: ay }
			const dx = target.x - drag.startAx
			const dy = target.y - drag.startAy
			if (Math.hypot(dx, dy) >= 2 / Math.max(0.25, camRef.current.zoom)) {
				node.outX = dx
				node.outY = dy
				if (e.altKey) {
					node.kind = 'corner'
				} else {
					node.kind = 'symmetric'
					node.inX = -dx
					node.inY = -dy
				}
				pd.cursor = { x: target.x, y: target.y }
				d.hudText = `Handle · ${Math.round(Math.hypot(dx, dy))} px`
				drawOverlay()
			}
			return
		}

		if (drag.kind === 'vector-node-move') {
			const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
			if (!layer || !layer.shapeSpec) return
			const { lx, ly } = artToLayerPx(layer, ax, ay)
			let dlx = lx - drag.startLx
			let dly = ly - drag.startLy
			if (e.shiftKey) {
				if (Math.abs(dlx) >= Math.abs(dly)) dly = 0
				else dlx = 0
			}
			if (Math.hypot(dlx, dly) >= 0.4) drag.moved = true
			const nextPath: VectorPathSpec = {
				...drag.basePath,
				subPaths: drag.basePath.subPaths.map((sub) => ({
					...sub,
					nodes: sub.nodes.map((node) => {
						const orig = drag.origPositions[node.id]
						if (!orig) return node
						return { ...node, x: orig.x + dlx, y: orig.y + dly }
					})
				}))
			}
			const nextSpec = { ...layer.shapeSpec, kind: 'path' as const, path: nextPath }
			d.layerPatch[layer.id] = {
				shapeSpec: nextSpec,
				srcDataUrl: buildVectorShapeSvgDataUrl(nextSpec)
			}
			d.hudText = `Δ ${Math.round(dlx)}, ${Math.round(dly)} px`
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (drag.kind === 'vector-handle-drag') {
			const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
			if (!layer || !layer.shapeSpec) return
			const { lx, ly } = artToLayerPx(layer, ax, ay)
			let handleLen = 0
			let handleDeg = 0
			const nextPath: VectorPathSpec = {
				...drag.basePath,
				subPaths: drag.basePath.subPaths.map((sub) => {
					if (sub.id !== drag.subPathId) return sub
					return {
						...sub,
						nodes: sub.nodes.map((node) => {
							if (node.id !== drag.nodeId) return node
							let targetX = lx
							let targetY = ly
							if (e.shiftKey) {
								const snapped = snapSegmentAngle45({ x: node.x, y: node.y }, { x: lx, y: ly })
								targetX = snapped.x
								targetY = snapped.y
							}
							const rx = targetX - node.x
							const ry = targetY - node.y
							handleLen = Math.hypot(rx, ry)
							handleDeg = Math.round((Math.atan2(ry, rx) * 180) / Math.PI)
							if (handleLen >= 2.5 / Math.max(0.25, camRef.current.zoom)) {
								drag.moved = true
							}
							if (drag.pullFromAnchor) {
								if (!drag.moved) return node
								return {
									...node,
									kind: 'symmetric',
									outX: rx,
									outY: ry,
									inX: -rx,
									inY: -ry
								}
							}
							drag.moved = true
							return applyAnchorHandleDrag(node, drag.which, rx, ry, e.altKey)
						})
					}
				})
			}
			const nextSpec = { ...layer.shapeSpec, kind: 'path' as const, path: nextPath }
			d.layerPatch[layer.id] = {
				shapeSpec: nextSpec,
				srcDataUrl: buildVectorShapeSvgDataUrl(nextSpec)
			}
			d.hudText = `${drag.which === 'in' ? 'In' : 'Out'} · ${Math.round(handleLen)} px · ${handleDeg}°`
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (drag.kind === 'vector-segment-bend') {
			const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
			if (!layer || !layer.shapeSpec) return
			const { lx, ly } = artToLayerPx(layer, ax, ay)
			const dlx = lx - drag.startLx
			const dly = ly - drag.startLy
			if (Math.hypot(dlx, dly) >= 0.6) drag.moved = true
			const nextPath: VectorPathSpec = {
				...drag.basePath,
				subPaths: drag.basePath.subPaths.map((sub) => {
					if (sub.id !== drag.subPathId || sub.nodes.length < 2) return sub
					const nextIdx = (drag.segIndex + 1) % sub.nodes.length
					const a = sub.nodes[drag.segIndex]!
					const b = sub.nodes[nextIdx]!
					const bent = bendCubicSegment(a, b, drag.t, dlx, dly)
					const nextNodes = [...sub.nodes]
					nextNodes[drag.segIndex] = bent.a
					nextNodes[nextIdx] = bent.b
					return { ...sub, nodes: nextNodes }
				})
			}
			const nextSpec = { ...layer.shapeSpec, kind: 'path' as const, path: nextPath }
			d.layerPatch[layer.id] = {
				shapeSpec: nextSpec,
				srcDataUrl: buildVectorShapeSvgDataUrl(nextSpec)
			}
			d.hudText = `Bend · ${Math.round(dlx)}, ${Math.round(dly)} px`
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (drag.kind === 'vector-node-marquee') {
			d.nodeMarquee = { x0: drag.startAx, y0: drag.startAy, x1: ax, y1: ay }
			drawOverlay()
			return
		}

		if (drag.kind === 'pixel-marquee') {
			if (drag.points) {
				const coalesced =
					typeof e.nativeEvent.getCoalescedEvents === 'function'
						? e.nativeEvent.getCoalescedEvents()
						: []
				const rawEvents = coalesced.length > 0 ? coalesced : [e.nativeEvent]
				const minStep = 1.25 / Math.max(0.25, camRef.current.zoom)
				for (const ev of rawEvents) {
					const mapped = screenToArt(ev.clientX, ev.clientY)
					const last = drag.points[drag.points.length - 1]
					if (!last || Math.hypot(mapped.ax - last.x, mapped.ay - last.y) >= minStep) {
						drag.points.push({ x: mapped.ax, y: mapped.ay })
					}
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
					x: Math.floor(minX),
					y: Math.floor(minY),
					width: Math.max(1, Math.ceil(maxX) - Math.floor(minX)),
					height: Math.max(1, Math.ceil(maxY) - Math.floor(minY)),
					points: drag.points,
					smoothed: lassoSmoothing > 0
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
			const res = computeCropDrag({
				origRect: drag.origRect,
				handle: drag.handle,
				newDraw: Boolean(drag.newDraw),
				startAx: drag.startAx,
				startAy: drag.startAy,
				ax,
				ay,
				cropAspect,
				shiftKey: e.shiftKey
			})
			d.draftCrop = res.draftCrop
			d.hudText = res.hudText
			drawOverlay()
			return
		}

		if (drag.kind === 'resize') {
			const res = computeLayerResizeDrag({
				origLayer: drag.origLayer,
				allLayers: activeDoc.layers,
				handle: drag.handle,
				ax,
				ay,
				startAx: drag.startAx,
				startAy: drag.startAy,
				docWidth: activeDoc.width,
				docHeight: activeDoc.height,
				guides: activeDoc.guides ?? [],
				zoom: camRef.current.zoom,
				shiftKey: e.shiftKey,
				altKey: e.altKey,
				snapEnabled: useStudioStore.getState().snapEnabled
			})
			d.layerPatch[drag.layerId] = res.patch
			d.smartGuides = res.smartGuides
			d.spacingGuides = []
			d.hudText = res.hudText
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (drag.kind === 'rotate') {
			const res = computeLayerRotateDrag({
				origRot: drag.origRot,
				cx: drag.cx,
				cy: drag.cy,
				startAngle: drag.startAngle,
				ax,
				ay,
				shiftKey: e.shiftKey
			})
			d.layerPatch[drag.layerId] = { rotation: res.rotation }
			d.hudText = res.hudText
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		if (drag.kind === 'gradient') {
			const end = e.shiftKey
				? snapGradientEnd45(drag.startAx, drag.startAy, ax, ay)
				: { x: ax, y: ay }
			d.draftGradient = {
				x0: drag.startAx,
				y0: drag.startAy,
				x1: end.x,
				y1: end.y,
				kind: drag.gradKind
			}
			const dist = Math.round(Math.hypot(end.x - drag.startAx, end.y - drag.startAy))
			const angleDeg = Math.round(
				(Math.atan2(end.y - drag.startAy, end.x - drag.startAx) * 180) / Math.PI
			)
			d.hudText = `${drag.gradKind} · ${angleDeg}° · ${dist}px`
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

		if (drag.kind === 'pixel-pencil') {
			const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
			if (!layer) return
			const coalesced =
				typeof e.nativeEvent.getCoalescedEvents === 'function'
					? e.nativeEvent.getCoalescedEvents()
					: []
			const events = coalesced.length > 0 ? coalesced : [e.nativeEvent]
			let added = false
			for (const ev of events) {
				const pt = screenToArt(ev.clientX, ev.clientY)
				const { lx, ly } = artToLayerPx(layer, pt.ax, pt.ay)
				const ix = Math.floor(lx)
				const iy = Math.floor(ly)
				const prev = drag.rawPoints[drag.rawPoints.length - 1]!
				if (ix === prev[0] && iy === prev[1]) continue
				const line = bresenhamLine(prev[0], prev[1], ix, iy)
				for (let i = 1; i < line.length; i++) {
					drag.rawPoints.push(line[i]!)
					if (!(pixelPerfectMode && pixelPencilSize === 1)) {
						stampPixelBrush(
							drag.buf,
							line[i]![0],
							line[i]![1],
							drag.colorTuple,
							pixelPencilSize,
							pixelMirrorX,
							drag.frameW
						)
					}
					added = true
				}
			}
			if (added) {
				if (pixelPerfectMode && pixelPencilSize === 1) {
					drag.buf.data.set(drag.snapshot)
					const filtered = filterLCornerPixelPerfect(drag.rawPoints)
					for (const [px, py] of filtered) {
						stampPixelBrush(drag.buf, px, py, drag.colorTuple, 1, pixelMirrorX, drag.frameW)
					}
				}
				const pCtx = drag.canvas.getContext('2d')
				if (pCtx) {
					const flushCopy = new Uint8ClampedArray(drag.buf.data.length)
					flushCopy.set(drag.buf.data)
					pCtx.putImageData(new ImageData(flushCopy, drag.buf.width, drag.buf.height), 0, 0)
				}
				schedulePaintFlush(true)
			}
			return
		}

		if (drag.kind === 'retouch') {
			const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
			if (!layer) return
			const coalesced =
				typeof e.nativeEvent.getCoalescedEvents === 'function'
					? e.nativeEvent.getCoalescedEvents()
					: []
			const events = coalesced.length > 0 ? coalesced : [e.nativeEvent]
			const compRadius = Math.max(
				1.5,
				compensateLayerBrushSize(brushSize, layer.scaleX, layer.scaleY) * 0.5
			)
			const stepDist = Math.max(1.5, compRadius * (drag.tool === 'heal' ? 0.42 : 0.28))
			let touched = false
			for (const ev of events) {
				const pt = screenToArt(ev.clientX, ev.clientY)
				const { lx, ly } = artToLayerPx(layer, pt.ax, pt.ay)
				const dist = Math.hypot(lx - drag.lastLx, ly - drag.lastLy)
				if (dist < stepDist) continue
				const steps = Math.max(1, Math.floor(dist / stepDist))
				for (let s = 1; s <= steps; s++) {
					const tFrac = s / steps
					const sxPt = drag.lastLx + (lx - drag.lastLx) * tFrac
					const syPt = drag.lastLy + (ly - drag.lastLy) * tFrac
					if (drag.tool === 'heal') {
						if (healMode === 'clone') {
							applyCloneStampDab(
								drag.buf,
								drag.sourceSnapshot,
								sxPt,
								syPt,
								sxPt + drag.cloneOffX,
								syPt + drag.cloneOffY,
								compRadius,
								brushHardness,
								brushOpacity
							)
						} else {
							applySpotHealDab(drag.buf, sxPt, syPt, compRadius, brushHardness)
						}
					} else {
						applyToneBrushDab(
							drag.buf,
							sxPt,
							syPt,
							compRadius,
							toneBrushMode,
							toneBrushRange,
							toneBrushStrength,
							brushHardness,
							spongeSaturate
						)
					}
					touched = true
				}
				drag.lastLx = lx
				drag.lastLy = ly
			}
			if (touched) {
				const rCtx = drag.canvas.getContext('2d')
				if (rCtx) {
					const flushCopy = new Uint8ClampedArray(drag.buf.data.length)
					flushCopy.set(drag.buf.data)
					rCtx.putImageData(new ImageData(flushCopy, drag.buf.width, drag.buf.height), 0, 0)
				}
				schedulePaintFlush(true)
			}
			return
		}

		if (drag.kind === 'paint') {
			const coalesced =
				typeof e.nativeEvent.getCoalescedEvents === 'function'
					? e.nativeEvent.getCoalescedEvents()
					: []
			const events = coalesced.length > 0 ? coalesced : [e.nativeEvent]

			if (drag.mode === 'color' || drag.mode === 'erase-pixel') {
				const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
				const peng = paintEngineRef.current
				if (!layer || !peng) return
				const isErase = drag.mode === 'erase-pixel'
				for (const ev of events) {
					const pt = screenToArt(ev.clientX, ev.clientY)
					const { lx, ly } = artToLayerPx(layer, pt.ax, pt.ay)
					const pScale = resolvePressureScale(ev.pressure, ev.pointerType)
					peng.moveStroke(lx, ly, {
						size: compensateLayerBrushSize(brushSize * pScale, layer.scaleX, layer.scaleY),
						hardness: brushHardness,
						opacity: brushOpacity,
						flow: brushFlow,
						smoothing: brushSmoothing,
						spacing: brushSpacing,
						color: isErase ? '#000000' : brushColor,
						erase: isErase,
						eraseToBlack: false,
						preset: brushPreset,
						symmetry: symmetryMode,
						alphaLock: isErase ? false : layer.alphaLock,
						wrapMode: canvasWrapMode
					})
					lastStrokeAnchorRef.current = {
						layerId: layer.id,
						mode: isErase ? 'erase-pixel' : 'color',
						lx,
						ly
					}
				}
				schedulePaintFlush(true)
			} else {
				const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
				const meng = maskEngineRef.current
				if (!layer || !meng) return
				const isEraseMask = drag.mode === 'erase-mask'
				for (const ev of events) {
					const pt = screenToArt(ev.clientX, ev.clientY)
					const { lx, ly } = artToLayerPx(layer, pt.ax, pt.ay)
					const pScale = drag.useBrushPreset ? resolvePressureScale(ev.pressure, ev.pointerType) : 1
					meng.moveStroke(lx, ly, {
						size: compensateLayerBrushSize(brushSize * pScale, layer.scaleX, layer.scaleY),
						hardness: brushHardness,
						opacity: brushOpacity,
						flow: brushFlow,
						smoothing: brushSmoothing,
						spacing: brushSpacing,
						color: drag.maskColor ?? '#ffffff',
						erase: isEraseMask,
						eraseToBlack: true,
						...(drag.useBrushPreset
							? { preset: brushPreset, symmetry: symmetryMode, wrapMode: canvasWrapMode }
							: {})
					})
					lastStrokeAnchorRef.current = {
						layerId: layer.id,
						mode: isEraseMask ? 'erase-mask' : 'mask',
						lx,
						ly
					}
				}
				schedulePaintFlush(true)
			}
		}
	}

	const handlePointerUp = (e?: React.PointerEvent<HTMLCanvasElement>) => {
		pointerDownActiveRef.current = false
		setIsDraggingOverlay(false)
		const drag = dragStateRef.current
		dragStateRef.current = null
		const d = draftRef.current
		const shapeBox = d.draftShape
		const gradLine = d.draftGradient
		d.snapX = null
		d.snapY = null
		d.smartGuides = []
		d.spacingGuides = []
		d.hudText = null
		d.draftGuide = null
		d.draftShape = null
		d.draftGradient = null
		d.brushResizePreview = null
		cancelPendingPaintFlush()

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

			// Cross-document Move-tool drop onto a neighboring tiled document pane
			let droppedCrossDoc = false
			if (drag.moved && drag.items.length > 0 && e) {
				const paneEls = Array.from(document.querySelectorAll<HTMLElement>('[data-viewport-doc-id]'))
				for (const el of paneEls) {
					const targetDocId = el.dataset.viewportDocId
					if (!targetDocId || targetDocId === activeDoc.id) continue
					const r = el.getBoundingClientRect()
					if (
						e.clientX >= r.left &&
						e.clientX <= r.right &&
						e.clientY >= r.top &&
						e.clientY <= r.bottom
					) {
						const st = useStudioStore.getState()
						for (const item of drag.items) {
							st.copyLayerToDocument(activeDoc.id, item.id, targetDocId)
						}
						droppedCrossDoc = true
						break
					}
				}
			}

			if (!droppedCrossDoc) {
				if (!drag.moved && drag.collapseOnClickId) {
					selectLayer(drag.collapseOnClickId)
				} else if (Object.keys(patches).length > 0) {
					updateLayersBatch(
						patches,
						true,
						drag.items.length > 1 ? `Move ${drag.items.length} Layers` : 'Move Layer'
					)
				}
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
		} else if (drag.kind === 'poly-lasso-seg') {
			const pd = d.polyDraft
			const isMagnetic = marqueeShape === 'magnetic-lasso'
			if (pd && drag.dragged && pd.nearStart && pd.points.length >= 5) {
				const norm = normalizeLassoSelection(pd.points, {
					shape: isMagnetic ? 'magnetic-lasso' : 'poly-lasso',
					featherPx: selectionFeather
				})
				const clamped = norm
					? clampSelectionToCanvas(norm, activeDoc.width, activeDoc.height)
					: null
				d.polyDraft = null
				void commitCanvasSelection(clamped)
			} else if (pd) {
				d.hudText = `${isMagnetic ? 'Magnetic' : 'Poly'} · ${pd.points.length} pts`
			}
		} else if (drag.kind === 'pen-new-node') {
			if (d.penDraft) {
				d.hudText = `Pen · ${d.penDraft.nodes.length} pts`
			}
		} else if (drag.kind === 'vector-node-move') {
			const patchedPath = d.layerPatch[drag.layerId]?.shapeSpec?.path
			delete d.layerPatch[drag.layerId]
			if (drag.moved && patchedPath) {
				updateVectorPathSpec(drag.layerId, patchedPath, {
					reframe: true,
					commit: true,
					label: 'Move Anchor'
				})
			}
			pushSceneToCompositor()
		} else if (drag.kind === 'vector-handle-drag') {
			const patchedPath = d.layerPatch[drag.layerId]?.shapeSpec?.path
			delete d.layerPatch[drag.layerId]
			if (drag.pullFromAnchor && !drag.moved) {
				const toggledPath: VectorPathSpec = {
					...drag.basePath,
					subPaths: drag.basePath.subPaths.map((sub) =>
						sub.id === drag.subPathId ? toggleNodeAnchorKind(sub, drag.nodeId) : sub
					)
				}
				updateVectorPathSpec(drag.layerId, toggledPath, {
					reframe: true,
					commit: true,
					label: 'Convert Anchor'
				})
			} else if (patchedPath) {
				updateVectorPathSpec(drag.layerId, patchedPath, {
					reframe: true,
					commit: true,
					label: drag.pullFromAnchor ? 'Pull Smooth Handles' : 'Adjust Bezier Handle'
				})
			}
			pushSceneToCompositor()
		} else if (drag.kind === 'vector-segment-bend') {
			const patchedPath = d.layerPatch[drag.layerId]?.shapeSpec?.path
			delete d.layerPatch[drag.layerId]
			if (drag.moved && patchedPath) {
				updateVectorPathSpec(drag.layerId, patchedPath, {
					reframe: true,
					commit: true,
					label: 'Bend Curve'
				})
			}
			pushSceneToCompositor()
		} else if (drag.kind === 'vector-node-marquee') {
			const nm = d.nodeMarquee
			d.nodeMarquee = null
			const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
			if (nm && layer?.shapeSpec) {
				const basePath = layer.shapeSpec.path ?? convertShapeSpecToPath(layer.shapeSpec)
				const minX = Math.min(nm.x0, nm.x1)
				const maxX = Math.max(nm.x0, nm.x1)
				const minY = Math.min(nm.y0, nm.y1)
				const maxY = Math.max(nm.y0, nm.y1)
				const hits: string[] = []
				if (Math.hypot(nm.x1 - nm.x0, nm.y1 - nm.y0) > 3 / Math.max(0.25, camRef.current.zoom)) {
					for (const sub of basePath.subPaths) {
						for (const node of sub.nodes) {
							const art = layerPxToArt(layer, node.x, node.y)
							if (art.ax >= minX && art.ax <= maxX && art.ay >= minY && art.ay <= maxY) {
								hits.push(node.id)
							}
						}
					}
				}
				const nextIds = drag.additive ? Array.from(new Set([...drag.baseNodeIds, ...hits])) : hits
				setSelectedNodeIds(nextIds)
			}
		} else if (drag.kind === 'smart-brush') {
			d.smartBrushPts = null
			const selLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId) ?? null
			const strokePts = drag.points
			const op = drag.booleanOp
			void runSmartBrushSelection(activeDoc, selLayer, strokePts, smartBrushSize * 0.5, {
				tolerance: smartTolerance,
				sampleAllLayers: smartSampleAllLayers,
				featherPx: selectionFeather,
				compositor: compositorRef.current
			}).then((sel) => {
				if (sel) void commitCanvasSelection(sel, op)
			})
		} else if (drag.kind === 'smart-object-box') {
			const box = drag.dragged ? d.smartObjectBox : null
			d.smartObjectBox = null
			const selLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId) ?? null
			const existingPins = useStudioStore.getState().smartObjectPins
			let nextPins: SmartObjectPin[] = []
			if (box) {
				nextPins = drag.isAdditive ? [...existingPins] : []
			} else {
				const pin: SmartObjectPin = {
					x: drag.startAx,
					y: drag.startAy,
					label: drag.isNegative ? 0 : 1
				}
				nextPins =
					(drag.isNegative || drag.isAdditive) && existingPins.length > 0
						? [...existingPins, pin]
						: [pin]
			}
			setSmartObjectPins(nextPins)
			const wasWarm = Boolean(smartHoverRef.current.encodedKey)
			const unsub = subscribeNeuralProgress((ev) => {
				if (ev.role !== 'smart-object') return
				setSmartSelectBusy({
					label:
						ev.stageLabel ??
						(ev.status === 'progress'
							? `Downloading EdgeTAM (${Math.round(ev.progress)}%)…`
							: 'Encoding image locally…'),
					progress: ev.progress
				})
			})
			setSmartSelectBusy({
				label: wasWarm ? 'Decoding Smart Object…' : 'Starting Local Smart Object ($0)…',
				progress: wasWarm ? 100 : 0
			})
			const targetDocId = activeDoc.id
			void runNeuralSmartObjectSelection(activeDoc, selLayer, nextPins, {
				...(box ? { box } : {}),
				sampleAllLayers: smartSampleAllLayers,
				featherPx: selectionFeather,
				refineEdges: true,
				compositor: compositorRef.current
			})
				.then(async (res) => {
					if (useStudioStore.getState().activeDocId !== targetDocId) return
					if (res.sampleMeta && res.backend !== 'tier0-fallback') {
						smartHoverRef.current = {
							encodedKey: res.sampleMeta.imageKey,
							bufW: res.sampleMeta.bufW,
							bufH: res.sampleMeta.bufH,
							scaleX: res.sampleMeta.scaleX,
							scaleY: res.sampleMeta.scaleY,
							lastRunMs: 0,
							inFlight: false
						}
					}
					if (!res.selection) {
						showToast('Could not detect an object at this point', 'info')
						return
					}
					const commitOp: SelectionBooleanOp =
						box && drag.isAdditive ? 'add' : box && drag.isNegative ? 'subtract' : 'replace'
					await commitCanvasSelection(res.selection, commitOp)
					if (res.backend === 'tier0-fallback') {
						showToast('Smart Object (Instant CIELAB fallback)', 'info')
					} else if (!wasWarm) {
						showToast(
							`Smart Object ready ($0 · ${res.backend.toUpperCase()}) · Hover to preview objects`,
							'success'
						)
					}
				})
				.catch((err) => {
					if (err instanceof NeuralCancelledError) {
						showToast('Smart Object cancelled', 'info')
						return
					}
					showToast(err instanceof Error ? err.message : 'Smart Object selection failed', 'error')
				})
				.finally(() => {
					unsub()
					setSmartSelectBusy(null)
				})
		} else if (drag.kind === 'pixel-marquee') {
			const draftSel = d.draftSelection
			d.draftSelection = null
			const normalized = drag.points
				? normalizeLassoSelection(drag.points, {
						shape: 'lasso',
						smoothing: lassoSmoothing,
						featherPx: selectionFeather
					})
				: draftSel
					? { ...draftSel, featherPx: selectionFeather > 0 ? selectionFeather : undefined }
					: null
			const clamped = normalized
				? clampSelectionToCanvas(normalized, activeDoc.width, activeDoc.height)
				: null
			void commitCanvasSelection(clamped, drag.booleanOp)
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
		} else if (drag.kind === 'gradient') {
			const g = gradLine ?? {
				x0: drag.startAx,
				y0: drag.startAy,
				x1: drag.startAx + 200,
				y1: drag.startAy,
				kind: drag.gradKind
			}
			const dist = Math.hypot(g.x1 - g.x0, g.y1 - g.y0)
			if (dist >= 6) {
				void useStudioStore.getState().applyGradientDrag(g.x0, g.y0, g.x1, g.y1)
			}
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
				...(shapePatternFill ? { patternFill: shapePatternFill } : {}),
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
		} else if (
			drag.kind === 'paint' &&
			(drag.mode === 'color' || drag.mode === 'erase-pixel') &&
			paintEngineRef.current
		) {
			paintEngineRef.current.endStroke()
			paintEngineRef.current.attachSelectionMask(null)
			d.liveRasterOverride = null
			const srcDataUrl = paintEngineRef.current.exportDataUrl()
			updateLayer(
				drag.layerId,
				{ srcDataUrl },
				true,
				drag.mode === 'erase-pixel' ? 'Erase Pixels' : 'Paint Stroke'
			)
			pushSceneToCompositor()
		} else if (
			drag.kind === 'paint' &&
			(drag.mode === 'mask' || drag.mode === 'erase-mask') &&
			maskEngineRef.current
		) {
			maskEngineRef.current.endStroke()
			d.liveMaskOverride = null
			const dataUrl = maskEngineRef.current.exportDataUrl()
			updateLayer(
				drag.layerId,
				{ maskDataUrl: dataUrl },
				true,
				drag.mode === 'erase-mask' ? 'Erase Mask' : 'Paint Mask'
			)
			setLayerEditTarget('mask', drag.layerId)
		} else if (drag.kind === 'pixel-pencil') {
			d.liveRasterOverride = null
			updateLayer(
				drag.layerId,
				{ srcDataUrl: drag.canvas.toDataURL('image/png') },
				true,
				'Pixel Pencil'
			)
			pushSceneToCompositor()
		} else if (drag.kind === 'retouch') {
			d.liveRasterOverride = null
			const opLabel =
				drag.tool === 'heal' ? (healMode === 'clone' ? 'Clone Stamp' : 'Spot Heal') : 'Dodge & Burn'
			updateLayer(drag.layerId, { srcDataUrl: drag.canvas.toDataURL('image/png') }, true, opLabel)
			pushSceneToCompositor()
		}

		updateCursorStyle()
		drawOverlay()
	}

	const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
		const { ax, ay } = screenToArt(e.clientX, e.clientY)
		if (activeTool === 'pen' && draftRef.current.penDraft) {
			commitPenDraft(false)
			return
		}
		if (activeTool === 'direct-select' || (activeTool === 'pen' && !draftRef.current.penDraft)) {
			const vecSel = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
			if (vecSel && vecSel.kind === 'svg' && vecSel.shapeSpec && !vecSel.locked) {
				const basePath: VectorPathSpec = vecSel.shapeSpec.path
					? structuredClone(vecSel.shapeSpec.path)
					: convertShapeSpecToPath(vecSel.shapeSpec)
				const { lx, ly } = artToLayerPx(vecSel, ax, ay)
				const minScale = Math.max(
					0.1,
					Math.min(Math.abs(vecSel.scaleX || 1), Math.abs(vecSel.scaleY || 1))
				)
				const tol = 10 / Math.max(0.1, camRef.current.zoom * minScale)
				const hit = hitTestVectorPath(
					basePath,
					lx,
					ly,
					tol,
					collectVisibleHandleNodeIds(basePath, selectedNodeIds)
				)
				if (hit?.kind === 'anchor') {
					const nextPath: VectorPathSpec = {
						...basePath,
						subPaths: basePath.subPaths.map((sub) =>
							sub.id === hit.subPathId ? toggleNodeAnchorKind(sub, hit.nodeId) : sub
						)
					}
					setSelectedNodeIds([hit.nodeId])
					updateVectorPathSpec(vecSel.id, nextPath, {
						reframe: true,
						commit: true,
						label: 'Convert Anchor'
					})
					drawOverlay()
					return
				}
				if (hit?.kind === 'segment') {
					let insertedId = ''
					const nextPath: VectorPathSpec = {
						...basePath,
						subPaths: basePath.subPaths.map((sub) => {
							if (sub.id !== hit.subPathId) return sub
							const res = insertAnchorOnSubPath(sub, hit.segIndex, hit.t)
							insertedId = res.insertedNodeId
							return res.subPath
						})
					}
					if (insertedId) setSelectedNodeIds([insertedId])
					updateVectorPathSpec(vecSel.id, nextPath, {
						reframe: true,
						commit: true,
						label: 'Add Anchor'
					})
					drawOverlay()
					return
				}
			}
		}
		if (
			isSelectionToolId(activeTool) &&
			(marqueeShape === 'poly-lasso' || marqueeShape === 'magnetic-lasso') &&
			draftRef.current.polyDraft
		) {
			const pd = draftRef.current.polyDraft
			if (pd.points.length >= 3) {
				const norm = normalizeLassoSelection(pd.points, {
					shape: marqueeShape === 'magnetic-lasso' ? 'magnetic-lasso' : 'poly-lasso',
					featherPx: selectionFeather
				})
				const clamped = norm
					? clampSelectionToCanvas(norm, activeDoc.width, activeDoc.height)
					: null
				draftRef.current.polyDraft = null
				draftRef.current.hudText = null
				void commitCanvasSelection(clamped)
				updateCursorStyle()
				drawOverlay()
			}
			return
		}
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
			if (hit && hit.kind === 'smart') {
				useStudioStore.getState().enterSmartContainer(hit.id)
			} else if (hit && hit.kind === 'text') {
				selectLayer(hit.id)
				openInlineTextForLayer(hit)
			} else if (hit && hit.kind === 'svg' && hit.shapeSpec) {
				selectLayer(hit.id)
				useStudioStore.getState().setActiveTool('direct-select')
			} else if (!hit && activeDoc.smartEditStack && activeDoc.smartEditStack.length > 0) {
				void useStudioStore.getState().exitSmartContainer()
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
		userAdjustedCamRef.current = true
		camRef.current = { panX: sx - ax * nextZoom, panY: sy - ay * nextZoom, zoom: nextZoom }
		commitPaneZoom(nextZoom)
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
		userAdjustedCamRef.current = true
		camRef.current = { panX: cx - ax * nextZoom, panY: cy - ay * nextZoom, zoom: nextZoom }
		commitPaneZoom(nextZoom)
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

		const entry: ViewportRegistryEntry = {
			paneId,
			docId: activeDoc.id,
			get compositor() {
				return compositorRef.current
			},
			stepZoom: (targetZoom, isAbsolute) => stepZoomRef.current(targetZoom, isAbsolute),
			getCamera: () => ({ ...camRef.current }),
			setCamera: (patch) => {
				userAdjustedCamRef.current = true
				camRef.current = {
					panX: patch.panX ?? camRef.current.panX,
					panY: patch.panY ?? camRef.current.panY,
					zoom: patch.zoom !== undefined ? clampViewportZoom(patch.zoom) : camRef.current.zoom
				}
				commitPaneZoom(camRef.current.zoom)
				pushSceneToCompositor()
				drawOverlay()
			},
			fitView: () => fitPaneRef.current()
		}
		viewportRegistry.set(paneId, entry)

		return () => {
			overlay.removeEventListener('wheel', onWheel)
			if (viewportRegistry.get(paneId) === entry) {
				viewportRegistry.delete(paneId)
			}
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [paneId, activeDoc.id])

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)
	const multiSelected = selectedIds.length > 1

	const isCrossDocLayerDrag = (dt: DataTransfer | null): boolean => {
		if (!dt) return false
		return Array.from(dt.types).includes('application/x-imagelab-layer')
	}

	return (
		<div
			ref={containerRef}
			data-viewport-pane={paneId}
			data-viewport-doc-id={activeDoc.id}
			onDragOver={(e) => {
				if (!isCrossDocLayerDrag(e.dataTransfer)) return
				e.preventDefault()
				e.stopPropagation()
				e.dataTransfer.dropEffect = 'copy'
				if (!layerDropHover) setLayerDropHover(`Drop to copy layer into "${activeDoc.name}"`)
			}}
			onDragLeave={(e) => {
				if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) return
				setLayerDropHover(null)
			}}
			onDrop={(e) => {
				if (!isCrossDocLayerDrag(e.dataTransfer)) return
				e.preventDefault()
				e.stopPropagation()
				setLayerDropHover(null)
				const layerId = e.dataTransfer.getData('application/x-imagelab-layer')
				const sourceDocId =
					e.dataTransfer.getData('application/x-imagelab-source-doc') ||
					useStudioStore.getState().activeDocId
				if (!layerId || !sourceDocId || sourceDocId === activeDoc.id) return
				const pt = screenToArt(e.clientX, e.clientY)
				useStudioStore
					.getState()
					.copyLayerToDocument(sourceDocId, layerId, activeDoc.id, pt.ax, pt.ay)
				onFocusPaneRef.current?.()
			}}
			className="bg-well relative h-full w-full flex-1 overflow-hidden select-none"
		>
			{layerDropHover && (
				<div className="bg-accent/15 border-accent pointer-events-none absolute inset-2 z-30 flex items-center justify-center rounded border-2 border-dashed">
					<span className="bg-accent text-on-accent rounded px-2.5 py-1 text-xs font-semibold shadow">
						+ {layerDropHover}
					</span>
				</div>
			)}
			<canvas ref={glCanvasRef} className="block h-full w-full" />
			<canvas
				ref={overlayRef}
				style={
					pickingFocus || (segPickAction && viewChannel === 'segmentation')
						? { cursor: 'crosshair' }
						: undefined
				}
				tabIndex={0}
				aria-label="Studio viewport canvas"
				className="absolute inset-0 h-full w-full touch-none outline-none"
				onPointerDown={(e) => void handlePointerDown(e)}
				onPointerMove={handlePointerMove}
				onPointerUp={handlePointerUp}
				onPointerCancel={handlePointerUp}
				onPointerLeave={() => {
					if (viewChannel !== 'composite') setInspectSample(null)
					if (draftRef.current.smartHoverSelection) {
						draftRef.current.smartHoverSelection = null
						drawOverlay()
					}
				}}
				onDoubleClick={handleDoubleClick}
				onContextMenu={(e) => {
					e.preventDefault()
					if (suppressNextContextMenuRef.current) {
						suppressNextContextMenuRef.current = false
						return
					}
					const rect = containerRef.current!.getBoundingClientRect()
					setContextMenu({
						x: e.clientX - rect.left,
						y: e.clientY - rect.top,
						kind: hasToolQuickParams(activeTool) ? 'tool' : 'layer'
					})
				}}
			/>

			{/* Inline Live Text Editor Overlay */}
			{inlineEdit && (
				<textarea
					id="viewport-inline-text"
					name="inlineTextContent"
					aria-label="Edit text layer"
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

			{/* Per-Tool Quick Parameter Helper OR Layer Context Menu */}
			{contextMenu && contextMenu.kind === 'tool' && (
				<ToolQuickPopover
					pos={contextMenu}
					containerWidth={containerRef.current?.clientWidth ?? 400}
					containerHeight={containerRef.current?.clientHeight ?? 400}
					activeDoc={activeDoc}
					selectedLayer={selectedLayer}
					onSwitchToLayerMenu={() =>
						setContextMenu((prev) => (prev ? { ...prev, kind: 'layer' } : null))
					}
					onClose={() => setContextMenu(null)}
				/>
			)}
			{contextMenu && contextMenu.kind === 'layer' && (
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

			{/* Smart Container Breadcrumb Isolation Bar */}
			{activeDoc.smartEditStack && activeDoc.smartEditStack.length > 0 && (
				<SmartBreadcrumbBar
					rootDocName={activeDoc.name}
					stack={activeDoc.smartEditStack}
					onExitToDepth={(depth) => void useStudioStore.getState().exitSmartContainer(depth)}
					onDone={() => void useStudioStore.getState().exitSmartContainer()}
				/>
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

			{/* WebGL2 Context-Lost Recovery Banner */}
			{contextLost && (
				<div
					role="alert"
					className="floating-panel border-accent text-accent-ink absolute top-8 left-1/2 z-30 -translate-x-1/2 border px-3 py-1 text-[11px] font-medium"
				>
					{t('webglContextLostBanner')}
				</div>
			)}

			{/* Canvas2D Fallback Notice */}
			{!contextLost && compositorBackend === 'canvas2d' && (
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

			{/* Busy Local / Semantic Smart Selection Progress Pill */}
			{smartSelectBusy && !busyJob && (
				<div
					role="status"
					aria-live="polite"
					className="floating-panel border-accent/60 absolute top-8 left-1/2 z-20 flex min-w-[300px] -translate-x-1/2 flex-col gap-1.5 border px-3 py-2 text-xs"
				>
					<div className="flex items-center justify-between gap-3">
						<div className="flex min-w-0 items-center gap-2">
							<Loader2
								className="text-accent h-3.5 w-3.5 shrink-0 animate-spin"
								aria-hidden="true"
							/>
							<span className="truncate font-medium">{smartSelectBusy.label}</span>
						</div>
						<div className="flex shrink-0 items-center gap-2">
							<span className="font-mono-num text-ink-muted text-[11px]">
								{smartElapsedSec.toFixed(1)}s
							</span>
							<button
								type="button"
								onClick={() => {
									cancelActiveNeuralRequests()
									setSmartSelectBusy(null)
								}}
								className="text-danger hover:bg-hover flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px]"
							>
								<X className="h-3 w-3" aria-hidden="true" />
								<span>{t('cancelJob')}</span>
							</button>
						</div>
					</div>
					<div className="bg-well h-1 w-full overflow-hidden rounded-full">
						{typeof smartSelectBusy.progress === 'number' &&
						smartSelectBusy.progress > 0 &&
						smartSelectBusy.progress < 100 ? (
							<div
								className="bg-accent h-full rounded-full transition-[width] duration-150"
								style={{ width: `${Math.min(100, Math.max(4, smartSelectBusy.progress))}%` }}
							/>
						) : (
							<div className="bg-accent/80 h-full w-2/5 animate-pulse rounded-full" />
						)}
					</div>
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

			{/* Contextual Floating Selection Pill (active pane only) */}
			{isActivePane &&
				activeTool === 'select' &&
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

			{/* Fusion 360-style Floating Operation Parameter Card (active pane only) */}
			{isActivePane && activeOpCard && !isDraggingOverlay && !busyJob && (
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
				<span className="font-mono-num w-11 text-center">{Math.round(paneZoom * 100)}%</span>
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
					onClick={() => fitPaneRef.current()}
					className="hover:bg-hover border-border-subtle ml-0.5 flex items-center gap-1 rounded border px-1.5 py-0.5"
				>
					<Maximize2 className="h-3 w-3" aria-hidden="true" />
					<span>{t('fitView')}</span>
				</button>
				<button
					type="button"
					aria-pressed={activeDoc.depthFx.parallaxEnabled}
					onClick={() => {
						const st = useStudioStore.getState()
						st.updateDepthFx({ parallaxEnabled: !activeDoc.depthFx.parallaxEnabled })
						st.commitHistory('Toggle 2.5D Parallax', 'relight')
					}}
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
