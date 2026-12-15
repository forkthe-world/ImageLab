// Modular Layer Inspector Tab
// -----------------------------
// Description: Quiet-by-default Photoshop-dockable Layer inspector with a "+ Add Module" stack
// (Tone, Darkroom HDR, 3-Way Wheels, Print FX, Mask, 3D/PBR Maps, Parametric Shape, Live Text)
// and one-click Pop-to-Canvas controls.

import {
	AlignCenterHorizontal,
	AlignCenterVertical,
	AlignEndHorizontal,
	AlignEndVertical,
	AlignHorizontalSpaceAround,
	AlignStartHorizontal,
	AlignStartVertical,
	AlignVerticalSpaceAround,
	Eye,
	FolderPlus,
	Grid,
	Pin,
	Plus,
	RefreshCw,
	Save,
	Sparkles,
	X
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { DEFAULT_ADJUSTMENTS, DEFAULT_POST_FX } from '../../../lib/demoProjects'
import { useT } from '../../../lib/i18n'
import { getLayerTypeInfo, getQuickConvertActions } from '../../../lib/layerClassification'
import { inferActiveLayerModules, LAYER_MODULE_CATALOG } from '../../../lib/layerModules'
import { normalizeSelectedIds } from '../../../lib/layerSelection'
import { buildStarterProceduralSwatches } from '../../../lib/patternLibrary'
import { estimateRequestCost, formatUsd } from '../../../lib/pricing'
import { getProceduralGenerator } from '../../../lib/proceduralSvg'
import type { LayerModuleId, VectorShapeKind } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { ColorWheelControl } from '../ColorWheelControl'
import { PatternControls } from '../PatternControls'
import { ProceduralControls } from '../ProceduralControls'
import { StudioSlider } from '../StudioSlider'
import { GradientControls } from './GradientControls'
import { LayerFxControls } from './LayerFxControls'
import { ToneCurveEditor } from './ToneCurveEditor'

export function LayerInspectorTab() {
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)
	const focusedLayerModule = useStudioStore((s) => s.focusedLayerModule)
	const activeOpCard = useStudioStore((s) => s.activeOpCard)
	const viewChannel = useStudioStore((s) => s.viewChannel)
	const busyJob = useStudioStore((s) => s.busyJob)

	const updateLayer = useStudioStore((s) => s.updateLayer)
	const updateLayerAdjustments = useStudioStore((s) => s.updateLayerAdjustments)
	const updateTextStyle = useStudioStore((s) => s.updateTextStyle)
	const updateLayerEffects = useStudioStore((s) => s.updateLayerEffects)
	const updateVectorShapeSpec = useStudioStore((s) => s.updateVectorShapeSpec)
	const updateProceduralLayerSpec = useStudioStore((s) => s.updateProceduralLayerSpec)
	const updatePatternLayerSpec = useStudioStore((s) => s.updatePatternLayerSpec)
	const generateProceduralRelightMaps = useStudioStore((s) => s.generateProceduralRelightMaps)
	const addProceduralSetLayers = useStudioStore((s) => s.addProceduralSetLayers)
	const savePatternFromActiveLayer = useStudioStore((s) => s.savePatternFromActiveLayer)
	const setPatternDialogOpen = useStudioStore((s) => s.setPatternDialogOpen)
	const rasterizeLayer = useStudioStore((s) => s.rasterizeLayer)
	const openConvertLayerDialog = useStudioStore((s) => s.openConvertLayerDialog)
	const convertLayerType = useStudioStore((s) => s.convertLayerType)
	const setLayerSampling = useStudioStore((s) => s.setLayerSampling)
	const toggleLayerClip = useStudioStore((s) => s.toggleLayerClip)
	const toggleLayerAlphaLock = useStudioStore((s) => s.toggleLayerAlphaLock)
	const toggleLayerAiGuide = useStudioStore((s) => s.toggleLayerAiGuide)
	const customPatterns = useStudioStore((s) => s.customPatterns)
	const clearLayerMask = useStudioStore((s) => s.clearLayerMask)
	const invertLayerMask = useStudioStore((s) => s.invertLayerMask)
	const toggleLayerMaskDisabled = useStudioStore((s) => s.toggleLayerMaskDisabled)
	const fillLayerMask = useStudioStore((s) => s.fillLayerMask)
	const applyLayerMask = useStudioStore((s) => s.applyLayerMask)
	const loadMaskAsSelection = useStudioStore((s) => s.loadMaskAsSelection)
	const maskRubylithOverlay = useStudioStore((s) => s.maskRubylithOverlay)
	const toggleMaskRubylithOverlay = useStudioStore((s) => s.toggleMaskRubylithOverlay)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const setViewChannel = useStudioStore((s) => s.setViewChannel)
	const toggleInspectChannel = useStudioStore((s) => s.toggleInspectChannel)
	const clearPerceptionMap = useStudioStore((s) => s.clearPerceptionMap)
	const generatePbrMap = useStudioStore((s) => s.generatePbrMap)
	const generateFullPbrPack = useStudioStore((s) => s.generateFullPbrPack)
	const updatePostFx = useStudioStore((s) => s.updatePostFx)
	const resetPostFx = useStudioStore((s) => s.resetPostFx)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const addLayerModule = useStudioStore((s) => s.addLayerModule)
	const removeLayerModule = useStudioStore((s) => s.removeLayerModule)
	const setActiveOpCard = useStudioStore((s) => s.setActiveOpCard)
	const alignSelectedLayers = useStudioStore((s) => s.alignSelectedLayers)
	const distributeSelectedLayers = useStudioStore((s) => s.distributeSelectedLayers)
	const groupSelectedLayers = useStudioStore((s) => s.groupSelectedLayers)

	const [addMenuOpen, setAddMenuOpen] = useState(false)
	const starterSwatches = useMemo(() => buildStarterProceduralSwatches(), [])
	const allSwatches = useMemo(
		() => [...customPatterns, ...starterSwatches],
		[customPatterns, starterSwatches]
	)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)

	if (selectedIds.length > 1) {
		return (
			<div className="space-y-3">
				<div className="bg-surface border-border-subtle space-y-2 rounded border p-2.5">
					<div className="flex items-center justify-between">
						<h3 className="text-ink-muted text-[10px] font-semibold uppercase">
							{t('multiSelectionTitle')}
						</h3>
						<span className="font-mono-num text-accent text-[10px] font-semibold">
							{selectedIds.length} layers
						</span>
					</div>
					<div className="grid grid-cols-4 gap-1">
						{(
							[
								['left', AlignStartVertical, t('alignLeft')],
								['center-h', AlignCenterVertical, t('alignCenterH')],
								['right', AlignEndVertical, t('alignRight')],
								['top', AlignStartHorizontal, t('alignTop')],
								['center-v', AlignCenterHorizontal, t('alignCenterV')],
								['bottom', AlignEndHorizontal, t('alignBottom')]
							] as const
						).map(([op, Icon, label]) => (
							<button
								key={op}
								type="button"
								title={label}
								onClick={() => alignSelectedLayers(op)}
								className="ds-btn ds-btn-secondary h-7 justify-center px-1"
							>
								<Icon className="h-3.5 w-3.5" aria-hidden="true" />
							</button>
						))}
						<button
							type="button"
							title={t('distributeH')}
							onClick={() => distributeSelectedLayers('h')}
							className="ds-btn ds-btn-secondary h-7 justify-center px-1"
						>
							<AlignHorizontalSpaceAround className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							title={t('distributeV')}
							onClick={() => distributeSelectedLayers('v')}
							className="ds-btn ds-btn-secondary h-7 justify-center px-1"
						>
							<AlignVerticalSpaceAround className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					</div>
					<button
						type="button"
						onClick={groupSelectedLayers}
						className="ds-btn ds-btn-primary w-full justify-center gap-1.5 py-1 text-[11px]"
					>
						<FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('groupSelected')}</span>
					</button>
				</div>
			</div>
		)
	}

	if (!selectedLayer) {
		return <p className="text-ink-muted">Select a layer to inspect.</p>
	}

	const activeModules = inferActiveLayerModules(selectedLayer, activeDoc.postFx)
	const availableToAdd = LAYER_MODULE_CATALOG.filter((m) => !activeModules.includes(m.id))
	const layerTypeInfo = getLayerTypeInfo(selectedLayer)
	const quickConverts = getQuickConvertActions(selectedLayer)
	const isNearestSampling =
		selectedLayer.pixelSampling === 'nearest' ||
		(selectedLayer.pixelSampling !== 'smooth' && Boolean(selectedLayer.pixelSpec))

	const cardClass = (mod: LayerModuleId) =>
		`bg-surface space-y-2 rounded border p-2 transition-colors ${
			focusedLayerModule === mod ? 'border-accent ring-accent/30 ring-1' : 'border-border-subtle'
		}`

	const renderHeader = (
		mod: LayerModuleId,
		title: string,
		options?: { onReset?: () => void; removable?: boolean }
	) => (
		<div className="flex items-center justify-between gap-1">
			<h3 className="text-ink-muted text-[10px] font-semibold uppercase">{title}</h3>
			<div className="flex items-center gap-1">
				{options?.onReset && (
					<button
						type="button"
						onClick={options.onReset}
						className="text-ink-faint hover:text-ink text-[10px]"
					>
						{t('reset')}
					</button>
				)}
				<button
					type="button"
					title={t('pinToCanvas')}
					aria-pressed={activeOpCard === mod}
					onClick={() => setActiveOpCard(activeOpCard === mod ? null : mod)}
					className={`rounded p-0.5 ${
						activeOpCard === mod
							? 'bg-accent-soft text-accent'
							: 'text-ink-faint hover:bg-hover hover:text-ink'
					}`}
				>
					<Pin className="h-3 w-3" aria-hidden="true" />
				</button>
				{options?.removable && (
					<button
						type="button"
						title={t('removeModule')}
						onClick={() => removeLayerModule(selectedLayer.id, mod)}
						className="text-ink-faint hover:text-danger rounded p-0.5"
					>
						<X className="h-3 w-3" aria-hidden="true" />
					</button>
				)}
			</div>
		</div>
	)

	return (
		<div className="space-y-2.5">
			{/* Layer Type Pill, 1-Click Quick Converts & Orthogonal Traits */}
			<div className="bg-surface border-border-subtle space-y-2 rounded border p-2 text-[11px]">
				<div className="flex items-center justify-between gap-1.5">
					<div className="flex min-w-0 items-center gap-1.5">
						<span className="bg-accent-soft border-accent/40 text-accent rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase">
							{layerTypeInfo.shortBadge}
						</span>
						<span className="truncate font-medium">{layerTypeInfo.label}</span>
					</div>
					<button
						type="button"
						disabled={selectedLayer.locked}
						onClick={() => openConvertLayerDialog(selectedLayer.id)}
						title="Convert layer type with Simple ($0) or Advanced / AI options"
						className="border-border-subtle bg-panel hover:bg-hover h-6 shrink-0 rounded border px-2 text-[10.5px] font-medium disabled:opacity-40"
					>
						Convert…
					</button>
				</div>

				{quickConverts.length > 0 && (
					<div className="flex flex-wrap gap-1">
						{quickConverts.map((act) => (
							<button
								key={act.target}
								type="button"
								disabled={selectedLayer.locked}
								title={act.label}
								onClick={() =>
									void convertLayerType(selectedLayer.id, {
										target: act.target,
										outputMode: 'replace'
									})
								}
								className="border-border-subtle bg-well hover:bg-hover h-5 rounded border px-1.5 text-[10px] disabled:opacity-40"
							>
								→ {act.shortLabel}
							</button>
						))}
					</div>
				)}

				<div className="border-border-subtle flex flex-wrap items-center gap-1 border-t pt-1.5">
					<div className="ds-segmented" role="group" aria-label="Texture sampling">
						<button
							type="button"
							aria-pressed={!isNearestSampling}
							title="Smooth bilinear sampling"
							onClick={() => setLayerSampling(selectedLayer.id, 'smooth')}
							className="ds-segmented-btn h-5 px-1.5 text-[9.5px]"
						>
							Smooth
						</button>
						<button
							type="button"
							aria-pressed={isNearestSampling}
							title="Pixel-crisp nearest-neighbor sampling"
							onClick={() => setLayerSampling(selectedLayer.id, 'nearest')}
							className="ds-segmented-btn h-5 px-1.5 text-[9.5px]"
						>
							Crisp
						</button>
					</div>
					<button
						type="button"
						aria-pressed={Boolean(selectedLayer.isAiGuide)}
						title="Non-exporting AI Sketch Guide"
						onClick={() => toggleLayerAiGuide(selectedLayer.id)}
						className={`h-5 rounded border px-1.5 text-[9.5px] ${
							selectedLayer.isAiGuide
								? 'bg-accent-soft border-accent text-accent font-medium'
								: 'border-border-subtle hover:bg-hover text-ink-muted'
						}`}
					>
						Guide
					</button>
					<button
						type="button"
						aria-pressed={Boolean(selectedLayer.clippedToBelow)}
						title="Clip to layer below"
						onClick={() => toggleLayerClip(selectedLayer.id)}
						className={`h-5 rounded border px-1.5 text-[9.5px] ${
							selectedLayer.clippedToBelow
								? 'bg-accent-soft border-accent text-accent font-medium'
								: 'border-border-subtle hover:bg-hover text-ink-muted'
						}`}
					>
						Clip
					</button>
					<button
						type="button"
						aria-pressed={Boolean(selectedLayer.alphaLock)}
						title="Lock transparent pixels"
						onClick={() => toggleLayerAlphaLock(selectedLayer.id)}
						className={`h-5 rounded border px-1.5 text-[9.5px] ${
							selectedLayer.alphaLock
								? 'bg-accent-soft border-accent text-accent font-medium'
								: 'border-border-subtle hover:bg-hover text-ink-muted'
						}`}
					>
						α Lock
					</button>
				</div>
			</div>

			{/* Core Transform */}
			<div>
				<h3 className="text-ink-muted mb-1.5 text-[10px] font-semibold uppercase">
					{t('transform')}
				</h3>
				<div className="grid grid-cols-2 gap-1.5 text-[11px]">
					<label className="bg-surface border-border-subtle flex items-center justify-between rounded border px-2 py-1">
						<span>X</span>
						<input
							type="number"
							value={Math.round(selectedLayer.x)}
							onChange={(e) => updateLayer(selectedLayer.id, { x: Number(e.target.value) })}
							className="font-mono-num w-14 bg-transparent text-right"
						/>
					</label>
					<label className="bg-surface border-border-subtle flex items-center justify-between rounded border px-2 py-1">
						<span>Y</span>
						<input
							type="number"
							value={Math.round(selectedLayer.y)}
							onChange={(e) => updateLayer(selectedLayer.id, { y: Number(e.target.value) })}
							className="font-mono-num w-14 bg-transparent text-right"
						/>
					</label>
					<label className="bg-surface border-border-subtle flex items-center justify-between rounded border px-2 py-1">
						<span>Scale</span>
						<input
							type="number"
							step={0.05}
							min={0.1}
							max={5}
							value={Number(selectedLayer.scaleX.toFixed(2))}
							onChange={(e) => {
								const v = Number(e.target.value)
								updateLayer(selectedLayer.id, { scaleX: v, scaleY: v })
							}}
							className="font-mono-num w-14 bg-transparent text-right"
						/>
					</label>
					<label className="bg-surface border-border-subtle flex items-center justify-between rounded border px-2 py-1">
						<span>Rot°</span>
						<input
							type="number"
							value={Math.round(selectedLayer.rotation)}
							onChange={(e) => updateLayer(selectedLayer.id, { rotation: Number(e.target.value) })}
							className="font-mono-num w-14 bg-transparent text-right"
						/>
					</label>
				</div>
			</div>

			{/* + Add Module Bar */}
			<div className="border-border-subtle border-t pt-2">
				<div className="flex items-center justify-between gap-2">
					<button
						type="button"
						aria-expanded={addMenuOpen}
						onClick={() => setAddMenuOpen(!addMenuOpen)}
						className="ds-btn ds-btn-secondary w-full justify-center gap-1 py-1 text-[11px] font-medium"
					>
						<Plus className="text-accent h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('addModule')}</span>
					</button>
				</div>
				{addMenuOpen && availableToAdd.length > 0 && (
					<div className="bg-elevated border-border-subtle mt-1.5 grid grid-cols-1 gap-1 rounded border p-1.5">
						{availableToAdd.map((m) => (
							<button
								key={m.id}
								type="button"
								onClick={() => {
									addLayerModule(selectedLayer.id, m.id)
									setAddMenuOpen(false)
								}}
								className="hover:bg-surface flex items-center justify-between rounded px-2 py-1 text-left text-[11px]"
							>
								<span>{m.label}</span>
								<Plus className="text-accent h-3 w-3" aria-hidden="true" />
							</button>
						))}
					</div>
				)}
			</div>

			{activeModules.length === 0 && (
				<p className="text-ink-muted bg-surface border-border-subtle rounded border border-dashed p-2.5 text-[11px] leading-relaxed">
					{t('noActiveModulesHint')}
				</p>
			)}

			{/* Parametric Vector Shape Module */}
			{activeModules.includes('shape') && selectedLayer.shapeSpec && (
				<div className={cardClass('shape')}>
					{renderHeader('shape', t('shapeParameters'))}
					<div className="grid grid-cols-2 gap-1.5 text-[11px]">
						<label className="col-span-2 flex items-center justify-between gap-2">
							<span className="text-ink-muted">{t('shapeKind')}</span>
							<select
								value={selectedLayer.shapeSpec.kind}
								onChange={(e) =>
									updateVectorShapeSpec(
										selectedLayer.id,
										{ kind: e.target.value as VectorShapeKind },
										true
									)
								}
								className="bg-elevated border-border-subtle rounded border px-1.5 py-0.5 text-[11px]"
							>
								<option value="rect">Rectangle</option>
								<option value="rounded-rect">Rounded Rect</option>
								<option value="ellipse">Ellipse</option>
								<option value="polygon">Polygon</option>
								<option value="star">Star</option>
								<option value="line">Line</option>
								<option value="arrow">Arrow</option>
							</select>
						</label>
						{selectedLayer.shapeSpec.kind === 'rounded-rect' && (
							<div className="col-span-2">
								<StudioSlider
									label={t('shapeCornerRadius')}
									value={selectedLayer.shapeSpec.cornerRadius ?? 24}
									defaultValue={24}
									min={0}
									max={120}
									step={1}
									decimals={0}
									unit="px"
									onChange={(v) => updateVectorShapeSpec(selectedLayer.id, { cornerRadius: v })}
									onCommit={() => commitHistory('Edit Shape', 'layer')}
									labelClassName="text-ink-muted w-16 truncate"
									readoutClassName="font-mono-num w-9 text-right"
								/>
							</div>
						)}
						{(selectedLayer.shapeSpec.kind === 'polygon' ||
							selectedLayer.shapeSpec.kind === 'star') && (
							<div className="col-span-2">
								<StudioSlider
									label={t('shapeSides')}
									value={
										selectedLayer.shapeSpec.sides ??
										(selectedLayer.shapeSpec.kind === 'star' ? 5 : 6)
									}
									defaultValue={selectedLayer.shapeSpec.kind === 'star' ? 5 : 6}
									min={3}
									max={12}
									step={1}
									decimals={0}
									onChange={(v) => updateVectorShapeSpec(selectedLayer.id, { sides: v }, true)}
									labelClassName="text-ink-muted w-20 truncate"
									readoutClassName="font-mono-num w-6 text-right"
								/>
							</div>
						)}
						<label className="flex items-center justify-between gap-1">
							<span className="text-ink-muted">{t('shapeFill')}</span>
							<input
								type="color"
								value={selectedLayer.shapeSpec.fillColor}
								onChange={(e) =>
									updateVectorShapeSpec(selectedLayer.id, { fillColor: e.target.value }, false)
								}
								onBlur={() => commitHistory('Edit Shape', 'layer')}
								className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
							/>
						</label>
						<label className="flex items-center justify-between gap-1">
							<span className="text-ink-muted">{t('shapeStroke')}</span>
							<input
								type="color"
								value={selectedLayer.shapeSpec.strokeColor}
								onChange={(e) =>
									updateVectorShapeSpec(selectedLayer.id, { strokeColor: e.target.value }, false)
								}
								onBlur={() => commitHistory('Edit Shape', 'layer')}
								className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
							/>
						</label>
						<label className="flex items-center gap-1.5">
							<input
								type="checkbox"
								checked={Boolean(selectedLayer.shapeSpec.useGradient)}
								onChange={(e) =>
									updateVectorShapeSpec(selectedLayer.id, { useGradient: e.target.checked }, true)
								}
							/>
							<span className="text-ink-muted">{t('shapeGradient')}</span>
						</label>
						{selectedLayer.shapeSpec.useGradient && (
							<label className="flex items-center justify-between gap-1">
								<span className="text-ink-muted">End</span>
								<input
									type="color"
									value={selectedLayer.shapeSpec.fillColor2 ?? '#e58e45'}
									onChange={(e) =>
										updateVectorShapeSpec(selectedLayer.id, { fillColor2: e.target.value }, false)
									}
									onBlur={() => commitHistory('Edit Shape', 'layer')}
									className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
								/>
							</label>
						)}
						<div className="col-span-2">
							<StudioSlider
								label={t('shapeStroke')}
								value={selectedLayer.shapeSpec.strokeWidth}
								defaultValue={2}
								min={0}
								max={24}
								step={1}
								decimals={0}
								unit="px"
								onChange={(v) => updateVectorShapeSpec(selectedLayer.id, { strokeWidth: v })}
								onCommit={() => commitHistory('Edit Shape', 'layer')}
								labelClassName="text-ink-muted w-16 truncate"
								readoutClassName="font-mono-num w-8 text-right"
							/>
						</div>
					</div>
				</div>
			)}

			{/* Live Procedural Vector Module (blob-creator) */}
			{activeModules.includes('procedural') && selectedLayer.proceduralSpec && (
				<div className={cardClass('procedural')}>
					{renderHeader('procedural', t('proceduralParameters'))}
					<ProceduralControls
						spec={selectedLayer.proceduralSpec}
						brandKit={activeDoc.brandKit}
						showGeneratorSelect
						compact
						onChange={(patch, commit) => updateProceduralLayerSpec(selectedLayer.id, patch, commit)}
					/>
					<div className="border-border-subtle flex flex-wrap gap-1.5 border-t pt-2">
						{getProceduralGenerator(selectedLayer.proceduralSpec.generatorId).supportsHeightMap && (
							<button
								type="button"
								title="Generate $0 instant 3D Normals & Depth maps from native heightmap"
								onClick={() => void generateProceduralRelightMaps(selectedLayer.id)}
								className="ds-btn ds-btn-secondary h-6 w-full justify-center gap-1 px-2 text-[10.5px]"
							>
								<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
								<span>$0 3D Relight Maps (Normals + Depth)</span>
							</button>
						)}
						<button
							type="button"
							onClick={() => void savePatternFromActiveLayer()}
							className="ds-btn ds-btn-secondary h-6 flex-1 justify-center gap-1 px-2 text-[10.5px]"
						>
							<Save className="h-3 w-3" aria-hidden="true" />
							<span>Save Motif</span>
						</button>
						<button
							type="button"
							onClick={() => addProceduralSetLayers(selectedLayer.proceduralSpec!, 4, 'balanced')}
							className="ds-btn ds-btn-secondary h-6 flex-1 justify-center gap-1 px-2 text-[10.5px]"
						>
							<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
							<span>4× Set</span>
						</button>
					</div>
				</div>
			)}

			{/* Live Pattern Fill Module */}
			{activeModules.includes('pattern') && selectedLayer.patternSpec && (
				<div className={cardClass('pattern')}>
					{renderHeader('pattern', t('patternParameters'))}
					<PatternControls
						spec={selectedLayer.patternSpec}
						swatches={allSwatches}
						compact
						onChange={(patch, commit) => updatePatternLayerSpec(selectedLayer.id, patch, commit)}
					/>
					<div className="border-border-subtle flex flex-wrap gap-1.5 border-t pt-2">
						{selectedLayer.patternSpec.proceduralSpec &&
							getProceduralGenerator(selectedLayer.patternSpec.proceduralSpec.generatorId)
								.supportsHeightMap && (
								<button
									type="button"
									title="Generate $0 instant tiled 3D Normals & Depth maps"
									onClick={() => void generateProceduralRelightMaps(selectedLayer.id)}
									className="ds-btn ds-btn-secondary h-6 w-full justify-center gap-1 px-2 text-[10.5px]"
								>
									<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
									<span>$0 3D Relight Maps (Tiled)</span>
								</button>
							)}
						<button
							type="button"
							onClick={() => setPatternDialogOpen(true)}
							className="ds-btn ds-btn-secondary h-6 flex-1 justify-center gap-1 px-2 text-[10.5px]"
						>
							<Grid className="h-3 w-3" aria-hidden="true" />
							<span>Studio…</span>
						</button>
						<button
							type="button"
							onClick={() => void rasterizeLayer(selectedLayer.id, true)}
							className="ds-btn ds-btn-secondary h-6 flex-1 justify-center px-2 text-[10.5px]"
						>
							{t('rasterizeLayer')}
						</button>
					</div>
				</div>
			)}

			{/* Live Gradient Fill Module */}
			{activeModules.includes('gradient') && selectedLayer.gradientSpec && (
				<div className={cardClass('gradient')}>
					{renderHeader('gradient', 'Gradient Fill')}
					<GradientControls layer={selectedLayer} />
				</div>
			)}

			{/* Non-Destructive Live Layer FX Module (Blur, Drop Shadow, Outer Glow, Stroke) */}
			{activeModules.includes('effects') && (
				<div className={cardClass('effects')}>
					{renderHeader('effects', 'Layer FX', {
						removable: true,
						onReset: () => updateLayerEffects(selectedLayer.id, undefined, true)
					})}
					<LayerFxControls layer={selectedLayer} />
				</div>
			)}

			{/* Live Text Module */}
			{activeModules.includes('text') &&
				selectedLayer.kind === 'text' &&
				selectedLayer.textStyle && (
					<div className={cardClass('text')}>
						{renderHeader('text', 'Live Text')}
						<textarea
							rows={2}
							value={selectedLayer.textStyle.text}
							onChange={(e) => updateTextStyle(selectedLayer.id, { text: e.target.value })}
							className="bg-elevated border-border-subtle w-full rounded border p-1.5 text-xs"
						/>
						<div className="grid grid-cols-2 gap-1.5">
							<select
								value={selectedLayer.textStyle.fontFamily}
								onChange={(e) =>
									updateTextStyle(selectedLayer.id, { fontFamily: e.target.value }, true)
								}
								className="bg-elevated border-border-subtle rounded border px-1.5 py-1 text-[11px]"
							>
								{['DM Serif Display', 'Libre Baskerville', 'Raleway', 'Source Code Pro'].map(
									(f) => (
										<option key={f} value={f}>
											{f}
										</option>
									)
								)}
							</select>
							<div className="flex items-center gap-1">
								<input
									type="number"
									min={12}
									max={400}
									value={selectedLayer.textStyle.fontSize}
									onChange={(e) =>
										updateTextStyle(selectedLayer.id, { fontSize: Number(e.target.value) })
									}
									className="bg-elevated border-border-subtle font-mono-num w-16 rounded border px-1.5 py-1 text-[11px]"
								/>
								<input
									type="color"
									value={selectedLayer.textStyle.color}
									onChange={(e) => updateTextStyle(selectedLayer.id, { color: e.target.value })}
									className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
								/>
							</div>
						</div>
					</div>
				)}

			{/* Tone & Exposure Module */}
			{activeModules.includes('tone') && (
				<div className={cardClass('tone')}>
					{renderHeader('tone', t('colorAdjustments'), {
						removable: true,
						onReset: () =>
							updateLayerAdjustments(
								selectedLayer.id,
								{
									exposure: DEFAULT_ADJUSTMENTS.exposure,
									contrast: DEFAULT_ADJUSTMENTS.contrast,
									saturation: DEFAULT_ADJUSTMENTS.saturation,
									temperature: DEFAULT_ADJUSTMENTS.temperature,
									tint: DEFAULT_ADJUSTMENTS.tint,
									vignette: DEFAULT_ADJUSTMENTS.vignette
								},
								true
							)
					})}
					{(
						[
							['exposure', -2, 2, 0.05],
							['contrast', -0.8, 1.2, 0.05],
							['saturation', -1, 1, 0.05],
							['temperature', -1, 1, 0.05],
							['tint', -1, 1, 0.05],
							['vignette', 0, 1, 0.05]
						] as const
					).map(([key, min, max, step]) => (
						<StudioSlider
							key={key}
							label={t(key)}
							value={selectedLayer.adjustments[key]}
							defaultValue={DEFAULT_ADJUSTMENTS[key]}
							min={min}
							max={max}
							step={step}
							onChange={(v) => updateLayerAdjustments(selectedLayer.id, { [key]: v })}
							onCommit={() => commitHistory('Color Adjust', 'layer')}
							labelClassName="text-ink-muted w-20 truncate"
							readoutClassName="font-mono-num w-9 text-right"
						/>
					))}
				</div>
			)}

			{/* Darkroom HDR Tone & Presence Module */}
			{activeModules.includes('darkroom') && (
				<div className={cardClass('darkroom')}>
					{renderHeader('darkroom', t('darkroomTitle'), {
						removable: true,
						onReset: () =>
							updateLayerAdjustments(
								selectedLayer.id,
								{
									highlights: 0,
									shadows: 0,
									whites: 0,
									blacks: 0,
									clarity: 0,
									dehaze: 0,
									curves: undefined
								},
								true
							)
					})}
					{(
						[
							['highlights', -1, 1, 0.05],
							['shadows', -1, 1, 0.05],
							['whites', -1, 1, 0.05],
							['blacks', -1, 1, 0.05],
							['clarity', -1, 1, 0.05],
							['dehaze', -1, 1, 0.05]
						] as const
					).map(([key, min, max, step]) => (
						<StudioSlider
							key={key}
							label={t(key)}
							value={selectedLayer.adjustments[key] ?? 0}
							defaultValue={0}
							min={min}
							max={max}
							step={step}
							onChange={(v) => updateLayerAdjustments(selectedLayer.id, { [key]: v })}
							onCommit={() => commitHistory('Darkroom HDR', 'layer')}
							labelClassName="text-ink-muted w-20 truncate"
							readoutClassName="font-mono-num w-9 text-right"
						/>
					))}
					<div className="border-border-subtle border-t pt-2">
						<ToneCurveEditor
							curves={selectedLayer.adjustments.curves}
							onChange={(nextCurves) =>
								updateLayerAdjustments(selectedLayer.id, { curves: nextCurves }, false)
							}
							onCommit={() => commitHistory('Tone Curve', 'layer')}
						/>
					</div>
				</div>
			)}

			{/* 3-Way Color Balance Wheels Module */}
			{activeModules.includes('wheels') && (
				<div className={cardClass('wheels')}>
					{renderHeader('wheels', t('colorWheelsTitle'), {
						removable: true,
						onReset: () =>
							updateLayerAdjustments(
								selectedLayer.id,
								{ shadowTint: [0, 0], midtoneTint: [0, 0], highlightTint: [0, 0] },
								true
							)
					})}
					<div className="grid grid-cols-3 gap-1 pt-0.5">
						<ColorWheelControl
							label={t('wheelShadows')}
							value={selectedLayer.adjustments.shadowTint ?? [0, 0]}
							onChange={(next) => updateLayerAdjustments(selectedLayer.id, { shadowTint: next })}
							onCommit={() => commitHistory('Color Wheels', 'layer')}
						/>
						<ColorWheelControl
							label={t('wheelMidtones')}
							value={selectedLayer.adjustments.midtoneTint ?? [0, 0]}
							onChange={(next) => updateLayerAdjustments(selectedLayer.id, { midtoneTint: next })}
							onCommit={() => commitHistory('Color Wheels', 'layer')}
						/>
						<ColorWheelControl
							label={t('wheelHighlights')}
							value={selectedLayer.adjustments.highlightTint ?? [0, 0]}
							onChange={(next) => updateLayerAdjustments(selectedLayer.id, { highlightTint: next })}
							onCommit={() => commitHistory('Color Wheels', 'layer')}
						/>
					</div>
				</div>
			)}

			{/* Print-FX & Film Finish Module */}
			{activeModules.includes('print-fx') && (
				<div className={cardClass('print-fx')}>
					{renderHeader('print-fx', t('printFxTitle'), {
						removable: true,
						onReset: resetPostFx
					})}
					{(
						[
							['filmGrain', 0, 1, 0.02],
							['bloom', 0, 1, 0.02],
							['chromaticAberration', 0, 1, 0.02],
							['halftone', 0, 1, 0.02],
							['halftoneScale', 4, 24, 1],
							['risograph', 0, 1, 0.02],
							['paperEmboss', 0, 1, 0.02]
						] as const
					).map(([key, min, max, step]) => {
						const curVal = (activeDoc.postFx ?? DEFAULT_POST_FX)[key]
						return (
							<StudioSlider
								key={key}
								label={t(key)}
								value={curVal}
								defaultValue={DEFAULT_POST_FX[key]}
								min={min}
								max={max}
								step={step}
								decimals={key === 'halftoneScale' ? 0 : 2}
								unit={key === 'halftoneScale' ? 'px' : ''}
								onChange={(v) => updatePostFx({ [key]: v })}
								onCommit={() => commitHistory('Print-FX Filter', 'relight')}
								labelClassName="text-ink-muted w-24 truncate"
								readoutClassName="font-mono-num w-9 text-right"
							/>
						)
					})}
				</div>
			)}

			{/* Mask Module */}
			{activeModules.includes('mask') && selectedLayer.maskDataUrl && (
				<div className={cardClass('mask')}>
					{renderHeader('mask', t('maskControls'), { removable: true })}
					<div className="ds-segmented grid w-full grid-cols-2">
						<button
							type="button"
							aria-pressed={selectedLayer.maskMode !== 'ai-edit'}
							onClick={() =>
								updateLayer(selectedLayer.id, { maskMode: 'opacity' }, true, 'Mask Mode')
							}
							className="ds-segmented-btn justify-center text-[10.5px]"
						>
							{t('maskModeOpacity')}
						</button>
						<button
							type="button"
							aria-pressed={selectedLayer.maskMode === 'ai-edit'}
							onClick={() =>
								updateLayer(selectedLayer.id, { maskMode: 'ai-edit' }, true, 'Mask Mode')
							}
							className="ds-segmented-btn justify-center text-[10.5px]"
						>
							{t('maskModeAi')}
						</button>
					</div>
					<StudioSlider
						label={t('maskDensity')}
						value={selectedLayer.maskDensity ?? 1}
						defaultValue={1}
						min={0}
						max={1}
						step={0.01}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={(v) => updateLayer(selectedLayer.id, { maskDensity: v })}
						onCommit={() => commitHistory('Mask Density', 'mask')}
						labelClassName="text-ink-muted w-16 truncate"
						readoutClassName="font-mono-num w-9 text-right"
					/>
					<StudioSlider
						label={t('feather')}
						value={selectedLayer.maskFeather}
						defaultValue={0}
						min={0}
						max={40}
						step={0.5}
						decimals={1}
						unit="px"
						onChange={(v) => updateLayer(selectedLayer.id, { maskFeather: v })}
						onCommit={() => commitHistory('Mask Feather', 'mask')}
						labelClassName="text-ink-muted w-16 truncate"
						readoutClassName="font-mono-num w-9 text-right"
					/>
					<div className="grid grid-cols-2 gap-1.5">
						<button
							type="button"
							onClick={() => invertLayerMask(selectedLayer.id)}
							title={`${t('invertMask')} (Ctrl+I)`}
							className="ds-btn ds-btn-secondary justify-center py-1 text-[10.5px]"
						>
							{t('invertMask')}
						</button>
						<button
							type="button"
							aria-pressed={Boolean(selectedLayer.maskDisabled)}
							onClick={() => toggleLayerMaskDisabled(selectedLayer.id)}
							title="Shift+Click mask thumbnail"
							className={`ds-btn ds-btn-secondary justify-center py-1 text-[10.5px] ${
								selectedLayer.maskDisabled ? 'border-danger text-danger' : ''
							}`}
						>
							{selectedLayer.maskDisabled ? t('enableMask') : t('disableMask')}
						</button>
						<button
							type="button"
							aria-pressed={maskRubylithOverlay}
							onClick={toggleMaskRubylithOverlay}
							title="Press \ to toggle Rubylith overlay"
							className={`ds-btn ds-btn-secondary justify-center py-1 text-[10.5px] ${
								maskRubylithOverlay ? 'border-accent bg-accent-soft text-accent' : ''
							}`}
						>
							Rubylith (\)
						</button>
						<button
							type="button"
							aria-pressed={viewChannel === 'mask'}
							onClick={() => toggleInspectChannel('mask', selectedLayer.id)}
							title="Alt+Click mask thumbnail"
							className={`ds-btn ds-btn-secondary justify-center py-1 text-[10.5px] ${
								viewChannel === 'mask' ? 'border-accent bg-accent-soft text-accent' : ''
							}`}
						>
							{t('soloMaskView')}
						</button>
					</div>
					<div className="grid grid-cols-3 gap-1">
						<button
							type="button"
							onClick={() => fillLayerMask(selectedLayer.id, 'white')}
							className="border-border-subtle hover:bg-hover rounded border py-1 text-[10px]"
						>
							Reveal All
						</button>
						<button
							type="button"
							onClick={() => fillLayerMask(selectedLayer.id, 'black')}
							className="border-border-subtle hover:bg-hover rounded border py-1 text-[10px]"
						>
							Hide All
						</button>
						<button
							type="button"
							onClick={() => void loadMaskAsSelection(selectedLayer.id)}
							title="Ctrl+Click mask thumbnail"
							className="border-border-subtle hover:bg-hover rounded border py-1 text-[10px]"
						>
							To Select
						</button>
					</div>
					<div className="flex gap-1.5 pt-0.5">
						{selectedLayer.maskMode !== 'ai-edit' && !selectedLayer.maskDisabled && (
							<button
								type="button"
								onClick={() => void applyLayerMask(selectedLayer.id)}
								className="ds-btn ds-btn-secondary flex-1 justify-center py-1 text-[10.5px]"
							>
								{t('applyMask')}
							</button>
						)}
						<button
							type="button"
							onClick={() => clearLayerMask(selectedLayer.id)}
							className="ds-btn ds-btn-secondary text-danger flex-1 justify-center py-1 text-[10.5px]"
						>
							{t('deleteMask')}
						</button>
					</div>
				</div>
			)}

			{/* Dense Perception & PBR Maps Module */}
			{activeModules.includes('perception') && (
				<div className={cardClass('perception')}>
					{renderHeader('perception', t('perceptionMaps'), { removable: true })}
					{viewChannel !== 'composite' && (
						<button
							type="button"
							onClick={() => setViewChannel('composite')}
							className="text-accent text-[10px] hover:underline"
						>
							{t('backToComposite')}
						</button>
					)}
					<div className="grid grid-cols-3 gap-1.5">
						{(
							[
								['normals', 'Normals', selectedLayer.perception.normalDataUrl],
								['depth', 'Depth', selectedLayer.perception.depthDataUrl],
								['segmentation', 'Seg', selectedLayer.perception.segmentationDataUrl]
							] as const
						).map(([kind, label, url]) => {
							const isViewing = viewChannel === kind
							const mapCost = formatUsd(
								estimateRequestCost({
									resolution: '1K',
									layerCount: 1,
									effort: 'minimal',
									webSearch: false,
									promptChars: 140
								})
							)
							return (
								<div
									key={kind}
									className={`bg-elevated flex flex-col rounded border p-1 ${
										isViewing ? 'border-accent ring-accent ring-1' : 'border-border-subtle'
									}`}
								>
									{url ? (
										<button
											type="button"
											onClick={() => toggleInspectChannel(kind, selectedLayer.id)}
											title={`${label} — ${isViewing ? t('backToComposite') : t('viewMap')}`}
											className="checker-bg group relative mb-1 flex h-12 w-full cursor-pointer items-center justify-center overflow-hidden rounded"
										>
											<img src={url} alt={label} className="h-full w-full object-cover" />
											{isViewing ? (
												<span className="bg-accent text-on-accent absolute top-0.5 right-0.5 rounded px-1 text-[8px] font-semibold uppercase">
													{t('viewing')}
												</span>
											) : (
												<span className="bg-panel/85 text-ink absolute inset-0 flex items-center justify-center gap-0.5 text-[10px] font-medium opacity-0 transition-opacity group-hover:opacity-100">
													<Eye className="h-3 w-3" aria-hidden="true" />
													<span>{t('viewMap')}</span>
												</span>
											)}
										</button>
									) : (
										<div className="checker-bg border-border-subtle mb-1 flex h-12 w-full items-center justify-center rounded border border-dashed">
											<span className="text-ink-faint text-[10px]">—</span>
										</div>
									)}
									<div className="text-ink-muted mb-1 truncate text-center text-[10px] font-medium">
										{label}
									</div>
									{url ? (
										<div className="flex items-center gap-0.5">
											<button
												type="button"
												onClick={() => toggleInspectChannel(kind, selectedLayer.id)}
												className={`flex-1 rounded py-0.5 text-[10px] font-medium ${
													isViewing ? 'bg-accent text-on-accent' : 'bg-surface hover:bg-hover'
												}`}
											>
												{isViewing ? t('viewing') : t('viewMap')}
											</button>
											<button
												type="button"
												disabled={Boolean(busyJob)}
												title={`${t('regenerateMap')} (~${mapCost})`}
												onClick={() =>
													void executeAiAction({
														action: kind,
														prompt: '',
														resolution: '1K',
														aspectRatio: activeDoc.aspectRatio,
														transparent: true,
														effort: 'minimal',
														webSearch: false,
														continueConversation: false,
														bytePreserveMask: false
													})
												}
												className="hover:bg-hover text-ink-muted rounded p-1 disabled:opacity-40"
											>
												<RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
											</button>
											<button
												type="button"
												title={t('clearMap')}
												onClick={() => clearPerceptionMap(selectedLayer.id, kind)}
												className="hover:bg-hover text-danger rounded p-1"
											>
												<X className="h-2.5 w-2.5" aria-hidden="true" />
											</button>
										</div>
									) : (
										<button
											type="button"
											disabled={Boolean(busyJob)}
											title={`${t('generateMap')} ${label} (~${mapCost})`}
											onClick={() =>
												void executeAiAction({
													action: kind,
													prompt: '',
													resolution: '1K',
													aspectRatio: activeDoc.aspectRatio,
													transparent: true,
													effort: 'minimal',
													webSearch: false,
													continueConversation: false,
													bytePreserveMask: false
												})
											}
											className="bg-amber-soft text-amber flex w-full items-center justify-center gap-0.5 rounded py-0.5 text-[10px] font-medium hover:opacity-90 disabled:opacity-40"
										>
											<Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
											<span>{t('generateMap')}</span>
										</button>
									)}
								</div>
							)
						})}
					</div>

					{/* Intrinsic PBR Material Maps + Full PBR Pack */}
					{selectedLayer.srcDataUrl && (
						<div className="border-border-subtle space-y-1.5 border-t pt-2">
							<div className="flex items-center justify-between gap-1">
								<h4 className="text-ink-muted text-[10px] font-semibold uppercase">
									{t('pbrMapsTitle')}
								</h4>
								<button
									type="button"
									disabled={Boolean(busyJob)}
									onClick={() => void generateFullPbrPack(selectedLayer.id, '1K')}
									className="ds-btn ds-btn-secondary h-5 px-1.5 text-[10px] disabled:opacity-40"
								>
									<Sparkles className="text-accent h-2.5 w-2.5" aria-hidden="true" />
									<span>{t('fullPbrPack')}</span>
								</button>
							</div>
							<div className="grid grid-cols-5 gap-1">
								{(
									[
										['albedo', 'Albedo', selectedLayer.perception.albedoDataUrl],
										['roughness', 'Rough', selectedLayer.perception.roughnessDataUrl],
										['metallic', 'Metal', selectedLayer.perception.metallicDataUrl],
										['ao', 'AO', selectedLayer.perception.aoDataUrl],
										['emissive', 'Emit', selectedLayer.perception.emissiveDataUrl]
									] as const
								).map(([kind, label, url]) => (
									<div key={kind} className="flex flex-col items-center gap-0.5">
										<button
											type="button"
											disabled={Boolean(busyJob)}
											title={url ? `${label} ready (click to regenerate)` : `Generate ${label} map`}
											onClick={() => void generatePbrMap(selectedLayer.id, kind, '1K')}
											className={`w-full rounded border px-1 py-1 text-center text-[9.5px] font-medium disabled:opacity-40 ${
												url
													? 'bg-accent-soft border-accent text-accent-ink'
													: 'bg-elevated border-border-subtle text-ink-muted hover:text-ink'
											}`}
										>
											{label}
										</button>
										{url && (
											<button
												type="button"
												title={t('clearMap')}
												onClick={() => clearPerceptionMap(selectedLayer.id, kind)}
												className="text-ink-faint hover:text-danger text-[9px]"
											>
												×
											</button>
										)}
									</div>
								))}
							</div>
						</div>
					)}
				</div>
			)}
		</div>
	)
}
