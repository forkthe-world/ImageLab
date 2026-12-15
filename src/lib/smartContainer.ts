// Smart Containers & Linked Instance Engine
// -----------------------------------------
// Description: Wraps 1+ layers into reusable SmartContainerSource sub-scenes, renders live
// RGBA composite previews (including Adjustment Layers, Vectors, Text, Masks & Clipping),
// propagates edits across all linked instances, unpacks back into parent space, and flattens
// active breadcrumb edit frames safely before persistence.

import { DEFAULT_ADJUSTMENTS } from './demoProjects'
import { makeId } from './id'
import { nextNumberedLayerName } from './layerNaming'
import { computeLayersUnionBounds, mergeLayersToRaster } from './layerRasterize'
import type {
	Layer,
	LayerGroup,
	SmartContainerSource,
	SmartEditFrame,
	StudioDocument
} from './types'

/** Counts all layer instances referencing `sourceId` across the root layer stack and nested sources. */
export function countSmartSourceInstances(
	layers: ReadonlyArray<Layer>,
	sourceId: string,
	smartSources?: Record<string, SmartContainerSource>
): number {
	let count = 0
	for (const l of layers) {
		if (l.kind === 'smart' && l.smartSourceId === sourceId) count++
	}
	if (smartSources) {
		for (const src of Object.values(smartSources)) {
			if (src.id === sourceId) continue
			for (const l of src.layers) {
				if (l.kind === 'smart' && l.smartSourceId === sourceId) count++
			}
		}
	}
	return count
}

/**
 * Wraps 1+ selected layers into a tight-bounded `SmartContainerSource` + `kind: 'smart'` layer.
 * Translates internal layers into local `[0..width, 0..height]` coordinates while preserving
 * their relative stacking, blend modes, masks, clipping, and internal groups.
 */
export function buildSmartContainerFromLayers(
	selectedLayers: ReadonlyArray<Layer>,
	docGroups: ReadonlyArray<LayerGroup> | undefined,
	existingLayers: ReadonlyArray<Pick<Layer, 'name'>>,
	fallbackSize: { width: number; height: number },
	opts?: {
		name?: string
		previewDataUrl?: string
		groupId?: string
		preserveSingleMeta?: boolean
	}
): { source: SmartContainerSource; smartLayer: Layer } {
	const nonAdj = selectedLayers.filter((l) => l.kind !== 'adjustment')
	const bounds = computeLayersUnionBounds(nonAdj.length > 0 ? nonAdj : selectedLayers) ?? {
		x: 0,
		y: 0,
		width: Math.max(1, Math.round(fallbackSize.width)),
		height: Math.max(1, Math.round(fallbackSize.height))
	}

	const width = Math.max(1, Math.round(bounds.width))
	const height = Math.max(1, Math.round(bounds.height))
	const sourceId = makeId('smartsrc')
	const layerId = makeId('smart')

	const usedGroupIds = new Set<string>()
	const localLayers: Layer[] = selectedLayers.map((orig) => {
		const copy = structuredClone(orig)
		if (copy.kind === 'adjustment') {
			copy.x = 0
			copy.y = 0
			copy.width = width
			copy.height = height
		} else {
			copy.x = Number((copy.x - bounds.x).toFixed(2))
			copy.y = Number((copy.y - bounds.y).toFixed(2))
		}
		// Keep internal groups only when wrapping multiple layers
		if (selectedLayers.length > 1 && copy.groupId) {
			usedGroupIds.add(copy.groupId)
		} else {
			delete copy.groupId
		}
		return copy
	})

	const localGroups =
		usedGroupIds.size > 0 && docGroups
			? docGroups.filter((g) => usedGroupIds.has(g.id)).map((g) => structuredClone(g))
			: undefined

	const defaultName =
		opts?.name?.trim() ||
		(selectedLayers.length === 1
			? selectedLayers[0]!.name
			: nextNumberedLayerName(existingLayers, 'Smart Object'))

	const source: SmartContainerSource = {
		id: sourceId,
		name: defaultName,
		width,
		height,
		layers: localLayers,
		...(localGroups && localGroups.length > 0 ? { groups: localGroups } : {})
	}

	const single = selectedLayers.length === 1 && opts?.preserveSingleMeta ? selectedLayers[0]! : null
	const topRef = selectedLayers[selectedLayers.length - 1]!

	const smartLayer: Layer = {
		id: layerId,
		name: defaultName,
		kind: 'smart',
		smartSourceId: sourceId,
		visible: true,
		locked: false,
		opacity: single ? single.opacity : 1,
		blendMode: single ? single.blendMode : 'normal',
		x: bounds.x,
		y: bounds.y,
		width,
		height,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: topRef.zDepth,
		srcDataUrl: opts?.previewDataUrl ?? single?.srcDataUrl,
		...(opts?.groupId ? { groupId: opts.groupId } : {}),
		...(single?.colorTag ? { colorTag: single.colorTag } : {}),
		...(single?.clippedToBelow ? { clippedToBelow: true } : {}),
		...(single?.pixelSampling ? { pixelSampling: single.pixelSampling } : {}),
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}

	return { source, smartLayer }
}

