// Local $0 Photographic Retouching Engine (Spot Heal, Poisson Healing Brush, Clone Stamp, Dodge/Burn)
// ---------------------------------------------------------------------------------------------------
// Description: Zero-allocation dirty-rect typed-array retouch brushes for Shoot & Compose workflows.
// Supports non-destructive multi-layer sampling (Current / Below / All), affine Clone Source transforms
// (rotate, scale, flip H/V), Jewelry micro-dust blend modes (Normal / Replace / Lighten / Darken),
// Screened-Poisson Healing Brush with Diffusion (1..7), and OKLab Protect Tones Dodge/Burn.

import { blendRetouchRgb, solvePoissonPatch } from './inpaint/poissonSolver'
import { oklabPixelToSrgb, srgbPixelToOklab } from './oklabPalette'
import type { RgbaBuffer } from './pixelPipeline'
import type { CloneSourceTransform, RetouchBlendMode, ToneBrushMode, ToneRange } from './types'

export interface RetouchDirtyRect {
	x: number
	y: number
	w: number
	h: number
}

export interface RetouchDabResult {
	changed: boolean
	dirtyRect: RetouchDirtyRect | null
}

export const DEFAULT_CLONE_TRANSFORM: CloneSourceTransform = {
	rotationDeg: 0,
	scale: 1,
	flipX: false,
	flipY: false,
	showOverlay: true,
	overlayOpacity: 0.45
}

