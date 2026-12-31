// Content-Addressed Binary Blob Asset Store (OPFS + IndexedDB Fallback)
// ---------------------------------------------------------------------
// Description: Persists large raster/mask/map data URLs once as binary blobs keyed
// by SHA-256 content hash, cutting storage overhead ~33% vs base64 and avoiding
// re-writing untouched 4K layers on every autosave.

import {
	deleteAssetBlobRecord,
	getAssetBlobRecord,
	listAssetBlobHashes,
	putAssetBlobRecord
} from './localFiles'

export const BLOB_ASSET_PREFIX = '__blob_asset__:'
const OPFS_DIR_NAME = 'imagelab-assets'
const OPFS_MAGIC = [0x49, 0x4c, 0x41, 0x42] // 'ILAB'
const MAX_MEM_CACHE_ENTRIES = 192

const flushedRefs = new Set<string>()
const dataUrlToRefCache = new Map<string, string>()
const refToDataUrlCache = new Map<string, string>()

let opfsDirPromise: Promise<FileSystemDirectoryHandle | null> | null = null

function touchMap<K, V>(map: Map<K, V>, key: K, value: V): void {
	if (map.has(key)) map.delete(key)
	map.set(key, value)
	if (map.size > MAX_MEM_CACHE_ENTRIES) {
		const oldest = map.keys().next().value
		if (oldest !== undefined) map.delete(oldest)
	}
}

export function isBlobAssetRef(val: string | undefined): val is string {
	return Boolean(val && val.startsWith(BLOB_ASSET_PREFIX))
}

export function blobHashFromRef(ref: string): string {
	return ref.startsWith(BLOB_ASSET_PREFIX) ? ref.slice(BLOB_ASSET_PREFIX.length) : ref
}

export function extractDataUrlMimeAndBytes(
	dataUrl: string
): { mime: string; bytes: Uint8Array } | null {
	if (!dataUrl.startsWith('data:')) return null
	const commaIdx = dataUrl.indexOf(',')
	if (commaIdx < 0) return null
	const header = dataUrl.slice(5, commaIdx)
	const payload = dataUrl.slice(commaIdx + 1)
	const isBase64 = header.endsWith(';base64')
	const mimeRaw = isBase64 ? header.slice(0, -7) : header
	const mime = mimeRaw.split(';')[0] || 'application/octet-stream'

	try {
		if (isBase64) {
			if (typeof Buffer !== 'undefined') {
				const buf = Buffer.from(payload, 'base64')
				return { mime, bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) }
			}
			const bin = atob(payload)
			const bytes = new Uint8Array(bin.length)
			for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
			return { mime, bytes }
		}
		const decoded = decodeURIComponent(payload)
		const bytes = new TextEncoder().encode(decoded)
		return { mime, bytes }
	} catch {
		return null
	}
}

export function bytesAndMimeToDataUrl(bytes: Uint8Array, mime: string): string {
	if (typeof Buffer !== 'undefined') {
		const b64 = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
		return `data:${mime};base64,${b64}`
	}
	let bin = ''
	const chunk = 0x8000
	for (let i = 0; i < bytes.length; i += chunk) {
		const sub = bytes.subarray(i, Math.min(i + chunk, bytes.length))
		bin += String.fromCharCode(...sub)
	}
	return `data:${mime};base64,${btoa(bin)}`
}

export function encodeOpfsEnvelope(bytes: Uint8Array, mime: string): Uint8Array {
	const mimeBytes = new TextEncoder().encode(mime)
	const mimeLen = Math.min(mimeBytes.length, 65535)
	const out = new Uint8Array(6 + mimeLen + bytes.length)
	out[0] = OPFS_MAGIC[0]
	out[1] = OPFS_MAGIC[1]
	out[2] = OPFS_MAGIC[2]
	out[3] = OPFS_MAGIC[3]
	out[4] = (mimeLen >> 8) & 0xff
	out[5] = mimeLen & 0xff
	out.set(mimeBytes.subarray(0, mimeLen), 6)
	out.set(bytes, 6 + mimeLen)
	return out
}

