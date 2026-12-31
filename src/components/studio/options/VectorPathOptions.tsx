// Illustrator Bezier Pen & Direct Select Options
// ----------------------------------------------
// Description: Lean primary top bar for Pen (P) & Direct Select (A) with contextual anchor kind
// selector and rich progressively disclosed point, handle, align, and path operations.

import {
	AlignCenterHorizontal,
	AlignCenterVertical,
	AlignEndHorizontal,
	AlignEndVertical,
	AlignStartHorizontal,
	AlignStartVertical,
	Trash2
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useT, useTr } from '../../../lib/i18n'
import { normalizeSelectedIds } from '../../../lib/layerSelection'
import { clampSelectionToCanvas, normalizeLassoSelection } from '../../../lib/selectionOps'
import type {
	PenToolMode,
	VectorAnchorKind,
	VectorAnchorNode,
	VectorPathSpec
} from '../../../lib/types'
import {
	artToTargetLocal,
	averageSelectedNodes,
	computeCornerWidgets,
	resolveActiveEditableVectorTarget,
	targetLocalToArt,
	updateCornerRadiusList,
	type VectorCornerStyle
} from '../../../lib/vector'
import {
	alignSelectedNodes,
	applyAnchorHandleDrag,
	autoSmoothSelectedNodes,
	breakPathAtNodes,
	convertShapeSpecToPath,
	equalizeNodeHandles,
	joinSelectedEndpoints,
	retractNodeHandles,
	reverseVectorPath,
	sampleVectorPathToArtboardPoints,
	setNodeAnchorKind,
	simplifyVectorPath,
	subdivideVectorPath,
	type VectorNodeAlignMode
} from '../../../lib/vectorPath'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { ToolSubIcon } from '../StudioIcons'
import { StudioSlider } from '../StudioSlider'
import { PEN_MODES, VECTOR_BOOLEAN_OPS } from '../toolVariants'
import { artToLayerPx, layerPxToArt } from '../viewport/viewportGeometry'
import { OptionsMorePopover } from './OptionsMorePopover'

const PRIMARY_PEN_MODES: readonly PenToolMode[] = [
	'pen',
	'curvature',
	'pencil',
	'smooth',
	'join',
	'scissors',
	'knife'
]
const MODIFY_PEN_MODES: readonly PenToolMode[] = [
	'path-eraser',
	'add-anchor',
	'delete-anchor',
	'convert-anchor'
]

const safeHexColor = (val: string | undefined, fallback: string): string =>
	val && /^#[0-9a-f]{6}$/i.test(val.trim()) ? val.trim() : fallback

const ANCHOR_KINDS: ReadonlyArray<{ id: VectorAnchorKind; short: string; title: string }> = [
	{ id: 'corner', short: 'Corner', title: 'Independent corner handles' },
	{ id: 'smooth', short: 'Smooth', title: 'Collinear tangent handles' },
	{ id: 'symmetric', short: 'Sym', title: 'Mirrored equal-length handles' }
]

