// Phase 4 On-Canvas Vector Annotators & Live Paint Overlay
// --------------------------------------------------------
// Description: Imperative 120 FPS HiDPI canvas rendering & hit-testing for:
// 1. On-canvas Linear/Radial/Conic Gradient Annotator (handles, stops, midpoints, radial focal & aspect)
// 2. Freeform Gradient color points & spread radius rings
// 3. Bicubic Coons-patch Gradient Mesh grid, vertices & 4-arm tangent handles
// 4. Live Blend editable Bézier spine overlay
// 5. Live Paint Bucket enclosed face detection & hover highlight

import { getEffectiveArtboards } from '../../../lib/artboards'
import type {
	ArtboardSpec,
	Layer,
	PerspectiveGridSpec,
	StudioDocument,
	SymbolSprayerMode,
	ToolId,
	VectorPathSpec
} from '../../../lib/types'
import { convertShapeSpecToPath, isCurvedSegment } from '../../../lib/vectorPath'
import {
	applyHomography,
	buildLivePaintArrangement,
	computeIntertwineCrossings,
	computePathTightBounds,
	computePlaneHomography,
	computeVectorNodeBounds,
	createDefaultBlendSpineFromNodes,
	ensureShapeSpecAppearance,
	getGlyphHandles,
	getMeshVertex,
	getPerspectivePlaneQuad,
	IDENTITY_MATRIX,
	isVectorCapableLayer,
	layoutTextGlyphs,
	resolveLayerVectorScene,
	sceneToArtboardMatrix,
	unprojectArtToPlaneUv,
	type IntertwineCrossing,
	type LivePaintArrangement,
	type LivePaintInputPath,
	type Matrix2D,
	type MeshTangentArm,
	type PerspectiveActivePlane,
	type RectBounds,
	type VectorConicGradientPaint,
	type VectorFreeformGradientPaint,
	type VectorGradientMeshSpec,
	type VectorLinearGradientPaint,
	type VectorNode,
	type VectorRadialGradientPaint,
	type VectorRepeatSpec
} from '../../../lib/vector'
import { layerPxToArt, type HandleKind, type ViewportDraft } from './viewportGeometry'

export type GradientPaintEditable =
	VectorLinearGradientPaint | VectorRadialGradientPaint | VectorConicGradientPaint

export interface AnnotatorCam {
	panX: number
	panY: number
	zoom: number
}

export function getShapeLocalBounds(layer: Layer): RectBounds {
	if (layer.shapeSpec) {
		const path = layer.shapeSpec.path ?? convertShapeSpecToPath(layer.shapeSpec)
		const b = computePathTightBounds(path)
		if (b) return b
		return { minX: 0, minY: 0, maxX: layer.shapeSpec.width, maxY: layer.shapeSpec.height }
	}
	return { minX: 0, minY: 0, maxX: layer.width, maxY: layer.height }
}

export function getPrimaryVectorFillPaint(layer: Layer) {
	if (!layer.shapeSpec) return null
	const app = ensureShapeSpecAppearance(layer.shapeSpec)
	return app.fills[0]?.paint ?? null
}

function localToScreen(
	layer: Layer,
	lx: number,
	ly: number,
	cam: AnnotatorCam,
	localToArt?: Matrix2D
) {
	if (localToArt) {
		const ax = localToArt[0] * lx + localToArt[2] * ly + localToArt[4]
		const ay = localToArt[1] * lx + localToArt[3] * ly + localToArt[5]
		return { sx: cam.panX + ax * cam.zoom, sy: cam.panY + ay * cam.zoom }
	}
	const art = layerPxToArt(layer, lx, ly)
	return {
		sx: cam.panX + art.ax * cam.zoom,
		sy: cam.panY + art.ay * cam.zoom
	}
}

export interface GradientBarEndpoints {
	x1: number
	y1: number
	x2: number
	y2: number
	fx?: number
	fy?: number
	aspectX?: number
	aspectY?: number
	rx: number
	ry: number
	angleRad: number
}

export function computeGradientLocalEndpoints(
	paint: GradientPaintEditable,
	bounds: RectBounds
): GradientBarEndpoints {
	const bw = Math.max(1e-3, bounds.maxX - bounds.minX)
	const bh = Math.max(1e-3, bounds.maxY - bounds.minY)
	const isBbox = paint.units === 'objectBoundingBox'

	if (paint.kind === 'linear-gradient') {
		const x1 = isBbox ? bounds.minX + paint.x1 * bw : paint.x1
		const y1 = isBbox ? bounds.minY + paint.y1 * bh : paint.y1
		const x2 = isBbox ? bounds.minX + paint.x2 * bw : paint.x2
		const y2 = isBbox ? bounds.minY + paint.y2 * bh : paint.y2
		return {
			x1,
			y1,
			x2,
			y2,
			rx: Math.hypot(x2 - x1, y2 - y1),
			ry: 0,
			angleRad: Math.atan2(y2 - y1, x2 - x1)
		}
	}

	if (paint.kind === 'radial-gradient') {
		const cx = isBbox ? bounds.minX + paint.cx * bw : paint.cx
		const cy = isBbox ? bounds.minY + paint.cy * bh : paint.cy
		const r = Math.max(4, isBbox ? paint.r * Math.max(bw, bh) : paint.r)
		const aspect = Math.max(0.15, Math.min(4, paint.aspectRatio ?? 1))
		const angleRad = ((paint.angleDeg ?? 0) * Math.PI) / 180
		const x2 = cx + Math.cos(angleRad) * r
		const y2 = cy + Math.sin(angleRad) * r
		const fx = paint.fx !== undefined ? (isBbox ? bounds.minX + paint.fx * bw : paint.fx) : cx
		const fy = paint.fy !== undefined ? (isBbox ? bounds.minY + paint.fy * bh : paint.fy) : cy
		const aspectX = cx - Math.sin(angleRad) * r * aspect
		const aspectY = cy + Math.cos(angleRad) * r * aspect
		return {
			x1: cx,
			y1: cy,
			x2,
			y2,
			fx,
			fy,
			aspectX,
			aspectY,
			rx: r,
			ry: r * aspect,
			angleRad
		}
	}

	// Conic gradient
	const cx = isBbox ? bounds.minX + paint.cx * bw : paint.cx
	const cy = isBbox ? bounds.minY + paint.cy * bh : paint.cy
	const r = Math.max(24, Math.min(bw, bh) * 0.38)
	const angleRad = ((paint.angleDeg ?? 0) * Math.PI) / 180
	return {
		x1: cx,
		y1: cy,
		x2: cx + Math.cos(angleRad) * r,
		y2: cy + Math.sin(angleRad) * r,
		rx: r,
		ry: r,
		angleRad
	}
}

export type GradientAnnotatorHit =
	| { part: 'start' }
	| { part: 'end' }
	| { part: 'focal' }
	| { part: 'aspect' }
	| { part: 'stop'; index: number }
	| { part: 'midpoint'; index: number }
	| { part: 'bar'; t: number }

export function hitTestVectorGradientAnnotator(
	layer: Layer,
	paint: GradientPaintEditable,
	bounds: RectBounds,
	sx: number,
	sy: number,
	cam: AnnotatorCam,
	localToArt?: Matrix2D
): GradientAnnotatorHit | null {
	const ep = computeGradientLocalEndpoints(paint, bounds)
	const p1 = localToScreen(layer, ep.x1, ep.y1, cam, localToArt)
	const p2 = localToScreen(layer, ep.x2, ep.y2, cam, localToArt)

	// 1. Radial focal point (when offset from center, or center Shift-dragged)
	if (paint.kind === 'radial-gradient' && ep.fx !== undefined && ep.fy !== undefined) {
		const pf = localToScreen(layer, ep.fx, ep.fy, cam, localToArt)
		const fDistFromCenter = Math.hypot(pf.sx - p1.sx, pf.sy - p1.sy)
		if (fDistFromCenter > 6 && Math.hypot(sx - pf.sx, sy - pf.sy) <= 9) {
			return { part: 'focal' }
		}
		if (ep.aspectX !== undefined && ep.aspectY !== undefined) {
			const pa = localToScreen(layer, ep.aspectX, ep.aspectY, cam, localToArt)
			if (Math.hypot(sx - pa.sx, sy - pa.sy) <= 9) {
				return { part: 'aspect' }
			}
		}
	}

	// 2. Intermediate stops (drawn along bar)
	const sortedStops = paint.stops
	for (let i = 0; i < sortedStops.length; i++) {
		const st = sortedStops[i]!
		if (i === 0 || i === sortedStops.length - 1) continue
		const lx = ep.x1 + (ep.x2 - ep.x1) * st.offset
		const ly = ep.y1 + (ep.y2 - ep.y1) * st.offset
		const ps = localToScreen(layer, lx, ly, cam, localToArt)
		if (Math.hypot(sx - ps.sx, sy - ps.sy) <= 9) {
			return { part: 'stop', index: i }
		}
	}

	// 3. Midpoint diamonds between consecutive stops (offset 10px perpendicular above bar)
	const barDx = p2.sx - p1.sx
	const barDy = p2.sy - p1.sy
	const barLen = Math.hypot(barDx, barDy)
	if (barLen > 24 && sortedStops.length >= 2) {
		const nx = -barDy / barLen
		const ny = barDx / barLen
		for (let i = 0; i < sortedStops.length - 1; i++) {
			const a = sortedStops[i]!
			const b = sortedStops[i + 1]!
			const midT = a.offset + (b.offset - a.offset) * (a.midpoint ?? 0.5)
			const mx = p1.sx + barDx * midT + nx * 13
			const my = p1.sy + barDy * midT + ny * 13
			if (Math.hypot(sx - mx, sy - my) <= 8) {
				return { part: 'midpoint', index: i }
			}
		}
	}

	// 4. Start & End endpoint handles
	if (Math.hypot(sx - p2.sx, sy - p2.sy) <= 10) return { part: 'end' }
	if (Math.hypot(sx - p1.sx, sy - p1.sy) <= 10) return { part: 'start' }

	// 5. Clicking directly on the bar -> add new stop at t
	if (barLen > 16) {
		const proj = ((sx - p1.sx) * barDx + (sy - p1.sy) * barDy) / (barLen * barLen)
		if (proj > 0.04 && proj < 0.96) {
			const qx = p1.sx + barDx * proj
			const qy = p1.sy + barDy * proj
			if (Math.hypot(sx - qx, sy - qy) <= 8) {
				return { part: 'bar', t: proj }
			}
		}
	}

	return null
}

