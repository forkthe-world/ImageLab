// Selection Geometry & Pixel Operations
// -------------------------------------
// Description: Pure selection math (rect/ellipse/lasso normalization, hit-testing, clamping) and
// Canvas2D layer operations (mask generation, clear, fill, layer-via-copy cutout).

import type { CanvasSelection, Layer, SelectionPoint } from './types'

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

export function normalizeLassoSelection(points: SelectionPoint[]): CanvasSelection | null {
	if (points.length < 3) return null
	const deduped: SelectionPoint[] = []
	for (const pt of points) {
		const rx = Math.round(pt.x)
		const ry = Math.round(pt.y)
		const prev = deduped[deduped.length - 1]
		if (!prev || Math.hypot(rx - prev.x, ry - prev.y) >= 2) {
			deduped.push({ x: rx, y: ry })
		}
	}
	if (deduped.length < 3) return null
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const pt of deduped) {
		if (pt.x < minX) minX = pt.x
		if (pt.y < minY) minY = pt.y
		if (pt.x > maxX) maxX = pt.x
		if (pt.y > maxY) maxY = pt.y
	}
	const width = maxX - minX
	const height = maxY - minY
	if (width < 2 || height < 2) return null
	return { shape: 'lasso', x: minX, y: minY, width, height, points: deduped }
}

export function isPointInSelection(sel: CanvasSelection, px: number, py: number): boolean {
	if (sel.width <= 0 || sel.height <= 0) return false
	if (sel.shape === 'rect') {
		return px >= sel.x && px <= sel.x + sel.width && py >= sel.y && py <= sel.y + sel.height
	}
	if (sel.shape === 'lasso' && sel.points && sel.points.length >= 3) {
		let inside = false
		const pts = sel.points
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
	if (sel.shape === 'lasso' && sel.points && sel.points.length >= 3) {
		const clamped = sel.points.map((pt) => ({
			x: Math.min(canvasW, Math.max(0, Math.round(pt.x))),
			y: Math.min(canvasH, Math.max(0, Math.round(pt.y)))
		}))
		return normalizeLassoSelection(clamped)
	}
	const x0 = Math.max(0, Math.round(sel.x))
	const y0 = Math.max(0, Math.round(sel.y))
	const x1 = Math.min(canvasW, Math.round(sel.x + sel.width))
	const y1 = Math.min(canvasH, Math.round(sel.y + sel.height))
	const w = x1 - x0
	const h = y1 - y0
	if (w < 2 || h < 2) return null
	return { shape: sel.shape, x: x0, y: y0, width: w, height: h }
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
	const sx = layer.scaleX || 1
	const sy = layer.scaleY || 1
	ctx.beginPath()
	if (sel.shape === 'lasso' && sel.points && sel.points.length >= 3) {
		const first = sel.points[0]!
		ctx.moveTo((first.x - layer.x) / sx - offsetX, (first.y - layer.y) / sy - offsetY)
		for (let i = 1; i < sel.points.length; i++) {
			const pt = sel.points[i]!
			ctx.lineTo((pt.x - layer.x) / sx - offsetX, (pt.y - layer.y) / sy - offsetY)
		}
	} else {
		const local = toLayerLocalRect(sel, layer)
		const x = local.x - offsetX
		const y = local.y - offsetY
		if (sel.shape === 'ellipse') {
			ctx.ellipse(
				x + local.width * 0.5,
				y + local.height * 0.5,
				Math.abs(local.width) * 0.5,
				Math.abs(local.height) * 0.5,
				0,
				0,
				Math.PI * 2
			)
		} else {
			ctx.rect(x, y, local.width, local.height)
		}
	}
	ctx.closePath()
}

export function buildSelectionMaskDataUrl(sel: CanvasSelection, layer: Layer): string | null {
	if (typeof document === 'undefined' || layer.width <= 0 || layer.height <= 0) return null
	const canvas = document.createElement('canvas')
	canvas.width = Math.max(1, Math.round(layer.width))
	canvas.height = Math.max(1, Math.round(layer.height))
	const ctx = canvas.getContext('2d')
	if (!ctx) return null
	ctx.fillStyle = '#000000'
	ctx.fillRect(0, 0, canvas.width, canvas.height)
	ctx.fillStyle = '#ffffff'
	traceSelectionPath(ctx, sel, layer)
	ctx.fill()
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
	ctx.save()
	traceSelectionPath(ctx, sel, layer)
	ctx.clip()
	ctx.clearRect(0, 0, w, h)
	ctx.restore()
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
	ctx.save()
	ctx.globalAlpha = Math.min(1, Math.max(0, opacity))
	ctx.fillStyle = fillHex
	traceSelectionPath(ctx, sel, layer)
	ctx.fill()
	ctx.restore()
	return canvas.toDataURL('image/png')
}

export async function extractLayerSelectionCutout(
	layer: Layer,
	sel: CanvasSelection
): Promise<{ dataUrl: string; x: number; y: number; width: number; height: number } | null> {
	if (typeof document === 'undefined' || !layer.srcDataUrl) return null
	const img = await loadImg(layer.srcDataUrl)
	const lw = Math.max(1, Math.round(layer.width || img.naturalWidth))
	const lh = Math.max(1, Math.round(layer.height || img.naturalHeight))
	const local = toLayerLocalRect(sel, layer)
	const lx0 = Math.max(0, Math.floor(Math.min(local.x, local.x + local.width)))
	const ly0 = Math.max(0, Math.floor(Math.min(local.y, local.y + local.height)))
	const lx1 = Math.min(lw, Math.ceil(Math.max(local.x, local.x + local.width)))
	const ly1 = Math.min(lh, Math.ceil(Math.max(local.y, local.y + local.height)))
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
	octx.save()
	traceSelectionPath(octx, sel, layer, lx0, ly0)
	octx.clip()
	octx.drawImage(full, -lx0, -ly0)
	octx.restore()

	const sx = layer.scaleX || 1
	const sy = layer.scaleY || 1
	return {
		dataUrl: out.toDataURL('image/png'),
		x: Math.round(layer.x + lx0 * sx),
		y: Math.round(layer.y + ly0 * sy),
		width: Math.max(1, Math.round(cw * Math.abs(sx))),
		height: Math.max(1, Math.round(ch * Math.abs(sy)))
	}
}
