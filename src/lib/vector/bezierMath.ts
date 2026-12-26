// Computational Cubic Bézier Geometry Kernel
// ------------------------------------------
// Description: Exact analytic cubic Bézier evaluation, tight bounding boxes, de Casteljau splitting,
// closest-point projection, adaptive flattening, and Schneider iterative cubic curve fitting.

import { makeId } from '../id'
import type { VectorAnchorNode, VectorPathSpec, VectorSubPath } from '../types'
import { convertShapeSpecToPath } from '../vectorPath'
import { applyMatrixToPoint, IDENTITY_MATRIX, multiplyMatrix } from './matrix2d'
import type { Matrix2D, VectorNode, VectorScene, VectorSceneStats } from './vectorTypes'

export interface Vec2 {
	x: number
	y: number
}

export interface RectBounds {
	minX: number
	minY: number
	maxX: number
	maxY: number
}

export function evalCubic(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
	const mt = 1 - t
	const mt2 = mt * mt
	const t2 = t * t
	const a = mt2 * mt
	const b = 3 * mt2 * t
	const c = 3 * mt * t2
	const d = t2 * t
	return {
		x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
		y: a * p0.y + b * p1.y + c * p2.y + d * p3.y
	}
}

export function evalCubicDeriv(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
	const mt = 1 - t
	const a = 3 * mt * mt
	const b = 6 * mt * t
	const c = 3 * t * t
	return {
		x: a * (p1.x - p0.x) + b * (p2.x - p1.x) + c * (p3.x - p2.x),
		y: a * (p1.y - p0.y) + b * (p2.y - p1.y) + c * (p3.y - p2.y)
	}
}

export function splitCubic(
	p0: Vec2,
	p1: Vec2,
	p2: Vec2,
	p3: Vec2,
	t: number
): { left: [Vec2, Vec2, Vec2, Vec2]; right: [Vec2, Vec2, Vec2, Vec2] } {
	const lerp = (u: Vec2, v: Vec2): Vec2 => ({
		x: u.x + (v.x - u.x) * t,
		y: u.y + (v.y - u.y) * t
	})
	const q0 = lerp(p0, p1)
	const q1 = lerp(p1, p2)
	const q2 = lerp(p2, p3)
	const r0 = lerp(q0, q1)
	const r1 = lerp(q1, q2)
	const s = lerp(r0, r1)
	return {
		left: [p0, q0, r0, s],
		right: [s, r1, q2, p3]
	}
}

function solveQuadraticInUnitInterval(a: number, b: number, c: number): number[] {
	const roots: number[] = []
	if (Math.abs(a) < 1e-10) {
		if (Math.abs(b) > 1e-10) {
			const t = -c / b
			if (t > 0 && t < 1) roots.push(t)
		}
		return roots
	}
	const disc = b * b - 4 * a * c
	if (disc < 0) return roots
	const sq = Math.sqrt(disc)
	const t1 = (-b - sq) / (2 * a)
	const t2 = (-b + sq) / (2 * a)
	if (t1 > 0 && t1 < 1) roots.push(t1)
	if (t2 > 0 && t2 < 1 && Math.abs(t2 - t1) > 1e-7) roots.push(t2)
	return roots
}

/** Exact analytic tight bounding box of a cubic Bézier curve (solving derivative roots). */
export function cubicTightBounds(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2): RectBounds {
	let minX = Math.min(p0.x, p3.x)
	let maxX = Math.max(p0.x, p3.x)
	let minY = Math.min(p0.y, p3.y)
	let maxY = Math.max(p0.y, p3.y)

	const ax = -p0.x + 3 * p1.x - 3 * p2.x + p3.x
	const bx = 2 * (p0.x - 2 * p1.x + p2.x)
	const cx = p1.x - p0.x
	for (const t of solveQuadraticInUnitInterval(ax, bx, cx)) {
		const x = evalCubic(p0, p1, p2, p3, t).x
		if (x < minX) minX = x
		if (x > maxX) maxX = x
	}

	const ay = -p0.y + 3 * p1.y - 3 * p2.y + p3.y
	const by = 2 * (p0.y - 2 * p1.y + p2.y)
	const cy = p1.y - p0.y
	for (const t of solveQuadraticInUnitInterval(ay, by, cy)) {
		const y = evalCubic(p0, p1, p2, p3, t).y
		if (y < minY) minY = y
		if (y > maxY) maxY = y
	}

	return { minX, minY, maxX, maxY }
}

export function mergeBounds(a: RectBounds | null, b: RectBounds | null): RectBounds | null {
	if (!a) return b
	if (!b) return a
	return {
		minX: Math.min(a.minX, b.minX),
		minY: Math.min(a.minY, b.minY),
		maxX: Math.max(a.maxX, b.maxX),
		maxY: Math.max(a.maxY, b.maxY)
	}
}

