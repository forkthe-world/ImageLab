// Linear Camera RAW Color Math, Float16 Packing & CPU Reference Evaluator
// -----------------------------------------------------------------------
// Description: Planckian Kelvin/Tint WB gains, neutral eyedropper WB calibration, IEEE-754
// float32 <-> float16 RGBA16F packing (preserving >1.0 highlight headroom), and 1:1 CPU linear
// RAW develop matching WebGL2 LAYER_FRAG for full-res 16-bit PNG/TIFF exports & Canvas2D fallback.

import {
	DEFAULT_RAW_CALIBRATION,
	DEFAULT_RAW_DEVELOP,
	RAW_HSL_BANDS,
	type RawCalibrationParams,
	type RawColorProfile,
	type RawDevelopParams,
	type RawHslBandAdjust,
	type RawHslBandId,
	type RawWbPreset
} from './rawFormats'

export const RAW_WB_PRESETS: ReadonlyArray<{
	id: RawWbPreset
	label: string
	kelvin: number
	tint: number
}> = [
	{ id: 'as-shot', label: 'As Shot', kelvin: 5500, tint: 0 },
	{ id: 'daylight', label: 'Daylight', kelvin: 5500, tint: 4 },
	{ id: 'cloudy', label: 'Cloudy', kelvin: 6500, tint: 8 },
	{ id: 'shade', label: 'Shade', kelvin: 7500, tint: 10 },
	{ id: 'tungsten', label: 'Tungsten', kelvin: 3200, tint: -2 },
	{ id: 'fluorescent', label: 'Fluorescent', kelvin: 4000, tint: 24 },
	{ id: 'flash', label: 'Flash', kelvin: 5600, tint: 2 },
	{ id: 'custom', label: 'Custom', kelvin: 5500, tint: 0 }
]

export const RAW_PROFILE_OPTIONS: ReadonlyArray<{ id: RawColorProfile; label: string }> = [
	{ id: 'atelier-natural', label: 'Atelier Natural' },
	{ id: 'filmic-agx', label: 'Filmic AgX' },
	{ id: 'portrait-skin', label: 'Portrait Skin' },
	{ id: 'landscape-vivid', label: 'Landscape Vivid' },
	{ id: 'classic-chrome', label: 'Classic Chrome' },
	{ id: 'camera-standard', label: 'Camera Standard' },
	{ id: 'flat-linear', label: 'CineLog 14-Bit' },
	{ id: 'monochrome', label: 'Silver Tri-X Mono' }
]

export const RAW_PROFILE_INDEX: Record<RawColorProfile, number> = {
	'atelier-natural': 0,
	'filmic-agx': 1,
	'portrait-skin': 2,
	'landscape-vivid': 3,
	'classic-chrome': 4,
	'camera-standard': 5,
	'flat-linear': 6,
	monochrome: 7
}

const IDENTITY_MAT3 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1])

/**
 * Builds a white-point-preserving 3×3 linear RGB Primary Calibration matrix (column-major for WebGL2)
 * from Red / Green / Blue primary Hue & Saturation shifts (Lightroom / Capture One calibration style).
 */
export function computeRawCalibrationMatrix(cal?: Partial<RawCalibrationParams>): {
	mat3: Float32Array
	isIdentity: boolean
} {
	const c: RawCalibrationParams = { ...DEFAULT_RAW_CALIBRATION, ...(cal ?? {}) }
	if (
		Math.abs(c.redHue) < 1e-4 &&
		Math.abs(c.redSat) < 1e-4 &&
		Math.abs(c.greenHue) < 1e-4 &&
		Math.abs(c.greenSat) < 1e-4 &&
		Math.abs(c.blueHue) < 1e-4 &&
		Math.abs(c.blueSat) < 1e-4
	) {
		return { mat3: IDENTITY_MAT3, isIdentity: true }
	}

	const clamp1 = (v: number) => Math.max(-1, Math.min(1, v))
	const rH = clamp1(c.redHue) * 0.28
	const gH = clamp1(c.greenHue) * 0.28
	const bH = clamp1(c.blueHue) * 0.28
	const rS = clamp1(c.redSat) * 0.32
	const gS = clamp1(c.greenSat) * 0.32
	const bS = clamp1(c.blueSat) * 0.32

	// Shift each primary vector in chromaticity while keeping neutral grey (1,1,1) anchored to (1,1,1)
	const m00 = 1 + rS - (rH > 0 ? rH * 0.22 : -rH * 0.12)
	const m10 = rH > 0 ? rH * 0.52 : -rS * 0.28
	const m20 = rH < 0 ? -rH * 0.45 : -rS * 0.28

	const m01 = gH < 0 ? -gH * 0.48 : -gS * 0.26
	const m11 = 1 + gS - Math.abs(gH) * 0.16
	const m21 = gH > 0 ? gH * 0.48 : -gS * 0.26

	const m02 = bH > 0 ? bH * 0.46 : -bS * 0.28
	const m12 = bH < 0 ? -bH * 0.46 : -bS * 0.24
	const m22 = 1 + bS - Math.abs(bH) * 0.18

	// Normalize rows so white (1, 1, 1) stays strictly neutral (1, 1, 1)
	const s0 = m00 + m01 + m02
	const s1 = m10 + m11 + m12
	const s2 = m20 + m21 + m22
	const n0 = Math.abs(s0) > 1e-4 ? 1 / s0 : 1
	const n1 = Math.abs(s1) > 1e-4 ? 1 / s1 : 1
	const n2 = Math.abs(s2) > 1e-4 ? 1 / s2 : 1

	// Column-major order for GLSL mat3
	const mat3 = new Float32Array([
		m00 * n0,
		m10 * n1,
		m20 * n2,
		m01 * n0,
		m11 * n1,
		m21 * n2,
		m02 * n0,
		m12 * n1,
		m22 * n2
	])
	return { mat3, isIdentity: false }
}

