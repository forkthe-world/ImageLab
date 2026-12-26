// Direct Synchronous Resolution-Independent Vector Renderer
// ---------------------------------------------------------
// Description: Synchronously renders any VectorScene (or frustum sub-rectangle at 400%-6400% zoom)
// directly via Path2D + exact Matrix2D (zero XML rebuild, zero async Image decode lag), draws
// 120 FPS Outline/Wireframe skeletons (Ctrl+Y), and provides Isolation hit-testing & node updates.

import type { BlendMode, VectorPathSpec } from '../types'
import {
	booleanMultiRings,
	extractPathSpecWorldRings,
	ringsToFittedVectorPath,
	type PolyRing
} from '../vectorBoolean'
import { isCurvedSegment } from '../vectorPath'
import {
	computePathTightBounds,
	computeVectorNodeBounds,
	primitiveNodeToPathSpec,
	type RectBounds
} from './bezierMath'
import { evaluateVectorBlendGroup } from './blendEngine'
import {
	expandGradientStopsWithMidpoints,
	renderFreeformGradientToCanvas,
	renderGradientMeshToCanvas
} from './gradientMesh'
import { buildIntertwineRenderPatches } from './intertwine'
import {
	applyMatrixToPoint,
	IDENTITY_MATRIX,
	invertMatrix,
	isIdentityMatrix,
	multiplyMatrix,
	rotateMatrix,
	scaleMatrix,
	translateMatrix
} from './matrix2d'
import {
	buildDashedSubPaths,
	buildMarkerSubPath,
	expandStrokeToPath,
	sampleSubPathWithArcLength
} from './strokeExpander'
import { applyVectorEffectsToPaths } from './vectorEffects'
import {
	applyEnvelopeToPath,
	applyEnvelopeToVectorNode,
	evaluateRepeatTransforms
} from './warpAndRepeat'
import type {
	Matrix2D,
	VectorAppearance,
	VectorFillEntry,
	VectorGradientMeshSpec,
	VectorGroupNode,
	VectorNode,
	VectorPaint,
	VectorPathNode,
	VectorRadialGradientPaint,
	VectorScene,
	VectorStrokeEntry
} from './vectorTypes'

export interface VectorSubRectUv {
	u0: number
	v0: number
	uSpan: number
	vSpan: number
}

const FULL_SUB_UV: VectorSubRectUv = { u0: 0, v0: 0, uSpan: 1, vSpan: 1 }

function blendModeToCanvasComposite(mode: BlendMode): GlobalCompositeOperation {
	switch (mode) {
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
		case 'color-dodge':
			return 'color-dodge'
		case 'color-burn':
			return 'color-burn'
		case 'hard-light':
			return 'hard-light'
		case 'soft-light':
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
			return 'source-over'
	}
}

export function buildPath2DFromSpec(spec: VectorPathSpec): Path2D {
	const p = new Path2D()
	for (const sp of spec.subPaths) {
		const n = sp.nodes.length
		if (n === 0) continue
		const first = sp.nodes[0]!
		p.moveTo(first.x, first.y)
		const segCount = sp.closed ? n : n - 1
		for (let i = 0; i < segCount; i++) {
			const a = sp.nodes[i]!
			const b = sp.nodes[(i + 1) % n]!
			if (isCurvedSegment(a, b)) {
				p.bezierCurveTo(a.x + a.outX, a.y + a.outY, b.x + b.inX, b.y + b.inY, b.x, b.y)
			} else {
				p.lineTo(b.x, b.y)
			}
		}
		if (sp.closed) p.closePath()
	}
	return p
}

function hexOrColorWithOpacity(color: string, opacity?: number): string {
	if (opacity === undefined || opacity >= 0.999) return color
	const a = Math.max(0, Math.min(1, opacity))
	const hex = color.trim()
	if (/^#[0-9a-f]{6}$/i.test(hex)) {
		const r = parseInt(hex.slice(1, 3), 16)
		const g = parseInt(hex.slice(3, 5), 16)
		const b = parseInt(hex.slice(5, 7), 16)
		return `rgba(${r}, ${g}, ${b}, ${a.toFixed(4)})`
	}
	if (/^#[0-9a-f]{3}$/i.test(hex)) {
		const r = parseInt(hex[1]! + hex[1]!, 16)
		const g = parseInt(hex[2]! + hex[2]!, 16)
		const b = parseInt(hex[3]! + hex[3]!, 16)
		return `rgba(${r}, ${g}, ${b}, ${a.toFixed(4)})`
	}
	return color
}

