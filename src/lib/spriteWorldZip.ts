// Cloverpatch Complete Pack ZIP Exporter
// --------------------------------------
// Description: Packages generated (and optional template-fallback) Cloverpatch
// PNGs at exact runtime paths (`tiles/meadow.png`, `player/*.png`, `npcs/*.png`,
// `animals/*.png`, `structures/*.png`, `props/*.png`, `farm/crops.png`, etc.)
// alongside Cloverpatch's `pack.json` manifest with grass theme & metadata.

import { strToU8, zipSync } from 'fflate'
import type { WorldAssetSlotState } from './spriteCatalog'
import { TOTAL_WORLD_PNG_COUNT, WORLD_CATALOG } from './spriteCatalog'
import type { GrassThemeMeta } from './spriteWorldPipeline'
import type { StyleBible } from './types'

export interface CloverpatchPackManifest {
	version: 1
	name: string
	worldLore: string
	generatedCount: number
	totalCount: number
	grassHex: string
	grassDarkHex: string
	grassLightHex: string
	borderHex: string
	shadowHex: string
	hasGrassPatch64: boolean
	exportedAt: string
	styleBible: StyleBible | null
	assets: Array<{
		id: string
		label: string
		category: string
		family: string
		status: string
		approved: boolean
		outputs: readonly string[]
		width: number
		height: number
		qaStatus: string | null
	}>
}

export interface BuildCloverpatchZipOptions {
	packName: string
	worldLore: string
	styleBible: StyleBible | null
	grassTheme: GrassThemeMeta | null
	assetStates: Record<string, WorldAssetSlotState>
	outputsByRelPath: Record<string, Uint8Array>
	fallbackByRelPath?: Record<string, Uint8Array>
	includeFallback?: boolean
}

export function dataUrlToBytes(dataUrl: string): Uint8Array | null {
	const comma = dataUrl.indexOf(',')
	if (comma < 0) return null
	const b64 = dataUrl.slice(comma + 1)
	try {
		if (typeof atob === 'function') {
			const bin = atob(b64)
			const bytes = new Uint8Array(bin.length)
			for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
			return bytes
		}
		// Node fallback for unit tests
		const buf = Buffer.from(b64, 'base64')
		return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
	} catch {
		return null
	}
}

export function buildCloverpatchManifest(
	opts: Pick<
		BuildCloverpatchZipOptions,
		'packName' | 'worldLore' | 'styleBible' | 'grassTheme' | 'assetStates' | 'outputsByRelPath'
	>
): CloverpatchPackManifest {
	const generatedCount = Object.keys(opts.outputsByRelPath).length
	const theme = opts.grassTheme
	const grassRamp = opts.styleBible?.paletteRamps.find((r) => r.name === 'grass')
	const grassHex = theme?.grassHex ?? grassRamp?.colors[2] ?? '#75a743'
	const grassDarkHex = theme?.grassDarkHex ?? grassRamp?.colors[1] ?? '#5a8a35'
	const grassLightHex = theme?.grassLightHex ?? grassRamp?.colors[3] ?? '#8ec455'
	const borderHex = theme?.borderHex ?? '#3d6328'
	const shadowHex = theme?.shadowHex ?? '#161c22'

	return {
		version: 1,
		name: opts.packName.trim() || 'Cloverpatch Pack',
		worldLore: opts.worldLore,
		generatedCount,
		totalCount: TOTAL_WORLD_PNG_COUNT,
		grassHex,
		grassDarkHex,
		grassLightHex,
		borderHex,
		shadowHex,
		hasGrassPatch64: Boolean(opts.outputsByRelPath['tiles/meadow.png']),
		exportedAt: new Date().toISOString(),
		styleBible: opts.styleBible,
		assets: WORLD_CATALOG.map((item) => {
			const st = opts.assetStates[item.id]
			return {
				id: item.id,
				label: item.label,
				category: item.category,
				family: item.family,
				status: st?.status ?? 'pending',
				approved: Boolean(st?.approved),
				outputs: item.outputs,
				width: item.width,
				height: item.height,
				qaStatus: st?.qa?.status ?? null
			}
		})
	}
}

export function buildCloverpatchPackZip(opts: BuildCloverpatchZipOptions): {
	zipBytes: Uint8Array
	manifest: CloverpatchPackManifest
	fileCount: number
} {
	const manifest = buildCloverpatchManifest(opts)
	const files: Record<string, Uint8Array> = {
		'pack.json': strToU8(JSON.stringify(manifest, null, '\t'))
	}
	const includeFallback = opts.includeFallback !== false
	let fileCount = 0

	for (const item of WORLD_CATALOG) {
		for (const rel of item.outputs) {
			const genBytes = opts.outputsByRelPath[rel]
			if (genBytes && genBytes.length > 0) {
				files[rel] = genBytes
				fileCount++
			} else if (includeFallback && opts.fallbackByRelPath?.[rel]) {
				files[rel] = opts.fallbackByRelPath[rel]
				fileCount++
			}
		}
	}

	const zipBytes = zipSync(files, { level: 6 })
	return { zipBytes, manifest, fileCount }
}
