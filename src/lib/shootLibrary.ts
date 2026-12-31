// Shoot Folder Library (Capture One-Style Session)
// --------------------------------------------------
// Description: Zero-copy folder scanning via File System Access API (with webkitdirectory fallback),
// non-destructive .ilb (and legacy .imagelab) sidecar pairing, culling (1-5 stars, Pick/Reject), and Look Sync.

import { IMAGELAB_MIMETYPE, isProjectFileName, PROJECT_FILE_EXT } from './container'

import { stripFileExtension } from './documentFactory'
import { detId } from './id'
import {
	isTauriRuntime,
	joinNativePath,
	pickShootFolderNative,
	readNativeFileBinary,
	scanShootFolderNative,
	writeNativeFileBinary,
	type NativeFileMeta
} from './platform'
import { getRawFormatBadge, inferRawMime, isRawFileName } from './raw/rawFormats'
import type {
	ColorAdjustments,
	PostFilterSettings,
	RawDevelopParams,
	RawExifMeta,
	RelightSettings,
	StudioDocument
} from './types'

export type ShootFlag = 'none' | 'pick' | 'reject'
export type ShootRating = 0 | 1 | 2 | 3 | 4 | 5
export type ShootFilterFlag = 'all' | 'pick' | 'unflagged' | 'reject'
export type ShootSortBy = 'name' | 'date-desc' | 'date-asc' | 'rating'

export interface ShootFilterCriteria {
	query: string
	flag: ShootFilterFlag
	minRating: ShootRating
	sortBy: ShootSortBy
}

export type ShootRelightLook = Pick<
	RelightSettings,
	| 'enabled'
	| 'ambientIntensity'
	| 'ambientColor'
	| 'roughness'
	| 'metallic'
	| 'normalStrength'
	| 'depthHeightScale'
	| 'layerDepthSpread'
	| 'castShadows'
	| 'shadowStrength'
	| 'shadowSoftness'
	| 'toneMapper'
	| 'clearcoat'
	| 'clearcoatRoughness'
	| 'subsurface'
	| 'subsurfaceColor'
	| 'microBump'
	| 'selfShadowStrength'
	| 'ssaoStrength'
	| 'ssaoRadius'
	| 'delightStrength'
	| 'lights'
>

export interface ShootLookPreset {
	name: string
	adjustments: ColorAdjustments
	rawDevelop?: RawDevelopParams
	postFx?: PostFilterSettings
	relight: ShootRelightLook
}

export interface ShootFileHandleLike {
	kind: 'file'
	name: string
	getFile: () => Promise<File>
	createWritable?: () => Promise<{
		write: (data: Uint8Array | Blob | string) => Promise<void>
		close: () => Promise<void>
	}>
}

export interface ShootDirectoryHandleLike {
	kind: 'directory'
	name: string
	nativeFolderPath?: string
	values: () => AsyncIterable<ShootFileHandleLike | ShootDirectoryHandleLike>
	getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<ShootFileHandleLike>
	queryPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<string>
	requestPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<string>
}

export interface ScannedShootEntry {
	id: string
	name: string
	baseName: string
	relativePath: string
	lastModified: number
	size: number
	mime: string
	hasSidecar: boolean
	sidecarFileName: string
	nativePath?: string
	isRaw?: boolean
	rawFormat?: string
	hasPairedJpeg?: boolean
	pairedJpegFile?: File
	pairedJpegHandle?: ShootFileHandleLike
	exif?: RawExifMeta
	file?: File
	fileHandle?: ShootFileHandleLike
	sidecarHandle?: ShootFileHandleLike
	sidecarFile?: File
	virtualDataUrl?: string
}

export interface ShootItem extends ScannedShootEntry {
	thumbUrl: string
	rating: ShootRating
	flag: ShootFlag
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|avif|gif|bmp)$/i
const JPEG_EXT_RE = /\.jpe?g$/i

export function isSupportedShootImage(filename: string): boolean {
	const name = filename.trim()
	if (!name || name.startsWith('.')) return false
	if (isProjectFileName(name)) return false
	return IMAGE_EXT_RE.test(name) || isRawFileName(name)
}

