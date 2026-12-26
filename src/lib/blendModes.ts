// Canonical 35-Mode Blend Registry & Perceptual/Physical Math
// -----------------------------------------------------------
// Description: Single source of truth for all 35 ImageLab blend modes (26 Photoshop/PSD classics
// + 9 modern workflow modes: OKLab Color/Luminosity, Kubelka-Munk Spectral Pigment, Scene-Linear
// Optical Glow, Grain Extract/Merge, Erase, Behind, and 3D Depth Intersect). Shared by WebGL2
// shaders, filter stack, Canvas2D fallback, PSD interop, and the grouped live-preview picker.

import type { BlendMode } from './types'

export type BlendModeCategoryId =
	'normal' | 'darken' | 'lighten' | 'contrast' | 'comparative' | 'color' | 'geometry-3d'

export interface BlendModeMeta {
	id: BlendMode
	label: string
	shortLabel?: string
	category: BlendModeCategoryId
	index: number
	/** Short technical badge surfaced in the grouped picker for modern/3D modes. */
	badge?: string
	/** True when applicable to single-layer filter output blending (excludes alpha/3D stack-only modes). */
	filterCompatible: boolean
	/** Closest Canvas2D fallback composite op when WebGL2 is unavailable. */
	canvas2dOp: GlobalCompositeOperation
}

export const BLEND_MODE_CATEGORIES: ReadonlyArray<{ id: BlendModeCategoryId; label: string }> = [
	{ id: 'normal', label: 'Normal & Alpha' },
	{ id: 'darken', label: 'Darken' },
	{ id: 'lighten', label: 'Lighten & Glow' },
	{ id: 'contrast', label: 'Contrast' },
	{ id: 'comparative', label: 'Math & Grain' },
	{ id: 'color', label: 'Color & Perceptual' },
	{ id: 'geometry-3d', label: '3D Geometry' }
]

/**
 * Ordered catalog of all 35 blend modes.
 * Indices 0..11 remain locked to legacy WebGL2 uniform indices for strict backward compatibility.
 */
