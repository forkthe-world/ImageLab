import type React from 'react'
import { useBrushLibraryStore } from '../../../lib/brush/brushLibraryStore'
import {
	applyVectorOvershootEraseToLayer,
	applyVectorPinchWidthToLayer,
	beginViewportGpuBrushStroke,
	endViewportGpuBrushStroke,
	flushViewportGpuBrushFrame,
	moveViewportGpuBrushStroke
} from '../../../lib/brush/viewportBrushSession'
import {
	compensateLayerBrushSize,
	computeAdaptiveBrushMax,
	computeAdaptiveSmartBrushMax,
	resolvePressureScale
} from '../../../lib/brushGeometry'
import { updateCachedContentBoundsFromCanvas } from '../../../lib/contentBounds'
import { countActiveLayerFx } from '../../../lib/layerFx/fxSchema'
import { expandRasterLayerForPainting } from '../../../lib/rasterBounds'
import { makeId } from '../../../lib/id'
import {
	hitTestStoryFramePoint,
	layoutEditorialStory,
	MASTER_LAYER_ID_PREFIX,
	resolveAllDocumentMasterLayers,
	resolvePictureFrameContentPlacement,
	type RulerUnit
} from '../../../lib/editorial'
import { hitTestPictureFrameDonut, hitTestStoryPort, hitTestTableDivider } from './editorialOverlay'
import { colorHexToMaskGray } from '../../../lib/maskOps'
import { computeLayerScaleInfo } from '../../../lib/layerScaleBake'
import { normalizeSelectedIds } from '../../../lib/layerSelection'
import { hexToRgb } from '../../../lib/oklabPalette'
import { decodeDataUrlToRgba, stampPixelBrush, type RgbaBuffer } from '../../../lib/pixelPipeline'
import { pointInPolygon } from '../../../lib/inpaint/retouchMaskOps'
import { autoSolvePinSourceOffset, hitTestRetouchPins } from '../../../lib/retouchPinEvaluator'
import {
	applyCloneStampDabRect,
	applyHealingBrushDab,
	applySpotHealDabRect,
	applyToneBrushDabRect
} from '../../../lib/retouchEngine'
import { commitRetouchMaskStrokes } from './retouchInpaintRunner'
import { buildRetouchSamplingBuffers, captureClonePreviewCanvas } from './retouchSampling'
import {
	clampSelectionToCanvas,
	normalizeLassoSelection,
	renderSelectionAlphaCanvasAsync,
	snapSegmentAngle45
} from '../../../lib/selectionOps'
import { runSmartWandSelection } from '../../../lib/smartSelect/engine'
import type {
	Layer,
	SelectionBooleanOp,
	VectorAnchorNode,
	VectorPathSpec
} from '../../../lib/types'
import {
	applyCurvatureAutoHandles,
	collectVisibleHandleNodeIds,
	createCornerNode,
	hitTestVectorPath,
	insertAnchorOnSubPath,
	reverseSubPath
} from '../../../lib/vectorPath'
import {
	addFreeformStop,
	artToTargetLocal,
	computeCornerWidgets,
	createGradientMeshForBounds,
	cycleCornerStyle,
	DEFAULT_GLYPH_TRANSFORM,
	evaluateWidthAtT,
	getEditableTargetLocalBounds,
	hitTestArrangementCell,
	hitTestLivePaintFace,
	hitTestTouchTypeGlyph,
	hitTestVectorSceneChildAt,
	hitToleranceForTarget,
	insertMeshIntersectionAt,
	isVectorCapableLayer,
	layoutTextGlyphs,
	pickEditableVectorTargetAt,
	pierceHitTestVectorTarget,
	projectPointOntoPath,
	removeWidthStopNear,
	resolveActiveEditableVectorTarget,
	resolveLayerVectorScene,
	sameVectorTarget,
	snapArtPointToPerspectiveGrid,
	snapVectorArtPoint,
	splitPathWithScissors,
	targetLocalToArt,
	updateCornerRadiusList,
	type EditableVectorTarget,
	type VectorTargetRef
} from '../../../lib/vector'
import {
	getLayerActiveRepeat,
	getPrimaryVectorFillPaint,
	hitTestArtboards,
	hitTestFreeformAnnotator,
	hitTestGradientMeshAnnotator,
	hitTestPerspectiveGridHandle,
	hitTestVectorGradientAnnotator,
	hitTestVectorRepeatGizmo,
	resolveBlendSpinePath,
	resolveLivePaintSession
} from './vectorAnnotators'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import {
	artToLayerPx,
	getLayerContentFrame,
	getLayerGeometry,
	getLayerHandles,
	hitTestCropHandle,
	isLightsVisible,
	resolveShapeBuilderSession,
	RULER_PX
} from './viewportGeometry'
import type { ViewportPointerContext } from './viewportPointerContext'
import { isSelectionToolId } from './viewportRegistry'