/**
 * Packs the 8-band HSL mixer into a 24-float uniform array (`vec3[8]`) and flags whether any band is active.
 */
export function packRawHslUniformArray(hsl?: Partial<Record<RawHslBandId, RawHslBandAdjust>>): {
	active: boolean
	data: Float32Array
} {
	const data = new Float32Array(24)
	if (!hsl) return { active: false, data }
	let active = false
	for (let i = 0; i < RAW_HSL_BANDS.length; i++) {
		const band = RAW_HSL_BANDS[i]!
		const adj = hsl[band.id]
		if (!adj) continue
		const h = Math.max(-1, Math.min(1, adj.h || 0))
		const s = Math.max(-1, Math.min(1, adj.s || 0))
		const l = Math.max(-1, Math.min(1, adj.l || 0))
		if (Math.abs(h) > 1e-4 || Math.abs(s) > 1e-4 || Math.abs(l) > 1e-4) active = true
		data[i * 3] = h
		data[i * 3 + 1] = s
		data[i * 3 + 2] = l
	}
	return { active, data }
}

/**
 * Analyzes a linear RGBA16F working buffer's luminance percentiles to compute a balanced
 * 1-click Auto Tone recipe (Exposure EV, Contrast, Highlights, Shadows, Whites, Blacks, Recovery).
 */
export function computeRawAutoTone(
	halfFloatRgba: Uint16Array,
	width: number,
	height: number
): Partial<RawDevelopParams> {
	const totalPx = Math.max(1, width * height)
	const targetSamples = Math.min(totalPx, 4096)
	const stride = Math.max(1, Math.floor(totalPx / targetSamples))
	const lumas: number[] = []
	let hdrCount = 0

	for (let idx = 0; idx < totalPx; idx += stride) {
		const o = idx * 4
		const r = Math.max(0, float16ToFloat32(halfFloatRgba[o] ?? 0))
		const g = Math.max(0, float16ToFloat32(halfFloatRgba[o + 1] ?? 0))
		const b = Math.max(0, float16ToFloat32(halfFloatRgba[o + 2] ?? 0))
		const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
		lumas.push(y)
		if (Math.max(r, g, b) > 1.0) hdrCount++
	}

	if (lumas.length === 0) return {}
	lumas.sort((a, b) => a - b)
	const pct = (p: number) => lumas[Math.min(lumas.length - 1, Math.floor(lumas.length * p))] ?? 0
	const p01 = pct(0.01)
	const p10 = pct(0.1)
	const p50 = Math.max(0.004, pct(0.5))
	const p95 = pct(0.95)
	const p995 = pct(0.995)

	// Target photographic midtone around 0.18 linear, capped safely so we never over-push dark night shots
	const rawEv = Math.log2(0.18 / p50) * 0.75
	const exposureEv = Math.round(Math.max(-2.2, Math.min(2.2, rawEv)) * 20) / 20
	const expGain = Math.pow(2, exposureEv)

	const adjP01 = p01 * expGain
	const adjP10 = p10 * expGain
	const adjP95 = p95 * expGain
	const adjP995 = p995 * expGain

	// Recover bright skies/peaks when pushed past 0.92 linear
	const hdrRatio = hdrCount / lumas.length
	const highlightRecovery =
		adjP995 > 0.92 || hdrRatio > 0.02
			? Math.round(Math.min(0.95, 0.35 + Math.max(0, adjP995 - 0.9) * 0.38) * 100) / 100
			: 0.25
	const highlights =
		adjP95 > 0.78
			? Math.round(-Math.min(0.65, (adjP95 - 0.78) * 0.9) * 100) / 100
			: adjP95 < 0.45
				? Math.round(Math.min(0.35, (0.45 - adjP95) * 0.8) * 100) / 100
				: 0
	const shadowLift =
		adjP10 < 0.035
			? Math.round(Math.min(0.55, (0.035 - adjP10) * 14) * 100) / 100
			: adjP10 > 0.12
				? Math.round(-Math.min(0.3, (adjP10 - 0.12) * 2.2) * 100) / 100
				: 0
	const blacks = adjP01 > 0.015 ? Math.round(-Math.min(0.55, (adjP01 - 0.015) * 12) * 100) / 100 : 0
	const whites =
		adjP995 < 0.72 ? Math.round(Math.min(0.55, (0.72 - adjP995) * 0.95) * 100) / 100 : 0
	const dynSpan = Math.log2(Math.max(0.01, adjP95) / Math.max(0.002, adjP10))
	const contrast =
		dynSpan < 3.6
			? Math.round(Math.min(0.38, (3.6 - dynSpan) * 0.18) * 100) / 100
			: dynSpan > 6.2
				? Math.round(-Math.min(0.22, (dynSpan - 6.2) * 0.1) * 100) / 100
				: 0.08

	return {
		exposureEv,
		contrast,
		highlights,
		shadowLift,
		whites,
		blacks,
		highlightRecovery
	}
}

