// Modular Layer Props Inspector Tab
// ---------------------------------
// Description: Flat hairline-divided studio inspector with a 1-line sticky type/action header,
// slim Traits + Quick-Transform bar, craft-first collapsible accordions (Shape/Path, Live Text,
// Procedural, Pattern, Gradient, Adjustment Looks, Layer FX, Tone, Darkroom HDR & Curves,
// 3-Way Wheels, Mask, 3D/PBR Maps, Canvas FX), and 1-click Pop-to-Canvas controls.

import {
	AlignCenter,
	AlignCenterHorizontal,
	AlignCenterVertical,
	AlignEndHorizontal,
	AlignEndVertical,
	AlignHorizontalSpaceAround,
	AlignLeft,
	AlignRight,
	AlignStartHorizontal,
	AlignStartVertical,
	AlignVerticalSpaceAround,
	Bold,
	Box,
	ChevronDown,
	ChevronRight,
	Eye,
	FolderOutput,
	FolderPlus,
	Grid,
	Italic,
	Pin,
	Plus,
	RefreshCw,
	Save,
	Sparkles,
	Unlink2,
	X
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { CURATED_DARKROOM_PRESETS } from '../../../lib/darkroomMath'
import { DEFAULT_ADJUSTMENTS, DEFAULT_POST_FX } from '../../../lib/demoProjects'
import { useT, useTr } from '../../../lib/i18n'
import { getLayerTypeInfo } from '../../../lib/layerClassification'
import {
	GRADIENT_MAP_RAMPS,
	hasAnyNonDefaultAdjustments,
	inferActiveLayerModules,
	LAYER_MODULE_CATALOG,
	PHOTO_FILTER_GELS
} from '../../../lib/layerModules'
import { normalizeSelectedIds } from '../../../lib/layerSelection'
import { computeLayerScaleInfo } from '../../../lib/layerScaleBake'
import { countSmartSourceInstances } from '../../../lib/smartContainer'
import { buildStarterProceduralSwatches } from '../../../lib/patternLibrary'
import { estimateRequestCost, formatUsd } from '../../../lib/pricing'
import { getProceduralGenerator } from '../../../lib/proceduralSvg'
import type { LayerModuleId, VectorShapeKind } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { ColorWheelControl } from '../ColorWheelControl'
import { PatternControls } from '../PatternControls'
import { ProceduralControls } from '../ProceduralControls'
import { LayerActionIcon } from '../StudioIcons'
import { StudioSlider } from '../StudioSlider'
import { EditorialLayerSection } from './EditorialLayerSection'
import { FilterStackControls } from './FilterStackControls'
import { VectorAppearanceSection } from './VectorAppearanceSection'
import { GradientControls } from './GradientControls'
import { LayerFxControls } from './LayerFxControls'
import { RawDevelopControls } from './RawDevelopControls'
import { ToneCurveEditor } from './ToneCurveEditor'

type SectionKey = LayerModuleId | 'transform'

export function LayerInspectorTab() {
	const tr = useTr()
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
	const bakeLayerScale = useStudioStore((s) => s.bakeLayerScale)
	const openConvertLayerDialog = useStudioStore((s) => s.openConvertLayerDialog)
	const extractAdjustmentsToLayer = useStudioStore((s) => s.extractAdjustmentsToLayer)
	const enterSmartContainer = useStudioStore((s) => s.enterSmartContainer)
	const unpackSmartContainer = useStudioStore((s) => s.unpackSmartContainer)
	const makeSmartInstanceIndependent = useStudioStore((s) => s.makeSmartInstanceIndependent)
	const setLayerSampling = useStudioStore((s) => s.setLayerSampling)
	const toggleLayerClip = useStudioStore((s) => s.toggleLayerClip)
	const toggleLayerAlphaLock = useStudioStore((s) => s.toggleLayerAlphaLock)
	const toggleLayerAiGuide = useStudioStore((s) => s.toggleLayerAiGuide)
	const flipLayer = useStudioStore((s) => s.flipLayer)
	const centerLayer = useStudioStore((s) => s.centerLayer)
	const fitLayerToCanvas = useStudioStore((s) => s.fitLayerToCanvas)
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
	const [draftW, setDraftW] = useState<string | null>(null)
	const [draftH, setDraftH] = useState<string | null>(null)

	useEffect(() => {
		setDraftW(null)
		setDraftH(null)
	}, [activeDoc.selectedLayerId])
	const [collapsed, setCollapsed] = useState<Partial<Record<SectionKey, boolean>>>({})

	const starterSwatches = useMemo(() => buildStarterProceduralSwatches(), [])
	const allSwatches = useMemo(
		() => [...customPatterns, ...starterSwatches],
		[customPatterns, starterSwatches]
	)

	// Automatically unfold a module when focused from timeline/layer actions
	useEffect(() => {
		if (!focusedLayerModule) return
		setCollapsed((prev) =>
			prev[focusedLayerModule] ? { ...prev, [focusedLayerModule]: false } : prev
		)
	}, [focusedLayerModule])

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)

	if (selectedIds.length > 1) {
		return (
			<div className="space-y-2 py-0.5 text-[11px]">
				<div className="flex items-center justify-between">
					<span className="text-ink-muted text-[10px] font-semibold uppercase">
						{t('multiSelectionTitle')}
					</span>
					<span className="font-mono-num text-accent text-[10px] font-semibold">
						{selectedIds.length} {tr('layers')}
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
		)
	}

	if (!selectedLayer) {
		return <p className="text-ink-muted py-1 text-[11px]">{tr('No layer selected.')}</p>
	}

	const activeModules = inferActiveLayerModules(selectedLayer, activeDoc.postFx)
	const availableToAdd = LAYER_MODULE_CATALOG.filter((m) => !activeModules.includes(m.id))
	const layerTypeInfo = getLayerTypeInfo(selectedLayer)
	const isAdjustmentLayer = selectedLayer.kind === 'adjustment'
	const canExtractAdj = !isAdjustmentLayer && hasAnyNonDefaultAdjustments(selectedLayer.adjustments)
	const isNearestSampling =
		selectedLayer.pixelSampling === 'nearest' ||
		(selectedLayer.pixelSampling !== 'smooth' && Boolean(selectedLayer.pixelSpec))
	const filterCount = selectedLayer.filters?.length ?? 0
	const perceptionMapFlags = [
		selectedLayer.perception.normalDataUrl ? 'N' : null,
		selectedLayer.perception.depthDataUrl ? 'D' : null,
		selectedLayer.perception.segmentationDataUrl ? 'S' : null,
		selectedLayer.perception.albedoDataUrl ? 'A' : null
	].filter(Boolean) as string[]
	const hasAnyPerceptionMap =
		perceptionMapFlags.length > 0 ||
		Boolean(
			selectedLayer.perception.roughnessDataUrl ||
			selectedLayer.perception.metallicDataUrl ||
			selectedLayer.perception.aoDataUrl ||
			selectedLayer.perception.emissiveDataUrl
		)

	const isOpen = (key: SectionKey) => {
		if (collapsed[key] !== undefined) return !collapsed[key]
		// Keep empty optional modules collapsed by default so Props never opens to empty boxes
		if (key === 'filters' && filterCount === 0) return false
		if (key === 'perception' && !hasAnyPerceptionMap) return false
		return true
	}
	const toggleSection = (key: SectionKey) =>
		setCollapsed((prev) => ({ ...prev, [key]: isOpen(key) }))

	const sectionClass = (mod?: LayerModuleId) =>
		`border-border-subtle border-t py-2 first:border-t-0 first:pt-0 ${
			mod && focusedLayerModule === mod ? 'bg-accent-soft/25 -mx-1 rounded px-1' : ''
		}`

	const renderModuleHeader = (
		mod: LayerModuleId,
		title: string,
		options?: {
			onReset?: () => void
			removable?: boolean
			badge?: string
			extraAction?: { label: string; title: string; onClick: () => void }
		}
	) => {
		const open = isOpen(mod)
		return (
			<div className="flex items-center justify-between gap-1">
				<button
					type="button"
					aria-expanded={open}
					onClick={() => toggleSection(mod)}
					className="text-ink-muted hover:text-ink flex min-w-0 flex-1 items-center gap-1 text-left text-[10px] font-semibold tracking-wide uppercase"
				>
					{open ? (
						<ChevronDown className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
					) : (
						<ChevronRight className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
					)}
					<span className="truncate">{title}</span>
					{options?.badge && (
						<span className="bg-well border-border-subtle text-ink-faint shrink-0 rounded border px-1 font-mono text-[8.5px] font-semibold uppercase">
							{options.badge}
						</span>
					)}
				</button>
				<div className="flex shrink-0 items-center gap-0.5">
					{options?.extraAction && (
						<button
							type="button"
							title={options.extraAction.title}
							onClick={options.extraAction.onClick}
							className="text-accent hover:bg-accent-soft rounded px-1 py-0.5 text-[9.5px] font-medium"
						>
							{options.extraAction.label}
						</button>
					)}
					{options?.onReset && (
						<button
							type="button"
							onClick={options.onReset}
							className="text-ink-faint hover:text-ink px-1 text-[9.5px]"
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
	}

	const traitPillClass = (active: boolean) =>
		`inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[9.5px] transition-colors ${
			active
				? 'bg-accent-soft border-transparent text-accent-ink font-medium'
				: 'border-border-subtle bg-well/60 hover:bg-hover text-ink-muted hover:text-ink'
		}`

	// Computed effective pixel size (W x H) for Transform inputs
	const effW = Math.max(1, Math.round(selectedLayer.width * Math.abs(selectedLayer.scaleX || 1)))
	const effH = Math.max(1, Math.round(selectedLayer.height * Math.abs(selectedLayer.scaleY || 1)))
	const scaleInfo = computeLayerScaleInfo(selectedLayer, Boolean(activeDoc.pixelArtMode))

	const handleWidthChange = (nextW: number) => {
		if (!Number.isFinite(nextW) || nextW < 1) return
		if (selectedLayer.storyFrame) {
			updateLayer(selectedLayer.id, {
				width: Math.max(48, Math.round(nextW)),
				scaleX: 1,
				scaleY: 1
			})
			return
		}
		const signX = (selectedLayer.scaleX || 1) < 0 ? -1 : 1
		const signY = (selectedLayer.scaleY || 1) < 0 ? -1 : 1
		const ratio = nextW / Math.max(1, selectedLayer.width)
		const clamped = Math.max(0.05, Math.min(20, ratio))
		updateLayer(selectedLayer.id, { scaleX: clamped * signX, scaleY: clamped * signY })
	}

	const handleHeightChange = (nextH: number) => {
		if (!Number.isFinite(nextH) || nextH < 1) return
		if (selectedLayer.storyFrame) {
			updateLayer(selectedLayer.id, {
				height: Math.max(36, Math.round(nextH)),
				scaleX: 1,
				scaleY: 1
			})
			return
		}
		const signX = (selectedLayer.scaleX || 1) < 0 ? -1 : 1
		const signY = (selectedLayer.scaleY || 1) < 0 ? -1 : 1
		const ratio = nextH / Math.max(1, selectedLayer.height)
		const clamped = Math.max(0.05, Math.min(20, ratio))
		updateLayer(selectedLayer.id, { scaleX: clamped * signX, scaleY: clamped * signY })
	}

	const hasPrimaryCraft = Boolean(
		(activeModules.includes('shape') && selectedLayer.shapeSpec) ||
		(activeModules.includes('procedural') && selectedLayer.proceduralSpec) ||
		(activeModules.includes('pattern') && selectedLayer.patternSpec) ||
		(activeModules.includes('gradient') && selectedLayer.gradientSpec) ||
		(activeModules.includes('text') && selectedLayer.kind === 'text' && selectedLayer.textStyle)
	)

	const transformSection = !isAdjustmentLayer ? (
		<div className={sectionClass()}>
			<div className="flex items-center justify-between gap-1">
				<button
					type="button"
					aria-expanded={isOpen('transform')}
					onClick={() => toggleSection('transform')}
					className="text-ink-muted hover:text-ink flex items-center gap-1 text-[10px] font-semibold tracking-wide uppercase"
				>
					{isOpen('transform') ? (
						<ChevronDown className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
					) : (
						<ChevronRight className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
					)}
					<span>{t('transform')}</span>
				</button>
				<div className="flex items-center gap-1">
					<button
						type="button"
						disabled={selectedLayer.locked}
						title={t('centerLayer')}
						onClick={() => centerLayer(selectedLayer.id)}
						className="text-ink-faint hover:text-ink inline-flex items-center gap-0.5 px-1 text-[9.5px] disabled:opacity-40"
					>
						<LayerActionIcon name="center" className="h-3 w-3" />
						<span>{tr('Center')}</span>
					</button>
					<button
						type="button"
						disabled={selectedLayer.locked}
						title={tr('Fit layer to canvas')}
						onClick={() => fitLayerToCanvas(selectedLayer.id)}
						className="text-ink-faint hover:text-ink inline-flex items-center gap-0.5 px-1 text-[9.5px] disabled:opacity-40"
					>
						<LayerActionIcon name="fit" className="h-3 w-3" />
						<span>{tr('Fit')}</span>
					</button>
				</div>
			</div>
			{isOpen('transform') && (
				<>
					<div className="mt-1.5 grid grid-cols-3 gap-1">
						<label htmlFor="props-x" className="ds-num-field">
							<span className="text-ink-faint shrink-0 text-[9.5px]">X</span>
							<input
								id="props-x"
								name="layerX"
								type="number"
								disabled={selectedLayer.locked}
								value={Math.round(selectedLayer.x)}
								onChange={(e) => updateLayer(selectedLayer.id, { x: Number(e.target.value) })}
								onBlur={() => commitHistory('Move Layer', 'layer')}
								className="ds-num-input"
							/>
						</label>
						<label htmlFor="props-y" className="ds-num-field">
							<span className="text-ink-faint shrink-0 text-[9.5px]">Y</span>
							<input
								id="props-y"
								name="layerY"
								type="number"
								disabled={selectedLayer.locked}
								value={Math.round(selectedLayer.y)}
								onChange={(e) => updateLayer(selectedLayer.id, { y: Number(e.target.value) })}
								onBlur={() => commitHistory('Move Layer', 'layer')}
								className="ds-num-input"
							/>
						</label>
						<label htmlFor="props-rot" title={tr('Rotation (degrees)')} className="ds-num-field">
							<span className="text-ink-faint shrink-0 text-[9.5px]">∠</span>
							<input
								id="props-rot"
								name="layerRot"
								type="number"
								disabled={selectedLayer.locked}
								value={Math.round(selectedLayer.rotation)}
								onChange={(e) =>
									updateLayer(selectedLayer.id, { rotation: Number(e.target.value) })
								}
								onBlur={() => commitHistory('Rotate Layer', 'layer')}
								className="ds-num-input"
							/>
						</label>
						<label htmlFor="props-w" title={tr('Effective pixel width')} className="ds-num-field">
							<span className="text-ink-faint shrink-0 text-[9.5px]">W</span>
							<input
								id="props-w"
								name="layerW"
								type="number"
								min={1}
								disabled={selectedLayer.locked}
								value={draftW ?? String(effW)}
								onFocus={() => setDraftW(String(effW))}
								onChange={(e) => setDraftW(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === 'Enter') {
										const parsed = Number(draftW ?? effW)
										if (Number.isFinite(parsed) && parsed >= 1) {
											handleWidthChange(parsed)
											commitHistory('Resize Layer', 'layer')
										}
										setDraftW(null)
										e.currentTarget.blur()
									} else if (e.key === 'Escape') {
										setDraftW(null)
										e.currentTarget.blur()
									}
								}}
								onBlur={() => {
									if (draftW !== null) {
										const parsed = Number(draftW)
										if (Number.isFinite(parsed) && parsed >= 1 && Math.round(parsed) !== effW) {
											handleWidthChange(parsed)
											commitHistory('Resize Layer', 'layer')
										}
										setDraftW(null)
									}
								}}
								className="ds-num-input"
							/>
						</label>
						<label htmlFor="props-h" title={tr('Effective pixel height')} className="ds-num-field">
							<span className="text-ink-faint shrink-0 text-[9.5px]">H</span>
							<input
								id="props-h"
								name="layerH"
								type="number"
								min={1}
								disabled={selectedLayer.locked}
								value={draftH ?? String(effH)}
								onFocus={() => setDraftH(String(effH))}
								onChange={(e) => setDraftH(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === 'Enter') {
										const parsed = Number(draftH ?? effH)
										if (Number.isFinite(parsed) && parsed >= 1) {
											handleHeightChange(parsed)
											commitHistory('Resize Layer', 'layer')
										}
										setDraftH(null)
										e.currentTarget.blur()
									} else if (e.key === 'Escape') {
										setDraftH(null)
										e.currentTarget.blur()
									}
								}}
								onBlur={() => {
									if (draftH !== null) {
										const parsed = Number(draftH)
										if (Number.isFinite(parsed) && parsed >= 1 && Math.round(parsed) !== effH) {
											handleHeightChange(parsed)
											commitHistory('Resize Layer', 'layer')
										}
										setDraftH(null)
									}
								}}
								className="ds-num-input"
							/>
						</label>
						<label
							htmlFor="props-scale"
							title={tr('Uniform scale multiplier')}
							className="ds-num-field"
						>
							<span className="text-ink-faint shrink-0 text-[9.5px]">S</span>
							<input
								id="props-scale"
								name="layerScale"
								type="number"
								step={0.05}
								min={0.05}
								max={20}
								disabled={selectedLayer.locked}
								value={Number(Math.abs(selectedLayer.scaleX || 1).toFixed(2))}
								onChange={(e) => {
									const v = Math.max(0.05, Number(e.target.value))
									const sx = (selectedLayer.scaleX || 1) < 0 ? -v : v
									const sy = (selectedLayer.scaleY || 1) < 0 ? -v : v
									updateLayer(selectedLayer.id, { scaleX: sx, scaleY: sy })
								}}
								onBlur={() => commitHistory('Scale Layer', 'layer')}
								className="ds-num-input"
							/>
						</label>
					</div>
					{selectedLayer.kind === 'raster' && scaleInfo.isScaled && (
						<div className="mt-1.5 flex items-center justify-between gap-1.5">
							<span
								className={`min-w-0 truncate font-mono text-[9.5px] ${
									scaleInfo.isUpscaled && !scaleInfo.isPixelArt ? 'text-accent' : 'text-ink-faint'
								}`}
								title={`Native buffer ${scaleInfo.nativeW}×${scaleInfo.nativeH}px · Displayed ${scaleInfo.effW}×${scaleInfo.effH}px`}
							>
								{scaleInfo.nativeW}×{scaleInfo.nativeH} · ×{scaleInfo.maxScale.toFixed(1)}
							</span>
							{scaleInfo.canBake && (
								<button
									type="button"
									disabled={selectedLayer.locked}
									title={`Resample layer buffer to ${scaleInfo.targetW}×${scaleInfo.targetH}px`}
									onClick={() => void bakeLayerScale(selectedLayer.id, true)}
									className="border-border-subtle bg-well/70 hover:bg-hover text-ink-muted hover:text-ink h-5 shrink-0 rounded border px-1.5 font-mono text-[9.5px] transition-colors disabled:opacity-40"
								>
									{tr('Bake')} {scaleInfo.targetW}×{scaleInfo.targetH}
								</button>
							)}
						</div>
					)}
				</>
			)}
		</div>
	) : null

	const isPathShape = selectedLayer.shapeSpec?.kind === 'path'
	const isPathOnly = Boolean(
		isPathShape &&
		selectedLayer.shapeSpec &&
		(selectedLayer.shapeSpec.fillOpacity ?? 1) <= 0.001 &&
		selectedLayer.shapeSpec.strokeWidth <= 0
	)

	const primaryCraftSections = (
		<>
			{/* M2 Editorial: Story Frame, Picture Frame & Text Wrap Controls */}
			<EditorialLayerSection doc={activeDoc} layer={selectedLayer} />

			{/* Camera RAW Linear Develop Module */}
			{activeModules.includes('raw') && selectedLayer.rawSpec && (
				<div className={sectionClass('raw')}>
					{renderModuleHeader('raw', `RAW Develop · ${selectedLayer.rawSpec.format}`)}
					{isOpen('raw') && (
						<div className="mt-1.5">
							<RawDevelopControls layer={selectedLayer} />
						</div>
					)}
				</div>
			)}

			{/* Vector Shape or Cubic Bézier Path Module */}
			{activeModules.includes('shape') && selectedLayer.shapeSpec && (
				<div className={sectionClass('shape')}>
					{renderModuleHeader('shape', isPathShape ? 'Vector Path' : t('shapeParameters'))}
					{isOpen('shape') && (
						<div className="mt-1.5 grid grid-cols-2 gap-1.5 text-[11px]">
							{!isPathShape ? (
								<label
									htmlFor="props-shape-kind"
									className="col-span-2 flex items-center justify-between gap-2"
								>
									<span className="text-ink-muted">{t('shapeKind')}</span>
									<select
										id="props-shape-kind"
										name="shapeKind"
										value={selectedLayer.shapeSpec.kind}
										onChange={(e) =>
											updateVectorShapeSpec(
												selectedLayer.id,
												{ kind: e.target.value as VectorShapeKind },
												true
											)
										}
										className="bg-well border-border-subtle h-6 rounded border px-1.5 text-[10.5px]"
									>
										<option value="rect">{tr('Rectangle')}</option>
										<option value="rounded-rect">{tr('Rounded Rect')}</option>
										<option value="ellipse">{tr('Ellipse')}</option>
										<option value="polygon">{tr('Polygon')}</option>
										<option value="star">{tr('Star')}</option>
										<option value="line">{tr('Line')}</option>
										<option value="arrow">{tr('Arrow')}</option>
									</select>
								</label>
							) : (
								<div className="col-span-2 flex items-center justify-between gap-2">
									<span className="text-ink-muted">{tr('Appearance')}</span>
									<div className="ds-segmented">
										<button
											type="button"
											aria-pressed={!isPathOnly}
											onClick={() =>
												updateVectorShapeSpec(
													selectedLayer.id,
													{
														fillOpacity: 1,
														strokeWidth:
															selectedLayer.shapeSpec!.strokeWidth > 0
																? selectedLayer.shapeSpec!.strokeWidth
																: 0
													},
													true
												)
											}
											className="ds-segmented-btn h-5 px-2 text-[10px]"
										>
											{tr('Shape')}
										</button>
										<button
											type="button"
											aria-pressed={isPathOnly}
											title={tr('Clear fill & stroke (Tracé work path only)')}
											onClick={() =>
												updateVectorShapeSpec(
													selectedLayer.id,
													{ fillOpacity: 0, strokeWidth: 0 },
													true
												)
											}
											className="ds-segmented-btn h-5 px-2 text-[10px]"
										>
											{tr('Tracé')}
										</button>
									</div>
								</div>
							)}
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
							<label htmlFor="props-shape-fill" className="flex items-center justify-between gap-1">
								<span className="text-ink-muted">{t('shapeFill')}</span>
								<input
									id="props-shape-fill"
									name="shapeFillColor"
									type="color"
									value={
										selectedLayer.shapeSpec.fillColor === 'none'
											? '#c4681e'
											: selectedLayer.shapeSpec.fillColor
									}
									onChange={(e) =>
										updateVectorShapeSpec(
											selectedLayer.id,
											{
												fillColor: e.target.value,
												fillOpacity:
													(selectedLayer.shapeSpec!.fillOpacity ?? 1) <= 0.001
														? 1
														: selectedLayer.shapeSpec!.fillOpacity
											},
											false
										)
									}
									onBlur={() => commitHistory('Edit Shape', 'layer')}
									className="h-5 w-7 cursor-pointer rounded border-0 bg-transparent"
								/>
							</label>
							<label
								htmlFor="props-shape-stroke"
								className="flex items-center justify-between gap-1"
							>
								<span className="text-ink-muted">{t('shapeStroke')}</span>
								<input
									id="props-shape-stroke"
									name="shapeStrokeColor"
									type="color"
									value={
										selectedLayer.shapeSpec.strokeColor === 'none'
											? '#201815'
											: selectedLayer.shapeSpec.strokeColor
									}
									onChange={(e) =>
										updateVectorShapeSpec(selectedLayer.id, { strokeColor: e.target.value }, false)
									}
									onBlur={() => commitHistory('Edit Shape', 'layer')}
									className="h-5 w-7 cursor-pointer rounded border-0 bg-transparent"
								/>
							</label>
							{isPathShape && (
								<div className="col-span-2">
									<StudioSlider
										label="Fill Opacity"
										value={selectedLayer.shapeSpec.fillOpacity ?? 1}
										defaultValue={1}
										min={0}
										max={1}
										step={0.05}
										displayScale={100}
										decimals={0}
										unit="%"
										onChange={(v) => updateVectorShapeSpec(selectedLayer.id, { fillOpacity: v })}
										onCommit={() => commitHistory('Edit Path Fill', 'layer')}
										labelClassName="text-ink-muted w-16 truncate"
										readoutClassName="font-mono-num w-9 text-right"
									/>
								</div>
							)}
							{!isPathShape && (
								<>
									<label
										htmlFor="props-shape-grad"
										className="flex cursor-pointer items-center gap-1.5"
									>
										<input
											id="props-shape-grad"
											name="shapeUseGradient"
											type="checkbox"
											checked={Boolean(selectedLayer.shapeSpec.useGradient)}
											onChange={(e) =>
												updateVectorShapeSpec(
													selectedLayer.id,
													{ useGradient: e.target.checked },
													true
												)
											}
											className="accent-accent"
										/>
										<span className="text-ink-muted">{t('shapeGradient')}</span>
									</label>
									{selectedLayer.shapeSpec.useGradient && (
										<label
											htmlFor="props-shape-fill2"
											className="flex items-center justify-between gap-1"
										>
											<span className="text-ink-muted">{tr('End')}</span>
											<input
												id="props-shape-fill2"
												name="shapeFillColor2"
												type="color"
												value={selectedLayer.shapeSpec.fillColor2 ?? '#e58e45'}
												onChange={(e) =>
													updateVectorShapeSpec(
														selectedLayer.id,
														{ fillColor2: e.target.value },
														false
													)
												}
												onBlur={() => commitHistory('Edit Shape', 'layer')}
												className="h-5 w-7 cursor-pointer rounded border-0 bg-transparent"
											/>
										</label>
									)}
								</>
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
					)}
				</div>
			)}

			{/* Phase 3 Illustrator-Class Appearance Stack, Live Vector Effects & Graphic Styles */}
			{(selectedLayer.shapeSpec || selectedLayer.vectorScene) && (
				<VectorAppearanceSection layer={selectedLayer} />
			)}

			{/* Live Procedural Vector Module (blob-creator) */}
			{activeModules.includes('procedural') && selectedLayer.proceduralSpec && (
				<div className={sectionClass('procedural')}>
					{renderModuleHeader('procedural', t('proceduralParameters'))}
					{isOpen('procedural') && (
						<div className="mt-1.5 space-y-2">
							<ProceduralControls
								spec={selectedLayer.proceduralSpec}
								brandKit={activeDoc.brandKit}
								showGeneratorSelect
								compact
								onChange={(patch, commit) =>
									updateProceduralLayerSpec(selectedLayer.id, patch, commit)
								}
							/>
							<div className="border-border-subtle flex flex-wrap gap-1 border-t pt-1.5">
								{getProceduralGenerator(selectedLayer.proceduralSpec.generatorId)
									.supportsHeightMap && (
									<button
										type="button"
										title={tr('Generate $0 instant 3D Normals & Depth maps from native heightmap')}
										onClick={() => void generateProceduralRelightMaps(selectedLayer.id)}
										className="ds-btn ds-btn-secondary h-6 w-full justify-center gap-1 px-2 text-[10px]"
									>
										<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
										<span>{tr('$0 3D Normals + Depth')}</span>
									</button>
								)}
								<button
									type="button"
									onClick={() => void savePatternFromActiveLayer()}
									className="ds-btn ds-btn-secondary h-6 flex-1 justify-center gap-1 px-2 text-[10px]"
								>
									<Save className="h-3 w-3" aria-hidden="true" />
									<span>{tr('Save Motif')}</span>
								</button>
								<button
									type="button"
									onClick={() =>
										addProceduralSetLayers(selectedLayer.proceduralSpec!, 4, 'balanced')
									}
									className="ds-btn ds-btn-secondary h-6 flex-1 justify-center gap-1 px-2 text-[10px]"
								>
									<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
									<span>{tr('4× Set')}</span>
								</button>
							</div>
						</div>
					)}
				</div>
			)}

			{/* Live Pattern Fill Module */}
			{activeModules.includes('pattern') && selectedLayer.patternSpec && (
				<div className={sectionClass('pattern')}>
					{renderModuleHeader('pattern', t('patternParameters'))}
					{isOpen('pattern') && (
						<div className="mt-1.5 space-y-2">
							<PatternControls
								spec={selectedLayer.patternSpec}
								swatches={allSwatches}
								compact
								onChange={(patch, commit) =>
									updatePatternLayerSpec(selectedLayer.id, patch, commit)
								}
							/>
							<div className="border-border-subtle flex flex-wrap gap-1 border-t pt-1.5">
								{selectedLayer.patternSpec.proceduralSpec &&
									getProceduralGenerator(selectedLayer.patternSpec.proceduralSpec.generatorId)
										.supportsHeightMap && (
										<button
											type="button"
											title={tr('Generate $0 instant tiled 3D Normals & Depth maps')}
											onClick={() => void generateProceduralRelightMaps(selectedLayer.id)}
											className="ds-btn ds-btn-secondary h-6 w-full justify-center gap-1 px-2 text-[10px]"
										>
											<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
											<span>{tr('$0 3D Maps (Tiled)')}</span>
										</button>
									)}
								<button
									type="button"
									onClick={() => setPatternDialogOpen(true)}
									className="ds-btn ds-btn-secondary h-6 flex-1 justify-center gap-1 px-2 text-[10px]"
								>
									<Grid className="h-3 w-3" aria-hidden="true" />
									<span>{tr('Studio…')}</span>
								</button>
								<button
									type="button"
									onClick={() => void rasterizeLayer(selectedLayer.id, true)}
									className="ds-btn ds-btn-secondary h-6 flex-1 justify-center px-2 text-[10px]"
								>
									{t('rasterizeLayer')}
								</button>
							</div>
						</div>
					)}
				</div>
			)}

			{/* Live Gradient Fill Module */}
			{activeModules.includes('gradient') && selectedLayer.gradientSpec && (
				<div className={sectionClass('gradient')}>
					{renderModuleHeader('gradient', 'Gradient Fill')}
					{isOpen('gradient') && (
						<div className="mt-1.5">
							<GradientControls layer={selectedLayer} />
						</div>
					)}
				</div>
			)}

			{/* Live Text Module (with Bold, Italic, Align, Tracking, Line Height) */}
			{activeModules.includes('text') &&
				selectedLayer.kind === 'text' &&
				selectedLayer.textStyle && (
					<div className={sectionClass('text')}>
						{renderModuleHeader('text', 'Typography')}
						{isOpen('text') && (
							<div className="mt-1.5 space-y-1.5">
								<textarea
									id="props-text-content"
									name="textContent"
									aria-label={tr('Text content')}
									rows={2}
									value={selectedLayer.textStyle.text}
									onChange={(e) => updateTextStyle(selectedLayer.id, { text: e.target.value })}
									onBlur={() => commitHistory('Edit Text', 'text')}
									className="bg-well border-border-subtle w-full rounded border px-2 py-1 text-xs outline-none"
								/>
								<div className="flex items-center gap-1">
									<select
										id="props-text-font"
										name="textFontFamily"
										aria-label={tr('Font family')}
										value={selectedLayer.textStyle.fontFamily}
										onChange={(e) =>
											updateTextStyle(selectedLayer.id, { fontFamily: e.target.value }, true)
										}
										className="bg-well border-border-subtle h-6 min-w-0 flex-1 rounded border px-1.5 text-[10.5px]"
									>
										{['DM Serif Display', 'Libre Baskerville', 'Raleway', 'Source Code Pro'].map(
											(f) => (
												<option key={f} value={f}>
													{f}
												</option>
											)
										)}
									</select>
									<div className="ds-num-field w-12 shrink-0">
										<input
											id="props-text-size"
											name="textFontSize"
											aria-label={tr('Font size')}
											type="number"
											min={8}
											max={400}
											value={selectedLayer.textStyle.fontSize}
											onChange={(e) =>
												updateTextStyle(selectedLayer.id, { fontSize: Number(e.target.value) })
											}
											onBlur={() => commitHistory('Edit Text', 'text')}
											className="ds-num-input"
										/>
									</div>
									<input
										id="props-text-color"
										name="textColor"
										aria-label={tr('Text color')}
										type="color"
										value={selectedLayer.textStyle.color}
										onChange={(e) => updateTextStyle(selectedLayer.id, { color: e.target.value })}
										onBlur={() => commitHistory('Edit Text', 'text')}
										className="h-6 w-6 shrink-0 cursor-pointer rounded border-0 bg-transparent"
									/>
								</div>
								<div className="flex items-center justify-between gap-1">
									<div className="flex items-center gap-0.5">
										<button
											type="button"
											aria-pressed={selectedLayer.textStyle.fontWeight >= 600}
											title={tr('Bold')}
											onClick={() =>
												updateTextStyle(
													selectedLayer.id,
													{ fontWeight: selectedLayer.textStyle!.fontWeight >= 600 ? 400 : 700 },
													true
												)
											}
											className={traitPillClass(selectedLayer.textStyle.fontWeight >= 600)}
										>
											<Bold className="h-3 w-3" aria-hidden="true" />
										</button>
										<button
											type="button"
											aria-pressed={selectedLayer.textStyle.italic}
											title={tr('Italic')}
											onClick={() =>
												updateTextStyle(
													selectedLayer.id,
													{ italic: !selectedLayer.textStyle!.italic },
													true
												)
											}
											className={traitPillClass(selectedLayer.textStyle.italic)}
										>
											<Italic className="h-3 w-3" aria-hidden="true" />
										</button>
									</div>
									<div className="ds-segmented" role="group" aria-label={tr('Text alignment')}>
										{(
											[
												['left', AlignLeft],
												['center', AlignCenter],
												['right', AlignRight]
											] as const
										).map(([al, Icon]) => (
											<button
												key={al}
												type="button"
												aria-pressed={selectedLayer.textStyle!.align === al}
												title={`Align ${al}`}
												onClick={() => updateTextStyle(selectedLayer.id, { align: al }, true)}
												className="ds-segmented-btn h-5 px-1.5"
											>
												<Icon className="h-3 w-3" aria-hidden="true" />
											</button>
										))}
									</div>
								</div>
								<StudioSlider
									label="Tracking"
									value={selectedLayer.textStyle.letterSpacing}
									defaultValue={0}
									min={-4}
									max={24}
									step={0.5}
									decimals={1}
									unit="px"
									onChange={(v) => updateTextStyle(selectedLayer.id, { letterSpacing: v })}
									onCommit={() => commitHistory('Edit Text', 'text')}
									labelClassName="text-ink-muted w-16 truncate"
									readoutClassName="font-mono-num w-9 text-right"
								/>
								<StudioSlider
									label="Leading"
									value={selectedLayer.textStyle.lineHeight}
									defaultValue={1.2}
									min={0.8}
									max={2.4}
									step={0.05}
									decimals={2}
									onChange={(v) => updateTextStyle(selectedLayer.id, { lineHeight: v })}
									onCommit={() => commitHistory('Edit Text', 'text')}
									labelClassName="text-ink-muted w-16 truncate"
									readoutClassName="font-mono-num w-9 text-right"
								/>
							</div>
						)}
					</div>
				)}
		</>
	)

	return (
		<div className="space-y-0 text-[11px]">
			{/* Section 0: Compact 2-line Layer Header, Traits, Quick Flip/Rotate & Inline "+ Add" Module Picker */}
			<div className="space-y-1.5 pb-2">
				<div className="flex items-center justify-between gap-1">
					<div className="flex min-w-0 items-center gap-1.5">
						<span className="bg-accent-soft text-accent shrink-0 rounded border border-transparent px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase">
							{layerTypeInfo.shortBadge}
						</span>
						<span className="truncate text-[11px] font-medium">{layerTypeInfo.label}</span>
					</div>
					<div className="flex shrink-0 items-center gap-1">
						{canExtractAdj && (
							<button
								type="button"
								disabled={selectedLayer.locked}
								onClick={() => extractAdjustmentsToLayer(selectedLayer.id)}
								title={tr('Extract inline color adjustments to a clipped Adjustment Layer')}
								className="bg-accent-soft text-accent hover:bg-accent/20 inline-flex h-6 items-center gap-1 rounded border border-transparent px-1.5 text-[10px] font-medium disabled:opacity-40"
							>
								<LayerActionIcon name="extract-adj" active className="h-3 w-3" />
								<span>{tr('ADJ')}</span>
							</button>
						)}
						{!isAdjustmentLayer && (
							<button
								type="button"
								disabled={selectedLayer.locked}
								onClick={() => openConvertLayerDialog(selectedLayer.id)}
								title={tr('Convert layer type or open Image Trace Studio')}
								className="border-border-subtle bg-well hover:bg-hover inline-flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] font-medium disabled:opacity-40"
							>
								<LayerActionIcon name="convert" className="h-3 w-3" />
								<span>{tr('Convert…')}</span>
							</button>
						)}
						{availableToAdd.length > 0 && (
							<button
								type="button"
								aria-expanded={addMenuOpen}
								title={t('addModule')}
								onClick={() => setAddMenuOpen((o) => !o)}
								className={`flex h-6 items-center gap-0.5 rounded border px-1.5 text-[10px] font-medium transition-colors ${
									addMenuOpen
										? 'bg-accent-soft text-accent-ink border-transparent'
										: 'border-border-subtle bg-well hover:bg-hover text-ink'
								}`}
							>
								<Plus className="text-accent h-3 w-3" aria-hidden="true" />
								<span>{tr('Add')}</span>
							</button>
						)}
					</div>
				</div>

				{/* Compact Traits + Quick Flip/Rotate Bar */}
				<div className="flex items-center justify-between gap-1">
					<div className="flex flex-wrap items-center gap-1">
						{!isAdjustmentLayer && (
							<button
								type="button"
								aria-pressed={isNearestSampling}
								title={tr('Pixel-Crisp nearest-neighbor sampling')}
								onClick={() =>
									setLayerSampling(selectedLayer.id, isNearestSampling ? 'smooth' : 'nearest')
								}
								className={traitPillClass(isNearestSampling)}
							>
								<LayerActionIcon name="crisp" active={isNearestSampling} className="h-3 w-3" />
								<span>{tr('Crisp')}</span>
							</button>
						)}
						<button
							type="button"
							aria-pressed={Boolean(selectedLayer.clippedToBelow)}
							title={tr('Clip to layer below')}
							onClick={() => toggleLayerClip(selectedLayer.id)}
							className={traitPillClass(Boolean(selectedLayer.clippedToBelow))}
						>
							<LayerActionIcon
								name="clip"
								active={Boolean(selectedLayer.clippedToBelow)}
								className="h-3 w-3"
							/>
							<span>{tr('Clip')}</span>
						</button>
						{!isAdjustmentLayer && (
							<button
								type="button"
								aria-pressed={Boolean(selectedLayer.alphaLock)}
								title={tr('Alpha Lock (lock transparent pixels)')}
								aria-label={tr('Alpha Lock')}
								onClick={() => toggleLayerAlphaLock(selectedLayer.id)}
								className={traitPillClass(Boolean(selectedLayer.alphaLock))}
							>
								<LayerActionIcon
									name="alpha-lock"
									active={Boolean(selectedLayer.alphaLock)}
									className="h-3 w-3"
								/>
							</button>
						)}
						<button
							type="button"
							aria-pressed={Boolean(selectedLayer.isAiGuide)}
							title={tr('Non-exporting AI Sketch Guide')}
							onClick={() => toggleLayerAiGuide(selectedLayer.id)}
							className={traitPillClass(Boolean(selectedLayer.isAiGuide))}
						>
							<LayerActionIcon
								name="guide"
								active={Boolean(selectedLayer.isAiGuide)}
								className="h-3 w-3"
							/>
							<span>{tr('Guide')}</span>
						</button>
					</div>

					{!isAdjustmentLayer && (
						<div className="flex shrink-0 items-center gap-0.5">
							<button
								type="button"
								disabled={selectedLayer.locked}
								title={t('flipH')}
								aria-label={t('flipH')}
								onClick={() => flipLayer(selectedLayer.id, 'h')}
								className="border-border-subtle bg-well/60 hover:bg-hover text-ink-muted hover:text-ink flex h-5 w-5 items-center justify-center rounded border disabled:opacity-40"
							>
								<LayerActionIcon name="flip-h" className="h-3.5 w-3.5" />
							</button>
							<button
								type="button"
								disabled={selectedLayer.locked}
								title={t('flipV')}
								aria-label={t('flipV')}
								onClick={() => flipLayer(selectedLayer.id, 'v')}
								className="border-border-subtle bg-well/60 hover:bg-hover text-ink-muted hover:text-ink flex h-5 w-5 items-center justify-center rounded border disabled:opacity-40"
							>
								<LayerActionIcon name="flip-v" className="h-3.5 w-3.5" />
							</button>
							<button
								type="button"
								disabled={selectedLayer.locked}
								title={tr('Rotate 90° clockwise')}
								aria-label={tr('Rotate 90° clockwise')}
								onClick={() =>
									updateLayer(
										selectedLayer.id,
										{ rotation: ((selectedLayer.rotation || 0) + 90) % 360 },
										true,
										'Rotate 90°'
									)
								}
								className="border-border-subtle bg-well/60 hover:bg-hover text-ink-muted hover:text-ink flex h-5 w-5 items-center justify-center rounded border disabled:opacity-40"
							>
								<LayerActionIcon name="rotate-90" className="h-3.5 w-3.5" />
							</button>
						</div>
					)}
				</div>

				{/* Smart Container Instance Strip */}
				{selectedLayer.kind === 'smart' &&
					selectedLayer.smartSourceId &&
					(() => {
						const smartSource = activeDoc.smartSources?.[selectedLayer.smartSourceId]
						const linkedCount = countSmartSourceInstances(
							activeDoc.layers,
							selectedLayer.smartSourceId,
							activeDoc.smartSources
						)
						return (
							<div className="border-border-subtle bg-well/60 flex items-center justify-between gap-1.5 rounded border px-1.5 py-1">
								<div className="text-ink-muted flex min-w-0 items-center gap-1.5 truncate font-mono text-[9.5px]">
									<Box className="text-accent h-3 w-3 shrink-0" aria-hidden="true" />
									<span>{smartSource ? `${smartSource.layers.length}L` : tr('Smart')}</span>
									{linkedCount > 1 && (
										<span className="text-accent font-semibold">
											{linkedCount} {tr('linked')}
										</span>
									)}
								</div>
								<div className="flex shrink-0 items-center gap-1">
									<button
										type="button"
										onClick={() => enterSmartContainer(selectedLayer.id)}
										title={tr(
											'Edit Smart Container contents in isolation (double-click on canvas)'
										)}
										className="bg-accent-soft text-accent hover:bg-accent/20 inline-flex h-5 items-center gap-1 rounded border border-transparent px-1.5 text-[10px] font-medium"
									>
										<span>{tr('Edit')}</span>
									</button>
									{linkedCount > 1 && (
										<button
											type="button"
											onClick={() => makeSmartInstanceIndependent(selectedLayer.id)}
											title={tr('Unlink this instance into an independent copy')}
											className="border-border-subtle bg-surface hover:bg-hover inline-flex h-5 items-center gap-0.5 rounded border px-1.5 text-[10px]"
										>
											<Unlink2 className="h-2.5 w-2.5" aria-hidden="true" />
											<span>{tr('Unlink')}</span>
										</button>
									)}
									<button
										type="button"
										onClick={() => unpackSmartContainer(selectedLayer.id)}
										title={tr('Unpack Smart Container back into individual layers')}
										className="border-border-subtle bg-surface hover:bg-hover inline-flex h-5 items-center gap-0.5 rounded border px-1.5 text-[10px]"
									>
										<FolderOutput className="h-2.5 w-2.5" aria-hidden="true" />
										<span>{tr('Unpack')}</span>
									</button>
								</div>
							</div>
						)
					})()}

				{/* 1-Click Darkroom Looks Strip for Adjustment Layers */}
				{isAdjustmentLayer && (
					<div className="flex flex-wrap gap-1 pt-0.5">
						{CURATED_DARKROOM_PRESETS.map((preset) => (
							<button
								key={preset.id}
								type="button"
								disabled={selectedLayer.locked}
								onClick={() =>
									updateLayerAdjustments(
										selectedLayer.id,
										{ ...DEFAULT_ADJUSTMENTS, ...preset.adjustments },
										true
									)
								}
								className="border-border-subtle bg-well hover:bg-hover h-5 rounded border px-1.5 text-[10px] disabled:opacity-40"
							>
								{preset.label}
							</button>
						))}
						<button
							type="button"
							disabled={selectedLayer.locked}
							onClick={() =>
								updateLayerAdjustments(selectedLayer.id, { ...DEFAULT_ADJUSTMENTS }, true)
							}
							className="border-border-subtle text-ink-muted hover:bg-hover h-5 rounded border px-1.5 text-[10px] disabled:opacity-40"
						>
							{tr('Reset')}
						</button>
					</div>
				)}

				{/* Compact Dropdown Drawer for "+ Add" Modules (Always Above the Fold) */}
				{addMenuOpen && availableToAdd.length > 0 && (
					<div className="bg-elevated border-border-subtle grid grid-cols-1 gap-0.5 rounded border p-1 shadow-md">
						{availableToAdd.map((m) => (
							<button
								key={m.id}
								type="button"
								onClick={() => {
									addLayerModule(selectedLayer.id, m.id)
									setCollapsed((prev) => ({ ...prev, [m.id]: false }))
									setAddMenuOpen(false)
								}}
								className="hover:bg-hover flex items-center justify-between rounded px-2 py-1 text-left text-[10.5px]"
							>
								<span className="flex items-center gap-1.5">
									<span>{m.label}</span>
									{m.id === 'print-fx' && (
										<span className="bg-well border-border-subtle text-ink-faint rounded border px-1 font-mono text-[8.5px] uppercase">
											{tr('DOC')}
										</span>
									)}
								</span>
								<Plus className="text-accent h-3 w-3 shrink-0" aria-hidden="true" />
							</button>
						))}
					</div>
				)}
			</div>

			{/* Craft-First Ordering: Specialized craft controls appear BEFORE Transform */}
			{hasPrimaryCraft ? (
				<>
					{primaryCraftSections}
					{transformSection}
				</>
			) : (
				<>
					{transformSection}
					{primaryCraftSections}
				</>
			)}

			{/* Non-Destructive Live GPU Filter Stack */}
			{activeModules.includes('filters') && (
				<div className={sectionClass('filters')}>
					{renderModuleHeader('filters', 'Live Filters', {
						removable: true,
						badge: filterCount > 0 ? String(filterCount) : undefined,
						extraAction:
							filterCount === 0
								? {
										label: '+ Gallery',
										title: 'Open Filter Gallery (42 live GPU filters)',
										onClick: () => useStudioStore.getState().setFilterGalleryOpen(true)
									}
								: undefined,
						onReset:
							filterCount > 0
								? () => useStudioStore.getState().clearLayerFilters(selectedLayer.id)
								: undefined
					})}
					{isOpen('filters') && (
						<div className="mt-1.5">
							<FilterStackControls layer={selectedLayer} compact />
						</div>
					)}
				</div>
			)}

			{/* Non-Destructive Live Layer FX Module (Blur, Drop Shadow, Outer Glow, Stroke) */}
			{activeModules.includes('effects') && (
				<div className={sectionClass('effects')}>
					{renderModuleHeader('effects', 'Layer FX', {
						removable: true,
						onReset: () => updateLayerEffects(selectedLayer.id, undefined, true)
					})}
					{isOpen('effects') && (
						<div className="mt-1.5">
							<LayerFxControls layer={selectedLayer} />
						</div>
					)}
				</div>
			)}

			{/* Tone & Exposure Module */}
			{activeModules.includes('tone') && (
				<div className={sectionClass('tone')}>
					{renderModuleHeader('tone', t('colorAdjustments'), {
						removable: !isAdjustmentLayer,
						extraAction: canExtractAdj
							? {
									label: '→ ADJ',
									title: 'Extract inline adjustments to a clipped Adjustment Layer',
									onClick: () => extractAdjustmentsToLayer(selectedLayer.id)
								}
							: undefined,
						onReset: () =>
							updateLayerAdjustments(
								selectedLayer.id,
								{
									exposure: DEFAULT_ADJUSTMENTS.exposure,
									contrast: DEFAULT_ADJUSTMENTS.contrast,
									saturation: DEFAULT_ADJUSTMENTS.saturation,
									temperature: DEFAULT_ADJUSTMENTS.temperature,
									tint: DEFAULT_ADJUSTMENTS.tint,
									vignette: DEFAULT_ADJUSTMENTS.vignette,
									levelsBlack: 0,
									levelsGamma: 1,
									levelsWhite: 1,
									vibrance: 0,
									bwEnabled: false,
									bwFilterDeg: 45,
									gradientMapEnabled: false,
									photoFilterDensity: 0,
									invert: false,
									threshold: 0,
									posterize: 0
								},
								true
							)
					})}
					{isOpen('tone') && (
						<div className="mt-1.5 space-y-1.5">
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
							<StudioSlider
								label="Vibrance"
								value={selectedLayer.adjustments.vibrance ?? 0}
								defaultValue={0}
								min={-1}
								max={1}
								step={0.05}
								onChange={(v) => updateLayerAdjustments(selectedLayer.id, { vibrance: v })}
								onCommit={() => commitHistory('Vibrance', 'layer')}
								labelClassName="text-ink-muted w-20 truncate"
								readoutClassName="font-mono-num w-9 text-right"
							/>

							{/* Levels (Black / Gamma / White) */}
							<div className="border-border-subtle/70 space-y-1 border-t pt-1.5">
								<span className="text-ink-faint block text-[9.5px] font-semibold uppercase">
									{t('adjPresetLevels')}
								</span>
								<StudioSlider
									label="Black"
									value={selectedLayer.adjustments.levelsBlack ?? 0}
									defaultValue={0}
									min={0}
									max={0.85}
									step={0.01}
									onChange={(v) => updateLayerAdjustments(selectedLayer.id, { levelsBlack: v })}
									onCommit={() => commitHistory('Levels', 'layer')}
									labelClassName="text-ink-muted w-20 truncate"
									readoutClassName="font-mono-num w-9 text-right"
								/>
								<StudioSlider
									label="Gamma"
									value={selectedLayer.adjustments.levelsGamma ?? 1}
									defaultValue={1}
									min={0.25}
									max={2.5}
									step={0.02}
									onChange={(v) => updateLayerAdjustments(selectedLayer.id, { levelsGamma: v })}
									onCommit={() => commitHistory('Levels', 'layer')}
									labelClassName="text-ink-muted w-20 truncate"
									readoutClassName="font-mono-num w-9 text-right"
								/>
								<StudioSlider
									label="White"
									value={selectedLayer.adjustments.levelsWhite ?? 1}
									defaultValue={1}
									min={0.15}
									max={1}
									step={0.01}
									onChange={(v) => updateLayerAdjustments(selectedLayer.id, { levelsWhite: v })}
									onCommit={() => commitHistory('Levels', 'layer')}
									labelClassName="text-ink-muted w-20 truncate"
									readoutClassName="font-mono-num w-9 text-right"
								/>
							</div>

							{/* B&W, Gradient Map, Photo Filter & Tonal FX */}
							<div className="border-border-subtle/70 space-y-1.5 border-t pt-1.5">
								<div className="flex flex-wrap gap-1">
									<button
										type="button"
										aria-pressed={Boolean(selectedLayer.adjustments.bwEnabled)}
										onClick={() =>
											updateLayerAdjustments(
												selectedLayer.id,
												{ bwEnabled: !selectedLayer.adjustments.bwEnabled },
												true
											)
										}
										className={traitPillClass(Boolean(selectedLayer.adjustments.bwEnabled))}
									>
										<span>{t('adjPresetBw')}</span>
									</button>
									<button
										type="button"
										aria-pressed={Boolean(selectedLayer.adjustments.gradientMapEnabled)}
										onClick={() =>
											updateLayerAdjustments(
												selectedLayer.id,
												{
													gradientMapEnabled: !selectedLayer.adjustments.gradientMapEnabled,
													gradientMapShadow:
														selectedLayer.adjustments.gradientMapShadow ?? '#1a120d',
													gradientMapMid: selectedLayer.adjustments.gradientMapMid ?? '#c4681e',
													gradientMapHighlight:
														selectedLayer.adjustments.gradientMapHighlight ?? '#f8f2e8'
												},
												true
											)
										}
										className={traitPillClass(
											Boolean(selectedLayer.adjustments.gradientMapEnabled)
										)}
									>
										<span>{t('adjPresetGradientMap')}</span>
									</button>
									<button
										type="button"
										aria-pressed={Boolean(selectedLayer.adjustments.invert)}
										onClick={() =>
											updateLayerAdjustments(
												selectedLayer.id,
												{ invert: !selectedLayer.adjustments.invert },
												true
											)
										}
										className={traitPillClass(Boolean(selectedLayer.adjustments.invert))}
									>
										<span>{t('adjPresetInvert')}</span>
									</button>
								</div>

								{selectedLayer.adjustments.bwEnabled && (
									<StudioSlider
										label="Filter °"
										value={selectedLayer.adjustments.bwFilterDeg ?? 45}
										defaultValue={45}
										min={0}
										max={360}
										step={1}
										decimals={0}
										unit="°"
										onChange={(v) => updateLayerAdjustments(selectedLayer.id, { bwFilterDeg: v })}
										onCommit={() => commitHistory('Black & White', 'layer')}
										labelClassName="text-ink-muted w-20 truncate"
										readoutClassName="font-mono-num w-9 text-right"
									/>
								)}

								{selectedLayer.adjustments.gradientMapEnabled && (
									<div className="space-y-1">
										<div className="flex items-center gap-1.5">
											<input
												type="color"
												aria-label={tr('Gradient Map Shadow')}
												value={selectedLayer.adjustments.gradientMapShadow ?? '#1a120d'}
												onChange={(e) =>
													updateLayerAdjustments(selectedLayer.id, {
														gradientMapShadow: e.target.value
													})
												}
												onBlur={() => commitHistory('Gradient Map', 'layer')}
												className="border-border-strong h-4 w-5 cursor-pointer rounded border bg-transparent p-0"
											/>
											<input
												type="color"
												aria-label={tr('Gradient Map Midtone')}
												value={selectedLayer.adjustments.gradientMapMid ?? '#c4681e'}
												onChange={(e) =>
													updateLayerAdjustments(selectedLayer.id, {
														gradientMapMid: e.target.value
													})
												}
												onBlur={() => commitHistory('Gradient Map', 'layer')}
												className="border-border-strong h-4 w-5 cursor-pointer rounded border bg-transparent p-0"
											/>
											<input
												type="color"
												aria-label={tr('Gradient Map Highlight')}
												value={selectedLayer.adjustments.gradientMapHighlight ?? '#f8f2e8'}
												onChange={(e) =>
													updateLayerAdjustments(selectedLayer.id, {
														gradientMapHighlight: e.target.value
													})
												}
												onBlur={() => commitHistory('Gradient Map', 'layer')}
												className="border-border-strong h-4 w-5 cursor-pointer rounded border bg-transparent p-0"
											/>
											<div className="flex flex-1 flex-wrap justify-end gap-1">
												{GRADIENT_MAP_RAMPS.map((r) => (
													<button
														key={r.id}
														type="button"
														title={r.label}
														onClick={() =>
															updateLayerAdjustments(
																selectedLayer.id,
																{
																	gradientMapEnabled: true,
																	gradientMapShadow: r.shadow,
																	gradientMapMid: r.mid,
																	gradientMapHighlight: r.highlight
																},
																true
															)
														}
														style={{
															background: `linear-gradient(90deg, ${r.shadow}, ${r.mid}, ${r.highlight})`
														}}
														className="border-border-strong h-3.5 w-6 rounded-sm border"
													/>
												))}
											</div>
										</div>
									</div>
								)}

								<div className="space-y-1">
									<div className="flex items-center justify-between gap-1">
										<span className="text-ink-muted text-[10px]">{t('adjPresetPhotoFilter')}</span>
										<div className="flex items-center gap-1">
											{PHOTO_FILTER_GELS.map((g) => (
												<button
													key={g.id}
													type="button"
													title={g.label}
													onClick={() =>
														updateLayerAdjustments(
															selectedLayer.id,
															{
																photoFilterColor: g.color,
																photoFilterDensity:
																	(selectedLayer.adjustments.photoFilterDensity ?? 0) > 0.01
																		? selectedLayer.adjustments.photoFilterDensity
																		: 0.3
															},
															true
														)
													}
													style={{ backgroundColor: g.color }}
													className="border-border-strong h-3 w-3 rounded-full border"
												/>
											))}
											<input
												type="color"
												aria-label={t('adjPresetPhotoFilter')}
												value={selectedLayer.adjustments.photoFilterColor ?? '#ec8a00'}
												onChange={(e) =>
													updateLayerAdjustments(selectedLayer.id, {
														photoFilterColor: e.target.value
													})
												}
												onBlur={() => commitHistory('Photo Filter', 'layer')}
												className="h-3.5 w-4 cursor-pointer border-0 bg-transparent p-0"
											/>
										</div>
									</div>
									<StudioSlider
										label="Density"
										value={selectedLayer.adjustments.photoFilterDensity ?? 0}
										defaultValue={0}
										min={0}
										max={1}
										step={0.02}
										onChange={(v) =>
											updateLayerAdjustments(selectedLayer.id, { photoFilterDensity: v })
										}
										onCommit={() => commitHistory('Photo Filter', 'layer')}
										labelClassName="text-ink-muted w-20 truncate"
										readoutClassName="font-mono-num w-9 text-right"
									/>
								</div>

								<StudioSlider
									label={t('adjPresetThreshold')}
									value={selectedLayer.adjustments.threshold ?? 0}
									defaultValue={0}
									min={0}
									max={0.98}
									step={0.01}
									displayOverride={
										(selectedLayer.adjustments.threshold ?? 0) <= 0.005
											? 'Off'
											: (selectedLayer.adjustments.threshold ?? 0).toFixed(2)
									}
									onChange={(v) => updateLayerAdjustments(selectedLayer.id, { threshold: v })}
									onCommit={() => commitHistory('Threshold', 'layer')}
									labelClassName="text-ink-muted w-20 truncate"
									readoutClassName="font-mono-num w-9 text-right"
								/>
								<StudioSlider
									label={t('adjPresetPosterize')}
									value={selectedLayer.adjustments.posterize ?? 0}
									defaultValue={0}
									min={0}
									max={16}
									step={1}
									decimals={0}
									displayOverride={
										(selectedLayer.adjustments.posterize ?? 0) < 2
											? 'Off'
											: String(Math.round(selectedLayer.adjustments.posterize ?? 0))
									}
									onChange={(v) =>
										updateLayerAdjustments(selectedLayer.id, { posterize: v < 2 ? 0 : v })
									}
									onCommit={() => commitHistory('Posterize', 'layer')}
									labelClassName="text-ink-muted w-20 truncate"
									readoutClassName="font-mono-num w-9 text-right"
								/>
							</div>
						</div>
					)}
				</div>
			)}

			{/* Darkroom HDR Tone & Presence + Curves Module */}
			{activeModules.includes('darkroom') && (
				<div className={sectionClass('darkroom')}>
					{renderModuleHeader('darkroom', t('darkroomTitle'), {
						removable: !isAdjustmentLayer,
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
					{isOpen('darkroom') && (
						<div className="mt-1.5 space-y-1.5">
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
				</div>
			)}

			{/* 3-Way Color Balance Wheels Module */}
			{activeModules.includes('wheels') && (
				<div className={sectionClass('wheels')}>
					{renderModuleHeader('wheels', t('colorWheelsTitle'), {
						removable: !isAdjustmentLayer,
						onReset: () =>
							updateLayerAdjustments(
								selectedLayer.id,
								{ shadowTint: [0, 0], midtoneTint: [0, 0], highlightTint: [0, 0] },
								true
							)
					})}
					{isOpen('wheels') && (
						<div className="mt-1.5 grid grid-cols-3 gap-1">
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
								onChange={(next) =>
									updateLayerAdjustments(selectedLayer.id, { highlightTint: next })
								}
								onCommit={() => commitHistory('Color Wheels', 'layer')}
							/>
						</div>
					)}
				</div>
			)}

			{/* Document-Global Canvas FX (Print & Film Finish) Module */}
			{activeModules.includes('print-fx') && (
				<div className={sectionClass('print-fx')}>
					{renderModuleHeader('print-fx', 'Canvas FX', {
						badge: 'DOC',
						removable: true,
						onReset: resetPostFx
					})}
					{isOpen('print-fx') && (
						<div className="mt-1.5 space-y-1.5">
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
				</div>
			)}

			{/* Mask Module */}
			{activeModules.includes('mask') && selectedLayer.maskDataUrl && (
				<div className={sectionClass('mask')}>
					{renderModuleHeader('mask', t('maskControls'), { removable: true })}
					{isOpen('mask') && (
						<div className="mt-1.5 space-y-1.5">
							<div className="ds-segmented grid w-full grid-cols-2">
								<button
									type="button"
									aria-pressed={selectedLayer.maskMode !== 'ai-edit'}
									onClick={() =>
										updateLayer(selectedLayer.id, { maskMode: 'opacity' }, true, 'Mask Mode')
									}
									className="ds-segmented-btn justify-center text-[10px]"
								>
									{t('maskModeOpacity')}
								</button>
								<button
									type="button"
									aria-pressed={selectedLayer.maskMode === 'ai-edit'}
									onClick={() =>
										updateLayer(selectedLayer.id, { maskMode: 'ai-edit' }, true, 'Mask Mode')
									}
									className="ds-segmented-btn justify-center text-[10px]"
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
							<div className="grid grid-cols-2 gap-1">
								<button
									type="button"
									onClick={() => invertLayerMask(selectedLayer.id)}
									title={`${t('invertMask')} (Ctrl+I)`}
									className="ds-btn ds-btn-secondary justify-center py-1 text-[10px]"
								>
									{t('invertMask')}
								</button>
								<button
									type="button"
									aria-pressed={Boolean(selectedLayer.maskDisabled)}
									onClick={() => toggleLayerMaskDisabled(selectedLayer.id)}
									title="Shift+Click mask thumbnail"
									className={`ds-btn ds-btn-secondary justify-center py-1 text-[10px] ${
										selectedLayer.maskDisabled ? 'border-danger text-danger' : ''
									}`}
								>
									{selectedLayer.maskDisabled ? t('enableMask') : t('disableMask')}
								</button>
								<button
									type="button"
									aria-pressed={maskRubylithOverlay}
									onClick={toggleMaskRubylithOverlay}
									title={tr('Press Q to toggle Rubylith overlay')}
									className={`ds-btn ds-btn-secondary justify-center py-1 text-[10px] ${
										maskRubylithOverlay ? 'bg-accent-soft text-accent-ink border-transparent' : ''
									}`}
								>
									{tr('Rubylith (Q)')}
								</button>
								<button
									type="button"
									aria-pressed={viewChannel === 'mask'}
									onClick={() => toggleInspectChannel('mask', selectedLayer.id)}
									title="Alt+Click mask thumbnail"
									className={`ds-btn ds-btn-secondary justify-center py-1 text-[10px] ${
										viewChannel === 'mask'
											? 'bg-accent-soft text-accent-ink border-transparent'
											: ''
									}`}
								>
									{t('soloMaskView')}
								</button>
							</div>
							<div className="grid grid-cols-3 gap-1">
								<button
									type="button"
									onClick={() => fillLayerMask(selectedLayer.id, 'white')}
									className="border-border-subtle hover:bg-hover rounded border py-0.5 text-[10px]"
								>
									{tr('Reveal')}
								</button>
								<button
									type="button"
									onClick={() => fillLayerMask(selectedLayer.id, 'black')}
									className="border-border-subtle hover:bg-hover rounded border py-0.5 text-[10px]"
								>
									{tr('Hide')}
								</button>
								<button
									type="button"
									onClick={() => void loadMaskAsSelection(selectedLayer.id)}
									title="Ctrl+Click mask thumbnail"
									className="border-border-subtle hover:bg-hover rounded border py-0.5 text-[10px]"
								>
									{tr('To Select')}
								</button>
							</div>
							<div className="flex gap-1 pt-0.5">
								{selectedLayer.maskMode !== 'ai-edit' &&
									!selectedLayer.maskDisabled &&
									!isAdjustmentLayer && (
										<button
											type="button"
											onClick={() => void applyLayerMask(selectedLayer.id)}
											className="ds-btn ds-btn-secondary flex-1 justify-center py-1 text-[10px]"
										>
											{t('applyMask')}
										</button>
									)}
								<button
									type="button"
									onClick={() => clearLayerMask(selectedLayer.id)}
									className="ds-btn ds-btn-secondary text-danger flex-1 justify-center py-1 text-[10px]"
								>
									{t('deleteMask')}
								</button>
							</div>
						</div>
					)}
				</div>
			)}

			{/* Dense Perception & PBR Maps Module */}
			{activeModules.includes('perception') && !isAdjustmentLayer && (
				<div className={sectionClass('perception')}>
					{renderModuleHeader('perception', t('perceptionMaps'), {
						removable: true,
						badge: perceptionMapFlags.length > 0 ? perceptionMapFlags.join('·') : undefined
					})}
					{isOpen('perception') && (
						<div className="mt-1.5 space-y-2">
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
												isViewing
													? 'border-border-strong ring-border-strong ring-1'
													: 'border-border-subtle'
											}`}
										>
											{url ? (
												<button
													type="button"
													onClick={() => toggleInspectChannel(kind, selectedLayer.id)}
													title={`${label} — ${isViewing ? t('backToComposite') : t('viewMap')}`}
													className="checker-bg group relative mb-1 flex h-11 w-full cursor-pointer items-center justify-center overflow-hidden rounded"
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
												<div className="checker-bg border-border-subtle mb-1 flex h-11 w-full items-center justify-center rounded border border-dashed">
													<span className="text-ink-faint text-[10px]">—</span>
												</div>
											)}
											<div className="text-ink-muted mb-1 truncate text-center text-[9.5px] font-medium">
												{label}
											</div>
											{url ? (
												<div className="flex items-center gap-0.5">
													<button
														type="button"
														onClick={() => toggleInspectChannel(kind, selectedLayer.id)}
														className={`flex-1 rounded py-0.5 text-[9.5px] font-medium ${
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
													className="bg-amber-soft text-amber flex w-full items-center justify-center gap-0.5 rounded py-0.5 text-[9.5px] font-medium hover:opacity-90 disabled:opacity-40"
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
										<h4 className="text-ink-muted text-[9.5px] font-semibold uppercase">
											{t('pbrMapsTitle')}
										</h4>
										<button
											type="button"
											disabled={Boolean(busyJob)}
											onClick={() => void generateFullPbrPack(selectedLayer.id, '1K')}
											className="ds-btn ds-btn-secondary h-5 px-1.5 text-[9.5px] disabled:opacity-40"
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
													title={
														url ? `${label} ready (click to regenerate)` : `Generate ${label} map`
													}
													onClick={() => void generatePbrMap(selectedLayer.id, kind, '1K')}
													className={`w-full rounded border px-1 py-1 text-center text-[9px] font-medium disabled:opacity-40 ${
														url
															? 'bg-accent-soft text-accent-ink border-transparent'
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
			)}
		</div>
	)
}
