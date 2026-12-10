// Shoot Folder Library Zustand Store
// ----------------------------------
// Description: Manages the active Capture One-style shoot folder session, progressive thumbnail
// loading, live folder watching, culling (1-5 stars, Pick/Reject), Session Look Sync, and
// non-destructive .imagelab sidecars.

import { create } from 'zustand'
import { loadProjectContainerAsync, saveProjectContainerAsync } from '../lib/containerClient'
import { createDocumentFromImages } from '../lib/documentFactory'
import { fileToDataUrl, measureImageDataUrl } from '../lib/localFiles'
import {
	applyLookToDocument,
	createThumbnailObjectUrl,
	extractLookFromDocument,
	filterAndSortShootItems,
	loadSessionMetaMap,
	loadSidecarBytes,
	mergeScannedShootEntries,
	pickShootDirectory,
	saveSessionMetaMap,
	saveSidecarToDirectory,
	scanDirectoryHandle,
	scanFileListForShoot,
	type ScannedShootEntry,
	type ShootDirectoryHandleLike,
	type ShootFilterCriteria,
	type ShootFlag,
	type ShootItem,
	type ShootLookPreset,
	type ShootRating
} from '../lib/shootLibrary'
import type { StudioDocument } from '../lib/types'
import { getActiveDocument, useStudioStore } from './studioStore'

export type ShootViewMode = 'closed' | 'strip' | 'grid'

export interface ShootStoreState {
	folderName: string | null
	dirHandle: ShootDirectoryHandleLike | null
	canWriteSidecars: boolean
	items: ShootItem[]
	activeItemId: string | null
	selectedItemIds: string[]
	viewMode: ShootViewMode
	filter: ShootFilterCriteria
	liveWatch: boolean
	autoSelectNewest: boolean
	scanning: boolean
	copiedLook: ShootLookPreset | null
	openDocMap: Record<string, string>

	openFolderWithPicker: () => Promise<boolean>
	openFolderFromFileList: (files: FileList) => Promise<void>
	refreshFolder: (silent?: boolean) => Promise<void>
	openShootItem: (itemId: string) => Promise<void>
	stepShootItem: (delta: -1 | 1) => Promise<void>
	selectItem: (itemId: string, opts?: { toggle?: boolean; range?: boolean }) => void
	setItemRating: (itemIds: string[], rating: ShootRating) => void
	setItemFlag: (itemIds: string[], flag: ShootFlag) => void
	copyLookFromActiveDoc: () => void
	applyCopiedLookToItems: (itemIds: string[]) => Promise<void>
	saveActiveSidecar: () => Promise<void>
	setViewMode: (mode: ShootViewMode) => void
	setFilter: (patch: Partial<ShootFilterCriteria>) => void
	setLiveWatch: (enabled: boolean) => void
	setAutoSelectNewest: (enabled: boolean) => void
	closeLibrary: () => void
}

const DEFAULT_FILTER: ShootFilterCriteria = {
	query: '',
	flag: 'all',
	minRating: 0,
	sortBy: 'name'
}

let thumbSessionSeq = 0

async function hydrateThumbnailsProgressively(
	seq: number,
	targetIds: string[],
	get: () => ShootStoreState,
	set: (fn: (s: ShootStoreState) => Partial<ShootStoreState>) => void
): Promise<void> {
	const BATCH = 6
	for (let i = 0; i < targetIds.length; i += BATCH) {
		if (thumbSessionSeq !== seq) return
		const batchIds = targetIds.slice(i, i + BATCH)
		const currentItems = get().items
		const updates = new Map<string, string>()

		await Promise.all(
			batchIds.map(async (id) => {
				const item = currentItems.find((it) => it.id === id)
				if (!item || item.thumbUrl) return
				try {
					const file = item.file ?? (item.fileHandle ? await item.fileHandle.getFile() : undefined)
					if (!file) return
					const url = await createThumbnailObjectUrl(file, 320)
					if (url) updates.set(id, url)
				} catch {
					// Skip unreadable thumbnails
				}
			})
		)

		if (thumbSessionSeq !== seq || updates.size === 0) continue
		set((s) => ({
			items: s.items.map((it) => {
				const nextUrl = updates.get(it.id)
				return nextUrl && !it.thumbUrl ? { ...it, thumbUrl: nextUrl } : it
			})
		}))
	}
}

