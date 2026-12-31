// Multigrid Screened-Poisson Seamless Solver & Retouch Blend Primitives
// ---------------------------------------------------------------------
// Description: Pure typed-array 2D geometric multigrid + Red-Black Gauss-Seidel/SOR
// solver for Δf = div(v) (Pérez et al.) with exact Dirichlet boundaries (mask === 0
// remains bit-identical) and Diffusion (1..7) screened-Helmholtz edge bleed control.

import type { RetouchBlendMode } from '../types'

export interface PoissonSolveOptions {
	/** 1 (tight edge transition, minimal bleed) .. 7 (maximum smooth illumination diffusion). Default 4. */
	diffusion?: number
	/** When true, preserves strongest gradient of target vs donor at each edge. Default false. */
	mixedGradients?: boolean
	/** Number of multigrid V-cycles (default 3). */
	vCycles?: number
	/** Optional blend mode applied when writing solved result over target/reference. */
	blendMode?: RetouchBlendMode
	/** Optional reference background RGBA (same dimensions as target) for Lighten/Darken on blank layers. */
	referenceBgRgba?: Uint8ClampedArray
}

function clampByte(v: number): number {
	return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v)
}

/**
 * Shared per-pixel Retouch Blend Mode operator (Photoshop parity for Jewelry & Portrait dust):
 * - `normal` / `replace`: returns donor RGB directly.
 * - `darken`: per-channel `min(ref, src)` — 1-stroke white dust/glint removal on dark velvet or metal.
 * - `lighten`: per-channel `max(ref, src)` — 1-stroke black sensor dust / dark stray hair removal on bright skin.
 */
export function blendRetouchRgb(
	refR: number,
	refG: number,
	refB: number,
	srcR: number,
	srcG: number,
	srcB: number,
	mode: RetouchBlendMode
): [number, number, number] {
	if (mode === 'darken') {
		return [Math.min(refR, srcR), Math.min(refG, srcG), Math.min(refB, srcB)]
	}
	if (mode === 'lighten') {
		return [Math.max(refR, srcR), Math.max(refG, srcG), Math.max(refB, srcB)]
	}
	return [srcR, srcG, srcB]
}

/**
 * Maps user-facing Diffusion `1..7` to the screened-Helmholtz damping coefficient `lambda`:
 * - `7`: `0.0` (pure harmonic Laplace membrane — wide smooth skin illumination adaptation)
 * - `4`: `0.008` (balanced default)
 * - `1`: `0.24` (tight ~2–3 px edge clamping preventing bezel/eyelash color bleed)
 */
export function diffusionToLambda(diffusion: number): number {
	const d = Math.max(1, Math.min(7, diffusion))
	if (d >= 6.99) return 0
	const t = (7 - d) / 6 // 0 at diff=7, 1 at diff=1
	return 0.24 * t * t * t
}

/** Red-Black Gauss-Seidel / SOR smoother for `(4 + lambda) * u - sum4(u) = rhs` on interior pixels. */
function smoothRedBlack(
	u: Float32Array,
	rhs: Float32Array,
	interior: Uint8Array,
	w: number,
	h: number,
	lambda: number,
	iterations: number,
	omega = 1.0
): void {
	const invDiag = 1 / (4 + lambda)
	for (let iter = 0; iter < iterations; iter++) {
		for (let parity = 0; parity < 2; parity++) {
			for (let y = 1; y < h - 1; y++) {
				const row = y * w
				let x = 1 + ((y + parity) & 1)
				for (; x < w - 1; x += 2) {
					const idx = row + x
					if (interior[idx] === 0) continue
					const gs = (u[idx - 1]! + u[idx + 1]! + u[idx - w]! + u[idx + w]! + rhs[idx]!) * invDiag
					u[idx] = omega === 1.0 ? gs : u[idx]! + omega * (gs - u[idx]!)
				}
			}
		}
	}
}

