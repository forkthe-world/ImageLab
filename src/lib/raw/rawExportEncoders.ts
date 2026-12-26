// Pure-TypeScript 16-bit PNG & 16-bit Baseline TIFF Encoders
// ----------------------------------------------------------
// Description: Zero-extra-dependency binary encoders for lossless 16-bit/channel PNG (DEFLATE via
// fflate) and uncompressed Baseline 16-bit/channel RGB TIFF, plus full-resolution linear RAW
// development combining RawDevelopParams + Darkroom ColorAdjustments.

import { zlibSync } from 'fflate'
import { evaluateDarkroomRgb } from '../darkroomMath'
import type { ColorAdjustments, LayerRawSpec } from '../types'
import { evaluateRawDevelopPixel, float16ToFloat32 } from './rawMath'

const PNG_SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])

const CRC_TABLE = (() => {
	const table = new Uint32Array(256)
	for (let n = 0; n < 256; n++) {
		let c = n
		for (let k = 0; k < 8; k++) {
			c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
		}
		table[n] = c >>> 0
	}
	return table
})()

function crc32(data: Uint8Array): number {
	let c = 0xffffffff
	for (let i = 0; i < data.length; i++) {
		c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8)
	}
	return (c ^ 0xffffffff) >>> 0
}

function makePngChunk(type: string, payload: Uint8Array): Uint8Array {
	const out = new Uint8Array(12 + payload.length)
	const view = new DataView(out.buffer)
	view.setUint32(0, payload.length, false)
	for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
	out.set(payload, 8)
	const crc = crc32(out.subarray(4, 8 + payload.length))
	view.setUint32(8 + payload.length, crc, false)
	return out
}

/**
 * Encodes a 16-bit/channel RGB or RGBA buffer (`Uint16Array`, `0..65535` per channel)
 * into a standards-compliant 16-bit PNG (big-endian sample order, optional pHYs DPI chunk).
 */
export function encodePng16(
	width: number,
	height: number,
	samples16: Uint16Array,
	channels: 3 | 4 = 3,
	dpi = 300
): Uint8Array {
	const ihdr = new Uint8Array(13)
	const ihdrView = new DataView(ihdr.buffer)
	ihdrView.setUint32(0, width, false)
	ihdrView.setUint32(4, height, false)
	ihdr[8] = 16 // 16-bit per channel
	ihdr[9] = channels === 4 ? 6 : 2 // RGBA or RGB
	ihdr[10] = 0
	ihdr[11] = 0
	ihdr[12] = 0

	// Optional pHYs chunk for print DPI metadata
	const phys = new Uint8Array(9)
	const physView = new DataView(phys.buffer)
	const ppm = Math.round(Math.max(1, dpi) / 0.0254)
	physView.setUint32(0, ppm, false)
	physView.setUint32(4, ppm, false)
	phys[8] = 1 // meters

	// Pack scanlines with Sub filter (type 1) or None (0); big-endian 16-bit words per PNG spec
	const rowBytes = width * channels * 2
	const raw = new Uint8Array(height * (rowBytes + 1))
	for (let y = 0; y < height; y++) {
		const rowOut = y * (rowBytes + 1)
		raw[rowOut] = 0 // Filter: None
		const rowIn = y * width * channels
		let dst = rowOut + 1
		for (let i = 0; i < width * channels; i++) {
			const v = samples16[rowIn + i] ?? 0
			raw[dst++] = (v >>> 8) & 0xff
			raw[dst++] = v & 0xff
		}
	}

	const compressed = zlibSync(raw, { level: 6 })
	const cIhdr = makePngChunk('IHDR', ihdr)
	const cPhys = makePngChunk('pHYs', phys)
	const cIdat = makePngChunk('IDAT', compressed)
	const cIend = makePngChunk('IEND', new Uint8Array(0))

	const total = PNG_SIG.length + cIhdr.length + cPhys.length + cIdat.length + cIend.length
	const png = new Uint8Array(total)
	let off = 0
	for (const part of [PNG_SIG, cIhdr, cPhys, cIdat, cIend]) {
		png.set(part, off)
		off += part.length
	}
	return png
}

/**
 * Encodes a 16-bit/channel RGB buffer (`Uint16Array`, `width * height * 3`)
 * into an uncompressed Baseline Little-Endian 16-bit TIFF (compatible with Photoshop,
 * Capture One, Lightroom, Affinity, and print RIPs).
 */
