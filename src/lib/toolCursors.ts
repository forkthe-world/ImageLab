// Custom Atelier Tool Cursors
// ---------------------------
// Description: Maps each studio ToolId to its Atelier frosted-glass icon, calibrated hotspot,
// and progressive-resampled HiDPI (1x/2x image-set) CSS cursor renderer with safe margin padding.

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
	'direct-select': {
		icon: 'direct-select',
		hxRatio: 0.16,
		hyRatio: 0.14,
		fallback: 'default',
		mode: 'css'
	},
	marquee: {
		icon: 'marquee',
		hxRatio: 0.18,
		hyRatio: 0.18,
		fallback: 'crosshair',
		mode: 'css',
		badge: 'crosshair'
	},
	lasso: {
		icon: 'lasso',
		hxRatio: 0.18,
		hyRatio: 0.18,
		fallback: 'crosshair',
		mode: 'css',
		badge: 'crosshair'
	},
	'smart-select': {
		icon: 'smart-select',
		hxRatio: 0.18,
		hyRatio: 0.18,
		fallback: 'crosshair',
		mode: 'css',
		badge: 'crosshair'
	},
	crop: {
		icon: 'crop',
		hxRatio: 0.18,
		hyRatio: 0.18,
		fallback: 'crosshair',
		mode: 'css',
		badge: 'crosshair'
	},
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
	text: { icon: 'text', hxRatio: 0.5, hyRatio: 0.5, fallback: 'text', mode: 'css' },
	'touch-type': { icon: 'text', hxRatio: 0.5, hyRatio: 0.5, fallback: 'pointer', mode: 'css' },
	'symbol-sprayer': {
		icon: 'paint',
		hxRatio: 0.5,
		hyRatio: 0.5,
		fallback: 'crosshair',
		mode: 'canvas-brush'
	},
	artboard: {
		icon: 'crop',
		hxRatio: 0.18,
		hyRatio: 0.18,
		fallback: 'crosshair',
		mode: 'css',
		badge: 'crosshair'
	},
	'perspective-grid': {
		icon: 'select',
		hxRatio: 0.41,
		hyRatio: 0.37,
		fallback: 'crosshair',
		mode: 'css'
	},
	graph: {
		icon: 'shape',
		hxRatio: 0.18,
		hyRatio: 0.18,
		fallback: 'crosshair',
		mode: 'css',
		badge: 'crosshair'
	},
	light: { icon: 'light', hxRatio: 0.5, hyRatio: 0.5, fallback: 'grab', mode: 'css' },
	pen: {
		icon: 'doodle',
		hxRatio: 0.14,
		hyRatio: 0.86,
		fallback: 'crosshair',
		mode: 'css'
	},
	shape: {
		icon: 'shape',
		hxRatio: 0.18,
		hyRatio: 0.18,
		fallback: 'crosshair',
		mode: 'css',
		badge: 'crosshair'
	},
	'shape-builder': {
		icon: 'select',
		hxRatio: 0.41,
		hyRatio: 0.37,
		fallback: 'crosshair',
		mode: 'css',
		badge: 'crosshair'
	},
	width: {
		icon: 'direct-select',
		hxRatio: 0.16,
		hyRatio: 0.14,
		fallback: 'crosshair',
		mode: 'css'
	},
	blend: {
		icon: 'select',
		hxRatio: 0.41,
		hyRatio: 0.37,
		fallback: 'crosshair',
		mode: 'css'
	},
	mesh: {
		icon: 'fill',
		hxRatio: 0.18,
		hyRatio: 0.18,
		fallback: 'crosshair',
		mode: 'css',
		badge: 'crosshair'
	},
	'live-paint': {
		icon: 'fill',
		hxRatio: 0.18,
		hyRatio: 0.18,
		fallback: 'crosshair',
		mode: 'css',
		badge: 'crosshair'
	},
	intertwine: {
		icon: 'lasso',
		hxRatio: 0.18,
		hyRatio: 0.18,
		fallback: 'crosshair',
		mode: 'css'
	},
	fill: {
		icon: 'fill',
		hxRatio: 0.18,
		hyRatio: 0.18,
		fallback: 'crosshair',
		mode: 'css',
		badge: 'crosshair'
	},
	'pixel-pencil': {
		icon: 'pixel-pencil',
		hxRatio: 0.14,
		hyRatio: 0.88,
		fallback: 'crosshair',
		mode: 'css'
	},
	heal: { icon: 'heal', hxRatio: 0.5, hyRatio: 0.5, fallback: 'none', mode: 'canvas-brush' },
	clone: {
		icon: 'clone-stamp',
		hxRatio: 0.5,
		hyRatio: 0.5,
		fallback: 'none',
		mode: 'canvas-brush'
	},
	'tone-brush': {
		icon: 'tone-brush',
		hxRatio: 0.5,
		hyRatio: 0.5,
		fallback: 'none',
		mode: 'canvas-brush'
	},
	paint: { icon: 'paint', hxRatio: 0.12, hyRatio: 0.88, fallback: 'none', mode: 'canvas-brush' },
	eraser: {
		icon: 'mask-eraser',
		hxRatio: 0.2,
		hyRatio: 0.84,
		fallback: 'none',
		mode: 'canvas-brush'
	}
}

