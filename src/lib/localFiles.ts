// Local-First Persistence & File I/O
// ----------------------------------
// Description: IndexedDB workspace/autosave persistence + File System Access API save/open helpers.

import { saveBinaryFile } from './platform'
import type { CustomPatternSwatch } from './types'
import type { PackedWorkspaceRecord } from './workspacePersistence'

const DB_NAME = 'imagelab_local_store'
const DB_VERSION = 4
const AUTOSAVE_STORE = 'autosave'
const AUTOSAVE_KEY = 'latest_project'
const WORKSPACE_STORE = 'workspace'
const WORKSPACE_KEY = 'current_workspace'
const PATTERNS_STORE = 'patterns'
const ASSET_BLOBS_STORE = 'asset_blobs'

export interface AssetBlobRecord {
	hash: string
	mime: string
	blob: Blob
	byteLength: number
	updatedAt: number
}

const TAB_SESSION_STORAGE_KEY = 'imagelab.tabWorkspaceKey.v1'
let cachedDbPromise: Promise<IDBDatabase> | null = null
let storagePersistRequested = false

function getTabWorkspaceKey(): string {
	if (typeof window === 'undefined') return WORKSPACE_KEY
	try {
		let id = window.sessionStorage.getItem(TAB_SESSION_STORAGE_KEY)
		if (!id) {
			id = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
			window.sessionStorage.setItem(TAB_SESSION_STORAGE_KEY, id)
		}
		return `${WORKSPACE_KEY}:${id}`
	} catch {
		return WORKSPACE_KEY
	}
}

function requestPersistentStorageOnce(): void {
	if (storagePersistRequested || typeof navigator === 'undefined') return
	storagePersistRequested = true
	try {
		void navigator.storage?.persist?.().catch(() => {})
	} catch {
		// Ignore unsupported browsers
	}
}

async function withWorkspaceLock<T>(fn: () => Promise<T>): Promise<T> {
	const locks =
		typeof navigator !== 'undefined'
			? (
					navigator as Navigator & {
						locks?: { request: <R>(name: string, cb: () => Promise<R>) => Promise<R> }
					}
				).locks
			: undefined
	if (locks && typeof locks.request === 'function') {
		return locks.request('imagelab-workspace-io', fn)
	}
	return fn()
}

function openDb(): Promise<IDBDatabase> {
	if (cachedDbPromise) return cachedDbPromise
	const promise = new Promise<IDBDatabase>((resolve, reject) => {
		if (typeof indexedDB === 'undefined') {
			reject(new Error('IndexedDB unavailable'))
			return
		}
		const req = indexedDB.open(DB_NAME, DB_VERSION)
		req.onupgradeneeded = () => {
			if (!req.result.objectStoreNames.contains(AUTOSAVE_STORE)) {
				req.result.createObjectStore(AUTOSAVE_STORE)
			}
			if (!req.result.objectStoreNames.contains(WORKSPACE_STORE)) {
				req.result.createObjectStore(WORKSPACE_STORE)
			}
			if (!req.result.objectStoreNames.contains(PATTERNS_STORE)) {
				req.result.createObjectStore(PATTERNS_STORE, { keyPath: 'id' })
			}
			if (!req.result.objectStoreNames.contains(ASSET_BLOBS_STORE)) {
				req.result.createObjectStore(ASSET_BLOBS_STORE, { keyPath: 'hash' })
			}
		}
		req.onsuccess = () => {
			const db = req.result
			db.onversionchange = () => {
				db.close()
				cachedDbPromise = null
			}
			db.onclose = () => {
				cachedDbPromise = null
			}
			resolve(db)
		}
		req.onerror = () => {
			cachedDbPromise = null
			reject(req.error)
		}
		req.onblocked = () => {
			cachedDbPromise = null
			reject(new Error('IndexedDB blocked by another tab'))
		}
	})
	cachedDbPromise = promise
	return promise
}

export async function putAssetBlobRecord(record: AssetBlobRecord): Promise<void> {
	const db = await openDb()
	await new Promise<void>((resolve, reject) => {
		const tx = db.transaction(ASSET_BLOBS_STORE, 'readwrite')
		tx.objectStore(ASSET_BLOBS_STORE).put(record)
		tx.oncomplete = () => resolve()
		tx.onerror = () => reject(tx.error ?? new Error('Failed to write asset blob'))
		tx.onabort = () => reject(tx.error ?? new Error('IndexedDB blob write aborted'))
	})
}

export async function getAssetBlobRecord(hash: string): Promise<AssetBlobRecord | null> {
	try {
		const db = await openDb()
		return await new Promise((resolve, reject) => {
			const tx = db.transaction(ASSET_BLOBS_STORE, 'readonly')
			const req = tx.objectStore(ASSET_BLOBS_STORE).get(hash)
			req.onsuccess = () => resolve((req.result as AssetBlobRecord | undefined) ?? null)
			req.onerror = () => reject(req.error)
		})
	} catch {
		return null
	}
}

