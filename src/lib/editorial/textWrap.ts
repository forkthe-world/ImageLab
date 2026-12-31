// Editorial Text Wrap Contour Engine (Bounding Box, Vector Shape & Alpha-Silhouette)
// ----------------------------------------------------------------------------------
// Description: Pure-TS scanline exclusion solver enabling live editorial text wrapping around
// rotated bounding boxes, vector object shapes, jump-object bands, and transparent RGBA alpha
// cutouts (e.g. AI-cutout subjects or masked photos) with zero manual pen tracing.

import type { Layer, StudioDocument, VectorPathSpec } from '../types'
import { convertShapeSpecToPath, evaluateCubicSegment } from '../vectorPath'
import type { TextWrapSpec } from './editorialTypes'

export interface HorizontalSpan {
	x0: number
	x1: number
}

export interface AlphaSilhouetteMap {
	key: string
	width: number
	height: number
	rows: number
	threshold: number
	/** Normalized [0..1] leftmost opaque X per quantized row (-1 when row is fully transparent). */
	minU: Float32Array
	/** Normalized [0..1] rightmost opaque X per quantized row (-1 when row is fully transparent). */
	maxU: Float32Array
}

export const DEFAULT_TEXT_WRAP_SPEC: TextWrapSpec = {
	mode: 'none',
	offsetTopPx: 14,
	offsetBottomPx: 14,
	offsetLeftPx: 16,
	offsetRightPx: 16,
	alphaThreshold: 24,
	invertWrap: false
}

const MAX_SILHOUETTE_CACHE = 48
const silhouetteCache = new Map<string, AlphaSilhouetteMap>()

function makeCacheKey(srcKey: string, threshold: number): string {
	return `${srcKey}::t${Math.round(threshold)}`
}

/**
 * Pure-TS deterministic RGBA alpha-silhouette scanline extractor (usable in both Node unit tests
 * and browser GPU/Canvas2D compositing). Quantizes vertical resolution into `<= maxRows` bands
 * and applies a gentle 3-row envelope smooth so wrapped typography flows organically around cutouts.
 */
export function extractAlphaSilhouetteFromRgba(
	srcKey: string,
	rgba: Uint8ClampedArray | Uint8Array,
	width: number,
	height: number,
	threshold = 24,
	maxRows = 256
): AlphaSilhouetteMap {
	const w = Math.max(1, Math.round(width))
	const h = Math.max(1, Math.round(height))
	const rows = Math.max(1, Math.min(h, Math.round(maxRows)))
	const thr = Math.max(1, Math.min(254, Math.round(threshold)))
	const rawMin = new Float32Array(rows).fill(-1)
	const rawMax = new Float32Array(rows).fill(-1)

	for (let r = 0; r < rows; r++) {
		const y0 = Math.floor((r / rows) * h)
		const y1 = Math.max(y0 + 1, Math.floor(((r + 1) / rows) * h))
		let minX = w
		let maxX = -1
		for (let y = y0; y < y1 && y < h; y++) {
			const rowOff = y * w * 4
			for (let x = 0; x < w; x++) {
				if ((rgba[rowOff + x * 4 + 3] ?? 0) >= thr) {
					if (x < minX) minX = x
					if (x > maxX) maxX = x
				}
			}
		}
		if (maxX >= minX) {
			rawMin[r] = minX / w
			rawMax[r] = (maxX + 1) / w
		}
	}

	// 3-row outward smoothing envelope prevents harsh single-row stair-stepping
	const minU = new Float32Array(rows)
	const maxU = new Float32Array(rows)
	for (let r = 0; r < rows; r++) {
		let lo = rawMin[r]!
		let hi = rawMax[r]!
		for (const dr of [-1, 1]) {
			const nr = r + dr
			if (nr < 0 || nr >= rows) continue
			const nLo = rawMin[nr]!
			const nHi = rawMax[nr]!
			if (nLo >= 0) {
				lo = lo < 0 ? nLo : Math.min(lo, lo * 0.65 + nLo * 0.35)
				hi = hi < 0 ? nHi : Math.max(hi, hi * 0.65 + nHi * 0.35)
			}
		}
		minU[r] = lo
		maxU[r] = hi
	}

	return { key: makeCacheKey(srcKey, thr), width: w, height: h, rows, threshold: thr, minU, maxU }
}

