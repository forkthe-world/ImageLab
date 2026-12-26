// Perception Map Aspect Padding & Edge-Based UV Alignment
// --------------------------------------------------------
// Description: Prevents NB3 perception maps from squashing or drifting by padding arbitrary
// aspect ratios, unpadding returned maps, and computing edge-aligned UV transforms.

import { ASPECT_RATIOS } from './pricing'
import type { AspectRatio, PerceptionUvTransform } from './types'

export const DEFAULT_PERCEPTION_TRANSFORM: PerceptionUvTransform = {
	offsetX: 0,
	offsetY: 0,
	scaleX: 1,
	scaleY: 1
}

export interface LayerBox {
	x: number
	y: number
	width: number
	height: number
	scaleX: number
	scaleY: number
	rotation: number
}

export interface EdgeAlignBounds {
	maxOffset?: number
	minScale?: number
	maxScale?: number
	minGain?: number
	extraRefinePass?: boolean
}

export interface PerceptionPadPlan {
	aspectRatio: AspectRatio
	padded: boolean
	srcW: number
	srcH: number
	padW: number
	padH: number
	offsetX: number
	offsetY: number
}

export interface PreparedPerceptionSource extends PerceptionPadPlan {
	preparedDataUrl: string
	hasAlpha: boolean
}

export function parseAspectRatioValue(ar: AspectRatio): number {
	const [rwStr, rhStr] = ar.split(':')
	return Math.max(1, Number(rwStr) || 1) / Math.max(1, Number(rhStr) || 1)
}

export function pickClosestAspectRatio(
	width: number,
	height: number
): { aspectRatio: AspectRatio; ratioValue: number; relError: number } {
	const srcRatio = Math.max(1, width) / Math.max(1, height)
	let bestAr: AspectRatio = '1:1'
	let bestVal = 1
	let bestLogErr = Infinity
	for (const ar of ASPECT_RATIOS) {
		const val = parseAspectRatioValue(ar)
		const err = Math.abs(Math.log(srcRatio / val))
		if (err < bestLogErr) {
			bestLogErr = err
			bestAr = ar
			bestVal = val
		}
	}
	return {
		aspectRatio: bestAr,
		ratioValue: bestVal,
		relError: Math.abs(srcRatio / bestVal - 1)
	}
}

export function computePadPlan(srcW: number, srcH: number): PerceptionPadPlan {
	const w = Math.max(1, Math.round(srcW))
	const h = Math.max(1, Math.round(srcH))
	const { aspectRatio, ratioValue, relError } = pickClosestAspectRatio(w, h)
	if (relError <= 0.004) {
		return {
			aspectRatio,
			padded: false,
			srcW: w,
			srcH: h,
			padW: w,
			padH: h,
			offsetX: 0,
			offsetY: 0
		}
	}

	const srcRatio = w / h
	let padW = w
	let padH = h
	if (srcRatio > ratioValue) {
		padH = Math.max(h, Math.ceil(w / ratioValue))
	} else {
		padW = Math.max(w, Math.ceil(h * ratioValue))
	}
	return {
		aspectRatio,
		padded: true,
		srcW: w,
		srcH: h,
		padW,
		padH,
		offsetX: Math.floor((padW - w) * 0.5),
		offsetY: Math.floor((padH - h) * 0.5)
	}
}

export function computeUnpadRect(
	plan: PerceptionPadPlan,
	outW: number,
	outH: number
): { cropX: number; cropY: number; cropW: number; cropH: number } | null {
	if (!plan.padded || outW <= 0 || outH <= 0 || plan.padW <= 0 || plan.padH <= 0) return null
	const outRatio = outW / outH
	const padRatio = plan.padW / plan.padH
	if (Math.abs(outRatio / padRatio - 1) > 0.045) return null
	return {
		cropX: (plan.offsetX / plan.padW) * outW,
		cropY: (plan.offsetY / plan.padH) * outH,
		cropW: (plan.srcW / plan.padW) * outW,
		cropH: (plan.srcH / plan.padH) * outH
	}
}

export function computeAspectFitTransform(
	srcW: number,
	srcH: number,
	mapW: number,
	mapH: number,
	mode: 'contain' | 'cover'
): PerceptionUvTransform {
	const srcR = Math.max(1, srcW) / Math.max(1, srcH)
	const mapR = Math.max(1, mapW) / Math.max(1, mapH)
	if (Math.abs(srcR / mapR - 1) < 0.002) {
		return { ...DEFAULT_PERCEPTION_TRANSFORM }
	}
	if (mode === 'contain') {
		return srcR > mapR
			? { offsetX: 0, offsetY: 0, scaleX: Number((mapR / srcR).toFixed(3)), scaleY: 1 }
			: { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: Number((srcR / mapR).toFixed(3)) }
	}
	return srcR > mapR
		? { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: Number((srcR / mapR).toFixed(3)) }
		: { offsetX: 0, offsetY: 0, scaleX: Number((mapR / srcR).toFixed(3)), scaleY: 1 }
}

