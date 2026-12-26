// Procedural Tip & Seamless Grain Texture Atlas + Bitmap Registry
// -----------------------------------------------------------------
// Description: Generates deterministic tileable paper/canvas grains and rich
// high-res brush tip bitmaps (256px) in pure Uint8ClampedArray / HTMLCanvasElement,
// manages imported .abr & .imagelab-brush bitmap assets, and renders stroke previews.

import { evaluateDabParameters, hashRand01 } from './brushCurves'
import type { BrushBitmapAsset, BrushPreset, BrushTipKind, InterpolatedDab } from './brushTypes'

export const BUILTIN_GRAIN_IDS = [
	{ id: 'paper-cold', label: 'Cold-Press Paper' },
	{ id: 'canvas-weave', label: 'Canvas Weave' },
	{ id: 'charcoal-tooth', label: 'Charcoal Tooth' },
	{ id: 'speckle', label: 'Mineral Speckle' },
	{ id: 'pastel-grit', label: 'Pastel Grit' },
	{ id: 'watercolor-bloom', label: 'Watercolor Bloom' }
] as const

export type BuiltinGrainId = (typeof BUILTIN_GRAIN_IDS)[number]['id']

const bitmapRegistry = new Map<string, BrushBitmapAsset>()
const canvasCache = new Map<string, HTMLCanvasElement>()

export function registerBrushBitmapAsset(asset: BrushBitmapAsset): void {
	bitmapRegistry.set(asset.id, asset)
	canvasCache.delete(`asset:${asset.id}`)
}

export function getBrushBitmapAsset(id: string | undefined): BrushBitmapAsset | null {
	if (!id) return null
	return bitmapRegistry.get(id) ?? null
}

export function listBrushBitmapAssets(kind?: 'tip' | 'grain'): BrushBitmapAsset[] {
	const all = Array.from(bitmapRegistry.values())
	return kind ? all.filter((a) => a.kind === kind) : all
}

export function removeBrushBitmapAsset(id: string): void {
	bitmapRegistry.delete(id)
	canvasCache.delete(`asset:${id}`)
}

/** Deterministic seamless tileable value noise in `[0, 1]`. */
function tileableValueNoise(x: number, y: number, period: number, seed: number): number {
	const fx = ((x % period) + period) % period
	const fy = ((y % period) + period) % period
	const x0 = Math.floor(fx) % period
	const y0 = Math.floor(fy) % period
	const x1 = (x0 + 1) % period
	const y1 = (y0 + 1) % period
	const tx = fx - Math.floor(fx)
	const ty = fy - Math.floor(fy)
	const sx = tx * tx * (3 - 2 * tx)
	const sy = ty * ty * (3 - 2 * ty)

	const n00 = hashRand01(x0 + y0 * 131, seed)
	const n10 = hashRand01(x1 + y0 * 131, seed)
	const n01 = hashRand01(x0 + y1 * 131, seed)
	const n11 = hashRand01(x1 + y1 * 131, seed)
	const nx0 = n00 + (n10 - n00) * sx
	const nx1 = n01 + (n11 - n01) * sx
	return nx0 + (nx1 - nx0) * sy
}

function tileableFbm(
	u: number,
	v: number,
	basePeriod: number,
	octaves: number,
	seed: number
): number {
	let sum = 0
	let amp = 0.5
	let norm = 0
	let p = basePeriod
	for (let i = 0; i < octaves; i++) {
		sum += tileableValueNoise(u * p, v * p, p, seed + i * 37) * amp
		norm += amp
		amp *= 0.5
		p *= 2
	}
	return norm > 0 ? sum / norm : 0.5
}

/**
 * Generates a pure seamless RGBA grayscale buffer for any built-in grain ID.
 * Node-testable (zero DOM dependency).
 */
