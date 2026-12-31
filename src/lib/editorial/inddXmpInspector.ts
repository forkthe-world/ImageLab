// Adobe InDesign (.indd) Binary Header & Embedded XMP Metadata Inspector
// ----------------------------------------------------------------------
// Description: Zero-dependency pure-TS scanner for proprietary binary `.indd` files. Validates
// the 16-byte InDesign database GUID header, extracts embedded UTF-8 XMP packets (`<?xpacket`),
// reads page count, dimensions, creator tool, font list, swatches, linked filenames, and the
// embedded base64 JPEG preview (`xmpGImg:image`), and builds a matching multi-page layout.

import { createCustomDocument, stripFileExtension } from '../documentFactory'
import { detId, makeId } from '../id'
import type { ArtboardSpec, BrandSwatch, StudioDocument } from '../types'
import { findAll, findChild, getAttr, parseXml, textContent } from '../xmlMiniParser'
import { deviceCmykToProofRgb, normalizedRgbToHex } from './cmykProfiles'
import { createDefaultPrintSettings } from './editorialTypes'
import { arrangeEditorialPages } from './spreadEngine'

export const INDD_FILE_ACCEPT = '.indd'

export function isInddFileName(filename: string): boolean {
	return filename.trim().toLowerCase().endsWith('.indd')
}

/** Canonical 16-byte Adobe InDesign database master-page GUID signature. */
export const INDD_MAGIC_HEADER = new Uint8Array([
	0x06, 0x06, 0xed, 0xf5, 0xd8, 0x1d, 0x46, 0xe5, 0xbd, 0x31, 0xef, 0xe7, 0xfe, 0x74, 0xb7, 0x1d
])

export interface InddSwatchInfo {
	name: string
	hex: string
}

export interface InddXmpSummary {
	validMagic: boolean
	hasXmp: boolean
	title: string
	creatorTool: string | null
	pageCount: number
	pageWidthPt: number
	pageHeightPt: number
	pageWidthMm: number
	pageHeightMm: number
	fonts: string[]
	swatches: InddSwatchInfo[]
	linkedFiles: string[]
	previewDataUrl: string | null
}

function hasInddMagic(bytes: Uint8Array): boolean {
	if (bytes.length < INDD_MAGIC_HEADER.length) return false
	for (let i = 0; i < INDD_MAGIC_HEADER.length; i++) {
		if (bytes[i] !== INDD_MAGIC_HEADER[i]) return false
	}
	return true
}

function indexOfAscii(haystack: Uint8Array, needle: string, fromIndex = 0): number {
	const nLen = needle.length
	if (nLen === 0 || haystack.length < nLen) return -1
	const first = needle.charCodeAt(0)
	const limit = haystack.length - nLen
	outer: for (let i = Math.max(0, fromIndex); i <= limit; i++) {
		if (haystack[i] !== first) continue
		for (let j = 1; j < nLen; j++) {
			if (haystack[i + j] !== needle.charCodeAt(j)) continue outer
		}
		return i
	}
	return -1
}

function convertDimensionToPt(val: number, unitRaw: string): number {
	const unit = unitRaw.trim().toLowerCase()
	if (unit.startsWith('millimeter') || unit === 'mm') return (val / 25.4) * 72
	if (unit.startsWith('centimeter') || unit === 'cm') return (val / 2.54) * 72
	if (unit.startsWith('inch') || unit === 'in') return val * 72
	if (unit.startsWith('pica')) return val * 12
	return val // points or pixels fallback
}

/**
 * Extracts XMP metadata, swatches, fonts, linked filenames, and embedded JPEG preview from a
 * binary `.indd` file without requiring Adobe InDesign or external tools.
 */
