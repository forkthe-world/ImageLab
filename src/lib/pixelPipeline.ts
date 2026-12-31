// Deterministic Pixel-Art Post-Processing & Integer Drawing Pipeline
// ------------------------------------------------------------------
// Description: 100% client-side TypeScript port of sprite_creator's pixel_pipeline.py
// and pixelTools.ts. Converts high-res AI generations into crisp 1:1 pixel sprites,
// sheets, turnarounds, seamless tiles, and $0 4-frame idle breathing strips.

import {
	flattenStyleBiblePalette,
	hexToRgb,
	normalizeHex,
	oklabDistance,
	oklabPixelToSrgb,
	quantizeToPalette,
	rgbaBufferToOklab,
	rgbToHex,
	srgbPixelToOklab
} from './oklabPalette'
import type { PixelOutlineMode, PixelPostProcessParams, StyleBible } from './types'

export interface RgbaBuffer {
	width: number
	height: number
	data: Uint8ClampedArray
}

export type RgbaTuple = [number, number, number, number]

export function cloneRgbaBuffer(src: RgbaBuffer): RgbaBuffer {
	return {
		width: src.width,
		height: src.height,
		data: new Uint8ClampedArray(src.data)
	}
}

export function cropRgbaRect(
	src: RgbaBuffer,
	x0: number,
	y0: number,
	x1: number,
	y1: number
): RgbaBuffer {
	const cx0 = Math.max(0, Math.min(src.width, Math.round(x0)))
	const cy0 = Math.max(0, Math.min(src.height, Math.round(y0)))
	const cx1 = Math.max(cx0 + 1, Math.min(src.width, Math.round(x1)))
	const cy1 = Math.max(cy0 + 1, Math.min(src.height, Math.round(y1)))
	const w = cx1 - cx0
	const h = cy1 - cy0
	const out = new Uint8ClampedArray(w * h * 4)
	for (let y = 0; y < h; y++) {
		const sOff = ((cy0 + y) * src.width + cx0) * 4
		const dOff = y * w * 4
		out.set(src.data.subarray(sOff, sOff + w * 4), dOff)
	}
	return { width: w, height: h, data: out }
}

/** Center-crops `src` to match `targetW / targetH` aspect ratio. */
export function cropToAspectRatioRgba(
	src: RgbaBuffer,
	targetW: number,
	targetH: number
): RgbaBuffer {
	if (src.width <= 0 || src.height <= 0 || targetW <= 0 || targetH <= 0) {
		return cloneRgbaBuffer(src)
	}
	const targetRatio = targetW / targetH
	const curRatio = src.width / src.height
	if (Math.abs(curRatio - targetRatio) / targetRatio < 0.008) {
		return cloneRgbaBuffer(src)
	}
	if (curRatio > targetRatio) {
		const newW = Math.max(1, Math.round(src.height * targetRatio))
		const left = Math.floor((src.width - newW) / 2)
		return cropRgbaRect(src, left, 0, left + newW, src.height)
	}
	const newH = Math.max(1, Math.round(src.width / targetRatio))
	const top = Math.floor((src.height - newH) / 2)
	return cropRgbaRect(src, 0, top, src.width, top + newH)
}

function medianU8(values: number[]): number {
	if (values.length === 0) return 0
	const sorted = values.slice().sort((a, b) => a - b)
	const mid = sorted.length >>> 1
	return sorted.length % 2 === 1
		? sorted[mid]!
		: Math.round((sorted[mid - 1]! + sorted[mid]!) * 0.5)
}

function medianFloat(values: number[]): number {
	if (values.length === 0) return 0
	const sorted = values.slice().sort((a, b) => a - b)
	const mid = sorted.length >>> 1
	return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) * 0.5
}

/** Estimates actual background RGB from the 4 corners, falling back to perimeter scan on content overlap. */
export function estimateCornerBgRgb(
	src: RgbaBuffer,
	fallbackHex?: string | null
): [number, number, number] {
	const { width: w, height: h, data } = src
	const patch = Math.max(1, Math.min(12, Math.floor(h / 12) || 1, Math.floor(w / 12) || 1))
	const rs: number[] = []
	const gs: number[] = []
	const bs: number[] = []

	const pushPatch = (xStart: number, yStart: number) => {
		for (let y = yStart; y < Math.min(h, yStart + patch); y++) {
			for (let x = xStart; x < Math.min(w, xStart + patch); x++) {
				const idx = (y * w + x) * 4
				rs.push(data[idx]!)
				gs.push(data[idx + 1]!)
				bs.push(data[idx + 2]!)
			}
		}
	}
	pushPatch(0, 0)
	pushPatch(Math.max(0, w - patch), 0)
	pushPatch(0, Math.max(0, h - patch))
	pushPatch(Math.max(0, w - patch), Math.max(0, h - patch))

	const med: [number, number, number] = [medianU8(rs), medianU8(gs), medianU8(bs)]

	if (fallbackHex && normalizeHex(fallbackHex)) {
		const fb = hexToRgb(fallbackHex)
		const medLab = srgbPixelToOklab(med[0], med[1], med[2])
		const fbLab = srgbPixelToOklab(fb[0], fb[1], fb[2])
		const d = oklabDistance(medLab[0], medLab[1], medLab[2], fbLab[0], fbLab[1], fbLab[2])
		if (d > 0.35) {
			const br: number[] = []
			const bg: number[] = []
			const bb: number[] = []
			const checkBorderPixel = (x: number, y: number) => {
				const idx = (y * w + x) * 4
				const pLab = srgbPixelToOklab(data[idx]!, data[idx + 1]!, data[idx + 2]!)
				if (oklabDistance(pLab[0], pLab[1], pLab[2], fbLab[0], fbLab[1], fbLab[2]) < 0.25) {
					br.push(data[idx]!)
					bg.push(data[idx + 1]!)
					bb.push(data[idx + 2]!)
				}
			}
			for (let x = 0; x < w; x++) {
				checkBorderPixel(x, 0)
				if (h > 1) checkBorderPixel(x, h - 1)
			}
			for (let y = 1; y < h - 1; y++) {
				checkBorderPixel(0, y)
				if (w > 1) checkBorderPixel(w - 1, y)
			}
			if (br.length >= 8) {
				return [medianU8(br), medianU8(bg), medianU8(bb)]
			}
		}
	}

	return med
}

function dilate4Mask(mask: Uint8Array, w: number, h: number): Uint8Array {
	const out = new Uint8Array(mask)
	for (let y = 0; y < h; y++) {
		const row = y * w
		for (let x = 0; x < w; x++) {
			const pos = row + x
			if (out[pos]) continue
			if (
				(y > 0 && mask[pos - w]) ||
				(y + 1 < h && mask[pos + w]) ||
				(x > 0 && mask[pos - 1]) ||
				(x + 1 < w && mask[pos + 1])
			) {
				out[pos] = 1
			}
		}
	}
	return out
}

/**
 * 4-connected perimeter OKLab flood-fill background removal with chroma-tinted shadow stripping
 * (`cosSim >= 0.96`) and iterative 4-neighbor defringing so interior sprite colors stay untouched.
 */
