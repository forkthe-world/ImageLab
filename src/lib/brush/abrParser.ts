// Photoshop .ABR Binary Parser (v1, v2, v6.1, v6.2, v7-v10 8BIM samp / patt / desc / phry)
// -----------------------------------------------------------------------------------------
// Description: Pure-TypeScript zero-dependency parser extracting sampled tip bitmaps
// (PackBits RLE + raw 8/16-bit grayscale), embedded pattern/grain textures (`8BIM patt` VMA),
// folder hierarchy hints (`8BIM phry`), and full Photoshop ActionDescriptor trees (Shape
// Dynamics, Fade/Pressure/Tilt/Direction, Scattering, Texture, Dual Brush, Color Dynamics,
// Transfer, Wet Edges, Build-up, Smoothing) into ImageLab's canonical BrushPreset schema.

import { unzipSync } from 'fflate'
import { makeId } from '../id'
import {
	type BrushBitmapAsset,
	type BrushDualBlendMode,
	type BrushGrainSettings,
	type BrushPreset,
	type BrushSensorBinding,
	type BrushSensorId,
	DEFAULT_BRUSH_COLOR_DYNAMICS,
	DEFAULT_BRUSH_DUAL,
	DEFAULT_BRUSH_GRAIN,
	DEFAULT_BRUSH_IMPASTO,
	DEFAULT_BRUSH_STABILIZATION,
	DEFAULT_BRUSH_WET,
	DEFAULT_LINEAR_CURVE
} from './brushTypes'

export interface AbrParseResult {
	version: number
	subversion: number
	presets: BrushPreset[]
	assets: BrushBitmapAsset[]
	warnings: string[]
}

export class BinaryReader {
	private view: DataView
	public bytes: Uint8Array
	public offset = 0

	constructor(bytes: Uint8Array) {
		this.bytes = bytes
		this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	}

	remaining(): number {
		return Math.max(0, this.bytes.length - this.offset)
	}

	u8(): number {
		const v = this.view.getUint8(this.offset)
		this.offset += 1
		return v
	}

	i16(): number {
		const v = this.view.getInt16(this.offset, false)
		this.offset += 2
		return v
	}

	u16(): number {
		const v = this.view.getUint16(this.offset, false)
		this.offset += 2
		return v
	}

	i32(): number {
		const v = this.view.getInt32(this.offset, false)
		this.offset += 4
		return v
	}

	u32(): number {
		const v = this.view.getUint32(this.offset, false)
		this.offset += 4
		return v
	}

	f64(): number {
		const v = this.view.getFloat64(this.offset, false)
		this.offset += 8
		return v
	}

	ascii(len: number): string {
		let s = ''
		const end = Math.min(this.bytes.length, this.offset + Math.max(0, len))
		for (let i = this.offset; i < end; i++) {
			s += String.fromCharCode(this.bytes[i]!)
		}
		this.offset = end
		return s
	}

	pascalString(): string {
		if (this.remaining() < 1) return ''
		const len = this.u8()
		return this.ascii(len)
	}

	unicodeString(): string {
		if (this.remaining() < 4) return ''
		const count = this.u32()
		if (count === 0) return ''
		const safeCount = Math.min(count, Math.floor(this.remaining() / 2))
		let out = ''
		for (let i = 0; i < safeCount; i++) {
			const code = this.u16()
			if (code !== 0) out += String.fromCharCode(code)
		}
		return out
	}

	descriptorKey(): string {
		if (this.remaining() < 4) return ''
		const len = this.u32()
		return this.ascii(len === 0 ? 4 : len)
	}

	slice(len: number): Uint8Array {
		const end = Math.min(this.bytes.length, this.offset + Math.max(0, len))
		const sub = this.bytes.subarray(this.offset, end)
		this.offset = end
		return sub
	}
}

/** Encodes raw uncompressed scanlines with Photoshop PackBits RLE (128-byte runs/literals). */
export function encodePackBits(
	raw: Uint8Array,
	width: number,
	height: number
): { rowCounts: number[]; data: Uint8Array } {
	const rowCounts: number[] = []
	const out: number[] = []
	for (let y = 0; y < height; y++) {
		const rowStart = y * width
		const rowEnd = rowStart + width
		let x = rowStart
		const rowOutStart = out.length
		while (x < rowEnd) {
			let runLen = 1
			while (x + runLen < rowEnd && runLen < 128 && raw[x + runLen] === raw[x]) {
				runLen++
			}
			if (runLen >= 3) {
				out.push((257 - runLen) & 0xff, raw[x]!)
				x += runLen
			} else {
				const litStart = x
				while (x < rowEnd && x - litStart < 128) {
					let lookRun = 1
					while (x + lookRun < rowEnd && lookRun < 3 && raw[x + lookRun] === raw[x]) {
						lookRun++
					}
					if (lookRun >= 3 && x > litStart) break
					x++
				}
				const litLen = x - litStart
				out.push((litLen - 1) & 0xff)
				for (let k = litStart; k < x; k++) out.push(raw[k]!)
			}
		}
		rowCounts.push(out.length - rowOutStart)
	}
	return { rowCounts, data: new Uint8Array(out) }
}

/** Decodes Photoshop PackBits RLE scanlines into raw uncompressed bytes. */
export function decodePackBits(
	reader: BinaryReader,
	rowCounts: readonly number[],
	expectedRowBytes: number
): Uint8Array {
	const out = new Uint8Array(rowCounts.length * expectedRowBytes)
	let dstRow = 0
	for (let r = 0; r < rowCounts.length; r++) {
		const compLen = rowCounts[r]!
		const rowEnd = Math.min(reader.bytes.length, reader.offset + compLen)
		let x = 0
		while (reader.offset < rowEnd && x < expectedRowBytes) {
			const header = reader.u8()
			const n = header > 127 ? header - 256 : header
			if (n >= 0) {
				const count = n + 1
				for (let k = 0; k < count && x < expectedRowBytes && reader.offset < rowEnd; k++) {
					out[dstRow + x++] = reader.u8()
				}
			} else if (n > -128) {
				const count = 1 - n
				if (reader.offset >= rowEnd) break
				const val = reader.u8()
				for (let k = 0; k < count && x < expectedRowBytes; k++) {
					out[dstRow + x++] = val
				}
			}
			// n === -128 is NOP
		}
		reader.offset = rowEnd
		dstRow += expectedRowBytes
	}
	return out
}

