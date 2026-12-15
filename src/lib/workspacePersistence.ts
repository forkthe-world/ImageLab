// Local Workspace Persistence & Deduplicated Snapshot Packing
// -----------------------------------------------------------
// Description: Packs multi-document Studio state for OPFS / IndexedDB without duplicating
// base64 data URLs across undo history deltas, and never persists API keys.

import {
	BLOB_ASSET_PREFIX,
	getBinaryAssetAsDataUrl,
	isBlobAssetRef,
	putBinaryAsset
} from './assetStore'
import { snapshotFromDoc, trimHistoryWithAnchor } from './historyDelta'
import { flattenSmartEditStackForPersistence } from './smartContainer'
import type {
	DepthColormap,
	DocumentHistoryDelta,
	DocumentSnapshot,
	HistoryOp,
	Layer,
	ProceduralFeature,
	ProceduralTimelineState,
	SmartContainerSource,
	StudioDocument,
	ToolId,
	UsageLedgerEntry,
	ViewChannel,
	WorkspaceMode
} from './types'

export const WORKSPACE_SNAPSHOT_VERSION = 2
export const WORKSPACE_SNAPSHOT_V3 = 3
export const ASSET_REF_PREFIX = '__idb_asset__:'
export const DEFAULT_MAX_SAVED_HISTORY = 8
export const DEFAULT_V3_MAX_SAVED_HISTORY = 24

export interface AutosaveState {
	status: 'idle' | 'saving' | 'saved' | 'error'
	savedAt: number | null
	error?: string
}

export interface PersistedWorkspaceSlice {
	documents: StudioDocument[]
	activeDocId: string
	workspaceMode: WorkspaceMode
	activeTool: ToolId
	inspectorTab: 'ai' | 'layer' | 'relight' | 'refs'
	viewChannel: ViewChannel
	inspectSoloSelected: boolean
	depthColormap: DepthColormap
	normalDiagOverlay: boolean
	inspectOverlayOpacity: number
	leftPanelOpen: boolean
	rightPanelOpen: boolean
	selectedLightId: string | null
	usageLedger: UsageLedgerEntry[]
	sessionSpendUsd: number
}

export interface PackedWorkspaceV2 {
	version: typeof WORKSPACE_SNAPSHOT_VERSION
	savedAt: number
	assets: Record<string, string>
	state: PersistedWorkspaceSlice
}

export interface PackedWorkspaceV3 {
	version: typeof WORKSPACE_SNAPSHOT_V3
	savedAt: number
	blobRefs: string[]
	inlineAssets?: Record<string, string>
	state: PersistedWorkspaceSlice
}

export type PackedWorkspaceRecord = PackedWorkspaceV2 | PackedWorkspaceV3

type DataUrlMapper = (val: string | undefined) => string | undefined

function mapLayerDataUrls(layer: Layer, mapUrl: DataUrlMapper): Layer {
	const nextPatternSpec = layer.patternSpec
		? {
				...layer.patternSpec,
				tileDataUrl: mapUrl(layer.patternSpec.tileDataUrl)
			}
		: undefined
	const nextShapeSpec = layer.shapeSpec
		? {
				...layer.shapeSpec,
				patternFill: layer.shapeSpec.patternFill
					? {
							...layer.shapeSpec.patternFill,
							tileDataUrl:
								mapUrl(layer.shapeSpec.patternFill.tileDataUrl) ??
								layer.shapeSpec.patternFill.tileDataUrl
						}
					: undefined
			}
		: undefined

	const nextPixelSpec = layer.pixelSpec
		? {
				...layer.pixelSpec,
				rawSrcDataUrl: mapUrl(layer.pixelSpec.rawSrcDataUrl) ?? layer.pixelSpec.rawSrcDataUrl
			}
		: undefined

	return {
		...layer,
		srcDataUrl: mapUrl(layer.srcDataUrl),
		maskDataUrl: mapUrl(layer.maskDataUrl),
		...(nextPatternSpec ? { patternSpec: nextPatternSpec } : {}),
		...(nextShapeSpec ? { shapeSpec: nextShapeSpec } : {}),
		...(nextPixelSpec ? { pixelSpec: nextPixelSpec } : {}),
		perception: {
			...layer.perception,
			normalDataUrl: mapUrl(layer.perception.normalDataUrl),
			depthDataUrl: mapUrl(layer.perception.depthDataUrl),
			segmentationDataUrl: mapUrl(layer.perception.segmentationDataUrl),
			albedoDataUrl: mapUrl(layer.perception.albedoDataUrl),
			roughnessDataUrl: mapUrl(layer.perception.roughnessDataUrl),
			metallicDataUrl: mapUrl(layer.perception.metallicDataUrl),
			aoDataUrl: mapUrl(layer.perception.aoDataUrl),
			emissiveDataUrl: mapUrl(layer.perception.emissiveDataUrl)
		}
	}
}

