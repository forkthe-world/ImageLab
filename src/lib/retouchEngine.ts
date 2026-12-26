// Local $0 Photographic Retouching Engine (Spot Heal, Clone Stamp, Dodge/Burn/Sponge)
// -----------------------------------------------------------------------------------
// Description: Pure typed-array retouch brushes for Shoot & Compose workflows.
// Guarantees untouched pixels outside the brush radius remain bit-identical.

import { oklabPixelToSrgb, srgbPixelToOklab } from './oklabPalette'
import type { RgbaBuffer } from './pixelPipeline'
import type { ToneBrushMode, ToneRange } from './types'

function clampByte(v: number): number {
	return Math.max(0, Math.min(255, Math.round(v)))
}

function clamp01(v: number): number {
	return Math.max(0, Math.min(1, v))
}

function smoothFalloff(distNorm: number, hardness: number): number {
	if (distNorm >= 1) return 0
	const h = clamp01(hardness)
	if (h >= 0.99) return 1
	if (distNorm <= h) return 1
	const t = (distNorm - h) / Math.max(1e-4, 1 - h)
	return 1 - t * t * (3 - 2 * t)
}

/**
 * Multi-directional boundary-matching Spot Heal dab:
 * Searches 16 candidate source patches on concentric rings around `(cx, cy)`, picks the patch
 * whose perimeter best matches the target perimeter, and seamlessly blends high-frequency donor
 * texture into the target's smooth boundary illumination gradient (Poisson/Laplacian style).
 */