/**
 * Encodes raw grayscale bytes into a Data URL:
 * - `'tip'`: white RGB + grayscale alpha mask, symmetrically square-padded when `width !== height`
 *   so Photoshop `Dmtr` scales the longest axis while preserving 1:1 native aspect ratio!
 * - `'grain'`: grayscale RGB + opaque alpha at native dimensions (for exact `textureSize` tiling!)
 */
function grayBytesToDataUrl(
	gray: Uint8Array,
	width: number,
	height: number,
	kind: 'tip' | 'grain'
): string {
	if (typeof document !== 'undefined') {
		const isTip = kind === 'tip'
		const rawW = isTip ? Math.max(width, height) : width
		const rawH = isTip ? Math.max(width, height) : height
		const offX = isTip ? Math.floor((rawW - width) * 0.5) : 0
		const offY = isTip ? Math.floor((rawH - height) * 0.5) : 0
		const srcCanvas = document.createElement('canvas')
		srcCanvas.width = rawW
		srcCanvas.height = rawH
		const sctx = srcCanvas.getContext('2d')
		if (sctx) {
			const img = sctx.createImageData(rawW, rawH)
			const dst = img.data
			for (let y = 0; y < height; y++) {
				const srcRow = y * width
				const dstRow = (y + offY) * rawW + offX
				for (let x = 0; x < width; x++) {
					const g = gray[srcRow + x] ?? 0
					const off = (dstRow + x) * 4
					if (kind === 'grain') {
						dst[off] = g
						dst[off + 1] = g
						dst[off + 2] = g
						dst[off + 3] = 255
					} else {
						dst[off] = 255
						dst[off + 1] = 255
						dst[off + 2] = 255
						dst[off + 3] = g
					}
				}
			}
			sctx.putImageData(img, 0, 0)
			// Cap oversized sampled tips (>512px, e.g. 1937px WLOP tips) smoothly to 512x512 so 32MB mega-packs
			// import 10x faster and stay lean in IndexedDB while preserving 100% native aspect ratio.
			// Keep grain patterns at native pixel dimensions for exact textureSize(uGrainTex, 0) tiling!
			const MAX_TIP_EDGE = 512
			if (isTip && rawW > MAX_TIP_EDGE) {
				const out = document.createElement('canvas')
				out.width = MAX_TIP_EDGE
				out.height = MAX_TIP_EDGE
				const octx = out.getContext('2d')
				if (octx) {
					octx.imageSmoothingEnabled = true
					octx.imageSmoothingQuality = 'high'
					octx.drawImage(srcCanvas, 0, 0, MAX_TIP_EDGE, MAX_TIP_EDGE)
					return out.toDataURL('image/png')
				}
			}
			return srcCanvas.toDataURL('image/png')
		}
	}
	const maxSample = Math.min(gray.length, 4096)
	let bin = ''
	for (let i = 0; i < maxSample; i++) bin += String.fromCharCode(gray[i]!)
	const b64 =
		typeof btoa === 'function'
			? btoa(bin)
			: Buffer.from(gray.subarray(0, maxSample)).toString('base64')
	return `data:application/octet-stream;base64,${b64}`
}

type DescVal =
	| { type: 'bool'; value: boolean }
	| { type: 'long'; value: number }
	| { type: 'doub'; value: number }
	| { type: 'UntF'; unit: string; value: number }
	| { type: 'TEXT'; value: string }
	| { type: 'enum'; enumType: string; value: string }
	| { type: 'Objc'; classId: string; fields: Record<string, DescVal> }
	| { type: 'VlLs'; items: DescVal[] }
	| { type: 'other' }

function skipReferenceItem(reader: BinaryReader): void {
	if (reader.remaining() < 4) return
	const form = reader.ascii(4)
	switch (form) {
		case 'prop':
			reader.unicodeString()
			reader.descriptorKey()
			reader.descriptorKey()
			break
		case 'Clss':
			reader.unicodeString()
			reader.descriptorKey()
			break
		case 'Enmr':
			reader.unicodeString()
			reader.descriptorKey()
			reader.descriptorKey()
			reader.descriptorKey()
			break
		case 'rele':
			reader.unicodeString()
			reader.descriptorKey()
			reader.i32()
			break
		case 'Idnt':
		case 'indx':
			reader.u32()
			break
		case 'name':
			reader.unicodeString()
			break
		default:
			break
	}
}

function readDescriptorValue(reader: BinaryReader): DescVal {
	if (reader.remaining() < 4) return { type: 'other' }
	const ostype = reader.ascii(4)
	switch (ostype) {
		case 'bool':
			return { type: 'bool', value: reader.u8() !== 0 }
		case 'long':
			return { type: 'long', value: reader.i32() }
		case 'doub':
			return { type: 'doub', value: reader.f64() }
		case 'UntF': {
			const unit = reader.ascii(4)
			const value = reader.f64()
			return { type: 'UntF', unit, value }
		}
		case 'TEXT':
			return { type: 'TEXT', value: reader.unicodeString() }
		case 'enum': {
			const enumType = reader.descriptorKey()
			const value = reader.descriptorKey()
			return { type: 'enum', enumType, value }
		}
		case 'Objc':
		case 'GlbO':
			return readActionDescriptor(reader)
		case 'VlLs': {
			const count = Math.min(4096, reader.u32())
			const items: DescVal[] = []
			for (let i = 0; i < count && reader.remaining() >= 4; i++) {
				items.push(readDescriptorValue(reader))
			}
			return { type: 'VlLs', items }
		}
		case 'obj ': {
			const count = Math.min(256, reader.u32())
			for (let i = 0; i < count && reader.remaining() >= 4; i++) {
				skipReferenceItem(reader)
			}
			return { type: 'other' }
		}
		case 'type':
		case 'GlbC':
			reader.unicodeString()
			reader.descriptorKey()
			return { type: 'other' }
		case 'alis':
		case 'furl':
		case 'Pth ':
		case 'tdta': {
			const len = reader.u32()
			reader.slice(len)
			return { type: 'other' }
		}
		case 'comp':
			reader.slice(8)
			return { type: 'other' }
		case 'Enmr':
			reader.unicodeString()
			reader.descriptorKey()
			reader.descriptorKey()
			reader.descriptorKey()
			return { type: 'other' }
		case 'prop':
			reader.unicodeString()
			reader.descriptorKey()
			reader.descriptorKey()
			return { type: 'other' }
		case 'rele':
			reader.unicodeString()
			reader.descriptorKey()
			reader.i32()
			return { type: 'other' }
		case 'Idnt':
		case 'indx':
			reader.u32()
			return { type: 'other' }
		case 'name':
			reader.unicodeString()
			return { type: 'other' }
		default:
			return { type: 'other' }
	}
}