function mapPartialLayerDataUrls(patch: Partial<Layer>, mapUrl: DataUrlMapper): Partial<Layer> {
	const next: Partial<Layer> = { ...patch }
	if ('srcDataUrl' in patch) next.srcDataUrl = mapUrl(patch.srcDataUrl)
	if ('maskDataUrl' in patch) next.maskDataUrl = mapUrl(patch.maskDataUrl)
	if (patch.patternSpec) {
		next.patternSpec = {
			...patch.patternSpec,
			tileDataUrl: mapUrl(patch.patternSpec.tileDataUrl)
		}
	}
	if (patch.shapeSpec) {
		next.shapeSpec = {
			...patch.shapeSpec,
			patternFill: patch.shapeSpec.patternFill
				? {
						...patch.shapeSpec.patternFill,
						tileDataUrl:
							mapUrl(patch.shapeSpec.patternFill.tileDataUrl) ??
							patch.shapeSpec.patternFill.tileDataUrl
					}
				: undefined
		}
	}
	if (patch.pixelSpec) {
		next.pixelSpec = {
			...patch.pixelSpec,
			rawSrcDataUrl: mapUrl(patch.pixelSpec.rawSrcDataUrl) ?? patch.pixelSpec.rawSrcDataUrl
		}
	}
	if (patch.perception) {
		next.perception = {
			...patch.perception,
			normalDataUrl: mapUrl(patch.perception.normalDataUrl),
			depthDataUrl: mapUrl(patch.perception.depthDataUrl),
			segmentationDataUrl: mapUrl(patch.perception.segmentationDataUrl),
			albedoDataUrl: mapUrl(patch.perception.albedoDataUrl),
			roughnessDataUrl: mapUrl(patch.perception.roughnessDataUrl),
			metallicDataUrl: mapUrl(patch.perception.metallicDataUrl),
			aoDataUrl: mapUrl(patch.perception.aoDataUrl),
			emissiveDataUrl: mapUrl(patch.perception.emissiveDataUrl)
		}
	}
	return next
}

function mapTimelineFeatureDataUrls(
	feature: ProceduralFeature,
	mapUrl: DataUrlMapper
): ProceduralFeature {
	const p = feature.payload
	let multiLayerPatches = p.multiLayerPatches
	if (multiLayerPatches) {
		const nextMulti: Record<string, Partial<Layer>> = {}
		for (const [id, patch] of Object.entries(multiLayerPatches)) {
			nextMulti[id] = mapPartialLayerDataUrls(patch, mapUrl)
		}
		multiLayerPatches = nextMulti
	}
	return {
		...feature,
		payload: {
			...p,
			...(p.addedLayers
				? { addedLayers: p.addedLayers.map((l) => mapLayerDataUrls(l, mapUrl)) }
				: {}),
			...(p.layerPatch ? { layerPatch: mapPartialLayerDataUrls(p.layerPatch, mapUrl) } : {}),
			...(multiLayerPatches ? { multiLayerPatches } : {})
		}
	}
}

function mapTimelineDataUrls(
	timeline: ProceduralTimelineState | undefined,
	mapUrl: DataUrlMapper
): ProceduralTimelineState | undefined {
	if (!timeline) return undefined
	return {
		...timeline,
		baseSnapshot: {
			...timeline.baseSnapshot,
			layers: (timeline.baseSnapshot.layers ?? []).map((l) => mapLayerDataUrls(l, mapUrl))
		},
		features: (timeline.features ?? []).map((f) => mapTimelineFeatureDataUrls(f, mapUrl))
	}
}