export function inspectInddBinary(bytes: Uint8Array, sourceFileName: string): InddXmpSummary {
	const validMagic = hasInddMagic(bytes)
	const defaultTitle = stripFileExtension(sourceFileName) || 'InDesign Document'

	// Locate `<x:xmpmeta` ... `</x:xmpmeta>` (may appear more than once; prefer largest packet)
	let bestXmlStr: string | null = null
	let searchFrom = 0
	const decoder = new TextDecoder('utf-8', { fatal: false })
	while (searchFrom < bytes.length) {
		const start = indexOfAscii(bytes, '<x:xmpmeta', searchFrom)
		if (start < 0) break
		const end = indexOfAscii(bytes, '</x:xmpmeta>', start + 10)
		if (end < 0) break
		const sliceEnd = end + '</x:xmpmeta>'.length
		const candidate = decoder.decode(bytes.subarray(start, sliceEnd))
		if (!bestXmlStr || candidate.length > bestXmlStr.length) {
			bestXmlStr = candidate
		}
		searchFrom = sliceEnd
	}

	if (!bestXmlStr) {
		return {
			validMagic,
			hasXmp: false,
			title: defaultTitle,
			creatorTool: null,
			pageCount: 1,
			pageWidthPt: 595.28,
			pageHeightPt: 841.89,
			pageWidthMm: 210,
			pageHeightMm: 297,
			fonts: [],
			swatches: [],
			linkedFiles: [],
			previewDataUrl: null
		}
	}

	const root = parseXml(bestXmlStr, { preserveInDesignPageMarkers: false })
	if (!root) {
		return {
			validMagic,
			hasXmp: false,
			title: defaultTitle,
			creatorTool: null,
			pageCount: 1,
			pageWidthPt: 595.28,
			pageHeightPt: 841.89,
			pageWidthMm: 210,
			pageHeightMm: 297,
			fonts: [],
			swatches: [],
			linkedFiles: [],
			previewDataUrl: null
		}
	}

	const readFirstText = (localTag: string): string | null => {
		const nodes = findAll(root, localTag)
		for (const n of nodes) {
			const txt = textContent(n).trim()
			if (txt) return txt
		}
		// Also check attributes on rdf:Description
		for (const desc of findAll(root, 'Description')) {
			const attrVal = getAttr(desc, localTag)
			if (attrVal && attrVal.trim()) return attrVal.trim()
		}
		return null
	}

	const titleNode = findAll(root, 'title')[0]
	const titleText =
		(titleNode ? textContent(findAll(titleNode, 'li')[0] ?? titleNode).trim() : '') || defaultTitle
	const creatorTool = readFirstText('CreatorTool')

	const rawPages = Number.parseInt(readFirstText('NPages') ?? '1', 10)
	const pageCount = Number.isFinite(rawPages) && rawPages >= 1 ? Math.min(256, rawPages) : 1

	// MaxPageSize -> stDim:w, stDim:h, stDim:unit
	let pageWidthPt = 595.28
	let pageHeightPt = 841.89
	const maxPageNode = findAll(root, 'MaxPageSize')[0]
	if (maxPageNode) {
		const wRaw =
			getAttr(maxPageNode, 'w') ?? textContent(findChild(maxPageNode, 'w') ?? undefined).trim()
		const hRaw =
			getAttr(maxPageNode, 'h') ?? textContent(findChild(maxPageNode, 'h') ?? undefined).trim()
		const unitRaw =
			getAttr(maxPageNode, 'unit') ??
			textContent(findChild(maxPageNode, 'unit') ?? undefined).trim() ??
			'Points'
		const wVal = Number.parseFloat(wRaw)
		const hVal = Number.parseFloat(hRaw)
		if (Number.isFinite(wVal) && wVal > 0 && Number.isFinite(hVal) && hVal > 0) {
			pageWidthPt = Math.max(72, convertDimensionToPt(wVal, unitRaw))
			pageHeightPt = Math.max(72, convertDimensionToPt(hVal, unitRaw))
		}
	}

	// Fonts (stFnt:fontName / stFnt:fontFamily as child elements OR attributes on rdf:li / rdf:Description)
	const fontSet = new Set<string>()
	for (const fn of [...findAll(root, 'fontFamily'), ...findAll(root, 'fontName')]) {
		const t = textContent(fn).trim()
		if (t) fontSet.add(t)
	}
	for (const holder of [...findAll(root, 'li'), ...findAll(root, 'Description')]) {
		const ff = getAttr(holder, 'fontFamily') ?? getAttr(holder, 'fontName')
		if (ff && ff.trim()) fontSet.add(ff.trim())
	}

	// Swatches (xmpG:Colorants -> rdf:li with xmpG:swatchName + CMYK/RGB values)
	const swatches: InddSwatchInfo[] = []
	const seenSwatch = new Set<string>()
	for (const colorantNode of findAll(root, 'li')) {
		const sName =
			getAttr(colorantNode, 'swatchName') ??
			textContent(findChild(colorantNode, 'swatchName')).trim()
		if (!sName || /^(white|black|registration|none|paper)$/i.test(sName)) continue

		const mode = (
			getAttr(colorantNode, 'mode') ?? textContent(findChild(colorantNode, 'mode')).trim()
		).toUpperCase()
		let hex: string | null = null

		const readChan = (tag: string): number | null => {
			const raw = getAttr(colorantNode, tag) ?? textContent(findChild(colorantNode, tag)).trim()
			const n = Number.parseFloat(raw)
			return Number.isFinite(n) ? n : null
		}

		if (mode === 'RGB') {
			const r = readChan('red')
			const g = readChan('green')
			const b = readChan('blue')
			if (r !== null && g !== null && b !== null) {
				hex = normalizedRgbToHex(r / 255, g / 255, b / 255)
			}
		} else {
			const c = readChan('cyan')
			const m = readChan('magenta')
			const y = readChan('yellow')
			const k = readChan('black')
			if (c !== null && m !== null && y !== null && k !== null) {
				const [r, g, b] = deviceCmykToProofRgb(c / 100, m / 100, y / 100, k / 100, 'fogra39', false)
				hex = normalizedRgbToHex(r, g, b)
			}
		}

		if (hex && !seenSwatch.has(`${sName}:${hex}`)) {
			seenSwatch.add(`${sName}:${hex}`)
			swatches.push({ name: sName, hex })
		}
	}

	// Linked files (stRef:filePath)
	const linkSet = new Set<string>()
	for (const fp of findAll(root, 'filePath')) {
		const raw = textContent(fp).trim()
		if (raw) {
			const base = raw.replace(/\\/g, '/').split('/').pop() ?? raw
			linkSet.add(base)
		}
	}
	for (const desc of findAll(root, 'Description')) {
		const fp = getAttr(desc, 'filePath')
		if (fp && fp.trim()) {
			const base = fp.replace(/\\/g, '/').split('/').pop() ?? fp
			linkSet.add(base)
		}
	}

	// Embedded base64 JPEG preview (`xmpGImg:image`)
	let previewDataUrl: string | null = null
	const imgNodes = findAll(root, 'image')
	let largestB64 = ''
	for (const imgNode of imgNodes) {
		const raw = textContent(imgNode)
			.replace(/&#xA;|&#10;/gi, '')
			.replace(/\s+/g, '')
		if (raw.length > largestB64.length && raw.length > 64) {
			largestB64 = raw
		}
	}
	if (largestB64) {
		const mime = largestB64.startsWith('iVBOR') ? 'image/png' : 'image/jpeg'
		previewDataUrl = `data:${mime};base64,${largestB64}`
	}

	const pageWidthMm = Math.round((pageWidthPt / 72) * 25.4 * 10) / 10
	const pageHeightMm = Math.round((pageHeightPt / 72) * 25.4 * 10) / 10

	return {
		validMagic,
		hasXmp: true,
		title: titleText,
		creatorTool,
		pageCount,
		pageWidthPt,
		pageHeightPt,
		pageWidthMm,
		pageHeightMm,
		fonts: [...fontSet].slice(0, 32),
		swatches: swatches.slice(0, 32),
		linkedFiles: [...linkSet].slice(0, 64),
		previewDataUrl
	}
}

/**
 * Builds a clean multi-page ImageLab editorial document matching the `.indd`'s exact page count,
 * physical page size, fonts, and extracted brand color swatches.
 */
export function buildBlankDocFromInddXmp(
	summary: InddXmpSummary,
	sourceFileName: string,
	dpi = 150
): StudioDocument {
	const safeDpi = Math.max(72, Math.min(600, Math.round(dpi)))
	const wPx = Math.max(64, Math.round((summary.pageWidthPt / 72) * safeDpi))
	const hPx = Math.max(64, Math.round((summary.pageHeightPt / 72) * safeDpi))
	const count = Math.max(1, Math.min(128, summary.pageCount))
	const facingPages = count >= 2

	const artboards: ArtboardSpec[] = Array.from({ length: count }, (_, i) => ({
		id: makeId('page'),
		name: `Page ${i + 1}`,
		x: 0,
		y: 0,
		width: wPx,
		height: hPx,
		backgroundColor: '#ffffff'
	}))

	const printSettings = createDefaultPrintSettings({
		facingPages,
		startPageNumber: 1,
		rulerUnit: 'mm',
		showMargins: true
	})

	const createdBase = createCustomDocument({
		name: summary.title || stripFileExtension(sourceFileName) || 'InDesign Layout',
		width: wPx,
		height: hPx,
		dpi: safeDpi,
		backgroundColor: '#ffffff'
	})
	const baseDoc: StudioDocument = {
		...createdBase,
		artboards,
		printSettings
	}

	const arranged = arrangeEditorialPages(baseDoc, { facingPages, startPageNumber: 1 })
	const swatches: BrandSwatch[] = summary.swatches.map((s, idx) => ({
		id: detId('indd-sw', String(idx)),
		name: s.name,
		hex: s.hex,
		isGlobal: true
	}))

	const activeArtboardId = arranged.artboards[0]?.id ?? null
	const nextDoc: StudioDocument = {
		...baseDoc,
		artboards: arranged.artboards,
		activeArtboardId,
		brandKit: {
			swatches: swatches.length > 0 ? swatches : baseDoc.brandKit.swatches,
			fonts: summary.fonts.length > 0 ? summary.fonts : baseDoc.brandKit.fonts
		},
		sourceFileName
	}
	nextDoc.history = [
		{
			id: makeId('op'),
			label: `Create Layout from INDD (${arranged.artboards.length} pages)`,
			kind: 'import',
			timestamp: new Date().toISOString(),
			snapshot: {
				width: nextDoc.width,
				height: nextDoc.height,
				dpi: nextDoc.dpi,
				aspectRatio: nextDoc.aspectRatio,
				backgroundColor: nextDoc.backgroundColor,
				layers: [],
				artboards: structuredClone(arranged.artboards),
				activeArtboardId,
				printSettings: structuredClone(printSettings),
				selectedLayerId: null,
				relight: structuredClone(nextDoc.relight),
				depthFx: structuredClone(nextDoc.depthFx)
			}
		}
	]
	nextDoc.historyIndex = 0
	return nextDoc
}