/**
 * Keeps full-frame Explode background clean plates strictly centered on the source frame:
 * never lets foreground-biased edge alignment slide or shrink an inpainted background plate.
 * Only applies a centered aspect-cover fit if the model returned a mismatched aspect ratio.
 */
export function resolveExplodeBackgroundTransform(
	srcW: number,
	srcH: number,
	layerW: number,
	layerH: number
): { transform: PerceptionUvTransform; applied: boolean } {
	const srcR = Math.max(1, srcW) / Math.max(1, srcH)
	const layerR = Math.max(1, layerW) / Math.max(1, layerH)
	if (Math.abs(srcR / layerR - 1) <= 0.025) {
		return { transform: { ...DEFAULT_PERCEPTION_TRANSFORM }, applied: false }
	}
	return {
		transform: computeAspectFitTransform(srcW, srcH, layerW, layerH, 'cover'),
		applied: true
	}
}

export function applyPerceptionUv(
	u: number,
	v: number,
	t?: PerceptionUvTransform
): [number, number] {
	if (!t) return [u, v]
	const sx = Math.max(0.05, t.scaleX)
	const sy = Math.max(0.05, t.scaleY)
	return [(u - 0.5 - t.offsetX) / sx + 0.5, (v - 0.5 - t.offsetY) / sy + 0.5]
}

export function isIdentityPerceptionTransform(t?: PerceptionUvTransform): boolean {
	if (!t) return true
	return (
		Math.abs(t.offsetX) < 1e-4 &&
		Math.abs(t.offsetY) < 1e-4 &&
		Math.abs(t.scaleX - 1) < 1e-4 &&
		Math.abs(t.scaleY - 1) < 1e-4
	)
}

export function computeRgbaEdgeField(
	rgba: Uint8ClampedArray,
	w: number,
	h: number,
	useVectorRgb: boolean
): Float32Array {
	const out = new Float32Array(w * h)
	if (w < 3 || h < 3) return out

	const lum = new Float32Array(w * h)
	if (!useVectorRgb) {
		for (let i = 0; i < w * h; i++) {
			const o = i * 4
			lum[i] = 0.2126 * rgba[o] + 0.7152 * rgba[o + 1] + 0.0722 * rgba[o + 2]
		}
	}

	let sum = 0
	let count = 0
	for (let y = 1; y < h - 1; y++) {
		for (let x = 1; x < w - 1; x++) {
			const i00 = (y - 1) * w + (x - 1)
			const i10 = (y - 1) * w + x
			const i20 = (y - 1) * w + (x + 1)
			const i01 = y * w + (x - 1)
			const i21 = y * w + (x + 1)
			const i02 = (y + 1) * w + (x - 1)
			const i12 = (y + 1) * w + x
			const i22 = (y + 1) * w + (x + 1)

			const gaX =
				-rgba[i00 * 4 + 3] +
				rgba[i20 * 4 + 3] -
				2 * rgba[i01 * 4 + 3] +
				2 * rgba[i21 * 4 + 3] -
				rgba[i02 * 4 + 3] +
				rgba[i22 * 4 + 3]
			const gaY =
				-rgba[i00 * 4 + 3] -
				2 * rgba[i10 * 4 + 3] -
				rgba[i20 * 4 + 3] +
				rgba[i02 * 4 + 3] +
				2 * rgba[i12 * 4 + 3] +
				rgba[i22 * 4 + 3]
			const ga = Math.hypot(gaX, gaY)

			let mag: number
			if (useVectorRgb) {
				let sumSq = ga * ga * 1.44
				for (let c = 0; c < 3; c++) {
					const gx =
						-rgba[i00 * 4 + c] +
						rgba[i20 * 4 + c] -
						2 * rgba[i01 * 4 + c] +
						2 * rgba[i21 * 4 + c] -
						rgba[i02 * 4 + c] +
						rgba[i22 * 4 + c]
					const gy =
						-rgba[i00 * 4 + c] -
						2 * rgba[i10 * 4 + c] -
						rgba[i20 * 4 + c] +
						rgba[i02 * 4 + c] +
						2 * rgba[i12 * 4 + c] +
						rgba[i22 * 4 + c]
					sumSq += gx * gx + gy * gy
				}
				mag = Math.sqrt(sumSq)
			} else {
				const gx = -lum[i00] + lum[i20] - 2 * lum[i01] + 2 * lum[i21] - lum[i02] + lum[i22]
				const gy = -lum[i00] - 2 * lum[i10] - lum[i20] + lum[i02] + 2 * lum[i12] + lum[i22]
				mag = Math.hypot(Math.hypot(gx, gy), ga * 1.4)
			}

			out[y * w + x] = mag
			sum += mag
			count++
		}
	}

	const thresh = (count > 0 ? sum / count : 0) * 0.5
	const tmp = new Float32Array(w * h)
	for (let i = 0; i < out.length; i++) {
		tmp[i] = Math.max(0, out[i] - thresh)
	}
	// Light 3x3 smoothing widens attraction basin for crisp pixel-art & synthetic edges
	for (let y = 1; y < h - 1; y++) {
		for (let x = 1; x < w - 1; x++) {
			const row0 = (y - 1) * w + x
			const row1 = y * w + x
			const row2 = (y + 1) * w + x
			out[row1] =
				(tmp[row0 - 1] +
					2 * tmp[row0] +
					tmp[row0 + 1] +
					2 * tmp[row1 - 1] +
					4 * tmp[row1] +
					2 * tmp[row1 + 1] +
					tmp[row2 - 1] +
					2 * tmp[row2] +
					tmp[row2 + 1]) /
				16
		}
	}
	return out
}