function mapSnapshotsDataUrls(
	snapshots: DocumentSnapshot[] | undefined,
	mapUrl: DataUrlMapper
): DocumentSnapshot[] | undefined {
	if (!snapshots || snapshots.length === 0) return snapshots
	return snapshots.map((snap) => ({
		...snap,
		...(snap.thumbDataUrl ? { thumbDataUrl: mapUrl(snap.thumbDataUrl) } : {}),
		snapshot: {
			...snap.snapshot,
			layers: (snap.snapshot.layers ?? []).map((l) => mapLayerDataUrls(l, mapUrl)),
			...(snap.snapshot.timeline
				? { timeline: mapTimelineDataUrls(snap.snapshot.timeline, mapUrl) }
				: {})
		}
	}))
}

function mapSmartSourcesDataUrls(
	smartSources: Record<string, SmartContainerSource> | undefined,
	mapUrl: DataUrlMapper
): Record<string, SmartContainerSource> | undefined {
	if (!smartSources) return undefined
	const out: Record<string, SmartContainerSource> = {}
	for (const [id, src] of Object.entries(smartSources)) {
		out[id] = {
			...src,
			layers: (src.layers ?? []).map((l) => mapLayerDataUrls(l, mapUrl))
		}
	}
	return out
}

function mapDeltaDataUrls(
	delta: DocumentHistoryDelta | undefined,
	mapUrl: DataUrlMapper
): DocumentHistoryDelta | undefined {
	if (!delta) return undefined
	let patchedLayers = delta.patchedLayers
	if (patchedLayers) {
		const nextPatched: Record<string, Partial<Layer>> = {}
		for (const [id, patch] of Object.entries(patchedLayers)) {
			nextPatched[id] = mapPartialLayerDataUrls(patch, mapUrl)
		}
		patchedLayers = nextPatched
	}
	return {
		...delta,
		addedLayers: delta.addedLayers?.map((l) => mapLayerDataUrls(l, mapUrl)),
		patchedLayers,
		...(delta.smartSources !== undefined
			? {
					smartSources:
						delta.smartSources === null ? null : mapSmartSourcesDataUrls(delta.smartSources, mapUrl)
				}
			: {}),
		...(delta.timeline !== undefined
			? { timeline: delta.timeline === null ? null : mapTimelineDataUrls(delta.timeline, mapUrl) }
			: {})
	}
}

function mapHistoryOpDataUrls(op: HistoryOp, mapUrl: DataUrlMapper): HistoryOp {
	return {
		...op,
		snapshot: op.snapshot
			? {
					...op.snapshot,
					layers: (op.snapshot.layers ?? []).map((l) => mapLayerDataUrls(l, mapUrl)),
					...(op.snapshot.smartSources
						? { smartSources: mapSmartSourcesDataUrls(op.snapshot.smartSources, mapUrl) }
						: {}),
					...(op.snapshot.timeline
						? { timeline: mapTimelineDataUrls(op.snapshot.timeline, mapUrl) }
						: {})
				}
			: undefined,
		forward: mapDeltaDataUrls(op.forward, mapUrl),
		backward: mapDeltaDataUrls(op.backward, mapUrl)
	}
}

function internDataUrl(
	val: string | undefined,
	valueToRef: Map<string, string>,
	assets: Record<string, string>
): string | undefined {
	if (!val || !val.startsWith('data:') || val.length <= 256) return val
	let ref = valueToRef.get(val)
	if (!ref) {
		ref = `${ASSET_REF_PREFIX}a${valueToRef.size}`
		valueToRef.set(val, ref)
		assets[ref] = val
	}
	return ref
}

function resolveDataUrl(
	val: string | undefined,
	assets: Record<string, string>
): string | undefined {
	if (!val) return val
	if (val.startsWith(ASSET_REF_PREFIX) || val.startsWith(BLOB_ASSET_PREFIX)) {
		return assets[val]
	}
	return val
}

function packDocumentsWithMapper(
	slice: PersistedWorkspaceSlice,
	maxHistory: number,
	mapUrl: DataUrlMapper
): StudioDocument[] {
	return slice.documents.map((rawDoc) => {
		const doc = flattenSmartEditStackForPersistence(rawDoc)
		const { history: slicedHistory, historyIndex: nextHistoryIndex } = trimHistoryWithAnchor(
			doc.history ?? [],
			doc.historyIndex ?? -1,
			maxHistory,
			snapshotFromDoc(doc)
		)

		return {
			...doc,
			layers: doc.layers.map((l) => mapLayerDataUrls(l, mapUrl)),
			...(doc.smartSources
				? { smartSources: mapSmartSourcesDataUrls(doc.smartSources, mapUrl) }
				: {}),
			references: doc.references.map((r) => ({
				...r,
				dataUrl: mapUrl(r.dataUrl) ?? r.dataUrl
			})),
			history: slicedHistory.map((op) => mapHistoryOpDataUrls(op, mapUrl)),
			historyIndex: nextHistoryIndex,
			...(doc.timeline ? { timeline: mapTimelineDataUrls(doc.timeline, mapUrl) } : {}),
			...(doc.snapshots ? { snapshots: mapSnapshotsDataUrls(doc.snapshots, mapUrl) } : {})
		}
	})
}