export function drawVectorGradientAnnotator(
	ctx: CanvasRenderingContext2D,
	layer: Layer,
	paint: GradientPaintEditable,
	bounds: RectBounds,
	cam: AnnotatorCam,
	selectedStopIndex: number | null,
	localToArt?: Matrix2D
): void {
	const ep = computeGradientLocalEndpoints(paint, bounds)
	const p1 = localToScreen(layer, ep.x1, ep.y1, cam, localToArt)
	const p2 = localToScreen(layer, ep.x2, ep.y2, cam, localToArt)

	ctx.save()

	// Radial ellipse guide ring + aspect handle + focal point
	if (paint.kind === 'radial-gradient') {
		const steps = 48
		ctx.beginPath()
		for (let i = 0; i <= steps; i++) {
			const a = (i / steps) * Math.PI * 2
			const ux = Math.cos(a) * ep.rx
			const uy = Math.sin(a) * ep.ry
			const lx = ep.x1 + ux * Math.cos(ep.angleRad) - uy * Math.sin(ep.angleRad)
			const ly = ep.y1 + ux * Math.sin(ep.angleRad) + uy * Math.cos(ep.angleRad)
			const ps = localToScreen(layer, lx, ly, cam, localToArt)
			if (i === 0) ctx.moveTo(ps.sx, ps.sy)
			else ctx.lineTo(ps.sx, ps.sy)
		}
		ctx.closePath()
		ctx.strokeStyle = 'rgba(19, 15, 12, 0.45)'
		ctx.lineWidth = 2.5
		ctx.setLineDash([5, 4])
		ctx.stroke()
		ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'
		ctx.lineWidth = 1.2
		ctx.stroke()
		ctx.setLineDash([])

		// Aspect squash knob
		if (ep.aspectX !== undefined && ep.aspectY !== undefined) {
			const pa = localToScreen(layer, ep.aspectX, ep.aspectY, cam, localToArt)
			ctx.beginPath()
			ctx.arc(pa.sx, pa.sy, 4.5, 0, Math.PI * 2)
			ctx.fillStyle = '#ffffff'
			ctx.fill()
			ctx.strokeStyle = '#c4681e'
			ctx.lineWidth = 1.5
			ctx.stroke()
		}

		// Focal point crosshair dot
		if (ep.fx !== undefined && ep.fy !== undefined) {
			const pf = localToScreen(layer, ep.fx, ep.fy, cam, localToArt)
			if (Math.hypot(pf.sx - p1.sx, pf.sy - p1.sy) > 3) {
				ctx.beginPath()
				ctx.moveTo(p1.sx, p1.sy)
				ctx.lineTo(pf.sx, pf.sy)
				ctx.strokeStyle = 'rgba(196, 104, 30, 0.7)'
				ctx.lineWidth = 1.2
				ctx.setLineDash([3, 2])
				ctx.stroke()
				ctx.setLineDash([])
				ctx.beginPath()
				ctx.arc(pf.sx, pf.sy, 5, 0, Math.PI * 2)
				ctx.fillStyle = '#c4681e'
				ctx.fill()
				ctx.strokeStyle = '#ffffff'
				ctx.lineWidth = 1.5
				ctx.stroke()
			}
		}
	}

	// Main gradient bar
	ctx.beginPath()
	ctx.moveTo(p1.sx, p1.sy)
	ctx.lineTo(p2.sx, p2.sy)
	ctx.strokeStyle = 'rgba(19, 15, 12, 0.72)'
	ctx.lineWidth = 3.5
	ctx.stroke()
	ctx.strokeStyle = '#ffffff'
	ctx.lineWidth = 1.6
	ctx.stroke()

	// Midpoint diamonds above bar
	const barDx = p2.sx - p1.sx
	const barDy = p2.sy - p1.sy
	const barLen = Math.hypot(barDx, barDy)
	if (barLen > 24 && paint.stops.length >= 2) {
		const nx = -barDy / barLen
		const ny = barDx / barLen
		for (let i = 0; i < paint.stops.length - 1; i++) {
			const a = paint.stops[i]!
			const b = paint.stops[i + 1]!
			const midT = a.offset + (b.offset - a.offset) * (a.midpoint ?? 0.5)
			const mx = p1.sx + barDx * midT + nx * 13
			const my = p1.sy + barDy * midT + ny * 13
			ctx.save()
			ctx.translate(mx, my)
			ctx.rotate(Math.PI / 4)
			ctx.fillStyle = '#ffffff'
			ctx.strokeStyle = '#c4681e'
			ctx.lineWidth = 1.3
			ctx.fillRect(-3.5, -3.5, 7, 7)
			ctx.strokeRect(-3.5, -3.5, 7, 7)
			ctx.restore()
		}
	}

	// Color stop circles along bar
	for (let i = 0; i < paint.stops.length; i++) {
		const st = paint.stops[i]!
		const lx = ep.x1 + (ep.x2 - ep.x1) * st.offset
		const ly = ep.y1 + (ep.y2 - ep.y1) * st.offset
		const ps = localToScreen(layer, lx, ly, cam, localToArt)
		const isEndpoint = i === 0 || i === paint.stops.length - 1
		const isSelected = selectedStopIndex === i
		const r = isSelected ? 7 : isEndpoint ? 6.5 : 5.5
		ctx.beginPath()
		ctx.arc(ps.sx, ps.sy, r, 0, Math.PI * 2)
		ctx.fillStyle = st.color
		ctx.fill()
		ctx.strokeStyle = isSelected ? '#c4681e' : '#ffffff'
		ctx.lineWidth = isSelected ? 2.4 : 1.8
		ctx.stroke()
		ctx.beginPath()
		ctx.arc(ps.sx, ps.sy, r + 1.2, 0, Math.PI * 2)
		ctx.strokeStyle = 'rgba(19, 15, 12, 0.5)'
		ctx.lineWidth = 0.8
		ctx.stroke()
	}

	ctx.restore()
}

// ============================================================================
// 2. Freeform Gradient Annotator (Points & Spread Rings)
// ============================================================================

export type FreeformAnnotatorHit =
	{ part: 'point'; stopId: string } | { part: 'spread'; stopId: string }

export function hitTestFreeformAnnotator(
	layer: Layer,
	paint: VectorFreeformGradientPaint,
	bounds: RectBounds,
	sx: number,
	sy: number,
	cam: AnnotatorCam,
	selectedStopId: string | null,
	localToArt?: Matrix2D
): FreeformAnnotatorHit | null {
	const bw = Math.max(1, bounds.maxX - bounds.minX)
	const bh = Math.max(1, bounds.maxY - bounds.minY)
	const baseRadPx = Math.min(bw, bh) * 0.22

	// Check spread rim knob on currently selected point first
	if (selectedStopId) {
		const selPt = paint.points.find((p) => p.id === selectedStopId)
		if (selPt) {
			const lx = bounds.minX + selPt.x * bw
			const ly = bounds.minY + selPt.y * bh
			const spR = baseRadPx * (selPt.spread ?? 1)
			const handle = localToScreen(layer, lx + spR, ly, cam, localToArt)
			if (Math.hypot(sx - handle.sx, sy - handle.sy) <= 9) {
				return { part: 'spread', stopId: selPt.id }
			}
		}
	}

	for (const pt of paint.points) {
		const ps = localToScreen(
			layer,
			bounds.minX + pt.x * bw,
			bounds.minY + pt.y * bh,
			cam,
			localToArt
		)
		if (Math.hypot(sx - ps.sx, sy - ps.sy) <= 10) {
			return { part: 'point', stopId: pt.id }
		}
	}
	return null
}

