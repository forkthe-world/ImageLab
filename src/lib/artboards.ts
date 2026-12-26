// Multi-Artboard Infinite Desk & Export for Screens Engine (Phase 5)
// ------------------------------------------------------------------
// Description: Pure-TS multi-artboard state management (presets, creation, resize, move/duplicate
// with overlapping artwork, row/grid auto-arrange, desk union bounds, and per-artboard cropped
// inline SVG export) with 100% backward compatibility for single-artboard documents.

import { makeId } from './id'
import { buildDocumentSvgMarkup } from './svgParser'
import type { ArtboardSpec, Layer, StudioDocument } from './types'

export interface ArtboardPreset {
	id: string
	label: string
	width: number
	height: number
}

export const ARTBOARD_PRESETS: readonly ArtboardPreset[] = [
	{ id: 'square-1024', label: 'Square 1024', width: 1024, height: 1024 },
	{ id: 'hd-16-9', label: 'Banner 16:9', width: 1920, height: 1080 },
	{ id: 'poster-4-5', label: 'Poster 4:5', width: 1080, height: 1350 },
	{ id: 'story-9-16', label: 'Story 9:16', width: 1080, height: 1920 },
	{ id: 'card', label: 'Business Card', width: 1050, height: 600 },
	{ id: 'icon-512', label: 'App Icon 512', width: 512, height: 512 },
	{ id: 'a4-300', label: 'A4 Print 300dpi', width: 2480, height: 3508 }
]

export interface DeskBounds {
	minX: number
	minY: number
	maxX: number
	maxY: number
	width: number
	height: number
}

/** Returns explicit artboards if configured, or a single implicit artboard matching `(0, 0, doc.width, doc.height)`. */
export function getEffectiveArtboards(doc: StudioDocument): ArtboardSpec[] {
	if (doc.artboards && doc.artboards.length > 0) {
		return doc.artboards
	}
	return [
		{
			id: 'ab-primary',
			name: doc.name || 'Artboard 1',
			x: 0,
			y: 0,
			width: doc.width,
			height: doc.height,
			backgroundColor: doc.backgroundColor
		}
	]
}

/** Computes the exact bounding box covering all artboards on the infinite desk. */
export function computeArtboardsUnionBounds(artboards: readonly ArtboardSpec[]): DeskBounds {
	if (artboards.length === 0) {
		return { minX: 0, minY: 0, maxX: 1024, maxY: 1024, width: 1024, height: 1024 }
	}
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const ab of artboards) {
		if (ab.x < minX) minX = ab.x
		if (ab.y < minY) minY = ab.y
		if (ab.x + ab.width > maxX) maxX = ab.x + ab.width
		if (ab.y + ab.height > maxY) maxY = ab.y + ab.height
	}
	return {
		minX,
		minY,
		maxX,
		maxY,
		width: Math.max(1, maxX - minX),
		height: Math.max(1, maxY - minY)
	}
}

/** Checks if a layer's center falls inside the given artboard rectangle (used for Move/Duplicate Artwork with Artboard). */
export function isLayerInsideArtboard(layer: Layer, ab: ArtboardSpec): boolean {
	const lw = layer.width * Math.abs(layer.scaleX || 1)
	const lh = layer.height * Math.abs(layer.scaleY || 1)
	const cx = layer.x + lw * 0.5
	const cy = layer.y + lh * 0.5
	return cx >= ab.x && cx <= ab.x + ab.width && cy >= ab.y && cy <= ab.y + ab.height
}

/** Creates a new Artboard placed cleanly to the right of all existing artboards with a `gapPx` margin. */
export function createNextArtboardBeside(
	doc: StudioDocument,
	opts?: { width?: number; height?: number; name?: string; preset?: string; gapPx?: number }
): { artboards: ArtboardSpec[]; created: ArtboardSpec } {
	const current = getEffectiveArtboards(doc).map((a) => ({ ...a }))
	const gap = opts?.gapPx ?? 120
	let maxRight = 0
	let alignY = 0
	for (const ab of current) {
		if (ab.x + ab.width > maxRight) {
			maxRight = ab.x + ab.width
			alignY = ab.y
		}
	}
	const idx = current.length + 1
	const created: ArtboardSpec = {
		id: makeId('ab'),
		name: opts?.name?.trim() || `Artboard ${idx}`,
		x: Math.round(maxRight + gap),
		y: Math.round(alignY),
		width: Math.max(64, Math.round(opts?.width ?? doc.width)),
		height: Math.max(64, Math.round(opts?.height ?? doc.height)),
		...(opts?.preset ? { preset: opts.preset } : {}),
		backgroundColor: doc.backgroundColor
	}
	return { artboards: [...current, created], created }
}

/** Moves an artboard by `(dx, dy)` and optionally translates all artwork centered inside it. */
export function moveArtboardWithArtwork(
	doc: StudioDocument,
	artboardId: string,
	dx: number,
	dy: number,
	moveArtwork = true
): { artboards: ArtboardSpec[]; layers: Layer[] } {
	const current = getEffectiveArtboards(doc)
	const target = current.find((a) => a.id === artboardId)
	if (!target) return { artboards: current, layers: doc.layers }
	const rdx = Math.round(dx)
	const rdy = Math.round(dy)
	const nextArtboards = current.map((a) =>
		a.id === artboardId ? { ...a, x: a.x + rdx, y: a.y + rdy } : a
	)
	const nextLayers = moveArtwork
		? doc.layers.map((l) =>
				!l.locked && isLayerInsideArtboard(l, target) ? { ...l, x: l.x + rdx, y: l.y + rdy } : l
			)
		: doc.layers
	return { artboards: nextArtboards, layers: nextLayers }
}

