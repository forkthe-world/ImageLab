// Native Editorial Table Engine (VectorTableSpec -> VectorScene & HiDPI Canvas2D) (M3)
// ------------------------------------------------------------------------------------
// Description: Pure-TS parametric editorial table engine supporting cell merge/split (rowSpan /
// colSpan), add/delete rows & columns, interactive column/row resizing, Excel/Sheets CSV/TSV
// paste, 4 Zero-Purple Atelier themes (Écru Glass, Dark Glass, Editorial Hairline, Minimal Rules),
// Brand Kit accent sync, VectorScene export (SVG/PDF), and HiDPI multi-line cell rendering.

import { makeId } from '../id'
import type { BrandKit, VectorPathSpec } from '../types'
import { createCornerNode } from '../vectorPath'
import { IDENTITY_MATRIX } from '../vector/matrix2d'
import type {
	VectorAppearance,
	VectorNode,
	VectorPathNode,
	VectorScene,
	VectorTextNode
} from '../vector/vectorTypes'
import type { VectorTableCell, VectorTableSpec, VectorTableThemeId } from './editorialTypes'

export interface EditorialTableThemeDef {
	id: VectorTableThemeId
	label: string
	shortLabel: string
	isGlass: boolean
	isDark: boolean
	headerFill: string
	headerTextColor: string
	rowFillEven: string
	rowFillOdd: string
	textColor: string
	strokeColor: string
	strokeWidth: number
	outerBorderWidth: number
	backdropGlass: boolean
}

export const EDITORIAL_TABLE_THEMES: readonly EditorialTableThemeDef[] = [
	{
		id: 'atelier-ecru-glass',
		label: 'Atelier Écru Glass',
		shortLabel: 'Écru Glass',
		isGlass: true,
		isDark: false,
		headerFill: '#c4681e',
		headerTextColor: '#fdfbf7',
		rowFillEven: '#fbf8f3',
		rowFillOdd: '#f2ebe1',
		textColor: '#221b16',
		strokeColor: '#d4c8b9',
		strokeWidth: 1,
		outerBorderWidth: 1.5,
		backdropGlass: true
	},
	{
		id: 'atelier-dark-glass',
		label: 'Atelier Dark Glass',
		shortLabel: 'Dark Glass',
		isGlass: true,
		isDark: true,
		headerFill: '#c4681e',
		headerTextColor: '#fdfbf7',
		rowFillEven: '#241c17',
		rowFillOdd: '#1b1511',
		textColor: '#f4efe8',
		strokeColor: '#3d3027',
		strokeWidth: 1,
		outerBorderWidth: 1.5,
		backdropGlass: true
	},
	{
		id: 'editorial-hairline',
		label: 'Editorial Hairline',
		shortLabel: 'Editorial',
		isGlass: false,
		isDark: false,
		headerFill: '#f4efe8',
		headerTextColor: '#1e1713',
		rowFillEven: '#ffffff',
		rowFillOdd: '#ffffff',
		textColor: '#221b16',
		strokeColor: '#b9ac9c',
		strokeWidth: 0.75,
		outerBorderWidth: 1.75,
		backdropGlass: false
	},
	{
		id: 'minimal-rules',
		label: 'Minimal Rules',
		shortLabel: 'Minimal',
		isGlass: false,
		isDark: false,
		headerFill: '#2c231d',
		headerTextColor: '#f9f6f1',
		rowFillEven: '#ffffff',
		rowFillOdd: '#f7f3ec',
		textColor: '#221b16',
		strokeColor: '#ddd3c7',
		strokeWidth: 0.8,
		outerBorderWidth: 1,
		backdropGlass: false
	}
]

export function getTableThemeDef(themeId: VectorTableThemeId): EditorialTableThemeDef {
	return EDITORIAL_TABLE_THEMES.find((t) => t.id === themeId) ?? EDITORIAL_TABLE_THEMES[0]!
}

