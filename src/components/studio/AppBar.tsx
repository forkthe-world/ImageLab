// Studio AppBar
// -------------
// Description: Top 36px bar with logo mark, desktop application menu bar, undo/redo/save,
// document tabs, theme, help menu, settings, and Tauri window controls.

import { Plus, Redo2, Save, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { importBrushEntriesToLibrary, isBrushPackFileName } from '../../lib/brush/brushImport'
import {
	BRUSH_FILE_ACCEPT,
	bytesToDataUrl,
	defaultProjectFileName,
	isProjectFileName,
	PROJECT_FILE_ACCEPT,
	PROJECT_FILE_EXTENSIONS
} from '../../lib/container'
import { loadProjectContainerAsync, saveProjectContainerAsync } from '../../lib/containerClient'
import { formatPsdImportToast, importPsdToDocument, isPsdFileName } from '../../lib/psdInterop'
import { isPdfFileName, PDF_FILE_ACCEPT } from '../../lib/pdfImportMath'
import {
	AI_FILE_ACCEPT,
	dispatchAiImportBytes,
	isAiFileName
} from '../../lib/vector/aiLegacyParser'
import { IDML_FILE_ACCEPT, isIdmlFileName } from '../../lib/editorial/idmlImporter'
import { INDD_FILE_ACCEPT, isInddFileName } from '../../lib/editorial/inddXmpInspector'
import { isRawFileName, RAW_EXTENSIONS } from '../../lib/raw/rawFormats'
import { importRawSourceToDocument, RAW_FILE_ACCEPT } from '../../lib/raw/rawImport'
import { createDocumentFromImages } from '../../lib/documentFactory'
import { ACTIVE_WORKFLOW_PERSONAS, WORKFLOW_CONFIGS } from '../../lib/toolRegistry'
import { isSinglePaneMode } from '../../lib/viewportLayout'
import {
	openProjectWithHandle,
	saveBytesToDocHandle,
	setDocFileHandle,
	setDocNativePath
} from '../../lib/fileHandles'
import { useT, useTr } from '../../lib/i18n'
import { fileToDataUrl, measureImageDataUrl } from '../../lib/localFiles'
import {
	closeDesktopWindow,
	formatRuntimeError,
	getCachedDesktopOs,
	getDesktopEnv,
	isTauriRuntime,
	minimizeDesktopWindow,
	openBinaryFilesNative,
	startDesktopWindowDrag,
	subscribeDesktopWindowMaximized,
	toggleDesktopWindowMaximize,
	type DesktopOsKind
} from '../../lib/platform'
import { formatShortcut } from '../../lib/shortcuts'
import { useShootStore } from '../../store/shootStore'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { AppMenuBar } from './AppMenuBar'
import { FramelessResizeHandles, MacTrafficLights } from './FramelessResizeHandles'
import { AtelierIconImg, ModeIcon } from './StudioIcons'
import { getActiveCompositor } from './Viewport'
import { DocumentTabStrip } from './viewport/DocumentTabStrip'

export function AppBar() {
	const tr = useTr()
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
	const openPdfImport = useStudioStore((s) => s.openPdfImport)
	const openIndesignImport = useStudioStore((s) => s.openIndesignImport)
	const setShortcutsOpen = useStudioStore((s) => s.setShortcutsOpen)
	const setAboutOpen = useStudioStore((s) => s.setAboutOpen)
	const initDemo = useStudioStore((s) => s.initDemo)
	const showToast = useStudioStore((s) => s.showToast)

	const [isDesktop] = useState(() => isTauriRuntime())
	const [desktopOs, setDesktopOs] = useState<DesktopOsKind>(() => getCachedDesktopOs())
	const [windowMaximized, setWindowMaximized] = useState(false)
	const [systemIsDark, setSystemIsDark] = useState(() =>
		typeof window !== 'undefined' && typeof window.matchMedia === 'function'
			? window.matchMedia('(prefers-color-scheme: dark)').matches
			: false
	)
	const [helpMenuPos, setHelpMenuPos] = useState<{ top: number; right: number } | null>(null)
	const helpBtnRef = useRef<HTMLButtonElement>(null)
	const helpMenuRef = useRef<HTMLDivElement>(null)
	const fileInputRef = useRef<HTMLInputElement>(null)
	const brushInputRef = useRef<HTMLInputElement>(null)
	const folderInputRef = useRef<HTMLInputElement>(null)
	const openFolderFromFileList = useShootStore((s) => s.openFolderFromFileList)

	const canUndo = activeDoc.historyIndex > 0
	const canRedo = activeDoc.historyIndex < activeDoc.history.length - 1
	const singlePane = isSinglePaneMode(viewportLayout)
	const rootPane = viewportLayout.root.kind === 'pane' ? viewportLayout.root : null

	useEffect(() => {
		if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
		const mq = window.matchMedia('(prefers-color-scheme: dark)')
		const onChange = (e: MediaQueryListEvent) => setSystemIsDark(e.matches)
		setSystemIsDark(mq.matches)
		mq.addEventListener('change', onChange)
		return () => mq.removeEventListener('change', onChange)
	}, [])

	useEffect(() => {
		if (!isDesktop) return
		let active = true
		let cleanup: (() => void) | undefined
		void getDesktopEnv().then((info) => {
			if (active) setDesktopOs(info.os)
		})
		void subscribeDesktopWindowMaximized(setWindowMaximized).then((unsub) => {
			cleanup = unsub
		})
		return () => {
			active = false
			cleanup?.()
		}
	}, [isDesktop])

	useEffect(() => {
		if (!helpMenuPos) return
		const handlePointerDown = (e: PointerEvent) => {
			const target = e.target as Node | null
			if (helpMenuRef.current?.contains(target) || helpBtnRef.current?.contains(target)) return
			setHelpMenuPos(null)
		}
		const handleKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.preventDefault()
				setHelpMenuPos(null)
				helpBtnRef.current?.focus({ preventScroll: true })
			}
		}
		const handleClose = () => setHelpMenuPos(null)
		window.addEventListener('pointerdown', handlePointerDown)
		window.addEventListener('keydown', handleKeyDown)
		window.addEventListener('resize', handleClose)
		window.addEventListener('blur', handleClose)
		return () => {
			window.removeEventListener('pointerdown', handlePointerDown)
			window.removeEventListener('keydown', handleKeyDown)
			window.removeEventListener('resize', handleClose)
			window.removeEventListener('blur', handleClose)
		}
	}, [helpMenuPos])

	const toggleHelpMenu = () => {
		if (helpMenuPos) {
			setHelpMenuPos(null)
			return
		}
		const r = helpBtnRef.current?.getBoundingClientRect()
		if (!r) return
		setHelpMenuPos({
			top: r.bottom + 4,
			right: Math.max(8, window.innerWidth - r.right)
		})
	}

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
			const safeName = targetDoc.sourceFileName || defaultProjectFileName(targetDoc.name)
			const res = await saveBytesToDocHandle(targetDoc.id, safeName, bytes, forceSaveAs)
			if (res.saved) {
				markDocumentSaved(targetDoc.id, res.fileName ?? safeName)
				showToast(`Saved ${res.fileName ?? safeName}`, 'success')
				return true
			}
			return false
		} catch (err) {
			showToast(formatRuntimeError(err, 'Save failed'), 'error')
			return false
		}
	}

	const openBinaryBuffer = async (
		name: string,
		mime: string,
		bytes: Uint8Array,
		nativePath?: string
	) => {
		if (isProjectFileName(name)) {
			try {
				const loaded = await loadProjectContainerAsync(bytes)
				loaded.sourceFileName = name
				if (nativePath) setDocNativePath(loaded.id, nativePath)
				addDocument(loaded)
			} catch (err) {
				showToast(err instanceof Error ? err.message : t('openFailed'), 'error')
			}
		} else if (isPdfFileName(name)) {
			openPdfImport({ name, bytes, defaultDestination: 'multi-page', sourceKind: 'pdf' })
		} else if (isAiFileName(name)) {
			dispatchAiImportBytes(name, bytes, {
				onDocument: (doc, msg) => {
					addDocument(doc)
					showToast(msg, 'success')
				},
				onOpenPdfDialog: () =>
					openPdfImport({ name, bytes, defaultDestination: 'multi-page', sourceKind: 'ai' }),
				onError: (msg) => showToast(msg, 'error')
			})
		} else if (isIdmlFileName(name)) {
			openIndesignImport({ name, bytes, kind: 'idml' })
		} else if (isInddFileName(name)) {
			openIndesignImport({ name, bytes, kind: 'indd' })
		} else if (isPsdFileName(name)) {
			try {
				const loaded = importPsdToDocument(bytes, name)
				addDocument(loaded)
				const notice = formatPsdImportToast(name, loaded)
				showToast(notice.message, notice.tone)
			} catch (err) {
				showToast(err instanceof Error ? err.message : 'Failed to open PSD file', 'error')
			}
		} else if (isBrushPackFileName(name)) {
			const summary = await importBrushEntriesToLibrary([{ name, bytes }], (fn) =>
				showToast(`Importing ${fn}…`, 'info')
			)
			if (summary.totalImported > 0) {
				const stNow = useStudioStore.getState()
				stNow.setActiveTool('paint')
				stNow.activateDockPanel('brushes', { expandIfIcons: true, unhideColumn: true })
				const detail =
					summary.tipCount > 0 || summary.grainCount > 0
						? ` (${summary.tipCount} tips, ${summary.grainCount} grains)`
						: ''
				showToast(
					`Imported ${summary.totalImported} brush${summary.totalImported > 1 ? 'es' : ''}${detail}`,
					'success'
				)
			} else if (summary.errorMessage) {
				showToast(summary.errorMessage, 'error')
			} else {
				showToast('No compatible brushes found in selected file.', 'error')
			}
		} else if (isRawFileName(name)) {
			try {
				const loaded = await importRawSourceToDocument({ name, nativePath, bytes })
				addDocument(loaded)
				showToast(`Developed RAW ${name}`, 'success')
			} catch (err) {
				showToast(err instanceof Error ? err.message : 'Failed to decode Camera RAW', 'error')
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

	const handleOpenFiles = async (files: readonly File[]) => {
		if (files.length === 0) return
		const brushFiles = files.filter((f) => isBrushPackFileName(f.name))
		const otherFiles = files.filter((f) => !isBrushPackFileName(f.name))
		if (brushFiles.length > 0) {
			const entries: Array<{ name: string; bytes: Uint8Array }> = []
			for (const bf of brushFiles) {
				entries.push({ name: bf.name, bytes: new Uint8Array(await bf.arrayBuffer()) })
			}
			const summary = await importBrushEntriesToLibrary(entries, (fn) => {
				if (entries.length === 1) showToast(`Importing ${fn}…`, 'info')
			})
			if (summary.totalImported > 0) {
				const stNow = useStudioStore.getState()
				stNow.setActiveTool('paint')
				stNow.activateDockPanel('brushes', { expandIfIcons: true, unhideColumn: true })
				const detail =
					summary.tipCount > 0 || summary.grainCount > 0
						? ` (${summary.tipCount} tips, ${summary.grainCount} grains)`
						: ''
				showToast(
					`Imported ${summary.totalImported} brush${summary.totalImported > 1 ? 'es' : ''}${detail}`,
					'success'
				)
			} else if (summary.errorMessage) {
				showToast(summary.errorMessage, 'error')
			} else {
				showToast('No compatible brushes found in selected file.', 'error')
			}
		}
		for (const file of otherFiles) {
			if (isProjectFileName(file.name)) {
				try {
					const buf = new Uint8Array(await file.arrayBuffer())
					const loaded = await loadProjectContainerAsync(buf)
					loaded.sourceFileName = file.name
					addDocument(loaded)
				} catch (err) {
					showToast(err instanceof Error ? err.message : t('openFailed'), 'error')
				}
			} else if (isPdfFileName(file.name)) {
				const buf = new Uint8Array(await file.arrayBuffer())
				openPdfImport({
					name: file.name,
					bytes: buf,
					defaultDestination: 'multi-page',
					sourceKind: 'pdf'
				})
			} else if (isAiFileName(file.name)) {
				const buf = new Uint8Array(await file.arrayBuffer())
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
			} else if (isIdmlFileName(file.name)) {
				const buf = new Uint8Array(await file.arrayBuffer())
				openIndesignImport({ name: file.name, bytes: buf, kind: 'idml' })
			} else if (isInddFileName(file.name)) {
				const buf = new Uint8Array(await file.arrayBuffer())
				openIndesignImport({ name: file.name, bytes: buf, kind: 'indd' })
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
			} else if (isRawFileName(file.name)) {
				try {
					const loaded = await importRawSourceToDocument({ name: file.name, file })
					addDocument(loaded)
					showToast(`Developed RAW ${file.name}`, 'success')
				} catch (err) {
					showToast(err instanceof Error ? err.message : 'Failed to decode Camera RAW', 'error')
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
			description: 'ImageLab Project, PDF, AI, IDML/INDD, RAW, PSD, or Image',
			extensions: [
				...PROJECT_FILE_EXTENSIONS,
				'pdf',
				'ai',
				'idml',
				'indd',
				'psd',
				'abr',
				'ilbr',
				'imagelab-brush',
				'png',
				'jpg',
				'jpeg',
				'webp',
				'avif',
				'svg',
				...RAW_EXTENSIONS
			],
			multiple: true
		})
		if (nativeFiles !== null) {
			for (const entry of nativeFiles) {
				await openBinaryBuffer(entry.name, entry.mime, entry.bytes, entry.path)
			}
			return
		}
		const picked = await openProjectWithHandle()
		if (picked.status === 'cancelled') return
		if (picked.status === 'picked') {
			for (const item of picked.items) {
				const buf = new Uint8Array(await item.file.arrayBuffer())
				if (isProjectFileName(item.file.name)) {
					try {
						const loaded = await loadProjectContainerAsync(buf)
						loaded.sourceFileName = item.file.name
						if (item.handle) setDocFileHandle(loaded.id, item.handle)
						addDocument(loaded)
					} catch (err) {
						showToast(err instanceof Error ? err.message : t('openFailed'), 'error')
					}
				} else {
					await openBinaryBuffer(item.file.name, item.file.type, buf)
				}
			}
			return
		}
		fileInputRef.current?.click()
	}

	const handleImportBrushesTrigger = async () => {
		const nativeFiles = await openBinaryFilesNative({
			description: 'Photoshop & ImageLab Brush Packs (.abr, .ilbr)',
			extensions: ['abr', 'ilbr', 'imagelab-brush', 'zip'],
			multiple: true
		})
		if (nativeFiles !== null) {
			if (nativeFiles.length === 0) return
			const summary = await importBrushEntriesToLibrary(
				nativeFiles.map((f) => ({ name: f.name, bytes: f.bytes })),
				(fn) => {
					if (nativeFiles.length === 1) showToast(`Importing ${fn}…`, 'info')
				}
			)
			if (summary.totalImported > 0) {
				const stNow = useStudioStore.getState()
				stNow.setActiveTool('paint')
				stNow.activateDockPanel('brushes', { expandIfIcons: true, unhideColumn: true })
				const detail =
					summary.tipCount > 0 || summary.grainCount > 0
						? ` (${summary.tipCount} tips, ${summary.grainCount} grains)`
						: ''
				showToast(
					`Imported ${summary.totalImported} brush${summary.totalImported > 1 ? 'es' : ''}${detail}`,
					'success'
				)
			} else if (summary.errorMessage) {
				showToast(summary.errorMessage, 'error')
			} else {
				showToast('No compatible brushes found in selected file.', 'error')
			}
			return
		}
		brushInputRef.current?.click()
	}

	const isEffectiveDark =
		settings.colorScheme === 'dark' || (settings.colorScheme === 'system' && systemIsDark)

	const toggleTwoStateTheme = () => {
		updateSettings({ colorScheme: isEffectiveDark ? 'light' : 'dark' })
	}

	const handleTitlebarMouseDown = (e: React.MouseEvent<HTMLElement>) => {
		if (!isDesktop || e.button !== 0) return
		const target = e.target as HTMLElement | null
		if (
			target?.closest(
				'button, input, select, a, [popover], [role="menu"], [role="menubar"], [data-doc-view-id], [data-doc-pane-tabs]'
			)
		)
			return
		if (e.detail === 2) {
			void toggleDesktopWindowMaximize()
		} else if (e.detail === 1) {
			void startDesktopWindowDrag()
		}
	}

	const isMacDesktop = isDesktop && desktopOs === 'macos'

	return (
		<>
			<FramelessResizeHandles disabled={windowMaximized} />
			<header
				onMouseDown={handleTitlebarMouseDown}
				className={`bg-appbar border-border-subtle flex h-[36px] shrink-0 items-center justify-between border-b pl-2.5 select-none ${
					isDesktop && !isMacDesktop ? 'pr-0' : 'pr-2.5'
				}`}
			>
				{/* Left: macOS Traffic Lights + Logo + StudioLink Workflow Persona Switcher + Menu Bar */}
				<div className="flex shrink-0 items-center gap-1">
					{isMacDesktop && (
						<MacTrafficLights
							onClose={() => void closeDesktopWindow()}
							onMinimize={() => void minimizeDesktopWindow()}
							onMaximize={() => void toggleDesktopWindowMaximize()}
							maximized={windowMaximized}
						/>
					)}
					<img
						src="/icons/logo-app@64.png"
						srcSet="/icons/logo-app@32.png 1x, /icons/logo-app@64.png 2x"
						alt={t('appName')}
						title={t('appName')}
						className="mr-0.5 h-5 w-5 shrink-0 rounded-[5px] object-contain"
					/>

					<div
						role="group"
						aria-label={tr('Studio workflows')}
						className="ds-segmented mr-0.5 shrink-0"
					>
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
						onImportBrushes={() => void handleImportBrushesTrigger()}
						onSave={(forceSaveAs) => void handleQuickSave(forceSaveAs)}
						onFallbackFolderPick={() => folderInputRef.current?.click()}
					/>

					<input
						ref={brushInputRef}
						id="appbar-import-brushes"
						name="appbarImportBrushes"
						type="file"
						accept={BRUSH_FILE_ACCEPT}
						multiple
						className="hidden"
						onChange={(e) => {
							const picked = Array.from(e.target.files ?? [])
							e.target.value = ''
							if (picked.length > 0) void handleOpenFiles(picked)
						}}
					/>

					<input
						ref={fileInputRef}
						id="appbar-open-file"
						name="appbarOpenFile"
						type="file"
						accept={`${PROJECT_FILE_ACCEPT},${PDF_FILE_ACCEPT},${AI_FILE_ACCEPT},${IDML_FILE_ACCEPT},${INDD_FILE_ACCEPT},.psd,${BRUSH_FILE_ACCEPT},image/*,${RAW_FILE_ACCEPT}`}
						multiple
						className="hidden"
						onChange={(e) => {
							const picked = Array.from(e.target.files ?? [])
							e.target.value = ''
							if (picked.length > 0) void handleOpenFiles(picked)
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
							title={`${t('redo')} (${formatShortcut('Ctrl+Shift+Z')})`}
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
				<div
					data-appbar-tabs="true"
					className="mx-1 flex h-full min-w-0 flex-1 items-center gap-1 overflow-hidden xl:mx-2"
				>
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
						<AtelierIconImg
							name={isEffectiveDark ? 'theme-sun' : 'theme-moon'}
							className="h-4 w-4"
						/>
					</button>

					<button
						ref={helpBtnRef}
						id="appbar-help-trigger"
						type="button"
						aria-label={t('helpMenu')}
						title={t('helpMenu')}
						aria-haspopup="menu"
						aria-expanded={Boolean(helpMenuPos)}
						aria-controls="appbar-help-menu"
						onClick={toggleHelpMenu}
						onKeyDown={(e) => {
							if (e.key === 'ArrowDown' || e.key === 'Home') {
								e.preventDefault()
								if (!helpMenuPos) toggleHelpMenu()
								window.requestAnimationFrame(() => {
									helpMenuRef.current
										?.querySelector<HTMLButtonElement>('button:not(:disabled)')
										?.focus({ preventScroll: true })
								})
							}
						}}
						className={`hover:bg-hover flex h-6 w-6 items-center justify-center rounded ${
							helpMenuPos ? 'bg-hover' : ''
						}`}
					>
						<AtelierIconImg name="help" className="h-4 w-4" />
					</button>

					{helpMenuPos && (
						<div
							ref={helpMenuRef}
							id="appbar-help-menu"
							role="menu"
							aria-labelledby="appbar-help-trigger"
							style={{ top: helpMenuPos.top, right: helpMenuPos.right }}
							onKeyDown={(e) => {
								if (
									e.key === 'ArrowDown' ||
									e.key === 'ArrowUp' ||
									e.key === 'Home' ||
									e.key === 'End'
								) {
									const items = Array.from(
										e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
									)
									if (items.length === 0) return
									e.preventDefault()
									const cur = items.indexOf(document.activeElement as HTMLButtonElement)
									const nextIdx =
										e.key === 'Home'
											? 0
											: e.key === 'End'
												? items.length - 1
												: (cur + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length
									items[nextIdx]?.focus({ preventScroll: true })
								}
							}}
							className="floating-panel fixed z-[110] flex w-max max-w-72 min-w-52 flex-col p-1 text-xs"
						>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setHelpMenuPos(null)
									setShortcutsOpen(true)
								}}
								className="hover:bg-hover text-ink flex w-full items-center justify-between gap-4 rounded px-2.5 py-1.5 text-left"
							>
								<span className="whitespace-nowrap">{`${t('shortcutsTitle')}…`}</span>
								<span className="text-ink-faint shrink-0 font-mono text-[10px]">?</span>
							</button>
							<div role="separator" className="border-border-subtle my-1 border-t" />
							<div className="text-ink-faint px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase">
								{t('sampleProjects')}
							</div>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setHelpMenuPos(null)
									void initDemo('mug')
								}}
								className="hover:bg-hover text-ink flex w-full items-center rounded px-2.5 py-1.5 text-left"
							>
								<span className="whitespace-nowrap">{t('loadMugDemo')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setHelpMenuPos(null)
									void initDemo('sol')
								}}
								className="hover:bg-hover text-ink flex w-full items-center rounded px-2.5 py-1.5 text-left"
							>
								<span className="whitespace-nowrap">{t('loadSolDemo')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setHelpMenuPos(null)
									void initDemo('neon')
								}}
								className="hover:bg-hover text-ink flex w-full items-center rounded px-2.5 py-1.5 text-left"
							>
								<span className="whitespace-nowrap">{t('loadNeonDemo')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setHelpMenuPos(null)
									void initDemo('sticker')
								}}
								className="hover:bg-hover text-ink flex w-full items-center rounded px-2.5 py-1.5 text-left"
							>
								<span className="whitespace-nowrap">{t('loadStickerDemo')}</span>
							</button>
							<div role="separator" className="border-border-subtle my-1 border-t" />
							{isDesktop && (
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										setHelpMenuPos(null)
										setAboutOpen(true)
										window.setTimeout(() => {
											window.dispatchEvent(new CustomEvent('imagelab://check-updates'))
										}, 60)
									}}
									className="hover:bg-hover text-ink flex w-full items-center rounded px-2.5 py-1.5 text-left"
								>
									<span className="whitespace-nowrap">{tr('Check for Updates…')}</span>
								</button>
							)}
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setHelpMenuPos(null)
									setAboutOpen(true)
								}}
								className="hover:bg-hover text-ink flex w-full items-center rounded px-2.5 py-1.5 text-left"
							>
								<span className="whitespace-nowrap">{`${t('aboutImageLab')}…`}</span>
							</button>
						</div>
					)}

					<button
						type="button"
						aria-label={t('settings')}
						title={t('settings')}
						onClick={() => setSettingsOpen(true)}
						className="hover:bg-hover flex h-6 w-6 items-center justify-center rounded"
					>
						<AtelierIconImg name="settings" className="h-4 w-4" />
					</button>

					{isDesktop && !isMacDesktop && (
						<div className="border-border-subtle ml-1 flex h-9 items-stretch border-l">
							<button
								type="button"
								aria-label={tr('Minimize window')}
								title={tr('Minimize')}
								onClick={() => void minimizeDesktopWindow()}
								className="hover:bg-hover text-ink-muted hover:text-ink flex w-10 items-center justify-center transition-colors"
							>
								<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
									<line x1="1" y1="5.5" x2="9" y2="5.5" stroke="currentColor" strokeWidth="1" />
								</svg>
							</button>
							<button
								type="button"
								aria-label={windowMaximized ? tr('Restore window') : tr('Maximize window')}
								title={windowMaximized ? tr('Restore') : tr('Maximize')}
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
								aria-label={tr('Close window')}
								title={tr('Close')}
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
		</>
	)
}