/**
 * Renders a `SmartContainerSource`'s internal layer stack to a crisp RGBA PNG data URL
 * at exact `source.width × source.height` bounds (supports raster, SVG, text, patterns,
 * gradients, masks, clipping, blend modes, and Adjustment Layers).
 */
export async function renderSmartSourceToDataUrl(
	source: SmartContainerSource
): Promise<{ dataUrl: string; width: number; height: number } | null> {
	if (typeof document === 'undefined') return null
	const width = Math.max(1, Math.round(source.width))
	const height = Math.max(1, Math.round(source.height))
	const groupMap = new Map((source.groups ?? []).map((g) => [g.id, g]))
	const visibleLayers = source.layers
		.filter((l) => {
			if (!l.visible || l.isAiGuide) return false
			if (l.groupId) {
				const grp = groupMap.get(l.groupId)
				if (grp && !grp.visible) return false
			}
			return true
		})
		.map((l) => {
			if (!l.groupId) return l
			const grp = groupMap.get(l.groupId)
			if (!grp || grp.opacity >= 0.999) return l
			return { ...l, opacity: Math.max(0, Math.min(1, l.opacity * grp.opacity)) }
		})

	if (visibleLayers.length === 0) {
		const empty = document.createElement('canvas')
		empty.width = width
		empty.height = height
		return { dataUrl: empty.toDataURL('image/png'), width, height }
	}

	const merged = await mergeLayersToRaster(visibleLayers, source.name, {
		x: 0,
		y: 0,
		width,
		height
	})
	if (!merged?.srcDataUrl) {
		const empty = document.createElement('canvas')
		empty.width = width
		empty.height = height
		return { dataUrl: empty.toDataURL('image/png'), width, height }
	}
	return { dataUrl: merged.srcDataUrl, width: merged.width, height: merged.height }
}

/**
 * Updates every `kind: 'smart'` layer referencing `sourceId` (both in `layers` and nested
 * inside `smartSources`) with the newly rendered snapshot and dimensions, preserving each
 * instance's transform, opacity, blend mode, mask, adjustments, and physical bounds.
 */
