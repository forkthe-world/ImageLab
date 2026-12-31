// Fusion 360-Style Procedural Feature Timeline & Hybrid Replay Engine
// -------------------------------------------------------------------
// Description: Pure, SSR-safe parametric feature graph and deterministic Hybrid Replay
// evaluator. Replays all $0 vector/GPU/darkroom/FX/pixel/transform/crop features live,
// preserves freehand raster strokes as replayable deltas, caches paid AI checkpoints with
// upstream stale detection, and enforces layer-dependency safety during reorder/delete.

import { computeHistoryCoalesceKey } from './historyCoalesce'
import {
	computeHistoryDelta,
	isMeaningfulHistoryDelta,
	summarizeHistoryTransition
} from './historyDelta'
import { makeId } from './id'
import type {
	AiActionKind,
	ColorAdjustments,
	DocumentContentSnapshot,
	HistoryOpKind,
	Layer,
	LayerColorTag,
	ProceduralFeature,
	ProceduralFeatureGroup,
	ProceduralFeatureKind,
	ProceduralFeaturePayload,
	ProceduralTimelineState,
	StudioDocument
} from './types'

const DARKROOM_ADJUST_KEYS = new Set<keyof ColorAdjustments>([
	'highlights',
	'shadows',
	'whites',
	'blacks',
	'clarity',
	'dehaze',
	'shadowTint',
	'midtoneTint',
	'highlightTint',
	'curves'
])

const TONE_ADJUST_KEYS = new Set<keyof ColorAdjustments>([
	'exposure',
	'contrast',
	'saturation',
	'temperature',
	'tint',
	'vignette'
])

const TRANSFORM_KEYS = new Set<keyof Layer>(['x', 'y', 'scaleX', 'scaleY', 'rotation'])

const MASK_KEYS = new Set<keyof Layer>([
	'maskDataUrl',
	'maskInverted',
	'maskFeather',
	'maskDensity',
	'maskDisabled',
	'maskMode'
])

const LARGE_STRING_FIELDS = new Set<keyof Layer>(['srcDataUrl', 'maskDataUrl', 'svgMarkup'])

function deepEq(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) return true
	if (typeof a !== typeof b || a === null || b === null) return false
	if (typeof a !== 'object') return false
	if (Array.isArray(a) || Array.isArray(b)) {
		if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
		for (let i = 0; i < a.length; i++) {
			if (!deepEq(a[i], b[i])) return false
		}
		return true
	}
	const oa = a as Record<string, unknown>
	const ob = b as Record<string, unknown>
	const ka = Object.keys(oa)
	const kb = Object.keys(ob)
	if (ka.length !== kb.length) return false
	for (let i = 0; i < ka.length; i++) {
		const k = ka[i]!
		if (!(k in ob) || !deepEq(oa[k], ob[k])) return false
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

/** Strips recursive `.timeline` from a snapshot before storing as `baseSnapshot`. */
export function stripTimelineFromSnapshot(snap: DocumentContentSnapshot): DocumentContentSnapshot {
	const { timeline: _omit, ...rest } = snap
	return {
		...rest,
		layers: rest.layers.map(shallowCloneLayer),
		groups: rest.groups ? cloneSmall(rest.groups) : undefined,
		postFx: rest.postFx ? { ...rest.postFx } : undefined,
		styleBible: rest.styleBible ? cloneSmall(rest.styleBible) : undefined,
		relight: cloneSmall(rest.relight),
		depthFx: cloneSmall(rest.depthFx)
	}
}

function diffSingleLayer(from: Layer, to: Layer): { patch: Partial<Layer>; unset: string[] } {
	const patch: Record<string, unknown> = {}
	const unset: string[] = []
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
			continue
		}
		if (typeof prevVal === 'object' && typeof nextVal === 'object' && prevVal && nextVal) {
			if (deepEq(prevVal, nextVal)) continue
			patch[key] =
				key === 'perception' || key === 'patternSpec' || key === 'shapeSpec' || key === 'pixelSpec'
					? { ...(nextVal as Record<string, unknown>) }
					: cloneSmall(nextVal)
		} else {
			patch[key] = nextVal
		}
	}
	return { patch: patch as Partial<Layer>, unset }
}

function diffAdjustments(
	from: ColorAdjustments,
	to: ColorAdjustments
): Partial<ColorAdjustments> | null {
	const diff: Record<string, unknown> = {}
	let hasAny = false
	const fromRec = from as unknown as Record<string, unknown>
	const toRec = to as unknown as Record<string, unknown>
	const keys = new Set<string>([...Object.keys(fromRec), ...Object.keys(toRec)])
	for (const k of keys) {
		if (!deepEq(fromRec[k], toRec[k])) {
			diff[k] = cloneSmall(toRec[k])
			hasAny = true
		}
	}
	return hasAny ? (diff as Partial<ColorAdjustments>) : null
}

function inferAiActionFromKind(kind: HistoryOpKind, label: string): AiActionKind {
	const lower = label.toLowerCase()
	if (kind === 'ai-explode') return 'explode'
	if (kind === 'ai-cutout') return 'cutout'
	if (kind === 'ai-upscale') return 'upscale'
	if (kind === 'ai-edit') return 'edit'
	if (kind === 'ai-perception') {
		if (lower.includes('depth')) return 'depth'
		if (lower.includes('albedo') || lower.includes('de-light')) return 'albedo'
		if (lower.includes('seg')) return 'segmentation'
		if (lower.includes('rough')) return 'roughness'
		if (lower.includes('metal')) return 'metallic'
		if (lower.includes('ao')) return 'ao'
		if (lower.includes('emiss')) return 'emissive'
		return 'normals'
	}
	return 'generate'
}

function mapFeatureKindToIcon(kind: ProceduralFeatureKind, fallback: HistoryOpKind): HistoryOpKind {
	switch (kind) {
		case 'base-canvas':
			return 'create'
		case 'text-edit':
			return 'text'
		case 'mask-edit':
			return 'mask'
		case 'relight-3d':
		case 'post-fx':
			return 'relight'
		case 'ai-checkpoint':
			return fallback.startsWith('ai-') ? fallback : 'ai-generate'
		default:
			return fallback
	}
}

/**
 * Seeds a fresh Procedural Timeline from an initial `DocumentContentSnapshot`.
 * For non-empty demos or imported images, each initial layer becomes a replayable
 * `layer-create` feature (plus a `relight-3d` feature when 3D relighting is active)
 * so Play Build and Suppress work out of the box.
 */
export function createInitialTimelineFromSnapshot(
	snap: DocumentContentSnapshot
): ProceduralTimelineState {
	const clean = stripTimelineFromSnapshot(snap)
	if (clean.layers.length === 0) {
		return {
			baseSnapshot: clean,
			features: [],
			groups: [],
			rollbackIndex: 0,
			editingFeatureId: null,
			ephemeralRollback: false
		}
	}

	const now = new Date().toISOString()
	const baseSnapshot: DocumentContentSnapshot = {
		...clean,
		layers: [],
		selectedLayerId: null,
		relight: { ...cloneSmall(clean.relight), enabled: false }
	}

	const features: ProceduralFeature[] = clean.layers.map((layer) => {
		const isAi = Boolean(layer.aiMeta)
		const iconKind: HistoryOpKind = layer.kind === 'text' ? 'text' : isAi ? 'ai-generate' : 'import'
		return {
			id: makeId('feat'),
			kind: isAi ? 'ai-checkpoint' : 'layer-create',
			label: layer.name,
			timestamp: now,
			iconKind,
			targetLayerId: layer.id,
			createdLayerIds: [layer.id],
			...(layer.aiMeta
				? {
						aiMeta: {
							action: 'generate' as const,
							prompt: layer.aiMeta.prompt,
							costUsd: layer.aiMeta.costUsd,
							model: layer.aiMeta.model,
							resolution: layer.aiMeta.resolution
						}
					}
				: {}),
			payload: {
				addedLayers: [shallowCloneLayer(layer)]
			}
		}
	})

	if (clean.relight.enabled) {
		features.push({
			id: makeId('feat'),
			kind: 'relight-3d',
			label: '3D Relight Scene',
			timestamp: now,
			iconKind: 'relight',
			payload: {
				relight: cloneSmall(clean.relight),
				depthFx: cloneSmall(clean.depthFx)
			}
		})
	}

	return {
		baseSnapshot,
		features,
		groups: [],
		rollbackIndex: features.length,
		editingFeatureId: null,
		ephemeralRollback: false
	}
}