export const BLEND_MODE_CATALOG: ReadonlyArray<BlendModeMeta> = [
	// Normal & Alpha
	{
		id: 'normal',
		label: 'Normal',
		category: 'normal',
		index: 0,
		filterCompatible: true,
		canvas2dOp: 'source-over'
	},
	{
		id: 'behind',
		label: 'Behind',
		category: 'normal',
		index: 33,
		badge: 'Alpha',
		filterCompatible: false,
		canvas2dOp: 'destination-over'
	},
	{
		id: 'erase',
		label: 'Erase (Knockout)',
		shortLabel: 'Erase',
		category: 'normal',
		index: 32,
		badge: 'Alpha',
		filterCompatible: false,
		canvas2dOp: 'destination-out'
	},

	// Darken
	{
		id: 'darken',
		label: 'Darken',
		category: 'darken',
		index: 4,
		filterCompatible: true,
		canvas2dOp: 'darken'
	},
	{
		id: 'multiply',
		label: 'Multiply',
		category: 'darken',
		index: 1,
		filterCompatible: true,
		canvas2dOp: 'multiply'
	},
	{
		id: 'color-burn',
		label: 'Color Burn',
		category: 'darken',
		index: 7,
		filterCompatible: true,
		canvas2dOp: 'color-burn'
	},
	{
		id: 'linear-burn',
		label: 'Linear Burn',
		category: 'darken',
		index: 12,
		filterCompatible: true,
		canvas2dOp: 'multiply'
	},
	{
		id: 'darker-color',
		label: 'Darker Color',
		category: 'darken',
		index: 13,
		filterCompatible: true,
		canvas2dOp: 'darken'
	},

	// Lighten & Glow
	{
		id: 'lighten',
		label: 'Lighten',
		category: 'lighten',
		index: 5,
		filterCompatible: true,
		canvas2dOp: 'lighten'
	},
	{
		id: 'screen',
		label: 'Screen',
		category: 'lighten',
		index: 2,
		filterCompatible: true,
		canvas2dOp: 'screen'
	},
	{
		id: 'color-dodge',
		label: 'Color Dodge',
		category: 'lighten',
		index: 6,
		filterCompatible: true,
		canvas2dOp: 'color-dodge'
	},
	{
		id: 'linear-dodge',
		label: 'Linear Dodge (Add)',
		shortLabel: 'Add',
		category: 'lighten',
		index: 14,
		filterCompatible: true,
		canvas2dOp: 'lighter'
	},
	{
		id: 'optical-add',
		label: 'Optical Glow',
		category: 'lighten',
		index: 31,
		badge: 'Linear',
		filterCompatible: true,
		canvas2dOp: 'lighter'
	},
	{
		id: 'lighter-color',
		label: 'Lighter Color',
		category: 'lighten',
		index: 15,
		filterCompatible: true,
		canvas2dOp: 'lighten'
	},

	// Contrast
	{
		id: 'overlay',
		label: 'Overlay',
		category: 'contrast',
		index: 3,
		filterCompatible: true,
		canvas2dOp: 'overlay'
	},
	{
		id: 'soft-light',
		label: 'Soft Light',
		category: 'contrast',
		index: 9,
		filterCompatible: true,
		canvas2dOp: 'soft-light'
	},
	{
		id: 'hard-light',
		label: 'Hard Light',
		category: 'contrast',
		index: 8,
		filterCompatible: true,
		canvas2dOp: 'hard-light'
	},
	{
		id: 'vivid-light',
		label: 'Vivid Light',
		category: 'contrast',
		index: 16,
		filterCompatible: true,
		canvas2dOp: 'hard-light'
	},
	{
		id: 'linear-light',
		label: 'Linear Light',
		category: 'contrast',
		index: 17,
		filterCompatible: true,
		canvas2dOp: 'hard-light'
	},
	{
		id: 'pin-light',
		label: 'Pin Light',
		category: 'contrast',
		index: 18,
		filterCompatible: true,
		canvas2dOp: 'hard-light'
	},
	{
		id: 'hard-mix',
		label: 'Hard Mix',
		category: 'contrast',
		index: 19,
		filterCompatible: true,
		canvas2dOp: 'hard-light'
	},

	// Math & Grain
	{
		id: 'difference',
		label: 'Difference',
		category: 'comparative',
		index: 10,
		filterCompatible: true,
		canvas2dOp: 'difference'
	},
	{
		id: 'exclusion',
		label: 'Exclusion',
		category: 'comparative',
		index: 11,
		filterCompatible: true,
		canvas2dOp: 'exclusion'
	},
	{
		id: 'subtract',
		label: 'Subtract',
		category: 'comparative',
		index: 20,
		filterCompatible: true,
		canvas2dOp: 'difference'
	},
	{
		id: 'divide',
		label: 'Divide',
		category: 'comparative',
		index: 21,
		filterCompatible: true,
		canvas2dOp: 'color-dodge'
	},
	{
		id: 'grain-extract',
		label: 'Grain Extract',
		category: 'comparative',
		index: 26,
		badge: 'Texture',
		filterCompatible: true,
		canvas2dOp: 'difference'
	},
	{
		id: 'grain-merge',
		label: 'Grain Merge',
		category: 'comparative',
		index: 27,
		badge: 'Texture',
		filterCompatible: true,
		canvas2dOp: 'overlay'
	},

	// Color & Perceptual
	{
		id: 'hue',
		label: 'Hue',
		category: 'color',
		index: 22,
		filterCompatible: true,
		canvas2dOp: 'hue'
	},
	{
		id: 'saturation',
		label: 'Saturation',
		category: 'color',
		index: 23,
		filterCompatible: true,
		canvas2dOp: 'saturation'
	},
	{
		id: 'color',
		label: 'Color',
		category: 'color',
		index: 24,
		filterCompatible: true,
		canvas2dOp: 'color'
	},
	{
		id: 'luminosity',
		label: 'Luminosity',
		category: 'color',
		index: 25,
		filterCompatible: true,
		canvas2dOp: 'luminosity'
	},
	{
		id: 'oklab-color',
		label: 'OKLab Color',
		category: 'color',
		index: 28,
		badge: 'OKLab',
		filterCompatible: true,
		canvas2dOp: 'color'
	},
	{
		id: 'oklab-luminosity',
		label: 'OKLab Luminosity',
		shortLabel: 'OKLab Lum',
		category: 'color',
		index: 29,
		badge: 'OKLab',
		filterCompatible: true,
		canvas2dOp: 'luminosity'
	},
	{
		id: 'pigment-mix',
		label: 'Spectral Pigment',
		shortLabel: 'Pigment',
		category: 'color',
		index: 30,
		badge: 'Pigment',
		filterCompatible: true,
		canvas2dOp: 'multiply'
	},

	// 3D Geometry
	{
		id: 'depth-intersect',
		label: 'Depth Intersect',
		shortLabel: '3D Depth',
		category: 'geometry-3d',
		index: 34,
		badge: '3D Z',
		filterCompatible: false,
		canvas2dOp: 'source-over'
	}
]

