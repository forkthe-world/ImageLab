// Pure PDF Import Math, Range Parser, Text Line Grouper & Document Builders
// -------------------------------------------------------------------------
// Zero-DOM, SSR-safe TypeScript helpers powering ImageLab's local-first PDF import.
// Handles Photoshop/print page-range parsing, DPI/8192px texture clamping, TrimBox/BleedBox
// bleed extraction, PDF text-run baseline clustering, and Multi-Page Editorial / Single-Page
// StudioDocument assembly.

import { DEFAULT_ADJUSTMENTS } from './demoProjects'
import { createCustomDocument, MAX_CANVAS_PX, stripFileExtension } from './documentFactory'
import { arrangeEditorialPages, createDefaultPrintSettings, type EdgeInsetsMm } from './editorial'
import { detId, makeId } from './id'
import { pickClosestAspectRatio } from './perceptionAlign'
import type { ArtboardSpec, Layer, PdfLayerSourceMeta, StudioDocument } from './types'

export const PDF_FILE_ACCEPT = '.pdf,application/pdf'
export const PDF_POINTS_PER_INCH = 72
export const MM_PER_INCH = 25.4
export const MAX_PDF_IMPORT_PAGES = 128

export type PdfCropBoxKind = 'crop' | 'media' | 'trim' | 'bleed'
export type PdfImportDestination = 'multi-page' | 'separate-tabs' | 'current-layers'
export type PdfContentMode = 'raster' | 'raster-and-text' | 'vectors'
export type PdfBackdropMode = 'white' | 'transparent'

export type PdfBoxRectPt = [number, number, number, number]

export interface PdfParsedBoxes {
	mediaBox?: PdfBoxRectPt
	cropBox?: PdfBoxRectPt
	trimBox?: PdfBoxRectPt
	bleedBox?: PdfBoxRectPt
}

export interface PdfPageMeta {
	pageNumber: number
	widthPt: number
	heightPt: number
	rotation: number
	viewBox: PdfBoxRectPt
	boxes: PdfParsedBoxes
	hasTrimBox: boolean
	hasBleedBox: boolean
	bleedMm: EdgeInsetsMm | null
}

export interface PdfRawTextRun {
	str: string
	x: number
	y: number
	width: number
	height: number
	fontSize: number
	fontName?: string
	color?: string
}

export interface PdfExtractedTextLine {
	text: string
	x: number
	y: number
	width: number
	height: number
	fontSize: number
	fontWeight: number
	italic: boolean
	fontFamily: string
	color: string
}

export interface PdfRenderedPagePayload {
	pageNumber: number
	widthPx: number
	heightPx: number
	widthPt: number
	heightPt: number
	dpi: number
	bleedMm: EdgeInsetsMm | null
	srcDataUrl: string
	textLines: PdfExtractedTextLine[]
	vectorLayers?: Layer[]
	vectorStats?: {
		pathCount: number
		ocgLayerCount: number
		hadComplexShading: boolean
		truncated: boolean
	}
	pdfSource?: PdfLayerSourceMeta
}

export interface PdfEmbeddedImageAsset {
	id: string
	pageNumber: number
	width: number
	height: number
	srcDataUrl: string
	label: string
}

export function isPdfFileName(filename: string): boolean {
	return filename.trim().toLowerCase().endsWith('.pdf')
}

export function ptToMm(pt: number): number {
	return Number(((pt / PDF_POINTS_PER_INCH) * MM_PER_INCH).toFixed(1))
}

/**
 * Parses print/Photoshop-style 1-based page range strings like `"1, 3-5, 8-"`, `"all"`, `"5-2"`.
 * Returns deduplicated sorted 1-based page numbers plus an optional human-readable validation error.
 */
