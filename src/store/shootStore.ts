// Shoot Folder Library Zustand Store
// ----------------------------------
// Description: Manages the active Capture One-style shoot folder session, progressive thumbnail
// loading, live folder watching, culling (1-5 stars, Pick/Reject), Session Look Sync, and
// non-destructive .imagelab sidecars.

import { create } from 'zustand'
import { loadProjectContainerAsync, saveProjectContainerAsync } from '../lib/containerClient'
import { CURATED_DARKROOM_PRESETS, evaluateDarkroomRgb } from '../lib/darkroomMath'
import { DEFAULT_ADJUSTMENTS } from '../lib/demoProjects'
import { createDocumentFromImages, stripFileExtension } from '../lib/documentFactory'
import { fileToDataUrl, measureImageDataUrl } from '../lib/localFiles'
import { ensureDefaultShootFolderNative, saveBinaryFile } from '../lib/platform'
import {
	decodeRawLinearBuffer,
	ensureRawLayerHydrated,
	extractRawPreviewAndExif
} from '../lib/raw/rawDecoder'
import { DEFAULT_RAW_DEVELOP, type RawExifMeta } from '../lib/raw/rawFormats'
import { evaluateRawDevelopPixel, float16ToFloat32 } from '../lib/raw/rawMath'
import { getCachedRawBuffer } from '../lib/raw/rawTextureCache'
import { buildShootProofZip, type ProofExportItem } from '../lib/shootProofExport'
import {
	applyLookToDocument,
	createTauriShootDirectoryHandle,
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
	savedLooks: ShootLookPreset[]
	exportingProof: boolean
	openDocMap: Record<string, string>

	openFolderWithPicker: () => Promise<boolean>
	openFolderByNativePath: (folderPath: string, folderName: string) => Promise<boolean>
	ensureAutoSessionFolder: (cameraLabel?: string) => Promise<boolean>
	openFolderFromFileList: (files: FileList) => Promise<void>
	ingestVirtualTetherShot: (opts: { name: string; dataUrl: string; exif?: RawExifMeta }) => string
	sendItemToCompose: (itemId?: string) => Promise<void>
	refreshFolder: (silent?: boolean) => Promise<void>
	openShootItem: (itemId: string) => Promise<void>
	stepShootItem: (delta: -1 | 1) => Promise<void>
	selectItem: (itemId: string, opts?: { toggle?: boolean; range?: boolean }) => void
	setItemRating: (itemIds: string[], rating: ShootRating) => void
	setItemFlag: (itemIds: string[], flag: ShootFlag) => void
	copyLookFromActiveDoc: () => void
	applyCopiedLookToItems: (itemIds: string[]) => Promise<void>
	saveCurrentLookPreset: (name?: string) => void
	deleteSavedLookPreset: (name: string) => void
	applyLookPresetToItems: (look: ShootLookPreset, itemIds: string[]) => Promise<void>
	exportShootBatchProofZip: (opts: {
		scope: 'picks' | 'selected' | 'visible'
		includeHtmlProof: boolean
		format?: 'image/jpeg' | 'image/png'
		maxEdge?: number
	}) => Promise<void>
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

const SHOOT_SAVED_LOOKS_KEY = 'imagelab.shootLooks.v1'

function buildDefaultSavedLooks(): ShootLookPreset[] {
	return CURATED_DARKROOM_PRESETS.map((p) => ({
		name: p.label,
		adjustments: {
			...DEFAULT_ADJUSTMENTS,
			...p.adjustments
		},
		relight: {
			enabled: false,
			ambientIntensity: 0.34,
			ambientColor: '#dce6f5',
			roughness: 0.28,
			normalStrength: 1,
			lights: []
		}
	}))
}

function loadSavedShootLooks(): ShootLookPreset[] {
	if (typeof window === 'undefined') return buildDefaultSavedLooks()
	try {
		const raw = window.localStorage.getItem(SHOOT_SAVED_LOOKS_KEY)
		if (!raw) return buildDefaultSavedLooks()
		const parsed = JSON.parse(raw)
		return Array.isArray(parsed) && parsed.length > 0 ? parsed : buildDefaultSavedLooks()
	} catch {
		return buildDefaultSavedLooks()
	}
}

function persistSavedShootLooks(looks: ShootLookPreset[]): void {
	if (typeof window === 'undefined') return
	try {
		window.localStorage.setItem(SHOOT_SAVED_LOOKS_KEY, JSON.stringify(looks))
	} catch {
		// Ignore storage quota errors
	}
}

async function renderGradedDocumentBytes(
	doc: StudioDocument,
	format: 'image/jpeg' | 'image/png',
	maxEdge: number
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
	if (typeof document === 'undefined') return null
	const raster =
		doc.layers.find((l) => l.id === doc.selectedLayerId && l.visible && l.srcDataUrl) ??
		doc.layers.find((l) => l.visible && l.srcDataUrl) ??
		doc.layers[0]
	if (!raster) return null
	const rawBuf = raster.rawSpec ? getCachedRawBuffer(raster.rawSpec.rawAssetId) : null
	if (rawBuf && raster.rawSpec) {
		const srcW = Math.max(1, rawBuf.width)
		const srcH = Math.max(1, rawBuf.height)
		const scale = Math.min(1, maxEdge / Math.max(srcW, srcH))
		const outW = Math.max(1, Math.round(srcW * scale))
		const outH = Math.max(1, Math.round(srcH * scale))
		const canvas = document.createElement('canvas')
		canvas.width = outW
		canvas.height = outH
		const ctx = canvas.getContext('2d', { willReadFrequently: true })
		if (!ctx) return null
		const imgData = ctx.createImageData(outW, outH)
		const d = imgData.data
		const dev = { ...DEFAULT_RAW_DEVELOP, ...raster.rawSpec.develop }
		const asShotK = raster.rawSpec.asShotKelvin ?? 5500
		const asShotT = raster.rawSpec.asShotTint ?? 0
		const adj = raster.adjustments
		for (let y = 0; y < outH; y++) {
			const sy = Math.min(srcH - 1, Math.floor((y / outH) * srcH))
			const uvY = (y + 0.5) / outH
			for (let x = 0; x < outW; x++) {
				const sx = Math.min(srcW - 1, Math.floor((x / outW) * srcW))
				const uvX = (x + 0.5) / outW
				const si = (sy * srcW + sx) * 4
				const lin: [number, number, number] = [
					float16ToFloat32(rawBuf.halfFloatRgba[si] ?? 0),
					float16ToFloat32(rawBuf.halfFloatRgba[si + 1] ?? 0),
					float16ToFloat32(rawBuf.halfFloatRgba[si + 2] ?? 0)
				]
				const srgb = evaluateRawDevelopPixel(lin, dev, asShotK, asShotT, uvX, uvY)
				const [nr, ng, nb] = evaluateDarkroomRgb(srgb, adj)
				const di = (y * outW + x) * 4
				d[di] = Math.round(nr * 255)
				d[di + 1] = Math.round(ng * 255)
				d[di + 2] = Math.round(nb * 255)
				d[di + 3] = 255
			}
		}
		ctx.putImageData(imgData, 0, 0)
		const blob = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob((b) => resolve(b), format, format === 'image/jpeg' ? 0.91 : undefined)
		)
		if (!blob) return null
		const ab = await blob.arrayBuffer()
		return { bytes: new Uint8Array(ab), width: outW, height: outH }
	}
	if (!raster.srcDataUrl) return null

	const img = new Image()
	await new Promise<void>((resolve, reject) => {
		img.onload = () => resolve()
		img.onerror = () => reject(new Error('Failed to decode photo'))
		img.src = raster.srcDataUrl!
	})
	const srcW = Math.max(1, img.naturalWidth || doc.width)
	const srcH = Math.max(1, img.naturalHeight || doc.height)
	const scale = Math.min(1, maxEdge / Math.max(srcW, srcH))
	const outW = Math.max(1, Math.round(srcW * scale))
	const outH = Math.max(1, Math.round(srcH * scale))

	const canvas = document.createElement('canvas')
	canvas.width = outW
	canvas.height = outH
	const ctx = canvas.getContext('2d', { willReadFrequently: true })
	if (!ctx) return null
	if (format === 'image/jpeg') {
		ctx.fillStyle = '#17120f'
		ctx.fillRect(0, 0, outW, outH)
	}
	ctx.drawImage(img, 0, 0, outW, outH)

	const adj = raster.adjustments
	const hasGrading =
		Math.abs(adj.exposure) > 1e-3 ||
		Math.abs(adj.contrast) > 1e-3 ||
		Math.abs(adj.saturation) > 1e-3 ||
		Math.abs(adj.temperature) > 1e-3 ||
		Math.abs(adj.tint) > 1e-3 ||
		Math.abs(adj.highlights ?? 0) > 1e-3 ||
		Math.abs(adj.shadows ?? 0) > 1e-3 ||
		Math.abs(adj.whites ?? 0) > 1e-3 ||
		Math.abs(adj.blacks ?? 0) > 1e-3 ||
		Math.abs(adj.dehaze ?? 0) > 1e-3 ||
		Boolean(
			adj.shadowTint && (Math.abs(adj.shadowTint[0]) > 1e-3 || Math.abs(adj.shadowTint[1]) > 1e-3)
		) ||
		Boolean(
			adj.midtoneTint &&
			(Math.abs(adj.midtoneTint[0]) > 1e-3 || Math.abs(adj.midtoneTint[1]) > 1e-3)
		) ||
		Boolean(
			adj.highlightTint &&
			(Math.abs(adj.highlightTint[0]) > 1e-3 || Math.abs(adj.highlightTint[1]) > 1e-3)
		) ||
		Boolean(adj.curves)

	if (hasGrading) {
		const imgData = ctx.getImageData(0, 0, outW, outH)
		const d = imgData.data
		for (let i = 0; i < d.length; i += 4) {
			if (d[i + 3] === 0) continue
			const [nr, ng, nb] = evaluateDarkroomRgb([d[i]! / 255, d[i + 1]! / 255, d[i + 2]! / 255], adj)
			d[i] = Math.round(nr * 255)
			d[i + 1] = Math.round(ng * 255)
			d[i + 2] = Math.round(nb * 255)
		}
		ctx.putImageData(imgData, 0, 0)
	}

	const blob = await new Promise<Blob | null>((resolve) =>
		canvas.toBlob((b) => resolve(b), format, format === 'image/jpeg' ? 0.91 : undefined)
	)
	if (!blob) return null
	const ab = await blob.arrayBuffer()
	return { bytes: new Uint8Array(ab), width: outW, height: outH }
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
		const updates = new Map<string, { thumbUrl?: string; exif?: RawExifMeta }>()

		await Promise.all(
			batchIds.map(async (id) => {
				const item = currentItems.find((it) => it.id === id)
				if (!item || item.thumbUrl) return
				try {
					if (item.isRaw) {
						// Stacked RAW+JPEG: instant thumbnail from sibling JPEG
						if (item.hasPairedJpeg && (item.pairedJpegFile || item.pairedJpegHandle)) {
							const jpgFile =
								item.pairedJpegFile ??
								(item.pairedJpegHandle ? await item.pairedJpegHandle.getFile() : undefined)
							if (jpgFile) {
								const url = await createThumbnailObjectUrl(jpgFile, 320)
								if (url) {
									updates.set(id, { thumbUrl: url })
									return
								}
							}
						}
						// Standalone RAW: extract embedded JPEG preview + EXIF (~5-20ms in Tauri, WASM in browser)
						const file = item.nativePath
							? undefined
							: (item.file ?? (item.fileHandle ? await item.fileHandle.getFile() : undefined))
						const preview = await extractRawPreviewAndExif(
							{ name: item.name, nativePath: item.nativePath, file },
							360
						)
						if (preview.thumbUrl) {
							updates.set(id, { thumbUrl: preview.thumbUrl, exif: preview.exif })
						} else if (preview.exif) {
							updates.set(id, { exif: preview.exif })
						}
						return
					}
					if (item.virtualDataUrl) {
						const dims = await measureImageDataUrl(item.virtualDataUrl)
						const doc = createDocumentFromImages([
							{
								name: item.name,
								srcDataUrl: item.virtualDataUrl,
								width: dims.width,
								height: dims.height
							}
						])
						doc.sourceFileName = item.sidecarFileName
						return doc
					}
					const file = item.file ?? (item.fileHandle ? await item.fileHandle.getFile() : undefined)
					if (!file) return
					const url = await createThumbnailObjectUrl(file, 320)
					if (url) updates.set(id, { thumbUrl: url })
				} catch {
					// Skip unreadable thumbnails
				}
			})
		)

		if (thumbSessionSeq !== seq || updates.size === 0) continue
		set((s) => ({
			items: s.items.map((it) => {
				const upd = updates.get(it.id)
				if (!upd) return it
				return {
					...it,
					thumbUrl: !it.thumbUrl && upd.thumbUrl ? upd.thumbUrl : it.thumbUrl,
					exif: upd.exif ?? it.exif
				}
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
			if (item.isRaw) {
				const rawLayer = loaded.layers.find((l) => Boolean(l.rawSpec))
				if (rawLayer?.rawSpec) {
					const file = item.nativePath
						? undefined
						: (item.file ?? (item.fileHandle ? await item.fileHandle.getFile() : undefined))
					try {
						await ensureRawLayerHydrated(
							{
								...rawLayer.rawSpec,
								sourceNativePath: item.nativePath ?? rawLayer.rawSpec.sourceNativePath
							},
							file
						)
					} catch {
						// Fallback to embedded preview dataUrl stored in the sidecar
					}
				}
			}
			return loaded
		} catch {
			// Fall back to raw photo if sidecar is invalid
		}
	}
	if (item.isRaw) {
		const file = item.nativePath
			? undefined
			: (item.file ?? (item.fileHandle ? await item.fileHandle.getFile() : undefined))
		if (!item.nativePath && !file) return null
		useStudioStore.getState().setStatusMessage(`Developing RAW ${item.name}…`)
		const decoded = await decodeRawLinearBuffer(
			{ name: item.name, nativePath: item.nativePath, file },
			{ maxEdge: 2560 }
		)
		const doc = createDocumentFromImages([
			{
				name: item.name,
				srcDataUrl: decoded.previewDataUrl,
				width: decoded.rawSpec.fullWidth,
				height: decoded.rawSpec.fullHeight
			}
		])
		if (doc.layers[0]) {
			doc.layers[0].rawSpec = {
				...decoded.rawSpec,
				format: item.rawFormat ?? decoded.rawSpec.format
			}
		}
		if (decoded.rawSpec.exif) {
			useShootStore.setState((s) => ({
				items: s.items.map((it) => (it.id === item.id ? { ...it, exif: decoded.rawSpec.exif } : it))
			}))
		}
		doc.sourceFileName = item.sidecarFileName
		useStudioStore
			.getState()
			.setStatusMessage(
				`RAW ${item.rawFormat ?? decoded.rawSpec.format} (${decoded.rawSpec.fullWidth}×${decoded.rawSpec.fullHeight})`
			)
		return doc
	}
	if (item.virtualDataUrl) {
		const dims = await measureImageDataUrl(item.virtualDataUrl)
		const doc = createDocumentFromImages([
			{ name: item.name, srcDataUrl: item.virtualDataUrl, width: dims.width, height: dims.height }
		])
		doc.sourceFileName = item.sidecarFileName
		return doc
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

async function loadPickedShootDirectory(
	handle: ShootDirectoryHandleLike,
	writable: boolean,
	get: () => ShootStoreState,
	set: (
		partial: Partial<ShootStoreState> | ((s: ShootStoreState) => Partial<ShootStoreState>)
	) => void
): Promise<boolean> {
	const prevItems = get().items
	for (const it of prevItems) {
		if (it.thumbUrl?.startsWith('blob:')) URL.revokeObjectURL(it.thumbUrl)
	}

	thumbSessionSeq += 1
	const seq = thumbSessionSeq
	set({ scanning: true })

	try {
		const entries = await scanDirectoryHandle(handle)
		const savedMeta = loadSessionMetaMap(handle.name)
		const { items } = mergeScannedShootEntries([], entries, savedMeta)
		const sorted = filterAndSortShootItems(items, { ...DEFAULT_FILTER })
		const firstId = sorted[0]?.id ?? null

		set({
			folderName: handle.name,
			dirHandle: handle,
			canWriteSidecars: writable,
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
			.showToast(`Opened "${handle.name}" (${items.length} shots)`, 'success')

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
	savedLooks: loadSavedShootLooks(),
	exportingProof: false,
	openDocMap: {},

	openFolderWithPicker: async () => {
		const picked = await pickShootDirectory()
		if (!picked) return false
		return loadPickedShootDirectory(picked.handle, picked.writable, get, set)
	},

	openFolderByNativePath: async (folderPath, folderName) => {
		const handle = createTauriShootDirectoryHandle(folderPath, folderName)
		return loadPickedShootDirectory(handle, true, get, set)
	},

	ensureAutoSessionFolder: async (cameraLabel) => {
		if (get().dirHandle?.nativeFolderPath) return true
		const meta = await ensureDefaultShootFolderNative(cameraLabel)
		if (!meta) return false
		set({ autoSelectNewest: true })
		return get().openFolderByNativePath(meta.path, meta.name)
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

	ingestVirtualTetherShot: ({ name, dataUrl, exif }) => {
		const now = Date.now()
		const baseName = stripFileExtension(name) || name
		const id = `virtual_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`
		const item: ShootItem = {
			id,
			name,
			baseName,
			relativePath: name,
			lastModified: now,
			size: Math.round((dataUrl.length * 3) / 4),
			mime: dataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
			hasSidecar: false,
			sidecarFileName: `${baseName}.ilb`,
			exif,
			virtualDataUrl: dataUrl,
			thumbUrl: dataUrl,
			rating: 0,
			flag: 'none'
		}
		set((s) => ({
			folderName: s.folderName || 'Tether Capture Session',
			items: [...s.items, item],
			activeItemId: id,
			selectedItemIds: [id],
			viewMode: s.viewMode === 'closed' ? 'strip' : s.viewMode
		}))
		return id
	},

	sendItemToCompose: async (itemId) => {
		const st = get()
		const targetId = itemId ?? st.activeItemId ?? st.selectedItemIds[0] ?? null
		if (targetId) {
			await get().openShootItem(targetId)
		}
		const studio = useStudioStore.getState()
		if (studio.shootStageMode === 'liveview') {
			studio.setShootStageMode('loupe')
		}
		studio.setWorkspaceMode('compose')
		const targetItem = targetId ? get().items.find((it) => it.id === targetId) : null
		studio.showToast(
			targetItem ? `Sent "${targetItem.name}" to Compose` : 'Switched to Compose',
			'success'
		)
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

	saveCurrentLookPreset: (customName) => {
		const studio = useStudioStore.getState()
		const doc = getActiveDocument(studio)
		const extracted = extractLookFromDocument(doc)
		if (!extracted) {
			studio.showToast('Open and grade a photo first to save a Session Look', 'info')
			return
		}
		const name = (customName ?? '').trim() || `${doc.name} Look`
		const preset: ShootLookPreset = { ...extracted, name }
		set((s) => {
			const filtered = s.savedLooks.filter((l) => l.name.toLowerCase() !== name.toLowerCase())
			const next = [preset, ...filtered].slice(0, 16)
			persistSavedShootLooks(next)
			return { savedLooks: next, copiedLook: preset }
		})
		studio.showToast(`Saved Session Look "${name}"`, 'success')
	},

	deleteSavedLookPreset: (name) =>
		set((s) => {
			const next = s.savedLooks.filter((l) => l.name !== name)
			persistSavedShootLooks(next)
			return { savedLooks: next }
		}),

	applyLookPresetToItems: async (look, itemIds) => {
		set({ copiedLook: look })
		if (get().items.length === 0 || itemIds.length === 0) {
			// Apply directly to the active Studio document even without a folder session open
			const studio = useStudioStore.getState()
			const doc = getActiveDocument(studio)
			if (doc.layers.length > 0) {
				const updated = applyLookToDocument(doc, look)
				studio.replaceDocument(updated)
				studio.showToast(`Applied "${look.name}"`, 'success')
				return
			}
		}
		await get().applyCopiedLookToItems(itemIds)
	},

	exportShootBatchProofZip: async ({
		scope,
		includeHtmlProof,
		format = 'image/jpeg',
		maxEdge = 2048
	}) => {
		const { items, selectedItemIds, filter, folderName, openDocMap } = get()
		const studio = useStudioStore.getState()
		if (get().exportingProof) return

		let targets: ShootItem[] = []
		if (items.length > 0) {
			if (scope === 'picks') {
				targets = items.filter((it) => it.flag === 'pick')
			} else if (scope === 'selected') {
				const setIds = new Set(selectedItemIds)
				targets = items.filter((it) => setIds.has(it.id))
			} else {
				targets = filterAndSortShootItems(items, filter)
			}
		}

		set({ exportingProof: true })
		try {
			const ext = format === 'image/png' ? 'png' : 'jpg'
			const exportItems: ProofExportItem[] = []

			if (targets.length === 0) {
				// Fallback: export currently open Studio documents when no folder session is open
				for (const doc of studio.documents) {
					const rendered = await renderGradedDocumentBytes(doc, format, maxEdge)
					if (!rendered) continue
					const base = stripFileExtension(doc.name) || 'shot'
					exportItems.push({
						fileName: `${base}.${ext}`,
						title: doc.name,
						rating: 5,
						flag: 'pick',
						imageBytes: rendered.bytes,
						width: rendered.width,
						height: rendered.height
					})
				}
			} else {
				for (const item of targets) {
					const openId = openDocMap[item.id]
					const doc =
						(openId ? studio.documents.find((d) => d.id === openId) : undefined) ??
						(await loadDocumentForShootItem(item))
					if (!doc) continue
					const rendered = await renderGradedDocumentBytes(doc, format, maxEdge)
					if (!rendered) continue
					const base = stripFileExtension(item.name) || 'shot'
					exportItems.push({
						fileName: `${base}.${ext}`,
						title: item.name,
						rating: item.rating,
						flag: item.flag,
						imageBytes: rendered.bytes,
						width: rendered.width,
						height: rendered.height
					})
				}
			}

			if (exportItems.length === 0) {
				studio.showToast(
					scope === 'picks'
						? 'No Picked (P) shots yet — flag picks or export visible frames'
						: 'No graded frames available to export',
					'info'
				)
				set({ exportingProof: false })
				return
			}

			const sessionTitle = folderName || getActiveDocument(studio).name || 'ImageLab Shoot'
			const zipBytes = buildShootProofZip({
				sessionTitle,
				includeHtmlProof,
				items: exportItems
			})
			const slug = sessionTitle
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, '_')
				.replace(/^_|_$/g, '')
			const zipName = includeHtmlProof
				? `${slug || 'shoot'}_client_proof.zip`
				: `${slug || 'shoot'}_deliverables.zip`

			const saved = await saveBinaryFile({
				filename: zipName,
				bytes: zipBytes,
				description: includeHtmlProof ? 'Client Proof Sheet ZIP' : 'Batch Deliverables ZIP',
				mime: 'application/zip',
				extensions: ['.zip']
			})
			if (saved) {
				studio.showToast(
					`Exported ${exportItems.length} frame${exportItems.length === 1 ? '' : 's'} → ${zipName}`,
					'success'
				)
			}
		} catch (err) {
			studio.showToast(err instanceof Error ? err.message : 'Batch proof export failed', 'error')
		} finally {
			set({ exportingProof: false })
		}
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
			if (it.thumbUrl?.startsWith('blob:')) URL.revokeObjectURL(it.thumbUrl)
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
