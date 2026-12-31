// Pure Multi-Page Export Scope, Per-Page Document Isolation & Delivery Helpers
// ----------------------------------------------------------------------------
// Zero-DOM math & document builders powering recursive multi-page export across
// PNG, WebP, JPEG, AVIF, 16-bit PNG/TIFF, SVG, and PSD with full Master Page inheritance.

import { getEffectiveArtboards, sanitizeArtboardFileSlug } from './artboards'
import { resolvePageMasterLayers } from './editorial'
import { parsePdfPageRange } from './pdfImportMath'
import {
	isTauriRuntime,
	joinNativePath,
	pickExportFolderNative,
	writeNativeFileBinary
} from './platform'
import type { ArtboardSpec, StudioDocument } from './types'

export type ExportPageScope = 'current' | 'all' | 'range'
export type MultiPageDeliveryMode = 'zip' | 'folder'

export interface ResolvedExportPageEntry {
	/** 1-based page number in document order. */
	pageNumber: number
	/** 0-based index into `getEffectiveArtboards(doc)`. */
	pageIndex: number
	artboard: ArtboardSpec
	/** Clean zero-padded base filename without extension (e.g. `01-cover`). */
	fileSlug: string
}

/**
 * Resolves which pages of a document should be exported based on `Current`, `All`, or `Range`
 * (`"1, 3-5, 8-"`), returning ordered entries and any range validation error.
 */
export function resolveExportPageEntries(
	doc: StudioDocument,
	opts: {
		scope: ExportPageScope
		rangeInput: string
		currentPageIndex: number
	}
): { entries: ResolvedExportPageEntry[]; error: string | null } {
	const pages = getEffectiveArtboards(doc)
	if (pages.length === 0) return { entries: [], error: 'Document has no pages.' }

	const safeCurrentIdx = Math.max(0, Math.min(pages.length - 1, Math.floor(opts.currentPageIndex)))
	const padWidth = Math.max(2, String(pages.length).length)

	const toEntry = (idx: number): ResolvedExportPageEntry => {
		const ab = pages[idx]!
		const pageNum = idx + 1
		const numStr = String(pageNum).padStart(padWidth, '0')
		const slug = sanitizeArtboardFileSlug(ab.name || `page-${pageNum}`)
		return {
			pageNumber: pageNum,
			pageIndex: idx,
			artboard: ab,
			fileSlug: `${numStr}-${slug}`
		}
	}

	if (pages.length === 1 || opts.scope === 'current') {
		return { entries: [toEntry(safeCurrentIdx)], error: null }
	}

	if (opts.scope === 'all') {
		return { entries: pages.map((_, idx) => toEntry(idx)), error: null }
	}

	const parsed = parsePdfPageRange(opts.rangeInput, pages.length)
	if (parsed.error) return { entries: [], error: parsed.error }
	if (parsed.pages.length === 0) {
		return { entries: [], error: 'Enter at least one page (e.g. 1, 3-5).' }
	}

	return {
		entries: parsed.pages.map((pNum) => toEntry(pNum - 1)),
		error: null
	}
}

/**
 * Isolates a single artboard/page of a multi-page `StudioDocument` into a standalone
 * page-origin `(0, 0)` document including resolved Master Page `behind` & `above` layers.
 * Ready for WebGL2 compositing, 16-bit encoding, layered PSD export, or per-page SVG export.
 */
export function buildSinglePageExportDocument(
	doc: StudioDocument,
	pageIndex: number
): StudioDocument {
	const pages = getEffectiveArtboards(doc)
	const safeIdx = Math.max(0, Math.min(pages.length - 1, Math.floor(pageIndex)))
	const page = pages[safeIdx]
	if (!page || !doc.artboards || doc.artboards.length === 0) {
		return doc
	}

	const { behind, above } = resolvePageMasterLayers(doc, page, safeIdx)
	const dx = -page.x
	const dy = -page.y
	const pad = 24
	const px0 = page.x - pad
	const py0 = page.y - pad
	const px1 = page.x + page.width + pad
	const py1 = page.y + page.height + pad

	// Keep page-intersecting document layers (plus adjustments & zero-size/global layers) cleanly shifted
	const pageDocLayers = doc.layers.filter((l) => {
		if (l.kind === 'adjustment') return true
		const lw = Math.abs(l.width * l.scaleX)
		const lh = Math.abs(l.height * l.scaleY)
		const halfDiag = Math.hypot(lw, lh) * 0.5
		const cx = l.x + lw * 0.5
		const cy = l.y + lh * 0.5
		return (
			cx + halfDiag >= px0 && cx - halfDiag <= px1 && cy + halfDiag >= py0 && cy - halfDiag <= py1
		)
	})

	const shiftedLayers = [...behind, ...pageDocLayers, ...above].map((l) => ({
		...l,
		x: l.x + dx,
		y: l.y + dy
	}))

	return {
		...doc,
		width: Math.max(1, Math.round(page.width)),
		height: Math.max(1, Math.round(page.height)),
		backgroundColor: page.backgroundColor ?? doc.backgroundColor,
		artboards: undefined,
		activeArtboardId: null,
		masterPages: undefined,
		layers: shiftedLayers
	}
}

