import type React from 'react'
import { endViewportGpuBrushStroke } from '../../../lib/brush/viewportBrushSession'
import { clampSelectionToCanvas, normalizeLassoSelection } from '../../../lib/selectionOps'
import {
	runNeuralSmartObjectSelection,
	runSmartBrushSelection
} from '../../../lib/smartSelect/engine'
import {
	NeuralCancelledError,
	subscribeNeuralProgress
} from '../../../lib/smartSelect/neuralClient'
import type { Layer, SelectionBooleanOp, SmartObjectPin, VectorPathSpec } from '../../../lib/types'
import {
	collectVisibleHandleNodeIds,
	convertShapeSpecToPath,
	hitTestVectorPath,
	insertAnchorOnSubPath,
	reframeVectorPathBounds,
	toggleNodeAnchorKind
} from '../../../lib/vectorPath'
import {
	applyShapeBuilderToArrangement,
	erasePathAlongStroke,
	fitPencilStrokeToPath,
	hitTestVectorSceneChildAt,
	invertMatrix,
	resolveLayerVectorScene,
	sceneToArtboardMatrix,
	smoothPathAlongStroke,
	unprojectArtToPlaneUv
} from '../../../lib/vector'
import { getShapeLocalBounds } from './vectorAnnotators'
import { useStudioStore } from '../../../store/studioStore'
import {
	artToLayerPx,
	clampViewportZoom,
	computeZoomBoxTarget,
	isLightsVisible,
	layerPxToArt,
	RULER_PX
} from './viewportGeometry'
import type { ViewportPointerContext } from './viewportPointerContext'
import { isSelectionToolId } from './viewportRegistry'

