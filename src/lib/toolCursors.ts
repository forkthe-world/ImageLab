// Custom Atelier Tool Cursors
// ---------------------------
// Description: Maps each studio ToolId to its Atelier frosted-glass icon, calibrated hotspot,
// and offscreen 26x26 CSS cursor renderer (with variant badges & SSR-safe fallbacks).

import type { ToolId } from './types'

export type ToolCursorVariant = 'default' | 'grabbing' | 'zoom-out'

export interface ToolCursorSpec {
	icon: string
	hxRatio: number
	hyRatio: number
	fallback: string
	mode: 'css' | 'canvas-brush'
	badge?: 'crosshair' | 'zoom'
}

export const TOOL_CURSOR_SPEC: Record<ToolId, ToolCursorSpec> = {
	select: { icon: 'select', hxRatio: 0.41, hyRatio: 0.37, fallback: 'default', mode: 'css' },
	marquee: { icon: 'shape', hxRatio: 0.5, hyRatio: 0.5, fallback: 'crosshair', mode: 'css' },
	crop: { icon: 'shape', hxRatio: 0.5, hyRatio: 0.5, fallback: 'crosshair', mode: 'css' },
	hand: { icon: 'hand', hxRatio: 0.5, hyRatio: 0.5, fallback: 'grab', mode: 'css' },
	zoom: {
		icon: 'zoom',
		hxRatio: 0.38,
		hyRatio: 0.38,
		fallback: 'zoom-in',
		mode: 'css',
		badge: 'zoom'
	},
	eyedropper: {
		icon: 'eyedropper',
		hxRatio: 0.22,
		hyRatio: 0.86,
		fallback: 'crosshair',
		mode: 'css'
	},
	cutout: { icon: 'cutout', hxRatio: 0.5, hyRatio: 0.5, fallback: 'crosshair', mode: 'css' },
	text: { icon: 'text', hxRatio: 0.5, hyRatio: 0.5, fallback: 'text', mode: 'css' },
	light: { icon: 'light', hxRatio: 0.5, hyRatio: 0.5, fallback: 'grab', mode: 'css' },
	shape: {
		icon: 'shape',
		hxRatio: 0.18,
		hyRatio: 0.18,
		fallback: 'crosshair',
		mode: 'css',
		badge: 'crosshair'
	},
	wipe: { icon: 'wipe', hxRatio: 0.5, hyRatio: 0.5, fallback: 'col-resize', mode: 'css' },
	paint: { icon: 'paint', hxRatio: 0.12, hyRatio: 0.88, fallback: 'none', mode: 'canvas-brush' },
	'mask-brush': {
		icon: 'mask-brush',
		hxRatio: 0.12,
		hyRatio: 0.88,
		fallback: 'none',
		mode: 'canvas-brush'
	},
	'mask-eraser': {
		icon: 'mask-eraser',
		hxRatio: 0.2,
		hyRatio: 0.84,
		fallback: 'none',
		mode: 'canvas-brush'
	},
	doodle: { icon: 'doodle', hxRatio: 0.14, hyRatio: 0.86, fallback: 'none', mode: 'canvas-brush' }
}

const CURSOR_SIZE = 26
const imageCache = new Map<string, HTMLImageElement>()
const pendingCallbacks = new Map<string, Set<() => void>>()
const cssCursorCache = new Map<string, string>()

export function computeCursorHotspot(
	size: number,
	hxRatio: number,
	hyRatio: number
): { x: number; y: number } {
	const maxIdx = Math.max(0, size - 1)
	const x = Math.max(0, Math.min(maxIdx, Math.round(size * hxRatio)))
	const y = Math.max(0, Math.min(maxIdx, Math.round(size * hyRatio)))
	return { x, y }
}

export function buildCssCursorValue(
	dataUrl: string,
	hx: number,
	hy: number,
	fallback: string
): string {
	return `url("${dataUrl}") ${hx} ${hy}, ${fallback}`
}

export function getLoadedToolIconImage(
	tool: ToolId,
	onReady?: () => void
): HTMLImageElement | null {
	if (typeof Image === 'undefined') return null
	const spec = TOOL_CURSOR_SPEC[tool]
	const key = spec.icon
	const existing = imageCache.get(key)
	if (existing) {
		if (existing.complete && existing.naturalWidth > 0) return existing
		if (onReady) {
			let set = pendingCallbacks.get(key)
			if (!set) {
				set = new Set()
				pendingCallbacks.set(key, set)
			}
			set.add(onReady)
		}
		return null
	}

	const img = new Image()
	imageCache.set(key, img)
	if (onReady) {
		const set = new Set<() => void>()
		set.add(onReady)
		pendingCallbacks.set(key, set)
	}
	img.onload = () => {
		const waiters = pendingCallbacks.get(key)
		pendingCallbacks.delete(key)
		if (waiters) {
			for (const cb of waiters) cb()
		}
	}
	img.onerror = () => {
		pendingCallbacks.delete(key)
	}
	img.src = `/icons/atelier/${key}.png`
	return img.complete && img.naturalWidth > 0 ? img : null
}