/**
 * Computes output pixel dimensions for an individual page in a multi-page batch export:
 * - When a uniform scale preset (`0.25x..3x`) is active, scales every page proportionally.
 * - When custom pixel dimensions were typed relative to the previewed reference page,
 *   applies the exact same `(scaleX, scaleY)` ratio to other pages so mixed portrait/landscape
 *   pages never stretch awkwardly.
 */
export function computeBatchPageTargetDims(
	pageWidth: number,
	pageHeight: number,
	opts: {
		scalePreset: number | null
		refPageWidth: number
		refPageHeight: number
		refTargetWidth: number
		refTargetHeight: number
		maxEdgePx?: number
	}
): { width: number; height: number } {
	const safeW = Math.max(1, pageWidth)
	const safeH = Math.max(1, pageHeight)
	const limit = Math.max(64, opts.maxEdgePx ?? 8192)

	let rawW: number
	let rawH: number
	if (opts.scalePreset !== null && Number.isFinite(opts.scalePreset) && opts.scalePreset > 0) {
		rawW = safeW * opts.scalePreset
		rawH = safeH * opts.scalePreset
	} else if (
		Math.round(safeW) === Math.round(opts.refPageWidth) &&
		Math.round(safeH) === Math.round(opts.refPageHeight)
	) {
		rawW = opts.refTargetWidth
		rawH = opts.refTargetHeight
	} else {
		const ratioX = opts.refTargetWidth / Math.max(1, opts.refPageWidth)
		const ratioY = opts.refTargetHeight / Math.max(1, opts.refPageHeight)
		rawW = safeW * ratioX
		rawH = safeH * ratioY
	}

	const longest = Math.max(rawW, rawH)
	if (longest > limit) {
		const clampRatio = limit / longest
		rawW *= clampRatio
		rawH *= clampRatio
	}

	return {
		width: Math.max(1, Math.round(rawW)),
		height: Math.max(1, Math.round(rawH))
	}
}

export function supportsDirectoryExportPicker(): boolean {
	if (typeof window === 'undefined') return false
	if (isTauriRuntime()) return true
	return (
		typeof (window as Window & { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
	)
}

/**
 * Prompts the user for a local directory (native Tauri v2 dialog OR Chromium File System Access API)
 * and writes each named file directly into it (returning `saved: false` if cancelled).
 */
export async function saveEntriesToPickedFolder(
	entries: ReadonlyArray<{ fileName: string; bytes: Uint8Array }>
): Promise<{ saved: boolean; folderName?: string; count: number }> {
	if (isTauriRuntime()) {
		const folder = await pickExportFolderNative()
		if (!folder) return { saved: false, count: 0 }
		for (const entry of entries) {
			// Guard against path traversal: only write direct basename into the user-picked export folder
			const safeBase = entry.fileName.replace(/\\/g, '/').split('/').pop()?.trim() || 'export.bin'
			await writeNativeFileBinary(joinNativePath(folder.path, safeBase), entry.bytes)
		}
		return { saved: true, folderName: folder.name, count: entries.length }
	}

	const w = window as Window & {
		showDirectoryPicker?: (opts?: { mode?: 'readwrite' }) => Promise<FileSystemDirectoryHandle>
	}
	if (typeof w.showDirectoryPicker !== 'function') {
		throw new Error('Folder export is not supported in this browser; use ZIP instead.')
	}
	let dirHandle: FileSystemDirectoryHandle
	try {
		dirHandle = await w.showDirectoryPicker({ mode: 'readwrite' })
	} catch (err) {
		if ((err as { name?: string })?.name === 'AbortError') {
			return { saved: false, count: 0 }
		}
		throw err
	}

	for (const entry of entries) {
		const fh = await dirHandle.getFileHandle(entry.fileName, { create: true })
		const writable = await fh.createWritable()
		const copy = new Uint8Array(entry.bytes.byteLength)
		copy.set(entry.bytes)
		await writable.write(copy)
		await writable.close()
	}

	return { saved: true, folderName: dirHandle.name, count: entries.length }
}
