// Offscreen Mask, Paint & Doodle Brush Engine
// --------------------------------------------
// Description: Imperative stroke painter supporting cached soft brush tips up to 4000px,
// stroke-level opacity vs. flow buffering, smoothing, spacing carry, symmetry axes, stylus
// pressure, alpha-lock, seamless wrapping, and layer masks.

import { computeSymmetryPoints, computeWrappedDabPoints } from '../brushGeometry'
import type { BrushPresetId, CanvasWrapMode, SymmetryMode } from '../types'

function parseColorRgb(color: string): { r: number; g: number; b: number } {
	const raw = color.trim().replace(/^#/, '')
	if (raw.length === 3 && /^[0-9a-fA-F]{3}$/.test(raw)) {
		return {
			r: Number.parseInt(raw[0]! + raw[0]!, 16),
			g: Number.parseInt(raw[1]! + raw[1]!, 16),
			b: Number.parseInt(raw[2]! + raw[2]!, 16)
		}
	}
	if (raw.length >= 6 && /^[0-9a-fA-F]{6}/.test(raw)) {
		return {
			r: Number.parseInt(raw.slice(0, 2), 16),
			g: Number.parseInt(raw.slice(2, 4), 16),
			b: Number.parseInt(raw.slice(4, 6), 16)
		}
	}
	return { r: 0, g: 0, b: 0 }
}

const MAX_TIP_BITMAP_PX = 512
const MAX_TIP_CACHE_ENTRIES = 32

function quantizeTipDiameter(diameter: number): number {
	const clamped = Math.max(2, Math.min(MAX_TIP_BITMAP_PX, diameter))
	if (clamped <= 64) return Math.round(clamped)
	if (clamped <= 200) return Math.round(clamped / 2) * 2
	return Math.round(clamped / 8) * 8
}

function buildSoftRoundTipCanvas(
	diameter: number,
	hardness: number,
	color: string
): HTMLCanvasElement {
	const dim = Math.max(2, Math.ceil(diameter))
	const pad = 2
	const size = dim + pad * 2
	const c = document.createElement('canvas')
	c.width = size
	c.height = size
	const ctx = c.getContext('2d')
	if (!ctx) return c

	const cx = size * 0.5
	const cy = size * 0.5
	const r = dim * 0.5
	const h = Math.max(0, Math.min(0.99, hardness))
	const { r: cr, g: cg, b: cb } = parseColorRgb(color)
	const innerRatio = h * 0.94

	const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
	grad.addColorStop(0, `rgba(${cr},${cg},${cb},1)`)
	if (innerRatio > 0.01) {
		grad.addColorStop(innerRatio, `rgba(${cr},${cg},${cb},1)`)
	}

	// Smooth cosine/Gaussian-like falloff across 6 stops eliminates harsh inner rings on large soft brushes
	const steps = 6
	for (let i = 1; i <= steps; i++) {
		const t = i / steps
		const stop = innerRatio + (1 - innerRatio) * t
		const alpha = i === steps ? 0 : 0.5 * (1 + Math.cos(Math.PI * t))
		grad.addColorStop(Math.min(1, stop), `rgba(${cr},${cg},${cb},${alpha.toFixed(4)})`)
	}

	ctx.fillStyle = grad
	ctx.beginPath()
	ctx.arc(cx, cy, r, 0, Math.PI * 2)
	ctx.fill()
	return c
}

function hash2d(x: number, y: number): number {
	const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
	return v - Math.floor(v)
}

function valueNoise2d(x: number, y: number): number {
	const ix = Math.floor(x)
	const iy = Math.floor(y)
	const fx = x - ix
	const fy = y - iy
	const ux = fx * fx * (3 - 2 * fx)
	const uy = fy * fy * (3 - 2 * fy)
	const a = hash2d(ix, iy)
	const b = hash2d(ix + 1, iy)
	const c = hash2d(ix, iy + 1)
	const d = hash2d(ix + 1, iy + 1)
	return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

function buildCharcoalTipCanvas(color: string): HTMLCanvasElement {
	const size = 128
	const c = document.createElement('canvas')
	c.width = size
	c.height = size
	const ctx = c.getContext('2d')
	if (!ctx) return c
	const img = ctx.createImageData(size, size)
	const data = img.data
	const { r: cr, g: cg, b: cb } = parseColorRgb(color)
	const half = size * 0.5

	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const dx = (x - half) / half
			const dy = (y - half) / half
			const dist = Math.hypot(dx, dy)
			const ang = Math.atan2(dy, dx)
			// Organic irregular charcoal rim wobble
			const rim =
				0.84 +
				0.1 * (valueNoise2d(Math.cos(ang) * 2.5 + 4, Math.sin(ang) * 2.5 + 4) - 0.5) * 2
			const edge = Math.max(0, Math.min(1, (rim - dist) / 0.28))
			if (edge <= 0.001) continue
			// Multi-scale paper-tooth grain (fine speckle + medium charcoal clumps)
			const nCoarse = valueNoise2d(x * 0.14, y * 0.14)
			const nFine = valueNoise2d(x * 0.42 + 19.3, y * 0.42 + 7.1)
			const tooth = hash2d(x, y)
			const grain = nCoarse * 0.45 + nFine * 0.35 + tooth * 0.2
			// Punch sharp tooth voids near the outer feather while keeping core rich & gritty
			const threshold = 0.28 + (1 - edge) * 0.42
			const mask = Math.max(0, Math.min(1, (grain - threshold) / 0.28))
			const alpha = Math.round(edge * (0.18 + 0.82 * mask) * 255)
			const off = (y * size + x) * 4
			data[off] = cr
			data[off + 1] = cg
			data[off + 2] = cb
			data[off + 3] = alpha
		}
	}
	ctx.putImageData(img, 0, 0)
	return c
}

