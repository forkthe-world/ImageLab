import type { StateCreator } from 'zustand'
import type { CanvasAnchor, CropAspectPreset, CropRect } from '../lib/canvasCrop'
import type {
	DockColumnMode,
	DockDropTarget,
	DockLayoutState,
	DockPanelId,
	DockSide,
	DockWorkspacePresetId,
	FloatingDockGroup
} from '../lib/dockLayout'
import type {
	ArrangePresetId,
	DocDropTarget,
	FloatingDocWindow,
	ViewportLayoutState
} from '../lib/viewportLayout'
import type { AlignOp, DistributeAxis } from '../lib/layerAlign'
import type { LayerConversionResult } from '../lib/layerConvert'
import type { ImageLabCompositor } from '../lib/webgl/compositor'
import type { LayerFilterId } from '../lib/filterCatalog'
import type {
	ActiveOpCardKind,
	AiActionKind,
	AiInputSource,
	ApiSettings,
	AspectRatio,
	BatchCandidate,
	BatchSweepMode,
	BlendMode,
	BrushPresetId,
	BrushTargetMode,
	CanvasSelection,
	CanvasWrapMode,
	CloneSourceTransform,
	ColorAdjustments,
	CustomPatternSwatch,
	DepthColormap,
	DepthFxSettings,
	DomainProfileId,
	EraserMode,
	FillToolMode,
	GenerateStageMode,
	GradientSpec,
	GradientStop,
	HealToolMode,
	HistoryOpKind,
	InspectorTab,
	IntrinsicPbrMapKind,
	LassoKind,
	Layer,
	LayerConvertOptions,
	LayerConvertTarget,
	LayerEditTarget,
	LayerEffects,
	LayerFilterNode,
	LayerModuleId,
	LayerPixelSampling,
	LayerRawSpec,
	LayerRelightOverride,
	Light3D,
	MarqueeKind,
	OpenRouterBudget,
	PatchToolMode,
	PatternLayerSpec,
	PenToolMode,
	PerceptionUvTransform,
	PixelPostProcessParams,
	ProceduralSvgSpec,
	RawDevelopParams,
	ReasoningEffort,
	ReferenceSlot,
	RelightSettings,
	RemoveBrushMode,
	RemoveEngineMode,
	ResolutionTier,
	RetouchBlendMode,
	RetouchPinSpec,
	RetouchSampleMode,
	SelectionBooleanOp,
	SelectionShape,
	ShapePatternFill,
	ShootStageMode,
	SmartObjectPin,
	SmartRangeKind,
	SmartSelectKind,
	StudioDocument,
	StyleBible,
	SymmetryMode,
	TextLayerStyle,
	ToneBrushMode,
	ToneRange,
	ToolId,
	UsageLedgerEntry,
	VectorBooleanOp,
	VectorPathSpec,
	VectorShapeKind,
	VectorShapeSpec,
	ViewChannel,
	ViewportDisplayQuality,
	VisualizeSpotsSettings,
	WipeMode,
	WorkspaceMode
} from '../lib/types'
import type { AutosaveState, PersistedWorkspaceSlice } from '../lib/workspacePersistence'

export type { InspectorTab } from '../lib/types'

export interface BusyJobState {
	id: string
	label: string
	startedAt: number
	estimatedCostUsd: number
}

export interface PickingFilterTarget {
	layerId: string
	filterId: string
	kind: 'depth-focus' | 'depth-haze' | 'focus-y' | 'center-xy'
	paramKey: string
	label: string
}

export interface ToastNotice {
	id: number
	message: string
	tone: 'info' | 'success' | 'error'
}

export interface PdfImportRequest {
	name: string
	bytes: Uint8Array
	defaultDestination: import('../lib/pdfImportMath').PdfImportDestination
	sourceKind?: 'pdf' | 'ai'
}

export interface IndesignImportRequest {
	name: string
	bytes: Uint8Array
	kind: 'idml' | 'indd'
}

export interface StudioState {
	documents: StudioDocument[]
	activeDocId: string
	settings: ApiSettings
	workspaceMode: WorkspaceMode
	activeTool: ToolId
	viewChannel: ViewChannel
	inspectSoloSelected: boolean
	depthColormap: DepthColormap
	normalDiagOverlay: boolean
	inspectOverlayOpacity: number
	wipeEnabled: boolean
	wipeX: number
	wipeMode: WipeMode
	aiAction: AiActionKind
	aiInputSource: AiInputSource
	inspectorTab: InspectorTab
	activeOpCard: ActiveOpCardKind | null
	focusedLayerModule: LayerModuleId | null
	leftPanelOpen: boolean
	rightPanelOpen: boolean
	dockLayout: DockLayoutState
	dockLayoutsByWorkflow: Partial<Record<WorkspaceMode, DockLayoutState>>
	viewportLayout: ViewportLayoutState
	recentColors: string[]
	settingsOpen: boolean
	exportOpen: boolean
	exportInitialScope: import('../lib/exportPresets').ExportScopeKind | null
	cropDialogOpen: boolean
	scopesOpen: boolean
	newDocOpen: boolean
	pdfImportRequest: PdfImportRequest | null
	indesignImportRequest: IndesignImportRequest | null
	projectLibraryOpen: boolean
	shortcutsOpen: boolean
	aboutOpen: boolean
	toast: ToastNotice | null
	selectedLightId: string | null
	pickingFocus: boolean
	pickingFilterTarget: PickingFilterTarget | null
	segPickAction: 'opacity-mask' | 'ai-mask' | 'extract-layer' | null
	brushSize: number
	brushHardness: number
	brushOpacity: number
	brushFlow: number
	brushSmoothing: number
	brushSpacing: number
	brushColor: string
	brushSecondaryColor: string
	maskBrushColor: string
	maskBrushSecondaryColor: string
	layerEditTarget: LayerEditTarget
	maskRubylithOverlay: boolean
	brushPreset: BrushPresetId
	brushTargetMode: BrushTargetMode
	eraserMode: EraserMode
	penMode: PenToolMode
	penOutputMode: 'shape' | 'path'
	pencilFidelity: number
	shapeBuilderActive: boolean
	widthToolActive: boolean
	vectorMeshMode: boolean
	selectedMeshVertexId: string | null
	selectedFreeformStopId: string | null
	selectedGradientStopIndex: number | null
	livePaintActive: boolean
	livePaintGapPx: number
	transformEachDialogOpen: boolean
	imageTracePanelOpen: boolean
	railCraftOverride: import('../lib/types').RailCraftMode
	blendPickFirstLayerId: string | null
	scrubJoinRadius: number
	selectedGlyphIndex: number | null
	customFontRevision: number
	symbolsPanelOpen: boolean
	activeSymbolId: string
	symbolSprayerMode: import('../lib/types').SymbolSprayerMode
	symbolSprayerRadius: number
	symbolSprayerDensity: number
	symbolSprayerIntensity: number
	symbolSprayerScaleJitter: number
	symbolSprayerRotJitter: number
	moveArtworkWithArtboard: boolean
	graphDataPanelOpen: boolean
	activeGraphKind: import('../lib/types').VectorGraphKind
	marqueeKind: MarqueeKind
	lassoKind: LassoKind
	smartSelectKind: SmartSelectKind
	magneticSnapRadius: number
	selectedNodeIds: string[]
	symmetryMode: SymmetryMode
	activeSelection: CanvasSelection | null
	marqueeShape: SelectionShape
	selectionBooleanOp: SelectionBooleanOp
	lassoSmoothing: number
	selectionFeather: number
	selectionOverlayTint: boolean
	smartTolerance: number
	smartContiguous: boolean
	smartSampleAllLayers: boolean
	smartBrushSize: number
	smartRangeKind: SmartRangeKind
	smartRangeMin: number
	smartRangeMax: number
	smartRangeSoftness: number
	smartObjectPins: SmartObjectPin[]
	smartSelectBusy: { label: string; progress?: number } | null
	cropRect: CropRect | null
	cropAspect: CropAspectPreset
	shapeKind: VectorShapeKind
	shapeDrawMode: 'layer' | 'group' | 'pixels'
	shapeFill: string
	shapeFill2: string
	shapeUseGradient: boolean
	shapePatternFill: ShapePatternFill | null
	shapeStroke: string
	shapeStrokeWidth: number
	fillToolMode: FillToolMode
	fillDrawMode: 'layer' | 'pixels'
	fillBucketSource: 'color' | 'pattern'
	fillBucketPatternId: string | null
	fillBucketTolerance: number
	fillBucketContiguous: boolean
	fillBucketOpacity: number
	gradientStops: GradientStop[]
	gradientReverse: boolean
	gradientDither: boolean
	patternDialogOpen: boolean
	proceduralDialogOpen: boolean
	filterGalleryOpen: boolean
	recolorDialogOpen: boolean
	offsetPathDialogOpen: boolean
	layerStyleDialogState: {
		layerId: string
		focusItemId?: string | 'blending' | 'styles'
	} | null
	copiedLayerStyle: {
		effects: import('../lib/layerFx/fxSchema').LayerEffectsV2
		fillOpacity: number
		blendOptions?: import('../lib/layerFx/fxSchema').LayerBlendOptions
		baseOpacity: number
		baseBlendMode: BlendMode
	} | null
	copiedLayers: import('../lib/layerClipboard').LayerClipboardPayload | null
	lastUsedFilterType: LayerFilterId | null
	focusedFilterId: string | null
	convertDialogState: { layerId: string; initialTarget?: LayerConvertTarget } | null
	customPatterns: CustomPatternSwatch[]
	canvasWrapMode: CanvasWrapMode
	snapEnabled: boolean
	rulersVisible: boolean
	extrasVisible: boolean
	guidesVisible: boolean
	floatingSelectionPillVisible: boolean
	viewportDisplayQuality: ViewportDisplayQuality
	pdfRerendering: boolean
	outlineView: boolean
	pixelPreview: boolean
	vectorIsolation: import('../lib/vector/vectorTypes').VectorIsolationState | null
	selectedVectorTargets: import('../lib/vector/vectorSelection').VectorTargetRef[]
	doodleColor: string
	hasDoodleOverlay: boolean
	doodleClearSeq: number
	zoom: number
	fitRequestSeq: number
	compositorBackend: 'webgl2' | 'canvas2d'
	cursorPos: { x: number; y: number }
	eyedropperHex: string | null
	busyJob: BusyJobState | null
	lastError: string | null
	statusMessage: string
	usageLedger: UsageLedgerEntry[]
	sessionSpendUsd: number
	openRouterBudget: OpenRouterBudget | null
	abortController: AbortController | null
	workspaceHydrated: boolean
	autosaveState: AutosaveState
	cleanSyncSeq: number
	selectedLayerIds: string[]