function resolveCanvasPaintStyle(
	ctx: CanvasRenderingContext2D,
	paint: VectorPaint,
	bounds: RectBounds | null
): string | CanvasGradient | null {
	if (paint.kind === 'none') return null
	if (paint.kind === 'solid') return paint.color
	const bx = bounds ? bounds.minX : 0
	const by = bounds ? bounds.minY : 0
	const bw = bounds ? Math.max(1e-4, bounds.maxX - bounds.minX) : 100
	const bh = bounds ? Math.max(1e-4, bounds.maxY - bounds.minY) : 100

	if (paint.kind === 'linear-gradient') {
		let x1 = paint.units === 'objectBoundingBox' ? bx + paint.x1 * bw : paint.x1
		let y1 = paint.units === 'objectBoundingBox' ? by + paint.y1 * bh : paint.y1
		let x2 = paint.units === 'objectBoundingBox' ? bx + paint.x2 * bw : paint.x2
		let y2 = paint.units === 'objectBoundingBox' ? by + paint.y2 * bh : paint.y2
		if (paint.transform && !isIdentityMatrix(paint.transform)) {
			if (paint.units === 'objectBoundingBox') {
				const p1 = applyMatrixToPoint(paint.transform, paint.x1, paint.y1)
				const p2 = applyMatrixToPoint(paint.transform, paint.x2, paint.y2)
				x1 = bx + p1.x * bw
				y1 = by + p1.y * bh
				x2 = bx + p2.x * bw
				y2 = by + p2.y * bh
			} else {
				const p1 = applyMatrixToPoint(paint.transform, x1, y1)
				const p2 = applyMatrixToPoint(paint.transform, x2, y2)
				x1 = p1.x
				y1 = p1.y
				x2 = p2.x
				y2 = p2.y
			}
		}
		const grad = ctx.createLinearGradient(x1, y1, x2, y2)
		for (const st of expandGradientStopsWithMidpoints(paint.stops)) {
			grad.addColorStop(
				Math.max(0, Math.min(1, st.offset)),
				hexOrColorWithOpacity(st.color, st.opacity)
			)
		}
		return grad
	}

	if (paint.kind === 'radial-gradient') {
		const isBbox = paint.units === 'objectBoundingBox'
		const cx = isBbox ? bx + paint.cx * bw : paint.cx
		const cy = isBbox ? by + paint.cy * bh : paint.cy
		const r = Math.max(1e-3, isBbox ? paint.r * Math.max(bw, bh) : paint.r)
		const fx = paint.fx !== undefined ? (isBbox ? bx + paint.fx * bw : paint.fx) : cx
		const fy = paint.fy !== undefined ? (isBbox ? by + paint.fy * bh : paint.fy) : cy
		const grad = ctx.createRadialGradient(fx, fy, 0, cx, cy, r)
		for (const st of expandGradientStopsWithMidpoints(paint.stops)) {
			grad.addColorStop(
				Math.max(0, Math.min(1, st.offset)),
				hexOrColorWithOpacity(st.color, st.opacity)
			)
		}
		return grad
	}

	if (paint.kind === 'conic-gradient' && typeof ctx.createConicGradient === 'function') {
		const isBbox = paint.units === 'objectBoundingBox'
		const cx = isBbox ? bx + paint.cx * bw : paint.cx
		const cy = isBbox ? by + paint.cy * bh : paint.cy
		const grad = ctx.createConicGradient((paint.angleDeg * Math.PI) / 180, cx, cy)
		for (const st of expandGradientStopsWithMidpoints(paint.stops)) {
			grad.addColorStop(
				Math.max(0, Math.min(1, st.offset)),
				hexOrColorWithOpacity(st.color, st.opacity)
			)
		}
		return grad
	}

	return null
}

const compoundGroupCache = new WeakMap<
	VectorGroupNode,
	{
		spec: VectorPathSpec
		p2d: Path2D
		appearance: Extract<VectorNode, { type: 'path' }>['appearance']
	} | null
>()

