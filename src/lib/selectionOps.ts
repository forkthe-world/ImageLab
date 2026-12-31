// Selection Geometry & Pixel Operations
// -------------------------------------
// Description: Pure selection math (rect/ellipse/lasso/polygonal-lasso normalization, corner-preserving
// curve smoothing, 45° angle snap, shared quadratic spline path tracing, clamping) and anti-aliased /
// feathered Canvas2D layer operations (mask generation, clear, fill, layer-via-copy cutout).

import { artToLayerPx } from '../components/studio/viewport/viewportGeometry'
import { computeCanvasContentBounds, type LocalBoundsRect } from './contentBounds'
import type { CanvasSelection, Layer, SelectionPoint } from './types'

function roundSubPx(v: number): number {
	return Math.round(v * 10) / 10
}

export function normalizeSelectionRect(
	x0: number,
	y0: number,
	x1: number,
	y1: number,
	squareLock = false,
	fromCenter = false
): { x: number; y: number; width: number; height: number } {
	let dx = x1 - x0
	let dy = y1 - y0
	if (squareLock) {
		const size = Math.max(Math.abs(dx), Math.abs(dy))
		dx = dx >= 0 ? size : -size
		dy = dy >= 0 ? size : -size
	}
	if (fromCenter) {
		const w = Math.abs(dx) * 2
		const h = Math.abs(dy) * 2
		return {
			x: Math.round(x0 - w * 0.5),
			y: Math.round(y0 - h * 0.5),
			width: Math.round(w),
			height: Math.round(h)
		}
	}
	const rx = Math.min(x0, x0 + dx)
	const ry = Math.min(y0, y0 + dy)
	return {
		x: Math.round(rx),
		y: Math.round(ry),
		width: Math.round(Math.abs(dx)),
		height: Math.round(Math.abs(dy))
	}
}

export function snapSegmentAngle45(origin: SelectionPoint, target: SelectionPoint): SelectionPoint {
	const dx = target.x - origin.x
	const dy = target.y - origin.y
	const dist = Math.hypot(dx, dy)
	if (dist < 0.001) return target
	const step = Math.PI / 4
	const snapped = Math.round(Math.atan2(dy, dx) / step) * step
	return {
		x: roundSubPx(origin.x + Math.cos(snapped) * dist),
		y: roundSubPx(origin.y + Math.sin(snapped) * dist)
	}
}

/**
 * Gently filters mouse/stylus micro-jitter from a closed freehand loop while preserving
 * intentional sharp corners (damping vertices whose interior turn angle is sharper than ~110°).
 */
export function smoothLassoPoints(points: SelectionPoint[], strength = 0.3): SelectionPoint[] {
	const s = Math.max(0, Math.min(1, Number.isFinite(strength) ? strength : 0))
	const minDist = 1.2 + s * 2.4
	const spaced: SelectionPoint[] = []
	for (const pt of points) {
		const x = roundSubPx(pt.x)
		const y = roundSubPx(pt.y)
		const prev = spaced[spaced.length - 1]
		if (!prev || Math.hypot(x - prev.x, y - prev.y) >= minDist) {
			spaced.push({ x, y })
		}
	}
	// Remove duplicate closing point if very close to start
	if (spaced.length > 3) {
		const first = spaced[0]!
		const last = spaced[spaced.length - 1]!
		if (Math.hypot(last.x - first.x, last.y - first.y) < minDist * 0.65) {
			spaced.pop()
		}
	}
	if (spaced.length < 3 || s <= 0.001) return spaced

	const passes = Math.max(1, Math.round(s * 4))
	const alpha = Math.min(0.62, 0.22 + s * 0.4)
	let cur = spaced

	for (let pass = 0; pass < passes; pass++) {
		const n = cur.length
		const next: SelectionPoint[] = new Array(n)
		for (let i = 0; i < n; i++) {
			const prev = cur[(i - 1 + n) % n]!
			const pt = cur[i]!
			const nxt = cur[(i + 1) % n]!

			const v1x = pt.x - prev.x
			const v1y = pt.y - prev.y
			const v2x = nxt.x - pt.x
			const v2y = nxt.y - pt.y
			const l1 = Math.hypot(v1x, v1y)
			const l2 = Math.hypot(v2x, v2y)

			let cornerDamp = 1
			if (l1 > 0.01 && l2 > 0.01) {
				// cosTurn = 1 (straight), 0 (90 deg corner), -1 (hairpin)
				const cosTurn = (v1x * v2x + v1y * v2y) / (l1 * l2)
				if (cosTurn < 0.35) {
					cornerDamp = Math.max(0.08, (cosTurn + 1) / 1.35)
				}
			}

			const w = alpha * cornerDamp
			const avgX = 0.25 * prev.x + 0.5 * pt.x + 0.25 * nxt.x
			const avgY = 0.25 * prev.y + 0.5 * pt.y + 0.25 * nxt.y
			next[i] = {
				x: roundSubPx(pt.x + (avgX - pt.x) * w),
				y: roundSubPx(pt.y + (avgY - pt.y) * w)
			}
		}
		cur = next
	}
	return cur
}

