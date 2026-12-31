// Structure-Guided Multi-Scale PatchMatch + Multigrid Poisson Inpainter
// ---------------------------------------------------------------------
// Description: Pure TypeScript 0-MB local $0 inpainting engine (Barnes et al. + Criminisi
// Sobel structure guidance + Gaussian pyramid + Multigrid Screened-Poisson seamless finish).
// Operates on a tight ROI around the mask so 24-45 MP photos stay fast and low-memory.
// Guarantees untouched pixels (mask === 0) remain 100% bit-identical.

import type { RetouchBlendMode } from '../types'
import { solvePoissonPatch } from './poissonSolver'

export interface PatchMatchOptions {
	/** 1 (crisp edge clamping) .. 7 (wide smooth illumination adaptation). Default 4. */
	diffusion?: number
	/** Structure gradient guidance weight (0..2, default 0.65). Higher preserves straight lines & bezels. */
	structureWeight?: number
	/** Quality preset: 'fast' (Spot Heal strokes) vs 'high' (Remove Brush / Content-Aware Fill). */
	quality?: 'fast' | 'high'
	/** Patch half-radius (default 3 => 7×7 patches). */
	patchRadius?: number
	/** Optional blend mode applied during final composite (Normal / Replace / Lighten / Darken). */
	blendMode?: RetouchBlendMode
	/** Optional reference composite RGBA matching `sourceRgba` size (for blank-layer non-destructive fills). */
	referenceBgRgba?: Uint8ClampedArray
	/** Optional separate target buffer to write into (when filling a blank layer from composite `sourceRgba`). */
	targetRgba?: Uint8ClampedArray
	/** Deterministic PRNG seed (default 1337). */
	seed?: number
	/** Optional progress callback (0..1, stage label). */
	onProgress?: (progress: number, stage: string) => void
}

export interface PatchMatchResult {
	rgba: Uint8ClampedArray
	dirtyRect: { x: number; y: number; w: number; h: number } | null
}