export function parsePdfPageRange(
	input: string,
	totalPages: number
): { pages: number[]; error: string | null } {
	const safeTotal = Math.max(0, Math.floor(totalPages))
	if (safeTotal === 0) return { pages: [], error: 'PDF contains no pages.' }
	const trimmed = input.trim()
	if (!trimmed) return { pages: [], error: null }
	if (/^all$/i.test(trimmed) || trimmed === '*') {
		return {
			pages: Array.from({ length: safeTotal }, (_, i) => i + 1),
			error: null
		}
	}

	const selected = new Set<number>()
	const tokens = trimmed.split(/[\s,;]+/).filter(Boolean)
	for (const tok of tokens) {
		const rangeMatch = tok.match(/^(\d*)-(\d*)$/)
		if (rangeMatch) {
			const rawStart = rangeMatch[1]
			const rawEnd = rangeMatch[2]
			if (!rawStart && !rawEnd) {
				return { pages: [], error: `Invalid range "${tok}".` }
			}
			const a = rawStart ? Number(rawStart) : 1
			const b = rawEnd ? Number(rawEnd) : safeTotal
			if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < 1) {
				return { pages: [], error: `Page numbers must be >= 1 ("${tok}").` }
			}
			const lo = Math.max(1, Math.min(a, b))
			const hi = Math.min(safeTotal, Math.max(a, b))
			if (lo > safeTotal) {
				return { pages: [], error: `Page ${lo} exceeds total (${safeTotal}).` }
			}
			for (let p = lo; p <= hi; p++) selected.add(p)
			continue
		}

		if (/^\d+$/.test(tok)) {
			const p = Number(tok)
			if (p < 1 || p > safeTotal) {
				return { pages: [], error: `Page ${p} out of bounds (1–${safeTotal}).` }
			}
			selected.add(p)
			continue
		}

		return { pages: [], error: `Invalid token "${tok}". Use e.g. 1, 3-5, 8.` }
	}

	return {
		pages: Array.from(selected).sort((a, b) => a - b),
		error: null
	}
}

/** Compacts sorted 1-based page numbers into crisp print notation (`[1,2,3,6,8,9]` -> `"1-3, 6, 8-9"`). */
export function formatPdfPageRange(pages: readonly number[]): string {
	if (pages.length === 0) return ''
	const sorted = Array.from(new Set(pages.map((p) => Math.round(p)).filter((p) => p >= 1))).sort(
		(a, b) => a - b
	)
	if (sorted.length === 0) return ''
	const parts: string[] = []
	let start = sorted[0]!
	let prev = start
	for (let i = 1; i < sorted.length; i++) {
		const cur = sorted[i]!
		if (cur === prev + 1) {
			prev = cur
		} else {
			parts.push(start === prev ? `${start}` : `${start}-${prev}`)
			start = cur
			prev = cur
		}
	}
	parts.push(start === prev ? `${start}` : `${start}-${prev}`)
	return parts.join(', ')
}

/**
 * Converts PDF page dimensions (in 1/72" points) to target raster pixel dimensions at `dpi`,
 * safely clamping long edges to WebGL2's `MAX_CANVAS_PX` (`8192px`) ceiling without distortion.
 */
export function computePdfPagePixelSize(
	widthPt: number,
	heightPt: number,
	dpi: number,
	maxEdgePx = MAX_CANVAS_PX
): { width: number; height: number; effectiveDpi: number; scale: number; clamped: boolean } {
	const safeW = Math.max(1, Number.isFinite(widthPt) ? widthPt : 595.28)
	const safeH = Math.max(1, Number.isFinite(heightPt) ? heightPt : 841.89)
	const safeDpi = Math.max(36, Math.min(600, Number.isFinite(dpi) ? dpi : 150))
	const idealScale = safeDpi / PDF_POINTS_PER_INCH
	const rawW = safeW * idealScale
	const rawH = safeH * idealScale
	const longest = Math.max(rawW, rawH)
	const limit = Math.max(64, maxEdgePx)
	if (longest > limit) {
		const ratio = limit / longest
		const scale = idealScale * ratio
		return {
			width: Math.max(1, Math.round(safeW * scale)),
			height: Math.max(1, Math.round(safeH * scale)),
			effectiveDpi: Math.max(1, Math.round(safeDpi * ratio)),
			scale,
			clamped: true
		}
	}
	return {
		width: Math.max(1, Math.round(rawW)),
		height: Math.max(1, Math.round(rawH)),
		effectiveDpi: Math.round(safeDpi),
		scale: idealScale,
		clamped: false
	}
}