export function createDefaultTableSpec(overrides?: Partial<VectorTableSpec>): VectorTableSpec {
	const theme = getTableThemeDef(overrides?.themeId ?? 'atelier-ecru-glass')
	const starterRows: string[][] = [
		['Edition', 'Paper Stock', 'Binding', 'Print Run'],
		['Atelier No. 01', 'Munken Pure 120g', 'Smyth Sewn', '1,200'],
		['Atelier No. 02', 'Gmund Cotton 135g', 'Swiss Open', '1,500'],
		['Atelier No. 03', 'Arctic Volume 115g', 'Saddle Stitch', '2,000']
	]
	const rows = starterRows.length
	const cols = starterRows[0]!.length
	const cells: VectorTableCell[][] = starterRows.map((r, rIdx) =>
		r.map((text, cIdx) => ({
			text,
			align: cIdx === cols - 1 ? 'right' : 'left',
			valign: 'middle',
			fontWeight: rIdx === 0 ? 700 : 400
		}))
	)
	return {
		rows,
		cols,
		headerRows: 1,
		footerRows: 0,
		colWidths: [170, 175, 145, 110],
		rowHeights: [44, 38, 38, 38],
		cellPaddingX: 12,
		cellPaddingY: 8,
		fontFamily: 'Raleway',
		fontSize: 15,
		themeId: theme.id,
		headerFill: theme.headerFill,
		headerTextColor: theme.headerTextColor,
		rowFillEven: theme.rowFillEven,
		rowFillOdd: theme.rowFillOdd,
		textColor: theme.textColor,
		strokeColor: theme.strokeColor,
		strokeWidth: theme.strokeWidth,
		outerBorderWidth: theme.outerBorderWidth,
		backdropGlass: theme.backdropGlass,
		cells,
		...overrides
	}
}

export function computeTableDimensions(spec: VectorTableSpec): {
	width: number
	height: number
	colOffsets: number[]
	rowOffsets: number[]
} {
	const colOffsets: number[] = [0]
	let totalW = 0
	for (let c = 0; c < spec.cols; c++) {
		totalW += Math.max(24, spec.colWidths[c] ?? 120)
		colOffsets.push(totalW)
	}
	const rowOffsets: number[] = [0]
	let totalH = 0
	for (let r = 0; r < spec.rows; r++) {
		totalH += Math.max(20, spec.rowHeights[r] ?? 36)
		rowOffsets.push(totalH)
	}
	return {
		width: Math.max(48, Math.round(totalW)),
		height: Math.max(32, Math.round(totalH)),
		colOffsets,
		rowOffsets
	}
}

export function applyTableTheme(
	spec: VectorTableSpec,
	themeId: VectorTableThemeId,
	brandKit?: BrandKit
): VectorTableSpec {
	const theme = getTableThemeDef(themeId)
	const brandAccent = brandKit?.swatches[0]?.hex
	return {
		...spec,
		themeId: theme.id,
		headerFill:
			theme.id === 'editorial-hairline' ? theme.headerFill : (brandAccent ?? theme.headerFill),
		headerTextColor: theme.headerTextColor,
		rowFillEven: theme.rowFillEven,
		rowFillOdd: theme.rowFillOdd,
		textColor: theme.textColor,
		strokeColor: theme.strokeColor,
		strokeWidth: theme.strokeWidth,
		outerBorderWidth: theme.outerBorderWidth,
		backdropGlass: theme.backdropGlass
	}
}

export function updateTableCell(
	spec: VectorTableSpec,
	row: number,
	col: number,
	patch: Partial<VectorTableCell>
): VectorTableSpec {
	if (row < 0 || row >= spec.rows || col < 0 || col >= spec.cols) return spec
	const cells = spec.cells.map((r, rIdx) =>
		rIdx === row ? r.map((c, cIdx) => (cIdx === col ? { ...c, ...patch } : c)) : r
	)
	return { ...spec, cells }
}