function mulberry32(seed: number): () => number {
	let a = seed >>> 0
	return () => {
		a = (a + 0x6d2b79f5) >>> 0
		let t = Math.imul(a ^ (a >>> 15), 1 | a)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

function clampByte(v: number): number {
	return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v)
}

interface PyramidLevel {
	w: number
	h: number
	rgb: Float32Array // 3 floats per pixel (0..255)
	alpha: Uint8Array // 1 byte per pixel
	hole: Uint8Array // 1 = inside hole to synthesize, 0 = known exterior
	grad: Float32Array // 2 floats per pixel (gx, gy) on luminance
	validDonor: Uint8Array // 1 = entire (2p+1)x(2p+1) patch centered here is strictly known & opaque
	donorCoords: Int32Array // packed [x0, y0, x1, y1, ...] of all valid donor centers
	donorCount: number
}

function computeSobelGradients(rgb: Float32Array, w: number, h: number, out: Float32Array): void {
	const luma = new Float32Array(w * h)
	for (let i = 0; i < w * h; i++) {
		const p = i * 3
		luma[i] = 0.2126 * rgb[p]! + 0.7152 * rgb[p + 1]! + 0.0722 * rgb[p + 2]!
	}
	for (let y = 0; y < h; y++) {
		const ym = Math.max(0, y - 1)
		const yp = Math.min(h - 1, y + 1)
		for (let x = 0; x < w; x++) {
			const xm = Math.max(0, x - 1)
			const xp = Math.min(w - 1, x + 1)
			const tl = luma[ym * w + xm]!
			const t = luma[ym * w + x]!
			const tr = luma[ym * w + xp]!
			const l = luma[y * w + xm]!
			const r = luma[y * w + xp]!
			const bl = luma[yp * w + xm]!
			const b = luma[yp * w + x]!
			const br = luma[yp * w + xp]!
			const gx = (-tl + tr - 2 * l + 2 * r - bl + br) * 0.25
			const gy = (-tl - 2 * t - tr + bl + 2 * b + br) * 0.25
			const gi = (y * w + x) * 2
			out[gi] = gx
			out[gi + 1] = gy
		}
	}
}

function buildValidDonorMap(
	hole: Uint8Array,
	alpha: Uint8Array,
	w: number,
	h: number,
	pRad: number
): { validDonor: Uint8Array; donorCoords: Int32Array; donorCount: number } {
	const validDonor = new Uint8Array(w * h)
	const coords: number[] = []
	// Build integral image of invalid pixels (hole > 0 || alpha < 180) for O(1) patch validity checks!
	const iw = w + 1
	const ih = h + 1
	const sat = new Int32Array(iw * ih)
	for (let y = 0; y < h; y++) {
		let rowSum = 0
		for (let x = 0; x < w; x++) {
			const idx = y * w + x
			const bad = hole[idx]! !== 0 || alpha[idx]! < 180 ? 1 : 0
			rowSum += bad
			sat[(y + 1) * iw + (x + 1)] = sat[y * iw + (x + 1)]! + rowSum
		}
	}
	for (let y = pRad; y < h - pRad; y++) {
		const y0 = y - pRad
		const y1 = y + pRad + 1
		for (let x = pRad; x < w - pRad; x++) {
			const x0 = x - pRad
			const x1 = x + pRad + 1
			const badCount =
				sat[y1 * iw + x1]! - sat[y0 * iw + x1]! - sat[y1 * iw + x0]! + sat[y0 * iw + x0]!
			if (badCount === 0) {
				validDonor[y * w + x] = 1
				coords.push(x, y)
			}
		}
	}
	return {
		validDonor,
		donorCoords: Int32Array.from(coords),
		donorCount: coords.length >> 1
	}
}

/** Smooth inward boundary-harmonic fill used as clean initial guess at the coarsest pyramid level. */
function diffuseHoleInward(rgb: Float32Array, hole: Uint8Array, w: number, h: number): void {
	const filled = new Uint8Array(w * h)
	for (let i = 0; i < w * h; i++) {
		if (hole[i] === 0) filled[i] = 1
	}
	// Onion-peel dilation inward from valid boundary
	const maxSteps = Math.max(w, h) + 2
	const nextFilled = new Uint8Array(filled)
	for (let step = 0; step < maxSteps; step++) {
		let remaining = 0
		let progressed = false
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				const idx = y * w + x
				if (filled[idx] === 1) continue
				remaining++
				let sr = 0
				let sg = 0
				let sb = 0
				let sw = 0
				for (let dy = -1; dy <= 1; dy++) {
					const ny = y + dy
					if (ny < 0 || ny >= h) continue
					for (let dx = -1; dx <= 1; dx++) {
						if (dx === 0 && dy === 0) continue
						const nx = x + dx
						if (nx < 0 || nx >= w) continue
						const nIdx = ny * w + nx
						if (filled[nIdx] === 0) continue
						const wt = dx === 0 || dy === 0 ? 1.4 : 1.0
						sr += rgb[nIdx * 3]! * wt
						sg += rgb[nIdx * 3 + 1]! * wt
						sb += rgb[nIdx * 3 + 2]! * wt
						sw += wt
					}
				}
				if (sw > 0) {
					rgb[idx * 3] = sr / sw
					rgb[idx * 3 + 1] = sg / sw
					rgb[idx * 3 + 2] = sb / sw
					nextFilled[idx] = 1
					progressed = true
				}
			}
		}
		filled.set(nextFilled)
		if (remaining === 0 || !progressed) break
	}

	// 18 passes of smooth Laplace relaxation inside the hole at coarse level
	for (let iter = 0; iter < 18; iter++) {
		for (let y = 1; y < h - 1; y++) {
			for (let x = 1; x < w - 1; x++) {
				const idx = y * w + x
				if (hole[idx] === 0) continue
				const p = idx * 3
				rgb[p] =
					(rgb[(idx - 1) * 3]! + rgb[(idx + 1) * 3]! + rgb[(idx - w) * 3]! + rgb[(idx + w) * 3]!) *
					0.25
				rgb[p + 1] =
					(rgb[(idx - 1) * 3 + 1]! +
						rgb[(idx + 1) * 3 + 1]! +
						rgb[(idx - w) * 3 + 1]! +
						rgb[(idx + w) * 3 + 1]!) *
					0.25
				rgb[p + 2] =
					(rgb[(idx - 1) * 3 + 2]! +
						rgb[(idx + 1) * 3 + 2]! +
						rgb[(idx - w) * 3 + 2]! +
						rgb[(idx + w) * 3 + 2]!) *
					0.25
			}
		}
	}
}

