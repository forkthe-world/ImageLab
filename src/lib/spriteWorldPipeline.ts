// Complete Cloverpatch World Pixel Pipeline, Head-Lock, Meadow/Fence/Windmill Assemblers & Recolor
// -----------------------------------------------------------------------------------------------
// Faithful client-side TypeScript port of sprite_creator's pixel_pipeline.py, autotile.py & recolor.py.
// Pure RGBA buffers (zero DOM dependencies) for Browser, Tauri, and Node unit tests.

import {
	flattenStyleBiblePalette,
	hexToRgb,
	normalizeHex,
	oklabDistance,
	oklabPixelToSrgb,
	quantizeToPalette,
	srgbPixelToOklab
} from './oklabPalette'
import {
	addProceduralGroundShadow,
	alignSpriteToAnchor,
	applyPixelOutline,
	cleanPixelClusters,
	cloneRgbaBuffer,
	computeBodySpineAndFoot,
	computeSmartGridCuts,
	cropRgbaRect,
	cropToAspectRatioRgba,
	despeckleBinary,
	detectGridPhase,
	downsampleToPixelGrid,
	enforceSeamlessTile,
	estimateCornerBgRgb,
	levelSeamlessTileBlobs,
	removeBackgroundRgba,
	type RgbaBuffer
} from './pixelPipeline'
import {
	alignAutotileRimRgba,
	deriveGrassThemeRgba,
	flattenAutotileCenterRgba,
	keyOuterGrassTransparentRgba,
	synthesizeInnerCornerBlockRgba,
	synthesizeVerticalStripRgba,
	type GrassThemeMeta
} from './spriteAutotile'
export type { GrassThemeMeta }
import { blitOverRgba, resizeNearestRgba } from './spriteBlueprint'
import {
	ACTIVE_CROPS,
	FENCE_ACTIVE_SLOTS,
	MEADOW_CLIFF_RECT,
	MEADOW_DECOS,
	MEADOW_GRASS_PATCH_RECT,
	MEADOW_PATH_INNER,
	MEADOW_PATH_OUTER,
	MEADOW_POND_RECT,
	MEADOW_SOIL_INNER,
	MEADOW_SOIL_OUTER,
	MEADOW_STONES,
	MEADOW_VPATH_POS,
	MEADOW_VSTREAM_POS,
	MEADOW_WATER_BRIDGE_RECT,
	type WorldPostProcessParams
} from './spriteCatalog'
import { evaluateCharacterEyesQaRgba } from './spriteWorldQa'
import type { StyleBible } from './types'

export type Box4 = [number, number, number, number]

export function makeEmptyRgba(width: number, height: number): RgbaBuffer {
	return { width, height, data: new Uint8ClampedArray(width * height * 4) }
}

/** Bilinear resize for smooth high-res intermediate fitting before nearest/mode pixel sampling. */
export function resizeBilinearRgba(src: RgbaBuffer, dstW: number, dstH: number): RgbaBuffer {
	const w = Math.max(1, Math.round(dstW))
	const h = Math.max(1, Math.round(dstH))
	if (w === src.width && h === src.height) return cloneRgbaBuffer(src)
	const out = new Uint8ClampedArray(w * h * 4)
	const sxScale = src.width / w
	const syScale = src.height / h

	for (let y = 0; y < h; y++) {
		const fy = (y + 0.5) * syScale - 0.5
		const y0 = Math.max(0, Math.min(src.height - 1, Math.floor(fy)))
		const y1 = Math.max(0, Math.min(src.height - 1, y0 + 1))
		const wy = Math.max(0, Math.min(1, fy - y0))
		for (let x = 0; x < w; x++) {
			const fx = (x + 0.5) * sxScale - 0.5
			const x0 = Math.max(0, Math.min(src.width - 1, Math.floor(fx)))
			const x1 = Math.max(0, Math.min(src.width - 1, x0 + 1))
			const wx = Math.max(0, Math.min(1, fx - x0))

			const o00 = (y0 * src.width + x0) * 4
			const o10 = (y0 * src.width + x1) * 4
			const o01 = (y1 * src.width + x0) * 4
			const o11 = (y1 * src.width + x1) * 4

			const w00 = (1 - wx) * (1 - wy)
			const w10 = wx * (1 - wy)
			const w01 = (1 - wx) * wy
			const w11 = wx * wy

			const a00 = src.data[o00 + 3]!
			const a10 = src.data[o10 + 3]!
			const a01 = src.data[o01 + 3]!
			const a11 = src.data[o11 + 3]!
			const aOut = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11

			const dOff = (y * w + x) * 4
			if (aOut > 0.5) {
				const pa00 = a00 * w00
				const pa10 = a10 * w10
				const pa01 = a01 * w01
				const pa11 = a11 * w11
				out[dOff] = Math.round(
					(src.data[o00]! * pa00 +
						src.data[o10]! * pa10 +
						src.data[o01]! * pa01 +
						src.data[o11]! * pa11) /
						aOut
				)
				out[dOff + 1] = Math.round(
					(src.data[o00 + 1]! * pa00 +
						src.data[o10 + 1]! * pa10 +
						src.data[o01 + 1]! * pa01 +
						src.data[o11 + 1]! * pa11) /
						aOut
				)
				out[dOff + 2] = Math.round(
					(src.data[o00 + 2]! * pa00 +
						src.data[o10 + 2]! * pa10 +
						src.data[o01 + 2]! * pa01 +
						src.data[o11 + 2]! * pa11) /
						aOut
				)
				out[dOff + 3] = Math.min(255, Math.round(aOut))
			}
		}
	}
	return { width: w, height: h, data: out }
}

/** Strips baked semi-transparent grey shadows from template sprites before building AI guides. */
export function stripSourceShadowRgba(src: RgbaBuffer, alphaCutoff = 200): RgbaBuffer {
	const out = cloneRgbaBuffer(src)
	for (let i = 0; i < out.data.length; i += 4) {
		if (out.data[i + 3]! < alphaCutoff) {
			out.data[i] = 0
			out.data[i + 1] = 0
			out.data[i + 2] = 0
			out.data[i + 3] = 0
		}
	}
	return out
}

/** Returns inclusive opaque bounding box [x0, y0, x1, y1] of a template or sprite buffer. */
export function sourceOpaqueBoxRgba(
	img: RgbaBuffer,
	alphaMode: 'binary' | 'soft' = 'binary'
): Box4 {
	const work = alphaMode === 'soft' ? img : stripSourceShadowRgba(img, 180)
	const thresh = alphaMode === 'soft' ? 48 : 128
	let x0 = work.width
	let y0 = work.height
	let x1 = -1
	let y1 = -1
	const scan = (t: number) => {
		for (let y = 0; y < work.height; y++) {
			for (let x = 0; x < work.width; x++) {
				if (work.data[(y * work.width + x) * 4 + 3]! >= t) {
					if (x < x0) x0 = x
					if (x > x1) x1 = x
					if (y < y0) y0 = y
					if (y > y1) y1 = y
				}
			}
		}
	}
	scan(thresh)
	if (x1 < x0 && alphaMode === 'soft') scan(12)
	if (x1 < x0) return [1, 1, Math.max(1, img.width - 2), Math.max(1, img.height - 2)]
	return [x0, y0, x1, y1]
}

/** Synthesizes N frames of $0 1px vertical breathing idle (feet strictly locked below splitRatio). */
export function synthesizeIdleBreathingFramesRgba(
	anchor: RgbaBuffer,
	frameCount = 4,
	splitRatio = 0.62
): RgbaBuffer[] {
	const { width: w, height: h, data } = anchor
	const schedule = [0, 1, 1, 0]
	let yMin = h
	let yMax = -1
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			if (data[(y * w + x) * 4 + 3]! >= 128) {
				if (y < yMin) yMin = y
				if (y > yMax) yMax = y
			}
		}
	}
	if (yMax < yMin || h < 4) {
		return Array.from({ length: frameCount }, () => cloneRgbaBuffer(anchor))
	}
	const splitY = Math.min(
		h - 1,
		Math.max(1, yMin + Math.max(3, Math.round((yMax - yMin + 1) * splitRatio)))
	)
	const frames: RgbaBuffer[] = []
	for (let i = 0; i < frameCount; i++) {
		const dy = schedule[i % schedule.length]!
		if (dy === 0) {
			frames.push(cloneRgbaBuffer(anchor))
			continue
		}
		const out = makeEmptyRgba(w, h)
		// Lower body / feet locked in place
		for (let y = splitY; y < h; y++) {
			out.data.set(data.subarray(y * w * 4, (y + 1) * w * 4), y * w * 4)
		}
		// Upper body + head lowered by 1px
		for (let y = 0; y < splitY; y++) {
			const ny = y + 1
			if (ny >= h) continue
			for (let x = 0; x < w; x++) {
				const sOff = (y * w + x) * 4
				if (data[sOff + 3]! >= 128) {
					const dOff = (ny * w + x) * 4
					out.data[dOff] = data[sOff]!
					out.data[dOff + 1] = data[sOff + 1]!
					out.data[dOff + 2] = data[sOff + 2]!
					out.data[dOff + 3] = data[sOff + 3]!
				}
			}
		}
		frames.push(out)
	}
	return frames
}

/**
 * Rigidly locks the chibi head/hat from the approved turnaround view onto an animation frame
 * (walk/run/pickup) so faces/eyes NEVER boil or melt between frames.
 */