function collectGroupChildWorldRings(node: VectorNode, parentMat: Matrix2D, out: PolyRing[]): void {
	if (!node.visible) return
	const m = multiplyMatrix(parentMat, node.transform)
	if (node.type === 'group') {
		let acc: PolyRing[] = []
		for (const ch of node.children) {
			const cr: PolyRing[] = []
			collectGroupChildWorldRings(ch, m, cr)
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

function getFirstVisibleAppearance(
	node: VectorNode
): Extract<VectorNode, { type: 'path' }>['appearance'] | null {
	if (!node.visible) return null
	if (node.type === 'group') {
		for (const ch of node.children) {
			const a = getFirstVisibleAppearance(ch)
			if (a) return a
		}
		return null
	}
	return node.appearance
}

function resolveCompoundGroupCache(group: VectorGroupNode) {
	if (compoundGroupCache.has(group)) return compoundGroupCache.get(group) ?? null
	if (!group.compoundOp) return null
	const visChildren = group.children.filter((c) => c.visible)
	if (visChildren.length === 0) {
		compoundGroupCache.set(group, null)
		return null
	}
	let acc: PolyRing[] = []
	for (const ch of visChildren) {
		const cr: PolyRing[] = []
		collectGroupChildWorldRings(ch, IDENTITY_MATRIX, cr)
		if (cr.length === 0) continue
		acc = acc.length === 0 ? cr : booleanMultiRings(acc, cr, group.compoundOp)
	}
	if (acc.length === 0) {
		compoundGroupCache.set(group, null)
		return null
	}
	// Keep coordinates in group-local space directly (zero shift)
	const fitted = ringsToFittedVectorPath(acc, 0)
	if (!fitted) {
		compoundGroupCache.set(group, null)
		return null
	}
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
	const appearance = getFirstVisibleAppearance(visChildren[0]!) ?? {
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
	const result = {
		spec: localSpec,
		p2d: buildPath2DFromSpec(localSpec),
		appearance
	}
	compoundGroupCache.set(group, result)
	return result
}

function buildClipPathForNode(
	ctx: CanvasRenderingContext2D,
	clipNode: VectorNode,
	parentMat: Matrix2D
): boolean {
	if (clipNode.type === 'text') return false
	const cm = multiplyMatrix(parentMat, clipNode.transform)
	ctx.setTransform(cm[0], cm[1], cm[2], cm[3], cm[4], cm[5])
	let ok = false
	if (clipNode.type === 'group') {
		const merged = resolveCompoundGroupCache({
			...clipNode,
			compoundOp: clipNode.compoundOp ?? 'unite'
		})
		if (merged) {
			ctx.clip(merged.p2d, merged.spec.fillRule ?? 'evenodd')
			ok = true
		}
	} else {
		const spec = clipNode.type === 'path' ? clipNode.path : primitiveNodeToPathSpec(clipNode)
		ctx.clip(buildPath2DFromSpec(spec), spec.fillRule ?? 'nonzero')
		ok = true
	}
	ctx.setTransform(
		parentMat[0],
		parentMat[1],
		parentMat[2],
		parentMat[3],
		parentMat[4],
		parentMat[5]
	)
	return ok
}

function resolveOrderedAppearanceItems(
	appearance: VectorAppearance
): Array<{ kind: 'fill'; entry: VectorFillEntry } | { kind: 'stroke'; entry: VectorStrokeEntry }> {
	if (!appearance.order || appearance.order.length === 0) {
		return [
			...appearance.fills.map((entry) => ({ kind: 'fill' as const, entry })),
			...appearance.strokes.map((entry) => ({ kind: 'stroke' as const, entry }))
		]
	}
	const fillMap = new Map(appearance.fills.map((f) => [f.id, f]))
	const strokeMap = new Map(appearance.strokes.map((s) => [s.id, s]))
	const seen = new Set<string>()
	const out: Array<
		{ kind: 'fill'; entry: VectorFillEntry } | { kind: 'stroke'; entry: VectorStrokeEntry }
	> = []
	for (const id of appearance.order) {
		const f = fillMap.get(id)
		if (f) {
			out.push({ kind: 'fill', entry: f })
			seen.add(id)
			continue
		}
		const s = strokeMap.get(id)
		if (s) {
			out.push({ kind: 'stroke', entry: s })
			seen.add(id)
		}
	}
	for (const f of appearance.fills) {
		if (!seen.has(f.id)) out.push({ kind: 'fill', entry: f })
	}
	for (const s of appearance.strokes) {
		if (!seen.has(s.id)) out.push({ kind: 'stroke', entry: s })
	}
	return out
}

function drawStrokeMarkersToCtx(
	ctx: CanvasRenderingContext2D,
	pathSpec: VectorPathSpec,
	s: VectorStrokeEntry,
	style: string | CanvasGradient,
	nodeOpacity: number
): void {
	const hasStart = Boolean(s.startMarker && s.startMarker !== 'none')
	const hasEnd = Boolean(s.endMarker && s.endMarker !== 'none')
	if (!hasStart && !hasEnd) return
	const markerSubs = []
	for (const sp of pathSpec.subPaths) {
		const sampled = sampleSubPathWithArcLength(sp, 3.0)
		if (sampled.points.length < 2) continue
		if (hasStart) {
			const a = sampled.points[0]!
			const b = sampled.points[1]!
			const mkr = buildMarkerSubPath(a.x, a.y, a.x - b.x, a.y - b.y, s.startMarker!, s.width)
			if (mkr) markerSubs.push(mkr)
		}
		if (hasEnd) {
			const a = sampled.points[sampled.points.length - 2]!
			const b = sampled.points[sampled.points.length - 1]!
			const mkr = buildMarkerSubPath(b.x, b.y, b.x - a.x, b.y - a.y, s.endMarker!, s.width)
			if (mkr) markerSubs.push(mkr)
		}
	}
	if (markerSubs.length === 0) return
	ctx.save()
	ctx.globalAlpha = Math.max(0, Math.min(1, nodeOpacity * s.opacity))
	ctx.globalCompositeOperation = blendModeToCanvasComposite(s.blendMode)
	ctx.fillStyle = style
	ctx.fill(buildPath2DFromSpec({ subPaths: markerSubs, fillRule: 'nonzero' }), 'nonzero')
	ctx.restore()
}

const blendGroupCache = new WeakMap<VectorGroupNode, VectorPathNode[]>()
const envelopeGroupCache = new WeakMap<VectorGroupNode, VectorNode>()

function resolveBlendGroupCache(group: VectorGroupNode): VectorPathNode[] {
	const hit = blendGroupCache.get(group)
	if (hit) return hit
	const evaluated = evaluateVectorBlendGroup(group)
	blendGroupCache.set(group, evaluated)
	return evaluated
}

function resolveEnvelopeGroupCache(group: VectorGroupNode): VectorNode {
	const hit = envelopeGroupCache.get(group)
	if (hit) return hit
	const bounds = computeVectorNodeBounds({
		...group,
		envelope: undefined,
		transform: IDENTITY_MATRIX
	}) ?? {
		minX: 0,
		minY: 0,
		maxX: 100,
		maxY: 100
	}
	const warped = applyEnvelopeToVectorNode(
		{ ...group, envelope: undefined, transform: IDENTITY_MATRIX },
		bounds,
		group.envelope!
	)
	envelopeGroupCache.set(group, warped)
	return warped
}

function drawEllipticalRadialGradientFill(
	ctx: CanvasRenderingContext2D,
	paint: VectorRadialGradientPaint,
	bounds: RectBounds,
	clipPath: Path2D,
	fillRule: CanvasFillRule
): void {
	const bw = Math.max(1e-4, bounds.maxX - bounds.minX)
	const bh = Math.max(1e-4, bounds.maxY - bounds.minY)
	const isBbox = paint.units === 'objectBoundingBox'
	const cx = isBbox ? bounds.minX + paint.cx * bw : paint.cx
	const cy = isBbox ? bounds.minY + paint.cy * bh : paint.cy
	const r = Math.max(1e-3, isBbox ? paint.r * Math.max(bw, bh) : paint.r)
	const fx = paint.fx !== undefined ? (isBbox ? bounds.minX + paint.fx * bw : paint.fx) : cx
	const fy = paint.fy !== undefined ? (isBbox ? bounds.minY + paint.fy * bh : paint.fy) : cy
	const aspect = Math.max(0.1, Math.min(10, paint.aspectRatio ?? 1))
	const angDeg = paint.angleDeg ?? 0

	ctx.save()
	ctx.clip(clipPath, fillRule)
	// Transform gradient space around (cx, cy) while clipPath remains crisp in original coordinates
	const gMat = multiplyMatrix(
		multiplyMatrix(translateMatrix(cx, cy), rotateMatrix(angDeg)),
		scaleMatrix(1, aspect)
	)
	const invG = invertMatrix(gMat) ?? IDENTITY_MATRIX
	const localF = applyMatrixToPoint(invG, fx, fy)
	ctx.transform(gMat[0], gMat[1], gMat[2], gMat[3], gMat[4], gMat[5])
	const grad = ctx.createRadialGradient(localF.x, localF.y, 0, 0, 0, r)
	for (const st of expandGradientStopsWithMidpoints(paint.stops)) {
		grad.addColorStop(
			Math.max(0, Math.min(1, st.offset)),
			hexOrColorWithOpacity(st.color, st.opacity)
		)
	}
	const span = (Math.max(bw, bh, r) * 4) / Math.min(1, aspect)
	ctx.fillStyle = grad
	ctx.fillRect(-span, -span, span * 2, span * 2)
	ctx.restore()
}

function drawStyledPathToCtx(
	ctx: CanvasRenderingContext2D,
	pathSpec: VectorPathSpec,
	p2d: Path2D,
	appearance: Extract<VectorNode, { type: 'path' }>['appearance'],
	nodeOpacity: number,
	m: Matrix2D,
	outW: number,
	outH: number,
	mesh?: VectorGradientMeshSpec
): void {
	// Live Repeater on single vector shape/path
	if (appearance.repeat) {
		const repBounds = computePathTightBounds(pathSpec, IDENTITY_MATRIX) ?? {
			minX: 0,
			minY: 0,
			maxX: 100,
			maxY: 100
		}
		const mats = evaluateRepeatTransforms(repBounds, appearance.repeat)
		const innerApp: VectorAppearance = { ...appearance, repeat: undefined }
		for (const rm of mats) {
			const cm = multiplyMatrix(m, rm)
			ctx.save()
			ctx.setTransform(cm[0], cm[1], cm[2], cm[3], cm[4], cm[5])
			drawStyledPathToCtx(ctx, pathSpec, p2d, innerApp, nodeOpacity, cm, outW, outH, mesh)
			ctx.restore()
		}
		return
	}

	// Non-destructive Envelope Distort / Warp on single vector path
	let baseSpec = pathSpec
	let baseP2d = p2d
	if (appearance.envelope?.enabled) {
		const envBounds = computePathTightBounds(pathSpec, IDENTITY_MATRIX)
		if (envBounds) {
			baseSpec = applyEnvelopeToPath(pathSpec, envBounds, appearance.envelope)
			baseP2d = buildPath2DFromSpec(baseSpec)
		}
	}

	const hasEffects = Boolean(appearance.effects?.some((fx) => fx.enabled))
	const effectivePaths = hasEffects
		? applyVectorEffectsToPaths(baseSpec, appearance.effects)
		: [baseSpec]
	const items = resolveOrderedAppearanceItems(appearance)

	for (let pi = 0; pi < effectivePaths.length; pi++) {
		const curSpec = effectivePaths[pi]!
		const curP2d = !hasEffects && pi === 0 ? baseP2d : buildPath2DFromSpec(curSpec)
		const fillRule: CanvasFillRule = curSpec.fillRule === 'evenodd' ? 'evenodd' : 'nonzero'
		const localBounds = computePathTightBounds(curSpec, IDENTITY_MATRIX)

		// Gradient Mesh renders seamlessly inside the shape silhouette before strokes
		if (mesh && pi === 0) {
			ctx.save()
			ctx.globalAlpha = Math.max(0, Math.min(1, nodeOpacity))
			renderGradientMeshToCanvas(ctx, mesh, curP2d, fillRule, localBounds)
			ctx.restore()
		}

		for (const item of items) {
			if (item.kind === 'fill') {
				if (mesh && pi === 0) continue
				const f = item.entry
				if (!f.visible || f.opacity <= 0.001) continue
				if (f.paint.kind === 'freeform-gradient') {
					const fb = localBounds ?? { minX: 0, minY: 0, maxX: 100, maxY: 100 }
					ctx.save()
					ctx.globalAlpha = Math.max(0, Math.min(1, nodeOpacity * f.opacity))
					ctx.globalCompositeOperation = blendModeToCanvasComposite(f.blendMode)
					renderFreeformGradientToCanvas(ctx, f.paint, fb, curP2d, fillRule)
					ctx.restore()
					continue
				}
				if (
					f.paint.kind === 'radial-gradient' &&
					localBounds &&
					(Math.abs((f.paint.aspectRatio ?? 1) - 1) > 0.01 || Math.abs(f.paint.angleDeg ?? 0) > 0.1)
				) {
					ctx.save()
					ctx.globalAlpha = Math.max(0, Math.min(1, nodeOpacity * f.opacity))
					ctx.globalCompositeOperation = blendModeToCanvasComposite(f.blendMode)
					drawEllipticalRadialGradientFill(ctx, f.paint, localBounds, curP2d, fillRule)
					ctx.restore()
					continue
				}
				const style = resolveCanvasPaintStyle(ctx, f.paint, localBounds)
				if (!style) continue
				ctx.save()
				ctx.globalAlpha = Math.max(0, Math.min(1, nodeOpacity * f.opacity))
				ctx.globalCompositeOperation = blendModeToCanvasComposite(f.blendMode)
				ctx.fillStyle = style
				ctx.fill(curP2d, fillRule)
				ctx.restore()
				continue
			}

			const s = item.entry
			if (!s.visible || s.width <= 0 || s.opacity <= 0.001) continue
			const style = resolveCanvasPaintStyle(ctx, s.paint, localBounds)
			if (!style) continue

			// Variable-width profile or Calligraphic/Art/Pattern/Scatter Vector Brush -> exact filled ribbon!
			if (
				(s.widthProfile && s.widthProfile.length > 0) ||
				(s.brush && s.brush.kind !== 'uniform')
			) {
				const expanded = expandStrokeToPath(curSpec, s)
				if (expanded.subPaths.length > 0) {
					ctx.save()
					ctx.globalAlpha = Math.max(0, Math.min(1, nodeOpacity * s.opacity))
					ctx.globalCompositeOperation = blendModeToCanvasComposite(s.blendMode)
					ctx.fillStyle = style
					ctx.fill(
						buildPath2DFromSpec(expanded),
						expanded.fillRule === 'evenodd' ? 'evenodd' : 'nonzero'
					)
					ctx.restore()
				}
				continue
			}

			// Corner-aligned dashes: split corner-to-corner spans so corners land symmetrically on dashes!
			const useCornerDashes = Boolean(s.dashAlignToCorners && s.dashArray?.length)
			const strokeP2d = useCornerDashes
				? buildPath2DFromSpec({
						subPaths: curSpec.subPaths.flatMap((sp) =>
							buildDashedSubPaths(sp, s.dashArray!, s.dashOffset ?? 0, true)
						),
						fillRule: curSpec.fillRule
					})
				: curP2d

			if (s.align === 'outside') {
				const scratch = document.createElement('canvas')
				scratch.width = outW
				scratch.height = outH
				const sctx = scratch.getContext('2d')
				if (sctx) {
					sctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5])
					const scratchStyle = resolveCanvasPaintStyle(sctx, s.paint, localBounds)
					if (scratchStyle) {
						sctx.strokeStyle = scratchStyle
						sctx.lineWidth = s.width * 2
						sctx.lineCap = s.cap
						sctx.lineJoin = s.join
						sctx.miterLimit = s.miterLimit
						if (!useCornerDashes && s.dashArray?.length) {
							sctx.setLineDash(s.dashArray)
							sctx.lineDashOffset = s.dashOffset ?? 0
						}
						sctx.stroke(strokeP2d)
						sctx.globalCompositeOperation = 'destination-out'
						sctx.fillStyle = '#000000'
						sctx.fill(curP2d, fillRule)
						ctx.save()
						ctx.setTransform(1, 0, 0, 1, 0, 0)
						ctx.globalAlpha = Math.max(0, Math.min(1, nodeOpacity * s.opacity))
						ctx.globalCompositeOperation = blendModeToCanvasComposite(s.blendMode)
						ctx.drawImage(scratch, 0, 0)
						ctx.restore()
					}
				}
				drawStrokeMarkersToCtx(ctx, curSpec, s, style, nodeOpacity)
				continue
			}
			ctx.save()
			ctx.globalAlpha = Math.max(0, Math.min(1, nodeOpacity * s.opacity))
			ctx.globalCompositeOperation = blendModeToCanvasComposite(s.blendMode)
			ctx.strokeStyle = style
			ctx.lineCap = s.cap
			ctx.lineJoin = s.join
			ctx.miterLimit = s.miterLimit
			if (!useCornerDashes && s.dashArray?.length) {
				ctx.setLineDash(s.dashArray)
				ctx.lineDashOffset = s.dashOffset ?? 0
			}
			if (s.align === 'inside') {
				ctx.clip(curP2d, fillRule)
				ctx.lineWidth = s.width * 2
			} else {
				ctx.lineWidth = s.width
			}
			ctx.stroke(strokeP2d)
			ctx.restore()
			drawStrokeMarkersToCtx(ctx, curSpec, s, style, nodeOpacity)
		}
	}
}

function drawVectorNodeToCtx(
	ctx: CanvasRenderingContext2D,
	node: VectorNode,
	baseTransform: Matrix2D,
	outW: number,
	outH: number
): void {
	if (!node.visible || node.opacity <= 0.001) return

	// Group opacity isolation when a group has opacity < 1 or non-normal blend mode
	if (node.type === 'group' && (node.opacity < 0.999 || node.blendMode !== 'normal')) {
		const scratch = document.createElement('canvas')
		scratch.width = outW
		scratch.height = outH
		const sctx = scratch.getContext('2d')
		if (!sctx) return
		const localMat = multiplyMatrix(baseTransform, node.transform)
		sctx.save()
		if (node.clipPath) {
			sctx.setTransform(
				localMat[0],
				localMat[1],
				localMat[2],
				localMat[3],
				localMat[4],
				localMat[5]
			)
			sctx.clip(buildPath2DFromSpec(node.clipPath), node.clipPath.fillRule ?? 'nonzero')
		}
		drawVectorNodeToCtx(
			sctx,
			{ ...node, opacity: 1, blendMode: 'normal', clipPath: undefined },
			baseTransform,
			outW,
			outH
		)
		sctx.restore()

		ctx.save()
		ctx.setTransform(1, 0, 0, 1, 0, 0)
		ctx.globalAlpha = Math.max(0, Math.min(1, node.opacity))
		ctx.globalCompositeOperation = blendModeToCanvasComposite(node.blendMode)
		ctx.drawImage(scratch, 0, 0)
		ctx.restore()
		return
	}

	const m = multiplyMatrix(baseTransform, node.transform)

	ctx.save()
	ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5])
	if (node.clipPath) {
		ctx.clip(buildPath2DFromSpec(node.clipPath), node.clipPath.fillRule ?? 'nonzero')
	}

	if (node.type === 'group') {
		// 0a. Live Group Repeater (Radial / Grid / Mirror)
		if (node.repeat) {
			const gBounds = computeVectorNodeBounds({
				...node,
				repeat: undefined,
				transform: IDENTITY_MATRIX
			}) ?? {
				minX: 0,
				minY: 0,
				maxX: 100,
				maxY: 100
			}
			const mats = evaluateRepeatTransforms(gBounds, node.repeat)
			const baseGroup: VectorGroupNode = { ...node, repeat: undefined, transform: IDENTITY_MATRIX }
			for (const rm of mats) {
				drawVectorNodeToCtx(ctx, baseGroup, multiplyMatrix(m, rm), outW, outH)
			}
			ctx.restore()
			return
		}
		// 0b. Live Group Envelope Distort (Arc, Flag, Wave, Custom Mesh)
		if (node.envelope?.enabled) {
			const warped = resolveEnvelopeGroupCache(node)
			drawVectorNodeToCtx(ctx, warped, m, outW, outH)
			ctx.restore()
			return
		}
		// 0c. Live Blend / Step Repeater along Spine (Phase 4)
		if (node.blendSpec && node.children.length >= 2) {
			const steps = resolveBlendGroupCache(node)
			for (const st of steps) {
				drawVectorNodeToCtx(ctx, st, m, outW, outH)
			}
			ctx.restore()
			return
		}
		// 1. Live non-destructive Compound Shape (Alt+Click Pathfinder)
		if (node.compoundOp && node.children.length >= 2) {
			const cached = resolveCompoundGroupCache(node)
			if (cached) {
				drawStyledPathToCtx(
					ctx,
					cached.spec,
					cached.p2d,
					cached.appearance,
					node.opacity,
					m,
					outW,
					outH
				)
			}
			ctx.restore()
			return
		}
		// 2. Vector Clipping Group (Ctrl+7): topmost visible child clips all siblings beneath it!
		if (node.isClippingGroup && node.children.length >= 2) {
			const maskNode = node.children[node.children.length - 1]!
			const clippedChildren = node.children.slice(0, -1)
			ctx.save()
			const clipped = buildClipPathForNode(ctx, maskNode, m)
			if (clipped) {
				for (const ch of clippedChildren) {
					drawVectorNodeToCtx(ctx, ch, m, outW, outH)
				}
			}
			ctx.restore()
			ctx.restore()
			return
		}
		for (const ch of node.children) {
			drawVectorNodeToCtx(ctx, ch, m, outW, outH)
		}
		// 3. Non-Destructive Intertwine over/under crossing patches
		if (node.intertwine?.enabled && node.intertwine.zones.length > 0 && node.children.length >= 2) {
			const patches = buildIntertwineRenderPatches(node)
			if (patches.length > 0) {
				const byId = new Map(node.children.map((ch) => [ch.id, ch]))
				for (const patch of patches) {
					ctx.save()
					ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5])
					ctx.clip(buildPath2DFromSpec(patch.clipSpec), patch.clipSpec.fillRule ?? 'evenodd')
					for (const cid of patch.childIds) {
						const ch = byId.get(cid)
						if (ch) drawVectorNodeToCtx(ctx, ch, m, outW, outH)
					}
					ctx.restore()
				}
			}
		}
		ctx.restore()
		return
	}

	if (node.type === 'text') {
		ctx.font = `${node.italic ? 'italic ' : ''}${node.fontWeight} ${node.fontSize}px ${node.fontFamily}`
		ctx.textAlign = node.align
		ctx.textBaseline = 'alphabetic'
		const lines = node.text.split(/\r?\n/)
		const step = node.fontSize * (node.lineHeight || 1.15)
		const bounds: RectBounds = {
			minX: node.x,
			minY: node.y - node.fontSize,
			maxX: node.x + Math.max(node.fontSize * node.text.length * 0.6, node.fontSize),
			maxY: node.y + step * Math.max(0, lines.length - 1)
		}
		for (const f of node.appearance.fills) {
			if (!f.visible || f.opacity <= 0.001) continue
			const style = resolveCanvasPaintStyle(ctx, f.paint, bounds)
			if (!style) continue
			ctx.save()
			ctx.globalAlpha = Math.max(0, Math.min(1, node.opacity * f.opacity))
			ctx.globalCompositeOperation = blendModeToCanvasComposite(f.blendMode)
			ctx.fillStyle = style
			for (let i = 0; i < lines.length; i++) {
				ctx.fillText(lines[i] ?? '', node.x, node.y + i * step)
			}
			ctx.restore()
		}
		for (const s of node.appearance.strokes) {
			if (!s.visible || s.width <= 0 || s.opacity <= 0.001) continue
			const style = resolveCanvasPaintStyle(ctx, s.paint, bounds)
			if (!style) continue
			ctx.save()
			ctx.globalAlpha = Math.max(0, Math.min(1, node.opacity * s.opacity))
			ctx.globalCompositeOperation = blendModeToCanvasComposite(s.blendMode)
			ctx.strokeStyle = style
			ctx.lineWidth = s.width
			ctx.lineCap = s.cap
			ctx.lineJoin = s.join
			ctx.miterLimit = s.miterLimit
			for (let i = 0; i < lines.length; i++) {
				ctx.strokeText(lines[i] ?? '', node.x, node.y + i * step)
			}
			ctx.restore()
		}
		ctx.restore()
		return
	}

	const pathSpec = node.type === 'path' ? node.path : primitiveNodeToPathSpec(node)
	const p2d = buildPath2DFromSpec(pathSpec)
	drawStyledPathToCtx(
		ctx,
		pathSpec,
		p2d,
		node.appearance,
		node.opacity,
		m,
		outW,
		outH,
		node.type === 'path' ? node.mesh : undefined
	)

	ctx.restore()
}