export function removeBackgroundRgba(
	src: RgbaBuffer,
	bgRgb: readonly [number, number, number],
	tolerance = 0.14,
	alphaMode: 'binary' | 'soft' = 'binary',
	defringeStrength = 1,
	stripInteriorChroma = false
): RgbaBuffer {
	const { width: w, height: h } = src
	const out = cloneRgbaBuffer(src)
	const { data } = out
	const n = w * h
	if (n === 0) return out

	const lab = rgbaBufferToOklab(data)
	const bgLab = srgbPixelToOklab(bgRgb[0], bgRgb[1], bgRgb[2])
	const bgChroma = Math.hypot(bgLab[1], bgLab[2])
	const checkChromaShadow = bgChroma >= 0.16

	const dist = new Float32Array(n)
	const candidate = new Uint8Array(n)
	const interiorSeed = stripInteriorChroma ? new Uint8Array(n) : null
	const strictSeedThresh = tolerance * 0.55
	const pocketSeedThresh = Math.max(tolerance * 0.78, 0.11)

	for (let i = 0; i < n; i++) {
		const li = i * 3
		const L = lab[li]!
		const a = lab[li + 1]!
		const b = lab[li + 2]!
		const d = oklabDistance(L, a, b, bgLab[0], bgLab[1], bgLab[2])
		dist[i] = d
		if (d <= tolerance || data[i * 4 + 3]! < 24) {
			candidate[i] = 1
			if (interiorSeed && data[i * 4 + 3]! >= 24 && d <= pocketSeedThresh) {
				interiorSeed[i] = 1
			}
			continue
		}
		if (checkChromaShadow) {
			const pixC = Math.hypot(a, b)
			const cosSim = (a * bgLab[1] + b * bgLab[2]) / Math.max(1e-6, pixC * bgChroma)
			if (
				cosSim >= 0.84 &&
				pixC >= Math.max(0.13, 0.44 * bgChroma) &&
				L <= Math.min(0.95, bgLab[0] + 0.12) &&
				L >= 0.25 * bgLab[0]
			) {
				candidate[i] = 1
				if (interiorSeed && pixC >= Math.max(0.14, 0.46 * bgChroma)) {
					interiorSeed[i] = 1
				}
			}
		}
	}

	const bgMask = new Uint8Array(n)
	const queue = new Int32Array(n)
	let qHead = 0
	let qTail = 0
	const enqueueIf = (pos: number) => {
		if (candidate[pos] && !bgMask[pos]) {
			bgMask[pos] = 1
			queue[qTail++] = pos
		}
	}

	for (let x = 0; x < w; x++) {
		enqueueIf(x)
		if (h > 1) enqueueIf((h - 1) * w + x)
	}
	for (let y = 1; y < h - 1; y++) {
		enqueueIf(y * w)
		if (w > 1) enqueueIf(y * w + (w - 1))
	}

	while (qHead < qTail) {
		const pos = queue[qHead++]!
		const px = pos % w
		const py = (pos - px) / w
		if (py > 0) enqueueIf(pos - w)
		if (py + 1 < h) enqueueIf(pos + w)
		if (px > 0) enqueueIf(pos - 1)
		if (px + 1 < w) enqueueIf(pos + 1)
	}

	// Enclosed interior chroma-key pocket pass (e.g. open Market Stall window, Well arch, Fence ring)
	if (interiorSeed) {
		const visited = new Uint8Array(n)
		const compQueue = new Int32Array(n)
		for (let i = 0; i < n; i++) {
			if (!interiorSeed[i] || bgMask[i] || visited[i]) continue
			let cHead = 0
			let cTail = 0
			let hasStrictPixel = false
			visited[i] = 1
			compQueue[cTail++] = i
			while (cHead < cTail) {
				const pos = compQueue[cHead++]!
				if (dist[pos]! <= strictSeedThresh) hasStrictPixel = true
				const px = pos % w
				const py = (pos - px) / w
				if (py > 0) {
					const nb = pos - w
					if (candidate[nb] && !bgMask[nb] && !visited[nb]) {
						visited[nb] = 1
						compQueue[cTail++] = nb
					}
				}
				if (py + 1 < h) {
					const nb = pos + w
					if (candidate[nb] && !bgMask[nb] && !visited[nb]) {
						visited[nb] = 1
						compQueue[cTail++] = nb
					}
				}
				if (px > 0) {
					const nb = pos - 1
					if (candidate[nb] && !bgMask[nb] && !visited[nb]) {
						visited[nb] = 1
						compQueue[cTail++] = nb
					}
				}
				if (px + 1 < w) {
					const nb = pos + 1
					if (candidate[nb] && !bgMask[nb] && !visited[nb]) {
						visited[nb] = 1
						compQueue[cTail++] = nb
					}
				}
			}
			// Clear enclosed pockets of >= 4 px (or exact chroma-key hits matching sprite_creator)
			if (cTail >= 4 || hasStrictPixel) {
				for (let k = 0; k < cTail; k++) {
					bgMask[compQueue[k]!] = 1
				}
			}
		}
	}

	if (alphaMode === 'soft') {
		const softSpan = Math.max(0.08, tolerance * 1.45)
		const softBorder = dilate4Mask(dilate4Mask(bgMask, w, h), w, h)
		for (let i = 0; i < n; i++) {
			const ai = i * 4 + 3
			if (bgMask[i]) {
				data[ai] = 0
			} else if (softBorder[i]) {
				const alphaF = Math.max(0, Math.min(1, (dist[i]! - tolerance * 0.65) / softSpan))
				data[ai] = Math.round(alphaF * data[ai]!)
			}
		}
	} else {
		for (let i = 0; i < n; i++) {
			if (bgMask[i]) {
				data[i * 4 + 3] = 0
			}
		}
	}

	if (defringeStrength > 0 && alphaMode === 'binary') {
		const fringeThresh = tolerance * 1.55
		const chromaFringeThresh = tolerance * 1.9
		for (let step = 0; step < defringeStrength; step++) {
			const transparent = new Uint8Array(n)
			for (let i = 0; i < n; i++) {
				if (data[i * 4 + 3] === 0) transparent[i] = 1
			}
			const dilated = dilate4Mask(transparent, w, h)
			let anyFringe = false
			for (let i = 0; i < n; i++) {
				if (transparent[i] || !dilated[i]) continue
				if (dist[i]! <= fringeThresh) {
					data[i * 4 + 3] = 0
					anyFringe = true
					continue
				}
				if (checkChromaShadow && dist[i]! <= chromaFringeThresh) {
					const li = i * 3
					const a = lab[li + 1]!
					const b = lab[li + 2]!
					const pixC = Math.hypot(a, b)
					const cosSim = (a * bgLab[1] + b * bgLab[2]) / Math.max(1e-6, pixC * bgChroma)
					if (cosSim >= 0.82 && pixC >= 0.11) {
						data[i * 4 + 3] = 0
						anyFringe = true
					}
				}
			}
			if (!anyFringe) break
		}
	}

	for (let i = 0; i < n; i++) {
		const si = i * 4
		if (data[si + 3] === 0) {
			data[si] = 0
			data[si + 1] = 0
			data[si + 2] = 0
		}
	}

	return out
}

/** Finds sub-cell phase offset `(-0.45..+0.45)` maximizing luminance gradient energy on cell borders. */
export function detectGridPhase(
	src: RgbaBuffer,
	targetW: number,
	targetH: number
): [number, number] {
	const { width: w, height: h, data } = src
	const stepX = w / Math.max(1, targetW)
	const stepY = h / Math.max(1, targetH)
	if (stepX < 2.5 || stepY < 2.5 || w < 4 || h < 4) return [0, 0]

	const gray = new Float32Array(w * h)
	for (let i = 0; i < w * h; i++) {
		const si = i * 4
		gray[i] = 0.299 * data[si]! + 0.587 * data[si + 1]! + 0.114 * data[si + 2]!
	}

	const gx = new Float32Array(w - 1)
	for (let x = 0; x < w - 1; x++) {
		let sum = 0
		for (let y = 0; y < h; y++) {
			sum += Math.abs(gray[y * w + x + 1]! - gray[y * w + x]!)
		}
		gx[x] = sum / h
	}

	const gy = new Float32Array(h - 1)
	for (let y = 0; y < h - 1; y++) {
		let sum = 0
		const row0 = y * w
		const row1 = (y + 1) * w
		for (let x = 0; x < w; x++) {
			sum += Math.abs(gray[row1 + x]! - gray[row0 + x]!)
		}
		gy[y] = sum / w
	}

	let bestOx = 0
	let bestSx = -1
	for (let k = 0; k < 19; k++) {
		const ox = -0.45 + k * 0.05
		let sum = 0
		let count = 0
		for (let tx = 1; tx < targetW; tx++) {
			const idx = Math.round((tx + ox) * stepX) - 1
			if (idx >= 0 && idx < gx.length) {
				sum += gx[idx]!
				count++
			}
		}
		if (count > 0 && sum / count > bestSx) {
			bestSx = sum / count
			bestOx = ox
		}
	}

	let bestOy = 0
	let bestSy = -1
	for (let k = 0; k < 19; k++) {
		const oy = -0.45 + k * 0.05
		let sum = 0
		let count = 0
		for (let ty = 1; ty < targetH; ty++) {
			const idx = Math.round((ty + oy) * stepY) - 1
			if (idx >= 0 && idx < gy.length) {
				sum += gy[idx]!
				count++
			}
		}
		if (count > 0 && sum / count > bestSy) {
			bestSy = sum / count
			bestOy = oy
		}
	}

	return [Number(bestOx.toFixed(3)), Number(bestOy.toFixed(3))]
}

