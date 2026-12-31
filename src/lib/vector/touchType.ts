// Pro Typography, Universal Touch Type, Area Type & Type on a Path Engine
// -----------------------------------------------------------------------
// Description: Computes exact per-character glyph layouts and transforms for live Text layers
// (Point Text, Multi-Column Area Type, and Type on a Path) with universal Touch Type per-glyph
// dx/dy/scale/rotation handles, crisp HiDPI Canvas2D rendering, and SVG export helpers.

import type {
	TextAreaOptions,
	TextLayerStyle,
	TextPathOptions,
	TouchTypeGlyphTransform,
	VectorPathSpec,
	VectorSubPath
} from '../types'
import { convertShapeSpecToPath } from '../vectorPath'
import { evalCubic, evalCubicDeriv } from './bezierMath'

interface ArcSample {
	x: number
	y: number
	tx: number
	ty: number
	s: number
	segIndex: number
	t: number
}

function sampleSubPathByArcLength(sp: VectorSubPath, stepsPerSeg = 32): ArcSample[] {
	const out: ArcSample[] = []
	const n = sp.nodes.length
	if (n < 2) return out
	const segCount = sp.closed ? n : n - 1
	let accLen = 0
	let prevX = sp.nodes[0]!.x
	let prevY = sp.nodes[0]!.y
	for (let i = 0; i < segCount; i++) {
		const a = sp.nodes[i]!
		const b = sp.nodes[(i + 1) % n]!
		const p0 = { x: a.x, y: a.y }
		const p1 = { x: a.x + a.outX, y: a.y + a.outY }
		const p2 = { x: b.x + b.inX, y: b.y + b.inY }
		const p3 = { x: b.x, y: b.y }
		const startStep = i === 0 ? 0 : 1
		for (let st = startStep; st <= stepsPerSeg; st++) {
			const t = st / stepsPerSeg
			const pt = evalCubic(p0, p1, p2, p3, t)
			const d = evalCubicDeriv(p0, p1, p2, p3, t)
			const dLen = Math.hypot(d.x, d.y)
			const tx =
				dLen > 1e-5
					? d.x / dLen
					: Math.hypot(b.x - a.x, b.y - a.y) > 1e-5
						? (b.x - a.x) / Math.hypot(b.x - a.x, b.y - a.y)
						: 1
			const ty =
				dLen > 1e-5
					? d.y / dLen
					: Math.hypot(b.x - a.x, b.y - a.y) > 1e-5
						? (b.y - a.y) / Math.hypot(b.x - a.x, b.y - a.y)
						: 0
			if (out.length > 0) accLen += Math.hypot(pt.x - prevX, pt.y - prevY)
			prevX = pt.x
			prevY = pt.y
			out.push({ x: pt.x, y: pt.y, tx, ty, s: accLen, segIndex: i, t })
		}
	}
	return out
}

export interface LayoutGlyph {
	/** Character index inside `style.text` (stable key for `style.glyphTransforms`). */
	index: number
	char: string
	lineIndex: number
	/** Local un-transformed glyph center X (relative to layer origin). */
	baseX: number
	/** Local un-transformed baseline Y (relative to layer origin). */
	baseBaselineY: number
	/** Final glyph center X including Touch Type `dx` and cumulative width shift. */
	cx: number
	/** Final glyph center Y including Touch Type `dy`. */
	cy: number
	/** Unscaled glyph advance width (px). */
	advance: number
	/** Glyph visual box height (~fontSize). */
	height: number
	dx: number
	dy: number
	scaleX: number
	scaleY: number
	/** Total rotation in degrees (path tangent angle + Touch Type `rotationDeg`). */
	rotationDeg: number
	/** Path tangent angle in degrees (0 for point/area text). */
	pathAngleDeg: number
	/** Touch Type user rotation component in degrees. */
	userRotationDeg: number
	/** Whether the glyph is clipped past endOffsetPct on a path or box bottom. */
	clipped?: boolean
}

export type TouchTypeHandlePart =
	'move' | 'rotate' | 'scale-tl' | 'scale-tr' | 'scale-br' | 'scale-bl'