export function addTableRow(spec: VectorTableSpec, atIndex?: number): VectorTableSpec {
	const idx =
		atIndex === undefined ? spec.rows : Math.max(0, Math.min(spec.rows, Math.round(atIndex)))
	const newRow: VectorTableCell[] = Array.from({ length: spec.cols }, (_, c) => ({
		text: '',
		align: spec.cells[spec.rows - 1]?.[c]?.align ?? 'left',
		valign: 'middle'
	}))
	const cells = spec.cells.map((r) => r.map((c) => ({ ...c })))
	cells.splice(idx, 0, newRow)
	const rowHeights = [...spec.rowHeights]
	rowHeights.splice(idx, 0, spec.rowHeights[spec.rowHeights.length - 1] ?? 38)
	return { ...spec, rows: spec.rows + 1, rowHeights, cells }
}

export function deleteTableRow(spec: VectorTableSpec, rowIndex: number): VectorTableSpec {
	if (spec.rows <= 1 || rowIndex < 0 || rowIndex >= spec.rows) return spec
	// Unmerge any merged cells touching this row first for clean structural integrity
	const cleaned = clearMergesTouchingRow(spec, rowIndex)
	const cells = cleaned.cells.filter((_, idx) => idx !== rowIndex)
	const rowHeights = cleaned.rowHeights.filter((_, idx) => idx !== rowIndex)
	return {
		...cleaned,
		rows: cleaned.rows - 1,
		headerRows: Math.min(cleaned.headerRows, Math.max(0, cleaned.rows - 1)),
		rowHeights,
		cells
	}
}

export function addTableCol(spec: VectorTableSpec, atIndex?: number): VectorTableSpec {
	const idx =
		atIndex === undefined ? spec.cols : Math.max(0, Math.min(spec.cols, Math.round(atIndex)))
	const cells = spec.cells.map((r, rIdx) => {
		const nextRow = r.map((c) => ({ ...c }))
		nextRow.splice(idx, 0, {
			text: rIdx < spec.headerRows ? `Col ${spec.cols + 1}` : '',
			align: 'left',
			valign: 'middle',
			fontWeight: rIdx < spec.headerRows ? 700 : 400
		})
		return nextRow
	})
	const colWidths = [...spec.colWidths]
	colWidths.splice(idx, 0, spec.colWidths[spec.colWidths.length - 1] ?? 130)
	return { ...spec, cols: spec.cols + 1, colWidths, cells }
}

export function deleteTableCol(spec: VectorTableSpec, colIndex: number): VectorTableSpec {
	if (spec.cols <= 1 || colIndex < 0 || colIndex >= spec.cols) return spec
	const cleaned = clearMergesTouchingCol(spec, colIndex)
	const cells = cleaned.cells.map((r) => r.filter((_, idx) => idx !== colIndex))
	const colWidths = cleaned.colWidths.filter((_, idx) => idx !== colIndex)
	return { ...cleaned, cols: cleaned.cols - 1, colWidths, cells }
}

function clearMergesTouchingRow(spec: VectorTableSpec, targetRow: number): VectorTableSpec {
	const cells = spec.cells.map((r) => r.map((c) => ({ ...c })))
	for (let r = 0; r < spec.rows; r++) {
		for (let c = 0; c < spec.cols; c++) {
			const cell = cells[r]![c]!
			const rs = cell.rowSpan ?? 1
			const cs = cell.colSpan ?? 1
			if ((rs > 1 || cs > 1) && r <= targetRow && r + rs - 1 >= targetRow) {
				cell.rowSpan = 1
				cell.colSpan = 1
				for (let rr = r; rr < r + rs && rr < spec.rows; rr++) {
					for (let cc = c; cc < c + cs && cc < spec.cols; cc++) {
						if (rr === r && cc === c) continue
						delete cells[rr]![cc]!.mergedInto
					}
				}
			}
		}
	}
	return { ...spec, cells }
}

