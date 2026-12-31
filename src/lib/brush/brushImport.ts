// Unified Brush Pack Importer (.abr & .ilbr / .imagelab-brush)
// -------------------------------------------------------------
// Description: Single shared import path used by BrushesPanel upload/drop,
// StudioRoot global window drop, and AppBar File > Open so Photoshop .abr
// and native .ilbr packs always land in the library, open the Brushes dock,
// and surface the newly imported pack immediately.

import { isBrushBundleFileName } from '../container'
import { parseAbrFile, parseImagelabBrushBundle } from './abrParser'
import { useBrushLibraryStore } from './brushLibraryStore'

export function isAbrFileName(filename: string): boolean {
	return filename.toLowerCase().endsWith('.abr')
}

export function isBrushPackFileName(filename: string): boolean {
	return isAbrFileName(filename) || isBrushBundleFileName(filename)
}

export interface BrushImportSummary {
	totalImported: number
	tipCount: number
	grainCount: number
	packLabels: string[]
	errorMessage?: string
}

/**
 * Parses and imports one or more `.abr` / `.ilbr` / `.imagelab-brush` binary files
 * into `useBrushLibraryStore`, preserving pack labels and returning summary counts.
 */
export async function importBrushEntriesToLibrary(
	entries: ReadonlyArray<{ name: string; bytes: Uint8Array }>,
	onProgress?: (fileName: string) => void
): Promise<BrushImportSummary> {
	let totalImported = 0
	let tipCount = 0
	let grainCount = 0
	const packLabels: string[] = []
	let lastError: string | undefined

	const store = useBrushLibraryStore.getState()

	for (const entry of entries) {
		const lower = entry.name.toLowerCase()
		const packLabel =
			entry.name.replace(/\.(abr|ilbr|imagelab-brush|zip)$/i, '').trim() || 'Imported'
		onProgress?.(entry.name)
		// Yield one frame so progress toast renders before heavy 30MB+ .abr PNG encoding starts
		await new Promise<void>((resolve) => setTimeout(resolve, 16))
		try {
			if (lower.endsWith('.abr')) {
				const parsed = parseAbrFile(entry.bytes, packLabel)
				const count = store.importPresetsAndAssets(parsed.presets, parsed.assets, packLabel)
				totalImported += count
				tipCount += parsed.assets.filter((a) => a.kind === 'tip').length
				grainCount += parsed.assets.filter((a) => a.kind === 'grain').length
				if (count > 0) packLabels.push(packLabel)
				if (parsed.warnings.length > 0 && parsed.presets.length === 0) {
					lastError = parsed.warnings[0]
				}
			} else if (isBrushBundleFileName(lower) || lower.endsWith('.zip')) {
				const parsed = parseImagelabBrushBundle(entry.bytes)
				const normalized = parsed.presets.map((p) => ({
					...p,
					folder: p.folder === 'imported' ? 'imported' : ('imported' as const),
					folderLabel: p.folderLabel || packLabel
				}))
				const count = store.importPresetsAndAssets(normalized, parsed.assets, packLabel)
				totalImported += count
				tipCount += parsed.assets.filter((a) => a.kind === 'tip').length
				grainCount += parsed.assets.filter((a) => a.kind === 'grain').length
				if (count > 0) packLabels.push(packLabel)
				if (parsed.warnings.length > 0 && parsed.presets.length === 0) {
					lastError = parsed.warnings[0]
				}
			}
		} catch (err) {
			lastError = err instanceof Error ? err.message : 'Brush import failed'
		}
	}

	if (packLabels.length > 1) {
		// Multiple packs dropped at once -> show All imported packs cleanly
		useBrushLibraryStore.getState().setLastImportedPack('all')
	}

	return {
		totalImported,
		tipCount,
		grainCount,
		packLabels,
		errorMessage: lastError
	}
}