/** Extracts physical print bleed in mm when both `TrimBox` and `BleedBox` exist on a PDF page. */
export function computePdfBleedMm(
	trimBox?: PdfBoxRectPt | null,
	bleedBox?: PdfBoxRectPt | null
): EdgeInsetsMm | null {
	if (!trimBox || !bleedBox) return null
	const [tx0, ty0, tx1, ty1] = trimBox
	const [bx0, by0, bx1, by1] = bleedBox
	const leftPt = Math.max(0, tx0 - bx0)
	const bottomPt = Math.max(0, ty0 - by0)
	const rightPt = Math.max(0, bx1 - tx1)
	const topPt = Math.max(0, by1 - ty1)
	if (leftPt < 0.25 && rightPt < 0.25 && topPt < 0.25 && bottomPt < 0.25) return null
	return {
		top: ptToMm(topPt),
		bottom: ptToMm(bottomPt),
		inside: ptToMm(leftPt),
		outside: ptToMm(rightPt)
	}
}

/**
 * Lightweight zero-DOM scan of uncompressed PDF `/Type /Page` dictionaries for explicit
 * `/MediaBox`, `/CropBox`, `/TrimBox`, and `/BleedBox` rectangles. Used to supplement PDF.js's
 * visible `page.view` box so print TrimBox & BleedBox imports stay exact (including round-trips
 * of ImageLab's own Print PDF 1.7 exports).
 */
export function extractPdfBoxesByPageFromBytes(bytes: Uint8Array): PdfParsedBoxes[] {
	// Fast Latin-1 decode capped cleanly for regex header inspection
	let text = ''
	const chunkSize = 32768
	const limit = Math.min(bytes.length, 16 * 1024 * 1024)
	for (let i = 0; i < limit; i += chunkSize) {
		const slice = bytes.subarray(i, Math.min(limit, i + chunkSize))
		text += String.fromCharCode(...slice)
	}

	const parseBox = (dict: string, key: string): PdfBoxRectPt | undefined => {
		const re = new RegExp(
			`/${key}\\s*\\[\\s*(-?[\\d.]+)\\s+(-?[\\d.]+)\\s+(-?[\\d.]+)\\s+(-?[\\d.]+)\\s*\\]`
		)
		const m = dict.match(re)
		if (!m) return undefined
		const nums = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]
		if (nums.some((n) => !Number.isFinite(n))) return undefined
		return [
			Math.min(nums[0]!, nums[2]!),
			Math.min(nums[1]!, nums[3]!),
			Math.max(nums[0]!, nums[2]!),
			Math.max(nums[1]!, nums[3]!)
		]
	}

	const results: PdfParsedBoxes[] = []
	const objRe = /<<([\s\S]*?)>>/g
	let match: RegExpExecArray | null
	while ((match = objRe.exec(text)) !== null) {
		const body = match[1]!
		if (!/\/Type\s*\/Page\b(?!s)/.test(body)) continue
		results.push({
			mediaBox: parseBox(body, 'MediaBox'),
			cropBox: parseBox(body, 'CropBox'),
			trimBox: parseBox(body, 'TrimBox'),
			bleedBox: parseBox(body, 'BleedBox')
		})
	}
	return results
}

/** Resolves the effective `[x0, y0, x1, y1]` PDF box in points for a chosen Crop To setting. */
export function resolvePdfBoxForKind(meta: PdfPageMeta, kind: PdfCropBoxKind): PdfBoxRectPt {
	const { boxes, viewBox } = meta
	if (kind === 'trim') return boxes.trimBox ?? boxes.cropBox ?? viewBox
	if (kind === 'bleed') return boxes.bleedBox ?? boxes.mediaBox ?? viewBox
	if (kind === 'media') return boxes.mediaBox ?? viewBox
	return boxes.cropBox ?? viewBox
}

function mapPdfFontStyle(fontName = ''): {
	fontFamily: string
	fontWeight: number
	italic: boolean
} {
	const lower = fontName.toLowerCase()
	const bold = /\b(bold|black|heavy|demi|semibold|extrabold)\b|[-_]b(old)?$/i.test(lower)
	const italic = /\b(italic|oblique|slanted)\b|[-_]i(t)?$/i.test(lower)
	let fontFamily = 'Raleway'
	if (/courier|mono|consolas|code|menlo/i.test(lower)) {
		fontFamily = 'Source Code Pro'
	} else if (/serif|times|garamond|georgia|baskerville|palatino|cambria|minion/i.test(lower)) {
		fontFamily = bold ? 'DM Serif Display' : 'Libre Baskerville'
	}
	return {
		fontFamily,
		fontWeight: bold ? 700 : 400,
		italic
	}
}