/** Registers a precomputed silhouette map (useful for tests or offscreen alpha extraction). */
export function registerAlphaSilhouetteMap(srcKey: string, map: AlphaSilhouetteMap): void {
	const cacheKey = makeCacheKey(srcKey, map.threshold)
	if (silhouetteCache.size >= MAX_SILHOUETTE_CACHE && !silhouetteCache.has(cacheKey)) {
		const oldest = silhouetteCache.keys().next().value
		if (oldest !== undefined) silhouetteCache.delete(oldest)
	}
	silhouetteCache.set(cacheKey, map)
}

/** Browser helper: extracts & caches an AlphaSilhouetteMap lazily from a loaded image or canvas. */
export function registerAlphaSilhouetteFromSource(
	srcKey: string,
	source: HTMLImageElement | HTMLCanvasElement,
	threshold = 24
): AlphaSilhouetteMap | null {
	const cacheKey = makeCacheKey(srcKey, threshold)
	const existing = silhouetteCache.get(cacheKey)
	if (existing) return existing
	if (typeof document === 'undefined') return null

	const natW =
		source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width
	const natH =
		source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height
	if (natW < 2 || natH < 2) return null

	const maxDim = 256
	const scale = Math.min(1, maxDim / Math.max(natW, natH))
	const sw = Math.max(2, Math.round(natW * scale))
	const sh = Math.max(2, Math.round(natH * scale))
	const c = document.createElement('canvas')
	c.width = sw
	c.height = sh
	const ctx = c.getContext('2d', { willReadFrequently: true })
	if (!ctx) return null
	ctx.clearRect(0, 0, sw, sh)
	ctx.drawImage(source, 0, 0, sw, sh)
	try {
		const imgData = ctx.getImageData(0, 0, sw, sh)
		const map = extractAlphaSilhouetteFromRgba(srcKey, imgData.data, sw, sh, threshold, sh)
		registerAlphaSilhouetteMap(srcKey, map)
		return map
	} catch {
		return null
	}
}

export function getCachedAlphaSilhouette(
	srcKey: string | undefined,
	threshold = 24
): AlphaSilhouetteMap | null {
	if (!srcKey) return null
	return silhouetteCache.get(makeCacheKey(srcKey, threshold)) ?? null
}

function layerLocalToArt(layer: Layer, lx: number, ly: number): { x: number; y: number } {
	const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
	const sx = (layer.scaleX < 0 ? -1 : 1) * absSx
	const sy = (layer.scaleY < 0 ? -1 : 1) * absSy
	const cx = layer.x + layer.width * absSx * 0.5
	const cy = layer.y + layer.height * absSy * 0.5
	const dx = (lx - layer.width * 0.5) * sx
	const dy = (ly - layer.height * 0.5) * sy
	if (!layer.rotation) return { x: cx + dx, y: cy + dy }
	const rad = (layer.rotation * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	return {
		x: cx + dx * cos - dy * sin,
		y: cy + dx * sin + dy * cos
	}
}

function computeRotatedLayerAabb(layer: Layer): {
	minX: number
	minY: number
	maxX: number
	maxY: number
} {
	const pts = [
		layerLocalToArt(layer, 0, 0),
		layerLocalToArt(layer, layer.width, 0),
		layerLocalToArt(layer, layer.width, layer.height),
		layerLocalToArt(layer, 0, layer.height)
	]
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const p of pts) {
		if (p.x < minX) minX = p.x
		if (p.y < minY) minY = p.y
		if (p.x > maxX) maxX = p.x
		if (p.y > maxY) maxY = p.y
	}
	return { minX, minY, maxX, maxY }
}

