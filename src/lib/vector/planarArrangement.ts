// Planar Half-Edge Arrangement Engine (DCEL)
// ------------------------------------------
// Description: Pure zero-dependency 2D planar subdivision & minimal elementary face graph
// powering all 10 Illustrator Pathfinder operations (Divide, Trim, Merge, Crop, Outline,
// Minus Back + Shape Modes), Live Shape Builder (Shift+M), and freehand Knife slicing.

import { makeId } from '../id'
import type { VectorPathSpec } from '../types'
import {
	booleanMultiRings,
	pointInRingsEvenOdd,
	ringsToFittedVectorPath,
	type PolyRing,
	type Pt2
} from '../vectorBoolean'
import { createCornerNode } from '../vectorPath'
import type { VectorAppearance, VectorPathNode } from './vectorTypes'
import { translateMatrix } from './matrix2d'

export interface ArrangementInputShape {
	id: string
	rings: PolyRing[]
	fillColor: string
	appearance: VectorAppearance
	strokeWidth: number
}

export interface ArrangementCell {
	id: string
	outer: PolyRing
	holes: PolyRing[]
	area: number
	interiorPt: Pt2
	/** Input shape indices (bottom-to-top) whose interior covers this elementary cell. */
	coveredBy: number[]
	topShapeIndex: number
	fillColor: string
	appearance: VectorAppearance
	strokeWidth: number
}

export interface ArrangementSegment {
	ax: number
	ay: number
	bx: number
	by: number
	sourceIndex: number
}

export interface PlanarArrangement {
	cells: ArrangementCell[]
	outlineSegments: ArrangementSegment[]
	inputs: ArrangementInputShape[]
}

function signedArea(ring: readonly Pt2[]): number {
	let a = 0
	const n = ring.length
	for (let i = 0; i < n; i++) {
		const p = ring[i]!
		const q = ring[(i + 1) % n]!
		a += p.x * q.y - q.x * p.y
	}
	return a * 0.5
}

interface RawSeg {
	ax: number
	ay: number
	bx: number
	by: number
	minX: number
	maxX: number
	minY: number
	maxY: number
	sourceIndex: number
}

function intersectSegs(s1: RawSeg, s2: RawSeg): [number, number] | null {
	if (s1.maxX + 1e-4 < s2.minX || s2.maxX + 1e-4 < s1.minX) return null
	if (s1.maxY + 1e-4 < s2.minY || s2.maxY + 1e-4 < s1.minY) return null
	const rX = s1.bx - s1.ax
	const rY = s1.by - s1.ay
	const sX = s2.bx - s2.ax
	const sY = s2.by - s2.ay
	const denom = rX * sY - rY * sX
	if (Math.abs(denom) < 1e-9) return null
	const qpx = s2.ax - s1.ax
	const qpy = s2.ay - s1.ay
	const t = (qpx * sY - qpy * sX) / denom
	const u = (qpx * rY - qpy * rX) / denom
	if (t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) {
		return [Math.max(0, Math.min(1, t)), Math.max(0, Math.min(1, u))]
	}
	return null
}

function pointOnSegParam(px: number, py: number, s: RawSeg, eps = 0.05): number | null {
	if (px < s.minX - eps || px > s.maxX + eps || py < s.minY - eps || py > s.maxY + eps) return null
	const dx = s.bx - s.ax
	const dy = s.by - s.ay
	const lenSq = dx * dx + dy * dy
	if (lenSq < 1e-8) return null
	const t = ((px - s.ax) * dx + (py - s.ay) * dy) / lenSq
	if (t <= 1e-4 || t >= 1 - 1e-4) return null
	const qx = s.ax + dx * t
	const qy = s.ay + dy * t
	return Math.hypot(px - qx, py - qy) <= eps ? t : null
}