/** Downsamples high-res RGBA onto an exact `targetW x targetH` integer pixel grid. */
export function downsampleToPixelGrid(
	src: RgbaBuffer,
	targetW: number,
	targetH: number,
	method: 'mode' | 'center' | 'median' | 'area' = 'mode',
	offsetX = 0,
	offsetY = 0,
	alphaMode: 'binary' | 'soft' = 'binary',
	alphaThreshold = 128
): RgbaBuffer {
	const { width: w, height: h, data } = src
	if (w === targetW && h === targetH && Math.abs(offsetX) < 1e-3 && Math.abs(offsetY) < 1e-3) {
		const out = cloneRgbaBuffer(src)
		if (alphaMode === 'binary') {
			for (let i = 0; i < out.data.length; i += 4) {
				if (out.data[i + 3]! >= alphaThreshold) {
					out.data[i + 3] = 255
				} else {
					out.data[i] = 0
					out.data[i + 1] = 0
					out.data[i + 2] = 0
					out.data[i + 3] = 0
				}
			}
		}
		return out
	}

	const stepX = w / targetW
	const stepY = h / targetH
	const outData = new Uint8ClampedArray(targetW * targetH * 4)
	const margin = method === 'center' ? 0.28 : method === 'mode' || method === 'median' ? 0.16 : 0
	const threshRatio = alphaThreshold / 255

	for (let ty = 0; ty < targetH; ty++) {
		const y0 = Math.max(0, Math.min(h - 1, Math.floor((ty + offsetY + margin) * stepY)))
		const y1 = Math.max(y0 + 1, Math.min(h, Math.ceil((ty + offsetY + 1 - margin) * stepY)))
		for (let tx = 0; tx < targetW; tx++) {
			const x0 = Math.max(0, Math.min(w - 1, Math.floor((tx + offsetX + margin) * stepX)))
			const x1 = Math.max(x0 + 1, Math.min(w, Math.ceil((tx + offsetX + 1 - margin) * stepX)))

			let alphaSum = 0
			let patchCount = 0
			for (let py = y0; py < y1; py++) {
				for (let px = x0; px < x1; px++) {
					alphaSum += data[(py * w + px) * 4 + 3]! / 255
					patchCount++
				}
			}
			const meanA = patchCount > 0 ? alphaSum / patchCount : 0
			const dIdx = (ty * targetW + tx) * 4

			if (alphaMode === 'binary') {
				if (meanA < threshRatio) continue
				const fgR: number[] = []
				const fgG: number[] = []
				const fgB: number[] = []
				for (let py = y0; py < y1; py++) {
					for (let px = x0; px < x1; px++) {
						const si = (py * w + px) * 4
						if (data[si + 3]! >= alphaThreshold) {
							fgR.push(data[si]!)
							fgG.push(data[si + 1]!)
							fgB.push(data[si + 2]!)
						}
					}
				}
				if (fgR.length === 0) {
					for (let py = y0; py < y1; py++) {
						for (let px = x0; px < x1; px++) {
							const si = (py * w + px) * 4
							if (data[si + 3]! > 0) {
								fgR.push(data[si]!)
								fgG.push(data[si + 1]!)
								fgB.push(data[si + 2]!)
							}
						}
					}
				}
				if (fgR.length === 0) continue

				outData[dIdx + 3] = 255
				if (method === 'mode') {
					const counts = new Map<number, number>()
					let winnerKey = 0
					let winnerCount = -1
					for (let i = 0; i < fgR.length; i++) {
						const key = ((fgR[i]! >> 4) << 8) | ((fgG[i]! >> 4) << 4) | (fgB[i]! >> 4)
						const c = (counts.get(key) ?? 0) + 1
						counts.set(key, c)
						if (c > winnerCount) {
							winnerCount = c
							winnerKey = key
						}
					}
					const wr: number[] = []
					const wg: number[] = []
					const wb: number[] = []
					for (let i = 0; i < fgR.length; i++) {
						const key = ((fgR[i]! >> 4) << 8) | ((fgG[i]! >> 4) << 4) | (fgB[i]! >> 4)
						if (key === winnerKey) {
							wr.push(fgR[i]!)
							wg.push(fgG[i]!)
							wb.push(fgB[i]!)
						}
					}
					outData[dIdx] = medianU8(wr)
					outData[dIdx + 1] = medianU8(wg)
					outData[dIdx + 2] = medianU8(wb)
				} else if (method === 'median' || method === 'center') {
					outData[dIdx] = medianU8(fgR)
					outData[dIdx + 1] = medianU8(fgG)
					outData[dIdx + 2] = medianU8(fgB)
				} else {
					let sr = 0
					let sg = 0
					let sb = 0
					for (let i = 0; i < fgR.length; i++) {
						sr += fgR[i]!
						sg += fgG[i]!
						sb += fgB[i]!
					}
					outData[dIdx] = Math.round(sr / fgR.length)
					outData[dIdx + 1] = Math.round(sg / fgG.length)
					outData[dIdx + 2] = Math.round(sb / fgB.length)
				}
			} else {
				if (meanA <= 0.02 || alphaSum <= 1e-5) continue
				let sr = 0
				let sg = 0
				let sb = 0
				for (let py = y0; py < y1; py++) {
					for (let px = x0; px < x1; px++) {
						const si = (py * w + px) * 4
						const wA = data[si + 3]! / 255
						sr += data[si]! * wA
						sg += data[si + 1]! * wA
						sb += data[si + 2]! * wA
					}
				}
				outData[dIdx] = Math.max(0, Math.min(255, Math.round(sr / alphaSum)))
				outData[dIdx + 1] = Math.max(0, Math.min(255, Math.round(sg / alphaSum)))
				outData[dIdx + 2] = Math.max(0, Math.min(255, Math.round(sb / alphaSum)))
				outData[dIdx + 3] = Math.max(0, Math.min(255, Math.round(meanA * 255)))
			}
		}
	}

	return { width: targetW, height: targetH, data: outData }
}

/** Removes completely isolated opaque orphan pixels (0 cardinal opaque neighbors). */
export function despeckleBinary(src: RgbaBuffer): RgbaBuffer {
	const { width: w, height: h } = src
	const out = cloneRgbaBuffer(src)
	const { data } = out
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const idx = (y * w + x) * 4
			if (data[idx + 3]! < 128) continue
			let neighbors = 0
			if (y > 0 && src.data[((y - 1) * w + x) * 4 + 3]! >= 128) neighbors++
			if (y + 1 < h && src.data[((y + 1) * w + x) * 4 + 3]! >= 128) neighbors++
			if (x > 0 && src.data[(y * w + (x - 1)) * 4 + 3]! >= 128) neighbors++
			if (x + 1 < w && src.data[(y * w + (x + 1)) * 4 + 3]! >= 128) neighbors++
			if (neighbors === 0) {
				data[idx] = 0
				data[idx + 1] = 0
				data[idx + 2] = 0
				data[idx + 3] = 0
			}
		}
	}
	return out
}

/**
 * Cleans internal single-pixel subsampling noise while preserving dark contours (`L <= 0.25`),
 * `1x1` dark pupils on bright faces (`majL >= 0.62 && darkDrop >= 0.28`), and `1x2` vertical irises.
 */
