// .imagelab v1 ZIP Container
// ----------------------------
// Description: Versioned local-first ZIP archive with SHA-256 part digests and unknown-part preservation.

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
	ContainerFormatError,
	IMAGELAB_SCHEMA_REVISION,
	migrateProjectPayload,
	validateAndNormalizeProjectV1
} from './containerMigrations'
import type { Layer, PerceptionUvTransform, StudioDocument } from './types'

export const IMAGELAB_MIMETYPE = 'application/vnd.imagelab+zip'
export const IMAGELAB_FORMAT_VERSION = 1

interface ManifestV1 {
	formatVersion: number
	minReaderVersion?: number
	schemaRevision?: string
	writer: string
	createdAt: string
	parts: Record<string, string>
}

interface SerializedLayer extends Omit<Layer, 'srcDataUrl' | 'maskDataUrl' | 'perception'> {
	srcRef?: string
	maskRef?: string
	perceptionRefs?: {
		normalRef?: string
		normalTransform?: PerceptionUvTransform
		depthRef?: string
		depthTransform?: PerceptionUvTransform
		segmentationRef?: string
		segmentationTransform?: PerceptionUvTransform
		albedoRef?: string
		albedoTransform?: PerceptionUvTransform
		roughnessRef?: string
		metallicRef?: string
		aoRef?: string
		emissiveRef?: string
	}
}

interface SerializedProjectV1 {
	id: string
	name: string
	formatVersion: 1
	schemaRevision?: string
	width: number
	height: number
	aspectRatio: StudioDocument['aspectRatio']
	backgroundColor: StudioDocument['backgroundColor']
	selectedLayerId: string | null
	layers: SerializedLayer[]
	groups?: StudioDocument['groups']
	guides?: StudioDocument['guides']
	postFx?: StudioDocument['postFx']
	relight: StudioDocument['relight']
	depthFx: StudioDocument['depthFx']
	references: Array<Omit<StudioDocument['references'][number], 'dataUrl'> & { assetRef: string }>
	brandKit: StudioDocument['brandKit']
	conversation: StudioDocument['conversation']
	extensions?: Record<string, unknown>
	modifiedAt: number
}

function base64ToBytes(b64: string): Uint8Array {
	if (typeof Buffer !== 'undefined') {
		return new Uint8Array(Buffer.from(b64, 'base64'))
	}
	const bin = atob(b64)
	const out = new Uint8Array(bin.length)
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
	return out
}

function bytesToBase64(bytes: Uint8Array): string {
	if (typeof Buffer !== 'undefined') {
		return Buffer.from(bytes).toString('base64')
	}
	let bin = ''
	const chunk = 0x8000
	for (let i = 0; i < bytes.length; i += chunk) {
		bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
	}
	return btoa(bin)
}

export function dataUrlToBytes(dataUrl: string): { mime: string; bytes: Uint8Array; ext: string } {
	const m = /^data:([^;,]+)(?:;charset=[^;,]+)?;base64,(.+)$/i.exec(dataUrl)
	if (!m) {
		const raw = strToU8(dataUrl)
		return { mime: 'text/plain', bytes: raw, ext: 'txt' }
	}
	const mime = m[1].toLowerCase()
	const ext = mime.includes('png')
		? 'png'
		: mime.includes('jpeg') || mime.includes('jpg')
			? 'jpg'
			: mime.includes('webp')
				? 'webp'
				: mime.includes('svg')
					? 'svg'
					: 'bin'
	return { mime, bytes: base64ToBytes(m[2]), ext }
}

export function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
	return `data:${mime};base64,${bytesToBase64(bytes)}`
}