export function ensureDocumentTimeline(
	doc: Pick<
		StudioDocument,
		| 'width'
		| 'height'
		| 'dpi'
		| 'aspectRatio'
		| 'backgroundColor'
		| 'layers'
		| 'groups'
		| 'postFx'
		| 'domainProfile'
		| 'styleBible'
		| 'pixelArtMode'
		| 'selectedLayerId'
		| 'relight'
		| 'depthFx'
		| 'timeline'
	>
): ProceduralTimelineState {
	if (doc.timeline && doc.timeline.baseSnapshot && Array.isArray(doc.timeline.features)) {
		return doc.timeline
	}
	return createInitialTimelineFromSnapshot({
		width: doc.width,
		height: doc.height,
		dpi: doc.dpi,
		aspectRatio: doc.aspectRatio,
		backgroundColor: doc.backgroundColor,
		layers: doc.layers,
		groups: doc.groups,
		postFx: doc.postFx,
		domainProfile: doc.domainProfile,
		styleBible: doc.styleBible,
		pixelArtMode: doc.pixelArtMode,
		selectedLayerId: doc.selectedLayerId,
		relight: doc.relight,
		depthFx: doc.depthFx
	})
}

function stripToggleBooleansFromEffects(fx: Layer['effects']): unknown {
	if (!fx) return undefined
	return {
		...fx,
		enabled: true,
		...(fx.dropShadow ? { dropShadow: { ...fx.dropShadow, enabled: true } } : {}),
		...(fx.outerGlow ? { outerGlow: { ...fx.outerGlow, enabled: true } } : {}),
		...(fx.stroke ? { stroke: { ...fx.stroke, enabled: true } } : {}),
		...(fx.items ? { items: fx.items.map((it) => ({ ...it, enabled: true })) } : {})
	}
}

function stripToggleBooleansFromFilters(filters: Layer['filters']): unknown {
	if (!filters) return undefined
	return filters.map((f) => ({ ...f, enabled: true }))
}

function stripToggleBooleansFromAppearance(app: Record<string, unknown> | undefined): unknown {
	if (!app) return undefined
	const fills = Array.isArray(app.fills)
		? app.fills.map((f) => ({ ...(f as Record<string, unknown>), visible: true }))
		: undefined
	const strokes = Array.isArray(app.strokes)
		? app.strokes.map((s) => ({ ...(s as Record<string, unknown>), visible: true }))
		: undefined
	const effects = Array.isArray(app.effects)
		? app.effects.map((e) => ({ ...(e as Record<string, unknown>), enabled: true }))
		: undefined
	return { ...app, fills, strokes, effects }
}

function stripToggleBooleansFromVectorNode(node: Record<string, unknown>): unknown {
	const copy: Record<string, unknown> = { ...node, visible: true }
	if (copy.appearance && typeof copy.appearance === 'object') {
		copy.appearance = stripToggleBooleansFromAppearance(copy.appearance as Record<string, unknown>)
	}
	if (Array.isArray(copy.children)) {
		copy.children = copy.children.map((ch) =>
			ch && typeof ch === 'object'
				? stripToggleBooleansFromVectorNode(ch as Record<string, unknown>)
				: ch
		)
	}
	return copy
}

function isLayerOnlyVisibilityOrTogglePatch(
	prev: Layer,
	next: Layer,
	patchKeys: string[]
): boolean {
	if (patchKeys.length === 0) return false
	const simpleToggleKeys = new Set([
		'visible',
		'locked',
		'alphaLock',
		'maskDisabled',
		'vectorMaskDisabled'
	])
	let hasAppearanceToggle = false
	for (const k of patchKeys) {
		if (simpleToggleKeys.has(k)) continue
		if (k === 'effects') {
			if (
				!deepEq(
					stripToggleBooleansFromEffects(prev.effects),
					stripToggleBooleansFromEffects(next.effects)
				)
			) {
				return false
			}
			continue
		}
		if (k === 'filters') {
			if (
				!deepEq(
					stripToggleBooleansFromFilters(prev.filters),
					stripToggleBooleansFromFilters(next.filters)
				)
			) {
				return false
			}
			continue
		}
		if (k === 'shapeSpec') {
			if (!prev.shapeSpec || !next.shapeSpec) return false
			const prevApp = prev.shapeSpec.appearance as unknown as Record<string, unknown> | undefined
			const nextApp = next.shapeSpec.appearance as unknown as Record<string, unknown> | undefined
			if (!prevApp || !nextApp) return false
			if (
				!deepEq(
					stripToggleBooleansFromAppearance(prevApp),
					stripToggleBooleansFromAppearance(nextApp)
				)
			) {
				return false
			}
			const {
				appearance: _pa,
				fillColor: _pfc,
				fillOpacity: _pfo,
				strokeColor: _psc,
				strokeWidth: _psw,
				...prevRest
			} = prev.shapeSpec
			const {
				appearance: _na,
				fillColor: _nfc,
				fillOpacity: _nfo,
				strokeColor: _nsc,
				strokeWidth: _nsw,
				...nextRest
			} = next.shapeSpec
			if (!deepEq(prevRest, nextRest)) return false
			hasAppearanceToggle = true
			continue
		}
		if (k === 'vectorScene') {
			if (!prev.vectorScene || !next.vectorScene) return false
			const prevNorm = {
				...prev.vectorScene,
				root: stripToggleBooleansFromVectorNode(
					prev.vectorScene.root as unknown as Record<string, unknown>
				)
			}
			const nextNorm = {
				...next.vectorScene,
				root: stripToggleBooleansFromVectorNode(
					next.vectorScene.root as unknown as Record<string, unknown>
				)
			}
			if (!deepEq(prevNorm, nextNorm)) return false
			hasAppearanceToggle = true
			continue
		}
		if (k === 'srcDataUrl' || k === 'svgMarkup') {
			continue
		}
		return false
	}
	if (
		(patchKeys.includes('srcDataUrl') || patchKeys.includes('svgMarkup')) &&
		!hasAppearanceToggle
	) {
		return false
	}
	return true
}

/**
 * Returns true when a document transition consists strictly of non-structural visibility,
 * lock, or eye-toggle actions (layer visible/locked, Layer FX eye, GPU Filter eye,
 * Mask disable, Vector Appearance fill/stroke/effect eye, or individual 3D light eye).
 */
export function isPureVisibilityOrToggleTransition(
	from: DocumentContentSnapshot,
	to: DocumentContentSnapshot
): boolean {
	if (
		from.width !== to.width ||
		from.height !== to.height ||
		from.backgroundColor !== to.backgroundColor ||
		from.domainProfile !== to.domainProfile ||
		from.pixelArtMode !== to.pixelArtMode ||
		!deepEq(from.postFx, to.postFx) ||
		!deepEq(from.styleBible, to.styleBible) ||
		!deepEq(from.depthFx, to.depthFx)
	) {
		return false
	}
	if (
		from.layers.length !== to.layers.length ||
		from.layers.some((l, idx) => to.layers[idx]?.id !== l.id)
	) {
		return false
	}

	let anyToggleChange = false
	if (!deepEq(from.groups, to.groups)) {
		const prevG = from.groups ?? []
		const nextG = to.groups ?? []
		if (prevG.length !== nextG.length) return false
		const normGroup = (g: NonNullable<DocumentContentSnapshot['groups']>[number]) => ({
			...g,
			visible: true,
			locked: false
		})
		if (!deepEq(prevG.map(normGroup), nextG.map(normGroup))) return false
		anyToggleChange = true
	}

	if (!deepEq(from.relight, to.relight)) {
		const normRelight = (r: DocumentContentSnapshot['relight']) => ({
			...r,
			lights: r.lights.map((lt) => ({ ...lt, enabled: true }))
		})
		if (!deepEq(normRelight(from.relight), normRelight(to.relight))) return false
		anyToggleChange = true
	}

	for (let i = 0; i < from.layers.length; i++) {
		const prevL = from.layers[i]!
		const nextL = to.layers[i]!
		const { patch, unset } = diffSingleLayer(prevL, nextL)
		if (unset.length > 0) return false
		const keys = Object.keys(patch)
		if (keys.length === 0) continue
		if (!isLayerOnlyVisibilityOrTogglePatch(prevL, nextL, keys)) return false
		anyToggleChange = true
	}

	return anyToggleChange
}

/**
 * Synchronizes a pure visibility / eye-toggle change in-place into the existing timeline
 * features or `baseSnapshot` without creating any new timeline tile, ensuring later
 * timeline scrubs or replays never resurrect hidden layers, FX styles, or filters.
 */