export function applySpotHealDab(
	buf: RgbaBuffer,
	cx: number,
	cy: number,
	radiusPx: number,
	hardness = 0.45
): boolean {
	const { width: w, height: h, data } = buf
	const r = Math.max(2, Math.min(96, Math.round(radiusPx)))
	const x0 = Math.max(0, Math.floor(cx - r))
	const x1 = Math.min(w - 1, Math.ceil(cx + r))
	const y0 = Math.max(0, Math.floor(cy - r))
	const y1 = Math.min(h - 1, Math.ceil(cy + r))
	if (x1 <= x0 || y1 <= y0) return false

	// Collect clean perimeter ring samples at radius `[r..r+2]` around `(cx, cy)`
	const ringPts: Array<{ dx: number; dy: number; r: number; g: number; b: number; a: number }> = []
	const ringSteps = 20
	for (let k = 0; k < ringSteps; k++) {
		const ang = (k / ringSteps) * Math.PI * 2
		const dx = Math.round(Math.cos(ang) * (r + 1.5))
		const dy = Math.round(Math.sin(ang) * (r + 1.5))
		const sx = Math.round(cx) + dx
		const sy = Math.round(cy) + dy
		if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue
		const idx = (sy * w + sx) * 4
		if (data[idx + 3]! < 16) continue
		ringPts.push({
			dx,
			dy,
			r: data[idx]!,
			g: data[idx + 1]!,
			b: data[idx + 2]!,
			a: data[idx + 3]!
		})
	}
	if (ringPts.length < 4) return false

	// Search candidate donor offsets at 1.9x and 2.8x radius across 8 directions
	let bestOffX = 0
	let bestOffY = 0
	let bestCost = Infinity
	const dirs = 8
	for (const mult of [1.9, 2.75]) {
		const dist = Math.max(r + 3, Math.round(r * mult))
		for (let d = 0; d < dirs; d++) {
			const ang = (d / dirs) * Math.PI * 2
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
				if (data[pIdx + 3]! < 32) continue
				const dr = data[pIdx]! - pt.r
				const dg = data[pIdx + 1]! - pt.g
				const db = data[pIdx + 2]! - pt.b
				ssd += dr * dr + dg * dg + db * db
				valid++
			}
			if (valid >= Math.max(4, Math.floor(ringPts.length * 0.6))) {
				const meanCost = ssd / valid
				if (meanCost < bestCost) {
					bestCost = meanCost
					bestOffX = ox
					bestOffY = oy
				}
			}
		}
	}

	// Mean perimeter color of target vs donor for illumination/color-cast matching
	let tgtMeanR = 0
	let tgtMeanG = 0
	let tgtMeanB = 0
	for (const pt of ringPts) {
		tgtMeanR += pt.r
		tgtMeanG += pt.g
		tgtMeanB += pt.b
	}
	tgtMeanR /= ringPts.length
	tgtMeanG /= ringPts.length
	tgtMeanB /= ringPts.length

	const snapshot = new Uint8ClampedArray(data)
	let donMeanR = tgtMeanR
	let donMeanG = tgtMeanG
	let donMeanB = tgtMeanB
	if (Number.isFinite(bestCost) && (bestOffX !== 0 || bestOffY !== 0)) {
		let sr = 0
		let sg = 0
		let sb = 0
		let cnt = 0
		for (const pt of ringPts) {
			const px = Math.round(cx) + bestOffX + pt.dx
			const py = Math.round(cy) + bestOffY + pt.dy
			if (px < 0 || py < 0 || px >= w || py >= h) continue
			const pIdx = (py * w + px) * 4
			if (snapshot[pIdx + 3]! < 32) continue
			sr += snapshot[pIdx]!
			sg += snapshot[pIdx + 1]!
			sb += snapshot[pIdx + 2]!
			cnt++
		}
		if (cnt > 0) {
			donMeanR = sr / cnt
			donMeanG = sg / cnt
			donMeanB = sb / cnt
		}
	}

	const shiftR = tgtMeanR - donMeanR
	const shiftG = tgtMeanG - donMeanG
	const shiftB = tgtMeanB - donMeanB
	let changed = false

	for (let y = y0; y <= y1; y++) {
		for (let x = x0; x <= x1; x++) {
			const distNorm = Math.hypot(x - cx, y - cy) / r
			const wMask = smoothFalloff(distNorm, hardness)
			if (wMask <= 0) continue

			const dIdx = (y * w + x) * 4
			// Preserve transparent RGBA exterior so healing across cutouts never injects opaque noise
			if (snapshot[dIdx + 3]! < 16) continue
			let healR: number
			let healG: number
			let healB: number

			const sx = Math.max(0, Math.min(w - 1, x + bestOffX))
			const sy = Math.max(0, Math.min(h - 1, y + bestOffY))
			const sIdx = (sy * w + sx) * 4
			const hasOpaqueDonor =
				Number.isFinite(bestCost) && (bestOffX !== 0 || bestOffY !== 0) && snapshot[sIdx + 3]! >= 32

			if (hasOpaqueDonor) {
				// Inverse-distance boundary harmonic shading + donor high-frequency detail
				let bR = 0
				let bG = 0
				let bB = 0
				let bW = 0
				for (const pt of ringPts) {
					const px = Math.round(cx) + pt.dx
					const py = Math.round(cy) + pt.dy
					const d2 = Math.max(1, (px - x) * (px - x) + (py - y) * (py - y))
					const inv = 1 / d2
					bR += pt.r * inv
					bG += pt.g * inv
					bB += pt.b * inv
					bW += inv
				}
				const localBaseR = bW > 0 ? bR / bW : tgtMeanR
				const localBaseG = bW > 0 ? bG / bW : tgtMeanG
				const localBaseB = bW > 0 ? bB / bW : tgtMeanB
				healR = snapshot[sIdx]! - donMeanR + localBaseR * 0.65 + (donMeanR + shiftR) * 0.35
				healG = snapshot[sIdx + 1]! - donMeanG + localBaseG * 0.65 + (donMeanG + shiftG) * 0.35
				healB = snapshot[sIdx + 2]! - donMeanB + localBaseB * 0.65 + (donMeanB + shiftB) * 0.35
			} else {
				// Pure boundary harmonic inpaint fallback near tight canvas corners
				let bR = 0
				let bG = 0
				let bB = 0
				let bW = 0
				for (const pt of ringPts) {
					const px = Math.round(cx) + pt.dx
					const py = Math.round(cy) + pt.dy
					const d2 = Math.max(1, (px - x) * (px - x) + (py - y) * (py - y))
					const inv = 1 / d2
					bR += pt.r * inv
					bG += pt.g * inv
					bB += pt.b * inv
					bW += inv
				}
				healR = bW > 0 ? bR / bW : tgtMeanR
				healG = bW > 0 ? bG / bW : tgtMeanG
				healB = bW > 0 ? bB / bW : tgtMeanB
			}

			const nr = clampByte(snapshot[dIdx]! * (1 - wMask) + healR * wMask)
			const ng = clampByte(snapshot[dIdx + 1]! * (1 - wMask) + healG * wMask)
			const nb = clampByte(snapshot[dIdx + 2]! * (1 - wMask) + healB * wMask)
			if (nr !== data[dIdx] || ng !== data[dIdx + 1] || nb !== data[dIdx + 2]) {
				data[dIdx] = nr
				data[dIdx + 1] = ng
				data[dIdx + 2] = nb
				changed = true
			}
		}
	}

	return changed
}