export function buildAlphaWeightMask(
	rgba: Uint8ClampedArray,
	w: number,
	h: number
): { mask: Float32Array | null; opaqueFraction: number } {
	const total = w * h
	if (total <= 0) return { mask: null, opaqueFraction: 1 }

	let opaqueCount = 0
	const bin = new Uint8Array(total)
	for (let i = 0; i < total; i++) {
		if (rgba[i * 4 + 3] >= 32) {
			bin[i] = 1
			opaqueCount++
		}
	}

	const opaqueFraction = opaqueCount / total
	if (opaqueFraction >= 0.85) {
		return { mask: null, opaqueFraction }
	}

	const mask = new Float32Array(total)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			let v = 0
			for (let dy = -1; dy <= 1 && v === 0; dy++) {
				const ny = y + dy
				if (ny < 0 || ny >= h) continue
				for (let dx = -1; dx <= 1; dx++) {
					const nx = x + dx
					if (nx < 0 || nx >= w) continue
					if (bin[ny * w + nx]) {
						v = 1
						break
					}
				}
			}
			mask[y * w + x] = v
		}
	}
	return { mask, opaqueFraction }
}

export function premultiplyTransparentRgba(rgba: Uint8ClampedArray): Uint8ClampedArray {
	const out = new Uint8ClampedArray(rgba.length)
	for (let i = 0; i < rgba.length; i += 4) {
		const a = rgba[i + 3]
		if (a === 255) {
			out[i] = rgba[i]
			out[i + 1] = rgba[i + 1]
			out[i + 2] = rgba[i + 2]
			out[i + 3] = 255
		} else if (a === 0) {
			out[i] = 0
			out[i + 1] = 0
			out[i + 2] = 0
			out[i + 3] = 0
		} else {
			const f = a / 255
			out[i] = Math.round(rgba[i] * f)
			out[i + 1] = Math.round(rgba[i + 1] * f)
			out[i + 2] = Math.round(rgba[i + 2] * f)
			out[i + 3] = a
		}
	}
	return out
}

function sampleEdgeBilinear(
	field: Float32Array,
	w: number,
	h: number,
	u: number,
	v: number
): number {
	const fx = Math.max(0, Math.min(w - 1, u * (w - 1)))
	const fy = Math.max(0, Math.min(h - 1, v * (h - 1)))
	const x0 = Math.floor(fx)
	const y0 = Math.floor(fy)
	const x1 = Math.min(w - 1, x0 + 1)
	const y1 = Math.min(h - 1, y0 + 1)
	const tx = fx - x0
	const ty = fy - y0
	const v00 = field[y0 * w + x0]
	const v10 = field[y0 * w + x1]
	const v01 = field[y1 * w + x0]
	const v11 = field[y1 * w + x1]
	const a = v00 + (v10 - v00) * tx
	const b = v01 + (v11 - v01) * tx
	return a + (b - a) * ty
}

