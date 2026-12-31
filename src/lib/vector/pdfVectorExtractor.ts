// Pure PDF / Adobe Illustrator (.ai) Operator-Stream -> VectorScene Extractor
// ---------------------------------------------------------------------------
// Zero-DOM interpreter translating `pdfjs-dist` v6.5 `PDFOperatorList` + Optional Content
// Groups (Illustrator top-level named layers) into native editable ImageLab `VectorScene`
// layers with exact cubic Bézier anchor handles, fills, strokes, dashes, blend modes,
// clipping paths, and tightly-fitted artboard bounds.

import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { makeId } from '../id'
import type { BlendMode, Layer, VectorAnchorNode, VectorPathSpec, VectorSubPath } from '../types'
import { IDENTITY_MATRIX, multiplyMatrix } from './matrix2d'
import { reframeVectorSceneLayer, syncVectorSceneLayerFields } from './vectorSelection'
import type {
	Matrix2D,
	VectorAppearance,
	VectorFillEntry,
	VectorGroupNode,
	VectorNode,
	VectorPathNode,
	VectorScene,
	VectorStrokeCap,
	VectorStrokeEntry,
	VectorStrokeJoin
} from './vectorTypes'

/** Matches `pdfjs-dist` v6.5 `DrawOPS` packed inside `constructPath` Float32Array payloads. */
export const PDF_DRAW_OPS = {
	moveTo: 0,
	lineTo: 1,
	curveTo: 2,
	quadraticCurveTo: 3,
	closePath: 4
} as const

export const MAX_EXTRACTED_VECTOR_NODES = 4000

export interface PdfOpsTable {
	save: number
	restore: number
	transform: number
	constructPath: number
	moveTo?: number
	lineTo?: number
	curveTo?: number
	curveTo2?: number
	curveTo3?: number
	closePath?: number
	rectangle?: number
	stroke: number
	closeStroke: number
	fill: number
	eoFill: number
	fillStroke: number
	eoFillStroke: number
	closeFillStroke: number
	closeEOFillStroke: number
	endPath: number
	clip: number
	eoClip: number
	setLineWidth: number
	setLineCap: number
	setLineJoin: number
	setMiterLimit?: number
	setDash: number
	setGState?: number
	setFillRGBColor: number
	setStrokeRGBColor: number
	setFillCMYKColor?: number
	setStrokeCMYKColor?: number
	setFillGray?: number
	setStrokeGray?: number
	setFillTransparent?: number
	setStrokeTransparent?: number
	shadingFill?: number
	paintFormXObjectBegin?: number
	paintFormXObjectEnd?: number
	beginMarkedContentProps?: number
	endMarkedContent?: number
}

export interface PdfOcgInfo {
	id: string
	name: string
	visible: boolean
}

export interface PdfVectorExtractionResult {
	layers: Layer[]
	stats: {
		pathCount: number
		ocgLayerCount: number
		hadComplexShading: boolean
		truncated: boolean
	}
}

interface GState {
	ctm: Matrix2D
	fillColor: string | null
	strokeColor: string | null
	fillOpacity: number
	strokeOpacity: number
	lineWidth: number
	lineCap: VectorStrokeCap
	lineJoin: VectorStrokeJoin
	miterLimit: number
	dashArray: number[]
	dashOffset: number
	blendMode: BlendMode
	clipPath: VectorPathSpec | null
}

function clamp255(n: number): number {
	return Math.max(0, Math.min(255, Math.round(n)))
}

function rgbToHex(r: number, g: number, b: number): string {
	// pdfjs-dist v6 passes CSS hex strings OR 0..255 ints OR 0..1 floats depending on op
	const maxVal = Math.max(r, g, b)
	const scale = maxVal <= 1.0001 ? 255 : 1
	const hr = clamp255(r * scale)
		.toString(16)
		.padStart(2, '0')
	const hg = clamp255(g * scale)
		.toString(16)
		.padStart(2, '0')
	const hb = clamp255(b * scale)
		.toString(16)
		.padStart(2, '0')
	return `#${hr}${hg}${hb}`
}

function cmykToHex(c: number, m: number, y: number, k: number): string {
	const r = (1 - Math.min(1, Math.max(0, c))) * (1 - Math.min(1, Math.max(0, k)))
	const g = (1 - Math.min(1, Math.max(0, m))) * (1 - Math.min(1, Math.max(0, k)))
	const b = (1 - Math.min(1, Math.max(0, y))) * (1 - Math.min(1, Math.max(0, k)))
	return rgbToHex(r, g, b)
}