/** Stamps a Clone Brush dab sampling from `sourceSnapshot` at `(srcCx, srcCy)` onto `dstBuf` at `(dstCx, dstCy)`. */
export function applyCloneStampDab(
	dstBuf: RgbaBuffer,
	sourceSnapshot: RgbaBuffer,
	dstCx: number,
	dstCy: number,
	srcCx: number,
	srcCy: number,
	radiusPx: number,
	hardness = 0.65,
	opacity = 1.0
): boolean {
	const { width: w, height: h, data } = dstBuf
	const r = Math.max(1, Math.min(128, radiusPx))
	const op = clamp01(opacity)
	if (op <= 0) return false

	const x0 = Math.max(0, Math.floor(dstCx - r))
	const x1 = Math.min(w - 1, Math.ceil(dstCx + r))
	const y0 = Math.max(0, Math.floor(dstCy - r))
	const y1 = Math.min(h - 1, Math.ceil(dstCy + r))
	const offX = srcCx - dstCx
	const offY = srcCy - dstCy
	let changed = false

	for (let y = y0; y <= y1; y++) {
		for (let x = x0; x <= x1; x++) {
			const distNorm = Math.hypot(x - dstCx, y - dstCy) / r
			const wMask = smoothFalloff(distNorm, hardness) * op
			if (wMask <= 0) continue

			const sx = Math.round(x + offX)
			const sy = Math.round(y + offY)
			if (sx < 0 || sy < 0 || sx >= sourceSnapshot.width || sy >= sourceSnapshot.height) continue

			const sIdx = (sy * sourceSnapshot.width + sx) * 4
			const dIdx = (y * w + x) * 4
			const srcA = (sourceSnapshot.data[sIdx + 3]! / 255) * wMask
			if (srcA <= 0) continue

			const dstA = data[dIdx + 3]! / 255
			const outA = srcA + dstA * (1 - srcA)
			const nr =
				outA > 1e-4
					? clampByte((sourceSnapshot.data[sIdx]! * srcA + data[dIdx]! * dstA * (1 - srcA)) / outA)
					: 0
			const ng =
				outA > 1e-4
					? clampByte(
							(sourceSnapshot.data[sIdx + 1]! * srcA + data[dIdx + 1]! * dstA * (1 - srcA)) / outA
						)
					: 0
			const nb =
				outA > 1e-4
					? clampByte(
							(sourceSnapshot.data[sIdx + 2]! * srcA + data[dIdx + 2]! * dstA * (1 - srcA)) / outA
						)
					: 0
			const na = clampByte(outA * 255)

			if (
				nr !== data[dIdx] ||
				ng !== data[dIdx + 1] ||
				nb !== data[dIdx + 2] ||
				na !== data[dIdx + 3]
			) {
				data[dIdx] = nr
				data[dIdx + 1] = ng
				data[dIdx + 2] = nb
				data[dIdx + 3] = na
				changed = true
			}
		}
	}

	return changed
}

function computeToneRangeWeight(L: number, range: ToneRange): number {
	if (range === 'shadows') return Math.max(0.08, 1 - Math.min(1, L / 0.62))
	if (range === 'highlights') return Math.max(0.08, Math.min(1, Math.max(0, (L - 0.35) / 0.65)))
	// midtones bell curve
	return Math.max(0.12, 4 * L * (1 - L))
}

/**
 * Applies a perceptual OKLab Dodge (lighten), Burn (darken), or Sponge (desaturate / vibrance)
 * brush dab selectively weighted by `shadows | midtones | highlights`.
 */
export function applyToneBrushDab(
	buf: RgbaBuffer,
	cx: number,
	cy: number,
	radiusPx: number,
	mode: ToneBrushMode,
	range: ToneRange = 'midtones',
	strength = 0.25,
	hardness = 0.25,
	spongeSaturate = false
): boolean {
	const { width: w, height: h, data } = buf
	const r = Math.max(1, Math.min(180, radiusPx))
	const str = clamp01(strength)
	if (str <= 0) return false

	const x0 = Math.max(0, Math.floor(cx - r))
	const x1 = Math.min(w - 1, Math.ceil(cx + r))
	const y0 = Math.max(0, Math.floor(cy - r))
	const y1 = Math.min(h - 1, Math.ceil(cy + r))
	let changed = false

	for (let y = y0; y <= y1; y++) {
		for (let x = x0; x <= x1; x++) {
			const distNorm = Math.hypot(x - cx, y - cy) / r
			const falloff = smoothFalloff(distNorm, hardness)
			if (falloff <= 0) continue

			const idx = (y * w + x) * 4
			if (data[idx + 3]! === 0) continue

			let [L, a, b] = srgbPixelToOklab(data[idx]!, data[idx + 1]!, data[idx + 2]!)
			const rangeW = computeToneRangeWeight(L, range)
			const eff = falloff * rangeW * str

			if (mode === 'dodge') {
				L = Math.min(0.995, L + eff * 0.16 * (1.05 - L * 0.45))
			} else if (mode === 'burn') {
				L = Math.max(0.005, L - eff * 0.16 * (0.35 + L * 0.65))
			} else {
				const scale = spongeSaturate ? 1 + eff * 0.42 : Math.max(0, 1 - eff * 0.48)
				a *= scale
				b *= scale
			}

			const [nr, ng, nb] = oklabPixelToSrgb(L, a, b)
			if (nr !== data[idx] || ng !== data[idx + 1] || nb !== data[idx + 2]) {
				data[idx] = nr
				data[idx + 1] = ng
				data[idx + 2] = nb
				changed = true
			}
		}
	}

	return changed
}
