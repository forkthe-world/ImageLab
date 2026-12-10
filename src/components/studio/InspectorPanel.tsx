// Contextual Right Inspector Panel
// --------------------------------
// Description: Four-tab studio inspector for Nano Banana 3 AI Studio, Layer/Text/Color, 3D Relight & Depth FX, and 14-slot Refs & Brand Kit.

import {
	ChevronDown,
	ChevronRight,
	Copy,
	Crosshair,
	Palette,
	Plus,
	Sparkles,
	SunMedium,
	Trash2,
	Upload,
	X
} from 'lucide-react'
import { useRef, useState } from 'react'
import { getEffectiveKey, getProviderCapabilities } from '../../lib/aiClient'
import { useT } from '../../lib/i18n'
import { normalizeSelectedIds } from '../../lib/layerSelection'
import { fileToDataUrl } from '../../lib/localFiles'
import {
	DEFAULT_LAYER_DEPTH_SPREAD,
	DEFAULT_SHADOW_SOFTNESS,
	DEFAULT_SHADOW_STRENGTH,
	computeLayerBaseZ
} from '../../lib/webgl/pbrMath'
import {
	ASPECT_RATIOS,
	computeCanvasDims,
	estimateRequestCost,
	formatUsd,
	RESOLUTION_TIERS
} from '../../lib/pricing'
import type {
	AiActionKind,
	AspectRatio,
	ReasoningEffort,
	ReferenceSlot,
	ResolutionTier,
	ToneMapperMode,
	ViewChannel
} from '../../lib/types'
import { getActiveDocument, useStudioStore, type InspectorTab } from '../../store/studioStore'
import { DepthSliceGizmo } from './DepthSliceGizmo'
import { LayerInspectorTab } from './inspector/LayerInspectorTab'
import { ChannelIcon, PresetSphereIcon } from './StudioIcons'
import { StudioSlider } from './StudioSlider'
import { exportActiveDoodleDataUrl, getActiveCompositor } from './Viewport'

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

const PROMPT_PRESETS = [
	{
		label: 'Product RGBA',
		action: 'generate' as const,
		prompt: 'Studio product shot of a matte brushed-aluminum espresso maker, crisp rim lighting'
	},
	{
		label: '3-Layer Poster',
		action: 'explode' as const,
		prompt:
			'Minimalist Swiss poster with warm travertine wall, botanical fern, and bold title "TERRA"'
	},
	{
		label: 'Isometric Diorama',
		action: 'generate' as const,
		prompt: 'Isometric architectural clay & warm wood studio room cutaway on clean backdrop'
	},
	{
		label: 'Brand Recolor',
		action: 'edit' as const,
		prompt:
			'Recolor the selected subject using the pinned Brand Kit HEX palette, keeping lighting intact'
	}
] as const

