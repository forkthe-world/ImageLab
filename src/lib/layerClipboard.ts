// Layer Clipboard Serialization & Cross-Document Cloning
// --------------------------------------------------------
// Description: Serializes selected ImageLab layers (including masks, perception maps, FX,
// filters, and referenced Smart Container sources) for Copy / Cut / Paste within a document,
// across open tabs, and across browser tabs or OS windows via clipboard marker + localStorage.

import { makeId } from './id'
import type { Layer, SmartContainerSource, StudioDocument } from './types'

export const IMAGELAB_LAYER_CLIPBOARD_PREFIX = 'IMAGELAB_LAYERS_V1:'
export const IMAGELAB_LAYER_CLIPBOARD_MIME = 'application/x-imagelab-layers'
export const LAYER_CLIPBOARD_STORAGE_KEY = 'imagelab.layerClipboard.v1'

export interface LayerClipboardPayload {
	format: 'imagelab-layers'
	version: 1
	sourceDocId: string
	copiedAt: number
	/** True when copied/cut from an active pixel selection (pastes in-place without +16px offset). */
	selectionCutout?: boolean
	layers: Layer[]
	smartSources?: Record<string, SmartContainerSource>
}

const VALID_LAYER_KINDS = new Set([
	'raster',
	'text',
	'svg',
	'adjustment',
	'shape',
	'smart',
	'vector'
])

function hasForbiddenKeys(obj: unknown, depth = 0): boolean {
	if (!obj || typeof obj !== 'object' || depth > 12) return false
	if (Array.isArray(obj)) {
		return obj.some((entry) => hasForbiddenKeys(entry, depth + 1))
	}
	for (const key of Object.keys(obj)) {
		if (key === '__proto__' || key === 'constructor' || key === 'prototype') return true
		if (hasForbiddenKeys((obj as Record<string, unknown>)[key], depth + 1)) return true
	}
	return false
}

function collectSmartSourcesRecursive(
	layers: Layer[],
	allSources: Record<string, SmartContainerSource> | undefined,
	out: Record<string, SmartContainerSource>,
	visited: Set<string>
): void {
	if (!allSources) return
	for (const layer of layers) {
		const sid = layer.smartSourceId
		if (!sid || visited.has(sid)) continue
		const src = allSources[sid]
		if (!src) continue
		visited.add(sid)
		out[sid] = structuredClone(src)
		if (Array.isArray(src.layers) && src.layers.length > 0) {
			collectSmartSourcesRecursive(src.layers, allSources, out, visited)
		}
	}
}

export function createLayerClipboardPayload(
	doc: StudioDocument,
	layerIds: string[]
): LayerClipboardPayload | null {
	const idSet = new Set(layerIds)
	const ordered = doc.layers.filter((l) => idSet.has(l.id))
	if (ordered.length === 0) return null
	const clonedLayers = ordered.map((l) => structuredClone(l))
	const smartSources: Record<string, SmartContainerSource> = {}
	collectSmartSourcesRecursive(clonedLayers, doc.smartSources, smartSources, new Set())
	return {
		format: 'imagelab-layers',
		version: 1,
		sourceDocId: doc.id,
		copiedAt: Date.now(),
		layers: clonedLayers,
		...(Object.keys(smartSources).length > 0 ? { smartSources } : {})
	}
}

export function serializeLayerClipboardPayload(payload: LayerClipboardPayload): string {
	return `${IMAGELAB_LAYER_CLIPBOARD_PREFIX}${JSON.stringify(payload)}`
}

export function parseLayerClipboardPayload(
	raw: string | null | undefined
): LayerClipboardPayload | null {
	if (!raw || typeof raw !== 'string') return null
	const trimmed = raw.trim()
	const jsonBody = trimmed.startsWith(IMAGELAB_LAYER_CLIPBOARD_PREFIX)
		? trimmed.slice(IMAGELAB_LAYER_CLIPBOARD_PREFIX.length)
		: trimmed
	if (!jsonBody.startsWith('{')) return null
	try {
		const parsed: unknown = JSON.parse(jsonBody)
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
		if (hasForbiddenKeys(parsed)) return null
		const rec = parsed as Record<string, unknown>
		if (rec.format !== 'imagelab-layers' || rec.version !== 1) return null
		if (
			typeof rec.sourceDocId !== 'string' ||
			!Array.isArray(rec.layers) ||
			rec.layers.length === 0
		) {
			return null
		}
		for (const item of rec.layers) {
			if (!item || typeof item !== 'object' || Array.isArray(item)) return null
			const l = item as Record<string, unknown>
			if (
				typeof l.id !== 'string' ||
				typeof l.name !== 'string' ||
				typeof l.kind !== 'string' ||
				!VALID_LAYER_KINDS.has(l.kind) ||
				typeof l.width !== 'number' ||
				!Number.isFinite(l.width) ||
				typeof l.height !== 'number' ||
				!Number.isFinite(l.height)
			) {
				return null
			}
		}
		return parsed as LayerClipboardPayload
	} catch {
		return null
	}
}