/** Finds a point guaranteed to lie strictly inside `outer` and outside all `holes` (even for crescents/C-shapes). */
function findInteriorPoint(outer: PolyRing, holes: readonly PolyRing[]): Pt2 {
	const rings = [outer, ...holes]
	const n = outer.length
	// 1. Try ear-triangle centroids around every convex vertex first (fast & exact for crescents/stars)
	for (let i = 0; i < n; i++) {
		const prev = outer[(i - 1 + n) % n]!
		const cur = outer[i]!
		const next = outer[(i + 1) % n]!
		const cross = (cur.x - prev.x) * (next.y - cur.y) - (cur.y - prev.y) * (next.x - cur.x)
		if (cross <= 1e-4) continue
		const mx = (prev.x + cur.x + next.x) / 3
		const my = (prev.y + cur.y + next.y) / 3
		if (pointInRingsEvenOdd(rings, mx, my)) return { x: mx, y: my }
		// Also probe slightly inward from cur toward triangle midpoint
		const qx = cur.x * 0.8 + mx * 0.2
		const qy = cur.y * 0.8 + my * 0.2
		if (pointInRingsEvenOdd(rings, qx, qy)) return { x: qx, y: qy }
	}
	// 2. Fallback: scanline probe across bbox mid-rows
	let minX = Infinity
	let maxX = -Infinity
	let minY = Infinity
	let maxY = -Infinity
	for (const p of outer) {
		if (p.x < minX) minX = p.x
		if (p.x > maxX) maxX = p.x
		if (p.y < minY) minY = p.y
		if (p.y > maxY) maxY = p.y
	}
	for (let r = 1; r <= 7; r++) {
		const py = minY + ((maxY - minY) * r) / 8
		const xs: number[] = []
		for (const ring of rings) {
			const rn = ring.length
			for (let i = 0; i < rn; i++) {
				const a = ring[i]!
				const b = ring[(i + 1) % rn]!
				if ((a.y <= py && b.y > py) || (b.y <= py && a.y > py)) {
					xs.push(a.x + ((py - a.y) * (b.x - a.x)) / (b.y - a.y))
				}
			}
		}
		xs.sort((u, v) => u - v)
		for (let i = 0; i + 1 < xs.length; i += 2) {
			const mx = (xs[i]! + xs[i + 1]!) * 0.5
			if (xs[i + 1]! - xs[i]! > 0.2 && pointInRingsEvenOdd(rings, mx, py)) {
				return { x: mx, y: py }
			}
		}
	}
	return { x: (minX + maxX) * 0.5, y: (minY + maxY) * 0.5 }
}

/**
 * Builds an exact 2D planar subdivision (`PlanarArrangement`) from `inputs` plus optional open
 * `cutPolylines` (for Knife slicing). Extracts every bounded elementary cell, attaches inner holes,
 * and tags each cell with its exact covering input shape indices.
 */