function normalizeUnpackedSlice(
	recState: PersistedWorkspaceSlice,
	documents: StudioDocument[],
	savedAt: number
): { state: PersistedWorkspaceSlice; savedAt: number } {
	const activeDoc = documents.find((d) => d.id === recState.activeDocId) ?? documents[0]
	const activeDocId = activeDoc.id
	const lights = activeDoc.relight?.lights ?? []
	const selectedLightId = lights.some((l) => l.id === recState.selectedLightId)
		? (recState.selectedLightId ?? null)
		: (lights[0]?.id ?? null)

	return {
		savedAt,
		state: {
			documents,
			activeDocId,
			workspaceMode: recState.workspaceMode ?? 'relight',
			activeTool: recState.activeTool ?? 'select',
			inspectorTab: recState.inspectorTab ?? 'ai',
			viewChannel: recState.viewChannel ?? 'composite',
			inspectSoloSelected: recState.inspectSoloSelected ?? true,
			depthColormap: recState.depthColormap ?? 'relief',
			normalDiagOverlay: recState.normalDiagOverlay ?? false,
			inspectOverlayOpacity:
				typeof recState.inspectOverlayOpacity === 'number' ? recState.inspectOverlayOpacity : 1,
			leftPanelOpen: recState.leftPanelOpen ?? true,
			rightPanelOpen: recState.rightPanelOpen ?? true,
			selectedLightId,
			usageLedger: Array.isArray(recState.usageLedger) ? recState.usageLedger : [],
			sessionSpendUsd: typeof recState.sessionSpendUsd === 'number' ? recState.sessionSpendUsd : 0
		}
	}
}

export function packWorkspaceSnapshot(
	slice: PersistedWorkspaceSlice,
	options: { maxHistory?: number; savedAt?: number } = {}
): PackedWorkspaceV2 {
	const maxHistory = Math.max(0, options.maxHistory ?? DEFAULT_MAX_SAVED_HISTORY)
	const savedAt = options.savedAt ?? Date.now()
	const valueToRef = new Map<string, string>()
	const assets: Record<string, string> = {}

	const documents = packDocumentsWithMapper(slice, maxHistory, (val) =>
		internDataUrl(val, valueToRef, assets)
	)

	return {
		version: WORKSPACE_SNAPSHOT_VERSION,
		savedAt,
		assets,
		state: {
			documents,
			activeDocId: slice.activeDocId,
			workspaceMode: slice.workspaceMode,
			activeTool: slice.activeTool,
			inspectorTab: slice.inspectorTab,
			viewChannel: slice.viewChannel,
			inspectSoloSelected: slice.inspectSoloSelected,
			depthColormap: slice.depthColormap,
			normalDiagOverlay: slice.normalDiagOverlay,
			inspectOverlayOpacity: slice.inspectOverlayOpacity,
			leftPanelOpen: slice.leftPanelOpen,
			rightPanelOpen: slice.rightPanelOpen,
			selectedLightId: slice.selectedLightId,
			usageLedger: slice.usageLedger.slice(0, 40),
			sessionSpendUsd: slice.sessionSpendUsd
		}
	}
}

