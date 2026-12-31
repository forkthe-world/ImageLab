// First-Class Vector Tools Options Bar (M1)
// -----------------------------------------
// Description: Dedicated terse ToolOptionsBar strips for the 6 first-class vector tools:
// Shape Builder (Shift+M), Width Tool (Shift+W), Blend Tool (W / Shift+B), Gradient Mesh
// (Shift+U), Live Paint Bucket (K / Shift+K), and Intertwine.

import {
	Copy,
	Download,
	Eye,
	EyeOff,
	LayoutGrid,
	Palette,
	Plus,
	RotateCcw,
	Sparkles,
	Table2,
	Trash2,
	Unlink,
	X
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { ARTBOARD_PRESETS, getEffectiveArtboards } from '../../../lib/artboards'
import { normalizeSelectedIds } from '../../../lib/layerSelection'
import type {
	PerspectiveGridMode,
	PerspectivePlaneId,
	SymbolSprayerMode,
	VectorGraphKind
} from '../../../lib/types'
import {
	buildWidthProfileFromPreset,
	collectVectorSceneLeafTargets,
	computeIntertwineCrossings,
	createDefaultPerspectiveGrid,
	createGradientMeshForBounds,
	getEditableTargetLocalBounds,
	getEffectiveSymbols,
	isVectorCapableLayer,
	resolveActiveEditableVectorTarget,
	setMeshVertexColor,
	WIDTH_PROFILE_PRESETS,
	type VectorBlendSpacing
} from '../../../lib/vector'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'
import { ToolSubIcon } from '../StudioIcons'
import { VECTOR_BOOLEAN_OPS } from '../toolVariants'
import { useTr } from '../../../lib/i18n'

export function VectorToolOptions() {
	const tr = useTr()
	const activeTool = useStudioStore((s) => s.activeTool)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)
	const selectedVectorTargets = useStudioStore((s) => s.selectedVectorTargets)
	const vectorIsolation = useStudioStore((s) => s.vectorIsolation)
	const selectedMeshVertexId = useStudioStore((s) => s.selectedMeshVertexId)
	const blendPickFirstLayerId = useStudioStore((s) => s.blendPickFirstLayerId)
	const livePaintGapPx = useStudioStore((s) => s.livePaintGapPx)
	const brushColor = useStudioStore((s) => s.brushColor)
	const symbolsPanelOpen = useStudioStore((s) => s.symbolsPanelOpen)
	const activeSymbolId = useStudioStore((s) => s.activeSymbolId)
	const symbolSprayerMode = useStudioStore((s) => s.symbolSprayerMode)
	const symbolSprayerRadius = useStudioStore((s) => s.symbolSprayerRadius)
	const moveArtworkWithArtboard = useStudioStore((s) => s.moveArtworkWithArtboard)
	const graphDataPanelOpen = useStudioStore((s) => s.graphDataPanelOpen)
	const activeGraphKind = useStudioStore((s) => s.activeGraphKind)

	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const setBrush = useStudioStore((s) => s.setBrush)
	const setSymbolsPanelOpen = useStudioStore((s) => s.setSymbolsPanelOpen)
	const setActiveSymbolId = useStudioStore((s) => s.setActiveSymbolId)
	const setSymbolSprayerOptions = useStudioStore((s) => s.setSymbolSprayerOptions)
	const breakSymbolLayerLink = useStudioStore((s) => s.breakSymbolLayerLink)
	const setMoveArtworkWithArtboard = useStudioStore((s) => s.setMoveArtworkWithArtboard)
	const setGraphDataPanelOpen = useStudioStore((s) => s.setGraphDataPanelOpen)
	const setActiveGraphKind = useStudioStore((s) => s.setActiveGraphKind)
	const togglePerspectiveGrid = useStudioStore((s) => s.togglePerspectiveGrid)
	const setPerspectiveGridMode = useStudioStore((s) => s.setPerspectiveGridMode)
	const setPerspectiveActivePlane = useStudioStore((s) => s.setPerspectiveActivePlane)
	const updatePerspectiveGrid = useStudioStore((s) => s.updatePerspectiveGrid)
	const resetPerspectiveGrid = useStudioStore((s) => s.resetPerspectiveGrid)
	const projectSelectedToPerspectivePlane = useStudioStore(
		(s) => s.projectSelectedToPerspectivePlane
	)
	const releaseSelectedPerspective = useStudioStore((s) => s.releaseSelectedPerspective)
	const expandSelectedPerspective = useStudioStore((s) => s.expandSelectedPerspective)
	const createVectorGraphLayer = useStudioStore((s) => s.createVectorGraphLayer)
	const updateVectorGraphSpec = useStudioStore((s) => s.updateVectorGraphSpec)
	const syncVectorGraphToBrandKit = useStudioStore((s) => s.syncVectorGraphToBrandKit)
	const expandVectorGraph = useStudioStore((s) => s.expandVectorGraph)
	const addArtboard = useStudioStore((s) => s.addArtboard)
	const duplicateArtboard = useStudioStore((s) => s.duplicateArtboard)
	const deleteArtboard = useStudioStore((s) => s.deleteArtboard)
	const updateArtboard = useStudioStore((s) => s.updateArtboard)
	const arrangeArtboards = useStudioStore((s) => s.arrangeArtboards)
	const setExportOpen = useStudioStore((s) => s.setExportOpen)
	const setLivePaintGapPx = useStudioStore((s) => s.setLivePaintGapPx)
	const setBlendPickFirstLayerId = useStudioStore((s) => s.setBlendPickFirstLayerId)
	const setRecolorDialogOpen = useStudioStore((s) => s.setRecolorDialogOpen)
	const applyVectorBoolean = useStudioStore((s) => s.applyVectorBoolean)
	const updateLayerVectorAppearance = useStudioStore((s) => s.updateLayerVectorAppearance)
	const outlineLayerStroke = useStudioStore((s) => s.outlineLayerStroke)
	const updateLayerGradientMesh = useStudioStore((s) => s.updateLayerGradientMesh)
	const makeVectorBlend = useStudioStore((s) => s.makeVectorBlend)
	const updateVectorBlendSpec = useStudioStore((s) => s.updateVectorBlendSpec)
	const reverseVectorBlendSpine = useStudioStore((s) => s.reverseVectorBlendSpine)
	const reverseVectorBlendOrder = useStudioStore((s) => s.reverseVectorBlendOrder)
	const expandVectorBlend = useStudioStore((s) => s.expandVectorBlend)
	const makeVectorIntertwine = useStudioStore((s) => s.makeVectorIntertwine)
	const releaseVectorIntertwine = useStudioStore((s) => s.releaseVectorIntertwine)

	const [abNameDraft, setAbNameDraft] = useState<string | null>(null)
	useEffect(() => {
		setAbNameDraft(null)
	}, [activeDoc.id, activeDoc.activeArtboardId])

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)
	const vecSelectedLayers = selectedIds
		.map((id) => activeDoc.layers.find((it) => it.id === id))
		.filter((l): l is NonNullable<typeof l> =>
			Boolean(l && !l.locked && isVectorCapableLayer(l, activeDoc.brandKit))
		)
	const singleVgrpLeafCount =
		vecSelectedLayers.length === 1 && vecSelectedLayers[0]!.vectorScene
			? collectVectorSceneLeafTargets(vecSelectedLayers[0]!).length
			: 0
	const vecSelectedCount = Math.max(
		selectedVectorTargets.length,
		vecSelectedLayers.length,
		singleVgrpLeafCount
	)

	if (activeTool === 'shape-builder') {
		return (
			<div className="flex items-center gap-2 text-[11px]">
				<span className="font-mono-num text-ink-muted">
					{vecSelectedCount >= 2 ? `${vecSelectedCount} shapes` : 'Shift+Click 2+ shapes'}
				</span>
				{vecSelectedCount >= 2 && (
					<div className="ds-segmented" role="group" aria-label={tr('Quick Pathfinder')}>
						{VECTOR_BOOLEAN_OPS.map((op) => (
							<button
								key={op.id}
								type="button"
								title={op.label}
								onClick={(e) => applyVectorBoolean(op.id, undefined, { compound: e.altKey })}
								className="ds-segmented-btn h-5 gap-1 px-1.5 text-[10.5px]"
							>
								<ToolSubIcon icon={op.icon} className="h-3.5 w-3.5" />
							</button>
						))}
					</div>
				)}
				<button
					type="button"
					onClick={() => setRecolorDialogOpen(true)}
					className="border-border-subtle hover:bg-hover h-5 rounded border px-2 text-[10.5px]"
				>
					{tr('Recolor…')}
				</button>
				<button
					type="button"
					title={tr('Exit Shape Builder (Esc)')}
					onClick={() => setActiveTool('select')}
					className="text-ink-muted hover:text-ink hover:bg-hover flex h-5 items-center gap-0.5 rounded px-1.5 text-[10.5px]"
				>
					<X className="h-3 w-3" aria-hidden="true" />
					<span>{tr('Done')}</span>
				</button>
			</div>
		)
	}

	if (activeTool === 'width') {
		const editTarget = resolveActiveEditableVectorTarget(
			activeDoc,
			selectedVectorTargets,
			vectorIsolation,
			{ fallbackToFirstLeaf: true }
		)
		const app = editTarget && !editTarget.layer.locked ? editTarget.appearance : null
		const stroke0 = app?.strokes[0]
		return (
			<div className="flex items-center gap-2 text-[11px]">
				{editTarget && !editTarget.layer.locked && app ? (
					<>
						<div className="ds-segmented" role="group" aria-label={tr('Width profiles')}>
							{WIDTH_PROFILE_PRESETS.map((pr) => (
								<button
									key={pr.id}
									type="button"
									title={`Apply ${pr.name} width profile`}
									onClick={() => {
										const nextApp = structuredClone(app)
										if (nextApp.strokes.length === 0) {
											nextApp.strokes.push({
												id: 'wstrk',
												visible: true,
												opacity: 1,
												blendMode: 'normal',
												paint: { kind: 'solid', color: '#201815' },
												width: Math.max(6, editTarget.layer.shapeSpec?.strokeWidth || 6),
												align: 'center',
												cap: 'round',
												join: 'round',
												miterLimit: 4
											})
										}
										const s0 = nextApp.strokes[0]!
										if (s0.width < 1) s0.width = 6
										s0.widthProfile = buildWidthProfileFromPreset(pr.id, s0.width)
										updateLayerVectorAppearance(
											editTarget.layer.id,
											nextApp,
											true,
											`Width Profile: ${pr.name}`,
											editTarget.nodeId
										)
									}}
									className="ds-segmented-btn h-5 px-1.5 text-[10px]"
								>
									{pr.name}
								</button>
							))}
						</div>
						{stroke0 && (
							<button
								type="button"
								title={tr('Expand variable-width stroke into editable closed curves')}
								onClick={() => outlineLayerStroke(editTarget.layer.id, editTarget.nodeId)}
								className="border-border-subtle hover:bg-hover h-5 rounded border px-1.5 text-[10.5px]"
							>
								{tr('Outline Stroke')}
							</button>
						)}
					</>
				) : (
					<span className="text-ink-muted">
						{tr('Click a vector path to sculpt width (Alt = one side)')}
					</span>
				)}
				<button
					type="button"
					onClick={() => setRecolorDialogOpen(true)}
					className="border-border-subtle hover:bg-hover h-5 rounded border px-2 text-[10.5px]"
				>
					{tr('Recolor…')}
				</button>
			</div>
		)
	}

	if (activeTool === 'blend') {
		const activeBlend = selectedLayer?.vectorScene?.root.blendSpec
		const pickFirst = blendPickFirstLayerId
			? activeDoc.layers.find((l) => l.id === blendPickFirstLayerId)
			: null
		return (
			<div className="flex items-center gap-2 text-[11px]">
				{activeBlend && selectedLayer ? (
					<>
						<select
							aria-label={tr('Blend spacing mode')}
							value={activeBlend.spacing}
							onChange={(e) =>
								updateVectorBlendSpec(
									selectedLayer.id,
									{ spacing: e.target.value as VectorBlendSpacing },
									true
								)
							}
							className="ds-select h-5 text-[10.5px]"
						>
							<option value="steps">{tr('Steps')}</option>
							<option value="smooth-color">{tr('Smooth')}</option>
							<option value="distance">{tr('Distance')}</option>
						</select>
						{activeBlend.spacing === 'steps' && (
							<div className="w-32">
								<StudioSlider
									label="Steps"
									value={activeBlend.steps}
									defaultValue={8}
									min={1}
									max={48}
									step={1}
									decimals={0}
									labelClassName="text-ink-muted w-9 shrink-0"
									readoutClassName="font-mono-num w-6 shrink-0 text-right"
									onChange={(v) => updateVectorBlendSpec(selectedLayer.id, { steps: v }, false)}
									onCommit={(v) => updateVectorBlendSpec(selectedLayer.id, { steps: v }, true)}
								/>
							</div>
						)}
						<label className="flex cursor-pointer items-center gap-1 text-[10.5px]">
							<input
								type="checkbox"
								checked={activeBlend.orientToPath}
								onChange={(e) =>
									updateVectorBlendSpec(selectedLayer.id, { orientToPath: e.target.checked }, true)
								}
							/>
							<span>{tr('Orient')}</span>
						</label>
						<button
							type="button"
							onClick={() => reverseVectorBlendSpine(selectedLayer.id)}
							className="border-border-subtle hover:bg-hover h-5 rounded border px-1.5 text-[10px]"
						>
							{tr('Rev Spine')}
						</button>
						<button
							type="button"
							onClick={() => reverseVectorBlendOrder(selectedLayer.id)}
							className="border-border-subtle hover:bg-hover h-5 rounded border px-1.5 text-[10px]"
						>
							{tr('Rev Order')}
						</button>
						<button
							type="button"
							onClick={() => expandVectorBlend(selectedLayer.id)}
							className="bg-accent-soft text-accent-ink flex h-5 items-center gap-1 rounded px-2 text-[10.5px] font-medium"
						>
							<Sparkles className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Expand')}</span>
						</button>
					</>
				) : pickFirst ? (
					<>
						<span className="text-accent-ink font-medium">
							1: {pickFirst.name} {tr('→ Click 2nd shape')}
						</span>
						<button
							type="button"
							onClick={() => setBlendPickFirstLayerId(null)}
							className="border-border-subtle hover:bg-hover h-5 rounded border px-1.5 text-[10px]"
						>
							{tr('Cancel')}
						</button>
					</>
				) : (
					<>
						<span className="text-ink-muted">{tr('Click 1st shape, then 2nd shape')}</span>
						{vecSelectedCount >= 2 && (
							<button
								type="button"
								onClick={() => makeVectorBlend()}
								className="bg-accent-soft text-accent-ink h-5 rounded px-2 text-[10.5px] font-medium"
							>
								{tr('Blend Selected (')}
								{vecSelectedCount})
							</button>
						)}
					</>
				)}
			</div>
		)
	}

	if (activeTool === 'mesh') {
		const meshTarget = resolveActiveEditableVectorTarget(
			activeDoc,
			selectedVectorTargets,
			vectorIsolation
		)
		const activeMesh = meshTarget && !meshTarget.layer.locked ? meshTarget.mesh : undefined
		const activeVertex =
			activeMesh && selectedMeshVertexId
				? activeMesh.vertices.find((v) => v.id === selectedMeshVertexId)
				: activeMesh?.vertices[Math.floor((activeMesh.vertices.length ?? 1) / 2)]
		return (
			<div className="flex items-center gap-2 text-[11px]">
				{meshTarget && !meshTarget.layer.locked && activeMesh ? (
					<>
						<label className="flex items-center gap-1">
							<span className="text-ink-muted">{tr('Vertex')}</span>
							<input
								type="color"
								aria-label={tr('Mesh vertex color')}
								value={activeVertex?.color ?? '#f4e39a'}
								onChange={(e) => {
									if (!activeVertex) return
									updateLayerGradientMesh(
										meshTarget.layer.id,
										setMeshVertexColor(activeMesh, activeVertex.id, e.target.value),
										false,
										'Gradient Mesh',
										meshTarget.nodeId
									)
								}}
								onBlur={(e) => {
									if (!activeVertex) return
									updateLayerGradientMesh(
										meshTarget.layer.id,
										setMeshVertexColor(activeMesh, activeVertex.id, e.target.value),
										true,
										'Gradient Mesh',
										meshTarget.nodeId
									)
								}}
								className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
							/>
						</label>
						<span className="font-mono-num text-ink-faint text-[10px]">
							{activeMesh.rows - 1}×{activeMesh.cols - 1}
						</span>
						{([2, 3, 4] as const).map((sz) => (
							<button
								key={sz}
								type="button"
								onClick={() => {
									const baseFill = meshTarget.appearance.fills[0]?.paint
									const initColor =
										baseFill?.kind === 'solid'
											? baseFill.color
											: meshTarget.layer.shapeSpec?.fillColor &&
												  meshTarget.layer.shapeSpec.fillColor !== 'none'
												? meshTarget.layer.shapeSpec.fillColor
												: '#c4681e'
									updateLayerGradientMesh(
										meshTarget.layer.id,
										createGradientMeshForBounds(
											getEditableTargetLocalBounds(meshTarget),
											sz,
											sz,
											initColor
										),
										true,
										'Gradient Mesh',
										meshTarget.nodeId
									)
								}}
								className="border-border-subtle hover:bg-hover h-5 rounded border px-1.5 font-mono text-[10px]"
							>
								{sz}×{sz}
							</button>
						))}
						<button
							type="button"
							onClick={() =>
								updateLayerGradientMesh(
									meshTarget.layer.id,
									undefined,
									true,
									'Release Mesh',
									meshTarget.nodeId
								)
							}
							className="border-border-subtle hover:bg-hover text-ink-muted hover:text-danger h-5 rounded border px-1.5 text-[10px]"
						>
							{tr('Release')}
						</button>
					</>
				) : (
					<span className="text-ink-muted">{tr('Click inside a vector shape to create Mesh')}</span>
				)}
			</div>
		)
	}

	if (activeTool === 'live-paint') {
		return (
			<div className="flex items-center gap-2 text-[11px]">
				<label className="flex items-center gap-1">
					<span className="text-ink-muted">{tr('Fill')}</span>
					<input
						type="color"
						aria-label={tr('Live Paint fill color')}
						value={brushColor}
						onChange={(e) => setBrush({ color: e.target.value })}
						className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
					/>
				</label>
				<div className="ds-segmented" role="group" aria-label={tr('Live Paint gap detection')}>
					{([0, 4, 8, 16] as const).map((gap) => (
						<button
							key={gap}
							type="button"
							aria-pressed={livePaintGapPx === gap}
							title={`Close gaps up to ${gap} px`}
							onClick={() => setLivePaintGapPx(gap)}
							className="ds-segmented-btn h-5 px-1.5 font-mono text-[10px]"
						>
							{gap === 0 ? tr('No Gap') : `${gap}px`}
						</button>
					))}
				</div>
				<button
					type="button"
					onClick={() => setRecolorDialogOpen(true)}
					className="border-border-subtle hover:bg-hover h-5 rounded border px-2 text-[10.5px]"
				>
					{tr('Recolor…')}
				</button>
			</div>
		)
	}

	if (activeTool === 'intertwine') {
		const isWeaveGroup = Boolean(
			selectedLayer?.vectorScene && selectedLayer.vectorScene.root.children.length >= 2
		)
		const crossings =
			isWeaveGroup && selectedLayer?.vectorScene
				? computeIntertwineCrossings(selectedLayer.vectorScene.root)
				: []
		const hasActiveWeave = Boolean(selectedLayer?.vectorScene?.root.intertwine?.enabled)
		return (
			<div className="flex items-center gap-2 text-[11px]">
				{isWeaveGroup && selectedLayer ? (
					<>
						<span className="font-mono-num text-ink-muted">
							{crossings.length} {tr('crossing')}
							{crossings.length === 1 ? '' : 's'}
						</span>
						<button
							type="button"
							title={tr('Automatically alternate over/under at every crossing')}
							onClick={() => makeVectorIntertwine([selectedLayer.id])}
							className="bg-accent-soft text-accent-ink h-5 rounded px-2 text-[10.5px] font-medium"
						>
							{tr('Auto-Weave')}
						</button>
						{hasActiveWeave && (
							<button
								type="button"
								onClick={() => releaseVectorIntertwine(selectedLayer.id)}
								className="border-border-subtle hover:bg-hover text-ink-muted hover:text-danger h-5 rounded border px-1.5 text-[10.5px]"
							>
								{tr('Release')}
							</button>
						)}
					</>
				) : (
					<>
						<span className="text-ink-muted">
							{vecSelectedCount >= 2
								? `${vecSelectedCount} shapes ready`
								: tr('Select 2+ overlapping shapes')}
						</span>
						{vecSelectedCount >= 2 && (
							<button
								type="button"
								onClick={() => makeVectorIntertwine()}
								className="bg-accent-soft text-accent-ink h-5 rounded px-2 text-[10.5px] font-medium"
							>
								{tr('Intertwine (')}
								{vecSelectedCount})
							</button>
						)}
					</>
				)}
				<button
					type="button"
					onClick={() => setRecolorDialogOpen(true)}
					className="border-border-subtle hover:bg-hover h-5 rounded border px-2 text-[10.5px]"
				>
					{tr('Recolor…')}
				</button>
			</div>
		)
	}

	if (activeTool === 'symbol-sprayer') {
		const symbols = getEffectiveSymbols(activeDoc.vectorSymbols)
		const modes: ReadonlyArray<{ id: SymbolSprayerMode; label: string }> = [
			{ id: 'spray', label: 'Spray' },
			{ id: 'shift', label: 'Shift' },
			{ id: 'size', label: 'Size' },
			{ id: 'spin', label: 'Spin' },
			{ id: 'stain', label: 'Stain' },
			{ id: 'screen', label: 'Screen' }
		]
		const isSet = Boolean(selectedLayer?.vectorScene?.root.symbolSet)
		const instCount = selectedLayer?.vectorScene?.root.symbolSet?.instances.length ?? 0
		return (
			<div className="flex items-center gap-2 text-[11px]">
				<div className="ds-segmented" role="group" aria-label={tr('Symbol sprayer brush mode')}>
					{modes.map((m) => (
						<button
							key={m.id}
							type="button"
							aria-pressed={symbolSprayerMode === m.id}
							onClick={() => setSymbolSprayerOptions({ mode: m.id })}
							className="ds-segmented-btn h-5 px-1.5 text-[10px]"
						>
							{m.label}
						</button>
					))}
				</div>
				<select
					aria-label={tr('Active symbol')}
					value={
						symbols.some((s) => s.id === activeSymbolId) ? activeSymbolId : (symbols[0]?.id ?? '')
					}
					onChange={(e) => setActiveSymbolId(e.target.value)}
					className="bg-well border-border-subtle h-5 max-w-[120px] rounded border px-1.5 text-[10.5px]"
				>
					{symbols.map((sym) => (
						<option key={sym.id} value={sym.id}>
							{sym.name}
						</option>
					))}
				</select>
				<div className="mr-1 w-32">
					<StudioSlider
						label="Rad"
						value={symbolSprayerRadius}
						defaultValue={90}
						min={24}
						max={260}
						step={2}
						decimals={0}
						unit="px"
						labelClassName="text-ink-muted w-7 shrink-0"
						readoutClassName="font-mono-num w-11 shrink-0 text-right pr-1"
						onChange={(radius) => setSymbolSprayerOptions({ radius })}
					/>
				</div>
				{symbolSprayerMode === 'stain' && (
					<label className="flex items-center gap-1">
						<span className="text-ink-muted">{tr('Tint')}</span>
						<input
							type="color"
							aria-label={tr('Symbol stain tint color')}
							value={brushColor}
							onChange={(e) => setBrush({ color: e.target.value })}
							className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
						/>
					</label>
				)}
				{isSet && (
					<>
						<span className="font-mono-num text-ink-faint text-[10px]">{instCount}×</span>
						<button
							type="button"
							title={tr('Break Symbol link into ordinary editable vectors')}
							onClick={() => breakSymbolLayerLink()}
							className="border-border-subtle hover:bg-hover flex h-5 items-center gap-1 rounded border px-1.5 text-[10px]"
						>
							<Unlink className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Break Link')}</span>
						</button>
					</>
				)}
				<button
					type="button"
					aria-pressed={symbolsPanelOpen}
					onClick={() => setSymbolsPanelOpen(!symbolsPanelOpen)}
					className={`h-5 rounded border px-2 text-[10.5px] font-medium ${
						symbolsPanelOpen
							? 'bg-accent-soft text-accent-ink border-transparent'
							: 'border-border-subtle hover:bg-hover'
					}`}
				>
					{tr('Symbols…')}
				</button>
			</div>
		)
	}

	if (activeTool === 'artboard') {
		const artboards = getEffectiveArtboards(activeDoc)
		const activeAb = artboards.find((a) => a.id === activeDoc.activeArtboardId) ?? artboards[0]!
		const commitAbRename = () => {
			if (abNameDraft === null) return
			const trimmed = abNameDraft.trim()
			setAbNameDraft(null)
			if (trimmed && trimmed !== activeAb.name) {
				updateArtboard(activeAb.id, { name: trimmed }, true)
			}
		}
		return (
			<div className="flex items-center gap-2 text-[11px]">
				<input
					type="text"
					aria-label={tr('Artboard name')}
					title={tr('Rename active artboard')}
					value={abNameDraft ?? activeAb.name}
					onFocus={() => setAbNameDraft(activeAb.name)}
					onChange={(e) => setAbNameDraft(e.target.value)}
					onBlur={commitAbRename}
					onKeyDown={(e) => {
						if (e.key === 'Enter') {
							commitAbRename()
							e.currentTarget.blur()
						} else if (e.key === 'Escape') {
							setAbNameDraft(null)
							e.currentTarget.blur()
						}
					}}
					className="bg-well border-border-subtle text-ink focus:border-accent h-5 w-32 rounded border px-1.5 text-[10.5px] font-medium outline-none"
				/>
				<span className="font-mono-num text-ink-faint text-[10px]">({artboards.length})</span>
				<select
					aria-label={tr('Artboard size preset')}
					value=""
					onChange={(e) => {
						const pr = ARTBOARD_PRESETS.find((p) => p.id === e.target.value)
						if (pr) {
							updateArtboard(
								activeAb.id,
								{ width: pr.width, height: pr.height, preset: pr.id },
								true
							)
						}
					}}
					className="bg-well border-border-subtle h-5 rounded border px-1.5 text-[10.5px]"
				>
					<option value="">
						{activeAb.width}×{activeAb.height}
					</option>
					{ARTBOARD_PRESETS.map((pr) => (
						<option key={pr.id} value={pr.id}>
							{pr.label} ({pr.width}×{pr.height})
						</option>
					))}
				</select>
				<button
					type="button"
					title={tr('Add new artboard beside desk')}
					onClick={() => addArtboard({ width: activeAb.width, height: activeAb.height })}
					className="bg-accent-soft text-accent-ink flex h-5 items-center gap-1 rounded px-2 text-[10.5px] font-medium whitespace-nowrap"
				>
					<Plus className="h-3 w-3" aria-hidden="true" />
					<span>{tr('New')}</span>
				</button>
				<button
					type="button"
					title={tr('Duplicate active artboard')}
					onClick={() => duplicateArtboard(activeAb.id)}
					className="border-border-subtle hover:bg-hover flex h-5 items-center gap-1 rounded border px-1.5 text-[10px]"
				>
					<Copy className="h-3 w-3" aria-hidden="true" />
					<span>{tr('Dup')}</span>
				</button>
				<label className="flex cursor-pointer items-center gap-1 text-[10.5px] whitespace-nowrap">
					<input
						type="checkbox"
						checked={moveArtworkWithArtboard}
						onChange={(e) => setMoveArtworkWithArtboard(e.target.checked)}
					/>
					<span>{tr('Move Artwork')}</span>
				</label>
				{artboards.length > 1 && (
					<>
						<button
							type="button"
							title={tr('Arrange artboards in a horizontal row')}
							onClick={() => arrangeArtboards('row')}
							className="border-border-subtle hover:bg-hover h-5 rounded border px-1.5 text-[10px]"
						>
							{tr('Row')}
						</button>
						<button
							type="button"
							title={tr('Arrange artboards in a 2-column grid')}
							onClick={() => arrangeArtboards('grid')}
							className="border-border-subtle hover:bg-hover flex h-5 items-center gap-1 rounded border px-1.5 text-[10px]"
						>
							<LayoutGrid className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Grid')}</span>
						</button>
						<button
							type="button"
							title={tr('Delete active artboard')}
							onClick={() => deleteArtboard(activeAb.id)}
							className="border-border-subtle hover:bg-hover text-ink-muted hover:text-danger flex h-5 items-center rounded border px-1.5"
						>
							<Trash2 className="h-3 w-3" aria-hidden="true" />
						</button>
					</>
				)}
				<button
					type="button"
					title={tr('Export all artboards (Export for Screens)')}
					onClick={() => setExportOpen(true)}
					className="border-border-subtle hover:bg-hover flex h-5 items-center gap-1 rounded border px-2 text-[10.5px] whitespace-nowrap"
				>
					<Download className="h-3 w-3" aria-hidden="true" />
					<span>{tr('Screens…')}</span>
				</button>
			</div>
		)
	}

	if (activeTool === 'perspective-grid') {
		const grid =
			activeDoc.perspectiveGrid ??
			createDefaultPerspectiveGrid(activeDoc.width, activeDoc.height, '2-point')
		const hasPerspLayer = Boolean(selectedLayer?.vectorScene?.root.perspective)
		const canProjectSelected = Boolean(
			selectedLayer &&
			!selectedLayer.locked &&
			isVectorCapableLayer(selectedLayer, activeDoc.brandKit)
		)
		return (
			<div className="flex items-center gap-2 text-[11px]">
				<button
					type="button"
					aria-pressed={grid.visible}
					title={grid.visible ? tr('Hide Perspective Grid') : tr('Show Perspective Grid')}
					onClick={() => togglePerspectiveGrid()}
					className={`flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium whitespace-nowrap ${
						grid.visible
							? 'bg-accent-soft text-accent-ink border-transparent'
							: 'border-border-subtle hover:bg-hover text-ink-muted'
					}`}
				>
					{grid.visible ? (
						<Eye className="h-3 w-3" aria-hidden="true" />
					) : (
						<EyeOff className="h-3 w-3" aria-hidden="true" />
					)}
					<span>{grid.visible ? tr('Grid') : tr('Hidden')}</span>
				</button>
				<div
					className="ds-segmented"
					role="group"
					aria-label={tr('Perspective vanishing point mode')}
				>
					{(
						[
							{ id: '1-point', label: '1-Pt' },
							{ id: '2-point', label: '2-Pt' },
							{ id: '3-point', label: '3-Pt' }
						] as const satisfies ReadonlyArray<{ id: PerspectiveGridMode; label: string }>
					).map((m) => (
						<button
							key={m.id}
							type="button"
							aria-pressed={grid.mode === m.id}
							onClick={() => setPerspectiveGridMode(m.id)}
							className="ds-segmented-btn h-5 px-1.5 text-[10px]"
						>
							{m.label}
						</button>
					))}
				</div>
				<div className="ds-segmented" role="group" aria-label={tr('Active perspective plane')}>
					{(
						[
							{ id: 'left', label: 'Left' },
							{ id: 'right', label: grid.mode === '1-point' ? 'Front' : 'Right' },
							{ id: 'floor', label: 'Floor' },
							{ id: 'none', label: 'Off' }
						] as const satisfies ReadonlyArray<{ id: PerspectivePlaneId; label: string }>
					).map((pl) => (
						<button
							key={pl.id}
							type="button"
							aria-pressed={grid.activePlane === pl.id}
							onClick={() => setPerspectiveActivePlane(pl.id)}
							className="ds-segmented-btn h-5 px-1.5 text-[10px]"
						>
							{pl.label}
						</button>
					))}
				</div>
				<label className="flex cursor-pointer items-center gap-1 text-[10.5px] whitespace-nowrap">
					<input
						type="checkbox"
						checked={grid.snapEnabled}
						onChange={(e) => updatePerspectiveGrid({ snapEnabled: e.target.checked }, false)}
					/>
					<span>{tr('Snap')}</span>
				</label>
				<select
					aria-label={tr('Perspective grid cell density')}
					value={grid.gridCells}
					onChange={(e) => updatePerspectiveGrid({ gridCells: Number(e.target.value) }, true)}
					className="bg-well border-border-subtle h-5 rounded border px-1 font-mono text-[10px]"
				>
					{[4, 6, 8, 12, 16].map((n) => (
						<option key={n} value={n}>
							{n}×{n}
						</option>
					))}
				</select>
				<button
					type="button"
					disabled={!canProjectSelected}
					title={tr('Project selected vector layer onto the active perspective plane')}
					onClick={() => projectSelectedToPerspectivePlane()}
					className="bg-accent-soft text-accent-ink h-5 rounded px-2 text-[10.5px] font-medium whitespace-nowrap disabled:opacity-45"
				>
					{hasPerspLayer ? tr('Switch Plane') : tr('Project')}
				</button>
				{hasPerspLayer && (
					<>
						<button
							type="button"
							title={tr('Restore original flat unprojected vector')}
							onClick={() => releaseSelectedPerspective()}
							className="border-border-subtle hover:bg-hover h-5 rounded border px-1.5 text-[10px] whitespace-nowrap"
						>
							{tr('Release')}
						</button>
						<button
							type="button"
							title={tr('Bake perspective projection into ordinary editable paths')}
							onClick={() => expandSelectedPerspective()}
							className="border-border-subtle hover:bg-hover flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] whitespace-nowrap"
						>
							<Sparkles className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Expand')}</span>
						</button>
					</>
				)}
				<button
					type="button"
					title={tr('Reset perspective vanishing points to default')}
					onClick={() => resetPerspectiveGrid()}
					className="border-border-subtle hover:bg-hover text-ink-muted hover:text-ink flex h-5 items-center gap-1 rounded border px-1.5 text-[10px]"
				>
					<RotateCcw className="h-3 w-3" aria-hidden="true" />
					<span>{tr('Reset')}</span>
				</button>
			</div>
		)
	}

	if (activeTool === 'graph') {
		const graphSpec = selectedLayer?.vectorScene?.root.graphSpec
		const currentKind = graphSpec?.kind ?? activeGraphKind
		const kinds: ReadonlyArray<{ id: VectorGraphKind; label: string }> = [
			{ id: 'column', label: 'Col' },
			{ id: 'line', label: 'Line' },
			{ id: 'area', label: 'Area' },
			{ id: 'pie', label: 'Pie' },
			{ id: 'radar', label: 'Radar' },
			{ id: 'scatter', label: 'Scatter' }
		]
		return (
			<div className="flex items-center gap-2 text-[11px]">
				<div className="ds-segmented" role="group" aria-label={tr('Vector graph chart type')}>
					{kinds.map((k) => (
						<button
							key={k.id}
							type="button"
							aria-pressed={currentKind === k.id}
							onClick={() => {
								setActiveGraphKind(k.id)
								if (selectedLayer && graphSpec) {
									updateVectorGraphSpec(selectedLayer.id, { kind: k.id }, true)
								}
							}}
							className="ds-segmented-btn h-5 px-1.5 text-[10px]"
						>
							{k.label}
						</button>
					))}
				</div>
				<button
					type="button"
					title={tr('Insert a centered live vector graph (or drag frame directly on canvas)')}
					onClick={() => {
						const gw = Math.min(540, Math.max(280, Math.round(activeDoc.width * 0.56)))
						const gh = Math.min(360, Math.max(200, Math.round(activeDoc.height * 0.4)))
						createVectorGraphLayer(
							Math.round((activeDoc.width - gw) * 0.5),
							Math.round((activeDoc.height - gh) * 0.5),
							gw,
							gh,
							currentKind
						)
					}}
					className="bg-accent-soft text-accent-ink flex h-5 items-center gap-1 rounded px-2 text-[10.5px] font-medium whitespace-nowrap"
				>
					<Plus className="h-3 w-3" aria-hidden="true" />
					<span>{tr('Insert')}</span>
				</button>
				<button
					type="button"
					aria-pressed={graphDataPanelOpen}
					onClick={() => setGraphDataPanelOpen(!graphDataPanelOpen)}
					className={`flex h-5 items-center gap-1 rounded border px-2 text-[10.5px] font-medium whitespace-nowrap ${
						graphDataPanelOpen
							? 'bg-accent-soft text-accent-ink border-transparent'
							: 'border-border-subtle hover:bg-hover'
					}`}
				>
					<Table2 className="h-3 w-3" aria-hidden="true" />
					<span>{tr('Edit Data…')}</span>
				</button>
				{selectedLayer && graphSpec && (
					<>
						<button
							type="button"
							title={tr('Sync chart palette with Document Brand Kit swatches')}
							onClick={() => syncVectorGraphToBrandKit(selectedLayer.id)}
							className="border-border-subtle hover:bg-hover flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] whitespace-nowrap"
						>
							<Palette className="text-accent h-3 w-3" aria-hidden="true" />
							<span>{tr('Brand Colors')}</span>
						</button>
						<button
							type="button"
							title={tr('Expand live graph into ordinary editable vector paths & labels')}
							onClick={() => expandVectorGraph(selectedLayer.id)}
							className="border-border-subtle hover:bg-hover flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] whitespace-nowrap"
						>
							<Sparkles className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Expand')}</span>
						</button>
					</>
				)}
			</div>
		)
	}

	return null
}
