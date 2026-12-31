// High-Fidelity Stroke Input Pipeline: Splines, 3 Stabilizers & Taper
// -------------------------------------------------------------------
// Description: Converts raw coalesced PointerEvents into buttery sub-pixel dab
// streams using Catmull-Rom spline interpolation (position, pressure, tilt,
// azimuth, barrel, velocity simultaneously), 3 decoupled stabilization algorithms
// (Weighted Moving Average, Lazy Mouse / String-Pull, Velocity-Adaptive), and
// crisp Start/End Taper shaping.

import { applyGlobalStylusPressure, clamp01, hashRand01 } from './brushCurves'
import type {
	BrushStabilizationSettings,
	GlobalStylusCalibration,
	InterpolatedDab,
	RawPointerSample
} from './brushTypes'

export interface StabilizerPoint {
	x: number
	y: number
	pressure: number
	tilt: number
	azimuth: number
	barrel: number
	t: number
	/** Active Lazy Mouse anchor tether origin (for rendering the on-canvas string HUD). */
	tetherOrigin?: { x: number; y: number }
}

/**
 * Extracts tilt altitude (0=flat, 1=upright) and azimuth angle (radians) from W3C
 * PointerEvent `tiltX`/`tiltY` degrees. Falls back gracefully on mice.
 */
export function tiltDegreesToSpherical(
	tiltX: number,
	tiltY: number
): { tilt: number; azimuth: number } {
	const tx = Number.isFinite(tiltX) ? tiltX : 0
	const ty = Number.isFinite(tiltY) ? tiltY : 0
	const magDeg = Math.min(90, Math.hypot(tx, ty))
	const tilt = clamp01(1 - magDeg / 90)
	const azimuth = magDeg > 0.2 ? Math.atan2(ty, tx) : 0
	return { tilt, azimuth }
}

/** Converts a browser PointerEvent (or coalesced sample) into a normalized RawPointerSample. */
export function pointerEventToRawSample(
	x: number,
	y: number,
	e: {
		pressure?: number
		buttons?: number
		tiltX?: number
		tiltY?: number
		twist?: number
		pointerType?: string
		timeStamp?: number
	},
	calibration: GlobalStylusCalibration,
	isActiveStroke = false
): RawPointerSample {
	const pType = e.pointerType ?? 'mouse'
	let rawP = typeof e.pressure === 'number' ? e.pressure : pType === 'pen' ? 0.5 : 1
	// Guard Windows Ink / Chrome coalesced PointerEvent quirk where active pen contact emits pressure=0
	if (pType === 'pen' && rawP === 0 && (isActiveStroke || (e.buttons ?? 0) > 0)) {
		rawP = Math.max(0.025, calibration.deadZone + 0.015)
	}
	const pressure = applyGlobalStylusPressure(rawP, pType, calibration)
	const tx = e.tiltX ?? 0
	const ty = e.tiltY ?? 0
	const { tilt, azimuth } = tiltDegreesToSpherical(tx, ty)
	const barrelDeg = typeof e.twist === 'number' && Number.isFinite(e.twist) ? e.twist : 0
	const barrel = (((barrelDeg * Math.PI) / 180 + Math.PI) % (Math.PI * 2)) - Math.PI
	return {
		x,
		y,
		pressure,
		tiltX: tx,
		tiltY: ty,
		tilt,
		azimuth,
		barrel,
		t: typeof e.timeStamp === 'number' && e.timeStamp > 0 ? e.timeStamp : performance.now(),
		pointerType: pType
	}
}

/**
 * Shortest-arc angle interpolation so azimuth/barrel rotation never flips 360° across ±π.
 */
function lerpAngle(a: number, b: number, t: number): number {
	let diff = b - a
	while (diff > Math.PI) diff -= Math.PI * 2
	while (diff < -Math.PI) diff += Math.PI * 2
	return a + diff * t
}

/**
 * Evaluates a centripetal Catmull-Rom 2D point (alpha = 0.5) guaranteed free of
 * loops, cusps, and spiky overshoot on sharp reversals or clustered pointer samples.
 */