/**
 * Clusters raw PDF.js text runs that share a horizontal baseline into clean editable ImageLab text lines,
 * avoiding hundreds of fragmented per-glyph or per-word layers.
 */
export function groupPdfTextItemsIntoLines(
	rawRuns: readonly PdfRawTextRun[]
): PdfExtractedTextLine[] {
	const cleaned = rawRuns
		.filter((r) => r.str.trim().length > 0 && r.fontSize >= 4)
		.slice()
		.sort((a, b) => {
			const tol = Math.max(2, Math.min(a.fontSize, b.fontSize) * 0.35)
			if (Math.abs(a.y - b.y) <= tol) return a.x - b.x
			return a.y - b.y
		})

	const groups: PdfRawTextRun[][] = []
	for (const run of cleaned) {
		const lastGroup = groups[groups.length - 1]
		if (lastGroup) {
			const tail = lastGroup[lastGroup.length - 1]!
			const avgFont = (tail.fontSize + run.fontSize) * 0.5
			const sameLine = Math.abs(tail.y - run.y) <= Math.max(2, avgFont * 0.35)
			const sameSize = Math.abs(tail.fontSize - run.fontSize) <= Math.max(2, avgFont * 0.25)
			const gapX = run.x - (tail.x + tail.width)
			const closeHorizontally = gapX >= -avgFont * 0.6 && gapX <= avgFont * 2.5
			if (sameLine && sameSize && closeHorizontally) {
				lastGroup.push(run)
				continue
			}
		}
		groups.push([run])
	}

	return groups.map((runs) => {
		runs.sort((a, b) => a.x - b.x)
		let text = ''
		let minX = Infinity
		let maxX = -Infinity
		let minY = Infinity
		let maxY = -Infinity
		let weightedFontSum = 0
		let charCount = 0

		for (let i = 0; i < runs.length; i++) {
			const r = runs[i]!
			if (i > 0) {
				const prev = runs[i - 1]!
				const gap = r.x - (prev.x + prev.width)
				if (gap > r.fontSize * 0.18 && !text.endsWith(' ') && !r.str.startsWith(' ')) {
					text += ' '
				}
			}
			text += r.str
			minX = Math.min(minX, r.x)
			maxX = Math.max(maxX, r.x + Math.max(1, r.width))
			minY = Math.min(minY, r.y)
			maxY = Math.max(maxY, r.y + Math.max(r.fontSize, r.height))
			const len = Math.max(1, r.str.trim().length)
			weightedFontSum += r.fontSize * len
			charCount += len
		}

		const lead = runs[0]!
		const style = mapPdfFontStyle(lead.fontName)
		const fontSize = Math.max(
			6,
			Math.min(400, Math.round(weightedFontSum / Math.max(1, charCount)))
		)
		return {
			text: text.trim(),
			x: Math.round(minX),
			y: Math.round(minY),
			width: Math.max(24, Math.round(maxX - minX + fontSize * 0.35)),
			height: Math.max(Math.round(fontSize * 1.25), Math.round(maxY - minY)),
			fontSize,
			fontWeight: style.fontWeight,
			italic: style.italic,
			fontFamily: style.fontFamily,
			color: lead.color ?? '#221b16'
		}
	})
}

function makeTextLayersForPage(
	page: PdfRenderedPagePayload,
	offsetX: number,
	offsetY: number
): Layer[] {
	return (page.textLines ?? []).map((line, idx) => ({
		id: makeId('txt'),
		name: `P${page.pageNumber} · ${line.text.slice(0, 24)}`,
		kind: 'text',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: Math.round(offsetX + line.x),
		y: Math.round(offsetY + line.y),
		width: line.width,
		height: line.height,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: Number((0.42 - Math.min(0.3, idx * 0.002)).toFixed(3)),
		textStyle: {
			text: line.text,
			fontFamily: line.fontFamily,
			fontSize: line.fontSize,
			fontWeight: line.fontWeight,
			italic: line.italic,
			color: line.color,
			align: 'left',
			letterSpacing: 0,
			lineHeight: 1.2,
			shadowColor: 'rgba(0,0,0,0)',
			shadowBlur: 0,
			shadowOffsetX: 0,
			shadowOffsetY: 0
		},
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}))
}

