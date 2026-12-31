// .ilb v1 ZIP Container (formerly .imagelab)
// ------------------------------------------
// Description: Versioned local-first ZIP archive with SHA-256 part digests and unknown-part preservation.

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
	ContainerFormatError,
	IMAGELAB_SCHEMA_REVISION,
	migrateProjectPayload,
	validateAndNormalizeProjectV1
} from './containerMigrations'
import { normalizeLayerEffects } from './layerFx/fxSchema'
import { flattenSmartEditStackForPersistence } from './smartContainer'
import type {
	DocumentSnapshot,
	Layer,
	PerceptionUvTransform,
	ProceduralTimelineState,
	SmartContainerSource,
	StudioDocument
} from './types'

export const IMAGELAB_MIMETYPE = 'application/vnd.imagelab+zip'
export const IMAGELAB_FORMAT_VERSION = 1
export const PROJECT_FILE_EXT = 'ilb'
export const PROJECT_FILE_EXTENSIONS = ['ilb', 'imagelab'] as const
export const PROJECT_FILE_ACCEPT = '.ilb,.imagelab'
export const BRUSH_FILE_EXT = 'ilbr'
export const BRUSH_FILE_ACCEPT = '.abr,.ilbr,.imagelab-brush,.zip'

export function isProjectFileName(filename: string): boolean {
	const lower = filename.trim().toLowerCase()
	return lower.endsWith('.ilb') || lower.endsWith('.imagelab')
}

export function isBrushBundleFileName(filename: string): boolean {
	const lower = filename.trim().toLowerCase()
	return lower.endsWith('.ilbr') || lower.endsWith('.imagelab-brush')
}

export function defaultProjectFileName(docName: string): string {
	const slug = docName.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'project'
	return `${slug}.${PROJECT_FILE_EXT}`
}
const INLINE_ASSET_REF_PREFIX = '__imagelab_asset__:'

async function extractDataUrlsDeep(
	value: unknown,
	addAsset: (dataUrl: string) => Promise<string>
): Promise<unknown> {
	if (typeof value === 'string') {
		if (value.startsWith('data:')) {
			const ref = await addAsset(value)
			return `${INLINE_ASSET_REF_PREFIX}${ref}`
		}
		return value
	}
	if (Array.isArray(value)) {
		const out: unknown[] = []
		for (const item of value) out.push(await extractDataUrlsDeep(item, addAsset))
		return out
	}
	if (value && typeof value === 'object') {
		const out: Record<string, unknown> = {}
		for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
			if (v !== undefined) out[k] = await extractDataUrlsDeep(v, addAsset)
		}
		return out
	}
	return value
}

function hydrateDataUrlsDeep(
	value: unknown,
	readRef: (refPath?: string) => string | undefined
): unknown {
	if (typeof value === 'string') {
		if (value.startsWith(INLINE_ASSET_REF_PREFIX)) {
			return readRef(value.slice(INLINE_ASSET_REF_PREFIX.length)) ?? ''
		}
		return value
	}
	if (Array.isArray(value)) {
		return value.map((item) => hydrateDataUrlsDeep(item, readRef))
	}
	if (value && typeof value === 'object') {
		const out: Record<string, unknown> = {}
		for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
			out[k] = hydrateDataUrlsDeep(v, readRef)
		}
		return out
	}
	return value
}

interface ManifestV1 {
	formatVersion: number
	minReaderVersion?: number
	schemaRevision?: string
	writer: string
	createdAt: string
	parts: Record<string, string>
}

interface SerializedLayer extends Omit<
	Layer,
	'srcDataUrl' | 'maskDataUrl' | 'impastoHeightDataUrl' | 'perception'