export async function handleViewportPointerDown(
	e: React.PointerEvent<HTMLCanvasElement>,
	ctx: ViewportPointerContext
): Promise<void> {
	const {
		t,
		compositorRef,
		maskEngineRef,
		camRef,
		spaceHeldRef,
		isActivePaneRef,
		onFocusPaneRef,
		draftRef,
		dragStateRef,
		pointerDownActiveRef,
		suppressNextContextMenuRef,
		lastStrokeAnchorRef,
		setContextMenu,
		setIsDraggingOverlay,
		pushSceneToCompositor,
		updateCursorStyle,
		drawOverlay,
		commitPenDraft,
		snapMagneticArtPoint,
		screenToArt,
		openInlineTextForLayer
	} = ctx
	const __store = useStudioStore.getState()
	const activeDoc = ctx.resolvePaneDoc(__store)
	const rawSelectedIds = __store.selectedLayerIds
	const {
		activeTool,
		viewChannel,
		wipeEnabled,
		wipeX,
		pickingFocus,
		setPickingFocus,
		pickingFilterTarget,
		setPickingFilterTarget,
		updateLayerFilter,
		segPickAction,
		applySegmentationPick,
		updateDepthFx,
		brushSize,
		brushHardness,
		brushOpacity,
		brushFlow,
		brushSmoothing,
		brushSpacing,
		brushColor,
		brushSecondaryColor,
		maskBrushColor,
		layerEditTarget,
		setLayerEditTarget,
		brushPreset,
		brushTargetMode,
		eraserMode,
		penMode,
		selectedNodeIds,
		symmetryMode,
		activeSelection,
		marqueeShape,
		selectionBooleanOp,
		smartTolerance,
		smartContiguous,
		smartSampleAllLayers,
		smartBrushSize,
		smartRangeKind,
		lassoSmoothing,
		selectionFeather,
		cropRect,
		canvasWrapMode,
		pixelPencilSize,
		pixelMirrorX,
		pickingWhiteBalance,
		setPickingWhiteBalance,
		applyNeutralWhiteBalanceSample,
		healMode,
		retouchSampleMode,
		retouchBlendMode,
		healDiffusion,
		removeMode,
		cloneSourcePt,
		cloneAligned,
		cloneLockedOffset,
		cloneTransform,
		retouchPinsMode,
		addRetouchPin,
		toneBrushMode,
		toneBrushRange,
		toneBrushStrength,
		toneProtectTones,
		spongeSaturate,
		setRetouchOptions,
		setSelectedLightId,
		setEyedropperHex,
		showToast,
		selectLayer,
		toggleLayerSelection,
		setSelectedNodeIds,
		updateLayer,
		commitHistory,
		addTextLayerAt,
		addBlankPaintLayer,
		updateVectorPathSpec,
		rasterizeLayer,
		bakeLayerScale,
		commitCanvasSelection,
		applySmartRangeSelection,
		setBrush,
		setShapeOptions
	} = __store
	if (!isActivePaneRef.current) {
		onFocusPaneRef.current?.()
	}
	setContextMenu(null)
	draftRef.current.vectorSegmentHover = null
	draftRef.current.hoverCornerWidget = null
	const { sx, sy, ax, ay } = screenToArt(e.clientX, e.clientY)
	const ensureExpandedRasterForStroke = async (layer: Layer, marginPx: number): Promise<Layer> => {
		if (layer.kind !== 'raster' || layer.frameSpec) return layer
		const expanded = await expandRasterLayerForPainting(layer, activeDoc.width, activeDoc.height, {
			ax,
			ay,
			marginPx
		})
		if (!expanded) return layer
		if (expanded.expandedCanvas && expanded.patch.srcDataUrl) {
			compositorRef.current?.commitLayerSource(
				layer.id,
				expanded.patch.srcDataUrl,
				expanded.expandedCanvas
			)
		}
		updateLayer(layer.id, expanded.patch, false)
		return (
			getActiveDocument(useStudioStore.getState()).layers.find((l) => l.id === layer.id) ?? {
				...layer,
				...expanded.patch
			}
		)
	}
	const isBrushAdjustable =
		activeTool === 'paint' ||
		activeTool === 'eraser' ||
		activeTool === 'heal' ||
		activeTool === 'tone-brush' ||
		(isSelectionToolId(activeTool) && marqueeShape === 'smart-brush')
	const isAltBrushResize =
		isBrushAdjustable && ((e.button === 2 && e.altKey) || (e.button === 0 && e.altKey && e.ctrlKey))

	if (isAltBrushResize) {
		e.preventDefault()
		if (e.button === 2 || (e.button === 0 && e.ctrlKey)) {
			suppressNextContextMenuRef.current = true
		}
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
	if (pickingFilterTarget) {
		const { layerId, filterId, kind, paramKey, label } = pickingFilterTarget
		const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
		const nx = clamp01(ax / Math.max(1, activeDoc.width))
		const ny = clamp01(ay / Math.max(1, activeDoc.height))
		if (kind === 'depth-focus' || kind === 'depth-haze') {
			const depthSample = compositorRef.current?.inspectPixelAt(activeDoc, 'depth', ax, ay, true)
			const rawDepth =
				depthSample?.inBounds && depthSample.depth !== undefined ? depthSample.depth : 1 - ny
			const val = Number((kind === 'depth-haze' ? 1 - rawDepth : rawDepth).toFixed(2))
			updateLayerFilter(layerId, filterId, { params: { [paramKey]: val } }, true)
			showToast(`${label}: ${val.toFixed(2)}`, 'success')
		} else if (kind === 'focus-y') {
			const val = Number(ny.toFixed(2))
			updateLayerFilter(layerId, filterId, { params: { [paramKey]: val } }, true)
			showToast(`${label}: ${val.toFixed(2)}`, 'success')
		} else if (kind === 'center-xy') {
			const cx = Number(nx.toFixed(2))
			const cy = Number(ny.toFixed(2))
			updateLayerFilter(layerId, filterId, { params: { centerX: cx, centerY: cy } }, true)
			showToast(`${label}: (${cx.toFixed(2)}, ${cy.toFixed(2)})`, 'success')
		}
		setPickingFilterTarget(null)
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
	if (activeTool === 'text') {
		pointerDownActiveRef.current = false
		const newId = addTextLayerAt(ax, ay, 'TEXT')
		const created = getActiveDocument(useStudioStore.getState()).layers.find((l) => l.id === newId)
		if (created) {
			requestAnimationFrame(() => openInlineTextForLayer(created))
		}
		return
	}
	e.currentTarget.setPointerCapture(e.pointerId)

	// Click top-left ruler corner to cycle physical units (px -> mm -> cm -> in -> pt)
	const rulersOn =
		useStudioStore.getState().rulersVisible && !useStudioStore.getState().printPreviewMode
	if (rulersOn && sx < RULER_PX && sy < RULER_PX) {
		const order: readonly RulerUnit[] = ['px', 'mm', 'cm', 'in', 'pt']
		const cur = activeDoc.printSettings?.rulerUnit ?? 'px'
		const nextUnit = order[(order.indexOf(cur) + 1) % order.length]!
		useStudioStore.getState().setRulerUnit(nextUnit)
		showToast(`Ruler units: ${nextUnit}`, 'info')
		pointerDownActiveRef.current = false
		drawOverlay()
		return
	}
	// Drag off horizontal/vertical rulers to create a new guide
	if (rulersOn && sy < RULER_PX && sx >= RULER_PX) {
		setIsDraggingOverlay(true)
		dragStateRef.current = { kind: 'guide', guideId: null, axis: 'y', pos: ay }
		draftRef.current.draftGuide = { guideId: null, axis: 'y', pos: Math.round(ay) }
		draftRef.current.hudText = `Y: ${Math.round(ay)} px`
		updateCursorStyle()
		drawOverlay()
		return
	}
	if (rulersOn && sx < RULER_PX && sy >= RULER_PX) {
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
		setIsDraggingOverlay(true)
		dragStateRef.current = {
			kind: 'zoom-box',
			startSx: sx,
			startSy: sy,
			startAx: ax,
			startAy: ay,
			dragged: false,
			zoomOut: e.altKey
		}
		return
	}

	if (activeTool === 'eyedropper') {
		const hex = compositorRef.current?.samplePixelHex(sx, sy)
		if (hex) {
			const stEye = useStudioStore.getState()
			setEyedropperHex(hex)
			if (layerEditTarget !== 'mask') {
				setBrush({ color: hex })
				setShapeOptions({ fill: hex })
			}
			const editTarget = resolveActiveEditableVectorTarget(
				activeDoc,
				stEye.selectedVectorTargets,
				stEye.vectorIsolation
			)
			if (editTarget && !editTarget.layer.locked && layerEditTarget !== 'mask') {
				if (e.altKey) {
					const nextApp = structuredClone(editTarget.appearance)
					if (nextApp.strokes.length === 0) {
						nextApp.strokes.push({
							id: makeId('vstrk'),
							visible: true,
							opacity: 1,
							blendMode: 'normal',
							paint: { kind: 'solid', color: hex },
							width: 2,
							align: 'center',
							cap: 'round',
							join: 'round',
							miterLimit: 4
						})
					} else {
						nextApp.strokes[0] = {
							...nextApp.strokes[0]!,
							visible: true,
							paint: { kind: 'solid', color: hex }
						}
					}
					stEye.updateLayerVectorAppearance(
						editTarget.layer.id,
						nextApp,
						true,
						'Eyedropper Stroke',
						editTarget.nodeId
					)
					showToast(`Sampled ${hex} → Stroke`, 'info')
				} else {
					stEye.updateLayerVectorFillPaint(
						editTarget.layer.id,
						{ kind: 'solid', color: hex },
						true,
						'Eyedropper Fill',
						editTarget.nodeId
					)
					showToast(`Sampled ${hex} → Fill`, 'info')
				}
			} else {
				showToast(`Sampled ${hex}`, 'info')
			}
		}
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

	if (activeTool === 'fill' || activeTool === 'mesh' || activeTool === 'live-paint') {
		const st = useStudioStore.getState()
		const isLivePaint =
			activeTool === 'live-paint' || (st.fillToolMode === 'bucket' && st.livePaintActive)
		const isMeshTool = activeTool === 'mesh' || st.vectorMeshMode
		if (e.altKey && !isMeshTool && !isLivePaint) {
			const selFillVec = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
			const vecPaint = selFillVec ? getPrimaryVectorFillPaint(selFillVec) : null
			// Alt+Click on Radial start handle pulls focal point; Alt+Click on Freeform stop deletes stop
			const isRadialAlt =
				st.fillToolMode !== 'bucket' &&
				selFillVec?.shapeSpec &&
				!selFillVec.locked &&
				vecPaint?.kind === 'radial-gradient'
			const isFreeformAlt =
				st.fillToolMode !== 'bucket' &&
				selFillVec?.shapeSpec &&
				!selFillVec.locked &&
				vecPaint?.kind === 'freeform-gradient'
			if (!isRadialAlt && !isFreeformAlt) {
				const hex = compositorRef.current?.samplePixelHex(sx, sy)
				if (hex) {
					setBrush({ color: hex })
					setEyedropperHex(hex)
					showToast(`Sampled ${hex}`, 'info')
				}
				return
			}
		}

		// Phase 4 / M1: Live Paint Bucket on enclosed regions between open/closed vector strokes
		if (isLivePaint) {
			const lpArr = resolveLivePaintSession(
				activeDoc,
				st.selectedLayerIds,
				st.livePaintGapPx,
				draftRef.current
			)
			const face = lpArr ? hitTestLivePaintFace(lpArr, ax, ay) : null
			if (face) {
				st.commitLivePaintFace(face, st.brushColor)
				draftRef.current.livePaintCache = null
				drawOverlay()
			} else {
				showToast('Click inside an enclosed region formed by visible vector paths', 'info')
			}
			return
		}

		if (activeTool === 'fill' && st.fillToolMode === 'bucket') {
			const selForBucket = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
			const clickedVec =
				selForBucket?.kind !== 'raster'
					? (pickEditableVectorTargetAt(
							activeDoc,
							ax,
							ay,
							8 / Math.max(0.25, camRef.current.zoom),
							st.outlineView
						) ??
						resolveActiveEditableVectorTarget(
							activeDoc,
							st.selectedVectorTargets,
							st.vectorIsolation
						))
					: null
			if (clickedVec && !clickedVec.layer.locked) {
				if (clickedVec.kind === 'scene-node' && clickedVec.nodeId) {
					st.setSelectedVectorTargets([
						{ kind: 'node', layerId: clickedVec.layer.id, nodeId: clickedVec.nodeId }
					])
				} else if (clickedVec.layer.id !== activeDoc.selectedLayerId) {
					selectLayer(clickedVec.layer.id)
				}
				st.updateLayerVectorFillPaint(
					clickedVec.layer.id,
					{ kind: 'solid', color: st.brushColor },
					true,
					'Fill Vector Shape',
					clickedVec.nodeId
				)
				drawOverlay()
				return
			}
			void st.applyFloodFillAt(ax, ay)
			return
		}

		// Phase 4 / M1: Gradient Mesh interactive editing (supports BOTH standalone shapeSpec AND VectorGroup nodes!)
		let fillTarget: EditableVectorTarget | null = resolveActiveEditableVectorTarget(
			activeDoc,
			st.selectedVectorTargets,
			st.vectorIsolation
		)
		if (isMeshTool && !fillTarget) {
			const picked = pickEditableVectorTargetAt(
				activeDoc,
				ax,
				ay,
				10 / Math.max(0.25, camRef.current.zoom),
				st.outlineView
			)
			if (picked) {
				fillTarget = picked
				if (picked.kind === 'scene-node' && picked.nodeId) {
					st.setSelectedVectorTargets([
						{ kind: 'node', layerId: picked.layer.id, nodeId: picked.nodeId }
					])
				} else {
					selectLayer(picked.layer.id)
				}
			}
		}
		if (isMeshTool && fillTarget && !fillTarget.layer.locked) {
			const fillSel = fillTarget.layer
			const bounds = getEditableTargetLocalBounds(fillTarget)
			let mesh = fillTarget.mesh
			if (!mesh) {
				const baseFill = fillTarget.appearance.fills[0]?.paint
				const initColor =
					baseFill?.kind === 'solid'
						? baseFill.color
						: fillSel.shapeSpec?.fillColor && fillSel.shapeSpec.fillColor !== 'none'
							? fillSel.shapeSpec.fillColor
							: '#c4681e'
				mesh = createGradientMeshForBounds(bounds, 2, 2, initColor)
				st.updateLayerGradientMesh(
					fillSel.id,
					mesh,
					true,
					'Create Gradient Mesh',
					fillTarget.nodeId
				)
			}
			const hit = hitTestGradientMeshAnnotator(
				fillSel,
				mesh,
				sx,
				sy,
				camRef.current,
				st.selectedMeshVertexId,
				fillTarget.localToArt
			)
			if (hit) {
				st.setSelectedMeshVertexId(hit.vertexId)
				dragStateRef.current = {
					kind: 'vector-mesh-drag',
					layerId: fillSel.id,
					sceneNodeId: fillTarget.nodeId,
					origLayer: structuredClone(fillSel),
					localToArt: fillTarget.localToArt,
					artToLocal: fillTarget.artToLocal,
					part: hit.part,
					vertexId: hit.vertexId,
					arm: hit.part === 'tangent' ? hit.arm : undefined,
					baseMesh: structuredClone(mesh),
					nextMesh: structuredClone(mesh),
					moved: false
				}
				drawOverlay()
				return
			}
			const { lx, ly } = artToTargetLocal(fillTarget, ax, ay)
			const padLocal = 6 * fillTarget.localUnitsPerArtPx
			if (
				lx >= bounds.minX - padLocal &&
				lx <= bounds.maxX + padLocal &&
				ly >= bounds.minY - padLocal &&
				ly <= bounds.maxY + padLocal
			) {
				const inserted = insertMeshIntersectionAt(mesh, lx, ly)
				st.setSelectedMeshVertexId(inserted.vertexId)
				st.updateLayerGradientMesh(
					fillSel.id,
					inserted.mesh,
					true,
					'Add Mesh Point',
					fillTarget.nodeId
				)
				drawOverlay()
				return
			}
		}
		if (isMeshTool) {
			showToast('Click a vector shape to create or edit its Gradient Mesh', 'info')
			return
		}

		// Phase 4: Freeform Gradient & On-Canvas Gradient Annotator (shapeSpec AND VectorGroup nodes!)
		if (fillTarget && !fillTarget.layer.locked) {
			const fillSel = fillTarget.layer
			const paint = fillTarget.appearance.fills[0]?.paint ?? null
			const bounds = getEditableTargetLocalBounds(fillTarget)
			if (paint?.kind === 'freeform-gradient') {
				const hit = hitTestFreeformAnnotator(
					fillSel,
					paint,
					bounds,
					sx,
					sy,
					camRef.current,
					st.selectedFreeformStopId,
					fillTarget.localToArt
				)
				if (hit) {
					if (e.altKey && hit.part === 'point' && paint.points.length > 2) {
						const pruned = {
							...paint,
							points: paint.points.filter((p) => p.id !== hit.stopId)
						}
						st.setSelectedFreeformStopId(pruned.points[0]?.id ?? null)
						st.updateLayerVectorFillPaint(
							fillSel.id,
							pruned,
							true,
							'Remove Freeform Point',
							fillTarget.nodeId
						)
						drawOverlay()
						return
					}
					st.setSelectedFreeformStopId(hit.stopId)
					dragStateRef.current = {
						kind: 'vector-freeform-drag',
						layerId: fillSel.id,
						sceneNodeId: fillTarget.nodeId,
						origLayer: structuredClone(fillSel),
						localToArt: fillTarget.localToArt,
						artToLocal: fillTarget.artToLocal,
						part: hit.part,
						stopId: hit.stopId,
						bounds,
						baseAppearance: structuredClone(fillTarget.appearance),
						nextPaint: structuredClone(paint),
						moved: false
					}
					drawOverlay()
					return
				}
				const { lx, ly } = artToTargetLocal(fillTarget, ax, ay)
				if (lx >= bounds.minX && lx <= bounds.maxX && ly >= bounds.minY && ly <= bounds.maxY) {
					const u = (lx - bounds.minX) / Math.max(1e-4, bounds.maxX - bounds.minX)
					const v = (ly - bounds.minY) / Math.max(1e-4, bounds.maxY - bounds.minY)
					const added = addFreeformStop(paint, u, v, st.brushColor, 1)
					st.setSelectedFreeformStopId(added.stopId)
					st.updateLayerVectorFillPaint(
						fillSel.id,
						added.paint,
						true,
						'Add Freeform Point',
						fillTarget.nodeId
					)
					drawOverlay()
					return
				}
			}

			if (
				paint &&
				(paint.kind === 'linear-gradient' ||
					paint.kind === 'radial-gradient' ||
					paint.kind === 'conic-gradient')
			) {
				const hit = hitTestVectorGradientAnnotator(
					fillSel,
					paint,
					bounds,
					sx,
					sy,
					camRef.current,
					fillTarget.localToArt
				)
				if (hit) {
					if (hit.part === 'bar') {
						const nextStops = [
							...paint.stops,
							{ offset: hit.t, color: st.brushColor, opacity: 1 }
						].sort((a, b) => a.offset - b.offset)
						const newIdx = nextStops.findIndex((s) => Math.abs(s.offset - hit.t) < 1e-5)
						const nextPaint = { ...structuredClone(paint), stops: nextStops }
						st.setSelectedGradientStopIndex(newIdx >= 0 ? newIdx : null)
						st.updateLayerVectorFillPaint(
							fillSel.id,
							nextPaint,
							true,
							'Add Gradient Stop',
							fillTarget.nodeId
						)
						dragStateRef.current = {
							kind: 'vector-gradient-annotator',
							layerId: fillSel.id,
							sceneNodeId: fillTarget.nodeId,
							origLayer: structuredClone(fillSel),
							localToArt: fillTarget.localToArt,
							artToLocal: fillTarget.artToLocal,
							part: 'stop',
							stopIndex: newIdx >= 0 ? newIdx : 1,
							bounds,
							baseAppearance: structuredClone(fillTarget.appearance),
							nextPaint,
							moved: false
						}
						drawOverlay()
						return
					}
					const dragPart =
						hit.part === 'start' && paint.kind === 'radial-gradient' && e.altKey
							? 'focal'
							: hit.part
					if (hit.part === 'stop') st.setSelectedGradientStopIndex(hit.index)
					else if (hit.part === 'start') st.setSelectedGradientStopIndex(0)
					else if (hit.part === 'end') st.setSelectedGradientStopIndex(paint.stops.length - 1)
					dragStateRef.current = {
						kind: 'vector-gradient-annotator',
						layerId: fillSel.id,
						sceneNodeId: fillTarget.nodeId,
						origLayer: structuredClone(fillSel),
						localToArt: fillTarget.localToArt,
						artToLocal: fillTarget.artToLocal,
						part: dragPart,
						stopIndex: hit.part === 'stop' || hit.part === 'midpoint' ? hit.index : undefined,
						bounds,
						baseAppearance: structuredClone(fillTarget.appearance),
						nextPaint: structuredClone(paint),
						moved: false
					}
					drawOverlay()
					return
				}
			}
		}

		const gradKind = st.fillToolMode === 'bucket' ? 'linear' : st.fillToolMode
		dragStateRef.current = {
			kind: 'gradient',
			startAx: ax,
			startAy: ay,
			gradKind
		}
		draftRef.current.draftGradient = {
			x0: ax,
			y0: ay,
			x1: ax,
			y1: ay,
			kind: gradKind
		}
		drawOverlay()
		return
	}

	if (activeTool === 'perspective-grid') {
		const grid = activeDoc.perspectiveGrid
		const hitHandle = hitTestPerspectiveGridHandle(activeDoc, sx, sy, camRef.current)
		if (hitHandle && grid) {
			setIsDraggingOverlay(true)
			dragStateRef.current = {
				kind: 'perspective-grid-handle',
				part: hitHandle.part,
				startAx: ax,
				startAy: ay,
				origGrid: structuredClone(grid),
				moved: false
			}
			drawOverlay()
			return
		}
		const picked = compositorRef.current?.hitTestLayerAt(activeDoc, ax, ay) ?? null
		if (picked) {
			selectLayer(picked.id)
			if (!isVectorCapableLayer(picked, activeDoc.brandKit)) {
				showToast(
					picked.kind === 'text'
						? 'Convert text to outlines (Ctrl+Shift+O) to project onto Perspective Grid'
						: 'Perspective Grid projects vector shapes & groups — click a vector layer or drag grid handles',
					'info'
				)
			}
			drawOverlay()
		} else if (!grid?.visible) {
			useStudioStore.getState().togglePerspectiveGrid()
			showToast(
				'Perspective Grid shown — drag vanishing-point handles or select a vector to Project',
				'info'
			)
		}
		pointerDownActiveRef.current = false
		return
	}

	if (activeTool === 'graph') {
		if (!e.shiftKey) {
			const picked = compositorRef.current?.hitTestLayerAt(activeDoc, ax, ay) ?? null
			if (picked?.vectorScene?.root.graphSpec) {
				selectLayer(picked.id)
				useStudioStore.getState().setGraphDataPanelOpen(true)
				pointerDownActiveRef.current = false
				drawOverlay()
				return
			}
		}
		setIsDraggingOverlay(true)
		dragStateRef.current = {
			kind: 'graph-frame',
			startAx: ax,
			startAy: ay,
			curAx: ax,
			curAy: ay,
			moved: false
		}
		draftRef.current.draftGraphFrame = { x0: ax, y0: ay, x1: ax, y1: ay }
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
		const pSnap =
			activeDoc.perspectiveGrid?.visible &&
			activeDoc.perspectiveGrid.snapEnabled &&
			activeDoc.perspectiveGrid.activePlane !== 'none'
				? snapArtPointToPerspectiveGrid(
						activeDoc.perspectiveGrid,
						ax,
						ay,
						14 / Math.max(0.25, camRef.current.zoom)
					)
				: { x: ax, y: ay }
		dragStateRef.current = { kind: 'shape', startAx: pSnap.x, startAy: pSnap.y }
		draftRef.current.draftShape = { x0: pSnap.x, y0: pSnap.y, x1: pSnap.x, y1: pSnap.y }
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

	// 3D Light Tool (K): clicking canvas never dead-clicks — enables Relight & places/moves light at cursor!
	if (activeTool === 'light') {
		const stLight = useStudioStore.getState()
		const nx = Math.max(0.02, Math.min(0.98, ax / Math.max(1, activeDoc.width)))
		const ny = Math.max(0.02, Math.min(0.98, ay / Math.max(1, activeDoc.height)))
		if (!activeDoc.relight.enabled) {
			stLight.updateRelight({ enabled: true })
		}
		const existingLights = getActiveDocument(useStudioStore.getState()).relight.lights
		const activeLight =
			existingLights.find((l) => l.id === stLight.selectedLightId) ?? existingLights[0]
		const has3DMaps = activeDoc.layers.some((l) =>
			Boolean(l.perception?.normalDataUrl || l.impastoHeightDataUrl)
		)
		if (activeLight && !e.shiftKey) {
			setSelectedLightId(activeLight.id)
			stLight.updateLight(activeLight.id, { x: nx, y: ny, enabled: true }, true)
			dragStateRef.current = {
				kind: 'light',
				lightId: activeLight.id,
				zMode: false,
				startSy: sy,
				origZ: activeLight.z
			}
			if (!has3DMaps) {
				showToast(
					'3D Light placed — generate Normals/Depth in Relight for full 3D surface shading',
					'info'
				)
			}
		} else {
			stLight.addLight()
			const afterLights = getActiveDocument(useStudioStore.getState()).relight.lights
			const added = afterLights[afterLights.length - 1]
			if (added) {
				setSelectedLightId(added.id)
				stLight.updateLight(added.id, { x: nx, y: ny, enabled: true }, true)
				dragStateRef.current = {
					kind: 'light',
					lightId: added.id,
					zMode: false,
					startSy: sy,
					origZ: added.z
				}
			}
			showToast(
				has3DMaps
					? 'Added 3D Light at cursor'
					: 'Added 3D Light — generate Normals/Depth in Relight for full 3D shading',
				'info'
			)
		}
		pushSceneToCompositor()
		drawOverlay()
		return
	}

	const selLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)

	// Illustrator Cubic Bézier Pen Tool (P) + Pencil / Smooth / Path Eraser / Scissors / Knife
	if (activeTool === 'pen') {
		const d = draftRef.current

		// Phase 2 Scissors Tool: click any anchor or segment to open/split path (shapeSpec OR VectorGroup child!)
		if (!d.penDraft && penMode === 'scissors') {
			const stPen = useStudioStore.getState()
			let targetEdit = resolveActiveEditableVectorTarget(
				activeDoc,
				stPen.selectedVectorTargets,
				stPen.vectorIsolation
			)
			if (!targetEdit) {
				targetEdit = pickEditableVectorTargetAt(
					activeDoc,
					ax,
					ay,
					12 / Math.max(0.25, camRef.current.zoom),
					stPen.outlineView
				)
				if (targetEdit) {
					if (targetEdit.kind === 'scene-node' && targetEdit.nodeId) {
						stPen.setSelectedVectorTargets([
							{ kind: 'node', layerId: targetEdit.layer.id, nodeId: targetEdit.nodeId }
						])
					} else {
						selectLayer(targetEdit.layer.id)
					}
				}
			}
			if (!targetEdit || targetEdit.layer.locked) {
				showToast('Click directly on a vector path to cut with Scissors', 'info')
				return
			}
			const loc = artToTargetLocal(targetEdit, ax, ay)
			const tol = hitToleranceForTarget(targetEdit, camRef.current.zoom, 12)
			const res = splitPathWithScissors(targetEdit.path, loc.lx, loc.ly, tol)
			if (!res.split) {
				showToast('Click directly on a path edge or interior anchor to split', 'info')
				return
			}
			setSelectedNodeIds(res.splitNodeId ? [res.splitNodeId] : [])
			updateVectorPathSpec(targetEdit.layer.id, res.spec, {
				reframe: true,
				commit: true,
				label: 'Scissors Split',
				sceneNodeId: targetEdit.nodeId
			})
			showToast(
				res.spec.subPaths.length > targetEdit.path.subPaths.length
					? `Split into ${res.spec.subPaths.length} open paths`
					: 'Opened closed path at cut point',
				'success'
			)
			drawOverlay()
			return
		}

		// Phase 2 + M1 Freehand Vector Tools: Pencil, Smooth, Scrub Join, Path Eraser, Knife
		if (
			!d.penDraft &&
			(penMode === 'pencil' ||
				penMode === 'smooth' ||
				penMode === 'join' ||
				penMode === 'path-eraser' ||
				penMode === 'knife')
		) {
			const stFree = useStudioStore.getState()
			let freeTarget: EditableVectorTarget | null = null
			if (penMode === 'smooth' || penMode === 'path-eraser') {
				freeTarget =
					resolveActiveEditableVectorTarget(
						activeDoc,
						stFree.selectedVectorTargets,
						stFree.vectorIsolation
					) ??
					pickEditableVectorTargetAt(
						activeDoc,
						ax,
						ay,
						14 / Math.max(0.25, camRef.current.zoom),
						stFree.outlineView
					)
				if (!freeTarget || freeTarget.layer.locked) {
					showToast(
						penMode === 'smooth'
							? 'Select an unlocked vector path first to Smooth'
							: 'Select an unlocked vector path first for Path Eraser',
						'info'
					)
					return
				}
				if (freeTarget.kind === 'scene-node' && freeTarget.nodeId) {
					stFree.setSelectedVectorTargets([
						{ kind: 'node', layerId: freeTarget.layer.id, nodeId: freeTarget.nodeId }
					])
				} else if (freeTarget.layer.id !== activeDoc.selectedLayerId) {
					selectLayer(freeTarget.layer.id)
				}
			}
			const startPt = { x: ax, y: ay }
			dragStateRef.current = {
				kind: 'vector-freehand',
				mode: penMode,
				layerId: freeTarget?.layer.id ?? selLayer?.id ?? null,
				sceneNodeId: freeTarget?.nodeId,
				artToLocal: freeTarget?.artToLocal,
				localUnitsPerArtPx: freeTarget?.localUnitsPerArtPx,
				artPoints: [startPt]
			}
			d.freehandVectorPts = [startPt]
			d.freehandVectorMode = penMode
			d.hudText =
				penMode === 'pencil'
					? 'Vector Pencil'
					: penMode === 'smooth'
						? 'Smooth Path'
						: penMode === 'join'
							? 'Scrub Join'
							: penMode === 'path-eraser'
								? 'Path Eraser'
								: 'Knife Slice'
			drawOverlay()
			return
		}

		const isEditSubMode =
			!d.penDraft &&
			(penMode === 'add-anchor' || penMode === 'delete-anchor' || penMode === 'convert-anchor')

		if (isEditSubMode) {
			const stEdit = useStudioStore.getState()
			let editTarget =
				resolveActiveEditableVectorTarget(
					activeDoc,
					stEdit.selectedVectorTargets,
					stEdit.vectorIsolation
				) ??
				pickEditableVectorTargetAt(
					activeDoc,
					ax,
					ay,
					10 / Math.max(0.25, camRef.current.zoom),
					stEdit.outlineView
				)
			if (!editTarget) {
				showToast('Click a vector path or group shape first', 'info')
				return
			}
			if (editTarget.layer.locked) {
				showToast(`"${editTarget.layer.name}" is locked`, 'info')
				return
			}
			if (editTarget.kind === 'scene-node' && editTarget.nodeId) {
				stEdit.setSelectedVectorTargets([
					{ kind: 'node', layerId: editTarget.layer.id, nodeId: editTarget.nodeId }
				])
			} else if (editTarget.layer.id !== activeDoc.selectedLayerId) {
				selectLayer(editTarget.layer.id)
			}
			const basePath = structuredClone(editTarget.path)
			const { lx, ly } = artToTargetLocal(editTarget, ax, ay)
			const tol = hitToleranceForTarget(editTarget, camRef.current.zoom, 10)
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
				updateVectorPathSpec(editTarget.layer.id, nextPath, {
					reframe: true,
					commit: true,
					label: 'Add Anchor',
					sceneNodeId: editTarget.nodeId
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
					editTarget.layer.id,
					{ ...basePath, subPaths: nextSubs },
					{ reframe: true, commit: true, label: 'Delete Anchor', sceneNodeId: editTarget.nodeId }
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
						layerId: editTarget.layer.id,
						sceneNodeId: editTarget.nodeId,
						origLayer: structuredClone(editTarget.layer),
						localToArt: editTarget.localToArt,
						artToLocal: editTarget.artToLocal,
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
						layerId: editTarget.layer.id,
						sceneNodeId: editTarget.nodeId,
						origLayer: structuredClone(editTarget.layer),
						localToArt: editTarget.localToArt,
						artToLocal: editTarget.artToLocal,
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

		// Seamless Pen Reselection & Handle Editing on existing vector paths & VectorGroup child paths!
		if (!d.penDraft) {
			const stPenNow = useStudioStore.getState()
			let targetEdit = resolveActiveEditableVectorTarget(
				activeDoc,
				stPenNow.selectedVectorTargets,
				stPenNow.vectorIsolation
			)
			const tryHitTarget = (tgt: EditableVectorTarget, selIdsForHandles: readonly string[]) => {
				const bp = structuredClone(tgt.path)
				const loc = artToTargetLocal(tgt, ax, ay)
				const vis = collectVisibleHandleNodeIds(bp, selIdsForHandles)
				const h = hitTestVectorPath(
					bp,
					loc.lx,
					loc.ly,
					hitToleranceForTarget(tgt, camRef.current.zoom, 10),
					vis
				)
				return { basePath: bp, localPt: loc, hit: h }
			}

			let res = targetEdit ? tryHitTarget(targetEdit, selectedNodeIds) : null

			// Ctrl/Cmd+Click can also pick any unselected vector layer or VectorGroup child under cursor
			if ((!res || !res.hit) && (e.ctrlKey || e.metaKey)) {
				const picked = pickEditableVectorTargetAt(
					activeDoc,
					ax,
					ay,
					10 / Math.max(0.25, camRef.current.zoom),
					stPenNow.outlineView
				)
				if (picked) {
					if (picked.kind === 'scene-node' && picked.nodeId) {
						stPenNow.setSelectedVectorTargets([
							{ kind: 'node', layerId: picked.layer.id, nodeId: picked.nodeId }
						])
						setSelectedNodeIds([])
					} else if (picked.layer.id !== targetEdit?.layer.id) {
						selectLayer(picked.layer.id)
						setSelectedNodeIds([])
					}
					targetEdit = picked
					res = tryHitTarget(picked, [])
				}
			}

			if (targetEdit && res?.hit) {
				const { basePath, localPt, hit } = res
				if (hit.kind === 'handle') {
					setSelectedNodeIds([hit.nodeId])
					dragStateRef.current = {
						kind: 'vector-handle-drag',
						layerId: targetEdit.layer.id,
						sceneNodeId: targetEdit.nodeId,
						origLayer: structuredClone(targetEdit.layer),
						localToArt: targetEdit.localToArt,
						artToLocal: targetEdit.artToLocal,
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
							layerId: targetEdit.layer.id,
							sceneNodeId: targetEdit.nodeId,
							origLayer: structuredClone(targetEdit.layer),
							localToArt: targetEdit.localToArt,
							artToLocal: targetEdit.artToLocal,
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

					// Clicking an open path endpoint (standalone shapeSpec) resumes extending that open subpath
					if (
						targetEdit.kind === 'shape-spec' &&
						!e.ctrlKey &&
						!e.metaKey &&
						!e.shiftKey &&
						(hit.isFirstOfOpen || hit.isLastOfOpen)
					) {
						const origSub = basePath.subPaths.find((s) => s.id === hit.subPathId)
						if (origSub && origSub.nodes.length >= 2) {
							const orderedSub = hit.isFirstOfOpen ? reverseSubPath(origSub) : origSub
							const artNodes = orderedSub.nodes.map((n) => {
								const aPt = targetLocalToArt(targetEdit!, n.x, n.y)
								const inTip = targetLocalToArt(targetEdit!, n.x + n.inX, n.y + n.inY)
								const outTip = targetLocalToArt(targetEdit!, n.x + n.outX, n.y + n.outY)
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
								resume: { layerId: targetEdit.layer.id, subPathId: origSub.id }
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
						layerId: targetEdit.layer.id,
						sceneNodeId: targetEdit.nodeId,
						origLayer: structuredClone(targetEdit.layer),
						localToArt: targetEdit.localToArt,
						artToLocal: targetEdit.artToLocal,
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
						updateVectorPathSpec(targetEdit.layer.id, nextPath, {
							reframe: true,
							commit: true,
							label: 'Add Anchor',
							sceneNodeId: targetEdit.nodeId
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
								layerId: targetEdit.layer.id,
								sceneNodeId: targetEdit.nodeId,
								origLayer: structuredClone(targetEdit.layer),
								localToArt: targetEdit.localToArt,
								artToLocal: targetEdit.artToLocal,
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
		let pt =
			e.shiftKey && lastNode
				? snapSegmentAngle45({ x: lastNode.x, y: lastNode.y }, { x: ax, y: ay })
				: { x: ax, y: ay }
		if (__store.snapEnabled && !e.altKey) {
			const snapped = snapVectorArtPoint(activeDoc, pt.x, pt.y, {
				toleranceArtPx: 8 / Math.max(0.25, camRef.current.zoom)
			})
			if (snapped) {
				pt = { x: snapped.x, y: snapped.y }
				d.vectorSnap = snapped
			} else {
				d.vectorSnap = null
			}
		}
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

	// Illustrator Direct Select / Node Editor (A) — supports Vector Paths, Live Corners & Per-Layer Vector Masks!
	// M1: Interactive Click-A -> Click-B Blend Tool (plus direct Blend Spine editing!)
	if (activeTool === 'blend') {
		const st = useStudioStore.getState()
		const selLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
		// Allow editing spine directly if a Blend layer is selected
		if (selLayer?.vectorScene?.root.blendSpec && !selLayer.locked) {
			const spine = resolveBlendSpinePath(selLayer)
			if (spine) {
				const vb = selLayer.vectorScene.viewBox
				const loc = artToLayerPx(selLayer, ax, ay)
				const sxScene = vb.x + (loc.lx / Math.max(1, selLayer.width)) * vb.width
				const syScene = vb.y + (loc.ly / Math.max(1, selLayer.height)) * vb.height
				const minSc = Math.max(
					0.1,
					Math.min(Math.abs(selLayer.scaleX || 1), Math.abs(selLayer.scaleY || 1))
				)
				const tolScene =
					(10 / Math.max(0.1, camRef.current.zoom * minSc)) *
					(vb.width / Math.max(1, selLayer.width))
				const visSpine = collectVisibleHandleNodeIds(spine, selectedNodeIds)
				const sHit = hitTestVectorPath(spine, sxScene, syScene, tolScene, visSpine)
				if (sHit) {
					const clonedSpine = structuredClone(spine)
					if (sHit.kind === 'handle' || sHit.kind === 'anchor') {
						setSelectedNodeIds([sHit.nodeId])
						dragStateRef.current = {
							kind: 'vector-blend-spine-drag',
							layerId: selLayer.id,
							part: sHit.kind,
							subPathId: sHit.subPathId,
							nodeId: sHit.nodeId,
							which: sHit.kind === 'handle' ? sHit.which : undefined,
							startSx: sxScene,
							startSy: syScene,
							baseSpine: clonedSpine,
							nextSpine: clonedSpine,
							moved: false
						}
						drawOverlay()
						return
					}
					if (sHit.kind === 'segment') {
						dragStateRef.current = {
							kind: 'vector-blend-spine-drag',
							layerId: selLayer.id,
							part: 'segment',
							subPathId: sHit.subPathId,
							segIndex: sHit.segIndex,
							t: sHit.t,
							startSx: sxScene,
							startSy: syScene,
							baseSpine: clonedSpine,
							nextSpine: clonedSpine,
							moved: false
						}
						drawOverlay()
						return
					}
				}
			}
		}

		// Click-A -> Click-B vector layer picker
		let picked: Layer | null = null
		for (let i = activeDoc.layers.length - 1; i >= 0; i--) {
			const cand = activeDoc.layers[i]!
			if (!cand.visible || cand.locked || !isVectorCapableLayer(cand, activeDoc.brandKit)) continue
			const { lx, ly } = artToLayerPx(cand, ax, ay)
			if (lx >= -6 && lx <= cand.width + 6 && ly >= -6 && ly <= cand.height + 6) {
				picked = cand
				break
			}
		}
		if (!picked) {
			st.setBlendPickFirstLayerId(null)
			drawOverlay()
			return
		}
		if (!st.blendPickFirstLayerId) {
			st.setBlendPickFirstLayerId(picked.id)
			selectLayer(picked.id)
			showToast(`Blend start: "${picked.name}" · Click a second vector shape`, 'info')
			drawOverlay()
			return
		}
		if (st.blendPickFirstLayerId === picked.id) {
			return
		}
		const firstId = st.blendPickFirstLayerId
		st.setBlendPickFirstLayerId(null)
		st.makeVectorBlend([firstId, picked.id])
		drawOverlay()
		return
	}

	// M1: Non-Destructive Intertwine Tool (Click crossing to flip over/under, or drag lasso!)
	if (activeTool === 'intertwine') {
		const st = useStudioStore.getState()
		let target = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
		const hasWeaveGroup = Boolean(
			target?.vectorScene && target.vectorScene.root.children.length >= 2 && !target.locked
		)
		if (!hasWeaveGroup) {
			const createdId = st.makeVectorIntertwine()
			if (!createdId) {
				showToast('Select 2+ overlapping vector shapes first to Intertwine', 'info')
			}
			drawOverlay()
			return
		}
		if (target && target.vectorScene && !target.vectorScene.root.intertwine?.enabled) {
			st.makeVectorIntertwine([target.id])
			target = getActiveDocument(useStudioStore.getState()).layers.find((l) => l.id === target!.id)
		}
		if (target && target.vectorScene) {
			dragStateRef.current = {
				kind: 'intertwine-lasso',
				layerId: target.id,
				startAx: ax,
				startAy: ay,
				artPoints: [{ x: ax, y: ay }],
				reverse: e.altKey,
				dragged: false
			}
			draftRef.current.intertwineLassoPts = null
			drawOverlay()
		}
		return
	}

	// M2: Universal Touch Type Tool (Shift+T) — per-glyph drag, corner scale, and lollipop rotation
	if (activeTool === 'touch-type') {
		const st = useStudioStore.getState()
		let target = activeDoc.layers.find(
			(l) => l.id === activeDoc.selectedLayerId && l.kind === 'text' && l.textStyle && !l.locked
		)
		if (!target) {
			const hit = compositorRef.current?.hitTestLayerAt(activeDoc, ax, ay) ?? null
			if (hit && hit.kind === 'text' && hit.textStyle && !hit.locked) {
				selectLayer(hit.id)
				target = hit
			}
		}
		if (!target || !target.textStyle) {
			showToast('Click a live Text layer to sculpt individual letters', 'info')
			return
		}
		const { lx, ly } = artToLayerPx(target, ax, ay)
		const glyphs = layoutTextGlyphs(target.textStyle, target.width, target.height)
		const minScale = Math.max(
			0.1,
			Math.min(Math.abs(target.scaleX || 1), Math.abs(target.scaleY || 1))
		)
		const handleTol = 11 / Math.max(0.25, camRef.current.zoom * minScale)
		const rotateStem = 20 / Math.max(0.25, camRef.current.zoom * minScale)
		const hit = hitTestTouchTypeGlyph(glyphs, lx, ly, st.selectedGlyphIndex, handleTol, rotateStem)
		if (!hit) {
			st.setSelectedGlyphIndex(null)
			drawOverlay()
			return
		}
		st.setSelectedGlyphIndex(hit.glyphIndex)
		const baseTr = target.textStyle.glyphTransforms?.[hit.glyphIndex] ?? {
			...DEFAULT_GLYPH_TRANSFORM
		}
		const startAngle = Math.atan2(ly - hit.glyph.cy, lx - hit.glyph.cx)
		const startDist = Math.max(6, Math.hypot(lx - hit.glyph.cx, ly - hit.glyph.cy))
		dragStateRef.current = {
			kind: 'touch-type-glyph',
			layerId: target.id,
			glyphIndex: hit.glyphIndex,
			part: hit.part,
			startLx: lx,
			startLy: ly,
			centerLx: hit.glyph.cx,
			centerLy: hit.glyph.cy,
			startAngle,
			startDist,
			baseTransform: { ...baseTr },
			moved: false
		}
		drawOverlay()
		return
	}

	// M2: 6-Mode Symbol Sprayer Tool (Shift+S)
	if (activeTool === 'symbol-sprayer') {
		const st = useStudioStore.getState()
		st.applySymbolSprayerAtStroke([{ x: ax, y: ay }], { altReverse: e.altKey, commit: false })
		dragStateRef.current = {
			kind: 'symbol-sprayer',
			altReverse: e.altKey,
			lastAx: ax,
			lastAy: ay,
			moved: true
		}
		pushSceneToCompositor()
		drawOverlay()
		return
	}

	// M2: Multi-Artboard Desk Tool (Shift+O)
	if (activeTool === 'artboard') {
		const st = useStudioStore.getState()
		const hit = hitTestArtboards(activeDoc, sx, sy, camRef.current)
		if (hit) {
			st.setActiveArtboardId(hit.artboard.id)
			if (hit.part === 'body') {
				dragStateRef.current = {
					kind: 'artboard-move',
					artboardId: hit.artboard.id,
					startAx: ax,
					startAy: ay,
					lastAx: ax,
					lastAy: ay,
					origX: hit.artboard.x,
					origY: hit.artboard.y,
					duplicateMode: e.altKey,
					moved: false
				}
			} else {
				dragStateRef.current = {
					kind: 'artboard-resize',
					artboardId: hit.artboard.id,
					handle: hit.part,
					startAx: ax,
					startAy: ay,
					origRect: {
						x: hit.artboard.x,
						y: hit.artboard.y,
						width: hit.artboard.width,
						height: hit.artboard.height
					},
					moved: false
				}
			}
			drawOverlay()
			return
		}
		// Drag on empty desk creates a brand new Artboard
		dragStateRef.current = {
			kind: 'artboard-new',
			startAx: ax,
			startAy: ay,
			curAx: ax,
			curAy: ay
		}
		draftRef.current.draftArtboardRect = { x: ax, y: ay, width: 0, height: 0 }
		drawOverlay()
		return
	}

	if (activeTool === 'direct-select' || activeTool === 'width') {
		const hitToleranceFor = (layer: Layer) => {
			const minScale = Math.max(
				0.1,
				Math.min(Math.abs(layer.scaleX || 1), Math.abs(layer.scaleY || 1))
			)
			return 10 / Math.max(0.1, camRef.current.zoom * minScale)
		}

		// 1. Direct-edit Per-Layer Vector Mask (`layer.vectorMask`) on ANY layer (photo, RAW, 3D PBR, group)!
		if (layerEditTarget === 'vector-mask' && selLayer?.vectorMask) {
			if (selLayer.locked) {
				showToast(`"${selLayer.name}" is locked`, 'info')
				return
			}
			const maskPath = structuredClone(selLayer.vectorMask)
			const loc = artToLayerPx(selLayer, ax, ay)
			const vis = collectVisibleHandleNodeIds(maskPath, selectedNodeIds)
			const hit = hitTestVectorPath(maskPath, loc.lx, loc.ly, hitToleranceFor(selLayer), vis)
			if (hit) {
				if (hit.kind === 'handle') {
					setSelectedNodeIds([hit.nodeId])
					dragStateRef.current = {
						kind: 'vector-handle-drag',
						layerId: selLayer.id,
						subPathId: hit.subPathId,
						nodeId: hit.nodeId,
						which: hit.which,
						basePath: maskPath,
						moved: false,
						isVectorMask: true
					}
					drawOverlay()
					return
				}
				if (hit.kind === 'anchor') {
					if (e.altKey) {
						setSelectedNodeIds([hit.nodeId])
						dragStateRef.current = {
							kind: 'vector-handle-drag',
							layerId: selLayer.id,
							subPathId: hit.subPathId,
							nodeId: hit.nodeId,
							which: 'out',
							basePath: maskPath,
							pullFromAnchor: true,
							moved: false,
							isVectorMask: true
						}
						drawOverlay()
						return
					}
					const nextSelected = e.shiftKey
						? selectedNodeIds.includes(hit.nodeId)
							? selectedNodeIds.filter((id) => id !== hit.nodeId)
							: [...selectedNodeIds, hit.nodeId]
						: selectedNodeIds.includes(hit.nodeId)
							? selectedNodeIds
							: [hit.nodeId]
					setSelectedNodeIds(nextSelected)
					const origPositions: Record<string, { x: number; y: number }> = {}
					const nextSet = new Set(nextSelected)
					for (const sub of maskPath.subPaths) {
						for (const node of sub.nodes) {
							if (nextSet.has(node.id)) origPositions[node.id] = { x: node.x, y: node.y }
						}
					}
					dragStateRef.current = {
						kind: 'vector-node-move',
						layerId: selLayer.id,
						startLx: loc.lx,
						startLy: loc.ly,
						basePath: maskPath,
						origPositions,
						moved: false,
						isVectorMask: true
					}
					drawOverlay()
					return
				}
				if (hit.kind === 'segment') {
					const sub = maskPath.subPaths.find((s) => s.id === hit.subPathId)
					if (sub && sub.nodes.length >= 2) {
						const a = sub.nodes[hit.segIndex]!
						const b = sub.nodes[(hit.segIndex + 1) % sub.nodes.length]!
						setSelectedNodeIds([a.id, b.id])
						dragStateRef.current = {
							kind: 'vector-segment-bend',
							layerId: selLayer.id,
							subPathId: hit.subPathId,
							segIndex: hit.segIndex,
							t: hit.t,
							startLx: loc.lx,
							startLy: loc.ly,
							basePath: maskPath,
							moved: false,
							isVectorMask: true
						}
						drawOverlay()
						return
					}
				}
			}
			dragStateRef.current = {
				kind: 'vector-node-marquee',
				layerId: selLayer.id,
				startAx: ax,
				startAy: ay,
				additive: e.shiftKey,
				baseNodeIds: selectedNodeIds,
				isVectorMask: true
			}
			draftRef.current.nodeMarquee = { x0: ax, y0: ay, x1: ax, y1: ay }
			drawOverlay()
			return
		}

		// 1A. Direct-edit Live Blend Spine curve (`vectorScene.root.blendSpec.spine`)!
		if (selLayer?.vectorScene?.root.blendSpec && !selLayer.locked) {
			const spine = resolveBlendSpinePath(selLayer)
			if (spine) {
				const vb = selLayer.vectorScene.viewBox
				const loc = artToLayerPx(selLayer, ax, ay)
				const sxScene = vb.x + (loc.lx / Math.max(1, selLayer.width)) * vb.width
				const syScene = vb.y + (loc.ly / Math.max(1, selLayer.height)) * vb.height
				const tolScene = hitToleranceFor(selLayer) * (vb.width / Math.max(1, selLayer.width))
				const visSpine = collectVisibleHandleNodeIds(spine, selectedNodeIds)
				const sHit = hitTestVectorPath(spine, sxScene, syScene, tolScene, visSpine)
				if (sHit) {
					const clonedSpine = structuredClone(spine)
					if (sHit.kind === 'handle' || sHit.kind === 'anchor') {
						setSelectedNodeIds([sHit.nodeId])
						dragStateRef.current = {
							kind: 'vector-blend-spine-drag',
							layerId: selLayer.id,
							part: sHit.kind,
							subPathId: sHit.subPathId,
							nodeId: sHit.nodeId,
							which: sHit.kind === 'handle' ? sHit.which : undefined,
							startSx: sxScene,
							startSy: syScene,
							baseSpine: clonedSpine,
							nextSpine: clonedSpine,
							moved: false
						}
						drawOverlay()
						return
					}
					if (sHit.kind === 'segment') {
						dragStateRef.current = {
							kind: 'vector-blend-spine-drag',
							layerId: selLayer.id,
							part: 'segment',
							subPathId: sHit.subPathId,
							segIndex: sHit.segIndex,
							t: sHit.t,
							startSx: sxScene,
							startSy: syScene,
							baseSpine: clonedSpine,
							nextSpine: clonedSpine,
							moved: false
						}
						drawOverlay()
						return
					}
				}
			}
		}

		// 1B. Variable-Width Stroke Tool (Shift+W): supports BOTH shapeSpec AND VectorGroup child paths!
		const stDs = useStudioStore.getState()
		let activeTarget: EditableVectorTarget | null = resolveActiveEditableVectorTarget(
			activeDoc,
			stDs.selectedVectorTargets,
			stDs.vectorIsolation
		)
		if ((activeTool === 'width' || __store.widthToolActive) && !activeTarget) {
			const pickedW = pickEditableVectorTargetAt(
				activeDoc,
				ax,
				ay,
				18 / Math.max(0.25, camRef.current.zoom),
				stDs.outlineView
			)
			if (pickedW) {
				activeTarget = pickedW
				if (pickedW.kind === 'scene-node' && pickedW.nodeId) {
					stDs.setSelectedVectorTargets([
						{ kind: 'node', layerId: pickedW.layer.id, nodeId: pickedW.nodeId }
					])
				} else {
					selectLayer(pickedW.layer.id)
				}
			}
		}
		if (
			(activeTool === 'width' || __store.widthToolActive) &&
			activeTarget &&
			!activeTarget.layer.locked
		) {
			const { lx, ly } = artToTargetLocal(activeTarget, ax, ay)
			const proj = projectPointOntoPath(activeTarget.path, lx, ly)
			const hitTol = hitToleranceForTarget(activeTarget, camRef.current.zoom, 24)
			if (proj && proj.dist <= hitTol) {
				const app = structuredClone(activeTarget.appearance)
				if (app.strokes.length === 0) {
					app.strokes.push({
						id: makeId('vstrk'),
						visible: true,
						opacity: 1,
						blendMode: 'normal',
						paint: {
							kind: 'solid',
							color:
								activeTarget.layer.shapeSpec?.strokeColor &&
								activeTarget.layer.shapeSpec.strokeColor !== 'none'
									? activeTarget.layer.shapeSpec.strokeColor
									: '#201815'
						},
						width: Math.max(6, activeTarget.layer.shapeSpec?.strokeWidth || 6),
						align: 'center',
						cap: 'round',
						join: 'round',
						miterLimit: 4
					})
				}
				const stroke0 = app.strokes[0]!
				if (stroke0.width < 1) stroke0.width = 6
				if (e.detail === 2 && stroke0.widthProfile?.length) {
					const nextProf = removeWidthStopNear(stroke0.widthProfile, proj.t, 0.05)
					stroke0.widthProfile = nextProf
					__store.updateLayerVectorAppearance(
						activeTarget.layer.id,
						app,
						true,
						'Remove Width Stop',
						activeTarget.nodeId
					)
					drawOverlay()
					return
				}
				const curW = evaluateWidthAtT(proj.t, stroke0.width, stroke0.widthProfile)
				dragStateRef.current = {
					kind: 'width-tool-drag',
					layerId: activeTarget.layer.id,
					sceneNodeId: activeTarget.nodeId,
					origLayer: structuredClone(activeTarget.layer),
					localToArt: activeTarget.localToArt,
					artToLocal: activeTarget.artToLocal,
					t: proj.t,
					originLx: proj.x,
					originLy: proj.y,
					nx: proj.nx,
					ny: proj.ny,
					baseWidth: stroke0.width,
					startLeft: curW.left,
					startRight: curW.right,
					baseAppearance: structuredClone(app),
					nextAppearance: app,
					moved: false
				}
				draftRef.current.hudText = `Width: ${(curW.left + curW.right).toFixed(1)} px`
				drawOverlay()
				return
			}
		}
		if (activeTool === 'width' && !activeTarget) {
			showToast('Click a vector stroke or path inside a group to sculpt Variable Width', 'info')
			return
		}

		// 2. Live Corners on-canvas widget hit-test (supports shapeSpec AND VectorGroup child paths!)
		if (activeTarget && !activeTarget.layer.locked) {
			const cornerBase = activeTarget.cornerBasePath
				? structuredClone(activeTarget.cornerBasePath)
				: structuredClone(activeTarget.path)
			const widgetInsetLocal =
				(16 / Math.max(0.25, camRef.current.zoom)) * activeTarget.localUnitsPerArtPx
			const widgets = computeCornerWidgets(
				cornerBase,
				activeTarget.cornerRadii,
				selectedNodeIds,
				widgetInsetLocal
			)
			for (const wgt of widgets) {
				const artW = targetLocalToArt(activeTarget, wgt.widgetX, wgt.widgetY)
				const wsx = camRef.current.panX + artW.ax * camRef.current.zoom
				const wsy = camRef.current.panY + artW.ay * camRef.current.zoom
				if (Math.hypot(sx - wsx, sy - wsy) <= 9.5) {
					const targetNodeIds =
						selectedNodeIds.length > 0 && selectedNodeIds.includes(wgt.nodeId)
							? widgets.filter((w) => selectedNodeIds.includes(w.nodeId)).map((w) => w.nodeId)
							: selectedNodeIds.length === 0
								? widgets.map((w) => w.nodeId)
								: [wgt.nodeId]
					const baseRadii = activeTarget.cornerRadii ?? []
					if (e.altKey) {
						const nextStyle = cycleCornerStyle(wgt.style)
						const nextRadius = Math.max(wgt.radius, Math.min(wgt.maxRadius, 16))
						const nextRadii = updateCornerRadiusList(
							baseRadii,
							targetNodeIds,
							nextRadius,
							nextStyle
						)
						__store.updateLayerLiveCorners(
							activeTarget.layer.id,
							nextRadii,
							true,
							activeTarget.nodeId
						)
						showToast(`Corner style: ${nextStyle}`, 'info')
						drawOverlay()
						return
					}
					dragStateRef.current = {
						kind: 'live-corner-drag',
						layerId: activeTarget.layer.id,
						sceneNodeId: activeTarget.nodeId,
						origLayer: structuredClone(activeTarget.layer),
						localToArt: activeTarget.localToArt,
						artToLocal: activeTarget.artToLocal,
						localUnitsPerArtPx: activeTarget.localUnitsPerArtPx,
						basePath: cornerBase,
						widget: wgt,
						targetNodeIds,
						baseRadii,
						nextRadii: baseRadii,
						moved: false
					}
					draftRef.current.hudText = `R: ${Math.round(wgt.radius)} px · ${wgt.style}`
					drawOverlay()
					return
				}
			}
		}

		// 3. Direct Select (A) anchor/handle/segment hit-test — works on standalone shapeSpec AND ANY child path inside ANY VectorGroup!
		let basePath: VectorPathSpec | null = activeTarget ? structuredClone(activeTarget.path) : null
		const visHandles = basePath ? collectVisibleHandleNodeIds(basePath, selectedNodeIds) : undefined
		let localPt = activeTarget ? artToTargetLocal(activeTarget, ax, ay) : null
		let hit =
			activeTarget && basePath && localPt
				? hitTestVectorPath(
						basePath,
						localPt.lx,
						localPt.ly,
						hitToleranceForTarget(activeTarget, camRef.current.zoom, 10),
						visHandles
					)
				: null

		if (!hit) {
			const picked = pickEditableVectorTargetAt(
				activeDoc,
				ax,
				ay,
				10 / Math.max(0.25, camRef.current.zoom),
				stDs.outlineView
			)
			if (picked) {
				const sameTarget =
					activeTarget &&
					picked.layer.id === activeTarget.layer.id &&
					picked.nodeId === activeTarget.nodeId
				if (!sameTarget) {
					if (picked.kind === 'scene-node' && picked.nodeId) {
						if (stDs.vectorIsolation?.layerId === picked.layer.id) {
							stDs.selectIsolatedVectorNodes([picked.nodeId])
						} else {
							stDs.setSelectedVectorTargets([
								{ kind: 'node', layerId: picked.layer.id, nodeId: picked.nodeId }
							])
						}
					} else {
						selectLayer(picked.layer.id)
						if (stDs.selectedVectorTargets.length > 0) stDs.setSelectedVectorTargets([])
					}
					setSelectedNodeIds([])
				}
				activeTarget = picked
				basePath = structuredClone(picked.path)
				localPt = artToTargetLocal(picked, ax, ay)
				hit = hitTestVectorPath(
					basePath,
					localPt.lx,
					localPt.ly,
					hitToleranceForTarget(picked, camRef.current.zoom, 10),
					collectVisibleHandleNodeIds(basePath, [])
				)
				if (!hit) {
					// Clicked inside the fill of a leaf/shape -> reveal ALL its anchors & handles immediately!
					drawOverlay()
					return
				}
			}
		}

		if (activeTarget && activeTarget.layer.locked) {
			showToast(`"${activeTarget.layer.name}" is locked`, 'info')
			return
		}

		if (activeTarget && basePath && localPt && hit) {
			if (hit.kind === 'handle') {
				setSelectedNodeIds([hit.nodeId])
				dragStateRef.current = {
					kind: 'vector-handle-drag',
					layerId: activeTarget.layer.id,
					sceneNodeId: activeTarget.nodeId,
					origLayer: structuredClone(activeTarget.layer),
					localToArt: activeTarget.localToArt,
					artToLocal: activeTarget.artToLocal,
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
						layerId: activeTarget.layer.id,
						sceneNodeId: activeTarget.nodeId,
						origLayer: structuredClone(activeTarget.layer),
						localToArt: activeTarget.localToArt,
						artToLocal: activeTarget.artToLocal,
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
					layerId: activeTarget.layer.id,
					sceneNodeId: activeTarget.nodeId,
					origLayer: structuredClone(activeTarget.layer),
					localToArt: activeTarget.localToArt,
					artToLocal: activeTarget.artToLocal,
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
							layerId: activeTarget.layer.id,
							sceneNodeId: activeTarget.nodeId,
							origLayer: structuredClone(activeTarget.layer),
							localToArt: activeTarget.localToArt,
							artToLocal: activeTarget.artToLocal,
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
							layerId: activeTarget.layer.id,
							sceneNodeId: activeTarget.nodeId,
							origLayer: structuredClone(activeTarget.layer),
							localToArt: activeTarget.localToArt,
							artToLocal: activeTarget.artToLocal,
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

		if (activeTarget) {
			dragStateRef.current = {
				kind: 'vector-node-marquee',
				layerId: activeTarget.layer.id,
				sceneNodeId: activeTarget.nodeId,
				localToArt: activeTarget.localToArt,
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
		if (selLayer && selLayer.kind === 'raster' && !selLayer.vectorMask) {
			showToast('Direct Select edits vector paths or vector masks — click a vector shape', 'info')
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
		if (
			targetLayer &&
			computeLayerScaleInfo(targetLayer, Boolean(activeDoc.pixelArtMode)).canAutoBake
		) {
			const origName = targetLayer.name
			targetLayer = await bakeLayerScale(targetLayer.id, false)
			if (targetLayer) {
				showToast(
					`Resampled "${origName}" to ${targetLayer.width}×${targetLayer.height} · Ctrl+Z to undo`,
					'info'
				)
			}
		}
		if (!targetLayer) return
		targetLayer = await ensureExpandedRasterForStroke(targetLayer, pixelPencilSize + 4)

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
		const colorTuple: [number, number, number, number] = isErase ? [0, 0, 0, 0] : [cr, cg, cb, 255]
		const frameW = targetLayer.pixelSpec?.frameW ?? null

		stampPixelBrush(buf, ix, iy, colorTuple, pixelPencilSize, pixelMirrorX, frameW)
		const flushBuf = new Uint8ClampedArray(buf.data.length)
		flushBuf.set(buf.data)
		pCtx.putImageData(new ImageData(flushBuf, buf.width, buf.height), 0, 0)

		if (!pointerDownActiveRef.current) {
			draftRef.current.liveRasterOverride = null
			const outUrl = pCanvas.toDataURL('image/png')
			compositorRef.current?.commitLayerSource(targetLayer.id, outUrl, pCanvas)
			updateCachedContentBoundsFromCanvas(
				targetLayer.id,
				outUrl,
				pCanvas,
				targetLayer.width,
				targetLayer.height
			)
			updateLayer(targetLayer.id, { srcDataUrl: outUrl }, true, 'Pixel Pencil')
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

	// Local $0 Photographic Retouch Tools: Heal (J), Clone Stamp (S), Dodge / Burn / Sponge (O)
	if (activeTool === 'heal' || activeTool === 'clone' || activeTool === 'tone-brush') {
		const isCloneTool = activeTool === 'clone'
		const isClassicHeal = activeTool === 'heal' && healMode === 'heal-brush'
		const needsSourcePt = isCloneTool || isClassicHeal

		if (needsSourcePt && e.altKey) {
			setRetouchOptions({ cloneSourcePt: { x: ax, y: ay }, cloneLockedOffset: null })
			void captureClonePreviewCanvas(
				compositorRef.current,
				activeDoc,
				selLayer?.id ?? null,
				retouchSampleMode
			).then((prevCanvas) => {
				if (prevCanvas) {
					draftRef.current.clonePreviewCanvas = prevCanvas
					drawOverlay()
				}
			})
			showToast(
				`${isCloneTool ? 'Clone' : 'Heal'} source set (${Math.round(ax)}, ${Math.round(ay)})`,
				'info'
			)
			pointerDownActiveRef.current = false
			drawOverlay()
			return
		}
		if (!selLayer) return
		if (selLayer.locked) {
			showToast(`"${selLayer.name}" is locked`, 'info')
			return
		}
		if (needsSourcePt && !cloneSourcePt) {
			showToast(
				`Alt+Click on the photo first to set ${isCloneTool ? 'Clone Stamp' : 'Healing Brush'} source`,
				'info'
			)
			pointerDownActiveRef.current = false
			return
		}

		// M4 Hybrid Parametric Retouch Pins: hit-test existing target/source handles OR place a non-destructive pin
		const useParametricPins =
			(activeTool === 'clone' ||
				(activeTool === 'heal' && (healMode === 'spot-heal' || healMode === 'heal-brush'))) &&
			(retouchPinsMode || Boolean(selLayer.rawSpec))
		if (useParametricPins && selLayer.kind === 'raster') {
			const { lx, ly } = artToLayerPx(selLayer, ax, ay)
			const existingPins = selLayer.retouchPins ?? []
			const hit = hitTestRetouchPins(
				existingPins,
				lx,
				ly,
				Math.max(8, 10 / Math.max(0.2, camRef.current.zoom))
			)
			if (hit) {
				const pin = existingPins.find((p) => p.id === hit.pinId)
				if (pin) {
					setRetouchOptions({ selectedRetouchPinId: pin.id })
					dragStateRef.current = {
						kind: 'retouch-pin-drag',
						layerId: selLayer.id,
						pinId: pin.id,
						part: hit.part,
						startLx: lx,
						startLy: ly,
						origPoints: pin.points.map((pt) => ({ ...pt })),
						origOffset: { ...pin.sourceOffset }
					}
					drawOverlay()
					return
				}
			}

			// Create a new parametric pin (auto-solving cleanest donor offset for Spot Heal pins!)
			const compRadius = Math.max(
				3,
				compensateLayerBrushSize(brushSize, selLayer.scaleX, selLayer.scaleY) * 0.5
			)
			let sourceOffset = { dx: Math.round(compRadius * 2.2), dy: 0 }
			if (needsSourcePt && cloneSourcePt) {
				const srcLocal = artToLayerPx(selLayer, cloneSourcePt.x, cloneSourcePt.y)
				sourceOffset = { dx: srcLocal.lx - lx, dy: srcLocal.ly - ly }
			} else if (selLayer.srcDataUrl) {
				const baseBuf = await decodeDataUrlToRgba(selLayer.srcDataUrl)
				sourceOffset = autoSolvePinSourceOffset(baseBuf, lx, ly, compRadius)
			}
			const pinKind: 'spot-heal' | 'heal-brush' | 'clone' = isCloneTool
				? 'clone'
				: isClassicHeal
					? 'heal-brush'
					: 'spot-heal'
			const newPin: import('../../../lib/types').RetouchPinSpec = {
				id: makeId('rpin'),
				kind: pinKind,
				enabled: true,
				points: [{ x: lx, y: ly }],
				radius: compRadius,
				hardness: brushHardness,
				opacity: brushOpacity,
				diffusion: healDiffusion,
				blendMode: retouchBlendMode,
				sourceOffset,
				...(cloneTransform.rotationDeg !== 0 ||
				Math.abs(cloneTransform.scale - 1) > 0.005 ||
				cloneTransform.flipX ||
				cloneTransform.flipY
					? {
							sourceTransform: {
								rotationDeg: cloneTransform.rotationDeg,
								scale: cloneTransform.scale,
								flipX: cloneTransform.flipX,
								flipY: cloneTransform.flipY
							}
						}
					: {})
			}
			addRetouchPin(selLayer.id, newPin)
			pointerDownActiveRef.current = false
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		// M2 Interactive Patch Tool: click inside existing lasso -> drag Source/Dest; outside -> draw new lasso
		if (activeTool === 'heal' && healMode === 'patch') {
			const existingPatch = draftRef.current.patchDraft
			if (
				existingPatch &&
				existingPatch.phase === 'drag' &&
				existingPatch.points.length >= 3 &&
				pointInPolygon(ax, ay, existingPatch.points)
			) {
				dragStateRef.current = {
					kind: 'patch-drag',
					layerId: selLayer.id,
					points: existingPatch.points,
					startAx: ax,
					startAy: ay,
					offsetX: 0,
					offsetY: 0
				}
				existingPatch.offsetX = 0
				existingPatch.offsetY = 0
				drawOverlay()
				return
			}
			const pts = [{ x: ax, y: ay }]
			draftRef.current.patchDraft = {
				phase: 'lasso',
				points: pts,
				offsetX: 0,
				offsetY: 0,
				previewCanvas: null
			}
			dragStateRef.current = {
				kind: 'patch-lasso',
				layerId: selLayer.id,
				points: pts
			}
			drawOverlay()
			return
		}

		// M2 Unified Stroke-Mask Spot Heal & Remove Brush: 120fps copper mask ribbon -> single Web Worker pass on lift!
		if (activeTool === 'heal' && (healMode === 'spot-heal' || healMode === 'remove')) {
			const eraseStroke = healMode === 'remove' && removeMode === 'multi-stroke' && e.altKey
			const strokeObj = {
				points: [{ x: ax, y: ay }],
				radiusArt: Math.max(2, brushSize * 0.5),
				erase: eraseStroke
			}
			if (healMode === 'spot-heal' || removeMode === 'auto') {
				draftRef.current.retouchMaskStrokes = [strokeObj]
			} else {
				draftRef.current.retouchMaskStrokes = [...draftRef.current.retouchMaskStrokes, strokeObj]
			}
			const strokeIndex = draftRef.current.retouchMaskStrokes.length - 1
			if (!pointerDownActiveRef.current) {
				const pendingStrokes = draftRef.current.retouchMaskStrokes
				if (healMode === 'spot-heal' || removeMode === 'auto') {
					draftRef.current.retouchMaskStrokes = []
					void commitRetouchMaskStrokes(
						pendingStrokes,
						healMode,
						selLayer.id,
						activeDoc,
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
			dragStateRef.current = {
				kind: 'retouch-mask-stroke',
				mode: healMode,
				layerId: selLayer.id,
				strokeIndex,
				erase: eraseStroke
			}
			drawOverlay()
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
		if (!targetLayer) return
		if (!targetLayer.srcDataUrl) {
			// Initialize blank transparent raster backing so blank-layer non-destructive retouching works on click 1
			const blank = document.createElement('canvas')
			blank.width = Math.max(1, Math.round(targetLayer.width || activeDoc.width))
			blank.height = Math.max(1, Math.round(targetLayer.height || activeDoc.height))
			const blankUrl = blank.toDataURL('image/png')
			updateLayer(targetLayer.id, { srcDataUrl: blankUrl }, false)
			targetLayer = { ...targetLayer, srcDataUrl: blankUrl }
		}
		targetLayer = await ensureExpandedRasterForStroke(targetLayer, brushSize)
		if (!targetLayer.srcDataUrl) return

		const buf = await decodeDataUrlToRgba(targetLayer.srcDataUrl)
		const sampling = await buildRetouchSamplingBuffers(
			compositorRef.current,
			activeDoc,
			targetLayer,
			buf,
			retouchSampleMode
		)
		if (sampling.artCanvas) {
			draftRef.current.clonePreviewCanvas = sampling.artCanvas
		}

		const rCanvas = document.createElement('canvas')
		rCanvas.width = buf.width
		rCanvas.height = buf.height
		const rCtx = rCanvas.getContext('2d')!
		const sharedView = new Uint8ClampedArray(
			buf.data.buffer as ArrayBuffer,
			buf.data.byteOffset,
			buf.data.byteLength
		)
		const imgData = new ImageData(sharedView, buf.width, buf.height)
		// Initial base copy before dab mutation
		rCtx.putImageData(imgData, 0, 0)

		const { lx, ly } = artToLayerPx(targetLayer, ax, ay)
		const compRadius = Math.max(
			1.5,
			compensateLayerBrushSize(brushSize, targetLayer.scaleX, targetLayer.scaleY) * 0.5
		)
		let cloneOffX = 0
		let cloneOffY = 0
		let artOffX = 0
		let artOffY = 0
		if (needsSourcePt && cloneSourcePt) {
			if (cloneAligned && cloneLockedOffset) {
				artOffX = cloneLockedOffset.dx
				artOffY = cloneLockedOffset.dy
			} else {
				artOffX = cloneSourcePt.x - ax
				artOffY = cloneSourcePt.y - ay
				if (cloneAligned) {
					setRetouchOptions({ cloneLockedOffset: { dx: artOffX, dy: artOffY } })
				}
			}
			const srcLocal = artToLayerPx(targetLayer, ax + artOffX, ay + artOffY)
			cloneOffX = srcLocal.lx - lx
			cloneOffY = srcLocal.ly - ly
			draftRef.current.cloneActiveSrcArt = { x: ax + artOffX, y: ay + artOffY }
		}

		let res: import('../../../lib/retouchEngine').RetouchDabResult = {
			changed: false,
			dirtyRect: null
		}
		if (isCloneTool) {
			res = applyCloneStampDabRect(
				buf,
				sampling.sourceSnapshot,
				lx,
				ly,
				lx + cloneOffX,
				ly + cloneOffY,
				compRadius,
				{
					hardness: brushHardness,
					opacity: brushOpacity,
					blendMode: retouchBlendMode,
					transform: cloneTransform,
					referenceBg: sampling.referenceBg
				}
			)
		} else if (activeTool === 'heal') {
			if (isClassicHeal) {
				res = applyHealingBrushDab(
					buf,
					sampling.sourceSnapshot,
					lx,
					ly,
					lx + cloneOffX,
					ly + cloneOffY,
					compRadius,
					{
						hardness: brushHardness,
						opacity: brushOpacity,
						diffusion: healDiffusion,
						blendMode: retouchBlendMode,
						transform: cloneTransform,
						referenceBg: sampling.referenceBg
					}
				)
			} else {
				res = applySpotHealDabRect(buf, lx, ly, compRadius, {
					hardness: brushHardness,
					opacity: brushOpacity,
					blendMode: retouchBlendMode,
					sourceSnapshot: retouchSampleMode === 'current' ? undefined : sampling.sourceSnapshot
				})
			}
		} else {
			res = applyToneBrushDabRect(
				buf,
				lx,
				ly,
				compRadius,
				toneBrushMode,
				toneBrushRange,
				toneBrushStrength,
				brushHardness,
				spongeSaturate,
				toneProtectTones
			)
		}

		if (res.dirtyRect) {
			rCtx.putImageData(
				imgData,
				0,
				0,
				res.dirtyRect.x,
				res.dirtyRect.y,
				res.dirtyRect.w,
				res.dirtyRect.h
			)
		}

		if (!pointerDownActiveRef.current) {
			draftRef.current.liveRasterOverride = null
			draftRef.current.cloneActiveSrcArt = null
			const outUrl = rCanvas.toDataURL('image/png')
			compositorRef.current?.commitLayerSource(targetLayer.id, outUrl, rCanvas)
			updateCachedContentBoundsFromCanvas(
				targetLayer.id,
				outUrl,
				rCanvas,
				targetLayer.width,
				targetLayer.height
			)
			const opLabel = isCloneTool
				? 'Clone Stamp'
				: activeTool === 'heal'
					? isClassicHeal
						? 'Healing Brush'
						: 'Spot Heal'
					: 'Dodge & Burn'
			updateLayer(targetLayer.id, { srcDataUrl: outUrl }, true, opLabel)
			pushSceneToCompositor()
			drawOverlay()
			return
		}

		draftRef.current.liveRasterOverride = { layerId: targetLayer.id, canvas: rCanvas }
		dragStateRef.current = {
			kind: 'retouch',
			tool: activeTool,
			healMode,
			layerId: targetLayer.id,
			canvas: rCanvas,
			imgData,
			buf,
			sourceSnapshot: sampling.sourceSnapshot,
			referenceBg: sampling.referenceBg,
			lastLx: lx,
			lastLy: ly,
			cloneOffX,
			cloneOffY,
			hasCloneSource: Boolean(cloneSourcePt),
			artOffX,
			artOffY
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
		const isLiveNonRaster = selLayer.kind !== 'raster'
		const useMaskEraser =
			eraserMode === 'mask' ||
			(layerEditTarget === 'mask' && Boolean(selLayer.maskDataUrl)) ||
			isLiveNonRaster

		if (useMaskEraser) {
			if (isLiveNonRaster && eraserMode !== 'mask' && !selLayer.maskDataUrl) {
				const kindLabel = selLayer.kind === 'text' ? 'Text' : 'Vector'
				showToast(`Erasing via Layer Mask on "${selLayer.name}" · ${kindLabel} kept live`, 'info')
			}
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
				preset: (useBrushLibraryStore.getState().activePresetId ||
					brushPreset) as typeof brushPreset,
				symmetry: symmetryMode,
				wrapMode: canvasWrapMode
			}
			const anchor = lastStrokeAnchorRef.current
			if (e.shiftKey && anchor && anchor.layerId === selLayer.id && anchor.mode === 'erase-mask') {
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
		if (
			targetLayer &&
			computeLayerScaleInfo(targetLayer, Boolean(activeDoc.pixelArtMode)).canAutoBake
		) {
			const origName = targetLayer.name
			targetLayer = await bakeLayerScale(targetLayer.id, false)
			if (targetLayer) {
				showToast(
					`Resampled "${origName}" to ${targetLayer.width}×${targetLayer.height} · Ctrl+Z to undo`,
					'info'
				)
			}
		}
		if (!targetLayer) return
		targetLayer = await ensureExpandedRasterForStroke(targetLayer, brushSize)

		const { lx, ly } = artToLayerPx(targetLayer, ax, ay)
		const libState = useBrushLibraryStore.getState()
		if (targetLayer.vectorBrushStrokes && libState.vectorStrokeMode === 'erase-intersect') {
			const trimmed = applyVectorOvershootEraseToLayer(
				targetLayer,
				lx,
				ly,
				Math.max(8, brushSize * 0.5)
			)
			if (trimmed) {
				updateLayer(
					targetLayer.id,
					{
						vectorBrushStrokes: trimmed.nextStrokes,
						srcDataUrl: trimmed.srcDataUrl
					},
					true,
					'Erase Overshoot'
				)
				pushSceneToCompositor()
				drawOverlay()
			}
			pointerDownActiveRef.current = false
			return
		}

		const clipCanvas = activeSelection
			? await renderSelectionAlphaCanvasAsync(
					targetLayer.width,
					targetLayer.height,
					activeSelection,
					targetLayer
				)
			: null
		const eraseOverrideSize = compensateLayerBrushSize(
			brushSize,
			targetLayer.scaleX,
			targetLayer.scaleY
		)
		const anchor = lastStrokeAnchorRef.current
		const useLine = Boolean(
			e.shiftKey && anchor && anchor.layerId === targetLayer.id && anchor.mode === 'erase-pixel'
		)
		const gpuCanvas = await beginViewportGpuBrushStroke({
			layer: targetLayer,
			lx: useLine && anchor ? anchor.lx : lx,
			ly: useLine && anchor ? anchor.ly : ly,
			event: e.nativeEvent,
			color: brushColor,
			bgColor: brushSecondaryColor,
			overrideSize: eraseOverrideSize,
			overrideOpacity: brushOpacity,
			overrideFlow: brushFlow,
			isErase: true,
			symmetry: symmetryMode,
			wrapMode: canvasWrapMode,
			selectionMaskCanvas: clipCanvas,
			paperSubstrate: activeDoc.paperSubstrate
		})
		if (useLine && gpuCanvas) {
			moveViewportGpuBrushStroke({
				lx,
				ly,
				event: e.nativeEvent,
				overrideSize: eraseOverrideSize
			})
			flushViewportGpuBrushFrame()
		}
		lastStrokeAnchorRef.current = { layerId: targetLayer.id, mode: 'erase-pixel', lx, ly }

		if (!gpuCanvas) return

		if (!pointerDownActiveRef.current) {
			const finished = endViewportGpuBrushStroke(eraseOverrideSize)
			const existingNormal = targetLayer.perception?.normalDataUrl
			const shouldWriteImpastoNormal = Boolean(
				finished?.impastoNormalDataUrl &&
				(!existingNormal || Boolean(targetLayer.impastoHeightDataUrl))
			)
			if (finished?.cleanCanvas) {
				compositorRef.current?.commitLayerSource(
					finished.layerId,
					finished.srcDataUrl,
					finished.cleanCanvas
				)
				updateCachedContentBoundsFromCanvas(
					finished.layerId,
					finished.srcDataUrl,
					finished.cleanCanvas,
					targetLayer.width,
					targetLayer.height
				)
			}
			if (
				shouldWriteImpastoNormal &&
				finished?.impastoNormalDataUrl &&
				finished.impastoNormalCanvas
			) {
				compositorRef.current?.commitLayerNormalSource(
					finished.layerId,
					finished.impastoNormalDataUrl,
					finished.impastoNormalCanvas
				)
			}
			draftRef.current.liveRasterOverride = null
			if (finished) {
				updateLayer(
					finished.layerId,
					{
						srcDataUrl: finished.srcDataUrl,
						...(finished.impastoHeightDataUrl
							? { impastoHeightDataUrl: finished.impastoHeightDataUrl }
							: {}),
						...(shouldWriteImpastoNormal
							? {
									perception: {
										...targetLayer.perception,
										normalDataUrl: finished.impastoNormalDataUrl
									}
								}
							: {}),
						...(finished.newVectorStroke
							? {
									vectorBrushStrokes: [
										...(targetLayer.vectorBrushStrokes ?? []),
										finished.newVectorStroke
									]
								}
							: {})
					},
					true,
					finished.label
				)
			}
			pushSceneToCompositor()
			compositorRef.current?.flushRender()
			drawOverlay()
			return
		}

		draftRef.current.liveRasterOverride = {
			layerId: targetLayer.id,
			canvas: gpuCanvas
		}
		dragStateRef.current = {
			kind: 'paint',
			mode: 'erase-pixel',
			layerId: targetLayer.id,
			useGpuBrush: true
		}
		pushSceneToCompositor()
		compositorRef.current?.flushRender()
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

		// Target Mode 3: Layer pixel content — non-destructive Paint layer above live Vector / Text / Graph layers!
		let targetLayer: Layer | null = selLayer ?? null
		if (targetLayer?.locked) {
			showToast(`"${targetLayer.name}" is locked`, 'info')
			return
		}
		if (targetLayer && targetLayer.kind !== 'raster') {
			const origLayer = targetLayer
			const origName = origLayer.name
			const kindLabel = origLayer.kind === 'text' ? 'Text' : 'Vector'
			const hasFxToInherit =
				countActiveLayerFx(origLayer.effects) > 0 || (origLayer.effects?.blurRadius ?? 0) > 0.15
			const newId = addBlankPaintLayer({ insertAboveLayerId: origLayer.id })
			if (hasFxToInherit && origLayer.effects) {
				updateLayer(
					newId,
					{
						effects: structuredClone(origLayer.effects),
						...(origLayer.fillOpacity !== undefined ? { fillOpacity: origLayer.fillOpacity } : {})
					},
					false
				)
			}
			targetLayer =
				getActiveDocument(useStudioStore.getState()).layers.find((l) => l.id === newId) ?? null
			if (targetLayer) {
				showToast(
					hasFxToInherit
						? `Painting on new layer with inherited FX · ${kindLabel} kept live`
						: `Painting on new layer above "${origName}" · ${kindLabel} kept live`,
					'info'
				)
			}
		} else if (!targetLayer) {
			const newId = addBlankPaintLayer()
			targetLayer =
				getActiveDocument(useStudioStore.getState()).layers.find((l) => l.id === newId) ?? null
		}
		if (
			targetLayer &&
			computeLayerScaleInfo(targetLayer, Boolean(activeDoc.pixelArtMode)).canAutoBake
		) {
			const origName = targetLayer.name
			targetLayer = await bakeLayerScale(targetLayer.id, false)
			if (targetLayer) {
				showToast(
					`Resampled "${origName}" to ${targetLayer.width}×${targetLayer.height} · Ctrl+Z to undo`,
					'info'
				)
			}
		}
		if (!targetLayer) return
		targetLayer = await ensureExpandedRasterForStroke(targetLayer, brushSize)

		const { lx, ly } = artToLayerPx(targetLayer, ax, ay)
		const libState = useBrushLibraryStore.getState()
		if (targetLayer.vectorBrushStrokes && libState.vectorStrokeMode === 'pinch-width') {
			const pinched = applyVectorPinchWidthToLayer(
				targetLayer,
				lx,
				ly,
				Math.max(12, brushSize * 0.75),
				e.altKey ? -0.25 : 0.25
			)
			if (pinched) {
				updateLayer(
					targetLayer.id,
					{
						vectorBrushStrokes: pinched.nextStrokes,
						srcDataUrl: pinched.srcDataUrl
					},
					true,
					'Pinch Line Width'
				)
				pushSceneToCompositor()
				drawOverlay()
			}
			pointerDownActiveRef.current = false
			return
		}

		const clipCanvas = activeSelection
			? await renderSelectionAlphaCanvasAsync(
					targetLayer.width,
					targetLayer.height,
					activeSelection,
					targetLayer
				)
			: null
		const colorOverrideSize = compensateLayerBrushSize(
			brushSize,
			targetLayer.scaleX,
			targetLayer.scaleY
		)
		const anchor = lastStrokeAnchorRef.current
		const useLine = Boolean(
			e.shiftKey && anchor && anchor.layerId === targetLayer.id && anchor.mode === 'color'
		)
		const gpuCanvas = await beginViewportGpuBrushStroke({
			layer: targetLayer,
			lx: useLine && anchor ? anchor.lx : lx,
			ly: useLine && anchor ? anchor.ly : ly,
			event: e.nativeEvent,
			color: brushColor,
			bgColor: brushSecondaryColor,
			overrideSize: colorOverrideSize,
			overrideOpacity: brushOpacity,
			overrideFlow: brushFlow,
			isErase: false,
			symmetry: symmetryMode,
			wrapMode: canvasWrapMode,
			selectionMaskCanvas: clipCanvas,
			paperSubstrate: activeDoc.paperSubstrate
		})
		if (useLine && gpuCanvas) {
			moveViewportGpuBrushStroke({
				lx,
				ly,
				event: e.nativeEvent,
				overrideSize: colorOverrideSize
			})
			flushViewportGpuBrushFrame()
		}
		lastStrokeAnchorRef.current = { layerId: targetLayer.id, mode: 'color', lx, ly }

		if (!gpuCanvas) return

		if (!pointerDownActiveRef.current) {
			const finished = endViewportGpuBrushStroke(colorOverrideSize)
			const existingNormal = targetLayer.perception?.normalDataUrl
			const shouldWriteImpastoNormal = Boolean(
				finished?.impastoNormalDataUrl &&
				(!existingNormal || Boolean(targetLayer.impastoHeightDataUrl))
			)
			if (finished?.cleanCanvas) {
				compositorRef.current?.commitLayerSource(
					finished.layerId,
					finished.srcDataUrl,
					finished.cleanCanvas
				)
				updateCachedContentBoundsFromCanvas(
					finished.layerId,
					finished.srcDataUrl,
					finished.cleanCanvas,
					targetLayer.width,
					targetLayer.height
				)
			}
			if (
				shouldWriteImpastoNormal &&
				finished?.impastoNormalDataUrl &&
				finished.impastoNormalCanvas
			) {
				compositorRef.current?.commitLayerNormalSource(
					finished.layerId,
					finished.impastoNormalDataUrl,
					finished.impastoNormalCanvas
				)
			}
			draftRef.current.liveRasterOverride = null
			if (finished) {
				updateLayer(
					finished.layerId,
					{
						srcDataUrl: finished.srcDataUrl,
						...(finished.impastoHeightDataUrl
							? { impastoHeightDataUrl: finished.impastoHeightDataUrl }
							: {}),
						...(shouldWriteImpastoNormal
							? {
									perception: {
										...targetLayer.perception,
										normalDataUrl: finished.impastoNormalDataUrl
									}
								}
							: {}),
						...(finished.newVectorStroke
							? {
									vectorBrushStrokes: [
										...(targetLayer.vectorBrushStrokes ?? []),
										finished.newVectorStroke
									]
								}
							: {})
					},
					true,
					finished.label
				)
			}
			pushSceneToCompositor()
			compositorRef.current?.flushRender()
			drawOverlay()
			return
		}

		draftRef.current.liveRasterOverride = {
			layerId: targetLayer.id,
			canvas: gpuCanvas
		}
		dragStateRef.current = {
			kind: 'paint',
			mode: 'color',
			layerId: targetLayer.id,
			useGpuBrush: true
		}
		pushSceneToCompositor()
		compositorRef.current?.flushRender()
		drawOverlay()
		return
	}

	// Select & Shape Builder tools: check Ctrl+Shift+Click Master override, Shape Builder (Shift+M), Live Repeat gizmo, Vector Isolation, then 8 handles
	if (activeTool === 'select' || activeTool === 'shape-builder') {
		setIsDraggingOverlay(true)
		const stNow = useStudioStore.getState()

		// M1 Editorial: Ctrl+Shift+Click an inherited Master Page item to detach & edit locally on this page
		if (
			activeTool === 'select' &&
			(e.ctrlKey || e.metaKey) &&
			e.shiftKey &&
			!stNow.editingMasterPageId &&
			activeDoc.masterPages &&
			activeDoc.masterPages.length > 0
		) {
			const masters = resolveAllDocumentMasterLayers(activeDoc)
			const candidates = [...masters.above, ...masters.behind]
			for (let i = candidates.length - 1; i >= 0; i--) {
				const ml = candidates[i]!
				const lw = ml.width * Math.abs(ml.scaleX || 1)
				const lh = ml.height * Math.abs(ml.scaleY || 1)
				if (ax >= ml.x - 6 && ax <= ml.x + lw + 6 && ay >= ml.y - 6 && ay <= ml.y + lh + 6) {
					const suffix = ml.id.startsWith(MASTER_LAYER_ID_PREFIX)
						? ml.id.slice(MASTER_LAYER_ID_PREFIX.length)
						: ''
					const sep = suffix.indexOf(':')
					if (sep > 0) {
						const pageId = suffix.slice(0, sep)
						const masterLayerId = suffix.slice(sep + 1)
						stNow.overrideMasterLayerOnPage(pageId, masterLayerId)
						setIsDraggingOverlay(false)
						pointerDownActiveRef.current = false
						drawOverlay()
						return
					}
				}
			}
		}

		// Interactive Shape Builder (Shift+M): drag across elementary regions to merge, Alt+Click/Drag to erase!
		if (activeTool === 'shape-builder' || stNow.shapeBuilderActive) {
			const session = resolveShapeBuilderSession(
				activeDoc,
				rawSelectedIds,
				stNow.selectedVectorTargets,
				draftRef.current
			)
			if (session) {
				const cell = hitTestArrangementCell(session.arr, ax, ay)
				const cellIds = cell ? [cell.id] : []
				const trail = [{ x: ax, y: ay }]
				dragStateRef.current = {
					kind: 'shape-builder',
					targets: session.targets,
					arr: session.arr,
					cellIds,
					eraseMode: e.altKey,
					trail
				}
				draftRef.current.shapeBuilderDragCellIds = cellIds
				draftRef.current.shapeBuilderEraseMode = e.altKey
				draftRef.current.shapeBuilderTrail = trail
				draftRef.current.hudText = e.altKey
					? 'Shape Builder · Erase (−)'
					: 'Shape Builder · Merge (+)'
				drawOverlay()
				return
			}
			if (activeTool === 'shape-builder') {
				// Allow clicking/Shift-clicking vector layers directly inside Shape Builder to build a 2+ selection
				for (let i = activeDoc.layers.length - 1; i >= 0; i--) {
					const cand = activeDoc.layers[i]!
					if (!cand.visible || cand.locked || !isVectorCapableLayer(cand, activeDoc.brandKit)) {
						continue
					}
					const { lx, ly } = artToLayerPx(cand, ax, ay)
					if (lx >= -6 && lx <= cand.width + 6 && ly >= -6 && ly <= cand.height + 6) {
						if (e.shiftKey) stNow.toggleLayerSelection(cand.id)
						else selectLayer(cand.id)
						drawOverlay()
						return
					}
				}
				showToast('Select 2+ overlapping vector shapes (Shift+Click) to use Shape Builder', 'info')
				return
			}
		}

		// M1: On-Canvas Live Repeat Gizmo Handles (Radial radius/sweep, Grid gapX/gapY, Mirror offset/angle)
		const repLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
		const repSpec = repLayer && !repLayer.locked ? getLayerActiveRepeat(repLayer) : null
		if (repLayer && repSpec) {
			const rHit = hitTestVectorRepeatGizmo(repLayer, repSpec, sx, sy, camRef.current)
			if (rHit) {
				dragStateRef.current = {
					kind: 'vector-repeat-gizmo',
					layerId: repLayer.id,
					part: rHit.part,
					startAx: ax,
					startAy: ay,
					baseRepeat: structuredClone(repSpec),
					nextRepeat: structuredClone(repSpec),
					moved: false
				}
				drawOverlay()
				return
			}
		}

		// Vector Isolation Mode: single-click selects individual child nodes inside the isolated group
		if (stNow.vectorIsolation) {
			const isoLayer = activeDoc.layers.find((l) => l.id === stNow.vectorIsolation!.layerId)
			const isoScene = isoLayer ? resolveLayerVectorScene(isoLayer, activeDoc.brandKit) : null
			if (isoLayer && isoScene) {
				const { lx, ly } = artToLayerPx(isoLayer, ax, ay)
				const sceneX =
					isoScene.viewBox.x + (lx / Math.max(1, isoLayer.width)) * isoScene.viewBox.width
				const sceneY =
					isoScene.viewBox.y + (ly / Math.max(1, isoLayer.height)) * isoScene.viewBox.height
				const childHit = hitTestVectorSceneChildAt(
					isoScene,
					stNow.vectorIsolation.groupPath,
					sceneX,
					sceneY,
					6 / Math.max(0.25, camRef.current.zoom),
					false,
					true
				)
				if (childHit) {
					stNow.selectIsolatedVectorNodes([childHit.id])
					drawOverlay()
					return
				}
				stNow.selectIsolatedVectorNodes([])
				drawOverlay()
				return
			}
		}

		// Direct Pierce (Ctrl/Cmd+Click): pick & drag the exact leaf shape inside ANY Vector Group without entering modal Isolation!
		// Ctrl+Shift+Click toggles multi-selection across different Vector Groups and standalone layers.
		if (e.ctrlKey || e.metaKey) {
			const tol = 6 / Math.max(0.25, camRef.current.zoom)
			const pierced = pierceHitTestVectorTarget(activeDoc, ax, ay, tol, stNow.outlineView)
			if (pierced) {
				if (e.shiftKey) {
					stNow.toggleVectorTargetSelection(pierced)
					drawOverlay()
					return
				}
				const alreadySelected =
					stNow.selectedVectorTargets.length > 1 &&
					stNow.selectedVectorTargets.some((t) => sameVectorTarget(t, pierced))
				const activeTargets: VectorTargetRef[] = alreadySelected
					? stNow.selectedVectorTargets
					: [pierced]
				if (!alreadySelected) {
					stNow.setSelectedVectorTargets(activeTargets)
				}
				const origLayers: Record<string, Layer> = {}
				for (const ref of activeTargets) {
					if (origLayers[ref.layerId]) continue
					const l = activeDoc.layers.find((it) => it.id === ref.layerId)
					if (l && !l.locked) origLayers[ref.layerId] = structuredClone(l)
				}
				if (Object.keys(origLayers).length > 0) {
					dragStateRef.current = {
						kind: 'vector-target-move',
						startAx: ax,
						startAy: ay,
						targets: activeTargets,
						origLayers,
						moved: false
					}
				}
				updateCursorStyle()
				drawOverlay()
				return
			}
		}

		// If specific VectorNode(s) are already pierced/selected, clicking directly on one drags ONLY the selected node(s)
		if (
			!e.shiftKey &&
			!e.ctrlKey &&
			!e.metaKey &&
			stNow.selectedVectorTargets.some((t) => t.kind === 'node')
		) {
			const tol = 6 / Math.max(0.25, camRef.current.zoom)
			const hitTarget = pierceHitTestVectorTarget(activeDoc, ax, ay, tol, stNow.outlineView)
			if (hitTarget && stNow.selectedVectorTargets.some((t) => sameVectorTarget(t, hitTarget))) {
				const origLayers: Record<string, Layer> = {}
				for (const ref of stNow.selectedVectorTargets) {
					if (origLayers[ref.layerId]) continue
					const l = activeDoc.layers.find((it) => it.id === ref.layerId)
					if (l && !l.locked) origLayers[ref.layerId] = structuredClone(l)
				}
				if (Object.keys(origLayers).length > 0) {
					dragStateRef.current = {
						kind: 'vector-target-move',
						startAx: ax,
						startAy: ay,
						targets: stNow.selectedVectorTargets,
						origLayers,
						moved: false
					}
					updateCursorStyle()
					drawOverlay()
					return
				}
			}
		}

		// M2 Editorial: Active Story Threading Mode (click target story frame to link, or drag empty space for new frame)
		if (stNow.threadingStoryState) {
			const { sourceLayerId, storyId } = stNow.threadingStoryState
			const hitTarget = compositorRef.current?.hitTestLayerAt(activeDoc, ax, ay) ?? null
			if (hitTarget && hitTarget.storyFrame && hitTarget.id !== sourceLayerId) {
				stNow.threadStoryFrames(sourceLayerId, hitTarget.id)
				drawOverlay()
				return
			}
			dragStateRef.current = {
				kind: 'story-thread-draw',
				sourceLayerId,
				storyId,
				startAx: ax,
				startAy: ay,
				moved: false
			}
			draftRef.current.draftStoryFrameBox = { x0: ax, y0: ay, x1: ax, y1: ay }
			drawOverlay()
			return
		}

		// M2 Editorial: Clicking Story Frame Out-Port starts threading; clicking inside edited story moves caret
		const portHit = hitTestStoryPort(activeDoc, sx, sy, camRef.current)
		if (portHit && portHit.kind === 'out') {
			stNow.setThreadingStoryState({
				sourceLayerId: portHit.layerId,
				storyId: portHit.storyId
			})
			showToast(
				'Click another story frame or drag to draw a linked continuation frame · Esc cancel',
				'info'
			)
			drawOverlay()
			return
		}

		if (stNow.editingStoryState) {
			const edLayer = activeDoc.layers.find((l) => l.id === stNow.editingStoryState!.frameLayerId)
			const edStory = activeDoc.stories?.find((s) => s.id === stNow.editingStoryState!.storyId)
			if (edLayer && edStory) {
				const lw = edLayer.width * Math.abs(edLayer.scaleX || 1)
				const lh = edLayer.height * Math.abs(edLayer.scaleY || 1)
				if (ax >= edLayer.x && ax <= edLayer.x + lw && ay >= edLayer.y && ay <= edLayer.y + lh) {
					const layout = layoutEditorialStory(activeDoc, edStory)
					const fLayout = layout.framesById.get(edLayer.id)
					if (fLayout) {
						const off = hitTestStoryFramePoint(edLayer, fLayout, ax, ay)
						stNow.setEditingStoryState({
							...stNow.editingStoryState,
							caretOffset: off,
							anchorOffset: e.shiftKey ? stNow.editingStoryState.anchorOffset : off
						})
						drawOverlay()
						return
					}
				}
			}
			stNow.setEditingStoryState(null)
		}

		// M2 Editorial: Picture Frame Content Grabber Donut (or inner-content edit mode) pans inner photo live
		const donutLayer =
			(stNow.editingPictureFrameLayerId
				? activeDoc.layers.find((l) => l.id === stNow.editingPictureFrameLayerId)
				: null) ?? (selLayer?.frameSpec ? selLayer : null)
		if (
			donutLayer &&
			!donutLayer.locked &&
			donutLayer.frameSpec &&
			!donutLayer.frameSpec.emptyPlaceholder &&
			donutLayer.srcDataUrl
		) {
			const inEditMode = stNow.editingPictureFrameLayerId === donutLayer.id
			const hitDonut = hitTestPictureFrameDonut(donutLayer, sx, sy, camRef.current)
			const lw = donutLayer.width * Math.abs(donutLayer.scaleX || 1)
			const lh = donutLayer.height * Math.abs(donutLayer.scaleY || 1)
			const insideFrame =
				ax >= donutLayer.x &&
				ax <= donutLayer.x + lw &&
				ay >= donutLayer.y &&
				ay <= donutLayer.y + lh
			if (hitDonut || (inEditMode && insideFrame)) {
				const placed = resolvePictureFrameContentPlacement(
					donutLayer.frameSpec,
					lw,
					lh,
					donutLayer.width,
					donutLayer.height
				)
				stNow.setEditingPictureFrameLayerId(donutLayer.id)
				selectLayer(donutLayer.id)
				dragStateRef.current = {
					kind: 'picture-frame-pan',
					layerId: donutLayer.id,
					startAx: ax,
					startAy: ay,
					origOffsetX: placed.offsetX,
					origOffsetY: placed.offsetY,
					origScaleX: placed.scaleX,
					origScaleY: placed.scaleY,
					moved: false
				}
				updateCursorStyle()
				drawOverlay()
				return
			} else if (inEditMode) {
				stNow.setEditingPictureFrameLayerId(null)
			}
		}

		// M3 Editorial: Interactive on-canvas Table Column / Row Divider Dragging
		if (selLayer?.tableSpec && !selLayer.locked) {
			const divHit = hitTestTableDivider(selLayer, sx, sy, camRef.current)
			if (divHit) {
				const origSize =
					divHit.axis === 'col'
						? (selLayer.tableSpec.colWidths[divHit.index] ?? 120)
						: (selLayer.tableSpec.rowHeights[divHit.index] ?? 38)
				draftRef.current.hoverTableDivider = { layerId: selLayer.id, ...divHit }
				dragStateRef.current = {
					kind: 'table-divider',
					layerId: selLayer.id,
					axis: divHit.axis,
					index: divHit.index,
					startAx: ax,
					startAy: ay,
					origSpec: selLayer.tableSpec,
					origSize,
					moved: false
				}
				updateCursorStyle()
				drawOverlay()
				return
			}
		}

		// Hit-test existing user guides
		const stGuide = stNow
		const guides = stGuide.extrasVisible && stGuide.guidesVisible ? (activeDoc.guides ?? []) : []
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
						const frame = getLayerContentFrame(selLayer)
						const cx = frame ? frame.cx : getLayerGeometry(selLayer).cx
						const cy = frame ? frame.cy : getLayerGeometry(selLayer).cy
						const localRect = frame?.localRect ?? {
							x: 0,
							y: 0,
							width: Math.max(1, selLayer.width),
							height: Math.max(1, selLayer.height)
						}
						dragStateRef.current = {
							kind: 'rotate',
							layerId: selLayer.id,
							cx,
							cy,
							startAngle: Math.atan2(ay - cy, ax - cx),
							origRot: selLayer.rotation,
							origLayer: structuredClone(selLayer),
							pivotLocal: {
								lx: localRect.x + localRect.width * 0.5,
								ly: localRect.y + localRect.height * 0.5
							}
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

		// In Outline View (Ctrl+Y), hit-test vector path outlines directly so hidden shapes behind opaque fills can be clicked!
		let hit: Layer | null = null
		if (stNow.outlineView) {
			const tol = 6 / Math.max(0.25, camRef.current.zoom)
			for (let i = activeDoc.layers.length - 1; i >= 0; i--) {
				const cand = activeDoc.layers[i]!
				if (!cand.visible || cand.kind === 'adjustment') continue
				const candScene = resolveLayerVectorScene(cand, activeDoc.brandKit)
				if (!candScene) continue
				const { lx, ly } = artToLayerPx(cand, ax, ay)
				if (lx < -tol || ly < -tol || lx > cand.width + tol || ly > cand.height + tol) continue
				const sceneX =
					candScene.viewBox.x + (lx / Math.max(1, cand.width)) * candScene.viewBox.width
				const sceneY =
					candScene.viewBox.y + (ly / Math.max(1, cand.height)) * candScene.viewBox.height
				if (hitTestVectorSceneChildAt(candScene, [], sceneX, sceneY, tol, true)) {
					hit = cand
					break
				}
			}
		}
		if (!hit) {
			hit = compositorRef.current?.hitTestLayerAt(activeDoc, ax, ay) ?? null
		}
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