	// Generate Lab & Pixel Pipeline State
	generateStageMode: GenerateStageMode
	batchCount: 1 | 2 | 4
	batchSweepMode: BatchSweepMode
	pinnedShootoutModels: string[]
	batchCandidates: BatchCandidate[]
	batchShowRaw: boolean
	pixelParamsDraft: PixelPostProcessParams
	pixelPencilSize: 1 | 2
	pixelPerfectMode: boolean
	pixelMirrorX: boolean
	pixelGridVisible: boolean

	// Shoot Persona & Local Retouch State
	shootStageMode: ShootStageMode
	shootCompareItemId: string | null
	showClippingZebras: boolean
	rawCompareAsShot: boolean
	blendPreview: { layerId: string; mode: BlendMode } | null
	pickingWhiteBalance: boolean
	healMode: HealToolMode
	retouchSampleMode: RetouchSampleMode
	retouchBlendMode: RetouchBlendMode
	healDiffusion: number
	cloneSourcePt: { x: number; y: number } | null
	cloneAligned: boolean
	cloneLockedOffset: { dx: number; dy: number } | null
	cloneTransform: CloneSourceTransform
	removeMode: RemoveBrushMode
	removeEngine: RemoveEngineMode
	patchMode: PatchToolMode
	visualizeSpots: VisualizeSpotsSettings
	retouchPinsMode: boolean
	selectedRetouchPinId: string | null
	toneBrushMode: ToneBrushMode
	toneBrushRange: ToneRange
	toneBrushStrength: number
	toneProtectTones: boolean
	spongeSaturate: boolean
	cropFillEdges: boolean
	frequencySeparationDialogOpen: boolean
	contentAwareFillDialogOpen: boolean

	// Dual History (Dockable Snapshots + Fusion 360 Procedural Timeline) State
	compareSnapshotId: string | null
	timelineScopeFilter: 'all' | 'layer'
	timelineSelectedFeatureIds: string[]
	timelinePlaying: boolean
	hoveredTimelineFeatureId: string | null