> {
	srcRef?: string
	maskRef?: string
	impastoHeightRef?: string
	patternTileRef?: string
	shapePatternTileRef?: string
	pixelRawRef?: string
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
	dpi?: number
	aspectRatio: StudioDocument['aspectRatio']
	backgroundColor: StudioDocument['backgroundColor']
	selectedLayerId: string | null
	layers: SerializedLayer[]
	groups?: StudioDocument['groups']
	smartSources?: Record<string, SmartContainerSource>
	guides?: StudioDocument['guides']
	postFx?: StudioDocument['postFx']
	globalLight?: StudioDocument['globalLight']
	domainProfile?: StudioDocument['domainProfile']
	styleBible?: StudioDocument['styleBible']
	pixelArtMode?: StudioDocument['pixelArtMode']
	relight: StudioDocument['relight']
	depthFx: StudioDocument['depthFx']
	references: Array<Omit<StudioDocument['references'][number], 'dataUrl'> & { assetRef: string }>
	brandKit: StudioDocument['brandKit']
	graphicStyles?: StudioDocument['graphicStyles']
	vectorSymbols?: StudioDocument['vectorSymbols']
	artboards?: StudioDocument['artboards']
	activeArtboardId?: StudioDocument['activeArtboardId']
	printSettings?: StudioDocument['printSettings']
	masterPages?: StudioDocument['masterPages']
	stories?: StudioDocument['stories']
	paragraphStyles?: StudioDocument['paragraphStyles']
	characterStyles?: StudioDocument['characterStyles']
	dataMerge?: StudioDocument['dataMerge']
	paperSubstrate?: StudioDocument['paperSubstrate']
	perspectiveGrid?: StudioDocument['perspectiveGrid']
	conversation: StudioDocument['conversation']
	timeline?: ProceduralTimelineState
	snapshots?: DocumentSnapshot[]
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
	if (/^data:image\/svg\+xml(?:;charset=[^;,]+)?,/i.test(dataUrl) && !/;base64,/i.test(dataUrl)) {
		const idx = dataUrl.indexOf(',')
		const decoded = decodeURIComponent(dataUrl.slice(idx + 1))
		return { mime: 'image/svg+xml', bytes: strToU8(decoded), ext: 'svg' }
	}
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

const SHA256_K = new Uint32Array([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
	0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
	0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
	0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
	0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
	0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
	0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
])

/** Pure FIPS-180-4 SHA-256 fallback for non-secure plain http:// LAN contexts where crypto.subtle is unavailable. */
export function sha256HexSync(bytes: Uint8Array): string {
	const len = bytes.length
	const bitLenHi = Math.floor((len * 8) / 0x100000000)
	const bitLenLo = (len * 8) >>> 0
	const paddedLen = Math.ceil((len + 9) / 64) * 64
	const padded = new Uint8Array(paddedLen)
	padded.set(bytes)
	padded[len] = 0x80
	const dv = new DataView(padded.buffer)
	dv.setUint32(paddedLen - 8, bitLenHi, false)
	dv.setUint32(paddedLen - 4, bitLenLo, false)

	let h0 = 0x6a09e667
	let h1 = 0xbb67ae85
	let h2 = 0x3c6ef372
	let h3 = 0xa54ff53a
	let h4 = 0x510e527f
	let h5 = 0x9b05688c
	let h6 = 0x1f83d9ab
	let h7 = 0x5be0cd19
	const w = new Uint32Array(64)

	for (let off = 0; off < paddedLen; off += 64) {
		for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false)
		for (let i = 16; i < 64; i++) {
			const x0 = w[i - 15]!
			const x1 = w[i - 2]!
			const s0 = ((x0 >>> 7) | (x0 << 25)) ^ ((x0 >>> 18) | (x0 << 14)) ^ (x0 >>> 3)
			const s1 = ((x1 >>> 17) | (x1 << 15)) ^ ((x1 >>> 19) | (x1 << 13)) ^ (x1 >>> 10)
			w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0
		}
		let a = h0
		let b = h1
		let c = h2
		let d = h3
		let e = h4
		let f = h5
		let g = h6
		let h = h7
		for (let i = 0; i < 64; i++) {
			const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
			const ch = (e & f) ^ (~e & g)
			const t1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0
			const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
			const maj = (a & b) ^ (a & c) ^ (b & c)
			const t2 = (S0 + maj) >>> 0
			h = g
			g = f
			f = e
			e = (d + t1) >>> 0
			d = c
			c = b
			b = a
			a = (t1 + t2) >>> 0
		}
		h0 = (h0 + a) >>> 0
		h1 = (h1 + b) >>> 0
		h2 = (h2 + c) >>> 0
		h3 = (h3 + d) >>> 0
		h4 = (h4 + e) >>> 0
		h5 = (h5 + f) >>> 0
		h6 = (h6 + g) >>> 0
		h7 = (h7 + h) >>> 0
	}

	return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, '0')).join('')
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
	if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle?.digest) {
		const copy = new Uint8Array(bytes.byteLength)
		copy.set(bytes)
		const digest = await globalThis.crypto.subtle.digest('SHA-256', copy)
		const view = new Uint8Array(digest)
		let hex = ''
		for (let i = 0; i < view.length; i++) {
			hex += view[i]!.toString(16).padStart(2, '0')
		}
		return hex
	}
	return sha256HexSync(bytes)
}