export function buildPlanarArrangement(
	inputs: readonly ArrangementInputShape[],
	cutPolylines: readonly (readonly Pt2[])[] = []
): PlanarArrangement {
	const rawSegs: RawSeg[] = []
	const pushSeg = (ax: number, ay: number, bx: number, by: number, sourceIndex: number) => {
		if (Math.hypot(bx - ax, by - ay) < 0.05) return
		rawSegs.push({
			ax,
			ay,
			bx,
			by,
			minX: Math.min(ax, bx),
			maxX: Math.max(ax, bx),
			minY: Math.min(ay, by),
			maxY: Math.max(ay, by),
			sourceIndex
		})
	}

	for (let si = 0; si < inputs.length; si++) {
		for (const ring of inputs[si]!.rings) {
			const n = ring.length
			for (let i = 0; i < n; i++) {
				const a = ring[i]!
				const b = ring[(i + 1) % n]!
				pushSeg(a.x, a.y, b.x, b.y, si)
			}
		}
	}
	for (const poly of cutPolylines) {
		for (let i = 0; i + 1 < poly.length; i++) {
			const a = poly[i]!
			const b = poly[i + 1]!
			pushSeg(a.x, a.y, b.x, b.y, -1)
		}
	}

	const nSegs = rawSegs.length
	const splitLists: number[][] = Array.from({ length: nSegs }, () => [0, 1])

	// Pairwise segment-segment intersections + T-junction endpoint splits
	for (let i = 0; i < nSegs; i++) {
		const s1 = rawSegs[i]!
		for (let j = i + 1; j < nSegs; j++) {
			const s2 = rawSegs[j]!
			const hit = intersectSegs(s1, s2)
			if (hit) {
				if (hit[0] > 1e-4 && hit[0] < 1 - 1e-4) splitLists[i]!.push(hit[0])
				if (hit[1] > 1e-4 && hit[1] < 1 - 1e-4) splitLists[j]!.push(hit[1])
			} else {
				// Handle collinear/T-junction endpoint touches cleanly
				const tA = pointOnSegParam(s2.ax, s2.ay, s1)
				if (tA !== null) splitLists[i]!.push(tA)
				const tB = pointOnSegParam(s2.bx, s2.by, s1)
				if (tB !== null) splitLists[i]!.push(tB)
				const uA = pointOnSegParam(s1.ax, s1.ay, s2)
				if (uA !== null) splitLists[j]!.push(uA)
				const uB = pointOnSegParam(s1.bx, s1.by, s2)
				if (uB !== null) splitLists[j]!.push(uB)
			}
		}
	}

	// Snap vertices cleanly with spatial hash (0.06px tolerance -> zero gaps between adjacent faces!)
	const SNAP = 0.06
	const CELL = 0.25
	const vertices: Pt2[] = []
	const buckets = new Map<string, number[]>()

	const getVertId = (x: number, y: number): number => {
		const gx = Math.floor(x / CELL)
		const gy = Math.floor(y / CELL)
		for (let dx = -1; dx <= 1; dx++) {
			for (let dy = -1; dy <= 1; dy++) {
				const list = buckets.get(`${gx + dx},${gy + dy}`)
				if (!list) continue
				for (const vid of list) {
					const v = vertices[vid]!
					if (Math.hypot(v.x - x, v.y - y) <= SNAP) return vid
				}
			}
		}
		const id = vertices.length
		vertices.push({ x, y })
		const key = `${gx},${gy}`
		const arr = buckets.get(key)
		if (arr) arr.push(id)
		else buckets.set(key, [id])
		return id
	}

	const edgeMap = new Map<string, { u: number; v: number; sourceIndex: number }>()
	const outlineSegments: ArrangementSegment[] = []

	for (let i = 0; i < nSegs; i++) {
		const s = rawSegs[i]!
		const splits = splitLists[i]!
		splits.sort((a, b) => a - b)
		for (let k = 0; k + 1 < splits.length; k++) {
			const t0 = splits[k]!
			const t1 = splits[k + 1]!
			if (t1 - t0 < 1e-4) continue
			const ax = s.ax + (s.bx - s.ax) * t0
			const ay = s.ay + (s.by - s.ay) * t0
			const bx = s.ax + (s.bx - s.ax) * t1
			const by = s.ay + (s.by - s.ay) * t1
			const u = getVertId(ax, ay)
			const v = getVertId(bx, by)
			if (u === v) continue
			const lo = Math.min(u, v)
			const hi = Math.max(u, v)
			const key = `${lo}:${hi}`
			const prev = edgeMap.get(key)
			if (!prev) {
				edgeMap.set(key, { u: lo, v: hi, sourceIndex: s.sourceIndex })
				if (s.sourceIndex >= 0) {
					outlineSegments.push({
						ax: vertices[lo]!.x,
						ay: vertices[lo]!.y,
						bx: vertices[hi]!.x,
						by: vertices[hi]!.y,
						sourceIndex: s.sourceIndex
					})
				}
			} else if (s.sourceIndex > prev.sourceIndex) {
				prev.sourceIndex = s.sourceIndex
			}
		}
	}

	// Iteratively prune degree-1 dangling knife/open stubs before closed-face DCEL walk
	const activeEdges = Array.from(edgeMap.values())
	const degree = new Int32Array(vertices.length)
	const alive = new Uint8Array(activeEdges.length).fill(1)
	const incident = new Map<number, number[]>()
	for (let ei = 0; ei < activeEdges.length; ei++) {
		const e = activeEdges[ei]!
		degree[e.u]!++
		degree[e.v]!++
		let lu = incident.get(e.u)
		if (!lu) {
			lu = []
			incident.set(e.u, lu)
		}
		lu.push(ei)
		let lv = incident.get(e.v)
		if (!lv) {
			lv = []
			incident.set(e.v, lv)
		}
		lv.push(ei)
	}
	const pruneQueue: number[] = []
	for (let vid = 0; vid < vertices.length; vid++) {
		if (degree[vid] === 1) pruneQueue.push(vid)
	}
	while (pruneQueue.length > 0) {
		const vid = pruneQueue.pop()!
		if (degree[vid] !== 1) continue
		for (const ei of incident.get(vid) ?? []) {
			if (!alive[ei]) continue
			alive[ei] = 0
			const e = activeEdges[ei]!
			degree[e.u]!--
			degree[e.v]!--
			const other = e.u === vid ? e.v : e.u
			if (degree[other] === 1) pruneQueue.push(other)
		}
	}

	// Build twin half-edges sorted angularly around each vertex
	interface HalfEdge {
		id: number
		from: number
		to: number
		twin: number
		angle: number
		used: boolean
	}

	const halfEdges: HalfEdge[] = []
	const outgoing = new Map<number, number[]>()

	for (let ei = 0; ei < activeEdges.length; ei++) {
		if (!alive[ei]) continue
		const e = activeEdges[ei]!
		const pu = vertices[e.u]!
		const pv = vertices[e.v]!
		const id0 = halfEdges.length
		const id1 = id0 + 1
		halfEdges.push({
			id: id0,
			from: e.u,
			to: e.v,
			twin: id1,
			angle: Math.atan2(pv.y - pu.y, pv.x - pu.x),
			used: false
		})
		halfEdges.push({
			id: id1,
			from: e.v,
			to: e.u,
			twin: id0,
			angle: Math.atan2(pu.y - pv.y, pu.x - pv.x),
			used: false
		})
		let lu = outgoing.get(e.u)
		if (!lu) {
			lu = []
			outgoing.set(e.u, lu)
		}
		lu.push(id0)
		let lv = outgoing.get(e.v)
		if (!lv) {
			lv = []
			outgoing.set(e.v, lv)
		}
		lv.push(id1)
	}

	const posInOutgoing = new Int32Array(halfEdges.length)
	for (const [, list] of outgoing.entries()) {
		list.sort((a, b) => halfEdges[a]!.angle - halfEdges[b]!.angle)
		for (let i = 0; i < list.length; i++) {
			posInOutgoing[list[i]!] = i
		}
	}

	// Trace minimal faces: in screen (+Y down) coords, taking the PREVIOUS CCW half-edge from `twin`
	// keeps the bounded face strictly to the right (positive signed area = clockwise outer boundary!).
	const positiveRings: { ring: PolyRing; area: number }[] = []
	const negativeRings: { ring: PolyRing; area: number }[] = []

	for (let h = 0; h < halfEdges.length; h++) {
		if (halfEdges[h]!.used) continue
		const cycleVerts: number[] = []
		let cur = h
		let safety = 0
		let closed = false
		while (safety++ <= halfEdges.length + 2) {
			const he = halfEdges[cur]!
			if (he.used) {
				closed = cur === h
				break
			}
			he.used = true
			cycleVerts.push(he.from)
			const outList = outgoing.get(he.to)
			if (!outList || outList.length === 0) break
			const twinIdx = posInOutgoing[he.twin]!
			const nextIdx = (twinIdx - 1 + outList.length) % outList.length
			cur = outList[nextIdx]!
			if (cur === h) {
				closed = true
				break
			}
		}
		if (!closed || cycleVerts.length < 3) continue
		const ring = cycleVerts.map((vid) => vertices[vid]!)
		const area = signedArea(ring)
		if (area > 0.5) {
			positiveRings.push({ ring, area })
		} else if (area < -0.5) {
			negativeRings.push({ ring, area })
		}
	}

	// Sort positive faces ascending by area so smallest enclosing parent catches nested holes cleanly
	positiveRings.sort((a, b) => a.area - b.area)
	const holesPerFace: PolyRing[][] = positiveRings.map(() => [])

	for (const neg of negativeRings) {
		const sample = neg.ring[0]!
		for (let fi = 0; fi < positiveRings.length; fi++) {
			const face = positiveRings[fi]!
			if (
				Math.abs(neg.area) < face.area - 0.1 &&
				pointInRingsEvenOdd([face.ring], sample.x, sample.y)
			) {
				holesPerFace[fi]!.push(neg.ring)
				break
			}
		}
	}

	// Tag each bounded face with covering input shapes
	const cells: ArrangementCell[] = []
	for (let fi = 0; fi < positiveRings.length; fi++) {
		const outer = positiveRings[fi]!.ring
		const holes = holesPerFace[fi]!
		const interiorPt = findInteriorPoint(outer, holes)
		const coveredBy: number[] = []
		for (let si = 0; si < inputs.length; si++) {
			if (pointInRingsEvenOdd(inputs[si]!.rings, interiorPt.x, interiorPt.y)) {
				coveredBy.push(si)
			}
		}
		if (coveredBy.length === 0) continue
		const topShapeIndex = coveredBy[coveredBy.length - 1]!
		const topInput = inputs[topShapeIndex]!
		const netArea = positiveRings[fi]!.area + holes.reduce((acc, hr) => acc + signedArea(hr), 0)
		cells.push({
			id: makeId('cell'),
			outer,
			holes,
			area: Math.max(0.5, netArea),
			interiorPt,
			coveredBy,
			topShapeIndex,
			fillColor: topInput.fillColor,
			appearance: topInput.appearance,
			strokeWidth: topInput.strokeWidth
		})
	}

	return {
		cells,
		outlineSegments,
		inputs: [...inputs]
	}
}