export function handleViewportPointerUp(
	e: React.PointerEvent<HTMLCanvasElement> | undefined,
	ctx: ViewportPointerContext
): void {
	const {
		containerRef,
		compositorRef,
		maskEngineRef,
		paintEngineRef,
		camRef,
		userAdjustedCamRef,
		pointerArtRef,
		draftRef,
		dragStateRef,
		pointerDownActiveRef,
		smartHoverRef,
		setIsDraggingOverlay,
		commitPaneZoom,
		pushSceneToCompositor,
		updateCursorStyle,
		drawOverlay,
		cancelPendingPaintFlush
	} = ctx
	const __store = useStudioStore.getState()
	const activeDoc = ctx.resolvePaneDoc(__store)
	const {
		setLayerEditTarget,
		brushSize,
		marqueeShape,
		smartTolerance,
		smartSampleAllLayers,
		smartBrushSize,
		lassoSmoothing,
		selectionFeather,
		shapeKind,
		shapeDrawMode,
		shapeFill,
		shapeFill2,
		shapeUseGradient,
		shapePatternFill,
		shapeStroke,
		shapeStrokeWidth,
		healMode,
		setWipeX,
		showToast,
		selectLayer,
		setSelectedLayerIds,
		setSelectedNodeIds,
		updateLayer,
		updateLayersBatch,
		updateLight,
		addVectorShapeLayer,
		updateVectorPathSpec,
		stampVectorShapeOnLayer,
		addGuide,
		updateGuide,
		removeGuide,
		commitCanvasSelection,
		setSmartObjectPins,
		setSmartSelectBusy,
		setCropRect
	} = __store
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
	d.vectorSnap = null
	d.freehandVectorPts = null
	d.freehandVectorMode = null
	d.intertwineLassoPts = null
	d.draftArtboardRect = null
	d.draftGraphFrame = null
	d.shapeBuilderDragCellIds = []
	d.shapeBuilderTrail = []
	cancelPendingPaintFlush()

	if (!drag) return

	if (drag.kind === 'zoom-box') {
		const box = d.zoomBox
		d.zoomBox = null
		const zoomOut = Boolean(e?.altKey || drag.zoomOut)
		let nextCam: { zoom: number; panX: number; panY: number }
		if (drag.dragged && box && containerRef.current) {
			const rect = containerRef.current.getBoundingClientRect()
			nextCam = computeZoomBoxTarget(box, rect.width, rect.height, camRef.current.zoom, zoomOut)
		} else {
			const factor = zoomOut ? 0.8 : 1.25
			const nextZoom = clampViewportZoom(camRef.current.zoom * factor)
			nextCam = {
				zoom: nextZoom,
				panX: drag.startSx - drag.startAx * nextZoom,
				panY: drag.startSy - drag.startAy * nextZoom
			}
		}
		userAdjustedCamRef.current = true
		camRef.current = nextCam
		commitPaneZoom(nextCam.zoom)
		pushSceneToCompositor()
		compositorRef.current?.flushRender()
	} else if (drag.kind === 'guide') {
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
	} else if (drag.kind === 'vector-target-move') {
		const patches: Record<string, Partial<Layer>> = {}
		for (const layerId of Object.keys(drag.origLayers)) {
			if (d.layerPatch[layerId]) {
				patches[layerId] = d.layerPatch[layerId]
				delete d.layerPatch[layerId]
			}
		}
		if (drag.moved && Object.keys(patches).length > 0) {
			updateLayersBatch(
				patches,
				true,
				drag.targets.length > 1
					? `Move ${drag.targets.length} Vector Objects`
					: 'Move Vector Object'
			)
		}
		pushSceneToCompositor()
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
			const clamped = norm ? clampSelectionToCanvas(norm, activeDoc.width, activeDoc.height) : null
			d.polyDraft = null
			void commitCanvasSelection(clamped)
		} else if (pd) {
			d.hudText = `${isMagnetic ? 'Magnetic' : 'Poly'} · ${pd.points.length} pts`
		}
	} else if (drag.kind === 'pen-new-node') {
		if (d.penDraft) {
			d.hudText = `Pen · ${d.penDraft.nodes.length} pts`
		}
	} else if (drag.kind === 'shape-builder') {
		d.shapeBuilderCache = null
		if (drag.cellIds.length > 0) {
			const pieces = applyShapeBuilderToArrangement(
				drag.arr,
				drag.eraseMode ? [] : drag.cellIds,
				drag.eraseMode ? drag.cellIds : []
			)
			__store.commitShapeBuilderResult(drag.targets, pieces)
			showToast(
				drag.eraseMode
					? `Erased ${drag.cellIds.length} region${drag.cellIds.length === 1 ? '' : 's'}`
					: `Merged ${drag.cellIds.length} region${drag.cellIds.length === 1 ? '' : 's'}`,
				'success'
			)
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'vector-gradient-annotator') {
		delete d.layerPatch[drag.layerId]
		if (drag.moved) {
			let finalPaint = drag.nextPaint
			if (drag.removedStop && drag.stopIndex !== undefined && finalPaint.stops.length > 2) {
				finalPaint = {
					...finalPaint,
					stops: finalPaint.stops.filter((_, i) => i !== drag.stopIndex)
				}
				__store.setSelectedGradientStopIndex(null)
			}
			__store.updateLayerVectorFillPaint(drag.layerId, finalPaint, true, 'Edit Gradient')
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'vector-freeform-drag') {
		delete d.layerPatch[drag.layerId]
		if (drag.moved) {
			__store.updateLayerVectorFillPaint(
				drag.layerId,
				drag.nextPaint,
				true,
				'Edit Freeform Gradient'
			)
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'vector-mesh-drag') {
		delete d.layerPatch[drag.layerId]
		if (drag.moved) {
			__store.updateLayerGradientMesh(drag.layerId, drag.nextMesh, true, 'Gradient Mesh')
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'vector-repeat-gizmo') {
		delete d.layerPatch[drag.layerId]
		if (drag.moved) {
			__store.setLayerVectorRepeat(drag.layerId, drag.nextRepeat, true)
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'intertwine-lasso') {
		const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
		if (layer?.vectorScene && !layer.locked) {
			const inv = invertMatrix(sceneToArtboardMatrix(layer, layer.vectorScene))
			if (inv) {
				if (drag.dragged && drag.artPoints.length >= 3) {
					const localLasso = drag.artPoints.map((p) => ({
						x: inv[0] * p.x + inv[2] * p.y + inv[4],
						y: inv[1] * p.x + inv[3] * p.y + inv[5]
					}))
					__store.applyIntertwineLasso(layer.id, localLasso, drag.reverse)
				} else {
					const lx = inv[0] * drag.startAx + inv[2] * drag.startAy + inv[4]
					const ly = inv[1] * drag.startAx + inv[3] * drag.startAy + inv[5]
					__store.toggleIntertwineCrossing(layer.id, lx, ly, drag.reverse)
				}
			}
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'touch-type-glyph') {
		if (drag.moved) {
			__store.commitHistory('Touch Type', 'text')
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'symbol-sprayer') {
		if (drag.moved) {
			__store.commitHistory(`Symbol ${__store.symbolSprayerMode}`, 'layer')
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'artboard-move') {
		if (drag.moved) {
			if (drag.duplicateMode && e) {
				const rect = containerRef.current?.getBoundingClientRect()
				const sx = rect ? e.clientX - rect.left : 0
				const sy = rect ? e.clientY - rect.top : 0
				const endAx = (sx - camRef.current.panX) / camRef.current.zoom
				const endAy = (sy - camRef.current.panY) / camRef.current.zoom
				__store.duplicateArtboard(drag.artboardId, {
					dx: Math.round(endAx - drag.startAx),
					dy: Math.round(endAy - drag.startAy)
				})
			} else {
				__store.commitHistory('Move Artboard', 'layer')
			}
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'artboard-resize') {
		if (drag.moved) {
			__store.commitHistory('Resize Artboard', 'layer')
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'artboard-new') {
		const rw = Math.round(Math.abs(drag.curAx - drag.startAx))
		const rh = Math.round(Math.abs(drag.curAy - drag.startAy))
		if (rw >= 64 && rh >= 64) {
			__store.createArtboardRect(
				Math.round(Math.min(drag.startAx, drag.curAx)),
				Math.round(Math.min(drag.startAy, drag.curAy)),
				rw,
				rh
			)
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'perspective-grid-handle') {
		if (drag.moved) {
			__store.commitHistory('Adjust Perspective Grid', 'layer')
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'graph-frame') {
		let gx = Math.min(drag.startAx, drag.curAx)
		let gy = Math.min(drag.startAy, drag.curAy)
		let gw = Math.abs(drag.curAx - drag.startAx)
		let gh = Math.abs(drag.curAy - drag.startAy)
		if (!drag.moved || gw < 32 || gh < 32) {
			gw = 480
			gh = 320
			gx = drag.startAx - gw * 0.5
			gy = drag.startAy - gh * 0.5
		}
		__store.createVectorGraphLayer(gx, gy, gw, gh)
		pushSceneToCompositor()
	} else if (drag.kind === 'vector-blend-spine-drag') {
		delete d.layerPatch[drag.layerId]
		if (drag.moved) {
			__store.updateVectorBlendSpec(drag.layerId, { spine: drag.nextSpine }, true)
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'width-tool-drag') {
		delete d.layerPatch[drag.layerId]
		if (drag.moved) {
			__store.updateLayerVectorAppearance(drag.layerId, drag.nextAppearance, true, 'Variable Width')
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'live-corner-drag') {
		delete d.layerPatch[drag.layerId]
		if (drag.moved) {
			__store.updateLayerLiveCorners(drag.layerId, drag.nextRadii, true)
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'vector-freehand') {
		if (drag.mode === 'pencil') {
			const fitted = fitPencilStrokeToPath(
				drag.artPoints,
				__store.pencilFidelity,
				14 / Math.max(0.25, camRef.current.zoom)
			)
			if (fitted && fitted.subPaths.length > 0) {
				const closed = Boolean(fitted.subPaths[0]?.closed)
				const strokeW = Math.max(2, shapeStrokeWidth)
				const reframed = reframeVectorPathBounds(fitted, 0, 0, strokeW)
				__store.addVectorPathLayer({
					name: 'Pencil Path',
					path: reframed.path,
					x: reframed.x,
					y: reframed.y,
					width: reframed.width,
					height: reframed.height,
					fillColor: closed ? shapeFill : 'none',
					fillOpacity: closed ? 1 : 0,
					strokeColor: shapeStroke,
					strokeWidth: strokeW
				})
			}
		} else if (drag.mode === 'smooth' && drag.layerId) {
			const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
			if (layer?.shapeSpec && !layer.locked) {
				const basePath = layer.shapeSpec.path ?? convertShapeSpecToPath(layer.shapeSpec)
				const localPts = drag.artPoints.map((p) => {
					const lp = artToLayerPx(layer, p.x, p.y)
					return { x: lp.lx, y: lp.ly }
				})
				const res = smoothPathAlongStroke(
					basePath,
					localPts,
					24 / Math.max(0.25, camRef.current.zoom)
				)
				if (res.changed) {
					updateVectorPathSpec(layer.id, res.spec, {
						reframe: true,
						commit: true,
						label: 'Smooth Path'
					})
				}
			}
		} else if (drag.mode === 'path-eraser' && drag.layerId) {
			const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
			if (layer?.shapeSpec && !layer.locked) {
				const basePath = layer.shapeSpec.path ?? convertShapeSpecToPath(layer.shapeSpec)
				const localPts = drag.artPoints.map((p) => {
					const lp = artToLayerPx(layer, p.x, p.y)
					return { x: lp.lx, y: lp.ly }
				})
				const res = erasePathAlongStroke(
					basePath,
					localPts,
					14 / Math.max(0.25, camRef.current.zoom)
				)
				if (res.changed) {
					updateVectorPathSpec(layer.id, res.spec, {
						reframe: true,
						commit: true,
						label: 'Erase Path'
					})
				}
			}
		} else if (drag.mode === 'join' && drag.artPoints.length >= 2) {
			__store.applyScrubJoinAtStroke(drag.artPoints, __store.scrubJoinRadius)
		} else if (drag.mode === 'knife' && drag.artPoints.length >= 2) {
			__store.applyKnifeSlice(__store.selectedLayerIds, drag.artPoints)
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'vector-node-move') {
		const patchedPath = drag.isVectorMask
			? d.layerPatch[drag.layerId]?.vectorMask
			: d.layerPatch[drag.layerId]?.shapeSpec?.path
		delete d.layerPatch[drag.layerId]
		if (drag.moved && patchedPath) {
			if (drag.isVectorMask) {
				__store.updateLayerVectorMask(drag.layerId, patchedPath, {
					commit: true,
					label: 'Edit Vector Mask'
				})
			} else {
				updateVectorPathSpec(drag.layerId, patchedPath, {
					reframe: true,
					commit: true,
					label: 'Move Anchor'
				})
			}
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'vector-handle-drag') {
		const patchedPath = drag.isVectorMask
			? d.layerPatch[drag.layerId]?.vectorMask
			: d.layerPatch[drag.layerId]?.shapeSpec?.path
		delete d.layerPatch[drag.layerId]
		if (drag.pullFromAnchor && !drag.moved) {
			const toggledPath: VectorPathSpec = {
				...drag.basePath,
				subPaths: drag.basePath.subPaths.map((sub) =>
					sub.id === drag.subPathId ? toggleNodeAnchorKind(sub, drag.nodeId) : sub
				)
			}
			if (drag.isVectorMask) {
				__store.updateLayerVectorMask(drag.layerId, toggledPath, {
					commit: true,
					label: 'Convert Mask Anchor'
				})
			} else {
				updateVectorPathSpec(drag.layerId, toggledPath, {
					reframe: true,
					commit: true,
					label: 'Convert Anchor'
				})
			}
		} else if (patchedPath) {
			if (drag.isVectorMask) {
				__store.updateLayerVectorMask(drag.layerId, patchedPath, {
					commit: true,
					label: 'Adjust Mask Handle'
				})
			} else {
				updateVectorPathSpec(drag.layerId, patchedPath, {
					reframe: true,
					commit: true,
					label: drag.pullFromAnchor ? 'Pull Smooth Handles' : 'Adjust Bezier Handle'
				})
			}
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'vector-segment-bend') {
		const patchedPath = drag.isVectorMask
			? d.layerPatch[drag.layerId]?.vectorMask
			: d.layerPatch[drag.layerId]?.shapeSpec?.path
		delete d.layerPatch[drag.layerId]
		if (drag.moved && patchedPath) {
			if (drag.isVectorMask) {
				__store.updateLayerVectorMask(drag.layerId, patchedPath, {
					commit: true,
					label: 'Bend Mask Curve'
				})
			} else {
				updateVectorPathSpec(drag.layerId, patchedPath, {
					reframe: true,
					commit: true,
					label: 'Bend Curve'
				})
			}
		}
		pushSceneToCompositor()
	} else if (drag.kind === 'vector-node-marquee') {
		const nm = d.nodeMarquee
		d.nodeMarquee = null
		const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
		const basePath = drag.isVectorMask
			? layer?.vectorMask
			: layer?.shapeSpec
				? (layer.shapeSpec.path ?? convertShapeSpecToPath(layer.shapeSpec))
				: null
		if (nm && layer && basePath) {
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
			const st = useStudioStore.getState()
			const selVec = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
			if (st.fillDrawMode !== 'pixels' && selVec?.shapeSpec && !selVec.locked) {
				// Apply directly as a live vector gradient fill so the On-Canvas Gradient Annotator activates immediately!
				const b = getShapeLocalBounds(selVec)
				const bw = Math.max(1, b.maxX - b.minX)
				const bh = Math.max(1, b.maxY - b.minY)
				const p0 = artToLayerPx(selVec, g.x0, g.y0)
				const p1 = artToLayerPx(selVec, g.x1, g.y1)
				const x1 = (p0.lx - b.minX) / bw
				const y1 = (p0.ly - b.minY) / bh
				const x2 = (p1.lx - b.minX) / bw
				const y2 = (p1.ly - b.minY) / bh
				const stops = (
					st.gradientReverse
						? [...st.gradientStops].reverse().map((s) => ({ ...s, offset: 1 - s.offset }))
						: st.gradientStops.map((s) => ({ ...s }))
				).sort((a, c) => a.offset - c.offset)
				if (g.kind === 'radial') {
					const rNorm = Math.max(0.05, Math.hypot(p1.lx - p0.lx, p1.ly - p0.ly) / Math.max(bw, bh))
					const angleDeg = Math.round((Math.atan2(p1.ly - p0.ly, p1.lx - p0.lx) * 180) / Math.PI)
					st.updateLayerVectorFillPaint(
						selVec.id,
						{
							kind: 'radial-gradient',
							cx: x1,
							cy: y1,
							r: rNorm,
							fx: x1,
							fy: y1,
							aspectRatio: 1,
							angleDeg,
							units: 'objectBoundingBox',
							stops
						},
						true,
						'Edit Gradient'
					)
				} else if (g.kind === 'conic') {
					const angleDeg = Math.round((Math.atan2(p1.ly - p0.ly, p1.lx - p0.lx) * 180) / Math.PI)
					st.updateLayerVectorFillPaint(
						selVec.id,
						{
							kind: 'conic-gradient',
							cx: x1,
							cy: y1,
							angleDeg,
							units: 'objectBoundingBox',
							stops
						},
						true,
						'Edit Gradient'
					)
				} else {
					st.updateLayerVectorFillPaint(
						selVec.id,
						{
							kind: 'linear-gradient',
							x1,
							y1,
							x2,
							y2,
							units: 'objectBoundingBox',
							stops
						},
						true,
						'Edit Gradient'
					)
				}
			} else {
				void st.applyGradientDrag(g.x0, g.y0, g.x1, g.y1)
			}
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
			// Live Draw-in-Perspective: project newly drawn shape straight onto active plane!
			const grid = activeDoc.perspectiveGrid
			if (grid?.visible && grid.activePlane !== 'none') {
				const uv0 = unprojectArtToPlaneUv(grid, grid.activePlane, x, y)
				const uv1 = unprojectArtToPlaneUv(grid, grid.activePlane, x + w, y + h)
				if (uv0 && uv1) {
					const clampUv = (v: number) => Math.max(-0.5, Math.min(1.5, v))
					let u0 = clampUv(Math.min(uv0.x, uv1.x))
					let u1 = clampUv(Math.max(uv0.x, uv1.x))
					let v0 = clampUv(Math.min(uv0.y, uv1.y))
					let v1 = clampUv(Math.max(uv0.y, uv1.y))
					if (u1 - u0 < 0.06) {
						const mid = (u0 + u1) * 0.5
						u0 = mid - 0.08
						u1 = mid + 0.08
					}
					if (v1 - v0 < 0.06) {
						const mid = (v0 + v1) * 0.5
						v0 = mid - 0.08
						v1 = mid + 0.08
					}
					useStudioStore
						.getState()
						.projectSelectedToPerspectivePlane(grid.activePlane, { u0, v0, u1, v1 })
				}
			}
		}
	} else if (drag.kind === 'paint' && (drag.mode === 'color' || drag.mode === 'erase-pixel')) {
		if (drag.useGpuBrush) {
			const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
			const overrideSize = layer
				? (brushSize * 1) / Math.max(0.01, Math.min(Math.abs(layer.scaleX), Math.abs(layer.scaleY)))
				: brushSize
			const finished = endViewportGpuBrushStroke(overrideSize)
			const existingNormal = layer?.perception?.normalDataUrl
			const shouldWriteImpastoNormal = Boolean(
				finished?.impastoNormalDataUrl && (!existingNormal || Boolean(layer?.impastoHeightDataUrl))
			)
			if (finished?.cleanCanvas) {
				compositorRef.current?.commitLayerSource(
					finished.layerId,
					finished.srcDataUrl,
					finished.cleanCanvas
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
			d.liveRasterOverride = null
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
										...layer?.perception,
										normalDataUrl: finished.impastoNormalDataUrl
									}
								}
							: {}),
						...(finished.newVectorStroke
							? {
									vectorBrushStrokes: [
										...(layer?.vectorBrushStrokes ?? []),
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
		} else if (paintEngineRef.current) {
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
		}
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

export function handleViewportDoubleClick(
	e: React.MouseEvent<HTMLCanvasElement>,
	ctx: ViewportPointerContext
): void {
	const {
		compositorRef,
		camRef,
		draftRef,
		updateCursorStyle,
		drawOverlay,
		commitPenDraft,
		screenToArt,
		openInlineTextForLayer
	} = ctx
	const __store = useStudioStore.getState()
	const activeDoc = ctx.resolvePaneDoc(__store)
	const {
		activeTool,
		selectedNodeIds,
		marqueeShape,
		selectionFeather,
		cropRect,
		showToast,
		selectLayer,
		setSelectedNodeIds,
		addLightAt,
		updateVectorPathSpec,
		commitCanvasSelection,
		applyActiveCrop
	} = __store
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
			const clamped = norm ? clampSelectionToCanvas(norm, activeDoc.width, activeDoc.height) : null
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
		const stNow = useStudioStore.getState()
		// Inside Vector Isolation: double-click nested group to drill deeper, or empty space to exit
		if (stNow.vectorIsolation) {
			const isoLayer = activeDoc.layers.find((l) => l.id === stNow.vectorIsolation!.layerId)
			const isoScene = isoLayer ? resolveLayerVectorScene(isoLayer, activeDoc.brandKit) : null
			if (isoLayer && isoScene) {
				const { lx, ly } = artToLayerPx(isoLayer, ax, ay)
				const sx = isoScene.viewBox.x + (lx / Math.max(1, isoLayer.width)) * isoScene.viewBox.width
				const sy =
					isoScene.viewBox.y + (ly / Math.max(1, isoLayer.height)) * isoScene.viewBox.height
				const childHit = hitTestVectorSceneChildAt(
					isoScene,
					stNow.vectorIsolation.groupPath,
					sx,
					sy,
					6 / Math.max(0.25, camRef.current.zoom)
				)
				if (childHit && childHit.type === 'group') {
					stNow.enterVectorIsolation(isoLayer.id, childHit.id)
					drawOverlay()
					return
				}
				if (!childHit) {
					stNow.exitVectorIsolation(0)
					drawOverlay()
					return
				}
			}
		}

		const hit = compositorRef.current?.hitTestLayerAt(activeDoc, ax, ay)
		if (hit && hit.kind === 'smart') {
			stNow.enterSmartContainer(hit.id)
		} else if (hit && hit.kind === 'text') {
			selectLayer(hit.id)
			openInlineTextForLayer(hit)
		} else if (hit && !hit.locked && hit.vectorScene?.root.graphSpec) {
			selectLayer(hit.id)
			stNow.setGraphDataPanelOpen(true)
		} else if (hit && hit.kind === 'svg' && hit.shapeSpec) {
			selectLayer(hit.id)
			stNow.setActiveTool('direct-select')
		} else if (hit && !hit.locked && resolveLayerVectorScene(hit, activeDoc.brandKit)) {
			selectLayer(hit.id)
			stNow.enterVectorIsolation(hit.id)
			drawOverlay()
		} else if (!hit && activeDoc.smartEditStack && activeDoc.smartEditStack.length > 0) {
			void stNow.exitSmartContainer()
		}
	}
}