export function propagateSmartSourceUpdate(
	layers: ReadonlyArray<Layer>,
	smartSources: Record<string, SmartContainerSource> | undefined,
	sourceId: string,
	snapshot: { dataUrl?: string; width: number; height: number; name?: string }
): { layers: Layer[]; smartSources?: Record<string, SmartContainerSource>; updatedCount: number } {
	let updatedCount = 0

	const patchLayer = (l: Layer): Layer => {
		if (l.kind !== 'smart' || l.smartSourceId !== sourceId) return l
		updatedCount++
		const oldW = Math.max(1, l.width)
		const oldH = Math.max(1, l.height)
		const nextW = Math.max(1, Math.round(snapshot.width))
		const nextH = Math.max(1, Math.round(snapshot.height))
		// Preserve each instance's physical scale ratio cleanly; if source resized, keep top-left & natural scale
		const sx = oldW === nextW ? l.scaleX : l.scaleX
		const sy = oldH === nextH ? l.scaleY : l.scaleY
		return {
			...l,
			width: nextW,
			height: nextH,
			scaleX: sx,
			scaleY: sy,
			...(snapshot.dataUrl !== undefined ? { srcDataUrl: snapshot.dataUrl } : {})
		}
	}

	const nextLayers = layers.map(patchLayer)
	let nextSources: Record<string, SmartContainerSource> | undefined
	if (smartSources) {
		nextSources = {}
		for (const [id, src] of Object.entries(smartSources)) {
			if (id === sourceId) {
				nextSources[id] = {
					...src,
					width: Math.max(1, Math.round(snapshot.width)),
					height: Math.max(1, Math.round(snapshot.height)),
					...(snapshot.name ? { name: snapshot.name } : {})
				}
			} else {
				nextSources[id] = {
					...src,
					layers: src.layers.map(patchLayer)
				}
			}
		}
	}

	return { layers: nextLayers, smartSources: nextSources, updatedCount }
}

/**
 * Unpacks a `kind: 'smart'` layer back into normal editable layers in the parent document,
 * transforming internal layer positions & scales from local `[0..w, 0..h]` space into parent
 * artboard coordinates.
 */
export function unpackSmartContainerLayers(
	smartLayer: Layer,
	source: SmartContainerSource
): { layers: Layer[]; groups: LayerGroup[] } {
	const sx = smartLayer.scaleX || 1
	const sy = smartLayer.scaleY || 1
	const absSx = Math.abs(sx)
	const absSy = Math.abs(sy)
	const flippedX = sx < 0
	const flippedY = sy < 0
	const containerW = source.width * absSx
	const containerH = source.height * absSy

	const groupIdMap = new Map<string, string>()
	const groups: LayerGroup[] = (source.groups ?? []).map((g) => {
		const newId = makeId('grp')
		groupIdMap.set(g.id, newId)
		return { ...structuredClone(g), id: newId }
	})

	const layers: Layer[] = source.layers.map((orig) => {
		const copy = structuredClone(orig)
		copy.id = makeId('layer')
		if (copy.groupId && groupIdMap.has(copy.groupId)) {
			copy.groupId = groupIdMap.get(copy.groupId)
		} else if (smartLayer.groupId) {
			copy.groupId = smartLayer.groupId
		} else {
			delete copy.groupId
		}

		if (copy.kind === 'adjustment') {
			copy.x = smartLayer.x
			copy.y = smartLayer.y
			copy.width = Math.max(1, Math.round(containerW))
			copy.height = Math.max(1, Math.round(containerH))
			return copy
		}

		const childAbsW = copy.width * Math.abs(copy.scaleX || 1) * absSx
		const childAbsH = copy.height * Math.abs(copy.scaleY || 1) * absSy
		const localX = flippedX ? containerW - (copy.x * absSx + childAbsW) : copy.x * absSx
		const localY = flippedY ? containerH - (copy.y * absSy + childAbsH) : copy.y * absSy

		copy.x = Number((smartLayer.x + localX).toFixed(2))
		copy.y = Number((smartLayer.y + localY).toFixed(2))
		copy.scaleX = Number(((copy.scaleX || 1) * sx).toFixed(4))
		copy.scaleY = Number(((copy.scaleY || 1) * sy).toFixed(4))
		copy.rotation = Number((((copy.rotation || 0) + (smartLayer.rotation || 0)) % 360).toFixed(2))
		copy.opacity = Number(Math.max(0, Math.min(1, copy.opacity * smartLayer.opacity)).toFixed(3))
		return copy
	})

	return { layers, groups }
}