const ICON_SIZE = 18
const CURSOR_PAD = 3
const CURSOR_CANVAS_SIZE = ICON_SIZE + CURSOR_PAD * 2 // 24x24 logical px (48x48 @2x)
const imageCache = new Map<string, HTMLImageElement>()
const pendingCallbacks = new Map<string, Set<() => void>>()
const cssCursorCache = new Map<string, string>()
let cachedImageSetSupport: boolean | null = null

function supportsCursorImageSet(): boolean {
	if (cachedImageSetSupport !== null) return cachedImageSetSupport
	if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') {
		cachedImageSetSupport = false
		return false
	}
	cachedImageSetSupport = CSS.supports(
		'cursor',
		'image-set(url("data:image/png;base64,AA==") 1x, url("data:image/png;base64,AA==") 2x) 0 0, auto'
	)
	return cachedImageSetSupport
}

/**
 * Progressive 2x step-down canvas resample so shrinking 64px+ Atelier icons down to 18px/36px
 * avoids single-pass bilinear stair-stepping and crunchy borders.
 */
function stepDownImage(img: HTMLImageElement, targetW: number, targetH: number): HTMLCanvasElement {
	let curW = Math.max(1, img.naturalWidth || img.width)
	let curH = Math.max(1, img.naturalHeight || img.height)
	let src: CanvasImageSource = img

	while (curW * 0.5 > targetW && curH * 0.5 > targetH) {
		const nextW = Math.max(targetW, Math.round(curW * 0.5))
		const nextH = Math.max(targetH, Math.round(curH * 0.5))
		const step = document.createElement('canvas')
		step.width = nextW
		step.height = nextH
		const sctx = step.getContext('2d')!
		sctx.imageSmoothingEnabled = true
		sctx.imageSmoothingQuality = 'high'
		sctx.drawImage(src, 0, 0, nextW, nextH)
		src = step
		curW = nextW
		curH = nextH
	}

	const out = document.createElement('canvas')
	out.width = targetW
	out.height = targetH
	const octx = out.getContext('2d')!
	octx.imageSmoothingEnabled = true
	octx.imageSmoothingQuality = 'high'
	octx.drawImage(src, 0, 0, targetW, targetH)
	return out
}