function centripetalCatmullRom2D(
	p0: { x: number; y: number },
	p1: { x: number; y: number },
	p2: { x: number; y: number },
	p3: { x: number; y: number },
	u: number
): { x: number; y: number } {
	const segDt = (a: { x: number; y: number }, b: { x: number; y: number }) =>
		Math.max(1e-3, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)))
	const t0 = 0
	const t1 = t0 + segDt(p0, p1)
	const t2 = t1 + segDt(p1, p2)
	const t3 = t2 + segDt(p2, p3)
	const t = t1 + (t2 - t1) * u

	const lerpPt = (
		a: { x: number; y: number },
		b: { x: number; y: number },
		ta: number,
		tb: number
	) => {
		const w = Math.max(0, Math.min(1, (t - ta) / Math.max(1e-5, tb - ta)))
		return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w }
	}
	const a1 = lerpPt(p0, p1, t0, t1)
	const a2 = lerpPt(p1, p2, t1, t2)
	const a3 = lerpPt(p2, p3, t2, t3)
	const b1 = lerpPt(a1, a2, t0, t2)
	const b2 = lerpPt(a2, a3, t1, t3)
	return lerpPt(b1, b2, t1, t2)
}

/**
 * Stateful real-time Stroke Input Processor handling stabilization, Catmull-Rom
 * spline upsampling, uniform sub-pixel dab spacing with carry distance, and start taper.
 */
export class StrokeInputStream {
	private stab: BrushStabilizationSettings
	private seed: number
	private weightedBuf: StabilizerPoint[] = []
	private lazyPos: { x: number; y: number } | null = null
	private adaptivePos: StabilizerPoint | null = null
	private splineHistory: StabilizerPoint[] = []
	private carryDist = 0
	private totalDist = 0
	private dabIndex = 0
	private lastDirection = 0
	private hasDirection = false
	private lastVelocity = 0
	private dwellAccum = 0
	private lastPenPressure = 0.35
	private pendingStart: StabilizerPoint | null = null
	public activeTether: { fromX: number; fromY: number; toX: number; toY: number } | null = null

	constructor(stab: BrushStabilizationSettings, seed = 1337) {
		this.stab = { ...stab }
		this.seed = seed
	}

	public reset(stab?: BrushStabilizationSettings, seed?: number): void {
		if (stab) this.stab = { ...stab }
		if (seed !== undefined) this.seed = seed
		this.weightedBuf = []
		this.lazyPos = null
		this.adaptivePos = null
		this.splineHistory = []
		this.carryDist = 0
		this.totalDist = 0
		this.dabIndex = 0
		this.lastDirection = 0
		this.hasDirection = false
		this.lastVelocity = 0
		this.dwellAccum = 0
		this.lastPenPressure = 0.35
		this.pendingStart = null
		this.activeTether = null
	}

	public getTotalDistance(): number {
		return this.totalDist
	}

	public begin(
		sample: RawPointerSample,
		baseSize: number,
		spacingRatio: number,
		deferForDirection = false
	): InterpolatedDab[] {
		this.reset(this.stab, this.seed)
		const sp = this.stabilize(sample, true)
		this.splineHistory = [sp, sp]
		this.carryDist = 0
		void spacingRatio
		if (deferForDirection) {
			// Hold the first dab until initial movement establishes the true stroke heading
			// so chisel/flat/rake/calligraphy tips never drop a stray 0° stub at stroke start.
			this.pendingStart = sp
			return []
		}
		return [this.makeDab(sp, this.lastDirection, 0, baseSize)]
	}

	public push(sample: RawPointerSample, baseSize: number, spacingRatio: number): InterpolatedDab[] {
		if (this.splineHistory.length === 0) {
			return this.begin(sample, baseSize, spacingRatio)
		}
		const prev = this.splineHistory[this.splineHistory.length - 1]!
		const sp = this.stabilize(sample, false)
		const segDist = Math.hypot(sp.x - prev.x, sp.y - prev.y)
		if (segDist < 0.05) {
			return []
		}
		this.splineHistory.push(sp)
		if (this.splineHistory.length > 3) {
			this.splineHistory.shift()
		}
		return this.emitSplineSegment(baseSize, spacingRatio, false)
	}

