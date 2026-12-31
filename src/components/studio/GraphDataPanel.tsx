// Non-Blocking Floating Live Vector Graph Data Editor (Phase 5B)
// --------------------------------------------------------------
// Description: Draggable spreadsheet & style panel for all 6 live vector chart types (Column/Bar,
// Line, Area, Pie/Donut, Radar, Scatter), featuring inline cell editing, row/series management,
// Transpose, Excel/Sheets CSV/TSV paste, Brand Kit palette sync, and Expand to editable vectors.

import {
	ArrowLeftRight,
	ClipboardPaste,
	GripHorizontal,
	Palette,
	Plus,
	Sparkles,
	Trash2,
	X
} from 'lucide-react'
import { useRef, useState } from 'react'
import type { VectorGraphKind, VectorGraphSpec } from '../../lib/types'
import {
	parseDelimitedGraphData,
	resolveGraphPalette,
	serializeGraphDataToCsv,
	transposeGraphData,
	VECTOR_GRAPH_THEMES
} from '../../lib/vector'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { ToolSubIcon } from './StudioIcons'
import type { ToolSubIconId } from './toolVariants'
import { useTr } from '../../lib/i18n'

const GRAPH_TYPE_OPTIONS: ReadonlyArray<{
	id: VectorGraphKind
	label: string
	icon: ToolSubIconId
}> = [
	{ id: 'column', label: 'Column', icon: 'graph-column' },
	{ id: 'line', label: 'Line', icon: 'graph-line' },
	{ id: 'area', label: 'Area', icon: 'graph-area' },
	{ id: 'pie', label: 'Pie', icon: 'graph-pie' },
	{ id: 'radar', label: 'Radar', icon: 'graph-radar' },
	{ id: 'scatter', label: 'Scatter', icon: 'graph-scatter' }
]