export function generateGrainBuffer(
	grainId: string,
	size = 128
): { width: number; height: number; data: Uint8ClampedArray } {
	const data = new Uint8ClampedArray(size * size * 4)
	for (let y = 0; y < size; y++) {
		const v = y / size
		for (let x = 0; x < size; x++) {
			const u = x / size
			let h = 0.5

			if (grainId === 'canvas-weave') {
				const warp = 0.5 + 0.5 * Math.sin(u * Math.PI * 32)
				const weft = 0.5 + 0.5 * Math.sin(v * Math.PI * 32)
				const checker = (Math.floor(u * 16) + Math.floor(v * 16)) % 2 === 0
				const weave = checker ? warp * 0.72 + weft * 0.28 : weft * 0.72 + warp * 0.28
				const fuzz = tileableFbm(u, v, 8, 3, 19)
				h = weave * 0.58 + fuzz * 0.42
			} else if (grainId === 'charcoal-tooth') {
				// Authentic isotropic laid charcoal paper tooth (zero horizontal zebra striping!)
				const warpU = tileableFbm(u, v, 5, 3, 13) * 0.08
				const warpV = tileableFbm(u + 0.41, v + 0.29, 5, 3, 37) * 0.08
				const coarse = tileableFbm(u + warpU, v + warpV, 10, 4, 71)
				const grit = tileableValueNoise((u + warpU) * 44, (v + warpV) * 44, 44, 97)
				const micro = hashRand01(x * 17 + y * 313, 149)
				h = Math.pow(coarse * 0.48 + grit * 0.38 + micro * 0.14, 0.92)
			} else if (grainId === 'speckle') {
				const n = hashRand01(x * 7 + y * 577, 103)
				const base = tileableFbm(u, v, 12, 3, 29)
				h = n > 0.72 ? 0.92 : n < 0.16 ? 0.12 : base * 0.7 + 0.15
			} else if (grainId === 'pastel-grit') {
				const macro = tileableFbm(u, v, 8, 4, 43)
				const micro = tileableValueNoise(u * 64, v * 64, 64, 83)
				h = Math.pow(macro * 0.55 + micro * 0.45, 0.85)
			} else if (grainId === 'watercolor-bloom') {
				const a = tileableFbm(u, v, 4, 4, 11)
				const b = tileableFbm(u + 0.37, v + 0.61, 6, 3, 59)
				h = 0.25 + 0.7 * Math.abs(a - b) * 1.8
			} else {
				// Default: cold-press watercolor paper tooth
				const low = tileableFbm(u, v, 6, 4, 7)
				const mid = tileableValueNoise(u * 28, v * 28, 28, 23)
				const pit = tileableValueNoise(u * 56, v * 56, 56, 41)
				h = low * 0.48 + mid * 0.34 + pit * 0.18
			}

			const byte = Math.max(0, Math.min(255, Math.round(h * 255)))
			const off = (y * size + x) * 4
			data[off] = byte
			data[off + 1] = byte
			data[off + 2] = byte
			data[off + 3] = 255
		}
	}
	return { width: size, height: size, data }
}

/**
 * Generates a pure white-RGB + alpha procedural brush tip mask buffer (128x128 default).
 * Node-testable (zero DOM dependency).
 */