	// Actions
	setWorkspaceHydrated: (hydrated: boolean) => void
	setSnapEnabled: (enabled: boolean) => void
	toggleRulers: () => void
	toggleExtras: () => void
	toggleGuides: () => void
	setFloatingSelectionPillVisible: (visible: boolean) => void
	toggleFloatingSelectionPill: () => void
	setViewportDisplayQuality: (quality: ViewportDisplayQuality) => void
	rerenderPdfPageLayers: (
		scope: 'selected' | 'all-pages' | { pageId: string },
		nextDpi: number
	) => Promise<void>
	togglePixelGrid: () => void
	toggleOutlineView: () => void
	togglePixelPreview: () => void
	enterVectorIsolation: (layerId: string, groupId?: string) => void
	exitVectorIsolation: (depth?: number) => void
	selectIsolatedVectorNodes: (nodeIds: string[]) => void
	updateIsolatedVectorNodeColor: (hex: string, target?: 'fill' | 'stroke') => void
	setSelectedVectorTargets: (
		targets: import('../lib/vector/vectorSelection').VectorTargetRef[]
	) => void
	toggleVectorTargetSelection: (
		target: import('../lib/vector/vectorSelection').VectorTargetRef
	) => void
	clearVectorTargets: () => void
	translateSelectedVectorTargets: (dArtX: number, dArtY: number, commit?: boolean) => void
	recolorSelectedVectorTargets: (
		hex: string,
		target?: 'fill' | 'stroke',
		commit?: boolean
	) => boolean
	deleteSelectedVectorTargets: () => boolean
	toggleVectorNodeVisibility: (layerId: string, nodeId: string) => void
	toggleVectorNodeLock: (layerId: string, nodeId: string) => void
	renameVectorNode: (layerId: string, nodeId: string, name: string) => void
	reorderVectorNode: (layerId: string, nodeId: string, direction: 'up' | 'down') => void
	extractVectorNodeToLayer: (layerId: string, nodeId: string) => string | null
	absorbLayersIntoVectorGroup: (targetGroupLayerId: string, incomingLayerIds: string[]) => number
	ungroupSelectedTarget: () => boolean
	addVectorSceneLayer: (opts: {
		name: string
		scene: import('../lib/vector/vectorTypes').VectorScene
		x: number
		y: number
		width: number
		height: number
	}) => void
	setFillOptions: (patch: {
		mode?: FillToolMode
		drawMode?: 'layer' | 'pixels'
		bucketSource?: 'color' | 'pattern'
		bucketPatternId?: string | null
		tolerance?: number
		contiguous?: boolean
		opacity?: number
		stops?: GradientStop[]
		reverse?: boolean
		dither?: boolean
	}) => void
	applyGradientDrag: (
		startAx: number,
		startAy: number,
		endAx: number,
		endAy: number
	) => Promise<void>
	updateLayerGradientSpec: (
		id: string,
		patch: Partial<GradientSpec>,
		recordHistory?: boolean
	) => void
	applyFloodFillAt: (ax: number, ay: number) => Promise<void>
	updateLayerEffects: (
		id: string,
		patch: Partial<LayerEffects> | undefined,
		recordHistory?: boolean
	) => void
	openLayerStyleDialog: (layerId: string, focusItemId?: string | 'blending' | 'styles') => void
	closeLayerStyleDialog: () => void
	addLayerFxItem: (
		layerId: string,
		kind: import('../lib/layerFx/fxSchema').FxKind,
		recordHistory?: boolean
	) => string | null
	updateLayerFxItem: (
		layerId: string,
		itemId: string,
		patch: Partial<import('../lib/layerFx/fxSchema').LayerFxItem>,
		recordHistory?: boolean
	) => void
	removeLayerFxItem: (layerId: string, itemId: string, recordHistory?: boolean) => void
	duplicateLayerFxItem: (layerId: string, itemId: string, recordHistory?: boolean) => string | null
	reorderLayerFxItem: (
		layerId: string,
		fromIdx: number,
		toIdx: number,
		recordHistory?: boolean
	) => void
	setLayerFxEnabled: (layerId: string, enabled: boolean, recordHistory?: boolean) => void
	setLayerFillOpacity: (layerId: string, fillOpacity: number, recordHistory?: boolean) => void
	updateLayerBlendOptions: (
		layerId: string,
		patch: Partial<import('../lib/layerFx/fxSchema').LayerBlendOptions> | undefined,
		recordHistory?: boolean
	) => void
	setGlobalLight: (
		patch: Partial<import('../lib/layerFx/fxSchema').FxGlobalLight>,
		recordHistory?: boolean
	) => void
	copyLayerStyle: (layerId: string) => void
	pasteLayerStyle: (
		targetLayerIds: string[],
		includeBaseBlend?: boolean,
		recordHistory?: boolean
	) => void
	clearLayerStyle: (layerId: string, recordHistory?: boolean) => void
	addLayerFilter: (
		layerId: string,
		filterType: LayerFilterId,
		initialParams?: Record<string, number | string>
	) => string | null
	updateLayerFilter: (
		layerId: string,
		filterId: string,
		patch: Partial<Omit<LayerFilterNode, 'id' | 'type'>>,
		recordHistory?: boolean
	) => void
	removeLayerFilter: (layerId: string, filterId: string) => void
	duplicateLayerFilter: (layerId: string, filterId: string) => void
	extractFilterToLayer: (
		layerId: string,
		filterId: string,
		opts?: { clippedToBelow?: boolean }
	) => string | null
	reorderLayerFilter: (layerId: string, fromIndex: number, toIndex: number) => void
	clearLayerFilters: (layerId: string) => void
	bakeLayerFilters: (layerId: string, bakedDataUrl: string) => void
	repeatLastFilter: () => void
	setAutosaveState: (next: AutosaveState) => void
	hydrateWorkspace: (slice: PersistedWorkspaceSlice, savedAt: number | null) => void
	replaceWithDemo: (kind: 'mug' | 'sol' | 'neon' | 'sticker' | 'zine' | 'blank') => Promise<void>
	initDemo: (kind: 'mug' | 'sol' | 'neon' | 'sticker' | 'zine' | 'blank') => Promise<void>
	addDocument: (doc: StudioDocument) => void
	replaceDocument: (doc: StudioDocument) => void
	switchDocument: (docId: string) => void
	closeDocument: (docId: string) => void
	closeDocuments: (docIds: string[]) => void
	duplicateDocument: (docId: string) => void
	markDocumentSaved: (docId: string, fileName?: string) => void
	renameDocument: (docId: string, name: string) => void
	setWorkspaceMode: (mode: WorkspaceMode) => void
	setActiveTool: (tool: ToolId) => void
	setViewChannel: (ch: ViewChannel) => void
	toggleInspectChannel: (ch: ViewChannel, layerId?: string) => void
	setInspectSoloSelected: (solo: boolean) => void
	setDepthColormap: (cmap: DepthColormap) => void
	setNormalDiagOverlay: (enabled: boolean) => void
	setInspectOverlayOpacity: (opacity: number) => void
	setWipeEnabled: (enabled: boolean) => void
	setWipeX: (x: number) => void
	setWipeMode: (mode: WipeMode) => void
	setAiAction: (action: AiActionKind) => void
	setAiInputSource: (src: AiInputSource) => void
	setInspectorTab: (tab: InspectorTab) => void
	setActiveOpCard: (card: ActiveOpCardKind | null) => void
	setFocusedLayerModule: (mod: LayerModuleId | null) => void
	addLayerModule: (layerId: string, mod: LayerModuleId) => void
	removeLayerModule: (layerId: string, mod: LayerModuleId) => void
	updateVectorShapeSpec: (
		layerId: string,
		patch: Partial<VectorShapeSpec>,
		commit?: boolean
	) => void
	setLeftPanelOpen: (open: boolean) => void
	setRightPanelOpen: (open: boolean) => void
	moveDockTab: (panelId: DockPanelId, target: DockDropTarget) => void
	activateDockPanel: (
		panelId: DockPanelId,
		opts?: { expandIfIcons?: boolean; unhideColumn?: boolean }
	) => void
	toggleDockPanel: (panelId: DockPanelId) => void
	closeDockPanel: (panelId: DockPanelId) => void
	setDockColumnMode: (side: DockSide, mode: DockColumnMode) => void
	toggleDockIconFlyout: (side: DockSide, panelId: DockPanelId) => void
	setDockColumnWidth: (side: DockSide, width: number) => void
	setDockGroupActiveTab: (side: DockSide, groupId: string, panelId: DockPanelId) => void
	setDockGroupCollapsed: (side: DockSide, groupId: string, collapsed: boolean) => void
	resizeDockGroupSplit: (
		side: DockSide,
		upperIndex: number,
		upperWeight: number,
		lowerWeight: number
	) => void
	updateFloatingDock: (
		floatingId: string,
		patch: Partial<
			Pick<FloatingDockGroup, 'x' | 'y' | 'width' | 'height' | 'collapsed' | 'activeTab'>
		>
	) => void
	bringFloatingDockToFront: (floatingId: string) => void
	closeFloatingDock: (floatingId: string) => void
	applyDockWorkspacePreset: (preset: DockWorkspacePresetId) => void
	resetDockLayout: () => void
	toggleZenMode: () => void
	toggleSideDocks: () => void
	setTimelineVisible: (visible: boolean) => void
	focusViewportPane: (paneId: string, viewId?: string) => void
	setDocViewChannelOverride: (viewId: string, channel: ViewChannel | null) => void
	moveDocViewTab: (viewId: string, target: DocDropTarget) => void
	closeDocView: (viewId: string) => void
	openDuplicateDocView: (
		docId: string,
		placement?: 'split-right' | 'split-bottom' | 'float'
	) => void
	arrangeDocuments: (preset: ArrangePresetId) => void
	resizeViewportSplit: (splitId: string, ratio: number) => void
	updateFloatingDocWindow: (
		floatingId: string,
		patch: Partial<Pick<FloatingDocWindow, 'x' | 'y' | 'width' | 'height' | 'activeViewId'>>
	) => void
	bringFloatingDocToFront: (floatingId: string) => void
	popOutDocView: (
		viewId: string,
		bounds?: {
			x?: number
			y?: number
			width?: number
			height?: number
			preferSide?: 'left' | 'right' | 'top' | 'bottom'
			autoMaximize?: boolean
		}
	) => Promise<void>
	popOutPanelGroup: (
		panels: DockPanelId[],
		activePanel: DockPanelId,
		bounds?: {
			x?: number
			y?: number
			width?: number
			height?: number
			preferSide?: 'left' | 'right' | 'top' | 'bottom'
			autoMaximize?: boolean
		}
	) => Promise<void>
	reDockDetachedWindow: (
		label: string,
		kind: 'view' | 'panel',
		opts?: { panels?: DockPanelId[] }
	) => Promise<void>
	handleDetachedWindowClosed: (
		label: string,
		kind: 'view' | 'panel',
		bounds?: { x: number; y: number; width: number; height: number }
	) => void
	bringAllDetachedWindowsHome: () => Promise<void>
	recordRecentColor: (hex: string) => void
	setSettingsOpen: (open: boolean) => void
	setExportOpen: (
		open: boolean,
		initialScope?: import('../lib/exportPresets').ExportScopeKind | null
	) => void
	setActiveDocExportRecipe: (
		recipe: import('../lib/exportPresets').ExportPresetConfig | null
	) => void
	setCropDialogOpen: (open: boolean) => void
	setScopesOpen: (open: boolean) => void
	setNewDocOpen: (open: boolean) => void
	openPdfImport: (req: PdfImportRequest) => void
	closePdfImport: () => void
	openIndesignImport: (req: IndesignImportRequest) => void
	closeIndesignImport: () => void
	placeImportedPdfPagesInActiveDoc: (
		sourceFileName: string,
		pages: readonly import('../lib/pdfImportMath').PdfRenderedPagePayload[]
	) => void
	placeImportedPdfImagesInActiveDoc: (
		sourceFileName: string,
		images: readonly import('../lib/pdfImportMath').PdfEmbeddedImageAsset[]
	) => void
	setProjectLibraryOpen: (open: boolean) => void
	setShortcutsOpen: (open: boolean) => void
	setAboutOpen: (open: boolean) => void
	showToast: (message: string, tone?: 'info' | 'success' | 'error') => void
	clearToast: () => void
	setSelectedLightId: (id: string | null) => void
	setPickingFocus: (v: boolean) => void
	setPickingFilterTarget: (target: PickingFilterTarget | null) => void
	setSegPickAction: (mode: 'opacity-mask' | 'ai-mask' | 'extract-layer' | null) => void
	setBrush: (
		patch: Partial<{
			size: number
			hardness: number
			opacity: number
			flow: number
			smoothing: number
			spacing: number
			color: string
			secondaryColor: string
			maskColor: string
			maskSecondaryColor: string
			preset: BrushPresetId
			symmetry: SymmetryMode
			doodleColor: string
		}>
	) => void
	swapBrushColors: () => void
	resetBrushColors: () => void
	resetMaskBrushColors: () => void
	setDocumentPaperSubstrate: (
		patch: Partial<import('../lib/brush/brushTypes').DocumentPaperSubstrate>
	) => void
	setBrushTargetMode: (mode: BrushTargetMode) => void
	setEraserMode: (mode: EraserMode) => void
	setPenMode: (mode: PenToolMode) => void
	setPenOutputMode: (mode: 'shape' | 'path') => void
	setPencilFidelity: (fidelity: number) => void
	setShapeBuilderActive: (active: boolean) => void
	toggleShapeBuilder: () => void
	setWidthToolActive: (active: boolean) => void
	toggleWidthTool: () => void
	setVectorMeshMode: (active: boolean) => void
	toggleVectorMeshMode: () => void
	setSelectedMeshVertexId: (id: string | null) => void
	setSelectedFreeformStopId: (id: string | null) => void
	setSelectedGradientStopIndex: (index: number | null) => void
	setLivePaintActive: (active: boolean) => void
	toggleLivePaintActive: () => void
	setLivePaintGapPx: (px: number) => void
	setTransformEachDialogOpen: (open: boolean) => void
	setImageTracePanelOpen: (open: boolean) => void
	setRailCraftOverride: (mode: import('../lib/types').RailCraftMode) => void
	setBlendPickFirstLayerId: (id: string | null) => void
	setScrubJoinRadius: (px: number) => void
	setSelectedGlyphIndex: (idx: number | null) => void
	bumpCustomFontRevision: () => void
	setSymbolsPanelOpen: (open: boolean) => void
	setActiveSymbolId: (id: string) => void
	setSymbolSprayerOptions: (
		patch: Partial<{
			mode: import('../lib/types').SymbolSprayerMode
			radius: number
			density: number
			intensity: number
			scaleJitter: number
			rotJitter: number
		}>
	) => void
	setMoveArtworkWithArtboard: (move: boolean) => void
	setGraphDataPanelOpen: (open: boolean) => void
	setActiveGraphKind: (kind: import('../lib/types').VectorGraphKind) => void
	// Phase 5B (M3) Perspective Grid & 6-Type Live Vector Graph Tools
	togglePerspectiveGrid: (visible?: boolean) => void
	setPerspectiveGridMode: (mode: import('../lib/types').PerspectiveGridMode) => void
	setPerspectiveActivePlane: (plane: import('../lib/types').PerspectivePlaneId) => void
	updatePerspectiveGrid: (
		patch: Partial<import('../lib/types').PerspectiveGridSpec>,
		recordHistory?: boolean
	) => void
	resetPerspectiveGrid: () => void
	projectSelectedToPerspectivePlane: (
		plane?: import('../lib/types').PerspectivePlaneId,
		uvRect?: { u0: number; v0: number; u1: number; v1: number }
	) => string | null
	releaseSelectedPerspective: (layerId?: string) => boolean
	expandSelectedPerspective: (layerId?: string) => boolean
	createVectorGraphLayer: (
		x: number,
		y: number,
		width: number,
		height: number,
		kind?: import('../lib/types').VectorGraphKind
	) => string
	updateVectorGraphSpec: (
		layerId: string,
		patch: Partial<import('../lib/types').VectorGraphSpec>,
		recordHistory?: boolean
	) => void
	syncVectorGraphToBrandKit: (layerId?: string) => boolean
	expandVectorGraph: (layerId?: string) => boolean
	// Phase 5 (M2) Pro Typography, Touch Type & Create Outlines
	updateTextGlyphTransform: (
		layerId: string,
		glyphIndex: number,
		patch: Partial<import('../lib/types').TouchTypeGlyphTransform>,
		recordHistory?: boolean
	) => void
	resetTextGlyphTransform: (layerId: string, glyphIndex?: number) => void
	setTextLayoutMode: (
		layerId: string,
		mode: 'point' | 'area' | 'path',
		customPath?: VectorPathSpec
	) => void
	updateTextPathOptions: (
		layerId: string,
		patch: Partial<import('../lib/types').TextPathOptions>,
		recordHistory?: boolean
	) => void
	updateTextAreaOptions: (
		layerId: string,
		patch: Partial<import('../lib/types').TextAreaOptions>,
		recordHistory?: boolean
	) => void
	attachSelectedShapeAsTextPath: () => string | null
	createTextLayerOutlines: (layerId?: string) => Promise<string | null>
	// Phase 5 (M2) Symbols & 6-Mode Symbol Sprayer
	saveLayerAsSymbol: (layerId?: string, name?: string) => string | null
	createRemixBlobSymbol: (category?: 'botanical' | 'geometric' | 'space') => string | null
	deleteVectorSymbol: (symbolId: string) => void
	renameVectorSymbol: (symbolId: string, name: string) => void
	recolorVectorSymbolMaster: (symbolId: string, hex: string) => void
	syncVectorSymbolToBrandKit: (symbolId: string) => void
	placeSymbolInstance: (symbolId: string, x?: number, y?: number) => string | null
	applySymbolSprayerAtStroke: (
		strokePts: ReadonlyArray<{ x: number; y: number }>,
		opts?: { altReverse?: boolean; commit?: boolean }
	) => string | null
	breakSymbolLayerLink: (layerId?: string) => boolean
	// Phase 5 (M2) Multi-Artboards
	setActiveArtboardId: (artboardId: string | null) => void
	addArtboard: (opts?: {
		width?: number
		height?: number
		name?: string
		preset?: string
	}) => string
	createArtboardRect: (x: number, y: number, width: number, height: number, name?: string) => string
	updateArtboard: (
		artboardId: string,
		patch: Partial<import('../lib/types').ArtboardSpec>,
		recordHistory?: boolean
	) => void
	moveArtboard: (
		artboardId: string,
		dx: number,
		dy: number,
		moveArtwork?: boolean,
		recordHistory?: boolean
	) => void
	duplicateArtboard: (
		artboardId: string,
		opts?: { dx?: number; dy?: number; duplicateArtwork?: boolean }
	) => string | null
	deleteArtboard: (artboardId: string) => boolean
	arrangeArtboards: (layout: 'row' | 'grid', gapPx?: number) => void
	setMarqueeKind: (kind: MarqueeKind) => void
	setLassoKind: (kind: LassoKind) => void
	setSmartSelectKind: (kind: SmartSelectKind) => void
	setMagneticSnapRadius: (radiusPx: number) => void
	setSelectedNodeIds: (ids: string[]) => void
	setLayerEditTarget: (target: LayerEditTarget, layerId?: string) => void
	setMaskRubylithOverlay: (enabled: boolean) => void
	toggleMaskRubylithOverlay: () => void
	setActiveSelection: (sel: CanvasSelection | null) => void
	commitCanvasSelection: (
		incoming: CanvasSelection | null,
		overrideOp?: SelectionBooleanOp
	) => Promise<void>
	setMarqueeShape: (shape: SelectionShape) => void
	setSelectionBooleanOp: (op: SelectionBooleanOp) => void
	setLassoSmoothing: (smoothing: number) => void
	setSelectionFeather: (featherPx: number) => void
	setSelectionOverlayTint: (enabled: boolean) => void
	setSmartSelectOptions: (
		patch: Partial<{
			tolerance: number
			contiguous: boolean
			sampleAllLayers: boolean
			brushSize: number
			rangeKind: SmartRangeKind
			rangeMin: number
			rangeMax: number
			rangeSoftness: number
		}>
	) => void
	setSmartObjectPins: (pins: SmartObjectPin[]) => void
	setSmartSelectBusy: (busy: { label: string; progress?: number } | null) => void
	invertActiveSelection: () => Promise<void>
	expandContractActiveSelection: (deltaPx: number) => Promise<void>
	refineActiveSelectionEdges: (
		compositor: ImageLabCompositor | null,
		radius?: number,
		shiftPx?: number
	) => Promise<void>
	selectSubjectLocal: (compositor: ImageLabCompositor | null) => Promise<void>
	selectBySemanticPrompt: (prompt: string, compositor: ImageLabCompositor | null) => Promise<void>
	applySmartRangeSelection: (
		compositor: ImageLabCompositor | null,
		override?: Partial<{
			kind: SmartRangeKind
			min: number
			max: number
			softness: number
			seedArtX: number
			seedArtY: number
			booleanOp: SelectionBooleanOp
		}>
	) => Promise<void>
	setCropRect: (rect: CropRect | null) => void
	setCropAspect: (aspect: CropAspectPreset) => void
	applyActiveCrop: () => void
	cancelActiveCrop: () => void
	trimCropToVisible: () => void
	applySelectionToMask: (mode?: 'opacity' | 'ai-edit') => Promise<void>
	clearSelectedRegion: () => Promise<void>
	fillSelectedRegion: (hex?: string) => Promise<void>
	duplicateSelectionToLayer: () => Promise<void>
	cutSelectionToLayer: () => Promise<void>
	copySelectionToClipboard: (opts?: {
		merged?: boolean
		skipSystemClipboard?: boolean
		compositorDataUrl?: string | null
	}) => Promise<{
		payload: import('../lib/layerClipboard').LayerClipboardPayload
		tightDataUrl: string
	} | null>
	cutSelectionToClipboard: (opts?: { skipSystemClipboard?: boolean }) => Promise<{
		payload: import('../lib/layerClipboard').LayerClipboardPayload
		tightDataUrl: string
	} | null>
	setShapeOptions: (
		patch: Partial<{
			kind: VectorShapeKind
			drawMode: 'layer' | 'group' | 'pixels'
			fill: string
			fill2: string
			useGradient: boolean
			patternFill: ShapePatternFill | null
			stroke: string
			strokeWidth: number
		}>
	) => void
	setPatternDialogOpen: (open: boolean) => void
	setProceduralDialogOpen: (open: boolean) => void
	setFilterGalleryOpen: (open: boolean) => void
	setRecolorDialogOpen: (open: boolean) => void
	setOffsetPathDialogOpen: (open: boolean) => void
	setFocusedFilterId: (filterId: string | null) => void
	setCanvasWrapMode: (mode: CanvasWrapMode) => void
	hydrateCustomPatterns: () => Promise<void>
	saveCustomPatternSwatch: (swatch: CustomPatternSwatch) => Promise<void>
	savePatternFromActiveLayer: () => Promise<CustomPatternSwatch | null>
	savePatternFromSelection: () => Promise<CustomPatternSwatch | null>
	savePatternFromCanvas: (
		compositor: ImageLabCompositor | null
	) => Promise<CustomPatternSwatch | null>
	removeCustomPattern: (id: string) => Promise<void>
	addProceduralLayer: (
		spec: ProceduralSvgSpec,
		opts?: { name?: string; width?: number; height?: number; x?: number; y?: number }
	) => string
	updateProceduralLayerSpec: (
		layerId: string,
		patch: Partial<ProceduralSvgSpec>,
		commit?: boolean
	) => void
	addProceduralSetLayers: (
		spec: ProceduralSvgSpec,
		count: number,
		cohesion: 'tight' | 'balanced' | 'playful' | 'eclectic'
	) => void
	applyProceduralMaskToLayer: (layerId: string, spec: ProceduralSvgSpec) => Promise<void>
	generateProceduralRelightMaps: (layerId: string) => Promise<void>
	addPatternLayer: (spec: PatternLayerSpec, name?: string) => string
	updatePatternLayerSpec: (
		layerId: string,
		patch: Partial<PatternLayerSpec>,
		commit?: boolean
	) => void
	offsetActiveLayer50: () => Promise<void>
	addBlankPaintLayer: (opts?: { insertAboveLayerId?: string; name?: string }) => string
	addAdjustmentLayer: (opts?: {
		name?: string
		adjustments?: Partial<ColorAdjustments>
		clippedToBelow?: boolean
	}) => string
	extractAdjustmentsToLayer: (layerId: string) => string | null
	addAiGuideLayer: () => string
	addVectorGroupLayer: (name?: string) => string
	toggleLayerAiGuide: (layerId: string) => void
	addVectorShapeLayer: (spec: VectorShapeSpec & { x: number; y: number }) => string
	addVectorPathLayer: (params: {
		path: VectorPathSpec
		x: number
		y: number
		width: number
		height: number
		fillColor: string
		fillOpacity?: number
		strokeColor: string
		strokeWidth: number
		name?: string
	}) => string
	updateVectorPathSpec: (
		layerId: string,
		path: VectorPathSpec,
		opts?: { reframe?: boolean; commit?: boolean; label?: string; sceneNodeId?: string }
	) => void
	convertLayerShapeToPath: (layerId: string) => boolean
	applyVectorBoolean: (
		op: VectorBooleanOp,
		layerIds?: string[],
		opts?: { compound?: boolean }
	) => string | null
	expandCompoundShape: (layerId: string) => boolean
	commitShapeBuilderResult: (
		targets: import('../lib/vector/vectorSelection').VectorTargetRef[],
		pieces: import('../lib/vector/planarArrangement').PathfinderPieceResult[]
	) => string | null
	applyKnifeSlice: (
		layerIds: string[],
		knifeArtPts: Array<{ x: number; y: number }>
	) => string | null
	makeCompoundPath: (layerIds?: string[]) => string | null
	releaseCompoundPath: (layerId?: string) => boolean
	makeVectorClippingMask: (layerIds?: string[]) => string | null
	releaseVectorClippingMask: (layerId?: string) => boolean
	updateLayerLiveCorners: (
		layerId: string,
		cornerRadii: import('../lib/vector/vectorTypes').VectorCornerRadius[],
		commit?: boolean,
		sceneNodeId?: string
	) => void
	splitVectorLayerIntoGrid: (
		layerId: string,
		rows: number,
		cols: number,
		gutterPx: number
	) => string | null
	cleanupDocumentVectorPaths: () => number
	addVectorMask: (
		layerId: string,
		preset?: 'circle' | 'rounded-rect' | 'rect' | 'from-layer'
	) => boolean
	updateLayerVectorMask: (
		layerId: string,
		path: VectorPathSpec,
		opts?: { commit?: boolean; label?: string }
	) => void
	toggleLayerVectorMaskDisabled: (layerId: string) => void
	toggleLayerVectorMaskInverted: (layerId: string) => void
	setLayerVectorMaskFeather: (layerId: string, featherPx: number, commit?: boolean) => void
	removeLayerVectorMask: (layerId: string) => void
	updateLayerVectorAppearance: (
		layerId: string,
		appearance: import('../lib/vector/vectorTypes').VectorAppearance,
		commit?: boolean,
		label?: string,
		sceneNodeId?: string
	) => void
	applyOffsetPathToLayer: (
		layerId: string,
		offsetPx: number,
		join?: import('../lib/vector/vectorTypes').VectorStrokeJoin,
		miterLimit?: number,
		mode?: 'new-layer' | 'replace'
	) => string | null
	outlineLayerStroke: (layerId: string, sceneNodeId?: string) => boolean
	expandLayerAppearance: (layerId: string) => boolean
	saveGraphicStyleFromLayer: (layerId: string, name?: string) => string | null
	applyGraphicStyleToLayer: (layerId: string, styleId: string) => boolean
	deleteGraphicStyle: (styleId: string) => void
	recolorVectorLayers: (
		layerIds: string[],
		colorMap: Record<string, string>,
		commit?: boolean
	) => number
	applyGlobalSwatchToSelectedVector: (
		swatchId: string,
		hex: string,
		slot: 'fill' | 'stroke'
	) => boolean
	updateLayerVectorFillPaint: (
		layerId: string,
		paint: import('../lib/vector/vectorTypes').VectorPaint,
		commit?: boolean,
		label?: string,
		sceneNodeId?: string
	) => void
	updateLayerGradientMesh: (
		layerId: string,
		mesh: import('../lib/vector/vectorTypes').VectorGradientMeshSpec | undefined,
		commit?: boolean,
		label?: string,
		sceneNodeId?: string
	) => void
	makeVectorBlend: (
		layerIds?: string[],
		opts?: Partial<import('../lib/vector/vectorTypes').VectorBlendSpec>
	) => string | null
	updateVectorBlendSpec: (
		layerId: string,
		patch: Partial<import('../lib/vector/vectorTypes').VectorBlendSpec>,
		commit?: boolean
	) => void
	replaceVectorBlendSpine: (blendLayerId: string, spineLayerId: string) => boolean
	reverseVectorBlendSpine: (layerId: string) => boolean
	reverseVectorBlendOrder: (layerId: string) => boolean
	expandVectorBlend: (layerId: string) => boolean
	setLayerVectorRepeat: (
		layerId: string,
		repeat: import('../lib/vector/vectorTypes').VectorRepeatSpec | undefined,
		commit?: boolean
	) => void
	expandLayerVectorRepeat: (layerId: string) => boolean
	setLayerVectorEnvelope: (
		layerId: string,
		envelope: import('../lib/vector/vectorTypes').VectorEnvelopeSpec | undefined,
		commit?: boolean
	) => void
	expandLayerVectorEnvelope: (layerId: string) => boolean
	applyTransformEachToSelection: (
		opts: import('../lib/vector/warpAndRepeat').TransformEachOptions
	) => number
	commitLivePaintFace: (
		face: import('../lib/vector/livePaint').LivePaintFace,
		fillColor: string
	) => string | null
	makeVectorIntertwine: (layerIds?: string[]) => string | null
	toggleIntertwineCrossing: (layerId: string, lx: number, ly: number, reverse?: boolean) => boolean
	applyIntertwineLasso: (
		layerId: string,
		lassoPts: Array<{ x: number; y: number }>,
		reverse?: boolean
	) => boolean
	releaseVectorIntertwine: (layerId: string) => boolean
	applyScrubJoinAtStroke: (artPts: Array<{ x: number; y: number }>, brushRadius?: number) => boolean
	applyTracedVectorScene: (
		sourceLayerId: string,
		scene: import('../lib/vector/vectorTypes').VectorScene,
		opts?: { hideSource?: boolean; name?: string }
	) => string | null
	stampVectorShapeOnLayer: (
		layerId: string,
		spec: VectorShapeSpec & { x: number; y: number }
	) => Promise<void>
	rasterizeLayer: (id: string, recordHistory?: boolean) => Promise<Layer | null>
	bakeLayerScale: (id: string, recordHistory?: boolean) => Promise<Layer | null>
	openConvertLayerDialog: (layerId: string, initialTarget?: LayerConvertTarget) => void
	closeConvertLayerDialog: () => void
	convertLayerType: (layerId: string, options: LayerConvertOptions) => Promise<boolean>
	applyLayerConversionResult: (
		layerId: string,
		result: LayerConversionResult,
		outputMode?: 'replace' | 'duplicate' | 'smart'
	) => boolean
	setLayerSampling: (layerId: string, sampling: LayerPixelSampling) => void
	wrapLayersInSmartContainer: (
		layerIds?: string[],
		opts?: { name?: string }
	) => Promise<string | null>
	enterSmartContainer: (layerId: string) => boolean
	exitSmartContainer: (targetDepth?: number) => Promise<boolean>
	unpackSmartContainer: (layerId: string) => boolean
	makeSmartInstanceIndependent: (layerId: string) => boolean
	setHasDoodleOverlay: (has: boolean) => void
	clearDoodle: () => void
	setZoom: (zoom: number) => void
	requestFitView: () => void
	setCompositorBackend: (b: 'webgl2' | 'canvas2d') => void
	setCursorPos: (x: number, y: number) => void
	setEyedropperHex: (hex: string | null) => void
	setStatusMessage: (msg: string) => void
	clearError: () => void

