import type React from 'react'
import {
	computeTableDimensions,
	resizeFramePreservingContent,
	resizeTableColumn,
	resizeTableRow
} from '../../../lib/editorial'
import { hitTestTableDivider } from './editorialOverlay'
import { useBrushLibraryStore } from '../../../lib/brush/brushLibraryStore'
import {
	getActiveBrushTether,
	moveViewportGpuBrushStroke
} from '../../../lib/brush/viewportBrushSession'
import {
	compensateLayerBrushSize,
	computeAltDragBrushPatch,
	resolvePressureScale
} from '../../../lib/brushGeometry'
import { snapGradientEnd45 } from '../../../lib/fillEngine'
import {
	bresenhamLine,
	filterLCornerPixelPerfect,
	stampPixelBrush
} from '../../../lib/pixelPipeline'
import {
	applyCloneStampDabRect,
	applyHealingBrushDab,
	applySpotHealDabRect,
	applyToneBrushDabRect,
	mergeDirtyRect,
	type RetouchDirtyRect
} from '../../../lib/retouchEngine'
import { buildRasterSelectionFromAlpha } from '../../../lib/selectionMask'
import { normalizeSelectionRect, snapSegmentAngle45 } from '../../../lib/selectionOps'
import { decodeSmartObjectInWorker } from '../../../lib/smartSelect/neuralClient'
import type { VectorPathSpec } from '../../../lib/types'
import {
	applyAnchorHandleDrag,
	bendCubicSegment,
	collectVisibleHandleNodeIds,
	hitTestVectorPath
} from '../../../lib/vectorPath'
import { buildVectorShapeSvgDataUrl } from '../../../lib/vectorShapes'
import {
	applyCornerRadiiToPath,
	artToTargetLocal,
	buildEditableTargetAppearancePatch,
	buildEditableTargetCornerRadiiPatch,
	buildEditableTargetFillPaintPatch,
	buildEditableTargetMeshPatch,
	buildEditableTargetPathPatch,
	computeCornerWidgets,
	computeDraggedCornerRadius,
	detachLiveContainerLink,
	ensureShapeSpecAppearance,
	evaluateWidthAtT,
	hitTestArrangementCell,
	hitTestIntertwineCrossing,
	hitTestLivePaintFace,
	hitToleranceForTarget,
	invertMatrix,
	isVectorCapableLayer,
	moveMeshVertex,
	moveMeshVertexTangent,
	projectPointOntoPath,
	reframeVectorSceneLayer,
	resolveActiveEditableVectorTarget,
	resolveLayerVectorScene,
	sceneToArtboardMatrix,
	snapArtPointToPerspectiveGrid,
	snapVectorArtPoint,
	syncShapeSpecFromAppearance,
	targetLocalToArt,
	translateVectorNodeByArtDelta,
	updateCornerRadiusList,
	upsertWidthStop
} from '../../../lib/vector'
import {
	computeGradientLocalEndpoints,
	hitTestPerspectiveGridHandle,
	resolveLivePaintSession
} from './vectorAnnotators'
import { useStudioStore } from '../../../store/studioStore'
import {
	artToLayerPx,
	computeZoomBoxTarget,
	getLayerHandles,
	hitTestCropHandle,
	isLightsVisible,
	layerPxToArt,
	resolveShapeBuilderSession,
	RULER_PX
} from './viewportGeometry'
import type { ViewportPointerContext } from './viewportPointerContext'
import { isSelectionToolId } from './viewportRegistry'
import {
	computeCropDrag,
	computeLayerMoveDrag,
	computeLayerResizeDrag,
	computeLayerRotateDrag
} from './viewportTransform'