/**
 * Collapses sibling RAW+JPEG pairs (`IMG_0001.CR3` + `IMG_0001.JPG`) into a single RAW shot
 * carrying the paired JPEG handle for instant filmstrip preview while developing the full RAW.
 */
export function stackRawJpegEntries(entries: ScannedShootEntry[]): ScannedShootEntry[] {
	const rawByStem = new Map<string, ScannedShootEntry>()
	const jpegByStem = new Map<string, ScannedShootEntry>()

	for (const entry of entries) {
		const isRaw = entry.isRaw ?? isRawFileName(entry.name)
		const stem = entry.baseName.toLowerCase()
		if (isRaw) {
			if (!rawByStem.has(stem)) {
				rawByStem.set(stem, {
					...entry,
					isRaw: true,
					rawFormat: entry.rawFormat ?? getRawFormatBadge(entry.name)
				})
			}
		} else if (JPEG_EXT_RE.test(entry.name)) {
			if (!jpegByStem.has(stem)) {
				jpegByStem.set(stem, entry)
			}
		}
	}

	const emittedStems = new Set<string>()
	const out: ScannedShootEntry[] = []

	for (const entry of entries) {
		const stem = entry.baseName.toLowerCase()
		const rawEntry = rawByStem.get(stem)
		const jpegEntry = jpegByStem.get(stem)

		if (rawEntry && jpegEntry) {
			if (emittedStems.has(stem)) continue
			emittedStems.add(stem)
			out.push({
				...rawEntry,
				isRaw: true,
				rawFormat: rawEntry.rawFormat ?? getRawFormatBadge(rawEntry.name),
				hasPairedJpeg: true,
				pairedJpegFile: jpegEntry.file,
				pairedJpegHandle: jpegEntry.fileHandle,
				hasSidecar: rawEntry.hasSidecar || jpegEntry.hasSidecar,
				sidecarHandle: rawEntry.sidecarHandle ?? jpegEntry.sidecarHandle,
				sidecarFile: rawEntry.sidecarFile ?? jpegEntry.sidecarFile
			})
			continue
		}

		if (entry.isRaw ?? isRawFileName(entry.name)) {
			out.push({
				...entry,
				isRaw: true,
				rawFormat: entry.rawFormat ?? getRawFormatBadge(entry.name)
			})
		} else {
			out.push(entry)
		}
	}

	return out
}

export function getSidecarNameForPhoto(filename: string): string {
	return `${stripFileExtension(filename)}.${PROJECT_FILE_EXT}`
}

function getLegacySidecarNameForPhoto(filename: string): string {
	return `${stripFileExtension(filename)}.imagelab`
}

export function filterAndSortShootItems(
	items: ShootItem[],
	criteria: ShootFilterCriteria
): ShootItem[] {
	const q = criteria.query.trim().toLowerCase()
	const filtered = items.filter((item) => {
		if (q && !item.name.toLowerCase().includes(q)) return false
		if (criteria.flag === 'pick' && item.flag !== 'pick') return false
		if (criteria.flag === 'reject' && item.flag !== 'reject') return false
		if (criteria.flag === 'unflagged' && item.flag !== 'none') return false
		if (item.rating < criteria.minRating) return false
		return true
	})

	return filtered.sort((a, b) => {
		if (criteria.sortBy === 'date-desc') return b.lastModified - a.lastModified
		if (criteria.sortBy === 'date-asc') return a.lastModified - b.lastModified
		if (criteria.sortBy === 'rating') {
			if (b.rating !== a.rating) return b.rating - a.rating
		}
		return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
	})
}