	// Settings
	updateSettings: (patch: Partial<ApiSettings>) => void
	wipeApiKeys: () => void
	setOpenRouterBudget: (b: OpenRouterBudget | null) => void

	// History
	undo: () => void
	redo: () => void
	jumpToHistory: (index: number) => void
	openHistoryFeature: (index: number) => void

	// Layer operations
	selectLayer: (id: string | null) => void
	toggleLayerSelection: (id: string) => void
	selectLayerRange: (targetId: string) => void
	setSelectedLayerIds: (ids: string[], primaryId?: string | null) => void
	selectAllLayers: () => void
	addRasterLayer: (params: {
		name: string
		srcDataUrl: string
		width: number
		height: number
		x?: number
		y?: number
		rawSpec?: LayerRawSpec
	}) => void
	addTextLayer: (text?: string) => void
	addTextLayerAt: (x: number, y: number, text?: string) => string
	updateLayer: (id: string, patch: Partial<Layer>, recordHistory?: boolean, label?: string) => void
	updateLayerAdjustments: (
		id: string,
		patch: Partial<ColorAdjustments>,
		recordHistory?: boolean
	) => void
	updateLayerRawDevelop: (
		id: string,
		patch: Partial<RawDevelopParams>,
		recordHistory?: boolean
	) => void
	resetLayerRawDevelop: (id: string) => void
	updateTextStyle: (id: string, patch: Partial<TextLayerStyle>, recordHistory?: boolean) => void
	deleteLayer: (id: string) => void
	deleteLayers: (ids: string[]) => number
	duplicateLayer: (id: string) => void
	duplicateLayers: (ids: string[]) => void
	copySelectedLayers: (
		ids?: string[],
		opts?: { skipSystemClipboard?: boolean; silent?: boolean }
	) => import('../lib/layerClipboard').LayerClipboardPayload | null
	cutSelectedLayers: (
		ids?: string[],
		opts?: { skipSystemClipboard?: boolean }
	) => import('../lib/layerClipboard').LayerClipboardPayload | null
	pasteCopiedLayers: (
		payloadOverride?: import('../lib/layerClipboard').LayerClipboardPayload | null
	) => number
	copyLayerToDocument: (
		sourceDocId: string,
		layerId: string,
		targetDocId: string,
		targetX?: number,
		targetY?: number
	) => string | null
	soloLayer: (id: string) => void
	flipLayer: (id: string, axis: 'h' | 'v') => void
	flipLayers: (ids: string[], axis: 'h' | 'v') => void
	centerLayer: (id: string) => void
	centerLayers: (ids: string[]) => void
	fitLayerToCanvas: (id: string) => void
	nudgeLayer: (id: string, dx: number, dy: number) => void
	nudgeLayers: (ids: string[], dx: number, dy: number) => void
	updateLayersBatch: (
		patches: Record<string, Partial<Layer>>,
		recordHistory?: boolean,
		label?: string
	) => void
	mergeLayerDown: (id: string) => Promise<void>
	mergeSelectedLayers: (ids: string[]) => Promise<void>
	flattenVisibleLayers: (compositedDataUrl: string) => void
	stampVisibleLayer: (compositedDataUrl: string) => void
	alignSelectedLayers: (op: AlignOp) => void
	distributeSelectedLayers: (axis: DistributeAxis) => void
	toggleLayerClip: (layerId: string) => void
	toggleLayerAlphaLock: (layerId: string) => void
	addGuide: (axis: 'x' | 'y', pos: number) => string
	updateGuide: (id: string, pos: number) => void
	removeGuide: (id: string) => void
	clearGuides: () => void
	cropDocumentCanvas: (rect: CropRect) => void
	resizeDocumentCanvas: (width: number, height: number, anchor?: CanvasAnchor) => void
	setLayerColorTag: (layerId: string, tag: Layer['colorTag']) => void
	updatePostFx: (patch: Partial<StudioDocument['postFx']>, recordHistory?: boolean) => void
	resetPostFx: () => void
	groupSelectedLayers: () => void
	ungroupLayers: (groupId: string) => void
	updateGroup: (
		groupId: string,
		patch: Partial<NonNullable<StudioDocument['groups']>[number]>,
		recordHistory?: boolean,
		label?: string
	) => void
	toggleGroupCollapsed: (groupId: string) => void
	commitHistory: (label: string, kind: HistoryOpKind) => void
	moveLayerOrder: (id: string, direction: 'up' | 'down') => void
	moveLayersOrder: (ids: string[], direction: 'up' | 'down') => void
	reorderLayerByIndex: (fromIdx: number, toIdx: number) => void
	reorderLayersToTarget: (ids: string[], targetLayerId: string, pos: 'above' | 'below') => void
	addLayerMask: (id: string, init?: 'reveal' | 'hide' | 'selection') => void
	toggleLayerMaskDisabled: (id: string) => void
	fillLayerMask: (id: string, fill: 'white' | 'black') => void
	applyLayerMask: (id: string) => Promise<void>
	loadMaskAsSelection: (id: string, op?: SelectionBooleanOp) => Promise<void>
	loadLayerPixelsAsSelection: (id: string, op?: SelectionBooleanOp) => Promise<void>
	clearLayerMask: (id: string) => void
	invertLayerMask: (id: string) => void
	clearPerceptionMap: (
		id: string,
		kind: 'normals' | 'depth' | 'segmentation' | IntrinsicPbrMapKind
	) => void
	generatePbrMap: (
		layerId: string,
		kind: IntrinsicPbrMapKind,
		resolution?: ResolutionTier
	) => Promise<void>
	generateFullPbrPack: (layerId: string, resolution?: ResolutionTier) => Promise<void>
	runRelightPolish: (
		compositedPngDataUrl: string,
		resolution?: ResolutionTier,
		unlitReferenceDataUrl?: string,
		options?: {
			userPrompt?: string
			lockBackground?: boolean
			effort?: ReasoningEffort
		}
	) => Promise<void>
	runMagicObjectRemoval: (compositor: ImageLabCompositor | null, hint?: string) => Promise<void>
	runGenerativeExpand: (compositor: ImageLabCompositor | null, hint?: string) => Promise<void>
	applySegmentationPick: (
		layerId: string,
		normX: number,
		normY: number,
		mode: 'opacity-mask' | 'ai-mask' | 'extract-layer'
	) => Promise<void>
	updatePerceptionTransform: (
		id: string,
		kind: 'normals' | 'depth' | 'segmentation',
		transform: PerceptionUvTransform | undefined,
		recordHistory?: boolean
	) => void
	autoAlignLayerPerception: (
		id: string,
		kind: 'normals' | 'depth' | 'segmentation'
	) => Promise<void>
	autoAlignLayerToReference: (layerId: string, refLayerId: string) => Promise<void>
	updateLayerRelight: (
		id: string,
		patch: Partial<LayerRelightOverride> | undefined,
		recordHistory?: boolean
	) => void
	copyPerceptionMaps: (fromLayerId: string, toLayerIds: string[]) => number
	generatePerceptionMapsBatch: (
		layerIds: string[],
		kind: 'normals' | 'depth',
		resolution?: ResolutionTier
	) => Promise<void>

