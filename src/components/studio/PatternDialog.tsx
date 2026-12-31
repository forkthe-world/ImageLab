// Native Pattern & Tile Studio <dialog>
// -------------------------------------
// Description: Unified Creative Pattern Studio combining Custom Pattern Library (IndexedDB),
// live blob-creator Procedural Motifs, and AI Seamless Tile + 50% Seam-Heal Forge (Nano Banana 3),
// with real-time 6-lattice preview, 50% seam check, Shape Fill export, and live Pattern Layers.

import {
	Check,
	Crosshair,
	Grid,
	ImagePlus,
	Layers,
	Loader2,
	PaintBucket,
	Save,
	Scissors,
	Shapes,
	Sparkles,
	Trash2,
	Upload,
	Wand2,
	X
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useT, useTr } from '../../lib/i18n'
import { makeId } from '../../lib/id'
import { buildStarterProceduralSwatches, importPatternFromFile } from '../../lib/patternLibrary'
import { createDefaultPatternSpec, renderPatternSpecToCanvas } from '../../lib/patternMaker'
import { estimateRequestCost, formatUsd } from '../../lib/pricing'
import {
	createDefaultProceduralSpec,
	getProceduralGenerator,
	proceduralSvgToDataUrl,
	renderProceduralSvgMarkup
} from '../../lib/proceduralSvg'
import { generateSeamlessAiTile, healTileSeamsWithAi } from '../../lib/seamlessAi'
import type {
	CustomPatternSwatch,
	PatternLayerSpec,
	ProceduralSvgSpec,
	ResolutionTier,
	UsageLedgerEntry
} from '../../lib/types'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { PatternControls } from './PatternControls'
import { ProceduralControls } from './ProceduralControls'
import { useNativeDialog } from './useNativeDialog'
import { getActiveCompositor } from './Viewport'

type StudioSourceTab = 'library' | 'procedural' | 'ai'

const AI_PATTERN_PRESETS = [
	'Woven raw ecru linen textile with fine slub threads',
	'Hand-painted Moroccan terracotta and brass zellige ceramic tiles',
	'Botanical copper-ink woodblock wallpaper on warm cream paper',
	'Brushed warm travertine stone surface with soft mineral veins'
] as const

