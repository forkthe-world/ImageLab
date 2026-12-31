// Non-Blocking Floating Editorial Table Editor (M3)
// -------------------------------------------------
// Description: Draggable spreadsheet & styling popover for native Editorial Tables (`VectorTableSpec`),
// supporting inline cell editing, Shift+Click range Merge/Split, +Row/+Col, Header Rows, 4 Atelier
// Zero-Purple themes, Brand Kit accent sync, and Excel/Sheets CSV/TSV paste.

import {
	AlignCenter,
	AlignLeft,
	AlignRight,
	Bold,
	ClipboardPaste,
	Columns,
	Combine,
	GripHorizontal,
	Italic,
	Palette,
	Plus,
	Rows,
	SplitSquareHorizontal,
	Table2,
	Trash2,
	X
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
	addTableCol,
	addTableRow,
	applyTableTheme,
	deleteTableCol,
	deleteTableRow,
	EDITORIAL_TABLE_THEMES,
	mergeTableCells,
	parseDelimitedTableData,
	serializeTableToCsv,
	splitTableCell,
	updateTableCell,
	type VectorTableSpec,
	type VectorTableThemeId
} from '../../lib/editorial'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { useTr } from '../../lib/i18n'

const TABLE_FONTS = [
	'Raleway',
	'DM Serif Display',
	'Libre Baskerville',
	'Source Code Pro',
	'Georgia',
	'Arial'
] as const

interface CellCoord {
	r: number
	c: number
}

