// Sparse Structural-Sharing Delta History Engine
// ----------------------------------------------
// Description: Computes and materializes compact forward/backward document deltas
// so undo/redo scales to 80+ steps on 4K multi-layer files without cloning large
// untouched raster/map strings on every commit.

import { computeHistoryCoalesceKey } from './historyCoalesce'
import { makeId } from './id'
import type {
	DocumentContentSnapshot,
	DocumentHistoryDelta,
	DocumentSnapshot,
	HistoryOp,
	HistoryOpKind,
	Layer,
	ProceduralFeatureKind,
	StudioDocument
} from './types'

const LARGE_STRING_FIELDS = new Set<keyof Layer>(['srcDataUrl', 'maskDataUrl', 'svgMarkup'])

function deepEqualSmall(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) return true
	if (typeof a !== typeof b || a === null || b === null) return false
	if (typeof a !== 'object') return false
	if (Array.isArray(a) || Array.isArray(b)) {
		if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
		for (let i = 0; i < a.length; i++) {
			if (!deepEqualSmall(a[i], b[i])) return false
		}
		return true
	}
	const objA = a as Record<string, unknown>
	const objB = b as Record<string, unknown>
	const keysA = Object.keys(objA)
	const keysB = Object.keys(objB)
	if (keysA.length !== keysB.length) return false
	for (let i = 0; i < keysA.length; i++) {
		const k = keysA[i]
		if (!(k in objB) || !deepEqualSmall(objA[k], objB[k])) return false
	}
	return true
}

function cloneSmall<T>(val: T): T {
	if (val === null || typeof val !== 'object') return val
	return structuredClone(val)
}

function shallowCloneLayer(layer: Layer): Layer {
	return { ...layer }
}

/**
 * Extracts a lightweight structural-sharing snapshot from a StudioDocument.
 * Layer objects (and their multi-MB base64 strings) are shared by reference
 * because ImageLab updates layers immutably.
 */
export function snapshotFromDoc(doc: StudioDocument): DocumentContentSnapshot {
	return {
		width: doc.width,
		height: doc.height,
		dpi: doc.dpi,
		aspectRatio: doc.aspectRatio,
		backgroundColor: doc.backgroundColor,
		layers: doc.layers.slice(),
		groups: doc.groups ? cloneSmall(doc.groups) : undefined,
		...(doc.smartSources ? { smartSources: doc.smartSources } : {}),
		guides: doc.guides ? cloneSmall(doc.guides) : undefined,
		artboards: doc.artboards ? cloneSmall(doc.artboards) : undefined,
		activeArtboardId: doc.activeArtboardId,
		printSettings: doc.printSettings ? cloneSmall(doc.printSettings) : undefined,
		masterPages: doc.masterPages ? cloneSmall(doc.masterPages) : undefined,
		stories: doc.stories ? cloneSmall(doc.stories) : undefined,
		paragraphStyles: doc.paragraphStyles ? cloneSmall(doc.paragraphStyles) : undefined,
		characterStyles: doc.characterStyles ? cloneSmall(doc.characterStyles) : undefined,
		dataMerge: doc.dataMerge ? cloneSmall(doc.dataMerge) : undefined,
		vectorSymbols: doc.vectorSymbols ? cloneSmall(doc.vectorSymbols) : undefined,
		perspectiveGrid: doc.perspectiveGrid ? cloneSmall(doc.perspectiveGrid) : undefined,
		postFx: doc.postFx ? { ...doc.postFx } : undefined,
		domainProfile: doc.domainProfile,
		styleBible: doc.styleBible ? cloneSmall(doc.styleBible) : undefined,
		pixelArtMode: doc.pixelArtMode,
		selectedLayerId: doc.selectedLayerId,
		relight: cloneSmall(doc.relight),
		depthFx: cloneSmall(doc.depthFx),
		...(doc.timeline ? { timeline: doc.timeline } : {})
	}
}

