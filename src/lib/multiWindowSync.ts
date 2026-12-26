// Multi-Window Real-Time Sync Engine (BroadcastChannel + Content-Addressed Blobs)
// -------------------------------------------------------------------------------
// Description: Synchronizes Master ('main') and Satellite ('view' | 'panel') OS/Browser windows
// sharing the same origin by offloading heavy raster/mask/map data URLs into assetStore (OPFS/IDB)
// and streaming lightweight delta state snapshots, live drag frames, and action dispatches.

import { getBinaryAssetAsDataUrl, isBlobAssetRef, putBinaryAsset } from './assetStore'
import { isDockPanelId, type DockPanelId } from './dockLayout'
import type {
	AiActionKind,
	ApiSettings,
	BatchCandidate,
	BlendMode,
	BrushPresetId,
	BrushTargetMode,
	CanvasSelection,
	CanvasWrapMode,
	DepthColormap,
	EraserMode,
	FillToolMode,
	GradientStop,
	InspectorTab,
	LassoKind,
	Layer,
	LayerEditTarget,
	LayerModuleId,
	MarqueeKind,
	PenToolMode,
	PixelPostProcessParams,
	SelectionBooleanOp,
	SelectionShape,
	ShapePatternFill,
	SmartRangeKind,
	SmartSelectKind,
	StudioDocument,
	SymmetryMode,
	ToolId,
	UsageLedgerEntry,
	VectorShapeKind,
	ViewChannel,
	WipeMode,
	WorkspaceMode
} from './types'

export const STUDIO_SYNC_CHANNEL_NAME = 'imagelab-studio-sync-v1'

export type StudioWindowRole =
	| { kind: 'main' }
	| { kind: 'view'; label: string; viewId: string; docId: string }
	| { kind: 'panel'; label: string; panels: DockPanelId[]; activePanel: DockPanelId }

export function parseStudioWindowRole(search?: string): StudioWindowRole {
	const rawSearch =
		search !== undefined ? search : typeof window !== 'undefined' ? window.location.search : ''
	const params = new URLSearchParams(rawSearch)
	const winKind = params.get('window')
	const label = params.get('winLabel') || ''

	if (winKind === 'view') {
		const docId = params.get('docId') || ''
		const viewId = params.get('viewId') || label || 'view-detached'
		return {
			kind: 'view',
			label: label || `imagelab-view-${viewId}`,
			viewId,
			docId
		}
	}

	if (winKind === 'panel') {
		const rawPanels = (params.get('panels') || '')
			.split(',')
			.map((s) => s.trim())
			.filter(isDockPanelId)
		const panels: DockPanelId[] = rawPanels.length > 0 ? rawPanels : ['layers']
		const activeRaw = params.get('active')
		const activePanel: DockPanelId =
			activeRaw && isDockPanelId(activeRaw) && panels.includes(activeRaw) ? activeRaw : panels[0]!
		return {
			kind: 'panel',
			label: label || `imagelab-panel-${activePanel}`,
			panels,
			activePanel
		}
	}

	return { kind: 'main' }
}

export function buildDetachedWindowUrl(opts: {
	kind: 'view' | 'panel'
	label: string
	docId?: string
	viewId?: string
	panels?: DockPanelId[]
	activePanel?: DockPanelId
	colorScheme?: ApiSettings['colorScheme']
}): string {
	const params = new URLSearchParams()
	params.set('window', opts.kind)
	params.set('winLabel', opts.label)
	if (opts.kind === 'view') {
		if (opts.docId) params.set('docId', opts.docId)
		if (opts.viewId) params.set('viewId', opts.viewId)
	} else {
		if (opts.panels && opts.panels.length > 0) params.set('panels', opts.panels.join(','))
		if (opts.activePanel) params.set('active', opts.activePanel)
	}
	if (opts.colorScheme === 'light' || opts.colorScheme === 'dark') {
		params.set('theme', opts.colorScheme)
	}
	return `/?${params.toString()}`
}