export function unpackWorkspaceSnapshot(
	packed: unknown
): { state: PersistedWorkspaceSlice; savedAt: number } | null {
	if (!packed || typeof packed !== 'object') return null
	const rec = packed as Partial<PackedWorkspaceV2>
	if (rec.version !== WORKSPACE_SNAPSHOT_VERSION) return null
	if (!rec.state || typeof rec.state !== 'object') return null
	if (!Array.isArray(rec.state.documents) || rec.state.documents.length === 0) return null

	const assets =
		rec.assets && typeof rec.assets === 'object' ? (rec.assets as Record<string, string>) : {}

	try {
		const documents: StudioDocument[] = rec.state.documents.map((doc) => ({
			...doc,
			layers: (doc.layers ?? []).map((l) => mapLayerDataUrls(l, (v) => resolveDataUrl(v, assets))),
			...(doc.smartSources
				? {
						smartSources: mapSmartSourcesDataUrls(doc.smartSources, (v) =>
							resolveDataUrl(v, assets)
						)
					}
				: {}),
			references: (doc.references ?? []).map((r) => ({
				...r,
				dataUrl: resolveDataUrl(r.dataUrl, assets) ?? ''
			})),
			history: (doc.history ?? []).map((op) =>
				mapHistoryOpDataUrls(op, (v) => resolveDataUrl(v, assets))
			),
			...(doc.timeline
				? { timeline: mapTimelineDataUrls(doc.timeline, (v) => resolveDataUrl(v, assets)) }
				: {}),
			...(doc.snapshots
				? { snapshots: mapSnapshotsDataUrls(doc.snapshots, (v) => resolveDataUrl(v, assets)) }
				: {})
		}))

		return normalizeUnpackedSlice(
			rec.state,
			documents,
			typeof rec.savedAt === 'number' ? rec.savedAt : Date.now()
		)
	} catch {
		return null
	}
}

/**
 * Packs a workspace into v3 format by offloading large data URLs to content-addressed
 * binary blobs (OPFS-first with IndexedDB fallback). Falls back to `inlineAssets`
 * cleanly if neither OPFS nor IndexedDB is available (e.g. Node unit tests).
 */
export async function packWorkspaceToBlobs(
	slice: PersistedWorkspaceSlice,
	options: {
		maxHistory?: number
		savedAt?: number
		putAsset?: (dataUrl: string) => Promise<string>
	} = {}
): Promise<PackedWorkspaceV3> {
	const maxHistory = Math.max(0, options.maxHistory ?? DEFAULT_V3_MAX_SAVED_HISTORY)
	const savedAt = options.savedAt ?? Date.now()
	const putAssetFn = options.putAsset ?? putBinaryAsset

	// Pass 1: deduplicate unique data URLs synchronously
	const v2Temp = packWorkspaceSnapshot(slice, { maxHistory, savedAt })
	const idbRefToFinalRef: Record<string, string> = {}
	const blobRefs: string[] = []
	const inlineAssets: Record<string, string> = {}

	for (const [idbRef, dataUrl] of Object.entries(v2Temp.assets)) {
		const stored = await putAssetFn(dataUrl)
		if (isBlobAssetRef(stored)) {
			idbRefToFinalRef[idbRef] = stored
			if (!blobRefs.includes(stored)) blobRefs.push(stored)
		} else {
			idbRefToFinalRef[idbRef] = idbRef
			inlineAssets[idbRef] = dataUrl
		}
	}

	const remap: DataUrlMapper = (val) => {
		if (!val || !val.startsWith(ASSET_REF_PREFIX)) return val
		return idbRefToFinalRef[val] ?? val
	}

	const documents: StudioDocument[] = v2Temp.state.documents.map((doc) => ({
		...doc,
		layers: doc.layers.map((l) => mapLayerDataUrls(l, remap)),
		references: doc.references.map((r) => ({
			...r,
			dataUrl: remap(r.dataUrl) ?? r.dataUrl
		})),
		history: doc.history.map((op) => mapHistoryOpDataUrls(op, remap)),
		...(doc.timeline ? { timeline: mapTimelineDataUrls(doc.timeline, remap) } : {}),
		...(doc.snapshots ? { snapshots: mapSnapshotsDataUrls(doc.snapshots, remap) } : {})
	}))

	return {
		version: WORKSPACE_SNAPSHOT_V3,
		savedAt,
		blobRefs,
		...(Object.keys(inlineAssets).length > 0 ? { inlineAssets } : {}),
		state: {
			...v2Temp.state,
			documents
		}
	}
}

/**
 * Hydrates either a v3 binary-blob workspace or a legacy v2 base64 workspace.
 */
