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

function hexToRgb01(
	hex: string | undefined,
	fallback: [number, number, number]
): [number, number, number] {
	if (!hex) return fallback
	const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
	if (!m) return fallback
	const v = parseInt(m[1]!, 16)
	return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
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

	let cr = clamp01(out[0])
	let cg = clamp01(out[1])
	let cb = clamp01(out[2])

	// Levels (input black/white + midtone gamma)
	const lvB = clamp01(adj.levelsBlack ?? 0)
	const lvW = Math.max(lvB + 0.01, clamp01(adj.levelsWhite ?? 1))
	const lvG = Math.max(0.2, Math.min(3.0, adj.levelsGamma ?? 1))
	if (lvB > 1e-4 || lvW < 0.9999 || Math.abs(lvG - 1) > 1e-4) {
		const invSpan = 1 / (lvW - lvB)
		const invGamma = 1 / lvG
		cr = Math.pow(clamp01((cr - lvB) * invSpan), invGamma)
		cg = Math.pow(clamp01((cg - lvB) * invSpan), invGamma)
		cb = Math.pow(clamp01((cb - lvB) * invSpan), invGamma)
	}

	// Vibrance (smart low-saturation boost protecting already-saturated hues & skin tones)
	const vib = adj.vibrance ?? 0
	if (Math.abs(vib) > 1e-4) {
		const mx = Math.max(cr, cg, cb)
		const mn = Math.min(cr, cg, cb)
		const satNow = mx - mn
		const vLum = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb
		const skinGuard = Math.max(0, 1 - Math.max(0, cr - Math.max(cg, cb)) * 1.4)
		const amt = vib * (1 - satNow) * (0.65 + 0.35 * skinGuard)
		cr = clamp01(vLum + (cr - vLum) * (1 + amt))
		cg = clamp01(vLum + (cg - vLum) * (1 + amt))
		cb = clamp01(vLum + (cb - vLum) * (1 + amt))
	}

	// Photo Filter (luminosity-preserving optical lens gel)
	const pfD = clamp01(adj.photoFilterDensity ?? 0)
	if (pfD > 1e-4) {
		const [fr, fg, fb] = hexToRgb01(adj.photoFilterColor, [0.925, 0.541, 0])
		const origL = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb
		const tr = cr * (1 - pfD + pfD * fr * 1.35)
		const tg = cg * (1 - pfD + pfD * fg * 1.35)
		const tb = cb * (1 - pfD + pfD * fb * 1.35)
		const newL = Math.max(1e-4, 0.2126 * tr + 0.7152 * tg + 0.0722 * tb)
		const gain = 1 + (origL / newL - 1) * 0.75
		cr = clamp01(tr * gain)
		cg = clamp01(tg * gain)
		cb = clamp01(tb * gain)
	}

	// Black & White optical color-filter wheel mix
	if (adj.bwEnabled) {
		const rad = ((adj.bwFilterDeg ?? 45) * Math.PI) / 180
		const wR = Math.max(0.05, 0.34 + 0.3 * Math.cos(rad))
		const wG = Math.max(0.05, 0.5 + 0.3 * Math.cos(rad - 2.0944))
		const wB = Math.max(0.05, 0.16 + 0.24 * Math.cos(rad - 4.1888))
		const mono = clamp01((wR * cr + wG * cg + wB * cb) / (wR + wG + wB))
		cr = mono
		cg = mono
		cb = mono
	}

	// Gradient Map (3-stop shadow -> midtone -> highlight luminosity ramp)
	if (adj.gradientMapEnabled) {
		const gL = clamp01(0.2126 * cr + 0.7152 * cg + 0.0722 * cb)
		const sCol = hexToRgb01(adj.gradientMapShadow, [0.102, 0.071, 0.051])
		const mCol = hexToRgb01(adj.gradientMapMid, [0.769, 0.408, 0.118])
		const hCol = hexToRgb01(adj.gradientMapHighlight, [0.973, 0.949, 0.91])
		if (gL < 0.5) {
			const t = gL * 2
			cr = sCol[0] + (mCol[0] - sCol[0]) * t
			cg = sCol[1] + (mCol[1] - sCol[1]) * t
			cb = sCol[2] + (mCol[2] - sCol[2]) * t
		} else {
			const t = (gL - 0.5) * 2
			cr = mCol[0] + (hCol[0] - mCol[0]) * t
			cg = mCol[1] + (hCol[1] - mCol[1]) * t
			cb = mCol[2] + (hCol[2] - mCol[2]) * t
		}
	}

	// Posterize (discrete tonal steps 2..24)
	const post = adj.posterize ?? 0
	if (post >= 2) {
		const steps = Math.max(2, Math.min(24, Math.round(post))) - 1
		cr = Math.round(cr * steps) / steps
		cg = Math.round(cg * steps) / steps
		cb = Math.round(cb * steps) / steps
	}

	// Threshold (binary high-contrast B&W)
	const thr = adj.threshold ?? 0
	if (thr > 0.005) {
		const tL = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb
		const bit = tL >= thr ? 1 : 0
		cr = bit
		cg = bit
		cb = bit
	}

	// Invert
	if (adj.invert) {
		cr = 1 - cr
		cg = 1 - cg
		cb = 1 - cb
	}

	return [clamp01(cr), clamp01(cg), clamp01(cb)]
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