function diffLayer(from: Layer, to: Layer): { patch?: Partial<Layer>; unset?: string[] } {
	if (from === to) return {}
	const patch: Record<string, unknown> = {}
	const unset: string[] = []
	let hasPatch = false

	const fromRec = from as unknown as Record<string, unknown>
	const toRec = to as unknown as Record<string, unknown>
	const keys = new Set<string>([...Object.keys(fromRec), ...Object.keys(toRec)])

	for (const key of keys) {
		const prevVal = fromRec[key]
		const nextVal = toRec[key]
		if (Object.is(prevVal, nextVal)) continue

		if (nextVal === undefined) {
			if (prevVal !== undefined) unset.push(key)
			continue
		}

		if (LARGE_STRING_FIELDS.has(key as keyof Layer)) {
			patch[key] = nextVal
			hasPatch = true
			continue
		}

		if (typeof prevVal === 'object' && typeof nextVal === 'object' && prevVal && nextVal) {
			if (deepEqualSmall(prevVal, nextVal)) continue
			// Share large strings inside perception/patternSpec/shapeSpec/pixelSpec by shallow-cloning
			patch[key] =
				key === 'perception' || key === 'patternSpec' || key === 'shapeSpec' || key === 'pixelSpec'
					? { ...(nextVal as Record<string, unknown>) }
					: cloneSmall(nextVal)
			hasPatch = true
		} else {
			patch[key] = nextVal
			hasPatch = true
		}
	}

	return {
		patch: hasPatch ? (patch as Partial<Layer>) : undefined,
		unset: unset.length > 0 ? unset : undefined
	}
}