export function GraphDataPanel() {
	const tr = useTr()
	const open = useStudioStore((s) => s.graphDataPanelOpen)
	const setOpen = useStudioStore((s) => s.setGraphDataPanelOpen)
	const activeGraphKind = useStudioStore((s) => s.activeGraphKind)
	const setActiveGraphKind = useStudioStore((s) => s.setActiveGraphKind)
	const createVectorGraphLayer = useStudioStore((s) => s.createVectorGraphLayer)
	const updateVectorGraphSpec = useStudioStore((s) => s.updateVectorGraphSpec)
	const syncVectorGraphToBrandKit = useStudioStore((s) => s.syncVectorGraphToBrandKit)
	const expandVectorGraph = useStudioStore((s) => s.expandVectorGraph)
	const showToast = useStudioStore((s) => s.showToast)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))

	const [pos, setPos] = useState({ dx: 0, dy: 0 })
	const [showCsv, setShowCsv] = useState(false)
	const [csvDraft, setCsvDraft] = useState('')
	const dragRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)

	if (!open) return null

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const graphSpec = selectedLayer?.vectorScene?.root.graphSpec
	const palette = graphSpec ? resolveGraphPalette(graphSpec, activeDoc.brandKit) : []

	const patchSpec = (patch: Partial<VectorGraphSpec>, commit = true) => {
		if (!selectedLayer || !graphSpec) return
		updateVectorGraphSpec(selectedLayer.id, patch, commit)
	}

	const handleInsertCentered = (kind: VectorGraphKind) => {
		const gw = Math.min(540, Math.max(280, Math.round(activeDoc.width * 0.56)))
		const gh = Math.min(360, Math.max(200, Math.round(activeDoc.height * 0.4)))
		const gx = Math.round((activeDoc.width - gw) * 0.5)
		const gy = Math.round((activeDoc.height - gh) * 0.5)
		createVectorGraphLayer(gx, gy, gw, gh, kind)
	}

	const handleToggleCsv = () => {
		if (!showCsv && graphSpec) {
			setCsvDraft(serializeGraphDataToCsv(graphSpec))
		}
		setShowCsv((v) => !v)
	}

	const handleApplyCsv = () => {
		if (!selectedLayer || !graphSpec) return
		const parsed = parseDelimitedGraphData(csvDraft)
		if (!parsed) {
			showToast('Paste at least 1 header row + 1 data row (CSV or TSV)', 'error')
			return
		}
		patchSpec({ headers: parsed.headers, rows: parsed.rows }, true)
		setShowCsv(false)
		showToast(`Updated ${parsed.rows.length} rows × ${parsed.headers.length} series`, 'success')
	}

	return (
		<div
			role="region"
			aria-label={tr('Vector Graph Data')}
			style={{ transform: `translate(${pos.dx}px, ${pos.dy}px)` }}
			className="floating-panel fixed top-24 right-[304px] z-40 flex w-[364px] max-w-[92vw] flex-col overflow-hidden rounded-lg text-[11px] shadow-xl select-none"
		>
			{/* Draggable Header */}
			<div
				onPointerDown={(e) => {
					if ((e.target as HTMLElement).closest('button')) return
					e.currentTarget.setPointerCapture(e.pointerId)
					dragRef.current = { sx: e.clientX, sy: e.clientY, ox: pos.dx, oy: pos.dy }
				}}
				onPointerMove={(e) => {
					if (!dragRef.current) return
					setPos({
						dx: dragRef.current.ox + (e.clientX - dragRef.current.sx),
						dy: dragRef.current.oy + (e.clientY - dragRef.current.sy)
					})
				}}
				onPointerUp={() => {
					dragRef.current = null
				}}
				className="ds-glass-header border-border-subtle flex cursor-grab items-center justify-between border-b px-2.5 py-1.5 active:cursor-grabbing"
			>
				<div className="flex min-w-0 items-center gap-1.5">
					<GripHorizontal className="text-ink-faint h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					<span className="text-ink font-semibold">{tr('Graph Data')}</span>
					{selectedLayer && graphSpec && (
						<span className="text-ink-faint truncate font-mono text-[10px]">
							{selectedLayer.name}
						</span>
					)}
				</div>
				<button
					type="button"
					aria-label={tr('Close Graph Data')}
					onClick={() => setOpen(false)}
					className="text-ink-muted hover:bg-hover hover:text-ink rounded p-0.5"
				>
					<X className="h-3.5 w-3.5" aria-hidden="true" />
				</button>
			</div>

			{!selectedLayer || !graphSpec ? (
				<div className="space-y-2.5 p-3">
					<div className="grid grid-cols-3 gap-1.5">
						{GRAPH_TYPE_OPTIONS.map((opt) => (
							<button
								key={opt.id}
								type="button"
								aria-pressed={activeGraphKind === opt.id}
								onClick={() => setActiveGraphKind(opt.id)}
								className={`flex items-center justify-center gap-1.5 rounded border px-2 py-1.5 text-[10.5px] font-medium transition-colors ${
									activeGraphKind === opt.id
										? 'bg-accent-soft text-accent-ink border-transparent'
										: 'border-border-subtle bg-well hover:bg-hover text-ink'
								}`}
							>
								<ToolSubIcon icon={opt.icon} className="h-3.5 w-3.5" />
								<span>{opt.label}</span>
							</button>
						))}
					</div>
					<button
						type="button"
						onClick={() => handleInsertCentered(activeGraphKind)}
						className="ds-btn ds-btn-primary flex h-7 w-full items-center justify-center gap-1.5 text-[11px]"
					>
						<Plus className="h-3.5 w-3.5" aria-hidden="true" />
						<span>
							{tr('Insert')} {GRAPH_TYPE_OPTIONS.find((o) => o.id === activeGraphKind)?.label}{' '}
							{tr('Graph')}
						</span>
					</button>
				</div>
			) : (
				<div className="space-y-2.5 p-2.5">
					{/* 6-Type Switcher */}
					<div
						className="ds-segmented grid w-full grid-cols-6"
						role="group"
						aria-label={tr('Graph type')}
					>
						{GRAPH_TYPE_OPTIONS.map((opt) => (
							<button
								key={opt.id}
								type="button"
								aria-pressed={graphSpec.kind === opt.id}
								title={opt.label}
								onClick={() =>
									patchSpec(
										opt.id === 'pie' &&
											graphSpec.kind !== 'pie' &&
											!(graphSpec.donutRatio && graphSpec.donutRatio > 0)
											? { kind: 'pie', donutRatio: 0.56 }
											: { kind: opt.id },
										true
									)
								}
								className="ds-segmented-btn flex h-6 items-center justify-center gap-0.5 px-1 text-[10px]"
							>
								<ToolSubIcon icon={opt.icon} className="h-3.5 w-3.5 shrink-0" />
							</button>
						))}
					</div>

					{/* Title + Style Toggles */}
					<div className="space-y-1.5">
						<div className="flex items-center gap-1.5">
							<input
								type="text"
								aria-label={tr('Chart title')}
								placeholder={tr('Chart title…')}
								value={graphSpec.title ?? ''}
								onChange={(e) => patchSpec({ title: e.target.value }, false)}
								onBlur={(e) => patchSpec({ title: e.target.value }, true)}
								className="bg-well border-border-subtle text-ink h-6 min-w-0 flex-1 rounded border px-2 text-[11px] font-medium"
							/>
							{graphSpec.kind === 'column' && (
								<>
									<button
										type="button"
										aria-pressed={Boolean(graphSpec.stacked)}
										onClick={() => patchSpec({ stacked: !graphSpec.stacked }, true)}
										className={`h-6 rounded border px-1.5 text-[10px] font-medium ${
											graphSpec.stacked
												? 'bg-accent text-on-accent border-transparent font-semibold'
												: 'border-border-subtle hover:bg-hover text-ink-muted'
										}`}
									>
										{tr('Stack')}
									</button>
									<button
										type="button"
										aria-pressed={Boolean(graphSpec.horizontal)}
										onClick={() => patchSpec({ horizontal: !graphSpec.horizontal }, true)}
										className={`h-6 rounded border px-1.5 text-[10px] font-medium ${
											graphSpec.horizontal
												? 'bg-accent text-on-accent border-transparent font-semibold'
												: 'border-border-subtle hover:bg-hover text-ink-muted'
										}`}
									>
										{tr('Bar')}
									</button>
								</>
							)}
							{(graphSpec.kind === 'line' || graphSpec.kind === 'area') && (
								<button
									type="button"
									aria-pressed={Boolean(graphSpec.smoothCurve)}
									onClick={() => patchSpec({ smoothCurve: !graphSpec.smoothCurve }, true)}
									className={`h-6 rounded border px-1.5 text-[10px] font-medium ${
										graphSpec.smoothCurve
											? 'bg-accent text-on-accent border-transparent font-semibold'
											: 'border-border-subtle hover:bg-hover text-ink-muted'
									}`}
								>
									{tr('Smooth')}
								</button>
							)}
							{graphSpec.kind === 'area' && (
								<button
									type="button"
									aria-pressed={Boolean(graphSpec.stacked)}
									onClick={() => patchSpec({ stacked: !graphSpec.stacked }, true)}
									className={`h-6 rounded border px-1.5 text-[10px] font-medium ${
										graphSpec.stacked
											? 'bg-accent text-on-accent border-transparent font-semibold'
											: 'border-border-subtle hover:bg-hover text-ink-muted'
									}`}
								>
									{tr('Stack')}
								</button>
							)}
							{graphSpec.kind === 'pie' && (
								<>
									<button
										type="button"
										aria-pressed={(graphSpec.donutRatio ?? 0) > 0.05}
										onClick={() =>
											patchSpec({ donutRatio: (graphSpec.donutRatio ?? 0) > 0.05 ? 0 : 0.45 }, true)
										}
										className={`h-6 rounded border px-1.5 text-[10px] font-medium ${
											(graphSpec.donutRatio ?? 0) > 0.05
												? 'bg-accent text-on-accent border-transparent font-semibold'
												: 'border-border-subtle hover:bg-hover text-ink-muted'
										}`}
									>
										{tr('Donut')}
									</button>
									<button
										type="button"
										aria-pressed={graphSpec.explodeIndex !== undefined}
										onClick={() =>
											patchSpec(
												{ explodeIndex: graphSpec.explodeIndex !== undefined ? undefined : 0 },
												true
											)
										}
										className={`h-6 rounded border px-1.5 text-[10px] font-medium ${
											graphSpec.explodeIndex !== undefined
												? 'bg-accent text-on-accent border-transparent font-semibold'
												: 'border-border-subtle hover:bg-hover text-ink-muted'
										}`}
									>
										{tr('Explode')}
									</button>
								</>
							)}
							{graphSpec.kind === 'scatter' && (
								<button
									type="button"
									aria-pressed={Boolean(graphSpec.showTrendline)}
									onClick={() => patchSpec({ showTrendline: !graphSpec.showTrendline }, true)}
									className={`h-6 rounded border px-1.5 text-[10px] font-medium ${
										graphSpec.showTrendline
											? 'bg-accent text-on-accent border-transparent font-semibold'
											: 'border-border-subtle hover:bg-hover text-ink-muted'
									}`}
								>
									{tr('Trend')}
								</button>
							)}
						</div>
						<input
							type="text"
							aria-label={tr('Chart subtitle')}
							placeholder={tr('Subtitle / units (optional)…')}
							value={graphSpec.subtitle ?? ''}
							onChange={(e) => patchSpec({ subtitle: e.target.value }, false)}
							onBlur={(e) => patchSpec({ subtitle: e.target.value }, true)}
							className="bg-well/70 border-border-subtle text-ink-muted focus:text-ink h-5 w-full rounded border px-2 text-[10px]"
						/>
					</div>

					{/* Atelier Dark Glass / Écru Glass / Editorial Theme Swatch Strip */}
					<div className="space-y-1">
						<div className="flex items-center justify-between text-[9.5px]">
							<span className="text-ink-faint font-semibold tracking-wider uppercase">
								{tr('Atelier Style')}
							</span>
							<span className="text-ink-muted truncate">
								{VECTOR_GRAPH_THEMES.find((t) => t.id === (graphSpec.themeId ?? 'ecru-glass-satin'))
									?.label ?? tr('Écru Glass · Papier Satin')}
							</span>
						</div>
						<div
							className="grid grid-cols-8 gap-1"
							role="radiogroup"
							aria-label={tr('Graph visual style preset')}
						>
							{VECTOR_GRAPH_THEMES.map((th) => {
								const active = (graphSpec.themeId ?? 'ecru-glass-satin') === th.id
								return (
									<button
										key={th.id}
										type="button"
										role="radio"
										aria-checked={active}
										aria-label={th.label}
										title={th.label}
										onClick={() => patchSpec({ themeId: th.id }, true)}
										className={`relative flex h-6 items-center justify-center rounded border p-0.5 transition-all ${
											active
												? 'border-border-strong ring-border-strong/50 ring-1'
												: 'border-border-subtle hover:border-border-strong'
										}`}
									>
										<span
											style={{
												background: th.swatchBg,
												borderColor: th.swatchBorder,
												boxShadow: th.isGlass ? 'inset 0 1px 0 rgba(255,253,249,0.5)' : undefined
											}}
											className="h-full w-full rounded-[3px] border"
										/>
									</button>
								)
							})}
						</div>
					</div>

					{/* Compact visibility flags + GPU Backdrop Glass */}
					<div className="text-ink-muted flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px]">
						{graphSpec.kind !== 'pie' && (
							<label className="flex cursor-pointer items-center gap-1">
								<input
									type="checkbox"
									checked={graphSpec.showGrid !== false}
									onChange={(e) => patchSpec({ showGrid: e.target.checked }, true)}
								/>
								<span>{tr('Grid')}</span>
							</label>
						)}
						<label className="flex cursor-pointer items-center gap-1">
							<input
								type="checkbox"
								checked={graphSpec.showLegend !== false}
								onChange={(e) => patchSpec({ showLegend: e.target.checked }, true)}
							/>
							<span>{tr('Legend')}</span>
						</label>
						{(graphSpec.kind === 'column' || graphSpec.kind === 'pie') && (
							<label className="flex cursor-pointer items-center gap-1">
								<input
									type="checkbox"
									checked={Boolean(graphSpec.showValues)}
									onChange={(e) => patchSpec({ showValues: e.target.checked }, true)}
								/>
								<span>{tr('Values')}</span>
							</label>
						)}
						<label
							className="ml-auto flex cursor-pointer items-center gap-1"
							title={tr(
								'Enable live GPU Liquid Glass blur & refraction behind this chart card over photos'
							)}
						>
							<input
								type="checkbox"
								checked={Boolean(graphSpec.backdropGlass)}
								onChange={(e) => patchSpec({ backdropGlass: e.target.checked }, true)}
							/>
							<span className={graphSpec.backdropGlass ? 'text-accent-ink font-medium' : ''}>
								{tr('Backdrop Glass')}
							</span>
						</label>
					</div>

					{/* Inline Editable Spreadsheet */}
					<div className="border-border-subtle bg-well max-h-[192px] overflow-auto rounded border">
						<table className="w-full border-collapse text-[10.5px]">
							<thead className="bg-toolbar sticky top-0 z-10">
								<tr className="border-border-subtle border-b">
									<th className="text-ink-faint px-1.5 py-1 text-left font-medium">
										{tr('Label')}
									</th>
									{graphSpec.headers.map((hdr, sIdx) => (
										<th key={sIdx} className="px-1 py-1 text-left font-medium">
											<div className="flex items-center gap-1">
												<span
													className="inline-block h-2 w-2 shrink-0 rounded-full"
													style={{ backgroundColor: palette[sIdx % Math.max(1, palette.length)] }}
												/>
												<input
													type="text"
													aria-label={`Series ${sIdx + 1} header`}
													value={hdr}
													onChange={(e) => {
														const nextHeaders = graphSpec.headers.map((h, i) =>
															i === sIdx ? e.target.value : h
														)
														patchSpec({ headers: nextHeaders }, false)
													}}
													onBlur={() => patchSpec({ headers: graphSpec.headers }, true)}
													className="text-ink w-14 min-w-0 bg-transparent text-[10.5px] font-semibold outline-none"
												/>
												{graphSpec.headers.length > 1 && (
													<button
														type="button"
														aria-label={`Remove series ${hdr}`}
														onClick={() => {
															const nextHeaders = graphSpec.headers.filter((_, i) => i !== sIdx)
															const nextRows = graphSpec.rows.map((r) => ({
																...r,
																values: r.values.filter((_, i) => i !== sIdx)
															}))
															patchSpec({ headers: nextHeaders, rows: nextRows }, true)
														}}
														className="text-ink-faint hover:text-danger"
													>
														<X className="h-2.5 w-2.5" aria-hidden="true" />
													</button>
												)}
											</div>
										</th>
									))}
									<th className="w-5" />
								</tr>
							</thead>
							<tbody>
								{graphSpec.rows.map((row, rIdx) => (
									<tr key={rIdx} className="border-border-subtle/60 border-b last:border-b-0">
										<td className="px-1.5 py-0.5">
											<input
												type="text"
												aria-label={`Row ${rIdx + 1} label`}
												value={row.label}
												onChange={(e) => {
													const nextRows = graphSpec.rows.map((r, i) =>
														i === rIdx ? { ...r, label: e.target.value } : r
													)
													patchSpec({ rows: nextRows }, false)
												}}
												onBlur={() => patchSpec({ rows: graphSpec.rows }, true)}
												className="text-ink w-16 bg-transparent text-[10.5px] outline-none"
											/>
										</td>
										{graphSpec.headers.map((_, sIdx) => (
											<td key={sIdx} className="px-1 py-0.5">
												<input
													type="number"
													step="any"
													aria-label={`${row.label} ${graphSpec.headers[sIdx]}`}
													value={row.values[sIdx] ?? 0}
													onChange={(e) => {
														const v = Number(e.target.value)
														const nextRows = graphSpec.rows.map((r, i) => {
															if (i !== rIdx) return r
															const vals = graphSpec.headers.map((__, ci) =>
																ci === sIdx ? (Number.isFinite(v) ? v : 0) : (r.values[ci] ?? 0)
															)
															return { ...r, values: vals }
														})
														patchSpec({ rows: nextRows }, false)
													}}
													onBlur={() => patchSpec({ rows: graphSpec.rows }, true)}
													className="font-mono-num text-ink focus:bg-surface w-14 rounded bg-transparent px-1 text-right text-[10.5px] outline-none"
												/>
											</td>
										))}
										<td className="px-0.5 text-center">
											{graphSpec.rows.length > 1 && (
												<button
													type="button"
													aria-label={`Delete row ${row.label}`}
													onClick={() =>
														patchSpec({ rows: graphSpec.rows.filter((_, i) => i !== rIdx) }, true)
													}
													className="text-ink-faint hover:text-danger p-0.5"
												>
													<Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
												</button>
											)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>

					{/* Table Operations */}
					<div className="flex items-center gap-1">
						<button
							type="button"
							onClick={() => {
								const nextRow = {
									label: `Item ${graphSpec.rows.length + 1}`,
									values: graphSpec.headers.map(() => 50)
								}
								patchSpec({ rows: [...graphSpec.rows, nextRow] }, true)
							}}
							className="border-border-subtle hover:bg-hover flex h-5 items-center gap-0.5 rounded border px-1.5 text-[10px]"
						>
							<Plus className="h-2.5 w-2.5" aria-hidden="true" />
							<span>{tr('Row')}</span>
						</button>
						<button
							type="button"
							onClick={() => {
								const nextHeaders = [...graphSpec.headers, `S${graphSpec.headers.length + 1}`]
								const nextRows = graphSpec.rows.map((r) => ({
									...r,
									values: [...r.values, 45]
								}))
								patchSpec({ headers: nextHeaders, rows: nextRows }, true)
							}}
							className="border-border-subtle hover:bg-hover flex h-5 items-center gap-0.5 rounded border px-1.5 text-[10px]"
						>
							<Plus className="h-2.5 w-2.5" aria-hidden="true" />
							<span>{tr('Series')}</span>
						</button>
						<button
							type="button"
							title={tr('Swap rows and series columns')}
							onClick={() => patchSpec(transposeGraphData(graphSpec), true)}
							className="border-border-subtle hover:bg-hover flex h-5 items-center gap-0.5 rounded border px-1.5 text-[10px]"
						>
							<ArrowLeftRight className="h-2.5 w-2.5" aria-hidden="true" />
							<span>{tr('Transpose')}</span>
						</button>
						<button
							type="button"
							aria-pressed={showCsv}
							onClick={handleToggleCsv}
							className={`ml-auto flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium ${
								showCsv
									? 'bg-accent-soft text-accent-ink border-transparent'
									: 'border-border-subtle hover:bg-hover text-ink'
							}`}
						>
							<ClipboardPaste className="h-2.5 w-2.5" aria-hidden="true" />
							<span>{tr('CSV / TSV')}</span>
						</button>
					</div>

					{/* Collapsible CSV/TSV Import */}
					{showCsv && (
						<div className="space-y-1.5">
							<textarea
								aria-label={tr('Paste CSV or TSV spreadsheet data')}
								rows={4}
								value={csvDraft}
								onChange={(e) => setCsvDraft(e.target.value)}
								placeholder={tr('Label,Series A,Series B Q1,42,58 Q2,56,64')}
								className="bg-well border-border-subtle text-ink w-full resize-y rounded border p-1.5 font-mono text-[10px] outline-none"
							/>
							<div className="flex justify-end gap-1.5">
								<button
									type="button"
									onClick={() => setShowCsv(false)}
									className="border-border-subtle hover:bg-hover h-5 rounded border px-2 text-[10px]"
								>
									{tr('Cancel')}
								</button>
								<button
									type="button"
									onClick={handleApplyCsv}
									className="ds-btn ds-btn-primary h-5 px-2.5 text-[10px]"
								>
									{tr('Apply CSV')}
								</button>
							</div>
						</div>
					)}

					{/* Palette & Expand Footer */}
					<div className="border-border-subtle flex items-center justify-between gap-1.5 border-t pt-2">
						<button
							type="button"
							title={tr('Sync series palette with Document Brand Kit swatches')}
							onClick={() => syncVectorGraphToBrandKit(selectedLayer.id)}
							className="border-border-subtle hover:bg-hover flex h-6 items-center gap-1 rounded border px-2 text-[10.5px] font-medium"
						>
							<Palette className="text-accent h-3 w-3" aria-hidden="true" />
							<span>{tr('Sync Brand Kit')}</span>
						</button>
						<div className="flex items-center gap-0.5">
							{palette.slice(0, 5).map((hex, i) => (
								<span
									key={`${hex}-${i}`}
									className="border-border-strong inline-block h-2.5 w-2.5 rounded-full border"
									style={{ backgroundColor: hex }}
								/>
							))}
						</div>
						<button
							type="button"
							title={tr('Detach data link and expand chart into editable vector paths')}
							onClick={() => expandVectorGraph(selectedLayer.id)}
							className="ds-btn ds-btn-primary ml-auto flex h-6 items-center gap-1 px-2 text-[10.5px]"
						>
							<Sparkles className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Expand')}</span>
						</button>
					</div>
				</div>
			)}
		</div>
	)
}