export interface NormalizeLassoOptions {
	smoothing?: number
	shape?: 'lasso' | 'poly-lasso' | 'magnetic-lasso'
	featherPx?: number
	/** Internal flag used during clamp to skip re-smoothing an already normalized loop. */
	preserveVertices?: boolean
}

export function isLassoLikeShape(
	shape: CanvasSelection['shape']
): shape is 'lasso' | 'poly-lasso' | 'magnetic-lasso' {
	return shape === 'lasso' || shape === 'poly-lasso' || shape === 'magnetic-lasso'
}

/**
 * Local Sobel gradient-magnitude snap for Magnetic Edge Lasso: searches a `radiusPx` window around
 * `(x, y)` in an RGBA buffer and snaps onto the strongest nearby luminance/alpha edge if above contrast threshold.
 */
export function snapPointToLocalEdge(
	rgba: Uint8ClampedArray,
	width: number,
	height: number,
	x: number,
	y: number,
	radiusPx = 12,
	minGradient = 24
): SelectionPoint {
	const r = Math.max(2, Math.min(36, Math.round(radiusPx)))
	const cx = Math.round(x)
	const cy = Math.round(y)
	const x0 = Math.max(1, cx - r)
	const x1 = Math.min(width - 2, cx + r)
	const y0 = Math.max(1, cy - r)
	const y1 = Math.min(height - 2, cy + r)
	if (x0 > x1 || y0 > y1) return { x: roundSubPx(x), y: roundSubPx(y) }

	const lumaAt = (px: number, py: number): number => {
		const idx = (py * width + px) * 4
		const a = (rgba[idx + 3] ?? 255) / 255
		return (
			(0.299 * (rgba[idx] ?? 0) + 0.587 * (rgba[idx + 1] ?? 0) + 0.114 * (rgba[idx + 2] ?? 0)) * a
		)
	}

	let bestScore = -1
	let bestX = x
	let bestY = y
	const rSq = r * r

	for (let py = y0; py <= y1; py++) {
		const dy = py - y
		for (let px = x0; px <= x1; px++) {
			const dx = px - x
			const distSq = dx * dx + dy * dy
			if (distSq > rSq) continue
			const gx =
				-lumaAt(px - 1, py - 1) +
				lumaAt(px + 1, py - 1) -
				2 * lumaAt(px - 1, py) +
				2 * lumaAt(px + 1, py) -
				lumaAt(px - 1, py + 1) +
				lumaAt(px + 1, py + 1)
			const gy =
				-lumaAt(px - 1, py - 1) -
				2 * lumaAt(px, py - 1) -
				lumaAt(px + 1, py - 1) +
				lumaAt(px - 1, py + 1) +
				2 * lumaAt(px, py + 1) +
				lumaAt(px + 1, py + 1)
			const mag = Math.hypot(gx, gy) * 0.25
			if (mag < minGradient) continue
			// Mild distance falloff prefers closest strong edge
			const distPenalty = 1 - (Math.sqrt(distSq) / (r + 1)) * 0.35
			const score = mag * distPenalty
			if (score > bestScore) {
				bestScore = score
				bestX = px
				bestY = py
			}
		}
	}

	return { x: roundSubPx(bestX), y: roundSubPx(bestY) }
}