export function decodeOpfsEnvelope(raw: Uint8Array): { mime: string; bytes: Uint8Array } | null {
	if (raw.length < 6) return null
	if (
		raw[0] !== OPFS_MAGIC[0] ||
		raw[1] !== OPFS_MAGIC[1] ||
		raw[2] !== OPFS_MAGIC[2] ||
		raw[3] !== OPFS_MAGIC[3]
	) {
		return null
	}
	const mimeLen = (raw[4] << 8) | raw[5]
	if (6 + mimeLen > raw.length) return null
	const mime = new TextDecoder().decode(raw.subarray(6, 6 + mimeLen))
	const bytes = raw.subarray(6 + mimeLen)
	return { mime: mime || 'application/octet-stream', bytes }
}

export async function hashBinaryAsset(bytes: Uint8Array, mime: string): Promise<string> {
	const mimeBytes = new TextEncoder().encode(mime)
	const combined = new Uint8Array(mimeBytes.length + 1 + bytes.length)
	combined.set(mimeBytes, 0)
	combined[mimeBytes.length] = 0x3a
	combined.set(bytes, mimeBytes.length + 1)

	if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
		const digest = await crypto.subtle.digest('SHA-256', combined)
		const view = new Uint8Array(digest)
		let hex = ''
		for (let i = 0; i < view.length; i++) {
			hex += view[i].toString(16).padStart(2, '0')
		}
		return hex.slice(0, 32)
	}

	// Deterministic 64-bit FNV-1a + length fallback for restricted/non-secure contexts
	let h1 = 0x811c9dc5
	let h2 = 0x9e3779b9
	for (let i = 0; i < combined.length; i++) {
		h1 ^= combined[i]
		h1 = Math.imul(h1, 0x01000193)
		h2 ^= combined[i]
		h2 = Math.imul(h2, 0x85ebca6b)
	}
	return (
		(h1 >>> 0).toString(16).padStart(8, '0') +
		(h2 >>> 0).toString(16).padStart(8, '0') +
		combined.length.toString(16).padStart(8, '0')
	)
}

async function getOpfsDir(): Promise<FileSystemDirectoryHandle | null> {
	if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
		return null
	}
	if (!opfsDirPromise) {
		opfsDirPromise = (async () => {
			try {
				const root = await navigator.storage.getDirectory()
				return await root.getDirectoryHandle(OPFS_DIR_NAME, { create: true })
			} catch {
				// Do not poison the entire session if OPFS temporarily fails
				opfsDirPromise = null
				return null
			}
		})()
	}
	return opfsDirPromise
}

let opfsWritableSupported: boolean | null = null

function supportsMainThreadOpfsWrite(): boolean {
	if (opfsWritableSupported !== null) return opfsWritableSupported
	if (typeof FileSystemFileHandle === 'undefined') {
		opfsWritableSupported = false
		return false
	}
	opfsWritableSupported = typeof FileSystemFileHandle.prototype?.createWritable === 'function'
	return opfsWritableSupported
}

async function writeOpfsAsset(hash: string, bytes: Uint8Array, mime: string): Promise<boolean> {
	// Safari, macOS WKWebView & Linux WebKitGTK lack main-thread FileSystemFileHandle.createWritable();
	// bail BEFORE getFileHandle(..., { create: true }) so we never leak 0-byte orphan .bin files.
	if (!supportsMainThreadOpfsWrite()) return false
	const dir = await getOpfsDir()
	if (!dir) return false
	try {
		const handle = await dir.getFileHandle(`${hash}.bin`, { create: true })
		const writable = await handle.createWritable()
		const envelope = encodeOpfsEnvelope(bytes, mime)
		const copy = new Uint8Array(envelope.byteLength)
		copy.set(envelope)
		await writable.write(copy)
		await writable.close()
		return true
	} catch {
		return false
	}
}

async function readOpfsAsset(hash: string): Promise<{ mime: string; bytes: Uint8Array } | null> {
	if (!supportsMainThreadOpfsWrite()) return null
	const dir = await getOpfsDir()
	if (!dir) return null
	try {
		const handle = await dir.getFileHandle(`${hash}.bin`, { create: false })
		const file = await handle.getFile()
		const buf = await file.arrayBuffer()
		return decodeOpfsEnvelope(new Uint8Array(buf))
	} catch {
		return null
	}
}

