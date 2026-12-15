// StudioRoot — Desktop Studio Shell
// ---------------------------------
// Description: Top-level React island assembling AppBar (with StudioLink Persona Switcher),
// ToolOptionsBar (with ViewportLensStrip), ToolRail, dockable panels, WebGL2 Viewport, and BottomBar.

import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { sweepUnusedAssets } from '../../lib/assetStore'
import {
	computeAdaptiveBrushMax,
	computeAdaptiveSmartBrushMax,
	stepBrushSize
} from '../../lib/brushGeometry'
import { bytesToDataUrl } from '../../lib/container'
import { requestStudioConfirm } from '../../lib/confirmDialog'
import { loadProjectContainerAsync, saveProjectContainerAsync } from '../../lib/containerClient'
import { formatPsdImportToast, importPsdToDocument, isPsdFileName } from '../../lib/psdInterop'
import { createDocumentFromImages } from '../../lib/documentFactory'
import { isDocumentDirty } from '../../lib/documentTabs'
import { getDocFileHandle, saveBytesToDocHandle, setDocNativePath } from '../../lib/fileHandles'
import { useT } from '../../lib/i18n'
import {
	clearAutosave,
	collectAllWorkspaceBlobRefs,
	fileToDataUrl,
	loadAutosave,
	loadWorkspaceRecord,
	measureImageDataUrl,
	saveWorkspaceRecord
} from '../../lib/localFiles'
import { sanitizeSvgMarkup } from '../../lib/svgParser'
import {
	closeAllDetachedStudioWindows,
	copyImageBlobToClipboard,
	extractClipboardImageFiles,
	isTauriRuntime,
	readNativeFileBinary,
	setDesktopWindowTitle,
	subscribeDesktopCloseRequested,
	subscribeDetachedWindowClosed,
	subscribeTauriDesktopEvents,
	takeTauriStartupFiles,
	takeTauriStartupFolder,
	type NativeFileMeta
} from '../../lib/platform'
import { emitMainWindowClosing, startMainWindowSyncHost } from '../../lib/multiWindowController'
import { parseStudioWindowRole } from '../../lib/multiWindowSync'
import { isToolAvailableInWorkflow, normalizeLegacyWorkspaceMode } from '../../lib/toolRegistry'
import { loadDetachedPanelPrefs } from '../../lib/viewportLayout'
import type { ToolId } from '../../lib/types'
import {
	packWorkspaceToBlobs,
	slicesShallowEqual,
	unpackWorkspaceFromBlobs,
	type PersistedWorkspaceSlice
} from '../../lib/workspacePersistence'
import { useShootStore } from '../../store/shootStore'
import {
	applyColorSchemeMeta,
	getActiveDocument,
	getSelectedLayerIds,
	useStudioStore
} from '../../store/studioStore'
import { AppBar } from './AppBar'
import { BottomBar } from './BottomBar'
import { ConfirmDialog } from './ConfirmDialog'
const ConvertLayerDialog = lazy(() =>
	import('./ConvertLayerDialog').then((m) => ({ default: m.ConvertLayerDialog }))
)
import { DetachedPanelShell } from './dock/DetachedPanelShell'
import { DetachedViewShell } from './dock/DetachedViewShell'
import { DockColumnView } from './dock/DockColumnView'
import { DockDragProvider } from './dock/dockDragContext'
import { FloatingDockView } from './dock/FloatingDockView'
import { NewDocDialog } from './NewDocDialog'
import { ShootFilmstripDrawer } from './ShootLibraryBar'
import { StudioErrorBoundary } from './StudioErrorBoundary'
import { ToolOptionsBar } from './ToolOptionsBar'
import { ToolRail } from './ToolRail'

const ExportDialog = lazy(() => import('./ExportDialog').then((m) => ({ default: m.ExportDialog })))
const SettingsDialog = lazy(() =>
	import('./SettingsDialog').then((m) => ({ default: m.SettingsDialog }))
)
const CropResizeDialog = lazy(() =>
	import('./CropResizeDialog').then((m) => ({ default: m.CropResizeDialog }))
)
const PatternDialog = lazy(() =>
	import('./PatternDialog').then((m) => ({ default: m.PatternDialog }))
)
const ProceduralStudioDialog = lazy(() =>
	import('./ProceduralStudioDialog').then((m) => ({ default: m.ProceduralStudioDialog }))
)
const ShortcutsDialog = lazy(() =>
	import('./ShortcutsDialog').then((m) => ({ default: m.ShortcutsDialog }))
)
const AboutDialog = lazy(() => import('./AboutDialog').then((m) => ({ default: m.AboutDialog })))
import {
	cycleEraserMode,
	cycleFillToolMode,
	cycleHealMode,
	cycleLassoKind,
	cycleMarqueeKind,
	cyclePenMode,
	cyclePixelPencilSize,
	cycleShapeKind,
	cycleSmartSelectKind,
	cycleToneBrushMode
} from './toolVariants'
import { getActiveCompositor, stepActiveViewportZoom } from './Viewport'
import { DocTabDragProvider } from './viewport/docTabDragContext'
import { ViewportWorkspace } from './viewport/ViewportWorkspace'

function pickPersistedSlice(
	s: ReturnType<typeof useStudioStore.getState>
): PersistedWorkspaceSlice {
	return {
		documents: s.documents,
		activeDocId: s.activeDocId,
		workspaceMode: s.workspaceMode,
		activeTool: s.activeTool,
		inspectorTab: s.inspectorTab,
		viewChannel: s.viewChannel,
		inspectSoloSelected: s.inspectSoloSelected,
		depthColormap: s.depthColormap,
		normalDiagOverlay: s.normalDiagOverlay,
		inspectOverlayOpacity: s.inspectOverlayOpacity,
		leftPanelOpen: s.leftPanelOpen,
		rightPanelOpen: s.rightPanelOpen,
		selectedLightId: s.selectedLightId,
		usageLedger: s.usageLedger,
		sessionSpendUsd: s.sessionSpendUsd
	}
}

// Module-level save coordinator survives React Fast Refresh remounts
let lastSavedSlice: PersistedWorkspaceSlice | null = null
let lastCleanSeq = 0
let saveInFlight = false
let inFlightSavePromise: Promise<void> | null = null
let pendingSave = false
let savesSinceSweep = 0