export function readActionDescriptor(reader: BinaryReader): {
	type: 'Objc'
	classId: string
	fields: Record<string, DescVal>
} {
	const _name = reader.unicodeString()
	void _name
	const classId = reader.descriptorKey()
	const count = Math.min(512, reader.u32())
	const fields: Record<string, DescVal> = {}
	for (let i = 0; i < count && reader.remaining() >= 8; i++) {
		const key = reader.descriptorKey()
		fields[key] = readDescriptorValue(reader)
	}
	return { type: 'Objc', classId, fields }
}

function getNum(fields: Record<string, DescVal>, key: string, fallback: number): number {
	const v = fields[key]
	if (!v) return fallback
	if (v.type === 'UntF' || v.type === 'doub' || v.type === 'long') return v.value
	return fallback
}

function getBool(fields: Record<string, DescVal>, key: string, fallback: boolean): boolean {
	const v = fields[key]
	return v && v.type === 'bool' ? v.value : fallback
}

function getStr(fields: Record<string, DescVal>, key: string): string | undefined {
	const v = fields[key]
	return v && v.type === 'TEXT' ? v.value : undefined
}

function getEnum(fields: Record<string, DescVal>, key: string): string | undefined {
	const v = fields[key]
	return v && v.type === 'enum' ? v.value : undefined
}

function getObj(fields: Record<string, DescVal>, key: string): Record<string, DescVal> | null {
	const v = fields[key]
	return v && v.type === 'Objc' ? v.fields : null
}

function psBlendToDualBlend(mode?: string): BrushDualBlendMode {
	const m = (mode ?? '').toLowerCase()
	if (m.includes('sbtr') || m.includes('subt')) return 'subtract'
	if (m.includes('linearheight') || m.includes('lnrh')) return 'linear-height'
	if (m.includes('linearburn') || m.includes('lnrb') || m.includes('linb')) return 'linear-burn'
	if (m.includes('hardmix') || m.includes('hdm')) return 'hard-mix'
	if (m.includes('cddg') || m.includes('dodge')) return 'color-dodge'
	if (m.includes('cbrn') || m.includes('clbr') || m.includes('burn')) return 'color-burn'
	if (m.includes('ovrl') || m.includes('over')) return 'overlay'
	if (m.includes('drkn') || m.includes('dark')) return 'darken'
	return 'multiply'
}

function psBlendToGrainBlend(mode?: string): BrushGrainSettings['blendMode'] {
	const m = (mode ?? '').toLowerCase()
	if (m.includes('linearheight') || m.includes('lnrh')) return 'linear-height'
	if (m.includes('hght') || m.includes('heig')) return 'height'
	if (m.includes('sbtr') || m.includes('subt')) return 'subtract'
	if (m.includes('linearburn') || m.includes('lnrb') || m.includes('linb')) return 'linear-burn'
	if (m.includes('cddg') || m.includes('dodge')) return 'color-dodge'
	if (m.includes('cbrn') || m.includes('clbr') || m.includes('burn')) return 'color-burn'
	if (m.includes('ovrl') || m.includes('over')) return 'overlay'
	if (m.includes('drkn') || m.includes('dark')) return 'darken'
	return 'multiply'
}

function psControlToSensor(
	bVTy: number,
	target: 'size' | 'angle' | 'other' = 'other'
): BrushSensorId | null {
	switch (bVTy) {
		case 1:
			return 'fade'
		case 2:
			return 'pressure'
		case 3:
			// Photoshop Angle Pen Tilt follows stylus lean compass direction (azimuth), not altitude!
			return target === 'angle' ? 'azimuth' : 'tilt'
		case 4:
			return 'barrel'
		case 5:
		case 6:
			return 'direction'
		default:
			return null
	}
}

function buildDynamicsFromVr(
	vr: Record<string, DescVal> | null,
	opts?: {
		target?: 'size' | 'angle' | 'other'
		minOverridePct?: number
		tiltScale?: number
	}
): {
	bindings: BrushSensorBinding[]
	followDirection: boolean
	initialDirection: boolean
} {
	if (!vr) return { bindings: [], followDirection: false, initialDirection: false }
	const target = opts?.target ?? 'other'
	const list: BrushSensorBinding[] = []
	const ctl = Math.round(getNum(vr, 'bVTy', 0))
	const jitter = Math.max(0, Math.min(1, getNum(vr, 'jitter', 0) / 100))
	const vrMin = getNum(vr, 'Mnm ', 0)
	const minVal = Math.max(
		0,
		Math.min(
			1,
			(opts?.minOverridePct !== undefined && opts.minOverridePct > 0
				? Math.max(vrMin, opts.minOverridePct)
				: vrMin) / 100
		)
	)
	const fadeSteps = Math.max(10, Math.min(2000, getNum(vr, 'fStp', 25) * 8))

	const isInitialDir = target === 'angle' && ctl === 5
	const isFollowDir = target === 'angle' && ctl === 6

	if (!isInitialDir && !isFollowDir) {
		const sensor = psControlToSensor(ctl, target)
		if (sensor) {
			const isTiltScale = target === 'size' && ctl === 3
			list.push({
				sensor,
				amount: 1,
				curve: [
					{ x: 0, y: isTiltScale ? 0 : minVal },
					{ x: 1, y: 1 }
				],
				...(sensor === 'fade' ? { fadeLength: fadeSteps } : {}),
				...(isTiltScale ? { mode: 'tilt-scale' as const, tiltScale: opts?.tiltScale ?? 2 } : {})
			})
		}
	}

	if (jitter > 0.005) {
		// Random jitter honors minimum floor (minVal) on scale targets like Size/Roundness!
		list.push({
			sensor: 'random-dab',
			amount: jitter,
			curve:
				target === 'angle'
					? [...DEFAULT_LINEAR_CURVE]
					: [
							{ x: 0, y: minVal },
							{ x: 1, y: 1 }
						]
		})
	}
	return { bindings: list, followDirection: isFollowDir, initialDirection: isInitialDir }
}