export function computeHistoryDelta(
	from: DocumentContentSnapshot,
	to: DocumentContentSnapshot
): DocumentHistoryDelta {
	const delta: DocumentHistoryDelta = {}

	if (from.width !== to.width) delta.width = to.width
	if (from.height !== to.height) delta.height = to.height
	if (from.dpi !== to.dpi) delta.dpi = to.dpi ?? null
	if (from.aspectRatio !== to.aspectRatio) delta.aspectRatio = to.aspectRatio
	if (from.backgroundColor !== to.backgroundColor) delta.backgroundColor = to.backgroundColor
	if (from.selectedLayerId !== to.selectedLayerId) delta.selectedLayerId = to.selectedLayerId

	if (!deepEqualSmall(from.groups, to.groups)) {
		delta.groups = to.groups ? cloneSmall(to.groups) : null
	}
	if (from.smartSources !== to.smartSources) {
		delta.smartSources = to.smartSources ? { ...to.smartSources } : null
	}
	if (!deepEqualSmall(from.guides, to.guides)) {
		delta.guides = to.guides ? cloneSmall(to.guides) : null
	}
	if (!deepEqualSmall(from.artboards, to.artboards)) {
		delta.artboards = to.artboards ? cloneSmall(to.artboards) : null
	}
	if (from.activeArtboardId !== to.activeArtboardId) {
		delta.activeArtboardId = to.activeArtboardId ?? null
	}
	if (!deepEqualSmall(from.printSettings, to.printSettings)) {
		delta.printSettings = to.printSettings ? cloneSmall(to.printSettings) : null
	}
	if (!deepEqualSmall(from.masterPages, to.masterPages)) {
		delta.masterPages = to.masterPages ? cloneSmall(to.masterPages) : null
	}
	if (!deepEqualSmall(from.stories, to.stories)) {
		delta.stories = to.stories ? cloneSmall(to.stories) : null
	}
	if (!deepEqualSmall(from.paragraphStyles, to.paragraphStyles)) {
		delta.paragraphStyles = to.paragraphStyles ? cloneSmall(to.paragraphStyles) : null
	}
	if (!deepEqualSmall(from.characterStyles, to.characterStyles)) {
		delta.characterStyles = to.characterStyles ? cloneSmall(to.characterStyles) : null
	}
	if (!deepEqualSmall(from.dataMerge, to.dataMerge)) {
		delta.dataMerge = to.dataMerge ? cloneSmall(to.dataMerge) : null
	}
	if (!deepEqualSmall(from.vectorSymbols, to.vectorSymbols)) {
		delta.vectorSymbols = to.vectorSymbols ? cloneSmall(to.vectorSymbols) : null
	}
	if (!deepEqualSmall(from.perspectiveGrid, to.perspectiveGrid)) {
		delta.perspectiveGrid = to.perspectiveGrid ? cloneSmall(to.perspectiveGrid) : null
	}
	if (!deepEqualSmall(from.postFx, to.postFx)) {
		delta.postFx = to.postFx ? { ...to.postFx } : null
	}
	if (from.domainProfile !== to.domainProfile) {
		delta.domainProfile = to.domainProfile ?? null
	}
	if (!deepEqualSmall(from.styleBible, to.styleBible)) {
		delta.styleBible = to.styleBible ? cloneSmall(to.styleBible) : null
	}
	if (from.pixelArtMode !== to.pixelArtMode) {
		delta.pixelArtMode = typeof to.pixelArtMode === 'boolean' ? to.pixelArtMode : null
	}
	if (!deepEqualSmall(from.relight, to.relight)) {
		delta.relight = cloneSmall(to.relight)
	}
	if (!deepEqualSmall(from.depthFx, to.depthFx)) {
		delta.depthFx = cloneSmall(to.depthFx)
	}
	if (from.timeline !== to.timeline) {
		delta.timeline = to.timeline ?? null
	}

	const fromMap = new Map<string, Layer>()
	for (const l of from.layers) fromMap.set(l.id, l)
	const toMap = new Map<string, Layer>()
	for (const l of to.layers) toMap.set(l.id, l)

	const addedLayers: Layer[] = []
	const removedLayerIds: string[] = []
	const patchedLayers: Record<string, Partial<Layer>> = {}
	const unsetLayerFields: Record<string, string[]> = {}
	let hasPatched = false
	let hasUnset = false

	for (const l of from.layers) {
		if (!toMap.has(l.id)) removedLayerIds.push(l.id)
	}

	for (const toLayer of to.layers) {
		const prevLayer = fromMap.get(toLayer.id)
		if (!prevLayer) {
			addedLayers.push(shallowCloneLayer(toLayer))
		} else {
			const { patch, unset } = diffLayer(prevLayer, toLayer)
			if (patch) {
				patchedLayers[toLayer.id] = patch
				hasPatched = true
			}
			if (unset) {
				unsetLayerFields[toLayer.id] = unset
				hasUnset = true
			}
		}
	}

	const orderChanged =
		from.layers.length !== to.layers.length ||
		from.layers.some((l, idx) => to.layers[idx]?.id !== l.id)
	if (orderChanged) {
		delta.layerOrder = to.layers.map((l) => l.id)
	}
	if (addedLayers.length > 0) delta.addedLayers = addedLayers
	if (removedLayerIds.length > 0) delta.removedLayerIds = removedLayerIds
	if (hasPatched) delta.patchedLayers = patchedLayers
	if (hasUnset) delta.unsetLayerFields = unsetLayerFields

	return delta
}