export async function putBinaryAsset(dataUrl: string): Promise<string> {
	if (!dataUrl || !dataUrl.startsWith('data:') || dataUrl.length <= 256) return dataUrl

	const cachedRef = dataUrlToRefCache.get(dataUrl)
	if (cachedRef && flushedRefs.has(cachedRef)) {
		return cachedRef
	}

	const decoded = extractDataUrlMimeAndBytes(dataUrl)
	if (!decoded) return dataUrl

	const hash = cachedRef
		? blobHashFromRef(cachedRef)
		: await hashBinaryAsset(decoded.bytes, decoded.mime)
	const ref = `${BLOB_ASSET_PREFIX}${hash}`

	if (!flushedRefs.has(ref)) {
		let persisted = await writeOpfsAsset(hash, decoded.bytes, decoded.mime)
		if (!persisted) {
			try {
				const copy = new Uint8Array(decoded.bytes.byteLength)
				copy.set(decoded.bytes)
				await putAssetBlobRecord({
					hash,
					mime: decoded.mime,
					blob: new Blob([copy], { type: decoded.mime }),
					byteLength: copy.byteLength,
					updatedAt: Date.now()
				})
				persisted = true
			} catch {
				// No browser storage available (e.g. Node unit tests) — return original dataUrl
				return dataUrl
			}
		}
		if (persisted) flushedRefs.add(ref)
	}

	touchMap(dataUrlToRefCache, dataUrl, ref)
	touchMap(refToDataUrlCache, ref, dataUrl)
	return ref
}

export async function getBinaryAssetAsDataUrl(ref: string): Promise<string | undefined> {
	if (!isBlobAssetRef(ref)) return ref

	const cached = refToDataUrlCache.get(ref)
	if (cached) return cached

	const hash = blobHashFromRef(ref)

	// 1. Try OPFS
	const opfsData = await readOpfsAsset(hash)
	if (opfsData) {
		const dataUrl = bytesAndMimeToDataUrl(opfsData.bytes, opfsData.mime)
		flushedRefs.add(ref)
		touchMap(refToDataUrlCache, ref, dataUrl)
		touchMap(dataUrlToRefCache, dataUrl, ref)
		return dataUrl
	}

	// 2. Fallback to IndexedDB asset_blobs store
	try {
		const rec = await getAssetBlobRecord(hash)
		if (rec?.blob) {
			const buf = await rec.blob.arrayBuffer()
			const dataUrl = bytesAndMimeToDataUrl(
				new Uint8Array(buf),
				rec.mime || rec.blob.type || 'application/octet-stream'
			)
			flushedRefs.add(ref)
			touchMap(refToDataUrlCache, ref, dataUrl)
			touchMap(dataUrlToRefCache, dataUrl, ref)
			return dataUrl
		}
	} catch {
		// Ignore unavailable IndexedDB
	}

	return undefined
}

export async function sweepUnusedAssets(referencedRefs: Set<string>): Promise<number> {
	const liveHashes = new Set<string>()
	for (const ref of referencedRefs) {
		if (isBlobAssetRef(ref)) liveHashes.add(blobHashFromRef(ref))
	}

	let removed = 0

	// Sweep OPFS
	const dir = await getOpfsDir()
	if (dir) {
		try {
			const iter = (
				dir as unknown as {
					entries?: () => AsyncIterable<[string, FileSystemHandle]>
				}
			).entries?.()
			if (iter) {
				for await (const [name] of iter) {
					if (!name.endsWith('.bin')) continue
					const hash = name.slice(0, -4)
					if (!liveHashes.has(hash)) {
						try {
							await dir.removeEntry(name)
							flushedRefs.delete(`${BLOB_ASSET_PREFIX}${hash}`)
							refToDataUrlCache.delete(`${BLOB_ASSET_PREFIX}${hash}`)
							removed++
						} catch {
							// Ignore locked entry
						}
					}
				}
			}
		} catch {
			// Ignore OPFS iteration error
		}
	}

	// Sweep IndexedDB asset_blobs
	try {
		const allHashes = await listAssetBlobHashes()
		for (const hash of allHashes) {
			if (!liveHashes.has(hash)) {
				await deleteAssetBlobRecord(hash)
				flushedRefs.delete(`${BLOB_ASSET_PREFIX}${hash}`)
				refToDataUrlCache.delete(`${BLOB_ASSET_PREFIX}${hash}`)
				removed++
			}
		}
	} catch {
		// Ignore IDB errors
	}

	return removed
}

export function resetAssetStoreCachesForTest(): void {
	flushedRefs.clear()
	dataUrlToRefCache.clear()
	refToDataUrlCache.clear()
	opfsDirPromise = null
}