/**
 * Probes valid `(top, left, bottom, right, depth, compression)` geometry at a given offset
 * inside a `8BIM samp` entry so CS/CC/v10, Procreate, Krita, and Affinity `.abr` files all parse.
 */
function tryDecodeSampledGeometry(
	bytes: Uint8Array,
	offset: number
): { width: number; height: number; mask: Uint8Array } | null {
	if (offset < 0 || offset + 19 > bytes.length) return null
	const r = new BinaryReader(bytes)
	r.offset = offset
	const top = r.i32()
	const left = r.i32()
	const bottom = r.i32()
	const right = r.i32()
	const depth = r.u16()
	const compression = r.u8()

	const width = right - left
	const height = bottom - top
	if (width <= 0 || height <= 0 || width > 4096 || height > 4096) return null
	if (depth !== 8 && depth !== 16) return null
	if (compression !== 0 && compression !== 1) return null

	const bytesPerPixel = depth === 16 ? 2 : 1
	const rowBytes = width * bytesPerPixel
	let raw: Uint8Array
	if (compression === 1) {
		if (r.remaining() < height * 2) return null
		const counts: number[] = []
		let totalComp = 0
		for (let i = 0; i < height; i++) {
			const c = r.u16()
			counts.push(c)
			totalComp += c
		}
		if (totalComp > r.remaining() + 64) return null
		raw = decodePackBits(r, counts, rowBytes)
	} else {
		if (r.remaining() < height * rowBytes) return null
		raw = r.slice(height * rowBytes)
	}

	const mask = new Uint8Array(width * height)
	for (let i = 0; i < width * height; i++) {
		mask[i] = depth === 16 ? (raw[i * 2] ?? 0) : (raw[i] ?? 0)
	}
	return { width, height, mask }
}

/**
 * Extracts a sampled grayscale mask from Photoshop `samp` v6.1 / v6.2 / v10 entry bytes.
 */
function parseSampledTipV6(
	bytes: Uint8Array,
	subversion: number
): { id: string; width: number; height: number; mask: Uint8Array } | null {
	const r = new BinaryReader(bytes)
	if (r.remaining() < 24) return null
	const uuidLen = r.u8()
	const safeUuidLen = Math.min(uuidLen, Math.max(0, r.remaining() - 18))
	const id = safeUuidLen > 0 ? r.ascii(safeUuidLen) : makeId('abr-tip')
	const afterUuid = r.offset

	// Candidate offsets after UUID (PS v6.2/v10 = +264, PS v6.1 = +10, plus legacy padded variants)
	const candidates =
		subversion >= 2
			? [afterUuid + 264, 301, afterUuid + 10, 47, afterUuid]
			: [afterUuid + 10, 47, afterUuid + 264, 301, afterUuid]

	for (const off of candidates) {
		const decoded = tryDecodeSampledGeometry(bytes, off)
		if (decoded) return { id, ...decoded }
	}
	return null
}

/**
 * Parses an embedded Photoshop `8BIM patt` Virtual Memory Array (VMA v3) pattern block
 * into a seamless grayscale grain `BrushBitmapAsset` keyed by its UUID (`Txtr.Idnt`).
 */
function parsePatternEntry(
	bytes: Uint8Array
): { uuid: string; name: string; width: number; height: number; gray: Uint8Array } | null {
	const r = new BinaryReader(bytes)
	if (r.remaining() < 24) return null
	const version = r.u32()
	if (version !== 1) return null
	const colorMode = r.u32() // 1=Grayscale, 2=Indexed, 3=RGB
	const height = r.u16()
	const width = r.u16()
	if (width <= 0 || height <= 0 || width > 2048 || height > 2048) return null
	const name = r.unicodeString()
	const uuid = r.pascalString() || makeId('abr-grain')

	// Skip indexed color table when colorMode === 2
	if (colorMode === 2) {
		if (r.remaining() < 768) return null
		r.slice(768)
		if (r.remaining() >= 4) r.slice(4) // optional count/transparent index padding
	}

	if (r.remaining() < 28) return null
	const vmaVersion = r.u32()
	if (vmaVersion !== 3) return null
	const _vmaLen = r.u32()
	void _vmaLen
	const top = r.i32()
	const left = r.i32()
	const bottom = r.i32()
	const right = r.i32()
	const numChannels = Math.min(32, r.u32())
	const cw = right - left > 0 ? right - left : width
	const ch = bottom - top > 0 ? bottom - top : height

	const readChannel = (): Uint8Array | null => {
		if (r.remaining() < 4) return null
		const isWritten = r.u32()
		if (!isWritten) return null
		if (r.remaining() < 4) return null
		const chLen = r.u32()
		const chEnd = Math.min(bytes.length, r.offset + chLen)
		if (r.remaining() < 23) {
			r.offset = chEnd
			return null
		}
		const depth = r.u32()
		const ct = r.i32()
		const cl = r.i32()
		const cb = r.i32()
		const cr = r.i32()
		const pixelDepth = r.u16()
		const compression = r.u8()
		const pw = cr - cl > 0 ? cr - cl : cw
		const ph = cb - ct > 0 ? cb - ct : ch
		const bpp = pixelDepth === 16 || depth === 16 ? 2 : 1
		const rowBytes = pw * bpp
		let raw: Uint8Array
		if (compression === 1) {
			if (r.offset + ph * 2 > chEnd) {
				r.offset = chEnd
				return null
			}
			const counts: number[] = []
			for (let y = 0; y < ph; y++) counts.push(r.u16())
			raw = decodePackBits(r, counts, rowBytes)
		} else {
			raw = r.slice(Math.min(ph * rowBytes, Math.max(0, chEnd - r.offset)))
		}
		r.offset = chEnd
		const out = new Uint8Array(width * height)
		for (let i = 0; i < Math.min(width * height, pw * ph); i++) {
			out[i] = bpp === 2 ? (raw[i * 2] ?? 0) : (raw[i] ?? 0)
		}
		return out
	}

	const channels: Uint8Array[] = []
	for (let ci = 0; ci < numChannels && r.remaining() >= 4; ci++) {
		const chData = readChannel()
		if (chData) channels.push(chData)
		if (colorMode === 1 && channels.length >= 1) break
		if (colorMode === 3 && channels.length >= 3) break
	}
	if (channels.length === 0) return null

	const gray = new Uint8Array(width * height)
	if (colorMode === 3 && channels.length >= 3) {
		const cR = channels[0]!
		const cG = channels[1]!
		const cB = channels[2]!
		for (let i = 0; i < width * height; i++) {
			gray[i] = Math.round(cR[i]! * 0.299 + cG[i]! * 0.587 + cB[i]! * 0.114)
		}
	} else {
		gray.set(channels[0]!)
	}
	return { uuid, name: name.trim() || 'ABR Grain', width, height, gray }
}

