// Dockable Brushes Library Panel (Surface 2 of Three-Surface Pro Flow)
// ---------------------------------------------------------------------
// Description: Compact Atelier brush library with folder filters, live S-curve
// stroke thumbnails, favorites, per-preset hotkeys, .abr / .ilbr
// drag-drop import, .abr / .ilbr export, and + Vector Ink Layer action.

import {
	Download,
	Layers,
	Plus,
	Search,
	SlidersHorizontal,
	Star,
	Trash2,
	Upload,
	X
} from 'lucide-react'
import { type DragEvent, memo, useEffect, useMemo, useRef, useState } from 'react'
import { BRUSH_FILE_ACCEPT, BRUSH_FILE_EXT } from '../../../lib/container'
import {
	exportAbrV6Binary,
	exportImagelabBrushBundle,
	type RawGrayscaleBitmap
} from '../../../lib/brush/abrExporter'
import { importBrushEntriesToLibrary, isBrushPackFileName } from '../../../lib/brush/brushImport'
import { useBrushLibraryStore } from '../../../lib/brush/brushLibraryStore'
import {
	getCachedBitmapAssetCanvas,
	listBrushBitmapAssets,
	loadBitmapAssetCanvas,
	renderBrushStrokePreviewDataUrl
} from '../../../lib/brush/brushTextures'
import { BRUSH_FOLDERS, type BrushFolderId, type BrushPreset } from '../../../lib/brush/brushTypes'
import { openBinaryFilesNative, saveBinaryFile } from '../../../lib/platform'
import { useStudioStore } from '../../../store/studioStore'
import { useTr } from '../../../lib/i18n'

type FolderFilter = 'all' | 'favorites' | BrushFolderId

const INITIAL_PAGE_SIZE = 48
const PAGE_STEP = 60

// Persists across dock tab unmounts so remounting BrushesPanel never re-hijacks folder filter
let lastHandledImportNonce = 0