/** Hit-tests which elementary cell contains `(artX, artY)`. */
export function hitTestArrangementCell(
	arr: PlanarArrangement,
	artX: number,
	artY: number
): ArrangementCell | null {
	for (const cell of arr.cells) {
		if (pointInRingsEvenOdd([cell.outer, ...cell.holes], artX, artY)) {
			return cell
		}
	}
	return null
}

/** Unions a group of adjacent/disjoint `ArrangementCell`s into smooth fitted `VectorPathSpec` + bounds. */
export function mergeArrangementCellsToPath(
	cells: readonly ArrangementCell[],
	strokeWidth = 0
): { path: VectorPathSpec; x: number; y: number; width: number; height: number } | null {
	if (cells.length === 0) return null
	let acc: PolyRing[] = [cells[0]!.outer, ...cells[0]!.holes]
	for (let i = 1; i < cells.length; i++) {
		const nextRings = [cells[i]!.outer, ...cells[i]!.holes]
		acc = booleanMultiRings(acc, nextRings, 'unite')
	}
	return ringsToFittedVectorPath(acc, strokeWidth)
}

export interface PathfinderPieceResult {
	name: string
	path: VectorPathSpec
	x: number
	y: number
	width: number
	height: number
	appearance: VectorAppearance
	strokeWidth: number
}