export function computePathTightBounds(
	spec: VectorPathSpec,
	transform: Matrix2D = IDENTITY_MATRIX
): RectBounds | null {
	let acc: RectBounds | null = null
	for (const sp of spec.subPaths) {
		const n = sp.nodes.length
		if (n === 0) continue
		if (n === 1) {
			const p = applyMatrixToPoint(transform, sp.nodes[0]!.x, sp.nodes[0]!.y)
			acc = mergeBounds(acc, { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y })
			continue
		}
		const segCount = sp.closed ? n : n - 1
		for (let i = 0; i < segCount; i++) {
			const a = sp.nodes[i]!
			const b = sp.nodes[(i + 1) % n]!
			const p0 = applyMatrixToPoint(transform, a.x, a.y)
			const p1 = applyMatrixToPoint(transform, a.x + a.outX, a.y + a.outY)
			const p2 = applyMatrixToPoint(transform, b.x + b.inX, b.y + b.inY)
			const p3 = applyMatrixToPoint(transform, b.x, b.y)
			acc = mergeBounds(acc, cubicTightBounds(p0, p1, p2, p3))
		}
	}
	return acc
}

export function primitiveNodeToPathSpec(node: Extract<VectorNode, { type: 'primitive' }>): VectorPathSpec {
	const raw = convertShapeSpecToPath({
		kind: node.primitiveKind,
		width: Math.max(1, node.width),
		height: Math.max(1, node.height),
		fillColor: '#000000',
		strokeColor: '#000000',
		strokeWidth: 0,
		cornerRadius: node.cornerRadius,
		sides: node.sides
	})
	if (node.x === 0 && node.y === 0) return raw
	return {
		...raw,
		subPaths: raw.subPaths.map((sp) => ({
			...sp,
			nodes: sp.nodes.map((pt) => ({ ...pt, x: pt.x + node.x, y: pt.y + node.y }))
		}))
	}
}

export function computeVectorNodeBounds(
	node: VectorNode,
	parentMatrix: Matrix2D = IDENTITY_MATRIX
): RectBounds | null {
	if (!node.visible) return null
	const m = multiplyMatrix(parentMatrix, node.transform)
	if (node.type === 'group') {
		let acc: RectBounds | null = null
		for (const child of node.children) {
			acc = mergeBounds(acc, computeVectorNodeBounds(child, m))
		}
		return acc
	}
	if (node.type === 'path') {
		return computePathTightBounds(node.path, m)
	}
	if (node.type === 'primitive') {
		return computePathTightBounds(primitiveNodeToPathSpec(node), m)
	}
	// Text approximate bounding box
	const w = node.boxWidth ?? Math.max(node.fontSize * 0.6 * node.text.length, node.fontSize)
	const h = node.boxHeight ?? node.fontSize * (node.lineHeight || 1.15)
	const corners = [
		applyMatrixToPoint(m, node.x, node.y - node.fontSize),
		applyMatrixToPoint(m, node.x + w, node.y - node.fontSize),
		applyMatrixToPoint(m, node.x + w, node.y - node.fontSize + h),
		applyMatrixToPoint(m, node.x, node.y - node.fontSize + h)
	]
	return {
		minX: Math.min(...corners.map((c) => c.x)),
		minY: Math.min(...corners.map((c) => c.y)),
		maxX: Math.max(...corners.map((c) => c.x)),
		maxY: Math.max(...corners.map((c) => c.y))
	}
}

export function computeVectorSceneStats(scene: VectorScene): VectorSceneStats {
	let nodeCount = 0
	let pathCount = 0
	let anchorCount = 0
	const colors = new Set<string>()

	const recordPaint = (paint: { kind: string; color?: string; stops?: { color: string }[] }) => {
		if (paint.kind === 'solid' && paint.color) colors.add(paint.color.toLowerCase())
		else if (paint.stops) {
			for (const st of paint.stops) colors.add(st.color.toLowerCase())
		}
	}

	const walk = (node: VectorNode) => {
		if (!node.visible) return
		if (node.type === 'group') {
			for (const c of node.children) walk(c)
			return
		}
		nodeCount++
		for (const f of node.appearance.fills) {
			if (f.visible) recordPaint(f.paint as { kind: string; color?: string; stops?: { color: string }[] })
		}
		for (const s of node.appearance.strokes) {
			if (s.visible && s.width > 0) {
				recordPaint(s.paint as { kind: string; color?: string; stops?: { color: string }[] })
			}
		}
		if (node.type === 'path') {
			pathCount += node.path.subPaths.length
			for (const sp of node.path.subPaths) anchorCount += sp.nodes.length
		} else if (node.type === 'primitive') {
			pathCount++
			anchorCount += node.primitiveKind === 'line' ? 2 : 4
		} else if (node.type === 'text') {
			pathCount++
		}
	}

	walk(scene.root)
	return { nodeCount, pathCount, anchorCount, colorCount: colors.size }
}

