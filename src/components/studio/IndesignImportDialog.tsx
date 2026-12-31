// Native Adobe InDesign (.idml / .indd) Import <dialog>
// -----------------------------------------------------
// Description: Local-first InDesign import modal supporting full native `.idml` editorial
// packages (with 1-click `Links/` folder auto-relink in Browser & Tauri) and `.indd` binary
// XMP/preview inspection (metadata, brand swatches, fonts, embedded JPEG preview, and matching
// multi-page layout creation). Zero external dependencies, zero gratuitous prose.

import {
	AlertTriangle,
	BookOpen,
	Check,
	FolderOpen,
	Image as ImageIcon,
	LayoutGrid,
	Link2,
	Loader2,
	X
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { bytesToDataUrl } from '../../lib/container'
import { createDocumentFromImages, stripFileExtension } from '../../lib/documentFactory'
import {
	parseIdmlPackage,
	relinkIdmlImagesFromFiles,
	type IdmlImportPreviewResult,
	type RelinkFileSource
} from '../../lib/editorial/idmlImporter'
import {
	buildBlankDocFromInddXmp,
	inspectInddBinary,
	type InddXmpSummary
} from '../../lib/editorial/inddXmpInspector'
import { useT, useTr } from '../../lib/i18n'
import { fileToDataUrl, measureImageDataUrl } from '../../lib/localFiles'
import {
	isTauriRuntime,
	pickShootFolderNative,
	readNativeFileBinary,
	scanShootFolderNative
} from '../../lib/platform'
import { useStudioStore } from '../../store/studioStore'
import { useNativeDialog } from './useNativeDialog'

const DPI_PRESETS = [150, 300] as const
const RELINK_IMAGE_RE = /\.(png|jpe?g|webp|avif|gif|bmp|svg|jfif)$/i

interface DirPickerWindow extends Window {
	showDirectoryPicker?: (opts?: { mode?: 'read' }) => Promise<FileSystemDirectoryHandle>
}

type DirHandleWithValues = FileSystemDirectoryHandle & {
	values?: () => AsyncIterable<FileSystemHandle>
}

export function IndesignImportDialog() {
	const tr = useTr()
	const t = useT()
	const req = useStudioStore((s) => s.indesignImportRequest)
	const closeIndesignImport = useStudioStore((s) => s.closeIndesignImport)
	const addDocument = useStudioStore((s) => s.addDocument)
	const activateDockPanel = useStudioStore((s) => s.activateDockPanel)
	const setFlatplanViewOpen = useStudioStore((s) => s.setFlatplanViewOpen)
	const showToast = useStudioStore((s) => s.showToast)

	const dialogRef = useRef<HTMLDialogElement>(null)
	const folderInputRef = useRef<HTMLInputElement>(null)
	const filesInputRef = useRef<HTMLInputElement>(null)

	useNativeDialog(dialogRef, Boolean(req), closeIndesignImport)

	const [dpi, setDpi] = useState<number>(150)
	const [openFlatplan, setOpenFlatplan] = useState(false)
	const [relinkSources, setRelinkSources] = useState<RelinkFileSource[]>([])
	const [relinking, setRelinking] = useState(false)
	const [openingPreview, setOpeningPreview] = useState(false)

	useEffect(() => {
		setRelinkSources([])
		setRelinking(false)
		setOpenFlatplan(false)
		setDpi(150)
	}, [req])

	const idmlParsed = useMemo<{
		result: IdmlImportPreviewResult | null
		error: string | null
	}>(() => {
		if (!req || req.kind !== 'idml') return { result: null, error: null }
		try {
			const parsed = parseIdmlPackage(req.bytes, req.name, { dpi })
			if (relinkSources.length > 0 && parsed.missingLinks.length > 0) {
				const relinked = relinkIdmlImagesFromFiles(
					parsed.document,
					parsed.missingLinks,
					relinkSources
				)
				return {
					result: {
						...parsed,
						document: relinked.document,
						missingLinks: relinked.missingLinks
					},
					error: null
				}
			}
			return { result: parsed, error: null }
		} catch (err) {
			return {
				result: null,
				error: err instanceof Error ? err.message : 'Failed to parse IDML package'
			}
		}
	}, [dpi, relinkSources, req])

	const inddSummary = useMemo<InddXmpSummary | null>(() => {
		if (!req || req.kind !== 'indd') return null
		return inspectInddBinary(req.bytes, req.name)
	}, [req])

	const missingTargetNames = useMemo(() => {
		const exact = new Set<string>()
		const stems = new Set<string>()
		for (const link of idmlParsed.result?.missingLinks ?? []) {
			const base = link.fileName.trim().toLowerCase()
			if (!base) continue
			exact.add(base)
			stems.add(stripFileExtension(base).toLowerCase())
		}
		return { exact, stems }
	}, [idmlParsed.result])

	const matchesAnyMissing = useCallback(
		(fileName: string): boolean => {
			const base = fileName.replace(/\\/g, '/').split('/').pop()?.trim().toLowerCase() ?? ''
			if (!base || !RELINK_IMAGE_RE.test(base)) return false
			if (missingTargetNames.exact.size === 0) return true
			return (
				missingTargetNames.exact.has(base) ||
				missingTargetNames.stems.has(stripFileExtension(base).toLowerCase())
			)
		},
		[missingTargetNames]
	)

	const ingestRelinkFiles = useCallback(
		async (picked: readonly File[]) => {
			if (picked.length === 0) return
			setRelinking(true)
			try {
				const added: RelinkFileSource[] = []
				for (const f of picked) {
					if (!matchesAnyMissing(f.name)) continue
					const dataUrl = await fileToDataUrl(f)
					added.push({ name: f.name, dataUrl })
				}
				if (added.length > 0) {
					setRelinkSources((prev) => [...prev, ...added])
					showToast(
						`Linked ${added.length} asset${added.length > 1 ? 's' : ''} from folder`,
						'success'
					)
				} else {
					showToast(t('indesignNoMatchingLinks'), 'info')
				}
			} catch (err) {
				showToast(err instanceof Error ? err.message : 'Failed to relink assets', 'error')
			} finally {
				setRelinking(false)
			}
		},
		[matchesAnyMissing, showToast, t]
	)

	const handleRelinkFolder = useCallback(async () => {
		if (isTauriRuntime()) {
			setRelinking(true)
			try {
				const folder = await pickShootFolderNative()
				if (!folder) {
					setRelinking(false)
					return
				}
				const scan = await scanShootFolderNative(folder.path)
				const added: RelinkFileSource[] = []
				for (const entry of scan.photos) {
					if (!matchesAnyMissing(entry.name)) continue
					const bytes = await readNativeFileBinary(entry.path)
					added.push({
						name: entry.name,
						dataUrl: bytesToDataUrl(bytes, entry.mime || 'image/png')
					})
				}
				if (added.length > 0) {
					setRelinkSources((prev) => [...prev, ...added])
					showToast(
						`Linked ${added.length} asset${added.length > 1 ? 's' : ''} from ${folder.name}`,
						'success'
					)
				} else {
					showToast(t('indesignNoMatchingLinks'), 'info')
				}
			} catch (err) {
				showToast(err instanceof Error ? err.message : 'Failed to scan folder', 'error')
			} finally {
				setRelinking(false)
			}
			return
		}

		const w = typeof window !== 'undefined' ? (window as DirPickerWindow) : null
		if (w && typeof w.showDirectoryPicker === 'function') {
			setRelinking(true)
			try {
				const dir = (await w.showDirectoryPicker({ mode: 'read' })) as DirHandleWithValues
				const matchedFiles: File[] = []
				const walk = async (handle: DirHandleWithValues, depth: number) => {
					if (depth > 3 || typeof handle.values !== 'function') return
					for await (const child of handle.values()) {
						if (child.kind === 'file') {
							if (matchesAnyMissing(child.name)) {
								matchedFiles.push(await (child as FileSystemFileHandle).getFile())
							}
						} else if (child.kind === 'directory' && depth < 3) {
							await walk(child as DirHandleWithValues, depth + 1)
						}
					}
				}
				await walk(dir, 0)
				await ingestRelinkFiles(matchedFiles)
				return
			} catch (err) {
				setRelinking(false)
				if ((err as { name?: string })?.name === 'AbortError') return
				// Fall through to input[webkitdirectory]
			}
		}

		folderInputRef.current?.click()
	}, [ingestRelinkFiles, matchesAnyMissing, showToast, t])

	const handleImportIdml = () => {
		const res = idmlParsed.result
		if (!res || !req) return
		addDocument(res.document)
		activateDockPanel('pages', { expandIfIcons: true, unhideColumn: true })
		if (openFlatplan) setFlatplanViewOpen(true)
		showToast(
			`Imported ${req.name} (${res.stats.pages} page${res.stats.pages > 1 ? 's' : ''})`,
			'success'
		)
		closeIndesignImport()
	}

	const handleOpenInddPreview = async () => {
		if (!req || !inddSummary?.previewDataUrl || openingPreview) return
		setOpeningPreview(true)
		try {
			const dims = await measureImageDataUrl(inddSummary.previewDataUrl)
			const doc = createDocumentFromImages([
				{
					name: `${stripFileExtension(req.name)} Preview`,
					srcDataUrl: inddSummary.previewDataUrl,
					width: dims.width,
					height: dims.height
				}
			])
			addDocument(doc)
			showToast(`Opened preview from ${req.name}`, 'success')
			closeIndesignImport()
		} catch (err) {
			showToast(err instanceof Error ? err.message : 'Failed to decode preview image', 'error')
		} finally {
			setOpeningPreview(false)
		}
	}

	const handleCreateInddLayout = () => {
		if (!req || !inddSummary) return
		const doc = buildBlankDocFromInddXmp(inddSummary, req.name, dpi)
		addDocument(doc)
		activateDockPanel('pages', { expandIfIcons: true, unhideColumn: true })
		if (openFlatplan) setFlatplanViewOpen(true)
		showToast(`Created ${inddSummary.pageCount}-page layout from ${req.name}`, 'success')
		closeIndesignImport()
	}

	if (!req) return null

	const isIdml = req.kind === 'idml'
	const stats = idmlParsed.result?.stats
	const missingLinks = idmlParsed.result?.missingLinks ?? []
	const relinkedCount = missingLinks.filter((l) => l.relinked).length
	const remainingLinks = missingLinks.length - relinkedCount

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="indesign-import-title"
			data-indesign-import-dialog={req.kind}
			className="ds-dialog-wide bg-surface text-ink w-[640px] max-w-[94vw] overflow-hidden rounded-lg p-0 shadow-2xl"
		>
			<div className="border-border-subtle flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2.5">
				<div className="flex min-w-0 items-center gap-2">
					<BookOpen className="text-accent-ink h-4 w-4 shrink-0" aria-hidden="true" />
					<h2 id="indesign-import-title" className="text-ink truncate text-[13px] font-semibold">
						{isIdml ? t('indesignImportIdmlTitle') : t('indesignImportInddTitle')}
					</h2>
					<span className="font-mono-num text-ink-muted truncate text-[11px]">{req.name}</span>
				</div>
				<button
					type="button"
					onClick={closeIndesignImport}
					className="hover:bg-hover rounded p-1"
					aria-label={t('close')}
					title={t('close')}
				>
					<X className="h-4 w-4" aria-hidden="true" />
				</button>
			</div>

			<div className="space-y-3.5 px-4 py-3.5">
				{isIdml ? (
					idmlParsed.error ? (
						<div className="border-border-strong bg-well/70 flex items-center gap-2 rounded border px-3 py-2.5 text-xs">
							<AlertTriangle className="text-danger h-4 w-4 shrink-0" aria-hidden="true" />
							<span className="text-ink">{idmlParsed.error}</span>
						</div>
					) : stats ? (
						<>
							{/* Structural summary chips */}
							<div className="flex flex-wrap items-center gap-1.5" data-idml-stats>
								<span className="bg-well border-border-subtle text-ink font-mono-num rounded border px-2 py-0.5 text-[11px] font-medium">
									{stats.pages} {stats.pages === 1 ? 'page' : tr('pages')}
								</span>
								{idmlParsed.result?.document.printSettings?.facingPages && (
									<span className="bg-well border-border-subtle text-ink-muted rounded border px-2 py-0.5 text-[11px]">
										{t('pdfLayoutSpreads')}
									</span>
								)}
								{stats.masters > 0 && (
									<span className="bg-well border-border-subtle text-ink-muted font-mono-num rounded border px-2 py-0.5 text-[11px]">
										{stats.masters} {stats.masters === 1 ? tr('master') : tr('masters')}
									</span>
								)}
								{stats.stories > 0 && (
									<span className="bg-well border-border-subtle text-ink-muted font-mono-num rounded border px-2 py-0.5 text-[11px]">
										{stats.stories} {stats.stories === 1 ? tr('story') : tr('stories')}
									</span>
								)}
								{stats.paragraphStyles + stats.characterStyles > 0 && (
									<span className="bg-well border-border-subtle text-ink-muted font-mono-num rounded border px-2 py-0.5 text-[11px]">
										{stats.paragraphStyles + stats.characterStyles} {tr('styles')}
									</span>
								)}
								{stats.vectorShapes > 0 && (
									<span className="bg-well border-border-subtle text-ink-muted font-mono-num rounded border px-2 py-0.5 text-[11px]">
										{stats.vectorShapes} {tr('vectors')}
									</span>
								)}
								{stats.tables > 0 && (
									<span className="bg-well border-border-subtle text-ink-muted font-mono-num rounded border px-2 py-0.5 text-[11px]">
										{stats.tables} {stats.tables === 1 ? tr('table') : tr('tables')}
									</span>
								)}
								{stats.embeddedImages > 0 && (
									<span className="bg-well border-border-subtle text-ink-muted font-mono-num rounded border px-2 py-0.5 text-[11px]">
										{stats.embeddedImages} {tr('embedded')}
									</span>
								)}
							</div>

							{/* DPI + Open Flatplan + Swatch strip */}
							<div className="bg-well/50 border-border-subtle flex flex-wrap items-center justify-between gap-3 rounded border px-3 py-2">
								<div className="flex items-center gap-2">
									<span className="text-ink-muted text-[11px] font-medium">
										{t('resolutionPpi')}
									</span>
									<div className="ds-segmented">
										{DPI_PRESETS.map((preset) => (
											<button
												key={preset}
												type="button"
												aria-pressed={dpi === preset}
												onClick={() => setDpi(preset)}
												className="ds-segmented-btn font-mono-num px-2.5 text-[11px]"
											>
												{preset}
											</button>
										))}
									</div>
								</div>

								<label className="text-ink flex cursor-pointer items-center gap-1.5 text-[11px]">
									<input
										type="checkbox"
										checked={openFlatplan}
										onChange={(e) => setOpenFlatplan(e.target.checked)}
										className="accent-accent h-3.5 w-3.5"
									/>
									<LayoutGrid className="text-ink-muted h-3.5 w-3.5" aria-hidden="true" />
									<span>{t('pdfOpenFlatplan')}</span>
								</label>

								{(idmlParsed.result?.document.brandKit.swatches.length ?? 0) > 0 && (
									<div className="flex items-center gap-1" title={tr('Extracted Swatches')}>
										{idmlParsed.result!.document.brandKit.swatches.slice(0, 8).map((sw) => (
											<span
												key={sw.id}
												title={`${sw.name} (${sw.hex})`}
												className="border-border-strong h-3.5 w-3.5 rounded-[3px] border"
												style={{ backgroundColor: sw.hex }}
											/>
										))}
									</div>
								)}
							</div>

							{/* Missing External Links/ Relinker */}
							{missingLinks.length > 0 && (
								<div className="border-border-subtle bg-panel/40 rounded border">
									<div className="border-border-subtle flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
										<div className="flex items-center gap-2">
											<Link2
												className={`h-3.5 w-3.5 ${
													remainingLinks === 0 ? 'text-emerald' : 'text-amber'
												}`}
												aria-hidden="true"
											/>
											<span className="text-ink text-[11.5px] font-semibold">
												{t('indesignLinksHeader')}
											</span>
											<span
												data-idml-relink-status
												className={`font-mono-num rounded px-1.5 py-0.5 text-[10.5px] font-medium ${
													remainingLinks === 0
														? 'bg-emerald/15 text-emerald'
														: 'bg-well text-ink-muted'
												}`}
											>
												{relinkedCount} / {missingLinks.length} {t('indesignLinkedCount')}
											</span>
										</div>

										<div className="flex items-center gap-1.5">
											<button
												type="button"
												disabled={relinking}
												onClick={() => void handleRelinkFolder()}
												data-idml-relink-folder
												className="ds-btn ds-btn-secondary h-7 gap-1.5 px-2.5 text-[11px]"
											>
												{relinking ? (
													<Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
												) : (
													<FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
												)}
												<span>{t('indesignRelinkFolder')}</span>
											</button>
											<button
												type="button"
												disabled={relinking}
												onClick={() => filesInputRef.current?.click()}
												data-idml-relink-files
												className="ds-btn ds-btn-secondary h-7 px-2.5 text-[11px]"
												title={tr('Pick individual image files to relink')}
											>
												{t('indesignPickFiles')}
											</button>
										</div>
									</div>

									<ul className="divide-border-subtle max-h-40 divide-y overflow-y-auto">
										{missingLinks.map((link) => (
											<li
												key={link.layerId}
												className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px]"
											>
												<div className="flex min-w-0 items-center gap-2">
													{link.relinked ? (
														<Check
															className="text-emerald h-3.5 w-3.5 shrink-0"
															aria-hidden="true"
														/>
													) : (
														<AlertTriangle
															className="text-amber h-3.5 w-3.5 shrink-0"
															aria-hidden="true"
														/>
													)}
													<span className="text-ink truncate font-medium">{link.fileName}</span>
												</div>
												<span className="font-mono-num text-ink-muted shrink-0 text-[10.5px]">
													p.{link.pageNumber} · {link.width}×{link.height}
												</span>
											</li>
										))}
									</ul>
								</div>
							)}
						</>
					) : null
				) : inddSummary ? (
					/* Binary .indd XMP & Preview Inspector */
					<>
						<div className="grid grid-cols-[176px_1fr] gap-3.5">
							<div className="bg-well/70 border-border-subtle flex h-52 items-center justify-center overflow-hidden rounded border p-2">
								{inddSummary.previewDataUrl ? (
									<img
										src={inddSummary.previewDataUrl}
										alt={inddSummary.title}
										data-indd-preview-img
										className="max-h-full max-w-full rounded-[2px] object-contain shadow-xs"
									/>
								) : (
									<div className="text-ink-muted flex flex-col items-center gap-1.5 text-center">
										<ImageIcon className="h-6 w-6 opacity-50" aria-hidden="true" />
										<span className="font-mono-num text-[10.5px]">
											{inddSummary.pageWidthMm}×{inddSummary.pageHeightMm} mm
										</span>
									</div>
								)}
							</div>

							<div className="flex min-w-0 flex-col justify-between gap-2.5">
								<div className="space-y-2">
									<div className="grid grid-cols-2 gap-2 text-[11px]">
										<div className="bg-well/50 border-border-subtle rounded border px-2.5 py-1.5">
											<div className="text-ink-muted text-[10px]">{tr('Pages')}</div>
											<div
												data-indd-page-count
												className="font-mono-num text-ink mt-0.5 text-xs font-semibold"
											>
												{inddSummary.pageCount}
											</div>
										</div>
										<div className="bg-well/50 border-border-subtle rounded border px-2.5 py-1.5">
											<div className="text-ink-muted text-[10px]">{tr('Size')}</div>
											<div className="font-mono-num text-ink mt-0.5 text-xs font-semibold">
												{inddSummary.pageWidthMm}×{inddSummary.pageHeightMm} mm
											</div>
										</div>
									</div>

									{inddSummary.creatorTool && (
										<div className="text-ink-muted truncate text-[11px]">
											<span className="text-ink font-medium">{inddSummary.creatorTool}</span>
										</div>
									)}

									{inddSummary.swatches.length > 0 && (
										<div className="space-y-1">
											<div className="text-ink-muted text-[10px] font-medium">
												{tr('Swatches (')}
												{inddSummary.swatches.length})
											</div>
											<div className="flex flex-wrap gap-1">
												{inddSummary.swatches.slice(0, 14).map((sw) => (
													<span
														key={`${sw.name}-${sw.hex}`}
														title={`${sw.name} (${sw.hex})`}
														className="border-border-strong h-4 w-4 rounded-[3px] border"
														style={{ backgroundColor: sw.hex }}
													/>
												))}
											</div>
										</div>
									)}

									{inddSummary.fonts.length > 0 && (
										<div className="space-y-1">
											<div className="text-ink-muted text-[10px] font-medium">
												{tr('Fonts (')}
												{inddSummary.fonts.length})
											</div>
											<div className="flex flex-wrap gap-1">
												{inddSummary.fonts.slice(0, 8).map((f) => (
													<span
														key={f}
														className="bg-well border-border-subtle text-ink rounded border px-1.5 py-0.5 text-[10.5px]"
													>
														{f}
													</span>
												))}
											</div>
										</div>
									)}
								</div>

								<div className="flex items-center justify-between gap-2 pt-1">
									<div className="flex items-center gap-2">
										<span className="text-ink-muted text-[11px]">{t('resolutionPpi')}</span>
										<div className="ds-segmented">
											{DPI_PRESETS.map((preset) => (
												<button
													key={preset}
													type="button"
													aria-pressed={dpi === preset}
													onClick={() => setDpi(preset)}
													className="ds-segmented-btn font-mono-num px-2.5 text-[11px]"
												>
													{preset}
												</button>
											))}
										</div>
									</div>
								</div>
							</div>
						</div>

						<div className="bg-well/70 border-border-subtle flex items-center gap-2 rounded border px-3 py-2 text-[11px]">
							<AlertTriangle className="text-amber h-3.5 w-3.5 shrink-0" aria-hidden="true" />
							<span className="text-ink-muted">{t('inddProprietaryHint')}</span>
						</div>
					</>
				) : null}

				{/* Hidden folder/file pickers for Browser relink fallback */}
				<input
					ref={folderInputRef}
					type="file"
					multiple
					{...({ webkitdirectory: '' } as Record<string, string>)}
					className="hidden"
					onChange={(e) => {
						const picked = Array.from(e.target.files ?? [])
						e.target.value = ''
						if (picked.length > 0) void ingestRelinkFiles(picked)
					}}
				/>
				<input
					ref={filesInputRef}
					type="file"
					accept="image/*"
					multiple
					className="hidden"
					onChange={(e) => {
						const picked = Array.from(e.target.files ?? [])
						e.target.value = ''
						if (picked.length > 0) void ingestRelinkFiles(picked)
					}}
				/>
			</div>

			<div className="border-border-subtle bg-surface flex shrink-0 items-center justify-between gap-3 border-t px-4 py-2.5 text-xs">
				<span className="font-mono-num text-ink-muted text-[11px]">
					{isIdml && stats
						? `${stats.pages} ${stats.pages === 1 ? 'page' : 'pages'} · ${dpi} DPI`
						: inddSummary
							? `${inddSummary.pageCount} pages · ${inddSummary.pageWidthMm}×${inddSummary.pageHeightMm} mm`
							: ''}
				</span>

				<div className="flex shrink-0 items-center gap-2">
					<button
						type="button"
						onClick={closeIndesignImport}
						className="ds-btn ds-btn-secondary h-7.5 px-3 text-xs"
					>
						{t('cancel')}
					</button>
					{isIdml ? (
						<button
							type="button"
							disabled={!idmlParsed.result}
							onClick={handleImportIdml}
							data-idml-import-confirm
							className="ds-btn ds-btn-primary h-7.5 px-3.5 text-xs"
						>
							{t('indesignImportPublication')} ({stats?.pages ?? 0})
						</button>
					) : (
						<>
							{inddSummary?.previewDataUrl && (
								<button
									type="button"
									disabled={openingPreview}
									onClick={() => void handleOpenInddPreview()}
									data-indd-open-preview
									className="ds-btn ds-btn-secondary h-7.5 px-3 text-xs"
								>
									{t('inddOpenPreview')}
								</button>
							)}
							<button
								type="button"
								disabled={!inddSummary}
								onClick={handleCreateInddLayout}
								data-indd-create-layout
								className="ds-btn ds-btn-primary h-7.5 px-3.5 text-xs"
							>
								{t('inddCreateMatchingLayout')} ({inddSummary?.pageCount ?? 1})
							</button>
						</>
					)}
				</div>
			</div>
		</dialog>
	)
}