/**
 * Computes ISO-calibrated starting Noise Reduction & Edge-Masked Sharpening from EXIF ISO.
 */
export function computeRawAutoNr(
	iso?: number
): Pick<RawDevelopParams, 'chromaDenoise' | 'lumaDenoise' | 'sharpen' | 'sharpenMask'> {
	const safeIso = Math.max(50, Math.min(102400, Number(iso) || 200))
	// Smooth log2 stops above ISO 100 (0 at ISO 100, 3 at ISO 800, 6 at ISO 6400)
	const stops = Math.max(0, Math.log2(safeIso / 100))
	const chromaDenoise = Math.round(Math.min(0.85, 0.08 + stops * 0.095) * 100) / 100
	const lumaDenoise = stops <= 1 ? 0 : Math.round(Math.min(0.82, (stops - 1) * 0.115) * 100) / 100
	const sharpen = Math.round((0.2 + Math.min(0.14, stops * 0.02)) * 100) / 100
	const sharpenMask = Math.round(Math.min(0.88, 0.2 + stops * 0.105) * 100) / 100
	return { chromaDenoise, lumaDenoise, sharpen, sharpenMask }
}

/**
 * Approximates linear sRGB illuminant chromaticity for a correlated color temperature (2000K–12000K)
 * using Tanner Helland / CIE Planckian locus approximation, linearized to scene-referred RGB.
 */
export function kelvinToLinearRgb(kelvin: number): [number, number, number] {
	const t = Math.max(1800, Math.min(15000, kelvin)) / 100
	let r: number
	let g: number
	let b: number

	if (t <= 66) {
		r = 1
		g = Math.max(0, Math.min(1, (99.4708025861 * Math.log(t) - 161.1195681661) / 255))
		b =
			t <= 19
				? 0
				: Math.max(0, Math.min(1, (138.5177312231 * Math.log(t - 10) - 305.0447927307) / 255))
	} else {
		r = Math.max(0, Math.min(1, (329.698727446 * Math.pow(t - 60, -0.1332047592)) / 255))
		g = Math.max(0, Math.min(1, (288.1221695283 * Math.pow(t - 60, -0.0755148492)) / 255))
		b = 1
	}

	// Linearize (approximate sRGB EOTF) and normalize to G = 1
	const linR = Math.pow(Math.max(0.02, r), 2.2)
	const linG = Math.pow(Math.max(0.02, g), 2.2)
	const linB = Math.pow(Math.max(0.02, b), 2.2)
	return [linR / linG, 1, linB / linG]
}

/**
 * Computes relative linear RGB WB gain to shift an As-Shot linear buffer (calibrated at
 * `asShotKelvin`, `asShotTint`) to target `(temperatureK, tint)`.
 * Returns normalized gains `[gR, gG, gB]` keeping luminance steady.
 */
