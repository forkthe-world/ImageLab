// Brush Response Curves & Sensor-to-Parameter Matrix Evaluator
// --------------------------------------------------------------
// Description: Pure monotone cubic curve interpolation (matches Photoshop/CSP Curves feel),
// global x per-preset stylus pressure calibration, deterministic hashing, and unified
// sensor-to-target parameter resolution for every brush dab.

import {
	type BrushCurvePoint,
	type BrushDynamicsMatrix,
	type BrushOutputTarget,
	type BrushPreset,
	type BrushSensorBinding,
	type BrushSensorId,
	DEFAULT_BRUSH_WATERCOLOR,
	type GlobalStylusCalibration,
	type InterpolatedDab
} from './brushTypes'

export function clamp01(v: number): number {
	return v <= 0 ? 0 : v >= 1 ? 1 : v
}

/** Deterministic pseudo-random float in `[0, 1)` from integer/float seeds. */
export function hashRand01(seed: number, salt = 0): number {
	const s = Math.sin(seed * 12.9898 + salt * 78.233 + 0.1357) * 43758.5453123
	return s - Math.floor(s)
}

/**
 * Evaluates a smooth monotone cubic Hermite spline (Fritsch-Carlson) through sorted
 * control points in `[0, 1] x [0, 1]`. Zero overshoot on steep inking curves!
 */
export function evaluateBrushCurve(points: readonly BrushCurvePoint[], x: number): number {
	const cx = clamp01(x)
	if (points.length === 0) return cx
	if (points.length === 1) return clamp01(points[0]!.y)

	const sorted = [...points].sort((a, b) => a.x - b.x)
	const n = sorted.length
	if (cx <= sorted[0]!.x) return clamp01(sorted[0]!.y)
	if (cx >= sorted[n - 1]!.x) return clamp01(sorted[n - 1]!.y)

	if (n === 2) {
		const dx = Math.max(1e-6, sorted[1]!.x - sorted[0]!.x)
		const t = (cx - sorted[0]!.x) / dx
		return clamp01(sorted[0]!.y + (sorted[1]!.y - sorted[0]!.y) * t)
	}

	const h: number[] = []
	const m: number[] = []
	for (let i = 0; i < n - 1; i++) {
		const dx = Math.max(1e-5, sorted[i + 1]!.x - sorted[i]!.x)
		h.push(dx)
		m.push((sorted[i + 1]!.y - sorted[i]!.y) / dx)
	}

	const tangents: number[] = new Array(n).fill(0)
	tangents[0] = m[0]!
	tangents[n - 1] = m[n - 2]!
	for (let i = 1; i < n - 1; i++) {
		if (m[i - 1]! * m[i]! <= 0) {
			tangents[i] = 0
		} else {
			tangents[i] = (m[i - 1]! + m[i]!) * 0.5
		}
	}

	// Fritsch-Carlson monotonicity clamp
	for (let i = 0; i < n - 1; i++) {
		const mi = m[i]!
		if (Math.abs(mi) < 1e-6) {
			tangents[i] = 0
			tangents[i + 1] = 0
		} else {
			const a = tangents[i]! / mi
			const b = tangents[i + 1]! / mi
			const s = a * a + b * b
			if (s > 9) {
				const k = 3 / Math.sqrt(s)
				tangents[i] = k * a * mi
				tangents[i + 1] = k * b * mi
			}
		}
	}

	let seg = 0
	for (let i = 0; i < n - 1; i++) {
		if (cx >= sorted[i]!.x && cx <= sorted[i + 1]!.x) {
			seg = i
			break
		}
	}

	const p0 = sorted[seg]!
	const p1 = sorted[seg + 1]!
	const segH = h[seg]!
	const t = (cx - p0.x) / segH
	const t2 = t * t
	const t3 = t2 * t
	const h00 = 2 * t3 - 3 * t2 + 1
	const h10 = t3 - 2 * t2 + t
	const h01 = -2 * t3 + 3 * t2
	const h11 = t3 - t2
	return clamp01(
		h00 * p0.y + h10 * segH * tangents[seg]! + h01 * p1.y + h11 * segH * tangents[seg + 1]!
	)
}

/**
 * Applies global tablet calibration curve (with dead zone) so hardware feel is tuned once
 * globally while individual brush presets keep their own distinctive curve shapes.
 */
