// Imperative Linear RAW GPU Buffer Cache
// --------------------------------------
// Description: Holds decoded RGBA16F linear sensor working buffers and original RAW File/path
// references outside Zustand/IndexedDB so 45MP RAWs stay fast and never bloat persisted state.

import type { RawExifMeta } from './rawFormats'

export interface CachedRawWorkingBuffer {
	rawAssetId: string
	width: number
	height: number
	fullWidth: number
	fullHeight: number
	/** Linear scene-referred RGBA16F half-float pixels (`width * height * 4` Uint16 values). */
	halfFloatRgba: Uint16Array
	exif: RawExifMeta
	/** Original source for full-resolution export or re-decode. */
	sourceFile?: File
	sourceNativePath?: string
	sourceBytes?: Uint8Array
	lastUsedAt: number
}

const MAX_CACHED_RAW_BUFFERS = 6
const rawCache = new Map<string, CachedRawWorkingBuffer>()
const rawChangeListeners = new Set<(rawAssetId: string) => void>()

export function subscribeRawCacheChange(fn: (rawAssetId: string) => void): () => void {
	rawChangeListeners.add(fn)
	return () => {
		rawChangeListeners.delete(fn)
	}
}

function notifyRawCache(rawAssetId: string): void {
	for (const fn of rawChangeListeners) {
		try {
			fn(rawAssetId)
		} catch {
			// Ignore listener errors
		}
	}
}

export function putCachedRawBuffer(entry: Omit<CachedRawWorkingBuffer, 'lastUsedAt'>): void {
	if (rawCache.size >= MAX_CACHED_RAW_BUFFERS && !rawCache.has(entry.rawAssetId)) {
		let oldestKey: string | null = null
		let oldestTs = Infinity
		for (const [k, v] of rawCache.entries()) {
			if (v.lastUsedAt < oldestTs) {
				oldestTs = v.lastUsedAt
				oldestKey = k
			}
		}
		if (oldestKey) rawCache.delete(oldestKey)
	}
	rawCache.set(entry.rawAssetId, { ...entry, lastUsedAt: Date.now() })
	notifyRawCache(entry.rawAssetId)
}

export function getCachedRawBuffer(rawAssetId?: string | null): CachedRawWorkingBuffer | null {
	if (!rawAssetId) return null
	const hit = rawCache.get(rawAssetId)
	if (!hit) return null
	hit.lastUsedAt = Date.now()
	return hit
}

export function hasCachedRawBuffer(rawAssetId?: string | null): boolean {
	return Boolean(rawAssetId && rawCache.has(rawAssetId))
}

export function evictCachedRawBuffer(rawAssetId: string): void {
	if (rawCache.delete(rawAssetId)) {
		notifyRawCache(rawAssetId)
	}
}

export function clearRawBufferCache(): void {
	rawCache.clear()
}