function scoreEdgeCosine(
	srcEdge: Float32Array,
	mapEdge: Float32Array,
	w: number,
	h: number,
	t: PerceptionUvTransform,
	weightMask: Float32Array | null = null,
	totalMaskWeight = 0
): number {
	const sx = Math.max(0.05, t.scaleX)
	const sy = Math.max(0.05, t.scaleY)
	let dot = 0
	let normA = 0
	let normB = 0
	let valid = 0
	let total = 0
	let weightSum = 0

	if (weightMask !== null && totalMaskWeight < 24) return -1

	for (let y = 2; y < h - 2; y++) {
		const v = y / (h - 1)
		const mv = (v - 0.5 - t.offsetY) / sy + 0.5
		if (mv < 0.01 || mv > 0.99) {
			total += w - 4
			continue
		}
		for (let x = 2; x < w - 2; x++) {
			total++
			const u = x / (w - 1)
			const mu = (u - 0.5 - t.offsetX) / sx + 0.5
			if (mu < 0.01 || mu > 0.99) continue
			if (weightMask !== null) {
				const wVal = sampleEdgeBilinear(weightMask, w, h, mu, mv)
				if (wVal <= 0.05) continue
				const a = srcEdge[y * w + x]
				const b = sampleEdgeBilinear(mapEdge, w, h, mu, mv)
				dot += wVal * a * b
				normA += wVal * a * a
				normB += wVal * b * b
				weightSum += wVal
			} else {
				valid++
				const a = srcEdge[y * w + x]
				const b = sampleEdgeBilinear(mapEdge, w, h, mu, mv)
				dot += a * b
				normA += a * a
				normB += b * b
			}
		}
	}
	if (weightMask !== null) {
		if (
			weightSum < Math.max(24, totalMaskWeight * sx * sy * 0.65) ||
			normA < 1e-6 ||
			normB < 1e-6
		) {
			return -1
		}
		return dot / Math.sqrt(normA * normB)
	}
	if (total === 0 || valid / total < 0.65 || normA < 1e-6 || normB < 1e-6) return -1
	return dot / Math.sqrt(normA * normB)
}

export function estimateMaskedEdgeTransform(
	srcEdge: Float32Array,
	mapEdge: Float32Array,
	weightMask: Float32Array | null,
	w: number,
	h: number,
	seedScales: Array<[number, number]> = [],
	bounds: EdgeAlignBounds = {}
): {
	transform: PerceptionUvTransform
	baselineScore: number
	bestScore: number
	applied: boolean
} {
	let totalMaskWeight = 0
	if (weightMask !== null) {
		for (let y = 2; y < h - 2; y++) {
			for (let x = 2; x < w - 2; x++) {
				totalMaskWeight += weightMask[y * w + x]
			}
		}
	}

	const baselineScore = scoreEdgeCosine(
		srcEdge,
		mapEdge,
		w,
		h,
		DEFAULT_PERCEPTION_TRANSFORM,
		weightMask,
		totalMaskWeight
	)
	const seeds: Array<[number, number]> = [[1, 1]]
	for (const [sx, sy] of seedScales) {
		if (!seeds.some(([ax, ay]) => Math.abs(ax - sx) < 0.01 && Math.abs(ay - sy) < 0.01)) {
			seeds.push([sx, sy])
		}
	}

	const maxOffset = bounds.maxOffset ?? 0.25
	const minScale = bounds.minScale ?? 0.45
	const maxScale = bounds.maxScale ?? 2.2
	const minGain = bounds.minGain ?? 0.03
	const extraRefinePass = bounds.extraRefinePass ?? false
	const scanBound = Math.min(0.14, maxOffset)

	interface Candidate {
		t: PerceptionUvTransform
		score: number
	}
	const top: Candidate[] = []
	const pushCandidate = (t: PerceptionUvTransform, score: number) => {
		if (score < 0) return
		top.push({ t, score })
		top.sort((a, b) => b.score - a.score)
		if (top.length > 3) top.length = 3
	}

	for (const [sx, sy] of seeds) {
		for (let ox = -scanBound; ox <= scanBound + 0.001; ox += 0.02) {
			for (let oy = -scanBound; oy <= scanBound + 0.001; oy += 0.02) {
				const cand: PerceptionUvTransform = {
					offsetX: Number(ox.toFixed(4)),
					offsetY: Number(oy.toFixed(4)),
					scaleX: sx,
					scaleY: sy
				}
				pushCandidate(
					cand,
					scoreEdgeCosine(srcEdge, mapEdge, w, h, cand, weightMask, totalMaskWeight)
				)
			}
		}
	}

	const clampT = (t: PerceptionUvTransform): PerceptionUvTransform => ({
		offsetX: Math.max(-maxOffset, Math.min(maxOffset, t.offsetX)),
		offsetY: Math.max(-maxOffset, Math.min(maxOffset, t.offsetY)),
		scaleX: Math.max(minScale, Math.min(maxScale, t.scaleX)),
		scaleY: Math.max(minScale, Math.min(maxScale, t.scaleY))
	})

	let bestT: PerceptionUvTransform = { ...DEFAULT_PERCEPTION_TRANSFORM }
	let bestScore = baselineScore

	const passes: Array<[number, number]> = extraRefinePass
		? [
				[0.01, 0.03],
				[0.004, 0.012],
				[0.002, 0.005],
				[0.001, 0.002]
			]
		: [
				[0.01, 0.03],
				[0.004, 0.012],
				[0.002, 0.005]
			]

	for (const init of top) {
		let cur = { ...init.t }
		let curScore = init.score
		for (const [stepOff, stepScale] of passes) {
			let improved = true
			let iter = 0
			while (improved && iter < 12) {
				improved = false
				iter++
				const neighbors: PerceptionUvTransform[] = [
					clampT({ ...cur, offsetX: cur.offsetX + stepOff }),
					clampT({ ...cur, offsetX: cur.offsetX - stepOff }),
					clampT({ ...cur, offsetY: cur.offsetY + stepOff }),
					clampT({ ...cur, offsetY: cur.offsetY - stepOff }),
					clampT({ ...cur, scaleX: cur.scaleX + stepScale }),
					clampT({ ...cur, scaleX: cur.scaleX - stepScale }),
					clampT({ ...cur, scaleY: cur.scaleY + stepScale }),
					clampT({ ...cur, scaleY: cur.scaleY - stepScale }),
					clampT({ ...cur, scaleX: cur.scaleX + stepScale, scaleY: cur.scaleY + stepScale }),
					clampT({ ...cur, scaleX: cur.scaleX - stepScale, scaleY: cur.scaleY - stepScale })
				]
				for (const nb of neighbors) {
					const s = scoreEdgeCosine(srcEdge, mapEdge, w, h, nb, weightMask, totalMaskWeight)
					if (s > curScore + 1e-4) {
						cur = nb
						curScore = s
						improved = true
					}
				}
			}
		}
		if (curScore > bestScore) {
			bestScore = curScore
			bestT = cur
		}
	}

	if (bestScore <= baselineScore + minGain) {
		return {
			transform: { ...DEFAULT_PERCEPTION_TRANSFORM },
			baselineScore,
			bestScore: baselineScore,
			applied: false
		}
	}

	const scaleDecimals = extraRefinePass ? 4 : 3
	return {
		transform: {
			offsetX: Number(bestT.offsetX.toFixed(4)),
			offsetY: Number(bestT.offsetY.toFixed(4)),
			scaleX: Number(bestT.scaleX.toFixed(scaleDecimals)),
			scaleY: Number(bestT.scaleY.toFixed(scaleDecimals))
		},
		baselineScore,
		bestScore,
		applied: true
	}
}

