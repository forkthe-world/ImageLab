// Dockable Brushes Library Panel (Surface 2 of Three-Surface Pro Flow)
// ---------------------------------------------------------------------
// Description: Compact Atelier brush library with folder filters, live S-curve
// stroke thumbnails, favorites, per-preset hotkeys, .abr / .ilbr
// drag-drop import, .abr / .ilbr export, and + Vector Ink Layer action.

import { Download, Layers, Plus, SlidersHorizontal, Star, Trash2, Upload } from 'lucide-react'
import { type DragEvent, useMemo, useRef, useState } from 'react'
import { BRUSH_FILE_ACCEPT, BRUSH_FILE_EXT, isBrushBundleFileName } from '../../../lib/container'
import {
	exportAbrV6Binary,
	exportImagelabBrushBundle,
	type RawGrayscaleBitmap
} from '../../../lib/brush/abrExporter'
import { parseAbrFile, parseImagelabBrushBundle } from '../../../lib/brush/abrParser'
import { useBrushLibraryStore } from '../../../lib/brush/brushLibraryStore'
import {
	listBrushBitmapAssets,
	renderBrushStrokePreviewDataUrl
} from '../../../lib/brush/brushTextures'
import { BRUSH_FOLDERS, type BrushFolderId } from '../../../lib/brush/brushTypes'
import { saveBinaryFile } from '../../../lib/platform'
import { useStudioStore } from '../../../store/studioStore'

type FolderFilter = 'all' | 'favorites' | BrushFolderId