export function applyTurnaroundHeadLockRgba(
	frame: RgbaBuffer,
	anchor: RgbaBuffer,
	headRatio = 0.58,
	maxDownDy = 1
): RgbaBuffer {
	const { width: fw, height: fh } = frame
	const { width: aw, height: ah } = anchor

	let fHas = false
	let aHas = false
	for (let i = 3; i < frame.data.length; i += 4) {
		if (frame.data[i]! >= 128) {
			fHas = true
			break
		}
	}
	for (let i = 3; i < anchor.data.length; i += 4) {
		if (anchor.data[i]! >= 128) {
			aHas = true
			break
		}
	}
	if (!fHas || !aHas) return cloneRgbaBuffer(frame)

	const aSp = computeBodySpineAndFoot(anchor)
	const fSp = computeBodySpineAndFoot(frame)
	const aNeckY = Math.min(ah, aSp.topY + Math.max(4, Math.round(aSp.coreHeight * headRatio)))

	const baseX = aw !== fw ? Math.floor((fw - aw) / 2) : 0
	const dx = baseX + Math.max(-1, Math.min(1, Math.round(fSp.spineX - (aSp.spineX + baseX))))
	const baseY = ah !== fh ? fSp.footY - aSp.footY : 0
	const rawDy = fSp.topY - (aSp.topY + baseY)
	const minDy = Math.max(-1, -(aSp.topY + baseY))
	const clampedDy = Math.max(minDy, Math.min(maxDownDy, rawDy))

	let dy = baseY + clampedDy
	if (maxDownDy === 1) {
		let bestDy = clampedDy
		let bestKey: [number, number, number] | null = null
		for (const cand of [-1, 0, 1]) {
			if (aSp.topY + baseY + cand < 0) continue
			const shiftY = baseY + cand
			const bandH = Math.max(1, Math.min(fh, aNeckY + shiftY))
			let xorErr = 0
			for (let y = 0; y < bandH; y++) {
				const ay = y - shiftY
				for (let x = 0; x < fw; x++) {
					const ax = x - dx
					const projOn =
						ay >= 0 &&
						ay < aNeckY &&
						ax >= 0 &&
						ax < aw &&
						anchor.data[(ay * aw + ax) * 4 + 3]! >= 128
					const frameOn = frame.data[(y * fw + x) * 4 + 3]! >= 128
					if (projOn !== frameOn) xorErr++
				}
			}
			const key: [number, number, number] = [xorErr, Math.abs(cand - clampedDy), Math.abs(cand)]
			if (
				!bestKey ||
				key[0] < bestKey[0] ||
				(key[0] === bestKey[0] &&
					(key[1] < bestKey[1] || (key[1] === bestKey[1] && key[2] < bestKey[2])))
			) {
				bestKey = key
				bestDy = cand
			}
		}
		dy = baseY + bestDy
	}

	const out = cloneRgbaBuffer(frame)
	const fNeckY = Math.max(0, Math.min(fh, aNeckY + dy))

	// Clear any residual AI hair/hat pixels above the neck line
	for (let y = 0; y < fNeckY; y++) {
		out.data.fill(0, y * fw * 4, (y + 1) * fw * 4)
	}

	// Copy rigid anchor head
	const sy0 = Math.max(0, -dy)
	const sy1 = Math.min(aNeckY, fh - dy)
	const sx0 = Math.max(0, -dx)
	const sx1 = Math.min(aw, fw - dx)
	for (let sy = sy0; sy < sy1; sy++) {
		for (let sx = sx0; sx < sx1; sx++) {
			const sOff = (sy * aw + sx) * 4
			if (anchor.data[sOff + 3]! >= 128) {
				const dOff = ((sy + dy) * fw + (sx + dx)) * 4
				out.data[dOff] = anchor.data[sOff]!
				out.data[dOff + 1] = anchor.data[sOff + 1]!
				out.data[dOff + 2] = anchor.data[sOff + 2]!
				out.data[dOff + 3] = anchor.data[sOff + 3]!
			}
		}
	}

	// Fill any 1px neck gap on upward bounce
	if (dy < baseY && fNeckY > 0 && fNeckY < fh - 1) {
		for (let gx = 0; gx < fw; gx++) {
			const curOff = (fNeckY * fw + gx) * 4
			const upOff = ((fNeckY - 1) * fw + gx) * 4
			const dnOff = ((fNeckY + 1) * fw + gx) * 4
			if (
				out.data[curOff + 3]! < 128 &&
				out.data[upOff + 3]! >= 128 &&
				out.data[dnOff + 3]! >= 128
			) {
				const ax = gx - dx
				if (ax >= 0 && ax < aw && aNeckY < ah && anchor.data[(aNeckY * aw + ax) * 4 + 3]! >= 128) {
					const aOff = (aNeckY * aw + ax) * 4
					out.data[curOff] = anchor.data[aOff]!
					out.data[curOff + 1] = anchor.data[aOff + 1]!
					out.data[curOff + 2] = anchor.data[aOff + 2]!
					out.data[curOff + 3] = anchor.data[aOff + 3]!
				} else {
					out.data[curOff] = out.data[upOff]!
					out.data[curOff + 1] = out.data[upOff + 1]!
					out.data[curOff + 2] = out.data[upOff + 2]!
					out.data[curOff + 3] = out.data[upOff + 3]!
				}
			}
		}
	}

	return out
}

/** Isolates the right-hand target sprite/grid from a co-scaled stage using the cleanest chroma valley. */
export function extractContextTargetRgba(
	rawImg: RgbaBuffer,
	targetRoi: readonly [number, number, number, number],
	chromaKeyHex?: string | null,
	stageLogicalSize?: readonly [number, number] | null,
	forGrid = false
): RgbaBuffer {
	const work = stageLogicalSize
		? cropToAspectRatioRgba(rawImg, stageLogicalSize[0], stageLogicalSize[1])
		: rawImg
	const { width: w, height: h, data } = work
	const [rx0, ry0, rx1, ry1] = targetRoi
	const bgRgb = estimateCornerBgRgb(work, chromaKeyHex ?? undefined)
	const bgLab = srgbPixelToOklab(bgRgb[0], bgRgb[1], bgRgb[2])

	const isBg = new Uint8Array(w * h)
	for (let i = 0; i < w * h; i++) {
		const [L, a, b] = srgbPixelToOklab(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!)
		if (oklabDistance(L, a, b, bgLab[0], bgLab[1], bgLab[2]) <= 0.16 || data[i * 4 + 3]! < 24) {
			isBg[i] = 1
		}
	}

	const tx0 = Math.max(0, Math.min(w - 1, Math.round(rx0 * w)))
	const ty0 = Math.max(0, Math.min(h - 1, Math.round(ry0 * h)))
	const tx1 = Math.max(1, Math.min(w, Math.round(rx1 * w)))
	const ty1 = Math.max(1, Math.min(h, Math.round(ry1 * h)))

	const bandX0 = Math.max(1, Math.round((rx0 - (forGrid ? 0.055 : 0.14)) * w))
	const bandX1 = Math.min(w - 2, Math.round((rx0 + (forGrid ? 0.02 : 0.1)) * w))

	let splitX = tx0
	if (bandX1 > bandX0) {
		const ratios: number[] = []
		let maxR = -1
		for (let x = bandX0; x < bandX1; x++) {
			let cnt = 0
			for (let y = 0; y < h; y++) if (isBg[y * w + x]) cnt++
			const r = cnt / h
			ratios.push(r)
			if (r > maxR) maxR = r
		}
		const cands: number[] = []
		for (let i = 0; i < ratios.length; i++) {
			if (ratios[i]! >= maxR - 0.01) cands.push(bandX0 + i)
		}
		if (cands.length > 0) {
			if (forGrid) {
				const leftOrEq = cands.filter((x) => x <= tx0)
				splitX =
					leftOrEq.length > 0
						? leftOrEq[leftOrEq.length - 1]!
						: cands.reduce((b, c) => (Math.abs(c - tx0) < Math.abs(b - tx0) ? c : b))
			} else {
				// Pick center of widest clean chroma valley
				const runs: number[][] = []
				for (const x of cands) {
					const last = runs[runs.length - 1]
					if (last && last[last.length - 1]! + 1 === x) last.push(x)
					else runs.push([x])
				}
				const bestRun = runs.reduce((best, run) => {
					if (run.length !== best.length) return run.length > best.length ? run : best
					const mRun = run.reduce((s, v) => s + v, 0) / run.length
					const mBest = best.reduce((s, v) => s + v, 0) / best.length
					return Math.abs(mRun - tx0) < Math.abs(mBest - tx0) ? run : best
				})
				splitX = Math.round(bestRun.reduce((s, v) => s + v, 0) / bestRun.length)
			}
		}
	}

	if (!forGrid) {
		const cx0 = Math.max(0, Math.min(w - 4, splitX))
		return cropRgbaRect(work, cx0, 0, w, h)
	}

	const colAllBg = (x: number, yA: number, yB: number) => {
		for (let y = yA; y < yB; y++) if (!isBg[y * w + x]) return false
		return true
	}
	const rowAllBg = (y: number, xA: number, xB: number) => {
		for (let x = xA; x < xB; x++) if (!isBg[y * w + x]) return false
		return true
	}

	let cx0 =
		tx0 === 0 || colAllBg(tx0 - 1, Math.max(0, ty0), Math.min(h, ty1)) ? tx0 : Math.min(tx0, splitX)
	let cy0 = ty0
	let cx1 = tx1
	let cy1 = ty1
	const pad = Math.max(2, Math.round(0.008 * Math.max(w, h)))

	if (cy0 > 0 && !rowAllBg(cy0 - 1, cx0, cx1)) {
		while (cy0 > 0 && !rowAllBg(cy0 - 1, cx0, cx1)) cy0--
		cy0 = Math.max(0, cy0 - pad)
	}
	if (cy1 < h && !rowAllBg(cy1, cx0, cx1)) {
		while (cy1 < h && !rowAllBg(cy1, cx0, cx1)) cy1++
		cy1 = Math.min(h, cy1 + pad)
	}
	if (cx1 < w && !colAllBg(cx1, cy0, cy1)) {
		while (cx1 < w && !colAllBg(cx1, cy0, cy1)) cx1++
		cx1 = Math.min(w, cx1 + pad)
	}
	if (cx0 > splitX && !colAllBg(cx0 - 1, cy0, cy1)) {
		while (cx0 > splitX && !colAllBg(cx0 - 1, cy0, cy1)) cx0--
	}

	if (cx1 <= cx0 + 4 || cy1 <= cy0 + 4) return work
	return cropRgbaRect(work, cx0, cy0, cx1, cy1)
}

