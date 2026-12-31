// Relight 3D & Depth FX Inspector Tab
// -------------------------------------
// Description: Compact, task-first 3D relighting inspector with a 26px Preset dropdown + inline
// edit/save manager, quick 1-click AI action, accordion light rack, and 3 focused collapsible drawers.

import {
	Check,
	ChevronDown,
	ChevronRight,
	Copy,
	Crosshair,
	Plus,
	RefreshCw,
	RotateCcw,
	Sparkles,
	Trash2,
	X
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useT, useTr } from '../../../lib/i18n'
import { normalizeSelectedIds } from '../../../lib/layerSelection'
import { estimateRequestCost, formatUsd } from '../../../lib/pricing'
import {
	type BuiltInRelightPresetId,
	type CustomLightingPreset,
	createCustomLightingPreset,
	loadCustomLightingPresets,
	removeCustomLightingPreset,
	saveCustomLightingPresets,
	upsertCustomLightingPreset
} from '../../../lib/relightPresets'
import type {
	ReasoningEffort,
	ResolutionTier,
	ToneMapperMode,
	ViewChannel
} from '../../../lib/types'
import {
	DEFAULT_LAYER_DEPTH_SPREAD,
	DEFAULT_SHADOW_SOFTNESS,
	DEFAULT_SHADOW_STRENGTH
} from '../../../lib/webgl/pbrMath'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { DepthSliceGizmo } from '../DepthSliceGizmo'
import { ChannelIcon, PresetSphereIcon, RelightIcon, type RelightIconId } from '../StudioIcons'
import { StudioSlider } from '../StudioSlider'
import { getActiveCompositor } from '../Viewport'

const BUILTIN_PRESETS: ReadonlyArray<{ id: BuiltInRelightPresetId; label: string }> = [
	{ id: 'studio', label: 'Studio' },
	{ id: 'golden', label: 'Golden' },
	{ id: 'cyber', label: 'Cyber' },
	{ id: 'noir', label: 'Noir' },
	{ id: 'flat', label: 'Flat' }
]

const KELVIN_GEL_SWATCHES = [
	{ label: '2700K', hex: '#ffb46b' },
	{ label: '3200K', hex: '#ffd1a3' },
	{ label: '5600K', hex: '#fff9f2' },
	{ label: '7500K', hex: '#cfe2ff' },
	{ label: 'CTO', hex: '#ff9a3c' },
	{ label: 'CTB', hex: '#66a6ff' },
	{ label: 'Amber', hex: '#e58e45' },
	{ label: 'Teal', hex: '#2dd4bf' }
] as const

type RelightSubTab = 'lights' | 'surface' | 'lens' | 'maps'

function CustomPresetSphere({
	primary,
	secondary,
	className = 'h-3.5 w-3.5'
}: {
	primary: string
	secondary: string
	className?: string
}) {
	return (
		<span
			aria-hidden="true"
			style={{
				background: `radial-gradient(circle at 32% 28%, ${primary} 0%, ${secondary} 62%, #130f0c 100%)`
			}}
			className={`border-border-strong/70 inline-block shrink-0 rounded-full border shadow-inner ${className}`}
		/>
	)
}

function ColorDotPicker({
	id,
	name,
	label,
	value,
	onChange,
	onBlur
}: {
	id: string
	name: string
	label: string
	value: string
	onChange: (hex: string) => void
	onBlur?: () => void
}) {
	return (
		<label
			htmlFor={id}
			title={`${label} (${value})`}
			style={{ backgroundColor: value }}
			className="border-border-strong relative inline-block h-4 w-4 shrink-0 cursor-pointer overflow-hidden rounded-full border shadow-xs transition-transform hover:scale-110"
		>
			<input
				id={id}
				name={name}
				aria-label={label}
				type="color"
				value={value}
				onChange={(e) => onChange(e.target.value)}
				onBlur={onBlur}
				className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
			/>
		</label>
	)
}

function TogglePill({
	label,
	active,
	onClick,
	title
}: {
	label: string
	active: boolean
	onClick: () => void
	title?: string
}) {
	const tr = useTr()
	return (
		<button
			type="button"
			aria-pressed={active}
			title={title ? tr(title) : undefined}
			onClick={onClick}
			className={`h-6 rounded border px-2 text-[10px] font-medium transition-colors ${
				active
					? 'bg-accent-soft text-accent-ink border-transparent'
					: 'border-border-subtle bg-surface text-ink-muted hover:bg-hover hover:text-ink'
			}`}
		>
			{tr(label)}
		</button>
	)
}