	public finish(baseSize: number, spacingRatio: number): InterpolatedDab[] {
		void spacingRatio
		this.activeTether = null
		if (this.pendingStart) {
			const startPt = this.pendingStart
			this.pendingStart = null
			const last = this.splineHistory[this.splineHistory.length - 1]
			if (last && Math.hypot(last.x - startPt.x, last.y - startPt.y) > 0.25) {
				this.lastDirection = Math.atan2(last.y - startPt.y, last.x - startPt.x)
				this.hasDirection = true
			}
			return [this.makeDab(startPt, this.lastDirection, this.lastVelocity, baseSize)]
		}
		if (this.splineHistory.length < 2) return []
		const last = this.splineHistory[this.splineHistory.length - 1]!
		if (this.carryDist > 0.25) {
			this.totalDist += this.carryDist
			this.carryDist = 0
			// Terminal stroke-end bead boost so releasing a wet brush pools richly at the end
			this.dwellAccum = Math.min(1, Math.max(this.dwellAccum, 0.85))
			return [this.makeDab(last, this.lastDirection, this.lastVelocity * 0.25, baseSize)]
		}
		if (this.dabIndex > 0) {
			// Even when carryDist was tiny, deposit a gentle terminal bead at pen-up for watercolor pooling
			this.dwellAccum = 1
			return [this.makeDab(last, this.lastDirection, 0.04, baseSize)]
		}
		return []
	}

	/**
	 * Decoupled 3-mode stabilizer:
	 *  - `weighted`: triangular-weighted moving average window
	 *  - `lazy-mouse`: dead-zone string-pull tether
	 *  - `velocity-adaptive`: tighter smoothing on slow detail, minimal lag on fast arcs
	 */
	private stabilize(sample: RawPointerSample, isStart: boolean): StabilizerPoint {
		const s = clamp01(this.stab.strength)
		// Guard sporadic Windows Ink coalesced zero-pressure drops mid-stroke
		let guardedPressure = sample.pressure
		if (sample.pointerType === 'pen') {
			if (guardedPressure <= 0.002 && !isStart) {
				guardedPressure = this.lastPenPressure
			} else if (guardedPressure > 0.002) {
				this.lastPenPressure = guardedPressure
			}
		}
		const basePt: StabilizerPoint = {
			x: sample.x,
			y: sample.y,
			pressure: guardedPressure,
			tilt: sample.tilt,
			azimuth: sample.azimuth,
			barrel: sample.barrel,
			t: sample.t
		}

		if (this.stab.mode === 'off' || s <= 0.005) {
			this.activeTether = null
			return basePt
		}

		if (this.stab.mode === 'lazy-mouse') {
			const radius = Math.max(4, this.stab.lazyRadius * (0.35 + s * 1.15))
			if (isStart || !this.lazyPos) {
				this.lazyPos = { x: sample.x, y: sample.y }
				this.activeTether = { fromX: sample.x, fromY: sample.y, toX: sample.x, toY: sample.y }
				return basePt
			}
			const dx = sample.x - this.lazyPos.x
			const dy = sample.y - this.lazyPos.y
			const d = Math.hypot(dx, dy)
			if (d > radius) {
				const pull = d - radius
				this.lazyPos.x += (dx / d) * pull
				this.lazyPos.y += (dy / d) * pull
			}
			this.activeTether = {
				fromX: this.lazyPos.x,
				fromY: this.lazyPos.y,
				toX: sample.x,
				toY: sample.y
			}
			return {
				...basePt,
				x: this.lazyPos.x,
				y: this.lazyPos.y,
				tetherOrigin: { x: this.lazyPos.x, y: this.lazyPos.y }
			}
		}

		if (this.stab.mode === 'velocity-adaptive') {
			this.activeTether = null
			if (isStart || !this.adaptivePos) {
				this.adaptivePos = basePt
				return basePt
			}
			const dt = Math.max(1, sample.t - this.adaptivePos.t)
			const speed = Math.hypot(sample.x - this.adaptivePos.x, sample.y - this.adaptivePos.y) / dt
			// Fast gestures (> 1.4 px/ms) drop smoothing drastically so strokes feel zero-lag
			const speedBoost = clamp01(speed / 1.4)
			const effectiveSmooth = s * (1 - speedBoost * 0.72)
			const alpha = 1 - effectiveSmooth * 0.86
			const next: StabilizerPoint = {
				x: this.adaptivePos.x + (sample.x - this.adaptivePos.x) * alpha,
				y: this.adaptivePos.y + (sample.y - this.adaptivePos.y) * alpha,
				pressure: this.adaptivePos.pressure + (sample.pressure - this.adaptivePos.pressure) * alpha,
				tilt: this.adaptivePos.tilt + (sample.tilt - this.adaptivePos.tilt) * alpha,
				azimuth: lerpAngle(this.adaptivePos.azimuth, sample.azimuth, alpha),
				barrel: lerpAngle(this.adaptivePos.barrel, sample.barrel, alpha),
				t: sample.t
			}
			this.adaptivePos = next
			return next
		}

		// Default: `weighted` moving average (triangular recency weights)
		this.activeTether = null
		const maxWin = Math.max(2, Math.round(2 + s * 10))
		if (isStart) {
			this.weightedBuf = [basePt]
			return basePt
		}
		this.weightedBuf.push(basePt)
		if (this.weightedBuf.length > maxWin) {
			this.weightedBuf.shift()
		}
		let wSum = 0
		let sx = 0
		let sy = 0
		let sp = 0
		let st = 0
		let aSin = 0
		let aCos = 0
		let bSin = 0
		let bCos = 0
		for (let i = 0; i < this.weightedBuf.length; i++) {
			const w = i + 1
			const pt = this.weightedBuf[i]!
			sx += pt.x * w
			sy += pt.y * w
			sp += pt.pressure * w
			st += pt.tilt * w
			aSin += Math.sin(pt.azimuth) * w
			aCos += Math.cos(pt.azimuth) * w
			bSin += Math.sin(pt.barrel) * w
			bCos += Math.cos(pt.barrel) * w
			wSum += w
		}
		return {
			x: sx / wSum,
			y: sy / wSum,
			pressure: sp / wSum,
			tilt: st / wSum,
			azimuth: Math.atan2(aSin, aCos),
			barrel: Math.atan2(bSin, bCos),
			t: sample.t
		}
	}