/** Fits a high-res matted sprite tightly into its template source bounds before pixel downsampling. */
export function fitHighresToSourceBoundsRgba(
	rgbaHd: RgbaBuffer,
	targetW: number,
	targetH: number,
	sourceBox: Box4 | null,
	fitMode: 'canvas' | 'fit_source' | 'fit_height' = 'canvas',
	fitScale = 1.0,
	anchorBottomY?: number | null,
	alphaMode: 'binary' | 'soft' = 'binary',
	minTopMarginPx = 1
): RgbaBuffer {
	if (fitMode === 'canvas') return rgbaHd
	const box = sourceOpaqueBoxRgba(rgbaHd, alphaMode)
	const [x0, y0, x1Inc, y1Inc] = box
	const x1 = x1Inc + 1
	const y1 = y1Inc + 1
	const cropW = Math.max(1, x1 - x0)
	const cropH = Math.max(1, y1 - y0)

	let srcW: number
	let srcH: number
	let centerX: number
	let baseY: number
	if (sourceBox) {
		const [sx0, sy0, sx1, sy1] = sourceBox
		srcW = Math.max(4, sx1 - sx0 + 1)
		srcH = Math.max(4, sy1 - sy0 + 1)
		centerX = (sx0 + sx1 + 1) * 0.5
		baseY = (anchorBottomY ?? sy1) + 1
	} else {
		srcW = Math.max(4, Math.round(targetW * 0.84))
		srcH = Math.max(4, Math.round(targetH * 0.86))
		centerX = targetW * 0.5
		baseY = anchorBottomY !== null && anchorBottomY !== undefined ? anchorBottomY + 1 : targetH - 1
	}

	const desW = srcW * fitScale
	const desH = srcH * fitScale
	const maxW = targetW >= 6 ? Math.max(4, targetW - 2) : targetW
	const maxH = targetH >= 6 ? Math.max(4, targetH - 2) : targetH
	let s =
		fitMode === 'fit_height'
			? Math.min(desH / cropH, maxW / cropW)
			: Math.min(desH / cropH, (desW * 1.15) / cropW, maxW / cropW, maxH / cropH)
	if (fitMode === 'fit_height' && fitScale <= 1.15 && minTopMarginPx > 0 && targetH >= 6) {
		s = Math.min(s, maxH / cropH)
	}

	const newW = Math.max(1, cropW * s)
	const newH = Math.max(1, cropH * s)
	const workScale = Math.max(4, Math.min(16, Math.round(cropH / Math.max(1, newH))))
	const canvasW = targetW * workScale
	const canvasH = targetH * workScale
	const rw = Math.max(1, Math.round(newW * workScale))
	const rh = Math.max(1, Math.round(newH * workScale))

	const cropped = cropRgbaRect(rgbaHd, x0, y0, x1, y1)
	const resized =
		alphaMode === 'soft' || rw < cropW
			? resizeBilinearRgba(cropped, rw, rh)
			: resizeNearestRgba(cropped, rw, rh)

	let dx = Math.round(centerX * workScale - rw * 0.5)
	let dy = Math.round(baseY * workScale - rh)
	if (fitScale <= 1.15 && rw <= canvasW - 2 * workScale) {
		dx = Math.max(workScale, Math.min(canvasW - rw - workScale, dx))
	} else {
		dx = Math.max(0, Math.min(canvasW - rw, dx))
	}
	if (fitScale <= 1.15 && minTopMarginPx > 0 && rh <= canvasH - workScale * minTopMarginPx) {
		dy = Math.max(workScale * minTopMarginPx, Math.min(canvasH - rh, dy))
	} else {
		dy = Math.max(0, Math.min(canvasH - rh, dy))
	}

	const out = makeEmptyRgba(canvasW, canvasH)
	blitOverRgba(out, resized, dx, dy)
	return out
}

function percentileNum(vals: number[], pct: number): number {
	const s = vals.slice().sort((a, b) => a - b)
	const pos = ((s.length - 1) * pct) / 100
	const lo = Math.floor(pos)
	const hi = Math.min(s.length - 1, Math.ceil(pos))
	return s[lo]! * (1 - (pos - lo)) + s[hi]! * (pos - lo)
}

/** Applies uniform scale & spine/foot anchor across an animation row, soft-clamping body-spine outlier scale drift. */
export function scaleRowUniformToHeightRgba(
	rowHdCells: RgbaBuffer[],
	cellW: number,
	cellH: number,
	targetHPx: number,
	cellAnchor?: readonly [number, number] | null,
	fitScale = 1.0,
	useBodySpine = false
): RgbaBuffer[] {
	const boxes: Array<Box4 | null> = []
	const anchorsLocal: Array<[number, number] | null> = []
	const cellRefHeights: Array<number | null> = []
	const refHeights: number[] = []
	const heights: number[] = []
	const widths: number[] = []

	for (const cell of rowHdCells) {
		let x0 = cell.width
		let y0 = cell.height
		let x1 = -1
		let y1 = -1
		for (let y = 0; y < cell.height; y++) {
			for (let x = 0; x < cell.width; x++) {
				if (cell.data[(y * cell.width + x) * 4 + 3]! >= 128) {
					if (x < x0) x0 = x
					if (x > x1) x1 = x
					if (y < y0) y0 = y
					if (y > y1) y1 = y
				}
			}
		}
		if (x1 < x0) {
			boxes.push(null)
			anchorsLocal.push(null)
			cellRefHeights.push(null)
			continue
		}
		const b: Box4 = [x0, y0, x1 + 1, y1 + 1]
		boxes.push(b)
		const cw = Math.max(1, b[2] - b[0])
		const ch = Math.max(1, b[3] - b[1])
		widths.push(cw)
		heights.push(ch)
		if (useBodySpine) {
			const sub = cropRgbaRect(cell, b[0], b[1], b[2], b[3])
			const sp = computeBodySpineAndFoot(sub)
			anchorsLocal.push([sp.spineX, sp.footY + 1])
			refHeights.push(sp.coreHeight)
			cellRefHeights.push(sp.coreHeight)
		} else {
			anchorsLocal.push([cw * 0.5, ch])
			refHeights.push(ch)
			cellRefHeights.push(ch)
		}
	}

	if (heights.length === 0) return rowHdCells
	const pct = useBodySpine && cellW > 35 ? 50 : 75
	const refHdH = percentileNum(refHeights, pct)
	const maxHdH = Math.max(...heights)
	const maxHdW = Math.max(...widths)
	const desH = Math.max(4, targetHPx * fitScale)
	const sRow = Math.min(
		desH / Math.max(1, refHdH),
		(cellH - 1) / Math.max(1, maxHdH),
		(cellW - 1) / Math.max(1, maxHdW)
	)

	const workScale = Math.max(4, Math.min(16, Math.round(refHdH / Math.max(1, refHdH * sRow))))
	const canvasW = cellW * workScale
	const canvasH = cellH * workScale
	const centerX = cellAnchor ? cellAnchor[0] + 0.5 : cellW * 0.5
	const baseY = cellAnchor ? cellAnchor[1] + 1 : cellH - 1

	return rowHdCells.map((cell, idx) => {
		const box = boxes[idx]
		const loc = anchorsLocal[idx]
		const cellRefH = cellRefHeights[idx]
		if (!box || !loc) return makeEmptyRgba(canvasW, canvasH)
		const cropW = Math.max(1, box[2] - box[0])
		const cropH = Math.max(1, box[3] - box[1])
		let sCell = sRow
		if (useBodySpine && cellRefH && refHdH > 0) {
			const frameRatio = cellRefH / refHdH
			if (frameRatio > 1.08 || frameRatio < 0.92) {
				const clampedRatio = Math.max(0.92, Math.min(1.08, frameRatio))
				sCell = Math.min(
					sRow * (clampedRatio / frameRatio),
					(cellH - 1) / cropH,
					(cellW - 1) / cropW
				)
			}
		}
		const rw = Math.max(1, Math.round(cropW * sCell * workScale))
		const rh = Math.max(1, Math.round(cropH * sCell * workScale))
		const cropped = cropRgbaRect(cell, box[0], box[1], box[2], box[3])
		const resized =
			rw >= cropW ? resizeNearestRgba(cropped, rw, rh) : resizeBilinearRgba(cropped, rw, rh)
		const axScaled = loc[0] * sCell * workScale
		const ayScaled = loc[1] * sCell * workScale
		const dx = Math.max(0, Math.min(canvasW - rw, Math.round(centerX * workScale - axScaled)))
		const dy = Math.max(0, Math.min(canvasH - rh, Math.round(baseY * workScale - ayScaled)))
		const out = makeEmptyRgba(canvasW, canvasH)
		blitOverRgba(out, resized, dx, dy)
		return out
	})
}

