// 6-Type Live Parametric Vector Graph Engine (Atelier Editorial & Glass)
// ----------------------------------------------------------------------
// Description: Zero-dependency pure-TS vector chart generator supporting Column/Bar (clustered &
// stacked), Line (straight & Catmull-Rom smooth), Area (layered & stacked), Pie/Donut (exact cubic
// arcs + exploded slice + center KPI), Radar (spider-web), and Scatter (+ trendline & point halos),
// with 8 Atelier Dark/Écru Glass & Editorial themes, optional GPU Backdrop Glass FX, Excel/Sheets
// CSV/TSV auto-header parsing, and Brand Kit palette synchronization.

import { makeId } from '../id'
import {
	createDefaultFxItem,
	type DropShadowFxItem,
	type LayerEffectsV2,
	type LiquidGlassFxItem
} from '../layerFx/fxSchema'
import type {
	BrandKit,
	VectorAnchorNode,
	VectorGraphKind,
	VectorGraphRow,
	VectorGraphSpec,
	VectorGraphThemeId,
	VectorPathSpec
} from '../types'
import { createCornerNode } from '../vectorPath'
import { IDENTITY_MATRIX } from './matrix2d'
import type {
	VectorAppearance,
	VectorNode,
	VectorPathNode,
	VectorScene,
	VectorTextNode
} from './vectorTypes'

/** Default zero-purple Atelier editorial data palette (optimized for Light Papier Écru). */
export const ATELIER_GRAPH_PALETTE: readonly string[] = [
	'#c4681e', // Burnished Copper
	'#3e6b58', // Studio Sage
	'#d49a2a', // Ochre Amber
	'#4f6b7d', // Slate Teal
	'#8a5429', // Roasted Umber
	'#b84a39' // Terracotta Crimson
]

/** High-legibility zero-purple Atelier palette tuned for Dark Glass smoked-espresso cards. */
export const ATELIER_DARK_GRAPH_PALETTE: readonly string[] = [
	'#e58e45', // Luminous Burnished Copper
	'#6ea68f', // Bright Studio Sage
	'#ebb95c', // Warm Ochre Gold
	'#7ca8bd', // Coastal Slate
	'#d48358', // Terracotta Clay
	'#e8dccd' // Warm Alabaster
]

export interface VectorGraphThemeDef {
	id: VectorGraphThemeId
	label: string
	shortLabel: string
	family: 'ecru-glass' | 'dark-glass' | 'editorial' | 'transparent'
	isDark: boolean
	isGlass: boolean
	cardRadius: number
	cardFillTop: string
	cardFillBottom: string
	cardOpacity: number
	sheenColor: string
	sheenOpacity: number
	innerRimColor: string
	innerRimOpacity: number
	innerRimWidth: number
	outerBorderColor: string
	outerBorderOpacity: number
	topAccentColor?: string
	titleColor: string
	subtitleColor: string
	inkColor: string
	mutedInkColor: string
	gridColor: string
	gridOpacity: number
	axisColor: string
	pointCoreColor: string
	sliceGapColor: string
	palette: readonly string[]
	swatchBg: string
	swatchBorder: string
}

export const VECTOR_GRAPH_THEMES: readonly VectorGraphThemeDef[] = [
	{
		id: 'ecru-glass-satin',
		label: 'Écru Glass · Papier Satin',
		shortLabel: 'Écru Satin',
		family: 'ecru-glass',
		isDark: false,
		isGlass: true,
		cardRadius: 16,
		cardFillTop: '#fdfbf7',
		cardFillBottom: '#efe8de',
		cardOpacity: 0.9,
		sheenColor: '#ffffff',
		sheenOpacity: 0.5,
		innerRimColor: '#fffdf9',
		innerRimOpacity: 0.92,
		innerRimWidth: 1.5,
		outerBorderColor: '#cfc3b4',
		outerBorderOpacity: 0.9,
		titleColor: '#201815',
		subtitleColor: '#6f6155',
		inkColor: '#2c221c',
		mutedInkColor: '#75685c',
		gridColor: '#cabeb0',
		gridOpacity: 0.55,
		axisColor: '#9b8d7f',
		pointCoreColor: '#fbf8f3',
		sliceGapColor: '#f6f1e9',
		palette: ATELIER_GRAPH_PALETTE,
		swatchBg: 'linear-gradient(135deg, #fdfbf7, #ebe2d5)',
		swatchBorder: '#cfc3b4'
	},
	{
		id: 'ecru-glass-copper',
		label: 'Écru Glass · Copper Glaze',
		shortLabel: 'Écru Copper',
		family: 'ecru-glass',
		isDark: false,
		isGlass: true,
		cardRadius: 16,
		cardFillTop: '#fbf5ec',
		cardFillBottom: '#eedcc7',
		cardOpacity: 0.9,
		sheenColor: '#fffaf2',
		sheenOpacity: 0.45,
		innerRimColor: '#e58e45',
		innerRimOpacity: 0.78,
		innerRimWidth: 1.6,
		outerBorderColor: '#c4681e',
		outerBorderOpacity: 0.55,
		topAccentColor: '#c4681e',
		titleColor: '#221712',
		subtitleColor: '#7b5a42',
		inkColor: '#2c2019',
		mutedInkColor: '#7b6453',
		gridColor: '#cfb79e',
		gridOpacity: 0.55,
		axisColor: '#a88467',
		pointCoreColor: '#faf3e9',
		sliceGapColor: '#f4e8d8',
		palette: ATELIER_GRAPH_PALETTE,
		swatchBg: 'linear-gradient(135deg, #fbf5ec, #e8d0b5)',
		swatchBorder: '#c4681e'
	},
	{
		id: 'ecru-glass-linen',
		label: 'Écru Glass · Clear Linen',
		shortLabel: 'Écru Linen',
		family: 'ecru-glass',
		isDark: false,
		isGlass: true,
		cardRadius: 18,
		cardFillTop: '#ffffff',
		cardFillBottom: '#f2ebe0',
		cardOpacity: 0.72,
		sheenColor: '#ffffff',
		sheenOpacity: 0.55,
		innerRimColor: '#ffffff',
		innerRimOpacity: 0.95,
		innerRimWidth: 1.8,
		outerBorderColor: '#bfb2a0',
		outerBorderOpacity: 0.75,
		titleColor: '#201815',
		subtitleColor: '#6d6055',
		inkColor: '#251e18',
		mutedInkColor: '#6f6257',
		gridColor: '#bfb3a4',
		gridOpacity: 0.5,
		axisColor: '#918376',
		pointCoreColor: '#ffffff',
		sliceGapColor: '#f8f4ed',
		palette: ATELIER_GRAPH_PALETTE,
		swatchBg: 'linear-gradient(135deg, #ffffff, #f0e7db)',
		swatchBorder: '#b2a493'
	},
	{
		id: 'dark-glass-espresso',
		label: 'Dark Glass · Smoked Espresso',
		shortLabel: 'Dark Espresso',
		family: 'dark-glass',
		isDark: true,
		isGlass: true,
		cardRadius: 16,
		cardFillTop: '#2e231d',
		cardFillBottom: '#16110e',
		cardOpacity: 0.9,
		sheenColor: '#f5efe6',
		sheenOpacity: 0.14,
		innerRimColor: '#f0e7de',
		innerRimOpacity: 0.28,
		innerRimWidth: 1.4,
		outerBorderColor: '#0c0907',
		outerBorderOpacity: 0.9,
		titleColor: '#f4ece3',
		subtitleColor: '#b09f90',
		inkColor: '#ebe1d6',
		mutedInkColor: '#9e8e80',
		gridColor: '#5c4b40',
		gridOpacity: 0.55,
		axisColor: '#756153',
		pointCoreColor: '#201815',
		sliceGapColor: '#1d1612',
		palette: ATELIER_DARK_GRAPH_PALETTE,
		swatchBg: 'linear-gradient(135deg, #332721, #15100d)',
		swatchBorder: '#5c4a3e'
	},
	{
		id: 'dark-glass-copper',
		label: 'Dark Glass · Copper Bevel',
		shortLabel: 'Dark Copper',
		family: 'dark-glass',
		isDark: true,
		isGlass: true,
		cardRadius: 16,
		cardFillTop: '#352216',
		cardFillBottom: '#140f0c',
		cardOpacity: 0.92,
		sheenColor: '#e58e45',
		sheenOpacity: 0.2,
		innerRimColor: '#e58e45',
		innerRimOpacity: 0.78,
		innerRimWidth: 1.8,
		outerBorderColor: '#100b08',
		outerBorderOpacity: 0.92,
		topAccentColor: '#e58e45',
		titleColor: '#faf3eb',
		subtitleColor: '#cca98d',
		inkColor: '#f0e4d7',
		mutedInkColor: '#ad9480',
		gridColor: '#664a37',
		gridOpacity: 0.52,
		axisColor: '#8d6448',
		pointCoreColor: '#1d140f',
		sliceGapColor: '#1b130f',
		palette: ATELIER_DARK_GRAPH_PALETTE,
		swatchBg: 'linear-gradient(135deg, #3b2416, #140f0c)',
		swatchBorder: '#c4681e'
	},
	{
		id: 'dark-glass-obsidian',
		label: 'Dark Glass · Obsidian Frost',
		shortLabel: 'Dark Obsidian',
		family: 'dark-glass',
		isDark: true,
		isGlass: true,
		cardRadius: 18,
		cardFillTop: '#241e1a',
		cardFillBottom: '#0f0c0a',
		cardOpacity: 0.82,
		sheenColor: '#ffffff',
		sheenOpacity: 0.12,
		innerRimColor: '#f5efe6',
		innerRimOpacity: 0.4,
		innerRimWidth: 1.5,
		outerBorderColor: '#090705',
		outerBorderOpacity: 0.85,
		titleColor: '#f7f1ea',
		subtitleColor: '#a69a90',
		inkColor: '#eee7df',
		mutedInkColor: '#968b81',
		gridColor: '#52473f',
		gridOpacity: 0.5,
		axisColor: '#6e6056',
		pointCoreColor: '#171310',
		sliceGapColor: '#15110e',
		palette: ATELIER_DARK_GRAPH_PALETTE,
		swatchBg: 'linear-gradient(135deg, #2b231e, #100c0a)',
		swatchBorder: '#a8988a'
	},
	{
		id: 'editorial-minimal',
		label: 'Editorial · Warm Print',
		shortLabel: 'Editorial',
		family: 'editorial',
		isDark: false,
		isGlass: false,
		cardRadius: 4,
		cardFillTop: '#faf6ef',
		cardFillBottom: '#faf6ef',
		cardOpacity: 1,
		sheenColor: '#ffffff',
		sheenOpacity: 0,
		innerRimColor: '#e0d6c8',
		innerRimOpacity: 0.9,
		innerRimWidth: 1,
		outerBorderColor: '#d4cabd',
		outerBorderOpacity: 0,
		topAccentColor: '#201815',
		titleColor: '#1b1410',
		subtitleColor: '#6b5e53',
		inkColor: '#251e18',
		mutedInkColor: '#75685c',
		gridColor: '#d8cec1',
		gridOpacity: 0.7,
		axisColor: '#251e18',
		pointCoreColor: '#faf6ef',
		sliceGapColor: '#faf6ef',
		palette: ATELIER_GRAPH_PALETTE,
		swatchBg: '#faf6ef',
		swatchBorder: '#201815'
	},
	{
		id: 'transparent',
		label: 'Transparent · No Card',
		shortLabel: 'No Card',
		family: 'transparent',
		isDark: false,
		isGlass: false,
		cardRadius: 0,
		cardFillTop: 'none',
		cardFillBottom: 'none',
		cardOpacity: 0,
		sheenColor: 'none',
		sheenOpacity: 0,
		innerRimColor: 'none',
		innerRimOpacity: 0,
		innerRimWidth: 0,
		outerBorderColor: 'none',
		outerBorderOpacity: 0,
		titleColor: '#201815',
		subtitleColor: '#64574c',
		inkColor: '#251e18',
		mutedInkColor: '#6d6055',
		gridColor: '#b5a99a',
		gridOpacity: 0.45,
		axisColor: '#7d7063',
		pointCoreColor: '#f8f4ed',
		sliceGapColor: '#f8f4ed',
		palette: ATELIER_GRAPH_PALETTE,
		swatchBg: 'repeating-conic-gradient(#d8d0c4 0% 25%, #f5efe6 0% 50%) 50% / 8px 8px',
		swatchBorder: '#9e9080'
	}
]