/**
 * Synchronously rasterizes a per-layer `VectorPathSpec` mask (in layer-local `0..layerW, 0..layerH`
 * coordinates) at exact viewport frustum pixel resolution (`subUv`), supporting inversion and
 * smooth feather blur. Output is opaque grayscale RGB (`#ffffff` = revealed, `#000000` = hidden).
 */
export function renderVectorMaskToCanvas(
	vectorMask: VectorPathSpec,
	layerWidth: number,
	layerHeight: number,
	outWidth: number,
	outHeight: number,
	subUv: VectorSubRectUv = FULL_SUB_UV,
	opts?: { inverted?: boolean; featherPx?: number }
): HTMLCanvasElement {
	const w = Math.max(1, Math.round(outWidth))
	const h = Math.max(1, Math.round(outHeight))
	const canvas = document.createElement('canvas')
	canvas.width = w
	canvas.height = h
	const ctx = canvas.getContext('2d')
	if (!ctx) return canvas

	const inverted = Boolean(opts?.inverted)
	const lw = Math.max(1, layerWidth)
	const lh = Math.max(1, layerHeight)
	const subX = subUv.u0 * lw
	const subY = subUv.v0 * lh
	const subW = Math.max(1e-4, subUv.uSpan * lw)
	const subH = Math.max(1e-4, subUv.vSpan * lh)
	const sx = w / subW
	const sy = h / subH

	ctx.setTransform(1, 0, 0, 1, 0, 0)
	ctx.fillStyle = inverted ? '#ffffff' : '#000000'
	ctx.fillRect(0, 0, w, h)

	const feather = Math.max(0, opts?.featherPx ?? 0)
	ctx.save()
	if (feather > 0.15) {
		const scaledFeather = feather * Math.sqrt(sx * sy)
		ctx.filter = `blur(${Math.min(96, scaledFeather).toFixed(2)}px)`
	}
	ctx.setTransform(sx, 0, 0, sy, -subX * sx, -subY * sy)
	ctx.fillStyle = inverted ? '#000000' : '#ffffff'
	const fillRule: CanvasFillRule = vectorMask.fillRule === 'evenodd' ? 'evenodd' : 'nonzero'
	ctx.fill(buildPath2DFromSpec(vectorMask), fillRule)
	ctx.restore()
	return canvas
}

