// Illustrator-Class Cubic Bézier Path Engine
// ------------------------------------------
// Description: Pure zero-dependency cubic Bézier path serialization, parametric primitive-to-path
// conversion, exact de Casteljau curve splitting, anchor/handle/segment hit-testing, handle
// symmetry constraints, Catmull-Rom curvature smoothing, and exact bounding-box reframing.

import { makeId } from './id'
import type {
	VectorAnchorKind,
	VectorAnchorNode,
	VectorPathSpec,
	VectorShapeSpec,
	VectorSubPath
} from './types'

/** Exact 4-segment cubic Bézier unit-circle tangent constant: 4 * (sqrt(2) - 1) / 3. */
export const BEZIER_CIRCLE_KAPPA = 0.5522847498307936

function fmt(n: number): string {
	const r = Math.round(n * 100) / 100
	return Object.is(r, -0) ? '0' : String(r)
}

export function createCornerNode(x: number, y: number, id = makeId('pt')): VectorAnchorNode {
	return { id, x, y, inX: 0, inY: 0, outX: 0, outY: 0, kind: 'corner' }
}

export function isCurvedSegment(a: VectorAnchorNode, b: VectorAnchorNode): boolean {
	return Math.hypot(a.outX, a.outY) > 1e-3 || Math.hypot(b.inX, b.inY) > 1e-3
}

/** Serializes a `VectorPathSpec` into an SVG `<path d="..." />` command string. */
export function serializeVectorPathD(spec: VectorPathSpec): string {
	const parts: string[] = []
	for (const sub of spec.subPaths) {
		const nodes = sub.nodes
		if (nodes.length === 0) continue
		const first = nodes[0]!
		parts.push(`M ${fmt(first.x)} ${fmt(first.y)}`)
		if (nodes.length === 1) {
			if (sub.closed) parts.push('Z')
			continue
		}
		const segCount = sub.closed ? nodes.length : nodes.length - 1
		for (let i = 0; i < segCount; i++) {
			const a = nodes[i]!
			const b = nodes[(i + 1) % nodes.length]!
			if (isCurvedSegment(a, b)) {
				parts.push(
					`C ${fmt(a.x + a.outX)} ${fmt(a.y + a.outY)} ${fmt(b.x + b.inX)} ${fmt(b.y + b.inY)} ${fmt(b.x)} ${fmt(b.y)}`
				)
			} else {
				parts.push(`L ${fmt(b.x)} ${fmt(b.y)}`)
			}
		}
		if (sub.closed) parts.push('Z')
	}
	return parts.join(' ')
}

/** Evaluates a cubic Bézier segment at `t in [0, 1]`. */
export function evaluateCubicSegment(
	a: VectorAnchorNode,
	b: VectorAnchorNode,
	t: number
): { x: number; y: number } {
	const u = 1 - t
	const tt = t * t
	const uu = u * u
	const uuu = uu * u
	const ttt = tt * t
	const c1x = a.x + a.outX
	const c1y = a.y + a.outY
	const c2x = b.x + b.inX
	const c2y = b.y + b.inY
	return {
		x: uuu * a.x + 3 * uu * t * c1x + 3 * u * tt * c2x + ttt * b.x,
		y: uuu * a.y + 3 * uu * t * c1y + 3 * u * tt * c2y + ttt * b.y
	}
}

/**
 * Exact de Casteljau subdivision of segment `(a -> b)` at `t in (0, 1)`.
 * Preserves the exact geometric curve with 0.00px deviation.
 */
export function splitCubicSegmentAt(
	a: VectorAnchorNode,
	b: VectorAnchorNode,
	tRaw: number,
	newNodeId = makeId('pt')
): {
	prevNode: VectorAnchorNode
	insertedNode: VectorAnchorNode
	nextNode: VectorAnchorNode
} {
	const t = Math.max(0.01, Math.min(0.99, tRaw))
	if (!isCurvedSegment(a, b)) {
		const mx = a.x + (b.x - a.x) * t
		const my = a.y + (b.y - a.y) * t
		return {
			prevNode: { ...a },
			insertedNode: createCornerNode(mx, my, newNodeId),
			nextNode: { ...b }
		}
	}

	const p0x = a.x
	const p0y = a.y
	const p1x = a.x + a.outX
	const p1y = a.y + a.outY
	const p2x = b.x + b.inX
	const p2y = b.y + b.inY
	const p3x = b.x
	const p3y = b.y

	const q0x = p0x + (p1x - p0x) * t
	const q0y = p0y + (p1y - p0y) * t
	const q1x = p1x + (p2x - p1x) * t
	const q1y = p1y + (p2y - p1y) * t
	const q2x = p2x + (p3x - p2x) * t
	const q2y = p2y + (p3y - p2y) * t

	const r0x = q0x + (q1x - q0x) * t
	const r0y = q0y + (q1y - q0y) * t
	const r1x = q1x + (q2x - q1x) * t
	const r1y = q1y + (q2y - q1y) * t

	const sx = r0x + (r1x - r0x) * t
	const sy = r0y + (r1y - r0y) * t

	return {
		prevNode: {
			...a,
			outX: q0x - p0x,
			outY: q0y - p0y,
			kind: a.kind === 'symmetric' ? 'smooth' : a.kind
		},
		insertedNode: {
			id: newNodeId,
			x: sx,
			y: sy,
			inX: r0x - sx,
			inY: r0y - sy,
			outX: r1x - sx,
			outY: r1y - sy,
			kind: 'smooth'
		},
		nextNode: {
			...b,
			inX: q2x - p3x,
			inY: q2y - p3y,
			kind: b.kind === 'symmetric' ? 'smooth' : b.kind
		}
	}
}