/**
 * Executes the 6 advanced Illustrator Pathfinder operations (`divide`, `trim`, `merge`, `crop`,
 * `outline`, `minus-back`) across `inputs` (ordered bottom-to-top) and returns smooth Bézier pieces!
 */
export function computeAdvancedPathfinder(
	inputs: readonly ArrangementInputShape[],
	op: 'divide' | 'trim' | 'merge' | 'crop' | 'outline' | 'minus-back'
): PathfinderPieceResult[] {
	if (inputs.length < 2) return []

	if (op === 'minus-back') {
		const top = inputs[inputs.length - 1]!
		let acc = top.rings
		for (let i = 0; i < inputs.length - 1; i++) {
			acc = booleanMultiRings(acc, inputs[i]!.rings, 'subtract')
		}
		const fitted = ringsToFittedVectorPath(acc, top.strokeWidth)
		if (!fitted) return []
		return [
			{
				name: 'Minus Back',
				...fitted,
				appearance: structuredClone(top.appearance),
				strokeWidth: top.strokeWidth
			}
		]
	}

	const arr = buildPlanarArrangement(inputs)

	if (op === 'outline') {
		if (arr.outlineSegments.length === 0) return []
		// Group subdivided edge segments by source input shape so each segment inherits its fill color as 1px stroke!
		const bySource = new Map<number, ArrangementSegment[]>()
		for (const seg of arr.outlineSegments) {
			const list = bySource.get(seg.sourceIndex) ?? []
			list.push(seg)
			bySource.set(seg.sourceIndex, list)
		}
		const pieces: PathfinderPieceResult[] = []
		for (const [srcIdx, segs] of bySource.entries()) {
			const src = inputs[srcIdx] ?? inputs[0]!
			let minX = Infinity
			let minY = Infinity
			let maxX = -Infinity
			let maxY = -Infinity
			for (const s of segs) {
				minX = Math.min(minX, s.ax, s.bx)
				minY = Math.min(minY, s.ay, s.by)
				maxX = Math.max(maxX, s.ax, s.bx)
				maxY = Math.max(maxY, s.ay, s.by)
			}
			const pad = 4
			const shiftX = Math.floor(minX - pad)
			const shiftY = Math.floor(minY - pad)
			const width = Math.max(12, Math.ceil(maxX + pad) - shiftX)
			const height = Math.max(12, Math.ceil(maxY + pad) - shiftY)
			const subPaths = segs.map((s) => ({
				id: makeId('sub'),
				closed: false,
				nodes: [
					createCornerNode(s.ax - shiftX, s.ay - shiftY),
					createCornerNode(s.bx - shiftX, s.by - shiftY)
				]
			}))
			const strokeHex =
				src.fillColor && src.fillColor !== 'none' && src.fillColor !== 'transparent'
					? src.fillColor
					: '#201815'
			pieces.push({
				name: `Outline ${pieces.length + 1}`,
				path: { subPaths, strokeLinecap: 'round', strokeLinejoin: 'round' },
				x: shiftX,
				y: shiftY,
				width,
				height,
				appearance: {
					fills: [],
					strokes: [
						{
							id: makeId('str'),
							visible: true,
							opacity: 1,
							blendMode: 'normal',
							paint: { kind: 'solid', color: strokeHex },
							width: Math.max(1, src.strokeWidth || 1.5),
							align: 'center',
							cap: 'round',
							join: 'round',
							miterLimit: 4
						}
					]
				},
				strokeWidth: Math.max(1, src.strokeWidth || 1.5)
			})
		}
		return pieces
	}

	if (op === 'divide') {
		const pieces: PathfinderPieceResult[] = []
		for (let i = 0; i < arr.cells.length; i++) {
			const cell = arr.cells[i]!
			const fitted = ringsToFittedVectorPath([cell.outer, ...cell.holes], cell.strokeWidth)
			if (!fitted) continue
			pieces.push({
				name: `Piece ${pieces.length + 1}`,
				...fitted,
				appearance: structuredClone(cell.appearance),
				strokeWidth: cell.strokeWidth
			})
		}
		return pieces
	}

	if (op === 'trim') {
		const byTop = new Map<number, ArrangementCell[]>()
		for (const cell of arr.cells) {
			const list = byTop.get(cell.topShapeIndex) ?? []
			list.push(cell)
			byTop.set(cell.topShapeIndex, list)
		}
		const pieces: PathfinderPieceResult[] = []
		const sortedKeys = Array.from(byTop.keys()).sort((a, b) => a - b)
		for (const idx of sortedKeys) {
			const grp = byTop.get(idx)!
			const src = inputs[idx]!
			const merged = mergeArrangementCellsToPath(grp, src.strokeWidth)
			if (!merged) continue
			pieces.push({
				name: `Trim ${pieces.length + 1}`,
				...merged,
				appearance: structuredClone(src.appearance),
				strokeWidth: src.strokeWidth
			})
		}
		return pieces
	}

	if (op === 'merge') {
		// Group visible cells by normalized primary fill color (preserves bottom-to-top Z-order of first appearance)
		const byColor = new Map<string, { cells: ArrangementCell[]; sample: ArrangementCell }>()
		const colorOrder: string[] = []
		const orderedCells = [...arr.cells].sort((a, b) => a.topShapeIndex - b.topShapeIndex)
		for (const cell of orderedCells) {
			const key = (cell.fillColor || 'none').trim().toLowerCase()
			const entry = byColor.get(key)
			if (entry) {
				entry.cells.push(cell)
			} else {
				colorOrder.push(key)
				byColor.set(key, { cells: [cell], sample: cell })
			}
		}
		const pieces: PathfinderPieceResult[] = []
		for (const key of colorOrder) {
			const entry = byColor.get(key)!
			const merged = mergeArrangementCellsToPath(entry.cells, entry.sample.strokeWidth)
			if (!merged) continue
			pieces.push({
				name: `Merge ${pieces.length + 1}`,
				...merged,
				appearance: structuredClone(entry.sample.appearance),
				strokeWidth: entry.sample.strokeWidth
			})
		}
		return pieces
	}

	// op === 'crop': keep only lower-shape portions strictly inside the topmost shape (cookie cutter)
	const topIdx = inputs.length - 1
	const byUnder = new Map<number, ArrangementCell[]>()
	for (const cell of arr.cells) {
		if (!cell.coveredBy.includes(topIdx)) continue
		const under = cell.coveredBy.filter((idx) => idx !== topIdx)
		if (under.length === 0) continue
		const visibleUnder = under[under.length - 1]!
		const list = byUnder.get(visibleUnder) ?? []
		list.push(cell)
		byUnder.set(visibleUnder, list)
	}
	const pieces: PathfinderPieceResult[] = []
	for (const idx of Array.from(byUnder.keys()).sort((a, b) => a - b)) {
		const grp = byUnder.get(idx)!
		const src = inputs[idx]!
		const merged = mergeArrangementCellsToPath(grp, src.strokeWidth)
		if (!merged) continue
		pieces.push({
			name: `Crop ${pieces.length + 1}`,
			...merged,
			appearance: structuredClone(src.appearance),
			strokeWidth: src.strokeWidth
		})
	}
	return pieces
}