	private emitSplineSegment(
		baseSize: number,
		spacingRatio: number,
		includeEnd: boolean
	): InterpolatedDab[] {
		const h = this.splineHistory
		const n = h.length
		if (n < 2) return []
		const p1 = h[n - 2]!
		const p2 = h[n - 1]!
		const p0 = n >= 3 ? h[n - 3]! : { ...p1, x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y }
		const p3 = { ...p2, x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y }

		const chordDist = Math.hypot(p2.x - p1.x, p2.y - p1.y)
		const subSteps = Math.max(2, Math.min(24, Math.ceil(chordDist / 2.5)))
		const segPressureScale = Math.max(0.32, Math.min(1, (p1.pressure + p2.pressure) * 0.5))
		const stepDist = Math.max(
			baseSize <= 4 ? 0.5 : 0.75,
			baseSize * segPressureScale * Math.max(0.02, spacingRatio)
		)

		const out: InterpolatedDab[] = []
		let prevX = p1.x
		let prevY = p1.y
		const dtSeg = Math.max(1, p2.t - p1.t)

		for (let i = 1; i <= subSteps; i++) {
			const t = i / subSteps
			const cPt = centripetalCatmullRom2D(p0, p1, p2, p3, t)
			const x = cPt.x
			const y = cPt.y
			const dx = x - prevX
			const dy = y - prevY
			const d = Math.hypot(dx, dy)
			if (d < 1e-4) continue

			const rawDir = Math.atan2(dy, dx)
			if (!this.hasDirection) {
				if (this.pendingStart) {
					const sdx = x - this.pendingStart.x
					const sdy = y - this.pendingStart.y
					if (Math.hypot(sdx, sdy) >= 2.0) {
						this.lastDirection = Math.atan2(sdy, sdx)
						this.hasDirection = true
						const startPt = this.pendingStart
						this.pendingStart = null
						out.push(this.makeDab(startPt, this.lastDirection, this.lastVelocity, baseSize))
					} else {
						prevX = x
						prevY = y
						continue
					}
				} else if (d >= 0.4) {
					this.lastDirection = rawDir
					this.hasDirection = true
				}
			} else if (d >= 0.75) {
				// Smooth heading along the stroke so flat/rake/calligraphy tips never snap sideways
				const blend = Math.min(0.65, Math.max(0.14, d / 5.5))
				this.lastDirection = lerpAngle(this.lastDirection, rawDir, blend)
			}
			const dir = this.lastDirection
			const vel = chordDist / dtSeg
			this.lastVelocity = this.lastVelocity * 0.4 + vel * 0.6
			const slowFactor = clamp01(1 - this.lastVelocity / 0.42)
			this.dwellAccum = clamp01(this.dwellAccum * 0.72 + slowFactor * 0.28)

			// Zero-overshoot monotone linear interpolation for pressure & tilt (prevents Catmull-Rom blobs/dropouts!)
			const pressure = clamp01(p1.pressure + (p2.pressure - p1.pressure) * t)
			const tilt = clamp01(p1.tilt + (p2.tilt - p1.tilt) * t)
			const azimuth = lerpAngle(p1.azimuth, p2.azimuth, t)
			const barrel = lerpAngle(p1.barrel, p2.barrel, t)

			let rem = stepDist - this.carryDist
			if (rem <= 0) rem = stepDist
			let cursor = 0
			while (cursor + rem <= d) {
				cursor += rem
				const frac = cursor / d
				const ix = prevX + dx * frac
				const iy = prevY + dy * frac
				this.totalDist += stepDist
				out.push(
					this.makeDab(
						{ x: ix, y: iy, pressure, tilt, azimuth, barrel, t: p1.t + dtSeg * t },
						dir,
						this.lastVelocity,
						baseSize
					)
				)
				rem = stepDist
				this.carryDist = 0
			}
			this.carryDist += d - cursor
			prevX = x
			prevY = y
		}

		if (includeEnd && this.carryDist > stepDist * 0.25) {
			this.totalDist += this.carryDist
			out.push(this.makeDab(p2, this.lastDirection, this.lastVelocity, baseSize))
			this.carryDist = 0
		}

		return out
	}