/** Converts any parametric `VectorShapeSpec` primitive into an editable cubic Bézier `VectorPathSpec`. */
export function convertShapeSpecToPath(spec: VectorShapeSpec): VectorPathSpec {
	if (spec.kind === 'path' && spec.path) {
		return structuredClone(spec.path)
	}
	const w = Math.max(8, Math.round(spec.width))
	const h = Math.max(8, Math.round(spec.height))
	const sw = Math.max(0, spec.strokeWidth)
	const pad = sw * 0.5 + 1
	const iw = Math.max(2, w - pad * 2)
	const ih = Math.max(2, h - pad * 2)
	const x0 = pad
	const y0 = pad
	const x1 = pad + iw
	const y1 = pad + ih
	const cx = w * 0.5
	const cy = h * 0.5

	switch (spec.kind) {
		case 'rect':
			return {
				subPaths: [
					{
						id: makeId('sub'),
						closed: true,
						nodes: [
							createCornerNode(x0, y0),
							createCornerNode(x1, y0),
							createCornerNode(x1, y1),
							createCornerNode(x0, y1)
						]
					}
				]
			}

		case 'rounded-rect': {
			const r = Math.max(
				0,
				Math.min(Math.min(iw, ih) * 0.48, spec.cornerRadius ?? Math.min(iw, ih) * 0.18)
			)
			if (r < 0.5) {
				return convertShapeSpecToPath({ ...spec, kind: 'rect' })
			}
			const k = r * BEZIER_CIRCLE_KAPPA
			return {
				subPaths: [
					{
						id: makeId('sub'),
						closed: true,
						nodes: [
							{
								id: makeId('pt'),
								x: x0 + r,
								y: y0,
								inX: -k,
								inY: 0,
								outX: 0,
								outY: 0,
								kind: 'smooth'
							},
							{
								id: makeId('pt'),
								x: x1 - r,
								y: y0,
								inX: 0,
								inY: 0,
								outX: k,
								outY: 0,
								kind: 'smooth'
							},
							{
								id: makeId('pt'),
								x: x1,
								y: y0 + r,
								inX: 0,
								inY: -k,
								outX: 0,
								outY: 0,
								kind: 'smooth'
							},
							{
								id: makeId('pt'),
								x: x1,
								y: y1 - r,
								inX: 0,
								inY: 0,
								outX: 0,
								outY: k,
								kind: 'smooth'
							},
							{
								id: makeId('pt'),
								x: x1 - r,
								y: y1,
								inX: k,
								inY: 0,
								outX: 0,
								outY: 0,
								kind: 'smooth'
							},
							{
								id: makeId('pt'),
								x: x0 + r,
								y: y1,
								inX: 0,
								inY: 0,
								outX: -k,
								outY: 0,
								kind: 'smooth'
							},
							{
								id: makeId('pt'),
								x: x0,
								y: y1 - r,
								inX: 0,
								inY: k,
								outX: 0,
								outY: 0,
								kind: 'smooth'
							},
							{
								id: makeId('pt'),
								x: x0,
								y: y0 + r,
								inX: 0,
								inY: 0,
								outX: 0,
								outY: -k,
								kind: 'smooth'
							}
						]
					}
				]
			}
		}

		case 'ellipse': {
			const rx = iw * 0.5
			const ry = ih * 0.5
			const kx = rx * BEZIER_CIRCLE_KAPPA
			const ky = ry * BEZIER_CIRCLE_KAPPA
			return {
				subPaths: [
					{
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
				]
			}
		}

		case 'polygon': {
			const sides = Math.max(3, Math.round(spec.sides ?? 6))
			const rx = iw * 0.5
			const ry = ih * 0.5
			const nodes: VectorAnchorNode[] = []
			for (let i = 0; i < sides; i++) {
				const ang = -Math.PI * 0.5 + (i * Math.PI * 2) / sides
				nodes.push(createCornerNode(cx + Math.cos(ang) * rx, cy + Math.sin(ang) * ry))
			}
			return { subPaths: [{ id: makeId('sub'), closed: true, nodes }] }
		}

		case 'star': {
			const points = Math.max(4, Math.round(spec.sides ?? 5))
			const rx = iw * 0.5
			const ry = ih * 0.5
			const nodes: VectorAnchorNode[] = []
			for (let i = 0; i < points * 2; i++) {
				const ang = -Math.PI * 0.5 + (i * Math.PI) / points
				const scale = i % 2 === 0 ? 1 : 0.44
				nodes.push(
					createCornerNode(cx + Math.cos(ang) * rx * scale, cy + Math.sin(ang) * ry * scale)
				)
			}
			return { subPaths: [{ id: makeId('sub'), closed: true, nodes }] }
		}

		case 'line':
			return {
				subPaths: [
					{
						id: makeId('sub'),
						closed: false,
						nodes: [createCornerNode(x0, y1), createCornerNode(x1, y0)]
					}
				],
				strokeLinecap: 'round'
			}

		case 'arrow': {
			const head = Math.max(8, Math.min(iw, ih) * 0.28)
			const ang = Math.atan2(y0 - y1, x1 - x0)
			const hx1 = x1 - head * Math.cos(ang - 0.5)
			const hy1 = y0 - head * Math.sin(ang - 0.5)
			const hx2 = x1 - head * Math.cos(ang + 0.5)
			const hy2 = y0 - head * Math.sin(ang + 0.5)
			return {
				subPaths: [
					{
						id: makeId('sub'),
						closed: false,
						nodes: [createCornerNode(x0, y1), createCornerNode(x1, y0)]
					},
					{
						id: makeId('sub'),
						closed: false,
						nodes: [
							createCornerNode(hx1, hy1),
							createCornerNode(x1, y0),
							createCornerNode(hx2, hy2)
						]
					}
				],
				strokeLinecap: 'round',
				strokeLinejoin: 'round'
			}
		}

		case 'path':
		default:
			return { subPaths: [] }
	}
}

export type VectorPathHit =
	| { kind: 'handle'; subPathId: string; nodeId: string; which: 'in' | 'out' }
	| {
			kind: 'anchor'
			subPathId: string
			nodeId: string
			isFirstOfOpen: boolean
			isLastOfOpen: boolean
	  }
	| {
			kind: 'segment'
			subPathId: string
			segIndex: number
			t: number
			x: number
			y: number
			dist: number
	  }

/**
 * Returns the set of anchor IDs whose Bézier tangent handles should be displayed and hit-tested:
 * every selected node plus its immediate segment neighbors (or all nodes when none are selected
 * on small/medium paths with <= 12 total anchors).
 */
export function collectVisibleHandleNodeIds(
	spec: VectorPathSpec,
	selectedNodeIds: readonly string[]
): Set<string> {
	const visible = new Set<string>()
	if (selectedNodeIds.length === 0) {
		const total = spec.subPaths.reduce((acc, sp) => acc + sp.nodes.length, 0)
		if (total <= 12) {
			for (const sp of spec.subPaths) {
				for (const node of sp.nodes) visible.add(node.id)
			}
		}
		return visible
	}
	const selSet = new Set(selectedNodeIds)
	for (const sp of spec.subPaths) {
		const n = sp.nodes.length
		for (let i = 0; i < n; i++) {
			const node = sp.nodes[i]!
			if (!selSet.has(node.id)) continue
			visible.add(node.id)
			if (i > 0) visible.add(sp.nodes[i - 1]!.id)
			else if (sp.closed && n > 1) visible.add(sp.nodes[n - 1]!.id)
			if (i < n - 1) visible.add(sp.nodes[i + 1]!.id)
			else if (sp.closed && n > 1) visible.add(sp.nodes[0]!.id)
		}
	}
	return visible
}

/**
 * Hit-tests handles (on visible/selected nodes), anchor points, and curve segments in layer-local coordinates.
 */
export function hitTestVectorPath(
	spec: VectorPathSpec,
	lx: number,
	ly: number,
	tolerancePx: number,
	visibleHandleNodeIds?: ReadonlySet<string>
): VectorPathHit | null {
	const tol = Math.max(2, tolerancePx)

	// 1. Control handles first so overlapping handles remain draggable
	for (const sub of spec.subPaths) {
		for (const node of sub.nodes) {
			if (visibleHandleNodeIds && !visibleHandleNodeIds.has(node.id)) continue
			if (Math.hypot(node.outX, node.outY) > 0.5) {
				if (Math.hypot(lx - (node.x + node.outX), ly - (node.y + node.outY)) <= tol) {
					return { kind: 'handle', subPathId: sub.id, nodeId: node.id, which: 'out' }
				}
			}
			if (Math.hypot(node.inX, node.inY) > 0.5) {
				if (Math.hypot(lx - (node.x + node.inX), ly - (node.y + node.inY)) <= tol) {
					return { kind: 'handle', subPathId: sub.id, nodeId: node.id, which: 'in' }
				}
			}
		}
	}

	// 2. Anchor points
	for (const sub of spec.subPaths) {
		for (let i = 0; i < sub.nodes.length; i++) {
			const node = sub.nodes[i]!
			if (Math.hypot(lx - node.x, ly - node.y) <= tol) {
				return {
					kind: 'anchor',
					subPathId: sub.id,
					nodeId: node.id,
					isFirstOfOpen: !sub.closed && i === 0 && sub.nodes.length >= 2,
					isLastOfOpen: !sub.closed && i === sub.nodes.length - 1 && sub.nodes.length >= 2
				}
			}
		}
	}

	// 3. Curve / line segments
	let bestSeg: Extract<VectorPathHit, { kind: 'segment' }> | null = null
	for (const sub of spec.subPaths) {
		if (sub.nodes.length < 2) continue
		const segCount = sub.closed ? sub.nodes.length : sub.nodes.length - 1
		for (let i = 0; i < segCount; i++) {
			const a = sub.nodes[i]!
			const b = sub.nodes[(i + 1) % sub.nodes.length]!
			const steps = isCurvedSegment(a, b) ? 24 : 1
			let prev = { x: a.x, y: a.y, t: 0 }
			for (let s = 1; s <= steps; s++) {
				const t = s / steps
				const cur = s === steps ? { x: b.x, y: b.y } : evaluateCubicSegment(a, b, t)
				const dx = cur.x - prev.x
				const dy = cur.y - prev.y
				const lenSq = dx * dx + dy * dy
				const localU =
					lenSq > 1e-6
						? Math.max(0, Math.min(1, ((lx - prev.x) * dx + (ly - prev.y) * dy) / lenSq))
						: 0
				const px = prev.x + dx * localU
				const py = prev.y + dy * localU
				const dist = Math.hypot(lx - px, ly - py)
				const hitT = prev.t + (t - prev.t) * localU
				if (dist <= tol && (!bestSeg || dist < bestSeg.dist)) {
					bestSeg = {
						kind: 'segment',
						subPathId: sub.id,
						segIndex: i,
						t: Math.max(0.02, Math.min(0.98, hitT)),
						x: px,
						y: py,
						dist
					}
				}
				prev = { x: cur.x, y: cur.y, t }
			}
		}
	}

	return bestSeg
}

/** Updates a node's incoming or outgoing Bézier handle respecting `symmetric | smooth | corner` coupling. */
export function applyAnchorHandleDrag(
	node: VectorAnchorNode,
	which: 'in' | 'out',
	relX: number,
	relY: number,
	breakCorner = false
): VectorAnchorNode {
	const nextKind: VectorAnchorKind = breakCorner ? 'corner' : node.kind
	const len = Math.hypot(relX, relY)

	if (which === 'out') {
		if (nextKind === 'symmetric') {
			return { ...node, kind: nextKind, outX: relX, outY: relY, inX: -relX, inY: -relY }
		}
		if (nextKind === 'smooth' && len > 1e-4) {
			const oppLen = Math.hypot(node.inX, node.inY)
			const ux = -relX / len
			const uy = -relY / len
			return {
				...node,
				kind: nextKind,
				outX: relX,
				outY: relY,
				inX: ux * oppLen,
				inY: uy * oppLen
			}
		}
		return { ...node, kind: nextKind, outX: relX, outY: relY }
	}

	if (nextKind === 'symmetric') {
		return { ...node, kind: nextKind, inX: relX, inY: relY, outX: -relX, outY: -relY }
	}
	if (nextKind === 'smooth' && len > 1e-4) {
		const oppLen = Math.hypot(node.outX, node.outY)
		const ux = -relX / len
		const uy = -relY / len
		return {
			...node,
			kind: nextKind,
			inX: relX,
			inY: relY,
			outX: ux * oppLen,
			outY: uy * oppLen
		}
	}
	return { ...node, kind: nextKind, inX: relX, inY: relY }
}

/** Toggles an anchor node between a sharp `'corner'` (`handles = 0`) and a Catmull-Rom `'smooth'` curve. */
export function toggleNodeAnchorKind(subPath: VectorSubPath, nodeId: string): VectorSubPath {
	const idx = subPath.nodes.findIndex((n) => n.id === nodeId)
	if (idx === -1) return subPath
	const node = subPath.nodes[idx]!
	const hasHandles = Math.hypot(node.inX, node.inY) > 0.5 || Math.hypot(node.outX, node.outY) > 0.5

	const nextNodes = [...subPath.nodes]
	if (hasHandles) {
		nextNodes[idx] = { ...node, inX: 0, inY: 0, outX: 0, outY: 0, kind: 'corner' }
		return { ...subPath, nodes: nextNodes }
	}

	const n = subPath.nodes.length
	const prev =
		idx > 0 ? subPath.nodes[idx - 1]! : subPath.closed ? subPath.nodes[n - 1]! : subPath.nodes[idx]!
	const next =
		idx < n - 1 ? subPath.nodes[idx + 1]! : subPath.closed ? subPath.nodes[0]! : subPath.nodes[idx]!
	const tx = (next.x - prev.x) * 0.25
	const ty = (next.y - prev.y) * 0.25
	nextNodes[idx] = {
		...node,
		inX: -tx,
		inY: -ty,
		outX: tx,
		outY: ty,
		kind: 'smooth'
	}
	return { ...subPath, nodes: nextNodes }
}

/** Auto-solves Catmull-Rom smooth handles for `'smooth'` / `'symmetric'` nodes in Curvature Pen mode. */
export function applyCurvatureAutoHandles(subPath: VectorSubPath): VectorSubPath {
	const n = subPath.nodes.length
	if (n < 2) return subPath
	const nextNodes = subPath.nodes.map((node, i) => {
		if (node.kind === 'corner') {
			return { ...node, inX: 0, inY: 0, outX: 0, outY: 0 }
		}
		const prev = i > 0 ? subPath.nodes[i - 1]! : subPath.closed ? subPath.nodes[n - 1]! : node
		const next = i < n - 1 ? subPath.nodes[i + 1]! : subPath.closed ? subPath.nodes[0]! : node
		const tx = (next.x - prev.x) * 0.24
		const ty = (next.y - prev.y) * 0.24
		return {
			...node,
			inX: !subPath.closed && i === 0 ? 0 : -tx,
			inY: !subPath.closed && i === 0 ? 0 : -ty,
			outX: !subPath.closed && i === n - 1 ? 0 : tx,
			outY: !subPath.closed && i === n - 1 ? 0 : ty
		}
	})
	return { ...subPath, nodes: nextNodes }
}

/** Inserts a new smooth/corner anchor node onto segment `segIndex` at parameter `t` via de Casteljau. */
export function insertAnchorOnSubPath(
	subPath: VectorSubPath,
	segIndex: number,
	t: number
): { subPath: VectorSubPath; insertedNodeId: string } {
	const n = subPath.nodes.length
	if (n < 2) return { subPath, insertedNodeId: '' }
	const nextIdx = (segIndex + 1) % n
	const a = subPath.nodes[segIndex]!
	const b = subPath.nodes[nextIdx]!
	const split = splitCubicSegmentAt(a, b, t)
	const nextNodes = [...subPath.nodes]
	nextNodes[segIndex] = split.prevNode
	nextNodes[nextIdx] = split.nextNode
	if (nextIdx === 0 && subPath.closed) {
		nextNodes.push(split.insertedNode)
	} else {
		nextNodes.splice(segIndex + 1, 0, split.insertedNode)
	}
	return {
		subPath: { ...subPath, nodes: nextNodes },
		insertedNodeId: split.insertedNode.id
	}
}

function cubicAxisExtrema(p0: number, p1: number, p2: number, p3: number): [number, number] {
	let min = Math.min(p0, p3)
	let max = Math.max(p0, p3)
	// Derivative of cubic is 3 * (a*t^2 + b*t + c) = 0
	const a = -p0 + 3 * p1 - 3 * p2 + p3
	const b = 2 * (p0 - 2 * p1 + p2)
	const c = p1 - p0

	const evalAt = (t: number) => {
		if (t <= 0 || t >= 1 || !Number.isFinite(t)) return
		const u = 1 - t
		const v = u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3
		if (v < min) min = v
		if (v > max) max = v
	}

	if (Math.abs(a) < 1e-8) {
		if (Math.abs(b) > 1e-8) evalAt(-c / b)
	} else {
		const disc = b * b - 4 * a * c
		if (disc >= 0) {
			const s = Math.sqrt(disc)
			evalAt((-b + s) / (2 * a))
			evalAt((-b - s) / (2 * a))
		}
	}
	return [min, max]
}

/** Computes exact analytic bounding box of all cubic Bézier segments in `spec`. */
export function computeVectorPathBounds(
	spec: VectorPathSpec
): { minX: number; minY: number; maxX: number; maxY: number } | null {
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	let hasAny = false

	for (const sub of spec.subPaths) {
		const nodes = sub.nodes
		if (nodes.length === 0) continue
		hasAny = true
		if (nodes.length === 1) {
			const pt = nodes[0]!
			minX = Math.min(minX, pt.x)
			maxX = Math.max(maxX, pt.x)
			minY = Math.min(minY, pt.y)
			maxY = Math.max(maxY, pt.y)
			continue
		}
		const segCount = sub.closed ? nodes.length : nodes.length - 1
		for (let i = 0; i < segCount; i++) {
			const a = nodes[i]!
			const b = nodes[(i + 1) % nodes.length]!
			const [x0, x1] = cubicAxisExtrema(a.x, a.x + a.outX, b.x + b.inX, b.x)
			const [y0, y1] = cubicAxisExtrema(a.y, a.y + a.outY, b.y + b.inY, b.y)
			if (x0 < minX) minX = x0
			if (x1 > maxX) maxX = x1
			if (y0 < minY) minY = y0
			if (y1 > maxY) maxY = y1
		}
	}

	return hasAny ? { minX, minY, maxX, maxY } : null
}

/**
 * Reframes a `VectorPathSpec` after anchor edits so its local coordinates sit neatly inside
 * `[pad .. width-pad, pad .. height-pad]` while preserving exact artboard positions!
 */
export function reframeVectorPathBounds(
	spec: VectorPathSpec,
	layerX: number,
	layerY: number,
	strokeWidth = 2
): {
	path: VectorPathSpec
	x: number
	y: number
	width: number
	height: number
} {
	const bounds = computeVectorPathBounds(spec)
	const pad = Math.ceil(Math.max(2, strokeWidth * 0.5 + 2))
	if (!bounds) {
		return { path: spec, x: layerX, y: layerY, width: 32, height: 32 }
	}
	const shiftX = Math.floor(bounds.minX - pad)
	const shiftY = Math.floor(bounds.minY - pad)
	const rawW = bounds.maxX - shiftX + pad
	const rawH = bounds.maxY - shiftY + pad
	const width = Math.max(12, Math.ceil(rawW))
	const height = Math.max(12, Math.ceil(rawH))

	const path: VectorPathSpec = {
		...spec,
		subPaths: spec.subPaths.map((sub) => ({
			...sub,
			nodes: sub.nodes.map((node) => ({
				...node,
				x: Math.round((node.x - shiftX) * 100) / 100,
				y: Math.round((node.y - shiftY) * 100) / 100
			}))
		}))
	}

	return {
		path,
		x: layerX + shiftX,
		y: layerY + shiftY,
		width,
		height
	}
}

export type VectorNodeAlignMode = 'left' | 'center-x' | 'right' | 'top' | 'middle-y' | 'bottom'

function computeCatmullTangent(subPath: VectorSubPath, idx: number): { tx: number; ty: number } {
	const n = subPath.nodes.length
	const node = subPath.nodes[idx]!
	const prev = idx > 0 ? subPath.nodes[idx - 1]! : subPath.closed ? subPath.nodes[n - 1]! : node
	const next = idx < n - 1 ? subPath.nodes[idx + 1]! : subPath.closed ? subPath.nodes[0]! : node
	return { tx: (next.x - prev.x) * 0.25, ty: (next.y - prev.y) * 0.25 }
}

/**
 * Sets an anchor's explicit constraint kind (`'corner' | 'smooth' | 'symmetric'`) while
 * intelligently aligning or synthesizing its Bézier handles instead of discarding geometry.
 */
export function setNodeAnchorKind(
	subPath: VectorSubPath,
	nodeId: string,
	kind: VectorAnchorKind
): VectorSubPath {
	const idx = subPath.nodes.findIndex((n) => n.id === nodeId)
	if (idx === -1) return subPath
	const node = subPath.nodes[idx]!
	const nextNodes = [...subPath.nodes]

	if (kind === 'corner') {
		nextNodes[idx] = { ...node, kind: 'corner' }
		return { ...subPath, nodes: nextNodes }
	}

	const inLen = Math.hypot(node.inX, node.inY)
	const outLen = Math.hypot(node.outX, node.outY)

	// Synthesize smooth handles if both handles are currently retracted
	if (inLen <= 0.5 && outLen <= 0.5) {
		const { tx, ty } = computeCatmullTangent(subPath, idx)
		nextNodes[idx] = {
			...node,
			inX: -tx,
			inY: -ty,
			outX: tx,
			outY: ty,
			kind
		}
		return { ...subPath, nodes: nextNodes }
	}

	// Determine unified tangent direction pointing from `in` toward `out`
	let dirX = 0
	let dirY = 0
	if (outLen > 0.5 && inLen > 0.5) {
		dirX = node.outX / outLen - node.inX / inLen
		dirY = node.outY / outLen - node.inY / inLen
		if (Math.hypot(dirX, dirY) < 1e-4) {
			// Handles were folded on top of each other: fall back to perpendicular/out direction
			dirX = node.outX
			dirY = node.outY
		}
	} else if (outLen > 0.5) {
		dirX = node.outX
		dirY = node.outY
	} else {
		dirX = -node.inX
		dirY = -node.inY
	}

	const dLen = Math.hypot(dirX, dirY)
	if (dLen < 1e-4) {
		const { tx, ty } = computeCatmullTangent(subPath, idx)
		nextNodes[idx] = { ...node, inX: -tx, inY: -ty, outX: tx, outY: ty, kind }
		return { ...subPath, nodes: nextNodes }
	}
	const ux = dirX / dLen
	const uy = dirY / dLen

	if (kind === 'symmetric') {
		const symLen = inLen > 0.5 && outLen > 0.5 ? (inLen + outLen) * 0.5 : Math.max(inLen, outLen)
		nextNodes[idx] = {
			...node,
			inX: -ux * symLen,
			inY: -uy * symLen,
			outX: ux * symLen,
			outY: uy * symLen,
			kind: 'symmetric'
		}
		return { ...subPath, nodes: nextNodes }
	}

	// Smooth: keep individual non-zero lengths, or mirror the active handle if the opposite was zero
	const finalIn = inLen > 0.5 ? inLen : outLen
	const finalOut = outLen > 0.5 ? outLen : inLen
	nextNodes[idx] = {
		...node,
		inX: -ux * finalIn,
		inY: -uy * finalIn,
		outX: ux * finalOut,
		outY: uy * finalOut,
		kind: 'smooth'
	}
	return { ...subPath, nodes: nextNodes }
}

/** Retracts incoming, outgoing, or both Bézier handles on an anchor node to `(0, 0)`. */
export function retractNodeHandles(
	subPath: VectorSubPath,
	nodeId: string,
	which: 'in' | 'out' | 'both'
): VectorSubPath {
	const idx = subPath.nodes.findIndex((n) => n.id === nodeId)
	if (idx === -1) return subPath
	const node = subPath.nodes[idx]!
	const nextNodes = [...subPath.nodes]
	if (which === 'both') {
		nextNodes[idx] = { ...node, inX: 0, inY: 0, outX: 0, outY: 0, kind: 'corner' }
	} else if (which === 'in') {
		nextNodes[idx] = {
			...node,
			inX: 0,
			inY: 0,
			kind: node.kind === 'symmetric' ? 'corner' : node.kind
		}
	} else {
		nextNodes[idx] = {
			...node,
			outX: 0,
			outY: 0,
			kind: node.kind === 'symmetric' ? 'corner' : node.kind
		}
	}
	return { ...subPath, nodes: nextNodes }
}

/** Mirrors/equalizes both Bézier handles on an anchor node into symmetric collinear tangents. */
export function equalizeNodeHandles(
	subPath: VectorSubPath,
	nodeId: string,
	source: 'avg' | 'in' | 'out' = 'avg'
): VectorSubPath {
	const idx = subPath.nodes.findIndex((n) => n.id === nodeId)
	if (idx === -1) return subPath
	const node = subPath.nodes[idx]!
	if (source === 'in' && Math.hypot(node.inX, node.inY) > 0.5) {
		const nextNodes = [...subPath.nodes]
		nextNodes[idx] = { ...node, outX: -node.inX, outY: -node.inY, kind: 'symmetric' }
		return { ...subPath, nodes: nextNodes }
	}
	if (source === 'out' && Math.hypot(node.outX, node.outY) > 0.5) {
		const nextNodes = [...subPath.nodes]
		nextNodes[idx] = { ...node, inX: -node.outX, inY: -node.outY, kind: 'symmetric' }
		return { ...subPath, nodes: nextNodes }
	}
	return setNodeAnchorKind(subPath, nodeId, 'symmetric')
}

/** Recomputes smooth Catmull-Rom tangents on selected nodes (or all nodes if none selected). */
export function autoSmoothSelectedNodes(
	spec: VectorPathSpec,
	selectedNodeIds: readonly string[]
): VectorPathSpec {
	const selSet = new Set(selectedNodeIds)
	const applyAll = selSet.size === 0
	return {
		...spec,
		subPaths: spec.subPaths.map((sub) => {
			if (sub.nodes.length < 2) return sub
			return {
				...sub,
				nodes: sub.nodes.map((node, i) => {
					if (!applyAll && !selSet.has(node.id)) return node
					const { tx, ty } = computeCatmullTangent(sub, i)
					const isStartOpen = !sub.closed && i === 0
					const isEndOpen = !sub.closed && i === sub.nodes.length - 1
					return {
						...node,
						inX: isStartOpen ? 0 : -tx,
						inY: isStartOpen ? 0 : -ty,
						outX: isEndOpen ? 0 : tx,
						outY: isEndOpen ? 0 : ty,
						kind: 'smooth'
					}
				})
			}
		})
	}
}

/**
 * Directly bends a cubic Bézier segment `(a -> b)` at parameter `t` by `(dx, dy)` in layer-local
 * space using the minimum-norm Bernstein basis distribution across `a.out` and `b.in`.
 */
export function bendCubicSegment(
	a: VectorAnchorNode,
	b: VectorAnchorNode,
	t: number,
	dx: number,
	dy: number
): { a: VectorAnchorNode; b: VectorAnchorNode } {
	const tc = Math.max(0.08, Math.min(0.92, t))
	const u = 1 - tc
	const b1 = 3 * u * u * tc
	const b2 = 3 * u * tc * tc
	const denom = Math.max(1e-5, b1 * b1 + b2 * b2)
	const w1 = b1 / denom
	const w2 = b2 / denom

	const straight = !isCurvedSegment(a, b)
	const seedOutX = straight ? (b.x - a.x) / 3 : a.outX
	const seedOutY = straight ? (b.y - a.y) / 3 : a.outY
	const seedInX = straight ? (a.x - b.x) / 3 : b.inX
	const seedInY = straight ? (a.y - b.y) / 3 : b.inY

	const nextOutX = seedOutX + dx * w1
	const nextOutY = seedOutY + dy * w1
	const nextInX = seedInX + dx * w2
	const nextInY = seedInY + dy * w2

	const aHadZero = Math.hypot(a.inX, a.inY) <= 0.5 && Math.hypot(a.outX, a.outY) <= 0.5
	const bHadZero = Math.hypot(b.inX, b.inY) <= 0.5 && Math.hypot(b.outX, b.outY) <= 0.5

	const nextA = applyAnchorHandleDrag(a, 'out', nextOutX, nextOutY, aHadZero || a.kind === 'corner')
	const nextB = applyAnchorHandleDrag(b, 'in', nextInX, nextInY, bHadZero || b.kind === 'corner')
	return { a: nextA, b: nextB }
}

/**
 * Inserts exact de Casteljau midpoint anchors (`t = 0.5`) on segments adjacent to selected nodes
 * (or every segment in the path when no nodes are selected).
 */
export function subdivideVectorPath(
	spec: VectorPathSpec,
	selectedNodeIds: readonly string[]
): VectorPathSpec {
	const selSet = new Set(selectedNodeIds)
	const subdivideAll = selSet.size === 0
	return {
		...spec,
		subPaths: spec.subPaths.map((sub) => {
			const n = sub.nodes.length
			if (n < 2) return sub
			const segCount = sub.closed ? n : n - 1
			const targetSegs = new Set<number>()
			if (subdivideAll) {
				for (let i = 0; i < segCount; i++) targetSegs.add(i)
			} else {
				// Prefer segments whose BOTH endpoints are selected; otherwise fall back to incident segments
				for (let i = 0; i < segCount; i++) {
					const a = sub.nodes[i]!
					const b = sub.nodes[(i + 1) % n]!
					if (selSet.has(a.id) && selSet.has(b.id)) targetSegs.add(i)
				}
				if (targetSegs.size === 0) {
					for (let i = 0; i < segCount; i++) {
						const a = sub.nodes[i]!
						const b = sub.nodes[(i + 1) % n]!
						if (selSet.has(a.id) || selSet.has(b.id)) targetSegs.add(i)
					}
				}
			}
			if (targetSegs.size === 0) return sub
			// Split from highest index downward so indices stay valid
			let cur = sub
			const sorted = Array.from(targetSegs).sort((x, y) => y - x)
			for (const segIdx of sorted) {
				cur = insertAnchorOnSubPath(cur, segIdx, 0.5).subPath
			}
			return cur
		})
	}
}

/**
 * Breaks a closed subpath open at a selected node, or splits an open subpath into two subpaths at
 * a selected interior node.
 */
export function breakPathAtNodes(
	spec: VectorPathSpec,
	selectedNodeIds: readonly string[]
): VectorPathSpec {
	const selSet = new Set(selectedNodeIds)
	if (selSet.size === 0) return spec
	const nextSubs: VectorSubPath[] = []

	for (const sub of spec.subPaths) {
		const n = sub.nodes.length
		const hitIndices: number[] = []
		for (let i = 0; i < n; i++) {
			if (selSet.has(sub.nodes[i]!.id)) hitIndices.push(i)
		}
		if (hitIndices.length === 0 || n < 2) {
			nextSubs.push(sub)
			continue
		}

		if (sub.closed) {
			// Open closed subpath at the first selected node (preserving full curve by duplicating endpoint)
			const cutIdx = hitIndices[0]!
			const rotated: VectorAnchorNode[] = []
			for (let k = 0; k < n; k++) {
				rotated.push({ ...sub.nodes[(cutIdx + k) % n]! })
			}
			const first = rotated[0]!
			const endCopy: VectorAnchorNode = {
				...first,
				id: makeId('pt'),
				outX: 0,
				outY: 0,
				kind: 'corner'
			}
			rotated[0] = { ...first, inX: 0, inY: 0, kind: 'corner' }
			rotated.push(endCopy)
			nextSubs.push({ id: sub.id, closed: false, nodes: rotated })
			continue
		}

		// Open subpath: split at interior selected indices
		const interiorCuts = hitIndices.filter((idx) => idx > 0 && idx < n - 1)
		if (interiorCuts.length === 0) {
			nextSubs.push(sub)
			continue
		}
		let start = 0
		for (let c = 0; c <= interiorCuts.length; c++) {
			const end = c < interiorCuts.length ? interiorCuts[c]! : n - 1
			const slice = sub.nodes.slice(start, end + 1).map((node, i, arr) => {
				const copy = { ...node }
				if (c > 0 && i === 0) {
					copy.id = makeId('pt')
					copy.inX = 0
					copy.inY = 0
					copy.kind = 'corner'
				}
				if (c < interiorCuts.length && i === arr.length - 1) {
					copy.outX = 0
					copy.outY = 0
					copy.kind = 'corner'
				}
				return copy
			})
			if (slice.length >= 2) {
				nextSubs.push({
					id: c === 0 ? sub.id : makeId('sub'),
					closed: false,
					nodes: slice
				})
			}
			start = end
		}
	}

	return { ...spec, subPaths: nextSubs }
}

/** Reverses a single subpath's direction, swapping every node's `in` and `out` handles. */
export function reverseSubPath(subPath: VectorSubPath): VectorSubPath {
	return {
		...subPath,
		nodes: [...subPath.nodes].reverse().map((node) => ({
			...node,
			inX: node.outX,
			inY: node.outY,
			outX: node.inX,
			outY: node.inY
		}))
	}
}

/** Reverses winding/direction of selected subpaths (or all subpaths if none selected). */
export function reverseVectorPath(
	spec: VectorPathSpec,
	selectedNodeIds: readonly string[] = []
): VectorPathSpec {
	const selSet = new Set(selectedNodeIds)
	const reverseAll = selSet.size === 0
	return {
		...spec,
		subPaths: spec.subPaths.map((sub) =>
			reverseAll || sub.nodes.some((n) => selSet.has(n.id)) ? reverseSubPath(sub) : sub
		)
	}
}

/**
 * Joins two selected open endpoints (closing a single open subpath or concatenating two open
 * subpaths into one), or closes the first open subpath if no pair of endpoints is selected.
 */
export function joinSelectedEndpoints(
	spec: VectorPathSpec,
	selectedNodeIds: readonly string[]
): { spec: VectorPathSpec; joined: boolean } {
	const selSet = new Set(selectedNodeIds)
	const openEndpoints: Array<{ subIdx: number; end: 'start' | 'end'; node: VectorAnchorNode }> = []

	for (let s = 0; s < spec.subPaths.length; s++) {
		const sub = spec.subPaths[s]!
		if (sub.closed || sub.nodes.length < 2) continue
		const first = sub.nodes[0]!
		const last = sub.nodes[sub.nodes.length - 1]!
		if (selSet.has(first.id)) openEndpoints.push({ subIdx: s, end: 'start', node: first })
		if (selSet.has(last.id)) openEndpoints.push({ subIdx: s, end: 'end', node: last })
	}

	if (openEndpoints.length >= 2) {
		const a = openEndpoints[0]!
		const b = openEndpoints[1]!
		if (a.subIdx === b.subIdx) {
			const nextSubs = spec.subPaths.map((sub, idx) =>
				idx === a.subIdx ? { ...sub, closed: true } : sub
			)
			return { spec: { ...spec, subPaths: nextSubs }, joined: true }
		}
		// Concatenate two open subpaths so endpoint `a` connects cleanly into endpoint `b`
		const subA =
			a.end === 'start' ? reverseSubPath(spec.subPaths[a.subIdx]!) : spec.subPaths[a.subIdx]!
		const subB =
			b.end === 'end' ? reverseSubPath(spec.subPaths[b.subIdx]!) : spec.subPaths[b.subIdx]!
		const tailA = subA.nodes[subA.nodes.length - 1]!
		const headB = subB.nodes[0]!
		const weld = Math.hypot(tailA.x - headB.x, tailA.y - headB.y) <= 2
		const mergedNodes: VectorAnchorNode[] = weld
			? [
					...subA.nodes.slice(0, -1),
					{
						...tailA,
						outX: headB.outX,
						outY: headB.outY,
						kind: 'corner'
					},
					...subB.nodes.slice(1)
				]
			: [...subA.nodes, ...subB.nodes]
		const mergedSub: VectorSubPath = { id: subA.id, closed: false, nodes: mergedNodes }
		const nextSubs: VectorSubPath[] = []
		for (let i = 0; i < spec.subPaths.length; i++) {
			if (i === a.subIdx) nextSubs.push(mergedSub)
			else if (i === b.subIdx) continue
			else nextSubs.push(spec.subPaths[i]!)
		}
		return { spec: { ...spec, subPaths: nextSubs }, joined: true }
	}

	// Fallback: close the first open subpath
	const openIdx = spec.subPaths.findIndex((sp) => !sp.closed && sp.nodes.length >= 2)
	if (openIdx === -1) return { spec, joined: false }
	const nextSubs = spec.subPaths.map((sub, idx) =>
		idx === openIdx ? { ...sub, closed: true } : sub
	)
	return { spec: { ...spec, subPaths: nextSubs }, joined: true }
}

/**
 * Simplifies a vector path by pruning redundant anchors whose removal shifts the midpoint curve by
 * less than `tolerance` pixels while preserving overall silhouette.
 */
export function simplifyVectorPath(spec: VectorPathSpec, tolerance = 3.5): VectorPathSpec {
	const tol = Math.max(0.5, tolerance)
	return {
		...spec,
		subPaths: spec.subPaths.map((sub) => {
			const minKeep = sub.closed ? 3 : 2
			if (sub.nodes.length <= minKeep) return sub
			let nodes = sub.nodes.map((n) => ({ ...n }))
			let changed = true
			while (changed && nodes.length > minKeep) {
				changed = false
				const startIdx = sub.closed ? 0 : 1
				const endIdx = sub.closed ? nodes.length - 1 : nodes.length - 2
				for (let i = startIdx; i <= endIdx; i++) {
					if (nodes.length <= minKeep) break
					const prev = nodes[(i - 1 + nodes.length) % nodes.length]!
					const cur = nodes[i]!
					const next = nodes[(i + 1) % nodes.length]!
					const approxMid = evaluateCubicSegment(prev, next, 0.5)
					const dx = next.x - prev.x
					const dy = next.y - prev.y
					const chordLen = Math.hypot(dx, dy)
					const perpDist =
						chordLen > 1e-4
							? Math.abs((cur.x - prev.x) * dy - (cur.y - prev.y) * dx) / chordLen
							: Math.hypot(cur.x - prev.x, cur.y - prev.y)
					const curveDist = Math.hypot(cur.x - approxMid.x, cur.y - approxMid.y)
					if (Math.min(perpDist, curveDist) <= tol) {
						nodes = [...nodes.slice(0, i), ...nodes.slice(i + 1)]
						changed = true
						break
					}
				}
			}
			return { ...sub, nodes }
		})
	}
}

/** Aligns 2+ selected anchor nodes along X or Y while preserving each node's relative handles. */
export function alignSelectedNodes(
	spec: VectorPathSpec,
	selectedNodeIds: readonly string[],
	mode: VectorNodeAlignMode
): VectorPathSpec {
	if (selectedNodeIds.length < 2) return spec
	const selSet = new Set(selectedNodeIds)
	let minX = Infinity
	let maxX = -Infinity
	let minY = Infinity
	let maxY = -Infinity
	let count = 0

	for (const sub of spec.subPaths) {
		for (const node of sub.nodes) {
			if (!selSet.has(node.id)) continue
			count++
			if (node.x < minX) minX = node.x
			if (node.x > maxX) maxX = node.x
			if (node.y < minY) minY = node.y
			if (node.y > maxY) maxY = node.y
		}
	}
	if (count < 2) return spec

	const midX = (minX + maxX) * 0.5
	const midY = (minY + maxY) * 0.5

	return {
		...spec,
		subPaths: spec.subPaths.map((sub) => ({
			...sub,
			nodes: sub.nodes.map((node) => {
				if (!selSet.has(node.id)) return node
				switch (mode) {
					case 'left':
						return { ...node, x: minX }
					case 'center-x':
						return { ...node, x: midX }
					case 'right':
						return { ...node, x: maxX }
					case 'top':
						return { ...node, y: minY }
					case 'middle-y':
						return { ...node, y: midY }
					case 'bottom':
						return { ...node, y: maxY }
				}
			})
		}))
	}
}

/**
 * Samples the primary subpath of a `VectorPathSpec` into dense artboard-space polygon vertices
 * suitable for converting a Pen/Vector path into an active marching-ants pixel selection.
 */
export function sampleVectorPathToArtboardPoints(
	spec: VectorPathSpec,
	mapLocalToArt: (lx: number, ly: number) => { ax: number; ay: number },
	stepsPerCurve = 16
): Array<{ x: number; y: number }> {
	const primary = spec.subPaths.find((sp) => sp.nodes.length >= 2)
	if (!primary) return []
	const pts: Array<{ x: number; y: number }> = []
	const n = primary.nodes.length
	const segCount = primary.closed ? n : n - 1
	const steps = Math.max(4, Math.round(stepsPerCurve))

	for (let i = 0; i < segCount; i++) {
		const a = primary.nodes[i]!
		const b = primary.nodes[(i + 1) % n]!
		if (i === 0) {
			const p0 = mapLocalToArt(a.x, a.y)
			pts.push({ x: p0.ax, y: p0.ay })
		}
		if (isCurvedSegment(a, b)) {
			for (let s = 1; s <= steps; s++) {
				const c = evaluateCubicSegment(a, b, s / steps)
				const mapped = mapLocalToArt(c.x, c.y)
				pts.push({ x: mapped.ax, y: mapped.ay })
			}
		} else {
			const pb = mapLocalToArt(b.x, b.y)
			pts.push({ x: pb.ax, y: pb.ay })
		}
	}
	return pts
}