/**
 * Synchronously renders a `VectorScene` (or a zoomed layer-local sub-rectangle `subUv`)
 * into an HTMLCanvasElement at exact requested pixel resolution — zero async Image decode!
 */
export function renderVectorSceneToCanvas(
	scene: VectorScene,
	outWidth: number,
	outHeight: number,
	subUv: VectorSubRectUv = FULL_SUB_UV,
	reuseCanvas?: HTMLCanvasElement | null
): HTMLCanvasElement {
	const w = Math.max(1, Math.round(outWidth))
	const h = Math.max(1, Math.round(outHeight))
	const canvas = reuseCanvas ?? document.createElement('canvas')
	if (canvas.width !== w || canvas.height !== h) {
		canvas.width = w
		canvas.height = h
	}
	const ctx = canvas.getContext('2d')
	if (!ctx) return canvas
	ctx.setTransform(1, 0, 0, 1, 0, 0)
	ctx.clearRect(0, 0, w, h)

	const vbW = Math.max(1e-4, scene.viewBox.width)
	const vbH = Math.max(1e-4, scene.viewBox.height)
	const subX = scene.viewBox.x + subUv.u0 * vbW
	const subY = scene.viewBox.y + subUv.v0 * vbH
	const subW = Math.max(1e-4, subUv.uSpan * vbW)
	const subH = Math.max(1e-4, subUv.vSpan * vbH)
	const sx = w / subW
	const sy = h / subH
	const baseMat: Matrix2D = [sx, 0, 0, sy, -subX * sx, -subY * sy]

	drawVectorNodeToCtx(ctx, scene.root, baseMat, w, h)
	return canvas
}