/** Recursive 2D geometric multigrid V-cycle for `(4 + lambda) * u - sum4(u) = rhs`. */
function multigridVCycle(
	u: Float32Array,
	rhs: Float32Array,
	interior: Uint8Array,
	w: number,
	h: number,
	lambda: number
): void {
	if (w <= 12 || h <= 12) {
		smoothRedBlack(u, rhs, interior, w, h, lambda, 28, 1.55)
		return
	}

	// Pre-smoothing
	smoothRedBlack(u, rhs, interior, w, h, lambda, 3, 1.0)

	// Coarsen grid by 2x
	const cw = Math.max(3, (w + 1) >> 1)
	const ch = Math.max(3, (h + 1) >> 1)
	const cInterior = new Uint8Array(cw * ch)
	const cRhs = new Float32Array(cw * ch)
	const cErr = new Float32Array(cw * ch)

	// Restrict residual r = rhs - A*u onto coarse interior cells (scaled by 4 for 2h grid spacing)
	const diag = 4 + lambda
	for (let cy = 1; cy < ch - 1; cy++) {
		const fy = cy * 2
		if (fy >= h - 1) continue
		for (let cx = 1; cx < cw - 1; cx++) {
			const fx = cx * 2
			if (fx >= w - 1) continue
			const fIdx = fy * w + fx
			if (interior[fIdx] === 0) continue

			// Keep coarse cell interior only when center is interior; average nearby interior residuals
			cInterior[cy * cw + cx] = 1
			let resSum = 0
			let wSum = 0
			for (let dy = -1; dy <= 1; dy++) {
				const ny = fy + dy
				if (ny <= 0 || ny >= h - 1) continue
				const wy = dy === 0 ? 2 : 1
				for (let dx = -1; dx <= 1; dx++) {
					const nx = fx + dx
					if (nx <= 0 || nx >= w - 1) continue
					const nIdx = ny * w + nx
					if (interior[nIdx] === 0) continue
					const wt = wy * (dx === 0 ? 2 : 1)
					const r =
						rhs[nIdx]! -
						(diag * u[nIdx]! - (u[nIdx - 1]! + u[nIdx + 1]! + u[nIdx - w]! + u[nIdx + w]!))
					resSum += r * wt
					wSum += wt
				}
			}
			// Multiply by 4 to account for (2h)^2 coarse stencil scaling
			cRhs[cy * cw + cx] = wSum > 0 ? (resSum / wSum) * 4 : 0
		}
	}

	// Solve coarse error equation (screened lambda scales with (2h)^2 -> 4 * lambda)
	multigridVCycle(cErr, cRhs, cInterior, cw, ch, lambda * 4)

	// Bilinear prolongation + correction on fine interior cells only (boundary stays exact!)
	for (let y = 1; y < h - 1; y++) {
		const cy0 = Math.min(ch - 2, y >> 1)
		const cy1 = Math.min(ch - 1, cy0 + 1)
		const ty = (y & 1) * 0.5
		const row = y * w
		for (let x = 1; x < w - 1; x++) {
			const idx = row + x
			if (interior[idx] === 0) continue
			const cx0 = Math.min(cw - 2, x >> 1)
			const cx1 = Math.min(cw - 1, cx0 + 1)
			const tx = (x & 1) * 0.5
			const e00 = cErr[cy0 * cw + cx0]!
			const e10 = cErr[cy0 * cw + cx1]!
			const e01 = cErr[cy1 * cw + cx0]!
			const e11 = cErr[cy1 * cw + cx1]!
			const corr = (e00 * (1 - tx) + e10 * tx) * (1 - ty) + (e01 * (1 - tx) + e11 * tx) * ty
			u[idx] = u[idx]! + corr
		}
	}

	// Post-smoothing
	smoothRedBlack(u, rhs, interior, w, h, lambda, 3, 1.0)
}

/** Robust median of a small numeric array (used for edge-bleed-resistant boundary illumination anchor). */
function computeMedian(vals: number[]): number {
	if (vals.length === 0) return 0
	vals.sort((a, b) => a - b)
	const mid = vals.length >> 1
	return vals.length % 2 === 1 ? vals[mid]! : (vals[mid - 1]! + vals[mid]!) * 0.5
}

/**
 * Solves seamless Poisson blending of `donorRgba` into `targetRgba` inside `mask > 0`
 * on a `(w × h)` ROI patch.
 *
 * Guarantees:
 * - Every pixel where `mask[i] === 0` remains **bit-identical** to `targetRgba`.
 * - Feathered mask values (`1..254`) smoothly cross-fade solved RGB with `targetRgba`
 *   (or write anti-aliased RGBA when `targetRgba` alpha is 0 on a blank retouch layer).
 */
