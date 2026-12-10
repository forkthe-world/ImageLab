// Offscreen Mask, Paint & Doodle Brush Engine
// --------------------------------------------
// Description: Imperative stroke painter supporting brush presets, symmetry axes, stylus pressure, alpha-lock, and layer masks.

import { computeSymmetryPoints } from '../brushGeometry'
import type { BrushPresetId, SymmetryMode } from '../types'

export interface StrokeOptions {
	size: number
	hardness: number
	opacity: number
	color: string
	erase?: boolean
	eraseToBlack?: boolean
	preset?: BrushPresetId
	symmetry?: SymmetryMode
	pressure?: number
	alphaLock?: boolean
}

export class StrokePaintEngine {
	public canvas: HTMLCanvasElement
	private ctx: CanvasRenderingContext2D
	private lastPt: { x: number; y: number } | null = null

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

	public beginStroke(x: number, y: number, opts: StrokeOptions): void {
		this.lastPt = { x, y }
		const pts = computeSymmetryPoints(
			x,
			y,
			this.canvas.width,
			this.canvas.height,
			opts.symmetry ?? 'none'
		)
		for (const p of pts) {
			this.dab(p.x, p.y, opts)
		}
	}

	public moveStroke(x: number, y: number, opts: StrokeOptions): void {
		if (!this.lastPt) {
			this.beginStroke(x, y, opts)
			return
		}
		const dx = x - this.lastPt.x
		const dy = y - this.lastPt.y
		const dist = Math.hypot(dx, dy)
		const effSize = opts.size * (opts.pressure ?? 1)
		const step = Math.max(2, effSize * 0.2)
		const count = Math.max(1, Math.ceil(dist / step))
		const sym = opts.symmetry ?? 'none'
		for (let i = 1; i <= count; i++) {
			const t = i / count
			const pts = computeSymmetryPoints(
				this.lastPt.x + dx * t,
				this.lastPt.y + dy * t,
				this.canvas.width,
				this.canvas.height,
				sym
			)
			for (const p of pts) {
				this.dab(p.x, p.y, opts)
			}
		}
		this.lastPt = { x, y }
	}

	public endStroke(): void {
		this.lastPt = null
	}

	private dab(x: number, y: number, opts: StrokeOptions): void {
		const r = Math.max(1, opts.size * (opts.pressure ?? 1) * 0.5)
		const solidErase = Boolean(opts.erase && opts.eraseToBlack)
		const paintColor = solidErase ? '#000000' : opts.color
		const preset = opts.preset ?? 'round'
		this.ctx.save()
		this.ctx.globalCompositeOperation =
			opts.erase && !solidErase ? 'destination-out' : opts.alphaLock ? 'source-atop' : 'source-over'
		this.ctx.globalAlpha = opts.opacity

		if (preset === 'calligraphy') {
			this.ctx.translate(x, y)
			this.ctx.rotate(-0.61)
			this.ctx.fillStyle = paintColor
			this.ctx.beginPath()
			this.ctx.ellipse(0, 0, r * 1.15, Math.max(1.2, r * 0.34), 0, 0, Math.PI * 2)
			this.ctx.fill()
			this.ctx.restore()
			return
		}

		if (preset === 'bristle') {
			this.ctx.fillStyle = paintColor
			for (let i = -2; i <= 2; i++) {
				const off = i * r * 0.32
				const subR = Math.max(1, r * (0.28 - Math.abs(i) * 0.03))
				this.ctx.beginPath()
				this.ctx.arc(x + off, y - off * 0.45, subR, 0, Math.PI * 2)
				this.ctx.fill()
			}
			this.ctx.restore()
			return
		}

		if (preset === 'spray' || preset === 'charcoal') {
			this.ctx.fillStyle = paintColor
			const dots = preset === 'spray' ? 14 : 10
			const spread = preset === 'spray' ? r * 1.15 : r * 0.85
			for (let i = 0; i < dots; i++) {
				const h1 = Math.sin(x * 12.9898 + y * 78.233 + i * 37.719) * 43758.5453
				const h2 = Math.cos(x * 39.346 + y * 11.135 + i * 19.13) * 24634.6345
				const a = (h1 - Math.floor(h1)) * Math.PI * 2
				const d = Math.sqrt(h2 - Math.floor(h2)) * spread
				const dotR = preset === 'spray' ? Math.max(0.8, r * 0.14) : Math.max(1.1, r * 0.24)
				this.ctx.beginPath()
				this.ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, dotR, 0, Math.PI * 2)
				this.ctx.fill()
			}
			this.ctx.restore()
			return
		}

		if (opts.hardness >= 0.96) {
			this.ctx.fillStyle = paintColor
			this.ctx.beginPath()
			this.ctx.arc(x, y, r, 0, Math.PI * 2)
			this.ctx.fill()
		} else {
			const inner = r * Math.max(0.05, opts.hardness)
			const grad = this.ctx.createRadialGradient(x, y, inner, x, y, r)
			grad.addColorStop(0, paintColor)
			grad.addColorStop(1, 'rgba(0,0,0,0)')
			this.ctx.fillStyle = grad
			this.ctx.beginPath()
			this.ctx.arc(x, y, r, 0, Math.PI * 2)
			this.ctx.fill()
		}
		this.ctx.restore()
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
