// True DOM/Tree SVG 1.1 & 2 Codec (Importer + Inline Exporter)
// ------------------------------------------------------------
// Description: Parses sanitized SVG markup into a true hierarchical VectorScene — resolving <defs>,
// <linearGradient>, <radialGradient>, <clipPath>, <g transform>, inherited CSS styles, <use>, and
// all SVG shapes (fixing TC-P4-035 Bauhaus collapse & orange clip-rect leaks) — and serializes
// VectorScene back to clean, inline, Illustrator/Figma/Inkscape/3DLab-editable SVG markup.

import { makeId } from '../id'
import { sanitizeSvgMarkup } from '../svgParser'
import type { GradientStop, VectorAnchorNode, VectorPathSpec, VectorSubPath } from '../types'
import {
	booleanMultiRings,
	extractPathSpecWorldRings,
	ringsToFittedVectorPath,
	type PolyRing
} from '../vectorBoolean'
import { BEZIER_CIRCLE_KAPPA, createCornerNode, serializeVectorPathD } from '../vectorPath'
import { parseSvgPathDToSubPaths } from '../vectorTrace'
import {
	computePathTightBounds,
	computeVectorNodeBounds,
	primitiveNodeToPathSpec
} from './bezierMath'
import { evaluateVectorBlendGroup } from './blendEngine'
import { expandGradientStopsWithMidpoints } from './gradientMesh'
import { buildIntertwineRenderPatches } from './intertwine'
import {
	computeMatrixScaleFactor,
	formatSvgTransformAttr,
	IDENTITY_MATRIX,
	isIdentityMatrix,
	multiplyMatrix,
	parseSvgTransformAttr,
	rotateMatrix,
	scaleMatrix,
	transformVectorPath,
	translateMatrix
} from './matrix2d'
import {
	buildDashedSubPaths,
	buildMarkerSubPath,
	expandStrokeToPath,
	sampleSubPathWithArcLength
} from './strokeExpander'
import { applyVectorEffectsToPaths, computeVectorSceneBleed } from './vectorEffects'
import {
	applyEnvelopeToPath,
	applyEnvelopeToVectorNode,
	evaluateRepeatTransforms
} from './warpAndRepeat'
import type {
	Matrix2D,
	VectorAppearance,
	VectorFillEntry,
	VectorGroupNode,
	VectorLinearGradientPaint,
	VectorNode,
	VectorPaint,
	VectorPathNode,
	VectorRadialGradientPaint,
	VectorScene,
	VectorStrokeCap,
	VectorStrokeEntry,
	VectorStrokeJoin,
	VectorTextNode
} from './vectorTypes'

// ---------------------------------------------------------------------------
// Minimal Dual-Runtime XML Element Abstraction (Browser DOMParser + Node Pure-TS Parser)
// ---------------------------------------------------------------------------

interface XmlEl {
	tag: string
	attrs: Record<string, string>
	children: XmlEl[]
	text: string
}

function decodeBasicXmlEntities(s: string): string {
	return s
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&#39;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&amp;/g, '&')
}

