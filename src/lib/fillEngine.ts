// Interactive Gradient & CIELAB Flood-Fill Engine
// -----------------------------------------------
// Description: Multi-stop Linear, Radial, and Angular/Conic gradient renderer (with
// triangular dither to eliminate 8-bit banding), warm Atelier presets (zero purple),
// and perceptual CIELAB flood-fill supporting solid color or Custom Pattern swatches.

import { computeSmartWandAlpha } from './smartSelect/tier0'
import type { GradientKind, GradientSpec, GradientStop } from './types'

export interface GradientPreset {
	id: string
	name: string
	stops: GradientStop[]
}

/** Curated warm Atelier gradient presets — strictly zero purple/violet. */
export const ATELIER_GRADIENT_PRESETS: ReadonlyArray<GradientPreset> = [
	{
		id: 'burnished-copper',
		name: 'Burnished Copper',
		stops: [
			{ offset: 0, color: '#c4681e', opacity: 1 },
			{ offset: 1, color: '#201815', opacity: 1 }
		]
	},
	{
		id: 'papier-ecru-fog',
		name: 'Papier Écru Fog',
		stops: [
			{ offset: 0, color: '#f9f6f1', opacity: 1 },
			{ offset: 0.55, color: '#e6dccf', opacity: 1 },
			{ offset: 1, color: '#b7a692', opacity: 1 }
		]
	},
	{
		id: 'terracotta-dusk',
		name: 'Terracotta Dusk',
		stops: [
			{ offset: 0, color: '#e8a863', opacity: 1 },
			{ offset: 0.5, color: '#c4681e', opacity: 1 },
			{ offset: 1, color: '#4a2515', opacity: 1 }
		]
	},
	{
		id: 'darkroom-espresso',
		name: 'Darkroom Espresso',
		stops: [
			{ offset: 0, color: '#3a2c24', opacity: 1 },
			{ offset: 1, color: '#130f0c', opacity: 1 }
		]
	},
	{
		id: 'sage-mist',
		name: 'Sage Mist',
		stops: [
			{ offset: 0, color: '#dde5d7', opacity: 1 },
			{ offset: 0.5, color: '#7b9176', opacity: 1 },
			{ offset: 1, color: '#2e3a2f', opacity: 1 }
		]
	},
	{
		id: 'copper-fade',
		name: 'Copper → Transparent',
		stops: [
			{ offset: 0, color: '#c4681e', opacity: 1 },
			{ offset: 1, color: '#c4681e', opacity: 0 }
		]
	}
]