export function mergeScannedShootEntries(
	existing: ShootItem[],
	scanned: ScannedShootEntry[],
	savedMeta: Record<string, { rating: ShootRating; flag: ShootFlag }> = {}
): { items: ShootItem[]; addedIds: string[]; removedThumbUrls: string[] } {
	const prevById = new Map(existing.map((it) => [it.id, it]))
	const nextIds = new Set(scanned.map((s) => s.id))
	const addedIds: string[] = []
	const removedThumbUrls: string[] = []

	for (const prev of existing) {
		if (!nextIds.has(prev.id) && prev.thumbUrl) {
			removedThumbUrls.push(prev.thumbUrl)
		}
	}

	const items: ShootItem[] = scanned.map((entry) => {
		const prev = prevById.get(entry.id)
		if (prev) {
			return {
				...entry,
				exif: entry.exif ?? prev.exif,
				thumbUrl: prev.thumbUrl,
				rating: prev.rating,
				flag: prev.flag
			}
		}
		addedIds.push(entry.id)
		const meta = savedMeta[entry.id]
		return {
			...entry,
			thumbUrl: '',
			rating: meta?.rating ?? 0,
			flag: meta?.flag ?? 'none'
		}
	})

	return { items, addedIds, removedThumbUrls }
}

export function extractLookFromDocument(doc: StudioDocument): ShootLookPreset | null {
	const selected = doc.layers.find((l) => l.id === doc.selectedLayerId && l.kind === 'raster')
	const fallbackRaster =
		selected ??
		doc.layers.find((l) => l.visible && l.kind === 'raster') ??
		doc.layers.find((l) => l.visible) ??
		doc.layers[0]
	if (!fallbackRaster && !doc.relight.enabled) return null

	const r = doc.relight
	return {
		name: doc.name,
		adjustments: structuredClone(
			fallbackRaster?.adjustments ?? {
				exposure: 0,
				contrast: 0,
				saturation: 0,
				temperature: 0,
				tint: 0,
				vignette: 0,
				highlights: 0,
				shadows: 0,
				whites: 0,
				blacks: 0,
				clarity: 0,
				dehaze: 0,
				shadowTint: [0, 0],
				midtoneTint: [0, 0],
				highlightTint: [0, 0]
			}
		),
		...(fallbackRaster?.rawSpec?.develop
			? { rawDevelop: structuredClone(fallbackRaster.rawSpec.develop) }
			: {}),
		postFx: doc.postFx ? structuredClone(doc.postFx) : undefined,
		relight: {
			enabled: r.enabled,
			ambientIntensity: r.ambientIntensity,
			ambientColor: r.ambientColor,
			roughness: r.roughness,
			metallic: r.metallic,
			normalStrength: r.normalStrength,
			depthHeightScale: r.depthHeightScale,
			layerDepthSpread: r.layerDepthSpread,
			castShadows: r.castShadows,
			shadowStrength: r.shadowStrength,
			shadowSoftness: r.shadowSoftness,
			toneMapper: r.toneMapper,
			clearcoat: r.clearcoat,
			clearcoatRoughness: r.clearcoatRoughness,
			subsurface: r.subsurface,
			subsurfaceColor: r.subsurfaceColor,
			microBump: r.microBump,
			selfShadowStrength: r.selfShadowStrength,
			ssaoStrength: r.ssaoStrength,
			ssaoRadius: r.ssaoRadius,
			delightStrength: r.delightStrength,
			lights: structuredClone(r.lights)
		}
	}
}

export function applyLookToDocument(doc: StudioDocument, look: ShootLookPreset): StudioDocument {
	const next = structuredClone(doc)
	const selectedRaster = next.layers.find(
		(l) => l.id === next.selectedLayerId && l.kind === 'raster'
	)
	const targetLayers = selectedRaster
		? [selectedRaster]
		: next.layers.filter((l) => l.kind === 'raster')

	for (const layer of targetLayers) {
		layer.adjustments = structuredClone(look.adjustments)
		if (look.rawDevelop && layer.rawSpec) {
			layer.rawSpec = {
				...layer.rawSpec,
				develop: structuredClone(look.rawDevelop)
			}
		}
	}

	if (look.postFx) {
		next.postFx = structuredClone(look.postFx)
	} else {
		delete next.postFx
	}

	next.relight = {
		...next.relight,
		...structuredClone(look.relight)
	}

	const trimmedHistory = next.history.slice(0, next.historyIndex + 1)
	trimmedHistory.push({
		id: detId('op', `shoot-look-${Date.now()}`),
		label: 'Apply Shoot Look',
		kind: 'relight',
		timestamp: new Date().toISOString(),
		snapshot: {
			width: next.width,
			height: next.height,
			aspectRatio: next.aspectRatio,
			backgroundColor: next.backgroundColor,
			layers: structuredClone(next.layers),
			selectedLayerId: next.selectedLayerId,
			relight: structuredClone(next.relight),
			depthFx: structuredClone(next.depthFx)
		}
	})
	next.history = trimmedHistory
	next.historyIndex = trimmedHistory.length - 1
	next.modifiedAt = Date.now()
	return next
}