export function mergeDirtyRect(
	a: RetouchDirtyRect | null,
	b: RetouchDirtyRect | null
): RetouchDirtyRect | null {
	if (!a) return b
	if (!b) return a
	const x0 = Math.min(a.x, b.x)
	const y0 = Math.min(a.y, b.y)
	const x1 = Math.max(a.x + a.w, b.x + b.w)
	const y1 = Math.max(a.y + a.h, b.y + b.h)
	return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

function clampByte(v: number): number {
	return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v)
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
 * Inverse-maps a destination pixel `(dstX, dstY)` around `(dstCx, dstCy)` to the corresponding
 * sub-pixel coordinate `(srcX, srcY)` in the source buffer given a `CloneSourceTransform`.
 * Matches Canvas2D `translate(dstC) -> rotate(deg) -> scale(±s) -> translate(-srcC)` 1:1.
 */
export function mapCloneDestToSource(
	dstX: number,
	dstY: number,
	dstCx: number,
	dstCy: number,
	srcCx: number,
	srcCy: number,
	transform?: Partial<CloneSourceTransform>
): { sx: number; sy: number } {
	const dx = dstX - dstCx
	const dy = dstY - dstCy
	const rotDeg = transform?.rotationDeg ?? 0
	const scale = Math.max(0.1, Math.min(8, transform?.scale ?? 1))
	const flipX = Boolean(transform?.flipX)
	const flipY = Boolean(transform?.flipY)

	if (rotDeg === 0 && scale === 1 && !flipX && !flipY) {
		return { sx: srcCx + dx, sy: srcCy + dy }
	}

	const rad = (rotDeg * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const ux = (dx * cos + dy * sin) / scale
	const uy = (-dx * sin + dy * cos) / scale
	return {
		sx: srcCx + (flipX ? -ux : ux),
		sy: srcCy + (flipY ? -uy : uy)
	}
}

/** Bilinear RGBA sample with fast nearest path when coordinates are integer-aligned. */
export function sampleBilinearRgba(
	buf: RgbaBuffer,
	sx: number,
	sy: number
): [number, number, number, number] | null {
	const { width: w, height: h, data } = buf
	if (sx < -0.5 || sy < -0.5 || sx > w - 0.5 || sy > h - 0.5) return null
	const csx = Math.max(0, Math.min(w - 1, sx))
	const csy = Math.max(0, Math.min(h - 1, sy))
	const x0 = Math.floor(csx)
	const y0 = Math.floor(csy)
	const fx = csx - x0
	const fy = csy - y0
	if (fx < 1e-4 && fy < 1e-4) {
		const idx = (y0 * w + x0) * 4
		return [data[idx]!, data[idx + 1]!, data[idx + 2]!, data[idx + 3]!]
	}
	const x1 = Math.min(w - 1, x0 + 1)
	const y1 = Math.min(h - 1, y0 + 1)
	const i00 = (y0 * w + x0) * 4
	const i10 = (y0 * w + x1) * 4
	const i01 = (y1 * w + x0) * 4
	const i11 = (y1 * w + x1) * 4
	const w00 = (1 - fx) * (1 - fy)
	const w10 = fx * (1 - fy)
	const w01 = (1 - fx) * fy
	const w11 = fx * fy
	return [
		data[i00]! * w00 + data[i10]! * w10 + data[i01]! * w01 + data[i11]! * w11,
		data[i00 + 1]! * w00 + data[i10 + 1]! * w10 + data[i01 + 1]! * w01 + data[i11 + 1]! * w11,
		data[i00 + 2]! * w00 + data[i10 + 2]! * w10 + data[i01 + 2]! * w01 + data[i11 + 2]! * w11,
		data[i00 + 3]! * w00 + data[i10 + 3]! * w10 + data[i01 + 3]! * w01 + data[i11 + 3]! * w11
	]
}

export interface SpotHealDabOptions {
	hardness?: number
	opacity?: number
	blendMode?: RetouchBlendMode
	/** Optional composite source (`Current & Below` or `All Layers`) for non-destructive blank-layer healing. */
	sourceSnapshot?: RgbaBuffer
}

/**
 * Local-buffer dirty-rect Spot Heal dab (zero full-frame copy!).
 * Searches 16 candidate donor patches on concentric rings around `(cx, cy)` and seamlessly transfers
 * donor high-frequency detail into the target boundary harmonic illumination field.
 */
export function applySpotHealDabRect(
	buf: RgbaBuffer,
	cx: number,
	cy: number,
	radiusPx: number,
	opts: SpotHealDabOptions = {}
): RetouchDabResult {
	const { width: w, height: h, data } = buf
	const srcBuf = opts.sourceSnapshot ?? buf
	const sData = srcBuf.data
	const sw = srcBuf.width
	const sh = srcBuf.height
	const hardness = opts.hardness ?? 0.45
	const op = clamp01(opts.opacity ?? 1)
	const blendMode = opts.blendMode ?? 'normal'
	if (op <= 0) return { changed: false, dirtyRect: null }

	const r = Math.max(2, Math.min(512, Math.round(radiusPx)))
	const x0 = Math.max(0, Math.floor(cx - r))
	const x1 = Math.min(w - 1, Math.ceil(cx + r))
	const y0 = Math.max(0, Math.floor(cy - r))
	const y1 = Math.min(h - 1, Math.ceil(cy + r))
	if (x1 <= x0 || y1 <= y0) return { changed: false, dirtyRect: null }

	// Collect clean perimeter ring samples at radius `[r..r+2]` around `(cx, cy)` from source buffer.
	const ringPts: Array<{ dx: number; dy: number; r: number; g: number; b: number; a: number }> = []
	const collectRing = (minAlpha: number) => {
		ringPts.length = 0
		const ringSteps = 20
		for (let k = 0; k < ringSteps; k++) {
			const ang = (k / ringSteps) * Math.PI * 2
			const dx = Math.round(Math.cos(ang) * (r + 1.5))
			const dy = Math.round(Math.sin(ang) * (r + 1.5))
			const sx = Math.round(cx) + dx
			const sy = Math.round(cy) + dy
			if (sx < 0 || sy < 0 || sx >= sw || sy >= sh) continue
			const idx = (sy * sw + sx) * 4
			if (sData[idx + 3]! < minAlpha) continue
			ringPts.push({
				dx,
				dy,
				r: sData[idx]!,
				g: sData[idx + 1]!,
				b: sData[idx + 2]!,
				a: sData[idx + 3]!
			})
		}
	}
	collectRing(200)
	const donorMinAlpha = ringPts.length >= 4 ? 180 : 64
	if (ringPts.length < 4) collectRing(64)
	if (ringPts.length < 4) return { changed: false, dirtyRect: null }

	// Search candidate donor offsets at 1.9x and 2.75x radius across 8 directions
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
			if (dcx - r < 0 || dcy - r < 0 || dcx + r >= sw || dcy + r >= sh) continue

			let ssd = 0
			let valid = 0
			for (const pt of ringPts) {
				const px = dcx + pt.dx
				const py = dcy + pt.dy
				if (px < 0 || py < 0 || px >= sw || py >= sh) continue
				const pIdx = (py * sw + px) * 4
				if (sData[pIdx + 3]! < donorMinAlpha) continue
				const dr = sData[pIdx]! - pt.r
				const dg = sData[pIdx + 1]! - pt.g
				const db = sData[pIdx + 2]! - pt.b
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

	let donMeanR = tgtMeanR
	let donMeanG = tgtMeanG
	let donMeanB = tgtMeanB
	const hasDonorOff = Number.isFinite(bestCost) && (bestOffX !== 0 || bestOffY !== 0)
	if (hasDonorOff) {
		let sr = 0
		let sg = 0
		let sb = 0
		let cnt = 0
		for (const pt of ringPts) {
			const px = Math.round(cx) + bestOffX + pt.dx
			const py = Math.round(cy) + bestOffY + pt.dy
			if (px < 0 || py < 0 || px >= sw || py >= sh) continue
			const pIdx = (py * sw + px) * 4
			if (sData[pIdx + 3]! < donorMinAlpha) continue
			sr += sData[pIdx]!
			sg += sData[pIdx + 1]!
			sb += sData[pIdx + 2]!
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

	// Copy ONLY the local `(pw × ph)` destination + donor patches (KB instead of 100 MB!)
	const pw = x1 - x0 + 1
	const ph = y1 - y0 + 1
	const localDst = new Uint8ClampedArray(pw * ph * 4)
	const localDonor = new Uint8ClampedArray(pw * ph * 4)
	const localRef = new Uint8ClampedArray(pw * ph * 4)
	for (let ly = 0; ly < ph; ly++) {
		const y = y0 + ly
		const dstRow = (y * w + x0) * 4
		const locRow = ly * pw * 4
		localDst.set(data.subarray(dstRow, dstRow + pw * 4), locRow)
		for (let lx = 0; lx < pw; lx++) {
			const x = x0 + lx
			const lIdx = locRow + lx * 4
			if (x < sw && y < sh) {
				const rIdx = (y * sw + x) * 4
				localRef[lIdx] = sData[rIdx]!
				localRef[lIdx + 1] = sData[rIdx + 1]!
				localRef[lIdx + 2] = sData[rIdx + 2]!
				localRef[lIdx + 3] = sData[rIdx + 3]!
			}
			const sx = Math.max(0, Math.min(sw - 1, x + bestOffX))
			const sy = Math.max(0, Math.min(sh - 1, y + bestOffY))
			const sIdx = (sy * sw + sx) * 4
			localDonor[lIdx] = sData[sIdx]!
			localDonor[lIdx + 1] = sData[sIdx + 1]!
			localDonor[lIdx + 2] = sData[sIdx + 2]!
			localDonor[lIdx + 3] = sData[sIdx + 3]!
		}
	}

	const isMultiLayer = srcBuf !== buf
	let changed = false

	for (let ly = 0; ly < ph; ly++) {
		const y = y0 + ly
		for (let lx = 0; lx < pw; lx++) {
			const x = x0 + lx
			const distNorm = Math.hypot(x - cx, y - cy) / r
			const rawMask = smoothFalloff(distNorm, hardness) * op
			if (rawMask <= 0) continue

			const lIdx = (ly * pw + lx) * 4
			const dIdx = (y * w + x) * 4
			const dstAlpha = localDst[lIdx + 3]!
			const refAlpha = localRef[lIdx + 3]!
			if (!isMultiLayer && dstAlpha < 32) continue
			if (isMultiLayer && refAlpha < 32 && dstAlpha < 32) continue

			const effAlpha = isMultiLayer ? Math.max(dstAlpha, refAlpha) : dstAlpha
			const wMask =
				blendMode === 'replace' ? op : effAlpha >= 240 ? rawMask : rawMask * (effAlpha / 255)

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

			let healR: number
			let healG: number
			let healB: number
			if (hasDonorOff && localDonor[lIdx + 3]! >= donorMinAlpha) {
				healR = localDonor[lIdx]! - donMeanR + localBaseR * 0.65 + (donMeanR + shiftR) * 0.35
				healG = localDonor[lIdx + 1]! - donMeanG + localBaseG * 0.65 + (donMeanG + shiftG) * 0.35
				healB = localDonor[lIdx + 2]! - donMeanB + localBaseB * 0.65 + (donMeanB + shiftB) * 0.35
			} else {
				healR = localBaseR
				healG = localBaseG
				healB = localBaseB
			}

			const [br, bg, bb] = blendRetouchRgb(
				localRef[lIdx]!,
				localRef[lIdx + 1]!,
				localRef[lIdx + 2]!,
				clampByte(healR),
				clampByte(healG),
				clampByte(healB),
				blendMode
			)

			if (dstAlpha < 3 && isMultiLayer) {
				if (blendMode === 'darken' || blendMode === 'lighten') {
					const diff =
						Math.abs(br - localRef[lIdx]!) +
						Math.abs(bg - localRef[lIdx + 1]!) +
						Math.abs(bb - localRef[lIdx + 2]!)
					if (diff < 2) continue
				}
				const na = clampByte(wMask * 255)
				if (na > 0) {
					data[dIdx] = br
					data[dIdx + 1] = bg
					data[dIdx + 2] = bb
					data[dIdx + 3] = na
					changed = true
				}
			} else {
				const nr = clampByte(localDst[lIdx]! * (1 - wMask) + br * wMask)
				const ng = clampByte(localDst[lIdx + 1]! * (1 - wMask) + bg * wMask)
				const nb = clampByte(localDst[lIdx + 2]! * (1 - wMask) + bb * wMask)
				if (nr !== data[dIdx] || ng !== data[dIdx + 1] || nb !== data[dIdx + 2]) {
					data[dIdx] = nr
					data[dIdx + 1] = ng
					data[dIdx + 2] = nb
					changed = true
				}
			}
		}
	}

	return {
		changed,
		dirtyRect: changed ? { x: x0, y: y0, w: pw, h: ph } : null
	}
}

/** Legacy boolean-returning wrapper around `applySpotHealDabRect` (zero full-frame allocation). */
export function applySpotHealDab(
	buf: RgbaBuffer,
	cx: number,
	cy: number,
	radiusPx: number,
	hardness = 0.45
): boolean {
	return applySpotHealDabRect(buf, cx, cy, radiusPx, { hardness }).changed
}

export interface HealingBrushDabOptions {
	hardness?: number
	opacity?: number
	diffusion?: number
	blendMode?: RetouchBlendMode
	transform?: Partial<CloneSourceTransform>
	/** Reference composite under/including the active layer for blank-layer non-destructive healing. */
	referenceBg?: RgbaBuffer
}

/**
 * Classic Photoshop-class Healing Brush (`Alt+Click` source -> seamless Poisson texture transfer).
 * Uses `solvePoissonPatch` with Screened-Poisson `diffusion (1..7)`, bilinear affine `CloneSourceTransform`,
 * and Jewelry/Portrait `blendMode (normal | replace | lighten | darken)`.
 */
export function applyHealingBrushDab(
	dstBuf: RgbaBuffer,
	sourceSnapshot: RgbaBuffer,
	dstCx: number,
	dstCy: number,
	srcCx: number,
	srcCy: number,
	radiusPx: number,
	opts: HealingBrushDabOptions = {}
): RetouchDabResult {
	const { width: w, height: h, data } = dstBuf
	const r = Math.max(2, Math.min(512, radiusPx))
	const op = clamp01(opts.opacity ?? 1)
	if (op <= 0) return { changed: false, dirtyRect: null }

	const hardness = opts.hardness ?? 0.45
	const diffusion = opts.diffusion ?? 4
	const blendMode = opts.blendMode ?? 'normal'
	const refBuf = opts.referenceBg ?? dstBuf

	// Pad ROI by 2px so Poisson solver has clean untouched boundary pixels around the circular dab
	const pad = 2
	const x0 = Math.max(0, Math.floor(dstCx - r) - pad)
	const x1 = Math.min(w - 1, Math.ceil(dstCx + r) + pad)
	const y0 = Math.max(0, Math.floor(dstCy - r) - pad)
	const y1 = Math.min(h - 1, Math.ceil(dstCy + r) + pad)
	const pw = x1 - x0 + 1
	const ph = y1 - y0 + 1
	if (pw < 3 || ph < 3) return { changed: false, dirtyRect: null }

	const targetPatch = new Uint8ClampedArray(pw * ph * 4)
	const refPatch = new Uint8ClampedArray(pw * ph * 4)
	const donorPatch = new Uint8ClampedArray(pw * ph * 4)
	const mask = new Uint8Array(pw * ph)
	let validInterior = 0

	for (let ly = 0; ly < ph; ly++) {
		const y = y0 + ly
		const dstRow = (y * w + x0) * 4
		const pRow = ly * pw * 4
		targetPatch.set(data.subarray(dstRow, dstRow + pw * 4), pRow)

		for (let lx = 0; lx < pw; lx++) {
			const x = x0 + lx
			const pIdx = pRow + lx * 4

			// Reference background (falls back to target if out of bounds)
			if (x < refBuf.width && y < refBuf.height) {
				const rIdx = (y * refBuf.width + x) * 4
				refPatch[pIdx] = refBuf.data[rIdx]!
				refPatch[pIdx + 1] = refBuf.data[rIdx + 1]!
				refPatch[pIdx + 2] = refBuf.data[rIdx + 2]!
				refPatch[pIdx + 3] = refBuf.data[rIdx + 3]!
			} else {
				refPatch[pIdx] = targetPatch[pIdx]!
				refPatch[pIdx + 1] = targetPatch[pIdx + 1]!
				refPatch[pIdx + 2] = targetPatch[pIdx + 2]!
				refPatch[pIdx + 3] = targetPatch[pIdx + 3]!
			}

			// Bilinear-sampled affine-transformed donor pixel
			const { sx, sy } = mapCloneDestToSource(x, y, dstCx, dstCy, srcCx, srcCy, opts.transform)
			const sampled = sampleBilinearRgba(sourceSnapshot, sx, sy)
			if (sampled && sampled[3] > 8) {
				donorPatch[pIdx] = clampByte(sampled[0])
				donorPatch[pIdx + 1] = clampByte(sampled[1])
				donorPatch[pIdx + 2] = clampByte(sampled[2])
				donorPatch[pIdx + 3] = clampByte(sampled[3])
			} else {
				donorPatch[pIdx] = refPatch[pIdx]!
				donorPatch[pIdx + 1] = refPatch[pIdx + 1]!
				donorPatch[pIdx + 2] = refPatch[pIdx + 2]!
				donorPatch[pIdx + 3] = 0
			}

			const distNorm = Math.hypot(x - dstCx, y - dstCy) / r
			const wMask = smoothFalloff(distNorm, hardness) * op
			if (wMask > 0 && sampled && sampled[3] > 8) {
				const mByte = Math.max(1, Math.min(255, Math.round(wMask * 255)))
				mask[ly * pw + lx] = mByte
				validInterior++
			}
		}
	}

	if (validInterior === 0) return { changed: false, dirtyRect: null }

	const solved = solvePoissonPatch(targetPatch, donorPatch, mask, pw, ph, {
		diffusion,
		blendMode,
		referenceBgRgba: refPatch,
		vCycles: pw > 96 || ph > 96 ? 3 : 2
	})

	let changed = false
	for (let ly = 0; ly < ph; ly++) {
		const y = y0 + ly
		for (let lx = 0; lx < pw; lx++) {
			if (mask[ly * pw + lx] === 0) continue
			const x = x0 + lx
			const pIdx = (ly * pw + lx) * 4
			const dIdx = (y * w + x) * 4
			const nr = solved[pIdx]!
			const ng = solved[pIdx + 1]!
			const nb = solved[pIdx + 2]!
			const na = solved[pIdx + 3]!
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

	return {
		changed,
		dirtyRect: changed ? { x: x0, y: y0, w: pw, h: ph } : null
	}
}

export interface CloneStampDabOptions {
	hardness?: number
	opacity?: number
	blendMode?: RetouchBlendMode
	transform?: Partial<CloneSourceTransform>
	/** Reference composite under/including active layer so Darken/Lighten work on blank layers too. */
	referenceBg?: RgbaBuffer
}

/**
 * Stamps a Clone Brush dab with bilinear affine source transform (`Rotate`, `Scale`, `Flip H/V`),
 * Jewelry dust blend modes (`Normal | Replace | Lighten | Darken`), and dirty-rect tracking.
 */
export function applyCloneStampDabRect(
	dstBuf: RgbaBuffer,
	sourceSnapshot: RgbaBuffer,
	dstCx: number,
	dstCy: number,
	srcCx: number,
	srcCy: number,
	radiusPx: number,
	opts: CloneStampDabOptions = {}
): RetouchDabResult {
	const { width: w, height: h, data } = dstBuf
	const r = Math.max(1, Math.min(512, radiusPx))
	const op = clamp01(opts.opacity ?? 1)
	if (op <= 0) return { changed: false, dirtyRect: null }

	const hardness = opts.hardness ?? 0.65
	const blendMode = opts.blendMode ?? 'normal'
	const refBuf = opts.referenceBg ?? dstBuf

	const x0 = Math.max(0, Math.floor(dstCx - r))
	const x1 = Math.min(w - 1, Math.ceil(dstCx + r))
	const y0 = Math.max(0, Math.floor(dstCy - r))
	const y1 = Math.min(h - 1, Math.ceil(dstCy + r))
	if (x1 < x0 || y1 < y0) return { changed: false, dirtyRect: null }

	let changed = false

	for (let y = y0; y <= y1; y++) {
		for (let x = x0; x <= x1; x++) {
			const distNorm = Math.hypot(x - dstCx, y - dstCy) / r
			const rawFalloff = smoothFalloff(distNorm, hardness)
			if (rawFalloff <= 0) continue
			const wMask = (blendMode === 'replace' ? 1 : rawFalloff) * op

			const { sx, sy } = mapCloneDestToSource(x, y, dstCx, dstCy, srcCx, srcCy, opts.transform)
			const sampled = sampleBilinearRgba(sourceSnapshot, sx, sy)
			if (!sampled) continue

			const srcA = (sampled[3] / 255) * wMask
			if (srcA <= 0) continue

			const dIdx = (y * w + x) * 4
			const dstA = data[dIdx + 3]! / 255

			let refR = data[dIdx]!
			let refG = data[dIdx + 1]!
			let refB = data[dIdx + 2]!
			if (dstA < 0.01 && x < refBuf.width && y < refBuf.height) {
				const rIdx = (y * refBuf.width + x) * 4
				refR = refBuf.data[rIdx]!
				refG = refBuf.data[rIdx + 1]!
				refB = refBuf.data[rIdx + 2]!
			}

			const [br, bg, bb] = blendRetouchRgb(
				refR,
				refG,
				refB,
				sampled[0],
				sampled[1],
				sampled[2],
				blendMode
			)

			// On blank non-destructive layer with Lighten/Darken, skip clean pixels that didn't change
			if (dstA < 0.01 && (blendMode === 'darken' || blendMode === 'lighten')) {
				const diff = Math.abs(br - refR) + Math.abs(bg - refG) + Math.abs(bb - refB)
				if (diff < 2) continue
			}

			const outA = srcA + dstA * (1 - srcA)
			const nr = outA > 1e-4 ? clampByte((br * srcA + data[dIdx]! * dstA * (1 - srcA)) / outA) : 0
			const ng =
				outA > 1e-4 ? clampByte((bg * srcA + data[dIdx + 1]! * dstA * (1 - srcA)) / outA) : 0
			const nb =
				outA > 1e-4 ? clampByte((bb * srcA + data[dIdx + 2]! * dstA * (1 - srcA)) / outA) : 0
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

	return {
		changed,
		dirtyRect: changed ? { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } : null
	}
}

/** Legacy boolean-returning Clone Stamp wrapper. */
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
	return applyCloneStampDabRect(dstBuf, sourceSnapshot, dstCx, dstCy, srcCx, srcCy, radiusPx, {
		hardness,
		opacity
	}).changed
}

function computeToneRangeWeight(L: number, range: ToneRange): number {
	if (range === 'shadows') return Math.max(0.08, 1 - Math.min(1, L / 0.62))
	if (range === 'highlights') return Math.max(0.08, Math.min(1, Math.max(0, (L - 0.35) / 0.65)))
	// midtones bell curve
	return Math.max(0.12, 4 * L * (1 - L))
}

/**
 * Applies a perceptual OKLab Dodge (lighten), Burn (darken), or Sponge (desaturate / vibrance)
 * brush dab selectively weighted by `shadows | midtones | highlights`, with optional `protectTones`
 * gamut-aware chroma preservation and dirty-rect output.
 */
export function applyToneBrushDabRect(
	buf: RgbaBuffer,
	cx: number,
	cy: number,
	radiusPx: number,
	mode: ToneBrushMode,
	range: ToneRange = 'midtones',
	strength = 0.25,
	hardness = 0.25,
	spongeSaturate = false,
	protectTones = true
): RetouchDabResult {
	const { width: w, height: h, data } = buf
	const r = Math.max(1, Math.min(512, radiusPx))
	const str = clamp01(strength)
	if (str <= 0) return { changed: false, dirtyRect: null }

	const x0 = Math.max(0, Math.floor(cx - r))
	const x1 = Math.min(w - 1, Math.ceil(cx + r))
	const y0 = Math.max(0, Math.floor(cy - r))
	const y1 = Math.min(h - 1, Math.ceil(cy + r))
	if (x1 < x0 || y1 < y0) return { changed: false, dirtyRect: null }

	let changed = false

	for (let y = y0; y <= y1; y++) {
		for (let x = x0; x <= x1; x++) {
			const distNorm = Math.hypot(x - cx, y - cy) / r
			const falloff = smoothFalloff(distNorm, hardness)
			if (falloff <= 0) continue

			const idx = (y * w + x) * 4
			if (data[idx + 3]! === 0) continue

			let [L, a, b] = srgbPixelToOklab(data[idx]!, data[idx + 1]!, data[idx + 2]!)
			const prevL = L
			const rangeW = computeToneRangeWeight(L, range)
			const eff = falloff * rangeW * str

			if (mode === 'dodge') {
				L = Math.min(0.995, L + eff * 0.16 * (1.05 - L * 0.45))
				if (protectTones) {
					// Preserve hue angle and taper chroma smoothly near highlight shoulder so skin never clips neon
					const shoulder = Math.min(1, (1 - L) / Math.max(0.06, 1 - prevL))
					a *= shoulder
					b *= shoulder
				}
			} else if (mode === 'burn') {
				L = Math.max(0.005, L - eff * 0.16 * (0.35 + L * 0.65))
				if (protectTones) {
					// Scale chroma proportionally with darkened L so shadows don't turn oversaturated/muddy
					const ratio = Math.max(0.65, Math.min(1, L / Math.max(0.04, prevL)))
					a *= ratio
					b *= ratio
				}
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

	return {
		changed,
		dirtyRect: changed ? { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } : null
	}
}

/** Legacy boolean-returning Tone Brush wrapper. */
export function applyToneBrushDab(
	buf: RgbaBuffer,
	cx: number,
	cy: number,
	radiusPx: number,
	mode: ToneBrushMode,
	range: ToneRange = 'midtones',
	strength = 0.25,
	hardness = 0.25,
	spongeSaturate = false,
	protectTones = true
): boolean {
	return applyToneBrushDabRect(
		buf,
		cx,
		cy,
		radiusPx,
		mode,
		range,
		strength,
		hardness,
		spongeSaturate,
		protectTones
	).changed
}