	// Relight & Depth FX
	updateRelight: (patch: Partial<RelightSettings>, recordHistory?: boolean) => void
	addLight: () => void
	addLightAt: (nx: number, ny: number) => void
	updateLight: (lightId: string, patch: Partial<Light3D>, recordHistory?: boolean) => void
	removeLight: (lightId: string) => void
	duplicateLight: (lightId: string) => void
	applyLightingPreset: (preset: 'studio' | 'golden' | 'cyber' | 'noir' | 'flat') => void
	applyCustomRelightSettings: (relight: RelightSettings, label: string) => void
	updateDepthFx: (patch: Partial<DepthFxSettings>, commit?: boolean) => void

	// References & Brand Kit
	addReference: (slot: Omit<ReferenceSlot, 'id'>) => void
	removeReference: (id: string) => void
	toggleReference: (id: string) => void
	updateReferenceRole: (id: string, role: ReferenceSlot['role']) => void
	addSwatch: (name: string, hex: string, isGlobal?: boolean) => void
	updateSwatch: (
		id: string,
		patch: Partial<{ name: string; hex: string; isGlobal: boolean }>,
		commit?: boolean
	) => void
	removeSwatch: (id: string) => void
	addBrandFont: (font: string) => void
	removeBrandFont: (font: string) => void

