// Zero-Dependency Pixel-Art Quantizer & Dithering Engine
// ------------------------------------------------------
// Description: Converts any RGBA raster buffer into crisp nearest-neighbor pixel art with
// configurable pixel size, curated or adaptive K-Means palettes, and Bayer 4x4 / Floyd-Steinberg
// dithering.

import type { PixelQuantizePaletteId, QuantizeDitherMode } from './types'

export const PIXEL_QUANTIZE_PALETTES: Record<
	Exclude<PixelQuantizePaletteId, 'adaptive'>,
	{ label: string; colors: readonly string[] }
> = {
	pico8: {
		label: 'PICO-8 (16)',
		colors: [
			'#000000',
			'#1d2b53',
			'#7e2553',
			'#008751',
			'#ab5236',
			'#5f574f',
			'#c2c3c7',
			'#fff1e8',
			'#ff004d',
			'#ffa300',
			'#ffec27',
			'#00e436',
			'#29adff',
			'#83769c',
			'#ff77a8',
			'#ffccaa'
		]
	},
	gameboy: {
		label: 'GameBoy (4)',
		colors: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f']
	},
	db32: {
		label: 'DawnBringer 32',
		colors: [
			'#000000',
			'#222034',
			'#45283c',
			'#663931',
			'#8f563b',
			'#df7126',
			'#d9a066',
			'#eec39a',
			'#fbf236',
			'#99e550',
			'#6abe30',
			'#37946e',
			'#4b692f',
			'#524b24',
			'#323c39',
			'#3f3f74',
			'#306082',
			'#5b6ee1',
			'#639bff',
			'#5fcde4',
			'#cbdbfc',
			'#ffffff',
			'#9badb7',
			'#847e87',
			'#696a6a',
			'#595652',
			'#76428a',
			'#ac3232',
			'#d95763',
			'#d77bba',
			'#8f974a',
			'#8a6f30'
		]
	},
	endesga32: {
		label: 'Endesga 32',
		colors: [
			'#be4a2f',
			'#d77643',
			'#ead4aa',
			'#e4a672',
			'#b86f50',
			'#733e39',
			'#3e2731',
			'#a22633',
			'#e43b44',
			'#f77622',
			'#feae34',
			'#fee761',
			'#63c74d',
			'#3e8948',
			'#265c42',
			'#193c3e',
			'#124e89',
			'#0099db',
			'#2ce8f5',
			'#ffffff',
			'#c0cbdc',
			'#8b9bb4',
			'#5a6988',
			'#3a4466',
			'#262b44',
			'#181425',
			'#ff0044',
			'#68386c',
			'#b55088',
			'#f6757a',
			'#e8b796',
			'#c28569'
		]
	}
}

const BAYER_4X4 = [
	[0, 8, 2, 10],
	[12, 4, 14, 6],
	[3, 11, 1, 9],
	[15, 7, 13, 5]
] as const

type Rgb = [number, number, number]

function parseHexRgb(hex: string): Rgb {
	const clean = hex.replace('#', '')
	const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16)
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function rgbToHex(c: Rgb): string {
	const h = (n: number) =>
		Math.max(0, Math.min(255, Math.round(n)))
			.toString(16)
			.padStart(2, '0')
	return `#${h(c[0])}${h(c[1])}${h(c[2])}`
}

function nearestPaletteColor(r: number, g: number, b: number, palette: ReadonlyArray<Rgb>): Rgb {
	let best = palette[0]!
	let bestD = Infinity
	for (let i = 0; i < palette.length; i++) {
		const c = palette[i]!
		const dr = r - c[0]
		const dg = g - c[1]
		const db = b - c[2]
		// Perceptual redmean-weighted RGB distance
		const d = dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114
		if (d < bestD) {
			bestD = d
			best = c
		}
	}
	return best
}

function extractAdaptivePalette(buf: Uint8ClampedArray, maxColors: number): Rgb[] {
	const opaque: number[] = []
	for (let i = 0; i < buf.length; i += 4) {
		if (buf[i + 3]! >= 128) opaque.push(i)
	}
	if (opaque.length === 0) return [[0, 0, 0]]
	const k = Math.max(2, Math.min(32, Math.round(maxColors)))
	const centroids: Rgb[] = []
	const first = opaque[Math.floor(opaque.length / 2)]!
	centroids.push([buf[first]!, buf[first + 1]!, buf[first + 2]!])

	const stride = Math.max(1, Math.floor(opaque.length / 1800))
	while (centroids.length < k) {
		let bestIdx = -1
		let bestD = -1
		for (let p = 0; p < opaque.length; p += stride) {
			const o = opaque[p]!
			const r = buf[o]!
			const g = buf[o + 1]!
			const b = buf[o + 2]!
			let minD = Infinity
			for (const c of centroids) {
				const d = (r - c[0]) ** 2 + (g - c[1]) ** 2 + (b - c[2]) ** 2
				if (d < minD) minD = d
			}
			if (minD > bestD) {
				bestD = minD
				bestIdx = o
			}
		}
		if (bestIdx === -1 || bestD < 8) break
		centroids.push([buf[bestIdx]!, buf[bestIdx + 1]!, buf[bestIdx + 2]!])
	}

	const numC = centroids.length
	for (let iter = 0; iter < 6; iter++) {
		const sr = new Float64Array(numC)
		const sg = new Float64Array(numC)
		const sb = new Float64Array(numC)
		const cnt = new Uint32Array(numC)
		for (let p = 0; p < opaque.length; p++) {
			const o = opaque[p]!
			const r = buf[o]!
			const g = buf[o + 1]!
			const b = buf[o + 2]!
			let bestC = 0
			let bestD = Infinity
			for (let c = 0; c < numC; c++) {
				const cen = centroids[c]!
				const d = (r - cen[0]) ** 2 + (g - cen[1]) ** 2 + (b - cen[2]) ** 2
				if (d < bestD) {
					bestD = d
					bestC = c
				}
			}
			sr[bestC] += r
			sg[bestC] += g
			sb[bestC] += b
			cnt[bestC]++
		}
		for (let c = 0; c < numC; c++) {
			if (cnt[c]! > 0) {
				centroids[c] = [
					Math.round(sr[c]! / cnt[c]!),
					Math.round(sg[c]! / cnt[c]!),
					Math.round(sb[c]! / cnt[c]!)
				]
			}
		}
	}
	return centroids
}