export function generateProceduralTipBuffer(
	kind: BrushTipKind,
	size = 128,
	hardness = 0.75
): { width: number; height: number; data: Uint8ClampedArray } {
	const data = new Uint8ClampedArray(size * size * 4)
	const cx = (size - 1) * 0.5
	const cy = (size - 1) * 0.5
	const maxR = size * 0.47

	// Precompute irregular organic hog-bristle clumps once for `rake` / `bristle` tips
	// (varied positions, widths, dry splits, staggered lengths, and paint loads).
	const bristles: Array<{
		y0: number
		halfW: number
		halfLenX: number
		offsetX: number
		load: number
		slope: number
	}> = []
	if (kind === 'rake' || kind === 'bristle') {
		const isRake = kind === 'rake'
		const count = isRake ? 14 : 22
		const seed = isRake ? 77 : 53
		for (let i = 0; i < count; i++) {
			if (isRake && (i === 4 || i === 9)) continue
			const u = count > 1 ? (i / (count - 1)) * 2 - 1 : 0
			const jY = (hashRand01(i * 13 + 3, seed) - 0.5) * (isRake ? 0.16 : 0.08)
			const y0 = Math.max(-0.92, Math.min(0.92, u * 0.9 + jY))
			const halfW = isRake
				? 0.022 + Math.pow(hashRand01(i * 17 + 7, seed), 1.3) * 0.056
				: 0.032 + hashRand01(i * 17 + 7, seed) * 0.048
			const halfLenX =
				(isRake ? 0.22 : 0.28) + hashRand01(i * 23 + 11, seed) * (isRake ? 0.22 : 0.2)
			const offsetX = (hashRand01(i * 29 + 13, seed) - 0.5) * 0.2
			const load = (isRake ? 0.48 : 0.62) + hashRand01(i * 31 + 19, seed) * 0.52
			const slope = (hashRand01(i * 37 + 5, seed) - 0.5) * 0.08
			bristles.push({ y0, halfW, halfLenX, offsetX, load, slope })
		}
	}

	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const dx = (x - cx) / maxR
			const dy = (y - cy) / maxR
			const r = Math.hypot(dx, dy)
			let a = 0

			if (kind === 'flat') {
				// Chisel oriented broadside perpendicular to +X stroke direction (so followStroke drags wide!)
				const rx = Math.abs(dx) / 0.36
				const ry = Math.abs(dy)
				const edge = Math.max(rx, ry)
				if (edge < 1) {
					const inner = Math.max(0.25, hardness * 0.88)
					// Bristle striations run parallel along X (modulated across Y)
					const bristle = 0.72 + 0.28 * tileableValueNoise((x / size) * 3, (y / size) * 26, 26, 31)
					a = edge <= inner ? bristle : bristle * Math.max(0, 1 - (edge - inner) / (1 - inner))
				}
			} else if (kind === 'calligraphy') {
				const ca = Math.cos(0.61)
				const sa = Math.sin(0.61)
				const lx = dx * ca - dy * sa
				const ly = (dx * sa + dy * ca) / 0.32
				const d = Math.hypot(lx, ly)
				if (d < 1) {
					const soft = Math.max(0.06, 1 - hardness * 0.9)
					a = d <= 1 - soft ? 1 : Math.max(0, (1 - d) / soft)
				}
			} else if (kind === 'rake' || kind === 'bristle') {
				// Irregular separated bristle tufts running along +X (zero uniform comb stripes or gray fog)
				const edgeSoft = 0.015 + (1 - hardness) * 0.045
				let best = 0
				for (let i = 0; i < bristles.length; i++) {
					const br = bristles[i]!
					const lx = dx - br.offsetX
					const ly = dy - (br.y0 + br.slope * lx)
					const ax = Math.abs(lx)
					const ay = Math.abs(ly)
					if (ax > br.halfLenX || ay > br.halfW + edgeSoft) continue
					const ex = 1 - Math.pow(ax / br.halfLenX, 2.2)
					const ey = ay <= br.halfW ? 1 : Math.max(0, 1 - (ay - br.halfW) / edgeSoft)
					const tuft = 0.72 + 0.28 * tileableValueNoise(dx * 5 + i * 1.7, dy * 8 + i * 2.3, 12, 71)
					const v = ey * Math.pow(Math.max(0, ex), 0.75) * br.load * tuft
					if (v > best) best = v
				}
				a = best
			} else if (kind === 'charcoal') {
				if (r < 1) {
					// Rich high-contrast toothy Chalk/Crayon/Charcoal profile (matching CHALK & CRAYON refs)
					const grit = tileableFbm((x / size) * 1.35, (y / size) * 1.35, 10, 4, 97)
					const micro = tileableValueNoise((x / size) * 28, (y / size) * 28, 28, 41)
					const warp = tileableValueNoise(dx * 5 + 3, dy * 5 + 3, 8, 17)
					const shapedR = r + (warp - 0.5) * 0.24
					const falloff = shapedR < 1 ? Math.pow(1 - shapedR, 0.45) : 0
					const tooth = grit * 0.72 + micro * 0.28
					a = falloff * (tooth > 0.32 ? Math.min(1, (tooth - 0.26) * 2.4) : 0.08)
				}
			} else if (kind === 'spray') {
				if (r < 1) {
					// Multi-scale organic sponge/droplet blotches (matching DRY SPONZE / SPONZE 01 & 02 refs)
					const coarse = tileableFbm((x / size) * 1.6, (y / size) * 1.6, 8, 3, 131)
					const med = tileableValueNoise((x / size) * 14, (y / size) * 14, 14, 197)
					const fine = hashRand01(x * 19 + y * 251, 211)
					const radial = Math.pow(1 - r, 0.75)
					const blot = coarse * 0.55 + med * 0.45
					if (blot > 0.58 && radial > 0.16) {
						a = Math.min(1, (blot - 0.54) * 3.8) * radial
					} else if (fine < Math.pow(1 - r, 1.8) * 0.09) {
						a = 0.85
					}
				}
			} else if (kind === 'watercolor') {
				if (r < 1) {
					// Soft organic cloud/wash blot (zero baked concentric ring!)
					const wobble = tileableFbm(x / size, y / size, 5, 3, 61)
					const tex = tileableFbm((x / size) * 2.0, (y / size) * 2.0, 7, 3, 113)
					const d = r + (wobble - 0.5) * 0.32
					if (d < 1) {
						const softEdge = Math.pow(Math.max(0, 1 - d), 0.72)
						a = softEdge * (0.72 + 0.28 * tex)
					}
				}
			} else if (kind === 'foliage') {
				// Natural 3-blade organic leaf / grass tuft silhouette (matching TheFlow STAMP/FX grass)
				const blades: ReadonlyArray<[number, number, number, number]> = [
					[0.0, 0.0, 0.24, 0.92],
					[-0.36, -0.34, 0.2, 0.78],
					[0.34, 0.36, 0.2, 0.74]
				]
				for (const [ox, tilt, bw, bh] of blades) {
					const py = (dy - 0.82) / -bh // 0 at base, 1 at tip
					if (py < 0 || py > 1) continue
					const curveX = dx - ox - tilt * py * py * 0.85
					const halfW = bw * Math.sin(Math.pow(py, 0.65) * Math.PI)
					if (Math.abs(curveX) <= halfW) {
						const edgeSoft = Math.max(0, Math.min(1, (halfW - Math.abs(curveX)) * 18))
						a = Math.max(a, edgeSoft * (0.85 + 0.15 * py))
					}
				}
			} else {
				// Standard round with smooth cosine falloff
				if (r < 1) {
					const inner = Math.max(0, Math.min(0.96, hardness * 0.94))
					if (r <= inner) {
						a = 1
					} else {
						const t = (r - inner) / Math.max(1e-4, 1 - inner)
						a = 0.5 * (1 + Math.cos(Math.PI * t))
					}
				}
			}

			const off = (y * size + x) * 4
			data[off] = 255
			data[off + 1] = 255
			data[off + 2] = 255
			data[off + 3] = Math.max(0, Math.min(255, Math.round(a * 255)))
		}
	}
	return { width: size, height: size, data }
}