export function syncVisibilityToggleIntoTimeline(
	timeline: ProceduralTimelineState,
	from: DocumentContentSnapshot,
	to: DocumentContentSnapshot
): ProceduralTimelineState {
	const rb = Math.max(0, Math.min(timeline.features.length, timeline.rollbackIndex))
	const features = timeline.features.slice()
	let baseSnapshot = timeline.baseSnapshot
	let baseMutated = false

	const cloneFeatureAt = (idx: number): ProceduralFeature => {
		if (features[idx] === timeline.features[idx]) {
			const orig = features[idx]!
			features[idx] = { ...orig, payload: { ...orig.payload } }
		}
		return features[idx]!
	}

	const ensureBaseMutable = () => {
		if (!baseMutated) {
			baseSnapshot = stripTimelineFromSnapshot(baseSnapshot)
			baseMutated = true
		}
		return baseSnapshot
	}

	for (let i = 0; i < to.layers.length; i++) {
		const prevL = from.layers[i]
		const nextL = to.layers[i]!
		if (!prevL || prevL.id !== nextL.id) continue
		const { patch } = diffSingleLayer(prevL, nextL)
		const keys = Object.keys(patch) as Array<keyof Layer>
		if (keys.length === 0) continue

		const remaining = new Set<keyof Layer>(keys)
		for (let fi = rb - 1; fi >= 0 && remaining.size > 0; fi--) {
			const origFeat = features[fi]!
			if (origFeat.suppressed) continue
			const p = origFeat.payload

			if (p.layerPatch && origFeat.targetLayerId === nextL.id) {
				let touched = false
				const nextLayerPatch = { ...p.layerPatch }
				for (const key of Array.from(remaining)) {
					if (key in nextLayerPatch) {
						;(nextLayerPatch as Record<string, unknown>)[key] = cloneSmall(nextL[key])
						remaining.delete(key)
						touched = true
					}
				}
				if (touched) {
					cloneFeatureAt(fi).payload.layerPatch = nextLayerPatch
				}
			}

			if (remaining.size > 0 && p.multiLayerPatches?.[nextL.id]) {
				let touched = false
				const nextEntry = { ...p.multiLayerPatches[nextL.id]! }
				for (const key of Array.from(remaining)) {
					if (key in nextEntry) {
						;(nextEntry as Record<string, unknown>)[key] = cloneSmall(nextL[key])
						remaining.delete(key)
						touched = true
					}
				}
				if (touched) {
					const cf = cloneFeatureAt(fi)
					cf.payload.multiLayerPatches = {
						...p.multiLayerPatches,
						[nextL.id]: nextEntry
					}
				}
			}

			if (remaining.size > 0 && p.addedLayers?.some((al) => al.id === nextL.id)) {
				const cf = cloneFeatureAt(fi)
				cf.payload.addedLayers = p.addedLayers.map((al) => {
					if (al.id !== nextL.id) return al
					const updated: Record<string, unknown> = { ...al }
					for (const key of remaining) {
						updated[key] = cloneSmall(nextL[key])
					}
					return updated as unknown as Layer
				})
				remaining.clear()
			}
		}

		if (remaining.size > 0) {
			const base = ensureBaseMutable()
			base.layers = base.layers.map((bl) => {
				if (bl.id !== nextL.id) return bl
				const updated: Record<string, unknown> = { ...bl }
				for (const key of remaining) {
					updated[key] = cloneSmall(nextL[key])
				}
				return updated as unknown as Layer
			})
		}
	}

	if (!deepEq(from.groups, to.groups) && to.groups) {
		let syncedGroups = false
		for (let fi = rb - 1; fi >= 0; fi--) {
			const origFeat = features[fi]!
			if (origFeat.suppressed || !origFeat.payload.groups) continue
			cloneFeatureAt(fi).payload.groups = cloneSmall(to.groups)
			syncedGroups = true
			break
		}
		if (!syncedGroups) {
			ensureBaseMutable().groups = cloneSmall(to.groups)
		}
	}

	if (!deepEq(from.relight, to.relight)) {
		let syncedRelight = false
		for (let fi = rb - 1; fi >= 0; fi--) {
			const origFeat = features[fi]!
			if (origFeat.suppressed || !origFeat.payload.relight) continue
			cloneFeatureAt(fi).payload.relight = cloneSmall(to.relight)
			syncedRelight = true
			break
		}
		if (!syncedRelight) {
			ensureBaseMutable().relight = cloneSmall(to.relight)
		}
	}

	return {
		...timeline,
		baseSnapshot,
		features,
		ephemeralRollback: false
	}
}

export interface TransitionMeta {
	label: string
	kind: HistoryOpKind
	selectedLayerId: string | null
	costUsd?: number
	timestamp?: string
}

/**
 * Classifies a `(from -> to)` document state transition into a typed `ProceduralFeature`
 * automatically so every studio tool, inspector slider, Darkroom grade, Layer FX, vector
 * op, pixel pipeline pass, and AI checkpoint enters the Fusion 360 timeline cleanly.
 */
