// Studio AppBar
// -------------
// Description: Top 36px bar with File popover menu, undo/redo/save, document tabs, spend pill, language, theme, and Export/Settings.

import {
	Crop,
	Download,
	FilePlus2,
	FolderOpen,
	Grid,
	Plus,
	Redo2,
	RotateCcw,
	Save,
	Undo2,
	X
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { getEffectiveKey } from '../../lib/aiClient'
import { loadProjectContainerAsync, saveProjectContainerAsync } from '../../lib/containerClient'
import { useT } from '../../lib/i18n'
import {
	clearAutosave,
	clearWorkspaceRecord,
	fileToDataUrl,
	measureImageDataUrl
} from '../../lib/localFiles'
import { bytesToDataUrl } from '../../lib/container'
import { createDocumentFromImages } from '../../lib/documentFactory'
import {
	computeDocumentIdsToClose,
	isDocumentDirty,
	type CloseTabMode
} from '../../lib/documentTabs'
import {
	openProjectWithHandle,
	saveBytesToDocHandle,
	setDocFileHandle
} from '../../lib/fileHandles'
import { openBinaryFilesNative } from '../../lib/platform'
import { formatUsd } from '../../lib/pricing'
import { isDirectoryPickerSupported } from '../../lib/shootLibrary'
import { useShootStore } from '../../store/shootStore'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { AtelierIconImg } from './StudioIcons'
import { getActiveCompositor } from './Viewport'

export function AppBar() {
	const t = useT()
	const documents = useStudioStore((s) => s.documents)
	const activeDocId = useStudioStore((s) => s.activeDocId)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const settings = useStudioStore((s) => s.settings)
	const sessionSpendUsd = useStudioStore((s) => s.sessionSpendUsd)

	const switchDocument = useStudioStore((s) => s.switchDocument)
	const closeDocuments = useStudioStore((s) => s.closeDocuments)
	const duplicateDocument = useStudioStore((s) => s.duplicateDocument)
	const renameDocument = useStudioStore((s) => s.renameDocument)
	const undo = useStudioStore((s) => s.undo)
	const redo = useStudioStore((s) => s.redo)
	const initDemo = useStudioStore((s) => s.initDemo)
	const replaceWithDemo = useStudioStore((s) => s.replaceWithDemo)
	const addDocument = useStudioStore((s) => s.addDocument)
	const markDocumentSaved = useStudioStore((s) => s.markDocumentSaved)
	const updateSettings = useStudioStore((s) => s.updateSettings)
	const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen)
	const setExportOpen = useStudioStore((s) => s.setExportOpen)
	const setCropDialogOpen = useStudioStore((s) => s.setCropDialogOpen)
	const setPatternDialogOpen = useStudioStore((s) => s.setPatternDialogOpen)
	const setNewDocOpen = useStudioStore((s) => s.setNewDocOpen)
	const setShortcutsOpen = useStudioStore((s) => s.setShortcutsOpen)
	const showToast = useStudioStore((s) => s.showToast)

	const [editingTabId, setEditingTabId] = useState<string | null>(null)
	const [editingName, setEditingName] = useState('')
	const [confirmReset, setConfirmReset] = useState(false)
	const [tabMenu, setTabMenu] = useState<{ docId: string; x: number; y: number } | null>(null)
	const fileBtnRef = useRef<HTMLButtonElement>(null)
	const fileMenuRef = useRef<HTMLDivElement>(null)
	const tabMenuRef = useRef<HTMLDivElement>(null)
	const fileInputRef = useRef<HTMLInputElement>(null)
	const folderInputRef = useRef<HTMLInputElement>(null)
	const openFolderWithPicker = useShootStore((s) => s.openFolderWithPicker)
	const openFolderFromFileList = useShootStore((s) => s.openFolderFromFileList)

	const hasKey = Boolean(getEffectiveKey(settings.provider, settings))
	const canUndo = activeDoc.historyIndex > 0
	const canRedo = activeDoc.historyIndex < activeDoc.history.length - 1

	// Fallback positioning for [popover] when anchor positioning is unsupported
	useEffect(() => {
		const menu = fileMenuRef.current
		const btn = fileBtnRef.current
		if (!menu || !btn) return
		const onToggle = (e: Event) => {
			const te = e as ToggleEvent
			if (te.newState !== 'open' || CSS.supports('position-area', 'block-end')) return
			const r = btn.getBoundingClientRect()
			menu.style.top = `${r.bottom + 2}px`
			menu.style.left = `${Math.max(4, r.left)}px`
		}
		menu.addEventListener('toggle', onToggle)
		return () => menu.removeEventListener('toggle', onToggle)
	}, [])

	useEffect(() => {
		if (!tabMenu) return
		const onPointerDown = (e: PointerEvent) => {
			if (tabMenuRef.current?.contains(e.target as Node)) return
			setTabMenu(null)
		}
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') setTabMenu(null)
		}
		window.addEventListener('pointerdown', onPointerDown)
		window.addEventListener('keydown', onKeyDown)
		return () => {
			window.removeEventListener('pointerdown', onPointerDown)
			window.removeEventListener('keydown', onKeyDown)
		}
	}, [tabMenu])

	const buildThumbnailPng = async (): Promise<Uint8Array | undefined> => {
		try {
			const comp = getActiveCompositor()
			if (!comp) return undefined
			const blob = await comp.exportCompositedBlob(activeDoc, 'image/png', 0.9, false)
			const bmp = await createImageBitmap(blob)
			const scale = Math.min(1, 256 / Math.max(bmp.width, bmp.height))
			const c = document.createElement('canvas')
			c.width = Math.max(16, Math.round(bmp.width * scale))
			c.height = Math.max(16, Math.round(bmp.height * scale))
			c.getContext('2d')?.drawImage(bmp, 0, 0, c.width, c.height)
			bmp.close()
			const thumbBlob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'))
			return thumbBlob ? new Uint8Array(await thumbBlob.arrayBuffer()) : undefined
		} catch {
			return undefined
		}
	}

	const handleQuickSave = async (forceSaveAs = false, targetDoc = activeDoc) => {
		try {
			const thumb = await buildThumbnailPng()
			const bytes = await saveProjectContainerAsync(targetDoc, thumb)
			const safeName =
				targetDoc.sourceFileName ||
				`${targetDoc.name.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'project'}.imagelab`
			const res = await saveBytesToDocHandle(targetDoc.id, safeName, bytes, forceSaveAs)
			if (res.saved) {
				markDocumentSaved(targetDoc.id, res.fileName ?? safeName)
				showToast(`Saved ${res.fileName ?? safeName}`, 'success')
			}
		} catch (err) {
			showToast(err instanceof Error ? err.message : 'Save failed', 'error')
		}
	}

	const handleCloseTabs = (targetDocId: string, mode: CloseTabMode) => {
		const ids = computeDocumentIdsToClose(documents, targetDocId, mode)
		if (ids.length === 0) return
		const idSet = new Set(ids)
		const dirtyCount = documents.filter((d) => idSet.has(d.id) && isDocumentDirty(d)).length
		if (dirtyCount > 0) {
			const msg = dirtyCount === 1 ? t('unsavedCloseConfirm') : t('unsavedCloseMultipleConfirm')
			if (!window.confirm(msg)) return
		}
		closeDocuments(ids)
	}

	const openBinaryBuffer = async (name: string, mime: string, bytes: Uint8Array) => {
		if (name.toLowerCase().endsWith('.imagelab')) {
			try {
				const loaded = await loadProjectContainerAsync(bytes)
				loaded.sourceFileName = name
				addDocument(loaded)
			} catch (err) {
				showToast(err instanceof Error ? err.message : t('openFailed'), 'error')
			}
		} else {
			const dataUrl = bytesToDataUrl(bytes, mime || 'image/png')
			const dims = await measureImageDataUrl(dataUrl)
			addDocument(
				createDocumentFromImages([
					{ name, srcDataUrl: dataUrl, width: dims.width, height: dims.height }
				])
			)
		}
	}

	const handleOpenFiles = async (files: FileList | null) => {
		if (!files || files.length === 0) return
		for (const file of Array.from(files)) {
			if (file.name.toLowerCase().endsWith('.imagelab')) {
				try {
					const buf = new Uint8Array(await file.arrayBuffer())
					const loaded = await loadProjectContainerAsync(buf)
					loaded.sourceFileName = file.name
					addDocument(loaded)
				} catch (err) {
					showToast(err instanceof Error ? err.message : t('openFailed'), 'error')
				}
			} else if (file.type.startsWith('image/')) {
				const dataUrl = await fileToDataUrl(file)
				const dims = await measureImageDataUrl(dataUrl)
				addDocument(
					createDocumentFromImages([
						{ name: file.name, srcDataUrl: dataUrl, width: dims.width, height: dims.height }
					])
				)
			}
		}
		fileMenuRef.current?.hidePopover?.()
	}

	const handleOpenTrigger = async () => {
		const nativeFiles = await openBinaryFilesNative({
			description: 'ImageLab Project or Image',
			extensions: ['imagelab', 'png', 'jpg', 'jpeg', 'webp', 'svg'],
			multiple: true
		})
		if (nativeFiles !== null) {
			for (const entry of nativeFiles) {
				await openBinaryBuffer(entry.name, entry.mime, entry.bytes)
			}
			closeFileMenu()
			return
		}
		const picked = await openProjectWithHandle()
		if (picked) {
			const buf = new Uint8Array(await picked.file.arrayBuffer())
			if (picked.file.name.toLowerCase().endsWith('.imagelab')) {
				try {
					const loaded = await loadProjectContainerAsync(buf)
					loaded.sourceFileName = picked.file.name
					if (picked.handle) setDocFileHandle(loaded.id, picked.handle)
					addDocument(loaded)
				} catch (err) {
					showToast(err instanceof Error ? err.message : t('openFailed'), 'error')
				}
			} else {
				await openBinaryBuffer(picked.file.name, picked.file.type, buf)
			}
			closeFileMenu()
			return
		}
		fileInputRef.current?.click()
	}

	const isEffectiveDark =
		settings.colorScheme === 'dark' ||
		(settings.colorScheme === 'system' &&
			typeof window !== 'undefined' &&
			window.matchMedia('(prefers-color-scheme: dark)').matches)

	const toggleTwoStateTheme = () => {
		updateSettings({ colorScheme: isEffectiveDark ? 'light' : 'dark' })
	}

	const closeFileMenu = () => fileMenuRef.current?.hidePopover?.()

	return (
		<header className="bg-appbar border-border-subtle flex h-9 shrink-0 items-center justify-between border-b px-2 select-none">
			{/* Left: Brand + File Menu + Undo/Redo/Save */}
			<div className="flex items-center gap-1.5">
				<div className="flex items-center gap-2 pr-1.5">
					<img
						src="/icons/logo-app@64.png"
						srcSet="/icons/logo-app@32.png 1x, /icons/logo-app@64.png 2x"
						alt=""
						className="h-5 w-5 shrink-0 rounded-[5px] object-contain"
						aria-hidden="true"
					/>
					<span className="font-heading text-[15px] leading-none tracking-tight">
						{t('appName')}
					</span>
				</div>

				<button
					ref={fileBtnRef}
					type="button"
					popoverTarget="imagelab-file-menu"
					className="hover:bg-hover flex h-6 items-center rounded px-2 text-xs font-medium"
				>
					{t('fileMenu')}
				</button>

				<div id="imagelab-file-menu" ref={fileMenuRef} popover="auto" className="w-56 text-xs">
					<button
						type="button"
						className="hover:bg-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left"
						onClick={() => {
							closeFileMenu()
							setNewDocOpen(true)
						}}
					>
						<FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('newProject')}</span>
					</button>
					<button
						type="button"
						className="hover:bg-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left"
						onClick={() => void handleOpenTrigger()}
					>
						<FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('openFile')}</span>
					</button>
					<button
						type="button"
						className="hover:bg-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left"
						onClick={() => {
							closeFileMenu()
							if (isDirectoryPickerSupported()) {
								void openFolderWithPicker()
							} else {
								folderInputRef.current?.click()
							}
						}}
					>
						<FolderOpen className="text-accent h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('openShootFolder')}</span>
					</button>
					<button
						type="button"
						className="hover:bg-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left"
						onClick={() => {
							closeFileMenu()
							void handleQuickSave(false)
						}}
					>
						<Save className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('saveProject')}</span>
					</button>
					<button
						type="button"
						className="hover:bg-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left"
						onClick={() => {
							closeFileMenu()
							void handleQuickSave(true)
						}}
					>
						<Save className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('saveAs')}</span>
					</button>
					<button
						type="button"
						className="hover:bg-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left"
						onClick={() => {
							closeFileMenu()
							setCropDialogOpen(true)
						}}
					>
						<Crop className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('cropResizeTitle')}</span>
					</button>
					<button
						type="button"
						className="hover:bg-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left"
						onClick={() => {
							closeFileMenu()
							setPatternDialogOpen(true)
						}}
					>
						<Grid className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('patternMakerTitle')}</span>
					</button>
					<button
						type="button"
						className="hover:bg-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left"
						onClick={() => {
							closeFileMenu()
							setExportOpen(true)
						}}
					>
						<Download className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('exportProject')}</span>
					</button>
					{import.meta.env.DEV && (
						<>
							<div className="border-border-subtle my-1 border-t" />
							<div className="text-ink-faint px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase">
								{t('devTestFiles')}
							</div>
							<button
								type="button"
								className="hover:bg-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left"
								onClick={() => {
									closeFileMenu()
									void initDemo('mug')
								}}
							>
								<span>{t('loadMugDemo')}</span>
							</button>
							<button
								type="button"
								className="hover:bg-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left"
								onClick={() => {
									closeFileMenu()
									void initDemo('sol')
								}}
							>
								<span>{t('loadSolDemo')}</span>
							</button>
						</>
					)}
					<div className="border-border-subtle my-1 border-t" />
					<button
						type="button"
						className={`hover:bg-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left ${
							confirmReset ? 'text-danger font-medium' : 'text-ink-muted'
						}`}
						onClick={() => {
							if (!confirmReset) {
								setConfirmReset(true)
								return
							}
							setConfirmReset(false)
							closeFileMenu()
							void Promise.all([clearWorkspaceRecord(), clearAutosave()]).then(() =>
								replaceWithDemo('blank').then(() => showToast(t('workspaceResetDone'), 'info'))
							)
						}}
					>
						<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{confirmReset ? t('resetWorkspaceConfirm') : t('resetWorkspace')}</span>
					</button>
				</div>

				<input
					ref={fileInputRef}
					type="file"
					accept=".imagelab,image/*"
					multiple
					className="hidden"
					onChange={(e) => {
						void handleOpenFiles(e.target.files)
						e.target.value = ''
					}}
				/>
				<input
					ref={folderInputRef}
					type="file"
					multiple
					{...({ webkitdirectory: '' } as Record<string, string>)}
					className="hidden"
					onChange={(e) => {
						if (e.target.files?.length) void openFolderFromFileList(e.target.files)
						e.target.value = ''
					}}
				/>

				<div className="border-border-subtle ml-1 flex items-center gap-0.5 border-l pl-1.5">
					<button
						type="button"
						aria-label={t('undo')}
						title={`${t('undo')} (Ctrl+Z)`}
						aria-disabled={!canUndo}
						onClick={() => canUndo && undo()}
						className="hover:bg-hover rounded p-1 disabled:opacity-40"
					>
						<Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
					<button
						type="button"
						aria-label={t('redo')}
						title={`${t('redo')} (Ctrl+Y)`}
						aria-disabled={!canRedo}
						onClick={() => canRedo && redo()}
						className="hover:bg-hover rounded p-1 disabled:opacity-40"
					>
						<Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
					<button
						type="button"
						aria-label={t('saveProject')}
						title={`${t('saveProject')} (Ctrl+S)`}
						onClick={() => void handleQuickSave()}
						className="hover:bg-hover rounded p-1"
					>
						<Save className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
				</div>
			</div>

			{/* Center: Multi-document Tab Strip */}
			<div className="mx-2 flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
				{documents.map((doc) => {
					const isActive = doc.id === activeDocId
					const isDirty = isDocumentDirty(doc)
					return (
						<div
							key={doc.id}
							onContextMenu={(e) => {
								e.preventDefault()
								setTabMenu({
									docId: doc.id,
									x: Math.min(window.innerWidth - 210, e.clientX),
									y: Math.max(36, e.clientY)
								})
							}}
							onAuxClick={(e) => {
								if (e.button === 1) {
									e.preventDefault()
									handleCloseTabs(doc.id, 'single')
								}
							}}
							className={`flex max-w-[190px] items-center gap-1 rounded px-2 py-0.5 text-xs ${
								isActive
									? 'bg-surface border-border-strong text-ink border font-medium'
									: 'text-ink-muted hover:bg-hover'
							}`}
						>
							{editingTabId === doc.id ? (
								<input
									type="text"
									value={editingName}
									autoFocus
									onChange={(e) => setEditingName(e.target.value)}
									onBlur={() => {
										renameDocument(doc.id, editingName)
										setEditingTabId(null)
									}}
									onKeyDown={(e) => {
										if (e.key === 'Enter') {
											renameDocument(doc.id, editingName)
											setEditingTabId(null)
										} else if (e.key === 'Escape') {
											setEditingTabId(null)
										}
									}}
									className="bg-well w-28 rounded px-1 text-xs"
								/>
							) : (
								<button
									type="button"
									onClick={() => switchDocument(doc.id)}
									onDoubleClick={() => {
										setEditingTabId(doc.id)
										setEditingName(doc.name)
									}}
									className="flex min-w-0 items-center gap-1 truncate text-left"
								>
									{isDirty && (
										<span
											className="bg-accent inline-block h-1.5 w-1.5 shrink-0 rounded-full"
											title="Unsaved changes"
											aria-label="Unsaved changes"
										/>
									)}
									<span className="truncate">{doc.name}</span>
								</button>
							)}
							<button
								type="button"
								aria-label={`Close ${doc.name}`}
								onClick={() => handleCloseTabs(doc.id, 'single')}
								className="hover:text-ink text-ink-faint rounded p-0.5"
							>
								<X className="h-3 w-3" aria-hidden="true" />
							</button>
						</div>
					)
				})}
				<button
					type="button"
					aria-label={t('newProject')}
					title={t('newProject')}
					onClick={() => setNewDocOpen(true)}
					className="hover:bg-hover text-ink-muted rounded p-1"
				>
					<Plus className="h-3.5 w-3.5" aria-hidden="true" />
				</button>
			</div>

			{/* Right: API Status / Spend + Lang + Theme + Export + Settings */}
			<div className="flex items-center gap-1.5">
				<button
					type="button"
					onClick={() => setSettingsOpen(true)}
					className={`flex h-6 items-center gap-1.5 rounded px-2 text-[11px] font-medium ${
						hasKey
							? 'bg-surface text-ink border-border-subtle border'
							: 'bg-accent-soft text-accent border-accent/25 border'
					}`}
				>
					<span
						className={`inline-block h-1.5 w-1.5 rounded-full ${
							hasKey ? 'bg-accent' : 'bg-danger'
						}`}
						aria-hidden="true"
					/>
					<span>{hasKey ? t('keyReady') : t('keyMissing')}</span>
					<span className="font-mono-num text-ink-muted ml-0.5">{formatUsd(sessionSpendUsd)}</span>
				</button>

				<button
					type="button"
					onClick={() => updateSettings({ locale: settings.locale === 'en' ? 'fr' : 'en' })}
					className="hover:bg-hover border-border-subtle flex h-6 items-center rounded border px-1.5 font-mono text-[11px] uppercase"
					title="EN / FR"
				>
					{settings.locale}
				</button>

				<button
					type="button"
					aria-label={t('switchTheme')}
					title={t('switchTheme')}
					onClick={toggleTwoStateTheme}
					className="hover:bg-hover flex h-6 w-6 items-center justify-center rounded"
				>
					<AtelierIconImg name={isEffectiveDark ? 'theme-sun' : 'theme-moon'} className="h-4 w-4" />
				</button>

				<button
					type="button"
					onClick={() => setExportOpen(true)}
					className="ds-btn ds-btn-primary h-6 px-2.5 text-[11px]"
				>
					<AtelierIconImg name="export" className="h-3.5 w-3.5" />
					<span>{t('export')}</span>
				</button>

				<button
					type="button"
					aria-label={t('shortcutsTitle')}
					title={`${t('shortcutsTitle')} (?)`}
					onClick={() => setShortcutsOpen(true)}
					className="hover:bg-hover flex h-6 w-6 items-center justify-center rounded"
				>
					<AtelierIconImg name="help" className="h-4 w-4" />
				</button>

				<button
					type="button"
					aria-label={t('settings')}
					title={t('settings')}
					onClick={() => setSettingsOpen(true)}
					className="hover:bg-hover flex h-6 w-6 items-center justify-center rounded"
				>
					<AtelierIconImg name="settings" className="h-4 w-4" />
				</button>
			</div>

			{tabMenu &&
				(() => {
					const targetDoc = documents.find((d) => d.id === tabMenu.docId)
					if (!targetDoc) return null
					const targetIdx = documents.findIndex((d) => d.id === targetDoc.id)
					const hasRight = targetIdx !== -1 && targetIdx < documents.length - 1
					const hasSaved = documents.some((d) => !isDocumentDirty(d))
					return (
						<div
							ref={tabMenuRef}
							role="menu"
							aria-label="Tab actions"
							style={{ left: tabMenu.x, top: tabMenu.y }}
							className="floating-panel fixed z-50 w-48 p-1 text-xs shadow-lg"
						>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setTabMenu(null)
									handleCloseTabs(targetDoc.id, 'single')
								}}
								className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1.5 text-left"
							>
								<span>{t('tabClose')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								disabled={documents.length <= 1}
								onClick={() => {
									setTabMenu(null)
									handleCloseTabs(targetDoc.id, 'others')
								}}
								className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1.5 text-left disabled:opacity-40"
							>
								<span>{t('tabCloseOthers')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								disabled={!hasRight}
								onClick={() => {
									setTabMenu(null)
									handleCloseTabs(targetDoc.id, 'right')
								}}
								className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1.5 text-left disabled:opacity-40"
							>
								<span>{t('tabCloseRight')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								disabled={!hasSaved}
								onClick={() => {
									setTabMenu(null)
									handleCloseTabs(targetDoc.id, 'saved')
								}}
								className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1.5 text-left disabled:opacity-40"
							>
								<span>{t('tabCloseSaved')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setTabMenu(null)
									handleCloseTabs(targetDoc.id, 'all')
								}}
								className="hover:bg-hover text-danger flex w-full items-center justify-between rounded px-2 py-1.5 text-left"
							>
								<span>{t('tabCloseAll')}</span>
							</button>
							<div className="border-border-subtle my-1 border-t" />
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setTabMenu(null)
									setEditingTabId(targetDoc.id)
									setEditingName(targetDoc.name)
								}}
								className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1.5 text-left"
							>
								<span>{t('tabRename')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setTabMenu(null)
									duplicateDocument(targetDoc.id)
								}}
								className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1.5 text-left"
							>
								<span>{t('tabDuplicate')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setTabMenu(null)
									void handleQuickSave(false, targetDoc)
								}}
								className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1.5 text-left"
							>
								<span>{t('saveProject')}</span>
							</button>
						</div>
					)
				})()}
		</header>
	)
}
