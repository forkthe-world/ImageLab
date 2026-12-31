// Native PDF Import <dialog>
// --------------------------
// Description: Local-first PDF visual page & embedded image picker powered lazily by pdfjs-dist.
// Supports lazy thumbnail rendering via IntersectionObserver, Shift+Click & print page range input,
// DPI/8192px clamping, PDF page boxes (Crop/Media/Trim/Bleed), White/Transparent backdrop,
// optional editable text layers, embedded XObject image extraction, and encrypted PDF unlock.

import { AlertTriangle, Check, FileText, Image as ImageIcon, Loader2, Lock, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createDocumentFromImages, stripFileExtension } from '../../lib/documentFactory'
import { useT, useTr } from '../../lib/i18n'
import {
	openPdfSession,
	PdfPasswordRequiredError,
	type PdfSessionHandle
} from '../../lib/pdfImportEngine'
import { registerPdfSourceBytes } from '../../lib/pdfSourceCache'
import {
	buildPdfMultiPageDocument,
	buildPdfSinglePageDocument,
	computePdfPagePixelSize,
	formatPdfPageRange,
	MAX_PDF_IMPORT_PAGES,
	parsePdfPageRange,
	ptToMm,
	resolvePdfBoxForKind,
	type PdfBackdropMode,
	type PdfContentMode,
	type PdfCropBoxKind,
	type PdfEmbeddedImageAsset,
	type PdfImportDestination,
	type PdfPageMeta,
	type PdfRenderedPagePayload
} from '../../lib/pdfImportMath'
import { useStudioStore } from '../../store/studioStore'
import { useNativeDialog } from './useNativeDialog'

type ImportTabMode = 'pages' | 'images'

const DPI_PRESETS = [72, 150, 300] as const
const MAX_CONCURRENT_THUMBS = 3

interface ThumbQueueTask {
	pageNum: number
	run: () => Promise<void>
}

interface PageThumbCardProps {
	pageNum: number
	selected: boolean
	thumbUrl?: string
	meta?: PdfPageMeta
	scrollRoot: HTMLDivElement | null
	onVisible: (pageNum: number) => void
	onClick: (pageNum: number, shiftKey: boolean) => void
	onDoubleClick: (pageNum: number) => void
}

function PdfPageThumbCard({
	pageNum,
	selected,
	thumbUrl,
	meta,
	scrollRoot,
	onVisible,
	onClick,
	onDoubleClick
}: PageThumbCardProps) {
	const cardRef = useRef<HTMLButtonElement>(null)

	useEffect(() => {
		const el = cardRef.current
		if (!el || thumbUrl) return
		const io = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting)) {
					onVisible(pageNum)
					io.disconnect()
				}
			},
			{ root: scrollRoot, rootMargin: '240px 0px' }
		)
		io.observe(el)
		return () => io.disconnect()
	}, [onVisible, pageNum, scrollRoot, thumbUrl])

	const dimsLabel = meta ? `${ptToMm(meta.widthPt)}×${ptToMm(meta.heightPt)} mm` : ''

	return (
		<button
			ref={cardRef}
			type="button"
			aria-pressed={selected}
			data-pdf-page-card={pageNum}
			onClick={(e) => onClick(pageNum, e.shiftKey)}
			onDoubleClick={() => onDoubleClick(pageNum)}
			title={`Page ${pageNum} — Click to toggle, Shift+Click for range, Double-click to import`}
			className={`group relative flex flex-col overflow-hidden rounded border p-2 text-left transition-colors ${
				selected
					? 'bg-accent-soft/55 border-border-strong'
					: 'bg-surface border-border-subtle hover:border-border-strong'
			}`}
		>
			<span
				aria-hidden="true"
				className={`absolute top-2.5 left-2.5 z-10 flex h-4.5 w-4.5 items-center justify-center rounded-full border text-[10px] transition-colors ${
					selected
						? 'bg-accent border-transparent text-white shadow-xs'
						: 'bg-surface/90 border-border-strong group-hover:text-ink-faint text-transparent'
				}`}
			>
				<Check className="h-3 w-3" strokeWidth={2.6} />
			</span>

			<div className="bg-well/70 flex h-32 w-full items-center justify-center overflow-hidden rounded-[3px] p-1.5">
				{thumbUrl ? (
					<img
						src={thumbUrl}
						alt={`Page ${pageNum}`}
						loading="lazy"
						className="max-h-full max-w-full rounded-[2px] object-contain shadow-xs"
					/>
				) : (
					<div className="bg-elevated/80 flex h-24 w-18 items-center justify-center rounded-[2px]">
						<Loader2 className="text-ink-faint h-3.5 w-3.5 animate-spin" aria-hidden="true" />
					</div>
				)}
			</div>

			<div className="mt-1.5 flex items-baseline justify-between gap-1 px-0.5">
				<span
					className={`font-mono-num text-[11px] font-semibold ${
						selected ? 'text-accent-ink' : 'text-ink'
					}`}
				>
					p.{pageNum}
				</span>
				{dimsLabel && (
					<span className="font-mono-num text-ink-muted truncate text-[9.5px]">{dimsLabel}</span>
				)}
			</div>
		</button>
	)
}