export function encodeTiff16Rgb(
	width: number,
	height: number,
	rgb16: Uint16Array,
	dpi = 300
): Uint8Array {
	const stripByteCount = width * height * 3 * 2
	const numEntries = 12
	const ifdOffset = 8
	const ifdSize = 2 + numEntries * 12 + 4
	const extraOffset = ifdOffset + ifdSize
	// Extra values: BitsPerSample (6 bytes), XResolution (8 bytes), YResolution (8 bytes) = 22 bytes (pad to 24)
	const bpsOffset = extraOffset
	const xResOffset = bpsOffset + 6
	const yResOffset = xResOffset + 8
	const pixelOffset = (yResOffset + 8 + 3) & ~3

	const out = new Uint8Array(pixelOffset + stripByteCount)
	const view = new DataView(out.buffer)

	// TIFF Header: "II" (little-endian), magic 42, IFD0 offset = 8
	out[0] = 0x49
	out[1] = 0x49
	view.setUint16(2, 42, true)
	view.setUint32(4, ifdOffset, true)

	view.setUint16(ifdOffset, numEntries, true)
	let cur = ifdOffset + 2
	const writeEntry = (tag: number, type: number, count: number, valueOrOffset: number) => {
		view.setUint16(cur, tag, true)
		view.setUint16(cur + 2, type, true)
		view.setUint32(cur + 4, count, true)
		if (type === 3 && count === 1) {
			view.setUint16(cur + 8, valueOrOffset, true)
			view.setUint16(cur + 10, 0, true)
		} else {
			view.setUint32(cur + 8, valueOrOffset, true)
		}
		cur += 12
	}

	// Standard Baseline TIFF tags in strictly ascending tag order
	writeEntry(256, 4, 1, width) // ImageWidth (LONG)
	writeEntry(257, 4, 1, height) // ImageLength (LONG)
	writeEntry(258, 3, 3, bpsOffset) // BitsPerSample = [16, 16, 16] (SHORT x 3)
	writeEntry(259, 3, 1, 1) // Compression = 1 (None)
	writeEntry(262, 3, 1, 2) // PhotometricInterpretation = 2 (RGB)
	writeEntry(273, 4, 1, pixelOffset) // StripOffsets
	writeEntry(277, 3, 1, 3) // SamplesPerPixel = 3
	writeEntry(278, 4, 1, height) // RowsPerStrip
	writeEntry(279, 4, 1, stripByteCount) // StripByteCounts
	writeEntry(282, 5, 1, xResOffset) // XResolution (RATIONAL)
	writeEntry(283, 5, 1, yResOffset) // YResolution (RATIONAL)
	writeEntry(296, 3, 1, 2) // ResolutionUnit = 2 (Inches)
	view.setUint32(cur, 0, true) // Next IFD = 0

	// Extra tag payloads
	view.setUint16(bpsOffset, 16, true)
	view.setUint16(bpsOffset + 2, 16, true)
	view.setUint16(bpsOffset + 4, 16, true)
	const safeDpi = Math.max(1, Math.round(dpi))
	view.setUint32(xResOffset, safeDpi, true)
	view.setUint32(xResOffset + 4, 1, true)
	view.setUint32(yResOffset, safeDpi, true)
	view.setUint32(yResOffset + 4, 1, true)

	// Pixel data (little-endian 16-bit RGB)
	let pOff = pixelOffset
	for (let i = 0; i < width * height * 3; i++) {
		view.setUint16(pOff, rgb16[i] ?? 0, true)
		pOff += 2
	}
	return out
}

/**
 * Develops a linear RGBA16F RAW sensor buffer into 16-bit RGB samples (`Uint16Array`)
 * applying both `rawSpec.develop` (linear WB, EV, highlight recovery, profile) and
 * downstream Darkroom `ColorAdjustments` (curves, wheels, contrast, shadows/highlights).
 */
export function developLinearHalfBufferToRgb16(
	halfFloatRgba: Uint16Array,
	width: number,
	height: number,
	rawSpec: LayerRawSpec,
	adjustments?: ColorAdjustments
): Uint16Array {
	const out = new Uint16Array(width * height * 3)
	for (let y = 0; y < height; y++) {
		const uvY = (y + 0.5) / Math.max(1, height)
		for (let x = 0; x < width; x++) {
			const uvX = (x + 0.5) / Math.max(1, width)
			const si = (y * width + x) * 4
			const rLin = float16ToFloat32(halfFloatRgba[si] ?? 0)
			const gLin = float16ToFloat32(halfFloatRgba[si + 1] ?? 0)
			const bLin = float16ToFloat32(halfFloatRgba[si + 2] ?? 0)

			let rgb = evaluateRawDevelopPixel(
				[rLin, gLin, bLin],
				rawSpec.develop,
				rawSpec.asShotKelvin,
				rawSpec.asShotTint,
				uvX,
				uvY
			)
			if (adjustments) {
				rgb = evaluateDarkroomRgb(rgb, adjustments)
			}
			const di = (y * width + x) * 3
			out[di] = Math.round(Math.max(0, Math.min(1, rgb[0])) * 65535)
			out[di + 1] = Math.round(Math.max(0, Math.min(1, rgb[1])) * 65535)
			out[di + 2] = Math.round(Math.max(0, Math.min(1, rgb[2])) * 65535)
		}
	}
	return out
}

/**
 * Converts an 8-bit Canvas2D RGBA buffer into 16-bit RGB samples (`Uint16Array`, `v * 257`)
 * so non-RAW layers can also export cleanly to 16-bit PNG / TIFF.
 */
export function rgba8ToRgb16(rgba8: Uint8ClampedArray, width: number, height: number): Uint16Array {
	const out = new Uint16Array(width * height * 3)
	const count = width * height
	for (let i = 0; i < count; i++) {
		const si = i * 4
		const di = i * 3
		out[di] = (rgba8[si] ?? 0) * 257
		out[di + 1] = (rgba8[si + 1] ?? 0) * 257
		out[di + 2] = (rgba8[si + 2] ?? 0) * 257
	}
	return out
}