export function drawFreeformAnnotator(
	ctx: CanvasRenderingContext2D,
	layer: Layer,
	paint: VectorFreeformGradientPaint,
	bounds: RectBounds,
	cam: AnnotatorCam,
	selectedStopId: string | null,
	localToArt?: Matrix2D
): void {
	const bw = Math.max(1, bounds.maxX - bounds.minX)
	const bh = Math.max(1, bounds.maxY - bounds.minY)
	const baseRadPx = Math.min(bw, bh) * 0.22

	ctx.save()

	// Color lines if present
	for (const line of paint.lines ?? []) {
		if (line.points.length < 2) continue
		ctx.beginPath()
		line.points.forEach((pt, idx) => {
			const ps = localToScreen(
				layer,
				bounds.minX + pt.x * bw,
				bounds.minY + pt.y * bh,
				cam,
				localToArt
			)
			if (idx === 0) ctx.moveTo(ps.sx, ps.sy)
			else ctx.lineTo(ps.sx, ps.sy)
		})
		ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'
		ctx.lineWidth = 2
		ctx.stroke()
	}

	for (const pt of paint.points) {
		const lx = bounds.minX + pt.x * bw
		const ly = bounds.minY + pt.y * bh
		const ps = localToScreen(layer, lx, ly, cam, localToArt)
		const isSel = pt.id === selectedStopId

		if (isSel) {
			const spR = baseRadPx * (pt.spread ?? 1)
			const edge = localToScreen(layer, lx + spR, ly, cam, localToArt)
			const scrR = Math.max(12, Math.hypot(edge.sx - ps.sx, edge.sy - ps.sy))
			ctx.beginPath()
			ctx.arc(ps.sx, ps.sy, scrR, 0, Math.PI * 2)
			ctx.strokeStyle = 'rgba(196, 104, 30, 0.85)'
			ctx.lineWidth = 1.4
			ctx.setLineDash([4, 3])
			ctx.stroke()
			ctx.setLineDash([])

			// Draggable spread rim handle on right edge
			ctx.beginPath()
			ctx.arc(edge.sx, edge.sy, 4.5, 0, Math.PI * 2)
			ctx.fillStyle = '#ffffff'
			ctx.fill()
			ctx.strokeStyle = '#c4681e'
			ctx.lineWidth = 1.6
			ctx.stroke()
		}

		const r = isSel ? 7.5 : 6
		ctx.beginPath()
		ctx.arc(ps.sx, ps.sy, r, 0, Math.PI * 2)
		ctx.fillStyle = pt.color
		ctx.fill()
		ctx.strokeStyle = isSel ? '#c4681e' : '#ffffff'
		ctx.lineWidth = isSel ? 2.4 : 1.8
		ctx.stroke()
		ctx.beginPath()
		ctx.arc(ps.sx, ps.sy, r + 1.2, 0, Math.PI * 2)
		ctx.strokeStyle = 'rgba(19, 15, 12, 0.5)'
		ctx.lineWidth = 0.8
		ctx.stroke()
	}

	ctx.restore()
}

// ============================================================================
// 3. Bicubic Gradient Mesh Annotator (Curves, Vertices & 4 Tangent Arms)
// ============================================================================

export type GradientMeshHit =
	{ part: 'vertex'; vertexId: string } | { part: 'tangent'; vertexId: string; arm: MeshTangentArm }

export function hitTestGradientMeshAnnotator(
	layer: Layer,
	mesh: VectorGradientMeshSpec,
	sx: number,
	sy: number,
	cam: AnnotatorCam,
	selectedVertexId: string | null,
	localToArt?: Matrix2D
): GradientMeshHit | null {
	if (selectedVertexId) {
		const v = mesh.vertices.find((it) => it.id === selectedVertexId)
		if (v) {
			const arms: Array<[MeshTangentArm, number, number]> = [
				['top', v.tTopX, v.tTopY],
				['right', v.tRightX, v.tRightY],
				['bottom', v.tBottomX, v.tBottomY],
				['left', v.tLeftX, v.tLeftY]
			]
			for (const [arm, tx, ty] of arms) {
				if (Math.hypot(tx, ty) < 1) continue
				const pt = localToScreen(layer, v.x + tx, v.y + ty, cam, localToArt)
				if (Math.hypot(sx - pt.sx, sy - pt.sy) <= 8.5) {
					return { part: 'tangent', vertexId: v.id, arm }
				}
			}
		}
	}

	for (const v of mesh.vertices) {
		const pt = localToScreen(layer, v.x, v.y, cam, localToArt)
		if (Math.hypot(sx - pt.sx, sy - pt.sy) <= 9) {
			return { part: 'vertex', vertexId: v.id }
		}
	}
	return null
}

export function drawGradientMeshAnnotator(
	ctx: CanvasRenderingContext2D,
	layer: Layer,
	mesh: VectorGradientMeshSpec,
	cam: AnnotatorCam,
	selectedVertexId: string | null,
	localToArt?: Matrix2D
): void {
	ctx.save()

	// Draw horizontal cubic mesh lines
	const strokeCurve = (
		ax: number,
		ay: number,
		c1x: number,
		c1y: number,
		c2x: number,
		c2y: number,
		bx: number,
		by: number
	) => {
		const p0 = localToScreen(layer, ax, ay, cam, localToArt)
		const p1 = localToScreen(layer, c1x, c1y, cam, localToArt)
		const p2 = localToScreen(layer, c2x, c2y, cam, localToArt)
		const p3 = localToScreen(layer, bx, by, cam, localToArt)
		ctx.beginPath()
		ctx.moveTo(p0.sx, p0.sy)
		ctx.bezierCurveTo(p1.sx, p1.sy, p2.sx, p2.sy, p3.sx, p3.sy)
		ctx.strokeStyle = 'rgba(19, 15, 12, 0.45)'
		ctx.lineWidth = 2.2
		ctx.stroke()
		ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)'
		ctx.lineWidth = 1.1
		ctx.stroke()
	}

	for (let r = 0; r < mesh.rows; r++) {
		for (let c = 0; c < mesh.cols - 1; c++) {
			const a = getMeshVertex(mesh, r, c)
			const b = getMeshVertex(mesh, r, c + 1)
			strokeCurve(
				a.x,
				a.y,
				a.x + a.tRightX,
				a.y + a.tRightY,
				b.x + b.tLeftX,
				b.y + b.tLeftY,
				b.x,
				b.y
			)
		}
	}
	for (let c = 0; c < mesh.cols; c++) {
		for (let r = 0; r < mesh.rows - 1; r++) {
			const a = getMeshVertex(mesh, r, c)
			const b = getMeshVertex(mesh, r + 1, c)
			strokeCurve(
				a.x,
				a.y,
				a.x + a.tBottomX,
				a.y + a.tBottomY,
				b.x + b.tTopX,
				b.y + b.tTopY,
				b.x,
				b.y
			)
		}
	}

	// Selected vertex tangent arms
	if (selectedVertexId) {
		const sv = mesh.vertices.find((v) => v.id === selectedVertexId)
		if (sv) {
			const sp = localToScreen(layer, sv.x, sv.y, cam, localToArt)
			for (const [tx, ty] of [
				[sv.tTopX, sv.tTopY],
				[sv.tRightX, sv.tRightY],
				[sv.tBottomX, sv.tBottomY],
				[sv.tLeftX, sv.tLeftY]
			]) {
				if (Math.hypot(tx, ty) < 1) continue
				const tp = localToScreen(layer, sv.x + tx, sv.y + ty, cam, localToArt)
				ctx.beginPath()
				ctx.moveTo(sp.sx, sp.sy)
				ctx.lineTo(tp.sx, tp.sy)
				ctx.strokeStyle = '#c4681e'
				ctx.lineWidth = 1.25
				ctx.stroke()
				ctx.beginPath()
				ctx.arc(tp.sx, tp.sy, 3.8, 0, Math.PI * 2)
				ctx.fillStyle = '#ffffff'
				ctx.fill()
				ctx.strokeStyle = '#c4681e'
				ctx.lineWidth = 1.4
				ctx.stroke()
			}
		}
	}

	// Mesh vertices
	for (const v of mesh.vertices) {
		const pt = localToScreen(layer, v.x, v.y, cam, localToArt)
		const isSel = v.id === selectedVertexId
		const sz = isSel ? 5.5 : 4.2
		ctx.fillStyle = v.color
		ctx.strokeStyle = isSel ? '#c4681e' : '#ffffff'
		ctx.lineWidth = isSel ? 2.2 : 1.5
		ctx.beginPath()
		ctx.rect(pt.sx - sz, pt.sy - sz, sz * 2, sz * 2)
		ctx.fill()
		ctx.stroke()
	}

	ctx.restore()
}

// ============================================================================
// 4. Blend Spine Direct-Select Overlay
// ============================================================================

export function resolveBlendSpinePath(layer: Layer): VectorPathSpec | null {
	const blend = layer.vectorScene?.root.blendSpec
	if (!blend || !layer.vectorScene) return null
	return blend.spine ?? createDefaultBlendSpineFromNodes(layer.vectorScene.root.children)
}