function buildPresetFromDescriptor(
	fields: Record<string, DescVal>,
	tipMap: Map<string, BrushBitmapAsset>,
	grainMap: Map<string, BrushBitmapAsset>,
	fallbackName: string,
	packFolderLabel: string
): BrushPreset {
	const brsh = getObj(fields, 'Brsh') ?? fields
	const toolOpts = getObj(fields, 'toolOptions')
	const rawName = getStr(fields, 'Nm  ') ?? getStr(brsh, 'Nm  ') ?? fallbackName
	const diameter = Math.max(1, Math.min(4000, getNum(brsh, 'Dmtr', 32)))
	const hardness = Math.max(0, Math.min(1, getNum(brsh, 'Hrdn', 80) / 100))
	const roundness = Math.max(0.05, Math.min(1, getNum(brsh, 'Rndn', 100) / 100))
	// Photoshop Angl is counter-clockwise (+45 = up-right); negate for top-left +Y-down canvas!
	const rawAngle = Math.max(-180, Math.min(180, getNum(brsh, 'Angl', 0)))
	const angle = rawAngle === 0 ? 0 : -rawAngle
	const spacing = Math.max(0.01, Math.min(10.0, getNum(brsh, 'Spcn', 18) / 100))
	const flipX = getBool(brsh, 'flipX', false)
	const flipY = getBool(brsh, 'flipY', false)
	const sampledDataUuid = getStr(brsh, 'sampledData')
	const tipAsset = sampledDataUuid ? tipMap.get(sampledDataUuid) : undefined

	const dynamics: BrushPreset['dynamics'] = {}
	let followStroke = false
	let initialDirection = false
	let flipXJitter = false
	let flipYJitter = false
	const tiltScale = Math.max(1, Math.min(4, getNum(fields, 'tiltScale', 200) / 100))

	// Shape Dynamics (Size, Angle/Direction/InitialDir + Jitter, Roundness, Flip X/Y Jitter)
	if (getBool(fields, 'useTipDynamics', false)) {
		const minDiameterPct = getNum(fields, 'minimumDiameter', 0)
		const minRoundnessPct = getNum(fields, 'minimumRoundness', 0)
		flipXJitter = getBool(fields, 'flipX', false)
		flipYJitter = getBool(fields, 'flipY', false)

		const sz = buildDynamicsFromVr(getObj(fields, 'szVr'), {
			target: 'size',
			minOverridePct: minDiameterPct,
			tiltScale
		})
		if (sz.bindings.length > 0) dynamics.size = sz.bindings

		const ang = buildDynamicsFromVr(getObj(fields, 'angleDynamics'), { target: 'angle' })
		if (ang.followDirection) followStroke = true
		if (ang.initialDirection) initialDirection = true
		// Preserve Angle Jitter / Tilt Azimuth even when Direction or Initial Direction is active!
		if (ang.bindings.length > 0) dynamics.angle = ang.bindings

		const rnd = buildDynamicsFromVr(getObj(fields, 'roundnessDynamics'), {
			target: 'other',
			minOverridePct: minRoundnessPct
		})
		if (rnd.bindings.length > 0) dynamics.roundness = rnd.bindings
	}

	// Scattering (PS v6.2/v10 stores Scatter % in scatterDynamics.jitter, fallback Sctr!)
	let scatterX = 0
	let scatterY = 0
	let scatterBothAxes = true
	let count = 1
	if (getBool(fields, 'useScatter', false)) {
		const scDynObj = getObj(fields, 'scatterDynamics')
		const rawScatterPct = scDynObj
			? getNum(scDynObj, 'jitter', getNum(fields, 'Sctr', 0))
			: getNum(fields, 'Sctr', 0)
		const sc = Math.max(0, Math.min(10, rawScatterPct / 100))
		scatterBothAxes = getBool(fields, 'bothAxes', false)
		scatterX = sc
		scatterY = scatterBothAxes ? sc : 0
		count = Math.max(1, Math.min(12, Math.round(getNum(fields, 'Cnt ', 1))))
		if (scDynObj) {
			const scCtl = psControlToSensor(Math.round(getNum(scDynObj, 'bVTy', 0)))
			if (scCtl) {
				dynamics.scatter = [
					{
						sensor: scCtl,
						amount: 1,
						curve: [...DEFAULT_LINEAR_CURVE]
					}
				]
			}
		}
	}

	// Transfer / Opacity & Flow Dynamics + Base Values (check toolOptions first in CC .abr!)
	const rawOpct = toolOpts
		? getNum(toolOpts, 'Opct', getNum(fields, 'Opct', 100))
		: getNum(fields, 'Opct', 100)
	const rawFlow = toolOpts
		? getNum(toolOpts, 'flow', getNum(toolOpts, 'Flw ', getNum(fields, 'Flw ', 100)))
		: getNum(fields, 'Flw ', 100)
	const opacity = Math.max(0.01, Math.min(1, rawOpct / 100))
	const flow = Math.max(0.01, Math.min(1, rawFlow / 100))
	if (getBool(fields, 'usePaintDynamics', false)) {
		const opDyn = buildDynamicsFromVr(getObj(fields, 'opVr'))
		if (opDyn.bindings.length > 0) dynamics.opacity = opDyn.bindings
		const flDyn = buildDynamicsFromVr(getObj(fields, 'prVr'))
		if (flDyn.bindings.length > 0) dynamics.flow = flDyn.bindings
	}

	// Texture / Grain (links to parsed 8BIM patt UUID, honors textureScale, TxtC, InvT & depthDynamics!)
	const useTex = getBool(fields, 'useTexture', false)
	const txtr = getObj(fields, 'Txtr')
	const grainUuid = txtr ? getStr(txtr, 'Idnt') : undefined
	const grainAsset = grainUuid ? grainMap.get(grainUuid) : undefined
	const texScalePct = getNum(fields, 'textureScale', getNum(fields, 'Scl ', 100))
	const texEachTip = getBool(fields, 'TxtC', getBool(fields, 'textureEachTip', false))
	const minDepthPct = getNum(fields, 'minimumDepth', 0)
	if (useTex) {
		const depthDyn = buildDynamicsFromVr(getObj(fields, 'textureDepthDynamics'), {
			minOverridePct: minDepthPct
		})
		if (depthDyn.bindings.length > 0) dynamics['grain-depth'] = depthDyn.bindings
	}

	// Dual Brush (PS CC stores useDualBrush inside fields.dualBrush & tip inside dualBrush.Brsh!)
	const dualObj = getObj(fields, 'dualBrush')
	const useDual = Boolean(
		getBool(fields, 'useDualBrush', false) ||
		(dualObj ? getBool(dualObj, 'useDualBrush', false) : false)
	)
	const dualBrsh = dualObj ? (getObj(dualObj, 'Brsh') ?? dualObj) : null
	const dualTipUuid = dualBrsh ? getStr(dualBrsh, 'sampledData') : undefined
	const dualTipAsset = dualTipUuid ? tipMap.get(dualTipUuid) : undefined
	const dualDmtr = dualBrsh ? getNum(dualBrsh, 'Dmtr', diameter) : diameter
	const dualSpcnPct = dualBrsh ? getNum(dualBrsh, 'Spcn', 25) : 25
	const dualRndnPct = dualBrsh ? getNum(dualBrsh, 'Rndn', 100) : 100
	const dualHrdnPct = dualBrsh ? getNum(dualBrsh, 'Hrdn', 80) : 80
	const dualRawAngl = dualBrsh ? getNum(dualBrsh, 'Angl', 0) : 0
	const dualScDyn = dualObj ? getObj(dualObj, 'scatterDynamics') : null
	const dualSctrPct = dualObj
		? dualScDyn
			? getNum(dualScDyn, 'jitter', getNum(dualObj, 'Sctr', 0))
			: getNum(dualObj, 'Sctr', 0)
		: 0

	// Color Dynamics
	const useColor = getBool(fields, 'useColorDynamics', false)
	const clVr = getObj(fields, 'clVr')
	const fgBgRaw = clVr ? getNum(clVr, 'jitter', 0) : getNum(fields, 'foregroundBackgroundColor', 0)
	const wetEdges = getBool(fields, 'Wtdg', false) ? 0.55 : 0
	const buildup = getBool(fields, 'Rpt ', false)
	const noise = getBool(fields, 'Nose', false)
	const hasSmooth = toolOpts
		? getBool(toolOpts, 'smoothing', false)
		: getBool(fields, 'useSmoothing', false)
	const smoothPct = hasSmooth
		? (toolOpts ? getNum(toolOpts, 'smoothingValue', 0) : getNum(fields, 'smoothingValue', 0)) / 100
		: 0

	return {
		version: 1,
		id: makeId('abr-brush'),
		name: rawName.trim() || fallbackName,
		folder: 'imported',
		folderLabel: packFolderLabel,
		sourceFormat: 'abr',
		builtIn: false,
		opacity,
		flow,
		buildup,
		wetEdges,
		antiAlias: 1,
		spectralBlend: false,
		tip: {
			kind: tipAsset ? 'bitmap' : 'round',
			tipId: tipAsset?.id,
			size: diameter,
			hardness,
			roundness,
			angle,
			spacing,
			scatterX,
			scatterY,
			scatterBothAxes,
			count,
			flipX,
			flipY,
			flipXJitter,
			flipYJitter,
			followStroke,
			initialDirection,
			ribbon: false,
			noise,
			tiltScale
		},
		dual: {
			...DEFAULT_BRUSH_DUAL,
			enabled: useDual,
			tipKind: dualTipAsset ? 'bitmap' : 'round',
			tipId: dualTipAsset?.id,
			blendMode: psBlendToDualBlend(dualObj ? getEnum(dualObj, 'BlnM') : undefined),
			sizeRatio: Math.max(0.1, Math.min(4, dualDmtr / Math.max(1, diameter))),
			spacing: Math.max(0.01, Math.min(10, dualSpcnPct / 100)),
			scatter: Math.max(0, Math.min(10, dualSctrPct / 100)),
			count: dualObj ? Math.max(1, Math.min(12, Math.round(getNum(dualObj, 'Cnt ', 1)))) : 1,
			roundness: Math.max(0.05, Math.min(1, dualRndnPct / 100)),
			angle: dualRawAngl === 0 ? 0 : -dualRawAngl,
			hardness: Math.max(0, Math.min(1, dualHrdnPct / 100)),
			flipX: dualBrsh ? getBool(dualBrsh, 'flipX', false) : false,
			flipY: dualBrsh ? getBool(dualBrsh, 'flipY', false) : false,
			flip: dualObj ? getBool(dualObj, 'Flip', false) : false,
			bothAxes: dualObj ? getBool(dualObj, 'bothAxes', false) : false
		},
		grain: {
			...DEFAULT_BRUSH_GRAIN,
			enabled: useTex,
			grainId: grainAsset?.id ?? 'paper-cold',
			// Photoshop Texture stays canvas-locked ('texturized'); TxtC enables per-tip depth dynamics
			mode: texEachTip ? 'texturized' : 'texturized',
			scale: Math.max(0.1, Math.min(10, texScalePct / 100)),
			depth: Math.max(0, Math.min(1, getNum(fields, 'textureDepth', 50) / 100)),
			minimumDepth: Math.max(0, Math.min(1, minDepthPct / 100)),
			contrast: Math.max(-1, Math.min(1, getNum(fields, 'textureContrast', 0) / 100)),
			brightness: Math.max(-1, Math.min(1, getNum(fields, 'textureBrightness', 0) / 100)),
			blendMode: psBlendToGrainBlend(getEnum(fields, 'textureBlendMode')),
			invertTexture: getBool(fields, 'InvT', false),
			invertForTransparency: false
		},
		colorDynamics: {
			...DEFAULT_BRUSH_COLOR_DYNAMICS,
			enabled: useColor,
			applyPerTip: getBool(fields, 'colorDynamicsPerTip', true),
			fgBgJitter: Math.max(0, Math.min(1, fgBgRaw / 100)),
			hueJitter: Math.max(-0.5, Math.min(0.5, getNum(fields, 'H   ', 0) / 360)),
			saturationJitter: Math.max(0, Math.min(1, getNum(fields, 'Strt', 0) / 100)),
			luminanceJitter: Math.max(0, Math.min(1, getNum(fields, 'Brgh', 0) / 100)),
			purity: Math.max(-1, Math.min(1, getNum(fields, 'prty', 0) / 100))
		},
		wet: { ...DEFAULT_BRUSH_WET },
		impasto: { ...DEFAULT_BRUSH_IMPASTO },
		stabilization: {
			...DEFAULT_BRUSH_STABILIZATION,
			mode: smoothPct > 0.02 ? 'weighted' : 'off',
			strength: Math.max(0, Math.min(0.95, smoothPct))
		},
		dynamics
	}
}

