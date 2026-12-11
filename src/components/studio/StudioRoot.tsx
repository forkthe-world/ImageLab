// StudioRoot — Desktop Studio Shell
// ---------------------------------
// Description: Top-level React island assembling AppBar, ActionBar, ToolRail, floating panels,
// imperative WebGL2 Viewport, BottomBar, native dialogs, drag-and-drop, and IndexedDB autosave.

import { useEffect, useRef, useState } from 'react'
import { bytesToDataUrl } from '../../lib/container'
import { loadProjectContainerAsync, saveProjectContainerAsync } from '../../lib/containerClient'
import { saveBytesToDocHandle } from '../../lib/fileHandles'
import { useT } from '../../lib/i18n'
import {
	clearAutosave,
	fileToDataUrl,
	loadAutosave,
	loadWorkspaceRecord,
	measureImageDataUrl,
	saveWorkspaceRecord
} from '../../lib/localFiles'
import {
	copyImageBlobToClipboard,
	extractClipboardImageFiles,
	takeTauriStartupFiles
} from '../../lib/platform'
import type { WorkspaceMode } from '../../lib/types'
import {
	packWorkspaceSnapshot,
	slicesShallowEqual,
	unpackWorkspaceSnapshot,
	type PersistedWorkspaceSlice
} from '../../lib/workspacePersistence'
import { useShootStore } from '../../store/shootStore'
import {
	applyColorSchemeMeta,
	getActiveDocument,
	getSelectedLayerIds,
	useStudioStore
} from '../../store/studioStore'
import { ActionBar } from './ActionBar'
import { AppBar } from './AppBar'
import { BottomBar } from './BottomBar'
import { CropResizeDialog } from './CropResizeDialog'
import { ExportDialog } from './ExportDialog'
import { InspectorPanel } from './InspectorPanel'
import { LayersPanel } from './LayersPanel'
import { NewDocDialog } from './NewDocDialog'
import { PatternDialog } from './PatternDialog'
import { SettingsDialog } from './SettingsDialog'
import { ShootContactSheet, ShootFilmstripDrawer } from './ShootLibraryBar'
import { ShortcutsDialog } from './ShortcutsDialog'
import { StudioErrorBoundary } from './StudioErrorBoundary'
import { ToolOptionsBar } from './ToolOptionsBar'
import { ToolRail } from './ToolRail'
import { cycleMarqueeShape } from './toolVariants'
import { getActiveCompositor, stepActiveViewportZoom, Viewport } from './Viewport'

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
let pendingSave = false

async function flushWorkspaceSave(force = false): Promise<void> {
	const st = useStudioStore.getState()
	if (!st.workspaceHydrated) return
	const current = pickPersistedSlice(st)
	if (!force && slicesShallowEqual(lastSavedSlice, current)) return
	if (saveInFlight) {
		pendingSave = true
		return
	}

	saveInFlight = true
	pendingSave = false
	const prevSavedAt = st.autosaveState.savedAt
	st.setAutosaveState({ status: 'saving', savedAt: prevSavedAt })

	try {
		const packed = packWorkspaceSnapshot(current, { maxHistory: 8 })
		try {
			await saveWorkspaceRecord(packed)
			lastSavedSlice = current
			useStudioStore.getState().setAutosaveState({ status: 'saved', savedAt: packed.savedAt })
		} catch {
			// QuotaExceededError fallback: retry with minimal undo history
			const trimmed = packWorkspaceSnapshot(current, { maxHistory: 1 })
			await saveWorkspaceRecord(trimmed)
			lastSavedSlice = current
			useStudioStore.getState().setAutosaveState({ status: 'saved', savedAt: trimmed.savedAt })
		}
	} catch {
		useStudioStore.getState().setAutosaveState({
			status: 'error',
			savedAt: prevSavedAt,
			error: 'Storage full or unavailable'
		})
	} finally {
		saveInFlight = false
		if (pendingSave) {
			void flushWorkspaceSave()
		}
	}
}

export default function StudioRoot() {
	return (
		<StudioErrorBoundary>
			<StudioShell />
		</StudioErrorBoundary>
	)
}

