// Adobe InDesign (.idml) Full Native Editorial Package Importer
// -------------------------------------------------------------
// Description: Zero-dependency pure-TS importer parsing IDML ZIP+XML archives (via bundled
// `fflate` + `xmlMiniParser.ts`) 1:1 into ImageLab's Editorial Publishing model: Facing Spreads,
// Bleed/Slug/Margins/Columns, Baseline Grid, Global Brand Swatches, Paragraph & Character Styles,
// Master Pages (with live `{{page}}` folios), Multi-Frame Threaded Rich Stories, Cubic Bézier
// Vector Paths, Editorial Tables, Text Wrap, Picture Frames, and 1-click `Links/` auto-relink.

import { unzipSync } from 'fflate'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { createCustomDocument, stripFileExtension } from '../documentFactory'
import { detId, makeId } from '../id'
import type {
	ArtboardSpec,
	BrandSwatch,
	Layer,
	StudioDocument,
	VectorAnchorNode,
	VectorPathSpec,
	VectorSubPath
} from '../types'
import { applyMatrixToPoint, IDENTITY_MATRIX, multiplyMatrix } from '../vector/matrix2d'
import { serializeVectorSceneToSvg } from '../vector/svgCodec'
import { reframeVectorSceneLayer, syncVectorSceneLayerFields } from '../vector/vectorSelection'
import type {
	Matrix2D,
	VectorAppearance,
	VectorFillEntry,
	VectorGroupNode,
	VectorPathNode,
	VectorScene,
	VectorStrokeEntry
} from '../vector/vectorTypes'
import {
	findAll,
	findChild,
	findChildren,
	getAttr,
	parseXml,
	textContent,
	type XmlNode
} from '../xmlMiniParser'
import { deviceCmykToProofRgb, normalizedRgbToHex } from './cmykProfiles'
import {
	createDefaultPrintSettings,
	type CharacterStyleDef,
	type EdgeInsetsMm,
	type EditorialStory,
	type MasterLayer,
	type MasterPageDef,
	type ParagraphStyleDef,
	type PictureFrameShape,
	type PrintDocSettings,
	type StoryFrameSpec,
	type StoryParagraph,
	type StoryRun,
	type TextWrapMode,
	type TextWrapSpec,
	type VectorTableCell,
	type VectorTableSpec
} from './editorialTypes'
import { createDefaultPictureFrameSpec } from './pictureFrame'
import { arrangeEditorialPages } from './spreadEngine'
import {
	createDefaultStoryFrameSpec,
	DEFAULT_CHARACTER_STYLES,
	DEFAULT_PARAGRAPH_STYLES
} from './storyLayout'
import {
	buildVectorSceneFromTableSpec,
	computeTableDimensions,
	createDefaultTableSpec
} from './tableEngine'

export const IDML_FILE_ACCEPT = '.idml'

export function isIdmlFileName(filename: string): boolean {
	return filename.trim().toLowerCase().endsWith('.idml')
}

export interface IdmlMissingLink {
	layerId: string
	fileName: string
	uri: string
	pageNumber: number
	width: number
	height: number
	relinked?: boolean
}

export interface IdmlImportStats {
	pages: number
	masters: number
	stories: number
	paragraphStyles: number
	characterStyles: number
	vectorShapes: number
	tables: number
	linkedImages: number
	embeddedImages: number
	swatches: number
}

export interface IdmlImportPreviewResult {
	document: StudioDocument
	stats: IdmlImportStats
	missingLinks: IdmlMissingLink[]
	warnings: string[]
}

const PT_TO_MM = 25.4 / 72

function safeDecodeUtf8(bytes: Uint8Array | undefined): string | null {
	if (!bytes || bytes.length === 0) return null
	return new TextDecoder('utf-8').decode(bytes)
}

function normalizeZipPath(raw: string): string | null {
	const cleaned = raw.replace(/\\/g, '/').replace(/^\/+/, '').trim()
	if (!cleaned) return null
	const parts = cleaned.split('/')
	const out: string[] = []
	for (const p of parts) {
		if (!p || p === '.') continue
		if (p === '..') return null // reject path traversal
		out.push(p)
	}
	return out.join('/')
}

function parseNum(raw: string | undefined, fallback: number): number {
	if (raw === undefined || raw === '') return fallback
	const n = Number.parseFloat(raw)
	return Number.isFinite(n) ? n : fallback
}

function parseBool(raw: string | undefined, fallback: boolean): boolean {
	if (raw === undefined) return fallback
	const low = raw.trim().toLowerCase()
	if (low === 'true' || low === '1') return true
	if (low === 'false' || low === '0') return false
	return fallback
}

function parseItemTransform(raw: string | undefined): Matrix2D {
	if (!raw) return IDENTITY_MATRIX
	const nums = raw
		.trim()
		.split(/\s+/)
		.map((v) => Number.parseFloat(v))
	if (nums.length < 6 || nums.some((n) => !Number.isFinite(n))) return IDENTITY_MATRIX
	return [nums[0]!, nums[1]!, nums[2]!, nums[3]!, nums[4]!, nums[5]!]
}

/** Parses IDML `GeometricBounds="y1 x1 y2 x2"` into `{ minX, minY, maxX, maxY }`. */
function parseGeometricBounds(
	raw: string | undefined
): { minX: number; minY: number; maxX: number; maxY: number } | null {
	if (!raw) return null
	const nums = raw
		.trim()
		.split(/\s+/)
		.map((v) => Number.parseFloat(v))
	if (nums.length < 4 || nums.some((n) => !Number.isFinite(n))) return null
	const y1 = nums[0]!
	const x1 = nums[1]!
	const y2 = nums[2]!
	const x2 = nums[3]!
	return {
		minX: Math.min(x1, x2),
		minY: Math.min(y1, y2),
		maxX: Math.max(x1, x2),
		maxY: Math.max(y1, y2)
	}
}

function transformBoundsToSpread(
	bounds: { minX: number; minY: number; maxX: number; maxY: number },
	matrix: Matrix2D
): { minX: number; minY: number; maxX: number; maxY: number } {
	const corners = [
		applyMatrixToPoint(matrix, bounds.minX, bounds.minY),
		applyMatrixToPoint(matrix, bounds.maxX, bounds.minY),
		applyMatrixToPoint(matrix, bounds.maxX, bounds.maxY),
		applyMatrixToPoint(matrix, bounds.minX, bounds.maxY)
	]
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const pt of corners) {
		if (pt.x < minX) minX = pt.x
		if (pt.y < minY) minY = pt.y
		if (pt.x > maxX) maxX = pt.x
		if (pt.y > maxY) maxY = pt.y
	}
	return { minX, minY, maxX, maxY }
}

function getPropertyText(node: XmlNode, propName: string): string | undefined {
	const props = findChild(node, 'Properties')
	if (!props) return undefined
	const child = findChild(props, propName)
	if (!child) return undefined
	const txt = textContent(child).trim()
	return txt || undefined
}

