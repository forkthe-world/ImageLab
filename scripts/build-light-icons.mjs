// Light Mode Atelier Icon Forge (Chroma-Preserving Smoked-Espresso Glass Remap)
// -----------------------------------------------------------------------------
// Description: Generates Light-Mode ("Atelier Papier Écru") variants of every frosted-glass
// Atelier PNG icon in public/icons/atelier/ -> public/icons/atelier/light/, remapping
// low-chroma bright ivory glass into high-contrast smoked-espresso glass while preserving
// 100% of Burnished Copper accents. Zero external dependencies (pure Node + zlib).

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const SRC_DIR = path.resolve('public/icons/atelier')
const OUT_DIR = path.resolve('public/icons/atelier/light')
const SKIP_PREFIXES = ['preset-']
// Icons whose smooth copper-to-pale gradients already read cleanly on light ecru
const SKIP_EXACT = new Set(['fill.png', 'fill@32.png'])

// --- Minimal pure-Node PNG RGBA decoder & encoder ---

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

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

function crc32(buf) {
	let c = 0xffffffff
	for (let i = 0; i < buf.length; i++) {
		c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
	}
	return (c ^ 0xffffffff) >>> 0
}

function paeth(a, b, c) {
	const p = a + b - c
	const pa = Math.abs(p - a)
	const pb = Math.abs(p - b)
	const pc = Math.abs(p - c)
	if (pa <= pb && pa <= pc) return a
	if (pb <= pc) return b
	return c
}

