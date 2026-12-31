// Retouch Mask & Interactive Patch Geometry Helpers
// -------------------------------------------------
// Description: Pure typed-array / polygon helpers rasterizing Spot Heal / Remove Brush strokes
// and Patch Tool lassos into feathered 8-bit masks and shifted donor buffers.

import type { Layer } from '../types'

export interface RetouchMaskStroke {
	points: Array<{ x: number; y: number }>
	radiusArt: number
	erase?: boolean
}

function clamp01(v: number): number {
	return Math.max(0, Math.min(1, v))
}

function smoothFalloff(distNorm: number, hardness: number): number {
	if (distNorm >= 1) return 0
	const h = clamp01(hardness)
	if (h >= 0.99) return 1
	if (distNorm <= h) return 1
	const t = (distNorm - h) / Math.max(1e-4, 1 - h)
	return 1 - t * t * (3 - 2 * t)
}

/** Transforms an artboard point into layer-local pixel coordinates (matching viewportGeometry.artToLayerPx). */
export function mapArtPointToLayerPx(
	layer: Layer,
	ax: number,
	ay: number,
	bufW: number,
	bufH: number
): { lx: number; ly: number } {
	const absSx = Math.max(0.01, Math.abs(layer.scaleX))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY))
	const cx = layer.x + layer.width * absSx * 0.5
	const cy = layer.y + layer.height * absSy * 0.5
	const dx = ax - cx
	const dy = ay - cy
	const rad = -(layer.rotation * Math.PI) / 180
	const rx = dx * Math.cos(rad) - dy * Math.sin(rad)
	const ry = dx * Math.sin(rad) + dy * Math.cos(rad)
	const sx = (layer.scaleX < 0 ? -1 : 1) * absSx * layer.width
	const sy = (layer.scaleY < 0 ? -1 : 1) * absSy * layer.height
	const u = rx / sx + 0.5
	const v = ry / sy + 0.5
	return { lx: u * bufW, ly: v * bufH }
}

/**
 * Rasterizes one or more painted retouch strokes (with optional `erase` subtraction strokes)
 * into a feathered 8-bit mask `Uint8Array(bufW * bufH)`. Pure CPU — works in both Browser & Node tests.
 */
export function rasterizeRetouchStrokesToMask(
	strokes: ReadonlyArray<RetouchMaskStroke>,
	layer: Layer,
	bufW: number,
	bufH: number,
	hardness = 0.55
): { mask: Uint8Array; hasPixels: boolean } {
	const mask = new Uint8Array(bufW * bufH)
	const scaleX = bufW / Math.max(1, layer.width * Math.max(0.01, Math.abs(layer.scaleX)))
	const scaleY = bufH / Math.max(1, layer.height * Math.max(0.01, Math.abs(layer.scaleY)))
	const radScale = (scaleX + scaleY) * 0.5

	const stampDisc = (cx: number, cy: number, r: number, erase: boolean) => {
		const x0 = Math.max(0, Math.floor(cx - r))
		const x1 = Math.min(bufW - 1, Math.ceil(cx + r))
		const y0 = Math.max(0, Math.floor(cy - r))
		const y1 = Math.min(bufH - 1, Math.ceil(cy + r))
		for (let y = y0; y <= y1; y++) {
			const row = y * bufW
			for (let x = x0; x <= x1; x++) {
				const dNorm = Math.hypot(x - cx, y - cy) / Math.max(1, r)
				const f = smoothFalloff(dNorm, hardness)
				if (f <= 0) continue
				const byteVal = Math.max(1, Math.min(255, Math.round(f * 255)))
				const idx = row + x
				if (erase) {
					const next = Math.max(0, mask[idx]! - byteVal)
					mask[idx] = next
				} else if (byteVal > mask[idx]!) {
					mask[idx] = byteVal
				}
			}
		}
	}

	for (const stroke of strokes) {
		if (stroke.points.length === 0) continue
		const rLocal = Math.max(1.5, stroke.radiusArt * radScale)
		const erase = Boolean(stroke.erase)
		const mapped = stroke.points.map((p) => mapArtPointToLayerPx(layer, p.x, p.y, bufW, bufH))
		if (mapped.length === 1) {
			stampDisc(mapped[0]!.lx, mapped[0]!.ly, rLocal, erase)
			continue
		}
		const step = Math.max(1, rLocal * 0.32)
		for (let i = 1; i < mapped.length; i++) {
			const p0 = mapped[i - 1]!
			const p1 = mapped[i]!
			const dist = Math.hypot(p1.lx - p0.lx, p1.ly - p0.ly)
			const n = Math.max(1, Math.ceil(dist / step))
			for (let k = 0; k <= n; k++) {
				const t = k / n
				stampDisc(p0.lx + (p1.lx - p0.lx) * t, p0.ly + (p1.ly - p0.ly) * t, rLocal, erase)
			}
		}
	}

	let hasPixels = false
	for (let i = 0; i < mask.length; i++) {
		if (mask[i]! > 0) {
			hasPixels = true
			break
		}
	}
	return { mask, hasPixels }
}