/** Samples closed polygon rings in artboard coordinates from a layer's shape, vector mask, or picture frame. */
function sampleLayerArtPolygons(layer: Layer): Array<Array<{ x: number; y: number }>> {
	const rings: Array<Array<{ x: number; y: number }>> = []

	// Picture frame ellipse/polygon/custom-path takes precedence if present
	if (layer.frameSpec && layer.frameSpec.shape !== 'rect') {
		const fs = layer.frameSpec
		if (fs.shape === 'ellipse') {
			const steps = 40
			const ring: Array<{ x: number; y: number }> = []
			for (let i = 0; i < steps; i++) {
				const a = (i / steps) * Math.PI * 2
				ring.push(
					layerLocalToArt(
						layer,
						layer.width * (0.5 + 0.5 * Math.cos(a)),
						layer.height * (0.5 + 0.5 * Math.sin(a))
					)
				)
			}
			rings.push(ring)
			return rings
		}
		if (fs.shape === 'polygon') {
			const sides = Math.max(3, Math.round(fs.sides ?? 6))
			const ring: Array<{ x: number; y: number }> = []
			for (let i = 0; i < sides; i++) {
				const a = -Math.PI / 2 + (i / sides) * Math.PI * 2
				ring.push(
					layerLocalToArt(
						layer,
						layer.width * (0.5 + 0.5 * Math.cos(a)),
						layer.height * (0.5 + 0.5 * Math.sin(a))
					)
				)
			}
			rings.push(ring)
			return rings
		}
		if (fs.shape === 'custom-path' && fs.customPath) {
			return samplePathSpecToArtRings(layer, fs.customPath)
		}
	}

	const pathSpec: VectorPathSpec | null =
		layer.vectorMask && !layer.vectorMaskDisabled
			? layer.vectorMask
			: layer.shapeSpec
				? (layer.shapeSpec.path ?? convertShapeSpecToPath(layer.shapeSpec))
				: null

	if (pathSpec) return samplePathSpecToArtRings(layer, pathSpec)
	return rings
}

function samplePathSpecToArtRings(
	layer: Layer,
	spec: VectorPathSpec
): Array<Array<{ x: number; y: number }>> {
	const rings: Array<Array<{ x: number; y: number }>> = []
	const vbW = Math.max(1e-4, layer.shapeSpec?.width || layer.width)
	const vbH = Math.max(1e-4, layer.shapeSpec?.height || layer.height)
	const sx = layer.width / vbW
	const sy = layer.height / vbH

	for (const sub of spec.subPaths) {
		if (sub.nodes.length < 2) continue
		const ring: Array<{ x: number; y: number }> = []
		const segCount = sub.closed ? sub.nodes.length : sub.nodes.length - 1
		for (let i = 0; i < segCount; i++) {
			const a = sub.nodes[i]!
			const b = sub.nodes[(i + 1) % sub.nodes.length]!
			const curved = Math.hypot(a.outX, a.outY) > 1e-3 || Math.hypot(b.inX, b.inY) > 1e-3
			const steps = curved ? 10 : 1
			for (let s = 0; s < steps; s++) {
				const pt = curved ? evaluateCubicSegment(a, b, s / steps) : { x: a.x, y: a.y }
				ring.push(layerLocalToArt(layer, pt.x * sx, pt.y * sy))
			}
		}
		if (ring.length >= 3) rings.push(ring)
	}
	return rings
}

function samplePolygonSpanAcrossBand(
	rings: Array<Array<{ x: number; y: number }>>,
	yTop: number,
	yBottom: number
): HorizontalSpan | null {
	let minX = Infinity
	let maxX = -Infinity
	const sampleYs = [yTop, (yTop + yBottom) * 0.5, yBottom]

	for (const ring of rings) {
		const n = ring.length
		// Include any vertex inside the band
		for (let i = 0; i < n; i++) {
			const p = ring[i]!
			if (p.y >= yTop && p.y <= yBottom) {
				if (p.x < minX) minX = p.x
				if (p.x > maxX) maxX = p.x
			}
		}
		// Intersect horizontal scanlines across band with polygon edges
		for (const sy of sampleYs) {
			const xs: number[] = []
			for (let i = 0; i < n; i++) {
				const a = ring[i]!
				const b = ring[(i + 1) % n]!
				if ((a.y <= sy && b.y > sy) || (b.y <= sy && a.y > sy)) {
					const t = (sy - a.y) / (b.y - a.y)
					xs.push(a.x + (b.x - a.x) * t)
				}
			}
			if (xs.length >= 2) {
				xs.sort((u, v) => u - v)
				if (xs[0]! < minX) minX = xs[0]!
				if (xs[xs.length - 1]! > maxX) maxX = xs[xs.length - 1]!
			}
		}
	}

	if (!Number.isFinite(minX) || !Number.isFinite(maxX) || maxX <= minX) return null
	return { x0: minX, x1: maxX }
}

