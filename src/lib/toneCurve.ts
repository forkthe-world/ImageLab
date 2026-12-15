// Monotonic Cubic Hermite Tone Curve Engine & 256x1 RGBA8 GPU LUT Builder
// -----------------------------------------------------------------------
// Description: Fritsch-Carlson monotonic cubic Hermite spline interpolation for
// master RGB + individual R/G/B tone curves, producing a 256-entry RGBA8 lookup table
// shared identically between WebGL2 (`uCurveLutTex`) and CPU (`evaluateDarkroomRgb`).

import type { ToneCurvePoint, ToneCurveSet } from './types'

export type ToneCurveChannel = 'rgb' | 'r' | 'g' | 'b'

export const IDENTITY_CURVE_POINTS: readonly ToneCurvePoint[] = [
	{ x: 0, y: 0 },
	{ x: 1, y: 1 }
]

export function createIdentityToneCurveSet(): ToneCurveSet {
	return {
		rgb: [
			{ x: 0, y: 0 },
			{ x: 1, y: 1 }
		],
		r: [
			{ x: 0, y: 0 },
			{ x: 1, y: 1 }
		],
		g: [
			{ x: 0, y: 0 },
			{ x: 1, y: 1 }
		],
		b: [
			{ x: 0, y: 0 },
			{ x: 1, y: 1 }
		]
	}
}

export const TONE_CURVE_PRESETS: Record<
	'linear' | 'soft-s' | 'matte-film' | 'high-contrast',
	{ label: string; curves: ToneCurveSet }
> = {
	linear: {
		label: 'Linear',
		curves: createIdentityToneCurveSet()
	},
	'soft-s': {
		label: 'Soft S-Curve',
		curves: {
			...createIdentityToneCurveSet(),
			rgb: [
				{ x: 0, y: 0 },
				{ x: 0.25, y: 0.2 },
				{ x: 0.75, y: 0.81 },
				{ x: 1, y: 1 }
			]
		}
	},
	'matte-film': {
		label: 'Matte Film',
		curves: {
			rgb: [
				{ x: 0, y: 0.065 },
				{ x: 0.26, y: 0.23 },
				{ x: 0.74, y: 0.79 },
				{ x: 1, y: 0.96 }
			],
			r: [
				{ x: 0, y: 0 },
				{ x: 0.5, y: 0.515 },
				{ x: 1, y: 1 }
			],
			g: [
				{ x: 0, y: 0 },
				{ x: 1, y: 1 }
			],
			b: [
				{ x: 0, y: 0.02 },
				{ x: 0.5, y: 0.49 },
				{ x: 1, y: 0.97 }
			]
		}
	},
	'high-contrast': {
		label: 'Crisp Contrast',
		curves: {
			...createIdentityToneCurveSet(),
			rgb: [
				{ x: 0, y: 0 },
				{ x: 0.22, y: 0.14 },
				{ x: 0.78, y: 0.87 },
				{ x: 1, y: 1 }
			]
		}
	}
}

function clamp01(v: number): number {
	if (!Number.isFinite(v)) return 0
	return Math.max(0, Math.min(1, v))
}

/** Sorts control points by `x`, clamps to `[0..1]`, and merges near-duplicate `x` coordinates. */
export function normalizeCurvePoints(
	points: ReadonlyArray<ToneCurvePoint> | undefined
): ToneCurvePoint[] {
	if (!points || points.length === 0) {
		return [
			{ x: 0, y: 0 },
			{ x: 1, y: 1 }
		]
	}
	const sorted = points
		.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
		.map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) }))
		.sort((a, b) => a.x - b.x)

	if (sorted.length === 0) {
		return [
			{ x: 0, y: 0 },
			{ x: 1, y: 1 }
		]
	}
	if (sorted.length === 1) {
		const y = sorted[0]!.y
		return [
			{ x: 0, y },
			{ x: 1, y }
		]
	}

	const deduped: ToneCurvePoint[] = [sorted[0]!]
	for (let i = 1; i < sorted.length; i++) {
		const cur = sorted[i]!
		const prev = deduped[deduped.length - 1]!
		if (cur.x - prev.x < 0.004) {
			deduped[deduped.length - 1] = { x: prev.x, y: cur.y }
		} else {
			deduped.push(cur)
		}
	}
	if (deduped.length === 1) {
		return [
			{ x: 0, y: deduped[0]!.y },
			{ x: 1, y: deduped[0]!.y }
		]
	}
	return deduped
}