export function applyHistoryDelta(
	base: DocumentContentSnapshot,
	delta: DocumentHistoryDelta
): DocumentContentSnapshot {
	const removedSet = delta.removedLayerIds ? new Set(delta.removedLayerIds) : null
	const byId = new Map<string, Layer>()

	for (const layer of base.layers) {
		if (removedSet?.has(layer.id)) continue
		const patch = delta.patchedLayers?.[layer.id]
		const unset = delta.unsetLayerFields?.[layer.id]
		if (patch || unset) {
			const merged: Record<string, unknown> = { ...layer, ...(patch ?? {}) }
			if (unset) {
				for (const key of unset) {
					delete merged[key]
				}
			}
			byId.set(layer.id, merged as unknown as Layer)
		} else {
			byId.set(layer.id, layer)
		}
	}

	if (delta.addedLayers) {
		for (const added of delta.addedLayers) {
			byId.set(added.id, shallowCloneLayer(added))
		}
	}

	let nextLayers: Layer[]
	if (delta.layerOrder) {
		nextLayers = []
		for (const id of delta.layerOrder) {
			const found = byId.get(id)
			if (found) nextLayers.push(found)
		}
	} else {
		nextLayers = base.layers.filter((l) => !removedSet?.has(l.id)).map((l) => byId.get(l.id) ?? l)
		if (delta.addedLayers) {
			for (const added of delta.addedLayers) {
				if (!nextLayers.some((l) => l.id === added.id)) {
					nextLayers.push(byId.get(added.id) ?? added)
				}
			}
		}
	}

	const nextGroups =
		delta.groups === undefined
			? base.groups
			: delta.groups === null
				? undefined
				: cloneSmall(delta.groups)

	const nextSmartSources =
		delta.smartSources === undefined
			? base.smartSources
			: delta.smartSources === null
				? undefined
				: { ...delta.smartSources }

	const nextGuides =
		delta.guides === undefined
			? base.guides
			: delta.guides === null
				? undefined
				: cloneSmall(delta.guides)

	const nextArtboards =
		delta.artboards === undefined
			? base.artboards
			: delta.artboards === null
				? undefined
				: cloneSmall(delta.artboards)

	const nextActiveArtboardId =
		delta.activeArtboardId === undefined ? base.activeArtboardId : delta.activeArtboardId

	const nextPrintSettings =
		delta.printSettings === undefined
			? base.printSettings
			: delta.printSettings === null
				? undefined
				: cloneSmall(delta.printSettings)

	const nextMasterPages =
		delta.masterPages === undefined
			? base.masterPages
			: delta.masterPages === null
				? undefined
				: cloneSmall(delta.masterPages)

	const nextStories =
		delta.stories === undefined
			? base.stories
			: delta.stories === null
				? undefined
				: cloneSmall(delta.stories)

	const nextParagraphStyles =
		delta.paragraphStyles === undefined
			? base.paragraphStyles
			: delta.paragraphStyles === null
				? undefined
				: cloneSmall(delta.paragraphStyles)

	const nextCharacterStyles =
		delta.characterStyles === undefined
			? base.characterStyles
			: delta.characterStyles === null
				? undefined
				: cloneSmall(delta.characterStyles)

	const nextDataMerge =
		delta.dataMerge === undefined
			? base.dataMerge
			: delta.dataMerge === null
				? undefined
				: cloneSmall(delta.dataMerge)

	const nextVectorSymbols =
		delta.vectorSymbols === undefined
			? base.vectorSymbols
			: delta.vectorSymbols === null
				? undefined
				: cloneSmall(delta.vectorSymbols)

	const nextPerspectiveGrid =
		delta.perspectiveGrid === undefined
			? base.perspectiveGrid
			: delta.perspectiveGrid === null
				? undefined
				: cloneSmall(delta.perspectiveGrid)

	const nextDpi = delta.dpi === undefined ? base.dpi : delta.dpi === null ? undefined : delta.dpi

	const nextPostFx =
		delta.postFx === undefined
			? base.postFx
			: delta.postFx === null
				? undefined
				: { ...delta.postFx }

	const nextDomainProfile =
		delta.domainProfile === undefined
			? base.domainProfile
			: delta.domainProfile === null
				? undefined
				: delta.domainProfile

	const nextStyleBible =
		delta.styleBible === undefined
			? base.styleBible
			: delta.styleBible === null
				? undefined
				: cloneSmall(delta.styleBible)

	const nextPixelArtMode =
		delta.pixelArtMode === undefined
			? base.pixelArtMode
			: delta.pixelArtMode === null
				? undefined
				: delta.pixelArtMode

	const nextTimeline =
		delta.timeline === undefined
			? base.timeline
			: delta.timeline === null
				? undefined
				: delta.timeline

	return {
		width: delta.width !== undefined ? delta.width : base.width,
		height: delta.height !== undefined ? delta.height : base.height,
		dpi: nextDpi,
		aspectRatio: delta.aspectRatio !== undefined ? delta.aspectRatio : base.aspectRatio,
		backgroundColor:
			delta.backgroundColor !== undefined ? delta.backgroundColor : base.backgroundColor,
		selectedLayerId:
			delta.selectedLayerId !== undefined ? delta.selectedLayerId : base.selectedLayerId,
		groups: nextGroups,
		...(nextSmartSources ? { smartSources: nextSmartSources } : {}),
		guides: nextGuides,
		...(nextArtboards ? { artboards: nextArtboards } : {}),
		...(nextActiveArtboardId !== undefined ? { activeArtboardId: nextActiveArtboardId } : {}),
		...(nextPrintSettings ? { printSettings: nextPrintSettings } : {}),
		...(nextMasterPages ? { masterPages: nextMasterPages } : {}),
		...(nextStories ? { stories: nextStories } : {}),
		...(nextParagraphStyles ? { paragraphStyles: nextParagraphStyles } : {}),
		...(nextCharacterStyles ? { characterStyles: nextCharacterStyles } : {}),
		...(nextDataMerge ? { dataMerge: nextDataMerge } : {}),
		...(nextVectorSymbols ? { vectorSymbols: nextVectorSymbols } : {}),
		...(nextPerspectiveGrid ? { perspectiveGrid: nextPerspectiveGrid } : {}),
		postFx: nextPostFx,
		domainProfile: nextDomainProfile,
		styleBible: nextStyleBible,
		pixelArtMode: nextPixelArtMode,
		relight: delta.relight !== undefined ? cloneSmall(delta.relight) : base.relight,
		depthFx: delta.depthFx !== undefined ? cloneSmall(delta.depthFx) : base.depthFx,
		...(nextTimeline ? { timeline: nextTimeline } : {}),
		layers: nextLayers
	}
}