interface DirectoryPickerWindow extends Window {
	showDirectoryPicker?: (opts?: {
		mode?: 'read' | 'readwrite'
	}) => Promise<ShootDirectoryHandleLike>
}

function createTauriShootFileHandle(
	filePath: string,
	name: string,
	mime: string,
	lastModified = Date.now()
): ShootFileHandleLike {
	return {
		kind: 'file',
		name,
		getFile: async () => {
			const bytes = await readNativeFileBinary(filePath)
			const copy = new Uint8Array(bytes.byteLength)
			copy.set(bytes)
			return new File([copy], name, { type: mime, lastModified })
		},
		createWritable: async () => {
			let pending: Uint8Array = new Uint8Array(0)
			return {
				write: async (data) => {
					if (data instanceof Uint8Array) {
						pending = data
					} else if (typeof data === 'string') {
						pending = new TextEncoder().encode(data)
					} else {
						pending = new Uint8Array(await data.arrayBuffer())
					}
				},
				close: async () => {
					await writeNativeFileBinary(filePath, pending)
				}
			}
		}
	}
}

export function createTauriShootDirectoryHandle(
	folderPath: string,
	folderName: string
): ShootDirectoryHandleLike {
	return {
		kind: 'directory',
		name: folderName,
		nativeFolderPath: folderPath,
		async *values() {
			const res = await scanShootFolderNative(folderPath)
			for (const entry of [...res.photos, ...res.sidecars]) {
				yield createTauriShootFileHandle(entry.path, entry.name, entry.mime, entry.lastModifiedMs)
			}
		},
		getFileHandle: async (name) => {
			const targetPath = joinNativePath(folderPath, name)
			const mime = isProjectFileName(name) ? IMAGELAB_MIMETYPE : 'application/octet-stream'
			return createTauriShootFileHandle(targetPath, name, mime)
		}
	}
}

export function isDirectoryPickerSupported(): boolean {
	if (typeof window === 'undefined') return false
	if (isTauriRuntime()) return true
	return typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function'
}

export async function pickShootDirectory(): Promise<{
	handle: ShootDirectoryHandleLike
	writable: boolean
} | null> {
	if (typeof window === 'undefined') return null
	if (isTauriRuntime()) {
		const picked = await pickShootFolderNative()
		if (!picked) return null
		return {
			handle: createTauriShootDirectoryHandle(picked.path, picked.name),
			writable: true
		}
	}
	const w = window as DirectoryPickerWindow
	if (typeof w.showDirectoryPicker !== 'function') return null

	try {
		const handle = await w.showDirectoryPicker({ mode: 'readwrite' })
		return { handle, writable: true }
	} catch (err) {
		if ((err as { name?: string })?.name === 'AbortError') return null
		try {
			const handle = await w.showDirectoryPicker({ mode: 'read' })
			return { handle, writable: false }
		} catch {
			return null
		}
	}
}