function buildLayersForImportedPage(
	page: PdfRenderedPagePayload,
	offsetX: number,
	offsetY: number
): Layer[] {
	const out: Layer[] = []
	const hasVectors = Boolean(page.vectorLayers && page.vectorLayers.length > 0)
	const includeRasterBackdrop = Boolean(
		page.srcDataUrl && (!hasVectors || page.vectorStats?.hadComplexShading)
	)
	if (includeRasterBackdrop) {
		out.push({
			id: makeId('img'),
			name: hasVectors ? `Page ${page.pageNumber} Backdrop` : `Page ${page.pageNumber}`,
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: offsetX,
			y: offsetY,
			width: page.widthPx,
			height: page.heightPx,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.5,
			srcDataUrl: page.srcDataUrl,
			...(page.pdfSource ? { pdfSource: page.pdfSource } : {}),
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		})
	}
	if (page.vectorLayers && page.vectorLayers.length > 0) {
		for (const vl of page.vectorLayers) {
			out.push({
				...vl,
				id: makeId('vec'),
				x: vl.x + offsetX,
				y: vl.y + offsetY
			})
		}
	}
	out.push(...makeTextLayersForPage(page, offsetX, offsetY))
	return out
}

/** Builds a standalone single-page ImageLab `StudioDocument` from a rendered PDF / .ai artboard. */
export function buildPdfSinglePageDocument(
	sourceFileName: string,
	page: PdfRenderedPagePayload,
	opts: {
		backdrop: PdfBackdropMode
		includePageSuffix?: boolean
	}
): StudioDocument {
	const baseName = stripFileExtension(sourceFileName)
	const docName = opts.includePageSuffix ? `${baseName} — p.${page.pageNumber}` : baseName
	const bg: string | 'transparent' = opts.backdrop === 'transparent' ? 'transparent' : '#ffffff'
	const doc = createCustomDocument({
		name: docName,
		width: page.widthPx,
		height: page.heightPx,
		dpi: page.dpi,
		backgroundColor: bg
	})

	const layers = buildLayersForImportedPage(page, 0, 0)
	const printSettings = page.bleedMm
		? createDefaultPrintSettings({
				facingPages: false,
				rulerUnit: 'mm',
				bleedMm: page.bleedMm,
				showBleed: true
			})
		: createDefaultPrintSettings({ facingPages: false, rulerUnit: 'mm' })

	const selectedLayerId = layers[0]?.id ?? null
	const nextDoc: StudioDocument = {
		...doc,
		id: detId('doc', `${docName}-p${page.pageNumber}-${Date.now()}`),
		aspectRatio: pickClosestAspectRatio(page.widthPx, page.heightPx).aspectRatio,
		dpi: page.dpi,
		printSettings,
		layers,
		selectedLayerId,
		modifiedAt: Date.now()
	}
	nextDoc.history = [
		{
			id: makeId('op'),
			label: `Import PDF Page ${page.pageNumber}`,
			kind: 'import',
			timestamp: new Date().toISOString(),
			snapshot: {
				width: nextDoc.width,
				height: nextDoc.height,
				dpi: nextDoc.dpi,
				aspectRatio: nextDoc.aspectRatio,
				backgroundColor: nextDoc.backgroundColor,
				layers: structuredClone(layers),
				printSettings: structuredClone(printSettings),
				selectedLayerId,
				relight: structuredClone(nextDoc.relight),
				depthFx: structuredClone(nextDoc.depthFx)
			}
		}
	]
	nextDoc.historyIndex = 0
	return nextDoc
}

/**
 * Builds ONE unified Multi-Page Editorial / Multi-Artboard `StudioDocument` from selected PDF pages.
 * Automatically lays out Single Pages or Facing Spreads (`1 | 2-3 | 4-5`), carries physical DPI &
 * auto-detected print bleed into `printSettings`, and places each page's raster (+ optional editable
 * text) layers squarely on its artboard.
 */