export function writeLayerClipboardToStorage(payload: LayerClipboardPayload): boolean {
	try {
		if (typeof localStorage === 'undefined') return false
		localStorage.setItem(LAYER_CLIPBOARD_STORAGE_KEY, JSON.stringify(payload))
		return true
	} catch {
		return false
	}
}

export function readLayerClipboardFromStorage(): LayerClipboardPayload | null {
	try {
		if (typeof localStorage === 'undefined') return null
		return parseLayerClipboardPayload(localStorage.getItem(LAYER_CLIPBOARD_STORAGE_KEY))
	} catch {
		return null
	}
}

export function fitPastedImageToCanvas(
	imgW: number,
	imgH: number,
	canvasW: number,
	canvasH: number
): { width: number; height: number; x: number; y: number } {
	const safeW = Math.max(1, Math.round(imgW))
	const safeH = Math.max(1, Math.round(imgH))
	const cw = Math.max(1, canvasW)
	const ch = Math.max(1, canvasH)
	const scale = Math.min(1, cw / safeW, ch / safeH)
	const width = Math.max(1, Math.round(safeW * scale))
	const height = Math.max(1, Math.round(safeH * scale))
	return {
		width,
		height,
		x: Math.round((cw - width) * 0.5),
		y: Math.round((ch - height) * 0.5)
	}
}

export function cloneClipboardLayersForDoc(
	payload: LayerClipboardPayload,
	dstDoc: StudioDocument,
	opts?: { offsetPx?: number }
): { layers: Layer[]; smartSources: Record<string, SmartContainerSource> } {
	const sameDoc = payload.sourceDocId === dstDoc.id
	const offsetPx = opts?.offsetPx ?? (payload.selectionCutout ? 0 : 16)
	const dstGroupIds = new Set((dstDoc.groups ?? []).map((g) => g.id))

	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const l of payload.layers) {
		const bw = l.width * Math.abs(l.scaleX || 1)
		const bh = l.height * Math.abs(l.scaleY || 1)
		minX = Math.min(minX, l.x)
		minY = Math.min(minY, l.y)
		maxX = Math.max(maxX, l.x + bw)
		maxY = Math.max(maxY, l.y + bh)
	}
	const hasBounds = Number.isFinite(minX) && Number.isFinite(minY)
	const boxW = hasBounds ? Math.max(1, maxX - minX) : 0
	const boxH = hasBounds ? Math.max(1, maxY - minY) : 0
	const dx = sameDoc ? offsetPx : hasBounds ? Math.round((dstDoc.width - boxW) * 0.5 - minX) : 0
	const dy = sameDoc ? offsetPx : hasBounds ? Math.round((dstDoc.height - boxH) * 0.5 - minY) : 0

	const layers: Layer[] = payload.layers.map((srcLayer) => {
		const clone: Layer = structuredClone(srcLayer)
		clone.id = makeId('layer')
		if (!sameDoc || !clone.groupId || !dstGroupIds.has(clone.groupId)) {
			delete clone.groupId
		}
		if (clone.kind !== 'adjustment') {
			clone.x = Math.round(clone.x + dx)
			clone.y = Math.round(clone.y + dy)
		}
		return clone
	})

	const smartSources: Record<string, SmartContainerSource> = {}
	if (payload.smartSources) {
		for (const [sid, src] of Object.entries(payload.smartSources)) {
			if (!dstDoc.smartSources?.[sid]) {
				smartSources[sid] = structuredClone(src)
			}
		}
	}

	return { layers, smartSources }
}