export function VectorPathOptions() {
	const tr = useTr()
	const t = useT()
	const activeTool = useStudioStore((s) => s.activeTool)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)
	const penMode = useStudioStore((s) => s.penMode)
	const penOutputMode = useStudioStore((s) => s.penOutputMode)
	const pencilFidelity = useStudioStore((s) => s.pencilFidelity)
	const scrubJoinRadius = useStudioStore((s) => s.scrubJoinRadius)
	const setScrubJoinRadius = useStudioStore((s) => s.setScrubJoinRadius)
	const widthToolActive = useStudioStore((s) => s.widthToolActive)
	const layerEditTarget = useStudioStore((s) => s.layerEditTarget)
	const selectedNodeIds = useStudioStore((s) => s.selectedNodeIds)
	const shapeFill = useStudioStore((s) => s.shapeFill)
	const shapeStroke = useStudioStore((s) => s.shapeStroke)
	const shapeStrokeWidth = useStudioStore((s) => s.shapeStrokeWidth)

	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const setPenMode = useStudioStore((s) => s.setPenMode)
	const setPenOutputMode = useStudioStore((s) => s.setPenOutputMode)
	const setPencilFidelity = useStudioStore((s) => s.setPencilFidelity)
	const toggleWidthTool = useStudioStore((s) => s.toggleWidthTool)
	const setOffsetPathDialogOpen = useStudioStore((s) => s.setOffsetPathDialogOpen)
	const outlineLayerStroke = useStudioStore((s) => s.outlineLayerStroke)
	const expandLayerAppearance = useStudioStore((s) => s.expandLayerAppearance)
	const setLayerEditTarget = useStudioStore((s) => s.setLayerEditTarget)
	const setSelectedNodeIds = useStudioStore((s) => s.setSelectedNodeIds)
	const setShapeOptions = useStudioStore((s) => s.setShapeOptions)
	const updateVectorShapeSpec = useStudioStore((s) => s.updateVectorShapeSpec)
	const updateVectorPathSpec = useStudioStore((s) => s.updateVectorPathSpec)
	const updateLayerLiveCorners = useStudioStore((s) => s.updateLayerLiveCorners)
	const splitVectorLayerIntoGrid = useStudioStore((s) => s.splitVectorLayerIntoGrid)
	const cleanupDocumentVectorPaths = useStudioStore((s) => s.cleanupDocumentVectorPaths)
	const toggleLayerVectorMaskInverted = useStudioStore((s) => s.toggleLayerVectorMaskInverted)
	const toggleLayerVectorMaskDisabled = useStudioStore((s) => s.toggleLayerVectorMaskDisabled)
	const setLayerVectorMaskFeather = useStudioStore((s) => s.setLayerVectorMaskFeather)
	const removeLayerVectorMask = useStudioStore((s) => s.removeLayerVectorMask)
	const convertLayerShapeToPath = useStudioStore((s) => s.convertLayerShapeToPath)
	const ungroupSelectedTarget = useStudioStore((s) => s.ungroupSelectedTarget)
	const setRecolorDialogOpen = useStudioStore((s) => s.setRecolorDialogOpen)
	const applyVectorBoolean = useStudioStore((s) => s.applyVectorBoolean)
	const commitCanvasSelection = useStudioStore((s) => s.commitCanvasSelection)
	const addLayerMask = useStudioStore((s) => s.addLayerMask)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const showToast = useStudioStore((s) => s.showToast)

	const [simplifyTol, setSimplifyTol] = useState(3.5)
	const [gridRows, setGridRows] = useState(2)
	const [gridCols, setGridCols] = useState(2)
	const [gridGutter, setGridGutter] = useState(8)

	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)
	const selectedVectorTargets = useStudioStore((s) => s.selectedVectorTargets)
	const vectorIsolation = useStudioStore((s) => s.vectorIsolation)
	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const activeEditTarget = resolveActiveEditableVectorTarget(
		activeDoc,
		selectedVectorTargets,
		vectorIsolation
	)
	const targetLayer = activeEditTarget?.layer ?? selectedLayer
	const spec = targetLayer?.shapeSpec
	const pathSpec = spec?.path
	const editablePath: VectorPathSpec | null = activeEditTarget
		? activeEditTarget.path
		: spec
			? (pathSpec ?? convertShapeSpecToPath(spec))
			: null
	const activeSceneNodeId = activeEditTarget?.nodeId
	const vectorSelectedCount = Math.max(
		selectedVectorTargets.length,
		selectedIds.filter((id) => {
			const l = activeDoc.layers.find((item) => item.id === id)
			return Boolean(l && (l.shapeSpec || l.vectorScene))
		}).length
	)

	const colorRafRef = useRef<number | null>(null)
	const pendingColorFnRef = useRef<(() => void) | null>(null)
	const scheduleColorUpdate = (fn: () => void) => {
		pendingColorFnRef.current = fn
		if (colorRafRef.current !== null) return
		colorRafRef.current = window.requestAnimationFrame(() => {
			colorRafRef.current = null
			const run = pendingColorFnRef.current
			pendingColorFnRef.current = null
			run?.()
		})
	}
	useEffect(() => {
		return () => {
			if (colorRafRef.current !== null) window.cancelAnimationFrame(colorRafRef.current)
		}
	}, [])

	// Resolve selected anchor nodes on the active path
	const selectedNodes: VectorAnchorNode[] = []
	if (editablePath && selectedNodeIds.length > 0) {
		const selSet = new Set(selectedNodeIds)
		for (const sp of editablePath.subPaths) {
			for (const node of sp.nodes) {
				if (selSet.has(node.id)) selectedNodes.push(node)
			}
		}
	}
	const singleNode = selectedNodes.length === 1 ? selectedNodes[0]! : null
	const uniformAnchorKind: VectorAnchorKind | null =
		selectedNodes.length > 0 && selectedNodes.every((n) => n.kind === selectedNodes[0]!.kind)
			? selectedNodes[0]!.kind
			: null

	const curFill = spec?.fillColor ?? shapeFill
	const hasNoFill = (spec?.fillOpacity ?? 1) <= 0.001 || curFill === 'none'
	const curStroke = spec?.strokeColor ?? shapeStroke
	const curStrokeW = spec?.strokeWidth ?? shapeStrokeWidth
	const isSelectedLayerPathOnly = Boolean(
		spec && spec.kind === 'path' && hasNoFill && curStrokeW <= 0
	)
	const effectiveOutputMode: 'shape' | 'path' =
		spec && spec.kind === 'path' ? (isSelectedLayerPathOnly ? 'path' : 'shape') : penOutputMode

	const switchOutputMode = (mode: 'shape' | 'path') => {
		setPenOutputMode(mode)
		if (!selectedLayer || !spec || spec.kind !== 'path') return
		if (mode === 'path') {
			if (!isSelectedLayerPathOnly) {
				updateVectorShapeSpec(selectedLayer.id, { fillOpacity: 0, strokeWidth: 0 }, true)
			}
		} else if (isSelectedLayerPathOnly) {
			const anyClosed = Boolean(spec.path?.subPaths.some((sp) => sp.closed))
			updateVectorShapeSpec(
				selectedLayer.id,
				{
					fillColor: curFill === 'none' ? shapeFill : curFill,
					fillOpacity: anyClosed ? 1 : 0,
					strokeColor: curStroke || shapeStroke,
					strokeWidth: Math.max(2, shapeStrokeWidth)
				},
				true
			)
		}
	}

	const maskLayerBelowFromPath = async () => {
		if (!selectedLayer || !editablePath) return
		const pts = sampleVectorPathToArtboardPoints(editablePath, (lx, ly) =>
			layerPxToArt(selectedLayer, lx, ly)
		)
		if (pts.length < 3) {
			showToast('Path needs at least 3 points to create a mask', 'info')
			return
		}
		const selIdx = activeDoc.layers.findIndex((l) => l.id === selectedLayer.id)
		let targetBelow = null
		for (let i = selIdx - 1; i >= 0; i--) {
			const cand = activeDoc.layers[i]!
			if (cand.visible && !cand.locked && cand.kind !== 'svg') {
				targetBelow = cand
				break
			}
		}
		if (!targetBelow) {
			targetBelow =
				activeDoc.layers.find((l) => l.id !== selectedLayer.id && l.visible && !l.locked) ?? null
		}
		if (!targetBelow) {
			showToast('No unlocked layer below path to mask', 'info')
			return
		}
		const norm = normalizeLassoSelection(pts, { shape: 'poly-lasso', featherPx: 0 })
		const clamped = norm ? clampSelectionToCanvas(norm, activeDoc.width, activeDoc.height) : null
		if (!clamped) return
		await commitCanvasSelection(clamped, 'replace')
		addLayerMask(targetBelow.id, 'selection')
		showToast(`Masked "${targetBelow.name}" from path`, 'success')
	}

	const toggleNoFill = () => {
		if (selectedLayer?.shapeSpec) {
			const nextOpacity = hasNoFill ? 1 : 0
			updateVectorShapeSpec(
				selectedLayer.id,
				{
					fillOpacity: nextOpacity,
					fillColor: curFill === 'none' ? shapeFill : curFill
				},
				true
			)
		}
	}

	const applyPathTransform = (
		transform: (base: VectorPathSpec) => VectorPathSpec,
		label: string,
		options?: { reframe?: boolean; clearSelection?: boolean; commit?: boolean }
	) => {
		if (!targetLayer || !editablePath) return
		const next = transform(structuredClone(editablePath))
		if (options?.clearSelection) setSelectedNodeIds([])
		updateVectorPathSpec(targetLayer.id, next, {
			reframe: options?.reframe ?? true,
			commit: options?.commit ?? true,
			label,
			sceneNodeId: activeSceneNodeId
		})
	}

	const toggleClosedSubPath = () => {
		if (!editablePath || editablePath.subPaths.length === 0) return
		const anyOpen = editablePath.subPaths.some((sp) => !sp.closed)
		applyPathTransform(
			(base) => ({
				...base,
				subPaths: base.subPaths.map((sp) => ({
					...sp,
					closed: sp.nodes.length >= 2 ? anyOpen : false
				}))
			}),
			anyOpen ? 'Close Path' : 'Open Path'
		)
	}

	const patchPathStrokeStyle = (
		patch: Partial<Pick<VectorPathSpec, 'strokeLinecap' | 'strokeLinejoin' | 'strokeDasharray'>>
	) => {
		applyPathTransform((base) => ({ ...base, ...patch }), 'Path Style', { reframe: false })
	}

	const applyAnchorKind = (kind: VectorAnchorKind) => {
		if (selectedNodes.length === 0) return
		const selSet = new Set(selectedNodeIds)
		applyPathTransform(
			(base) => ({
				...base,
				subPaths: base.subPaths.map((sp) => {
					let cur = sp
					for (const node of sp.nodes) {
						if (selSet.has(node.id)) cur = setNodeAnchorKind(cur, node.id, kind)
					}
					return cur
				})
			}),
			`Anchor ${kind}`
		)
	}

	const applyRetract = (which: 'in' | 'out' | 'both') => {
		if (selectedNodes.length === 0) return
		const selSet = new Set(selectedNodeIds)
		applyPathTransform(
			(base) => ({
				...base,
				subPaths: base.subPaths.map((sp) => {
					let cur = sp
					for (const node of sp.nodes) {
						if (selSet.has(node.id)) cur = retractNodeHandles(cur, node.id, which)
					}
					return cur
				})
			}),
			which === 'both' ? 'Retract Handles' : `Retract ${which.toUpperCase()} Handle`
		)
	}

	const applyEqualize = (source: 'avg' | 'in' | 'out') => {
		if (selectedNodes.length === 0) return
		const selSet = new Set(selectedNodeIds)
		applyPathTransform(
			(base) => ({
				...base,
				subPaths: base.subPaths.map((sp) => {
					let cur = sp
					for (const node of sp.nodes) {
						if (selSet.has(node.id)) cur = equalizeNodeHandles(cur, node.id, source)
					}
					return cur
				})
			}),
			'Equalize Handles'
		)
	}

	const applyAutoSmooth = () => {
		applyPathTransform((base) => autoSmoothSelectedNodes(base, selectedNodeIds), 'Auto-Smooth Path')
	}

	const applyAlign = (mode: VectorNodeAlignMode) => {
		if (selectedNodes.length < 2) return
		applyPathTransform((base) => alignSelectedNodes(base, selectedNodeIds, mode), 'Align Anchors')
	}

	const applySubdivide = () => {
		applyPathTransform((base) => subdivideVectorPath(base, selectedNodeIds), 'Subdivide Path')
	}

	const applyBreak = () => {
		if (selectedNodes.length === 0) return
		applyPathTransform((base) => breakPathAtNodes(base, selectedNodeIds), 'Break Path', {
			clearSelection: true
		})
	}

	const applyJoin = () => {
		if (!targetLayer || !editablePath) return
		const res = joinSelectedEndpoints(structuredClone(editablePath), selectedNodeIds)
		if (!res.joined) {
			showToast('No open endpoints to join', 'info')
			return
		}
		setSelectedNodeIds([])
		updateVectorPathSpec(targetLayer.id, res.spec, {
			reframe: true,
			commit: true,
			label: 'Join Path',
			sceneNodeId: activeSceneNodeId
		})
	}

	const applyReverse = () => {
		applyPathTransform((base) => reverseVectorPath(base, selectedNodeIds), 'Reverse Path', {
			reframe: false
		})
	}

	const applySimplify = () => {
		applyPathTransform((base) => simplifyVectorPath(base, simplifyTol), 'Simplify Path', {
			clearSelection: true
		})
	}

	const applyAverage = (axis: 'x' | 'y' | 'both' = 'both') => {
		if (!targetLayer || !editablePath || selectedNodes.length < 2) return
		const res = averageSelectedNodes(structuredClone(editablePath), selectedNodeIds, axis)
		if (res.count < 2) return
		updateVectorPathSpec(targetLayer.id, res.spec, {
			reframe: true,
			commit: true,
			label: 'Average Anchors',
			sceneNodeId: activeSceneNodeId
		})
	}

	const totalPathNodes = editablePath
		? editablePath.subPaths.reduce((acc, sp) => acc + sp.nodes.length, 0)
		: 0
	const previewSimplifiedNodes = editablePath
		? simplifyVectorPath(editablePath, simplifyTol).subPaths.reduce(
				(acc, sp) => acc + sp.nodes.length,
				0
			)
		: 0
	const cornerBasePath = activeEditTarget
		? (activeEditTarget.cornerBasePath ?? activeEditTarget.path)
		: spec
			? (spec.cornerBasePath ?? convertShapeSpecToPath(spec))
			: null
	const activeCornerRadii = activeEditTarget?.cornerRadii ?? spec?.cornerRadii
	const activeCornerWidgets = cornerBasePath
		? computeCornerWidgets(cornerBasePath, activeCornerRadii, selectedNodeIds)
		: []
	const primaryCorner = activeCornerWidgets[0] ?? null

	const convertPathToSelection = () => {
		if (!targetLayer || !editablePath) return
		const pts = sampleVectorPathToArtboardPoints(editablePath, (lx, ly) =>
			activeEditTarget
				? targetLocalToArt(activeEditTarget, lx, ly)
				: layerPxToArt(targetLayer, lx, ly)
		)
		if (pts.length < 3) {
			showToast('Path needs at least 3 points for a selection', 'info')
			return
		}
		const norm = normalizeLassoSelection(pts, { shape: 'poly-lasso', featherPx: 0 })
		const clamped = norm ? clampSelectionToCanvas(norm, activeDoc.width, activeDoc.height) : null
		if (clamped) {
			void commitCanvasSelection(clamped, 'replace')
			showToast('Converted path to selection', 'success')
		}
	}

	const selectAllPathNodes = () => {
		if (!editablePath) return
		const allIds = editablePath.subPaths.flatMap((sp) => sp.nodes.map((n) => n.id))
		setSelectedNodeIds(allIds)
	}

	const deleteSelectedAnchors = () => {
		if (!targetLayer || !editablePath || selectedNodes.length === 0) return
		const selSet = new Set(selectedNodeIds)
		const nextSubPaths = editablePath.subPaths
			.map((sp) => {
				const nodes = sp.nodes.filter((n) => !selSet.has(n.id))
				return {
					...sp,
					nodes,
					closed: nodes.length < 3 ? false : sp.closed
				}
			})
			.filter((sp) => sp.nodes.length >= 2)
		if (nextSubPaths.length === 0) return
		setSelectedNodeIds([])
		updateVectorPathSpec(
			targetLayer.id,
			{ ...editablePath, subPaths: nextSubPaths },
			{ reframe: true, commit: true, label: 'Delete Anchor', sceneNodeId: activeSceneNodeId }
		)
	}

	const updateSingleNodeArtPos = (axis: 'x' | 'y', artVal: number) => {
		if (!targetLayer || !editablePath || !singleNode || !Number.isFinite(artVal)) return
		const curArt = activeEditTarget
			? targetLocalToArt(activeEditTarget, singleNode.x, singleNode.y)
			: layerPxToArt(targetLayer, singleNode.x, singleNode.y)
		const target = activeEditTarget
			? artToTargetLocal(
					activeEditTarget,
					axis === 'x' ? artVal : curArt.ax,
					axis === 'y' ? artVal : curArt.ay
				)
			: artToLayerPx(
					targetLayer,
					axis === 'x' ? artVal : curArt.ax,
					axis === 'y' ? artVal : curArt.ay
				)
		applyPathTransform(
			(base) => ({
				...base,
				subPaths: base.subPaths.map((sp) => ({
					...sp,
					nodes: sp.nodes.map((n) =>
						n.id === singleNode.id ? { ...n, x: target.lx, y: target.ly } : n
					)
				}))
			}),
			'Move Anchor'
		)
	}

	const updateSingleNodeHandlePolar = (
		which: 'in' | 'out',
		patch: { len?: number; deg?: number }
	) => {
		if (!targetLayer || !editablePath || !singleNode) return
		const hx = which === 'in' ? singleNode.inX : singleNode.outX
		const hy = which === 'in' ? singleNode.inY : singleNode.outY
		const curLen = Math.hypot(hx, hy)
		const curRad = curLen > 1e-4 ? Math.atan2(hy, hx) : which === 'in' ? Math.PI : 0
		const nextLen = Math.max(0, patch.len ?? curLen)
		const nextRad = patch.deg !== undefined ? (patch.deg * Math.PI) / 180 : curRad
		const relX = Math.cos(nextRad) * nextLen
		const relY = Math.sin(nextRad) * nextLen

		applyPathTransform(
			(base) => ({
				...base,
				subPaths: base.subPaths.map((sp) => ({
					...sp,
					nodes: sp.nodes.map((n) =>
						n.id === singleNode.id ? applyAnchorHandleDrag(n, which, relX, relY, false) : n
					)
				}))
			}),
			'Adjust Bezier Handle'
		)
	}

	const singleArtPos =
		targetLayer && singleNode
			? activeEditTarget
				? targetLocalToArt(activeEditTarget, singleNode.x, singleNode.y)
				: layerPxToArt(targetLayer, singleNode.x, singleNode.y)
			: null
	const singleInLen = singleNode ? Math.round(Math.hypot(singleNode.inX, singleNode.inY)) : 0
	const singleInDeg =
		singleNode && singleInLen > 0
			? Math.round((Math.atan2(singleNode.inY, singleNode.inX) * 180) / Math.PI)
			: 0
	const singleOutLen = singleNode ? Math.round(Math.hypot(singleNode.outX, singleNode.outY)) : 0
	const singleOutDeg =
		singleNode && singleOutLen > 0
			? Math.round((Math.atan2(singleNode.outY, singleNode.outX) * 180) / Math.PI)
			: 0

	const isModifyPenMode = activeTool === 'pen' && MODIFY_PEN_MODES.includes(penMode)
	const modifyBadgeCount =
		(isModifyPenMode ? 1 : 0) +
		(selectedNodes.length > 0 ? 1 : 0) +
		(pathSpec?.strokeDasharray ? 1 : 0)

	const isEditingVectorMask = Boolean(
		activeTool === 'direct-select' && layerEditTarget === 'vector-mask' && selectedLayer?.vectorMask
	)

	return (
		<div className="flex items-center gap-2">
			{/* Vector Mask Direct-Edit Bar (when editing a Per-Layer Vector Mask on any photo/RAW/3D layer) */}
			{isEditingVectorMask && selectedLayer && (
				<div className="flex items-center gap-1.5">
					<span className="bg-accent-soft text-accent rounded px-1.5 py-0.5 text-[10px] font-semibold">
						{tr('Vector Mask')}
					</span>
					<button
						type="button"
						aria-pressed={Boolean(selectedLayer.vectorMaskInverted)}
						onClick={() => toggleLayerVectorMaskInverted(selectedLayer.id)}
						className={`h-[22px] rounded border px-1.5 text-[10.5px] ${
							selectedLayer.vectorMaskInverted
								? 'bg-accent-soft text-accent border-transparent font-medium'
								: 'border-border-subtle hover:bg-hover'
						}`}
					>
						{tr('Invert')}
					</button>
					<div className="w-[156px] shrink-0">
						<StudioSlider
							label="Feather"
							value={selectedLayer.vectorMaskFeather ?? 0}
							defaultValue={0}
							min={0}
							max={32}
							step={0.5}
							decimals={1}
							unit="px"
							className="flex items-center gap-1.5 text-[11px]"
							labelClassName="text-ink-muted shrink-0 whitespace-nowrap"
							readoutClassName="font-mono-num w-9 shrink-0 text-right"
							onChange={(v) => setLayerVectorMaskFeather(selectedLayer.id, v, false)}
							onCommit={(v) => setLayerVectorMaskFeather(selectedLayer.id, v, true)}
						/>
					</div>
					<button
						type="button"
						onClick={() => toggleLayerVectorMaskDisabled(selectedLayer.id)}
						className="border-border-subtle hover:bg-hover h-[22px] rounded border px-1.5 text-[10.5px]"
					>
						{selectedLayer.vectorMaskDisabled ? tr('Enable') : tr('Disable')}
					</button>
					<button
						type="button"
						onClick={() => removeLayerVectorMask(selectedLayer.id)}
						className="border-border-subtle hover:bg-hover text-danger h-[22px] rounded border px-1.5 text-[10.5px]"
					>
						{tr('Remove')}
					</button>
					<button
						type="button"
						onClick={() => setLayerEditTarget('content', selectedLayer.id)}
						className="bg-accent-soft text-accent h-[22px] rounded px-2 text-[10.5px] font-medium"
					>
						{tr('Done')}
					</button>
				</div>
			)}

			{/* Primary Draw Modes: Pen / Curvature / Pencil / Smooth / Scissors / Knife */}
			{!isEditingVectorMask && activeTool === 'pen' && (
				<>
					<div className="ds-segmented" role="group" aria-label={tr('Pen draw mode')}>
						{PEN_MODES.filter((m) => PRIMARY_PEN_MODES.includes(m.id)).map((m) => (
							<button
								key={m.id}
								type="button"
								aria-pressed={penMode === m.id}
								title={m.label}
								onClick={() => setPenMode(m.id)}
								className="ds-segmented-btn gap-1 px-1.5 text-[10.5px]"
							>
								<ToolSubIcon icon={m.icon} className="h-3.5 w-3.5" />
								<span className="hidden xl:inline">{m.short}</span>
							</button>
						))}
					</div>
					{penMode === 'pencil' && (
						<div className="w-[156px] shrink-0">
							<StudioSlider
								label="Fidelity"
								value={pencilFidelity}
								defaultValue={2.5}
								min={0.5}
								max={8}
								step={0.5}
								decimals={1}
								unit="px"
								className="flex items-center gap-1.5 text-[11px]"
								labelClassName="text-ink-muted shrink-0 whitespace-nowrap"
								readoutClassName="font-mono-num w-9 shrink-0 text-right"
								onChange={setPencilFidelity}
							/>
						</div>
					)}
					{penMode === 'join' && (
						<div className="w-[156px] shrink-0">
							<StudioSlider
								label="Reach"
								value={scrubJoinRadius}
								defaultValue={18}
								min={6}
								max={48}
								step={2}
								decimals={0}
								unit="px"
								className="flex items-center gap-1.5 text-[11px]"
								labelClassName="text-ink-muted shrink-0 whitespace-nowrap"
								readoutClassName="font-mono-num w-9 shrink-0 text-right"
								onChange={setScrubJoinRadius}
							/>
						</div>
					)}
				</>
			)}

			{/* Output Mode: Shape (Fill + Stroke) vs Path Only (Tracé — cancels drawing options) */}
			{!isEditingVectorMask && (
				<div className="ds-segmented" role="group" aria-label={tr('Pen output mode')}>
					<button
						type="button"
						aria-pressed={effectiveOutputMode === 'shape'}
						title={tr('Shape — draw with Fill & Stroke')}
						onClick={() => switchOutputMode('shape')}
						className="ds-segmented-btn px-1.5 text-[10.5px]"
					>
						{tr('Shape')}
					</button>
					<button
						type="button"
						aria-pressed={effectiveOutputMode === 'path'}
						title={tr(
							'Path Only (Tracé) — cancel Fill & Stroke for pure path editing, selections & masks'
						)}
						onClick={() => switchOutputMode('path')}
						className="ds-segmented-btn px-1.5 text-[10.5px]"
					>
						{tr('Path')}
					</button>
				</div>
			)}

			{/* Variable-Width Stroke Tool Toggle (Shift+W) */}
			{!isEditingVectorMask && (selectedLayer?.shapeSpec || selectedLayer?.vectorScene) && (
				<button
					type="button"
					aria-pressed={widthToolActive}
					title={tr(
						'Variable-Width Stroke Tool (Shift+W) — drag across stroke to sculpt width (Alt = one side)'
					)}
					onClick={toggleWidthTool}
					className={`h-[22px] rounded border px-1.5 text-[10.5px] font-medium ${
						widthToolActive
							? 'bg-accent-soft text-accent border-transparent'
							: 'border-border-subtle hover:bg-hover text-ink-muted'
					}`}
				>
					{tr('Width')}
				</button>
			)}

			{/* Contextual 3-Way Anchor Kind Control (shows whenever 1+ anchor points are selected) */}
			{selectedNodes.length > 0 && (
				<div className="flex items-center gap-1.5">
					<span className="bg-accent-soft text-accent font-mono-num rounded px-1.5 py-0.5 text-[10px] font-semibold">
						{selectedNodes.length} {selectedNodes.length === 1 ? 'pt' : 'pts'}
					</span>
					<div className="ds-segmented" role="group" aria-label={tr('Anchor point type')}>
						{ANCHOR_KINDS.map((ak) => (
							<button
								key={ak.id}
								type="button"
								aria-pressed={uniformAnchorKind === ak.id}
								title={ak.title}
								onClick={() => applyAnchorKind(ak.id)}
								className="ds-segmented-btn px-1.5 text-[10px]"
							>
								{ak.short}
							</button>
						))}
					</div>
				</div>
			)}

			{/* Fill & Stroke controls (hidden in Path-only Tracé mode to keep the bar clean) */}
			{effectiveOutputMode === 'shape' && (
				<>
					{/* Fill Color + No-Fill Toggle */}
					<div className="flex items-center gap-1">
						<span className="text-ink-muted text-[11px]">{t('shapeFill')}</span>
						<button
							type="button"
							aria-pressed={hasNoFill}
							title={hasNoFill ? tr('Enable solid fill') : tr('No fill (transparent interior)')}
							onClick={toggleNoFill}
							className={`rounded border px-1.5 text-[10px] ${
								hasNoFill
									? 'bg-accent-soft text-accent border-transparent font-medium'
									: 'border-border-subtle hover:bg-hover text-ink-muted'
							}`}
						>
							{tr('None')}
						</button>
						{!hasNoFill && (
							<input
								id="options-path-fill"
								name="pathFillColor"
								type="color"
								aria-label={t('shapeFill')}
								value={safeHexColor(curFill, '#c4681e')}
								onChange={(e) => {
									const val = e.target.value
									setShapeOptions({ fill: val })
									if (selectedLayer?.shapeSpec) {
										scheduleColorUpdate(() =>
											updateVectorShapeSpec(
												selectedLayer.id,
												{ fillColor: val, fillOpacity: 1 },
												false
											)
										)
									}
								}}
								onBlur={() => {
									if (selectedLayer?.shapeSpec) commitHistory('Path Fill', 'layer')
								}}
								className="h-5 w-6 cursor-pointer border-0 bg-transparent"
							/>
						)}
					</div>

					{/* Stroke Color & Width */}
					<label htmlFor="options-path-stroke" className="flex items-center gap-1">
						<span className="text-ink-muted text-[11px]">{t('shapeStroke')}</span>
						<input
							id="options-path-stroke"
							name="pathStrokeColor"
							type="color"
							aria-label={t('shapeStroke')}
							value={safeHexColor(curStroke, '#201815')}
							onChange={(e) => {
								const val = e.target.value
								setShapeOptions({ stroke: val })
								if (selectedLayer?.shapeSpec) {
									scheduleColorUpdate(() =>
										updateVectorShapeSpec(selectedLayer.id, { strokeColor: val }, false)
									)
								}
							}}
							onBlur={() => {
								if (selectedLayer?.shapeSpec) commitHistory('Path Stroke', 'layer')
							}}
							className="h-5 w-6 cursor-pointer border-0 bg-transparent"
						/>
						<input
							id="options-path-stroke-width"
							name="pathStrokeWidth"
							type="number"
							aria-label={tr('Stroke width')}
							min={0}
							max={32}
							value={curStrokeW}
							onChange={(e) => {
								const width = Math.max(0, Number(e.target.value) || 0)
								setShapeOptions({ strokeWidth: width })
								if (selectedLayer?.shapeSpec) {
									updateVectorShapeSpec(selectedLayer.id, { strokeWidth: width }, false)
								}
							}}
							onBlur={() => {
								if (selectedLayer?.shapeSpec) commitHistory('Path Stroke Width', 'layer')
							}}
							className="bg-well border-border-subtle font-mono-num h-[22px] w-11 rounded border px-1 text-[11px]"
						/>
					</label>
				</>
			)}

			{/* Progressive Disclosure: Anchor, Handle, Coordinates, Align & Path Operations */}
			<OptionsMorePopover
				label={t('optMore')}
				title={tr('Point & handle editing, coordinates, alignment, path operations & stroke style')}
				activeCount={modifyBadgeCount}
				widthClassName="w-[276px]"
			>
				{activeTool === 'pen' && (
					<div className="space-y-1.5">
						<div className="flex items-center justify-between">
							<span className="text-ink-faint text-[9.5px] font-semibold tracking-wide uppercase">
								{tr('Anchor Mode')}
							</span>
							{editablePath && (
								<button
									type="button"
									onClick={() => setActiveTool('direct-select')}
									title={tr('Switch to Direct Select (A) for box-selecting nodes & bending curves')}
									className="text-accent text-[10px] font-medium hover:underline"
								>
									{tr('Direct Select (A)')}
								</button>
							)}
						</div>
						<div className="ds-segmented w-full" role="group" aria-label={tr('Anchor edit modes')}>
							{PEN_MODES.filter((m) => MODIFY_PEN_MODES.includes(m.id)).map((m) => (
								<button
									key={m.id}
									type="button"
									aria-pressed={penMode === m.id}
									title={m.label}
									onClick={() => setPenMode(m.id)}
									className="ds-segmented-btn flex-1 gap-1 px-1.5 text-[10.5px]"
								>
									<ToolSubIcon icon={m.icon} className="h-3 w-3" />
									<span>{m.short}</span>
								</button>
							))}
						</div>
					</div>
				)}

				{/* Vector Group Fallback Actions (prevents empty More popover on VGRP layers) */}
				{!editablePath && activeTool !== 'pen' && (
					<div className="space-y-1.5 text-[10.5px]">
						<span className="text-ink-faint block text-[9.5px] font-semibold tracking-wide uppercase">
							{selectedLayer?.vectorScene ? tr('Vector Group') : tr('Vector Paths')}
						</span>
						{selectedLayer?.vectorScene && (
							<div className="grid grid-cols-2 gap-1">
								<button
									type="button"
									onClick={() => ungroupSelectedTarget()}
									title={tr('Ungroup into standalone editable paths (Ctrl+Shift+G)')}
									className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
								>
									{tr('Ungroup')}
								</button>
								<button
									type="button"
									onClick={() => setRecolorDialogOpen(true)}
									title={tr('Open Recolor Artwork color wheel')}
									className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
								>
									{tr('Recolor…')}
								</button>
							</div>
						)}
						<button
							type="button"
							onClick={() => cleanupDocumentVectorPaths()}
							title={tr('Remove stray single-node / empty paths')}
							className="border-border-subtle bg-panel hover:bg-hover h-6 w-full rounded border px-1.5 text-[10px]"
						>
							{tr('Clean Up Paths')}
						</button>
					</div>
				)}

				{/* Handle Controls (when 1+ nodes selected) */}
				{editablePath && selectedNodes.length > 0 && (
					<div className="border-border-subtle space-y-1.5 border-t pt-2 text-[10.5px]">
						<div className="flex items-center justify-between">
							<span className="text-ink-faint text-[9.5px] font-semibold tracking-wide uppercase">
								{tr('Handles (')}
								{selectedNodes.length})
							</span>
							<div className="flex items-center gap-1">
								<button
									type="button"
									onClick={selectAllPathNodes}
									title={tr('Select all anchors in path (Ctrl+A)')}
									className="border-border-subtle bg-panel hover:bg-hover h-5 rounded border px-1.5 text-[10px]"
								>
									{tr('All')}
								</button>
								<button
									type="button"
									onClick={deleteSelectedAnchors}
									title={tr('Delete selected anchor(s) (Del)')}
									aria-label={tr('Delete selected anchor')}
									className="border-border-subtle bg-panel hover:bg-hover text-danger flex h-5 items-center rounded border px-1"
								>
									<Trash2 className="h-3 w-3" aria-hidden="true" />
								</button>
							</div>
						</div>

						<div className="grid grid-cols-3 gap-1">
							<button
								type="button"
								onClick={() => applyRetract('in')}
								title={tr('Zero incoming tangent handle')}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
							>
								{tr('Retract In')}
							</button>
							<button
								type="button"
								onClick={() => applyRetract('out')}
								title={tr('Zero outgoing tangent handle')}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
							>
								{tr('Retract Out')}
							</button>
							<button
								type="button"
								onClick={() => applyRetract('both')}
								title={tr('Retract both handles to sharp cusp')}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
							>
								{tr('Sharp (0)')}
							</button>
							<button
								type="button"
								onClick={() => applyEqualize('in')}
								title={tr('Mirror incoming handle onto outgoing handle')}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
							>
								{tr('In → Out')}
							</button>
							<button
								type="button"
								onClick={() => applyEqualize('out')}
								title={tr('Mirror outgoing handle onto incoming handle')}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
							>
								{tr('Out → In')}
							</button>
							<button
								type="button"
								onClick={() => applyEqualize('avg')}
								title={tr('Equalize both handles to symmetric length')}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
							>
								{tr('Equalize')}
							</button>
						</div>

						<button
							type="button"
							onClick={applyAutoSmooth}
							title={tr('Recompute Catmull-Rom smooth tangents')}
							className="border-border-subtle bg-panel hover:bg-hover h-6 w-full rounded border px-2 text-[10.5px]"
						>
							{tr('Auto-Smooth Handles')}
						</button>
					</div>
				)}

				{/* Single-Anchor Exact Numeric Coordinates & Polar Handle Controls */}
				{singleNode && singleArtPos && (
					<div className="border-border-subtle space-y-1.5 border-t pt-2 text-[10.5px]">
						<span className="text-ink-faint block text-[9.5px] font-semibold tracking-wide uppercase">
							{tr('Anchor & Tangents')}
						</span>
						<div className="grid grid-cols-2 gap-1.5">
							<label htmlFor="vector-node-x" className="flex items-center gap-1">
								<span className="text-ink-muted w-4 text-[10px]">X</span>
								<input
									id="vector-node-x"
									name="vectorNodeX"
									type="number"
									value={Math.round(singleArtPos.ax)}
									onChange={(e) => updateSingleNodeArtPos('x', Number(e.target.value))}
									className="bg-well border-border-subtle font-mono-num h-6 w-full rounded border px-1.5 text-[10.5px]"
								/>
							</label>
							<label htmlFor="vector-node-y" className="flex items-center gap-1">
								<span className="text-ink-muted w-4 text-[10px]">Y</span>
								<input
									id="vector-node-y"
									name="vectorNodeY"
									type="number"
									value={Math.round(singleArtPos.ay)}
									onChange={(e) => updateSingleNodeArtPos('y', Number(e.target.value))}
									className="bg-well border-border-subtle font-mono-num h-6 w-full rounded border px-1.5 text-[10.5px]"
								/>
							</label>
						</div>
						<div className="grid grid-cols-2 gap-1.5">
							<div className="flex items-center gap-1">
								<span className="text-ink-muted w-6 text-[10px]">In</span>
								<input
									id="vector-handle-in-len"
									name="vectorHandleInLen"
									type="number"
									min={0}
									aria-label={tr('In handle length')}
									title={tr('In handle length (px)')}
									value={singleInLen}
									onChange={(e) =>
										updateSingleNodeHandlePolar('in', { len: Number(e.target.value) || 0 })
									}
									className="bg-well border-border-subtle font-mono-num h-6 w-full rounded border px-1 text-[10px]"
								/>
								<input
									id="vector-handle-in-deg"
									name="vectorHandleInDeg"
									type="number"
									aria-label={tr('In handle angle')}
									title={tr('In handle angle (deg)')}
									value={singleInDeg}
									onChange={(e) =>
										updateSingleNodeHandlePolar('in', { deg: Number(e.target.value) || 0 })
									}
									className="bg-well border-border-subtle font-mono-num h-6 w-12 shrink-0 rounded border px-1 text-[10px]"
								/>
							</div>
							<div className="flex items-center gap-1">
								<span className="text-ink-muted w-6 text-[10px]">{tr('Out')}</span>
								<input
									id="vector-handle-out-len"
									name="vectorHandleOutLen"
									type="number"
									min={0}
									aria-label={tr('Out handle length')}
									title={tr('Out handle length (px)')}
									value={singleOutLen}
									onChange={(e) =>
										updateSingleNodeHandlePolar('out', { len: Number(e.target.value) || 0 })
									}
									className="bg-well border-border-subtle font-mono-num h-6 w-full rounded border px-1 text-[10px]"
								/>
								<input
									id="vector-handle-out-deg"
									name="vectorHandleOutDeg"
									type="number"
									aria-label={tr('Out handle angle')}
									title={tr('Out handle angle (deg)')}
									value={singleOutDeg}
									onChange={(e) =>
										updateSingleNodeHandlePolar('out', { deg: Number(e.target.value) || 0 })
									}
									className="bg-well border-border-subtle font-mono-num h-6 w-12 shrink-0 rounded border px-1 text-[10px]"
								/>
							</div>
						</div>
					</div>
				)}

				{/* Align Selected Nodes (2+ nodes) */}
				{selectedNodes.length >= 2 && (
					<div className="border-border-subtle space-y-1.5 border-t pt-2">
						<span className="text-ink-faint block text-[9.5px] font-semibold tracking-wide uppercase">
							{tr('Align Nodes')}
						</span>
						<div className="grid grid-cols-6 gap-1">
							{(
								[
									['left', 'Align Left', AlignStartVertical],
									['center-x', 'Align Center X', AlignCenterVertical],
									['right', 'Align Right', AlignEndVertical],
									['top', 'Align Top', AlignStartHorizontal],
									['middle-y', 'Align Middle Y', AlignCenterHorizontal],
									['bottom', 'Align Bottom', AlignEndHorizontal]
								] as const
							).map(([mode, lbl, Icon]) => (
								<button
									key={mode}
									type="button"
									title={lbl}
									aria-label={lbl}
									onClick={() => applyAlign(mode)}
									className="border-border-subtle bg-panel hover:bg-hover flex h-6 items-center justify-center rounded border"
								>
									<Icon className="h-3.5 w-3.5" aria-hidden="true" />
								</button>
							))}
						</div>
					</div>
				)}

				{/* Path Operations */}
				{editablePath && (
					<div className="border-border-subtle space-y-1.5 border-t pt-2 text-[10.5px]">
						<span className="text-ink-faint block text-[9.5px] font-semibold tracking-wide uppercase">
							{tr('Path')}
						</span>
						<div className="grid grid-cols-3 gap-1">
							<button
								type="button"
								aria-pressed={editablePath.subPaths.every((sp) => sp.closed)}
								onClick={toggleClosedSubPath}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
							>
								{editablePath.subPaths.every((sp) => sp.closed) ? tr('Open') : tr('Close')}
							</button>
							<button
								type="button"
								onClick={applySubdivide}
								title={tr('Insert exact midpoint anchor(s) on selected or all segments')}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
							>
								{tr('Subdivide')}
							</button>
							<button
								type="button"
								disabled={selectedNodes.length === 0}
								onClick={applyBreak}
								title={tr('Split/open path at selected anchor')}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px] disabled:opacity-40"
							>
								{tr('Break')}
							</button>
							<button
								type="button"
								onClick={applyJoin}
								title={tr('Join selected open endpoints or close open path')}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
							>
								{tr('Join')}
							</button>
							<button
								type="button"
								onClick={applyReverse}
								title={tr('Reverse path direction')}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
							>
								{tr('Reverse')}
							</button>
							<button
								type="button"
								onClick={applySimplify}
								title={`Reduce redundant anchor points (${totalPathNodes} → ${previewSimplifiedNodes} pts)`}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
							>
								{tr('Simplify')}
							</button>
							<button
								type="button"
								disabled={selectedNodes.length < 2}
								onClick={() => applyAverage('both')}
								title={tr('Average selected anchor coordinates (Alt+Ctrl+J)')}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px] disabled:opacity-40"
							>
								{tr('Average')}
							</button>
							<button
								type="button"
								onClick={() => cleanupDocumentVectorPaths()}
								title={tr('Remove stray single-node / empty paths')}
								className="border-border-subtle bg-panel hover:bg-hover col-span-2 h-6 rounded border px-1.5 text-[10px]"
							>
								{tr('Clean Up Paths')}
							</button>
							{(selectedLayer?.shapeSpec || selectedLayer?.vectorScene) && (
								<>
									<button
										type="button"
										onClick={() => setOffsetPathDialogOpen(true)}
										title={tr('Create outward (+) or inward (-) parallel offset path')}
										className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
									>
										{tr('Offset…')}
									</button>
									<button
										type="button"
										onClick={() => outlineLayerStroke(selectedLayer.id)}
										title={tr('Convert active stroke into editable filled vector path')}
										className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
									>
										{tr('Outline')}
									</button>
									<button
										type="button"
										onClick={() => expandLayerAppearance(selectedLayer.id)}
										title={tr(
											'Bake Appearance fills, strokes & effects into editable vector paths'
										)}
										className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10px]"
									>
										{tr('Expand')}
									</button>
								</>
							)}
						</div>

						{/* Live Simplify Tolerance + Node Count Preview */}
						<div className="border-border-subtle space-y-1 border-t pt-1.5">
							<div className="flex items-center justify-between text-[10px]">
								<span className="text-ink-muted">{tr('Simplify Tolerance')}</span>
								<span className="font-mono-num text-accent">
									{totalPathNodes} → {previewSimplifiedNodes} pts
								</span>
							</div>
							<StudioSlider
								label="Tol"
								value={simplifyTol}
								defaultValue={3.5}
								min={0.5}
								max={12}
								step={0.5}
								decimals={1}
								unit="px"
								onChange={setSimplifyTol}
							/>
						</div>

						{/* Live Corners Numeric Control */}
						{selectedLayer && primaryCorner && (
							<div className="border-border-subtle space-y-1.5 border-t pt-1.5">
								<div className="flex items-center justify-between text-[10px]">
									<span className="text-ink-faint font-semibold uppercase">
										{tr('Live Corners')}
									</span>
									<div className="ds-segmented">
										{(
											[
												['round', 'Round'],
												['inverted-round', 'Inv'],
												['chamfer', 'Chamf']
											] as const
										).map(([style, lbl]) => (
											<button
												key={style}
												type="button"
												aria-pressed={primaryCorner.style === style}
												onClick={() => {
													if (!targetLayer) return
													const ids = activeCornerWidgets.map((w) => w.nodeId)
													const r = Math.max(primaryCorner.radius, 12)
													updateLayerLiveCorners(
														targetLayer.id,
														updateCornerRadiusList(
															activeCornerRadii,
															ids,
															r,
															style as VectorCornerStyle
														),
														true,
														activeSceneNodeId
													)
												}}
												className="ds-segmented-btn px-1.5 text-[9.5px]"
											>
												{lbl}
											</button>
										))}
									</div>
								</div>
								<StudioSlider
									label="Radius"
									value={primaryCorner.radius}
									defaultValue={0}
									min={0}
									max={Math.max(4, Math.round(primaryCorner.maxRadius))}
									step={1}
									decimals={0}
									unit="px"
									labelClassName="text-ink-muted w-12 shrink-0"
									readoutClassName="font-mono-num w-9 shrink-0 text-right"
									onChange={(v) => {
										if (!targetLayer) return
										const ids = activeCornerWidgets.map((w) => w.nodeId)
										updateLayerLiveCorners(
											targetLayer.id,
											updateCornerRadiusList(activeCornerRadii, ids, v, primaryCorner.style),
											false,
											activeSceneNodeId
										)
									}}
									onCommit={(v) => {
										if (!targetLayer) return
										const ids = activeCornerWidgets.map((w) => w.nodeId)
										updateLayerLiveCorners(
											targetLayer.id,
											updateCornerRadiusList(activeCornerRadii, ids, v, primaryCorner.style),
											true,
											activeSceneNodeId
										)
									}}
								/>
							</div>
						)}

						{/* Split Into Grid */}
						{selectedLayer && (
							<div className="border-border-subtle space-y-1 border-t pt-1.5">
								<span className="text-ink-faint block text-[9.5px] font-semibold uppercase">
									{tr('Split Into Grid')}
								</span>
								<div className="flex items-center gap-1">
									<input
										type="number"
										min={1}
										max={12}
										aria-label={tr('Grid rows')}
										value={gridRows}
										onChange={(e) => setGridRows(Math.max(1, Number(e.target.value) || 1))}
										className="bg-well border-border-subtle font-mono-num h-6 w-10 rounded border px-1 text-[10px]"
									/>
									<span className="text-ink-faint text-[10px]">×</span>
									<input
										type="number"
										min={1}
										max={12}
										aria-label={tr('Grid columns')}
										value={gridCols}
										onChange={(e) => setGridCols(Math.max(1, Number(e.target.value) || 1))}
										className="bg-well border-border-subtle font-mono-num h-6 w-10 rounded border px-1 text-[10px]"
									/>
									<input
										type="number"
										min={0}
										max={64}
										aria-label={tr('Grid gutter px')}
										title={tr('Gutter (px)')}
										value={gridGutter}
										onChange={(e) => setGridGutter(Math.max(0, Number(e.target.value) || 0))}
										className="bg-well border-border-subtle font-mono-num h-6 w-11 rounded border px-1 text-[10px]"
									/>
									<button
										type="button"
										onClick={() =>
											splitVectorLayerIntoGrid(selectedLayer.id, gridRows, gridCols, gridGutter)
										}
										className="border-border-subtle bg-panel hover:bg-hover h-6 flex-1 rounded border px-1.5 text-[10px] font-medium"
									>
										{tr('Split')}
									</button>
								</div>
							</div>
						)}

						<div className="grid grid-cols-2 gap-1">
							<button
								type="button"
								onClick={convertPathToSelection}
								title={tr('Convert vector path into an active marching-ants selection')}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-2 text-[10.5px] font-medium"
							>
								{tr('Make Selection')}
							</button>
							<button
								type="button"
								onClick={() => void maskLayerBelowFromPath()}
								title={tr('Create non-destructive layer mask on the layer below from this path')}
								className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-2 text-[10.5px] font-medium"
							>
								{tr('Mask Below')}
							</button>
						</div>
						{selectedNodes.length === 0 && (
							<button
								type="button"
								onClick={selectAllPathNodes}
								title={tr('Select all anchor points (Ctrl+A)')}
								className="border-border-subtle bg-panel hover:bg-hover h-6 w-full rounded border px-2 text-[10px]"
							>
								{tr('Select All Anchors')}
							</button>
						)}

						{selectedLayer?.shapeSpec && selectedLayer.shapeSpec.kind !== 'path' && (
							<button
								type="button"
								onClick={() => convertLayerShapeToPath(selectedLayer.id)}
								className="border-border-subtle bg-panel hover:bg-hover h-6 w-full rounded border px-2 text-[10.5px]"
							>
								{tr('Convert Shape to Path')}
							</button>
						)}
					</div>
				)}

				{/* Stroke Cap / Join / Dash */}
				{editablePath && (
					<div className="border-border-subtle space-y-1.5 border-t pt-2 text-[11px]">
						<div className="flex items-center justify-between gap-2">
							<span className="text-ink-muted">{tr('Cap')}</span>
							<div className="ds-segmented">
								{(['butt', 'round', 'square'] as const).map((cap) => (
									<button
										key={cap}
										type="button"
										aria-pressed={(editablePath.strokeLinecap ?? 'round') === cap}
										onClick={() => patchPathStrokeStyle({ strokeLinecap: cap })}
										className="ds-segmented-btn px-2 text-[10px] capitalize"
									>
										{cap}
									</button>
								))}
							</div>
						</div>

						<div className="flex items-center justify-between gap-2">
							<span className="text-ink-muted">{tr('Join')}</span>
							<div className="ds-segmented">
								{(['miter', 'round', 'bevel'] as const).map((join) => (
									<button
										key={join}
										type="button"
										aria-pressed={(editablePath.strokeLinejoin ?? 'round') === join}
										onClick={() => patchPathStrokeStyle({ strokeLinejoin: join })}
										className="ds-segmented-btn px-2 text-[10px] capitalize"
									>
										{join}
									</button>
								))}
							</div>
						</div>

						<div className="flex items-center justify-between gap-2">
							<span className="text-ink-muted">{tr('Dash')}</span>
							<div className="ds-segmented">
								{(
									[
										['Solid', ''],
										['Dashed', '8 6'],
										['Dotted', '2 5']
									] as const
								).map(([lbl, dash]) => (
									<button
										key={lbl}
										type="button"
										aria-pressed={(editablePath.strokeDasharray ?? '') === dash}
										onClick={() => patchPathStrokeStyle({ strokeDasharray: dash || undefined })}
										className="ds-segmented-btn px-2 text-[10px]"
									>
										{lbl}
									</button>
								))}
							</div>
						</div>
					</div>
				)}
			</OptionsMorePopover>

			{/* Pathfinder Boolean Operations when 2+ vector layers are selected */}
			{!isEditingVectorMask && vectorSelectedCount >= 2 && (
				<div className="ds-segmented" role="group" aria-label={tr('Pathfinder boolean operations')}>
					{VECTOR_BOOLEAN_OPS.map((op) => (
						<button
							key={op.id}
							type="button"
							title={`Pathfinder: ${op.label}`}
							onClick={(e) => applyVectorBoolean(op.id, undefined, { compound: e.altKey })}
							className="ds-segmented-btn gap-1 px-1.5 text-[10.5px]"
						>
							<ToolSubIcon icon={op.icon} className="h-3.5 w-3.5" />
							<span className="hidden 2xl:inline">{op.short}</span>
						</button>
					))}
				</div>
			)}
		</div>
	)
}