/**
 * Draws crisp 1px wireframe skeletons of a `VectorScene` directly onto the 120 FPS overlay
 * canvas (used for Outline View `Ctrl+Y` and Isolation Mode selected child highlights).
 */
export function drawVectorSceneOutline(
	ctx: CanvasRenderingContext2D,
	scene: VectorScene,
	sceneToScreen: Matrix2D,
	opts?: {
		strokeColor?: string
		selectedStrokeColor?: string
		selectedNodeIds?: ReadonlySet<string>
		lineWidth?: number
		onlyNodeIds?: ReadonlySet<string>
	}
): void {
	const defaultCol = opts?.strokeColor ?? '#201815'
	const selCol = opts?.selectedStrokeColor ?? '#c4681e'
	const lw = opts?.lineWidth ?? 1

	const walk = (node: VectorNode, parentMat: Matrix2D, ancestorMatched: boolean) => {
		if (!node.visible) return
		const m = multiplyMatrix(parentMat, node.transform)
		const matchedHere = ancestorMatched || Boolean(opts?.onlyNodeIds?.has(node.id))
		if (node.type === 'group') {
			for (const ch of node.children) walk(ch, m, matchedHere)
			return
		}
		if (opts?.onlyNodeIds && !matchedHere) return
		const isSel = matchedHere || Boolean(opts?.selectedNodeIds?.has(node.id))
		ctx.save()
		ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5])
		// Keep hairline visually 1px regardless of zoom scale
		const scaleEst = Math.sqrt(Math.max(1e-8, Math.hypot(m[0], m[1]) * Math.hypot(m[2], m[3])))
		ctx.lineWidth = (isSel ? lw * 1.75 : lw) / scaleEst
		ctx.strokeStyle = isSel ? selCol : defaultCol
		if (node.type === 'text') {
			ctx.font = `${node.italic ? 'italic ' : ''}${node.fontWeight} ${node.fontSize}px ${node.fontFamily}`
			ctx.textAlign = node.align
			ctx.textBaseline = 'alphabetic'
			ctx.strokeText(node.text, node.x, node.y)
		} else {
			const spec = node.type === 'path' ? node.path : primitiveNodeToPathSpec(node)
			ctx.stroke(buildPath2DFromSpec(spec))
		}
		ctx.restore()
	}

	walk(scene.root, sceneToScreen, false)
}