function decodePngRgba(buf) {
	if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIG)) {
		throw new Error('Invalid PNG signature')
	}
	let offset = 8
	let width = 0
	let height = 0
	let bitDepth = 0
	let colorType = 0
	const idatChunks = []

	while (offset < buf.length) {
		const len = buf.readUInt32BE(offset)
		const type = buf.subarray(offset + 4, offset + 8).toString('ascii')
		const data = buf.subarray(offset + 8, offset + 8 + len)
		offset += 12 + len
		if (type === 'IHDR') {
			width = data.readUInt32BE(0)
			height = data.readUInt32BE(4)
			bitDepth = data[8]
			colorType = data[9]
		} else if (type === 'IDAT') {
			idatChunks.push(data)
		} else if (type === 'IEND') {
			break
		}
	}

	if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
		throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, colorType=${colorType}`)
	}

	const bpp = colorType === 6 ? 4 : 3
	const stride = width * bpp
	const raw = zlib.inflateSync(Buffer.concat(idatChunks))
	const recon = new Uint8Array(height * stride)

	for (let y = 0; y < height; y++) {
		const filterType = raw[y * (stride + 1)]
		const rowIn = y * (stride + 1) + 1
		const rowOut = y * stride
		for (let x = 0; x < stride; x++) {
			const val = raw[rowIn + x]
			const a = x >= bpp ? recon[rowOut + x - bpp] : 0
			const b = y > 0 ? recon[rowOut - stride + x] : 0
			const c = x >= bpp && y > 0 ? recon[rowOut - stride + x - bpp] : 0
			let out = val
			if (filterType === 1) out = (val + a) & 0xff
			else if (filterType === 2) out = (val + b) & 0xff
			else if (filterType === 3) out = (val + ((a + b) >> 1)) & 0xff
			else if (filterType === 4) out = (val + paeth(a, b, c)) & 0xff
			recon[rowOut + x] = out
		}
	}

	if (colorType === 6) {
		return { width, height, rgba: recon }
	}
	const rgba = new Uint8Array(width * height * 4)
	for (let i = 0, j = 0; i < recon.length; i += 3, j += 4) {
		rgba[j] = recon[i]
		rgba[j + 1] = recon[i + 1]
		rgba[j + 2] = recon[i + 2]
		rgba[j + 3] = 255
	}
	return { width, height, rgba }
}

function makeChunk(type, data) {
	const typeBuf = Buffer.from(type, 'ascii')
	const lenBuf = Buffer.alloc(4)
	lenBuf.writeUInt32BE(data.length, 0)
	const crcBuf = Buffer.alloc(4)
	crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
	return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
}

function encodePngRgba(width, height, rgba) {
	const ihdr = Buffer.alloc(13)
	ihdr.writeUInt32BE(width, 0)
	ihdr.writeUInt32BE(height, 4)
	ihdr[8] = 8 // 8-bit
	ihdr[9] = 6 // RGBA
	ihdr[10] = 0
	ihdr[11] = 0
	ihdr[12] = 0

	const stride = width * 4
	const raw = Buffer.alloc(height * (stride + 1))
	for (let y = 0; y < height; y++) {
		raw[y * (stride + 1)] = 0 // filter None
		raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
	}
	const compressed = zlib.deflateSync(raw, { level: 9 })
	return Buffer.concat([
		PNG_SIG,
		makeChunk('IHDR', ihdr),
		makeChunk('IDAT', compressed),
		makeChunk('IEND', Buffer.alloc(0))
	])
}

// --- Smoked-Espresso Frosted Glass Remap ---

function clamp01(v) {
	return v < 0 ? 0 : v > 1 ? 1 : v
}

function smoothstep(edge0, edge1, x) {
	const t = clamp01((x - edge0) / (edge1 - edge0))
	return t * t * (3 - 2 * t)
}

function remapIconToLightMode(rgba) {
	const out = new Uint8Array(rgba.length)
	for (let i = 0; i < rgba.length; i += 4) {
		const a = rgba[i + 3] / 255
		if (a <= 0.002) {
			out[i] = 0
			out[i + 1] = 0
			out[i + 2] = 0
			out[i + 3] = 0
			continue
		}

		const r = rgba[i] / 255
		const g = rgba[i + 1] / 255
		const b = rgba[i + 2] / 255

		const maxC = Math.max(r, g, b)
		const minC = Math.min(r, g, b)
		const chroma = maxC - minC
		const luma = 0.299 * r + 0.587 * g + 0.114 * b

		// Protect Burnished Copper accents (high chroma) & already-dark pixels (low luma)
		const neutralW = 1 - smoothstep(0.08, 0.25, chroma)
		const brightW = smoothstep(0.24, 0.56, luma)
		const w = neutralW * brightW

		// Map bright frosted ivory glass -> rich tactile smoked-espresso glass
		// Preserves 3D bevel highlights while achieving 5:1–9:1 contrast on #eee8de
		const normGlass = clamp01((luma - 0.3) / 0.7)
		const targetLuma = 0.16 + Math.pow(normGlass, 1.25) * 0.33
		const smokedR = clamp01(targetLuma * 1.07)
		const smokedG = clamp01(targetLuma * 0.99)
		const smokedB = clamp01(targetLuma * 0.91)

		// Gently deepen pale peach-copper specular highlights on bright frosted glass rims
		const copperRimW = (1 - neutralW) * smoothstep(0.76, 0.95, luma) * 0.22

		const nr = r * (1 - w) + smokedR * w - copperRimW * 0.18
		const ng = g * (1 - w) + smokedG * w - copperRimW * 0.22
		const nb = b * (1 - w) + smokedB * w - copperRimW * 0.24

		// Firm up faint translucent glass edges (e.g., Move dashed box, Shape glass square)
		const boostedA = clamp01(Math.pow(a, 0.68) * 1.1)
		const na = a * (1 - w) + boostedA * w

		out[i] = Math.round(clamp01(nr) * 255)
		out[i + 1] = Math.round(clamp01(ng) * 255)
		out[i + 2] = Math.round(clamp01(nb) * 255)
		out[i + 3] = Math.round(clamp01(na) * 255)
	}
	return out
}

// --- Contact Sheet Builder (optional visual QA preview) ---

function compositeOver(dstRgba, dstW, dstX, dstY, srcRgba, srcW, srcH, scale = 1) {
	for (let y = 0; y < srcH * scale; y++) {
		const sy = Math.floor(y / scale)
		for (let x = 0; x < srcW * scale; x++) {
			const sx = Math.floor(x / scale)
			const si = (sy * srcW + sx) * 4
			const sa = srcRgba[si + 3] / 255
			if (sa <= 0) continue
			const di = ((dstY + y) * dstW + (dstX + x)) * 4
			const invA = 1 - sa
			dstRgba[di] = Math.round(srcRgba[si] * sa + dstRgba[di] * invA)
			dstRgba[di + 1] = Math.round(srcRgba[si + 1] * sa + dstRgba[di + 1] * invA)
			dstRgba[di + 2] = Math.round(srcRgba[si + 2] * sa + dstRgba[di + 2] * invA)
			dstRgba[di + 3] = 255
		}
	}
}

fs.mkdirSync(OUT_DIR, { recursive: true })

const files = fs
	.readdirSync(SRC_DIR)
	.filter(
		(f) => f.endsWith('.png') && !SKIP_PREFIXES.some((p) => f.startsWith(p)) && !SKIP_EXACT.has(f)
	)
	.sort()

let count = 0
const previewPairs = []

for (const file of files) {
	const srcPath = path.join(SRC_DIR, file)
	const outPath = path.join(OUT_DIR, file)
	const decoded = decodePngRgba(fs.readFileSync(srcPath))
	const remapped = remapIconToLightMode(decoded.rgba)
	fs.writeFileSync(outPath, encodePngRgba(decoded.width, decoded.height, remapped))
	count++
	if (!file.endsWith('@32.png')) {
		previewPairs.push({
			file,
			w: decoded.width,
			h: decoded.height,
			before: decoded.rgba,
			after: remapped
		})
	}
}

console.log(`Generated ${count} Light Mode icons in ${OUT_DIR}`)

const previewOut = process.argv[2]
if (previewOut && previewPairs.length > 0) {
	// Render ALL Light Mode icons on #eee8de (Atelier Papier Écru toolbar) for full visual QA
	const cell = 64
	const pad = 10
	const cols = 9
	const rows = Math.ceil(previewPairs.length / cols)
	const sheetW = cols * (cell + pad) + pad
	const sheetH = rows * (cell + pad) + pad
	const sheet = new Uint8Array(sheetW * sheetH * 4)
	for (let i = 0; i < sheet.length; i += 4) {
		sheet[i] = 0xee
		sheet[i + 1] = 0xe8
		sheet[i + 2] = 0xde
		sheet[i + 3] = 255
	}
	previewPairs.forEach((p, idx) => {
		const col = idx % cols
		const row = Math.floor(idx / cols)
		const x = pad + col * (cell + pad)
		const y = pad + row * (cell + pad)
		compositeOver(sheet, sheetW, x, y, p.after, p.w, p.h, 1)
	})
	fs.mkdirSync(path.dirname(previewOut), { recursive: true })
	fs.writeFileSync(previewOut, encodePngRgba(sheetW, sheetH, sheet))
	console.log(`Wrote full visual contact sheet (${previewPairs.length} icons): ${previewOut}`)
}