/**
 * Materializes the exact DocumentContentSnapshot at `toIndex` by walking forward
 * or backward deltas from `fromIndex` (or directly reading legacy `.snapshot`).
 */
export function materializeHistoryState(
	history: HistoryOp[],
	fromIndex: number,
	toIndex: number,
	currentSnapshot: DocumentContentSnapshot
): DocumentContentSnapshot {
	if (history.length === 0) return currentSnapshot
	const target = Math.max(0, Math.min(history.length - 1, toIndex))
	const targetOp = history[target]
	if (targetOp?.snapshot) return targetOp.snapshot

	if (fromIndex === target && fromIndex >= 0 && fromIndex < history.length) {
		return currentSnapshot
	}

	// Fast path: walk directly from current live snapshot
	if (fromIndex >= 0 && fromIndex < history.length) {
		if (target > fromIndex) {
			let cur = currentSnapshot
			let ok = true
			for (let i = fromIndex + 1; i <= target; i++) {
				const op = history[i]
				if (op.snapshot) {
					cur = op.snapshot
				} else if (op.forward) {
					cur = applyHistoryDelta(cur, op.forward)
				} else {
					ok = false
					break
				}
			}
			if (ok) return cur
		} else if (target < fromIndex) {
			let cur = currentSnapshot
			let ok = true
			for (let i = fromIndex; i > target; i--) {
				const op = history[i]
				if (history[i - 1]?.snapshot) {
					cur = history[i - 1].snapshot!
				} else if (op.backward) {
					cur = applyHistoryDelta(cur, op.backward)
				} else {
					ok = false
					break
				}
			}
			if (ok) return cur
		}
	}

	// Fallback: walk forward from nearest preceding anchor snapshot
	let anchorIdx = -1
	for (let i = target; i >= 0; i--) {
		if (history[i]?.snapshot) {
			anchorIdx = i
			break
		}
	}
	if (anchorIdx < 0) return currentSnapshot

	let cur = history[anchorIdx].snapshot!
	for (let i = anchorIdx + 1; i <= target; i++) {
		const op = history[i]
		if (op.snapshot) {
			cur = op.snapshot
		} else if (op.forward) {
			cur = applyHistoryDelta(cur, op.forward)
		}
	}
	return cur
}