export async function scanDirectoryHandle(
	dirHandle: ShootDirectoryHandleLike
): Promise<ScannedShootEntry[]> {
	if (dirHandle.nativeFolderPath) {
		const scanned = await scanShootFolderNative(dirHandle.nativeFolderPath)
		const sidecarByName = new Map<string, NativeFileMeta>()
		for (const sc of scanned.sidecars) {
			sidecarByName.set(sc.name.toLowerCase(), sc)
		}
		return stackRawJpegEntries(
			scanned.photos.map((photo) => {
				const sidecarFileName = getSidecarNameForPhoto(photo.name)
				const sidecarMeta =
					sidecarByName.get(sidecarFileName.toLowerCase()) ??
					sidecarByName.get(getLegacySidecarNameForPhoto(photo.name).toLowerCase())
				const isRaw = isRawFileName(photo.name)
				return {
					id: photo.name,
					name: photo.name,
					baseName: stripFileExtension(photo.name),
					relativePath: photo.name,
					lastModified: photo.lastModifiedMs,
					size: photo.size,
					mime: photo.mime || (isRaw ? inferRawMime(photo.name) : 'image/jpeg'),
					hasSidecar: Boolean(sidecarMeta),
					sidecarFileName,
					nativePath: photo.path,
					isRaw,
					rawFormat: isRaw ? getRawFormatBadge(photo.name) : undefined,
					fileHandle: createTauriShootFileHandle(
						photo.path,
						photo.name,
						photo.mime || (isRaw ? inferRawMime(photo.name) : 'image/jpeg'),
						photo.lastModifiedMs
					),
					sidecarHandle: sidecarMeta
						? createTauriShootFileHandle(
								sidecarMeta.path,
								sidecarMeta.name,
								sidecarMeta.mime,
								sidecarMeta.lastModifiedMs
							)
						: undefined
				}
			})
		)
	}

	const sidecars = new Map<string, ShootFileHandleLike>()
	const photos: Array<{ handle: ShootFileHandleLike; file: File }> = []

	for await (const entry of dirHandle.values()) {
		if (entry.kind !== 'file') continue
		if (isProjectFileName(entry.name)) {
			sidecars.set(entry.name.toLowerCase(), entry)
		} else if (isSupportedShootImage(entry.name)) {
			const file = await entry.getFile()
			photos.push({ handle: entry, file })
		}
	}

	return stackRawJpegEntries(
		photos.map(({ handle, file }) => {
			const sidecarFileName = getSidecarNameForPhoto(file.name)
			const sidecarHandle =
				sidecars.get(sidecarFileName.toLowerCase()) ??
				sidecars.get(getLegacySidecarNameForPhoto(file.name).toLowerCase())
			const isRaw = isRawFileName(file.name)
			return {
				id: file.name,
				name: file.name,
				baseName: stripFileExtension(file.name),
				relativePath: file.name,
				lastModified: file.lastModified,
				size: file.size,
				mime: file.type || (isRaw ? inferRawMime(file.name) : 'image/jpeg'),
				hasSidecar: Boolean(sidecarHandle),
				sidecarFileName,
				isRaw,
				rawFormat: isRaw ? getRawFormatBadge(file.name) : undefined,
				file,
				fileHandle: handle,
				sidecarHandle
			}
		})
	)
}

export function scanFileListForShoot(files: FileList): {
	folderName: string
	entries: ScannedShootEntry[]
} {
	const arr = Array.from(files)
	const firstRel = arr[0]?.webkitRelativePath || ''
	const folderName = firstRel.split('/')[0] || 'Shoot Folder'

	const sidecars = new Map<string, File>()
	const photos: File[] = []

	for (const f of arr) {
		const rel = f.webkitRelativePath || f.name
		const depth = rel.split('/').length
		// Keep top-level folder files (webkitRelativePath is "Folder/file.jpg" -> depth 2)
		if (firstRel && depth > 2) continue
		if (isProjectFileName(f.name)) {
			sidecars.set(f.name.toLowerCase(), f)
		} else if (isSupportedShootImage(f.name)) {
			photos.push(f)
		}
	}

	const entries: ScannedShootEntry[] = stackRawJpegEntries(
		photos.map((file) => {
			const sidecarFileName = getSidecarNameForPhoto(file.name)
			const sidecarFile =
				sidecars.get(sidecarFileName.toLowerCase()) ??
				sidecars.get(getLegacySidecarNameForPhoto(file.name).toLowerCase())
			const isRaw = isRawFileName(file.name)
			return {
				id: file.name,
				name: file.name,
				baseName: stripFileExtension(file.name),
				relativePath: file.webkitRelativePath || file.name,
				lastModified: file.lastModified,
				size: file.size,
				mime: file.type || (isRaw ? inferRawMime(file.name) : 'image/jpeg'),
				hasSidecar: Boolean(sidecarFile),
				sidecarFileName,
				isRaw,
				rawFormat: isRaw ? getRawFormatBadge(file.name) : undefined,
				file,
				sidecarFile
			}
		})
	)

	return { folderName, entries }
}

