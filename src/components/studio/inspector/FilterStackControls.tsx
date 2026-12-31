// Non-Destructive GPU Layer Filter Stack Controls
// -----------------------------------------------
// Description: Compact, progressive-disclosure stack of live WebGL2 filters for the active layer
// with enable toggles, reorder, duplicate, delete, blend mode/opacity, dynamic param sliders,
// 1-click Bake to Pixels, and inline 3D Normal/Depth map trigger when needed.

import {
	ArrowDown,
	ArrowUp,
	ChevronDown,
	ChevronRight,
	Copy,
	CornerDownRight,
	Crosshair,
	Eye,
	EyeOff,
	Layers,
	Plus,
	RefreshCw,
	RotateCcw,
	Sparkles,
	Trash2
} from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import {
	getDefaultFilterParams,
	getFilterCatalogEntry,
	type FilterParamDef
} from '../../../lib/filterCatalog'
import { useT, useTr } from '../../../lib/i18n'
import type { Layer, LayerFilterNode } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { GroupedBlendSelect } from '../BlendModePicker'
import { StudioSlider } from '../StudioSlider'
import { getActiveCompositor } from '../Viewport'

function FilterColorControl({
	label,
	hex,
	onChange,
	onCommit
}: {
	label: string
	hex: string
	onChange: (val: string) => void
	onCommit: () => void
}) {
	const [draft, setDraft] = useState(hex.toUpperCase())
	useEffect(() => {
		setDraft(hex.toUpperCase())
	}, [hex])
	const commitHex = (raw: string) => {
		const clean = raw.trim().replace(/^#?/, '#')
		if (/^#[0-9a-f]{6}$/i.test(clean)) {
			onChange(clean.toLowerCase())
			onCommit()
		} else {
			setDraft(hex.toUpperCase())
		}
	}
	return (
		<div className="flex items-center justify-between gap-2">
			<span className="text-ink-muted text-[10.5px]">{label}</span>
			<div className="border-border-subtle bg-surface flex h-5 items-center gap-1 rounded border px-1 text-[10px]">
				<input
					type="color"
					aria-label={label}
					value={hex}
					onChange={(e) => onChange(e.target.value)}
					onBlur={onCommit}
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
					className="font-mono-num text-ink w-[54px] bg-transparent text-[10px] uppercase focus:outline-none"
				/>
			</div>
		</div>
	)
}

function FilterParamControl({
	def,
	value,
	onChange,
	onCommit,
	trailing
}: {
	def: FilterParamDef
	value: number | string | undefined
	onChange: (val: number | string) => void
	onCommit: () => void
	trailing?: ReactNode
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
								onClick={() => {
									onChange(opt.value)
									onCommit()
								}}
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
					onChange={(e) => {
						onChange(Number(e.target.value))
						onCommit()
					}}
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
		return (
			<FilterColorControl
				label={paramLabel}
				hex={hex}
				onChange={(val) => onChange(val)}
				onCommit={onCommit}
			/>
		)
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
			trailing={trailing}
			onChange={(v) => onChange(v)}
			onCommit={onCommit}
		/>
	)
}

function isFilterParamModified(def: FilterParamDef, value: number | string | undefined): boolean {
	if (value === undefined) return false
	if (def.kind === 'color') {
		return typeof value === 'string' && value.toLowerCase() !== def.defaultValue.toLowerCase()
	}
	if (typeof value !== 'number') return false
	return Math.abs(value - def.defaultValue) > 1e-4
}

export function FilterStackControls({
	layer,
	compact = false
}: {
	layer: Layer
	compact?: boolean
}) {
	const tr = useTr()
	const t = useT()
	const focusedFilterId = useStudioStore((s) => s.focusedFilterId)
	const pickingFilterTarget = useStudioStore((s) => s.pickingFilterTarget)
	const setPickingFilterTarget = useStudioStore((s) => s.setPickingFilterTarget)
	const setFocusedFilterId = useStudioStore((s) => s.setFocusedFilterId)
	const setFilterGalleryOpen = useStudioStore((s) => s.setFilterGalleryOpen)
	const updateLayerFilter = useStudioStore((s) => s.updateLayerFilter)
	const removeLayerFilter = useStudioStore((s) => s.removeLayerFilter)
	const duplicateLayerFilter = useStudioStore((s) => s.duplicateLayerFilter)
	const extractFilterToLayer = useStudioStore((s) => s.extractFilterToLayer)
	const reorderLayerFilter = useStudioStore((s) => s.reorderLayerFilter)
	const clearLayerFilters = useStudioStore((s) => s.clearLayerFilters)
	const bakeLayerFilters = useStudioStore((s) => s.bakeLayerFilters)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const toggleInspectChannel = useStudioStore((s) => s.toggleInspectChannel)
	const busyJob = useStudioStore((s) => s.busyJob)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const showToast = useStudioStore((s) => s.showToast)

	const [baking, setBaking] = useState(false)
	const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({})
	const [advancedOpenIds, setAdvancedOpenIds] = useState<Record<string, boolean>>({})

	const filters = layer.filters ?? []
	const isExpanded = (node: LayerFilterNode, idx: number) => {
		if (collapsedIds[node.id] !== undefined) return !collapsedIds[node.id]
		if (focusedFilterId) return node.id === focusedFilterId
		return idx === filters.length - 1
	}

	const toggleExpand = (id: string, currentlyOpen: boolean) => {
		setCollapsedIds((prev) => ({ ...prev, [id]: currentlyOpen }))
		if (!currentlyOpen) setFocusedFilterId(id)
	}

	const handleBake = async () => {
		const comp = getActiveCompositor()
		if (!comp || filters.length === 0) return
		setBaking(true)
		try {
			const doc = getActiveDocument(useStudioStore.getState())
			const bakedUrl = await comp.renderSingleLayerWithFiltersDataUrl(doc, layer.id)
			if (bakedUrl) {
				bakeLayerFilters(layer.id, bakedUrl)
				showToast('Baked filter stack into pixels', 'success')
			}
		} catch (err) {
			showToast(err instanceof Error ? err.message : 'Bake failed', 'error')
		} finally {
			setBaking(false)
		}
	}

	return (
		<div className="space-y-1.5 text-[11px]">
			<div className="flex items-center justify-between gap-1">
				<button
					type="button"
					onClick={() => setFilterGalleryOpen(true)}
					className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10.5px]"
				>
					<Plus className="h-3 w-3" aria-hidden="true" />
					<span>{t('menuFilterGallery')}</span>
				</button>
				{filters.length > 0 && (
					<div className="flex items-center gap-1">
						<button
							type="button"
							disabled={baking}
							title={tr('Bake live filters permanently into raster pixels')}
							onClick={() => void handleBake()}
							className="border-border-subtle bg-surface hover:bg-hover flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] font-medium disabled:opacity-45"
						>
							<Layers className="h-3 w-3" aria-hidden="true" />
							<span>{baking ? t('filterBaking') : t('filterBake')}</span>
						</button>
						<button
							type="button"
							title={tr('Remove all filters from layer')}
							aria-label={tr('Clear filters')}
							onClick={() => clearLayerFilters(layer.id)}
							className="hover:bg-hover text-ink-muted hover:text-danger flex h-6 w-6 items-center justify-center rounded"
						>
							<Trash2 className="h-3 w-3" aria-hidden="true" />
						</button>
					</div>
				)}
			</div>

			{!compact && filters.length === 0 && (
				<div className="border-border-subtle bg-well/50 text-ink-faint rounded border border-dashed px-2.5 py-2 text-center text-[10.5px]">
					{t('filterNoLive')}
				</div>
			)}

			<div
				className={
					compact
						? 'max-h-[300px] min-w-0 space-y-1.5 overflow-x-hidden overflow-y-auto pr-0.5'
						: 'min-w-0 space-y-1.5'
				}
			>
				{filters.map((node, idx) => {
					const entry = getFilterCatalogEntry(node.type)
					const open = isExpanded(node, idx)
					const missingNormals = Boolean(entry.usesNormals && !layer.perception.normalDataUrl)
					const missingDepth = Boolean(entry.usesDepth && !layer.perception.depthDataUrl)

					return (
						<div
							key={node.id}
							className={`min-w-0 overflow-hidden rounded border transition-colors ${
								open
									? 'border-border-strong bg-surface'
									: 'border-border-subtle bg-surface/75 hover:border-border-strong'
							} ${!node.enabled ? 'opacity-60' : ''}`}
						>
							{/* Filter Node Header */}
							<div className="flex h-7 items-center justify-between gap-1 px-1.5">
								<div className="flex min-w-0 flex-1 items-center gap-1">
									<button
										type="button"
										aria-label={open ? `Collapse ${entry.name}` : `Expand ${entry.name}`}
										onClick={() => toggleExpand(node.id, open)}
										className="text-ink-muted hover:text-ink flex h-4 w-4 shrink-0 items-center justify-center rounded"
									>
										{open ? (
											<ChevronDown className="h-3 w-3" aria-hidden="true" />
										) : (
											<ChevronRight className="h-3 w-3" aria-hidden="true" />
										)}
									</button>
									<button
										type="button"
										aria-pressed={node.enabled}
										title={node.enabled ? tr('Disable filter') : tr('Enable filter')}
										onClick={() =>
											updateLayerFilter(layer.id, node.id, { enabled: !node.enabled }, true)
										}
										className={`flex h-4 w-4 shrink-0 items-center justify-center rounded ${
											node.enabled ? 'text-accent' : 'text-ink-faint'
										}`}
									>
										{node.enabled ? (
											<Eye className="h-3 w-3" aria-hidden="true" />
										) : (
											<EyeOff className="h-3 w-3" aria-hidden="true" />
										)}
									</button>
									<button
										type="button"
										onClick={() => toggleExpand(node.id, open)}
										className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
									>
										<span className="truncate text-[11px] font-medium">{tr(entry.name)}</span>
										{entry.tier === '3d' && (
											<span className="bg-accent-soft text-accent-ink shrink-0 rounded px-1 text-[9px] font-semibold">
												3D
											</span>
										)}
									</button>
								</div>

								<div className="flex shrink-0 items-center gap-0.5">
									{filters.length > 1 && (
										<>
											<button
												type="button"
												disabled={idx === 0}
												title={tr('Move filter up')}
												aria-label={tr('Move filter up')}
												onClick={() => reorderLayerFilter(layer.id, idx, idx - 1)}
												className="hover:bg-hover text-ink-muted hover:text-ink flex h-5 w-5 items-center justify-center rounded disabled:opacity-30"
											>
												<ArrowUp className="h-2.5 w-2.5" aria-hidden="true" />
											</button>
											<button
												type="button"
												disabled={idx === filters.length - 1}
												title={tr('Move filter down')}
												aria-label={tr('Move filter down')}
												onClick={() => reorderLayerFilter(layer.id, idx, idx + 1)}
												className="hover:bg-hover text-ink-muted hover:text-ink flex h-5 w-5 items-center justify-center rounded disabled:opacity-30"
											>
												<ArrowDown className="h-2.5 w-2.5" aria-hidden="true" />
											</button>
										</>
									)}
									<button
										type="button"
										title={tr('Duplicate filter')}
										aria-label={tr('Duplicate filter')}
										onClick={() => duplicateLayerFilter(layer.id, node.id)}
										className="hover:bg-hover text-ink-muted hover:text-ink flex h-5 w-5 items-center justify-center rounded"
									>
										<Copy className="h-2.5 w-2.5" aria-hidden="true" />
									</button>
									<button
										type="button"
										title={tr('Remove filter')}
										aria-label={tr('Remove filter')}
										onClick={() => removeLayerFilter(layer.id, node.id)}
										className="hover:bg-hover text-ink-muted hover:text-danger flex h-5 w-5 items-center justify-center rounded"
									>
										<Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
									</button>
								</div>
							</div>

							{/* Expanded Parameters */}
							{open && (
								<div className="border-border-subtle/70 space-y-2 border-t px-2 py-2">
									{(entry.usesNormals || entry.usesDepth) && (
										<div className="flex items-center justify-between gap-1.5">
											<span className="text-ink-faint truncate text-[10px]">
												{missingNormals
													? tr('Fallback normals')
													: missingDepth
														? tr('Fallback depth')
														: entry.usesNormals
															? tr('3D Normals')
															: tr('3D Depth')}
											</span>
											<div className="flex shrink-0 items-center gap-1">
												{!missingNormals && !missingDepth && (
													<button
														type="button"
														onClick={() =>
															toggleInspectChannel(
																entry.usesNormals ? 'normals' : 'depth',
																layer.id
															)
														}
														className="border-border-subtle bg-panel hover:bg-hover text-ink-muted hover:text-ink flex h-5 items-center gap-1 rounded border px-1.5 text-[10px]"
													>
														<Eye className="h-2.5 w-2.5" aria-hidden="true" />
														<span>{tr('View')}</span>
													</button>
												)}
												<button
													type="button"
													disabled={Boolean(busyJob)}
													onClick={() => {
														const st = useStudioStore.getState()
														const doc = getActiveDocument(st)
														const action = entry.usesNormals ? 'normals' : 'depth'
														void executeAiAction({
															action,
															prompt: '',
															resolution: '1K',
															aspectRatio: doc.aspectRatio,
															transparent: true,
															effort: 'minimal',
															webSearch: false,
															continueConversation: false,
															bytePreserveMask: false
														})
													}}
													className={
														missingNormals || missingDepth
															? 'bg-accent-soft text-accent-ink hover:border-border-strong flex h-5 items-center gap-1 rounded border border-transparent px-1.5 text-[10px] font-medium disabled:opacity-40'
															: 'border-border-subtle bg-panel hover:bg-hover text-ink-muted hover:text-ink flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] disabled:opacity-40'
													}
												>
													{missingNormals || missingDepth ? (
														<>
															<Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
															<span>
																{missingNormals ? tr('Generate Normals') : tr('Generate Depth')}
															</span>
														</>
													) : (
														<>
															<RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
															<span>{tr('Rerun')}</span>
														</>
													)}
												</button>
											</div>
										</div>
									)}

									{(() => {
										const primaryParams = entry.params.filter((p) => !p.advanced)
										const advancedParams = entry.params.filter((p) => p.advanced)
										const advOpen = Boolean(advancedOpenIds[node.id])
										const advModified = advancedParams.some((def) =>
											isFilterParamModified(def, node.params[def.key])
										)
										return (
											<>
												{primaryParams.map((def) => {
													const pickKind =
														node.type === 'depth-bokeh' && def.key === 'focusDepth'
															? ('depth-focus' as const)
															: node.type === 'depth-haze' && def.key === 'startDepth'
																? ('depth-haze' as const)
																: node.type === 'tilt-shift' && def.key === 'focusY'
																	? ('focus-y' as const)
																	: node.type === 'radial-blur' && def.key === 'centerX'
																		? ('center-xy' as const)
																		: null
													const isPicking = Boolean(
														pickKind &&
														pickingFilterTarget?.layerId === layer.id &&
														pickingFilterTarget?.filterId === node.id &&
														pickingFilterTarget?.paramKey === def.key
													)
													return (
														<FilterParamControl
															key={def.key}
															def={def}
															value={node.params[def.key]}
															trailing={
																pickKind ? (
																	<button
																		type="button"
																		aria-pressed={isPicking}
																		title={
																			pickKind === 'center-xy'
																				? tr('Click canvas to pick Center (X, Y)')
																				: `Click canvas to pick ${def.label}`
																		}
																		aria-label={`Pick ${def.label} on canvas`}
																		onClick={() =>
																			setPickingFilterTarget(
																				isPicking
																					? null
																					: {
																							layerId: layer.id,
																							filterId: node.id,
																							kind: pickKind,
																							paramKey: def.key,
																							label:
																								pickKind === 'center-xy'
																									? `${entry.shortName} Center`
																									: `${entry.shortName} ${def.label}`
																						}
																			)
																		}
																		className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
																			isPicking
																				? 'bg-accent text-on-accent border-transparent'
																				: 'border-border-subtle bg-surface text-ink-muted hover:bg-hover hover:text-ink'
																		}`}
																	>
																		<Crosshair className="h-2.5 w-2.5" aria-hidden="true" />
																	</button>
																) : undefined
															}
															onChange={(val) =>
																updateLayerFilter(
																	layer.id,
																	node.id,
																	{ params: { [def.key]: val } },
																	false
																)
															}
															onCommit={() => commitHistory(`Filter: ${entry.shortName}`, 'layer')}
														/>
													)
												})}
												{advancedParams.length > 0 && (
													<div className="space-y-1.5 pt-0.5">
														<button
															type="button"
															aria-expanded={advOpen}
															onClick={() =>
																setAdvancedOpenIds((prev) => ({
																	...prev,
																	[node.id]: !prev[node.id]
																}))
															}
															className="text-ink-muted hover:text-ink flex w-full items-center gap-1 text-[10px] font-medium"
														>
															{advOpen ? (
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
														{advOpen && (
															<div className="border-border-subtle/50 space-y-2 border-l pl-2">
																{advancedParams.map((def) => (
																	<FilterParamControl
																		key={def.key}
																		def={def}
																		value={node.params[def.key]}
																		onChange={(val) =>
																			updateLayerFilter(
																				layer.id,
																				node.id,
																				{ params: { [def.key]: val } },
																				false
																			)
																		}
																		onCommit={() =>
																			commitHistory(`Filter: ${entry.shortName}`, 'layer')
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

									{/* Per-filter Blend Mode, Opacity, Reset & Extract Actions */}
									<div className="border-border-subtle/60 space-y-1.5 border-t pt-1.5">
										<div className="flex min-w-0 items-center gap-1.5">
											<GroupedBlendSelect
												ariaLabel="Filter blend mode"
												value={node.blendMode}
												filterOnly
												onChange={(blendMode) =>
													updateLayerFilter(layer.id, node.id, { blendMode }, true)
												}
												className="ds-select h-6 min-w-0 flex-1 text-[10px]"
											/>
											<button
												type="button"
												aria-label={tr('Reset filter parameters')}
												title={tr('Reset filter parameters')}
												onClick={() =>
													updateLayerFilter(
														layer.id,
														node.id,
														{
															opacity: entry.defaultOpacity ?? 1,
															blendMode: entry.defaultBlendMode ?? 'normal',
															params: getDefaultFilterParams(node.type)
														},
														true
													)
												}
												className="hover:bg-hover text-ink-muted hover:text-ink flex h-6 w-6 shrink-0 items-center justify-center rounded"
											>
												<RotateCcw className="h-3 w-3" aria-hidden="true" />
											</button>
										</div>
										<StudioSlider
											label="Opacity"
											min={0}
											max={1}
											step={0.01}
											value={node.opacity}
											defaultValue={1}
											displayScale={100}
											unit="%"
											decimals={0}
											onChange={(v) => updateLayerFilter(layer.id, node.id, { opacity: v }, false)}
											onCommit={() => commitHistory(`Filter Opacity`, 'layer')}
										/>
										<div className="grid grid-cols-2 gap-1 pt-0.5">
											<button
												type="button"
												title={tr(
													'Duplicate layer above with only this live filter (disables it on source)'
												)}
												onClick={() => extractFilterToLayer(layer.id, node.id)}
												className="border-border-subtle bg-panel hover:bg-hover text-ink-muted hover:text-ink flex h-5 min-w-0 items-center justify-center gap-1 rounded border px-1.5 text-[10px]"
											>
												<Layers className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
												<span className="truncate">{tr('Split Copy')}</span>
											</button>
											<button
												type="button"
												title={tr(
													'Extract as clipped copy above source without copying its mask (disables filter on source)'
												)}
												onClick={() =>
													extractFilterToLayer(layer.id, node.id, { clippedToBelow: true })
												}
												className="border-border-subtle bg-panel hover:bg-hover text-ink-muted hover:text-ink flex h-5 min-w-0 items-center justify-center gap-1 rounded border px-1.5 text-[10px]"
											>
												<CornerDownRight className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
												<span className="truncate">{tr('Clip Copy')}</span>
											</button>
										</div>
									</div>
								</div>
							)}
						</div>
					)
				})}
			</div>
		</div>
	)
}