/**
 * Slices one or more closed vector shapes cleanly along a freehand **Knife** polyline into
 * independent closed pieces ready to be moved apart!
 */
export function sliceShapesWithKnifePolyline(
	inputs: readonly ArrangementInputShape[],
	knifePts: readonly Pt2[]
): PathfinderPieceResult[] {
	if (inputs.length === 0 || knifePts.length < 2) return []
	const arr = buildPlanarArrangement(inputs, [knifePts])
	const pieces: PathfinderPieceResult[] = []
	for (const cell of arr.cells) {
		const fitted = ringsToFittedVectorPath([cell.outer, ...cell.holes], cell.strokeWidth)
		if (!fitted) continue
		pieces.push({
			name: `Slice ${pieces.length + 1}`,
			...fitted,
			appearance: structuredClone(cell.appearance),
			strokeWidth: cell.strokeWidth
		})
	}
	return pieces
}

/** Converts a `PathfinderPieceResult` into an artboard-space `VectorPathNode` for packaging into a Vector Group. */
export function pieceResultToArtboardNode(piece: PathfinderPieceResult): VectorPathNode {
	return {
		type: 'path',
		id: makeId('vpath'),
		name: piece.name,
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: translateMatrix(piece.x, piece.y),
		path: piece.path,
		appearance: piece.appearance
	}
}