function getFallbackCursor(tool: ToolId, variant: ToolCursorVariant): string {
	if (tool === 'hand' && variant === 'grabbing') return 'grabbing'
	if (tool === 'zoom' && variant === 'zoom-out') return 'zoom-out'
	return TOOL_CURSOR_SPEC[tool].fallback
}

function drawContrastCrosshair(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
	ctx.save()
	ctx.lineCap = 'round'
	ctx.strokeStyle = 'rgba(15, 11, 8, 0.75)'
	ctx.lineWidth = 3
	ctx.beginPath()
	ctx.moveTo(cx - 4, cy)
	ctx.lineTo(cx + 4, cy)
	ctx.moveTo(cx, cy - 4)
	ctx.lineTo(cx, cy + 4)
	ctx.stroke()

	ctx.strokeStyle = '#f5efe6'
	ctx.lineWidth = 1.4
	ctx.beginPath()
	ctx.moveTo(cx - 4, cy)
	ctx.lineTo(cx + 4, cy)
	ctx.moveTo(cx, cy - 4)
	ctx.lineTo(cx, cy + 4)
	ctx.stroke()
	ctx.restore()
}

function drawZoomSymbol(
	ctx: CanvasRenderingContext2D,
	cx: number,
	cy: number,
	zoomOut: boolean
): void {
	ctx.save()
	ctx.lineCap = 'round'
	ctx.strokeStyle = 'rgba(15, 11, 8, 0.75)'
	ctx.lineWidth = 2.6
	ctx.beginPath()
	ctx.moveTo(cx - 3, cy)
	ctx.lineTo(cx + 3, cy)
	if (!zoomOut) {
		ctx.moveTo(cx, cy - 3)
		ctx.lineTo(cx, cy + 3)
	}
	ctx.stroke()

	ctx.strokeStyle = '#c4681e'
	ctx.lineWidth = 1.3
	ctx.beginPath()
	ctx.moveTo(cx - 3, cy)
	ctx.lineTo(cx + 3, cy)
	if (!zoomOut) {
		ctx.moveTo(cx, cy - 3)
		ctx.lineTo(cx, cy + 3)
	}
	ctx.stroke()
	ctx.restore()
}

export function getToolCssCursor(
	tool: ToolId,
	variant: ToolCursorVariant = 'default',
	onReady?: () => void
): string {
	const fallback = getFallbackCursor(tool, variant)
	if (typeof document === 'undefined' || typeof Image === 'undefined') {
		return fallback
	}

	const spec = TOOL_CURSOR_SPEC[tool]
	if (spec.mode === 'canvas-brush') return 'none'

	const cacheKey = `${tool}:${variant}`
	const cached = cssCursorCache.get(cacheKey)
	if (cached) return cached

	const img = getLoadedToolIconImage(tool, onReady)
	if (!img) return fallback

	const canvas = document.createElement('canvas')
	canvas.width = CURSOR_SIZE
	canvas.height = CURSOR_SIZE
	const ctx = canvas.getContext('2d')
	if (!ctx) return fallback

	ctx.save()
	ctx.shadowColor = 'rgba(15, 11, 8, 0.55)'
	ctx.shadowBlur = 2
	ctx.shadowOffsetX = 0
	ctx.shadowOffsetY = 1

	if (spec.badge === 'crosshair') {
		ctx.drawImage(img, 8, 8, 18, 18)
		ctx.restore()
		drawContrastCrosshair(ctx, 5, 5)
	} else if (tool === 'hand' && variant === 'grabbing') {
		ctx.translate(CURSOR_SIZE / 2, CURSOR_SIZE / 2)
		ctx.rotate((-8 * Math.PI) / 180)
		ctx.scale(0.88, 0.88)
		ctx.drawImage(img, -CURSOR_SIZE / 2, -CURSOR_SIZE / 2, CURSOR_SIZE, CURSOR_SIZE)
		ctx.restore()
	} else {
		ctx.drawImage(img, 0, 0, CURSOR_SIZE, CURSOR_SIZE)
		ctx.restore()
		if (spec.badge === 'zoom') {
			drawZoomSymbol(ctx, 10, 10, variant === 'zoom-out')
		}
	}

	const { x: hx, y: hy } = computeCursorHotspot(CURSOR_SIZE, spec.hxRatio, spec.hyRatio)
	const value = buildCssCursorValue(canvas.toDataURL('image/png'), hx, hy, fallback)
	cssCursorCache.set(cacheKey, value)
	return value
}