export function deriveProceduralFeatureFromTransition(
	from: DocumentContentSnapshot,
	to: DocumentContentSnapshot,
	meta: TransitionMeta
): ProceduralFeature | null {
	const timestamp = meta.timestamp ?? new Date().toISOString()
	const fromMap = new Map<string, Layer>(from.layers.map((l) => [l.id, l]))
	const toMap = new Map<string, Layer>(to.layers.map((l) => [l.id, l]))

	const addedLayers: Layer[] = []
	const removedLayerIds: string[] = []
	const patchedLayers: Record<string, Partial<Layer>> = {}
	const unsetLayerFields: Record<string, string[]> = {}
	const hiddenLayerIds: string[] = []

	for (const l of from.layers) {
		if (!toMap.has(l.id)) removedLayerIds.push(l.id)
	}
	for (const l of to.layers) {
		const prev = fromMap.get(l.id)
		if (!prev) {
			addedLayers.push(shallowCloneLayer(l))
		} else {
			const { patch, unset } = diffSingleLayer(prev, l)
			const patchKeys = Object.keys(patch)
			if (patchKeys.length > 0) patchedLayers[l.id] = patch
			if (unset.length > 0) unsetLayerFields[l.id] = unset
			if (prev.visible && !l.visible && patchKeys.length === 1 && patchKeys[0] === 'visible') {
				hiddenLayerIds.push(l.id)
			}
		}
	}

	const orderChanged =
		from.layers.length !== to.layers.length ||
		from.layers.some((l, idx) => to.layers[idx]?.id !== l.id)
	const sizeChanged = from.width !== to.width || from.height !== to.height
	const bgChanged = from.backgroundColor !== to.backgroundColor
	const relightChanged = !deepEq(from.relight, to.relight)
	const depthChanged = !deepEq(from.depthFx, to.depthFx)
	const postFxChanged = !deepEq(from.postFx, to.postFx)
	const groupsChanged = !deepEq(from.groups, to.groups)
	const domainChanged = from.domainProfile !== to.domainProfile
	const bibleChanged = !deepEq(from.styleBible, to.styleBible)
	const pixelModeChanged = from.pixelArtMode !== to.pixelArtMode

	const patchedIds = Object.keys(patchedLayers)
	const unsetIds = Object.keys(unsetLayerFields)
	const touchedExistingIds = Array.from(new Set([...patchedIds, ...unsetIds]))

	const hasAnyChange =
		addedLayers.length > 0 ||
		removedLayerIds.length > 0 ||
		touchedExistingIds.length > 0 ||
		orderChanged ||
		sizeChanged ||
		bgChanged ||
		relightChanged ||
		depthChanged ||
		postFxChanged ||
		groupsChanged ||
		domainChanged ||
		bibleChanged ||
		pixelModeChanged

	if (!hasAnyChange) return null

	// Pure visibility / lock / eye toggles are inspection actions, never parametric timeline features
	if (isPureVisibilityOrToggleTransition(from, to)) return null

	const coalesceKey = computeHistoryCoalesceKey(
		meta.kind,
		meta.label,
		meta.selectedLayerId ?? to.selectedLayerId,
		meta.costUsd
	)

	const isAiOp =
		meta.kind.startsWith('ai-') || (typeof meta.costUsd === 'number' && meta.costUsd > 0)

	// 1. Paid / Stochastic AI Checkpoint (Hybrid Replay cached node)
	if (isAiOp) {
		const primaryAdded = addedLayers[addedLayers.length - 1]
		const nonHiddenPatches: Record<string, Partial<Layer>> = {}
		const hiddenSet = new Set(hiddenLayerIds)
		for (const id of patchedIds) {
			if (!hiddenSet.has(id)) nonHiddenPatches[id] = patchedLayers[id]!
		}
		const deps = Array.from(
			new Set([
				...hiddenLayerIds,
				...Object.keys(nonHiddenPatches),
				...(from.selectedLayerId && !addedLayers.some((a) => a.id === from.selectedLayerId)
					? [from.selectedLayerId]
					: [])
			])
		)
		const payload: ProceduralFeaturePayload = {
			...(addedLayers.length > 0 ? { addedLayers } : {}),
			...(removedLayerIds.length > 0 ? { removedLayerIds } : {}),
			...(hiddenLayerIds.length > 0 ? { hiddenLayerIds } : {}),
			...(orderChanged ? { layerOrder: to.layers.map((l) => l.id) } : {}),
			...(Object.keys(nonHiddenPatches).length > 0 ? { multiLayerPatches: nonHiddenPatches } : {}),
			...(unsetIds.length > 0 ? { multiLayerUnset: unsetLayerFields } : {}),
			...(relightChanged ? { relight: cloneSmall(to.relight) } : {}),
			...(sizeChanged
				? {
						canvasSize: {
							width: to.width,
							height: to.height,
							aspectRatio: to.aspectRatio,
							mode: meta.kind === 'ai-upscale' ? 'upscale' : 'resize'
						}
					}
				: {})
		}
		return {
			id: makeId('feat'),
			kind: 'ai-checkpoint',
			label: meta.label,
			timestamp,
			iconKind: meta.kind,
			targetLayerId: primaryAdded?.id ?? touchedExistingIds[0] ?? to.selectedLayerId ?? undefined,
			createdLayerIds: addedLayers.length > 0 ? addedLayers.map((l) => l.id) : undefined,
			dependsOnLayerIds: deps.length > 0 ? deps : undefined,
			aiMeta: {
				action: inferAiActionFromKind(meta.kind, meta.label),
				prompt: primaryAdded?.aiMeta?.prompt ?? meta.label,
				costUsd: meta.costUsd ?? primaryAdded?.aiMeta?.costUsd ?? 0,
				model: primaryAdded?.aiMeta?.model,
				resolution: primaryAdded?.aiMeta?.resolution
			},
			payload
		}
	}

	// 2. Non-Destructive Canvas Crop / Resize / Background Change
	if (sizeChanged || (bgChanged && addedLayers.length === 0 && touchedExistingIds.length === 0)) {
		const isResize = /resize/i.test(meta.label)
		let cropX = 0
		let cropY = 0
		let uniformCropShift = false
		if (!isResize && sizeChanged && from.layers.length > 0) {
			const refPrev = from.layers[0]!
			const refNext = toMap.get(refPrev.id)
			if (refNext) {
				cropX = Math.round(refPrev.x - refNext.x)
				cropY = Math.round(refPrev.y - refNext.y)
				// Check whether all patched layers only received the uniform (-cropX, -cropY) shift
				uniformCropShift =
					touchedExistingIds.length > 0 &&
					touchedExistingIds.every((id) => {
						const prevL = fromMap.get(id)
						const nextL = toMap.get(id)
						const p = patchedLayers[id]
						if (!prevL || !nextL || !p) return false
						const pKeys = Object.keys(p)
						if (!pKeys.every((k) => k === 'x' || k === 'y')) return false
						return (
							Math.round(prevL.x - nextL.x) === cropX && Math.round(prevL.y - nextL.y) === cropY
						)
					})
				// Check whether all patched layers only received the uniform (-cropX, -cropY) shift
				uniformCropShift =
					touchedExistingIds.length > 0 &&
					touchedExistingIds.every((id) => {
						const prevL = fromMap.get(id)
						const nextL = toMap.get(id)
						const p = patchedLayers[id]
						if (!prevL || !nextL || !p) return false
						const pKeys = Object.keys(p)
						if (!pKeys.every((k) => k === 'x' || k === 'y')) return false
						return (
							Math.round(prevL.x - nextL.x) === cropX && Math.round(prevL.y - nextL.y) === cropY
						)
					})
			}
		}
		return {
			id: makeId('feat'),
			kind: 'canvas-crop',
			label: meta.label,
			timestamp,
			iconKind: meta.kind,
			dependsOnLayerIds:
				!uniformCropShift && touchedExistingIds.length > 0 ? touchedExistingIds : undefined,
			payload: {
				canvasSize: {
					width: to.width,
					height: to.height,
					aspectRatio: to.aspectRatio,
					backgroundColor: bgChanged ? to.backgroundColor : undefined,
					mode: !sizeChanged ? 'background' : isResize ? 'resize' : 'crop',
					cropX,
					cropY
				},
				...(addedLayers.length > 0 ? { addedLayers } : {}),
				...(removedLayerIds.length > 0 ? { removedLayerIds } : {}),
				...(!uniformCropShift && touchedExistingIds.length > 0
					? { multiLayerPatches: patchedLayers }
					: {}),
				...(pixelModeChanged ? { pixelArtMode: to.pixelArtMode ?? null } : {})
			}
		}
	}

	// 3. New Layer(s) Created (Shapes, Text, Procedural Blobs, Patterns, Paint Layers, Imports, Pathfinder Booleans)
	if (addedLayers.length > 0) {
		const primary = addedLayers[addedLayers.length - 1]!
		const deps = Array.from(new Set([...removedLayerIds, ...touchedExistingIds]))
		const nonHiddenPatches: Record<string, Partial<Layer>> = {}
		const hiddenSet = new Set(hiddenLayerIds)
		for (const id of patchedIds) {
			if (!hiddenSet.has(id)) nonHiddenPatches[id] = patchedLayers[id]!
		}
		return {
			id: makeId('feat'),
			kind: /idle|pixel/i.test(meta.label) ? 'pixel-pipeline' : 'layer-create',
			label: meta.label,
			timestamp,
			iconKind: primary.kind === 'text' ? 'text' : meta.kind,
			targetLayerId: primary.id,
			createdLayerIds: addedLayers.map((l) => l.id),
			dependsOnLayerIds: deps.length > 0 ? deps : undefined,
			payload: {
				addedLayers,
				...(removedLayerIds.length > 0 ? { removedLayerIds } : {}),
				...(hiddenLayerIds.length > 0 ? { hiddenLayerIds } : {}),
				...(orderChanged ? { layerOrder: to.layers.map((l) => l.id) } : {}),
				...(Object.keys(nonHiddenPatches).length > 0
					? { multiLayerPatches: nonHiddenPatches }
					: {}),
				...(unsetIds.length > 0 ? { multiLayerUnset: unsetLayerFields } : {}),
				...(pixelModeChanged ? { pixelArtMode: to.pixelArtMode ?? null } : {})
			}
		}
	}

	// 4. Layer Deletion
	if (removedLayerIds.length > 0) {
		return {
			id: makeId('feat'),
			kind: 'layer-delete',
			label: meta.label,
			timestamp,
			iconKind: meta.kind,
			targetLayerId: removedLayerIds[0],
			dependsOnLayerIds: removedLayerIds,
			payload: {
				removedLayerIds,
				...(groupsChanged ? { groups: to.groups ? cloneSmall(to.groups) : null } : {})
			}
		}
	}

	// 5. Document-Wide 3D Relighting / Depth FX
	if ((relightChanged || depthChanged) && touchedExistingIds.length === 0) {
		return {
			id: makeId('feat'),
			kind: 'relight-3d',
			label: meta.label,
			timestamp,
			iconKind: 'relight',
			coalesceKey: coalesceKey ?? 'relight:scene',
			payload: {
				...(relightChanged ? { relight: cloneSmall(to.relight) } : {}),
				...(depthChanged ? { depthFx: cloneSmall(to.depthFx) } : {})
			}
		}
	}

	// 6. Document-Wide Print & Film Post-FX
	if (postFxChanged && touchedExistingIds.length === 0) {
		return {
			id: makeId('feat'),
			kind: 'post-fx',
			label: meta.label,
			timestamp,
			iconKind: 'relight',
			coalesceKey: coalesceKey ?? 'relight:print-fx',
			payload: {
				postFx: to.postFx ? { ...to.postFx } : null
			}
		}
	}

	// 7. Layer Reorder Only
	if (orderChanged && touchedExistingIds.length === 0) {
		return {
			id: makeId('feat'),
			kind: 'layer-reorder',
			label: meta.label,
			timestamp,
			iconKind: 'layer',
			payload: {
				layerOrder: to.layers.map((l) => l.id),
				...(groupsChanged ? { groups: to.groups ? cloneSmall(to.groups) : null } : {})
			}
		}
	}

	// 8. Single-Layer Parametric, Transform, Vector, Mask, Grade, FX, or Raster Stroke Feature
	if (touchedExistingIds.length === 1) {
		const targetId = touchedExistingIds[0]!
		const prevL = fromMap.get(targetId)!
		const nextL = toMap.get(targetId)!
		const patch = patchedLayers[targetId] ?? {}
		const unset = unsetLayerFields[targetId] ?? []
		const keys = Array.from(new Set([...Object.keys(patch), ...unset])) as Array<keyof Layer>

		// 8a. Color / Darkroom Grade (partial adjustmentsPatch so Tone & Darkroom stack cleanly!)
		if (keys.every((k) => k === 'adjustments' || k === 'enabledModules')) {
			const adjDiff = diffAdjustments(prevL.adjustments, nextL.adjustments)
			if (adjDiff) {
				const adjKeys = Object.keys(adjDiff) as Array<keyof ColorAdjustments>
				const hasDarkroom = adjKeys.some((k) => DARKROOM_ADJUST_KEYS.has(k))
				const hasOnlyTone = adjKeys.every((k) => TONE_ADJUST_KEYS.has(k))
				const kind: ProceduralFeatureKind =
					hasDarkroom || !hasOnlyTone ? 'darkroom-grade' : 'tone-grade'
				return {
					id: makeId('feat'),
					kind,
					label: meta.label,
					timestamp,
					iconKind: 'layer',
					targetLayerId: targetId,
					dependsOnLayerIds: [targetId],
					coalesceKey: coalesceKey ?? `grade:${kind}:${targetId}`,
					payload: {
						adjustmentsPatch: adjDiff,
						...(patch.enabledModules
							? { layerPatch: { enabledModules: patch.enabledModules } }
							: {})
					}
				}
			}
		}

		// 8b. Relative Transform Delta (`Move`, `Resize`, `Rotate`, `Flip`, `Nudge`)
		if (
			keys.length > 0 &&
			keys.every((k) => TRANSFORM_KEYS.has(k) || k === 'width' || k === 'height') &&
			!patch.srcDataUrl &&
			!patch.shapeSpec &&
			!patch.svgMarkup
		) {
			const dx = nextL.x - prevL.x
			const dy = nextL.y - prevL.y
			const scaleXMul = Math.abs(prevL.scaleX) > 1e-6 ? nextL.scaleX / prevL.scaleX : 1
			const scaleYMul = Math.abs(prevL.scaleY) > 1e-6 ? nextL.scaleY / prevL.scaleY : 1
			const dRot = nextL.rotation - prevL.rotation
			const summary = summarizeHistoryTransition(from, to)
			return {
				id: makeId('feat'),
				kind: 'transform',
				label: meta.label,
				timestamp,
				iconKind: 'layer',
				targetLayerId: targetId,
				targetName: nextL.name,
				...(summary.detail ? { detail: summary.detail } : {}),
				dependsOnLayerIds: [targetId],
				coalesceKey: coalesceKey ?? `timeline-transform:${targetId}`,
				payload: {
					transformDelta: {
						dx,
						dy,
						scaleXMul,
						scaleYMul,
						dRot,
						...(nextL.width !== prevL.width ? { width: nextL.width } : {}),
						...(nextL.height !== prevL.height ? { height: nextL.height } : {})
					}
				}
			}
		}

		// 8c. Classify specific single-layer feature kind
		let featureKind: ProceduralFeatureKind = 'layer-style'
		if (keys.includes('effects')) {
			featureKind = 'layer-fx'
		} else if (keys.includes('pixelSpec')) {
			featureKind = 'pixel-pipeline'
		} else if (keys.includes('proceduralSpec')) {
			featureKind = 'procedural-edit'
		} else if (keys.includes('patternSpec')) {
			featureKind = 'pattern-edit'
		} else if (keys.includes('gradientSpec')) {
			featureKind = 'gradient-edit'
		} else if (keys.includes('shapeSpec') || keys.includes('svgMarkup')) {
			featureKind = 'vector-edit'
		} else if (keys.includes('textStyle')) {
			featureKind = 'text-edit'
		} else if (keys.some((k) => MASK_KEYS.has(k))) {
			featureKind = 'mask-edit'
		} else if (keys.includes('srcDataUrl')) {
			featureKind = 'raster-stroke'
		}

		const effectiveCoalesceKey =
			featureKind === 'raster-stroke' && !meta.costUsd
				? (coalesceKey ?? `raster-stroke:${targetId}`)
				: coalesceKey
		const effectiveLabel =
			featureKind === 'raster-stroke' && !meta.costUsd ? `Paint · ${nextL.name}` : meta.label

		const summary = summarizeHistoryTransition(from, to)
		return {
			id: makeId('feat'),
			kind: featureKind,
			label: effectiveLabel,
			timestamp,
			iconKind: mapFeatureKindToIcon(featureKind, meta.kind),
			targetLayerId: targetId,
			targetName: nextL.name,
			...(summary.detail ? { detail: summary.detail } : {}),
			dependsOnLayerIds: [targetId],
			coalesceKey: effectiveCoalesceKey,
			payload: {
				...(Object.keys(patch).length > 0 ? { layerPatch: patch } : {}),
				...(unset.length > 0 ? { layerUnset: unset } : {}),
				...(relightChanged ? { relight: cloneSmall(to.relight) } : {}),
				...(postFxChanged ? { postFx: to.postFx ? { ...to.postFx } : null } : {}),
				...(groupsChanged ? { groups: to.groups ? cloneSmall(to.groups) : null } : {}),
				...(orderChanged ? { layerOrder: to.layers.map((l) => l.id) } : {})
			}
		}
	}

	// 9. Multi-Layer / Document-Level Fallback (Align, Distribute, Apply Look, Style Bible, Groups)
	const multiKind: ProceduralFeatureKind =
		relightChanged || depthChanged
			? 'relight-3d'
			: postFxChanged
				? 'post-fx'
				: /look|darkroom|grade/i.test(meta.label)
					? 'darkroom-grade'
					: /align|distribute|move/i.test(meta.label)
						? 'transform'
						: 'layer-style'

	return {
		id: makeId('feat'),
		kind: multiKind,
		label: meta.label,
		timestamp,
		iconKind: mapFeatureKindToIcon(multiKind, meta.kind),
		targetLayerId: to.selectedLayerId ?? touchedExistingIds[0],
		dependsOnLayerIds: touchedExistingIds.length > 0 ? touchedExistingIds : undefined,
		coalesceKey,
		payload: {
			...(patchedIds.length > 0 ? { multiLayerPatches: patchedLayers } : {}),
			...(unsetIds.length > 0 ? { multiLayerUnset: unsetLayerFields } : {}),
			...(orderChanged ? { layerOrder: to.layers.map((l) => l.id) } : {}),
			...(relightChanged ? { relight: cloneSmall(to.relight) } : {}),
			...(depthChanged ? { depthFx: cloneSmall(to.depthFx) } : {}),
			...(postFxChanged ? { postFx: to.postFx ? { ...to.postFx } : null } : {}),
			...(groupsChanged ? { groups: to.groups ? cloneSmall(to.groups) : null } : {}),
			...(domainChanged ? { domainProfile: to.domainProfile ?? null } : {}),
			...(bibleChanged ? { styleBible: to.styleBible ? cloneSmall(to.styleBible) : null } : {}),
			...(pixelModeChanged ? { pixelArtMode: to.pixelArtMode ?? null } : {})
		}
	}
}