// ---------------------------------------------------------------------------
// Scene Tree Inspection, Isolation Navigation & Immutable Node Updates
// ---------------------------------------------------------------------------

export function findVectorNodeById(
	root: VectorNode,
	nodeId: string
): { node: VectorNode; worldMatrix: Matrix2D; ancestorGroupIds: string[] } | null {
	const walk = (
		cur: VectorNode,
		parentMat: Matrix2D,
		ancestors: string[]
	): { node: VectorNode; worldMatrix: Matrix2D; ancestorGroupIds: string[] } | null => {
		const m = multiplyMatrix(parentMat, cur.transform)
		if (cur.id === nodeId) {
			return { node: cur, worldMatrix: m, ancestorGroupIds: ancestors }
		}
		if (cur.type === 'group') {
			const nextAnc = cur === root ? ancestors : [...ancestors, cur.id]
			for (const ch of cur.children) {
				const found = walk(ch, m, nextAnc)
				if (found) return found
			}
		}
		return null
	}
	return walk(root, IDENTITY_MATRIX, [])
}

export function resolveIsolatedGroupScope(
	scene: VectorScene,
	groupPath: readonly string[]
): { group: VectorGroupNode; worldMatrix: Matrix2D; labels: { id: string; name: string }[] } {
	let cur: VectorGroupNode = scene.root
	let mat: Matrix2D = scene.root.transform
	const labels: { id: string; name: string }[] = []
	for (const gid of groupPath) {
		const next = cur.children.find((c): c is VectorGroupNode => c.type === 'group' && c.id === gid)
		if (!next) break
		mat = multiplyMatrix(mat, next.transform)
		cur = next
		labels.push({ id: cur.id, name: cur.name })
	}
	return { group: cur, worldMatrix: mat, labels }
}

