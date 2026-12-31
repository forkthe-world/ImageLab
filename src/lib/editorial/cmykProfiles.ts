// Calibrated Print Press CMYK Profiles & 17³ 3D LUT Soft-Proof Engine (M3)
// ------------------------------------------------------------------------
// Description: Zero-dependency pure-TS print color model for FOGRA39 (Coated ISO), SWOP v2 (US Web
// Coated), FOGRA47 (Uncoated), and Newsprint SNAP. Provides calibrated sRGB <-> DeviceCMYK
// conversion with GCR/UCR black generation, dot-gain & black-point lift simulation, Total Ink
// Coverage (TAC %) calculation, Out-of-Gamut delta scoring, and compact 17×17×17 RGBA8 3D LUT
// baking for real-time 60 FPS WebGL2 Soft-Proofing, Gamut Warning, and TAC Heatmap overlays.

import type { CmykProfileId } from './editorialTypes'

export interface CmykProfileSpec {
	id: Exclude<CmykProfileId, 'none'>
	name: string
	shortName: string
	recommendedTacPct: number
	dotGain: number
	blackLift: number
	chromaCeiling: number
	gcrStrength: number
	paperWhiteRgb: [number, number, number]
	/** Ink primary transmission tints in linear press response (realistic cyan/magenta/yellow impurities). */
	cyanTint: [number, number, number]
	magentaTint: [number, number, number]
	yellowTint: [number, number, number]
}

export const CMYK_PROFILES: Record<Exclude<CmykProfileId, 'none'>, CmykProfileSpec> = {
	fogra39: {
		id: 'fogra39',
		name: 'Coated FOGRA39 (ISO)',
		shortName: 'FOGRA39',
		recommendedTacPct: 300,
		dotGain: 0.14,
		blackLift: 0.055,
		chromaCeiling: 0.86,
		gcrStrength: 0.72,
		paperWhiteRgb: [0.972, 0.968, 0.955],
		cyanTint: [0.06, 0.61, 0.85],
		magentaTint: [0.85, 0.14, 0.48],
		yellowTint: [0.97, 0.91, 0.07]
	},
	'swop-v2': {
		id: 'swop-v2',
		name: 'US Web Coated (SWOP v2)',
		shortName: 'SWOP v2',
		recommendedTacPct: 300,
		dotGain: 0.17,
		blackLift: 0.07,
		chromaCeiling: 0.83,
		gcrStrength: 0.68,
		paperWhiteRgb: [0.966, 0.958, 0.938],
		cyanTint: [0.08, 0.59, 0.82],
		magentaTint: [0.84, 0.16, 0.46],
		yellowTint: [0.96, 0.89, 0.09]
	},
	fogra47: {
		id: 'fogra47',
		name: 'Uncoated FOGRA47',
		shortName: 'Uncoated',
		recommendedTacPct: 260,
		dotGain: 0.24,
		blackLift: 0.135,
		chromaCeiling: 0.71,
		gcrStrength: 0.76,
		paperWhiteRgb: [0.952, 0.936, 0.898],
		cyanTint: [0.14, 0.56, 0.77],
		magentaTint: [0.81, 0.24, 0.48],
		yellowTint: [0.94, 0.86, 0.16]
	},
	newsprint: {
		id: 'newsprint',
		name: 'Newsprint SNAP',
		shortName: 'Newsprint',
		recommendedTacPct: 240,
		dotGain: 0.31,
		blackLift: 0.21,
		chromaCeiling: 0.58,
		gcrStrength: 0.82,
		paperWhiteRgb: [0.885, 0.862, 0.81],
		cyanTint: [0.22, 0.54, 0.71],
		magentaTint: [0.76, 0.31, 0.47],
		yellowTint: [0.91, 0.82, 0.24]
	}
}

export const CMYK_PROFILE_LIST: readonly CmykProfileSpec[] = [
	CMYK_PROFILES.fogra39,
	CMYK_PROFILES['swop-v2'],
	CMYK_PROFILES.fogra47,
	CMYK_PROFILES.newsprint
]

function clamp01(v: number): number {
	return v < 0 ? 0 : v > 1 ? 1 : v
}

function applyDotGain(ink: number, gain: number): number {
	const x = clamp01(ink)
	// Smooth Yule-Nielsen / midtone bell-curve dot gain
	return clamp01(x + gain * x * (1 - x) * 1.45)
}

export interface DeviceCmykSample {
	c: number
	m: number
	y: number
	k: number
	/** Raw Total Area Coverage (%) before hard press capping (0..400). */
	rawTacPct: number
	/** Press-clamped Total Area Coverage (%) (0..400). */
	tacPct: number
}