export function buildPdfMultiPageDocument(
	sourceFileName: string,
	pages: readonly PdfRenderedPagePayload[],
	opts: {
		backdrop: PdfBackdropMode
		facingPages: boolean
	}
): StudioDocument {
	if (pages.length <= 1 && pages[0]) {
		return buildPdfSinglePageDocument(sourceFileName, pages[0], {
			backdrop: opts.backdrop,
			includePageSuffix: false
		})
	}
	const first = pages[0]!
	const docName = stripFileExtension(sourceFileName)
	const bg: string | 'transparent' = opts.backdrop === 'transparent' ? 'transparent' : '#ffffff'
	const bleedMm = pages.find((p) => p.bleedMm)?.bleedMm ?? {
		top: 0,
		bottom: 0,
		inside: 0,
		outside: 0
	}
	const hasBleed =
		bleedMm.top > 0 || bleedMm.bottom > 0 || bleedMm.inside > 0 || bleedMm.outside > 0

	const printSettings = createDefaultPrintSettings({
		facingPages: opts.facingPages && pages.length > 1,
		startPageNumber: first.pageNumber,
		rulerUnit: 'mm',
		bleedMm,
		showBleed: hasBleed
	})

	const baseDoc = createCustomDocument({
		name: docName,
		width: first.widthPx,
		height: first.heightPx,
		dpi: first.dpi,
		backgroundColor: bg
	})

	// Seed provisional artboards + layers aligned per page, then let arrangeEditorialPages reflow spreads cleanly
	const provisionalArtboards: ArtboardSpec[] = []
	const provisionalLayers: Layer[] = []
	let cursorX = 0
	for (const page of pages) {
		const abId = makeId('ab')
		provisionalArtboards.push({
			id: abId,
			name: `Page ${page.pageNumber}`,
			x: cursorX,
			y: 0,
			width: page.widthPx,
			height: page.heightPx,
			backgroundColor: bg
		})
		provisionalLayers.push(...buildLayersForImportedPage(page, cursorX, 0))
		cursorX += page.widthPx + 200
	}

	const draftDoc: StudioDocument = {
		...baseDoc,
		id: detId('doc', `${docName}-pdf-${Date.now()}`),
		dpi: first.dpi,
		printSettings,
		artboards: provisionalArtboards,
		activeArtboardId: provisionalArtboards[0]?.id ?? null,
		layers: provisionalLayers,
		selectedLayerId: provisionalLayers[0]?.id ?? null
	}

	const arranged = arrangeEditorialPages(draftDoc, {
		facingPages: opts.facingPages && pages.length > 1,
		startPageNumber: first.pageNumber
	})

	const finalDoc: StudioDocument = {
		...draftDoc,
		artboards: arranged.artboards,
		activeArtboardId: arranged.artboards[0]?.id ?? null,
		layers: arranged.layers,
		selectedLayerId: arranged.layers[0]?.id ?? null,
		modifiedAt: Date.now()
	}
	finalDoc.history = [
		{
			id: makeId('op'),
			label: `Import PDF (${pages.length} pages)`,
			kind: 'import',
			timestamp: new Date().toISOString(),
			snapshot: {
				width: finalDoc.width,
				height: finalDoc.height,
				dpi: finalDoc.dpi,
				aspectRatio: finalDoc.aspectRatio,
				backgroundColor: finalDoc.backgroundColor,
				layers: structuredClone(finalDoc.layers),
				artboards: structuredClone(finalDoc.artboards),
				activeArtboardId: finalDoc.activeArtboardId,
				printSettings: structuredClone(printSettings),
				selectedLayerId: finalDoc.selectedLayerId,
				relight: structuredClone(finalDoc.relight),
				depthFx: structuredClone(finalDoc.depthFx)
			}
		}
	]
	finalDoc.historyIndex = 0
	return finalDoc
}

/**
 * Builds non-destructive raster (+ optional editable text) layers sized and centered cleanly
 * inside `targetRect` so imported PDF pages can be placed into an existing document in one atomic undo step.
 */
