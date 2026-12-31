// AI Studio Inspector Tab
// -----------------------
// Description: Zero-scroll Nano Banana 3 creative studio with compact mode bar, unified Prompt
// Composer, integrated drag-and-drop Visual References strip, 1-row output specs, progressive
// Advanced disclosure, and a pinned sticky Run footer.

import {
	BookOpen,
	Brush,
	ChevronDown,
	ChevronRight,
	ImagePlus,
	Layers,
	PenTool,
	SlidersHorizontal,
	Sparkles,
	X
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { getEffectiveKey, getProviderCapabilities } from '../../../lib/aiClient'
import { useT, useTr } from '../../../lib/i18n'
import { fileToDataUrl } from '../../../lib/localFiles'
import { estimateModelImageCostUsd } from '../../../lib/openRouterModels'
import {
	ASPECT_RATIOS,
	computeCanvasDims,
	estimateRequestCost,
	formatUsd,
	RESOLUTION_TIERS
} from '../../../lib/pricing'
import type {
	AiActionKind,
	AspectRatio,
	ReasoningEffort,
	ReferenceSlot,
	ResolutionTier
} from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'
import { getActiveCompositor } from '../Viewport'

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

const REF_ROLE_CYCLE: readonly ReferenceSlot['role'][] = ['subject', 'style', 'texture', 'layout']
const REF_ROLE_SHORT: Record<ReferenceSlot['role'], string> = {
	subject: 'Subj',
	style: 'Styl',
	texture: 'Tex',
	layout: 'Lay'
}

interface AiDraftState {
	prompt: string
	resolution: ResolutionTier
}

const aiDraftCache = new Map<string, AiDraftState>()

export function AiStudioTab() {
	const t = useT()
	const tr = useTr()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const settings = useStudioStore((s) => s.settings)
	const busyJob = useStudioStore((s) => s.busyJob)
	const lastError = useStudioStore((s) => s.lastError)
	const clearError = useStudioStore((s) => s.clearError)
	const usageLedger = useStudioStore((s) => s.usageLedger)
	const action = useStudioStore((s) => s.aiAction)
	const setAction = useStudioStore((s) => s.setAiAction)
	const aiInputSource = useStudioStore((s) => s.aiInputSource)
	const setAiInputSource = useStudioStore((s) => s.setAiInputSource)
	const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen)
	const addAiGuideLayer = useStudioStore((s) => s.addAiGuideLayer)
	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const setBrushTargetMode = useStudioStore((s) => s.setBrushTargetMode)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const addReference = useStudioStore((s) => s.addReference)
	const removeReference = useStudioStore((s) => s.removeReference)
	const toggleReference = useStudioStore((s) => s.toggleReference)
	const updateReferenceRole = useStudioStore((s) => s.updateReferenceRole)
	const batchCount = useStudioStore((s) => s.batchCount)
	const batchSweepMode = useStudioStore((s) => s.batchSweepMode)
	const pinnedShootoutModels = useStudioStore((s) => s.pinnedShootoutModels)
	const setBatchOptions = useStudioStore((s) => s.setBatchOptions)
	const runBatchGeneration = useStudioStore((s) => s.runBatchGeneration)

	const cachedDraft = aiDraftCache.get(activeDoc.id)
	const [prompt, setPrompt] = useState(cachedDraft?.prompt ?? '')
	const [resolution, setResolution] = useState<ResolutionTier>(
		cachedDraft?.resolution ?? settings.defaultResolution
	)
	const prevDocIdRef = useRef(activeDoc.id)

	useEffect(() => {
		if (prevDocIdRef.current !== activeDoc.id) {
			prevDocIdRef.current = activeDoc.id
			const next = aiDraftCache.get(activeDoc.id)
			setPrompt(next?.prompt ?? '')
			setResolution(next?.resolution ?? settings.defaultResolution)
		}
	}, [activeDoc.id, settings.defaultResolution])

	useEffect(() => {
		aiDraftCache.set(activeDoc.id, { prompt, resolution })
	}, [activeDoc.id, prompt, resolution])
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
	const [showAdvanced, setShowAdvanced] = useState(false)
	const [showThoughtTrace, setShowThoughtTrace] = useState(false)
	const [moreMenuOpen, setMoreMenuOpen] = useState(false)
	const [presetsOpen, setPresetsOpen] = useState(false)
	const [refDragOver, setRefDragOver] = useState(false)

	const moreMenuRef = useRef<HTMLDivElement>(null)
	const presetsRef = useRef<HTMLDivElement>(null)
	const refUploadRef = useRef<HTMLInputElement>(null)

	useEffect(() => {
		if (!moreMenuOpen && !presetsOpen) return
		const onDown = (e: PointerEvent) => {
			const target = e.target as Node | null
			if (moreMenuOpen && !moreMenuRef.current?.contains(target)) setMoreMenuOpen(false)
			if (presetsOpen && !presetsRef.current?.contains(target)) setPresetsOpen(false)
		}
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				setMoreMenuOpen(false)
				setPresetsOpen(false)
			}
		}
		window.addEventListener('pointerdown', onDown)
		window.addEventListener('keydown', onKey)
		return () => {
			window.removeEventListener('pointerdown', onDown)
			window.removeEventListener('keydown', onKey)
		}
	}, [moreMenuOpen, presetsOpen])

	const caps = getProviderCapabilities(settings.provider)
	const hasKey = Boolean(getEffectiveKey(settings.provider, settings))
	const singleEstCost = estimateRequestCost({
		resolution,
		layerCount: action === 'explode' ? layerCount : 1,
		effort,
		webSearch,
		promptChars: prompt.length
	})
	const isBatchRun = action === 'generate' && batchCount > 1
	const estCost = isBatchRun
		? batchSweepMode === 'models' && settings.provider === 'openrouter'
			? Array.from({ length: batchCount }, (_, i) =>
					estimateModelImageCostUsd(
						pinnedShootoutModels[i % Math.max(1, pinnedShootoutModels.length)] ?? settings.model,
						1
					)
				).reduce((a, b) => a + b, 0)
			: singleEstCost * batchCount
		: singleEstCost
	const dims = computeCanvasDims(aspectRatio, resolution)
	const latestUsage = usageLedger[0]
	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)

	const primaryActions: Array<{ id: AiActionKind; label: string; short: string }> = [
		{ id: 'generate', label: t('aiActionGenerate'), short: t('aiActionGenerate') },
		{
			id: 'edit',
			label: t('aiActionEdit'),
			short: tr('Edit')
		},
		{ id: 'explode', label: t('aiActionExplode'), short: t('explodeShort') }
	]
	const specialistActions: Array<{ id: AiActionKind; label: string }> = [
		{ id: 'cutout', label: t('aiActionCutout') },
		{ id: 'upscale', label: t('aiActionUpscale') },
		{ id: 'normals', label: t('aiActionNormals') },
		{ id: 'depth', label: t('aiActionDepth') },
		{ id: 'segmentation', label: t('aiActionSegmentation') },
		{ id: 'svg_layering', label: t('aiActionSvg') }
	]
	const activeSpecialist = specialistActions.find((a) => a.id === action) ?? null
	const activeActionLabel =
		primaryActions.find((a) => a.id === action)?.label ?? activeSpecialist?.label ?? t('runAi')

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

	const handleRunAi = async () => {
		if (busyJob || !hasKey) return
		const parsedSeed = seedStr.trim() ? Number(seedStr) : undefined
		if (isBatchRun) {
			await runBatchGeneration({
				prompt,
				resolution,
				aspectRatio,
				effort,
				seed: Number.isFinite(parsedSeed) ? parsedSeed : undefined
			})
			return
		}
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
			canvasSnapshotDataUrl
		})
	}

	const visibleGuideCount = activeDoc.layers.filter((l) => l.isAiGuide && l.visible).length
	const enabledRefCount = activeDoc.references.filter((r) => r.enabled).length
	const hasAdvancedOverrides =
		effort !== settings.defaultEffort || webSearch || seedStr.trim().length > 0 || useCustomPx

	return (
		<div className="flex min-h-0 flex-1 flex-col overflow-hidden text-[11px]">
			{/* Sticky Compact Mode Bar: 3 Core Modes + Specialist Dropdown */}
			<div className="border-border-subtle flex shrink-0 items-center gap-1 border-b px-2 py-1.5">
				<div
					className="ds-segmented grid min-w-0 flex-1 grid-cols-3"
					role="group"
					aria-label={tr('AI workflow')}
				>
					{primaryActions.map((act) => (
						<button
							key={act.id}
							type="button"
							title={act.label}
							aria-pressed={action === act.id}
							onClick={() => setAction(act.id)}
							className="ds-segmented-btn h-[22px] min-w-0 overflow-hidden px-1.5 text-[10.5px] text-ellipsis whitespace-nowrap"
						>
							{act.short}
						</button>
					))}
				</div>

				<div ref={moreMenuRef} className="relative shrink-0">
					<button
						type="button"
						aria-haspopup="menu"
						aria-expanded={moreMenuOpen}
						onClick={() => setMoreMenuOpen((v) => !v)}
						title={tr('Specialist AI operations (Cutout, Upscale, Maps, SVG)')}
						className={`flex h-[24px] items-center gap-0.5 rounded px-1.5 text-[10px] font-medium transition-colors ${
							activeSpecialist
								? 'bg-accent-soft text-accent-ink'
								: 'bg-surface border-border-subtle text-ink-muted hover:bg-hover hover:text-ink border'
						}`}
					>
						<span className="max-w-[66px] truncate">
							{activeSpecialist ? activeSpecialist.label : t('optMore')}
						</span>
						<ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
					</button>

					{moreMenuOpen && (
						<div
							role="menu"
							className="bg-panel border-border-strong absolute top-full right-0 z-40 mt-1 w-36 rounded-md border py-1 shadow-xl"
						>
							{specialistActions.map((act) => {
								const disabled = act.id === 'svg_layering' && !caps.svgLayering
								return (
									<button
										key={act.id}
										type="button"
										role="menuitem"
										disabled={disabled}
										title={disabled ? t('geminiDirectOnly') : act.label}
										onClick={() => {
											if (disabled) return
											setAction(act.id)
											setMoreMenuOpen(false)
										}}
										className={`flex w-full items-center justify-between px-2.5 py-1 text-left text-[10.5px] disabled:opacity-40 ${
											action === act.id
												? 'bg-accent-soft text-accent-ink font-semibold'
												: 'text-ink hover:bg-hover'
										}`}
									>
										<span>{act.label}</span>
									</button>
								)
							})}
						</div>
					)}
				</div>
			</div>

			{/* Scrollable Workspace Body */}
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

				{/* Hero Prompt Composer Card */}
				<div className="bg-surface border-border-strong focus-within:border-border-strong overflow-visible rounded-md border transition-colors">
					<textarea
						rows={3}
						value={prompt}
						onChange={(e) => setPrompt(e.target.value)}
						onKeyDown={(e) => {
							if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
								e.preventDefault()
								void handleRunAi()
							}
						}}
						placeholder={t('promptPlaceholder')}
						className="text-ink placeholder:text-ink-faint block w-full resize-y bg-transparent px-2 pt-1.5 pb-1 text-[11.5px] leading-snug focus:outline-none focus-visible:outline-none"
					/>

					{/* Integrated Prompt Micro-Bar */}
					<div className="border-border-subtle/70 bg-well/45 flex flex-wrap items-center justify-between gap-1 border-t px-1.5 py-1">
						<div className="flex items-center gap-1">
							<button
								type="button"
								onClick={() => {
									addAiGuideLayer()
									setBrushTargetMode('auto')
									setActiveTool('paint')
								}}
								title={tr('Add non-exporting AI Guide layer to sketch composition')}
								className="text-ink-muted hover:bg-hover hover:text-ink flex h-5 items-center gap-1 rounded px-1.5 text-[10px] font-medium transition-colors"
							>
								<PenTool className="h-2.5 w-2.5" aria-hidden="true" />
								<span>{tr('Guide')}</span>
								{visibleGuideCount > 0 && (
									<span className="font-mono-num bg-accent-soft text-accent-ink rounded-full px-1 text-[9px]">
										{visibleGuideCount}
									</span>
								)}
							</button>

							{action === 'edit' && (
								<button
									type="button"
									onClick={() => {
										setBrushTargetMode('ai-mask')
										setActiveTool('paint')
									}}
									title={tr('Paint AI Edit / Inpaint Mask directly on the selected layer')}
									className="text-ink-muted hover:bg-hover hover:text-ink flex h-5 items-center gap-1 rounded px-1.5 text-[10px] font-medium transition-colors"
								>
									<Brush className="h-2.5 w-2.5" aria-hidden="true" />
									<span>{tr('Mask')}</span>
								</button>
							)}

							<div ref={presetsRef} className="relative">
								<button
									type="button"
									aria-expanded={presetsOpen}
									onClick={() => setPresetsOpen((v) => !v)}
									title={tr('Starter prompt presets')}
									className={`flex h-5 items-center gap-0.5 rounded px-1.5 text-[10px] font-medium transition-colors ${
										presetsOpen
											? 'bg-accent-soft text-accent-ink'
											: 'text-ink-muted hover:bg-hover hover:text-ink'
									}`}
								>
									<BookOpen className="h-2.5 w-2.5" aria-hidden="true" />
									<span>{tr('Presets')}</span>
								</button>
								{presetsOpen && (
									<div className="bg-panel border-border-strong absolute top-full left-0 z-40 mt-1 w-44 rounded-md border py-1 shadow-xl">
										{PROMPT_PRESETS.map((pr) => (
											<button
												key={pr.label}
												type="button"
												onClick={() => {
													setAction(pr.action)
													setPrompt(pr.prompt)
													setPresetsOpen(false)
												}}
												className="text-ink hover:bg-hover flex w-full items-center justify-between px-2.5 py-1 text-left text-[10.5px]"
											>
												<span>{pr.label}</span>
												<span className="text-ink-faint text-[9px] uppercase">{pr.action}</span>
											</button>
										))}
									</div>
								)}
							</div>
						</div>

						<div className="flex items-center gap-1">
							{/* Brand Kit color dots — click to inject HEX into prompt */}
							{activeDoc.brandKit.swatches.slice(0, 5).map((sw) => (
								<button
									key={sw.id}
									type="button"
									title={`Insert ${sw.name} (${sw.hex}) into prompt`}
									aria-label={`Insert ${sw.hex} into prompt`}
									onClick={() => setPrompt((p) => (p ? `${p} ${sw.hex}` : sw.hex))}
									style={{ backgroundColor: sw.hex }}
									className="border-border-strong h-3 w-3 rounded-full border transition-transform hover:scale-125"
								/>
							))}

							{action !== 'generate' && action !== 'svg_layering' && (
								<button
									type="button"
									onClick={() => setAiInputSource(aiInputSource === 'layer' ? 'canvas' : 'layer')}
									title={`Input source: ${aiInputSource === 'layer' ? t('inputSourceLayer') : t('inputSourceCanvas')} (click to toggle)`}
									className="bg-elevated text-ink-muted hover:text-ink ml-0.5 rounded px-1.5 py-0.5 text-[9.5px] font-medium"
								>
									{aiInputSource === 'layer' ? tr('Layer') : tr('Canvas')}
								</button>
							)}
						</div>
					</div>
				</div>

				{/* Integrated Visual References Strip (Drag & Drop) */}
				<div
					onDragOver={(e) => {
						e.preventDefault()
						setRefDragOver(true)
					}}
					onDragLeave={() => setRefDragOver(false)}
					onDrop={(e) => {
						e.preventDefault()
						setRefDragOver(false)
						void handleRefFiles(e.dataTransfer.files)
					}}
					className={`rounded-md border transition-colors ${
						refDragOver ? 'border-accent bg-accent-soft/60' : 'border-border-subtle bg-well/40'
					}`}
				>
					<div className="flex items-center justify-between gap-1 px-2 py-1">
						<div className="flex items-center gap-1.5">
							<span className="text-ink-muted text-[9.5px] font-semibold tracking-wide uppercase">
								{tr('Refs')}
							</span>
							<span className="font-mono-num text-ink-faint text-[9.5px]">
								{enabledRefCount}/14
							</span>
						</div>
						<div className="flex items-center gap-1">
							{selectedLayer?.srcDataUrl && activeDoc.references.length < 14 && (
								<button
									type="button"
									title={t('captureLayerRef')}
									onClick={() =>
										addReference({
											label: selectedLayer.name,
											role: 'subject',
											dataUrl: selectedLayer.srcDataUrl!,
											enabled: true
										})
									}
									className="text-ink-muted hover:bg-hover hover:text-ink flex h-5 items-center gap-1 rounded px-1.5 text-[9.5px] font-medium transition-colors"
								>
									<Layers className="h-2.5 w-2.5" aria-hidden="true" />
									<span>{tr('+ Layer')}</span>
								</button>
							)}
							{activeDoc.references.length < 14 && (
								<button
									type="button"
									title={tr('Attach reference images (or drag files here)')}
									onClick={() => refUploadRef.current?.click()}
									className="text-ink-muted hover:bg-hover hover:text-ink flex h-5 items-center gap-1 rounded px-1.5 text-[9.5px] font-medium transition-colors"
								>
									<ImagePlus className="h-2.5 w-2.5" aria-hidden="true" />
									<span>{tr('+ Image')}</span>
								</button>
							)}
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

					{activeDoc.references.length > 0 && (
						<div className="border-border-subtle/60 grid grid-cols-4 gap-1 border-t p-1.5">
							{activeDoc.references.map((refSlot) => {
								const nextRole =
									REF_ROLE_CYCLE[
										(REF_ROLE_CYCLE.indexOf(refSlot.role) + 1) % REF_ROLE_CYCLE.length
									]!
								return (
									<div
										key={refSlot.id}
										className={`group bg-surface relative aspect-square overflow-hidden rounded border transition-opacity ${
											refSlot.enabled
												? 'border-border-subtle'
												: 'border-border-subtle/50 opacity-40 grayscale'
										}`}
									>
										<button
											type="button"
											onClick={() => toggleReference(refSlot.id)}
											title={`${refSlot.label} (${refSlot.role}) — click to ${refSlot.enabled ? 'mute' : 'enable'}`}
											className="block h-full w-full"
										>
											<img
												src={refSlot.dataUrl}
												alt={refSlot.label}
												className="h-full w-full object-cover"
											/>
										</button>
										<button
											type="button"
											onClick={() => updateReferenceRole(refSlot.id, nextRole)}
											title={`Role: ${refSlot.role} — click to cycle`}
											className="bg-panel/85 text-ink hover:bg-accent hover:text-on-accent absolute bottom-0.5 left-0.5 rounded px-1 py-px text-[8px] font-semibold uppercase backdrop-blur-xs transition-colors"
										>
											{REF_ROLE_SHORT[refSlot.role]}
										</button>
										<button
											type="button"
											aria-label={`Remove ${refSlot.label}`}
											title={tr('Remove reference')}
											onClick={() => removeReference(refSlot.id)}
											className="bg-panel/85 text-ink-muted hover:text-danger absolute top-0.5 right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded opacity-0 transition-opacity group-hover:opacity-100"
										>
											<X className="h-2.5 w-2.5" aria-hidden="true" />
										</button>
									</div>
								)
							})}
						</div>
					)}
				</div>

				{/* Single-Row Output Specs Strip */}
				<div className="flex items-center gap-1">
					<select
						aria-label={t('resolution')}
						title={`Output resolution (${dims.width}×${dims.height} px)`}
						value={resolution}
						onChange={(e) => setResolution(e.target.value as ResolutionTier)}
						className="bg-surface border-border-subtle font-mono-num h-6 w-[56px] shrink-0 rounded border px-1 text-[10.5px]"
					>
						{RESOLUTION_TIERS.map((r) => (
							<option key={r} value={r}>
								{r}
							</option>
						))}
					</select>

					<select
						aria-label={t('aspectRatio')}
						title={`Aspect ratio (${dims.width}×${dims.height} px)`}
						value={aspectRatio}
						onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
						disabled={caps.customPixelSize && useCustomPx}
						className="bg-surface border-border-subtle font-mono-num h-6 min-w-0 flex-1 rounded border px-1 text-[10.5px] disabled:opacity-40"
					>
						{ASPECT_RATIOS.map((ar) => (
							<option key={ar} value={ar}>
								{ar}
							</option>
						))}
					</select>

					<button
						type="button"
						aria-pressed={transparent}
						title={t('transparentRgba')}
						onClick={() => setTransparent((v) => !v)}
						className={`h-6 shrink-0 rounded px-1.5 text-[10px] font-medium transition-colors ${
							transparent
								? 'bg-accent-soft text-accent-ink'
								: 'bg-surface border-border-subtle text-ink-muted hover:bg-hover hover:text-ink border'
						}`}
					>
						RGBA
					</button>

					{action === 'generate' && (
						<button
							type="button"
							title={tr('Cycle batch count (1× / 2× / 4×)')}
							onClick={() =>
								setBatchOptions({ count: batchCount === 1 ? 2 : batchCount === 2 ? 4 : 1 })
							}
							className={`font-mono-num h-6 shrink-0 rounded px-1.5 text-[10px] font-medium transition-colors ${
								batchCount > 1
									? 'bg-accent-soft text-accent-ink'
									: 'bg-surface border-border-subtle text-ink-muted hover:bg-hover hover:text-ink border'
							}`}
						>
							{batchCount}×
						</button>
					)}

					<button
						type="button"
						aria-expanded={showAdvanced}
						title={tr('Advanced AI options (Thinking, Seed, Web Search, Batch mode)')}
						onClick={() => setShowAdvanced((v) => !v)}
						className={`relative flex h-6 w-6 shrink-0 items-center justify-center rounded transition-colors ${
							showAdvanced
								? 'bg-accent-soft text-accent-ink'
								: 'bg-surface border-border-subtle text-ink-muted hover:bg-hover hover:text-ink border'
						}`}
					>
						<SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
						{hasAdvancedOverrides && !showAdvanced && (
							<span className="bg-accent absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full" />
						)}
					</button>
				</div>

				{/* Explode Layer Count (contextual) */}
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

				{/* Collapsible Advanced Options */}
				{showAdvanced && (
					<div className="bg-well/45 border-border-subtle space-y-2 rounded-md border p-2 text-[10.5px]">
						<div className="grid grid-cols-2 gap-1.5">
							<label className="space-y-0.5">
								<span className="text-ink-faint block text-[9.5px]">{t('thinkingEffort')}</span>
								<select
									value={effort}
									onChange={(e) => setEffort(e.target.value as ReasoningEffort)}
									className="bg-surface border-border-subtle h-6 w-full rounded border px-1.5 text-[10.5px]"
								>
									<option value="none">none</option>
									<option value="minimal">{tr('minimal')}</option>
									<option value="high">high</option>
								</select>
							</label>
							<label className="space-y-0.5">
								<span className="text-ink-faint block text-[9.5px]">{t('seedOptional')}</span>
								<input
									type="number"
									value={seedStr}
									onChange={(e) => setSeedStr(e.target.value)}
									placeholder="auto"
									className="bg-surface border-border-subtle font-mono-num h-6 w-full rounded border px-1.5 text-[10.5px]"
								/>
							</label>
						</div>

						{action === 'generate' && batchCount > 1 && (
							<div className="flex items-center justify-between gap-2">
								<span className="text-ink-muted text-[10px]">{tr('Batch mode')}</span>
								<div className="ds-segmented">
									<button
										type="button"
										aria-pressed={batchSweepMode === 'seed'}
										onClick={() => setBatchOptions({ sweepMode: 'seed' })}
										className="ds-segmented-btn h-5 px-2 text-[10px]"
									>
										{tr('Seeds')}
									</button>
									<button
										type="button"
										aria-pressed={batchSweepMode === 'models'}
										onClick={() => setBatchOptions({ sweepMode: 'models' })}
										className="ds-segmented-btn h-5 px-2 text-[10px]"
									>
										{tr('Shootout')}
									</button>
								</div>
							</div>
						)}

						<div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px]">
							<label className="flex cursor-pointer items-center gap-1.5">
								<input
									type="checkbox"
									checked={webSearch}
									onChange={(e) => setWebSearch(e.target.checked)}
								/>
								<span>{tr('Web (+$0.014)')}</span>
							</label>
							<label className="flex cursor-pointer items-center gap-1.5">
								<input
									type="checkbox"
									checked={continueTurn}
									onChange={(e) => setContinueTurn(e.target.checked)}
								/>
								<span>
									{tr('Turn (')}
									{activeDoc.conversation.length})
								</span>
							</label>
							{action === 'edit' && (
								<label className="col-span-2 flex cursor-pointer items-center gap-1.5">
									<input
										type="checkbox"
										checked={bytePreserve}
										onChange={(e) => setBytePreserve(e.target.checked)}
									/>
									<span>{t('bytePreserveMask')}</span>
								</label>
							)}
							{caps.customPixelSize && (
								<label className="col-span-2 flex cursor-pointer items-center gap-1.5">
									<input
										type="checkbox"
										checked={useCustomPx}
										onChange={(e) => setUseCustomPx(e.target.checked)}
									/>
									<span>{tr('Custom px')}</span>
								</label>
							)}
						</div>

						{caps.customPixelSize && useCustomPx && (
							<div className="grid grid-cols-2 gap-1.5">
								<input
									type="number"
									min={512}
									max={5632}
									step={32}
									value={customW}
									onChange={(e) => setCustomW(Number(e.target.value))}
									className="bg-surface border-border-subtle font-mono-num h-6 rounded border px-1.5 text-[10.5px]"
								/>
								<input
									type="number"
									min={512}
									max={5632}
									step={32}
									value={customH}
									onChange={(e) => setCustomH(Number(e.target.value))}
									className="bg-surface border-border-subtle font-mono-num h-6 rounded border px-1.5 text-[10.5px]"
								/>
							</div>
						)}

						<div className="text-ink-faint font-mono-num text-[9.5px]">
							{tr('Target:')}{' '}
							{useCustomPx && caps.customPixelSize
								? `${customW}×${customH}`
								: `${dims.width}×${dims.height}`}{' '}
							px
						</div>
					</div>
				)}

				{/* Compact 1-Line Last Run Trace */}
				{latestUsage && (
					<div className="border-border-subtle/70 rounded border px-2 py-1 text-[10px]">
						<button
							type="button"
							onClick={() => setShowThoughtTrace(!showThoughtTrace)}
							className="text-ink-muted hover:text-ink flex w-full items-center justify-between gap-2"
						>
							<span className="font-mono-num truncate">
								{latestUsage.resolution} · {formatUsd(latestUsage.costUsd)} ·{' '}
								{(latestUsage.durationMs / 1000).toFixed(1)}s
							</span>
							{showThoughtTrace ? (
								<ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
							) : (
								<ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
							)}
						</button>
						{showThoughtTrace && (
							<p className="text-ink-muted mt-1 max-h-28 overflow-y-auto text-[10px] whitespace-pre-wrap">
								{latestUsage.reasoningText || tr('Encrypted thought signature preserved.')}
							</p>
						)}
					</div>
				)}
			</div>

			{/* Pinned Sticky Run Footer (Always Visible — Zero Scroll) */}
			<div className="border-border-subtle bg-toolbar/65 shrink-0 border-t px-2 py-1.5">
				{hasKey ? (
					<button
						type="button"
						disabled={Boolean(busyJob)}
						title="Ctrl+Enter to run"
						onClick={() => void handleRunAi()}
						className="ds-btn ds-btn-primary h-7 w-full justify-center text-[11px] disabled:opacity-45"
					>
						<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
						<span>
							{isBatchRun ? `Run ${batchCount}× Batch` : activeActionLabel} · {formatUsd(estCost)}
						</span>
					</button>
				) : (
					<button
						type="button"
						onClick={() => setSettingsOpen(true)}
						className="bg-accent-soft text-accent-ink hover:bg-accent/25 h-7 w-full rounded font-medium transition-colors"
					>
						{t('openSettingsForKeys')}
					</button>
				)}
			</div>
		</div>
	)
}