export interface StrokeOptions {
	size: number
	hardness: number
	opacity: number
	flow?: number
	smoothing?: number
	spacing?: number
	color: string
	erase?: boolean
	eraseToBlack?: boolean
	preset?: BrushPresetId
	symmetry?: SymmetryMode
	wrapMode?: CanvasWrapMode
	pressure?: number
	alphaLock?: boolean
}

export class StrokePaintEngine {
	public canvas: HTMLCanvasElement
	private ctx: CanvasRenderingContext2D
	private baseCanvas: HTMLCanvasElement | null = null
	private baseCtx: CanvasRenderingContext2D | null = null
	private strokeCanvas: HTMLCanvasElement | null = null
	private strokeCtx: CanvasRenderingContext2D | null = null
	private useStrokeBuffer = false
	private selMaskCanvas: HTMLCanvasElement | null = null
	private selPreCanvas: HTMLCanvasElement | null = null
	private selWorkCanvas: HTMLCanvasElement | null = null
	private tipCache = new Map<string, HTMLCanvasElement>()
	private lastPt: { x: number; y: number } | null = null
	private smoothPt: { x: number; y: number } | null = null
	private carryDist = 0

	constructor(width = 1024, height = 1024) {
		this.canvas = document.createElement('canvas')
		this.canvas.width = width
		this.canvas.height = height
		const ctx = this.canvas.getContext('2d')
		if (!ctx) throw new Error('Canvas2D unavailable for stroke engine')
		this.ctx = ctx
	}

	public resize(width: number, height: number, preserve = false): void {
		const w = Math.max(16, Math.round(width))
		const h = Math.max(16, Math.round(height))
		if (this.canvas.width === w && this.canvas.height === h) return
		let prev: HTMLCanvasElement | null = null
		if (preserve) {
			prev = document.createElement('canvas')
			prev.width = this.canvas.width
			prev.height = this.canvas.height
			prev.getContext('2d')?.drawImage(this.canvas, 0, 0)
		}
		this.canvas.width = w
		this.canvas.height = h
		if (prev) {
			this.ctx.drawImage(prev, 0, 0, w, h)
		}
		if (this.baseCanvas) {
			this.baseCanvas.width = w
			this.baseCanvas.height = h
		}
		if (this.strokeCanvas) {
			this.strokeCanvas.width = w
			this.strokeCanvas.height = h
		}
	}

