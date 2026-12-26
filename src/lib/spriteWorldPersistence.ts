// Sprite World IndexedDB Persistence (Cloverpatch 76-item / 97-PNG Studio)
// ------------------------------------------------------------------------
// Description: Fast incremental IndexedDB persistence split into a compact
// metadata record (`meta`) and per-image blobs (`blobs`) so storing 76+ 1K
// raw renders + guides + 97 processed Cloverpatch PNGs never stalls UI or HMR.

import type { GuideMode, MoodboardAfterHeroesPolicy, WorldAssetSlotState } from './spriteCatalog'
import { createInitialAssetSlotState, WORLD_CATALOG } from './spriteCatalog'
import type { GrassThemeMeta } from './spriteWorldPipeline'

export type SpriteWorldTab = 'bible' | 'heroes' | 'catalog' | 'world'

export interface SpriteWorldMetaSnapshot {
	version: 1
	packName: string
	worldLore: string
	activeTab: SpriteWorldTab
	defaultGuideMode: GuideMode
	moodboardAfterHeroes: MoodboardAfterHeroesPolicy
	autoRetryQa: boolean
	batchConcurrency: 1 | 3 | 4
	selectedAssetId: string | null
	selectedSubId: string | null
	grassTheme: GrassThemeMeta | null
	assetStates: Record<string, WorldAssetSlotState>
	savedAt: string
}

const DB_NAME = 'imagelab_sprite_world_v1'
const DB_VERSION = 1
const META_STORE = 'meta'
const BLOB_STORE = 'blobs'
const META_KEY = 'active_world'

export function worldImageKey(
	kind: 'raw' | 'prevRaw' | 'guide' | 'processed',
	itemId: string,
	subId?: string | null
): string {
	return subId ? `${kind}:${itemId}:${subId}` : `${kind}:${itemId}`
}

export function worldOutputKey(relPath: string): string {
	return `out:${relPath}`
}

export function createDefaultAssetStates(): Record<string, WorldAssetSlotState> {
	const out: Record<string, WorldAssetSlotState> = {}
	for (const item of WORLD_CATALOG) {
		out[item.id] = createInitialAssetSlotState(item)
	}
	return out
}

export function serializeWorldMeta(state: {
	packName: string
	worldLore: string
	activeTab: SpriteWorldTab
	defaultGuideMode: GuideMode
	moodboardAfterHeroes: MoodboardAfterHeroesPolicy
	autoRetryQa: boolean
	batchConcurrency: 1 | 3 | 4
	selectedAssetId: string | null
	selectedSubId: string | null
	grassTheme: GrassThemeMeta | null
	assetStates: Record<string, WorldAssetSlotState>
}): SpriteWorldMetaSnapshot {
	return {
		version: 1,
		packName: state.packName,
		worldLore: state.worldLore,
		activeTab: state.activeTab,
		defaultGuideMode: state.defaultGuideMode,
		moodboardAfterHeroes: state.moodboardAfterHeroes,
		autoRetryQa: state.autoRetryQa,
		batchConcurrency: state.batchConcurrency,
		selectedAssetId: state.selectedAssetId,
		selectedSubId: state.selectedSubId,
		grassTheme: state.grassTheme,
		assetStates: state.assetStates,
		savedAt: new Date().toISOString()
	}
}

export function hydrateWorldMeta(
	raw: Partial<SpriteWorldMetaSnapshot> | null | undefined
): SpriteWorldMetaSnapshot | null {
	if (!raw || raw.version !== 1) return null
	const defaults = createDefaultAssetStates()
	const mergedStates: Record<string, WorldAssetSlotState> = { ...defaults }
	if (raw.assetStates && typeof raw.assetStates === 'object') {
		for (const item of WORLD_CATALOG) {
			const incoming = raw.assetStates[item.id]
			if (!incoming) continue
			const def = defaults[item.id]
			mergedStates[item.id] = {
				...def,
				...incoming,
				params: { ...def.params, ...(incoming.params ?? {}) },
				subStates: { ...(incoming.subStates ?? {}) }
			}
		}
	}
	const tab: SpriteWorldTab =
		raw.activeTab === 'bible' ||
		raw.activeTab === 'heroes' ||
		raw.activeTab === 'catalog' ||
		raw.activeTab === 'world'
			? raw.activeTab
			: 'heroes'
	const guideMode: GuideMode =
		raw.defaultGuideMode === 'blueprint' ||
		raw.defaultGuideMode === 'silhouette' ||
		raw.defaultGuideMode === 'retexture'
			? raw.defaultGuideMode
			: 'blueprint'
	const mbPolicy: MoodboardAfterHeroesPolicy =
		raw.moodboardAfterHeroes === 'non_conflicting' ||
		raw.moodboardAfterHeroes === 'none' ||
		raw.moodboardAfterHeroes === 'all'
			? raw.moodboardAfterHeroes
			: 'non_conflicting'
	const concurrency: 1 | 3 | 4 =
		raw.batchConcurrency === 1 || raw.batchConcurrency === 3 || raw.batchConcurrency === 4
			? raw.batchConcurrency
			: 3
	return {
		version: 1,
		packName:
			typeof raw.packName === 'string' && raw.packName.trim() ? raw.packName : 'Cloverpatch Pack',
		worldLore: typeof raw.worldLore === 'string' ? raw.worldLore : '',
		activeTab: tab,
		defaultGuideMode: guideMode,
		moodboardAfterHeroes: mbPolicy,
		autoRetryQa: raw.autoRetryQa !== false,
		batchConcurrency: concurrency,
		selectedAssetId: typeof raw.selectedAssetId === 'string' ? raw.selectedAssetId : null,
		selectedSubId: typeof raw.selectedSubId === 'string' ? raw.selectedSubId : null,
		grassTheme: raw.grassTheme ?? null,
		assetStates: mergedStates,
		savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : new Date().toISOString()
	}
}

function openWorldDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		if (typeof indexedDB === 'undefined') {
			reject(new Error('IndexedDB unavailable'))
			return
		}
		const req = indexedDB.open(DB_NAME, DB_VERSION)
		req.onupgradeneeded = () => {
			const db = req.result
			if (!db.objectStoreNames.contains(META_STORE)) {
				db.createObjectStore(META_STORE)
			}
			if (!db.objectStoreNames.contains(BLOB_STORE)) {
				db.createObjectStore(BLOB_STORE)
			}
		}
		req.onsuccess = () => resolve(req.result)
		req.onerror = () => reject(req.error ?? new Error('Failed to open Sprite World DB'))
	})
}

export async function saveWorldMetaToIdb(snapshot: SpriteWorldMetaSnapshot): Promise<void> {
	if (typeof indexedDB === 'undefined') return
	try {
		const db = await openWorldDb()
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(META_STORE, 'readwrite')
			tx.objectStore(META_STORE).put(snapshot, META_KEY)
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(tx.error ?? new Error('Failed to save world meta'))
		})
		db.close()
	} catch {
		// Best-effort persistence (private browsing / quota full)
	}
}

export async function putWorldBlobsToIdb(
	entries: ReadonlyArray<readonly [string, string]>
): Promise<void> {
	if (typeof indexedDB === 'undefined' || entries.length === 0) return
	try {
		const db = await openWorldDb()
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(BLOB_STORE, 'readwrite')
			const store = tx.objectStore(BLOB_STORE)
			for (const [key, val] of entries) {
				store.put(val, key)
			}
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(tx.error ?? new Error('Failed to save world blobs'))
		})
		db.close()
	} catch {
		// Best-effort persistence
	}
}

export async function deleteWorldBlobsFromIdb(keys: readonly string[]): Promise<void> {
	if (typeof indexedDB === 'undefined' || keys.length === 0) return
	try {
		const db = await openWorldDb()
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(BLOB_STORE, 'readwrite')
			const store = tx.objectStore(BLOB_STORE)
			for (const key of keys) {
				store.delete(key)
			}
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(tx.error ?? new Error('Failed to delete world blobs'))
		})
		db.close()
	} catch {
		// Best-effort persistence
	}
}

export async function loadWorldFromIdb(): Promise<{
	meta: SpriteWorldMetaSnapshot | null
	blobs: Record<string, string>
}> {
	if (typeof indexedDB === 'undefined') return { meta: null, blobs: {} }
	try {
		const db = await openWorldDb()
		const metaRaw = await new Promise<SpriteWorldMetaSnapshot | null>((resolve, reject) => {
			const tx = db.transaction(META_STORE, 'readonly')
			const req = tx.objectStore(META_STORE).get(META_KEY)
			req.onsuccess = () => resolve((req.result as SpriteWorldMetaSnapshot | undefined) ?? null)
			req.onerror = () => reject(req.error ?? new Error('Failed to read world meta'))
		})
		const blobs = await new Promise<Record<string, string>>((resolve, reject) => {
			const tx = db.transaction(BLOB_STORE, 'readonly')
			const store = tx.objectStore(BLOB_STORE)
			const out: Record<string, string> = {}
			const req = store.openCursor()
			req.onsuccess = () => {
				const cursor = req.result
				if (!cursor) {
					resolve(out)
					return
				}
				if (typeof cursor.key === 'string' && typeof cursor.value === 'string') {
					out[cursor.key] = cursor.value
				}
				cursor.continue()
			}
			req.onerror = () => reject(req.error ?? new Error('Failed to read world blobs'))
		})
		db.close()
		return { meta: hydrateWorldMeta(metaRaw), blobs }
	} catch {
		return { meta: null, blobs: {} }
	}
}

export async function clearWorldIdb(): Promise<void> {
	if (typeof indexedDB === 'undefined') return
	try {
		const db = await openWorldDb()
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite')
			tx.objectStore(META_STORE).clear()
			tx.objectStore(BLOB_STORE).clear()
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(tx.error ?? new Error('Failed to clear world DB'))
		})
		db.close()
	} catch {
		// Ignore
	}
}