export function estimatePerceptionTransformFromEdges(
	srcEdge: Float32Array,
	mapEdge: Float32Array,
	w: number,
	h: number,
	seedScales: Array<[number, number]> = []
): {
	transform: PerceptionUvTransform
	baselineScore: number
	bestScore: number
	applied: boolean
} {
	return estimateMaskedEdgeTransform(srcEdge, mapEdge, null, w, h, seedScales)
}

export function convertUvTransformToLayerBox(
	base: LayerBox,
	xform: PerceptionUvTransform
): LayerBox {
	if (isIdentityPerceptionTransform(xform)) {
		return { ...base }
	}
	const absSx = Math.max(0.01, Math.abs(base.scaleX))
	const absSy = Math.max(0.01, Math.abs(base.scaleY))
	const signX = base.scaleX < 0 ? -1 : 1
	const signY = base.scaleY < 0 ? -1 : 1
	const cx = base.x + base.width * absSx * 0.5
	const cy = base.y + base.height * absSy * 0.5
	const sx = signX * absSx * base.width
	const sy = signY * absSy * base.height

	const dxLocal = xform.offsetX * sx
	const dyLocal = xform.offsetY * sy
	const rad = (base.rotation * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const newCx = cx + dxLocal * cos - dyLocal * sin
	const newCy = cy + dxLocal * sin + dyLocal * cos

	const newScaleX = Number((base.scaleX * xform.scaleX).toFixed(4))
	const newScaleY = Number((base.scaleY * xform.scaleY).toFixed(4))
	const newAbsW = base.width * Math.max(0.01, Math.abs(newScaleX))
	const newAbsH = base.height * Math.max(0.01, Math.abs(newScaleY))

	return {
		x: Number((newCx - newAbsW * 0.5).toFixed(2)),
		y: Number((newCy - newAbsH * 0.5).toFixed(2)),
		width: base.width,
		height: base.height,
		scaleX: newScaleX,
		scaleY: newScaleY,
		rotation: base.rotation
	}
}

/**
 * Remaps a perception map UV transform when copying Normal/Depth/Seg maps from one layer box
 * onto another so the shared texture stays pixel-locked in artboard space.
 */
export function remapPerceptionTransformBetweenBoxes(
	fromBox: LayerBox,
	toBox: LayerBox,
	fromTransform?: PerceptionUvTransform
): PerceptionUvTransform | undefined {
	const srcT = fromTransform ?? DEFAULT_PERCEPTION_TRANSFORM
	const signAx = fromBox.scaleX < 0 ? -1 : 1
	const signAy = fromBox.scaleY < 0 ? -1 : 1
	const signBx = toBox.scaleX < 0 ? -1 : 1
	const signBy = toBox.scaleY < 0 ? -1 : 1
	if (
		Math.abs(fromBox.rotation - toBox.rotation) > 0.01 ||
		signAx !== signBx ||
		signAy !== signBy
	) {
		return isIdentityPerceptionTransform(srcT) ? undefined : { ...srcT }
	}

	const absW_A = fromBox.width * Math.max(0.01, Math.abs(fromBox.scaleX))
	const absH_A = fromBox.height * Math.max(0.01, Math.abs(fromBox.scaleY))
	const absW_B = toBox.width * Math.max(0.01, Math.abs(toBox.scaleX))
	const absH_B = toBox.height * Math.max(0.01, Math.abs(toBox.scaleY))
	const sxA = signAx * absW_A
	const syA = signAy * absH_A
	const sxB = signBx * absW_B
	const syB = signBy * absH_B
	if (Math.abs(sxB) < 1e-4 || Math.abs(syB) < 1e-4) {
		return isIdentityPerceptionTransform(srcT) ? undefined : { ...srcT }
	}

	const dx = fromBox.x + absW_A * 0.5 - (toBox.x + absW_B * 0.5)
	const dy = fromBox.y + absH_A * 0.5 - (toBox.y + absH_B * 0.5)
	const rad = (fromBox.rotation * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const localDx = dx * cos + dy * sin
	const localDy = -dx * sin + dy * cos

	const next: PerceptionUvTransform = {
		offsetX: Number(((localDx + srcT.offsetX * sxA) / sxB).toFixed(4)),
		offsetY: Number(((localDy + srcT.offsetY * syA) / syB).toFixed(4)),
		scaleX: Number((srcT.scaleX * (sxA / sxB)).toFixed(4)),
		scaleY: Number((srcT.scaleY * (syA / syB)).toFixed(4))
	}
	return isIdentityPerceptionTransform(next) ? undefined : next
}

export function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image()
		img.crossOrigin = 'anonymous'
		img.onload = () => resolve(img)
		img.onerror = () => reject(new Error('Failed to decode image'))
		img.src = dataUrl
	})
}