function cleanStyleName(raw: string | undefined, fallback: string): string {
	if (!raw) return fallback
	const decoded = raw
		.replace(/^ParagraphStyle\//, '')
		.replace(/^CharacterStyle\//, '')
		.replace(/\$ID\//g, '')
		.replace(/%3a/gi, ':')
		.replace(/%20/g, ' ')
		.replace(/\[|\]/g, '')
		.trim()
	return decoded || fallback
}

function mapJustification(raw: string | undefined): ParagraphStyleDef['align'] {
	const low = (raw ?? '').toLowerCase()
	if (low.includes('center')) return 'center'
	if (low.includes('right')) return 'right'
	if (low.includes('fully') || low.includes('all')) return 'justify-all'
	if (low.includes('justified')) return 'justify'
	return 'left'
}

function mapVerticalAlign(raw: string | undefined): StoryFrameSpec['verticalAlign'] {
	const low = (raw ?? '').toLowerCase()
	if (low.includes('center')) return 'middle'
	if (low.includes('bottom')) return 'bottom'
	return 'top'
}

function mapTextWrapMode(raw: string | undefined): TextWrapMode {
	const low = (raw ?? '').toLowerCase()
	if (low.includes('boundingbox')) return 'bounding-box'
	if (low.includes('contour') || low.includes('objectshape')) return 'object-shape'
	if (low.includes('jump')) return 'jump-object'
	return 'none'
}

function parseColorHexFromIdml(node: XmlNode): string | null {
	const space = (getAttr(node, 'Space') ?? '').toUpperCase()
	const rawVal = getAttr(node, 'ColorValue') ?? ''
	const vals = rawVal
		.trim()
		.split(/\s+/)
		.map((v) => Number.parseFloat(v))
		.filter((n) => Number.isFinite(n))

	if (space === 'RGB' && vals.length >= 3) {
		const maxV = Math.max(vals[0]!, vals[1]!, vals[2]!)
		const div = maxV > 1.001 ? 255 : 1
		return normalizedRgbToHex(vals[0]! / div, vals[1]! / div, vals[2]! / div)
	}
	if (space === 'CMYK' && vals.length >= 4) {
		const maxV = Math.max(vals[0]!, vals[1]!, vals[2]!, vals[3]!)
		const div = maxV > 1.001 ? 100 : 1
		const [r, g, b] = deviceCmykToProofRgb(
			vals[0]! / div,
			vals[1]! / div,
			vals[2]! / div,
			vals[3]! / div,
			'fogra39',
			false
		)
		return normalizedRgbToHex(r, g, b)
	}
	if (space === 'GRAY' && vals.length >= 1) {
		const g = vals[0]! > 1.001 ? 1 - vals[0]! / 100 : 1 - vals[0]!
		return normalizedRgbToHex(g, g, g)
	}
	return null
}

function resolveSwatchHex(
	colorRef: string | undefined,
	swatchMap: Map<string, string>
): string | null {
	if (!colorRef) return null
	const trimmed = colorRef.trim()
	if (
		!trimmed ||
		trimmed === 'Swatch/None' ||
		trimmed === 'Color/None' ||
		trimmed.endsWith('/None') ||
		trimmed === 'n'
	) {
		return null
	}
	if (swatchMap.has(trimmed)) return swatchMap.get(trimmed)!
	const short = trimmed.replace(/^Color\//, '').replace(/^Swatch\//, '')
	if (swatchMap.has(short)) return swatchMap.get(short)!
	if (/paper/i.test(short)) return '#ffffff'
	if (/black|registration/i.test(short)) return '#1e1713'
	return null
}

interface ParsedStoryBundle {
	idmlStoryId: string
	paragraphs: StoryParagraph[]
	tables: VectorTableSpec[]
}

function parseIdmlPathGeometry(
	itemNode: XmlNode,
	matrix: Matrix2D,
	originXPt: number,
	originYPt: number,
	ptToPxScale: number,
	idSeed: string
): {
	pathSpec: VectorPathSpec
	spreadBounds: { minX: number; minY: number; maxX: number; maxY: number }
} | null {
	const props = findChild(itemNode, 'Properties')
	const pathGeo = findChild(props, 'PathGeometry')
	const geoPaths = findChildren(pathGeo, 'GeometryPathType')
	if (geoPaths.length === 0) return null

	const subPaths: VectorSubPath[] = []
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity

	const trackPt = (x: number, y: number) => {
		if (x < minX) minX = x
		if (y < minY) minY = y
		if (x > maxX) maxX = x
		if (y > maxY) maxY = y
	}

	geoPaths.forEach((gp, spIdx) => {
		const pathOpen = parseBool(getAttr(gp, 'PathOpen'), false)
		const arr = findChild(gp, 'PathPointArray')
		const pts = findChildren(arr, 'PathPointType')
		if (pts.length < 2) return

		const nodes: VectorAnchorNode[] = []
		pts.forEach((ptNode, ptIdx) => {
			const parsePair = (attrName: string): [number, number] | null => {
				const raw = getAttr(ptNode, attrName)
				if (!raw) return null
				const segs = raw
					.trim()
					.split(/\s+/)
					.map((v) => Number.parseFloat(v))
				if (segs.length < 2 || !Number.isFinite(segs[0]) || !Number.isFinite(segs[1])) return null
				return [segs[0]!, segs[1]!]
			}
			const anchorRaw = parsePair('Anchor')
			if (!anchorRaw) return
			const leftRaw = parsePair('LeftDirection') ?? anchorRaw
			const rightRaw = parsePair('RightDirection') ?? anchorRaw

			const aSpread = applyMatrixToPoint(matrix, anchorRaw[0], anchorRaw[1])
			const lSpread = applyMatrixToPoint(matrix, leftRaw[0], leftRaw[1])
			const rSpread = applyMatrixToPoint(matrix, rightRaw[0], rightRaw[1])
			trackPt(aSpread.x, aSpread.y)

			const ax = (aSpread.x - originXPt) * ptToPxScale
			const ay = (aSpread.y - originYPt) * ptToPxScale
			const lx = (lSpread.x - originXPt) * ptToPxScale
			const ly = (lSpread.y - originYPt) * ptToPxScale
			const rx = (rSpread.x - originXPt) * ptToPxScale
			const ry = (rSpread.y - originYPt) * ptToPxScale

			const inX = lx - ax
			const inY = ly - ay
			const outX = rx - ax
			const outY = ry - ay
			const hasHandles = Math.hypot(inX, inY) > 0.2 || Math.hypot(outX, outY) > 0.2
			nodes.push({
				id: detId(`idml-pt-${idSeed}`, String(spIdx * 1000 + ptIdx)),
				x: ax,
				y: ay,
				inX,
				inY,
				outX,
				outY,
				kind: hasHandles ? 'smooth' : 'corner'
			})
		})

		if (nodes.length >= 2) {
			subPaths.push({
				id: detId(`idml-sp-${idSeed}`, String(spIdx)),
				closed: !pathOpen,
				nodes
			})
		}
	})

	if (subPaths.length === 0 || !Number.isFinite(minX)) return null
	return {
		pathSpec: { subPaths, fillRule: 'nonzero' },
		spreadBounds: { minX, minY, maxX, maxY }
	}
}

function buildRectPathSpec(
	x: number,
	y: number,
	w: number,
	h: number,
	idSeed: string
): VectorPathSpec {
	const pts: Array<[number, number]> = [
		[x, y],
		[x + w, y],
		[x + w, y + h],
		[x, y + h]
	]
	return {
		fillRule: 'nonzero',
		subPaths: [
			{
				id: detId(`idml-rect-${idSeed}`, '0'),
				closed: true,
				nodes: pts.map(([px, py], i) => ({
					id: detId(`idml-rect-pt-${idSeed}`, String(i)),
					x: px,
					y: py,
					inX: 0,
					inY: 0,
					outX: 0,
					outY: 0,
					kind: 'corner'
				}))
			}
		]
	}
}

function parseTextWrapSpec(itemNode: XmlNode, ptToPxScale: number): TextWrapSpec | undefined {
	const pref = findChild(itemNode, 'TextWrapPreference')
	if (!pref) return undefined
	const mode = mapTextWrapMode(getAttr(pref, 'TextWrapMode'))
	if (mode === 'none') return undefined
	const props = findChild(pref, 'Properties')
	const offsetNode = findChild(props, 'TextWrapOffset')
	const top = parseNum(getAttr(offsetNode, 'Top'), 6) * ptToPxScale
	const bottom = parseNum(getAttr(offsetNode, 'Bottom'), 6) * ptToPxScale
	const left = parseNum(getAttr(offsetNode, 'Left'), 6) * ptToPxScale
	const right = parseNum(getAttr(offsetNode, 'Right'), 6) * ptToPxScale
	return {
		mode,
		offsetTopPx: Math.max(0, Math.round(top)),
		offsetBottomPx: Math.max(0, Math.round(bottom)),
		offsetLeftPx: Math.max(0, Math.round(left)),
		offsetRightPx: Math.max(0, Math.round(right)),
		invertWrap: parseBool(getAttr(pref, 'Inverse'), false)
	}
}

function extractLinkFileName(uri: string): string {
	const cleaned = uri
		.replace(/^file:\/\//i, '')
		.replace(/\\/g, '/')
		.trim()
	const segs = cleaned.split('/').filter(Boolean)
	const raw = segs[segs.length - 1] ?? 'linked-image.png'
	try {
		return decodeURIComponent(raw)
	} catch {
		return raw
	}
}

function parseIdmlTable(
	tableNode: XmlNode,
	swatchMap: Map<string, string>,
	ptToPxScale: number
): VectorTableSpec {
	const headerRows = Math.max(0, Math.round(parseNum(getAttr(tableNode, 'HeaderRowCount'), 1)))
	const footerRows = Math.max(0, Math.round(parseNum(getAttr(tableNode, 'FooterRowCount'), 0)))
	const colNodes = findChildren(tableNode, 'Column')
	const rowNodes = findChildren(tableNode, 'Row')
	const cellNodes = findChildren(tableNode, 'Cell')

	let cols = Math.max(1, colNodes.length)
	let rows = Math.max(1, rowNodes.length)
	// Discover max row/col indices from Cell Name="col:row"
	for (const cell of cellNodes) {
		const nameAttr = getAttr(cell, 'Name') ?? ''
		const parts = nameAttr.split(':').map((s) => Number.parseInt(s, 10))
		if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
			cols = Math.max(cols, parts[0]! + 1)
			rows = Math.max(rows, parts[1]! + 1)
		}
	}

	const colWidths = Array.from({ length: cols }, (_, c) => {
		const pt = parseNum(getAttr(colNodes[c], 'SingleColumnWidth'), 90)
		return Math.max(40, Math.round(pt * ptToPxScale))
	})
	const rowHeights = Array.from({ length: rows }, (_, r) => {
		const pt = parseNum(getAttr(rowNodes[r], 'SingleRowHeight'), 24)
		return Math.max(24, Math.round(pt * ptToPxScale))
	})

	const base = createDefaultTableSpec({ themeId: 'editorial-hairline' })
	const cells: VectorTableCell[][] = Array.from({ length: rows }, (_, r) =>
		Array.from({ length: cols }, () => ({
			text: '',
			align: 'left',
			valign: 'middle',
			fontWeight: r < headerRows ? 700 : 400
		}))
	)

	for (const cell of cellNodes) {
		const nameAttr = getAttr(cell, 'Name') ?? ''
		const parts = nameAttr.split(':').map((s) => Number.parseInt(s, 10))
		if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) continue
		const c = parts[0]!
		const r = parts[1]!
		if (r < 0 || r >= rows || c < 0 || c >= cols) continue

		const colSpan = Math.max(1, Math.round(parseNum(getAttr(cell, 'ColumnSpan'), 1)))
		const rowSpan = Math.max(1, Math.round(parseNum(getAttr(cell, 'RowSpan'), 1)))
		const fillHex = resolveSwatchHex(getAttr(cell, 'FillColor'), swatchMap)
		const contentNodes = findAll(cell, 'Content')
		const text = contentNodes
			.map((n) => textContent(n))
			.join('\n')
			.trim()

		cells[r]![c] = {
			text,
			align: 'left',
			valign: 'middle',
			fontWeight: r < headerRows ? 700 : 400,
			...(colSpan > 1 ? { colSpan } : {}),
			...(rowSpan > 1 ? { rowSpan } : {}),
			...(fillHex ? { fillColor: fillHex } : {})
		}

		if (colSpan > 1 || rowSpan > 1) {
			for (let rr = r; rr < Math.min(rows, r + rowSpan); rr++) {
				for (let cc = c; cc < Math.min(cols, c + colSpan); cc++) {
					if (rr === r && cc === c) continue
					cells[rr]![cc] = { text: '', mergedInto: { row: r, col: c } }
				}
			}
		}
	}

	return {
		...base,
		rows,
		cols,
		headerRows: Math.min(headerRows, Math.max(0, rows - 1)),
		footerRows: Math.min(footerRows, Math.max(0, rows - headerRows)),
		colWidths,
		rowHeights,
		fontSize: Math.max(11, Math.round(10 * ptToPxScale)),
		cells
	}
}

function parseStoryXml(
	storyXml: XmlNode,
	paraStyleIdMap: Map<string, string>,
	charStyleIdMap: Map<string, string>,
	swatchMap: Map<string, string>,
	ptToPxScale: number
): ParsedStoryBundle | null {
	const storyNode =
		findChild(storyXml, 'Story') ?? (storyXml.localName === 'Story' ? storyXml : undefined)
	if (!storyNode) return null
	const idmlStoryId = getAttr(storyNode, 'Self') ?? makeId('idml-story')

	const paragraphs: StoryParagraph[] = []
	const tables: VectorTableSpec[] = []

	// Only walk top-level Story ParagraphStyleRanges (avoid re-reading ParagraphStyleRanges nested inside <Table><Cell>!)
	const paraRanges = findChildren(storyNode, 'ParagraphStyleRange')
	let pIdx = 0

	for (const pRange of paraRanges) {
		const rawPs = getAttr(pRange, 'AppliedParagraphStyle')
		const mappedPsId = rawPs ? paraStyleIdMap.get(rawPs) : undefined

		const pOverrides: Partial<Omit<ParagraphStyleDef, 'id' | 'name' | 'basedOnId'>> = {}
		const justAttr = getAttr(pRange, 'Justification')
		if (justAttr) pOverrides.align = mapJustification(justAttr)
		const sbAttr = getAttr(pRange, 'SpaceBefore')
		if (sbAttr !== undefined)
			pOverrides.spaceBeforePx = Math.round(parseNum(sbAttr, 0) * ptToPxScale)
		const saAttr = getAttr(pRange, 'SpaceAfter')
		if (saAttr !== undefined)
			pOverrides.spaceAfterPx = Math.round(parseNum(saAttr, 0) * ptToPxScale)
		const fliAttr = getAttr(pRange, 'FirstLineIndent')
		if (fliAttr !== undefined)
			pOverrides.firstLineIndentPx = Math.round(parseNum(fliAttr, 0) * ptToPxScale)

		// Collect tables embedded inside this paragraph range
		for (const tblNode of findChildren(pRange, 'Table')) {
			tables.push(parseIdmlTable(tblNode, swatchMap, ptToPxScale))
		}

		// Accumulate runs across CharacterStyleRanges, splitting into new StoryParagraph on <Br/>
		let curRuns: StoryRun[] = []
		const flushParagraph = () => {
			const hasAnyText = curRuns.some((r) => r.text.length > 0)
			if (!hasAnyText && paragraphs.length > 0) {
				curRuns = []
				return
			}
			paragraphs.push({
				id: detId(`idml-p-${idmlStoryId}`, String(pIdx++)),
				...(mappedPsId ? { paragraphStyleId: mappedPsId } : {}),
				...(Object.keys(pOverrides).length > 0 ? { overrides: { ...pOverrides } } : {}),
				runs: curRuns.length > 0 ? curRuns : [{ text: '' }]
			})
			curRuns = []
		}

		const charRanges = findChildren(pRange, 'CharacterStyleRange')
		for (const cRange of charRanges) {
			const rawCs = getAttr(cRange, 'AppliedCharacterStyle')
			const mappedCsId = rawCs ? charStyleIdMap.get(rawCs) : undefined

			const cOverrides: Partial<Omit<CharacterStyleDef, 'id' | 'name'>> = {}
			const ptSizeAttr = getAttr(cRange, 'PointSize')
			if (ptSizeAttr !== undefined) {
				cOverrides.fontSize = Math.max(6, Math.round(parseNum(ptSizeAttr, 12) * ptToPxScale))
			}
			const fillColorHex = resolveSwatchHex(getAttr(cRange, 'FillColor'), swatchMap)
			if (fillColorHex) cOverrides.color = fillColorHex
			const fontStyle = (getAttr(cRange, 'FontStyle') ?? '').toLowerCase()
			if (
				fontStyle.includes('bold') ||
				fontStyle.includes('black') ||
				fontStyle.includes('heavy')
			) {
				cOverrides.fontWeight = 700
			} else if (fontStyle.includes('semibold') || fontStyle.includes('medium')) {
				cOverrides.fontWeight = 600
			}
			if (fontStyle.includes('italic') || fontStyle.includes('oblique')) {
				cOverrides.italic = true
			}
			const appliedFont = getPropertyText(cRange, 'AppliedFont')
			if (appliedFont) cOverrides.fontFamily = appliedFont
			if (parseBool(getAttr(cRange, 'Underline'), false)) cOverrides.underline = true
			if (parseBool(getAttr(cRange, 'StrikeThru'), false)) cOverrides.strikethrough = true
			if ((getAttr(cRange, 'Capitalization') ?? '').toLowerCase().includes('allcaps')) {
				cOverrides.allCaps = true
			}

			for (const child of cRange.children) {
				if (child.localName === 'Content') {
					// Handle literal U+2028/U+2029 line/paragraph separators cleanly
					const txt = textContent(child)
						.replace(/\u2029/g, '\n')
						.replace(/\u2028/g, '\n')
					if (txt) {
						curRuns.push({
							text: txt,
							...(mappedCsId ? { charStyleId: mappedCsId } : {}),
							...(Object.keys(cOverrides).length > 0 ? { overrides: { ...cOverrides } } : {})
						})
					}
				} else if (child.localName === 'Br') {
					flushParagraph()
				} else if (child.localName === 'Table') {
					tables.push(parseIdmlTable(child, swatchMap, ptToPxScale))
				}
			}
		}

		if (curRuns.length > 0) {
			flushParagraph()
		}
	}

	return { idmlStoryId, paragraphs, tables }
}

interface ParsedPageGeom {
	idmlPageId: string
	name: string
	appliedMasterIdml: string | null
	spreadBounds: { minX: number; minY: number; maxX: number; maxY: number }
	widthPx: number
	heightPx: number
	marginsMm?: EdgeInsetsMm
	columns?: number
	columnGutterMm?: number
	artboardId: string
}

interface PendingTextFrameRecord {
	idmlFrameId: string
	layerId: string
	parentStoryIdml: string
	prevFrameIdml: string | null
	nextFrameIdml: string | null
}

/**
 * Parses an Adobe InDesign `.idml` package (`Uint8Array` ZIP bytes) directly into a full native
 * ImageLab `StudioDocument` with Facing Spreads, Master Pages, Swatches, Paragraph/Character
 * Styles, Threaded Stories, Vector Paths, Editorial Tables, Text Wrap, and Picture Frames.
 */
export function parseIdmlPackage(
	bytes: Uint8Array,
	sourceFileName: string,
	opts?: { dpi?: number }
): IdmlImportPreviewResult {
	const dpi = Math.max(72, Math.min(600, Math.round(opts?.dpi ?? 150)))
	const ptToPxScale = dpi / 72
	const warnings: string[] = []
	const missingLinks: IdmlMissingLink[] = []

	let zipEntries: Record<string, Uint8Array>
	try {
		zipEntries = unzipSync(bytes)
	} catch (err) {
		throw new Error(
			`Unable to unzip IDML package (${err instanceof Error ? err.message : String(err)})`
		)
	}

	// Build normalized entry map with path traversal rejection
	const files = new Map<string, Uint8Array>()
	for (const [rawPath, data] of Object.entries(zipEntries)) {
		const norm = normalizeZipPath(rawPath)
		if (norm) files.set(norm, data)
	}

	const readXmlFile = (relPath: string): XmlNode | null => {
		const norm = normalizeZipPath(relPath)
		if (!norm) return null
		const raw = safeDecodeUtf8(files.get(norm))
		return raw ? parseXml(raw) : null
	}

	// 1. Parse designmap.xml to discover referenced resources, spreads, masters & stories
	const designMapRoot = readXmlFile('designmap.xml')
	if (!designMapRoot) {
		throw new Error('Invalid IDML package: missing designmap.xml')
	}

	const collectSrcPaths = (localTag: string, folderPrefix: string): string[] => {
		const paths: string[] = []
		for (const node of findAll(designMapRoot, localTag)) {
			const src = getAttr(node, 'src')
			const norm = src ? normalizeZipPath(src) : null
			if (norm && files.has(norm)) paths.push(norm)
		}
		if (paths.length === 0) {
			for (const key of files.keys()) {
				if (key.startsWith(folderPrefix) && key.toLowerCase().endsWith('.xml')) {
					paths.push(key)
				}
			}
			paths.sort()
		}
		return paths
	}

	const prefsPaths = collectSrcPaths('Preferences', 'Resources/Preferences')
	const graphicPaths = collectSrcPaths('Graphic', 'Resources/Graphic')
	const stylesPaths = collectSrcPaths('Styles', 'Resources/Styles')
	const masterPaths = collectSrcPaths('MasterSpread', 'MasterSpreads/')
	const spreadPaths = collectSrcPaths('Spread', 'Spreads/')
	const storyPaths = collectSrcPaths('Story', 'Stories/')

	// 2. Parse Resources/Preferences.xml -> PrintDocSettings + default page size
	let pageWidthPt = 595.28 // A4 fallback
	let pageHeightPt = 841.89
	let facingPages = false
	let startPageNumber = 1
	let bleedMm: EdgeInsetsMm = { top: 0, bottom: 0, inside: 0, outside: 0 }
	let slugMm: EdgeInsetsMm = { top: 0, bottom: 0, inside: 0, outside: 0 }
	let defaultMarginsMm: EdgeInsetsMm = { top: 14, bottom: 16, inside: 16, outside: 14 }
	let defaultColumns = 1
	let defaultColumnGutterMm = 4
	let baselineEnabled = false
	let baselineStartMm = 14
	let baselineIncrementPt = 12

	for (const pPath of prefsPaths) {
		const prefXml = readXmlFile(pPath)
		if (!prefXml) continue
		const docPref = findAll(prefXml, 'DocumentPreference')[0]
		if (docPref) {
			pageWidthPt = Math.max(72, parseNum(getAttr(docPref, 'PageWidth'), pageWidthPt))
			pageHeightPt = Math.max(72, parseNum(getAttr(docPref, 'PageHeight'), pageHeightPt))
			facingPages = parseBool(getAttr(docPref, 'FacingPages'), facingPages)
			startPageNumber = Math.max(1, Math.round(parseNum(getAttr(docPref, 'StartPageNumber'), 1)))
			bleedMm = {
				top: Math.max(
					0,
					Math.round(parseNum(getAttr(docPref, 'DocumentBleedTopOffset'), 0) * PT_TO_MM * 10) / 10
				),
				bottom: Math.max(
					0,
					Math.round(parseNum(getAttr(docPref, 'DocumentBleedBottomOffset'), 0) * PT_TO_MM * 10) /
						10
				),
				inside: Math.max(
					0,
					Math.round(
						parseNum(getAttr(docPref, 'DocumentBleedInsideOrLeftOffset'), 0) * PT_TO_MM * 10
					) / 10
				),
				outside: Math.max(
					0,
					Math.round(
						parseNum(getAttr(docPref, 'DocumentBleedOutsideOrRightOffset'), 0) * PT_TO_MM * 10
					) / 10
				)
			}
			slugMm = {
				top: Math.max(
					0,
					Math.round(parseNum(getAttr(docPref, 'SlugTopOffset'), 0) * PT_TO_MM * 10) / 10
				),
				bottom: Math.max(
					0,
					Math.round(parseNum(getAttr(docPref, 'SlugBottomOffset'), 0) * PT_TO_MM * 10) / 10
				),
				inside: Math.max(
					0,
					Math.round(parseNum(getAttr(docPref, 'SlugInsideOrLeftOffset'), 0) * PT_TO_MM * 10) / 10
				),
				outside: Math.max(
					0,
					Math.round(parseNum(getAttr(docPref, 'SlugRightOrOutsideOffset'), 0) * PT_TO_MM * 10) / 10
				)
			}
		}
		const marginPref = findAll(prefXml, 'MarginPreference')[0]
		if (marginPref) {
			defaultMarginsMm = {
				top: Math.max(0, Math.round(parseNum(getAttr(marginPref, 'Top'), 36) * PT_TO_MM * 10) / 10),
				bottom: Math.max(
					0,
					Math.round(parseNum(getAttr(marginPref, 'Bottom'), 36) * PT_TO_MM * 10) / 10
				),
				inside: Math.max(
					0,
					Math.round(parseNum(getAttr(marginPref, 'Left'), 36) * PT_TO_MM * 10) / 10
				),
				outside: Math.max(
					0,
					Math.round(parseNum(getAttr(marginPref, 'Right'), 36) * PT_TO_MM * 10) / 10
				)
			}
			defaultColumns = Math.max(
				1,
				Math.min(24, Math.round(parseNum(getAttr(marginPref, 'ColumnCount'), 1)))
			)
			defaultColumnGutterMm = Math.max(
				0,
				Math.round(parseNum(getAttr(marginPref, 'ColumnGutter'), 12) * PT_TO_MM * 10) / 10
			)
		}
		const gridPref = findAll(prefXml, 'GridPreference')[0]
		if (gridPref) {
			baselineEnabled = parseBool(getAttr(gridPref, 'BaselineGridShown'), false)
			baselineStartMm = Math.max(
				0,
				Math.round(parseNum(getAttr(gridPref, 'BaselineStart'), 36) * PT_TO_MM * 10) / 10
			)
			baselineIncrementPt = Math.max(
				4,
				Math.round(parseNum(getAttr(gridPref, 'BaselineDivision'), 12) * 10) / 10
			)
		}
	}

	const printSettings: PrintDocSettings = createDefaultPrintSettings({
		facingPages,
		startPageNumber,
		rulerUnit: 'mm',
		bleedMm,
		slugMm,
		defaultMarginsMm,
		defaultColumns,
		defaultColumnGutterMm,
		baselineGrid: {
			enabled: baselineEnabled,
			startMm: baselineStartMm,
			incrementPt: baselineIncrementPt,
			relativeTo: 'page'
		},
		showMargins: true,
		showBleed: bleedMm.top > 0 || bleedMm.bottom > 0 || bleedMm.inside > 0 || bleedMm.outside > 0,
		showBaselineGrid: baselineEnabled
	})

	// 3. Parse Resources/Graphic.xml -> Swatch lookup map & global BrandKit swatches
	const swatchMap = new Map<string, string>()
	swatchMap.set('Color/Black', '#1e1713')
	swatchMap.set('Color/Paper', '#ffffff')
	swatchMap.set('Color/Registration', '#000000')
	const brandSwatches: BrandSwatch[] = []
	const seenHex = new Set<string>()

	for (const gPath of graphicPaths) {
		const gXml = readXmlFile(gPath)
		if (!gXml) continue
		for (const colorNode of findAll(gXml, 'Color')) {
			const self = getAttr(colorNode, 'Self') ?? ''
			const rawName = getAttr(colorNode, 'Name') ?? self
			const hex = parseColorHexFromIdml(colorNode)
			if (!hex) continue
			if (self) swatchMap.set(self, hex)
			const shortName = rawName
				.replace(/^Color\//, '')
				.replace(/\$ID\//g, '')
				.trim()
			if (shortName) swatchMap.set(shortName, hex)

			// Add user/brand swatches (skip built-in Registration/Paper boilerplate duplicates)
			const isSystemBoilerplate = /^(registration|paper|none)$/i.test(shortName)
			if (!isSystemBoilerplate && !seenHex.has(`${shortName}:${hex}`)) {
				seenHex.add(`${shortName}:${hex}`)
				brandSwatches.push({
					id: detId('idml-sw', String(brandSwatches.length)),
					name: shortName || `Swatch ${brandSwatches.length + 1}`,
					hex,
					isGlobal: true
				})
			}
		}
	}

	// 4. Parse Resources/Styles.xml -> ParagraphStyleDef[] & CharacterStyleDef[]
	const paragraphStyles: ParagraphStyleDef[] = []
	const characterStyles: CharacterStyleDef[] = []
	const paraStyleIdMap = new Map<string, string>()
	const charStyleIdMap = new Map<string, string>()
	const brandFonts = new Set<string>()

	for (const sPath of stylesPaths) {
		const sXml = readXmlFile(sPath)
		if (!sXml) continue

		for (const psNode of findAll(sXml, 'ParagraphStyle')) {
			const self = getAttr(psNode, 'Self') ?? ''
			const name = cleanStyleName(
				getAttr(psNode, 'Name') ?? self,
				`Style ${paragraphStyles.length + 1}`
			)
			if (/no paragraph style/i.test(name)) continue
			const id = detId('idml-ps', String(paragraphStyles.length))
			if (self) paraStyleIdMap.set(self, id)

			const fontFamily = getPropertyText(psNode, 'AppliedFont') ?? 'Libre Baskerville'
			if (fontFamily) brandFonts.add(fontFamily)
			const ptSize = parseNum(getAttr(psNode, 'PointSize'), 12)
			const fontSizePx = Math.max(8, Math.round(ptSize * ptToPxScale))
			const leadingRaw = getPropertyText(psNode, 'Leading') ?? getAttr(psNode, 'Leading')
			const leadingPt = parseNum(leadingRaw, ptSize * 1.35)
			const lineHeight = Math.max(
				0.9,
				Math.min(3, Math.round((leadingPt / Math.max(1, ptSize)) * 100) / 100)
			)
			const fontStyle = (getAttr(psNode, 'FontStyle') ?? '').toLowerCase()
			const fontWeight =
				fontStyle.includes('bold') || fontStyle.includes('black')
					? 700
					: fontStyle.includes('semibold') || fontStyle.includes('medium')
						? 600
						: 400
			const italic = fontStyle.includes('italic') || fontStyle.includes('oblique')
			const color = resolveSwatchHex(getAttr(psNode, 'FillColor'), swatchMap) ?? '#221b16'

			paragraphStyles.push({
				id,
				name,
				align: mapJustification(getAttr(psNode, 'Justification')),
				fontFamily,
				fontWeight,
				italic,
				fontSize: fontSizePx,
				lineHeight,
				color,
				letterSpacing:
					Math.round(parseNum(getAttr(psNode, 'Tracking'), 0) * 0.01 * fontSizePx * 10) / 10,
				spaceBeforePx: Math.round(parseNum(getAttr(psNode, 'SpaceBefore'), 0) * ptToPxScale),
				spaceAfterPx: Math.round(parseNum(getAttr(psNode, 'SpaceAfter'), 4) * ptToPxScale),
				firstLineIndentPx: Math.round(
					parseNum(getAttr(psNode, 'FirstLineIndent'), 0) * ptToPxScale
				),
				leftIndentPx: Math.round(parseNum(getAttr(psNode, 'LeftIndent'), 0) * ptToPxScale),
				rightIndentPx: Math.round(parseNum(getAttr(psNode, 'RightIndent'), 0) * ptToPxScale),
				dropCapLines: Math.max(0, Math.round(parseNum(getAttr(psNode, 'DropCapLines'), 0))),
				dropCapChars: Math.max(0, Math.round(parseNum(getAttr(psNode, 'DropCapCharacters'), 0))),
				alignToBaselineGrid: parseBool(getAttr(psNode, 'AlignToBaseline'), false),
				hyphenate: parseBool(getAttr(psNode, 'Hyphenation'), true),
				listKind: 'none'
			})
		}

		for (const csNode of findAll(sXml, 'CharacterStyle')) {
			const self = getAttr(csNode, 'Self') ?? ''
			const name = cleanStyleName(
				getAttr(csNode, 'Name') ?? self,
				`Char ${characterStyles.length + 1}`
			)
			if (/no character style/i.test(name)) continue
			const id = detId('idml-cs', String(characterStyles.length))
			if (self) charStyleIdMap.set(self, id)

			const fontFamily = getPropertyText(csNode, 'AppliedFont')
			if (fontFamily) brandFonts.add(fontFamily)
			const fontStyle = (getAttr(csNode, 'FontStyle') ?? '').toLowerCase()
			const ptAttr = getAttr(csNode, 'PointSize')
			const fillHex = resolveSwatchHex(getAttr(csNode, 'FillColor'), swatchMap)

			characterStyles.push({
				id,
				name,
				...(fontFamily ? { fontFamily } : {}),
				...(fontStyle.includes('bold') ? { fontWeight: 700 } : {}),
				...(fontStyle.includes('italic') || fontStyle.includes('oblique') ? { italic: true } : {}),
				...(ptAttr !== undefined
					? { fontSize: Math.max(6, Math.round(parseNum(ptAttr, 12) * ptToPxScale)) }
					: {}),
				...(fillHex ? { color: fillHex } : {}),
				...(parseBool(getAttr(csNode, 'Underline'), false) ? { underline: true } : {}),
				...(parseBool(getAttr(csNode, 'StrikeThru'), false) ? { strikethrough: true } : {})
			})
		}
	}

	const finalParagraphStyles =
		paragraphStyles.length > 0 ? paragraphStyles : [...DEFAULT_PARAGRAPH_STYLES]
	const finalCharacterStyles =
		characterStyles.length > 0 ? characterStyles : [...DEFAULT_CHARACTER_STYLES]

	// 5. Parse Stories/Story_*.xml
	const parsedStories = new Map<string, ParsedStoryBundle>()
	for (const stPath of storyPaths) {
		const stXml = readXmlFile(stPath)
		if (!stXml) continue
		const parsed = parseStoryXml(stXml, paraStyleIdMap, charStyleIdMap, swatchMap, ptToPxScale)
		if (parsed) parsedStories.set(parsed.idmlStoryId, parsed)
	}

	// Shared item converter for both MasterSpreads and document Spreads
	let vectorCount = 0
	let tableCount = 0
	let embeddedImageCount = 0
	let itemCounter = 0

	const convertSpreadItems = (
		container: XmlNode,
		parentMatrix: Matrix2D,
		pages: ParsedPageGeom[],
		resolvePlacement: (spreadBounds: {
			minX: number
			minY: number
			maxX: number
			maxY: number
		}) => {
			originXPt: number
			originYPt: number
			deskX: number
			deskY: number
			pageNumber: number
		},
		outLayers: Layer[],
		textFrameRecords: PendingTextFrameRecord[],
		isMasterContext: boolean
	) => {
		for (const child of container.children) {
			const tag = child.localName
			if (tag === 'Group') {
				const gm = multiplyMatrix(parentMatrix, parseItemTransform(getAttr(child, 'ItemTransform')))
				convertSpreadItems(
					child,
					gm,
					pages,
					resolvePlacement,
					outLayers,
					textFrameRecords,
					isMasterContext
				)
				continue
			}

			if (
				tag !== 'TextFrame' &&
				tag !== 'Rectangle' &&
				tag !== 'Oval' &&
				tag !== 'Polygon' &&
				tag !== 'GraphicLine'
			) {
				continue
			}

			const itemSelf = getAttr(child, 'Self') ?? `item-${itemCounter++}`
			const itemMatrix = multiplyMatrix(
				parentMatrix,
				parseItemTransform(getAttr(child, 'ItemTransform'))
			)
			const visible = parseBool(getAttr(child, 'Visible'), true)
			const locked = parseBool(getAttr(child, 'Locked'), false)
			const itemLabel = getAttr(child, 'Name')
				?.replace(/\$ID\//g, '')
				.trim()

			// Opacity from TransparencySetting > BlendingSetting
			const transSetting = findChild(child, 'TransparencySetting')
			const blendSetting = findChild(transSetting, 'BlendingSetting')
			const opacity = Math.max(
				0,
				Math.min(1, parseNum(getAttr(blendSetting, 'Opacity'), 100) / 100)
			)

			// Compute spread-space bounds from PathGeometry or GeometricBounds
			const tmpPathProbe = parseIdmlPathGeometry(child, itemMatrix, 0, 0, ptToPxScale, itemSelf)
			const rawGeoBounds = parseGeometricBounds(getAttr(child, 'GeometricBounds'))
			const spreadBounds =
				tmpPathProbe?.spreadBounds ??
				(rawGeoBounds ? transformBoundsToSpread(rawGeoBounds, itemMatrix) : null)
			if (!spreadBounds) continue

			const placed = resolvePlacement(spreadBounds)
			const localX = Math.round((spreadBounds.minX - placed.originXPt) * ptToPxScale)
			const localY = Math.round((spreadBounds.minY - placed.originYPt) * ptToPxScale)
			const widthPx = Math.max(8, Math.round((spreadBounds.maxX - spreadBounds.minX) * ptToPxScale))
			const heightPx = Math.max(
				8,
				Math.round((spreadBounds.maxY - spreadBounds.minY) * ptToPxScale)
			)
			const textWrap = parseTextWrapSpec(child, ptToPxScale)

			// A) TextFrame -> Threaded StoryFrame (or Master Text Layer / Embedded Table)
			if (tag === 'TextFrame') {
				const parentStoryIdml = getAttr(child, 'ParentStory') ?? ''
				const storyBundle = parsedStories.get(parentStoryIdml)
				const tfPref = findChild(child, 'TextFramePreference')
				const columns = Math.max(
					1,
					Math.min(12, Math.round(parseNum(getAttr(tfPref, 'TextColumnCount'), 1)))
				)
				const gutterPx = Math.max(
					0,
					Math.round(parseNum(getAttr(tfPref, 'TextColumnGutter'), 12) * ptToPxScale)
				)
				const insetRaw = getPropertyText(tfPref ?? child, 'InsetSpacing')
				const insets = insetRaw
					? insetRaw.split(/\s+/).map((v) => Math.max(0, Math.round(parseNum(v, 0) * ptToPxScale)))
					: [0, 0, 0, 0]
				const verticalAlign = mapVerticalAlign(getAttr(tfPref, 'VerticalJustification'))

				// If story holds an embedded Table, materialize it as a native Editorial Table layer!
				if (storyBundle && storyBundle.tables.length > 0 && !isMasterContext) {
					for (const tblSpec of storyBundle.tables) {
						tableCount++
						const dims = computeTableDimensions(tblSpec)
						const scene = buildVectorSceneFromTableSpec(tblSpec)
						outLayers.push({
							id: makeId('layer'),
							name: itemLabel || `Table ${tableCount}`,
							kind: 'svg',
							visible,
							locked,
							opacity,
							blendMode: 'normal',
							x: placed.deskX + localX,
							y: placed.deskY + localY,
							width: dims.width,
							height: dims.height,
							scaleX: 1,
							scaleY: 1,
							rotation: 0,
							zDepth: 0.5,
							svgMarkup: serializeVectorSceneToSvg(scene),
							vectorScene: scene,
							tableSpec: tblSpec,
							...(textWrap ? { textWrap } : {}),
							maskInverted: false,
							maskFeather: 0,
							adjustments: { ...DEFAULT_ADJUSTMENTS },
							perception: {}
						})
					}
					// If story has no other non-empty text alongside table, skip empty story frame
					const hasText = storyBundle.paragraphs.some((p) =>
						p.runs.some((r) => r.text.trim().length > 0)
					)
					if (!hasText) continue
				}

				if (isMasterContext) {
					// Master Page text frames materialize as MasterLayer `kind: 'text'` so `{{page}}` tokens resolve live!
					const plain =
						storyBundle?.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') ?? ''
					const firstP = storyBundle?.paragraphs[0]
					const firstPs = firstP?.paragraphStyleId
						? finalParagraphStyles.find((ps) => ps.id === firstP.paragraphStyleId)
						: undefined
					const firstRun = firstP?.runs[0]
					const fontSize = Math.max(
						9,
						Math.round(firstRun?.overrides?.fontSize ?? firstPs?.fontSize ?? 12 * ptToPxScale)
					)
					const masterLayer: MasterLayer = {
						id: makeId('ml'),
						name: itemLabel || (plain.includes('{{page}}') ? 'Page Folio' : 'Master Text'),
						kind: 'text',
						visible,
						locked,
						opacity,
						blendMode: 'normal',
						x: placed.deskX + localX,
						y: placed.deskY + localY,
						width: widthPx,
						height: heightPx,
						scaleX: 1,
						scaleY: 1,
						rotation: 0,
						zDepth: 0.5,
						textStyle: {
							text: plain || '{{page}}',
							fontFamily: firstRun?.overrides?.fontFamily ?? firstPs?.fontFamily ?? 'Raleway',
							fontSize,
							fontWeight: firstRun?.overrides?.fontWeight ?? firstPs?.fontWeight ?? 500,
							italic: Boolean(firstRun?.overrides?.italic ?? firstPs?.italic),
							color: firstRun?.overrides?.color ?? firstPs?.color ?? '#221b16',
							align:
								firstPs?.align === 'center' || firstPs?.align === 'right' ? firstPs.align : 'left',
							letterSpacing: firstPs?.letterSpacing ?? 0,
							lineHeight: firstPs?.lineHeight ?? 1.25,
							shadowColor: 'rgba(0,0,0,0)',
							shadowBlur: 0,
							shadowOffsetX: 0,
							shadowOffsetY: 0
						},
						maskInverted: false,
						maskFeather: 0,
						adjustments: { ...DEFAULT_ADJUSTMENTS },
						perception: {},
						masterPlacement: 'above'
					}
					outLayers.push(masterLayer)
					continue
				}

				const layerId = makeId('layer')
				const prevFrameIdml = getAttr(child, 'PreviousTextFrame')
				const nextFrameIdml = getAttr(child, 'NextTextFrame')
				textFrameRecords.push({
					idmlFrameId: itemSelf,
					layerId,
					parentStoryIdml,
					prevFrameIdml: prevFrameIdml && prevFrameIdml !== 'n' ? prevFrameIdml : null,
					nextFrameIdml: nextFrameIdml && nextFrameIdml !== 'n' ? nextFrameIdml : null
				})

				outLayers.push({
					id: layerId,
					name: itemLabel || `Text Frame ${textFrameRecords.length}`,
					kind: 'text',
					visible,
					locked,
					opacity,
					blendMode: 'normal',
					x: placed.deskX + localX,
					y: placed.deskY + localY,
					width: widthPx,
					height: heightPx,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					storyFrame: createDefaultStoryFrameSpec(parentStoryIdml || layerId, {
						columns,
						gutterPx,
						insetTopPx: insets[0] ?? 0,
						insetLeftPx: insets[1] ?? insets[0] ?? 0,
						insetBottomPx: insets[2] ?? insets[0] ?? 0,
						insetRightPx: insets[3] ?? insets[1] ?? insets[0] ?? 0,
						verticalAlign,
						ignoreTextWrap: parseBool(getAttr(tfPref, 'IgnoreWrap'), false)
					}),
					...(textWrap ? { textWrap } : {}),
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				})
				continue
			}

			// B) Placed Image / PDF / EPS inside Frame -> PictureFrameSpec + Link Tracking!
			const placedGraphic =
				findChild(child, 'Image') ?? findChild(child, 'PDF') ?? findChild(child, 'EPS')
			if (placedGraphic) {
				const linkNode = findChild(placedGraphic, 'Link')
				const linkUri = getAttr(linkNode, 'LinkResourceURI') ?? ''
				const linkFileName = linkUri ? extractLinkFileName(linkUri) : 'embedded-image.png'

				// Check if IDML embeds inline base64 preview/content or zip entry
				const props = findChild(placedGraphic, 'Properties')
				const contentsNode = findChild(props, 'Contents')
				const embeddedB64 = contentsNode ? textContent(contentsNode).replace(/\s+/g, '') : ''
				let srcDataUrl: string | undefined
				if (embeddedB64.length > 64) {
					const mime = embeddedB64.startsWith('/9j/')
						? 'image/jpeg'
						: embeddedB64.startsWith('iVBOR')
							? 'image/png'
							: 'image/jpeg'
					srcDataUrl = `data:${mime};base64,${embeddedB64}`
					embeddedImageCount++
				}

				const frameShape: PictureFrameShape =
					tag === 'Oval' ? 'ellipse' : tag === 'Polygon' ? 'polygon' : 'rect'
				const strokeHex = resolveSwatchHex(getAttr(child, 'StrokeColor'), swatchMap)
				const strokeWidthPt = parseNum(getAttr(child, 'StrokeWeight'), 0)

				const layerId = makeId('layer')
				if (!srcDataUrl) {
					missingLinks.push({
						layerId,
						fileName: linkFileName,
						uri: linkUri,
						pageNumber: placed.pageNumber,
						width: widthPx,
						height: heightPx
					})
				}

				const frameLayer: Layer = {
					id: layerId,
					name: itemLabel || stripFileExtension(linkFileName) || 'Picture Frame',
					kind: 'raster',
					visible,
					locked,
					opacity,
					blendMode: 'normal',
					x: placed.deskX + localX,
					y: placed.deskY + localY,
					width: widthPx,
					height: heightPx,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					...(srcDataUrl ? { srcDataUrl } : {}),
					frameSpec: createDefaultPictureFrameSpec({
						shape: frameShape,
						emptyPlaceholder: !srcDataUrl,
						fitMode: 'fill-proportional',
						...(strokeHex && strokeWidthPt > 0
							? {
									strokeColor: strokeHex,
									strokeWidth: Math.max(1, Math.round(strokeWidthPt * ptToPxScale * 10) / 10)
								}
							: {})
					}),
					...(textWrap ? { textWrap } : {}),
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				if (isMasterContext) {
					;(frameLayer as MasterLayer).masterPlacement = 'behind'
				}
				outLayers.push(frameLayer)
				continue
			}

			// C) Vector Shape / Path (Rectangle, Oval, Polygon, GraphicLine) -> Native VectorScene!
			const fillHex = resolveSwatchHex(getAttr(child, 'FillColor'), swatchMap)
			const strokeHex = resolveSwatchHex(getAttr(child, 'StrokeColor'), swatchMap)
			const strokeWeightPt = parseNum(getAttr(child, 'StrokeWeight'), strokeHex ? 1 : 0)
			if (!fillHex && (!strokeHex || strokeWeightPt <= 0)) {
				// Empty non-printing graphic box -> skip
				continue
			}

			const parsedPath = parseIdmlPathGeometry(
				child,
				itemMatrix,
				placed.originXPt,
				placed.originYPt,
				ptToPxScale,
				itemSelf
			)
			const pathSpec =
				parsedPath?.pathSpec ?? buildRectPathSpec(localX, localY, widthPx, heightPx, itemSelf)

			const fills: VectorFillEntry[] = fillHex
				? [
						{
							id: detId(`idml-f-${itemSelf}`, '0'),
							visible: true,
							paint: { kind: 'solid', color: fillHex },
							opacity: Math.max(0, Math.min(1, parseNum(getAttr(child, 'FillTint'), 100) / 100)),
							blendMode: 'normal'
						}
					]
				: []
			const strokes: VectorStrokeEntry[] =
				strokeHex && strokeWeightPt > 0
					? [
							{
								id: detId(`idml-s-${itemSelf}`, '0'),
								visible: true,
								paint: { kind: 'solid', color: strokeHex },
								width: Math.max(0.5, strokeWeightPt * ptToPxScale),
								opacity: Math.max(
									0,
									Math.min(1, parseNum(getAttr(child, 'StrokeTint'), 100) / 100)
								),
								blendMode: 'normal',
								align: 'center',
								cap: 'butt',
								join: 'miter',
								miterLimit: 4
							}
						]
					: []

			if (!isMasterContext) vectorCount++
			const appearance: VectorAppearance = { fills, strokes, effects: [] }
			const pathNodeId = detId(`idml-vn-${itemSelf}`, '0')
			const rootId = detId(`idml-vr-${itemSelf}`, '0')
			const pathNode: VectorPathNode = {
				id: pathNodeId,
				type: 'path',
				name: itemLabel || `${tag} ${vectorCount}`,
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				transform: IDENTITY_MATRIX,
				path: pathSpec,
				appearance
			}
			const rootGroup: VectorGroupNode = {
				id: rootId,
				type: 'group',
				name: pathNode.name,
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				transform: IDENTITY_MATRIX,
				children: [pathNode],
				isClippingGroup: false,
				isolated: false
			}
			const sceneW = Math.max(64, widthPx)
			const sceneH = Math.max(64, heightPx)
			const rawScene: VectorScene = {
				version: 1,
				viewBox: { x: 0, y: 0, width: sceneW, height: sceneH },
				root: rootGroup,
				sourceKind: 'svg-import'
			}

			const baseLayer: Layer = {
				id: makeId('layer'),
				name: pathNode.name,
				kind: 'svg',
				visible,
				locked,
				opacity,
				blendMode: 'normal',
				x: placed.deskX,
				y: placed.deskY,
				width: sceneW,
				height: sceneH,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: 0.5,
				...syncVectorSceneLayerFields(rawScene),
				...(textWrap ? { textWrap } : {}),
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {}
			}
			const reframed = reframeVectorSceneLayer(baseLayer, rawScene, 4)
			const finalVecLayer: Layer = { ...baseLayer, ...reframed }
			if (isMasterContext) {
				;(finalVecLayer as MasterLayer).masterPlacement = 'behind'
			}
			outLayers.push(finalVecLayer)
		}
	}

	// 6. Parse MasterSpreads/*.xml -> MasterPageDef[]
	const masterPages: MasterPageDef[] = []
	const masterIdMap = new Map<string, string>()

	for (const mPath of masterPaths) {
		const mXml = readXmlFile(mPath)
		if (!mXml) continue
		const msNode =
			findChild(mXml, 'MasterSpread') ?? (mXml.localName === 'MasterSpread' ? mXml : undefined)
		if (!msNode) continue
		const self = getAttr(msNode, 'Self') ?? makeId('idml-ms')
		const prefix =
			getAttr(msNode, 'NamePrefix')?.trim() || String.fromCharCode(65 + masterPages.length)
		const baseName = getAttr(msNode, 'BaseName')?.trim() || 'Master'
		const fullName = `${prefix}-${baseName}`

		const mPages: ParsedPageGeom[] = []
		for (const pNode of findChildren(msNode, 'Page')) {
			const gb = parseGeometricBounds(getAttr(pNode, 'GeometricBounds'))
			if (!gb) continue
			const pm = parseItemTransform(getAttr(pNode, 'ItemTransform'))
			const sb = transformBoundsToSpread(gb, pm)
			mPages.push({
				idmlPageId: getAttr(pNode, 'Self') ?? makeId('mp'),
				name: getAttr(pNode, 'Name') ?? prefix,
				appliedMasterIdml: null,
				spreadBounds: sb,
				widthPx: Math.max(64, Math.round((sb.maxX - sb.minX) * ptToPxScale)),
				heightPx: Math.max(64, Math.round((sb.maxY - sb.minY) * ptToPxScale)),
				artboardId: makeId('mp-ab')
			})
		}
		mPages.sort((a, b) => a.spreadBounds.minX - b.spreadBounds.minX)

		const masterFacing = mPages.length >= 2
		const singleW = mPages[0]?.widthPx ?? Math.round(pageWidthPt * ptToPxScale)
		const singleH = mPages[0]?.heightPx ?? Math.round(pageHeightPt * ptToPxScale)
		const masterOriginX = mPages[0]?.spreadBounds.minX ?? -pageWidthPt * (masterFacing ? 1 : 0.5)
		const masterOriginY = mPages[0]?.spreadBounds.minY ?? -pageHeightPt * 0.5

		const masterLayers: Layer[] = []
		convertSpreadItems(
			msNode,
			IDENTITY_MATRIX,
			mPages,
			() => ({
				originXPt: masterOriginX,
				originYPt: masterOriginY,
				deskX: 0,
				deskY: 0,
				pageNumber: 0
			}),
			masterLayers,
			[],
			true
		)

		const masterId = makeId('master')
		masterIdMap.set(self, masterId)
		masterPages.push({
			id: masterId,
			prefix,
			name: fullName,
			facing: masterFacing,
			width: masterFacing ? singleW * 2 : singleW,
			height: singleH,
			layers: masterLayers as MasterLayer[]
		})
	}

	// 7. Parse Spreads/*.xml -> First collect all Pages across spreads, arrange them, then place items!
	interface ParsedSpreadData {
		spreadNode: XmlNode
		pages: ParsedPageGeom[]
	}
	const parsedSpreads: ParsedSpreadData[] = []
	const rawArtboards: ArtboardSpec[] = []

	for (const spPath of spreadPaths) {
		const spXml = readXmlFile(spPath)
		if (!spXml) continue
		const spNode = findChild(spXml, 'Spread') ?? (spXml.localName === 'Spread' ? spXml : undefined)
		if (!spNode) continue

		const spPages: ParsedPageGeom[] = []
		for (const pNode of findChildren(spNode, 'Page')) {
			const gb = parseGeometricBounds(getAttr(pNode, 'GeometricBounds'))
			if (!gb) continue
			const pm = parseItemTransform(getAttr(pNode, 'ItemTransform'))
			const sb = transformBoundsToSpread(gb, pm)
			const mPref = findChild(pNode, 'MarginPreference')
			const pageMargins: EdgeInsetsMm | undefined = mPref
				? {
						top: Math.max(0, Math.round(parseNum(getAttr(mPref, 'Top'), 36) * PT_TO_MM * 10) / 10),
						bottom: Math.max(
							0,
							Math.round(parseNum(getAttr(mPref, 'Bottom'), 36) * PT_TO_MM * 10) / 10
						),
						inside: Math.max(
							0,
							Math.round(parseNum(getAttr(mPref, 'Left'), 36) * PT_TO_MM * 10) / 10
						),
						outside: Math.max(
							0,
							Math.round(parseNum(getAttr(mPref, 'Right'), 36) * PT_TO_MM * 10) / 10
						)
					}
				: undefined
			const cols = mPref
				? Math.max(
						1,
						Math.min(24, Math.round(parseNum(getAttr(mPref, 'ColumnCount'), defaultColumns)))
					)
				: undefined
			const gutterMm = mPref
				? Math.max(0, Math.round(parseNum(getAttr(mPref, 'ColumnGutter'), 12) * PT_TO_MM * 10) / 10)
				: undefined
			const appliedMaster = getAttr(pNode, 'AppliedMaster')
			const artboardId = makeId('page')
			const wPx = Math.max(64, Math.round((sb.maxX - sb.minX) * ptToPxScale))
			const hPx = Math.max(64, Math.round((sb.maxY - sb.minY) * ptToPxScale))
			const pName = getAttr(pNode, 'Name')?.trim() || `${rawArtboards.length + 1}`

			const pg: ParsedPageGeom = {
				idmlPageId: getAttr(pNode, 'Self') ?? artboardId,
				name: `Page ${pName}`,
				appliedMasterIdml: appliedMaster && appliedMaster !== 'n' ? appliedMaster : null,
				spreadBounds: sb,
				widthPx: wPx,
				heightPx: hPx,
				...(pageMargins ? { marginsMm: pageMargins } : {}),
				...(cols !== undefined ? { columns: cols } : {}),
				...(gutterMm !== undefined ? { columnGutterMm: gutterMm } : {}),
				artboardId
			}
			spPages.push(pg)

			const mappedMasterId = pg.appliedMasterIdml
				? masterIdMap.get(pg.appliedMasterIdml)
				: undefined
			rawArtboards.push({
				id: artboardId,
				name: pg.name,
				x: 0,
				y: 0,
				width: wPx,
				height: hPx,
				backgroundColor: '#ffffff',
				...(mappedMasterId ? { masterPageId: mappedMasterId } : {}),
				...(pageMargins ? { marginsMm: pageMargins } : {}),
				...(cols !== undefined ? { columns: cols } : {}),
				...(gutterMm !== undefined ? { columnGutterMm: gutterMm } : {})
			})
		}

		if (spPages.length > 0) {
			parsedSpreads.push({ spreadNode: spNode, pages: spPages })
		}
	}

	if (rawArtboards.length === 0) {
		const wPx = Math.max(64, Math.round(pageWidthPt * ptToPxScale))
		const hPx = Math.max(64, Math.round(pageHeightPt * ptToPxScale))
		rawArtboards.push({
			id: makeId('page'),
			name: 'Page 1',
			x: 0,
			y: 0,
			width: wPx,
			height: hPx,
			backgroundColor: '#ffffff'
		})
		warnings.push(
			'No <Page> elements found in spreads; created a default page from DocumentPreference.'
		)
	}

	const firstPageW = rawArtboards[0]!.width
	const firstPageH = rawArtboards[0]!.height
	const createdBase = createCustomDocument({
		name: stripFileExtension(sourceFileName) || 'InDesign Publication',
		width: firstPageW,
		height: firstPageH,
		dpi,
		backgroundColor: '#ffffff'
	})
	const baseDoc: StudioDocument = {
		...createdBase,
		artboards: rawArtboards,
		printSettings
	}

	// Arrange pages into Facing Spreads or Single Pages BEFORE placing items so every item lands
	// directly at exact arranged desk coordinates (zero drift even on full-bleed artwork!)
	const arranged = arrangeEditorialPages(baseDoc, { facingPages, startPageNumber })
	const artboardById = new Map<string, ArtboardSpec>()
	const pageNumById = new Map<string, number>()
	arranged.artboards.forEach((ab, idx) => {
		artboardById.set(ab.id, ab)
		pageNumById.set(ab.id, startPageNumber + idx)
	})

	// 8. Convert all Spread items into native ImageLab Layers!
	const layers: Layer[] = []
	const textFrameRecords: PendingTextFrameRecord[] = []

	for (const sp of parsedSpreads) {
		convertSpreadItems(
			sp.spreadNode,
			IDENTITY_MATRIX,
			sp.pages,
			(spreadBounds) => {
				const cx = (spreadBounds.minX + spreadBounds.maxX) * 0.5
				const cy = (spreadBounds.minY + spreadBounds.maxY) * 0.5
				// Find page containing center point, or nearest page by center distance
				let owner = sp.pages[0]!
				let bestDist = Infinity
				for (const pg of sp.pages) {
					const sb = pg.spreadBounds
					if (cx >= sb.minX && cx <= sb.maxX && cy >= sb.minY && cy <= sb.maxY) {
						owner = pg
						break
					}
					const pcx = (sb.minX + sb.maxX) * 0.5
					const pcy = (sb.minY + sb.maxY) * 0.5
					const d = Math.hypot(cx - pcx, cy - pcy)
					if (d < bestDist) {
						bestDist = d
						owner = pg
					}
				}
				const ab = artboardById.get(owner.artboardId)!
				return {
					originXPt: owner.spreadBounds.minX,
					originYPt: owner.spreadBounds.minY,
					deskX: ab.x,
					deskY: ab.y,
					pageNumber: pageNumById.get(owner.artboardId) ?? 1
				}
			},
			layers,
			textFrameRecords,
			false
		)
	}

	// 9. Thread multi-frame Stories via PreviousTextFrame / NextTextFrame links!
	const framesByStory = new Map<string, PendingTextFrameRecord[]>()
	for (const rec of textFrameRecords) {
		const key = rec.parentStoryIdml || rec.layerId
		const list = framesByStory.get(key)
		if (list) list.push(rec)
		else framesByStory.set(key, [rec])
	}

	const stories: EditorialStory[] = []
	const layerStoryIdPatch = new Map<string, string>()

	for (const [idmlStoryId, recs] of framesByStory) {
		// Order frames strictly by PreviousTextFrame -> NextTextFrame chain!
		const byId = new Map<string, PendingTextFrameRecord>()
		for (const r of recs) byId.set(r.idmlFrameId, r)
		const ordered: PendingTextFrameRecord[] = []
		const visited = new Set<string>()

		const heads = recs.filter((r) => !r.prevFrameIdml || !byId.has(r.prevFrameIdml))
		const walkChain = (start: PendingTextFrameRecord) => {
			let cur: PendingTextFrameRecord | undefined = start
			while (cur && !visited.has(cur.idmlFrameId)) {
				visited.add(cur.idmlFrameId)
				ordered.push(cur)
				cur = cur.nextFrameIdml ? byId.get(cur.nextFrameIdml) : undefined
			}
		}
		for (const h of heads) walkChain(h)
		for (const r of recs) {
			if (!visited.has(r.idmlFrameId)) walkChain(r)
		}

		const storyId = makeId('story')
		const parsed = parsedStories.get(idmlStoryId)
		const paragraphs: StoryParagraph[] =
			parsed && parsed.paragraphs.length > 0
				? parsed.paragraphs
				: [{ id: detId(`idml-empty-${storyId}`, '0'), runs: [{ text: '' }] }]

		const firstText = paragraphs
			.flatMap((p) => p.runs)
			.map((r) => r.text)
			.join('')
			.trim()
		const storyTitle = firstText
			? firstText.slice(0, 32).replace(/\s+/g, ' ')
			: `Story ${stories.length + 1}`

		stories.push({
			id: storyId,
			name: storyTitle,
			paragraphs,
			frameLayerIds: ordered.map((r) => r.layerId)
		})
		for (const r of ordered) {
			layerStoryIdPatch.set(r.layerId, storyId)
		}
	}

	const finalLayers = layers.map((l) => {
		if (!l.storyFrame) return l
		const realStoryId = layerStoryIdPatch.get(l.id)
		return realStoryId ? { ...l, storyFrame: { ...l.storyFrame, storyId: realStoryId } } : l
	})

	const selectedLayerId = finalLayers[0]?.id ?? null
	const activeArtboardId = arranged.artboards[0]?.id ?? null
	const doc: StudioDocument = {
		...baseDoc,
		artboards: arranged.artboards,
		activeArtboardId,
		layers: finalLayers,
		selectedLayerId,
		masterPages,
		stories,
		paragraphStyles: finalParagraphStyles,
		characterStyles: finalCharacterStyles,
		brandKit: {
			swatches: brandSwatches.length > 0 ? brandSwatches : baseDoc.brandKit.swatches,
			fonts: brandFonts.size > 0 ? [...brandFonts] : baseDoc.brandKit.fonts
		},
		sourceFileName
	}
	doc.history = [
		{
			id: makeId('op'),
			label: `Import IDML (${arranged.artboards.length} pages)`,
			kind: 'import',
			timestamp: new Date().toISOString(),
			snapshot: {
				width: doc.width,
				height: doc.height,
				dpi: doc.dpi,
				aspectRatio: doc.aspectRatio,
				backgroundColor: doc.backgroundColor,
				layers: structuredClone(finalLayers),
				artboards: structuredClone(arranged.artboards),
				activeArtboardId,
				printSettings: structuredClone(printSettings),
				masterPages: structuredClone(masterPages),
				stories: structuredClone(stories),
				paragraphStyles: structuredClone(finalParagraphStyles),
				characterStyles: structuredClone(finalCharacterStyles),
				selectedLayerId,
				relight: structuredClone(doc.relight),
				depthFx: structuredClone(doc.depthFx)
			}
		}
	]
	doc.historyIndex = 0

	return {
		document: doc,
		stats: {
			pages: arranged.artboards.length,
			masters: masterPages.length,
			stories: stories.length,
			paragraphStyles: paragraphStyles.length,
			characterStyles: characterStyles.length,
			vectorShapes: vectorCount,
			tables: tableCount,
			linkedImages: missingLinks.length,
			embeddedImages: embeddedImageCount,
			swatches: brandSwatches.length
		},
		missingLinks,
		warnings
	}
}

export interface RelinkFileSource {
	name: string
	dataUrl: string
}

/**
 * Matches user-provided image files (e.g. from an InDesign Package `Links/` folder picker or
 * multi-file drop) by case-insensitive basename onto every missing Picture Frame layer.
 * Pure & DOM-free so both Browser, Tauri, and Node unit tests share identical logic!
 */
export function relinkIdmlImagesFromFiles(
	doc: StudioDocument,
	missingLinks: readonly IdmlMissingLink[],
	files: readonly RelinkFileSource[]
): {
	document: StudioDocument
	missingLinks: IdmlMissingLink[]
	relinkedCount: number
} {
	if (files.length === 0 || missingLinks.length === 0) {
		return { document: doc, missingLinks: [...missingLinks], relinkedCount: 0 }
	}

	// Index files by exact lowercase basename AND stem fallback (handles .tif/.psd -> .png proxies)
	const byExact = new Map<string, string>()
	const byStem = new Map<string, string>()
	for (const f of files) {
		const base = f.name.replace(/\\/g, '/').split('/').pop()?.trim().toLowerCase()
		if (!base) continue
		if (!byExact.has(base)) byExact.set(base, f.dataUrl)
		const stem = stripFileExtension(base).toLowerCase()
		if (stem && !byStem.has(stem)) byStem.set(stem, f.dataUrl)
	}

	const layerDataPatch = new Map<string, string>()
	let relinkedCount = 0

	const nextLinks = missingLinks.map((link) => {
		if (link.relinked) return link
		const targetBase = link.fileName.trim().toLowerCase()
		const targetStem = stripFileExtension(targetBase).toLowerCase()
		const matched = byExact.get(targetBase) ?? byStem.get(targetStem)
		if (!matched) return link
		layerDataPatch.set(link.layerId, matched)
		relinkedCount++
		return { ...link, relinked: true }
	})

	if (relinkedCount === 0) {
		return { document: doc, missingLinks: nextLinks, relinkedCount: 0 }
	}

	const nextLayers = doc.layers.map((layer) => {
		const dataUrl = layerDataPatch.get(layer.id)
		if (!dataUrl) return layer
		return {
			...layer,
			srcDataUrl: dataUrl,
			frameSpec: layer.frameSpec
				? { ...layer.frameSpec, emptyPlaceholder: false }
				: createDefaultPictureFrameSpec({ emptyPlaceholder: false })
		}
	})

	return {
		document: { ...doc, layers: nextLayers },
		missingLinks: nextLinks,
		relinkedCount
	}
}
