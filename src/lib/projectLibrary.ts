// Local Project Library Facade
// ----------------------------
// Description: Manages locally persisted .imagelab project snapshots inside IndexedDB
// with thumbnails, search filtering, rename/duplicate/delete, and 1-click .ilb export.

import { defaultProjectFileName } from './container'
import { loadProjectContainerAsync, saveProjectContainerAsync } from './containerClient'
import { makeId } from './id'
import {
	deleteLibraryProjectRecord,
	estimateLocalStorageUsage,
	getLibraryProjectRecord,
	listLibraryProjectRecords,
	putLibraryProjectRecord,
	type LibraryProjectStoredRecord
} from './localFiles'
import { saveBinaryFile } from './platform'
import type { StudioDocument } from './types'

export type LibraryProjectSummary = Omit<LibraryProjectStoredRecord, 'ilbBytes'>

export function summarizeLibraryRecord(rec: LibraryProjectStoredRecord): LibraryProjectSummary {
	return {
		id: rec.id,
		name: rec.name,
		width: rec.width,
		height: rec.height,
		layerCount: rec.layerCount,
		aspectRatio: rec.aspectRatio,
		updatedAt: rec.updatedAt,
		byteLength: rec.byteLength,
		thumbnailDataUrl: rec.thumbnailDataUrl
	}
}

export function filterLibraryProjects<T extends { name: string; aspectRatio?: string }>(
	projects: readonly T[],
	query: string
): T[] {
	const q = query.trim().toLowerCase()
	if (!q) return [...projects]
	return projects.filter(
		(p) => p.name.toLowerCase().includes(q) || (p.aspectRatio?.toLowerCase().includes(q) ?? false)
	)
}

export function formatStorageBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
	if (bytes < 1024) return `${Math.round(bytes)} B`
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
	if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
	return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export async function listLibraryProjects(): Promise<LibraryProjectSummary[]> {
	const rows = await listLibraryProjectRecords()
	return rows.map(summarizeLibraryRecord)
}

export async function saveDocumentToLibrary(
	doc: StudioDocument,
	opts?: { thumbnailDataUrl?: string; thumbnailPngBytes?: Uint8Array; overwriteId?: string }
): Promise<LibraryProjectSummary> {
	const ilbBytes = await saveProjectContainerAsync(doc, opts?.thumbnailPngBytes)
	const id = opts?.overwriteId ?? doc.id
	const record: LibraryProjectStoredRecord = {
		id,
		name: doc.name,
		width: doc.width,
		height: doc.height,
		layerCount: doc.layers.length,
		aspectRatio: doc.aspectRatio,
		updatedAt: Date.now(),
		byteLength: ilbBytes.byteLength,
		thumbnailDataUrl: opts?.thumbnailDataUrl,
		ilbBytes
	}
	await putLibraryProjectRecord(record)
	return summarizeLibraryRecord(record)
}

export async function openProjectFromLibrary(id: string): Promise<StudioDocument | null> {
	const rec = await getLibraryProjectRecord(id)
	if (!rec) return null
	const doc = await loadProjectContainerAsync(rec.ilbBytes)
	doc.name = rec.name
	return doc
}

export async function renameProjectInLibrary(
	id: string,
	nextName: string
): Promise<LibraryProjectSummary | null> {
	const trimmed = nextName.trim()
	if (!trimmed) return null
	const rec = await getLibraryProjectRecord(id)
	if (!rec) return null
	const updated: LibraryProjectStoredRecord = {
		...rec,
		name: trimmed,
		updatedAt: Date.now()
	}
	await putLibraryProjectRecord(updated)
	return summarizeLibraryRecord(updated)
}

export async function duplicateProjectInLibrary(id: string): Promise<LibraryProjectSummary | null> {
	const rec = await getLibraryProjectRecord(id)
	if (!rec) return null
	const copy: LibraryProjectStoredRecord = {
		...rec,
		id: makeId('lib'),
		name: `${rec.name} (Copy)`,
		updatedAt: Date.now(),
		ilbBytes: new Uint8Array(rec.ilbBytes)
	}
	await putLibraryProjectRecord(copy)
	return summarizeLibraryRecord(copy)
}

export async function removeProjectFromLibrary(id: string): Promise<void> {
	await deleteLibraryProjectRecord(id)
}

export async function exportProjectFromLibrary(id: string): Promise<boolean> {
	const rec = await getLibraryProjectRecord(id)
	if (!rec) return false
	return saveBinaryFile({
		filename: defaultProjectFileName(rec.name),
		bytes: rec.ilbBytes,
		description: 'ImageLab Project',
		mime: 'application/vnd.imagelab+zip',
		extensions: ['.ilb']
	})
}

export { estimateLocalStorageUsage }