function detectImageAlpha(img: HTMLImageElement): boolean {
	const w = Math.max(1, img.naturalWidth)
	const h = Math.max(1, img.naturalHeight)
	const scale = Math.min(1, 512 / Math.max(w, h))
	const sw = Math.max(1, Math.round(w * scale))
	const sh = Math.max(1, Math.round(h * scale))
	const canvas = document.createElement('canvas')
	canvas.width = sw
	canvas.height = sh
	const ctx = canvas.getContext('2d', { willReadFrequently: true })
	if (!ctx) return false
	ctx.drawImage(img, 0, 0, sw, sh)
	const data = ctx.getImageData(0, 0, sw, sh).data
	for (let i = 3; i < data.length; i += 4) {
		if (data[i] < 250) return true
	}
	return false
}

export async function prepareAlignedSource(
	dataUrl: string,
	padFill: 'black' | 'transparent' | 'auto-black' = 'transparent'
): Promise<PreparedPerceptionSource> {
	const img = await loadImageElement(dataUrl)
	const srcW = Math.max(1, img.naturalWidth)
	const srcH = Math.max(1, img.naturalHeight)
	const hasAlpha = detectImageAlpha(img)
	const plan = computePadPlan(srcW, srcH)

	if (!plan.padded) {
		return { ...plan, preparedDataUrl: dataUrl, hasAlpha }
	}

	const canvas = document.createElement('canvas')
	canvas.width = plan.padW
	canvas.height = plan.padH
	const ctx = canvas.getContext('2d')!
	if (padFill === 'black' || (padFill === 'auto-black' && !hasAlpha)) {
		ctx.fillStyle = '#000000'
		ctx.fillRect(0, 0, plan.padW, plan.padH)
	}
	ctx.imageSmoothingEnabled = false
	ctx.drawImage(img, plan.offsetX, plan.offsetY, srcW, srcH)
	return {
		...plan,
		preparedDataUrl: canvas.toDataURL('image/png'),
		hasAlpha
	}
}