// ---------------------------------------------------------------------------
// Schneider Iterative Cubic Bézier Fitting (Graphics Gems I, Philip J. Schneider)
// ---------------------------------------------------------------------------

function normVec(v: Vec2): Vec2 {
	const l = Math.hypot(v.x, v.y)
	return l > 1e-9 ? { x: v.x / l, y: v.y / l } : { x: 1, y: 0 }
}

function subVec(a: Vec2, b: Vec2): Vec2 {
	return { x: a.x - b.x, y: a.y - b.y }
}

function addVec(a: Vec2, b: Vec2): Vec2 {
	return { x: a.x + b.x, y: a.y + b.y }
}

function scaleVec(v: Vec2, s: number): Vec2 {
	return { x: v.x * s, y: v.y * s }
}

function dotVec(a: Vec2, b: Vec2): number {
	return a.x * b.x + a.y * b.y
}

function distSq(a: Vec2, b: Vec2): number {
	const dx = a.x - b.x
	const dy = a.y - b.y
	return dx * dx + dy * dy
}

function chordLengthParameterize(pts: readonly Vec2[]): number[] {
	const u: number[] = [0]
	for (let i = 1; i < pts.length; i++) {
		u.push(u[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y))
	}
	const total = u[u.length - 1]!
	if (total > 1e-9) {
		for (let i = 1; i < u.length; i++) u[i] = u[i]! / total
	}
	u[u.length - 1] = 1
	return u
}

function generateBezier(
	pts: readonly Vec2[],
	u: readonly number[],
	tHat1: Vec2,
	tHat2: Vec2
): [Vec2, Vec2, Vec2, Vec2] {
	const n = pts.length
	const first = pts[0]!
	const last = pts[n - 1]!
	let c00 = 0
	let c01 = 0
	let c11 = 0
	let x0 = 0
	let x1 = 0

	for (let i = 0; i < n; i++) {
		const t = u[i]!
		const mt = 1 - t
		const b0 = mt * mt * mt
		const b1 = 3 * mt * mt * t
		const b2 = 3 * mt * t * t
		const b3 = t * t * t
		const a1 = scaleVec(tHat1, b1)
		const a2 = scaleVec(tHat2, b2)
		c00 += dotVec(a1, a1)
		c01 += dotVec(a1, a2)
		c11 += dotVec(a2, a2)
		const tmp = subVec(
			pts[i]!,
			addVec(scaleVec(first, b0 + b1), scaleVec(last, b2 + b3))
		)
		x0 += dotVec(a1, tmp)
		x1 += dotVec(a2, tmp)
	}

	const detC0C1 = c00 * c11 - c01 * c01
	let alphaL = 0
	let alphaR = 0
	if (Math.abs(detC0C1) > 1e-9) {
		alphaL = (c11 * x0 - c01 * x1) / detC0C1
		alphaR = (c00 * x1 - c01 * x0) / detC0C1
	}

	const segLen = Math.hypot(last.x - first.x, last.y - first.y)
	const eps = 1e-6 * segLen
	if (alphaL < eps || alphaR < eps) {
		const d = segLen / 3
		return [first, addVec(first, scaleVec(tHat1, d)), addVec(last, scaleVec(tHat2, d)), last]
	}
	return [
		first,
		addVec(first, scaleVec(tHat1, alphaL)),
		addVec(last, scaleVec(tHat2, alphaR)),
		last
	]
}

function computeMaxError(
	pts: readonly Vec2[],
	bez: [Vec2, Vec2, Vec2, Vec2],
	u: readonly number[]
): { maxErrSq: number; splitIdx: number } {
	let maxErrSq = 0
	let splitIdx = Math.floor(pts.length / 2)
	for (let i = 1; i < pts.length - 1; i++) {
		const p = evalCubic(bez[0], bez[1], bez[2], bez[3], u[i]!)
		const err = distSq(p, pts[i]!)
		if (err >= maxErrSq) {
			maxErrSq = err
			splitIdx = i
		}
	}
	return { maxErrSq, splitIdx }
}

function reparameterize(
	pts: readonly Vec2[],
	u: readonly number[],
	bez: [Vec2, Vec2, Vec2, Vec2]
): number[] {
	return u.map((ui, i) => {
		const pt = pts[i]!
		const q = evalCubic(bez[0], bez[1], bez[2], bez[3], ui)
		const q1 = evalCubicDeriv(bez[0], bez[1], bez[2], bez[3], ui)
		const q2x =
			6 * (1 - ui) * (bez[2].x - 2 * bez[1].x + bez[0].x) +
			6 * ui * (bez[3].x - 2 * bez[2].x + bez[1].x)
		const q2y =
			6 * (1 - ui) * (bez[2].y - 2 * bez[1].y + bez[0].y) +
			6 * ui * (bez[3].y - 2 * bez[2].y + bez[1].y)
		const dx = q.x - pt.x
		const dy = q.y - pt.y
		const num = dx * q1.x + dy * q1.y
		const den = q1.x * q1.x + q1.y * q1.y + dx * q2x + dy * q2y
		if (Math.abs(den) < 1e-9) return ui
		return Math.max(0, Math.min(1, ui - num / den))
	})
}