export function applyGlobalStylusPressure(
	rawPressure: number,
	pointerType: string,
	calibration: GlobalStylusCalibration
): number {
	// Some macOS Safari / WKWebView Wacom drivers emit analog pressure with pointerType === 'mouse'
	const hasAnalogPenPressure =
		pointerType === 'pen' ||
		(pointerType === 'mouse' &&
			Number.isFinite(rawPressure) &&
			rawPressure > 0 &&
			rawPressure < 1 &&
			Math.abs(rawPressure - 0.5) > 1e-4)
	if (!hasAnalogPenPressure) return 1
	if (!Number.isFinite(rawPressure) || rawPressure <= 0) return 0
	const dz = clamp01(calibration.deadZone)
	if (rawPressure <= dz) return 0
	const gain =
		typeof calibration.pressureGain === 'number' && Number.isFinite(calibration.pressureGain)
			? Math.max(0.5, Math.min(2.0, calibration.pressureGain))
			: 1
	const norm = clamp01(((rawPressure - dz) / Math.max(1e-4, 1 - dz)) * gain)
	return evaluateBrushCurve(calibration.curve, norm)
}

/**
 * Fits a smooth monotone Fritsch-Carlson calibration curve directly from a user's
 * 1-stroke light-to-comfortable-firm Wacom hardware sweep.
 */
export function fitStylusCalibrationFromSamples(
	rawSamples: readonly number[]
): Pick<GlobalStylusCalibration, 'curve' | 'deadZone' | 'pressureGain' | 'feelPreset'> {
	const valid = rawSamples.filter((v) => Number.isFinite(v) && v > 0.001).sort((a, b) => a - b)
	if (valid.length < 6) {
		return {
			curve: [
				{ x: 0, y: 0 },
				{ x: 0.18, y: 0.3 },
				{ x: 0.55, y: 0.82 },
				{ x: 1, y: 1 }
			],
			deadZone: 0.004,
			pressureGain: 1,
			feelPreset: 'painterly'
		}
	}
	const q = (frac: number) =>
		valid[Math.min(valid.length - 1, Math.floor(frac * (valid.length - 1)))]!
	const pMin = Math.max(0.002, Math.min(0.08, q(0.05) * 0.65))
	const p95 = Math.max(pMin + 0.25, Math.min(0.96, q(0.95)))
	const pMed = Math.max(pMin + 0.06, Math.min(p95 - 0.08, q(0.5)))

	// Normalize control points into [0..1] after dead-zone removal
	const span = Math.max(0.15, 1 - pMin)
	const xLow = clamp01((pMin + (pMed - pMin) * 0.45 - pMin) / span)
	const xMid = clamp01((pMed - pMin) / span)
	const xHigh = clamp01((p95 - pMin) / span)

	const pts: BrushCurvePoint[] = [{ x: 0, y: 0 }]
	if (xLow > 0.05 && xLow < xMid - 0.04) pts.push({ x: Number(xLow.toFixed(3)), y: 0.24 })
	if (xMid > 0.1 && xMid < xHigh - 0.05) pts.push({ x: Number(xMid.toFixed(3)), y: 0.58 })
	if (xHigh > 0.25 && xHigh < 0.96) pts.push({ x: Number(xHigh.toFixed(3)), y: 0.96 })
	pts.push({ x: 1, y: 1 })

	return {
		curve: pts,
		deadZone: Number(pMin.toFixed(4)),
		pressureGain: 1,
		feelPreset: 'custom'
	}
}

export function readSensorValue(
	sensor: BrushSensorId,
	dab: InterpolatedDab,
	strokeRand: number,
	fadeLength = 240,
	tiltSensitivity = 1
): number {
	switch (sensor) {
		case 'pressure':
			return clamp01(dab.pressure)
		case 'tilt':
			// 0 = upright pen, 1 = tilted flat on glass
			return clamp01((1 - dab.tilt) * tiltSensitivity)
		case 'azimuth':
			return clamp01((dab.azimuth + Math.PI) / (Math.PI * 2))
		case 'barrel':
			return clamp01((dab.barrel + Math.PI) / (Math.PI * 2))
		case 'direction':
			return clamp01((dab.direction + Math.PI) / (Math.PI * 2))
		case 'velocity':
			// Map 0..3.0 px/ms smoothly onto 0..1
			return clamp01(dab.velocity / 2.2)
		case 'dwell':
			return clamp01(dab.dwell ?? Math.max(0, 1 - dab.velocity / 0.45))
		case 'distance':
			return clamp01(Math.min(1, dab.distance / Math.max(1, fadeLength)))
		case 'fade':
			return clamp01(1 - dab.distance / Math.max(1, fadeLength))
		case 'random-dab':
			return clamp01(dab.randSeed)
		case 'random-stroke':
			return clamp01(strokeRand)
	}
}