function downsampleLevel(prev: PyramidLevel, pRad: number): PyramidLevel {
	const cw = Math.max(8, (prev.w + 1) >> 1)
	const ch = Math.max(8, (prev.h + 1) >> 1)
	const rgb = new Float32Array(cw * ch * 3)
	const alpha = new Uint8Array(cw * ch)
	const hole = new Uint8Array(cw * ch)

	for (let cy = 0; cy < ch; cy++) {
		const fy0 = Math.min(prev.h - 1, cy * 2)
		const fy1 = Math.min(prev.h - 1, fy0 + 1)
		for (let cx = 0; cx < cw; cx++) {
			const fx0 = Math.min(prev.w - 1, cx * 2)
			const fx1 = Math.min(prev.w - 1, fx0 + 1)
			const pts = [fy0 * prev.w + fx0, fy0 * prev.w + fx1, fy1 * prev.w + fx0, fy1 * prev.w + fx1]
			let anyHole = false
			let vr = 0
			let vg = 0
			let vb = 0
			let vc = 0
			let ar = 0
			let ag = 0
			let ab = 0
			let aa = 0
			for (const idx of pts) {
				if (prev.hole[idx]! !== 0) anyHole = true
				else if (prev.alpha[idx]! >= 128) {
					vr += prev.rgb[idx * 3]!
					vg += prev.rgb[idx * 3 + 1]!
					vb += prev.rgb[idx * 3 + 2]!
					vc++
				}
				ar += prev.rgb[idx * 3]!
				ag += prev.rgb[idx * 3 + 1]!
				ab += prev.rgb[idx * 3 + 2]!
				aa += prev.alpha[idx]!
			}
			const cIdx = cy * cw + cx
			hole[cIdx] = anyHole ? 1 : 0
			alpha[cIdx] = Math.round(aa * 0.25)
			if (vc > 0) {
				rgb[cIdx * 3] = vr / vc
				rgb[cIdx * 3 + 1] = vg / vc
				rgb[cIdx * 3 + 2] = vb / vc
			} else {
				rgb[cIdx * 3] = ar * 0.25
				rgb[cIdx * 3 + 1] = ag * 0.25
				rgb[cIdx * 3 + 2] = ab * 0.25
			}
		}
	}

	const grad = new Float32Array(cw * ch * 2)
	computeSobelGradients(rgb, cw, ch, grad)
	const donor = buildValidDonorMap(hole, alpha, cw, ch, pRad)
	return { w: cw, h: ch, rgb, alpha, hole, grad, ...donor }
}

/** Computes structure-guided patch distance between target `(tx, ty)` and valid donor `(sx, sy)`. */
function patchDistance(
	lvl: PyramidLevel,
	tx: number,
	ty: number,
	sx: number,
	sy: number,
	pRad: number,
	structureWeight: number,
	spatialReg: number,
	bestSoFar: number
): number {
	const { w, h, rgb, grad } = lvl
	let cost = 0
	// Mild spatial proximity preference breaks ties in favor of nearby skin pores / metal grain
	const ddx = sx - tx
	const ddy = sy - ty
	cost += (ddx * ddx + ddy * ddy) * spatialReg
	if (cost >= bestSoFar) return cost

	for (let dy = -pRad; dy <= pRad; dy++) {
		const nty = ty + dy
		const nsy = sy + dy
		if (nty < 0 || nty >= h || nsy < 0 || nsy >= h) continue
		const tRow = nty * w
		const sRow = nsy * w
		for (let dx = -pRad; dx <= pRad; dx++) {
			const ntx = tx + dx
			const nsx = sx + dx
			if (ntx < 0 || ntx >= w || nsx < 0 || nsx >= w) continue
			const tIdx = tRow + ntx
			const sIdx = sRow + nsx
			const tp = tIdx * 3
			const sp = sIdx * 3
			const dr = rgb[tp]! - rgb[sp]!
			const dg = rgb[tp + 1]! - rgb[sp + 1]!
			const db = rgb[tp + 2]! - rgb[sp + 2]!
			cost += dr * dr + dg * dg + db * db
			if (structureWeight > 0) {
				const tg = tIdx * 2
				const sg = sIdx * 2
				const dgx = grad[tg]! - grad[sg]!
				const dgy = grad[tg + 1]! - grad[sg + 1]!
				cost += (dgx * dgx + dgy * dgy) * structureWeight
			}
		}
		if (cost >= bestSoFar) return cost
	}
	return cost
}