export function getHistoryStateAt(
	doc: StudioDocument,
	targetIndex: number
): DocumentContentSnapshot {
	const current = snapshotFromDoc(doc)
	const effectiveFrom = doc.timeline?.ephemeralRollback ? -1 : doc.historyIndex
	return materializeHistoryState(doc.history, effectiveFrom, targetIndex, current)
}

export function createDocumentSnapshot(
	snap: DocumentContentSnapshot,
	name: string,
	thumbDataUrl?: string,
	isInitial = false
): DocumentSnapshot {
	return {
		id: makeId('snap'),
		name: name.trim() || 'Snapshot',
		createdAt: new Date().toISOString(),
		snapshot: {
			...snap,
			layers: snap.layers.map(shallowCloneLayer),
			relight: cloneSmall(snap.relight),
			depthFx: cloneSmall(snap.depthFx)
		},
		...(thumbDataUrl ? { thumbDataUrl } : {}),
		...(isInitial ? { isInitial: true } : {})
	}
}

export function ensureInitialSnapshot(
	existing: DocumentSnapshot[] | undefined,
	initialSnap: DocumentContentSnapshot
): DocumentSnapshot[] {
	if (existing && existing.length > 0) return existing
	return [createDocumentSnapshot(initialSnap, 'Initial State', undefined, true)]
}

/**
 * Slices a history array to at most `maxHistory` entries centered around `historyIndex`
 * while guaranteeing `sliced[0]` always holds a full anchor `.snapshot` so every
 * subsequent delta op remains 100% replayable.
 */
export function trimHistoryWithAnchor(
	history: HistoryOp[],
	historyIndex: number,
	maxHistory: number,
	currentSnapshot: DocumentContentSnapshot
): { history: HistoryOp[]; historyIndex: number } {
	if (maxHistory <= 0 || history.length === 0) {
		return { history: [], historyIndex: -1 }
	}
	if (history.length <= maxHistory) {
		const first = history[0]
		if (first && !first.snapshot) {
			const anchor = materializeHistoryState(history, historyIndex, 0, currentSnapshot)
			const next = history.slice()
			next[0] = { ...first, snapshot: anchor, forward: undefined, backward: undefined }
			return { history: next, historyIndex }
		}
		return { history, historyIndex }
	}

	const start = Math.max(0, Math.min(history.length - maxHistory, historyIndex - maxHistory + 1))
	const sliced = history.slice(start, start + maxHistory)
	const nextIndex = Math.max(0, Math.min(sliced.length - 1, historyIndex - start))

	if (sliced.length > 0 && !sliced[0].snapshot) {
		const anchorSnap = materializeHistoryState(history, historyIndex, start, currentSnapshot)
		sliced[0] = {
			...sliced[0],
			snapshot: anchorSnap,
			forward: undefined,
			backward: undefined
		}
	}

	return { history: sliced, historyIndex: nextIndex }
}

export interface CommitDeltaHistoryMeta {
	id: string
	label: string
	kind: HistoryOpKind
	timestamp: string
	costUsd?: number
	targetName?: string
	detail?: string
	featureId?: string
	featureKind?: ProceduralFeatureKind
}

/**
 * Returns true if `delta` contains at least one real document or layer content change
 * (ignoring selection-only or timeline-wrapper-only mutations so no-op blurs never create ghosts).
 */