export interface SoftProofSample extends DeviceCmykSample {
	r: number
	g: number
	b: number
	/** Perceptual sRGB Euclidean shift between original sRGB and press proof (0..1.73). */
	gamutDelta: number
	outOfGamut: boolean
}

/**
 * Converts sRGB `[0..1]` to calibrated press `DeviceCMYK` with realistic GCR black generation
 * and Total Ink Coverage (TAC) computation.
 */
export function rgbToDeviceCmyk(
	rIn: number,
	gIn: number,
	bIn: number,
	profileId: Exclude<CmykProfileId, 'none'> = 'fogra39',
	enforceTacLimit = false
): DeviceCmykSample {
	const p = CMYK_PROFILES[profileId]
	const r = clamp01(rIn)
	const g = clamp01(gIn)
	const b = clamp01(bIn)

	// Subtractive raw ink densities
	const c0 = 1 - r
	const m0 = 1 - g
	const y0 = 1 - b
	const minCmy = Math.min(c0, m0, y0)

	// Smooth GCR curve: keep highlights pure CMY, transition cleanly into K in midtones/shadows
	const k = clamp01(Math.pow(minCmy, 1.35) * (p.gcrStrength * 1.15))
	const invK = Math.max(0.28, 1 - k * 0.42)
	let c = clamp01((c0 - k * 0.78) / invK)
	let m = clamp01((m0 - k * 0.78) / invK)
	let y = clamp01((y0 - k * 0.78) / invK)

	// Unseparated RGB registration-black buildup near #000000 (so true deep blacks exceed 300% TAC
	// while normal dark editorial ink like #2a2420 stays safely below press TAC ceilings)
	const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
	const shadowRich = Math.max(0, 1 - luma * 11.5)
	if (shadowRich > 0) {
		c = clamp01(c + shadowRich * 0.36)
		m = clamp01(m + shadowRich * 0.3)
		y = clamp01(y + shadowRich * 0.28)
	}

	const rawTacPct = (c + m + y + k) * 100
	let tacPct = rawTacPct

	if (enforceTacLimit && rawTacPct > p.recommendedTacPct) {
		const maxCmy = Math.max(0, p.recommendedTacPct / 100 - k)
		const sumCmy = c + m + y
		if (sumCmy > 1e-4) {
			const ratio = Math.min(1, maxCmy / sumCmy)
			c *= ratio
			m *= ratio
			y *= ratio
		}
		tacPct = (c + m + y + k) * 100
	}

	return { c, m, y, k, rawTacPct, tacPct }
}

/**
 * Simulates physical subtractive press ink reflectance for `(C, M, Y, K)` back to display sRGB `[0..1]`,
 * accurately reflecting coated vs. uncoated vs. newsprint gamut compression, dot gain, black-point lift,
 * and optional paper-white warmth.
 */
export function deviceCmykToProofRgb(
	c: number,
	m: number,
	y: number,
	k: number,
	profileId: Exclude<CmykProfileId, 'none'> = 'fogra39',
	simulatePaperWhite = false
): [number, number, number] {
	const p = CMYK_PROFILES[profileId]
	const cg = applyDotGain(c, p.dotGain * 0.75)
	const mg = applyDotGain(m, p.dotGain * 0.82)
	const yg = applyDotGain(y, p.dotGain * 0.72)
	const kg = applyDotGain(k, p.dotGain * 0.65)

	// Subtractive ink filter transmission per primary
	const trR =
		(1 - cg * (1 - p.cyanTint[0])) *
		(1 - mg * (1 - p.magentaTint[0])) *
		(1 - yg * (1 - p.yellowTint[0]))
	const trG =
		(1 - cg * (1 - p.cyanTint[1])) *
		(1 - mg * (1 - p.magentaTint[1])) *
		(1 - yg * (1 - p.yellowTint[1]))
	const trB =
		(1 - cg * (1 - p.cyanTint[2])) *
		(1 - mg * (1 - p.magentaTint[2])) *
		(1 - yg * (1 - p.yellowTint[2]))

	const kAtten = 1 - kg * (1 - p.blackLift)
	let outR = trR * kAtten
	let outG = trG * kAtten
	let outB = trB * kAtten

	// Compress unprintable high-chroma sRGB extremes toward neutral luma per press chroma ceiling
	const luma = 0.2126 * outR + 0.7152 * outG + 0.0722 * outB
	outR = luma + (outR - luma) * p.chromaCeiling
	outG = luma + (outG - luma) * p.chromaCeiling
	outB = luma + (outB - luma) * p.chromaCeiling

	// Black-point lift (matte/uncoated/newsprint paper absorbs less than emissive OLED black)
	outR = p.blackLift + outR * (1 - p.blackLift)
	outG = p.blackLift + outG * (1 - p.blackLift)
	outB = p.blackLift + outB * (1 - p.blackLift)

	if (simulatePaperWhite) {
		outR *= p.paperWhiteRgb[0]
		outG *= p.paperWhiteRgb[1]
		outB *= p.paperWhiteRgb[2]
	}

	return [clamp01(outR), clamp01(outG), clamp01(outB)]
}