export function RelightInspectorTab() {
	const tr = useTr()
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const selectedLightId = useStudioStore((s) => s.selectedLightId)
	const busyJob = useStudioStore((s) => s.busyJob)
	const lastError = useStudioStore((s) => s.lastError)
	const clearError = useStudioStore((s) => s.clearError)
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)
	const viewChannel = useStudioStore((s) => s.viewChannel)
	const pickingFocus = useStudioStore((s) => s.pickingFocus)

	const setSelectedLightId = useStudioStore((s) => s.setSelectedLightId)
	const setPickingFocus = useStudioStore((s) => s.setPickingFocus)
	const setViewChannel = useStudioStore((s) => s.setViewChannel)
	const toggleInspectChannel = useStudioStore((s) => s.toggleInspectChannel)
	const updateLayer = useStudioStore((s) => s.updateLayer)
	const updateRelight = useStudioStore((s) => s.updateRelight)
	const updateLayerRelight = useStudioStore((s) => s.updateLayerRelight)
	const addLight = useStudioStore((s) => s.addLight)
	const updateLight = useStudioStore((s) => s.updateLight)
	const removeLight = useStudioStore((s) => s.removeLight)
	const duplicateLight = useStudioStore((s) => s.duplicateLight)
	const applyLightingPreset = useStudioStore((s) => s.applyLightingPreset)
	const applyCustomRelightSettings = useStudioStore((s) => s.applyCustomRelightSettings)
	const updateDepthFx = useStudioStore((s) => s.updateDepthFx)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const generatePbrMap = useStudioStore((s) => s.generatePbrMap)
	const clearPerceptionMap = useStudioStore((s) => s.clearPerceptionMap)
	const runRelightPolish = useStudioStore((s) => s.runRelightPolish)
	const copyPerceptionMaps = useStudioStore((s) => s.copyPerceptionMaps)
	const generatePerceptionMapsBatch = useStudioStore((s) => s.generatePerceptionMapsBatch)
	const addLayerFilter = useStudioStore((s) => s.addLayerFilter)
	const setActiveOpCard = useStudioStore((s) => s.setActiveOpCard)
	const setFocusedFilterId = useStudioStore((s) => s.setFocusedFilterId)

	const [activeSubTab, setActiveSubTab] = useState<RelightSubTab>('lights')
	const [advancedPbrOpen, setAdvancedPbrOpen] = useState(false)
	const [layerMatOpen, setLayerMatOpen] = useState(false)
	const [expandedLightLinksId, setExpandedLightLinksId] = useState<string | null>(null)

	// Compact Preset Popover + tucked-away Preset Editor
	const [presetPopoverOpen, setPresetPopoverOpen] = useState(false)
	const [presetEditMode, setPresetEditMode] = useState(false)
	const [activePresetLabel, setActivePresetLabel] = useState<string | null>(null)
	const [activePresetBuiltIn, setActivePresetBuiltIn] = useState<BuiltInRelightPresetId | null>(
		'studio'
	)
	const [customPresets, setCustomPresets] = useState<CustomLightingPreset[]>(() =>
		loadCustomLightingPresets()
	)
	const [newPresetName, setNewPresetName] = useState('')
	const [editingPresetId, setEditingPresetId] = useState<string | null>(null)
	const [editingPresetName, setEditingPresetName] = useState('')

	// Compact AI Polish Steering Popover
	const [polishPopoverOpen, setPolishPopoverOpen] = useState(false)
	const [polishPrompt, setPolishPrompt] = useState('')
	const [polishLockBg, setPolishLockBg] = useState(true)
	const [polishRes, setPolishRes] = useState<ResolutionTier>('1K')
	const [polishEffort, setPolishEffort] = useState<ReasoningEffort>('minimal')

	const actionBarRef = useRef<HTMLDivElement>(null)

	useEffect(() => {
		saveCustomLightingPresets(customPresets)
	}, [customPresets])

	useEffect(() => {
		if (!presetPopoverOpen && !polishPopoverOpen) return
		const handlePointerDown = (e: PointerEvent) => {
			if (!actionBarRef.current?.contains(e.target as Node)) {
				setPresetPopoverOpen(false)
				setPresetEditMode(false)
				setPolishPopoverOpen(false)
			}
		}
		const handleKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				setPresetPopoverOpen(false)
				setPresetEditMode(false)
				setPolishPopoverOpen(false)
			}
		}
		window.addEventListener('pointerdown', handlePointerDown)
		window.addEventListener('keydown', handleKeyDown)
		return () => {
			window.removeEventListener('pointerdown', handlePointerDown)
			window.removeEventListener('keydown', handleKeyDown)
		}
	}, [presetPopoverOpen, polishPopoverOpen])

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)
	const selectedIdSet = new Set(selectedIds)
	const allRasterLayers = activeDoc.layers.filter((l) => Boolean(l.srcDataUrl))
	const visibleRasterLayers = allRasterLayers.filter((l) => l.visible)
	const selectedRasterLayers = allRasterLayers.filter((l) => selectedIdSet.has(l.id))
	const batchNormalsTargets =
		selectedRasterLayers.length > 1
			? selectedRasterLayers
			: visibleRasterLayers.filter((l) => !l.perception.normalDataUrl)
	const batchDepthTargets =
		selectedRasterLayers.length > 1
			? selectedRasterLayers
			: visibleRasterLayers.filter((l) => !l.perception.depthDataUrl)
	const singleMap1kCost = estimateRequestCost({
		resolution: '1K',
		layerCount: 1,
		effort: 'minimal',
		webSearch: false,
		promptChars: 360
	})
	const polishEstCost = estimateRequestCost({
		resolution: polishRes,
		layerCount: 1,
		effort: polishEffort,
		webSearch: false,
		promptChars: 560 + polishPrompt.trim().length
	})
	const hasAny3dMap = (l: typeof selectedLayer) =>
		Boolean(l?.perception.normalDataUrl || l?.perception.depthDataUrl)
	const layerDepthSpread = activeDoc.relight.layerDepthSpread ?? DEFAULT_LAYER_DEPTH_SPREAD
	const globalMetallic = activeDoc.relight.metallic ?? 0
	const castShadowsOn = activeDoc.relight.castShadows !== false
	const shadowStrength = activeDoc.relight.shadowStrength ?? DEFAULT_SHADOW_STRENGTH
	const shadowSoftness = activeDoc.relight.shadowSoftness ?? DEFAULT_SHADOW_SOFTNESS

	const mapDonor = (() => {
		if (hasAny3dMap(selectedLayer)) return selectedLayer
		const selIdx = selectedLayer
			? activeDoc.layers.findIndex((l) => l.id === selectedLayer.id)
			: activeDoc.layers.length
		for (let i = selIdx - 1; i >= 0; i--) {
			const cand = activeDoc.layers[i]
			if (!cand.visible && hasAny3dMap(cand)) return cand
		}
		return allRasterLayers.find((l) => hasAny3dMap(l))
	})()
	const mapShareTargets = mapDonor
		? (selectedRasterLayers.length > 1 ? selectedRasterLayers : visibleRasterLayers).filter(
				(l) => l.id !== mapDonor.id
			)
		: []

	const builtInOverrides = new Map<BuiltInRelightPresetId, CustomLightingPreset>()
	const userOnlyPresets: CustomLightingPreset[] = []
	for (const p of customPresets) {
		if (p.builtInId) builtInOverrides.set(p.builtInId, p)
		else userOnlyPresets.push(p)
	}

	const handleSaveNewPreset = () => {
		const fallbackName = `Look ${userOnlyPresets.length + 1}`
		const created = createCustomLightingPreset(newPresetName || fallbackName, activeDoc.relight)
		setCustomPresets((prev) => upsertCustomLightingPreset(prev, created))
		setActivePresetLabel(created.name)
		setActivePresetBuiltIn(null)
		setNewPresetName('')
	}

	const handleOverwriteBuiltIn = (id: BuiltInRelightPresetId, label: string) => {
		const updated = createCustomLightingPreset(label, activeDoc.relight, {
			id: `builtin-${id}`,
			builtInId: id
		})
		setCustomPresets((prev) => upsertCustomLightingPreset(prev, updated))
		setActivePresetLabel(label)
		setActivePresetBuiltIn(id)
	}

	const handleRestoreBuiltIn = (id: BuiltInRelightPresetId) => {
		setCustomPresets((prev) => removeCustomLightingPreset(prev, id))
	}

	const handleUpdateCustomPreset = (preset: CustomLightingPreset) => {
		const updated = createCustomLightingPreset(preset.name, activeDoc.relight, {
			id: preset.id,
			builtInId: preset.builtInId
		})
		setCustomPresets((prev) => upsertCustomLightingPreset(prev, updated))
	}

	const handleCommitRenamePreset = (preset: CustomLightingPreset) => {
		const trimmed = editingPresetName.trim().slice(0, 28)
		if (trimmed && trimmed !== preset.name) {
			setCustomPresets((prev) =>
				prev.map((item) =>
					item.id === preset.id ? { ...item, name: trimmed, updatedAt: Date.now() } : item
				)
			)
			if (activePresetLabel === preset.name) setActivePresetLabel(trimmed)
		}
		setEditingPresetId(null)
		setEditingPresetName('')
	}

	const triggerRenderPolish = async () => {
		const comp = getActiveCompositor()
		if (!comp) return
		setPolishPopoverOpen(false)
		const relitUrl = await comp.exportCanvasDataUrl(activeDoc, false)
		const unlitUrl = await comp.exportCanvasDataUrl(
			{ ...activeDoc, relight: { ...activeDoc.relight, enabled: false } },
			false
		)
		void runRelightPolish(relitUrl, polishRes, unlitUrl, {
			userPrompt: polishPrompt.trim() || undefined,
			lockBackground: polishLockBg,
			effort: polishEffort
		})
	}

	const needsMapsOnSelected = Boolean(
		selectedLayer?.srcDataUrl && !selectedLayer.perception.normalDataUrl
	)
	const delightGpuPct = Math.round((activeDoc.relight.delightStrength ?? 0) * 100)
	const hasAlbedo = Boolean(selectedLayer?.perception.albedoDataUrl)
	const normalsCount = visibleRasterLayers.filter((l) => Boolean(l.perception.normalDataUrl)).length

	const depthFxBadges: string[] = []
	if (activeDoc.depthFx.dofEnabled) depthFxBadges.push('DoF')
	if (activeDoc.depthFx.fogEnabled) depthFxBadges.push('Fog')

	const hasLayerOverride = Boolean(selectedLayer?.relight)
	const advancedPbrActive =
		(activeDoc.relight.toneMapper ?? 'pbr-neutral') !== 'pbr-neutral' ||
		(activeDoc.relight.clearcoat ?? 0) > 0.01 ||
		(activeDoc.relight.subsurface ?? 0) > 0.01 ||
		(activeDoc.relight.microBump ?? 0) > 0.01 ||
		(activeDoc.relight.selfShadowStrength ?? 0) > 0.01 ||
		(activeDoc.relight.ssaoStrength ?? 0) > 0.01 ||
		Boolean(activeDoc.relight.flipNormalX) ||
		Boolean(activeDoc.relight.flipNormalY)

	const delightMapsBadges: string[] = []
	if (hasAlbedo) delightMapsBadges.push('Albedo')
	else if (delightGpuPct > 0) delightMapsBadges.push(`De-Light ${delightGpuPct}%`)
	if (visibleRasterLayers.length > 0) {
		delightMapsBadges.push(`${normalsCount}/${visibleRasterLayers.length} N`)
	}

	const activeSelectedLightId =
		activeDoc.relight.lights.find((l) => l.id === selectedLightId)?.id ??
		activeDoc.relight.lights[0]?.id ??
		null

	const activeLightSwatch = activeDoc.relight.lights[0]?.color ?? '#fff4e6'

	const selectedLight =
		activeDoc.relight.lights.find((l) => l.id === activeSelectedLightId) ??
		activeDoc.relight.lights[0] ??
		null
	const selectedLightKindIcon: RelightIconId =
		selectedLight?.kind === 'directional'
			? 'light-dir'
			: selectedLight?.kind === 'rim'
				? 'light-rim'
				: 'light-point'
	const selectedLightLinkedCount = selectedLight?.affectedLayerIds?.length ?? 0
	const selectedLightLinksExpanded = Boolean(
		selectedLight && expandedLightLinksId === selectedLight.id
	)

	return (
		<div className="flex min-h-0 flex-1 flex-col overflow-hidden text-[11px]">
			{/* Sticky Compact Header: Power + Channels + 4-View Sub-Nav */}
			<div className="border-border-subtle shrink-0 space-y-1.5 border-b px-2 py-1.5">
				<div className="flex items-center justify-between gap-1.5">
					<button
						type="button"
						aria-pressed={activeDoc.relight.enabled}
						title={t('lightingEnabled')}
						onClick={() => updateRelight({ enabled: !activeDoc.relight.enabled }, true)}
						className={`flex h-6 items-center gap-1.5 rounded border px-2 text-[11px] font-semibold transition-colors ${
							activeDoc.relight.enabled
								? 'bg-accent-soft text-accent-ink border-transparent'
								: 'border-border-subtle bg-surface text-ink-muted hover:bg-hover hover:text-ink'
						}`}
					>
						<RelightIcon
							icon="relight-power"
							active={activeDoc.relight.enabled}
							className="h-3.5 w-3.5"
						/>
						<span>{t('tabRelight')}</span>
					</button>

					<div
						className="ds-segmented flex items-center"
						role="group"
						aria-label={t('quickInspect')}
					>
						{(
							[
								['composite', t('channelComposite'), true],
								['albedo', t('channelAlbedo'), hasAlbedo],
								['normals', t('channelNormals'), Boolean(selectedLayer?.perception.normalDataUrl)],
								['depth', t('channelDepth'), Boolean(selectedLayer?.perception.depthDataUrl)],
								[
									'segmentation',
									t('channelSeg'),
									Boolean(selectedLayer?.perception.segmentationDataUrl)
								]
							] as Array<[ViewChannel, string, boolean]>
						).map(([ch, label, has]) => (
							<button
								key={ch}
								type="button"
								aria-pressed={viewChannel === ch}
								aria-label={label}
								title={label}
								onClick={() =>
									ch === 'composite'
										? setViewChannel('composite')
										: toggleInspectChannel(ch, selectedLayer?.id)
								}
								className="ds-segmented-btn relative h-[22px] w-6 justify-center p-0"
							>
								<ChannelIcon
									channel={ch}
									className={`h-3.5 w-3.5 shrink-0 ${has ? '' : 'opacity-45'}`}
								/>
								{ch !== 'composite' && has && (
									<span className="bg-accent absolute top-0.5 right-0.5 h-1 w-1 rounded-full" />
								)}
							</button>
						))}
					</div>
				</div>

				{/* 4-View Studio Sub-Nav (Zero Scrolling Between Disciplines) */}
				<div
					className="ds-segmented grid w-full grid-cols-4"
					role="tablist"
					aria-label={tr('Relight sections')}
				>
					{(
						[
							['lights', `${t('relightTabLights')} (${activeDoc.relight.lights.length})`, false],
							['surface', t('relightTabSurface'), advancedPbrActive || hasLayerOverride],
							['lens', t('relightTabLens'), depthFxBadges.length > 0],
							['maps', t('relightTabMaps'), hasAlbedo || delightGpuPct > 0 || normalsCount > 0]
						] as const
					).map(([tabId, label, hasDot]) => (
						<button
							key={tabId}
							type="button"
							role="tab"
							aria-selected={activeSubTab === tabId}
							onClick={() => setActiveSubTab(tabId)}
							className="ds-segmented-btn relative h-[22px] justify-center px-1 text-[10px]"
						>
							<span className="truncate">{label}</span>
							{hasDot && activeSubTab !== tabId && (
								<span className="bg-accent absolute top-1 right-1 h-1 w-1 rounded-full" />
							)}
						</button>
					))}
				</div>
			</div>

			{/* Scrollable Active Sub-View Body */}
			<div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
				{lastError && (
					<div className="border-danger/50 bg-danger/10 text-danger flex items-start justify-between gap-2 rounded border px-2 py-1.5 text-[10.5px]">
						<span className="min-w-0 break-words">{lastError}</span>
						<button
							type="button"
							aria-label={tr('Dismiss error')}
							onClick={clearError}
							className="shrink-0 p-0.5 hover:opacity-75"
						>
							<X className="h-3 w-3" aria-hidden="true" />
						</button>
					</div>
				)}

				{activeSubTab === 'lights' && (
					<div className="space-y-2">
						{/* Horizontal Light Chip Rail */}
						<div className="flex flex-wrap items-center gap-1">
							{activeDoc.relight.lights.map((l) => {
								const isSel = l.id === activeSelectedLightId
								return (
									<div
										key={l.id}
										className={`flex h-[24px] max-w-[126px] items-center gap-1 rounded px-1.5 transition-colors ${
											isSel
												? 'bg-accent-soft text-accent-ink font-semibold'
												: 'bg-surface border-border-subtle text-ink-muted hover:bg-hover hover:text-ink border'
										}`}
									>
										<button
											type="button"
											title={l.enabled ? `Mute ${l.name}` : `Enable ${l.name}`}
											aria-label={l.enabled ? `Mute ${l.name}` : `Enable ${l.name}`}
											onClick={() => updateLight(l.id, { enabled: !l.enabled })}
											style={{ backgroundColor: l.enabled ? l.color : 'transparent' }}
											className={`h-2.5 w-2.5 shrink-0 rounded-full border transition-opacity ${
												l.enabled
													? 'border-border-strong'
													: 'border-ink-faint border-dashed opacity-50'
											}`}
										/>
										<button
											type="button"
											onClick={() => setSelectedLightId(l.id)}
											className={`min-w-0 truncate text-[10px] ${
												l.enabled ? '' : 'line-through opacity-50'
											}`}
										>
											{l.name}
										</button>
										<span className="font-mono-num shrink-0 text-[9px] opacity-70">
											{l.intensity.toFixed(1)}
										</span>
									</div>
								)
							})}
							<button
								type="button"
								disabled={activeDoc.relight.lights.length >= 6}
								title={t('addLight')}
								aria-label={t('addLight')}
								onClick={addLight}
								className="border-border-subtle bg-surface hover:bg-hover text-ink-muted hover:text-ink flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded border disabled:opacity-35"
							>
								<Plus className="h-3 w-3" aria-hidden="true" />
							</button>
						</div>

						{/* Dedicated Selected Light Editor */}
						{selectedLight && (
							<div className="bg-surface border-border-subtle space-y-1.5 rounded-md border p-2">
								<div className="flex items-center justify-between gap-1">
									<div className="flex min-w-0 items-center gap-1.5">
										<input
											id={`relight-light-en-${selectedLight.id}`}
											name={`lightEnabled_${selectedLight.id}`}
											aria-label={selectedLight.name}
											type="checkbox"
											checked={selectedLight.enabled}
											onChange={(e) => updateLight(selectedLight.id, { enabled: e.target.checked })}
											className="shrink-0"
										/>
										<RelightIcon icon={selectedLightKindIcon} active className="h-3 w-3 shrink-0" />
										<span className="text-ink truncate text-[10.5px] font-semibold">
											{selectedLight.name}
										</span>
									</div>
									<div className="flex shrink-0 items-center gap-0.5">
										<button
											type="button"
											title={t('duplicateLight')}
											aria-label={t('duplicateLight')}
											disabled={activeDoc.relight.lights.length >= 6}
											onClick={() => duplicateLight(selectedLight.id)}
											className="text-ink-faint hover:bg-hover hover:text-ink rounded p-1 disabled:opacity-30"
										>
											<Copy className="h-2.5 w-2.5" aria-hidden="true" />
										</button>
										<button
											type="button"
											title={t('delete')}
											aria-label={t('delete')}
											onClick={() => removeLight(selectedLight.id)}
											className="text-ink-faint hover:bg-hover hover:text-danger rounded p-1"
										>
											<Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
										</button>
									</div>
								</div>

								<div className="flex items-center justify-between gap-1.5">
									<div className="ds-segmented flex items-center" role="group">
										{(
											[
												['point', 'light-point', t('optLightPoint')],
												['directional', 'light-dir', t('optLightDir')],
												['rim', 'light-rim', t('optLightRim')]
											] as const
										).map(([kindVal, ic, lbl]) => (
											<button
												key={kindVal}
												type="button"
												aria-pressed={selectedLight.kind === kindVal}
												title={lbl}
												aria-label={lbl}
												onClick={() => updateLight(selectedLight.id, { kind: kindVal }, true)}
												className="ds-segmented-btn h-[22px] w-6 justify-center p-0"
											>
												<RelightIcon
													icon={ic}
													active={selectedLight.kind === kindVal}
													className="h-3.5 w-3.5"
												/>
											</button>
										))}
									</div>

									<div className="flex items-center gap-1">
										<ColorDotPicker
											id={`relight-light-color-${selectedLight.id}`}
											name={`lightColor_${selectedLight.id}`}
											label={`${selectedLight.name} color`}
											value={selectedLight.color}
											onChange={(hex) => updateLight(selectedLight.id, { color: hex })}
										/>
										<span className="bg-border-subtle mx-0.5 h-3 w-px" aria-hidden="true" />
										{KELVIN_GEL_SWATCHES.map((sw) => (
											<button
												key={sw.label}
												type="button"
												title={`${sw.label} (${sw.hex})`}
												onClick={() => updateLight(selectedLight.id, { color: sw.hex }, true)}
												style={{ backgroundColor: sw.hex }}
												className={`h-3 w-3 rounded-full border transition-transform hover:scale-110 ${
													selectedLight.color.toLowerCase() === sw.hex.toLowerCase()
														? 'border-border-strong ring-border-strong ring-1'
														: 'border-border-strong'
												}`}
											/>
										))}
									</div>
								</div>

								<div className="space-y-1 text-[10px]">
									<StudioSlider
										label={t('lightIntensity')}
										value={selectedLight.intensity}
										defaultValue={1.15}
										min={0}
										max={3}
										step={0.05}
										decimals={1}
										onChange={(v) => updateLight(selectedLight.id, { intensity: v })}
										onCommit={() => commitHistory('Light Intensity', 'relight')}
										labelClassName="text-ink-muted w-[56px] shrink-0 whitespace-nowrap"
										readoutClassName="font-mono-num w-8 shrink-0 text-right"
									/>
									<StudioSlider
										label={t('lightHeightZ')}
										title={`Light Z: ${selectedLight.z.toFixed(2)}`}
										value={selectedLight.z}
										defaultValue={0.72}
										min={0}
										max={1.6}
										step={0.01}
										onChange={(v) => updateLight(selectedLight.id, { z: v })}
										onCommit={() => commitHistory('Move 3D Light Z', 'relight')}
										labelClassName="text-ink-muted w-[56px] shrink-0 whitespace-nowrap"
										readoutClassName="font-mono-num w-8 shrink-0 text-right"
									/>
									<StudioSlider
										label={t('lightSpecular')}
										value={selectedLight.specular}
										defaultValue={0}
										min={0}
										max={2}
										step={0.05}
										decimals={1}
										onChange={(v) => updateLight(selectedLight.id, { specular: v })}
										onCommit={() => commitHistory('Light Specular', 'relight')}
										labelClassName="text-ink-muted w-[56px] shrink-0 whitespace-nowrap"
										readoutClassName="font-mono-num w-8 shrink-0 text-right"
									/>
								</div>

								{activeDoc.layers.length > 1 && (
									<div className="pt-0.5">
										<button
											type="button"
											aria-expanded={selectedLightLinksExpanded}
											onClick={() =>
												setExpandedLightLinksId(
													selectedLightLinksExpanded ? null : selectedLight.id
												)
											}
											className={`flex items-center gap-1 text-[9.5px] ${
												selectedLightLinkedCount > 0
													? 'text-accent-ink font-medium'
													: 'text-ink-faint hover:text-ink'
											}`}
										>
											{selectedLightLinksExpanded ? (
												<ChevronDown className="h-2.5 w-2.5" aria-hidden="true" />
											) : (
												<ChevronRight className="h-2.5 w-2.5" aria-hidden="true" />
											)}
											<span>
												{t('lightLinkLabel')}:{' '}
												{selectedLightLinkedCount > 0
													? `${selectedLightLinkedCount}/${activeDoc.layers.length}`
													: t('lightLinkAll')}
											</span>
										</button>
										{selectedLightLinksExpanded && (
											<div className="flex flex-wrap items-center gap-1 pt-1 text-[9.5px]">
												<button
													type="button"
													onClick={() =>
														updateLight(selectedLight.id, { affectedLayerIds: undefined }, true)
													}
													className={`rounded px-1.5 py-0.5 ${
														selectedLightLinkedCount === 0
															? 'bg-accent text-on-accent font-semibold'
															: 'bg-elevated text-ink-muted hover:text-ink'
													}`}
												>
													{t('lightLinkAll')}
												</button>
												{activeDoc.layers.map((lay) => {
													const linked = selectedLight.affectedLayerIds?.includes(lay.id) ?? false
													return (
														<button
															key={lay.id}
															type="button"
															onClick={() => {
																const cur = selectedLight.affectedLayerIds ?? []
																const next = linked
																	? cur.filter((id) => id !== lay.id)
																	: [...cur, lay.id]
																updateLight(
																	selectedLight.id,
																	{ affectedLayerIds: next.length > 0 ? next : undefined },
																	true
																)
															}}
															className={`max-w-[110px] truncate rounded px-1.5 py-0.5 ${
																linked
																	? 'bg-accent-soft text-accent-ink font-medium'
																	: 'bg-elevated text-ink-muted hover:text-ink'
															}`}
														>
															{lay.name}
														</button>
													)
												})}
											</div>
										)}
									</div>
								)}
							</div>
						)}

						{/* Scene Ambient (always balanced right alongside Key/Fill lights) */}
						<div className="border-border-subtle border-t pt-1.5">
							<StudioSlider
								label={t('ambientLight')}
								value={activeDoc.relight.ambientIntensity}
								defaultValue={0.42}
								min={0}
								max={1}
								step={0.02}
								onChange={(v) => updateRelight({ ambientIntensity: v })}
								onCommit={() => commitHistory('Relight 3D', 'relight')}
								labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
								readoutClassName="font-mono-num w-8 shrink-0 text-right"
								trailing={
									<ColorDotPicker
										id="relight-ambient-color"
										name="relightAmbientColor"
										label={t('ambientLight')}
										value={activeDoc.relight.ambientColor}
										onChange={(hex) => updateRelight({ ambientColor: hex })}
									/>
								}
							/>
						</div>

						{activeDoc.layers.length > 1 && (
							<div className="pt-0.5">
								<DepthSliceGizmo
									layers={activeDoc.layers}
									selectedLayerId={activeDoc.selectedLayerId}
									lights={activeDoc.relight.lights}
									selectedLightId={activeSelectedLightId}
									layerDepthSpread={layerDepthSpread}
									onSelectLight={(id) => setSelectedLightId(id)}
									onUpdateLightZ={(id, z) => updateLight(id, { z }, false)}
									onCommitLightZ={() => commitHistory('Move 3D Light Z', 'relight')}
								/>
							</div>
						)}
					</div>
				)}

				{activeSubTab === 'surface' && (
					<div className="space-y-1.5">
						<StudioSlider
							label={t('roughness')}
							value={activeDoc.relight.roughness}
							defaultValue={0.78}
							min={0.04}
							max={1}
							step={0.02}
							onChange={(v) => updateRelight({ roughness: v })}
							onCommit={() => commitHistory('Relight 3D', 'relight')}
							labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
							readoutClassName="font-mono-num w-8 shrink-0 text-right"
						/>
						<StudioSlider
							label={t('metallic')}
							value={globalMetallic}
							defaultValue={0}
							min={0}
							max={1}
							step={0.02}
							onChange={(v) => updateRelight({ metallic: v })}
							onCommit={() => commitHistory('Relight 3D', 'relight')}
							labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
							readoutClassName="font-mono-num w-8 shrink-0 text-right"
						/>
						<StudioSlider
							label={t('normalStrength')}
							value={activeDoc.relight.normalStrength}
							defaultValue={0.85}
							min={0.2}
							max={2}
							step={0.05}
							onChange={(v) => updateRelight({ normalStrength: v })}
							onCommit={() => commitHistory('Relight 3D', 'relight')}
							labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
							readoutClassName="font-mono-num w-8 shrink-0 text-right"
						/>

						<div className="flex flex-wrap gap-1 pt-0.5">
							<TogglePill
								label={t('castShadows')}
								active={castShadowsOn}
								onClick={() => updateRelight({ castShadows: !castShadowsOn }, true)}
							/>
							<TogglePill
								label={t('depthBumpFallback')}
								active={Boolean(activeDoc.relight.bumpFromDepth)}
								onClick={() =>
									updateRelight({ bumpFromDepth: !activeDoc.relight.bumpFromDepth }, true)
								}
							/>
						</div>

						<StudioSlider
							label={t('depthRelief')}
							value={activeDoc.relight.depthHeightScale ?? 0.14}
							defaultValue={0.14}
							min={0}
							max={0.35}
							step={0.01}
							onChange={(v) => updateRelight({ depthHeightScale: v })}
							onCommit={() => commitHistory('Relight 3D', 'relight')}
							labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
							readoutClassName="font-mono-num w-8 shrink-0 text-right"
						/>
						<StudioSlider
							label={t('layerDepthSpread')}
							title={tr(
								'Separates layer planes along Z so lights can slip behind foreground cutouts and cast shadows.'
							)}
							value={layerDepthSpread}
							defaultValue={DEFAULT_LAYER_DEPTH_SPREAD}
							min={0}
							max={1}
							step={0.02}
							onChange={(v) => updateRelight({ layerDepthSpread: v })}
							onCommit={() => commitHistory('Relight 3D', 'relight')}
							labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
							readoutClassName="font-mono-num w-8 shrink-0 text-right"
						/>
						{castShadowsOn && layerDepthSpread > 0.005 && (
							<div className="space-y-1 text-[10px]">
								<StudioSlider
									label={t('shadowStrength')}
									value={shadowStrength}
									defaultValue={DEFAULT_SHADOW_STRENGTH}
									min={0}
									max={1}
									step={0.01}
									onChange={(v) => updateRelight({ shadowStrength: v })}
									onCommit={() => commitHistory('Relight 3D', 'relight')}
									labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
									readoutClassName="font-mono-num w-8 shrink-0 text-right"
								/>
								<StudioSlider
									label={t('shadowSoftness')}
									value={shadowSoftness}
									defaultValue={DEFAULT_SHADOW_SOFTNESS}
									min={0.1}
									max={1.2}
									step={0.05}
									onChange={(v) => updateRelight({ shadowSoftness: v })}
									onCommit={() => commitHistory('Relight 3D', 'relight')}
									labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
									readoutClassName="font-mono-num w-8 shrink-0 text-right"
								/>
							</div>
						)}

						{/* Sub-Disclosure 1: Advanced Look-Dev & Normals */}
						<div className="border-border-subtle/70 border-t pt-1">
							<button
								type="button"
								aria-expanded={advancedPbrOpen}
								onClick={() => setAdvancedPbrOpen((v) => !v)}
								className="text-ink-faint hover:text-ink flex w-full items-center gap-1 py-0.5 text-[10px] font-medium"
							>
								{advancedPbrOpen ? (
									<ChevronDown className="h-3 w-3" aria-hidden="true" />
								) : (
									<ChevronRight className="h-3 w-3" aria-hidden="true" />
								)}
								<span>{t('relightAdvancedPbr')}</span>
								{advancedPbrActive && (
									<span className="bg-accent ml-auto h-1.5 w-1.5 rounded-full" />
								)}
							</button>

							{advancedPbrOpen && (
								<div className="space-y-1.5 pt-1.5">
									<label
										htmlFor="relight-tone-mapper"
										className="flex items-center justify-between gap-2 text-[10.5px]"
									>
										<span className="text-ink-muted shrink-0">{t('toneMapperLabel')}</span>
										<select
											id="relight-tone-mapper"
											name="relightToneMapper"
											value={activeDoc.relight.toneMapper ?? 'pbr-neutral'}
											onChange={(e) =>
												updateRelight({ toneMapper: e.target.value as ToneMapperMode }, true)
											}
											className="ds-select h-6 px-1.5 py-0 text-[10.5px]"
										>
											<option value="aces">{tr('ACES Filmic')}</option>
											<option value="agx">{tr('AgX (Vivid)')}</option>
											<option value="pbr-neutral">{tr('Khronos PBR Neutral')}</option>
											<option value="reinhard">Reinhard</option>
											<option value="linear">{tr('Linear (Raw)')}</option>
										</select>
									</label>
									<StudioSlider
										label={t('clearcoat')}
										value={activeDoc.relight.clearcoat ?? 0}
										defaultValue={0}
										min={0}
										max={1}
										step={0.02}
										onChange={(v) => updateRelight({ clearcoat: v })}
										onCommit={() => commitHistory('Relight Clearcoat', 'relight')}
										labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
										readoutClassName="font-mono-num w-8 shrink-0 text-right"
									/>
									{(activeDoc.relight.clearcoat ?? 0) > 0.01 && (
										<StudioSlider
											label={t('clearcoatRoughness')}
											value={activeDoc.relight.clearcoatRoughness ?? 0.15}
											defaultValue={0.15}
											min={0.04}
											max={0.8}
											step={0.02}
											onChange={(v) => updateRelight({ clearcoatRoughness: v })}
											onCommit={() => commitHistory('Relight Coat Roughness', 'relight')}
											labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
											readoutClassName="font-mono-num w-8 shrink-0 text-right"
										/>
									)}
									<StudioSlider
										label={t('subsurface')}
										value={activeDoc.relight.subsurface ?? 0}
										defaultValue={0}
										min={0}
										max={1}
										step={0.02}
										onChange={(v) => updateRelight({ subsurface: v })}
										onCommit={() => commitHistory('Relight Subsurface', 'relight')}
										labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
										readoutClassName="font-mono-num w-7 shrink-0 text-right"
										trailing={
											<ColorDotPicker
												id="relight-subsurface-color"
												name="relightSubsurfaceColor"
												label={t('subsurface')}
												value={activeDoc.relight.subsurfaceColor ?? '#ff6b4a'}
												onChange={(hex) => updateRelight({ subsurfaceColor: hex })}
											/>
										}
									/>
									<StudioSlider
										label={t('microBump')}
										value={activeDoc.relight.microBump ?? 0}
										defaultValue={0}
										min={0}
										max={1}
										step={0.02}
										onChange={(v) => updateRelight({ microBump: v })}
										onCommit={() => commitHistory('Relight Micro-Bump', 'relight')}
										labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
										readoutClassName="font-mono-num w-8 shrink-0 text-right"
									/>
									<StudioSlider
										label={t('selfShadows')}
										value={activeDoc.relight.selfShadowStrength ?? 0}
										defaultValue={0}
										min={0}
										max={1}
										step={0.02}
										onChange={(v) => updateRelight({ selfShadowStrength: v })}
										onCommit={() => commitHistory('Relight Self-Shadows', 'relight')}
										labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
										readoutClassName="font-mono-num w-8 shrink-0 text-right"
									/>
									<StudioSlider
										label={t('ssaoStrength')}
										value={activeDoc.relight.ssaoStrength ?? 0}
										defaultValue={0}
										min={0}
										max={1}
										step={0.02}
										onChange={(v) => updateRelight({ ssaoStrength: v })}
										onCommit={() => commitHistory('Relight SSAO', 'relight')}
										labelClassName="text-ink-muted w-[86px] shrink-0 truncate"
										readoutClassName="font-mono-num w-8 shrink-0 text-right"
									/>
									<div className="flex flex-wrap gap-1 pt-0.5">
										<TogglePill
											label={t('flipNormalX')}
											active={Boolean(activeDoc.relight.flipNormalX)}
											onClick={() =>
												updateRelight({ flipNormalX: !activeDoc.relight.flipNormalX }, true)
											}
										/>
										<TogglePill
											label={t('flipNormalY')}
											active={Boolean(activeDoc.relight.flipNormalY)}
											onClick={() =>
												updateRelight({ flipNormalY: !activeDoc.relight.flipNormalY }, true)
											}
										/>
									</div>
								</div>
							)}
						</div>

						{/* Sub-Disclosure 2: Selected Layer Override */}
						{selectedLayer && (
							<div className="border-border-subtle/70 border-t pt-1">
								<div className="flex items-center justify-between gap-1">
									<button
										type="button"
										aria-expanded={layerMatOpen}
										onClick={() => setLayerMatOpen((v) => !v)}
										className="text-ink-faint hover:text-ink flex min-w-0 flex-1 items-center gap-1 py-0.5 text-[10px] font-medium"
									>
										{layerMatOpen ? (
											<ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
										) : (
											<ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
										)}
										<span className="truncate">
											{t('layerLabel')} · {selectedLayer.name}
										</span>
										<span className="font-mono-num text-ink-faint ml-auto text-[9px]">
											{hasLayerOverride
												? t('relightCustomBadge')
												: `${t('zDepthShort')} ${selectedLayer.zDepth.toFixed(2)}`}
										</span>
									</button>
									{hasLayerOverride && (
										<button
											type="button"
											title={t('resetAlign')}
											onClick={() => updateLayerRelight(selectedLayer.id, undefined, true)}
											className="text-ink-faint hover:text-accent p-0.5"
										>
											<RotateCcw className="h-3 w-3" aria-hidden="true" />
										</button>
									)}
								</div>

								{layerMatOpen && (
									<div className="space-y-1.5 pt-1.5">
										<div className="flex flex-wrap items-center gap-1">
											<TogglePill
												label={t('receiveLight')}
												active={selectedLayer.relight?.enabled !== false}
												onClick={() =>
													updateLayerRelight(
														selectedLayer.id,
														{ enabled: selectedLayer.relight?.enabled === false },
														true
													)
												}
											/>
											<TogglePill
												label={t('castsShadow')}
												active={selectedLayer.relight?.castShadow !== false}
												onClick={() =>
													updateLayerRelight(
														selectedLayer.id,
														{ castShadow: selectedLayer.relight?.castShadow === false },
														true
													)
												}
											/>
										</div>
										<StudioSlider
											label={t('zDepth')}
											title={tr('0 = front (closest to camera), 1 = back wall')}
											value={selectedLayer.zDepth}
											defaultValue={0.5}
											min={0}
											max={1}
											step={0.01}
											onChange={(v) => updateLayer(selectedLayer.id, { zDepth: v })}
											onCommit={() => commitHistory('Layer Depth Z', 'relight')}
											className="flex items-center gap-1.5 text-[10px]"
											labelClassName="text-ink-muted w-[78px] shrink-0 truncate"
											readoutClassName="font-mono-num w-8 shrink-0 text-right"
										/>
										<StudioSlider
											label={t('lightMix')}
											value={selectedLayer.relight?.intensity ?? 1}
											defaultValue={1}
											min={0}
											max={2}
											step={0.05}
											onChange={(v) => updateLayerRelight(selectedLayer.id, { intensity: v })}
											onCommit={() => commitHistory('Layer Relight', 'relight')}
											className="flex items-center gap-1.5 text-[10px]"
											labelClassName="text-ink-muted w-[78px] shrink-0 truncate"
											readoutClassName="font-mono-num w-8 shrink-0 text-right"
										/>
										<StudioSlider
											label={t('roughness')}
											value={selectedLayer.relight?.roughness ?? activeDoc.relight.roughness}
											defaultValue={activeDoc.relight.roughness}
											displayOverride={
												selectedLayer.relight?.roughness !== undefined
													? selectedLayer.relight.roughness.toFixed(2)
													: 'auto'
											}
											min={0.04}
											max={1}
											step={0.02}
											onChange={(v) => updateLayerRelight(selectedLayer.id, { roughness: v })}
											onCommit={() => commitHistory('Layer Relight', 'relight')}
											className="flex items-center gap-1 text-[10px]"
											labelClassName="text-ink-muted w-[78px] shrink-0 truncate"
											readoutClassName="font-mono-num text-ink-muted w-8 shrink-0 text-right"
											trailing={
												selectedLayer.relight?.roughness !== undefined ? (
													<button
														type="button"
														aria-label={tr('Reset layer roughness')}
														onClick={() =>
															updateLayerRelight(selectedLayer.id, { roughness: undefined }, true)
														}
														className="text-ink-muted hover:text-ink"
													>
														<X className="h-2.5 w-2.5" aria-hidden="true" />
													</button>
												) : undefined
											}
										/>
										<StudioSlider
											label={t('metallic')}
											value={selectedLayer.relight?.metallic ?? globalMetallic}
											defaultValue={globalMetallic}
											displayOverride={
												selectedLayer.relight?.metallic !== undefined
													? selectedLayer.relight.metallic.toFixed(2)
													: 'auto'
											}
											min={0}
											max={1}
											step={0.02}
											onChange={(v) => updateLayerRelight(selectedLayer.id, { metallic: v })}
											onCommit={() => commitHistory('Layer Relight', 'relight')}
											className="flex items-center gap-1 text-[10px]"
											labelClassName="text-ink-muted w-[78px] shrink-0 truncate"
											readoutClassName="font-mono-num text-ink-muted w-8 shrink-0 text-right"
											trailing={
												selectedLayer.relight?.metallic !== undefined ? (
													<button
														type="button"
														aria-label={tr('Reset layer metallic')}
														onClick={() =>
															updateLayerRelight(selectedLayer.id, { metallic: undefined }, true)
														}
														className="text-ink-muted hover:text-ink"
													>
														<X className="h-2.5 w-2.5" aria-hidden="true" />
													</button>
												) : undefined
											}
										/>
									</div>
								)}
							</div>
						)}
					</div>
				)}

				{activeSubTab === 'lens' && (
					<div className="space-y-2">
						<div className="flex flex-wrap gap-1">
							<TogglePill
								label={t('dofEnabled')}
								active={activeDoc.depthFx.dofEnabled}
								onClick={() => updateDepthFx({ dofEnabled: !activeDoc.depthFx.dofEnabled }, true)}
							/>
							<TogglePill
								label={t('fogEnabled')}
								active={activeDoc.depthFx.fogEnabled}
								onClick={() => updateDepthFx({ fogEnabled: !activeDoc.depthFx.fogEnabled }, true)}
							/>
						</div>

						{activeDoc.depthFx.dofEnabled && (
							<div className="space-y-1.5 pt-0.5">
								<StudioSlider
									label={t('focusDepth')}
									value={activeDoc.depthFx.focusDepth}
									defaultValue={0.5}
									min={0}
									max={1}
									step={0.01}
									onChange={(v) => updateDepthFx({ focusDepth: v })}
									onCommit={() => commitHistory('Depth Focus', 'relight')}
									labelClassName="text-ink-muted w-[76px] shrink-0 truncate"
									readoutClassName="font-mono-num w-8 text-right"
									trailing={
										<button
											type="button"
											aria-pressed={pickingFocus}
											title={t('pickFocusHint')}
											onClick={() => setPickingFocus(!pickingFocus)}
											className={`ds-btn h-5 px-1.5 text-[10px] ${
												pickingFocus ? 'ds-btn-primary' : 'ds-btn-secondary'
											}`}
										>
											<Crosshair className="h-2.5 w-2.5" aria-hidden="true" />
											<span>{t('pickFocus')}</span>
										</button>
									}
								/>
								<StudioSlider
									label={t('maxBlur')}
									value={activeDoc.depthFx.maxBlurPx}
									defaultValue={12}
									min={1}
									max={28}
									step={1}
									decimals={0}
									unit="px"
									onChange={(v) => updateDepthFx({ maxBlurPx: v })}
									onCommit={() => commitHistory('Depth Blur', 'relight')}
									labelClassName="text-ink-muted w-[76px] shrink-0 truncate"
									readoutClassName="font-mono-num w-9 text-right"
								/>
							</div>
						)}

						{activeDoc.depthFx.fogEnabled && (
							<div className="space-y-1.5 pt-0.5">
								<StudioSlider
									label={t('fogDensity')}
									value={activeDoc.depthFx.fogDensity}
									defaultValue={0.25}
									min={0}
									max={1}
									step={0.02}
									onChange={(v) => updateDepthFx({ fogDensity: v })}
									onCommit={() => commitHistory('Depth Fog', 'relight')}
									labelClassName="text-ink-muted w-[76px] shrink-0 truncate"
									readoutClassName="font-mono-num w-8 text-right"
									trailing={
										<ColorDotPicker
											id="relight-fog-color"
											name="relightFogColor"
											label={t('fogEnabled')}
											value={activeDoc.depthFx.fogColor}
											onChange={(hex) => updateDepthFx({ fogColor: hex })}
											onBlur={() => commitHistory('Fog Color', 'relight')}
										/>
									}
								/>
								<StudioSlider
									label={t('fogStart')}
									title={tr('Normalized distance where depth fog begins (0 = near, 1 = far)')}
									value={activeDoc.depthFx.fogStart ?? 0.2}
									defaultValue={0.2}
									min={0}
									max={0.95}
									step={0.02}
									onChange={(v) => updateDepthFx({ fogStart: v })}
									onCommit={() => commitHistory('Depth Fog Start', 'relight')}
									labelClassName="text-ink-muted w-[76px] shrink-0 truncate"
									readoutClassName="font-mono-num w-8 text-right"
								/>
							</div>
						)}

						{/* Cross-Bridge to Per-Layer Optical & Depth Live Filters */}
						{selectedLayer && (
							<div className="border-border-subtle space-y-1.5 border-t pt-2">
								<span className="text-ink-faint block text-[9.5px] font-semibold tracking-wide uppercase">
									{t('relightLayerOpticalFilters')}
								</span>
								<div className="flex flex-wrap gap-1">
									{(
										[
											['depth-bokeh', 'Depth Bokeh (f/)'],
											['depth-haze', 'Depth Haze'],
											['tilt-shift', 'Tilt-Shift'],
											['lens-vignette', 'Vignette'],
											['chromatic-aberration', 'Chromatic']
										] as const
									).map(([filterType, label]) => {
										const existing = selectedLayer.filters?.find((f) => f.type === filterType)
										const isActive = Boolean(existing?.enabled)
										return (
											<button
												key={filterType}
												type="button"
												title={
													existing
														? `Open ${label} controls on ${selectedLayer.name}`
														: `Add live ${label} filter to ${selectedLayer.name}`
												}
												onClick={() => {
													if (existing) {
														setFocusedFilterId(existing.id)
													} else {
														addLayerFilter(selectedLayer.id, filterType)
													}
													setActiveOpCard('filters')
												}}
												className={`h-6 rounded px-2 text-[10px] font-medium transition-colors ${
													isActive
														? 'bg-accent-soft text-accent-ink'
														: 'border-border-subtle bg-surface text-ink-muted hover:bg-hover hover:text-ink border'
												}`}
											>
												{isActive ? '● ' : '+ '}
												{label}
											</button>
										)
									})}
								</div>
							</div>
						)}
					</div>
				)}

				{activeSubTab === 'maps' && (
					<div className="space-y-2">
						<StudioSlider
							label={t('delightGpuSlider')}
							value={activeDoc.relight.delightStrength ?? 0}
							defaultValue={0}
							min={0}
							max={1}
							step={0.02}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(v) => updateRelight({ delightStrength: v })}
							onCommit={() => commitHistory('De-Light Shadows', 'relight')}
							labelClassName="text-ink-muted shrink-0 whitespace-nowrap"
							readoutClassName="font-mono-num w-9 text-right"
						/>

						{selectedLayer?.perception.albedoDataUrl ? (
							<div className="bg-surface border-border-subtle flex items-center justify-between rounded border px-2 py-1 text-[10px]">
								<span className="text-accent-ink font-semibold">{t('delightActiveBadge')}</span>
								<button
									type="button"
									title={t('clearMap')}
									onClick={() => clearPerceptionMap(selectedLayer.id, 'albedo')}
									className="text-ink-faint hover:text-danger flex items-center gap-0.5"
								>
									<X className="h-3 w-3" aria-hidden="true" />
									<span>{tr('Clear')}</span>
								</button>
							</div>
						) : (
							selectedLayer?.srcDataUrl && (
								<button
									type="button"
									disabled={Boolean(busyJob)}
									onClick={() => void generatePbrMap(selectedLayer.id, 'albedo', '1K')}
									className="ds-btn ds-btn-secondary h-6 w-full justify-center gap-1.5 text-[10.5px] disabled:opacity-40"
								>
									<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
									<span>{t('delightAiBtn')}</span>
									<span className="font-mono-num text-ink-muted text-[9.5px]">
										(~
										{formatUsd(
											estimateRequestCost({
												resolution: '1K',
												layerCount: 1,
												effort: 'high',
												webSearch: false,
												promptChars: 520
											})
										)}
										)
									</span>
								</button>
							)
						)}

						{allRasterLayers.length >= 2 && (
							<div className="border-border-subtle/70 space-y-1.5 border-t pt-1.5 text-[10px]">
								<div className="grid grid-cols-2 gap-1">
									<button
										type="button"
										disabled={Boolean(busyJob) || batchNormalsTargets.length === 0}
										title={
											batchNormalsTargets.length > 0
												? `~${formatUsd(singleMap1kCost * batchNormalsTargets.length)}`
												: tr('All visible layers already have normals')
										}
										onClick={() =>
											void generatePerceptionMapsBatch(
												batchNormalsTargets.map((l) => l.id),
												'normals',
												'1K'
											)
										}
										className="ds-btn ds-btn-secondary h-6 justify-center gap-1 px-1.5 text-[10px] disabled:opacity-40"
									>
										<Sparkles className="text-accent h-2.5 w-2.5 shrink-0" aria-hidden="true" />
										<span className="truncate">
											{tr('Normals (')}
											{batchNormalsTargets.length})
											{batchNormalsTargets.length > 0
												? ` · ${formatUsd(singleMap1kCost * batchNormalsTargets.length)}`
												: ''}
										</span>
									</button>
									<button
										type="button"
										disabled={Boolean(busyJob) || batchDepthTargets.length === 0}
										title={
											batchDepthTargets.length > 0
												? `~${formatUsd(singleMap1kCost * batchDepthTargets.length)}`
												: tr('All visible layers already have depth')
										}
										onClick={() =>
											void generatePerceptionMapsBatch(
												batchDepthTargets.map((l) => l.id),
												'depth',
												'1K'
											)
										}
										className="ds-btn ds-btn-secondary h-6 justify-center gap-1 px-1.5 text-[10px] disabled:opacity-40"
									>
										<Sparkles className="text-accent h-2.5 w-2.5 shrink-0" aria-hidden="true" />
										<span className="truncate">
											{tr('Depth (')}
											{batchDepthTargets.length})
											{batchDepthTargets.length > 0
												? ` · ${formatUsd(singleMap1kCost * batchDepthTargets.length)}`
												: ''}
										</span>
									</button>
								</div>
								{mapDonor && mapShareTargets.length > 0 && (
									<button
										type="button"
										onClick={() =>
											copyPerceptionMaps(
												mapDonor.id,
												mapShareTargets.map((l) => l.id)
											)
										}
										className="ds-btn ds-btn-secondary h-6 w-full justify-start truncate px-2 text-[10px]"
										title={`Reuse "${mapDonor.name}" maps across ${mapShareTargets.length} layer(s) with no API calls`}
									>
										{mapShareTargets.every((l) => Boolean(l.perception.normalDataUrl))
											? t('resyncMaps')
											: tr('Reuse')}{' '}
										“{mapDonor.name}” → {mapShareTargets.length}{' '}
										{selectedRasterLayers.length > 1 ? tr('selected') : tr('visible')} ($0)
									</button>
								)}
							</div>
						)}
					</div>
				)}
			</div>

			{/* Pinned Sticky Action Bar: Presets + Context AI Polish / Gen N+D */}
			<div className="border-border-subtle bg-toolbar/65 shrink-0 border-t px-2 py-1.5">
				<div ref={actionBarRef} className="relative flex items-center gap-1.5">
					<button
						type="button"
						aria-expanded={presetPopoverOpen}
						title={tr('Choose, save, or edit lighting presets')}
						onClick={() => {
							setPolishPopoverOpen(false)
							setPresetPopoverOpen((v) => !v)
							if (presetPopoverOpen) setPresetEditMode(false)
						}}
						className={`flex h-[26px] min-w-0 flex-1 items-center gap-1.5 rounded border px-2 text-[10.5px] transition-colors ${
							presetPopoverOpen
								? 'border-border-strong bg-surface text-ink'
								: 'border-border-subtle bg-surface text-ink-muted hover:bg-hover hover:text-ink'
						}`}
					>
						{activePresetBuiltIn && !builtInOverrides.has(activePresetBuiltIn) ? (
							<PresetSphereIcon preset={activePresetBuiltIn} className="h-3.5 w-3.5 shrink-0" />
						) : (
							<CustomPresetSphere
								primary={activeLightSwatch}
								secondary={activeDoc.relight.ambientColor}
								className="h-3.5 w-3.5"
							/>
						)}
						<span className="min-w-0 flex-1 truncate text-left font-medium">
							{activePresetLabel ?? t('presets')}
						</span>
						{userOnlyPresets.length > 0 && (
							<span className="font-mono-num text-ink-faint text-[9px]">
								+{userOnlyPresets.length}
							</span>
						)}
						<ChevronDown className="text-ink-faint h-3 w-3 shrink-0" aria-hidden="true" />
					</button>

					{needsMapsOnSelected ? (
						<button
							type="button"
							disabled={Boolean(busyJob)}
							title={`${t('generateNormalsDepth')} (~${formatUsd(singleMap1kCost)})`}
							onClick={() =>
								void executeAiAction({
									action: 'normals',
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
							className="ds-btn ds-btn-primary h-[26px] shrink-0 gap-1 px-2 text-[10.5px] disabled:opacity-40"
						>
							<Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
							<span>{tr('Gen N+D')}</span>
						</button>
					) : (
						<div className="flex shrink-0 items-center">
							<button
								type="button"
								disabled={Boolean(busyJob)}
								title={`${t('renderPolish')} (${polishRes} · ${polishEffort === 'high' ? 'Deep' : 'Fast'} · ~${formatUsd(polishEstCost)})`}
								onClick={() => void triggerRenderPolish()}
								className="ds-btn ds-btn-secondary h-[26px] gap-1 rounded-r-none border-r-0 px-2 text-[10.5px] disabled:opacity-40"
							>
								<Sparkles className="text-accent h-3 w-3 shrink-0" aria-hidden="true" />
								<span>{tr('AI Polish')}</span>
							</button>
							<button
								type="button"
								aria-expanded={polishPopoverOpen}
								aria-label={tr('AI Polish prompt & options')}
								title={tr('Steer AI Polish prompt, background lock, resolution & effort')}
								onClick={() => {
									setPresetPopoverOpen(false)
									setPresetEditMode(false)
									setPolishPopoverOpen((v) => !v)
								}}
								className={`ds-btn relative h-[26px] w-5 justify-center rounded-l-none p-0 ${
									polishPopoverOpen ? 'ds-btn-primary' : 'ds-btn-secondary'
								}`}
							>
								<ChevronDown className="h-3 w-3" aria-hidden="true" />
								{polishPrompt.trim().length > 0 && !polishPopoverOpen && (
									<span className="bg-accent absolute top-1 right-0.5 h-1.5 w-1.5 rounded-full" />
								)}
							</button>
						</div>
					)}

					{/* Floating AI Polish Steering Popover */}
					{polishPopoverOpen && (
						<div className="bg-panel border-border-strong absolute right-0 bottom-full left-0 z-30 mb-1 space-y-2 rounded-md border p-2 text-[10.5px] shadow-lg">
							<div className="flex items-center justify-between">
								<span className="text-ink-faint text-[9.5px] font-semibold tracking-wider uppercase">
									{tr('AI Polish Direction')}
								</span>
								{polishPrompt.trim().length > 0 && (
									<button
										type="button"
										onClick={() => setPolishPrompt('')}
										className="text-ink-faint hover:text-ink text-[9.5px]"
									>
										{tr('Clear')}
									</button>
								)}
							</div>

							<textarea
								rows={2}
								value={polishPrompt}
								placeholder={tr(
									'Optional steering (e.g. keep backdrop neutral grey, warm key on face only…)'
								)}
								onChange={(e) => setPolishPrompt(e.target.value)}
								onKeyDown={(e) => {
									if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
										e.preventDefault()
										void triggerRenderPolish()
									}
								}}
								className="bg-surface border-border-strong w-full resize-none rounded border px-2 py-1 text-[10.5px] leading-snug"
							/>

							<div className="flex flex-wrap items-center justify-between gap-1">
								<TogglePill
									label="Lock BG"
									title={tr(
										'Prevent NB3 from recoloring or tinting the backdrop / background wall'
									)}
									active={polishLockBg}
									onClick={() => setPolishLockBg((v) => !v)}
								/>
								<div className="flex items-center gap-1">
									<div
										className="ds-segmented flex items-center"
										role="group"
										aria-label={tr('Resolution')}
									>
										{(['1K', '2K'] as const).map((tier) => (
											<button
												key={tier}
												type="button"
												aria-pressed={polishRes === tier}
												onClick={() => setPolishRes(tier)}
												className="ds-segmented-btn h-5 px-1.5 text-[9.5px]"
											>
												{tier}
											</button>
										))}
									</div>
									<div
										className="ds-segmented flex items-center"
										role="group"
										aria-label={tr('Effort')}
									>
										{(
											[
												['minimal', 'Fast'],
												['high', 'Deep']
											] as const
										).map(([eff, lbl]) => (
											<button
												key={eff}
												type="button"
												aria-pressed={polishEffort === eff}
												onClick={() => setPolishEffort(eff)}
												className="ds-segmented-btn h-5 px-1.5 text-[9.5px]"
											>
												{lbl}
											</button>
										))}
									</div>
								</div>
							</div>

							<button
								type="button"
								disabled={Boolean(busyJob)}
								onClick={() => void triggerRenderPolish()}
								className="ds-btn ds-btn-primary h-7 w-full justify-center gap-1.5 text-[11px] disabled:opacity-40"
							>
								<Sparkles className="h-3 w-3" aria-hidden="true" />
								<span>{tr('Run AI Polish')}</span>
								<span className="font-mono-num text-[10px] opacity-85">
									(~{formatUsd(polishEstCost)})
								</span>
							</button>
						</div>
					)}

					{/* Floating Preset Picker + Discreet Edit/Save Drawer */}
					{presetPopoverOpen && (
						<div className="bg-panel border-border-strong absolute right-0 bottom-full left-0 z-30 mb-1 space-y-2 rounded-md border p-2 shadow-lg">
							<div className="flex items-center justify-between">
								<span className="text-ink-faint text-[9.5px] font-semibold tracking-wider uppercase">
									{t('presets')}
								</span>
								<button
									type="button"
									aria-pressed={presetEditMode}
									title={tr('Add, overwrite, rename, or delete presets')}
									onClick={() => setPresetEditMode((v) => !v)}
									className={`flex h-5 items-center gap-1 rounded px-1.5 text-[9.5px] transition-colors ${
										presetEditMode
											? 'bg-accent-soft text-accent-ink font-semibold'
											: 'text-ink-muted hover:bg-hover hover:text-ink'
									}`}
								>
									<RelightIcon icon="presets-edit" active={presetEditMode} className="h-3 w-3" />
									<span>{presetEditMode ? t('relightDone') : t('relightEdit')}</span>
								</button>
							</div>

							{/* 5 Built-in Mood Spheres */}
							<div className="ds-segmented grid w-full grid-cols-5">
								{BUILTIN_PRESETS.map((preset) => {
									const override = builtInOverrides.get(preset.id)
									return (
										<button
											key={preset.id}
											type="button"
											title={override ? `${preset.label} (Customized)` : preset.label}
											onClick={() => {
												if (override) {
													applyCustomRelightSettings(override.relight, override.name)
												} else {
													applyLightingPreset(preset.id)
												}
												setActivePresetLabel(preset.label)
												setActivePresetBuiltIn(preset.id)
												if (!presetEditMode) setPresetPopoverOpen(false)
											}}
											className="ds-segmented-btn relative h-auto flex-col gap-0.5 px-0.5 py-1 text-[9.5px]"
										>
											{override ? (
												<CustomPresetSphere
													primary={override.swatchPrimary}
													secondary={override.swatchSecondary}
													className="h-4 w-4"
												/>
											) : (
												<PresetSphereIcon preset={preset.id} className="h-4 w-4 shrink-0" />
											)}
											<span className="truncate">{preset.label}</span>
											{override && (
												<span className="bg-accent absolute top-1 right-1 h-1 w-1 rounded-full" />
											)}
										</button>
									)
								})}
							</div>

							{/* Custom User Presets */}
							{userOnlyPresets.length > 0 && !presetEditMode && (
								<div className="flex flex-wrap gap-1">
									{userOnlyPresets.map((preset) => (
										<button
											key={preset.id}
											type="button"
											onClick={() => {
												applyCustomRelightSettings(preset.relight, preset.name)
												setActivePresetLabel(preset.name)
												setActivePresetBuiltIn(null)
												setPresetPopoverOpen(false)
											}}
											className="border-border-subtle bg-surface hover:bg-hover flex h-6 max-w-[122px] items-center gap-1.5 rounded border px-1.5 text-[10px]"
										>
											<CustomPresetSphere
												primary={preset.swatchPrimary}
												secondary={preset.swatchSecondary}
												className="h-3 w-3"
											/>
											<span className="truncate">{preset.name}</span>
										</button>
									))}
								</div>
							)}

							{/* Hidden Edit / Add / Overwrite Controls */}
							{presetEditMode && (
								<div className="border-border-subtle space-y-2 border-t pt-2 text-[10px]">
									<div className="flex items-center gap-1">
										<input
											type="text"
											value={newPresetName}
											maxLength={28}
											placeholder={tr('Save current rig as…')}
											onChange={(e) => setNewPresetName(e.target.value)}
											onKeyDown={(e) => {
												if (e.key === 'Enter') {
													e.preventDefault()
													handleSaveNewPreset()
												}
											}}
											className="bg-surface border-border-strong min-w-0 flex-1 rounded border px-2 py-0.5 text-[10.5px]"
										/>
										<button
											type="button"
											onClick={handleSaveNewPreset}
											className="ds-btn ds-btn-primary h-6 shrink-0 gap-1 px-2 text-[10px]"
										>
											<Plus className="h-3 w-3" aria-hidden="true" />
											<span>{tr('Save')}</span>
										</button>
									</div>

									<div className="space-y-1">
										<div className="text-ink-faint text-[9px] font-semibold uppercase">
											{t('relightOverwriteBuiltIn')}
										</div>
										<div className="grid grid-cols-5 gap-1">
											{BUILTIN_PRESETS.map((preset) => {
												const isCustom = builtInOverrides.has(preset.id)
												return (
													<div key={preset.id} className="flex flex-col gap-0.5">
														<button
															type="button"
															title={`Overwrite "${preset.label}" with current rig`}
															onClick={() => handleOverwriteBuiltIn(preset.id, preset.label)}
															className={`h-5 truncate rounded border px-1 text-[9px] transition-colors ${
																isCustom
																	? 'bg-accent-soft text-accent-ink border-transparent font-medium'
																	: 'border-border-subtle bg-surface text-ink-muted hover:bg-hover hover:text-ink'
															}`}
														>
															{preset.label}
														</button>
														{isCustom && (
															<button
																type="button"
																title={`Restore default "${preset.label}"`}
																onClick={() => handleRestoreBuiltIn(preset.id)}
																className="text-ink-faint hover:text-ink flex items-center justify-center gap-0.5 text-[8.5px]"
															>
																<RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
																<span>{tr('Reset')}</span>
															</button>
														)}
													</div>
												)
											})}
										</div>
									</div>

									{userOnlyPresets.length > 0 && (
										<div className="border-border-subtle space-y-1 border-t pt-1.5">
											<div className="text-ink-faint text-[9px] font-semibold uppercase">
												{t('relightCustomPresets')}
											</div>
											{userOnlyPresets.map((preset) => {
												const isEditing = editingPresetId === preset.id
												return (
													<div
														key={preset.id}
														className="bg-surface border-border-subtle flex items-center gap-1 rounded border px-1.5 py-0.5"
													>
														<CustomPresetSphere
															primary={preset.swatchPrimary}
															secondary={preset.swatchSecondary}
															className="h-3 w-3"
														/>
														{isEditing ? (
															<input
																type="text"
																autoFocus
																maxLength={28}
																value={editingPresetName}
																onChange={(e) => setEditingPresetName(e.target.value)}
																onBlur={() => handleCommitRenamePreset(preset)}
																onKeyDown={(e) => {
																	if (e.key === 'Enter') handleCommitRenamePreset(preset)
																	if (e.key === 'Escape') setEditingPresetId(null)
																}}
																className="bg-well border-border-strong min-w-0 flex-1 rounded border px-1 py-px text-[10px]"
															/>
														) : (
															<button
																type="button"
																title={tr('Click to rename preset')}
																onClick={() => {
																	setEditingPresetId(preset.id)
																	setEditingPresetName(preset.name)
																}}
																className="min-w-0 flex-1 truncate text-left text-[10px] hover:underline"
															>
																{preset.name}
															</button>
														)}
														{isEditing ? (
															<button
																type="button"
																title={tr('Save name')}
																onClick={() => handleCommitRenamePreset(preset)}
																className="text-accent p-0.5"
															>
																<Check className="h-3 w-3" aria-hidden="true" />
															</button>
														) : (
															<button
																type="button"
																title={tr('Update with current rig')}
																onClick={() => handleUpdateCustomPreset(preset)}
																className="text-ink-muted hover:text-accent p-0.5"
															>
																<RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
															</button>
														)}
														<button
															type="button"
															title={tr('Delete preset')}
															onClick={() =>
																setCustomPresets((prev) =>
																	removeCustomLightingPreset(prev, preset.id)
																)
															}
															className="text-ink-faint hover:text-danger p-0.5"
														>
															<Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
														</button>
													</div>
												)
											})}
										</div>
									)}
								</div>
							)}
						</div>
					)}
				</div>
			</div>
		</div>
	)
}