/** Applies a single non-suppressed `ProceduralFeature` deterministically onto a running snapshot. */
export function applyFeatureToSnapshot(
	cur: DocumentContentSnapshot,
	feature: ProceduralFeature
): DocumentContentSnapshot {
	if (feature.suppressed) return cur
	const p = feature.payload

	let width = cur.width
	let height = cur.height
	let aspectRatio = cur.aspectRatio
	let backgroundColor = cur.backgroundColor
	let layers = cur.layers.slice()
	let groups = cur.groups
	let postFx = cur.postFx
	let domainProfile = cur.domainProfile
	let styleBible = cur.styleBible
	let pixelArtMode = cur.pixelArtMode
	let relight = cur.relight
	let depthFx = cur.depthFx
	let selectedLayerId = cur.selectedLayerId

	// Canvas crop / resize / background
	if (p.canvasSize) {
		const prevW = width
		const prevH = height
		width = p.canvasSize.width
		height = p.canvasSize.height
		aspectRatio = p.canvasSize.aspectRatio
		if (p.canvasSize.backgroundColor !== undefined) {
			backgroundColor = p.canvasSize.backgroundColor
		}
		if (!p.multiLayerPatches) {
			if (p.canvasSize.mode === 'crop' && (p.canvasSize.cropX || p.canvasSize.cropY)) {
				const cx = p.canvasSize.cropX ?? 0
				const cy = p.canvasSize.cropY ?? 0
				layers = layers.map((l) => ({ ...l, x: l.x - cx, y: l.y - cy }))
			} else if (p.canvasSize.mode === 'resize' && prevW > 0 && prevH > 0) {
				const sx = width / prevW
				const sy = height / prevH
				layers = layers.map((l) => ({
					...l,
					x: Math.round(l.x * sx),
					y: Math.round(l.y * sy),
					scaleX: Number((l.scaleX * sx).toFixed(4)),
					scaleY: Number((l.scaleY * sy).toFixed(4))
				}))
			}
		}
	}

	// Hide source layers (non-destructive AI filter stacking)
	if (p.hiddenLayerIds && p.hiddenLayerIds.length > 0) {
		const hideSet = new Set(p.hiddenLayerIds)
		layers = layers.map((l) => (hideSet.has(l.id) ? { ...l, visible: false } : l))
	}

	// Remove deleted layers
	if (p.removedLayerIds && p.removedLayerIds.length > 0) {
		const remSet = new Set(p.removedLayerIds)
		layers = layers.filter((l) => !remSet.has(l.id))
	}

	// Add newly created layers
	if (p.addedLayers && p.addedLayers.length > 0) {
		for (const added of p.addedLayers) {
			const idx = layers.findIndex((l) => l.id === added.id)
			const copy = shallowCloneLayer(added)
			if (idx >= 0) layers[idx] = copy
			else layers.push(copy)
		}
		selectedLayerId = p.addedLayers[p.addedLayers.length - 1]!.id
	}

	// Single-layer targeted modifications
	if (feature.targetLayerId) {
		const idx = layers.findIndex((l) => l.id === feature.targetLayerId)
		if (idx >= 0) {
			let nextLayer: Layer = { ...layers[idx]! }
			if (p.transformDelta) {
				const td = p.transformDelta
				nextLayer = {
					...nextLayer,
					x: nextLayer.x + td.dx,
					y: nextLayer.y + td.dy,
					scaleX: Number((nextLayer.scaleX * td.scaleXMul).toFixed(4)),
					scaleY: Number((nextLayer.scaleY * td.scaleYMul).toFixed(4)),
					rotation: nextLayer.rotation + td.dRot,
					...(td.width !== undefined ? { width: td.width } : {}),
					...(td.height !== undefined ? { height: td.height } : {})
				}
			}
			if (p.adjustmentsPatch) {
				nextLayer = {
					...nextLayer,
					adjustments: {
						...nextLayer.adjustments,
						...cloneSmall(p.adjustmentsPatch)
					}
				}
			}
			if (p.layerPatch || p.layerUnset) {
				const merged: Record<string, unknown> = {
					...nextLayer,
					...(p.layerPatch ?? {})
				}
				if (p.layerUnset) {
					for (const key of p.layerUnset) delete merged[key]
				}
				nextLayer = merged as unknown as Layer
			}
			layers[idx] = nextLayer
		}
	}

	// Multi-layer patches
	if (p.multiLayerPatches || p.multiLayerUnset) {
		layers = layers.map((l) => {
			const patch = p.multiLayerPatches?.[l.id]
			const unset = p.multiLayerUnset?.[l.id]
			if (!patch && !unset) return l
			const merged: Record<string, unknown> = { ...l, ...(patch ?? {}) }
			if (unset) {
				for (const key of unset) delete merged[key]
			}
			return merged as unknown as Layer
		})
	}

	// Explicit layer ordering (preserving any layers inserted downstream/upstream safely)
	if (p.layerOrder && p.layerOrder.length > 0) {
		const byId = new Map<string, Layer>(layers.map((l) => [l.id, l]))
		const ordered: Layer[] = []
		const placed = new Set<string>()
		for (const id of p.layerOrder) {
			const found = byId.get(id)
			if (found) {
				ordered.push(found)
				placed.add(id)
			}
		}
		for (const l of layers) {
			if (!placed.has(l.id)) ordered.push(l)
		}
		layers = ordered
	}

	if (p.relight !== undefined) relight = cloneSmall(p.relight)
	if (p.depthFx !== undefined) depthFx = cloneSmall(p.depthFx)
	if (p.postFx !== undefined) postFx = p.postFx === null ? undefined : { ...p.postFx }
	if (p.groups !== undefined) groups = p.groups === null ? undefined : cloneSmall(p.groups)
	if (p.domainProfile !== undefined) domainProfile = p.domainProfile ?? undefined
	if (p.styleBible !== undefined) {
		styleBible = p.styleBible === null ? undefined : cloneSmall(p.styleBible)
	}
	if (p.pixelArtMode !== undefined) pixelArtMode = p.pixelArtMode ?? undefined

	// Ensure selectedLayerId remains valid
	if (selectedLayerId && !layers.some((l) => l.id === selectedLayerId)) {
		selectedLayerId = layers[layers.length - 1]?.id ?? null
	} else if (!selectedLayerId && layers.length > 0) {
		selectedLayerId = layers[layers.length - 1]!.id
	}

	return {
		width,
		height,
		dpi: cur.dpi,
		aspectRatio,
		backgroundColor,
		layers,
		groups,
		...(cur.smartSources ? { smartSources: cur.smartSources } : {}),
		...(cur.guides ? { guides: cur.guides } : {}),
		postFx,
		domainProfile,
		styleBible,
		pixelArtMode,
		selectedLayerId,
		relight,
		depthFx
	}
}

