// Procedural Tip & Seamless Grain Texture Atlas + Bitmap Registry
// -----------------------------------------------------------------
// Description: Generates deterministic tileable paper/canvas grains and rich
// high-res brush tip bitmaps (256px) in pure Uint8ClampedArray / HTMLCanvasElement,
// manages imported .abr & .imagelab-brush bitmap assets, and renders stroke previews.

import { evaluateDabParameters, hashRand01 } from './brushCurves'
import type { BrushBitmapAsset, BrushPreset, BrushTipKind, InterpolatedDab } from './brushTypes'

export const BUILTIN_GRAIN_IDS = [
	{ id: 'paper-cold', label: 'Cold-Press 300gsm' },
	{ id: 'paper-rough', label: 'Rough Torchon' },
	{ id: 'paper-hot', label: 'Hot-Press Satin' },
	{ id: 'paper-washi', label: 'Washi Rice Fiber' },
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
				// Fine hand-primed Belgian portrait linen (smooth C∞ tabby weave, organic slub & gesso priming)
				const warpU = (tileableFbm(u, v, 8, 2, 13) - 0.5) * 0.012
				const warpV = (tileableFbm(u + 0.37, v + 0.61, 8, 2, 29) - 0.5) * 0.012
				const uu = u + warpU
				const vv = v + warpV
				const threads = 44
				const warpThread = 0.5 + 0.5 * Math.cos(uu * Math.PI * 2 * threads)
				const weftThread = 0.5 + 0.5 * Math.cos(vv * Math.PI * 2 * threads)
				const tabby =
					0.5 + 0.5 * Math.cos(uu * Math.PI * threads) * Math.cos(vv * Math.PI * threads)
				const weave = Math.max(warpThread * (0.64 + 0.36 * tabby), weftThread * (1 - 0.36 * tabby))
				const slub = tileableFbm(uu, vv, 14, 3, 19)
				const gesso = tileableValueNoise(u * 64, v * 64, 64, 79)
				const raw = weave * 0.52 + slub * 0.3 + gesso * 0.18
				h = smoothstepRange(0.2, 0.82, raw) * 0.84 + 0.1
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
				// Authentic sanded pastel card (Canson Mi-Teintes / Sennelier La Carte):
				// tight crisp mineral pumice grit + subtle laid paper tooth (ZERO coarse cloudy blobs!)
				const warpU = (tileableFbm(u, v, 8, 2, 19) - 0.5) * 0.025
				const warpV = (tileableFbm(u + 0.43, v + 0.27, 8, 2, 53) - 0.5) * 0.025
				const paperWeave = tileableValueNoise((u + warpU) * 28, (v + warpV) * 28, 28, 43)
				const sandMed = tileableValueNoise((u + warpU) * 56, (v + warpV) * 56, 56, 83)
				const sandFine = tileableValueNoise(u * 104, v * 104, 104, 137)
				const gritSpark = hashRand01(x * 29 + y * 463, 191)
				const raw = paperWeave * 0.26 + sandMed * 0.36 + sandFine * 0.24 + gritSpark * 0.14
				// High-contrast crisp peaks & sharp valleys so Height mode bites cleanly like real pastel board
				h = smoothstepRange(0.28, 0.72, raw) * 0.96 + 0.02
			} else if (grainId === 'watercolor-bloom') {
				const a = tileableFbm(u, v, 4, 4, 11)
				const b = tileableFbm(u + 0.37, v + 0.61, 6, 3, 59)
				h = 0.25 + 0.7 * Math.abs(a - b) * 1.8
			} else if (grainId === 'paper-rough') {
				// Heavy handmade Torchon cold-press cotton (deep pronounced valleys for strong granulation)
				const warpU = tileableFbm(u, v, 4, 3, 19) * 0.09
				const warpV = tileableFbm(u + 0.31, v + 0.67, 4, 3, 53) * 0.09
				const hills = tileableFbm(u + warpU, v + warpV, 6, 4, 89)
				const pockets = tileableValueNoise((u + warpU) * 18, (v + warpV) * 18, 18, 127)
				const micro = tileableValueNoise(u * 48, v * 48, 48, 163)
				h = Math.pow(hills * 0.44 + pockets * 0.42 + micro * 0.14, 1.18)
			} else if (grainId === 'paper-hot') {
				// Fine silky Hot-Press 300gsm satin cotton (subtle micro-tooth for clean glazing & portraiture)
				const macro = tileableFbm(u, v, 8, 3, 29)
				const fine = tileableValueNoise(u * 40, v * 40, 40, 61)
				const silk = tileableValueNoise(u * 80, v * 80, 80, 101)
				h = 0.34 + (macro * 0.35 + fine * 0.4 + silk * 0.25) * 0.44
			} else if (grainId === 'paper-washi') {
				// Organic Japanese Kozo/Washi mulberry fibers (directional tangled filaments + porous pulp)
				const base = tileableFbm(u, v, 6, 4, 37)
				const f1 = Math.abs(tileableFbm(u * 1.6, v * 0.55, 8, 3, 73) - 0.5) * 2
				const f2 = Math.abs(tileableFbm(u * 0.6 + 0.2, v * 1.7 + 0.4, 8, 3, 139) - 0.5) * 2
				const fibers = Math.max(0, 1 - Math.min(f1, f2) * 3.4)
				h = Math.min(1, base * 0.62 + fibers * 0.45)
			} else {
				// Default: Arches-inspired Cold-Press 300gsm cotton watercolor paper tooth
				const warpU = tileableFbm(u, v, 4, 3, 17) * 0.05
				const warpV = tileableFbm(u + 0.53, v + 0.19, 4, 3, 47) * 0.05
				const low = tileableFbm(u + warpU, v + warpV, 7, 4, 7)
				const mid = tileableValueNoise((u + warpU) * 26, (v + warpV) * 26, 26, 23)
				const pit = tileableValueNoise(u * 56, v * 56, 56, 41)
				h = low * 0.45 + mid * 0.37 + pit * 0.18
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

/** Fast non-periodic 2D integer-hashed smooth value noise in `[0, 1]` (zero tiling artifacts). */
function fastHash2D(ix: number, iy: number, seed: number): number {
	let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0
	h = Math.imul(h ^ (h >>> 13), 1274126177)
	return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

function fastNoise2D(x: number, y: number, seed: number): number {
	const ix = Math.floor(x)
	const iy = Math.floor(y)
	const tx = x - ix
	const ty = y - iy
	const sx = tx * tx * (3 - 2 * tx)
	const sy = ty * ty * (3 - 2 * ty)
	const n00 = fastHash2D(ix, iy, seed)
	const n10 = fastHash2D(ix + 1, iy, seed)
	const n01 = fastHash2D(ix, iy + 1, seed)
	const n11 = fastHash2D(ix + 1, iy + 1, seed)
	const nx0 = n00 + (n10 - n00) * sx
	const nx1 = n01 + (n11 - n01) * sx
	return nx0 + (nx1 - nx0) * sy
}

function fastFbm2D(x: number, y: number, octaves: number, seed: number): number {
	let sum = 0
	let amp = 0.5
	let norm = 0
	let fx = x
	let fy = y
	for (let i = 0; i < octaves; i++) {
		sum += fastNoise2D(fx, fy, seed + i * 31) * amp
		norm += amp
		amp *= 0.52
		// Slight octave rotation eliminates axis-aligned grid artifacts in billowing clouds
		const nx = fx * 1.62 - fy * 1.2
		const ny = fx * 1.2 + fy * 1.62
		fx = nx
		fy = ny
	}
	return sum / norm
}

function smoothstepRange(edge0: number, edge1: number, x: number): number {
	if (edge0 === edge1) return x < edge0 ? 0 : 1
	const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
	return t * t * (3 - 2 * t)
}

function mixLerp(a: number, b: number, t: number): number {
	return a + (b - a) * t
}

/**
 * Pure 2-pass procedural fluid-mist & micro-droplet splash tip synthesizer (100% original MIT-0 math).
 * Pass 1 sculpts 2-stage domain-warped volumetric vapor plumes & broken waterline foam lace;
 * Pass 2 stamps hundreds of crisp multi-scale droplets, micro-mist specks, and splash bursts.
 */
function fillSplashTipBuffer(
	kind: 'splash-plume' | 'splash-mist' | 'splash-arc',
	size: number,
	hardness: number,
	outRgba: Uint8ClampedArray
): void {
	const buf = new Float32Array(size * size)
	const cx = (size - 1) * 0.5
	const cy = (size - 1) * 0.5
	const maxR = size * 0.48
	const pxScale = size / 256
	const crispBoost = 0.8 + hardness * 0.35

	const stampDisc = (
		nx: number,
		ny: number,
		radPx: number,
		alpha: number,
		aspect = 1,
		angleRad = 0,
		softness = 0.5
	) => {
		const pcx = cx + nx * maxR
		const pcy = cy + ny * maxR
		const rx = Math.max(0.45, radPx)
		const ry = Math.max(0.45, radPx * aspect)
		const bound = Math.ceil(Math.max(rx, ry) + 1.5)
		const x0 = Math.max(0, Math.floor(pcx - bound))
		const x1 = Math.min(size - 1, Math.ceil(pcx + bound))
		const y0 = Math.max(0, Math.floor(pcy - bound))
		const y1 = Math.min(size - 1, Math.ceil(pcy + bound))
		const ca = Math.cos(angleRad)
		const sa = Math.sin(angleRad)
		const core = Math.max(0.1, 1 - softness)
		const invEdge = 1 / Math.max(0.05, 1.12 - core)
		for (let y = y0; y <= y1; y++) {
			const dy = y - pcy
			const row = y * size
			for (let x = x0; x <= x1; x++) {
				const dx = x - pcx
				const lx = (dx * ca + dy * sa) / rx
				const ly = (-dx * sa + dy * ca) / ry
				const d = Math.hypot(lx, ly)
				if (d < 1.12) {
					const fall = d <= core ? 1 : Math.max(0, 1 - (d - core) * invEdge)
					const v = alpha * fall * fall
					const idx = row + x
					// Soft additive blend capped at 1 builds realistic liquid density in clusters
					const cur = buf[idx]!
					buf[idx] = cur + v * (1 - cur * 0.72)
				}
			}
		}
	}

	// Pass 1: 2-stage rotated-octave domain-warped volumetric mist & foam clouds
	for (let y = 0; y < size; y++) {
		const dy = (y - cy) / maxR
		const row = y * size
		for (let x = 0; x < size; x++) {
			const dx = (x - cx) / maxR
			const r = Math.hypot(dx, dy)
			if (r >= 1.02) continue
			const edgeFade = smoothstepRange(1.01, 0.74, r)

			// 2-stage domain warp creates authentic billowing fluid/spray turbulence
			const px = dx * 2.4 + 4.2
			const py = dy * 2.4 + 3.7
			const qx = fastFbm2D(px, py, 3, 29) - 0.5
			const qy = fastFbm2D(px + 5.3, py + 2.9, 3, 71) - 0.5
			const turb = fastFbm2D(px * 1.18 + qx * 2.1, py * 1.18 + qy * 2.1, 4, 113)
			const fineMist = fastFbm2D(px * 3.8 + qx * 1.4, py * 3.8 + qy * 1.4, 3, 193)
			const microGrain = fastHash2D(x, y, 257)

			let density = 0

			if (kind === 'splash-plume') {
				// Dramatic wide water-spray eruption: dense surging waterline base exploding into billowing mist plumes
				const wx = dx + qx * 0.42
				const wy = dy + qy * 0.42
				const lobes: ReadonlyArray<[number, number, number, number, number]> = [
					[-0.02, 0.34, 0.66, 0.28, 1.12], // heavy turbulent base
					[0.24, 0.39, 0.4, 0.21, 1.24], // rich dark impact anchor right-base
					[-0.12, 0.06, 0.46, 0.44, 0.9], // rising central-left eruption column
					[-0.24, -0.26, 0.38, 0.32, 0.56], // broader feathering upper mist crest
					[0.34, 0.12, 0.46, 0.34, 0.78], // right billowing mist shoulder
					[-0.5, 0.22, 0.4, 0.26, 0.74] // left spray wing
				]
				let env = 0
				for (let i = 0; i < lobes.length; i++) {
					const [lx, ly, rx, ry, wt] = lobes[i]!
					const d = Math.hypot((wx - lx) / rx, (wy - ly) / ry)
					if (d < 1) {
						const p = Math.pow(1 - d * d, 1.45) * wt
						env = env + p * (1 - env * 0.5)
					}
				}
				// Organic broken horizontal waterline foam lace across the splash base
				const baseBand =
					Math.exp(-Math.pow((dy - 0.47) / 0.12, 2)) * smoothstepRange(0.92, 0.32, Math.abs(dx))
				const hNoise = fastFbm2D(dx * 2.1 + qx * 1.1, dy * 13.5 + qy * 1.8, 3, 227)
				const foamLace = baseBand * smoothstepRange(0.45, 0.78, hNoise) * 0.78

				// High-contrast volumetric billow with crisp granular spray dissolution at fringes
				const cloudMask = smoothstepRange(0.27, 0.74, turb * 0.68 + fineMist * 0.32)
				const vapor = env * cloudMask
				const sprayGrain =
					0.52 + 0.48 * smoothstepRange(0.22, 0.76, fineMist * 0.72 + microGrain * 0.28)
				const coreBoost = smoothstepRange(0.55, 1.15, env * turb * 1.55) * 0.42
				density = Math.max((vapor * sprayGrain + coreBoost) * 1.04, foamLace) * edgeFade
			} else if (kind === 'splash-mist') {
				// Airy twin-pocket drifting mist with bold negative space & wispy foaming lace
				const wx = dx + qx * 0.46
				const wy = dy + qy * 0.42
				const pockets: ReadonlyArray<[number, number, number, number, number]> = [
					[-0.5, 0.16, 0.36, 0.38, 1.18], // lush dense left cloud pocket
					[0.08, -0.16, 0.34, 0.4, 1.14], // elevated central-right mist crest
					[0.48, -0.02, 0.4, 0.22, 0.74], // sweeping right drift plume
					[0.74, -0.1, 0.24, 0.16, 0.56] // delicate far-right feather tail
				]
				let env = 0
				for (let i = 0; i < pockets.length; i++) {
					const [lx, ly, rx, ry, wt] = pockets[i]!
					const d = Math.hypot((wx - lx) / rx, (wy - ly) / ry)
					if (d < 1) {
						const p = Math.pow(1 - d * d, 1.55) * wt
						if (p > env) env = p
					}
				}
				const cloudMask = smoothstepRange(0.32, 0.76, turb * 0.65 + fineMist * 0.35)
				const cloud = env * cloudMask
				// Subtle organic tangled foam-lace filaments drifting beneath the airy middle gap
				const wakeEnv = Math.exp(-Math.pow((dx - 0.1) / 0.48, 2) - Math.pow((dy - 0.28) / 0.16, 2))
				const ridged =
					1 - Math.abs(fastFbm2D(dx * 5.2 + qx * 1.8, dy * 8.4 + qy * 1.6, 3, 311) * 2 - 1)
				const lace =
					wakeEnv *
					Math.pow(smoothstepRange(0.62, 0.94, ridged), 2.1) *
					smoothstepRange(0.35, 0.7, fineMist) *
					0.68
				const mistBreak =
					0.54 + 0.46 * smoothstepRange(0.22, 0.76, fineMist * 0.68 + microGrain * 0.32)
				const coreBoost = smoothstepRange(0.5, 1.1, env * turb * 1.62) * 0.5
				density = Math.max((cloud * mistBreak + coreBoost) * 1.12, lace * 1.08) * edgeFade
			} else {
				// 'splash-arc': jagged torn liquid water-sheet & kinetic droplet burst along +X (zero smooth crescent fog)
				const wx = dx + qx * 0.52
				const wy = dy + qy * 0.46
				const yNorm = wy / 0.8
				const spineX = -0.18 + 0.46 * Math.max(-0.45, 1 - yNorm * yNorm)
				const distSpine = Math.abs(wx - spineX)
				const alongFade = smoothstepRange(1.04, 0.16, Math.abs(yNorm))
				const crestEnv = Math.exp(-Math.pow(distSpine / 0.22, 2)) * alongFade
				const wakeEnv =
					Math.exp(-Math.pow((wx - (spineX - 0.12)) / 0.28, 2)) *
					smoothstepRange(0.95, 0.18, Math.abs(yNorm)) *
					0.46

				const ridged =
					1 - Math.abs(fastFbm2D(dx * 6.4 + qx * 2.5, dy * 6.4 + qy * 2.5, 4, 389) * 2 - 1)
				const tornWeb = Math.pow(smoothstepRange(0.5, 0.92, ridged), 1.45)
				const sheet =
					crestEnv *
					smoothstepRange(0.38, 0.82, tornWeb * 0.65 + turb * 0.35) *
					(0.42 + 0.58 * smoothstepRange(0.28, 0.78, fineMist * 0.65 + microGrain * 0.35))
				const mistWake = wakeEnv * smoothstepRange(0.44, 0.86, turb * 0.55 + fineMist * 0.45) * 0.44
				density = Math.max(sheet * 1.18, mistWake) * edgeFade
			}

			if (density > 0.003) {
				buf[row + x] = Math.min(1, density * crispBoost)
			}
		}
	}

	// Pass 2: Clustered multi-scale crisp spray droplets & glittering fine micro-mist
	if (kind === 'splash-plume') {
		// 640 crisp atmospheric micro-specks & water beads erupting outward around the plume
		for (let i = 0; i < 640; i++) {
			const ang = -Math.PI + hashRand01(i * 13 + 1, 401) * Math.PI * 1.18 - 0.09
			const dist = 0.18 + Math.pow(hashRand01(i * 17 + 3, 409), 0.74) * 0.78
			const nx = Math.cos(ang) * dist * 0.96 + (hashRand01(i * 19, 419) - 0.5) * 0.18
			const ny = 0.36 + Math.sin(ang) * dist * 0.88
			const rn = Math.hypot(nx, ny)
			if (rn > 0.96) continue
			const isDrop = hashRand01(i * 23 + 7, 421) > 0.84
			const rad =
				(isDrop
					? 1.1 + hashRand01(i * 29, 425) * 1.9
					: 0.42 + Math.pow(hashRand01(i * 31 + 5, 427), 2.1) * 1.35) * pxScale
			const alpha =
				(isDrop ? 0.52 + hashRand01(i * 37, 431) * 0.44 : 0.24 + hashRand01(i * 41, 433) * 0.56) *
				smoothstepRange(0.97, 0.55, rn)
			stampDisc(nx, ny, rad, alpha, isDrop ? 0.68 : 0.85, ang, isDrop ? 0.38 : 0.58)
		}
	} else if (kind === 'splash-mist') {
		// 720 shimmering fine mist specks clustered around the drifting pockets & trailing lace
		const pockets: ReadonlyArray<[number, number, number, number]> = [
			[-0.5, 0.14, 0.42, 0.44],
			[0.08, -0.16, 0.4, 0.46],
			[0.48, -0.02, 0.44, 0.28],
			[0.14, 0.24, 0.48, 0.22]
		]
		for (let i = 0; i < 720; i++) {
			const c = pockets[i % pockets.length]!
			const a = hashRand01(i * 13 + 2, 503) * Math.PI * 2
			const d = Math.pow(hashRand01(i * 17 + 5, 509), 0.62)
			const nx = c[0] + Math.cos(a) * c[2] * d
			const ny = c[1] + Math.sin(a) * c[3] * d
			const rn = Math.hypot(nx, ny)
			if (rn > 0.96) continue
			const rad = (0.38 + Math.pow(hashRand01(i * 23 + 3, 521), 2.6) * 1.85) * pxScale
			const alpha = (0.22 + hashRand01(i * 29 + 7, 523) * 0.64) * smoothstepRange(0.97, 0.56, rn)
			stampDisc(nx, ny, rad, alpha, 0.78 + hashRand01(i, 541) * 0.22, a, 0.52)
		}
	} else {
		// 'splash-arc': 580 clustered kinetic droplets + bursting satellite micro-spray flying forward off the crest
		const clusterCount = 26
		for (let c = 0; c < clusterCount; c++) {
			const tc = (hashRand01(c * 17 + 3, 601) * 2 - 1) * 0.88
			const baseSpineX = -0.22 + 0.52 * Math.max(-0.45, 1 - tc * tc)
			const baseSpineY = tc * 0.74
			const burstAng = Math.atan2(tc * 0.9, 1.0) + (hashRand01(c * 19 + 5, 607) - 0.5) * 0.65
			const clusterDist = 0.04 + hashRand01(c * 23 + 7, 613) * 0.44
			const clX = baseSpineX + Math.cos(burstAng) * clusterDist
			const clY = baseSpineY + Math.sin(burstAng) * clusterDist
			// Each splash cluster has 1-2 bold primary droplets + 18-24 orbiting spray beads
			const dropsInCluster = 22
			for (let k = 0; k < dropsInCluster; k++) {
				const idx = c * 31 + k
				const isHero = k < 2
				const spread = isHero ? 0.035 : 0.04 + Math.pow(hashRand01(idx * 13, 617), 0.72) * 0.22
				const oa = burstAng + (hashRand01(idx * 17, 619) - 0.5) * (isHero ? 1.2 : 2.8)
				const nx = clX + Math.cos(oa) * spread
				const ny = clY + Math.sin(oa) * spread
				const rn = Math.hypot(nx, ny)
				if (rn > 0.96) continue
				const rad =
					(isHero
						? 2.1 + hashRand01(idx * 23, 631) * 2.4
						: 0.45 + Math.pow(hashRand01(idx * 29, 641), 1.9) * 1.9) * pxScale
				const alpha =
					(isHero
						? 0.76 + hashRand01(idx * 37, 643) * 0.24
						: 0.34 + hashRand01(idx * 41, 647) * 0.58) * smoothstepRange(0.97, 0.58, rn)
				stampDisc(nx, ny, rad, alpha, isHero ? 0.65 : 0.76, burstAng, isHero ? 0.25 : 0.42)
			}
		}
	}

	for (let i = 0; i < size * size; i++) {
		const off = i * 4
		outRgba[off] = 255
		outRgba[off + 1] = 255
		outRgba[off + 2] = 255
		outRgba[off + 3] = Math.max(0, Math.min(255, Math.round(buf[i]! * 255)))
	}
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
	if (kind === 'splash-plume' || kind === 'splash-mist' || kind === 'splash-arc') {
		fillSplashTipBuffer(kind, size, hardness, data)
		return { width: size, height: size, data }
	}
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
			} else if (kind === 'oil-filbert') {
				// Classic Alla Prima tapered oval hog-bristle filbert:
				// clean cohesive lateral edges (zero fuzzy sponge halo!), subtle organic longitudinal bristle hairs
				const qx = fastFbm2D(dx * 2.4 + 2.1, dy * 2.4 + 5.7, 2, 411) - 0.5
				const qy = fastFbm2D(dx * 2.4 + 6.3, dy * 2.4 + 1.9, 2, 439) - 0.5
				const strands = fastFbm2D(dx * 1.4 + qx * 0.3, dy * 20.0 + qy * 0.7, 3, 467)
				const fineHairs = fastNoise2D(dx * 2.0, dy * 44.0 + qy * 1.4, 491)
				// Smooth almond silhouette: decisive creamy sides, lightly feathered bristle crown along ±X
				const taper = 1 - Math.max(0, dx) * 0.18
				const ex = (dx + qx * 0.04) / 0.56
				const ey = (dy + qy * 0.035) / (0.88 * Math.max(0.58, taper))
				// Only fray slightly at leading/trailing bristle tips (not sideways along stroke edges!)
				const tipFactor = smoothstepRange(0.25, 0.9, Math.abs(ex))
				const d = Math.hypot(ex, ey) + (strands - 0.5) * (0.04 + 0.1 * tipFactor)
				if (d < 1.02) {
					const body = smoothstepRange(1.01, 0.76 - (1 - hardness) * 0.24, d)
					const hairTex = 0.8 + 0.14 * strands + 0.06 * fineHairs
					a = Math.min(1, body * hairTex * (0.98 + hardness * 0.08))
				}
			} else if (kind === 'oil-hog') {
				// Heavy-body chiseled flat hog bright: decisive crisp side edges (like viscous oil paint!),
				// irregular bristle clump profile along the leading/trailing chisel tips
				const qx = fastFbm2D(dx * 2.8 + 4.4, dy * 2.8 + 1.8, 2, 509) - 0.5
				const qy = fastFbm2D(dx * 2.8 + 1.2, dy * 2.8 + 7.1, 2, 523) - 0.5
				const clumps = fastFbm2D(dx * 1.2 + qx * 0.25, dy * 16.0 + qy * 0.6, 3, 547)
				const splitHairs = fastFbm2D(dx * 2.0, dy * 38.0 + qy * 1.3, 3, 571)
				const sx = Math.abs(dx + qx * 0.04) / 0.36
				const sy = Math.abs(dy + qy * 0.03) / 0.92
				const boxD = Math.pow(Math.pow(sx, 4.6) + Math.pow(sy, 4.6), 1 / 4.6)
				// Bristle splits protrude at leading/trailing chisel ends (X), while lateral sides (Y) stay crisp!
				const endFactor = smoothstepRange(0.2, 0.9, sx / Math.max(0.2, Math.hypot(sx, sy)))
				const splitPush =
					((clumps - 0.5) * 0.24 + (splitHairs - 0.5) * 0.14) * (0.22 + 0.78 * endFactor)
				const d = boxD + splitPush
				if (d < 1.04) {
					const mask = smoothstepRange(1.02, 0.84, d)
					const grooves = 0.72 + 0.2 * smoothstepRange(0.22, 0.8, clumps) + 0.08 * splitHairs
					a = Math.min(1, mask * grooves * (0.98 + hardness * 0.08))
				}
			} else if (kind === 'oil-knife') {
				// Beveled steel palette knife blade: crisp planar straight edge on the leading face,
				// thin flat steel profile perpendicular to +X, subtle pushed-paint ridge & broken skip flecks
				const microWobble = (fastFbm2D(dx * 4.0 + 3.1, dy * 8.0 + 1.5, 2, 613) - 0.5) * 0.04
				const skipNoise = fastFbm2D(dx * 3.2 + 1.7, dy * 14.0 + 5.2, 3, 641)
				const microPin = fastNoise2D(dx * 16.0, dy * 38.0, 661)
				// Crisp razor-thin beveled rectangle along Y with subtle angled shoulder taper at top/bottom
				const bevelTaper = 0.2 + 0.06 * (1 - Math.abs(dy))
				const sx = Math.abs(dx + microWobble) / bevelTaper
				const sy = Math.abs(dy) / 0.94
				const edge = Math.max(sx, sy)
				if (edge < 1.03) {
					const crispFace = smoothstepRange(1.02, 0.84, edge)
					// Slight pushed-paint bead along the leading (+X) and outer (+/-Y) steel edges
					const leadEdge = smoothstepRange(-0.1, 0.18, dx) * 0.14
					const sideBead = smoothstepRange(0.76, 0.93, Math.abs(dy)) * 0.16
					// Occasional dry-scrape paint skip breaks across the blade face
					const skipMask =
						0.72 + 0.28 * smoothstepRange(0.22, 0.76, skipNoise * 0.75 + microPin * 0.25)
					a = Math.min(1, crispFace * (skipMask + leadEdge + sideBead))
				}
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
			} else if (kind === 'pastel') {
				// Hand-held chunky beveled oil-pastel stick: sharp crumbly edges (zero fuzzy airbrush halo),
				// creamy parallel wax drag-grooves along +X, uneven chipped corners & dry chalk flecks
				const qx = fastFbm2D(dx * 4.5 + 5.1, dy * 4.5 + 2.3, 3, 149) - 0.5
				const qy = fastFbm2D(dx * 4.5 + 1.7, dy * 4.5 + 6.4, 3, 173) - 0.5
				const chip = fastFbm2D(dx * 7.5 + qx * 1.8, dy * 7.5 + qy * 1.8, 4, 211)
				// Bold parallel waxy drag-channels across Y so broadside strokes leave tactile creamy striations
				const waxGroove = fastFbm2D(dx * 1.9 + qx * 0.65, dy * 15.5 + qy * 1.1, 3, 251)
				const fineGrit = fastFbm2D(dx * 19.0 + 3.1, dy * 19.0 + 7.9, 3, 283)
				const speck = fastHash2D(x, y, 317)

				// Crisp chunky square-stick silhouette taller along Y (broadside perpendicular to +X drag)
				const sx = Math.abs(dx + qx * 0.1) / 0.44
				const sy = Math.abs(dy + qy * 0.12) / 0.9
				const boxD = Math.pow(Math.pow(sx, 3.8) + Math.pow(sy, 3.8), 1 / 3.8)
				// Broken crumbly chalk-stick corners & ragged edge bites
				const chippedD = boxD + (chip - 0.5) * 0.34 + (waxGroove - 0.5) * 0.18
				if (chippedD < 1.08) {
					// Steep crisp waxy border (NOT a soft fuzzy fade)
					const stickMask = smoothstepRange(1.0, 0.72, chippedD)
					const grooveBite =
						0.52 + 0.48 * smoothstepRange(0.24, 0.76, waxGroove * 0.7 + fineGrit * 0.3)
					const edgeBreak = smoothstepRange(
						0.32,
						0.72,
						chip * 0.45 + fineGrit * 0.38 + speck * 0.17
					)
					const coreBlend = smoothstepRange(0.92, 0.58, chippedD)
					const body = stickMask * mixLerp(edgeBreak, grooveBite, coreBlend)
					// Crisp detached chalk crumbs flaking just outside the chunky shoulder
					const shoulder =
						smoothstepRange(1.08, 0.88, chippedD) * smoothstepRange(0.7, 0.92, chippedD)
					const crumbs =
						shoulder * smoothstepRange(0.68, 0.86, fineGrit * 0.62 + speck * 0.38) * 0.9
					a = Math.min(1, Math.max(body * (0.94 + hardness * 0.16), crumbs))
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
					// Pass-1 organic feathered wet-sable blotch with soft mottled interior (zero smooth plastic circles!)
					const wobble = tileableFbm(x / size, y / size, 5, 3, 61)
					const tex = tileableFbm((x / size) * 2.0, (y / size) * 2.0, 7, 3, 113)
					const d = r + (wobble - 0.5) * 0.25
					if (d < 1) {
						const softEdge = Math.pow(Math.max(0, 1 - d), 0.55 + (1 - hardness) * 0.44)
						a = softEdge * (0.78 + 0.22 * tex)
					}
				}
			} else if (kind === 'watercolor-cloud') {
				// Multi-lobe billowy cotton-cloud watercolor mop tip (fluffy wispy edges, airy mottled puffs)
				const puffs: ReadonlyArray<[number, number, number, number]> = [
					[0.0, 0.0, 0.62, 1.0],
					[-0.36, -0.22, 0.48, 0.86],
					[0.34, -0.26, 0.44, 0.82],
					[-0.28, 0.34, 0.46, 0.84],
					[0.36, 0.24, 0.5, 0.88],
					[0.04, -0.44, 0.36, 0.72]
				]
				const u = x / size
				const v = y / size
				const warpX = (tileableFbm(u, v, 4, 3, 73) - 0.5) * 0.28
				const warpY = (tileableFbm(u + 0.37, v + 0.59, 4, 3, 131) - 0.5) * 0.28
				const fineWisp = tileableFbm(u * 2.2, v * 2.2, 8, 3, 197)
				const microFluff = tileableValueNoise(u * 20, v * 20, 20, 241)
				const wx = dx + warpX
				const wy = dy + warpY
				let cloud = 0
				for (let i = 0; i < puffs.length; i++) {
					const [px, py, pr, pw] = puffs[i]!
					const dist = Math.hypot(wx - px, wy - py) / pr
					if (dist < 1) {
						const puff = Math.pow(Math.max(0, 1 - dist * dist), 1.45 + (1 - hardness) * 0.85) * pw
						if (puff > cloud) cloud = puff
					}
				}
				if (cloud > 0.001) {
					const contain = r < 0.98 ? Math.pow(Math.max(0, 1 - Math.pow(r / 0.98, 2.4)), 0.8) : 0
					const mottle = 0.56 + 0.32 * fineWisp + 0.12 * microFluff
					a = Math.min(1, cloud * contain * mottle * 1.18)
				}
			} else if (kind === 'watercolor-sable') {
				// Pointed Kolinsky sable wash tip: crisp tapered belly with delicate capillary fibers
				const sx = dx / 0.88
				const sy = dy / 0.64
				const wobble = tileableFbm((x / size) * 1.4, (y / size) * 1.4, 6, 3, 83)
				const tipTap = sx > 0 ? Math.max(0.22, 1 - sx * 0.72) : 1
				const d = Math.hypot(sx, sy / tipTap) + (wobble - 0.5) * 0.16
				if (d < 1) {
					const inner = Math.max(0.18, hardness * 0.72)
					const falloff =
						d <= inner
							? 1
							: Math.pow(Math.max(0, 1 - (d - inner) / Math.max(1e-4, 1 - inner)), 0.75)
					a = falloff * (0.85 + 0.15 * wobble)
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

/** Returns an already-decoded cached bitmap canvas synchronously if ready. */
export function getCachedBitmapAssetCanvas(id: string | undefined): HTMLCanvasElement | null {
	if (!id) return null
	return canvasCache.get(`asset:${id}`) ?? null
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
	inkHex = '#f0e7de',
	bitmapTipCanvas?: HTMLCanvasElement | null
): string {
	if (typeof document === 'undefined') return ''
	const resolvedBmp =
		preset.tip.kind === 'bitmap'
			? (bitmapTipCanvas ?? getCachedBitmapAssetCanvas(preset.tip.tipId))
			: null
	const isCleanWater =
		Boolean(preset.watercolor?.enabled) &&
		(preset.watercolor?.depositionMode === 'water-wet' ||
			preset.watercolor?.depositionMode === 'water-push')
	const effectiveInk = isCleanWater ? '#5b96b2' : inkHex
	const key = `${preset.id}:${preset.tip.kind}:${preset.tip.tipId ?? ''}:${resolvedBmp ? 1 : 0}:${preset.tip.hardness}:${preset.tip.roundness}:${preset.tip.spacing}:${preset.tip.angle}:${preset.grain.enabled}:${preset.grain.grainId}:${preset.wet.enabled}:${preset.watercolor?.depositionMode ?? ''}:${preset.impasto.enabled}:${effectiveInk}`
	const hit = previewCache.get(key)
	if (hit) return hit

	const c = document.createElement('canvas')
	c.width = width
	c.height = height
	const ctx = c.getContext('2d')
	if (!ctx) return ''

	const tipKind = preset.tip.kind === 'bitmap' ? 'round' : preset.tip.kind
	const isSplashTip =
		tipKind === 'splash-plume' || tipKind === 'splash-mist' || tipKind === 'splash-arc'
	const previewTipPx = isSplashTip ? 96 : 64
	const tipCanvas =
		resolvedBmp ?? getProceduralTipCanvas(tipKind, preset.tip.hardness, previewTipPx)
	const tinted = document.createElement('canvas')
	tinted.width = previewTipPx
	tinted.height = previewTipPx
	const tctx = tinted.getContext('2d')
	if (tctx && tipCanvas) {
		tctx.globalCompositeOperation = 'source-over'
		tctx.clearRect(0, 0, previewTipPx, previewTipPx)
		tctx.drawImage(tipCanvas, 0, 0, previewTipPx, previewTipPx)
		tctx.globalCompositeOperation = 'source-in'
		tctx.fillStyle = effectiveInk
		tctx.fillRect(0, 0, previewTipPx, previewTipPx)
		tctx.globalCompositeOperation = 'source-over'
	}

	const steps = isSplashTip
		? 30
		: preset.tip.kind === 'spray' || preset.tip.scatterX > 0.25
			? 26
			: 46
	const previewDiam = isSplashTip
		? Math.max(14, Math.min(24, 10 + Math.sqrt(preset.tip.size) * 0.85))
		: Math.max(5, Math.min(20, 7 + Math.sqrt(preset.tip.size) * 1.15))
	const previewOp = isCleanWater ? 0.42 : Math.max(0.55, preset.opacity)
	const previewFlow = isCleanWater ? 0.45 : Math.max(0.55, preset.flow)

	// Subtle translucent wash backing for Wet/Smudge & Clean Water presets (skip textured oily-chalk/dry sticks!)
	if ((preset.wet.enabled && !preset.grain.enabled) || isCleanWater) {
		ctx.save()
		ctx.strokeStyle = effectiveInk
		ctx.globalAlpha = isCleanWater ? 0.26 : 0.22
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
		const flipXSign = preset.tip.flipXJitter && hashRand01(i + 3, 97) > 0.5 ? -1 : 1
		const flipYSign = preset.tip.flipYJitter && hashRand01(i + 7, 101) > 0.5 ? -1 : 1
		ctx.scale(flipXSign, flipYSign * Math.max(0.18, ep.roundness))
		const sz = Math.max(3, ep.size)
		if (tctx && tipCanvas) {
			ctx.drawImage(tinted, -sz * 0.5, -sz * 0.5, sz, sz)
		} else {
			ctx.fillStyle = effectiveInk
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