export function cleanPixelClusters(src: RgbaBuffer, iterations = 1): RgbaBuffer {
	let cur = cloneRgbaBuffer(src)
	const { width: w, height: h } = cur
	if (iterations <= 0 || w < 3 || h < 3) return cur

	for (let iter = 0; iter < iterations; iter++) {
		const lab = rgbaBufferToOklab(cur.data)
		const nxt = cloneRgbaBuffer(cur)
		for (let y = 1; y < h - 1; y++) {
			for (let x = 1; x < w - 1; x++) {
				const p = y * w + x
				const si = p * 4
				if (cur.data[si + 3]! < 128) continue
				const curL = lab[p * 3]!
				if (curL <= 0.25) continue

				const coords = [p - w, p + w, p - 1, p + 1]
				const neighIdx: number[] = []
				for (const np of coords) {
					if (cur.data[np * 4 + 3]! >= 128) neighIdx.push(np)
				}
				if (neighIdx.length < 3) continue

				for (let i = 0; i < neighIdx.length; i++) {
					const ni = neighIdx[i]!
					const close: number[] = []
					for (let j = 0; j < neighIdx.length; j++) {
						const nj = neighIdx[j]!
						const d = oklabDistance(
							lab[ni * 3]!,
							lab[ni * 3 + 1]!,
							lab[ni * 3 + 2]!,
							lab[nj * 3]!,
							lab[nj * 3 + 1]!,
							lab[nj * 3 + 2]!
						)
						if (d < 0.035) close.push(nj)
					}
					if (close.length >= 3) {
						const centerDist = oklabDistance(
							curL,
							lab[p * 3 + 1]!,
							lab[p * 3 + 2]!,
							lab[ni * 3]!,
							lab[ni * 3 + 1]!,
							lab[ni * 3 + 2]!
						)
						if (centerDist > 0.06) {
							const majL = medianFloat(close.map((nj) => lab[nj * 3]!))
							const darkDrop = majL - curL
							// Protect 1x1 dark pupils on a bright face
							if (majL >= 0.62 && darkDrop >= 0.28) break
							// Protect 1x2 vertical irises adjacent to a dark pupil
							const up = p - w
							const dn = p + w
							const hasDarkerVert =
								(cur.data[up * 4 + 3]! >= 128 && lab[up * 3]! <= 0.34 && lab[up * 3]! < curL) ||
								(cur.data[dn * 4 + 3]! >= 128 && lab[dn * 3]! <= 0.34 && lab[dn * 3]! < curL)
							if (hasDarkerVert && darkDrop >= 0.16) break

							nxt.data[si] = medianU8(close.map((nj) => cur.data[nj * 4]!))
							nxt.data[si + 1] = medianU8(close.map((nj) => cur.data[nj * 4 + 1]!))
							nxt.data[si + 2] = medianU8(close.map((nj) => cur.data[nj * 4 + 2]!))
						}
						break
					}
				}
			}
		}
		cur = nxt
	}
	return cur
}

/** Adds a 1px 4-connected pixel-art outline around non-dark foreground pixels (`L >= 0.28`). */
export function applyPixelOutline(
	src: RgbaBuffer,
	mode: PixelOutlineMode,
	outlineHex = '#1e191c'
): RgbaBuffer {
	if (mode === 'none') return cloneRgbaBuffer(src)
	const { width: w, height: h } = src
	const out = cloneRgbaBuffer(src)
	const n = w * h
	if (n === 0) return out

	const lab = rgbaBufferToOklab(src.data)
	const fg = new Uint8Array(n)
	const brightFg = new Uint8Array(n)
	let anyFg = false
	for (let i = 0; i < n; i++) {
		if (src.data[i * 4 + 3]! >= 128) {
			fg[i] = 1
			anyFg = true
			if (lab[i * 3]! >= 0.28) brightFg[i] = 1
		}
	}
	if (!anyFg) return out

	const dilated = dilate4Mask(brightFg, w, h)
	const safeHex = normalizeHex(outlineHex) || '#1e191c'
	const fixedRgb = hexToRgb(safeHex)
	const fixedLab = srgbPixelToOklab(fixedRgb[0], fixedRgb[1], fixedRgb[2])

	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const pos = y * w + x
			if (fg[pos] || !dilated[pos]) continue
			const di = pos * 4
			if (mode === 'pure_black') {
				out.data[di] = 0
				out.data[di + 1] = 0
				out.data[di + 2] = 0
				out.data[di + 3] = 255
				continue
			}

			let darkestL = Infinity
			let darkestA = 0
			let darkestB = 0
			let found = false
			const check = (nx: number, ny: number) => {
				if (nx < 0 || ny < 0 || nx >= w || ny >= h) return
				const np = ny * w + nx
				if (!fg[np]) return
				const nL = lab[np * 3]!
				if (nL < darkestL) {
					darkestL = nL
					darkestA = lab[np * 3 + 1]!
					darkestB = lab[np * 3 + 2]!
					found = true
				}
			}
			check(x, y - 1)
			check(x, y + 1)
			check(x - 1, y)
			check(x + 1, y)

			if (!found) {
				out.data[di] = fixedRgb[0]
				out.data[di + 1] = fixedRgb[1]
				out.data[di + 2] = fixedRgb[2]
			} else {
				const tL = Math.min(fixedLab[0], darkestL * 0.42)
				const ta = darkestA * 0.55 + fixedLab[1] * 0.45
				const tb = darkestB * 0.55 + fixedLab[2] * 0.45
				const [r, g, b] = oklabPixelToSrgb(tL, ta, tb)
				out.data[di] = r
				out.data[di + 1] = g
				out.data[di + 2] = b
			}
			out.data[di + 3] = 255
		}
	}

	return out
}

/**
 * Adds a physically grounded per-column contact shadow hugging the bottom foundation contour
 * of a sprite (never floating detached beneath protruding steps or hovering under roof eaves).
 */
export function addProceduralGroundShadow(
	src: RgbaBuffer,
	shadowHex = '#221a18',
	opacity = 0.34
): RgbaBuffer {
	if (opacity <= 0.01) return cloneRgbaBuffer(src)
	const { width: w, height: h } = src
	const out = cloneRgbaBuffer(src)

	const colBottom = new Int32Array(w).fill(-1)
	let yMin = h
	let yMax = -1
	let opaqueCount = 0

	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			if (src.data[(y * w + x) * 4 + 3]! >= 128) {
				opaqueCount++
				if (y < yMin) yMin = y
				if (y > yMax) yMax = y
				if (y > colBottom[x]!) colBottom[x] = y
			}
		}
	}
	if (opaqueCount < 4 || yMax < yMin) return out

	const spriteH = Math.max(1, yMax - yMin + 1)
	// Only columns touching the grounded base band cast a contact shadow (excludes hanging eaves)
	const bandTop = Math.max(yMin, yMax - Math.max(3, Math.floor(spriteH * 0.14)))
	const grounded = new Int32Array(w).fill(-1)
	let footX0 = w
	let footX1 = -1
	for (let x = 0; x < w; x++) {
		if (colBottom[x]! >= bandTop) {
			grounded[x] = colBottom[x]!
			if (x < footX0) footX0 = x
			if (x > footX1) footX1 = x
		}
	}
	if (footX1 < footX0) return out

	// Bridge tiny 1..3px gaps inside the grounded base span (e.g., narrow gaps between steps/legs)
	const smoothBase = new Float32Array(w).fill(-1)
	for (let x = footX0; x <= footX1; x++) {
		if (grounded[x]! >= 0) {
			smoothBase[x] = grounded[x]!
		} else {
			let lx = x - 1
			while (lx >= footX0 && grounded[lx]! < 0) lx--
			let rx = x + 1
			while (rx <= footX1 && grounded[rx]! < 0) rx++
			if (lx >= footX0 && rx <= footX1 && rx - lx <= 6) {
				const t = (x - lx) / (rx - lx)
				smoothBase[x] = grounded[lx]! * (1 - t) + grounded[rx]! * t
			}
		}
	}

	const footW = Math.max(1, footX1 - footX0 + 1)
	const maxDepth = Math.max(1.8, Math.min(3.5, spriteH * 0.03 + 1.4))
	const padX = footW >= 12 ? 2 : 1
	const [sr, sg, sb] = hexToRgb(normalizeHex(shadowHex) || '#221a18')
	const sa = Math.max(0, Math.min(255, Math.round(opacity * 255)))

	for (let x = Math.max(0, footX0 - padX); x <= Math.min(w - 1, footX1 + padX); x++) {
		let baseY = smoothBase[x]!
		let edgeDist = 0
		if (baseY < 0) {
			// Taper gently 1..2px beyond the grounded left/right corners
			if (x < footX0) {
				edgeDist = footX0 - x
				baseY = smoothBase[footX0]!
			} else if (x > footX1) {
				edgeDist = x - footX1
				baseY = smoothBase[footX1]!
			} else {
				continue
			}
		}
		if (baseY < 0) continue

		// Soft corner rounding at extreme left/right of footprint
		const u = (x - footX0) / Math.max(1, footW)
		const cornerTaper =
			edgeDist > 0
				? Math.max(0.35, 1 - edgeDist / (padX + 1))
				: Math.min(1, Math.min(u, 1 - u) * 6 + 0.55)
		const depth = Math.max(1, Math.round(maxDepth * cornerTaper))
		const yStart = Math.max(0, Math.floor(baseY) - (edgeDist > 0 ? 0 : 1))
		const yEnd = Math.min(h - 1, Math.round(baseY) + depth)

		for (let y = yStart; y <= yEnd; y++) {
			const idx = (y * w + x) * 4
			if (src.data[idx + 3]! >= 128) continue
			out.data[idx] = sr
			out.data[idx + 1] = sg
			out.data[idx + 2] = sb
			out.data[idx + 3] = sa
		}
	}
	return out
}