/** Deterministically evaluates the Procedural Timeline from `baseSnapshot` up to `rollbackIndex`. */
export function evaluateProceduralTimeline(
	timeline: ProceduralTimelineState,
	upToIndex?: number
): DocumentContentSnapshot {
	const limit = Math.max(0, Math.min(timeline.features.length, upToIndex ?? timeline.rollbackIndex))
	let cur = stripTimelineFromSnapshot(timeline.baseSnapshot)
	for (let i = 0; i < limit; i++) {
		const feat = timeline.features[i]
		if (!feat || feat.suppressed) continue
		cur = applyFeatureToSnapshot(cur, feat)
	}
	return cur
}

/**
 * Flags downstream `ai-checkpoint` nodes as `stale: true` whenever an upstream feature
 * touching their dependencies (or the global scene) is modified, suppressed, inserted, or removed.
 * Never auto-runs paid AI API calls — cached outputs keep rendering at $0 until user triggers re-run.
 */
export function markDownstreamAiStale(
	features: ProceduralFeature[],
	changedIndex: number,
	touchedLayerIds: ReadonlySet<string>,
	isGlobalChange: boolean
): ProceduralFeature[] {
	let anyChanged = false
	const next = features.map((f, idx) => {
		if (idx <= changedIndex || f.kind !== 'ai-checkpoint' || f.stale) return f
		const affected =
			isGlobalChange ||
			!f.dependsOnLayerIds ||
			f.dependsOnLayerIds.length === 0 ||
			f.dependsOnLayerIds.some((id) => touchedLayerIds.has(id))
		if (!affected) return f
		anyChanged = true
		return { ...f, stale: true }
	})
	return anyChanged ? next : features
}

function getFeatureTouchedContext(feature: ProceduralFeature): {
	touched: Set<string>
	isGlobal: boolean
} {
	const touched = new Set<string>()
	if (feature.targetLayerId) touched.add(feature.targetLayerId)
	if (feature.createdLayerIds) {
		for (const id of feature.createdLayerIds) touched.add(id)
	}
	if (feature.payload.multiLayerPatches) {
		for (const id of Object.keys(feature.payload.multiLayerPatches)) touched.add(id)
	}
	const isGlobal =
		feature.kind === 'canvas-crop' ||
		feature.kind === 'relight-3d' ||
		feature.kind === 'post-fx' ||
		feature.kind === 'layer-reorder' ||
		touched.size === 0
	return { touched, isGlobal }
}

/**
 * Inserts (or coalesces) a newly recorded transition at `timeline.rollbackIndex`,
 * strictly preserving any rolled-back downstream features (`rollbackIndex..n-1`)!
 */
