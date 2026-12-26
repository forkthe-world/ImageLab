// Unified Hybrid Camera RAW Decoder (Tauri Rust rawler + Browser Lazy LibRaw WASM)
// --------------------------------------------------------------------------------
// Description: Routes RAW preview/EXIF extraction and linear RGBA16F decoding to native Rust
// (rawler via zero-copy binary Tauri IPC) on Desktop, or a lazy classic Web Worker running
// LibRaw 0.22 WASM in Web Browsers. Caches linear buffers imperatively outside Zustand.

import { invoke } from '@tauri-apps/api/core'
import { makeId } from '../id'
import { isTauriRuntime } from '../platform'
import {
	DEFAULT_RAW_DEVELOP,
	getRawFormatBadge,
	type LayerRawSpec,
	type RawExifMeta
} from './rawFormats'
import { evaluateRawDevelopPixel, float16ToFloat32 } from './rawMath'
import {
	getCachedRawBuffer,
	putCachedRawBuffer,
	type CachedRawWorkingBuffer
} from './rawTextureCache'

export interface RawDecodeSource {
	name: string
	nativePath?: string
	file?: File
	bytes?: Uint8Array
}

export interface RawPreviewResult {
	exif: RawExifMeta
	thumbBlob?: Blob
	thumbUrl?: string
}

export interface RawDecodedResult {
	rawSpec: LayerRawSpec
	previewDataUrl: string
	buffer: CachedRawWorkingBuffer
}

// --- Lazy Browser LibRaw WASM Worker Singleton ---

let wasmWorker: Worker | null = null
let workerSeq = 0
const workerPending = new Map<
	number,
	{ resolve: (v: Record<string, unknown>) => void; reject: (err: Error) => void }
>()

function getRawWasmWorker(): Worker {
	if (typeof Worker === 'undefined') {
		throw new Error('Web Workers unavailable for RAW decoding')
	}
	if (!wasmWorker) {
		wasmWorker = new Worker('/wasm/rawconvert/raw-worker.js')
		wasmWorker.onmessage = (ev: MessageEvent<Record<string, unknown>>) => {
			const data = ev.data
			const id = Number(data?.id)
			const entry = workerPending.get(id)
			if (!entry) return
			workerPending.delete(id)
			if (data.ok) {
				entry.resolve(data)
			} else {
				entry.reject(new Error(String(data.error || 'RAW decode failed')))
			}
		}
		wasmWorker.onerror = (ev) => {
			const err = new Error(ev.message || 'RAW WASM worker error')
			for (const [, p] of workerPending) p.reject(err)
			workerPending.clear()
			wasmWorker?.terminate()
			wasmWorker = null
		}
	}
	return wasmWorker
}

async function readSourceArrayBuffer(source: RawDecodeSource): Promise<ArrayBuffer> {
	if (source.bytes) {
		const copy = new Uint8Array(source.bytes.byteLength)
		copy.set(source.bytes)
		return copy.buffer
	}
	if (source.file) {
		return source.file.arrayBuffer()
	}
	throw new Error(`No binary bytes available for RAW source "${source.name}"`)
}

async function callWasmWorker(
	op: 'preview' | 'decode',
	source: RawDecodeSource,
	maxEdge: number
): Promise<Record<string, unknown>> {
	const buffer = await readSourceArrayBuffer(source)
	const worker = getRawWasmWorker()
	const id = ++workerSeq
	return new Promise((resolve, reject) => {
		workerPending.set(id, { resolve, reject })
		worker.postMessage({ id, op, filename: source.name, buffer, maxEdge }, [buffer])
	})
}

// --- Binary Tauri IPC Header Unpacker ---

export function unpackTauriBinaryHeader<T>(rawBuffer: ArrayBuffer): {
	meta: T
	payload: Uint8Array
} {
	const view = new DataView(rawBuffer)
	if (rawBuffer.byteLength < 4) {
		throw new Error('Malformed binary RAW IPC response')
	}
	const metaLen = view.getUint32(0, true)
	if (4 + metaLen > rawBuffer.byteLength) {
		throw new Error('Truncated binary RAW IPC header')
	}
	const metaBytes = new Uint8Array(rawBuffer, 4, metaLen)
	const meta = JSON.parse(new TextDecoder().decode(metaBytes)) as T
	const payload = new Uint8Array(rawBuffer, 4 + metaLen)
	return { meta, payload }
}

function bytesToDataUrlSync(bytes: Uint8Array, mime = 'image/jpeg'): string {
	let binary = ''
	const chunk = 0x8000
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length)))
	}
	return `data:${mime};base64,${btoa(binary)}`
}

/**
 * Generates a compact sRGB preview data URL directly from an RGBA16F linear working buffer
 * (fallback when a RAW format has no embedded JPEG thumbnail, e.g. minimalist DNGs).
 */
