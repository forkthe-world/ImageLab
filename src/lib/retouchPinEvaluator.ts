// Parametric Non-Destructive Heal & Clone Pin Evaluator (RAW & Raster · .ilb v1.12)
// ---------------------------------------------------------------------------------
// Description: Deterministic non-destructive replay of `Layer.retouchPins` over either
// standard raster buffers or freshly-developed linear RAW buffers. When RAW Develop
// parameters (Exposure, WB, Highlights, Shadows, Curves) change, pins automatically
// re-evaluate over the newly developed pixels so healed blemishes never drift in tone.

import type { RgbaBuffer } from './pixelPipeline'
import type { RawDevelopParams } from './raw/rawFormats'
import { evaluateRawDevelopPixel, float16ToFloat32 } from './raw/rawMath'
import { applyCloneStampDabRect, applyHealingBrushDab } from './retouchEngine'
import type { RetouchPinSpec } from './types'

function clampByte(v: number): number {
	return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v)
}

/** Stable cache key signature for a layer's `retouchPins` list. */
export function computeRetouchPinsSignature(pins?: ReadonlyArray<RetouchPinSpec>): string {
	if (!pins || pins.length === 0) return ''
	return pins
		.map((p) => {
			if (!p.enabled) return `${p.id}:0`
			const pts = p.points
				.map((pt) => `${Math.round(pt.x * 10)},${Math.round(pt.y * 10)}`)
				.join(';')
			const xf = p.sourceTransform
				? `${p.sourceTransform.rotationDeg},${p.sourceTransform.scale},${p.sourceTransform.flipX ? 1 : 0},${p.sourceTransform.flipY ? 1 : 0}`
				: ''
			return `${p.id}:${p.kind}:${pts}:${p.radius}:${p.hardness}:${p.opacity}:${p.diffusion}:${p.blendMode}:${Math.round(p.sourceOffset.dx * 10)},${Math.round(p.sourceOffset.dy * 10)}:${xf}`
		})
		.join('|')
}

/**
 * Finds the best perimeter-matching clean donor offset `(dx, dy)` on concentric rings
 * around `(cx, cy)` when creating a new Spot Heal Pin so the user immediately gets a
 * sensible draggable source handle.
 */
export function autoSolvePinSourceOffset(
	buf: RgbaBuffer,
	cx: number,
	cy: number,
	radiusPx: number
): { dx: number; dy: number } {
	const { width: w, height: h, data } = buf
	const r = Math.max(3, Math.min(256, Math.round(radiusPx)))
	const ringPts: Array<{ dx: number; dy: number; r: number; g: number; b: number }> = []
	const steps = 16
	for (let k = 0; k < steps; k++) {
		const ang = (k / steps) * Math.PI * 2
		const dx = Math.round(Math.cos(ang) * (r + 1.5))
		const dy = Math.round(Math.sin(ang) * (r + 1.5))
		const sx = Math.round(cx) + dx
		const sy = Math.round(cy) + dy
		if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue
		const idx = (sy * w + sx) * 4
		if (data[idx + 3]! < 160) continue
		ringPts.push({ dx, dy, r: data[idx]!, g: data[idx + 1]!, b: data[idx + 2]! })
	}

	let bestDx = Math.round(r * 2.2)
	let bestDy = 0
	if (cx + bestDx >= w - r) bestDx = -Math.round(r * 2.2)
	if (ringPts.length < 4) return { dx: bestDx, dy: bestDy }

	let bestCost = Infinity
	for (const mult of [2.0, 2.8]) {
		const dist = Math.max(r + 4, Math.round(r * mult))
		for (let d = 0; d < 8; d++) {
			const ang = (d / 8) * Math.PI * 2
			const ox = Math.round(Math.cos(ang) * dist)
			const oy = Math.round(Math.sin(ang) * dist)
			const dcx = Math.round(cx) + ox
			const dcy = Math.round(cy) + oy
			if (dcx - r < 0 || dcy - r < 0 || dcx + r >= w || dcy + r >= h) continue
			let ssd = 0
			let valid = 0
			for (const pt of ringPts) {
				const px = dcx + pt.dx
				const py = dcy + pt.dy
				if (px < 0 || py < 0 || px >= w || py >= h) continue
				const pIdx = (py * w + px) * 4
				if (data[pIdx + 3]! < 160) continue
				const dr = data[pIdx]! - pt.r
				const dg = data[pIdx + 1]! - pt.g
				const db = data[pIdx + 2]! - pt.b
				ssd += dr * dr + dg * dg + db * db
				valid++
			}
			if (valid >= Math.max(4, Math.floor(ringPts.length * 0.6))) {
				const mean = ssd / valid
				if (mean < bestCost) {
					bestCost = mean
					bestDx = ox
					bestDy = oy
				}
			}
		}
	}
	return { dx: bestDx, dy: bestDy }
}

/**
 * Deterministically evaluates all enabled `RetouchPinSpec` pins onto a fresh copy of `baseBuf`
 * without mutating `baseBuf`. Each pin samples from the current cumulative state so overlapping
 * pins compose cleanly and predictably.
 */
