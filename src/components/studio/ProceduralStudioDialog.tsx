// Native Procedural Vector Studio <dialog> (blob-creator)
// -------------------------------------------------------
// Description: Interactive studio browsing all 21 deterministic blob-creator SVG generators,
// live preview, OKLCH palettes, cohesive sets, procedural layer masks, and pattern library export.

import { Dices, Layers, Plus, Save, Shapes, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useT, useTr } from '../../lib/i18n'
import { makeId } from '../../lib/id'
import {
	createDefaultProceduralSpec,
	getProceduralGenerator,
	listProceduralGenerators,
	makeRandomSeed,
	PROCEDURAL_CATEGORY_LABELS,
	PROCEDURAL_CATEGORY_ORDER,
	proceduralSvgToDataUrl,
	renderProceduralSvgMarkup,
	type ElementCategory,
	type SetCohesion
} from '../../lib/proceduralSvg'
import type { ProceduralSvgSpec } from '../../lib/types'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { ProceduralControls } from './ProceduralControls'
import { useNativeDialog } from './useNativeDialog'

const SET_COUNTS = [4, 6, 8] as const
const SET_COHESIONS: ReadonlyArray<{ id: SetCohesion; label: string }> = [
	{ id: 'tight', label: 'Tight' },
	{ id: 'balanced', label: 'Balanced' },
	{ id: 'playful', label: 'Playful' },
	{ id: 'eclectic', label: 'Eclectic' }
]

