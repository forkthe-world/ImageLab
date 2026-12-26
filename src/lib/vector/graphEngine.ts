// 6-Type Live Parametric Vector Graph Engine (Phase 5B)
// -----------------------------------------------------
// Description: Zero-dependency pure-TS vector chart generator supporting Column/Bar (clustered &
// stacked), Line (straight & Catmull-Rom smooth), Area (layered & stacked), Pie/Donut (exact cubic
// arcs + exploded slice), Radar (spider-web), and Scatter (+ least-squares linear trendline),
// with Excel/Sheets CSV/TSV parser and Brand Kit palette synchronization.

import { makeId } from '../id'
import type {
	BrandKit,
	VectorAnchorNode,
	VectorGraphKind,
	VectorGraphRow,
	VectorGraphSpec,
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

/** Default zero-purple Atelier editorial data palette. */
export const ATELIER_GRAPH_PALETTE: readonly string[] = [
	'#c4681e', // Burnished Copper
	'#3e6b58', // Studio Sage
	'#d49a2a', // Ochre Amber
	'#4f6b7d', // Slate Teal
	'#8a5429', // Roasted Umber
	'#b84a39' // Terracotta Crimson
]

export function resolveGraphPalette(spec: VectorGraphSpec, brandKit?: BrandKit): string[] {
	if (spec.useBrandKit && brandKit && brandKit.swatches.length > 0) {
		const valid = brandKit.swatches
			.map((s) => s.hex)
			.filter((h) => /^#[0-9a-f]{6}$/i.test(h))
		if (valid.length > 0) return valid
	}
	if (spec.paletteColors && spec.paletteColors.length > 0) {
		return spec.paletteColors
	}
	return [...ATELIER_GRAPH_PALETTE]
}

export function buildDefaultGraphSpec(
	kind: VectorGraphKind = 'column',
	brandKit?: BrandKit
): VectorGraphSpec {
	const palette =
		brandKit && brandKit.swatches.length >= 3
			? brandKit.swatches.slice(0, 6).map((s) => s.hex)
			: [...ATELIER_GRAPH_PALETTE]

	if (kind === 'pie') {
		return {
			kind: 'pie',
			title: 'Studio Allocation',
			headers: ['Share'],
			rows: [
				{ label: 'Design', values: [38] },
				{ label: 'Photo', values: [27] },
				{ label: 'Vector', values: [21] },
				{ label: 'Print', values: [14] }
			],
			donutRatio: 0.42,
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
	const delim = first.includes('\t') ? '\t' : first.includes(';') && !first.includes(',') ? ';' : ','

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

	const headerCells = splitRow(first)
	if (headerCells.length < 2) return null
	const headers = headerCells.slice(1).map((h, i) => h || `Series ${i + 1}`)

	const rows: VectorGraphRow[] = []
	for (let r = 1; r < lines.length; r++) {
		const cells = splitRow(lines[r]!)
		if (cells.length === 0) continue
		const label = cells[0] || `Row ${r}`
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
export function transposeGraphData(
	spec: Pick<VectorGraphSpec, 'headers' | 'rows'>
): { headers: string[]; rows: VectorGraphRow[] } {
	const nextHeaders = spec.rows.map((r) => r.label)
	const nextRows: VectorGraphRow[] = spec.headers.map((h, sIdx) => ({
		label: h,
		values: spec.rows.map((r) => r.values[sIdx] ?? 0)
	}))
	return { headers: nextHeaders, rows: nextRows }
}

function makeFillApp(color: string, opacity = 1, strokeColor?: string, strokeWidth = 0): VectorAppearance {
	return {
		fills:
			color !== 'none'
				? [{ id: makeId('gf'), visible: true, opacity, blendMode: 'normal', paint: { kind: 'solid', color } }]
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

function makeRectNode(
	name: string,
	x: number,
	y: number,
	w: number,
	h: number,
	fill: string,
	opacity = 1,
	stroke?: string,
	strokeW = 0
): VectorPathNode {
	const rw = Math.max(0.5, w)
	const rh = Math.max(0.5, h)
	return {
		id: makeId('grect'),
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
						createCornerNode(x, y),
						createCornerNode(x + rw, y),
						createCornerNode(x + rw, y + rh),
						createCornerNode(x, y + rh)
					]
				}
			],
			fillRule: 'nonzero'
		},
		appearance: makeFillApp(fill, opacity, stroke, strokeW)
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
	strokeW = 0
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
						{ id: makeId('pt'), x: cx, y: cy - r, inX: -k, inY: 0, outX: k, outY: 0, kind: 'symmetric' },
						{ id: makeId('pt'), x: cx + r, y: cy, inX: 0, inY: -k, outX: 0, outY: k, kind: 'symmetric' },
						{ id: makeId('pt'), x: cx, y: cy + r, inX: k, inY: 0, outX: -k, outY: 0, kind: 'symmetric' },
						{ id: makeId('pt'), x: cx - r, y: cy, inX: 0, inY: k, outX: 0, outY: -k, kind: 'symmetric' }
					]
				}
			],
			fillRule: 'nonzero'
		},
		appearance: makeFillApp(fill, 1, stroke, strokeW)
	}
}