const META_BY_ID = new Map<BlendMode, BlendModeMeta>(BLEND_MODE_CATALOG.map((m) => [m.id, m]))

export const ALL_BLEND_MODES: readonly BlendMode[] = BLEND_MODE_CATALOG.map((m) => m.id)

export const FILTER_COMPATIBLE_BLEND_MODES: readonly BlendMode[] = BLEND_MODE_CATALOG.filter(
	(m) => m.filterCompatible
).map((m) => m.id)

export const BLEND_MODE_INDEX: Record<BlendMode, number> = Object.fromEntries(
	BLEND_MODE_CATALOG.map((m) => [m.id, m.index])
) as Record<BlendMode, number>

export const CANVAS2D_BLEND_OP: Record<BlendMode, GlobalCompositeOperation> = Object.fromEntries(
	BLEND_MODE_CATALOG.map((m) => [m.id, m.canvas2dOp])
) as Record<BlendMode, GlobalCompositeOperation>

export function getBlendModeMeta(id: BlendMode): BlendModeMeta {
	return META_BY_ID.get(id) ?? BLEND_MODE_CATALOG[0]!
}

export function getBlendModeLabel(id: BlendMode): string {
	return META_BY_ID.get(id)?.label ?? id
}

export function getBlendModeShortLabel(id: BlendMode): string {
	const m = META_BY_ID.get(id)
	return m?.shortLabel ?? m?.label ?? id
}

// --- CPU Reference Evaluators for Modern Perceptual & Physical Blend Modes ---

function srgbToLin(c: number): number {
	const v = Math.max(0, Math.min(1, c))
	return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

function linToSrgb(c: number): number {
	const v = Math.max(0, Math.min(1, c))
	return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
}

function linRgbToOklab(r: number, g: number, b: number): [number, number, number] {
	const l = Math.cbrt(Math.max(0, 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b))
	const m = Math.cbrt(Math.max(0, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b))
	const s = Math.cbrt(Math.max(0, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b))
	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
	]
}

function oklabToLinRgb(L: number, a: number, b: number): [number, number, number] {
	const l_ = L + 0.3963377774 * a + 0.2158037573 * b
	const m_ = L - 0.1055613458 * a - 0.0638541728 * b
	const s_ = L - 0.0894841775 * a - 1.291485548 * b
	const l = l_ * l_ * l_
	const m = m_ * m_ * m_
	const s = s_ * s_ * s_
	return [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
	]
}

function oklabGamutClamp(L: number, a: number, b: number): [number, number, number] {
	const [r0, g0, b0] = oklabToLinRgb(L, a, b)
	if (r0 >= 0 && g0 >= 0 && b0 >= 0 && r0 <= 1 && g0 <= 1 && b0 <= 1) return [r0, g0, b0]
	// Seed from neutral gray at L so near-black chromatic inputs never stay stuck out-of-gamut
	let [r, g, bl] = oklabToLinRgb(L, 0, 0)
	let lo = 0
	let hi = 1
	for (let i = 0; i < 10; i++) {
		const mid = (lo + hi) * 0.5
		const [tr, tg, tb] = oklabToLinRgb(L, a * mid, b * mid)
		if (tr >= 0 && tg >= 0 && tb >= 0 && tr <= 1 && tg <= 1 && tb <= 1) {
			lo = mid
			r = tr
			g = tg
			bl = tb
		} else {
			hi = mid
		}
	}
	return [Math.max(0, Math.min(1, r)), Math.max(0, Math.min(1, g)), Math.max(0, Math.min(1, bl))]
}

/**
 * Kubelka-Munk / subtractive spectral pigment mixing in linear RGB (matching GLSL `blendPigmentMix`).
 * Blue + Yellow mixes through natural green absorption rather than muddy grey!
 */