const BrushPresetRow = memo(function BrushPresetRow(props: {
	preset: BrushPreset
	active: boolean
	isDirty: boolean
	previewInk: string
	onSelect: (id: string) => void
	onOpenStudio: (id: string) => void
	onToggleFavorite: (id: string) => void
	onDuplicate: (id: string) => void
	onDelete: (id: string) => void
}) {
	const tr = useTr()
	const {
		preset,
		active,
		isDirty,
		previewInk,
		onSelect,
		onOpenStudio,
		onToggleFavorite,
		onDuplicate,
		onDelete
	} = props
	const tipId = preset.tip.kind === 'bitmap' ? preset.tip.tipId : undefined
	const [bmpCanvas, setBmpCanvas] = useState<HTMLCanvasElement | null>(() =>
		getCachedBitmapAssetCanvas(tipId)
	)

	useEffect(() => {
		if (!tipId) {
			setBmpCanvas(null)
			return
		}
		const cached = getCachedBitmapAssetCanvas(tipId)
		if (cached) {
			setBmpCanvas(cached)
			return
		}
		let cancelled = false
		void loadBitmapAssetCanvas(tipId).then((c) => {
			if (!cancelled && c) setBmpCanvas(c)
		})
		return () => {
			cancelled = true
		}
	}, [tipId])

	const preview = useMemo(
		() => renderBrushStrokePreviewDataUrl(preset, 180, 28, previewInk, bmpCanvas),
		[preset, previewInk, bmpCanvas]
	)

	return (
		<div
			data-brush-preset-id={preset.id}
			data-active={active ? 'true' : undefined}
			onClick={() => onSelect(preset.id)}
			onDoubleClick={() => onOpenStudio(preset.id)}
			className={`group flex cursor-pointer flex-col gap-0.5 rounded-md border px-2 py-1.5 transition-colors ${
				active
					? 'bg-accent-soft/75 border-transparent'
					: 'bg-surface border-border-subtle hover:border-border-strong'
			}`}
		>
			<div className="flex items-center justify-between gap-1">
				<div className="flex min-w-0 items-center gap-1">
					<span
						className={`text-ink truncate text-[11px] ${active ? 'font-semibold' : 'font-medium'}`}
					>
						{preset.builtIn ? tr(preset.name) : preset.name}
					</span>
					{active && isDirty && (
						<span
							title={tr('Modified draft (click Studio → Reset or Save)')}
							className="bg-accent h-1.5 w-1.5 shrink-0 rounded-full"
						/>
					)}
					{preset.impasto.enabled && (
						<span className="bg-elevated text-accent-ink font-mono-num rounded px-1 text-[8.5px] font-semibold">
							3D
						</span>
					)}
					{preset.watercolor?.enabled &&
						(preset.watercolor.depositionMode === 'water-wet' ||
							preset.watercolor.depositionMode === 'water-push') && (
							<span className="bg-elevated text-ink-muted font-mono-num rounded px-1 text-[8.5px]">
								H2O
							</span>
						)}
					{preset.wet.enabled && (
						<span className="bg-elevated text-ink-muted font-mono-num rounded px-1 text-[8.5px]">
							{preset.wet.smudgeOnly ? tr('SMG') : tr('WET')}
						</span>
					)}
					{preset.dual.enabled && !preset.wet.enabled && (
						<span className="bg-elevated text-ink-muted font-mono-num rounded px-1 text-[8.5px]">
							{tr('DUAL')}
						</span>
					)}
					{preset.grain.enabled &&
						!preset.wet.enabled &&
						!preset.dual.enabled &&
						preset.sourceFormat === 'abr' && (
							<span className="bg-elevated text-ink-muted font-mono-num rounded px-1 text-[8.5px]">
								{tr('TEX')}
							</span>
						)}
					{preset.spectralBlend && !preset.wet.enabled && (
						<span className="bg-elevated text-ink-muted font-mono-num rounded px-1 text-[8.5px]">
							{tr('KM')}
						</span>
					)}
				</div>

				<div className="flex shrink-0 items-center gap-0.5">
					{preset.hotkey && (
						<span className="bg-well text-ink-muted font-mono-num rounded px-1 text-[9px]">
							{preset.hotkey}
						</span>
					)}
					<button
						type="button"
						onClick={(e) => {
							e.stopPropagation()
							onToggleFavorite(preset.id)
						}}
						title={tr('Toggle favorite')}
						className={`rounded p-0.5 ${
							preset.favorite ? 'text-accent' : 'text-ink-muted opacity-0 group-hover:opacity-100'
						}`}
					>
						<Star className={`h-3 w-3 ${preset.favorite ? 'fill-current' : ''}`} />
					</button>
					<button
						type="button"
						onClick={(e) => {
							e.stopPropagation()
							onDuplicate(preset.id)
						}}
						title={tr('Duplicate brush')}
						className="text-ink-muted hover:text-ink rounded p-0.5 opacity-0 group-hover:opacity-100"
					>
						<Plus className="h-3 w-3" />
					</button>
					{!preset.builtIn && (
						<button
							type="button"
							onClick={(e) => {
								e.stopPropagation()
								onDelete(preset.id)
							}}
							title={tr('Delete custom brush')}
							className="text-ink-muted hover:text-danger rounded p-0.5 opacity-0 group-hover:opacity-100"
						>
							<Trash2 className="h-3 w-3" />
						</button>
					)}
				</div>
			</div>

			{preview && (
				<div className="bg-well/45 rounded px-1 py-0.5">
					<img
						src={preview}
						alt=""
						className="h-6 w-full object-contain object-left opacity-95"
						draggable={false}
					/>
				</div>
			)}
		</div>
	)
})