export function TableEditorPanel() {
	const tr = useTr()
	const open = useStudioStore((s) => s.tableEditorPanelOpen)
	const setOpen = useStudioStore((s) => s.setTableEditorPanelOpen)
	const createEditorialTableLayer = useStudioStore((s) => s.createEditorialTableLayer)
	const updateEditorialTableSpec = useStudioStore((s) => s.updateEditorialTableSpec)
	const showToast = useStudioStore((s) => s.showToast)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))

	const [pos, setPos] = useState({ dx: 0, dy: 0 })
	const [anchor, setAnchor] = useState<CellCoord>({ r: 0, c: 0 })
	const [focus, setFocus] = useState<CellCoord>({ r: 0, c: 0 })
	const [showCsv, setShowCsv] = useState(false)
	const [csvDraft, setCsvDraft] = useState('')
	const [fontSizeDraft, setFontSizeDraft] = useState<string | null>(null)
	const [newTheme, setNewTheme] = useState<VectorTableThemeId>('atelier-ecru-glass')
	const [selectingRange, setSelectingRange] = useState(false)
	const dragRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)

	useEffect(() => {
		if (!selectingRange) return
		const stop = () => setSelectingRange(false)
		window.addEventListener('mouseup', stop)
		return () => window.removeEventListener('mouseup', stop)
	}, [selectingRange])

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId) ?? null
	const tableSpec = selectedLayer?.tableSpec ?? null

	useEffect(() => {
		setFontSizeDraft(null)
		setAnchor({ r: 0, c: 0 })
		setFocus({ r: 0, c: 0 })
		setShowCsv(false)
	}, [selectedLayer?.id])

	if (!open) return null

	const commitSpec = (next: VectorTableSpec, commit = true) => {
		if (!selectedLayer) return
		updateEditorialTableSpec(selectedLayer.id, next, commit)
	}

	const rMin = tableSpec ? Math.min(tableSpec.rows - 1, Math.min(anchor.r, focus.r)) : 0
	const rMax = tableSpec ? Math.min(tableSpec.rows - 1, Math.max(anchor.r, focus.r)) : 0
	const cMin = tableSpec ? Math.min(tableSpec.cols - 1, Math.min(anchor.c, focus.c)) : 0
	const cMax = tableSpec ? Math.min(tableSpec.cols - 1, Math.max(anchor.c, focus.c)) : 0
	const activeCell = tableSpec?.cells[rMin]?.[cMin] ?? null
	const isMultiSelection = rMax > rMin || cMax > cMin
	const canSplit = Boolean(
		activeCell && ((activeCell.rowSpan ?? 1) > 1 || (activeCell.colSpan ?? 1) > 1)
	)

	const handleSelectCell = (r: number, c: number, shiftKey: boolean) => {
		if (shiftKey) {
			setFocus({ r, c })
		} else {
			setAnchor({ r, c })
			setFocus({ r, c })
		}
	}

	const handleToggleCsv = () => {
		if (!showCsv && tableSpec) {
			setCsvDraft(serializeTableToCsv(tableSpec))
		}
		setShowCsv((v) => !v)
	}

	const handleApplyCsv = () => {
		if (!selectedLayer || !tableSpec) return
		const parsed = parseDelimitedTableData(csvDraft)
		if (!parsed) {
			showToast('Paste at least 1 row of CSV or TSV data', 'error')
			return
		}
		commitSpec(
			{
				...tableSpec,
				rows: parsed.rows,
				cols: parsed.cols,
				colWidths: parsed.colWidths,
				rowHeights: parsed.rowHeights,
				cells: parsed.cells,
				headerRows: Math.min(tableSpec.headerRows, Math.max(0, parsed.rows - 1))
			},
			true
		)
		setAnchor({ r: 0, c: 0 })
		setFocus({ r: 0, c: 0 })
		setShowCsv(false)
		showToast(`Imported ${parsed.rows}×${parsed.cols} table`, 'success')
	}

	const handleFontSizeCommit = () => {
		if (!tableSpec || fontSizeDraft === null) return
		const parsed = Number(fontSizeDraft)
		setFontSizeDraft(null)
		if (!Number.isFinite(parsed)) return
		const clamped = Math.max(8, Math.min(96, Math.round(parsed)))
		if (clamped !== tableSpec.fontSize) {
			commitSpec({ ...tableSpec, fontSize: clamped }, true)
		}
	}

	return (
		<div
			role="region"
			aria-label={tr('Editorial Table Editor')}
			style={{ transform: `translate(${pos.dx}px, ${pos.dy}px)` }}
			className="floating-panel fixed top-20 right-[304px] z-40 flex w-[412px] max-w-[94vw] flex-col overflow-hidden rounded-lg text-[11px] shadow-xl select-none"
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
					<Table2 className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					<span className="text-ink font-semibold">{tr('Table Editor')}</span>
					{selectedLayer && tableSpec && (
						<span className="text-ink-faint font-mono-num truncate text-[10px]">
							{tableSpec.rows}×{tableSpec.cols}
						</span>
					)}
				</div>
				<button
					type="button"
					aria-label={tr('Close Table Editor')}
					onClick={() => setOpen(false)}
					className="text-ink-muted hover:bg-hover hover:text-ink rounded p-0.5"
				>
					<X className="h-3.5 w-3.5" aria-hidden="true" />
				</button>
			</div>

			{!selectedLayer || !tableSpec ? (
				<div className="space-y-2.5 p-3">
					<div className="grid grid-cols-2 gap-1.5">
						{EDITORIAL_TABLE_THEMES.map((th) => (
							<button
								key={th.id}
								type="button"
								aria-pressed={newTheme === th.id}
								onClick={() => setNewTheme(th.id)}
								className={`flex items-center gap-1.5 rounded border px-2 py-1.5 text-[10.5px] font-medium transition-colors ${
									newTheme === th.id
										? 'bg-accent-soft text-accent-ink border-transparent'
										: 'border-border-subtle bg-well hover:bg-hover text-ink'
								}`}
							>
								<span
									style={{ backgroundColor: th.headerFill, borderColor: th.strokeColor }}
									className="h-3 w-3 shrink-0 rounded-[3px] border"
								/>
								<span className="truncate">{th.shortLabel}</span>
							</button>
						))}
					</div>
					<button
						type="button"
						onClick={() => createEditorialTableLayer({ spec: { themeId: newTheme } })}
						className="ds-btn ds-btn-primary flex h-7 w-full items-center justify-center gap-1.5 text-[11px]"
					>
						<Plus className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{tr('Insert Editorial Table')}</span>
					</button>
				</div>
			) : (
				<div className="space-y-2 p-2.5">
					{/* Theme Preset Strip + Brand Sync */}
					<div className="flex items-center gap-1">
						<div
							className="ds-segmented grid min-w-0 flex-1 grid-cols-4"
							role="group"
							aria-label={tr('Table theme')}
						>
							{EDITORIAL_TABLE_THEMES.map((th) => (
								<button
									key={th.id}
									type="button"
									aria-pressed={tableSpec.themeId === th.id}
									title={th.label}
									onClick={() => commitSpec(applyTableTheme(tableSpec, th.id), true)}
									className="ds-segmented-btn h-6 truncate px-1 text-[9.5px]"
								>
									{th.shortLabel}
								</button>
							))}
						</div>
						<button
							type="button"
							title={tr('Sync header accent with Brand Kit')}
							onClick={() => {
								commitSpec(applyTableTheme(tableSpec, tableSpec.themeId, activeDoc.brandKit), true)
								showToast('Synced table header to Brand Kit', 'success')
							}}
							className="ds-btn ds-btn-secondary h-6 shrink-0 px-1.5"
						>
							<Palette className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					</div>

					{/* Typography, Header Rows, Glass & CSV Toggle */}
					<div className="flex items-center gap-1.5">
						<select
							aria-label={tr('Table font family')}
							value={tableSpec.fontFamily}
							onChange={(e) => commitSpec({ ...tableSpec, fontFamily: e.target.value }, true)}
							className="bg-surface border-border-subtle h-6 min-w-0 flex-1 rounded border px-1 text-[10px]"
						>
							{TABLE_FONTS.map((f) => (
								<option key={f} value={f}>
									{f}
								</option>
							))}
						</select>
						<input
							type="number"
							aria-label={tr('Table font size')}
							title={tr('Font size (px)')}
							min={8}
							max={96}
							value={fontSizeDraft ?? String(tableSpec.fontSize)}
							onChange={(e) => setFontSizeDraft(e.target.value)}
							onBlur={handleFontSizeCommit}
							onKeyDown={(e) => {
								if (e.key === 'Enter') handleFontSizeCommit()
							}}
							className="bg-surface border-border-subtle font-mono-num h-6 w-12 rounded border px-1 text-[10px]"
						/>
						<label className="text-ink-muted flex shrink-0 items-center gap-1 text-[10px]">
							<span>Hdr</span>
							<input
								type="number"
								aria-label={tr('Header rows')}
								min={0}
								max={Math.max(0, tableSpec.rows - 1)}
								value={tableSpec.headerRows}
								onChange={(e) =>
									commitSpec(
										{
											...tableSpec,
											headerRows: Math.max(
												0,
												Math.min(tableSpec.rows - 1, Math.round(Number(e.target.value) || 0))
											)
										},
										true
									)
								}
								className="bg-surface border-border-subtle font-mono-num h-6 w-10 rounded border px-1 text-[10px]"
							/>
						</label>
						{(tableSpec.themeId === 'atelier-ecru-glass' ||
							tableSpec.themeId === 'atelier-dark-glass') && (
							<label className="text-ink-muted flex shrink-0 cursor-pointer items-center gap-1 text-[10px]">
								<input
									type="checkbox"
									checked={Boolean(tableSpec.backdropGlass)}
									onChange={(e) =>
										commitSpec({ ...tableSpec, backdropGlass: e.target.checked }, true)
									}
									className="accent-accent h-3 w-3"
								/>
								<span>{tr('Glass')}</span>
							</label>
						)}
						<button
							type="button"
							aria-pressed={showCsv}
							title={tr('Paste CSV / TSV table data')}
							onClick={handleToggleCsv}
							className={`flex h-6 shrink-0 items-center gap-1 rounded border px-1.5 text-[10px] ${
								showCsv
									? 'bg-accent-soft text-accent-ink border-transparent font-medium'
									: 'border-border-subtle text-ink-muted hover:bg-hover'
							}`}
						>
							<ClipboardPaste className="h-3 w-3" aria-hidden="true" />
							<span>CSV</span>
						</button>
					</div>

					{/* Structure & Active Cell Formatting Bar */}
					<div className="border-border-subtle flex flex-wrap items-center justify-between gap-1 border-y py-1.5">
						<div className="flex items-center gap-1">
							<button
								type="button"
								title={tr('Add row below selection')}
								onClick={() => commitSpec(addTableRow(tableSpec, rMax + 1), true)}
								className="ds-btn ds-btn-secondary h-5.5 gap-0.5 px-1.5 text-[9.5px]"
							>
								<Rows className="h-3 w-3" aria-hidden="true" />
								<span>+R</span>
							</button>
							<button
								type="button"
								title={tr('Delete selected row')}
								disabled={tableSpec.rows <= 1}
								onClick={() => {
									commitSpec(deleteTableRow(tableSpec, rMin), true)
									const nextR = Math.max(0, Math.min(rMin, tableSpec.rows - 2))
									setAnchor({ r: nextR, c: cMin })
									setFocus({ r: nextR, c: cMin })
								}}
								className="ds-btn ds-btn-secondary h-5.5 px-1 text-[9.5px] disabled:opacity-40"
							>
								<Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
							</button>
							<button
								type="button"
								title={tr('Add column right of selection')}
								onClick={() => commitSpec(addTableCol(tableSpec, cMax + 1), true)}
								className="ds-btn ds-btn-secondary h-5.5 gap-0.5 px-1.5 text-[9.5px]"
							>
								<Columns className="h-3 w-3" aria-hidden="true" />
								<span>+C</span>
							</button>
							<button
								type="button"
								title={tr('Delete selected column')}
								disabled={tableSpec.cols <= 1}
								onClick={() => {
									commitSpec(deleteTableCol(tableSpec, cMin), true)
									const nextC = Math.max(0, Math.min(cMin, tableSpec.cols - 2))
									setAnchor({ r: rMin, c: nextC })
									setFocus({ r: rMin, c: nextC })
								}}
								className="ds-btn ds-btn-secondary h-5.5 px-1 text-[9.5px] disabled:opacity-40"
							>
								<Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
							</button>
							<button
								type="button"
								title={tr('Merge selected cells (Shift+Click range)')}
								disabled={!isMultiSelection}
								onClick={() => {
									commitSpec(mergeTableCells(tableSpec, rMin, cMin, rMax, cMax), true)
									setAnchor({ r: rMin, c: cMin })
									setFocus({ r: rMin, c: cMin })
								}}
								className="ds-btn ds-btn-secondary h-5.5 gap-0.5 px-1.5 text-[9.5px] disabled:opacity-40"
							>
								<Combine className="h-3 w-3" aria-hidden="true" />
								<span>{tr('Merge')}</span>
							</button>
							<button
								type="button"
								title={tr('Split merged cell')}
								disabled={!canSplit}
								onClick={() => commitSpec(splitTableCell(tableSpec, rMin, cMin), true)}
								className="ds-btn ds-btn-secondary h-5.5 gap-0.5 px-1.5 text-[9.5px] disabled:opacity-40"
							>
								<SplitSquareHorizontal className="h-3 w-3" aria-hidden="true" />
								<span>{tr('Split')}</span>
							</button>
						</div>

						{activeCell && (
							<div className="flex items-center gap-0.5">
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
										aria-label={`Align ${al}`}
										aria-pressed={(activeCell.align ?? 'left') === al}
										onClick={() =>
											commitSpec(updateTableCell(tableSpec, rMin, cMin, { align: al }), true)
										}
										className={`rounded p-1 ${
											(activeCell.align ?? 'left') === al
												? 'bg-accent-soft text-accent-ink'
												: 'text-ink-muted hover:bg-hover'
										}`}
									>
										<Icon className="h-3 w-3" aria-hidden="true" />
									</button>
								))}
								<button
									type="button"
									aria-label={tr('Toggle bold cell')}
									aria-pressed={
										(activeCell.fontWeight ?? (rMin < tableSpec.headerRows ? 700 : 400)) >= 600
									}
									onClick={() => {
										const curBold =
											(activeCell.fontWeight ?? (rMin < tableSpec.headerRows ? 700 : 400)) >= 600
										commitSpec(
											updateTableCell(tableSpec, rMin, cMin, {
												fontWeight: curBold ? 400 : 700
											}),
											true
										)
									}}
									className={`rounded p-1 ${
										(activeCell.fontWeight ?? (rMin < tableSpec.headerRows ? 700 : 400)) >= 600
											? 'bg-accent-soft text-accent-ink'
											: 'text-ink-muted hover:bg-hover'
									}`}
								>
									<Bold className="h-3 w-3" aria-hidden="true" />
								</button>
								<button
									type="button"
									aria-label={tr('Toggle italic cell')}
									aria-pressed={Boolean(activeCell.italic)}
									onClick={() =>
										commitSpec(
											updateTableCell(tableSpec, rMin, cMin, { italic: !activeCell.italic }),
											true
										)
									}
									className={`rounded p-1 ${
										activeCell.italic
											? 'bg-accent-soft text-accent-ink'
											: 'text-ink-muted hover:bg-hover'
									}`}
								>
									<Italic className="h-3 w-3" aria-hidden="true" />
								</button>
							</div>
						)}
					</div>

					{/* CSV / TSV Paste Import Drawer */}
					{showCsv && (
						<div className="bg-well/60 border-border-subtle space-y-1.5 rounded border p-2">
							<textarea
								aria-label={tr('CSV or TSV table data')}
								rows={5}
								value={csvDraft}
								onChange={(e) => setCsvDraft(e.target.value)}
								placeholder={tr('Col A,Col B,Col C&#10;Row 1,100,200')}
								className="bg-surface border-border-subtle text-ink font-mono-num w-full rounded border p-1.5 text-[10px]"
							/>
							<div className="flex items-center justify-end gap-1.5">
								<button
									type="button"
									onClick={() => setShowCsv(false)}
									className="ds-btn ds-btn-ghost h-6 px-2 text-[10px]"
								>
									{tr('Cancel')}
								</button>
								<button
									type="button"
									onClick={handleApplyCsv}
									className="ds-btn ds-btn-primary h-6 px-2.5 text-[10px]"
								>
									{tr('Apply CSV / TSV')}
								</button>
							</div>
						</div>
					)}

					{/* Interactive Spreadsheet Grid (Shift+Click selects range for Merge) */}
					<div className="border-border-subtle max-h-[250px] overflow-auto rounded border">
						<table className="w-full border-collapse text-[10.5px]">
							<tbody>
								{tableSpec.cells.map((row, r) => {
									const isHeader = r < tableSpec.headerRows
									return (
										<tr key={r} className={isHeader ? 'bg-elevated/80' : 'bg-surface/80'}>
											{row.map((cell, c) => {
												if (cell.mergedInto) return null
												const rs = Math.max(1, cell.rowSpan ?? 1)
												const cs = Math.max(1, cell.colSpan ?? 1)
												const inRange =
													r <= rMax && r + rs - 1 >= rMin && c <= cMax && c + cs - 1 >= cMin
												return (
													<td
														key={c}
														rowSpan={rs}
														colSpan={cs}
														onMouseDown={(e) => {
															if (e.shiftKey) {
																e.preventDefault()
																handleSelectCell(r, c, true)
															} else {
																handleSelectCell(r, c, false)
																setSelectingRange(true)
															}
														}}
														onMouseEnter={() => {
															if (selectingRange) {
																setFocus({ r, c })
															}
														}}
														className={`border-border-subtle border p-0 ${
															inRange ? 'bg-accent-soft/75' : ''
														}`}
													>
														<input
															type="text"
															aria-label={`Row ${r + 1} Col ${c + 1}`}
															value={cell.text}
															onFocus={() => handleSelectCell(r, c, false)}
															onChange={(e) =>
																commitSpec(
																	updateTableCell(tableSpec, r, c, { text: e.target.value }),
																	false
																)
															}
															onBlur={(e) =>
																commitSpec(
																	updateTableCell(tableSpec, r, c, { text: e.target.value }),
																	true
																)
															}
															className={`text-ink h-6 w-full min-w-[68px] bg-transparent px-1.5 text-[10.5px] outline-none ${
																isHeader || (cell.fontWeight ?? 400) >= 600 ? 'font-semibold' : ''
															} ${cell.italic ? 'italic' : ''} ${
																cell.align === 'right'
																	? 'text-right'
																	: cell.align === 'center'
																		? 'text-center'
																		: 'text-left'
															}`}
														/>
													</td>
												)
											})}
										</tr>
									)
								})}
							</tbody>
						</table>
					</div>
				</div>
			)}
		</div>
	)
}