export async function listAssetBlobHashes(): Promise<string[]> {
	try {
		const db = await openDb()
		return await new Promise((resolve, reject) => {
			const tx = db.transaction(ASSET_BLOBS_STORE, 'readonly')
			const req = tx.objectStore(ASSET_BLOBS_STORE).getAllKeys()
			req.onsuccess = () => resolve((req.result as string[] | undefined) ?? [])
			req.onerror = () => reject(req.error)
		})
	} catch {
		return []
	}
}

export async function deleteAssetBlobRecord(hash: string): Promise<void> {
	try {
		const db = await openDb()
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(ASSET_BLOBS_STORE, 'readwrite')
			tx.objectStore(ASSET_BLOBS_STORE).delete(hash)
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(reqError(tx))
		})
	} catch {
		// Ignore
	}
}

const MAX_TAB_WORKSPACES = 8
const TAB_WORKSPACE_TTL_MS = 7 * 24 * 60 * 60 * 1000

export async function saveWorkspaceRecord(record: PackedWorkspaceRecord): Promise<void> {
	requestPersistentStorageOnce()
	const tabKey = getTabWorkspaceKey()
	await withWorkspaceLock(async () => {
		const db = await openDb()
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(WORKSPACE_STORE, 'readwrite')
			const store = tx.objectStore(WORKSPACE_STORE)
			store.put(record, tabKey)
			if (tabKey !== WORKSPACE_KEY) {
				store.put(record, WORKSPACE_KEY)
			}
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(tx.error ?? new Error('Failed to write workspace to IndexedDB'))
			tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'))
		})
	})
}

export async function loadWorkspaceRecord(): Promise<PackedWorkspaceRecord | null> {
	try {
		const tabKey = getTabWorkspaceKey()
		return await withWorkspaceLock(async () => {
			const db = await openDb()
			return await new Promise<PackedWorkspaceRecord | null>((resolve, reject) => {
				const tx = db.transaction(WORKSPACE_STORE, 'readonly')
				const store = tx.objectStore(WORKSPACE_STORE)
				const tabReq = store.get(tabKey)
				tabReq.onsuccess = () => {
					const tabRec = tabReq.result as PackedWorkspaceRecord | undefined
					if (tabRec) {
						resolve(tabRec)
						return
					}
					if (tabKey === WORKSPACE_KEY) {
						resolve(null)
						return
					}
					const fallbackReq = store.get(WORKSPACE_KEY)
					fallbackReq.onsuccess = () =>
						resolve((fallbackReq.result as PackedWorkspaceRecord | undefined) ?? null)
					fallbackReq.onerror = () => reject(fallbackReq.error)
				}
				tabReq.onerror = () => reject(tabReq.error)
			})
		})
	} catch {
		return null
	}
}

export async function collectAllWorkspaceBlobRefs(): Promise<Set<string>> {
	const refs = new Set<string>()
	try {
		await withWorkspaceLock(async () => {
			const db = await openDb()
			const now = Date.now()
			const tabEntries: Array<{ key: string; savedAt: number }> = []
			await new Promise<void>((resolve, reject) => {
				const tx = db.transaction(WORKSPACE_STORE, 'readonly')
				const store = tx.objectStore(WORKSPACE_STORE)
				const cursorReq = store.openCursor()
				cursorReq.onsuccess = () => {
					const cursor = cursorReq.result
					if (!cursor) return
					const key = String(cursor.key)
					const val = cursor.value as PackedWorkspaceRecord | undefined
					if (val && val.version === 3 && Array.isArray(val.blobRefs)) {
						for (const h of val.blobRefs) refs.add(h)
					}
					if (key !== WORKSPACE_KEY && key.startsWith(`${WORKSPACE_KEY}:`)) {
						tabEntries.push({ key, savedAt: val?.savedAt ?? 0 })
					}
					cursor.continue()
				}
				tx.oncomplete = () => resolve()
				tx.onerror = () => reject(reqError(tx))
			})

			// Prune stale per-tab slots (older than TTL or beyond MAX_TAB_WORKSPACES)
			if (tabEntries.length > 0) {
				tabEntries.sort((a, b) => b.savedAt - a.savedAt)
				const curTabKey = getTabWorkspaceKey()
				const toDelete = tabEntries.filter(
					(entry, idx) =>
						entry.key !== curTabKey &&
						(idx >= MAX_TAB_WORKSPACES || now - entry.savedAt > TAB_WORKSPACE_TTL_MS)
				)
				if (toDelete.length > 0) {
					await new Promise<void>((resolve) => {
						const tx = db.transaction(WORKSPACE_STORE, 'readwrite')
						const store = tx.objectStore(WORKSPACE_STORE)
						for (const entry of toDelete) store.delete(entry.key)
						tx.oncomplete = () => resolve()
						tx.onerror = () => resolve()
					})
				}
			}
		})
	} catch {
		// Non-fatal
	}
	return refs
}

