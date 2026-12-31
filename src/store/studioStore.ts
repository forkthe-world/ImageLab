import { create } from 'zustand'
import { fitCropRectToAspect, parseCropAspect } from '../lib/canvasCrop'
import { applyDocumentLang, ensureLocaleLoaded } from '../lib/i18n'
import { parseFlexibleHex } from '../lib/colorMath'
import { buildDocExportRecipeExtensions } from '../lib/exportPresets'
import { DEFAULT_RAW_DEVELOP } from '../lib/raw/rawFormats'
import { solveRawWbFromNeutralSample } from '../lib/raw/rawMath'
import { createDefaultPixelParams, DOMAIN_PROFILES } from '../lib/domainProfiles'
import { expandRampTo5HueShifted } from '../lib/oklabPalette'
import { DEFAULT_CLONE_TRANSFORM } from '../lib/retouchEngine'
import {
	createAtelierZineDemo,
	createBlankDocument,
	createFieldGuideStickerDemo,
	createMugRelightDemo,
	createNocturneNeonDemo,
	createSolPosterDemo,
	DEFAULT_ADJUSTMENTS
} from '../lib/demoProjects'
import {
	absorbLayerIntoVectorGroup,
	createDefaultPerspectiveGrid,
	dedupeVectorTargets,
	extractNodeFromVectorGroup,
	findVectorNodeById,
	isVectorCapableLayer,
	isVectorGroupLayer,
	propagateGlobalSwatchToLayers,
	recolorVectorNode,
	reframeVectorSceneLayer,
	reorderVectorNodeInScene,
	resolveLayerVectorScene,
	sameVectorTarget,
	serializeVectorSceneToSvg,
	shapeSpecToVectorScene,
	syncVectorSceneLayerFields,
	translateVectorNodeByArtDelta,
	ungroupNodeInScene,
	ungroupVectorGroupLayer,
	updateVectorNodeInScene
} from '../lib/vector'
import { buildVectorShapeSvg } from '../lib/vectorShapes'
import {
	activateDockPanel,
	bringFloatingDockToFront,
	closeFloatingDock,
	createDockPreset,
	getDefaultDockPresetForWorkflow,
	loadDockLayoutFromStorage,
	loadWorkflowDockLayouts,
	moveDockTab,
	removeDockPanel,
	resizeDockGroupSplit,
	saveWorkflowDockLayouts,
	setDockColumnMode,
	setDockColumnWidth,
	setDockGroupActiveTab,
	setDockGroupCollapsed,
	toggleDockIconFlyout,
	toggleDockPanel,
	updateFloatingDock,
	type DockLayoutState
} from '../lib/dockLayout'
import {
	isToolAvailableInWorkflow,
	normalizeLegacyToolId,
	normalizeLegacyWorkspaceMode
} from '../lib/toolRegistry'
import { buildDetachedWindowUrl } from '../lib/multiWindowSync'
import {
	closeAllDetachedStudioWindows,
	closeDetachedStudioWindow,
	openDetachedStudioWindow
} from '../lib/platform'
import {
	arrangeDocuments as arrangeDocumentsLayout,
	bringFloatingDocToFront as bringFloatingDocToFrontLayout,
	closeDocView as closeDocViewLayout,
	createInitialViewportLayout,
	detachViewToOsWindow,
	findViewLocation,
	focusPaneOrView,
	getDocViewCount,
	getPaneActiveTab,
	moveDocViewTab as moveDocViewTabLayout,
	openDuplicateDocView as openDuplicateDocViewLayout,
	reDockDetachedView,
	removeDetachedWindow,
	resizeSplitRatio,
	saveDetachedPanelPrefs,
	setDocViewChannelOverride as setDocViewChannelOverrideLayout,
	syncLayoutWithDocuments,
	updateFloatingDocWindow as updateFloatingDocWindowLayout,
	upsertDetachedWindow
} from '../lib/viewportLayout'
import { DEFAULT_DOCUMENT_PAPER_SUBSTRATE } from '../lib/brush/brushTypes'
import { clearDocFileHandle } from '../lib/fileHandles'
import { ATELIER_GRADIENT_PRESETS } from '../lib/fillEngine'
import { ensureInitialSnapshot, snapshotFromDoc } from '../lib/historyDelta'
import { ensureDocumentTimeline } from '../lib/proceduralTimeline'
import { detId, makeId } from '../lib/id'
import { buildPlacedLayersFromPdfImages, buildPlacedLayersFromPdfPages } from '../lib/pdfImportMath'
import { computePdfRerenderLayerPatch, getPdfSourceEntry } from '../lib/pdfSourceCache'
import { colorHexToMaskGray } from '../lib/maskOps'
import type {
	AiActionKind,
	ApiSettings,
	Layer,
	StudioDocument,
	ViewportDisplayQuality
} from '../lib/types'
import { createAiSlice } from './slices/aiSlice'
import { createEditorialSlice } from './slices/editorialSlice'
import { createLayerSlice } from './slices/layerSlice'
import { createFilterAndFillSlice } from './slices/filterAndFillSlice'
import { createHistorySlice } from './slices/historySlice'
import { createProceduralAndPatternSlice } from './slices/proceduralAndPatternSlice'
import { createRelightSlice } from './slices/relightSlice'
import { createSelectionAndCropSlice } from './slices/selectionAndCropSlice'
import {
	applyColorSchemeMeta,
	DEFAULT_SETTINGS,
	getActiveDocument,
	getSelectedLayerIds,
	loadInitialSettings,
	persistSettingsToStorage,
	pushDocHistory,
	syncDockDerived,
	updateActiveDoc
} from './studioHelpers'
import type {
	BusyJobState,
	IndesignImportRequest,
	InspectorTab as StoreInspectorTab,
	PdfImportRequest,
	StudioState,
	ToastNotice
} from './studioTypes'

export { DEFAULT_SETTINGS, applyColorSchemeMeta, getActiveDocument, getSelectedLayerIds }
export type {
	BusyJobState,
	IndesignImportRequest,
	StoreInspectorTab as InspectorTab,
	PdfImportRequest,
	StudioState,
	ToastNotice
}

const MIN_VIEWPORT_ZOOM = 0.05
const MAX_VIEWPORT_ZOOM = 16

function loadFloatingPillPref(): boolean {
	try {
		return (
			typeof window !== 'undefined' &&
			window.localStorage.getItem('imagelab.floatingSelectionPill') === '1'
		)
	} catch {
		return false
	}
}

function loadDisplayQualityPref(): ViewportDisplayQuality {
	try {
		const raw =
			typeof window !== 'undefined'
				? window.localStorage.getItem('imagelab.viewportDisplayQuality')
				: null
		if (raw === 'fast' || raw === 'typical' || raw === 'high') return raw
	} catch {
		// ignore storage errors
	}
	return 'high'
}

const DEFAULT_RECENT_COLORS = [
	'#c4681e',
	'#f9f6f1',
	'#221b16',
	'#d99b52',
	'#5e5248',
	'#48a86c',
	'#e05a47'
]

const initialDockLayout = loadDockLayoutFromStorage()
const initialWorkflowDockMap = loadWorkflowDockLayouts()
const initialBlank = createBlankDocument('ImageLab Studio', '1:1', '1K', '#0e1015')