export function ProceduralStudioDialog() {
	const tr = useTr()
	const t = useT()
	const open = useStudioStore((s) => s.proceduralDialogOpen)
	const setProceduralDialogOpen = useStudioStore((s) => s.setProceduralDialogOpen)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const addProceduralLayer = useStudioStore((s) => s.addProceduralLayer)
	const addProceduralSetLayers = useStudioStore((s) => s.addProceduralSetLayers)
	const applyProceduralMaskToLayer = useStudioStore((s) => s.applyProceduralMaskToLayer)
	const generateProceduralRelightMaps = useStudioStore((s) => s.generateProceduralRelightMaps)
	const saveCustomPatternSwatch = useStudioStore((s) => s.saveCustomPatternSwatch)
	const showToast = useStudioStore((s) => s.showToast)

	const dialogRef = useRef<HTMLDialogElement>(null)
	useNativeDialog(dialogRef, open, () => setProceduralDialogOpen(false))

	const allGenerators = useMemo(() => listProceduralGenerators(), [])
	const [category, setCategory] = useState<'all' | 'tileable' | 'height' | ElementCategory>('all')
	const [previewBg, setPreviewBg] = useState<'checker' | 'paper' | 'dark'>('checker')
	const [setCount, setSetCount] = useState<4 | 6 | 8>(4)
	const [setCohesion, setSetCohesion] = useState<SetCohesion>('balanced')
	const [busyMask, setBusyMask] = useState(false)
	const [busyRelight, setBusyRelight] = useState(false)

	const [spec, setSpec] = useState<ProceduralSvgSpec>(() =>
		createDefaultProceduralSpec('bauhaus', { seed: 'atelier-01' })
	)

	// Re-sync brand kit option lightly only when dialog opens with default palette
	useEffect(() => {
		if (!open) return
		setSpec((prev) => ({ ...prev }))
	}, [open])

	// Lazy-memoize tiny Atelier Copper thumbnails for all 21 generators only once dialog opens
	const generatorThumbs = useMemo(() => {
		if (!open) return new Map<string, string>()
		const map = new Map<string, string>()
		for (const gen of allGenerators) {
			const thumbSpec = createDefaultProceduralSpec(gen.id, {
				seed: `thumb-${gen.id}`,
				paletteId: 'atelier-copper',
				transparentBg: true
			})
			const svg = renderProceduralSvgMarkup(thumbSpec, 128, 128)
			map.set(gen.id, proceduralSvgToDataUrl(svg))
		}
		return map
	}, [open, allGenerators])

	const filteredGenerators = useMemo(() => {
		if (category === 'all') return allGenerators
		if (category === 'tileable') return allGenerators.filter((g) => Boolean(g.supportsTileable))
		if (category === 'height') return allGenerators.filter((g) => Boolean(g.supportsHeightMap))
		return allGenerators.filter((g) => g.category === category)
	}, [allGenerators, category])

	const activeGen = useMemo(() => getProceduralGenerator(spec.generatorId), [spec.generatorId])
	const selectedLayer = useMemo(
		() => activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId) ?? null,
		[activeDoc.layers, activeDoc.selectedLayerId]
	)

	const previewDataUrl = useMemo(() => {
		if (!open) return ''
		const svg = renderProceduralSvgMarkup(spec, 480, 480, activeDoc.brandKit)
		return proceduralSvgToDataUrl(svg)
	}, [open, spec, activeDoc.brandKit])

	const handleSelectGenerator = (genId: string) => {
		const fresh = createDefaultProceduralSpec(genId, {
			seed: makeRandomSeed(genId),
			paletteId: spec.paletteId,
			brandKit: activeDoc.brandKit,
			tileable: spec.tileable
		})
		setSpec({
			...fresh,
			customPalette: spec.customPalette
		})
	}

	const handlePatchSpec = (patch: Partial<ProceduralSvgSpec>) => {
		setSpec((prev) => ({
			...prev,
			...patch,
			params: patch.params ? { ...patch.params } : prev.params,
			polish: patch.polish ? { ...prev.polish, ...patch.polish } : prev.polish
		}))
	}

	const handleInsertLayer = () => {
		addProceduralLayer(spec)
		dialogRef.current?.close()
	}

	const handleInsertWith3DRelight = async () => {
		if (!activeGen.supportsHeightMap) return
		setBusyRelight(true)
		try {
			const id = addProceduralLayer({ ...spec, outputMode: 'color' })
			await generateProceduralRelightMaps(id)
			dialogRef.current?.close()
		} finally {
			setBusyRelight(false)
		}
	}

	const handleInsertSet = () => {
		addProceduralSetLayers(spec, setCount, setCohesion)
		dialogRef.current?.close()
	}

	const handleApplyMask = async () => {
		if (!selectedLayer) return
		setBusyMask(true)
		try {
			await applyProceduralMaskToLayer(selectedLayer.id, spec)
			dialogRef.current?.close()
		} finally {
			setBusyMask(false)
		}
	}

	const handleSaveMotif = async () => {
		const svg = renderProceduralSvgMarkup(spec, 320, 320, activeDoc.brandKit)
		await saveCustomPatternSwatch({
			id: makeId('pat'),
			name: `${activeGen.shortName} · ${spec.seed.slice(0, 8)}`,
			createdAt: Date.now(),
			width: 320,
			height: 320,
			tileDataUrl: proceduralSvgToDataUrl(svg),
			sourceKind: 'procedural',
			proceduralSpec: structuredClone(spec)
		})
		showToast(`Saved "${activeGen.shortName}" to Pattern Library`, 'success')
	}

	const previewBgClass =
		previewBg === 'paper' ? 'bg-[#f9f6f1]' : previewBg === 'dark' ? 'bg-[#130f0c]' : 'checker-bg'

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="procedural-studio-title"
			className="ds-dialog-wide w-[880px]"
		>
			<div className="border-border-subtle flex items-center justify-between border-b px-4 py-3">
				<div className="flex items-center gap-2">
					<Shapes className="text-accent h-4 w-4" aria-hidden="true" />
					<h1 id="procedural-studio-title" className="text-[13.5px] font-semibold tracking-tight">
						{t('proceduralStudioTitle')}
					</h1>
					<span className="text-ink-muted text-[11px]">
						{allGenerators.length} {tr('deterministic SVG generators · blob-creator')}
					</span>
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

			<div className="grid max-h-[74vh] grid-cols-1 gap-4 overflow-hidden p-4 md:grid-cols-[1.15fr_0.85fr]">
				{/* Left Column: Live Preview Stage + 21-Generator Gallery */}
				<div className="flex min-h-0 flex-col gap-3">
					{/* Live Preview Stage */}
					<div className="border-border-subtle relative overflow-hidden rounded-lg border">
						<div
							className={`${previewBgClass} flex h-56 items-center justify-center p-4 transition-colors`}
						>
							{previewDataUrl && (
								<img
									src={previewDataUrl}
									alt={`${activeGen.name} procedural preview`}
									className="max-h-full max-w-full object-contain drop-shadow-xs"
								/>
							)}
						</div>
						<div className="bg-panel/90 border-border-subtle absolute right-2 bottom-2 flex items-center gap-1 rounded border p-0.5 backdrop-blur-xs">
							{(['checker', 'paper', 'dark'] as const).map((bg) => (
								<button
									key={bg}
									type="button"
									onClick={() => setPreviewBg(bg)}
									className={`rounded px-1.5 py-0.5 text-[10px] font-medium capitalize ${
										previewBg === bg
											? 'bg-accent-soft text-accent'
											: 'text-ink-muted hover:text-ink'
									}`}
								>
									{bg}
								</button>
							))}
						</div>
						<button
							type="button"
							title={tr('Shuffle seed')}
							onClick={() => handlePatchSpec({ seed: makeRandomSeed(spec.generatorId) })}
							className="bg-panel/90 border-border-subtle hover:border-border-strong absolute top-2 right-2 flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-medium backdrop-blur-xs"
						>
							<Dices className="text-accent h-3.5 w-3.5" aria-hidden="true" />
							<span>{tr('Random')}</span>
						</button>
					</div>

					{/* Category Filter Pills */}
					<div className="flex flex-wrap gap-1">
						<button
							type="button"
							aria-pressed={category === 'all'}
							onClick={() => setCategory('all')}
							className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition-colors ${
								category === 'all'
									? 'bg-accent-soft text-accent border-transparent'
									: 'bg-surface border-border-subtle text-ink-muted hover:text-ink'
							}`}
						>
							{tr('All (')}
							{allGenerators.length})
						</button>
						<button
							type="button"
							aria-pressed={category === 'tileable'}
							onClick={() => setCategory('tileable')}
							className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition-colors ${
								category === 'tileable'
									? 'bg-accent-soft text-accent border-transparent'
									: 'bg-surface border-border-subtle text-ink-muted hover:text-ink'
							}`}
						>
							{tr('Seamless')}
						</button>
						<button
							type="button"
							aria-pressed={category === 'height'}
							onClick={() => setCategory('height')}
							className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition-colors ${
								category === 'height'
									? 'bg-accent-soft text-accent border-transparent'
									: 'bg-surface border-border-subtle text-ink-muted hover:text-ink'
							}`}
						>
							{tr('3D Height ($0)')}
						</button>
						{PROCEDURAL_CATEGORY_ORDER.map((cat) => (
							<button
								key={cat}
								type="button"
								aria-pressed={category === cat}
								onClick={() => setCategory(cat)}
								className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition-colors ${
									category === cat
										? 'bg-accent-soft text-accent border-transparent'
										: 'bg-surface border-border-subtle text-ink-muted hover:text-ink'
								}`}
							>
								{PROCEDURAL_CATEGORY_LABELS[cat]}
							</button>
						))}
					</div>

					{/* Scrollable Generator Gallery */}
					<div className="grid min-h-0 flex-1 grid-cols-3 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-4">
						{filteredGenerators.map((gen) => {
							const active = gen.id === spec.generatorId
							const thumb = generatorThumbs.get(gen.id)
							return (
								<button
									key={gen.id}
									type="button"
									title={gen.description}
									aria-pressed={active}
									onClick={() => handleSelectGenerator(gen.id)}
									className={`relative flex flex-col items-center gap-1 rounded-md border p-1.5 text-center transition-colors ${
										active
											? 'bg-accent-soft text-accent border-transparent'
											: 'bg-surface border-border-subtle hover:bg-hover hover:border-border-strong'
									}`}
								>
									<div className="checker-bg relative flex h-12 w-full items-center justify-center overflow-hidden rounded">
										{thumb && (
											<img
												src={thumb}
												alt=""
												aria-hidden="true"
												className="h-11 w-11 object-contain"
											/>
										)}
										{(gen.supportsHeightMap || gen.supportsTileable) && (
											<div className="absolute right-0.5 bottom-0.5 flex gap-0.5">
												{gen.supportsHeightMap && (
													<span className="bg-panel/90 text-accent rounded px-1 text-[8px] font-bold">
														3D
													</span>
												)}
												{gen.supportsTileable && (
													<span className="bg-panel/90 text-ink-muted rounded px-1 text-[8px] font-semibold">
														∞
													</span>
												)}
											</div>
										)}
									</div>
									<span className="w-full truncate text-[10.5px] font-medium">{gen.shortName}</span>
								</button>
							)
						})}
					</div>
				</div>

				{/* Right Column: Live Controls + Cohesive Set */}
				<div className="border-border-subtle flex min-h-0 flex-col gap-3 overflow-y-auto border-l pl-4">
					<div>
						<div className="flex items-baseline justify-between gap-2">
							<h2 className="text-[13px] font-semibold tracking-tight">{activeGen.name}</h2>
							<span className="text-ink-muted text-[10px] uppercase">
								{PROCEDURAL_CATEGORY_LABELS[activeGen.category]}
							</span>
						</div>
						<p className="text-ink-muted mt-0.5 text-[11px] leading-snug">
							{activeGen.description}
						</p>
					</div>

					<ProceduralControls
						spec={spec}
						brandKit={activeDoc.brandKit}
						onChange={handlePatchSpec}
					/>

					{/* Cohesive Multi-Layer Set */}
					<div className="bg-surface/60 border-border-subtle space-y-2 rounded-md border p-2.5">
						<div className="flex items-center gap-1.5 text-[11px] font-semibold">
							<Sparkles className="text-accent h-3.5 w-3.5" aria-hidden="true" />
							<span>{t('insertProceduralSet')}</span>
						</div>
						<div className="flex flex-wrap items-center gap-1.5">
							<div className="flex gap-1">
								{SET_COUNTS.map((cnt) => (
									<button
										key={cnt}
										type="button"
										onClick={() => setSetCount(cnt)}
										className={`rounded border px-2 py-0.5 text-[10.5px] font-medium ${
											setCount === cnt
												? 'bg-accent-soft text-accent border-transparent'
												: 'bg-panel border-border-subtle hover:bg-hover'
										}`}
									>
										{cnt}×
									</button>
								))}
							</div>
							<select
								aria-label={tr('Cohesive set variation')}
								value={setCohesion}
								onChange={(e) => setSetCohesion(e.target.value as SetCohesion)}
								className="h-6 min-w-0 flex-1 px-1.5 text-[10.5px]"
							>
								{SET_COHESIONS.map((c) => (
									<option key={c.id} value={c.id}>
										{c.label}
									</option>
								))}
							</select>
							<button
								type="button"
								onClick={handleInsertSet}
								className="ds-btn ds-btn-secondary h-6 px-2 text-[10.5px]"
							>
								<Layers className="h-3 w-3" aria-hidden="true" />
								<span>
									{tr('Insert')} {setCount}
								</span>
							</button>
						</div>
					</div>
				</div>
			</div>

			{/* Dialog Footer */}
			<div className="border-border-subtle flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
				<div className="flex flex-wrap items-center gap-2">
					<button
						type="button"
						onClick={() => void handleSaveMotif()}
						className="ds-btn ds-btn-secondary h-8 px-3 text-xs"
					>
						<Save className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('saveToPatternLib')}</span>
					</button>
					<button
						type="button"
						disabled={!selectedLayer || busyMask}
						title={
							selectedLayer
								? `Apply silhouette as opacity mask on "${selectedLayer.name}"`
								: tr('Select a layer first to apply a procedural mask')
						}
						onClick={() => void handleApplyMask()}
						className="ds-btn ds-btn-secondary h-8 px-3 text-xs disabled:opacity-40"
					>
						<span>{busyMask ? tr('Masking…') : t('applyAsLayerMask')}</span>
					</button>
				</div>

				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={() => dialogRef.current?.close()}
						className="ds-btn ds-btn-secondary h-8 px-3 text-xs"
					>
						{t('cancel')}
					</button>
					{activeGen.supportsHeightMap && (
						<button
							type="button"
							disabled={busyRelight}
							title={tr('Insert vector layer + synthesize $0 instant 3D Normals & Depth maps')}
							onClick={() => void handleInsertWith3DRelight()}
							className="ds-btn ds-btn-secondary h-8 px-3 text-xs disabled:opacity-40"
						>
							<Sparkles className="text-accent h-3.5 w-3.5" aria-hidden="true" />
							<span>{busyRelight ? tr('Building 3D…') : tr('Insert + $0 3D Relight')}</span>
						</button>
					)}
					<button
						type="button"
						onClick={handleInsertLayer}
						className="ds-btn ds-btn-primary h-8 px-3.5 text-xs"
					>
						<Plus className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('insertProceduralLayer')}</span>
					</button>
				</div>
			</div>
		</dialog>
	)
}