/** Duplicates an artboard (and optionally all artwork inside it) offset by `(dx, dy)` or beside the desk. */
export function duplicateArtboardWithArtwork(
	doc: StudioDocument,
	artboardId: string,
	opts?: { dx?: number; dy?: number; duplicateArtwork?: boolean; name?: string }
): { artboards: ArtboardSpec[]; layers: Layer[]; created: ArtboardSpec | null } {
	const current = getEffectiveArtboards(doc)
	const src = current.find((a) => a.id === artboardId)
	if (!src) return { artboards: current, layers: doc.layers, created: null }

	const gap = 120
	let dx = opts?.dx
	let dy = opts?.dy
	if (dx === undefined || dy === undefined) {
		let maxRight = src.x + src.width
		for (const ab of current) maxRight = Math.max(maxRight, ab.x + ab.width)
		dx = Math.round(maxRight + gap - src.x)
		dy = 0
	}

	const created: ArtboardSpec = {
		...src,
		id: makeId('ab'),
		name: opts?.name?.trim() || `${src.name} Copy`,
		x: Math.round(src.x + dx),
		y: Math.round(src.y + dy)
	}

	const dupLayers: Layer[] = []
	if (opts?.duplicateArtwork !== false) {
		for (const l of doc.layers) {
			if (!isLayerInsideArtboard(l, src)) continue
			const copy = structuredClone(l)
			copy.id = makeId('layer')
			copy.x = Math.round(copy.x + dx)
			copy.y = Math.round(copy.y + dy)
			dupLayers.push(copy)
		}
	}

	return {
		artboards: [...current, created],
		layers: [...doc.layers, ...dupLayers],
		created
	}
}

/** Auto-arranges artboards neatly in a horizontal row or multi-column grid (moving contained artwork with each artboard). */
export function arrangeArtboardsInDoc(
	doc: StudioDocument,
	layout: 'row' | 'grid',
	gapPx = 120,
	cols = 2
): { artboards: ArtboardSpec[]; layers: Layer[] } {
	const current = getEffectiveArtboards(doc)
	if (current.length <= 1) return { artboards: current, layers: doc.layers }

	// Map each layer to the first artboard containing its center before moving
	const layerOwner = new Map<string, string>()
	for (const l of doc.layers) {
		for (const ab of current) {
			if (isLayerInsideArtboard(l, ab)) {
				layerOwner.set(l.id, ab.id)
				break
			}
		}
	}

	const deltas = new Map<string, { dx: number; dy: number }>()
	const nextArtboards: ArtboardSpec[] = []

	if (layout === 'row') {
		let cursorX = 0
		for (const ab of current) {
			const nx = cursorX
			const ny = 0
			deltas.set(ab.id, { dx: nx - ab.x, dy: ny - ab.y })
			nextArtboards.push({ ...ab, x: nx, y: ny })
			cursorX += ab.width + gapPx
		}
	} else {
		const cCount = Math.max(1, cols)
		let cursorX = 0
		let cursorY = 0
		let rowMaxH = 0
		for (let i = 0; i < current.length; i++) {
			const ab = current[i]!
			const col = i % cCount
			if (col === 0 && i > 0) {
				cursorX = 0
				cursorY += rowMaxH + gapPx
				rowMaxH = 0
			}
			const nx = cursorX
			const ny = cursorY
			deltas.set(ab.id, { dx: nx - ab.x, dy: ny - ab.y })
			nextArtboards.push({ ...ab, x: nx, y: ny })
			cursorX += ab.width + gapPx
			rowMaxH = Math.max(rowMaxH, ab.height)
		}
	}

	const nextLayers = doc.layers.map((l) => {
		const ownerId = layerOwner.get(l.id)
		const d = ownerId ? deltas.get(ownerId) : undefined
		if (!d || (d.dx === 0 && d.dy === 0)) return l
		return { ...l, x: l.x + d.dx, y: l.y + d.dy }
	})

	return { artboards: nextArtboards, layers: nextLayers }
}

/** Exports a single artboard region to a standalone cropped inline SVG document! */
export function buildArtboardSvgMarkup(
	doc: StudioDocument,
	artboard: ArtboardSpec,
	opts?: { renderProceduralSvg?: (layer: Layer) => string | null }
): string {
	// Shift layers by (-artboard.x, -artboard.y) into a virtual doc sized to artboard
	const virtualDoc: StudioDocument = {
		...doc,
		width: Math.max(1, Math.round(artboard.width)),
		height: Math.max(1, Math.round(artboard.height)),
		backgroundColor: artboard.backgroundColor ?? doc.backgroundColor,
		layers: doc.layers.map((l) => ({
			...l,
			x: l.x - artboard.x,
			y: l.y - artboard.y
		}))
	}
	return buildDocumentSvgMarkup(virtualDoc, opts)
}

export function sanitizeArtboardFileSlug(name: string): string {
	const cleaned = name
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9_-]+/g, '-')
		.replace(/^-+|-+$/g, '')
	return cleaned || 'artboard'
}

