// Application Desktop Menu Bar
// ----------------------------
// Description: Single-tab-stop File/Edit/Image/Layer/Select/Filter/Window application menubar
// using native top-layer popovers, hover-to-switch when open, arrow-key roving, and real studio actions.

import { Check, ChevronRight } from 'lucide-react'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { DEFAULT_ADJUSTMENTS } from '../../lib/demoProjects'
import { buildNeutralGrayRgba } from '../../lib/frequencySeparation'
import { makeId } from '../../lib/id'
import { nextNumberedLayerName } from '../../lib/layerNaming'
import { requestStudioConfirm } from '../../lib/confirmDialog'
import { isDockPanelVisible, type DockWorkspacePresetId } from '../../lib/dockLayout'
import {
	FILTER_CATEGORIES,
	getFilterCatalogEntry,
	getFiltersByCategory,
	type LayerFilterId
} from '../../lib/filterCatalog'
import { FX_CATALOG } from '../../lib/layerFx/fxSchema'
import { readLayerClipboardFromStorage } from '../../lib/layerClipboard'
import { ACTIVE_WORKFLOW_PERSONAS, WORKFLOW_CONFIGS } from '../../lib/toolRegistry'
import { getPaneActiveTab } from '../../lib/viewportLayout'
import { ADJUSTMENT_LAYER_PRESETS } from '../../lib/layerModules'
import { useT, useTr } from '../../lib/i18n'
import { normalizeSelectedIds } from '../../lib/layerSelection'
import { clearAutosave, clearWorkspaceRecord } from '../../lib/localFiles'
import { executeQuickExport } from '../../lib/exportScope'
import { copyImagePromiseToClipboard, formatRuntimeError } from '../../lib/platform'
import { formatShortcut, isMacPlatform } from '../../lib/shortcuts'
import { isDirectoryPickerSupported } from '../../lib/shootLibrary'
import type { LayerModuleId } from '../../lib/types'
import { useShootStore } from '../../store/shootStore'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { MARQUEE_SHAPES } from './toolVariants'
import { getActiveCompositor, matchViewportCameras, stepActiveViewportZoom } from './Viewport'

type MenuId = 'file' | 'edit' | 'image' | 'layer' | 'select' | 'filter' | 'window'

type MenuEntry =
	| { kind: 'separator'; id: string }
	| { kind: 'heading'; id: string; label: string }
	| {
			kind: 'submenu'
			id: string
			label: string
			items: MenuEntry[]
	  }
	| {
			kind: 'item'
			id: string
			label: string
			shortcut?: string
			disabled?: boolean
			checked?: boolean
			danger?: boolean
			onSelect: () => void
	  }

interface MenuDefinition {
	id: MenuId
	label: string
	items: MenuEntry[]
}

export interface AppMenuBarProps {
	onOpenFile: () => void
	onImportBrushes: () => void
	onSave: (forceSaveAs: boolean) => void
	onFallbackFolderPick: () => void
}

const MENU_ORDER: readonly MenuId[] = [
	'file',
	'edit',
	'image',
	'layer',
	'select',
	'filter',
	'window'
]

