// Local Workspace Persistence & Deduplicated Snapshot Packing
// -----------------------------------------------------------
// Description: Packs multi-document Studio state for IndexedDB without duplicating
// base64 data URLs across undo history snapshots, and never persists API keys.

import type {
	DepthColormap,
	Layer,
	StudioDocument,
	ToolId,
	UsageLedgerEntry,
	ViewChannel,
	WorkspaceMode
} from './types'

export const WORKSPACE_SNAPSHOT_VERSION = 2
export const ASSET_REF_PREFIX = '__idb_asset__:'
export const DEFAULT_MAX_SAVED_HISTORY = 8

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
	if (!val || !val.startsWith(ASSET_REF_PREFIX)) return val
	return assets[val]
}

function packLayerAssets(
	layer: Layer,
	valueToRef: Map<string, string>,
	assets: Record<string, string>
): Layer {
	return {
		...layer,
		srcDataUrl: internDataUrl(layer.srcDataUrl, valueToRef, assets),
		maskDataUrl: internDataUrl(layer.maskDataUrl, valueToRef, assets),
		perception: {
			...layer.perception,
			normalDataUrl: internDataUrl(layer.perception.normalDataUrl, valueToRef, assets),
			depthDataUrl: internDataUrl(layer.perception.depthDataUrl, valueToRef, assets),
			segmentationDataUrl: internDataUrl(layer.perception.segmentationDataUrl, valueToRef, assets),
			albedoDataUrl: internDataUrl(layer.perception.albedoDataUrl, valueToRef, assets),
			roughnessDataUrl: internDataUrl(layer.perception.roughnessDataUrl, valueToRef, assets),
			metallicDataUrl: internDataUrl(layer.perception.metallicDataUrl, valueToRef, assets),
			aoDataUrl: internDataUrl(layer.perception.aoDataUrl, valueToRef, assets),
			emissiveDataUrl: internDataUrl(layer.perception.emissiveDataUrl, valueToRef, assets)
		}
	}
}

function unpackLayerAssets(layer: Layer, assets: Record<string, string>): Layer {
	return {
		...layer,
		srcDataUrl: resolveDataUrl(layer.srcDataUrl, assets),
		maskDataUrl: resolveDataUrl(layer.maskDataUrl, assets),
		perception: {
			...layer.perception,
			normalDataUrl: resolveDataUrl(layer.perception.normalDataUrl, assets),
			depthDataUrl: resolveDataUrl(layer.perception.depthDataUrl, assets),
			segmentationDataUrl: resolveDataUrl(layer.perception.segmentationDataUrl, assets),
			albedoDataUrl: resolveDataUrl(layer.perception.albedoDataUrl, assets),
			roughnessDataUrl: resolveDataUrl(layer.perception.roughnessDataUrl, assets),
			metallicDataUrl: resolveDataUrl(layer.perception.metallicDataUrl, assets),
			aoDataUrl: resolveDataUrl(layer.perception.aoDataUrl, assets),
			emissiveDataUrl: resolveDataUrl(layer.perception.emissiveDataUrl, assets)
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

	const documents = slice.documents.map((doc) => {
		const origHistory = doc.history ?? []
		let start = 0
		let slicedHistory = origHistory
		if (maxHistory === 0) {
			slicedHistory = []
		} else if (origHistory.length > maxHistory) {
			start = Math.max(
				0,
				Math.min(origHistory.length - maxHistory, doc.historyIndex - maxHistory + 1)
			)
			slicedHistory = origHistory.slice(start, start + maxHistory)
		}
		const nextHistoryIndex =
			slicedHistory.length === 0
				? -1
				: Math.max(0, Math.min(slicedHistory.length - 1, doc.historyIndex - start))

		return {
			...doc,
			layers: doc.layers.map((l) => packLayerAssets(l, valueToRef, assets)),
			references: doc.references.map((r) => ({
				...r,
				dataUrl: internDataUrl(r.dataUrl, valueToRef, assets) ?? r.dataUrl
			})),
			history: slicedHistory.map((op) => ({
				...op,
				snapshot: {
					...op.snapshot,
					layers: op.snapshot.layers.map((l) => packLayerAssets(l, valueToRef, assets))
				}
			})),
			historyIndex: nextHistoryIndex
		}
	})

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
			layers: (doc.layers ?? []).map((l) => unpackLayerAssets(l, assets)),
			references: (doc.references ?? []).map((r) => ({
				...r,
				dataUrl: resolveDataUrl(r.dataUrl, assets) ?? ''
			})),
			history: (doc.history ?? []).map((op) => ({
				...op,
				snapshot: {
					...op.snapshot,
					layers: (op.snapshot?.layers ?? []).map((l) => unpackLayerAssets(l, assets))
				}
			}))
		}))

		const activeDoc = documents.find((d) => d.id === rec.state!.activeDocId) ?? documents[0]
		const activeDocId = activeDoc.id
		const lights = activeDoc.relight?.lights ?? []
		const selectedLightId = lights.some((l) => l.id === rec.state!.selectedLightId)
			? (rec.state!.selectedLightId ?? null)
			: (lights[0]?.id ?? null)

		return {
			savedAt: typeof rec.savedAt === 'number' ? rec.savedAt : Date.now(),
			state: {
				documents,
				activeDocId,
				workspaceMode: rec.state.workspaceMode ?? 'relight',
				activeTool: rec.state.activeTool ?? 'select',
				inspectorTab: rec.state.inspectorTab ?? 'ai',
				viewChannel: rec.state.viewChannel ?? 'composite',
				inspectSoloSelected: rec.state.inspectSoloSelected ?? true,
				depthColormap: rec.state.depthColormap ?? 'relief',
				normalDiagOverlay: rec.state.normalDiagOverlay ?? false,
				inspectOverlayOpacity:
					typeof rec.state.inspectOverlayOpacity === 'number' ? rec.state.inspectOverlayOpacity : 1,
				leftPanelOpen: rec.state.leftPanelOpen ?? true,
				rightPanelOpen: rec.state.rightPanelOpen ?? true,
				selectedLightId,
				usageLedger: Array.isArray(rec.state.usageLedger) ? rec.state.usageLedger : [],
				sessionSpendUsd:
					typeof rec.state.sessionSpendUsd === 'number' ? rec.state.sessionSpendUsd : 0
			}
		}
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