export function BrushesPanel() {
	const presets = useBrushLibraryStore((s) => s.presets)
	const activePresetId = useBrushLibraryStore((s) => s.activePresetId)
	const isDirty = useBrushLibraryStore((s) => s.isDirty)

	const selectPreset = useBrushLibraryStore((s) => s.selectPreset)
	const toggleFavorite = useBrushLibraryStore((s) => s.toggleFavorite)
	const duplicatePreset = useBrushLibraryStore((s) => s.duplicatePreset)
	const deletePreset = useBrushLibraryStore((s) => s.deletePreset)
	const importPresetsAndAssets = useBrushLibraryStore((s) => s.importPresetsAndAssets)
	const setBrushStudioOpen = useBrushLibraryStore((s) => s.setBrushStudioOpen)

	const colorScheme = useStudioStore((s) => s.settings.colorScheme)
	const setBrush = useStudioStore((s) => s.setBrush)
	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const showToast = useStudioStore((s) => s.showToast)
	const addBlankPaintLayer = useStudioStore((s) => s.addBlankPaintLayer)
	const updateLayer = useStudioStore((s) => s.updateLayer)

	const [folder, setFolder] = useState<FolderFilter>('all')
	const [dragOver, setDragOver] = useState(false)
	const fileInputRef = useRef<HTMLInputElement | null>(null)

	const isLight =
		colorScheme === 'light' ||
		(colorScheme === 'system' &&
			typeof window !== 'undefined' &&
			!window.matchMedia('(prefers-color-scheme: dark)').matches)
	const previewInk = isLight ? '#251e18' : '#f0e7de'

	const filtered = useMemo(() => {
		if (folder === 'favorites') return presets.filter((p) => p.favorite)
		if (folder === 'all') return presets
		return presets.filter((p) => p.folder === folder)
	}, [presets, folder])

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

	const importFiles = async (files: FileList | File[]) => {
		let totalImported = 0
		let tipCount = 0
		let grainCount = 0
		for (const file of Array.from(files)) {
			const lower = file.name.toLowerCase()
			try {
				const bytes = new Uint8Array(await file.arrayBuffer())
				if (lower.endsWith('.abr')) {
					const parsed = parseAbrFile(bytes, file.name.replace(/\.abr$/i, ''))
					totalImported += importPresetsAndAssets(parsed.presets, parsed.assets)
					tipCount += parsed.assets.filter((a) => a.kind === 'tip').length
					grainCount += parsed.assets.filter((a) => a.kind === 'grain').length
					if (parsed.warnings.length > 0 && parsed.presets.length === 0) {
						showToast(parsed.warnings[0]!, 'error')
					}
				} else if (isBrushBundleFileName(lower) || lower.endsWith('.zip')) {
					const parsed = parseImagelabBrushBundle(bytes)
					totalImported += importPresetsAndAssets(parsed.presets, parsed.assets)
					tipCount += parsed.assets.filter((a) => a.kind === 'tip').length
					grainCount += parsed.assets.filter((a) => a.kind === 'grain').length
				}
			} catch (err) {
				showToast(err instanceof Error ? err.message : 'Brush import failed', 'error')
			}
		}
		if (totalImported > 0) {
			const detail =
				tipCount > 0 || grainCount > 0 ? ` (${tipCount} tips, ${grainCount} grains)` : ''
			showToast(
				`Imported ${totalImported} brush${totalImported > 1 ? 'es' : ''}${detail}`,
				'success'
			)
			setFolder('imported')
		}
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
		e.preventDefault()
		setDragOver(false)
		if (e.dataTransfer.files.length > 0) {
			void importFiles(e.dataTransfer.files)
		}
	}

	return (
		<div
			onDragOver={(e) => {
				e.preventDefault()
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
						title="Open full Brush Studio with live GPU scratchpad"
					>
						<SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
						<span>Studio</span>
					</button>
					<button
						type="button"
						onClick={handleNewVectorInkLayer}
						className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10.5px]"
						title="New editable Vector Brush Layer (pinch width & intersect erase)"
					>
						<Layers className="h-3 w-3" aria-hidden="true" />
						<span>+ Vec Ink</span>
					</button>
				</div>

				<div className="flex items-center gap-0.5">
					<input
						ref={fileInputRef}
						id="brush-lib-import"
						name="brushImport"
						type="file"
						accept={BRUSH_FILE_ACCEPT}
						multiple
						className="hidden"
						onChange={(e) => {
							if (e.target.files) void importFiles(e.target.files)
							e.target.value = ''
						}}
					/>
					<button
						type="button"
						onClick={() => fileInputRef.current?.click()}
						title="Import Photoshop .abr or .ilbr (.imagelab-brush) pack"
						className="text-ink-muted hover:bg-hover hover:text-ink flex h-6 w-6 items-center justify-center rounded"
					>
						<Upload className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
					<button
						type="button"
						onClick={() => void handleExportImagelab()}
						title="Export lossless .ilbr brush bundle"
						className="text-ink-muted hover:bg-hover hover:text-ink flex h-6 w-6 items-center justify-center rounded"
					>
						<Download className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
					<button
						type="button"
						onClick={() => void handleExportAbr()}
						title="Export Photoshop .abr (v6)"
						className="text-ink-muted hover:bg-hover hover:text-ink font-mono-num flex h-6 items-center justify-center rounded px-1 text-[9.5px] font-semibold"
					>
						.ABR
					</button>
				</div>
			</div>

			{/* Folder Filter Chips (single clean scrollable row, zero orphan wraps) */}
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
					All
				</button>
				<button
					type="button"
					onClick={() => setFolder('favorites')}
					title="Favorites"
					className={`flex h-5 shrink-0 items-center gap-0.5 rounded px-1.5 text-[10px] whitespace-nowrap transition-colors ${
						folder === 'favorites'
							? 'bg-accent-soft text-accent-ink font-medium'
							: 'text-ink-muted hover:bg-hover hover:text-ink'
					}`}
				>
					<Star className="h-2.5 w-2.5" aria-hidden="true" />
				</button>
				{BRUSH_FOLDERS.map((f) => {
					const count = presets.filter((p) => p.folder === f.id).length
					if (count === 0 && (f.id === 'imported' || f.id === 'custom')) return null
					const shortLabel =
						f.id === 'inking'
							? 'Ink'
							: f.id === 'sketch-dry'
								? 'Dry'
								: f.id === 'paint-oil'
									? 'Oil'
									: f.id === 'blend-wet'
										? 'Wet'
										: f.id === 'texture-fx'
											? 'FX'
											: f.id === 'imported'
												? '.ABR'
												: 'Custom'
					return (
						<button
							key={f.id}
							type="button"
							onClick={() => setFolder(f.id)}
							title={f.label}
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

			{/* Preset Stroke Preview List */}
			<div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-1.5">
				{filtered.map((preset) => {
					const active = preset.id === activePresetId
					const preview = renderBrushStrokePreviewDataUrl(preset, 180, 28, previewInk)
					return (
						<div
							key={preset.id}
							onClick={() => handleSelectBrush(preset.id)}
							onDoubleClick={() => {
								handleSelectBrush(preset.id)
								setBrushStudioOpen(true)
							}}
							className={`group flex cursor-pointer flex-col gap-0.5 rounded-md border px-2 py-1.5 transition-colors ${
								active
									? 'border-transparent bg-accent-soft/60'
									: 'bg-surface border-border-subtle hover:border-border-strong'
							}`}
						>
							<div className="flex items-center justify-between gap-1">
								<div className="flex min-w-0 items-center gap-1">
									<span className="text-ink truncate text-[11px] font-medium">{preset.name}</span>
									{active && isDirty && (
										<span
											title="Modified draft (click Studio → Reset or Save)"
											className="bg-accent h-1.5 w-1.5 shrink-0 rounded-full"
										/>
									)}
									{preset.impasto.enabled && (
										<span className="bg-elevated text-accent-ink font-mono-num rounded px-1 text-[8.5px] font-semibold">
											3D
										</span>
									)}
									{preset.wet.enabled && (
										<span className="bg-elevated text-ink-muted font-mono-num rounded px-1 text-[8.5px]">
											{preset.wet.smudgeOnly ? 'SMG' : 'WET'}
										</span>
									)}
									{preset.spectralBlend && !preset.wet.enabled && (
										<span className="bg-elevated text-ink-muted font-mono-num rounded px-1 text-[8.5px]">
											KM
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
											toggleFavorite(preset.id)
										}}
										title="Toggle favorite"
										className={`rounded p-0.5 ${
											preset.favorite
												? 'text-accent'
												: 'text-ink-muted opacity-0 group-hover:opacity-100'
										}`}
									>
										<Star className={`h-3 w-3 ${preset.favorite ? 'fill-current' : ''}`} />
									</button>
									<button
										type="button"
										onClick={(e) => {
											e.stopPropagation()
											duplicatePreset(preset.id)
										}}
										title="Duplicate brush"
										className="text-ink-muted hover:text-ink rounded p-0.5 opacity-0 group-hover:opacity-100"
									>
										<Plus className="h-3 w-3" />
									</button>
									{!preset.builtIn && (
										<button
											type="button"
											onClick={(e) => {
												e.stopPropagation()
												deletePreset(preset.id)
											}}
											title="Delete custom brush"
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
				})}
				{filtered.length === 0 && (
					<div className="text-ink-muted py-6 text-center text-[11px]">
						Drop `.abr` or `.ilbr` files here.
					</div>
				)}
			</div>
		</div>
	)
}