/** Strips stray 1-2px full-width baseline/floor strokes drawn by AI beneath character feet. */
export function stripStrayFloorLineRgba(src: RgbaBuffer): RgbaBuffer {
	const { width: w, height: h, data } = src
	if (w < 24 || h < 8) return src
	let y1 = -1
	for (let y = h - 1; y >= 0; y--) {
		for (let x = 0; x < w; x++) {
			if (data[(y * w + x) * 4 + 3]! >= 128) {
				y1 = y
				break
			}
		}
		if (y1 >= 0) break
	}
	if (y1 < 3) return src

	const minBarLen = Math.max(22, Math.round(w * 0.65))
	const rowInfo = (y: number): { count: number; maxRun: number } => {
		if (y < 0 || y >= h) return { count: 0, maxRun: 0 }
		let count = 0
		let curRun = 0
		let maxRun = 0
		for (let x = 0; x < w; x++) {
			if (data[(y * w + x) * 4 + 3]! >= 128) {
				count++
				curRun++
				if (curRun > maxRun) maxRun = curRun
			} else {
				curRun = 0
			}
		}
		return { count, maxRun }
	}

	const barRows: number[] = []
	for (let y = y1; y >= Math.max(2, y1 - 1); y--) {
		const cur = rowInfo(y)
		if (cur.maxRun >= minBarLen) {
			const above2 = rowInfo(y - 2)
			if (above2.count <= cur.maxRun * 0.55) {
				barRows.push(y)
			}
		}
	}
	if (barRows.length === 0) return src

	const out = cloneRgbaBuffer(src)
	const highestBar = Math.min(...barRows)
	const refRow = Math.max(0, highestBar - 2)
	for (const y of barRows) {
		for (let x = 0; x < w; x++) {
			const off = (y * w + x) * 4
			if (out.data[off + 3]! < 128) continue
			const refOpaque = src.data[(refRow * w + x) * 4 + 3]! >= 128
			const directAboveOpaque =
				y > 0 && !barRows.includes(y - 1) && src.data[((y - 1) * w + x) * 4 + 3]! >= 128
			if (!refOpaque && !directAboveOpaque) {
				out.data[off] = 0
				out.data[off + 1] = 0
				out.data[off + 2] = 0
				out.data[off + 3] = 0
			}
		}
	}
	return out
}

/** Scales all frames of a VFX strip with one common scale & linear horizontal pitch. */
export function scaleVfxStripUniformRgba(
	rgbaFull: RgbaBuffer,
	xCuts: readonly number[],
	cellW: number,
	cellH: number,
	srcUnionBox: Box4 | null,
	fitScale = 1.0,
	alphaMode: 'binary' | 'soft' = 'soft'
): RgbaBuffer[] {
	const cols = Math.max(1, xCuts.length - 1)
	const { width: iw, height: ih, data } = rgbaFull
	const thresh = alphaMode === 'soft' ? 48 : 128

	let minY = ih
	let maxY = -1
	const scanY = (t: number) => {
		for (let y = 0; y < ih; y++) {
			for (let x = 0; x < iw; x++) {
				if (data[(y * iw + x) * 4 + 3]! >= t) {
					if (y < minY) minY = y
					if (y > maxY) maxY = y
				}
			}
		}
	}
	scanY(thresh)
	if (maxY < minY && alphaMode === 'soft') scanY(12)
	if (maxY < minY) return Array.from({ length: cols }, () => makeEmptyRgba(cellW * 4, cellH * 4))

	const gy0 = Math.max(0, minY - 2)
	const gy1 = Math.min(ih, maxY + 3)
	const unionH = Math.max(1, gy1 - gy0)

	const validCs: number[] = []
	const validMids: number[] = []
	const frameSpans: Array<[number, number] | null> = []

	for (let c = 0; c < cols; c++) {
		const px0 = xCuts[c]!
		const px1 = xCuts[c + 1]!
		let fxMin = iw
		let fxMax = -1
		for (let y = gy0; y < gy1; y++) {
			for (let x = px0; x < px1; x++) {
				if (data[(y * iw + x) * 4 + 3]! >= thresh) {
					if (x < fxMin) fxMin = x
					if (x > fxMax) fxMax = x
				}
			}
		}
		if (fxMax < fxMin) {
			frameSpans.push(null)
		} else {
			frameSpans.push([fxMin, fxMax + 1])
			validCs.push(c)
			validMids.push(0.5 * (fxMin + fxMax + 1))
		}
	}

	let slope = iw / cols
	let intercept = slope * 0.5
	if (validCs.length >= 2) {
		const meanC = validCs.reduce((s, v) => s + v, 0) / validCs.length
		const meanM = validMids.reduce((s, v) => s + v, 0) / validMids.length
		let num = 0
		let den = 0
		for (let i = 0; i < validCs.length; i++) {
			const dc = validCs[i]! - meanC
			num += dc * (validMids[i]! - meanM)
			den += dc * dc
		}
		if (den > 1e-6) {
			slope = num / den
			intercept = meanM - slope * meanC
		}
	} else if (validCs.length === 1) {
		intercept = validMids[0]! - slope * validCs[0]!
	}

	let maxHalfW = 1
	for (let c = 0; c < cols; c++) {
		const sp = frameSpans[c]
		if (!sp) continue
		const latCx = intercept + slope * c
		maxHalfW = Math.max(maxHalfW, Math.abs(sp[0] - latCx), Math.abs(sp[1] - latCx))
	}
	const unionW = Math.max(2, maxHalfW * 2)

	const srcW = srcUnionBox
		? Math.max(4, srcUnionBox[2] - srcUnionBox[0] + 1)
		: Math.max(4, cellW - 2)
	const srcH = srcUnionBox
		? Math.max(4, srcUnionBox[3] - srcUnionBox[1] + 1)
		: Math.max(4, cellH - 2)
	const centerX = srcUnionBox ? (srcUnionBox[0] + srcUnionBox[2] + 1) * 0.5 : cellW * 0.5
	const baseY = srcUnionBox ? srcUnionBox[3] + 1 : cellH - 1

	const maxW = cellW < 8 ? cellW : cellW - 1
	const maxH = cellH < 8 ? cellH : cellH - 1
	const sStrip = Math.min(
		(srcH * fitScale) / unionH,
		(srcW * 1.15 * fitScale) / unionW,
		maxW / unionW,
		maxH / unionH
	)
	const workScale = Math.max(4, Math.min(16, Math.round(unionH / Math.max(1, unionH * sStrip))))
	const canvasW = cellW * workScale
	const canvasH = cellH * workScale
	const rh = Math.max(1, Math.round(unionH * sStrip * workScale))
	const dy = Math.max(0, Math.min(canvasH - rh, Math.round(baseY * workScale - rh)))

	const outCells: RgbaBuffer[] = []
	for (let c = 0; c < cols; c++) {
		const px0 = xCuts[c]!
		const px1 = xCuts[c + 1]!
		const span = frameSpans[c]
		if (!span || px1 <= px0) {
			outCells.push(makeEmptyRgba(canvasW, canvasH))
			continue
		}
		const gx0 = Math.max(px0, span[0] - 1)
		const gx1 = Math.min(px1, span[1] + 1)
		const crop = cropRgbaRect(rgbaFull, gx0, gy0, gx1, gy1)
		const rw = Math.max(1, Math.round((gx1 - gx0) * sStrip * workScale))
		const resized = resizeBilinearRgba(crop, rw, rh)
		const latCx = intercept + slope * c
		const offsetXHd = gx0 - latCx
		const dx = Math.max(
			0,
			Math.min(canvasW - rw, Math.round((centerX + offsetXHd * sStrip) * workScale))
		)
		const out = makeEmptyRgba(canvasW, canvasH)
		blitOverRgba(out, resized, dx, dy)
		outCells.push(out)
	}
	return outCells
}

function resolveWorldOutline(
	params: WorldPostProcessParams,
	bible?: StyleBible | null
): { mode: 'tinted_dark' | 'pure_black' | 'none'; hex: string } {
	if (params.outlineThickness <= 0) return { mode: 'none', hex: '#1f1a24' }
	const bibleMode = bible?.outlineStyle ?? 'tinted_dark'
	const bibleHex = bible?.outlineColor ?? '#1f1a24'
	const mode = params.outlineOverride === 'bible' ? bibleMode : params.outlineOverride
	return { mode, hex: bibleHex }
}