export function normalizeLassoSelection(
	points: SelectionPoint[],
	opts: NormalizeLassoOptions = {}
): CanvasSelection | null {
	if (points.length < 3) return null
	const shape = opts.shape ?? 'lasso'
	const smoothing =
		shape === 'poly-lasso'
			? 0
			: shape === 'magnetic-lasso'
				? Math.max(0, Math.min(0.35, opts.smoothing ?? 0.12))
				: Math.max(0, Math.min(1, opts.smoothing ?? 0.3))
	const featherPx = Math.max(0, Math.min(40, Math.round(opts.featherPx ?? 0)))

	let clean: SelectionPoint[]
	if (opts.preserveVertices) {
		clean = points.map((pt) => ({ x: roundSubPx(pt.x), y: roundSubPx(pt.y) }))
	} else if (shape === 'poly-lasso') {
		clean = []
		for (const pt of points) {
			const x = roundSubPx(pt.x)
			const y = roundSubPx(pt.y)
			const prev = clean[clean.length - 1]
			if (!prev || Math.hypot(x - prev.x, y - prev.y) >= 1) {
				clean.push({ x, y })
			}
		}
		if (clean.length > 3) {
			const first = clean[0]!
			const last = clean[clean.length - 1]!
			if (Math.hypot(last.x - first.x, last.y - first.y) < 1) clean.pop()
		}
	} else {
		clean = smoothLassoPoints(points, smoothing)
	}

	if (clean.length < 3) return null
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const pt of clean) {
		if (pt.x < minX) minX = pt.x
		if (pt.y < minY) minY = pt.y
		if (pt.x > maxX) maxX = pt.x
		if (pt.y > maxY) maxY = pt.y
	}
	const x0 = Math.floor(minX)
	const y0 = Math.floor(minY)
	const width = Math.ceil(maxX) - x0
	const height = Math.ceil(maxY) - y0
	if (width < 2 || height < 2) return null
	return {
		shape,
		x: x0,
		y: y0,
		width,
		height,
		points: clean,
		smoothed: (shape === 'lasso' || shape === 'magnetic-lasso') && smoothing > 0,
		featherPx: featherPx > 0 ? featherPx : undefined
	}
}

function isPointInRing(pts: SelectionPoint[], px: number, py: number): boolean {
	let inside = false
	for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
		const xi = pts[i]!.x
		const yi = pts[i]!.y
		const xj = pts[j]!.x
		const yj = pts[j]!.y
		const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi
		if (intersect) inside = !inside
	}
	return inside
}

export function isPointInSelection(sel: CanvasSelection, px: number, py: number): boolean {
	if (sel.width <= 0 || sel.height <= 0) return false
	if (sel.contourRings && sel.contourRings.length > 0) {
		let inside = false
		for (const ring of sel.contourRings) {
			if (ring.length >= 3 && isPointInRing(ring, px, py)) inside = !inside
		}
		return inside
	}
	if (sel.shape === 'rect') {
		return px >= sel.x && px <= sel.x + sel.width && py >= sel.y && py <= sel.y + sel.height
	}
	if (isLassoLikeShape(sel.shape) && sel.points && sel.points.length >= 3) {
		return isPointInRing(sel.points, px, py)
	}
	const rx = sel.width * 0.5
	const ry = sel.height * 0.5
	const cx = sel.x + rx
	const cy = sel.y + ry
	const nx = (px - cx) / rx
	const ny = (py - cy) / ry
	return nx * nx + ny * ny <= 1
}

export function clampSelectionToCanvas(
	sel: CanvasSelection,
	canvasW: number,
	canvasH: number
): CanvasSelection | null {
	if (sel.shape === 'mask' && sel.maskDataUrl) {
		const x0 = Math.max(0, Math.round(sel.x))
		const y0 = Math.max(0, Math.round(sel.y))
		const x1 = Math.min(canvasW, Math.round(sel.x + sel.width))
		const y1 = Math.min(canvasH, Math.round(sel.y + sel.height))
		const w = x1 - x0
		const h = y1 - y0
		if (w < 1 || h < 1) return null
		return {
			...sel,
			x: x0,
			y: y0,
			width: w,
			height: h
		}
	}
	if (isLassoLikeShape(sel.shape) && sel.points && sel.points.length >= 3) {
		const clamped = sel.points.map((pt) => ({
			x: Math.min(canvasW, Math.max(0, roundSubPx(pt.x))),
			y: Math.min(canvasH, Math.max(0, roundSubPx(pt.y)))
		}))
		const normalized = normalizeLassoSelection(clamped, {
			shape: sel.shape,
			smoothing: sel.smoothed ? 0.3 : 0,
			featherPx: sel.featherPx,
			preserveVertices: true
		})
		if (!normalized) return null
		return {
			...normalized,
			smoothed: sel.smoothed
		}
	}
	const x0 = Math.max(0, Math.round(sel.x))
	const y0 = Math.max(0, Math.round(sel.y))
	const x1 = Math.min(canvasW, Math.round(sel.x + sel.width))
	const y1 = Math.min(canvasH, Math.round(sel.y + sel.height))
	const w = x1 - x0
	const h = y1 - y0
	if (w < 2 || h < 2) return null
	return {
		shape: sel.shape,
		x: x0,
		y: y0,
		width: w,
		height: h,
		...(sel.featherPx ? { featherPx: sel.featherPx } : {})
	}
}

