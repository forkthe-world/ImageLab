// StudioRoot — Desktop Studio Shell
// ---------------------------------
// Description: Top-level React island assembling AppBar (with StudioLink Persona Switcher),
// ToolOptionsBar (with ViewportLensStrip), ToolRail, dockable panels, WebGL2 Viewport, and BottomBar.

import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { sweepUnusedAssets } from '../../lib/assetStore'
import { importBrushEntriesToLibrary, isBrushPackFileName } from '../../lib/brush/brushImport'
import { dryActiveWetPaperNow } from '../../lib/brush/viewportBrushSession'
import {
	computeAdaptiveBrushMax,
	computeAdaptiveSmartBrushMax,
	stepBrushSize
} from '../../lib/brushGeometry'
import { bytesToDataUrl, defaultProjectFileName, isProjectFileName } from '../../lib/container'
import { executeQuickExport } from '../../lib/exportScope'
import { requestStudioConfirm } from '../../lib/confirmDialog'
import { loadProjectContainerAsync, saveProjectContainerAsync } from '../../lib/containerClient'
import { formatPsdImportToast, importPsdToDocument, isPsdFileName } from '../../lib/psdInterop'
import { isPdfFileName } from '../../lib/pdfImportMath'
import { dispatchAiImportBytes, isAiFileName } from '../../lib/vector/aiLegacyParser'
import { isIdmlFileName } from '../../lib/editorial/idmlImporter'
import { isInddFileName } from '../../lib/editorial/inddXmpInspector'
import { ensureRawLayerHydrated } from '../../lib/raw/rawDecoder'
import { isRawFileName } from '../../lib/raw/rawFormats'
import { importRawSourceToDocument } from '../../lib/raw/rawImport'
import { createDocumentFromImages } from '../../lib/documentFactory'
import { isDocumentDirty } from '../../lib/documentTabs'
import { getDocFileHandle, saveBytesToDocHandle, setDocNativePath } from '../../lib/fileHandles'
import { applyDocumentLang, ensureLocaleLoaded, normalizeLocale, useT, useTr } from '../../lib/i18n'
import {
	clearAutosave,
	collectAllWorkspaceBlobRefs,
	fileToDataUrl,
	loadAutosave,
	loadWorkspaceRecord,
	measureImageDataUrl,
	saveWorkspaceRecord
} from '../../lib/localFiles'
import {
	fitPastedImageToCanvas,
	IMAGELAB_LAYER_CLIPBOARD_MIME,
	IMAGELAB_LAYER_CLIPBOARD_PREFIX,
	parseLayerClipboardPayload,
	serializeLayerClipboardPayload
} from '../../lib/layerClipboard'
import { sanitizeSvgMarkup } from '../../lib/svgParser'
import {
	averageSelectedNodes,
	importSvgMarkupToVectorScene,
	resolveLayerVectorScene,
	serializeVectorSceneToSvg,
	svgNeedsBrowserImageFallback
} from '../../lib/vector'
import { convertShapeSpecToPath, joinSelectedEndpoints } from '../../lib/vectorPath'
import {
	closeAllDetachedStudioWindows,
	copyImagePromiseToClipboard,
	extractClipboardImageFiles,
	formatRuntimeError,
	isTauriRuntime,
	readNativeFileBinary,
	setDesktopWindowTitle,
	subscribeDesktopCloseRequested,
	subscribeDetachedWindowClosed,
	subscribeTauriDesktopEvents,
	takeTauriStartupFiles,
	takeTauriStartupFolder,
	type NativeDragKind,
	type NativeFileMeta
} from '../../lib/platform'
import { emitMainWindowClosing, startMainWindowSyncHost } from '../../lib/multiWindowController'
import { parseStudioWindowRole } from '../../lib/multiWindowSync'
import {
	isToolAvailableInWorkflow,
	normalizeLegacyWorkspaceMode,
	resolveAdaptiveHotkeyTool,
	resolveEffectiveCraft
} from '../../lib/toolRegistry'
import { getDigitFromKeyboardEvent, isMacPlatform, matchesKeyOrCode } from '../../lib/shortcuts'
import { loadDetachedPanelPrefs } from '../../lib/viewportLayout'
import {
	packWorkspaceToBlobs,
	slicesShallowEqual,
	unpackWorkspaceFromBlobs,
	type PersistedWorkspaceSlice
} from '../../lib/workspacePersistence'
import { useShootStore } from '../../store/shootStore'
import { useSpriteWorldStore } from '../../store/spriteWorldStore'
import { useTetherStore } from '../../store/tetherStore'
import {
	applyColorSchemeMeta,
	getActiveDocument,
	getSelectedLayerIds,
	useStudioStore
} from '../../store/studioStore'
import { useBrushLibraryStore } from '../../lib/brush/brushLibraryStore'
import { AppBar } from './AppBar'
import { BottomBar } from './BottomBar'
import { ConfirmDialog } from './ConfirmDialog'
const ConvertLayerDialog = lazy(() =>
	import('./ConvertLayerDialog').then((m) => ({ default: m.ConvertLayerDialog }))
)
const TransformEachPanel = lazy(() =>
	import('./TransformEachPanel').then((m) => ({ default: m.TransformEachPanel }))
)
const ImageTracePanel = lazy(() =>
	import('./ImageTracePanel').then((m) => ({ default: m.ImageTracePanel }))
)
const SymbolsPanel = lazy(() => import('./SymbolsPanel').then((m) => ({ default: m.SymbolsPanel })))
const GraphDataPanel = lazy(() =>
	import('./GraphDataPanel').then((m) => ({ default: m.GraphDataPanel }))
)
const TableEditorPanel = lazy(() =>
	import('./TableEditorPanel').then((m) => ({ default: m.TableEditorPanel }))
)
const DataMergePanel = lazy(() =>
	import('./DataMergePanel').then((m) => ({ default: m.DataMergePanel }))
)
const ContentAwareFillDialog = lazy(() =>
	import('./ContentAwareFillDialog').then((m) => ({ default: m.ContentAwareFillDialog }))
)
const FrequencySeparationDialog = lazy(() =>
	import('./FrequencySeparationDialog').then((m) => ({ default: m.FrequencySeparationDialog }))
)
const FlatplanView = lazy(() => import('./FlatplanView').then((m) => ({ default: m.FlatplanView })))
import { DetachedPanelShell } from './dock/DetachedPanelShell'
import { DetachedViewShell } from './dock/DetachedViewShell'
import { DockColumnView } from './dock/DockColumnView'
import { DockDragProvider } from './dock/dockDragContext'
import { FloatingDockView } from './dock/FloatingDockView'
const NewDocDialog = lazy(() => import('./NewDocDialog').then((m) => ({ default: m.NewDocDialog })))
const PdfImportDialog = lazy(() =>
	import('./PdfImportDialog').then((m) => ({ default: m.PdfImportDialog }))
)
const IndesignImportDialog = lazy(() =>
	import('./IndesignImportDialog').then((m) => ({ default: m.IndesignImportDialog }))
)
const ProjectLibraryDialog = lazy(() =>
	import('./ProjectLibraryDialog').then((m) => ({ default: m.ProjectLibraryDialog }))
)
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
const FilterGalleryDialog = lazy(() =>
	import('./FilterGalleryDialog').then((m) => ({ default: m.FilterGalleryDialog }))
)
const RecolorArtworkPanel = lazy(() =>
	import('./RecolorArtworkPanel').then((m) => ({ default: m.RecolorArtworkPanel }))
)
const OffsetPathPanel = lazy(() =>
	import('./OffsetPathPanel').then((m) => ({ default: m.OffsetPathPanel }))
)
const LayerStyleDialog = lazy(() =>
	import('./LayerStyleDialog').then((m) => ({ default: m.LayerStyleDialog }))
)
const BrushStudioDialog = lazy(() =>
	import('./BrushStudioDialog').then((m) => ({ default: m.BrushStudioDialog }))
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
	const tr = useTr()
	const statusMessage = useStudioStore((s) => s.statusMessage)
	const toast = useStudioStore((s) => s.toast)
	const settings = useStudioStore((s) => s.settings)
	const zenMode = useStudioStore((s) => s.dockLayout.zenMode)
	const workspaceMode = useStudioStore((s) => s.workspaceMode)
	const generateStageMode = useStudioStore((s) => s.generateStageMode)
	const isSpriteForgeStage = workspaceMode === 'generate' && generateStageMode === 'pixel'
	const toggleZenMode = useStudioStore((s) => s.toggleZenMode)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const settingsOpen = useStudioStore((s) => s.settingsOpen)
	const cropDialogOpen = useStudioStore((s) => s.cropDialogOpen)
	const patternDialogOpen = useStudioStore((s) => s.patternDialogOpen)
	const proceduralDialogOpen = useStudioStore((s) => s.proceduralDialogOpen)
	const filterGalleryOpen = useStudioStore((s) => s.filterGalleryOpen)
	const recolorDialogOpen = useStudioStore((s) => s.recolorDialogOpen)
	const offsetPathDialogOpen = useStudioStore((s) => s.offsetPathDialogOpen)
	const transformEachDialogOpen = useStudioStore((s) => s.transformEachDialogOpen)
	const imageTracePanelOpen = useStudioStore((s) => s.imageTracePanelOpen)
	const symbolsPanelOpen = useStudioStore((s) => s.symbolsPanelOpen)
	const graphDataPanelOpen = useStudioStore((s) => s.graphDataPanelOpen)
	const tableEditorPanelOpen = useStudioStore((s) => s.tableEditorPanelOpen)
	const dataMergePanelOpen = useStudioStore((s) => s.dataMergePanelOpen)
	const contentAwareFillDialogOpen = useStudioStore((s) => s.contentAwareFillDialogOpen)
	const frequencySeparationDialogOpen = useStudioStore((s) => s.frequencySeparationDialogOpen)
	const flatplanViewOpen = useStudioStore((s) => s.flatplanViewOpen)
	const layerStyleDialogState = useStudioStore((s) => s.layerStyleDialogState)
	const brushStudioOpen = useBrushLibraryStore((s) => s.brushStudioOpen)
	const convertDialogState = useStudioStore((s) => s.convertDialogState)
	const exportOpen = useStudioStore((s) => s.exportOpen)
	const pdfImportRequest = useStudioStore((s) => s.pdfImportRequest)
	const indesignImportRequest = useStudioStore((s) => s.indesignImportRequest)
	const projectLibraryOpen = useStudioStore((s) => s.projectLibraryOpen)
	const shortcutsOpen = useStudioStore((s) => s.shortcutsOpen)
	const aboutOpen = useStudioStore((s) => s.aboutOpen)

	const initDemo = useStudioStore((s) => s.initDemo)
	const hydrateWorkspace = useStudioStore((s) => s.hydrateWorkspace)
	const setWorkspaceHydrated = useStudioStore((s) => s.setWorkspaceHydrated)
	const addDocument = useStudioStore((s) => s.addDocument)
	const openPdfImport = useStudioStore((s) => s.openPdfImport)
	const openIndesignImport = useStudioStore((s) => s.openIndesignImport)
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

	type DropRect = { left: number; top: number; width: number; height: number }
	type DropTarget = { zone: 'tabs' | 'view' | 'default'; paneId?: string; rect?: DropRect }
	type DropOverlayState = {
		zone: 'tabs' | 'view' | 'default'
		dragKind: NativeDragKind
		tabRect?: DropRect
		viewRect?: DropRect
	}

	const commandInputRef = useRef<HTMLInputElement>(null)
	const [dropOverlay, setDropOverlay] = useState<DropOverlayState | null>(null)
	const lastHoverTargetRef = useRef<DropTarget | null>(null)

	const sameDropRect = (a?: DropRect, b?: DropRect): boolean =>
		a === b ||
		(Boolean(a) &&
			Boolean(b) &&
			a!.left === b!.left &&
			a!.top === b!.top &&
			a!.width === b!.width &&
			a!.height === b!.height)

	const toDropRect = (el: HTMLElement | null | undefined): DropRect | undefined => {
		if (!el) return undefined
		const r = el.getBoundingClientRect()
		if (r.width < 1 || r.height < 1) return undefined
		return { left: r.left, top: r.top, width: r.width, height: r.height }
	}

	const measureDropGuideRects = (
		target: DropTarget
	): { tabRect?: DropRect; viewRect?: DropRect } => {
		if (typeof document === 'undefined') return {}
		const activePaneId = useStudioStore.getState().viewportLayout.activePaneId
		const appbarTabsEl = document.querySelector<HTMLElement>('[data-appbar-tabs]')
		const activePaneTabsEl = document.querySelector<HTMLElement>(
			`[data-doc-pane-tabs="${activePaneId}"]`
		)
		const firstPaneTabsEl = document.querySelector<HTMLElement>(
			'[data-doc-pane-tabs], [data-doc-floating-tabs]'
		)
		const tabRect =
			target.zone === 'tabs' && target.rect
				? target.rect
				: appbarTabsEl?.querySelector('[data-doc-pane-tabs]')
					? toDropRect(appbarTabsEl)
					: (toDropRect(activePaneTabsEl) ??
						toDropRect(appbarTabsEl) ??
						toDropRect(firstPaneTabsEl))
		const activePaneEl = document.querySelector<HTMLElement>(
			`[data-viewport-pane="${activePaneId}"]`
		)
		const firstPaneEl = document.querySelector<HTMLElement>('[data-viewport-pane]')
		const viewRect =
			target.zone === 'view' && target.rect
				? target.rect
				: (toDropRect(activePaneEl) ?? toDropRect(firstPaneEl))
		return { tabRect, viewRect }
	}

	const applyDropOverlay = (next: DropTarget, dragKind: NativeDragKind) => {
		if (dragKind === 'unsupported') {
			setDropOverlay(null)
			lastHoverTargetRef.current = null
			return
		}
		lastHoverTargetRef.current = next
		const { tabRect, viewRect } = measureDropGuideRects(next)
		setDropOverlay((prev) =>
			prev &&
			prev.zone === next.zone &&
			prev.dragKind === dragKind &&
			sameDropRect(prev.tabRect, tabRect) &&
			sameDropRect(prev.viewRect, viewRect)
				? prev
				: { zone: next.zone, dragKind, tabRect, viewRect }
		)
	}

	const inferBrowserDragKind = (dt: DataTransfer): NativeDragKind => {
		const fileItems = Array.from(dt.items ?? []).filter((it) => it.kind === 'file')
		if (fileItems.length === 0) return 'image'
		const isDocMime = (mime: string) =>
			mime === 'application/vnd.imagelab+zip' || mime === 'image/vnd.adobe.photoshop'
		const hasDoc = fileItems.some((it) => isDocMime(it.type))
		const hasNonDoc = fileItems.some((it) => !isDocMime(it.type))
		return hasDoc && !hasNonDoc ? 'document' : 'image'
	}

	const resolveDropCssPoint = (
		x?: number,
		y?: number,
		nx?: number,
		ny?: number
	): { cx?: number; cy?: number } => {
		if (
			typeof window !== 'undefined' &&
			typeof nx === 'number' &&
			typeof ny === 'number' &&
			Number.isFinite(nx) &&
			Number.isFinite(ny)
		) {
			return { cx: nx * window.innerWidth, cy: ny * window.innerHeight }
		}
		return { cx: x, cy: y }
	}

	const resolveFileDropZone = (
		clientX?: number,
		clientY?: number
	): {
		zone: 'tabs' | 'view' | 'default'
		paneId?: string
		rect?: { left: number; top: number; width: number; height: number }
	} => {
		if (
			typeof document === 'undefined' ||
			typeof clientX !== 'number' ||
			typeof clientY !== 'number' ||
			!Number.isFinite(clientX) ||
			!Number.isFinite(clientY)
		) {
			return { zone: 'default' }
		}

		// 1. Check opened-views tab strips first (AppBar, split pane headers, floating views)
		// using exact bounding rects so empty space, "+", and edges always register cleanly.
		const tabStripEls = Array.from(
			document.querySelectorAll<HTMLElement>(
				'[data-doc-floating-tabs], [data-doc-pane-tabs], [data-appbar-tabs]'
			)
		)
		// Prefer outer [data-appbar-tabs] wrapper when present in single-pane mode
		const appbarTabsEl = document.querySelector<HTMLElement>('[data-appbar-tabs]')
		const orderedTabEls = appbarTabsEl ? [appbarTabsEl, ...tabStripEls] : tabStripEls
		for (const el of orderedTabEls) {
			const r = el.getBoundingClientRect()
			if (r.width < 1 || r.height < 1) continue
			if (
				clientX >= r.left - 8 &&
				clientX <= r.right + 8 &&
				clientY >= r.top - 10 &&
				clientY <= r.bottom + 8
			) {
				const paneId =
					el.dataset.docPaneTabs ??
					el.querySelector<HTMLElement>('[data-doc-pane-tabs]')?.dataset.docPaneTabs
				return {
					zone: 'tabs',
					paneId,
					rect: { left: r.left, top: r.top, width: r.width, height: r.height }
				}
			}
		}

		// 2. Check viewport panes directly by rect
		const paneEls = Array.from(document.querySelectorAll<HTMLElement>('[data-viewport-pane]'))
		for (const el of paneEls) {
			const r = el.getBoundingClientRect()
			if (r.width < 1 || r.height < 1) continue
			if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
				return {
					zone: 'view',
					paneId: el.dataset.viewportPane,
					rect: { left: r.left, top: r.top, width: r.width, height: r.height }
				}
			}
		}
		return { zone: 'default' }
	}

	// Initial boot: restore saved workspace automatically, or load deep-linked / default demo
	useEffect(() => {
		let cancelled = false
		void useStudioStore.getState().hydrateCustomPatterns()
		void useBrushLibraryStore.getState().hydrate()
		const params = new URLSearchParams(window.location.search)
		const normalizedLang = normalizeLocale(params.get('lang'))
		if (normalizedLang) {
			updateSettings({ locale: normalizedLang })
		} else {
			const currentLocale = useStudioStore.getState().settings.locale
			applyDocumentLang(currentLocale)
			void ensureLocaleLoaded(currentLocale)
		}

		const theme = params.get('theme')
		if (theme === 'light' || theme === 'dark') {
			updateSettings({ colorScheme: theme })
		} else {
			applyColorSchemeMeta(useStudioStore.getState().settings.colorScheme)
		}

		const demoParam = params.get('demo')
		const hasDemoParam =
			demoParam === 'mug' ||
			demoParam === 'sol' ||
			demoParam === 'neon' ||
			demoParam === 'sticker' ||
			demoParam === 'blank'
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
				if (isBrushPackFileName(entry.name)) {
					const summary = await importBrushEntriesToLibrary(
						[{ name: entry.name, bytes: entry.bytes }],
						(name) => showToast(`Importing ${name}…`, 'info')
					)
					if (!cancelled && summary.totalImported > 0) {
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
					} else if (!cancelled && summary.errorMessage) {
						showToast(summary.errorMessage, 'error')
					}
				} else if (isProjectFileName(entry.name)) {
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
				} else if (isPdfFileName(entry.name)) {
					if (!cancelled) {
						openPdfImport({
							name: entry.name,
							bytes: entry.bytes,
							defaultDestination: 'multi-page',
							sourceKind: 'pdf'
						})
					}
				} else if (isAiFileName(entry.name)) {
					if (!cancelled) {
						dispatchAiImportBytes(entry.name, entry.bytes, {
							onDocument: (doc, msg) => {
								addDocument(doc)
								showToast(msg, 'success')
							},
							onOpenPdfDialog: () =>
								openPdfImport({
									name: entry.name,
									bytes: entry.bytes,
									defaultDestination: 'multi-page',
									sourceKind: 'ai'
								}),
							onError: (msg) => showToast(msg, 'error')
						})
					}
				} else if (isIdmlFileName(entry.name)) {
					if (!cancelled) {
						openIndesignImport({ name: entry.name, bytes: entry.bytes, kind: 'idml' })
					}
				} else if (isInddFileName(entry.name)) {
					if (!cancelled) {
						openIndesignImport({ name: entry.name, bytes: entry.bytes, kind: 'indd' })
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
				} else if (isRawFileName(entry.name)) {
					try {
						const loaded = await importRawSourceToDocument({
							name: entry.name,
							nativePath: entry.path,
							bytes: entry.bytes
						})
						if (!cancelled) {
							addDocument(loaded)
							showToast(`Developed RAW ${entry.name}`, 'success')
						}
					} catch (err) {
						if (!cancelled) {
							showToast(err instanceof Error ? err.message : 'Failed to decode Camera RAW', 'error')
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

	// Auto-rehydrate cached linear RGBA16F RAW textures when switching to a RAW document
	useEffect(() => {
		for (const layer of activeDoc.layers) {
			if (!layer.rawSpec?.sourceNativePath) continue
			void ensureRawLayerHydrated(layer.rawSpec).catch(() => {
				// Keep embedded preview fallback if source RAW moved offline
			})
		}
	}, [activeDoc.id, activeDoc.layers])

	// Sync window & document title with active project name and dirty indicator
	const activeDocDirty = isDocumentDirty(activeDoc)
	useEffect(() => {
		const title = `${activeDocDirty ? '● ' : ''}${activeDoc.name} — ImageLab`
		document.title = title
		void setDesktopWindowTitle(title)
	}, [activeDoc.name, activeDocDirty])

	// Keep latest translator ref so long-lived native desktop listeners never tear down mid-drop
	const tRef = useRef(t)
	tRef.current = t

	// Opt-in desktop startup update check (strictly off by default — zero unsolicited network calls)
	useEffect(() => {
		if (!isTauriRuntime() || !settings.checkUpdatesOnStartup) return
		let cancelled = false
		const timer = window.setTimeout(() => {
			void import('../../lib/updater')
				.then(({ checkDesktopUpdate }) => checkDesktopUpdate())
				.then((res) => {
					if (cancelled) return
					if (res.status === 'available' && res.availableVersion) {
						useStudioStore
							.getState()
							.showToast(
								`ImageLab v${res.availableVersion} · ${tr('Desktop update available')}`,
								'info'
							)
					}
				})
				.catch(() => {})
		}, 4000)
		return () => {
			cancelled = true
			window.clearTimeout(timer)
		}
	}, [settings.checkUpdatesOnStartup, tr])

	// Native Tauri desktop events: single-instance opens, OS drag-and-drop, and unsaved close guard
	useEffect(() => {
		if (!isTauriRuntime()) return
		let disposed = false
		let unsubEvents: (() => void) | undefined
		let unsubClose: (() => void) | undefined

		const openNativeFiles = async (
			metas: NativeFileMeta[],
			asDrop: boolean,
			dropX?: number,
			dropY?: number,
			dropNx?: number,
			dropNy?: number
		) => {
			const { cx, cy } = resolveDropCssPoint(dropX, dropY, dropNx, dropNy)
			const rawTarget = asDrop ? resolveFileDropZone(cx, cy) : { zone: 'default' as const }
			const fallbackTarget = lastHoverTargetRef.current
			lastHoverTargetRef.current = null
			const dropTarget =
				asDrop && rawTarget.zone === 'default' && fallbackTarget ? fallbackTarget : rawTarget
			// Non-destructive default: images open in a new tab unless explicitly dropped onto a viewport pane.
			const openImagesAsTabs = !asDrop || dropTarget.zone !== 'view'
			if (asDrop && dropTarget.paneId) {
				useStudioStore.getState().focusViewportPane(dropTarget.paneId)
			}
			for (const meta of metas) {
				if (disposed) return
				const stActions = useStudioStore.getState()
				try {
					if (isRawFileName(meta.name)) {
						const loaded = await importRawSourceToDocument({
							name: meta.name,
							nativePath: meta.path
						})
						if (disposed) return
						stActions.addDocument(loaded)
						stActions.showToast(`Developed RAW ${meta.name}`, 'success')
						continue
					}
					const bytes = await readNativeFileBinary(meta.path)
					if (disposed) return
					if (isBrushPackFileName(meta.name)) {
						const summary = await importBrushEntriesToLibrary(
							[{ name: meta.name, bytes }],
							(name) => stActions.showToast(`Importing ${name}…`, 'info')
						)
						if (disposed) return
						if (summary.totalImported > 0) {
							stActions.setActiveTool('paint')
							stActions.activateDockPanel('brushes', { expandIfIcons: true, unhideColumn: true })
							const detail =
								summary.tipCount > 0 || summary.grainCount > 0
									? ` (${summary.tipCount} tips, ${summary.grainCount} grains)`
									: ''
							stActions.showToast(
								`Imported ${summary.totalImported} brush${summary.totalImported > 1 ? 'es' : ''}${detail}`,
								'success'
							)
						} else if (summary.errorMessage) {
							stActions.showToast(summary.errorMessage, 'error')
						}
					} else if (isProjectFileName(meta.name)) {
						const loaded = await loadProjectContainerAsync(bytes)
						loaded.sourceFileName = meta.name
						setDocNativePath(loaded.id, meta.path)
						stActions.addDocument(loaded)
					} else if (isPdfFileName(meta.name)) {
						stActions.openPdfImport({
							name: meta.name,
							bytes,
							defaultDestination:
								asDrop && dropTarget.zone === 'view' ? 'current-layers' : 'multi-page',
							sourceKind: 'pdf'
						})
					} else if (isAiFileName(meta.name)) {
						dispatchAiImportBytes(meta.name, bytes, {
							onDocument: (doc, msg) => {
								stActions.addDocument(doc)
								stActions.showToast(msg, 'success')
							},
							onOpenPdfDialog: () =>
								stActions.openPdfImport({
									name: meta.name,
									bytes,
									defaultDestination:
										asDrop && dropTarget.zone === 'view' ? 'current-layers' : 'multi-page',
									sourceKind: 'ai'
								}),
							onError: (msg) => stActions.showToast(msg, 'error')
						})
					} else if (isIdmlFileName(meta.name)) {
						stActions.openIndesignImport({ name: meta.name, bytes, kind: 'idml' })
					} else if (isInddFileName(meta.name)) {
						stActions.openIndesignImport({ name: meta.name, bytes, kind: 'indd' })
					} else if (isPsdFileName(meta.name)) {
						const loaded = importPsdToDocument(bytes, meta.name)
						stActions.addDocument(loaded)
						const notice = formatPsdImportToast(meta.name, loaded)
						stActions.showToast(notice.message, notice.tone)
					} else {
						const dataUrl = bytesToDataUrl(bytes, meta.mime || 'image/png')
						const stNow = useStudioStore.getState()
						if (
							asDrop &&
							dropTarget.zone === 'view' &&
							stNow.workspaceMode === 'generate' &&
							stNow.generateStageMode === 'pixel'
						) {
							const forge = useSpriteWorldStore.getState()
							const cleanLabel = meta.name.replace(/\.[^.]+$/, '') || 'reference'
							if (forge.activeTab === 'bible') {
								stNow.addReference({
									label: cleanLabel,
									role: 'style',
									dataUrl,
									enabled: true
								})
								stNow.showToast(`Added "${cleanLabel}" to Moodboard`, 'success')
							} else if (forge.selectedAssetId) {
								await forge.uploadManualPng(forge.selectedAssetId, dataUrl, forge.selectedSubId)
							} else {
								stNow.addReference({
									label: cleanLabel,
									role: 'style',
									dataUrl,
									enabled: true
								})
								stNow.showToast(`Added "${cleanLabel}" to Moodboard`, 'success')
							}
							continue
						}
						const dims = await measureImageDataUrl(dataUrl)
						if (!openImagesAsTabs) {
							stActions.addRasterLayer({
								name: meta.name,
								srcDataUrl: dataUrl,
								width: dims.width,
								height: dims.height
							})
						} else {
							stActions.addDocument(
								createDocumentFromImages([
									{ name: meta.name, srcDataUrl: dataUrl, width: dims.width, height: dims.height }
								])
							)
						}
					}
				} catch (err) {
					stActions.showToast(
						err instanceof Error ? err.message : tRef.current('openFailed'),
						'error'
					)
				}
			}
		}

		void subscribeTauriDesktopEvents({
			onOpenFiles: (files) => void openNativeFiles(files, false),
			onOpenFolder: (folder) => {
				void useShootStore.getState().openFolderByNativePath(folder.path, folder.name)
			},
			onDragHover: (hovering, x, y, nx, ny, dragKind) => {
				if (!hovering) {
					setDropOverlay(null)
					return
				}
				const { cx, cy } = resolveDropCssPoint(x, y, nx, ny)
				const next = resolveFileDropZone(cx, cy)
				applyDropOverlay(next, dragKind ?? 'image')
			},
			onNativeDrop: (payload) => {
				setDropOverlay(null)
				if (payload.folder) {
					void useShootStore
						.getState()
						.openFolderByNativePath(payload.folder.path, payload.folder.name)
				}
				if (payload.files.length > 0) {
					void openNativeFiles(payload.files, true, payload.x, payload.y, payload.nx, payload.ny)
				} else {
					lastHoverTargetRef.current = null
				}
			},
			onMenuAbout: () => useStudioStore.getState().setAboutOpen(true),
			onMenuSettings: () => useStudioStore.getState().setSettingsOpen(true)
		}).then((fn) => {
			if (disposed) fn()
			else unsubEvents = fn
		})

		void subscribeDesktopCloseRequested({
			getDirtyCount: () => useStudioStore.getState().documents.filter(isDocumentDirty).length,
			onConfirmClose: async () => {
				const st = useStudioStore.getState()
				const tr = tRef.current
				const dirtyDocs = st.documents.filter(isDocumentDirty)
				if (dirtyDocs.length === 0) return true
				if (dirtyDocs.length === 1) {
					const dirtyDoc = dirtyDocs[0]!
					const action = await requestStudioConfirm({
						title: tr('unsavedChangesTitle'),
						message: tr('unsavedQuitConfirm'),
						items: [dirtyDoc.name],
						confirmId: 'discard',
						confirmLabel: tr('discardAndQuit'),
						confirmTone: 'danger',
						saveLabel: tr('saveAndQuit'),
						cancelLabel: tr('cancel')
					})
					if (action === 'cancel') return false
					if (action === 'save') {
						try {
							const bytes = await saveProjectContainerAsync(dirtyDoc)
							const safeName = dirtyDoc.sourceFileName || defaultProjectFileName(dirtyDoc.name)
							const res = await saveBytesToDocHandle(dirtyDoc.id, safeName, bytes, false)
							if (!res.saved) return false
							st.markDocumentSaved(dirtyDoc.id, res.fileName ?? safeName)
							return true
						} catch (err) {
							st.showToast(formatRuntimeError(err, 'Save failed'), 'error')
							return false
						}
					}
					return true
				}
				const action = await requestStudioConfirm({
					title: tr('unsavedChangesTitle'),
					message: tr('unsavedQuitMultipleConfirm'),
					items: dirtyDocs.map((d) => d.name),
					confirmId: 'discard',
					confirmLabel: tr('discardAndQuit'),
					confirmTone: 'danger',
					saveLabel: tr('saveAllAndQuit'),
					cancelLabel: tr('cancel')
				})
				if (action === 'cancel') return false
				if (action === 'save') {
					for (const dirtyDoc of dirtyDocs) {
						try {
							const bytes = await saveProjectContainerAsync(dirtyDoc)
							const safeName = dirtyDoc.sourceFileName || defaultProjectFileName(dirtyDoc.name)
							const res = await saveBytesToDocHandle(dirtyDoc.id, safeName, bytes, false)
							if (!res.saved) return false
							st.markDocumentSaved(dirtyDoc.id, res.fileName ?? safeName)
						} catch (err) {
							st.showToast(formatRuntimeError(err, 'Save failed'), 'error')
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
	}, [])

	// System clipboard Copy / Cut / Paste (Layers across docs/tabs/windows + OS image/SVG files + text)
	useEffect(() => {
		const isEditableOrDialogOpen = () => {
			const activeEl = document.activeElement as HTMLElement | null
			const tag = activeEl?.tagName
			return (
				tag === 'INPUT' ||
				tag === 'TEXTAREA' ||
				tag === 'SELECT' ||
				Boolean(activeEl?.isContentEditable) ||
				Boolean(document.querySelector('dialog[open]'))
			)
		}

		const onCopyOrCut = (e: ClipboardEvent, isCut: boolean) => {
			if (isEditableOrDialogOpen()) return
			const selText = window.getSelection?.()?.toString().trim() ?? ''
			if (selText.length > 0) return
			const st = useStudioStore.getState()
			// Photoshop-standard: when a pixel selection is active, Ctrl+X / Ctrl+C cut/copy ONLY
			// the selected pixels (never deleting the entire layer!).
			if (st.activeSelection) {
				e.preventDefault()
				if (isCut) void st.cutSelectionToClipboard()
				else void st.copySelectionToClipboard()
				return
			}
			const ids = getSelectedLayerIds(st)
			if (ids.length === 0) return
			const payload = isCut
				? st.cutSelectedLayers(ids, { skipSystemClipboard: true })
				: st.copySelectedLayers(ids, { skipSystemClipboard: true })
			if (!payload) return
			e.preventDefault()
			const serialized = serializeLayerClipboardPayload(payload)
			e.clipboardData?.setData(IMAGELAB_LAYER_CLIPBOARD_MIME, serialized)
			// Also export clean inline SVG when copying a vector layer so Illustrator/Figma/Inkscape/3DLab paste works!
			const activeDoc = getActiveDocument(st)
			const singleVecLayer = payload.layers.length === 1 ? payload.layers[0] : null
			const vecScene = singleVecLayer
				? resolveLayerVectorScene(singleVecLayer, activeDoc.brandKit)
				: null
			if (vecScene) {
				const cleanSvg = serializeVectorSceneToSvg(vecScene)
				e.clipboardData?.setData('image/svg+xml', cleanSvg)
				e.clipboardData?.setData('text/plain', cleanSvg)
			} else {
				e.clipboardData?.setData('text/plain', serialized)
			}
		}

		const onCopy = (e: ClipboardEvent) => onCopyOrCut(e, false)
		const onCut = (e: ClipboardEvent) => onCopyOrCut(e, true)

		const onPaste = async (e: ClipboardEvent) => {
			if (isEditableOrDialogOpen()) return
			const st = useStudioStore.getState()
			const doc = getActiveDocument(st)

			// 1. Serialized ImageLab layer/selection payload FIRST so internal Ctrl+C/Ctrl+X cutouts
			// (which also place a tight image/png on OS clipboard for external apps) paste in-place
			// with full workspace paintability, FX, and perception maps!
			const rawLayerMime = e.clipboardData?.getData(IMAGELAB_LAYER_CLIPBOARD_MIME)?.trim()
			const rawText = e.clipboardData?.getData('text/plain')?.trim()
			const layerPayload =
				parseLayerClipboardPayload(rawLayerMime) ??
				(rawText?.startsWith(IMAGELAB_LAYER_CLIPBOARD_PREFIX)
					? parseLayerClipboardPayload(rawText)
					: null)
			if (layerPayload) {
				e.preventDefault()
				st.pasteCopiedLayers(layerPayload)
				return
			}

			// 2. OS image or SVG files copied from Explorer / Finder / browser / screenshot tool
			const files = extractClipboardImageFiles(e.clipboardData)
			if (files.length > 0) {
				e.preventDefault()
				let added = 0
				for (const file of files) {
					const lowerName = (file.name || '').toLowerCase()
					let dataUrl: string
					if (file.type === 'image/svg+xml' || lowerName.endsWith('.svg')) {
						const svgText = await file.text()
						if (!svgText.includes('<svg')) continue
						const safe = sanitizeSvgMarkup(svgText)
						dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safe)}`
						const dims = await measureImageDataUrl(dataUrl).catch(() => ({
							width: 512,
							height: 512
						}))
						const fitted = fitPastedImageToCanvas(dims.width, dims.height, doc.width, doc.height)
						if (!svgNeedsBrowserImageFallback(safe)) {
							const scene = importSvgMarkupToVectorScene(
								safe,
								fitted.width,
								fitted.height,
								'svg-import'
							)
							st.addVectorSceneLayer({
								name: file.name.replace(/\.svg$/i, '') || 'Pasted SVG',
								scene,
								x: fitted.x,
								y: fitted.y,
								width: fitted.width,
								height: fitted.height
							})
							added++
							continue
						}
					} else {
						dataUrl = await fileToDataUrl(file)
					}
					const dims = await measureImageDataUrl(dataUrl).catch(() => ({ width: 512, height: 512 }))
					const fitted = fitPastedImageToCanvas(dims.width, dims.height, doc.width, doc.height)
					addRasterLayer({
						name: file.name || 'Pasted Image',
						srcDataUrl: dataUrl,
						width: fitted.width,
						height: fitted.height,
						x: fitted.x,
						y: fitted.y
					})
					added++
				}
				if (added > 0) {
					showToast(added === 1 ? t('pastedLayer') : `Pasted ${added} images as layers`, 'success')
				}
				return
			}

			// 3. Raw SVG markup
			const rawSvg = e.clipboardData?.getData('image/svg+xml')?.trim()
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
				const fitted = fitPastedImageToCanvas(dims.width, dims.height, doc.width, doc.height)
				if (!svgNeedsBrowserImageFallback(safe)) {
					const scene = importSvgMarkupToVectorScene(
						safe,
						fitted.width,
						fitted.height,
						'svg-import'
					)
					st.addVectorSceneLayer({
						name: 'Pasted SVG',
						scene,
						x: fitted.x,
						y: fitted.y,
						width: fitted.width,
						height: fitted.height
					})
				} else {
					addRasterLayer({
						name: 'Pasted SVG',
						srcDataUrl: dataUrl,
						width: fitted.width,
						height: fitted.height,
						x: fitted.x,
						y: fitted.y
					})
				}
				showToast(t('pastedLayer'), 'success')
				return
			}

			// 4. External plain text -> text layer
			if (rawText && rawText.length <= 2000) {
				e.preventDefault()
				st.addTextLayer(rawText)
				showToast(t('pastedLayer'), 'success')
				return
			}

			// 5. Fallback to internal/localStorage layer clipboard when system clipboard had no payload
			if (st.pasteCopiedLayers() > 0) {
				e.preventDefault()
			}
		}

		window.addEventListener('copy', onCopy)
		window.addEventListener('cut', onCut)
		window.addEventListener('paste', onPaste)
		return () => {
			window.removeEventListener('copy', onCopy)
			window.removeEventListener('cut', onCut)
			window.removeEventListener('paste', onPaste)
		}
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
		if (workspaceMode !== 'shoot' && useTetherStore.getState().cameraState.liveViewActive) {
			void useTetherStore.getState().setLiveView(false)
		}
	}, [workspaceMode])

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
			const inputType = tag === 'INPUT' ? (activeEl as HTMLInputElement).type : ''
			const isNonTextInput =
				tag === 'INPUT' &&
				(inputType === 'range' ||
					inputType === 'checkbox' ||
					inputType === 'radio' ||
					inputType === 'button' ||
					inputType === 'color')
			const isEditingText =
				(tag === 'INPUT' && !isNonTextInput) ||
				tag === 'TEXTAREA' ||
				tag === 'SELECT' ||
				Boolean(activeEl?.isContentEditable)
			const hasOpenDialog = Boolean(document.querySelector('dialog[open]'))
			let hasOpenPopover = false
			try {
				hasOpenPopover = Boolean(document.querySelector('[popover]:popover-open'))
			} catch {
				hasOpenPopover = Boolean(document.querySelector('[popover][data-popover-open="true"]'))
			}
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
						showToast(formatRuntimeError(err, 'Save failed'), 'error')
					})
				return
			}

			// Protect native editing inside inputs, modals, and open popovers
			if (isEditingText || hasOpenDialog) return
			// Let focused sliders/checkboxes handle bare Arrow/Home/End/Page/Space keys natively without nudging layers
			if (
				isNonTextInput &&
				!mod &&
				!e.altKey &&
				(e.key.startsWith('Arrow') ||
					e.key === 'Home' ||
					e.key === 'End' ||
					e.key === 'PageUp' ||
					e.key === 'PageDown' ||
					e.key === ' ')
			) {
				return
			}
			if (hasOpenPopover && e.key !== 'Escape') return
			// Do not steal bare WASD / navigation keys while inside Sprite Forge (Cloverpatch World)
			const stKey = useStudioStore.getState()
			if (stKey.workspaceMode === 'generate' && stKey.generateStageMode === 'pixel' && !mod) {
				return
			}

			if (mod && e.key.toLowerCase() === 'z') {
				e.preventDefault()
				if (e.shiftKey) redo()
				else undo()
				return
			}
			if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'y') {
				e.preventDefault()
				redo()
				return
			}
			if (mod && e.altKey && !e.shiftKey && matchesKeyOrCode(e, 'f', 'KeyF')) {
				e.preventDefault()
				useStudioStore.getState().repeatLastFilter()
				return
			}
			if (mod && e.altKey && e.shiftKey && matchesKeyOrCode(e, 'e', 'KeyE')) {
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
			if (mod && e.altKey && !e.shiftKey && matchesKeyOrCode(e, 'e', 'KeyE')) {
				e.preventDefault()
				const stNow = useStudioStore.getState()
				const docNow = getActiveDocument(stNow)
				void executeQuickExport(docNow, getActiveCompositor(), {
					selectedLayerIds: getSelectedLayerIds(stNow),
					selection: stNow.activeSelection
				})
					.then((res) => {
						if (res.saved) {
							stNow.setStatusMessage(res.summary)
							showToast(res.summary, 'success')
						}
					})
					.catch((err) => {
						showToast(err instanceof Error ? err.message : 'Quick Export failed', 'error')
					})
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
					const stNow = useStudioStore.getState()
					const doc = getActiveDocument(stNow)
					if (stNow.activeSelection) {
						void comp.exportCanvasDataUrl(doc, true).then((compUrl) => {
							void stNow.copySelectionToClipboard({
								merged: true,
								compositorDataUrl: compUrl
							})
						})
					} else {
						void copyImagePromiseToClipboard(
							comp.exportCompositedBlob(doc, 'image/png', 0.92, true),
							'image/png'
						).then((ok) => {
							if (ok) showToast(t('copiedToClipboard'), 'success')
						})
					}
				}
				return
			}
			if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n') {
				e.preventDefault()
				useStudioStore.getState().setNewDocOpen(true)
				return
			}
			if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'l') {
				e.preventDefault()
				useStudioStore.getState().setProjectLibraryOpen(true)
				return
			}
			if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n') {
				e.preventDefault()
				useStudioStore.getState().addBlankPaintLayer()
				return
			}
			if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'o') {
				e.preventDefault()
				void useStudioStore.getState().createTextLayerOutlines()
				return
			}
			if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
				e.preventDefault()
				useStudioStore.getState().setSettingsOpen(true)
				return
			}
			if (mod && e.altKey && !e.shiftKey && matchesKeyOrCode(e, 'c', 'KeyC')) {
				e.preventDefault()
				useStudioStore.getState().setCropDialogOpen(true)
				return
			}
			if (mod && e.altKey && !e.shiftKey && matchesKeyOrCode(e, 'g', 'KeyG')) {
				e.preventDefault()
				const st = useStudioStore.getState()
				const doc = getActiveDocument(st)
				const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
				if (sel) st.toggleLayerClip(sel.id)
				return
			}
			if (mod && e.key.toLowerCase() === 'r' && !e.shiftKey && !e.altKey) {
				e.preventDefault()
				const st = useStudioStore.getState()
				st.toggleRulers()
				showToast(!st.rulersVisible ? 'Rulers shown' : 'Rulers hidden', 'info')
				return
			}
			// On macOS, Cmd+H is system Hide Application — use Cmd+Shift+H for Toggle Extras
			const isMac = isMacPlatform()
			if (
				mod &&
				!e.altKey &&
				matchesKeyOrCode(e, 'h', 'KeyH') &&
				(isMac ? e.shiftKey : !e.shiftKey)
			) {
				e.preventDefault()
				const st = useStudioStore.getState()
				st.toggleExtras()
				showToast(!st.extrasVisible ? 'Extras shown' : 'Extras hidden', 'info')
				return
			}
			if (mod && !e.altKey && (e.key === ';' || e.code === 'Semicolon')) {
				e.preventDefault()
				const st = useStudioStore.getState()
				if (e.shiftKey) {
					st.setSnapEnabled(!st.snapEnabled)
					showToast(!st.snapEnabled ? 'Snap enabled' : 'Snap disabled', 'info')
				} else {
					st.toggleGuides()
					showToast(!st.guidesVisible ? 'Guides shown' : 'Guides hidden', 'info')
				}
				return
			}
			if (mod && !e.shiftKey && !e.altKey && (e.key === "'" || e.code === 'Quote')) {
				e.preventDefault()
				const st = useStudioStore.getState()
				st.togglePixelGrid()
				showToast(!st.pixelGridVisible ? 'Grid shown' : 'Grid hidden', 'info')
				return
			}
			if (!mod && e.altKey && !e.shiftKey && matchesKeyOrCode(e, 'w', 'KeyW')) {
				e.preventDefault()
				useStudioStore.getState().togglePrintPreviewMode()
				return
			}
			if (mod && !e.shiftKey && matchesKeyOrCode(e, 'y', 'KeyY')) {
				e.preventDefault()
				const st = useStudioStore.getState()
				if (e.altKey) {
					st.togglePixelPreview()
					showToast(!st.pixelPreview ? 'Pixel Preview ON (1×)' : 'Pixel Preview OFF', 'info')
				} else {
					st.toggleOutlineView()
					showToast(!st.outlineView ? 'Outline View ON' : 'GPU Preview ON', 'info')
				}
				return
			}
			if (mod && e.key === 'Enter') {
				const forge = useSpriteWorldStore.getState()
				const curDoc = getActiveDocument(useStudioStore.getState())
				if (forge.spriteEditSession && forge.spriteEditSession.docId === curDoc.id) {
					e.preventDefault()
					void forge.commitSpriteEditSession()
					return
				}
			}
			if (mod && matchesKeyOrCode(e, '0', 'Digit0')) {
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
			if (mod && matchesKeyOrCode(e, '1', 'Digit1')) {
				e.preventDefault()
				stepActiveViewportZoom(1, true)
				return
			}
			if (mod && matchesKeyOrCode(e, '\\', 'Backslash')) {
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
				if (
					st.activeTool === 'marquee' ||
					st.activeTool === 'lasso' ||
					st.activeTool === 'smart-select'
				) {
					const doc = getActiveDocument(st)
					st.setActiveSelection({
						shape: 'rect',
						x: 0,
						y: 0,
						width: doc.width,
						height: doc.height
					})
					return
				}
				selectAllLayers()
				return
			}
			if (mod && e.key.toLowerCase() === 'g') {
				e.preventDefault()
				const st = useStudioStore.getState()
				if (e.shiftKey) {
					if (st.ungroupSelectedTarget()) return
					const doc = getActiveDocument(st)
					const selectedGroupAttr = document
						.querySelector<HTMLElement>('[data-layer-group-drop][aria-selected="true"]')
						?.getAttribute('data-layer-group-drop')
					const groupId =
						selectedGroupAttr || doc.layers.find((l) => l.id === doc.selectedLayerId)?.groupId
					if (groupId) st.ungroupLayers(groupId)
				} else {
					st.groupSelectedLayers()
				}
				return
			}
			if (mod && matchesKeyOrCode(e, 'j', 'KeyJ')) {
				e.preventDefault()
				const st = useStudioStore.getState()
				// Illustrator Vector Path Join (Ctrl+J) & Average (Alt+Ctrl+J) when in Direct Select / Pen!
				if (st.activeTool === 'direct-select' || st.activeTool === 'pen') {
					const doc = getActiveDocument(st)
					const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
					if (sel?.shapeSpec && !sel.locked) {
						const basePath = sel.shapeSpec.path ?? convertShapeSpecToPath(sel.shapeSpec)
						if (e.altKey && st.selectedNodeIds.length >= 2) {
							const avg = averageSelectedNodes(
								structuredClone(basePath),
								st.selectedNodeIds,
								'both'
							)
							if (avg.count >= 2) {
								st.updateVectorPathSpec(sel.id, avg.spec, {
									reframe: true,
									commit: true,
									label: 'Average Anchors'
								})
								showToast(`Averaged ${avg.count} anchors`, 'success')
								return
							}
						}
						if (!e.altKey && basePath.subPaths.some((sp) => !sp.closed)) {
							const joined = joinSelectedEndpoints(structuredClone(basePath), st.selectedNodeIds)
							if (joined.joined) {
								st.setSelectedNodeIds([])
								st.updateVectorPathSpec(sel.id, joined.spec, {
									reframe: true,
									commit: true,
									label: 'Join Path'
								})
								showToast('Joined open endpoints', 'success')
								return
							}
						}
					}
				}
				if (st.activeSelection) {
					if (e.shiftKey) void st.cutSelectionToLayer()
					else void st.duplicateSelectionToLayer()
				} else {
					const ids = getSelectedLayerIds(st)
					if (ids.length > 0) duplicateLayers(ids)
				}
				return
			}
			// Illustrator Vector Clipping Mask (Ctrl+7 / Alt+Ctrl+7)
			if (mod && matchesKeyOrCode(e, '7', 'Digit7')) {
				e.preventDefault()
				const st = useStudioStore.getState()
				if (e.altKey) st.releaseVectorClippingMask()
				else st.makeVectorClippingMask()
				return
			}
			// Illustrator Compound Path (Ctrl+8 / Alt+Shift+Ctrl+8)
			if (mod && matchesKeyOrCode(e, '8', 'Digit8')) {
				e.preventDefault()
				const st = useStudioStore.getState()
				if (e.altKey && e.shiftKey) st.releaseCompoundPath()
				else st.makeCompoundPath()
				return
			}
			if (mod && matchesKeyOrCode(e, 'd', 'KeyD')) {
				e.preventDefault()
				const st = useStudioStore.getState()
				if (e.altKey && e.shiftKey) {
					st.setTransformEachDialogOpen(!st.transformEachDialogOpen)
					return
				}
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
				if (!e.shiftKey && sel?.vectorMask && st.layerEditTarget === 'vector-mask') {
					e.preventDefault()
					st.toggleLayerVectorMaskInverted(sel.id)
					showToast('Inverted vector mask', 'info')
					return
				}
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
			if (mod && matchesKeyOrCode(e, ']', 'BracketRight')) {
				e.preventDefault()
				const st = useStudioStore.getState()
				const ids = getSelectedLayerIds(st)
				if (ids.length > 0) {
					if (e.shiftKey) {
						const doc = getActiveDocument(st)
						const top = doc.layers[doc.layers.length - 1]
						if (top) st.reorderLayersToTarget(ids, top.id, 'above')
					} else {
						moveLayersOrder(ids, 'up')
					}
				}
				return
			}
			if (mod && matchesKeyOrCode(e, '[', 'BracketLeft')) {
				e.preventDefault()
				const st = useStudioStore.getState()
				const ids = getSelectedLayerIds(st)
				if (ids.length > 0) {
					if (e.shiftKey) {
						const doc = getActiveDocument(st)
						const bottom = doc.layers[0]
						if (bottom) st.reorderLayersToTarget(ids, bottom.id, 'below')
					} else {
						moveLayersOrder(ids, 'down')
					}
				}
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
				if (e.altKey && matchesKeyOrCode(e, 'g', 'KeyG')) {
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

			if (e.altKey && e.shiftKey && !mod && matchesKeyOrCode(e, 'f', 'KeyF')) {
				e.preventDefault()
				useStudioStore.getState().toggleFlatplanView()
				return
			}

			if (e.key === 'Escape') {
				const openDialog = document.querySelector('dialog[open]')
				if (!openDialog) {
					const st = useStudioStore.getState()
					if (st.flatplanViewOpen) {
						e.preventDefault()
						st.setFlatplanViewOpen(false)
						return
					}
					if (st.editingStoryState) {
						e.preventDefault()
						st.setEditingStoryState(null)
						return
					}
					if (st.threadingStoryState) {
						e.preventDefault()
						st.setThreadingStoryState(null)
						return
					}
					if (st.editingPictureFrameLayerId) {
						e.preventDefault()
						st.setEditingPictureFrameLayerId(null)
						return
					}
					if (st.shapeBuilderActive) {
						e.preventDefault()
						st.setShapeBuilderActive(false)
						return
					}
					if (st.widthToolActive) {
						e.preventDefault()
						st.setWidthToolActive(false)
						return
					}
					if (st.recolorDialogOpen) {
						e.preventDefault()
						st.setRecolorDialogOpen(false)
						return
					}
					if (st.offsetPathDialogOpen) {
						e.preventDefault()
						st.setOffsetPathDialogOpen(false)
						return
					}
					if (st.transformEachDialogOpen) {
						e.preventDefault()
						st.setTransformEachDialogOpen(false)
						return
					}
					if (st.imageTracePanelOpen) {
						e.preventDefault()
						st.setImageTracePanelOpen(false)
						return
					}
					if (st.symbolsPanelOpen) {
						e.preventDefault()
						st.setSymbolsPanelOpen(false)
						return
					}
					if (st.graphDataPanelOpen) {
						e.preventDefault()
						st.setGraphDataPanelOpen(false)
						return
					}
					if (st.blendPickFirstLayerId) {
						e.preventDefault()
						st.setBlendPickFirstLayerId(null)
						return
					}
					if (st.vectorMeshMode) {
						e.preventDefault()
						st.setVectorMeshMode(false)
						return
					}
					if (st.livePaintActive) {
						e.preventDefault()
						st.setLivePaintActive(false)
						return
					}
					if (st.vectorIsolation) {
						e.preventDefault()
						st.exitVectorIsolation(0)
						return
					}
					if (st.selectedVectorTargets.length > 0) {
						e.preventDefault()
						st.clearVectorTargets()
						return
					}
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
					if (st.shapeBuilderActive) {
						e.preventDefault()
						st.setShapeBuilderActive(false)
						return
					}
					if (st.widthToolActive) {
						e.preventDefault()
						st.setWidthToolActive(false)
						return
					}
					if (st.recolorDialogOpen) {
						e.preventDefault()
						st.setRecolorDialogOpen(false)
						return
					}
					if (st.offsetPathDialogOpen) {
						e.preventDefault()
						st.setOffsetPathDialogOpen(false)
						return
					}
					if (st.transformEachDialogOpen) {
						e.preventDefault()
						st.setTransformEachDialogOpen(false)
						return
					}
					if (st.imageTracePanelOpen) {
						e.preventDefault()
						st.setImageTracePanelOpen(false)
						return
					}
					if (st.symbolsPanelOpen) {
						e.preventDefault()
						st.setSymbolsPanelOpen(false)
						return
					}
					if (st.graphDataPanelOpen) {
						e.preventDefault()
						st.setGraphDataPanelOpen(false)
						return
					}
					if (st.blendPickFirstLayerId) {
						e.preventDefault()
						st.setBlendPickFirstLayerId(null)
						return
					}
					if (st.vectorMeshMode) {
						e.preventDefault()
						st.setVectorMeshMode(false)
						return
					}
					if (st.livePaintActive) {
						e.preventDefault()
						st.setLivePaintActive(false)
						return
					}
					if (st.vectorIsolation) {
						e.preventDefault()
						st.exitVectorIsolation(0)
						return
					}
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
				// Shift+Backspace: Content-Aware Fill… when a selection is active
				if (st.activeSelection && e.shiftKey && !e.altKey && !mod && e.key === 'Backspace') {
					e.preventDefault()
					st.setContentAwareFillDialogOpen(true)
					return
				}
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
				// Delete / Backspace on selected Parametric Retouch Pin (never deletes the layer)
				if (!mod && !e.altKey && !e.shiftKey && st.selectedRetouchPinId) {
					const curDoc = getActiveDocument(st)
					if (
						curDoc.selectedLayerId &&
						(st.activeTool === 'heal' || st.activeTool === 'clone' || st.retouchPinsMode)
					) {
						e.preventDefault()
						st.removeRetouchPin(curDoc.selectedLayerId, st.selectedRetouchPinId)
						return
					}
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
				if (st.selectedVectorTargets.some((t) => t.kind === 'node')) {
					e.preventDefault()
					if (st.deleteSelectedVectorTargets()) {
						showToast('Deleted vector object', 'info')
					}
					return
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
				if (activeEl?.closest('[role="slider"], [role="application"], [role="tablist"]')) return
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
				if (st.selectedVectorTargets.some((t) => t.kind === 'node')) {
					e.preventDefault()
					st.translateSelectedVectorTargets(dx, dy, true)
					return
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
				if (st.activeTool === 'symbol-sprayer') {
					st.setSymbolSprayerOptions({ radius: st.symbolSprayerRadius - 12 })
				} else if (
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
				if (st.activeTool === 'symbol-sprayer') {
					st.setSymbolSprayerOptions({ radius: st.symbolSprayerRadius + 12 })
				} else if (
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
			if (e.code === 'Backquote' && !mod && !e.altKey) {
				const st = useStudioStore.getState()
				if (st.activeTool === 'paint' || st.activeTool === 'eraser') {
					e.preventDefault()
					useBrushLibraryStore.getState().setQuickEraseHeld(true)
					return
				}
			}
			const pressedDigit = !mod && !e.altKey && !e.shiftKey ? getDigitFromKeyboardEvent(e) : null
			if (pressedDigit !== null) {
				const st = useStudioStore.getState()
				if (
					st.activeTool === 'perspective-grid' &&
					(pressedDigit === '1' ||
						pressedDigit === '2' ||
						pressedDigit === '3' ||
						pressedDigit === '4')
				) {
					e.preventDefault()
					const planeMap = { '1': 'left', '2': 'right', '3': 'floor', '4': 'none' } as const
					st.setPerspectiveActivePlane(planeMap[pressedDigit])
					return
				}
				if (st.activeTool === 'paint' || st.activeTool === 'eraser') {
					const lib = useBrushLibraryStore.getState()
					const hit = lib.findPresetByHotkey(pressedDigit)
					if (hit) {
						e.preventDefault()
						lib.selectPreset(hit.id)
						st.setBrush({
							size: hit.tip.size,
							hardness: hit.tip.hardness,
							opacity: hit.opacity,
							flow: hit.flow,
							spacing: hit.tip.spacing,
							smoothing: hit.stabilization.strength
						})
						showToast(`Brush: ${hit.name}`, 'info')
						return
					}
				}
				const ids = getSelectedLayerIds(st)
				if (ids.length > 0) {
					e.preventDefault()
					const opacity = pressedDigit === '0' ? 1 : Number(pressedDigit) / 10
					const patches: Record<string, { opacity: number }> = {}
					for (const id of ids) patches[id] = { opacity }
					st.updateLayersBatch(patches, true, 'Layer Opacity')
				}
				return
			}
			if (e.key.toLowerCase() === 'q' && !mod && !e.altKey && !e.shiftKey) {
				e.preventDefault()
				useStudioStore.getState().toggleMaskRubylithOverlay()
				return
			}
			if (e.key.toLowerCase() === 'x' && !mod && !e.altKey) {
				useStudioStore.getState().swapBrushColors()
				return
			}
			if (e.key.toLowerCase() === 'd' && e.shiftKey && !mod && !e.altKey) {
				if (dryActiveWetPaperNow()) {
					e.preventDefault()
					showToast('Dried wet watercolor layer', 'info')
					return
				}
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
			// Clone Stamp / Healing Brush Source Transform keyboard nudges:
			// Alt+Shift+< / > rotates ±5° (Alt+, / . rotates ±1°), Alt+Shift+[ / ] scales ±5%
			if (e.altKey && !mod) {
				const st = useStudioStore.getState()
				const isCloneOrHeal =
					st.activeTool === 'clone' || (st.activeTool === 'heal' && st.healMode === 'heal-brush')
				if (isCloneOrHeal) {
					const stepDeg = e.shiftKey ? 5 : 1
					if (e.code === 'Comma') {
						e.preventDefault()
						const next = ((st.cloneTransform.rotationDeg - stepDeg + 540) % 360) - 180
						st.setRetouchOptions({ cloneTransform: { rotationDeg: next } })
						return
					}
					if (e.code === 'Period') {
						e.preventDefault()
						const next = ((st.cloneTransform.rotationDeg + stepDeg + 540) % 360) - 180
						st.setRetouchOptions({ cloneTransform: { rotationDeg: next } })
						return
					}
					if (e.shiftKey && e.code === 'BracketLeft') {
						e.preventDefault()
						const next = Math.max(0.25, Math.round((st.cloneTransform.scale - 0.05) * 100) / 100)
						st.setRetouchOptions({ cloneTransform: { scale: next } })
						return
					}
					if (e.shiftKey && e.code === 'BracketRight') {
						e.preventDefault()
						const next = Math.min(3, Math.round((st.cloneTransform.scale + 0.05) * 100) / 100)
						st.setRetouchOptions({ cloneTransform: { scale: next } })
						return
					}
				}
			}
			const k = e.key.toLowerCase()
			if (!mod && !e.altKey) {
				const st = useStudioStore.getState()
				const curDoc = getActiveDocument(st)
				const selIds = getSelectedLayerIds(st)
				const effectiveCraft = resolveEffectiveCraft(curDoc.layers, selIds, st.railCraftOverride)
				const keymapMode = st.settings.keymapMode ?? 'auto'
				const resolved = resolveAdaptiveHotkeyTool(
					k,
					e.shiftKey,
					effectiveCraft,
					keymapMode,
					st.activeTool,
					st.workspaceMode
				)
				if (resolved) {
					const targetTool = resolved.tool
					if (targetTool === 'pixel-pencil') {
						if (resolved.cycleVariant) {
							st.setPixelPencilOptions({ size: cyclePixelPencilSize(st.pixelPencilSize) })
						}
						if (
							isToolAvailableInWorkflow('pixel-pencil', st.workspaceMode) ||
							curDoc.pixelArtMode
						) {
							setActiveTool('pixel-pencil')
						}
						return
					}
					if (resolved.cycleVariant) {
						if (targetTool === 'marquee') st.setMarqueeKind(cycleMarqueeKind(st.marqueeKind))
						else if (targetTool === 'lasso') st.setLassoKind(cycleLassoKind(st.lassoKind))
						else if (targetTool === 'smart-select')
							st.setSmartSelectKind(cycleSmartSelectKind(st.smartSelectKind))
						else if (targetTool === 'eraser') st.setEraserMode(cycleEraserMode(st.eraserMode))
						else if (targetTool === 'fill')
							st.setFillOptions({ mode: cycleFillToolMode(st.fillToolMode) })
						else if (targetTool === 'pen') st.setPenMode(cyclePenMode(st.penMode))
						else if (targetTool === 'shape')
							st.setShapeOptions({ kind: cycleShapeKind(st.shapeKind) })
						else if (targetTool === 'heal')
							st.setRetouchOptions({ healMode: cycleHealMode(st.healMode) })
						else if (targetTool === 'tone-brush')
							st.setRetouchOptions({ toneBrushMode: cycleToneBrushMode(st.toneBrushMode) })
					}
					if (isToolAvailableInWorkflow(targetTool, st.workspaceMode)) {
						setActiveTool(targetTool)
						if (targetTool === 'text') st.setInspectorTab('layer')
						else if (targetTool === 'light') st.setInspectorTab('relight')
					}
					return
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

		const onKeyUp = (e: KeyboardEvent) => {
			if (e.code === 'Backquote') {
				useBrushLibraryStore.getState().setQuickEraseHeld(false)
			}
		}
		const onWindowBlur = () => {
			useBrushLibraryStore.getState().setQuickEraseHeld(false)
		}

		window.addEventListener('keydown', onKeyDown)
		window.addEventListener('keyup', onKeyUp)
		window.addEventListener('blur', onWindowBlur)
		window.addEventListener('wheel', onGlobalWheel, { passive: false })
		window.addEventListener('gesturestart', onGesture, { passive: false })
		window.addEventListener('gesturechange', onGesture, { passive: false })
		return () => {
			window.removeEventListener('keydown', onKeyDown)
			window.removeEventListener('keyup', onKeyUp)
			window.removeEventListener('blur', onWindowBlur)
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
		setDropOverlay(null)
		if (!isExternalFileDrag(e.dataTransfer)) return
		e.preventDefault()
		const files = Array.from(e.dataTransfer.files ?? [])
		if (files.length === 0) {
			lastHoverTargetRef.current = null
			return
		}
		const brushFiles = files.filter((f) => isBrushPackFileName(f.name))
		const otherFiles = files.filter((f) => !isBrushPackFileName(f.name))
		if (brushFiles.length > 0) {
			const entries: Array<{ name: string; bytes: Uint8Array }> = []
			for (const bf of brushFiles) {
				entries.push({ name: bf.name, bytes: new Uint8Array(await bf.arrayBuffer()) })
			}
			const summary = await importBrushEntriesToLibrary(entries, (name) => {
				if (entries.length === 1) showToast(`Importing ${name}…`, 'info')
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
			}
			if (otherFiles.length === 0) {
				lastHoverTargetRef.current = null
				return
			}
		}
		const rawTarget = resolveFileDropZone(e.clientX, e.clientY)
		const fallbackTarget = lastHoverTargetRef.current
		lastHoverTargetRef.current = null
		const dropTarget = rawTarget.zone === 'default' && fallbackTarget ? fallbackTarget : rawTarget
		// Non-destructive default: images open in a new tab unless explicitly dropped onto a viewport pane.
		const openImagesAsTabs = dropTarget.zone !== 'view'
		if (dropTarget.paneId) {
			useStudioStore.getState().focusViewportPane(dropTarget.paneId)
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
					defaultDestination: dropTarget.zone === 'view' ? 'current-layers' : 'multi-page',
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
							defaultDestination: dropTarget.zone === 'view' ? 'current-layers' : 'multi-page',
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
			} else if (
				file.type.startsWith('image/') ||
				/\.(png|jpe?g|webp|avif|gif|bmp|svg|tiff?|jfif)$/i.test(file.name)
			) {
				const dataUrl = await fileToDataUrl(file)
				const stNow = useStudioStore.getState()
				if (
					dropTarget.zone === 'view' &&
					stNow.workspaceMode === 'generate' &&
					stNow.generateStageMode === 'pixel'
				) {
					const forge = useSpriteWorldStore.getState()
					const cleanLabel = file.name.replace(/\.[^.]+$/, '') || 'reference'
					if (forge.activeTab === 'bible') {
						stNow.addReference({
							label: cleanLabel,
							role: 'style',
							dataUrl,
							enabled: true
						})
						showToast(`Added "${cleanLabel}" to Moodboard`, 'success')
					} else if (forge.selectedAssetId) {
						await forge.uploadManualPng(forge.selectedAssetId, dataUrl, forge.selectedSubId)
					} else {
						stNow.addReference({
							label: cleanLabel,
							role: 'style',
							dataUrl,
							enabled: true
						})
						showToast(`Added "${cleanLabel}" to Moodboard`, 'success')
					}
					continue
				}
				const dims = await measureImageDataUrl(dataUrl)
				if (openImagesAsTabs) {
					addDocument(
						createDocumentFromImages([
							{ name: file.name, srcDataUrl: dataUrl, width: dims.width, height: dims.height }
						])
					)
				} else {
					addRasterLayer({
						name: file.name,
						srcDataUrl: dataUrl,
						width: dims.width,
						height: dims.height
					})
				}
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
					e.dataTransfer.dropEffect = 'copy'
					if ((e.target as HTMLElement | null)?.closest('[data-brush-dropzone="true"]')) {
						setDropOverlay(null)
						return
					}
					const next = resolveFileDropZone(e.clientX, e.clientY)
					applyDropOverlay(next, inferBrowserDragKind(e.dataTransfer))
				}}
				onDragLeave={(e) => {
					if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) return
					setDropOverlay(null)
					lastHoverTargetRef.current = null
				}}
				onDrop={(e) => void handleDrop(e)}
				className="bg-well text-ink relative flex h-dvh w-screen flex-col overflow-hidden"
			>
				<AppBar />
				{!zenMode && <ToolOptionsBar />}

				{/* Main Studio Stage with Photoshop-Style Dockable Columns, Split Views & Floating Windows */}
				<DockDragProvider>
					<main className="relative flex min-h-0 flex-1 overflow-hidden">
						{!zenMode && !isSpriteForgeStage && <ToolRail />}
						<div
							data-dock-stage="true"
							className={`relative flex min-w-0 flex-1 overflow-hidden ${zenMode || isSpriteForgeStage ? 'p-1' : 'gap-2 p-2'}`}
						>
							{!isSpriteForgeStage && <DockColumnView side="left" />}
							<div className="relative flex min-w-0 flex-1 overflow-hidden">
								<ViewportWorkspace />
								{flatplanViewOpen && (
									<Suspense fallback={null}>
										<FlatplanView />
									</Suspense>
								)}
								{zenMode && (
									<button
										type="button"
										onClick={toggleZenMode}
										className="floating-panel text-ink-muted hover:text-ink absolute top-3 right-3 z-40 px-2.5 py-1 text-[11px] font-medium"
									>
										{tr('Tab · Restore UI')}
									</button>
								)}
							</div>
							{!isSpriteForgeStage && <DockColumnView side="right" />}
						</div>

						{!isSpriteForgeStage && <FloatingDockView />}
					</main>
				</DockDragProvider>

				{dropOverlay &&
					(() => {
						const isLayerCapable =
							dropOverlay.dragKind === 'image' || dropOverlay.dragKind === 'mixed'
						const showTabGuide = Boolean(dropOverlay.tabRect)
						const showViewGuide = isLayerCapable && Boolean(dropOverlay.viewRect)
						const tabActive = !showViewGuide || dropOverlay.zone !== 'view'
						const viewActive = showViewGuide && dropOverlay.zone === 'view'
						const tabLabel =
							dropOverlay.dragKind === 'brush'
								? 'Drop to import brushes'
								: dropOverlay.dragKind === 'folder'
									? 'Drop to open shoot folder'
									: dropOverlay.dragKind === 'mixed'
										? tabActive
											? 'Drop to open files & shoot folder'
											: 'Open in new tab'
										: tabActive
											? 'Drop to open in new tab'
											: 'Open in new tab'
						const viewLabel = isSpriteForgeStage
							? viewActive
								? 'Drop to import into Sprite Forge'
								: 'Import into Sprite Forge'
							: viewActive
								? 'Drop to add as layer'
								: 'Add as layer'

						return (
							<div className="pointer-events-none fixed inset-0 z-[95]">
								{showTabGuide && dropOverlay.tabRect && (
									<div
										style={{
											left: dropOverlay.tabRect.left,
											top: Math.max(2, dropOverlay.tabRect.top + 2),
											width: dropOverlay.tabRect.width,
											height: Math.max(22, dropOverlay.tabRect.height - 4)
										}}
										className={`fixed flex items-center justify-center rounded border-dashed transition-colors duration-100 ${
											tabActive
												? 'bg-accent-soft border-accent border-2 shadow-sm'
												: 'border-border-strong/75 bg-surface/15 border'
										}`}
									>
										<span
											className={`rounded px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors duration-100 ${
												tabActive
													? 'bg-surface text-ink border-border-strong/70 border font-semibold shadow-sm'
													: 'bg-surface/90 text-ink-muted border-border-subtle/80 border'
											}`}
										>
											{tabLabel}
										</span>
									</div>
								)}
								{showViewGuide && dropOverlay.viewRect && (
									<div
										style={{
											left: dropOverlay.viewRect.left + 6,
											top: dropOverlay.viewRect.top + 6,
											width: Math.max(40, dropOverlay.viewRect.width - 12),
											height: Math.max(40, dropOverlay.viewRect.height - 12)
										}}
										className={`fixed flex items-center justify-center rounded-lg border-dashed transition-colors duration-100 ${
											viewActive
												? 'bg-accent-soft border-accent border-2'
												: 'border-border-strong/75 bg-surface/15 border'
										}`}
									>
										<span
											className={`rounded px-3.5 py-1 text-xs font-medium whitespace-nowrap transition-colors duration-100 ${
												viewActive
													? 'bg-surface text-ink border-border-strong/70 border font-semibold shadow-sm'
													: 'bg-surface/90 text-ink-muted border-border-subtle/80 border'
											}`}
										>
											{viewLabel}
										</span>
									</div>
								)}
								{!showTabGuide && !showViewGuide && (
									<div className="bg-surface text-ink border-border-strong/70 fixed top-3 left-1/2 -translate-x-1/2 rounded border px-3.5 py-1 text-xs font-medium shadow-sm">
										{tabLabel}
									</div>
								)}
							</div>
						)
					})()}

				{!zenMode && <ShootFilmstripDrawer />}
				{!zenMode && <BottomBar commandInputRef={commandInputRef} />}

				{/* Native <dialog> Modals (heavy dialogs code-split lazily) */}
				<Suspense fallback={null}>
					{settingsOpen && <SettingsDialog />}
					{cropDialogOpen && <CropResizeDialog />}
					{patternDialogOpen && <PatternDialog />}
					{proceduralDialogOpen && <ProceduralStudioDialog />}
					{filterGalleryOpen && <FilterGalleryDialog />}
					{recolorDialogOpen && <RecolorArtworkPanel />}
					{offsetPathDialogOpen && <OffsetPathPanel />}
					{transformEachDialogOpen && <TransformEachPanel />}
					{imageTracePanelOpen && <ImageTracePanel />}
					{symbolsPanelOpen && <SymbolsPanel />}
					{graphDataPanelOpen && <GraphDataPanel />}
					{tableEditorPanelOpen && <TableEditorPanel />}
					{dataMergePanelOpen && <DataMergePanel />}
					{contentAwareFillDialogOpen && <ContentAwareFillDialog />}
					{frequencySeparationDialogOpen && <FrequencySeparationDialog />}
					{layerStyleDialogState && <LayerStyleDialog />}
					{brushStudioOpen && <BrushStudioDialog />}
					{convertDialogState && <ConvertLayerDialog />}
					{exportOpen && <ExportDialog />}
					{pdfImportRequest && <PdfImportDialog />}
					{indesignImportRequest && <IndesignImportDialog />}
					{projectLibraryOpen && <ProjectLibraryDialog />}
					{shortcutsOpen && <ShortcutsDialog />}
					{aboutOpen && <AboutDialog />}
					<NewDocDialog />
				</Suspense>
				<ConfirmDialog />

				{/* Visible non-blocking toast pill */}
				{toast && (
					<div
						className={`floating-panel bg-surface fixed right-4 bottom-20 z-[60] border px-3 py-1.5 text-xs font-medium shadow-lg ${
							toast.tone === 'error'
								? 'border-danger text-danger'
								: toast.tone === 'success'
									? 'border-emerald text-emerald'
									: 'border-border-strong text-ink'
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