export function evaluateRetouchPinsOnBuffer(
	baseBuf: RgbaBuffer,
	pins: ReadonlyArray<RetouchPinSpec>
): RgbaBuffer {
	const out: RgbaBuffer = {
		width: baseBuf.width,
		height: baseBuf.height,
		data: new Uint8ClampedArray(baseBuf.data)
	}
	const activePins = pins.filter((p) => p.enabled && p.points.length > 0)
	if (activePins.length === 0) return out

	for (const pin of activePins) {
		const snapshot: RgbaBuffer = {
			width: out.width,
			height: out.height,
			data: new Uint8ClampedArray(out.data)
		}
		const r = Math.max(2, Math.min(512, pin.radius))
		const step = Math.max(1.5, r * 0.38)
		const xf = pin.sourceTransform

		const stampAt = (x: number, y: number) => {
			const sx = x + pin.sourceOffset.dx
			const sy = y + pin.sourceOffset.dy
			if (pin.kind === 'clone') {
				applyCloneStampDabRect(out, snapshot, x, y, sx, sy, r, {
					hardness: pin.hardness,
					opacity: pin.opacity,
					blendMode: pin.blendMode,
					transform: xf,
					referenceBg: snapshot
				})
			} else {
				applyHealingBrushDab(out, snapshot, x, y, sx, sy, r, {
					hardness: pin.hardness,
					opacity: pin.opacity,
					diffusion: pin.diffusion,
					blendMode: pin.blendMode,
					transform: xf,
					referenceBg: snapshot
				})
			}
		}

		const pts = pin.points
		if (pts.length === 1) {
			stampAt(pts[0]!.x, pts[0]!.y)
		} else {
			stampAt(pts[0]!.x, pts[0]!.y)
			for (let i = 1; i < pts.length; i++) {
				const a = pts[i - 1]!
				const b = pts[i]!
				const dist = Math.hypot(b.x - a.x, b.y - a.y)
				const n = Math.max(1, Math.ceil(dist / step))
				for (let k = 1; k <= n; k++) {
					const t = k / n
					stampAt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
				}
			}
		}
	}

	return out
}

/**
 * Pure CPU RAW Develop + Parametric Retouch Pin evaluator.
 * Develops linear scene-referred RGB (`Float32Array` of `w * h * 3` or `w * h * 4`) using exact
 * `evaluateRawDevelopPixel` math and immediately replays `pins`, guaranteeing that shifting RAW
 * Exposure / White Balance / Highlights / Shadows automatically re-matches every healed pin!
 */
export function evaluateRawDevelopWithRetouchPins(
	linearRgb: Float32Array,
	stride: 3 | 4,
	width: number,
	height: number,
	develop: Partial<RawDevelopParams>,
	pins: ReadonlyArray<RetouchPinSpec>,
	asShotKelvin = 5500,
	asShotTint = 0
): RgbaBuffer {
	const developed = new Uint8ClampedArray(width * height * 4)
	for (let y = 0; y < height; y++) {
		const uvY = (y + 0.5) / Math.max(1, height)
		for (let x = 0; x < width; x++) {
			const uvX = (x + 0.5) / Math.max(1, width)
			const sOff = (y * width + x) * stride
			const [sr, sg, sb] = evaluateRawDevelopPixel(
				[linearRgb[sOff]!, linearRgb[sOff + 1]!, linearRgb[sOff + 2]!],
				develop,
				asShotKelvin,
				asShotTint,
				uvX,
				uvY
			)
			const dOff = (y * width + x) * 4
			developed[dOff] = clampByte(sr * 255)
			developed[dOff + 1] = clampByte(sg * 255)
			developed[dOff + 2] = clampByte(sb * 255)
			developed[dOff + 3] = 255
		}
	}
	return evaluateRetouchPinsOnBuffer({ width, height, data: developed }, pins)
}

/**
 * Evaluates linear RGBA16F (`Uint16Array` half-float) RAW sensor working buffer with current
 * `RawDevelopParams` and immediately replays `pins` so healed areas track Exposure/WB changes live.
 */
export function evaluateHalfFloatRawWithRetouchPins(
	halfFloatRgba: Uint16Array,
	width: number,
	height: number,
	develop: Partial<RawDevelopParams>,
	pins: ReadonlyArray<RetouchPinSpec>,
	asShotKelvin = 5500,
	asShotTint = 0
): RgbaBuffer {
	const lin = new Float32Array(width * height * 3)
	for (let i = 0; i < width * height; i++) {
		const s = i * 4
		const d = i * 3
		lin[d] = float16ToFloat32(halfFloatRgba[s]!)
		lin[d + 1] = float16ToFloat32(halfFloatRgba[s + 1]!)
		lin[d + 2] = float16ToFloat32(halfFloatRgba[s + 2]!)
	}
	return evaluateRawDevelopWithRetouchPins(
		lin,
		3,
		width,
		height,
		develop,
		pins,
		asShotKelvin,
		asShotTint
	)
}

/** Hit-tests existing parametric retouch pin target/source circles in layer-local pixels. */
export function hitTestRetouchPins(
	pins: ReadonlyArray<RetouchPinSpec>,
	lx: number,
	ly: number,
	minHitRadius = 8
): { pinId: string; part: 'source' | 'target' } | null {
	for (let i = pins.length - 1; i >= 0; i--) {
		const pin = pins[i]!
		if (pin.points.length === 0) continue
		const p0 = pin.points[0]!
		const hitR = Math.max(minHitRadius, pin.radius)
		const sx = p0.x + pin.sourceOffset.dx
		const sy = p0.y + pin.sourceOffset.dy
		if (Math.hypot(lx - sx, ly - sy) <= hitR) {
			return { pinId: pin.id, part: 'source' }
		}
		if (Math.hypot(lx - p0.x, ly - p0.y) <= hitR) {
			return { pinId: pin.id, part: 'target' }
		}
	}
	return null
}