/**
 * Shared path tracer used by BOTH the viewport marching-ants overlay and Canvas2D pixel ops
 * so visual selection curves and cut/fill/mask boundaries match 1:1.
 */
export function traceCanvasSelectionPath(
	ctx: CanvasRenderingContext2D,
	sel: CanvasSelection,
	mapPoint: (x: number, y: number) => { x: number; y: number },
	opts: { openDraft?: boolean } = {}
): void {
	ctx.beginPath()
	if (sel.contourRings && sel.contourRings.length > 0) {
		for (const ring of sel.contourRings) {
			if (ring.length < 3) continue
			const p0 = mapPoint(ring[0]!.x, ring[0]!.y)
			ctx.moveTo(p0.x, p0.y)
			for (let i = 1; i < ring.length; i++) {
				const p = mapPoint(ring[i]!.x, ring[i]!.y)
				ctx.lineTo(p.x, p.y)
			}
			ctx.closePath()
		}
		return
	}
	if (isLassoLikeShape(sel.shape) && sel.points && sel.points.length >= 2) {
		const mapped = sel.points.map((pt) => mapPoint(pt.x, pt.y))
		const n = mapped.length
		const useCurve = Boolean(sel.smoothed) && n >= 3

		if (useCurve && !opts.openDraft) {
			const last = mapped[n - 1]!
			const first = mapped[0]!
			ctx.moveTo((last.x + first.x) * 0.5, (last.y + first.y) * 0.5)
			for (let i = 0; i < n; i++) {
				const cur = mapped[i]!
				const next = mapped[(i + 1) % n]!
				ctx.quadraticCurveTo(cur.x, cur.y, (cur.x + next.x) * 0.5, (cur.y + next.y) * 0.5)
			}
			ctx.closePath()
		} else if (useCurve && opts.openDraft) {
			ctx.moveTo(mapped[0]!.x, mapped[0]!.y)
			for (let i = 1; i < n - 1; i++) {
				const cur = mapped[i]!
				const next = mapped[i + 1]!
				ctx.quadraticCurveTo(cur.x, cur.y, (cur.x + next.x) * 0.5, (cur.y + next.y) * 0.5)
			}
			ctx.lineTo(mapped[n - 1]!.x, mapped[n - 1]!.y)
		} else {
			ctx.moveTo(mapped[0]!.x, mapped[0]!.y)
			for (let i = 1; i < n; i++) {
				ctx.lineTo(mapped[i]!.x, mapped[i]!.y)
			}
			if (!opts.openDraft) ctx.closePath()
		}
		return
	}

	const p0 = mapPoint(sel.x, sel.y)
	const p1 = mapPoint(sel.x + sel.width, sel.y + sel.height)
	const rx = Math.min(p0.x, p1.x)
	const ry = Math.min(p0.y, p1.y)
	const rw = Math.abs(p1.x - p0.x)
	const rh = Math.abs(p1.y - p0.y)
	if (sel.shape === 'ellipse') {
		ctx.ellipse(rx + rw * 0.5, ry + rh * 0.5, rw * 0.5, rh * 0.5, 0, 0, Math.PI * 2)
		ctx.closePath()
	} else {
		ctx.rect(rx, ry, rw, rh)
		ctx.closePath()
	}
}

function toLayerLocalRect(
	sel: CanvasSelection,
	layer: Layer
): { x: number; y: number; width: number; height: number } {
	const sx = layer.scaleX || 1
	const sy = layer.scaleY || 1
	return {
		x: (sel.x - layer.x) / sx,
		y: (sel.y - layer.y) / sy,
		width: sel.width / sx,
		height: sel.height / sy
	}
}

function traceSelectionPath(
	ctx: CanvasRenderingContext2D,
	sel: CanvasSelection,
	layer: Layer,
	offsetX = 0,
	offsetY = 0
): void {
	traceCanvasSelectionPath(ctx, sel, (ax, ay) => {
		const { lx, ly } = artToLayerPx(layer, ax, ay)
		return { x: lx - offsetX, y: ly - offsetY }
	})
}

