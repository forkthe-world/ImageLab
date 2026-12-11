import type { StateCreator } from 'zustand'
import type { CropAspectPreset, CropRect } from '../lib/canvasCrop'
import type { AlignOp, DistributeAxis } from '../lib/layerAlign'
import type {
	ActiveOpCardKind,
	AiActionKind,
	AiInputSource,
	ApiSettings,
	AspectRatio,
	BrushPresetId,
	CanvasSelection,
	ColorAdjustments,
	DepthColormap,
	DepthFxSettings,
	HistoryOpKind,
	InspectorTab,
	IntrinsicPbrMapKind,
	Layer,
	LayerModuleId,
	LayerRelightOverride,
	Light3D,
	OpenRouterBudget,
	PerceptionUvTransform,
	ReasoningEffort,
	ReferenceSlot,
	RelightSettings,
	ResolutionTier,
	SelectionShape,
	StudioDocument,
	SymmetryMode,
	TextLayerStyle,
	ToolId,
	UsageLedgerEntry,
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
	settingsOpen: boolean
	exportOpen: boolean
	cropDialogOpen: boolean
	scopesOpen: boolean
	newDocOpen: boolean
	shortcutsOpen: boolean
	toast: ToastNotice | null
	selectedLightId: string | null
	pickingFocus: boolean
	segPickAction: 'opacity-mask' | 'ai-mask' | 'extract-layer' | null
	brushSize: number
	brushHardness: number
	brushOpacity: number
	brushColor: string
	brushSecondaryColor: string
	brushPreset: BrushPresetId
	symmetryMode: SymmetryMode
	activeSelection: CanvasSelection | null
	marqueeShape: SelectionShape
	cropRect: CropRect | null
	cropAspect: CropAspectPreset
	shapeKind: VectorShapeKind
	shapeDrawMode: 'layer' | 'pixels'
	shapeFill: string
	shapeFill2: string
	shapeUseGradient: boolean
	shapeStroke: string
	shapeStrokeWidth: number
	patternDialogOpen: boolean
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

	// Actions
	setWorkspaceHydrated: (hydrated: boolean) => void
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
	setSettingsOpen: (open: boolean) => void
	setExportOpen: (open: boolean) => void
	setCropDialogOpen: (open: boolean) => void
	setScopesOpen: (open: boolean) => void
	setNewDocOpen: (open: boolean) => void
	setShortcutsOpen: (open: boolean) => void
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
			color: string
			secondaryColor: string
			preset: BrushPresetId
			symmetry: SymmetryMode
			doodleColor: string
		}>
	) => void
	swapBrushColors: () => void
	setActiveSelection: (sel: CanvasSelection | null) => void
	setMarqueeShape: (shape: SelectionShape) => void
	setCropRect: (rect: CropRect | null) => void
	setCropAspect: (aspect: CropAspectPreset) => void
	applyActiveCrop: () => void
	cancelActiveCrop: () => void
	trimCropToVisible: () => void
	applySelectionToMask: (mode?: 'opacity' | 'ai-edit') => void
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
			stroke: string
			strokeWidth: number
		}>
	) => void
	setPatternDialogOpen: (open: boolean) => void
	addBlankPaintLayer: () => string
	addVectorShapeLayer: (spec: VectorShapeSpec & { x: number; y: number }) => string
	stampVectorShapeOnLayer: (
		layerId: string,
		spec: VectorShapeSpec & { x: number; y: number }
	) => Promise<void>
	rasterizeLayer: (id: string, recordHistory?: boolean) => Promise<Layer | null>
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
	updateDepthFx: (patch: Partial<DepthFxSettings>) => void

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
}

export type StudioSliceCreator<T> = StateCreator<StudioState, [], [], T>