export function drawBlendSpineOverlay(
	ctx: CanvasRenderingContext2D,
	layer: Layer,
	cam: AnnotatorCam,
	selectedNodeIds: readonly string[]
): void {
	const spine = resolveBlendSpinePath(layer)
	if (!spine || !layer.vectorScene) return
	const vb = layer.vectorScene.viewBox
	const sceneToLayer = (sx: number, sy: number) => ({
		lx: ((sx - vb.x) / Math.max(1, vb.width)) * layer.width,
		ly: ((sy - vb.y) / Math.max(1, vb.height)) * layer.height
	})
	const mapPt = (x: number, y: number) => {
		const l = sceneToLayer(x, y)
		return localToScreen(layer, l.lx, l.ly, cam)
	}
	const selSet = new Set(selectedNodeIds)

	ctx.save()
	for (const sp of spine.subPaths) {
		if (sp.nodes.length < 2) continue
		ctx.beginPath()
		const f = mapPt(sp.nodes[0]!.x, sp.nodes[0]!.y)
		ctx.moveTo(f.sx, f.sy)
		for (let i = 0; i < sp.nodes.length - 1; i++) {
			const a = sp.nodes[i]!
			const b = sp.nodes[i + 1]!
			const pb = mapPt(b.x, b.y)
			if (isCurvedSegment(a, b)) {
				const c1 = mapPt(a.x + a.outX, a.y + a.outY)
				const c2 = mapPt(b.x + b.inX, b.y + b.inY)
				ctx.bezierCurveTo(c1.sx, c1.sy, c2.sx, c2.sy, pb.sx, pb.sy)
			} else {
				ctx.lineTo(pb.sx, pb.sy)
			}
		}
		ctx.strokeStyle = 'rgba(19, 15, 12, 0.5)'
		ctx.lineWidth = 3
		ctx.stroke()
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1.6
		ctx.setLineDash([5, 3])
		ctx.stroke()
		ctx.setLineDash([])

		for (const nd of sp.nodes) {
			const p = mapPt(nd.x, nd.y)
			const isSel = selSet.has(nd.id)
			for (const [hx, hy] of [
				[nd.inX, nd.inY],
				[nd.outX, nd.outY]
			]) {
				if (Math.hypot(hx, hy) < 0.5) continue
				const hp = mapPt(nd.x + hx, nd.y + hy)
				ctx.beginPath()
				ctx.moveTo(p.sx, p.sy)
				ctx.lineTo(hp.sx, hp.sy)
				ctx.strokeStyle = '#c4681e'
				ctx.lineWidth = 1.2
				ctx.stroke()
				ctx.beginPath()
				ctx.arc(hp.sx, hp.sy, 3.6, 0, Math.PI * 2)
				ctx.fillStyle = '#ffffff'
				ctx.fill()
				ctx.stroke()
			}
			ctx.fillStyle = isSel ? '#c4681e' : '#ffffff'
			ctx.strokeStyle = isSel ? '#ffffff' : '#c4681e'
			ctx.lineWidth = 1.6
			ctx.fillRect(p.sx - 4, p.sy - 4, 8, 8)
			ctx.strokeRect(p.sx - 4, p.sy - 4, 8, 8)
		}
	}
	ctx.restore()
}

// ============================================================================
// 5. Live Paint Session Cache & Overlay (FT-9.4.2.3)
// ============================================================================

function collectVectorNodePaths(
	node: VectorNode,
	layerToArt: readonly [number, number, number, number, number, number],
	out: LivePaintInputPath[]
): void {
	if (!node.visible) return
	const m = [
		layerToArt[0] * node.transform[0] + layerToArt[2] * node.transform[1],
		layerToArt[1] * node.transform[0] + layerToArt[3] * node.transform[1],
		layerToArt[0] * node.transform[2] + layerToArt[2] * node.transform[3],
		layerToArt[1] * node.transform[2] + layerToArt[3] * node.transform[3],
		layerToArt[0] * node.transform[4] + layerToArt[2] * node.transform[5] + layerToArt[4],
		layerToArt[1] * node.transform[4] + layerToArt[3] * node.transform[5] + layerToArt[5]
	] as const
	if (node.type === 'group') {
		for (const ch of node.children) collectVectorNodePaths(ch, m, out)
		return
	}
	if (node.type === 'path') {
		out.push({ id: node.id, path: node.path, transform: m })
	} else if (node.type === 'primitive') {
		out.push({
			id: node.id,
			path: convertShapeSpecToPath({
				kind: node.primitiveKind,
				width: node.width,
				height: node.height,
				fillColor: '#000000',
				strokeColor: '#000000',
				strokeWidth: 0,
				cornerRadius: node.cornerRadius,
				sides: node.sides
			}),
			transform: m
		})
	}
}

export function resolveLivePaintSession(
	doc: StudioDocument,
	selectedLayerIds: readonly string[],
	gapPx: number,
	draft: ViewportDraft
): LivePaintArrangement | null {
	const selectedVec = doc.layers.filter(
		(l) => selectedLayerIds.includes(l.id) && l.visible && isVectorCapableLayer(l, doc.brandKit)
	)
	const candidates =
		selectedVec.length >= 2
			? selectedVec
			: doc.layers.filter((l) => l.visible && isVectorCapableLayer(l, doc.brandKit))
	if (candidates.length === 0) return null

	const key = `${doc.id}:${gapPx}:${candidates
		.map(
			(l) =>
				`${l.id}@${l.x},${l.y},${l.width},${l.height},${l.scaleX},${l.scaleY},${l.rotation}:${l.svgMarkup?.length ?? 0}`
		)
		.join('|')}`

	if (draft.livePaintCache && draft.livePaintCache.key === key) {
		return draft.livePaintCache.arr
	}

	const inputs: LivePaintInputPath[] = []
	for (const layer of candidates) {
		const sc = resolveLayerVectorScene(layer, doc.brandKit)
		if (!sc) continue
		const mat = sceneToArtboardMatrix(layer, sc)
		collectVectorNodePaths(sc.root, mat, inputs)
	}
	const arr = buildLivePaintArrangement(inputs, gapPx)
	draft.livePaintCache = { key, arr }
	return arr
}

export function drawLivePaintOverlay(
	ctx: CanvasRenderingContext2D,
	arr: LivePaintArrangement,
	hoverFaceId: string | null,
	cam: AnnotatorCam,
	fillColor: string
): void {
	if (arr.faces.length === 0) return
	ctx.save()
	ctx.translate(cam.panX, cam.panY)
	ctx.scale(cam.zoom, cam.zoom)
	const invZ = 1 / Math.max(0.25, cam.zoom)

	for (const face of arr.faces) {
		const p2d = new Path2D()
		const traceRing = (ring: readonly { x: number; y: number }[]) => {
			if (ring.length < 3) return
			p2d.moveTo(ring[0]!.x, ring[0]!.y)
			for (let i = 1; i < ring.length; i++) p2d.lineTo(ring[i]!.x, ring[i]!.y)
			p2d.closePath()
		}
		traceRing(face.outer)
		for (const h of face.holes) traceRing(h)

		const isHover = face.id === hoverFaceId
		if (isHover) {
			ctx.save()
			ctx.globalAlpha = 0.36
			ctx.fillStyle = fillColor || '#c4681e'
			ctx.fill(p2d, 'evenodd')
			ctx.restore()
			ctx.strokeStyle = '#c4681e'
			ctx.lineWidth = 2.2 * invZ
			ctx.stroke(p2d)
		} else {
			ctx.strokeStyle = 'rgba(196, 104, 30, 0.38)'
			ctx.lineWidth = 1 * invZ
			ctx.setLineDash([4 * invZ, 3 * invZ])
			ctx.stroke(p2d)
			ctx.setLineDash([])
		}
	}

	ctx.restore()
}

// ============================================================================
// 6. On-Canvas Live Repeat Gizmos (Radial / Grid / Mirror)
// ============================================================================

export type RepeatGizmoHit =
	| { part: 'radial-radius' }
	| { part: 'radial-sweep' }
	| { part: 'grid-gap-x' }
	| { part: 'grid-gap-y' }
	| { part: 'mirror-offset' }
	| { part: 'mirror-angle' }

export function getLayerActiveRepeat(layer: Layer): VectorRepeatSpec | null {
	return layer.shapeSpec?.appearance?.repeat ?? layer.vectorScene?.root.repeat ?? null
}

function getRepeatBaseBounds(layer: Layer): RectBounds {
	if (layer.shapeSpec) return getShapeLocalBounds(layer)
	if (layer.vectorScene) {
		const gb = computeVectorNodeBounds({
			...layer.vectorScene.root,
			repeat: undefined,
			transform: IDENTITY_MATRIX
		})
		if (gb) return gb
	}
	return { minX: 0, minY: 0, maxX: layer.width, maxY: layer.height }
}

function repeatLocalToScreen(layer: Layer, lx: number, ly: number, cam: AnnotatorCam) {
	if (layer.vectorScene && !layer.shapeSpec) {
		const vb = layer.vectorScene.viewBox
		const px = ((lx - vb.x) / Math.max(1e-4, vb.width)) * layer.width
		const py = ((ly - vb.y) / Math.max(1e-4, vb.height)) * layer.height
		return localToScreen(layer, px, py, cam)
	}
	return localToScreen(layer, lx, ly, cam)
}