export async function preparePerceptionSource(
	dataUrl: string,
	kind: 'normals' | 'depth' | 'segmentation'
): Promise<PreparedPerceptionSource> {
	return prepareAlignedSource(dataUrl, kind === 'depth' ? 'black' : 'auto-black')
}

/**
 * Computes exact target pixel dimensions for an unpadded perception map so it matches
 * the base layer's exact aspect ratio and size (capped safely at `maxEdge` for huge RAWs).
 */
export function resolvePerceptionTargetDims(
	srcW: number,
	srcH: number,
	maxEdge = 2048
): { width: number; height: number } {
	const w = Math.max(1, Math.round(srcW))
	const h = Math.max(1, Math.round(srcH))
	const longest = Math.max(w, h)
	if (longest <= maxEdge) return { width: w, height: h }
	const scale = maxEdge / longest
	return {
		width: Math.max(1, Math.round(w * scale)),
		height: Math.max(1, Math.round(h * scale))
	}
}

export async function unpadImageResult(
	imageDataUrl: string,
	prep: PreparedPerceptionSource,
	smooth = true,
	matchBaseDims = false
): Promise<{ dataUrl: string; outW: number; outH: number; unpadded: boolean }> {
	const img = await loadImageElement(imageDataUrl)
	const outW = Math.max(1, img.naturalWidth)
	const outH = Math.max(1, img.naturalHeight)
	const rect = computeUnpadRect(prep, outW, outH)
	const target = matchBaseDims ? resolvePerceptionTargetDims(prep.srcW, prep.srcH) : null

	if (!rect) {
		if (!target || (outW === target.width && outH === target.height)) {
			return { dataUrl: imageDataUrl, outW, outH, unpadded: false }
		}
		const canvas = document.createElement('canvas')
		canvas.width = target.width
		canvas.height = target.height
		const ctx = canvas.getContext('2d')!
		ctx.imageSmoothingEnabled = smooth
		ctx.drawImage(img, 0, 0, outW, outH, 0, 0, target.width, target.height)
		return {
			dataUrl: canvas.toDataURL('image/png'),
			outW: target.width,
			outH: target.height,
			unpadded: true
		}
	}

	const dstW = target ? target.width : Math.max(1, Math.round(rect.cropW))
	const dstH = target ? target.height : Math.max(1, Math.round(rect.cropH))
	const canvas = document.createElement('canvas')
	canvas.width = dstW
	canvas.height = dstH
	const ctx = canvas.getContext('2d')!
	ctx.imageSmoothingEnabled = smooth
	ctx.drawImage(img, rect.cropX, rect.cropY, rect.cropW, rect.cropH, 0, 0, dstW, dstH)
	return {
		dataUrl: canvas.toDataURL('image/png'),
		outW: dstW,
		outH: dstH,
		unpadded: true
	}
}

export async function unpadPerceptionResult(
	mapDataUrl: string,
	prep: PreparedPerceptionSource,
	kind: 'normals' | 'depth' | 'segmentation'
): Promise<{ dataUrl: string; outW: number; outH: number; unpadded: boolean }> {
	return unpadImageResult(mapDataUrl, prep, kind !== 'segmentation', true)
}