export async function createThumbnailObjectUrl(file: File, maxEdge = 320): Promise<string> {
	if (typeof document === 'undefined' || typeof URL === 'undefined') return ''
	if (typeof createImageBitmap !== 'function') return URL.createObjectURL(file)
	try {
		const bmp = await createImageBitmap(file)
		const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height, 1))
		const w = Math.max(16, Math.round(bmp.width * scale))
		const h = Math.max(16, Math.round(bmp.height * scale))
		const canvas = document.createElement('canvas')
		canvas.width = w
		canvas.height = h
		const ctx = canvas.getContext('2d')
		if (!ctx) {
			bmp.close()
			return URL.createObjectURL(file)
		}
		ctx.drawImage(bmp, 0, 0, w, h)
		bmp.close()
		const blob = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, 'image/jpeg', 0.82)
		)
		return blob ? URL.createObjectURL(blob) : URL.createObjectURL(file)
	} catch {
		return URL.createObjectURL(file)
	}
}

export async function loadSidecarBytes(item: ShootItem): Promise<Uint8Array | null> {
	try {
		if (item.sidecarHandle) {
			const f = await item.sidecarHandle.getFile()
			return new Uint8Array(await f.arrayBuffer())
		}
		if (item.sidecarFile) {
			return new Uint8Array(await item.sidecarFile.arrayBuffer())
		}
	} catch {
		return null
	}
	return null
}

export async function saveSidecarToDirectory(
	dirHandle: ShootDirectoryHandleLike,
	photoName: string,
	bytes: Uint8Array
): Promise<{ ok: boolean; fileName: string; handle?: ShootFileHandleLike; error?: string }> {
	const fileName = getSidecarNameForPhoto(photoName)
	try {
		if (typeof dirHandle.queryPermission === 'function') {
			const perm = await dirHandle.queryPermission({ mode: 'readwrite' })
			if (perm !== 'granted' && typeof dirHandle.requestPermission === 'function') {
				const requested = await dirHandle.requestPermission({ mode: 'readwrite' })
				if (requested !== 'granted') {
					return { ok: false, fileName, error: 'Folder write permission denied' }
				}
			}
		}
		const fileHandle = await dirHandle.getFileHandle(fileName, { create: true })
		if (typeof fileHandle.createWritable !== 'function') {
			return { ok: false, fileName, error: 'Writable stream unsupported' }
		}
		const writable = await fileHandle.createWritable()
		const copy = new Uint8Array(bytes.byteLength)
		copy.set(bytes)
		await writable.write(copy)
		await writable.close()
		return { ok: true, fileName, handle: fileHandle }
	} catch (err) {
		return {
			ok: false,
			fileName,
			error: err instanceof Error ? err.message : 'Failed to save sidecar'
		}
	}
}

const META_PREFIX = 'imagelab.shoot.meta.v1:'

export function loadSessionMetaMap(
	folderName: string
): Record<string, { rating: ShootRating; flag: ShootFlag }> {
	if (typeof window === 'undefined') return {}
	try {
		const raw = window.localStorage.getItem(`${META_PREFIX}${folderName}`)
		if (!raw) return {}
		return JSON.parse(raw) as Record<string, { rating: ShootRating; flag: ShootFlag }>
	} catch {
		return {}
	}
}

export function saveSessionMetaMap(folderName: string, items: ShootItem[]): void {
	if (typeof window === 'undefined') return
	try {
		const map: Record<string, { rating: ShootRating; flag: ShootFlag }> = {}
		for (const item of items) {
			if (item.rating > 0 || item.flag !== 'none') {
				map[item.id] = { rating: item.rating, flag: item.flag }
			}
		}
		window.localStorage.setItem(`${META_PREFIX}${folderName}`, JSON.stringify(map))
	} catch {
		// Ignore localStorage quota/privacy errors
	}
}