function clearMergesTouchingCol(spec: VectorTableSpec, targetCol: number): VectorTableSpec {
	const cells = spec.cells.map((r) => r.map((c) => ({ ...c })))
	for (let r = 0; r < spec.rows; r++) {
		for (let c = 0; c < spec.cols; c++) {
			const cell = cells[r]![c]!
			const rs = cell.rowSpan ?? 1
			const cs = cell.colSpan ?? 1
			if ((rs > 1 || cs > 1) && c <= targetCol && c + cs - 1 >= targetCol) {
				cell.rowSpan = 1
				cell.colSpan = 1
				for (let rr = r; rr < r + rs && rr < spec.rows; rr++) {
					for (let cc = c; cc < c + cs && cc < spec.cols; cc++) {
						if (rr === r && cc === c) continue
						delete cells[rr]![cc]!.mergedInto
					}
				}
			}
		}
	}
	return { ...spec, cells }
}

/** Merges rectangular cell range `[r0..r1, c0..c1]` cleanly into anchor `(r0, c0)`. */
export function mergeTableCells(
	spec: VectorTableSpec,
	r0Raw: number,
	c0Raw: number,
	r1Raw: number,
	c1Raw: number
): VectorTableSpec {
	const r0 = Math.max(0, Math.min(spec.rows - 1, Math.min(r0Raw, r1Raw)))
	const r1 = Math.max(0, Math.min(spec.rows - 1, Math.max(r0Raw, r1Raw)))
	const c0 = Math.max(0, Math.min(spec.cols - 1, Math.min(c0Raw, c1Raw)))
	const c1 = Math.max(0, Math.min(spec.cols - 1, Math.max(c0Raw, c1Raw)))
	if (r0 === r1 && c0 === c1) return spec

	const cells = spec.cells.map((r) => r.map((c) => ({ ...c })))
	// Split any existing merges intersecting the region
	for (let r = r0; r <= r1; r++) {
		for (let c = c0; c <= c1; c++) {
			const cell = cells[r]![c]!
			if (cell.mergedInto) delete cell.mergedInto
			if ((cell.rowSpan ?? 1) > 1 || (cell.colSpan ?? 1) > 1) {
				const rs = cell.rowSpan ?? 1
				const cs = cell.colSpan ?? 1
				for (let rr = r; rr < r + rs && rr < spec.rows; rr++) {
					for (let cc = c; cc < c + cs && cc < spec.cols; cc++) {
						delete cells[rr]![cc]!.mergedInto
					}
				}
				cell.rowSpan = 1
				cell.colSpan = 1
			}
		}
	}

	const joinedTexts: string[] = []
	for (let r = r0; r <= r1; r++) {
		for (let c = c0; c <= c1; c++) {
			const t = cells[r]![c]!.text.trim()
			if (t) joinedTexts.push(t)
			if (r !== r0 || c !== c0) {
				cells[r]![c] = { text: '', mergedInto: { row: r0, col: c0 } }
			}
		}
	}

	cells[r0]![c0] = {
		...cells[r0]![c0]!,
		text: joinedTexts.join(' · '),
		rowSpan: r1 - r0 + 1,
		colSpan: c1 - c0 + 1
	}
	return { ...spec, cells }
}

/** Splits a merged cell at `(row, col)` back into individual cells. */
export function splitTableCell(spec: VectorTableSpec, row: number, col: number): VectorTableSpec {
	if (row < 0 || row >= spec.rows || col < 0 || col >= spec.cols) return spec
	const cells = spec.cells.map((r) => r.map((c) => ({ ...c })))
	const anchor = cells[row]![col]!
	const targetR = anchor.mergedInto ? anchor.mergedInto.row : row
	const targetC = anchor.mergedInto ? anchor.mergedInto.col : col
	const master = cells[targetR]?.[targetC]
	if (!master) return spec
	const rs = Math.max(1, master.rowSpan ?? 1)
	const cs = Math.max(1, master.colSpan ?? 1)
	if (rs === 1 && cs === 1) return spec
	master.rowSpan = 1
	master.colSpan = 1
	for (let r = targetR; r < targetR + rs && r < spec.rows; r++) {
		for (let c = targetC; c < targetC + cs && c < spec.cols; c++) {
			if (r === targetR && c === targetC) continue
			delete cells[r]![c]!.mergedInto
		}
	}
	return { ...spec, cells }
}