/**
 * Runs multi-scale structure-guided PatchMatch EM synthesis on a single ROI pyramid.
 * Reconstructs every hole pixel cleanly from valid exterior donor patches.
 */
function runPyramidPatchMatch(
	levels: PyramidLevel[],
	pRad: number,
	structureWeight: number,
	quality: 'fast' | 'high',
	rng: () => number,
	onProgress?: (progress: number, stage: string) => void
): void {
	let prevNnfX: Int32Array | null = null
	let prevNnfY: Int32Array | null = null
	let prevW = 0
	let prevH = 0

	const totalLevels = levels.length
	for (let lIdx = totalLevels - 1; lIdx >= 0; lIdx--) {
		const lvl = levels[lIdx]!
		const { w, h, rgb, hole, validDonor, donorCoords, donorCount } = lvl
		onProgress?.(
			(totalLevels - 1 - lIdx) / Math.max(1, totalLevels),
			`Synthesizing scale ${totalLevels - lIdx}/${totalLevels}`
		)

		// Collect active pixels: hole pixels + a pRad collar around the hole so boundary seams lock tightly
		const activeMask = new Uint8Array(w * h)
		const activePts: number[] = []
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				if (hole[y * w + x] === 0) continue
				const y0 = Math.max(pRad, y - pRad)
				const y1 = Math.min(h - 1 - pRad, y + pRad)
				const x0 = Math.max(pRad, x - pRad)
				const x1 = Math.min(w - 1 - pRad, x + pRad)
				for (let ay = y0; ay <= y1; ay++) {
					for (let ax = x0; ax <= x1; ax++) {
						const aIdx = ay * w + ax
						if (activeMask[aIdx] === 0) {
							activeMask[aIdx] = 1
							activePts.push(ax, ay)
						}
					}
				}
			}
		}

		// If no valid 7x7 donor exists at this scale, fall back cleanly to inward boundary diffusion
		if (donorCount === 0 || activePts.length === 0) {
			diffuseHoleInward(rgb, hole, w, h)
			computeSobelGradients(rgb, w, h, lvl.grad)
			prevNnfX = null
			prevNnfY = null
			continue
		}

		const nnfX = new Int32Array(w * h)
		const nnfY = new Int32Array(w * h)
		const nnfCost = new Float32Array(w * h)
		nnfCost.fill(Infinity)

		const spatialReg = (12.0 * (2 * pRad + 1) * (2 * pRad + 1)) / Math.max(1, w * w + h * h)

		// Initialize level: coarsest uses inward diffusion; finer levels upsample coarse NNF + vote!
		if (lIdx === totalLevels - 1 || !prevNnfX || !prevNnfY) {
			diffuseHoleInward(rgb, hole, w, h)
			computeSobelGradients(rgb, w, h, lvl.grad)
			for (let k = 0; k < activePts.length; k += 2) {
				const x = activePts[k]!
				const y = activePts[k + 1]!
				const idx = y * w + x
				const pick = Math.floor(rng() * donorCount) * 2
				const sx = donorCoords[pick]!
				const sy = donorCoords[pick + 1]!
				nnfX[idx] = sx
				nnfY[idx] = sy
				nnfCost[idx] = patchDistance(lvl, x, y, sx, sy, pRad, structureWeight, spatialReg, Infinity)
			}
		} else {
			// Upsample coarse NNF & synthesize crisp fine initial guess via patch voting
			const prevLvl = levels[lIdx + 1]!
			for (let k = 0; k < activePts.length; k += 2) {
				const x = activePts[k]!
				const y = activePts[k + 1]!
				const idx = y * w + x
				const cx = Math.min(prevW - 1, x >> 1)
				const cy = Math.min(prevH - 1, y >> 1)
				const cIdx = cy * prevW + cx
				let sx = prevNnfX[cIdx]! * 2 + (x & 1)
				let sy = prevNnfY[cIdx]! * 2 + (y & 1)
				sx = Math.max(pRad, Math.min(w - 1 - pRad, sx))
				sy = Math.max(pRad, Math.min(h - 1 - pRad, sy))
				if (validDonor[sy * w + sx] === 0) {
					const pick = Math.floor(rng() * donorCount) * 2
					sx = donorCoords[pick]!
					sy = donorCoords[pick + 1]!
				}
				nnfX[idx] = sx
				nnfY[idx] = sy
				// Warm-start fine hole pixel with bilinear upsampled coarse rgb first
				if (hole[idx] !== 0) {
					const cp = cIdx * 3
					rgb[idx * 3] = prevLvl.rgb[cp]!
					rgb[idx * 3 + 1] = prevLvl.rgb[cp + 1]!
					rgb[idx * 3 + 2] = prevLvl.rgb[cp + 2]!
				}
			}
			// Initial vote from upsampled NNF so fine details snap in immediately!
			voteHolePixels(lvl, activePts, nnfX, nnfY, nnfCost, pRad, false)
			computeSobelGradients(rgb, w, h, lvl.grad)
			for (let k = 0; k < activePts.length; k += 2) {
				const x = activePts[k]!
				const y = activePts[k + 1]!
				const idx = y * w + x
				nnfCost[idx] = patchDistance(
					lvl,
					x,
					y,
					nnfX[idx]!,
					nnfY[idx]!,
					pRad,
					structureWeight,
					spatialReg,
					Infinity
				)
			}
		}

		// EM iterations (NNF propagation + random search -> coherence voting -> Sobel update)
		const emIters =
			quality === 'high'
				? lIdx === totalLevels - 1
					? 6
					: lIdx === 0
						? 3
						: 4
				: lIdx === totalLevels - 1
					? 4
					: lIdx === 0
						? 2
						: 3
		const maxSearchR = Math.max(w, h)

		for (let em = 0; em < emIters; em++) {
			const reverse = (em & 1) === 1
			const start = reverse ? activePts.length - 2 : 0
			const end = reverse ? -2 : activePts.length
			const step = reverse ? -2 : 2
			const nOff = reverse ? 1 : -1

			for (let k = start; k !== end; k += step) {
				const x = activePts[k]!
				const y = activePts[k + 1]!
				const idx = y * w + x
				let bestX = nnfX[idx]!
				let bestY = nnfY[idx]!
				let bestC = nnfCost[idx]!

				// 1. Spatial propagation from already-visited X and Y neighbors
				const nx = x + nOff
				if (nx >= pRad && nx < w - pRad && activeMask[y * w + nx] !== 0) {
					const nIdx = y * w + nx
					const candX = nnfX[nIdx]! - nOff
					const candY = nnfY[nIdx]!
					if (
						candX >= pRad &&
						candX < w - pRad &&
						candY >= pRad &&
						candY < h - pRad &&
						validDonor[candY * w + candX] !== 0
					) {
						const c = patchDistance(
							lvl,
							x,
							y,
							candX,
							candY,
							pRad,
							structureWeight,
							spatialReg,
							bestC
						)
						if (c < bestC) {
							bestC = c
							bestX = candX
							bestY = candY
						}
					}
				}

				const ny = y + nOff
				if (ny >= pRad && ny < h - pRad && activeMask[ny * w + x] !== 0) {
					const nIdx = ny * w + x
					const candX = nnfX[nIdx]!
					const candY = nnfY[nIdx]! - nOff
					if (
						candX >= pRad &&
						candX < w - pRad &&
						candY >= pRad &&
						candY < h - pRad &&
						validDonor[candY * w + candX] !== 0
					) {
						const c = patchDistance(
							lvl,
							x,
							y,
							candX,
							candY,
							pRad,
							structureWeight,
							spatialReg,
							bestC
						)
						if (c < bestC) {
							bestC = c
							bestX = candX
							bestY = candY
						}
					}
				}

				// 2. Exponentially shrinking random search around current best
				let radius = maxSearchR
				while (radius >= 3) {
					const candX = Math.round(bestX + (rng() * 2 - 1) * radius)
					const candY = Math.round(bestY + (rng() * 2 - 1) * radius)
					if (
						candX >= pRad &&
						candX < w - pRad &&
						candY >= pRad &&
						candY < h - pRad &&
						validDonor[candY * w + candX] !== 0
					) {
						const c = patchDistance(
							lvl,
							x,
							y,
							candX,
							candY,
							pRad,
							structureWeight,
							spatialReg,
							bestC
						)
						if (c < bestC) {
							bestC = c
							bestX = candX
							bestY = candY
						}
					}
					radius = Math.floor(radius * 0.5)
				}

				// 3. One global valid-donor probe on early iterations to escape local minima
				if (em < 2) {
					const pick = Math.floor(rng() * donorCount) * 2
					const candX = donorCoords[pick]!
					const candY = donorCoords[pick + 1]!
					const c = patchDistance(lvl, x, y, candX, candY, pRad, structureWeight, spatialReg, bestC)
					if (c < bestC) {
						bestC = c
						bestX = candX
						bestY = candY
					}
				}

				nnfX[idx] = bestX
				nnfY[idx] = bestY
				nnfCost[idx] = bestC
			}

			// Reconstruct hole pixels via cost-weighted coherence voting
			voteHolePixels(lvl, activePts, nnfX, nnfY, nnfCost, pRad, true)
			computeSobelGradients(rgb, w, h, lvl.grad)

			// Refresh NNF costs against updated rgb/grad for next EM iteration
			if (em < emIters - 1) {
				for (let k = 0; k < activePts.length; k += 2) {
					const x = activePts[k]!
					const y = activePts[k + 1]!
					const idx = y * w + x
					nnfCost[idx] = patchDistance(
						lvl,
						x,
						y,
						nnfX[idx]!,
						nnfY[idx]!,
						pRad,
						structureWeight,
						spatialReg,
						Infinity
					)
				}
			}
		}

		prevNnfX = nnfX
		prevNnfY = nnfY
		prevW = w
		prevH = h
	}
}