	private ensureStrokeBuffers(): boolean {
		const w = this.canvas.width
		const h = this.canvas.height
		if (!this.baseCanvas) {
			this.baseCanvas = document.createElement('canvas')
			this.baseCanvas.width = w
			this.baseCanvas.height = h
			this.baseCtx = this.baseCanvas.getContext('2d')
		} else if (this.baseCanvas.width !== w || this.baseCanvas.height !== h) {
			this.baseCanvas.width = w
			this.baseCanvas.height = h
		}
		if (!this.strokeCanvas) {
			this.strokeCanvas = document.createElement('canvas')
			this.strokeCanvas.width = w
			this.strokeCanvas.height = h
			this.strokeCtx = this.strokeCanvas.getContext('2d')
		} else if (this.strokeCanvas.width !== w || this.strokeCanvas.height !== h) {
			this.strokeCanvas.width = w
			this.strokeCanvas.height = h
		}
		return Boolean(this.baseCtx && this.strokeCtx)
	}

	private getCachedSoftRoundTip(
		diameter: number,
		hardness: number,
		color: string
	): HTMLCanvasElement {
		const qSize = quantizeTipDiameter(diameter)
		const qHard = Math.round(Math.max(0, Math.min(1, hardness)) * 50)
		const key = `${qSize}:${qHard}:${color.toLowerCase()}`
		const hit = this.tipCache.get(key)
		if (hit) {
			this.tipCache.delete(key)
			this.tipCache.set(key, hit)
			return hit
		}
		const built = buildSoftRoundTipCanvas(qSize, qHard / 50, color)
		this.tipCache.set(key, built)
		if (this.tipCache.size > MAX_TIP_CACHE_ENTRIES) {
			const oldest = this.tipCache.keys().next().value
			if (oldest !== undefined) this.tipCache.delete(oldest)
		}
		return built
	}

	public fillWhite(): void {
		this.ctx.save()
		this.ctx.globalCompositeOperation = 'source-over'
		this.ctx.globalAlpha = 1
		this.ctx.fillStyle = '#ffffff'
		this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
		this.ctx.restore()
	}

	public fillBlack(): void {
		this.ctx.save()
		this.ctx.globalCompositeOperation = 'source-over'
		this.ctx.globalAlpha = 1
		this.ctx.fillStyle = '#000000'
		this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
		this.ctx.restore()
	}

	public clearTransparent(): void {
		this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
	}

	public async loadDataUrl(dataUrl?: string): Promise<void> {
		this.clearTransparent()
		if (!dataUrl) return
		const img = new Image()
		img.crossOrigin = 'anonymous'
		await new Promise<void>((resolve, reject) => {
			img.onload = () => resolve()
			img.onerror = () => reject(new Error('Failed to load mask dataUrl'))
			img.src = dataUrl
		})
		this.ctx.drawImage(img, 0, 0, this.canvas.width, this.canvas.height)
	}

	public async loadMaskDataUrl(dataUrl?: string): Promise<void> {
		this.fillBlack()
		if (!dataUrl) return
		const img = new Image()
		img.crossOrigin = 'anonymous'
		await new Promise<void>((resolve, reject) => {
			img.onload = () => resolve()
			img.onerror = () => reject(new Error('Failed to load mask dataUrl'))
			img.src = dataUrl
		})
		this.ctx.save()
		this.ctx.globalCompositeOperation = 'source-over'
		this.ctx.globalAlpha = 1
		this.ctx.drawImage(img, 0, 0, this.canvas.width, this.canvas.height)
		this.ctx.restore()
	}