export async function autoAlignImageToSource(
	srcDataUrl: string,
	layerDataUrl: string
): Promise<{
	transform: PerceptionUvTransform
	baselineScore: number
	bestScore: number
	applied: boolean
	srcW: number
	srcH: number
	layerW: number
	layerH: number
	opaqueFraction: number
	ratioMismatch: boolean
}> {
	const [srcImg, layerImg] = await Promise.all([
		loadImageElement(srcDataUrl),
		loadImageElement(layerDataUrl)
	])
	const srcW = Math.max(1, srcImg.naturalWidth)
	const srcH = Math.max(1, srcImg.naturalHeight)
	const layerW = Math.max(1, layerImg.naturalWidth)
	const layerH = Math.max(1, layerImg.naturalHeight)

	const scale = 128 / Math.max(srcW, srcH)
	const gw = Math.max(24, Math.round(srcW * scale))
	const gh = Math.max(24, Math.round(srcH * scale))

	const rasterize = (img: HTMLImageElement): Uint8ClampedArray => {
		const c = document.createElement('canvas')
		c.width = gw
		c.height = gh
		const ctx = c.getContext('2d', { willReadFrequently: true })!
		ctx.drawImage(img, 0, 0, gw, gh)
		return ctx.getImageData(0, 0, gw, gh).data
	}

	const srcRgba = rasterize(srcImg)
	const layerRgba = rasterize(layerImg)
	const { mask: weightMask, opaqueFraction } = buildAlphaWeightMask(layerRgba, gw, gh)
	const cleanLayerRgba = opaqueFraction < 0.98 ? premultiplyTransparentRgba(layerRgba) : layerRgba

	const srcEdge = computeRgbaEdgeField(srcRgba, gw, gh, true)
	const mapEdge = computeRgbaEdgeField(cleanLayerRgba, gw, gh, true)

	const ratioMismatch = Math.abs(srcW / srcH / (layerW / layerH) - 1) > 0.025
	const seedScales: Array<[number, number]> = [
		[0.92, 0.92],
		[1.08, 1.08]
	]
	if (ratioMismatch) {
		const contain = computeAspectFitTransform(srcW, srcH, layerW, layerH, 'contain')
		const cover = computeAspectFitTransform(srcW, srcH, layerW, layerH, 'cover')
		seedScales.push([contain.scaleX, contain.scaleY], [cover.scaleX, cover.scaleY])
	}

	const flatSeeds = seedScales.flat()
	const bounds: EdgeAlignBounds = ratioMismatch
		? {
				maxOffset: 0.22,
				minScale: Math.max(0.2, Math.min(0.45, ...flatSeeds) * 0.85),
				maxScale: Math.min(3.0, Math.max(2.2, ...flatSeeds) * 1.15),
				minGain: 0.03,
				extraRefinePass: true
			}
		: {
				maxOffset: 0.14,
				minScale: 0.78,
				maxScale: 1.28,
				minGain: weightMask ? 0.045 : 0.035,
				extraRefinePass: true
			}

	const est = estimateMaskedEdgeTransform(srcEdge, mapEdge, weightMask, gw, gh, seedScales, bounds)
	return { ...est, srcW, srcH, layerW, layerH, opaqueFraction, ratioMismatch }
}

export async function autoAlignPerceptionMap(
	srcDataUrl: string,
	mapDataUrl: string,
	kind: 'normals' | 'depth' | 'segmentation'
): Promise<{
	transform: PerceptionUvTransform
	baselineScore: number
	bestScore: number
	applied: boolean
	srcW: number
	srcH: number
	mapW: number
	mapH: number
}> {
	const [srcImg, mapImg] = await Promise.all([
		loadImageElement(srcDataUrl),
		loadImageElement(mapDataUrl)
	])
	const srcW = Math.max(1, srcImg.naturalWidth)
	const srcH = Math.max(1, srcImg.naturalHeight)
	const mapW = Math.max(1, mapImg.naturalWidth)
	const mapH = Math.max(1, mapImg.naturalHeight)

	const ratioMismatch = Math.abs(srcW / srcH / (mapW / mapH) - 1) > 0.025

	// Depth maps are smooth scene-distance gradients whose Sobel edges do not match high-frequency
	// RGB textures; when aspect ratio already matches the base image, lock 1:1 to prevent edge drift.
	if (kind === 'depth' && !ratioMismatch) {
		return {
			transform: { ...DEFAULT_PERCEPTION_TRANSFORM },
			baselineScore: 1,
			bestScore: 1,
			applied: false,
			srcW,
			srcH,
			mapW,
			mapH
		}
	}

	const scale = 96 / Math.max(srcW, srcH)
	const gw = Math.max(24, Math.round(srcW * scale))
	const gh = Math.max(24, Math.round(srcH * scale))

	const rasterize = (img: HTMLImageElement): Uint8ClampedArray => {
		const c = document.createElement('canvas')
		c.width = gw
		c.height = gh
		const ctx = c.getContext('2d', { willReadFrequently: true })!
		ctx.drawImage(img, 0, 0, gw, gh)
		return ctx.getImageData(0, 0, gw, gh).data
	}

	const srcEdge = computeRgbaEdgeField(rasterize(srcImg), gw, gh, false)
	const mapEdge = computeRgbaEdgeField(rasterize(mapImg), gw, gh, kind !== 'depth')

	const seedScales: Array<[number, number]> = []
	if (ratioMismatch) {
		const contain = computeAspectFitTransform(srcW, srcH, mapW, mapH, 'contain')
		const cover = computeAspectFitTransform(srcW, srcH, mapW, mapH, 'cover')
		seedScales.push([contain.scaleX, contain.scaleY], [cover.scaleX, cover.scaleY])
	}

	const bounds: EdgeAlignBounds = ratioMismatch
		? { maxOffset: 0.25, minScale: 0.45, maxScale: 2.2, minGain: 0.03 }
		: { maxOffset: 0.035, minScale: 0.95, maxScale: 1.05, minGain: 0.12 }

	const est = estimateMaskedEdgeTransform(srcEdge, mapEdge, null, gw, gh, seedScales, bounds)
	return { ...est, srcW, srcH, mapW, mapH }
}