export interface PixelQuantizeOptions {
	/** Pixel block size in source pixels (2..32; default 8). */
	pixelSize?: number
	paletteId?: PixelQuantizePaletteId
	paletteColors?: number
	ditherMode?: QuantizeDitherMode
}

export interface PixelQuantizeResult {
	width: number
	height: number
	data: Uint8ClampedArray
	paletteHex: string[]
}

/**
 * Downsamples an RGBA image to a crisp pixel-art grid, snaps alpha cleanly, and applies palette
 * quantization + optional Bayer 4x4 or Floyd-Steinberg dithering.
 */
export function quantizeRgbaToPixelArt(
	rgba: Uint8ClampedArray,
	width: number,
	height: number,
	options: PixelQuantizeOptions = {}
): PixelQuantizeResult {
	const block = Math.max(1, Math.min(64, Math.round(options.pixelSize ?? 8)))
	const gw = Math.max(4, Math.min(512, Math.round(width / block)))
	const gh = Math.max(4, Math.min(512, Math.round(height / block)))
	const sx = width / gw
	const sy = height / gh

	// 1. Crisp area-averaged downsample with clean alpha cutoff
	const work = new Float32Array(gw * gh * 4)
	const alphaSnap = new Uint8Array(gw * gh)
	const sampleBuf = new Uint8ClampedArray(gw * gh * 4)

	for (let gy = 0; gy < gh; gy++) {
		const y0 = Math.floor(gy * sy)
		const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil((gy + 1) * sy)))
		for (let gx = 0; gx < gw; gx++) {
			const x0 = Math.floor(gx * sx)
			const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil((gx + 1) * sx)))
			let rSum = 0
			let gSum = 0
			let bSum = 0
			let aSum = 0
			let count = 0
			let opaqueWeight = 0
			for (let py = y0; py < y1; py++) {
				for (let px = x0; px < x1; px++) {
					const o = (py * width + px) * 4
					const a = rgba[o + 3]!
					aSum += a
					if (a > 0) {
						rSum += rgba[o]! * a
						gSum += rgba[o + 1]! * a
						bSum += rgba[o + 2]! * a
						opaqueWeight += a
					}
					count++
				}
			}
			const gi = gy * gw + gx
			const go = gi * 4
			const avgA = count > 0 ? aSum / count : 0
			if (avgA >= 120 && opaqueWeight > 0) {
				const r = rSum / opaqueWeight
				const g = gSum / opaqueWeight
				const b = bSum / opaqueWeight
				work[go] = r
				work[go + 1] = g
				work[go + 2] = b
				work[go + 3] = 255
				alphaSnap[gi] = 255
				sampleBuf[go] = Math.round(r)
				sampleBuf[go + 1] = Math.round(g)
				sampleBuf[go + 2] = Math.round(b)
				sampleBuf[go + 3] = 255
			}
		}
	}

	// 2. Resolve palette
	const palId = options.paletteId ?? 'adaptive'
	const palette: Rgb[] =
		palId === 'adaptive'
			? extractAdaptivePalette(sampleBuf, options.paletteColors ?? 16)
			: PIXEL_QUANTIZE_PALETTES[palId].colors.map(parseHexRgb)

	const dither = options.ditherMode ?? 'bayer4'
	const out = new Uint8ClampedArray(gw * gh * 4)

	// 3. Quantize & dither
	for (let y = 0; y < gh; y++) {
		for (let x = 0; x < gw; x++) {
			const gi = y * gw + x
			const go = gi * 4
			if (alphaSnap[gi] === 0) continue

			let r = work[go]!
			let g = work[go + 1]!
			let b = work[go + 2]!

			if (dither === 'bayer4') {
				const bias = (BAYER_4X4[y & 3]![x & 3]! / 16 - 0.5) * 32
				r += bias
				g += bias
				b += bias
			}

			const q = nearestPaletteColor(
				Math.max(0, Math.min(255, r)),
				Math.max(0, Math.min(255, g)),
				Math.max(0, Math.min(255, b)),
				palette
			)
			out[go] = q[0]
			out[go + 1] = q[1]
			out[go + 2] = q[2]
			out[go + 3] = 255

			if (dither === 'floyd-steinberg') {
				const er = r - q[0]
				const eg = g - q[1]
				const eb = b - q[2]
				const spread = (nx: number, ny: number, wFrac: number) => {
					if (nx < 0 || nx >= gw || ny < 0 || ny >= gh) return
					const ni = ny * gw + nx
					if (alphaSnap[ni] === 0) return
					const no = ni * 4
					work[no] = work[no]! + er * wFrac
					work[no + 1] = work[no + 1]! + eg * wFrac
					work[no + 2] = work[no + 2]! + eb * wFrac
				}
				spread(x + 1, y, 7 / 16)
				spread(x - 1, y + 1, 3 / 16)
				spread(x, y + 1, 5 / 16)
				spread(x + 1, y + 1, 1 / 16)
			}
		}
	}

	return {
		width: gw,
		height: gh,
		data: out,
		paletteHex: palette.map(rgbToHex)
	}
}