export function buildHiDpiCssCursorValue(
	url1x: string,
	url2x: string,
	hx: number,
	hy: number,
	fallback: string
): string {
	return `image-set(url("${url1x}") 1x, url("${url2x}") 2x) ${hx} ${hy}, ${fallback}`
}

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
	ctx.lineWidth = 2.4
	ctx.beginPath()
	ctx.moveTo(cx - 3, cy)
	ctx.lineTo(cx + 3, cy)
	ctx.moveTo(cx, cy - 3)
	ctx.lineTo(cx, cy + 3)
	ctx.stroke()

	ctx.strokeStyle = '#f5efe6'
	ctx.lineWidth = 1.2
	ctx.beginPath()
	ctx.moveTo(cx - 3, cy)
	ctx.lineTo(cx + 3, cy)
	ctx.moveTo(cx, cy - 3)
	ctx.lineTo(cx, cy + 3)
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
	ctx.lineWidth = 2.2
	ctx.beginPath()
	ctx.moveTo(cx - 2.2, cy)
	ctx.lineTo(cx + 2.2, cy)
	if (!zoomOut) {
		ctx.moveTo(cx, cy - 2.2)
		ctx.lineTo(cx, cy + 2.2)
	}
	ctx.stroke()

	ctx.strokeStyle = '#c4681e'
	ctx.lineWidth = 1.1
	ctx.beginPath()
	ctx.moveTo(cx - 2.2, cy)
	ctx.lineTo(cx + 2.2, cy)
	if (!zoomOut) {
		ctx.moveTo(cx, cy - 2.2)
		ctx.lineTo(cx, cy + 2.2)
	}
	ctx.stroke()
	ctx.restore()
}

function renderCursorBitmap(
	img: HTMLImageElement,
	tool: ToolId,
	spec: ToolCursorSpec,
	variant: ToolCursorVariant,
	scale: 1 | 2
): string {
	const canvas = document.createElement('canvas')
	canvas.width = CURSOR_CANVAS_SIZE * scale
	canvas.height = CURSOR_CANVAS_SIZE * scale
	const ctx = canvas.getContext('2d')
	if (!ctx) return ''

	ctx.save()
	ctx.scale(scale, scale)
	ctx.imageSmoothingEnabled = true
	ctx.imageSmoothingQuality = 'high'

	if (spec.badge === 'crosshair') {
		const badgeIconSize = 13
		const resampled = stepDownImage(img, badgeIconSize * scale, badgeIconSize * scale)
		ctx.drawImage(resampled, CURSOR_PAD + 5, CURSOR_PAD + 5, badgeIconSize, badgeIconSize)
		ctx.restore()
		ctx.save()
		ctx.scale(scale, scale)
		drawContrastCrosshair(ctx, CURSOR_PAD + 3, CURSOR_PAD + 3)
		ctx.restore()
	} else if (tool === 'hand' && variant === 'grabbing') {
		const resampled = stepDownImage(img, ICON_SIZE * scale, ICON_SIZE * scale)
		const center = CURSOR_CANVAS_SIZE * 0.5
		ctx.translate(center, center)
		ctx.rotate((-8 * Math.PI) / 180)
		ctx.scale(0.88, 0.88)
		ctx.drawImage(resampled, -ICON_SIZE * 0.5, -ICON_SIZE * 0.5, ICON_SIZE, ICON_SIZE)
		ctx.restore()
	} else {
		const resampled = stepDownImage(img, ICON_SIZE * scale, ICON_SIZE * scale)
		ctx.drawImage(resampled, CURSOR_PAD, CURSOR_PAD, ICON_SIZE, ICON_SIZE)
		ctx.restore()
		if (spec.badge === 'zoom') {
			ctx.save()
			ctx.scale(scale, scale)
			drawZoomSymbol(ctx, CURSOR_PAD + 7, CURSOR_PAD + 7, variant === 'zoom-out')
			ctx.restore()
		}
	}

	return canvas.toDataURL('image/png')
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

	const url1x = renderCursorBitmap(img, tool, spec, variant, 1)
	if (!url1x) return fallback

	const hx =
		spec.badge === 'crosshair'
			? CURSOR_PAD + 3
			: CURSOR_PAD + computeCursorHotspot(ICON_SIZE, spec.hxRatio, spec.hyRatio).x
	const hy =
		spec.badge === 'crosshair'
			? CURSOR_PAD + 3
			: CURSOR_PAD + computeCursorHotspot(ICON_SIZE, spec.hxRatio, spec.hyRatio).y

	const value = supportsCursorImageSet()
		? buildHiDpiCssCursorValue(
				url1x,
				renderCursorBitmap(img, tool, spec, variant, 2),
				hx,
				hy,
				fallback
			)
		: buildCssCursorValue(url1x, hx, hy, fallback)

	cssCursorCache.set(cacheKey, value)
	return value
}
