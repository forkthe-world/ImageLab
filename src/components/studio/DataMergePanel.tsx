// Non-Blocking Floating CSV / JSON Data Merge Studio (M4)
// -------------------------------------------------------
// Description: Draggable Atelier glass panel to load CSV/TSV/JSON data records, bind `{{field}}`
// & `{{@image}}` tokens, step through live non-destructive record previews on canvas, generate a
// multi-page merged document (1/page, 2×2, 2×4), or batch-export a Print PDF in one click.

import {
	ChevronLeft,
	ChevronRight,
	Database,
	Download,
	Eye,
	FilePlus2,
	GripHorizontal,
	Sparkles,
	Upload,
	X
} from 'lucide-react'
import { useRef, useState } from 'react'
import {
	exportDocumentToPrintPdf,
	generateMergedMultiPageDocument,
	parseDataMergeSource,
	SAMPLE_DATA_MERGE_CSV,
	type DataMergeLayoutMode
} from '../../lib/editorial'
import { saveBytesWithPicker } from '../../lib/localFiles'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { useTr } from '../../lib/i18n'

export function DataMergePanel() {
	const tr = useTr()
	const open = useStudioStore((s) => s.dataMergePanelOpen)
	const setOpen = useStudioStore((s) => s.setDataMergePanelOpen)
	const setDocumentDataMerge = useStudioStore((s) => s.setDocumentDataMerge)
	const stepDataMergePreviewIndex = useStudioStore((s) => s.stepDataMergePreviewIndex)
	const toggleDataMergePreview = useStudioStore((s) => s.toggleDataMergePreview)
	const generateMergedDocumentFromRecords = useStudioStore(
		(s) => s.generateMergedDocumentFromRecords
	)
	const updateLayer = useStudioStore((s) => s.updateLayer)
	const addTextLayer = useStudioStore((s) => s.addTextLayer)
	const showToast = useStudioStore((s) => s.showToast)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))

	const [pos, setPos] = useState({ dx: 0, dy: 0 })
	const [rawDraft, setRawDraft] = useState('')
	const [showPaste, setShowPaste] = useState(false)
	const [layout, setLayout] = useState<DataMergeLayoutMode>('single-page')
	const [exportingPdf, setExportingPdf] = useState(false)
	const dragRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)
	const fileInputRef = useRef<HTMLInputElement>(null)

	if (!open) return null

	const dm = activeDoc.dataMerge
	const totalRecords = dm?.records.length ?? 0
	const curIdx = dm ? Math.max(0, Math.min(totalRecords - 1, dm.previewRecordIndex)) : 0
	const curRecord = dm?.records[curIdx] ?? null

	const handleParseText = (text: string) => {
		const parsed = parseDataMergeSource(text)
		if (!parsed) {
			showToast('Provide a CSV/TSV (header + rows) or JSON array of objects', 'error')
			return
		}
		setDocumentDataMerge(parsed)
		setShowPaste(false)
		showToast(
			`Loaded ${parsed.records.length} records (${parsed.headers.length} fields)`,
			'success'
		)
	}

	const handleFilePick = async (file: File | undefined) => {
		if (!file) return
		const txt = await file.text()
		handleParseText(txt)
	}

	const handleInsertToken = (field: string) => {
		const token = `{{${field}}}`
		const sel = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
		if (sel?.kind === 'text' && sel.textStyle && !sel.storyFrame && !sel.locked) {
			updateLayer(
				sel.id,
				{
					textStyle: {
						...sel.textStyle,
						text: sel.textStyle.text ? `${sel.textStyle.text} ${token}` : token
					}
				},
				true,
				`Insert ${token}`
			)
			showToast(`Inserted ${token}`, 'success')
			return
		}
		addTextLayer(token)
		showToast(`Placed ${token} text layer`, 'success')
	}

	const handleBatchExportPdf = async () => {
		if (!dm || dm.records.length === 0) return
		setExportingPdf(true)
		try {
			const mergedDoc = generateMergedMultiPageDocument(activeDoc, { layout })
			const res = await exportDocumentToPrintPdf(mergedDoc, {
				exportMode: 'pages',
				colorSpace: 'cmyk',
				cropMarks: true,
				includeBleed: true,
				pageInfo: true
			})
			const slug = activeDoc.name.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'merged'
			await saveBytesWithPicker(
				`${slug}_merged_${dm.records.length}.pdf`,
				res.bytes,
				'Print PDF',
				'application/pdf',
				['.pdf']
			)
			showToast(`Exported ${res.pdfPageCount}-page merged Print PDF`, 'success')
		} catch (err) {
			showToast(err instanceof Error ? err.message : 'Batch PDF export failed', 'error')
		} finally {
			setExportingPdf(false)
		}
	}

	return (
		<div
			role="region"
			aria-label={tr('Data Merge')}
			style={{ transform: `translate(${pos.dx}px, ${pos.dy}px)` }}
			className="floating-panel fixed top-20 right-[304px] z-40 flex w-[372px] max-w-[94vw] flex-col overflow-hidden rounded-lg text-[11px] shadow-xl select-none"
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
					<Database className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					<span className="text-ink font-semibold">{tr('Data Merge')}</span>
					{totalRecords > 0 && (
						<span className="font-mono-num text-ink-faint text-[10px]">{totalRecords} rows</span>
					)}
				</div>
				<button
					type="button"
					aria-label={tr('Close Data Merge')}
					onClick={() => setOpen(false)}
					className="text-ink-muted hover:bg-hover hover:text-ink rounded p-0.5"
				>
					<X className="h-3.5 w-3.5" aria-hidden="true" />
				</button>
			</div>

			<div className="space-y-2.5 p-2.5">
				{/* Data Source Controls */}
				<input
					ref={fileInputRef}
					type="file"
					accept=".csv,.tsv,.json,.txt"
					className="hidden"
					onChange={(e) => {
						void handleFilePick(e.target.files?.[0])
						e.target.value = ''
					}}
				/>
				<div className="flex items-center gap-1.5">
					<button
						type="button"
						onClick={() => fileInputRef.current?.click()}
						className="ds-btn ds-btn-secondary h-6 flex-1 justify-center gap-1 px-2 text-[10px]"
					>
						<Upload className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Load CSV / JSON')}</span>
					</button>
					<button
						type="button"
						aria-pressed={showPaste}
						onClick={() => setShowPaste((v) => !v)}
						className="ds-btn ds-btn-secondary h-6 px-2 text-[10px]"
					>
						{tr('Paste')}
					</button>
					<button
						type="button"
						onClick={() => handleParseText(SAMPLE_DATA_MERGE_CSV)}
						title={tr('Load 4-record Atelier Contributors sample')}
						className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10px]"
					>
						<Sparkles className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Sample')}</span>
					</button>
				</div>

				{showPaste && (
					<div className="bg-well/55 border-border-subtle space-y-1.5 rounded border p-2">
						<textarea
							aria-label={tr('Paste CSV, TSV, or JSON records')}
							rows={5}
							value={rawDraft}
							onChange={(e) => setRawDraft(e.target.value)}
							placeholder={tr(
								'name,role,city Claire Moreau,Editor,Paris Kenji Takahashi,Printer,Kyoto'
							)}
							className="bg-surface border-border-subtle text-ink font-mono-num w-full rounded border p-1.5 text-[10px]"
						/>
						<div className="flex justify-end gap-1.5">
							<button
								type="button"
								onClick={() => setShowPaste(false)}
								className="ds-btn ds-btn-ghost h-6 px-2 text-[10px]"
							>
								{tr('Cancel')}
							</button>
							<button
								type="button"
								onClick={() => handleParseText(rawDraft)}
								className="ds-btn ds-btn-primary h-6 px-2.5 text-[10px]"
							>
								{tr('Load Records')}
							</button>
						</div>
					</div>
				)}

				{dm && totalRecords > 0 && (
					<>
						{/* Field Token Chips */}
						<div className="space-y-1">
							<span className="text-ink-faint text-[9.5px] font-semibold tracking-wider uppercase">
								{tr('Fields (Click to Insert)')}
							</span>
							<div className="flex flex-wrap gap-1">
								{dm.headers.map((h) => (
									<button
										key={h}
										type="button"
										onClick={() => handleInsertToken(h)}
										className="border-border-subtle bg-surface hover:bg-accent-soft hover:text-accent-ink font-mono-num rounded border px-1.5 py-0.5 text-[10px] transition-colors"
									>
										{`{{${h}}}`}
									</button>
								))}
							</div>
						</div>

						{/* Live Record Preview Stepper */}
						<div className="bg-well/45 border-border-subtle space-y-1.5 rounded border p-2">
							<div className="flex items-center justify-between gap-1.5">
								<div className="flex items-center gap-1">
									<button
										type="button"
										aria-label={tr('Previous record')}
										disabled={curIdx <= 0}
										onClick={() => stepDataMergePreviewIndex(curIdx - 1)}
										className="ds-btn ds-btn-secondary h-6 w-6 justify-center p-0 disabled:opacity-40"
									>
										<ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
									</button>
									<span className="font-mono-num text-ink px-1.5 text-[10.5px] font-semibold">
										{curIdx + 1} / {totalRecords}
									</span>
									<button
										type="button"
										aria-label={tr('Next record')}
										disabled={curIdx >= totalRecords - 1}
										onClick={() => stepDataMergePreviewIndex(curIdx + 1)}
										className="ds-btn ds-btn-secondary h-6 w-6 justify-center p-0 disabled:opacity-40"
									>
										<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
									</button>
								</div>

								<button
									type="button"
									aria-pressed={dm.previewEnabled}
									onClick={() => toggleDataMergePreview(!dm.previewEnabled)}
									className={`flex h-6 items-center gap-1 rounded border px-2 text-[10px] font-medium ${
										dm.previewEnabled
											? 'bg-accent-soft text-accent-ink border-transparent'
											: 'border-border-subtle bg-surface text-ink-muted hover:bg-hover'
									}`}
								>
									<Eye className="h-3 w-3" aria-hidden="true" />
									<span>{tr('Preview')}</span>
								</button>
							</div>

							{curRecord && (
								<div className="border-border-subtle/70 max-h-24 space-y-0.5 overflow-y-auto border-t pt-1.5 text-[10px]">
									{dm.headers.map((h) => (
										<div key={h} className="flex items-baseline gap-2">
											<span className="font-mono-num text-ink-faint w-16 shrink-0 truncate">
												{h}
											</span>
											<span className="text-ink min-w-0 flex-1 truncate">
												{curRecord[h] || '—'}
											</span>
										</div>
									))}
								</div>
							)}
						</div>

						{/* Layout Mode + Output Actions */}
						<div className="space-y-1.5">
							<div
								className="ds-segmented grid w-full grid-cols-3"
								role="group"
								aria-label={tr('Merge layout')}
							>
								{(
									[
										['single-page', '1 / Page'],
										['grid-2x2', '2×2 Grid'],
										['grid-2x4', '2×4 Grid']
									] as const
								).map(([id, label]) => (
									<button
										key={id}
										type="button"
										aria-pressed={layout === id}
										onClick={() => setLayout(id)}
										className="ds-segmented-btn h-6 px-1 text-[10px]"
									>
										{label}
									</button>
								))}
							</div>

							<div className="flex items-center gap-1.5">
								<button
									type="button"
									onClick={() => generateMergedDocumentFromRecords(layout)}
									className="ds-btn ds-btn-primary h-7 flex-1 justify-center gap-1 text-[10.5px]"
								>
									<FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
									<span>{tr('Generate Merged Doc')}</span>
								</button>
								<button
									type="button"
									disabled={exportingPdf}
									onClick={() => void handleBatchExportPdf()}
									className="ds-btn ds-btn-secondary h-7 gap-1 px-2.5 text-[10.5px] disabled:opacity-50"
								>
									<Download className="h-3.5 w-3.5" aria-hidden="true" />
									<span>{exportingPdf ? tr('PDF…') : tr('Batch PDF')}</span>
								</button>
							</div>
						</div>
					</>
				)}
			</div>
		</div>
	)
}