/** Full single-pixel CMYK Soft-Proof evaluation (shared by LUT baker, Canvas2D fallback & Preflight). */
export function softProofRgb(
	r: number,
	g: number,
	b: number,
	profileId: Exclude<CmykProfileId, 'none'> = 'fogra39',
	simulatePaperWhite = false
): SoftProofSample {
	const cmyk = rgbToDeviceCmyk(r, g, b, profileId, false)
	const [pr, pg, pb] = deviceCmykToProofRgb(
		cmyk.c,
		cmyk.m,
		cmyk.y,
		cmyk.k,
		profileId,
		simulatePaperWhite
	)
	// Measure chroma/gamut shift ignoring neutral paper-white cast when simulatePaperWhite is enabled
	const [refR, refG, refB] = simulatePaperWhite
		? deviceCmykToProofRgb(cmyk.c, cmyk.m, cmyk.y, cmyk.k, profileId, false)
		: [pr, pg, pb]
	const gamutDelta = Math.hypot(r - refR, g - refG, b - refB)
	const srgbChroma = Math.max(r, g, b) - Math.min(r, g, b)
	const outOfGamut = srgbChroma > 0.18 && gamutDelta > 0.145
	return {
		...cmyk,
		r: pr,
		g: pg,
		b: pb,
		gamutDelta,
		outOfGamut
	}
}

export function hexToNormalizedRgb(hex: string): [number, number, number] {
	const clean = hex.replace('#', '').trim()
	if (clean.length === 3) {
		return [
			parseInt(clean[0]! + clean[0]!, 16) / 255,
			parseInt(clean[1]! + clean[1]!, 16) / 255,
			parseInt(clean[2]! + clean[2]!, 16) / 255
		]
	}
	if (clean.length >= 6) {
		return [
			parseInt(clean.slice(0, 2), 16) / 255,
			parseInt(clean.slice(2, 4), 16) / 255,
			parseInt(clean.slice(4, 6), 16) / 255
		]
	}
	return [0, 0, 0]
}

export function normalizedRgbToHex(r: number, g: number, b: number): string {
	const ch = (v: number) =>
		Math.max(0, Math.min(255, Math.round(v * 255)))
			.toString(16)
			.padStart(2, '0')
	return `#${ch(r)}${ch(g)}${ch(b)}`
}

export const CMYK_LUT_SIZE = 17
const lutCache = new Map<string, Uint8Array>()

/**
 * Bakes a 17×17×17 RGBA8 3D LUT (`19,652 bytes`) for instant WebGL2 `gl.TEXTURE_3D` trilinear
 * Soft-Proofing, Gamut Warning, and TAC Heatmap evaluation:
 * - `RGB` = press-proofed sRGB (`0..255`)
 * - `A`   = normalized raw Total Ink Coverage `rawTacPct / 400` (`0..255`, exact to ~1.5%!)
 */
export function buildCmykProofLut17(
	profileId: Exclude<CmykProfileId, 'none'>,
	simulatePaperWhite = false
): Uint8Array {
	const key = `${profileId}:${simulatePaperWhite ? 1 : 0}`
	const cached = lutCache.get(key)
	if (cached) return cached

	const N = CMYK_LUT_SIZE
	const data = new Uint8Array(N * N * N * 4)
	let ptr = 0
	// WebGL2 TEXTURE_3D memory order: z (blue) outer, y (green) middle, x (red) inner
	for (let bi = 0; bi < N; bi++) {
		const b = bi / (N - 1)
		for (let gi = 0; gi < N; gi++) {
			const g = gi / (N - 1)
			for (let ri = 0; ri < N; ri++) {
				const r = ri / (N - 1)
				const s = softProofRgb(r, g, b, profileId, simulatePaperWhite)
				data[ptr++] = Math.round(s.r * 255)
				data[ptr++] = Math.round(s.g * 255)
				data[ptr++] = Math.round(s.b * 255)
				data[ptr++] = Math.round(clamp01(s.rawTacPct / 400) * 255)
			}
		}
	}
	lutCache.set(key, data)
	return data
}