/** Ray-casting point-in-polygon test for Interactive Patch Tool lasso hit-testing. */
export function pointInPolygon(
	x: number,
	y: number,
	poly: ReadonlyArray<{ x: number; y: number }>
): boolean {
	if (poly.length < 3) return false
	let inside = false
	for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
		const xi = poly[i]!.x
		const yi = poly[i]!.y
		const xj = poly[j]!.x
		const yj = poly[j]!.y
		const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi
		if (intersect) inside = !inside
	}
	return inside
}

/** Rasterizes a closed polygon in layer-local coordinates into an 8-bit mask with optional box feather. */
export function rasterizePolygonToMask(
	poly: ReadonlyArray<{ x: number; y: number }>,
	w: number,
	h: number,
	featherPx = 2
): { mask: Uint8Array; hasPixels: boolean } {
	const mask = new Uint8Array(w * h)
	if (poly.length < 3) return { mask, hasPixels: false }

	let minY = h
	let maxY = 0
	for (const p of poly) {
		if (p.y < minY) minY = p.y
		if (p.y > maxY) maxY = p.y
	}
	const y0 = Math.max(0, Math.floor(minY))
	const y1 = Math.min(h - 1, Math.ceil(maxY))
	const xs: number[] = []
	let hasPixels = false

	for (let y = y0; y <= y1; y++) {
		const py = y + 0.5
		xs.length = 0
		for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
			const a = poly[j]!
			const b = poly[i]!
			if ((a.y <= py && b.y > py) || (b.y <= py && a.y > py)) {
				const t = (py - a.y) / (b.y - a.y)
				xs.push(a.x + t * (b.x - a.x))
			}
		}
		xs.sort((a, b) => a - b)
		const row = y * w
		for (let k = 0; k + 1 < xs.length; k += 2) {
			const sx0 = Math.max(0, Math.floor(xs[k]!))
			const sx1 = Math.min(w - 1, Math.ceil(xs[k + 1]!))
			for (let x = sx0; x <= sx1; x++) {
				mask[row + x] = 255
				hasPixels = true
			}
		}
	}

	if (!hasPixels || featherPx <= 0) return { mask, hasPixels }

	// Lightweight separable inner-edge feather (never expands outside polygon so boundary stays exact)
	const r = Math.max(1, Math.min(8, Math.round(featherPx)))
	const tmp = new Uint8Array(w * h)
	for (let y = y0; y <= y1; y++) {
		const row = y * w
		for (let x = 0; x < w; x++) {
			if (mask[row + x] === 0) continue
			let sum = 0
			let cnt = 0
			for (let dx = -r; dx <= r; dx++) {
				const nx = x + dx
				if (nx >= 0 && nx < w) sum += mask[row + nx]!
				cnt++
			}
			tmp[row + x] = Math.round(sum / cnt)
		}
	}
	const out = new Uint8Array(w * h)
	for (let y = y0; y <= y1; y++) {
		const row = y * w
		for (let x = 0; x < w; x++) {
			if (mask[row + x] === 0) continue
			let sum = 0
			let cnt = 0
			for (let dy = -r; dy <= r; dy++) {
				const ny = y + dy
				if (ny >= 0 && ny < h) sum += tmp[ny * w + x]!
				cnt++
			}
			out[row + x] = Math.max(1, Math.round(sum / cnt))
		}
	}
	return { mask: out, hasPixels }
}

/** Shifts a source RGBA buffer by integer pixel delta `(dx, dy)` (clamped to bounds) for Patch Tool. */
export function buildShiftedDonorBuffer(
	sourceRgba: Uint8ClampedArray,
	w: number,
	h: number,
	dx: number,
	dy: number
): Uint8ClampedArray {
	const out = new Uint8ClampedArray(w * h * 4)
	const ix = Math.round(dx)
	const iy = Math.round(dy)
	for (let y = 0; y < h; y++) {
		const sy = Math.max(0, Math.min(h - 1, y + iy))
		const dRow = y * w * 4
		const sRow = sy * w * 4
		for (let x = 0; x < w; x++) {
			const sx = Math.max(0, Math.min(w - 1, x + ix))
			const dp = dRow + x * 4
			const sp = sRow + sx * 4
			out[dp] = sourceRgba[sp]!
			out[dp + 1] = sourceRgba[sp + 1]!
			out[dp + 2] = sourceRgba[sp + 2]!
			out[dp + 3] = sourceRgba[sp + 3]!
		}
	}
	return out
}