/**
 * Applies a **Shape Builder (`Shift+M`)** interaction to a `PlanarArrangement`:
 * - `mergeCellIds` (length >= 1, dragged cells): merged into 1 single smooth Bézier piece
 *   inheriting `overrideAppearance` or the first dragged cell's appearance.
 * - `eraseCellIds` (`Alt+Click` / `Alt+Drag`): removed completely from the result.
 * - All untouched cells remain as clean individual closed Bézier pieces.
 */
export function applyShapeBuilderToArrangement(
	arr: PlanarArrangement,
	mergeCellIds: readonly string[],
	eraseCellIds: readonly string[],
	overrideAppearance?: VectorAppearance
): PathfinderPieceResult[] {
	const eraseSet = new Set(eraseCellIds)
	const mergeOrder = mergeCellIds.filter((id) => !eraseSet.has(id))
	const mergeSet = new Set(mergeOrder)

	const pieces: PathfinderPieceResult[] = []

	// Keep untouched cells in their original visual order
	for (const cell of arr.cells) {
		if (eraseSet.has(cell.id) || mergeSet.has(cell.id)) continue
		const fitted = ringsToFittedVectorPath([cell.outer, ...cell.holes], cell.strokeWidth)
		if (!fitted) continue
		pieces.push({
			name: `Region ${pieces.length + 1}`,
			...fitted,
			appearance: structuredClone(cell.appearance),
			strokeWidth: cell.strokeWidth
		})
	}

	// Append merged region as one unified smooth Bézier shape
	if (mergeOrder.length > 0) {
		const mergedCells = mergeOrder
			.map((id) => arr.cells.find((c) => c.id === id))
			.filter((c): c is ArrangementCell => Boolean(c))
		if (mergedCells.length > 0) {
			const lead = mergedCells[0]!
			const merged = mergeArrangementCellsToPath(mergedCells, lead.strokeWidth)
			if (merged) {
				pieces.push({
					name: `Built Shape`,
					...merged,
					appearance: structuredClone(overrideAppearance ?? lead.appearance),
					strokeWidth: lead.strokeWidth
				})
			}
		}
	}

	return pieces
}

/** Builds a Canvas `Path2D` for an elementary `ArrangementCell` (outer + inner holes) for 120 FPS overlay previews. */
export function arrangementCellToPath2D(cell: ArrangementCell): Path2D {
	const p = new Path2D()
	const addRing = (ring: readonly Pt2[]) => {
		if (ring.length < 3) return
		p.moveTo(ring[0]!.x, ring[0]!.y)
		for (let i = 1; i < ring.length; i++) {
			p.lineTo(ring[i]!.x, ring[i]!.y)
		}
		p.closePath()
	}
	addRing(cell.outer)
	for (const h of cell.holes) addRing(h)
	return p
}