/** Browser helper returning a cached HTMLCanvasElement for any built-in grain texture. */
export function getGrainCanvas(grainId: string, size = 256): HTMLCanvasElement | null {
	if (typeof document === 'undefined') return null
	const key = `grain:${grainId}:${size}`
	const hit = canvasCache.get(key)
	if (hit) return hit

	const c = document.createElement('canvas')
	c.width = size
	c.height = size
	const ctx = c.getContext('2d')
	if (!ctx) return null
	const buf = generateGrainBuffer(grainId, size)
	const img = ctx.createImageData(size, size)
	img.data.set(buf.data)
	ctx.putImageData(img, 0, 0)
	canvasCache.set(key, c)
	return c
}

/** Browser helper returning a cached HTMLCanvasElement for any procedural tip mask. */
export function getProceduralTipCanvas(
	kind: BrushTipKind,
	hardness: number,
	size = 192
): HTMLCanvasElement | null {
	if (typeof document === 'undefined') return null
	const qHard = Math.round(Math.max(0, Math.min(1, hardness)) * 20) / 20
	const key = `tip:${kind}:${qHard}:${size}`
	const hit = canvasCache.get(key)
	if (hit) return hit

	const c = document.createElement('canvas')
	c.width = size
	c.height = size
	const ctx = c.getContext('2d')
	if (!ctx) return null
	const buf = generateProceduralTipBuffer(kind, size, qHard)
	const img = ctx.createImageData(size, size)
	img.data.set(buf.data)
	ctx.putImageData(img, 0, 0)
	canvasCache.set(key, c)
	return c
}