export function getGraphThemeDef(themeId?: VectorGraphThemeId): VectorGraphThemeDef {
	return VECTOR_GRAPH_THEMES.find((t) => t.id === themeId) ?? VECTOR_GRAPH_THEMES[0]!
}

/** Builds matching real GPU Liquid Glass + Drop Shadow effects for the 1-click Backdrop Glass toggle. */
export function buildGraphBackdropEffects(themeId?: VectorGraphThemeId): LayerEffectsV2 {
	const theme = getGraphThemeDef(themeId)
	const lg = createDefaultFxItem('liquid-glass', makeId('glg')) as LiquidGlassFxItem
	const ds = createDefaultFxItem('drop-shadow', makeId('gds')) as DropShadowFxItem
	lg.preserveContent = true
	if (theme.isDark) {
		lg.frostBlur = theme.id === 'dark-glass-obsidian' ? 22 : 17
		lg.refraction = theme.id === 'dark-glass-copper' ? 18 : 14
		lg.bevelWidth = 28
		lg.dispersion = theme.id === 'dark-glass-copper' ? 0.2 : 0.12
		lg.tintColor = theme.cardFillTop
		lg.tintOpacity = 0.56
		lg.specular = 0.78
		ds.distance = 14
		ds.size = 28
		ds.opacity = 0.42
		ds.color = '#0e0a07'
	} else {
		lg.frostBlur = theme.id === 'ecru-glass-linen' ? 13 : 16
		lg.refraction = 16
		lg.bevelWidth = 26
		lg.dispersion = theme.id === 'ecru-glass-copper' ? 0.16 : 0.1
		lg.tintColor = theme.id === 'transparent' ? '#f8f4ed' : theme.cardFillTop
		lg.tintOpacity = theme.id === 'ecru-glass-linen' || theme.id === 'transparent' ? 0.36 : 0.54
		lg.specular = 0.74
		ds.distance = 10
		ds.size = 22
		ds.opacity = 0.2
		ds.color = '#2b221c'
	}
	return { enabled: true, items: [lg, ds] }
}

function adjustHexLightness(hex: string, delta: number): string {
	const clean = hex.replace('#', '').trim()
	if (clean.length !== 6) return hex
	const r = parseInt(clean.slice(0, 2), 16)
	const g = parseInt(clean.slice(2, 4), 16)
	const b = parseInt(clean.slice(4, 6), 16)
	const mix = (c: number) =>
		delta >= 0
			? Math.min(255, Math.round(c + (255 - c) * delta))
			: Math.max(0, Math.round(c * (1 + delta)))
	return (
		'#' +
		mix(r).toString(16).padStart(2, '0') +
		mix(g).toString(16).padStart(2, '0') +
		mix(b).toString(16).padStart(2, '0')
	)
}