	// AI Actions
	abortActiveJob: () => void
	executeAiAction: (params: {
		action: AiActionKind
		prompt: string
		resolution: ResolutionTier
		aspectRatio: AspectRatio
		customWidth?: number
		customHeight?: number
		transparent: boolean
		effort: ReasoningEffort
		webSearch: boolean
		continueConversation: boolean
		bytePreserveMask: boolean
		layerCount?: number
		seed?: number
		doodleDataUrl?: string
		canvasSnapshotDataUrl?: string
	}) => Promise<void>

	// Generate Lab, Pixel Pipeline & Style Bible Actions
	setGenerateStageMode: (mode: GenerateStageMode) => void
	setBatchOptions: (
		patch: Partial<{
			count: 1 | 2 | 4
			sweepMode: BatchSweepMode
			showRaw: boolean
			pinnedModels: string[]
		}>
	) => void
	togglePinnedShootoutModel: (modelId: string) => void
	setPixelParamsDraft: (patch: Partial<PixelPostProcessParams>) => void
	setPixelPencilOptions: (
		patch: Partial<{
			size: 1 | 2
			pixelPerfect: boolean
			mirrorX: boolean
			gridVisible: boolean
		}>
	) => void
	setDocumentDomainProfile: (profileId: DomainProfileId) => void
	setDocumentPixelArtMode: (enabled: boolean) => void
	updateDocumentStyleBible: (patch: Partial<StyleBible>, recordHistory?: boolean) => void
	expandDocumentStyleBibleRamps: () => void
	analyzeDocumentStyleBible: (loreNotes: string, visionModel?: string) => Promise<void>
	runBatchGeneration: (params: {
		prompt: string
		resolution: ResolutionTier
		aspectRatio: AspectRatio
		effort: ReasoningEffort
		seed?: number
	}) => Promise<void>
	promoteBatchCandidateToLayer: (candidateId: string) => void
	reprocessLayerPixelSpec: (
		layerId: string,
		patch: Partial<PixelPostProcessParams>,
		commit?: boolean
	) => Promise<void>
	synthesizeLayerIdleStrip: (layerId: string) => Promise<void>