export const useStudioStore = create<StudioState>((set, get, store) => ({
	documents: [initialBlank],
	activeDocId: initialBlank.id,
	settings: loadInitialSettings(),
	workspaceMode: 'compose',
	activeTool: 'select',
	viewChannel: 'composite',
	inspectSoloSelected: true,
	depthColormap: 'relief',
	normalDiagOverlay: false,
	inspectOverlayOpacity: 1,
	wipeEnabled: false,
	wipeX: 0.5,
	wipeMode: 'relight',
	aiAction: 'generate',
	aiInputSource: 'layer',
	inspectorTab: 'relight',
	activeOpCard: null,
	focusedLayerModule: null,
	...syncDockDerived(initialDockLayout, false),
	dockLayoutsByWorkflow: { compose: initialDockLayout, ...initialWorkflowDockMap },
	viewportLayout: createInitialViewportLayout([initialBlank.id], initialBlank.id),
	recentColors: [...DEFAULT_RECENT_COLORS],
	settingsOpen: false,
	exportOpen: false,
	exportInitialScope: null,
	cropDialogOpen: false,
	newDocOpen: false,
	pdfImportRequest: null,
	indesignImportRequest: null,
	projectLibraryOpen: false,
	shortcutsOpen: false,
	aboutOpen: false,
	toast: null,
	selectedLightId: 'light-key',
	pickingFocus: false,
	pickingFilterTarget: null,
	segPickAction: null,
	brushSize: 42,
	brushHardness: 0.72,
	brushOpacity: 1,
	brushFlow: 1,
	brushSmoothing: 0.15,
	brushSpacing: 0.15,
	brushColor: '#c4681e',
	brushSecondaryColor: '#f9f6f1',
	maskBrushColor: '#000000',
	maskBrushSecondaryColor: '#ffffff',
	layerEditTarget: 'content',
	maskRubylithOverlay: false,
	brushPreset: 'round',
	brushTargetMode: 'auto',
	eraserMode: 'pixel',
	penMode: 'pen',
	penOutputMode: 'shape',
	pencilFidelity: 2.5,
	shapeBuilderActive: false,
	widthToolActive: false,
	vectorMeshMode: false,
	selectedMeshVertexId: null,
	selectedFreeformStopId: null,
	selectedGradientStopIndex: null,
	livePaintActive: false,
	livePaintGapPx: 4,
	transformEachDialogOpen: false,
	imageTracePanelOpen: false,
	railCraftOverride: 'auto',
	blendPickFirstLayerId: null,
	scrubJoinRadius: 18,
	selectedGlyphIndex: null,
	customFontRevision: 0,
	symbolsPanelOpen: false,
	activeSymbolId: 'sym-blob-sprig',
	symbolSprayerMode: 'spray',
	symbolSprayerRadius: 90,
	symbolSprayerDensity: 1.2,
	symbolSprayerIntensity: 0.65,
	symbolSprayerScaleJitter: 0.2,
	symbolSprayerRotJitter: 25,
	moveArtworkWithArtboard: true,
	graphDataPanelOpen: false,
	activeGraphKind: 'column',
	marqueeKind: 'rect',
	lassoKind: 'lasso',
	smartSelectKind: 'smart-object',
	magneticSnapRadius: 12,
	selectedNodeIds: [],
	symmetryMode: 'none',
	activeSelection: null,
	marqueeShape: 'rect',
	selectionBooleanOp: 'replace',
	lassoSmoothing: 0.3,
	selectionFeather: 0,
	selectionOverlayTint: false,
	smartTolerance: 24,
	smartContiguous: true,
	smartSampleAllLayers: false,
	smartBrushSize: 28,
	smartRangeKind: 'luminosity',
	smartRangeMin: 0.62,
	smartRangeMax: 1,
	smartRangeSoftness: 0.12,
	smartObjectPins: [],
	smartSelectBusy: null,
	cropRect: null,
	cropAspect: 'free',
	shapeKind: 'rounded-rect',
	shapeDrawMode: 'layer',
	shapeFill: '#c4681e',
	shapeFill2: '#e58e45',
	shapeUseGradient: false,
	shapePatternFill: null,
	shapeStroke: '#201815',
	shapeStrokeWidth: 2,
	fillToolMode: 'linear',
	fillDrawMode: 'layer',
	fillBucketSource: 'color',
	fillBucketPatternId: null,
	fillBucketTolerance: 28,
	fillBucketContiguous: true,
	fillBucketOpacity: 1,
	gradientStops: ATELIER_GRADIENT_PRESETS[0]!.stops.map((s) => ({ ...s })),
	gradientReverse: false,
	gradientDither: true,
	patternDialogOpen: false,
	proceduralDialogOpen: false,
	filterGalleryOpen: false,
	recolorDialogOpen: false,
	offsetPathDialogOpen: false,
	layerStyleDialogState: null,
	copiedLayerStyle: null,
	copiedLayers: null,
	lastUsedFilterType: null,
	focusedFilterId: null,
	convertDialogState: null,
	customPatterns: [],
	canvasWrapMode: 'off',
	snapEnabled: true,
	rulersVisible: true,
	extrasVisible: true,
	guidesVisible: true,
	floatingSelectionPillVisible: loadFloatingPillPref(),
	viewportDisplayQuality: loadDisplayQualityPref(),
	pdfRerendering: false,
	outlineView: false,
	pixelPreview: false,
	vectorIsolation: null,
	selectedVectorTargets: [],
	doodleColor: '#f59e0b',
	hasDoodleOverlay: false,
	doodleClearSeq: 0,
	zoom: 0.65,
	fitRequestSeq: 1,
	compositorBackend: 'webgl2',
	cursorPos: { x: 0, y: 0 },
	eyedropperHex: null,
	busyJob: null,
	lastError: null,
	statusMessage: 'Ready',
	usageLedger: [],
	sessionSpendUsd: 0,
	openRouterBudget: null,
	abortController: null,
	workspaceHydrated: false,
	autosaveState: { status: 'idle', savedAt: null },
	cleanSyncSeq: 0,
	selectedLayerIds: [],

	generateStageMode: 'canvas',
	batchCount: 1,
	batchSweepMode: 'seed',
	pinnedShootoutModels: [
		'google/gemini-nano-banana-3',
		'google/gemini-nano-banana-2.1',
		'black-forest-labs/flux.2-pro',
		'openai/gpt-5-image'
	],
	batchCandidates: [],
	batchShowRaw: false,
	pixelParamsDraft: createDefaultPixelParams('pixel-16-cozy'),
	pixelPencilSize: 1,
	pixelPerfectMode: true,
	pixelMirrorX: false,
	pixelGridVisible: true,

	shootStageMode: 'loupe',
	shootCompareItemId: null,
	showClippingZebras: false,
	rawCompareAsShot: false,
	blendPreview: null,
	pickingWhiteBalance: false,
	healMode: 'spot-heal',
	retouchSampleMode: 'current-and-below',
	retouchBlendMode: 'normal',
	healDiffusion: 4,
	cloneSourcePt: null,
	cloneAligned: true,
	cloneLockedOffset: null,
	cloneTransform: { ...DEFAULT_CLONE_TRANSFORM },
	removeMode: 'auto',
	removeEngine: 'local',
	patchMode: 'source',
	visualizeSpots: { enabled: false, threshold: 0.35 },
	retouchPinsMode: false,
	selectedRetouchPinId: null,
	toneBrushMode: 'dodge',
	toneBrushRange: 'midtones',
	toneBrushStrength: 0.28,
	toneProtectTones: true,
	spongeSaturate: false,
	cropFillEdges: false,
	frequencySeparationDialogOpen: false,
	contentAwareFillDialogOpen: false,

	compareSnapshotId: null,
	timelineScopeFilter: 'all',
	timelineSelectedFeatureIds: [],
	timelinePlaying: false,
	hoveredTimelineFeatureId: null,

	setWorkspaceHydrated: (workspaceHydrated) => set({ workspaceHydrated }),
	setSnapEnabled: (snapEnabled) => set({ snapEnabled }),
	toggleRulers: () => set((s) => ({ rulersVisible: !s.rulersVisible })),
	toggleExtras: () => set((s) => ({ extrasVisible: !s.extrasVisible })),
	toggleGuides: () => set((s) => ({ guidesVisible: !s.guidesVisible })),
	setFloatingSelectionPillVisible: (visible) => {
		try {
			if (typeof window !== 'undefined') {
				window.localStorage.setItem('imagelab.floatingSelectionPill', visible ? '1' : '0')
			}
		} catch {
			// ignore storage errors
		}
		set({ floatingSelectionPillVisible: visible })
	},
	toggleFloatingSelectionPill: () => {
		const next = !get().floatingSelectionPillVisible
		get().setFloatingSelectionPillVisible(next)
	},
	setViewportDisplayQuality: (quality) => {
		try {
			if (typeof window !== 'undefined') {
				window.localStorage.setItem('imagelab.viewportDisplayQuality', quality)
			}
		} catch {
			// ignore storage errors
		}
		set({ viewportDisplayQuality: quality })
	},
	rerenderPdfPageLayers: async (scope, nextDpi) => {
		if (get().pdfRerendering) return
		const clampedDpi = Math.max(36, Math.min(600, Math.round(nextDpi)))
		const st = get()
		const doc = getActiveDocument(st)
		const targetLayers = (() => {
			if (scope === 'all-pages') {
				return doc.layers.filter((l) => Boolean(l.pdfSource))
			}
			if (scope === 'selected') {
				const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
				return sel?.pdfSource ? [sel] : []
			}
			const ab = doc.artboards?.find((a) => a.id === scope.pageId)
			if (!ab) return []
			return doc.layers.filter((l) => {
				if (!l.pdfSource) return false
				const cx = l.x + l.width * Math.abs(l.scaleX) * 0.5
				const cy = l.y + l.height * Math.abs(l.scaleY) * 0.5
				return cx >= ab.x && cx <= ab.x + ab.width && cy >= ab.y && cy <= ab.y + ab.height
			})
		})()

		if (targetLayers.length === 0) return

		const bySource = new Map<string, Layer[]>()
		for (const l of targetLayers) {
			const sid = l.pdfSource!.sourceId
			const list = bySource.get(sid) ?? []
			list.push(l)
			bySource.set(sid, list)
		}

		// Verify at least one source is still cached in session RAM
		const availableGroups = Array.from(bySource.entries())
			.map(([sid, layers]) => ({ entry: getPdfSourceEntry(sid), layers }))
			.filter(
				(g): g is { entry: NonNullable<ReturnType<typeof getPdfSourceEntry>>; layers: Layer[] } =>
					Boolean(g.entry)
			)

		if (availableGroups.length === 0) {
			st.showToast('Re-open the source PDF to re-render at a different DPI', 'info')
			return
		}

		set({ pdfRerendering: true })
		const patches = new Map<string, Partial<Layer>>()
		try {
			const { openPdfSession } = await import('../lib/pdfImportEngine')
			for (const group of availableGroups) {
				const session = await openPdfSession(group.entry.bytes, group.entry.password)
				try {
					for (const layer of group.layers) {
						const src = layer.pdfSource!
						const rendered = await session.renderPageForImport(src.pageNumber, {
							dpi: clampedDpi,
							cropBox: src.cropBox,
							backdrop: src.backdrop,
							contentMode: 'raster'
						})
						patches.set(layer.id, computePdfRerenderLayerPatch(layer, rendered))
					}
				} finally {
					await session.destroy()
				}
			}

			if (patches.size > 0) {
				set((cur) => {
					const active = cur.documents.find((d) => d.id === doc.id)
					if (!active) return {}
					const updatedDoc = pushDocHistory(
						{
							...active,
							layers: active.layers.map((l) => {
								const p = patches.get(l.id)
								return p ? { ...l, ...p } : l
							}),
							modifiedAt: Date.now()
						},
						`PDF Quality → ${clampedDpi} DPI`,
						'import'
					)
					return {
						documents: cur.documents.map((d) => (d.id === doc.id ? updatedDoc : d))
					}
				})
				get().showToast(
					`Rendered ${patches.size} PDF page${patches.size > 1 ? 's' : ''} at ${clampedDpi} DPI`,
					'success'
				)
			}
		} catch (err) {
			get().showToast(err instanceof Error ? err.message : 'PDF re-render failed', 'error')
		} finally {
			set({ pdfRerendering: false })
		}
	},
	togglePixelGrid: () => set((s) => ({ pixelGridVisible: !s.pixelGridVisible })),
	toggleOutlineView: () =>
		set((s) => ({
			outlineView: !s.outlineView,
			pixelPreview: !s.outlineView ? false : s.pixelPreview
		})),
	togglePixelPreview: () =>
		set((s) => ({
			pixelPreview: !s.pixelPreview,
			outlineView: !s.pixelPreview ? false : s.outlineView
		})),
	enterVectorIsolation: (layerId, groupId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const layer = doc.layers.find((l) => l.id === layerId)
			if (!layer || layer.locked) return s
			const existingScene = layer.vectorScene ?? resolveLayerVectorScene(layer, doc.brandKit)
			if (!existingScene) return s
			const nextDocs = layer.vectorScene
				? s.documents
				: s.documents.map((d) =>
						d.id !== doc.id
							? d
							: {
									...d,
									selectedLayerId: layerId,
									layers: d.layers.map((l) =>
										l.id === layerId ? { ...l, vectorScene: existingScene } : l
									)
								}
					)
			const cur = s.vectorIsolation
			const groupPath =
				cur && cur.layerId === layerId && groupId
					? [...cur.groupPath, groupId]
					: groupId
						? [groupId]
						: []
			return {
				documents: nextDocs,
				selectedLayerIds: [layerId],
				selectedVectorTargets: [],
				vectorIsolation: {
					layerId,
					groupPath,
					selectedNodeIds: []
				}
			}
		}),
	exitVectorIsolation: (depth) =>
		set((s) => {
			const cur = s.vectorIsolation
			if (!cur) return s
			if (depth === undefined || depth <= 0) {
				return { vectorIsolation: null, selectedVectorTargets: [] }
			}
			return {
				vectorIsolation: {
					...cur,
					groupPath: cur.groupPath.slice(0, depth),
					selectedNodeIds: []
				}
			}
		}),
	selectIsolatedVectorNodes: (nodeIds) =>
		set((s) => {
			if (!s.vectorIsolation) return s
			return {
				vectorIsolation: {
					...s.vectorIsolation,
					selectedNodeIds: nodeIds
				}
			}
		}),
	updateIsolatedVectorNodeColor: (hex, target = 'fill') =>
		set((s) => {
			const iso = s.vectorIsolation
			if (!iso || iso.selectedNodeIds.length === 0) return s
			const doc = getActiveDocument(s)
			const layer = doc.layers.find((l) => l.id === iso.layerId)
			const baseScene =
				layer?.vectorScene ?? (layer ? resolveLayerVectorScene(layer, doc.brandKit) : null)
			if (!layer || !baseScene) return s
			let nextScene = baseScene
			for (const nid of iso.selectedNodeIds) {
				nextScene = updateVectorNodeInScene(nextScene, nid, (n) =>
					recolorVectorNode(n, hex, target)
				)
			}
			if (nextScene === baseScene) return s
			const nextDoc = pushDocHistory(
				{
					...doc,
					layers: doc.layers.map((l) =>
						l.id === layer.id ? { ...l, ...syncVectorSceneLayerFields(nextScene) } : l
					),
					modifiedAt: Date.now()
				},
				`Recolor Vector ${target === 'stroke' ? 'Stroke' : 'Fill'}`,
				'layer'
			)
			return {
				documents: s.documents.map((d) => (d.id === doc.id ? nextDoc : d))
			}
		}),
	setSelectedVectorTargets: (rawTargets) =>
		set((s) => {
			const targets = dedupeVectorTargets(rawTargets)
			if (targets.length === 0) return { selectedVectorTargets: [] }
			const doc = getActiveDocument(s)
			const layerIds = Array.from(new Set(targets.map((t) => t.layerId))).filter((id) =>
				doc.layers.some((l) => l.id === id)
			)
			const primaryId = layerIds[layerIds.length - 1] ?? doc.selectedLayerId
			return {
				...updateActiveDoc(s, (d) => ({ ...d, selectedLayerId: primaryId })),
				selectedLayerIds: layerIds,
				selectedVectorTargets: targets
			}
		}),
	toggleVectorTargetSelection: (target) =>
		set((s) => {
			const doc = getActiveDocument(s)
			// Seed from currently selected layer(s) if transitioning from normal layer selection into Ctrl+Shift+Click cross-group selection
			let base = s.selectedVectorTargets
			if (base.length === 0) {
				const selLayerIds = getSelectedLayerIds(s)
				const seed: import('../lib/vector/vectorSelection').VectorTargetRef[] = []
				for (const lid of selLayerIds) {
					if (lid === target.layerId && target.kind === 'node') continue
					const l = doc.layers.find((it) => it.id === lid)
					if (l && isVectorCapableLayer(l, doc.brandKit)) {
						seed.push({ kind: 'layer', layerId: lid })
					}
				}
				base = seed
			}
			const exists = base.some((t) => sameVectorTarget(t, target))
			const next = exists
				? base.filter((t) => !sameVectorTarget(t, target))
				: dedupeVectorTargets([...base, target])
			const layerIds = Array.from(new Set(next.map((t) => t.layerId)))
			const primaryId = layerIds[layerIds.length - 1] ?? doc.selectedLayerId
			return {
				...updateActiveDoc(s, (d) => ({ ...d, selectedLayerId: primaryId })),
				selectedLayerIds: layerIds.length > 0 ? layerIds : s.selectedLayerIds,
				selectedVectorTargets: next
			}
		}),
	clearVectorTargets: () => set({ selectedVectorTargets: [] }),
	translateSelectedVectorTargets: (dArtX, dArtY, commit = true) =>
		set((s) => {
			if (s.selectedVectorTargets.length === 0) return s
			if (Math.abs(dArtX) < 1e-4 && Math.abs(dArtY) < 1e-4) return s
			const doc = getActiveDocument(s)
			const nodeTargetsByLayer = new Map<string, string[]>()
			const wholeLayerIds = new Set<string>()
			for (const t of s.selectedVectorTargets) {
				if (t.kind === 'layer') wholeLayerIds.add(t.layerId)
				else {
					const list = nodeTargetsByLayer.get(t.layerId) ?? []
					list.push(t.nodeId)
					nodeTargetsByLayer.set(t.layerId, list)
				}
			}
			let changed = false
			const nextLayers = doc.layers.map((l) => {
				if (l.locked) return l
				if (wholeLayerIds.has(l.id)) {
					changed = true
					return { ...l, x: l.x + dArtX, y: l.y + dArtY }
				}
				const nids = nodeTargetsByLayer.get(l.id)
				if (!nids || nids.length === 0) return l
				const baseScene = l.vectorScene ?? resolveLayerVectorScene(l, doc.brandKit)
				if (!baseScene) return l
				let nextScene = baseScene
				for (const nid of nids) {
					nextScene = translateVectorNodeByArtDelta(l, nextScene, nid, dArtX, dArtY)
				}
				if (nextScene === baseScene) return l
				changed = true
				return reframeVectorSceneLayer(l, nextScene)
			})
			if (!changed) return s
			const nextDoc: StudioDocument = { ...doc, layers: nextLayers, modifiedAt: Date.now() }
			return {
				documents: s.documents.map((d) =>
					d.id === doc.id
						? commit
							? pushDocHistory(nextDoc, 'Move Vector Object', 'layer')
							: nextDoc
						: d
				)
			}
		}),
	recolorSelectedVectorTargets: (hex, target = 'fill', commit = true) => {
		let changed = false
		set((s) => {
			const doc = getActiveDocument(s)
			const docLayerIds = new Set(doc.layers.map((l) => l.id))
			const validTargets = s.selectedVectorTargets.filter((t) => docLayerIds.has(t.layerId))
			const nodeTargetsByLayer = new Map<string, string[]>()
			const wholeLayerIds = new Set<string>()
			if (validTargets.length > 0) {
				for (const t of validTargets) {
					if (t.kind === 'layer') wholeLayerIds.add(t.layerId)
					else {
						const list = nodeTargetsByLayer.get(t.layerId) ?? []
						list.push(t.nodeId)
						nodeTargetsByLayer.set(t.layerId, list)
					}
				}
			} else {
				for (const id of getSelectedLayerIds(s)) {
					const l = doc.layers.find((it) => it.id === id)
					if (l && !l.locked && (l.shapeSpec || l.vectorScene)) {
						wholeLayerIds.add(l.id)
					}
				}
			}
			if (wholeLayerIds.size === 0 && nodeTargetsByLayer.size === 0) return s

			const nextLayers = doc.layers.map((l) => {
				if (l.locked) return l
				if (wholeLayerIds.has(l.id)) {
					if (l.shapeSpec) {
						changed = true
						const cur = l.shapeSpec
						let nextAppearance = cur.appearance ? structuredClone(cur.appearance) : undefined
						if (nextAppearance) {
							if (target === 'stroke') {
								const sw = Math.max(1, cur.strokeWidth || 2)
								if (nextAppearance.strokes.length === 0) {
									nextAppearance.strokes.push({
										id: makeId('vstrk'),
										visible: true,
										opacity: 1,
										blendMode: 'normal',
										paint: { kind: 'solid', color: hex },
										width: sw,
										align: 'center',
										cap: 'round',
										join: 'round',
										miterLimit: 4
									})
								} else if (nextAppearance.strokes[0]) {
									nextAppearance.strokes[0].visible = true
									nextAppearance.strokes[0].width = Math.max(1, nextAppearance.strokes[0].width)
									nextAppearance.strokes[0].paint = { kind: 'solid', color: hex }
								}
							} else {
								const fo = Math.max(0.01, cur.fillOpacity ?? 1)
								if (nextAppearance.fills.length === 0) {
									nextAppearance.fills.push({
										id: makeId('vfill'),
										visible: true,
										opacity: fo,
										blendMode: 'normal',
										paint: { kind: 'solid', color: hex }
									})
								} else if (nextAppearance.fills[0]) {
									nextAppearance.fills[0].visible = true
									nextAppearance.fills[0].opacity = Math.max(0.01, nextAppearance.fills[0].opacity)
									nextAppearance.fills[0].paint = { kind: 'solid', color: hex }
								}
							}
						}
						const nextSpec =
							target === 'stroke'
								? {
										...cur,
										strokeColor: hex,
										strokeWidth: Math.max(1, cur.strokeWidth || 2),
										...(nextAppearance ? { appearance: nextAppearance } : {})
									}
								: {
										...cur,
										fillColor: hex,
										fillOpacity: Math.max(0.01, cur.fillOpacity ?? 1),
										useGradient: false,
										...(nextAppearance ? { appearance: nextAppearance } : {})
									}
						const svgMarkup = nextSpec.appearance
							? serializeVectorSceneToSvg(shapeSpecToVectorScene(nextSpec))
							: buildVectorShapeSvg(nextSpec)
						return {
							...l,
							shapeSpec: nextSpec,
							svgMarkup,
							srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`
						}
					}
					const sc = l.vectorScene ?? resolveLayerVectorScene(l, doc.brandKit)
					if (!sc) return l
					const recolored: import('../lib/vector/vectorTypes').VectorScene = {
						...sc,
						root: recolorVectorNode(
							sc.root,
							hex,
							target
						) as import('../lib/vector/vectorTypes').VectorGroupNode
					}
					changed = true
					return { ...l, ...syncVectorSceneLayerFields(recolored) }
				}
				const nids = nodeTargetsByLayer.get(l.id)
				if (!nids || nids.length === 0) return l
				const baseScene = l.vectorScene ?? resolveLayerVectorScene(l, doc.brandKit)
				if (!baseScene) return l
				let nextScene = baseScene
				for (const nid of nids) {
					nextScene = updateVectorNodeInScene(nextScene, nid, (n) =>
						recolorVectorNode(n, hex, target)
					)
				}
				if (nextScene === baseScene) return l
				changed = true
				return { ...l, ...syncVectorSceneLayerFields(nextScene) }
			})
			if (!changed) return s
			const nextDoc: StudioDocument = { ...doc, layers: nextLayers, modifiedAt: Date.now() }
			return {
				documents: s.documents.map((d) =>
					d.id === doc.id
						? commit
							? pushDocHistory(
									nextDoc,
									`Recolor Vector ${target === 'stroke' ? 'Stroke' : 'Fill'}`,
									'layer'
								)
							: nextDoc
						: d
				)
			}
		})
		return changed
	},
	deleteSelectedVectorTargets: () => {
		let deletedAny = false
		set((s) => {
			const nodeTargets = s.selectedVectorTargets.filter(
				(t): t is { kind: 'node'; layerId: string; nodeId: string } => t.kind === 'node'
			)
			if (nodeTargets.length === 0) return s
			const doc = getActiveDocument(s)
			const byLayer = new Map<string, Set<string>>()
			for (const t of nodeTargets) {
				const setIds = byLayer.get(t.layerId) ?? new Set<string>()
				setIds.add(t.nodeId)
				byLayer.set(t.layerId, setIds)
			}
			const nextLayers: Layer[] = []
			for (const l of doc.layers) {
				const removeSet = byLayer.get(l.id)
				if (!removeSet || l.locked) {
					nextLayers.push(l)
					continue
				}
				const baseScene = l.vectorScene ?? resolveLayerVectorScene(l, doc.brandKit)
				if (!baseScene) {
					nextLayers.push(l)
					continue
				}
				let nextScene = baseScene
				for (const nid of removeSet) {
					nextScene = updateVectorNodeInScene(nextScene, nid, () => null)
				}
				if (nextScene === baseScene) {
					nextLayers.push(l)
					continue
				}
				deletedAny = true
				if (nextScene.root.children.length > 0) {
					nextLayers.push(reframeVectorSceneLayer(l, nextScene))
				}
			}
			if (!deletedAny) return s
			const nextSel = nextLayers.some((l) => l.id === doc.selectedLayerId)
				? doc.selectedLayerId
				: (nextLayers[nextLayers.length - 1]?.id ?? null)
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, layers: nextLayers, selectedLayerId: nextSel, modifiedAt: Date.now() },
						'Delete Vector Object',
						'layer'
					)
				),
				selectedLayerIds: nextSel ? [nextSel] : [],
				selectedVectorTargets: []
			}
		})
		return deletedAny
	},
	toggleVectorNodeVisibility: (layerId, nodeId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const layer = doc.layers.find((l) => l.id === layerId)
			const baseScene =
				layer?.vectorScene ?? (layer ? resolveLayerVectorScene(layer, doc.brandKit) : null)
			if (!layer || !baseScene) return s
			const nextScene = updateVectorNodeInScene(baseScene, nodeId, (n) => ({
				...n,
				visible: !n.visible
			}))
			if (nextScene === baseScene) return s
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) =>
							l.id === layerId ? { ...l, ...syncVectorSceneLayerFields(nextScene) } : l
						),
						modifiedAt: Date.now()
					},
					'Toggle Vector Object Visibility',
					'layer'
				)
			)
		}),
	toggleVectorNodeLock: (layerId, nodeId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const layer = doc.layers.find((l) => l.id === layerId)
			const baseScene =
				layer?.vectorScene ?? (layer ? resolveLayerVectorScene(layer, doc.brandKit) : null)
			if (!layer || !baseScene) return s
			const nextScene = updateVectorNodeInScene(baseScene, nodeId, (n) => ({
				...n,
				locked: !n.locked
			}))
			if (nextScene === baseScene) return s
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) =>
							l.id === layerId ? { ...l, ...syncVectorSceneLayerFields(nextScene) } : l
						),
						modifiedAt: Date.now()
					},
					'Toggle Vector Object Lock',
					'layer'
				)
			)
		}),
	renameVectorNode: (layerId, nodeId, name) =>
		set((s) => {
			const trimmed = name.trim()
			if (!trimmed) return s
			const doc = getActiveDocument(s)
			const layer = doc.layers.find((l) => l.id === layerId)
			const baseScene =
				layer?.vectorScene ?? (layer ? resolveLayerVectorScene(layer, doc.brandKit) : null)
			if (!layer || !baseScene) return s
			const nextScene = updateVectorNodeInScene(baseScene, nodeId, (n) => ({
				...n,
				name: trimmed
			}))
			if (nextScene === baseScene) return s
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) =>
							l.id === layerId ? { ...l, ...syncVectorSceneLayerFields(nextScene) } : l
						),
						modifiedAt: Date.now()
					},
					'Rename Vector Object',
					'layer'
				)
			)
		}),
	reorderVectorNode: (layerId, nodeId, direction) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const layer = doc.layers.find((l) => l.id === layerId)
			const baseScene =
				layer?.vectorScene ?? (layer ? resolveLayerVectorScene(layer, doc.brandKit) : null)
			if (!layer || !baseScene || layer.locked) return s
			const nextScene = reorderVectorNodeInScene(baseScene, nodeId, direction)
			if (nextScene === baseScene) return s
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) =>
							l.id === layerId ? { ...l, ...syncVectorSceneLayerFields(nextScene) } : l
						),
						modifiedAt: Date.now()
					},
					'Reorder Vector Object',
					'layer'
				)
			)
		}),
	extractVectorNodeToLayer: (layerId, nodeId) => {
		let extractedId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const idx = doc.layers.findIndex((l) => l.id === layerId)
			const groupLayer = idx >= 0 ? doc.layers[idx] : undefined
			if (!groupLayer || groupLayer.locked) return s
			const res = extractNodeFromVectorGroup(groupLayer, nodeId, doc.brandKit)
			if (!res) return s
			extractedId = res.extractedLayer.id
			const nextLayers = [...doc.layers]
			if (res.updatedGroup) {
				nextLayers.splice(idx, 1, res.updatedGroup, res.extractedLayer)
			} else {
				nextLayers.splice(idx, 1, res.extractedLayer)
			}
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: nextLayers,
							selectedLayerId: res.extractedLayer.id,
							modifiedAt: Date.now()
						},
						`Promote "${res.extractedLayer.name}" to Layer`,
						'layer'
					)
				),
				selectedLayerIds: [res.extractedLayer.id],
				selectedVectorTargets: [],
				toast: {
					id: Date.now(),
					message: `Promoted "${res.extractedLayer.name}" to standalone layer`,
					tone: 'info'
				}
			}
		})
		return extractedId
	},
	absorbLayersIntoVectorGroup: (targetGroupLayerId, incomingLayerIds) => {
		let absorbedCount = 0
		set((s) => {
			const doc = getActiveDocument(s)
			const targetGroup = doc.layers.find((l) => l.id === targetGroupLayerId)
			if (!targetGroup || targetGroup.locked || !isVectorCapableLayer(targetGroup, doc.brandKit)) {
				return s
			}
			const incomingSet = new Set(incomingLayerIds.filter((id) => id !== targetGroupLayerId))
			const incomingOrdered = doc.layers.filter(
				(l) => incomingSet.has(l.id) && !l.locked && isVectorCapableLayer(l, doc.brandKit)
			)
			if (incomingOrdered.length === 0) return s

			let updatedGroup = targetGroup
			const absorbedIds = new Set<string>()
			let lastAddedNodeId: string | null = null
			for (const inc of incomingOrdered) {
				const res = absorbLayerIntoVectorGroup(updatedGroup, inc, doc.brandKit)
				if (res) {
					updatedGroup = res.layer
					absorbedIds.add(inc.id)
					lastAddedNodeId = res.addedNodeId
					absorbedCount++
				}
			}
			if (absorbedCount === 0) return s
			const nextLayers = doc.layers
				.filter((l) => !absorbedIds.has(l.id))
				.map((l) => (l.id === targetGroupLayerId ? updatedGroup : l))
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: nextLayers,
							selectedLayerId: updatedGroup.id,
							modifiedAt: Date.now()
						},
						`Absorb into "${updatedGroup.name}"`,
						'layer'
					)
				),
				selectedLayerIds: [updatedGroup.id],
				selectedVectorTargets: lastAddedNodeId
					? [{ kind: 'node', layerId: updatedGroup.id, nodeId: lastAddedNodeId }]
					: [],
				toast: {
					id: Date.now(),
					message: `Added ${absorbedCount} vector object${absorbedCount > 1 ? 's' : ''} into "${updatedGroup.name}"`,
					tone: 'success'
				}
			}
		})
		return absorbedCount
	},
	ungroupSelectedTarget: () => {
		let handled = false
		set((s) => {
			const doc = getActiveDocument(s)
			// 1. Selected sub-group node inside a Vector Group
			if (s.selectedVectorTargets.length === 1 && s.selectedVectorTargets[0]!.kind === 'node') {
				const ref = s.selectedVectorTargets[0]!
				const parentLayer = doc.layers.find((l) => l.id === ref.layerId)
				const scene = parentLayer
					? (parentLayer.vectorScene ?? resolveLayerVectorScene(parentLayer, doc.brandKit))
					: null
				if (parentLayer && scene && !parentLayer.locked) {
					const found = findVectorNodeById(scene.root, ref.nodeId)
					if (found && found.node.type === 'group') {
						const res = ungroupNodeInScene(scene, ref.nodeId)
						if (res) {
							handled = true
							const updatedLayer = reframeVectorSceneLayer(parentLayer, res.scene)
							return {
								...updateActiveDoc(s, (d) =>
									pushDocHistory(
										{
											...d,
											layers: d.layers.map((l) => (l.id === parentLayer.id ? updatedLayer : l)),
											modifiedAt: Date.now()
										},
										'Ungroup Vector Subgroup',
										'layer'
									)
								),
								selectedVectorTargets: res.childIds.map((nid) => ({
									kind: 'node' as const,
									layerId: parentLayer.id,
									nodeId: nid
								}))
							}
						}
					}
				}
			}

			// 2. Selected top-level Vector Group layer (or multi-child SVG VectorScene) -> promote direct children to standalone layers
			const selLayer = doc.layers.find((l) => l.id === doc.selectedLayerId)
			if (selLayer && !selLayer.locked) {
				const scene = resolveLayerVectorScene(selLayer, doc.brandKit)
				const canPromoteVector =
					isVectorGroupLayer(selLayer) ||
					Boolean(scene && !selLayer.shapeSpec && scene.root.children.length > 1)
				if (canPromoteVector) {
					const promoted = ungroupVectorGroupLayer(selLayer, doc.brandKit)
					if (promoted.length > 0) {
						handled = true
						const idx = doc.layers.findIndex((l) => l.id === selLayer.id)
						const nextLayers = [...doc.layers]
						nextLayers.splice(idx, 1, ...promoted)
						const promotedIds = promoted.map((l) => l.id)
						return {
							...updateActiveDoc(s, (d) =>
								pushDocHistory(
									{
										...d,
										layers: nextLayers,
										selectedLayerId: promotedIds[promotedIds.length - 1] ?? null,
										modifiedAt: Date.now()
									},
									'Ungroup Vector Group',
									'layer'
								)
							),
							selectedLayerIds: promotedIds,
							selectedVectorTargets: [],
							vectorIsolation:
								s.vectorIsolation?.layerId === selLayer.id ? null : s.vectorIsolation,
							toast: {
								id: Date.now(),
								message: `Promoted ${promoted.length} vector layer${promoted.length > 1 ? 's' : ''}`,
								tone: 'info'
							}
						}
					}
				}
			}

			// 3. Fallback: standard LayerGroup folder
			const groupId = selLayer?.groupId
			if (groupId) {
				handled = true
				return updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							groups: (d.groups ?? []).filter((g) => g.id !== groupId),
							layers: d.layers.map((l) =>
								l.groupId === groupId ? { ...l, groupId: undefined } : l
							)
						},
						'Ungroup Layers',
						'layer'
					)
				)
			}
			return s
		})
		return handled
	},
	addVectorSceneLayer: ({ name, scene, x, y, width, height }) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const inlineSvg = serializeVectorSceneToSvg(scene)
			const newLayer: Layer = {
				id: makeId('vec'),
				name,
				kind: 'svg',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				x: Math.round(x),
				y: Math.round(y),
				width: Math.max(1, Math.round(width)),
				height: Math.max(1, Math.round(height)),
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: 0.25,
				vectorScene: scene,
				svgMarkup: inlineSvg,
				srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(inlineSvg)}`,
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {},
				enabledModules: ['shape']
			}
			const nextDoc = pushDocHistory(
				{
					...doc,
					layers: [...doc.layers, newLayer],
					selectedLayerId: newLayer.id,
					modifiedAt: Date.now()
				},
				`Add Vector "${name}"`,
				'layer'
			)
			return {
				documents: s.documents.map((d) => (d.id === doc.id ? nextDoc : d)),
				selectedLayerIds: [newLayer.id]
			}
		}),

	setAutosaveState: (autosaveState) => set({ autosaveState }),

	hydrateWorkspace: (slice, savedAt) =>
		set((s) => {
			const activeDoc =
				slice.documents.find((d) => d.id === slice.activeDocId) ?? slice.documents[0]
			const lights = activeDoc?.relight.lights ?? []
			const selectedLightId = lights.some((l) => l.id === slice.selectedLightId)
				? slice.selectedLightId
				: (lights[0]?.id ?? null)
			return {
				...slice,
				...syncDockDerived(s.dockLayout, false),
				viewportLayout: syncLayoutWithDocuments(
					s.viewportLayout,
					slice.documents.map((d) => d.id),
					activeDoc?.id ?? slice.activeDocId
				),
				activeDocId: activeDoc?.id ?? slice.activeDocId,
				workspaceMode: normalizeLegacyWorkspaceMode(slice.workspaceMode),
				activeTool: (() => {
					const norm = normalizeLegacyToolId(slice.activeTool)
					return norm === 'crop' ? 'select' : norm
				})(),
				selectedLayerIds: activeDoc?.selectedLayerId ? [activeDoc.selectedLayerId] : [],
				selectedLightId,
				cropRect: null,
				workspaceHydrated: true,
				busyJob: null,
				abortController: null,
				lastError: null,
				fitRequestSeq: s.fitRequestSeq + 1,
				autosaveState: savedAt ? { status: 'saved', savedAt } : { status: 'idle', savedAt: null },
				statusMessage: `Restored ${activeDoc?.name ?? 'workspace'}`
			}
		}),

	replaceWithDemo: async (kind) => {
		try {
			const rawDoc =
				kind === 'mug'
					? await createMugRelightDemo()
					: kind === 'sol'
						? await createSolPosterDemo()
						: kind === 'neon'
							? await createNocturneNeonDemo()
							: kind === 'sticker'
								? await createFieldGuideStickerDemo()
								: kind === 'zine'
									? await createAtelierZineDemo()
									: createBlankDocument('Untitled Canvas', '1:1', '1K', '#f6f3ec')
			const doc: StudioDocument = {
				...rawDoc,
				timeline: ensureDocumentTimeline(rawDoc),
				snapshots: ensureInitialSnapshot(rawDoc.snapshots, snapshotFromDoc(rawDoc))
			}

			set((s) => {
				const targetPanel =
					kind === 'mug'
						? 'relight'
						: kind === 'zine'
							? 'preflight'
							: kind === 'sol' || kind === 'neon' || kind === 'sticker'
								? 'layer'
								: 'color'
				const nextDock =
					kind === 'zine'
						? createDockPreset('editorial')
						: activateDockPanel(s.dockLayout, targetPanel, { unhideColumn: false })
				return {
					documents: [doc],
					activeDocId: doc.id,
					selectedLayerIds: doc.selectedLayerId ? [doc.selectedLayerId] : [],
					workspaceMode: 'compose',
					activeTool: kind === 'mug' ? 'light' : 'select',
					cropRect: null,
					compareSnapshotId: null,
					timelinePlaying: false,
					inspectorTab: kind === 'mug' ? 'relight' : 'ai',
					...syncDockDerived(nextDock),
					viewportLayout: syncLayoutWithDocuments(s.viewportLayout, [doc.id], doc.id),
					viewChannel: 'composite',
					selectedLightId: doc.relight.lights[0]?.id ?? null,
					usageLedger: [],
					sessionSpendUsd: 0,
					workspaceHydrated: true,
					autosaveState: { status: 'idle', savedAt: null },
					cleanSyncSeq: s.cleanSyncSeq + 1,
					fitRequestSeq: s.fitRequestSeq + 1,
					statusMessage: `Reset workspace to ${doc.name}`
				}
			})
		} catch (err) {
			set({
				lastError: err instanceof Error ? err.message : 'Failed to reset workspace'
			})
		}
	},

	initDemo: async (kind) => {
		try {
			const rawDoc =
				kind === 'mug'
					? await createMugRelightDemo()
					: kind === 'sol'
						? await createSolPosterDemo()
						: kind === 'neon'
							? await createNocturneNeonDemo()
							: kind === 'sticker'
								? await createFieldGuideStickerDemo()
								: kind === 'zine'
									? await createAtelierZineDemo()
									: createBlankDocument('Untitled Canvas', '1:1', '1K', '#f6f3ec')
			const doc: StudioDocument = {
				...rawDoc,
				timeline: ensureDocumentTimeline(rawDoc),
				snapshots: ensureInitialSnapshot(rawDoc.snapshots, snapshotFromDoc(rawDoc))
			}

			set((s) => {
				const existing = s.documents.find((d) => d.id === doc.id)
				const nextDocs = existing
					? s.documents.map((d) => (d.id === doc.id ? doc : d))
					: [...s.documents.filter((d) => d.layers.length > 0 || d.id !== initialBlank.id), doc]
				const targetPanel =
					kind === 'mug'
						? 'relight'
						: kind === 'zine'
							? 'preflight'
							: kind === 'sol' || kind === 'neon' || kind === 'sticker'
								? 'layer'
								: 'color'
				const nextDock =
					kind === 'zine'
						? createDockPreset('editorial')
						: activateDockPanel(s.dockLayout, targetPanel, { unhideColumn: false })
				return {
					documents: nextDocs,
					activeDocId: doc.id,
					selectedLayerIds: doc.selectedLayerId ? [doc.selectedLayerId] : [],
					workspaceMode: 'compose',
					activeTool: kind === 'mug' ? 'light' : 'select',
					cropRect: null,
					inspectorTab: kind === 'mug' ? 'relight' : 'ai',
					...syncDockDerived(nextDock),
					viewportLayout: syncLayoutWithDocuments(
						s.viewportLayout,
						nextDocs.map((d) => d.id),
						doc.id
					),
					selectedLightId: doc.relight.lights[0]?.id ?? null,
					fitRequestSeq: s.fitRequestSeq + 1,
					statusMessage: `Loaded ${doc.name}`
				}
			})
		} catch (err) {
			set({
				lastError: err instanceof Error ? err.message : 'Failed to load demo project'
			})
		}
	},

	addDocument: (doc) =>
		set((s) => {
			const sole = s.documents.length === 1 ? s.documents[0] : null
			const replaceUntouchedBlank =
				sole !== null &&
				sole.layers.length === 0 &&
				sole.history.length <= 1 &&
				!sole.sourceFileName &&
				(sole.name === 'Untitled Canvas' || sole.name === 'ImageLab Studio')
			const nextDocs = replaceUntouchedBlank ? [doc] : [...s.documents, doc]
			return {
				documents: nextDocs,
				activeDocId: doc.id,
				viewportLayout: syncLayoutWithDocuments(
					s.viewportLayout,
					nextDocs.map((d) => d.id),
					doc.id
				),
				selectedLayerIds: doc.selectedLayerId ? [doc.selectedLayerId] : [],
				selectedVectorTargets: [],
				vectorIsolation: null,
				selectedLightId: doc.relight.lights[0]?.id ?? null,
				cropRect: null,
				fitRequestSeq: s.fitRequestSeq + 1,
				statusMessage: `Opened ${doc.name}`
			}
		}),

	replaceDocument: (doc) =>
		set((s) => ({
			documents: s.documents.map((d) => (d.id === doc.id ? doc : d)),
			selectedLayerIds:
				s.activeDocId === doc.id && doc.selectedLayerId ? [doc.selectedLayerId] : s.selectedLayerIds
		})),

	switchDocument: (docId) =>
		set((s) => {
			const target = s.documents.find((d) => d.id === docId)
			if (!target) return {}
			return {
				activeDocId: docId,
				viewportLayout: syncLayoutWithDocuments(
					s.viewportLayout,
					s.documents.map((d) => d.id),
					docId
				),
				selectedLayerIds: target.selectedLayerId ? [target.selectedLayerId] : [],
				selectedVectorTargets: [],
				vectorIsolation: null,
				selectedLightId: target.relight.lights[0]?.id ?? null,
				cropRect: null,
				compareSnapshotId: null,
				timelinePlaying: false,
				fitRequestSeq: s.fitRequestSeq + 1
			}
		}),

	closeDocument: (docId) => {
		clearDocFileHandle(docId)
		set((s) => {
			if (s.documents.length <= 1) {
				const blank = createBlankDocument('Untitled Canvas', '1:1', '1K', '#f6f3ec')
				return {
					documents: [blank],
					activeDocId: blank.id,
					viewportLayout: syncLayoutWithDocuments(s.viewportLayout, [blank.id], blank.id),
					selectedLayerIds: [],
					selectedVectorTargets: [],
					vectorIsolation: null,
					selectedLightId: null,
					cropRect: null,
					fitRequestSeq: s.fitRequestSeq + 1
				}
			}
			const remaining = s.documents.filter((d) => d.id !== docId)
			const nextActive =
				s.activeDocId === docId ? remaining[remaining.length - 1].id : s.activeDocId
			const activeTarget = remaining.find((d) => d.id === nextActive) ?? remaining[0]
			return {
				documents: remaining,
				activeDocId: nextActive,
				viewportLayout: syncLayoutWithDocuments(
					s.viewportLayout,
					remaining.map((d) => d.id),
					nextActive
				),
				selectedLayerIds: activeTarget?.selectedLayerId ? [activeTarget.selectedLayerId] : [],
				selectedLightId: activeTarget?.relight.lights[0]?.id ?? null,
				cropRect: null,
				fitRequestSeq: s.fitRequestSeq + 1
			}
		})
	},

	closeDocuments: (docIds) => {
		if (docIds.length === 0) return
		const closeSet = new Set(docIds)
		for (const id of docIds) clearDocFileHandle(id)
		set((s) => {
			const remaining = s.documents.filter((d) => !closeSet.has(d.id))
			if (remaining.length === 0) {
				const blank = createBlankDocument('Untitled Canvas', '1:1', '1K', '#f6f3ec')
				return {
					documents: [blank],
					activeDocId: blank.id,
					viewportLayout: syncLayoutWithDocuments(s.viewportLayout, [blank.id], blank.id),
					selectedLayerIds: [],
					selectedVectorTargets: [],
					vectorIsolation: null,
					selectedLightId: null,
					cropRect: null,
					fitRequestSeq: s.fitRequestSeq + 1
				}
			}
			const activeKept = remaining.some((d) => d.id === s.activeDocId)
			const nextActive = activeKept ? s.activeDocId : remaining[remaining.length - 1]!.id
			const activeTarget = remaining.find((d) => d.id === nextActive) ?? remaining[0]
			return {
				documents: remaining,
				activeDocId: nextActive,
				viewportLayout: syncLayoutWithDocuments(
					s.viewportLayout,
					remaining.map((d) => d.id),
					nextActive
				),
				selectedLayerIds: activeTarget?.selectedLayerId ? [activeTarget.selectedLayerId] : [],
				selectedLightId: activeTarget?.relight.lights[0]?.id ?? null,
				cropRect: activeKept ? s.cropRect : null,
				fitRequestSeq: s.fitRequestSeq + 1
			}
		})
	},

	duplicateDocument: (docId) =>
		set((s) => {
			const idx = s.documents.findIndex((d) => d.id === docId)
			if (idx === -1) return {}
			const source = s.documents[idx]!
			const copy = structuredClone(source)
			copy.id = detId('doc', `${source.name}-copy-${Date.now()}`)
			copy.name = `${source.name} Copy`
			delete copy.sourceFileName
			delete copy.lastSavedAt
			copy.modifiedAt = Date.now()
			const nextDocs = [...s.documents.slice(0, idx + 1), copy, ...s.documents.slice(idx + 1)]
			return {
				documents: nextDocs,
				activeDocId: copy.id,
				viewportLayout: syncLayoutWithDocuments(
					s.viewportLayout,
					nextDocs.map((d) => d.id),
					copy.id
				),
				selectedLayerIds: copy.selectedLayerId ? [copy.selectedLayerId] : [],
				selectedLightId: copy.relight.lights[0]?.id ?? null,
				cropRect: null,
				fitRequestSeq: s.fitRequestSeq + 1,
				statusMessage: `Duplicated ${source.name}`
			}
		}),

	markDocumentSaved: (docId, fileName) =>
		set((s) => ({
			documents: s.documents.map((d) =>
				d.id === docId
					? { ...d, lastSavedAt: d.modifiedAt, sourceFileName: fileName ?? d.sourceFileName }
					: d
			)
		})),

	renameDocument: (docId, name) =>
		set((s) => ({
			documents: s.documents.map((d) =>
				d.id === docId ? { ...d, name: name.trim() || d.name, modifiedAt: Date.now() } : d
			)
		})),

	setWorkspaceMode: (rawMode) =>
		set((s) => {
			const mode = normalizeLegacyWorkspaceMode(rawMode)
			const savedMap = {
				...s.dockLayoutsByWorkflow,
				[s.workspaceMode]: s.dockLayout
			}
			const restoredForTarget =
				savedMap[mode] ?? createDockPreset(getDefaultDockPresetForWorkflow(mode))
			const targetPanel = mode === 'generate' ? 'ai' : mode === 'shoot' ? 'grading' : null
			const nextDock = targetPanel
				? activateDockPanel(restoredForTarget, targetPanel, { unhideColumn: false })
				: restoredForTarget
			const nextMap = { ...savedMap, [mode]: nextDock }
			saveWorkflowDockLayouts(nextMap)

			const nextTool = isToolAvailableInWorkflow(s.activeTool, mode) ? s.activeTool : 'select'
			return {
				workspaceMode: mode,
				inspectorTab: mode === 'generate' ? 'ai' : s.inspectorTab,
				dockLayoutsByWorkflow: nextMap,
				...syncDockDerived(nextDock),
				activeTool: nextTool,
				cropRect: nextTool === 'crop' ? s.cropRect : null,
				pickingWhiteBalance: false
			}
		}),

	setActiveTool: (rawTool) =>
		set((s) => {
			const tool = normalizeLegacyToolId(rawTool)
			const doc = getActiveDocument(s)
			const ratio = parseCropAspect(s.cropAspect)
			const nextCropRect =
				tool === 'crop'
					? (s.cropRect ??
						(ratio
							? fitCropRectToAspect(doc.width, doc.height, ratio)
							: { x: 0, y: 0, width: doc.width, height: doc.height }))
					: null
			const syncedShape =
				tool === 'marquee'
					? s.marqueeKind
					: tool === 'lasso'
						? s.lassoKind
						: tool === 'smart-select'
							? s.smartSelectKind
							: s.marqueeShape
			const selLayer = doc.layers.find((l) => l.id === doc.selectedLayerId)
			const selGraphKind = selLayer?.vectorScene?.root.graphSpec?.kind
			const ensurePerspDocs =
				tool === 'perspective-grid' && (!doc.perspectiveGrid || !doc.perspectiveGrid.visible)
					? updateActiveDoc(s, (d) => ({
							...d,
							perspectiveGrid: d.perspectiveGrid
								? { ...d.perspectiveGrid, visible: true }
								: createDefaultPerspectiveGrid(d.width, d.height, '2-point')
						}))
					: {}
			return {
				...ensurePerspDocs,
				activeTool: tool,
				marqueeShape: syncedShape,
				cropRect: nextCropRect,
				shapeBuilderActive: tool === 'shape-builder',
				widthToolActive: tool === 'width',
				vectorMeshMode: tool === 'mesh',
				livePaintActive: tool === 'live-paint',
				...(tool === 'live-paint' ? { fillToolMode: 'bucket' as const } : {}),
				...(tool === 'graph' && selGraphKind ? { activeGraphKind: selGraphKind } : {}),
				...(tool !== 'blend' ? { blendPickFirstLayerId: null } : {}),
				...(tool !== 'mesh' ? { selectedMeshVertexId: null } : {}),
				...(tool !== 'touch-type' ? { selectedGlyphIndex: null } : {}),
				...(tool !== 'direct-select' && tool !== 'pen' ? { selectedNodeIds: [] } : {})
			}
		}),

	setViewChannel: (ch) => set({ viewChannel: ch }),
	toggleInspectChannel: (ch, layerId) =>
		set((s) => {
			const doc = s.documents.find((d) => d.id === s.activeDocId)
			if (layerId && doc && doc.selectedLayerId !== layerId) {
				const nextDocs = updateActiveDoc(s, (d) => ({ ...d, selectedLayerId: layerId }))
				return { ...nextDocs, viewChannel: ch }
			}
			return { viewChannel: s.viewChannel === ch ? 'composite' : ch }
		}),
	setInspectSoloSelected: (inspectSoloSelected) => set({ inspectSoloSelected }),
	setDepthColormap: (depthColormap) => set({ depthColormap }),
	setNormalDiagOverlay: (normalDiagOverlay) => set({ normalDiagOverlay }),
	setInspectOverlayOpacity: (opacity) =>
		set({ inspectOverlayOpacity: Math.min(1, Math.max(0.1, opacity)) }),
	setWipeEnabled: (enabled) => set({ wipeEnabled: enabled }),
	setWipeX: (x) => set({ wipeX: Math.min(0.98, Math.max(0.02, x)) }),
	setWipeMode: (mode) => set({ wipeMode: mode }),
	setAiAction: (aiAction) => set({ aiAction }),
	setAiInputSource: (aiInputSource) => set({ aiInputSource }),
	setInspectorTab: (tab) =>
		set((s) => ({
			inspectorTab: tab,
			...syncDockDerived(activateDockPanel(s.dockLayout, tab, { unhideColumn: true }))
		})),
	setActiveOpCard: (activeOpCard) => set({ activeOpCard }),
	setFocusedLayerModule: (focusedLayerModule) => set({ focusedLayerModule }),
	setLeftPanelOpen: (open) =>
		set((s) => ({
			...syncDockDerived(setDockColumnMode(s.dockLayout, 'left', open ? 'expanded' : 'hidden'))
		})),
	setRightPanelOpen: (open) =>
		set((s) => ({
			...syncDockDerived(setDockColumnMode(s.dockLayout, 'right', open ? 'expanded' : 'hidden'))
		})),
	moveDockTab: (panelId, target) =>
		set((s) => ({ ...syncDockDerived(moveDockTab(s.dockLayout, panelId, target)) })),
	activateDockPanel: (panelId, opts) =>
		set((s) => ({
			...syncDockDerived(activateDockPanel(s.dockLayout, panelId, opts)),
			...(panelId === 'ai' || panelId === 'layer' || panelId === 'relight' || panelId === 'refs'
				? { inspectorTab: panelId }
				: {})
		})),
	toggleDockPanel: (panelId) =>
		set((s) => ({ ...syncDockDerived(toggleDockPanel(s.dockLayout, panelId)) })),
	closeDockPanel: (panelId) =>
		set((s) => ({ ...syncDockDerived(removeDockPanel(s.dockLayout, panelId)) })),
	setDockColumnMode: (side, mode) =>
		set((s) => ({ ...syncDockDerived(setDockColumnMode(s.dockLayout, side, mode)) })),
	toggleDockIconFlyout: (side, panelId) =>
		set((s) => ({
			...syncDockDerived(toggleDockIconFlyout(s.dockLayout, side, panelId), false)
		})),
	setDockColumnWidth: (side, width) =>
		set((s) => ({ ...syncDockDerived(setDockColumnWidth(s.dockLayout, side, width)) })),
	setDockGroupActiveTab: (side, groupId, panelId) =>
		set((s) => ({
			...syncDockDerived(setDockGroupActiveTab(s.dockLayout, side, groupId, panelId)),
			...(panelId === 'ai' || panelId === 'layer' || panelId === 'relight' || panelId === 'refs'
				? { inspectorTab: panelId }
				: {})
		})),
	setDockGroupCollapsed: (side, groupId, collapsed) =>
		set((s) => ({
			...syncDockDerived(setDockGroupCollapsed(s.dockLayout, side, groupId, collapsed))
		})),
	resizeDockGroupSplit: (side, upperIndex, upperWeight, lowerWeight) =>
		set((s) => ({
			...syncDockDerived(
				resizeDockGroupSplit(s.dockLayout, side, upperIndex, upperWeight, lowerWeight)
			)
		})),
	updateFloatingDock: (floatingId, patch) =>
		set((s) => ({
			...syncDockDerived(updateFloatingDock(s.dockLayout, floatingId, patch)),
			...(patch.activeTab &&
			(patch.activeTab === 'ai' ||
				patch.activeTab === 'layer' ||
				patch.activeTab === 'relight' ||
				patch.activeTab === 'refs')
				? { inspectorTab: patch.activeTab }
				: {})
		})),
	bringFloatingDockToFront: (floatingId) =>
		set((s) => ({
			...syncDockDerived(bringFloatingDockToFront(s.dockLayout, floatingId), false)
		})),
	closeFloatingDock: (floatingId) =>
		set((s) => ({ ...syncDockDerived(closeFloatingDock(s.dockLayout, floatingId)) })),
	applyDockWorkspacePreset: (preset) =>
		set(() => ({
			...syncDockDerived(createDockPreset(preset))
		})),
	resetDockLayout: () => {
		void closeAllDetachedStudioWindows()
		saveDetachedPanelPrefs([])
		set((s) => ({
			...syncDockDerived(createDockPreset('essentials')),
			viewportLayout: arrangeDocumentsLayout(
				s.viewportLayout,
				'consolidate',
				s.documents.map((d) => d.id),
				s.activeDocId
			)
		}))
	},
	toggleZenMode: () =>
		set((s) => {
			const next: DockLayoutState = { ...s.dockLayout, zenMode: !s.dockLayout.zenMode }
			return { ...syncDockDerived(next, false) }
		}),
	toggleSideDocks: () =>
		set((s) => {
			const next: DockLayoutState = {
				...s.dockLayout,
				zenMode: false,
				docksHidden: !s.dockLayout.docksHidden
			}
			return { ...syncDockDerived(next) }
		}),
	setTimelineVisible: (visible) =>
		set((s) => {
			const next: DockLayoutState = { ...s.dockLayout, timelineVisible: visible }
			return { ...syncDockDerived(next) }
		}),
	focusViewportPane: (paneId, viewId) =>
		set((s) => {
			const res = focusPaneOrView(s.viewportLayout, paneId, viewId)
			const nextDocId = res.activeDocId
			if (nextDocId && nextDocId !== s.activeDocId) {
				const target = s.documents.find((d) => d.id === nextDocId)
				return {
					viewportLayout: res.layout,
					activeDocId: nextDocId,
					selectedLayerIds: target?.selectedLayerId ? [target.selectedLayerId] : [],
					selectedLightId: target?.relight.lights[0]?.id ?? null,
					cropRect: null
				}
			}
			return { viewportLayout: res.layout }
		}),
	setDocViewChannelOverride: (viewId, channel) =>
		set((s) => ({
			viewportLayout: setDocViewChannelOverrideLayout(s.viewportLayout, viewId, channel)
		})),
	moveDocViewTab: (viewId, target) =>
		set((s) => {
			const loc = findViewLocation(s.viewportLayout, viewId)
			const movedDocId = loc && loc.where !== 'detached' ? loc.tab.docId : s.activeDocId
			const nextLayout = moveDocViewTabLayout(s.viewportLayout, viewId, target)
			const docTarget = s.documents.find((d) => d.id === movedDocId)
			return {
				viewportLayout: nextLayout,
				activeDocId: movedDocId,
				...(docTarget && movedDocId !== s.activeDocId
					? {
							selectedLayerIds: docTarget.selectedLayerId ? [docTarget.selectedLayerId] : [],
							selectedLightId: docTarget.relight.lights[0]?.id ?? null
						}
					: {})
			}
		}),
	closeDocView: (viewId) => {
		const st = get()
		const loc = findViewLocation(st.viewportLayout, viewId)
		if (!loc) return
		const docId = loc.where === 'detached' ? loc.record.docId : loc.tab.docId
		if (!docId) return
		const totalViews = getDocViewCount(st.viewportLayout, docId)
		if (totalViews > 1) {
			// Duplicate mirror view — close only this view without closing the underlying document
			set((s) => ({ viewportLayout: closeDocViewLayout(s.viewportLayout, viewId) }))
			return
		}
		st.closeDocument(docId)
	},
	openDuplicateDocView: (docId, placement = 'split-right') =>
		set((s) => {
			if (!s.documents.some((d) => d.id === docId)) return {}
			const res = openDuplicateDocViewLayout(s.viewportLayout, docId, placement)
			return {
				viewportLayout: res.layout,
				activeDocId: docId,
				toast: { id: Date.now(), message: 'Opened live mirror view', tone: 'info' }
			}
		}),
	arrangeDocuments: (preset) =>
		set((s) => ({
			viewportLayout: arrangeDocumentsLayout(
				s.viewportLayout,
				preset,
				s.documents.map((d) => d.id),
				s.activeDocId
			)
		})),
	resizeViewportSplit: (splitId, ratio) =>
		set((s) => ({ viewportLayout: resizeSplitRatio(s.viewportLayout, splitId, ratio) })),
	updateFloatingDocWindow: (floatingId, patch) =>
		set((s) => ({
			viewportLayout: updateFloatingDocWindowLayout(s.viewportLayout, floatingId, patch)
		})),
	bringFloatingDocToFront: (floatingId) =>
		set((s) => ({
			viewportLayout: bringFloatingDocToFrontLayout(s.viewportLayout, floatingId)
		})),
	popOutDocView: async (viewId, bounds) => {
		const st = get()
		const loc = findViewLocation(st.viewportLayout, viewId)
		if (!loc || loc.where === 'detached') return
		const doc = st.documents.find((d) => d.id === loc.tab.docId)
		if (!doc) return
		const safeId = viewId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) || `v${Date.now()}`
		const label = `imagelab-view-${safeId}`
		const width = Math.max(480, Math.round(bounds?.width ?? 920))
		const height = Math.max(360, Math.round(bounds?.height ?? 680))
		const urlPath = buildDetachedWindowUrl({
			kind: 'view',
			label,
			docId: doc.id,
			viewId,
			colorScheme: st.settings.colorScheme
		})
		const ok = await openDetachedStudioWindow({
			label,
			urlPath,
			title: `${doc.name} — ImageLab`,
			x: bounds?.x,
			y: bounds?.y,
			width,
			height,
			preferSide: bounds?.preferSide,
			autoMaximize: bounds?.autoMaximize ?? true
		})
		if (!ok) {
			st.showToast('Pop-out window was blocked by browser popup settings', 'error')
			return
		}
		set((s) => {
			const res = detachViewToOsWindow(s.viewportLayout, viewId, {
				label,
				x: bounds?.x,
				y: bounds?.y,
				width,
				height
			})
			const nextTab = getPaneActiveTab(res.layout, res.layout.activePaneId)
			const nextActiveDoc = nextTab ? s.documents.find((d) => d.id === nextTab.docId) : undefined
			if (!nextActiveDoc || nextActiveDoc.id === s.activeDocId) {
				return { viewportLayout: res.layout }
			}
			const nextLight = nextActiveDoc.relight.lights[0]?.id ?? null
			return {
				viewportLayout: res.layout,
				activeDocId: nextActiveDoc.id,
				selectedLayerIds: nextActiveDoc.selectedLayerId ? [nextActiveDoc.selectedLayerId] : [],
				selectedLightId: nextLight
			}
		})
	},
	popOutPanelGroup: async (panels, activePanel, bounds) => {
		const st = get()
		if (panels.length === 0) return
		const safeId = `${activePanel}-${Date.now().toString(36).slice(-5)}`
		const label = `imagelab-panel-${safeId}`
		const width = Math.max(280, Math.round(bounds?.width ?? 320))
		const height = Math.max(320, Math.round(bounds?.height ?? 560))
		const urlPath = buildDetachedWindowUrl({
			kind: 'panel',
			label,
			panels,
			activePanel,
			colorScheme: st.settings.colorScheme
		})
		const ok = await openDetachedStudioWindow({
			label,
			urlPath,
			title: `ImageLab — ${activePanel.toUpperCase()}`,
			x: bounds?.x,
			y: bounds?.y,
			width,
			height,
			preferSide: bounds?.preferSide,
			autoMaximize: bounds?.autoMaximize ?? false
		})
		if (!ok) {
			st.showToast('Pop-out window was blocked by browser popup settings', 'error')
			return
		}
		set((s) => {
			let nextDock = s.dockLayout
			for (const p of panels) nextDock = removeDockPanel(nextDock, p)
			const nextViewport = upsertDetachedWindow(s.viewportLayout, {
				label,
				kind: 'panel',
				panels: [...panels],
				activePanel,
				x: bounds?.x,
				y: bounds?.y,
				width,
				height
			})
			saveDetachedPanelPrefs(nextViewport.detached)
			return {
				...syncDockDerived(nextDock),
				viewportLayout: nextViewport
			}
		})
	},
	reDockDetachedWindow: async (label, kind, opts) => {
		await closeDetachedStudioWindow(label)
		set((s) => {
			if (kind === 'view') {
				const nextVp = reDockDetachedView(s.viewportLayout, label, true)
				return { viewportLayout: nextVp }
			}
			const existing = s.viewportLayout.detached.find((d) => d.label === label)
			const panels = opts?.panels ?? existing?.panels ?? []
			let nextDock = s.dockLayout
			for (const p of panels) {
				nextDock = activateDockPanel(nextDock, p, { unhideColumn: true })
			}
			const nextVp = removeDetachedWindow(s.viewportLayout, label)
			saveDetachedPanelPrefs(nextVp.detached)
			return {
				...syncDockDerived(nextDock),
				viewportLayout: nextVp
			}
		})
	},
	handleDetachedWindowClosed: (label, kind, bounds) =>
		set((s) => {
			if (kind === 'view') {
				return { viewportLayout: reDockDetachedView(s.viewportLayout, label, false) }
			}
			// Panel window closed via OS X — remove from active detached list (and update saved prefs)
			const nextVp = removeDetachedWindow(s.viewportLayout, label)
			if (bounds) {
				saveDetachedPanelPrefs(nextVp.detached)
			}
			return { viewportLayout: nextVp }
		}),
	bringAllDetachedWindowsHome: async () => {
		await closeAllDetachedStudioWindows()
		set((s) => {
			let nextVp = s.viewportLayout
			let nextDock = s.dockLayout
			for (const rec of s.viewportLayout.detached) {
				if (rec.kind === 'view') {
					nextVp = reDockDetachedView(nextVp, rec.label, false)
				} else if (rec.panels) {
					for (const p of rec.panels) {
						nextDock = activateDockPanel(nextDock, p, { unhideColumn: true })
					}
					nextVp = removeDetachedWindow(nextVp, rec.label)
				}
			}
			saveDetachedPanelPrefs([])
			return {
				...syncDockDerived(nextDock),
				viewportLayout: nextVp
			}
		})
	},
	recordRecentColor: (hex) =>
		set((s) => {
			const norm = parseFlexibleHex(hex)
			if (!norm) return {}
			const filtered = s.recentColors.filter((c) => c.toLowerCase() !== norm)
			return { recentColors: [norm, ...filtered].slice(0, 12) }
		}),
	setSettingsOpen: (open) => set({ settingsOpen: open }),
	setExportOpen: (open, initialScope) =>
		set({ exportOpen: open, exportInitialScope: open ? (initialScope ?? null) : null }),
	setActiveDocExportRecipe: (recipe) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				extensions: buildDocExportRecipeExtensions(doc, recipe),
				modifiedAt: Date.now()
			}))
		),
	setCropDialogOpen: (open) => set({ cropDialogOpen: open }),
	setScopesOpen: (open) =>
		set((s) => ({
			...syncDockDerived(
				open
					? activateDockPanel(s.dockLayout, 'scopes', { unhideColumn: true })
					: removeDockPanel(s.dockLayout, 'scopes')
			)
		})),
	setNewDocOpen: (open) => set({ newDocOpen: open }),
	openPdfImport: (pdfImportRequest) => set({ pdfImportRequest }),
	closePdfImport: () => set({ pdfImportRequest: null }),
	openIndesignImport: (indesignImportRequest) => set({ indesignImportRequest }),
	closeIndesignImport: () => set({ indesignImportRequest: null }),
	placeImportedPdfPagesInActiveDoc: (sourceFileName, pages) =>
		set((s) => {
			if (pages.length === 0) return s
			const doc = getActiveDocument(s)
			const activeAb = doc.activeArtboardId
				? doc.artboards?.find((ab) => ab.id === doc.activeArtboardId)
				: undefined
			const targetRect = activeAb
				? { x: activeAb.x, y: activeAb.y, width: activeAb.width, height: activeAb.height }
				: { x: 0, y: 0, width: doc.width, height: doc.height }
			const newLayers = buildPlacedLayersFromPdfPages(sourceFileName, pages, targetRect)
			if (newLayers.length === 0) return s
			const nextDoc = pushDocHistory(
				{
					...doc,
					layers: [...doc.layers, ...newLayers],
					selectedLayerId: newLayers[0]!.id,
					modifiedAt: Date.now()
				},
				`Import PDF (${pages.length} ${pages.length === 1 ? 'page' : 'pages'})`,
				'import'
			)
			return {
				documents: s.documents.map((d) => (d.id === doc.id ? nextDoc : d)),
				selectedLayerIds: newLayers.map((l) => l.id)
			}
		}),
	placeImportedPdfImagesInActiveDoc: (sourceFileName, images) =>
		set((s) => {
			if (images.length === 0) return s
			const doc = getActiveDocument(s)
			const activeAb = doc.activeArtboardId
				? doc.artboards?.find((ab) => ab.id === doc.activeArtboardId)
				: undefined
			const targetRect = activeAb
				? { x: activeAb.x, y: activeAb.y, width: activeAb.width, height: activeAb.height }
				: { x: 0, y: 0, width: doc.width, height: doc.height }
			const newLayers = buildPlacedLayersFromPdfImages(sourceFileName, images, targetRect)
			if (newLayers.length === 0) return s
			const nextDoc = pushDocHistory(
				{
					...doc,
					layers: [...doc.layers, ...newLayers],
					selectedLayerId: newLayers[0]!.id,
					modifiedAt: Date.now()
				},
				`Import PDF (${images.length} ${images.length === 1 ? 'image' : 'images'})`,
				'import'
			)
			return {
				documents: s.documents.map((d) => (d.id === doc.id ? nextDoc : d)),
				selectedLayerIds: newLayers.map((l) => l.id)
			}
		}),
	setProjectLibraryOpen: (open) => set({ projectLibraryOpen: open }),
	setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
	setAboutOpen: (open) => set({ aboutOpen: open }),
	showToast: (message, tone = 'info') =>
		set({ toast: { id: Date.now(), message, tone }, statusMessage: message }),
	clearToast: () => set({ toast: null }),
	setSelectedLightId: (id) => set({ selectedLightId: id }),
	setPickingFocus: (v) =>
		set({
			pickingFocus: v,
			pickingFilterTarget: v ? null : get().pickingFilterTarget,
			pickingWhiteBalance: v ? false : get().pickingWhiteBalance,
			segPickAction: v ? null : get().segPickAction
		}),
	setPickingFilterTarget: (target) =>
		set({
			pickingFilterTarget: target,
			pickingFocus: target ? false : get().pickingFocus,
			pickingWhiteBalance: target ? false : get().pickingWhiteBalance,
			segPickAction: target ? null : get().segPickAction
		}),
	setSegPickAction: (mode) =>
		set({
			segPickAction: mode,
			pickingFocus: mode ? false : get().pickingFocus,
			pickingFilterTarget: mode ? null : get().pickingFilterTarget
		}),
	setBrush: (patch) =>
		set((s) => ({
			brushSize:
				patch.size !== undefined
					? Math.max(1, Math.min(4000, Math.round(patch.size)))
					: s.brushSize,
			brushHardness:
				patch.hardness !== undefined
					? Math.max(0, Math.min(1, Number(patch.hardness.toFixed(2))))
					: s.brushHardness,
			brushOpacity:
				patch.opacity !== undefined
					? Math.max(0.01, Math.min(1, Number(patch.opacity.toFixed(2))))
					: s.brushOpacity,
			brushFlow:
				patch.flow !== undefined
					? Math.max(0.05, Math.min(1, Number(patch.flow.toFixed(2))))
					: s.brushFlow,
			brushSmoothing:
				patch.smoothing !== undefined
					? Math.max(0, Math.min(0.9, Number(patch.smoothing.toFixed(2))))
					: s.brushSmoothing,
			brushSpacing:
				patch.spacing !== undefined
					? Math.max(0.05, Math.min(1.5, Number(patch.spacing.toFixed(2))))
					: s.brushSpacing,
			brushColor: patch.color ?? s.brushColor,
			brushSecondaryColor: patch.secondaryColor ?? s.brushSecondaryColor,
			maskBrushColor: patch.maskColor ? colorHexToMaskGray(patch.maskColor) : s.maskBrushColor,
			maskBrushSecondaryColor: patch.maskSecondaryColor
				? colorHexToMaskGray(patch.maskSecondaryColor)
				: s.maskBrushSecondaryColor,
			brushPreset: patch.preset ?? s.brushPreset,
			symmetryMode: patch.symmetry ?? s.symmetryMode,
			doodleColor: patch.doodleColor ?? s.doodleColor
		})),
	swapBrushColors: () =>
		set((s) => {
			const doc = getActiveDocument(s)
			const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
			if (s.layerEditTarget === 'mask' && sel?.maskDataUrl) {
				return {
					maskBrushColor: s.maskBrushSecondaryColor,
					maskBrushSecondaryColor: s.maskBrushColor
				}
			}
			return {
				brushColor: s.brushSecondaryColor,
				brushSecondaryColor: s.brushColor
			}
		}),
	resetBrushColors: () =>
		set((s) => {
			const doc = getActiveDocument(s)
			const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
			if (s.layerEditTarget === 'mask' && sel?.maskDataUrl) {
				return {
					maskBrushColor: '#ffffff',
					maskBrushSecondaryColor: '#000000'
				}
			}
			return {
				brushColor: '#000000',
				brushSecondaryColor: '#ffffff'
			}
		}),
	resetMaskBrushColors: () =>
		set({
			maskBrushColor: '#ffffff',
			maskBrushSecondaryColor: '#000000'
		}),
	setDocumentPaperSubstrate: (patch) =>
		set((s) =>
			updateActiveDoc(s, (d) => ({
				...d,
				paperSubstrate: {
					...DEFAULT_DOCUMENT_PAPER_SUBSTRATE,
					...(d.paperSubstrate ?? {}),
					...patch
				},
				modifiedAt: Date.now()
			}))
		),
	setBrushTargetMode: (brushTargetMode) =>
		set((s) => ({
			brushTargetMode,
			...(brushTargetMode === 'ai-mask'
				? { aiAction: 'edit' as AiActionKind }
				: { aiAction: s.aiAction })
		})),
	setEraserMode: (eraserMode) => set({ eraserMode }),
	setPenMode: (penMode) => set({ penMode }),
	setPenOutputMode: (penOutputMode) => set({ penOutputMode }),
	setPencilFidelity: (fidelity) =>
		set({ pencilFidelity: Math.max(0.5, Math.min(10, Math.round(fidelity * 10) / 10)) }),
	setShapeBuilderActive: (shapeBuilderActive) =>
		set((s) => ({
			shapeBuilderActive,
			activeTool: shapeBuilderActive
				? ('shape-builder' as const)
				: s.activeTool === 'shape-builder'
					? ('select' as const)
					: s.activeTool,
			...(shapeBuilderActive
				? {
						widthToolActive: false,
						vectorMeshMode: false,
						livePaintActive: false,
						blendPickFirstLayerId: null
					}
				: {})
		})),
	toggleShapeBuilder: () =>
		set((s) => {
			if (s.shapeBuilderActive || s.activeTool === 'shape-builder') {
				return { shapeBuilderActive: false, activeTool: 'select' as const }
			}
			return {
				activeTool: 'shape-builder' as const,
				shapeBuilderActive: true,
				widthToolActive: false,
				vectorMeshMode: false,
				livePaintActive: false,
				blendPickFirstLayerId: null
			}
		}),
	setWidthToolActive: (widthToolActive) =>
		set((s) => ({
			widthToolActive,
			activeTool: widthToolActive
				? ('width' as const)
				: s.activeTool === 'width'
					? ('direct-select' as const)
					: s.activeTool,
			...(widthToolActive
				? {
						shapeBuilderActive: false,
						vectorMeshMode: false,
						livePaintActive: false,
						blendPickFirstLayerId: null
					}
				: {})
		})),
	setVectorMeshMode: (vectorMeshMode) =>
		set((s) => ({
			vectorMeshMode,
			activeTool: vectorMeshMode
				? ('mesh' as const)
				: s.activeTool === 'mesh'
					? ('fill' as const)
					: s.activeTool,
			...(vectorMeshMode
				? {
						widthToolActive: false,
						shapeBuilderActive: false,
						livePaintActive: false,
						blendPickFirstLayerId: null
					}
				: { selectedMeshVertexId: null })
		})),
	toggleVectorMeshMode: () =>
		set((s) => {
			if (s.vectorMeshMode || s.activeTool === 'mesh') {
				return {
					vectorMeshMode: false,
					selectedMeshVertexId: null,
					activeTool: 'fill' as const
				}
			}
			return {
				activeTool: 'mesh' as const,
				vectorMeshMode: true,
				widthToolActive: false,
				shapeBuilderActive: false,
				livePaintActive: false,
				blendPickFirstLayerId: null
			}
		}),
	setSelectedMeshVertexId: (selectedMeshVertexId) => set({ selectedMeshVertexId }),
	setSelectedFreeformStopId: (selectedFreeformStopId) => set({ selectedFreeformStopId }),
	setSelectedGradientStopIndex: (selectedGradientStopIndex) => set({ selectedGradientStopIndex }),
	setLivePaintActive: (livePaintActive) =>
		set((s) => ({
			livePaintActive,
			activeTool: livePaintActive
				? ('live-paint' as const)
				: s.activeTool === 'live-paint'
					? ('fill' as const)
					: s.activeTool,
			...(livePaintActive
				? {
						fillToolMode: 'bucket' as const,
						vectorMeshMode: false,
						widthToolActive: false,
						shapeBuilderActive: false,
						blendPickFirstLayerId: null
					}
				: {})
		})),
	toggleLivePaintActive: () =>
		set((s) => {
			if (s.livePaintActive || s.activeTool === 'live-paint') {
				return { livePaintActive: false, activeTool: 'fill' as const }
			}
			return {
				activeTool: 'live-paint' as const,
				fillToolMode: 'bucket' as const,
				livePaintActive: true,
				vectorMeshMode: false,
				widthToolActive: false,
				shapeBuilderActive: false,
				blendPickFirstLayerId: null
			}
		}),
	setLivePaintGapPx: (px) => set({ livePaintGapPx: Math.max(0, Math.min(32, Math.round(px))) }),
	setTransformEachDialogOpen: (open) => set({ transformEachDialogOpen: open }),
	setImageTracePanelOpen: (open) => set({ imageTracePanelOpen: open }),
	setRailCraftOverride: (railCraftOverride) => set({ railCraftOverride }),
	setBlendPickFirstLayerId: (blendPickFirstLayerId) => set({ blendPickFirstLayerId }),
	setScrubJoinRadius: (px) => set({ scrubJoinRadius: Math.max(6, Math.min(48, Math.round(px))) }),
	setSelectedGlyphIndex: (selectedGlyphIndex) => set({ selectedGlyphIndex }),
	bumpCustomFontRevision: () => set((s) => ({ customFontRevision: s.customFontRevision + 1 })),
	setSymbolsPanelOpen: (symbolsPanelOpen) => set({ symbolsPanelOpen }),
	setActiveSymbolId: (activeSymbolId) => set({ activeSymbolId }),
	setSymbolSprayerOptions: (patch) =>
		set((s) => ({
			...(patch.mode !== undefined ? { symbolSprayerMode: patch.mode } : {}),
			...(patch.radius !== undefined
				? { symbolSprayerRadius: Math.max(20, Math.min(360, Math.round(patch.radius))) }
				: {}),
			...(patch.density !== undefined
				? { symbolSprayerDensity: Math.max(0.3, Math.min(5, patch.density)) }
				: {}),
			...(patch.intensity !== undefined
				? { symbolSprayerIntensity: Math.max(0.1, Math.min(1, patch.intensity)) }
				: {}),
			...(patch.scaleJitter !== undefined
				? { symbolSprayerScaleJitter: Math.max(0, Math.min(0.8, patch.scaleJitter)) }
				: {}),
			...(patch.rotJitter !== undefined
				? { symbolSprayerRotJitter: Math.max(0, Math.min(180, Math.round(patch.rotJitter))) }
				: {}),
			// Avoid stale no-op warning
			activeSymbolId: s.activeSymbolId
		})),
	setMoveArtworkWithArtboard: (moveArtworkWithArtboard) => set({ moveArtworkWithArtboard }),
	setGraphDataPanelOpen: (graphDataPanelOpen) => set({ graphDataPanelOpen }),
	setActiveGraphKind: (activeGraphKind) => set({ activeGraphKind }),
	toggleWidthTool: () =>
		set((s) => {
			if (s.widthToolActive || s.activeTool === 'width') {
				return { widthToolActive: false, activeTool: 'direct-select' as const }
			}
			return {
				activeTool: 'width' as const,
				widthToolActive: true,
				shapeBuilderActive: false,
				vectorMeshMode: false,
				livePaintActive: false,
				blendPickFirstLayerId: null
			}
		}),
	setMarqueeKind: (marqueeKind) =>
		set((s) => ({
			marqueeKind,
			marqueeShape: marqueeKind,
			activeSelection:
				s.activeSelection &&
				(s.activeSelection.shape === 'rect' || s.activeSelection.shape === 'ellipse')
					? { ...s.activeSelection, shape: marqueeKind }
					: s.activeSelection
		})),
	setLassoKind: (lassoKind) => set({ lassoKind, marqueeShape: lassoKind }),
	setSmartSelectKind: (smartSelectKind) =>
		set((s) => ({
			smartSelectKind,
			marqueeShape: smartSelectKind,
			smartObjectPins: smartSelectKind === 'smart-object' ? s.smartObjectPins : []
		})),
	setMagneticSnapRadius: (r) =>
		set({ magneticSnapRadius: Math.max(4, Math.min(32, Math.round(r))) }),
	setSelectedNodeIds: (selectedNodeIds) => set({ selectedNodeIds }),
	setLayerEditTarget: (target, layerId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const id = layerId ?? doc.selectedLayerId
			const layer = id ? doc.layers.find((l) => l.id === id) : null
			const resolvedTarget =
				target === 'vector-mask' && layer?.vectorMask
					? 'vector-mask'
					: target === 'mask' && layer?.maskDataUrl
						? 'mask'
						: 'content'
			return {
				...(layerId && layerId !== doc.selectedLayerId
					? {
							...updateActiveDoc(s, (d) => ({ ...d, selectedLayerId: layerId })),
							selectedLayerIds: [layerId],
							selectedVectorTargets: []
						}
					: {}),
				layerEditTarget: resolvedTarget,
				...(resolvedTarget === 'mask' ? { focusedLayerModule: 'mask' as const } : {}),
				...(resolvedTarget === 'vector-mask' ? { activeTool: 'direct-select' as const } : {})
			}
		}),
	setMaskRubylithOverlay: (maskRubylithOverlay) => set({ maskRubylithOverlay }),
	toggleMaskRubylithOverlay: () =>
		set((s) => {
			const doc = getActiveDocument(s)
			const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
			if (!sel?.maskDataUrl) {
				return {
					maskRubylithOverlay: false,
					toast: { id: Date.now(), message: 'Selected layer has no mask', tone: 'info' }
				}
			}
			const next = !s.maskRubylithOverlay
			return {
				maskRubylithOverlay: next,
				...(next && s.viewChannel === 'mask' ? { viewChannel: 'composite' as const } : {})
			}
		}),
	setShapeOptions: (patch) =>
		set((s) => ({
			shapeKind: patch.kind ?? s.shapeKind,
			shapeDrawMode: patch.drawMode ?? s.shapeDrawMode,
			shapeFill: patch.fill ?? s.shapeFill,
			shapeFill2: patch.fill2 ?? s.shapeFill2,
			shapeUseGradient: patch.useGradient ?? s.shapeUseGradient,
			shapePatternFill: patch.patternFill !== undefined ? patch.patternFill : s.shapePatternFill,
			shapeStroke: patch.stroke ?? s.shapeStroke,
			shapeStrokeWidth: patch.strokeWidth ?? s.shapeStrokeWidth
		})),
	setPatternDialogOpen: (open) => set({ patternDialogOpen: open }),
	setProceduralDialogOpen: (open) => set({ proceduralDialogOpen: open }),
	setFilterGalleryOpen: (open) => set({ filterGalleryOpen: open }),
	setRecolorDialogOpen: (open) => set({ recolorDialogOpen: open }),
	setOffsetPathDialogOpen: (open) => set({ offsetPathDialogOpen: open }),
	setFocusedFilterId: (focusedFilterId) => set({ focusedFilterId }),
	openConvertLayerDialog: (layerId, initialTarget) =>
		set({ convertDialogState: { layerId, initialTarget } }),
	closeConvertLayerDialog: () => set({ convertDialogState: null }),
	setCanvasWrapMode: (canvasWrapMode) =>
		set({
			canvasWrapMode,
			statusMessage:
				canvasWrapMode === 'off'
					? 'Seamless Wrap Off'
					: `Seamless Wrap: ${canvasWrapMode === 'brick-row' ? 'Half-Brick' : canvasWrapMode === 'brick-col' ? 'Half-Drop' : 'Grid'}`
		}),
	setHasDoodleOverlay: (has) => set({ hasDoodleOverlay: has }),
	clearDoodle: () =>
		set((s) => ({ hasDoodleOverlay: false, doodleClearSeq: s.doodleClearSeq + 1 })),
	setZoom: (zoom) => set({ zoom: Math.min(MAX_VIEWPORT_ZOOM, Math.max(MIN_VIEWPORT_ZOOM, zoom)) }),
	requestFitView: () => set((s) => ({ fitRequestSeq: s.fitRequestSeq + 1 })),
	setCompositorBackend: (b) => set({ compositorBackend: b }),
	setCursorPos: (x, y) => set({ cursorPos: { x, y } }),
	setEyedropperHex: (hex) =>
		set((s) => {
			const norm = hex ? parseFlexibleHex(hex) : null
			if (!norm) return { eyedropperHex: hex }
			const filtered = s.recentColors.filter((c) => c.toLowerCase() !== norm)
			return { eyedropperHex: hex, recentColors: [norm, ...filtered].slice(0, 12) }
		}),
	setStatusMessage: (msg) => set({ statusMessage: msg }),
	clearError: () => set({ lastError: null }),

	updateSettings: (patch) =>
		set((s) => {
			const next = { ...s.settings, ...patch }
			if (patch.colorScheme) applyColorSchemeMeta(patch.colorScheme)
			if (patch.locale) {
				applyDocumentLang(patch.locale)
				void ensureLocaleLoaded(patch.locale)
			}
			persistSettingsToStorage(next)
			return { settings: next }
		}),

	wipeApiKeys: () =>
		set((s) => {
			const next: ApiSettings = { ...s.settings, openRouterKey: '', geminiKey: '' }
			persistSettingsToStorage(next)
			return { settings: next, openRouterBudget: null }
		}),

	setOpenRouterBudget: (b) => set({ openRouterBudget: b }),

	addReference: (slot) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				if (doc.references.length >= 14) return doc
				return {
					...doc,
					references: [...doc.references, { ...slot, id: makeId('ref') }],
					modifiedAt: Date.now()
				}
			})
		),

	removeReference: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				references: doc.references.filter((r) => r.id !== id),
				modifiedAt: Date.now()
			}))
		),

	toggleReference: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				references: doc.references.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
				modifiedAt: Date.now()
			}))
		),

	updateReferenceRole: (id, role) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				references: doc.references.map((r) => (r.id === id ? { ...r, role } : r)),
				modifiedAt: Date.now()
			}))
		),

	addSwatch: (name, hex, isGlobal = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				brandKit: {
					...doc.brandKit,
					swatches: [
						...doc.brandKit.swatches,
						{ id: makeId('sw'), name, hex, ...(isGlobal ? { isGlobal: true } : {}) }
					]
				},
				modifiedAt: Date.now()
			}))
		),

	updateSwatch: (id, patch, commit = true) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.brandKit.swatches.find((sw) => sw.id === id)
				if (!target) return doc
				const nextSwatches = doc.brandKit.swatches.map((sw) =>
					sw.id === id ? { ...sw, ...patch } : sw
				)
				const nextHex = patch.hex ?? target.hex
				const becameOrIsGlobal =
					patch.isGlobal !== undefined ? patch.isGlobal : Boolean(target.isGlobal)
				let nextLayers = doc.layers
				let changedCount = 0
				if (becameOrIsGlobal && patch.hex && patch.hex.toLowerCase() !== target.hex.toLowerCase()) {
					const prop = propagateGlobalSwatchToLayers(doc.layers, id, nextHex)
					nextLayers = prop.layers
					changedCount = prop.changedCount
				}
				const nextDoc: StudioDocument = {
					...doc,
					brandKit: { ...doc.brandKit, swatches: nextSwatches },
					layers: nextLayers,
					modifiedAt: Date.now()
				}
				return commit && changedCount > 0
					? pushDocHistory(nextDoc, `Global Swatch (${changedCount})`, 'layer')
					: nextDoc
			})
		),

	removeSwatch: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				brandKit: {
					...doc.brandKit,
					swatches: doc.brandKit.swatches.filter((sw) => sw.id !== id)
				},
				modifiedAt: Date.now()
			}))
		),

	addBrandFont: (font) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				brandKit: {
					...doc.brandKit,
					fonts: doc.brandKit.fonts.includes(font)
						? doc.brandKit.fonts
						: [...doc.brandKit.fonts, font]
				},
				modifiedAt: Date.now()
			}))
		),

	removeBrandFont: (font) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				brandKit: {
					...doc.brandKit,
					fonts: doc.brandKit.fonts.filter((f) => f !== font)
				},
				modifiedAt: Date.now()
			}))
		),

	setGenerateStageMode: (generateStageMode) =>
		set((s) => ({
			generateStageMode,
			...(generateStageMode === 'batch' && s.batchCount === 1 ? { batchCount: 4 } : {}),
			...(generateStageMode === 'pixel'
				? updateActiveDoc(s, (d) =>
						d.pixelArtMode
							? d
							: pushDocHistory(
									{ ...d, pixelArtMode: true, modifiedAt: Date.now() },
									'Pixel Art Mode',
									'layer'
								)
					)
				: {})
		})),

	setBatchOptions: (patch) =>
		set((s) => ({
			...(patch.count !== undefined ? { batchCount: patch.count } : {}),
			...(patch.sweepMode !== undefined ? { batchSweepMode: patch.sweepMode } : {}),
			...(patch.showRaw !== undefined ? { batchShowRaw: patch.showRaw } : {}),
			...(patch.pinnedModels !== undefined ? { pinnedShootoutModels: patch.pinnedModels } : {}),
			...(patch.count && patch.count > 1 && s.workspaceMode === 'generate'
				? { generateStageMode: 'batch' as const }
				: {})
		})),

	togglePinnedShootoutModel: (modelId) =>
		set((s) => {
			const exists = s.pinnedShootoutModels.includes(modelId)
			if (exists) {
				const remaining = s.pinnedShootoutModels.filter((m) => m !== modelId)
				return { pinnedShootoutModels: remaining.length > 0 ? remaining : [modelId] }
			}
			return { pinnedShootoutModels: [...s.pinnedShootoutModels, modelId].slice(-6) }
		}),

	setPixelParamsDraft: (patch) =>
		set((s) => ({
			pixelParamsDraft: { ...s.pixelParamsDraft, ...patch }
		})),

	setPixelPencilOptions: (patch) =>
		set(() => ({
			...(patch.size !== undefined ? { pixelPencilSize: patch.size } : {}),
			...(patch.pixelPerfect !== undefined ? { pixelPerfectMode: patch.pixelPerfect } : {}),
			...(patch.mirrorX !== undefined ? { pixelMirrorX: patch.mirrorX } : {}),
			...(patch.gridVisible !== undefined ? { pixelGridVisible: patch.gridVisible } : {})
		})),

	setDocumentDomainProfile: (profileId) =>
		set((s) => {
			const def = DOMAIN_PROFILES[profileId] ?? DOMAIN_PROFILES.freeform
			return {
				pixelParamsDraft: { ...def.defaultPixelParams },
				...(def.usesPixelPipeline && s.generateStageMode === 'canvas'
					? { generateStageMode: 'pixel' as const }
					: {}),
				...updateActiveDoc(s, (doc) => {
					const nextBible =
						doc.styleBible ??
						(def.defaultStyleBible ? structuredClone(def.defaultStyleBible) : undefined)
					const nextDoc = {
						...doc,
						domainProfile: profileId,
						pixelArtMode: def.nearestNeighborCanvas,
						...(nextBible ? { styleBible: nextBible } : {}),
						modifiedAt: Date.now()
					}
					return pushDocHistory(nextDoc, `Domain: ${def.shortLabel}`, 'layer')
				})
			}
		}),

	setDocumentPixelArtMode: (enabled) =>
		set((s) =>
			updateActiveDoc(s, (doc) =>
				pushDocHistory(
					{ ...doc, pixelArtMode: enabled, modifiedAt: Date.now() },
					enabled ? 'Pixel Art Mode ON' : 'Pixel Art Mode OFF',
					'layer'
				)
			)
		),

	updateDocumentStyleBible: (patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const base =
					doc.styleBible ??
					structuredClone(
						DOMAIN_PROFILES[doc.domainProfile ?? 'pixel-16-cozy'].defaultStyleBible ??
							DOMAIN_PROFILES['pixel-16-cozy'].defaultStyleBible!
					)
				const merged = { ...base, ...patch }
				merged.flatPalette = merged.paletteRamps.flatMap((r) => r.colors)
				const nextDoc = {
					...doc,
					styleBible: merged,
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Edit Style Bible', 'layer') : nextDoc
			})
		),

	expandDocumentStyleBibleRamps: () =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const base =
					doc.styleBible ?? structuredClone(DOMAIN_PROFILES['pixel-16-cozy'].defaultStyleBible!)
				const expandedRamps = base.paletteRamps.map((ramp) => ({
					...ramp,
					colors: expandRampTo5HueShifted(ramp.colors)
				}))
				const nextBible = {
					...base,
					paletteRamps: expandedRamps,
					flatPalette: expandedRamps.flatMap((r) => r.colors)
				}
				return pushDocHistory(
					{ ...doc, styleBible: nextBible, modifiedAt: Date.now() },
					'Expand 5-Tone OKLab Ramps',
					'layer'
				)
			})
		),

	setShootStageMode: (shootStageMode) => set({ shootStageMode }),
	setShootCompareItemId: (shootCompareItemId) => set({ shootCompareItemId }),
	setShowClippingZebras: (showClippingZebras) => set({ showClippingZebras }),
	setRawCompareAsShot: (rawCompareAsShot) => set({ rawCompareAsShot }),
	setBlendPreview: (blendPreview) => set({ blendPreview }),
	setPickingWhiteBalance: (pickingWhiteBalance) => set({ pickingWhiteBalance }),

	applyNeutralWhiteBalanceSample: (layerId, hex) =>
		set((s) => {
			const clean = parseFlexibleHex(hex)
			if (!clean) return { pickingWhiteBalance: false }
			const r = parseInt(clean.slice(1, 3), 16) / 255
			const g = parseInt(clean.slice(3, 5), 16) / 255
			const b = parseInt(clean.slice(5, 7), 16) / 255
			// Neutralize chromaticity delta relative to neutral gray (R == G == B)
			const dTemp = Math.max(-1, Math.min(1, Number(((b - r) * 1.65).toFixed(3))))
			const dTint = Math.max(-1, Math.min(1, Number((((r + b) * 0.5 - g) * 1.85).toFixed(3))))
			return {
				pickingWhiteBalance: false,
				...updateActiveDoc(s, (doc) => {
					const target = doc.layers.find((l) => l.id === layerId)
					if (!target) return doc
					if (target.rawSpec) {
						const curDev = { ...DEFAULT_RAW_DEVELOP, ...target.rawSpec.develop }
						const solved = solveRawWbFromNeutralSample(r, g, b, curDev.temperatureK, curDev.tint)
						const nextDoc = {
							...doc,
							layers: doc.layers.map((l) =>
								l.id === layerId && l.rawSpec
									? {
											...l,
											rawSpec: {
												...l.rawSpec,
												develop: {
													...curDev,
													wbPreset: 'custom' as const,
													temperatureK: solved.temperatureK,
													tint: solved.tint
												}
											}
										}
									: l
							),
							modifiedAt: Date.now()
						}
						return pushDocHistory(nextDoc, 'RAW: White Balance Pick', 'layer')
					}
					const nextTemp = Math.max(
						-1,
						Math.min(1, Number((target.adjustments.temperature + dTemp).toFixed(3)))
					)
					const nextTint = Math.max(
						-1,
						Math.min(1, Number((target.adjustments.tint + dTint).toFixed(3)))
					)
					const nextDoc = {
						...doc,
						layers: doc.layers.map((l) =>
							l.id === layerId
								? {
										...l,
										adjustments: { ...l.adjustments, temperature: nextTemp, tint: nextTint }
									}
								: l
						),
						modifiedAt: Date.now()
					}
					return pushDocHistory(nextDoc, 'White Balance Pick', 'layer')
				}),
				toast: {
					id: Date.now(),
					message: `Neutralized White Balance from ${clean.toUpperCase()}`,
					tone: 'success'
				}
			}
		}),

	setRetouchOptions: (patch) =>
		set((s) => ({
			...(patch.healMode !== undefined ? { healMode: patch.healMode } : {}),
			...(patch.retouchSampleMode !== undefined
				? { retouchSampleMode: patch.retouchSampleMode }
				: {}),
			...(patch.retouchBlendMode !== undefined ? { retouchBlendMode: patch.retouchBlendMode } : {}),
			...(patch.healDiffusion !== undefined
				? { healDiffusion: Math.max(1, Math.min(7, Math.round(patch.healDiffusion))) }
				: {}),
			...(patch.cloneSourcePt !== undefined
				? { cloneSourcePt: patch.cloneSourcePt, cloneLockedOffset: null }
				: {}),
			...(patch.cloneAligned !== undefined
				? {
						cloneAligned: patch.cloneAligned,
						...(patch.cloneAligned ? {} : { cloneLockedOffset: null })
					}
				: {}),
			...(patch.cloneLockedOffset !== undefined
				? { cloneLockedOffset: patch.cloneLockedOffset }
				: {}),
			...(patch.cloneTransform !== undefined
				? {
						cloneTransform: {
							...s.cloneTransform,
							...patch.cloneTransform
						}
					}
				: {}),
			...(patch.removeMode !== undefined ? { removeMode: patch.removeMode } : {}),
			...(patch.removeEngine !== undefined ? { removeEngine: patch.removeEngine } : {}),
			...(patch.patchMode !== undefined ? { patchMode: patch.patchMode } : {}),
			...(patch.visualizeSpots !== undefined
				? {
						visualizeSpots: {
							...s.visualizeSpots,
							...patch.visualizeSpots
						}
					}
				: {}),
			...(patch.retouchPinsMode !== undefined ? { retouchPinsMode: patch.retouchPinsMode } : {}),
			...(patch.selectedRetouchPinId !== undefined
				? { selectedRetouchPinId: patch.selectedRetouchPinId }
				: {}),
			...(patch.toneBrushMode !== undefined ? { toneBrushMode: patch.toneBrushMode } : {}),
			...(patch.toneBrushRange !== undefined ? { toneBrushRange: patch.toneBrushRange } : {}),
			...(patch.toneBrushStrength !== undefined
				? { toneBrushStrength: patch.toneBrushStrength }
				: {}),
			...(patch.toneProtectTones !== undefined ? { toneProtectTones: patch.toneProtectTones } : {}),
			...(patch.spongeSaturate !== undefined ? { spongeSaturate: patch.spongeSaturate } : {})
		})),
	resetCloneTransform: () =>
		set((s) => ({
			cloneTransform: {
				...DEFAULT_CLONE_TRANSFORM,
				showOverlay: s.cloneTransform.showOverlay,
				overlayOpacity: s.cloneTransform.overlayOpacity
			}
		})),
	setCropFillEdges: (cropFillEdges) => set({ cropFillEdges }),
	setFrequencySeparationDialogOpen: (frequencySeparationDialogOpen) =>
		set({ frequencySeparationDialogOpen }),
	setContentAwareFillDialogOpen: (contentAwareFillDialogOpen) =>
		set({ contentAwareFillDialogOpen }),
	addRetouchPin: (layerId, pin) =>
		set((s) => ({
			selectedRetouchPinId: pin.id,
			...updateActiveDoc(s, (doc) => {
				const nextDoc: StudioDocument = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === layerId ? { ...l, retouchPins: [...(l.retouchPins ?? []), pin] } : l
					),
					modifiedAt: Date.now()
				}
				return pushDocHistory(nextDoc, 'Retouch Pin', 'layer')
			})
		})),
	updateRetouchPin: (layerId, pinId, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc: StudioDocument = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === layerId
							? {
									...l,
									retouchPins: (l.retouchPins ?? []).map((p) =>
										p.id === pinId ? { ...p, ...patch } : p
									)
								}
							: l
					),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Edit Retouch Pin', 'layer') : nextDoc
			})
		),
	removeRetouchPin: (layerId, pinId) =>
		set((s) => ({
			selectedRetouchPinId: s.selectedRetouchPinId === pinId ? null : s.selectedRetouchPinId,
			...updateActiveDoc(s, (doc) => {
				const nextDoc: StudioDocument = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== layerId) return l
						const nextPins = (l.retouchPins ?? []).filter((p) => p.id !== pinId)
						return { ...l, retouchPins: nextPins.length > 0 ? nextPins : undefined }
					}),
					modifiedAt: Date.now()
				}
				return pushDocHistory(nextDoc, 'Delete Retouch Pin', 'layer')
			})
		})),
	bakeLayerRetouchPins: (layerId, bakedDataUrl) =>
		set((s) => ({
			selectedRetouchPinId: null,
			...updateActiveDoc(s, (doc) => {
				const nextDoc: StudioDocument = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === layerId ? { ...l, srcDataUrl: bakedDataUrl, retouchPins: undefined } : l
					),
					modifiedAt: Date.now()
				}
				return pushDocHistory(nextDoc, 'Bake Retouch Pins', 'layer')
			})
		})),

	...createLayerSlice(set, get, store),
	...createRelightSlice(set, get, store),
	...createAiSlice(set, get, store),
	...createFilterAndFillSlice(set, get, store),
	...createSelectionAndCropSlice(set, get, store),
	...createProceduralAndPatternSlice(set, get, store),
	...createHistorySlice(set, get, store),
	...createEditorialSlice(set, get, store)
}))