export function computeRawWbGain(
	temperatureK: number,
	tint: number,
	asShotKelvin = 5500,
	asShotTint = 0
): [number, number, number] {
	const [baseR, baseG, baseB] = kelvinToLinearRgb(asShotKelvin)
	const [targetR, targetG, targetB] = kelvinToLinearRgb(temperatureK)
	// Warmer target Kelvin -> boost R, lower B relative to As-Shot baseline
	const relR = baseR / Math.max(0.05, targetR)
	const relB = baseB / Math.max(0.05, targetB)
	const tintDelta = Math.max(-150, Math.min(150, tint - asShotTint)) / 150
	// Positive tint shifts magenta (suppress green slightly); negative shifts green
	const relG = (baseG / Math.max(0.05, targetG)) * Math.pow(2, -tintDelta * 0.35)
	const luma = 0.2126 * relR + 0.7152 * relG + 0.0722 * relB
	const norm = luma > 1e-4 ? 1 / luma : 1
	return [
		Math.max(0.2, Math.min(4.0, relR * norm)),
		Math.max(0.2, Math.min(4.0, relG * norm)),
		Math.max(0.2, Math.min(4.0, relB * norm))
	]
}

/**
 * Estimates `(temperatureK, tint)` adjustment from a sampled RGB pixel that should become neutral grey.
 */
export function solveRawWbFromNeutralSample(
	sampleR: number,
	sampleG: number,
	sampleB: number,
	currentKelvin = 5500,
	currentTint = 0
): { temperatureK: number; tint: number } {
	const r = Math.max(0.01, sampleR)
	const g = Math.max(0.01, sampleG)
	const b = Math.max(0.01, sampleB)
	// Log ratio of blue vs red determines warmth shift; green vs (r+b)/2 determines tint
	const rbRatio = Math.log2(b / r)
	const gRatio = Math.log2(g / Math.max(0.01, (r + b) * 0.5))
	const nextK = Math.round(Math.max(2000, Math.min(12000, currentKelvin + rbRatio * 1850)))
	const nextTint = Math.round(Math.max(-150, Math.min(150, currentTint + gRatio * 95)))
	return { temperatureK: nextK, tint: nextTint }
}

// --- IEEE-754 Binary16 (Half-Float) Packing for WebGL2 RGBA16F ---

const F32_VIEW = new Float32Array(1)
const U32_VIEW = new Uint32Array(F32_VIEW.buffer)

export function float32ToFloat16(val: number): number {
	if (!Number.isFinite(val)) {
		if (Number.isNaN(val)) return 0x7e00
		return val < 0 ? 0xfc00 : 0x7c00
	}
	F32_VIEW[0] = val
	const bits = U32_VIEW[0]!
	const sign = (bits >>> 16) & 0x8000
	let exp = ((bits >>> 23) & 0xff) - 127 + 15
	let mant = bits & 0x007fffff

	if (exp <= 0) {
		if (exp < -10) return sign
		mant = (mant | 0x00800000) >>> (1 - exp)
		return sign | ((mant + 0x00001000) >>> 13)
	}
	if (exp >= 31) {
		return sign | 0x7bff // clamp finite overflow to max half-float (65504)
	}
	return sign | (exp << 10) | ((mant + 0x00001000) >>> 13)
}

export function float16ToFloat32(h: number): number {
	const sign = (h & 0x8000) !== 0 ? -1 : 1
	const exp = (h >>> 10) & 0x1f
	const mant = h & 0x03ff
	if (exp === 0) {
		if (mant === 0) return sign * 0
		return sign * Math.pow(2, -14) * (mant / 1024)
	}
	if (exp === 31) {
		return mant === 0 ? sign * Infinity : NaN
	}
	return sign * Math.pow(2, exp - 15) * (1 + mant / 1024)
}

/**
 * Packs a linear float32 RGB or RGBA buffer (with optional highlight headroom > 1.0)
 * into a WebGL2-ready RGBA16F (`Uint16Array`) buffer.
 */
export function packLinearFloatToRgba16F(
	src: Float32Array,
	pixelCount: number,
	channels: 3 | 4 = 3
): Uint16Array {
	const out = new Uint16Array(pixelCount * 4)
	const oneHalf = float32ToFloat16(1.0)
	for (let i = 0; i < pixelCount; i++) {
		const si = i * channels
		const di = i * 4
		out[di] = float32ToFloat16(Math.max(0, src[si] ?? 0))
		out[di + 1] = float32ToFloat16(Math.max(0, src[si + 1] ?? 0))
		out[di + 2] = float32ToFloat16(Math.max(0, src[si + 2] ?? 0))
		out[di + 3] = channels === 4 ? float32ToFloat16(src[si + 3] ?? 1) : oneHalf
	}
	return out
}