function maskGrayImageToAlphaCanvas(img: HTMLImageElement): HTMLCanvasElement | null {
	const w = Math.max(1, img.naturalWidth || img.width)
	const h = Math.max(1, img.naturalHeight || img.height)
	const c = document.createElement('canvas')
	c.width = w
	c.height = h
	const ctx = c.getContext('2d')
	if (!ctx) return null
	ctx.drawImage(img, 0, 0, w, h)
	const id = ctx.getImageData(0, 0, w, h)
	const d = id.data
	for (let i = 0; i < d.length; i += 4) {
		const a = Math.round((d[i]! / 255) * d[i + 3]!)
		d[i] = 255
		d[i + 1] = 255
		d[i + 2] = 255
		d[i + 3] = a
	}
	ctx.putImageData(id, 0, 0)
	return c
}

export async function renderSelectionAlphaCanvasAsync(
	width: number,
	height: number,
	sel: CanvasSelection,
	layer: Layer,
	offsetX = 0,
	offsetY = 0,
	fillStyle = '#ffffff'
): Promise<HTMLCanvasElement | null> {
	if (!sel.maskDataUrl) {
		return renderSelectionAlphaCanvas(width, height, sel, layer, offsetX, offsetY, fillStyle)
	}
	const img = await loadImg(sel.maskDataUrl)
	const alphaSrc = maskGrayImageToAlphaCanvas(img)
	if (!alphaSrc) return null

	const canvas = document.createElement('canvas')
	canvas.width = width
	canvas.height = height
	const ctx = canvas.getContext('2d')
	if (!ctx) return null

	const p00 = artToLayerPx(layer, sel.x, sel.y)
	const p10 = artToLayerPx(layer, sel.x + sel.width, sel.y)
	const p01 = artToLayerPx(layer, sel.x, sel.y + sel.height)
	const avgScale = (Math.abs(layer.scaleX || 1) + Math.abs(layer.scaleY || 1)) * 0.5
	const featherLocal = Math.max(0, (sel.featherPx ?? 0) / Math.max(0.1, avgScale))

	ctx.save()
	if (featherLocal > 0.05) {
		ctx.filter = `blur(${featherLocal.toFixed(2)}px)`
	}
	const sw = alphaSrc.width
	const sh = alphaSrc.height
	ctx.transform(
		(p10.lx - p00.lx) / sw,
		(p10.ly - p00.ly) / sw,
		(p01.lx - p00.lx) / sh,
		(p01.ly - p00.ly) / sh,
		p00.lx - offsetX,
		p00.ly - offsetY
	)
	ctx.drawImage(alphaSrc, 0, 0)
	ctx.restore()

	if (fillStyle !== '#ffffff') {
		ctx.save()
		ctx.globalCompositeOperation = 'source-in'
		ctx.fillStyle = fillStyle
		ctx.fillRect(0, 0, width, height)
		ctx.restore()
	}
	return canvas
}

export async function buildSelectionMaskDataUrlAsync(
	sel: CanvasSelection,
	layer: Layer
): Promise<string | null> {
	if (typeof document === 'undefined' || layer.width <= 0 || layer.height <= 0) return null
	if (!sel.maskDataUrl) return buildSelectionMaskDataUrl(sel, layer)
	const w = Math.max(1, Math.round(layer.width))
	const h = Math.max(1, Math.round(layer.height))
	const canvas = document.createElement('canvas')
	canvas.width = w
	canvas.height = h
	const ctx = canvas.getContext('2d')
	if (!ctx) return null
	ctx.fillStyle = '#000000'
	ctx.fillRect(0, 0, w, h)
	const maskLayer = await renderSelectionAlphaCanvasAsync(w, h, sel, layer, 0, 0, '#ffffff')
	if (maskLayer) ctx.drawImage(maskLayer, 0, 0)
	return canvas.toDataURL('image/png')
}

function renderSelectionAlphaCanvas(
	width: number,
	height: number,
	sel: CanvasSelection,
	layer: Layer,
	offsetX = 0,
	offsetY = 0,
	fillStyle = '#ffffff'
): HTMLCanvasElement | null {
	const canvas = document.createElement('canvas')
	canvas.width = width
	canvas.height = height
	const ctx = canvas.getContext('2d')
	if (!ctx) return null
	const avgScale = (Math.abs(layer.scaleX || 1) + Math.abs(layer.scaleY || 1)) * 0.5
	const featherLocal = Math.max(0, (sel.featherPx ?? 0) / Math.max(0.1, avgScale))
	if (featherLocal > 0.05) {
		ctx.filter = `blur(${featherLocal.toFixed(2)}px)`
	}
	ctx.fillStyle = fillStyle
	traceSelectionPath(ctx, sel, layer, offsetX, offsetY)
	ctx.fill()
	ctx.filter = 'none'
	return canvas
}