export function AppMenuBar({
	onOpenFile,
	onImportBrushes,
	onSave,
	onFallbackFolderPick
}: AppMenuBarProps) {
	const tr = useTr()
	const t = useT()
	const barRef = useRef<HTMLDivElement>(null)
	const triggerRefs = useRef<Partial<Record<MenuId, HTMLButtonElement | null>>>({})
	const popoverRefs = useRef<Partial<Record<MenuId, HTMLDivElement | null>>>({})
	const submenuRef = useRef<HTMLDivElement | null>(null)

	const [openMenu, setOpenMenu] = useState<MenuId | null>(null)
	const [activeTrigger, setActiveTrigger] = useState<MenuId>('file')
	const [openSubmenu, setOpenSubmenu] = useState<{
		menuId: MenuId
		id: string
		top: number
		popTop: number
		popLeft: number
		popRight: number
		popWidth: number
	} | null>(null)

	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)
	const activeSelection = useStudioStore((s) => s.activeSelection)
	const marqueeShape = useStudioStore((s) => s.marqueeShape)
	const workspaceMode = useStudioStore((s) => s.workspaceMode)
	const wipeEnabled = useStudioStore((s) => s.wipeEnabled)
	const dockLayout = useStudioStore((s) => s.dockLayout)
	const viewportLayout = useStudioStore((s) => s.viewportLayout)
	const settings = useStudioStore((s) => s.settings)

	const undo = useStudioStore((s) => s.undo)
	const redo = useStudioStore((s) => s.redo)
	const setNewDocOpen = useStudioStore((s) => s.setNewDocOpen)
	const setExportOpen = useStudioStore((s) => s.setExportOpen)
	const setCropDialogOpen = useStudioStore((s) => s.setCropDialogOpen)
	const setPatternDialogOpen = useStudioStore((s) => s.setPatternDialogOpen)
	const setProceduralDialogOpen = useStudioStore((s) => s.setProceduralDialogOpen)
	const canvasWrapMode = useStudioStore((s) => s.canvasWrapMode)
	const setCanvasWrapMode = useStudioStore((s) => s.setCanvasWrapMode)
	const savePatternFromActiveLayer = useStudioStore((s) => s.savePatternFromActiveLayer)
	const savePatternFromSelection = useStudioStore((s) => s.savePatternFromSelection)
	const offsetActiveLayer50 = useStudioStore((s) => s.offsetActiveLayer50)
	const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen)
	const setShortcutsOpen = useStudioStore((s) => s.setShortcutsOpen)
	const initDemo = useStudioStore((s) => s.initDemo)
	const replaceWithDemo = useStudioStore((s) => s.replaceWithDemo)
	const duplicateDocument = useStudioStore((s) => s.duplicateDocument)
	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const setWorkspaceMode = useStudioStore((s) => s.setWorkspaceMode)
	const setInspectorTab = useStudioStore((s) => s.setInspectorTab)
	const setAiAction = useStudioStore((s) => s.setAiAction)
	const setFocusedLayerModule = useStudioStore((s) => s.setFocusedLayerModule)
	const addLayerModule = useStudioStore((s) => s.addLayerModule)
	const setRightPanelOpen = useStudioStore((s) => s.setRightPanelOpen)
	const toggleDockPanel = useStudioStore((s) => s.toggleDockPanel)
	const applyDockWorkspacePreset = useStudioStore((s) => s.applyDockWorkspacePreset)
	const resetDockLayout = useStudioStore((s) => s.resetDockLayout)
	const toggleZenMode = useStudioStore((s) => s.toggleZenMode)
	const toggleSideDocks = useStudioStore((s) => s.toggleSideDocks)
	const setTimelineVisible = useStudioStore((s) => s.setTimelineVisible)
	const arrangeDocuments = useStudioStore((s) => s.arrangeDocuments)
	const openDuplicateDocView = useStudioStore((s) => s.openDuplicateDocView)
	const popOutDocView = useStudioStore((s) => s.popOutDocView)
	const bringAllDetachedWindowsHome = useStudioStore((s) => s.bringAllDetachedWindowsHome)
	const setWipeEnabled = useStudioStore((s) => s.setWipeEnabled)
	const requestFitView = useStudioStore((s) => s.requestFitView)
	const updateSettings = useStudioStore((s) => s.updateSettings)
	const selectAllLayers = useStudioStore((s) => s.selectAllLayers)
	const setActiveSelection = useStudioStore((s) => s.setActiveSelection)
	const setMarqueeShape = useStudioStore((s) => s.setMarqueeShape)
	const fillSelectedRegion = useStudioStore((s) => s.fillSelectedRegion)
	const clearSelectedRegion = useStudioStore((s) => s.clearSelectedRegion)
	const duplicateSelectionToLayer = useStudioStore((s) => s.duplicateSelectionToLayer)
	const cutSelectionToLayer = useStudioStore((s) => s.cutSelectionToLayer)
	const copySelectionToClipboard = useStudioStore((s) => s.copySelectionToClipboard)
	const cutSelectionToClipboard = useStudioStore((s) => s.cutSelectionToClipboard)
	const applySelectionToMask = useStudioStore((s) => s.applySelectionToMask)
	const invertActiveSelection = useStudioStore((s) => s.invertActiveSelection)
	const expandContractActiveSelection = useStudioStore((s) => s.expandContractActiveSelection)
	const refineActiveSelectionEdges = useStudioStore((s) => s.refineActiveSelectionEdges)
	const runMagicObjectRemoval = useStudioStore((s) => s.runMagicObjectRemoval)
	const selectSubjectLocal = useStudioStore((s) => s.selectSubjectLocal)
	const selectionOverlayTint = useStudioStore((s) => s.selectionOverlayTint)
	const setSelectionOverlayTint = useStudioStore((s) => s.setSelectionOverlayTint)
	const rulersVisible = useStudioStore((s) => s.rulersVisible)
	const extrasVisible = useStudioStore((s) => s.extrasVisible)
	const guidesVisible = useStudioStore((s) => s.guidesVisible)
	const floatingSelectionPillVisible = useStudioStore((s) => s.floatingSelectionPillVisible)
	const viewportDisplayQuality = useStudioStore((s) => s.viewportDisplayQuality)
	const pixelGridVisible = useStudioStore((s) => s.pixelGridVisible)
	const outlineView = useStudioStore((s) => s.outlineView)
	const pixelPreview = useStudioStore((s) => s.pixelPreview)
	const printPreviewMode = useStudioStore((s) => s.printPreviewMode)
	const togglePrintPreviewMode = useStudioStore((s) => s.togglePrintPreviewMode)
	const flatplanViewOpen = useStudioStore((s) => s.flatplanViewOpen)
	const toggleFlatplanView = useStudioStore((s) => s.toggleFlatplanView)
	const toggleFlatplanOverlay = useStudioStore((s) => s.toggleFlatplanOverlay)
	const createStoryFrame = useStudioStore((s) => s.createStoryFrame)
	const createPictureFrame = useStudioStore((s) => s.createPictureFrame)
	const createEditorialTableLayer = useStudioStore((s) => s.createEditorialTableLayer)
	const setDataMergePanelOpen = useStudioStore((s) => s.setDataMergePanelOpen)
	const makeCompoundPath = useStudioStore((s) => s.makeCompoundPath)
	const releaseCompoundPath = useStudioStore((s) => s.releaseCompoundPath)
	const makeVectorClippingMask = useStudioStore((s) => s.makeVectorClippingMask)
	const releaseVectorClippingMask = useStudioStore((s) => s.releaseVectorClippingMask)
	const expandCompoundShape = useStudioStore((s) => s.expandCompoundShape)
	const addVectorMask = useStudioStore((s) => s.addVectorMask)
	const removeLayerVectorMask = useStudioStore((s) => s.removeLayerVectorMask)
	const cleanupDocumentVectorPaths = useStudioStore((s) => s.cleanupDocumentVectorPaths)
	const toggleWidthTool = useStudioStore((s) => s.toggleWidthTool)
	const setOffsetPathDialogOpen = useStudioStore((s) => s.setOffsetPathDialogOpen)
	const setRecolorDialogOpen = useStudioStore((s) => s.setRecolorDialogOpen)
	const outlineLayerStroke = useStudioStore((s) => s.outlineLayerStroke)
	const expandLayerAppearance = useStudioStore((s) => s.expandLayerAppearance)
	const toggleVectorMeshMode = useStudioStore((s) => s.toggleVectorMeshMode)
	const toggleLivePaintActive = useStudioStore((s) => s.toggleLivePaintActive)
	const makeVectorBlend = useStudioStore((s) => s.makeVectorBlend)
	const expandVectorBlend = useStudioStore((s) => s.expandVectorBlend)
	const makeVectorIntertwine = useStudioStore((s) => s.makeVectorIntertwine)
	const releaseVectorIntertwine = useStudioStore((s) => s.releaseVectorIntertwine)
	const setImageTracePanelOpen = useStudioStore((s) => s.setImageTracePanelOpen)
	const setSymbolsPanelOpen = useStudioStore((s) => s.setSymbolsPanelOpen)
	const createTextLayerOutlines = useStudioStore((s) => s.createTextLayerOutlines)
	const attachSelectedShapeAsTextPath = useStudioStore((s) => s.attachSelectedShapeAsTextPath)
	const saveLayerAsSymbol = useStudioStore((s) => s.saveLayerAsSymbol)
	const addArtboard = useStudioStore((s) => s.addArtboard)
	const togglePerspectiveGrid = useStudioStore((s) => s.togglePerspectiveGrid)
	const projectSelectedToPerspectivePlane = useStudioStore(
		(s) => s.projectSelectedToPerspectivePlane
	)
	const setGraphDataPanelOpen = useStudioStore((s) => s.setGraphDataPanelOpen)
	const setTransformEachDialogOpen = useStudioStore((s) => s.setTransformEachDialogOpen)
	const snapEnabled = useStudioStore((s) => s.snapEnabled)
	const toggleRulers = useStudioStore((s) => s.toggleRulers)
	const toggleExtras = useStudioStore((s) => s.toggleExtras)
	const toggleGuides = useStudioStore((s) => s.toggleGuides)
	const toggleFloatingSelectionPill = useStudioStore((s) => s.toggleFloatingSelectionPill)
	const setViewportDisplayQuality = useStudioStore((s) => s.setViewportDisplayQuality)
	const togglePixelGrid = useStudioStore((s) => s.togglePixelGrid)
	const toggleOutlineView = useStudioStore((s) => s.toggleOutlineView)
	const togglePixelPreview = useStudioStore((s) => s.togglePixelPreview)
	const setSnapEnabled = useStudioStore((s) => s.setSnapEnabled)
	const flipLayers = useStudioStore((s) => s.flipLayers)
	const centerLayers = useStudioStore((s) => s.centerLayers)
	const fitLayerToCanvas = useStudioStore((s) => s.fitLayerToCanvas)
	const trimCropToVisible = useStudioStore((s) => s.trimCropToVisible)
	const flattenVisibleLayers = useStudioStore((s) => s.flattenVisibleLayers)
	const stampVisibleLayer = useStudioStore((s) => s.stampVisibleLayer)
	const clearGuides = useStudioStore((s) => s.clearGuides)
	const addBlankPaintLayer = useStudioStore((s) => s.addBlankPaintLayer)
	const addAiGuideLayer = useStudioStore((s) => s.addAiGuideLayer)
	const addTextLayer = useStudioStore((s) => s.addTextLayer)
	const duplicateLayers = useStudioStore((s) => s.duplicateLayers)
	const copiedLayers = useStudioStore((s) => s.copiedLayers)
	const copySelectedLayers = useStudioStore((s) => s.copySelectedLayers)
	const cutSelectedLayers = useStudioStore((s) => s.cutSelectedLayers)
	const pasteCopiedLayers = useStudioStore((s) => s.pasteCopiedLayers)
	const deleteLayers = useStudioStore((s) => s.deleteLayers)
	const groupSelectedLayers = useStudioStore((s) => s.groupSelectedLayers)
	const ungroupLayers = useStudioStore((s) => s.ungroupLayers)
	const ungroupSelectedTarget = useStudioStore((s) => s.ungroupSelectedTarget)
	const selectedVectorTargets = useStudioStore((s) => s.selectedVectorTargets)
	const rasterizeLayer = useStudioStore((s) => s.rasterizeLayer)
	const mergeLayerDown = useStudioStore((s) => s.mergeLayerDown)
	const mergeSelectedLayers = useStudioStore((s) => s.mergeSelectedLayers)
	const invertLayerMask = useStudioStore((s) => s.invertLayerMask)
	const clearLayerMask = useStudioStore((s) => s.clearLayerMask)
	const addLayerMask = useStudioStore((s) => s.addLayerMask)
	const toggleLayerMaskDisabled = useStudioStore((s) => s.toggleLayerMaskDisabled)
	const applyLayerMask = useStudioStore((s) => s.applyLayerMask)
	const loadMaskAsSelection = useStudioStore((s) => s.loadMaskAsSelection)
	const maskRubylithOverlay = useStudioStore((s) => s.maskRubylithOverlay)
	const toggleMaskRubylithOverlay = useStudioStore((s) => s.toggleMaskRubylithOverlay)
	const toggleLayerClip = useStudioStore((s) => s.toggleLayerClip)
	const toggleLayerAlphaLock = useStudioStore((s) => s.toggleLayerAlphaLock)
	const resetPostFx = useStudioStore((s) => s.resetPostFx)
	const updateLayerEffects = useStudioStore((s) => s.updateLayerEffects)
	const showToast = useStudioStore((s) => s.showToast)

	const shootFolderName = useShootStore((s) => s.folderName)
	const shootViewMode = useShootStore((s) => s.viewMode)
	const setShootViewMode = useShootStore((s) => s.setViewMode)
	const openFolderWithPicker = useShootStore((s) => s.openFolderWithPicker)

	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)
	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedIdx = selectedLayer
		? activeDoc.layers.findIndex((l) => l.id === selectedLayer.id)
		: -1
	const canUndo = activeDoc.historyIndex > 0
	const canRedo = activeDoc.historyIndex < activeDoc.history.length - 1
	const hasSelection = Boolean(activeSelection)
	const hasLayer = Boolean(selectedLayer)
	const hasGuides = (activeDoc.guides?.length ?? 0) > 0

	const [systemIsDark, setSystemIsDark] = useState(() =>
		typeof window !== 'undefined' && typeof window.matchMedia === 'function'
			? window.matchMedia('(prefers-color-scheme: dark)').matches
			: false
	)
	useEffect(() => {
		if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
		const mq = window.matchMedia('(prefers-color-scheme: dark)')
		const onChange = (e: MediaQueryListEvent) => setSystemIsDark(e.matches)
		setSystemIsDark(mq.matches)
		mq.addEventListener('change', onChange)
		return () => mq.removeEventListener('change', onChange)
	}, [])

	const isEffectiveDark =
		settings.colorScheme === 'dark' || (settings.colorScheme === 'system' && systemIsDark)

	const closeAll = useCallback(() => {
		setOpenSubmenu(null)
		setOpenMenu(null)
	}, [])

	// Sync React openMenu state with native top-layer [popover] + fallback positioning
	useEffect(() => {
		for (const id of MENU_ORDER) {
			const pop = popoverRefs.current[id]
			const trigger = triggerRefs.current[id]
			if (!pop) continue
			const shouldOpen = openMenu === id
			let isPopOpen = false
			try {
				isPopOpen = pop.matches(':popover-open')
			} catch {
				isPopOpen = pop.dataset.popoverOpen === 'true'
			}
			if (shouldOpen && !isPopOpen) {
				if (trigger && typeof CSS !== 'undefined' && !CSS.supports('position-area', 'block-end')) {
					const r = trigger.getBoundingClientRect()
					pop.style.top = `${Math.round(r.bottom + 2)}px`
					pop.style.left = `${Math.max(4, Math.min(window.innerWidth - 236, Math.round(r.left)))}px`
				}
				try {
					if (typeof pop.showPopover === 'function') pop.showPopover()
					else {
						pop.style.display = 'block'
						pop.dataset.popoverOpen = 'true'
					}
				} catch {
					// Ignore if disconnected
				}
			} else if (!shouldOpen && isPopOpen) {
				try {
					if (typeof pop.hidePopover === 'function') pop.hidePopover()
					else {
						pop.style.display = 'none'
						delete pop.dataset.popoverOpen
					}
				} catch {
					// Ignore
				}
			}
		}
	}, [openMenu])

	// Dismiss on outside pointerdown, Escape, or window blur (app-switch guard)
	useEffect(() => {
		if (!openMenu) return
		const onPointerDown = (e: PointerEvent) => {
			const target = e.target as Node | null
			if (target && barRef.current?.contains(target)) return
			closeAll()
		}
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.preventDefault()
				e.stopPropagation()
				const returnTo = triggerRefs.current[openMenu]
				closeAll()
				returnTo?.focus({ preventScroll: true })
			}
		}
		const onWindowBlur = () => closeAll()
		window.addEventListener('pointerdown', onPointerDown, true)
		window.addEventListener('keydown', onKeyDown, true)
		window.addEventListener('blur', onWindowBlur)
		return () => {
			window.removeEventListener('pointerdown', onPointerDown, true)
			window.removeEventListener('keydown', onKeyDown, true)
			window.removeEventListener('blur', onWindowBlur)
		}
	}, [openMenu, closeAll])

	const getMenuItemButtons = (id: MenuId): HTMLButtonElement[] => {
		const pop = popoverRefs.current[id]
		if (!pop) return []
		return Array.from(pop.querySelectorAll<HTMLButtonElement>('button')).filter(
			(btn) => !btn.disabled && btn.getAttribute('aria-disabled') !== 'true'
		)
	}

	const focusMenuItem = (id: MenuId, position: 'first' | 'last') => {
		window.requestAnimationFrame(() => {
			const items = getMenuItemButtons(id)
			if (items.length === 0) return
			const target = position === 'first' ? items[0] : items[items.length - 1]
			target?.focus({ preventScroll: true })
		})
	}

	const moveToTrigger = (from: MenuId, delta: -1 | 1, keepOpen: boolean) => {
		const idx = MENU_ORDER.indexOf(from)
		const next = MENU_ORDER[(idx + delta + MENU_ORDER.length) % MENU_ORDER.length]!
		setActiveTrigger(next)
		if (keepOpen) setOpenMenu(next)
		triggerRefs.current[next]?.focus({ preventScroll: true })
	}

	const openLayerFilterModule = (mod: LayerModuleId) => {
		if (selectedLayer) addLayerModule(selectedLayer.id, mod)
		setFocusedLayerModule(mod)
		setInspectorTab('layer')
		setRightPanelOpen(true)
	}

	const applyGpuFilterFromMenu = (filterId: LayerFilterId) => {
		const st = useStudioStore.getState()
		const target = selectedLayer ?? activeDoc.layers[activeDoc.layers.length - 1]
		if (!target) return
		st.addLayerFilter(target.id, filterId)
		st.activateDockPanel('layer')
		st.setActiveOpCard('filters')
	}

	const triggerShootFolder = () => {
		if (isDirectoryPickerSupported()) {
			void openFolderWithPicker()
		} else {
			onFallbackFolderPick()
		}
	}

	const handleResetWorkspace = async () => {
		const action = await requestStudioConfirm({
			title: t('resetWorkspace'),
			message: t('resetWorkspaceMessage'),
			confirmId: 'discard',
			confirmLabel: t('resetWorkspace'),
			confirmTone: 'danger',
			cancelLabel: t('cancel')
		})
		if (action !== 'discard') return
		await Promise.all([clearWorkspaceRecord(), clearAutosave()])
		await replaceWithDemo('blank')
		showToast(t('workspaceResetDone'), 'info')
	}

	const filterCatLabels: Record<string, string> = {
		blur: t('filterCatBlur'),
		sharpen: t('filterCatSharpen'),
		distort: t('filterCatDistort'),
		stylize: t('filterCatStylize'),
		film: t('filterCatFilm'),
		'geometry-3d': t('filterCat3d')
	}

	const menus: MenuDefinition[] = [
		{
			id: 'file',
			label: t('fileMenu'),
			items: [
				{ kind: 'item', id: 'new', label: t('newProject'), onSelect: () => setNewDocOpen(true) },
				{
					kind: 'item',
					id: 'project-library',
					label: t('menuProjectLibrary'),
					shortcut: 'Ctrl+Shift+L',
					onSelect: () => useStudioStore.getState().setProjectLibraryOpen(true)
				},
				{ kind: 'item', id: 'open', label: t('openFile'), onSelect: onOpenFile },
				{
					kind: 'item',
					id: 'import-brushes',
					label: t('importBrushes'),
					onSelect: onImportBrushes
				},
				{
					kind: 'item',
					id: 'shoot',
					label: t('openShootFolder'),
					onSelect: triggerShootFolder
				},
				{ kind: 'separator', id: 'f-sep-1' },
				{
					kind: 'item',
					id: 'save',
					label: t('saveProject'),
					shortcut: 'Ctrl+S',
					onSelect: () => onSave(false)
				},
				{
					kind: 'item',
					id: 'save-as',
					label: t('saveAs'),
					shortcut: 'Ctrl+Shift+S',
					onSelect: () => onSave(true)
				},
				{
					kind: 'item',
					id: 'export',
					label: t('exportProject'),
					shortcut: 'Ctrl+Shift+E',
					onSelect: () => setExportOpen(true)
				},
				{
					kind: 'item',
					id: 'quick-export',
					label: t('quickExport'),
					shortcut: 'Ctrl+Alt+E',
					onSelect: () => {
						const stNow = useStudioStore.getState()
						const docNow = getActiveDocument(stNow)
						void executeQuickExport(docNow, getActiveCompositor(), {
							selectedLayerIds: normalizeSelectedIds(
								docNow.layers.map((l) => l.id),
								stNow.selectedLayerIds,
								docNow.selectedLayerId
							),
							selection: stNow.activeSelection
						})
							.then((res) => {
								if (res.saved) {
									stNow.setStatusMessage(res.summary)
									showToast(res.summary, 'success')
								}
							})
							.catch((err) => {
								showToast(formatRuntimeError(err, 'Quick Export failed'), 'error')
							})
					}
				},
				{ kind: 'separator', id: 'f-sep-samples' },
				{
					kind: 'submenu',
					id: 'file-sub-samples',
					label: t('sampleProjects'),
					items: [
						{
							kind: 'item',
							id: 'demo-mug',
							label: t('loadMugDemo'),
							onSelect: () => void initDemo('mug')
						},
						{
							kind: 'item',
							id: 'demo-sol',
							label: t('loadSolDemo'),
							onSelect: () => void initDemo('sol')
						},
						{
							kind: 'item',
							id: 'demo-neon',
							label: t('loadNeonDemo'),
							onSelect: () => void initDemo('neon')
						},
						{
							kind: 'item',
							id: 'demo-sticker',
							label: t('loadStickerDemo'),
							onSelect: () => void initDemo('sticker')
						},
						{
							kind: 'item',
							id: 'demo-zine',
							label: t('loadZineDemo'),
							onSelect: () => void initDemo('zine')
						}
					]
				},
				{ kind: 'separator', id: 'f-sep-2' },
				{
					kind: 'item',
					id: 'reset-ws',
					label: t('resetWorkspace'),
					danger: true,
					onSelect: () => void handleResetWorkspace()
				}
			]
		},
		{
			id: 'edit',
			label: t('editMenu'),
			items: [
				{
					kind: 'item',
					id: 'undo',
					label: t('undo'),
					shortcut: 'Ctrl+Z',
					disabled: !canUndo,
					onSelect: undo
				},
				{
					kind: 'item',
					id: 'redo',
					label: t('redo'),
					shortcut: 'Ctrl+Shift+Z',
					disabled: !canRedo,
					onSelect: redo
				},
				{ kind: 'separator', id: 'e-sep-1' },
				{
					kind: 'item',
					id: 'copy-layer',
					label: hasSelection ? t('copySelection') : t('copyLayer'),
					shortcut: 'Ctrl+C',
					disabled: selectedIds.length === 0,
					onSelect: () => {
						if (hasSelection) void copySelectionToClipboard()
						else copySelectedLayers(selectedIds)
					}
				},
				{
					kind: 'item',
					id: 'cut-layer',
					label: hasSelection ? t('cutSelection') : t('cutLayer'),
					shortcut: 'Ctrl+X',
					disabled: selectedIds.length === 0,
					onSelect: () => {
						if (hasSelection) void cutSelectionToClipboard()
						else cutSelectedLayers(selectedIds)
					}
				},
				{
					kind: 'item',
					id: 'paste-layer',
					label: t('pasteLayer'),
					shortcut: 'Ctrl+V',
					disabled: !copiedLayers && !(openMenu === 'edit' && readLayerClipboardFromStorage()),
					onSelect: () => pasteCopiedLayers()
				},
				{
					kind: 'item',
					id: 'copy-merged',
					label: t('copyMergedPng'),
					shortcut: 'Ctrl+Shift+C',
					onSelect: () => {
						const comp = getActiveCompositor()
						if (!comp) return
						if (hasSelection) {
							void comp.exportCanvasDataUrl(activeDoc, true).then((compUrl) => {
								void copySelectionToClipboard({ merged: true, compositorDataUrl: compUrl })
							})
							return
						}
						void copyImagePromiseToClipboard(
							comp.exportCompositedBlob(activeDoc, 'image/png', 0.92, true),
							'image/png'
						).then((ok) => {
							if (ok) showToast(t('copiedToClipboard'), 'success')
						})
					}
				},
				{
					kind: 'item',
					id: 'fill-sel',
					label: t('fillSelection'),
					shortcut: 'Alt+Del',
					disabled: !hasSelection,
					onSelect: () => void fillSelectedRegion()
				},
				{
					kind: 'item',
					id: 'content-aware-fill',
					label: tr('Content-Aware Fill…'),
					shortcut: 'Shift+Bksp',
					disabled: !hasSelection,
					onSelect: () => useStudioStore.getState().setContentAwareFillDialogOpen(true)
				},
				{
					kind: 'item',
					id: 'clear-sel',
					label: t('clearSelection'),
					shortcut: 'Del',
					disabled: !hasSelection,
					onSelect: () => void clearSelectedRegion()
				},
				{ kind: 'separator', id: 'e-sep-2' },
				{
					kind: 'item',
					id: 'flip-h',
					label: t('flipH'),
					disabled: selectedIds.length === 0,
					onSelect: () => flipLayers(selectedIds, 'h')
				},
				{
					kind: 'item',
					id: 'flip-v',
					label: t('flipV'),
					disabled: selectedIds.length === 0,
					onSelect: () => flipLayers(selectedIds, 'v')
				},
				{
					kind: 'item',
					id: 'center-layer',
					label: t('centerLayer'),
					disabled: selectedIds.length === 0,
					onSelect: () => centerLayers(selectedIds)
				},
				{
					kind: 'item',
					id: 'fit-layer',
					label: t('fitLayer'),
					disabled: !selectedLayer,
					onSelect: () => {
						if (selectedLayer) fitLayerToCanvas(selectedLayer.id)
					}
				},
				{ kind: 'separator', id: 'e-sep-3' },
				{
					kind: 'item',
					id: 'procedural',
					label: `${t('proceduralStudioTitle')}…`,
					onSelect: () => setProceduralDialogOpen(true)
				},
				{
					kind: 'item',
					id: 'pattern',
					label: `${t('patternMakerTitle')}…`,
					onSelect: () => setPatternDialogOpen(true)
				},
				{
					kind: 'item',
					id: 'define-pat-layer',
					label: t('definePatternFromLayer'),
					disabled: !hasLayer,
					onSelect: () => void savePatternFromActiveLayer()
				},
				{
					kind: 'item',
					id: 'define-pat-sel',
					label: t('definePatternFromSelection'),
					disabled: !hasLayer || !hasSelection,
					onSelect: () => void savePatternFromSelection()
				},
				{ kind: 'separator', id: 'e-sep-4' },
				{
					kind: 'item',
					id: 'settings',
					label: `${t('settings')}…`,
					shortcut: 'Ctrl+K',
					onSelect: () => setSettingsOpen(true)
				}
			]
		},
		{
			id: 'image',
			label: t('imageMenu'),
			items: [
				{
					kind: 'item',
					id: 'crop-tool',
					label: t('cropTab'),
					shortcut: 'C',
					onSelect: () => setActiveTool('crop')
				},
				{
					kind: 'item',
					id: 'crop-resize',
					label: `${t('cropResizeTitle')}…`,
					shortcut: 'Ctrl+Alt+C',
					onSelect: () => setCropDialogOpen(true)
				},
				{
					kind: 'item',
					id: 'trim-visible',
					label: t('trimToLayers'),
					disabled: activeDoc.layers.length === 0,
					onSelect: () => {
						setActiveTool('crop')
						trimCropToVisible()
					}
				},
				{ kind: 'separator', id: 'i-sep-1' },
				{
					kind: 'item',
					id: 'flatten',
					label: t('flattenVisible'),
					disabled: activeDoc.layers.length === 0,
					onSelect: () => {
						const comp = getActiveCompositor()
						if (!comp) return
						void comp.exportCanvasDataUrl(activeDoc, true).then((url) => {
							flattenVisibleLayers(url)
							showToast(t('flattenVisible'), 'success')
						})
					}
				},
				{
					kind: 'item',
					id: 'stamp',
					label: t('stampVisible'),
					shortcut: 'Ctrl+Alt+Shift+E',
					disabled: activeDoc.layers.length === 0,
					onSelect: () => {
						const comp = getActiveCompositor()
						if (!comp) return
						void comp.exportCanvasDataUrl(activeDoc, true).then((url) => {
							stampVisibleLayer(url)
							showToast(t('stampVisible'), 'success')
						})
					}
				},
				{ kind: 'separator', id: 'i-sep-2' },
				{
					kind: 'item',
					id: 'dup-doc',
					label: t('tabDuplicate'),
					onSelect: () => duplicateDocument(activeDoc.id)
				},
				{
					kind: 'item',
					id: 'clear-guides',
					label: t('clearGuides'),
					disabled: !hasGuides,
					onSelect: clearGuides
				},
				{ kind: 'separator', id: 'i-sep-3' },
				{
					kind: 'item',
					id: 'offset-50',
					label: t('offset50Label'),
					disabled: !hasLayer,
					onSelect: () => void offsetActiveLayer50()
				}
			]
		},
		{
			id: 'layer',
			label: t('layerMenu'),
			items: [
				{
					kind: 'item',
					id: 'new-paint',
					label: t('newPaintLayer'),
					shortcut: 'Ctrl+Shift+N',
					onSelect: () => addBlankPaintLayer()
				},
				{
					kind: 'item',
					id: 'new-gray-db',
					label: tr('New 50% Gray Dodge & Burn Layer'),
					onSelect: () => {
						const st = useStudioStore.getState()
						const doc = getActiveDocument(st)
						const gray = buildNeutralGrayRgba(doc.width, doc.height)
						const canvas = document.createElement('canvas')
						canvas.width = doc.width
						canvas.height = doc.height
						const view = new Uint8ClampedArray(
							gray.buffer as ArrayBuffer,
							gray.byteOffset,
							gray.byteLength
						)
						canvas.getContext('2d')!.putImageData(new ImageData(view, doc.width, doc.height), 0, 0)
						const url = canvas.toDataURL('image/png')
						const id = makeId('layer')
						st.replaceDocument({
							...doc,
							layers: [
								...doc.layers,
								{
									id,
									name: nextNumberedLayerName(doc.layers, 'Dodge & Burn (50% Gray)'),
									kind: 'raster',
									visible: true,
									locked: false,
									opacity: 1,
									blendMode: 'soft-light',
									x: 0,
									y: 0,
									width: doc.width,
									height: doc.height,
									scaleX: 1,
									scaleY: 1,
									rotation: 0,
									zDepth: 0.45,
									srcDataUrl: url,
									maskInverted: false,
									maskFeather: 0,
									adjustments: { ...DEFAULT_ADJUSTMENTS },
									perception: {}
								}
							],
							selectedLayerId: id,
							modifiedAt: Date.now()
						})
						getActiveCompositor()?.commitLayerSource(id, url, canvas)
						showToast(tr('50% Gray Dodge & Burn layer added'), 'success')
					}
				},
				{
					kind: 'item',
					id: 'frequency-separation',
					label: tr('Frequency Separation…'),
					disabled: activeDoc.layers.length === 0,
					onSelect: () => useStudioStore.getState().setFrequencySeparationDialogOpen(true)
				},
				{
					kind: 'submenu',
					id: 'new-adjustment-sub',
					label: t('menuNewAdjustmentLayer'),
					items: ADJUSTMENT_LAYER_PRESETS.map((preset) => ({
						kind: 'item' as const,
						id: `new-adj-${preset.id}`,
						label: t(preset.i18nKey),
						onSelect: () => {
							const st = useStudioStore.getState()
							st.addAdjustmentLayer({
								name: t(preset.i18nKey),
								adjustments: preset.adjustments
							})
							st.setInspectorTab('layer')
							st.setRightPanelOpen(true)
						}
					}))
				},
				{
					kind: 'item',
					id: 'new-ai-guide',
					label: t('addAiGuide'),
					onSelect: () => {
						addAiGuideLayer()
						setActiveTool('paint')
					}
				},
				{
					kind: 'item',
					id: 'new-text',
					label: t('addText'),
					onSelect: () => addTextLayer('IMAGELAB')
				},
				{
					kind: 'item',
					id: 'new-story-frame',
					label: t('menuNewStoryFrame'),
					onSelect: () => createStoryFrame()
				},
				{
					kind: 'item',
					id: 'new-picture-frame',
					label: t('menuNewPictureFrame'),
					onSelect: () => createPictureFrame()
				},
				{
					kind: 'item',
					id: 'new-editorial-table',
					label: t('menuNewTable'),
					onSelect: () => createEditorialTableLayer()
				},
				{
					kind: 'item',
					id: 'new-procedural',
					label: `${t('proceduralStudioTitle')}…`,
					onSelect: () => setProceduralDialogOpen(true)
				},
				{
					kind: 'item',
					id: 'new-pattern',
					label: `${t('insertPatternLayer')}…`,
					onSelect: () => setPatternDialogOpen(true)
				},
				{
					kind: 'item',
					id: 'dup-layer',
					label: t('duplicate'),
					shortcut: 'Ctrl+D',
					disabled: selectedIds.length === 0,
					onSelect: () => duplicateLayers(selectedIds)
				},
				{
					kind: 'item',
					id: 'del-layer',
					label: t('delete'),
					shortcut: 'Del',
					disabled: selectedIds.length === 0,
					danger: true,
					onSelect: () => deleteLayers(selectedIds)
				},
				{ kind: 'separator', id: 'l-sep-1' },
				{
					kind: 'item',
					id: 'group',
					label: t('groupSelected'),
					shortcut: 'Ctrl+G',
					disabled: selectedIds.length === 0,
					onSelect: groupSelectedLayers
				},
				{
					kind: 'item',
					id: 'ungroup',
					label: t('ungroup'),
					shortcut: 'Ctrl+Shift+G',
					disabled:
						!selectedLayer?.groupId &&
						!(selectedLayer?.vectorScene && !selectedLayer.shapeSpec) &&
						selectedVectorTargets.length === 0,
					onSelect: () => {
						if (!ungroupSelectedTarget() && selectedLayer?.groupId) {
							ungroupLayers(selectedLayer.groupId)
						}
					}
				},
				{
					kind: 'item',
					id: 'rasterize',
					label: t('rasterizeLayer'),
					disabled: !selectedLayer || selectedLayer.kind === 'raster' || selectedLayer.locked,
					onSelect: () => {
						if (selectedLayer) void rasterizeLayer(selectedLayer.id, true)
					}
				},
				{
					kind: 'item',
					id: 'merge-down',
					label: selectedIds.length > 1 ? t('mergeSelected') : t('mergeDown'),
					shortcut: 'Ctrl+E',
					disabled: selectedIds.length > 1 ? false : !selectedLayer || selectedIdx <= 0,
					onSelect: () => {
						if (selectedIds.length > 1) void mergeSelectedLayers(selectedIds)
						else if (selectedLayer) void mergeLayerDown(selectedLayer.id)
					}
				},
				{ kind: 'separator', id: 'l-sep-2' },
				{
					kind: 'item',
					id: 'clip-below',
					label: selectedLayer?.clippedToBelow ? t('unclipLayer') : t('clipToBelow'),
					shortcut: 'Ctrl+Alt+G',
					disabled: !selectedLayer || selectedIdx <= 0,
					checked: Boolean(selectedLayer?.clippedToBelow),
					onSelect: () => {
						if (selectedLayer) toggleLayerClip(selectedLayer.id)
					}
				},
				{
					kind: 'item',
					id: 'alpha-lock',
					label: t('alphaLock'),
					disabled: !hasLayer,
					checked: Boolean(selectedLayer?.alphaLock),
					onSelect: () => {
						if (selectedLayer) toggleLayerAlphaLock(selectedLayer.id)
					}
				},
				{ kind: 'separator', id: 'l-sep-mask' },
				{
					kind: 'item',
					id: 'add-mask-reveal',
					label: t('addLayerMask'),
					disabled: !hasLayer,
					onSelect: () => {
						if (selectedLayer) {
							addLayerMask(selectedLayer.id, activeSelection ? 'selection' : 'reveal')
						}
					}
				},
				{
					kind: 'item',
					id: 'add-mask-hide',
					label: t('addMaskHideAll'),
					disabled: !hasLayer,
					onSelect: () => {
						if (selectedLayer) addLayerMask(selectedLayer.id, 'hide')
					}
				},
				{
					kind: 'item',
					id: 'toggle-mask-disabled',
					label: selectedLayer?.maskDisabled ? t('enableMask') : t('disableMask'),
					disabled: !selectedLayer?.maskDataUrl,
					onSelect: () => {
						if (selectedLayer) toggleLayerMaskDisabled(selectedLayer.id)
					}
				},
				{
					kind: 'item',
					id: 'apply-mask',
					label: t('applyMask'),
					disabled:
						!selectedLayer?.maskDataUrl ||
						selectedLayer.maskMode === 'ai-edit' ||
						Boolean(selectedLayer.maskDisabled),
					onSelect: () => {
						if (selectedLayer) void applyLayerMask(selectedLayer.id)
					}
				},
				{
					kind: 'item',
					id: 'load-mask-sel',
					label: t('loadMaskSelection'),
					disabled: !selectedLayer?.maskDataUrl,
					onSelect: () => {
						if (selectedLayer) void loadMaskAsSelection(selectedLayer.id)
					}
				},
				{
					kind: 'item',
					id: 'rubylith-mask',
					label: t('rubylithOverlay'),
					shortcut: 'Q',
					disabled: !selectedLayer?.maskDataUrl,
					checked: maskRubylithOverlay && Boolean(selectedLayer?.maskDataUrl),
					onSelect: toggleMaskRubylithOverlay
				},
				{
					kind: 'item',
					id: 'invert-mask',
					label: t('invertMask'),
					shortcut: 'Ctrl+I',
					disabled: !selectedLayer?.maskDataUrl,
					onSelect: () => {
						if (selectedLayer) invertLayerMask(selectedLayer.id)
					}
				},
				{ kind: 'separator', id: 'l-sep-vector-phase2' },
				{
					kind: 'item',
					id: 'make-compound-path',
					label: 'Compound Path',
					shortcut: 'Ctrl+8',
					disabled: selectedIds.length < 2,
					onSelect: () => makeCompoundPath(selectedIds)
				},
				{
					kind: 'item',
					id: 'release-compound-path',
					label: 'Release Compound Path',
					shortcut: 'Alt+Shift+Ctrl+8',
					disabled: !(
						selectedLayer?.shapeSpec?.path && selectedLayer.shapeSpec.path.subPaths.length >= 2
					),
					onSelect: () => {
						if (selectedLayer) releaseCompoundPath(selectedLayer.id)
					}
				},
				{
					kind: 'item',
					id: 'make-vector-clip',
					label: 'Vector Clipping Mask',
					shortcut: 'Ctrl+7',
					disabled: selectedIds.length < 2,
					onSelect: () => makeVectorClippingMask(selectedIds)
				},
				{
					kind: 'item',
					id: 'release-vector-clip',
					label: 'Release Clipping Mask',
					shortcut: 'Alt+Ctrl+7',
					disabled: !selectedLayer?.vectorScene?.root.isClippingGroup,
					onSelect: () => {
						if (selectedLayer) releaseVectorClippingMask(selectedLayer.id)
					}
				},
				{
					kind: 'item',
					id: 'expand-compound-shape',
					label: 'Expand Compound Shape',
					disabled: !selectedLayer?.vectorScene?.root.compoundOp,
					onSelect: () => {
						if (selectedLayer) expandCompoundShape(selectedLayer.id)
					}
				},
				{
					kind: 'item',
					id: 'add-vector-mask',
					label: selectedLayer?.vectorMask ? 'Remove Vector Mask' : 'Add Vector Mask (Circle)',
					disabled: !hasLayer,
					onSelect: () => {
						if (!selectedLayer) return
						if (selectedLayer.vectorMask) removeLayerVectorMask(selectedLayer.id)
						else addVectorMask(selectedLayer.id, 'circle')
					}
				},
				{
					kind: 'item',
					id: 'width-tool',
					label: 'Variable-Width Stroke Tool',
					shortcut: 'Shift+W',
					disabled: !selectedLayer?.shapeSpec && !selectedLayer?.vectorScene,
					onSelect: () => toggleWidthTool()
				},
				{
					kind: 'item',
					id: 'offset-path',
					label: 'Offset Path…',
					disabled: !selectedLayer?.shapeSpec && !selectedLayer?.vectorScene,
					onSelect: () => setOffsetPathDialogOpen(true)
				},
				{
					kind: 'item',
					id: 'outline-stroke',
					label: 'Outline Stroke',
					disabled: !selectedLayer?.shapeSpec && !selectedLayer?.vectorScene,
					onSelect: () => {
						if (selectedLayer) outlineLayerStroke(selectedLayer.id)
					}
				},
				{
					kind: 'item',
					id: 'expand-appearance',
					label: 'Expand Appearance',
					disabled: !selectedLayer?.shapeSpec && !selectedLayer?.vectorScene,
					onSelect: () => {
						if (selectedLayer) expandLayerAppearance(selectedLayer.id)
					}
				},
				{
					kind: 'item',
					id: 'recolor-artwork',
					label: 'Recolor Artwork…',
					onSelect: () => setRecolorDialogOpen(true)
				},
				{
					kind: 'item',
					id: 'gradient-mesh',
					label: 'Gradient Mesh Tool',
					disabled: !selectedLayer?.shapeSpec && !selectedLayer?.vectorScene,
					onSelect: () => toggleVectorMeshMode()
				},
				{
					kind: 'item',
					id: 'make-blend',
					label: selectedLayer?.vectorScene?.root.blendSpec ? 'Expand Blend' : 'Make Blend',
					disabled: !hasLayer,
					onSelect: () => {
						if (selectedLayer?.vectorScene?.root.blendSpec) {
							expandVectorBlend(selectedLayer.id)
						} else {
							makeVectorBlend()
						}
					}
				},
				{
					kind: 'item',
					id: 'live-paint',
					label: 'Live Paint Bucket',
					shortcut: 'Shift+K',
					onSelect: () => toggleLivePaintActive()
				},
				{
					kind: 'item',
					id: 'intertwine-weave',
					label: selectedLayer?.vectorScene?.root.intertwine?.enabled
						? 'Release Intertwine'
						: 'Intertwine (Auto-Weave)',
					disabled: !hasLayer,
					onSelect: () => {
						if (selectedLayer?.vectorScene?.root.intertwine?.enabled) {
							releaseVectorIntertwine(selectedLayer.id)
						} else {
							makeVectorIntertwine()
						}
					}
				},
				{
					kind: 'item',
					id: 'image-trace-panel',
					label: 'Image Trace (Vectorize)…',
					onSelect: () => setImageTracePanelOpen(true)
				},
				{
					kind: 'item',
					id: 'create-text-outlines',
					label: 'Create Outlines (Text → Curves)',
					shortcut: 'Ctrl+Shift+O',
					disabled: selectedLayer?.kind !== 'text',
					onSelect: () => void createTextLayerOutlines()
				},
				{
					kind: 'item',
					id: 'type-on-path',
					label: 'Type on a Path',
					disabled: !hasLayer,
					onSelect: () => {
						attachSelectedShapeAsTextPath()
					}
				},
				{
					kind: 'item',
					id: 'save-as-symbol',
					label: 'Save Selection as Symbol',
					disabled: !hasLayer,
					onSelect: () => {
						saveLayerAsSymbol()
						setSymbolsPanelOpen(true)
					}
				},
				{
					kind: 'item',
					id: 'symbols-library',
					label: 'Symbols Library…',
					shortcut: 'Shift+S',
					onSelect: () => setSymbolsPanelOpen(true)
				},
				{
					kind: 'item',
					id: 'add-artboard',
					label: 'New Artboard',
					shortcut: 'Shift+O',
					onSelect: () => {
						addArtboard()
						setActiveTool('artboard')
					}
				},
				{
					kind: 'item',
					id: 'perspective-grid-toggle',
					label: activeDoc.perspectiveGrid?.visible ? 'Hide Perspective Grid' : 'Perspective Grid…',
					shortcut: 'Shift+P',
					checked: Boolean(activeDoc.perspectiveGrid?.visible),
					onSelect: () => {
						if (activeDoc.perspectiveGrid?.visible) {
							togglePerspectiveGrid(false)
						} else {
							setActiveTool('perspective-grid')
						}
					}
				},
				{
					kind: 'item',
					id: 'project-to-perspective',
					label: 'Project Selection to Perspective Plane',
					disabled: !hasLayer,
					onSelect: () => {
						projectSelectedToPerspectivePlane()
					}
				},
				{
					kind: 'item',
					id: 'insert-vector-graph',
					label: 'Live Vector Graph…',
					shortcut: 'J',
					onSelect: () => {
						setActiveTool('graph')
						setGraphDataPanelOpen(true)
					}
				},
				{
					kind: 'item',
					id: 'transform-each',
					label: 'Transform Each…',
					shortcut: 'Alt+Shift+Ctrl+D',
					disabled: !hasLayer,
					onSelect: () => setTransformEachDialogOpen(true)
				},
				{
					kind: 'item',
					id: 'cleanup-vector-paths',
					label: 'Clean Up Vector Paths',
					onSelect: () => cleanupDocumentVectorPaths()
				},
				{
					kind: 'item',
					id: 'clear-mask',
					label: t('deleteMask'),
					disabled: !selectedLayer?.maskDataUrl,
					danger: true,
					onSelect: () => {
						if (selectedLayer) clearLayerMask(selectedLayer.id)
					}
				}
			]
		},
		{
			id: 'select',
			label: t('selectMenu'),
			items: [
				{
					kind: 'item',
					id: 'sel-all',
					label: t('selectAllLayers'),
					shortcut: 'Ctrl+A',
					disabled: activeDoc.layers.length === 0,
					onSelect: selectAllLayers
				},
				{
					kind: 'item',
					id: 'deselect',
					label: t('deselect'),
					shortcut: 'Ctrl+D',
					disabled: !hasSelection,
					onSelect: () => setActiveSelection(null)
				},
				{
					kind: 'item',
					id: 'sel-invert',
					label: t('invertSelection'),
					shortcut: 'Ctrl+Shift+I',
					disabled: !hasSelection,
					onSelect: () => void invertActiveSelection()
				},
				{ kind: 'separator', id: 's-sep-smart' },
				{
					kind: 'item',
					id: 'sel-subject-local',
					label: `${t('selectSubject')} (WebGPU $0)`,
					disabled: !hasLayer,
					onSelect: () => {
						setActiveTool('smart-select')
						void selectSubjectLocal(getActiveCompositor())
					}
				},
				{
					kind: 'item',
					id: 'sel-refine',
					label: `${t('refineEdges')} (Guided Filter)`,
					disabled: !hasSelection,
					onSelect: () => void refineActiveSelectionEdges(getActiveCompositor())
				},
				{
					kind: 'item',
					id: 'sel-magic-remove',
					label: t('menuMagicRemove'),
					disabled: !hasSelection,
					onSelect: () => void runMagicObjectRemoval(getActiveCompositor())
				},
				{
					kind: 'item',
					id: 'sel-expand',
					label: t('expandSelection'),
					disabled: !hasSelection,
					onSelect: () => void expandContractActiveSelection(2)
				},
				{
					kind: 'item',
					id: 'sel-contract',
					label: t('contractSelection'),
					disabled: !hasSelection,
					onSelect: () => void expandContractActiveSelection(-2)
				},
				{
					kind: 'item',
					id: 'sel-overlay-tint',
					label: t('menuSelectionEdgeTint'),
					disabled: !hasSelection,
					checked: selectionOverlayTint && hasSelection,
					onSelect: () => setSelectionOverlayTint(!selectionOverlayTint)
				},
				{ kind: 'separator', id: 's-sep-1' },
				...MARQUEE_SHAPES.map((shape) => ({
					kind: 'item' as const,
					id: `marquee-${shape.id}`,
					label: shape.label,
					shortcut: shape.hotkey,
					checked: marqueeShape === shape.id,
					onSelect: () => {
						setMarqueeShape(shape.id)
						setActiveTool(shape.tool)
					}
				})),
				{ kind: 'separator', id: 's-sep-2' },
				{
					kind: 'item',
					id: 'sel-copy',
					label: t('layerViaCopy'),
					shortcut: 'Ctrl+J',
					disabled: !hasSelection,
					onSelect: () => void duplicateSelectionToLayer()
				},
				{
					kind: 'item',
					id: 'sel-cut',
					label: t('layerViaCut'),
					shortcut: 'Ctrl+Shift+J',
					disabled: !hasSelection || !hasLayer,
					onSelect: () => void cutSelectionToLayer()
				},
				{
					kind: 'item',
					id: 'sel-mask-opacity',
					label: t('selectionToOpacityMask'),
					disabled: !hasSelection || !hasLayer,
					onSelect: () => void applySelectionToMask('opacity')
				},
				{
					kind: 'item',
					id: 'sel-mask-ai',
					label: t('selectionToAiMask'),
					disabled: !hasSelection || !hasLayer,
					onSelect: () => void applySelectionToMask('ai-edit')
				}
			]
		},
		{
			id: 'filter',
			label: t('filterMenu'),
			items: [
				{
					kind: 'item',
					id: 'flt-gallery',
					label: t('menuFilterGallery'),
					disabled: !hasLayer,
					onSelect: () => useStudioStore.getState().setFilterGalleryOpen(true)
				},
				{
					kind: 'item',
					id: 'flt-repeat-last',
					label: (() => {
						const last = useStudioStore.getState().lastUsedFilterType
						return last
							? `${t('menuRepeatFilterPrefix')} ${getFilterCatalogEntry(last).shortName}`
							: t('menuRepeatLastFilter')
					})(),
					shortcut: formatShortcut('Ctrl+Alt+F'),
					disabled: !hasLayer || !useStudioStore.getState().lastUsedFilterType,
					onSelect: () => useStudioStore.getState().repeatLastFilter()
				},
				{ kind: 'separator', id: 'flt-sep-cat' },
				...FILTER_CATEGORIES.map((cat): MenuEntry => ({
					kind: 'submenu',
					id: `flt-sub-${cat.id}`,
					label: filterCatLabels[cat.id] ?? tr(cat.label),
					items: getFiltersByCategory(cat.id).map((entry) => ({
						kind: 'item',
						id: `flt-gpu-${entry.id}`,
						label: tr(entry.name),
						disabled: !hasLayer,
						onSelect: () => applyGpuFilterFromMenu(entry.id)
					}))
				})),
				{ kind: 'separator', id: 'flt-sep-fx' },
				{
					kind: 'submenu',
					id: 'flt-sub-layer-fx',
					label: t('menuLayerStylesFx'),
					items: [
						{
							kind: 'item',
							id: 'flt-fx-studio',
							label: t('menuLayerStyleStudio'),
							disabled: !hasLayer,
							onSelect: () => {
								if (selectedLayer) {
									useStudioStore.getState().openLayerStyleDialog(selectedLayer.id)
								}
							}
						},
						{ kind: 'separator', id: 'flt-fx-sep-1' },
						...FX_CATALOG.filter((entry) => !entry.modern).map((entry) => ({
							kind: 'item' as const,
							id: `flt-fx-${entry.kind}`,
							label: tr(entry.label),
							disabled: !hasLayer,
							onSelect: () => {
								if (!selectedLayer) return
								const st = useStudioStore.getState()
								const fxId = st.addLayerFxItem(selectedLayer.id, entry.kind)
								st.openLayerStyleDialog(selectedLayer.id, fxId ?? undefined)
							}
						})),
						{ kind: 'separator', id: 'flt-fx-sep-modern' },
						...FX_CATALOG.filter((entry) => entry.modern).map((entry) => ({
							kind: 'item' as const,
							id: `flt-fx-${entry.kind}`,
							label: tr(entry.label),
							disabled: !hasLayer,
							onSelect: () => {
								if (!selectedLayer) return
								const st = useStudioStore.getState()
								const fxId = st.addLayerFxItem(selectedLayer.id, entry.kind)
								st.openLayerStyleDialog(selectedLayer.id, fxId ?? undefined)
							}
						})),
						{ kind: 'separator', id: 'flt-fx-sep-2' },
						{
							kind: 'item',
							id: 'flt-fx-blur',
							label: t('menuFxBlur'),
							disabled: !hasLayer,
							onSelect: () => {
								if (selectedLayer && !(selectedLayer.effects?.blurRadius ?? 0)) {
									updateLayerEffects(selectedLayer.id, { blurRadius: 8 }, true)
								}
								openLayerFilterModule('effects')
							}
						},
						{ kind: 'separator', id: 'flt-fx-sep-3' },
						{
							kind: 'item',
							id: 'flt-fx-copy',
							label: t('menuCopyLayerStyle'),
							disabled: !hasLayer,
							onSelect: () => {
								if (selectedLayer) useStudioStore.getState().copyLayerStyle(selectedLayer.id)
							}
						},
						{
							kind: 'item',
							id: 'flt-fx-paste',
							label: t('menuPasteLayerStyle'),
							disabled: !hasLayer || !useStudioStore.getState().copiedLayerStyle,
							onSelect: () => {
								const st = useStudioStore.getState()
								if (st.selectedLayerIds.length > 0) st.pasteLayerStyle(st.selectedLayerIds)
								else if (selectedLayer) st.pasteLayerStyle([selectedLayer.id])
							}
						},
						{
							kind: 'item',
							id: 'flt-fx-clear',
							label: t('menuClearLayerStyle'),
							disabled: !hasLayer,
							onSelect: () => {
								if (selectedLayer) useStudioStore.getState().clearLayerStyle(selectedLayer.id)
							}
						}
					]
				},
				{
					kind: 'submenu',
					id: 'flt-sub-studio',
					label: t('menuDarkroom3d'),
					items: [
						{
							kind: 'item',
							id: 'flt-darkroom',
							label: t('darkroomTitle'),
							disabled: !hasLayer,
							onSelect: () => openLayerFilterModule('darkroom')
						},
						{
							kind: 'item',
							id: 'flt-tone',
							label: t('colorAdjustments'),
							disabled: !hasLayer,
							onSelect: () => openLayerFilterModule('tone')
						},
						{
							kind: 'item',
							id: 'flt-print',
							label: t('printFxTitle'),
							onSelect: () => openLayerFilterModule('print-fx')
						},
						{ kind: 'separator', id: 'flt-sep-studio-1' },
						{
							kind: 'item',
							id: 'flt-relight',
							label: t('modeRelight'),
							shortcut: 'K',
							onSelect: () => {
								setActiveTool('light')
								setInspectorTab('relight')
								setRightPanelOpen(true)
							}
						},
						{
							kind: 'item',
							id: 'flt-dof',
							label: t('depthFxTitle'),
							onSelect: () => {
								setInspectorTab('relight')
								setRightPanelOpen(true)
							}
						},
						{ kind: 'separator', id: 'flt-sep-studio-2' },
						{
							kind: 'item',
							id: 'flt-explode',
							label: t('aiActionExplode'),
							onSelect: () => {
								setAiAction('explode')
								setInspectorTab('ai')
								setRightPanelOpen(true)
							}
						},
						{
							kind: 'item',
							id: 'flt-cutout',
							label: t('aiActionCutout'),
							onSelect: () => {
								setAiAction('cutout')
								setInspectorTab('ai')
								setRightPanelOpen(true)
							}
						},
						{
							kind: 'item',
							id: 'flt-delight',
							label: t('delightAiBtn'),
							onSelect: () => {
								setInspectorTab('relight')
								setRightPanelOpen(true)
							}
						}
					]
				},
				{ kind: 'separator', id: 'flt-sep-3' },
				{
					kind: 'item',
					id: 'flt-clear-layer-filters',
					label: t('menuClearLayerFilters'),
					disabled: !selectedLayer?.filters?.length,
					onSelect: () => {
						if (selectedLayer) useStudioStore.getState().clearLayerFilters(selectedLayer.id)
					}
				},
				{
					kind: 'item',
					id: 'flt-reset-fx',
					label: t('resetPrintFx'),
					onSelect: resetPostFx
				}
			]
		},
		{
			id: 'window',
			label: t('windowMenu'),
			items: [
				{
					kind: 'submenu',
					id: 'win-sub-arrange',
					label: t('menuArrange'),
					items: [
						{
							kind: 'item',
							id: 'arr-consolidate',
							label: t('menuConsolidateTabs'),
							onSelect: () => arrangeDocuments('consolidate')
						},
						{
							kind: 'item',
							id: 'arr-2up-v',
							label: t('menuTwoUpVertical'),
							onSelect: () => arrangeDocuments('2up-vertical')
						},
						{
							kind: 'item',
							id: 'arr-2up-h',
							label: t('menuTwoUpHorizontal'),
							onSelect: () => arrangeDocuments('2up-horizontal')
						},
						{
							kind: 'item',
							id: 'arr-3up',
							label: t('menuThreeUp'),
							onSelect: () => arrangeDocuments('3up')
						},
						{
							kind: 'item',
							id: 'arr-grid',
							label: t('menuGrid2x2'),
							onSelect: () => arrangeDocuments('grid-2x2')
						},
						{ kind: 'separator', id: 'arr-sep-1' },
						{
							kind: 'item',
							id: 'arr-float',
							label: t('menuFloatWindow'),
							onSelect: () => arrangeDocuments('float-active')
						},
						{
							kind: 'item',
							id: 'arr-float-all',
							label: t('menuFloatAll'),
							onSelect: () => arrangeDocuments('float-all')
						},
						{
							kind: 'item',
							id: 'arr-new-win',
							label: `${t('menuNewWindowFor')} ${activeDoc.name}`,
							onSelect: () => openDuplicateDocView(activeDoc.id, 'split-right')
						},
						{
							kind: 'item',
							id: 'arr-popout-view',
							label: t('menuPopOutOsWindow'),
							onSelect: () => {
								const tab = getPaneActiveTab(viewportLayout, viewportLayout.activePaneId)
								if (tab) void popOutDocView(tab.viewId)
							}
						},
						{ kind: 'separator', id: 'arr-sep-2' },
						{
							kind: 'item',
							id: 'arr-match-zoom',
							label: t('menuMatchZoom'),
							onSelect: () => matchViewportCameras('zoom')
						},
						{
							kind: 'item',
							id: 'arr-match-loc',
							label: t('menuMatchLocation'),
							onSelect: () => matchViewportCameras('location')
						},
						{
							kind: 'item',
							id: 'arr-match-all',
							label: t('menuMatchAll'),
							onSelect: () => matchViewportCameras('all')
						},
						{
							kind: 'item',
							id: 'arr-bring-home',
							label: `${t('menuBringAllWindowsHome')} (${viewportLayout.detached.length})`,
							disabled: viewportLayout.detached.length === 0,
							onSelect: () => void bringAllDetachedWindowsHome()
						}
					]
				},
				{
					kind: 'submenu',
					id: 'win-sub-workspace',
					label: t('menuWorkspace'),
					items: [
						...(
							[
								['essentials', t('menuPresetEssentials')],
								['generate-lab', t('menuPresetGenerateLab')],
								['shoot-darkroom', t('menuPresetShootDarkroom')],
								['painting', t('menuPresetPainting')],
								['editorial', t('menuPresetEditorial')],
								['classic', t('menuPresetClassic')],
								['relight', t('menuPresetRelight')],
								['focus', t('menuPresetFocus')]
							] as ReadonlyArray<[DockWorkspacePresetId, string]>
						).map(([presetId, label]) => ({
							kind: 'item' as const,
							id: `dock-preset-${presetId}`,
							label,
							checked: dockLayout.preset === presetId,
							onSelect: () => applyDockWorkspacePreset(presetId)
						})),
						{ kind: 'separator', id: 'ws-sep-1' },
						{
							kind: 'item',
							id: 'dock-reset',
							label: t('menuResetDockLayout'),
							onSelect: resetDockLayout
						},
						{
							kind: 'item',
							id: 'dock-toggle-sides',
							label: t('menuToggleSideDocks'),
							shortcut: 'Ctrl+Shift+\\',
							checked: !dockLayout.docksHidden,
							onSelect: toggleSideDocks
						},
						{
							kind: 'item',
							id: 'dock-zen',
							label: t('menuFocusMode'),
							shortcut: 'Ctrl+\\',
							checked: dockLayout.zenMode,
							onSelect: toggleZenMode
						},
						{
							kind: 'item',
							id: 'view-rulers',
							label: 'Rulers',
							shortcut: 'Ctrl+R',
							checked: rulersVisible,
							onSelect: toggleRulers
						},
						{
							kind: 'item',
							id: 'view-extras',
							label: 'Extras (Guides & Handles)',
							shortcut: isMacPlatform() ? 'Cmd+Shift+H' : 'Ctrl+H',
							checked: extrasVisible,
							onSelect: toggleExtras
						},
						{
							kind: 'item',
							id: 'view-guides',
							label: 'Guides',
							shortcut: 'Ctrl+;',
							checked: guidesVisible,
							onSelect: toggleGuides
						},
						{
							kind: 'item',
							id: 'view-snap',
							label: 'Snap',
							shortcut: 'Ctrl+Shift+;',
							checked: snapEnabled,
							onSelect: () => setSnapEnabled(!snapEnabled)
						},
						{
							kind: 'item',
							id: 'view-grid',
							label: 'Grid',
							shortcut: "Ctrl+'",
							checked: pixelGridVisible,
							onSelect: togglePixelGrid
						},
						{
							kind: 'item',
							id: 'view-floating-pill',
							label: 'Floating Quick Bar',
							checked: floatingSelectionPillVisible,
							onSelect: toggleFloatingSelectionPill
						},
						{ kind: 'separator', id: 'ws-sep-quality' },
						{
							kind: 'item',
							id: 'view-quality-high',
							label: 'Display Quality: High (1:1)',
							checked: viewportDisplayQuality === 'high',
							onSelect: () => setViewportDisplayQuality('high')
						},
						{
							kind: 'item',
							id: 'view-quality-typical',
							label: 'Display Quality: Typical',
							checked: viewportDisplayQuality === 'typical',
							onSelect: () => setViewportDisplayQuality('typical')
						},
						{
							kind: 'item',
							id: 'view-quality-fast',
							label: 'Display Quality: Fast Draft',
							checked: viewportDisplayQuality === 'fast',
							onSelect: () => setViewportDisplayQuality('fast')
						},
						{ kind: 'separator', id: 'ws-sep-vec-view' },
						{
							kind: 'item',
							id: 'view-outline',
							label: 'Outline View',
							shortcut: 'Ctrl+Y',
							checked: outlineView,
							onSelect: toggleOutlineView
						},
						{
							kind: 'item',
							id: 'view-pixel-preview',
							label: 'Pixel Preview (1×)',
							shortcut: 'Alt+Ctrl+Y',
							checked: pixelPreview,
							onSelect: togglePixelPreview
						},
						{
							kind: 'item',
							id: 'view-print-preview',
							label: t('printPreviewToggle'),
							shortcut: 'Alt+W',
							checked: printPreviewMode,
							onSelect: () => togglePrintPreviewMode()
						},
						{
							kind: 'item',
							id: 'view-flatplan',
							label: t('flatplanToggle'),
							shortcut: 'Alt+Shift+F',
							checked: flatplanViewOpen,
							onSelect: () => toggleFlatplanView()
						},
						{
							kind: 'item',
							id: 'view-flatplan-overlay',
							label: t('flatplanOverlayToggle'),
							checked: Boolean(activeDoc.printSettings?.showFlatplanOverlay),
							onSelect: () => toggleFlatplanOverlay()
						},
						{ kind: 'separator', id: 'ws-sep-modes' },
						...ACTIVE_WORKFLOW_PERSONAS.map((modeId) => {
							const cfg = WORKFLOW_CONFIGS[modeId]
							return {
								kind: 'item' as const,
								id: `ws-${modeId}`,
								label: `${t(cfg.labelKey)} Workflow`,
								checked: workspaceMode === modeId,
								onSelect: () => setWorkspaceMode(modeId)
							}
						})
					]
				},
				{ kind: 'separator', id: 'w-sep-vec-view' },
				{
					kind: 'item',
					id: 'win-outline-view',
					label: 'Outline View',
					shortcut: 'Ctrl+Y',
					checked: outlineView,
					onSelect: toggleOutlineView
				},
				{
					kind: 'item',
					id: 'win-pixel-preview',
					label: 'Pixel Preview (1×)',
					shortcut: 'Alt+Ctrl+Y',
					checked: pixelPreview,
					onSelect: togglePixelPreview
				},
				{
					kind: 'item',
					id: 'win-print-preview',
					label: t('printPreviewToggle'),
					shortcut: 'Alt+W',
					checked: printPreviewMode,
					onSelect: () => togglePrintPreviewMode()
				},
				{
					kind: 'item',
					id: 'win-flatplan',
					label: t('flatplanToggle'),
					shortcut: 'Alt+Shift+F',
					checked: flatplanViewOpen,
					onSelect: () => toggleFlatplanView()
				},
				{
					kind: 'item',
					id: 'win-flatplan-overlay',
					label: t('flatplanOverlayToggle'),
					checked: Boolean(activeDoc.printSettings?.showFlatplanOverlay),
					onSelect: () => toggleFlatplanOverlay()
				},
				{ kind: 'separator', id: 'w-sep-panels' },
				{ kind: 'heading', id: 'w-panels-hdr', label: t('menuPanelsHeading') },
				{
					kind: 'item',
					id: 'win-color',
					label: t('menuPanelColor'),
					checked: isDockPanelVisible(dockLayout, 'color'),
					onSelect: () => toggleDockPanel('color')
				},
				{
					kind: 'item',
					id: 'win-layers',
					label: t('layersTitle'),
					checked: isDockPanelVisible(dockLayout, 'layers'),
					onSelect: () => toggleDockPanel('layers')
				},
				{
					kind: 'item',
					id: 'win-pages',
					label: t('menuPanelPages'),
					checked: isDockPanelVisible(dockLayout, 'pages'),
					onSelect: () => toggleDockPanel('pages')
				},
				{
					kind: 'item',
					id: 'win-text-styles',
					label: t('dockStylesFull'),
					checked: isDockPanelVisible(dockLayout, 'text-styles'),
					onSelect: () => toggleDockPanel('text-styles')
				},
				{
					kind: 'item',
					id: 'win-preflight',
					label: t('dockPreflightFull'),
					checked: isDockPanelVisible(dockLayout, 'preflight'),
					onSelect: () => toggleDockPanel('preflight')
				},
				{
					kind: 'item',
					id: 'win-data-merge',
					label: t('menuDataMerge'),
					onSelect: () => setDataMergePanelOpen(true)
				},
				{
					kind: 'item',
					id: 'win-props',
					label: t('menuPanelProperties'),
					checked: isDockPanelVisible(dockLayout, 'layer'),
					onSelect: () => toggleDockPanel('layer')
				},
				{
					kind: 'item',
					id: 'win-ai',
					label: t('tabAi'),
					checked: isDockPanelVisible(dockLayout, 'ai'),
					onSelect: () => toggleDockPanel('ai')
				},
				{
					kind: 'item',
					id: 'win-relight',
					label: t('tabRelight'),
					checked: isDockPanelVisible(dockLayout, 'relight'),
					onSelect: () => toggleDockPanel('relight')
				},
				{
					kind: 'item',
					id: 'win-refs',
					label: t('menuPanelRefs'),
					checked: isDockPanelVisible(dockLayout, 'refs'),
					onSelect: () => toggleDockPanel('refs')
				},
				{
					kind: 'item',
					id: 'win-scopes',
					label: t('scopesTitle'),
					checked: isDockPanelVisible(dockLayout, 'scopes'),
					onSelect: () => toggleDockPanel('scopes')
				},
				{
					kind: 'item',
					id: 'win-history',
					label: t('menuPanelHistory'),
					checked: isDockPanelVisible(dockLayout, 'history'),
					onSelect: () => toggleDockPanel('history')
				},
				{
					kind: 'item',
					id: 'win-models',
					label: t('menuPanelModels'),
					checked: isDockPanelVisible(dockLayout, 'models'),
					onSelect: () => toggleDockPanel('models')
				},
				{
					kind: 'item',
					id: 'win-shoot-session',
					label: t('menuPanelShootSession'),
					checked: isDockPanelVisible(dockLayout, 'shoot-session'),
					onSelect: () => toggleDockPanel('shoot-session')
				},
				{
					kind: 'item',
					id: 'win-brushes',
					label: t('menuPanelBrushes'),
					checked: isDockPanelVisible(dockLayout, 'brushes'),
					onSelect: () => toggleDockPanel('brushes')
				},
				{
					kind: 'item',
					id: 'win-grading',
					label: t('menuPanelGrading'),
					checked: isDockPanelVisible(dockLayout, 'grading'),
					onSelect: () => toggleDockPanel('grading')
				},
				{
					kind: 'item',
					id: 'win-timeline',
					label: t('menuPanelTimeline'),
					checked: dockLayout.timelineVisible,
					onSelect: () => setTimelineVisible(!dockLayout.timelineVisible)
				},
				{
					kind: 'item',
					id: 'win-shoot',
					label: t('shootLibrary'),
					checked: Boolean(shootFolderName && shootViewMode !== 'closed'),
					onSelect: () => {
						if (shootFolderName) {
							setShootViewMode(shootViewMode === 'closed' ? 'strip' : 'closed')
						} else {
							triggerShootFolder()
						}
					}
				},
				{ kind: 'separator', id: 'w-sep-2' },
				{
					kind: 'item',
					id: 'view-fit',
					label: t('fitToScreen'),
					shortcut: 'Ctrl+0',
					onSelect: requestFitView
				},
				{
					kind: 'item',
					id: 'view-100',
					label: t('actualPixels'),
					shortcut: 'Ctrl+1',
					onSelect: () => stepActiveViewportZoom(1, true)
				},
				{
					kind: 'item',
					id: 'view-wipe',
					label: t('splitWipe'),
					checked: wipeEnabled,
					onSelect: () => setWipeEnabled(!wipeEnabled)
				},
				{
					kind: 'submenu',
					id: 'win-sub-wrap',
					label: t('seamlessWrapLabel'),
					items: [
						{
							kind: 'item',
							id: 'wrap-off',
							label: t('wrapOff'),
							checked: canvasWrapMode === 'off',
							onSelect: () => setCanvasWrapMode('off')
						},
						{
							kind: 'item',
							id: 'wrap-grid',
							label: t('wrapGrid'),
							checked: canvasWrapMode === 'grid',
							onSelect: () => setCanvasWrapMode('grid')
						},
						{
							kind: 'item',
							id: 'wrap-brick-row',
							label: t('wrapBrickRow'),
							checked: canvasWrapMode === 'brick-row',
							onSelect: () => setCanvasWrapMode('brick-row')
						},
						{
							kind: 'item',
							id: 'wrap-brick-col',
							label: t('wrapBrickCol'),
							checked: canvasWrapMode === 'brick-col',
							onSelect: () => setCanvasWrapMode('brick-col')
						}
					]
				},
				{ kind: 'separator', id: 'w-sep-3' },
				{
					kind: 'item',
					id: 'win-theme',
					label: t('switchTheme'),
					onSelect: () => updateSettings({ colorScheme: isEffectiveDark ? 'light' : 'dark' })
				},
				{
					kind: 'item',
					id: 'win-shortcuts',
					label: `${t('shortcutsTitle')}…`,
					shortcut: '?',
					onSelect: () => setShortcutsOpen(true)
				}
			]
		}
	]

	return (
		<div ref={barRef} role="menubar" aria-label={tr('Application menu')}>
			{menus.map((menu) => {
				const isOpen = openMenu === menu.id
				const anchorToken = `--imagelab-mb-${menu.id}`
				return (
					<Fragment key={menu.id}>
						<button
							ref={(el) => {
								triggerRefs.current[menu.id] = el
							}}
							id={`menubar-trigger-${menu.id}`}
							type="button"
							role="menuitem"
							aria-haspopup="menu"
							aria-expanded={isOpen}
							aria-controls={`menubar-popup-${menu.id}`}
							tabIndex={activeTrigger === menu.id ? 0 : -1}
							style={{ anchorName: anchorToken } as React.CSSProperties}
							onPointerEnter={() => {
								if (openMenu && openMenu !== menu.id) {
									setOpenSubmenu(null)
									setActiveTrigger(menu.id)
									setOpenMenu(menu.id)
									triggerRefs.current[menu.id]?.focus({ preventScroll: true })
								}
							}}
							onClick={() => {
								setOpenSubmenu(null)
								setActiveTrigger(menu.id)
								setOpenMenu(isOpen ? null : menu.id)
							}}
							onKeyDown={(e) => {
								if (e.key === 'ArrowRight') {
									e.preventDefault()
									moveToTrigger(menu.id, 1, Boolean(openMenu))
								} else if (e.key === 'ArrowLeft') {
									e.preventDefault()
									moveToTrigger(menu.id, -1, Boolean(openMenu))
								} else if (e.key === 'ArrowDown' || e.key === 'Home') {
									e.preventDefault()
									setActiveTrigger(menu.id)
									setOpenMenu(menu.id)
									focusMenuItem(menu.id, 'first')
								} else if (e.key === 'End') {
									e.preventDefault()
									setActiveTrigger(menu.id)
									setOpenMenu(menu.id)
									focusMenuItem(menu.id, 'last')
								} else if (e.key === 'Tab') {
									closeAll()
								}
							}}
						>
							{menu.label}
						</button>

						<div
							ref={(el) => {
								popoverRefs.current[menu.id] = el
							}}
							id={`menubar-popup-${menu.id}`}
							popover="manual"
							style={{ positionAnchor: anchorToken } as React.CSSProperties}
							className="w-max max-w-80 min-w-52 text-xs"
						>
							<div
								role="menu"
								aria-labelledby={`menubar-trigger-${menu.id}`}
								{...({ focusgroup: 'menu nomemory' } as Record<string, string>)}
								onKeyDown={(e) => {
									if (e.key === 'ArrowRight') {
										const subId = (document.activeElement as HTMLElement | null)?.dataset.submenuId
										if (subId) {
											e.preventDefault()
											const r = (document.activeElement as HTMLElement).getBoundingClientRect()
											const popR = popoverRefs.current[menu.id]?.getBoundingClientRect()
											setOpenSubmenu({
												menuId: menu.id,
												id: subId,
												top: r.top,
												popTop: popR?.top ?? 36,
												popLeft: popR?.left ?? r.left,
												popRight: popR?.right ?? r.right,
												popWidth: popR?.width ?? r.width
											})
											window.requestAnimationFrame(() => {
												const firstSub =
													submenuRef.current?.querySelector<HTMLButtonElement>(
														'button:not(:disabled)'
													)
												firstSub?.focus({ preventScroll: true })
											})
											return
										}
										e.preventDefault()
										setOpenSubmenu(null)
										moveToTrigger(menu.id, 1, true)
										return
									}
									if (e.key === 'ArrowLeft') {
										if (openSubmenu?.menuId === menu.id) {
											e.preventDefault()
											const returnId = openSubmenu.id
											setOpenSubmenu(null)
											const parentBtn = popoverRefs.current[
												menu.id
											]?.querySelector<HTMLButtonElement>(`button[data-submenu-id="${returnId}"]`)
											parentBtn?.focus({ preventScroll: true })
											return
										}
										e.preventDefault()
										moveToTrigger(menu.id, -1, true)
										return
									}
									if (e.key === 'Tab') {
										closeAll()
										return
									}
									if (
										!('focusGroup' in HTMLElement.prototype) &&
										(e.key === 'ArrowDown' ||
											e.key === 'ArrowUp' ||
											e.key === 'Home' ||
											e.key === 'End')
									) {
										const items = getMenuItemButtons(menu.id)
										if (items.length === 0) return
										const cur = items.indexOf(document.activeElement as HTMLButtonElement)
										const nextIdx =
											e.key === 'Home'
												? 0
												: e.key === 'End'
													? items.length - 1
													: (cur + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length
										e.preventDefault()
										items[nextIdx]?.focus({ preventScroll: true })
									}
								}}
								className="flex max-h-[calc(100dvh-48px)] flex-col overflow-y-auto"
							>
								{(() => {
									const hasCheckable = menu.items.some(
										(e) => e.kind === 'item' && e.checked !== undefined
									)
									return menu.items.map((entry) => {
										if (entry.kind === 'separator') {
											return (
												<div
													key={entry.id}
													role="separator"
													className="border-border-subtle my-1 border-t"
												/>
											)
										}
										if (entry.kind === 'heading') {
											return (
												<div
													key={entry.id}
													className="text-ink-faint px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase"
												>
													{entry.label}
												</div>
											)
										}
										if (entry.kind === 'submenu') {
											const subOpen = openSubmenu?.menuId === menu.id && openSubmenu.id === entry.id
											const openThisSubmenu = (el: HTMLElement) => {
												const r = el.getBoundingClientRect()
												const popR = popoverRefs.current[menu.id]?.getBoundingClientRect()
												setOpenSubmenu({
													menuId: menu.id,
													id: entry.id,
													top: r.top,
													popTop: popR?.top ?? 36,
													popLeft: popR?.left ?? r.left,
													popRight: popR?.right ?? r.right,
													popWidth: popR?.width ?? r.width
												})
											}
											return (
												<button
													key={entry.id}
													type="button"
													role="menuitem"
													data-submenu-id={entry.id}
													aria-haspopup="menu"
													aria-expanded={subOpen}
													onPointerEnter={(e) => openThisSubmenu(e.currentTarget)}
													onClick={(e) => {
														e.stopPropagation()
														openThisSubmenu(e.currentTarget)
													}}
													className={`hover:bg-hover flex w-full items-center justify-between gap-4 rounded px-2.5 py-1.5 text-left ${
														subOpen ? 'bg-hover text-ink font-medium' : 'text-ink'
													}`}
												>
													<span className="flex min-w-0 items-center gap-1.5">
														{hasCheckable && <span className="h-3.5 w-3.5 shrink-0" />}
														<span className="whitespace-nowrap">{entry.label}</span>
													</span>
													<ChevronRight
														className="text-ink-faint h-3.5 w-3.5 shrink-0"
														aria-hidden="true"
													/>
												</button>
											)
										}
										const isCheckable = entry.checked !== undefined
										return (
											<button
												key={entry.id}
												type="button"
												role={isCheckable ? 'menuitemcheckbox' : 'menuitem'}
												aria-checked={isCheckable ? entry.checked : undefined}
												disabled={entry.disabled}
												onPointerEnter={() => {
													if (openSubmenu?.menuId === menu.id) setOpenSubmenu(null)
												}}
												onClick={() => {
													if (entry.disabled) return
													closeAll()
													entry.onSelect()
												}}
												className={`hover:bg-hover flex w-full items-center justify-between gap-4 rounded px-2.5 py-1.5 text-left disabled:pointer-events-none disabled:opacity-40 ${
													entry.danger ? 'text-danger' : 'text-ink'
												}`}
											>
												<span className="flex min-w-0 items-center gap-1.5">
													{hasCheckable && (
														<span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
															{entry.checked && (
																<Check className="text-accent h-3 w-3" aria-hidden="true" />
															)}
														</span>
													)}
													<span className="whitespace-nowrap">{entry.label}</span>
												</span>
												{entry.shortcut && (
													<span className="text-ink-faint shrink-0 font-mono text-[10px]">
														{formatShortcut(entry.shortcut)}
													</span>
												)}
											</button>
										)
									})
								})()}
							</div>

							{/* Active Flyout Submenu inside the same Top-Layer Popover */}
							{isOpen &&
								openSubmenu?.menuId === menu.id &&
								(() => {
									const subEntry = menu.items.find(
										(e): e is Extract<MenuEntry, { kind: 'submenu' }> =>
											e.kind === 'submenu' && e.id === openSubmenu.id
									)
									if (!subEntry) return null
									const subHasCheckable = subEntry.items.some(
										(e) => e.kind === 'item' && e.checked !== undefined
									)
									const estHeight = Math.min(540, subEntry.items.length * 28 + 16)
									const estWidth = 256
									const winW = typeof window !== 'undefined' ? window.innerWidth : 1280
									const winH = typeof window !== 'undefined' ? window.innerHeight : 800
									const openLeft = openSubmenu.popRight + estWidth + 8 > winW
									const viewportLeft = openLeft
										? Math.max(8, openSubmenu.popLeft - estWidth + 2)
										: Math.min(winW - estWidth - 8, openSubmenu.popRight - 2)
									const viewportTop = Math.max(
										40,
										Math.min(winH - estHeight - 8, openSubmenu.top - 4)
									)
									// Position relative to the parent [popover] (which carries backdrop-filter and
									// therefore acts as containing block for fixed/absolute descendants in CSS!)
									const relLeft = Math.round(viewportLeft - openSubmenu.popLeft)
									const relTop = Math.round(viewportTop - openSubmenu.popTop)
									return (
										<div
											ref={submenuRef}
											role="menu"
											aria-label={subEntry.label}
											onKeyDown={(e) => {
												if (e.key === 'ArrowLeft') {
													e.preventDefault()
													e.stopPropagation()
													const returnId = subEntry.id
													setOpenSubmenu(null)
													const parentBtn = popoverRefs.current[
														menu.id
													]?.querySelector<HTMLButtonElement>(
														`button[data-submenu-id="${returnId}"]`
													)
													parentBtn?.focus({ preventScroll: true })
													return
												}
												if (
													e.key === 'ArrowDown' ||
													e.key === 'ArrowUp' ||
													e.key === 'Home' ||
													e.key === 'End'
												) {
													const items = Array.from(
														e.currentTarget.querySelectorAll<HTMLButtonElement>(
															'button:not(:disabled)'
														)
													)
													if (items.length === 0) return
													e.preventDefault()
													e.stopPropagation()
													const cur = items.indexOf(document.activeElement as HTMLButtonElement)
													const nextIdx =
														e.key === 'Home'
															? 0
															: e.key === 'End'
																? items.length - 1
																: (cur + (e.key === 'ArrowUp' ? -1 : 1) + items.length) %
																	items.length
													items[nextIdx]?.focus({ preventScroll: true })
												}
											}}
											style={{ position: 'absolute', top: relTop, left: relLeft, zIndex: 10 }}
											className="bg-surface border-border-strong flex max-h-[calc(100dvh-48px)] w-max max-w-72 min-w-52 flex-col overflow-y-auto rounded-[6px] border p-1 text-xs shadow-[var(--ds-panel-shadow)]"
										>
											{subEntry.items.map((child) => {
												if (child.kind === 'separator') {
													return (
														<div
															key={child.id}
															role="separator"
															className="border-border-subtle my-1 border-t"
														/>
													)
												}
												if (child.kind === 'heading') {
													return (
														<div
															key={child.id}
															className="text-ink-faint px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase"
														>
															{child.label}
														</div>
													)
												}
												if (child.kind === 'submenu') return null
												const childCheckable = child.checked !== undefined
												return (
													<button
														key={child.id}
														type="button"
														role={childCheckable ? 'menuitemcheckbox' : 'menuitem'}
														aria-checked={childCheckable ? child.checked : undefined}
														disabled={child.disabled}
														onClick={() => {
															if (child.disabled) return
															closeAll()
															child.onSelect()
														}}
														className={`hover:bg-hover flex w-full items-center justify-between gap-4 rounded px-2.5 py-1.5 text-left disabled:pointer-events-none disabled:opacity-40 ${
															child.danger ? 'text-danger' : 'text-ink'
														}`}
													>
														<span className="flex min-w-0 items-center gap-1.5">
															{subHasCheckable && (
																<span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
																	{child.checked && (
																		<Check className="text-accent h-3 w-3" aria-hidden="true" />
																	)}
																</span>
															)}
															<span className="whitespace-nowrap">{child.label}</span>
														</span>
														{child.shortcut && (
															<span className="text-ink-faint shrink-0 font-mono text-[10px]">
																{formatShortcut(child.shortcut)}
															</span>
														)}
													</button>
												)
											})}
										</div>
									)
								})()}
						</div>
					</Fragment>
				)
			})}
		</div>
	)
}