export async function saveProjectContainer(
	rawDoc: StudioDocument,
	thumbnailPng?: Uint8Array
): Promise<Uint8Array> {
	const doc = flattenSmartEditStackForPersistence(rawDoc)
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
		const { srcDataUrl, maskDataUrl, impastoHeightDataUrl, perception, ...rest } = layer
		const ser: SerializedLayer = { ...rest }

		if (srcDataUrl) {
			ser.srcRef = await addContentAsset('assets', srcDataUrl)
		}
		if (maskDataUrl) {
			ser.maskRef = await addContentAsset('masks', maskDataUrl)
		}
		if (impastoHeightDataUrl) {
			ser.impastoHeightRef = await addContentAsset('assets', impastoHeightDataUrl)
		}
		if (ser.patternSpec?.tileDataUrl) {
			ser.patternTileRef = await addContentAsset('assets', ser.patternSpec.tileDataUrl)
			const { tileDataUrl: _omitPatTile, ...patRest } = ser.patternSpec
			ser.patternSpec = patRest
		}
		if (ser.shapeSpec?.patternFill?.tileDataUrl) {
			ser.shapePatternTileRef = await addContentAsset(
				'assets',
				ser.shapeSpec.patternFill.tileDataUrl
			)
			ser.shapeSpec = {
				...ser.shapeSpec,
				patternFill: { ...ser.shapeSpec.patternFill, tileDataUrl: '' }
			}
		}
		if (ser.pixelSpec?.rawSrcDataUrl) {
			ser.pixelRawRef = await addContentAsset('assets', ser.pixelSpec.rawSrcDataUrl)
			ser.pixelSpec = {
				...ser.pixelSpec,
				rawSrcDataUrl: ''
			}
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

	const serializedTimeline = doc.timeline
		? ((await extractDataUrlsDeep(
				{ ...doc.timeline, editingFeatureId: null, ephemeralRollback: false },
				(dataUrl) => addContentAsset('assets', dataUrl)
			)) as ProceduralTimelineState)
		: undefined

	const serializedSmartSources =
		doc.smartSources && Object.keys(doc.smartSources).length > 0
			? ((await extractDataUrlsDeep(doc.smartSources, (dataUrl) =>
					addContentAsset('assets', dataUrl)
				)) as Record<string, SmartContainerSource>)
			: undefined

	const serializedSnapshots =
		doc.snapshots && doc.snapshots.length > 0
			? ((await extractDataUrlsDeep(doc.snapshots, (dataUrl) =>
					addContentAsset('assets', dataUrl)
				)) as DocumentSnapshot[])
			: undefined

	const serializedMasterPages =
		doc.masterPages && doc.masterPages.length > 0
			? ((await extractDataUrlsDeep(doc.masterPages, (dataUrl) =>
					addContentAsset('assets', dataUrl)
				)) as NonNullable<StudioDocument['masterPages']>)
			: undefined

	const serializedDataMerge = doc.dataMerge
		? ((await extractDataUrlsDeep(doc.dataMerge, (dataUrl) =>
				addContentAsset('assets', dataUrl)
			)) as NonNullable<StudioDocument['dataMerge']>)
		: undefined

	const projectObj: SerializedProjectV1 = {
		id: doc.id,
		name: doc.name,
		formatVersion: 1,
		schemaRevision: IMAGELAB_SCHEMA_REVISION,
		width: doc.width,
		height: doc.height,
		...(typeof doc.dpi === 'number' ? { dpi: doc.dpi } : {}),
		aspectRatio: doc.aspectRatio,
		backgroundColor: doc.backgroundColor,
		selectedLayerId: doc.selectedLayerId,
		layers: serializedLayers,
		...(doc.groups && doc.groups.length > 0 ? { groups: doc.groups } : {}),
		...(serializedSmartSources ? { smartSources: serializedSmartSources } : {}),
		...(doc.guides && doc.guides.length > 0 ? { guides: doc.guides } : {}),
		...(doc.postFx ? { postFx: doc.postFx } : {}),
		...(doc.globalLight ? { globalLight: doc.globalLight } : {}),
		...(doc.domainProfile ? { domainProfile: doc.domainProfile } : {}),
		...(doc.styleBible ? { styleBible: doc.styleBible } : {}),
		...(typeof doc.pixelArtMode === 'boolean' ? { pixelArtMode: doc.pixelArtMode } : {}),
		relight: doc.relight,
		depthFx: doc.depthFx,
		references: serializedRefs,
		brandKit: doc.brandKit,
		...(doc.graphicStyles && doc.graphicStyles.length > 0
			? { graphicStyles: doc.graphicStyles }
			: {}),
		...(doc.vectorSymbols && doc.vectorSymbols.length > 0
			? { vectorSymbols: doc.vectorSymbols }
			: {}),
		...(doc.artboards && doc.artboards.length > 0 ? { artboards: doc.artboards } : {}),
		...(doc.activeArtboardId ? { activeArtboardId: doc.activeArtboardId } : {}),
		...(doc.printSettings ? { printSettings: doc.printSettings } : {}),
		...(serializedMasterPages ? { masterPages: serializedMasterPages } : {}),
		...(doc.stories && doc.stories.length > 0 ? { stories: doc.stories } : {}),
		...(doc.paragraphStyles && doc.paragraphStyles.length > 0
			? { paragraphStyles: doc.paragraphStyles }
			: {}),
		...(doc.characterStyles && doc.characterStyles.length > 0
			? { characterStyles: doc.characterStyles }
			: {}),
		...(serializedDataMerge ? { dataMerge: serializedDataMerge } : {}),
		...(doc.paperSubstrate ? { paperSubstrate: doc.paperSubstrate } : {}),
		...(doc.perspectiveGrid ? { perspectiveGrid: doc.perspectiveGrid } : {}),
		conversation: doc.conversation,
		...(serializedTimeline ? { timeline: serializedTimeline } : {}),
		...(serializedSnapshots ? { snapshots: serializedSnapshots } : {}),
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
		throw new ContainerFormatError('invalid_archive', 'File is not a valid .ilb ZIP archive')
	}
	const manifestRaw = entries['manifest.json']
	const projectRaw = entries['project.json']
	if (!manifestRaw || !projectRaw) {
		throw new ContainerFormatError(
			'invalid_archive',
			'Invalid .ilb archive: missing manifest.json or project.json'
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
			`Unsupported .ilb format version (${String(manifest.formatVersion)}); please update ImageLab`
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
				`Corrupted .ilb archive: missing part "${partPath}"`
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
		const {
			srcRef,
			maskRef,
			impastoHeightRef,
			patternTileRef,
			shapePatternTileRef,
			pixelRawRef,
			perceptionRefs,
			...rest
		} = ser
		const patTileUrl = readRefDataUrl(patternTileRef)
		const shapePatTileUrl = readRefDataUrl(shapePatternTileRef)
		const pixelRawUrl = readRefDataUrl(pixelRawRef)
		const patternSpec =
			rest.patternSpec && patTileUrl
				? { ...rest.patternSpec, tileDataUrl: patTileUrl }
				: rest.patternSpec
		const shapeSpec =
			rest.shapeSpec && rest.shapeSpec.patternFill && shapePatTileUrl
				? {
						...rest.shapeSpec,
						patternFill: { ...rest.shapeSpec.patternFill, tileDataUrl: shapePatTileUrl }
					}
				: rest.shapeSpec
		const pixelSpec =
			rest.pixelSpec && pixelRawUrl
				? { ...rest.pixelSpec, rawSrcDataUrl: pixelRawUrl }
				: rest.pixelSpec
		const normalizedEffects =
			rest.effects && !Array.isArray(rest.effects.items)
				? normalizeLayerEffects(rest.effects)
				: rest.effects
		return {
			...rest,
			...(normalizedEffects ? { effects: normalizedEffects } : {}),
			...(patternSpec ? { patternSpec } : {}),
			...(shapeSpec ? { shapeSpec } : {}),
			...(pixelSpec ? { pixelSpec } : {}),
			srcDataUrl: readRefDataUrl(srcRef),
			maskDataUrl: readRefDataUrl(maskRef),
			impastoHeightDataUrl: readRefDataUrl(impastoHeightRef),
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

	const hydratedSmartSources = project.smartSources
		? (hydrateDataUrlsDeep(project.smartSources, readRefDataUrl) as Record<
				string,
				SmartContainerSource
			>)
		: undefined
	const hydratedTimeline = project.timeline
		? (hydrateDataUrlsDeep(project.timeline, readRefDataUrl) as ProceduralTimelineState)
		: undefined
	const hydratedSnapshots = project.snapshots
		? (hydrateDataUrlsDeep(project.snapshots, readRefDataUrl) as DocumentSnapshot[])
		: undefined
	const hydratedMasterPages = project.masterPages
		? (hydrateDataUrlsDeep(project.masterPages, readRefDataUrl) as NonNullable<
				StudioDocument['masterPages']
			>)
		: undefined
	const hydratedDataMerge = project.dataMerge
		? (hydrateDataUrlsDeep(project.dataMerge, readRefDataUrl) as NonNullable<
				StudioDocument['dataMerge']
			>)
		: undefined

	const containerExtras: Record<string, Uint8Array> = {}
	for (const [path, bytes] of Object.entries(entries)) {
		if (!knownPaths.has(path)) {
			containerExtras[path] = bytes
		}
	}

	const snapshot = {
		width: project.width,
		height: project.height,
		...(typeof project.dpi === 'number' ? { dpi: project.dpi } : {}),
		aspectRatio: project.aspectRatio,
		backgroundColor: project.backgroundColor,
		layers: structuredClone(layers),
		...(hydratedSmartSources ? { smartSources: structuredClone(hydratedSmartSources) } : {}),
		...(project.artboards ? { artboards: structuredClone(project.artboards) } : {}),
		...(project.printSettings ? { printSettings: structuredClone(project.printSettings) } : {}),
		...(hydratedMasterPages ? { masterPages: structuredClone(hydratedMasterPages) } : {}),
		...(project.stories ? { stories: structuredClone(project.stories) } : {}),
		...(project.paragraphStyles
			? { paragraphStyles: structuredClone(project.paragraphStyles) }
			: {}),
		...(project.characterStyles
			? { characterStyles: structuredClone(project.characterStyles) }
			: {}),
		...(hydratedDataMerge ? { dataMerge: structuredClone(hydratedDataMerge) } : {}),
		selectedLayerId: project.selectedLayerId,
		relight: structuredClone(project.relight),
		depthFx: structuredClone(project.depthFx),
		...(hydratedTimeline ? { timeline: hydratedTimeline } : {})
	}

	const loadedModifiedAt = project.modifiedAt || Date.now()
	return {
		id: project.id,
		name: project.name,
		formatVersion: 1,
		schemaRevision: project.schemaRevision ?? IMAGELAB_SCHEMA_REVISION,
		width: project.width,
		height: project.height,
		...(typeof project.dpi === 'number' ? { dpi: project.dpi } : {}),
		aspectRatio: project.aspectRatio,
		backgroundColor: project.backgroundColor,
		layers,
		...(project.groups ? { groups: project.groups } : {}),
		...(hydratedSmartSources ? { smartSources: hydratedSmartSources } : {}),
		...(project.guides ? { guides: project.guides } : {}),
		...(project.postFx ? { postFx: project.postFx } : {}),
		...(project.globalLight ? { globalLight: project.globalLight } : {}),
		...(project.domainProfile ? { domainProfile: project.domainProfile } : {}),
		...(project.styleBible ? { styleBible: project.styleBible } : {}),
		...(typeof project.pixelArtMode === 'boolean' ? { pixelArtMode: project.pixelArtMode } : {}),
		selectedLayerId: project.selectedLayerId,
		relight: project.relight,
		depthFx: project.depthFx,
		references,
		brandKit: project.brandKit ?? { swatches: [], fonts: [] },
		...(project.graphicStyles ? { graphicStyles: project.graphicStyles } : {}),
		...(project.vectorSymbols ? { vectorSymbols: project.vectorSymbols } : {}),
		...(project.artboards ? { artboards: project.artboards } : {}),
		...(project.activeArtboardId ? { activeArtboardId: project.activeArtboardId } : {}),
		...(project.printSettings ? { printSettings: project.printSettings } : {}),
		...(hydratedMasterPages ? { masterPages: hydratedMasterPages } : {}),
		...(project.stories ? { stories: project.stories } : {}),
		...(project.paragraphStyles ? { paragraphStyles: project.paragraphStyles } : {}),
		...(project.characterStyles ? { characterStyles: project.characterStyles } : {}),
		...(hydratedDataMerge ? { dataMerge: hydratedDataMerge } : {}),
		...(project.paperSubstrate ? { paperSubstrate: project.paperSubstrate } : {}),
		...(project.perspectiveGrid ? { perspectiveGrid: project.perspectiveGrid } : {}),
		conversation: project.conversation ?? [],
		...(hydratedTimeline ? { timeline: hydratedTimeline } : {}),
		...(hydratedSnapshots ? { snapshots: hydratedSnapshots } : {}),
		extensions: project.extensions,
		history: [
			{
				id: 'op-open',
				label: 'Opened .ilb',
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