function normalizePdfColorArg(args: unknown[]): string | null {
	if (args.length === 0) return null
	const first = args[0]
	if (typeof first === 'string') {
		if (first === 'transparent' || first === 'none') return null
		if (/^#[0-9a-f]{6}$/i.test(first)) return first.toLowerCase()
		if (/^#[0-9a-f]{3}$/i.test(first)) {
			const r = first[1]!
			const g = first[2]!
			const b = first[3]!
			return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
		}
		const rgbMatch = first.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i)
		if (rgbMatch) {
			return rgbToHex(Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3]))
		}
		return null
	}
	if (args.length >= 3 && typeof args[0] === 'number') {
		return rgbToHex(Number(args[0]), Number(args[1]), Number(args[2]))
	}
	if (Array.isArray(first) || ArrayBuffer.isView(first)) {
		const arr = Array.from(first as ArrayLike<number>)
		if (arr.length >= 3) return rgbToHex(arr[0]!, arr[1]!, arr[2]!)
		if (arr.length === 1) return rgbToHex(arr[0]!, arr[0]!, arr[0]!)
	}
	return null
}

function mapPdfBlendMode(raw: unknown): BlendMode {
	const name = String(raw ?? 'normal')
		.toLowerCase()
		.replace(/[\s_-]+/g, '')
	switch (name) {
		case 'multiply':
			return 'multiply'
		case 'screen':
			return 'screen'
		case 'overlay':
			return 'overlay'
		case 'darken':
			return 'darken'
		case 'lighten':
			return 'lighten'
		case 'colordodge':
			return 'color-dodge'
		case 'colorburn':
			return 'color-burn'
		case 'hardlight':
			return 'hard-light'
		case 'softlight':
			return 'soft-light'
		case 'difference':
			return 'difference'
		case 'exclusion':
			return 'exclusion'
		case 'hue':
			return 'hue'
		case 'saturation':
			return 'saturation'
		case 'color':
			return 'color'
		case 'luminosity':
			return 'luminosity'
		default:
			return 'normal'
	}
}

