// Native New Document <dialog>
// ----------------------------
// Description: Photoshop-smart New Document dialog with Blank Canvas (custom W/H, px/mm/cm/in,
// DPI, orientation swap, curated format sizes, backdrop) and From Image / File (drop, browse,
// clipboard paste, .ilb/.imagelab open, and single/multi-layer document creation).

import { ArrowLeftRight, Clipboard, Sparkles, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { isProjectFileName, PROJECT_FILE_ACCEPT } from '../../lib/container'
import { loadProjectContainerAsync } from '../../lib/containerClient'
import { formatPsdImportToast, importPsdToDocument, isPsdFileName } from '../../lib/psdInterop'
import { isPdfFileName, PDF_FILE_ACCEPT } from '../../lib/pdfImportMath'
import {
	AI_FILE_ACCEPT,
	dispatchAiImportBytes,
	isAiFileName
} from '../../lib/vector/aiLegacyParser'
import { IDML_FILE_ACCEPT, isIdmlFileName } from '../../lib/editorial/idmlImporter'
import { INDD_FILE_ACCEPT, isInddFileName } from '../../lib/editorial/inddXmpInspector'
import { isRawFileName } from '../../lib/raw/rawFormats'
import { importRawSourceToDocument, RAW_FILE_ACCEPT } from '../../lib/raw/rawImport'
import {
	CANVAS_FORMAT_TEMPLATES,
	createCustomDocument,
	createDocumentFromImages,
	pixelsToUnit,
	stripFileExtension,
	unitToPixels,
	type CanvasCategory,
	type CanvasFormatTemplate,
	type DocUnit,
	type ImportedImageInput
} from '../../lib/documentFactory'
import {
	arrangeEditorialPages,
	createDefaultMasterPage,
	createDefaultPrintSettings
} from '../../lib/editorial'
import { makeId } from '../../lib/id'
import { useT, useTr } from '../../lib/i18n'
import { fileToDataUrl, measureImageDataUrl } from '../../lib/localFiles'
import { pickClosestAspectRatio } from '../../lib/perceptionAlign'
import { extractClipboardImageFiles } from '../../lib/platform'
import { isDirectoryPickerSupported } from '../../lib/shootLibrary'
import { useShootStore } from '../../store/shootStore'
import { useStudioStore } from '../../store/studioStore'
import { AtelierIconImg } from './StudioIcons'
import { useNativeDialog } from './useNativeDialog'

type NewDocTab = 'blank' | 'import'

interface StagedImage extends ImportedImageInput {
	id: string
}

const CATEGORIES: Array<{ id: CanvasCategory; label: string }> = [
	{ id: 'screen', label: 'Screen' },
	{ id: 'social', label: 'Social' },
	{ id: 'photo', label: 'Photo' },
	{ id: 'print', label: 'Print' },
	{ id: 'ai', label: 'AI Ratios' }
]

const BACKDROP_SWATCHES: Array<{ value: string; label: string; checker?: boolean }> = [
	{ value: '#f6f3ec', label: 'Papier Écru' },
	{ value: '#ffffff', label: 'White' },
	{ value: '#130f0c', label: 'Darkroom' },
	{ value: 'transparent', label: 'Transparent', checker: true }
]

export function NewDocDialog() {
	const tr = useTr()
	const t = useT()
	const open = useStudioStore((s) => s.newDocOpen)
	const setNewDocOpen = useStudioStore((s) => s.setNewDocOpen)
	const openPdfImport = useStudioStore((s) => s.openPdfImport)
	const openIndesignImport = useStudioStore((s) => s.openIndesignImport)
	const addDocument = useStudioStore((s) => s.addDocument)
	const showToast = useStudioStore((s) => s.showToast)

	const dialogRef = useRef<HTMLDialogElement>(null)
	const fileInputRef = useRef<HTMLInputElement>(null)
	const folderInputRef = useRef<HTMLInputElement>(null)
	const openFolderWithPicker = useShootStore((s) => s.openFolderWithPicker)
	const openFolderFromFileList = useShootStore((s) => s.openFolderFromFileList)
	useNativeDialog(dialogRef, open, () => setNewDocOpen(false))

	const [tab, setTab] = useState<NewDocTab>('blank')
	const [category, setCategory] = useState<CanvasCategory>('screen')
	const [selectedTemplateId, setSelectedTemplateId] = useState<string>('fhd')

	const [name, setName] = useState('Untitled Artwork')
	const [unit, setUnit] = useState<DocUnit>('px')
	const [dpi, setDpi] = useState<number>(72)
	const [widthVal, setWidthVal] = useState<number>(1920)
	const [heightVal, setHeightVal] = useState<number>(1080)
	const [bg, setBg] = useState<string>('#f6f3ec')
	const [pageCount, setPageCount] = useState<number>(1)
	const [facingPages, setFacingPages] = useState<boolean>(false)
	const [bleedMm, setBleedMm] = useState<number>(0)

	// From Image / File state
	const [staged, setStaged] = useState<StagedImage[]>([])
	const [importName, setImportName] = useState<string>('Untitled')
	const [importBg, setImportBg] = useState<string>('transparent')
	const [multiMode, setMultiMode] = useState<'stack' | 'separate'>('stack')
	const [dropActive, setDropActive] = useState(false)

	const computedPxW = unitToPixels(widthVal, unit, dpi)
	const computedPxH = unitToPixels(heightVal, unit, dpi)
	const closestAr = pickClosestAspectRatio(computedPxW, computedPxH).aspectRatio

	const stageFiles = async (files: FileList | File[]) => {
		const list = Array.from(files)
		if (list.length === 0) return

		const newStaged: StagedImage[] = []
		for (const file of list) {
			if (isProjectFileName(file.name)) {
				try {
					const buf = new Uint8Array(await file.arrayBuffer())
					const loaded = await loadProjectContainerAsync(buf)
					loaded.sourceFileName = file.name
					addDocument(loaded)
					dialogRef.current?.close()
					return
				} catch (err) {
					showToast(err instanceof Error ? err.message : t('openFailed'), 'error')
				}
				continue
			}
			if (isPdfFileName(file.name)) {
				const buf = new Uint8Array(await file.arrayBuffer())
				dialogRef.current?.close()
				openPdfImport({
					name: file.name,
					bytes: buf,
					defaultDestination: 'multi-page',
					sourceKind: 'pdf'
				})
				return
			}
			if (isAiFileName(file.name)) {
				const buf = new Uint8Array(await file.arrayBuffer())
				dialogRef.current?.close()
				dispatchAiImportBytes(file.name, buf, {
					onDocument: (doc, msg) => {
						addDocument(doc)
						showToast(msg, 'success')
					},
					onOpenPdfDialog: () =>
						openPdfImport({
							name: file.name,
							bytes: buf,
							defaultDestination: 'multi-page',
							sourceKind: 'ai'
						}),
					onError: (msg) => showToast(msg, 'error')
				})
				return
			}
			if (isIdmlFileName(file.name)) {
				const buf = new Uint8Array(await file.arrayBuffer())
				dialogRef.current?.close()
				openIndesignImport({ name: file.name, bytes: buf, kind: 'idml' })
				return
			}
			if (isInddFileName(file.name)) {
				const buf = new Uint8Array(await file.arrayBuffer())
				dialogRef.current?.close()
				openIndesignImport({ name: file.name, bytes: buf, kind: 'indd' })
				return
			}
			if (isPsdFileName(file.name)) {
				try {
					const buf = new Uint8Array(await file.arrayBuffer())
					const loaded = importPsdToDocument(buf, file.name)
					addDocument(loaded)
					const notice = formatPsdImportToast(file.name, loaded)
					showToast(notice.message, notice.tone)
					dialogRef.current?.close()
					return
				} catch (err) {
					showToast(err instanceof Error ? err.message : 'Failed to open PSD file', 'error')
				}
				continue
			}
			if (isRawFileName(file.name)) {
				try {
					const loaded = await importRawSourceToDocument({ name: file.name, file })
					addDocument(loaded)
					showToast(`Developed RAW ${file.name}`, 'success')
					dialogRef.current?.close()
					return
				} catch (err) {
					showToast(err instanceof Error ? err.message : 'Failed to decode Camera RAW', 'error')
				}
				continue
			}
			if (!file.type.startsWith('image/')) continue
			const srcDataUrl = await fileToDataUrl(file)
			const dims = await measureImageDataUrl(srcDataUrl)
			newStaged.push({
				id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
				name: file.name || `Clipboard-${Date.now()}.png`,
				srcDataUrl,
				width: dims.width,
				height: dims.height
			})
		}

		if (newStaged.length > 0) {
			setStaged((prev) => {
				const merged = [...prev, ...newStaged]
				if (prev.length === 0 && newStaged[0]) {
					setImportName(stripFileExtension(newStaged[0].name))
				}
				return merged
			})
			setTab('import')
		}
	}

	const handleClipboardPaste = async () => {
		try {
			if (!navigator.clipboard?.read) {
				showToast('Press Ctrl+V to paste an image from clipboard', 'info')
				return
			}
			const items = await navigator.clipboard.read()
			const files: File[] = []
			for (const item of items) {
				const imgType = item.types.find((tp) => tp.startsWith('image/'))
				if (imgType) {
					const blob = await item.getType(imgType)
					const ext = imgType.split('/')[1] || 'png'
					files.push(new File([blob], `Clipboard.${ext}`, { type: imgType }))
				}
			}
			if (files.length === 0) {
				showToast('No image found in clipboard', 'info')
				return
			}
			await stageFiles(files)
		} catch {
			showToast('Press Ctrl+V to paste an image from clipboard', 'info')
		}
	}

	useEffect(() => {
		if (!open) return
		const onPaste = (e: ClipboardEvent) => {
			const imgs = extractClipboardImageFiles(e.clipboardData)
			if (imgs.length === 0) return
			e.preventDefault()
			void stageFiles(imgs)
		}
		window.addEventListener('paste', onPaste)
		return () => window.removeEventListener('paste', onPaste)
	}, [open])

	const applyTemplate = (tpl: CanvasFormatTemplate) => {
		setSelectedTemplateId(tpl.id)
		setUnit(tpl.unit)
		setDpi(tpl.dpi)
		setWidthVal(tpl.width)
		setHeightVal(tpl.height)
		setBleedMm(tpl.category === 'print' ? 3 : 0)
	}

	const handleUnitChange = (nextUnit: DocUnit) => {
		if (nextUnit === unit) return
		const pxW = unitToPixels(widthVal, unit, dpi)
		const pxH = unitToPixels(heightVal, unit, dpi)
		setUnit(nextUnit)
		setWidthVal(pixelsToUnit(pxW, nextUnit, dpi))
		setHeightVal(pixelsToUnit(pxH, nextUnit, dpi))
	}

	const handleSwapOrientation = () => {
		setSelectedTemplateId('')
		setWidthVal(heightVal)
		setHeightVal(widthVal)
	}

	const handleCreateBlank = () => {
		const doc = createCustomDocument({
			name: name.trim() || 'Untitled Artwork',
			width: computedPxW,
			height: computedPxH,
			dpi,
			backgroundColor: bg
		})
		const clampedPages = Math.max(1, Math.min(128, Math.round(pageCount) || 1))
		const clampedBleed = Math.max(0, Math.min(50, Number(bleedMm) || 0))
		const isPrintLayout =
			clampedPages > 1 || facingPages || clampedBleed > 0 || category === 'print'
		if (isPrintLayout) {
			const rulerUnit = unit === 'px' ? 'px' : unit
			doc.printSettings = createDefaultPrintSettings({
				facingPages,
				rulerUnit,
				bleedMm: {
					top: clampedBleed,
					bottom: clampedBleed,
					inside: clampedBleed,
					outside: clampedBleed
				},
				showBleed: clampedBleed > 0,
				showMargins: true
			})
			if (clampedPages > 1 || facingPages) {
				const master = createDefaultMasterPage(doc, { facing: facingPages })
				doc.masterPages = [master]
				const pages = Array.from({ length: clampedPages }, (_, i) => ({
					id: makeId('page'),
					name: `Page ${i + 1}`,
					x: 0,
					y: 0,
					width: doc.width,
					height: doc.height,
					backgroundColor: doc.backgroundColor,
					masterPageId: i === 0 && facingPages ? null : master.id
				}))
				const arranged = arrangeEditorialPages(doc, {
					facingPages,
					pagesOverride: pages
				})
				doc.artboards = arranged.artboards
				doc.activeArtboardId = arranged.artboards[0]?.id ?? null
			}
		}
		addDocument(doc)
		if (clampedPages > 1 || facingPages) {
			useStudioStore.getState().activateDockPanel('pages')
		}
		dialogRef.current?.close()
	}

	const handleCreateFromImages = () => {
		if (staged.length === 0) return
		if (staged.length > 1 && multiMode === 'separate') {
			for (const img of staged) {
				addDocument(
					createDocumentFromImages([img], {
						backgroundColor: importBg
					})
				)
			}
		} else {
			addDocument(
				createDocumentFromImages(staged, {
					docName: importName.trim() || stripFileExtension(staged[0]!.name),
					backgroundColor: importBg
				})
			)
		}
		setStaged([])
		dialogRef.current?.close()
	}

	const visibleTemplates = CANVAS_FORMAT_TEMPLATES.filter((tpl) => tpl.category === category)

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="newdoc-dialog-title"
			onDragOver={(e) => {
				e.preventDefault()
				setDropActive(true)
			}}
			onDragLeave={() => setDropActive(false)}
			onDrop={(e) => {
				e.preventDefault()
				setDropActive(false)
				if (e.dataTransfer.files?.length) {
					void stageFiles(e.dataTransfer.files)
				}
			}}
			className="ds-dialog-wide w-[780px]"
		>
			{/* Header */}
			<div className="border-border-subtle flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
				<div className="flex items-center gap-3">
					<h1 id="newdoc-dialog-title" className="text-[13.5px] font-semibold tracking-tight">
						{t('newDocTitle')}
					</h1>
					<div role="tablist" aria-label={tr('Document source')} className="ds-segmented">
						<button
							type="button"
							role="tab"
							aria-selected={tab === 'blank'}
							aria-pressed={tab === 'blank'}
							onClick={() => setTab('blank')}
							className="ds-segmented-btn px-2.5 text-[11px]"
						>
							<AtelierIconImg name="create" className="h-3.5 w-3.5" />
							<span>{t('newDocBlankTab')}</span>
						</button>
						<button
							type="button"
							role="tab"
							aria-selected={tab === 'import'}
							aria-pressed={tab === 'import'}
							onClick={() => setTab('import')}
							className="ds-segmented-btn px-2.5 text-[11px]"
						>
							<AtelierIconImg name="image-plus" className="h-3.5 w-3.5" />
							<span>{t('newDocImportTab')}</span>
						</button>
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

			{tab === 'blank' ? (
				<div className="flex flex-col gap-4 p-4 text-xs sm:flex-row">
					{/* Left: Category Bar + Visual Wireframe Format Grid */}
					<div className="flex min-w-0 flex-1 flex-col gap-3">
						<div className="flex flex-wrap items-center justify-between gap-1.5">
							<div role="group" aria-label={tr('Format categories')} className="ds-segmented">
								{CATEGORIES.map((cat) => (
									<button
										key={cat.id}
										type="button"
										aria-pressed={category === cat.id}
										onClick={() => setCategory(cat.id)}
										className="ds-segmented-btn px-2 text-[11px]"
									>
										{cat.label}
									</button>
								))}
							</div>
							<button
								type="button"
								onClick={() => void handleClipboardPaste()}
								className="ds-btn ds-btn-secondary h-7 gap-1 px-2 text-[11px]"
								title={tr('Paste image from clipboard (Ctrl+V)')}
							>
								<Clipboard className="h-3 w-3" aria-hidden="true" />
								<span>{t('pasteFromClipboard')}</span>
							</button>
						</div>

						<div className="grid grid-cols-2 gap-2">
							{visibleTemplates.map((tpl) => {
								const isActive = selectedTemplateId === tpl.id
								const ratio = tpl.width / tpl.height
								const boxW = ratio >= 1 ? 30 : Math.max(14, Math.round(30 * ratio))
								const boxH = ratio <= 1 ? 30 : Math.max(14, Math.round(30 / ratio))
								return (
									<button
										key={tpl.id}
										type="button"
										onClick={() => applyTemplate(tpl)}
										className={`flex items-center gap-2.5 rounded border p-2.5 text-left transition-colors ${
											isActive
												? 'bg-accent-soft border-transparent'
												: 'bg-panel border-border-subtle hover:border-border-strong'
										}`}
									>
										<div className="flex h-8 w-8 shrink-0 items-center justify-center">
											<span
												style={{ width: boxW, height: boxH }}
												className={`block rounded-[2px] border ${
													isActive
														? 'bg-accent/15 border-transparent'
														: 'border-border-strong bg-surface'
												}`}
												aria-hidden="true"
											/>
										</div>
										<div className="min-w-0 flex-1">
											<div className="flex items-center justify-between gap-1">
												<span className="truncate font-semibold">{tpl.name}</span>
												{tpl.note && (
													<span className="text-ink-faint shrink-0 text-[10px]">{tpl.note}</span>
												)}
											</div>
											<div className="font-mono-num text-ink-muted mt-0.5 text-[10.5px]">
												{tpl.width} × {tpl.height} {tpl.unit} · {tpl.dpi} ppi
											</div>
										</div>
									</button>
								)
							})}
						</div>
					</div>

					{/* Right: Photoshop-Smart Spec Inspector */}
					<div className="bg-panel border-border-subtle flex w-full shrink-0 flex-col justify-between gap-3 rounded border p-3 sm:w-64">
						<div className="space-y-3">
							<label htmlFor="newdoc-name" className="block space-y-1">
								<span className="text-ink-muted text-[11px] font-medium">{tr('Name')}</span>
								<input
									id="newdoc-name"
									name="documentName"
									type="text"
									autoFocus
									value={name}
									onChange={(e) => setName(e.target.value)}
									className="bg-surface border-border-strong w-full rounded border px-2 py-1.5 text-xs"
								/>
							</label>

							<div className="grid grid-cols-[1fr_1fr_auto] items-end gap-1.5">
								<label htmlFor="newdoc-width" className="space-y-1">
									<span className="text-ink-muted text-[11px]">{t('exportWidth')}</span>
									<input
										id="newdoc-width"
										name="documentWidth"
										type="number"
										min={1}
										step={unit === 'px' ? 1 : 0.1}
										value={widthVal}
										onChange={(e) => {
											setSelectedTemplateId('')
											setWidthVal(Math.max(1, Number(e.target.value) || 1))
										}}
										className="font-mono-num bg-surface border-border-strong w-full rounded border px-2 py-1 text-xs"
									/>
								</label>
								<label htmlFor="newdoc-height" className="space-y-1">
									<span className="text-ink-muted text-[11px]">{t('exportHeight')}</span>
									<input
										id="newdoc-height"
										name="documentHeight"
										type="number"
										min={1}
										step={unit === 'px' ? 1 : 0.1}
										value={heightVal}
										onChange={(e) => {
											setSelectedTemplateId('')
											setHeightVal(Math.max(1, Number(e.target.value) || 1))
										}}
										className="font-mono-num bg-surface border-border-strong w-full rounded border px-2 py-1 text-xs"
									/>
								</label>
								<select
									id="newdoc-unit"
									name="documentUnit"
									aria-label={tr('Unit')}
									value={unit}
									onChange={(e) => handleUnitChange(e.target.value as DocUnit)}
									className="bg-surface border-border-strong h-[26px] rounded border px-1.5 text-xs"
								>
									<option value="px">px</option>
									<option value="mm">mm</option>
									<option value="cm">cm</option>
									<option value="in">in</option>
								</select>
							</div>

							<div className="flex items-center justify-between gap-2">
								<span className="text-ink-muted text-[11px]">{t('orientationLabel')}</span>
								<button
									type="button"
									onClick={handleSwapOrientation}
									className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[11px]"
									title={tr('Swap Width & Height')}
								>
									<ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
									<span>{computedPxW >= computedPxH ? tr('Landscape') : tr('Portrait')}</span>
								</button>
							</div>

							<div className="space-y-1">
								<div className="flex items-center justify-between">
									<span className="text-ink-muted text-[11px]">{t('resolutionPpi')}</span>
									<div className="flex items-center gap-1">
										{[72, 150, 300].map((presetDpi) => (
											<button
												key={presetDpi}
												type="button"
												onClick={() => setDpi(presetDpi)}
												className={`rounded px-1.5 py-0.5 text-[10px] ${
													dpi === presetDpi
														? 'bg-accent-soft text-accent font-semibold'
														: 'text-ink-muted hover:bg-hover'
												}`}
											>
												{presetDpi}
											</button>
										))}
									</div>
								</div>
								<div className="flex items-center gap-1.5">
									<input
										id="newdoc-dpi"
										name="documentDpi"
										type="number"
										aria-label={tr('Resolution PPI')}
										min={36}
										max={1200}
										value={dpi}
										onChange={(e) =>
											setDpi(Math.max(36, Math.min(1200, Number(e.target.value) || 72)))
										}
										className="font-mono-num bg-surface border-border-strong w-full rounded border px-2 py-1 text-xs"
									/>
									<span className="text-ink-faint shrink-0 text-[10.5px]">ppi</span>
								</div>
							</div>

							{/* Editorial / Publication Setup (Pages, Facing Spreads, Bleed) */}
							<div className="border-border-subtle space-y-1.5 border-t pt-2">
								<div className="grid grid-cols-2 gap-1.5">
									<label htmlFor="newdoc-pages" className="space-y-0.5">
										<span className="text-ink-muted block text-[10.5px]">{tr('Pages')}</span>
										<input
											id="newdoc-pages"
											name="documentPages"
											type="number"
											min={1}
											max={128}
											value={pageCount}
											onChange={(e) => {
												const next = Math.max(
													1,
													Math.min(128, Math.round(Number(e.target.value) || 1))
												)
												setPageCount(next)
												if (next > 1 && category === 'print') setFacingPages(true)
											}}
											className="font-mono-num bg-surface border-border-strong w-full rounded border px-2 py-1 text-xs"
										/>
									</label>
									<label htmlFor="newdoc-bleed" className="space-y-0.5">
										<span className="text-ink-muted block text-[10.5px]">{tr('Bleed (mm)')}</span>
										<input
											id="newdoc-bleed"
											name="documentBleedMm"
											type="number"
											min={0}
											max={50}
											step={0.5}
											value={bleedMm}
											onChange={(e) =>
												setBleedMm(Math.max(0, Math.min(50, Number(e.target.value) || 0)))
											}
											className="font-mono-num bg-surface border-border-strong w-full rounded border px-2 py-1 text-xs"
										/>
									</label>
								</div>
								<label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
									<input
										id="newdoc-facing"
										type="checkbox"
										checked={facingPages}
										onChange={(e) => {
											setFacingPages(e.target.checked)
											if (e.target.checked && pageCount < 2) setPageCount(4)
										}}
										className="accent-accent h-3.5 w-3.5 rounded"
									/>
									<span>{tr('Facing Spreads')}</span>
								</label>
							</div>

							<div className="space-y-1.5">
								<span className="text-ink-muted block text-[11px]">{t('backgroundContents')}</span>
								<div className="flex items-center gap-1.5">
									{BACKDROP_SWATCHES.map((sw) => (
										<button
											key={sw.value}
											type="button"
											title={sw.label}
											aria-label={sw.label}
											aria-pressed={bg === sw.value}
											onClick={() => setBg(sw.value)}
											style={sw.checker ? undefined : { backgroundColor: sw.value }}
											className={`h-6 w-6 rounded border ${sw.checker ? 'checker-bg' : ''} ${
												bg === sw.value
													? 'border-border-strong ring-border-strong ring-1'
													: 'border-border-strong'
											}`}
										/>
									))}
									<input
										id="newdoc-bg-color"
										name="documentBgColor"
										type="color"
										aria-label={tr('Custom background color')}
										value={bg === 'transparent' ? '#f6f3ec' : bg}
										onChange={(e) => setBg(e.target.value)}
										className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent"
									/>
								</div>
							</div>
						</div>

						<div className="border-border-subtle space-y-2 border-t pt-2.5">
							<div className="font-mono-num text-ink-muted flex items-center justify-between text-[10.5px]">
								<span>
									{computedPxW} × {computedPxH} px
								</span>
								<span>
									{closestAr} · {dpi} ppi
								</span>
							</div>
							<button
								type="button"
								onClick={handleCreateBlank}
								className="ds-btn ds-btn-primary h-8 w-full justify-center gap-1.5 text-xs"
							>
								<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
								<span>{t('createDocument')}</span>
							</button>
						</div>
					</div>
				</div>
			) : (
				<div className="space-y-3 p-4 text-xs">
					{/* Dropzone */}
					<button
						type="button"
						onClick={() => fileInputRef.current?.click()}
						className={`flex w-full flex-col items-center justify-center gap-2 rounded border border-dashed px-4 py-6 text-center transition-colors ${
							dropActive
								? 'bg-accent-soft border-transparent'
								: 'bg-panel border-border-strong hover:border-border-strong'
						}`}
					>
						<AtelierIconImg name="image-plus" className="h-7 w-7" />
						<span className="text-ink-muted max-w-md text-[11.5px]">{t('importDropHint')}</span>
					</button>
					<div className="flex justify-end">
						<button
							type="button"
							onClick={() => {
								if (isDirectoryPickerSupported()) {
									dialogRef.current?.close()
									void openFolderWithPicker()
								} else {
									folderInputRef.current?.click()
								}
							}}
							className="ds-btn ds-btn-secondary h-7 gap-1.5 px-2.5 text-[11px]"
						>
							<AtelierIconImg name="folder-plus" className="h-3.5 w-3.5" />
							<span>{t('openShootFolder')}</span>
						</button>
					</div>
					<input
						ref={folderInputRef}
						id="newdoc-import-folder"
						name="newdocImportFolder"
						type="file"
						multiple
						{...({ webkitdirectory: '' } as Record<string, string>)}
						className="hidden"
						onChange={(e) => {
							if (e.target.files?.length) {
								void openFolderFromFileList(e.target.files)
								dialogRef.current?.close()
							}
							e.target.value = ''
						}}
					/>
					<input
						ref={fileInputRef}
						id="newdoc-import-file"
						name="newdocImportFile"
						type="file"
						accept={`image/*,${PROJECT_FILE_ACCEPT},${PDF_FILE_ACCEPT},${AI_FILE_ACCEPT},${IDML_FILE_ACCEPT},${INDD_FILE_ACCEPT},.psd,${RAW_FILE_ACCEPT}`}
						multiple
						className="hidden"
						onChange={(e) => {
							if (e.target.files?.length) void stageFiles(e.target.files)
							e.target.value = ''
						}}
					/>

					{staged.length > 0 && (
						<>
							<div className="grid max-h-44 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
								{staged.map((img) => (
									<div
										key={img.id}
										className="bg-panel border-border-subtle flex items-center gap-2 rounded border p-1.5"
									>
										<img
											src={img.srcDataUrl}
											alt=""
											className="checker-bg h-11 w-11 shrink-0 rounded object-contain"
										/>
										<div className="min-w-0 flex-1">
											<div className="truncate font-medium">{img.name}</div>
											<div className="font-mono-num text-ink-muted text-[10px]">
												{img.width} × {img.height} px
											</div>
										</div>
										<button
											type="button"
											aria-label={`Remove ${img.name}`}
											onClick={() => setStaged((prev) => prev.filter((item) => item.id !== img.id))}
											className="text-ink-faint hover:text-danger rounded p-1"
										>
											<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
										</button>
									</div>
								))}
							</div>

							<div className="bg-panel border-border-subtle flex flex-wrap items-center justify-between gap-3 rounded border p-3">
								<div className="flex flex-wrap items-center gap-3">
									{!(staged.length > 1 && multiMode === 'separate') && (
										<label htmlFor="newdoc-import-name" className="flex items-center gap-1.5">
											<span className="text-ink-muted text-[11px]">{tr('Name')}</span>
											<input
												id="newdoc-import-name"
												name="importDocumentName"
												type="text"
												value={importName}
												onChange={(e) => setImportName(e.target.value)}
												className="bg-surface border-border-strong w-40 rounded border px-2 py-1 text-xs"
											/>
										</label>
									)}

									<div className="flex items-center gap-1">
										<span className="text-ink-muted mr-1 text-[11px]">
											{t('backgroundContents')}
										</span>
										{BACKDROP_SWATCHES.map((sw) => (
											<button
												key={sw.value}
												type="button"
												title={sw.label}
												aria-label={sw.label}
												aria-pressed={importBg === sw.value}
												onClick={() => setImportBg(sw.value)}
												style={sw.checker ? undefined : { backgroundColor: sw.value }}
												className={`h-5 w-5 rounded border ${sw.checker ? 'checker-bg' : ''} ${
													importBg === sw.value
														? 'border-border-strong ring-border-strong ring-1'
														: 'border-border-strong'
												}`}
											/>
										))}
									</div>
								</div>

								{staged.length > 1 && (
									<div
										role="group"
										aria-label={tr('Multi-image import mode')}
										className="ds-segmented"
									>
										<button
											type="button"
											aria-pressed={multiMode === 'stack'}
											onClick={() => setMultiMode('stack')}
											className="ds-segmented-btn px-2 text-[10.5px]"
										>
											{t('stackAsLayers')}
										</button>
										<button
											type="button"
											aria-pressed={multiMode === 'separate'}
											onClick={() => setMultiMode('separate')}
											className="ds-segmented-btn px-2 text-[10.5px]"
										>
											{t('openSeparately')}
										</button>
									</div>
								)}
							</div>

							<div className="flex items-center justify-between pt-1">
								<span className="font-mono-num text-ink-muted text-[11px]">
									{tr('Canvas:')} {staged[0]!.width} × {staged[0]!.height} {tr('px (')}
									{staged.length} {staged.length === 1 ? tr('layer') : tr('files')})
								</span>
								<button
									type="button"
									onClick={handleCreateFromImages}
									className="ds-btn ds-btn-primary h-8 gap-1.5 px-3.5 text-xs"
								>
									<AtelierIconImg name="image-plus" className="h-3.5 w-3.5" />
									<span>{t('createFromImage')}</span>
								</button>
							</div>
						</>
					)}
				</div>
			)}
		</dialog>
	)
}
