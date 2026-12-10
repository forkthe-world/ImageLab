// Local-First Persistence & File I/O
// ----------------------------------
// Description: IndexedDB workspace/autosave persistence + File System Access API save/open helpers.

import { saveBinaryFile } from './platform'
import type { PackedWorkspaceV2 } from './workspacePersistence'

const DB_NAME = 'imagelab_local_store'
const DB_VERSION = 2
const AUTOSAVE_STORE = 'autosave'
const AUTOSAVE_KEY = 'latest_project'
const WORKSPACE_STORE = 'workspace'
const WORKSPACE_KEY = 'current_workspace'

function openDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, DB_VERSION)
		req.onupgradeneeded = () => {
			if (!req.result.objectStoreNames.contains(AUTOSAVE_STORE)) {
				req.result.createObjectStore(AUTOSAVE_STORE)
			}
			if (!req.result.objectStoreNames.contains(WORKSPACE_STORE)) {
				req.result.createObjectStore(WORKSPACE_STORE)
			}
		}
		req.onsuccess = () => resolve(req.result)
		req.onerror = () => reject(req.error)
	})
}

export async function saveWorkspaceRecord(record: PackedWorkspaceV2): Promise<void> {
	const db = await openDb()
	await new Promise<void>((resolve, reject) => {
		const tx = db.transaction(WORKSPACE_STORE, 'readwrite')
		tx.objectStore(WORKSPACE_STORE).put(record, WORKSPACE_KEY)
		tx.oncomplete = () => resolve()
		tx.onerror = () => reject(tx.error ?? new Error('Failed to write workspace to IndexedDB'))
		tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'))
	})
}

export async function loadWorkspaceRecord(): Promise<PackedWorkspaceV2 | null> {
	try {
		const db = await openDb()
		return await new Promise((resolve, reject) => {
			const tx = db.transaction(WORKSPACE_STORE, 'readonly')
			const req = tx.objectStore(WORKSPACE_STORE).get(WORKSPACE_KEY)
			req.onsuccess = () => resolve((req.result as PackedWorkspaceV2 | undefined) ?? null)
			req.onerror = () => reject(req.error)
		})
	} catch {
		return null
	}
}

export async function clearWorkspaceRecord(): Promise<void> {
	try {
		const db = await openDb()
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(WORKSPACE_STORE, 'readwrite')
			tx.objectStore(WORKSPACE_STORE).delete(WORKSPACE_KEY)
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(reqError(tx))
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

export function downloadBytesFile(
	filename: string,
	data: Blob | Uint8Array,
	mime = 'application/octet-stream'
): void {
	const blob =
		data instanceof Blob ? data : new Blob([new Uint8Array(data)], { type: mime })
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

export function measureImageDataUrl(
	dataUrl: string
): Promise<{ width: number; height: number }> {
	return new Promise((resolve, reject) => {
		const img = new Image()
		img.onload = () => resolve({ width: img.naturalWidth || 1024, height: img.naturalHeight || 1024 })
		img.onerror = () => reject(new Error('Failed to decode image dimensions'))
		img.src = dataUrl
	})
}