export function evaluateBindings(
	matrix: BrushDynamicsMatrix,
	target: BrushOutputTarget,
	dab: InterpolatedDab,
	strokeRand: number,
	tiltSensitivity = 1,
	mode: 'multiply' | 'add' = 'multiply'
): number {
	const bindings: BrushSensorBinding[] | undefined = matrix[target]
	if (!bindings || bindings.length === 0) return mode === 'multiply' ? 1 : 0

	if (mode === 'add') {
		let sum = 0
		for (let i = 0; i < bindings.length; i++) {
			const b = bindings[i]!
			const amt = clamp01(b.amount)
			if (amt <= 0) continue
			const raw = readSensorValue(b.sensor, dab, strokeRand, b.fadeLength ?? 240, tiltSensitivity)
			let shaped = evaluateBrushCurve(b.curve, raw)
			if (b.invert) shaped = 1 - shaped
			sum += (shaped * 2 - 1) * amt
		}
		return sum
	}

	let mult = 1
	let hasTiltExpand = false
	for (let i = 0; i < bindings.length; i++) {
		const b = bindings[i]!
		const amt = clamp01(b.amount)
		if (amt <= 0) continue
		const raw = readSensorValue(b.sensor, dab, strokeRand, b.fadeLength ?? 240, tiltSensitivity)
		let shaped = evaluateBrushCurve(b.curve, raw)
		if (b.invert) shaped = 1 - shaped
		if (b.mode === 'tilt-scale') {
			// Photoshop Pen Tilt Size: upright pen / mouse = 1.0x; tilting flat expands smoothly to tiltScale!
			const maxScale = Math.max(1, Math.min(4, b.tiltScale ?? 2))
			mult *= 1 + (maxScale - 1) * shaped * amt
			hasTiltExpand = true
		} else {
			mult *= 1 - amt + amt * shaped
		}
	}
	return hasTiltExpand ? Math.max(0, Math.min(4, mult)) : clamp01(mult)
}

export interface EvaluatedDabParams {
	size: number
	opacity: number
	flow: number
	water: number
	edgePool: number
	granulation: number
	bleed: number
	roundness: number
	/** Final tip rotation in radians. */
	angleRad: number
	hardness: number
	spacing: number
	scatterX: number
	scatterY: number
	grainDepth: number
	mix: number
	hueShift: number
	satShift: number
	lumShift: number
	impastoDepth: number
}

/**
 * Resolves all dynamic brush outputs for a single interpolated dab by combining the
 * canonical `BrushPreset` baseline, Taper envelope, Color Dynamics, and Sensor Matrix.
 */