export function hitTestVectorRepeatGizmo(
	layer: Layer,
	spec: VectorRepeatSpec,
	sx: number,
	sy: number,
	cam: AnnotatorCam
): RepeatGizmoHit | null {
	const b = getRepeatBaseBounds(layer)
	const cx = (b.minX + b.maxX) * 0.5
	const cy = (b.minY + b.maxY) * 0.5
	const bw = Math.max(1, b.maxX - b.minX)
	const bh = Math.max(1, b.maxY - b.minY)

	if (spec.kind === 'radial') {
		const r = Math.max(0, spec.radiusPx ?? 90)
		const ringCy = cy + r
		const radHandle = repeatLocalToScreen(layer, cx + r, ringCy, cam)
		if (Math.hypot(sx - radHandle.sx, sy - radHandle.sy) <= 10) {
			return { part: 'radial-radius' }
		}
		const endDeg = spec.endAngleDeg ?? 360
		const rad = ((endDeg - 90) * Math.PI) / 180
		const sweepHandle = repeatLocalToScreen(
			layer,
			cx + Math.cos(rad) * r,
			ringCy + Math.sin(rad) * r,
			cam
		)
		if (Math.hypot(sx - sweepHandle.sx, sy - sweepHandle.sy) <= 10) {
			return { part: 'radial-sweep' }
		}
		return null
	}

	if (spec.kind === 'grid') {
		const gapX = spec.gapX ?? 24
		const gapY = spec.gapY ?? 24
		const hx = repeatLocalToScreen(layer, b.maxX + gapX * 0.5, cy, cam)
		if (Math.hypot(sx - hx.sx, sy - hx.sy) <= 10) return { part: 'grid-gap-x' }
		const hy = repeatLocalToScreen(layer, cx, b.maxY + gapY * 0.5, cam)
		if (Math.hypot(sx - hy.sx, sy - hy.sy) <= 10) return { part: 'grid-gap-y' }
		return null
	}

	// Mirror axis gizmo
	const offset = spec.axisOffsetPx ?? 24
	const angRad = ((spec.axisAngleDeg ?? 0) * Math.PI) / 180
	const axX = b.maxX + offset
	const axY = cy
	const halfLen = Math.max(60, Math.max(bw, bh) * 0.75)
	const dirX = -Math.sin(angRad)
	const dirY = Math.cos(angRad)
	const pMid = repeatLocalToScreen(layer, axX, axY, cam)
	if (Math.hypot(sx - pMid.sx, sy - pMid.sy) <= 11) return { part: 'mirror-offset' }
	const pTop = repeatLocalToScreen(layer, axX - dirX * halfLen, axY - dirY * halfLen, cam)
	const pBot = repeatLocalToScreen(layer, axX + dirX * halfLen, axY + dirY * halfLen, cam)
	if (
		Math.hypot(sx - pTop.sx, sy - pTop.sy) <= 10 ||
		Math.hypot(sx - pBot.sx, sy - pBot.sy) <= 10
	) {
		return { part: 'mirror-angle' }
	}
	return null
}

export function drawVectorRepeatGizmo(
	ctx: CanvasRenderingContext2D,
	layer: Layer,
	spec: VectorRepeatSpec,
	cam: AnnotatorCam
): void {
	const b = getRepeatBaseBounds(layer)
	const cx = (b.minX + b.maxX) * 0.5
	const cy = (b.minY + b.maxY) * 0.5
	const bw = Math.max(1, b.maxX - b.minX)
	const bh = Math.max(1, b.maxY - b.minY)

	ctx.save()
	const drawKnob = (x: number, y: number, filled = false) => {
		ctx.beginPath()
		ctx.arc(x, y, 5.2, 0, Math.PI * 2)
		ctx.fillStyle = filled ? '#c4681e' : '#ffffff'
		ctx.fill()
		ctx.strokeStyle = filled ? '#ffffff' : '#c4681e'
		ctx.lineWidth = 1.7
		ctx.stroke()
	}

	if (spec.kind === 'radial') {
		const r = Math.max(0, spec.radiusPx ?? 90)
		const ringCy = cy + r
		const pCenter = repeatLocalToScreen(layer, cx, ringCy, cam)
		const pRight = repeatLocalToScreen(layer, cx + r, ringCy, cam)
		const screenR = Math.hypot(pRight.sx - pCenter.sx, pRight.sy - pCenter.sy)

		ctx.beginPath()
		ctx.arc(pCenter.sx, pCenter.sy, Math.max(4, screenR), 0, Math.PI * 2)
		ctx.strokeStyle = 'rgba(196, 104, 30, 0.72)'
		ctx.lineWidth = 1.4
		ctx.setLineDash([5, 4])
		ctx.stroke()
		ctx.setLineDash([])

		// Center crosshair
		ctx.beginPath()
		ctx.moveTo(pCenter.sx - 6, pCenter.sy)
		ctx.lineTo(pCenter.sx + 6, pCenter.sy)
		ctx.moveTo(pCenter.sx, pCenter.sy - 6)
		ctx.lineTo(pCenter.sx, pCenter.sy + 6)
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1.5
		ctx.stroke()

		// Radius handle (right side of circle)
		drawKnob(pRight.sx, pRight.sy, false)

		// Sweep angle knob
		const endDeg = spec.endAngleDeg ?? 360
		const rad = ((endDeg - 90) * Math.PI) / 180
		const pSweep = repeatLocalToScreen(
			layer,
			cx + Math.cos(rad) * r,
			ringCy + Math.sin(rad) * r,
			cam
		)
		drawKnob(pSweep.sx, pSweep.sy, true)
	} else if (spec.kind === 'grid') {
		const gapX = spec.gapX ?? 24
		const gapY = spec.gapY ?? 24
		const hx0 = repeatLocalToScreen(layer, b.maxX, cy, cam)
		const hx1 = repeatLocalToScreen(layer, b.maxX + gapX, cy, cam)
		const hxMid = repeatLocalToScreen(layer, b.maxX + gapX * 0.5, cy, cam)
		ctx.beginPath()
		ctx.moveTo(hx0.sx, hx0.sy)
		ctx.lineTo(hx1.sx, hx1.sy)
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1.6
		ctx.stroke()
		drawKnob(hxMid.sx, hxMid.sy, false)

		const hy0 = repeatLocalToScreen(layer, cx, b.maxY, cam)
		const hy1 = repeatLocalToScreen(layer, cx, b.maxY + gapY, cam)
		const hyMid = repeatLocalToScreen(layer, cx, b.maxY + gapY * 0.5, cam)
		ctx.beginPath()
		ctx.moveTo(hy0.sx, hy0.sy)
		ctx.lineTo(hy1.sx, hy1.sy)
		ctx.stroke()
		drawKnob(hyMid.sx, hyMid.sy, false)
	} else {
		// Mirror symmetry axis
		const offset = spec.axisOffsetPx ?? 24
		const angRad = ((spec.axisAngleDeg ?? 0) * Math.PI) / 180
		const axX = b.maxX + offset
		const axY = cy
		const halfLen = Math.max(60, Math.max(bw, bh) * 0.75)
		const dirX = -Math.sin(angRad)
		const dirY = Math.cos(angRad)
		const pMid = repeatLocalToScreen(layer, axX, axY, cam)
		const pTop = repeatLocalToScreen(layer, axX - dirX * halfLen, axY - dirY * halfLen, cam)
		const pBot = repeatLocalToScreen(layer, axX + dirX * halfLen, axY + dirY * halfLen, cam)

		ctx.beginPath()
		ctx.moveTo(pTop.sx, pTop.sy)
		ctx.lineTo(pBot.sx, pBot.sy)
		ctx.strokeStyle = 'rgba(19, 15, 12, 0.55)'
		ctx.lineWidth = 3
		ctx.setLineDash([6, 4])
		ctx.stroke()
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1.6
		ctx.stroke()
		ctx.setLineDash([])

		drawKnob(pMid.sx, pMid.sy, true)
		drawKnob(pTop.sx, pTop.sy, false)
		drawKnob(pBot.sx, pBot.sy, false)
	}

	ctx.restore()
}

// ============================================================================
// 7. Non-Destructive Intertwine Crossing Overlay & Interactive Blend Pick
// ============================================================================