/** Offloads heavy base64 strings inside a StudioDocument to OPFS/IDB blob refs for lightweight sync. */
export async function packDocumentForSync(doc: StudioDocument): Promise<StudioDocument> {
	const packUrl = async (url?: string): Promise<string | undefined> => {
		if (!url || !url.startsWith('data:') || url.length <= 256) return url
		return putBinaryAsset(url)
	}

	const layers: Layer[] = await Promise.all(
		doc.layers.map(async (layer) => ({
			...layer,
			srcDataUrl: await packUrl(layer.srcDataUrl),
			maskDataUrl: await packUrl(layer.maskDataUrl),
			...(layer.pixelSpec
				? {
						pixelSpec: {
							...layer.pixelSpec,
							rawSrcDataUrl:
								(await packUrl(layer.pixelSpec.rawSrcDataUrl)) ?? layer.pixelSpec.rawSrcDataUrl
						}
					}
				: {}),
			perception: {
				...layer.perception,
				normalDataUrl: await packUrl(layer.perception.normalDataUrl),
				depthDataUrl: await packUrl(layer.perception.depthDataUrl),
				segmentationDataUrl: await packUrl(layer.perception.segmentationDataUrl),
				albedoDataUrl: await packUrl(layer.perception.albedoDataUrl),
				roughnessDataUrl: await packUrl(layer.perception.roughnessDataUrl),
				metallicDataUrl: await packUrl(layer.perception.metallicDataUrl),
				aoDataUrl: await packUrl(layer.perception.aoDataUrl)
			}
		}))
	)

	const references = await Promise.all(
		doc.references.map(async (ref) => ({
			...ref,
			dataUrl: (await packUrl(ref.dataUrl)) ?? ref.dataUrl
		}))
	)

	// Satellites do not need full historical snapshots or heavy timeline payloads on every frame
	const historySummary = doc.history.map((op) => ({
		...op,
		snapshot: undefined,
		forward: undefined,
		backward: undefined
	}))
	const timelineSummary = doc.timeline
		? {
				...doc.timeline,
				baseSnapshot: { ...doc.timeline.baseSnapshot, layers: [] },
				features: doc.timeline.features.map((f) => ({ ...f, payload: {} }))
			}
		: undefined
	const snapshotsSummary = doc.snapshots
		? await Promise.all(
				doc.snapshots.map(async (snap) => ({
					...snap,
					thumbDataUrl: await packUrl(snap.thumbDataUrl),
					snapshot: { ...snap.snapshot, layers: [] }
				}))
			)
		: undefined

	return {
		...doc,
		layers,
		references,
		history: historySummary,
		...(timelineSummary ? { timeline: timelineSummary } : {}),
		...(snapshotsSummary ? { snapshots: snapshotsSummary } : {})
	}
}

/** Hydrates `__blob_asset__:<hash>` references inside a synced document back to data URLs. */
export async function unpackDocumentFromSync(doc: StudioDocument): Promise<StudioDocument> {
	const unpackUrl = async (url?: string): Promise<string | undefined> => {
		if (!url || !isBlobAssetRef(url)) return url
		return (await getBinaryAssetAsDataUrl(url)) ?? url
	}

	const layers: Layer[] = await Promise.all(
		doc.layers.map(async (layer) => ({
			...layer,
			srcDataUrl: await unpackUrl(layer.srcDataUrl),
			maskDataUrl: await unpackUrl(layer.maskDataUrl),
			...(layer.pixelSpec
				? {
						pixelSpec: {
							...layer.pixelSpec,
							rawSrcDataUrl:
								(await unpackUrl(layer.pixelSpec.rawSrcDataUrl)) ?? layer.pixelSpec.rawSrcDataUrl
						}
					}
				: {}),
			perception: {
				...layer.perception,
				normalDataUrl: await unpackUrl(layer.perception.normalDataUrl),
				depthDataUrl: await unpackUrl(layer.perception.depthDataUrl),
				segmentationDataUrl: await unpackUrl(layer.perception.segmentationDataUrl),
				albedoDataUrl: await unpackUrl(layer.perception.albedoDataUrl),
				roughnessDataUrl: await unpackUrl(layer.perception.roughnessDataUrl),
				metallicDataUrl: await unpackUrl(layer.perception.metallicDataUrl),
				aoDataUrl: await unpackUrl(layer.perception.aoDataUrl)
			}
		}))
	)

	const references = await Promise.all(
		doc.references.map(async (ref) => ({
			...ref,
			dataUrl: (await unpackUrl(ref.dataUrl)) ?? ref.dataUrl
		}))
	)

	return {
		...doc,
		layers,
		references
	}
}

