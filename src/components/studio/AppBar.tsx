// Studio AppBar
// -------------
// Description: Top 36px bar with logo mark, desktop application menu bar, undo/redo/save,
// document tabs, theme, shortcuts, settings, and Tauri window controls.

import { Plus, Redo2, Save, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { bytesToDataUrl } from '../../lib/container'
import { loadProjectContainerAsync, saveProjectContainerAsync } from '../../lib/containerClient'
import { formatPsdImportToast, importPsdToDocument, isPsdFileName } from '../../lib/psdInterop'
import { createDocumentFromImages } from '../../lib/documentFactory'
import { ACTIVE_WORKFLOW_PERSONAS, WORKFLOW_CONFIGS } from '../../lib/toolRegistry'
import { isSinglePaneMode } from '../../lib/viewportLayout'
import {
	openProjectWithHandle,
	saveBytesToDocHandle,
	setDocFileHandle,
	setDocNativePath
} from '../../lib/fileHandles'
import { useT } from '../../lib/i18n'
import { fileToDataUrl, measureImageDataUrl } from '../../lib/localFiles'
import {
	closeDesktopWindow,
	isTauriRuntime,
	minimizeDesktopWindow,
	openBinaryFilesNative,
	startDesktopWindowDrag,
	subscribeDesktopWindowMaximized,
	toggleDesktopWindowMaximize
} from '../../lib/platform'
import { formatShortcut } from '../../lib/shortcuts'
import { useShootStore } from '../../store/shootStore'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { AppMenuBar } from './AppMenuBar'
import { AtelierIconImg, ModeIcon } from './StudioIcons'
import { getActiveCompositor } from './Viewport'
import { DocumentTabStrip } from './viewport/DocumentTabStrip'

export function AppBar() {
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const workspaceMode = useStudioStore((s) => s.workspaceMode)
	const viewportLayout = useStudioStore((s) => s.viewportLayout)
	const settings = useStudioStore((s) => s.settings)

	const setWorkspaceMode = useStudioStore((s) => s.setWorkspaceMode)
	const focusViewportPane = useStudioStore((s) => s.focusViewportPane)
	const undo = useStudioStore((s) => s.undo)
	const redo = useStudioStore((s) => s.redo)
	const addDocument = useStudioStore((s) => s.addDocument)
	const markDocumentSaved = useStudioStore((s) => s.markDocumentSaved)
	const updateSettings = useStudioStore((s) => s.updateSettings)
	const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen)
	const setNewDocOpen = useStudioStore((s) => s.setNewDocOpen)
	const setShortcutsOpen = useStudioStore((s) => s.setShortcutsOpen)
	const showToast = useStudioStore((s) => s.showToast)

	const [isDesktop] = useState(() => isTauriRuntime())
	const [windowMaximized, setWindowMaximized] = useState(false)
	const fileInputRef = useRef<HTMLInputElement>(null)
	const folderInputRef = useRef<HTMLInputElement>(null)
	const openFolderFromFileList = useShootStore((s) => s.openFolderFromFileList)

	const canUndo = activeDoc.historyIndex > 0
	const canRedo = activeDoc.historyIndex < activeDoc.history.length - 1
	const singlePane = isSinglePaneMode(viewportLayout)
	const rootPane = viewportLayout.root.kind === 'pane' ? viewportLayout.root : null

	useEffect(() => {
		if (!isDesktop) return
		let cleanup: (() => void) | undefined
		void subscribeDesktopWindowMaximized(setWindowMaximized).then((unsub) => {
			cleanup = unsub
		})
		return () => cleanup?.()
	}, [isDesktop])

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

	const handleQuickSave = async (forceSaveAs = false, targetDoc = activeDoc): Promise<boolean> => {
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
				return true
			}
			return false
		} catch (err) {
			showToast(err instanceof Error ? err.message : 'Save failed', 'error')
			return false
		}
	}

	const openBinaryBuffer = async (
		name: string,
		mime: string,
		bytes: Uint8Array,
		nativePath?: string
	) => {
		if (name.toLowerCase().endsWith('.imagelab')) {
			try {
				const loaded = await loadProjectContainerAsync(bytes)
				loaded.sourceFileName = name
				if (nativePath) setDocNativePath(loaded.id, nativePath)
				addDocument(loaded)
			} catch (err) {
				showToast(err instanceof Error ? err.message : t('openFailed'), 'error')
			}
		} else if (isPsdFileName(name)) {
			try {
				const loaded = importPsdToDocument(bytes, name)
				addDocument(loaded)
				const notice = formatPsdImportToast(name, loaded)
				showToast(notice.message, notice.tone)
			} catch (err) {
				showToast(err instanceof Error ? err.message : 'Failed to open PSD file', 'error')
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
			} else if (isPsdFileName(file.name)) {
				try {
					const buf = new Uint8Array(await file.arrayBuffer())
					const loaded = importPsdToDocument(buf, file.name)
					addDocument(loaded)
					const notice = formatPsdImportToast(file.name, loaded)
					showToast(notice.message, notice.tone)
				} catch (err) {
					showToast(err instanceof Error ? err.message : 'Failed to open PSD file', 'error')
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
	}

	const handleOpenTrigger = async () => {
		const nativeFiles = await openBinaryFilesNative({
			description: 'ImageLab Project, PSD, or Image',
			extensions: ['imagelab', 'psd', 'png', 'jpg', 'jpeg', 'webp', 'avif', 'svg'],
			multiple: true
		})
		if (nativeFiles !== null) {
			for (const entry of nativeFiles) {
				await openBinaryBuffer(entry.name, entry.mime, entry.bytes, entry.path)
			}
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

	const handleTitlebarMouseDown = (e: React.MouseEvent<HTMLElement>) => {
		if (!isDesktop || e.button !== 0) return
		const target = e.target as HTMLElement | null
		if (target?.closest('button, input, select, a, [popover], [role="menu"], [role="menubar"]'))
			return
		if (e.detail === 2) {
			void toggleDesktopWindowMaximize()
		} else if (e.detail === 1) {
			void startDesktopWindowDrag()
		}
	}

	return (
		<header
			onMouseDown={handleTitlebarMouseDown}
			className={`bg-appbar border-border-subtle flex h-[36px] shrink-0 items-center justify-between border-b pl-2.5 select-none ${
				isDesktop ? 'pr-0' : 'pr-2.5'
			}`}
		>
			{/* Left: Logo + StudioLink Workflow Persona Switcher + Application Menu Bar + Undo/Redo/Save */}
			<div className="flex shrink-0 items-center gap-1">
				<img
					src="/icons/logo-app@64.png"
					srcSet="/icons/logo-app@32.png 1x, /icons/logo-app@64.png 2x"
					alt={t('appName')}
					title={t('appName')}
					className="mr-0.5 h-5 w-5 shrink-0 rounded-[5px] object-contain"
				/>

				<div role="group" aria-label="Studio workflows" className="ds-segmented mr-0.5 shrink-0">
					{ACTIVE_WORKFLOW_PERSONAS.map((modeId) => {
						const cfg = WORKFLOW_CONFIGS[modeId]
						const label = t(cfg.labelKey)
						const active = workspaceMode === modeId
						return (
							<button
								key={modeId}
								type="button"
								aria-pressed={active}
								title={`${label} Workflow`}
								onClick={() => setWorkspaceMode(modeId)}
								className="ds-segmented-btn h-5 gap-1 px-2 text-[11px]"
							>
								<ModeIcon mode={modeId} className="h-3.5 w-3.5 shrink-0" />
								<span className="hidden lg:inline">{label}</span>
							</button>
						)
					})}
				</div>

				<AppMenuBar
					onOpenFile={() => void handleOpenTrigger()}
					onSave={(forceSaveAs) => void handleQuickSave(forceSaveAs)}
					onFallbackFolderPick={() => folderInputRef.current?.click()}
				/>

				<input
					ref={fileInputRef}
					id="appbar-open-file"
					name="appbarOpenFile"
					type="file"
					accept=".imagelab,.psd,image/*"
					multiple
					className="hidden"
					onChange={(e) => {
						void handleOpenFiles(e.target.files)
						e.target.value = ''
					}}
				/>
				<input
					ref={folderInputRef}
					id="appbar-open-folder"
					name="appbarOpenFolder"
					type="file"
					multiple
					{...({ webkitdirectory: '' } as Record<string, string>)}
					className="hidden"
					onChange={(e) => {
						if (e.target.files?.length) void openFolderFromFileList(e.target.files)
						e.target.value = ''
					}}
				/>

				<div className="border-border-subtle ml-0.5 flex items-center gap-0.5 border-l pl-1">
					<button
						type="button"
						aria-label={t('undo')}
						title={`${t('undo')} (${formatShortcut('Ctrl+Z')})`}
						disabled={!canUndo}
						onClick={() => canUndo && undo()}
						className="hover:bg-hover rounded p-1 disabled:pointer-events-none disabled:opacity-40"
					>
						<Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
					<button
						type="button"
						aria-label={t('redo')}
						title={`${t('redo')} (${formatShortcut('Ctrl+Y')})`}
						disabled={!canRedo}
						onClick={() => canRedo && redo()}
						className="hover:bg-hover rounded p-1 disabled:pointer-events-none disabled:opacity-40"
					>
						<Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
					<button
						type="button"
						aria-label={t('saveProject')}
						title={`${t('saveProject')} (${formatShortcut('Ctrl+S')})`}
						onClick={() => void handleQuickSave()}
						className="hover:bg-hover rounded p-1"
					>
						<Save className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
				</div>
			</div>

			{/* Center: Hybrid Document Tab Strip (shown here in 1-pane mode; moves onto panes when split/floating) */}
			<div className="mx-1 flex min-w-0 flex-1 items-center gap-1 overflow-hidden xl:mx-2">
				{singlePane && rootPane ? (
					<DocumentTabStrip
						variant="appbar"
						paneId={rootPane.id}
						tabs={rootPane.tabs}
						activeViewId={rootPane.activeViewId}
						isActivePane
						onActivateView={(viewId) => focusViewportPane(rootPane.id, viewId)}
					/>
				) : (
					<div className="flex min-w-0 items-center gap-1.5">
						<span className="text-ink-muted truncate text-[11px] font-medium">
							{activeDoc.name}
						</span>
						<button
							type="button"
							aria-label={t('newProject')}
							title={t('newProject')}
							onClick={() => setNewDocOpen(true)}
							className="hover:bg-hover text-ink-muted shrink-0 rounded p-1"
						>
							<Plus className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					</div>
				)}
			</div>

			{/* Right: Theme + Shortcuts + Settings (+ Tauri Window Controls) */}
			<div className="flex shrink-0 items-center gap-1 xl:gap-1.5">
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

				{isDesktop && (
					<div className="border-border-subtle ml-1 flex h-9 items-stretch border-l">
						<button
							type="button"
							aria-label="Minimize window"
							title="Minimize"
							onClick={() => void minimizeDesktopWindow()}
							className="hover:bg-hover text-ink-muted hover:text-ink flex w-10 items-center justify-center transition-colors"
						>
							<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
								<line x1="1" y1="5.5" x2="9" y2="5.5" stroke="currentColor" strokeWidth="1" />
							</svg>
						</button>
						<button
							type="button"
							aria-label={windowMaximized ? 'Restore window' : 'Maximize window'}
							title={windowMaximized ? 'Restore' : 'Maximize'}
							onClick={() => void toggleDesktopWindowMaximize()}
							className="hover:bg-hover text-ink-muted hover:text-ink flex w-10 items-center justify-center transition-colors"
						>
							{windowMaximized ? (
								<svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
									<path
										d="M3 2.5V1.5H8.5V7H7.5M1.5 3.5H7V9H1.5V3.5Z"
										stroke="currentColor"
										strokeWidth="1"
									/>
								</svg>
							) : (
								<svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
									<rect
										x="1.5"
										y="1.5"
										width="7"
										height="7"
										stroke="currentColor"
										strokeWidth="1"
									/>
								</svg>
							)}
						</button>
						<button
							type="button"
							aria-label="Close window"
							title="Close"
							onClick={() => void closeDesktopWindow()}
							className="hover:bg-danger text-ink-muted flex w-10 items-center justify-center transition-colors hover:text-white"
						>
							<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
								<path
									d="M1.5 1.5L8.5 8.5M8.5 1.5L1.5 8.5"
									stroke="currentColor"
									strokeWidth="1.1"
									strokeLinecap="round"
								/>
							</svg>
						</button>
					</div>
				)}
			</div>
		</header>
	)
}