async function flushWorkspaceSave(force = false): Promise<void> {
	const st = useStudioStore.getState()
	if (!st.workspaceHydrated) return
	const current = pickPersistedSlice(st)
	if (!force && slicesShallowEqual(lastSavedSlice, current)) return
	if (saveInFlight) {
		pendingSave = true
		if (force && inFlightSavePromise) {
			await inFlightSavePromise
		}
		return
	}

	saveInFlight = true
	pendingSave = false
	const prevSavedAt = st.autosaveState.savedAt
	st.setAutosaveState({ status: 'saving', savedAt: prevSavedAt })

	const run = (async () => {
		try {
			const packed = await packWorkspaceToBlobs(current, { maxHistory: 24 })
			try {
				await saveWorkspaceRecord(packed)
				lastSavedSlice = current
				useStudioStore.getState().setAutosaveState({ status: 'saved', savedAt: packed.savedAt })
				savesSinceSweep++
				if (savesSinceSweep >= 6) {
					savesSinceSweep = 0
					void collectAllWorkspaceBlobRefs().then((allRefs) => {
						for (const h of packed.blobRefs) allRefs.add(h)
						return sweepUnusedAssets(allRefs)
					})
				}
			} catch {
				// QuotaExceededError fallback: retry with minimal undo history
				const trimmed = await packWorkspaceToBlobs(current, { maxHistory: 2 })
				await saveWorkspaceRecord(trimmed)
				lastSavedSlice = current
				useStudioStore.getState().setAutosaveState({ status: 'saved', savedAt: trimmed.savedAt })
				void collectAllWorkspaceBlobRefs().then((allRefs) => {
					for (const h of trimmed.blobRefs) allRefs.add(h)
					return sweepUnusedAssets(allRefs)
				})
			}
		} catch {
			useStudioStore.getState().setAutosaveState({
				status: 'error',
				savedAt: prevSavedAt,
				error: 'Storage full or unavailable'
			})
		} finally {
			saveInFlight = false
			inFlightSavePromise = null
			if (pendingSave) {
				await flushWorkspaceSave(force)
			}
		}
	})()
	inFlightSavePromise = run
	await run
}

export default function StudioRoot() {
	const [role] = useState(() => parseStudioWindowRole())

	return (
		<StudioErrorBoundary>
			{role.kind === 'view' ? (
				<DetachedViewShell role={role} />
			) : role.kind === 'panel' ? (
				<DetachedPanelShell role={role} />
			) : (
				<StudioShell />
			)}
		</StudioErrorBoundary>
	)
}