export function recordFeatureAtRollback(
	timeline: ProceduralTimelineState,
	feature: ProceduralFeature
): ProceduralTimelineState {
	const rb = Math.max(0, Math.min(timeline.features.length, timeline.rollbackIndex))
	const prev = rb > 0 ? timeline.features[rb - 1] : undefined

	const canCoalesce =
		Boolean(
			prev &&
			!prev.suppressed &&
			prev.coalesceKey &&
			feature.coalesceKey &&
			prev.coalesceKey === feature.coalesceKey &&
			prev.kind === feature.kind &&
			prev.targetLayerId === feature.targetLayerId &&
			prev.kind !== 'ai-checkpoint' &&
			feature.kind !== 'ai-checkpoint' &&
			prev.kind !== 'layer-create'
		) && !feature.label.startsWith('Add ')

	if (canCoalesce && prev) {
		const mergedPayload: ProceduralFeaturePayload = { ...prev.payload, ...feature.payload }
		if (prev.payload.adjustmentsPatch && feature.payload.adjustmentsPatch) {
			mergedPayload.adjustmentsPatch = {
				...prev.payload.adjustmentsPatch,
				...feature.payload.adjustmentsPatch
			}
		}
		if (prev.payload.transformDelta && feature.payload.transformDelta) {
			const a = prev.payload.transformDelta
			const b = feature.payload.transformDelta
			mergedPayload.transformDelta = {
				dx: a.dx + b.dx,
				dy: a.dy + b.dy,
				scaleXMul: Number((a.scaleXMul * b.scaleXMul).toFixed(4)),
				scaleYMul: Number((a.scaleYMul * b.scaleYMul).toFixed(4)),
				dRot: a.dRot + b.dRot,
				...(b.width !== undefined
					? { width: b.width }
					: a.width !== undefined
						? { width: a.width }
						: {}),
				...(b.height !== undefined
					? { height: b.height }
					: a.height !== undefined
						? { height: a.height }
						: {})
			}
		}
		if (prev.payload.layerPatch && feature.payload.layerPatch) {
			mergedPayload.layerPatch = { ...prev.payload.layerPatch, ...feature.payload.layerPatch }
		}

		const mergedLabel =
			prev.label === 'Add Text Layer' && feature.label === 'Edit Text'
				? prev.label
				: prev.kind === 'transform' && prev.label !== feature.label
					? 'Transform Layer'
					: feature.label
		const merged: ProceduralFeature = {
			...prev,
			label: mergedLabel,
			timestamp: feature.timestamp,
			mergeCount: (prev.mergeCount ?? 1) + 1,
			targetName: feature.targetName ?? prev.targetName,
			detail: feature.detail ?? prev.detail,
			payload: mergedPayload
		}
		// Net-zero cancellation: if the coalesced feature yields no net change vs. the state
		// right before `prev` (e.g. slider returned to start, +50/-50 nudge, toggle off/on),
		// remove `prev` completely so zero zombie tiles remain on the timeline.
		const beforePrevSnap = evaluateProceduralTimeline(timeline, rb - 1)
		const afterMergedSnap = applyFeatureToSnapshot(beforePrevSnap, merged)
		if (!isMeaningfulHistoryDelta(computeHistoryDelta(beforePrevSnap, afterMergedSnap))) {
			const pruned = [...timeline.features.slice(0, rb - 1), ...timeline.features.slice(rb)]
			return {
				...timeline,
				features: pruned,
				rollbackIndex: rb - 1,
				ephemeralRollback: false
			}
		}

		const features = timeline.features.slice()
		features[rb - 1] = merged
		const { touched, isGlobal } = getFeatureTouchedContext(merged)
		return {
			...timeline,
			features: markDownstreamAiStale(features, rb - 1, touched, isGlobal),
			rollbackIndex: rb,
			ephemeralRollback: false
		}
	}

	// Insert cleanly at rollbackIndex while preserving features[rb..n-1]
	const features = [...timeline.features.slice(0, rb), feature, ...timeline.features.slice(rb)]
	const { touched, isGlobal } = getFeatureTouchedContext(feature)
	return {
		...timeline,
		features: markDownstreamAiStale(features, rb, touched, isGlobal),
		rollbackIndex: rb + 1,
		ephemeralRollback: false
	}
}

/**
 * Updates a specific existing feature **in-place** (Fusion 360 Edit Feature mode)
 * from a live user edit without moving `rollbackIndex` or deleting downstream features.
 * Returns `appliedInPlace: false` if the edit is structurally unrelated (e.g. creating a new layer).
 */
export function patchFeatureInPlaceFromTransition(
	timeline: ProceduralTimelineState,
	featureId: string,
	from: DocumentContentSnapshot,
	to: DocumentContentSnapshot,
	meta: TransitionMeta
): { timeline: ProceduralTimelineState; appliedInPlace: boolean } {
	const idx = timeline.features.findIndex((f) => f.id === featureId)
	if (idx < 0) return { timeline, appliedInPlace: false }

	const target = timeline.features[idx]!
	const derived = deriveProceduralFeatureFromTransition(from, to, meta)
	if (!derived) return { timeline, appliedInPlace: false }

	// Unrelated structural operations (adding/deleting different layers) exit in-place edit mode cleanly
	if (
		derived.kind === 'layer-create' ||
		derived.kind === 'layer-delete' ||
		derived.kind === 'ai-checkpoint'
	) {
		return { timeline, appliedInPlace: false }
	}

	const sameTarget =
		!target.targetLayerId ||
		!derived.targetLayerId ||
		target.targetLayerId === derived.targetLayerId

	const compatible =
		sameTarget &&
		(target.kind === derived.kind ||
			(target.kind === 'layer-create' &&
				target.createdLayerIds?.includes(derived.targetLayerId ?? '') &&
				(derived.kind === 'vector-edit' ||
					derived.kind === 'procedural-edit' ||
					derived.kind === 'pattern-edit' ||
					derived.kind === 'gradient-edit' ||
					derived.kind === 'text-edit' ||
					derived.kind === 'layer-style')) ||
			((target.kind === 'tone-grade' || target.kind === 'darkroom-grade') &&
				(derived.kind === 'tone-grade' || derived.kind === 'darkroom-grade')))

	if (!compatible) {
		return { timeline, appliedInPlace: false }
	}

	let nextPayload: ProceduralFeaturePayload = { ...target.payload }

	if (target.kind === 'layer-create' && target.payload.addedLayers && derived.targetLayerId) {
		nextPayload = {
			...target.payload,
			addedLayers: target.payload.addedLayers.map((l) => {
				if (l.id !== derived.targetLayerId) return l
				const merged: Record<string, unknown> = { ...l, ...(derived.payload.layerPatch ?? {}) }
				if (derived.payload.layerUnset) {
					for (const key of derived.payload.layerUnset) delete merged[key]
				}
				return merged as unknown as Layer
			})
		}
	} else {
		if (derived.payload.adjustmentsPatch) {
			nextPayload.adjustmentsPatch = {
				...(target.payload.adjustmentsPatch ?? {}),
				...cloneSmall(derived.payload.adjustmentsPatch)
			}
		}
		if (derived.payload.transformDelta) {
			const a = target.payload.transformDelta ?? {
				dx: 0,
				dy: 0,
				scaleXMul: 1,
				scaleYMul: 1,
				dRot: 0
			}
			const b = derived.payload.transformDelta
			nextPayload.transformDelta = {
				dx: a.dx + b.dx,
				dy: a.dy + b.dy,
				scaleXMul: Number((a.scaleXMul * b.scaleXMul).toFixed(4)),
				scaleYMul: Number((a.scaleYMul * b.scaleYMul).toFixed(4)),
				dRot: a.dRot + b.dRot,
				...(b.width !== undefined
					? { width: b.width }
					: a.width !== undefined
						? { width: a.width }
						: {}),
				...(b.height !== undefined
					? { height: b.height }
					: a.height !== undefined
						? { height: a.height }
						: {})
			}
		}
		if (derived.payload.layerPatch) {
			nextPayload.layerPatch = {
				...(target.payload.layerPatch ?? {}),
				...derived.payload.layerPatch
			}
		}
		if (derived.payload.layerUnset) {
			nextPayload.layerUnset = Array.from(
				new Set([...(target.payload.layerUnset ?? []), ...derived.payload.layerUnset])
			)
		}
		if (derived.payload.relight !== undefined)
			nextPayload.relight = cloneSmall(derived.payload.relight)
		if (derived.payload.depthFx !== undefined)
			nextPayload.depthFx = cloneSmall(derived.payload.depthFx)
		if (derived.payload.postFx !== undefined) {
			nextPayload.postFx = derived.payload.postFx === null ? null : { ...derived.payload.postFx }
		}
		if (derived.payload.canvasSize) nextPayload.canvasSize = { ...derived.payload.canvasSize }
	}

	const updatedFeature: ProceduralFeature = {
		...target,
		timestamp: derived.timestamp,
		mergeCount: (target.mergeCount ?? 1) + 1,
		payload: nextPayload
	}

	const features = timeline.features.slice()
	features[idx] = updatedFeature
	const { touched, isGlobal } = getFeatureTouchedContext(updatedFeature)

	return {
		timeline: {
			...timeline,
			features: markDownstreamAiStale(features, idx, touched, isGlobal),
			ephemeralRollback: false
		},
		appliedInPlace: true
	}
}