	// Shoot Persona & Retouch Actions
	setShootStageMode: (mode: ShootStageMode) => void
	setShootCompareItemId: (itemId: string | null) => void
	setShowClippingZebras: (enabled: boolean) => void
	setRawCompareAsShot: (enabled: boolean) => void
	setBlendPreview: (preview: { layerId: string; mode: BlendMode } | null) => void
	setPickingWhiteBalance: (picking: boolean) => void
	applyNeutralWhiteBalanceSample: (layerId: string, hex: string) => void
	setRetouchOptions: (
		patch: Partial<{
			healMode: HealToolMode
			retouchSampleMode: RetouchSampleMode
			retouchBlendMode: RetouchBlendMode
			healDiffusion: number
			cloneSourcePt: { x: number; y: number } | null
			cloneAligned: boolean
			cloneLockedOffset: { dx: number; dy: number } | null
			cloneTransform: Partial<CloneSourceTransform>
			removeMode: RemoveBrushMode
			removeEngine: RemoveEngineMode
			patchMode: PatchToolMode
			visualizeSpots: Partial<VisualizeSpotsSettings>
			retouchPinsMode: boolean
			selectedRetouchPinId: string | null
			toneBrushMode: ToneBrushMode
			toneBrushRange: ToneRange
			toneBrushStrength: number
			toneProtectTones: boolean
			spongeSaturate: boolean
		}>
	) => void
	resetCloneTransform: () => void
	setCropFillEdges: (enabled: boolean) => void
	setFrequencySeparationDialogOpen: (open: boolean) => void
	setContentAwareFillDialogOpen: (open: boolean) => void
	addRetouchPin: (layerId: string, pin: RetouchPinSpec) => void
	updateRetouchPin: (
		layerId: string,
		pinId: string,
		patch: Partial<RetouchPinSpec>,
		recordHistory?: boolean
	) => void
	removeRetouchPin: (layerId: string, pinId: string) => void
	bakeLayerRetouchPins: (layerId: string, bakedDataUrl: string) => void

	// Dual History: Dockable History Panel (Snapshots, Compare, Branch)
	captureSnapshot: (name?: string, thumbDataUrl?: string) => void
	renameSnapshot: (snapshotId: string, name: string) => void
	deleteSnapshot: (snapshotId: string) => void
	restoreSnapshot: (snapshotId: string) => void
	setCompareSnapshot: (snapshotId: string | null) => void
	branchHistoryStateToNewDoc: (
		target: { kind: 'history'; index: number } | { kind: 'snapshot'; snapshotId: string }
	) => void
	clearUndoHistory: () => void