export function isMeaningfulHistoryDelta(delta: DocumentHistoryDelta): boolean {
	return Boolean(
		delta.width !== undefined ||
		delta.height !== undefined ||
		delta.dpi !== undefined ||
		delta.aspectRatio !== undefined ||
		delta.backgroundColor !== undefined ||
		delta.groups !== undefined ||
		delta.smartSources !== undefined ||
		delta.guides !== undefined ||
		delta.postFx !== undefined ||
		delta.domainProfile !== undefined ||
		delta.styleBible !== undefined ||
		delta.pixelArtMode !== undefined ||
		delta.relight !== undefined ||
		delta.depthFx !== undefined ||
		delta.layerOrder !== undefined ||
		(delta.addedLayers && delta.addedLayers.length > 0) ||
		(delta.removedLayerIds && delta.removedLayerIds.length > 0) ||
		(delta.patchedLayers && Object.keys(delta.patchedLayers).length > 0) ||
		(delta.unsetLayerFields && Object.keys(delta.unsetLayerFields).length > 0)
	)
}

/** Extracts a concise target layer name and delta readout for scannable History & Timeline rows. */
export function summarizeHistoryTransition(
	prevSnap: DocumentContentSnapshot,
	nextSnap: DocumentContentSnapshot,
	delta?: DocumentHistoryDelta
): { targetName?: string; detail?: string } {
	const d = delta ?? computeHistoryDelta(prevSnap, nextSnap)
	if (d.width !== undefined || d.height !== undefined) {
		return { detail: `${nextSnap.width}×${nextSnap.height}` }
	}
	if (d.addedLayers && d.addedLayers.length > 0) {
		if (d.addedLayers.length === 1) {
			return { targetName: d.addedLayers[0]!.name }
		}
		return { detail: `${d.addedLayers.length} layers` }
	}
	if (d.removedLayerIds && d.removedLayerIds.length > 0) {
		if (d.removedLayerIds.length === 1) {
			const removed = prevSnap.layers.find((l) => l.id === d.removedLayerIds![0])
			return { targetName: removed?.name }
		}
		return { detail: `${d.removedLayerIds.length} layers` }
	}

	const patchedIds = d.patchedLayers ? Object.keys(d.patchedLayers) : []
	if (patchedIds.length === 1) {
		const id = patchedIds[0]!
		const prevL = prevSnap.layers.find((l) => l.id === id)
		const nextL = nextSnap.layers.find((l) => l.id === id)
		const patch = d.patchedLayers![id]!
		const targetName = nextL?.name ?? prevL?.name
		if (nextL) {
			if (
				patch.width !== undefined ||
				patch.height !== undefined ||
				patch.scaleX !== undefined ||
				patch.scaleY !== undefined
			) {
				const effW = Math.round(nextL.width * Math.abs(nextL.scaleX || 1))
				const effH = Math.round(nextL.height * Math.abs(nextL.scaleY || 1))
				return { targetName, detail: `${effW}×${effH}` }
			}
			if (patch.rotation !== undefined) {
				return { targetName, detail: `${Math.round(nextL.rotation)}°` }
			}
			if (patch.x !== undefined || patch.y !== undefined) {
				return { targetName, detail: `${Math.round(nextL.x)}, ${Math.round(nextL.y)}` }
			}
			if (patch.opacity !== undefined) {
				return { targetName, detail: `${Math.round(nextL.opacity * 100)}%` }
			}
			if (patch.blendMode !== undefined) {
				return { targetName, detail: nextL.blendMode }
			}
			if (patch.visible !== undefined) {
				return { targetName, detail: nextL.visible ? 'Shown' : 'Hidden' }
			}
		}
		return { targetName }
	}
	if (patchedIds.length > 1) {
		return { detail: `${patchedIds.length} layers` }
	}
	const selLayer = nextSnap.selectedLayerId
		? nextSnap.layers.find((l) => l.id === nextSnap.selectedLayerId)
		: undefined
	return selLayer ? { targetName: selLayer.name } : {}
}

/**
 * Pushes a new delta-based history entry (with zero-diff guard, cumulative edit coalescing,
 * and anchor-preserving cap at `maxHistory`).
 */