function fitCubicRecursive(
	pts: readonly Vec2[],
	tHat1: Vec2,
	tHat2: Vec2,
	errSq: number,
	out: [Vec2, Vec2, Vec2, Vec2][],
	depth = 0
): void {
	if (pts.length === 2) {
		const d = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y) / 3
		out.push([
			pts[0]!,
			addVec(pts[0]!, scaleVec(tHat1, d)),
			addVec(pts[1]!, scaleVec(tHat2, d)),
			pts[1]!
		])
		return
	}

	let u = chordLengthParameterize(pts)
	let bez = generateBezier(pts, u, tHat1, tHat2)
	let { maxErrSq, splitIdx } = computeMaxError(pts, bez, u)
	if (maxErrSq < errSq || depth >= 10) {
		out.push(bez)
		return
	}
	if (maxErrSq < errSq * 4) {
		for (let iter = 0; iter < 4; iter++) {
			u = reparameterize(pts, u, bez)
			bez = generateBezier(pts, u, tHat1, tHat2)
			const next = computeMaxError(pts, bez, u)
			maxErrSq = next.maxErrSq
			splitIdx = next.splitIdx
			if (maxErrSq < errSq) {
				out.push(bez)
				return
			}
		}
	}

	const split = Math.max(1, Math.min(pts.length - 2, splitIdx))
	const tCenter = normVec(subVec(pts[split - 1]!, pts[split + 1]!))
	fitCubicRecursive(pts.slice(0, split + 1), tHat1, tCenter, errSq, out, depth + 1)
	fitCubicRecursive(
		pts.slice(split),
		scaleVec(tCenter, -1),
		tHat2,
		errSq,
		out,
		depth + 1
	)
}

/**
 * Fits smooth minimal cubic Bézier curves to an ordered polyline (open or closed)
 * using Philip Schneider's algorithm.
 */
export function fitCubicSubPathToPolyline(
	rawPts: readonly Vec2[],
	closed: boolean,
	maxErrorPx = 1.5
): VectorSubPath {
	const pts: Vec2[] = []
	for (const p of rawPts) {
		const prev = pts[pts.length - 1]
		if (!prev || distSq(prev, p) > 1e-4) pts.push(p)
	}
	if (closed && pts.length > 2 && distSq(pts[0]!, pts[pts.length - 1]!) <= 1e-4) {
		pts.pop()
	}
	if (pts.length < 2) {
		return {
			id: makeId('sub'),
			closed: false,
			nodes: pts.map((p) => ({
				id: makeId('pt'),
				x: p.x,
				y: p.y,
				inX: 0,
				inY: 0,
				outX: 0,
				outY: 0,
				kind: 'corner'
			}))
		}
	}
	const seq = closed ? [...pts, pts[0]!] : pts
	const tHat1 = normVec(subVec(seq[1]!, seq[0]!))
	const tHat2 = normVec(subVec(seq[seq.length - 2]!, seq[seq.length - 1]!))
	const segments: [Vec2, Vec2, Vec2, Vec2][] = []
	fitCubicRecursive(seq, tHat1, tHat2, Math.max(0.05, maxErrorPx * maxErrorPx), segments)

	const nodes: VectorAnchorNode[] = []
	for (let i = 0; i < segments.length; i++) {
		const seg = segments[i]!
		if (i === 0) {
			nodes.push({
				id: makeId('pt'),
				x: seg[0].x,
				y: seg[0].y,
				inX: 0,
				inY: 0,
				outX: seg[1].x - seg[0].x,
				outY: seg[1].y - seg[0].y,
				kind: 'smooth'
			})
		} else {
			const prevNode = nodes[nodes.length - 1]!
			prevNode.outX = seg[1].x - prevNode.x
			prevNode.outY = seg[1].y - prevNode.y
		}
		if (closed && i === segments.length - 1) {
			const first = nodes[0]!
			first.inX = seg[2].x - first.x
			first.inY = seg[2].y - first.y
		} else {
			nodes.push({
				id: makeId('pt'),
				x: seg[3].x,
				y: seg[3].y,
				inX: seg[2].x - seg[3].x,
				inY: seg[2].y - seg[3].y,
				outX: 0,
				outY: 0,
				kind: 'smooth'
			})
		}
	}
	return { id: makeId('sub'), closed, nodes }
}

