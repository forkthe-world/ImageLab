// Perceptual OKLab Color Math, 5-Tone Hue-Shifted Ramps & Bayer Quantization
// --------------------------------------------------------------------------
// Description: 100% client-side TypeScript port of sprite_creator's color_oklab.py
// for sRGB <-> OKLab conversion, hue-shifted 5-tone pixel-art ramp expansion,
// optimal chroma-key background selection, and Bayer-dithered palette quantization.

import type { PaletteRamp, PixelDitherMode, StyleBible } from './types'

export const CHROMA_CANDIDATES: readonly string[] = [
	'#ff00ff',
	'#00ff00',
	'#00ffff',
	'#ff007f',
	'#ffff00'
]

// Normalized 2x2 and 4x4 ordered Bayer matrices in [-0.375..+0.375] / [-0.46875..+0.46875]
const BAYER_2 = new Float32Array([
	(0 + 0.5) / 4 - 0.5,
	(2 + 0.5) / 4 - 0.5,
	(3 + 0.5) / 4 - 0.5,
	(1 + 0.5) / 4 - 0.5
])

const BAYER_4 = new Float32Array([
	(0 + 0.5) / 16 - 0.5,
	(8 + 0.5) / 16 - 0.5,
	(2 + 0.5) / 16 - 0.5,
	(10 + 0.5) / 16 - 0.5,
	(12 + 0.5) / 16 - 0.5,
	(4 + 0.5) / 16 - 0.5,
	(14 + 0.5) / 16 - 0.5,
	(6 + 0.5) / 16 - 0.5,
	(3 + 0.5) / 16 - 0.5,
	(11 + 0.5) / 16 - 0.5,
	(1 + 0.5) / 16 - 0.5,
	(9 + 0.5) / 16 - 0.5,
	(15 + 0.5) / 16 - 0.5,
	(7 + 0.5) / 16 - 0.5,
	(13 + 0.5) / 16 - 0.5,
	(5 + 0.5) / 16 - 0.5
])

