// Export Pipeline Helpers — Resampling, Trim, Matte, AVIF/WebP Probes & DPI Metadata
// ----------------------------------------------------------------------------------
// Description: Pure byte formatting, export dimension/aspect math, transparent-bounds trimming,
// PNG pHYs & JPEG JFIF DPI injectors, AVIF/WebP capability detection, and raster export pipeline.

import { encodeWebpNative, isTauriRuntime } from './platform'

export type ExportImageFormat = 'image/png' | 'image/webp' | 'image/jpeg' | 'image/avif'
export type ExportScale = 0.25 | 0.5 | 1 | 2 | 3
export type ExportResampleMode = 'high' | 'pixelated'

export interface ExportPixelBounds {
	x: number
	y: number
	width: number
	height: number
}

export function formatByteSize(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
	if (bytes < 1024) return `${Math.round(bytes)} B`
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function formatSavingsDelta(bytes: number, baselineBytes: number | null): string | null {
	if (!baselineBytes || baselineBytes <= 0 || !Number.isFinite(bytes) || bytes <= 0) return null
	const pct = Math.round(((bytes - baselineBytes) / baselineBytes) * 100)
	if (pct === 0) return 'Same as PNG'
	return pct < 0 ? `${pct}% vs PNG` : `+${pct}% vs PNG`
}

export function computeScaledExportDims(
	width: number,
	height: number,
	scale: ExportScale
): { width: number; height: number } {
	return {
		width: Math.max(1, Math.min(16384, Math.round(width * scale))),
		height: Math.max(1, Math.min(16384, Math.round(height * scale)))
	}
}

export function computeCustomAspectDim(
	changedAxis: 'width' | 'height',
	value: number,
	srcWidth: number,
	srcHeight: number
): { width: number; height: number } {
	const safeW = Math.max(1, srcWidth)
	const safeH = Math.max(1, srcHeight)
	const clamped = Math.max(1, Math.min(16384, Math.round(value)))
	if (changedAxis === 'width') {
		return {
			width: clamped,
			height: Math.max(1, Math.min(16384, Math.round((clamped * safeH) / safeW)))
		}
	}
	return {
		width: Math.max(1, Math.min(16384, Math.round((clamped * safeW) / safeH))),
		height: clamped
	}
}

export function formatExtensionForMime(mime: ExportImageFormat): string {
	if (mime === 'image/png') return 'png'
	if (mime === 'image/webp') return 'webp'
	if (mime === 'image/avif') return 'avif'
	return 'jpg'
}

/**
 * Computes tight bounding box of non-transparent pixels (`alpha >= threshold`).
 * Returns `null` if the entire image is transparent.
 */
export function computeOpaqueAlphaBounds(
	rgba: Uint8ClampedArray | Uint8Array,
	width: number,
	height: number,
	threshold = 2
): ExportPixelBounds | null {
	let minX = width
	let minY = height
	let maxX = -1
	let maxY = -1
	for (let y = 0; y < height; y++) {
		const rowOff = y * width * 4
		for (let x = 0; x < width; x++) {
			if (rgba[rowOff + x * 4 + 3]! >= threshold) {
				if (x < minX) minX = x
				if (y < minY) minY = y
				if (x > maxX) maxX = x
				if (y > maxY) maxY = y
			}
		}
	}
	if (maxX < minX || maxY < minY) return null
	return {
		x: minX,
		y: minY,
		width: maxX - minX + 1,
		height: maxY - minY + 1
	}
}

// --- Pure Binary DPI Metadata Injectors (PNG pHYs & JPEG JFIF APP0) ---

const CRC_TABLE = (() => {
	const t = new Uint32Array(256)
	for (let n = 0; n < 256; n++) {
		let c = n
		for (let k = 0; k < 8; k++) {
			c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
		}
		t[n] = c >>> 0
	}
	return t
})()

function crc32(bytes: Uint8Array): number {
	let c = 0xffffffff
	for (let i = 0; i < bytes.length; i++) {
		c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8)
	}
	return (c ^ 0xffffffff) >>> 0
}

/**
 * Inserts (or replaces) a PNG `pHYs` chunk right after `IHDR` encoding physical print PPI/DPI.
 */
