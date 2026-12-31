// Live Visual Filter Gallery (<dialog>)
// -------------------------------------
// Description: Interactive WebGL2 Filter Gallery modal allowing artists to search, browse all
// 45 Classics / Modern / 3D-Aware filters with a real-time split-compare canvas preview on the
// active layer, tweak parameters live, and either Add to Filter Stack (non-destructive) or Bake.

import {
	ChevronDown,
	ChevronRight,
	Columns2,
	Layers,
	Plus,
	RotateCcw,
	Search,
	Sparkles,
	X
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
	createLayerFilterNode,
	FILTER_CATALOG,
	FILTER_CATEGORIES,
	getDefaultFilterParams,
	getFilterCatalogEntry,
	type FilterParamDef,
	type LayerFilterCategory,
	type LayerFilterId
} from '../../lib/filterCatalog'
import type { LayerFilterNode } from '../../lib/types'
import { FilterPreviewEngine } from '../../lib/webgl/filterRunner'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { GroupedBlendSelect } from './BlendModePicker'
import { StudioSlider } from './StudioSlider'
import { useNativeDialog } from './useNativeDialog'
import { getActiveCompositor } from './Viewport'
import { useTr } from '../../lib/i18n'

function GalleryColorRow({
	label,
	hex,
	onChange
}: {
	label: string
	hex: string
	onChange: (val: string) => void
}) {
	const [draft, setDraft] = useState(hex.toUpperCase())
	useEffect(() => {
		setDraft(hex.toUpperCase())
	}, [hex])
	const commitHex = (raw: string) => {
		const clean = raw.trim().replace(/^#?/, '#')
		if (/^#[0-9a-f]{6}$/i.test(clean)) onChange(clean.toLowerCase())
		else setDraft(hex.toUpperCase())
	}
	return (
		<div className="flex items-center justify-between gap-2">
			<span className="text-ink-muted text-[10.5px]">{label}</span>
			<div className="border-border-subtle bg-surface flex h-6 items-center gap-1.5 rounded border px-1.5 text-[10.5px]">
				<input
					type="color"
					aria-label={label}
					value={hex}
					onChange={(e) => onChange(e.target.value)}
					className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
				/>
				<input
					type="text"
					aria-label={`${label} HEX`}
					value={draft}
					maxLength={7}
					onChange={(e) => {
						const v = e.target.value
						setDraft(v)
						const clean = v.trim().replace(/^#?/, '#')
						if (/^#[0-9a-f]{6}$/i.test(clean)) onChange(clean.toLowerCase())
					}}
					onBlur={() => commitHex(draft)}
					onKeyDown={(e) => {
						if (e.key === 'Enter') {
							commitHex(draft)
							e.currentTarget.blur()
						}
					}}
					className="font-mono-num text-ink w-[58px] bg-transparent text-[10.5px] uppercase focus:outline-none"
				/>
			</div>
		</div>
	)
}

function GalleryParamRow({
	def,
	value,
	onChange
}: {
	def: FilterParamDef
	value: number | string | undefined
	onChange: (val: number | string) => void
}) {
	const tr = useTr()
	const paramLabel = tr(def.label)
	if (def.kind === 'select') {
		const numVal = typeof value === 'number' ? value : def.defaultValue
		const totalChars = def.options.reduce((sum, opt) => sum + tr(opt.label).length, 0)
		const fitsSegmented = def.options.length <= 2 && totalChars <= 16

		if (fitsSegmented) {
			return (
				<div className="flex min-w-0 items-center justify-between gap-2">
					<span className="text-ink-muted shrink-0 text-[10.5px]">{paramLabel}</span>
					<div className="ds-segmented min-w-0">
						{def.options.map((opt) => (
							<button
								key={opt.value}
								type="button"
								aria-pressed={Math.round(numVal) === opt.value}
								onClick={() => onChange(opt.value)}
								className="ds-segmented-btn h-5 px-2 text-[10px]"
							>
								{tr(opt.label)}
							</button>
						))}
					</div>
				</div>
			)
		}

		return (
			<label className="flex min-w-0 items-center justify-between gap-2">
				<span className="text-ink-muted shrink-0 text-[10.5px]">{paramLabel}</span>
				<select
					aria-label={paramLabel}
					value={Math.round(numVal)}
					onChange={(e) => onChange(Number(e.target.value))}
					className="ds-select h-6 min-w-0 flex-1 text-[10.5px]"
				>
					{def.options.map((opt) => (
						<option key={opt.value} value={opt.value}>
							{tr(opt.label)}
						</option>
					))}
				</select>
			</label>
		)
	}

	if (def.kind === 'color') {
		const hex = typeof value === 'string' ? value : def.defaultValue
		return <GalleryColorRow label={paramLabel} hex={hex} onChange={(val) => onChange(val)} />
	}

	const numVal = typeof value === 'number' ? value : def.defaultValue
	const dec = def.decimals ?? 2
	const displayOverride = def.prefix
		? `${def.prefix}${numVal.toFixed(dec).replace(/\.0$/, '')}`
		: undefined
	return (
		<StudioSlider
			label={paramLabel}
			min={def.min}
			max={def.max}
			step={def.step}
			curve={def.curve}
			value={numVal}
			defaultValue={def.defaultValue}
			unit={def.unit}
			decimals={dec}
			displayOverride={displayOverride}
			readoutClassName="font-mono-num w-11 shrink-0 text-right"
			onChange={(v) => onChange(v)}
		/>
	)
}

function loadImgAsync(src: string): Promise<HTMLImageElement | null> {
	return new Promise((resolve) => {
		const img = new Image()
		img.onload = () => resolve(img)
		img.onerror = () => resolve(null)
		img.src = src
	})
}

export function FilterGalleryDialog() {
	const tr = useTr()
	const open = useStudioStore((s) => s.filterGalleryOpen)
	const setFilterGalleryOpen = useStudioStore((s) => s.setFilterGalleryOpen)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const addLayerFilter = useStudioStore((s) => s.addLayerFilter)
	const bakeLayerFilters = useStudioStore((s) => s.bakeLayerFilters)
	const activateDockPanel = useStudioStore((s) => s.activateDockPanel)
	const setActiveOpCard = useStudioStore((s) => s.setActiveOpCard)
	const lastUsedFilterType = useStudioStore((s) => s.lastUsedFilterType)
	const showToast = useStudioStore((s) => s.showToast)

	const dialogRef = useRef<HTMLDialogElement>(null)
	const canvasRef = useRef<HTMLCanvasElement>(null)
	const engineRef = useRef<FilterPreviewEngine | null>(null)
	const stageRef = useRef<HTMLDivElement>(null)

	useNativeDialog(dialogRef, open, () => setFilterGalleryOpen(false))

	const [category, setCategory] = useState<LayerFilterCategory | 'all'>('all')
	const [query, setQuery] = useState('')
	const [selectedType, setSelectedType] = useState<LayerFilterId>(lastUsedFilterType ?? 'kuwahara')
	const [draftNode, setDraftNode] = useState<LayerFilterNode>(() =>
		createLayerFilterNode(lastUsedFilterType ?? 'kuwahara', 'preview')
	)
	const [splitCompare, setSplitCompare] = useState(true)
	const [splitX, setSplitX] = useState(0.45)
	const [sourceReady, setSourceReady] = useState(false)
	const [busyBake, setBusyBake] = useState(false)
	const [showAdvanced, setShowAdvanced] = useState(false)

	const targetLayer =
		activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId) ??
		activeDoc.layers[activeDoc.layers.length - 1]

	const filteredEntries = useMemo(() => {
		const q = query.trim().toLowerCase()
		return FILTER_CATALOG.filter((entry) => {
			if (category !== 'all' && entry.category !== category) return false
			if (!q) return true
			return (
				entry.name.toLowerCase().includes(q) ||
				entry.shortName.toLowerCase().includes(q) ||
				entry.category.toLowerCase().includes(q) ||
				entry.tier.toLowerCase().includes(q)
			)
		})
	}, [category, query])

	const activeEntry = getFilterCatalogEntry(selectedType)

	// Switch filter draft when picking another filter in the gallery
	const selectFilter = (id: LayerFilterId) => {
		setSelectedType(id)
		setDraftNode(createLayerFilterNode(id, 'preview'))
		setShowAdvanced(false)
	}

	// Capture active layer (or composited scene) into GPU preview engine when dialog opens
	useEffect(() => {
		if (!open) {
			engineRef.current?.dispose()
			engineRef.current = null
			setSourceReady(false)
			return
		}

		let cancelled = false
		const init = async () => {
			const canvas = canvasRef.current
			if (!canvas) return
			const engine = new FilterPreviewEngine(canvas)
			engineRef.current = engine
			if (!engine.isReady) return

			let sourceEl: HTMLCanvasElement | HTMLImageElement | null = null
			const comp = getActiveCompositor()
			if (comp && targetLayer) {
				try {
					const dataUrl = await comp.renderSingleLayerWithFiltersDataUrl(activeDoc, targetLayer.id)
					if (dataUrl) sourceEl = await loadImgAsync(dataUrl)
				} catch {
					// Fallback below
				}
			}
			if (!sourceEl && targetLayer?.srcDataUrl) {
				sourceEl = await loadImgAsync(targetLayer.srcDataUrl)
			}
			if (!sourceEl && comp) {
				try {
					const blob = await comp.exportCompositedBlob(activeDoc, 'image/png', 0.9, false)
					const url = URL.createObjectURL(blob)
					sourceEl = await loadImgAsync(url)
					URL.revokeObjectURL(url)
				} catch {
					// Ignore
				}
			}
			if (!sourceEl || cancelled) return

			const normalImg = targetLayer?.perception.normalDataUrl
				? await loadImgAsync(targetLayer.perception.normalDataUrl)
				: null
			const depthImg = targetLayer?.perception.depthDataUrl
				? await loadImgAsync(targetLayer.perception.depthDataUrl)
				: null
			if (cancelled) return

			engine.setSource(sourceEl, normalImg, depthImg)
			setSourceReady(true)
		}

		void init()
		return () => {
			cancelled = true
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open])

	// Render live GPU preview whenever filter params or split wipe change
	useEffect(() => {
		if (!open || !sourceReady || !engineRef.current) return
		engineRef.current.renderFilter(draftNode, splitCompare ? splitX : 0)
	}, [open, sourceReady, draftNode, splitCompare, splitX])

	const handleAddToStack = () => {
		if (!targetLayer) {
			showToast('Select a layer first', 'error')
			return
		}
		const newId = addLayerFilter(targetLayer.id, draftNode.type, { ...draftNode.params })
		if (newId && (draftNode.opacity !== 1 || draftNode.blendMode !== 'normal')) {
			useStudioStore
				.getState()
				.updateLayerFilter(
					targetLayer.id,
					newId,
					{ opacity: draftNode.opacity, blendMode: draftNode.blendMode },
					false
				)
		}
		activateDockPanel('layer')
		setActiveOpCard('filters')
		setFilterGalleryOpen(false)
	}

	const handleBakeDirectly = async () => {
		if (!targetLayer) {
			showToast('Select a layer first', 'error')
			return
		}
		const comp = getActiveCompositor()
		if (!comp) return
		setBusyBake(true)
		try {
			const previewDoc = {
				...activeDoc,
				layers: activeDoc.layers.map((l) =>
					l.id === targetLayer.id ? { ...l, filters: [...(l.filters ?? []), draftNode] } : l
				)
			}
			const bakedUrl = await comp.renderSingleLayerWithFiltersDataUrl(previewDoc, targetLayer.id)
			if (bakedUrl) {
				bakeLayerFilters(targetLayer.id, bakedUrl)
				showToast(`Baked ${activeEntry.name}`, 'success')
				setFilterGalleryOpen(false)
			}
		} catch (err) {
			showToast(err instanceof Error ? err.message : 'Failed to bake filter', 'error')
		} finally {
			setBusyBake(false)
		}
	}

	const startSplitDrag = (e: React.PointerEvent<HTMLDivElement>) => {
		if (!splitCompare) return
		const rect = canvasRef.current?.getBoundingClientRect()
		if (!rect || rect.width <= 1) return
		const update = (clientX: number) => {
			setSplitX(Math.max(0.02, Math.min(0.98, (clientX - rect.left) / rect.width)))
		}
		update(e.clientX)
		const onMove = (ev: PointerEvent) => update(ev.clientX)
		const onUp = () => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
	}

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="filter-gallery-title"
			className="ds-dialog-shell w-[min(96vw,1040px)] max-w-[1040px]"
		>
			{/* Header */}
			<div className="border-border-subtle bg-toolbar flex h-10 shrink-0 items-center justify-between border-b px-3.5">
				<div className="flex items-center gap-2">
					<Sparkles className="text-accent h-4 w-4" aria-hidden="true" />
					<h2 id="filter-gallery-title" className="text-sm font-semibold tracking-tight">
						{tr('Filter Gallery')}
					</h2>
					<span className="ds-badge font-mono-num">
						{FILTER_CATALOG.length} {tr('GPU Filters')}
					</span>
				</div>
				<div className="flex items-center gap-2">
					<button
						type="button"
						aria-pressed={splitCompare}
						onClick={() => setSplitCompare(!splitCompare)}
						className={`flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-medium transition-colors ${
							splitCompare
								? 'bg-accent-soft text-accent-ink border-transparent'
								: 'border-border-subtle bg-surface hover:bg-hover text-ink-muted'
						}`}
					>
						<Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{tr('Split')}</span>
					</button>
					<button
						type="button"
						aria-label={tr('Close Filter Gallery')}
						onClick={() => setFilterGalleryOpen(false)}
						className="hover:bg-hover text-ink-muted hover:text-ink flex h-6 w-6 items-center justify-center rounded"
					>
						<X className="h-4 w-4" aria-hidden="true" />
					</button>
				</div>
			</div>

			{/* 3-Column Body: Catalog | Live GPU Stage | Parameters */}
			<div className="flex min-h-0 flex-1 overflow-hidden">
				{/* Left: Search + Categories + Filter List */}
				<aside className="border-border-subtle bg-panel flex w-56 shrink-0 flex-col border-r">
					<div className="border-border-subtle space-y-1.5 border-b p-2">
						<div className="relative">
							<Search
								className="text-ink-faint pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2"
								aria-hidden="true"
							/>
							<input
								type="search"
								value={query}
								onChange={(e) => setQuery(e.target.value)}
								placeholder={tr('Search filters…')}
								aria-label={tr('Search filters')}
								className="bg-surface border-border-subtle h-6 w-full rounded border pr-2 pl-6 text-[11px]"
							/>
						</div>
						<div className="flex flex-wrap gap-1">
							<button
								type="button"
								aria-pressed={category === 'all'}
								onClick={() => setCategory('all')}
								className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
									category === 'all'
										? 'bg-accent text-on-accent'
										: 'bg-well text-ink-muted hover:text-ink'
								}`}
							>
								{tr('All')}
							</button>
							{FILTER_CATEGORIES.map((cat) => (
								<button
									key={cat.id}
									type="button"
									aria-pressed={category === cat.id}
									onClick={() => setCategory(cat.id)}
									className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
										category === cat.id
											? 'bg-accent text-on-accent'
											: 'bg-well text-ink-muted hover:text-ink'
									}`}
								>
									{tr(cat.shortLabel)}
								</button>
							))}
						</div>
					</div>

					<div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-1.5">
						{filteredEntries.map((entry) => {
							const active = entry.id === selectedType
							return (
								<button
									key={entry.id}
									type="button"
									onClick={() => selectFilter(entry.id)}
									className={`flex w-full items-center justify-between gap-1.5 rounded px-2 py-1.5 text-left text-[11px] transition-colors ${
										active
											? 'bg-accent-soft text-accent-ink border border-transparent font-semibold'
											: 'hover:bg-hover text-ink border border-transparent'
									}`}
								>
									<span className="truncate">{tr(entry.name)}</span>
									{entry.tier === '3d' ? (
										<span className="bg-accent/15 text-accent-ink shrink-0 rounded px-1 text-[9px] font-semibold">
											3D
										</span>
									) : entry.tier === 'modern' ? (
										<span className="bg-well text-ink-faint shrink-0 rounded px-1 text-[9px]">
											{tr('New')}
										</span>
									) : null}
								</button>
							)
						})}
					</div>
				</aside>

				{/* Center: Live WebGL2 Preview Stage with Draggable Split Wipe */}
				<div
					ref={stageRef}
					onPointerDown={startSplitDrag}
					className={`bg-well relative flex min-w-0 flex-1 items-center justify-center overflow-hidden p-4 select-none ${
						splitCompare ? 'cursor-ew-resize' : ''
					}`}
				>
					<div className="relative flex max-h-full max-w-full items-center justify-center">
						<canvas
							ref={canvasRef}
							className="border-border-strong max-h-[460px] max-w-full rounded border object-contain shadow-sm"
						/>
						{splitCompare && sourceReady && (
							<div
								style={{ left: `${splitX * 100}%` }}
								className="bg-accent pointer-events-none absolute top-0 bottom-0 w-0.5 -translate-x-1/2"
							>
								<span className="bg-panel border-border-strong text-ink-muted absolute top-2 right-2 rounded border px-1.5 py-0.5 text-[9.5px] font-semibold">
									{tr('Before')}
								</span>
								<span className="bg-panel border-border-strong text-accent-ink absolute top-2 left-2 rounded border px-1.5 py-0.5 text-[9.5px] font-semibold">
									{tr(activeEntry.shortName)}
								</span>
							</div>
						)}
					</div>
					{!targetLayer && (
						<div className="text-ink-muted text-xs">{tr('Add a layer to preview filters')}</div>
					)}
				</div>

				{/* Right: Live Filter Parameters */}
				<aside className="border-border-subtle bg-panel flex w-64 shrink-0 flex-col border-l">
					<div className="border-border-subtle flex items-center justify-between border-b px-3 py-2">
						<span className="truncate text-xs font-semibold">{activeEntry.name}</span>
						<button
							type="button"
							title={tr('Reset parameters')}
							onClick={() =>
								setDraftNode((prev) => ({
									...prev,
									opacity: activeEntry.defaultOpacity ?? 1,
									blendMode: activeEntry.defaultBlendMode ?? 'normal',
									params: getDefaultFilterParams(activeEntry.id)
								}))
							}
							className="hover:bg-hover text-ink-muted hover:text-ink flex h-5 items-center gap-1 rounded px-1.5 text-[10px]"
						>
							<RotateCcw className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Reset')}</span>
						</button>
					</div>

					<div className="min-h-0 flex-1 space-y-2.5 overflow-x-hidden overflow-y-auto p-3 text-[11px]">
						{(() => {
							const primaryParams = activeEntry.params.filter((p) => !p.advanced)
							const advancedParams = activeEntry.params.filter((p) => p.advanced)
							const advModified = advancedParams.some((def) => {
								const v = draftNode.params[def.key]
								if (v === undefined) return false
								if (def.kind === 'color') {
									return typeof v === 'string' && v.toLowerCase() !== def.defaultValue.toLowerCase()
								}
								return typeof v === 'number' && Math.abs(v - def.defaultValue) > 1e-4
							})
							return (
								<>
									{primaryParams.map((def) => (
										<GalleryParamRow
											key={def.key}
											def={def}
											value={draftNode.params[def.key]}
											onChange={(val) =>
												setDraftNode((prev) => ({
													...prev,
													params: { ...prev.params, [def.key]: val }
												}))
											}
										/>
									))}
									{advancedParams.length > 0 && (
										<div className="space-y-2 pt-0.5">
											<button
												type="button"
												aria-expanded={showAdvanced}
												onClick={() => setShowAdvanced((prev) => !prev)}
												className="text-ink-muted hover:text-ink flex w-full items-center gap-1 text-[10px] font-medium"
											>
												{showAdvanced ? (
													<ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
												) : (
													<ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
												)}
												<span>{tr('More options')}</span>
												{advModified && (
													<span
														className="bg-accent h-1.5 w-1.5 rounded-full"
														aria-label={tr('Modified')}
													/>
												)}
											</button>
											{showAdvanced && (
												<div className="border-border-subtle/50 space-y-2.5 border-l pl-2">
													{advancedParams.map((def) => (
														<GalleryParamRow
															key={def.key}
															def={def}
															value={draftNode.params[def.key]}
															onChange={(val) =>
																setDraftNode((prev) => ({
																	...prev,
																	params: { ...prev.params, [def.key]: val }
																}))
															}
														/>
													))}
												</div>
											)}
										</div>
									)}
								</>
							)
						})()}

						<div className="border-border-subtle space-y-2 border-t pt-2.5">
							<div className="flex items-center justify-between gap-2">
								<span className="text-ink-muted text-[10.5px]">{tr('Blend')}</span>
								<GroupedBlendSelect
									ariaLabel="Filter blend mode"
									value={draftNode.blendMode}
									filterOnly
									onChange={(blendMode) => setDraftNode((prev) => ({ ...prev, blendMode }))}
									className="ds-select h-6 w-36 text-[10.5px]"
								/>
							</div>
							<StudioSlider
								label="Opacity"
								min={0}
								max={1}
								step={0.01}
								value={draftNode.opacity}
								defaultValue={1}
								displayScale={100}
								unit="%"
								decimals={0}
								onChange={(v) => setDraftNode((prev) => ({ ...prev, opacity: v }))}
							/>
						</div>
					</div>
				</aside>
			</div>

			{/* Footer */}
			<div className="border-border-subtle bg-toolbar flex h-12 shrink-0 items-center justify-between border-t px-3.5">
				<span className="text-ink-muted text-[11px]">
					{targetLayer ? `Target: ${targetLayer.name}` : tr('No active layer')}
				</span>
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={() => setFilterGalleryOpen(false)}
						className="ds-btn ds-btn-ghost text-xs"
					>
						{tr('Cancel')}
					</button>
					<button
						type="button"
						disabled={!targetLayer || busyBake}
						onClick={() => void handleBakeDirectly()}
						className="ds-btn ds-btn-secondary text-xs disabled:opacity-45"
					>
						<Layers className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{busyBake ? tr('Baking…') : tr('Apply & Bake')}</span>
					</button>
					<button
						type="button"
						disabled={!targetLayer}
						onClick={handleAddToStack}
						className="ds-btn ds-btn-primary text-xs disabled:opacity-45"
					>
						<Plus className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{tr('Add to Stack')}</span>
					</button>
				</div>
			</div>
		</dialog>
	)
}