export async function unpackWorkspaceFromBlobs(
	packed: unknown,
	options: { getAsset?: (ref: string) => Promise<string | undefined> } = {}
): Promise<{ state: PersistedWorkspaceSlice; savedAt: number; migratedFromV2?: boolean } | null> {
	if (!packed || typeof packed !== 'object') return null
	const raw = packed as { version?: number }

	if (raw.version === WORKSPACE_SNAPSHOT_VERSION) {
		const legacy = unpackWorkspaceSnapshot(packed)
		return legacy ? { ...legacy, migratedFromV2: true } : null
	}
	if (raw.version !== WORKSPACE_SNAPSHOT_V3) return null
	const rec = packed as Partial<PackedWorkspaceV3>
	if (!rec.state || typeof rec.state !== 'object') return null
	if (!Array.isArray(rec.state.documents) || rec.state.documents.length === 0) return null

	const getAssetFn = options.getAsset ?? getBinaryAssetAsDataUrl
	const resolvedAssets: Record<string, string> = {
		...(rec.inlineAssets && typeof rec.inlineAssets === 'object' ? rec.inlineAssets : {})
	}

	// Collect all referenced blob keys
	const blobRefs = new Set<string>(Array.isArray(rec.blobRefs) ? rec.blobRefs : [])
	const collectRef: DataUrlMapper = (val) => {
		if (isBlobAssetRef(val)) blobRefs.add(val)
		return val
	}
	for (const doc of rec.state.documents) {
		for (const l of doc.layers ?? []) mapLayerDataUrls(l, collectRef)
		if (doc.smartSources) mapSmartSourcesDataUrls(doc.smartSources, collectRef)
		for (const r of doc.references ?? []) collectRef(r.dataUrl)
		for (const op of doc.history ?? []) mapHistoryOpDataUrls(op, collectRef)
		if (doc.timeline) mapTimelineDataUrls(doc.timeline, collectRef)
		if (doc.snapshots) mapSnapshotsDataUrls(doc.snapshots, collectRef)
	}

	// Resolve binary blobs in parallel
	await Promise.all(
		Array.from(blobRefs).map(async (ref) => {
			const dataUrl = await getAssetFn(ref)
			if (dataUrl) resolvedAssets[ref] = dataUrl
		})
	)

	try {
		const documents: StudioDocument[] = rec.state.documents.map((doc) => ({
			...doc,
			layers: (doc.layers ?? []).map((l) =>
				mapLayerDataUrls(l, (v) => resolveDataUrl(v, resolvedAssets))
			),
			...(doc.smartSources
				? {
						smartSources: mapSmartSourcesDataUrls(doc.smartSources, (v) =>
							resolveDataUrl(v, resolvedAssets)
						)
					}
				: {}),
			references: (doc.references ?? []).map((r) => ({
				...r,
				dataUrl: resolveDataUrl(r.dataUrl, resolvedAssets) ?? ''
			})),
			history: (doc.history ?? []).map((op) =>
				mapHistoryOpDataUrls(op, (v) => resolveDataUrl(v, resolvedAssets))
			),
			...(doc.timeline
				? { timeline: mapTimelineDataUrls(doc.timeline, (v) => resolveDataUrl(v, resolvedAssets)) }
				: {}),
			...(doc.snapshots
				? {
						snapshots: mapSnapshotsDataUrls(doc.snapshots, (v) => resolveDataUrl(v, resolvedAssets))
					}
				: {})
		}))

		return normalizeUnpackedSlice(
			rec.state,
			documents,
			typeof rec.savedAt === 'number' ? rec.savedAt : Date.now()
		)
	} catch {
		return null
	}
}

export function slicesShallowEqual(
	a: PersistedWorkspaceSlice | null,
	b: PersistedWorkspaceSlice
): boolean {
	if (!a) return false
	return (
		a.documents === b.documents &&
		a.activeDocId === b.activeDocId &&
		a.workspaceMode === b.workspaceMode &&
		a.activeTool === b.activeTool &&
		a.inspectorTab === b.inspectorTab &&
		a.viewChannel === b.viewChannel &&
		a.inspectSoloSelected === b.inspectSoloSelected &&
		a.depthColormap === b.depthColormap &&
		a.normalDiagOverlay === b.normalDiagOverlay &&
		a.inspectOverlayOpacity === b.inspectOverlayOpacity &&
		a.leftPanelOpen === b.leftPanelOpen &&
		a.rightPanelOpen === b.rightPanelOpen &&
		a.selectedLightId === b.selectedLightId &&
		a.usageLedger === b.usageLedger &&
		a.sessionSpendUsd === b.sessionSpendUsd
	)
}