function mimeFromPath(path: string): string {
	const lower = path.toLowerCase()
	if (lower.endsWith('.png')) return 'image/png'
	if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
	if (lower.endsWith('.webp')) return 'image/webp'
	if (lower.endsWith('.svg')) return 'image/svg+xml'
	return 'application/octet-stream'
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
	const copy = new Uint8Array(bytes.byteLength)
	copy.set(bytes)
	const digest = await globalThis.crypto.subtle.digest('SHA-256', copy)
	const view = new Uint8Array(digest)
	let hex = ''
	for (let i = 0; i < view.length; i++) {
		hex += view[i].toString(16).padStart(2, '0')
	}
	return hex
}

export async function saveProjectContainer(
	doc: StudioDocument,
	thumbnailPng?: Uint8Array
): Promise<Uint8Array> {
	const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {}
	const partDigests: Record<string, string> = {}

	const addPart = async (path: string, bytes: Uint8Array, storeUncompressed = false) => {
		partDigests[path] = await sha256Hex(bytes)
		files[path] = storeUncompressed ? [bytes, { level: 0 }] : bytes
	}

	// Content-addressed asset deduplication across layers, maps, and references
	const addContentAsset = async (folder: 'assets' | 'masks', dataUrl: string): Promise<string> => {
		const parsed = dataUrlToBytes(dataUrl)
		const digest = await sha256Hex(parsed.bytes)
		const ref = `${folder}/sha256-${digest.slice(0, 16)}.${parsed.ext}`
		if (!partDigests[ref]) {
			partDigests[ref] = digest
			files[ref] = parsed.bytes
		}
		return ref
	}

	// Preserve any unknown entries from an opened container first
	if (doc.containerExtras) {
		for (const [extraPath, extraBytes] of Object.entries(doc.containerExtras)) {
			files[extraPath] = extraBytes
		}
	}

	await addPart('mimetype', strToU8(IMAGELAB_MIMETYPE), true)

	const serializedLayers: SerializedLayer[] = []
	for (const layer of doc.layers) {
		const { srcDataUrl, maskDataUrl, perception, ...rest } = layer
		const ser: SerializedLayer = { ...rest }

		if (srcDataUrl) {
			ser.srcRef = await addContentAsset('assets', srcDataUrl)
		}
		if (maskDataUrl) {
			ser.maskRef = await addContentAsset('masks', maskDataUrl)
		}
		const pRefs: NonNullable<SerializedLayer['perceptionRefs']> = {}
		if (perception.normalDataUrl) {
			pRefs.normalRef = await addContentAsset('assets', perception.normalDataUrl)
			if (perception.normalTransform) pRefs.normalTransform = perception.normalTransform
		}
		if (perception.depthDataUrl) {
			pRefs.depthRef = await addContentAsset('assets', perception.depthDataUrl)
			if (perception.depthTransform) pRefs.depthTransform = perception.depthTransform
		}
		if (perception.segmentationDataUrl) {
			pRefs.segmentationRef = await addContentAsset('assets', perception.segmentationDataUrl)
			if (perception.segmentationTransform) {
				pRefs.segmentationTransform = perception.segmentationTransform
			}
		}
		if (perception.albedoDataUrl) {
			pRefs.albedoRef = await addContentAsset('assets', perception.albedoDataUrl)
		}
		if (perception.albedoTransform) {
			pRefs.albedoTransform = perception.albedoTransform
		}
		if (perception.roughnessDataUrl) {
			pRefs.roughnessRef = await addContentAsset('assets', perception.roughnessDataUrl)
		}
		if (perception.metallicDataUrl) {
			pRefs.metallicRef = await addContentAsset('assets', perception.metallicDataUrl)
		}
		if (perception.aoDataUrl) {
			pRefs.aoRef = await addContentAsset('assets', perception.aoDataUrl)
		}
		if (perception.emissiveDataUrl) {
			pRefs.emissiveRef = await addContentAsset('assets', perception.emissiveDataUrl)
		}
		if (Object.keys(pRefs).length > 0) ser.perceptionRefs = pRefs
		serializedLayers.push(ser)
	}

	const serializedRefs: SerializedProjectV1['references'] = []
	for (const refSlot of doc.references) {
		const assetRef = await addContentAsset('assets', refSlot.dataUrl)
		const { dataUrl: _omit, ...restRef } = refSlot
		serializedRefs.push({ ...restRef, assetRef })
	}

	const projectObj: SerializedProjectV1 = {
		id: doc.id,
		name: doc.name,
		formatVersion: 1,
		schemaRevision: IMAGELAB_SCHEMA_REVISION,
		width: doc.width,
		height: doc.height,
		aspectRatio: doc.aspectRatio,
		backgroundColor: doc.backgroundColor,
		selectedLayerId: doc.selectedLayerId,
		layers: serializedLayers,
		...(doc.groups && doc.groups.length > 0 ? { groups: doc.groups } : {}),
		...(doc.guides && doc.guides.length > 0 ? { guides: doc.guides } : {}),
		...(doc.postFx ? { postFx: doc.postFx } : {}),
		relight: doc.relight,
		depthFx: doc.depthFx,
		references: serializedRefs,
		brandKit: doc.brandKit,
		conversation: doc.conversation,
		...(doc.extensions ? { extensions: doc.extensions } : {}),
		modifiedAt: doc.modifiedAt
	}

	await addPart('project.json', strToU8(JSON.stringify(projectObj, null, '\t')))

	if (thumbnailPng && thumbnailPng.byteLength > 0) {
		await addPart('thumbnails/preview.png', thumbnailPng)
	}

	const manifest: ManifestV1 = {
		formatVersion: IMAGELAB_FORMAT_VERSION,
		minReaderVersion: 1,
		schemaRevision: IMAGELAB_SCHEMA_REVISION,
		writer: 'imagelab/0.1.0',
		createdAt: new Date().toISOString(),
		parts: partDigests
	}
	files['manifest.json'] = strToU8(JSON.stringify(manifest, null, '\t'))

	return zipSync(files, { level: 6 })
}