function StudioShell() {
	const t = useT()
	const statusMessage = useStudioStore((s) => s.statusMessage)
	const toast = useStudioStore((s) => s.toast)
	const settings = useStudioStore((s) => s.settings)
	const zenMode = useStudioStore((s) => s.dockLayout.zenMode)
	const toggleZenMode = useStudioStore((s) => s.toggleZenMode)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const settingsOpen = useStudioStore((s) => s.settingsOpen)
	const cropDialogOpen = useStudioStore((s) => s.cropDialogOpen)
	const patternDialogOpen = useStudioStore((s) => s.patternDialogOpen)
	const proceduralDialogOpen = useStudioStore((s) => s.proceduralDialogOpen)
	const convertDialogState = useStudioStore((s) => s.convertDialogState)
	const exportOpen = useStudioStore((s) => s.exportOpen)
	const shortcutsOpen = useStudioStore((s) => s.shortcutsOpen)
	const aboutOpen = useStudioStore((s) => s.aboutOpen)

	const initDemo = useStudioStore((s) => s.initDemo)
	const hydrateWorkspace = useStudioStore((s) => s.hydrateWorkspace)
	const setWorkspaceHydrated = useStudioStore((s) => s.setWorkspaceHydrated)
	const addDocument = useStudioStore((s) => s.addDocument)
	const addRasterLayer = useStudioStore((s) => s.addRasterLayer)
	const updateSettings = useStudioStore((s) => s.updateSettings)
	const setWorkspaceMode = useStudioStore((s) => s.setWorkspaceMode)
	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const setBrush = useStudioStore((s) => s.setBrush)
	const undo = useStudioStore((s) => s.undo)
	const redo = useStudioStore((s) => s.redo)
	const requestFitView = useStudioStore((s) => s.requestFitView)
	const setExportOpen = useStudioStore((s) => s.setExportOpen)
	const setShortcutsOpen = useStudioStore((s) => s.setShortcutsOpen)
	const showToast = useStudioStore((s) => s.showToast)
	const clearToast = useStudioStore((s) => s.clearToast)
	const selectLayer = useStudioStore((s) => s.selectLayer)
	const selectAllLayers = useStudioStore((s) => s.selectAllLayers)
	const duplicateLayers = useStudioStore((s) => s.duplicateLayers)
	const deleteLayers = useStudioStore((s) => s.deleteLayers)
	const moveLayersOrder = useStudioStore((s) => s.moveLayersOrder)
	const nudgeLayers = useStudioStore((s) => s.nudgeLayers)

	const commandInputRef = useRef<HTMLInputElement>(null)
	const [draggingFile, setDraggingFile] = useState(false)

	// Initial boot: restore saved workspace automatically, or load deep-linked / default demo
	useEffect(() => {
		let cancelled = false
		void useStudioStore.getState().hydrateCustomPatterns()
		const params = new URLSearchParams(window.location.search)
		const lang = params.get('lang')
		if (lang === 'en' || lang === 'fr') updateSettings({ locale: lang })

		const theme = params.get('theme')
		if (theme === 'light' || theme === 'dark') {
			updateSettings({ colorScheme: theme })
		} else {
			applyColorSchemeMeta(useStudioStore.getState().settings.colorScheme)
		}

		const demoParam = params.get('demo')
		const hasDemoParam = demoParam === 'mug' || demoParam === 'sol' || demoParam === 'blank'
		const modeParam = params.get('mode')
		const applyModeParam = () => {
			if (modeParam) {
				setWorkspaceMode(normalizeLegacyWorkspaceMode(modeParam))
			}
		}

		const boot = async () => {
			// Preserve live in-memory state across React Fast Refresh remounts
			if (useStudioStore.getState().workspaceHydrated && !hasDemoParam) {
				applyModeParam()
				return
			}

			if (hasDemoParam) {
				await initDemo(demoParam)
				if (cancelled) return
				applyModeParam()
				lastSavedSlice = pickPersistedSlice(useStudioStore.getState())
				setWorkspaceHydrated(true)
				return
			}

			// 1. Try v3 binary-blob (or auto-migrate legacy v2) multi-doc workspace
			const rawRecord = await loadWorkspaceRecord()
			const unpacked = await unpackWorkspaceFromBlobs(rawRecord)
			if (unpacked && !cancelled) {
				hydrateWorkspace(unpacked.state, unpacked.savedAt)
				applyModeParam()
				// If migrated from legacy v2, leave lastSavedSlice null so next save writes v3 blobs
				lastSavedSlice = unpacked.migratedFromV2
					? null
					: pickPersistedSlice(useStudioStore.getState())
				return
			}

			// 2. Migrate legacy v1 .imagelab autosave if present
			const legacy = await loadAutosave()
			if (legacy?.bytes && !cancelled) {
				try {
					const doc = await loadProjectContainerAsync(legacy.bytes)
					if (cancelled) return
					const cur = useStudioStore.getState()
					hydrateWorkspace(
						{
							...pickPersistedSlice(cur),
							documents: [doc],
							activeDocId: doc.id,
							selectedLightId: doc.relight.lights[0]?.id ?? null
						},
						legacy.savedAt ?? Date.now()
					)
					applyModeParam()
					lastSavedSlice = null
					await flushWorkspaceSave(true)
					void clearAutosave()
					return
				} catch {
					// Corrupt legacy archive — fall through to fresh demo
				}
			}

			// 3. Fresh first launch: open a clean blank canvas without overwriting storage
			await initDemo('blank')
			if (cancelled) return
			applyModeParam()
			lastSavedSlice = pickPersistedSlice(useStudioStore.getState())
			setWorkspaceHydrated(true)
		}

		const openStartupDesktopFiles = async () => {
			const startupFolder = await takeTauriStartupFolder()
			if (!cancelled && startupFolder) {
				void useShootStore.getState().openFolderByNativePath(startupFolder.path, startupFolder.name)
			}
			const files = await takeTauriStartupFiles()
			if (cancelled || files.length === 0) return
			for (const entry of files) {
				if (entry.name.toLowerCase().endsWith('.imagelab')) {
					try {
						const loaded = await loadProjectContainerAsync(entry.bytes)
						loaded.sourceFileName = entry.name
						if (entry.path) setDocNativePath(loaded.id, entry.path)
						if (!cancelled) addDocument(loaded)
					} catch (err) {
						if (!cancelled) {
							showToast(err instanceof Error ? err.message : t('openFailed'), 'error')
						}
					}
				} else if (isPsdFileName(entry.name)) {
					try {
						const loaded = importPsdToDocument(entry.bytes, entry.name)
						if (!cancelled) {
							addDocument(loaded)
							const notice = formatPsdImportToast(entry.name, loaded)
							showToast(notice.message, notice.tone)
						}
					} catch (err) {
						if (!cancelled) {
							showToast(err instanceof Error ? err.message : 'Failed to open PSD file', 'error')
						}
					}
				} else {
					const dataUrl = bytesToDataUrl(entry.bytes, entry.mime || 'image/png')
					const dims = await measureImageDataUrl(dataUrl)
					if (!cancelled) {
						const curDoc = getActiveDocument(useStudioStore.getState())
						if (curDoc.layers.length === 0) {
							addDocument(
								createDocumentFromImages([
									{ name: entry.name, srcDataUrl: dataUrl, width: dims.width, height: dims.height }
								])
							)
						} else {
							addRasterLayer({
								name: entry.name,
								srcDataUrl: dataUrl,
								width: dims.width,
								height: dims.height
							})
						}
					}
				}
			}
		}

		void boot().then(() => openStartupDesktopFiles())
		return () => {
			cancelled = true
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [])

	// Sync window & document title with active project name and dirty indicator
	const activeDocDirty = isDocumentDirty(activeDoc)
	useEffect(() => {
		const title = `${activeDocDirty ? '● ' : ''}${activeDoc.name} — ImageLab`
		document.title = title
		void setDesktopWindowTitle(title)
	}, [activeDoc.name, activeDocDirty])

	// Native Tauri desktop events: single-instance opens, OS drag-and-drop, and unsaved close guard
	useEffect(() => {
		if (!isTauriRuntime()) return
		let disposed = false
		let unsubEvents: (() => void) | undefined
		let unsubClose: (() => void) | undefined

		const openNativeFiles = async (metas: NativeFileMeta[], asDrop: boolean) => {
			for (const meta of metas) {
				if (disposed) return
				try {
					const bytes = await readNativeFileBinary(meta.path)
					if (disposed) return
					if (meta.name.toLowerCase().endsWith('.imagelab')) {
						const loaded = await loadProjectContainerAsync(bytes)
						loaded.sourceFileName = meta.name
						setDocNativePath(loaded.id, meta.path)
						addDocument(loaded)
					} else if (isPsdFileName(meta.name)) {
						const loaded = importPsdToDocument(bytes, meta.name)
						addDocument(loaded)
						const notice = formatPsdImportToast(meta.name, loaded)
						showToast(notice.message, notice.tone)
					} else {
						const dataUrl = bytesToDataUrl(bytes, meta.mime || 'image/png')
						const dims = await measureImageDataUrl(dataUrl)
						if (asDrop) {
							addRasterLayer({
								name: meta.name,
								srcDataUrl: dataUrl,
								width: dims.width,
								height: dims.height
							})
						} else {
							addDocument(
								createDocumentFromImages([
									{ name: meta.name, srcDataUrl: dataUrl, width: dims.width, height: dims.height }
								])
							)
						}
					}
				} catch (err) {
					showToast(err instanceof Error ? err.message : t('openFailed'), 'error')
				}
			}
		}

		void subscribeTauriDesktopEvents({
			onOpenFiles: (files) => void openNativeFiles(files, false),
			onOpenFolder: (folder) => {
				void useShootStore.getState().openFolderByNativePath(folder.path, folder.name)
			},
			onDragHover: (hovering) => setDraggingFile(hovering),
			onNativeDrop: (payload) => {
				setDraggingFile(false)
				if (payload.folder) {
					void useShootStore
						.getState()
						.openFolderByNativePath(payload.folder.path, payload.folder.name)
				}
				if (payload.files.length > 0) {
					void openNativeFiles(payload.files, true)
				}
			}
		}).then((fn) => {
			if (disposed) fn()
			else unsubEvents = fn
		})

		void subscribeDesktopCloseRequested({
			getDirtyCount: () => useStudioStore.getState().documents.filter(isDocumentDirty).length,
			onConfirmClose: async () => {
				const st = useStudioStore.getState()
				const dirtyDocs = st.documents.filter(isDocumentDirty)
				if (dirtyDocs.length === 0) return true
				if (dirtyDocs.length === 1) {
					const dirtyDoc = dirtyDocs[0]!
					const action = await requestStudioConfirm({
						title: t('unsavedChangesTitle'),
						message: t('unsavedQuitConfirm'),
						items: [dirtyDoc.name],
						confirmId: 'discard',
						confirmLabel: t('discardAndQuit'),
						confirmTone: 'danger',
						saveLabel: t('saveAndQuit'),
						cancelLabel: t('cancel')
					})
					if (action === 'cancel') return false
					if (action === 'save') {
						try {
							const bytes = await saveProjectContainerAsync(dirtyDoc)
							const safeName =
								dirtyDoc.sourceFileName ||
								`${dirtyDoc.name.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'project'}.imagelab`
							const res = await saveBytesToDocHandle(dirtyDoc.id, safeName, bytes, false)
							if (!res.saved) return false
							st.markDocumentSaved(dirtyDoc.id, res.fileName ?? safeName)
							return true
						} catch (err) {
							showToast(err instanceof Error ? err.message : 'Save failed', 'error')
							return false
						}
					}
					return true
				}
				const action = await requestStudioConfirm({
					title: t('unsavedChangesTitle'),
					message: t('unsavedQuitMultipleConfirm'),
					items: dirtyDocs.map((d) => d.name),
					confirmId: 'discard',
					confirmLabel: t('discardAndQuit'),
					confirmTone: 'danger',
					saveLabel: t('saveAllAndQuit'),
					cancelLabel: t('cancel')
				})
				if (action === 'cancel') return false
				if (action === 'save') {
					for (const dirtyDoc of dirtyDocs) {
						try {
							const bytes = await saveProjectContainerAsync(dirtyDoc)
							const safeName =
								dirtyDoc.sourceFileName ||
								`${dirtyDoc.name.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'project'}.imagelab`
							const res = await saveBytesToDocHandle(dirtyDoc.id, safeName, bytes, false)
							if (!res.saved) return false
							st.markDocumentSaved(dirtyDoc.id, res.fileName ?? safeName)
						} catch (err) {
							showToast(err instanceof Error ? err.message : 'Save failed', 'error')
							return false
						}
					}
					return true
				}
				return action === 'discard'
			},
			onBeforeQuit: async () => {
				emitMainWindowClosing()
				await closeAllDetachedStudioWindows()
				await flushWorkspaceSave(true)
			}
		}).then((fn) => {
			if (disposed) fn()
			else unsubClose = fn
		})

		return () => {
			disposed = true
			unsubEvents?.()
			unsubClose?.()
		}
	}, [addDocument, addRasterLayer, showToast, t])

	// System clipboard paste (Ctrl+V image, SVG markup, or plain text into a new layer)
	useEffect(() => {
		const onPaste = async (e: ClipboardEvent) => {
			const activeEl = document.activeElement as HTMLElement | null
			const tag = activeEl?.tagName
			if (
				tag === 'INPUT' ||
				tag === 'TEXTAREA' ||
				tag === 'SELECT' ||
				activeEl?.isContentEditable ||
				document.querySelector('dialog[open]')
			) {
				return
			}
			const files = extractClipboardImageFiles(e.clipboardData)
			if (files.length > 0) {
				e.preventDefault()
				for (const file of files) {
					const dataUrl = await fileToDataUrl(file)
					const dims = await measureImageDataUrl(dataUrl)
					addRasterLayer({
						name: file.name || 'Pasted Image',
						srcDataUrl: dataUrl,
						width: dims.width,
						height: dims.height
					})
				}
				showToast(t('pastedLayer'), 'success')
				return
			}
			const rawSvg = e.clipboardData?.getData('image/svg+xml')?.trim()
			const rawText = e.clipboardData?.getData('text/plain')?.trim()
			const svgCandidate =
				rawSvg && rawSvg.includes('<svg')
					? rawSvg
					: rawText && /^<svg[\s>]/i.test(rawText)
						? rawText
						: null
			if (svgCandidate) {
				e.preventDefault()
				const safe = sanitizeSvgMarkup(svgCandidate)
				const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safe)}`
				const dims = await measureImageDataUrl(dataUrl).catch(() => ({ width: 512, height: 512 }))
				addRasterLayer({
					name: 'Pasted SVG',
					srcDataUrl: dataUrl,
					width: dims.width,
					height: dims.height
				})
				showToast(t('pastedLayer'), 'success')
				return
			}
			if (rawText && rawText.length <= 2000) {
				e.preventDefault()
				useStudioStore.getState().addTextLayer(rawText)
				showToast(t('pastedLayer'), 'success')
			}
		}
		window.addEventListener('paste', onPaste)
		return () => window.removeEventListener('paste', onPaste)
	}, [addRasterLayer, showToast, t])

	// Sync color-scheme changes across browser tabs
	useEffect(() => {
		const onStorage = (e: StorageEvent) => {
			if (e.key === 'imagelab-color-scheme') {
				const val = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'system'
				updateSettings({ colorScheme: val })
			}
		}
		window.addEventListener('storage', onStorage)
		return () => window.removeEventListener('storage', onStorage)
	}, [updateSettings])

	// 400 ms debounced IndexedDB workspace autosave + reload/HMR/visibility flush
	useEffect(() => {
		let debounceTimer: ReturnType<typeof setTimeout> | null = null

		const unsub = useStudioStore.subscribe((state) => {
			if (state.cleanSyncSeq !== lastCleanSeq) {
				lastCleanSeq = state.cleanSyncSeq
				lastSavedSlice = pickPersistedSlice(state)
				if (debounceTimer) clearTimeout(debounceTimer)
				return
			}
			if (!state.workspaceHydrated) return
			const cur = pickPersistedSlice(state)
			if (slicesShallowEqual(lastSavedSlice, cur)) return
			if (debounceTimer) clearTimeout(debounceTimer)
			debounceTimer = setTimeout(() => {
				debounceTimer = null
				void flushWorkspaceSave()
			}, 400)
		})

		const onVisChange = () => {
			if (document.visibilityState === 'hidden') void flushWorkspaceSave()
		}
		const onFlush = () => {
			void flushWorkspaceSave()
		}
		const onBeforeUnload = (e: BeforeUnloadEvent) => {
			emitMainWindowClosing()
			void closeAllDetachedStudioWindows()
			void flushWorkspaceSave()
			if (!isTauriRuntime()) {
				const st = useStudioStore.getState()
				const hasUnsavedFile = st.documents.some(
					(d) => Boolean(getDocFileHandle(d.id)) && isDocumentDirty(d)
				)
				if (hasUnsavedFile || Boolean(st.busyJob)) {
					e.preventDefault()
				}
			}
		}
		document.addEventListener('visibilitychange', onVisChange)
		window.addEventListener('pagehide', onFlush)
		window.addEventListener('beforeunload', onBeforeUnload)

		const hot = (import.meta as { hot?: { on: (ev: string, cb: () => void) => void } }).hot
		hot?.on('vite:beforeFullReload', onFlush)

		return () => {
			unsub()
			if (debounceTimer) clearTimeout(debounceTimer)
			document.removeEventListener('visibilitychange', onVisChange)
			window.removeEventListener('pagehide', onFlush)
			window.removeEventListener('beforeunload', onBeforeUnload)
		}
	}, [])

	// Multi-Window Master Sync Host + Tauri secondary-window close listener + persisted panel restore
	useEffect(() => {
		const stopHost = startMainWindowSyncHost({
			onDetachedClosed: (label, kind, bounds) => {
				useStudioStore.getState().handleDetachedWindowClosed(label, kind, bounds)
			},
			onDockBack: (msg) => {
				void useStudioStore
					.getState()
					.reDockDetachedWindow(msg.label, msg.kind, { panels: msg.panels })
			}
		})

		let unsubTauriClosed: (() => void) | undefined
		if (isTauriRuntime()) {
			void subscribeDetachedWindowClosed((info) => {
				const kind = info.label.startsWith('imagelab-panel-') ? 'panel' : 'view'
				useStudioStore.getState().handleDetachedWindowClosed(info.label, kind, info)
			}).then((fn) => {
				unsubTauriClosed = fn
			})

			// Restore persisted secondary OS panel windows on desktop startup
			const savedPanels = loadDetachedPanelPrefs()
			for (const rec of savedPanels) {
				if (rec.panels && rec.panels.length > 0 && rec.activePanel) {
					void useStudioStore.getState().popOutPanelGroup(rec.panels, rec.activePanel, {
						x: rec.x,
						y: rec.y,
						width: rec.width,
						height: rec.height
					})
				}
			}
		}

		return () => {
			stopHost()
			unsubTauriClosed?.()
		}
	}, [])

	// Auto-dismiss visible toast after 2.8s
	useEffect(() => {
		if (!toast) return
		const tId = setTimeout(() => clearToast(), 2800)
		return () => clearTimeout(tId)
	}, [toast, clearToast])

	// Global keyboard shortcuts
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (!e.key || e.defaultPrevented) return
			const activeEl = document.activeElement as HTMLElement | null
			const tag = activeEl?.tagName
			const isEditingText =
				tag === 'INPUT' ||
				tag === 'TEXTAREA' ||
				tag === 'SELECT' ||
				Boolean(activeEl?.isContentEditable)
			const hasOpenDialog = Boolean(document.querySelector('dialog[open]'))
			const hasOpenPopover = Boolean(document.querySelector('[popover]:popover-open'))
			const mod = e.ctrlKey || e.metaKey

			// Allow Ctrl/Cmd+S anywhere outside modal dialogs
			if (mod && e.key.toLowerCase() === 's' && !hasOpenDialog) {
				e.preventDefault()
				const st = useStudioStore.getState()
				const doc = getActiveDocument(st)
				const safeName =
					doc.sourceFileName ||
					`${doc.name.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'project'}.imagelab`
				void saveProjectContainerAsync(doc)
					.then((bytes) => saveBytesToDocHandle(doc.id, safeName, bytes, e.shiftKey))
					.then((res) => {
						if (res.saved) {
							st.markDocumentSaved(doc.id, res.fileName ?? safeName)
							showToast(`Saved ${res.fileName ?? safeName}`, 'success')
						}
					})
					.catch((err) => {
						showToast(err instanceof Error ? err.message : 'Save failed', 'error')
					})
				return
			}

			// Protect native editing inside inputs, modals, and open popovers
			if (isEditingText || hasOpenDialog) return
			if (hasOpenPopover && e.key !== 'Escape') return

			if (mod && e.key.toLowerCase() === 'z') {
				e.preventDefault()
				if (e.shiftKey) redo()
				else undo()
				return
			}
			if (mod && e.key.toLowerCase() === 'y') {
				e.preventDefault()
				redo()
				return
			}
			if (mod && e.altKey && e.shiftKey && e.key.toLowerCase() === 'e') {
				const comp = getActiveCompositor()
				if (comp) {
					e.preventDefault()
					const st = useStudioStore.getState()
					const doc = getActiveDocument(st)
					void comp.exportCanvasDataUrl(doc, true).then((url) => {
						st.stampVisibleLayer(url)
						showToast(t('stampVisible'), 'success')
					})
				}
				return
			}
			if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'e') {
				e.preventDefault()
				setExportOpen(true)
				return
			}
			if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'e') {
				e.preventDefault()
				const st = useStudioStore.getState()
				const ids = getSelectedLayerIds(st)
				if (ids.length > 1) {
					void st.mergeSelectedLayers(ids)
				} else if (ids.length === 1) {
					void st.mergeLayerDown(ids[0]!)
				}
				return
			}
			if (mod && e.shiftKey && e.key.toLowerCase() === 'c') {
				const comp = getActiveCompositor()
				if (comp) {
					e.preventDefault()
					const doc = getActiveDocument(useStudioStore.getState())
					void comp.exportCompositedBlob(doc, 'image/png', 0.92, true).then(async (blob) => {
						const ok = await copyImageBlobToClipboard(blob)
						if (ok) showToast(t('copiedToClipboard'), 'success')
					})
				}
				return
			}
			if (mod && e.key === '0') {
				e.preventDefault()
				requestFitView()
				return
			}
			if (mod && (e.key === '+' || e.key === '=')) {
				e.preventDefault()
				stepActiveViewportZoom(1.25)
				return
			}
			if (mod && (e.key === '-' || e.key === '_')) {
				e.preventDefault()
				stepActiveViewportZoom(0.8)
				return
			}
			if (mod && e.key === '1') {
				e.preventDefault()
				stepActiveViewportZoom(1, true)
				return
			}
			if (mod && e.key === '\\') {
				e.preventDefault()
				const st = useStudioStore.getState()
				if (e.shiftKey) st.toggleSideDocks()
				else st.toggleZenMode()
				return
			}
			if (mod && e.key.toLowerCase() === 'a') {
				e.preventDefault()
				const st = useStudioStore.getState()
				if (
					st.activeTool === 'direct-select' ||
					(st.activeTool === 'pen' && st.selectedNodeIds.length > 0)
				) {
					const doc = getActiveDocument(st)
					const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
					if (sel?.shapeSpec?.path) {
						const allIds = sel.shapeSpec.path.subPaths.flatMap((sp) => sp.nodes.map((n) => n.id))
						if (allIds.length > 0) {
							st.setSelectedNodeIds(allIds)
							return
						}
					}
				}
				selectAllLayers()
				return
			}
			if (mod && e.key.toLowerCase() === 'g') {
				e.preventDefault()
				const st = useStudioStore.getState()
				if (e.shiftKey) {
					const doc = getActiveDocument(st)
					const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
					if (sel?.groupId) st.ungroupLayers(sel.groupId)
				} else {
					st.groupSelectedLayers()
				}
				return
			}
			if (mod && e.key.toLowerCase() === 'j') {
				e.preventDefault()
				const st = useStudioStore.getState()
				if (st.activeSelection) {
					void st.duplicateSelectionToLayer()
				} else {
					const ids = getSelectedLayerIds(st)
					if (ids.length > 0) duplicateLayers(ids)
				}
				return
			}
			if (mod && e.key.toLowerCase() === 'd') {
				e.preventDefault()
				const st = useStudioStore.getState()
				if (st.activeSelection) {
					st.setActiveSelection(null)
				} else {
					const ids = getSelectedLayerIds(st)
					if (ids.length > 0) duplicateLayers(ids)
				}
				return
			}
			if (mod && e.key.toLowerCase() === 'i') {
				const st = useStudioStore.getState()
				if (e.shiftKey && st.activeSelection) {
					e.preventDefault()
					void st.invertActiveSelection()
					return
				}
				const doc = getActiveDocument(st)
				const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
				if (
					!e.shiftKey &&
					sel?.maskDataUrl &&
					(st.layerEditTarget === 'mask' ||
						st.viewChannel === 'mask' ||
						(st.activeTool === 'eraser' && st.eraserMode === 'mask'))
				) {
					e.preventDefault()
					st.invertLayerMask(sel.id)
					showToast('Inverted layer mask', 'info')
					return
				}
			}
			if (mod && e.key === ']') {
				e.preventDefault()
				const ids = getSelectedLayerIds(useStudioStore.getState())
				if (ids.length > 0) moveLayersOrder(ids, 'up')
				return
			}
			if (mod && e.key === '[') {
				e.preventDefault()
				const ids = getSelectedLayerIds(useStudioStore.getState())
				if (ids.length > 0) moveLayersOrder(ids, 'down')
				return
			}

			// Honor Tab / Shift+Tab for standard UI focus traversal; only toggle Zen/Docks when canvas or body has focus
			if (e.key === 'Tab' && !mod && !e.altKey) {
				const focusOnInteractiveChrome = Boolean(
					activeEl &&
					activeEl !== document.body &&
					activeEl !== document.documentElement &&
					activeEl.tagName !== 'CANVAS' &&
					!activeEl.hasAttribute('data-viewport-stage')
				)
				if (!focusOnInteractiveChrome) {
					e.preventDefault()
					const st = useStudioStore.getState()
					if (e.shiftKey) st.toggleSideDocks()
					else st.toggleZenMode()
					return
				}
			}

			const shoot = useShootStore.getState()
			const stForShoot = useStudioStore.getState()
			if (shoot.folderName || (stForShoot.workspaceMode === 'shoot' && shoot.items.length > 0)) {
				if (e.altKey && e.key === 'ArrowLeft') {
					e.preventDefault()
					void shoot.stepShootItem(-1)
					return
				}
				if (e.altKey && e.key === 'ArrowRight') {
					e.preventDefault()
					void shoot.stepShootItem(1)
					return
				}
				if (e.altKey && e.key.toLowerCase() === 'g') {
					e.preventDefault()
					if (stForShoot.workspaceMode === 'shoot') {
						stForShoot.setShootStageMode(stForShoot.shootStageMode === 'grid' ? 'loupe' : 'grid')
					} else {
						shoot.setViewMode(shoot.viewMode === 'grid' ? 'strip' : 'grid')
					}
					return
				}
				// Only intercept single-key culling hotkeys (0-5, P, X, U) when actively in Grid culling view
				const inShootCulling =
					shoot.viewMode === 'grid' ||
					(stForShoot.workspaceMode === 'shoot' &&
						stForShoot.shootStageMode === 'grid' &&
						shoot.items.length > 0 &&
						!mod &&
						!e.altKey)
				if (inShootCulling) {
					const targetIds =
						shoot.selectedItemIds.length > 0
							? shoot.selectedItemIds
							: shoot.activeItemId
								? [shoot.activeItemId]
								: []
					if (/^[0-5]$/.test(e.key) && targetIds.length > 0) {
						e.preventDefault()
						shoot.setItemRating(targetIds, Number(e.key) as 0 | 1 | 2 | 3 | 4 | 5)
						return
					}
					if (e.key.toLowerCase() === 'p' && targetIds.length > 0) {
						e.preventDefault()
						const cur = shoot.items.find((it) => it.id === targetIds[0])
						shoot.setItemFlag(targetIds, cur?.flag === 'pick' ? 'none' : 'pick')
						return
					}
					if (e.key.toLowerCase() === 'x' && targetIds.length > 0) {
						e.preventDefault()
						const cur = shoot.items.find((it) => it.id === targetIds[0])
						shoot.setItemFlag(targetIds, cur?.flag === 'reject' ? 'none' : 'reject')
						return
					}
					if (e.key.toLowerCase() === 'u' && targetIds.length > 0) {
						e.preventDefault()
						shoot.setItemFlag(targetIds, 'none')
						return
					}
					if (
						(shoot.viewMode === 'grid' || stForShoot.shootStageMode === 'grid') &&
						e.key === 'ArrowLeft'
					) {
						e.preventDefault()
						void shoot.stepShootItem(-1)
						return
					}
					if (
						(shoot.viewMode === 'grid' || stForShoot.shootStageMode === 'grid') &&
						e.key === 'ArrowRight'
					) {
						e.preventDefault()
						void shoot.stepShootItem(1)
						return
					}
					if (
						(shoot.viewMode === 'grid' || stForShoot.shootStageMode === 'grid') &&
						e.key === 'Enter' &&
						shoot.activeItemId
					) {
						e.preventDefault()
						void shoot.openShootItem(shoot.activeItemId)
						shoot.setViewMode('strip')
						stForShoot.setShootStageMode('loupe')
						return
					}
				}
			}

			if (e.key === 'Escape') {
				const openDialog = document.querySelector('dialog[open]')
				if (!openDialog) {
					const st = useStudioStore.getState()
					if (st.activeTool === 'crop') {
						e.preventDefault()
						st.cancelActiveCrop()
						return
					}
					if (st.activeSelection) {
						e.preventDefault()
						st.setActiveSelection(null)
						return
					}
					if (
						(st.activeTool === 'direct-select' || st.activeTool === 'pen') &&
						st.selectedNodeIds.length > 0
					) {
						e.preventDefault()
						st.setSelectedNodeIds([])
						return
					}
					if (st.viewChannel !== 'composite') {
						e.preventDefault()
						st.setViewChannel('composite')
						return
					}
					if (getSelectedLayerIds(st).length > 1) {
						e.preventDefault()
						selectLayer(getActiveDocument(st).selectedLayerId)
						return
					}
				}
			}
			if (e.key === 'Enter' && !mod && !e.altKey) {
				const openDialog = document.querySelector('dialog[open]')
				if (!openDialog) {
					const st = useStudioStore.getState()
					if (st.activeTool === 'crop') {
						e.preventDefault()
						st.applyActiveCrop()
						return
					}
				}
			}

			if (e.key === '?') {
				e.preventDefault()
				setShortcutsOpen(true)
				return
			}
			if (e.key === 'Delete' || e.key === 'Backspace') {
				const st = useStudioStore.getState()
				// Photoshop-standard selection fill: Alt+Backspace = Foreground, Ctrl/Cmd+Backspace = Background
				if (st.activeSelection && (e.altKey || mod)) {
					e.preventDefault()
					const doc = getActiveDocument(st)
					const selLayer = doc.layers.find((l) => l.id === doc.selectedLayerId)
					const isMask = Boolean(st.layerEditTarget === 'mask' && selLayer?.maskDataUrl)
					if (e.altKey) {
						void st.fillSelectedRegion(isMask ? st.maskBrushColor : st.brushColor)
					} else {
						void st.fillSelectedRegion(isMask ? st.maskBrushSecondaryColor : st.brushSecondaryColor)
					}
					return
				}
				if (
					(st.activeTool === 'direct-select' || st.activeTool === 'pen') &&
					st.selectedNodeIds.length > 0
				) {
					const doc = getActiveDocument(st)
					const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
					if (sel?.shapeSpec?.path) {
						e.preventDefault()
						const selSet = new Set(st.selectedNodeIds)
						const nextSubs = sel.shapeSpec.path.subPaths
							.map((sp) => {
								const nodes = sp.nodes.filter((n) => !selSet.has(n.id))
								return { ...sp, nodes, closed: nodes.length < 3 ? false : sp.closed }
							})
							.filter((sp) => sp.nodes.length >= 2)
						st.setSelectedNodeIds([])
						if (nextSubs.length > 0) {
							st.updateVectorPathSpec(
								sel.id,
								{ ...sel.shapeSpec.path, subPaths: nextSubs },
								{ reframe: true, commit: true, label: 'Delete Anchor' }
							)
						} else {
							deleteLayers([sel.id])
						}
						return
					}
				}
				if (st.activeSelection) {
					e.preventDefault()
					void st.clearSelectedRegion()
					return
				}
				const doc = getActiveDocument(st)
				const ids = getSelectedLayerIds(st)
				if (ids.length > 0) {
					e.preventDefault()
					const first = doc.layers.find((l) => l.id === ids[0])
					const count = deleteLayers(ids)
					if (count === 1 && first) showToast(`Deleted "${first.name}"`, 'info')
					else if (count > 1) showToast(`Deleted ${count} layers`, 'info')
				}
				return
			}
			if (e.key.startsWith('Arrow')) {
				const st = useStudioStore.getState()
				const step = e.shiftKey ? 10 : 1
				const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
				const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
				if (
					(st.activeTool === 'direct-select' || st.activeTool === 'pen') &&
					st.selectedNodeIds.length > 0
				) {
					const doc = getActiveDocument(st)
					const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
					if (sel?.shapeSpec?.path) {
						e.preventDefault()
						const selSet = new Set(st.selectedNodeIds)
						const nextPath = {
							...sel.shapeSpec.path,
							subPaths: sel.shapeSpec.path.subPaths.map((sp) => ({
								...sp,
								nodes: sp.nodes.map((n) =>
									selSet.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n
								)
							}))
						}
						st.updateVectorPathSpec(sel.id, nextPath, {
							reframe: true,
							commit: true,
							label: 'Nudge Anchor'
						})
						return
					}
				}
				const ids = getSelectedLayerIds(st)
				if (ids.length > 0) {
					e.preventDefault()
					nudgeLayers(ids, dx, dy)
				}
				return
			}
			if (e.key === '/') {
				e.preventDefault()
				commandInputRef.current?.focus()
				return
			}
			if (e.key === '{' || (e.shiftKey && e.key === '[')) {
				const h = Math.max(0, Number((useStudioStore.getState().brushHardness - 0.1).toFixed(2)))
				setBrush({ hardness: h })
				return
			}
			if (e.key === '}' || (e.shiftKey && e.key === ']')) {
				const h = Math.min(1, Number((useStudioStore.getState().brushHardness + 0.1).toFixed(2)))
				setBrush({ hardness: h })
				return
			}
			if (e.key === '[') {
				const st = useStudioStore.getState()
				const doc = getActiveDocument(st)
				if (
					(st.activeTool === 'marquee' || st.activeTool === 'smart-select') &&
					st.marqueeShape === 'smart-brush'
				) {
					const maxSmart = computeAdaptiveSmartBrushMax(doc.width, doc.height)
					st.setSmartSelectOptions({
						brushSize: stepBrushSize(st.smartBrushSize, -1, maxSmart, 4)
					})
				} else {
					const maxBrush = computeAdaptiveBrushMax(doc.width, doc.height)
					setBrush({ size: stepBrushSize(st.brushSize, -1, maxBrush, 1) })
				}
				return
			}
			if (e.key === ']') {
				const st = useStudioStore.getState()
				const doc = getActiveDocument(st)
				if (
					(st.activeTool === 'marquee' || st.activeTool === 'smart-select') &&
					st.marqueeShape === 'smart-brush'
				) {
					const maxSmart = computeAdaptiveSmartBrushMax(doc.width, doc.height)
					st.setSmartSelectOptions({
						brushSize: stepBrushSize(st.smartBrushSize, 1, maxSmart, 4)
					})
				} else {
					const maxBrush = computeAdaptiveBrushMax(doc.width, doc.height)
					setBrush({ size: stepBrushSize(st.brushSize, 1, maxBrush, 1) })
				}
				return
			}
			if (!mod && !e.altKey && !e.shiftKey && /^[0-9]$/.test(e.key)) {
				const st = useStudioStore.getState()
				const ids = getSelectedLayerIds(st)
				if (ids.length > 0) {
					e.preventDefault()
					const opacity = e.key === '0' ? 1 : Number(e.key) / 10
					const patches: Record<string, { opacity: number }> = {}
					for (const id of ids) patches[id] = { opacity }
					st.updateLayersBatch(patches, true, 'Layer Opacity')
				}
				return
			}
			if (e.key === '\\' && !mod && !e.altKey) {
				e.preventDefault()
				useStudioStore.getState().toggleMaskRubylithOverlay()
				return
			}
			if (e.key.toLowerCase() === 'x' && !mod && !e.altKey) {
				useStudioStore.getState().swapBrushColors()
				return
			}
			if (e.key.toLowerCase() === 'd' && !mod && !e.altKey && !e.shiftKey) {
				e.preventDefault()
				const st = useStudioStore.getState()
				const doc = getActiveDocument(st)
				const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
				if (st.layerEditTarget === 'mask' && sel?.maskDataUrl) {
					st.resetMaskBrushColors()
					showToast('Reset mask ink to White (Reveal) / Black (Hide)', 'info')
				} else if (st.activeTool === 'shape' || st.activeTool === 'pen') {
					st.setShapeOptions({ fill: '#c4681e', stroke: '#201815' })
					showToast('Reset vector colors', 'info')
				} else {
					st.resetBrushColors()
					showToast('Reset foreground / background colors', 'info')
				}
				return
			}
			const k = e.key.toLowerCase()
			if (!mod && !e.altKey) {
				const st = useStudioStore.getState()
				const selectIfAllowed = (tool: ToolId) => {
					if (isToolAvailableInWorkflow(tool, st.workspaceMode)) {
						setActiveTool(tool)
						if (tool === 'text') st.setInspectorTab('layer')
						else if (tool === 'light') st.setInspectorTab('relight')
					}
				}
				if (k === 'm') {
					if (e.shiftKey && st.activeTool === 'marquee') {
						st.setMarqueeKind(cycleMarqueeKind(st.marqueeKind))
					}
					selectIfAllowed('marquee')
					return
				}
				if (k === 'l') {
					if (e.shiftKey && st.activeTool === 'lasso') {
						st.setLassoKind(cycleLassoKind(st.lassoKind))
					}
					selectIfAllowed('lasso')
					return
				}
				if (k === 'w') {
					if (e.shiftKey && st.activeTool === 'smart-select') {
						st.setSmartSelectKind(cycleSmartSelectKind(st.smartSelectKind))
					}
					selectIfAllowed('smart-select')
					return
				}
				if (k === 'e') {
					if (e.shiftKey && st.activeTool === 'eraser') {
						st.setEraserMode(cycleEraserMode(st.eraserMode))
					}
					selectIfAllowed('eraser')
					return
				}
				if (k === 'g') {
					if (e.shiftKey && st.activeTool === 'fill') {
						st.setFillOptions({ mode: cycleFillToolMode(st.fillToolMode) })
					}
					selectIfAllowed('fill')
					return
				}
				if (k === 'p') {
					if (e.shiftKey && st.activeTool === 'pen') {
						st.setPenMode(cyclePenMode(st.penMode))
					}
					selectIfAllowed('pen')
					return
				}
				if (k === 'u') {
					if (e.shiftKey && st.activeTool === 'shape') {
						st.setShapeOptions({ kind: cycleShapeKind(st.shapeKind) })
					}
					selectIfAllowed('shape')
					return
				}
				if (k === 'n') {
					if (e.shiftKey && st.activeTool === 'pixel-pencil') {
						st.setPixelPencilOptions({ size: cyclePixelPencilSize(st.pixelPencilSize) })
					}
					const curDoc = getActiveDocument(st)
					if (isToolAvailableInWorkflow('pixel-pencil', st.workspaceMode) || curDoc.pixelArtMode) {
						setActiveTool('pixel-pencil')
					}
					return
				}
				if (k === 'j') {
					if (e.shiftKey && st.activeTool === 'heal') {
						st.setRetouchOptions({ healMode: cycleHealMode(st.healMode) })
					}
					selectIfAllowed('heal')
					return
				}
				if (k === 'o') {
					if (e.shiftKey && st.activeTool === 'tone-brush') {
						st.setRetouchOptions({ toneBrushMode: cycleToneBrushMode(st.toneBrushMode) })
					}
					selectIfAllowed('tone-brush')
					return
				}
				const toolMap: Record<string, ToolId> = {
					v: 'select',
					a: 'direct-select',
					c: 'crop',
					b: 'paint',
					t: 'text',
					k: 'light',
					i: 'eyedropper',
					h: 'hand',
					z: 'zoom'
				}
				if (k in toolMap) {
					selectIfAllowed(toolMap[k]!)
				}
			}
		}

		const onGlobalWheel = (e: WheelEvent) => {
			if (e.ctrlKey || e.metaKey) {
				e.preventDefault()
			}
		}
		const onGesture = (e: Event) => {
			e.preventDefault()
		}

		window.addEventListener('keydown', onKeyDown)
		window.addEventListener('wheel', onGlobalWheel, { passive: false })
		window.addEventListener('gesturestart', onGesture, { passive: false })
		window.addEventListener('gesturechange', onGesture, { passive: false })
		return () => {
			window.removeEventListener('keydown', onKeyDown)
			window.removeEventListener('wheel', onGlobalWheel)
			window.removeEventListener('gesturestart', onGesture)
			window.removeEventListener('gesturechange', onGesture)
		}
	}, [redo, requestFitView, setActiveTool, setBrush, setExportOpen, undo])

	const isExternalFileDrag = (dt: DataTransfer | null): boolean => {
		if (!dt) return false
		const types = Array.from(dt.types)
		if (
			types.includes('application/x-imagelab-layer') ||
			types.includes('application/x-imagelab-feature-idx')
		) {
			return false
		}
		return types.includes('Files')
	}

	const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
		setDraggingFile(false)
		if (!isExternalFileDrag(e.dataTransfer)) return
		e.preventDefault()
		const files = e.dataTransfer.files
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
				addRasterLayer({
					name: file.name,
					srcDataUrl: dataUrl,
					width: dims.width,
					height: dims.height
				})
			}
		}
	}

	return (
		<DocTabDragProvider>
			<div
				data-locale={settings.locale}
				onDragOver={(e) => {
					if (!isExternalFileDrag(e.dataTransfer)) return
					e.preventDefault()
					if (!draggingFile) setDraggingFile(true)
				}}
				onDragLeave={(e) => {
					if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) return
					setDraggingFile(false)
				}}
				onDrop={(e) => void handleDrop(e)}
				className="bg-well text-ink relative flex h-dvh w-screen flex-col overflow-hidden"
			>
				<AppBar />
				{!zenMode && <ToolOptionsBar />}

				{/* Main Studio Stage with Photoshop-Style Dockable Columns, Split Views & Floating Windows */}
				<DockDragProvider>
					<main className="relative flex min-h-0 flex-1 overflow-hidden">
						{!zenMode && <ToolRail />}
						<div
							data-dock-stage="true"
							className={`relative flex min-w-0 flex-1 overflow-hidden ${zenMode ? 'p-1' : 'gap-2 p-2'}`}
						>
							<DockColumnView side="left" />
							<div className="relative flex min-w-0 flex-1 overflow-hidden">
								<ViewportWorkspace />
								{zenMode && (
									<button
										type="button"
										onClick={toggleZenMode}
										className="floating-panel text-ink-muted hover:text-ink absolute top-3 right-3 z-40 px-2.5 py-1 text-[11px] font-medium"
									>
										Tab · Restore UI
									</button>
								)}
							</div>
							<DockColumnView side="right" />
						</div>

						<FloatingDockView />

						{draggingFile && (
							<div className="bg-accent-soft border-accent pointer-events-none absolute inset-4 z-50 flex items-center justify-center rounded-lg border-2 border-dashed">
								<span className="bg-surface rounded px-4 py-2 text-sm font-medium">
									{isTauriRuntime()
										? 'Drop .imagelab, .psd, image, or shoot folder to import'
										: 'Drop .imagelab, .psd, or image file to import'}
								</span>
							</div>
						)}
					</main>
				</DockDragProvider>

				{!zenMode && <ShootFilmstripDrawer />}
				{!zenMode && <BottomBar commandInputRef={commandInputRef} />}

				{/* Native <dialog> Modals (heavy dialogs code-split lazily) */}
				<Suspense fallback={null}>
					{settingsOpen && <SettingsDialog />}
					{cropDialogOpen && <CropResizeDialog />}
					{patternDialogOpen && <PatternDialog />}
					{proceduralDialogOpen && <ProceduralStudioDialog />}
					{convertDialogState && <ConvertLayerDialog />}
					{exportOpen && <ExportDialog />}
					{shortcutsOpen && <ShortcutsDialog />}
					{aboutOpen && <AboutDialog />}
				</Suspense>
				<NewDocDialog />
				<ConfirmDialog />

				{/* Visible non-blocking toast pill */}
				{toast && (
					<div
						className={`floating-panel bg-surface fixed right-4 bottom-20 z-[60] border px-3 py-1.5 text-xs font-medium shadow-lg ${
							toast.tone === 'error'
								? 'border-danger text-danger'
								: toast.tone === 'success'
									? 'border-emerald text-emerald'
									: 'border-accent text-ink'
						}`}
					>
						{toast.message}
					</div>
				)}

				{/* Always-mounted live region for screen reader announcements */}
				<p role="status" className="sr-only">
					{statusMessage}
				</p>
			</div>
		</DocTabDragProvider>
	)
}