/** Clones a `SmartContainerSource` with fresh IDs so a linked instance becomes independent. */
export function cloneSmartSourceIndependent(source: SmartContainerSource): SmartContainerSource {
	const next = structuredClone(source)
	next.id = makeId('smartsrc')
	const groupMap = new Map<string, string>()
	if (next.groups) {
		next.groups = next.groups.map((g) => {
			const nid = makeId('grp')
			groupMap.set(g.id, nid)
			return { ...g, id: nid }
		})
	}
	next.layers = next.layers.map((l) => ({
		...l,
		id: makeId('layer'),
		...(l.groupId && groupMap.has(l.groupId) ? { groupId: groupMap.get(l.groupId) } : {})
	}))
	return next
}

/** Removes any `smartSources` entries no longer referenced by any root layer, nested source, or active edit frame. */
export function pruneUnusedSmartSources(
	layers: ReadonlyArray<Layer>,
	smartSources: Record<string, SmartContainerSource> | undefined,
	editStack?: ReadonlyArray<SmartEditFrame>
): Record<string, SmartContainerSource> | undefined {
	if (!smartSources || Object.keys(smartSources).length === 0) return undefined
	const reachable = new Set<string>()
	const queue: string[] = []

	const enqueueLayerRefs = (list: ReadonlyArray<Layer>) => {
		for (const l of list) {
			if (l.kind === 'smart' && l.smartSourceId && !reachable.has(l.smartSourceId)) {
				reachable.add(l.smartSourceId)
				queue.push(l.smartSourceId)
			}
		}
	}

	enqueueLayerRefs(layers)
	if (editStack) {
		for (const frame of editStack) {
			if (!reachable.has(frame.sourceId)) {
				reachable.add(frame.sourceId)
				queue.push(frame.sourceId)
			}
			enqueueLayerRefs(frame.parentLayers)
		}
	}

	while (queue.length > 0) {
		const sid = queue.shift()!
		const src = smartSources[sid]
		if (src) enqueueLayerRefs(src.layers)
	}

	const pruned: Record<string, SmartContainerSource> = {}
	let count = 0
	for (const sid of reachable) {
		if (smartSources[sid]) {
			pruned[sid] = smartSources[sid]!
			count++
		}
	}
	return count > 0 ? pruned : undefined
}

/**
 * Synchronously unwinds any active `smartEditStack` back to the root document while saving
 * in-flight edits back into `smartSources`, guaranteeing `.imagelab` ZIP persistence never
 * writes an isolated sub-scene as the root document.
 */
export function flattenSmartEditStackForPersistence(doc: StudioDocument): StudioDocument {
	if (!doc.smartEditStack || doc.smartEditStack.length === 0) {
		return doc
	}
	let current = doc
	const nextSources: Record<string, SmartContainerSource> = {
		...(doc.smartSources ? structuredClone(doc.smartSources) : {})
	}
	const stack = [...doc.smartEditStack]

	while (stack.length > 0) {
		const frame = stack.pop()!
		const prevSource = nextSources[frame.sourceId]
		nextSources[frame.sourceId] = {
			id: frame.sourceId,
			name: prevSource?.name ?? frame.sourceName,
			width: current.width,
			height: current.height,
			layers: structuredClone(current.layers),
			...(current.groups && current.groups.length > 0
				? { groups: structuredClone(current.groups) }
				: {})
		}
		current = {
			...current,
			width: frame.parentWidth,
			height: frame.parentHeight,
			aspectRatio: frame.parentAspectRatio,
			backgroundColor: frame.parentBackgroundColor,
			layers: frame.parentLayers,
			groups: frame.parentGroups,
			guides: frame.parentGuides,
			selectedLayerId: frame.parentSelectedLayerId,
			history: frame.parentHistory,
			historyIndex: frame.parentHistoryIndex,
			snapshots: frame.parentSnapshots,
			timeline: frame.parentTimeline,
			smartSources: nextSources,
			smartEditStack: stack.length > 0 ? [...stack] : undefined
		}
	}

	return {
		...current,
		smartSources: pruneUnusedSmartSources(current.layers, nextSources),
		smartEditStack: undefined
	}
}