export async function loadProjectContainer(zipBytes: Uint8Array): Promise<StudioDocument> {
	let entries: Record<string, Uint8Array>
	try {
		entries = unzipSync(zipBytes)
	} catch {
		throw new ContainerFormatError('invalid_archive', 'File is not a valid .imagelab ZIP archive')
	}
	const manifestRaw = entries['manifest.json']
	const projectRaw = entries['project.json']
	if (!manifestRaw || !projectRaw) {
		throw new ContainerFormatError(
			'invalid_archive',
			'Invalid .imagelab archive: missing manifest.json or project.json'
		)
	}

	const manifest = JSON.parse(strFromU8(manifestRaw)) as ManifestV1
	const minReader = manifest.minReaderVersion ?? manifest.formatVersion
	if (
		typeof manifest.formatVersion !== 'number' ||
		manifest.formatVersion > IMAGELAB_FORMAT_VERSION ||
		typeof minReader !== 'number' ||
		minReader > IMAGELAB_FORMAT_VERSION
	) {
		throw new ContainerFormatError(
			'unsupported_version',
			`Unsupported .imagelab format version (${String(manifest.formatVersion)}); please update ImageLab`
		)
	}

	// Verify SHA-256 digests for every tracked part
	const knownPaths = new Set<string>(['manifest.json'])
	for (const [partPath, expectedHash] of Object.entries(manifest.parts)) {
		knownPaths.add(partPath)
		const partBytes = entries[partPath]
		if (!partBytes) {
			throw new ContainerFormatError(
				'integrity_failed',
				`Corrupted .imagelab archive: missing part "${partPath}"`
			)
		}
		const actualHash = await sha256Hex(partBytes)
		if (actualHash !== expectedHash) {
			throw new ContainerFormatError(
				'integrity_failed',
				`Integrity check failed (SHA-256 mismatch) for "${partPath}"`
			)
		}
	}

	const rawProject = JSON.parse(strFromU8(projectRaw)) as Record<string, unknown>
	const migrated = migrateProjectPayload(rawProject, IMAGELAB_FORMAT_VERSION)
	const project = validateAndNormalizeProjectV1(migrated) as unknown as SerializedProjectV1

	const readRefDataUrl = (refPath?: string): string | undefined => {
		if (!refPath) return undefined
		const bytes = entries[refPath]
		if (!bytes) {
			throw new ContainerFormatError('invalid_schema', `Missing referenced asset "${refPath}"`)
		}
		return bytesToDataUrl(bytes, mimeFromPath(refPath))
	}

	const layers: Layer[] = project.layers.map((ser) => {
		const { srcRef, maskRef, perceptionRefs, ...rest } = ser
		return {
			...rest,
			srcDataUrl: readRefDataUrl(srcRef),
			maskDataUrl: readRefDataUrl(maskRef),
			perception: {
				normalDataUrl: readRefDataUrl(perceptionRefs?.normalRef),
				normalTransform: perceptionRefs?.normalTransform,
				depthDataUrl: readRefDataUrl(perceptionRefs?.depthRef),
				depthTransform: perceptionRefs?.depthTransform,
				segmentationDataUrl: readRefDataUrl(perceptionRefs?.segmentationRef),
				segmentationTransform: perceptionRefs?.segmentationTransform,
				albedoDataUrl: readRefDataUrl(perceptionRefs?.albedoRef),
				albedoTransform: perceptionRefs?.albedoTransform,
				roughnessDataUrl: readRefDataUrl(perceptionRefs?.roughnessRef),
				metallicDataUrl: readRefDataUrl(perceptionRefs?.metallicRef),
				aoDataUrl: readRefDataUrl(perceptionRefs?.aoRef),
				emissiveDataUrl: readRefDataUrl(perceptionRefs?.emissiveRef)
			}
		}
	})

	const references = (project.references ?? []).map((r) => {
		const { assetRef, ...rest } = r
		const dataUrl = readRefDataUrl(assetRef) ?? ''
		return { ...rest, dataUrl }
	})

	const containerExtras: Record<string, Uint8Array> = {}
	for (const [path, bytes] of Object.entries(entries)) {
		if (!knownPaths.has(path)) {
			containerExtras[path] = bytes
		}
	}

	const snapshot = {
		width: project.width,
		height: project.height,
		aspectRatio: project.aspectRatio,
		backgroundColor: project.backgroundColor,
		layers: structuredClone(layers),
		selectedLayerId: project.selectedLayerId,
		relight: structuredClone(project.relight),
		depthFx: structuredClone(project.depthFx)
	}

	const loadedModifiedAt = project.modifiedAt || Date.now()
	return {
		id: project.id,
		name: project.name,
		formatVersion: 1,
		schemaRevision: project.schemaRevision ?? IMAGELAB_SCHEMA_REVISION,
		width: project.width,
		height: project.height,
		aspectRatio: project.aspectRatio,
		backgroundColor: project.backgroundColor,
		layers,
		...(project.groups ? { groups: project.groups } : {}),
		...(project.guides ? { guides: project.guides } : {}),
		...(project.postFx ? { postFx: project.postFx } : {}),
		selectedLayerId: project.selectedLayerId,
		relight: project.relight,
		depthFx: project.depthFx,
		references,
		brandKit: project.brandKit ?? { swatches: [], fonts: [] },
		conversation: project.conversation ?? [],
		extensions: project.extensions,
		history: [
			{
				id: 'op-open',
				label: 'Opened .imagelab',
				kind: 'import',
				timestamp: new Date().toISOString(),
				snapshot
			}
		],
		historyIndex: 0,
		containerExtras: Object.keys(containerExtras).length > 0 ? containerExtras : undefined,
		modifiedAt: loadedModifiedAt,
		lastSavedAt: loadedModifiedAt
	}
}