/** Full single-sprite deterministic pipeline (HD raw -> pixel-perfect RGBA). */
export function processWorldSingleSpriteRgba(
	rawImg: RgbaBuffer,
	targetW: number,
	targetH: number,
	params: WorldPostProcessParams,
	bible: StyleBible | undefined | null,
	opts: {
		hasTransparentBg?: boolean
		chromaKeyHex?: string | null
		isSeamless?: boolean
		targetRoi?: readonly [number, number, number, number] | null
		stageLogicalSize?: readonly [number, number] | null
		sourceBox?: Box4 | null
	} = {}
): RgbaBuffer {
	const hasTransparentBg = opts.hasTransparentBg ?? true
	const workImg = opts.targetRoi
		? extractContextTargetRgba(
				rawImg,
				opts.targetRoi,
				opts.chromaKeyHex,
				opts.stageLogicalSize,
				false
			)
		: rawImg

	let arr =
		hasTransparentBg && params.fitMode !== 'canvas'
			? workImg
			: cropToAspectRatioRgba(workImg, targetW, targetH)

	if (hasTransparentBg) {
		const bgRgb = estimateCornerBgRgb(arr, opts.chromaKeyHex ?? undefined)
		arr = removeBackgroundRgba(
			arr,
			bgRgb,
			params.bgTolerance,
			params.alphaMode,
			params.defringeStrength,
			true
		)
		if (params.fitMode !== 'canvas') {
			arr = fitHighresToSourceBoundsRgba(
				arr,
				targetW,
				targetH,
				opts.sourceBox ?? null,
				params.fitMode,
				params.fitScale,
				null,
				params.alphaMode
			)
		}
	}

	let ox = 0
	let oy = 0
	if (params.autoPhase) {
		const [gx, gy] = detectGridPhase(arr, targetW, targetH)
		ox = gx
		oy = gy
	}
	ox = Math.max(-0.5, Math.min(0.5, ox + params.gridOffsetX))
	oy = Math.max(-0.5, Math.min(0.5, oy + params.gridOffsetY))

	let px = downsampleToPixelGrid(
		arr,
		targetW,
		targetH,
		params.scaleMethod,
		ox,
		oy,
		hasTransparentBg ? params.alphaMode : 'binary',
		hasTransparentBg ? params.alphaThreshold : 1
	)

	if (!hasTransparentBg) {
		for (let i = 3; i < px.data.length; i += 4) px.data[i] = 255
		if (opts.isSeamless && params.flattenTileCenter) {
			px = levelSeamlessTileBlobs(px, 0.55)
		}
		if (opts.isSeamless && params.seamlessBlend > 0) {
			px = enforceSeamlessTile(px, params.seamlessBlend)
		}
	}

	if (hasTransparentBg && params.alphaMode === 'binary') {
		if (params.despeckle) px = despeckleBinary(px)
		if (params.clusterClean > 0) px = cleanPixelClusters(px, params.clusterClean)
	}

	const palette = bible ? flattenStyleBiblePalette(bible) : []
	if (params.paletteLock && palette.length > 0 && params.paletteStrength > 0) {
		const q = quantizeToPalette(
			px.data,
			px.width,
			px.height,
			palette,
			params.paletteStrength,
			params.ditherMode
		)
		px = { width: px.width, height: px.height, data: q }
	}

	if (hasTransparentBg && params.alphaMode === 'binary') {
		const { mode, hex } = resolveWorldOutline(params, bible)
		if (mode !== 'none') px = applyPixelOutline(px, mode, hex)
		if (params.addShadow) {
			px = addProceduralGroundShadow(px, bible?.outlineColor || '#221a18', params.shadowOpacity)
		}
	}

	return px
}

/** Full multi-cell grid pipeline (turnarounds, player/NPC/animal anim strips, crops, decos, VFX). */
export function processWorldCellGridRgba(
	rawImg: RgbaBuffer,
	cols: number,
	rows: number,
	cellW: number,
	cellH: number,
	params: WorldPostProcessParams,
	bible: StyleBible | undefined | null,
	opts: {
		chromaKeyHex?: string | null
		guidePaddingPx?: number
		cellAnchor?: readonly [number, number] | null
		maxAnchorShift?: number
		targetRoi?: readonly [number, number, number, number] | null
		stageLogicalSize?: readonly [number, number] | null
		cellSourceBoxes?: readonly Box4[] | null
		rowTargetHeights?: readonly number[] | null
		useBodySpine?: boolean
		uniformVfxUnionBox?: Box4 | null
		rowHeadAnchors?: ReadonlyArray<RgbaBuffer | null> | null
		headLockRatio?: number
		headLockMaxDownDy?: number
		alignFrontEyePhase?: boolean
	} = {}
): { grid: RgbaBuffer[][]; avgDrift: [number, number] | null } {
	const padPx = opts.guidePaddingPx ?? 0
	const logicalW = cols * cellW + (cols + 1) * padPx
	const logicalH = rows * cellH + (rows + 1) * padPx

	const workImg = opts.targetRoi
		? extractContextTargetRgba(
				rawImg,
				opts.targetRoi,
				opts.chromaKeyHex,
				opts.stageLogicalSize,
				true
			)
		: rawImg

	const useUniformVfx = Boolean(opts.uniformVfxUnionBox && rows === 1)
	const cropped =
		opts.targetRoi || useUniformVfx ? workImg : cropToAspectRatioRgba(workImg, logicalW, logicalH)
	const bgRgb = estimateCornerBgRgb(cropped, opts.chromaKeyHex ?? undefined)
	const { xCuts, yCuts } = computeSmartGridCuts(
		cropped,
		bgRgb,
		cols,
		rows,
		cellW,
		cellH,
		padPx,
		params.bgTolerance
	)

	const palette = bible ? flattenStyleBiblePalette(bible) : []
	const { mode: outlineMode, hex: outlineHex } = resolveWorldOutline(params, bible)
	const grid: RgbaBuffer[][] = []
	const drifts: Array<[number, number]> = []

	for (let r = 0; r < rows; r++) {
		let rowHdCells: RgbaBuffer[]
		let useRowScale = false

		if (useUniformVfx) {
			const rgbaFull = removeBackgroundRgba(
				cropped,
				bgRgb,
				params.bgTolerance,
				params.alphaMode,
				params.defringeStrength,
				true
			)
			rowHdCells = scaleVfxStripUniformRgba(
				rgbaFull,
				xCuts,
				cellW,
				cellH,
				opts.uniformVfxUnionBox ?? null,
				params.fitScale,
				params.alphaMode
			)
			useRowScale = true
		} else {
			const py0 = rows > 1 ? yCuts[r]! : 0
			const py1 = rows > 1 ? yCuts[r + 1]! : cropped.height
			rowHdCells = []
			for (let c = 0; c < cols; c++) {
				const cellRaw = cropRgbaRect(cropped, xCuts[c]!, py0, xCuts[c + 1]!, py1)
				rowHdCells.push(
					removeBackgroundRgba(
						cellRaw,
						bgRgb,
						params.bgTolerance,
						params.alphaMode,
						params.defringeStrength,
						true
					)
				)
			}

			const targetH = opts.rowTargetHeights?.[r] ?? 0
			useRowScale = targetH > 0 && params.alphaMode === 'binary' && params.fitMode !== 'canvas'
			if (useRowScale) {
				rowHdCells = scaleRowUniformToHeightRgba(
					rowHdCells,
					cellW,
					cellH,
					targetH,
					opts.cellAnchor,
					params.fitScale,
					Boolean(opts.useBodySpine)
				)
			}
		}

		const rowImgs: RgbaBuffer[] = []
		for (let c = 0; c < cols; c++) {
			let cellArr = rowHdCells[c]!
			if (!useRowScale && params.fitMode !== 'canvas') {
				const sBox = opts.cellSourceBoxes?.[r * cols + c] ?? null
				cellArr = fitHighresToSourceBoundsRgba(
					cellArr,
					cellW,
					cellH,
					sBox,
					params.fitMode,
					params.fitScale,
					opts.cellAnchor ? opts.cellAnchor[1] : null,
					params.alphaMode
				)
			}

			let ox = 0
			let oy = 0
			if (params.autoPhase && !useUniformVfx && !useRowScale) {
				const [gx, gy] = detectGridPhase(cellArr, cellW, cellH)
				ox = gx
				oy = gy
			}
			ox = Math.max(-0.5, Math.min(0.5, ox + params.gridOffsetX))
			oy = Math.max(-0.5, Math.min(0.5, oy + params.gridOffsetY))

			const renderCell = (offX: number, offY: number): RgbaBuffer => {
				let cand = downsampleToPixelGrid(
					cellArr,
					cellW,
					cellH,
					params.scaleMethod,
					offX,
					offY,
					params.alphaMode,
					params.alphaThreshold
				)
				if (params.alphaMode === 'binary') {
					if (params.despeckle) cand = despeckleBinary(cand)
					if (params.clusterClean > 0) cand = cleanPixelClusters(cand, params.clusterClean)
				}
				if (params.paletteLock && palette.length > 0 && params.paletteStrength > 0) {
					const q = quantizeToPalette(
						cand.data,
						cand.width,
						cand.height,
						palette,
						params.paletteStrength,
						params.ditherMode
					)
					cand = { width: cand.width, height: cand.height, data: q }
				}
				if (params.alphaMode === 'binary' && outlineMode !== 'none') {
					cand = applyPixelOutline(cand, outlineMode, outlineHex)
				}
				return cand
			}

			let px = renderCell(ox, oy)

			// Eye-phase vertical nudge for front-facing turnarounds (keeps crisp 2px eyes!)
			if (
				opts.alignFrontEyePhase &&
				r === 0 &&
				c === 0 &&
				params.autoPhase &&
				params.alphaMode === 'binary'
			) {
				const scoreEye = (buf: RgbaBuffer, dist: number): [number, number, number] => {
					const findings = evaluateCharacterEyesQaRgba(buf)
					const worst = findings.some(([lvl]) => lvl === 'fail') ? 2 : findings.length > 0 ? 1 : 0
					return [worst, findings.length, dist]
				}
				let bestScore = scoreEye(px, 0)
				if (bestScore[0] > 0) {
					for (const dyNudge of [-0.1, 0.1, -0.2, 0.2, -0.3, 0.3, -0.4, 0.4]) {
						const candOy = Math.max(-0.5, Math.min(0.5, oy + dyNudge))
						const candPx = renderCell(ox, candOy)
						const candScore = scoreEye(candPx, Math.abs(dyNudge))
						if (
							candScore[0] < bestScore[0] ||
							(candScore[0] === bestScore[0] &&
								(candScore[1] < bestScore[1] ||
									(candScore[1] === bestScore[1] && candScore[2] < bestScore[2])))
						) {
							bestScore = candScore
							px = candPx
						}
					}
				}
			}

			if (opts.useBodySpine && params.alphaMode === 'binary') {
				px = stripStrayFloorLineRgba(px)
			}

			if (opts.cellAnchor) {
				const before = computeBodySpineAndFoot(px)
				const dx = Number((before.spineX - opts.cellAnchor[0]).toFixed(2))
				const dy = Number((before.footY - opts.cellAnchor[1]).toFixed(2))
				if (params.autoAlignAnchor) {
					px = alignSpriteToAnchor(
						px,
						opts.cellAnchor[0],
						opts.cellAnchor[1],
						opts.maxAnchorShift ?? 4,
						Boolean(opts.useBodySpine)
					)
				}
				drifts.push([dx, dy])
			}

			const headAnchor = opts.rowHeadAnchors?.[r] ?? null
			if (headAnchor && params.alphaMode === 'binary') {
				px = applyTurnaroundHeadLockRgba(
					px,
					headAnchor,
					opts.headLockRatio ?? params.headLockRatio,
					opts.headLockMaxDownDy ?? 1
				)
			}

			rowImgs.push(px)
		}
		grid.push(rowImgs)
	}

	const avgDrift: [number, number] | null =
		drifts.length > 0
			? [
					Number((drifts.reduce((s, d) => s + d[0], 0) / drifts.length).toFixed(2)),
					Number((drifts.reduce((s, d) => s + d[1], 0) / drifts.length).toFixed(2))
				]
			: null

	return { grid, avgDrift }
}