export function BrushesPanel() {
	const tr = useTr()
	const presets = useBrushLibraryStore((s) => s.presets)
	const activePresetId = useBrushLibraryStore((s) => s.activePresetId)
	const isDirty = useBrushLibraryStore((s) => s.isDirty)
	const lastImportedPack = useBrushLibraryStore((s) => s.lastImportedPack)

	const selectPreset = useBrushLibraryStore((s) => s.selectPreset)
	const toggleFavorite = useBrushLibraryStore((s) => s.toggleFavorite)
	const duplicatePreset = useBrushLibraryStore((s) => s.duplicatePreset)
	const deletePreset = useBrushLibraryStore((s) => s.deletePreset)
	const deleteImportedPack = useBrushLibraryStore((s) => s.deleteImportedPack)
	const setBrushStudioOpen = useBrushLibraryStore((s) => s.setBrushStudioOpen)

	const colorScheme = useStudioStore((s) => s.settings.colorScheme)
	const setBrush = useStudioStore((s) => s.setBrush)
	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const showToast = useStudioStore((s) => s.showToast)
	const addBlankPaintLayer = useStudioStore((s) => s.addBlankPaintLayer)
	const updateLayer = useStudioStore((s) => s.updateLayer)

	const [folder, setFolder] = useState<FolderFilter>(() => {
		if (lastImportedPack && lastImportedPack.nonce > lastHandledImportNonce) {
			return 'imported'
		}
		return 'all'
	})
	const [packFilter, setPackFilter] = useState<string>(() => {
		if (lastImportedPack && lastImportedPack.nonce > lastHandledImportNonce) {
			return lastImportedPack.label || 'all'
		}
		return 'all'
	})
	const [query, setQuery] = useState('')
	const [visibleCount, setVisibleCount] = useState(INITIAL_PAGE_SIZE)
	const [dragOver, setDragOver] = useState(false)
	const fileInputRef = useRef<HTMLInputElement | null>(null)
	const listRef = useRef<HTMLDivElement | null>(null)

	useEffect(() => {
		if (!lastImportedPack || lastImportedPack.nonce <= lastHandledImportNonce) return
		lastHandledImportNonce = lastImportedPack.nonce
		setFolder('imported')
		setPackFilter(lastImportedPack.label || 'all')
		setQuery('')
		setVisibleCount(INITIAL_PAGE_SIZE)
		if (listRef.current) listRef.current.scrollTop = 0
	}, [lastImportedPack])

	const isLight =
		colorScheme === 'light' ||
		(colorScheme === 'system' &&
			typeof window !== 'undefined' &&
			!window.matchMedia('(prefers-color-scheme: dark)').matches)
	const previewInk = isLight ? '#251e18' : '#f0e7de'

	const importedPacks = useMemo(() => {
		const counts = new Map<string, number>()
		for (const p of presets) {
			if (p.folder !== 'imported') continue
			const label = p.folderLabel || 'Imported'
			counts.set(label, (counts.get(label) ?? 0) + 1)
		}
		return Array.from(counts.entries()).map(([label, count]) => ({ label, count }))
	}, [presets])

	const filtered = useMemo(() => {
		let base = presets
		if (folder === 'favorites') base = presets.filter((p) => p.favorite)
		else if (folder === 'imported') {
			base = presets.filter(
				(p) =>
					p.folder === 'imported' &&
					(packFilter === 'all' || (p.folderLabel || 'Imported') === packFilter)
			)
		} else if (folder !== 'all') {
			base = presets.filter((p) => p.folder === folder)
		}
		const q = query.trim().toLowerCase()
		if (!q) return base
		return base.filter(
			(p) =>
				p.name.toLowerCase().includes(q) ||
				(p.folderLabel && p.folderLabel.toLowerCase().includes(q)) ||
				(p.tags && p.tags.some((tag) => tag.toLowerCase().includes(q)))
		)
	}, [presets, folder, packFilter, query])

	useEffect(() => {
		setVisibleCount(INITIAL_PAGE_SIZE)
	}, [folder, packFilter, query])

	useEffect(() => {
		const container = listRef.current
		if (!container || !activePresetId) return
		const row = container.querySelector<HTMLElement>(
			`[data-brush-preset-id="${CSS.escape(activePresetId)}"]`
		)
		row?.scrollIntoView({ block: 'nearest' })
	}, [activePresetId])

	const visiblePresets = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount])

	const handleSelectBrush = (id: string) => {
		selectPreset(id)
		const found = presets.find((p) => p.id === id)
		if (found) {
			setBrush({
				size: found.tip.size,
				hardness: found.tip.hardness,
				opacity: found.opacity,
				flow: found.flow,
				spacing: found.tip.spacing,
				smoothing: found.stabilization.strength
			})
			setActiveTool('paint')
		}
	}

	const importBinaryEntries = async (
		entries: ReadonlyArray<{ name: string; bytes: Uint8Array }>
	) => {
		if (entries.length === 0) return
		const summary = await importBrushEntriesToLibrary(entries, (name) => {
			if (entries.length === 1) showToast(`Importing ${name}…`, 'info')
		})
		if (summary.totalImported > 0) {
			const detail =
				summary.tipCount > 0 || summary.grainCount > 0
					? ` (${summary.tipCount} tips, ${summary.grainCount} grains)`
					: ''
			showToast(
				`Imported ${summary.totalImported} brush${summary.totalImported > 1 ? 'es' : ''}${detail}`,
				'success'
			)
			setActiveTool('paint')
		} else if (summary.errorMessage) {
			showToast(summary.errorMessage, 'error')
		} else {
			showToast('No compatible brushes found in selected file.', 'error')
		}
	}

	const importFiles = async (files: readonly File[]) => {
		if (files.length === 0) return
		const entries: Array<{ name: string; bytes: Uint8Array }> = []
		for (const file of files) {
			try {
				entries.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })
			} catch (err) {
				showToast(err instanceof Error ? err.message : 'Failed to read brush file', 'error')
			}
		}
		await importBinaryEntries(entries)
	}

	const handleImportClick = async () => {
		const nativeFiles = await openBinaryFilesNative({
			description: 'Photoshop & ImageLab Brush Packs (.abr, .ilbr)',
			extensions: ['abr', 'ilbr', 'imagelab-brush', 'zip'],
			multiple: true
		})
		if (nativeFiles !== null) {
			if (nativeFiles.length > 0) {
				await importBinaryEntries(nativeFiles.map((f) => ({ name: f.name, bytes: f.bytes })))
			}
			return
		}
		fileInputRef.current?.click()
	}

	const handleExportImagelab = async () => {
		const target = filtered.length > 0 ? filtered : presets
		const bytes = exportImagelabBrushBundle(target, listBrushBitmapAssets())
		await saveBinaryFile({
			filename: `imagelab-brushes.${BRUSH_FILE_EXT}`,
			bytes,
			description: 'ImageLab Brush Bundle',
			mime: 'application/zip',
			extensions: [BRUSH_FILE_EXT]
		})
		showToast(`Exported ${target.length} brushes (.${BRUSH_FILE_EXT})`, 'success')
	}

	const handleExportAbr = async () => {
		const target = filtered.length > 0 ? filtered : presets
		const rawAssets = new Map<string, RawGrayscaleBitmap>()
		const allAssets = listBrushBitmapAssets()
		await Promise.all(
			allAssets.map(
				(asset) =>
					new Promise<void>((resolve) => {
						const img = new Image()
						img.onload = () => {
							const c = document.createElement('canvas')
							c.width = img.naturalWidth || asset.width
							c.height = img.naturalHeight || asset.height
							const ctx = c.getContext('2d')
							if (ctx && c.width > 0 && c.height > 0) {
								ctx.drawImage(img, 0, 0)
								const data = ctx.getImageData(0, 0, c.width, c.height).data
								const gray = new Uint8Array(c.width * c.height)
								for (let i = 0; i < c.width * c.height; i++) {
									// Tips live in alpha; grains live in red/luma channel
									gray[i] = asset.kind === 'grain' ? (data[i * 4] ?? 0) : (data[i * 4 + 3] ?? 0)
								}
								rawAssets.set(asset.id, { width: c.width, height: c.height, gray })
							}
							resolve()
						}
						img.onerror = () => resolve()
						img.src = asset.dataUrl
					})
			)
		)
		const bytes = exportAbrV6Binary(target, rawAssets)
		await saveBinaryFile({
			filename: 'imagelab-brushes.abr',
			bytes,
			description: 'Photoshop Brush Pack (.abr)',
			mime: 'application/octet-stream',
			extensions: ['abr']
		})
		showToast(`Exported ${target.length} brushes (.abr v6.2)`, 'success')
	}

	const handleNewVectorInkLayer = () => {
		const newId = addBlankPaintLayer()
		const st = useStudioStore.getState()
		const doc = st.documents.find((d) => d.id === st.activeDocId)
		const selId = newId || doc?.selectedLayerId
		if (selId) {
			updateLayer(selId, { name: 'Vector Ink', vectorBrushStrokes: [] }, false)
		}
		setActiveTool('paint')
		showToast('Created Editable Vector Brush Layer', 'info')
	}

	const onDrop = (e: DragEvent<HTMLDivElement>) => {
		setDragOver(false)
		// Snapshot File[] synchronously before browser clears DataTransfer after event dispatch!
		const dropped = Array.from(e.dataTransfer.files)
		const brushDropped = dropped.filter(
			(f) => isBrushPackFileName(f.name) || f.name.toLowerCase().endsWith('.zip')
		)
		if (brushDropped.length === 0) return
		e.preventDefault()
		e.stopPropagation()
		void importFiles(brushDropped)
	}

	const importedCount = useMemo(
		() => presets.reduce((acc, p) => acc + (p.folder === 'imported' ? 1 : 0), 0),
		[presets]
	)

	return (
		<div
			data-brush-dropzone="true"
			onDragOver={(e) => {
				e.preventDefault()
				e.dataTransfer.dropEffect = 'copy'
				setDragOver(true)
			}}
			onDragLeave={() => setDragOver(false)}
			onDrop={onDrop}
			className={`flex h-full min-h-0 flex-1 flex-col overflow-hidden ${
				dragOver ? 'ring-accent/60 bg-accent-soft/20 ring-2' : ''
			}`}
		>
			{/* Header Actions */}
			<div className="border-border-subtle flex shrink-0 items-center justify-between gap-1 border-b px-2 py-1.5">
				<div className="flex items-center gap-1">
					<button
						type="button"
						onClick={() => setBrushStudioOpen(true)}
						className="ds-btn ds-btn-primary h-6 gap-1 px-2 text-[10.5px]"
						title={tr('Open full Brush Studio with live GPU scratchpad')}
					>
						<SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Studio')}</span>
					</button>
					<button
						type="button"
						onClick={handleNewVectorInkLayer}
						className="ds-btn ds-btn-secondary h-6 gap-1 px-1.5 text-[10px]"
						title={tr('New editable Vector Brush Layer (pinch width & intersect erase)')}
					>
						<Layers className="h-3 w-3" aria-hidden="true" />
						<span>{tr('+ Vec')}</span>
					</button>
				</div>

				<div className="flex shrink-0 items-center gap-0.5">
					<input
						ref={fileInputRef}
						id="brush-lib-import"
						name="brushImport"
						type="file"
						accept={BRUSH_FILE_ACCEPT}
						multiple
						className="hidden"
						onChange={(e) => {
							// Snapshot File[] BEFORE resetting e.target.value (which clears live FileList!)
							const picked = Array.from(e.target.files ?? [])
							e.target.value = ''
							if (picked.length > 0) void importFiles(picked)
						}}
					/>
					<button
						type="button"
						onClick={() => void handleImportClick()}
						title={tr('Import Photoshop .abr or .ilbr (.imagelab-brush) pack')}
						className="ds-btn ds-btn-secondary h-6 gap-1 px-1.5 text-[10px]"
					>
						<Upload className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Import')}</span>
					</button>
					<button
						type="button"
						onClick={() => void handleExportImagelab()}
						title={tr('Export lossless .ilbr brush bundle')}
						className="text-ink-muted hover:bg-hover hover:text-ink flex h-6 w-5 items-center justify-center rounded"
					>
						<Download className="h-3 w-3" aria-hidden="true" />
					</button>
					<button
						type="button"
						onClick={() => void handleExportAbr()}
						title={tr('Export Photoshop .abr (v6)')}
						className="text-ink-muted hover:bg-hover hover:text-ink font-mono-num flex h-6 items-center justify-center rounded px-1 text-[9px] font-semibold"
					>
						{tr('↓ABR')}
					</button>
				</div>
			</div>

			{/* Folder Filter Chips (imported .ABR surfaces right next to All & ★ so it is never hidden off-scroll!) */}
			<div className="border-border-subtle flex shrink-0 [scrollbar-width:none] flex-nowrap items-center gap-1 overflow-x-auto border-b px-2 py-1.5">
				<button
					type="button"
					onClick={() => setFolder('all')}
					className={`h-5 shrink-0 rounded px-1.5 text-[10px] whitespace-nowrap transition-colors ${
						folder === 'all'
							? 'bg-accent-soft text-accent-ink font-medium'
							: 'text-ink-muted hover:bg-hover hover:text-ink'
					}`}
				>
					{tr('All')}
				</button>
				<button
					type="button"
					onClick={() => setFolder('favorites')}
					title={tr('Favorites')}
					className={`flex h-5 shrink-0 items-center gap-0.5 rounded px-1.5 text-[10px] whitespace-nowrap transition-colors ${
						folder === 'favorites'
							? 'bg-accent-soft text-accent-ink font-medium'
							: 'text-ink-muted hover:bg-hover hover:text-ink'
					}`}
				>
					<Star className="h-2.5 w-2.5" aria-hidden="true" />
				</button>
				{importedCount > 0 && (
					<button
						type="button"
						onClick={() => setFolder('imported')}
						title={tr('Imported .ABR Packs')}
						className={`h-5 shrink-0 rounded px-1.5 text-[10px] whitespace-nowrap transition-colors ${
							folder === 'imported'
								? 'bg-accent-soft text-accent-ink font-medium'
								: 'text-ink-muted hover:bg-hover hover:text-ink'
						}`}
					>
						{tr('.ABR')} {importedCount}
					</button>
				)}
				{BRUSH_FOLDERS.map((f) => {
					if (f.id === 'imported') return null
					const count = presets.filter((p) => p.folder === f.id).length
					if (count === 0 && f.id === 'custom') return null
					const shortLabel =
						f.id === 'inking'
							? tr('Ink')
							: f.id === 'sketch-dry'
								? tr('Dry')
								: f.id === 'paint-oil'
									? tr('Oil')
									: f.id === 'blend-wet'
										? tr('Wet')
										: f.id === 'texture-fx'
											? 'FX'
											: tr('Custom')
					return (
						<button
							key={f.id}
							type="button"
							onClick={() => setFolder(f.id)}
							title={tr(f.label)}
							className={`h-5 shrink-0 rounded px-1.5 text-[10px] whitespace-nowrap transition-colors ${
								folder === f.id
									? 'bg-accent-soft text-accent-ink font-medium'
									: 'text-ink-muted hover:bg-hover hover:text-ink'
							}`}
						>
							{shortLabel}
						</button>
					)
				})}
			</div>

			{/* Compact Search & Imported Pack Selector (shown when mega-packs or .ABR tab active) */}
			{(presets.length > 28 || folder === 'imported') && (
				<div className="border-border-subtle flex shrink-0 flex-col gap-1 border-b px-2 py-1">
					<div className="bg-surface border-border-subtle flex h-6 items-center gap-1 rounded border px-1.5">
						<Search className="text-ink-muted h-3 w-3 shrink-0" aria-hidden="true" />
						<input
							id="brush-lib-search"
							name="brushSearch"
							type="text"
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							placeholder={`Filter ${filtered.length} brushes...`}
							className="text-ink placeholder:text-ink-muted/70 min-w-0 flex-1 bg-transparent text-[10.5px] outline-none"
						/>
						{query && (
							<button
								type="button"
								onClick={() => setQuery('')}
								title={tr('Clear filter')}
								className="text-ink-muted hover:text-ink"
							>
								<X className="h-3 w-3" />
							</button>
						)}
					</div>
					{folder === 'imported' && importedPacks.length > 0 && (
						<div className="flex [scrollbar-width:none] items-center gap-1 overflow-x-auto">
							<button
								type="button"
								onClick={() => setPackFilter('all')}
								className={`h-4.5 shrink-0 rounded px-1.5 text-[9.5px] whitespace-nowrap ${
									packFilter === 'all'
										? 'bg-accent-soft text-accent-ink font-medium'
										: 'text-ink-muted hover:bg-hover hover:text-ink'
								}`}
							>
								{tr('All (')}
								{importedPacks.reduce((acc, p) => acc + p.count, 0)})
							</button>
							{importedPacks.map((pack) => (
								<div key={pack.label} className="flex shrink-0 items-center gap-0.5">
									<button
										type="button"
										onClick={() => setPackFilter(pack.label)}
										className={`h-4.5 rounded px-1.5 text-[9.5px] whitespace-nowrap ${
											packFilter === pack.label
												? 'bg-accent-soft text-accent-ink font-medium'
												: 'text-ink-muted hover:bg-hover hover:text-ink'
										}`}
									>
										{pack.label} ({pack.count})
									</button>
									<button
										type="button"
										title={`Remove ${pack.label}`}
										onClick={() => {
											deleteImportedPack(pack.label)
											if (packFilter === pack.label) setPackFilter('all')
											showToast(`Removed ${pack.label}`, 'info')
										}}
										className="text-ink-muted hover:text-danger rounded p-0.5"
									>
										<X className="h-2.5 w-2.5" />
									</button>
								</div>
							))}
						</div>
					)}
				</div>
			)}

			{/* Windowed Preset Stroke Preview List */}
			<div
				ref={listRef}
				className="min-h-0 flex-1 space-y-1 overflow-y-auto p-1.5"
				onScroll={(e) => {
					const el = e.currentTarget
					if (
						visibleCount < filtered.length &&
						el.scrollHeight - el.scrollTop - el.clientHeight < 240
					) {
						setVisibleCount((c) => Math.min(filtered.length, c + PAGE_STEP))
					}
				}}
			>
				{folder === 'all' && importedCount > 0 && !query.trim() && (
					<button
						type="button"
						onClick={() => {
							setFolder('imported')
							setPackFilter('all')
						}}
						className="bg-accent-soft/75 text-accent-ink hover:bg-accent-soft flex w-full items-center justify-between rounded-md px-2 py-1 text-[10.5px] font-medium transition-colors"
					>
						<span className="truncate">
							{tr('Imported .ABR (')}
							{importedPacks.length} {importedPacks.length === 1 ? 'pack' : tr('packs')})
						</span>
						<span className="font-mono-num shrink-0 font-semibold">{importedCount} →</span>
					</button>
				)}
				{visiblePresets.map((preset) => (
					<BrushPresetRow
						key={preset.id}
						preset={preset}
						active={preset.id === activePresetId}
						isDirty={isDirty}
						previewInk={previewInk}
						onSelect={handleSelectBrush}
						onOpenStudio={(id) => {
							handleSelectBrush(id)
							setBrushStudioOpen(true)
						}}
						onToggleFavorite={toggleFavorite}
						onDuplicate={duplicatePreset}
						onDelete={deletePreset}
					/>
				))}
				{visibleCount < filtered.length && (
					<button
						type="button"
						onClick={() => setVisibleCount((c) => Math.min(filtered.length, c + PAGE_STEP))}
						className="ds-btn ds-btn-secondary h-7 w-full text-[10.5px]"
					>
						{tr('Show more (')}
						{filtered.length - visibleCount} {tr('remaining)')}
					</button>
				)}
				{filtered.length === 0 && (
					<div className="text-ink-muted py-6 text-center text-[11px]">
						{tr('Drop `.abr` or `.ilbr` files here.')}
					</div>
				)}
			</div>
		</div>
	)
}