export function resolveGraphPalette(spec: VectorGraphSpec, brandKit?: BrandKit): string[] {
	if (spec.useBrandKit && brandKit && brandKit.swatches.length > 0) {
		const valid = brandKit.swatches.map((s) => s.hex).filter((h) => /^#[0-9a-f]{6}$/i.test(h))
		if (valid.length > 0) return valid
	}
	const theme = getGraphThemeDef(spec.themeId)
	const usesDefaultLight =
		spec.paletteColors.length === ATELIER_GRAPH_PALETTE.length &&
		spec.paletteColors.every((c, i) => c.toLowerCase() === ATELIER_GRAPH_PALETTE[i]!.toLowerCase())
	const usesDefaultDark =
		spec.paletteColors.length === ATELIER_DARK_GRAPH_PALETTE.length &&
		spec.paletteColors.every(
			(c, i) => c.toLowerCase() === ATELIER_DARK_GRAPH_PALETTE[i]!.toLowerCase()
		)
	if (usesDefaultLight || usesDefaultDark || spec.paletteColors.length === 0) {
		return [...theme.palette]
	}
	return spec.paletteColors
}

export function buildDefaultGraphSpec(
	kind: VectorGraphKind = 'column',
	_brandKit?: BrandKit,
	themeId: VectorGraphThemeId = 'ecru-glass-satin'
): VectorGraphSpec {
	const theme = getGraphThemeDef(themeId)
	const palette = [...theme.palette]

	if (kind === 'pie') {
		return {
			kind: 'pie',
			title: 'Studio Allocation',
			subtitle: 'Share by creative discipline',
			themeId,
			headers: ['Share'],
			rows: [
				{ label: 'Design', values: [38] },
				{ label: 'Photo', values: [27] },
				{ label: 'Vector', values: [21] },
				{ label: 'Print', values: [14] }
			],
			donutRatio: 0.56,
			explodeIndex: 0,
			showGrid: false,
			showLegend: true,
			showValues: true,
			paletteColors: palette
		}
	}

	if (kind === 'radar') {
		return {
			kind: 'radar',
			title: 'Craft Profile',
			subtitle: 'Atelier studio benchmark',
			themeId,
			headers: ['Studio A', 'Studio B'],
			rows: [
				{ label: 'Speed', values: [88, 72] },
				{ label: 'Clarity', values: [94, 78] },
				{ label: 'Color', values: [82, 91] },
				{ label: 'Vector', values: [92, 65] },
				{ label: '3D', values: [79, 84] }
			],
			showGrid: true,
			showLegend: true,
			showValues: false,
			paletteColors: palette
		}
	}

	if (kind === 'scatter') {
		return {
			kind: 'scatter',
			title: 'Output vs Time',
			subtitle: 'Linear regression trend',
			themeId,
			headers: ['X', 'Series 1', 'Series 2'],
			rows: [
				{ label: 'P1', values: [12, 24, 18] },
				{ label: 'P2', values: [25, 39, 31] },
				{ label: 'P3', values: [38, 48, 42] },
				{ label: 'P4', values: [52, 64, 51] },
				{ label: 'P5', values: [68, 76, 62] },
				{ label: 'P6', values: [84, 92, 74] }
			],
			showGrid: true,
			showLegend: true,
			showValues: false,
			showTrendline: true,
			paletteColors: palette
		}
	}

	return {
		kind,
		title: 'Quarterly Performance',
		subtitle: 'Atelier edition · FY26',
		themeId,
		barRadius: 5,
		headers: ['Print', 'Digital', 'Brand'],
		rows: [
			{ label: 'Q1', values: [42, 58, 34] },
			{ label: 'Q2', values: [56, 64, 48] },
			{ label: 'Q3', values: [71, 52, 61] },
			{ label: 'Q4', values: [85, 79, 72] }
		],
		stacked: false,
		horizontal: false,
		smoothCurve: kind === 'line' || kind === 'area',
		donutRatio: 0,
		showGrid: true,
		showLegend: true,
		showValues: false,
		paletteColors: palette
	}
}

/** Parses pasted CSV or TSV text from Excel / Google Sheets into `{ headers, rows }`. */
export function parseDelimitedGraphData(
	raw: string
): { headers: string[]; rows: VectorGraphRow[] } | null {
	const lines = raw
		.replace(/\r\n/g, '\n')
		.replace(/\r/g, '\n')
		.split('\n')
		.map((l) => l.trim())
		.filter((l) => l.length > 0)
	if (lines.length < 2) return null

	const first = lines[0]!
	const delim = first.includes('\t')
		? '\t'
		: first.includes(';') && !first.includes(',')
			? ';'
			: ','

	const splitRow = (line: string): string[] => {
		const out: string[] = []
		let cur = ''
		let inQuotes = false
		for (let i = 0; i < line.length; i++) {
			const ch = line[i]!
			if (ch === '"') {
				if (inQuotes && line[i + 1] === '"') {
					cur += '"'
					i++
				} else {
					inQuotes = !inQuotes
				}
			} else if (ch === delim && !inQuotes) {
				out.push(cur.trim())
				cur = ''
			} else {
				cur += ch
			}
		}
		out.push(cur.trim())
		return out
	}

	const firstCells = splitRow(first)
	if (firstCells.length < 2) return null

	const isNumericCell = (cell: string): boolean => {
		const cleaned = cell.replace(/[$€£%\s]/g, '')
		return cleaned.length > 0 && Number.isFinite(Number(cleaned))
	}

	// Auto-detect headerless data rows (e.g. "Q1\t10\t25") so row 1 is not consumed as headers
	const firstRowNumeric = firstCells.slice(1).every(isNumericCell)
	const headers = firstRowNumeric
		? firstCells.slice(1).map((_, i) => `Series ${i + 1}`)
		: firstCells.slice(1).map((h, i) => h || `Series ${i + 1}`)

	const rows: VectorGraphRow[] = []
	const startRow = firstRowNumeric ? 0 : 1
	for (let r = startRow; r < lines.length; r++) {
		const cells = splitRow(lines[r]!)
		if (cells.length === 0) continue
		const label = cells[0] || `Row ${rows.length + 1}`
		const values = headers.map((_, ci) => {
			const rawNum = (cells[ci + 1] ?? '0').replace(/[$€£%\s]/g, '')
			const parsed = Number(rawNum)
			return Number.isFinite(parsed) ? parsed : 0
		})
		rows.push({ label, values })
	}
	if (rows.length === 0) return null
	return { headers, rows }
}

/** Serializes `{ headers, rows }` cleanly into tab-delimited or CSV text. */
export function serializeGraphDataToCsv(spec: Pick<VectorGraphSpec, 'headers' | 'rows'>): string {
	const esc = (v: string) => (/[,"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
	const head = ['Label', ...spec.headers.map(esc)].join(',')
	const body = spec.rows.map((r) => [esc(r.label), ...r.values.map((v) => String(v))].join(','))
	return [head, ...body].join('\n')
}

/** Transposes rows ↔ series headers cleanly. */
export function transposeGraphData(spec: Pick<VectorGraphSpec, 'headers' | 'rows'>): {
	headers: string[]
	rows: VectorGraphRow[]
} {
	const nextHeaders = spec.rows.map((r) => r.label)
	const nextRows: VectorGraphRow[] = spec.headers.map((h, sIdx) => ({
		label: h,
		values: spec.rows.map((r) => r.values[sIdx] ?? 0)
	}))
	return { headers: nextHeaders, rows: nextRows }
}

function makeFillApp(
	color: string,
	opacity = 1,
	strokeColor?: string,
	strokeWidth = 0
): VectorAppearance {
	return {
		fills:
			color !== 'none'
				? [
						{
							id: makeId('gf'),
							visible: true,
							opacity,
							blendMode: 'normal',
							paint: { kind: 'solid', color }
						}
					]
				: [],
		strokes:
			strokeColor && strokeWidth > 0
				? [
						{
							id: makeId('gs'),
							visible: true,
							opacity: 1,
							blendMode: 'normal',
							paint: { kind: 'solid', color: strokeColor },
							width: strokeWidth,
							align: 'center',
							cap: 'round',
							join: 'round',
							miterLimit: 4
						}
					]
				: []
	}
}

function makeVerticalGradientApp(
	topColor: string,
	bottomColor: string,
	topOpacity = 1,
	bottomOpacity = 1,
	horizontal = false
): VectorAppearance {
	return {
		fills: [
			{
				id: makeId('ggf'),
				visible: true,
				opacity: 1,
				blendMode: 'normal',
				paint: {
					kind: 'linear-gradient',
					x1: horizontal ? 1 : 0,
					y1: 0,
					x2: 0,
					y2: horizontal ? 0 : 1,
					units: 'objectBoundingBox',
					stops: [
						{ offset: 0, color: topColor, opacity: topOpacity },
						{ offset: 1, color: bottomColor, opacity: bottomOpacity }
					]
				}
			}
		],
		strokes: []
	}
}

/** Builds a smooth cubic-Bézier rounded rectangle (supports selective per-corner radii). */
function buildRoundedRectPath(
	x: number,
	y: number,
	w: number,
	h: number,
	rTL: number,
	rTR: number,
	rBR: number,
	rBL: number
): VectorPathSpec {
	const rw = Math.max(0.5, w)
	const rh = Math.max(0.5, h)
	const maxR = Math.min(rw * 0.5, rh * 0.5)
	const tl = Math.max(0, Math.min(maxR, rTL))
	const tr = Math.max(0, Math.min(maxR, rTR))
	const br = Math.max(0, Math.min(maxR, rBR))
	const bl = Math.max(0, Math.min(maxR, rBL))

	if (tl < 0.25 && tr < 0.25 && br < 0.25 && bl < 0.25) {
		return {
			subPaths: [
				{
					id: makeId('sp'),
					closed: true,
					nodes: [
						createCornerNode(x, y),
						createCornerNode(x + rw, y),
						createCornerNode(x + rw, y + rh),
						createCornerNode(x, y + rh)
					]
				}
			],
			fillRule: 'nonzero'
		}
	}

	const k = 0.5522847498
	const nodes: VectorAnchorNode[] = []
	const pushNode = (nx: number, ny: number, inX = 0, inY = 0, outX = 0, outY = 0) => {
		const prev = nodes[nodes.length - 1]
		if (prev && Math.hypot(prev.x - nx, prev.y - ny) < 0.05) {
			prev.outX = outX
			prev.outY = outY
			return
		}
		nodes.push({ id: makeId('pt'), x: nx, y: ny, inX, inY, outX, outY, kind: 'corner' })
	}

	// Top edge -> TR corner
	pushNode(x + tl, y, 0, 0, 0, 0)
	if (tr > 0.25) {
		pushNode(x + rw - tr, y, 0, 0, tr * k, 0)
		pushNode(x + rw, y + tr, 0, -tr * k, 0, 0)
	} else {
		pushNode(x + rw, y)
	}
	// Right edge -> BR corner
	if (br > 0.25) {
		pushNode(x + rw, y + rh - br, 0, 0, 0, br * k)
		pushNode(x + rw - br, y + rh, br * k, 0, 0, 0)
	} else {
		pushNode(x + rw, y + rh)
	}
	// Bottom edge -> BL corner
	if (bl > 0.25) {
		pushNode(x + bl, y + rh, 0, 0, -bl * k, 0)
		pushNode(x, y + rh - bl, 0, bl * k, 0, 0)
	} else {
		pushNode(x, y + rh)
	}
	// Left edge -> TL corner
	if (tl > 0.25) {
		pushNode(x, y + tl, 0, 0, 0, -tl * k)
		const first = nodes[0]!
		first.inX = -tl * k
		first.inY = 0
	} else {
		pushNode(x, y)
	}

	return {
		subPaths: [{ id: makeId('sp'), closed: true, nodes }],
		fillRule: 'nonzero'
	}
}

function makeRoundedRectNode(
	name: string,
	x: number,
	y: number,
	w: number,
	h: number,
	radii: number | [number, number, number, number],
	appearance: VectorAppearance
): VectorPathNode {
	const [tl, tr, br, bl] = Array.isArray(radii) ? radii : [radii, radii, radii, radii]
	return {
		id: makeId('grect'),
		name,
		type: 'path',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: IDENTITY_MATRIX,
		path: buildRoundedRectPath(x, y, w, h, tl, tr, br, bl),
		appearance
	}
}

function makeLineNode(
	name: string,
	x1: number,
	y1: number,
	x2: number,
	y2: number,
	stroke: string,
	width = 1,
	opacity = 1,
	dashArray?: number[]
): VectorPathNode {
	const app = makeFillApp('none', 1, stroke, width)
	if (app.strokes[0]) {
		app.strokes[0].opacity = opacity
		if (dashArray) app.strokes[0].dashArray = dashArray
	}
	return {
		id: makeId('gline'),
		name,
		type: 'path',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: IDENTITY_MATRIX,
		path: {
			subPaths: [
				{
					id: makeId('sp'),
					closed: false,
					nodes: [createCornerNode(x1, y1), createCornerNode(x2, y2)]
				}
			],
			fillRule: 'nonzero'
		},
		appearance: app
	}
}

function makeCircleNode(
	name: string,
	cx: number,
	cy: number,
	r: number,
	fill: string,
	stroke?: string,
	strokeW = 0,
	fillOpacity = 1
): VectorPathNode {
	const k = r * 0.5522847498
	return {
		id: makeId('gdot'),
		name,
		type: 'path',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: IDENTITY_MATRIX,
		path: {
			subPaths: [
				{
					id: makeId('sp'),
					closed: true,
					nodes: [
						{
							id: makeId('pt'),
							x: cx,
							y: cy - r,
							inX: -k,
							inY: 0,
							outX: k,
							outY: 0,
							kind: 'symmetric'
						},
						{
							id: makeId('pt'),
							x: cx + r,
							y: cy,
							inX: 0,
							inY: -k,
							outX: 0,
							outY: k,
							kind: 'symmetric'
						},
						{
							id: makeId('pt'),
							x: cx,
							y: cy + r,
							inX: k,
							inY: 0,
							outX: -k,
							outY: 0,
							kind: 'symmetric'
						},
						{
							id: makeId('pt'),
							x: cx - r,
							y: cy,
							inX: 0,
							inY: k,
							outX: 0,
							outY: -k,
							kind: 'symmetric'
						}
					]
				}
			],
			fillRule: 'nonzero'
		},
		appearance: makeFillApp(fill, fillOpacity, stroke, strokeW)
	}
}

function makeLabelNode(
	text: string,
	x: number,
	y: number,
	fontSize: number,
	align: 'left' | 'center' | 'right' = 'center',
	color = '#3b312a',
	fontWeight = 500,
	fontFamily: 'Raleway' | 'DM Serif Display' | 'Source Code Pro' = 'Raleway',
	letterSpacing = 0
): VectorTextNode {
	return {
		id: makeId('gtxt'),
		name: `Label: ${text}`,
		type: 'text',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: IDENTITY_MATRIX,
		text,
		x,
		y,
		fontFamily,
		fontSize,
		fontWeight,
		italic: false,
		letterSpacing,
		lineHeight: 1.15,
		align,
		mode: 'point',
		appearance: makeFillApp(color, 1)
	}
}

/** Builds a smooth Catmull-Rom cubic polyline or straight polyline path. */
function buildSeriesCurveNodes(
	pts: ReadonlyArray<{ x: number; y: number }>,
	smooth: boolean
): VectorAnchorNode[] {
	return pts.map((p, i) => {
		if (!smooth || pts.length < 3) {
			return createCornerNode(p.x, p.y)
		}
		const prev = pts[Math.max(0, i - 1)]!
		const next = pts[Math.min(pts.length - 1, i + 1)]!
		const tx = (next.x - prev.x) / 6
		const ty = (next.y - prev.y) / 6
		return {
			id: makeId('pt'),
			x: p.x,
			y: p.y,
			inX: i === 0 ? 0 : -tx,
			inY: i === 0 ? 0 : -ty,
			outX: i === pts.length - 1 ? 0 : tx,
			outY: i === pts.length - 1 ? 0 : ty,
			kind: 'smooth'
		}
	})
}

/** Exact circular/annular pie wedge built from multi-quadrant cubic Bézier arcs. */
function buildPieSlicePath(
	cx: number,
	cy: number,
	outerR: number,
	innerR: number,
	startRad: number,
	endRad: number
): VectorPathSpec {
	const sweep = Math.max(0.001, Math.min(Math.PI * 1.9999, endRad - startRad))
	const steps = Math.max(1, Math.ceil(sweep / (Math.PI * 0.5)))
	const dt = sweep / steps
	const k = (4 / 3) * Math.tan(dt / 4)

	const nodes: VectorAnchorNode[] = []
	const pushArc = (radius: number, a0: number, dir: 1 | -1) => {
		for (let i = 0; i < steps; i++) {
			const ang0 = a0 + dir * i * dt
			const ang1 = a0 + dir * (i + 1) * dt
			const c0 = Math.cos(ang0)
			const s0 = Math.sin(ang0)
			const c1 = Math.cos(ang1)
			const s1 = Math.sin(ang1)
			const x0 = cx + radius * c0
			const y0 = cy + radius * s0
			const x1 = cx + radius * c1
			const y1 = cy + radius * s1
			const outX = -dir * s0 * radius * k
			const outY = dir * c0 * radius * k
			const inX = dir * s1 * radius * k
			const inY = -dir * c1 * radius * k

			if (i === 0) {
				if (nodes.length === 0) {
					nodes.push({ id: makeId('pt'), x: x0, y: y0, inX: 0, inY: 0, outX, outY, kind: 'corner' })
				} else {
					const last = nodes[nodes.length - 1]!
					if (Math.hypot(last.x - x0, last.y - y0) < 0.5) {
						last.outX = outX
						last.outY = outY
					} else {
						nodes.push({
							id: makeId('pt'),
							x: x0,
							y: y0,
							inX: 0,
							inY: 0,
							outX,
							outY,
							kind: 'corner'
						})
					}
				}
			} else {
				const prev = nodes[nodes.length - 1]!
				prev.outX = outX
				prev.outY = outY
			}
			nodes.push({ id: makeId('pt'), x: x1, y: y1, inX, inY, outX: 0, outY: 0, kind: 'corner' })
		}
	}

	pushArc(outerR, startRad, 1)
	if (innerR > 1) {
		pushArc(innerR, startRad + sweep, -1)
	} else {
		nodes.push(createCornerNode(cx, cy))
	}

	return {
		subPaths: [{ id: makeId('piesp'), closed: true, nodes }],
		fillRule: 'nonzero'
	}
}

function niceScaleMax(rawMax: number): number {
	const v = Math.max(1e-3, rawMax)
	const exp = Math.floor(Math.log10(v))
	const base = Math.pow(10, exp)
	const norm = v / base
	const step =
		norm <= 1
			? 1
			: norm <= 1.2
				? 1.2
				: norm <= 1.5
					? 1.5
					: norm <= 2
						? 2
						: norm <= 2.5
							? 2.5
							: norm <= 3
								? 3
								: norm <= 4
									? 4
									: norm <= 5
										? 5
										: norm <= 6
											? 6
											: norm <= 8
												? 8
												: 10
	return step * base
}

function formatTickValue(v: number): string {
	if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k`
	return Number.isInteger(v) ? String(v) : v.toFixed(1)
}

function buildGlassCardAppearance(
	theme: VectorGraphThemeDef,
	backdropGlass?: boolean
): VectorAppearance {
	// When real GPU Backdrop Glass is active, keep a light translucent glaze (0.14..0.16, safely
	// above the 0.03 preserveContent SDF threshold) so GPU refraction + Fresnel rim shine through
	// cleanly while all chart series, axes & typography composite at 100% sharpness on top!
	const baseOpacity = backdropGlass ? (theme.isDark ? 0.14 : 0.16) : theme.cardOpacity
	const fills: VectorAppearance['fills'] = [
		{
			id: makeId('gcard-f'),
			visible: true,
			opacity: baseOpacity,
			blendMode: 'normal',
			paint:
				theme.cardFillTop === theme.cardFillBottom
					? { kind: 'solid', color: theme.cardFillTop }
					: {
							kind: 'linear-gradient',
							x1: 0,
							y1: 0,
							x2: 1,
							y2: 1,
							units: 'objectBoundingBox',
							stops: [
								{ offset: 0, color: theme.cardFillTop },
								{ offset: 1, color: theme.cardFillBottom }
							]
						}
		}
	]
	if (!backdropGlass && theme.isGlass && theme.sheenOpacity > 0.01) {
		fills.push({
			id: makeId('gcard-sheen'),
			visible: true,
			opacity: theme.sheenOpacity,
			blendMode: 'screen',
			paint: {
				kind: 'linear-gradient',
				x1: 0,
				y1: 0,
				x2: 0.7,
				y2: 0.55,
				units: 'objectBoundingBox',
				stops: [
					{ offset: 0, color: theme.sheenColor, opacity: 1 },
					{ offset: 0.45, color: theme.sheenColor, opacity: 0.22 },
					{ offset: 1, color: theme.cardFillBottom, opacity: 0 }
				]
			}
		})
	}
	const strokes: VectorAppearance['strokes'] = []
	if (theme.outerBorderOpacity > 0.01 && theme.outerBorderColor !== 'none') {
		strokes.push({
			id: makeId('gcard-out'),
			visible: true,
			opacity: theme.outerBorderOpacity,
			blendMode: 'normal',
			paint: { kind: 'solid', color: theme.outerBorderColor },
			width: 1,
			align: 'outside',
			cap: 'round',
			join: 'round',
			miterLimit: 4
		})
	}
	if (theme.innerRimOpacity > 0.01 && theme.innerRimWidth > 0 && theme.innerRimColor !== 'none') {
		strokes.push({
			id: makeId('gcard-in'),
			visible: true,
			opacity: theme.innerRimOpacity,
			blendMode: 'normal',
			paint: { kind: 'solid', color: theme.innerRimColor },
			width: theme.innerRimWidth,
			align: 'inside',
			cap: 'round',
			join: 'round',
			miterLimit: 4
		})
	}
	return { fills, strokes }
}

/**
 * Generates a complete resolution-independent `VectorScene` for any of the **6 Live Graph Types**
 * (`column`, `line`, `area`, `pie`, `radar`, `scatter`), styled via Atelier Dark/Écru Glass or
 * Editorial themes and embedding `spec` on `root.graphSpec`.
 */
export function buildGraphVectorScene(
	spec: VectorGraphSpec,
	width: number,
	height: number,
	brandKit?: BrandKit
): VectorScene {
	const w = Math.max(160, Math.round(width))
	const h = Math.max(120, Math.round(height))
	const theme = getGraphThemeDef(spec.themeId)
	const palette = resolveGraphPalette(spec, brandKit)
	const colorAt = (idx: number) => palette[idx % palette.length] ?? theme.palette[0]!
	const children: VectorNode[] = []

	// 1. Tactile Glass / Editorial Card Plate (omitted on `transparent` unless Backdrop Glass is ON)
	if (theme.family !== 'transparent') {
		children.push(
			makeRoundedRectNode(
				'Chart Card',
				0,
				0,
				w,
				h,
				theme.cardRadius,
				buildGlassCardAppearance(theme, spec.backdropGlass)
			)
		)
		if (theme.topAccentColor) {
			children.push(
				makeRoundedRectNode(
					'Top Accent Rule',
					22,
					0,
					Math.min(72, w * 0.22),
					3,
					[0, 0, 2, 2],
					makeFillApp(theme.topAccentColor, 0.92)
				)
			)
		}
	} else if (spec.backdropGlass) {
		children.push(
			makeRoundedRectNode(
				'Chart Card',
				0,
				0,
				w,
				h,
				16,
				makeFillApp('#fdfbf7', 0.08, '#ffffff', 1.2)
			)
		)
	}

	// 2. Editorial Typography Header (DM Serif Display Title + Optional Muted Subtitle)
	const hasTitle = Boolean(spec.title?.trim())
	const hasSub = Boolean(spec.subtitle?.trim())
	const headerH = hasTitle ? (hasSub ? 48 : 34) : 14
	if (hasTitle) {
		children.push(
			makeLabelNode(
				spec.title!.trim(),
				24,
				28,
				17,
				'left',
				theme.titleColor,
				600,
				'DM Serif Display'
			)
		)
	}
	if (hasSub) {
		children.push(
			makeLabelNode(
				spec.subtitle!.trim(),
				24,
				hasTitle ? 43 : 24,
				10.5,
				'left',
				theme.subtitleColor,
				500,
				'Raleway',
				0.2
			)
		)
	}

	const legendItems =
		spec.kind === 'pie'
			? spec.rows.map((r, i) => ({ label: r.label, color: colorAt(i) }))
			: spec.kind === 'scatter'
				? spec.headers.slice(1).map((hdr, i) => ({ label: hdr, color: colorAt(i) }))
				: spec.headers.map((hdr, i) => ({ label: hdr, color: colorAt(i) }))

	const showLegend = spec.showLegend !== false && legendItems.length > 0
	const legendH = showLegend ? 28 : 10
	const padL = spec.kind === 'pie' || spec.kind === 'radar' ? 24 : 50
	const padR = 24
	const padT = headerH + 14
	const padB = legendH + (spec.kind === 'pie' || spec.kind === 'radar' ? 14 : 30)
	const plotX = padL
	const plotY = padT
	const plotW = Math.max(60, w - padL - padR)
	const plotH = Math.max(50, h - padT - padB)

	const seriesCount = Math.max(1, spec.headers.length)
	const rows = spec.rows.length > 0 ? spec.rows : [{ label: 'Item', values: [10] }]
	const barCapR = spec.barRadius ?? 5

	if (spec.kind === 'column') {
		const isHoriz = Boolean(spec.horizontal)
		const isStacked = Boolean(spec.stacked)
		let maxVal = 0
		for (const r of rows) {
			if (isStacked) {
				maxVal = Math.max(
					maxVal,
					r.values.reduce((acc, v) => acc + Math.max(0, v), 0)
				)
			} else {
				for (const v of r.values) maxVal = Math.max(maxVal, v)
			}
		}
		const scaleMax = niceScaleMax(maxVal || 10)
		const ticks = 4

		// Soft dashed hairline grid + Source Code Pro tabular ticks
		for (let t = 0; t <= ticks; t++) {
			const frac = t / ticks
			const tickVal = scaleMax * frac
			if (isHoriz) {
				const gx = plotX + frac * plotW
				if (spec.showGrid !== false && t > 0) {
					children.push(
						makeLineNode(
							`Grid ${t}`,
							gx,
							plotY,
							gx,
							plotY + plotH,
							theme.gridColor,
							1,
							theme.gridOpacity,
							[3, 4]
						)
					)
				}
				children.push(
					makeLabelNode(
						formatTickValue(tickVal),
						gx,
						plotY + plotH + 16,
						9.5,
						'center',
						theme.mutedInkColor,
						500,
						'Source Code Pro'
					)
				)
			} else {
				const gy = plotY + plotH - frac * plotH
				if (spec.showGrid !== false && t > 0) {
					children.push(
						makeLineNode(
							`Grid ${t}`,
							plotX,
							gy,
							plotX + plotW,
							gy,
							theme.gridColor,
							1,
							theme.gridOpacity,
							[3, 4]
						)
					)
				}
				children.push(
					makeLabelNode(
						formatTickValue(tickVal),
						plotX - 10,
						gy + 3,
						9.5,
						'right',
						theme.mutedInkColor,
						500,
						'Source Code Pro'
					)
				)
			}
		}

		// Clean baseline axis only (editorial, no bulky L-box)
		if (isHoriz) {
			children.push(
				makeLineNode(
					'Baseline Axis',
					plotX,
					plotY,
					plotX,
					plotY + plotH,
					theme.axisColor,
					1.2,
					0.85
				)
			)
		} else {
			children.push(
				makeLineNode(
					'Baseline Axis',
					plotX,
					plotY + plotH,
					plotX + plotW,
					plotY + plotH,
					theme.axisColor,
					1.2,
					0.85
				)
			)
		}

		const groupSpan = (isHoriz ? plotH : plotW) / rows.length
		const groupPad = groupSpan * 0.2
		const innerSpan = Math.max(8, groupSpan - groupPad * 2)

		for (let rIdx = 0; rIdx < rows.length; rIdx++) {
			const row = rows[rIdx]!
			const gStart = (isHoriz ? plotY : plotX) + rIdx * groupSpan + groupPad
			if (isHoriz) {
				children.push(
					makeLabelNode(
						row.label,
						plotX - 10,
						gStart + innerSpan * 0.5 + 3.5,
						10.5,
						'right',
						theme.inkColor,
						600
					)
				)
			} else {
				children.push(
					makeLabelNode(
						row.label,
						gStart + innerSpan * 0.5,
						plotY + plotH + 16,
						10.5,
						'center',
						theme.inkColor,
						600
					)
				)
			}

			let stackAcc = 0
			for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
				const val = Math.max(0, row.values[sIdx] ?? 0)
				const col = colorAt(sIdx)
				const barApp = makeVerticalGradientApp(
					adjustHexLightness(col, theme.isDark ? 0.16 : 0.12),
					adjustHexLightness(col, theme.isDark ? -0.06 : -0.08),
					0.96,
					0.98,
					isHoriz
				)

				if (isStacked) {
					const lenPx = (val / scaleMax) * (isHoriz ? plotW : plotH)
					const offPx = (stackAcc / scaleMax) * (isHoriz ? plotW : plotH)
					const isLastSeg = sIdx === seriesCount - 1
					stackAcc += val
					if (lenPx < 0.5) continue
					if (isHoriz) {
						const r = isLastSeg ? Math.min(barCapR, innerSpan * 0.4, lenPx * 0.5) : 0
						children.push(
							makeRoundedRectNode(
								`${row.label} · ${spec.headers[sIdx]}`,
								plotX + offPx,
								gStart,
								lenPx,
								innerSpan,
								[0, r, r, 0],
								barApp
							)
						)
					} else {
						const r = isLastSeg ? Math.min(barCapR, innerSpan * 0.4, lenPx * 0.5) : 0
						children.push(
							makeRoundedRectNode(
								`${row.label} · ${spec.headers[sIdx]}`,
								gStart,
								plotY + plotH - offPx - lenPx,
								innerSpan,
								lenPx,
								[r, r, 0, 0],
								barApp
							)
						)
					}
				} else {
					const barGap = seriesCount > 1 ? 4 : 0
					const barW = Math.max(4, (innerSpan - barGap * (seriesCount - 1)) / seriesCount)
					const lenPx = (val / scaleMax) * (isHoriz ? plotW : plotH)
					const pos = gStart + sIdx * (barW + barGap)
					const r = Math.min(barCapR, barW * 0.42, lenPx * 0.45)
					if (isHoriz) {
						children.push(
							makeRoundedRectNode(
								`${row.label} · ${spec.headers[sIdx]}`,
								plotX,
								pos,
								lenPx,
								barW,
								[0, r, r, 0],
								barApp
							)
						)
						if (spec.showValues) {
							children.push(
								makeLabelNode(
									formatTickValue(val),
									plotX + lenPx + 6,
									pos + barW * 0.5 + 3,
									9.5,
									'left',
									theme.inkColor,
									600,
									'Source Code Pro'
								)
							)
						}
					} else {
						const by = plotY + plotH - lenPx
						children.push(
							makeRoundedRectNode(
								`${row.label} · ${spec.headers[sIdx]}`,
								pos,
								by,
								barW,
								lenPx,
								[r, r, 0, 0],
								barApp
							)
						)
						if (spec.showValues) {
							children.push(
								makeLabelNode(
									formatTickValue(val),
									pos + barW * 0.5,
									by - 6,
									9.5,
									'center',
									theme.inkColor,
									600,
									'Source Code Pro'
								)
							)
						}
					}
				}
			}
		}
	} else if (spec.kind === 'line' || spec.kind === 'area') {
		const isArea = spec.kind === 'area'
		const isStacked = isArea && Boolean(spec.stacked)
		let maxVal = 0
		for (const r of rows) {
			if (isStacked) {
				maxVal = Math.max(
					maxVal,
					r.values.reduce((acc, v) => acc + Math.max(0, v), 0)
				)
			} else {
				for (const v of r.values) maxVal = Math.max(maxVal, v)
			}
		}
		const scaleMax = niceScaleMax(maxVal || 10)
		const ticks = 4
		for (let t = 0; t <= ticks; t++) {
			const frac = t / ticks
			const gy = plotY + plotH - frac * plotH
			if (spec.showGrid !== false && t > 0) {
				children.push(
					makeLineNode(
						`Grid ${t}`,
						plotX,
						gy,
						plotX + plotW,
						gy,
						theme.gridColor,
						1,
						theme.gridOpacity,
						[3, 4]
					)
				)
			}
			children.push(
				makeLabelNode(
					formatTickValue(scaleMax * frac),
					plotX - 10,
					gy + 3,
					9.5,
					'right',
					theme.mutedInkColor,
					500,
					'Source Code Pro'
				)
			)
		}
		children.push(
			makeLineNode(
				'Baseline Axis',
				plotX,
				plotY + plotH,
				plotX + plotW,
				plotY + plotH,
				theme.axisColor,
				1.2,
				0.85
			)
		)

		const xStep = rows.length > 1 ? plotW / (rows.length - 1) : 0
		for (let rIdx = 0; rIdx < rows.length; rIdx++) {
			const rx = rows.length > 1 ? plotX + rIdx * xStep : plotX + plotW * 0.5
			children.push(
				makeLabelNode(
					rows[rIdx]!.label,
					rx,
					plotY + plotH + 16,
					10.5,
					'center',
					theme.inkColor,
					600
				)
			)
		}

		const cumBase = new Array<number>(rows.length).fill(0)
		for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
			const col = colorAt(sIdx)
			const pts = rows.map((r, rIdx) => {
				const val = Math.max(0, r.values[sIdx] ?? 0)
				const topVal = isStacked ? cumBase[rIdx]! + val : val
				const x = rows.length > 1 ? plotX + rIdx * xStep : plotX + plotW * 0.5
				const y = plotY + plotH - (topVal / scaleMax) * plotH
				return { x, y, val, baseY: plotY + plotH - (cumBase[rIdx]! / scaleMax) * plotH }
			})

			// Translucent vertical gradient wash (lush on Area, subtle glass glow under primary Line)
			if (pts.length >= 2 && (isArea || (theme.isGlass && sIdx === 0))) {
				const topNodes = buildSeriesCurveNodes(pts, Boolean(spec.smoothCurve))
				const botNodes = [...pts]
					.reverse()
					.map((p) => createCornerNode(p.x, isStacked ? p.baseY : plotY + plotH))
				const areaNode: VectorPathNode = {
					id: makeId('garea'),
					name: `${spec.headers[sIdx]} Area`,
					type: 'path',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					transform: IDENTITY_MATRIX,
					path: {
						subPaths: [{ id: makeId('sp'), closed: true, nodes: [...topNodes, ...botNodes] }],
						fillRule: 'nonzero'
					},
					appearance: makeVerticalGradientApp(
						col,
						col,
						isArea ? (theme.isDark ? 0.4 : 0.34) : 0.14,
						0.02,
						false
					)
				}
				children.push(areaNode)
			}

			if (pts.length >= 2) {
				const strokeNode: VectorPathNode = {
					id: makeId('gcurve'),
					name: `${spec.headers[sIdx]} Line`,
					type: 'path',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					transform: IDENTITY_MATRIX,
					path: {
						subPaths: [
							{
								id: makeId('sp'),
								closed: false,
								nodes: buildSeriesCurveNodes(pts, Boolean(spec.smoothCurve))
							}
						],
						fillRule: 'nonzero'
					},
					appearance: makeFillApp('none', 1, col, 2.6)
				}
				children.push(strokeNode)
			}

			for (const p of pts) {
				children.push(
					makeCircleNode(`${spec.headers[sIdx]} Pt`, p.x, p.y, 4.2, theme.pointCoreColor, col, 2.3)
				)
			}

			if (isStacked) {
				for (let rIdx = 0; rIdx < rows.length; rIdx++) {
					cumBase[rIdx]! += Math.max(0, rows[rIdx]!.values[sIdx] ?? 0)
				}
			}
		}
	} else if (spec.kind === 'pie') {
		const cx = plotX + plotW * 0.5
		const cy = plotY + plotH * 0.5
		const outerR = Math.max(30, Math.min(plotW, plotH) * 0.45)
		const innerR = outerR * Math.max(0, Math.min(0.82, spec.donutRatio ?? 0))
		const vals = rows.map((r) => Math.max(0, r.values[0] ?? 0))
		const total = vals.reduce((a, b) => a + b, 0) || 1
		let curAngle = -Math.PI * 0.5

		for (let i = 0; i < rows.length; i++) {
			const val = vals[i]!
			const frac = val / total
			const nextAngle = curAngle + frac * Math.PI * 2
			const midAngle = (curAngle + nextAngle) * 0.5
			const explode = spec.explodeIndex === i ? outerR * 0.07 : 0
			const sx = cx + Math.cos(midAngle) * explode
			const sy = cy + Math.sin(midAngle) * explode
			const col = colorAt(i)
			const slicePath = buildPieSlicePath(sx, sy, outerR, innerR, curAngle, nextAngle)
			const sliceApp = makeVerticalGradientApp(
				adjustHexLightness(col, theme.isDark ? 0.14 : 0.1),
				adjustHexLightness(col, -0.06),
				0.98,
				0.98
			)
			sliceApp.strokes.push({
				id: makeId('gs'),
				visible: true,
				opacity: 0.9,
				blendMode: 'normal',
				paint: { kind: 'solid', color: theme.sliceGapColor },
				width: 2,
				align: 'center',
				cap: 'round',
				join: 'round',
				miterLimit: 4
			})
			children.push({
				id: makeId('gslice'),
				name: `${rows[i]!.label} (${Math.round(frac * 100)}%)`,
				type: 'path',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				transform: IDENTITY_MATRIX,
				path: slicePath,
				appearance: sliceApp
			})

			if (spec.showValues !== false && frac >= 0.07) {
				const lr = innerR > 1 ? (outerR + innerR) * 0.5 : outerR * 0.64
				const lx = sx + Math.cos(midAngle) * lr
				const ly = sy + Math.sin(midAngle) * lr + 3.5
				children.push(
					makeLabelNode(
						`${Math.round(frac * 100)}%`,
						lx,
						ly,
						10,
						'center',
						'#ffffff',
						700,
						'Source Code Pro'
					)
				)
			}
			curAngle = nextAngle
		}

		// Editorial Center KPI Readout inside Donut Ring
		if (innerR >= 26) {
			children.push(
				makeLabelNode(
					formatTickValue(total),
					cx,
					cy + 2,
					18,
					'center',
					theme.titleColor,
					600,
					'DM Serif Display'
				)
			)
			children.push(
				makeLabelNode('TOTAL', cx, cy + 16, 8.5, 'center', theme.mutedInkColor, 600, 'Raleway', 1.4)
			)
		}
	} else if (spec.kind === 'radar') {
		const cx = plotX + plotW * 0.5
		const cy = plotY + plotH * 0.5
		const radius = Math.max(34, Math.min(plotW, plotH) * 0.41)
		const axes = Math.max(3, rows.length)
		let maxVal = 0
		for (const r of rows) for (const v of r.values) maxVal = Math.max(maxVal, v)
		const scaleMax = niceScaleMax(maxVal || 100)

		if (spec.showGrid !== false) {
			for (let ring = 1; ring <= 4; ring++) {
				const rr = (radius * ring) / 4
				const ringNodes = Array.from({ length: axes }, (_, i) => {
					const ang = -Math.PI * 0.5 + (i * Math.PI * 2) / axes
					return createCornerNode(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr)
				})
				const ringApp = makeFillApp('none', 1, theme.gridColor, 1)
				if (ringApp.strokes[0]) {
					ringApp.strokes[0].opacity = theme.gridOpacity
					if (ring < 4) ringApp.strokes[0].dashArray = [3, 3]
				}
				children.push({
					id: makeId('gradar-ring'),
					name: `Radar Ring ${ring}`,
					type: 'path',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					transform: IDENTITY_MATRIX,
					path: {
						subPaths: [{ id: makeId('sp'), closed: true, nodes: ringNodes }],
						fillRule: 'nonzero'
					},
					appearance: ringApp
				})
			}
		}

		for (let i = 0; i < axes; i++) {
			const ang = -Math.PI * 0.5 + (i * Math.PI * 2) / axes
			const ex = cx + Math.cos(ang) * radius
			const ey = cy + Math.sin(ang) * radius
			children.push(
				makeLineNode(`Spoke ${i}`, cx, cy, ex, ey, theme.gridColor, 1, theme.gridOpacity * 0.9)
			)
			const lx = cx + Math.cos(ang) * (radius + 17)
			const ly = cy + Math.sin(ang) * (radius + 15) + 3.5
			children.push(makeLabelNode(rows[i]!.label, lx, ly, 10.5, 'center', theme.inkColor, 600))
		}

		for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
			const col = colorAt(sIdx)
			const polyPts = rows.map((r, i) => {
				const ang = -Math.PI * 0.5 + (i * Math.PI * 2) / axes
				const val = Math.max(0, r.values[sIdx] ?? 0)
				const rr = (val / scaleMax) * radius
				return { x: cx + Math.cos(ang) * rr, y: cy + Math.sin(ang) * rr }
			})
			children.push({
				id: makeId('gradar-s'),
				name: spec.headers[sIdx] ?? `Series ${sIdx + 1}`,
				type: 'path',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				transform: IDENTITY_MATRIX,
				path: {
					subPaths: [
						{
							id: makeId('sp'),
							closed: true,
							nodes: polyPts.map((p) => createCornerNode(p.x, p.y))
						}
					],
					fillRule: 'nonzero'
				},
				appearance: makeFillApp(col, theme.isDark ? 0.28 : 0.22, col, 2.2)
			})
			for (const p of polyPts) {
				children.push(
					makeCircleNode(`Radar Pt ${sIdx + 1}`, p.x, p.y, 3.2, theme.pointCoreColor, col, 1.8)
				)
			}
		}
	} else if (spec.kind === 'scatter') {
		const hasExplicitX = seriesCount >= 2
		const ySeriesCount = hasExplicitX ? seriesCount - 1 : 1
		let maxX = 0
		let maxY = 0
		for (let rIdx = 0; rIdx < rows.length; rIdx++) {
			const r = rows[rIdx]!
			const xVal = hasExplicitX ? (r.values[0] ?? rIdx + 1) : rIdx + 1
			maxX = Math.max(maxX, xVal)
			for (let yi = 0; yi < ySeriesCount; yi++) {
				const yVal = r.values[hasExplicitX ? yi + 1 : 0] ?? 0
				maxY = Math.max(maxY, yVal)
			}
		}
		const scaleMaxX = niceScaleMax(maxX || 10)
		const scaleMaxY = niceScaleMax(maxY || 10)

		for (let t = 0; t <= 4; t++) {
			const frac = t / 4
			const gx = plotX + frac * plotW
			const gy = plotY + plotH - frac * plotH
			if (spec.showGrid !== false && t > 0) {
				children.push(
					makeLineNode(
						`VGrid ${t}`,
						gx,
						plotY,
						gx,
						plotY + plotH,
						theme.gridColor,
						1,
						theme.gridOpacity * 0.8,
						[3, 4]
					)
				)
				children.push(
					makeLineNode(
						`HGrid ${t}`,
						plotX,
						gy,
						plotX + plotW,
						gy,
						theme.gridColor,
						1,
						theme.gridOpacity * 0.8,
						[3, 4]
					)
				)
			}
			children.push(
				makeLabelNode(
					formatTickValue(scaleMaxX * frac),
					gx,
					plotY + plotH + 16,
					9.5,
					'center',
					theme.mutedInkColor,
					500,
					'Source Code Pro'
				)
			)
			children.push(
				makeLabelNode(
					formatTickValue(scaleMaxY * frac),
					plotX - 10,
					gy + 3,
					9.5,
					'right',
					theme.mutedInkColor,
					500,
					'Source Code Pro'
				)
			)
		}
		children.push(
			makeLineNode(
				'Baseline Axis',
				plotX,
				plotY + plotH,
				plotX + plotW,
				plotY + plotH,
				theme.axisColor,
				1.2,
				0.85
			)
		)

		for (let yi = 0; yi < ySeriesCount; yi++) {
			const col = colorAt(yi)
			const pts = rows.map((r, rIdx) => {
				const xv = hasExplicitX ? (r.values[0] ?? rIdx + 1) : rIdx + 1
				const yv = r.values[hasExplicitX ? yi + 1 : 0] ?? 0
				return {
					xv,
					yv,
					px: plotX + (Math.max(0, xv) / scaleMaxX) * plotW,
					py: plotY + plotH - (Math.max(0, yv) / scaleMaxY) * plotH
				}
			})

			if (spec.showTrendline && pts.length >= 2) {
				const n = pts.length
				let sumX = 0
				let sumY = 0
				let sumXY = 0
				let sumXX = 0
				for (const p of pts) {
					sumX += p.xv
					sumY += p.yv
					sumXY += p.xv * p.yv
					sumXX += p.xv * p.xv
				}
				const denom = n * sumXX - sumX * sumX
				if (Math.abs(denom) > 1e-6) {
					const slope = (n * sumXY - sumX * sumY) / denom
					const intercept = (sumY - slope * sumX) / n
					const y0 = Math.max(0, Math.min(scaleMaxY, intercept))
					const y1 = Math.max(0, Math.min(scaleMaxY, slope * scaleMaxX + intercept))
					children.push(
						makeLineNode(
							`Trendline ${yi + 1}`,
							plotX,
							plotY + plotH - (y0 / scaleMaxY) * plotH,
							plotX + plotW,
							plotY + plotH - (y1 / scaleMaxY) * plotH,
							col,
							1.6,
							0.78,
							[5, 4]
						)
					)
				}
			}

			for (const p of pts) {
				children.push(
					makeCircleNode(`Scatter Halo ${yi + 1}`, p.px, p.py, 8.2, col, undefined, 0, 0.2)
				)
				children.push(
					makeCircleNode(`Scatter ${yi + 1}`, p.px, p.py, 4.6, col, theme.pointCoreColor, 1.5)
				)
			}
		}
	}

	// 3. Refined Circular-Dot Legend Strip at bottom
	if (showLegend) {
		const itemSpan = Math.min(104, (w - 36) / Math.max(1, legendItems.length))
		const totalLegW = itemSpan * legendItems.length
		let lx = (w - totalLegW) * 0.5
		const ly = h - 14
		for (const item of legendItems) {
			children.push(makeCircleNode(`Legend ${item.label}`, lx + 4.5, ly - 2.5, 4.2, item.color))
			children.push(
				makeLabelNode(item.label.slice(0, 14), lx + 13, ly + 1, 10, 'left', theme.inkColor, 500)
			)
			lx += itemSpan
		}
	}

	return {
		version: 1,
		viewBox: { x: 0, y: 0, width: w, height: h },
		sourceKind: 'native',
		root: {
			id: makeId('groot'),
			name: spec.title?.trim() || `${spec.kind} Graph`,
			type: 'group',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			transform: IDENTITY_MATRIX,
			graphSpec: structuredClone(spec),
			children
		}
	}
}

/** Detaches `graphSpec` so every chart bar, slice, or curve becomes ordinary editable vector geometry. */
export function expandGraphScene(scene: VectorScene): VectorScene | null {
	if (!scene.root.graphSpec) return null
	const next = structuredClone(scene)
	delete next.root.graphSpec
	return next
}