// --- Exact Cloverpatch Composite Sheet Assemblers (autotile.py port) ---

function pasteOpaqueRgba(dst: RgbaBuffer, src: RgbaBuffer, dx: number, dy: number): void {
	const ix = Math.round(dx)
	const iy = Math.round(dy)
	for (let y = 0; y < src.height; y++) {
		const ty = iy + y
		if (ty < 0 || ty >= dst.height) continue
		for (let x = 0; x < src.width; x++) {
			const tx = ix + x
			if (tx < 0 || tx >= dst.width) continue
			const sOff = (y * src.width + x) * 4
			const dOff = (ty * dst.width + tx) * 4
			dst.data[dOff] = src.data[sOff]!
			dst.data[dOff + 1] = src.data[sOff + 1]!
			dst.data[dOff + 2] = src.data[sOff + 2]!
			dst.data[dOff + 3] = src.data[sOff + 3]!
		}
	}
}

function clearRectRgba(dst: RgbaBuffer, x0: number, y0: number, w: number, h: number): void {
	for (let y = y0; y < y0 + h; y++) {
		if (y < 0 || y >= dst.height) continue
		for (let x = x0; x < x0 + w; x++) {
			if (x < 0 || x >= dst.width) continue
			const off = (y * dst.width + x) * 4
			dst.data[off] = 0
			dst.data[off + 1] = 0
			dst.data[off + 2] = 0
			dst.data[off + 3] = 0
		}
	}
}

/** Assembles exact 240×192 Cloverpatch `tiles/meadow.png` from generated sub-parts (autotile.py). */
export function assembleMeadowSheetRgba(input: {
	grassTile?: RgbaBuffer | null
	pathBlock?: RgbaBuffer | null
	soilBlock?: RgbaBuffer | null
	pondBlock?: RgbaBuffer | null
	decosGrid?: RgbaBuffer | null
	cliffsBlock?: RgbaBuffer | null
	stonesGrid?: RgbaBuffer | null
	waterBridgeBlock?: RgbaBuffer | null
	cropsSheet?: RgbaBuffer | null
	fallbackGrassHex?: string
	flattenPath?: boolean
	flattenSoil?: boolean
}): { sheet: RgbaBuffer; theme: GrassThemeMeta } {
	const canvas = makeEmptyRgba(240, 192)
	const fallbackHex = input.fallbackGrassHex ?? '#75a743'

	let grassRgb: [number, number, number]
	let theme: GrassThemeMeta

	if (input.grassTile) {
		let g64: RgbaBuffer
		if (input.grassTile.width === 16 && input.grassTile.height === 16) {
			g64 = makeEmptyRgba(64, 64)
			for (let gy = 0; gy < 4; gy++) {
				for (let gx = 0; gx < 4; gx++) {
					pasteOpaqueRgba(g64, input.grassTile, gx * 16, gy * 16)
				}
			}
		} else {
			g64 = resizeNearestRgba(input.grassTile, 64, 64)
		}
		theme = deriveGrassThemeRgba(g64)
		grassRgb = hexToRgb(theme.grassHex)
		pasteOpaqueRgba(canvas, g64, MEADOW_GRASS_PATCH_RECT[0], MEADOW_GRASS_PATCH_RECT[1])
		const g16 = cropRgbaRect(g64, 0, 0, 16, 16)
		for (let gy = 0; gy < 2; gy++) {
			for (const gx of [5, 6]) {
				pasteOpaqueRgba(canvas, g16, gx * 16, gy * 16)
			}
		}
	} else {
		grassRgb = hexToRgb(fallbackHex)
		theme = deriveGrassThemeRgba({
			width: 1,
			height: 1,
			data: new Uint8ClampedArray([grassRgb[0], grassRgb[1], grassRgb[2], 255])
		})
		theme.hasGrassPatch64 = false
	}

	if (input.pathBlock) {
		let p = resizeNearestRgba(input.pathBlock, 48, 48)
		p = alignAutotileRimRgba(p, grassRgb)
		if (input.flattenPath !== false) p = flattenAutotileCenterRgba(p)
		p = keyOuterGrassTransparentRgba(p, grassRgb)
		clearRectRgba(canvas, MEADOW_PATH_OUTER[0], MEADOW_PATH_OUTER[1], 48, 48)
		pasteOpaqueRgba(canvas, p, MEADOW_PATH_OUTER[0], MEADOW_PATH_OUTER[1])
		const inner = synthesizeInnerCornerBlockRgba(p, grassRgb)
		clearRectRgba(canvas, MEADOW_PATH_INNER[0], MEADOW_PATH_INNER[1], 32, 32)
		pasteOpaqueRgba(canvas, inner, MEADOW_PATH_INNER[0], MEADOW_PATH_INNER[1])
		const vpath = synthesizeVerticalStripRgba(p)
		blitOverRgba(canvas, vpath, MEADOW_VPATH_POS[0], MEADOW_VPATH_POS[1])
	}

	if (input.soilBlock) {
		let s = resizeNearestRgba(input.soilBlock, 48, 48)
		s = alignAutotileRimRgba(s, grassRgb)
		if (input.flattenSoil !== false) s = flattenAutotileCenterRgba(s)
		s = keyOuterGrassTransparentRgba(s, grassRgb)
		clearRectRgba(canvas, MEADOW_SOIL_OUTER[0], MEADOW_SOIL_OUTER[1], 48, 48)
		pasteOpaqueRgba(canvas, s, MEADOW_SOIL_OUTER[0], MEADOW_SOIL_OUTER[1])
		const inner = synthesizeInnerCornerBlockRgba(s, grassRgb)
		clearRectRgba(canvas, MEADOW_SOIL_INNER[0], MEADOW_SOIL_INNER[1], 32, 32)
		pasteOpaqueRgba(canvas, inner, MEADOW_SOIL_INNER[0], MEADOW_SOIL_INNER[1])
	}

	if (input.pondBlock) {
		let w = resizeNearestRgba(input.pondBlock, 48, 48)
		w = keyOuterGrassTransparentRgba(w, grassRgb)
		clearRectRgba(canvas, MEADOW_POND_RECT[0], MEADOW_POND_RECT[1], 48, 48)
		pasteOpaqueRgba(canvas, w, MEADOW_POND_RECT[0], MEADOW_POND_RECT[1])
		const vstream = synthesizeVerticalStripRgba(w)
		blitOverRgba(canvas, vstream, MEADOW_VSTREAM_POS[0], MEADOW_VSTREAM_POS[1])
	}

	if (input.decosGrid) {
		const dg = resizeNearestRgba(input.decosGrid, 64, 48)
		MEADOW_DECOS.forEach(([sc, sr], idx) => {
			const gc = idx % 4
			const gr = Math.floor(idx / 4)
			const tile = cropRgbaRect(dg, gc * 16, gr * 16, (gc + 1) * 16, (gr + 1) * 16)
			clearRectRgba(canvas, sc * 16, sr * 16, 16, 16)
			blitOverRgba(canvas, tile, sc * 16, sr * 16)
		})
	}

	if (input.cliffsBlock) {
		const cl = resizeNearestRgba(input.cliffsBlock, MEADOW_CLIFF_RECT[2], MEADOW_CLIFF_RECT[3])
		blitOverRgba(canvas, cl, MEADOW_CLIFF_RECT[0], MEADOW_CLIFF_RECT[1])
	}

	if (input.stonesGrid) {
		const sg = resizeNearestRgba(input.stonesGrid, 80, 32)
		MEADOW_STONES.forEach(([sc, sr], idx) => {
			const gc = idx % 5
			const gr = Math.floor(idx / 5)
			const tile = cropRgbaRect(sg, gc * 16, gr * 16, (gc + 1) * 16, (gr + 1) * 16)
			clearRectRgba(canvas, sc * 16, sr * 16, 16, 16)
			blitOverRgba(canvas, tile, sc * 16, sr * 16)
		})
	}

	if (input.waterBridgeBlock) {
		const wb = resizeNearestRgba(
			input.waterBridgeBlock,
			MEADOW_WATER_BRIDGE_RECT[2],
			MEADOW_WATER_BRIDGE_RECT[3]
		)
		pasteOpaqueRgba(canvas, wb, MEADOW_WATER_BRIDGE_RECT[0], MEADOW_WATER_BRIDGE_RECT[1])
	}

	if (input.cropsSheet) {
		const cs = input.cropsSheet
		const byId = new Map(ACTIVE_CROPS.map((c) => [c.cropId, c]))
		const placements: Array<[string, number, number]> = [
			['pumpkin', 0, 96],
			['beet', 16, 96],
			['wheat', 0, 112],
			['carrot', 16, 112]
		]
		for (const [cid, px, py] of placements) {
			const def = byId.get(cid)
			if (!def) continue
			const sx = def.baseCol * 16
			const sy = def.row * 16
			if (sx + 16 <= cs.width && sy + 16 <= cs.height) {
				const icon = cropRgbaRect(cs, sx, sy, sx + 16, sy + 16)
				blitOverRgba(canvas, icon, px, py)
			}
		}
	}

	return { sheet: canvas, theme }
}