export function injectPngDpiChunk(pngBytes: Uint8Array, dpi: number): Uint8Array {
	const safeDpi = Math.max(1, Math.min(2400, Math.round(dpi)))
	if (
		pngBytes.length < 33 ||
		pngBytes[0] !== 137 ||
		pngBytes[1] !== 80 ||
		pngBytes[2] !== 78 ||
		pngBytes[3] !== 71
	) {
		return pngBytes
	}

	const ppm = Math.round(safeDpi / 0.0254)
	const physChunk = new Uint8Array(21)
	const pdv = new DataView(physChunk.buffer)
	pdv.setUint32(0, 9, false) // length = 9
	physChunk[4] = 0x70 // 'p'
	physChunk[5] = 0x48 // 'H'
	physChunk[6] = 0x59 // 'Y'
	physChunk[7] = 0x73 // 's'
	pdv.setUint32(8, ppm, false) // X pixels per meter
	pdv.setUint32(12, ppm, false) // Y pixels per meter
	physChunk[16] = 1 // unit = meter
	pdv.setUint32(17, crc32(physChunk.subarray(4, 17)), false)

	// Walk chunks: keep everything except existing pHYs, insert new pHYs immediately after IHDR
	const parts: Uint8Array[] = [pngBytes.subarray(0, 8)]
	const dv = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength)
	let off = 8
	let inserted = false

	while (off + 12 <= pngBytes.length) {
		const len = dv.getUint32(off, false)
		const total = 12 + len
		if (off + total > pngBytes.length) break
		const type = String.fromCharCode(
			pngBytes[off + 4]!,
			pngBytes[off + 5]!,
			pngBytes[off + 6]!,
			pngBytes[off + 7]!
		)
		if (type !== 'pHYs') {
			parts.push(pngBytes.subarray(off, off + total))
		}
		if (type === 'IHDR' && !inserted) {
			parts.push(physChunk)
			inserted = true
		}
		off += total
	}

	const outLen = parts.reduce((s, p) => s + p.length, 0)
	const out = new Uint8Array(outLen)
	let cursor = 0
	for (const p of parts) {
		out.set(p, cursor)
		cursor += p.length
	}
	return out
}

export function readPngDpi(pngBytes: Uint8Array): number | null {
	if (pngBytes.length < 33 || pngBytes[0] !== 137 || pngBytes[1] !== 80) return null
	const dv = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength)
	let off = 8
	while (off + 12 <= pngBytes.length) {
		const len = dv.getUint32(off, false)
		if (off + 12 + len > pngBytes.length) break
		const type = String.fromCharCode(
			pngBytes[off + 4]!,
			pngBytes[off + 5]!,
			pngBytes[off + 6]!,
			pngBytes[off + 7]!
		)
		if (type === 'pHYs' && len === 9) {
			const ppm = dv.getUint32(off + 8, false)
			const unit = pngBytes[off + 16]
			if (unit === 1 && ppm > 0) return Math.round(ppm * 0.0254)
		}
		off += 12 + len
	}
	return null
}

/**
 * Patches (or inserts) a JFIF APP0 DPI density tag inside a JPEG byte stream.
 */
export function injectJpegDpiHeader(jpegBytes: Uint8Array, dpi: number): Uint8Array {
	const safeDpi = Math.max(1, Math.min(2400, Math.round(dpi)))
	if (jpegBytes.length < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
		return jpegBytes
	}

	// Check if APP0 JFIF marker immediately follows SOI (FF D8 FF E0)
	if (
		jpegBytes.length >= 20 &&
		jpegBytes[2] === 0xff &&
		jpegBytes[3] === 0xe0 &&
		jpegBytes[6] === 0x4a && // 'J'
		jpegBytes[7] === 0x46 && // 'F'
		jpegBytes[8] === 0x49 && // 'I'
		jpegBytes[9] === 0x46 && // 'F'
		jpegBytes[10] === 0x00
	) {
		const out = new Uint8Array(jpegBytes)
		out[13] = 1 // units = pixels per inch
		out[14] = (safeDpi >> 8) & 0xff
		out[15] = safeDpi & 0xff
		out[16] = (safeDpi >> 8) & 0xff
		out[17] = safeDpi & 0xff
		return out
	}

	// Otherwise insert a standard 18-byte JFIF APP0 segment right after FF D8
	const app0 = new Uint8Array([
		0xff,
		0xe0,
		0x00,
		0x10, // length 16
		0x4a,
		0x46,
		0x49,
		0x46,
		0x00, // "JFIF\0"
		0x01,
		0x01, // v1.1
		0x01, // units = DPI
		(safeDpi >> 8) & 0xff,
		safeDpi & 0xff,
		(safeDpi >> 8) & 0xff,
		safeDpi & 0xff,
		0x00,
		0x00 // no thumbnail
	])
	const out = new Uint8Array(jpegBytes.length + app0.length)
	out.set(jpegBytes.subarray(0, 2), 0)
	out.set(app0, 2)
	out.set(jpegBytes.subarray(2), 2 + app0.length)
	return out
}