export function drawIntertwineOverlay(
	ctx: CanvasRenderingContext2D,
	layer: Layer,
	cam: AnnotatorCam,
	hoverCrossingId: string | null,
	lassoArtPts: ReadonlyArray<{ x: number; y: number }> | null
): void {
	const scene = layer.vectorScene
	if (!scene) return
	const crossings: IntertwineCrossing[] = computeIntertwineCrossings(scene.root)
	const mat = sceneToArtboardMatrix(layer, scene)

	const toScreen = (lx: number, ly: number) => {
		const ax = mat[0] * lx + mat[2] * ly + mat[4]
		const ay = mat[1] * lx + mat[3] * ly + mat[5]
		return { sx: cam.panX + ax * cam.zoom, sy: cam.panY + ay * cam.zoom }
	}

	ctx.save()
	for (const c of crossings) {
		const isHover = c.id === hoverCrossingId
		ctx.beginPath()
		for (const ring of c.rings) {
			if (ring.length < 3) continue
			const p0 = toScreen(ring[0]!.x, ring[0]!.y)
			ctx.moveTo(p0.sx, p0.sy)
			for (let i = 1; i < ring.length; i++) {
				const pi = toScreen(ring[i]!.x, ring[i]!.y)
				ctx.lineTo(pi.sx, pi.sy)
			}
			ctx.closePath()
		}
		if (isHover) {
			ctx.fillStyle = 'rgba(196, 104, 30, 0.34)'
			ctx.fill('evenodd')
			ctx.strokeStyle = '#c4681e'
			ctx.lineWidth = 2.2
			ctx.stroke()
		} else {
			ctx.fillStyle = c.isOverridden ? 'rgba(196, 104, 30, 0.14)' : 'rgba(196, 104, 30, 0.06)'
			ctx.fill('evenodd')
			ctx.strokeStyle = c.isOverridden ? 'rgba(196, 104, 30, 0.72)' : 'rgba(196, 104, 30, 0.42)'
			ctx.lineWidth = 1.25
			ctx.setLineDash([4, 3])
			ctx.stroke()
			ctx.setLineDash([])
		}

		// Subtle center weave indicator dot
		const pc = toScreen(c.centroid.x, c.centroid.y)
		ctx.beginPath()
		ctx.arc(pc.sx, pc.sy, isHover ? 4.5 : 3, 0, Math.PI * 2)
		ctx.fillStyle = c.isOverridden ? '#c4681e' : '#ffffff'
		ctx.fill()
		ctx.strokeStyle = c.isOverridden ? '#ffffff' : '#c4681e'
		ctx.lineWidth = 1.3
		ctx.stroke()
	}

	if (lassoArtPts && lassoArtPts.length >= 2) {
		ctx.beginPath()
		ctx.moveTo(cam.panX + lassoArtPts[0]!.x * cam.zoom, cam.panY + lassoArtPts[0]!.y * cam.zoom)
		for (let i = 1; i < lassoArtPts.length; i++) {
			ctx.lineTo(cam.panX + lassoArtPts[i]!.x * cam.zoom, cam.panY + lassoArtPts[i]!.y * cam.zoom)
		}
		ctx.closePath()
		ctx.fillStyle = 'rgba(196, 104, 30, 0.14)'
		ctx.fill()
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1.8
		ctx.setLineDash([5, 3])
		ctx.stroke()
		ctx.setLineDash([])
	}
	ctx.restore()
}

export function drawBlendPickOverlay(
	ctx: CanvasRenderingContext2D,
	firstLayer: Layer,
	hoverLayer: Layer | null,
	pointerArt: { x: number; y: number } | null,
	cam: AnnotatorCam
): void {
	const c1x = firstLayer.x + firstLayer.width * Math.abs(firstLayer.scaleX) * 0.5
	const c1y = firstLayer.y + firstLayer.height * Math.abs(firstLayer.scaleY) * 0.5
	const s1x = cam.panX + c1x * cam.zoom
	const s1y = cam.panY + c1y * cam.zoom

	ctx.save()
	// Highlight first target box + "1" badge
	ctx.strokeStyle = '#c4681e'
	ctx.lineWidth = 2
	ctx.strokeRect(
		cam.panX + firstLayer.x * cam.zoom,
		cam.panY + firstLayer.y * cam.zoom,
		firstLayer.width * Math.abs(firstLayer.scaleX) * cam.zoom,
		firstLayer.height * Math.abs(firstLayer.scaleY) * cam.zoom
	)

	const targetX = hoverLayer
		? cam.panX + (hoverLayer.x + hoverLayer.width * Math.abs(hoverLayer.scaleX) * 0.5) * cam.zoom
		: pointerArt
			? cam.panX + pointerArt.x * cam.zoom
			: s1x
	const targetY = hoverLayer
		? cam.panY + (hoverLayer.y + hoverLayer.height * Math.abs(hoverLayer.scaleY) * 0.5) * cam.zoom
		: pointerArt
			? cam.panY + pointerArt.y * cam.zoom
			: s1y

	ctx.beginPath()
	ctx.moveTo(s1x, s1y)
	ctx.lineTo(targetX, targetY)
	ctx.strokeStyle = '#c4681e'
	ctx.lineWidth = 1.8
	ctx.setLineDash([6, 4])
	ctx.stroke()
	ctx.setLineDash([])

	const drawBadge = (x: number, y: number, txt: string) => {
		ctx.beginPath()
		ctx.arc(x, y, 9, 0, Math.PI * 2)
		ctx.fillStyle = '#c4681e'
		ctx.fill()
		ctx.strokeStyle = '#ffffff'
		ctx.lineWidth = 1.6
		ctx.stroke()
		ctx.fillStyle = '#ffffff'
		ctx.font = '700 10px "Source Code Pro", monospace'
		ctx.textAlign = 'center'
		ctx.textBaseline = 'middle'
		ctx.fillText(txt, x, y + 0.5)
	}
	drawBadge(s1x, s1y, '1')
	if (hoverLayer && hoverLayer.id !== firstLayer.id) {
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1.8
		ctx.setLineDash([4, 3])
		ctx.strokeRect(
			cam.panX + hoverLayer.x * cam.zoom,
			cam.panY + hoverLayer.y * cam.zoom,
			hoverLayer.width * Math.abs(hoverLayer.scaleX) * cam.zoom,
			hoverLayer.height * Math.abs(hoverLayer.scaleY) * cam.zoom
		)
		ctx.setLineDash([])
		drawBadge(targetX, targetY, '2')
	}
	ctx.restore()
}

// ---------------------------------------------------------------------------
// Phase 5 (M2): Touch Type, Symbol Sprayer & Multi-Artboard On-Canvas Gizmos
// ---------------------------------------------------------------------------

/** Draws live per-glyph Touch Type boxes, corner scale handles, rotation lollipop & path curve guide. */
export function drawTouchTypeOverlay(
	ctx: CanvasRenderingContext2D,
	layer: Layer,
	selectedGlyphIndex: number | null,
	cam: AnnotatorCam
): void {
	if (layer.kind !== 'text' || !layer.textStyle) return
	const ts = layer.textStyle
	const glyphs = layoutTextGlyphs(ts, layer.width, layer.height)
	const toScreen = (lx: number, ly: number) => {
		const a = layerPxToArt(layer, lx, ly)
		return { x: cam.panX + a.ax * cam.zoom, y: cam.panY + a.ay * cam.zoom }
	}

	ctx.save()

	// Draw subtle Type-on-Path curve guide when textMode === 'path'
	if (ts.textMode === 'path' && ts.pathOptions?.path.subPaths.length) {
		ctx.strokeStyle = 'rgba(196, 104, 30, 0.55)'
		ctx.lineWidth = 1.2
		ctx.setLineDash([4, 3])
		for (const sp of ts.pathOptions.path.subPaths) {
			if (sp.nodes.length < 2) continue
			ctx.beginPath()
			const p0 = toScreen(sp.nodes[0]!.x, sp.nodes[0]!.y)
			ctx.moveTo(p0.x, p0.y)
			const segCount = sp.closed ? sp.nodes.length : sp.nodes.length - 1
			for (let i = 0; i < segCount; i++) {
				const a = sp.nodes[i]!
				const b = sp.nodes[(i + 1) % sp.nodes.length]!
				const c1 = toScreen(a.x + a.outX, a.y + a.outY)
				const c2 = toScreen(b.x + b.inX, b.y + b.inY)
				const end = toScreen(b.x, b.y)
				ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, end.x, end.y)
			}
			if (sp.closed) ctx.closePath()
			ctx.stroke()
		}
		ctx.setLineDash([])
	}

	// Draw light dashed glyph outlines for all visible non-space characters
	for (const g of glyphs) {
		if (g.clipped || g.char === ' ' || g.char === '\t' || g.char === '\n') continue
		const isSel = g.index === selectedGlyphIndex
		const handles = getGlyphHandles(g, 20 / Math.max(0.25, cam.zoom * Math.abs(layer.scaleX || 1)))
		const pts = handles.corners.map((c) => toScreen(c.x, c.y))
		ctx.beginPath()
		ctx.moveTo(pts[0]!.x, pts[0]!.y)
		for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y)
		ctx.closePath()

		if (isSel) {
			ctx.fillStyle = 'rgba(196, 104, 30, 0.08)'
			ctx.fill()
			ctx.strokeStyle = '#c4681e'
			ctx.lineWidth = 1.6
			ctx.setLineDash([])
			ctx.stroke()

			// Rotation stem + lollipop handle
			const topMid = toScreen(handles.topMid.x, handles.topMid.y)
			const rotPt = toScreen(handles.rotateHandle.x, handles.rotateHandle.y)
			ctx.beginPath()
			ctx.moveTo(topMid.x, topMid.y)
			ctx.lineTo(rotPt.x, rotPt.y)
			ctx.strokeStyle = '#c4681e'
			ctx.lineWidth = 1.3
			ctx.stroke()

			ctx.beginPath()
			ctx.arc(rotPt.x, rotPt.y, 4.5, 0, Math.PI * 2)
			ctx.fillStyle = '#c4681e'
			ctx.fill()
			ctx.strokeStyle = '#ffffff'
			ctx.lineWidth = 1.3
			ctx.stroke()

			// 4 corner scale squares
			for (const p of pts) {
				ctx.fillStyle = '#ffffff'
				ctx.strokeStyle = '#c4681e'
				ctx.lineWidth = 1.4
				ctx.fillRect(p.x - 3.5, p.y - 3.5, 7, 7)
				ctx.strokeRect(p.x - 3.5, p.y - 3.5, 7, 7)
			}
		} else {
			ctx.strokeStyle = 'rgba(196, 104, 30, 0.35)'
			ctx.lineWidth = 1
			ctx.setLineDash([3, 3])
			ctx.stroke()
			ctx.setLineDash([])
		}
	}
	ctx.restore()
}