/** Recursively offloads large data URL strings inside action payload arguments before BroadcastChannel send. */
export async function packValueForSync(value: unknown): Promise<unknown> {
	if (typeof value === 'string') {
		if (value.startsWith('data:') && value.length > 256) {
			return putBinaryAsset(value)
		}
		return value
	}
	if (Array.isArray(value)) {
		return Promise.all(value.map((item) => packValueForSync(item)))
	}
	if (value && typeof value === 'object') {
		const out: Record<string, unknown> = {}
		for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
			if (typeof v === 'function' || v === undefined) continue
			out[k] = await packValueForSync(v)
		}
		return out
	}
	return value
}

/** Recursively resolves `__blob_asset__:<hash>` strings back into data URLs on the receiving side. */
export async function unpackValueFromSync(value: unknown): Promise<unknown> {
	if (typeof value === 'string') {
		if (isBlobAssetRef(value)) {
			return (await getBinaryAssetAsDataUrl(value)) ?? value
		}
		return value
	}
	if (Array.isArray(value)) {
		return Promise.all(value.map((item) => unpackValueFromSync(item)))
	}
	if (value && typeof value === 'object') {
		const out: Record<string, unknown> = {}
		for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
			out[k] = await unpackValueFromSync(v)
		}
		return out
	}
	return value
}

export interface SyncedStudioStatePayload {
	documents: StudioDocument[]
	activeDocId: string
	selectedLayerIds: string[]
	settings: Pick<
		ApiSettings,
		'provider' | 'locale' | 'colorScheme' | 'defaultResolution' | 'defaultEffort'
	>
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
	aiInputSource: 'layer' | 'canvas'
	inspectorTab: InspectorTab
	focusedLayerModule: LayerModuleId | null
	selectedLightId: string | null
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
	canvasWrapMode: CanvasWrapMode
	snapEnabled: boolean
	doodleColor: string
	recentColors: string[]
	usageLedger: UsageLedgerEntry[]
	sessionSpendUsd: number
	busyJob: { id: string; label: string; startedAt: number; estimatedCostUsd: number } | null
	batchCandidates: BatchCandidate[]
	pixelParamsDraft: PixelPostProcessParams
}

export interface LiveDraftPatch {
	docId: string
	layerId: string
	x?: number
	y?: number
	width?: number
	height?: number
	scaleX?: number
	scaleY?: number
	rotation?: number
	opacity?: number
	blendMode?: BlendMode
}

export type MultiWindowMessage =
	| { type: 'HELLO'; label: string; kind: 'view' | 'panel' }
	| { type: 'STATE_SYNC'; rev: number; state: SyncedStudioStatePayload }
	| {
			type: 'DISPATCH_ACTION'
			fromLabel: string
			targetDocId?: string
			action: string
			args: unknown[]
	  }
	| { type: 'LIVE_DRAFT'; fromLabel: string; patch: LiveDraftPatch | null }
	| {
			type: 'CAMERA_MATCH'
			fromLabel: string
			mode: 'zoom' | 'location' | 'all'
			cam: { panX: number; panY: number; zoom: number }
	  }
	| {
			type: 'DOCK_BACK'
			label: string
			kind: 'view' | 'panel'
			docId?: string
			viewId?: string
			panels?: DockPanelId[]
	  }
	| {
			type: 'GOODBYE'
			label: string
			kind: 'view' | 'panel'
			bounds?: { x: number; y: number; width: number; height: number }
	  }
	| { type: 'MAIN_CLOSING' }

export function createSyncChannel(): BroadcastChannel | null {
	if (typeof BroadcastChannel === 'undefined') return null
	try {
		return new BroadcastChannel(STUDIO_SYNC_CHANNEL_NAME)
	} catch {
		return null
	}
}