export function normalizeHex(value: string): string {
	const cleaned = value.trim().replace(/^#/, '')
	const full =
		cleaned.length === 3
			? `${cleaned[0]}${cleaned[0]}${cleaned[1]}${cleaned[1]}${cleaned[2]}${cleaned[2]}`
			: cleaned
	if (!/^[0-9a-fA-F]{6}$/.test(full)) return ''
	return `#${full.toLowerCase()}`
}

export function hexToRgb(hexColor: string): [number, number, number] {
	const norm = normalizeHex(hexColor)
	if (!norm) return [0, 0, 0]
	return [
		parseInt(norm.slice(1, 3), 16),
		parseInt(norm.slice(3, 5), 16),
		parseInt(norm.slice(5, 7), 16)
	]
}

export function rgbToHex(r: number, g: number, b: number): string {
	const c = (v: number) =>
		Math.max(0, Math.min(255, Math.round(v)))
			.toString(16)
			.padStart(2, '0')
	return `#${c(r)}${c(g)}${c(b)}`
}

function srgbChannelToLinear(u8: number): number {
	const c = Math.max(0, Math.min(1, u8 / 255))
	return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

function linearChannelToSrgbU8(lin: number): number {
	const c = Math.max(0, Math.min(1, lin))
	const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
	return Math.max(0, Math.min(255, Math.round(s * 255)))
}

export function srgbPixelToOklab(rU8: number, gU8: number, bU8: number): [number, number, number] {
	const r = srgbChannelToLinear(rU8)
	const g = srgbChannelToLinear(gU8)
	const b = srgbChannelToLinear(bU8)

	const lVal = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
	const mVal = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
	const sVal = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b

	const lC = Math.cbrt(Math.max(0, lVal))
	const mC = Math.cbrt(Math.max(0, mVal))
	const sC = Math.cbrt(Math.max(0, sVal))

	const L = 0.2104542553 * lC + 0.793617785 * mC - 0.0040720468 * sC
	const a = 1.9779984951 * lC - 2.428592205 * mC + 0.4505937099 * sC
	const bOut = 0.0259040371 * lC + 0.7827717662 * mC - 0.808675766 * sC
	return [L, a, bOut]
}

export function oklabPixelToSrgb(L: number, a: number, b: number): [number, number, number] {
	const lC = L + 0.3963377774 * a + 0.2158037573 * b
	const mC = L - 0.1055613458 * a - 0.0638541728 * b
	const sC = L - 0.0894841775 * a - 1.291485548 * b

	const lVal = lC * lC * lC
	const mVal = mC * mC * mC
	const sVal = sC * sC * sC

	const r = +4.0767416621 * lVal - 3.3077115913 * mVal + 0.2309699292 * sVal
	const g = -1.2684380046 * lVal + 2.6097574011 * mVal - 0.3413193965 * sVal
	const bOut = -0.0041960863 * lVal - 0.7034186147 * mVal + 1.707614701 * sVal

	return [linearChannelToSrgbU8(r), linearChannelToSrgbU8(g), linearChannelToSrgbU8(bOut)]
}

/** Converts an RGBA Uint8ClampedArray (length = N * 4) to packed OKLab Float32Array (length = N * 3). */
export function rgbaBufferToOklab(rgba: Uint8ClampedArray): Float32Array {
	const n = rgba.length >>> 2
	const out = new Float32Array(n * 3)
	for (let i = 0; i < n; i++) {
		const si = i * 4
		const [L, a, b] = srgbPixelToOklab(rgba[si]!, rgba[si + 1]!, rgba[si + 2]!)
		const di = i * 3
		out[di] = L
		out[di + 1] = a
		out[di + 2] = b
	}
	return out
}

export function oklabDistance(
	L1: number,
	a1: number,
	b1: number,
	L2: number,
	a2: number,
	b2: number
): number {
	const dL = L1 - L2
	const da = a1 - a2
	const db = b1 - b2
	return Math.sqrt(dL * dL + da * da + db * db)
}

export function shiftLightnessHex(hexColor: string, deltaL: number, chromaScale = 1.0): string {
	const [r, g, b] = hexToRgb(hexColor)
	const [L, a, bLab] = srgbPixelToOklab(r, g, b)
	const nextL = Math.max(0.04, Math.min(0.96, L + deltaL))
	const [nr, ng, nb] = oklabPixelToSrgb(nextL, a * chromaScale, bLab * chromaScale)
	return rgbToHex(nr, ng, nb)
}

function interp1d(x: number, xs: number[], ys: number[]): number {
	if (xs.length === 0) return 0
	if (x <= xs[0]!) return ys[0]!
	const last = xs.length - 1
	if (x >= xs[last]!) return ys[last]!
	for (let i = 0; i < last; i++) {
		const x0 = xs[i]!
		const x1 = xs[i + 1]!
		if (x >= x0 && x <= x1) {
			const span = x1 - x0
			const t = span > 1e-9 ? (x - x0) / span : 0
			return ys[i]! * (1 - t) + ys[i + 1]! * t
		}
	}
	return ys[last]!
}

/**
 * Expands a 1..N color ramp into 5 dark-to-light tones with subtle OKLab hue-shifting
 * (cool shadows: -b, slight +a; warm highlights: +b) and strictly monotonic lightness L.
 * Idempotent when given 5 unique colors already ordered by L.
 */
export function expandRampTo5HueShifted(colors: readonly string[]): string[] {
	const valid: string[] = []
	for (const c of colors) {
		const norm = normalizeHex(c)
		if (norm && !valid.includes(norm)) valid.push(norm)
	}
	if (valid.length === 0) return []

	const entries = valid
		.map((hex) => {
			const [r, g, b] = hexToRgb(hex)
			const lab = srgbPixelToOklab(r, g, b)
			return { hex, lab }
		})
		.sort((x, y) => x.lab[0] - y.lab[0])

	if (entries.length === 5) {
		return entries.map((e) => e.hex)
	}
	if (entries.length > 5) {
		const out: string[] = []
		for (let i = 0; i < 5; i++) {
			const idx = Math.round((i / 4) * (entries.length - 1))
			out.push(entries[idx]!.hex)
		}
		return out
	}

	const sampled: Array<[number, number, number]> = []
	if (entries.length === 1) {
		const [L0, a0, b0] = entries[0]!.lab
		const deltas = [-0.18, -0.09, 0, 0.09, 0.18]
		for (const d of deltas) {
			sampled.push([Math.max(0.07, Math.min(0.94, L0 + d)), a0, b0])
		}
	} else {
		const n = entries.length
		const srcT = entries.map((_, idx) => idx / (n - 1))
		const ls = entries.map((e) => e.lab[0])
		const as = entries.map((e) => e.lab[1])
		const bs = entries.map((e) => e.lab[2])
		for (let i = 0; i < 5; i++) {
			const t = i / 4
			sampled.push([interp1d(t, srcT, ls), interp1d(t, srcT, as), interp1d(t, srcT, bs)])
		}
		const span = sampled[4]![0] - sampled[0]![0]
		if (span < 0.24) {
			const centerL = sampled[2]![0]
			const half = Math.max(0.14, span * 0.65)
			for (let i = 0; i < 5; i++) {
				const lin = centerL - half + (2 * half * i) / 4
				sampled[i]![0] = Math.max(0.07, Math.min(0.94, lin))
			}
		}
	}

	let chromaSum = 0
	for (const s of sampled) chromaSum += Math.hypot(s[1], s[2])
	const meanChroma = chromaSum / 5
	const shiftScale = meanChroma < 0.025 ? 0.55 : 1.0
	const daShifts = [0.004, 0.002, 0, -0.001, -0.002]
	const dbShifts = [-0.015, -0.007, 0, 0.007, 0.015]
	for (let i = 0; i < 5; i++) {
		sampled[i]![1] += daShifts[i]! * shiftScale
		sampled[i]![2] += dbShifts[i]! * shiftScale
	}

	const minStep = 0.045
	sampled[0]![0] = Math.max(0.06, Math.min(0.72, sampled[0]![0]))
	for (let i = 1; i < 5; i++) {
		sampled[i]![0] = Math.max(
			0.06,
			Math.min(0.95, Math.max(sampled[i]![0], sampled[i - 1]![0] + minStep))
		)
	}

	return sampled.map(([L, a, b]) => {
		const [r, g, bOut] = oklabPixelToSrgb(L, a, b)
		return rgbToHex(r, g, bOut)
	})
}

/** Picks the solid chroma-key hex with the largest minimum OKLab distance from `paletteHex`. */
export function pickChromaKey(paletteHex: readonly string[]): string {
	const palLabs: Array<[number, number, number]> = []
	for (const c of paletteHex) {
		const norm = normalizeHex(c)
		if (!norm) continue
		const [r, g, b] = hexToRgb(norm)
		palLabs.push(srgbPixelToOklab(r, g, b))
	}
	if (palLabs.length === 0) return CHROMA_CANDIDATES[0]!

	let bestHex = CHROMA_CANDIDATES[0]!
	let bestMinDist = -1
	for (const cand of CHROMA_CANDIDATES) {
		const [cr, cg, cb] = hexToRgb(cand)
		const [cL, ca, cbLab] = srgbPixelToOklab(cr, cg, cb)
		let minD = Infinity
		for (const [pL, pa, pb] of palLabs) {
			const d = oklabDistance(pL, pa, pb, cL, ca, cbLab)
			if (d < minD) minD = d
		}
		if (minD > bestMinDist) {
			bestMinDist = minD
			bestHex = cand
		}
	}
	return bestHex
}

/**
 * Quantizes visible pixels (`alpha > 0`) of an RGBA buffer to `paletteHex` in OKLab space,
 * with `1.25x` lightness weight and optional ordered 2x2 or 4x4 Bayer dithering.
 */
export function quantizeToPalette(
	rgba: Uint8ClampedArray,
	width: number,
	height: number,
	paletteHex: readonly string[],
	strength = 1.0,
	ditherMode: PixelDitherMode = 'none'
): Uint8ClampedArray {
	const out = new Uint8ClampedArray(rgba)
	if (strength <= 0 || width <= 0 || height <= 0) return out

	const palRgb: Array<[number, number, number]> = []
	const palLab: Array<[number, number, number]> = []
	const seen = new Set<string>()
	for (const c of paletteHex) {
		const norm = normalizeHex(c)
		if (!norm || seen.has(norm)) continue
		seen.add(norm)
		const rgb = hexToRgb(norm)
		palRgb.push(rgb)
		palLab.push(srgbPixelToOklab(rgb[0], rgb[1], rgb[2]))
	}
	if (palRgb.length === 0) return out

	const palCount = palRgb.length
	const useB2 = ditherMode === 'bayer2'
	const useB4 = ditherMode === 'bayer4'

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const idx = (y * width + x) * 4
			if (out[idx + 3]! === 0) continue

			let [L, a, b] = srgbPixelToOklab(out[idx]!, out[idx + 1]!, out[idx + 2]!)
			if (useB2) {
				const bVal = BAYER_2[(y & 1) * 2 + (x & 1)]!
				L = Math.max(0, Math.min(1, L + bVal * 0.055))
			} else if (useB4) {
				const bVal = BAYER_4[(y & 3) * 4 + (x & 3)]!
				L = Math.max(0, Math.min(1, L + bVal * 0.055))
			}

			let bestIdx = 0
			let bestSq = Infinity
			for (let p = 0; p < palCount; p++) {
				const pLab = palLab[p]!
				const dL = (L - pLab[0]) * 1.25
				const da = a - pLab[1]
				const db = b - pLab[2]
				const sq = dL * dL + da * da + db * db
				if (sq < bestSq) {
					bestSq = sq
					bestIdx = p
				}
			}

			const target = palRgb[bestIdx]!
			if (strength >= 0.999) {
				out[idx] = target[0]
				out[idx + 1] = target[1]
				out[idx + 2] = target[2]
			} else {
				out[idx] = Math.round(out[idx]! * (1 - strength) + target[0] * strength)
				out[idx + 1] = Math.round(out[idx + 1]! * (1 - strength) + target[1] * strength)
				out[idx + 2] = Math.round(out[idx + 2]! * (1 - strength) + target[2] * strength)
			}
		}
	}

	return out
}

