// Capture One–Grade Photo Darkroom Math
// -----------------------------------------
// Description: Pure TypeScript mirror of GPU HDR tone recovery (Highlights/Shadows/Whites/Blacks),
// Dehaze, and 3-Way Color Balance Wheels for deterministic grading & testing.

import { evaluateToneCurveRgb, TONE_CURVE_PRESETS } from './toneCurve'
import type { ColorAdjustments } from './types'

function clamp01(v: number): number {
	return Math.min(1, Math.max(0, v))
}

function smoothstep(edge0: number, edge1: number, x: number): number {
	const t = clamp01((x - edge0) / (edge1 - edge0))
	return t * t * (3 - 2 * t)
}

function applyWheelShift(
	rgb: [number, number, number],
	wheel: [number, number] | undefined,
	weight: number
): [number, number, number] {
	if (!wheel || (Math.abs(wheel[0]) < 1e-4 && Math.abs(wheel[1]) < 1e-4)) return rgb
	const wx = wheel[0]
	const wy = wheel[1]
	const strength = weight * 0.28
	return [
		rgb[0] + (wx * 0.9 - wy * 0.5) * strength,
		rgb[1] + wy * 0.9 * strength,
		rgb[2] + (-wx * 0.9 - wy * 0.5) * strength
	]
}

export function evaluateDarkroomRgb(
	rgb: [number, number, number],
	adj: ColorAdjustments
): [number, number, number] {
	let r = rgb[0] * Math.pow(2, adj.exposure)
	let g = rgb[1] * Math.pow(2, adj.exposure)
	let b = rgb[2] * Math.pow(2, adj.exposure)

	// Contrast
	const c = 1 + adj.contrast
	r = (r - 0.5) * c + 0.5
	g = (g - 0.5) * c + 0.5
	b = (b - 0.5) * c + 0.5

	// Blacks / Whites endpoints
	const blacks = (adj.blacks ?? 0) * 0.18
	const whites = 1 + (adj.whites ?? 0) * 0.22
	r = r * whites + blacks * (1 - clamp01(r))
	g = g * whites + blacks * (1 - clamp01(g))
	b = b * whites + blacks * (1 - clamp01(b))

	// Shadows & Highlights tonal curves
	let luma = clamp01(0.2126 * r + 0.7152 * g + 0.0722 * b)
	const sh = adj.shadows ?? 0
	const hi = adj.highlights ?? 0
	if (Math.abs(sh) > 1e-4) {
		const w = smoothstep(0.58, 0.0, luma)
		const boost = sh * 0.42 * w
		r += boost
		g += boost
		b += boost
	}
	if (Math.abs(hi) > 1e-4) {
		const w = smoothstep(0.42, 1.0, luma)
		const shift = hi * 0.42 * w
		r += shift
		g += shift
		b += shift
	}

	// Dehaze (local contrast + richness)
	const dehaze = adj.dehaze ?? 0
	if (Math.abs(dehaze) > 1e-4) {
		const d = dehaze * 0.35
		r = (r - 0.5) * (1 + d) + 0.5 - d * 0.08
		g = (g - 0.5) * (1 + d) + 0.5 - d * 0.08
		b = (b - 0.5) * (1 + d) + 0.5 - d * 0.08
	}

	// Saturation + Temp / Tint
	luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
	const sat = 1 + adj.saturation + dehaze * 0.18
	r = luma + (r - luma) * sat + adj.temperature * 0.14
	g = luma + (g - luma) * sat + adj.tint * 0.12
	b = luma + (b - luma) * sat - adj.temperature * 0.14

	// 3-Way Color Balance Wheels
	const wShadow = smoothstep(0.55, 0.0, clamp01(luma))
	const wMid = Math.max(0, 4 * clamp01(luma) * (1 - clamp01(luma)))
	const wHigh = smoothstep(0.45, 1.0, clamp01(luma))

	let out: [number, number, number] = [r, g, b]
	out = applyWheelShift(out, adj.shadowTint, wShadow)
	out = applyWheelShift(out, adj.midtoneTint, wMid)
	out = applyWheelShift(out, adj.highlightTint, wHigh)

	if (adj.curves) {
		out = evaluateToneCurveRgb([clamp01(out[0]), clamp01(out[1]), clamp01(out[2])], adj.curves)
	}

	return [clamp01(out[0]), clamp01(out[1]), clamp01(out[2])]
}

export interface CuratedDarkroomPreset {
	id: string
	label: string
	adjustments: Partial<ColorAdjustments>
}

export const CURATED_DARKROOM_PRESETS: readonly CuratedDarkroomPreset[] = [
	{
		id: 'clean-editorial',
		label: 'Clean Editorial',
		adjustments: {
			exposure: 0.08,
			contrast: 0.06,
			highlights: -0.18,
			shadows: 0.14,
			whites: 0.08,
			blacks: -0.04,
			clarity: 0.12,
			saturation: 0.04,
			temperature: 0.04,
			tint: 0,
			curves: structuredClone(TONE_CURVE_PRESETS['soft-s'].curves)
		}
	},
	{
		id: 'warm-portra',
		label: 'Warm Portra',
		adjustments: {
			exposure: 0.12,
			contrast: -0.04,
			highlights: -0.24,
			shadows: 0.22,
			temperature: 0.18,
			tint: 0.04,
			saturation: 0.08,
			shadowTint: [-0.08, 0.04],
			highlightTint: [0.16, 0.06],
			curves: structuredClone(TONE_CURVE_PRESETS['soft-s'].curves)
		}
	},
	{
		id: 'matte-analog',
		label: 'Matte Analog',
		adjustments: {
			exposure: 0.04,
			contrast: -0.06,
			highlights: -0.2,
			shadows: 0.18,
			dehaze: -0.05,
			saturation: -0.08,
			temperature: 0.08,
			curves: structuredClone(TONE_CURVE_PRESETS['matte-film'].curves)
		}
	},
	{
		id: 'crisp-mono',
		label: 'Crisp Monochrome',
		adjustments: {
			exposure: 0.06,
			contrast: 0.18,
			highlights: -0.15,
			shadows: 0.08,
			whites: 0.12,
			blacks: -0.1,
			clarity: 0.24,
			saturation: -1,
			temperature: 0,
			tint: 0,
			curves: structuredClone(TONE_CURVE_PRESETS['high-contrast'].curves)
		}
	}
]