function StudioShell() {
	const t = useT()
	const statusMessage = useStudioStore((s) => s.statusMessage)
	const toast = useStudioStore((s) => s.toast)
	const settings = useStudioStore((s) => s.settings)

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
			if (
				modeParam === 'compose' ||
				modeParam === 'generate' ||
				modeParam === 'relight' ||
				modeParam === 'inspect'
			) {
				setWorkspaceMode(modeParam as WorkspaceMode)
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

			// 1. Try v2 multi-doc IndexedDB workspace
			const rawV2 = await loadWorkspaceRecord()
			const unpacked = unpackWorkspaceSnapshot(rawV2)
			if (unpacked && !cancelled) {
				hydrateWorkspace(unpacked.state, unpacked.savedAt)
				applyModeParam()
				lastSavedSlice = pickPersistedSlice(useStudioStore.getState())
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
			const files = await takeTauriStartupFiles()
			if (cancelled || files.length === 0) return
			for (const entry of files) {
				if (entry.name.toLowerCase().endsWith('.imagelab')) {
					const loaded = await loadProjectContainerAsync(entry.bytes)
					if (!cancelled) addDocument(loaded)
				} else {
					const dataUrl = bytesToDataUrl(entry.bytes, entry.mime || 'image/png')
					const dims = await measureImageDataUrl(dataUrl)
					if (!cancelled) {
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

		void boot().then(() => openStartupDesktopFiles())
		return () => {
			cancelled = true
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [])

	// System clipboard paste (Ctrl+V image into new raster layer)
	useEffect(() => {
		const onPaste = async (e: ClipboardEvent) => {
			const tag = (document.activeElement as HTMLElement | null)?.tagName
			if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
			const files = extractClipboardImageFiles(e.clipboardData)
			if (files.length === 0) return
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
		document.addEventListener('visibilitychange', onVisChange)
		window.addEventListener('pagehide', onFlush)
		window.addEventListener('beforeunload', onFlush)

		const hot = (import.meta as { hot?: { on: (ev: string, cb: () => void) => void } }).hot
		hot?.on('vite:beforeFullReload', onFlush)

		return () => {
			unsub()
			if (debounceTimer) clearTimeout(debounceTimer)
			document.removeEventListener('visibilitychange', onVisChange)
			window.removeEventListener('pagehide', onFlush)
			window.removeEventListener('beforeunload', onFlush)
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
			if (!e.key) return
			const tag = (document.activeElement as HTMLElement | null)?.tagName
			const isEditingText = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
			const mod = e.ctrlKey || e.metaKey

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
			if (mod && e.altKey && e.shiftKey && e.key.toLowerCase() === 'e' && !isEditingText) {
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
			if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'e' && !isEditingText) {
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
			if (mod && e.shiftKey && e.key.toLowerCase() === 'c' && !isEditingText) {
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
			if (mod && e.key.toLowerCase() === 's') {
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
			if (mod && e.key.toLowerCase() === 'a' && !isEditingText) {
				const openDialog = document.querySelector('dialog[open]')
				if (!openDialog) {
					e.preventDefault()
					selectAllLayers()
					return
				}
			}
			if (mod && e.key.toLowerCase() === 'g' && !isEditingText) {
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

			if (isEditingText) return

			const shoot = useShootStore.getState()
			if (shoot.folderName) {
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
					shoot.setViewMode(shoot.viewMode === 'grid' ? 'strip' : 'grid')
					return
				}
				if (shoot.viewMode === 'grid') {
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
						shoot.setItemFlag(targetIds, 'pick')
						return
					}
					if (e.key.toLowerCase() === 'x' && targetIds.length > 0) {
						e.preventDefault()
						shoot.setItemFlag(targetIds, 'reject')
						return
					}
					if (e.key.toLowerCase() === 'u' && targetIds.length > 0) {
						e.preventDefault()
						shoot.setItemFlag(targetIds, 'none')
						return
					}
					if (e.key === 'ArrowLeft') {
						e.preventDefault()
						void shoot.stepShootItem(-1)
						return
					}
					if (e.key === 'ArrowRight') {
						e.preventDefault()
						void shoot.stepShootItem(1)
						return
					}
					if (e.key === 'Enter' && shoot.activeItemId) {
						e.preventDefault()
						void shoot.openShootItem(shoot.activeItemId)
						shoot.setViewMode('strip')
						return
					}
					if (e.key.toLowerCase() === 'g') {
						e.preventDefault()
						shoot.setViewMode('strip')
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
				if (st.activeSelection) {
					e.preventDefault()
					if (e.altKey) void st.fillSelectedRegion()
					else void st.clearSelectedRegion()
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
				const ids = getSelectedLayerIds(useStudioStore.getState())
				if (ids.length > 0) {
					e.preventDefault()
					const step = e.shiftKey ? 10 : 1
					if (e.key === 'ArrowLeft') nudgeLayers(ids, -step, 0)
					if (e.key === 'ArrowRight') nudgeLayers(ids, step, 0)
					if (e.key === 'ArrowUp') nudgeLayers(ids, 0, -step)
					if (e.key === 'ArrowDown') nudgeLayers(ids, 0, step)
				}
				return
			}
			if (e.key === '/') {
				e.preventDefault()
				commandInputRef.current?.focus()
				return
			}
			if (e.key === '{' || (e.shiftKey && e.key === '[')) {
				const h = Math.max(0.05, Number((useStudioStore.getState().brushHardness - 0.1).toFixed(2)))
				setBrush({ hardness: h })
				return
			}
			if (e.key === '}' || (e.shiftKey && e.key === ']')) {
				const h = Math.min(1, Number((useStudioStore.getState().brushHardness + 0.1).toFixed(2)))
				setBrush({ hardness: h })
				return
			}
			if (e.key === '[') {
				setBrush({ size: Math.max(4, useStudioStore.getState().brushSize - 8) })
				return
			}
			if (e.key === ']') {
				setBrush({ size: Math.min(180, useStudioStore.getState().brushSize + 8) })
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
			if (e.key.toLowerCase() === 'x' && !mod && !e.altKey) {
				useStudioStore.getState().swapBrushColors()
				return
			}
			if (e.key.toLowerCase() === 'm' && !mod && !e.altKey) {
				const st = useStudioStore.getState()
				if (e.shiftKey) {
					st.setMarqueeShape(cycleMarqueeShape(st.marqueeShape))
				}
				setActiveTool('marquee')
				return
			}

			const toolMap: Record<string, Parameters<typeof setActiveTool>[0]> = {
				v: 'select',
				m: 'marquee',
				c: 'crop',
				h: 'hand',
				z: 'zoom',
				p: 'paint',
				b: 'mask-brush',
				e: 'mask-eraser',
				d: 'doodle',
				u: 'shape',
				k: 'cutout',
				t: 'text',
				l: 'light',
				i: 'eyedropper',
				w: 'wipe'
			}
			const k = e.key.toLowerCase()
			if (!mod && !e.altKey && k in toolMap) {
				setActiveTool(toolMap[k])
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
		if (types.includes('application/x-imagelab-layer')) return false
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
			<ActionBar />
			<ToolOptionsBar />

			{/* Main Studio Stage */}
			<main className="relative flex min-h-0 flex-1 overflow-hidden">
				<ToolRail />
				<div className="relative flex min-w-0 flex-1 gap-2 overflow-hidden p-2">
					<LayersPanel />
					<div className="border-border-subtle relative flex min-w-0 flex-1 overflow-hidden rounded border">
						<Viewport />
						<ShootContactSheet />
					</div>
					<InspectorPanel />
				</div>

				{draggingFile && (
					<div className="bg-accent-soft border-accent pointer-events-none absolute inset-4 z-50 flex items-center justify-center rounded-lg border-2 border-dashed">
						<span className="bg-surface rounded px-4 py-2 text-sm font-medium">
							Drop .imagelab or image file to import
						</span>
					</div>
				)}
			</main>

			<ShootFilmstripDrawer />
			<BottomBar commandInputRef={commandInputRef} />

			{/* Native <dialog> Modals */}
			<SettingsDialog />
			<CropResizeDialog />
			<PatternDialog />
			<ExportDialog />
			<NewDocDialog />
			<ShortcutsDialog />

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
	)
}
