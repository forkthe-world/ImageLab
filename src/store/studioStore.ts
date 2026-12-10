// Zustand Studio Store
// --------------------
// Description: Multi-document state, non-destructive op history, 3D relighting, and Nano Banana 3 orchestration.

import { create } from 'zustand'
import { AiClientError, runNanoBanana } from '../lib/aiClient'
import { buildDerivedAiFilterLayer, insertAiFilterLayerAbove } from '../lib/aiLayerStack'
import { applyCanvasCrop, applyCanvasResize, type CropRect } from '../lib/canvasCrop'
import { buildVectorShapeSvg } from '../lib/vectorShapes'
import { resolveHistoryOpFeature } from '../lib/layerModules'
import {
	createBlankDocument,
	createMugRelightDemo,
	createSolPosterDemo,
	DEFAULT_ADJUSTMENTS,
	DEFAULT_POST_FX,
	defaultRelight
} from '../lib/demoProjects'
import { computeHistoryCoalesceKey, pushCoalescedHistory } from '../lib/historyCoalesce'
import { clearDocFileHandle } from '../lib/fileHandles'
import { detId, makeId } from '../lib/id'
import {
	computeAlignedLayerPatches,
	computeDistributedLayerPatches,
	type AlignOp,
	type DistributeAxis
} from '../lib/layerAlign'
import {
	computeRangeSelection,
	normalizeSelectedIds,
	reorderLayerBlock,
	stepLayerBlockOrder,
	toggleSelectionId
} from '../lib/layerSelection'
import type { AutosaveState, PersistedWorkspaceSlice } from '../lib/workspacePersistence'
import { applyAlphaLockPreserve, applyBytePreservingMask } from '../lib/maskComposite'
import {
	autoAlignImageToSource,
	autoAlignPerceptionMap,
	convertUvTransformToLayerBox,
	DEFAULT_PERCEPTION_TRANSFORM,
	isIdentityPerceptionTransform,
	pickClosestAspectRatio,
	prepareAlignedSource,
	preparePerceptionSource,
	remapPerceptionTransformBetweenBoxes,
	unpadImageResult,
	unpadPerceptionResult,
	type LayerBox
} from '../lib/perceptionAlign'
import { computeCanvasDims, estimateRequestCost } from '../lib/pricing'
import { summarizeRelightLights } from '../lib/prompts'
import {
	createMaskFromSegmentationClick,
	extractCutoutDataUrlFromMask
} from '../lib/segmentationMask'
import { extractEditableSvgLayers } from '../lib/svgParser'
import type {
	ActiveOpCardKind,
	AiActionKind,
	AiInputSource,
	ApiSettings,
	AspectRatio,
	BlendMode,
	ColorAdjustments,
	DepthColormap,
	DepthFxSettings,
	DocumentContentSnapshot,
	HistoryOpKind,
	InspectorTab,
	Layer,
	LayerModuleId,
	VectorShapeSpec,
	IntrinsicPbrMapKind,
	LayerRelightOverride,
	Light3D,
	OpenRouterBudget,
	PerceptionUvTransform,
	ReasoningEffort,
	ReferenceSlot,
	RelightSettings,
	ResolutionTier,
	StudioDocument,
	TextLayerStyle,
	ToolId,
	UsageLedgerEntry,
	ViewChannel,
	WipeMode,
	WorkspaceMode
} from '../lib/types'

const SETTINGS_STORAGE_KEY = 'imagelab_settings_v1'
const SETTINGS_SESSION_KEY = 'imagelab_session_keys_v1'
const COLOR_SCHEME_KEY = 'imagelab-color-scheme'
const MAX_HISTORY = 30

export const DEFAULT_SETTINGS: ApiSettings = {
	provider: 'openrouter',
	model: 'google/gemini-nano-banana-3',
	openRouterKey: '',
	geminiKey: '',
	keyStorageMode: 'local',
	defaultResolution: '1K',
	defaultEffort: 'minimal',
	webSearchEnabled: false,
	colorScheme: 'light',
	locale: 'en'
}

function loadInitialSettings(): ApiSettings {
	if (typeof window === 'undefined') return DEFAULT_SETTINGS
	try {
		const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY)
		const parsed = raw ? (JSON.parse(raw) as Partial<ApiSettings>) : {}
		const mode = parsed.keyStorageMode === 'session' ? 'session' : 'local'
		if (mode === 'session') {
			const sesRaw = window.sessionStorage.getItem(SETTINGS_SESSION_KEY)
			const sesKeys = sesRaw
				? (JSON.parse(sesRaw) as { openRouterKey?: string; geminiKey?: string })
				: {}
			return {
				...DEFAULT_SETTINGS,
				...parsed,
				keyStorageMode: 'session',
				openRouterKey: sesKeys.openRouterKey ?? '',
				geminiKey: sesKeys.geminiKey ?? ''
			}
		}
		return { ...DEFAULT_SETTINGS, ...parsed, keyStorageMode: 'local' }
	} catch {
		return DEFAULT_SETTINGS
	}
}

function persistSettingsToStorage(next: ApiSettings): void {
	if (typeof window === 'undefined') return
	const mode = next.keyStorageMode === 'session' ? 'session' : 'local'
	try {
		if (mode === 'session') {
			const safePrefs: ApiSettings = {
				...next,
				keyStorageMode: 'session',
				openRouterKey: '',
				geminiKey: ''
			}
			window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(safePrefs))
			window.sessionStorage.setItem(
				SETTINGS_SESSION_KEY,
				JSON.stringify({
					openRouterKey: next.openRouterKey,
					geminiKey: next.geminiKey
				})
			)
		} else {
			window.localStorage.setItem(
				SETTINGS_STORAGE_KEY,
				JSON.stringify({ ...next, keyStorageMode: 'local' })
			)
			window.sessionStorage.removeItem(SETTINGS_SESSION_KEY)
		}
	} catch {
		// Ignore storage restrictions
	}
}

export function applyColorSchemeMeta(scheme: 'system' | 'light' | 'dark'): void {
	if (typeof document === 'undefined') return
	const meta = document.querySelector('meta[name="color-scheme"]')
	const val = scheme === 'system' ? 'light dark' : scheme
	if (meta) meta.setAttribute('content', val)
	try {
		window.localStorage.setItem(COLOR_SCHEME_KEY, scheme)
	} catch {
		// Ignore storage restrictions
	}
}

function makeSnapshot(doc: StudioDocument): DocumentContentSnapshot {
	return {
		width: doc.width,
		height: doc.height,
		aspectRatio: doc.aspectRatio,
		backgroundColor: doc.backgroundColor,
		layers: structuredClone(doc.layers),
		groups: doc.groups ? structuredClone(doc.groups) : undefined,
		postFx: doc.postFx ? { ...doc.postFx } : undefined,
		selectedLayerId: doc.selectedLayerId,
		relight: structuredClone(doc.relight),
		depthFx: structuredClone(doc.depthFx)
	}
}

function pushDocHistory(
	doc: StudioDocument,
	label: string,
	kind: HistoryOpKind,
	costUsd?: number
): StudioDocument {
	const coalesceKey = computeHistoryCoalesceKey(kind, label, doc.selectedLayerId, costUsd)
	const nextOp = {
		id: makeId('op'),
		label,
		kind,
		timestamp: new Date().toISOString(),
		costUsd,
		coalesceKey,
		mergeCount: 1,
		snapshot: makeSnapshot(doc)
	}
	const { history, historyIndex } = pushCoalescedHistory(
		doc.history,
		doc.historyIndex,
		nextOp,
		MAX_HISTORY
	)
	return {
		...doc,
		history,
		historyIndex,
		modifiedAt: Date.now()
	}
}

export interface BusyJobState {
	id: string
	label: string
	startedAt: number
	estimatedCostUsd: number
}

export type { InspectorTab } from '../lib/types'

export interface ToastNotice {
	id: number
	message: string
	tone: 'info' | 'success' | 'error'
}