async function loadDocumentForShootItem(item: ShootItem): Promise<StudioDocument | null> {
	const sidecarBytes = await loadSidecarBytes(item)
	if (sidecarBytes) {
		try {
			const loaded = await loadProjectContainerAsync(sidecarBytes)
			loaded.sourceFileName = item.sidecarFileName
			return loaded
		} catch {
			// Fall back to raw photo if sidecar is invalid
		}
	}
	const file = item.file ?? (item.fileHandle ? await item.fileHandle.getFile() : undefined)
	if (!file) return null
	const srcDataUrl = await fileToDataUrl(file)
	const dims = await measureImageDataUrl(srcDataUrl)
	const doc = createDocumentFromImages([
		{ name: item.name, srcDataUrl, width: dims.width, height: dims.height }
	])
	doc.sourceFileName = item.sidecarFileName
	return doc
}

export const useShootStore = create<ShootStoreState>((set, get) => ({
	folderName: null,
	dirHandle: null,
	canWriteSidecars: false,
	items: [],
	activeItemId: null,
	selectedItemIds: [],
	viewMode: 'closed',
	filter: { ...DEFAULT_FILTER },
	liveWatch: false,
	autoSelectNewest: true,
	scanning: false,
	copiedLook: null,
	openDocMap: {},

	openFolderWithPicker: async () => {
		const picked = await pickShootDirectory()
		if (!picked) return false

		const prevItems = get().items
		for (const it of prevItems) {
			if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl)
		}

		thumbSessionSeq += 1
		const seq = thumbSessionSeq
		set({ scanning: true })

		try {
			const entries = await scanDirectoryHandle(picked.handle)
			const savedMeta = loadSessionMetaMap(picked.handle.name)
			const { items } = mergeScannedShootEntries([], entries, savedMeta)
			const sorted = filterAndSortShootItems(items, { ...DEFAULT_FILTER })
			const firstId = sorted[0]?.id ?? null

			set({
				folderName: picked.handle.name,
				dirHandle: picked.handle,
				canWriteSidecars: picked.writable,
				items,
				activeItemId: firstId,
				selectedItemIds: firstId ? [firstId] : [],
				viewMode: 'strip',
				filter: { ...DEFAULT_FILTER },
				scanning: false,
				openDocMap: {}
			})

			useStudioStore
				.getState()
				.showToast(`Opened "${picked.handle.name}" (${items.length} shots)`, 'success')

			void hydrateThumbnailsProgressively(
				seq,
				sorted.map((it) => it.id),
				get,
				set
			)

			const activeDoc = getActiveDocument(useStudioStore.getState())
			if (firstId && activeDoc.layers.length === 0) {
				void get().openShootItem(firstId)
			}
			return true
		} catch (err) {
			set({ scanning: false })
			useStudioStore
				.getState()
				.showToast(err instanceof Error ? err.message : 'Failed to read folder', 'error')
			return false
		}
	},

	openFolderFromFileList: async (files) => {
		if (!files || files.length === 0) return
		const prevItems = get().items
		for (const it of prevItems) {
			if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl)
		}

		thumbSessionSeq += 1
		const seq = thumbSessionSeq
		const { folderName, entries } = scanFileListForShoot(files)
		const savedMeta = loadSessionMetaMap(folderName)
		const { items } = mergeScannedShootEntries([], entries, savedMeta)
		const sorted = filterAndSortShootItems(items, { ...DEFAULT_FILTER })
		const firstId = sorted[0]?.id ?? null

		set({
			folderName,
			dirHandle: null,
			canWriteSidecars: false,
			items,
			activeItemId: firstId,
			selectedItemIds: firstId ? [firstId] : [],
			viewMode: 'strip',
			filter: { ...DEFAULT_FILTER },
			liveWatch: false,
			scanning: false,
			openDocMap: {}
		})

		useStudioStore.getState().showToast(`Opened "${folderName}" (${items.length} shots)`, 'success')

		void hydrateThumbnailsProgressively(
			seq,
			sorted.map((it) => it.id),
			get,
			set
		)

		const activeDoc = getActiveDocument(useStudioStore.getState())
		if (firstId && activeDoc.layers.length === 0) {
			void get().openShootItem(firstId)
		}
	},

	refreshFolder: async (silent = false) => {
		const { dirHandle, folderName, items: prevItems, autoSelectNewest } = get()
		if (!dirHandle || !folderName) return
		if (!silent) set({ scanning: true })

		try {
			const scanned: ScannedShootEntry[] = await scanDirectoryHandle(dirHandle)
			const savedMeta = loadSessionMetaMap(folderName)
			const { items, addedIds, removedThumbUrls } = mergeScannedShootEntries(
				prevItems,
				scanned,
				savedMeta
			)
			for (const url of removedThumbUrls) URL.revokeObjectURL(url)

			set({ items, scanning: false })

			if (addedIds.length > 0) {
				const seq = thumbSessionSeq
				void hydrateThumbnailsProgressively(seq, addedIds, get, set)
				useStudioStore
					.getState()
					.showToast(`+${addedIds.length} new shot${addedIds.length > 1 ? 's' : ''}`, 'info')
				if (autoSelectNewest) {
					const newestId = addedIds
						.map((id) => items.find((it) => it.id === id))
						.filter((it): it is ShootItem => Boolean(it))
						.sort((a, b) => b.lastModified - a.lastModified)[0]?.id
					if (newestId) {
						await get().openShootItem(newestId)
					}
				}
			} else if (!silent) {
				useStudioStore.getState().showToast('Folder is up to date', 'info')
			}
		} catch {
			if (!silent) set({ scanning: false })
		}
	},

	openShootItem: async (itemId) => {
		const { items, openDocMap } = get()
		const item = items.find((it) => it.id === itemId)
		if (!item) return

		const studio = useStudioStore.getState()
		const existingDocId = openDocMap[itemId]
		if (existingDocId && studio.documents.some((d) => d.id === existingDocId)) {
			studio.switchDocument(existingDocId)
			set({ activeItemId: itemId, selectedItemIds: [itemId] })
			return
		}

		try {
			const doc = await loadDocumentForShootItem(item)
			if (!doc) return
			studio.addDocument(doc)
			set((s) => ({
				activeItemId: itemId,
				selectedItemIds: [itemId],
				openDocMap: { ...s.openDocMap, [itemId]: doc.id }
			}))
		} catch (err) {
			studio.showToast(err instanceof Error ? err.message : 'Failed to open shot', 'error')
		}
	},

	stepShootItem: async (delta) => {
		const { items, filter, activeItemId } = get()
		const visible = filterAndSortShootItems(items, filter)
		if (visible.length === 0) return
		const idx = visible.findIndex((it) => it.id === activeItemId)
		const nextIdx = idx === -1 ? 0 : Math.max(0, Math.min(visible.length - 1, idx + delta))
		const target = visible[nextIdx]
		if (target) {
			await get().openShootItem(target.id)
		}
	},

	selectItem: (itemId, opts) => {
		const { items, filter, selectedItemIds, activeItemId } = get()
		if (opts?.toggle) {
			const has = selectedItemIds.includes(itemId)
			const next = has
				? selectedItemIds.filter((id) => id !== itemId)
				: [...selectedItemIds, itemId]
			set({
				activeItemId: itemId,
				selectedItemIds: next.length > 0 ? next : [itemId]
			})
			return
		}
		if (opts?.range && activeItemId) {
			const visible = filterAndSortShootItems(items, filter)
			const a = visible.findIndex((it) => it.id === activeItemId)
			const b = visible.findIndex((it) => it.id === itemId)
			if (a !== -1 && b !== -1) {
				const lo = Math.min(a, b)
				const hi = Math.max(a, b)
				set({
					activeItemId: itemId,
					selectedItemIds: visible.slice(lo, hi + 1).map((it) => it.id)
				})
				return
			}
		}
		set({ activeItemId: itemId, selectedItemIds: [itemId] })
	},

	setItemRating: (itemIds, rating) => {
		if (itemIds.length === 0) return
		const targetSet = new Set(itemIds)
		set((s) => {
			const items = s.items.map((it) => (targetSet.has(it.id) ? { ...it, rating } : it))
			if (s.folderName) saveSessionMetaMap(s.folderName, items)
			return { items }
		})
	},

	setItemFlag: (itemIds, flag) => {
		if (itemIds.length === 0) return
		const targetSet = new Set(itemIds)
		set((s) => {
			const items = s.items.map((it) => (targetSet.has(it.id) ? { ...it, flag } : it))
			if (s.folderName) saveSessionMetaMap(s.folderName, items)
			return { items }
		})
	},

	copyLookFromActiveDoc: () => {
		const studio = useStudioStore.getState()
		const doc = getActiveDocument(studio)
		const look = extractLookFromDocument(doc)
		if (!look) {
			studio.showToast('No layer grading or lighting to copy', 'info')
			return
		}
		set({ copiedLook: look })
		studio.showToast(`Copied look from "${doc.name}"`, 'success')
	},

	applyCopiedLookToItems: async (itemIds) => {
		const { copiedLook, items, openDocMap, dirHandle, canWriteSidecars } = get()
		const studio = useStudioStore.getState()
		if (!copiedLook) {
			studio.showToast('Copy a look from a frame first', 'info')
			return
		}
		const targets =
			itemIds.length > 0
				? items.filter((it) => itemIds.includes(it.id))
				: get().activeItemId
					? items.filter((it) => it.id === get().activeItemId)
					: []
		if (targets.length === 0) return

		let appliedCount = 0
		const sidecarUpdates = new Map<string, NonNullable<ShootItem['sidecarHandle']>>()

		for (const item of targets) {
			const openDocId = openDocMap[item.id]
			const existingDoc = openDocId ? studio.documents.find((d) => d.id === openDocId) : undefined
			if (existingDoc) {
				const updated = applyLookToDocument(existingDoc, copiedLook)
				studio.replaceDocument(updated)
				appliedCount += 1
				continue
			}

			try {
				const loaded = await loadDocumentForShootItem(item)
				if (!loaded) continue
				const updated = applyLookToDocument(loaded, copiedLook)
				if (dirHandle && canWriteSidecars) {
					const bytes = await saveProjectContainerAsync(updated)
					const res = await saveSidecarToDirectory(dirHandle, item.name, bytes)
					if (res.ok && res.handle) {
						sidecarUpdates.set(item.id, res.handle)
						appliedCount += 1
					}
				} else {
					studio.addDocument(updated)
					set((s) => ({
						openDocMap: { ...s.openDocMap, [item.id]: updated.id }
					}))
					appliedCount += 1
				}
			} catch {
				// Skip failed item and continue batch
			}
		}

		if (sidecarUpdates.size > 0) {
			set((s) => ({
				items: s.items.map((it) => {
					const h = sidecarUpdates.get(it.id)
					return h ? { ...it, hasSidecar: true, sidecarHandle: h } : it
				})
			}))
		}

		studio.showToast(
			`Applied look to ${appliedCount} shot${appliedCount === 1 ? '' : 's'}`,
			'success'
		)
	},

	saveActiveSidecar: async () => {
		const { dirHandle, activeItemId, items } = get()
		const studio = useStudioStore.getState()
		const doc = getActiveDocument(studio)
		const activeItem = items.find((it) => it.id === activeItemId)
		if (!dirHandle || !activeItem) {
			studio.showToast('Open a folder with write access to save sidecars', 'info')
			return
		}
		try {
			const bytes = await saveProjectContainerAsync(doc)
			const res = await saveSidecarToDirectory(dirHandle, activeItem.name, bytes)
			if (!res.ok) {
				studio.showToast(res.error ?? 'Failed to save sidecar', 'error')
				return
			}
			studio.markDocumentSaved(doc.id, res.fileName)
			set((s) => ({
				canWriteSidecars: true,
				items: s.items.map((it) =>
					it.id === activeItem.id
						? { ...it, hasSidecar: true, sidecarHandle: res.handle ?? it.sidecarHandle }
						: it
				)
			}))
			studio.showToast(`Saved sidecar ${res.fileName}`, 'success')
		} catch (err) {
			studio.showToast(err instanceof Error ? err.message : 'Sidecar save failed', 'error')
		}
	},

	setViewMode: (viewMode) => set({ viewMode }),
	setFilter: (patch) => set((s) => ({ filter: { ...s.filter, ...patch } })),
	setLiveWatch: (liveWatch) => set({ liveWatch }),
	setAutoSelectNewest: (autoSelectNewest) => set({ autoSelectNewest }),

	closeLibrary: () => {
		thumbSessionSeq += 1
		for (const it of get().items) {
			if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl)
		}
		set({
			folderName: null,
			dirHandle: null,
			canWriteSidecars: false,
			items: [],
			activeItemId: null,
			selectedItemIds: [],
			viewMode: 'closed',
			liveWatch: false,
			scanning: false,
			openDocMap: {}
		})
	}
}))