export function evaluateDabParameters(
	preset: BrushPreset,
	dab: InterpolatedDab,
	strokeSeed: number,
	overrideSize?: number,
	overrideOpacity?: number,
	overrideFlow?: number,
	tiltSensitivity = 1
): EvaluatedDabParams {
	const strokeRand = hashRand01(strokeSeed, 91)
	const baseSize = Math.max(1, overrideSize ?? preset.tip.size)
	const baseOpacity = clamp01(overrideOpacity ?? preset.opacity)
	const baseFlow = clamp01(overrideFlow ?? preset.flow)

	const sizeMod = evaluateBindings(preset.dynamics, 'size', dab, strokeRand, tiltSensitivity)
	const taperSize = Math.min(dab.startTaperFactor, dab.endTaperFactor)
	const size = Math.max(0.75, baseSize * Math.max(0.03, sizeMod) * Math.max(0.05, taperSize))

	const opMod = evaluateBindings(preset.dynamics, 'opacity', dab, strokeRand, tiltSensitivity)
	const taperOp =
		preset.stabilization.taperOpacity > 0
			? 1 -
				preset.stabilization.taperOpacity * (1 - Math.min(dab.startTaperFactor, dab.endTaperFactor))
			: 1
	const opacity = Math.max(0.005, baseOpacity * opMod * taperOp)

	const flowMod = evaluateBindings(preset.dynamics, 'flow', dab, strokeRand, tiltSensitivity)
	const flow = Math.max(0.005, baseFlow * flowMod * taperOp)

	const wc = preset.watercolor ?? DEFAULT_BRUSH_WATERCOLOR
	const waterMod = evaluateBindings(preset.dynamics, 'water', dab, strokeRand, tiltSensitivity)
	const water = clamp01(wc.waterAmount * waterMod)

	const edgePoolMod = evaluateBindings(
		preset.dynamics,
		'edge-pool',
		dab,
		strokeRand,
		tiltSensitivity
	)
	const edgePool = clamp01(wc.edgePooling * edgePoolMod)

	const granMod = evaluateBindings(preset.dynamics, 'granulation', dab, strokeRand, tiltSensitivity)
	const granulation = clamp01(wc.granulation * granMod)

	const bleedMod = evaluateBindings(preset.dynamics, 'bleed', dab, strokeRand, tiltSensitivity)
	const bleed = clamp01(wc.bleedSpeed * bleedMod)

	const roundMod = evaluateBindings(preset.dynamics, 'roundness', dab, strokeRand, tiltSensitivity)
	const roundness = Math.max(0.05, Math.min(1, preset.tip.roundness * Math.max(0.15, roundMod)))

	const baseAngleRad = (preset.tip.angle * Math.PI) / 180
	const followRad = preset.tip.followStroke ? dab.direction : 0
	const angleDelta =
		evaluateBindings(preset.dynamics, 'angle', dab, strokeRand, tiltSensitivity, 'add') * Math.PI
	const angleRad = baseAngleRad + followRad + angleDelta

	const hardMod = evaluateBindings(preset.dynamics, 'hardness', dab, strokeRand, tiltSensitivity)
	const hardness = clamp01(preset.tip.hardness * hardMod)

	const spacingMod = evaluateBindings(preset.dynamics, 'spacing', dab, strokeRand, tiltSensitivity)
	const spacing = Math.max(0.01, Math.min(10.0, preset.tip.spacing * Math.max(0.35, spacingMod)))

	const scatterMod = evaluateBindings(preset.dynamics, 'scatter', dab, strokeRand, tiltSensitivity)
	const scatterX = preset.tip.scatterX * scatterMod
	const scatterY = preset.tip.scatterY * scatterMod

	const grainMod = evaluateBindings(
		preset.dynamics,
		'grain-depth',
		dab,
		strokeRand,
		tiltSensitivity
	)
	const grainDepth = clamp01(preset.grain.depth * grainMod)

	const mixMod = evaluateBindings(preset.dynamics, 'mix', dab, strokeRand, tiltSensitivity)
	const mix = clamp01(preset.wet.mix * mixMod)

	const cd = preset.colorDynamics
	const cdRandH = cd.enabled
		? ((cd.applyPerTip
				? hashRand01(dab.randSeed * 997, strokeSeed + 17)
				: hashRand01(strokeSeed, 17)) *
				2 -
				1) *
			cd.hueJitter
		: 0
	const cdRandS = cd.enabled
		? ((cd.applyPerTip
				? hashRand01(dab.randSeed * 991, strokeSeed + 31)
				: hashRand01(strokeSeed, 31)) *
				2 -
				1) *
			cd.saturationJitter
		: 0
	const cdRandL = cd.enabled
		? ((cd.applyPerTip
				? hashRand01(dab.randSeed * 983, strokeSeed + 47)
				: hashRand01(strokeSeed, 47)) *
				2 -
				1) *
			cd.luminanceJitter
		: 0

	const hueShift =
		cdRandH +
		evaluateBindings(preset.dynamics, 'hue', dab, strokeRand, tiltSensitivity, 'add') * 0.5
	const satShift =
		cdRandS +
		(cd.enabled ? cd.purity * 0.5 : 0) +
		evaluateBindings(preset.dynamics, 'saturation', dab, strokeRand, tiltSensitivity, 'add') * 0.5
	const lumShift =
		cdRandL +
		evaluateBindings(preset.dynamics, 'luminance', dab, strokeRand, tiltSensitivity, 'add') * 0.5

	const impMod = evaluateBindings(preset.dynamics, 'impasto', dab, strokeRand, tiltSensitivity)
	const impastoDepth = clamp01(preset.impasto.depth * impMod)

	return {
		size,
		opacity,
		flow,
		water,
		edgePool,
		granulation,
		bleed,
		roundness,
		angleRad,
		hardness,
		spacing,
		scatterX,
		scatterY,
		grainDepth,
		mix,
		hueShift,
		satShift,
		lumShift,
		impastoDepth
	}
}