export function resizeTableColumn(
	spec: VectorTableSpec,
	colIndex: number,
	nextWidthPx: number
): VectorTableSpec {
	if (colIndex < 0 || colIndex >= spec.cols) return spec
	const colWidths = [...spec.colWidths]
	colWidths[colIndex] = Math.max(32, Math.min(1200, Math.round(nextWidthPx)))
	return { ...spec, colWidths }
}

export function resizeTableRow(
	spec: VectorTableSpec,
	rowIndex: number,
	nextHeightPx: number
): VectorTableSpec {
	if (rowIndex < 0 || rowIndex >= spec.rows) return spec
	const rowHeights = [...spec.rowHeights]
	rowHeights[rowIndex] = Math.max(22, Math.min(600, Math.round(nextHeightPx)))
	return { ...spec, rowHeights }
}

/** Parses pasted CSV or TSV text into a fresh table cell grid & sensible column widths. */
export function parseDelimitedTableData(raw: string): {
	rows: number
	cols: number
	colWidths: number[]
	rowHeights: number[]
	cells: VectorTableCell[][]
} | null {
	const lines = raw
		.replace(/\r\n/g, '\n')
		.split('\n')
		.map((l) => l.trimEnd())
		.filter((l) => l.trim().length > 0)
	if (lines.length === 0) return null

	const delim = lines[0]!.includes('\t') ? '\t' : lines[0]!.includes(';') ? ';' : ','
	const splitLine = (line: string): string[] => {
		if (delim === '\t') return line.split('\t').map((s) => s.trim())
		const out: string[] = []
		let cur = ''
		let inQ = false
		for (let i = 0; i < line.length; i++) {
			const ch = line[i]!
			if (ch === '"') {
				if (inQ && line[i + 1] === '"') {
					cur += '"'
					i++
				} else {
					inQ = !inQ
				}
			} else if (ch === delim && !inQ) {
				out.push(cur.trim())
				cur = ''
			} else {
				cur += ch
			}
		}
		out.push(cur.trim())
		return out
	}

	const parsedRows = lines.map(splitLine)
	const cols = Math.max(1, ...parsedRows.map((r) => r.length))
	const rows = parsedRows.length
	const colWidths = Array.from({ length: cols }, (_, c) => {
		const maxLen = Math.max(4, ...parsedRows.map((r) => (r[c] ?? '').length))
		return Math.max(76, Math.min(260, Math.round(maxLen * 9 + 34)))
	})
	const rowHeights = Array.from({ length: rows }, (_, r) => (r === 0 ? 44 : 36))
	const cells: VectorTableCell[][] = parsedRows.map((r, rIdx) =>
		Array.from({ length: cols }, (_, cIdx) => {
			const text = r[cIdx] ?? ''
			const isNumeric = rIdx > 0 && /^[$€£+-]?[\d\s,.%]+$/.test(text.trim())
			return {
				text,
				align: isNumeric ? 'right' : 'left',
				valign: 'middle',
				fontWeight: rIdx === 0 ? 700 : 400
			}
		})
	)
	return { rows, cols, colWidths, rowHeights, cells }
}

export function serializeTableToCsv(spec: VectorTableSpec): string {
	return spec.cells
		.map((r) =>
			r
				.map((c) => {
					const t = c.mergedInto ? '' : c.text
					return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
				})
				.join(',')
		)
		.join('\n')
}

function makeRectPath(x: number, y: number, w: number, h: number): VectorPathSpec {
	return {
		subPaths: [
			{
				id: makeId('sp'),
				closed: true,
				nodes: [
					createCornerNode(x, y),
					createCornerNode(x + w, y),
					createCornerNode(x + w, y + h),
					createCornerNode(x, y + h)
				]
			}
		]
	}
}