export function buildSelectionMaskDataUrl(sel: CanvasSelection, layer: Layer): string | null {
	if (typeof document === 'undefined' || layer.width <= 0 || layer.height <= 0) return null
	const w = Math.max(1, Math.round(layer.width))
	const h = Math.max(1, Math.round(layer.height))
	const canvas = document.createElement('canvas')
	canvas.width = w
	canvas.height = h
	const ctx = canvas.getContext('2d')
	if (!ctx) return null
	ctx.fillStyle = '#000000'
	ctx.fillRect(0, 0, w, h)
	const maskLayer = renderSelectionAlphaCanvas(w, h, sel, layer, 0, 0, '#ffffff')
	if (maskLayer) ctx.drawImage(maskLayer, 0, 0)
	return canvas.toDataURL('image/png')
}

function loadImg(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image()
		img.onload = () => resolve(img)
		img.onerror = () => reject(new Error('Failed to load layer image'))
		img.src = src
	})
}

export async function clearLayerSelectionPixels(
	layer: Layer,
	sel: CanvasSelection
): Promise<string | null> {
	if (typeof document === 'undefined' || !layer.srcDataUrl) return null
	const img = await loadImg(layer.srcDataUrl)
	const w = Math.max(1, Math.round(layer.width || img.naturalWidth))
	const h = Math.max(1, Math.round(layer.height || img.naturalHeight))
	const canvas = document.createElement('canvas')
	canvas.width = w
	canvas.height = h
	const ctx = canvas.getContext('2d')
	if (!ctx) return null
	ctx.drawImage(img, 0, 0, w, h)
	const eraseMask = await renderSelectionAlphaCanvasAsync(w, h, sel, layer, 0, 0, '#ffffff')
	if (eraseMask) {
		ctx.save()
		ctx.globalCompositeOperation = 'destination-out'
		ctx.drawImage(eraseMask, 0, 0)
		ctx.restore()
	}
	return canvas.toDataURL('image/png')
}

export async function fillLayerSelectionPixels(
	layer: Layer,
	sel: CanvasSelection,
	fillHex: string,
	opacity = 1
): Promise<string | null> {
	if (typeof document === 'undefined') return null
	const w = Math.max(1, Math.round(layer.width))
	const h = Math.max(1, Math.round(layer.height))
	const canvas = document.createElement('canvas')
	canvas.width = w
	canvas.height = h
	const ctx = canvas.getContext('2d')
	if (!ctx) return null
	if (layer.srcDataUrl) {
		const img = await loadImg(layer.srcDataUrl)
		ctx.drawImage(img, 0, 0, w, h)
	}
	const fillMask = await renderSelectionAlphaCanvasAsync(w, h, sel, layer, 0, 0, fillHex)
	if (fillMask) {
		ctx.save()
		ctx.globalAlpha = Math.min(1, Math.max(0, opacity))
		ctx.drawImage(fillMask, 0, 0)
		ctx.restore()
	}
	return canvas.toDataURL('image/png')
}

export interface LayerSelectionCutoutResult {
	dataUrl: string
	x: number
	y: number
	width: number
	height: number
	localCrop: { lx0: number; ly0: number; cw: number; ch: number; lw: number; lh: number }
}

/** Crops a perception map (normal/depth/segmentation) to match a cutout's exact local rect. */
export async function cropDataUrlToLocalRect(
	dataUrl: string,
	lw: number,
	lh: number,
	lx0: number,
	ly0: number,
	cw: number,
	ch: number
): Promise<string | undefined> {
	if (typeof document === 'undefined' || cw < 1 || ch < 1) return undefined
	try {
		const img = await loadImg(dataUrl)
		const out = document.createElement('canvas')
		out.width = cw
		out.height = ch
		const ctx = out.getContext('2d')
		if (!ctx) return undefined
		ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, -lx0, -ly0, lw, lh)
		return out.toDataURL('image/png')
	} catch {
		return undefined
	}
}