/** Draws the crisp Burnished Copper brush circle for all 6 Symbol Sprayer modes. */
export function drawSymbolSprayerOverlay(
	ctx: CanvasRenderingContext2D,
	pointerArt: { x: number; y: number; sx: number; sy: number } | null,
	radiusPx: number,
	mode: SymbolSprayerMode,
	altHeld: boolean,
	cam: AnnotatorCam
): void {
	if (!pointerArt) return
	const r = Math.max(8, radiusPx * cam.zoom)
	const { sx, sy } = pointerArt
	ctx.save()
	ctx.beginPath()
	ctx.arc(sx, sy, r, 0, Math.PI * 2)
	ctx.strokeStyle = altHeld ? '#b9382c' : '#c4681e'
	ctx.lineWidth = 1.6
	ctx.setLineDash(mode === 'spray' ? [5, 3] : [])
	ctx.stroke()
	ctx.setLineDash([])

	// Center crosshair
	ctx.beginPath()
	ctx.moveTo(sx - 5, sy)
	ctx.lineTo(sx + 5, sy)
	ctx.moveTo(sx, sy - 5)
	ctx.lineTo(sx, sy + 5)
	ctx.strokeStyle = '#c4681e'
	ctx.lineWidth = 1.2
	ctx.stroke()

	// Mode pill badge
	const label = altHeld ? `${mode.toUpperCase()} −` : mode.toUpperCase()
	ctx.font = '600 9px "Source Code Pro", monospace'
	const tw = ctx.measureText(label).width
	const bx = sx + r * 0.72 + 4
	const by = sy - r * 0.72 - 14
	ctx.fillStyle = 'rgba(32, 24, 21, 0.86)'
	ctx.beginPath()
	ctx.roundRect(bx, by, tw + 10, 15, 4)
	ctx.fill()
	ctx.fillStyle = '#f5efe6'
	ctx.textAlign = 'left'
	ctx.textBaseline = 'middle'
	ctx.fillText(label, bx + 5, by + 7.5)
	ctx.restore()
}

export interface ArtboardHitResult {
	artboard: ArtboardSpec
	part: 'body' | Exclude<HandleKind, 'rot'>
}

function getArtboardHandlesScreen(ab: ArtboardSpec, cam: AnnotatorCam) {
	const x0 = cam.panX + ab.x * cam.zoom
	const y0 = cam.panY + ab.y * cam.zoom
	const x1 = cam.panX + (ab.x + ab.width) * cam.zoom
	const y1 = cam.panY + (ab.y + ab.height) * cam.zoom
	const xm = (x0 + x1) * 0.5
	const ym = (y0 + y1) * 0.5
	return [
		{ part: 'nw' as const, x: x0, y: y0 },
		{ part: 'n' as const, x: xm, y: y0 },
		{ part: 'ne' as const, x: x1, y: y0 },
		{ part: 'e' as const, x: x1, y: ym },
		{ part: 'se' as const, x: x1, y: y1 },
		{ part: 's' as const, x: xm, y: y1 },
		{ part: 'sw' as const, x: x0, y: y1 },
		{ part: 'w' as const, x: x0, y: ym }
	]
}

export function hitTestArtboards(
	doc: StudioDocument,
	sx: number,
	sy: number,
	cam: AnnotatorCam
): ArtboardHitResult | null {
	const artboards = getEffectiveArtboards(doc)
	const activeId = doc.activeArtboardId ?? artboards[0]?.id

	// Check active artboard resize handles first
	const activeAb = artboards.find((a) => a.id === activeId)
	if (activeAb) {
		for (const h of getArtboardHandlesScreen(activeAb, cam)) {
			if (Math.hypot(sx - h.x, sy - h.y) <= 9) {
				return { artboard: activeAb, part: h.part }
			}
		}
	}

	// Check header label strip or artboard body (topmost last)
	for (let i = artboards.length - 1; i >= 0; i--) {
		const ab = artboards[i]!
		const x0 = cam.panX + ab.x * cam.zoom
		const y0 = cam.panY + ab.y * cam.zoom
		const x1 = cam.panX + (ab.x + ab.width) * cam.zoom
		const y1 = cam.panY + (ab.y + ab.height) * cam.zoom
		if (sx >= x0 && sx <= x1 && sy >= y0 - 22 && sy <= y1) {
			return { artboard: ab, part: 'body' }
		}
	}
	return null
}

/** Draws Multi-Artboard named header labels and active resize handles in Artboard Tool (Shift+O). */
export function drawArtboardsOverlay(
	ctx: CanvasRenderingContext2D,
	doc: StudioDocument,
	activeTool: ToolId,
	draftNew: { x: number; y: number; width: number; height: number } | null,
	cam: AnnotatorCam
): void {
	const hasMulti = Boolean(doc.artboards && doc.artboards.length > 1)
	if (!hasMulti && activeTool !== 'artboard') return

	const artboards = getEffectiveArtboards(doc)
	const activeId = doc.activeArtboardId ?? artboards[0]?.id
	ctx.save()

	for (let i = 0; i < artboards.length; i++) {
		const ab = artboards[i]!
		const isActive = ab.id === activeId
		const x0 = cam.panX + ab.x * cam.zoom
		const y0 = cam.panY + ab.y * cam.zoom
		const bw = ab.width * cam.zoom
		const bh = ab.height * cam.zoom

		// Frame outline
		ctx.strokeStyle =
			activeTool === 'artboard' && isActive
				? '#c4681e'
				: isActive
					? 'rgba(196, 104, 30, 0.55)'
					: 'rgba(120, 102, 88, 0.45)'
		ctx.lineWidth = activeTool === 'artboard' && isActive ? 2 : 1.1
		if (activeTool === 'artboard' && isActive) ctx.setLineDash([6, 4])
		else ctx.setLineDash([])
		ctx.strokeRect(x0, y0, bw, bh)
		ctx.setLineDash([])

		// Artboard title pill directly above top-left corner
		const num = String(i + 1).padStart(2, '0')
		const label = `${num} · ${ab.name}  ${ab.width}×${ab.height}`
		ctx.font = '600 10px "Source Code Pro", monospace'
		const tw = ctx.measureText(label).width
		const pillH = 18
		const pillY = y0 - pillH - 4
		ctx.fillStyle = activeTool === 'artboard' && isActive ? '#c4681e' : 'rgba(32, 24, 21, 0.82)'
		ctx.beginPath()
		ctx.roundRect(x0, pillY, tw + 12, pillH, 4)
		ctx.fill()
		ctx.fillStyle = '#f5efe6'
		ctx.textAlign = 'left'
		ctx.textBaseline = 'middle'
		ctx.fillText(label, x0 + 6, pillY + pillH * 0.5)

		// 8 resize handles on active artboard when Artboard Tool is active
		if (activeTool === 'artboard' && isActive) {
			for (const h of getArtboardHandlesScreen(ab, cam)) {
				ctx.fillStyle = '#ffffff'
				ctx.strokeStyle = '#c4681e'
				ctx.lineWidth = 1.5
				ctx.fillRect(h.x - 4, h.y - 4, 8, 8)
				ctx.strokeRect(h.x - 4, h.y - 4, 8, 8)
			}
		}
	}

	if (draftNew && draftNew.width > 2 && draftNew.height > 2) {
		const x0 = cam.panX + draftNew.x * cam.zoom
		const y0 = cam.panY + draftNew.y * cam.zoom
		const bw = draftNew.width * cam.zoom
		const bh = draftNew.height * cam.zoom
		ctx.fillStyle = 'rgba(196, 104, 30, 0.10)'
		ctx.fillRect(x0, y0, bw, bh)
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1.8
		ctx.setLineDash([5, 3])
		ctx.strokeRect(x0, y0, bw, bh)
		ctx.setLineDash([])
	}

	ctx.restore()
}

// ============================================================================
// 8. Interactive 1/2/3-Point Perspective Grid Overlay & Handle Hit-Testing (Phase 5B)
// ============================================================================

export type PerspectiveGridHandlePart =
	'vp-left' | 'vp-right' | 'vp-vertical' | 'horizon' | 'ground' | 'spine'

const PERSP_PLANE_RGB: Record<PerspectiveActivePlane, { stroke: string; rgb: string }> = {
	left: { stroke: '#c4681e', rgb: '196, 104, 30' },
	right: { stroke: '#3e6b58', rgb: '62, 107, 88' },
	floor: { stroke: '#4f6b7d', rgb: '79, 107, 125' }
}