export function extractMeadowDecosSourceRgba(templateMeadow: RgbaBuffer): RgbaBuffer {
	const out = makeEmptyRgba(64, 48)
	MEADOW_DECOS.forEach(([sc, sr], idx) => {
		const gc = idx % 4
		const gr = Math.floor(idx / 4)
		const tile = cropRgbaRect(templateMeadow, sc * 16, sr * 16, (sc + 1) * 16, (sr + 1) * 16)
		pasteOpaqueRgba(out, tile, gc * 16, gr * 16)
	})
	return out
}

export function extractMeadowStonesSourceRgba(templateMeadow: RgbaBuffer): RgbaBuffer {
	const out = makeEmptyRgba(80, 32)
	MEADOW_STONES.forEach(([sc, sr], idx) => {
		const gc = idx % 5
		const gr = Math.floor(idx / 5)
		const tile = cropRgbaRect(templateMeadow, sc * 16, sr * 16, (sc + 1) * 16, (sr + 1) * 16)
		pasteOpaqueRgba(out, tile, gc * 16, gr * 16)
	})
	return out
}

export function extractFenceCompactSourceRgba(templateFence: RgbaBuffer): RgbaBuffer {
	const out = makeEmptyRgba(32, 64)
	for (const [gc, gr, sx, sy] of FENCE_ACTIVE_SLOTS) {
		const tile = cropRgbaRect(templateFence, sx, sy, sx + 16, sy + 16)
		pasteOpaqueRgba(out, tile, gc * 16, gr * 16)
	}
	return out
}

export function extractFenceRingSourceRgba(templateFence: RgbaBuffer): RgbaBuffer {
	const out = makeEmptyRgba(64, 64)
	pasteOpaqueRgba(out, cropRgbaRect(templateFence, 0, 0, 32, 16), 16, 0)
	pasteOpaqueRgba(out, cropRgbaRect(templateFence, 0, 48, 32, 64), 16, 48)
	pasteOpaqueRgba(out, cropRgbaRect(templateFence, 0, 16, 16, 48), 0, 16)
	pasteOpaqueRgba(out, cropRgbaRect(templateFence, 80, 16, 96, 48), 48, 16)
	pasteOpaqueRgba(out, cropRgbaRect(templateFence, 0, 0, 16, 16), 0, 0)
	pasteOpaqueRgba(out, cropRgbaRect(templateFence, 16, 0, 32, 16), 48, 0)
	pasteOpaqueRgba(out, cropRgbaRect(templateFence, 0, 48, 16, 64), 0, 48)
	pasteOpaqueRgba(out, cropRgbaRect(templateFence, 16, 48, 32, 64), 48, 48)
	return out
}

export function assembleFenceFromRingRgba(ring64: RgbaBuffer): RgbaBuffer {
	const ring = resizeNearestRgba(ring64, 64, 64)
	const out = makeEmptyRgba(96, 64)
	const top32 = cropRgbaRect(ring, 16, 0, 48, 16)
	const bot32 = cropRgbaRect(ring, 16, 48, 48, 64)
	const left32 = cropRgbaRect(ring, 0, 16, 16, 48)
	const right32 = cropRgbaRect(ring, 48, 16, 64, 48)
	for (const col of [0, 2, 4]) {
		pasteOpaqueRgba(out, top32, col * 16, 0)
		pasteOpaqueRgba(out, bot32, col * 16, 48)
	}
	pasteOpaqueRgba(out, left32, 0, 16)
	pasteOpaqueRgba(out, right32, 80, 16)
	return out
}

export function assembleFenceFromGridRgba(grid: RgbaBuffer[][]): RgbaBuffer {
	const out = makeEmptyRgba(96, 64)
	for (const [gc, gr, sx, sy] of FENCE_ACTIVE_SLOTS) {
		const tile = resizeNearestRgba(grid[gr]![gc]!, 16, 16)
		pasteOpaqueRgba(out, tile, sx, sy)
	}
	const top0 = resizeNearestRgba(grid[0]![0]!, 16, 16)
	const top1 = resizeNearestRgba(grid[0]![1]!, 16, 16)
	const bot0 = resizeNearestRgba(grid[3]![0]!, 16, 16)
	const bot1 = resizeNearestRgba(grid[3]![1]!, 16, 16)
	for (let col = 2; col < 6; col++) {
		pasteOpaqueRgba(out, col % 2 === 0 ? top0 : top1, col * 16, 0)
		pasteOpaqueRgba(out, col % 2 === 0 ? bot0 : bot1, col * 16, 48)
	}
	return out
}

function rotate90CwRgba(src: RgbaBuffer): RgbaBuffer {
	const out = makeEmptyRgba(src.height, src.width)
	for (let y = 0; y < src.height; y++) {
		for (let x = 0; x < src.width; x++) {
			const sOff = (y * src.width + x) * 4
			const nx = src.height - 1 - y
			const ny = x
			const dOff = (ny * out.width + nx) * 4
			out.data[dOff] = src.data[sOff]!
			out.data[dOff + 1] = src.data[sOff + 1]!
			out.data[dOff + 2] = src.data[sOff + 2]!
			out.data[dOff + 3] = src.data[sOff + 3]!
		}
	}
	return out
}