	// Dual History: Fusion 360 Procedural Feature Timeline
	setTimelineScopeFilter: (filter: 'all' | 'layer') => void
	setTimelineSelectedFeatureIds: (ids: string[]) => void
	setTimelinePlaying: (playing: boolean) => void
	setHoveredTimelineFeatureId: (id: string | null) => void
	setTimelineRollbackIndex: (index: number) => void
	beginEditTimelineFeature: (featureId: string) => void
	endEditTimelineFeature: () => void
	toggleTimelineFeatureSuppressed: (featureId: string) => void
	reorderTimelineFeature: (fromIdx: number, toIdx: number) => void
	deleteTimelineFeature: (featureId: string) => void
	renameTimelineFeature: (featureId: string, label: string) => void
	groupTimelineFeatures: (featureIds: string[], name?: string) => void
	ungroupTimelineGroup: (groupId: string) => void
	toggleTimelineGroupCollapsed: (groupId: string) => void
	rerunStaleAiFeature: (featureId: string) => Promise<void>

	// Editorial & Print Publishing (M1: Pages, Facing Spreads, Master Pages, Bleed/Grids, Rulers & Print Preview)
	editingMasterPageId: string | null
	printPreviewMode: boolean
	updatePrintSettings: (
		patch: Partial<import('../lib/editorial/editorialTypes').PrintDocSettings>,
		commit?: boolean
	) => void
	setRulerUnit: (unit: import('../lib/editorial/editorialTypes').RulerUnit) => void
	togglePrintPreviewMode: (next?: boolean) => void
	setFacingPages: (enabled: boolean) => void
	insertEditorialPage: (opts?: {
		count?: number
		afterPageId?: string | null
		masterPageId?: string | null
		width?: number
		height?: number
	}) => void
	deleteEditorialPage: (pageId: string) => void
	reorderEditorialPage: (pageId: string, targetIndex: number) => void
	updatePageEditorialProps: (
		pageId: string,
		patch: Partial<import('../lib/types').ArtboardSpec>,
		commit?: boolean
	) => void
	createMasterPage: (opts?: {
		prefix?: string
		name?: string
		facing?: boolean
		includeStarterFolio?: boolean
	}) => string | null
	deleteMasterPage: (masterId: string) => void
	assignMasterPage: (pageId: string, masterId: string | null) => void
	enterMasterPageEdit: (masterId: string) => void
	exitMasterPageEdit: () => void
	addMasterPageLayer: (
		masterId: string,
		layer: import('../lib/editorial/editorialTypes').MasterLayer
	) => void
	updateMasterPageLayer: (
		masterId: string,
		layerId: string,
		patch: Partial<import('../lib/editorial/editorialTypes').MasterLayer>,
		commit?: boolean
	) => void
	deleteMasterPageLayer: (masterId: string, layerId: string) => void
	toggleMasterLayerPlacement: (masterId: string, layerId: string) => void
	overrideMasterLayerOnPage: (pageId: string, masterLayerId: string) => string | null
	resetPageMasterOverrides: (pageId: string) => void

	// M1.5 Chemin de Fer (Flatplan) Studio & Live Blueprint Overlay
	flatplanViewOpen: boolean
	focusSpreadSeq: number
	toggleFlatplanView: (next?: boolean) => void
	setFlatplanViewOpen: (open: boolean) => void
	toggleFlatplanOverlay: (next?: boolean) => void
	setFlatplanOverlayOpacity: (opacity: number) => void
	updatePageFlatplan: (
		pageId: string,
		patch: Partial<import('../lib/editorial/editorialTypes').PageFlatplanSpec>,
		commit?: boolean
	) => void
	applyFlatplanArchetype: (
		pageId: string,
		archetypeId: import('../lib/editorial/flatplanEngine').FlatplanArchetypeId,
		partnerRightPageId?: string | null
	) => void
	addFlatplanBlock: (
		pageId: string,
		block: Omit<import('../lib/editorial/editorialTypes').FlatplanBlock, 'id'>
	) => string | null
	updateFlatplanBlock: (
		pageId: string,
		blockId: string,
		patch: Partial<import('../lib/editorial/editorialTypes').FlatplanBlock>,
		commit?: boolean
	) => void
	deleteFlatplanBlock: (pageId: string, blockId: string) => void
	reorderFlatplanSpread: (fromSpreadIndex: number, toSpreadIndex: number) => void
	padDocumentToSignature: () => void
	jumpToSpreadOnCanvas: (pageId: string) => void

	// M2 Rich Story, Multi-Frame Threading, Style Sheets, Text Wrap & Picture Frames
	editingStoryState: {
		storyId: string
		frameLayerId: string
		caretOffset: number
		anchorOffset: number
	} | null
	threadingStoryState: { sourceLayerId: string; storyId: string } | null
	editingPictureFrameLayerId: string | null
	setEditingStoryState: (
		state: {
			storyId: string
			frameLayerId: string
			caretOffset: number
			anchorOffset: number
		} | null
	) => void
	setThreadingStoryState: (state: { sourceLayerId: string; storyId: string } | null) => void
	setEditingPictureFrameLayerId: (layerId: string | null) => void
	createStoryFrame: (opts?: {
		x?: number
		y?: number
		width?: number
		height?: number
		columns?: number
		text?: string
		paragraphStyleId?: string
		name?: string
		threadFromLayerId?: string | null
	}) => string
	threadStoryFrames: (sourceLayerId: string, targetLayerId: string) => boolean
	unthreadStoryFrame: (layerId: string) => void
	updateStoryPlainText: (storyId: string, nextText: string, commit?: boolean) => void
	applyParagraphStyleToStory: (
		storyId: string,
		styleId: string,
		paragraphIndex?: number | null
	) => void
	applyCharacterStyleToStory: (
		storyId: string,
		charStyleId: string | undefined,
		range?: { start: number; end: number } | null
	) => void
	upsertParagraphStyle: (
		style: import('../lib/editorial/editorialTypes').ParagraphStyleDef,
		commit?: boolean
	) => void
	deleteParagraphStyle: (styleId: string) => void
	upsertCharacterStyle: (
		style: import('../lib/editorial/editorialTypes').CharacterStyleDef,
		commit?: boolean
	) => void
	deleteCharacterStyle: (styleId: string) => void
	updateStoryFrameSpec: (
		layerId: string,
		patch: Partial<import('../lib/editorial/editorialTypes').StoryFrameSpec>,
		commit?: boolean
	) => void
	updateLayerTextWrap: (
		layerId: string,
		patch: Partial<import('../lib/editorial/editorialTypes').TextWrapSpec>,
		commit?: boolean
	) => void
	createPictureFrame: (opts?: {
		x?: number
		y?: number
		width?: number
		height?: number
		shape?: import('../lib/editorial/editorialTypes').PictureFrameShape
		name?: string
		srcDataUrl?: string
	}) => string
	toggleLayerPictureFrame: (
		layerId: string,
		shape?: import('../lib/editorial/editorialTypes').PictureFrameShape
	) => void
	updatePictureFrameSpec: (
		layerId: string,
		patch: Partial<import('../lib/editorial/editorialTypes').PictureFrameSpec>,
		commit?: boolean
	) => void
	fitPictureFrameContent: (
		layerId: string,
		mode: 'fill-proportional' | 'fit-content' | 'center' | 'fit-frame-to-content' | 'reset',
		contentSize?: { width: number; height: number }
	) => void
	materializeFlatplanToLiveFrames: (pageIds: string[]) => number

	// M3 Native Editorial Tables, Live Preflight & CMYK Soft-Proofing
	tableEditorPanelOpen: boolean
	setTableEditorPanelOpen: (open: boolean) => void
	createEditorialTableLayer: (opts?: {
		x?: number
		y?: number
		spec?: Partial<import('../lib/editorial/editorialTypes').VectorTableSpec>
		name?: string
	}) => string
	updateEditorialTableSpec: (
		layerId: string,
		nextSpec: import('../lib/editorial/editorialTypes').VectorTableSpec,
		commit?: boolean
	) => void
	updateCmykSoftProof: (
		patch: Partial<import('../lib/editorial/editorialTypes').CmykSoftProofSettings>
	) => void
	applyPreflightQuickFix: (issue: import('../lib/editorial/preflight').PreflightIssue) => void

	// M4 CSV/JSON Data Merge
	dataMergePanelOpen: boolean
	setDataMergePanelOpen: (open: boolean) => void
	setDocumentDataMerge: (
		spec: import('../lib/editorial/editorialTypes').DataMergeSpec | undefined
	) => void
	stepDataMergePreviewIndex: (index: number) => void
	toggleDataMergePreview: (enabled: boolean) => void
	generateMergedDocumentFromRecords: (
		layout: import('../lib/editorial/dataMerge').DataMergeLayoutMode,
		imageAssets?: Record<string, string>
	) => void
}

export type StudioSliceCreator<T> = StateCreator<StudioState, [], [], T>