export function flattenStyleBiblePalette(bible: StyleBible | undefined | null): string[] {
	if (!bible) return []
	const seen = new Set<string>()
	const out: string[] = []
	const push = (hex: string) => {
		const norm = normalizeHex(hex)
		if (norm && !seen.has(norm)) {
			seen.add(norm)
			out.push(norm)
		}
	}
	if (bible.outlineColor) push(bible.outlineColor)
	for (const ramp of bible.paletteRamps) {
		for (const c of ramp.colors) push(c)
	}
	for (const c of bible.flatPalette ?? []) push(c)
	return out
}

function makeSeededRamps(seeds: ReadonlyArray<[string, string[]]>): PaletteRamp[] {
	return seeds.map(([name, cols]) => ({
		name,
		colors: expandRampTo5HueShifted(cols)
	}))
}

const DEFAULT_SUNMILL_RAMPS = makeSeededRamps([
	['grass', ['#3b4d2b', '#697e46', '#a4b56d']],
	['dirt', ['#573e2c', '#8c694a', '#c9a67d']],
	['soil', ['#422c20', '#6d4a36', '#9c6f52']],
	['water', ['#264c5e', '#3e7c91', '#7ec0cc']],
	['wood', ['#4a2f20', '#7f5538', '#b9885c']],
	['stone', ['#47413b', '#7d7469', '#bdb3a4']],
	['roof', ['#692c1f', '#b04e32', '#db8258']],
	['foliage', ['#284229', '#4c7342', '#86aa63']],
	['skin', ['#7e4d3b', '#be8164', '#f2c3a6']],
	['outfit', ['#3a4654', '#6d6255', '#c4681e']],
	['accent', ['#703915', '#c4681e', '#f3bd6e']],
	['outline', ['#221a18', '#382b27', '#594842']]
])