export function solvePoissonPatch(
	targetRgba: Uint8ClampedArray,
	donorRgba: Uint8ClampedArray,
	mask: Uint8Array,
	w: number,
	h: number,
	opts: PoissonSolveOptions = {}
): Uint8ClampedArray {
	const out = new Uint8ClampedArray(targetRgba)
	if (w < 3 || h < 3) return out

	const diffusion = opts.diffusion ?? 4
	const mixedGradients = opts.mixedGradients ?? false
	const vCycles = opts.vCycles ?? 3
	const blendMode = opts.blendMode ?? 'normal'
	const refBg = opts.referenceBgRgba ?? targetRgba
	const lambda = diffusionToLambda(diffusion)

	// Pad by 1 pixel on every border so masks touching the ROI edge still have valid Dirichlet neighbors
	const pw = w + 2
	const ph = h + 2
	const pLen = pw * ph
	const interior = new Uint8Array(pLen)

	let interiorCount = 0
	for (let y = 0; y < h; y++) {
		const mRow = y * w
		const pRow = (y + 1) * pw + 1
		for (let x = 0; x < w; x++) {
			if (mask[mRow + x]! > 0) {
				interior[pRow + x] = 1
				interiorCount++
			}
		}
	}
	if (interiorCount === 0) return out

	// Collect boundary perimeter pixels (exterior pixels 4-adjacent to interior)
	const boundaryIdx: number[] = []
	for (let py = 1; py < ph - 1; py++) {
		for (let px = 1; px < pw - 1; px++) {
			const pIdx = py * pw + px
			if (interior[pIdx] !== 0) continue
			if (interior[pIdx - 1] || interior[pIdx + 1] || interior[pIdx - pw] || interior[pIdx + pw]) {
				boundaryIdx.push(pIdx)
			}
		}
	}

	// Map padded coord -> clamped source/target pixel index
	const sampleClamped = (buf: Uint8ClampedArray, px: number, py: number, c: number): number => {
		const x = Math.max(0, Math.min(w - 1, px - 1))
		const y = Math.max(0, Math.min(h - 1, py - 1))
		return buf[(y * w + x) * 4 + c]!
	}

	// Solve each RGB channel independently in float32
	const solved = [
		new Float32Array(w * h),
		new Float32Array(w * h),
		new Float32Array(w * h)
	] as const

	const u = new Float32Array(pLen)
	const rhs = new Float32Array(pLen)

	for (let c = 0; c < 3; c++) {
		u.fill(0)
		rhs.fill(0)

		if (!mixedGradients) {
			// Difference formulation: u = f - g, Δu = 0 (or screened (Δ - λ)u = -λ*uAnchor)
			const bShifts: number[] = []
			for (let py = 0; py < ph; py++) {
				const pRow = py * pw
				for (let px = 0; px < pw; px++) {
					const pIdx = pRow + px
					if (interior[pIdx] === 0) {
						const tVal = sampleClamped(refBg, px, py, c)
						const gVal = sampleClamped(donorRgba, px, py, c)
						u[pIdx] = tVal - gVal
					}
				}
			}

			for (const bIdx of boundaryIdx) {
				bShifts.push(u[bIdx]!)
			}
			// Fallback if mask covers the entire image with no interior boundary pixels
			if (bShifts.length === 0) {
				for (let px = 0; px < pw; px++) {
					bShifts.push(u[px]!, u[(ph - 1) * pw + px]!)
				}
			}
			const uAnchor = computeMedian(bShifts)

			// Warm-start interior with uAnchor for instant coarse convergence
			for (let i = 0; i < pLen; i++) {
				if (interior[i] !== 0) {
					u[i] = uAnchor
					rhs[i] = lambda * uAnchor
				}
			}

			if (pw <= 48 && ph <= 48) {
				smoothRedBlack(u, rhs, interior, pw, ph, lambda, 42, 1.72)
			} else {
				for (let cyc = 0; cyc < vCycles; cyc++) {
					multigridVCycle(u, rhs, interior, pw, ph, lambda)
				}
				smoothRedBlack(u, rhs, interior, pw, ph, lambda, 4, 1.0)
			}

			const chOut = solved[c]!
			for (let y = 0; y < h; y++) {
				const pRow = (y + 1) * pw + 1
				const oRow = y * w
				for (let x = 0; x < w; x++) {
					const oIdx = oRow + x
					const gVal = donorRgba[oIdx * 4 + c]!
					chOut[oIdx] = gVal + u[pRow + x]!
				}
			}
		} else {
			// Mixed-gradients formulation: Δf = div(v_mixed)
			for (let py = 0; py < ph; py++) {
				const pRow = py * pw
				for (let px = 0; px < pw; px++) {
					const pIdx = pRow + px
					u[pIdx] = sampleClamped(refBg, px, py, c)
				}
			}

			for (let py = 1; py < ph - 1; py++) {
				for (let px = 1; px < pw - 1; px++) {
					const pIdx = py * pw + px
					if (interior[pIdx] === 0) continue
					const tc = sampleClamped(refBg, px, py, c)
					const gc = sampleClamped(donorRgba, px, py, c)
					let div = 0
					const neighbors: ReadonlyArray<[number, number]> = [
						[px - 1, py],
						[px + 1, py],
						[px, py - 1],
						[px, py + 1]
					]
					for (const [nx, ny] of neighbors) {
						const dt = tc - sampleClamped(refBg, nx, ny, c)
						const dg = gc - sampleClamped(donorRgba, nx, ny, c)
						div += Math.abs(dt) > Math.abs(dg) ? dt : dg
					}
					rhs[pIdx] = div + lambda * gc
				}
			}

			if (pw <= 48 && ph <= 48) {
				smoothRedBlack(u, rhs, interior, pw, ph, lambda, 48, 1.72)
			} else {
				for (let cyc = 0; cyc < vCycles; cyc++) {
					multigridVCycle(u, rhs, interior, pw, ph, lambda)
				}
				smoothRedBlack(u, rhs, interior, pw, ph, lambda, 4, 1.0)
			}

			const chOut = solved[c]!
			for (let y = 0; y < h; y++) {
				const pRow = (y + 1) * pw + 1
				const oRow = y * w
				for (let x = 0; x < w; x++) {
					chOut[oRow + x] = u[pRow + x]!
				}
			}
		}
	}

	// Write masked pixels back cleanly while keeping mask === 0 bit-identical
	for (let i = 0; i < w * h; i++) {
		const mByte = mask[i]!
		if (mByte === 0) continue
		const wMask = blendMode === 'replace' ? 1 : mByte / 255
		const p = i * 4
		const [br, bg, bb] = blendRetouchRgb(
			refBg[p]!,
			refBg[p + 1]!,
			refBg[p + 2]!,
			clampByte(solved[0]![i]!),
			clampByte(solved[1]![i]!),
			clampByte(solved[2]![i]!),
			blendMode
		)

		const dstA = targetRgba[p + 3]! / 255
		if (dstA < 0.01) {
			// Non-destructive blank layer: for Darken/Lighten, skip writing if untouched vs refBg
			if (blendMode === 'darken' || blendMode === 'lighten') {
				const diff =
					Math.abs(br - refBg[p]!) + Math.abs(bg - refBg[p + 1]!) + Math.abs(bb - refBg[p + 2]!)
				if (diff < 2) continue
			}
			const donorA = donorRgba[p + 3]! / 255
			const srcA = (donorA > 0 ? donorA : 1) * wMask
			out[p] = br
			out[p + 1] = bg
			out[p + 2] = bb
			out[p + 3] = clampByte(srcA * 255)
		} else {
			out[p] = clampByte(targetRgba[p]! * (1 - wMask) + br * wMask)
			out[p + 1] = clampByte(targetRgba[p + 1]! * (1 - wMask) + bg * wMask)
			out[p + 2] = clampByte(targetRgba[p + 2]! * (1 - wMask) + bb * wMask)
			// Keep original alpha when retouching opaque/semi-opaque raster pixels
			out[p + 3] = targetRgba[p + 3]!
		}
	}

	return out
}