function makeLabelNode(
	text: string,
	x: number,
	y: number,
	fontSize: number,
	align: 'left' | 'center' | 'right' = 'center',
	color = '#3b312a',
	fontWeight = 500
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
		fontFamily: 'Raleway',
		fontSize,
		fontWeight,
		italic: false,
		letterSpacing: 0,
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
						nodes.push({ id: makeId('pt'), x: x0, y: y0, inX: 0, inY: 0, outX, outY, kind: 'corner' })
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

/**
 * Generates a complete resolution-independent `VectorScene` for any of the **6 Live Graph Types**
 * (`column`, `line`, `area`, `pie`, `radar`, `scatter`), embedding `spec` on `root.graphSpec`!
 */
export function buildGraphVectorScene(
	spec: VectorGraphSpec,
	width: number,
	height: number,
	brandKit?: BrandKit
): VectorScene {
	const w = Math.max(160, Math.round(width))
	const h = Math.max(120, Math.round(height))
	const palette = resolveGraphPalette(spec, brandKit)
	const colorAt = (idx: number) => palette[idx % palette.length] ?? ATELIER_GRAPH_PALETTE[0]!
	const children: VectorNode[] = []

	// Subtle crisp warm parchment card plate behind chart for readability
	children.push(makeRectNode('Chart Background', 0, 0, w, h, '#fbf8f3', 0.96, '#d9cfc3', 1))

	const titleH = spec.title?.trim() ? 30 : 10
	if (spec.title?.trim()) {
		children.push(makeLabelNode(spec.title.trim(), 22, 24, 15, 'left', '#201815', 700))
	}

	const legendItems =
		spec.kind === 'pie'
			? spec.rows.map((r, i) => ({ label: r.label, color: colorAt(i) }))
			: spec.kind === 'scatter'
				? spec.headers.slice(1).map((hdr, i) => ({ label: hdr, color: colorAt(i) }))
				: spec.headers.map((hdr, i) => ({ label: hdr, color: colorAt(i) }))

	const showLegend = spec.showLegend !== false && legendItems.length > 0
	const legendH = showLegend ? 26 : 6
	const padL = spec.kind === 'pie' || spec.kind === 'radar' ? 24 : 46
	const padR = 22
	const padT = titleH + 14
	const padB = legendH + (spec.kind === 'pie' || spec.kind === 'radar' ? 14 : 32)
	const plotX = padL
	const plotY = padT
	const plotW = Math.max(60, w - padL - padR)
	const plotH = Math.max(50, h - padT - padB)

	const seriesCount = Math.max(1, spec.headers.length)
	const rows = spec.rows.length > 0 ? spec.rows : [{ label: 'Item', values: [10] }]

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

		// Gridlines + value axis ticks
		for (let t = 0; t <= ticks; t++) {
			const frac = t / ticks
			const tickVal = scaleMax * frac
			if (isHoriz) {
				const gx = plotX + frac * plotW
				if (spec.showGrid !== false) {
					children.push(makeLineNode(`Grid ${t}`, gx, plotY, gx, plotY + plotH, '#dcd2c6', 1, 0.85))
				}
				children.push(
					makeLabelNode(formatTickValue(tickVal), gx, plotY + plotH + 16, 10, 'center', '#6b5c51')
				)
			} else {
				const gy = plotY + plotH - frac * plotH
				if (spec.showGrid !== false) {
					children.push(makeLineNode(`Grid ${t}`, plotX, gy, plotX + plotW, gy, '#dcd2c6', 1, 0.85))
				}
				children.push(
					makeLabelNode(formatTickValue(tickVal), plotX - 8, gy + 3, 10, 'right', '#6b5c51')
				)
			}
		}

		// Axis spine
		children.push(makeLineNode('Y Axis', plotX, plotY, plotX, plotY + plotH, '#8a7c70', 1.2))
		children.push(
			makeLineNode('X Axis', plotX, plotY + plotH, plotX + plotW, plotY + plotH, '#8a7c70', 1.2)
		)

		const groupSpan = (isHoriz ? plotH : plotW) / rows.length
		const groupPad = groupSpan * 0.18
		const innerSpan = Math.max(6, groupSpan - groupPad * 2)

		for (let rIdx = 0; rIdx < rows.length; rIdx++) {
			const row = rows[rIdx]!
			const gStart = (isHoriz ? plotY : plotX) + rIdx * groupSpan + groupPad
			if (isHoriz) {
				children.push(
					makeLabelNode(row.label, plotX - 8, gStart + innerSpan * 0.5 + 3, 10.5, 'right', '#201815')
				)
			} else {
				children.push(
					makeLabelNode(row.label, gStart + innerSpan * 0.5, plotY + plotH + 16, 10.5, 'center', '#201815')
				)
			}

			let stackAcc = 0
			for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
				const val = Math.max(0, row.values[sIdx] ?? 0)
				const col = colorAt(sIdx)
				if (isStacked) {
					const lenPx = (val / scaleMax) * (isHoriz ? plotW : plotH)
					const offPx = (stackAcc / scaleMax) * (isHoriz ? plotW : plotH)
					stackAcc += val
					if (isHoriz) {
						children.push(
							makeRectNode(`${row.label} · ${spec.headers[sIdx]}`, plotX + offPx, gStart, lenPx, innerSpan, col)
						)
					} else {
						children.push(
							makeRectNode(
								`${row.label} · ${spec.headers[sIdx]}`,
								gStart,
								plotY + plotH - offPx - lenPx,
								innerSpan,
								lenPx,
								col
							)
						)
					}
				} else {
					const barGap = seriesCount > 1 ? 3 : 0
					const barW = Math.max(3, (innerSpan - barGap * (seriesCount - 1)) / seriesCount)
					const lenPx = (val / scaleMax) * (isHoriz ? plotW : plotH)
					const pos = gStart + sIdx * (barW + barGap)
					if (isHoriz) {
						children.push(
							makeRectNode(`${row.label} · ${spec.headers[sIdx]}`, plotX, pos, lenPx, barW, col)
						)
						if (spec.showValues) {
							children.push(makeLabelNode(formatTickValue(val), plotX + lenPx + 6, pos + barW * 0.5 + 3, 9.5, 'left', '#201815'))
						}
					} else {
						const by = plotY + plotH - lenPx
						children.push(
							makeRectNode(`${row.label} · ${spec.headers[sIdx]}`, pos, by, barW, lenPx, col)
						)
						if (spec.showValues) {
							children.push(makeLabelNode(formatTickValue(val), pos + barW * 0.5, by - 5, 9.5, 'center', '#201815'))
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
				maxVal = Math.max(maxVal, r.values.reduce((acc, v) => acc + Math.max(0, v), 0))
			} else {
				for (const v of r.values) maxVal = Math.max(maxVal, v)
			}
		}
		const scaleMax = niceScaleMax(maxVal || 10)
		const ticks = 4
		for (let t = 0; t <= ticks; t++) {
			const frac = t / ticks
			const gy = plotY + plotH - frac * plotH
			if (spec.showGrid !== false) {
				children.push(makeLineNode(`Grid ${t}`, plotX, gy, plotX + plotW, gy, '#dcd2c6', 1, 0.85))
			}
			children.push(makeLabelNode(formatTickValue(scaleMax * frac), plotX - 8, gy + 3, 10, 'right', '#6b5c51'))
		}
		children.push(makeLineNode('Y Axis', plotX, plotY, plotX, plotY + plotH, '#8a7c70', 1.2))
		children.push(makeLineNode('X Axis', plotX, plotY + plotH, plotX + plotW, plotY + plotH, '#8a7c70', 1.2))

		const xStep = rows.length > 1 ? plotW / (rows.length - 1) : 0
		for (let rIdx = 0; rIdx < rows.length; rIdx++) {
			const rx = rows.length > 1 ? plotX + rIdx * xStep : plotX + plotW * 0.5
			children.push(makeLabelNode(rows[rIdx]!.label, rx, plotY + plotH + 16, 10.5, 'center', '#201815'))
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

			if (isArea && pts.length >= 2) {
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
					appearance: makeFillApp(col, 0.28)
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
							{ id: makeId('sp'), closed: false, nodes: buildSeriesCurveNodes(pts, Boolean(spec.smoothCurve)) }
						],
						fillRule: 'nonzero'
					},
					appearance: makeFillApp('none', 1, col, 2.5)
				}
				children.push(strokeNode)
			}

			for (const p of pts) {
				children.push(makeCircleNode(`${spec.headers[sIdx]} Pt`, p.x, p.y, 4, '#fbf8f3', col, 2.2))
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
		const outerR = Math.max(28, Math.min(plotW, plotH) * 0.44)
		const innerR = outerR * Math.max(0, Math.min(0.82, spec.donutRatio ?? 0))
		const vals = rows.map((r) => Math.max(0, r.values[0] ?? 0))
		const total = vals.reduce((a, b) => a + b, 0) || 1
		let curAngle = -Math.PI * 0.5

		for (let i = 0; i < rows.length; i++) {
			const val = vals[i]!
			const frac = val / total
			const nextAngle = curAngle + frac * Math.PI * 2
			const midAngle = (curAngle + nextAngle) * 0.5
			const explode = spec.explodeIndex === i ? outerR * 0.08 : 0
			const sx = cx + Math.cos(midAngle) * explode
			const sy = cy + Math.sin(midAngle) * explode

			const slicePath = buildPieSlicePath(sx, sy, outerR, innerR, curAngle, nextAngle)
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
				appearance: makeFillApp(colorAt(i), 1, '#fbf8f3', 1.6)
			})

			if (spec.showValues !== false && frac >= 0.06) {
				const lr = innerR > 1 ? (outerR + innerR) * 0.5 : outerR * 0.64
				const lx = sx + Math.cos(midAngle) * lr
				const ly = sy + Math.sin(midAngle) * lr + 3.5
				children.push(makeLabelNode(`${Math.round(frac * 100)}%`, lx, ly, 10.5, 'center', '#ffffff', 700))
			}
			curAngle = nextAngle
		}
	} else if (spec.kind === 'radar') {
		const cx = plotX + plotW * 0.5
		const cy = plotY + plotH * 0.5
		const radius = Math.max(32, Math.min(plotW, plotH) * 0.4)
		const axes = Math.max(3, rows.length)
		let maxVal = 0
		for (const r of rows) for (const v of r.values) maxVal = Math.max(maxVal, v)
		const scaleMax = niceScaleMax(maxVal || 100)

		// Concentric spider-web rings + spokes
		if (spec.showGrid !== false) {
			for (let ring = 1; ring <= 4; ring++) {
				const rr = (radius * ring) / 4
				const ringNodes = Array.from({ length: axes }, (_, i) => {
					const ang = -Math.PI * 0.5 + (i * Math.PI * 2) / axes
					return createCornerNode(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr)
				})
				children.push({
					id: makeId('gradar-ring'),
					name: `Radar Ring ${ring}`,
					type: 'path',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					transform: IDENTITY_MATRIX,
					path: { subPaths: [{ id: makeId('sp'), closed: true, nodes: ringNodes }], fillRule: 'nonzero' },
					appearance: makeFillApp('none', 1, '#d6cbc0', 1)
				})
			}
		}

		for (let i = 0; i < axes; i++) {
			const ang = -Math.PI * 0.5 + (i * Math.PI * 2) / axes
			const ex = cx + Math.cos(ang) * radius
			const ey = cy + Math.sin(ang) * radius
			children.push(makeLineNode(`Spoke ${i}`, cx, cy, ex, ey, '#cbbeb0', 1))
			const lx = cx + Math.cos(ang) * (radius + 16)
			const ly = cy + Math.sin(ang) * (radius + 14) + 3.5
			children.push(makeLabelNode(rows[i]!.label, lx, ly, 10.5, 'center', '#201815', 600))
		}

		for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
			const col = colorAt(sIdx)
			const polyNodes = rows.map((r, i) => {
				const ang = -Math.PI * 0.5 + (i * Math.PI * 2) / axes
				const val = Math.max(0, r.values[sIdx] ?? 0)
				const rr = (val / scaleMax) * radius
				return createCornerNode(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr)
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
				path: { subPaths: [{ id: makeId('sp'), closed: true, nodes: polyNodes }], fillRule: 'nonzero' },
				appearance: makeFillApp(col, 0.24, col, 2.2)
			})
		}
	} else if (spec.kind === 'scatter') {
		// Column 0 is numeric X; columns 1..n are Y series (falls back to index X if single column)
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
			if (spec.showGrid !== false) {
				children.push(makeLineNode(`VGrid ${t}`, gx, plotY, gx, plotY + plotH, '#e3dad0', 1))
				children.push(makeLineNode(`HGrid ${t}`, plotX, gy, plotX + plotW, gy, '#e3dad0', 1))
			}
			children.push(makeLabelNode(formatTickValue(scaleMaxX * frac), gx, plotY + plotH + 16, 10, 'center', '#6b5c51'))
			children.push(makeLabelNode(formatTickValue(scaleMaxY * frac), plotX - 8, gy + 3, 10, 'right', '#6b5c51'))
		}
		children.push(makeLineNode('Y Axis', plotX, plotY, plotX, plotY + plotH, '#8a7c70', 1.2))
		children.push(makeLineNode('X Axis', plotX, plotY + plotH, plotX + plotW, plotY + plotH, '#8a7c70', 1.2))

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

			// Optional least-squares linear regression trendline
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
							0.75,
							[5, 4]
						)
					)
				}
			}

			for (const p of pts) {
				children.push(makeCircleNode(`Scatter ${yi + 1}`, p.px, p.py, 5, col, '#fbf8f3', 1.5))
			}
		}
	}

	// Clean horizontal Legend Strip at bottom
	if (showLegend) {
		const itemSpan = Math.min(96, (w - 32) / Math.max(1, legendItems.length))
		const totalLegW = itemSpan * legendItems.length
		let lx = (w - totalLegW) * 0.5
		const ly = h - 14
		for (const item of legendItems) {
			children.push(makeRectNode(`Legend ${item.label}`, lx, ly - 7, 9, 9, item.color))
			children.push(makeLabelNode(item.label.slice(0, 12), lx + 13, ly + 1, 10, 'left', '#3b312a', 500))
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