/** Losslessly rotates ONE upright vertical windmill blade 0°/90°/180°/270° + 6×6 wooden hub. */
export function assembleWindmillCrossRgba(blade: RgbaBuffer, targetSize = 102): RgbaBuffer {
	let x0 = blade.width
	let y0 = blade.height
	let x1 = -1
	let y1 = -1
	for (let y = 0; y < blade.height; y++) {
		for (let x = 0; x < blade.width; x++) {
			if (blade.data[(y * blade.width + x) * 4 + 3]! >= 128) {
				if (x < x0) x0 = x
				if (x > x1) x1 = x
				if (y < y0) y0 = y
				if (y > y1) y1 = y
			}
		}
	}
	if (x1 < x0) return makeEmptyRgba(targetSize, targetSize)

	let crop = cropRgbaRect(blade, x0, y0, x1 + 1, y1 + 1)
	const hub = Math.floor(targetSize / 2)
	const maxArmH = Math.max(4, hub)
	if (crop.height > maxArmH) {
		const newW = Math.max(1, Math.round(crop.width * (maxArmH / crop.height)))
		crop = resizeNearestRgba(crop, newW, maxArmH)
	}

	const botY0 = Math.max(0, Math.round(crop.height * 0.8))
	const bxVals: number[] = []
	for (let y = botY0; y < crop.height; y++) {
		for (let x = 0; x < crop.width; x++) {
			if (crop.data[(y * crop.width + x) * 4 + 3]! >= 128) bxVals.push(x)
		}
	}
	if (bxVals.length === 0) {
		for (let y = 0; y < crop.height; y++) {
			for (let x = 0; x < crop.width; x++) {
				if (crop.data[(y * crop.width + x) * 4 + 3]! >= 128) bxVals.push(x)
			}
		}
	}
	const sparCx = bxVals.length > 0 ? percentileNum(bxVals, 50) : crop.width * 0.5
	const center = (targetSize - 1) * 0.5
	const ox = Math.max(0, Math.min(targetSize - crop.width, Math.round(center - sparCx)))
	const oy = Math.max(0, hub + 1 - crop.height)

	const arm = makeEmptyRgba(targetSize, targetSize)
	pasteOpaqueRgba(arm, crop, ox, oy)

	// Clip strictly to top 90° orthogonal wedge for pixel-exact rotational symmetry
	for (let y = 0; y < targetSize; y++) {
		const dy = y - center
		for (let x = 0; x < targetSize; x++) {
			const dx = x - center
			const inWedge = dy < 0 && dx >= dy && dx < -dy
			if (!inWedge) {
				const off = (y * targetSize + x) * 4
				arm.data[off] = 0
				arm.data[off + 1] = 0
				arm.data[off + 2] = 0
				arm.data[off + 3] = 0
			}
		}
	}

	const arm90 = rotate90CwRgba(arm)
	const arm180 = rotate90CwRgba(arm90)
	const arm270 = rotate90CwRgba(arm180)

	const canvas = makeEmptyRgba(targetSize, targetSize)
	blitOverRgba(canvas, arm, 0, 0)
	blitOverRgba(canvas, arm90, 0, 0)
	blitOverRgba(canvas, arm180, 0, 0)
	blitOverRgba(canvas, arm270, 0, 0)

	// Sample 6×6 wooden hub dark/mid colors from lower spar
	const stubSamples: Array<{ rgb: [number, number, number]; L: number }> = []
	const stubY0 = Math.max(0, Math.round(crop.height * 0.75))
	for (let y = stubY0; y < crop.height; y++) {
		for (let x = 0; x < crop.width; x++) {
			const off = (y * crop.width + x) * 4
			if (crop.data[off + 3]! >= 128) {
				const r = crop.data[off]!
				const g = crop.data[off + 1]!
				const b = crop.data[off + 2]!
				stubSamples.push({ rgb: [r, g, b], L: srgbPixelToOklab(r, g, b)[0] })
			}
		}
	}
	stubSamples.sort((a, b) => a.L - b.L)
	const darkRgb: [number, number, number] = stubSamples[Math.floor(stubSamples.length * 0.2)]
		?.rgb ?? [58, 42, 32]
	const midRgb: [number, number, number] = stubSamples[Math.floor(stubSamples.length * 0.55)]
		?.rgb ?? [104, 78, 56]

	const hLo = Math.max(0, hub - 3)
	const hHi = Math.min(targetSize, hub + 3)
	for (let y = hLo; y < hHi; y++) {
		for (let x = hLo; x < hHi; x++) {
			const inner = x >= hLo + 1 && x < hHi - 1 && y >= hLo + 1 && y < hHi - 1
			const col = inner ? midRgb : darkRgb
			const off = (y * targetSize + x) * 4
			canvas.data[off] = col[0]
			canvas.data[off + 1] = col[1]
			canvas.data[off + 2] = col[2]
			canvas.data[off + 3] = 255
		}
	}

	return canvas
}

/**
 * Exact port of sprite_creator/backend/app/recolor.py:
 * Detects which chromatic region changed between `parentSource` and `variantSource` (e.g. stall
 * awning, gable roof, cow coat), builds a matching OKLab mask on `parentGenerated`, rotates hue,
 * biases toward `targetRampName`, and re-quantizes only the recolored region!
 */
export function deriveSourceGuidedRecolorRgba(
	parentGenerated: RgbaBuffer,
	parentSource: RgbaBuffer | null,
	variantSource: RgbaBuffer | null,
	params: WorldPostProcessParams,
	bible: StyleBible | undefined | null,
	targetRampName?: string
): RgbaBuffer {
	const out = cloneRgbaBuffer(parentGenerated)
	const { width: w, height: h, data } = out
	const n = w * h

	const genLabs = new Float32Array(n * 3)
	for (let i = 0; i < n; i++) {
		const [L, a, b] = srgbPixelToOklab(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!)
		genLabs[i * 3] = L
		genLabs[i * 3 + 1] = a
		genLabs[i * 3 + 2] = b
	}

	const recolorMask = new Uint8Array(n)
	let maskCount = 0

	if (parentSource && variantSource) {
		const ps =
			parentSource.width === w && parentSource.height === h
				? parentSource
				: resizeNearestRgba(parentSource, w, h)
		const vs =
			variantSource.width === w && variantSource.height === h
				? variantSource
				: resizeNearestRgba(variantSource, w, h)

		const srcChanged = new Uint8Array(n)
		const sampleA: number[] = []
		const sampleB: number[] = []
		const chromaA: number[] = []
		const chromaB: number[] = []
		let srcChangedCount = 0

		for (let i = 0; i < n; i++) {
			if (ps.data[i * 4 + 3]! <= 200 || vs.data[i * 4 + 3]! <= 200) continue
			const pLab = srgbPixelToOklab(ps.data[i * 4]!, ps.data[i * 4 + 1]!, ps.data[i * 4 + 2]!)
			const vLab = srgbPixelToOklab(vs.data[i * 4]!, vs.data[i * 4 + 1]!, vs.data[i * 4 + 2]!)
			if (oklabDistance(pLab[0], pLab[1], pLab[2], vLab[0], vLab[1], vLab[2]) > 0.08) {
				srcChanged[i] = 1
				srcChangedCount++
				if (data[i * 4 + 3]! >= 128 && genLabs[i * 3]! > 0.24) {
					const a = genLabs[i * 3 + 1]!
					const b = genLabs[i * 3 + 2]!
					sampleA.push(a)
					sampleB.push(b)
					if (Math.hypot(a, b) > 0.03) {
						chromaA.push(a)
						chromaB.push(b)
					}
				}
			}
		}

		if (srcChangedCount >= 12 && sampleA.length > 0) {
			const useA = chromaA.length >= 6 ? chromaA : sampleA
			const useB = chromaB.length >= 6 ? chromaB : sampleB
			const refA = percentileNum(useA, 50)
			const refB = percentileNum(useB, 50)
			for (let i = 0; i < n; i++) {
				if (data[i * 4 + 3]! < 128 || genLabs[i * 3]! <= 0.24) continue
				const a = genLabs[i * 3 + 1]!
				const b = genLabs[i * 3 + 2]!
				const abDist = Math.hypot(a - refA, b - refB)
				const chroma = Math.hypot(a, b)
				if (abDist < 0.095 || (srcChanged[i] && chroma > 0.025)) {
					recolorMask[i] = 1
					maskCount++
				}
			}
		}
	}

	if (maskCount === 0) {
		for (let i = 0; i < n; i++) {
			if (data[i * 4 + 3]! < 128 || genLabs[i * 3]! <= 0.24) continue
			if (Math.hypot(genLabs[i * 3 + 1]!, genLabs[i * 3 + 2]!) > 0.06) {
				recolorMask[i] = 1
				maskCount++
			}
		}
	}
	if (maskCount === 0) return out

	let targetAb: [number, number] | null = null
	if (bible && targetRampName && Math.abs(params.recolorHueShift) > 1) {
		const ramp = bible.paletteRamps.find(
			(r) => r.name.toLowerCase() === targetRampName.toLowerCase()
		)
		if (ramp && ramp.colors.length > 0) {
			const rA: number[] = []
			const rB: number[] = []
			for (const c of ramp.colors) {
				const norm = normalizeHex(c)
				if (!norm) continue
				const [r, g, b] = hexToRgb(norm)
				const [, a, bCh] = srgbPixelToOklab(r, g, b)
				rA.push(a)
				rB.push(bCh)
			}
			if (rA.length > 0) targetAb = [percentileNum(rA, 50), percentileNum(rB, 50)]
		}
	}

	const rad = (params.recolorHueShift * Math.PI) / 180
	const cosA = Math.cos(rad)
	const sinA = Math.sin(rad)
	for (let i = 0; i < n; i++) {
		if (!recolorMask[i]) continue
		const L = genLabs[i * 3]!
		const a = genLabs[i * 3 + 1]!
		const b = genLabs[i * 3 + 2]!
		let na = a * cosA - b * sinA
		let nb = a * sinA + b * cosA
		if (targetAb) {
			na = na * 0.6 + targetAb[0] * 0.4
			nb = nb * 0.6 + targetAb[1] * 0.4
		}
		const [nr, ng, nbRgb] = oklabPixelToSrgb(L, na, nb)
		data[i * 4] = nr
		data[i * 4 + 1] = ng
		data[i * 4 + 2] = nbRgb
	}

	const palette = bible ? flattenStyleBiblePalette(bible) : []
	if (params.paletteLock && palette.length > 0 && params.paletteStrength > 0) {
		const q = quantizeToPalette(data, w, h, palette, params.paletteStrength, 'none')
		for (let i = 0; i < n; i++) {
			if (!recolorMask[i]) continue
			data[i * 4] = q[i * 4]!
			data[i * 4 + 1] = q[i * 4 + 1]!
			data[i * 4 + 2] = q[i * 4 + 2]!
		}
	}

	return out
}