/** Flattens low-frequency luminance blobs on seamless ground tiles via 9x9 wrapped OKLab high-pass. */
export function levelSeamlessTileBlobs(src: RgbaBuffer, strength = 0.55): RgbaBuffer {
	const { width: w, height: h } = src
	const out = cloneRgbaBuffer(src)
	if (strength <= 0 || w < 8 || h < 8) return out

	const lab = rgbaBufferToOklab(out.data)
	const ls: number[] = []
	for (let i = 0; i < w * h; i++) ls.push(lab[i * 3]!)
	const medL = medianFloat(ls)

	const r = 4
	const kArea = (2 * r + 1) * (2 * r + 1)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			let sumL = 0
			for (let dy = -r; dy <= r; dy++) {
				const wy = (((y + dy) % h) + h) % h
				for (let dx = -r; dx <= r; dx++) {
					const wx = (((x + dx) % w) + w) % w
					sumL += lab[(wy * w + wx) * 3]!
				}
			}
			const lowL = sumL / kArea
			const p = y * w + x
			const nextL = Math.max(0, Math.min(1, lab[p * 3]! - strength * (lowL - medL)))
			const [nr, ng, nb] = oklabPixelToSrgb(nextL, lab[p * 3 + 1]!, lab[p * 3 + 2]!)
			const di = p * 4
			out.data[di] = nr
			out.data[di + 1] = ng
			out.data[di + 2] = nb
			out.data[di + 3] = 255
		}
	}
	return out
}

/** Harmonizes opposite left/right and top/bottom edges of a seamless tile in OKLab space. */
export function enforceSeamlessTile(src: RgbaBuffer, blendWidth = 2): RgbaBuffer {
	const { width: w, height: h } = src
	const out = cloneRgbaBuffer(src)
	const bw = Math.min(blendWidth, Math.floor(w / 4), Math.floor(h / 4))
	if (bw <= 0) return out

	const lab = rgbaBufferToOklab(out.data)

	for (let i = 0; i < bw; i++) {
		const t = 0.5 * (1 - i / bw)
		for (let y = 0; y < h; y++) {
			const li = (y * w + i) * 3
			const ri = (y * w + (w - 1 - i)) * 3
			const l0 = lab[li]!
			const l1 = lab[li + 1]!
			const l2 = lab[li + 2]!
			const r0 = lab[ri]!
			const r1 = lab[ri + 1]!
			const r2 = lab[ri + 2]!
			lab[li] = l0 * (1 - t) + r0 * t
			lab[li + 1] = l1 * (1 - t) + r1 * t
			lab[li + 2] = l2 * (1 - t) + r2 * t
			lab[ri] = r0 * (1 - t) + l0 * t
			lab[ri + 1] = r1 * (1 - t) + l1 * t
			lab[ri + 2] = r2 * (1 - t) + l2 * t
		}
	}

	for (let i = 0; i < bw; i++) {
		const t = 0.5 * (1 - i / bw)
		for (let x = 0; x < w; x++) {
			const ti = (i * w + x) * 3
			const bi = ((h - 1 - i) * w + x) * 3
			const t0 = lab[ti]!
			const t1 = lab[ti + 1]!
			const t2 = lab[ti + 2]!
			const b0 = lab[bi]!
			const b1 = lab[bi + 1]!
			const b2 = lab[bi + 2]!
			lab[ti] = t0 * (1 - t) + b0 * t
			lab[ti + 1] = t1 * (1 - t) + b1 * t
			lab[ti + 2] = t2 * (1 - t) + b2 * t
			lab[bi] = b0 * (1 - t) + t0 * t
			lab[bi + 1] = b1 * (1 - t) + t1 * t
			lab[bi + 2] = b2 * (1 - t) + t2 * t
		}
	}

	for (let p = 0; p < w * h; p++) {
		const [nr, ng, nb] = oklabPixelToSrgb(lab[p * 3]!, lab[p * 3 + 1]!, lab[p * 3 + 2]!)
		const di = p * 4
		out.data[di] = nr
		out.data[di + 1] = ng
		out.data[di + 2] = nb
		out.data[di + 3] = 255
	}
	return out
}

/**
 * Locates the torso horizontal spine `(colCount / peak)^4` and foot baseline `footY`,
 * ignoring extended tools (axes, hoes, tails) so animation frames never jitter horizontally.
 */
export function computeBodySpineAndFoot(src: RgbaBuffer): {
	spineX: number
	footY: number
	topY: number
	coreHeight: number
} {
	const { width: w, height: h, data } = src
	const colCounts = new Float64Array(w)
	let peak = 0
	for (let x = 0; x < w; x++) {
		let c = 0
		for (let y = 0; y < h; y++) {
			if (data[(y * w + x) * 4 + 3]! >= 128) c++
		}
		colCounts[x] = c
		if (c > peak) peak = c
	}
	if (peak <= 0) {
		return { spineX: w * 0.5, footY: Math.max(0, h - 1), topY: 0, coreHeight: Math.max(1, h) }
	}

	const thresh = Math.max(2, 0.45 * peak)
	let anyCore = false
	for (let x = 0; x < w; x++) {
		if (colCounts[x]! >= thresh) {
			anyCore = true
			break
		}
	}

	let wSum = 0
	let xwSum = 0
	for (let x = 0; x < w; x++) {
		const isCore = anyCore ? colCounts[x]! >= thresh : colCounts[x]! > 0
		if (!isCore) continue
		const weight = Math.pow(colCounts[x]! / peak, 4)
		wSum += weight
		xwSum += x * weight
	}
	const spineX = wSum > 1e-9 ? xwSum / wSum : w * 0.5
	const bandHalf = Math.max(3, 0.45 * peak)

	let topY = h - 1
	let footY = 0
	let foundY = false
	for (let x = 0; x < w; x++) {
		const isCore = anyCore ? colCounts[x]! >= thresh : colCounts[x]! > 0
		if (!isCore || Math.abs(x - spineX) > bandHalf) continue
		for (let y = 0; y < h; y++) {
			if (data[(y * w + x) * 4 + 3]! >= 128) {
				if (y < topY) topY = y
				if (y > footY) footY = y
				foundY = true
			}
		}
	}
	if (!foundY) {
		topY = 0
		footY = Math.max(0, h - 1)
	}
	return { spineX, footY, topY, coreHeight: Math.max(1, footY - topY + 1) }
}