export function hexToRgbTuple(hex: string): [number, number, number] {
	const cleaned = hex.trim().replace(/^#/, '')
	const full =
		cleaned.length === 3
			? cleaned
					.split('')
					.map((c) => c + c)
					.join('')
			: cleaned.padEnd(6, '0').slice(0, 6)
	const n = Number.parseInt(full, 16)
	if (!Number.isFinite(n)) return [196, 104, 30]
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function normalizeGradientStops(stops: GradientStop[], reverse = false): GradientStop[] {
	const fallback: GradientStop[] =
		stops.length >= 2
			? stops
			: [
					{ offset: 0, color: '#c4681e', opacity: 1 },
					{ offset: 1, color: '#201815', opacity: 1 }
				]
	const mapped = fallback.map((s) => {
		const rawOff = Math.max(0, Math.min(1, s.offset))
		return {
			offset: reverse ? 1 - rawOff : rawOff,
			color: s.color,
			opacity: s.opacity === undefined ? 1 : Math.max(0, Math.min(1, s.opacity))
		}
	})
	mapped.sort((a, b) => a.offset - b.offset)
	return mapped
}

export function sampleGradientStopsRgba(
	stops: GradientStop[],
	tRaw: number,
	reverse = false
): [number, number, number, number] {
	const norm = normalizeGradientStops(stops, reverse)
	const t = Math.max(0, Math.min(1, tRaw))
	if (t <= norm[0]!.offset) {
		const [r, g, b] = hexToRgbTuple(norm[0]!.color)
		return [r, g, b, Math.round((norm[0]!.opacity ?? 1) * 255)]
	}
	const last = norm[norm.length - 1]!
	if (t >= last.offset) {
		const [r, g, b] = hexToRgbTuple(last.color)
		return [r, g, b, Math.round((last.opacity ?? 1) * 255)]
	}
	for (let i = 0; i < norm.length - 1; i++) {
		const a = norm[i]!
		const b = norm[i + 1]!
		if (t >= a.offset && t <= b.offset) {
			const span = Math.max(1e-6, b.offset - a.offset)
			const f = (t - a.offset) / span
			const [ar, ag, ab] = hexToRgbTuple(a.color)
			const [br, bg, bb] = hexToRgbTuple(b.color)
			const aa = a.opacity ?? 1
			const ba = b.opacity ?? 1
			return [
				Math.round(ar + (br - ar) * f),
				Math.round(ag + (bg - ag) * f),
				Math.round(ab + (bb - ab) * f),
				Math.round((aa + (ba - aa) * f) * 255)
			]
		}
	}
	return [196, 104, 30, 255]
}

export function createDefaultGradientSpec(
	kind: GradientKind = 'linear',
	stops?: GradientStop[]
): GradientSpec {
	return {
		kind,
		startX: kind === 'linear' ? 0.15 : 0.5,
		startY: kind === 'linear' ? 0.15 : 0.5,
		endX: kind === 'linear' ? 0.85 : 0.9,
		endY: kind === 'linear' ? 0.85 : 0.5,
		stops: stops
			? stops.map((s) => ({ ...s }))
			: ATELIER_GRADIENT_PRESETS[0]!.stops.map((s) => ({ ...s })),
		reverse: false,
		dither: true
	}
}

export function snapGradientEnd45(
	x0: number,
	y0: number,
	x1: number,
	y1: number
): { x: number; y: number } {
	const dx = x1 - x0
	const dy = y1 - y0
	const dist = Math.hypot(dx, dy)
	if (dist < 1e-4) return { x: x1, y: y1 }
	const angle = Math.atan2(dy, dx)
	const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4)
	return {
		x: x0 + Math.cos(snapped) * dist,
		y: y0 + Math.sin(snapped) * dist
	}
}

function stopToRgbaCss(stop: GradientStop): string {
	const [r, g, b] = hexToRgbTuple(stop.color)
	const a = stop.opacity === undefined ? 1 : Math.max(0, Math.min(1, stop.opacity))
	return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`
}

/**
 * Renders a Linear, Radial, or Angular/Conic gradient onto a Canvas2D surface.
 * Applies optional subtle triangular dither to eliminate 8-bit gradient banding.
 */
export function renderGradientToCanvas(
	spec: GradientSpec,
	width: number,
	height: number,
	target?: HTMLCanvasElement
): HTMLCanvasElement {
	const w = Math.max(1, Math.round(width))
	const h = Math.max(1, Math.round(height))
	const canvas = target ?? document.createElement('canvas')
	if (canvas.width !== w) canvas.width = w
	if (canvas.height !== h) canvas.height = h
	const ctx = canvas.getContext('2d')!
	ctx.clearRect(0, 0, w, h)

	const sx = spec.startX * w
	const sy = spec.startY * h
	const ex = spec.endX * w
	const ey = spec.endY * h
	const stops = normalizeGradientStops(spec.stops, Boolean(spec.reverse))

	let grad: CanvasGradient | null = null
	if (spec.kind === 'linear') {
		const dx = ex - sx
		const dy = ey - sy
		const safeEx = Math.hypot(dx, dy) < 1 ? sx + w * 0.5 : ex
		const safeEy = Math.hypot(dx, dy) < 1 ? sy : ey
		grad = ctx.createLinearGradient(sx, sy, safeEx, safeEy)
	} else if (spec.kind === 'radial') {
		const r = Math.max(2, Math.hypot(ex - sx, ey - sy))
		grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, r)
	} else if (spec.kind === 'conic' && typeof ctx.createConicGradient === 'function') {
		const angle = Math.atan2(ey - sy, ex - sx)
		grad = ctx.createConicGradient(angle, sx, sy)
	}

	if (grad) {
		for (const s of stops) {
			grad.addColorStop(s.offset, stopToRgbaCss(s))
		}
		ctx.fillStyle = grad
		ctx.fillRect(0, 0, w, h)
	} else {
		// Software fallback for environments without createConicGradient
		const img = ctx.createImageData(w, h)
		const data = img.data
		const baseAngle = Math.atan2(ey - sy, ex - sx)
		const twoPi = Math.PI * 2
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				let ang = Math.atan2(y - sy, x - sx) - baseAngle
				ang = ((ang % twoPi) + twoPi) % twoPi
				const [r, g, b, a] = sampleGradientStopsRgba(stops, ang / twoPi, false)
				const o = (y * w + x) * 4
				data[o] = r
				data[o + 1] = g
				data[o + 2] = b
				data[o + 3] = a
			}
		}
		ctx.putImageData(img, 0, 0)
	}

	if (spec.dither !== false && w * h <= 4096 * 4096) {
		try {
			const img = ctx.getImageData(0, 0, w, h)
			const d = img.data
			// 4x4 ordered Bayer matrix in [-0.5, +0.5] for crisp zero-flicker dithering
			const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
			for (let y = 0; y < h; y++) {
				const rowB = (y & 3) * 4
				const rowO = y * w * 4
				for (let x = 0; x < w; x++) {
					const o = rowO + x * 4
					if (d[o + 3] === 0) continue
					const jitter = (bayer[rowB + (x & 3)]! / 16 - 0.5) * 1.4
					d[o] = Math.max(0, Math.min(255, Math.round(d[o]! + jitter)))
					d[o + 1] = Math.max(0, Math.min(255, Math.round(d[o + 1]! + jitter)))
					d[o + 2] = Math.max(0, Math.min(255, Math.round(d[o + 2]! + jitter)))
				}
			}
			ctx.putImageData(img, 0, 0)
		} catch {
			// Ignore canvas readback restrictions
		}
	}

	return canvas
}

export function renderGradientToDataUrl(spec: GradientSpec, width: number, height: number): string {
	return renderGradientToCanvas(spec, width, height).toDataURL('image/png')
}

export interface FloodFillOptions {
	tolerance?: number
	contiguous?: boolean
	opacity?: number
	fillColorHex?: string
	patternTile?: { rgba: Uint8ClampedArray; width: number; height: number }
	selectionAlpha?: Uint8Array | null
	alphaLock?: boolean
}

/**
 * Pure perceptual CIELAB flood-fill operating on RGBA pixel buffers.
 * Supports solid HEX color OR tiled Custom Pattern fill while honoring activeSelection & alphaLock.
 */
export function computeFloodFillRgba(
	sourceRgba: Uint8ClampedArray,
	width: number,
	height: number,
	seedX: number,
	seedY: number,
	options: FloodFillOptions = {}
): Uint8ClampedArray {
	const out = new Uint8ClampedArray(sourceRgba)
	const sx = Math.round(seedX)
	const sy = Math.round(seedY)
	if (sx < 0 || sy < 0 || sx >= width || sy >= height) return out

	const mask = computeSmartWandAlpha(sourceRgba, width, height, sx, sy, {
		tolerance: options.tolerance ?? 28,
		contiguous: options.contiguous ?? true
	})

	const opacity = Math.max(0, Math.min(1, options.opacity ?? 1))
	const [solidR, solidG, solidB] = hexToRgbTuple(options.fillColorHex ?? '#c4681e')
	const pat = options.patternTile
	const sel = options.selectionAlpha
	const alphaLock = Boolean(options.alphaLock)

	for (let y = 0; y < height; y++) {
		const rowPx = y * width
		for (let x = 0; x < width; x++) {
			const idx = rowPx + x
			const m = mask[idx]!
			if (m === 0) continue

			let weight = (m / 255) * opacity
			if (sel) {
				const sv = sel[idx] ?? 0
				if (sv === 0) continue
				weight *= sv / 255
			}
			if (weight <= 0) continue

			const o = idx * 4
			const dstA = out[o + 3]! / 255
			if (alphaLock && dstA <= 0) continue

			let sr = solidR
			let sg = solidG
			let sb = solidB
			let sa = 1
			if (pat && pat.width > 0 && pat.height > 0) {
				const px = ((x % pat.width) + pat.width) % pat.width
				const py = ((y % pat.height) + pat.height) % pat.height
				const po = (py * pat.width + px) * 4
				sr = pat.rgba[po]!
				sg = pat.rgba[po + 1]!
				sb = pat.rgba[po + 2]!
				sa = pat.rgba[po + 3]! / 255
			}

			const effSrcA = sa * weight
			if (effSrcA <= 0) continue

			if (alphaLock) {
				// Preserve exact destination alpha while tinting RGB
				out[o] = Math.round(out[o]! * (1 - effSrcA) + sr * effSrcA)
				out[o + 1] = Math.round(out[o + 1]! * (1 - effSrcA) + sg * effSrcA)
				out[o + 2] = Math.round(out[o + 2]! * (1 - effSrcA) + sb * effSrcA)
			} else {
				const outA = effSrcA + dstA * (1 - effSrcA)
				if (outA <= 1e-5) {
					out[o] = 0
					out[o + 1] = 0
					out[o + 2] = 0
					out[o + 3] = 0
				} else {
					out[o] = Math.round((sr * effSrcA + out[o]! * dstA * (1 - effSrcA)) / outA)
					out[o + 1] = Math.round((sg * effSrcA + out[o + 1]! * dstA * (1 - effSrcA)) / outA)
					out[o + 2] = Math.round((sb * effSrcA + out[o + 2]! * dstA * (1 - effSrcA)) / outA)
					out[o + 3] = Math.round(outA * 255)
				}
			}
		}
	}

	return out
}