export function handleViewportPointerMove(
	e: React.PointerEvent<HTMLCanvasElement>,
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
		shiftHeldRef,
		altHeldRef,
		lastCursorEmitRef,
		draftRef,
		dragStateRef,
		lastInspectMsRef,
		lastStrokeAnchorRef,
		smartHoverRef,
		setInspectSample,
		pushSceneToCompositor,
		updateCursorStyle,
		drawOverlay,
		snapMagneticArtPoint,
		screenToArt,
		schedulePaintFlush
	} = ctx
	const __store = useStudioStore.getState()
	const activeDoc = ctx.resolvePaneDoc(__store)
	const {
		activeTool,
		viewChannel,
		inspectSoloSelected,
		wipeEnabled,
		wipeX,
		brushSize,
		brushHardness,
		brushOpacity,
		brushFlow,
		brushSmoothing,
		brushSpacing,
		brushColor,
		brushPreset,
		penMode,
		selectedNodeIds,
		symmetryMode,
		marqueeShape,
		smartBrushSize,
		lassoSmoothing,
		cropRect,
		cropAspect,
		canvasWrapMode,
		pixelPencilSize,
		pixelPerfectMode,
		pixelMirrorX,
		retouchSampleMode,
		retouchBlendMode,
		healDiffusion,
		cloneTransform,
		toneBrushMode,
		toneBrushRange,
		toneBrushStrength,
		toneProtectTones,
		spongeSaturate,
		setCursorPos,
		setSmartSelectOptions,
		setBrush
	} = __store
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
			activeTool === 'clone' ||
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
		d.hoverTableDivider = null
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
			const selTbl = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
			if (selTbl?.tableSpec && !selTbl.locked) {
				const divHit = hitTestTableDivider(selTbl, sx, sy, camRef.current)
				if (divHit) {
					d.hoverTableDivider = { layerId: selTbl.id, ...divHit }
				}
			}
		}

		d.hoverCropHandle =
			activeTool === 'crop' && cropRect ? hitTestCropHandle(cropRect, sx, sy, camRef.current) : null
		d.hoverPerspectiveHandle =
			activeTool === 'perspective-grid'
				? (hitTestPerspectiveGridHandle(activeDoc, sx, sy, camRef.current)?.part ?? null)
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

		d.shapeBuilderHoverCellId = null
		d.shapeBuilderEraseMode = e.altKey
		d.livePaintHoverFaceId = null
		d.intertwineHoverCrossingId = null
		d.blendHoverLayerId = null
		if (
			activeTool === 'live-paint' ||
			(activeTool === 'fill' && __store.fillToolMode === 'bucket' && __store.livePaintActive)
		) {
			const lpArr = resolveLivePaintSession(
				activeDoc,
				__store.selectedLayerIds,
				__store.livePaintGapPx,
				d
			)
			const face = lpArr ? hitTestLivePaintFace(lpArr, ax, ay) : null
			d.livePaintHoverFaceId = face?.id ?? null
		}
		if (activeTool === 'shape-builder' || (activeTool === 'select' && __store.shapeBuilderActive)) {
			const session = resolveShapeBuilderSession(
				activeDoc,
				__store.selectedLayerIds,
				__store.selectedVectorTargets,
				d
			)
			if (session) {
				const cell = hitTestArrangementCell(session.arr, ax, ay)
				d.shapeBuilderHoverCellId = cell?.id ?? null
			}
		}
		if (activeTool === 'blend' && __store.blendPickFirstLayerId) {
			for (let i = activeDoc.layers.length - 1; i >= 0; i--) {
				const cand = activeDoc.layers[i]!
				if (
					cand.id === __store.blendPickFirstLayerId ||
					!cand.visible ||
					cand.locked ||
					!isVectorCapableLayer(cand, activeDoc.brandKit)
				) {
					continue
				}
				const { lx, ly } = artToLayerPx(cand, ax, ay)
				if (lx >= -6 && lx <= cand.width + 6 && ly >= -6 && ly <= cand.height + 6) {
					d.blendHoverLayerId = cand.id
					break
				}
			}
		}
		if (activeTool === 'intertwine') {
			const iwLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
			if (
				iwLayer?.vectorScene &&
				iwLayer.vectorScene.root.children.length >= 2 &&
				!iwLayer.locked
			) {
				const inv = invertMatrix(sceneToArtboardMatrix(iwLayer, iwLayer.vectorScene))
				if (inv) {
					const sxLocal = inv[0] * ax + inv[2] * ay + inv[4]
					const syLocal = inv[1] * ax + inv[3] * ay + inv[5]
					const hit = hitTestIntertwineCrossing(iwLayer.vectorScene.root, sxLocal, syLocal)
					d.intertwineHoverCrossingId = hit?.id ?? null
				}
			}
		}

		d.vectorSegmentHover = null
		d.hoverCornerWidget = null
		d.vectorSnap = null
		d.widthToolHover = null
		const isWidthActive =
			activeTool === 'width' || (activeTool === 'direct-select' && __store.widthToolActive)
		if (!isWidthActive && d.hudText?.startsWith('Width')) {
			d.hudText = null
		}
		if (isWidthActive) {
			const wTarget = resolveActiveEditableVectorTarget(
				activeDoc,
				__store.selectedVectorTargets,
				__store.vectorIsolation
			)
			if (wTarget && !wTarget.layer.locked) {
				const { lx, ly } = artToTargetLocal(wTarget, ax, ay)
				const proj = projectPointOntoPath(wTarget.path, lx, ly)
				const tol = hitToleranceForTarget(wTarget, camRef.current.zoom, 24)
				if (proj && proj.dist <= tol) {
					const s0 = wTarget.appearance.strokes[0]
					const bw = Math.max(2, s0?.width ?? wTarget.layer.shapeSpec?.strokeWidth ?? 6)
					const w = evaluateWidthAtT(proj.t, bw, s0?.widthProfile)
					const cArt = targetLocalToArt(wTarget, proj.x, proj.y)
					const lArt = targetLocalToArt(
						wTarget,
						proj.x + proj.nx * w.left,
						proj.y + proj.ny * w.left
					)
					const rArt = targetLocalToArt(
						wTarget,
						proj.x - proj.nx * w.right,
						proj.y - proj.ny * w.right
					)
					d.widthToolHover = {
						layerId: wTarget.layer.id,
						t: proj.t,
						ax: cArt.ax,
						ay: cArt.ay,
						leftAx: lArt.ax,
						leftAy: lArt.ay,
						rightAx: rArt.ax,
						rightAy: rArt.ay,
						totalPx: Number((w.left + w.right).toFixed(1))
					}
					d.hudText = `Width · ${(w.left + w.right).toFixed(1)} px (Alt = asymmetric)`
				}
			}
		} else if ((activeTool === 'pen' && !d.penDraft) || activeTool === 'direct-select') {
			const vecSel = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
			if (
				activeTool === 'direct-select' &&
				__store.layerEditTarget === 'vector-mask' &&
				vecSel?.vectorMask &&
				!vecSel.locked
			) {
				const { lx, ly } = artToLayerPx(vecSel, ax, ay)
				const minScale = Math.max(
					0.1,
					Math.min(Math.abs(vecSel.scaleX || 1), Math.abs(vecSel.scaleY || 1))
				)
				const tol = 10 / Math.max(0.1, camRef.current.zoom * minScale)
				const vis = collectVisibleHandleNodeIds(vecSel.vectorMask, selectedNodeIds)
				const hit = hitTestVectorPath(vecSel.vectorMask, lx, ly, tol, vis)
				if (hit) {
					if (hit.kind === 'handle' || hit.kind === 'anchor') {
						const node = vecSel.vectorMask.subPaths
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
				}
			} else {
				const editHoverTarget = resolveActiveEditableVectorTarget(
					activeDoc,
					__store.selectedVectorTargets,
					__store.vectorIsolation
				)
				if (editHoverTarget && !editHoverTarget.layer.locked) {
					if (activeTool === 'direct-select') {
						const cornerBase = editHoverTarget.cornerBasePath ?? editHoverTarget.path
						const widgetInsetLocal =
							(16 / Math.max(0.25, camRef.current.zoom)) * editHoverTarget.localUnitsPerArtPx
						const widgets = computeCornerWidgets(
							cornerBase,
							editHoverTarget.cornerRadii,
							selectedNodeIds,
							widgetInsetLocal
						)
						for (const wgt of widgets) {
							const artW = targetLocalToArt(editHoverTarget, wgt.widgetX, wgt.widgetY)
							const wsx = camRef.current.panX + artW.ax * camRef.current.zoom
							const wsy = camRef.current.panY + artW.ay * camRef.current.zoom
							if (Math.hypot(sx - wsx, sy - wsy) <= 9.5) {
								d.hoverCornerWidget = {
									layerId: editHoverTarget.layer.id,
									nodeId: wgt.nodeId,
									x: artW.ax,
									y: artW.ay
								}
								break
							}
						}
					}
					const basePath = editHoverTarget.path
					const { lx, ly } = artToTargetLocal(editHoverTarget, ax, ay)
					const tol = hitToleranceForTarget(editHoverTarget, camRef.current.zoom, 10)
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
									const art = targetLocalToArt(editHoverTarget, ptX, ptY)
									d.vectorSegmentHover = { ax: art.ax, ay: art.ay, kind: hit.kind }
								}
							} else if (hit.kind === 'segment') {
								const art = targetLocalToArt(editHoverTarget, hit.x, hit.y)
								d.vectorSegmentHover = { ax: art.ax, ay: art.ay, kind: 'segment' }
							}
						} else if (penMode === 'add-anchor' && hit.kind === 'segment') {
							const art = targetLocalToArt(editHoverTarget, hit.x, hit.y)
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
								const art = targetLocalToArt(editHoverTarget, ptX, ptY)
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
								const art = targetLocalToArt(editHoverTarget, ptX, ptY)
								d.vectorSegmentHover = { ax: art.ax, ay: art.ay, kind: hit.kind }
							}
						} else if (hit.kind === 'segment' && (e.altKey || e.ctrlKey || e.metaKey)) {
							const art = targetLocalToArt(editHoverTarget, hit.x, hit.y)
							d.vectorSegmentHover = {
								ax: art.ax,
								ay: art.ay,
								kind: e.altKey ? 'add' : 'segment'
							}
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
		if (activeTool === 'select' && !__store.shapeBuilderActive) {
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
	d.vectorSegmentHover = null
	d.hoverCornerWidget = null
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

	if (drag.kind === 'zoom-box') {
		if (!drag.dragged && Math.hypot(sx - drag.startSx, sy - drag.startSy) >= 6) {
			drag.dragged = true
		}
		if (drag.dragged) {
			const box = { x0: drag.startAx, y0: drag.startAy, x1: ax, y1: ay }
			const zoomOut = e.altKey || drag.zoomOut
			d.zoomBox = box
			const rect = containerRef.current?.getBoundingClientRect()
			const target = rect
				? computeZoomBoxTarget(box, rect.width, rect.height, camRef.current.zoom, zoomOut)
				: null
			const bw = Math.round(Math.abs(box.x1 - box.x0))
			const bh = Math.round(Math.abs(box.y1 - box.y0))
			d.hudText = target
				? `${zoomOut ? 'Zoom Out' : 'Zoom'} · ${Math.round(target.zoom * 100)}% · ${bw} × ${bh} px`
				: `${zoomOut ? 'Zoom Out' : 'Zoom'} · ${bw} × ${bh} px`
			drawOverlay()
		}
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

	if (drag.kind === 'vector-target-move') {
		let dx = Math.round(ax - drag.startAx)
		let dy = Math.round(ay - drag.startAy)
		if (e.shiftKey) {
			if (Math.abs(dx) >= Math.abs(dy)) dy = 0
			else dx = 0
		}
		if (!drag.moved && Math.hypot(dx, dy) > 1.5) {
			drag.moved = true
		}
		const nodeTargetsByLayer = new Map<string, string[]>()
		const wholeLayerIds = new Set<string>()
		for (const t of drag.targets) {
			if (t.kind === 'layer') wholeLayerIds.add(t.layerId)
			else {
				const list = nodeTargetsByLayer.get(t.layerId) ?? []
				list.push(t.nodeId)
				nodeTargetsByLayer.set(t.layerId, list)
			}
		}
		for (const [layerId, orig] of Object.entries(drag.origLayers)) {
			if (wholeLayerIds.has(layerId)) {
				d.layerPatch[layerId] = { x: orig.x + dx, y: orig.y + dy }
				continue
			}
			const nids = nodeTargetsByLayer.get(layerId)
			if (!nids || nids.length === 0) continue
			const baseScene = orig.vectorScene ?? resolveLayerVectorScene(orig, activeDoc.brandKit)
			if (!baseScene) continue
			let nextScene = baseScene
			for (const nid of nids) {
				nextScene = translateVectorNodeByArtDelta(orig, nextScene, nid, dx, dy)
			}
			const detached = detachLiveContainerLink(nextScene)
			if (detached.detachedKind) drag.detachedKind = detached.detachedKind
			const reframed = reframeVectorSceneLayer(orig, detached.scene)
			d.layerPatch[layerId] = {
				x: reframed.x,
				y: reframed.y,
				width: reframed.width,
				height: reframed.height,
				vectorScene: reframed.vectorScene,
				svgMarkup: reframed.svgMarkup,
				srcDataUrl: reframed.srcDataUrl
			}
		}
		d.hudText = `ΔX: ${dx} · ΔY: ${dy}`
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

	if (drag.kind === 'shape-builder') {
		const eraseNow = e.altKey || drag.eraseMode
		drag.eraseMode = eraseNow
		const last = drag.trail[drag.trail.length - 1]
		if (!last || Math.hypot(ax - last.x, ay - last.y) >= 3 / Math.max(0.25, camRef.current.zoom)) {
			drag.trail.push({ x: ax, y: ay })
		}
		const cell = hitTestArrangementCell(drag.arr, ax, ay)
		if (cell && !drag.cellIds.includes(cell.id)) {
			drag.cellIds.push(cell.id)
		}
		d.shapeBuilderDragCellIds = [...drag.cellIds]
		d.shapeBuilderEraseMode = eraseNow
		d.shapeBuilderTrail = [...drag.trail]
		d.hudText = eraseNow
			? `Erase ${drag.cellIds.length} region${drag.cellIds.length === 1 ? '' : 's'} (−)`
			: `Merge ${drag.cellIds.length} region${drag.cellIds.length === 1 ? '' : 's'} (+)`
		drawOverlay()
		return
	}

	if (drag.kind === 'vector-gradient-annotator') {
		const layer = drag.origLayer ?? activeDoc.layers.find((l) => l.id === drag.layerId)
		if (!layer || (!layer.shapeSpec && !drag.sceneNodeId)) return
		const { lx, ly } = drag.artToLocal
			? artToTargetLocal({ artToLocal: drag.artToLocal }, ax, ay)
			: artToLayerPx(layer, ax, ay)
		const b = drag.bounds
		const bw = Math.max(1e-3, b.maxX - b.minX)
		const bh = Math.max(1e-3, b.maxY - b.minY)
		const nx = (lx - b.minX) / bw
		const ny = (ly - b.minY) / bh
		const nextPaint = structuredClone(drag.nextPaint)
		const isBbox = nextPaint.units === 'objectBoundingBox'
		drag.moved = true

		if (drag.part === 'start') {
			if (nextPaint.kind === 'linear-gradient') {
				nextPaint.x1 = isBbox ? nx : lx
				nextPaint.y1 = isBbox ? ny : ly
			} else if (nextPaint.kind === 'radial-gradient') {
				const prevCx = nextPaint.cx
				const prevCy = nextPaint.cy
				nextPaint.cx = isBbox ? nx : lx
				nextPaint.cy = isBbox ? ny : ly
				if (nextPaint.fx !== undefined && nextPaint.fy !== undefined) {
					nextPaint.fx += nextPaint.cx - prevCx
					nextPaint.fy += nextPaint.cy - prevCy
				}
			} else {
				nextPaint.cx = isBbox ? nx : lx
				nextPaint.cy = isBbox ? ny : ly
			}
			d.hudText = 'Gradient Origin'
		} else if (drag.part === 'end') {
			if (nextPaint.kind === 'linear-gradient') {
				nextPaint.x2 = isBbox ? nx : lx
				nextPaint.y2 = isBbox ? ny : ly
			} else if (nextPaint.kind === 'radial-gradient') {
				const cxL = isBbox ? b.minX + nextPaint.cx * bw : nextPaint.cx
				const cyL = isBbox ? b.minY + nextPaint.cy * bh : nextPaint.cy
				const dist = Math.max(4, Math.hypot(lx - cxL, ly - cyL))
				nextPaint.r = isBbox ? dist / Math.max(bw, bh) : dist
				nextPaint.angleDeg = Math.round((Math.atan2(ly - cyL, lx - cxL) * 180) / Math.PI)
				d.hudText = `Radius ${Math.round(dist)} px · ${nextPaint.angleDeg}°`
			} else {
				const cxL = isBbox ? b.minX + nextPaint.cx * bw : nextPaint.cx
				const cyL = isBbox ? b.minY + nextPaint.cy * bh : nextPaint.cy
				nextPaint.angleDeg = Math.round((Math.atan2(ly - cyL, lx - cxL) * 180) / Math.PI)
				d.hudText = `Angle ${nextPaint.angleDeg}°`
			}
		} else if (drag.part === 'focal' && nextPaint.kind === 'radial-gradient') {
			nextPaint.fx = isBbox ? nx : lx
			nextPaint.fy = isBbox ? ny : ly
			d.hudText = `Focal (${Math.round(nx * 100)}%, ${Math.round(ny * 100)}%)`
		} else if (drag.part === 'aspect' && nextPaint.kind === 'radial-gradient') {
			const cxL = isBbox ? b.minX + nextPaint.cx * bw : nextPaint.cx
			const cyL = isBbox ? b.minY + nextPaint.cy * bh : nextPaint.cy
			const rL = Math.max(4, isBbox ? nextPaint.r * Math.max(bw, bh) : nextPaint.r)
			const dMinor = Math.max(4, Math.hypot(lx - cxL, ly - cyL))
			nextPaint.aspectRatio = Number(Math.max(0.15, Math.min(3.5, dMinor / rL)).toFixed(2))
			d.hudText = `Aspect ${Math.round(nextPaint.aspectRatio * 100)}%`
		} else if (drag.part === 'stop' && drag.stopIndex !== undefined) {
			const ep = computeGradientLocalEndpoints(nextPaint, b)
			const vx = ep.x2 - ep.x1
			const vy = ep.y2 - ep.y1
			const l2 = vx * vx + vy * vy
			const proj =
				l2 > 1e-4
					? Math.max(0.01, Math.min(0.99, ((lx - ep.x1) * vx + (ly - ep.y1) * vy) / l2))
					: 0.5
			const px = ep.x1 + vx * proj
			const py = ep.y1 + vy * proj
			const perpScreen = Math.hypot(lx - px, ly - py) * camRef.current.zoom
			if (perpScreen > 34 && nextPaint.stops.length > 2) {
				drag.removedStop = true
				d.hudText = 'Release to remove stop'
			} else {
				drag.removedStop = false
				const st = nextPaint.stops[drag.stopIndex]
				if (st) {
					st.offset = Number(proj.toFixed(3))
					nextPaint.stops.sort((a, c) => a.offset - c.offset)
					drag.stopIndex = nextPaint.stops.indexOf(st)
				}
				d.hudText = `Stop ${Math.round(proj * 100)}%`
			}
		} else if (drag.part === 'midpoint' && drag.stopIndex !== undefined) {
			const ep = computeGradientLocalEndpoints(nextPaint, b)
			const vx = ep.x2 - ep.x1
			const vy = ep.y2 - ep.y1
			const l2 = vx * vx + vy * vy
			const proj = l2 > 1e-4 ? ((lx - ep.x1) * vx + (ly - ep.y1) * vy) / l2 : 0.5
			const a = nextPaint.stops[drag.stopIndex]
			const c = nextPaint.stops[drag.stopIndex + 1]
			if (a && c && c.offset - a.offset > 1e-4) {
				const mid = Math.max(0.08, Math.min(0.92, (proj - a.offset) / (c.offset - a.offset)))
				a.midpoint = Number(mid.toFixed(2))
				d.hudText = `Midpoint ${Math.round(mid * 100)}%`
			}
		}

		drag.nextPaint = nextPaint
		const previewApp = structuredClone(drag.baseAppearance)
		if (previewApp.fills[0]) previewApp.fills[0] = { ...previewApp.fills[0], paint: nextPaint }
		if (drag.sceneNodeId) {
			const built = buildEditableTargetFillPaintPatch(
				layer,
				{ kind: 'scene-node', nodeId: drag.sceneNodeId, appearance: drag.baseAppearance },
				nextPaint
			)
			if (built) d.layerPatch[layer.id] = built.patch
		} else if (layer.shapeSpec) {
			d.layerPatch[layer.id] = {
				shapeSpec: syncShapeSpecFromAppearance(layer.shapeSpec, previewApp)
			}
		}
		pushSceneToCompositor()
		drawOverlay()
		return
	}

	if (drag.kind === 'vector-freeform-drag') {
		const layer = drag.origLayer ?? activeDoc.layers.find((l) => l.id === drag.layerId)
		if (!layer || (!layer.shapeSpec && !drag.sceneNodeId)) return
		const { lx, ly } = drag.artToLocal
			? artToTargetLocal({ artToLocal: drag.artToLocal }, ax, ay)
			: artToLayerPx(layer, ax, ay)
		const b = drag.bounds
		const bw = Math.max(1e-3, b.maxX - b.minX)
		const bh = Math.max(1e-3, b.maxY - b.minY)
		const nextPaint = structuredClone(drag.nextPaint)
		drag.moved = true

		if (drag.part === 'point') {
			const u = Math.max(0, Math.min(1, (lx - b.minX) / bw))
			const v = Math.max(0, Math.min(1, (ly - b.minY) / bh))
			nextPaint.points = nextPaint.points.map((p) =>
				p.id === drag.stopId ? { ...p, x: Number(u.toFixed(3)), y: Number(v.toFixed(3)) } : p
			)
			d.hudText = `Point (${Math.round(u * 100)}%, ${Math.round(v * 100)}%)`
		} else {
			const pt = nextPaint.points.find((p) => p.id === drag.stopId)
			if (pt) {
				const baseRad = Math.max(8, Math.min(bw, bh) * 0.22)
				const dist = Math.hypot(lx - (b.minX + pt.x * bw), ly - (b.minY + pt.y * bh))
				const spread = Number(Math.max(0.25, Math.min(3.0, dist / baseRad)).toFixed(2))
				pt.spread = spread
				d.hudText = `Spread ${Math.round(spread * 100)}%`
			}
		}

		drag.nextPaint = nextPaint
		const previewApp = structuredClone(drag.baseAppearance)
		if (previewApp.fills[0]) previewApp.fills[0] = { ...previewApp.fills[0], paint: nextPaint }
		if (drag.sceneNodeId) {
			const built = buildEditableTargetFillPaintPatch(
				layer,
				{ kind: 'scene-node', nodeId: drag.sceneNodeId, appearance: drag.baseAppearance },
				nextPaint
			)
			if (built) d.layerPatch[layer.id] = built.patch
		} else if (layer.shapeSpec) {
			d.layerPatch[layer.id] = {
				shapeSpec: syncShapeSpecFromAppearance(layer.shapeSpec, previewApp)
			}
		}
		pushSceneToCompositor()
		drawOverlay()
		return
	}

	if (drag.kind === 'vector-mesh-drag') {
		const layer = drag.origLayer ?? activeDoc.layers.find((l) => l.id === drag.layerId)
		if (!layer || (!layer.shapeSpec && !drag.sceneNodeId)) return
		const { lx, ly } = drag.artToLocal
			? artToTargetLocal({ artToLocal: drag.artToLocal }, ax, ay)
			: artToLayerPx(layer, ax, ay)
		drag.moved = true
		if (drag.part === 'vertex') {
			drag.nextMesh = moveMeshVertex(drag.baseMesh, drag.vertexId, lx, ly)
			d.hudText = `Mesh Point (${Math.round(lx)}, ${Math.round(ly)})`
		} else if (drag.arm) {
			const v = drag.baseMesh.vertices.find((it) => it.id === drag.vertexId)
			if (v) {
				drag.nextMesh = moveMeshVertexTangent(
					drag.baseMesh,
					drag.vertexId,
					drag.arm,
					lx - v.x,
					ly - v.y,
					e.altKey
				)
				d.hudText = `Mesh Tangent (${Math.round(lx - v.x)}, ${Math.round(ly - v.y)})`
			}
		}
		if (drag.sceneNodeId) {
			const built = buildEditableTargetMeshPatch(
				layer,
				{
					kind: 'scene-node',
					nodeId: drag.sceneNodeId,
					path: { subPaths: [], fillRule: 'nonzero' }
				},
				drag.nextMesh
			)
			if (built) d.layerPatch[layer.id] = built.patch
		} else if (layer.shapeSpec) {
			d.layerPatch[layer.id] = { shapeSpec: { ...layer.shapeSpec, mesh: drag.nextMesh } }
		}
		pushSceneToCompositor()
		drawOverlay()
		return
	}

	if (drag.kind === 'vector-blend-spine-drag') {
		const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
		if (!layer?.vectorScene?.root.blendSpec) return
		const vb = layer.vectorScene.viewBox
		const { lx, ly } = artToLayerPx(layer, ax, ay)
		const sxScene = vb.x + (lx / Math.max(1, layer.width)) * vb.width
		const syScene = vb.y + (ly / Math.max(1, layer.height)) * vb.height
		const dsx = sxScene - drag.startSx
		const dsy = syScene - drag.startSy
		drag.moved = true
		const nextSpine: VectorPathSpec = {
			...drag.baseSpine,
			subPaths: drag.baseSpine.subPaths.map((sp) => {
				if (sp.id !== drag.subPathId) return sp
				if (drag.part === 'anchor' && drag.nodeId) {
					return {
						...sp,
						nodes: sp.nodes.map((nd) =>
							nd.id === drag.nodeId ? { ...nd, x: nd.x + dsx, y: nd.y + dsy } : nd
						)
					}
				}
				if (drag.part === 'handle' && drag.nodeId && drag.which) {
					return {
						...sp,
						nodes: sp.nodes.map((nd) =>
							nd.id === drag.nodeId
								? applyAnchorHandleDrag(nd, drag.which!, sxScene - nd.x, syScene - nd.y, e.altKey)
								: nd
						)
					}
				}
				if (drag.part === 'segment' && drag.segIndex !== undefined && drag.t !== undefined) {
					const nextIdx = (drag.segIndex + 1) % sp.nodes.length
					const a = sp.nodes[drag.segIndex]!
					const b = sp.nodes[nextIdx]!
					const bent = bendCubicSegment(a, b, drag.t, dsx, dsy)
					const nextNodes = [...sp.nodes]
					nextNodes[drag.segIndex] = bent.a
					nextNodes[nextIdx] = bent.b
					return { ...sp, nodes: nextNodes }
				}
				return sp
			})
		}
		drag.nextSpine = nextSpine
		const nextScene = {
			...layer.vectorScene,
			root: {
				...layer.vectorScene.root,
				blendSpec: { ...layer.vectorScene.root.blendSpec, spine: nextSpine }
			}
		}
		d.layerPatch[layer.id] = { vectorScene: nextScene }
		d.hudText = `Blend Spine · Δ ${Math.round(dsx)}, ${Math.round(dsy)} px`
		pushSceneToCompositor()
		drawOverlay()
		return
	}

	if (drag.kind === 'width-tool-drag') {
		const layer = drag.origLayer ?? activeDoc.layers.find((l) => l.id === drag.layerId)
		if (!layer || (!layer.shapeSpec && !drag.sceneNodeId)) return
		const { lx, ly } = drag.artToLocal
			? artToTargetLocal({ artToLocal: drag.artToLocal }, ax, ay)
			: artToLayerPx(layer, ax, ay)
		const dx = lx - drag.originLx
		const dy = ly - drag.originLy
		const signedPerp = dx * drag.nx + dy * drag.ny
		let nextLeft: number
		let nextRight: number
		if (e.altKey) {
			if (signedPerp >= 0) {
				nextLeft = Math.max(0.4, Math.min(200, Math.abs(signedPerp)))
				nextRight = drag.startRight
			} else {
				nextLeft = drag.startLeft
				nextRight = Math.max(0.4, Math.min(200, Math.abs(signedPerp)))
			}
		} else {
			const half = Math.max(0.4, Math.min(200, Math.hypot(dx, dy)))
			nextLeft = half
			nextRight = half
		}
		drag.moved = true
		const nextApp = structuredClone(drag.baseAppearance)
		const st0 = nextApp.strokes[0]
		if (st0) {
			st0.widthProfile = upsertWidthStop(
				st0.widthProfile,
				drag.t,
				nextLeft,
				nextRight,
				drag.baseWidth
			)
		}
		drag.nextAppearance = nextApp
		if (drag.sceneNodeId) {
			const built = buildEditableTargetAppearancePatch(
				layer,
				{ kind: 'scene-node', nodeId: drag.sceneNodeId },
				nextApp
			)
			if (built) d.layerPatch[layer.id] = built.patch
		} else if (layer.shapeSpec) {
			const nextSpec = syncShapeSpecFromAppearance(layer.shapeSpec, nextApp)
			d.layerPatch[layer.id] = { shapeSpec: nextSpec }
		}
		const toArt = (tx: number, ty: number) =>
			drag.localToArt
				? targetLocalToArt({ localToArt: drag.localToArt }, tx, ty)
				: layerPxToArt(layer, tx, ty)
		const cArt = toArt(drag.originLx, drag.originLy)
		const lArt = toArt(drag.originLx + drag.nx * nextLeft, drag.originLy + drag.ny * nextLeft)
		const rArt = toArt(drag.originLx - drag.nx * nextRight, drag.originLy - drag.ny * nextRight)
		d.widthToolHover = {
			layerId: layer.id,
			t: drag.t,
			ax: cArt.ax,
			ay: cArt.ay,
			leftAx: lArt.ax,
			leftAy: lArt.ay,
			rightAx: rArt.ax,
			rightAy: rArt.ay,
			totalPx: Number((nextLeft + nextRight).toFixed(1))
		}
		d.hudText = e.altKey
			? `Width (Asym): L ${nextLeft.toFixed(1)} · R ${nextRight.toFixed(1)} px`
			: `Width: ${(nextLeft + nextRight).toFixed(1)} px`
		pushSceneToCompositor()
		drawOverlay()
		return
	}

	if (drag.kind === 'live-corner-drag') {
		const layer = drag.origLayer ?? activeDoc.layers.find((l) => l.id === drag.layerId)
		if (!layer || (!layer.shapeSpec && !drag.sceneNodeId)) return
		const { lx, ly } = drag.artToLocal
			? artToTargetLocal({ artToLocal: drag.artToLocal }, ax, ay)
			: artToLayerPx(layer, ax, ay)
		const insetLocal = (16 / Math.max(0.25, camRef.current.zoom)) * (drag.localUnitsPerArtPx ?? 1)
		const nextR = computeDraggedCornerRadius(drag.widget, lx, ly, insetLocal)
		drag.moved = true
		drag.nextRadii = updateCornerRadiusList(drag.baseRadii, drag.targetNodeIds, nextR)
		if (drag.sceneNodeId) {
			const built = buildEditableTargetCornerRadiiPatch(
				layer,
				{
					kind: 'scene-node',
					nodeId: drag.sceneNodeId,
					path: drag.basePath,
					cornerBasePath: drag.basePath
				},
				drag.nextRadii
			)
			if (built) d.layerPatch[layer.id] = built.patch
		} else if (layer.shapeSpec) {
			const filleted = applyCornerRadiiToPath(drag.basePath, drag.nextRadii)
			const nextSpec = {
				...layer.shapeSpec,
				kind: 'path' as const,
				path: filleted,
				cornerBasePath: drag.basePath,
				cornerRadii: drag.nextRadii
			}
			d.layerPatch[layer.id] = {
				shapeSpec: nextSpec,
				srcDataUrl: buildVectorShapeSvgDataUrl(nextSpec)
			}
		}
		d.hudText = `R: ${nextR} px · ${drag.widget.style}`
		pushSceneToCompositor()
		drawOverlay()
		return
	}

	if (drag.kind === 'vector-repeat-gizmo') {
		const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
		if (!layer) return
		const dx = ax - drag.startAx
		const dy = ay - drag.startAy
		const next = { ...drag.baseRepeat }
		const scaleX = Math.max(0.05, Math.abs(layer.scaleX || 1))
		const scaleY = Math.max(0.05, Math.abs(layer.scaleY || 1))

		if (drag.part === 'radial-radius') {
			const nextR = Math.max(
				0,
				Math.min(480, Math.round((drag.baseRepeat.radiusPx ?? 90) + dx / scaleX))
			)
			next.radiusPx = nextR
			d.hudText = `Radial Radius · ${nextR} px`
		} else if (drag.part === 'radial-sweep') {
			const deltaDeg = Math.round((dx - dy) * 0.8)
			const nextEnd = Math.max(30, Math.min(360, (drag.baseRepeat.endAngleDeg ?? 360) + deltaDeg))
			next.endAngleDeg = nextEnd
			d.hudText = `Radial Sweep · ${nextEnd}°`
		} else if (drag.part === 'grid-gap-x') {
			const nextGapX = Math.max(
				-80,
				Math.min(240, Math.round((drag.baseRepeat.gapX ?? 24) + dx / scaleX))
			)
			next.gapX = nextGapX
			if (e.shiftKey) next.gapY = nextGapX
			d.hudText = `Grid Gap X · ${nextGapX} px`
		} else if (drag.part === 'grid-gap-y') {
			const nextGapY = Math.max(
				-80,
				Math.min(240, Math.round((drag.baseRepeat.gapY ?? 24) + dy / scaleY))
			)
			next.gapY = nextGapY
			if (e.shiftKey) next.gapX = nextGapY
			d.hudText = `Grid Gap Y · ${nextGapY} px`
		} else if (drag.part === 'mirror-offset') {
			const nextOff = Math.max(
				-200,
				Math.min(320, Math.round((drag.baseRepeat.axisOffsetPx ?? 24) + dx / scaleX))
			)
			next.axisOffsetPx = nextOff
			d.hudText = `Mirror Axis · ${nextOff} px`
		} else if (drag.part === 'mirror-angle') {
			let nextAng = Math.max(
				-90,
				Math.min(90, Math.round((drag.baseRepeat.axisAngleDeg ?? 0) + dx * 0.6))
			)
			if (e.shiftKey) nextAng = Math.round(nextAng / 15) * 15
			next.axisAngleDeg = nextAng
			d.hudText = `Mirror Angle · ${nextAng}°`
		}

		drag.moved = true
		drag.nextRepeat = next
		if (layer.shapeSpec) {
			const app = ensureShapeSpecAppearance(layer.shapeSpec)
			d.layerPatch[layer.id] = {
				shapeSpec: syncShapeSpecFromAppearance(layer.shapeSpec, { ...app, repeat: next })
			}
		} else if (layer.vectorScene) {
			d.layerPatch[layer.id] = {
				vectorScene: {
					...layer.vectorScene,
					root: { ...layer.vectorScene.root, repeat: next }
				}
			}
		}
		pushSceneToCompositor()
		drawOverlay()
		return
	}

	if (drag.kind === 'intertwine-lasso') {
		if (Math.hypot(ax - drag.startAx, ay - drag.startAy) > 6) {
			drag.dragged = true
		}
		if (drag.dragged) {
			const last = drag.artPoints[drag.artPoints.length - 1]
			if (
				!last ||
				Math.hypot(ax - last.x, ay - last.y) >= 4 / Math.max(0.25, camRef.current.zoom)
			) {
				drag.artPoints.push({ x: ax, y: ay })
			}
			d.intertwineLassoPts = drag.artPoints
			d.hudText = drag.reverse ? 'Intertwine Lasso (Reverse)' : 'Intertwine Lasso · Flip Weave'
			drawOverlay()
		}
		return
	}

	if (drag.kind === 'touch-type-glyph') {
		const target = activeDoc.layers.find((l) => l.id === drag.layerId)
		if (target?.kind === 'text' && target.textStyle && !target.locked) {
			const { lx, ly } = artToLayerPx(target, ax, ay)
			const dx = lx - drag.startLx
			const dy = ly - drag.startLy
			if (Math.hypot(dx, dy) > 1.5) drag.moved = true
			if (drag.part === 'move') {
				__store.updateTextGlyphTransform(
					target.id,
					drag.glyphIndex,
					{
						dx: Number((drag.baseTransform.dx + dx).toFixed(1)),
						dy: Number((drag.baseTransform.dy + dy).toFixed(1))
					},
					false
				)
				d.hudText = `Glyph Δ ${Math.round(drag.baseTransform.dx + dx)}, ${Math.round(drag.baseTransform.dy + dy)} px`
			} else if (drag.part === 'rotate') {
				const curAngle = Math.atan2(ly - drag.centerLy, lx - drag.centerLx)
				let deltaDeg = ((curAngle - drag.startAngle) * 180) / Math.PI
				let nextDeg = drag.baseTransform.rotationDeg + deltaDeg
				if (e.shiftKey) nextDeg = Math.round(nextDeg / 15) * 15
				__store.updateTextGlyphTransform(
					target.id,
					drag.glyphIndex,
					{ rotationDeg: Number(nextDeg.toFixed(1)) },
					false
				)
				d.hudText = `Glyph ${Math.round(nextDeg)}°`
			} else {
				const curDist = Math.max(4, Math.hypot(lx - drag.centerLx, ly - drag.centerLy))
				const ratio = Math.max(0.2, Math.min(6, curDist / drag.startDist))
				const nextSx = Number(
					Math.max(0.2, Math.min(6, drag.baseTransform.scaleX * ratio)).toFixed(3)
				)
				const nextSy = Number(
					Math.max(0.2, Math.min(6, drag.baseTransform.scaleY * ratio)).toFixed(3)
				)
				__store.updateTextGlyphTransform(
					target.id,
					drag.glyphIndex,
					{ scaleX: nextSx, scaleY: nextSy },
					false
				)
				d.hudText = `Glyph ${Math.round(nextSx * 100)}%`
			}
			pushSceneToCompositor()
			drawOverlay()
		}
		return
	}

	if (drag.kind === 'symbol-sprayer') {
		const stepDist = Math.hypot(ax - drag.lastAx, ay - drag.lastAy)
		if (stepDist >= 8 / Math.max(0.25, camRef.current.zoom)) {
			__store.applySymbolSprayerAtStroke(
				[
					{ x: drag.lastAx, y: drag.lastAy },
					{ x: ax, y: ay }
				],
				{ altReverse: drag.altReverse || e.altKey, commit: false }
			)
			drag.lastAx = ax
			drag.lastAy = ay
			drag.moved = true
			pushSceneToCompositor()
		}
		drawOverlay()
		return
	}

	if (drag.kind === 'artboard-move') {
		const stepDx = ax - drag.lastAx
		const stepDy = ay - drag.lastAy
		if (Math.hypot(ax - drag.startAx, ay - drag.startAy) > 3) drag.moved = true
		if (drag.moved && !drag.duplicateMode && (Math.abs(stepDx) >= 1 || Math.abs(stepDy) >= 1)) {
			__store.moveArtboard(drag.artboardId, stepDx, stepDy, undefined, false)
			drag.lastAx = ax
			drag.lastAy = ay
			pushSceneToCompositor()
		}
		d.hudText = drag.duplicateMode
			? `Alt+Drag Duplicate Artboard (${Math.round(ax - drag.startAx)}, ${Math.round(ay - drag.startAy)})`
			: `Move Artboard (${Math.round(ax - drag.startAx)}, ${Math.round(ay - drag.startAy)})`
		drawOverlay()
		return
	}

	if (drag.kind === 'artboard-resize') {
		const dx = Math.round(ax - drag.startAx)
		const dy = Math.round(ay - drag.startAy)
		if (Math.hypot(dx, dy) > 2) drag.moved = true
		const o = drag.origRect
		let x = o.x
		let y = o.y
		let w = o.width
		let h = o.height
		if (drag.handle.includes('e')) w = Math.max(64, o.width + dx)
		if (drag.handle.includes('s')) h = Math.max(64, o.height + dy)
		if (drag.handle.includes('w')) {
			const nw = Math.max(64, o.width - dx)
			x = o.x + (o.width - nw)
			w = nw
		}
		if (drag.handle.includes('n')) {
			const nh = Math.max(64, o.height - dy)
			y = o.y + (o.height - nh)
			h = nh
		}
		__store.updateArtboard(drag.artboardId, { x, y, width: w, height: h }, false)
		d.hudText = `Artboard ${w}×${h} px`
		pushSceneToCompositor()
		drawOverlay()
		return
	}

	if (drag.kind === 'artboard-new') {
		drag.curAx = ax
		drag.curAy = ay
		const rx = Math.round(Math.min(drag.startAx, ax))
		const ry = Math.round(Math.min(drag.startAy, ay))
		const rw = Math.round(Math.abs(ax - drag.startAx))
		const rh = Math.round(Math.abs(ay - drag.startAy))
		d.draftArtboardRect = { x: rx, y: ry, width: rw, height: rh }
		d.hudText = `New Artboard ${rw}×${rh} px`
		drawOverlay()
		return
	}

	if (drag.kind === 'vector-freehand') {
		const minStep = 2.5 / Math.max(0.25, camRef.current.zoom)
		const last = drag.artPoints[drag.artPoints.length - 1]
		if (!last || Math.hypot(ax - last.x, ay - last.y) >= minStep) {
			drag.artPoints.push({ x: ax, y: ay })
		}
		d.freehandVectorPts = drag.artPoints
		d.freehandVectorMode = drag.mode
		d.hudText =
			drag.mode === 'pencil'
				? `Pencil · ${drag.artPoints.length} pts`
				: drag.mode === 'smooth'
					? 'Smooth Path'
					: drag.mode === 'join'
						? 'Scrub Join'
						: drag.mode === 'path-eraser'
							? 'Erase Path'
							: 'Knife Slice'
		drawOverlay()
		return
	}

	if (drag.kind === 'vector-node-move') {
		const layer = drag.origLayer ?? activeDoc.layers.find((l) => l.id === drag.layerId)
		if (!layer || (!drag.isVectorMask && !layer.shapeSpec && !drag.sceneNodeId)) return
		const { lx, ly } = drag.artToLocal
			? artToTargetLocal({ artToLocal: drag.artToLocal }, ax, ay)
			: artToLayerPx(layer, ax, ay)
		let dlx = lx - drag.startLx
		let dly = ly - drag.startLy
		if (e.shiftKey) {
			if (Math.abs(dlx) >= Math.abs(dly)) dly = 0
			else dlx = 0
		}
		d.vectorSnap = null
		if (__store.snapEnabled && !e.altKey && !drag.isVectorMask) {
			const movedIds = Object.keys(drag.origPositions)
			const primaryId = movedIds[0]
			const origPrimary = primaryId ? drag.origPositions[primaryId] : null
			if (origPrimary) {
				const candArt = drag.localToArt
					? targetLocalToArt(
							{ localToArt: drag.localToArt },
							origPrimary.x + dlx,
							origPrimary.y + dly
						)
					: layerPxToArt(layer, origPrimary.x + dlx, origPrimary.y + dly)
				const snap = snapVectorArtPoint(activeDoc, candArt.ax, candArt.ay, {
					excludeNodeIds: new Set(movedIds),
					toleranceArtPx: 8 / Math.max(0.25, camRef.current.zoom)
				})
				if (snap) {
					const snappedLocal = drag.artToLocal
						? artToTargetLocal({ artToLocal: drag.artToLocal }, snap.x, snap.y)
						: artToLayerPx(layer, snap.x, snap.y)
					dlx = snappedLocal.lx - origPrimary.x
					dly = snappedLocal.ly - origPrimary.y
					d.vectorSnap = snap
				}
			}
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
		if (drag.isVectorMask) {
			d.layerPatch[layer.id] = { vectorMask: nextPath }
		} else if (drag.sceneNodeId) {
			const built = buildEditableTargetPathPatch(
				layer,
				{ kind: 'scene-node', nodeId: drag.sceneNodeId },
				nextPath,
				{ reframe: true }
			)
			if (built) d.layerPatch[layer.id] = built.patch
		} else if (layer.shapeSpec) {
			const nextSpec = { ...layer.shapeSpec, kind: 'path' as const, path: nextPath }
			d.layerPatch[layer.id] = {
				shapeSpec: nextSpec,
				srcDataUrl: buildVectorShapeSvgDataUrl(nextSpec)
			}
		}
		d.hudText = d.vectorSnap
			? `${d.vectorSnap.label} · Δ ${Math.round(dlx)}, ${Math.round(dly)} px`
			: `Δ ${Math.round(dlx)}, ${Math.round(dly)} px`
		pushSceneToCompositor()
		drawOverlay()
		return
	}

	if (drag.kind === 'vector-handle-drag') {
		const layer = drag.origLayer ?? activeDoc.layers.find((l) => l.id === drag.layerId)
		if (!layer || (!drag.isVectorMask && !layer.shapeSpec && !drag.sceneNodeId)) return
		const { lx, ly } = drag.artToLocal
			? artToTargetLocal({ artToLocal: drag.artToLocal }, ax, ay)
			: artToLayerPx(layer, ax, ay)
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
		if (drag.isVectorMask) {
			d.layerPatch[layer.id] = { vectorMask: nextPath }
		} else if (drag.sceneNodeId) {
			const built = buildEditableTargetPathPatch(
				layer,
				{ kind: 'scene-node', nodeId: drag.sceneNodeId },
				nextPath,
				{ reframe: true }
			)
			if (built) d.layerPatch[layer.id] = built.patch
		} else if (layer.shapeSpec) {
			const nextSpec = { ...layer.shapeSpec, kind: 'path' as const, path: nextPath }
			d.layerPatch[layer.id] = {
				shapeSpec: nextSpec,
				srcDataUrl: buildVectorShapeSvgDataUrl(nextSpec)
			}
		}
		d.hudText = `${drag.which === 'in' ? 'In' : 'Out'} · ${Math.round(handleLen)} px · ${handleDeg}°`
		pushSceneToCompositor()
		drawOverlay()
		return
	}

	if (drag.kind === 'vector-segment-bend') {
		const layer = drag.origLayer ?? activeDoc.layers.find((l) => l.id === drag.layerId)
		if (!layer || (!drag.isVectorMask && !layer.shapeSpec && !drag.sceneNodeId)) return
		const { lx, ly } = drag.artToLocal
			? artToTargetLocal({ artToLocal: drag.artToLocal }, ax, ay)
			: artToLayerPx(layer, ax, ay)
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
		if (drag.isVectorMask) {
			d.layerPatch[layer.id] = { vectorMask: nextPath }
		} else if (drag.sceneNodeId) {
			const built = buildEditableTargetPathPatch(
				layer,
				{ kind: 'scene-node', nodeId: drag.sceneNodeId },
				nextPath,
				{ reframe: true }
			)
			if (built) d.layerPatch[layer.id] = built.patch
		} else if (layer.shapeSpec) {
			const nextSpec = { ...layer.shapeSpec, kind: 'path' as const, path: nextPath }
			d.layerPatch[layer.id] = {
				shapeSpec: nextSpec,
				srcDataUrl: buildVectorShapeSvgDataUrl(nextSpec)
			}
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
			const rect = normalizeSelectionRect(drag.startAx, drag.startAy, ax, ay, e.shiftKey, e.altKey)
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

	if (drag.kind === 'picture-frame-pan') {
		const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
		if (!layer?.frameSpec) return
		const dx = Math.round(ax - drag.startAx)
		const dy = Math.round(ay - drag.startAy)
		if (Math.hypot(dx, dy) > 1.5) drag.moved = true
		d.layerPatch[drag.layerId] = {
			frameSpec: {
				...layer.frameSpec,
				fitMode: 'manual',
				contentOffsetX: drag.origOffsetX + dx,
				contentOffsetY: drag.origOffsetY + dy,
				contentScaleX: drag.origScaleX,
				contentScaleY: drag.origScaleY
			}
		}
		d.hudText = `Pan Photo · ΔX:${dx} ΔY:${dy}`
		pushSceneToCompositor()
		drawOverlay()
		return
	}

	if (drag.kind === 'story-thread-draw') {
		if (Math.hypot(ax - drag.startAx, ay - drag.startAy) >= 8) drag.moved = true
		d.draftStoryFrameBox = { x0: drag.startAx, y0: drag.startAy, x1: ax, y1: ay }
		d.hudText = `Threaded Frame · ${Math.round(Math.abs(ax - drag.startAx))} × ${Math.round(Math.abs(ay - drag.startAy))} px`
		drawOverlay()
		return
	}

	if (drag.kind === 'table-divider') {
		const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
		if (!layer?.tableSpec) return
		const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
		const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
		const delta = drag.axis === 'col' ? (ax - drag.startAx) / absSx : (ay - drag.startAy) / absSy
		if (Math.abs(delta) > 1) drag.moved = true
		const nextSpec =
			drag.axis === 'col'
				? resizeTableColumn(drag.origSpec, drag.index, drag.origSize + delta)
				: resizeTableRow(drag.origSpec, drag.index, drag.origSize + delta)
		const dims = computeTableDimensions(nextSpec)
		d.layerPatch[drag.layerId] = {
			tableSpec: nextSpec,
			width: dims.width,
			height: dims.height
		}
		d.hoverTableDivider = { layerId: drag.layerId, axis: drag.axis, index: drag.index }
		d.hudText =
			drag.axis === 'col'
				? `Col ${drag.index + 1}: ${nextSpec.colWidths[drag.index]} px`
				: `Row ${drag.index + 1}: ${nextSpec.rowHeights[drag.index]} px`
		pushSceneToCompositor()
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
		if (drag.origLayer.storyFrame) {
			const nextX = res.patch.x ?? drag.origLayer.x
			const nextY = res.patch.y ?? drag.origLayer.y
			const nextW = Math.max(
				48,
				Math.round(drag.origLayer.width * Math.abs(res.patch.scaleX ?? drag.origLayer.scaleX))
			)
			const nextH = Math.max(
				36,
				Math.round(drag.origLayer.height * Math.abs(res.patch.scaleY ?? drag.origLayer.scaleY))
			)
			d.layerPatch[drag.layerId] = {
				x: Math.round(nextX),
				y: Math.round(nextY),
				width: nextW,
				height: nextH,
				scaleX: 1,
				scaleY: 1
			}
			d.hudText = `Story Frame · ${nextW} × ${nextH} px`
		} else if (drag.origLayer.frameSpec) {
			const nextX = Math.round(res.patch.x ?? drag.origLayer.x)
			const nextY = Math.round(res.patch.y ?? drag.origLayer.y)
			const nextW = Math.max(
				24,
				Math.round(drag.origLayer.width * Math.abs(res.patch.scaleX ?? drag.origLayer.scaleX))
			)
			const nextH = Math.max(
				24,
				Math.round(drag.origLayer.height * Math.abs(res.patch.scaleY ?? drag.origLayer.scaleY))
			)
			const cropped = resizeFramePreservingContent(drag.origLayer, {
				x: nextX,
				y: nextY,
				width: nextW,
				height: nextH
			})
			d.layerPatch[drag.layerId] = cropped
			d.hudText = `Crop Frame · ${cropped.width} × ${cropped.height} px`
		} else {
			d.layerPatch[drag.layerId] = res.patch
			d.hudText = res.hudText
		}
		d.smartGuides = res.smartGuides
		d.spacingGuides = []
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
			shiftKey: e.shiftKey,
			origLayer: drag.origLayer,
			pivotLocal: drag.pivotLocal
		})
		d.layerPatch[drag.layerId] = {
			...(res.x !== undefined ? { x: res.x } : {}),
			...(res.y !== undefined ? { y: res.y } : {}),
			rotation: res.rotation
		}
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

	if (drag.kind === 'perspective-grid-handle') {
		const g = drag.origGrid
		drag.moved = true
		const st = useStudioStore.getState()
		if (drag.part === 'vp-left') {
			const rx = Math.round(ax)
			const ry = Math.round(ay)
			st.updatePerspectiveGrid(
				{
					vpLeft: { x: rx, y: ry },
					horizonY: ry,
					...(g.mode === '1-point' ? { vpRight: { x: rx, y: ry } } : {})
				},
				false
			)
			d.hudText = `${g.mode === '1-point' ? 'VP' : 'VP-L'}: ${rx}, ${ry}`
		} else if (drag.part === 'vp-right') {
			const rx = Math.round(ax)
			const ry = Math.round(ay)
			st.updatePerspectiveGrid({ vpRight: { x: rx, y: ry }, horizonY: ry }, false)
			d.hudText = `VP-R: ${rx}, ${ry}`
		} else if (drag.part === 'vp-vertical') {
			const rx = Math.round(ax)
			const ry = Math.round(ay)
			st.updatePerspectiveGrid({ vpVertical: { x: rx, y: ry } }, false)
			d.hudText = `VP-V: ${rx}, ${ry}`
		} else if (drag.part === 'horizon') {
			const ry = Math.round(ay)
			st.updatePerspectiveGrid({ horizonY: ry }, false)
			d.hudText = `Horizon Y: ${ry} px`
		} else if (drag.part === 'ground') {
			const rx = Math.round(ax)
			const ry = Math.round(ay)
			st.updatePerspectiveGrid({ spineX: rx, groundY: ry }, false)
			d.hudText = `Ground: ${rx}, ${ry}`
		} else if (drag.part === 'spine') {
			const rx = Math.round(ax)
			const nextH = Math.max(60, Math.round(g.groundY - ay))
			st.updatePerspectiveGrid({ spineX: rx, planeHeightPx: nextH }, false)
			d.hudText = `Height: ${nextH} px`
		}
		drawOverlay()
		return
	}

	if (drag.kind === 'graph-frame') {
		drag.curAx = ax
		drag.curAy = ay
		if (Math.hypot(ax - drag.startAx, ay - drag.startAy) >= 6) drag.moved = true
		d.draftGraphFrame = { x0: drag.startAx, y0: drag.startAy, x1: ax, y1: ay }
		d.hudText = `Graph · ${Math.round(Math.abs(ax - drag.startAx))} × ${Math.round(Math.abs(ay - drag.startAy))} px`
		drawOverlay()
		return
	}

	if (drag.kind === 'shape') {
		let x1 = ax
		let y1 = ay
		if (
			activeDoc.perspectiveGrid?.visible &&
			activeDoc.perspectiveGrid.snapEnabled &&
			activeDoc.perspectiveGrid.activePlane !== 'none'
		) {
			const sn = snapArtPointToPerspectiveGrid(
				activeDoc.perspectiveGrid,
				x1,
				y1,
				14 / Math.max(0.25, camRef.current.zoom)
			)
			x1 = sn.x
			y1 = sn.y
		}
		if (e.shiftKey) {
			const side = Math.max(Math.abs(x1 - drag.startAx), Math.abs(y1 - drag.startAy))
			x1 = drag.startAx + Math.sign(x1 - drag.startAx || 1) * side
			y1 = drag.startAy + Math.sign(y1 - drag.startAy || 1) * side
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

	if (drag.kind === 'retouch-pin-drag') {
		const layer = activeDoc.layers.find((l) => l.id === drag.layerId)
		if (!layer) return
		const { lx, ly } = artToLayerPx(layer, ax, ay)
		const dLx = lx - drag.startLx
		const dLy = ly - drag.startLy
		if (drag.part === 'source') {
			useStudioStore.getState().updateRetouchPin(
				drag.layerId,
				drag.pinId,
				{
					sourceOffset: {
						dx: drag.origOffset.dx + dLx,
						dy: drag.origOffset.dy + dLy
					}
				},
				false
			)
		} else {
			useStudioStore.getState().updateRetouchPin(
				drag.layerId,
				drag.pinId,
				{
					points: drag.origPoints.map((pt) => ({ x: pt.x + dLx, y: pt.y + dLy }))
				},
				false
			)
		}
		pushSceneToCompositor()
		drawOverlay()
		return
	}

	if (drag.kind === 'retouch-mask-stroke') {
		const stroke = d.retouchMaskStrokes[drag.strokeIndex]
		if (stroke) {
			const last = stroke.points[stroke.points.length - 1]
			if (!last || Math.hypot(ax - last.x, ay - last.y) >= Math.max(1.5, stroke.radiusArt * 0.25)) {
				stroke.points.push({ x: ax, y: ay })
				drawOverlay()
			}
		}
		return
	}

	if (drag.kind === 'patch-lasso') {
		const last = drag.points[drag.points.length - 1]
		if (!last || Math.hypot(ax - last.x, ay - last.y) >= 2.5) {
			drag.points.push({ x: ax, y: ay })
			if (d.patchDraft) d.patchDraft.points = drag.points
			drawOverlay()
		}
		return
	}

	if (drag.kind === 'patch-drag') {
		drag.offsetX = ax - drag.startAx
		drag.offsetY = ay - drag.startAy
		if (d.patchDraft) {
			d.patchDraft.offsetX = drag.offsetX
			d.patchDraft.offsetY = drag.offsetY
		}
		drawOverlay()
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
		const stepDist = Math.max(
			1.5,
			compRadius *
				(drag.tool === 'clone' || (drag.tool === 'heal' && drag.healMode === 'heal-brush')
					? 0.34
					: drag.tool === 'heal'
						? 0.42
						: 0.28)
		)
		let dirtyRect: RetouchDirtyRect | null = null
		for (const ev of events) {
			const pt = screenToArt(ev.clientX, ev.clientY)
			if (drag.hasCloneSource) {
				d.cloneActiveSrcArt = { x: pt.ax + drag.artOffX, y: pt.ay + drag.artOffY }
			}
			const { lx, ly } = artToLayerPx(layer, pt.ax, pt.ay)
			const dist = Math.hypot(lx - drag.lastLx, ly - drag.lastLy)
			if (dist < stepDist) continue
			const steps = Math.max(1, Math.floor(dist / stepDist))
			for (let s = 1; s <= steps; s++) {
				const tFrac = s / steps
				const sxPt = drag.lastLx + (lx - drag.lastLx) * tFrac
				const syPt = drag.lastLy + (ly - drag.lastLy) * tFrac
				let res: import('../../../lib/retouchEngine').RetouchDabResult
				if (drag.tool === 'clone') {
					res = applyCloneStampDabRect(
						drag.buf,
						drag.sourceSnapshot,
						sxPt,
						syPt,
						sxPt + drag.cloneOffX,
						syPt + drag.cloneOffY,
						compRadius,
						{
							hardness: brushHardness,
							opacity: brushOpacity,
							blendMode: retouchBlendMode,
							transform: cloneTransform,
							referenceBg: drag.referenceBg
						}
					)
				} else if (drag.tool === 'heal') {
					if (drag.healMode === 'heal-brush') {
						res = applyHealingBrushDab(
							drag.buf,
							drag.sourceSnapshot,
							sxPt,
							syPt,
							sxPt + drag.cloneOffX,
							syPt + drag.cloneOffY,
							compRadius,
							{
								hardness: brushHardness,
								opacity: brushOpacity,
								diffusion: healDiffusion,
								blendMode: retouchBlendMode,
								transform: cloneTransform,
								referenceBg: drag.referenceBg
							}
						)
					} else {
						res = applySpotHealDabRect(drag.buf, sxPt, syPt, compRadius, {
							hardness: brushHardness,
							opacity: brushOpacity,
							blendMode: retouchBlendMode,
							sourceSnapshot: retouchSampleMode === 'current' ? undefined : drag.sourceSnapshot
						})
					}
				} else {
					res = applyToneBrushDabRect(
						drag.buf,
						sxPt,
						syPt,
						compRadius,
						toneBrushMode,
						toneBrushRange,
						toneBrushStrength,
						brushHardness,
						spongeSaturate,
						toneProtectTones
					)
				}
				dirtyRect = mergeDirtyRect(dirtyRect, res.dirtyRect)
			}
			drag.lastLx = lx
			drag.lastLy = ly
		}
		if (dirtyRect) {
			const rCtx = drag.canvas.getContext('2d')
			if (rCtx) {
				rCtx.putImageData(drag.imgData, 0, 0, dirtyRect.x, dirtyRect.y, dirtyRect.w, dirtyRect.h)
			}
			schedulePaintFlush(true)
		}
		if (drag.hasCloneSource) drawOverlay()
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
			if (!layer) return
			const isErase = drag.mode === 'erase-pixel'
			if (drag.useGpuBrush) {
				const overrideSize = compensateLayerBrushSize(brushSize, layer.scaleX, layer.scaleY)
				for (const ev of events) {
					const pt = screenToArt(ev.clientX, ev.clientY)
					const { lx, ly } = artToLayerPx(layer, pt.ax, pt.ay)
					moveViewportGpuBrushStroke({ lx, ly, event: ev, overrideSize })
					lastStrokeAnchorRef.current = {
						layerId: layer.id,
						mode: isErase ? 'erase-pixel' : 'color',
						lx,
						ly
					}
				}
				schedulePaintFlush(true)
				if (getActiveBrushTether()) {
					drawOverlay()
				}
				return
			}
			const peng = paintEngineRef.current
			if (!peng) return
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
						? {
								preset: (useBrushLibraryStore.getState().activePresetId ||
									brushPreset) as typeof brushPreset,
								symmetry: symmetryMode,
								wrapMode: canvasWrapMode
							}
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