export function alignSpriteToAnchor(
	src: RgbaBuffer,
	anchorX: number,
	anchorY: number,
	maxShift = 5,
	useBodySpine = true
): RgbaBuffer {
	const { width: w, height: h, data } = src
	let xMin = w
	let xMax = -1
	let yMin = h
	let yMax = -1
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			if (data[(y * w + x) * 4 + 3]! >= 128) {
				if (x < xMin) xMin = x
				if (x > xMax) xMax = x
				if (y < yMin) yMin = y
				if (y > yMax) yMax = y
			}
		}
	}
	if (xMax < xMin) return cloneRgbaBuffer(src)

	let footCx: number
	let refFootY: number
	if (useBodySpine) {
		const sp = computeBodySpineAndFoot(src)
		footCx = sp.spineX
		refFootY = sp.footY
	} else {
		refFootY = yMax
		let sumX = 0
		let cnt = 0
		const band = Math.max(yMin, refFootY - 2)
		for (let y = band; y <= yMax; y++) {
			for (let x = xMin; x <= xMax; x++) {
				if (data[(y * w + x) * 4 + 3]! >= 128) {
					sumX += x
					cnt++
				}
			}
		}
		footCx = cnt > 0 ? sumX / cnt : (xMin + xMax) * 0.5
	}

	const driftX = footCx - anchorX
	const driftY = refFootY - anchorY
	let shiftX = Math.max(-maxShift, Math.min(maxShift, Math.round(-driftX)))
	let shiftY = Math.max(-maxShift, Math.min(maxShift, Math.round(-driftY)))
	// Never clip opaque pixels outside the cell frame
	shiftX = Math.max(-xMin, Math.min(w - 1 - xMax, shiftX))
	shiftY = Math.max(-yMin, Math.min(h - 1 - yMax, shiftY))
	if (shiftX === 0 && shiftY === 0) return cloneRgbaBuffer(src)

	const out = new Uint8ClampedArray(w * h * 4)
	for (let y = yMin; y <= yMax; y++) {
		const ny = y + shiftY
		if (ny < 0 || ny >= h) continue
		for (let x = xMin; x <= xMax; x++) {
			const nx = x + shiftX
			if (nx < 0 || nx >= w) continue
			const si = (y * w + x) * 4
			const di = (ny * w + nx) * 4
			out[di] = data[si]!
			out[di + 1] = data[si + 1]!
			out[di + 2] = data[si + 2]!
			out[di + 3] = data[si + 3]!
		}
	}
	return { width: w, height: h, data: out }
}

/** Finds optimal X/Y cell seam cuts along chroma-key valleys for a `cols x rows` sprite sheet. */
export function computeSmartGridCuts(
	src: RgbaBuffer,
	bgRgb: readonly [number, number, number],
	cols: number,
	rows: number,
	cellW: number,
	cellH: number,
	guidePaddingPx = 0,
	bgTolerance = 0.14
): { xCuts: number[]; yCuts: number[] } {
	const { width: iw, height: ih, data } = src
	const logicalW = cols * cellW + (cols + 1) * guidePaddingPx
	const logicalH = rows * cellH + (rows + 1) * guidePaddingPx
	const sx = iw / Math.max(1, logicalW)
	const sy = ih / Math.max(1, logicalH)

	const lab = rgbaBufferToOklab(data)
	const bgLab = srgbPixelToOklab(bgRgb[0], bgRgb[1], bgRgb[2])
	const tol = Math.max(0.14, bgTolerance)
	const isBg = new Uint8Array(iw * ih)
	for (let i = 0; i < iw * ih; i++) {
		const d = oklabDistance(
			lab[i * 3]!,
			lab[i * 3 + 1]!,
			lab[i * 3 + 2]!,
			bgLab[0],
			bgLab[1],
			bgLab[2]
		)
		if (d <= tol || data[i * 4 + 3]! < 24) isBg[i] = 1
	}

	const xCuts: number[] = [0]
	for (let c = 1; c < cols; c++) {
		const nom = Math.round((c * cellW + (c + 0.5) * guidePaddingPx) * sx)
		const rad = Math.max(2, Math.round(0.14 * cellW * sx))
		const lo = Math.max(xCuts[xCuts.length - 1]! + 2, nom - rad)
		const hi = Math.min(iw - 2, nom + rad + 1)
		if (hi > lo) {
			let bestRatio = -1
			const ratios = new Float32Array(hi - lo)
			for (let x = lo; x < hi; x++) {
				let sum = 0
				for (let y = 0; y < ih; y++) sum += isBg[y * iw + x]!
				const r = sum / ih
				ratios[x - lo] = r
				if (r > bestRatio) bestRatio = r
			}
			let bestX = nom
			let bestDist = Infinity
			for (let x = lo; x < hi; x++) {
				if (ratios[x - lo]! >= bestRatio - 0.005) {
					const d = Math.abs(x - nom)
					if (d < bestDist) {
						bestDist = d
						bestX = x
					}
				}
			}
			xCuts.push(bestX)
		} else {
			xCuts.push(Math.max(xCuts[xCuts.length - 1]! + 2, Math.min(iw - 2, nom)))
		}
	}
	xCuts.push(iw)

	const yCuts: number[] = [0]
	for (let r = 1; r < rows; r++) {
		const nom = Math.round((r * cellH + (r + 0.5) * guidePaddingPx) * sy)
		const rad = Math.max(2, Math.round(0.12 * cellH * sy))
		const lo = Math.max(yCuts[yCuts.length - 1]! + 2, nom - rad)
		const hi = Math.min(ih - 2, nom + rad + 1)
		if (hi > lo) {
			let bestRatio = -1
			const ratios = new Float32Array(hi - lo)
			for (let y = lo; y < hi; y++) {
				let sum = 0
				const rowOff = y * iw
				for (let x = 0; x < iw; x++) sum += isBg[rowOff + x]!
				const ratio = sum / iw
				ratios[y - lo] = ratio
				if (ratio > bestRatio) bestRatio = ratio
			}
			let bestY = nom
			let bestDist = Infinity
			for (let y = lo; y < hi; y++) {
				if (ratios[y - lo]! >= bestRatio - 0.005) {
					const d = Math.abs(y - nom)
					if (d < bestDist) {
						bestDist = d
						bestY = y
					}
				}
			}
			yCuts.push(bestY)
		} else {
			yCuts.push(Math.max(yCuts[yCuts.length - 1]! + 2, Math.min(ih - 2, nom)))
		}
	}
	yCuts.push(ih)

	return { xCuts, yCuts }
}

/** Runs the full deterministic single-sprite or seamless-tile post-processing chain. */
export function processSingleSpriteRgba(
	raw: RgbaBuffer,
	params: PixelPostProcessParams,
	bible?: StyleBible | null,
	chromaKeyHex?: string | null
): RgbaBuffer {
	const targetW = Math.max(4, Math.round(params.targetW))
	const targetH = Math.max(4, Math.round(params.targetH))
	let work = cropToAspectRatioRgba(raw, targetW, targetH)

	if (params.removeBg && !params.seamlessTile) {
		const bgRgb = estimateCornerBgRgb(work, chromaKeyHex)
		work = removeBackgroundRgba(
			work,
			bgRgb,
			params.bgTolerance,
			params.alphaMode,
			params.defringeStrength
		)
	}

	let ox = 0
	let oy = 0
	if (params.autoGridAlign) {
		;[ox, oy] = detectGridPhase(work, targetW, targetH)
	}

	let px = downsampleToPixelGrid(
		work,
		targetW,
		targetH,
		params.downsampleMethod,
		ox,
		oy,
		params.removeBg && !params.seamlessTile ? params.alphaMode : 'binary',
		params.removeBg && !params.seamlessTile ? 128 : 1
	)

	if (params.seamlessTile) {
		for (let i = 3; i < px.data.length; i += 4) px.data[i] = 255
		px = levelSeamlessTileBlobs(px, 0.55)
		if (params.tileBlendWidth > 0) {
			px = enforceSeamlessTile(px, params.tileBlendWidth)
		}
	} else if (params.removeBg && params.alphaMode === 'binary') {
		if (params.cleanOrphans) px = despeckleBinary(px)
		if (params.cleanClusters) px = cleanPixelClusters(px, 1)
	}

	const palette = flattenStyleBiblePalette(bible)
	if (params.quantize && palette.length > 0) {
		px = {
			width: px.width,
			height: px.height,
			data: quantizeToPalette(px.data, px.width, px.height, palette, 1.0, params.ditherMode)
		}
	}

	if (params.removeBg && !params.seamlessTile && params.alphaMode === 'binary') {
		const outlineHex = params.outlineColor || bible?.outlineColor || '#1e191c'
		px = applyPixelOutline(px, params.outlineMode, outlineHex)
		if (params.groundShadow) {
			px = addProceduralGroundShadow(px, '#181d17', params.shadowOpacity)
		}
	}

	return px
}