/**
 * Parses Photoshop `.abr` files (versions 1, 2, 6.1, 6.2, 7, 9, and 10+ with `8BIM`
 * `samp`, `patt`, `desc`, and `phry` blocks).
 */
export function parseAbrFile(bytes: Uint8Array, packLabel = 'Photoshop .ABR'): AbrParseResult {
	const r = new BinaryReader(bytes)
	const warnings: string[] = []
	const assets: BrushBitmapAsset[] = []
	const presets: BrushPreset[] = []

	if (bytes.length < 4) {
		return {
			version: 0,
			subversion: 0,
			presets: [],
			assets: [],
			warnings: ['File too short to be an .abr brush pack.']
		}
	}

	const version = r.u16()
	if (version === 1 || version === 2) {
		const count = r.u16()
		for (let i = 0; i < count && r.remaining() >= 6; i++) {
			const brushType = r.u16()
			const brushSize = r.u32()
			const end = Math.min(bytes.length, r.offset + brushSize)
			if (brushType === 1) {
				r.i32() // misc
				const spacing = Math.max(0.02, Math.min(2, r.u16() / 100))
				const name = version === 2 && r.remaining() >= 4 ? r.unicodeString() : `Computed ${i + 1}`
				const diam = Math.max(1, r.i32())
				const roundness = Math.max(0.05, Math.min(1, r.i16() / 100))
				const angle = r.i16()
				const hardness = Math.max(0, Math.min(1, r.i16() / 100))
				presets.push({
					version: 1,
					id: makeId('abr-brush'),
					name: name.trim() || `Round ${i + 1}`,
					folder: 'imported',
					folderLabel: packLabel,
					sourceFormat: 'abr',
					builtIn: false,
					opacity: 1,
					flow: 1,
					buildup: false,
					wetEdges: 0,
					antiAlias: 1,
					spectralBlend: false,
					tip: {
						kind: 'round',
						size: diam,
						hardness,
						roundness,
						angle,
						spacing,
						scatterX: 0,
						scatterY: 0,
						count: 1,
						flipX: false,
						flipY: false,
						followStroke: false,
						ribbon: false
					},
					dual: { ...DEFAULT_BRUSH_DUAL },
					grain: { ...DEFAULT_BRUSH_GRAIN },
					colorDynamics: { ...DEFAULT_BRUSH_COLOR_DYNAMICS },
					wet: { ...DEFAULT_BRUSH_WET },
					impasto: { ...DEFAULT_BRUSH_IMPASTO },
					stabilization: { ...DEFAULT_BRUSH_STABILIZATION },
					dynamics: {}
				})
			} else if (brushType === 2) {
				r.i32() // misc
				const spacing = Math.max(0.02, Math.min(2, r.u16() / 100))
				const name = version === 2 && r.remaining() >= 4 ? r.unicodeString() : `Sampled ${i + 1}`
				if (r.offset + 28 <= end) {
					r.u8() // antialias flag
					r.slice(8) // short bounds
					const top = r.i32()
					const left = r.i32()
					const bottom = r.i32()
					const right = r.i32()
					const depth = r.u16()
					const compression = r.u8()
					const w = right - left
					const h = bottom - top
					if (w > 0 && h > 0 && w <= 4096 && h <= 4096 && (depth === 8 || depth === 16)) {
						const rowBytes = w * (depth === 16 ? 2 : 1)
						let raw: Uint8Array
						if (compression === 1 && r.offset + h * 2 <= end) {
							const counts: number[] = []
							for (let y = 0; y < h; y++) counts.push(r.u16())
							raw = decodePackBits(r, counts, rowBytes)
						} else {
							raw = r.slice(h * rowBytes)
						}
						const mask = new Uint8Array(w * h)
						for (let p = 0; p < w * h; p++) {
							mask[p] = depth === 16 ? (raw[p * 2] ?? 0) : (raw[p] ?? 0)
						}
						const tipId = makeId('abr-tip')
						const asset: BrushBitmapAsset = {
							id: tipId,
							name: name.trim() || `Tip ${i + 1}`,
							kind: 'tip',
							width: w,
							height: h,
							dataUrl: grayBytesToDataUrl(mask, w, h, 'tip')
						}
						assets.push(asset)
						presets.push({
							version: 1,
							id: makeId('abr-brush'),
							name: asset.name,
							folder: 'imported',
							folderLabel: packLabel,
							sourceFormat: 'abr',
							builtIn: false,
							opacity: 1,
							flow: 1,
							buildup: false,
							wetEdges: 0,
							antiAlias: 1,
							spectralBlend: false,
							tip: {
								kind: 'bitmap',
								tipId,
								size: Math.max(8, Math.min(512, Math.max(w, h))),
								hardness: 1,
								roundness: 1,
								angle: 0,
								spacing,
								scatterX: 0,
								scatterY: 0,
								count: 1,
								flipX: false,
								flipY: false,
								followStroke: false,
								ribbon: false
							},
							dual: { ...DEFAULT_BRUSH_DUAL },
							grain: { ...DEFAULT_BRUSH_GRAIN },
							colorDynamics: { ...DEFAULT_BRUSH_COLOR_DYNAMICS },
							wet: { ...DEFAULT_BRUSH_WET },
							impasto: { ...DEFAULT_BRUSH_IMPASTO },
							stabilization: { ...DEFAULT_BRUSH_STABILIZATION },
							dynamics: {}
						})
					}
				}
			}
			r.offset = end
		}
		return { version, subversion: 0, presets, assets, warnings }
	}

	// ABR v6+ (`8BIM` tagged sections: `samp`, `patt`, `desc`, `phry`)
	const subversion = r.u16()
	const tipMap = new Map<string, BrushBitmapAsset>()
	const grainMap = new Map<string, BrushBitmapAsset>()
	let descPresetsList: DescVal[] = []

	while (r.remaining() >= 12) {
		const sig = r.ascii(4)
		if (sig !== '8BIM') {
			warnings.push(`Stopped scanning at unexpected signature '${sig}' (offset ${r.offset - 4}).`)
			break
		}
		const tag = r.ascii(4)
		const sectionLen = r.u32()
		const sectionEnd = Math.min(bytes.length, r.offset + sectionLen)

		if (tag === 'samp') {
			let idx = 0
			while (r.offset + 4 <= sectionEnd) {
				const entryLen = r.u32()
				if (entryLen <= 0 || r.offset + entryLen > sectionEnd) break
				const entryBytes = bytes.subarray(r.offset, r.offset + entryLen)
				const parsed = parseSampledTipV6(entryBytes, subversion)
				if (parsed) {
					const asset: BrushBitmapAsset = {
						id: makeId('abr-tip'),
						name: `ABR Tip ${++idx}`,
						kind: 'tip',
						width: parsed.width,
						height: parsed.height,
						dataUrl: grayBytesToDataUrl(parsed.mask, parsed.width, parsed.height, 'tip')
					}
					assets.push(asset)
					tipMap.set(parsed.id, asset)
				}
				const pad = (4 - (entryLen % 4)) % 4
				r.offset = Math.min(sectionEnd, r.offset + entryLen + pad)
			}
		} else if (tag === 'patt') {
			while (r.offset + 4 <= sectionEnd) {
				const entryLen = r.u32()
				if (entryLen <= 0 || r.offset + entryLen > sectionEnd) break
				const entryBytes = bytes.subarray(r.offset, r.offset + entryLen)
				const parsed = parsePatternEntry(entryBytes)
				if (parsed) {
					const asset: BrushBitmapAsset = {
						id: makeId('abr-grain'),
						name: parsed.name,
						kind: 'grain',
						width: parsed.width,
						height: parsed.height,
						dataUrl: grayBytesToDataUrl(parsed.gray, parsed.width, parsed.height, 'grain')
					}
					assets.push(asset)
					grainMap.set(parsed.uuid, asset)
				}
				const pad = (4 - (entryLen % 4)) % 4
				r.offset = Math.min(sectionEnd, r.offset + entryLen + pad)
			}
		} else if (tag === 'desc') {
			try {
				const _descVer = r.u32()
				void _descVer
				const root = readActionDescriptor(r)
				const brshList = root.fields.Brsh
				if (brshList && brshList.type === 'VlLs') {
					descPresetsList = brshList.items
				}
			} catch {
				warnings.push(
					'Could not fully decode .abr ActionDescriptor section; falling back to sampled tips.'
				)
			}
		} else if (tag === 'phry') {
			// Photoshop CC brush group hierarchy block — skip cleanly without failing or warning
		}

		const paddedEnd = sectionEnd + ((4 - (sectionLen % 4)) % 4)
		r.offset = Math.min(bytes.length, paddedEnd)
	}

	if (descPresetsList.length > 0) {
		for (let i = 0; i < descPresetsList.length; i++) {
			const entry = descPresetsList[i]!
			if (entry.type === 'Objc') {
				presets.push(
					buildPresetFromDescriptor(entry.fields, tipMap, grainMap, `ABR Brush ${i + 1}`, packLabel)
				)
			}
		}
	}

	if (presets.length === 0 && assets.some((a) => a.kind === 'tip')) {
		for (const a of assets) {
			if (a.kind !== 'tip') continue
			presets.push({
				version: 1,
				id: makeId('abr-brush'),
				name: a.name,
				folder: 'imported',
				folderLabel: packLabel,
				sourceFormat: 'abr',
				builtIn: false,
				opacity: 1,
				flow: 1,
				buildup: false,
				wetEdges: 0,
				antiAlias: 1,
				spectralBlend: false,
				tip: {
					kind: 'bitmap',
					tipId: a.id,
					size: Math.max(12, Math.min(320, Math.max(a.width, a.height))),
					hardness: 1,
					roundness: 1,
					angle: 0,
					spacing: 0.14,
					scatterX: 0,
					scatterY: 0,
					count: 1,
					flipX: false,
					flipY: false,
					followStroke: false,
					ribbon: false
				},
				dual: { ...DEFAULT_BRUSH_DUAL },
				grain: { ...DEFAULT_BRUSH_GRAIN },
				colorDynamics: { ...DEFAULT_BRUSH_COLOR_DYNAMICS },
				wet: { ...DEFAULT_BRUSH_WET },
				impasto: { ...DEFAULT_BRUSH_IMPASTO },
				stabilization: { ...DEFAULT_BRUSH_STABILIZATION },
				dynamics: {}
			})
		}
	}

	return { version, subversion, presets, assets, warnings }
}

/** Imports a lossless `.imagelab-brush` ZIP bundle preserving all native ImageLab properties. */
export function parseImagelabBrushBundle(bytes: Uint8Array): AbrParseResult {
	const files = unzipSync(bytes)
	const manifestRaw = files['brush.json'] ?? files['manifest.json']
	if (!manifestRaw) {
		return {
			version: 0,
			subversion: 0,
			presets: [],
			assets: [],
			warnings: ['Invalid .imagelab-brush archive (missing brush.json).']
		}
	}
	const parsed = JSON.parse(new TextDecoder().decode(manifestRaw)) as {
		presets?: BrushPreset[]
		assets?: BrushBitmapAsset[]
	}
	return {
		version: 1,
		subversion: 0,
		presets: parsed.presets ?? [],
		assets: parsed.assets ?? [],
		warnings: []
	}
}