/**
 * Converts a linear 16-bit unsigned integer RGB buffer (`0..65535`, scaled by `headroomScale`
 * so `whitePoint` maps cleanly to `1.0` with headroom preserved above `1.0`) into RGBA16F.
 */
export function packLinearUint16ToRgba16F(
	src: Uint16Array,
	pixelCount: number,
	channels: 3 | 4 = 3,
	headroomScale = 1.0
): Uint16Array {
	const out = new Uint16Array(pixelCount * 4)
	const inv65535 = headroomScale / 65535
	const oneHalf = float32ToFloat16(1.0)
	for (let i = 0; i < pixelCount; i++) {
		const si = i * channels
		const di = i * 4
		out[di] = float32ToFloat16((src[si] ?? 0) * inv65535)
		out[di + 1] = float32ToFloat16((src[si + 1] ?? 0) * inv65535)
		out[di + 2] = float32ToFloat16((src[si + 2] ?? 0) * inv65535)
		out[di + 3] = channels === 4 ? float32ToFloat16((src[si + 3] ?? 65535) / 65535) : oneHalf
	}
	return out
}

function linearToSrgbCh(c: number): number {
	const x = Math.max(0, Math.min(1, c))
	return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055
}

function rgbToHsvCpu(r: number, g: number, b: number): [number, number, number] {
	const mx = Math.max(r, g, b)
	const mn = Math.min(r, g, b)
	const d = mx - mn
	let h = 0
	if (d > 1e-5) {
		if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
		else if (mx === g) h = ((b - r) / d + 2) / 6
		else h = ((r - g) / d + 4) / 6
	}
	const s = mx > 1e-5 ? d / mx : 0
	return [h, s, mx]
}

function hsvToRgbCpu(h: number, s: number, v: number): [number, number, number] {
	const hh = (((h % 1) + 1) % 1) * 6
	const i = Math.floor(hh)
	const f = hh - i
	const p = v * (1 - s)
	const q = v * (1 - s * f)
	const t = v * (1 - s * (1 - f))
	if (i === 0) return [v, t, p]
	if (i === 1) return [q, v, p]
	if (i === 2) return [p, v, t]
	if (i === 3) return [p, q, v]
	if (i === 4) return [t, p, v]
	return [v, p, q]
}

function agxContrastCpu(x: number): number {
	const x2 = x * x
	const x4 = x2 * x2
	return (
		15.5 * x4 * x2 -
		40.14 * x4 * x +
		31.96 * x4 -
		6.868 * x2 * x +
		0.4298 * x2 +
		0.1191 * x -
		0.00232
	)
}

function toneMapAgxCpu(r: number, g: number, b: number): [number, number, number] {
	const mr = 0.842479062253094 * r + 0.0784335999999992 * g + 0.0792237451477643 * b
	const mg = 0.0423282422610123 * r + 0.878468636469772 * g + 0.0791661274605434 * b
	const mb = 0.0423756549057051 * r + 0.0784336 * g + 0.879142973793104 * b
	const encode = (v: number) => {
		const lv = Math.max(-12.47393, Math.min(4.026069, Math.log2(Math.max(v, 1e-6))))
		const n = (lv + 12.47393) / (4.026069 + 12.47393)
		return Math.max(0, Math.min(1, agxContrastCpu(n)))
	}
	const er = encode(mr)
	const eg = encode(mg)
	const eb = encode(mb)
	const or = 1.19687900512017 * er - 0.0980208811401368 * eg - 0.0990297440797205 * eb
	const og = -0.0528968517574562 * er + 1.15190312990417 * eg - 0.0989611768448433 * eb
	const ob = -0.0529716355144438 * er - 0.0980434501171241 * eg + 1.15107367264116 * eb
	// Convert AgX sRGB-encoded output back to linear so downstream linearToSrgb matches 1:1
	const toLin = (v: number) => Math.pow(Math.max(0, Math.min(1, v)), 2.2)
	return [toLin(or), toLin(og), toLin(ob)]
}

/**
 * 1:1 CPU reference linear RAW develop matching `applyRawLinearDevelop` in `LAYER_FRAG`.
 * Input: linear scene-referred RGB (may exceed 1.0 in bright highlights).
 * Output: display-referred sRGB `[0..1, 0..1, 0..1]` ready for Darkroom curves/wheels or 16-bit export.
 */