export function renderLinearHalfBufferPreviewDataUrl(
	halfFloatRgba: Uint16Array,
	width: number,
	height: number,
	maxEdge = 512
): string {
	if (typeof document === 'undefined') return ''
	const scale = Math.min(1, maxEdge / Math.max(1, width, height))
	const outW = Math.max(1, Math.round(width * scale))
	const outH = Math.max(1, Math.round(height * scale))
	const canvas = document.createElement('canvas')
	canvas.width = outW
	canvas.height = outH
	const ctx = canvas.getContext('2d')
	if (!ctx) return ''
	const imgData = ctx.createImageData(outW, outH)
	const d = imgData.data
	for (let y = 0; y < outH; y++) {
		const sy = Math.min(height - 1, Math.floor((y / outH) * height))
		for (let x = 0; x < outW; x++) {
			const sx = Math.min(width - 1, Math.floor((x / outW) * width))
			const si = (sy * width + sx) * 4
			const rLin = float16ToFloat32(halfFloatRgba[si] ?? 0)
			const gLin = float16ToFloat32(halfFloatRgba[si + 1] ?? 0)
			const bLin = float16ToFloat32(halfFloatRgba[si + 2] ?? 0)
			const [sr, sg, sb] = evaluateRawDevelopPixel([rLin, gLin, bLin], DEFAULT_RAW_DEVELOP)
			const di = (y * outW + x) * 4
			d[di] = Math.round(sr * 255)
			d[di + 1] = Math.round(sg * 255)
			d[di + 2] = Math.round(sb * 255)
			d[di + 3] = 255
		}
	}
	ctx.putImageData(imgData, 0, 0)
	return canvas.toDataURL('image/jpeg', 0.86)
}

/**
 * Fast embedded JPEG thumbnail + EXIF extraction (~5-15ms/photo, zero full demosaic).
 * Powers Shoot filmstrip/grid culling and EXIF badges.
 */
export async function extractRawPreviewAndExif(
	source: RawDecodeSource,
	maxEdge = 400
): Promise<RawPreviewResult> {
	if (isTauriRuntime() && source.nativePath) {
		try {
			const rawBuf = await invoke<ArrayBuffer>('raw_extract_preview', {
				path: source.nativePath,
				maxEdge
			})
			const { meta, payload } = unpackTauriBinaryHeader<{
				exif: RawExifMeta
				thumbMime?: string
			}>(rawBuf)
			if (payload.byteLength > 32) {
				const copy = new Uint8Array(payload.byteLength)
				copy.set(payload)
				const thumbBlob = new Blob([copy], { type: meta.thumbMime || 'image/jpeg' })
				return {
					exif: meta.exif,
					thumbBlob,
					thumbUrl: URL.createObjectURL(thumbBlob)
				}
			}
			return { exif: meta.exif }
		} catch {
			// Fall through to WASM worker if native path read fails
		}
	}

	if (source.file || source.bytes) {
		const res = await callWasmWorker('preview', source, maxEdge)
		const exif = res.exif as RawExifMeta
		const thumbBytes = res.thumbBytes as Uint8Array | null
		if (thumbBytes && thumbBytes.byteLength > 32) {
			const copy = new Uint8Array(thumbBytes.byteLength)
			copy.set(thumbBytes)
			const thumbBlob = new Blob([copy], { type: String(res.thumbMime || 'image/jpeg') })
			return {
				exif,
				thumbBlob,
				thumbUrl: URL.createObjectURL(thumbBlob)
			}
		}
		return { exif }
	}

	return {
		exif: {
			format: getRawFormatBadge(source.name),
			rawWidth: 0,
			rawHeight: 0
		}
	}
}

/**
 * Decodes a Camera RAW file into a linear scene-referred RGBA16F GPU working buffer
 * (`maxEdge = 2560` for interactive 60-120 FPS GPU editing, or `0` for full sensor export).
 */