function parseXmlNodeFallback(xml: string): XmlEl | null {
	const cleaned = xml
		.replace(/<\?[\s\S]*?\?>/g, '')
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<!DOCTYPE[\s\S]*?>/gi, '')
	const stack: XmlEl[] = []
	let root: XmlEl | null = null
	const tokenRe = /<(\/?)([a-zA-Z0-9:_-]+)([^>]*?)(\/?)>|([^<]+)/g
	let m: RegExpExecArray | null
	while ((m = tokenRe.exec(cleaned)) !== null) {
		if (m[5] !== undefined) {
			const top = stack[stack.length - 1]
			if (top) top.text += decodeBasicXmlEntities(m[5])
			continue
		}
		const isClose = m[1] === '/'
		const rawTag = m[2]!
		const tag = (rawTag.includes(':') ? rawTag.split(':').pop()! : rawTag).toLowerCase()
		const attrStr = m[3] ?? ''
		const selfClose = m[4] === '/'
		if (isClose) {
			while (stack.length > 0) {
				const popped = stack.pop()!
				if (popped.tag === tag) break
			}
			continue
		}
		const attrs: Record<string, string> = {}
		const attrRe = /([a-zA-Z0-9:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
		let am: RegExpExecArray | null
		while ((am = attrRe.exec(attrStr)) !== null) {
			attrs[am[1]!.toLowerCase()] = decodeBasicXmlEntities(am[2] ?? am[3] ?? '')
		}
		const el: XmlEl = { tag, attrs, children: [], text: '' }
		if (stack.length === 0) {
			if (!root) root = el
		} else {
			stack[stack.length - 1]!.children.push(el)
		}
		if (!selfClose) stack.push(el)
	}
	return root
}

function domElementToXmlEl(el: Element): XmlEl {
	const attrs: Record<string, string> = {}
	for (const a of Array.from(el.attributes)) {
		attrs[a.name.toLowerCase()] = a.value
	}
	const children: XmlEl[] = []
	let text = ''
	for (const node of Array.from(el.childNodes)) {
		if (node.nodeType === 1) {
			children.push(domElementToXmlEl(node as Element))
		} else if (node.nodeType === 3) {
			text += node.textContent ?? ''
		}
	}
	return {
		tag: (el.localName || el.tagName).toLowerCase(),
		attrs,
		children,
		text
	}
}

function parseSvgXmlTree(safeSvg: string): XmlEl | null {
	if (typeof DOMParser !== 'undefined') {
		try {
			const doc = new DOMParser().parseFromString(safeSvg, 'image/svg+xml')
			if (doc.getElementsByTagName('parsererror').length === 0 && doc.documentElement) {
				return domElementToXmlEl(doc.documentElement)
			}
		} catch {
			// Fall back to pure-TS XML parser
		}
	}
	return parseXmlNodeFallback(safeSvg)
}

// ---------------------------------------------------------------------------
// Style Inheritance & <defs> Symbol Table
// ---------------------------------------------------------------------------

interface InheritedSvgStyle {
	fill: string
	fillOpacity: number
	fillRule: 'nonzero' | 'evenodd'
	stroke: string
	strokeWidth: number
	strokeOpacity: number
	strokeLinecap: VectorStrokeCap
	strokeLinejoin: VectorStrokeJoin
	strokeMiterlimit: number
	strokeDasharray?: number[]
	strokeDashoffset?: number
	opacity: number
	fontFamily: string
	fontSize: number
	fontWeight: number
	fontStyle: string
	textAnchor: 'start' | 'middle' | 'end'
}

const DEFAULT_SVG_STYLE: InheritedSvgStyle = {
	fill: '#000000',
	fillOpacity: 1,
	fillRule: 'nonzero',
	stroke: 'none',
	strokeWidth: 1,
	strokeOpacity: 1,
	strokeLinecap: 'butt',
	strokeLinejoin: 'miter',
	strokeMiterlimit: 4,
	opacity: 1,
	fontFamily: 'Raleway, sans-serif',
	fontSize: 24,
	fontWeight: 400,
	fontStyle: 'normal',
	textAnchor: 'start'
}

function parseInlineCssStyle(raw?: string): Record<string, string> {
	const out: Record<string, string> = {}
	if (!raw) return out
	for (const decl of raw.split(';')) {
		const idx = decl.indexOf(':')
		if (idx <= 0) continue
		const k = decl.slice(0, idx).trim().toLowerCase()
		const v = decl.slice(idx + 1).trim()
		if (k && v) out[k] = v
	}
	return out
}

function getStyleProp(el: XmlEl, css: Record<string, string>, name: string): string | undefined {
	return css[name] ?? el.attrs[name]
}

function parseLengthOrPct(raw: string | undefined, refSize: number, fallback: number): number {
	if (!raw) return fallback
	const trimmed = raw.trim()
	if (trimmed.endsWith('%')) {
		const n = Number(trimmed.slice(0, -1))
		return Number.isFinite(n) ? (n / 100) * refSize : fallback
	}
	const n = parseFloat(trimmed)
	return Number.isFinite(n) ? n : fallback
}

function parseUnitCoord(
	raw: string | undefined,
	units: 'objectBoundingBox' | 'userSpaceOnUse',
	fallback: number
): number {
	if (!raw) return fallback
	const trimmed = raw.trim()
	if (trimmed.endsWith('%')) {
		const n = Number(trimmed.slice(0, -1))
		return Number.isFinite(n) ? n / 100 : fallback
	}
	const n = parseFloat(trimmed)
	if (!Number.isFinite(n)) return fallback
	return units === 'objectBoundingBox' ? n : n
}

function parseDashArray(raw?: string): number[] | undefined {
	if (!raw || raw === 'none') return undefined
	const nums = raw
		.trim()
		.split(/[\s,]+/)
		.map(Number)
		.filter((n) => Number.isFinite(n) && n >= 0)
	return nums.length > 0 && nums.some((n) => n > 0) ? nums : undefined
}

function inheritStyle(parent: InheritedSvgStyle, el: XmlEl): InheritedSvgStyle {
	const css = parseInlineCssStyle(el.attrs['style'])
	const fill = getStyleProp(el, css, 'fill')
	const fillOp = getStyleProp(el, css, 'fill-opacity')
	const fillRule = getStyleProp(el, css, 'fill-rule')
	const stroke = getStyleProp(el, css, 'stroke')
	const strokeW = getStyleProp(el, css, 'stroke-width')
	const strokeOp = getStyleProp(el, css, 'stroke-opacity')
	const cap = getStyleProp(el, css, 'stroke-linecap')
	const join = getStyleProp(el, css, 'stroke-linejoin')
	const miter = getStyleProp(el, css, 'stroke-miterlimit')
	const dash = getStyleProp(el, css, 'stroke-dasharray')
	const dashOff = getStyleProp(el, css, 'stroke-dashoffset')
	const fontFam = getStyleProp(el, css, 'font-family')
	const fontSize = getStyleProp(el, css, 'font-size')
	const fontWeight = getStyleProp(el, css, 'font-weight')
	const fontStyle = getStyleProp(el, css, 'font-style')
	const textAnchor = getStyleProp(el, css, 'text-anchor')

	const nextFillOp = fillOp !== undefined ? parseFloat(fillOp) : parent.fillOpacity
	const nextStrokeW = strokeW !== undefined ? parseFloat(strokeW) : parent.strokeWidth
	const nextStrokeOp = strokeOp !== undefined ? parseFloat(strokeOp) : parent.strokeOpacity
	const nextMiter = miter !== undefined ? parseFloat(miter) : parent.strokeMiterlimit
	const nextDashOff = dashOff !== undefined ? parseFloat(dashOff) : parent.strokeDashoffset
	const nextFontSize = fontSize !== undefined ? parseFloat(fontSize) : parent.fontSize
	const nextFontWeight =
		fontWeight === 'bold'
			? 700
			: fontWeight === 'normal'
				? 400
				: fontWeight !== undefined && Number.isFinite(parseFloat(fontWeight))
					? parseFloat(fontWeight)
					: parent.fontWeight

	return {
		fill: fill !== undefined && fill !== 'inherit' ? fill : parent.fill,
		fillOpacity: Number.isFinite(nextFillOp)
			? Math.max(0, Math.min(1, nextFillOp))
			: parent.fillOpacity,
		fillRule:
			fillRule === 'evenodd' ? 'evenodd' : fillRule === 'nonzero' ? 'nonzero' : parent.fillRule,
		stroke: stroke !== undefined && stroke !== 'inherit' ? stroke : parent.stroke,
		strokeWidth: Number.isFinite(nextStrokeW) ? Math.max(0, nextStrokeW) : parent.strokeWidth,
		strokeOpacity: Number.isFinite(nextStrokeOp)
			? Math.max(0, Math.min(1, nextStrokeOp))
			: parent.strokeOpacity,
		strokeLinecap:
			cap === 'round' || cap === 'square' || cap === 'butt' ? cap : parent.strokeLinecap,
		strokeLinejoin:
			join === 'round' || join === 'bevel' || join === 'miter' ? join : parent.strokeLinejoin,
		strokeMiterlimit: Number.isFinite(nextMiter) ? Math.max(1, nextMiter) : parent.strokeMiterlimit,
		strokeDasharray: dash !== undefined ? parseDashArray(dash) : parent.strokeDasharray,
		strokeDashoffset:
			nextDashOff !== undefined && Number.isFinite(nextDashOff)
				? nextDashOff
				: parent.strokeDashoffset,
		opacity: 1,
		fontFamily: fontFam ?? parent.fontFamily,
		fontSize: Number.isFinite(nextFontSize) ? Math.max(1, nextFontSize) : parent.fontSize,
		fontWeight: nextFontWeight,
		fontStyle: fontStyle ?? parent.fontStyle,
		textAnchor:
			textAnchor === 'middle' || textAnchor === 'end' || textAnchor === 'start'
				? textAnchor
				: parent.textAnchor
	}
}

interface SvgDefsTable {
	gradients: Map<string, VectorLinearGradientPaint | VectorRadialGradientPaint>
	clipPaths: Map<string, VectorPathSpec>
	elementsById: Map<string, XmlEl>
}

function buildRoundedRectSubPath(
	x: number,
	y: number,
	w: number,
	h: number,
	rxRaw: number,
	ryRaw: number
): VectorSubPath {
	const rx = Math.max(0, Math.min(w * 0.5, rxRaw))
	const ry = Math.max(0, Math.min(h * 0.5, ryRaw))
	if (rx < 1e-4 && ry < 1e-4) {
		return {
			id: makeId('sub'),
			closed: true,
			nodes: [
				createCornerNode(x, y),
				createCornerNode(x + w, y),
				createCornerNode(x + w, y + h),
				createCornerNode(x, y + h)
			]
		}
	}
	const kx = rx * BEZIER_CIRCLE_KAPPA
	const ky = ry * BEZIER_CIRCLE_KAPPA
	return {
		id: makeId('sub'),
		closed: true,
		nodes: [
			{ id: makeId('pt'), x: x + rx, y, inX: -kx, inY: 0, outX: 0, outY: 0, kind: 'corner' },
			{ id: makeId('pt'), x: x + w - rx, y, inX: 0, inY: 0, outX: kx, outY: 0, kind: 'corner' },
			{ id: makeId('pt'), x: x + w, y: y + ry, inX: 0, inY: -ky, outX: 0, outY: 0, kind: 'corner' },
			{
				id: makeId('pt'),
				x: x + w,
				y: y + h - ry,
				inX: 0,
				inY: 0,
				outX: 0,
				outY: ky,
				kind: 'corner'
			},
			{
				id: makeId('pt'),
				x: x + w - rx,
				y: y + h,
				inX: kx,
				inY: 0,
				outX: 0,
				outY: 0,
				kind: 'corner'
			},
			{ id: makeId('pt'), x: x + rx, y: y + h, inX: 0, inY: 0, outX: -kx, outY: 0, kind: 'corner' },
			{
				id: makeId('pt'),
				x,
				y: y + h - ry,
				inX: 0,
				inY: ky,
				outX: 0,
				outY: 0,
				kind: 'corner'
			},
			{ id: makeId('pt'), x, y: y + ry, inX: 0, inY: 0, outX: 0, outY: -ky, kind: 'corner' }
		]
	}
}

function buildEllipseSubPath(cx: number, cy: number, rx: number, ry: number): VectorSubPath {
	const kx = rx * BEZIER_CIRCLE_KAPPA
	const ky = ry * BEZIER_CIRCLE_KAPPA
	return {
		id: makeId('sub'),
		closed: true,
		nodes: [
			{
				id: makeId('pt'),
				x: cx,
				y: cy - ry,
				inX: -kx,
				inY: 0,
				outX: kx,
				outY: 0,
				kind: 'symmetric'
			},
			{
				id: makeId('pt'),
				x: cx + rx,
				y: cy,
				inX: 0,
				inY: -ky,
				outX: 0,
				outY: ky,
				kind: 'symmetric'
			},
			{
				id: makeId('pt'),
				x: cx,
				y: cy + ry,
				inX: kx,
				inY: 0,
				outX: -kx,
				outY: 0,
				kind: 'symmetric'
			},
			{
				id: makeId('pt'),
				x: cx - rx,
				y: cy,
				inX: 0,
				inY: ky,
				outX: 0,
				outY: -ky,
				kind: 'symmetric'
			}
		]
	}
}

function extractShapeSubPaths(el: XmlEl): VectorSubPath[] {
	const tag = el.tag
	if (tag === 'path') {
		const d = el.attrs['d']
		return d ? parseSvgPathDToSubPaths(d, 1, 1, 0, 0) : []
	}
	if (tag === 'rect') {
		const x = parseFloat(el.attrs['x'] ?? '0') || 0
		const y = parseFloat(el.attrs['y'] ?? '0') || 0
		const w = parseFloat(el.attrs['width'] ?? '0') || 0
		const h = parseFloat(el.attrs['height'] ?? '0') || 0
		if (w <= 0 || h <= 0) return []
		const rxAttr = el.attrs['rx']
		const ryAttr = el.attrs['ry']
		const rx =
			rxAttr !== undefined
				? parseFloat(rxAttr) || 0
				: ryAttr !== undefined
					? parseFloat(ryAttr) || 0
					: 0
		const ry = ryAttr !== undefined ? parseFloat(ryAttr) || 0 : rx
		return [buildRoundedRectSubPath(x, y, w, h, rx, ry)]
	}
	if (tag === 'circle') {
		const cx = parseFloat(el.attrs['cx'] ?? '0') || 0
		const cy = parseFloat(el.attrs['cy'] ?? '0') || 0
		const r = parseFloat(el.attrs['r'] ?? '0') || 0
		return r > 0 ? [buildEllipseSubPath(cx, cy, r, r)] : []
	}
	if (tag === 'ellipse') {
		const cx = parseFloat(el.attrs['cx'] ?? '0') || 0
		const cy = parseFloat(el.attrs['cy'] ?? '0') || 0
		const rx = parseFloat(el.attrs['rx'] ?? '0') || 0
		const ry = parseFloat(el.attrs['ry'] ?? '0') || 0
		return rx > 0 && ry > 0 ? [buildEllipseSubPath(cx, cy, rx, ry)] : []
	}
	if (tag === 'line') {
		const x1 = parseFloat(el.attrs['x1'] ?? '0') || 0
		const y1 = parseFloat(el.attrs['y1'] ?? '0') || 0
		const x2 = parseFloat(el.attrs['x2'] ?? '0') || 0
		const y2 = parseFloat(el.attrs['y2'] ?? '0') || 0
		return [
			{
				id: makeId('sub'),
				closed: false,
				nodes: [createCornerNode(x1, y1), createCornerNode(x2, y2)]
			}
		]
	}
	if (tag === 'polygon' || tag === 'polyline') {
		const ptsStr = el.attrs['points']
		if (!ptsStr) return []
		const nums = (ptsStr.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? [])
			.map(Number)
			.filter(Number.isFinite)
		const nodes: VectorAnchorNode[] = []
		for (let i = 0; i + 1 < nums.length; i += 2) {
			nodes.push(createCornerNode(nums[i]!, nums[i + 1]!))
		}
		return nodes.length >= 2 ? [{ id: makeId('sub'), closed: tag === 'polygon', nodes }] : []
	}
	return []
}

function collectDefs(root: XmlEl): SvgDefsTable {
	const table: SvgDefsTable = {
		gradients: new Map(),
		clipPaths: new Map(),
		elementsById: new Map()
	}
	const parseStops = (el: XmlEl): GradientStop[] => {
		const stops: GradientStop[] = []
		for (const ch of el.children) {
			if (ch.tag !== 'stop') continue
			const css = parseInlineCssStyle(ch.attrs['style'])
			const rawOff = ch.attrs['offset'] ?? '0'
			const off = rawOff.trim().endsWith('%') ? parseFloat(rawOff) / 100 : parseFloat(rawOff)
			const color = getStyleProp(ch, css, 'stop-color') ?? '#000000'
			const opRaw = getStyleProp(ch, css, 'stop-opacity')
			const op = opRaw !== undefined ? parseFloat(opRaw) : 1
			stops.push({
				offset: Math.max(0, Math.min(1, Number.isFinite(off) ? off : 0)),
				color,
				opacity: Number.isFinite(op) ? Math.max(0, Math.min(1, op)) : 1
			})
		}
		return stops
	}

	const walk = (el: XmlEl) => {
		const id = el.attrs['id']
		if (id) table.elementsById.set(id, el)
		if (el.tag === 'lineargradient' && id) {
			const units =
				el.attrs['gradientunits'] === 'userSpaceOnUse' ? 'userSpaceOnUse' : 'objectBoundingBox'
			const stops = parseStops(el)
			const hrefId = (el.attrs['href'] ?? el.attrs['xlink:href'] ?? '').replace(/^#/, '')
			const base = hrefId ? table.gradients.get(hrefId) : undefined
			const grad: VectorLinearGradientPaint = {
				kind: 'linear-gradient',
				x1: parseUnitCoord(el.attrs['x1'], units, 0),
				y1: parseUnitCoord(el.attrs['y1'], units, 0),
				x2: parseUnitCoord(el.attrs['x2'], units, 1),
				y2: parseUnitCoord(el.attrs['y2'], units, 0),
				units,
				stops:
					stops.length > 0
						? stops
						: (base?.stops ?? [
								{ offset: 0, color: '#000000' },
								{ offset: 1, color: '#ffffff' }
							]),
				transform: el.attrs['gradienttransform']
					? parseSvgTransformAttr(el.attrs['gradienttransform'])
					: undefined
			}
			table.gradients.set(id, grad)
		} else if (el.tag === 'radialgradient' && id) {
			const units =
				el.attrs['gradientunits'] === 'userSpaceOnUse' ? 'userSpaceOnUse' : 'objectBoundingBox'
			const stops = parseStops(el)
			const hrefId = (el.attrs['href'] ?? el.attrs['xlink:href'] ?? '').replace(/^#/, '')
			const base = hrefId ? table.gradients.get(hrefId) : undefined
			const grad: VectorRadialGradientPaint = {
				kind: 'radial-gradient',
				cx: parseUnitCoord(el.attrs['cx'], units, 0.5),
				cy: parseUnitCoord(el.attrs['cy'], units, 0.5),
				r: parseUnitCoord(el.attrs['r'], units, 0.5),
				fx: el.attrs['fx'] !== undefined ? parseUnitCoord(el.attrs['fx'], units, 0.5) : undefined,
				fy: el.attrs['fy'] !== undefined ? parseUnitCoord(el.attrs['fy'], units, 0.5) : undefined,
				units,
				stops:
					stops.length > 0
						? stops
						: (base?.stops ?? [
								{ offset: 0, color: '#ffffff' },
								{ offset: 1, color: '#000000' }
							]),
				transform: el.attrs['gradienttransform']
					? parseSvgTransformAttr(el.attrs['gradienttransform'])
					: undefined
			}
			table.gradients.set(id, grad)
		} else if (el.tag === 'clippath' && id) {
			const subPaths: VectorSubPath[] = []
			const collectClipShapes = (node: XmlEl, m: Matrix2D) => {
				const nm = multiplyMatrix(m, parseSvgTransformAttr(node.attrs['transform']))
				const sp = extractShapeSubPaths(node)
				if (sp.length > 0) {
					const transformed = transformVectorPath({ subPaths: sp }, nm)
					subPaths.push(...transformed.subPaths)
				}
				for (const ch of node.children) collectClipShapes(ch, nm)
			}
			for (const ch of el.children) collectClipShapes(ch, IDENTITY_MATRIX)
			if (subPaths.length > 0) {
				table.clipPaths.set(id, { subPaths, fillRule: 'nonzero' })
			}
		}
		for (const ch of el.children) walk(ch)
	}
	walk(root)
	return table
}

function resolveSvgPaint(raw: string, defs: SvgDefsTable): VectorPaint {
	const trimmed = raw.trim()
	if (!trimmed || trimmed === 'none' || trimmed === 'transparent') {
		return { kind: 'none' }
	}
	const urlMatch = /^url\(\s*['"]?#([^)'"]+)['"]?\s*\)/i.exec(trimmed)
	if (urlMatch?.[1]) {
		const grad = defs.gradients.get(urlMatch[1])
		if (grad) return grad
		return { kind: 'none' }
	}
	return { kind: 'solid', color: trimmed }
}

function resolveElementClip(el: XmlEl, defs: SvgDefsTable): VectorPathSpec | undefined {
	const css = parseInlineCssStyle(el.attrs['style'])
	const raw = getStyleProp(el, css, 'clip-path')
	if (!raw) return undefined
	const m = /url\(\s*['"]?#([^)'"]+)['"]?\s*\)/i.exec(raw)
	return m?.[1] ? defs.clipPaths.get(m[1]) : undefined
}

const NON_RENDERED_SVG_TAGS = new Set([
	'defs',
	'clippath',
	'mask',
	'pattern',
	'symbol',
	'lineargradient',
	'radialgradient',
	'filter',
	'title',
	'desc',
	'metadata',
	'style',
	'script'
])

function buildAppearanceFromStyle(st: InheritedSvgStyle, defs: SvgDefsTable): VectorAppearance {
	const fills: VectorFillEntry[] = []
	const strokes: VectorStrokeEntry[] = []
	const fillPaint = resolveSvgPaint(st.fill, defs)
	if (fillPaint.kind !== 'none' && st.fillOpacity > 0) {
		fills.push({
			id: makeId('fill'),
			visible: true,
			paint: fillPaint,
			opacity: st.fillOpacity,
			blendMode: 'normal'
		})
	}
	const strokePaint = resolveSvgPaint(st.stroke, defs)
	if (strokePaint.kind !== 'none' && st.strokeWidth > 0 && st.strokeOpacity > 0) {
		strokes.push({
			id: makeId('str'),
			visible: true,
			paint: strokePaint,
			width: st.strokeWidth,
			opacity: st.strokeOpacity,
			blendMode: 'normal',
			align: 'center',
			cap: st.strokeLinecap,
			join: st.strokeLinejoin,
			miterLimit: st.strokeMiterlimit,
			dashArray: st.strokeDasharray,
			dashOffset: st.strokeDashoffset
		})
	}
	return { fills, strokes }
}

/**
 * Parses sanitized SVG markup into a canonical hierarchical `VectorScene` mapped cleanly
 * into `[0..targetWidth, 0..targetHeight]`, honoring `<defs>`, `<g transform>`, `<clipPath>`,
 * `<linearGradient>`, `<radialGradient>`, `<use>`, and inherited presentation attributes.
 */
export function importSvgMarkupToVectorScene(
	rawSvg: string,
	targetWidth?: number,
	targetHeight?: number,
	sourceKind: VectorScene['sourceKind'] = 'svg-import'
): VectorScene {
	const safe = sanitizeSvgMarkup(rawSvg)
	const rootEl = parseSvgXmlTree(safe)

	let vbX = 0
	let vbY = 0
	let vbW = targetWidth ?? 1024
	let vbH = targetHeight ?? 1024

	if (rootEl && rootEl.tag === 'svg') {
		const wAttr = parseLengthOrPct(rootEl.attrs['width'], vbW, vbW)
		const hAttr = parseLengthOrPct(rootEl.attrs['height'], vbH, vbH)
		const vbRaw = rootEl.attrs['viewbox']
		if (vbRaw) {
			const nums = vbRaw
				.trim()
				.split(/[\s,]+/)
				.map(Number)
			if (nums.length === 4 && nums.every(Number.isFinite) && nums[2]! > 0 && nums[3]! > 0) {
				vbX = nums[0]!
				vbY = nums[1]!
				vbW = nums[2]!
				vbH = nums[3]!
			}
		} else {
			vbW = wAttr > 0 ? wAttr : vbW
			vbH = hAttr > 0 ? hAttr : vbH
		}
	}

	const outW = targetWidth && targetWidth > 0 ? targetWidth : vbW
	const outH = targetHeight && targetHeight > 0 ? targetHeight : vbH

	const viewMatrix = multiplyMatrix(
		scaleMatrix(outW / Math.max(1e-4, vbW), outH / Math.max(1e-4, vbH)),
		translateMatrix(-vbX, -vbY)
	)

	const defs = rootEl
		? collectDefs(rootEl)
		: { gradients: new Map(), clipPaths: new Map(), elementsById: new Map() }

	const convertEl = (el: XmlEl, parentStyle: InheritedSvgStyle, depth = 0): VectorNode | null => {
		if (depth > 32 || NON_RENDERED_SVG_TAGS.has(el.tag)) return null
		const css = parseInlineCssStyle(el.attrs['style'])
		if (
			getStyleProp(el, css, 'display') === 'none' ||
			getStyleProp(el, css, 'visibility') === 'hidden'
		) {
			return null
		}
		const opRaw = getStyleProp(el, css, 'opacity')
		const elemOpacity =
			opRaw !== undefined && Number.isFinite(parseFloat(opRaw))
				? Math.max(0, Math.min(1, parseFloat(opRaw)))
				: 1
		if (elemOpacity <= 0) return null

		const style = inheritStyle(parentStyle, el)
		const localTransform = parseSvgTransformAttr(el.attrs['transform'])
		const clipPath = resolveElementClip(el, defs)

		if (el.tag === 'use') {
			const hrefId = (el.attrs['href'] ?? el.attrs['xlink:href'] ?? '').replace(/^#/, '')
			const refEl = hrefId ? defs.elementsById.get(hrefId) : undefined
			if (!refEl) return null
			const ux = parseFloat(el.attrs['x'] ?? '0') || 0
			const uy = parseFloat(el.attrs['y'] ?? '0') || 0
			const useTransform =
				ux !== 0 || uy !== 0
					? multiplyMatrix(localTransform, translateMatrix(ux, uy))
					: localTransform
			const inst = convertEl(refEl, style, depth + 1)
			if (!inst) return null
			return {
				...inst,
				id: makeId('use'),
				opacity: inst.opacity * elemOpacity,
				transform: multiplyMatrix(useTransform, inst.transform),
				clipPath: clipPath ?? inst.clipPath
			}
		}

		if (el.tag === 'g' || el.tag === 'svg' || el.tag === 'a') {
			const children: VectorNode[] = []
			for (const ch of el.children) {
				const node = convertEl(ch, style, depth + 1)
				if (node) children.push(node)
			}
			if (children.length === 0) return null
			// Unwrap trivial single-child wrapper <g> (no opacity/clip) so Isolation lands on real shapes immediately
			if (children.length === 1 && elemOpacity >= 0.999 && !clipPath) {
				const only = children[0]!
				return {
					...only,
					transform: multiplyMatrix(localTransform, only.transform)
				}
			}
			const grp: VectorGroupNode = {
				type: 'group',
				id: el.attrs['id'] ? `${el.attrs['id']}-${makeId('g')}` : makeId('vgrp'),
				name: el.attrs['id'] || 'Group',
				visible: true,
				locked: false,
				opacity: elemOpacity,
				blendMode: 'normal',
				transform: localTransform,
				clipPath,
				children
			}
			return grp
		}

		if (el.tag === 'text') {
			const textStr = (
				el.children.length > 0 ? el.children.map((c) => c.text).join('\n') || el.text : el.text
			).trim()
			if (!textStr) return null
			const x = parseFloat(el.attrs['x'] ?? '0') || 0
			const y = parseFloat(el.attrs['y'] ?? '0') || 0
			const appearance = buildAppearanceFromStyle(style, defs)
			if (appearance.fills.length === 0 && appearance.strokes.length === 0) return null
			const tNode: VectorTextNode = {
				type: 'text',
				id: makeId('vtxt'),
				name: textStr.slice(0, 28),
				visible: true,
				locked: false,
				opacity: elemOpacity,
				blendMode: 'normal',
				transform: localTransform,
				clipPath,
				text: textStr,
				x,
				y,
				fontFamily: style.fontFamily,
				fontSize: style.fontSize,
				fontWeight: style.fontWeight,
				italic: style.fontStyle === 'italic' || style.fontStyle === 'oblique',
				letterSpacing: 0,
				lineHeight: 1.15,
				align:
					style.textAnchor === 'middle' ? 'center' : style.textAnchor === 'end' ? 'right' : 'left',
				mode: 'point',
				appearance
			}
			return tNode
		}

		const subPaths = extractShapeSubPaths(el)
		if (subPaths.length === 0) return null
		const appearance = buildAppearanceFromStyle(style, defs)
		if (appearance.fills.length === 0 && appearance.strokes.length === 0) return null

		const pNode: VectorPathNode = {
			type: 'path',
			id: makeId('vpath'),
			name: el.attrs['id'] || el.tag.charAt(0).toUpperCase() + el.tag.slice(1),
			visible: true,
			locked: false,
			opacity: elemOpacity,
			blendMode: 'normal',
			transform: localTransform,
			clipPath,
			path: {
				subPaths,
				fillRule: style.fillRule,
				strokeLinecap: style.strokeLinecap,
				strokeLinejoin: style.strokeLinejoin,
				strokeDasharray: style.strokeDasharray?.join(' ')
			},
			appearance
		}
		return pNode
	}

	const rootChildren: VectorNode[] = []
	if (rootEl) {
		const rootStyle = inheritStyle(DEFAULT_SVG_STYLE, rootEl)
		for (const ch of rootEl.children) {
			const node = convertEl(ch, rootStyle, 0)
			if (node) rootChildren.push(node)
		}
	}

	// Flatten redundant single-group wrapper directly under root so double-clicking enters real elements cleanly
	let finalRootChildren = rootChildren
	let finalRootTransform: Matrix2D = isIdentityMatrix(viewMatrix) ? IDENTITY_MATRIX : viewMatrix
	while (
		finalRootChildren.length === 1 &&
		finalRootChildren[0]!.type === 'group' &&
		finalRootChildren[0]!.opacity >= 0.999 &&
		!finalRootChildren[0]!.clipPath
	) {
		const onlyGrp = finalRootChildren[0]! as VectorGroupNode
		finalRootTransform = multiplyMatrix(finalRootTransform, onlyGrp.transform)
		finalRootChildren = onlyGrp.children
	}

	// Apply viewBox -> targetWidth x targetHeight mapping cleanly at the root group level
	const rootGroup: VectorGroupNode = {
		type: 'group',
		id: makeId('vroot'),
		name: 'Vector Root',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: finalRootTransform,
		children: finalRootChildren
	}

	return {
		version: 1,
		viewBox: { x: 0, y: 0, width: outW, height: outH },
		root: rootGroup,
		sourceKind
	}
}

// ---------------------------------------------------------------------------
// Flattening Helper for Legacy TracedVectorRegion Consumers (with exact Matrix2D!)
// ---------------------------------------------------------------------------

export interface FlattenedSceneRegion {
	color: string
	fillOpacity: number
	strokeColor?: string
	strokeWidth: number
	path: VectorPathSpec
	area: number
}

export function flattenVectorSceneToRegions(scene: VectorScene): FlattenedSceneRegion[] {
	const out: FlattenedSceneRegion[] = []

	const walk = (node: VectorNode, parentMat: Matrix2D, parentOpacity: number) => {
		if (!node.visible || node.opacity <= 0) return
		const m = multiplyMatrix(parentMat, node.transform)
		const op = parentOpacity * node.opacity
		if (node.type === 'group') {
			for (const ch of node.children) walk(ch, m, op)
			return
		}
		if (node.type === 'text') return
		const rawPath = node.type === 'path' ? node.path : primitiveNodeToPathSpec(node)
		const worldPath = transformVectorPath(rawPath, m)
		const primaryFill = node.appearance.fills.find((f) => f.visible && f.paint.kind !== 'none')
		const primaryStroke = node.appearance.strokes.find(
			(s) => s.visible && s.width > 0 && s.paint.kind !== 'none'
		)
		const paintToColor = (p?: VectorPaint): string | undefined => {
			if (!p || p.kind === 'none') return undefined
			if (p.kind === 'solid') return p.color
			if (
				p.kind === 'linear-gradient' ||
				p.kind === 'radial-gradient' ||
				p.kind === 'conic-gradient'
			) {
				return p.stops[0]?.color ?? '#c4681e'
			}
			return '#c4681e'
		}
		const fillCol = paintToColor(primaryFill?.paint)
		const strokeCol = paintToColor(primaryStroke?.paint)
		const scaleFactor = computeMatrixScaleFactor(m)
		const strokeW = primaryStroke ? primaryStroke.width * scaleFactor : 0
		const fillOpacity = primaryFill ? primaryFill.opacity * op : 0
		if (!fillCol && strokeW <= 0) return

		let area = 0
		for (const sp of worldPath.subPaths) {
			const n = sp.nodes.length
			let a = 0
			for (let i = 0; i < n; i++) {
				const p1 = sp.nodes[i]!
				const p2 = sp.nodes[(i + 1) % n]!
				a += p1.x * p2.y - p2.x * p1.y
			}
			area += Math.abs(a) * 0.5
		}
		out.push({
			color: fillCol ?? strokeCol ?? '#201815',
			fillOpacity,
			strokeColor: strokeCol,
			strokeWidth: strokeW,
			path: worldPath,
			area
		})
	}

	walk(scene.root, IDENTITY_MATRIX, 1)
	return out
}

// ---------------------------------------------------------------------------
// True Inline SVG Serializer (Zero <image data:image/svg+xml> wrapping!)
// ---------------------------------------------------------------------------

function escapeXml(val: string): string {
	return val
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;')
}

function fmtNum(n: number): string {
	return Number(n.toFixed(3)).toString()
}

function collectSvgGroupWorldRings(node: VectorNode, parentMat: Matrix2D, out: PolyRing[]): void {
	if (!node.visible) return
	const m = multiplyMatrix(parentMat, node.transform)
	if (node.type === 'group') {
		let acc: PolyRing[] = []
		for (const ch of node.children) {
			const cr: PolyRing[] = []
			collectSvgGroupWorldRings(ch, m, cr)
			if (cr.length === 0) continue
			acc = acc.length === 0 ? cr : booleanMultiRings(acc, cr, node.compoundOp ?? 'unite')
		}
		for (const r of acc) out.push(r)
		return
	}
	if (node.type === 'text') return
	const spec = node.type === 'path' ? node.path : primitiveNodeToPathSpec(node)
	for (const r of extractPathSpecWorldRings(spec, m)) out.push(r)
}

function getFirstSvgAppearance(node: VectorNode): VectorAppearance | null {
	if (!node.visible) return null
	if (node.type === 'group') {
		for (const ch of node.children) {
			const a = getFirstSvgAppearance(ch)
			if (a) return a
		}
		return null
	}
	return node.appearance
}

function resolveCompoundGroupLocalSpec(
	group: VectorGroupNode
): { spec: VectorPathSpec; appearance: VectorAppearance } | null {
	if (!group.compoundOp) return null
	const visChildren = group.children.filter((c) => c.visible)
	if (visChildren.length === 0) return null
	let acc: PolyRing[] = []
	for (const ch of visChildren) {
		const cr: PolyRing[] = []
		collectSvgGroupWorldRings(ch, IDENTITY_MATRIX, cr)
		if (cr.length === 0) continue
		acc = acc.length === 0 ? cr : booleanMultiRings(acc, cr, group.compoundOp)
	}
	if (acc.length === 0) return null
	const fitted = ringsToFittedVectorPath(acc, 0)
	if (!fitted) return null
	const localSpec: VectorPathSpec = {
		...fitted.path,
		subPaths: fitted.path.subPaths.map((sp) => ({
			...sp,
			nodes: sp.nodes.map((nd) => ({
				...nd,
				x: nd.x + fitted.x,
				y: nd.y + fitted.y
			}))
		}))
	}
	const appearance = getFirstSvgAppearance(visChildren[0]!) ?? {
		fills: [
			{
				id: 'compound-fill',
				visible: true,
				opacity: 1,
				blendMode: 'normal',
				paint: { kind: 'solid', color: '#c4681e' }
			}
		],
		strokes: []
	}
	return { spec: localSpec, appearance }
}

function extractClipNodeLocalPath(maskNode: VectorNode): VectorPathSpec | null {
	if (maskNode.type === 'text') return null
	if (maskNode.type === 'group') {
		const merged = resolveCompoundGroupLocalSpec({
			...maskNode,
			compoundOp: maskNode.compoundOp ?? 'unite'
		})
		if (!merged) return null
		return transformVectorPath(merged.spec, maskNode.transform)
	}
	const raw = maskNode.type === 'path' ? maskNode.path : primitiveNodeToPathSpec(maskNode)
	return transformVectorPath(raw, maskNode.transform)
}

export interface SerializeVectorSceneFragmentResult {
	defs: string[]
	markup: string
}

/**
 * Serializes a `VectorScene` into clean inline `<g>`, `<path>`, `<defs>` SVG elements
 * (suitable for embedding inside a document `<svg>` or standalone export).
 */
export function serializeVectorSceneFragment(
	scene: VectorScene,
	idPrefix = 'ilv'
): SerializeVectorSceneFragmentResult {
	const defs: string[] = []
	let seq = 0

	const registerPaint = (paint: VectorPaint): string => {
		if (paint.kind === 'none') return 'none'
		if (paint.kind === 'solid') return escapeXml(paint.color)
		if (paint.kind === 'linear-gradient') {
			const gid = `${idPrefix}-lg-${++seq}`
			const stops = expandGradientStopsWithMidpoints(paint.stops)
				.map(
					(s) =>
						`<stop offset="${fmtNum(s.offset * 100)}%" stop-color="${escapeXml(s.color)}"${s.opacity !== undefined && s.opacity < 1 ? ` stop-opacity="${fmtNum(s.opacity)}"` : ''}/>`
				)
				.join('')
			const tf =
				paint.transform && !isIdentityMatrix(paint.transform)
					? ` gradientTransform="${formatSvgTransformAttr(paint.transform)}"`
					: ''
			const x1 =
				paint.units === 'objectBoundingBox' ? `${fmtNum(paint.x1 * 100)}%` : fmtNum(paint.x1)
			const y1 =
				paint.units === 'objectBoundingBox' ? `${fmtNum(paint.y1 * 100)}%` : fmtNum(paint.y1)
			const x2 =
				paint.units === 'objectBoundingBox' ? `${fmtNum(paint.x2 * 100)}%` : fmtNum(paint.x2)
			const y2 =
				paint.units === 'objectBoundingBox' ? `${fmtNum(paint.y2 * 100)}%` : fmtNum(paint.y2)
			defs.push(
				`<linearGradient id="${gid}" gradientUnits="${paint.units}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"${tf}>${stops}</linearGradient>`
			)
			return `url(#${gid})`
		}
		if (paint.kind === 'radial-gradient') {
			const gid = `${idPrefix}-rg-${++seq}`
			const stops = expandGradientStopsWithMidpoints(paint.stops)
				.map(
					(s) =>
						`<stop offset="${fmtNum(s.offset * 100)}%" stop-color="${escapeXml(s.color)}"${s.opacity !== undefined && s.opacity < 1 ? ` stop-opacity="${fmtNum(s.opacity)}"` : ''}/>`
				)
				.join('')
			let gMat = paint.transform
			if (
				!gMat &&
				(Math.abs((paint.aspectRatio ?? 1) - 1) > 0.01 || Math.abs(paint.angleDeg ?? 0) > 0.1)
			) {
				const angDeg = paint.angleDeg ?? 0
				gMat = multiplyMatrix(
					multiplyMatrix(translateMatrix(paint.cx, paint.cy), rotateMatrix(angDeg)),
					multiplyMatrix(
						scaleMatrix(1, paint.aspectRatio ?? 1),
						translateMatrix(-paint.cx, -paint.cy)
					)
				)
			}
			const tf =
				gMat && !isIdentityMatrix(gMat)
					? ` gradientTransform="${formatSvgTransformAttr(gMat)}"`
					: ''
			const fmtCoord = (v: number) =>
				paint.units === 'objectBoundingBox' ? `${fmtNum(v * 100)}%` : fmtNum(v)
			const fxAttr = paint.fx !== undefined ? ` fx="${fmtCoord(paint.fx)}"` : ''
			const fyAttr = paint.fy !== undefined ? ` fy="${fmtCoord(paint.fy)}"` : ''
			defs.push(
				`<radialGradient id="${gid}" gradientUnits="${paint.units}" cx="${fmtCoord(paint.cx)}" cy="${fmtCoord(paint.cy)}" r="${fmtCoord(paint.r)}"${fxAttr}${fyAttr}${tf}>${stops}</radialGradient>`
			)
			return `url(#${gid})`
		}
		if (paint.kind === 'freeform-gradient') {
			const gid = `${idPrefix}-ffg-${++seq}`
			const pts: Array<{ x: number; y: number; color: string; opacity?: number }> =
				paint.points.length > 0 ? paint.points : [{ x: 0.5, y: 0.5, color: '#c4681e' }]
			const stops = pts
				.map(
					(p, idx) =>
						`<stop offset="${fmtNum((idx / Math.max(1, pts.length - 1)) * 100)}%" stop-color="${escapeXml(p.color)}"${p.opacity !== undefined && p.opacity < 1 ? ` stop-opacity="${fmtNum(p.opacity)}"` : ''}/>`
				)
				.join('')
			defs.push(
				`<radialGradient id="${gid}" cx="${fmtNum(pts[0]!.x * 100)}%" cy="${fmtNum(pts[0]!.y * 100)}%" r="85%">${stops}</radialGradient>`
			)
			return `url(#${gid})`
		}
		if (paint.kind === 'conic-gradient') {
			// SVG 1.1 fallback: emit first-to-last linear gradient approximation for interoperability
			const gid = `${idPrefix}-cg-${++seq}`
			const stops = paint.stops
				.map(
					(s) => `<stop offset="${fmtNum(s.offset * 100)}%" stop-color="${escapeXml(s.color)}"/>`
				)
				.join('')
			defs.push(
				`<linearGradient id="${gid}" x1="0%" y1="0%" x2="100%" y2="100%">${stops}</linearGradient>`
			)
			return `url(#${gid})`
		}
		return 'none'
	}

	const registerClip = (clipPath?: VectorPathSpec): string => {
		if (!clipPath || clipPath.subPaths.length === 0) return ''
		const cid = `${idPrefix}-cp-${++seq}`
		const d = serializeVectorPathD(clipPath)
		defs.push(`<clipPath id="${cid}"><path d="${d}"/></clipPath>`)
		return ` clip-path="url(#${cid})"`
	}

	const renderStyledPath = (
		rawPathSpec: VectorPathSpec,
		appearance: VectorAppearance,
		indent: string,
		tfAttr: string,
		opAttr: string,
		clipAttr: string
	): string => {
		if (appearance.repeat) {
			const repBounds = computePathTightBounds(rawPathSpec, IDENTITY_MATRIX) ?? {
				minX: 0,
				minY: 0,
				maxX: 100,
				maxY: 100
			}
			const mats = evaluateRepeatTransforms(repBounds, appearance.repeat)
			const innerApp: VectorAppearance = { ...appearance, repeat: undefined }
			const reps = mats
				.map((rm) => {
					const rtf = formatSvgTransformAttr(rm)
					return renderStyledPath(
						rawPathSpec,
						innerApp,
						`${indent}\t`,
						rtf ? ` transform="${rtf}"` : '',
						'',
						''
					)
				})
				.filter(Boolean)
			if (reps.length === 0) return ''
			return `${indent}<g${tfAttr}${opAttr}${clipAttr}>\n${reps.join('\n')}\n${indent}</g>`
		}

		let pathSpec = rawPathSpec
		if (appearance.envelope?.enabled) {
			const envBounds = computePathTightBounds(rawPathSpec, IDENTITY_MATRIX)
			if (envBounds) pathSpec = applyEnvelopeToPath(rawPathSpec, envBounds, appearance.envelope)
		}

		const hasEffects = Boolean(appearance.effects?.some((fx) => fx.enabled))
		const effectivePaths = hasEffects
			? applyVectorEffectsToPaths(pathSpec, appearance.effects)
			: [pathSpec]
		if (effectivePaths.length === 0) return ''

		const visFills = appearance.fills.filter((f) => f.visible && f.paint.kind !== 'none')
		const visStrokes = appearance.strokes.filter(
			(s) => s.visible && s.width > 0 && s.paint.kind !== 'none'
		)
		const hasCustomOrder = Boolean(appearance.order && appearance.order.length > 0)
		const hasAdvancedStroke = visStrokes.some(
			(s) =>
				s.align !== 'center' ||
				Boolean(s.widthProfile?.length) ||
				Boolean(s.brush && s.brush.kind !== 'uniform') ||
				Boolean(s.dashAlignToCorners && s.dashArray?.length) ||
				Boolean(s.startMarker && s.startMarker !== 'none') ||
				Boolean(s.endMarker && s.endMarker !== 'none')
		)

		// Fast clean single-element case (1 path, default order, 1 fill + 0..1 plain center stroke)
		if (
			effectivePaths.length === 1 &&
			!hasCustomOrder &&
			!hasAdvancedStroke &&
			visFills.length <= 1 &&
			visStrokes.length <= 1
		) {
			const curSpec = effectivePaths[0]!
			const d = serializeVectorPathD(curSpec)
			if (!d) return ''
			const fillRuleAttr = curSpec.fillRule === 'evenodd' ? ' fill-rule="evenodd"' : ''
			const f = visFills[0]
			const s = visStrokes[0]
			const fillAttr = f
				? ` fill="${registerPaint(f.paint)}"${f.opacity < 0.999 ? ` fill-opacity="${fmtNum(f.opacity)}"` : ''}`
				: ' fill="none"'
			const strokeAttr = s
				? ` stroke="${registerPaint(s.paint)}" stroke-width="${fmtNum(s.width)}"${s.opacity < 0.999 ? ` stroke-opacity="${fmtNum(s.opacity)}"` : ''} stroke-linecap="${s.cap}" stroke-linejoin="${s.join}"${s.dashArray?.length ? ` stroke-dasharray="${s.dashArray.join(' ')}"` : ''}`
				: ''
			return `${indent}<path${tfAttr}${opAttr}${clipAttr} d="${d}"${fillRuleAttr}${fillAttr}${strokeAttr}/>`
		}

		// Resolve ordered Appearance stack (supports stroke-below-fill, inside/outside, variable-width, brushes, markers, live effects!)
		const ordered: Array<
			{ kind: 'fill'; entry: VectorFillEntry } | { kind: 'stroke'; entry: VectorStrokeEntry }
		> = []
		if (hasCustomOrder) {
			const fm = new Map(visFills.map((f) => [f.id, f]))
			const sm = new Map(visStrokes.map((s) => [s.id, s]))
			const seen = new Set<string>()
			for (const id of appearance.order!) {
				const f = fm.get(id)
				if (f) {
					ordered.push({ kind: 'fill', entry: f })
					seen.add(id)
					continue
				}
				const s = sm.get(id)
				if (s) {
					ordered.push({ kind: 'stroke', entry: s })
					seen.add(id)
				}
			}
			for (const f of visFills) if (!seen.has(f.id)) ordered.push({ kind: 'fill', entry: f })
			for (const s of visStrokes) if (!seen.has(s.id)) ordered.push({ kind: 'stroke', entry: s })
		} else {
			for (const f of visFills) ordered.push({ kind: 'fill', entry: f })
			for (const s of visStrokes) ordered.push({ kind: 'stroke', entry: s })
		}

		const items: string[] = []
		for (const curSpec of effectivePaths) {
			const d = serializeVectorPathD(curSpec)
			if (!d) continue
			const fillRuleAttr = curSpec.fillRule === 'evenodd' ? ' fill-rule="evenodd"' : ''

			for (const it of ordered) {
				if (it.kind === 'fill') {
					const f = it.entry
					const blendStyle =
						f.blendMode !== 'normal' ? ` style="mix-blend-mode:${f.blendMode}"` : ''
					items.push(
						`${indent}\t<path d="${d}"${fillRuleAttr} fill="${registerPaint(f.paint)}"${f.opacity < 0.999 ? ` fill-opacity="${fmtNum(f.opacity)}"` : ''}${blendStyle}/>`
					)
					continue
				}
				const s = it.entry
				const blendStyle = s.blendMode !== 'normal' ? ` style="mix-blend-mode:${s.blendMode}"` : ''
				const needsOutline =
					s.align !== 'center' ||
					Boolean(s.widthProfile?.length) ||
					Boolean(s.brush && s.brush.kind !== 'uniform')
				if (needsOutline) {
					const exp = expandStrokeToPath(curSpec, s)
					const expD = serializeVectorPathD(exp)
					if (expD) {
						const expRule = exp.fillRule === 'evenodd' ? ' fill-rule="evenodd"' : ''
						items.push(
							`${indent}\t<path d="${expD}"${expRule} fill="${registerPaint(s.paint)}"${s.opacity < 0.999 ? ` fill-opacity="${fmtNum(s.opacity)}"` : ''}${blendStyle}/>`
						)
					}
					continue
				}

				const strokeSpec =
					s.dashAlignToCorners && s.dashArray?.length
						? {
								subPaths: curSpec.subPaths.flatMap((sp) =>
									buildDashedSubPaths(sp, s.dashArray!, s.dashOffset ?? 0, true)
								),
								fillRule: curSpec.fillRule
							}
						: curSpec
				const sd = serializeVectorPathD(strokeSpec)
				if (sd) {
					const dashAttr =
						!s.dashAlignToCorners && s.dashArray?.length
							? ` stroke-dasharray="${s.dashArray.join(' ')}"`
							: ''
					items.push(
						`${indent}\t<path d="${sd}" fill="none" stroke="${registerPaint(s.paint)}" stroke-width="${fmtNum(s.width)}"${s.opacity < 0.999 ? ` stroke-opacity="${fmtNum(s.opacity)}"` : ''} stroke-linecap="${s.cap}" stroke-linejoin="${s.join}"${dashAttr}${blendStyle}/>`
					)
				}
				if (
					(s.startMarker && s.startMarker !== 'none') ||
					(s.endMarker && s.endMarker !== 'none')
				) {
					const mkrSubs = []
					for (const sp of curSpec.subPaths) {
						const sampled = sampleSubPathWithArcLength(sp, 3.0)
						if (sampled.points.length < 2) continue
						if (s.startMarker && s.startMarker !== 'none') {
							const a = sampled.points[0]!
							const b = sampled.points[1]!
							const mkr = buildMarkerSubPath(a.x, a.y, a.x - b.x, a.y - b.y, s.startMarker, s.width)
							if (mkr) mkrSubs.push(mkr)
						}
						if (s.endMarker && s.endMarker !== 'none') {
							const a = sampled.points[sampled.points.length - 2]!
							const b = sampled.points[sampled.points.length - 1]!
							const mkr = buildMarkerSubPath(b.x, b.y, b.x - a.x, b.y - a.y, s.endMarker, s.width)
							if (mkr) mkrSubs.push(mkr)
						}
					}
					if (mkrSubs.length > 0) {
						const md = serializeVectorPathD({ subPaths: mkrSubs, fillRule: 'nonzero' })
						if (md) {
							items.push(
								`${indent}\t<path d="${md}" fill="${registerPaint(s.paint)}"${s.opacity < 0.999 ? ` fill-opacity="${fmtNum(s.opacity)}"` : ''}${blendStyle}/>`
							)
						}
					}
				}
			}
		}

		if (items.length === 0) return ''
		return `${indent}<g${tfAttr}${opAttr}${clipAttr}>\n${items.join('\n')}\n${indent}</g>`
	}

	const renderNode = (node: VectorNode, indent: string): string => {
		if (!node.visible || node.opacity <= 0) return ''
		const tfStr = formatSvgTransformAttr(node.transform)
		const tfAttr = tfStr ? ` transform="${tfStr}"` : ''
		const opAttr = node.opacity < 0.999 ? ` opacity="${fmtNum(node.opacity)}"` : ''
		const clipAttr = registerClip(node.clipPath)

		if (node.type === 'group') {
			if (node.repeat) {
				const gb = computeVectorNodeBounds({
					...node,
					repeat: undefined,
					transform: IDENTITY_MATRIX
				}) ?? {
					minX: 0,
					minY: 0,
					maxX: 100,
					maxY: 100
				}
				const mats = evaluateRepeatTransforms(gb, node.repeat)
				const baseGroup: VectorGroupNode = {
					...node,
					repeat: undefined,
					transform: IDENTITY_MATRIX
				}
				const reps = mats
					.map((rm) => renderNode({ ...baseGroup, transform: rm }, `${indent}\t`))
					.filter(Boolean)
				if (reps.length === 0) return ''
				return `${indent}<g${tfAttr}${opAttr}${clipAttr}>\n${reps.join('\n')}\n${indent}</g>`
			}
			if (node.envelope?.enabled) {
				const gb = computeVectorNodeBounds({
					...node,
					envelope: undefined,
					transform: IDENTITY_MATRIX
				}) ?? {
					minX: 0,
					minY: 0,
					maxX: 100,
					maxY: 100
				}
				const warped = applyEnvelopeToVectorNode(
					{ ...node, envelope: undefined, transform: IDENTITY_MATRIX },
					gb,
					node.envelope
				)
				return renderNode({ ...warped, transform: node.transform, opacity: node.opacity }, indent)
			}
			if (node.blendSpec && node.children.length >= 2) {
				const steps = evaluateVectorBlendGroup(node)
				const rendered = steps.map((st) => renderNode(st, `${indent}\t`)).filter(Boolean)
				if (rendered.length === 0) return ''
				return `${indent}<g${tfAttr}${opAttr}${clipAttr}>\n${rendered.join('\n')}\n${indent}</g>`
			}
			// Live Compound Shape (Alt+Click Pathfinder): emit evaluated boolean outline!
			if (node.compoundOp && node.children.length >= 2) {
				const resolved = resolveCompoundGroupLocalSpec(node)
				if (!resolved) return ''
				return renderStyledPath(
					resolved.spec,
					resolved.appearance,
					indent,
					tfAttr,
					opAttr,
					clipAttr
				)
			}
			// Vector Clipping Group (Ctrl+7): topmost child becomes <clipPath> clipping lower siblings!
			if (node.isClippingGroup && node.children.length >= 2) {
				const maskNode = node.children[node.children.length - 1]!
				const clippedChildren = node.children.slice(0, -1)
				const maskSpec = extractClipNodeLocalPath(maskNode)
				if (!maskSpec || maskSpec.subPaths.length === 0) return ''
				const cid = `${idPrefix}-cgp-${++seq}`
				const maskD = serializeVectorPathD(maskSpec)
				const maskRule = maskSpec.fillRule === 'evenodd' ? ' clip-rule="evenodd"' : ''
				defs.push(`<clipPath id="${cid}"><path d="${maskD}"${maskRule}/></clipPath>`)
				const groupClipAttr = ` clip-path="url(#${cid})"`
				const inner = clippedChildren
					.map((ch) => renderNode(ch, `${indent}${clipAttr ? '\t\t' : '\t'}`))
					.filter(Boolean)
					.join('\n')
				if (!inner) return ''
				if (clipAttr) {
					return `${indent}<g${tfAttr}${opAttr}${clipAttr}>\n${indent}\t<g${groupClipAttr}>\n${inner}\n${indent}\t</g>\n${indent}</g>`
				}
				return `${indent}<g${tfAttr}${opAttr}${groupClipAttr}>\n${inner}\n${indent}</g>`
			}
			const baseChildren = node.children.map((ch) => renderNode(ch, `${indent}\t`)).filter(Boolean)
			if (
				node.intertwine?.enabled &&
				node.intertwine.zones.length > 0 &&
				node.children.length >= 2
			) {
				const patches = buildIntertwineRenderPatches(node)
				const byId = new Map(node.children.map((ch) => [ch.id, ch]))
				for (const patch of patches) {
					const cid = `${idPrefix}-iwp-${++seq}`
					const pd = serializeVectorPathD(patch.clipSpec)
					if (!pd) continue
					defs.push(`<clipPath id="${cid}"><path d="${pd}" clip-rule="evenodd"/></clipPath>`)
					const over = patch.childIds
						.map((id) => byId.get(id))
						.filter((ch): ch is VectorNode => Boolean(ch))
						.map((ch) => renderNode(ch, `${indent}\t\t`))
						.filter(Boolean)
						.join('\n')
					if (over) {
						baseChildren.push(`${indent}\t<g clip-path="url(#${cid})">\n${over}\n${indent}\t</g>`)
					}
				}
			}
			const inner = baseChildren.join('\n')
			if (!inner) return ''
			return `${indent}<g${tfAttr}${opAttr}${clipAttr}>\n${inner}\n${indent}</g>`
		}

		if (node.type === 'text') {
			const fillEntry = node.appearance.fills.find((f) => f.visible && f.paint.kind !== 'none')
			const fillVal = fillEntry ? registerPaint(fillEntry.paint) : 'none'
			const anchor = node.align === 'center' ? 'middle' : node.align === 'right' ? 'end' : 'start'
			const italicAttr = node.italic ? ' font-style="italic"' : ''
			return `${indent}<text${tfAttr}${opAttr}${clipAttr} x="${fmtNum(node.x)}" y="${fmtNum(node.y)}" font-family="${escapeXml(node.fontFamily)}" font-size="${fmtNum(node.fontSize)}" font-weight="${node.fontWeight}"${italicAttr} text-anchor="${anchor}" fill="${fillVal}">${escapeXml(node.text)}</text>`
		}

		const pathSpec = node.type === 'path' ? node.path : primitiveNodeToPathSpec(node)
		return renderStyledPath(pathSpec, node.appearance, indent, tfAttr, opAttr, clipAttr)
	}

	const markup = renderNode(scene.root, '\t')
	return { defs, markup }
}

export function serializeVectorSceneToSvg(scene: VectorScene): string {
	const bleed = computeVectorSceneBleed(scene)
	const x = scene.viewBox.x - bleed
	const y = scene.viewBox.y - bleed
	const width = scene.viewBox.width + bleed * 2
	const height = scene.viewBox.height + bleed * 2
	const { defs, markup } = serializeVectorSceneFragment(scene, 'ilv')
	const defsBlock = defs.length > 0 ? `\t<defs>\n\t\t${defs.join('\n\t\t')}\n\t</defs>\n` : ''
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${fmtNum(x)} ${fmtNum(y)} ${fmtNum(width)} ${fmtNum(height)}" width="${Math.round(width)}" height="${Math.round(height)}">\n${defsBlock}${markup}\n</svg>`
}