export function evaluateRawDevelopPixel(
	linRgb: [number, number, number],
	develop: Partial<RawDevelopParams>,
	asShotKelvin = 5500,
	asShotTint = 0,
	uvX = 0.5,
	uvY = 0.5
): [number, number, number] {
	const d: RawDevelopParams = { ...DEFAULT_RAW_DEVELOP, ...develop }
	const [gR, gG, gB] = computeRawWbGain(d.temperatureK, d.tint, asShotKelvin, asShotTint)
	const expGain = Math.pow(2, Math.max(-5, Math.min(5, d.exposureEv)))

	// 1. Optical lens vignette compensation in linear light
	let vigGain = 1
	if (Math.abs(d.lensVignette) > 0.001) {
		const dx = (uvX - 0.5) * 2
		const dy = (uvY - 0.5) * 2
		const r2 = Math.min(2, dx * dx + dy * dy)
		vigGain = Math.max(0.15, 1 + d.lensVignette * 0.55 * r2)
	}

	let r = Math.max(0, linRgb[0]) * gR * expGain * vigGain
	let g = Math.max(0, linRgb[1]) * gG * expGain * vigGain
	let b = Math.max(0, linRgb[2]) * gB * expGain * vigGain

	// 2. Camera RGB Primary Calibration Matrix (white-point preserving)
	const cal = computeRawCalibrationMatrix(d.calibration)
	if (!cal.isIdentity) {
		const m = cal.mat3
		const nr = Math.max(0, m[0]! * r + m[3]! * g + m[6]! * b)
		const ng = Math.max(0, m[1]! * r + m[4]! * g + m[7]! * b)
		const nb = Math.max(0, m[2]! * r + m[5]! * g + m[8]! * b)
		r = nr
		g = ng
		b = nb
	}

	// 3. Physical linear Dehaze (airlight transmission in scene-referred light)
	const dehaze = Math.max(-1, Math.min(1, d.dehaze || 0))
	if (Math.abs(dehaze) > 0.001) {
		const darkCh = Math.min(r, g, b)
		const airlight = Math.min(0.42, darkCh * 0.85)
		if (dehaze > 0) {
			const k = dehaze * 0.58
			const gain = 1 / Math.max(0.42, 1 - k * 0.65)
			r = Math.max(0, (r - airlight * k) * gain)
			g = Math.max(0, (g - airlight * k) * gain)
			b = Math.max(0, (b - airlight * k) * gain)
		} else {
			const veil = -dehaze * 0.14
			r = r * (1 - veil) + veil
			g = g * (1 - veil) + veil
			b = b * (1 - veil) + veil
		}
	}

	// 4. Linear Tone Suite: Blacks toe, Whites gain, Pivoted Contrast (around 18% middle grey)
	const blacks = Math.max(-1, Math.min(1, d.blacks || 0))
	if (Math.abs(blacks) > 0.001) {
		const bOff = blacks * 0.045
		const bSlope = 1 / Math.max(0.55, 1 + bOff)
		r = Math.max(0, (r + bOff) * bSlope)
		g = Math.max(0, (g + bOff) * bSlope)
		b = Math.max(0, (b + bOff) * bSlope)
	}

	const whites = Math.max(-1, Math.min(1, d.whites || 0))
	if (Math.abs(whites) > 0.001) {
		const wGain = Math.pow(2, whites * 0.85)
		const lumaW = 0.2126 * r + 0.7152 * g + 0.0722 * b
		const wMask = Math.min(1, Math.max(0, (lumaW - 0.22) / 0.58))
		const mult = 1 + (wGain - 1) * (wMask * wMask * (3 - 2 * wMask))
		r *= mult
		g *= mult
		b *= mult
	}

	const contrast = Math.max(-1, Math.min(1, d.contrast || 0))
	if (Math.abs(contrast) > 0.001) {
		const cPow = Math.pow(2, contrast * 0.65)
		const pivot = 0.18
		const applyC = (v: number) => (v > 1e-5 ? pivot * Math.pow(v / pivot, cPow) : 0)
		r = applyC(r)
		g = applyC(g)
		b = applyC(b)
	}

	// 5. Bidirectional Linear Highlights (-1 pulls down, +1 brightens) & Shadows (-1 deepens, +1 lifts)
	const hiAdj = Math.max(-1, Math.min(1, d.highlights || 0))
	if (Math.abs(hiAdj) > 0.001) {
		const lumaH = 0.2126 * r + 0.7152 * g + 0.0722 * b
		const hT = Math.min(1, Math.max(0, (lumaH - 0.28) / 0.62))
		const hMask = hT * hT * (3 - 2 * hT)
		const hMult = Math.pow(2, hiAdj * 1.15 * hMask)
		r *= hMult
		g *= hMult
		b *= hMult
	}

	const sh = Math.max(-1, Math.min(1, d.shadowLift || 0))
	if (Math.abs(sh) > 0.001) {
		const lumaS = 0.2126 * r + 0.7152 * g + 0.0722 * b
		const sWeight = Math.exp(-lumaS * 8.5)
		const lift = sh >= 0 ? 1 + sh * 1.85 * sWeight : Math.max(0.18, 1 + sh * 0.78 * sWeight)
		r *= lift
		g *= lift
		b *= lift
	}

	// 6. HDR >1.0 Soft-Knee Highlight Recovery + Filmic Chroma Desaturation Roll-off
	const rec = Math.max(0, Math.min(1, d.highlightRecovery))
	if (rec > 0.001) {
		const peak = Math.max(r, g, b)
		const knee = 0.72 - rec * 0.18
		if (peak > knee) {
			const excess = peak - knee
			const maxRoom = Math.max(0.12, 1.0 - knee)
			const compressed = knee + (maxRoom * excess) / (excess + maxRoom / (1 + rec * 2.2))
			const scale = compressed / Math.max(peak, 1e-5)
			r *= scale
			g *= scale
			b *= scale
		}
	}

	const rolloff = Math.max(0, Math.min(1, d.highlightRolloff || 0))
	if (rolloff > 0.001) {
		const peak = Math.max(r, g, b)
		if (peak > 0.55) {
			const lumaR = 0.2126 * r + 0.7152 * g + 0.0722 * b
			const t = Math.min(1, (peak - 0.55) / 0.95)
			const desat = t * t * rolloff * 0.78
			r = r + (lumaR - r) * desat
			g = g + (lumaR - g) * desat
			b = b + (lumaR - b) * desat
		}
	}

	// 7. Linear Vibrance (skin-tone-safe) & Saturation
	const vib = Math.max(-1, Math.min(1, d.vibrance || 0))
	const sat = Math.max(-1, Math.min(1, d.saturation || 0))
	if (Math.abs(vib) > 0.001 || Math.abs(sat) > 0.001) {
		const lumaV = 0.2126 * r + 0.7152 * g + 0.0722 * b
		const mx = Math.max(r, g, b)
		const mn = Math.min(r, g, b)
		const curSat = mx > 1e-4 ? (mx - mn) / mx : 0
		// Protect warm skin hues (R > G > B) gently when boosting vibrance
		const skinGuard = r > g && g > b ? 0.55 : 1.0
		const satScale = Math.max(0, 1 + sat + vib * (1 - curSat) * skinGuard * 0.85)
		r = Math.max(0, lumaV + (r - lumaV) * satScale)
		g = Math.max(0, lumaV + (g - lumaV) * satScale)
		b = Math.max(0, lumaV + (b - lumaV) * satScale)
	}

	// 8. 8-Band Targeted HSL Color Mixer (smooth circular cosine weights)
	const hslPacked = packRawHslUniformArray(d.hsl)
	if (hslPacked.active) {
		const [h, s, v] = rgbToHsvCpu(r, g, b)
		if (s > 0.02 && v > 1e-4) {
			const hDeg = h * 360
			let dH = 0
			let dS = 0
			let dL = 0
			for (let i = 0; i < RAW_HSL_BANDS.length; i++) {
				const bh = hslPacked.data[i * 3]!
				const bs = hslPacked.data[i * 3 + 1]!
				const bl = hslPacked.data[i * 3 + 2]!
				if (Math.abs(bh) < 1e-4 && Math.abs(bs) < 1e-4 && Math.abs(bl) < 1e-4) continue
				let diff = Math.abs(hDeg - RAW_HSL_BANDS[i]!.centerDeg)
				if (diff > 180) diff = 360 - diff
				const halfWidth = 42
				if (diff < halfWidth) {
					const w = 0.5 + 0.5 * Math.cos((diff / halfWidth) * Math.PI)
					dH += bh * w
					dS += bs * w
					dL += bl * w
				}
			}
			if (Math.abs(dH) > 1e-4 || Math.abs(dS) > 1e-4 || Math.abs(dL) > 1e-4) {
				const satGate = Math.min(1, s / 0.18)
				const nextH = h + (dH * 30 * satGate) / 360
				const nextS = Math.max(0, Math.min(1, s * (1 + dS * 0.85)))
				const nextV = Math.max(0, v * Math.pow(2, dL * 0.65 * satGate))
				const [hr, hg, hb] = hsvToRgbCpu(nextH, nextS, nextV)
				r = hr
				g = hg
				b = hb
			}
		}
	}

	// 9. Camera & Cinema Profiles blended by profileStrength (0..1.5)
	const strength = Math.max(0, Math.min(1.5, d.profileStrength ?? 1))
	const profile = d.profile
	if (profile !== 'camera-standard' && strength > 0.001) {
		let pr = r
		let pg = g
		let pb = b
		if (profile === 'atelier-natural') {
			const shoulder = (x: number) => (x <= 0.8 ? x : 0.8 + (0.2 * (x - 0.8)) / (x - 0.8 + 0.2))
			pr = shoulder(r)
			pg = shoulder(g)
			pb = shoulder(b)
		} else if (profile === 'filmic-agx') {
			;[pr, pg, pb] = toneMapAgxCpu(r, g, b)
		} else if (profile === 'portrait-skin') {
			// Warm golden rolloff + gentle crimson/orange saturation softening
			const shoulder = (x: number) =>
				x <= 0.76 ? x : 0.76 + (0.24 * (x - 0.76)) / (x - 0.76 + 0.26)
			pr = shoulder(r * 1.03)
			pg = shoulder(g * 1.01)
			pb = shoulder(b * 0.97)
			const lP = 0.2126 * pr + 0.7152 * pg + 0.0722 * pb
			pr = lP + (pr - lP) * 0.92
			pg = lP + (pg - lP) * 0.95
			pb = lP + (pb - lP) * 0.92
		} else if (profile === 'landscape-vivid') {
			// Crisp tonal punch + rich sky & foliage chroma
			const lV = 0.2126 * r + 0.7152 * g + 0.0722 * b
			const punch = (x: number) => (x > 1e-5 ? 0.18 * Math.pow(x / 0.18, 1.12) : 0)
			pr = Math.max(0, lV + (punch(r) - lV) * 1.18)
			pg = Math.max(0, lV + (punch(g) - lV) * 1.2)
			pb = Math.max(0, lV + (punch(b) - lV) * 1.24)
			const sh = (x: number) => (x <= 0.82 ? x : 0.82 + (0.18 * (x - 0.82)) / (x - 0.82 + 0.2))
			pr = sh(pr)
			pg = sh(pg)
			pb = sh(pb)
		} else if (profile === 'classic-chrome') {
			// Fuji-inspired muted cyan-green midtones, deeper shadow toe, warm copper highlights
			const lC = 0.2126 * r + 0.7152 * g + 0.0722 * b
			const cr = (x: number) => (x > 1e-5 ? 0.19 * Math.pow(x / 0.19, 1.16) : 0)
			pr = Math.max(0, lC + (cr(r) - lC) * 0.84) * 1.03
			pg = Math.max(0, lC + (cr(g) - lC) * 0.82) * 1.0
			pb = Math.max(0, lC + (cr(b) - lC) * 0.88) * 0.96
			const sh = (x: number) => (x <= 0.78 ? x : 0.78 + (0.22 * (x - 0.78)) / (x - 0.78 + 0.24))
			pr = sh(pr)
			pg = sh(pg)
			pb = sh(pb)
		} else if (profile === 'flat-linear') {
			const logMap = (x: number) => Math.log(1 + Math.max(0, x) * 3.5) / Math.log(4.5)
			pr = logMap(r)
			pg = logMap(g)
			pb = logMap(b)
		} else if (profile === 'monochrome') {
			// Optical color filter angle around RGB wheel (0°=Red filter, 40°=Orange/Amber, 120°=Green, 240°=Blue)
			const rad = ((d.monoFilterHue ?? 40) * Math.PI) / 180
			const wR = Math.max(0.05, 0.34 + 0.28 * Math.cos(rad))
			const wG = Math.max(0.05, 0.5 + 0.28 * Math.cos(rad - 2.0944))
			const wB = Math.max(0.05, 0.16 + 0.24 * Math.cos(rad - 4.1888))
			const wSum = wR + wG + wB
			const mono = (wR * r + wG * g + wB * b) / wSum
			const sh = (x: number) => (x <= 0.82 ? x : 0.82 + (0.18 * (x - 0.82)) / (x - 0.82 + 0.22))
			const mOut = sh(mono)
			pr = mOut
			pg = mOut
			pb = mOut
		}

		r = Math.max(0, r + (pr - r) * strength)
		g = Math.max(0, g + (pg - g) * strength)
		b = Math.max(0, b + (pb - b) * strength)
	}

	return [linearToSrgbCh(r), linearToSrgbCh(g), linearToSrgbCh(b)]
}