/** Loads a registered bitmap asset (from .abr / custom import) into a cached canvas. */
export async function loadBitmapAssetCanvas(id: string): Promise<HTMLCanvasElement | null> {
	if (typeof document === 'undefined') return null
	const key = `asset:${id}`
	const hit = canvasCache.get(key)
	if (hit) return hit
	const asset = bitmapRegistry.get(id)
	if (!asset) return null
	return new Promise((resolve) => {
		const img = new Image()
		img.onload = () => {
			const c = document.createElement('canvas')
			c.width = Math.max(1, img.naturalWidth || asset.width)
			c.height = Math.max(1, img.naturalHeight || asset.height)
			const ctx = c.getContext('2d')
			if (ctx) ctx.drawImage(img, 0, 0)
			canvasCache.set(key, c)
			resolve(c)
		}
		img.onerror = () => resolve(null)
		img.src = asset.dataUrl
	})
}

const previewCache = new Map<string, string>()

/**
 * Generates a crisp S-curve stroke thumbnail preview for the dockable Brushes Library
 * and Radial Palette using real tip shape, grain breakup, taper, and pressure curve.
 */
export function renderBrushStrokePreviewDataUrl(
	preset: BrushPreset,
	width = 180,
	height = 36,
	inkHex = '#f0e7de'
): string {
	if (typeof document === 'undefined') return ''
	const key = `${preset.id}:${preset.tip.kind}:${preset.tip.hardness}:${preset.tip.roundness}:${preset.tip.spacing}:${preset.grain.enabled}:${preset.grain.grainId}:${preset.wet.enabled}:${preset.impasto.enabled}:${inkHex}`
	const hit = previewCache.get(key)
	if (hit) return hit

	const c = document.createElement('canvas')
	c.width = width
	c.height = height
	const ctx = c.getContext('2d')
	if (!ctx) return ''

	const tipKind = preset.tip.kind === 'bitmap' ? 'round' : preset.tip.kind
	const tipCanvas = getProceduralTipCanvas(tipKind, preset.tip.hardness, 64)
	const tinted = document.createElement('canvas')
	tinted.width = 64
	tinted.height = 64
	const tctx = tinted.getContext('2d')
	if (tctx && tipCanvas) {
		tctx.globalCompositeOperation = 'source-over'
		tctx.clearRect(0, 0, 64, 64)
		tctx.drawImage(tipCanvas, 0, 0, 64, 64)
		tctx.globalCompositeOperation = 'source-in'
		tctx.fillStyle = inkHex
		tctx.fillRect(0, 0, 64, 64)
		tctx.globalCompositeOperation = 'source-over'
	}

	const steps = preset.tip.kind === 'spray' || preset.tip.scatterX > 0.25 ? 26 : 46
	const previewDiam = Math.max(5, Math.min(20, 7 + Math.sqrt(preset.tip.size) * 1.15))
	const previewOp = Math.max(0.55, preset.opacity)
	const previewFlow = Math.max(0.55, preset.flow)

	// Subtle translucent wash backing for Wet/Smudge presets so they always read crisply in the library
	if (preset.wet.enabled) {
		ctx.save()
		ctx.strokeStyle = inkHex
		ctx.globalAlpha = 0.22
		ctx.lineWidth = Math.max(8, previewDiam * 0.85)
		ctx.lineCap = 'round'
		ctx.beginPath()
		for (let i = 0; i <= 32; i++) {
			const u = i / 32
			const x = 14 + u * (width - 28)
			const y = height * 0.5 - Math.sin(u * Math.PI * 2) * (height * 0.24)
			if (i === 0) ctx.moveTo(x, y)
			else ctx.lineTo(x, y)
		}
		ctx.stroke()
		ctx.restore()
	}

	for (let i = 0; i <= steps; i++) {
		const u = i / steps
		const x = 14 + u * (width - 28)
		const y = height * 0.5 - Math.sin(u * Math.PI * 2) * (height * 0.24)
		const pressure = Math.max(0.28, Math.sin(u * Math.PI))
		const dab: InterpolatedDab = {
			x,
			y,
			pressure,
			tilt: 0.72,
			azimuth: 0,
			barrel: 0,
			direction: Math.atan2(-Math.cos(u * Math.PI * 2) * 0.5, 1),
			velocity: 0.5,
			distance: u * 200,
			startTaperFactor: Math.min(1, u * 4 + 0.22),
			endTaperFactor: Math.min(1, (1 - u) * 4 + 0.22),
			randSeed: hashRand01(i + 1, 71),
			index: i
		}
		const ep = evaluateDabParameters(preset, dab, 11, previewDiam, previewOp, previewFlow, 1)
		ctx.save()
		ctx.globalAlpha = Math.max(0.18, Math.min(1, ep.opacity * Math.max(0.45, ep.flow)))
		const jx = (hashRand01(i, 13) - 0.5) * ep.scatterX * 4
		const jy = (hashRand01(i, 29) - 0.5) * ep.scatterY * 4
		ctx.translate(x + jx, y + jy)
		ctx.rotate(ep.angleRad)
		ctx.scale(1, Math.max(0.26, ep.roundness))
		const sz = Math.max(3, ep.size)
		if (tctx && tipCanvas) {
			ctx.drawImage(tinted, -sz * 0.5, -sz * 0.5, sz, sz)
		} else {
			ctx.fillStyle = inkHex
			ctx.beginPath()
			ctx.arc(0, 0, sz * 0.5, 0, Math.PI * 2)
			ctx.fill()
		}
		ctx.restore()
	}

	// Crisp subtle ridge glint for 3D Impasto brushes
	if (preset.impasto.enabled) {
		ctx.save()
		ctx.strokeStyle = '#ffffff'
		ctx.globalAlpha = 0.35
		ctx.lineWidth = 1
		ctx.lineCap = 'round'
		ctx.beginPath()
		for (let i = 2; i <= 30; i++) {
			const u = i / 32
			const x = 14 + u * (width - 28)
			const y = height * 0.5 - Math.sin(u * Math.PI * 2) * (height * 0.24) - 2
			if (i === 2) ctx.moveTo(x, y)
			else ctx.lineTo(x, y)
		}
		ctx.stroke()
		ctx.restore()
	}

	const url = c.toDataURL('image/png')
	previewCache.set(key, url)
	if (previewCache.size > 128) {
		const oldest = previewCache.keys().next().value
		if (oldest) previewCache.delete(oldest)
	}
	return url
}

export function clearBrushPreviewCache(): void {
	previewCache.clear()
}