/** Coherence voting: every active patch votes into its `(2p+1)×(2p+1)` hole pixels weighted by match quality. */
function voteHolePixels(
	lvl: PyramidLevel,
	activePts: number[],
	nnfX: Int32Array,
	nnfY: Int32Array,
	nnfCost: Float32Array,
	pRad: number,
	useCostWeight: boolean
): void {
	const { w, h, rgb, hole } = lvl
	const accR = new Float32Array(w * h)
	const accG = new Float32Array(w * h)
	const accB = new Float32Array(w * h)
	const accW = new Float32Array(w * h)

	// Estimate adaptive sigma from median-ish cost so best matches dominate sharply
	let sigma = 1
	if (useCostWeight) {
		let sumC = 0
		let cnt = 0
		for (let k = 0; k < activePts.length; k += 2) {
			const c = nnfCost[activePts[k + 1]! * w + activePts[k]!]!
			if (Number.isFinite(c)) {
				sumC += c
				cnt++
			}
		}
		sigma = Math.max(25, (sumC / Math.max(1, cnt)) * 0.5)
	}

	for (let k = 0; k < activePts.length; k += 2) {
		const tx = activePts[k]!
		const ty = activePts[k + 1]!
		const idx = ty * w + tx
		const sx = nnfX[idx]!
		const sy = nnfY[idx]!
		const c = nnfCost[idx]!
		const patchW = useCostWeight && Number.isFinite(c) ? Math.exp(-Math.min(12, c / sigma)) : 1.0

		for (let dy = -pRad; dy <= pRad; dy++) {
			const nty = ty + dy
			const nsy = sy + dy
			if (nty < 0 || nty >= h || nsy < 0 || nsy >= h) continue
			for (let dx = -pRad; dx <= pRad; dx++) {
				const ntx = tx + dx
				const nsx = sx + dx
				if (ntx < 0 || ntx >= w || nsx < 0 || nsx >= w) continue
				const tIdx = nty * w + ntx
				if (hole[tIdx] === 0) continue
				const sIdx = nsy * w + nsx
				const sp = sIdx * 3
				accR[tIdx] = accR[tIdx]! + rgb[sp]! * patchW
				accG[tIdx] = accG[tIdx]! + rgb[sp + 1]! * patchW
				accB[tIdx] = accB[tIdx]! + rgb[sp + 2]! * patchW
				accW[tIdx] = accW[tIdx]! + patchW
			}
		}
	}

	for (let i = 0; i < w * h; i++) {
		if (hole[i] === 0) continue
		const wt = accW[i]!
		if (wt > 1e-6) {
			rgb[i * 3] = accR[i]! / wt
			rgb[i * 3 + 1] = accG[i]! / wt
			rgb[i * 3 + 2] = accB[i]! / wt
		}
	}
}