/** Slices a multi-cell sprite sheet (`cols x rows`), processes each cell, aligns anchors, and stitches. */
export function processCellGridRgba(
	raw: RgbaBuffer,
	params: PixelPostProcessParams,
	bible?: StyleBible | null,
	chromaKeyHex?: string | null
): {
	sheet: RgbaBuffer
	cells: RgbaBuffer[][]
	frameW: number
	frameH: number
	anchorX: number
	anchorY: number
} {
	const cols = Math.max(1, Math.round(params.cols))
	const rows = Math.max(1, Math.round(params.rows))
	const frameW = Math.max(4, Math.round(params.targetW / cols))
	const frameH = Math.max(4, Math.round(params.targetH / rows))
	const anchorX = Math.floor(frameW * 0.5)
	const anchorY = Math.max(1, frameH - 2)

	if (cols === 1 && rows === 1) {
		const single = processSingleSpriteRgba(raw, params, bible, chromaKeyHex)
		return {
			sheet: single,
			cells: [[single]],
			frameW: single.width,
			frameH: single.height,
			anchorX: Math.floor(single.width * 0.5),
			anchorY: Math.max(1, single.height - 2)
		}
	}

	const logicalW = cols * frameW + (cols + 1) * params.framePadding
	const logicalH = rows * frameH + (rows + 1) * params.framePadding
	const cropped = cropToAspectRatioRgba(raw, logicalW, logicalH)
	const bgRgb = estimateCornerBgRgb(cropped, chromaKeyHex)

	const cuts = params.smartGridCuts
		? computeSmartGridCuts(
				cropped,
				bgRgb,
				cols,
				rows,
				frameW,
				frameH,
				params.framePadding,
				params.bgTolerance
			)
		: {
				xCuts: Array.from({ length: cols + 1 }, (_, i) => Math.round((i * cropped.width) / cols)),
				yCuts: Array.from({ length: rows + 1 }, (_, i) => Math.round((i * cropped.height) / rows))
			}

	const cellParams: PixelPostProcessParams = {
		...params,
		targetW: frameW,
		targetH: frameH,
		cols: 1,
		rows: 1,
		seamlessTile: false
	}

	const sheetW = cols * frameW
	const sheetH = rows * frameH
	const sheetData = new Uint8ClampedArray(sheetW * sheetH * 4)
	const cells: RgbaBuffer[][] = []

	for (let r = 0; r < rows; r++) {
		const rowCells: RgbaBuffer[] = []
		const py0 = rows === 1 ? 0 : cuts.yCuts[r]!
		const py1 = rows === 1 ? cropped.height : cuts.yCuts[r + 1]!
		for (let c = 0; c < cols; c++) {
			const px0 = cuts.xCuts[c]!
			const px1 = cuts.xCuts[c + 1]!
			const sub = cropRgbaRect(cropped, px0, py0, px1, py1)
			let cellPx = processSingleSpriteRgba(sub, cellParams, bible, chromaKeyHex)
			if (params.alignFrames && params.removeBg) {
				cellPx = alignSpriteToAnchor(cellPx, anchorX, anchorY, 4, true)
			}
			rowCells.push(cellPx)

			// Blit cell into stitched sheet
			for (let y = 0; y < frameH; y++) {
				const sOff = y * frameW * 4
				const dOff = ((r * frameH + y) * sheetW + c * frameW) * 4
				sheetData.set(cellPx.data.subarray(sOff, sOff + frameW * 4), dOff)
			}
		}
		cells.push(rowCells)
	}

	return {
		sheet: { width: sheetW, height: sheetH, data: sheetData },
		cells,
		frameW,
		frameH,
		anchorX,
		anchorY
	}
}

/**
 * Synthesizes a `$0` 4-frame idle breathing strip `[0, +1, +1, 0]` from a single static sprite:
 * locks legs/feet below `splitY` (`0.62` of height) and shifts upper torso + head down by 1px
 * without creating waist gaps or altering palette colors.
 */
export function synthesizeIdleBreathingStripRgba(
	anchor: RgbaBuffer,
	frameCount = 4,
	splitRatio = 0.62
): { strip: RgbaBuffer; frames: RgbaBuffer[] } {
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

	const frames: RgbaBuffer[] = []
	if (yMax < yMin || h < 4) {
		for (let i = 0; i < frameCount; i++) frames.push(cloneRgbaBuffer(anchor))
	} else {
		const splitY = Math.min(
			h - 1,
			Math.max(1, yMin + Math.max(3, Math.round((yMax - yMin + 1) * splitRatio)))
		)
		for (let i = 0; i < frameCount; i++) {
			const dy = schedule[i % schedule.length]!
			if (dy === 0) {
				frames.push(cloneRgbaBuffer(anchor))
				continue
			}
			const out = new Uint8ClampedArray(w * h * 4)
			// Feet & legs locked to ground from splitY..h
			const lowerOff = splitY * w * 4
			out.set(data.subarray(lowerOff), lowerOff)
			// Upper body & head shifted down by 1px over waist without gap
			for (let y = 0; y < splitY; y++) {
				const ny = y + 1
				if (ny >= h) continue
				for (let x = 0; x < w; x++) {
					const si = (y * w + x) * 4
					if (data[si + 3]! >= 128) {
						const di = (ny * w + x) * 4
						out[di] = data[si]!
						out[di + 1] = data[si + 1]!
						out[di + 2] = data[si + 2]!
						out[di + 3] = data[si + 3]!
					}
				}
			}
			frames.push({ width: w, height: h, data: out })
		}
	}

	const stripW = w * frameCount
	const stripData = new Uint8ClampedArray(stripW * h * 4)
	for (let f = 0; f < frameCount; f++) {
		const frame = frames[f]!
		for (let y = 0; y < h; y++) {
			const sOff = y * w * 4
			const dOff = (y * stripW + f * w) * 4
			stripData.set(frame.data.subarray(sOff, sOff + w * 4), dOff)
		}
	}

	return {
		strip: { width: stripW, height: h, data: stripData },
		frames
	}
}

// ---------------------------------------------------------------------------
// Interactive Integer Pixel-Art Drawing Tools (Ported from pixelTools.ts)
// ---------------------------------------------------------------------------

export function bresenhamLine(
	x0: number,
	y0: number,
	x1: number,
	y1: number
): Array<[number, number]> {
	const pts: Array<[number, number]> = []
	let cx = Math.round(x0)
	let cy = Math.round(y0)
	const tx = Math.round(x1)
	const ty = Math.round(y1)
	const dx = Math.abs(tx - cx)
	const dy = Math.abs(ty - cy)
	const sx = cx < tx ? 1 : -1
	const sy = cy < ty ? 1 : -1
	let err = dx - dy
	for (;;) {
		pts.push([cx, cy])
		if (cx === tx && cy === ty) break
		const e2 = err * 2
		if (e2 > -dy) {
			err -= dy
			cx += sx
		}
		if (e2 < dx) {
			err += dx
			cy += sy
		}
	}
	return pts
}

