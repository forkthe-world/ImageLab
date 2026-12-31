// Editorial Pages, Facing Spreads, Master Pages & Print Setup Dock Panel (M1)
// ---------------------------------------------------------------------------
// Description: Compact Atelier frosted-glass dock for managing multi-page publications inside
// Compose: Master (Parent) Pages with Behind/Above depth & isolation editing, Facing Spreads
// thumbnail grid, quick Master assignment, and collapsible Print Setup (Bleed, Margins, Columns,
// Baseline Grid, Physical Ruler Units, and Alt+W Print Preview).

import {
	ArrowDown,
	ArrowUp,
	BookOpen,
	Columns2,
	Eye,
	EyeOff,
	FilePlus2,
	Layers,
	LayoutGrid,
	Plus,
	RotateCcw,
	SlidersHorizontal,
	Trash2
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { getEffectiveArtboards } from '../../../lib/artboards'
import {
	computePageNumberForIndex,
	getEffectivePrintSettings,
	type RulerUnit
} from '../../../lib/editorial'
import { getPdfSourceEntry } from '../../../lib/pdfSourceCache'
import type { ArtboardSpec } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { useTr } from '../../../lib/i18n'

const RULER_UNITS: readonly RulerUnit[] = ['px', 'mm', 'cm', 'in', 'pt']

export function PagesPanel() {
	const tr = useTr()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const editingMasterPageId = useStudioStore((s) => s.editingMasterPageId)
	const printPreviewMode = useStudioStore((s) => s.printPreviewMode)
	const flatplanViewOpen = useStudioStore((s) => s.flatplanViewOpen)

	const setActiveArtboardId = useStudioStore((s) => s.setActiveArtboardId)
	const jumpToSpreadOnCanvas = useStudioStore((s) => s.jumpToSpreadOnCanvas)
	const toggleFlatplanView = useStudioStore((s) => s.toggleFlatplanView)
	const toggleFlatplanOverlay = useStudioStore((s) => s.toggleFlatplanOverlay)
	const setFlatplanOverlayOpacity = useStudioStore((s) => s.setFlatplanOverlayOpacity)
	const updatePrintSettings = useStudioStore((s) => s.updatePrintSettings)
	const setRulerUnit = useStudioStore((s) => s.setRulerUnit)
	const togglePrintPreviewMode = useStudioStore((s) => s.togglePrintPreviewMode)
	const setFacingPages = useStudioStore((s) => s.setFacingPages)
	const insertEditorialPage = useStudioStore((s) => s.insertEditorialPage)
	const deleteEditorialPage = useStudioStore((s) => s.deleteEditorialPage)
	const reorderEditorialPage = useStudioStore((s) => s.reorderEditorialPage)
	const updatePageEditorialProps = useStudioStore((s) => s.updatePageEditorialProps)
	const createMasterPage = useStudioStore((s) => s.createMasterPage)
	const deleteMasterPage = useStudioStore((s) => s.deleteMasterPage)
	const assignMasterPage = useStudioStore((s) => s.assignMasterPage)
	const enterMasterPageEdit = useStudioStore((s) => s.enterMasterPageEdit)
	const exitMasterPageEdit = useStudioStore((s) => s.exitMasterPageEdit)
	const updateMasterPageLayer = useStudioStore((s) => s.updateMasterPageLayer)
	const deleteMasterPageLayer = useStudioStore((s) => s.deleteMasterPageLayer)
	const toggleMasterLayerPlacement = useStudioStore((s) => s.toggleMasterLayerPlacement)
	const resetPageMasterOverrides = useStudioStore((s) => s.resetPageMasterOverrides)
	const pdfRerendering = useStudioStore((s) => s.pdfRerendering)
	const rerenderPdfPageLayers = useStudioStore((s) => s.rerenderPdfPageLayers)

	const [showSetup, setShowSetup] = useState(false)

	const pages = useMemo(() => getEffectiveArtboards(activeDoc), [activeDoc])
	const ps = useMemo(() => getEffectivePrintSettings(activeDoc), [activeDoc])
	const masters = activeDoc.masterPages ?? []
	const mastersById = useMemo(() => new Map(masters.map((m) => [m.id, m])), [masters])
	const activePageId = activeDoc.activeArtboardId ?? pages[0]?.id ?? null
	const activePage = pages.find((p) => p.id === activePageId) ?? pages[0] ?? null
	const activePagePdfLayer = useMemo(() => {
		if (!activePage) return null
		return (
			activeDoc.layers.find((l) => {
				if (!l.pdfSource || !getPdfSourceEntry(l.pdfSource.sourceId)) return false
				const cx = l.x + l.width * Math.abs(l.scaleX) * 0.5
				const cy = l.y + l.height * Math.abs(l.scaleY) * 0.5
				return (
					cx >= activePage.x &&
					cx <= activePage.x + activePage.width &&
					cy >= activePage.y &&
					cy <= activePage.y + activePage.height
				)
			}) ?? null
		)
	}, [activeDoc.layers, activePage])
	const docPdfPageCount = useMemo(
		() => activeDoc.layers.filter((l) => Boolean(l.pdfSource)).length,
		[activeDoc.layers]
	)
	const editingMaster = editingMasterPageId
		? (masters.find((m) => m.id === editingMasterPageId) ?? null)
		: null

	// Group pages by spreadId for tactile InDesign-style facing spread thumbnails
	const spreadRows = useMemo(() => {
		if (!ps.facingPages) {
			return pages.map((page, index) => ({
				spreadId: page.spreadId ?? `single-${index}`,
				left: null as { page: ArtboardSpec; index: number } | null,
				right: { page, index } as { page: ArtboardSpec; index: number } | null,
				single: true
			}))
		}
		const rows: Array<{
			spreadId: string
			left: { page: ArtboardSpec; index: number } | null
			right: { page: ArtboardSpec; index: number } | null
			single: boolean
		}> = []
		for (let i = 0; i < pages.length; i++) {
			const page = pages[i]!
			const sid = page.spreadId ?? `spread-${i}`
			const side = page.pageSide ?? (i === 0 ? 'right' : i % 2 === 1 ? 'left' : 'right')
			let row = rows.find((r) => r.spreadId === sid)
			if (!row) {
				row = { spreadId: sid, left: null, right: null, single: false }
				rows.push(row)
			}
			if (side === 'left') row.left = { page, index: i }
			else row.right = { page, index: i }
		}
		return rows
	}, [pages, ps.facingPages])

	const handleSelectPage = (pageId: string) => {
		if (editingMasterPageId) exitMasterPageEdit()
		setActiveArtboardId(pageId)
	}

	const renderPageTile = (page: ArtboardSpec, index: number, side: 'single' | 'left' | 'right') => {
		const isSelected = !editingMasterPageId && activePageId === page.id
		const num = computePageNumberForIndex(activeDoc, index)
		const master = page.masterPageId ? mastersById.get(page.masterPageId) : null
		const aspect = Math.max(0.55, Math.min(1.45, page.width / Math.max(1, page.height)))
		const thumbH = 54
		const thumbW = Math.round(thumbH * aspect)

		return (
			<button
				key={page.id}
				type="button"
				onClick={() => handleSelectPage(page.id)}
				onDoubleClick={() => {
					handleSelectPage(page.id)
					jumpToSpreadOnCanvas(page.id)
				}}
				title={`${page.name} · P${num.padded2}${master ? ` (${master.name})` : ''}`}
				className={`group relative flex flex-col items-center gap-1 rounded p-1 transition-colors ${
					isSelected ? 'bg-accent-soft/80' : 'hover:bg-hover/70'
				}`}
			>
				<div
					style={{
						width: `${thumbW}px`,
						height: `${thumbH}px`,
						backgroundColor:
							activeDoc.backgroundColor === 'transparent' ? '#f9f6f1' : activeDoc.backgroundColor
					}}
					className={`relative flex items-center justify-center border shadow-xs transition-all ${
						side === 'left'
							? 'rounded-l-[3px] border-r-0'
							: side === 'right' && ps.facingPages
								? 'rounded-r-[3px]'
								: 'rounded-[3px]'
					} ${isSelected ? 'border-accent ring-accent/30 ring-1' : 'border-border-strong/70'}`}
				>
					{master && (
						<span className="bg-well/90 text-ink-muted absolute top-0.5 left-0.5 rounded px-1 font-mono text-[8.5px] font-semibold">
							{master.prefix}
						</span>
					)}
					{(page.overriddenMasterLayerIds?.length ?? 0) > 0 && (
						<span
							title={tr('Has locally detached master items')}
							className="bg-accent absolute top-1 right-1 h-1.5 w-1.5 rounded-full"
						/>
					)}
					<span className="font-mono-num text-ink-faint text-[10px] font-medium">
						{num.padded2}
					</span>
				</div>
				<span
					className={`font-mono-num text-[9.5px] leading-none ${
						isSelected ? 'text-accent font-semibold' : 'text-ink-muted'
					}`}
				>
					{num.label}
				</span>
			</button>
		)
	}

	return (
		<div className="flex h-full min-h-0 flex-col text-[11px]">
			{/* Top Action Bar */}
			<div className="border-border-subtle flex shrink-0 items-center justify-between gap-1 border-b px-2 py-1.5">
				<div className="flex items-center gap-1">
					<button
						type="button"
						onClick={() => insertEditorialPage({ count: 1, afterPageId: activePageId })}
						title={tr('Add Page')}
						className="ds-btn ds-btn-secondary h-6 gap-1 px-1.5 text-[10.5px]"
					>
						<FilePlus2 className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Page')}</span>
					</button>
					{ps.facingPages && (
						<button
							type="button"
							onClick={() => insertEditorialPage({ count: 2, afterPageId: activePageId })}
							title={tr('Add Facing Spread (2 Pages)')}
							className="ds-btn ds-btn-secondary h-6 gap-1 px-1.5 text-[10.5px]"
						>
							<Columns2 className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Spread')}</span>
						</button>
					)}
				</div>
				<div className="flex items-center gap-1">
					<button
						type="button"
						aria-pressed={flatplanViewOpen}
						onClick={() => toggleFlatplanView()}
						title={tr('Chemin de Fer (Flatplan) Wall (Alt+Shift+F)')}
						className={`flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] ${
							flatplanViewOpen
								? 'bg-accent-soft text-accent border-transparent font-medium'
								: 'border-border-subtle text-ink-muted hover:bg-hover hover:text-ink'
						}`}
					>
						<LayoutGrid className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Flatplan')}</span>
					</button>
					<button
						type="button"
						aria-pressed={printPreviewMode}
						onClick={() => togglePrintPreviewMode()}
						title={tr('Print Preview Mode (Alt+W)')}
						className={`flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] ${
							printPreviewMode
								? 'bg-accent-soft text-accent border-transparent font-medium'
								: 'border-border-subtle text-ink-muted hover:bg-hover hover:text-ink'
						}`}
					>
						<BookOpen className="h-3 w-3" aria-hidden="true" />
					</button>
					<button
						type="button"
						aria-pressed={showSetup}
						onClick={() => setShowSetup((v) => !v)}
						title={tr('Document Print Setup (Bleed, Margins, Columns, Baseline)')}
						aria-label={tr('Document Print Setup')}
						className={`flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] ${
							showSetup
								? 'bg-accent-soft text-accent border-transparent font-medium'
								: 'border-border-subtle text-ink-muted hover:bg-hover hover:text-ink'
						}`}
					>
						<SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>
			</div>

			{/* Live On-Canvas Blueprint Ghost Overlay Bar */}
			<div className="border-border-subtle bg-well/25 flex shrink-0 items-center justify-between gap-2 border-b px-2 py-1 text-[10px]">
				<button
					type="button"
					aria-pressed={Boolean(ps.showFlatplanOverlay)}
					onClick={() => toggleFlatplanOverlay()}
					title={tr('Overlay translucent Chemin de Fer blueprint directly over real canvas pages')}
					className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] ${
						ps.showFlatplanOverlay
							? 'bg-accent-soft text-accent border-transparent font-medium'
							: 'border-border-subtle text-ink-muted hover:bg-hover hover:text-ink'
					}`}
				>
					<Layers className="h-3 w-3" aria-hidden="true" />
					<span>{tr('Blueprint Ghost')}</span>
				</button>
				<div className="flex items-center gap-1.5">
					<input
						type="range"
						aria-label={tr('Blueprint Ghost opacity')}
						min={5}
						max={85}
						step={1}
						value={Math.round((ps.flatplanOverlayOpacity ?? 0.28) * 100)}
						onChange={(e) => setFlatplanOverlayOpacity(Number(e.target.value) / 100)}
						className="accent-accent h-1 w-16 cursor-pointer"
					/>
					<span className="font-mono-num text-ink-muted w-7 text-right">
						{Math.round((ps.flatplanOverlayOpacity ?? 0.28) * 100)}%
					</span>
				</div>
			</div>

			{/* Collapsible Print Setup Drawer */}
			{showSetup && (
				<div className="border-border-subtle bg-well/40 shrink-0 space-y-2 border-b px-2.5 py-2 text-[10.5px]">
					<div className="flex items-center justify-between gap-2">
						<label className="flex cursor-pointer items-center gap-1.5 font-medium">
							<input
								type="checkbox"
								checked={ps.facingPages}
								onChange={(e) => setFacingPages(e.target.checked)}
								className="accent-accent h-3.5 w-3.5 rounded"
							/>
							<span>{tr('Facing Spreads')}</span>
						</label>
						<div className="ds-segmented" role="group" aria-label={tr('Ruler unit')}>
							{RULER_UNITS.map((u) => (
								<button
									key={u}
									type="button"
									aria-pressed={ps.rulerUnit === u}
									onClick={() => setRulerUnit(u)}
									className="ds-segmented-btn h-5 px-1.5 font-mono text-[9.5px]"
								>
									{u}
								</button>
							))}
						</div>
					</div>

					{/* Bleed (mm) */}
					<div className="flex items-center justify-between gap-2">
						<span className="text-ink-muted">{tr('Bleed (mm)')}</span>
						<div className="flex items-center gap-1">
							{[0, 3, 5].map((val) => (
								<button
									key={val}
									type="button"
									onClick={() =>
										updatePrintSettings({
											bleedMm: { top: val, bottom: val, inside: val, outside: val },
											showBleed: true
										})
									}
									className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] ${
										ps.bleedMm.outside === val
											? 'bg-accent-soft text-accent font-semibold'
											: 'hover:bg-hover text-ink-muted'
									}`}
								>
									{val}
								</button>
							))}
							<input
								type="number"
								aria-label={tr('Bleed mm')}
								min={0}
								max={50}
								step={0.5}
								value={ps.bleedMm.outside}
								onChange={(e) => {
									const v = Math.max(0, Math.min(50, Number(e.target.value) || 0))
									updatePrintSettings({
										bleedMm: { top: v, bottom: v, inside: v, outside: v },
										showBleed: true
									})
								}}
								className="bg-surface border-border-subtle font-mono-num h-5 w-11 rounded border px-1 text-[10px]"
							/>
						</div>
					</div>

					{/* Margins (mm) & Columns */}
					<div className="grid grid-cols-4 gap-1">
						{(
							[
								['top', 'Top'],
								['bottom', 'Bot'],
								['inside', ps.facingPages ? 'In' : 'Left'],
								['outside', ps.facingPages ? 'Out' : 'Right']
							] as const
						).map(([key, label]) => (
							<label key={key} className="space-y-0.5">
								<span className="text-ink-faint block text-[9px]">{label} mm</span>
								<input
									type="number"
									min={0}
									max={100}
									step={1}
									value={ps.defaultMarginsMm[key]}
									onChange={(e) =>
										updatePrintSettings({
											defaultMarginsMm: {
												...ps.defaultMarginsMm,
												[key]: Math.max(0, Math.min(100, Number(e.target.value) || 0))
											}
										})
									}
									className="bg-surface border-border-subtle font-mono-num h-5 w-full rounded border px-1 text-[10px]"
								/>
							</label>
						))}
					</div>

					<div className="grid grid-cols-3 gap-1.5">
						<label className="space-y-0.5">
							<span className="text-ink-faint block text-[9px]">{tr('Columns')}</span>
							<input
								type="number"
								min={1}
								max={12}
								value={ps.defaultColumns}
								onChange={(e) =>
									updatePrintSettings({
										defaultColumns: Math.max(
											1,
											Math.min(12, Math.round(Number(e.target.value) || 1))
										)
									})
								}
								className="bg-surface border-border-subtle font-mono-num h-5 w-full rounded border px-1 text-[10px]"
							/>
						</label>
						<label className="space-y-0.5">
							<span className="text-ink-faint block text-[9px]">{tr('Gutter mm')}</span>
							<input
								type="number"
								min={0}
								max={40}
								step={0.5}
								value={ps.defaultColumnGutterMm}
								onChange={(e) =>
									updatePrintSettings({
										defaultColumnGutterMm: Math.max(0, Math.min(40, Number(e.target.value) || 0))
									})
								}
								className="bg-surface border-border-subtle font-mono-num h-5 w-full rounded border px-1 text-[10px]"
							/>
						</label>
						<label className="space-y-0.5">
							<span className="text-ink-faint block text-[9px]">{tr('Baseline pt')}</span>
							<input
								type="number"
								min={4}
								max={72}
								step={1}
								value={ps.baselineGrid.incrementPt}
								onChange={(e) =>
									updatePrintSettings({
										baselineGrid: {
											...ps.baselineGrid,
											incrementPt: Math.max(4, Math.min(72, Number(e.target.value) || 12))
										}
									})
								}
								className="bg-surface border-border-subtle font-mono-num h-5 w-full rounded border px-1 text-[10px]"
							/>
						</label>
					</div>

					{/* Guide Visibility Pills */}
					<div className="flex flex-wrap items-center gap-1 pt-0.5">
						<button
							type="button"
							aria-pressed={ps.showMargins !== false}
							onClick={() => updatePrintSettings({ showMargins: ps.showMargins === false }, false)}
							className={`rounded border px-1.5 py-0.5 text-[9.5px] ${
								ps.showMargins !== false
									? 'bg-accent-soft text-accent border-transparent font-medium'
									: 'border-border-subtle text-ink-muted hover:bg-hover'
							}`}
						>
							{tr('Margins')}
						</button>
						<button
							type="button"
							aria-pressed={ps.showBleed !== false}
							onClick={() => updatePrintSettings({ showBleed: ps.showBleed === false }, false)}
							className={`rounded border px-1.5 py-0.5 text-[9.5px] ${
								ps.showBleed !== false
									? 'bg-accent-soft text-accent border-transparent font-medium'
									: 'border-border-subtle text-ink-muted hover:bg-hover'
							}`}
						>
							{tr('Bleed')}
						</button>
						<button
							type="button"
							aria-pressed={Boolean(ps.baselineGrid.enabled || ps.showBaselineGrid)}
							onClick={() => {
								const next = !(ps.baselineGrid.enabled || ps.showBaselineGrid)
								updatePrintSettings(
									{
										showBaselineGrid: next,
										baselineGrid: { ...ps.baselineGrid, enabled: next }
									},
									false
								)
							}}
							className={`rounded border px-1.5 py-0.5 text-[9.5px] ${
								ps.baselineGrid.enabled || ps.showBaselineGrid
									? 'bg-accent-soft text-accent border-transparent font-medium'
									: 'border-border-subtle text-ink-muted hover:bg-hover'
							}`}
						>
							{tr('Baseline')}
						</button>
					</div>
				</div>
			)}

			{/* Master (Parent) Pages Section */}
			<div className="border-border-subtle shrink-0 space-y-1.5 border-b px-2 py-2">
				<div className="flex items-center justify-between">
					<span className="text-ink-muted text-[10px] font-semibold tracking-wider uppercase">
						{tr('Master Pages')}
					</span>
					<button
						type="button"
						onClick={() => createMasterPage({ facing: ps.facingPages })}
						title={tr('Create Master Page with running header & folio')}
						className="hover:bg-hover text-ink-muted hover:text-ink flex h-5 items-center gap-0.5 rounded px-1 text-[10px]"
					>
						<Plus className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Master')}</span>
					</button>
				</div>

				{masters.length === 0 ? (
					<button
						type="button"
						onClick={() => createMasterPage({ facing: ps.facingPages })}
						className="border-border-subtle text-ink-muted hover:bg-hover hover:text-ink w-full rounded border border-dashed py-1.5 text-[10.5px]"
					>
						{tr('+ Create A-Master (Folio & Header)')}
					</button>
				) : (
					<div className="space-y-1">
						{masters.map((m) => {
							const isEditing = editingMasterPageId === m.id
							return (
								<div
									key={m.id}
									className={`rounded border px-2 py-1 transition-colors ${
										isEditing
											? 'bg-accent-soft/75 border-accent/40'
											: 'border-border-subtle bg-well/35 hover:bg-hover/50'
									}`}
								>
									<div className="flex items-center justify-between gap-1.5">
										<button
											type="button"
											onClick={() => (isEditing ? exitMasterPageEdit() : enterMasterPageEdit(m.id))}
											className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
										>
											<span className="bg-panel border-border-strong font-mono-num inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[9.5px] font-semibold">
												{m.prefix}
											</span>
											<span className="truncate font-medium">{m.name}</span>
											<span className="text-ink-faint text-[9.5px]">{m.layers.length}</span>
										</button>
										<button
											type="button"
											onClick={() => (isEditing ? exitMasterPageEdit() : enterMasterPageEdit(m.id))}
											className={`rounded px-1.5 py-0.5 text-[9.5px] ${
												isEditing
													? 'bg-accent font-medium text-white'
													: 'text-ink-muted hover:bg-hover hover:text-ink'
											}`}
										>
											{isEditing ? tr('Done') : tr('Edit')}
										</button>
										<button
											type="button"
											aria-label={`Delete ${m.name}`}
											onClick={() => deleteMasterPage(m.id)}
											className="text-ink-faint hover:text-danger p-0.5"
										>
											<Trash2 className="h-3 w-3" aria-hidden="true" />
										</button>
									</div>

									{/* Master Layers Depth & Visibility Sub-List when editing */}
									{isEditing && editingMaster && (
										<div className="border-border-subtle/70 mt-1.5 space-y-1 border-t pt-1.5">
											{editingMaster.layers.map((ml) => (
												<div
													key={ml.id}
													className="bg-panel/80 flex items-center justify-between gap-1 rounded px-1.5 py-1 text-[10px]"
												>
													<button
														type="button"
														aria-label={`Toggle visibility ${ml.name}`}
														onClick={() =>
															updateMasterPageLayer(m.id, ml.id, { visible: !ml.visible })
														}
														className="text-ink-muted hover:text-ink"
													>
														{ml.visible ? (
															<Eye className="h-3 w-3" aria-hidden="true" />
														) : (
															<EyeOff className="h-3 w-3 opacity-50" aria-hidden="true" />
														)}
													</button>
													<span className="min-w-0 flex-1 truncate">{ml.name}</span>
													<button
														type="button"
														title={tr(
															'Toggle whether this master item renders Behind or Above page content'
														)}
														onClick={() => toggleMasterLayerPlacement(m.id, ml.id)}
														className={`flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-medium ${
															ml.masterPlacement === 'above'
																? 'bg-accent-soft text-accent'
																: 'bg-well text-ink-muted'
														}`}
													>
														<Layers className="h-2.5 w-2.5" aria-hidden="true" />
														<span>
															{ml.masterPlacement === 'above' ? tr('Above') : tr('Behind')}
														</span>
													</button>
													<button
														type="button"
														aria-label={`Delete master layer ${ml.name}`}
														onClick={() => deleteMasterPageLayer(m.id, ml.id)}
														className="text-ink-faint hover:text-danger p-0.5"
													>
														<Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
													</button>
												</div>
											))}
										</div>
									)}
								</div>
							)
						})}
					</div>
				)}
			</div>

			{/* Scrollable Pages / Facing Spreads Grid */}
			<div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
				<div className="space-y-2">
					{spreadRows.map((row) => (
						<div
							key={row.spreadId}
							className={`flex items-center justify-center ${ps.facingPages ? 'gap-0' : 'gap-2'}`}
						>
							{ps.facingPages ? (
								<div className="grid grid-cols-2 items-start">
									<div className="flex justify-end">
										{row.left ? (
											renderPageTile(row.left.page, row.left.index, 'left')
										) : (
											<div className="w-[44px]" />
										)}
									</div>
									<div className="flex justify-start">
										{row.right ? (
											renderPageTile(row.right.page, row.right.index, 'right')
										) : (
											<div className="w-[44px]" />
										)}
									</div>
								</div>
							) : (
								row.right && renderPageTile(row.right.page, row.right.index, 'single')
							)}
						</div>
					))}
				</div>
			</div>

			{/* Active Page Footer Controls */}
			{activePage && (
				<div className="border-border-subtle bg-toolbar/70 shrink-0 space-y-1.5 border-t px-2 py-1.5 text-[10.5px]">
					<div className="flex items-center justify-between gap-1">
						<span className="truncate font-medium">{activePage.name}</span>
						<div className="flex items-center gap-0.5">
							{(() => {
								const idx = pages.findIndex((p) => p.id === activePage.id)
								return (
									<>
										<button
											type="button"
											disabled={idx <= 0}
											aria-label={tr('Move page earlier')}
											onClick={() => reorderEditorialPage(activePage.id, idx - 1)}
											className="hover:bg-hover rounded p-0.5 disabled:opacity-35"
										>
											<ArrowUp className="h-3 w-3" aria-hidden="true" />
										</button>
										<button
											type="button"
											disabled={idx < 0 || idx >= pages.length - 1}
											aria-label={tr('Move page later')}
											onClick={() => reorderEditorialPage(activePage.id, idx + 1)}
											className="hover:bg-hover rounded p-0.5 disabled:opacity-35"
										>
											<ArrowDown className="h-3 w-3" aria-hidden="true" />
										</button>
										<button
											type="button"
											disabled={pages.length <= 1}
											aria-label={tr('Delete page')}
											onClick={() => deleteEditorialPage(activePage.id)}
											className="hover:text-danger rounded p-0.5 disabled:opacity-35"
										>
											<Trash2 className="h-3 w-3" aria-hidden="true" />
										</button>
									</>
								)
							})()}
						</div>
					</div>
					<div className="flex items-center gap-1.5">
						<select
							aria-label={tr('Assigned Master Page')}
							value={activePage.masterPageId ?? ''}
							onChange={(e) => assignMasterPage(activePage.id, e.target.value || null)}
							className="bg-surface border-border-subtle h-5 min-w-0 flex-1 rounded border px-1 text-[10px]"
						>
							<option value="">{tr('No Master')}</option>
							{masters.map((m) => (
								<option key={m.id} value={m.id}>
									{m.prefix} · {m.name}
								</option>
							))}
						</select>
						<label className="flex items-center gap-1 text-[10px]">
							<span className="text-ink-faint">{tr('Cols')}</span>
							<input
								type="number"
								aria-label={tr('Page columns')}
								min={1}
								max={12}
								value={
									activePage.columns ??
									(activePage.masterPageId
										? mastersById.get(activePage.masterPageId)?.columns
										: undefined) ??
									ps.defaultColumns
								}
								onChange={(e) =>
									updatePageEditorialProps(activePage.id, {
										columns: Math.max(1, Math.min(12, Math.round(Number(e.target.value) || 1)))
									})
								}
								className="bg-surface border-border-subtle font-mono-num h-5 w-10 rounded border px-1 text-[10px]"
							/>
						</label>
						{(activePage.overriddenMasterLayerIds?.length ?? 0) > 0 && (
							<button
								type="button"
								title={tr('Restore detached master items on this page')}
								onClick={() => resetPageMasterOverrides(activePage.id)}
								className="border-border-subtle hover:bg-hover rounded border p-0.5"
							>
								<RotateCcw className="h-3 w-3" aria-hidden="true" />
							</button>
						)}
					</div>
					{activePagePdfLayer?.pdfSource && (
						<div className="border-border-subtle/70 flex items-center gap-1.5 border-t pt-1.5 text-[10px]">
							<span className="text-ink-faint shrink-0">{tr('PDF DPI')}</span>
							<select
								aria-label={tr('Active page PDF DPI')}
								title={tr('Re-render active page from PDF at selected DPI')}
								disabled={pdfRerendering}
								value={
									[72, 150, 300, 600].includes(activePagePdfLayer.pdfSource.dpi)
										? activePagePdfLayer.pdfSource.dpi
										: 150
								}
								onChange={(e) =>
									void rerenderPdfPageLayers({ pageId: activePage.id }, Number(e.target.value))
								}
								className="bg-surface border-border-subtle font-mono-num h-5 min-w-0 flex-1 rounded border px-1 text-[10px]"
							>
								<option value={72}>{tr('72 DPI (Draft)')}</option>
								<option value={150}>{tr('150 DPI (Standard)')}</option>
								<option value={300}>{tr('300 DPI (Print HQ)')}</option>
								<option value={600}>{tr('600 DPI (Ultra)')}</option>
							</select>
							{docPdfPageCount > 1 && (
								<button
									type="button"
									disabled={pdfRerendering}
									title={`Re-render all ${docPdfPageCount} PDF pages at ${activePagePdfLayer.pdfSource.dpi} DPI`}
									onClick={() =>
										void rerenderPdfPageLayers('all-pages', activePagePdfLayer.pdfSource!.dpi)
									}
									className="border-border-subtle hover:bg-hover h-5 shrink-0 rounded border px-1.5 text-[10px] disabled:opacity-40"
								>
									{pdfRerendering ? '…' : tr('All')}
								</button>
							)}
						</div>
					)}
				</div>
			)}
		</div>
	)
}