function makeSolidAppearance(
	fillColor: string | null,
	strokeColor: string | null,
	strokeWidth = 0
): VectorAppearance {
	return {
		fills: fillColor
			? [
					{
						id: makeId('f'),
						visible: true,
						opacity: 1,
						blendMode: 'normal',
						paint: { kind: 'solid', color: fillColor }
					}
				]
			: [],
		strokes:
			strokeColor && strokeWidth > 0
				? [
						{
							id: makeId('s'),
							visible: true,
							opacity: 1,
							blendMode: 'normal',
							width: strokeWidth,
							align: 'center',
							cap: 'butt',
							join: 'miter',
							miterLimit: 4,
							paint: { kind: 'solid', color: strokeColor }
						}
					]
				: []
	}
}

/**
 * Generates a full resolution-independent `VectorScene` from a `VectorTableSpec` (used by SVG
 * export, Outline View, Expand-to-Vectors, and M4 Vector Print PDF export!).
 */
export function buildVectorSceneFromTableSpec(spec: VectorTableSpec): VectorScene {
	const dims = computeTableDimensions(spec)
	const children: VectorNode[] = []

	for (let r = 0; r < spec.rows; r++) {
		for (let c = 0; c < spec.cols; c++) {
			const cell = spec.cells[r]?.[c]
			if (!cell || cell.mergedInto) continue
			const rs = Math.max(1, Math.min(spec.rows - r, cell.rowSpan ?? 1))
			const cs = Math.max(1, Math.min(spec.cols - c, cell.colSpan ?? 1))
			const x = dims.colOffsets[c]!
			const y = dims.rowOffsets[r]!
			const w = dims.colOffsets[c + cs]! - x
			const h = dims.rowOffsets[r + rs]! - y
			const isHeader = r < spec.headerRows
			const isFooter = spec.footerRows > 0 && r >= spec.rows - spec.footerRows
			const fill =
				cell.fillColor ??
				(isHeader
					? spec.headerFill
					: isFooter
						? spec.headerFill
						: (r - spec.headerRows) % 2 === 0
							? spec.rowFillEven
							: spec.rowFillOdd)

			const cellRect: VectorPathNode = {
				id: `tbl-cell-${r}-${c}`,
				type: 'path',
				name: `Cell ${r + 1},${c + 1}`,
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				transform: IDENTITY_MATRIX,
				path: makeRectPath(x, y, w, h),
				appearance: makeSolidAppearance(
					fill,
					spec.themeId === 'editorial-hairline' ? null : spec.strokeColor,
					spec.themeId === 'editorial-hairline' ? 0 : spec.strokeWidth
				)
			}
			children.push(cellRect)

			if (cell.text.trim().length > 0) {
				const align = cell.align ?? 'left'
				const tx =
					align === 'center'
						? x + w * 0.5
						: align === 'right'
							? x + w - spec.cellPaddingX
							: x + spec.cellPaddingX
				const ty = y + h * 0.5 + spec.fontSize * 0.34
				const textColor =
					cell.textColor ?? (isHeader || isFooter ? spec.headerTextColor : spec.textColor)
				const textNode: VectorTextNode = {
					id: `tbl-txt-${r}-${c}`,
					type: 'text',
					name: cell.text.slice(0, 24),
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					transform: IDENTITY_MATRIX,
					x: tx,
					y: ty,
					text: cell.text,
					fontFamily: spec.fontFamily,
					fontSize: spec.fontSize,
					fontWeight: cell.fontWeight ?? (isHeader ? 700 : 400),
					italic: Boolean(cell.italic),
					letterSpacing: 0,
					lineHeight: 1.32,
					align,
					mode: 'point',
					appearance: makeSolidAppearance(textColor, null, 0)
				}
				children.push(textNode)
			}
		}
	}

	// Outer border frame
	if (spec.outerBorderWidth > 0) {
		children.push({
			id: 'tbl-outer-border',
			type: 'path',
			name: 'Table Border',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			transform: IDENTITY_MATRIX,
			path: makeRectPath(0, 0, dims.width, dims.height),
			appearance: makeSolidAppearance(null, spec.strokeColor, spec.outerBorderWidth)
		})
	}

	return {
		version: 1,
		sourceKind: 'native',
		viewBox: { x: 0, y: 0, width: dims.width, height: dims.height },
		root: {
			id: 'tbl-root',
			type: 'group',
			name: 'Editorial Table',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			transform: IDENTITY_MATRIX,
			children
		}
	}
}