export function toggleFeatureSuppressed(
	timeline: ProceduralTimelineState,
	featureId: string
): ProceduralTimelineState {
	const idx = timeline.features.findIndex((f) => f.id === featureId)
	if (idx < 0) return timeline
	const target = timeline.features[idx]!
	const toggled: ProceduralFeature = { ...target, suppressed: !target.suppressed }
	const features = timeline.features.slice()
	features[idx] = toggled
	const { touched, isGlobal } = getFeatureTouchedContext(toggled)
	return {
		...timeline,
		features: markDownstreamAiStale(features, idx, touched, isGlobal),
		ephemeralRollback: false
	}
}

export function renameProceduralFeature(
	timeline: ProceduralTimelineState,
	featureId: string,
	label: string
): ProceduralTimelineState {
	const trimmed = label.trim()
	if (!trimmed) return timeline
	return {
		...timeline,
		features: timeline.features.map((f) => (f.id === featureId ? { ...f, label: trimmed } : f))
	}
}

/**
 * Validates whether moving `features[fromIdx]` to `toIdx` preserves topological layer dependencies:
 * - No feature may move ahead of the feature that creates any layer it depends on.
 * - No layer-creation feature may move after a feature that modifies or deletes that layer.
 * - No layer-deletion feature may move ahead of a feature that modifies that layer.
 */
export function canReorderFeature(
	features: readonly ProceduralFeature[],
	fromIdx: number,
	toIdx: number
): { ok: boolean; reason?: string } {
	if (fromIdx === toIdx) return { ok: true }
	if (fromIdx < 0 || fromIdx >= features.length || toIdx < 0 || toIdx >= features.length) {
		return { ok: false, reason: 'Index out of bounds' }
	}

	const candidate = features.slice()
	const [moved] = candidate.splice(fromIdx, 1)
	candidate.splice(toIdx, 0, moved!)

	const createdAt = new Map<string, number>()
	for (let i = 0; i < candidate.length; i++) {
		const f = candidate[i]!
		if (f.createdLayerIds) {
			for (const id of f.createdLayerIds) {
				if (!createdAt.has(id)) createdAt.set(id, i)
			}
		}
	}

	const deletedAt = new Map<string, number>()
	for (let i = 0; i < candidate.length; i++) {
		const f = candidate[i]!
		if (f.payload.removedLayerIds) {
			for (const id of f.payload.removedLayerIds) {
				if (!deletedAt.has(id)) deletedAt.set(id, i)
			}
		}
	}

	for (let i = 0; i < candidate.length; i++) {
		const f = candidate[i]!
		const deps = new Set<string>([
			...(f.dependsOnLayerIds ?? []),
			...(f.targetLayerId && !f.createdLayerIds?.includes(f.targetLayerId) ? [f.targetLayerId] : [])
		])
		for (const depId of deps) {
			const cIdx = createdAt.get(depId)
			if (cIdx !== undefined && i <= cIdx) {
				return { ok: false, reason: 'Depends on a layer created later in the timeline' }
			}
			const dIdx = deletedAt.get(depId)
			if (dIdx !== undefined && i > dIdx) {
				return { ok: false, reason: 'Cannot move after the feature that deletes its layer' }
			}
		}
	}

	return { ok: true }
}

export function reorderProceduralFeature(
	timeline: ProceduralTimelineState,
	fromIdx: number,
	toIdx: number
): { timeline: ProceduralTimelineState; ok: boolean; reason?: string } {
	const check = canReorderFeature(timeline.features, fromIdx, toIdx)
	if (!check.ok) return { timeline, ok: false, reason: check.reason }
	if (fromIdx === toIdx) return { timeline, ok: true }

	const features = timeline.features.slice()
	const [moved] = features.splice(fromIdx, 1)
	features.splice(toIdx, 0, moved!)

	const minIdx = Math.min(fromIdx, toIdx)
	const { touched, isGlobal } = getFeatureTouchedContext(moved!)
	return {
		timeline: {
			...timeline,
			features: markDownstreamAiStale(features, minIdx, touched, isGlobal),
			ephemeralRollback: false
		},
		ok: true
	}
}

export function deleteProceduralFeature(
	timeline: ProceduralTimelineState,
	featureId: string
): { timeline: ProceduralTimelineState; removedCount: number } {
	const idx = timeline.features.findIndex((f) => f.id === featureId)
	if (idx < 0) return { timeline, removedCount: 0 }

	const target = timeline.features[idx]!
	const removedIds = new Set<string>([featureId])
	const orphanedLayers = new Set<string>(target.createdLayerIds ?? [])

	// Cascade delete strictly to features whose layer references belong exclusively to orphaned layers
	if (orphanedLayers.size > 0) {
		for (let i = idx + 1; i < timeline.features.length; i++) {
			const f = timeline.features[i]!
			if (f.createdLayerIds && f.createdLayerIds.length > 0) continue
			const refIds = new Set<string>([
				...(f.targetLayerId ? [f.targetLayerId] : []),
				...(f.dependsOnLayerIds ?? []),
				...Object.keys(f.payload.multiLayerPatches ?? {})
			])
			if (refIds.size > 0 && Array.from(refIds).every((lid) => orphanedLayers.has(lid))) {
				removedIds.add(f.id)
			}
		}
	}

	const nextFeatures = timeline.features.filter((f) => !removedIds.has(f.id))
	const removedBeforeRb = timeline.features
		.slice(0, timeline.rollbackIndex)
		.filter((f) => removedIds.has(f.id)).length
	const nextRb = Math.max(
		0,
		Math.min(nextFeatures.length, timeline.rollbackIndex - removedBeforeRb)
	)

	// Prune empty groups
	const usedGroups = new Set(nextFeatures.map((f) => f.groupId).filter(Boolean))
	const nextGroups = timeline.groups.filter((g) => usedGroups.has(g.id))

	const { touched, isGlobal } = getFeatureTouchedContext(target)
	return {
		timeline: {
			...timeline,
			features: markDownstreamAiStale(nextFeatures, Math.max(0, idx - 1), touched, isGlobal),
			groups: nextGroups,
			rollbackIndex: nextRb,
			editingFeatureId:
				timeline.editingFeatureId && removedIds.has(timeline.editingFeatureId)
					? null
					: timeline.editingFeatureId,
			ephemeralRollback: false
		},
		removedCount: removedIds.size
	}
}

export function groupProceduralFeatures(
	timeline: ProceduralTimelineState,
	featureIds: string[],
	name?: string,
	colorTag?: LayerColorTag
): ProceduralTimelineState {
	const idSet = new Set(featureIds)
	const matched = timeline.features.filter((f) => idSet.has(f.id))
	if (matched.length < 2) return timeline

	const groupId = makeId('fgrp')
	const group: ProceduralFeatureGroup = {
		id: groupId,
		name: name?.trim() || `Group ${timeline.groups.length + 1}`,
		collapsed: false,
		colorTag
	}
	const nextFeatures = timeline.features.map((f) => (idSet.has(f.id) ? { ...f, groupId } : f))
	const usedGroups = new Set(nextFeatures.map((f) => f.groupId).filter(Boolean))
	return {
		...timeline,
		features: nextFeatures,
		groups: [...timeline.groups.filter((g) => usedGroups.has(g.id)), group]
	}
}

export function ungroupProceduralGroup(
	timeline: ProceduralTimelineState,
	groupId: string
): ProceduralTimelineState {
	return {
		...timeline,
		features: timeline.features.map((f) =>
			f.groupId === groupId ? { ...f, groupId: undefined } : f
		),
		groups: timeline.groups.filter((g) => g.id !== groupId)
	}
}

export function toggleProceduralGroupCollapsed(
	timeline: ProceduralTimelineState,
	groupId: string
): ProceduralTimelineState {
	return {
		...timeline,
		groups: timeline.groups.map((g) => (g.id === groupId ? { ...g, collapsed: !g.collapsed } : g))
	}
}

export function clearFeatureStaleFlag(
	timeline: ProceduralTimelineState,
	featureId: string,
	nextPayload?: ProceduralFeaturePayload,
	costUsd?: number
): ProceduralTimelineState {
	return {
		...timeline,
		features: timeline.features.map((f) =>
			f.id === featureId
				? {
						...f,
						stale: false,
						timestamp: new Date().toISOString(),
						...(nextPayload ? { payload: nextPayload } : {}),
						...(typeof costUsd === 'number' && f.aiMeta ? { aiMeta: { ...f.aiMeta, costUsd } } : {})
					}
				: f
		)
	}
}