export function readJpegDpi(jpegBytes: Uint8Array): number | null {
	if (jpegBytes.length < 18 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) return null
	if (
		jpegBytes[2] === 0xff &&
		jpegBytes[3] === 0xe0 &&
		jpegBytes[6] === 0x4a &&
		jpegBytes[7] === 0x46 &&
		jpegBytes[8] === 0x49 &&
		jpegBytes[9] === 0x46 &&
		jpegBytes[10] === 0x00
	) {
		const units = jpegBytes[13]
		const xDpi = (jpegBytes[14]! << 8) | jpegBytes[15]!
		if (units === 1 && xDpi > 0) return xDpi
	}
	return null
}

// --- Browser AVIF / WebP Capability Probes & Full Export Pipeline ---

export type WebpEncodeSupport = 'canvas' | 'native-lossless' | 'none'

let avifSupportPromise: Promise<boolean> | null = null
let webpSupportPromise: Promise<WebpEncodeSupport> | null = null

export function detectAvifEncodeSupport(): Promise<boolean> {
	if (typeof document === 'undefined') return Promise.resolve(false)
	if (!avifSupportPromise) {
		avifSupportPromise = new Promise<boolean>((resolve) => {
			try {
				const c = document.createElement('canvas')
				c.width = 2
				c.height = 2
				c.toBlob((b) => resolve(Boolean(b && b.type === 'image/avif')), 'image/avif', 0.8)
			} catch {
				resolve(false)
			}
		})
	}
	return avifSupportPromise
}

/**
 * Probes WebP encoding capability honestly:
 * - `'canvas'`: Chromium / WebView2 / Firefox natively encodes lossy/lossless WebP via `canvas.toBlob`.
 * - `'native-lossless'`: macOS WKWebView / Linux WebKitGTK (where canvas falls back to PNG),
 *   handled via ImageLab's pure-Rust `encode_webp_native` Tauri command.
 * - `'none'`: Browser WebKit without native WebP encode support (never misname PNG as `.webp`).
 */
export function detectWebpEncodeSupport(): Promise<WebpEncodeSupport> {
	if (typeof document === 'undefined') return Promise.resolve('none')
	if (!webpSupportPromise) {
		webpSupportPromise = new Promise<WebpEncodeSupport>((resolve) => {
			try {
				const c = document.createElement('canvas')
				c.width = 2
				c.height = 2
				c.toBlob(
					(b) => {
						if (b && b.type === 'image/webp') {
							resolve('canvas')
						} else if (isTauriRuntime()) {
							resolve('native-lossless')
						} else {
							resolve('none')
						}
					},
					'image/webp',
					0.8
				)
			} catch {
				resolve(isTauriRuntime() ? 'native-lossless' : 'none')
			}
		})
	}
	return webpSupportPromise
}

export async function resampleBlobToScale(
	blob: Blob,
	targetW: number,
	targetH: number,
	mime: ExportImageFormat,
	quality: number
): Promise<Blob> {
	if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
		return blob
	}
	const bmp = await createImageBitmap(blob)
	try {
		const canvas = document.createElement('canvas')
		canvas.width = Math.max(1, Math.round(targetW))
		canvas.height = Math.max(1, Math.round(targetH))
		const ctx = canvas.getContext('2d')
		if (!ctx) return blob
		ctx.imageSmoothingEnabled = true
		ctx.imageSmoothingQuality = 'high'
		ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
		const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality))
		return out ?? blob
	} finally {
		bmp.close()
	}
}