function applyMat(m: Matrix2D, x: number, y: number): [number, number] {
	return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

function matrixAvgScale(m: Matrix2D): number {
	const sx = Math.hypot(m[0], m[1])
	const sy = Math.hypot(m[2], m[3])
	return Math.max(1e-4, (sx + sy) * 0.5)
}

function cloneState(s: GState): GState {
	return {
		...s,
		ctm: [...s.ctm] as unknown as Matrix2D,
		dashArray: [...s.dashArray]
	}
}

interface SubPathBuilder {
	nodes: VectorAnchorNode[]
	closed: boolean
}

function finalizeSubPath(sp: SubPathBuilder): VectorSubPath | null {
	if (sp.nodes.length < 2) return null
	const nodes = sp.nodes
	// Merge duplicate closing anchor when final point matches first anchor within 0.25px
	if (sp.closed && nodes.length >= 3) {
		const first = nodes[0]!
		const last = nodes[nodes.length - 1]!
		if (Math.hypot(first.x - last.x, first.y - last.y) < 0.25) {
			first.inX = last.inX
			first.inY = last.inY
			nodes.pop()
		}
	}
	if (nodes.length < 2) return null
	return {
		id: makeId('sp'),
		closed: sp.closed,
		nodes
	}
}

/**
 * Decodes `pdfjs-dist` v6.5 packed `DrawOPS` Float32Array into transformed top-left
 * artboard `VectorSubPath[]` with exact cubic Bézier handles.
 */
export function decodePackedDrawOpsToSubPaths(
	data: ArrayLike<number>,
	ctm: Matrix2D,
	offsetX: number,
	offsetY: number
): VectorSubPath[] {
	const subPaths: VectorSubPath[] = []
	let cur: SubPathBuilder | null = null
	let curX = 0
	let curY = 0

	const pt = (lx: number, ly: number): [number, number] => {
		const [tx, ty] = applyMat(ctm, lx, ly)
		return [tx - offsetX, ty - offsetY]
	}

	const flushCur = () => {
		if (!cur) return
		const built = finalizeSubPath(cur)
		if (built) subPaths.push(built)
		cur = null
	}

	let i = 0
	const n = data.length
	while (i < n) {
		const op = data[i++]!
		if (op === PDF_DRAW_OPS.moveTo) {
			flushCur()
			const x = data[i++] ?? 0
			const y = data[i++] ?? 0
			const [px, py] = pt(x, y)
			cur = {
				closed: false,
				nodes: [
					{
						id: makeId('pt'),
						x: px,
						y: py,
						inX: 0,
						inY: 0,
						outX: 0,
						outY: 0,
						kind: 'corner'
					}
				]
			}
			curX = px
			curY = py
		} else if (op === PDF_DRAW_OPS.lineTo) {
			const x = data[i++] ?? 0
			const y = data[i++] ?? 0
			const [px, py] = pt(x, y)
			if (!cur) {
				cur = {
					closed: false,
					nodes: [
						{
							id: makeId('pt'),
							x: px,
							y: py,
							inX: 0,
							inY: 0,
							outX: 0,
							outY: 0,
							kind: 'corner'
						}
					]
				}
			} else {
				cur.nodes.push({
					id: makeId('pt'),
					x: px,
					y: py,
					inX: 0,
					inY: 0,
					outX: 0,
					outY: 0,
					kind: 'corner'
				})
			}
			curX = px
			curY = py
		} else if (op === PDF_DRAW_OPS.curveTo) {
			const c1x = data[i++] ?? 0
			const c1y = data[i++] ?? 0
			const c2x = data[i++] ?? 0
			const c2y = data[i++] ?? 0
			const ex = data[i++] ?? 0
			const ey = data[i++] ?? 0
			const [p1x, p1y] = pt(c1x, c1y)
			const [p2x, p2y] = pt(c2x, c2y)
			const [px, py] = pt(ex, ey)
			if (!cur) {
				cur = {
					closed: false,
					nodes: [
						{
							id: makeId('pt'),
							x: curX,
							y: curY,
							inX: 0,
							inY: 0,
							outX: 0,
							outY: 0,
							kind: 'corner'
						}
					]
				}
			}
			const prev = cur.nodes[cur.nodes.length - 1]!
			prev.outX = p1x - prev.x
			prev.outY = p1y - prev.y
			cur.nodes.push({
				id: makeId('pt'),
				x: px,
				y: py,
				inX: p2x - px,
				inY: p2y - py,
				outX: 0,
				outY: 0,
				kind: 'corner'
			})
			curX = px
			curY = py
		} else if (op === PDF_DRAW_OPS.quadraticCurveTo) {
			// Exact quadratic -> cubic Bézier degree elevation
			const qx = data[i++] ?? 0
			const qy = data[i++] ?? 0
			const ex = data[i++] ?? 0
			const ey = data[i++] ?? 0
			const [pqx, pqy] = pt(qx, qy)
			const [px, py] = pt(ex, ey)
			if (cur && cur.nodes.length > 0) {
				const prev = cur.nodes[cur.nodes.length - 1]!
				const c1x = prev.x + (2 / 3) * (pqx - prev.x)
				const c1y = prev.y + (2 / 3) * (pqy - prev.y)
				const c2x = px + (2 / 3) * (pqx - px)
				const c2y = py + (2 / 3) * (pqy - py)
				prev.outX = c1x - prev.x
				prev.outY = c1y - prev.y
				cur.nodes.push({
					id: makeId('pt'),
					x: px,
					y: py,
					inX: c2x - px,
					inY: c2y - py,
					outX: 0,
					outY: 0,
					kind: 'corner'
				})
			}
			curX = px
			curY = py
		} else if (op === PDF_DRAW_OPS.closePath) {
			if (cur) {
				cur.closed = true
				flushCur()
			}
		} else {
			break
		}
	}

	flushCur()
	return subPaths
}

function buildAppearanceFromGState(
	state: GState,
	doFill: boolean,
	doStroke: boolean,
	strokeScale: number
): VectorAppearance | null {
	const fills: VectorFillEntry[] = []
	const strokes: VectorStrokeEntry[] = []

	if (doFill && state.fillColor && state.fillOpacity > 0.002) {
		fills.push({
			id: makeId('fill'),
			visible: true,
			paint: { kind: 'solid', color: state.fillColor },
			opacity: Math.max(0, Math.min(1, state.fillOpacity)),
			blendMode: 'normal'
		})
	}

	if (doStroke && state.strokeColor && state.strokeOpacity > 0.002 && state.lineWidth > 0) {
		const scaledDash =
			state.dashArray.length > 0
				? state.dashArray.map((d) => Math.max(0.5, Number((d * strokeScale).toFixed(2))))
				: undefined
		strokes.push({
			id: makeId('str'),
			visible: true,
			paint: { kind: 'solid', color: state.strokeColor },
			width: Math.max(0.25, Number((state.lineWidth * strokeScale).toFixed(2))),
			opacity: Math.max(0, Math.min(1, state.strokeOpacity)),
			blendMode: 'normal',
			align: 'center',
			cap: state.lineCap,
			join: state.lineJoin,
			miterLimit: state.miterLimit,
			...(scaledDash ? { dashArray: scaledDash, dashOffset: state.dashOffset * strokeScale } : {})
		})
	}

	if (fills.length === 0 && strokes.length === 0) return null
	return { fills, strokes }
}

/**
 * Walks a `pdfjs-dist` v6.5 `PDFOperatorList` and returns native editable ImageLab
 * `VectorScene` layers bucketed cleanly by Illustrator OCG top-level named layers.
 */
export function extractVectorLayersFromPdfOpList(params: {
	fnArray: readonly number[]
	argsArray: readonly unknown[][]
	ops: PdfOpsTable
	viewportTransform: Matrix2D
	pageWidthPx: number
	pageHeightPx: number
	pageNumber: number
	cropOriginX?: number
	cropOriginY?: number
	ocgMap?: ReadonlyMap<string, PdfOcgInfo>
	defaultLayerName?: string
	maxNodes?: number
}): PdfVectorExtractionResult {
	const {
		fnArray,
		argsArray,
		ops,
		viewportTransform,
		pageWidthPx,
		pageHeightPx,
		pageNumber,
		cropOriginX = 0,
		cropOriginY = 0,
		ocgMap,
		defaultLayerName = `Page ${pageNumber} Vectors`,
		maxNodes = MAX_EXTRACTED_VECTOR_NODES
	} = params

	const stateStack: GState[] = []
	let state: GState = {
		ctm: viewportTransform,
		fillColor: '#000000',
		strokeColor: null,
		fillOpacity: 1,
		strokeOpacity: 1,
		lineWidth: 1,
		lineCap: 'butt',
		lineJoin: 'miter',
		miterLimit: 10,
		dashArray: [],
		dashOffset: 0,
		blendMode: 'normal',
		clipPath: null
	}

	const ocgStack: Array<{ key: string; name: string; visible: boolean }> = []
	const buckets = new Map<string, { name: string; visible: boolean; nodes: VectorNode[] }>()
	const bucketOrder: string[] = []

	const ensureBucket = (key: string, name: string, visible: boolean) => {
		let b = buckets.get(key)
		if (!b) {
			b = { name, visible, nodes: [] }
			buckets.set(key, b)
			bucketOrder.push(key)
		}
		return b
	}

	let totalPathCount = 0
	let hadComplexShading = false
	let truncated = false
	let pendingClip: VectorPathSpec | null = null

	const pushPaintedPath = (paintOp: number, subPaths: VectorSubPath[], isEvenOdd: boolean) => {
		if (subPaths.length === 0) return

		// Check if this operator was a clip instruction rather than a paint
		if (paintOp === ops.clip || paintOp === ops.eoClip) {
			state.clipPath = {
				subPaths,
				fillRule: paintOp === ops.eoClip ? 'evenodd' : 'nonzero'
			}
			pendingClip = null
			return
		}
		if (paintOp === ops.endPath) {
			if (pendingClip) {
				state.clipPath = pendingClip
				pendingClip = null
			}
			return
		}

		const closeBeforeStroke =
			paintOp === ops.closeStroke ||
			paintOp === ops.closeFillStroke ||
			paintOp === ops.closeEOFillStroke
		if (closeBeforeStroke) {
			for (const sp of subPaths) sp.closed = true
		}

		const doFill =
			paintOp === ops.fill ||
			paintOp === ops.eoFill ||
			paintOp === ops.fillStroke ||
			paintOp === ops.eoFillStroke ||
			paintOp === ops.closeFillStroke ||
			paintOp === ops.closeEOFillStroke
		const doStroke =
			paintOp === ops.stroke ||
			paintOp === ops.closeStroke ||
			paintOp === ops.fillStroke ||
			paintOp === ops.eoFillStroke ||
			paintOp === ops.closeFillStroke ||
			paintOp === ops.closeEOFillStroke

		if (!doFill && !doStroke) return
		if (totalPathCount >= maxNodes) {
			truncated = true
			return
		}

		const strokeScale = matrixAvgScale(state.ctm)
		const appearance = buildAppearanceFromGState(state, doFill, doStroke, strokeScale)
		if (!appearance) return

		const pathSpec: VectorPathSpec = {
			subPaths,
			fillRule: isEvenOdd ? 'evenodd' : 'nonzero',
			strokeLinecap: state.lineCap,
			strokeLinejoin: state.lineJoin
		}

		const activeOcg = ocgStack.length > 0 ? ocgStack[ocgStack.length - 1]! : null
		const bucket = activeOcg
			? ensureBucket(`ocg:${activeOcg.key}`, activeOcg.name, activeOcg.visible)
			: ensureBucket('default', defaultLayerName, true)

		const node: VectorPathNode = {
			type: 'path',
			id: makeId('vpath'),
			name: `Path ${totalPathCount + 1}`,
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: state.blendMode,
			transform: IDENTITY_MATRIX,
			path: pathSpec,
			appearance,
			...(state.clipPath ? { clipPath: state.clipPath } : {})
		}
		bucket.nodes.push(node)
		totalPathCount++
	}

	// Accumulator for standalone path ops (when not pre-packed into constructPath)
	let looseDrawOps: number[] = []
	let lastConstructedSubPaths: VectorSubPath[] = []

	for (let idx = 0; idx < fnArray.length; idx++) {
		const fn = fnArray[idx]!
		const args = (argsArray[idx] ?? []) as unknown[]

		if (fn === ops.save) {
			stateStack.push(cloneState(state))
		} else if (fn === ops.restore) {
			const prev = stateStack.pop()
			if (prev) state = prev
			pendingClip = null
		} else if (fn === ops.transform && args.length >= 6) {
			const m: Matrix2D = [
				Number(args[0]) || 0,
				Number(args[1]) || 0,
				Number(args[2]) || 0,
				Number(args[3]) || 0,
				Number(args[4]) || 0,
				Number(args[5]) || 0
			]
			state.ctm = multiplyMatrix(state.ctm, m)
		} else if (ops.paintFormXObjectBegin !== undefined && fn === ops.paintFormXObjectBegin) {
			stateStack.push(cloneState(state))
			const mArg = args[0] as number[] | null | undefined
			if (Array.isArray(mArg) && mArg.length >= 6) {
				state.ctm = multiplyMatrix(state.ctm, [
					mArg[0]!,
					mArg[1]!,
					mArg[2]!,
					mArg[3]!,
					mArg[4]!,
					mArg[5]!
				])
			}
		} else if (ops.paintFormXObjectEnd !== undefined && fn === ops.paintFormXObjectEnd) {
			const prev = stateStack.pop()
			if (prev) state = prev
		} else if (fn === ops.setLineWidth) {
			const lw = Number(args[0])
			if (Number.isFinite(lw) && lw >= 0) state.lineWidth = lw
		} else if (fn === ops.setLineCap) {
			const c = Number(args[0])
			state.lineCap = c === 1 ? 'round' : c === 2 ? 'square' : 'butt'
		} else if (fn === ops.setLineJoin) {
			const j = Number(args[0])
			state.lineJoin = j === 1 ? 'round' : j === 2 ? 'bevel' : 'miter'
		} else if (ops.setMiterLimit !== undefined && fn === ops.setMiterLimit) {
			const ml = Number(args[0])
			if (Number.isFinite(ml) && ml > 0) state.miterLimit = ml
		} else if (fn === ops.setDash) {
			const arr = Array.isArray(args[0])
				? (args[0] as number[]).map(Number).filter(Number.isFinite)
				: []
			state.dashArray = arr
			state.dashOffset = Number(args[1]) || 0
		} else if (fn === ops.setFillRGBColor) {
			state.fillColor = normalizePdfColorArg(args)
		} else if (fn === ops.setStrokeRGBColor) {
			state.strokeColor = normalizePdfColorArg(args)
		} else if (
			ops.setFillCMYKColor !== undefined &&
			fn === ops.setFillCMYKColor &&
			args.length >= 4
		) {
			state.fillColor = cmykToHex(
				Number(args[0]) || 0,
				Number(args[1]) || 0,
				Number(args[2]) || 0,
				Number(args[3]) || 0
			)
		} else if (
			ops.setStrokeCMYKColor !== undefined &&
			fn === ops.setStrokeCMYKColor &&
			args.length >= 4
		) {
			state.strokeColor = cmykToHex(
				Number(args[0]) || 0,
				Number(args[1]) || 0,
				Number(args[2]) || 0,
				Number(args[3]) || 0
			)
		} else if (ops.setFillGray !== undefined && fn === ops.setFillGray) {
			const g = Number(args[0]) || 0
			state.fillColor = rgbToHex(g, g, g)
		} else if (ops.setStrokeGray !== undefined && fn === ops.setStrokeGray) {
			const g = Number(args[0]) || 0
			state.strokeColor = rgbToHex(g, g, g)
		} else if (ops.setFillTransparent !== undefined && fn === ops.setFillTransparent) {
			state.fillColor = null
		} else if (ops.setStrokeTransparent !== undefined && fn === ops.setStrokeTransparent) {
			state.strokeColor = null
		} else if (ops.setGState !== undefined && fn === ops.setGState && Array.isArray(args[0])) {
			for (const pair of args[0] as Array<[string, unknown]>) {
				const [k, v] = pair
				if (k === 'ca' && typeof v === 'number') state.fillOpacity = Math.max(0, Math.min(1, v))
				else if (k === 'CA' && typeof v === 'number')
					state.strokeOpacity = Math.max(0, Math.min(1, v))
				else if (k === 'LW' && typeof v === 'number') state.lineWidth = Math.max(0, v)
				else if (k === 'LC' && typeof v === 'number') {
					state.lineCap = v === 1 ? 'round' : v === 2 ? 'square' : 'butt'
				} else if (k === 'LJ' && typeof v === 'number') {
					state.lineJoin = v === 1 ? 'round' : v === 2 ? 'bevel' : 'miter'
				} else if (k === 'ML' && typeof v === 'number') state.miterLimit = v
				else if (k === 'BM') state.blendMode = mapPdfBlendMode(v)
			}
		} else if (ops.shadingFill !== undefined && fn === ops.shadingFill) {
			hadComplexShading = true
		} else if (ops.beginMarkedContentProps !== undefined && fn === ops.beginMarkedContentProps) {
			const tag = String(args[0] ?? '')
			const props = args[1] as { id?: string; ids?: string[]; name?: string } | undefined
			if (tag === 'OC' && props) {
				const ocgId = props.id ?? props.ids?.[0] ?? ''
				const info = ocgId && ocgMap ? ocgMap.get(ocgId) : undefined
				const layerName = info?.name?.trim() || props.name?.trim() || `Layer ${ocgStack.length + 1}`
				ocgStack.push({
					key: ocgId || layerName,
					name: layerName,
					visible: info ? info.visible : true
				})
			} else {
				// Push parent marker so endMarkedContent stays strictly balanced
				const top = ocgStack[ocgStack.length - 1]
				if (top) ocgStack.push({ ...top })
			}
		} else if (ops.endMarkedContent !== undefined && fn === ops.endMarkedContent) {
			if (ocgStack.length > 0) ocgStack.pop()
		} else if (fn === ops.constructPath) {
			const paintOp = Number(args[0])
			const dataWrap = args[1] as Array<ArrayLike<number>> | ArrayLike<number> | null | undefined
			const packed =
				Array.isArray(dataWrap) && dataWrap.length > 0 && typeof dataWrap[0] !== 'number'
					? (dataWrap[0] as ArrayLike<number>)
					: dataWrap && typeof (dataWrap as ArrayLike<number>).length === 'number'
						? (dataWrap as ArrayLike<number>)
						: null
			if (packed && packed.length > 0) {
				lastConstructedSubPaths = decodePackedDrawOpsToSubPaths(
					packed,
					state.ctm,
					cropOriginX,
					cropOriginY
				)
				const isEo =
					paintOp === ops.eoFill ||
					paintOp === ops.eoFillStroke ||
					paintOp === ops.closeEOFillStroke ||
					paintOp === ops.eoClip
				pushPaintedPath(paintOp, lastConstructedSubPaths, isEo)
			}
		} else if (ops.moveTo !== undefined && fn === ops.moveTo) {
			looseDrawOps.push(PDF_DRAW_OPS.moveTo, Number(args[0]) || 0, Number(args[1]) || 0)
		} else if (ops.lineTo !== undefined && fn === ops.lineTo) {
			looseDrawOps.push(PDF_DRAW_OPS.lineTo, Number(args[0]) || 0, Number(args[1]) || 0)
		} else if (ops.curveTo !== undefined && fn === ops.curveTo) {
			looseDrawOps.push(
				PDF_DRAW_OPS.curveTo,
				Number(args[0]) || 0,
				Number(args[1]) || 0,
				Number(args[2]) || 0,
				Number(args[3]) || 0,
				Number(args[4]) || 0,
				Number(args[5]) || 0
			)
		} else if (ops.rectangle !== undefined && fn === ops.rectangle) {
			const rx = Number(args[0]) || 0
			const ry = Number(args[1]) || 0
			const rw = Number(args[2]) || 0
			const rh = Number(args[3]) || 0
			looseDrawOps.push(
				PDF_DRAW_OPS.moveTo,
				rx,
				ry,
				PDF_DRAW_OPS.lineTo,
				rx + rw,
				ry,
				PDF_DRAW_OPS.lineTo,
				rx + rw,
				ry + rh,
				PDF_DRAW_OPS.lineTo,
				rx,
				ry + rh,
				PDF_DRAW_OPS.closePath
			)
		} else if (ops.closePath !== undefined && fn === ops.closePath) {
			looseDrawOps.push(PDF_DRAW_OPS.closePath)
		} else if (
			fn === ops.fill ||
			fn === ops.eoFill ||
			fn === ops.stroke ||
			fn === ops.closeStroke ||
			fn === ops.fillStroke ||
			fn === ops.eoFillStroke ||
			fn === ops.closeFillStroke ||
			fn === ops.closeEOFillStroke ||
			fn === ops.clip ||
			fn === ops.eoClip ||
			fn === ops.endPath
		) {
			const subPaths =
				looseDrawOps.length > 0
					? decodePackedDrawOpsToSubPaths(looseDrawOps, state.ctm, cropOriginX, cropOriginY)
					: lastConstructedSubPaths
			looseDrawOps = []
			const isEo =
				fn === ops.eoFill ||
				fn === ops.eoFillStroke ||
				fn === ops.closeEOFillStroke ||
				fn === ops.eoClip
			pushPaintedPath(fn, subPaths, isEo)
			if (fn === ops.endPath || fn !== ops.clip) {
				lastConstructedSubPaths = []
			}
		}
	}

	const layers: Layer[] = []
	let ocgLayerCount = 0
	for (let bIdx = 0; bIdx < bucketOrder.length; bIdx++) {
		const key = bucketOrder[bIdx]!
		const bucket = buckets.get(key)!
		if (bucket.nodes.length === 0) continue
		if (key.startsWith('ocg:')) ocgLayerCount++

		const root: VectorGroupNode = {
			type: 'group',
			id: makeId('vroot'),
			name: bucket.name,
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			transform: IDENTITY_MATRIX,
			children: bucket.nodes
		}
		const scene: VectorScene = {
			version: 1,
			viewBox: { x: 0, y: 0, width: Math.max(1, pageWidthPx), height: Math.max(1, pageHeightPx) },
			root,
			sourceKind: 'ai-svg'
		}
		const baseLayer: Layer = {
			id: makeId('vec'),
			name: bucket.name,
			kind: 'svg',
			visible: bucket.visible,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: Math.max(1, pageWidthPx),
			height: Math.max(1, pageHeightPx),
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: Number((0.48 - Math.min(0.3, bIdx * 0.015)).toFixed(3)),
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {},
			...syncVectorSceneLayerFields(scene)
		}
		layers.push(reframeVectorSceneLayer(baseLayer, scene, 4))
	}

	return {
		layers,
		stats: {
			pathCount: totalPathCount,
			ocgLayerCount,
			hadComplexShading,
			truncated
		}
	}
}