	public isMaskBlank(): boolean {
		try {
			const data = this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height).data
			for (let i = 0; i < data.length; i += 16) {
				if ((data[i] * data[i + 3]) / 255 > 2) return false
			}
			return true
		} catch {
			return false
		}
	}

	private initStrokeBuffer(opts: StrokeOptions): void {
		const shouldBuffer = opts.opacity < 0.995
		if (shouldBuffer && this.ensureStrokeBuffers()) {
			this.useStrokeBuffer = true
			this.baseCtx!.globalCompositeOperation = 'source-over'
			this.baseCtx!.globalAlpha = 1
			this.baseCtx!.clearRect(0, 0, this.canvas.width, this.canvas.height)
			this.baseCtx!.drawImage(this.canvas, 0, 0)
			this.strokeCtx!.clearRect(0, 0, this.canvas.width, this.canvas.height)
		} else {
			this.useStrokeBuffer = false
		}
	}

	private flushStrokeBuffer(opts: StrokeOptions): void {
		if (!this.useStrokeBuffer || !this.baseCanvas || !this.strokeCanvas) return
		const solidErase = Boolean(opts.erase && opts.eraseToBlack)
		this.ctx.save()
		this.ctx.globalCompositeOperation = 'source-over'
		this.ctx.globalAlpha = 1
		this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
		this.ctx.drawImage(this.baseCanvas, 0, 0)

		this.ctx.globalCompositeOperation =
			opts.erase && !solidErase
				? 'destination-out'
				: opts.alphaLock && !opts.erase
					? 'source-atop'
					: 'source-over'
		this.ctx.globalAlpha = Math.max(0.01, Math.min(1, opts.opacity))
		this.ctx.drawImage(this.strokeCanvas, 0, 0)
		this.ctx.restore()
	}

	public attachSelectionMask(maskCanvas: HTMLCanvasElement | null): void {
		this.selMaskCanvas = maskCanvas
		if (!maskCanvas || typeof document === 'undefined') {
			this.selMaskCanvas = null
			this.selPreCanvas = null
			this.selWorkCanvas = null
			return
		}
		const w = this.canvas.width
		const h = this.canvas.height
		if (!this.selPreCanvas) this.selPreCanvas = document.createElement('canvas')
		this.selPreCanvas.width = w
		this.selPreCanvas.height = h
		const pctx = this.selPreCanvas.getContext('2d')
		if (pctx) {
			pctx.clearRect(0, 0, w, h)
			pctx.drawImage(this.canvas, 0, 0)
		}
		if (!this.selWorkCanvas) this.selWorkCanvas = document.createElement('canvas')
		this.selWorkCanvas.width = w
		this.selWorkCanvas.height = h
	}

	private applySelectionClip(): void {
		if (!this.selMaskCanvas || !this.selPreCanvas || !this.selWorkCanvas) return
		const w = this.canvas.width
		const h = this.canvas.height
		const wctx = this.selWorkCanvas.getContext('2d')
		if (!wctx) return

		wctx.save()
		wctx.globalCompositeOperation = 'source-over'
		wctx.globalAlpha = 1
		wctx.clearRect(0, 0, w, h)
		wctx.drawImage(this.canvas, 0, 0)
		wctx.globalCompositeOperation = 'destination-in'
		wctx.drawImage(this.selMaskCanvas, 0, 0, w, h)
		wctx.restore()

		this.ctx.save()
		this.ctx.globalCompositeOperation = 'source-over'
		this.ctx.globalAlpha = 1
		this.ctx.clearRect(0, 0, w, h)
		this.ctx.drawImage(this.selPreCanvas, 0, 0)
		this.ctx.globalCompositeOperation = 'destination-out'
		this.ctx.drawImage(this.selMaskCanvas, 0, 0, w, h)
		this.ctx.globalCompositeOperation = 'source-over'
		this.ctx.drawImage(this.selWorkCanvas, 0, 0)
		this.ctx.restore()
	}

	public beginStroke(x: number, y: number, opts: StrokeOptions): void {
		this.initStrokeBuffer(opts)
		this.lastPt = { x, y }
		this.smoothPt = { x, y }
		this.carryDist = 0
		this.stampSymmetryAndWrap(x, y, opts)
		this.flushStrokeBuffer(opts)
		this.applySelectionClip()
	}

	/**
	 * Paints a straight segment from (x0, y0) to (x1, y1) with uniform dab spacing (Shift+Click).
	 */
	public beginLineStroke(
		x0: number,
		y0: number,
		x1: number,
		y1: number,
		opts: StrokeOptions
	): void {
		this.initStrokeBuffer(opts)
		this.lastPt = { x: x0, y: y0 }
		this.smoothPt = { x: x1, y: y1 }
		this.carryDist = 0
		this.walkSegment(x0, y0, x1, y1, opts, true)
		this.lastPt = { x: x1, y: y1 }
		this.flushStrokeBuffer(opts)
		this.applySelectionClip()
	}

	public moveStroke(x: number, y: number, opts: StrokeOptions): void {
		if (!this.lastPt || !this.smoothPt) {
			this.beginStroke(x, y, opts)
			return
		}
		const smoothing = Math.max(0, Math.min(0.9, opts.smoothing ?? 0))
		const alpha = smoothing > 0 ? 1 - smoothing * 0.84 : 1
		const tx = this.smoothPt.x + (x - this.smoothPt.x) * alpha
		const ty = this.smoothPt.y + (y - this.smoothPt.y) * alpha
		this.smoothPt = { x: tx, y: ty }

		const stamped = this.walkSegment(this.lastPt.x, this.lastPt.y, tx, ty, opts, false)
		this.lastPt = { x: tx, y: ty }
		if (stamped) {
			this.flushStrokeBuffer(opts)
			this.applySelectionClip()
		}
	}

	private walkSegment(
		x0: number,
		y0: number,
		x1: number,
		y1: number,
		opts: StrokeOptions,
		includeEnd: boolean
	): boolean {
		const dx = x1 - x0
		const dy = y1 - y0
		const dist = Math.hypot(dx, dy)
		if (dist < 0.001) {
			if (includeEnd) {
				this.stampSymmetryAndWrap(x1, y1, opts)
				return true
			}
			return false
		}
		const effSize = Math.max(1, opts.size * (opts.pressure ?? 1))
		const spacingRatio = Math.max(0.05, Math.min(1.5, opts.spacing ?? 0.15))
		// Keep tiny brushes crisp and prevent excessive over-stamping on huge soft brushes
		const step = Math.max(effSize <= 4 ? 0.5 : 1, effSize * spacingRatio)

		let stamped = false
		let traveled = step - this.carryDist
		if (traveled <= 0) traveled = step
		while (traveled <= dist) {
			const t = traveled / dist
			this.stampSymmetryAndWrap(x0 + dx * t, y0 + dy * t, opts)
			stamped = true
			traveled += step
		}
		this.carryDist = dist - (traveled - step)
		if (includeEnd && this.carryDist > step * 0.25) {
			this.stampSymmetryAndWrap(x1, y1, opts)
			this.carryDist = 0
			stamped = true
		}
		return stamped
	}

	private stampSymmetryAndWrap(x: number, y: number, opts: StrokeOptions): void {
		const sym = opts.symmetry ?? 'none'
		const wrap = opts.wrapMode ?? 'off'
		const r = Math.max(0.5, opts.size * (opts.pressure ?? 1) * 0.5)
		const pts = computeSymmetryPoints(x, y, this.canvas.width, this.canvas.height, sym)
		for (const p of pts) {
			if (wrap !== 'off') {
				const wrapped = computeWrappedDabPoints(
					p.x,
					p.y,
					r * 1.35,
					this.canvas.width,
					this.canvas.height,
					wrap
				)
				for (const wp of wrapped) {
					this.dab(wp.x, wp.y, opts)
				}
			} else {
				this.dab(p.x, p.y, opts)
			}
		}
	}

	public endStroke(): void {
		this.lastPt = null
		this.smoothPt = null
		this.carryDist = 0
		this.useStrokeBuffer = false
		this.selMaskCanvas = null
		this.selPreCanvas = null
		this.selWorkCanvas = null
	}

	private dab(x: number, y: number, opts: StrokeOptions): void {
		const targetCtx = this.useStrokeBuffer && this.strokeCtx ? this.strokeCtx : this.ctx
		const effDiameter = Math.max(1, opts.size * (opts.pressure ?? 1))
		const r = effDiameter * 0.5
		const solidErase = Boolean(opts.erase && opts.eraseToBlack)
		const paintColor = this.useStrokeBuffer
			? solidErase
				? '#000000'
				: opts.erase
					? '#ffffff'
					: opts.color
			: solidErase
				? '#000000'
				: opts.color
		const rawPreset = String(opts.preset ?? 'round')
		const preset =
			rawPreset === 'sketch-charcoal' ||
			rawPreset === 'sketch-hb' ||
			rawPreset === 'sketch-pastel' ||
			rawPreset === 'charcoal'
				? 'charcoal'
				: rawPreset === 'fx-spray-spatter' ||
					  rawPreset === 'fx-foliage-scatter' ||
					  rawPreset === 'spray'
					? 'spray'
					: rawPreset === 'paint-rake-bristle' ||
						  rawPreset === 'paint-flat-oil' ||
						  rawPreset === 'blend-oil-smudge' ||
						  rawPreset === 'bristle'
						? 'bristle'
						: rawPreset === 'ink-calligraphy' || rawPreset === 'calligraphy'
							? 'calligraphy'
							: rawPreset
		const dabAlpha = this.useStrokeBuffer
			? Math.max(0.05, Math.min(1, opts.flow ?? 1))
			: Math.max(0.01, Math.min(1, opts.opacity * (opts.flow ?? 1)))

		targetCtx.save()
		targetCtx.globalCompositeOperation = this.useStrokeBuffer
			? 'source-over'
			: opts.erase && !solidErase
				? 'destination-out'
				: opts.alphaLock
					? 'source-atop'
					: 'source-over'
		targetCtx.globalAlpha = dabAlpha

		if (preset === 'calligraphy') {
			targetCtx.translate(x, y)
			targetCtx.rotate(-0.61)
			targetCtx.fillStyle = paintColor
			targetCtx.beginPath()
			targetCtx.ellipse(0, 0, r * 1.15, Math.max(0.8, r * 0.34), 0, 0, Math.PI * 2)
			targetCtx.fill()
			targetCtx.restore()
			return
		}

		if (preset === 'bristle') {
			targetCtx.fillStyle = paintColor
			for (let i = -2; i <= 2; i++) {
				const off = i * r * 0.32
				const subR = Math.max(0.7, r * (0.28 - Math.abs(i) * 0.03))
				targetCtx.beginPath()
				targetCtx.arc(x + off, y - off * 0.45, subR, 0, Math.PI * 2)
				targetCtx.fill()
			}
			targetCtx.restore()
			return
		}

		if (preset === 'charcoal') {
			const qKey = `charcoal:${paintColor.toLowerCase()}`
			let stamp = this.tipCache.get(qKey)
			if (!stamp) {
				stamp = buildCharcoalTipCanvas(paintColor)
				this.tipCache.set(qKey, stamp)
				if (this.tipCache.size > MAX_TIP_CACHE_ENTRIES) {
					const oldest = this.tipCache.keys().next().value
					if (oldest !== undefined) this.tipCache.delete(oldest)
				}
			}
			const rot = hash2d(Math.round(x * 0.7), Math.round(y * 0.7)) * Math.PI * 2
			const drawSize = effDiameter * 1.12
			targetCtx.translate(x, y)
			targetCtx.rotate(rot)
			targetCtx.imageSmoothingEnabled = true
			targetCtx.imageSmoothingQuality = 'high'
			targetCtx.drawImage(stamp, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize)
			targetCtx.restore()
			return
		}

		if (preset === 'spray') {
			targetCtx.fillStyle = paintColor
			const dots = Math.min(36, Math.round(14 + Math.sqrt(r) * 0.85))
			const spread = r * 1.15
			for (let i = 0; i < dots; i++) {
				const h1 = Math.sin(x * 12.9898 + y * 78.233 + i * 37.719) * 43758.5453
				const h2 = Math.cos(x * 39.346 + y * 11.135 + i * 19.13) * 24634.6345
				const a = (h1 - Math.floor(h1)) * Math.PI * 2
				const d = Math.sqrt(h2 - Math.floor(h2)) * spread
				const dotR = Math.max(0.8, r * 0.11)
				targetCtx.beginPath()
				targetCtx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, dotR, 0, Math.PI * 2)
				targetCtx.fill()
			}
			targetCtx.restore()
			return
		}

		if (opts.hardness >= 0.98 || effDiameter <= 2) {
			targetCtx.fillStyle = paintColor
			targetCtx.beginPath()
			targetCtx.arc(x, y, r, 0, Math.PI * 2)
			targetCtx.fill()
		} else {
			const tip = this.getCachedSoftRoundTip(effDiameter, opts.hardness, paintColor)
			const scale = effDiameter / Math.max(2, tip.width - 4)
			const drawW = tip.width * scale
			const drawH = tip.height * scale
			targetCtx.imageSmoothingEnabled = true
			targetCtx.imageSmoothingQuality = 'high'
			targetCtx.drawImage(tip, x - drawW * 0.5, y - drawH * 0.5, drawW, drawH)
		}
		targetCtx.restore()
	}

	public exportDataUrl(): string {
		return this.canvas.toDataURL('image/png')
	}

	public exportBinaryMaskDataUrl(): string {
		const out = document.createElement('canvas')
		out.width = this.canvas.width
		out.height = this.canvas.height
		const octx = out.getContext('2d')!
		octx.fillStyle = '#000000'
		octx.fillRect(0, 0, out.width, out.height)
		octx.drawImage(this.canvas, 0, 0)
		return out.toDataURL('image/png')
	}
}