/**
 * Hit-tests direct children of the active isolated group scope at a scene-space point `(sx, sy)`.
 * Returns the topmost hit child node (path, primitive, text, or nested group).
 */
export function hitTestVectorSceneChildAt(
	scene: VectorScene,
	groupPath: readonly string[],
	sx: number,
	sy: number,
	tolerancePx = 4,
	outlineOnly = false,
	deepLeaf = false
): VectorNode | null {
	const { group, worldMatrix } = resolveIsolatedGroupScope(scene, groupPath)
	const offscreen =
		typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null

	const hitLeafInNode = (node: VectorNode, parentMat: Matrix2D): VectorNode | null => {
		if (!node.visible || node.locked) return null
		const m = multiplyMatrix(parentMat, node.transform)
		if (node.type === 'group') {
			for (let i = node.children.length - 1; i >= 0; i--) {
				const found = hitLeafInNode(node.children[i]!, m)
				if (found) return found
			}
			return null
		}
		const inv = invertMatrix(m)
		if (!inv) return null
		const localPt = applyMatrixToPoint(inv, sx, sy)
		const bounds = computeVectorNodeBounds(node, IDENTITY_MATRIX)
		if (bounds) {
			const pad = tolerancePx
			if (
				localPt.x < bounds.minX - pad ||
				localPt.x > bounds.maxX + pad ||
				localPt.y < bounds.minY - pad ||
				localPt.y > bounds.maxY + pad
			) {
				return null
			}
		}
		if (node.type === 'text') return node
		if (offscreen) {
			const spec = node.type === 'path' ? node.path : primitiveNodeToPathSpec(node)
			const p2d = buildPath2DFromSpec(spec)
			const fillRule: CanvasFillRule = spec.fillRule === 'evenodd' ? 'evenodd' : 'nonzero'
			const hasFill = node.appearance.fills.some((f) => f.visible && f.paint.kind !== 'none')
			if (!outlineOnly && hasFill && offscreen.isPointInPath(p2d, localPt.x, localPt.y, fillRule)) {
				return node
			}
			const maxStroke = node.appearance.strokes.reduce(
				(mx, s) => (s.visible && s.paint.kind !== 'none' ? Math.max(mx, s.width) : mx),
				0
			)
			if (outlineOnly || maxStroke > 0 || !hasFill) {
				offscreen.lineWidth = Math.max(tolerancePx * 2, outlineOnly ? 2 : maxStroke)
				if (offscreen.isPointInStroke(p2d, localPt.x, localPt.y)) return node
			}
			return null
		}
		return node
	}

	for (let i = group.children.length - 1; i >= 0; i--) {
		const child = group.children[i]!
		const hitLeaf = hitLeafInNode(child, worldMatrix)
		if (hitLeaf) return deepLeaf ? hitLeaf : child
	}
	return null
}

/** Immutably updates a node anywhere inside a `VectorScene` by ID. */
export function updateVectorNodeInScene(
	scene: VectorScene,
	nodeId: string,
	updater: (node: VectorNode) => VectorNode | null
): VectorScene {
	const walkGroup = (grp: VectorGroupNode): VectorGroupNode => {
		let changed = false
		const nextChildren: VectorNode[] = []
		for (const ch of grp.children) {
			if (ch.id === nodeId) {
				changed = true
				const updated = updater(ch)
				if (updated) nextChildren.push(updated)
			} else if (ch.type === 'group') {
				const sub = walkGroup(ch)
				if (sub !== ch) changed = true
				nextChildren.push(sub)
			} else {
				nextChildren.push(ch)
			}
		}
		return changed ? { ...grp, children: nextChildren } : grp
	}
	const nextRoot = walkGroup(scene.root)
	return nextRoot === scene.root ? scene : { ...scene, root: nextRoot }
}