/**
 * Full-pipeline local `$0` Guided Multi-Scale PatchMatch + Multigrid Screened-Poisson Inpainter.
 *
 * - `sourceRgba`: composite or layer RGBA to read clean exterior pixels from (`width × height × 4`).
 * - `mask`: `Uint8Array(width * height)` where `0` = untouched exterior, `1..255` = hole/feathered mask.
 * - Returns `{ rgba, dirtyRect }` where pixels with `mask === 0` are **100% bit-identical** to `targetRgba ?? sourceRgba`.
 */
export function runGuidedPatchMatchInpaint(
	sourceRgba: Uint8ClampedArray,
	mask: Uint8Array,
	width: number,
	height: number,
	opts: PatchMatchOptions = {}
): PatchMatchResult {
	const targetBase = opts.targetRgba ?? sourceRgba
	const out = new Uint8ClampedArray(targetBase)
	const refBgFull = opts.referenceBgRgba ?? sourceRgba

	// 1. Find tight mask bounding box
	let mx0 = width
	let my0 = height
	let mx1 = -1
	let my1 = -1
	for (let y = 0; y < height; y++) {
		const row = y * width
		for (let x = 0; x < width; x++) {
			if (mask[row + x]! > 0) {
				if (x < mx0) mx0 = x
				if (x > mx1) mx1 = x
				if (y < my0) my0 = y
				if (y > my1) my1 = y
			}
		}
	}
	if (mx1 < mx0 || my1 < my0) {
		return { rgba: out, dirtyRect: null }
	}

	const mw = mx1 - mx0 + 1
	const mh = my1 - my0 + 1
	const pad = Math.max(48, Math.min(220, Math.round(Math.max(mw, mh) * 2.2)))
	const rx0 = Math.max(0, mx0 - pad)
	const ry0 = Math.max(0, my0 - pad)
	const rx1 = Math.min(width - 1, mx1 + pad)
	const ry1 = Math.min(height - 1, my1 + pad)
	const rw = rx1 - rx0 + 1
	const rh = ry1 - ry0 + 1

	const pRad = Math.max(2, Math.min(5, opts.patchRadius ?? 3))
	const structureWeight = opts.structureWeight ?? 0.65
	const quality = opts.quality ?? 'high'
	const diffusion = opts.diffusion ?? 4
	const blendMode = opts.blendMode ?? 'normal'
	const rng = mulberry32(opts.seed ?? 1337)

	// Extract tight ROI buffers
	const roiRgb = new Float32Array(rw * rh * 3)
	const roiAlpha = new Uint8Array(rw * rh)
	const roiHole = new Uint8Array(rw * rh)
	const roiMask = new Uint8Array(rw * rh)
	const roiTarget = new Uint8ClampedArray(rw * rh * 4)
	const roiRefBg = new Uint8ClampedArray(rw * rh * 4)

	for (let ly = 0; ly < rh; ly++) {
		const y = ry0 + ly
		const srcRow = (y * width + rx0) * 4
		const rRow = ly * rw * 4
		roiTarget.set(targetBase.subarray(srcRow, srcRow + rw * 4), rRow)
		roiRefBg.set(refBgFull.subarray(srcRow, srcRow + rw * 4), rRow)
		for (let lx = 0; lx < rw; lx++) {
			const x = rx0 + lx
			const gIdx = y * width + x
			const lIdx = ly * rw + lx
			const gp = gIdx * 4
			roiRgb[lIdx * 3] = sourceRgba[gp]!
			roiRgb[lIdx * 3 + 1] = sourceRgba[gp + 1]!
			roiRgb[lIdx * 3 + 2] = sourceRgba[gp + 2]!
			roiAlpha[lIdx] = sourceRgba[gp + 3]!
			const mByte = mask[gIdx]!
			roiMask[lIdx] = mByte
			roiHole[lIdx] = mByte > 0 ? 1 : 0
		}
	}

	// Build Level 0 & multi-scale Gaussian pyramid (up to 4 levels)
	const grad0 = new Float32Array(rw * rh * 2)
	computeSobelGradients(roiRgb, rw, rh, grad0)
	const donor0 = buildValidDonorMap(roiHole, roiAlpha, rw, rh, pRad)
	const levels: PyramidLevel[] = [
		{
			w: rw,
			h: rh,
			rgb: roiRgb,
			alpha: roiAlpha,
			hole: roiHole,
			grad: grad0,
			...donor0
		}
	]

	const maxLevels = quality === 'high' ? 4 : 3
	let curHoleSpan = Math.max(mw, mh)
	while (levels.length < maxLevels) {
		const top = levels[levels.length - 1]!
		if (Math.min(top.w, top.h) < 32 || curHoleSpan <= 8) break
		levels.push(downsampleLevel(top, pRad))
		curHoleSpan = Math.ceil(curHoleSpan * 0.5)
	}

	// Run coarse-to-fine structure-guided PatchMatch synthesis
	runPyramidPatchMatch(levels, pRad, structureWeight, quality, rng, opts.onProgress)

	opts.onProgress?.(0.92, 'Seamless Poisson blend')

	// Pack synthesized donor RGBA for final Multigrid Screened-Poisson lighting match
	const synthesizedRoi = new Uint8ClampedArray(rw * rh * 4)
	for (let i = 0; i < rw * rh; i++) {
		const p = i * 4
		synthesizedRoi[p] = clampByte(roiRgb[i * 3]!)
		synthesizedRoi[p + 1] = clampByte(roiRgb[i * 3 + 1]!)
		synthesizedRoi[p + 2] = clampByte(roiRgb[i * 3 + 2]!)
		synthesizedRoi[p + 3] = 255
	}

	const finalRoi = solvePoissonPatch(roiTarget, synthesizedRoi, roiMask, rw, rh, {
		diffusion,
		blendMode,
		referenceBgRgba: roiRefBg,
		vCycles: quality === 'high' ? 3 : 2
	})

	// Write ROI back into output (only where mask > 0 so mask === 0 is bit-identical!)
	for (let ly = 0; ly < rh; ly++) {
		const y = ry0 + ly
		for (let lx = 0; lx < rw; lx++) {
			const lIdx = ly * rw + lx
			if (roiMask[lIdx] === 0) continue
			const lp = lIdx * 4
			const gp = (y * width + (rx0 + lx)) * 4
			out[gp] = finalRoi[lp]!
			out[gp + 1] = finalRoi[lp + 1]!
			out[gp + 2] = finalRoi[lp + 2]!
			out[gp + 3] = finalRoi[lp + 3]!
		}
	}

	opts.onProgress?.(1, 'Done')
	return {
		rgba: out,
		dirtyRect: { x: mx0, y: my0, w: mw, h: mh }
	}
}