export interface TouchTypeHitResult {
	glyphIndex: number
	part: TouchTypeHandlePart
	glyph: LayoutGlyph
}

export interface GlyphHandleSet {
	corners: Array<{ part: TouchTypeHandlePart; x: number; y: number }>
	rotateHandle: { x: number; y: number }
	topMid: { x: number; y: number }
}

export const DEFAULT_GLYPH_TRANSFORM: TouchTypeGlyphTransform = {
	dx: 0,
	dy: 0,
	scaleX: 1,
	scaleY: 1,
	rotationDeg: 0
}

export const DEFAULT_AREA_OPTIONS: TextAreaOptions = {
	columns: 2,
	gutterPx: 20,
	insetPx: 12,
	verticalAlign: 'top'
}

/** Builds a clean circular default Type-on-a-Path spec sized to fit `(width, height)`. */
export function buildDefaultCircleTextPath(width: number, height: number): TextPathOptions {
	const pad = Math.max(24, Math.min(width, height) * 0.14)
	const w = Math.max(64, width - pad * 2)
	const h = Math.max(64, height - pad * 2)
	const circlePath = convertShapeSpecToPath({
		kind: 'ellipse',
		width: w,
		height: h,
		fillColor: 'none',
		strokeColor: '#c4681e',
		strokeWidth: 1
	})
	const shifted: VectorPathSpec = {
		subPaths: circlePath.subPaths.map((sp) => ({
			...sp,
			nodes: sp.nodes.map((n) => ({ ...n, x: n.x + pad, y: n.y + pad }))
		})),
		fillRule: 'nonzero'
	}
	return {
		path: shifted,
		startOffsetPct: 0,
		endOffsetPct: 100,
		flipSide: false,
		baselineShift: 0
	}
}

/** Builds a gentle wavy arc path for Type on a Path. */
export function buildDefaultArcTextPath(width: number, height: number): TextPathOptions {
	const padX = Math.max(16, width * 0.08)
	const midY = height * 0.62
	const lift = Math.max(24, height * 0.36)
	const span = Math.max(80, width - padX * 2)
	return {
		path: {
			subPaths: [
				{
					id: 'tpath-arc',
					closed: false,
					nodes: [
						{
							id: 'tp0',
							x: padX,
							y: midY,
							inX: 0,
							inY: 0,
							outX: span * 0.28,
							outY: -lift,
							kind: 'smooth'
						},
						{
							id: 'tp1',
							x: padX + span,
							y: midY,
							inX: -span * 0.28,
							inY: -lift,
							outX: 0,
							outY: 0,
							kind: 'smooth'
						}
					]
				}
			],
			fillRule: 'nonzero'
		},
		startOffsetPct: 4,
		endOffsetPct: 96,
		flipSide: false,
		baselineShift: 0
	}
}