/**
 * Supersampled HiDPI Canvas2D Table Renderer used by WebGL2 & Canvas2D compositing with exact
 * multi-line text wrapping, clipped cell rects, glass top specular sheen, and Swiss editorial rules.
 */
export function renderTableToCanvas(spec: VectorTableSpec, supersample = 1): HTMLCanvasElement {
	const dims = computeTableDimensions(spec)
	const maxSs = Math.min(6, 2048 / Math.max(dims.width, dims.height))
	const ss = Math.max(0.25, Math.min(maxSs, supersample))

	const canvas = document.createElement('canvas')
	canvas.width = Math.max(4, Math.round(dims.width * ss))
	canvas.height = Math.max(4, Math.round(dims.height * ss))
	const ctx = canvas.getContext('2d')
	if (!ctx) return canvas

	ctx.clearRect(0, 0, canvas.width, canvas.height)
	ctx.save()
	ctx.scale(ss, ss)

	const isGlass = spec.themeId === 'atelier-ecru-glass' || spec.themeId === 'atelier-dark-glass'
	const isHairline = spec.themeId === 'editorial-hairline'
	const radius = isGlass ? 10 : 0

	ctx.save()
	if (radius > 0) {
		ctx.beginPath()
		ctx.roundRect(0, 0, dims.width, dims.height, radius)
		ctx.clip()
	}

	// 1. Cell Fills, Hairlines & Wrapped Multi-Line Text
	for (let r = 0; r < spec.rows; r++) {
		for (let c = 0; c < spec.cols; c++) {
			const cell = spec.cells[r]?.[c]
			if (!cell || cell.mergedInto) continue
			const rs = Math.max(1, Math.min(spec.rows - r, cell.rowSpan ?? 1))
			const cs = Math.max(1, Math.min(spec.cols - c, cell.colSpan ?? 1))
			const x = dims.colOffsets[c]!
			const y = dims.rowOffsets[r]!
			const w = dims.colOffsets[c + cs]! - x
			const h = dims.rowOffsets[r + rs]! - y

			const isHeader = r < spec.headerRows
			const isFooter = spec.footerRows > 0 && r >= spec.rows - spec.footerRows
			const fill =
				cell.fillColor ??
				(isHeader || isFooter
					? spec.headerFill
					: (r - spec.headerRows) % 2 === 0
						? spec.rowFillEven
						: spec.rowFillOdd)

			ctx.fillStyle = fill
			ctx.globalAlpha = isGlass && !isHeader && spec.backdropGlass ? 0.88 : 1
			ctx.fillRect(x, y, w, h)
			ctx.globalAlpha = 1

			if (isHairline) {
				// Classic Swiss editorial horizontal bottom rule only
				ctx.strokeStyle = isHeader ? '#221b16' : spec.strokeColor
				ctx.lineWidth = isHeader ? 1.5 : spec.strokeWidth
				ctx.beginPath()
				ctx.moveTo(x, y + h - 0.5)
				ctx.lineTo(x + w, y + h - 0.5)
				ctx.stroke()
			} else if (spec.strokeWidth > 0) {
				ctx.strokeStyle = spec.strokeColor
				ctx.lineWidth = spec.strokeWidth
				ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
			}

			// Clipped multi-line wrapped cell text
			const rawText = cell.text
			if (rawText) {
				ctx.save()
				ctx.beginPath()
				ctx.rect(x + 2, y + 2, Math.max(1, w - 4), Math.max(1, h - 4))
				ctx.clip()

				const weight = cell.fontWeight ?? (isHeader ? 700 : 400)
				const italic = cell.italic ? 'italic ' : ''
				ctx.font = `${italic}${weight} ${spec.fontSize}px "${spec.fontFamily}", sans-serif`
				ctx.fillStyle =
					cell.textColor ?? (isHeader || isFooter ? spec.headerTextColor : spec.textColor)
				const align = cell.align ?? 'left'
				ctx.textAlign = align
				ctx.textBaseline = 'top'

				const maxTextW = Math.max(8, w - spec.cellPaddingX * 2)
				const wrappedLines: string[] = []
				for (const para of rawText.split('\n')) {
					const words = para.split(/\s+/).filter(Boolean)
					if (words.length === 0) {
						wrappedLines.push('')
						continue
					}
					let cur = words[0]!
					for (let wi = 1; wi < words.length; wi++) {
						const cand = `${cur} ${words[wi]!}`
						if (ctx.measureText(cand).width <= maxTextW) cur = cand
						else {
							wrappedLines.push(cur)
							cur = words[wi]!
						}
					}
					wrappedLines.push(cur)
				}

				const lineH = spec.fontSize * 1.32
				const totalTextH = wrappedLines.length * lineH
				const valign = cell.valign ?? 'middle'
				let startY =
					valign === 'top'
						? y + spec.cellPaddingY
						: valign === 'bottom'
							? y + h - spec.cellPaddingY - totalTextH
							: y + (h - totalTextH) * 0.5
				startY = Math.max(y + 2, startY)

				const drawX =
					align === 'center'
						? x + w * 0.5
						: align === 'right'
							? x + w - spec.cellPaddingX
							: x + spec.cellPaddingX

				for (let li = 0; li < wrappedLines.length; li++) {
					ctx.fillText(wrappedLines[li]!, drawX, startY + li * lineH)
				}
				ctx.restore()
			}
		}
	}

	// Subtle Atelier glass top specular highlight sheen
	if (isGlass && spec.backdropGlass) {
		const grad = ctx.createLinearGradient(0, 0, 0, Math.min(80, dims.height * 0.45))
		grad.addColorStop(
			0,
			spec.themeId === 'atelier-dark-glass' ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.42)'
		)
		grad.addColorStop(1, 'rgba(255,255,255,0)')
		ctx.fillStyle = grad
		ctx.fillRect(0, 0, dims.width, Math.min(80, dims.height * 0.45))
	}

	ctx.restore()

	// Outer border stroke
	if (spec.outerBorderWidth > 0) {
		ctx.strokeStyle = isHairline ? '#221b16' : spec.strokeColor
		ctx.lineWidth = spec.outerBorderWidth
		if (isHairline) {
			ctx.beginPath()
			ctx.moveTo(0, spec.outerBorderWidth * 0.5)
			ctx.lineTo(dims.width, spec.outerBorderWidth * 0.5)
			ctx.moveTo(0, dims.height - spec.outerBorderWidth * 0.5)
			ctx.lineTo(dims.width, dims.height - spec.outerBorderWidth * 0.5)
			ctx.stroke()
		} else if (radius > 0) {
			ctx.beginPath()
			ctx.roundRect(
				spec.outerBorderWidth * 0.5,
				spec.outerBorderWidth * 0.5,
				dims.width - spec.outerBorderWidth,
				dims.height - spec.outerBorderWidth,
				radius
			)
			ctx.stroke()
		} else {
			ctx.strokeRect(
				spec.outerBorderWidth * 0.5,
				spec.outerBorderWidth * 0.5,
				dims.width - spec.outerBorderWidth,
				dims.height - spec.outerBorderWidth
			)
		}
	}

	ctx.restore()
	return canvas
}