export function PatternDialog() {
	const tr = useTr()
	const t = useT()
	const open = useStudioStore((s) => s.patternDialogOpen)
	const setPatternDialogOpen = useStudioStore((s) => s.setPatternDialogOpen)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const settings = useStudioStore((s) => s.settings)
	const activeSelection = useStudioStore((s) => s.activeSelection)
	const customPatterns = useStudioStore((s) => s.customPatterns)
	const saveCustomPatternSwatch = useStudioStore((s) => s.saveCustomPatternSwatch)
	const savePatternFromActiveLayer = useStudioStore((s) => s.savePatternFromActiveLayer)
	const savePatternFromSelection = useStudioStore((s) => s.savePatternFromSelection)
	const savePatternFromCanvas = useStudioStore((s) => s.savePatternFromCanvas)
	const removeCustomPattern = useStudioStore((s) => s.removeCustomPattern)
	const addPatternLayer = useStudioStore((s) => s.addPatternLayer)
	const generateProceduralRelightMaps = useStudioStore((s) => s.generateProceduralRelightMaps)
	const rasterizeLayer = useStudioStore((s) => s.rasterizeLayer)
	const generatePerceptionMapsBatch = useStudioStore((s) => s.generatePerceptionMapsBatch)
	const setShapeOptions = useStudioStore((s) => s.setShapeOptions)
	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const showToast = useStudioStore((s) => s.showToast)

	const dialogRef = useRef<HTMLDialogElement>(null)
	const canvasRef = useRef<HTMLCanvasElement>(null)
	const fileInputRef = useRef<HTMLInputElement>(null)
	useNativeDialog(dialogRef, open, () => setPatternDialogOpen(false))

	const starterSwatches = useMemo(() => buildStarterProceduralSwatches(), [])
	const starterIds = useMemo(() => new Set(starterSwatches.map((s) => s.id)), [starterSwatches])
	const allSwatches = useMemo(
		() => [...customPatterns, ...starterSwatches],
		[customPatterns, starterSwatches]
	)

	const [tab, setTab] = useState<StudioSourceTab>('library')
	const [seamCheck, setSeamCheck] = useState(false)
	const [previewBg, setPreviewBg] = useState<'checker' | 'paper' | 'dark'>('checker')
	const [activeTileName, setActiveTileName] = useState('Atelier Truchet Weave')

	const [spec, setSpec] = useState<PatternLayerSpec>(() => {
		const first = starterSwatches[0]
		return createDefaultPatternSpec({
			sourceType: 'procedural',
			patternId: first?.id,
			tileDataUrl: first?.tileDataUrl,
			tileWidth: first?.width ?? 320,
			tileHeight: first?.height ?? 320,
			proceduralSpec: first?.proceduralSpec
		})
	})

	const [procSpec, setProcSpec] = useState<ProceduralSvgSpec>(() =>
		createDefaultProceduralSpec('guilloche', {
			seed: 'motif-01',
			paletteId: 'atelier-copper',
			transparentBg: false,
			tileable: true
		})
	)

	// AI Seamless Forge state
	const [aiPrompt, setAiPrompt] = useState(
		'Botanical copper-ink woodblock wallpaper on warm cream paper'
	)
	const [aiResolution, setAiResolution] = useState<ResolutionTier>('1K')
	const [aiHealSeams, setAiHealSeams] = useState(true)
	const [aiTransparent, setAiTransparent] = useState(false)
	const [aiUseActiveRef, setAiUseActiveRef] = useState(false)
	const [aiBusyLabel, setAiBusyLabel] = useState<string | null>(null)
	const [aiError, setAiError] = useState<string | null>(null)

	const selectedLayer = useMemo(
		() => activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId) ?? null,
		[activeDoc.layers, activeDoc.selectedLayerId]
	)

	const hasApiKey = Boolean(
		settings.provider === 'gemini-direct'
			? settings.geminiKey.trim()
			: settings.openRouterKey.trim()
	)

	// Sync procedural tab live SVG into pattern spec whenever editing in Procedural tab
	useEffect(() => {
		if (!open || tab !== 'procedural') return
		const svg = renderProceduralSvgMarkup(procSpec, 320, 320, activeDoc.brandKit)
		const url = proceduralSvgToDataUrl(svg)
		const gen = getProceduralGenerator(procSpec.generatorId)
		setActiveTileName(`Procedural · ${gen.shortName}`)
		setSpec((prev) => ({
			...prev,
			sourceType: 'procedural',
			patternId: undefined,
			tileDataUrl: url,
			tileWidth: 320,
			tileHeight: 320,
			proceduralSpec: structuredClone(procSpec)
		}))
	}, [open, tab, procSpec, activeDoc.brandKit])

	// Live pattern canvas preview (supports 50% toroidal seam-check overlay)
	useEffect(() => {
		if (!open) return
		let cancelled = false
		const renderPreview = async () => {
			const canvas = canvasRef.current
			if (!canvas) return
			let tileImg: HTMLImageElement | null = null
			if (spec.tileDataUrl) {
				tileImg = new Image()
				tileImg.crossOrigin = 'anonymous'
				await new Promise<void>((resolve) => {
					tileImg!.onload = () => resolve()
					tileImg!.onerror = () => resolve()
					tileImg!.src = spec.tileDataUrl!
				})
				if (cancelled) return
			}

			const effectiveSpec: PatternLayerSpec = seamCheck
				? {
						...spec,
						offsetX: spec.offsetX + 0.5,
						offsetY: spec.offsetY + 0.5
					}
				: spec
			renderPatternSpecToCanvas(effectiveSpec, tileImg, canvas.width, canvas.height, canvas)

			if (seamCheck) {
				const ctx = canvas.getContext('2d')
				if (ctx) {
					ctx.save()
					ctx.strokeStyle = 'rgba(196, 104, 30, 0.9)'
					ctx.lineWidth = 1.25
					ctx.setLineDash([5, 4])
					ctx.beginPath()
					ctx.moveTo(canvas.width * 0.5, 0)
					ctx.lineTo(canvas.width * 0.5, canvas.height)
					ctx.moveTo(0, canvas.height * 0.5)
					ctx.lineTo(canvas.width, canvas.height * 0.5)
					ctx.stroke()
					ctx.restore()
				}
			}
		}

		void renderPreview()
		return () => {
			cancelled = true
		}
	}, [open, spec, seamCheck])

	const selectSwatch = (sw: CustomPatternSwatch) => {
		setActiveTileName(sw.name)
		setSpec((prev) => ({
			...prev,
			sourceType:
				sw.sourceKind === 'procedural'
					? 'procedural'
					: sw.sourceKind === 'ai-seamless'
						? 'tile-asset'
						: 'custom',
			patternId: sw.id,
			tileDataUrl: sw.tileDataUrl,
			tileWidth: sw.width,
			tileHeight: sw.height,
			proceduralSpec: sw.proceduralSpec
		}))
	}

	const patchSpec = (patch: Partial<PatternLayerSpec>) => {
		setSpec((prev) => ({ ...prev, ...patch }))
	}

	const handleCaptureLayer = async () => {
		const sw = await savePatternFromActiveLayer()
		if (sw) {
			setTab('library')
			selectSwatch(sw)
		}
	}

	const handleCaptureSelection = async () => {
		const sw = await savePatternFromSelection()
		if (sw) {
			setTab('library')
			selectSwatch(sw)
		}
	}

	const handleCaptureCanvas = async () => {
		const sw = await savePatternFromCanvas(getActiveCompositor())
		if (sw) {
			setTab('library')
			selectSwatch(sw)
		}
	}

	const handleImportFile = async (file: File | null) => {
		if (!file) return
		try {
			const sw = await importPatternFromFile(file)
			await saveCustomPatternSwatch(sw)
			setTab('library')
			selectSwatch(sw)
			showToast(`Imported pattern "${sw.name}"`, 'success')
		} catch (err) {
			showToast(err instanceof Error ? err.message : 'Pattern import failed', 'error')
		}
	}

	const handleSaveCurrentSwatch = async () => {
		if (!spec.tileDataUrl) return
		const sw: CustomPatternSwatch = {
			id: makeId('pat'),
			name: activeTileName || 'Custom Motif',
			createdAt: Date.now(),
			width: spec.tileWidth || 320,
			height: spec.tileHeight || 320,
			tileDataUrl: spec.tileDataUrl,
			sourceKind:
				spec.sourceType === 'procedural'
					? 'procedural'
					: spec.sourceType === 'tile-asset'
						? 'ai-seamless'
						: 'layer',
			proceduralSpec: spec.proceduralSpec
		}
		await saveCustomPatternSwatch(sw)
		setSpec((prev) => ({ ...prev, patternId: sw.id }))
		showToast(`Saved "${sw.name}" to Custom Patterns`, 'success')
	}

	const recordAiSpend = (
		action: 'generate' | 'edit',
		res: {
			providerUsed: UsageLedgerEntry['provider']
			modelUsed: string
			promptTokens: number
			reasoningTokens: number
			imageTokens: number
			costUsd: number
			durationMs: number
			healedSeams: boolean
		}
	) => {
		const entry: UsageLedgerEntry = {
			id: makeId('use'),
			timestamp: new Date().toISOString(),
			action,
			provider: res.providerUsed,
			model: res.modelUsed,
			resolution: aiResolution,
			imageCount: res.healedSeams && action === 'generate' ? 2 : 1,
			promptTokens: res.promptTokens,
			reasoningTokens: res.reasoningTokens,
			imageTokens: res.imageTokens,
			costUsd: res.costUsd,
			durationMs: res.durationMs
		}
		useStudioStore.setState((s) => ({
			usageLedger: [...s.usageLedger, entry],
			sessionSpendUsd: Number((s.sessionSpendUsd + res.costUsd).toFixed(6))
		}))
	}

	const handleForgeAiTile = async () => {
		if (!aiPrompt.trim()) {
			setAiError('Describe the seamless material or pattern first.')
			return
		}
		if (!hasApiKey) {
			setAiError('Configure an OpenRouter or Gemini API key in Settings first.')
			return
		}
		setAiError(null)
		setAiBusyLabel(
			aiHealSeams && !aiTransparent ? 'Forging tile + healing 50% seams…' : 'Forging seamless tile…'
		)
		try {
			const result = await generateSeamlessAiTile(aiPrompt.trim(), settings, {
				resolution: aiResolution,
				transparent: aiTransparent,
				healSeams: aiHealSeams && !aiTransparent,
				referenceDataUrl: aiUseActiveRef ? selectedLayer?.srcDataUrl : undefined,
				brandKit: activeDoc.brandKit
			})
			recordAiSpend('generate', result)
			const sw: CustomPatternSwatch = {
				id: makeId('pat'),
				name: aiPrompt.trim().slice(0, 32),
				createdAt: Date.now(),
				width: result.width,
				height: result.height,
				tileDataUrl: result.tileDataUrl,
				sourceKind: 'ai-seamless'
			}
			await saveCustomPatternSwatch(sw)
			selectSwatch(sw)
			showToast(
				result.healedSeams
					? `Forged seamless tile with 50% seam heal (${formatUsd(result.costUsd)})`
					: `Forged tile (${formatUsd(result.costUsd)})`,
				'success'
			)
		} catch (err) {
			setAiError(err instanceof Error ? err.message : 'AI tile generation failed')
		} finally {
			setAiBusyLabel(null)
		}
	}

	const handleHealCurrentSeams = async () => {
		if (!spec.tileDataUrl || spec.tileDataUrl.startsWith('data:image/svg+xml')) return
		if (!hasApiKey) {
			setAiError('Configure an OpenRouter or Gemini API key in Settings first.')
			return
		}
		setAiError(null)
		setAiBusyLabel('Healing 50% center-cross seams…')
		try {
			const result = await healTileSeamsWithAi(spec.tileDataUrl, settings, {
				prompt: aiPrompt.trim() || activeTileName,
				resolution: aiResolution
			})
			recordAiSpend('edit', result)
			const sw: CustomPatternSwatch = {
				id: makeId('pat'),
				name: `${activeTileName} · Seamless`,
				createdAt: Date.now(),
				width: result.width,
				height: result.height,
				tileDataUrl: result.tileDataUrl,
				sourceKind: 'ai-seamless'
			}
			await saveCustomPatternSwatch(sw)
			selectSwatch(sw)
			showToast(`Healed seams cleanly (${formatUsd(result.costUsd)})`, 'success')
		} catch (err) {
			setAiError(err instanceof Error ? err.message : 'AI seam heal failed')
		} finally {
			setAiBusyLabel(null)
		}
	}

	const handleInsertPatternLayer = () => {
		addPatternLayer(spec, `Pattern · ${activeTileName}`)
		dialogRef.current?.close()
	}

	const handleInsertAndRelight = async () => {
		const id = addPatternLayer(spec, `Material · ${activeTileName}`)
		dialogRef.current?.close()
		const rasterized = await rasterizeLayer(id, false)
		if (rasterized) {
			await generatePerceptionMapsBatch([id], 'normals', aiResolution)
			await generatePerceptionMapsBatch([id], 'depth', aiResolution)
		}
	}

	const handleUseAsShapeFill = () => {
		if (!spec.tileDataUrl) return
		setShapeOptions({
			useGradient: false,
			patternFill: {
				patternId: spec.patternId,
				tileDataUrl: spec.tileDataUrl,
				scale: spec.tileScale,
				rotationDeg: spec.rotationDeg
			}
		})
		setActiveTool('shape')
		showToast(`Shape pattern fill set to "${activeTileName}"`, 'info')
		dialogRef.current?.close()
	}

	const estCost = estimateRequestCost({
		resolution: aiResolution,
		layerCount: aiHealSeams && !aiTransparent ? 2 : 1,
		effort: settings.defaultEffort,
		webSearch: false,
		promptChars: aiPrompt.length + 220
	})

	const canProceduralRelight = Boolean(
		spec.proceduralSpec && getProceduralGenerator(spec.proceduralSpec.generatorId).supportsHeightMap
	)

	const handleInsertAndProceduralRelight = async () => {
		const id = addPatternLayer(spec, `3D Pattern · ${activeTileName}`)
		dialogRef.current?.close()
		await generateProceduralRelightMaps(id)
	}

	const canHealRaster = Boolean(
		spec.tileDataUrl && !spec.tileDataUrl.startsWith('data:image/svg+xml')
	)

	const previewBgClass =
		previewBg === 'paper' ? 'bg-[#f9f6f1]' : previewBg === 'dark' ? 'bg-[#130f0c]' : 'checker-bg'

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="pattern-dialog-title"
			className="ds-dialog-wide w-[920px]"
		>
			{/* Header */}
			<div className="border-border-subtle flex items-center justify-between border-b px-4 py-3">
				<div className="flex items-center gap-3">
					<h1
						id="pattern-dialog-title"
						className="flex items-center gap-2 text-[13.5px] font-semibold tracking-tight"
					>
						<Grid className="text-accent h-4 w-4" aria-hidden="true" />
						<span>{t('patternMakerTitle')}</span>
					</h1>

					<div role="tablist" aria-label={tr('Pattern source')} className="flex gap-1">
						{(
							[
								{ id: 'library', label: t('customPatternLib'), Icon: Layers },
								{ id: 'procedural', label: t('proceduralShort'), Icon: Shapes },
								{ id: 'ai', label: t('aiSeamlessForge'), Icon: Sparkles }
							] as const
						).map(({ id, label, Icon }) => (
							<button
								key={id}
								role="tab"
								type="button"
								aria-selected={tab === id}
								onClick={() => setTab(id)}
								className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
									tab === id
										? 'bg-accent-soft text-accent border-transparent'
										: 'bg-surface border-border-subtle text-ink-muted hover:text-ink'
								}`}
							>
								<Icon className="h-3.5 w-3.5" aria-hidden="true" />
								<span>{label}</span>
							</button>
						))}
					</div>
				</div>

				<button
					type="button"
					aria-label={t('close')}
					onClick={() => dialogRef.current?.close()}
					className="hover:bg-hover rounded p-1"
				>
					<X className="h-4 w-4" aria-hidden="true" />
				</button>
			</div>

			{/* Main Two-Column Studio */}
			<div className="grid max-h-[74vh] grid-cols-1 gap-4 overflow-hidden p-4 md:grid-cols-[1.05fr_0.95fr]">
				{/* Left Column: Source Tab Content */}
				<div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
					{tab === 'library' && (
						<>
							{/* Motif Capture Bar */}
							<div className="bg-surface/60 border-border-subtle space-y-1.5 rounded-md border p-2.5">
								<span className="text-ink-muted block text-[10px] font-semibold tracking-wider uppercase">
									{tr('Capture or Import Custom Motif')}
								</span>
								<div className="flex flex-wrap gap-1.5">
									<button
										type="button"
										disabled={!selectedLayer}
										onClick={() => void handleCaptureLayer()}
										className="ds-btn ds-btn-secondary h-7 px-2 text-[11px]"
									>
										<Layers className="h-3.5 w-3.5" aria-hidden="true" />
										<span>{t('definePatternFromLayer')}</span>
									</button>
									<button
										type="button"
										disabled={!selectedLayer || !activeSelection}
										onClick={() => void handleCaptureSelection()}
										className="ds-btn ds-btn-secondary h-7 px-2 text-[11px]"
									>
										<Scissors className="h-3.5 w-3.5" aria-hidden="true" />
										<span>{tr('From Selection')}</span>
									</button>
									<button
										type="button"
										onClick={() => void handleCaptureCanvas()}
										className="ds-btn ds-btn-secondary h-7 px-2 text-[11px]"
									>
										<ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
										<span>{tr('From Canvas')}</span>
									</button>
									<button
										type="button"
										onClick={() => fileInputRef.current?.click()}
										className="ds-btn ds-btn-secondary h-7 px-2 text-[11px]"
									>
										<Upload className="h-3.5 w-3.5" aria-hidden="true" />
										<span>{tr('Import…')}</span>
									</button>
									<input
										ref={fileInputRef}
										type="file"
										accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
										className="hidden"
										onChange={(e) => {
											void handleImportFile(e.target.files?.[0] ?? null)
											e.target.value = ''
										}}
									/>
								</div>
							</div>

							{/* Swatch Grid */}
							<div className="space-y-1.5">
								<div className="flex items-center justify-between text-[11px]">
									<span className="text-ink-muted font-medium">
										{tr('Saved (')}
										{customPatterns.length}
										{tr(') & Atelier Starters (')}
										{starterSwatches.length})
									</span>
									<span className="text-ink-muted truncate">{activeTileName}</span>
								</div>
								<div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
									{allSwatches.map((sw) => {
										const isSelected =
											spec.patternId === sw.id || spec.tileDataUrl === sw.tileDataUrl
										const isStarter = starterIds.has(sw.id)
										return (
											<div
												key={sw.id}
												className={`group relative overflow-hidden rounded-md border transition-colors ${
													isSelected
														? 'border-border-strong ring-border-strong ring-2'
														: 'border-border-subtle hover:border-border-strong'
												}`}
											>
												<button
													type="button"
													onClick={() => selectSwatch(sw)}
													className="block w-full text-left"
												>
													<div className="checker-bg flex aspect-square w-full items-center justify-center overflow-hidden">
														<img
															src={sw.tileDataUrl}
															alt={sw.name}
															className="h-full w-full object-cover"
														/>
													</div>
													<div className="bg-surface flex items-center justify-between gap-1 px-1.5 py-1">
														<span className="truncate text-[10.5px] font-medium">{sw.name}</span>
														{isSelected && (
															<Check className="text-accent h-3 w-3 shrink-0" aria-hidden="true" />
														)}
													</div>
												</button>
												{!isStarter && (
													<button
														type="button"
														title={`Delete "${sw.name}"`}
														aria-label={`Delete ${sw.name}`}
														onClick={(e) => {
															e.stopPropagation()
															void removeCustomPattern(sw.id)
														}}
														className="bg-panel/90 text-ink-muted hover:text-danger absolute top-1 right-1 rounded p-1 opacity-0 transition-opacity group-hover:opacity-100"
													>
														<Trash2 className="h-3 w-3" aria-hidden="true" />
													</button>
												)}
											</div>
										)
									})}
								</div>
							</div>
						</>
					)}

					{tab === 'procedural' && (
						<div className="space-y-3">
							<div className="bg-surface/60 border-border-subtle flex items-center justify-between rounded-md border px-2.5 py-2 text-[11px]">
								<span className="text-ink-muted">
									{tr('Live vector motif generated via')} <strong>{tr('blob-creator')}</strong>
								</span>
								<button
									type="button"
									onClick={() => void handleSaveCurrentSwatch()}
									className="ds-btn ds-btn-secondary h-6 px-2 text-[10.5px]"
								>
									<Save className="h-3 w-3" aria-hidden="true" />
									<span>{tr('Save Motif')}</span>
								</button>
							</div>
							<ProceduralControls
								spec={procSpec}
								brandKit={activeDoc.brandKit}
								showGeneratorSelect
								compact
								onChange={(patch) =>
									setProcSpec((prev) => ({
										...prev,
										...patch,
										params: patch.params ? { ...patch.params } : prev.params,
										polish: patch.polish ? { ...prev.polish, ...patch.polish } : prev.polish
									}))
								}
							/>
						</div>
					)}

					{tab === 'ai' && (
						<div className="space-y-3 text-xs">
							<div className="space-y-1.5">
								<label htmlFor="ai-pattern-prompt" className="text-ink-muted block font-medium">
									{tr('Seamless Material / Pattern Prompt (Nano Banana 3)')}
								</label>
								<textarea
									id="ai-pattern-prompt"
									rows={3}
									value={aiPrompt}
									onChange={(e) => setAiPrompt(e.target.value)}
									placeholder={tr(
										'Describe a seamless top-down textile, wallpaper, ceramic, or stone texture…'
									)}
									className="bg-surface border-border-subtle focus:border-border-strong w-full resize-none rounded-md border p-2 text-xs outline-none"
								/>
								<div className="flex flex-wrap gap-1">
									{AI_PATTERN_PRESETS.map((preset) => (
										<button
											key={preset}
											type="button"
											onClick={() => setAiPrompt(preset)}
											className="bg-surface border-border-subtle hover:bg-hover rounded border px-2 py-0.5 text-[10px]"
										>
											{preset.slice(0, 26)}…
										</button>
									))}
								</div>
							</div>

							<div className="bg-surface/60 border-border-subtle space-y-2 rounded-md border p-2.5 text-[11px]">
								<div className="flex items-center justify-between gap-2">
									<span className="text-ink-muted font-medium">{tr('Tile Resolution')}</span>
									<div className="flex gap-1">
										{(['1K', '2K'] as const).map((tier) => (
											<button
												key={tier}
												type="button"
												onClick={() => setAiResolution(tier)}
												className={`rounded border px-2.5 py-0.5 text-[10.5px] font-medium ${
													aiResolution === tier
														? 'bg-accent-soft text-accent border-transparent'
														: 'bg-panel border-border-subtle hover:bg-hover'
												}`}
											>
												{tier}
											</button>
										))}
									</div>
								</div>

								<label className="flex cursor-pointer items-center justify-between gap-2">
									<span className="text-ink-muted">
										{tr('Auto 50% Cross-Seam Inpaint Heal (recommended)')}
									</span>
									<input
										type="checkbox"
										disabled={aiTransparent}
										checked={aiHealSeams && !aiTransparent}
										onChange={(e) => setAiHealSeams(e.target.checked)}
										className="accent-accent h-3.5 w-3.5 rounded"
									/>
								</label>

								<label className="flex cursor-pointer items-center justify-between gap-2">
									<span className="text-ink-muted">
										{tr('Transparent Isolated Motif (RGBA PNG)')}
									</span>
									<input
										type="checkbox"
										checked={aiTransparent}
										onChange={(e) => setAiTransparent(e.target.checked)}
										className="accent-accent h-3.5 w-3.5 rounded"
									/>
								</label>

								<label className="flex cursor-pointer items-center justify-between gap-2">
									<span className="text-ink-muted">
										{tr('Use Active Layer as Style Reference')}
									</span>
									<input
										type="checkbox"
										disabled={!selectedLayer?.srcDataUrl}
										checked={aiUseActiveRef && Boolean(selectedLayer?.srcDataUrl)}
										onChange={(e) => setAiUseActiveRef(e.target.checked)}
										className="accent-accent h-3.5 w-3.5 rounded"
									/>
								</label>
							</div>

							{aiError && (
								<div className="border-danger/50 bg-danger/10 text-danger rounded border px-2.5 py-2 text-[11px]">
									{aiError}
								</div>
							)}

							<div className="flex flex-wrap items-center justify-between gap-2">
								<span className="text-ink-muted font-mono-num text-[11px]">
									{tr('Est. cost:')} <strong>{formatUsd(estCost)}</strong>
								</span>
								<div className="flex flex-wrap gap-1.5">
									<button
										type="button"
										disabled={!canHealRaster || Boolean(aiBusyLabel)}
										onClick={() => void handleHealCurrentSeams()}
										className="ds-btn ds-btn-secondary h-8 px-2.5 text-[11px]"
									>
										<Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
										<span>{tr('Heal Selected Seams')}</span>
									</button>
									<button
										type="button"
										disabled={Boolean(aiBusyLabel)}
										onClick={() => void handleForgeAiTile()}
										className="ds-btn ds-btn-primary h-8 px-3 text-[11px]"
									>
										{aiBusyLabel ? (
											<Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
										) : (
											<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
										)}
										<span>{aiBusyLabel ?? tr('Forge Seamless Tile')}</span>
									</button>
								</div>
							</div>
						</div>
					)}
				</div>

				{/* Right Column: Live Tile Repeat Preview + Lattice Controls */}
				<div className="border-border-subtle flex min-h-0 flex-col gap-3 overflow-y-auto border-l pl-4">
					<div className="space-y-1.5">
						<div className="flex items-center justify-between gap-2">
							<button
								type="button"
								aria-pressed={seamCheck}
								onClick={() => setSeamCheck((v) => !v)}
								className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
									seamCheck
										? 'bg-accent-soft text-accent border-transparent'
										: 'bg-surface border-border-subtle text-ink-muted hover:text-ink'
								}`}
							>
								<Crosshair className="h-3 w-3" aria-hidden="true" />
								<span>{tr('50% Seam Check')}</span>
							</button>

							<div className="flex items-center gap-1">
								{(['checker', 'paper', 'dark'] as const).map((bg) => (
									<button
										key={bg}
										type="button"
										onClick={() => setPreviewBg(bg)}
										className={`rounded px-1.5 py-0.5 text-[10px] capitalize ${
											previewBg === bg
												? 'bg-accent-soft text-accent font-medium'
												: 'text-ink-muted hover:text-ink'
										}`}
									>
										{bg}
									</button>
								))}
							</div>
						</div>

						<div
							className={`${previewBgClass} border-border-subtle flex justify-center overflow-hidden rounded-lg border p-2`}
						>
							<canvas
								ref={canvasRef}
								width={320}
								height={320}
								className="block h-56 w-56 rounded"
							/>
						</div>
					</div>

					<PatternControls spec={spec} compact onChange={patchSpec} />
				</div>
			</div>

			{/* Footer */}
			<div className="border-border-subtle flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
				<div className="flex flex-wrap items-center gap-2">
					<button
						type="button"
						disabled={!spec.tileDataUrl}
						onClick={handleUseAsShapeFill}
						className="ds-btn ds-btn-secondary h-8 px-3 text-xs disabled:opacity-40"
					>
						<PaintBucket className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{tr('Use as Shape Fill')}</span>
					</button>
					{canProceduralRelight && (
						<button
							type="button"
							title={tr(
								'Insert live pattern layer + synthesize $0 instant 3D Normals & Depth maps from blob-creator heightmap'
							)}
							onClick={() => void handleInsertAndProceduralRelight()}
							className="ds-btn ds-btn-secondary h-8 px-3 text-xs"
						>
							<Sparkles className="text-accent h-3.5 w-3.5" aria-hidden="true" />
							<span>{tr('Insert + $0 3D Relight')}</span>
						</button>
					)}
					{hasApiKey && canHealRaster && (
						<button
							type="button"
							disabled={Boolean(aiBusyLabel)}
							title={tr(
								'Insert pattern layer and generate 3D Normals + Depth maps for live relighting'
							)}
							onClick={() => void handleInsertAndRelight()}
							className="ds-btn ds-btn-secondary h-8 px-3 text-xs disabled:opacity-40"
						>
							<Sparkles className="text-accent h-3.5 w-3.5" aria-hidden="true" />
							<span>{tr('Insert + 3D Relight Maps')}</span>
						</button>
					)}
				</div>

				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={() => dialogRef.current?.close()}
						className="ds-btn ds-btn-secondary h-8 px-3 text-xs"
					>
						{t('cancel')}
					</button>
					<button
						type="button"
						disabled={Boolean(aiBusyLabel)}
						onClick={handleInsertPatternLayer}
						className="ds-btn ds-btn-primary h-8 px-3.5 text-xs disabled:opacity-40"
					>
						{t('insertPatternLayer')}
					</button>
				</div>
			</div>
		</dialog>
	)
}