function defaultMeasureCharWidth(ch: string, fontSize: number): number {
	if (ch === ' ') return fontSize * 0.32
	if (/[ijlItf.,:;!|']/.test(ch)) return fontSize * 0.34
	if (/[MW@#%&]/.test(ch)) return fontSize * 0.86
	if (/[A-Z]/.test(ch)) return fontSize * 0.68
	return fontSize * 0.56
}

export function buildCanvasFontString(style: TextLayerStyle): string {
	const italic = style.italic ? 'italic ' : ''
	return `${italic}${style.fontWeight} ${style.fontSize}px "${style.fontFamily}", sans-serif`
}

export function makeMeasureCharFn(
	style: TextLayerStyle,
	ctx?: CanvasRenderingContext2D | null
): (ch: string) => number {
	if (ctx) {
		ctx.font = buildCanvasFontString(style)
		return (ch: string) => Math.max(1, ctx.measureText(ch).width)
	}
	if (typeof document !== 'undefined') {
		const c = document.createElement('canvas')
		const c2d = c.getContext('2d')
		if (c2d) {
			c2d.font = buildCanvasFontString(style)
			return (ch: string) => Math.max(1, c2d.measureText(ch).width)
		}
	}
	return (ch: string) => defaultMeasureCharWidth(ch, style.fontSize)
}

interface WrappedLine {
	startIndex: number
	chars: Array<{ index: number; char: string }>
	column: number
}

function wrapAreaTextLines(
	text: string,
	colWidth: number,
	maxLinesPerCol: number,
	columns: number,
	letterSpacing: number,
	measureChar: (ch: string) => number
): WrappedLine[] {
	const out: WrappedLine[] = []
	let col = 0
	let lineInCol = 0

	const pushLine = (chars: Array<{ index: number; char: string }>) => {
		if (col >= columns) return
		out.push({ startIndex: chars[0]?.index ?? 0, chars, column: col })
		lineInCol++
		if (lineInCol >= maxLinesPerCol) {
			col++
			lineInCol = 0
		}
	}

	// Tokenize into words + explicit newlines preserving exact original string indices
	let i = 0
	let curLine: Array<{ index: number; char: string }> = []
	let curWidth = 0

	while (i < text.length && col < columns) {
		const ch = text[i]!
		if (ch === '\n') {
			pushLine(curLine)
			curLine = []
			curWidth = 0
			i++
			continue
		}
		// Read one word (or single whitespace)
		let j = i
		if (ch === ' ') {
			j = i + 1
		} else {
			while (j < text.length && text[j] !== ' ' && text[j] !== '\n') j++
		}
		let wordW = 0
		const wordChars: Array<{ index: number; char: string }> = []
		for (let k = i; k < j; k++) {
			const c = text[k]!
			wordChars.push({ index: k, char: c })
			wordW += measureChar(c) + letterSpacing
		}
		if (curLine.length > 0 && curWidth + wordW > colWidth && ch !== ' ') {
			pushLine(curLine)
			curLine = []
			curWidth = 0
		}
		if (col >= columns) break
		if (curLine.length === 0 && ch === ' ') {
			i = j
			continue
		}
		curLine.push(...wordChars)
		curWidth += wordW
		i = j
	}
	if (curLine.length > 0 && col < columns) {
		pushLine(curLine)
	}
	return out
}

function samplePathArcAt(
	samples: readonly ArcSample[],
	totalLen: number,
	dist: number,
	closed: boolean
): ArcSample {
	if (samples.length === 0) return { x: 0, y: 0, tx: 1, ty: 0, s: 0, segIndex: 0, t: 0 }
	let d = dist
	if (closed && totalLen > 1e-4) {
		d = ((d % totalLen) + totalLen) % totalLen
	} else {
		d = Math.max(0, Math.min(totalLen, d))
	}
	// Binary search over cumulative arc-length `s`
	let lo = 0
	let hi = samples.length - 1
	while (lo < hi) {
		const mid = (lo + hi) >> 1
		if (samples[mid]!.s < d) lo = mid + 1
		else hi = mid
	}
	const idx = Math.max(1, lo)
	const a = samples[idx - 1]!
	const b = samples[idx]!
	const span = Math.max(1e-6, b.s - a.s)
	const f = Math.max(0, Math.min(1, (d - a.s) / span))
	const tx = a.tx + (b.tx - a.tx) * f
	const ty = a.ty + (b.ty - a.ty) * f
	const tLen = Math.hypot(tx, ty) || 1
	return {
		x: a.x + (b.x - a.x) * f,
		y: a.y + (b.y - a.y) * f,
		tx: tx / tLen,
		ty: ty / tLen,
		s: d,
		segIndex: a.segIndex,
		t: a.t + (b.t - a.t) * f
	}
}

/**
 * Computes deterministic per-glyph positions, bounding metrics, and Touch Type transforms
 * for Point Text, Multi-Column Area Type, and Type on a Path.
 */
export function layoutTextGlyphs(
	style: TextLayerStyle,
	width: number,
	height: number,
	measureChar?: (ch: string) => number
): LayoutGlyph[] {
	const logicalW = Math.max(16, Math.round(width))
	const logicalH = Math.max(16, Math.round(height))
	const measure = measureChar ?? makeMeasureCharFn(style)
	const transforms = style.glyphTransforms ?? {}
	const mode = style.textMode ?? 'point'
	const fontSize = Math.max(6, style.fontSize)
	const linePx = fontSize * Math.max(0.6, style.lineHeight || 1.15)
	const tracking = style.letterSpacing || 0
	const ascentOffset = fontSize * 0.82

	// Mode 1: Type on a Path
	if (mode === 'path' && style.pathOptions && style.pathOptions.path.subPaths.length > 0) {
		const opts = style.pathOptions
		const sp = opts.path.subPaths[0]!
		const samples = sampleSubPathByArcLength(sp, 36)
		const totalLen = samples.length > 0 ? samples[samples.length - 1]!.s : 0
		if (totalLen > 1) {
			const startDist = (Math.max(0, Math.min(100, opts.startOffsetPct)) / 100) * totalLen
			const endDist = (Math.max(0, Math.min(100, opts.endOffsetPct)) / 100) * totalLen
			const usableSpan =
				endDist >= startDist ? Math.max(1, endDist - startDist) : totalLen - startDist + endDist
			const chars = style.text.replace(/\r?\n/g, ' ')

			// Compute total glyph advance for alignment
			const advances: number[] = []
			let totalTextW = 0
			for (let i = 0; i < chars.length; i++) {
				const ch = chars[i]!
				const tr = transforms[i] ?? DEFAULT_GLYPH_TRANSFORM
				const adv = measure(ch)
				advances.push(adv)
				totalTextW += adv * Math.max(0.15, tr.scaleX) + (i < chars.length - 1 ? tracking : 0)
			}

			let cursorDist = startDist
			if (style.align === 'center') {
				cursorDist += Math.max(0, (usableSpan - totalTextW) * 0.5)
			} else if (style.align === 'right') {
				cursorDist += Math.max(0, usableSpan - totalTextW)
			}

			const out: LayoutGlyph[] = []
			let consumed = 0
			for (let i = 0; i < chars.length; i++) {
				const ch = chars[i]!
				const tr = transforms[i] ?? DEFAULT_GLYPH_TRANSFORM
				const adv = advances[i]!
				const effW = adv * Math.max(0.15, tr.scaleX)
				const midDist = opts.flipSide ? endDist - (consumed + effW * 0.5) : cursorDist + effW * 0.5
				const pt = samplePathArcAt(samples, totalLen, midDist, sp.closed)
				let tx = pt.tx
				let ty = pt.ty
				if (opts.flipSide) {
					tx = -tx
					ty = -ty
				}
				const nx = -ty
				const ny = tx
				// Positive baselineShift pushes upward along outward normal (-nx, -ny in screen Y-down)
				const normalShift = opts.baselineShift + fontSize * 0.32
				const baseX = pt.x + nx * normalShift
				const baseBaselineY = pt.y + ny * normalShift
				const pathAngleDeg = (Math.atan2(ty, tx) * 180) / Math.PI
				const clipped = consumed + effW > usableSpan + 2
				out.push({
					index: i,
					char: ch,
					lineIndex: 0,
					baseX,
					baseBaselineY,
					cx: baseX + tr.dx,
					cy: baseBaselineY + tr.dy,
					advance: adv,
					height: fontSize,
					dx: tr.dx,
					dy: tr.dy,
					scaleX: tr.scaleX,
					scaleY: tr.scaleY,
					rotationDeg: pathAngleDeg + tr.rotationDeg,
					pathAngleDeg,
					userRotationDeg: tr.rotationDeg,
					clipped
				})
				cursorDist += effW + tracking
				consumed += effW + tracking
			}
			return out
		}
	}

	// Mode 2: Multi-Column Area Type
	if (mode === 'area') {
		const area = { ...DEFAULT_AREA_OPTIONS, ...(style.areaOptions ?? {}) }
		const cols = Math.max(1, Math.min(6, Math.round(area.columns)))
		const inset = Math.max(0, Math.min(logicalW * 0.3, area.insetPx))
		const gutter = Math.max(0, area.gutterPx)
		const innerW = Math.max(24, logicalW - inset * 2)
		const innerH = Math.max(linePx, logicalH - inset * 2)
		const colW = Math.max(24, (innerW - gutter * (cols - 1)) / cols)
		const maxLinesPerCol = Math.max(1, Math.floor(innerH / linePx))
		const wrapped = wrapAreaTextLines(style.text, colW, maxLinesPerCol, cols, tracking, measure)

		const linesByCol: WrappedLine[][] = Array.from({ length: cols }, () => [])
		for (const wl of wrapped) linesByCol[wl.column]?.push(wl)

		const out: LayoutGlyph[] = []
		let globalLineIdx = 0
		for (let c = 0; c < cols; c++) {
			const colLines = linesByCol[c]!
			const colLeft = inset + c * (colW + gutter)
			const blockH = colLines.length * linePx
			let startY = inset
			if (area.verticalAlign === 'middle') {
				startY = inset + Math.max(0, (innerH - blockH) * 0.5)
			} else if (area.verticalAlign === 'bottom') {
				startY = inset + Math.max(0, innerH - blockH)
			}

			for (let li = 0; li < colLines.length; li++) {
				const line = colLines[li]!
				let totalW = 0
				const advs: number[] = []
				for (let k = 0; k < line.chars.length; k++) {
					const item = line.chars[k]!
					const tr = transforms[item.index] ?? DEFAULT_GLYPH_TRANSFORM
					const adv = measure(item.char)
					advs.push(adv)
					totalW += adv * Math.max(0.15, tr.scaleX) + (k < line.chars.length - 1 ? tracking : 0)
				}
				let xCursor = colLeft
				if (style.align === 'center') xCursor = colLeft + (colW - totalW) * 0.5
				else if (style.align === 'right') xCursor = colLeft + colW - totalW
				const lineTop = startY + li * linePx
				const baselineY = lineTop + ascentOffset

				for (let k = 0; k < line.chars.length; k++) {
					const item = line.chars[k]!
					const tr = transforms[item.index] ?? DEFAULT_GLYPH_TRANSFORM
					const adv = advs[k]!
					const effW = adv * Math.max(0.15, tr.scaleX)
					const baseX = xCursor + effW * 0.5
					const cyBase = lineTop + fontSize * 0.52
					out.push({
						index: item.index,
						char: item.char,
						lineIndex: globalLineIdx,
						baseX,
						baseBaselineY: baselineY,
						cx: baseX + tr.dx,
						cy: cyBase + tr.dy,
						advance: adv,
						height: fontSize,
						dx: tr.dx,
						dy: tr.dy,
						scaleX: tr.scaleX,
						scaleY: tr.scaleY,
						rotationDeg: tr.rotationDeg,
						pathAngleDeg: 0,
						userRotationDeg: tr.rotationDeg
					})
					xCursor += effW + tracking
				}
				globalLineIdx++
			}
		}
		return out
	}

	// Mode 3: Default Point Text (universal Touch Type support on EVERY text layer!)
	const rawLines = style.text.split('\n')
	const out: LayoutGlyph[] = []
	let charOffset = 0
	let yTop = 8

	for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
		const line = rawLines[lineIdx]!
		const advs: number[] = []
		let totalW = 0
		for (let k = 0; k < line.length; k++) {
			const idx = charOffset + k
			const tr = transforms[idx] ?? DEFAULT_GLYPH_TRANSFORM
			const adv = measure(line[k]!)
			advs.push(adv)
			totalW += adv * Math.max(0.15, tr.scaleX) + (k < line.length - 1 ? tracking : 0)
		}

		let xCursor = 8
		if (style.align === 'center') xCursor = logicalW * 0.5 - totalW * 0.5
		else if (style.align === 'right') xCursor = logicalW - 8 - totalW
		const baselineY = yTop + ascentOffset

		for (let k = 0; k < line.length; k++) {
			const idx = charOffset + k
			const ch = line[k]!
			const tr = transforms[idx] ?? DEFAULT_GLYPH_TRANSFORM
			const adv = advs[k]!
			const effW = adv * Math.max(0.15, tr.scaleX)
			const baseX = xCursor + effW * 0.5
			const cyBase = yTop + fontSize * 0.52
			out.push({
				index: idx,
				char: ch,
				lineIndex: lineIdx,
				baseX,
				baseBaselineY: baselineY,
				cx: baseX + tr.dx,
				cy: cyBase + tr.dy,
				advance: adv,
				height: fontSize,
				dx: tr.dx,
				dy: tr.dy,
				scaleX: tr.scaleX,
				scaleY: tr.scaleY,
				rotationDeg: tr.rotationDeg,
				pathAngleDeg: 0,
				userRotationDeg: tr.rotationDeg
			})
			xCursor += effW + tracking
		}

		charOffset += line.length + 1
		yTop += linePx
	}

	return out
}

export function hasCustomTypography(style: TextLayerStyle): boolean {
	if (style.textMode === 'path' || style.textMode === 'area') return true
	const gt = style.glyphTransforms
	if (!gt) return false
	for (const tr of Object.values(gt)) {
		if (
			Math.abs(tr.dx) > 0.01 ||
			Math.abs(tr.dy) > 0.01 ||
			Math.abs(tr.scaleX - 1) > 0.005 ||
			Math.abs(tr.scaleY - 1) > 0.005 ||
			Math.abs(tr.rotationDeg) > 0.05
		) {
			return true
		}
	}
	return false
}

/**
 * Computes symmetric local-space bleed padding (px) needed so Touch Type moved/scaled/rotated
 * glyphs or Type-on-Path curves never get clipped by the Text layer's nominal `width × height` box.
 * Returns `0` for ordinary text fitting cleanly inside its bounds.
 */
export function computeTextStyleGlyphBleed(
	style: TextLayerStyle,
	width: number,
	height: number
): number {
	if (!hasCustomTypography(style)) return 0
	const logicalW = Math.max(16, Math.round(width))
	const logicalH = Math.max(16, Math.round(height))
	const glyphs = layoutTextGlyphs(style, logicalW, logicalH)
	let maxOver = 0
	for (const g of glyphs) {
		if (g.clipped || g.char === ' ' || g.char === '\t' || g.char === '\n') continue
		const hw = Math.max(4, g.advance * Math.abs(g.scaleX) * 0.65)
		const hh = Math.max(6, g.height * Math.abs(g.scaleY) * 0.72)
		const rad = (g.rotationDeg * Math.PI) / 180
		const cos = Math.abs(Math.cos(rad))
		const sin = Math.abs(Math.sin(rad))
		const rx = hw * cos + hh * sin
		const ry = hw * sin + hh * cos
		maxOver = Math.max(
			maxOver,
			-(g.cx - rx),
			-(g.cy - ry),
			g.cx + rx - logicalW,
			g.cy + ry - logicalH
		)
	}
	if (maxOver <= 0.5) return 0
	return Math.min(1024, Math.ceil(maxOver + 24))
}

/** Renders Point Text (with Touch Type per-glyph matrices), Multi-Column Area Type, or Type on a Path onto a 2D canvas. */
export function renderProTextToCanvas(
	ctx: CanvasRenderingContext2D,
	style: TextLayerStyle,
	logicalW: number,
	logicalH: number
): void {
	const glyphs = layoutTextGlyphs(style, logicalW, logicalH, makeMeasureCharFn(style, ctx))
	ctx.font = buildCanvasFontString(style)
	ctx.fillStyle = style.color
	ctx.textAlign = 'center'
	ctx.textBaseline = 'middle'

	for (const g of glyphs) {
		if (g.clipped || g.char === ' ' || g.char === '\t') continue
		ctx.save()
		ctx.translate(g.cx, g.cy)
		if (Math.abs(g.rotationDeg) > 1e-3) {
			ctx.rotate((g.rotationDeg * Math.PI) / 180)
		}
		if (Math.abs(g.scaleX - 1) > 1e-3 || Math.abs(g.scaleY - 1) > 1e-3) {
			ctx.scale(g.scaleX, g.scaleY)
		}
		ctx.fillText(g.char, 0, 0)
		ctx.restore()
	}
}

/** Computes the 4 oriented corner scale handles + top rotation lollipop handle of a laid-out glyph. */
export function getGlyphHandles(glyph: LayoutGlyph, rotateStemPx = 22): GlyphHandleSet {
	const hw = Math.max(4, glyph.advance * Math.abs(glyph.scaleX) * 0.5)
	const hh = Math.max(6, glyph.height * Math.abs(glyph.scaleY) * 0.5)
	const rad = (glyph.rotationDeg * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const map = (lx: number, ly: number) => ({
		x: glyph.cx + lx * cos - ly * sin,
		y: glyph.cy + lx * sin + ly * cos
	})
	const tl = map(-hw, -hh)
	const tr = map(hw, -hh)
	const br = map(hw, hh)
	const bl = map(-hw, hh)
	const topMid = map(0, -hh)
	const rotateHandle = map(0, -hh - rotateStemPx)
	return {
		corners: [
			{ part: 'scale-tl', ...tl },
			{ part: 'scale-tr', ...tr },
			{ part: 'scale-br', ...br },
			{ part: 'scale-bl', ...bl }
		],
		topMid,
		rotateHandle
	}
}

/** Hit-tests active glyph handles first, then any glyph bounding box in layer-local coordinates. */
export function hitTestTouchTypeGlyph(
	glyphs: readonly LayoutGlyph[],
	lx: number,
	ly: number,
	selectedGlyphIndex: number | null,
	handleTolPx = 9,
	rotateStemPx = 22
): TouchTypeHitResult | null {
	if (selectedGlyphIndex !== null) {
		const sel = glyphs.find((g) => g.index === selectedGlyphIndex)
		if (sel) {
			const h = getGlyphHandles(sel, rotateStemPx)
			if (Math.hypot(lx - h.rotateHandle.x, ly - h.rotateHandle.y) <= handleTolPx * 1.25) {
				return { glyphIndex: sel.index, part: 'rotate', glyph: sel }
			}
			for (const c of h.corners) {
				if (Math.hypot(lx - c.x, ly - c.y) <= handleTolPx) {
					return { glyphIndex: sel.index, part: c.part, glyph: sel }
				}
			}
		}
	}

	// Hit-test oriented glyph boxes (selected glyph checked first if overlapping)
	const ordered =
		selectedGlyphIndex !== null
			? [
					...glyphs.filter((g) => g.index === selectedGlyphIndex),
					...glyphs.filter((g) => g.index !== selectedGlyphIndex)
				]
			: glyphs
	for (const g of ordered) {
		if (g.clipped || g.char === '\n') continue
		const dx = lx - g.cx
		const dy = ly - g.cy
		const rad = (-g.rotationDeg * Math.PI) / 180
		const rx = dx * Math.cos(rad) - dy * Math.sin(rad)
		const ry = dx * Math.sin(rad) + dy * Math.cos(rad)
		const hw = Math.max(6, g.advance * Math.abs(g.scaleX) * 0.5 + 2)
		const hh = Math.max(8, g.height * Math.abs(g.scaleY) * 0.5 + 2)
		if (Math.abs(rx) <= hw && Math.abs(ry) <= hh) {
			return { glyphIndex: g.index, part: 'move', glyph: g }
		}
	}
	return null
}

/** Updates a single glyph transform cleanly inside `style.glyphTransforms`. */
export function patchGlyphTransform(
	prev: Record<number, TouchTypeGlyphTransform> | undefined,
	glyphIndex: number,
	patch: Partial<TouchTypeGlyphTransform>
): Record<number, TouchTypeGlyphTransform> {
	const cur = prev?.[glyphIndex] ?? DEFAULT_GLYPH_TRANSFORM
	return {
		...(prev ?? {}),
		[glyphIndex]: {
			dx: patch.dx ?? cur.dx,
			dy: patch.dy ?? cur.dy,
			scaleX: Math.max(0.15, Math.min(8, patch.scaleX ?? cur.scaleX)),
			scaleY: Math.max(0.15, Math.min(8, patch.scaleY ?? cur.scaleY)),
			rotationDeg: patch.rotationDeg ?? cur.rotationDeg
		}
	}
}