export interface ProcessExportParams {
	format: ExportImageFormat
	quality: number
	targetWidth: number
	targetHeight: number
	transparentBg: boolean
	matteColor: string
	trimTransparent: boolean
	resampleMode: ExportResampleMode
	dpi: number
}

export interface ProcessedExportResult {
	blob: Blob
	bytes: Uint8Array
	width: number
	height: number
	actualMime: string
}

/**
 * Transforms a lossless RGBA source canvas through trim, matte backdrop, resampling,
 * target format compression (PNG / WebP / JPEG / AVIF), and binary DPI metadata injection.
 */
export async function processExportCanvas(
	sourceCanvas: HTMLCanvasElement,
	params: ProcessExportParams
): Promise<ProcessedExportResult> {
	const srcW = sourceCanvas.width
	const srcH = sourceCanvas.height
	let crop: ExportPixelBounds = { x: 0, y: 0, width: srcW, height: srcH }

	if (params.trimTransparent) {
		const sctx = sourceCanvas.getContext('2d')
		if (sctx) {
			const img = sctx.getImageData(0, 0, srcW, srcH)
			const tight = computeOpaqueAlphaBounds(img.data, srcW, srcH)
			if (tight) crop = tight
		}
	}

	const scaleRatioX = params.targetWidth / Math.max(1, srcW)
	const scaleRatioY = params.targetHeight / Math.max(1, srcH)
	const outW = Math.max(1, Math.min(16384, Math.round(crop.width * scaleRatioX)))
	const outH = Math.max(1, Math.min(16384, Math.round(crop.height * scaleRatioY)))

	const canvas = document.createElement('canvas')
	canvas.width = outW
	canvas.height = outH
	const ctx = canvas.getContext('2d')!

	const forceOpaque = params.format === 'image/jpeg' || !params.transparentBg
	if (forceOpaque) {
		ctx.fillStyle = params.matteColor || '#ffffff'
		ctx.fillRect(0, 0, outW, outH)
	}

	ctx.imageSmoothingEnabled = params.resampleMode === 'high'
	ctx.imageSmoothingQuality = 'high'
	ctx.drawImage(sourceCanvas, crop.x, crop.y, crop.width, crop.height, 0, 0, outW, outH)

	let bytes: Uint8Array
	let actualMime: string

	if (params.format === 'image/webp') {
		const encodedBlob = await new Promise<Blob>((resolve, reject) => {
			canvas.toBlob(
				(b) => (b ? resolve(b) : reject(new Error(`Failed to encode ${params.format}`))),
				params.format,
				params.quality
			)
		})
		if (encodedBlob.type === 'image/webp') {
			bytes = new Uint8Array(await encodedBlob.arrayBuffer())
			actualMime = 'image/webp'
		} else if (isTauriRuntime()) {
			const rgba = ctx.getImageData(0, 0, outW, outH).data
			const nativeWebp = await encodeWebpNative(
				new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength),
				outW,
				outH
			)
			if (nativeWebp) {
				bytes = nativeWebp
				actualMime = 'image/webp'
			} else {
				bytes = new Uint8Array(await encodedBlob.arrayBuffer())
				actualMime = encodedBlob.type || 'image/png'
			}
		} else {
			bytes = new Uint8Array(await encodedBlob.arrayBuffer())
			actualMime = encodedBlob.type || 'image/png'
		}
	} else {
		const encodedBlob = await new Promise<Blob>((resolve, reject) => {
			canvas.toBlob(
				(b) => (b ? resolve(b) : reject(new Error(`Failed to encode ${params.format}`))),
				params.format,
				params.format === 'image/png' ? undefined : params.quality
			)
		})
		bytes = new Uint8Array(await encodedBlob.arrayBuffer())
		actualMime = encodedBlob.type || params.format
	}

	if (params.dpi > 0) {
		if (actualMime === 'image/png') {
			bytes = injectPngDpiChunk(bytes, params.dpi)
		} else if (actualMime === 'image/jpeg') {
			bytes = injectJpegDpiHeader(bytes, params.dpi)
		}
	}

	const finalCopy = new Uint8Array(bytes.byteLength)
	finalCopy.set(bytes)
	const finalBlob = new Blob([finalCopy], { type: actualMime })
	return {
		blob: finalBlob,
		bytes,
		width: outW,
		height: outH,
		actualMime
	}
}