function sampleAlphaSilhouetteSpanAcrossBand(
	layer: Layer,
	map: AlphaSilhouetteMap,
	yTop: number,
	yBottom: number
): HorizontalSpan | null {
	const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
	const placedW = layer.width * absSx
	const placedH = layer.height * absSy
	const flippedX = layer.scaleX < 0
	const flippedY = layer.scaleY < 0

	// Fast path for non-rotated layers (98% of editorial cutouts)
	if (Math.abs(layer.rotation) < 0.05) {
		const ly0 = yTop - layer.y
		const ly1 = yBottom - layer.y
		if (ly1 < 0 || ly0 > placedH) return null
		let v0 = Math.max(0, Math.min(1, ly0 / Math.max(1e-4, placedH)))
		let v1 = Math.max(0, Math.min(1, ly1 / Math.max(1e-4, placedH)))
		if (flippedY) {
			const t0 = 1 - v1
			const t1 = 1 - v0
			v0 = t0
			v1 = t1
		}
		const r0 = Math.max(0, Math.floor(v0 * (map.rows - 1)))
		const r1 = Math.min(map.rows - 1, Math.ceil(v1 * (map.rows - 1)))
		let minU = Infinity
		let maxU = -Infinity
		for (let r = r0; r <= r1; r++) {
			const lo = map.minU[r]!
			const hi = map.maxU[r]!
			if (lo >= 0 && hi >= 0) {
				if (lo < minU) minU = lo
				if (hi > maxU) maxU = hi
			}
		}
		if (!Number.isFinite(minU) || !Number.isFinite(maxU)) return null
		if (flippedX) {
			const nextMin = 1 - maxU
			const nextMax = 1 - minU
			minU = nextMin
			maxU = nextMax
		}
		return {
			x0: layer.x + minU * placedW,
			x1: layer.x + maxU * placedW
		}
	}

	// Rotated alpha silhouette: project every opaque row endpoint into artboard space & scan band
	const poly: Array<{ x: number; y: number }> = []
	const step = Math.max(1, Math.floor(map.rows / 48))
	const leftPts: Array<{ x: number; y: number }> = []
	const rightPts: Array<{ x: number; y: number }> = []
	for (let r = 0; r < map.rows; r += step) {
		const lo = map.minU[r]!
		const hi = map.maxU[r]!
		if (lo < 0 || hi < 0) continue
		const ly = ((r + 0.5) / map.rows) * layer.height
		leftPts.push(layerLocalToArt(layer, lo * layer.width, ly))
		rightPts.push(layerLocalToArt(layer, hi * layer.width, ly))
	}
	if (leftPts.length < 2) return null
	for (const p of leftPts) poly.push(p)
	for (let i = rightPts.length - 1; i >= 0; i--) poly.push(rightPts[i]!)
	return samplePolygonSpanAcrossBand([poly], yTop, yBottom)
}

/** Collects every visible layer in `doc` that wraps text and is not the target story frame itself. */
export function collectTextWrapObstacles(doc: StudioDocument, excludeLayerId?: string): Layer[] {
	const out: Layer[] = []
	for (const l of doc.layers) {
		if (!l.visible) continue
		if (excludeLayerId && l.id === excludeLayerId) continue
		if (l.textWrap && l.textWrap.mode !== 'none') out.push(l)
	}
	return out
}

/**
 * Computes sorted horizontal exclusion intervals `[x0, x1]` for a horizontal line band `[yTop, yBottom]`
 * inside column bounds `[colX0, colX1]`.
 */