export const DEFAULT_COZY_16_STYLE_BIBLE: StyleBible = {
	name: 'Sunmill 16px Atelier',
	summary:
		'Warm Provençal & Atelier pastoral 16x16 top-down RPG direction with terracotta and burnished copper roofs, sunlit limestone masonry, olive-sage meadows, hue-shifted 5-tone ramps, and warm tinted espresso outlines.',
	pixelScaleHint: '16x16 native tile scale (characters ~18x24 px)',
	perspectiveRule:
		'Strict 3/4 top-down orthographic pixel art RPG (front face visible, flat horizontal baselines, zero isometric skew).',
	outlineStyle: 'tinted_dark',
	outlineColor: '#221a18',
	lightDirection:
		'Warm sunlit top-left Provençal daylight with cool olive-slate shadows and honey highlights.',
	shadingRampLength: 5,
	ditheringPolicy: 'Crisp 2–3 cel-shaded clusters per surface; minimal selective Bayer dithering.',
	antiAliasingAllowed: false,
	proportionNotes:
		'Compact chibi RPG proportions: readable head/eyes, bold rounded silhouette groupings, zero 1px micro-noise.',
	simplificationRules: [
		'Group details into 2px+ clusters at 16px tile scale',
		'Keep eye pupils high-contrast 1x1 or 1x2 against clean warm face planes',
		'Use tinted warm espresso outlines (#221a18), never harsh pure #000000 black',
		'Avoid gradients, soft drop-shadows, and sub-pixel mixels'
	],
	negativeRules: [
		'isometric angled diamond tiles',
		'anti-aliasing or smooth airbrush gradients',
		'pure jet-black #000000 outlines',
		'outer neon glow halos',
		'mixels or inconsistent pixel grid density',
		'text labels, UI frames, or grid lines'
	],
	paletteRamps: DEFAULT_SUNMILL_RAMPS,
	flatPalette: DEFAULT_SUNMILL_RAMPS.flatMap((r) => r.colors),
	contradictions: []
}