	private makeDab(
		pt: StabilizerPoint,
		direction: number,
		velocity: number,
		_baseSize: number
	): InterpolatedDab {
		const idx = this.dabIndex++
		const startLen = Math.max(0, this.stab.taperStartLength)
		let startTaperFactor = 1
		if (startLen > 0.5 && this.totalDist < startLen) {
			const u = clamp01(this.totalDist / startLen)
			// Smooth ease-out curve for crisp calligraphy entry
			const eased = 1 - (1 - u) * (1 - u)
			startTaperFactor = this.stab.taperMinSize + (1 - this.stab.taperMinSize) * eased
		}
		return {
			x: pt.x,
			y: pt.y,
			pressure: pt.pressure,
			tilt: pt.tilt,
			azimuth: pt.azimuth,
			barrel: pt.barrel,
			direction,
			velocity,
			dwell: this.dwellAccum,
			distance: this.totalDist,
			startTaperFactor,
			endTaperFactor: 1,
			randSeed: hashRand01(idx + 1, this.seed),
			index: idx
		}
	}
}

/**
 * Applies retrospective End Taper along a completed stroke's dab array (used by
 * Vector Brush Layers, live Scratchpad previews, and straight Shift+Click lines).
 */
export function applyEndTaperToDabs(
	dabs: InterpolatedDab[],
	taperEndLength: number,
	taperMinSize: number
): InterpolatedDab[] {
	if (dabs.length === 0 || taperEndLength <= 0.5) return dabs
	const total = dabs[dabs.length - 1]!.distance
	if (total <= 0.5) return dabs
	const minS = clamp01(taperMinSize)
	return dabs.map((dab) => {
		const distFromEnd = Math.max(0, total - dab.distance)
		if (distFromEnd >= taperEndLength) return dab
		const u = clamp01(distFromEnd / taperEndLength)
		const eased = 1 - (1 - u) * (1 - u)
		return {
			...dab,
			endTaperFactor: minS + (1 - minS) * eased
		}
	})
}