export function buildPlacedLayersFromPdfPages(
	sourceFileName: string,
	pages: readonly PdfRenderedPagePayload[],
	targetRect: { x: number; y: number; width: number; height: number }
): Layer[] {
	const baseName = stripFileExtension(sourceFileName)
	const out: Layer[] = []
	const safeW = Math.max(1, targetRect.width)
	const safeH = Math.max(1, targetRect.height)

	pages.forEach((page, idx) => {
		const fitScale = Math.min(
			1,
			safeW / Math.max(1, page.widthPx),
			safeH / Math.max(1, page.heightPx)
		)
		const drawnW = page.widthPx * fitScale
		const drawnH = page.heightPx * fitScale
		const stagger = pages.length > 1 ? Math.min(idx, 12) * 18 : 0
		const ox = Math.round(targetRect.x + (safeW - drawnW) * 0.5 + stagger)
		const oy = Math.round(targetRect.y + (safeH - drawnH) * 0.5 + stagger)
		const hasVectors = Boolean(page.vectorLayers && page.vectorLayers.length > 0)

		if (page.srcDataUrl && (!hasVectors || page.vectorStats?.hadComplexShading)) {
			out.push({
				id: makeId('img'),
				name: `${baseName} — Page ${page.pageNumber}`,
				kind: 'raster',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				x: ox,
				y: oy,
				width: page.widthPx,
				height: page.heightPx,
				scaleX: Number(fitScale.toFixed(4)),
				scaleY: Number(fitScale.toFixed(4)),
				rotation: 0,
				zDepth: Number((0.48 - Math.min(0.25, idx * 0.01)).toFixed(3)),
				srcDataUrl: page.srcDataUrl,
				...(page.pdfSource ? { pdfSource: page.pdfSource } : {}),
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {}
			})
		}

		if (page.vectorLayers && page.vectorLayers.length > 0) {
			for (const vl of page.vectorLayers) {
				out.push({
					...vl,
					id: makeId('vec'),
					x: Math.round(ox + vl.x * fitScale),
					y: Math.round(oy + vl.y * fitScale),
					scaleX: Number((vl.scaleX * fitScale).toFixed(4)),
					scaleY: Number((vl.scaleY * fitScale).toFixed(4))
				})
			}
		}

		for (let tIdx = 0; tIdx < page.textLines.length; tIdx++) {
			const line = page.textLines[tIdx]!
			out.push({
				id: makeId('txt'),
				name: `P${page.pageNumber} · ${line.text.slice(0, 24)}`,
				kind: 'text',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				x: Math.round(ox + line.x * fitScale),
				y: Math.round(oy + line.y * fitScale),
				width: Math.max(24, Math.round(line.width * fitScale)),
				height: Math.max(12, Math.round(line.height * fitScale)),
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: Number((0.4 - Math.min(0.3, (idx * 20 + tIdx) * 0.002)).toFixed(3)),
				textStyle: {
					text: line.text,
					fontFamily: line.fontFamily,
					fontSize: Math.max(6, Math.round(line.fontSize * fitScale)),
					fontWeight: line.fontWeight,
					italic: line.italic,
					color: line.color,
					align: 'left',
					letterSpacing: 0,
					lineHeight: 1.2,
					shadowColor: 'rgba(0,0,0,0)',
					shadowBlur: 0,
					shadowOffsetX: 0,
					shadowOffsetY: 0
				},
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {}
			})
		}
	})

	return out
}

/**
 * Builds non-destructive raster layers from extracted embedded PDF images sized and centered cleanly
 * inside `targetRect` for atomic placement into an existing document.
 */
export function buildPlacedLayersFromPdfImages(
	sourceFileName: string,
	images: readonly PdfEmbeddedImageAsset[],
	targetRect: { x: number; y: number; width: number; height: number }
): Layer[] {
	const baseName = stripFileExtension(sourceFileName)
	const safeW = Math.max(1, targetRect.width)
	const safeH = Math.max(1, targetRect.height)

	return images.map((img, idx) => {
		const fitScale = Math.min(1, safeW / Math.max(1, img.width), safeH / Math.max(1, img.height))
		const drawnW = img.width * fitScale
		const drawnH = img.height * fitScale
		const stagger = images.length > 1 ? Math.min(idx, 12) * 18 : 0
		const ox = Math.round(targetRect.x + (safeW - drawnW) * 0.5 + stagger)
		const oy = Math.round(targetRect.y + (safeH - drawnH) * 0.5 + stagger)

		return {
			id: makeId('img'),
			name: `${baseName} · ${img.label}`,
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: ox,
			y: oy,
			width: img.width,
			height: img.height,
			scaleX: Number(fitScale.toFixed(4)),
			scaleY: Number(fitScale.toFixed(4)),
			rotation: 0,
			zDepth: Number((0.46 - Math.min(0.25, idx * 0.01)).toFixed(3)),
			srcDataUrl: img.srcDataUrl,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		}
	})
}