function evaluatePigmentMixRaw(
	base: [number, number, number],
	src: [number, number, number],
	t = 0.5
): [number, number, number] {
	const bLin = [srgbToLin(base[0]), srgbToLin(base[1]), srgbToLin(base[2])] as const
	const sLin = [srgbToLin(src[0]), srgbToLin(src[1]), srgbToLin(src[2])] as const

	// Approximate 4-band spectral reflectance (Red, Yellow-Green, Green-Cyan, Blue) via KM K/S ratio
	const toRefl = (r: number, g: number, b: number): [number, number, number, number] => [
		Math.max(0.008, Math.min(0.992, r)),
		Math.max(0.008, Math.min(0.992, r * 0.42 + g * 0.58)),
		Math.max(0.008, Math.min(0.992, g * 0.65 + b * 0.35)),
		Math.max(0.008, Math.min(0.992, b))
	]
	const ks = (R: number) => ((1 - R) * (1 - R)) / (2 * R)
	const reflFromKs = (K: number) => 1 + K - Math.sqrt(K * K + 2 * K)

	const rB = toRefl(bLin[0], bLin[1], bLin[2])
	const rS = toRefl(sLin[0], sLin[1], sLin[2])

	const mixR = [0, 1, 2, 3].map((i) => {
		const kMix = ks(rB[i]!) * (1 - t) + ks(rS[i]!) * t
		return reflFromKs(kMix)
	})
	// Reconstruct linear RGB preserving the mixed green-yellow spectral band
	const outR = mixR[0]!
	const outG = Math.max(
		0,
		Math.min(1, mixR[1]! * 0.55 + mixR[2]! * 0.55 - outR * 0.05 - mixR[3]! * 0.05)
	)
	const outB = mixR[3]!
	return [linToSrgb(outR), linToSrgb(outG), linToSrgb(outB)]
}

/**
 * Endpoint-calibrated Kubelka-Munk optical pigment mixing: preserves identical
 * colors (km(c, c, t) === c) with zero olive/yellow drift while keeping Blue + Yellow -> Green.
 */
export function evaluatePigmentMix(
	base: [number, number, number],
	src: [number, number, number],
	t = 0.5
): [number, number, number] {
	const wt = Math.max(0, Math.min(1, t))
	const d = Math.hypot(base[0] - src[0], base[1] - src[1], base[2] - src[2])
	if (d < 0.008) {
		return [
			base[0] + (src[0] - base[0]) * wt,
			base[1] + (src[1] - base[1]) * wt,
			base[2] + (src[2] - base[2]) * wt
		]
	}
	const raw = evaluatePigmentMixRaw(base, src, wt)
	const idB = evaluatePigmentMixRaw(base, base, 0.5)
	const idS = evaluatePigmentMixRaw(src, src, 0.5)
	return [
		Math.max(0, Math.min(1, raw[0] - ((idB[0] - base[0]) * (1 - wt) + (idS[0] - src[0]) * wt))),
		Math.max(0, Math.min(1, raw[1] - ((idB[1] - base[1]) * (1 - wt) + (idS[1] - src[1]) * wt))),
		Math.max(0, Math.min(1, raw[2] - ((idB[2] - base[2]) * (1 - wt) + (idS[2] - src[2]) * wt)))
	]
}

/**
 * Pure CPU reference evaluator for modern blend modes (matching GLSL `applyBlend` 1:1).
 */
export function evaluateModernBlendRgb(
	mode:
		| 'oklab-color'
		| 'oklab-luminosity'
		| 'pigment-mix'
		| 'optical-add'
		| 'grain-extract'
		| 'grain-merge',
	base: [number, number, number],
	src: [number, number, number]
): [number, number, number] {
	if (mode === 'grain-extract') {
		return [
			Math.max(0, Math.min(1, base[0] - src[0] + 0.5)),
			Math.max(0, Math.min(1, base[1] - src[1] + 0.5)),
			Math.max(0, Math.min(1, base[2] - src[2] + 0.5))
		]
	}
	if (mode === 'grain-merge') {
		return [
			Math.max(0, Math.min(1, base[0] + src[0] - 0.5)),
			Math.max(0, Math.min(1, base[1] + src[1] - 0.5)),
			Math.max(0, Math.min(1, base[2] + src[2] - 0.5))
		]
	}
	if (mode === 'optical-add') {
		const addCh = (b: number, s: number) => {
			const sum = srgbToLin(b) + srgbToLin(s)
			const rolled = sum <= 0.8 ? sum : 0.8 + (0.2 * (sum - 0.8)) / (sum - 0.8 + 0.25)
			return linToSrgb(rolled)
		}
		return [addCh(base[0], src[0]), addCh(base[1], src[1]), addCh(base[2], src[2])]
	}
	if (mode === 'pigment-mix') {
		return evaluatePigmentMix(base, src, 0.5)
	}
	const bLab = linRgbToOklab(srgbToLin(base[0]), srgbToLin(base[1]), srgbToLin(base[2]))
	const sLab = linRgbToOklab(srgbToLin(src[0]), srgbToLin(src[1]), srgbToLin(src[2]))
	const [lr, lg, lb] =
		mode === 'oklab-color'
			? oklabGamutClamp(bLab[0], sLab[1], sLab[2])
			: oklabGamutClamp(sLab[0], bLab[1], bLab[2])
	return [linToSrgb(lr), linToSrgb(lg), linToSrgb(lb)]
}