function getPerspectiveHandlesArt(
	grid: PerspectiveGridSpec
): Array<{ part: PerspectiveGridHandlePart; label: string; x: number; y: number }> {
	const list: Array<{ part: PerspectiveGridHandlePart; label: string; x: number; y: number }> = [
		{
			part: 'vp-left',
			label: grid.mode === '1-point' ? 'VP' : 'VP-L',
			x: grid.vpLeft.x,
			y: grid.horizonY
		},
		{ part: 'horizon', label: 'H', x: grid.spineX, y: grid.horizonY },
		{ part: 'ground', label: 'G', x: grid.spineX, y: grid.groundY },
		{ part: 'spine', label: 'Top', x: grid.spineX, y: grid.groundY - grid.planeHeightPx }
	]
	if (grid.mode !== '1-point') {
		list.push({ part: 'vp-right', label: 'VP-R', x: grid.vpRight.x, y: grid.horizonY })
	}
	if (grid.mode === '3-point') {
		list.push({ part: 'vp-vertical', label: 'VP-V', x: grid.vpVertical.x, y: grid.vpVertical.y })
	}
	return list
}

export function hitTestPerspectiveGridHandle(
	doc: StudioDocument,
	sx: number,
	sy: number,
	cam: AnnotatorCam
): { part: PerspectiveGridHandlePart } | null {
	const grid = doc.perspectiveGrid
	if (!grid?.visible) return null
	for (const h of getPerspectiveHandlesArt(grid)) {
		const hx = cam.panX + h.x * cam.zoom
		const hy = cam.panY + h.y * cam.zoom
		if (Math.hypot(sx - hx, sy - hy) <= 13) {
			return { part: h.part }
		}
	}
	return null
}

/** Draws live 1/2/3-point perspective planes, horizon line, rays & interactive VP handles (Zero Purple). */
export function drawPerspectiveGridOverlay(
	ctx: CanvasRenderingContext2D,
	doc: StudioDocument,
	activeTool: ToolId,
	cam: AnnotatorCam,
	viewW: number,
	hoverPart?: PerspectiveGridHandlePart | null
): void {
	const grid = doc.perspectiveGrid
	if (!grid?.visible) return

	const toScreen = (ax: number, ay: number) => ({
		x: cam.panX + ax * cam.zoom,
		y: cam.panY + ay * cam.zoom
	})
	const cells = Math.max(2, Math.round(grid.gridCells))
	const op = Math.max(0.15, Math.min(1, grid.opacity))

	ctx.save()

	// Draw Floor first, then inactive vertical plane, then active plane on top for clean depth cue
	const planes: PerspectiveActivePlane[] = ['floor', 'left', 'right']
	planes.sort((a, b) => (a === grid.activePlane ? 1 : b === grid.activePlane ? -1 : 0))

	for (const plane of planes) {
		const H = computePlaneHomography(grid, plane)
		if (!H) continue
		const q = getPerspectivePlaneQuad(grid, plane)
		const isActive = grid.activePlane === plane
		const pal = PERSP_PLANE_RGB[plane]

		const tl = toScreen(q.tl.x, q.tl.y)
		const tr = toScreen(q.tr.x, q.tr.y)
		const br = toScreen(q.br.x, q.br.y)
		const bl = toScreen(q.bl.x, q.bl.y)

		// Soft plane tint fill
		ctx.beginPath()
		ctx.moveTo(tl.x, tl.y)
		ctx.lineTo(tr.x, tr.y)
		ctx.lineTo(br.x, br.y)
		ctx.lineTo(bl.x, bl.y)
		ctx.closePath()
		ctx.fillStyle = `rgba(${pal.rgb}, ${((isActive ? 0.11 : 0.035) * op).toFixed(3)})`
		ctx.fill()

		// Projective grid lines (true foreshortened spacing via 3×3 homography!)
		ctx.strokeStyle = `rgba(${pal.rgb}, ${((isActive ? 0.62 : 0.28) * op).toFixed(3)})`
		ctx.lineWidth = isActive ? 1.05 : 0.85
		ctx.beginPath()
		for (let i = 1; i < cells; i++) {
			const f = i / cells
			const u0 = applyHomography(H, f, 0)
			const u1 = applyHomography(H, f, 1)
			const s0 = toScreen(u0.x, u0.y)
			const s1 = toScreen(u1.x, u1.y)
			ctx.moveTo(s0.x, s0.y)
			ctx.lineTo(s1.x, s1.y)

			const v0 = applyHomography(H, 0, f)
			const v1 = applyHomography(H, 1, f)
			const r0 = toScreen(v0.x, v0.y)
			const r1 = toScreen(v1.x, v1.y)
			ctx.moveTo(r0.x, r0.y)
			ctx.lineTo(r1.x, r1.y)
		}
		ctx.stroke()

		// Crisp outer quad border
		ctx.beginPath()
		ctx.moveTo(tl.x, tl.y)
		ctx.lineTo(tr.x, tr.y)
		ctx.lineTo(br.x, br.y)
		ctx.lineTo(bl.x, bl.y)
		ctx.closePath()
		ctx.strokeStyle = `rgba(${pal.rgb}, ${((isActive ? 0.92 : 0.45) * op).toFixed(3)})`
		ctx.lineWidth = isActive ? 1.75 : 1.05
		ctx.stroke()
	}

	// Dashed Horizon Line across full viewport
	const hy = cam.panY + grid.horizonY * cam.zoom
	ctx.beginPath()
	ctx.moveTo(0, hy)
	ctx.lineTo(viewW, hy)
	ctx.strokeStyle = `rgba(196, 104, 30, ${(0.55 * op).toFixed(2)})`
	ctx.lineWidth = 1.15
	ctx.setLineDash([7, 5])
	ctx.stroke()
	ctx.setLineDash([])

	// Draggable VP / Horizon / Ground / Spine diamond handles when Perspective Grid Tool is active
	if (activeTool === 'perspective-grid') {
		for (const h of getPerspectiveHandlesArt(grid)) {
			const p = toScreen(h.x, h.y)
			const isHover = hoverPart === h.part
			const isVp = h.part.startsWith('vp-')
			const r = isHover ? 7.2 : isVp ? 6 : 5.2

			ctx.save()
			ctx.translate(p.x, p.y)
			ctx.rotate(Math.PI / 4)
			ctx.fillStyle = isHover || isVp ? '#c4681e' : '#ffffff'
			ctx.strokeStyle = isHover || isVp ? '#ffffff' : '#c4681e'
			ctx.lineWidth = 1.6
			ctx.fillRect(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44)
			ctx.strokeRect(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44)
			ctx.restore()

			ctx.font = '600 9px "Source Code Pro", monospace'
			const tw = ctx.measureText(h.label).width
			const isCoincident1PtVp =
				grid.mode === '1-point' &&
				h.part === 'vp-left' &&
				Math.hypot(grid.vpLeft.x - grid.spineX, 0) < 28
			const lx = p.x + 9
			const ly = isCoincident1PtVp ? p.y - 22 : p.y - 8
			ctx.fillStyle = isHover ? '#c4681e' : 'rgba(26, 20, 16, 0.86)'
			ctx.beginPath()
			ctx.roundRect(lx, ly, tw + 8, 14, 3)
			ctx.fill()
			ctx.fillStyle = '#f5efe6'
			ctx.textAlign = 'left'
			ctx.textBaseline = 'middle'
			ctx.fillText(h.label, lx + 4, ly + 7.5)
		}
	}

	ctx.restore()
}

/** Draws the live projective trapezoid preview while drawing a Shape (`U`) onto an active perspective plane. */
export function drawPerspectiveDraftQuad(
	ctx: CanvasRenderingContext2D,
	grid: PerspectiveGridSpec,
	x0: number,
	y0: number,
	x1: number,
	y1: number,
	cam: AnnotatorCam
): boolean {
	if (!grid.visible || grid.activePlane === 'none') return false
	const plane = grid.activePlane
	const H = computePlaneHomography(grid, plane)
	const uv0 = unprojectArtToPlaneUv(grid, plane, x0, y0)
	const uv1 = unprojectArtToPlaneUv(grid, plane, x1, y1)
	if (!H || !uv0 || !uv1) return false

	const uMin = Math.max(-0.5, Math.min(1.5, Math.min(uv0.x, uv1.x)))
	const uMax = Math.max(-0.5, Math.min(1.5, Math.max(uv0.x, uv1.x)))
	const vMin = Math.max(-0.5, Math.min(1.5, Math.min(uv0.y, uv1.y)))
	const vMax = Math.max(-0.5, Math.min(1.5, Math.max(uv0.y, uv1.y)))

	const pts = [
		applyHomography(H, uMin, vMin),
		applyHomography(H, uMax, vMin),
		applyHomography(H, uMax, vMax),
		applyHomography(H, uMin, vMax)
	].map((p) => ({ x: cam.panX + p.x * cam.zoom, y: cam.panY + p.y * cam.zoom }))

	const pal = PERSP_PLANE_RGB[plane]
	ctx.save()
	ctx.beginPath()
	ctx.moveTo(pts[0]!.x, pts[0]!.y)
	for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y)
	ctx.closePath()
	ctx.fillStyle = `rgba(${pal.rgb}, 0.16)`
	ctx.fill()
	ctx.strokeStyle = pal.stroke
	ctx.lineWidth = 1.75
	ctx.setLineDash([5, 3])
	ctx.stroke()
	ctx.restore()
	return true
}