/** Whitelist of store action names a satellite OS window is allowed to forward to Main. */
export const FORWARDABLE_STUDIO_ACTIONS = new Set<string>([
	'switchDocument',
	'setActiveTool',
	'setWorkspaceMode',
	'setViewChannel',
	'toggleInspectChannel',
	'setInspectSoloSelected',
	'setDepthColormap',
	'setNormalDiagOverlay',
	'setInspectOverlayOpacity',
	'setWipeEnabled',
	'setWipeX',
	'setWipeMode',
	'setBrush',
	'swapBrushColors',
	'resetMaskBrushColors',
	'setLayerEditTarget',
	'setMaskRubylithOverlay',
	'toggleMaskRubylithOverlay',
	'setActiveSelection',
	'setMarqueeShape',
	'setSelectionBooleanOp',
	'setLassoSmoothing',
	'setSelectionFeather',
	'setSelectionOverlayTint',
	'setSmartSelectOptions',
	'setShapeOptions',
	'setFillOptions',
	'setSnapEnabled',
	'setCanvasWrapMode',
	'recordRecentColor',
	'setEyedropperHex',
	'setSelectedLightId',
	'setPickingFocus',
	'setSegPickAction',
	'undo',
	'redo',
	'jumpToHistory',
	'openHistoryFeature',
	'selectLayer',
	'toggleLayerSelection',
	'selectLayerRange',
	'setSelectedLayerIds',
	'selectAllLayers',
	'addBlankPaintLayer',
	'addRasterLayer',
	'addTextLayer',
	'addTextLayerAt',
	'addVectorShapeLayer',
	'stampVectorShapeOnLayer',
	'updateLayer',
	'updateLayersBatch',
	'updateLayerAdjustments',
	'updateLayerEffects',
	'updateTextStyle',
	'updateVectorShapeSpec',
	'updateProceduralLayerSpec',
	'updatePatternLayerSpec',
	'updateLayerGradientSpec',
	'deleteLayer',
	'deleteLayers',
	'duplicateLayer',
	'duplicateLayers',
	'copyLayerToDocument',
	'soloLayer',
	'flipLayer',
	'flipLayers',
	'centerLayer',
	'centerLayers',
	'fitLayerToCanvas',
	'nudgeLayer',
	'nudgeLayers',
	'mergeLayerDown',
	'mergeSelectedLayers',
	'rasterizeLayer',
	'bakeLayerScale',
	'alignSelectedLayers',
	'distributeSelectedLayers',
	'toggleLayerClip',
	'toggleLayerAlphaLock',
	'addGuide',
	'updateGuide',
	'removeGuide',
	'clearGuides',
	'setLayerColorTag',
	'updatePostFx',
	'resetPostFx',
	'groupSelectedLayers',
	'ungroupLayers',
	'updateGroup',
	'toggleGroupCollapsed',
	'commitHistory',
	'moveLayerOrder',
	'moveLayersOrder',
	'reorderLayerByIndex',
	'reorderLayersToTarget',
	'addLayerMask',
	'toggleLayerMaskDisabled',
	'fillLayerMask',
	'applyLayerMask',
	'loadMaskAsSelection',
	'clearLayerMask',
	'invertLayerMask',
	'clearPerceptionMap',
	'updatePerceptionTransform',
	'updateLayerRelight',
	'copyPerceptionMaps',
	'updateRelight',
	'addLight',
	'addLightAt',
	'updateLight',
	'removeLight',
	'duplicateLight',
	'applyLightingPreset',
	'updateDepthFx',
	'addReference',
	'removeReference',
	'toggleReference',
	'updateReferenceRole',
	'addSwatch',
	'removeSwatch',
	'addBrandFont',
	'removeBrandFont',
	'applyGradientDrag',
	'applyFloodFillAt',
	'applySelectionToMask',
	'clearSelectedRegion',
	'fillSelectedRegion',
	'duplicateSelectionToLayer',
	'invertActiveSelection',
	'expandContractActiveSelection',
	'commitCanvasSelection',
	'executeAiAction',
	'abortActiveJob',
	'generatePbrMap',
	'generateFullPbrPack',
	'generatePerceptionMapsBatch',
	'setAiAction',
	'setAiInputSource',
	'setFocusedLayerModule',
	'addLayerModule',
	'removeLayerModule',
	'setMarqueeKind',
	'setLassoKind',
	'setSmartSelectKind',
	'setBrushTargetMode',
	'setEraserMode',
	'setPenMode',
	'setSelectedNodeIds',
	'resetBrushColors',
	'addAiGuideLayer',
	'toggleLayerAiGuide',
	'addVectorPathLayer',
	'updateVectorPathSpec',
	'convertLayerShapeToPath',
	'applyVectorBoolean',
	'createHistorySnapshot',
	'restoreHistorySnapshot',
	'deleteHistorySnapshot',
	'renameHistorySnapshot',
	'setTimelineRollback',
	'toggleFeatureSuppressed',
	'enterFeatureEditMode',
	'exitFeatureEditMode',
	'deleteProceduralFeature',
	'reorderProceduralFeature',
	'groupProceduralFeatures',
	'ungroupProceduralFeatures',
	'renameProceduralFeature',
	'toggleProceduralGroupCollapsed',
	'promoteBatchCandidateToLayer',
	'reprocessLayerPixelSpec',
	'synthesizeLayerIdleStrip',
	'setPixelParamsDraft',
	'setGenerateStageMode',
	'setBatchOptions'
])
