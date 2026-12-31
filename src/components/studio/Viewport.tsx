// Imperative WebGL2 Viewport & HiDPI Overlay
// ------------------------------------------
// Description: Full-bleed GPU canvas with zero-rerender drag drafts, alpha-aware hit testing,
// live 8-handle resize & rotate, snap guides, dynamic cursors, color loupe, 3D light Z-height,
// live mask brush, inline text editing, and canvas context menu.

import { Check, Loader2, Maximize2, Minus, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { computeArtboardsUnionBounds, getEffectiveArtboards } from '../../lib/artboards'
import {
	subscribeContentBoundsUpdated,
	updateCachedContentBoundsFromCanvas
} from '../../lib/contentBounds'
import { storyToPlainText, type RulerUnit } from '../../lib/editorial'
import {
	dryActiveWetPaperNow,
	flushViewportGpuBrushFrame,
	registerViewportWetPaperHandlers
} from '../../lib/brush/viewportBrushSession'
import { getHistoryStateAt } from '../../lib/historyDelta'
import { useT, useTr } from '../../lib/i18n'
import { makeId } from '../../lib/id'
import { normalizeSelectedIds } from '../../lib/layerSelection'
import { formatUsd } from '../../lib/pricing'
import {
	clampSelectionToCanvas,
	normalizeLassoSelection,
	snapPointToLocalEdge
} from '../../lib/selectionOps'
import { cancelActiveNeuralRequests } from '../../lib/smartSelect/neuralClient'
import {
	subscribeRemoteCameraMatch,
	subscribeRemoteLiveDraft
} from '../../lib/multiWindowController'
import type { Layer, VectorPathSpec } from '../../lib/types'
import {
	applyCurvatureAutoHandles,
	convertShapeSpecToPath,
	reframeVectorPathBounds
} from '../../lib/vectorPath'
import { ImageLabCompositor, type InspectPixelSample } from '../../lib/webgl/compositor'
import { StrokePaintEngine } from '../../lib/webgl/maskCanvas'
import { useSpriteWorldStore } from '../../store/spriteWorldStore'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { drawViewportOverlay } from './viewport/drawViewportOverlay'
import { FloatingOpCard } from './viewport/FloatingOpCard'
import { InspectChannelBanner } from './viewport/InspectChannelBanner'
import { PerspectiveCubeWidget } from './viewport/PerspectiveCubeWidget'
import { SmartBreadcrumbBar } from './viewport/SmartBreadcrumbBar'
import { VectorIsolationBar } from './viewport/VectorIsolationBar'
import { SelectionFloatingPill } from './viewport/SelectionFloatingPill'
import { hasToolQuickParams, ToolQuickPopover } from './viewport/ToolQuickPopover'
import { ViewportContextMenu } from './viewport/ViewportContextMenu'
import { commitRetouchMaskStrokes } from './viewport/retouchInpaintRunner'
import { computeViewportCursorStyle } from './viewport/viewportCursor'
import type { ViewportPointerContext } from './viewport/viewportPointerContext'
import { handleViewportPointerDown } from './viewport/viewportPointerDown'
import { handleViewportPointerMove } from './viewport/viewportPointerMove'
import { handleViewportDoubleClick, handleViewportPointerUp } from './viewport/viewportPointerUp'
import {
	isSelectionToolId,
	viewportRegistry,
	type ViewportProps,
	type ViewportRegistryEntry
} from './viewport/viewportRegistry'
import {
	artToLayerPx,
	buildEffectiveDoc,
	clampViewportZoom,
	computeWheelZoomFactor,
	createInitialViewportDraft,
	getWorkspaceBgHex,
	normalizeWheelDelta,
	RULER_PX,
	type ViewportDraft,
	type ViewportDragState
} from './viewport/viewportGeometry'

export {
	getActiveCompositor,
	getViewportZoomForPane,
	matchViewportCameras,
	stepActiveViewportZoom,
	type ViewportProps
} from './viewport/viewportRegistry'

export function Viewport({
	paneId = 'pane-main',
	docId,
	isActivePane = true,
	channelOverride = null,
	onFocusPane,
	onZoomChange
}: ViewportProps = {}) {
	const tr = useTr()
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
	const pickingFilterTarget = useStudioStore((s) => s.pickingFilterTarget)
	const setPickingFilterTarget = useStudioStore((s) => s.setPickingFilterTarget)
	const segPickAction = useStudioStore((s) => s.segPickAction)
	const setSegPickAction = useStudioStore((s) => s.setSegPickAction)
	const layerEditTarget = useStudioStore((s) => s.layerEditTarget)
	const maskRubylithOverlay = useStudioStore((s) => s.maskRubylithOverlay)
	const brushTargetMode = useStudioStore((s) => s.brushTargetMode)
	const eraserMode = useStudioStore((s) => s.eraserMode)
	const penMode = useStudioStore((s) => s.penMode)
	const widthToolActive = useStudioStore((s) => s.widthToolActive)
	const vectorMeshMode = useStudioStore((s) => s.vectorMeshMode)
	const selectedMeshVertexId = useStudioStore((s) => s.selectedMeshVertexId)
	const selectedFreeformStopId = useStudioStore((s) => s.selectedFreeformStopId)
	const selectedGradientStopIndex = useStudioStore((s) => s.selectedGradientStopIndex)
	const livePaintActive = useStudioStore((s) => s.livePaintActive)
	const livePaintGapPx = useStudioStore((s) => s.livePaintGapPx)
	const blendPickFirstLayerId = useStudioStore((s) => s.blendPickFirstLayerId)
	const scrubJoinRadius = useStudioStore((s) => s.scrubJoinRadius)
	const fillToolMode = useStudioStore((s) => s.fillToolMode)
	const selectedNodeIds = useStudioStore((s) => s.selectedNodeIds)
	const activeSelection = useStudioStore((s) => s.activeSelection)
	const marqueeShape = useStudioStore((s) => s.marqueeShape)
	const selectionBooleanOp = useStudioStore((s) => s.selectionBooleanOp)
	const selectionOverlayTint = useStudioStore((s) => s.selectionOverlayTint)
	const smartSampleAllLayers = useStudioStore((s) => s.smartSampleAllLayers)
	const smartBrushSize = useStudioStore((s) => s.smartBrushSize)
	const smartObjectPins = useStudioStore((s) => s.smartObjectPins)
	const smartSelectBusy = useStudioStore((s) => s.smartSelectBusy)
	const cropRect = useStudioStore((s) => s.cropRect)
	const canvasWrapMode = useStudioStore((s) => s.canvasWrapMode)
	const generateStageMode = useStudioStore((s) => s.generateStageMode)
	const pixelPencilSize = useStudioStore((s) => s.pixelPencilSize)
	const pixelMirrorX = useStudioStore((s) => s.pixelMirrorX)
	const pixelGridVisible = useStudioStore((s) => s.pixelGridVisible)
	const rulersVisible = useStudioStore((s) => s.rulersVisible)
	const extrasVisible = useStudioStore((s) => s.extrasVisible)
	const guidesVisible = useStudioStore((s) => s.guidesVisible)
	const floatingSelectionPillVisible = useStudioStore((s) => s.floatingSelectionPillVisible)
	const viewportDisplayQuality = useStudioStore((s) => s.viewportDisplayQuality)
	const outlineView = useStudioStore((s) => s.outlineView)
	const pixelPreview = useStudioStore((s) => s.pixelPreview)
	const printPreviewMode = useStudioStore((s) => s.printPreviewMode)
	const editingMasterPageId = useStudioStore((s) => s.editingMasterPageId)
	const exitMasterPageEdit = useStudioStore((s) => s.exitMasterPageEdit)
	const editingStoryState = useStudioStore((s) => s.editingStoryState)
	const threadingStoryState = useStudioStore((s) => s.threadingStoryState)
	const editingPictureFrameLayerId = useStudioStore((s) => s.editingPictureFrameLayerId)
	const setEditingStoryState = useStudioStore((s) => s.setEditingStoryState)
	const setThreadingStoryState = useStudioStore((s) => s.setThreadingStoryState)
	const setEditingPictureFrameLayerId = useStudioStore((s) => s.setEditingPictureFrameLayerId)
	const updateStoryPlainText = useStudioStore((s) => s.updateStoryPlainText)
	const vectorIsolation = useStudioStore((s) => s.vectorIsolation)
	const selectedVectorTargets = useStudioStore((s) => s.selectedVectorTargets)
	const showClippingZebras = useStudioStore((s) => s.showClippingZebras)
	const rawCompareAsShot = useStudioStore((s) => s.rawCompareAsShot)
	const blendPreview = useStudioStore((s) => s.blendPreview)
	const pickingWhiteBalance = useStudioStore((s) => s.pickingWhiteBalance)
	const setPickingWhiteBalance = useStudioStore((s) => s.setPickingWhiteBalance)
	const healMode = useStudioStore((s) => s.healMode)
	const cloneSourcePt = useStudioStore((s) => s.cloneSourcePt)
	const cloneLockedOffset = useStudioStore((s) => s.cloneLockedOffset)
	const cloneTransform = useStudioStore((s) => s.cloneTransform)
	const retouchSampleMode = useStudioStore((s) => s.retouchSampleMode)
	const visualizeSpots = useStudioStore((s) => s.visualizeSpots)
	const retouchPinsMode = useStudioStore((s) => s.retouchPinsMode)
	const selectedRetouchPinId = useStudioStore((s) => s.selectedRetouchPinId)
	const fitRequestSeq = useStudioStore((s) => s.fitRequestSeq)
	const focusSpreadSeq = useStudioStore((s) => s.focusSpreadSeq)
	const activeOpCard = useStudioStore((s) => s.activeOpCard)
	const busyJob = useStudioStore((s) => s.busyJob)
	const compositorBackend = useStudioStore((s) => s.compositorBackend)
	const settings = useStudioStore((s) => s.settings)
	const spriteEditSession = useSpriteWorldStore((s) => s.spriteEditSession)
	const commitSpriteEditSession = useSpriteWorldStore((s) => s.commitSpriteEditSession)
	const discardSpriteEditSession = useSpriteWorldStore((s) => s.discardSpriteEditSession)

	const setZoom = useStudioStore((s) => s.setZoom)
	const setCompositorBackend = useStudioStore((s) => s.setCompositorBackend)
	const updateLight = useStudioStore((s) => s.updateLight)
	const updateTextStyle = useStudioStore((s) => s.updateTextStyle)
	const setSmartSelectBusy = useStudioStore((s) => s.setSmartSelectBusy)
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
	const inlineTextRef = useRef<HTMLTextAreaElement>(null)
	const storyImeRef = useRef<HTMLTextAreaElement>(null)
	useEffect(() => {
		if (!inlineEdit?.layerId) return
		const el = inlineTextRef.current
		if (!el) return
		el.focus()
		el.select()
	}, [inlineEdit?.layerId])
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
			visualizeSpots: st.visualizeSpots,
			rawCompareAsShot: st.rawCompareAsShot,
			blendPreview: st.blendPreview,
			pixelArtMode: Boolean(
				effectiveDoc.pixelArtMode ||
				(st.workspaceMode === 'generate' && st.generateStageMode === 'pixel')
			),
			outlineView: st.outlineView,
			pixelPreview: st.pixelPreview,
			printPreviewMode: st.printPreviewMode,
			editingMasterPageId: st.editingMasterPageId,
			displayQuality: st.viewportDisplayQuality
		})
	}

	const updateCursorStyle = () => {
		const overlay = overlayRef.current
		if (!overlay) return
		const st = useStudioStore.getState()
		overlay.style.cursor = computeViewportCursorStyle({
			state: st,
			baseDoc: resolvePaneDoc(st),
			drag: dragStateRef.current,
			draft: draftRef.current,
			spaceHeld: spaceHeldRef.current,
			shiftHeld: shiftHeldRef.current,
			altHeld: altHeldRef.current,
			onIconReady: updateCursorStyle
		})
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
			const targetW = Math.round(cw * dpr)
			const targetH = Math.round(ch * dpr)
			const resized = glCanvas.width !== targetW || glCanvas.height !== targetH
			if (resized) {
				glCanvas.width = targetW
				glCanvas.height = targetH
			}
			if (
				!userAdjustedCamRef.current &&
				(Math.abs(cw - lastFitBoxRef.current.w) > 4 || Math.abs(ch - lastFitBoxRef.current.h) > 4)
			) {
				fitPaneRef.current()
				if (resized) compositorRef.current?.flushRender()
				return
			}
			pushSceneToCompositor()
			if (resized) compositorRef.current?.flushRender()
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

		let removeSchemeListener: (() => void) | undefined
		if (typeof window.matchMedia === 'function') {
			const schemeMq = window.matchMedia('(prefers-color-scheme: dark)')
			const onSchemeChange = () => {
				if (useStudioStore.getState().settings.colorScheme === 'system') {
					pushSceneToCompositor()
					drawOverlay()
				}
			}
			schemeMq.addEventListener('change', onSchemeChange)
			removeSchemeListener = () => schemeMq.removeEventListener('change', onSchemeChange)
		}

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
			removeSchemeListener?.()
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
		widthToolActive,
		vectorMeshMode,
		selectedMeshVertexId,
		selectedFreeformStopId,
		selectedGradientStopIndex,
		livePaintActive,
		livePaintGapPx,
		blendPickFirstLayerId,
		scrubJoinRadius,
		fillToolMode,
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
		rulersVisible,
		extrasVisible,
		guidesVisible,
		viewportDisplayQuality,
		outlineView,
		pixelPreview,
		printPreviewMode,
		editingMasterPageId,
		editingStoryState,
		threadingStoryState,
		editingPictureFrameLayerId,
		vectorIsolation,
		selectedVectorTargets,
		showClippingZebras,
		rawCompareAsShot,
		blendPreview,
		pickingFocus,
		pickingFilterTarget,
		pickingWhiteBalance,
		segPickAction,
		healMode,
		cloneSourcePt,
		cloneLockedOffset,
		cloneTransform,
		retouchSampleMode,
		visualizeSpots,
		retouchPinsMode,
		selectedRetouchPinId,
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

	useEffect(() => {
		if (!widthToolActive) {
			draftRef.current.widthToolHover = null
			if (draftRef.current.hudText?.startsWith('Width')) {
				draftRef.current.hudText = null
			}
		}
		drawOverlay()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [widthToolActive])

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

			// Multi-stroke Remove Brush / Patch Tool Enter & Escape keyboard commit/cancel
			if (draftRef.current.retouchMaskStrokes.length > 0) {
				if (e.key === 'Escape') {
					e.preventDefault()
					e.stopPropagation()
					draftRef.current.retouchMaskStrokes = []
					drawOverlay()
					return
				}
				if (e.key === 'Enter') {
					e.preventDefault()
					e.stopPropagation()
					const st = useStudioStore.getState()
					const doc = resolvePaneDoc(st)
					const strokes = [...draftRef.current.retouchMaskStrokes]
					draftRef.current.retouchMaskStrokes = []
					if (doc.selectedLayerId) {
						void commitRetouchMaskStrokes(
							strokes,
							'remove',
							doc.selectedLayerId,
							doc,
							compositorRef.current,
							() => {
								pushSceneToCompositor()
								drawOverlay()
							}
						)
					}
					drawOverlay()
					return
				}
			}
			if (draftRef.current.patchDraft && e.key === 'Escape') {
				e.preventDefault()
				e.stopPropagation()
				draftRef.current.patchDraft = null
				drawOverlay()
				return
			}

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
		const masterEditId = useStudioStore.getState().editingMasterPageId
		const editingMaster =
			masterEditId && doc.masterPages ? doc.masterPages.find((m) => m.id === masterEditId) : null
		const hasMulti = !editingMaster && Boolean(doc.artboards && doc.artboards.length > 1)
		const bounds = editingMaster
			? { minX: 0, minY: 0, width: editingMaster.width, height: editingMaster.height }
			: hasMulti
				? computeArtboardsUnionBounds(doc.artboards!)
				: { minX: 0, minY: 0, width: doc.width, height: doc.height }
		const availW = Math.max(180, cw - 80)
		const availH = Math.max(160, ch - (hasMulti ? 96 : 64))
		const rawFit = Math.min(availW / bounds.width, availH / bounds.height)
		const isSmallSprite = !hasMulti && doc.width <= 128 && doc.height <= 128
		const nextZoom =
			rawFit >= 2 && (isSmallSprite || doc.pixelArtMode)
				? Math.min(isSmallSprite ? 28 : 12, Math.max(1, Math.floor(rawFit * 0.86)))
				: Math.min(1.5, rawFit)
		const panX = (cw - bounds.width * nextZoom) * 0.5 - bounds.minX * nextZoom
		const panY =
			(ch - bounds.height * nextZoom) * 0.5 - bounds.minY * nextZoom + (hasMulti ? 12 : 0)
		userAdjustedCamRef.current = false
		lastFitBoxRef.current = { w: cw, h: ch }
		camRef.current = { panX, panY, zoom: nextZoom }
		commitPaneZoom(nextZoom)
		pushSceneToCompositor()
		drawOverlay()
	}

	const fitPaneToActiveSpread = () => {
		const container = containerRef.current
		if (!container) return
		const cw = container.clientWidth
		const ch = container.clientHeight
		if (cw < 40 || ch < 40) return
		const doc = resolvePaneDoc(useStudioStore.getState())
		const pages = getEffectiveArtboards(doc)
		const target = pages.find((p) => p.id === doc.activeArtboardId) ?? pages[0]
		if (!target) {
			fitPaneToArtboard()
			return
		}
		const spreadPages =
			doc.printSettings?.facingPages && target.spreadId
				? pages.filter((p) => p.spreadId === target.spreadId)
				: [target]
		const bounds = computeArtboardsUnionBounds(spreadPages.length > 0 ? spreadPages : [target])
		const availW = Math.max(180, cw - 96)
		const availH = Math.max(160, ch - 96)
		const rawFit = Math.min(availW / Math.max(1, bounds.width), availH / Math.max(1, bounds.height))
		const nextZoom = clampViewportZoom(Math.min(1.6, rawFit))
		const panX = (cw - bounds.width * nextZoom) * 0.5 - bounds.minX * nextZoom
		const panY = (ch - bounds.height * nextZoom) * 0.5 - bounds.minY * nextZoom + 10
		userAdjustedCamRef.current = true
		camRef.current = { panX, panY, zoom: nextZoom }
		commitPaneZoom(nextZoom)
		pushSceneToCompositor()
		drawOverlay()
	}

	const fitPaneRef = useRef(fitPaneToArtboard)
	fitPaneRef.current = fitPaneToArtboard
	const fitSpreadRef = useRef(fitPaneToActiveSpread)
	fitSpreadRef.current = fitPaneToActiveSpread

	// Fit artboard on doc change (always) or fitRequestSeq (active pane only)
	const prevFitSeqRef = useRef(fitRequestSeq)
	useEffect(() => {
		const seqChanged = prevFitSeqRef.current !== fitRequestSeq
		prevFitSeqRef.current = fitRequestSeq
		if (seqChanged && !isActivePaneRef.current) return
		fitPaneRef.current()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [fitRequestSeq, activeDoc.id])

	// Focus a specific facing spread tightly when jumping from Chemin de Fer or double-clicking a page
	const prevFocusSpreadSeqRef = useRef(focusSpreadSeq)
	useEffect(() => {
		if (prevFocusSpreadSeqRef.current === focusSpreadSeq) return
		prevFocusSpreadSeqRef.current = focusSpreadSeq
		if (!isActivePaneRef.current) return
		fitSpreadRef.current()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [focusSpreadSeq])

	// Sync hidden IME-safe <textarea> focus & selection whenever editingStoryState activates or moves caret
	useEffect(() => {
		if (!editingStoryState) return
		const el = storyImeRef.current
		if (!el) return
		if (document.activeElement !== el) {
			el.focus({ preventScroll: true })
		}
		const lo = Math.min(editingStoryState.anchorOffset, editingStoryState.caretOffset)
		const hi = Math.max(editingStoryState.anchorOffset, editingStoryState.caretOffset)
		if (el.selectionStart !== lo || el.selectionEnd !== hi) {
			el.setSelectionRange(lo, hi)
		}
	}, [editingStoryState])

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
			if (e.key === 'Escape' && useStudioStore.getState().pickingFilterTarget) {
				setPickingFilterTarget(null)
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
			if (pushCompositor) {
				flushViewportGpuBrushFrame()
				pushSceneToCompositor()
				compositorRef.current?.flushRender()
			}
			drawOverlay()
		})
	}

	// Tier-2 Live Wet-Paper Diffusion: stream 120 FPS wet frames to compositor & commit cleanly on Auto-Settle / Dry Now
	useEffect(() => {
		if (!isActivePane) return
		registerViewportWetPaperHandlers({
			onFrame: (layerId, canvas) => {
				draftRef.current.liveRasterOverride = { layerId, canvas }
				pushSceneToCompositor()
				compositorRef.current?.flushRender()
			},
			onSettled: (layerId, srcDataUrl, cleanCanvas) => {
				if (cleanCanvas) {
					compositorRef.current?.commitLayerSource(layerId, srcDataUrl, cleanCanvas)
					const curDoc = getActiveDocument(useStudioStore.getState())
					const lyr = curDoc.layers.find((l) => l.id === layerId)
					if (lyr) {
						updateCachedContentBoundsFromCanvas(
							layerId,
							srcDataUrl,
							cleanCanvas,
							lyr.width,
							lyr.height
						)
					}
				}
				draftRef.current.liveRasterOverride = null
				useStudioStore.getState().updateLayer(layerId, { srcDataUrl }, false)
				pushSceneToCompositor()
				compositorRef.current?.flushRender()
				drawOverlay()
			}
		})
		return () => {
			dryActiveWetPaperNow()
			registerViewportWetPaperHandlers(null)
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [isActivePane])

	// Redraw tight Move handles immediately once async raster content-bounds scans resolve
	useEffect(() => {
		return subscribeContentBoundsUpdated(() => {
			drawOverlay()
		})
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [])

	const getPointerContext = (): ViewportPointerContext => ({
		t,
		containerRef,
		compositorRef,
		maskEngineRef,
		paintEngineRef,
		camRef,
		userAdjustedCamRef,
		pointerArtRef,
		spaceHeldRef,
		shiftHeldRef,
		altHeldRef,
		lastCursorEmitRef,
		isActivePaneRef,
		onFocusPaneRef,
		draftRef,
		dragStateRef,
		lastInspectMsRef,
		pointerDownActiveRef,
		suppressNextContextMenuRef,
		lastStrokeAnchorRef,
		smartHoverRef,
		setContextMenu,
		setIsDraggingOverlay,
		setInspectSample,
		resolvePaneDoc,
		commitPaneZoom,
		pushSceneToCompositor,
		updateCursorStyle,
		drawOverlay,
		commitPenDraft,
		snapMagneticArtPoint,
		screenToArt,
		openInlineTextForLayer,
		cancelPendingPaintFlush,
		schedulePaintFlush
	})

	const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) =>
		handleViewportPointerDown(e, getPointerContext())

	const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) =>
		handleViewportPointerMove(e, getPointerContext())

	const handlePointerUp = (e?: React.PointerEvent<HTMLCanvasElement>) =>
		handleViewportPointerUp(e, getPointerContext())

	const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) =>
		handleViewportDoubleClick(e, getPointerContext())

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
		const norm = normalizeWheelDelta(e)
		if (norm.mode === 'trackpad-pan') {
			userAdjustedCamRef.current = true
			camRef.current = {
				...camRef.current,
				panX: camRef.current.panX - norm.dx,
				panY: camRef.current.panY - norm.dy
			}
			pushSceneToCompositor()
			drawOverlay()
			return
		}
		const factor = computeWheelZoomFactor(norm.dy, norm.mode === 'pinch-zoom')
		const nextZoom = clampViewportZoom(camRef.current.zoom * factor)
		userAdjustedCamRef.current = true
		camRef.current = { panX: sx - ax * nextZoom, panY: sy - ay * nextZoom, zoom: nextZoom }
		commitPaneZoom(nextZoom)
		pushSceneToCompositor()
		drawOverlay()
	}

	const gesturePinchRef = useRef<{
		baseZoom: number
		sx: number
		sy: number
		ax: number
		ay: number
	} | null>(null)
	const gestureHandlerRef = useRef<{
		start: (e: Event) => void
		change: (e: Event) => void
		end: () => void
	}>({ start: () => {}, change: () => {}, end: () => {} })
	gestureHandlerRef.current = {
		start: (e: Event) => {
			e.preventDefault()
			const ge = e as Event & { clientX?: number; clientY?: number }
			const container = containerRef.current
			const rect = container?.getBoundingClientRect()
			const cx =
				typeof ge.clientX === 'number' && ge.clientX > 0
					? ge.clientX
					: rect
						? rect.left + rect.width * 0.5
						: 0
			const cy =
				typeof ge.clientY === 'number' && ge.clientY > 0
					? ge.clientY
					: rect
						? rect.top + rect.height * 0.5
						: 0
			const { sx, sy, ax, ay } = screenToArt(cx, cy)
			gesturePinchRef.current = { baseZoom: camRef.current.zoom, sx, sy, ax, ay }
		},
		change: (e: Event) => {
			e.preventDefault()
			const ge = e as Event & { scale?: number }
			const state = gesturePinchRef.current
			if (!state || typeof ge.scale !== 'number' || !Number.isFinite(ge.scale) || ge.scale <= 0) {
				return
			}
			const nextZoom = clampViewportZoom(state.baseZoom * ge.scale)
			userAdjustedCamRef.current = true
			camRef.current = {
				panX: state.sx - state.ax * nextZoom,
				panY: state.sy - state.ay * nextZoom,
				zoom: nextZoom
			}
			commitPaneZoom(nextZoom)
			pushSceneToCompositor()
			drawOverlay()
		},
		end: () => {
			gesturePinchRef.current = null
		}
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
		const onGestureStart = (e: Event) => gestureHandlerRef.current.start(e)
		const onGestureChange = (e: Event) => gestureHandlerRef.current.change(e)
		const onGestureEnd = () => gestureHandlerRef.current.end()
		overlay.addEventListener('wheel', onWheel, { passive: false })
		overlay.addEventListener('gesturestart', onGestureStart, { passive: false })
		overlay.addEventListener('gesturechange', onGestureChange, { passive: false })
		overlay.addEventListener('gestureend', onGestureEnd)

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
			overlay.removeEventListener('gesturestart', onGestureStart)
			overlay.removeEventListener('gesturechange', onGestureChange)
			overlay.removeEventListener('gestureend', onGestureEnd)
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
					pickingFocus ||
					pickingFilterTarget ||
					pickingWhiteBalance ||
					(segPickAction && viewChannel === 'segmentation')
						? { cursor: 'crosshair' }
						: undefined
				}
				tabIndex={0}
				aria-label={tr('Studio viewport canvas')}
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
					ref={inlineTextRef}
					id="viewport-inline-text"
					name="inlineTextContent"
					aria-label={tr('Edit text layer')}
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

			{/* Hidden IME-Safe Textarea for On-Canvas Threaded Story Editing */}
			{editingStoryState &&
				(() => {
					const activeStory = activeDoc.stories?.find((s) => s.id === editingStoryState.storyId)
					if (!activeStory) return null
					const plainVal = storyToPlainText(activeStory)
					return (
						<>
							<textarea
								ref={storyImeRef}
								aria-label={tr('Editorial Story Editor')}
								value={plainVal}
								onChange={(e) => {
									updateStoryPlainText(activeStory.id, e.target.value, false)
									setEditingStoryState({
										...editingStoryState,
										caretOffset: e.target.selectionEnd ?? e.target.value.length,
										anchorOffset: e.target.selectionStart ?? e.target.value.length
									})
								}}
								onSelect={(e) => {
									const el = e.currentTarget
									setEditingStoryState({
										...editingStoryState,
										caretOffset: el.selectionEnd ?? 0,
										anchorOffset: el.selectionStart ?? 0
									})
								}}
								onKeyDown={(e) => {
									if (e.key === 'Escape') {
										e.preventDefault()
										updateStoryPlainText(activeStory.id, e.currentTarget.value, true)
										setEditingStoryState(null)
									}
								}}
								onBlur={(e) => {
									updateStoryPlainText(activeStory.id, e.currentTarget.value, true)
								}}
								style={{
									position: 'fixed',
									top: -9999,
									left: -9999,
									width: 1,
									height: 1,
									opacity: 0,
									pointerEvents: 'none'
								}}
							/>
							<div className="ds-glass-floating border-border-subtle pointer-events-auto absolute bottom-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border px-3 py-1 text-[11px] shadow-md">
								<span className="bg-accent h-2 w-2 rounded-full" aria-hidden="true" />
								<span className="font-medium">
									{tr('Editing Story ·')} {activeStory.name}
								</span>
								<button
									type="button"
									onMouseDown={(e) => e.preventDefault()}
									onClick={() => {
										updateStoryPlainText(activeStory.id, plainVal, true)
										setEditingStoryState(null)
									}}
									className="bg-accent-soft text-accent-ink hover:bg-accent/20 rounded-full px-2 py-0.5 text-[10px] font-medium"
								>
									{tr('Done (Esc)')}
								</button>
							</div>
						</>
					)
				})()}

			{/* Active Story Threading Mode Banner */}
			{threadingStoryState && !printPreviewMode && (
				<div className="ds-glass-floating border-border-subtle pointer-events-auto absolute bottom-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border px-3 py-1 text-[11px] shadow-md">
					<span className="bg-accent h-2 w-2 rounded-full" aria-hidden="true" />
					<span className="font-medium">
						{tr('Thread Story · Click target frame or drag new frame')}
					</span>
					<button
						type="button"
						onClick={() => setThreadingStoryState(null)}
						className="bg-accent-soft text-accent-ink hover:bg-accent/20 rounded-full px-2 py-0.5 text-[10px] font-medium"
					>
						{tr('Cancel (Esc)')}
					</button>
				</div>
			)}

			{/* Picture Frame Inner-Content Pan Mode Banner */}
			{editingPictureFrameLayerId && !printPreviewMode && (
				<div className="ds-glass-floating border-border-subtle pointer-events-auto absolute bottom-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border px-3 py-1 text-[11px] shadow-md">
					<span className="bg-accent h-2 w-2 rounded-full" aria-hidden="true" />
					<span className="font-medium">{tr('Picture Frame Content · Drag photo to pan')}</span>
					<button
						type="button"
						onClick={() => setEditingPictureFrameLayerId(null)}
						className="bg-accent-soft text-accent-ink hover:bg-accent/20 rounded-full px-2 py-0.5 text-[10px] font-medium"
					>
						{tr('Done (Esc)')}
					</button>
				</div>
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

			{/* Accessible Top-Left Physical Ruler Unit Switcher Button */}
			{rulersVisible && !printPreviewMode && (
				<button
					type="button"
					onClick={() => {
						const order: readonly RulerUnit[] = ['px', 'mm', 'cm', 'in', 'pt']
						const cur = activeDoc.printSettings?.rulerUnit ?? 'px'
						const nextUnit = order[(order.indexOf(cur) + 1) % order.length]!
						useStudioStore.getState().setRulerUnit(nextUnit)
						useStudioStore.getState().showToast(`Ruler units: ${nextUnit}`, 'info')
					}}
					title={`Ruler units: ${activeDoc.printSettings?.rulerUnit ?? 'px'} (click to cycle px / mm / cm / in / pt)`}
					aria-label={`Ruler units: ${activeDoc.printSettings?.rulerUnit ?? 'px'}`}
					style={{ width: `${RULER_PX}px`, height: `${RULER_PX}px` }}
					className={`hover:bg-hover pointer-events-auto absolute top-0 left-0 z-20 flex items-center justify-center font-mono text-[8px] font-semibold tracking-tight ${
						(activeDoc.printSettings?.rulerUnit ?? 'px') === 'px' ? 'text-ink-faint' : 'text-accent'
					}`}
				>
					{activeDoc.printSettings?.rulerUnit ?? 'px'}
				</button>
			)}

			{/* Isolated Sprite Forge Edit Commit Bar */}
			{spriteEditSession && spriteEditSession.docId === activeDoc.id && (
				<div
					role="region"
					aria-label={tr('Sprite Forge Edit Session')}
					className="ds-glass-floating border-border-subtle pointer-events-auto absolute top-7 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border py-1 pr-1.5 pl-3 text-[11px] whitespace-nowrap shadow-md"
				>
					<span className="bg-accent h-2 w-2 shrink-0 rounded-full" aria-hidden="true" />
					<span className="text-ink-muted shrink-0 text-[10px] font-medium">
						{tr('Sprite Forge')}
					</span>
					<span className="text-ink max-w-56 truncate font-semibold">
						{spriteEditSession.label}
					</span>
					<span className="text-ink-faint font-mono-num shrink-0 text-[10px]">
						{spriteEditSession.width}×{spriteEditSession.height}
					</span>
					<button
						type="button"
						onClick={() => void commitSpriteEditSession()}
						title={tr('Apply edits back to Sprite Forge and return (Ctrl+Enter)')}
						className="ds-btn ds-btn-primary h-6 shrink-0 gap-1 rounded-full px-2.5 text-[10.5px]"
					>
						<Check className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Validate')}</span>
					</button>
					<button
						type="button"
						onClick={() => discardSpriteEditSession()}
						title={tr('Discard edits and return to Sprite Forge')}
						className="ds-btn ds-btn-secondary h-6 shrink-0 gap-1 rounded-full px-2 text-[10.5px]"
					>
						<X className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Discard')}</span>
					</button>
				</div>
			)}

			{/* Master Page Isolation Banner */}
			{editingMasterPageId && activeDoc.masterPages && (
				<div className="ds-glass-floating border-border-subtle pointer-events-auto absolute top-7 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border px-3 py-1 text-[11px] shadow-md">
					<span className="bg-accent h-2 w-2 rounded-full" aria-hidden="true" />
					<span className="font-medium">
						{activeDoc.masterPages.find((m) => m.id === editingMasterPageId)?.name ??
							tr('Master Page')}
					</span>
					<span className="text-ink-muted text-[10px]">{tr('Master Spread')}</span>
					<button
						type="button"
						onClick={exitMasterPageEdit}
						className="bg-accent-soft text-accent-ink hover:bg-accent/20 rounded-full px-2 py-0.5 text-[10px] font-medium"
					>
						{tr('Done')}
					</button>
				</div>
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

			{/* Vector Group / SVG Isolation Breadcrumb Bar */}
			{vectorIsolation && (!activeDoc.smartEditStack || activeDoc.smartEditStack.length === 0) && (
				<VectorIsolationBar
					doc={activeDoc}
					isolation={vectorIsolation}
					onExitToDepth={(depth) => useStudioStore.getState().exitVectorIsolation(depth)}
					onDone={() => useStudioStore.getState().exitVectorIsolation(0)}
					onRecolorSelected={(hex) =>
						useStudioStore.getState().updateIsolatedVectorNodeColor(hex, 'fill')
					}
				/>
			)}

			{/* Compact Floating Perspective Plane Selector Cube */}
			{isActivePane && activeDoc.perspectiveGrid?.visible && !busyJob && (
				<PerspectiveCubeWidget
					grid={activeDoc.perspectiveGrid}
					onSelectPlane={(plane) => useStudioStore.getState().setPerspectiveActivePlane(plane)}
					onClose={() => {
						const st = useStudioStore.getState()
						st.togglePerspectiveGrid(false)
						if (st.activeTool === 'perspective-grid') st.setActiveTool('select')
					}}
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
					className="floating-panel border-border-strong text-accent-ink absolute top-8 left-1/2 z-30 -translate-x-1/2 border px-3 py-1 text-[11px] font-medium"
				>
					{t('webglContextLostBanner')}
				</div>
			)}

			{/* Canvas2D Fallback Notice */}
			{!contextLost && compositorBackend === 'canvas2d' && (
				<div className="floating-panel border-border-strong text-amber absolute top-8 left-1/2 -translate-x-1/2 border px-3 py-1 text-[11px] font-medium">
					{t('canvas2dBanner')}
				</div>
			)}

			{/* Click-to-Focus / Filter Point Picker Hint */}
			{pickingFocus && (
				<div className="floating-panel border-border-strong text-accent-ink absolute top-8 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 border px-3 py-1 text-[11px] font-medium">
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
			{pickingFilterTarget && (
				<div className="floating-panel border-border-strong text-accent-ink absolute top-8 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 border px-3 py-1 text-[11px] font-medium">
					<span>
						{tr('Click canvas to set')} {pickingFilterTarget.label} {tr('(Esc to cancel)')}
					</span>
					<button
						type="button"
						onClick={() => setPickingFilterTarget(null)}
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
					className="floating-panel border-border-strong absolute top-8 left-1/2 z-20 flex min-w-[300px] -translate-x-1/2 flex-col gap-1.5 border px-3 py-2 text-xs"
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

			{/* Contextual Floating Selection Pill (opt-in via Window → View → Floating Quick Bar; hidden by default) */}
			{isActivePane &&
				floatingSelectionPillVisible &&
				!printPreviewMode &&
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

			{/* Fusion 360-style Floating Operation Parameter Card (active pane only; suppressed in Alt+W Print Preview) */}
			{isActivePane && !printPreviewMode && activeOpCard && !isDraggingOverlay && !busyJob && (
				<FloatingOpCard
					activeDoc={activeDoc}
					selectedLayer={selectedLayer}
					containerWidth={containerRef.current?.clientWidth ?? 800}
					containerHeight={containerRef.current?.clientHeight ?? 600}
				/>
			)}

			{/* Bottom-Center Camera Pill */}
			<div className="ds-glass-hud absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 px-2 py-1 text-[11px]">
				<button
					type="button"
					aria-label={tr('Zoom out')}
					onClick={() => applyStepZoom(0.8)}
					className="hover:bg-hover rounded p-1"
				>
					<Minus className="h-3 w-3" aria-hidden="true" />
				</button>
				<span className="font-mono-num w-11 text-center">{Math.round(paneZoom * 100)}%</span>
				<button
					type="button"
					aria-label={tr('Zoom in')}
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
