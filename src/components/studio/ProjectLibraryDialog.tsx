// Local Project Library & Starter Gallery (<dialog>)
// --------------------------------------------------
// Description: Native modal project manager for locally stored .imagelab snapshots in IndexedDB
// with thumbnails, search, inline rename, duplicate, .ilb backup export, delete, live storage
// usage readout, and 1-click curated starter scenes.

import {
	Check,
	Copy,
	Download,
	FolderOpen,
	HardDrive,
	Pencil,
	Plus,
	Save,
	Search,
	Sparkles,
	Trash2,
	X
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../lib/i18n'
import {
	duplicateProjectInLibrary,
	estimateLocalStorageUsage,
	exportProjectFromLibrary,
	filterLibraryProjects,
	formatStorageBytes,
	listLibraryProjects,
	openProjectFromLibrary,
	removeProjectFromLibrary,
	renameProjectInLibrary,
	saveDocumentToLibrary,
	type LibraryProjectSummary
} from '../../lib/projectLibrary'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { useNativeDialog } from './useNativeDialog'
import { getActiveCompositor } from './Viewport'

type StarterKey = 'mug' | 'sol' | 'sticker' | 'neon' | 'blank'

const STARTERS: ReadonlyArray<{
	id: StarterKey
	i18nKey: 'loadMugDemo' | 'loadSolDemo' | 'loadStickerDemo' | 'loadNeonDemo' | 'blankCanvas'
	meta: string
	thumb?: string
}> = [
	{ id: 'mug', i18nKey: 'loadMugDemo', meta: '3D PBR · 1024×1024', thumb: '/demo/mug-rgba.png' },
	{ id: 'sol', i18nKey: 'loadSolDemo', meta: '3-Layer · 1024×1024', thumb: '/demo/sol-bg.jpg' },
	{
		id: 'sticker',
		i18nKey: 'loadStickerDemo',
		meta: 'Flatlay FX · 1024×1024',
		thumb: '/demo/desk-linen.jpg'
	},
	{
		id: 'neon',
		i18nKey: 'loadNeonDemo',
		meta: 'Nocturne · 1024×1024',
		thumb: '/demo/nocturne-bar.jpg'
	},
	{ id: 'blank', i18nKey: 'blankCanvas', meta: 'Empty Artboard' }
]

async function captureActiveDocThumb(doc: ReturnType<typeof getActiveDocument>): Promise<{
	dataUrl?: string
	pngBytes?: Uint8Array
}> {
	try {
		const comp = getActiveCompositor()
		if (!comp || typeof document === 'undefined') return {}
		const blob = await comp.exportCompositedBlob(doc, 'image/png', 0.9, false)
		const bmp = await createImageBitmap(blob)
		const scale = Math.min(1, 320 / Math.max(1, bmp.width, bmp.height))
		const c = document.createElement('canvas')
		c.width = Math.max(32, Math.round(bmp.width * scale))
		c.height = Math.max(32, Math.round(bmp.height * scale))
		c.getContext('2d')?.drawImage(bmp, 0, 0, c.width, c.height)
		bmp.close()
		const dataUrl = c.toDataURL('image/webp', 0.82)
		const pngBlob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'))
		const pngBytes = pngBlob ? new Uint8Array(await pngBlob.arrayBuffer()) : undefined
		return { dataUrl, pngBytes }
	} catch {
		return {}
	}
}

function formatRelativeDate(ts: number): string {
	const diff = Math.max(0, Date.now() - ts)
	const mins = Math.floor(diff / 60000)
	if (mins < 1) return 'Just now'
	if (mins < 60) return `${mins}m ago`
	const hrs = Math.floor(mins / 60)
	if (hrs < 24) return `${hrs}h ago`
	const days = Math.floor(hrs / 24)
	if (days < 30) return `${days}d ago`
	return new Date(ts).toLocaleDateString()
}

export function ProjectLibraryDialog() {
	const t = useT()
	const open = useStudioStore((s) => s.projectLibraryOpen)
	const setOpen = useStudioStore((s) => s.setProjectLibraryOpen)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const addDocument = useStudioStore((s) => s.addDocument)
	const initDemo = useStudioStore((s) => s.initDemo)
	const setNewDocOpen = useStudioStore((s) => s.setNewDocOpen)
	const showToast = useStudioStore((s) => s.showToast)

	const dialogRef = useRef<HTMLDialogElement>(null)
	useNativeDialog(dialogRef, open, () => setOpen(false))

	const [projects, setProjects] = useState<LibraryProjectSummary[]>([])
	const [loading, setLoading] = useState(false)
	const [saving, setSaving] = useState(false)
	const [query, setQuery] = useState('')
	const [storageInfo, setStorageInfo] = useState<{ usageBytes: number; quotaBytes: number } | null>(
		null
	)
	const [renamingId, setRenamingId] = useState<string | null>(null)
	const [renameDraft, setRenameDraft] = useState('')

	const refresh = useCallback(async () => {
		setLoading(true)
		try {
			const [list, est] = await Promise.all([listLibraryProjects(), estimateLocalStorageUsage()])
			setProjects(list)
			setStorageInfo(est)
		} finally {
			setLoading(false)
		}
	}, [])

	useEffect(() => {
		if (open) {
			setQuery('')
			setRenamingId(null)
			void refresh()
		}
	}, [open, refresh])

	const filtered = useMemo(() => filterLibraryProjects(projects, query), [projects, query])

	const handleSaveActive = async () => {
		if (saving) return
		setSaving(true)
		try {
			const thumb = await captureActiveDocThumb(activeDoc)
			const saved = await saveDocumentToLibrary(activeDoc, {
				thumbnailDataUrl: thumb.dataUrl,
				thumbnailPngBytes: thumb.pngBytes
			})
			await refresh()
			showToast(`Saved "${saved.name}" to library`, 'success')
		} catch (err) {
			showToast(err instanceof Error ? err.message : 'Save to library failed', 'error')
		} finally {
			setSaving(false)
		}
	}

	const handleOpenProject = async (id: string) => {
		try {
			const loaded = await openProjectFromLibrary(id)
			if (!loaded) {
				showToast(t('openFailed'), 'error')
				return
			}
			const existingDocs = useStudioStore.getState().documents
			if (existingDocs.some((d) => d.id === loaded.id)) {
				loaded.id = `doc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
			}
			addDocument(loaded)
			dialogRef.current?.close()
		} catch (err) {
			showToast(err instanceof Error ? err.message : t('openFailed'), 'error')
		}
	}

	const handleCommitRename = async () => {
		if (!renamingId) return
		const trimmed = renameDraft.trim()
		setRenamingId(null)
		if (!trimmed) return
		await renameProjectInLibrary(renamingId, trimmed)
		await refresh()
	}

	const handleDuplicate = async (id: string) => {
		const copy = await duplicateProjectInLibrary(id)
		if (copy) {
			await refresh()
			showToast(`Duplicated "${copy.name}"`, 'success')
		}
	}

	const handleExport = async (id: string) => {
		const ok = await exportProjectFromLibrary(id)
		if (ok) showToast('Exported .ilb backup', 'success')
	}

	const handleDelete = async (id: string, name: string) => {
		await removeProjectFromLibrary(id)
		await refresh()
		showToast(`Removed "${name}" from library`, 'info')
	}

	const handleStarter = (id: StarterKey) => {
		dialogRef.current?.close()
		if (id === 'blank') {
			setNewDocOpen(true)
		} else {
			void initDemo(id)
		}
	}

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="project-library-title"
			className="w-[min(860px,94vw)] max-w-[860px]"
		>
			<div className="border-border-subtle flex items-center justify-between gap-3 border-b px-4 py-2.5">
				<div className="flex min-w-0 items-center gap-2">
					<FolderOpen className="text-accent h-4 w-4 shrink-0" aria-hidden="true" />
					<h1 id="project-library-title" className="truncate text-[13.5px] font-semibold">
						{t('libraryTitle')}
					</h1>
					{storageInfo && (
						<span className="border-border-subtle bg-well text-ink-muted font-mono-num hidden items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] sm:inline-flex">
							<HardDrive className="h-2.5 w-2.5" aria-hidden="true" />
							<span>
								{t('libraryStorageUsed')}: {formatStorageBytes(storageInfo.usageBytes)}
							</span>
						</span>
					)}
				</div>

				<div className="flex items-center gap-2">
					<button
						type="button"
						disabled={saving}
						onClick={() => void handleSaveActive()}
						className="ds-btn ds-btn-primary h-7 gap-1.5 px-2.5 text-[11px] disabled:opacity-50"
					>
						<Save className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{saving ? '…' : t('librarySaveCurrent')}</span>
					</button>
					<button
						type="button"
						aria-label={t('close')}
						onClick={() => dialogRef.current?.close()}
						className="text-ink-muted hover:bg-hover hover:text-ink rounded p-1"
					>
						<X className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
				</div>
			</div>

			<div className="max-h-[72vh] space-y-4 overflow-y-auto p-4 text-xs">
				{/* Starter Scenes */}
				<section className="space-y-2">
					<div className="text-ink-muted flex items-center gap-1.5 text-[10px] font-semibold tracking-wider uppercase">
						<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
						<span>{t('libraryStarterScenes')}</span>
					</div>
					<div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
						{STARTERS.map((st) => (
							<button
								key={st.id}
								type="button"
								onClick={() => handleStarter(st.id)}
								className="border-border-subtle bg-surface hover:border-border-strong hover:bg-hover/40 group flex flex-col overflow-hidden rounded-[6px] border text-left transition-colors"
							>
								<div className="bg-well flex h-[62px] w-full items-center justify-center overflow-hidden">
									{st.thumb ? (
										<img
											src={st.thumb}
											alt={t(st.i18nKey)}
											loading="lazy"
											className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
										/>
									) : (
										<Plus className="text-accent h-5 w-5" aria-hidden="true" />
									)}
								</div>
								<div className="px-2 py-1.5">
									<div className="text-ink truncate text-[11px] font-medium">{t(st.i18nKey)}</div>
									<div className="text-ink-faint font-mono-num truncate text-[9.5px]">
										{st.meta}
									</div>
								</div>
							</button>
						))}
					</div>
				</section>

				{/* Saved Local Projects */}
				<section className="space-y-2">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<span className="text-ink-muted text-[10px] font-semibold tracking-wider uppercase">
							{t('librarySavedProjects')} ({filtered.length})
						</span>
						<div className="relative w-52">
							<Search
								className="text-ink-faint pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2"
								aria-hidden="true"
							/>
							<input
								type="search"
								value={query}
								onChange={(e) => setQuery(e.target.value)}
								placeholder={t('librarySearchPlaceholder')}
								aria-label={t('librarySearchPlaceholder')}
								className="bg-surface border-border-subtle h-6 w-full rounded border pr-2 pl-6 text-[11px]"
							/>
						</div>
					</div>

					{loading ? (
						<div className="text-ink-faint py-8 text-center text-[11px]">…</div>
					) : filtered.length === 0 ? (
						<div className="border-border-subtle bg-well/40 text-ink-muted rounded-[6px] border border-dashed px-4 py-7 text-center text-[11px]">
							{t('libraryEmpty')}
						</div>
					) : (
						<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
							{filtered.map((proj) => {
								const isRenaming = renamingId === proj.id
								return (
									<div
										key={proj.id}
										className="border-border-subtle bg-surface hover:border-border-strong group flex flex-col overflow-hidden rounded-[6px] border transition-colors"
									>
										<button
											type="button"
											onClick={() => void handleOpenProject(proj.id)}
											className="checker-bg relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden"
										>
											{proj.thumbnailDataUrl ? (
												<img
													src={proj.thumbnailDataUrl}
													alt={proj.name}
													className="h-full w-full object-contain"
												/>
											) : (
												<span className="text-ink-faint font-mono text-[10px]">
													{proj.width}×{proj.height}
												</span>
											)}
										</button>

										<div className="border-border-subtle space-y-1.5 border-t p-2">
											{isRenaming ? (
												<div className="flex items-center gap-1">
													<input
														type="text"
														autoFocus
														value={renameDraft}
														onChange={(e) => setRenameDraft(e.target.value)}
														onKeyDown={(e) => {
															if (e.key === 'Enter') void handleCommitRename()
															if (e.key === 'Escape') setRenamingId(null)
														}}
														onBlur={() => void handleCommitRename()}
														className="bg-panel border-border-strong h-5 min-w-0 flex-1 rounded border px-1.5 text-[11px]"
													/>
													<button
														type="button"
														aria-label={t('libraryRename')}
														onClick={() => void handleCommitRename()}
														className="text-accent hover:bg-hover rounded p-0.5"
													>
														<Check className="h-3 w-3" aria-hidden="true" />
													</button>
												</div>
											) : (
												<div className="flex items-center justify-between gap-1">
													<button
														type="button"
														onClick={() => void handleOpenProject(proj.id)}
														title={proj.name}
														className="text-ink hover:text-accent truncate text-left text-[11.5px] font-medium"
													>
														{proj.name}
													</button>
													<span className="font-mono-num text-ink-faint shrink-0 text-[9.5px]">
														{formatStorageBytes(proj.byteLength)}
													</span>
												</div>
											)}

											<div className="text-ink-faint font-mono-num flex items-center justify-between text-[9.5px]">
												<span>
													{proj.width}×{proj.height} · {proj.layerCount}L
												</span>
												<span>{formatRelativeDate(proj.updatedAt)}</span>
											</div>

											<div className="flex items-center justify-between gap-1 pt-0.5">
												<button
													type="button"
													onClick={() => void handleOpenProject(proj.id)}
													className="ds-btn ds-btn-secondary h-5 px-2 text-[10px]"
												>
													{t('libraryOpen')}
												</button>
												<div className="flex items-center gap-0.5">
													<button
														type="button"
														title={t('libraryRename')}
														aria-label={t('libraryRename')}
														onClick={() => {
															setRenamingId(proj.id)
															setRenameDraft(proj.name)
														}}
														className="text-ink-muted hover:bg-hover hover:text-ink rounded p-1"
													>
														<Pencil className="h-3 w-3" aria-hidden="true" />
													</button>
													<button
														type="button"
														title={t('libraryDuplicate')}
														aria-label={t('libraryDuplicate')}
														onClick={() => void handleDuplicate(proj.id)}
														className="text-ink-muted hover:bg-hover hover:text-ink rounded p-1"
													>
														<Copy className="h-3 w-3" aria-hidden="true" />
													</button>
													<button
														type="button"
														title={t('libraryExportIlb')}
														aria-label={t('libraryExportIlb')}
														onClick={() => void handleExport(proj.id)}
														className="text-ink-muted hover:bg-hover hover:text-ink rounded p-1"
													>
														<Download className="h-3 w-3" aria-hidden="true" />
													</button>
													<button
														type="button"
														title={t('libraryDelete')}
														aria-label={t('libraryDelete')}
														onClick={() => void handleDelete(proj.id, proj.name)}
														className="text-ink-muted hover:bg-hover hover:text-danger rounded p-1"
													>
														<Trash2 className="h-3 w-3" aria-hidden="true" />
													</button>
												</div>
											</div>
										</div>
									</div>
								)
							})}
						</div>
					)}
				</section>
			</div>
		</dialog>
	)
}
