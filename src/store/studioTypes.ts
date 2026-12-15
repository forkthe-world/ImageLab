import type { StateCreator } from 'zustand'
import type { CropAspectPreset, CropRect } from '../lib/canvasCrop'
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
import type {
	ActiveOpCardKind,
	AiActionKind,
	AiInputSource,
	ApiSettings,
	AspectRatio,
	BatchCandidate,
	BatchSweepMode,
	BrushPresetId,
	BrushTargetMode,
	CanvasSelection,
	CanvasWrapMode,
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
	LayerModuleId,
	LayerPixelSampling,
	LayerRelightOverride,
	Light3D,
	MarqueeKind,
	OpenRouterBudget,
	PatternLayerSpec,
	PenToolMode,
	PerceptionUvTransform,
	PixelPostProcessParams,
	ProceduralSvgSpec,
	ReasoningEffort,
	ReferenceSlot,
	RelightSettings,
	ResolutionTier,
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

export interface ToastNotice {
	id: number
	message: string
	tone: 'info' | 'success' | 'error'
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
	cropDialogOpen: boolean
	scopesOpen: boolean
	newDocOpen: boolean
	shortcutsOpen: boolean
	aboutOpen: boolean
	toast: ToastNotice | null
	selectedLightId: string | null
	pickingFocus: boolean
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
	shapeDrawMode: 'layer' | 'pixels'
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
	convertDialogState: { layerId: string; initialTarget?: LayerConvertTarget } | null
	customPatterns: CustomPatternSwatch[]
	canvasWrapMode: CanvasWrapMode
	snapEnabled: boolean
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
	pickingWhiteBalance: boolean
	healMode: HealToolMode
	cloneSourcePt: { x: number; y: number } | null
	cloneAligned: boolean
	toneBrushMode: ToneBrushMode
	toneBrushRange: ToneRange
	toneBrushStrength: number
	spongeSaturate: boolean

	// Dual History (Dockable Snapshots + Fusion 360 Procedural Timeline) State
	compareSnapshotId: string | null
	timelineScopeFilter: 'all' | 'layer'
	timelineSelectedFeatureIds: string[]
	timelinePlaying: boolean
	hoveredTimelineFeatureId: string | null

	// Actions
	setWorkspaceHydrated: (hydrated: boolean) => void
	setSnapEnabled: (enabled: boolean) => void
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
	setAutosaveState: (next: AutosaveState) => void
	hydrateWorkspace: (slice: PersistedWorkspaceSlice, savedAt: number | null) => void
	replaceWithDemo: (kind: 'mug' | 'sol' | 'blank') => Promise<void>
	initDemo: (kind: 'mug' | 'sol' | 'blank') => Promise<void>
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
	setExportOpen: (open: boolean) => void
	setCropDialogOpen: (open: boolean) => void
	setScopesOpen: (open: boolean) => void
	setNewDocOpen: (open: boolean) => void
	setShortcutsOpen: (open: boolean) => void
	setAboutOpen: (open: boolean) => void
	showToast: (message: string, tone?: 'info' | 'success' | 'error') => void
	clearToast: () => void
	setSelectedLightId: (id: string | null) => void
	setPickingFocus: (v: boolean) => void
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
	setBrushTargetMode: (mode: BrushTargetMode) => void
	setEraserMode: (mode: EraserMode) => void
	setPenMode: (mode: PenToolMode) => void
	setPenOutputMode: (mode: 'shape' | 'path') => void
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
	setShapeOptions: (
		patch: Partial<{
			kind: VectorShapeKind
			drawMode: 'layer' | 'pixels'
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
	addBlankPaintLayer: () => string
	addAdjustmentLayer: (opts?: {
		name?: string
		adjustments?: Partial<ColorAdjustments>
		clippedToBelow?: boolean
	}) => string
	extractAdjustmentsToLayer: (layerId: string) => string | null
	addAiGuideLayer: () => string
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
		opts?: { reframe?: boolean; commit?: boolean; label?: string }
	) => void
	convertLayerShapeToPath: (layerId: string) => boolean
	applyVectorBoolean: (op: VectorBooleanOp, layerIds?: string[]) => string | null
	stampVectorShapeOnLayer: (
		layerId: string,
		spec: VectorShapeSpec & { x: number; y: number }
	) => Promise<void>
	rasterizeLayer: (id: string, recordHistory?: boolean) => Promise<Layer | null>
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
	}) => void
	addTextLayer: (text?: string) => void
	addTextLayerAt: (x: number, y: number, text?: string) => string
	updateLayer: (id: string, patch: Partial<Layer>, recordHistory?: boolean, label?: string) => void
	updateLayerAdjustments: (
		id: string,
		patch: Partial<ColorAdjustments>,
		recordHistory?: boolean
	) => void
	updateTextStyle: (id: string, patch: Partial<TextLayerStyle>, recordHistory?: boolean) => void
	deleteLayer: (id: string) => void
	deleteLayers: (ids: string[]) => number
	duplicateLayer: (id: string) => void
	duplicateLayers: (ids: string[]) => void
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
	resizeDocumentCanvas: (width: number, height: number) => void
	setLayerColorTag: (layerId: string, tag: Layer['colorTag']) => void
	updatePostFx: (patch: Partial<StudioDocument['postFx']>, recordHistory?: boolean) => void
	resetPostFx: () => void
	groupSelectedLayers: () => void
	ungroupLayers: (groupId: string) => void
	updateGroup: (
		groupId: string,
		patch: Partial<NonNullable<StudioDocument['groups']>[number]>,
		recordHistory?: boolean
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
	loadMaskAsSelection: (id: string) => Promise<void>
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
		unlitReferenceDataUrl?: string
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
	updateDepthFx: (patch: Partial<DepthFxSettings>, commit?: boolean) => void

	// References & Brand Kit
	addReference: (slot: Omit<ReferenceSlot, 'id'>) => void
	removeReference: (id: string) => void
	toggleReference: (id: string) => void
	updateReferenceRole: (id: string, role: ReferenceSlot['role']) => void
	addSwatch: (name: string, hex: string) => void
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
	setPickingWhiteBalance: (picking: boolean) => void
	applyNeutralWhiteBalanceSample: (layerId: string, hex: string) => void
	setRetouchOptions: (
		patch: Partial<{
			healMode: HealToolMode
			cloneSourcePt: { x: number; y: number } | null
			cloneAligned: boolean
			toneBrushMode: ToneBrushMode
			toneBrushRange: ToneRange
			toneBrushStrength: number
			spongeSaturate: boolean
		}>
	) => void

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
}

export type StudioSliceCreator<T> = StateCreator<StudioState, [], [], T>