export function commitDeltaHistory(
	history: HistoryOp[],
	historyIndex: number,
	nextSnap: DocumentContentSnapshot,
	meta: CommitDeltaHistoryMeta,
	maxHistory: number
): { history: HistoryOp[]; historyIndex: number } {
	const trimmed = history.slice(0, Math.max(0, historyIndex + 1))
	const coalesceKey = computeHistoryCoalesceKey(
		meta.kind,
		meta.label,
		nextSnap.selectedLayerId,
		meta.costUsd
	)

	// Empty history: seed anchor snapshot directly
	if (trimmed.length === 0) {
		const rootOp: HistoryOp = {
			...meta,
			coalesceKey,
			mergeCount: 1,
			snapshot: nextSnap
		}
		return { history: [rootOp], historyIndex: 0 }
	}

	const prevIdx = trimmed.length - 1
	const prevOp = trimmed[prevIdx]
	// Pass fromIndex = -1 so we materialize the exact stored state at prevIdx (never nextSnap!)
	const prevSnap = materializeHistoryState(trimmed, -1, prevIdx, nextSnap)

	// Zero-diff guard: never commit empty ghost entries when nothing actually changed
	const directForward = computeHistoryDelta(prevSnap, nextSnap)
	if (
		!isMeaningfulHistoryDelta(directForward) &&
		!(typeof meta.costUsd === 'number' && meta.costUsd > 0)
	) {
		return { history: trimmed, historyIndex: prevIdx }
	}

	const summary =
		meta.targetName === undefined && meta.detail === undefined
			? summarizeHistoryTransition(prevSnap, nextSnap, directForward)
			: { targetName: meta.targetName, detail: meta.detail }

	const canCoalesce =
		trimmed.length > 1 &&
		Boolean(prevOp?.coalesceKey && coalesceKey && prevOp.coalesceKey === coalesceKey) &&
		!(typeof prevOp?.costUsd === 'number' && prevOp.costUsd > 0) &&
		!(typeof meta.costUsd === 'number' && meta.costUsd > 0) &&
		!meta.label.startsWith('Add ')

	if (canCoalesce && prevOp) {
		// Recompute delta directly from the state BEFORE prevOp to nextSnap
		const beforePrevSnap = materializeHistoryState(trimmed, prevIdx, prevIdx - 1, prevSnap)
		const forward = computeHistoryDelta(beforePrevSnap, nextSnap)
		if (!isMeaningfulHistoryDelta(forward)) {
			// Net-zero cancellation: toggling off->on or reverting a slider back to start leaves no history clutter
			return {
				history: trimmed.slice(0, -1),
				historyIndex: trimmed.length - 2
			}
		}
		const backward = computeHistoryDelta(nextSnap, beforePrevSnap)
		const mergedLabel =
			prevOp.label === 'Add Text Layer' && meta.label === 'Edit Text' ? prevOp.label : meta.label
		const merged: HistoryOp = {
			...meta,
			id: prevOp.id,
			label: mergedLabel,
			coalesceKey,
			mergeCount: (prevOp.mergeCount ?? 1) + 1,
			targetName: summary.targetName ?? prevOp.targetName,
			detail: summary.detail ?? prevOp.detail,
			featureId: meta.featureId ?? prevOp.featureId,
			featureKind: meta.featureKind ?? prevOp.featureKind,
			forward,
			backward
		}
		const nextHistory = [...trimmed.slice(0, -1), merged]
		return {
			history: nextHistory,
			historyIndex: nextHistory.length - 1
		}
	}

	// Normal delta commit relative to prevSnap
	const forward = directForward
	const backward = computeHistoryDelta(nextSnap, prevSnap)
	const nextOp: HistoryOp = {
		...meta,
		coalesceKey,
		mergeCount: 1,
		...(summary.targetName ? { targetName: summary.targetName } : {}),
		...(summary.detail ? { detail: summary.detail } : {}),
		forward,
		backward
	}
	const combined = [...trimmed, nextOp]
	return trimHistoryWithAnchor(combined, combined.length - 1, maxHistory, nextSnap)
}