export async function extractLayerSelectionCutout(
	layer: Layer,
	sel: CanvasSelection
): Promise<LayerSelectionCutoutResult | null> {
	if (typeof document === 'undefined' || !layer.srcDataUrl) return null
	const img = await loadImg(layer.srcDataUrl)
	const lw = Math.max(1, Math.round(layer.width || img.naturalWidth))
	const lh = Math.max(1, Math.round(layer.height || img.naturalHeight))
	const avgScale = (Math.abs(layer.scaleX || 1) + Math.abs(layer.scaleY || 1)) * 0.5
	const featherPad = Math.ceil(((sel.featherPx ?? 0) * 2.5) / Math.max(0.1, avgScale))
	const local = toLayerLocalRect(sel, layer)
	const lx0 = Math.max(0, Math.floor(Math.min(local.x, local.x + local.width)) - featherPad)
	const ly0 = Math.max(0, Math.floor(Math.min(local.y, local.y + local.height)) - featherPad)
	const lx1 = Math.min(lw, Math.ceil(Math.max(local.x, local.x + local.width)) + featherPad)
	const ly1 = Math.min(lh, Math.ceil(Math.max(local.y, local.y + local.height)) + featherPad)
	const cw = lx1 - lx0
	const ch = ly1 - ly0
	if (cw < 1 || ch < 1) return null

	const full = document.createElement('canvas')
	full.width = lw
	full.height = lh
	const fctx = full.getContext('2d')
	if (!fctx) return null
	fctx.drawImage(img, 0, 0, lw, lh)

	const out = document.createElement('canvas')
	out.width = cw
	out.height = ch
	const octx = out.getContext('2d')
	if (!octx) return null
	octx.drawImage(full, -lx0, -ly0)
	const cutoutMask = await renderSelectionAlphaCanvasAsync(cw, ch, sel, layer, lx0, ly0, '#ffffff')
	if (cutoutMask) {
		octx.save()
		octx.globalCompositeOperation = 'destination-in'
		octx.drawImage(cutoutMask, 0, 0)
		octx.restore()
	}

	const sx = layer.scaleX || 1
	const sy = layer.scaleY || 1
	return {
		dataUrl: out.toDataURL('image/png'),
		x: Math.round(layer.x + lx0 * sx),
		y: Math.round(layer.y + ly0 * sy),
		width: Math.max(1, Math.round(cw * Math.abs(sx))),
		height: Math.max(1, Math.round(ch * Math.abs(sy))),
		localCrop: { lx0, ly0, cw, ch, lw, lh }
	}
}

export interface WorkspaceSelectionCutoutResult {
	dataUrl: string
	tightDataUrl: string
	width: number
	height: number
	contentBounds: LocalBoundsRect
}

function drawLayerImgInWorkspace(
	ctx: CanvasRenderingContext2D,
	img: HTMLImageElement,
	layer: Layer
): void {
	const lw = Math.max(1, layer.width || img.naturalWidth)
	const lh = Math.max(1, layer.height || img.naturalHeight)
	const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
	const isSimple =
		Math.abs((layer.rotation || 0) % 360) < 0.01 &&
		Math.abs(layer.scaleX - 1) < 1e-3 &&
		Math.abs(layer.scaleY - 1) < 1e-3
	if (isSimple) {
		ctx.drawImage(img, Math.round(layer.x), Math.round(layer.y), lw, lh)
		return
	}
	const cx = layer.x + lw * absSx * 0.5
	const cy = layer.y + lh * absSy * 0.5
	ctx.save()
	ctx.translate(cx, cy)
	if (layer.rotation) ctx.rotate((layer.rotation * Math.PI) / 180)
	ctx.scale(layer.scaleX < 0 ? -absSx : absSx, layer.scaleY < 0 ? -absSy : absSy)
	ctx.drawImage(img, -lw * 0.5, -lh * 0.5, lw, lh)
	ctx.restore()
}

function makeWorkspaceIdentityLayer(cw: number, ch: number): Layer {
	return {
		id: '__workspace__',
		name: '__workspace__',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 0,
		y: 0,
		width: cw,
		height: ch,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskInverted: false,
		maskFeather: 0,
		adjustments: {
			exposure: 0,
			contrast: 0,
			saturation: 0,
			temperature: 0,
			tint: 0,
			vignette: 0
		},
		perception: {}
	}
}

/**
 * Extracts selected pixels from `layer` into a full workspace-aligned paintable canvas
 * (`docWidth × docHeight`, positioned at exact artboard coordinates so subsequent painting
 * never clips at the selection box), plus a tight cropped `tightDataUrl` for OS clipboard
 * export and exact `contentBounds` for tight Move-tool handles!
 */