export function PdfImportDialog() {
	const tr = useTr()
	const t = useT()
	const req = useStudioStore((s) => s.pdfImportRequest)
	const closePdfImport = useStudioStore((s) => s.closePdfImport)
	const addDocument = useStudioStore((s) => s.addDocument)
	const setFlatplanViewOpen = useStudioStore((s) => s.setFlatplanViewOpen)
	const activateDockPanel = useStudioStore((s) => s.activateDockPanel)
	const placeImportedPdfPagesInActiveDoc = useStudioStore((s) => s.placeImportedPdfPagesInActiveDoc)
	const placeImportedPdfImagesInActiveDoc = useStudioStore(
		(s) => s.placeImportedPdfImagesInActiveDoc
	)
	const showToast = useStudioStore((s) => s.showToast)

	const dialogRef = useRef<HTMLDialogElement>(null)
	const gridScrollRef = useRef<HTMLDivElement>(null)
	useNativeDialog(dialogRef, Boolean(req), () => {
		importAbortRef.current?.abort()
		imageScanAbortRef.current?.abort()
		closePdfImport()
	})

	const [session, setSession] = useState<PdfSessionHandle | null>(null)
	const [loadingPdf, setLoadingPdf] = useState(false)
	const [loadError, setLoadError] = useState<string | null>(null)
	const [passwordState, setPasswordState] = useState<{
		required: boolean
		incorrect: boolean
		input: string
	}>({ required: false, incorrect: false, input: '' })

	const [mode, setMode] = useState<ImportTabMode>('pages')
	const [selectedPages, setSelectedPages] = useState<number[]>([])
	const [rangeText, setRangeText] = useState('')
	const [rangeError, setRangeError] = useState<string | null>(null)
	const [lastClickedPage, setLastClickedPage] = useState<number | null>(null)

	const [thumbs, setThumbs] = useState<Record<number, string>>({})
	const [metas, setMetas] = useState<Record<number, PdfPageMeta>>({})

	// Import options
	const [destination, setDestination] = useState<PdfImportDestination>('multi-page')
	const [facingPages, setFacingPages] = useState(false)
	const [openFlatplan, setOpenFlatplan] = useState(false)
	const [dpi, setDpi] = useState(150)
	const [cropBox, setCropBox] = useState<PdfCropBoxKind>('crop')
	const [backdrop, setBackdrop] = useState<PdfBackdropMode>('white')
	const [contentMode, setContentMode] = useState<PdfContentMode>('raster')

	// Embedded images tab state
	const [imagesLoading, setImagesLoading] = useState(false)
	const [imagesScanProgress, setImagesScanProgress] = useState<{ done: number; total: number }>({
		done: 0,
		total: 0
	})
	const [extractedImages, setExtractedImages] = useState<PdfEmbeddedImageAsset[]>([])
	const [imagesScannedKey, setImagesScannedKey] = useState<string | null>(null)
	const [selectedImageIds, setSelectedImageIds] = useState<Set<string>>(new Set())

	// Final import progress
	const [importing, setImporting] = useState(false)
	const [importProgress, setImportProgress] = useState<{
		done: number
		total: number
		label: string
	} | null>(null)

	const importAbortRef = useRef<AbortController | null>(null)
	const imageScanAbortRef = useRef<AbortController | null>(null)
	const unlockedPasswordRef = useRef<string | undefined>(undefined)

	// Bounded concurrent thumbnail queue
	const thumbQueueRef = useRef<ThumbQueueTask[]>([])
	const thumbQueuedPagesRef = useRef<Set<number>>(new Set())
	const thumbActiveCountRef = useRef(0)
	const sessionRef = useRef<PdfSessionHandle | null>(null)
	sessionRef.current = session

	const pumpThumbQueue = useCallback(() => {
		while (
			thumbActiveCountRef.current < MAX_CONCURRENT_THUMBS &&
			thumbQueueRef.current.length > 0
		) {
			const task = thumbQueueRef.current.shift()!
			thumbActiveCountRef.current++
			void task.run().finally(() => {
				thumbActiveCountRef.current--
				pumpThumbQueue()
			})
		}
	}, [])

	const enqueuePageThumb = useCallback(
		(pageNum: number) => {
			if (thumbQueuedPagesRef.current.has(pageNum)) return
			const activeSession = sessionRef.current
			if (!activeSession) return
			thumbQueuedPagesRef.current.add(pageNum)
			thumbQueueRef.current.push({
				pageNum,
				run: async () => {
					if (sessionRef.current !== activeSession) return
					try {
						const [meta, thumbUrl] = await Promise.all([
							activeSession.getPageMeta(pageNum),
							activeSession.renderPageThumbnail(pageNum, 220)
						])
						if (sessionRef.current !== activeSession) return
						setMetas((prev) => (prev[pageNum] ? prev : { ...prev, [pageNum]: meta }))
						setThumbs((prev) => (prev[pageNum] ? prev : { ...prev, [pageNum]: thumbUrl }))
					} catch {
						// Ignore cancelled page preview renders
					}
				}
			})
			pumpThumbQueue()
		},
		[pumpThumbQueue]
	)

	const openWithPassword = useCallback(
		async (bytes: Uint8Array, password?: string, signal?: { cancelled: boolean }) => {
			setLoadingPdf(true)
			setLoadError(null)
			try {
				const handle = await openPdfSession(bytes, password)
				if (signal?.cancelled) {
					void handle.destroy()
					return
				}
				const initialPages = Array.from(
					{ length: Math.min(handle.numPages, MAX_PDF_IMPORT_PAGES) },
					(_, i) => i + 1
				)
				setPasswordState({ required: false, incorrect: false, input: '' })
				unlockedPasswordRef.current = password || undefined
				setSession(handle)
				setSelectedPages(initialPages)
				setRangeText(formatPdfPageRange(initialPages))
				setRangeError(null)
				setLastClickedPage(initialPages[0] ?? null)
				setFacingPages(handle.numPages >= 4)

				// Preload page 1 metadata immediately for accurate DPI / box readout
				const firstMeta = await handle.getPageMeta(1)
				if (!signal?.cancelled) {
					setMetas({ 1: firstMeta })
				}
			} catch (err) {
				if (signal?.cancelled) return
				if (err instanceof PdfPasswordRequiredError) {
					setPasswordState((prev) => ({
						required: true,
						incorrect: err.incorrect,
						input: prev.input
					}))
				} else {
					setLoadError(err instanceof Error ? err.message : 'Unable to read PDF document.')
				}
			} finally {
				if (!signal?.cancelled) setLoadingPdf(false)
			}
		},
		[]
	)

	// Open session whenever pdfImportRequest changes
	useEffect(() => {
		if (!req) return
		const cancelToken = { cancelled: false }
		thumbQueueRef.current = []
		thumbQueuedPagesRef.current.clear()
		thumbActiveCountRef.current = 0
		setSession(null)
		setThumbs({})
		setMetas({})
		setExtractedImages([])
		setImagesScannedKey(null)
		setSelectedImageIds(new Set())
		setMode('pages')
		setDestination(req.defaultDestination)
		setOpenFlatplan(false)
		setCropBox('crop')
		setBackdrop(req.sourceKind === 'ai' ? 'transparent' : 'white')
		setContentMode(req.sourceKind === 'ai' ? 'vectors' : 'raster')
		setDpi(150)
		setPasswordState({ required: false, incorrect: false, input: '' })

		void openWithPassword(req.bytes, undefined, cancelToken)

		return () => {
			cancelToken.cancelled = true
			importAbortRef.current?.abort()
			imageScanAbortRef.current?.abort()
			thumbQueueRef.current = []
			thumbQueuedPagesRef.current.clear()
		}
	}, [openWithPassword, req])

	// Destroy active PDF.js document cleanly whenever session is replaced or unmounted
	useEffect(() => {
		return () => {
			if (session) void session.destroy()
		}
	}, [session])

	const selectedSet = useMemo(() => new Set(selectedPages), [selectedPages])

	const updateSelectedPages = useCallback((next: number[]) => {
		const cleaned = Array.from(new Set(next)).sort((a, b) => a - b)
		setSelectedPages(cleaned)
		setRangeText(formatPdfPageRange(cleaned))
		setRangeError(null)
	}, [])

	const handleTogglePage = useCallback(
		(pageNum: number, shiftKey: boolean) => {
			if (shiftKey && lastClickedPage !== null) {
				const lo = Math.min(lastClickedPage, pageNum)
				const hi = Math.max(lastClickedPage, pageNum)
				const next = new Set(selectedPages)
				for (let p = lo; p <= hi; p++) next.add(p)
				updateSelectedPages(Array.from(next))
			} else {
				const next = new Set(selectedPages)
				if (next.has(pageNum)) next.delete(pageNum)
				else next.add(pageNum)
				updateSelectedPages(Array.from(next))
			}
			setLastClickedPage(pageNum)
		},
		[lastClickedPage, selectedPages, updateSelectedPages]
	)

	const handleRangeInputChange = (val: string) => {
		setRangeText(val)
		if (!session) return
		if (!val.trim()) {
			setSelectedPages([])
			setRangeError(null)
			return
		}
		const parsed = parsePdfPageRange(val, session.numPages)
		if (parsed.error) {
			setRangeError(parsed.error)
			return
		}
		setRangeError(null)
		setSelectedPages(parsed.pages)
	}

	const scanEmbeddedImages = useCallback(
		async (pageNums: readonly number[], scopeKey: string) => {
			if (!session || pageNums.length === 0) return
			imageScanAbortRef.current?.abort()
			const ac = new AbortController()
			imageScanAbortRef.current = ac
			setImagesLoading(true)
			setImagesScanProgress({ done: 0, total: pageNums.length })
			try {
				const found = await session.extractEmbeddedImages(
					pageNums,
					(done, total) => {
						if (!ac.signal.aborted) setImagesScanProgress({ done, total })
					},
					ac.signal
				)
				if (ac.signal.aborted) return
				setExtractedImages(found)
				setSelectedImageIds(new Set(found.map((img) => img.id)))
				setImagesScannedKey(scopeKey)
			} catch {
				if (!ac.signal.aborted) {
					showToast('Failed to scan embedded PDF images', 'error')
				}
			} finally {
				if (!ac.signal.aborted) setImagesLoading(false)
			}
		},
		[session, showToast]
	)

	// Automatically scan embedded images when user switches to Images tab
	useEffect(() => {
		if (mode !== 'images' || !session) return
		const pagesToScan =
			selectedPages.length > 0
				? selectedPages
				: Array.from({ length: session.numPages }, (_, i) => i + 1)
		const scopeKey = `${session.numPages}:${pagesToScan.join(',')}`
		if (imagesScannedKey === scopeKey) return
		void scanEmbeddedImages(pagesToScan, scopeKey)
	}, [imagesScannedKey, mode, scanEmbeddedImages, selectedPages, session])

	// Ensure destination is valid for Images tab (multi-page spreads apply to PDF pages)
	useEffect(() => {
		if (mode === 'images' && destination === 'multi-page') {
			setDestination(
				req?.defaultDestination === 'current-layers' ? 'current-layers' : 'separate-tabs'
			)
		}
	}, [destination, mode, req?.defaultDestination])

	const previewMeta = useMemo(() => {
		const firstPage = selectedPages[0] ?? 1
		return metas[firstPage] ?? metas[1] ?? null
	}, [metas, selectedPages])

	const outputSizeEstimate = useMemo(() => {
		if (!previewMeta) return null
		const box = resolvePdfBoxForKind(previewMeta, cropBox)
		const isRot90 = ((previewMeta.rotation % 180) + 180) % 180 === 90
		const wPt = Math.max(1, box[2] - box[0])
		const hPt = Math.max(1, box[3] - box[1])
		return computePdfPagePixelSize(isRot90 ? hPt : wPt, isRot90 ? wPt : hPt, dpi)
	}, [cropBox, dpi, previewMeta])

	const runPageImport = useCallback(
		async (pagesOverride?: number[]) => {
			if (!session || !req || importing) return
			const targetPages = (pagesOverride ?? selectedPages).slice(0, MAX_PDF_IMPORT_PAGES)
			if (targetPages.length === 0) return

			const ac = new AbortController()
			importAbortRef.current = ac
			setImporting(true)
			setImportProgress({
				done: 0,
				total: targetPages.length,
				label: `Rendering page ${targetPages[0]} / ${targetPages.length}…`
			})

			try {
				const sourceId = registerPdfSourceBytes(req.name, req.bytes, unlockedPasswordRef.current)
				const rendered: PdfRenderedPagePayload[] = []
				for (let i = 0; i < targetPages.length; i++) {
					if (ac.signal.aborted) return
					const pNum = targetPages[i]!
					setImportProgress({
						done: i,
						total: targetPages.length,
						label: `Rendering page ${pNum} (${i + 1}/${targetPages.length})…`
					})
					const payload = await session.renderPageForImport(pNum, {
						dpi,
						cropBox,
						backdrop,
						contentMode
					})
					if (ac.signal.aborted) return
					payload.pdfSource = {
						sourceId,
						fileName: req.name,
						pageNumber: pNum,
						dpi: payload.dpi,
						cropBox,
						backdrop
					}
					rendered.push(payload)
				}

				setImportProgress({
					done: targetPages.length,
					total: targetPages.length,
					label: 'Building document…'
				})

				const dest: PdfImportDestination =
					pagesOverride && pagesOverride.length === 1 && destination === 'multi-page'
						? 'separate-tabs'
						: destination

				if (dest === 'current-layers') {
					placeImportedPdfPagesInActiveDoc(req.name, rendered)
					showToast(
						`Placed ${rendered.length} PDF page${rendered.length > 1 ? 's' : ''} as layers`,
						'success'
					)
				} else if (dest === 'separate-tabs' || rendered.length === 1) {
					for (const page of rendered) {
						addDocument(
							buildPdfSinglePageDocument(req.name, page, {
								backdrop,
								includePageSuffix: rendered.length > 1 || session.numPages > 1
							})
						)
					}
					showToast(
						`Imported ${rendered.length} PDF page${rendered.length > 1 ? 's' : ''}`,
						'success'
					)
				} else {
					const multiDoc = buildPdfMultiPageDocument(req.name, rendered, {
						backdrop,
						facingPages
					})
					addDocument(multiDoc)
					activateDockPanel('pages')
					if (openFlatplan) setFlatplanViewOpen(true)
					showToast(
						`Imported ${rendered.length}-page PDF${facingPages ? ' (Facing Spreads)' : ''}`,
						'success'
					)
				}

				dialogRef.current?.close()
			} catch (err) {
				if (!ac.signal.aborted) {
					showToast(err instanceof Error ? err.message : 'PDF import failed', 'error')
				}
			} finally {
				setImporting(false)
				setImportProgress(null)
			}
		},
		[
			activateDockPanel,
			addDocument,
			backdrop,
			contentMode,
			cropBox,
			destination,
			dpi,
			facingPages,
			importing,
			openFlatplan,
			placeImportedPdfPagesInActiveDoc,
			req,
			selectedPages,
			session,
			setFlatplanViewOpen,
			showToast
		]
	)

	const runImagesImport = useCallback(() => {
		if (!req || importing) return
		const chosen = extractedImages.filter((img) => selectedImageIds.has(img.id))
		if (chosen.length === 0) return

		if (destination === 'current-layers') {
			placeImportedPdfImagesInActiveDoc(req.name, chosen)
			showToast(
				`Placed ${chosen.length} extracted PDF image${chosen.length > 1 ? 's' : ''}`,
				'success'
			)
		} else {
			const base = stripFileExtension(req.name)
			for (const img of chosen) {
				addDocument(
					createDocumentFromImages(
						[
							{
								name: `${base} — ${img.label}`,
								srcDataUrl: img.srcDataUrl,
								width: img.width,
								height: img.height
							}
						],
						{
							docName: `${base} · ${img.label}`,
							backgroundColor: 'transparent'
						}
					)
				)
			}
			showToast(
				`Opened ${chosen.length} extracted PDF image${chosen.length > 1 ? 's' : ''}`,
				'success'
			)
		}
		dialogRef.current?.close()
	}, [
		addDocument,
		destination,
		extractedImages,
		importing,
		placeImportedPdfImagesInActiveDoc,
		req,
		selectedImageIds,
		showToast
	])

	const handleCancel = () => {
		if (importing) {
			importAbortRef.current?.abort()
			setImporting(false)
			setImportProgress(null)
			return
		}
		imageScanAbortRef.current?.abort()
		dialogRef.current?.close()
	}

	const selectedCount = mode === 'pages' ? selectedPages.length : selectedImageIds.size
	const canImport = Boolean(session) && !loadingPdf && !importing && selectedCount > 0

	const isAiSource = req?.sourceKind === 'ai'
	const unitSingular = isAiSource ? 'Artboard' : 'Page'
	const unitPlural = isAiSource ? 'Artboards' : 'Pages'
	const primaryCtaLabel =
		mode === 'pages'
			? selectedPages.length === 1
				? `Import ${unitSingular} ${selectedPages[0]}`
				: `Import ${selectedPages.length} ${unitPlural}`
			: selectedImageIds.size === 1
				? 'Import 1 Image'
				: `Import ${selectedImageIds.size} Images`

	const totalPages = session?.numPages ?? 0
	const pageNumbers = useMemo(
		() => Array.from({ length: totalPages }, (_, i) => i + 1),
		[totalPages]
	)

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="pdf-import-title"
			className="ds-dialog-shell w-[880px]"
		>
			{/* Header */}
			<div className="border-border-subtle flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2.5">
				<div className="flex min-w-0 items-center gap-2.5">
					<FileText className="text-accent-ink h-4 w-4 shrink-0" aria-hidden="true" />
					<h1 id="pdf-import-title" className="truncate text-[13.5px] font-semibold tracking-tight">
						{req?.name ?? t('pdfImportTitle')}
					</h1>
					{session && (
						<span className="ds-badge font-mono-num shrink-0 text-[10.5px]">
							{session.numPages}{' '}
							{isAiSource
								? session.numPages === 1
									? tr('artboard')
									: tr('artboards')
								: session.numPages === 1
									? 'page'
									: tr('pages')}
						</span>
					)}
					{session && session.ocgLayerNames.length > 0 && (
						<span
							className="ds-badge font-mono-num text-accent-ink hidden shrink-0 text-[10.5px] sm:inline-flex"
							title={session.ocgLayerNames.join(', ')}
						>
							{session.ocgLayerNames.length} {tr('layers')}
						</span>
					)}
				</div>

				<div className="flex shrink-0 items-center gap-2">
					{session && (
						<div role="tablist" aria-label={tr('PDF import source')} className="ds-segmented">
							<button
								type="button"
								role="tab"
								aria-selected={mode === 'pages'}
								aria-pressed={mode === 'pages'}
								onClick={() => setMode('pages')}
								className="ds-segmented-btn gap-1 px-2.5 text-[11px]"
							>
								<FileText className="h-3 w-3" aria-hidden="true" />
								<span>{t('pdfImportPagesTab')}</span>
							</button>
							<button
								type="button"
								role="tab"
								aria-selected={mode === 'images'}
								aria-pressed={mode === 'images'}
								onClick={() => setMode('images')}
								className="ds-segmented-btn gap-1 px-2.5 text-[11px]"
							>
								<ImageIcon className="h-3 w-3" aria-hidden="true" />
								<span>{t('pdfImportImagesTab')}</span>
							</button>
						</div>
					)}
					<button
						type="button"
						aria-label={t('close')}
						onClick={handleCancel}
						className="hover:bg-hover rounded p-1"
					>
						<X className="h-4 w-4" aria-hidden="true" />
					</button>
				</div>
			</div>

			{/* Body */}
			{loadingPdf ? (
				<div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2.5 p-8 text-xs">
					<Loader2 className="text-accent h-5 w-5 animate-spin" aria-hidden="true" />
					<span className="text-ink-muted">{t('pdfLoading')}</span>
				</div>
			) : passwordState.required ? (
				<form
					onSubmit={(e) => {
						e.preventDefault()
						if (req) void openWithPassword(req.bytes, passwordState.input)
					}}
					className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-xs"
				>
					<div className="bg-panel border-border-subtle flex w-full max-w-xs flex-col gap-3 rounded border p-4">
						<div className="flex items-center gap-2 font-semibold">
							<Lock className="text-accent-ink h-4 w-4 shrink-0" aria-hidden="true" />
							<span>{t('pdfPasswordTitle')}</span>
						</div>
						<input
							id="pdf-unlock-password"
							name="pdfPassword"
							type="password"
							autoFocus
							placeholder={t('pdfPasswordPlaceholder')}
							value={passwordState.input}
							onChange={(e) =>
								setPasswordState((prev) => ({
									...prev,
									input: e.target.value,
									incorrect: false
								}))
							}
							className="bg-surface border-border-strong w-full rounded border px-2.5 py-1.5 text-xs"
						/>
						{passwordState.incorrect && (
							<p className="text-danger text-[11px]">{t('pdfPasswordIncorrect')}</p>
						)}
						<button
							type="submit"
							className="ds-btn ds-btn-primary h-8 w-full justify-center text-xs"
						>
							{t('pdfUnlockAction')}
						</button>
					</div>
				</form>
			) : loadError ? (
				<div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-xs">
					<p className="text-danger max-w-md text-center font-medium">{loadError}</p>
					<button
						type="button"
						onClick={handleCancel}
						className="ds-btn ds-btn-secondary h-7 px-3 text-xs"
					>
						{t('close')}
					</button>
				</div>
			) : (
				<div className="flex min-h-0 flex-1 flex-col overflow-hidden sm:flex-row">
					{/* Left Visual Picker Pane */}
					<div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
						{mode === 'pages' ? (
							<>
								<div className="bg-panel/60 border-border-subtle flex shrink-0 flex-wrap items-center gap-1.5 border-b px-3 py-2 text-xs">
									<input
										id="pdf-page-range-input"
										name="pdfPageRange"
										type="text"
										aria-label={t('pdfRangeLabel')}
										placeholder="1, 3-5, 8-12"
										value={rangeText}
										onChange={(e) => handleRangeInputChange(e.target.value)}
										className="font-mono-num bg-surface border-border-strong h-6.5 w-44 rounded border px-2 text-[11.5px]"
									/>
									<div className="flex items-center gap-0.5">
										<button
											type="button"
											onClick={() =>
												updateSelectedPages(
													Array.from(
														{ length: Math.min(totalPages, MAX_PDF_IMPORT_PAGES) },
														(_, i) => i + 1
													)
												)
											}
											className="ds-btn ds-btn-ghost h-6 px-2 text-[11px]"
										>
											{t('pdfSelectAll')}
										</button>
										<button
											type="button"
											onClick={() => updateSelectedPages([])}
											className="ds-btn ds-btn-ghost h-6 px-2 text-[11px]"
										>
											{t('pdfSelectNone')}
										</button>
										<button
											type="button"
											onClick={() => updateSelectedPages(pageNumbers.filter((p) => p % 2 === 1))}
											className="ds-btn ds-btn-ghost h-6 px-2 text-[11px]"
										>
											{t('pdfSelectOdd')}
										</button>
										<button
											type="button"
											onClick={() => updateSelectedPages(pageNumbers.filter((p) => p % 2 === 0))}
											className="ds-btn ds-btn-ghost h-6 px-2 text-[11px]"
										>
											{t('pdfSelectEven')}
										</button>
									</div>
									<span className="font-mono-num text-ink-muted ml-auto text-[11px]">
										{selectedPages.length} / {totalPages}
									</span>
									{rangeError && (
										<span className="text-danger w-full text-[10.5px]">{rangeError}</span>
									)}
								</div>

								{session?.isIllustratorStub && (
									<div className="bg-accent-soft/80 border-border-subtle text-accent-ink flex shrink-0 items-center gap-2 border-b px-3 py-1.5 text-[11px]">
										<AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
										<span>{t('aiNoPdfCompatWarning')}</span>
									</div>
								)}
								<div ref={gridScrollRef} className="bg-well/45 min-h-0 flex-1 overflow-y-auto p-3">
									<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
										{pageNumbers.map((pageNum) => (
											<PdfPageThumbCard
												key={pageNum}
												pageNum={pageNum}
												selected={selectedSet.has(pageNum)}
												thumbUrl={thumbs[pageNum]}
												meta={metas[pageNum]}
												scrollRoot={gridScrollRef.current}
												onVisible={enqueuePageThumb}
												onClick={handleTogglePage}
												onDoubleClick={(p) => void runPageImport([p])}
											/>
										))}
									</div>
								</div>
							</>
						) : (
							<>
								<div className="bg-panel/60 border-border-subtle flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2 text-xs">
									<div className="flex items-center gap-2">
										{imagesLoading ? (
											<>
												<Loader2 className="text-accent h-3.5 w-3.5 animate-spin" />
												<span className="font-mono-num text-ink-muted text-[11px]">
													{tr('Scanning p.')}
													{imagesScanProgress.done}/{imagesScanProgress.total}…
												</span>
												<button
													type="button"
													onClick={() => {
														imageScanAbortRef.current?.abort()
														setImagesLoading(false)
													}}
													className="ds-btn ds-btn-ghost h-6 px-2 text-[11px]"
												>
													{tr('Stop')}
												</button>
											</>
										) : (
											<>
												<span className="font-mono-num text-ink-muted text-[11px]">
													{extractedImages.length}{' '}
													{extractedImages.length === 1 ? tr('image') : tr('images')}
												</span>
												{selectedPages.length > 0 && selectedPages.length < totalPages && (
													<button
														type="button"
														onClick={() => {
															const allPages = Array.from({ length: totalPages }, (_, i) => i + 1)
															void scanEmbeddedImages(allPages, `${totalPages}:all`)
														}}
														className="ds-btn ds-btn-ghost h-6 px-2 text-[11px]"
													>
														{tr('Scan all pages')}
													</button>
												)}
											</>
										)}
									</div>
									<div className="flex items-center gap-0.5">
										<button
											type="button"
											onClick={() =>
												setSelectedImageIds(new Set(extractedImages.map((img) => img.id)))
											}
											className="ds-btn ds-btn-ghost h-6 px-2 text-[11px]"
										>
											{t('pdfSelectAll')}
										</button>
										<button
											type="button"
											onClick={() => setSelectedImageIds(new Set())}
											className="ds-btn ds-btn-ghost h-6 px-2 text-[11px]"
										>
											{t('pdfSelectNone')}
										</button>
									</div>
								</div>

								<div className="bg-well/45 min-h-0 flex-1 overflow-y-auto p-3">
									{!imagesLoading && extractedImages.length === 0 ? (
										<div className="text-ink-muted flex h-full items-center justify-center text-xs">
											{t('pdfNoEmbeddedImages')}
										</div>
									) : (
										<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
											{extractedImages.map((img) => {
												const active = selectedImageIds.has(img.id)
												return (
													<button
														key={img.id}
														type="button"
														aria-pressed={active}
														data-pdf-image-card={img.id}
														onClick={() => {
															setSelectedImageIds((prev) => {
																const next = new Set(prev)
																if (next.has(img.id)) next.delete(img.id)
																else next.add(img.id)
																return next
															})
														}}
														className={`group relative flex flex-col overflow-hidden rounded border p-2 text-left transition-colors ${
															active
																? 'bg-accent-soft/55 border-border-strong'
																: 'bg-surface border-border-subtle hover:border-border-strong'
														}`}
													>
														<span
															aria-hidden="true"
															className={`absolute top-2.5 left-2.5 z-10 flex h-4.5 w-4.5 items-center justify-center rounded-full border text-[10px] ${
																active
																	? 'bg-accent border-transparent text-white shadow-xs'
																	: 'bg-surface/90 border-border-strong text-transparent'
															}`}
														>
															<Check className="h-3 w-3" strokeWidth={2.6} />
														</span>
														<div className="checker-bg flex h-28 w-full items-center justify-center overflow-hidden rounded-[3px] p-1">
															<img
																src={img.srcDataUrl}
																alt={img.label}
																className="max-h-full max-w-full object-contain"
															/>
														</div>
														<div className="mt-1.5 flex items-baseline justify-between gap-1 px-0.5">
															<span className="truncate text-[11px] font-medium">
																p.{img.pageNumber}
															</span>
															<span className="font-mono-num text-ink-muted shrink-0 text-[10px]">
																{img.width}×{img.height}
															</span>
														</div>
													</button>
												)
											})}
										</div>
									)}
								</div>
							</>
						)}
					</div>

					{/* Right Compact Options Sidebar */}
					<aside className="bg-panel border-border-subtle flex w-full shrink-0 flex-col gap-3 overflow-y-auto border-t p-3 text-xs sm:w-[258px] sm:border-t-0 sm:border-l">
						<label htmlFor="pdf-destination" className="block space-y-1">
							<span className="text-ink-muted text-[11px] font-medium">{t('pdfOpenAsLabel')}</span>
							<select
								id="pdf-destination"
								name="pdfDestination"
								value={destination}
								onChange={(e) => setDestination(e.target.value as PdfImportDestination)}
								className="ds-select bg-surface border-border-strong w-full rounded border px-2 py-1 text-xs"
							>
								{mode === 'pages' && <option value="multi-page">{t('pdfDestMultiPage')}</option>}
								<option value="separate-tabs">{t('pdfDestSeparateTabs')}</option>
								<option value="current-layers">{t('pdfDestCurrentLayers')}</option>
							</select>
						</label>

						{mode === 'pages' && destination === 'multi-page' && selectedPages.length >= 2 && (
							<div className="space-y-2">
								<span className="text-ink-muted block text-[11px] font-medium">
									{t('pdfLayoutLabel')}
								</span>
								<div
									role="group"
									aria-label={tr('Page layout')}
									className="ds-segmented grid w-full grid-cols-2"
								>
									<button
										type="button"
										aria-pressed={!facingPages}
										onClick={() => setFacingPages(false)}
										className="ds-segmented-btn justify-center text-[11px]"
									>
										{t('pdfLayoutSingle')}
									</button>
									<button
										type="button"
										aria-pressed={facingPages}
										onClick={() => setFacingPages(true)}
										className="ds-segmented-btn justify-center text-[11px]"
									>
										{t('pdfLayoutSpreads')}
									</button>
								</div>
								<label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
									<input
										id="pdf-open-flatplan"
										type="checkbox"
										checked={openFlatplan}
										onChange={(e) => setOpenFlatplan(e.target.checked)}
										className="accent-accent h-3.5 w-3.5 rounded"
									/>
									<span>{t('pdfOpenFlatplan')}</span>
								</label>
							</div>
						)}

						{mode === 'pages' && (
							<>
								<div className="space-y-1.5">
									<div className="flex items-center justify-between">
										<span className="text-ink-muted text-[11px] font-medium">
											{t('resolutionPpi')}
										</span>
										<div className="flex items-center gap-0.5">
											{DPI_PRESETS.map((preset) => (
												<button
													key={preset}
													type="button"
													onClick={() => setDpi(preset)}
													className={`rounded px-1.5 py-0.5 text-[10.5px] ${
														dpi === preset
															? 'bg-accent-soft text-accent-ink font-semibold'
															: 'text-ink-muted hover:bg-hover'
													}`}
												>
													{preset}
												</button>
											))}
										</div>
									</div>
									<div className="flex items-center gap-1.5">
										<input
											id="pdf-import-dpi"
											name="pdfDpi"
											type="number"
											aria-label={tr('Import resolution DPI')}
											min={36}
											max={600}
											value={dpi}
											onChange={(e) =>
												setDpi(
													Math.max(36, Math.min(600, Math.round(Number(e.target.value) || 150)))
												)
											}
											className="font-mono-num bg-surface border-border-strong w-full rounded border px-2 py-1 text-xs"
										/>
										<span className="text-ink-faint shrink-0 text-[10.5px]">DPI</span>
									</div>
									{outputSizeEstimate && (
										<div className="font-mono-num text-ink-muted flex items-center justify-between text-[10.5px]">
											<span>
												{outputSizeEstimate.width} × {outputSizeEstimate.height} px
											</span>
											{outputSizeEstimate.clamped && (
												<span
													className="text-accent-ink"
													title={tr('Clamped to 8192px GPU texture ceiling')}
												>
													cap {outputSizeEstimate.effectiveDpi} dpi
												</span>
											)}
										</div>
									)}
								</div>

								<label htmlFor="pdf-crop-box" className="block space-y-1">
									<div className="flex items-center justify-between">
										<span className="text-ink-muted text-[11px] font-medium">
											{t('pdfCropToLabel')}
										</span>
										{previewMeta?.bleedMm && (
											<span className="font-mono-num text-accent-ink text-[10px]">
												{tr('Bleed')} {previewMeta.bleedMm.outside} mm
											</span>
										)}
									</div>
									<select
										id="pdf-crop-box"
										name="pdfCropBox"
										value={cropBox}
										onChange={(e) => setCropBox(e.target.value as PdfCropBoxKind)}
										className="ds-select bg-surface border-border-strong w-full rounded border px-2 py-1 text-xs"
									>
										<option value="crop">{tr('CropBox')}</option>
										<option value="media">{tr('MediaBox')}</option>
										<option value="trim">
											{tr('TrimBox')}
											{previewMeta?.hasTrimBox ? ' ✓' : ''}
										</option>
										<option value="bleed">
											{tr('BleedBox')}
											{previewMeta?.hasBleedBox ? ' ✓' : ''}
										</option>
									</select>
								</label>

								<div className="space-y-1">
									<span className="text-ink-muted block text-[11px] font-medium">
										{t('pdfBackdropLabel')}
									</span>
									<div
										role="group"
										aria-label={tr('PDF paper backdrop')}
										className="ds-segmented grid w-full grid-cols-2"
									>
										<button
											type="button"
											aria-pressed={backdrop === 'white'}
											onClick={() => setBackdrop('white')}
											className="ds-segmented-btn justify-center text-[11px]"
										>
											{t('pdfBackdropWhite')}
										</button>
										<button
											type="button"
											aria-pressed={backdrop === 'transparent'}
											onClick={() => setBackdrop('transparent')}
											className="ds-segmented-btn justify-center text-[11px]"
										>
											{t('pdfBackdropTransparent')}
										</button>
									</div>
								</div>

								<label htmlFor="pdf-content-mode" className="block space-y-1">
									<span className="text-ink-muted text-[11px] font-medium">
										{t('pdfContentLabel')}
									</span>
									<select
										id="pdf-content-mode"
										name="pdfContentMode"
										value={contentMode}
										onChange={(e) => setContentMode(e.target.value as PdfContentMode)}
										className="ds-select bg-surface border-border-strong w-full rounded border px-2 py-1 text-xs"
									>
										<option value="vectors">{t('pdfContentVectors')}</option>
										<option value="raster">{t('pdfContentRaster')}</option>
										<option value="raster-and-text">{t('pdfContentRasterText')}</option>
									</select>
								</label>
							</>
						)}
					</aside>
				</div>
			)}

			{/* Footer */}
			<div className="border-border-subtle bg-surface flex shrink-0 items-center justify-between gap-3 border-t px-4 py-2.5 text-xs">
				<div className="min-w-0 flex-1">
					{importing && importProgress ? (
						<div className="flex items-center gap-2.5">
							<Loader2 className="text-accent h-3.5 w-3.5 shrink-0 animate-spin" />
							<div className="min-w-0 flex-1 space-y-1">
								<div className="text-ink truncate text-[11px] font-medium">
									{importProgress.label}
								</div>
								<div className="bg-well h-1.5 w-full overflow-hidden rounded-full">
									<div
										className="bg-accent h-full transition-all duration-150"
										style={{
											width: `${Math.round(
												(importProgress.done / Math.max(1, importProgress.total)) * 100
											)}%`
										}}
									/>
								</div>
							</div>
						</div>
					) : (
						<span className="font-mono-num text-ink-muted text-[11px]">
							{mode === 'pages'
								? `${selectedPages.length} / ${totalPages} · ${
										contentMode === 'vectors'
											? 'Editable Vectors'
											: `${dpi} DPI${contentMode === 'raster-and-text' ? ' · +Text' : ''}`
									}`
								: `${selectedImageIds.size} / ${extractedImages.length} images`}
						</span>
					)}
				</div>

				<div className="flex shrink-0 items-center gap-2">
					<button
						type="button"
						onClick={handleCancel}
						className="ds-btn ds-btn-secondary h-7.5 px-3 text-xs"
					>
						{t('cancel')}
					</button>
					<button
						type="button"
						disabled={!canImport}
						onClick={() => (mode === 'pages' ? void runPageImport() : runImagesImport())}
						className="ds-btn ds-btn-primary h-7.5 px-3.5 text-xs"
					>
						{primaryCtaLabel}
					</button>
				</div>
			</div>
		</dialog>
	)
}