export function InspectorPanel() {
	const t = useT()
	const rightPanelOpen = useStudioStore((s) => s.rightPanelOpen)
	const inspectorTab = useStudioStore((s) => s.inspectorTab)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const settings = useStudioStore((s) => s.settings)
	const selectedLightId = useStudioStore((s) => s.selectedLightId)
	const busyJob = useStudioStore((s) => s.busyJob)
	const lastError = useStudioStore((s) => s.lastError)
	const usageLedger = useStudioStore((s) => s.usageLedger)
	const eyedropperHex = useStudioStore((s) => s.eyedropperHex)

	const setInspectorTab = useStudioStore((s) => s.setInspectorTab)
	const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen)
	const setSelectedLightId = useStudioStore((s) => s.setSelectedLightId)
	const clearError = useStudioStore((s) => s.clearError)
	const updateLayer = useStudioStore((s) => s.updateLayer)
	const updateRelight = useStudioStore((s) => s.updateRelight)
	const addLight = useStudioStore((s) => s.addLight)
	const updateLight = useStudioStore((s) => s.updateLight)
	const removeLight = useStudioStore((s) => s.removeLight)
	const duplicateLight = useStudioStore((s) => s.duplicateLight)
	const pickingFocus = useStudioStore((s) => s.pickingFocus)
	const setPickingFocus = useStudioStore((s) => s.setPickingFocus)
	const applyLightingPreset = useStudioStore((s) => s.applyLightingPreset)
	const updateDepthFx = useStudioStore((s) => s.updateDepthFx)
	const addReference = useStudioStore((s) => s.addReference)
	const removeReference = useStudioStore((s) => s.removeReference)
	const toggleReference = useStudioStore((s) => s.toggleReference)
	const updateReferenceRole = useStudioStore((s) => s.updateReferenceRole)
	const addSwatch = useStudioStore((s) => s.addSwatch)
	const removeSwatch = useStudioStore((s) => s.removeSwatch)
	const addBrandFont = useStudioStore((s) => s.addBrandFont)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)

	const action = useStudioStore((s) => s.aiAction)
	const setAction = useStudioStore((s) => s.setAiAction)
	const aiInputSource = useStudioStore((s) => s.aiInputSource)
	const setAiInputSource = useStudioStore((s) => s.setAiInputSource)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const viewChannel = useStudioStore((s) => s.viewChannel)
	const setViewChannel = useStudioStore((s) => s.setViewChannel)
	const toggleInspectChannel = useStudioStore((s) => s.toggleInspectChannel)
	const generatePbrMap = useStudioStore((s) => s.generatePbrMap)
	const clearPerceptionMap = useStudioStore((s) => s.clearPerceptionMap)
	const runRelightPolish = useStudioStore((s) => s.runRelightPolish)
	const updateLayerRelight = useStudioStore((s) => s.updateLayerRelight)
	const copyPerceptionMaps = useStudioStore((s) => s.copyPerceptionMaps)
	const generatePerceptionMapsBatch = useStudioStore((s) => s.generatePerceptionMapsBatch)
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)

	const [prompt, setPrompt] = useState('')
	const [resolution, setResolution] = useState<ResolutionTier>(settings.defaultResolution)
	const [aspectRatio, setAspectRatio] = useState<AspectRatio>(activeDoc.aspectRatio)
	const [customW, setCustomW] = useState(1024)
	const [customH, setCustomH] = useState(1024)
	const [useCustomPx, setUseCustomPx] = useState(false)
	const [layerCount, setLayerCount] = useState(3)
	const [transparent, setTransparent] = useState(true)
	const [effort, setEffort] = useState<ReasoningEffort>(settings.defaultEffort)
	const [webSearch, setWebSearch] = useState(settings.webSearchEnabled)
	const [continueTurn, setContinueTurn] = useState(true)
	const [bytePreserve, setBytePreserve] = useState(true)
	const [seedStr, setSeedStr] = useState('')
	const [showThoughtTrace, setShowThoughtTrace] = useState(false)
	const [newSwatchHex, setNewSwatchHex] = useState('#2563eb')
	const [newSwatchName, setNewSwatchName] = useState('Accent')
	const [newFontName, setNewFontName] = useState('')

	const refUploadRef = useRef<HTMLInputElement>(null)

	if (!rightPanelOpen) return null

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
	const caps = getProviderCapabilities(settings.provider)
	const hasKey = Boolean(getEffectiveKey(settings.provider, settings))
	const estCost = estimateRequestCost({
		resolution,
		layerCount: action === 'explode' ? layerCount : 1,
		effort,
		webSearch,
		promptChars: prompt.length
	})
	const dims = computeCanvasDims(aspectRatio, resolution)
	const latestUsage = usageLedger[0]

	const tabs: Array<{ id: InspectorTab; label: string }> = [
		{ id: 'ai', label: t('tabAi') },
		{ id: 'layer', label: t('tabLayer') },
		{ id: 'relight', label: t('tabRelight') },
		{ id: 'refs', label: `${t('tabRefs')} (${activeDoc.references.length}/14)` }
	]

	const aiActions: Array<{ id: AiActionKind; label: string }> = [
		{ id: 'generate', label: t('aiActionGenerate') },
		{ id: 'explode', label: t('aiActionExplode') },
		{ id: 'edit', label: t('aiActionEdit') },
		{ id: 'cutout', label: t('aiActionCutout') },
		{ id: 'normals', label: t('aiActionNormals') },
		{ id: 'depth', label: t('aiActionDepth') },
		{ id: 'segmentation', label: t('aiActionSegmentation') },
		{ id: 'upscale', label: t('aiActionUpscale') },
		{ id: 'svg_layering', label: t('aiActionSvg') }
	]

	const handleRunAi = async () => {
		const parsedSeed = seedStr.trim() ? Number(seedStr) : undefined
		let canvasSnapshotDataUrl: string | undefined
		if (aiInputSource === 'canvas' && action !== 'generate' && action !== 'svg_layering') {
			const comp = getActiveCompositor()
			if (comp) {
				canvasSnapshotDataUrl = await comp.exportCanvasDataUrl(activeDoc, false)
			}
		}
		await executeAiAction({
			action,
			prompt,
			resolution,
			aspectRatio,
			customWidth: caps.customPixelSize && useCustomPx ? customW : undefined,
			customHeight: caps.customPixelSize && useCustomPx ? customH : undefined,
			transparent,
			effort,
			webSearch,
			continueConversation: continueTurn,
			bytePreserveMask: bytePreserve,
			layerCount,
			seed: Number.isFinite(parsedSeed) ? parsedSeed : undefined,
			doodleDataUrl: exportActiveDoodleDataUrl(),
			canvasSnapshotDataUrl
		})
	}

	const handleRefFiles = async (files: FileList | null) => {
		if (!files) return
		for (const file of Array.from(files)) {
			if (!file.type.startsWith('image/')) continue
			const dataUrl = await fileToDataUrl(file)
			addReference({
				label: file.name.replace(/\.[^.]+$/, ''),
				role: 'style',
				dataUrl,
				enabled: true
			})
		}
	}

	return (
		<aside
			aria-label="Studio Inspector"
			className="floating-panel flex w-[308px] shrink-0 flex-col overflow-hidden text-xs select-none"
		>
			{/* Inspector tabs */}
			<div className="border-border-subtle bg-toolbar border-b p-1 text-[11px]">
				<div className="ds-segmented grid w-full grid-cols-4">
					{tabs.map((tb) => (
						<button
							key={tb.id}
							type="button"
							aria-selected={inspectorTab === tb.id}
							onClick={() => setInspectorTab(tb.id)}
							className="ds-segmented-btn truncate px-1 text-center"
						>
							{tb.label}
						</button>
					))}
				</div>
			</div>

			<div className="flex-1 space-y-3 overflow-y-auto p-3">
				{lastError && (
					<div className="border-danger/50 bg-danger/10 text-danger flex items-start justify-between gap-2 rounded border p-2 text-[11px]">
						<span>{lastError}</span>
						<button type="button" onClick={clearError} className="underline">
							×
						</button>
					</div>
				)}

				{/* TAB 1: AI STUDIO */}
				{inspectorTab === 'ai' && (
					<div className="space-y-3">
						<div className="grid grid-cols-3 gap-1">
							{aiActions.map((act) => {
								const disabled = act.id === 'svg_layering' && !caps.svgLayering
								return (
									<button
										key={act.id}
										type="button"
										aria-disabled={disabled}
										title={disabled ? t('geminiDirectOnly') : act.label}
										onClick={() => !disabled && setAction(act.id)}
										className={`rounded border px-1.5 py-1 text-[11px] font-medium ${
											action === act.id
												? 'bg-amber-soft border-amber text-amber'
												: disabled
													? 'border-border-subtle opacity-40'
													: 'bg-surface border-border-subtle hover:bg-hover'
										}`}
									>
										{act.label}
									</button>
								)
							})}
						</div>

						{!caps.svgLayering && (
							<p className="text-ink-faint text-[10px]">{t('geminiDirectOnly')}</p>
						)}

						<textarea
							rows={4}
							value={prompt}
							onChange={(e) => setPrompt(e.target.value)}
							placeholder={t('promptPlaceholder')}
							className="bg-surface border-border-strong w-full resize-y rounded border p-2 text-xs"
						/>

						{/* One-click Prompt Presets */}
						<div className="flex flex-wrap gap-1">
							{PROMPT_PRESETS.map((pr) => (
								<button
									key={pr.label}
									type="button"
									onClick={() => {
										setAction(pr.action)
										setPrompt(pr.prompt)
									}}
									className="bg-elevated hover:bg-hover rounded px-1.5 py-0.5 text-[10px]"
								>
									{pr.label}
								</button>
							))}
						</div>

						{action !== 'generate' && action !== 'svg_layering' && (
							<div className="bg-surface border-border-subtle flex items-center justify-between rounded border p-1 text-[11px]">
								<button
									type="button"
									onClick={() => setAiInputSource('layer')}
									className={`flex-1 rounded py-0.5 ${
										aiInputSource === 'layer'
											? 'bg-accent text-on-accent font-medium'
											: 'text-ink-muted'
									}`}
								>
									{t('inputSourceLayer')}
								</button>
								<button
									type="button"
									onClick={() => setAiInputSource('canvas')}
									className={`flex-1 rounded py-0.5 ${
										aiInputSource === 'canvas'
											? 'bg-accent text-on-accent font-medium'
											: 'text-ink-muted'
									}`}
								>
									{t('inputSourceCanvas')}
								</button>
							</div>
						)}

						{/* Quick brand swatch chips */}
						{activeDoc.brandKit.swatches.length > 0 && (
							<div className="flex flex-wrap gap-1">
								{activeDoc.brandKit.swatches.map((sw) => (
									<button
										key={sw.id}
										type="button"
										onClick={() => setPrompt((p) => (p ? `${p} ${sw.hex}` : sw.hex))}
										className="bg-surface border-border-subtle hover:bg-hover flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px]"
									>
										<span
											className="inline-block h-2.5 w-2.5 rounded-full"
											style={{ backgroundColor: sw.hex }}
										/>
										<span>{sw.hex}</span>
									</button>
								))}
							</div>
						)}

						<div className="grid grid-cols-2 gap-2">
							<label className="space-y-1">
								<span className="text-ink-muted block text-[11px]">{t('resolution')}</span>
								<select
									value={resolution}
									onChange={(e) => setResolution(e.target.value as ResolutionTier)}
									className="bg-surface border-border-subtle w-full rounded border px-2 py-1"
								>
									{RESOLUTION_TIERS.map((r) => (
										<option key={r} value={r}>
											{r}
										</option>
									))}
								</select>
							</label>
							<label className="space-y-1">
								<span className="text-ink-muted block text-[11px]">{t('aspectRatio')}</span>
								<select
									value={aspectRatio}
									onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
									disabled={caps.customPixelSize && useCustomPx}
									className="bg-surface border-border-subtle w-full rounded border px-2 py-1"
								>
									{ASPECT_RATIOS.map((ar) => (
										<option key={ar} value={ar}>
											{ar}
										</option>
									))}
								</select>
							</label>
						</div>

						<div className="text-ink-faint font-mono-num flex items-center justify-between text-[10px]">
							<span>
								Target:{' '}
								{useCustomPx && caps.customPixelSize
									? `${customW}×${customH}`
									: `${dims.width}×${dims.height}`}{' '}
								px
							</span>
							{caps.customPixelSize && (
								<label className="flex items-center gap-1">
									<input
										type="checkbox"
										checked={useCustomPx}
										onChange={(e) => setUseCustomPx(e.target.checked)}
									/>
									<span>Custom px</span>
								</label>
							)}
						</div>

						{caps.customPixelSize && useCustomPx && (
							<div className="grid grid-cols-2 gap-2">
								<input
									type="number"
									min={512}
									max={5632}
									step={32}
									value={customW}
									onChange={(e) => setCustomW(Number(e.target.value))}
									className="bg-surface border-border-subtle rounded border px-2 py-1"
								/>
								<input
									type="number"
									min={512}
									max={5632}
									step={32}
									value={customH}
									onChange={(e) => setCustomH(Number(e.target.value))}
									className="bg-surface border-border-subtle rounded border px-2 py-1"
								/>
							</div>
						)}

						{action === 'explode' && (
							<StudioSlider
								label={t('layerCount')}
								value={layerCount}
								defaultValue={3}
								min={3}
								max={6}
								step={1}
								decimals={0}
								onChange={(v) => setLayerCount(v)}
								labelClassName="text-ink-muted"
								trackClassName="w-28"
								readoutClassName="font-mono-num w-6 text-right"
							/>
						)}

						<div className="grid grid-cols-2 gap-2">
							<label className="space-y-1">
								<span className="text-ink-muted block text-[11px]">{t('thinkingEffort')}</span>
								<select
									value={effort}
									onChange={(e) => setEffort(e.target.value as ReasoningEffort)}
									className="bg-surface border-border-subtle w-full rounded border px-2 py-1"
								>
									<option value="none">none</option>
									<option value="minimal">minimal</option>
									<option value="high">high</option>
								</select>
							</label>
							<label className="space-y-1">
								<span className="text-ink-muted block text-[11px]">{t('seedOptional')}</span>
								<input
									type="number"
									value={seedStr}
									onChange={(e) => setSeedStr(e.target.value)}
									placeholder="auto"
									className="bg-surface border-border-subtle w-full rounded border px-2 py-1"
								/>
							</label>
						</div>

						<div className="space-y-1.5 text-[11px]">
							<label className="flex items-center gap-2">
								<input
									type="checkbox"
									checked={transparent}
									onChange={(e) => setTransparent(e.target.checked)}
								/>
								<span>{t('transparentRgba')}</span>
							</label>
							<label className="flex items-center gap-2">
								<input
									type="checkbox"
									checked={webSearch}
									onChange={(e) => setWebSearch(e.target.checked)}
								/>
								<span>{t('webSearch')} (+$0.014)</span>
							</label>
							<label className="flex items-center gap-2">
								<input
									type="checkbox"
									checked={continueTurn}
									onChange={(e) => setContinueTurn(e.target.checked)}
								/>
								<span>
									{t('continueTurn')} ({activeDoc.conversation.length})
								</span>
							</label>
							{action === 'edit' && (
								<label className="flex items-center gap-2">
									<input
										type="checkbox"
										checked={bytePreserve}
										onChange={(e) => setBytePreserve(e.target.checked)}
									/>
									<span>{t('bytePreserveMask')}</span>
								</label>
							)}
						</div>

						{hasKey ? (
							<button
								type="button"
								disabled={Boolean(busyJob)}
								onClick={() => void handleRunAi()}
								className="bg-amber text-on-accent flex w-full items-center justify-center gap-2 rounded py-2 font-semibold disabled:opacity-50"
							>
								<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
								<span>
									{t('runAi')} · {t('estimatedCost')} {formatUsd(estCost)}
								</span>
							</button>
						) : (
							<button
								type="button"
								onClick={() => setSettingsOpen(true)}
								className="bg-amber-soft text-amber border-amber w-full rounded border py-2 font-medium"
							>
								{t('openSettingsForKeys')}
							</button>
						)}

						{/* Visual thinking trace */}
						{latestUsage && (
							<div className="border-border-subtle bg-surface rounded border p-2 text-[11px]">
								<button
									type="button"
									onClick={() => setShowThoughtTrace(!showThoughtTrace)}
									className="flex w-full items-center justify-between font-medium"
								>
									<span>{t('thinkingTrace')}</span>
									{showThoughtTrace ? (
										<ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
									) : (
										<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
									)}
								</button>
								<div className="font-mono-num text-ink-muted mt-1 flex justify-between text-[10px]">
									<span>
										{latestUsage.resolution} · {latestUsage.imageTokens} img tok
									</span>
									<span>
										{formatUsd(latestUsage.costUsd)} · {(latestUsage.durationMs / 1000).toFixed(1)}s
									</span>
								</div>
								{showThoughtTrace && (
									<p className="text-ink-muted mt-1.5 max-h-32 overflow-y-auto text-[10px] whitespace-pre-wrap">
										{latestUsage.reasoningText || 'Encrypted thought signature preserved.'}
									</p>
								)}
							</div>
						)}
					</div>
				)}

				{/* TAB 2: LAYER / COLOR / TEXT */}
				{inspectorTab === 'layer' && <LayerInspectorTab />}

				{/* TAB 3: RELIGHT 3D & DEPTH FX */}
				{inspectorTab === 'relight' && (
					<div className="space-y-3">
						{selectedLayer && !selectedLayer.perception.normalDataUrl && (
							<div className="bg-amber-soft border-amber/40 space-y-1.5 rounded border p-2 text-[11px]">
								<p>{t('needsNormalsHint')}</p>
								<button
									type="button"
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
									className="bg-amber text-on-accent w-full rounded py-1 font-medium"
								>
									{t('generateNormalsDepth')}
								</button>
							</div>
						)}

						{/* Quick Inspect (2 crisp rows so labels never truncate) */}
						<div className="bg-surface border-border-subtle space-y-1 rounded border p-1.5">
							<div className="text-ink-muted text-[10px] font-semibold uppercase">
								{t('quickInspect')}
							</div>
							<div className="space-y-1">
								<div className="ds-segmented grid w-full grid-cols-3">
									{(
										[
											['composite', t('channelComposite'), true],
											[
												'albedo',
												t('channelAlbedo'),
												Boolean(selectedLayer?.perception.albedoDataUrl)
											],
											[
												'normals',
												t('channelNormals'),
												Boolean(selectedLayer?.perception.normalDataUrl)
											]
										] as Array<[ViewChannel, string, boolean]>
									).map(([ch, label, has]) => (
										<button
											key={ch}
											type="button"
											aria-pressed={viewChannel === ch}
											onClick={() =>
												ch === 'composite'
													? setViewChannel('composite')
													: toggleInspectChannel(ch, selectedLayer?.id)
											}
											className="ds-segmented-btn px-1 text-[10px]"
										>
											<ChannelIcon
												channel={ch}
												className={`h-3.5 w-3.5 shrink-0 ${has ? '' : 'opacity-55'}`}
											/>
											<span>{label}</span>
											{ch !== 'composite' && has && (
												<span className="bg-accent inline-block h-1.5 w-1.5 shrink-0 rounded-full" />
											)}
										</button>
									))}
								</div>
								<div className="ds-segmented grid w-full grid-cols-2">
									{(
										[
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
											onClick={() => toggleInspectChannel(ch, selectedLayer?.id)}
											className="ds-segmented-btn px-1 text-[10px]"
										>
											<ChannelIcon
												channel={ch}
												className={`h-3.5 w-3.5 shrink-0 ${has ? '' : 'opacity-55'}`}
											/>
											<span>{label}</span>
											{has && (
												<span className="bg-accent inline-block h-1.5 w-1.5 shrink-0 rounded-full" />
											)}
										</button>
									))}
								</div>
							</div>
						</div>

						{/* Remove Original Shadows (De-Light) */}
						<div className="bg-surface border-border-subtle space-y-1.5 rounded border p-2 text-[11px]">
							<div className="flex items-center justify-between gap-1">
								<span className="text-ink-muted text-[10px] font-semibold uppercase">
									{t('delightSectionTitle')}
								</span>
								{selectedLayer?.perception.albedoDataUrl ? (
									<div className="flex shrink-0 items-center gap-1">
										<span className="text-accent-ink text-[9.5px] font-semibold">
											{t('delightActiveBadge')}
										</span>
										<button
											type="button"
											title={t('clearMap')}
											onClick={() => clearPerceptionMap(selectedLayer.id, 'albedo')}
											className="text-ink-faint hover:text-danger"
										>
											<X className="h-3 w-3" aria-hidden="true" />
										</button>
									</div>
								) : (
									<span className="text-ink-faint shrink-0 text-[9.5px]">
										{t('delightRawBadge')}
									</span>
								)}
							</div>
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
							{selectedLayer?.srcDataUrl && !selectedLayer.perception.albedoDataUrl && (
								<button
									type="button"
									disabled={Boolean(busyJob)}
									onClick={() => void generatePbrMap(selectedLayer.id, 'albedo', '1K')}
									className="ds-btn ds-btn-primary h-7 w-full justify-center gap-1.5 text-[11px] disabled:opacity-40"
								>
									<Sparkles className="h-3 w-3" aria-hidden="true" />
									<span>{t('delightAiBtn')}</span>
									<span className="font-mono-num text-[10px] opacity-85">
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
							)}
						</div>

						<label className="flex items-center justify-between font-medium">
							<span>{t('lightingEnabled')}</span>
							<input
								type="checkbox"
								checked={activeDoc.relight.enabled}
								onChange={(e) => updateRelight({ enabled: e.target.checked }, true)}
							/>
						</label>

						<label className="flex items-center justify-between text-[11px]">
							<span className="text-ink-muted">{t('depthBumpFallback')}</span>
							<input
								type="checkbox"
								checked={activeDoc.relight.bumpFromDepth}
								onChange={(e) => updateRelight({ bumpFromDepth: e.target.checked }, true)}
							/>
						</label>

						<div className="ds-segmented grid w-full grid-cols-5">
							{(['studio', 'golden', 'cyber', 'noir', 'flat'] as const).map((preset) => (
								<button
									key={preset}
									type="button"
									onClick={() => applyLightingPreset(preset)}
									className="ds-segmented-btn h-auto flex-col gap-0.5 px-0.5 py-1 text-[9.5px] capitalize"
								>
									<PresetSphereIcon preset={preset} className="h-4 w-4 shrink-0" />
									<span>{preset}</span>
								</button>
							))}
						</div>

						<div className="space-y-1.5 text-[11px]">
							<StudioSlider
								label={t('ambientLight')}
								value={activeDoc.relight.ambientIntensity}
								defaultValue={0.28}
								min={0}
								max={1}
								step={0.02}
								onChange={(v) => updateRelight({ ambientIntensity: v })}
								onCommit={() => commitHistory('Relight 3D', 'relight')}
								labelClassName="text-ink-muted w-24 truncate"
								readoutClassName="font-mono-num w-8 text-right"
								trailing={
									<input
										type="color"
										value={activeDoc.relight.ambientColor}
										onChange={(e) => updateRelight({ ambientColor: e.target.value })}
										className="h-5 w-6 border-0 bg-transparent"
									/>
								}
							/>
							<StudioSlider
								label={t('roughness')}
								value={activeDoc.relight.roughness}
								defaultValue={0.35}
								min={0.04}
								max={1}
								step={0.02}
								onChange={(v) => updateRelight({ roughness: v })}
								onCommit={() => commitHistory('Relight 3D', 'relight')}
								labelClassName="text-ink-muted w-24 truncate"
								readoutClassName="font-mono-num w-8 text-right"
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
								labelClassName="text-ink-muted w-24 truncate"
								readoutClassName="font-mono-num w-8 text-right"
							/>
							<StudioSlider
								label={t('normalStrength')}
								value={activeDoc.relight.normalStrength}
								defaultValue={1}
								min={0.2}
								max={2}
								step={0.05}
								onChange={(v) => updateRelight({ normalStrength: v })}
								onCommit={() => commitHistory('Relight 3D', 'relight')}
								labelClassName="text-ink-muted w-24 truncate"
								readoutClassName="font-mono-num w-8 text-right"
							/>
							<StudioSlider
								label={t('depthRelief')}
								value={activeDoc.relight.depthHeightScale ?? 0.14}
								defaultValue={0.14}
								min={0}
								max={0.35}
								step={0.01}
								onChange={(v) => updateRelight({ depthHeightScale: v })}
								onCommit={() => commitHistory('Relight 3D', 'relight')}
								labelClassName="text-ink-muted w-24 truncate"
								readoutClassName="font-mono-num w-8 text-right"
							/>
							<StudioSlider
								label={t('layerDepthSpread')}
								title="Separates layer planes along Z using each layer's Depth Z so lights can slip behind foreground cutouts and cast shadows."
								value={layerDepthSpread}
								defaultValue={DEFAULT_LAYER_DEPTH_SPREAD}
								min={0}
								max={1}
								step={0.02}
								onChange={(v) => updateRelight({ layerDepthSpread: v })}
								onCommit={() => commitHistory('Relight 3D', 'relight')}
								labelClassName="text-ink-muted w-24 truncate"
								readoutClassName="font-mono-num w-8 text-right"
							/>
							<label className="flex items-center justify-between pt-0.5 text-[11px]">
								<span className="text-ink-muted">{t('castShadows')}</span>
								<input
									type="checkbox"
									checked={castShadowsOn}
									onChange={(e) => updateRelight({ castShadows: e.target.checked }, true)}
								/>
							</label>
							{castShadowsOn && layerDepthSpread > 0.005 && (
								<div className="grid grid-cols-2 gap-2 text-[10px]">
									<StudioSlider
										label={t('shadowStrength')}
										value={shadowStrength}
										defaultValue={DEFAULT_SHADOW_STRENGTH}
										min={0}
										max={1}
										step={0.01}
										onChange={(v) => updateRelight({ shadowStrength: v })}
										onCommit={() => commitHistory('Relight 3D', 'relight')}
										className="flex items-center gap-1 text-[10px]"
										labelClassName="text-ink-muted shrink-0"
										readoutClassName="font-mono-num w-7 text-right"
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
										className="flex items-center gap-1 text-[10px]"
										labelClassName="text-ink-muted shrink-0"
										readoutClassName="font-mono-num w-7 text-right"
									/>
								</div>
							)}
							<div className="flex items-center gap-3 pt-0.5">
								<label className="flex items-center gap-1.5 text-[11px]">
									<input
										type="checkbox"
										checked={Boolean(activeDoc.relight.flipNormalX)}
										onChange={(e) => updateRelight({ flipNormalX: e.target.checked }, true)}
									/>
									<span className="text-ink-muted">{t('flipNormalX')}</span>
								</label>
								<label className="flex items-center gap-1.5 text-[11px]">
									<input
										type="checkbox"
										checked={Boolean(activeDoc.relight.flipNormalY)}
										onChange={(e) => updateRelight({ flipNormalY: e.target.checked }, true)}
									/>
									<span className="text-ink-muted">{t('flipNormalY')}</span>
								</label>
							</div>

							{/* Look-Dev: Tone Mapper, Clearcoat, Subsurface, Micro-Bump, Self-Shadow, SSAO */}
							<div className="border-border-subtle space-y-1.5 border-t pt-2">
								<label className="flex items-center justify-between gap-2 text-[11px]">
									<span className="text-ink-muted shrink-0">{t('toneMapperLabel')}</span>
									<select
										value={activeDoc.relight.toneMapper ?? 'aces'}
										onChange={(e) =>
											updateRelight({ toneMapper: e.target.value as ToneMapperMode }, true)
										}
										className="ds-select px-1.5 py-0.5 text-[11px]"
									>
										<option value="aces">ACES Filmic</option>
										<option value="agx">AgX (Vivid)</option>
										<option value="pbr-neutral">Khronos PBR Neutral</option>
										<option value="reinhard">Reinhard</option>
										<option value="linear">Linear (Raw)</option>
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
									labelClassName="text-ink-muted w-24 truncate"
									readoutClassName="font-mono-num w-8 text-right"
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
										labelClassName="text-ink-muted w-24 truncate"
										readoutClassName="font-mono-num w-8 text-right"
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
									labelClassName="text-ink-muted w-24 truncate"
									readoutClassName="font-mono-num w-7 text-right"
									trailing={
										<input
											type="color"
											value={activeDoc.relight.subsurfaceColor ?? '#ff6b4a'}
											onChange={(e) => updateRelight({ subsurfaceColor: e.target.value })}
											className="h-4 w-5 border-0 bg-transparent"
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
									labelClassName="text-ink-muted w-24 truncate"
									readoutClassName="font-mono-num w-8 text-right"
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
									labelClassName="text-ink-muted w-24 truncate"
									readoutClassName="font-mono-num w-8 text-right"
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
									labelClassName="text-ink-muted w-24 truncate"
									readoutClassName="font-mono-num w-8 text-right"
								/>
							</div>
						</div>

						{/* Selected layer material & Z override */}
						{selectedLayer && (
							<div className="bg-surface border-border-subtle space-y-1.5 rounded border p-2 text-[11px]">
								<div className="flex items-center justify-between gap-1">
									<span className="text-ink-muted truncate text-[10px] font-semibold uppercase">
										{t('layerMaterialTitle')} · {selectedLayer.name}
									</span>
									<div className="flex shrink-0 items-center gap-1.5">
										<span className="bg-elevated text-ink-muted font-mono-num rounded px-1 py-0.5 text-[9px]">
											{t('layerPlaneZ')}:{' '}
											{computeLayerBaseZ(selectedLayer.zDepth, layerDepthSpread).toFixed(2)}
										</span>
										{selectedLayer.relight && (
											<button
												type="button"
												onClick={() => updateLayerRelight(selectedLayer.id, undefined, true)}
												className="text-accent text-[10px] hover:underline"
											>
												{t('resetAlign')}
											</button>
										)}
									</div>
								</div>
								<div className="flex items-center gap-3 text-[10px]">
									<label className="flex items-center gap-1">
										<input
											type="checkbox"
											checked={selectedLayer.relight?.enabled !== false}
											onChange={(e) =>
												updateLayerRelight(selectedLayer.id, { enabled: e.target.checked }, true)
											}
										/>
										<span>{t('receiveLight')}</span>
									</label>
									<label className="flex items-center gap-1">
										<input
											type="checkbox"
											checked={selectedLayer.relight?.castShadow !== false}
											onChange={(e) =>
												updateLayerRelight(selectedLayer.id, { castShadow: e.target.checked }, true)
											}
										/>
										<span>{t('castsShadow')}</span>
									</label>
								</div>
								<StudioSlider
									label={t('zDepth')}
									title="0 = front (closest to camera), 1 = back wall"
									value={selectedLayer.zDepth}
									defaultValue={0.5}
									min={0}
									max={1}
									step={0.01}
									onChange={(v) => updateLayer(selectedLayer.id, { zDepth: v })}
									onCommit={() => commitHistory('Layer Depth Z', 'relight')}
									className="flex items-center gap-1.5 text-[10px]"
									labelClassName="text-ink-muted w-20 truncate"
									readoutClassName="font-mono-num w-8 text-right"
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
									labelClassName="text-ink-muted w-20 truncate"
									readoutClassName="font-mono-num w-8 text-right"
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
									labelClassName="text-ink-muted w-20 truncate"
									readoutClassName="font-mono-num text-ink-muted w-8 text-right"
									trailing={
										selectedLayer.relight?.roughness !== undefined ? (
											<button
												type="button"
												aria-label="Reset layer roughness"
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
									labelClassName="text-ink-muted w-20 truncate"
									readoutClassName="font-mono-num text-ink-muted w-8 text-right"
									trailing={
										selectedLayer.relight?.metallic !== undefined ? (
											<button
												type="button"
												aria-label="Reset layer metallic"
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

						{/* Multi-layer batch 3D map generation & zero-cost sharing */}
						{allRasterLayers.length >= 2 && (
							<div className="bg-surface border-border-subtle space-y-1.5 rounded border p-2 text-[10px]">
								<div className="flex items-center justify-between">
									<span className="text-ink-muted font-semibold uppercase">
										{t('multiLayerMapsTitle')}
									</span>
									<span className="font-mono-num text-ink-muted">
										{visibleRasterLayers.filter((l) => Boolean(l.perception.normalDataUrl)).length}/
										{visibleRasterLayers.length} N
									</span>
								</div>
								<div className="grid grid-cols-2 gap-1">
									<button
										type="button"
										disabled={Boolean(busyJob) || batchNormalsTargets.length === 0}
										title={
											batchNormalsTargets.length > 0
												? `~${formatUsd(singleMap1kCost * batchNormalsTargets.length)}`
												: 'All visible layers already have normals'
										}
										onClick={() =>
											void generatePerceptionMapsBatch(
												batchNormalsTargets.map((l) => l.id),
												'normals',
												'1K'
											)
										}
										className="bg-amber-soft text-amber flex items-center justify-center gap-1 rounded px-1.5 py-1 font-medium hover:opacity-90 disabled:opacity-40"
									>
										<Sparkles className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
										<span className="truncate">
											Normals ({batchNormalsTargets.length})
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
												: 'All visible layers already have depth'
										}
										onClick={() =>
											void generatePerceptionMapsBatch(
												batchDepthTargets.map((l) => l.id),
												'depth',
												'1K'
											)
										}
										className="bg-elevated hover:bg-hover flex items-center justify-center gap-1 rounded px-1.5 py-1 font-medium disabled:opacity-40"
									>
										<Sparkles className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
										<span className="truncate">
											Depth ({batchDepthTargets.length})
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
										className="border-border-subtle bg-elevated hover:bg-hover w-full truncate rounded border px-2 py-1 text-left font-medium"
										title={`Reuse "${mapDonor.name}" maps across ${mapShareTargets.length} layer(s) with no API calls`}
									>
										{mapShareTargets.every((l) => Boolean(l.perception.normalDataUrl))
											? t('resyncMaps')
											: 'Reuse'}{' '}
										“{mapDonor.name}” → {mapShareTargets.length}{' '}
										{selectedRasterLayers.length > 1 ? 'selected' : 'visible'} ($0)
									</button>
								)}
							</div>
						)}

						{/* Interactive Depth-Slice Z-Plane Gizmo */}
						<DepthSliceGizmo
							layers={activeDoc.layers}
							selectedLayerId={activeDoc.selectedLayerId}
							lights={activeDoc.relight.lights}
							selectedLightId={selectedLightId}
							layerDepthSpread={layerDepthSpread}
							onSelectLight={(id) => setSelectedLightId(id)}
							onUpdateLightZ={(id, z) => updateLight(id, { z }, false)}
							onCommitLightZ={() => commitHistory('Move 3D Light Z', 'relight')}
						/>

						{/* Light rack */}
						<div className="border-border-subtle space-y-2 border-t pt-2">
							<div className="flex items-center justify-between">
								<span className="text-ink-muted text-[10px] font-semibold uppercase">
									Lights ({activeDoc.relight.lights.length}/6)
								</span>
								<button
									type="button"
									onClick={addLight}
									className="bg-surface border-border-subtle hover:bg-hover flex items-center gap-1 rounded border px-2 py-0.5 text-[11px]"
								>
									<Plus className="h-3 w-3" aria-hidden="true" />
									<span>{t('addLight')}</span>
								</button>
							</div>

							{activeDoc.relight.lights.map((l) => {
								const isSel = l.id === selectedLightId
								return (
									<div
										key={l.id}
										onClick={() => setSelectedLightId(l.id)}
										className={`space-y-1.5 rounded border p-2 ${
											isSel ? 'bg-accent-soft border-accent' : 'bg-surface border-border-subtle'
										}`}
									>
										<div className="flex items-center justify-between gap-1.5">
											<div className="flex items-center gap-1.5">
												<input
													type="checkbox"
													checked={l.enabled}
													onChange={(e) => updateLight(l.id, { enabled: e.target.checked })}
												/>
												<SunMedium
													className="h-3 w-3"
													style={{ color: l.color }}
													aria-hidden="true"
												/>
												<span className="font-medium">{l.name}</span>
											</div>
											<div className="flex items-center gap-1">
												<select
													value={l.kind}
													onChange={(e) =>
														updateLight(l.id, {
															kind: e.target.value as 'point' | 'directional' | 'rim'
														})
													}
													className="bg-panel border-border-subtle rounded border px-1 py-0.5 text-[10px]"
												>
													<option value="point">Point</option>
													<option value="directional">Dir</option>
													<option value="rim">Rim</option>
												</select>
												<input
													type="color"
													value={l.color}
													onChange={(e) => updateLight(l.id, { color: e.target.value })}
													className="h-5 w-6 border-0 bg-transparent"
												/>
												<button
													type="button"
													title={t('duplicateLight')}
													aria-label={t('duplicateLight')}
													disabled={activeDoc.relight.lights.length >= 6}
													onClick={(e) => {
														e.stopPropagation()
														duplicateLight(l.id)
													}}
													className="text-ink-muted hover:text-ink p-0.5 disabled:opacity-35"
												>
													<Copy className="h-3 w-3" aria-hidden="true" />
												</button>
												<button
													type="button"
													aria-label={t('delete')}
													onClick={(e) => {
														e.stopPropagation()
														removeLight(l.id)
													}}
													className="text-danger p-0.5"
												>
													<Trash2 className="h-3 w-3" aria-hidden="true" />
												</button>
											</div>
										</div>
										<div className="flex flex-wrap items-center gap-1 pt-0.5">
											{KELVIN_GEL_SWATCHES.map((sw) => (
												<button
													key={sw.label}
													type="button"
													title={`${sw.label} (${sw.hex})`}
													onClick={(e) => {
														e.stopPropagation()
														updateLight(l.id, { color: sw.hex }, true)
													}}
													style={{ backgroundColor: sw.hex }}
													className={`h-3.5 w-3.5 rounded-full border transition-transform hover:scale-110 ${
														l.color.toLowerCase() === sw.hex.toLowerCase()
															? 'border-accent ring-accent ring-1'
															: 'border-border-strong'
													}`}
												/>
											))}
										</div>
										{activeDoc.layers.length > 1 && (
											<div className="flex flex-wrap items-center gap-1 text-[9.5px]">
												<span className="text-ink-faint">{t('lightLinkLabel')}:</span>
												<button
													type="button"
													onClick={(e) => {
														e.stopPropagation()
														updateLight(l.id, { affectedLayerIds: undefined }, true)
													}}
													className={`rounded px-1 py-0.5 ${
														!l.affectedLayerIds || l.affectedLayerIds.length === 0
															? 'bg-accent text-on-accent font-semibold'
															: 'bg-elevated text-ink-muted hover:text-ink'
													}`}
												>
													{t('lightLinkAll')}
												</button>
												{activeDoc.layers.map((lay) => {
													const linked = l.affectedLayerIds?.includes(lay.id) ?? false
													return (
														<button
															key={lay.id}
															type="button"
															onClick={(e) => {
																e.stopPropagation()
																const cur = l.affectedLayerIds ?? []
																const next = linked
																	? cur.filter((id) => id !== lay.id)
																	: [...cur, lay.id]
																updateLight(
																	l.id,
																	{ affectedLayerIds: next.length > 0 ? next : undefined },
																	true
																)
															}}
															className={`max-w-[74px] truncate rounded px-1 py-0.5 ${
																linked
																	? 'bg-accent text-on-accent font-semibold'
																	: 'bg-elevated text-ink-muted hover:text-ink'
															}`}
														>
															{lay.name}
														</button>
													)
												})}
											</div>
										)}
										<div className="grid grid-cols-3 gap-1.5 text-[10px]">
											<StudioSlider
												label="Int"
												value={l.intensity}
												defaultValue={1.8}
												min={0}
												max={3}
												step={0.05}
												decimals={1}
												onChange={(v) => updateLight(l.id, { intensity: v })}
												onCommit={() => commitHistory('Light Intensity', 'relight')}
												className="flex items-center gap-1 text-[10px]"
												labelClassName="text-ink-muted shrink-0"
												readoutClassName="font-mono-num w-6 text-right"
											/>
											<StudioSlider
												label="Z"
												title={`Light Z: ${l.z.toFixed(2)}`}
												value={l.z}
												defaultValue={0.5}
												min={0}
												max={1.6}
												step={0.01}
												onChange={(v) => updateLight(l.id, { z: v })}
												onCommit={() => commitHistory('Move 3D Light Z', 'relight')}
												className="flex items-center gap-1 text-[10px]"
												labelClassName="text-ink-muted shrink-0"
												readoutClassName="font-mono-num w-7 text-right"
											/>
											<StudioSlider
												label="Spec"
												value={l.specular}
												defaultValue={1}
												min={0}
												max={2}
												step={0.05}
												decimals={1}
												onChange={(v) => updateLight(l.id, { specular: v })}
												onCommit={() => commitHistory('Light Specular', 'relight')}
												className="flex items-center gap-1 text-[10px]"
												labelClassName="text-ink-muted shrink-0"
												readoutClassName="font-mono-num w-6 text-right"
											/>
										</div>
									</div>
								)
							})}
						</div>

						{/* AI Render Polish */}
						<div className="border-border-subtle border-t pt-2">
							<button
								type="button"
								disabled={Boolean(busyJob)}
								title={t('renderPolishHint')}
								onClick={async () => {
									const comp = getActiveCompositor()
									if (!comp) return
									const relitUrl = await comp.exportCanvasDataUrl(activeDoc, false)
									const unlitUrl = await comp.exportCanvasDataUrl(
										{ ...activeDoc, relight: { ...activeDoc.relight, enabled: false } },
										false
									)
									void runRelightPolish(relitUrl, '1K', unlitUrl)
								}}
								className="ds-btn ds-btn-secondary h-7 w-full text-[11px] disabled:opacity-40"
							>
								<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
								<span>{t('renderPolish')}</span>
								<span className="font-mono-num text-ink-muted text-[10px]">
									(~
									{formatUsd(
										estimateRequestCost({
											resolution: '1K',
											layerCount: 1,
											effort: 'high',
											webSearch: false,
											promptChars: 540
										})
									)}
									)
								</span>
							</button>
						</div>

						{/* Depth FX: Bokeh DoF, Atmospheric Fog, 2.5D Parallax */}
						<div className="border-border-subtle space-y-2 border-t pt-2 text-[11px]">
							<h3 className="text-ink-muted text-[10px] font-semibold uppercase">
								{t('depthFxTitle')}
							</h3>
							<label className="flex items-center justify-between">
								<span>{t('dofEnabled')}</span>
								<input
									type="checkbox"
									checked={activeDoc.depthFx.dofEnabled}
									onChange={(e) => updateDepthFx({ dofEnabled: e.target.checked })}
								/>
							</label>
							{activeDoc.depthFx.dofEnabled && (
								<>
									<StudioSlider
										label={t('focusDepth')}
										value={activeDoc.depthFx.focusDepth}
										defaultValue={0.5}
										min={0}
										max={1}
										step={0.01}
										onChange={(v) => updateDepthFx({ focusDepth: v })}
										onCommit={() => commitHistory('Depth Focus', 'relight')}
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
										readoutClassName="font-mono-num w-9 text-right"
									/>
								</>
							)}

							<label className="flex items-center justify-between">
								<span>{t('fogEnabled')}</span>
								<input
									type="checkbox"
									checked={activeDoc.depthFx.fogEnabled}
									onChange={(e) => updateDepthFx({ fogEnabled: e.target.checked })}
								/>
							</label>
							{activeDoc.depthFx.fogEnabled && (
								<StudioSlider
									label={t('fogDensity')}
									value={activeDoc.depthFx.fogDensity}
									defaultValue={0.25}
									min={0}
									max={1}
									step={0.02}
									onChange={(v) => updateDepthFx({ fogDensity: v })}
									onCommit={() => commitHistory('Depth Fog', 'relight')}
									readoutClassName="font-mono-num w-8 text-right"
									trailing={
										<input
											type="color"
											value={activeDoc.depthFx.fogColor}
											onChange={(e) => updateDepthFx({ fogColor: e.target.value })}
											className="h-5 w-6 border-0 bg-transparent"
										/>
									}
								/>
							)}
						</div>
					</div>
				)}

				{/* TAB 4: REFS & BRAND KIT */}
				{inspectorTab === 'refs' && (
					<div className="space-y-3">
						<div className="flex items-center justify-between">
							<h3 className="text-ink-muted text-[10px] font-semibold uppercase">
								{t('referencesTitle')} ({activeDoc.references.length}/14)
							</h3>
							<div className="flex gap-1">
								{selectedLayer?.srcDataUrl && (
									<button
										type="button"
										onClick={() =>
											addReference({
												label: selectedLayer.name,
												role: 'subject',
												dataUrl: selectedLayer.srcDataUrl!,
												enabled: true
											})
										}
										className="bg-surface border-border-subtle hover:bg-hover rounded border px-1.5 py-0.5 text-[10px]"
									>
										{t('captureLayerRef')}
									</button>
								)}
								<button
									type="button"
									onClick={() => refUploadRef.current?.click()}
									className="bg-accent text-on-accent flex items-center gap-1 rounded px-2 py-0.5 text-[10px]"
								>
									<Upload className="h-3 w-3" aria-hidden="true" />
									<span>{t('addReference')}</span>
								</button>
							</div>
							<input
								ref={refUploadRef}
								type="file"
								accept="image/*"
								multiple
								className="hidden"
								onChange={(e) => {
									void handleRefFiles(e.target.files)
									e.target.value = ''
								}}
							/>
						</div>

						<div className="space-y-1.5">
							{activeDoc.references.map((refSlot) => (
								<div
									key={refSlot.id}
									className="bg-surface border-border-subtle flex items-center gap-2 rounded border p-1.5"
								>
									<input
										type="checkbox"
										checked={refSlot.enabled}
										onChange={() => toggleReference(refSlot.id)}
									/>
									<img src={refSlot.dataUrl} alt="" className="h-8 w-8 rounded object-cover" />
									<div className="min-w-0 flex-1">
										<div className="truncate text-[11px] font-medium">{refSlot.label}</div>
										<select
											value={refSlot.role}
											onChange={(e) =>
												updateReferenceRole(refSlot.id, e.target.value as ReferenceSlot['role'])
											}
											className="bg-panel border-border-subtle mt-0.5 rounded border px-1 py-0 text-[10px]"
										>
											<option value="subject">subject</option>
											<option value="style">style</option>
											<option value="texture">texture</option>
											<option value="layout">layout</option>
										</select>
									</div>
									<button
										type="button"
										onClick={() => removeReference(refSlot.id)}
										className="text-danger p-1"
									>
										<Trash2 className="h-3 w-3" aria-hidden="true" />
									</button>
								</div>
							))}
						</div>

						<div className="border-border-subtle space-y-2 border-t pt-2">
							<div className="flex items-center gap-1.5">
								<Palette className="text-ink-muted h-3.5 w-3.5" aria-hidden="true" />
								<h3 className="text-ink-muted text-[10px] font-semibold uppercase">
									{t('brandKitTitle')}
								</h3>
							</div>

							<div className="flex flex-wrap gap-1.5">
								{activeDoc.brandKit.swatches.map((sw) => (
									<div
										key={sw.id}
										className="bg-surface border-border-subtle flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]"
									>
										<span
											className="inline-block h-3 w-3 rounded-full"
											style={{ backgroundColor: sw.hex }}
										/>
										<span>{sw.name}</span>
										<span className="text-ink-muted font-mono text-[10px]">{sw.hex}</span>
										<button
											type="button"
											onClick={() => removeSwatch(sw.id)}
											className="text-ink-faint hover:text-danger ml-0.5"
										>
											×
										</button>
									</div>
								))}
							</div>

							<div className="flex items-center gap-1">
								<input
									type="color"
									value={eyedropperHex || newSwatchHex}
									onChange={(e) => setNewSwatchHex(e.target.value)}
									className="h-6 w-7 border-0 bg-transparent"
								/>
								<input
									type="text"
									value={newSwatchName}
									onChange={(e) => setNewSwatchName(e.target.value)}
									className="bg-surface border-border-subtle flex-1 rounded border px-1.5 py-0.5 text-[11px]"
								/>
								<button
									type="button"
									onClick={() =>
										addSwatch(newSwatchName || 'Swatch', eyedropperHex || newSwatchHex)
									}
									className="bg-elevated hover:bg-hover rounded px-2 py-0.5 text-[11px]"
								>
									{t('addSwatch')}
								</button>
							</div>

							<div className="flex gap-1">
								<input
									type="text"
									placeholder="Font name…"
									value={newFontName}
									onChange={(e) => setNewFontName(e.target.value)}
									className="bg-surface border-border-subtle flex-1 rounded border px-1.5 py-0.5 text-[11px]"
								/>
								<button
									type="button"
									onClick={() => {
										if (newFontName.trim()) {
											addBrandFont(newFontName.trim())
											setNewFontName('')
										}
									}}
									className="bg-elevated hover:bg-hover rounded px-2 py-0.5 text-[11px]"
								>
									{t('addFont')}
								</button>
							</div>
						</div>
					</div>
				)}
			</div>
		</aside>
	)
}