export async function extractWorkspaceSelectionCutout(
	layer: Layer,
	sel: CanvasSelection,
	docWidth: number,
	docHeight: number
): Promise<WorkspaceSelectionCutoutResult | null> {
	if (typeof document === 'undefined' || !layer.srcDataUrl) return null
	const cw = Math.max(1, Math.round(docWidth))
	const ch = Math.max(1, Math.round(docHeight))
	const img = await loadImg(layer.srcDataUrl)

	const out = document.createElement('canvas')
	out.width = cw
	out.height = ch
	const octx = out.getContext('2d')
	if (!octx) return null
	drawLayerImgInWorkspace(octx, img, layer)

	const maskCanvas = await renderSelectionAlphaCanvasAsync(
		cw,
		ch,
		sel,
		makeWorkspaceIdentityLayer(cw, ch),
		0,
		0,
		'#ffffff'
	)
	if (maskCanvas) {
		octx.save()
		octx.globalCompositeOperation = 'destination-in'
		octx.drawImage(maskCanvas, 0, 0)
		octx.restore()
	}

	const contentBounds = computeCanvasContentBounds(out, cw, ch, 2)
	if (!contentBounds) return null

	const tight = document.createElement('canvas')
	tight.width = contentBounds.width
	tight.height = contentBounds.height
	const tctx = tight.getContext('2d')
	if (tctx) {
		tctx.drawImage(
			out,
			contentBounds.x,
			contentBounds.y,
			contentBounds.width,
			contentBounds.height,
			0,
			0,
			contentBounds.width,
			contentBounds.height
		)
	}

	return {
		dataUrl: out.toDataURL('image/png'),
		tightDataUrl: (tctx ? tight : out).toDataURL('image/png'),
		width: cw,
		height: ch,
		contentBounds
	}
}

/**
 * Aligns an auxiliary map (normal/depth/albedo/etc.) to the workspace canvas and clips it
 * to the active selection so 3D relighting on workspace-sized cutouts stays 1:1 aligned.
 */
export async function maskDataUrlToWorkspaceSelection(
	url: string,
	layer: Layer,
	sel: CanvasSelection,
	docWidth: number,
	docHeight: number
): Promise<string | undefined> {
	if (typeof document === 'undefined' || !url) return undefined
	try {
		const cw = Math.max(1, Math.round(docWidth))
		const ch = Math.max(1, Math.round(docHeight))
		const img = await loadImg(url)
		const out = document.createElement('canvas')
		out.width = cw
		out.height = ch
		const octx = out.getContext('2d')
		if (!octx) return undefined
		drawLayerImgInWorkspace(octx, img, layer)
		const maskCanvas = await renderSelectionAlphaCanvasAsync(
			cw,
			ch,
			sel,
			makeWorkspaceIdentityLayer(cw, ch),
			0,
			0,
			'#ffffff'
		)
		if (maskCanvas) {
			octx.save()
			octx.globalCompositeOperation = 'destination-in'
			octx.drawImage(maskCanvas, 0, 0)
			octx.restore()
		}
		return out.toDataURL('image/png')
	} catch {
		return undefined
	}
}

/**
 * Extracts the flattened visible composite inside `sel` into a workspace-aligned paintable
 * cutout + tight OS clipboard PNG (for Ctrl+Shift+C Copy Merged with active selection).
 */
export async function extractMergedSelectionCutout(
	compositeDataUrl: string,
	sel: CanvasSelection,
	docWidth: number,
	docHeight: number
): Promise<WorkspaceSelectionCutoutResult | null> {
	if (typeof document === 'undefined' || !compositeDataUrl) return null
	const cw = Math.max(1, Math.round(docWidth))
	const ch = Math.max(1, Math.round(docHeight))
	const img = await loadImg(compositeDataUrl)

	const out = document.createElement('canvas')
	out.width = cw
	out.height = ch
	const octx = out.getContext('2d')
	if (!octx) return null
	octx.drawImage(img, 0, 0, cw, ch)

	const maskCanvas = await renderSelectionAlphaCanvasAsync(
		cw,
		ch,
		sel,
		makeWorkspaceIdentityLayer(cw, ch),
		0,
		0,
		'#ffffff'
	)
	if (maskCanvas) {
		octx.save()
		octx.globalCompositeOperation = 'destination-in'
		octx.drawImage(maskCanvas, 0, 0)
		octx.restore()
	}

	const contentBounds = computeCanvasContentBounds(out, cw, ch, 2)
	if (!contentBounds) return null

	const tight = document.createElement('canvas')
	tight.width = contentBounds.width
	tight.height = contentBounds.height
	const tctx = tight.getContext('2d')
	if (tctx) {
		tctx.drawImage(
			out,
			contentBounds.x,
			contentBounds.y,
			contentBounds.width,
			contentBounds.height,
			0,
			0,
			contentBounds.width,
			contentBounds.height
		)
	}

	return {
		dataUrl: out.toDataURL('image/png'),
		tightDataUrl: (tctx ? tight : out).toDataURL('image/png'),
		width: cw,
		height: ch,
		contentBounds
	}
}