export function isIdentityChannelCurve(points: ReadonlyArray<ToneCurvePoint> | undefined): boolean {
	if (!points || points.length === 0) return true
	if (points.length === 2) {
		const p0 = points[0]!
		const p1 = points[1]!
		return (
			Math.abs(p0.x) < 1e-4 &&
			Math.abs(p0.y) < 1e-4 &&
			Math.abs(p1.x - 1) < 1e-4 &&
			Math.abs(p1.y - 1) < 1e-4
		)
	}
	for (const p of points) {
		if (Math.abs(p.x - p.y) > 1e-3) return false
	}
	return Math.abs(points[0]!.x) < 1e-3 && Math.abs(points[points.length - 1]!.x - 1) < 1e-3
}

export function isDefaultToneCurveSet(curves: ToneCurveSet | undefined | null): boolean {
	if (!curves) return true
	return (
		isIdentityChannelCurve(curves.rgb) &&
		isIdentityChannelCurve(curves.r) &&
		isIdentityChannelCurve(curves.g) &&
		isIdentityChannelCurve(curves.b)
	)
}

/**
 * Evaluates a single channel curve onto a 256-float `[0..1]` LUT using
 * Fritsch–Carlson monotonic cubic Hermite interpolation (zero overshoot/ringing).
 */
export function evaluateChannelCurveLut(
	rawPoints: ReadonlyArray<ToneCurvePoint> | undefined
): Float32Array {
	const lut = new Float32Array(256)
	if (isIdentityChannelCurve(rawPoints)) {
		for (let i = 0; i < 256; i++) lut[i] = i / 255
		return lut
	}

	const pts = normalizeCurvePoints(rawPoints)
	const n = pts.length
	const xs = pts.map((p) => p.x)
	const ys = pts.map((p) => p.y)

	const dxs: number[] = []
	const ms: number[] = []
	for (let i = 0; i < n - 1; i++) {
		const dx = Math.max(1e-6, xs[i + 1]! - xs[i]!)
		dxs.push(dx)
		ms.push((ys[i + 1]! - ys[i]!) / dx)
	}

	const tangents = new Float64Array(n)
	if (n === 2) {
		tangents[0] = ms[0]!
		tangents[1] = ms[0]!
	} else {
		const pchipEnd = (h0: number, h1: number, m0: number, m1: number): number => {
			let d = ((2 * h0 + h1) * m0 - h0 * m1) / Math.max(1e-6, h0 + h1)
			if (Math.sign(d) !== Math.sign(m0)) {
				d = 0
			} else if (Math.sign(m0) !== Math.sign(m1) && Math.abs(d) > Math.abs(3 * m0)) {
				d = 3 * m0
			}
			return d
		}
		tangents[0] = pchipEnd(dxs[0]!, dxs[1]!, ms[0]!, ms[1]!)
		tangents[n - 1] = pchipEnd(dxs[n - 2]!, dxs[n - 3]!, ms[n - 2]!, ms[n - 3]!)
	}
	for (let i = 1; i < n - 1; i++) {
		const m0 = ms[i - 1]!
		const m1 = ms[i]!
		if (m0 * m1 <= 0) {
			tangents[i] = 0
		} else {
			const dx0 = dxs[i - 1]!
			const dx1 = dxs[i]!
			const common = dx0 + dx1
			tangents[i] = (3 * common) / ((common + dx1) / m0 + (common + dx0) / m1)
		}
	}

	// Fritsch-Carlson monotonicity clamp (`alpha^2 + beta^2 <= 9`)
	for (let i = 0; i < n - 1; i++) {
		const m = ms[i]!
		if (Math.abs(m) < 1e-8) {
			tangents[i] = 0
			tangents[i + 1] = 0
		} else {
			const alpha = tangents[i]! / m
			const beta = tangents[i + 1]! / m
			const sq = alpha * alpha + beta * beta
			if (sq > 9) {
				const tau = 3 / Math.sqrt(sq)
				tangents[i] = tau * alpha * m
				tangents[i + 1] = tau * beta * m
			}
		}
	}

	let seg = 0
	for (let i = 0; i < 256; i++) {
		const x = i / 255
		if (x <= xs[0]!) {
			lut[i] = ys[0]!
			continue
		}
		if (x >= xs[n - 1]!) {
			lut[i] = ys[n - 1]!
			continue
		}
		while (seg < n - 2 && x > xs[seg + 1]!) {
			seg++
		}
		const h = dxs[seg]!
		const t = (x - xs[seg]!) / h
		const t2 = t * t
		const t3 = t2 * t
		const h00 = 2 * t3 - 3 * t2 + 1
		const h10 = t3 - 2 * t2 + t
		const h01 = -2 * t3 + 3 * t2
		const h11 = t3 - t2
		const y =
			h00 * ys[seg]! + h10 * h * tangents[seg]! + h01 * ys[seg + 1]! + h11 * h * tangents[seg + 1]!
		lut[i] = clamp01(y)
	}

	return lut
}