export async function decodeRawLinearBuffer(
	source: RawDecodeSource,
	opts?: { maxEdge?: number; existingAssetId?: string; cacheBuffer?: boolean }
): Promise<RawDecodedResult> {
	const maxEdge = opts?.maxEdge ?? 2560
	const rawAssetId = opts?.existingAssetId ?? makeId('raw')
	const shouldCache = opts?.cacheBuffer !== false
	const format = getRawFormatBadge(source.name)

	if (isTauriRuntime() && source.nativePath) {
		try {
			const rawBuf = await invoke<ArrayBuffer>('raw_decode_linear', {
				path: source.nativePath,
				maxEdge
			})
			const { meta, payload } = unpackTauriBinaryHeader<{
				exif: RawExifMeta
				fullWidth: number
				fullHeight: number
				width: number
				height: number
				previewByteLen: number
			}>(rawBuf)

			const previewBytes = meta.previewByteLen > 0 ? payload.subarray(0, meta.previewByteLen) : null
			const halfByteOffset = meta.previewByteLen
			const halfByteLen = meta.width * meta.height * 4 * 2
			const alignedHalf = new Uint8Array(halfByteLen)
			alignedHalf.set(payload.subarray(halfByteOffset, halfByteOffset + halfByteLen))
			const halfFloatRgba = new Uint16Array(alignedHalf.buffer)

			const previewDataUrl =
				previewBytes && previewBytes.byteLength > 32
					? bytesToDataUrlSync(previewBytes, 'image/jpeg')
					: renderLinearHalfBufferPreviewDataUrl(halfFloatRgba, meta.width, meta.height, 512)

			const bufferEntry: CachedRawWorkingBuffer = {
				rawAssetId,
				width: meta.width,
				height: meta.height,
				fullWidth: meta.fullWidth,
				fullHeight: meta.fullHeight,
				halfFloatRgba,
				exif: { ...meta.exif, format: meta.exif.format || format },
				sourceNativePath: source.nativePath,
				sourceFile: source.file,
				lastUsedAt: Date.now()
			}
			if (shouldCache) putCachedRawBuffer(bufferEntry)

			const rawSpec: LayerRawSpec = {
				rawAssetId,
				sourceFileName: source.name,
				sourceNativePath: source.nativePath,
				format: bufferEntry.exif.format || format,
				fullWidth: meta.fullWidth,
				fullHeight: meta.fullHeight,
				workingWidth: meta.width,
				workingHeight: meta.height,
				asShotKelvin: 5500,
				asShotTint: 0,
				exif: bufferEntry.exif,
				develop: { ...DEFAULT_RAW_DEVELOP }
			}
			return {
				rawSpec,
				previewDataUrl,
				buffer: shouldCache ? (getCachedRawBuffer(rawAssetId) ?? bufferEntry) : bufferEntry
			}
		} catch (nativeErr) {
			// If we also have file/bytes, fall back to WASM; otherwise surface native error
			if (!source.file && !source.bytes) {
				throw nativeErr
			}
		}
	}

	// Browser / Fallback LibRaw 0.22 WASM Worker
	const res = await callWasmWorker('decode', source, maxEdge)
	const exif = res.exif as RawExifMeta
	const width = Number(res.width)
	const height = Number(res.height)
	const fullWidth = Number(res.fullWidth) || width
	const fullHeight = Number(res.fullHeight) || height
	const halfFloatRgba = res.halfFloatRgba as Uint16Array
	const previewJpeg = res.previewJpeg as Uint8Array | null

	const previewDataUrl =
		previewJpeg && previewJpeg.byteLength > 32
			? bytesToDataUrlSync(previewJpeg, 'image/jpeg')
			: renderLinearHalfBufferPreviewDataUrl(halfFloatRgba, width, height, 512)

	const bufferEntry: CachedRawWorkingBuffer = {
		rawAssetId,
		width,
		height,
		fullWidth,
		fullHeight,
		halfFloatRgba,
		exif: { ...exif, format: exif.format || format },
		sourceFile: source.file,
		sourceNativePath: source.nativePath,
		sourceBytes: source.bytes,
		lastUsedAt: Date.now()
	}
	if (shouldCache) putCachedRawBuffer(bufferEntry)

	const rawSpec: LayerRawSpec = {
		rawAssetId,
		sourceFileName: source.name,
		sourceNativePath: source.nativePath,
		format: bufferEntry.exif.format || format,
		fullWidth,
		fullHeight,
		workingWidth: width,
		workingHeight: height,
		asShotKelvin: 5500,
		asShotTint: 0,
		exif: bufferEntry.exif,
		develop: { ...DEFAULT_RAW_DEVELOP }
	}
	return {
		rawSpec,
		previewDataUrl,
		buffer: shouldCache ? (getCachedRawBuffer(rawAssetId) ?? bufferEntry) : bufferEntry
	}
}

/**
 * Re-hydrates a RAW layer's GPU linear buffer from its native path (Tauri) or cached File handle
 * (e.g. after reloading a lightweight `.imagelab` sidecar).
 */
export async function ensureRawLayerHydrated(
	rawSpec: LayerRawSpec,
	fallbackFile?: File
): Promise<CachedRawWorkingBuffer | null> {
	const existing = getCachedRawBuffer(rawSpec.rawAssetId)
	if (existing) return existing
	if (!rawSpec.sourceNativePath && !fallbackFile) return null
	const decoded = await decodeRawLinearBuffer(
		{
			name: rawSpec.sourceFileName,
			nativePath: rawSpec.sourceNativePath,
			file: fallbackFile
		},
		{ maxEdge: 2560, existingAssetId: rawSpec.rawAssetId }
	)
	return decoded.buffer
}