interface StudioState {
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
	brushPreset: import('../lib/types').BrushPresetId
	symmetryMode: import('../lib/types').SymmetryMode
	shapeKind: import('../lib/types').VectorShapeKind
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
			preset: import('../lib/types').BrushPresetId
			symmetry: import('../lib/types').SymmetryMode
			doodleColor: string
		}>
	) => void
	setShapeOptions: (
		patch: Partial<{
			kind: import('../lib/types').VectorShapeKind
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
	mergeLayerDown: (id: string) => void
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

function updateActiveDoc(
	state: StudioState,
	updater: (doc: StudioDocument) => StudioDocument
): Partial<StudioState> {
	const idx = state.documents.findIndex((d) => d.id === state.activeDocId)
	if (idx < 0) return {}
	const next = [...state.documents]
	next[idx] = updater(next[idx])
	return { documents: next }
}

const initialBlank = createBlankDocument('ImageLab Studio', '1:1', '1K', '#0e1015')

export const useStudioStore = create<StudioState>((set, get) => ({
	documents: [initialBlank],
	activeDocId: initialBlank.id,
	settings: loadInitialSettings(),
	workspaceMode: 'relight',
	activeTool: 'light',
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
	leftPanelOpen: true,
	rightPanelOpen: true,
	settingsOpen: false,
	exportOpen: false,
	cropDialogOpen: false,
	scopesOpen: false,
	newDocOpen: false,
	shortcutsOpen: false,
	toast: null,
	selectedLightId: 'light-key',
	pickingFocus: false,
	segPickAction: null,
	brushSize: 42,
	brushHardness: 0.72,
	brushOpacity: 1,
	brushColor: '#c4681e',
	brushPreset: 'round',
	symmetryMode: 'none',
	shapeKind: 'rounded-rect',
	shapeFill: '#c4681e',
	shapeFill2: '#e58e45',
	shapeUseGradient: false,
	shapeStroke: '#201815',
	shapeStrokeWidth: 2,
	patternDialogOpen: false,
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

	setWorkspaceHydrated: (workspaceHydrated) => set({ workspaceHydrated }),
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
				activeDocId: activeDoc?.id ?? slice.activeDocId,
				selectedLayerIds: activeDoc?.selectedLayerId ? [activeDoc.selectedLayerId] : [],
				selectedLightId,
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
			const doc =
				kind === 'mug'
					? await createMugRelightDemo()
					: kind === 'sol'
						? await createSolPosterDemo()
						: createBlankDocument('Untitled Canvas', '1:1', '1K', '#f6f3ec')

			set((s) => ({
				documents: [doc],
				activeDocId: doc.id,
				selectedLayerIds: doc.selectedLayerId ? [doc.selectedLayerId] : [],
				workspaceMode: kind === 'mug' ? 'relight' : 'compose',
				activeTool: kind === 'mug' ? 'light' : 'select',
				inspectorTab: kind === 'mug' ? 'relight' : 'ai',
				viewChannel: 'composite',
				selectedLightId: doc.relight.lights[0]?.id ?? null,
				usageLedger: [],
				sessionSpendUsd: 0,
				workspaceHydrated: true,
				autosaveState: { status: 'idle', savedAt: null },
				cleanSyncSeq: s.cleanSyncSeq + 1,
				fitRequestSeq: s.fitRequestSeq + 1,
				statusMessage: `Reset workspace to ${doc.name}`
			}))
		} catch (err) {
			set({
				lastError: err instanceof Error ? err.message : 'Failed to reset workspace'
			})
		}
	},

	initDemo: async (kind) => {
		try {
			const doc =
				kind === 'mug'
					? await createMugRelightDemo()
					: kind === 'sol'
						? await createSolPosterDemo()
						: createBlankDocument('Untitled Canvas', '1:1', '1K', '#f6f3ec')

			set((s) => {
				const existing = s.documents.find((d) => d.id === doc.id)
				const nextDocs = existing
					? s.documents.map((d) => (d.id === doc.id ? doc : d))
					: [...s.documents.filter((d) => d.layers.length > 0 || d.id !== initialBlank.id), doc]
				return {
					documents: nextDocs,
					activeDocId: doc.id,
					selectedLayerIds: doc.selectedLayerId ? [doc.selectedLayerId] : [],
					workspaceMode: kind === 'mug' ? 'relight' : 'compose',
					activeTool: kind === 'mug' ? 'light' : 'select',
					inspectorTab: kind === 'mug' ? 'relight' : 'ai',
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
		set((s) => ({
			documents: [...s.documents, doc],
			activeDocId: doc.id,
			selectedLayerIds: doc.selectedLayerId ? [doc.selectedLayerId] : [],
			selectedLightId: doc.relight.lights[0]?.id ?? null,
			fitRequestSeq: s.fitRequestSeq + 1,
			statusMessage: `Opened ${doc.name}`
		})),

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
				selectedLayerIds: target.selectedLayerId ? [target.selectedLayerId] : [],
				selectedLightId: target.relight.lights[0]?.id ?? null,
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
					selectedLayerIds: [],
					selectedLightId: null,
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
				selectedLayerIds: activeTarget?.selectedLayerId ? [activeTarget.selectedLayerId] : [],
				selectedLightId: activeTarget?.relight.lights[0]?.id ?? null,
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
					selectedLayerIds: [],
					selectedLightId: null,
					fitRequestSeq: s.fitRequestSeq + 1
				}
			}
			const activeKept = remaining.some((d) => d.id === s.activeDocId)
			const nextActive = activeKept ? s.activeDocId : remaining[remaining.length - 1]!.id
			const activeTarget = remaining.find((d) => d.id === nextActive) ?? remaining[0]
			return {
				documents: remaining,
				activeDocId: nextActive,
				selectedLayerIds: activeTarget?.selectedLayerId ? [activeTarget.selectedLayerId] : [],
				selectedLightId: activeTarget?.relight.lights[0]?.id ?? null,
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
				selectedLayerIds: copy.selectedLayerId ? [copy.selectedLayerId] : [],
				selectedLightId: copy.relight.lights[0]?.id ?? null,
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

	setWorkspaceMode: (mode) =>
		set(() => ({
			workspaceMode: mode,
			inspectorTab:
				mode === 'generate'
					? 'ai'
					: mode === 'relight'
						? 'relight'
						: mode === 'inspect'
							? 'layer'
							: 'ai',
			activeTool: mode === 'relight' ? 'light' : mode === 'inspect' ? 'wipe' : 'select',
			wipeEnabled: mode === 'inspect' ? get().wipeEnabled : false
		})),

	setActiveTool: (tool) =>
		set((s) => ({
			activeTool: tool,
			wipeEnabled: tool === 'wipe' ? !s.wipeEnabled : s.wipeEnabled,
			...(tool === 'cutout'
				? { aiAction: 'cutout' as AiActionKind, inspectorTab: 'ai' as InspectorTab }
				: {}),
			...(tool === 'mask-brush'
				? { aiAction: 'edit' as AiActionKind, activeOpCard: 'mask' as ActiveOpCardKind }
				: {}),
			...(tool === 'paint' ? { activeOpCard: 'paint' as ActiveOpCardKind } : {}),
			...(tool === 'shape' ? { activeOpCard: 'shape' as ActiveOpCardKind } : {}),
			...(tool === 'light' ? { activeOpCard: 'light' as ActiveOpCardKind } : {})
		})),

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
	setInspectorTab: (tab) => set({ inspectorTab: tab }),
	setLeftPanelOpen: (open) => set({ leftPanelOpen: open }),
	setRightPanelOpen: (open) => set({ rightPanelOpen: open }),
	setSettingsOpen: (open) => set({ settingsOpen: open }),
	setExportOpen: (open) => set({ exportOpen: open }),
	setCropDialogOpen: (open) => set({ cropDialogOpen: open }),
	setScopesOpen: (open) => set({ scopesOpen: open }),
	setNewDocOpen: (open) => set({ newDocOpen: open }),
	setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
	showToast: (message, tone = 'info') =>
		set({ toast: { id: Date.now(), message, tone }, statusMessage: message }),
	clearToast: () => set({ toast: null }),
	setSelectedLightId: (id) => set({ selectedLightId: id }),
	setPickingFocus: (v) => set({ pickingFocus: v, segPickAction: v ? null : get().segPickAction }),
	setSegPickAction: (mode) =>
		set({ segPickAction: mode, pickingFocus: mode ? false : get().pickingFocus }),
	setBrush: (patch) =>
		set((s) => ({
			brushSize: patch.size ?? s.brushSize,
			brushHardness: patch.hardness ?? s.brushHardness,
			brushOpacity: patch.opacity ?? s.brushOpacity,
			brushColor: patch.color ?? s.brushColor,
			brushPreset: patch.preset ?? s.brushPreset,
			symmetryMode: patch.symmetry ?? s.symmetryMode,
			doodleColor: patch.doodleColor ?? s.doodleColor
		})),
	setShapeOptions: (patch) =>
		set((s) => ({
			shapeKind: patch.kind ?? s.shapeKind,
			shapeFill: patch.fill ?? s.shapeFill,
			shapeFill2: patch.fill2 ?? s.shapeFill2,
			shapeUseGradient: patch.useGradient ?? s.shapeUseGradient,
			shapeStroke: patch.stroke ?? s.shapeStroke,
			shapeStrokeWidth: patch.strokeWidth ?? s.shapeStrokeWidth
		})),
	setPatternDialogOpen: (open) => set({ patternDialogOpen: open }),

	addBlankPaintLayer: () => {
		const id = makeId('layer')
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const layer: Layer = {
					id,
					name: 'Paint Layer',
					kind: 'raster',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x: 0,
					y: 0,
					width: doc.width,
					height: doc.height,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				return pushDocHistory(
					{ ...doc, layers: [...doc.layers, layer], selectedLayerId: id },
					'Add Paint Layer',
					'layer'
				)
			})
		)
		return id
	},

	addVectorShapeLayer: (spec) => {
		const id = makeId('layer')
		const shapeSpec: VectorShapeSpec = {
			kind: spec.kind,
			width: Math.max(8, Math.round(spec.width)),
			height: Math.max(8, Math.round(spec.height)),
			fillColor: spec.fillColor,
			fillColor2: spec.fillColor2,
			useGradient: spec.useGradient,
			gradientAngle: spec.gradientAngle,
			strokeColor: spec.strokeColor,
			strokeWidth: spec.strokeWidth,
			cornerRadius: spec.cornerRadius ?? (spec.kind === 'rounded-rect' ? 24 : undefined),
			sides: spec.sides ?? (spec.kind === 'star' ? 5 : spec.kind === 'polygon' ? 6 : undefined)
		}
		const svgMarkup = buildVectorShapeSvg(shapeSpec)
		const labelMap: Record<VectorShapeSpec['kind'], string> = {
			rect: 'Rectangle',
			'rounded-rect': 'Rounded Rect',
			ellipse: 'Ellipse',
			polygon: 'Polygon',
			star: 'Star',
			line: 'Line',
			arrow: 'Arrow'
		}
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				const layer: Layer = {
					id,
					name: labelMap[spec.kind],
					kind: 'svg',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x: Math.round(spec.x),
					y: Math.round(spec.y),
					width: shapeSpec.width,
					height: shapeSpec.height,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					svgMarkup,
					shapeSpec,
					enabledModules: ['shape'],
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				return pushDocHistory(
					{ ...doc, layers: [...doc.layers, layer], selectedLayerId: id },
					'Add Shape',
					'layer'
				)
			}),
			selectedLayerIds: [id],
			focusedLayerModule: 'shape',
			activeOpCard: 'shape'
		}))
		return id
	},

	setActiveOpCard: (activeOpCard) => set({ activeOpCard }),
	setFocusedLayerModule: (focusedLayerModule) => set({ focusedLayerModule }),

	addLayerModule: (layerId, mod) =>
		set((s) => ({
			...updateActiveDoc(s, (doc) => ({
				...doc,
				selectedLayerId: layerId,
				layers: doc.layers.map((l) => {
					if (l.id !== layerId) return l
					const cur = l.enabledModules ?? []
					if (cur.includes(mod)) return l
					return { ...l, enabledModules: [...cur, mod] }
				}),
				modifiedAt: Date.now()
			})),
			rightPanelOpen: true,
			inspectorTab: 'layer',
			focusedLayerModule: mod
		})),

	removeLayerModule: (layerId, mod) =>
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				const nextLayers = doc.layers.map((l) => {
					if (l.id !== layerId) return l
					const nextModules = (l.enabledModules ?? []).filter((m) => m !== mod)
					let nextAdj = l.adjustments
					if (mod === 'tone') {
						nextAdj = {
							...l.adjustments,
							exposure: 0,
							contrast: 0,
							saturation: 0,
							temperature: 0,
							tint: 0,
							vignette: 0
						}
					} else if (mod === 'darkroom') {
						nextAdj = {
							...l.adjustments,
							highlights: 0,
							shadows: 0,
							whites: 0,
							blacks: 0,
							clarity: 0,
							dehaze: 0
						}
					} else if (mod === 'wheels') {
						nextAdj = {
							...l.adjustments,
							shadowTint: [0, 0],
							midtoneTint: [0, 0],
							highlightTint: [0, 0]
						}
					}
					return {
						...l,
						enabledModules: nextModules,
						adjustments: nextAdj,
						...(mod === 'mask' ? { maskDataUrl: undefined, maskFeather: 0 } : {})
					}
				})
				const nextDoc: StudioDocument = {
					...doc,
					layers: nextLayers,
					...(mod === 'print-fx' ? { postFx: { ...DEFAULT_POST_FX } } : {})
				}
				return pushDocHistory(nextDoc, `Remove ${mod}`, 'layer')
			}),
			activeOpCard: s.activeOpCard === mod ? null : s.activeOpCard,
			focusedLayerModule: s.focusedLayerModule === mod ? null : s.focusedLayerModule
		})),

	updateVectorShapeSpec: (layerId, patch, commit) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc: StudioDocument = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== layerId || !l.shapeSpec) return l
						const nextSpec: VectorShapeSpec = {
							...l.shapeSpec,
							...patch,
							width: Math.max(8, Math.round(patch.width ?? l.shapeSpec.width)),
							height: Math.max(8, Math.round(patch.height ?? l.shapeSpec.height))
						}
						return {
							...l,
							shapeSpec: nextSpec,
							width: nextSpec.width,
							height: nextSpec.height,
							svgMarkup: buildVectorShapeSvg(nextSpec)
						}
					}),
					modifiedAt: Date.now()
				}
				return commit ? pushDocHistory(nextDoc, 'Edit Shape', 'layer') : nextDoc
			})
		),
	setHasDoodleOverlay: (has) => set({ hasDoodleOverlay: has }),
	clearDoodle: () =>
		set((s) => ({ hasDoodleOverlay: false, doodleClearSeq: s.doodleClearSeq + 1 })),
	setZoom: (zoom) => set({ zoom: Math.min(16, Math.max(0.1, zoom)) }),
	requestFitView: () => set((s) => ({ fitRequestSeq: s.fitRequestSeq + 1 })),
	setCompositorBackend: (b) => set({ compositorBackend: b }),
	setCursorPos: (x, y) => set({ cursorPos: { x, y } }),
	setEyedropperHex: (hex) => set({ eyedropperHex: hex }),
	setStatusMessage: (msg) => set({ statusMessage: msg }),
	clearError: () => set({ lastError: null }),

	updateSettings: (patch) =>
		set((s) => {
			const next = { ...s.settings, ...patch }
			if (patch.colorScheme) applyColorSchemeMeta(patch.colorScheme)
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

	undo: () =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				if (doc.historyIndex <= 0) return doc
				const nextIdx = doc.historyIndex - 1
				const snap = structuredClone(doc.history[nextIdx].snapshot)
				return {
					...doc,
					...snap,
					historyIndex: nextIdx,
					modifiedAt: Date.now()
				}
			})
		),

	redo: () =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				if (doc.historyIndex >= doc.history.length - 1) return doc
				const nextIdx = doc.historyIndex + 1
				const snap = structuredClone(doc.history[nextIdx].snapshot)
				return {
					...doc,
					...snap,
					historyIndex: nextIdx,
					modifiedAt: Date.now()
				}
			})
		),

	jumpToHistory: (index) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				if (index < 0 || index >= doc.history.length) return doc
				const snap = structuredClone(doc.history[index].snapshot)
				return {
					...doc,
					...snap,
					historyIndex: index,
					modifiedAt: Date.now()
				}
			})
		),

	openHistoryFeature: (index) =>
		set((s) => {
			const curDoc = getActiveDocument(s)
			if (index < 0 || index >= curDoc.history.length) return {}
			const op = curDoc.history[index]
			const target = resolveHistoryOpFeature(op)
			const snap = structuredClone(op.snapshot)
			return {
				...updateActiveDoc(s, (doc) => ({
					...doc,
					...snap,
					historyIndex: index,
					modifiedAt: Date.now()
				})),
				selectedLayerIds: snap.selectedLayerId ? [snap.selectedLayerId] : [],
				rightPanelOpen: true,
				inspectorTab: target.inspectorTab,
				focusedLayerModule: target.moduleId ?? null,
				activeOpCard: target.opCard ?? null,
				...(target.aiAction ? { aiAction: target.aiAction } : {})
			}
		}),

	selectLayer: (id) =>
		set((s) => ({
			...updateActiveDoc(s, (doc) => ({ ...doc, selectedLayerId: id })),
			selectedLayerIds: id ? [id] : []
		})),

	toggleLayerSelection: (id) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const allIds = doc.layers.map((l) => l.id)
			const { ids, primaryId } = toggleSelectionId(
				allIds,
				s.selectedLayerIds,
				doc.selectedLayerId,
				id
			)
			return {
				...updateActiveDoc(s, (d) => ({ ...d, selectedLayerId: primaryId })),
				selectedLayerIds: ids
			}
		}),

	selectLayerRange: (targetId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const allIds = doc.layers.map((l) => l.id)
			const { ids, primaryId } = computeRangeSelection(allIds, doc.selectedLayerId, targetId)
			if (ids.length === 0) return {}
			return {
				...updateActiveDoc(s, (d) => ({ ...d, selectedLayerId: primaryId })),
				selectedLayerIds: ids
			}
		}),

	setSelectedLayerIds: (ids, primaryId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const allIds = doc.layers.map((l) => l.id)
			const normalized = normalizeSelectedIds(allIds, ids, null)
			const nextPrimary =
				primaryId && normalized.includes(primaryId)
					? primaryId
					: (normalized[normalized.length - 1] ?? null)
			return {
				...updateActiveDoc(s, (d) => ({ ...d, selectedLayerId: nextPrimary })),
				selectedLayerIds: normalized
			}
		}),

	selectAllLayers: () =>
		set((s) => {
			const doc = getActiveDocument(s)
			const allIds = doc.layers.map((l) => l.id)
			const nextPrimary =
				doc.selectedLayerId && allIds.includes(doc.selectedLayerId)
					? doc.selectedLayerId
					: (allIds[allIds.length - 1] ?? null)
			return {
				...updateActiveDoc(s, (d) => ({ ...d, selectedLayerId: nextPrimary })),
				selectedLayerIds: allIds
			}
		}),

	addRasterLayer: ({ name, srcDataUrl, width, height, x = 0, y = 0 }) =>
		set((s) => {
			const active = s.documents.find((d) => d.id === s.activeDocId)
			const adaptEmpty = Boolean(active && active.layers.length === 0 && width > 0 && height > 0)
			const layerIdCreated = makeId('layer')
			const nextDocs = updateActiveDoc(s, (doc) => {
				const layer: Layer = {
					id: layerIdCreated,
					name,
					kind: 'raster',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x,
					y,
					width,
					height,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.3,
					srcDataUrl,
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				const nextDoc: StudioDocument = {
					...doc,
					...(adaptEmpty
						? {
								width,
								height,
								aspectRatio: pickClosestAspectRatio(width, height).aspectRatio
							}
						: {}),
					layers: [...doc.layers, layer],
					selectedLayerId: layer.id
				}
				return pushDocHistory(nextDoc, `Add ${name}`, 'import')
			})
			return adaptEmpty
				? { ...nextDocs, selectedLayerIds: [layerIdCreated], fitRequestSeq: s.fitRequestSeq + 1 }
				: { ...nextDocs, selectedLayerIds: [layerIdCreated] }
		}),

	addTextLayer: (text = 'IMAGELAB') =>
		set((s) => {
			const layerId = makeId('text')
			return {
				...updateActiveDoc(s, (doc) => {
					const w = Math.round(doc.width * 0.7)
					const h = Math.round(doc.height * 0.2)
					const layer: Layer = {
						id: layerId,
						name: `Text: ${text.slice(0, 14)}`,
						kind: 'text',
						visible: true,
						locked: false,
						opacity: 1,
						blendMode: 'normal',
						x: Math.round((doc.width - w) * 0.5),
						y: Math.round((doc.height - h) * 0.5),
						width: w,
						height: h,
						scaleX: 1,
						scaleY: 1,
						rotation: 0,
						zDepth: 0.15,
						maskInverted: false,
						maskFeather: 0,
						textStyle: {
							text,
							fontFamily: 'DM Serif Display',
							fontSize: Math.round(doc.height * 0.09),
							fontWeight: 400,
							italic: false,
							letterSpacing: 2,
							lineHeight: 1.1,
							color: '#eaecef',
							align: 'center',
							shadowBlur: 0,
							shadowColor: '#000000',
							shadowOffsetX: 0,
							shadowOffsetY: 0
						},
						adjustments: { ...DEFAULT_ADJUSTMENTS },
						perception: {}
					}
					const nextDoc = {
						...doc,
						layers: [...doc.layers, layer],
						selectedLayerId: layer.id
					}
					return pushDocHistory(nextDoc, 'Add Text Layer', 'text')
				}),
				selectedLayerIds: [layerId]
			}
		}),

	updateLayer: (id, patch, recordHistory = false, label = 'Edit Layer') =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, label, 'layer') : nextDoc
			})
		),

	updateLayerAdjustments: (id, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === id ? { ...l, adjustments: { ...l.adjustments, ...patch } } : l
					),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Color Adjust', 'layer') : nextDoc
			})
		),

	updateTextStyle: (id, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === id && l.textStyle
							? {
									...l,
									textStyle: { ...l.textStyle, ...patch },
									name: patch.text ? `Text: ${patch.text.slice(0, 14)}` : l.name
								}
							: l
					),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Edit Text', 'text') : nextDoc
			})
		),

	deleteLayer: (id) => {
		get().deleteLayers([id])
	},

	deleteLayers: (ids) => {
		const targetSet = new Set(ids)
		let deletedCount = 0
		set((s) => {
			let nextSelIds = s.selectedLayerIds
			const nextDocs = updateActiveDoc(s, (doc) => {
				const remaining = doc.layers.filter((l) => {
					if (targetSet.has(l.id) && !l.locked) {
						deletedCount++
						return false
					}
					return true
				})
				if (deletedCount === 0) return doc
				const remIds = remaining.map((l) => l.id)
				const nextPrimary =
					doc.selectedLayerId && remIds.includes(doc.selectedLayerId)
						? doc.selectedLayerId
						: (remaining[remaining.length - 1]?.id ?? null)
				nextSelIds = normalizeSelectedIds(remIds, s.selectedLayerIds, nextPrimary)
				return pushDocHistory(
					{ ...doc, layers: remaining, selectedLayerId: nextPrimary },
					deletedCount > 1 ? `Delete ${deletedCount} Layers` : 'Delete Layer',
					'layer'
				)
			})
			return { ...nextDocs, selectedLayerIds: nextSelIds }
		})
		return deletedCount
	},

	duplicateLayer: (id) => {
		get().duplicateLayers([id])
	},

	duplicateLayers: (ids) =>
		set((s) => {
			const selSet = new Set(ids)
			let copiedIds: string[] = []
			let nextPrimary: string | null = null
			const nextDocs = updateActiveDoc(s, (doc) => {
				const toCopy = doc.layers.filter((l) => selSet.has(l.id))
				if (toCopy.length === 0) return doc
				let maxIdx = -1
				for (let i = 0; i < doc.layers.length; i++) {
					if (selSet.has(doc.layers[i].id)) maxIdx = i
				}
				const copies = toCopy.map((orig) => {
					const copy = structuredClone(orig)
					copy.id = makeId('layer')
					copy.name = `${copy.name} Copy`
					copy.x += 16
					copy.y += 16
					return copy
				})
				copiedIds = copies.map((c) => c.id)
				nextPrimary = copiedIds[copiedIds.length - 1] ?? null
				const nextLayers = [...doc.layers]
				nextLayers.splice(maxIdx + 1, 0, ...copies)
				return pushDocHistory(
					{ ...doc, layers: nextLayers, selectedLayerId: nextPrimary },
					copies.length > 1 ? `Duplicate ${copies.length} Layers` : `Duplicate ${copies[0].name}`,
					'layer'
				)
			})
			return copiedIds.length > 0 ? { ...nextDocs, selectedLayerIds: copiedIds } : nextDocs
		}),

	addTextLayerAt: (x, y, text = 'IMAGELAB') => {
		const id = makeId('text')
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const w = Math.round(doc.width * 0.55)
				const h = Math.round(doc.height * 0.16)
				const layer: Layer = {
					id,
					name: `Text: ${text.slice(0, 14)}`,
					kind: 'text',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x: Math.round(x - w * 0.5),
					y: Math.round(y - h * 0.5),
					width: w,
					height: h,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.15,
					maskInverted: false,
					maskFeather: 0,
					textStyle: {
						text,
						fontFamily: 'DM Serif Display',
						fontSize: Math.max(24, Math.round(doc.height * 0.08)),
						fontWeight: 400,
						italic: false,
						letterSpacing: 2,
						lineHeight: 1.1,
						color: '#eaecef',
						align: 'center',
						shadowBlur: 0,
						shadowColor: '#000000',
						shadowOffsetX: 0,
						shadowOffsetY: 0
					},
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				return pushDocHistory(
					{ ...doc, layers: [...doc.layers, layer], selectedLayerId: layer.id },
					'Add Text Layer',
					'text'
				)
			})
		)
		return id
	},

	soloLayer: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const othersVisible = doc.layers.some((l) => l.id !== id && l.visible)
				const nextLayers = doc.layers.map((l) => ({
					...l,
					visible: othersVisible ? l.id === id : true
				}))
				return pushDocHistory(
					{ ...doc, layers: nextLayers, selectedLayerId: id },
					'Solo Layer',
					'layer'
				)
			})
		),

	flipLayer: (id, axis) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextLayers = doc.layers.map((l) =>
					l.id === id
						? {
								...l,
								scaleX: axis === 'h' ? -l.scaleX : l.scaleX,
								scaleY: axis === 'v' ? -l.scaleY : l.scaleY
							}
						: l
				)
				return pushDocHistory(
					{ ...doc, layers: nextLayers },
					axis === 'h' ? 'Flip Horizontal' : 'Flip Vertical',
					'layer'
				)
			})
		),

	flipLayers: (ids, axis) =>
		set((s) => {
			const selSet = new Set(ids)
			return updateActiveDoc(s, (doc) => {
				let changed = false
				const nextLayers = doc.layers.map((l) => {
					if (!selSet.has(l.id) || l.locked) return l
					changed = true
					return {
						...l,
						scaleX: axis === 'h' ? -l.scaleX : l.scaleX,
						scaleY: axis === 'v' ? -l.scaleY : l.scaleY
					}
				})
				if (!changed) return doc
				return pushDocHistory(
					{ ...doc, layers: nextLayers },
					axis === 'h' ? 'Flip Horizontal' : 'Flip Vertical',
					'layer'
				)
			})
		}),

	centerLayer: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextLayers = doc.layers.map((l) => {
					if (l.id !== id) return l
					const w = l.width * Math.abs(l.scaleX)
					const h = l.height * Math.abs(l.scaleY)
					return {
						...l,
						x: Math.round((doc.width - w) * 0.5),
						y: Math.round((doc.height - h) * 0.5)
					}
				})
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Center Layer', 'layer')
			})
		),

	centerLayers: (ids) =>
		set((s) => {
			const selSet = new Set(ids)
			return updateActiveDoc(s, (doc) => {
				const targets = doc.layers.filter((l) => selSet.has(l.id) && !l.locked)
				if (targets.length === 0) return doc
				if (targets.length === 1) {
					const t = targets[0]
					const w = t.width * Math.abs(t.scaleX)
					const h = t.height * Math.abs(t.scaleY)
					const nextLayers = doc.layers.map((l) =>
						l.id === t.id
							? {
									...l,
									x: Math.round((doc.width - w) * 0.5),
									y: Math.round((doc.height - h) * 0.5)
								}
							: l
					)
					return pushDocHistory({ ...doc, layers: nextLayers }, 'Center Layer', 'layer')
				}
				let minX = Infinity
				let minY = Infinity
				let maxX = -Infinity
				let maxY = -Infinity
				for (const t of targets) {
					const w = t.width * Math.abs(t.scaleX)
					const h = t.height * Math.abs(t.scaleY)
					minX = Math.min(minX, t.x)
					minY = Math.min(minY, t.y)
					maxX = Math.max(maxX, t.x + w)
					maxY = Math.max(maxY, t.y + h)
				}
				const dx = Math.round(doc.width * 0.5 - (minX + maxX) * 0.5)
				const dy = Math.round(doc.height * 0.5 - (minY + maxY) * 0.5)
				const nextLayers = doc.layers.map((l) =>
					selSet.has(l.id) && !l.locked ? { ...l, x: l.x + dx, y: l.y + dy } : l
				)
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Center Layers', 'layer')
			})
		}),

	fitLayerToCanvas: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextLayers = doc.layers.map((l) => {
					if (l.id !== id) return l
					const scale = Math.min(doc.width / l.width, doc.height / l.height)
					const sgnX = l.scaleX < 0 ? -1 : 1
					const sgnY = l.scaleY < 0 ? -1 : 1
					const w = l.width * scale
					const h = l.height * scale
					return {
						...l,
						scaleX: sgnX * scale,
						scaleY: sgnY * scale,
						rotation: 0,
						x: Math.round((doc.width - w) * 0.5),
						y: Math.round((doc.height - h) * 0.5)
					}
				})
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Fit to Canvas', 'layer')
			})
		),

	nudgeLayer: (id, dx, dy) => {
		get().nudgeLayers([id], dx, dy)
	},

	nudgeLayers: (ids, dx, dy) =>
		set((s) => {
			const selSet = new Set(ids)
			return updateActiveDoc(s, (doc) => {
				let changed = false
				const nextLayers = doc.layers.map((l) => {
					if (!selSet.has(l.id) || l.locked) return l
					changed = true
					return { ...l, x: Math.round(l.x + dx), y: Math.round(l.y + dy) }
				})
				if (!changed) return doc
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Nudge Layer', 'layer')
			})
		}),

	updateLayersBatch: (patches, recordHistory = false, label = 'Edit Layers') =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				let changed = false
				const nextLayers = doc.layers.map((l) => {
					const p = patches[l.id]
					if (!p) return l
					changed = true
					return { ...l, ...p }
				})
				if (!changed) return doc
				const nextDoc = { ...doc, layers: nextLayers, modifiedAt: Date.now() }
				return recordHistory ? pushDocHistory(nextDoc, label, 'layer') : nextDoc
			})
		),

	mergeLayerDown: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const idx = doc.layers.findIndex((l) => l.id === id)
				if (idx <= 0) return doc
				const upper = doc.layers[idx]
				const lower = doc.layers[idx - 1]
				if (typeof document === 'undefined' || !upper.srcDataUrl || !lower.srcDataUrl) return doc
				// Synchronous metadata merge is deferred when rasterizing; keep clean guard
				const nextLayers = [...doc.layers]
				nextLayers.splice(idx - 1, 2, {
					...lower,
					name: `${lower.name} + ${upper.name}`
				})
				return pushDocHistory(
					{ ...doc, layers: nextLayers, selectedLayerId: lower.id },
					'Merge Down',
					'layer'
				)
			})
		),

	flattenVisibleLayers: (compositedDataUrl) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const hidden = doc.layers.filter((l) => !l.visible)
				const flat: Layer = {
					id: makeId('layer'),
					name: 'Flattened Composite',
					kind: 'raster',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x: 0,
					y: 0,
					width: doc.width,
					height: doc.height,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					srcDataUrl: compositedDataUrl,
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				const nextLayers = [...hidden, flat]
				return pushDocHistory(
					{ ...doc, layers: nextLayers, selectedLayerId: flat.id },
					'Flatten Visible',
					'layer'
				)
			})
		),

	stampVisibleLayer: (compositedDataUrl) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const stamped: Layer = {
					id: makeId('layer'),
					name: 'Stamped Visible',
					kind: 'raster',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x: 0,
					y: 0,
					width: doc.width,
					height: doc.height,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					srcDataUrl: compositedDataUrl,
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				const nextDoc = pushDocHistory(
					{ ...doc, layers: [...doc.layers, stamped], selectedLayerId: stamped.id },
					'Stamp Visible',
					'layer'
				)
				return nextDoc
			})
		),

	alignSelectedLayers: (op) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const ids = normalizeSelectedIds(
				doc.layers.map((l) => l.id),
				s.selectedLayerIds,
				doc.selectedLayerId
			)
			const patches = computeAlignedLayerPatches(doc.layers, ids, doc.width, doc.height, op)
			if (Object.keys(patches).length === 0) return s
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) => (patches[l.id] ? { ...l, ...patches[l.id] } : l))
					},
					'Align Layers',
					'layer'
				)
			)
		}),

	distributeSelectedLayers: (axis) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const ids = normalizeSelectedIds(
				doc.layers.map((l) => l.id),
				s.selectedLayerIds,
				doc.selectedLayerId
			)
			const patches = computeDistributedLayerPatches(doc.layers, ids, axis)
			if (Object.keys(patches).length === 0) return s
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) => (patches[l.id] ? { ...l, ...patches[l.id] } : l))
					},
					'Distribute Layers',
					'layer'
				)
			)
		}),

	toggleLayerClip: (layerId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const idx = doc.layers.findIndex((l) => l.id === layerId)
			if (idx <= 0) {
				return {
					...s,
					toast: {
						id: Date.now(),
						message: 'Bottom layer cannot be clipped below',
						tone: 'info'
					}
				}
			}
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) =>
							l.id === layerId ? { ...l, clippedToBelow: !l.clippedToBelow } : l
						)
					},
					'Toggle Clipping Mask',
					'layer'
				)
			)
		}),

	toggleLayerAlphaLock: (layerId) =>
		set((s) =>
			updateActiveDoc(s, (doc) =>
				pushDocHistory(
					{
						...doc,
						layers: doc.layers.map((l) =>
							l.id === layerId ? { ...l, alphaLock: !l.alphaLock } : l
						)
					},
					'Toggle Alpha Lock',
					'layer'
				)
			)
		),

	addGuide: (axis, pos) => {
		const id = makeId('guide')
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				guides: [...(doc.guides ?? []), { id, axis, pos: Math.round(pos) }],
				modifiedAt: Date.now()
			}))
		)
		return id
	},

	updateGuide: (id, pos) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				guides: (doc.guides ?? []).map((g) => (g.id === id ? { ...g, pos: Math.round(pos) } : g)),
				modifiedAt: Date.now()
			}))
		),

	removeGuide: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				guides: (doc.guides ?? []).filter((g) => g.id !== id),
				modifiedAt: Date.now()
			}))
		),

	clearGuides: () =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				guides: [],
				modifiedAt: Date.now()
			}))
		),

	cropDocumentCanvas: (rect) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const cropped = applyCanvasCrop(doc, rect)
				return pushDocHistory({ ...doc, ...cropped }, 'Crop Canvas', 'layer')
			})
		),

	resizeDocumentCanvas: (width, height) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const resized = applyCanvasResize(doc, width, height)
				return pushDocHistory({ ...doc, ...resized }, 'Resize Canvas', 'layer')
			})
		),

	setLayerColorTag: (layerId, tag) =>
		set((s) =>
			updateActiveDoc(s, (doc) =>
				pushDocHistory(
					{
						...doc,
						layers: doc.layers.map((l) => (l.id === layerId ? { ...l, colorTag: tag } : l))
					},
					'Tag Layer',
					'layer'
				)
			)
		),

	updatePostFx: (patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const next: StudioDocument = {
					...doc,
					postFx: { ...DEFAULT_POST_FX, ...(doc.postFx ?? {}), ...patch },
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(next, 'Print-FX Filter', 'relight') : next
			})
		),

	resetPostFx: () =>
		set((s) =>
			updateActiveDoc(s, (doc) =>
				pushDocHistory({ ...doc, postFx: { ...DEFAULT_POST_FX } }, 'Reset Print-FX', 'relight')
			)
		),

	groupSelectedLayers: () =>
		set((s) => {
			const doc = getActiveDocument(s)
			const ids = normalizeSelectedIds(
				doc.layers.map((l) => l.id),
				s.selectedLayerIds,
				doc.selectedLayerId
			)
			if (ids.length === 0) return s
			const idSet = new Set(ids)
			const existingCount = doc.groups?.length ?? 0
			const newGroup = {
				id: makeId('grp'),
				name: `Group ${existingCount + 1}`,
				visible: true,
				locked: false,
				opacity: 1,
				collapsed: false
			}
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						groups: [...(d.groups ?? []), newGroup],
						layers: d.layers.map((l) => (idSet.has(l.id) ? { ...l, groupId: newGroup.id } : l))
					},
					'Group Layers',
					'layer'
				)
			)
		}),

	ungroupLayers: (groupId) =>
		set((s) =>
			updateActiveDoc(s, (doc) =>
				pushDocHistory(
					{
						...doc,
						groups: (doc.groups ?? []).filter((g) => g.id !== groupId),
						layers: doc.layers.map((l) =>
							l.groupId === groupId ? { ...l, groupId: undefined } : l
						)
					},
					'Ungroup Layers',
					'layer'
				)
			)
		),

	updateGroup: (groupId, patch, recordHistory = true) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const next: StudioDocument = {
					...doc,
					groups: (doc.groups ?? []).map((g) => (g.id === groupId ? { ...g, ...patch } : g)),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(next, 'Edit Group', 'layer') : next
			})
		),

	toggleGroupCollapsed: (groupId) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				groups: (doc.groups ?? []).map((g) =>
					g.id === groupId ? { ...g, collapsed: !g.collapsed } : g
				)
			}))
		),

	commitHistory: (label, kind) =>
		set((s) => updateActiveDoc(s, (doc) => pushDocHistory(doc, label, kind))),

	moveLayerOrder: (id, direction) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const idx = doc.layers.findIndex((l) => l.id === id)
				if (idx < 0) return doc
				const target = direction === 'up' ? idx + 1 : idx - 1
				if (target < 0 || target >= doc.layers.length) return doc
				const nextLayers = [...doc.layers]
				const [item] = nextLayers.splice(idx, 1)
				nextLayers.splice(target, 0, item)
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Reorder Layer', 'layer')
			})
		),

	moveLayersOrder: (ids, direction) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextLayers = stepLayerBlockOrder(doc.layers, ids, direction)
				if (nextLayers === doc.layers) return doc
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Reorder Layers', 'layer')
			})
		),

	reorderLayerByIndex: (fromIdx, toIdx) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				if (
					fromIdx === toIdx ||
					fromIdx < 0 ||
					toIdx < 0 ||
					fromIdx >= doc.layers.length ||
					toIdx >= doc.layers.length
				) {
					return doc
				}
				const nextLayers = [...doc.layers]
				const [item] = nextLayers.splice(fromIdx, 1)
				nextLayers.splice(toIdx, 0, item)
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Reorder Layer', 'layer')
			})
		),

	reorderLayersToTarget: (ids, targetLayerId, pos) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextLayers = reorderLayerBlock(doc.layers, ids, targetLayerId, pos)
				if (nextLayers === doc.layers) return doc
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Reorder Layers', 'layer')
			})
		),

	clearLayerMask: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === id
							? {
									...l,
									maskDataUrl: undefined,
									maskMode: undefined,
									maskInverted: false,
									maskFeather: 0
								}
							: l
					)
				}
				return pushDocHistory(nextDoc, 'Clear Mask', 'mask')
			})
		),

	invertLayerMask: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => (l.id === id ? { ...l, maskInverted: !l.maskInverted } : l))
				}
				return pushDocHistory(nextDoc, 'Invert Mask', 'mask')
			})
		),

	clearPerceptionMap: (id, kind) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== id) return l
						const nextPerc = { ...l.perception }
						if (kind === 'normals') {
							delete nextPerc.normalDataUrl
							delete nextPerc.normalTransform
						} else if (kind === 'depth') {
							delete nextPerc.depthDataUrl
							delete nextPerc.depthTransform
						} else if (kind === 'segmentation') {
							delete nextPerc.segmentationDataUrl
							delete nextPerc.segmentationTransform
						} else if (kind === 'albedo') {
							delete nextPerc.albedoDataUrl
							delete nextPerc.albedoTransform
						} else if (kind === 'roughness') {
							delete nextPerc.roughnessDataUrl
						} else if (kind === 'metallic') {
							delete nextPerc.metallicDataUrl
						} else if (kind === 'ao') {
							delete nextPerc.aoDataUrl
						} else if (kind === 'emissive') {
							delete nextPerc.emissiveDataUrl
						}
						return { ...l, perception: nextPerc }
					})
				}
				return pushDocHistory(nextDoc, `Clear ${kind}`, 'layer')
			})
		),

	updatePerceptionTransform: (id, kind, transform, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const clean = isIdentityPerceptionTransform(transform) ? undefined : transform
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== id) return l
						const nextPerc = { ...l.perception }
						if (kind === 'normals') nextPerc.normalTransform = clean
						else if (kind === 'depth') nextPerc.depthTransform = clean
						else nextPerc.segmentationTransform = clean
						return { ...l, perception: nextPerc }
					}),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, `Align ${kind}`, 'layer') : nextDoc
			})
		),

	autoAlignLayerPerception: async (id, kind) => {
		const doc = getActiveDocument(get())
		const layer = doc.layers.find((l) => l.id === id)
		const mapUrl =
			kind === 'normals'
				? layer?.perception.normalDataUrl
				: kind === 'depth'
					? layer?.perception.depthDataUrl
					: layer?.perception.segmentationDataUrl
		if (!layer?.srcDataUrl || !mapUrl) return
		try {
			const res = await autoAlignPerceptionMap(layer.srcDataUrl, mapUrl, kind)
			if (res.applied) {
				get().updatePerceptionTransform(id, kind, res.transform, true)
				const ox = (res.transform.offsetX * 100).toFixed(1)
				const oy = (res.transform.offsetY * 100).toFixed(1)
				get().showToast(`Aligned ${kind} (X:${ox}% Y:${oy}%)`, 'success')
			} else {
				get().showToast(`${kind} is already aligned`, 'info')
			}
		} catch (err) {
			get().showToast(err instanceof Error ? err.message : 'Auto-align failed', 'error')
		}
	},

	autoAlignLayerToReference: async (layerId, refLayerId) => {
		if (layerId === refLayerId) return
		const doc = getActiveDocument(get())
		const layer = doc.layers.find((l) => l.id === layerId)
		const refLayer = doc.layers.find((l) => l.id === refLayerId)
		if (!layer?.srcDataUrl || !refLayer?.srcDataUrl) return
		try {
			const res = await autoAlignImageToSource(refLayer.srcDataUrl, layer.srcDataUrl)
			const refBox: LayerBox = {
				x: refLayer.x,
				y: refLayer.y,
				width: refLayer.width,
				height: refLayer.height,
				scaleX: refLayer.scaleX,
				scaleY: refLayer.scaleY,
				rotation: refLayer.rotation
			}
			const nextBox = convertUvTransformToLayerBox(
				refBox,
				res.applied ? res.transform : DEFAULT_PERCEPTION_TRANSFORM
			)
			const boxChanged =
				Math.abs(layer.x - nextBox.x) > 0.5 ||
				Math.abs(layer.y - nextBox.y) > 0.5 ||
				Math.abs(layer.width - nextBox.width) > 0.5 ||
				Math.abs(layer.height - nextBox.height) > 0.5 ||
				Math.abs(layer.scaleX - nextBox.scaleX) > 0.001 ||
				Math.abs(layer.scaleY - nextBox.scaleY) > 0.001 ||
				Math.abs(layer.rotation - nextBox.rotation) > 0.01

			if (!res.applied && !boxChanged) {
				get().showToast(`"${layer.name}" is already aligned to "${refLayer.name}"`, 'info')
				return
			}

			set((s) =>
				updateActiveDoc(s, (curDoc) => {
					const nextDoc = {
						...curDoc,
						layers: curDoc.layers.map((l) => (l.id === layerId ? { ...l, ...nextBox } : l)),
						modifiedAt: Date.now()
					}
					return pushDocHistory(nextDoc, 'Auto-Align Layer', 'layer')
				})
			)
			if (res.applied) {
				const ox = (res.transform.offsetX * 100).toFixed(1)
				const oy = (res.transform.offsetY * 100).toFixed(1)
				get().showToast(
					`Aligned "${layer.name}" to "${refLayer.name}" (X:${ox}% Y:${oy}%)`,
					'success'
				)
			} else {
				get().showToast(`Aligned "${layer.name}" to "${refLayer.name}"`, 'success')
			}
		} catch (err) {
			get().showToast(err instanceof Error ? err.message : 'Auto-align failed', 'error')
		}
	},

	updateLayerRelight: (id, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== id) return l
						if (patch === undefined) {
							const rest = { ...l }
							delete rest.relight
							return rest
						}
						const merged: LayerRelightOverride = { ...l.relight, ...patch }
						for (const key of Object.keys(merged) as Array<keyof LayerRelightOverride>) {
							if (merged[key] === undefined) delete merged[key]
						}
						if (Object.keys(merged).length === 0) {
							const rest = { ...l }
							delete rest.relight
							return rest
						}
						return { ...l, relight: merged }
					}),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Layer Relight', 'relight') : nextDoc
			})
		),

	copyPerceptionMaps: (fromLayerId, toLayerIds) => {
		const doc = getActiveDocument(get())
		const src = doc.layers.find((l) => l.id === fromLayerId)
		if (!src) return 0
		const hasNorm = Boolean(src.perception.normalDataUrl)
		const hasDepth = Boolean(src.perception.depthDataUrl)
		const hasSeg = Boolean(src.perception.segmentationDataUrl)
		if (!hasNorm && !hasDepth && !hasSeg) {
			get().showToast(`"${src.name}" has no 3D maps to copy`, 'info')
			return 0
		}

		const targetSet = new Set(toLayerIds.filter((tid) => tid !== fromLayerId))
		const validTargets = doc.layers.filter((l) => targetSet.has(l.id) && Boolean(l.srcDataUrl))
		if (validTargets.length === 0) return 0

		const fromBox: LayerBox = {
			x: src.x,
			y: src.y,
			width: src.width,
			height: src.height,
			scaleX: src.scaleX,
			scaleY: src.scaleY,
			rotation: src.rotation
		}
		const validIdSet = new Set(validTargets.map((l) => l.id))

		set((s) =>
			updateActiveDoc(s, (curDoc) => {
				const nextLayers = curDoc.layers.map((l) => {
					if (!validIdSet.has(l.id)) return l
					const toBox: LayerBox = {
						x: l.x,
						y: l.y,
						width: l.width,
						height: l.height,
						scaleX: l.scaleX,
						scaleY: l.scaleY,
						rotation: l.rotation
					}
					return {
						...l,
						perception: {
							...l.perception,
							...(hasNorm
								? {
										normalDataUrl: src.perception.normalDataUrl,
										normalTransform: remapPerceptionTransformBetweenBoxes(
											fromBox,
											toBox,
											src.perception.normalTransform
										)
									}
								: {}),
							...(hasDepth
								? {
										depthDataUrl: src.perception.depthDataUrl,
										depthTransform: remapPerceptionTransformBetweenBoxes(
											fromBox,
											toBox,
											src.perception.depthTransform
										)
									}
								: {}),
							...(hasSeg
								? {
										segmentationDataUrl: src.perception.segmentationDataUrl,
										segmentationTransform: remapPerceptionTransformBetweenBoxes(
											fromBox,
											toBox,
											src.perception.segmentationTransform
										)
									}
								: {})
						}
					}
				})
				const nextDoc = {
					...curDoc,
					layers: nextLayers,
					relight: hasNorm ? { ...curDoc.relight, enabled: true } : curDoc.relight,
					modifiedAt: Date.now()
				}
				return pushDocHistory(nextDoc, `Copy 3D Maps ×${validTargets.length}`, 'layer')
			})
		)
		get().showToast(
			`Copied 3D maps from "${src.name}" to ${validTargets.length} layer${validTargets.length === 1 ? '' : 's'} ($0)`,
			'success'
		)
		return validTargets.length
	},

	generatePerceptionMapsBatch: async (layerIds, kind, resolution = '1K') => {
		const initialState = get()
		if (initialState.busyJob) return
		const doc = getActiveDocument(initialState)
		const idSet = new Set(layerIds)
		const targets = doc.layers.filter((l) => idSet.has(l.id) && Boolean(l.srcDataUrl))
		if (targets.length === 0) {
			get().showToast('Select at least one raster layer first.', 'info')
			return
		}

		const estimatedTotal =
			estimateRequestCost({
				resolution,
				layerCount: 1,
				effort: 'minimal',
				webSearch: false,
				promptChars: 360
			}) * targets.length

		const ac = new AbortController()
		const jobId = makeId('job')
		const startedAt = Date.now()
		let completed = 0
		let totalCostUsd = 0

		try {
			for (let i = 0; i < targets.length; i++) {
				if (ac.signal.aborted) break
				const target = targets[i]
				const srcUrl = target.srcDataUrl
				if (!srcUrl) continue

				set({
					busyJob: {
						id: jobId,
						label: `NB3 ${kind} (${i + 1}/${targets.length}) · ${target.name}`,
						startedAt,
						estimatedCostUsd: estimatedTotal
					},
					abortController: ac,
					lastError: null
				})

				const prep = await preparePerceptionSource(srcUrl, kind)
				if (ac.signal.aborted) break
				const res = await runNanoBanana(
					{
						action: kind,
						prompt: '',
						aspectRatio: prep.aspectRatio,
						resolution,
						transparent: kind === 'depth' ? false : prep.hasAlpha,
						effort: 'minimal',
						webSearch: false,
						sourceImageDataUrl: prep.preparedDataUrl,
						sourcePadded: prep.padded,
						references: [],
						conversation: [],
						continueConversation: false
					},
					get().settings,
					ac.signal
				)
				const rawOut = res.images[0]?.dataUrl
				if (!rawOut) continue
				const unpadded = await unpadPerceptionResult(rawOut, prep, kind)
				let aligned: Awaited<ReturnType<typeof autoAlignPerceptionMap>> | null = null
				try {
					aligned = await autoAlignPerceptionMap(srcUrl, unpadded.dataUrl, kind)
				} catch {
					aligned = null
				}

				const ledgerEntry: UsageLedgerEntry = {
					id: makeId('use'),
					timestamp: new Date().toISOString(),
					action: kind,
					provider: res.providerUsed,
					model: res.modelUsed,
					resolution,
					imageCount: res.images.length,
					promptTokens: res.promptTokens,
					reasoningTokens: res.reasoningTokens,
					imageTokens: res.imageTokens,
					costUsd: res.costUsd,
					durationMs: res.durationMs,
					reasoningText: res.reasoningText
				}

				set((cur) => ({
					...updateActiveDoc(cur, (d) => {
						const nextDoc = {
							...d,
							layers: d.layers.map((l) =>
								l.id === target.id
									? {
											...l,
											perception: {
												...l.perception,
												...(kind === 'normals'
													? {
															normalDataUrl: unpadded.dataUrl,
															normalTransform: aligned?.applied ? aligned.transform : undefined
														}
													: {
															depthDataUrl: unpadded.dataUrl,
															depthTransform: aligned?.applied ? aligned.transform : undefined
														})
											}
										}
									: l
							),
							relight: kind === 'normals' ? { ...d.relight, enabled: true } : d.relight
						}
						return pushDocHistory(
							nextDoc,
							`NB3 ${kind} · ${target.name}`,
							'ai-perception',
							res.costUsd
						)
					}),
					usageLedger: [ledgerEntry, ...cur.usageLedger].slice(0, 40),
					sessionSpendUsd: Number((cur.sessionSpendUsd + res.costUsd).toFixed(6))
				}))

				completed++
				totalCostUsd += res.costUsd
			}

			const cancelled = ac.signal.aborted
			const msg = cancelled
				? `Cancelled ${kind} batch after ${completed}/${targets.length} layer(s) ($${totalCostUsd.toFixed(4)})`
				: `Generated ${kind} for ${completed}/${targets.length} layer(s) ($${totalCostUsd.toFixed(4)})`
			set({
				busyJob: null,
				abortController: null,
				toast: { id: Date.now(), message: msg, tone: cancelled ? 'info' : 'success' },
				statusMessage: msg
			})
		} catch (err) {
			const cancelled = ac.signal.aborted
			const msg = cancelled
				? `Cancelled ${kind} batch after ${completed}/${targets.length} layer(s) ($${totalCostUsd.toFixed(4)})`
				: err instanceof AiClientError
					? `${err.message} (${completed}/${targets.length} saved)`
					: err instanceof Error
						? err.message
						: 'Batch map generation failed'
			set({
				busyJob: null,
				abortController: null,
				lastError: cancelled ? null : msg,
				toast: { id: Date.now(), message: msg, tone: cancelled ? 'info' : 'error' },
				statusMessage: msg
			})
		}
	},

	generatePbrMap: async (layerId, kind, resolution = '1K') => {
		const st = get()
		if (st.busyJob) return
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === layerId)
		if (!target?.srcDataUrl) {
			st.showToast('Select a raster layer first.', 'info')
			return
		}
		const ac = new AbortController()
		const jobId = makeId('job')
		const startedAt = Date.now()
		const est = estimateRequestCost({
			resolution,
			layerCount: 1,
			effort: kind === 'albedo' ? 'high' : 'minimal',
			webSearch: false,
			promptChars: 520
		})
		set({
			busyJob: {
				id: jobId,
				label: `NB3 ${kind} · ${target.name}`,
				startedAt,
				estimatedCostUsd: est
			},
			abortController: ac,
			lastError: null
		})
		try {
			const prep = await preparePerceptionSource(
				target.srcDataUrl,
				kind === 'albedo' ? 'normals' : 'depth'
			)
			if (ac.signal.aborted) {
				set({ busyJob: null, abortController: null })
				return
			}
			const res = await runNanoBanana(
				{
					action: kind,
					prompt: '',
					aspectRatio: prep.aspectRatio,
					resolution,
					transparent: kind === 'albedo' ? prep.hasAlpha : false,
					effort: kind === 'albedo' ? 'high' : 'minimal',
					webSearch: false,
					sourceImageDataUrl: prep.preparedDataUrl,
					sourcePadded: prep.padded,
					references: [],
					conversation: [],
					continueConversation: false
				},
				get().settings,
				ac.signal
			)
			const rawOut = res.images[0]?.dataUrl
			if (!rawOut) throw new Error(`No ${kind} map returned`)
			const unpadded = await unpadPerceptionResult(
				rawOut,
				prep,
				kind === 'albedo' ? 'normals' : 'depth'
			)
			let albedoTransform: PerceptionUvTransform | undefined
			if (kind === 'albedo') {
				try {
					const aligned = await autoAlignPerceptionMap(
						target.srcDataUrl,
						unpadded.dataUrl,
						'normals'
					)
					albedoTransform = aligned.applied ? aligned.transform : undefined
				} catch {
					albedoTransform = undefined
				}
			}
			const fieldMap: Record<IntrinsicPbrMapKind, keyof Layer['perception']> = {
				albedo: 'albedoDataUrl',
				roughness: 'roughnessDataUrl',
				metallic: 'metallicDataUrl',
				ao: 'aoDataUrl',
				emissive: 'emissiveDataUrl'
			}
			const ledgerEntry: UsageLedgerEntry = {
				id: makeId('use'),
				timestamp: new Date().toISOString(),
				action: kind,
				provider: res.providerUsed,
				model: res.modelUsed,
				resolution,
				imageCount: res.images.length,
				promptTokens: res.promptTokens,
				reasoningTokens: res.reasoningTokens,
				imageTokens: res.imageTokens,
				costUsd: res.costUsd,
				durationMs: res.durationMs
			}
			if (kind === 'albedo') {
				const newId = makeId('layer')
				set((cur) => ({
					...updateActiveDoc(cur, (d) => {
						const delightLayer = buildDerivedAiFilterLayer(target, {
							id: newId,
							name: `${target.name} · AI De-Light`,
							srcDataUrl: unpadded.dataUrl,
							width: target.width,
							height: target.height,
							preservePerception: true,
							perceptionOverride: {
								albedoDataUrl: unpadded.dataUrl,
								...(albedoTransform ? { albedoTransform } : {})
							}
						})
						const nextDoc = {
							...d,
							layers: insertAiFilterLayerAbove(d.layers, delightLayer, {
								anchorLayerId: target.id,
								hideLayerIds: [target.id]
							}),
							selectedLayerId: newId,
							relight: { ...d.relight, enabled: true }
						}
						return pushDocHistory(
							nextDoc,
							`NB3 AI De-Light · ${target.name}`,
							'ai-perception',
							res.costUsd
						)
					}),
					selectedLayerIds: [newId],
					usageLedger: [ledgerEntry, ...cur.usageLedger].slice(0, 40),
					sessionSpendUsd: Number((cur.sessionSpendUsd + res.costUsd).toFixed(6)),
					busyJob: null,
					abortController: null,
					toast: {
						id: Date.now(),
						message: `AI De-Light layer ready · original hidden ($${res.costUsd.toFixed(4)})`,
						tone: 'success'
					}
				}))
				return
			}

			set((cur) => ({
				...updateActiveDoc(cur, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) =>
								l.id === layerId
									? {
											...l,
											perception: {
												...l.perception,
												[fieldMap[kind]]: unpadded.dataUrl
											}
										}
									: l
							),
							relight: { ...d.relight, enabled: true }
						},
						`NB3 ${kind} · ${target.name}`,
						'ai-perception',
						res.costUsd
					)
				),
				usageLedger: [ledgerEntry, ...cur.usageLedger].slice(0, 40),
				sessionSpendUsd: Number((cur.sessionSpendUsd + res.costUsd).toFixed(6)),
				busyJob: null,
				abortController: null,
				toast: {
					id: Date.now(),
					message: `Generated ${kind} ($${res.costUsd.toFixed(4)})`,
					tone: 'success'
				}
			}))
		} catch (err) {
			const msg = err instanceof Error ? err.message : `Failed to generate ${kind}`
			set({ busyJob: null, abortController: null, lastError: msg, statusMessage: msg })
		}
	},

	generateFullPbrPack: async (layerId, resolution = '1K') => {
		const st = get()
		if (st.busyJob) return
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === layerId)
		if (!target?.srcDataUrl) return
		const missingIntrinsic: IntrinsicPbrMapKind[] = []
		if (!target.perception.albedoDataUrl) missingIntrinsic.push('albedo')
		if (!target.perception.roughnessDataUrl) missingIntrinsic.push('roughness')
		if (!target.perception.metallicDataUrl) missingIntrinsic.push('metallic')
		if (!target.perception.normalDataUrl) {
			await get().generatePerceptionMapsBatch([layerId], 'normals', resolution)
		}
		if (!target.perception.depthDataUrl) {
			await get().generatePerceptionMapsBatch([layerId], 'depth', resolution)
		}
		for (const k of missingIntrinsic) {
			await get().generatePbrMap(layerId, k, resolution)
		}
	},

	runRelightPolish: async (compositedPngDataUrl, resolution = '1K', unlitReferenceDataUrl) => {
		const st = get()
		if (st.busyJob) return
		const doc = getActiveDocument(st)
		const ac = new AbortController()
		const jobId = makeId('job')
		const est = estimateRequestCost({
			resolution,
			layerCount: 1,
			effort: 'high',
			webSearch: false,
			promptChars: 540
		})
		set({
			busyJob: {
				id: jobId,
				label: 'NB3 Render Polish',
				startedAt: Date.now(),
				estimatedCostUsd: est
			},
			abortController: ac,
			lastError: null
		})
		try {
			const prep = await prepareAlignedSource(compositedPngDataUrl)
			let refs: ReferenceSlot[] = []
			if (unlitReferenceDataUrl) {
				const refPrep = await prepareAlignedSource(unlitReferenceDataUrl)
				refs = [
					{
						id: 'relight-unlit-ref',
						label: 'Original unlit photo for identity & texture',
						role: 'subject',
						dataUrl: refPrep.preparedDataUrl,
						enabled: true
					}
				]
			}
			if (ac.signal.aborted) {
				set({ busyJob: null, abortController: null })
				return
			}
			const lightsSummary = summarizeRelightLights(doc.relight.lights)
			const res = await runNanoBanana(
				{
					action: 'relight-polish',
					prompt: lightsSummary,
					aspectRatio: prep.aspectRatio,
					resolution,
					transparent: false,
					effort: 'high',
					webSearch: false,
					sourceImageDataUrl: prep.preparedDataUrl,
					sourcePadded: prep.padded,
					references: refs,
					conversation: [],
					continueConversation: false
				},
				get().settings,
				ac.signal
			)
			const rawOutUrl = res.images[0]?.dataUrl
			if (!rawOutUrl) throw new Error('Render Polish returned no image')
			const unpaddedPolish = await unpadImageResult(rawOutUrl, prep)
			const ledgerEntry: UsageLedgerEntry = {
				id: makeId('use'),
				timestamp: new Date().toISOString(),
				action: 'relight-polish',
				provider: res.providerUsed,
				model: res.modelUsed,
				resolution,
				imageCount: res.images.length,
				promptTokens: res.promptTokens,
				reasoningTokens: res.reasoningTokens,
				imageTokens: res.imageTokens,
				costUsd: res.costUsd,
				durationMs: res.durationMs
			}
			const newId = makeId('layer')
			set((cur) => ({
				...updateActiveDoc(cur, (d) => {
					const visibleIds = d.layers.filter((l) => l.visible).map((l) => l.id)
					const polishLayer = buildDerivedAiFilterLayer(undefined, {
						id: newId,
						name: 'NB3 Render Polish',
						srcDataUrl: unpaddedPolish.dataUrl,
						width: d.width,
						height: d.height,
						relightOverride: { enabled: false }
					})
					return pushDocHistory(
						{
							...d,
							layers: insertAiFilterLayerAbove(d.layers, polishLayer, {
								hideLayerIds: visibleIds
							}),
							selectedLayerId: newId
						},
						'NB3 Render Polish',
						'ai-edit',
						res.costUsd
					)
				}),
				selectedLayerIds: [newId],
				usageLedger: [ledgerEntry, ...cur.usageLedger].slice(0, 40),
				sessionSpendUsd: Number((cur.sessionSpendUsd + res.costUsd).toFixed(6)),
				busyJob: null,
				abortController: null,
				toast: {
					id: Date.now(),
					message: `Render Polish ready · originals hidden ($${res.costUsd.toFixed(4)})`,
					tone: 'success'
				}
			}))
		} catch (err) {
			const msg = err instanceof Error ? err.message : 'Render Polish failed'
			set({ busyJob: null, abortController: null, lastError: msg, statusMessage: msg })
		}
	},

	applySegmentationPick: async (layerId, normX, normY, mode) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === layerId)
		const segUrl = target?.perception.segmentationDataUrl
		if (!target || !segUrl) return
		const picked = await createMaskFromSegmentationClick(
			segUrl,
			normX,
			normY,
			28,
			target.perception.segmentationTransform
		)
		if (!picked) {
			st.showToast('No segmented region at that point.', 'info')
			return
		}
		if (mode === 'extract-layer') {
			if (!target.srcDataUrl) return
			const cutoutUrl = await extractCutoutDataUrlFromMask(target.srcDataUrl, picked.maskDataUrl)
			const newId = makeId('layer')
			set((cur) => ({
				...updateActiveDoc(cur, (d) =>
					pushDocHistory(
						{
							...d,
							layers: [
								...d.layers,
								{
									...structuredClone(target),
									id: newId,
									name: `${target.name} · Seg`,
									srcDataUrl: cutoutUrl,
									maskDataUrl: undefined,
									zDepth: Math.max(0.05, target.zDepth - 0.1)
								}
							],
							selectedLayerId: newId
						},
						'Extract Seg Cutout',
						'layer'
					)
				),
				selectedLayerIds: [newId],
				segPickAction: null,
				viewChannel: 'composite',
				toast: {
					id: Date.now(),
					message: `${st.settings.locale === 'fr' ? 'Objet extrait' : 'Extracted object'} (${picked.sampledHex}, $0)`,
					tone: 'success'
				}
			}))
			return
		}

		const maskMode = mode === 'opacity-mask' ? 'opacity' : 'ai-edit'
		set((cur) => ({
			...updateActiveDoc(cur, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) =>
							l.id === layerId
								? { ...l, maskDataUrl: picked.maskDataUrl, maskMode, maskInverted: false }
								: l
						)
					},
					maskMode === 'opacity' ? 'Seg → Opacity Mask' : 'Seg → AI Mask',
					'mask'
				)
			),
			segPickAction: null,
			viewChannel: 'composite',
			toast: {
				id: Date.now(),
				message: `${st.settings.locale === 'fr' ? 'Masque appliqué' : 'Mask applied'} (${picked.sampledHex}, $0)`,
				tone: 'success'
			}
		}))
	},

	updateRelight: (patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					relight: { ...doc.relight, ...patch },
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Relight 3D', 'relight') : nextDoc
			})
		),

	addLight: () =>
		set((s) => {
			const id = makeId('light')
			const res = updateActiveDoc(s, (doc) => {
				if (doc.relight.lights.length >= 6) return doc
				const light: Light3D = {
					id,
					name: `Light ${doc.relight.lights.length + 1}`,
					enabled: true,
					kind: 'point',
					x: 0.5,
					y: 0.35,
					z: 0.5,
					color: '#ffffff',
					intensity: 1.4,
					radius: 1.2,
					specular: 1.0
				}
				return pushDocHistory(
					{
						...doc,
						relight: { ...doc.relight, enabled: true, lights: [...doc.relight.lights, light] }
					},
					'Add 3D Light',
					'relight'
				)
			})
			return { ...res, selectedLightId: id }
		}),

	addLightAt: (nx, ny) =>
		set((s) => {
			const id = makeId('light')
			const res = updateActiveDoc(s, (doc) => {
				if (doc.relight.lights.length >= 6) return doc
				const light: Light3D = {
					id,
					name: `Light ${doc.relight.lights.length + 1}`,
					enabled: true,
					kind: 'point',
					x: Number(Math.min(1.25, Math.max(-0.25, nx)).toFixed(3)),
					y: Number(Math.min(1.25, Math.max(-0.25, ny)).toFixed(3)),
					z: 0.5,
					color: '#ffffff',
					intensity: 1.5,
					radius: 1.25,
					specular: 1.0
				}
				return pushDocHistory(
					{
						...doc,
						relight: { ...doc.relight, enabled: true, lights: [...doc.relight.lights, light] }
					},
					'Add 3D Light',
					'relight'
				)
			})
			return { ...res, selectedLightId: id }
		}),

	updateLight: (lightId, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					relight: {
						...doc.relight,
						lights: doc.relight.lights.map((l) => (l.id === lightId ? { ...l, ...patch } : l))
					},
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Move 3D Light', 'relight') : nextDoc
			})
		),

	removeLight: (lightId) =>
		set((s) =>
			updateActiveDoc(s, (doc) =>
				pushDocHistory(
					{
						...doc,
						relight: {
							...doc.relight,
							lights: doc.relight.lights.filter((l) => l.id !== lightId)
						}
					},
					'Remove 3D Light',
					'relight'
				)
			)
		),

	duplicateLight: (lightId) =>
		set((s) => {
			let nextId: string | null = null
			const res = updateActiveDoc(s, (doc) => {
				if (doc.relight.lights.length >= 6) return doc
				const src = doc.relight.lights.find((l) => l.id === lightId)
				if (!src) return doc
				nextId = makeId('light')
				const copy = {
					...src,
					id: nextId,
					name: `${src.name} Copy`,
					x: Math.min(0.95, src.x + 0.06),
					y: Math.min(0.95, src.y + 0.06),
					affectedLayerIds: src.affectedLayerIds ? [...src.affectedLayerIds] : undefined
				}
				return pushDocHistory(
					{
						...doc,
						relight: {
							...doc.relight,
							lights: [...doc.relight.lights, copy]
						}
					},
					'Duplicate 3D Light',
					'relight'
				)
			})
			return nextId ? { ...res, selectedLightId: nextId } : res
		}),

	applyLightingPreset: (preset) =>
		set((s) => {
			let nextSelected: string | null = null
			const res = updateActiveDoc(s, (doc) => {
				let nextRelight: RelightSettings
				if (preset === 'studio') {
					nextRelight = defaultRelight(true)
				} else if (preset === 'golden') {
					nextRelight = {
						enabled: true,
						ambientIntensity: 0.32,
						ambientColor: '#4c382c',
						roughness: 0.32,
						normalStrength: 1.1,
						bumpFromDepth: false,
						lights: [
							{
								id: 'light-sun',
								name: 'Golden Sun',
								enabled: true,
								kind: 'point',
								x: 0.16,
								y: 0.28,
								z: 0.55,
								color: '#ffb454',
								intensity: 2.1,
								radius: 1.5,
								specular: 1.2
							},
							{
								id: 'light-sky',
								name: 'Sky Fill',
								enabled: true,
								kind: 'rim',
								x: 0.85,
								y: 0.2,
								z: 0.45,
								color: '#80bfff',
								intensity: 0.9,
								radius: 1.4,
								specular: 0.5
							}
						]
					}
				} else if (preset === 'cyber') {
					nextRelight = {
						enabled: true,
						ambientIntensity: 0.18,
						ambientColor: '#12202c',
						roughness: 0.2,
						normalStrength: 1.25,
						bumpFromDepth: false,
						lights: [
							{
								id: 'light-cyan',
								name: 'Cyan Rim',
								enabled: true,
								kind: 'rim',
								x: 0.14,
								y: 0.32,
								z: 0.35,
								color: '#22d3ee',
								intensity: 2.2,
								radius: 1.35,
								specular: 1.4
							},
							{
								id: 'light-amber',
								name: 'Amber Neon',
								enabled: true,
								kind: 'point',
								x: 0.84,
								y: 0.42,
								z: 0.42,
								color: '#f59e0b',
								intensity: 2.0,
								radius: 1.35,
								specular: 1.3
							}
						]
					}
				} else if (preset === 'noir') {
					nextRelight = {
						enabled: true,
						ambientIntensity: 0.12,
						ambientColor: '#1b1d22',
						roughness: 0.25,
						normalStrength: 1.35,
						bumpFromDepth: false,
						lights: [
							{
								id: 'light-noir',
								name: 'Hard Key',
								enabled: true,
								kind: 'point',
								x: 0.22,
								y: 0.15,
								z: 0.42,
								color: '#f5f5f5',
								intensity: 2.4,
								radius: 1.0,
								specular: 1.5
							}
						]
					}
				} else {
					nextRelight = { ...doc.relight, enabled: false }
				}
				nextSelected = nextRelight.lights[0]?.id ?? null
				return pushDocHistory({ ...doc, relight: nextRelight }, `Preset: ${preset}`, 'relight')
			})
			return { ...res, selectedLightId: nextSelected }
		}),

	updateDepthFx: (patch) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				depthFx: { ...doc.depthFx, ...patch },
				modifiedAt: Date.now()
			}))
		),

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

	addSwatch: (name, hex) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				brandKit: {
					...doc.brandKit,
					swatches: [...doc.brandKit.swatches, { id: makeId('sw'), name, hex }]
				}
			}))
		),

	removeSwatch: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				brandKit: {
					...doc.brandKit,
					swatches: doc.brandKit.swatches.filter((sw) => sw.id !== id)
				}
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
				}
			}))
		),

	removeBrandFont: (font) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				brandKit: {
					...doc.brandKit,
					fonts: doc.brandKit.fonts.filter((f) => f !== font)
				}
			}))
		),

	abortActiveJob: () => {
		const ac = get().abortController
		if (ac) ac.abort()
		set({ busyJob: null, abortController: null, statusMessage: 'AI job cancelled' })
	},

	executeAiAction: async (params) => {
		const state = get()
		const doc = state.documents.find((d) => d.id === state.activeDocId)
		if (!doc) return
		const selectedLayer =
			doc.layers.find((l) => l.id === doc.selectedLayerId) ?? doc.layers[doc.layers.length - 1]

		const estimatedCostUsd = estimateRequestCost({
			resolution: params.resolution,
			layerCount: params.action === 'explode' ? (params.layerCount ?? 3) : 1,
			effort: params.effort,
			webSearch: params.webSearch,
			promptChars: params.prompt.length
		})

		const ac = new AbortController()
		set({
			busyJob: {
				id: makeId('job'),
				label: `Nano Banana 3 · ${params.action}`,
				startedAt: Date.now(),
				estimatedCostUsd
			},
			abortController: ac,
			lastError: null
		})

		try {
			const isPerception =
				params.action === 'normals' || params.action === 'depth' || params.action === 'segmentation'

			const rawSource =
				params.action !== 'generate' && params.action !== 'svg_layering'
					? (params.canvasSnapshotDataUrl ?? selectedLayer?.srcDataUrl)
					: undefined
			const isExplodeFromSource = params.action === 'explode' && Boolean(rawSource)
			const isCutoutFromSource = params.action === 'cutout' && Boolean(rawSource)
			const isLockedGeometry = isPerception || isExplodeFromSource || isCutoutFromSource
			const targetLayer = params.canvasSnapshotDataUrl ? undefined : selectedLayer
			const sourceLayerIdsToHide = isExplodeFromSource
				? new Set(
						params.canvasSnapshotDataUrl
							? doc.layers.filter((l) => l.visible).map((l) => l.id)
							: targetLayer
								? [targetLayer.id]
								: []
					)
				: null

			let prep: Awaited<ReturnType<typeof preparePerceptionSource>> | null = null
			if (isPerception) {
				if (!selectedLayer?.srcDataUrl) {
					set({
						busyJob: null,
						abortController: null,
						lastError: 'Select a raster layer with image content first.'
					})
					return
				}
				prep = await preparePerceptionSource(
					selectedLayer.srcDataUrl,
					params.action as 'normals' | 'depth' | 'segmentation'
				)
			} else if ((isExplodeFromSource || isCutoutFromSource) && rawSource) {
				prep = await prepareAlignedSource(rawSource, 'transparent')
			}

			const needsSource = prep ? prep.preparedDataUrl : rawSource

			const res = await runNanoBanana(
				{
					action: params.action,
					prompt: params.prompt,
					aspectRatio: prep ? prep.aspectRatio : params.aspectRatio,
					resolution: params.resolution,
					customWidth: prep ? undefined : params.customWidth,
					customHeight: prep ? undefined : params.customHeight,
					transparent: isPerception
						? params.action === 'depth'
							? false
							: prep!.hasAlpha
						: isExplodeFromSource || isCutoutFromSource
							? true
							: params.transparent,
					effort: params.effort,
					webSearch: isLockedGeometry ? false : params.webSearch,
					layerCount: params.layerCount,
					seed: params.seed,
					sourceImageDataUrl: needsSource,
					sourcePadded: prep?.padded,
					maskImageDataUrl: params.action === 'edit' ? selectedLayer?.maskDataUrl : undefined,
					doodleImageDataUrl: params.action === 'edit' ? params.doodleDataUrl : undefined,
					references: isLockedGeometry ? [] : doc.references,
					brandKit: isLockedGeometry ? undefined : doc.brandKit,
					conversation: isLockedGeometry ? [] : doc.conversation,
					continueConversation: isLockedGeometry ? false : params.continueConversation
				},
				state.settings,
				ac.signal
			)

			const dims =
				params.customWidth && params.customHeight
					? { width: params.customWidth, height: params.customHeight }
					: computeCanvasDims(params.aspectRatio, params.resolution)

			// Handle byte-preserving mask composite or perception/explode/cutout unpad + auto-align
			let primaryUrl = res.images[0]?.dataUrl
			let alignedPerception: Awaited<ReturnType<typeof autoAlignPerceptionMap>> | null = null
			let processedExplode: Array<{
				dataUrl: string
				transform: ReturnType<typeof autoAlignImageToSource> extends Promise<infer T>
					? T extends { transform: infer X }
						? X
						: never
					: never
				applied: boolean
			}> | null = null
			let alignedExplodeCount = 0
			let alignedCutout: Awaited<ReturnType<typeof autoAlignImageToSource>> | null = null

			if (isPerception && prep && primaryUrl && selectedLayer?.srcDataUrl) {
				const pKind = params.action as 'normals' | 'depth' | 'segmentation'
				const unpadded = await unpadPerceptionResult(primaryUrl, prep, pKind)
				primaryUrl = unpadded.dataUrl
				try {
					alignedPerception = await autoAlignPerceptionMap(
						selectedLayer.srcDataUrl,
						primaryUrl,
						pKind
					)
				} catch {
					alignedPerception = null
				}
			} else if (isExplodeFromSource && prep && rawSource) {
				processedExplode = []
				for (const im of res.images) {
					let layerUrl = im.dataUrl
					try {
						const unpadded = await unpadImageResult(im.dataUrl, prep, true)
						layerUrl = unpadded.dataUrl
					} catch {
						layerUrl = im.dataUrl
					}
					try {
						const aligned = await autoAlignImageToSource(rawSource, layerUrl)
						if (aligned.applied) alignedExplodeCount++
						processedExplode.push({
							dataUrl: layerUrl,
							transform: aligned.transform,
							applied: aligned.applied
						})
					} catch {
						processedExplode.push({
							dataUrl: layerUrl,
							transform: { ...DEFAULT_PERCEPTION_TRANSFORM },
							applied: false
						})
					}
				}
			} else if (isCutoutFromSource && prep && primaryUrl && rawSource) {
				try {
					const unpadded = await unpadImageResult(primaryUrl, prep, true)
					primaryUrl = unpadded.dataUrl
				} catch {
					// keep raw cutout url
				}
				try {
					alignedCutout = await autoAlignImageToSource(rawSource, primaryUrl)
				} catch {
					alignedCutout = null
				}
			} else if (params.action === 'edit' && selectedLayer?.srcDataUrl && primaryUrl) {
				if (params.bytePreserveMask && selectedLayer.maskDataUrl) {
					primaryUrl = await applyBytePreservingMask(
						selectedLayer.srcDataUrl,
						primaryUrl,
						selectedLayer.maskDataUrl,
						selectedLayer.width,
						selectedLayer.height,
						{ invert: selectedLayer.maskInverted, featherPx: selectedLayer.maskFeather }
					)
				}
				if (selectedLayer.alphaLock) {
					primaryUrl = await applyAlphaLockPreserve(
						selectedLayer.srcDataUrl,
						primaryUrl,
						selectedLayer.width,
						selectedLayer.height
					)
				}
			}

			let newTopLayerId: string | null = null

			set((cur) => {
				const ledgerEntry: UsageLedgerEntry = {
					id: makeId('use'),
					timestamp: new Date().toISOString(),
					action: params.action,
					provider: res.providerUsed,
					model: res.modelUsed,
					resolution: params.resolution,
					imageCount: res.images.length,
					promptTokens: res.promptTokens,
					reasoningTokens: res.reasoningTokens,
					imageTokens: res.imageTokens,
					costUsd: res.costUsd,
					durationMs: res.durationMs,
					reasoningText: res.reasoningText
				}

				const updatedDocs = updateActiveDoc(cur, (d) => {
					let nextDoc = { ...d }
					const conv = [
						...d.conversation,
						{ role: 'user' as const, text: params.prompt, timestamp: new Date().toISOString() },
						{
							role: 'assistant' as const,
							text: res.text ?? 'Generated output.',
							reasoningText: res.reasoningText,
							reasoningDetails: res.reasoningDetails,
							interactionId: res.interactionId,
							timestamp: new Date().toISOString()
						}
					]
					nextDoc.conversation = conv

					if (params.action === 'svg_layering' && res.svgMarkup) {
						const extracted = extractEditableSvgLayers(res.svgMarkup, d.width, d.height)
						nextDoc.layers = [...d.layers, ...extracted]
						newTopLayerId = extracted[extracted.length - 1]?.id ?? null
						nextDoc.selectedLayerId = newTopLayerId ?? d.selectedLayerId
						return pushDocHistory(nextDoc, 'NB3 SVG Layers', 'ai-generate', res.costUsd)
					}

					if (params.action === 'explode') {
						const baseBox: LayerBox =
							isExplodeFromSource && targetLayer
								? {
										x: targetLayer.x,
										y: targetLayer.y,
										width: targetLayer.width,
										height: targetLayer.height,
										scaleX: targetLayer.scaleX,
										scaleY: targetLayer.scaleY,
										rotation: targetLayer.rotation
									}
								: {
										x: 0,
										y: 0,
										width: d.layers.length === 0 ? dims.width : d.width,
										height: d.layers.length === 0 ? dims.height : d.height,
										scaleX: 1,
										scaleY: 1,
										rotation: 0
									}
						if (!isExplodeFromSource && d.layers.length === 0 && res.images.length > 0) {
							nextDoc.width = dims.width
							nextDoc.height = dims.height
						}
						const newLayers: Layer[] = res.images.map((im, idx) => {
							const processed = processedExplode?.[idx]
							const box = processed?.applied
								? convertUvTransformToLayerBox(baseBox, processed.transform)
								: { ...baseBox }
							return {
								id: makeId('layer'),
								name: idx === 0 ? 'Layer 0 · Background' : `Layer ${idx} · Subject`,
								kind: 'raster',
								visible: true,
								locked: false,
								opacity: 1,
								blendMode: 'normal' as BlendMode,
								x: box.x,
								y: box.y,
								width: box.width,
								height: box.height,
								scaleX: box.scaleX,
								scaleY: box.scaleY,
								rotation: box.rotation,
								zDepth: Number((0.9 - idx * 0.2).toFixed(2)),
								srcDataUrl: processed ? processed.dataUrl : im.dataUrl,
								maskInverted: false,
								maskFeather: 0,
								adjustments: { ...DEFAULT_ADJUSTMENTS },
								perception: {},
								aiMeta: {
									prompt: params.prompt,
									model: res.modelUsed,
									resolution: params.resolution,
									costUsd: res.costUsd / res.images.length,
									createdAt: new Date().toISOString()
								}
							}
						})
						const baseLayers =
							newLayers.length > 0 && sourceLayerIdsToHide && sourceLayerIdsToHide.size > 0
								? d.layers.map((l) =>
										sourceLayerIdsToHide.has(l.id) ? { ...l, visible: false } : l
									)
								: d.layers
						if (isExplodeFromSource && targetLayer) {
							const targetIdx = baseLayers.findIndex((l) => l.id === targetLayer.id)
							if (targetIdx >= 0) {
								nextDoc.layers = [
									...baseLayers.slice(0, targetIdx + 1),
									...newLayers,
									...baseLayers.slice(targetIdx + 1)
								]
							} else {
								nextDoc.layers = [...baseLayers, ...newLayers]
							}
						} else {
							nextDoc.layers = [...baseLayers, ...newLayers]
						}
						newTopLayerId = newLayers[newLayers.length - 1]?.id ?? null
						nextDoc.selectedLayerId = newTopLayerId ?? d.selectedLayerId
						return pushDocHistory(
							nextDoc,
							`Explode ×${newLayers.length}`,
							'ai-explode',
							res.costUsd
						)
					}

					if (
						(params.action === 'normals' ||
							params.action === 'depth' ||
							params.action === 'segmentation') &&
						selectedLayer &&
						primaryUrl
					) {
						nextDoc.layers = d.layers.map((l) =>
							l.id === selectedLayer.id
								? {
										...l,
										perception: {
											...l.perception,
											...(params.action === 'normals'
												? {
														normalDataUrl: primaryUrl,
														normalTransform: alignedPerception?.applied
															? alignedPerception.transform
															: undefined
													}
												: {}),
											...(params.action === 'depth'
												? {
														depthDataUrl: primaryUrl,
														depthTransform: alignedPerception?.applied
															? alignedPerception.transform
															: undefined
													}
												: {}),
											...(params.action === 'segmentation'
												? {
														segmentationDataUrl: primaryUrl,
														segmentationTransform: alignedPerception?.applied
															? alignedPerception.transform
															: undefined
													}
												: {})
										}
									}
								: l
						)
						if (params.action === 'normals') {
							nextDoc.relight = { ...d.relight, enabled: true }
						}
						return pushDocHistory(nextDoc, `NB3 ${params.action}`, 'ai-perception', res.costUsd)
					}

					if (params.action === 'edit' && primaryUrl) {
						const newId = makeId('layer')
						const editLayer = buildDerivedAiFilterLayer(targetLayer, {
							id: newId,
							name: targetLayer ? `${targetLayer.name} · AI Edit` : 'NB3 AI Edit',
							srcDataUrl: primaryUrl,
							width: targetLayer ? targetLayer.width : d.width,
							height: targetLayer ? targetLayer.height : d.height,
							preservePerception: Boolean(targetLayer),
							aiMeta: {
								prompt: params.prompt,
								model: res.modelUsed,
								resolution: params.resolution,
								costUsd: res.costUsd,
								seed: params.seed,
								createdAt: new Date().toISOString()
							}
						})
						const hideIds = targetLayer
							? [targetLayer.id]
							: d.layers.filter((l) => l.visible).map((l) => l.id)
						nextDoc.layers = insertAiFilterLayerAbove(d.layers, editLayer, {
							anchorLayerId: targetLayer?.id,
							hideLayerIds: hideIds
						})
						newTopLayerId = newId
						nextDoc.selectedLayerId = newId
						return pushDocHistory(nextDoc, 'NB3 Edit', 'ai-edit', res.costUsd)
					}

					if (params.action === 'upscale' && primaryUrl) {
						const newId = makeId('layer')
						const upscaleLayer = buildDerivedAiFilterLayer(targetLayer, {
							id: newId,
							name: targetLayer
								? `${targetLayer.name} · AI Upscale ${params.resolution}`
								: `NB3 Upscale ${params.resolution}`,
							srcDataUrl: primaryUrl,
							width: dims.width,
							height: dims.height,
							aiMeta: {
								prompt: params.prompt,
								model: res.modelUsed,
								resolution: params.resolution,
								costUsd: res.costUsd,
								seed: params.seed,
								createdAt: new Date().toISOString()
							}
						})
						const hideIds = targetLayer
							? [targetLayer.id]
							: d.layers.filter((l) => l.visible).map((l) => l.id)
						nextDoc.layers = insertAiFilterLayerAbove(d.layers, upscaleLayer, {
							anchorLayerId: targetLayer?.id,
							hideLayerIds: hideIds
						})
						nextDoc.width = Math.max(d.width, dims.width)
						nextDoc.height = Math.max(d.height, dims.height)
						newTopLayerId = newId
						nextDoc.selectedLayerId = newId
						return pushDocHistory(
							nextDoc,
							`Upscale ${params.resolution}`,
							'ai-upscale',
							res.costUsd
						)
					}

					if (primaryUrl) {
						const cutoutBaseBox: LayerBox =
							isCutoutFromSource && targetLayer
								? {
										x: targetLayer.x,
										y: targetLayer.y,
										width: targetLayer.width,
										height: targetLayer.height,
										scaleX: targetLayer.scaleX,
										scaleY: targetLayer.scaleY,
										rotation: targetLayer.rotation
									}
								: {
										x: 0,
										y: 0,
										width: d.layers.length === 0 ? dims.width : d.width,
										height: d.layers.length === 0 ? dims.height : d.height,
										scaleX: 1,
										scaleY: 1,
										rotation: 0
									}
						const box =
							isCutoutFromSource && alignedCutout?.applied
								? convertUvTransformToLayerBox(cutoutBaseBox, alignedCutout.transform)
								: cutoutBaseBox

						const layer: Layer = {
							id: makeId('layer'),
							name:
								params.action === 'cutout'
									? 'RGBA Cutout'
									: params.prompt.slice(0, 24) || 'NB3 Layer',
							kind: 'raster',
							visible: true,
							locked: false,
							opacity: 1,
							blendMode: 'normal',
							x: box.x,
							y: box.y,
							width: box.width,
							height: box.height,
							scaleX: box.scaleX,
							scaleY: box.scaleY,
							rotation: box.rotation,
							zDepth: 0.3,
							srcDataUrl: primaryUrl,
							maskInverted: false,
							maskFeather: 0,
							adjustments: { ...DEFAULT_ADJUSTMENTS },
							perception: {},
							aiMeta: {
								prompt: params.prompt,
								model: res.modelUsed,
								resolution: params.resolution,
								costUsd: res.costUsd,
								seed: params.seed,
								createdAt: new Date().toISOString()
							}
						}
						if (!isCutoutFromSource && d.layers.length === 0) {
							nextDoc.width = dims.width
							nextDoc.height = dims.height
						}
						if (isCutoutFromSource) {
							const hideIds = params.canvasSnapshotDataUrl
								? d.layers.filter((l) => l.visible).map((l) => l.id)
								: targetLayer
									? [targetLayer.id]
									: []
							nextDoc.layers = insertAiFilterLayerAbove(d.layers, layer, {
								anchorLayerId: targetLayer?.id,
								hideLayerIds: hideIds
							})
						} else {
							nextDoc.layers = [...d.layers, layer]
						}
						newTopLayerId = layer.id
						nextDoc.selectedLayerId = layer.id
						return pushDocHistory(
							nextDoc,
							params.action === 'cutout' ? 'NB3 Cutout' : 'NB3 Generate',
							params.action === 'cutout' ? 'ai-cutout' : 'ai-generate',
							res.costUsd
						)
					}
					return nextDoc
				})

				const alignSuffix = alignedPerception?.applied
					? ` · aligned X:${(alignedPerception.transform.offsetX * 100).toFixed(1)}% Y:${(alignedPerception.transform.offsetY * 100).toFixed(1)}%`
					: isExplodeFromSource && res.images.length > 0
						? `${alignedExplodeCount > 0 ? ` · auto-aligned ${alignedExplodeCount} layer${alignedExplodeCount === 1 ? '' : 's'}` : ''} · original hidden`
						: alignedCutout?.applied
							? ` · aligned X:${(alignedCutout.transform.offsetX * 100).toFixed(1)}% Y:${(alignedCutout.transform.offsetY * 100).toFixed(1)}% · original hidden`
							: (params.action === 'edit' || params.action === 'upscale' || isCutoutFromSource) &&
								  primaryUrl
								? ' · original hidden'
								: ''

				return {
					...updatedDocs,
					...(newTopLayerId ? { selectedLayerIds: [newTopLayerId] } : {}),
					busyJob: null,
					abortController: null,
					hasDoodleOverlay: false,
					doodleClearSeq: cur.doodleClearSeq + 1,
					...(params.action === 'normals' ||
					params.action === 'depth' ||
					params.action === 'segmentation'
						? { viewChannel: params.action as ViewChannel }
						: {}),
					usageLedger: [ledgerEntry, ...cur.usageLedger].slice(0, 40),
					sessionSpendUsd: Number((cur.sessionSpendUsd + res.costUsd).toFixed(6)),
					toast: {
						id: Date.now(),
						message: `NB3 ${params.action} (${(res.durationMs / 1000).toFixed(1)}s · $${res.costUsd.toFixed(4)})${alignSuffix}`,
						tone: 'success'
					},
					statusMessage: `NB3 ${params.action} completed in ${(res.durationMs / 1000).toFixed(1)}s ($${res.costUsd.toFixed(4)})`
				}
			})
		} catch (err) {
			const msg =
				err instanceof AiClientError
					? err.message
					: err instanceof Error
						? err.message
						: 'Nano Banana 3 call failed'
			set({
				busyJob: null,
				abortController: null,
				lastError: msg,
				toast: { id: Date.now(), message: msg, tone: 'error' },
				statusMessage: msg
			})
		}
	}
}))

export function getActiveDocument(state: StudioState): StudioDocument {
	return state.documents.find((d) => d.id === state.activeDocId) ?? state.documents[0]
}

export function getSelectedLayerIds(state: StudioState): string[] {
	const doc = getActiveDocument(state)
	return normalizeSelectedIds(
		doc.layers.map((l) => l.id),
		state.selectedLayerIds,
		doc.selectedLayerId
	)
}