function sampleLutFloat(lut: Float32Array, val01: number): number {
	const scaled = clamp01(val01) * 255
	const lo = Math.floor(scaled)
	const hi = Math.min(255, lo + 1)
	const f = scaled - lo
	return lut[lo]! * (1 - f) + lut[hi]! * f
}

/**
 * Builds a combined `256 x 1` RGBA8 lookup table (`Uint8Array(1024)`) applying
 * per-channel `r / g / b` curves followed by the master `rgb` curve (`y = curveRGB(curveCh(x))`).
 */
export function buildCombinedRgbaCurveLut(curves: ToneCurveSet | undefined | null): Uint8Array {
	const out = new Uint8Array(256 * 4)
	if (!curves || isDefaultToneCurveSet(curves)) {
		for (let i = 0; i < 256; i++) {
			const di = i * 4
			out[di] = i
			out[di + 1] = i
			out[di + 2] = i
			out[di + 3] = 255
		}
		return out
	}

	const master = evaluateChannelCurveLut(curves.rgb)
	const lutR = evaluateChannelCurveLut(curves.r)
	const lutG = evaluateChannelCurveLut(curves.g)
	const lutB = evaluateChannelCurveLut(curves.b)

	for (let i = 0; i < 256; i++) {
		const di = i * 4
		out[di] = Math.round(sampleLutFloat(master, lutR[i]!) * 255)
		out[di + 1] = Math.round(sampleLutFloat(master, lutG[i]!) * 255)
		out[di + 2] = Math.round(sampleLutFloat(master, lutB[i]!) * 255)
		out[di + 3] = 255
	}
	return out
}

export function evaluateToneCurveRgb(
	rgb: [number, number, number],
	curves: ToneCurveSet | undefined | null
): [number, number, number] {
	if (!curves || isDefaultToneCurveSet(curves)) return rgb
	const lut = buildCombinedRgbaCurveLut(curves)
	const sampleCh = (v: number, offset: number): number => {
		const s = clamp01(v) * 255
		const lo = Math.floor(s)
		const hi = Math.min(255, lo + 1)
		const f = s - lo
		return (lut[lo * 4 + offset]! * (1 - f) + lut[hi * 4 + offset]! * f) / 255
	}
	return [sampleCh(rgb[0], 0), sampleCh(rgb[1], 1), sampleCh(rgb[2], 2)]
}