/**
 * Aseprite-style 1px pixel-perfect filter: strips unwanted 90-degree L-corner doubles
 * (`p[i-1] -> p[i] -> p[i+1]` where `p[i-1]` and `p[i+1]` touch diagonally) from freehand strokes.
 */
export function filterLCornerPixelPerfect(
	points: ReadonlyArray<[number, number]>
): Array<[number, number]> {
	if (points.length < 3) return points.map((p) => [p[0], p[1]])
	const out: Array<[number, number]> = [[points[0]![0], points[0]![1]]]
	let i = 1
	while (i < points.length - 1) {
		const prev = out[out.length - 1]!
		const cur = points[i]!
		const nxt = points[i + 1]!
		const isCardinalPrev = Math.abs(cur[0] - prev[0]) + Math.abs(cur[1] - prev[1]) === 1
		const isCardinalNext = Math.abs(nxt[0] - cur[0]) + Math.abs(nxt[1] - cur[1]) === 1
		const isDiagBridge = Math.abs(nxt[0] - prev[0]) === 1 && Math.abs(nxt[1] - prev[1]) === 1
		if (isCardinalPrev && isCardinalNext && isDiagBridge) {
			// Skip `cur` (the L-elbow double) and jump cleanly to `nxt`
			out.push([nxt[0], nxt[1]])
			i += 2
			continue
		}
		out.push([cur[0], cur[1]])
		i += 1
	}
	if (i === points.length - 1) {
		const last = points[points.length - 1]!
		const tail = out[out.length - 1]!
		if (last[0] !== tail[0] || last[1] !== tail[1]) {
			out.push([last[0], last[1]])
		}
	}
	return out
}

/** Computes horizontal mirror X coordinate across the sprite or within the active strip frame. */
export function mirrorCoordX(x: number, width: number, frameWidth?: number | null): number {
	if (frameWidth && frameWidth > 1 && frameWidth < width && width % frameWidth === 0) {
		const frameStart = Math.floor(x / frameWidth) * frameWidth
		return frameStart + (frameWidth - 1 - (x - frameStart))
	}
	return width - 1 - x
}

/** Stamps a crisp `1x1` or `2x2` integer pixel brush onto `buf` with optional frame-aware X-mirror. */
export function stampPixelBrush(
	buf: RgbaBuffer,
	x: number,
	y: number,
	color: RgbaTuple,
	brushSize: 1 | 2 = 1,
	mirrorX = false,
	frameWidth?: number | null
): boolean {
	const { width, height, data } = buf
	let changed = false

	const paintOne = (px: number, py: number) => {
		if (px < 0 || py < 0 || px >= width || py >= height) return
		const idx = (py * width + px) * 4
		if (
			data[idx] === color[0] &&
			data[idx + 1] === color[1] &&
			data[idx + 2] === color[2] &&
			data[idx + 3] === color[3]
		) {
			return
		}
		data[idx] = color[0]
		data[idx + 1] = color[1]
		data[idx + 2] = color[2]
		data[idx + 3] = color[3]
		changed = true
	}

	const ix = Math.floor(x)
	const iy = Math.floor(y)
	for (let oy = 0; oy < brushSize; oy++) {
		for (let ox = 0; ox < brushSize; ox++) {
			const px = ix + ox
			const py = iy + oy
			paintOne(px, py)
			if (mirrorX) {
				paintOne(mirrorCoordX(px, width, frameWidth), py)
			}
		}
	}
	return changed
}

/** Exact 4-connected RGBA flood-fill (handles transparent regions cleanly too). */
export function floodFillExactRgba(
	buf: RgbaBuffer,
	startX: number,
	startY: number,
	fill: RgbaTuple
): boolean {
	const { width, height, data } = buf
	const sx = Math.floor(startX)
	const sy = Math.floor(startY)
	if (sx < 0 || sy < 0 || sx >= width || sy >= height) return false

	const sIdx = (sy * width + sx) * 4
	const tr = data[sIdx]!
	const tg = data[sIdx + 1]!
	const tb = data[sIdx + 2]!
	const ta = data[sIdx + 3]!
	if (tr === fill[0] && tg === fill[1] && tb === fill[2] && ta === fill[3]) return false

	const matches = (idx: number) =>
		data[idx] === tr && data[idx + 1] === tg && data[idx + 2] === tb && data[idx + 3] === ta

	const stack: number[] = [sy * width + sx]
	const visited = new Uint8Array(width * height)
	visited[sy * width + sx] = 1

	while (stack.length > 0) {
		const pos = stack.pop()!
		const px = pos % width
		const py = (pos - px) / width
		const idx = pos * 4
		data[idx] = fill[0]
		data[idx + 1] = fill[1]
		data[idx + 2] = fill[2]
		data[idx + 3] = fill[3]

		if (px > 0) {
			const n = pos - 1
			if (!visited[n] && matches(n * 4)) {
				visited[n] = 1
				stack.push(n)
			}
		}
		if (px + 1 < width) {
			const n = pos + 1
			if (!visited[n] && matches(n * 4)) {
				visited[n] = 1
				stack.push(n)
			}
		}
		if (py > 0) {
			const n = pos - width
			if (!visited[n] && matches(n * 4)) {
				visited[n] = 1
				stack.push(n)
			}
		}
		if (py + 1 < height) {
			const n = pos + width
			if (!visited[n] && matches(n * 4)) {
				visited[n] = 1
				stack.push(n)
			}
		}
	}
	return true
}

/** Extracts the most frequent opaque hex colors from an RGBA sprite buffer. */
export function extractSpriteColors(buf: RgbaBuffer, maxColors = 16): string[] {
	const counts = new Map<string, number>()
	const { data } = buf
	for (let i = 0; i < data.length; i += 4) {
		if (data[i + 3]! < 200) continue
		const hex = rgbToHex(data[i]!, data[i + 1]!, data[i + 2]!)
		counts.set(hex, (counts.get(hex) ?? 0) + 1)
	}
	return [...counts.entries()]
		.sort((a, b) => b[1] - a[1])
		.slice(0, maxColors)
		.map(([hex]) => hex)
}

// ---------------------------------------------------------------------------
// Browser Canvas <-> RgbaBuffer Data URL Bridges (SSR-guarded)
// ---------------------------------------------------------------------------

export async function decodeDataUrlToRgba(dataUrl: string): Promise<RgbaBuffer> {
	if (typeof document === 'undefined' || typeof Image === 'undefined') {
		throw new Error('decodeDataUrlToRgba requires a browser/webview environment')
	}
	return await new Promise<RgbaBuffer>((resolve, reject) => {
		const img = new Image()
		img.crossOrigin = 'anonymous'
		img.onload = () => {
			const w = Math.max(1, img.naturalWidth || img.width)
			const h = Math.max(1, img.naturalHeight || img.height)
			const canvas = document.createElement('canvas')
			canvas.width = w
			canvas.height = h
			const ctx = canvas.getContext('2d', { willReadFrequently: true })
			if (!ctx) {
				reject(new Error('Canvas2D context unavailable'))
				return
			}
			ctx.imageSmoothingEnabled = false
			ctx.drawImage(img, 0, 0, w, h)
			const imgData = ctx.getImageData(0, 0, w, h)
			resolve({
				width: w,
				height: h,
				data: new Uint8ClampedArray(imgData.data)
			})
		}
		img.onerror = () => reject(new Error('Failed to decode sprite image data URL'))
		img.src = dataUrl
	})
}

export function encodeRgbaToDataUrl(buf: RgbaBuffer): string {
	if (typeof document === 'undefined') {
		throw new Error('encodeRgbaToDataUrl requires a browser/webview environment')
	}
	const canvas = document.createElement('canvas')
	canvas.width = buf.width
	canvas.height = buf.height
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Canvas2D context unavailable')
	const copy = new Uint8ClampedArray(buf.data.length)
	copy.set(buf.data)
	const imgData = new ImageData(copy, buf.width, buf.height)
	ctx.putImageData(imgData, 0, 0)
	return canvas.toDataURL('image/png')
}