export async function clearWorkspaceRecord(): Promise<void> {
	try {
		await withWorkspaceLock(async () => {
			const db = await openDb()
			await new Promise<void>((resolve, reject) => {
				const tx = db.transaction(WORKSPACE_STORE, 'readwrite')
				tx.objectStore(WORKSPACE_STORE).clear()
				tx.oncomplete = () => resolve()
				tx.onerror = () => reject(reqError(tx))
			})
		})
	} catch {
		// Ignore storage restrictions
	}
}

function reqError(tx: IDBTransaction): Error {
	return tx.error ?? new Error('IndexedDB transaction failed')
}

export async function saveAutosave(bytes: Uint8Array, docName: string): Promise<void> {
	try {
		const db = await openDb()
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(AUTOSAVE_STORE, 'readwrite')
			tx.objectStore(AUTOSAVE_STORE).put({ bytes, docName, savedAt: Date.now() }, AUTOSAVE_KEY)
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(tx.error)
		})
	} catch {
		// Non-fatal in private browsing or restricted contexts
	}
}

export async function loadAutosave(): Promise<{
	bytes: Uint8Array
	docName: string
	savedAt: number
} | null> {
	try {
		const db = await openDb()
		return await new Promise((resolve, reject) => {
			const tx = db.transaction(AUTOSAVE_STORE, 'readonly')
			const req = tx.objectStore(AUTOSAVE_STORE).get(AUTOSAVE_KEY)
			req.onsuccess = () => resolve(req.result ?? null)
			req.onerror = () => reject(req.error)
		})
	} catch {
		return null
	}
}

export async function clearAutosave(): Promise<void> {
	try {
		const db = await openDb()
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(AUTOSAVE_STORE, 'readwrite')
			tx.objectStore(AUTOSAVE_STORE).delete(AUTOSAVE_KEY)
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(tx.error)
		})
	} catch {
		// Ignore
	}
}

export async function loadCustomPatternRecords(): Promise<CustomPatternSwatch[]> {
	try {
		const db = await openDb()
		return await new Promise((resolve, reject) => {
			const tx = db.transaction(PATTERNS_STORE, 'readonly')
			const req = tx.objectStore(PATTERNS_STORE).getAll()
			req.onsuccess = () => {
				const list = (req.result as CustomPatternSwatch[] | undefined) ?? []
				list.sort((a, b) => b.createdAt - a.createdAt)
				resolve(list)
			}
			req.onerror = () => reject(req.error)
		})
	} catch {
		return []
	}
}

export async function saveCustomPatternRecord(swatch: CustomPatternSwatch): Promise<void> {
	try {
		const db = await openDb()
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(PATTERNS_STORE, 'readwrite')
			tx.objectStore(PATTERNS_STORE).put(swatch)
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(tx.error)
		})
	} catch {
		// Non-fatal in restricted storage modes
	}
}

export async function deleteCustomPatternRecord(id: string): Promise<void> {
	try {
		const db = await openDb()
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(PATTERNS_STORE, 'readwrite')
			tx.objectStore(PATTERNS_STORE).delete(id)
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(tx.error)
		})
	} catch {
		// Non-fatal
	}
}

export function downloadBytesFile(
	filename: string,
	data: Blob | Uint8Array,
	mime = 'application/octet-stream'
): void {
	const blob = data instanceof Blob ? data : new Blob([new Uint8Array(data)], { type: mime })
	const url = URL.createObjectURL(blob)
	const a = document.createElement('a')
	a.href = url
	a.download = filename
	document.body.appendChild(a)
	a.click()
	a.remove()
	setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function saveBytesWithPicker(
	filename: string,
	bytes: Uint8Array,
	description: string,
	mime: string,
	exts: string[]
): Promise<boolean> {
	return saveBinaryFile({
		filename,
		bytes,
		description,
		mime,
		extensions: exts
	})
}

export function fileToDataUrl(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(String(reader.result))
		reader.onerror = () => reject(reader.error)
		reader.readAsDataURL(file)
	})
}

export async function fetchAssetAsDataUrl(url: string): Promise<{
	dataUrl: string
	width: number
	height: number
}> {
	const res = await fetch(url)
	if (!res.ok) throw new Error(`Failed to fetch asset ${url}: ${res.status}`)
	const blob = await res.blob()
	const dataUrl = await new Promise<string>((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(String(reader.result))
		reader.onerror = () => reject(reader.error)
		reader.readAsDataURL(blob)
	})
	const dims = await measureImageDataUrl(dataUrl)
	return { dataUrl, ...dims }
}

export function measureImageDataUrl(dataUrl: string): Promise<{ width: number; height: number }> {
	return new Promise((resolve, reject) => {
		const img = new Image()
		img.onload = () =>
			resolve({ width: img.naturalWidth || 1024, height: img.naturalHeight || 1024 })
		img.onerror = () => reject(new Error('Failed to decode image dimensions'))
		img.src = dataUrl
	})
}