export function computeObstacleExclusionsForBand(
	obstacles: readonly Layer[],
	yTop: number,
	yBottom: number,
	colX0: number,
	colX1: number
): HorizontalSpan[] {
	const raw: HorizontalSpan[] = []

	for (const obs of obstacles) {
		const wrap = obs.textWrap
		if (!wrap || wrap.mode === 'none') continue
		const offTop = Math.max(0, wrap.offsetTopPx)
		const offBot = Math.max(0, wrap.offsetBottomPx)
		const offLeft = Math.max(0, wrap.offsetLeftPx)
		const offRight = Math.max(0, wrap.offsetRightPx)

		const aabb = computeRotatedLayerAabb(obs)
		if (yBottom < aabb.minY - offTop || yTop > aabb.maxY + offBot) continue
		if (colX1 < aabb.minX - offLeft || colX0 > aabb.maxX + offRight) continue

		if (wrap.mode === 'jump-object') {
			raw.push({ x0: colX0, x1: colX1 })
			continue
		}

		if (wrap.mode === 'bounding-box') {
			raw.push({ x0: aabb.minX - offLeft, x1: aabb.maxX + offRight })
			continue
		}

		if (wrap.mode === 'alpha-silhouette') {
			const thr = wrap.alphaThreshold ?? 24
			const map = getCachedAlphaSilhouette(obs.srcDataUrl, thr)
			if (map) {
				const span = sampleAlphaSilhouetteSpanAcrossBand(obs, map, yTop - offTop, yBottom + offBot)
				if (span) {
					raw.push({ x0: span.x0 - offLeft, x1: span.x1 + offRight })
				}
				continue
			}
			// Fallback to object-shape / bounding-box until image alpha loads
		}

		if (wrap.mode === 'object-shape' || wrap.mode === 'alpha-silhouette') {
			const rings = sampleLayerArtPolygons(obs)
			if (rings.length > 0) {
				const span = samplePolygonSpanAcrossBand(rings, yTop - offTop, yBottom + offBot)
				if (span) {
					raw.push({ x0: span.x0 - offLeft, x1: span.x1 + offRight })
				}
				continue
			}
			raw.push({ x0: aabb.minX - offLeft, x1: aabb.maxX + offRight })
		}
	}

	if (raw.length <= 1) return raw
	raw.sort((a, b) => a.x0 - b.x0)
	const merged: HorizontalSpan[] = [raw[0]!]
	for (let i = 1; i < raw.length; i++) {
		const cur = raw[i]!
		const prev = merged[merged.length - 1]!
		if (cur.x0 <= prev.x1) {
			if (cur.x1 > prev.x1) prev.x1 = cur.x1
		} else {
			merged.push({ ...cur })
		}
	}
	return merged
}

/** Subtracts merged exclusions from `[colX0, colX1]`, returning usable text line segments >= `minWidth`. */
export function subtractExclusionsFromSpan(
	colX0: number,
	colX1: number,
	exclusions: readonly HorizontalSpan[],
	minWidth = 24
): HorizontalSpan[] {
	if (exclusions.length === 0) return colX1 - colX0 >= minWidth ? [{ x0: colX0, x1: colX1 }] : []
	const out: HorizontalSpan[] = []
	let cursor = colX0
	for (const ex of exclusions) {
		if (ex.x1 <= cursor) continue
		if (ex.x0 >= colX1) break
		if (ex.x0 > cursor && ex.x0 - cursor >= minWidth) {
			out.push({ x0: cursor, x1: Math.min(colX1, ex.x0) })
		}
		cursor = Math.max(cursor, ex.x1)
	}
	if (colX1 - cursor >= minWidth) {
		out.push({ x0: cursor, x1: colX1 })
	}
	return out
}

/** Deterministic cache signature of all active text-wrap obstacles so live movement triggers instant reflow. */
export function computeWrapObstaclesSignature(doc: StudioDocument): string {
	const parts: string[] = []
	for (const l of doc.layers) {
		if (!l.visible || !l.textWrap || l.textWrap.mode === 'none') continue
		const w = l.textWrap
		const silLoaded =
			w.mode === 'alpha-silhouette' &&
			getCachedAlphaSilhouette(l.srcDataUrl, w.alphaThreshold ?? 24)
				? 1
				: 0
		parts.push(
			`${l.id}:${w.mode}:${Math.round(l.x)},${Math.round(l.y)},${Math.round(l.width)}x${Math.round(l.height)}:${l.scaleX.toFixed(3)},${l.scaleY.toFixed(3)}:${Math.round(l.rotation)}:${w.offsetTopPx},${w.offsetBottomPx},${w.offsetLeftPx},${w.offsetRightPx}:${w.alphaThreshold ?? 24}:${silLoaded}`
		)
	}
	return parts.join('|')
}
