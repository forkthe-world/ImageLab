// Live Paint Bucket Planar Arrangement Engine (Phase 4 — FT-9.4.2.3)
// ------------------------------------------------------------------
// Description: Extracts visually enclosed minimal regions formed by intersecting open AND/OR
// closed vector strokes (e.g. a '#' hash of 4 open lines or lineart ink strokes), with optional
// gap-bridging tolerance, hover cell hit-testing, and 1-click filled vector face emission.

import { makeId } from '../id'
import type { VectorPathSpec } from '../types'
import {
	pointInRingsEvenOdd,
	ringsToFittedVectorPath,
	type PolyRing,
	type Pt2
} from '../vectorBoolean'
import { isCurvedSegment } from '../vectorPath'
import { evalCubic, type RectBounds } from './bezierMath'
import { applyMatrixToPoint } from './matrix2d'
import type { Matrix2D } from './vectorTypes'

export interface LivePaintInputPath {
	id: string
	path: VectorPathSpec
	transform: Matrix2D
}

export interface LivePaintFace {
	id: string
	outer: PolyRing
	holes: PolyRing[]
	area: number
	interiorPt: Pt2
}

export interface LivePaintArrangement {
	faces: LivePaintFace[]
	bounds: RectBounds | null
}

interface Seg2 {
	ax: number
	ay: number
	bx: number
	by: number
	minX: number
	maxX: number
	minY: number
	maxY: number
}

function makeSeg(ax: number, ay: number, bx: number, by: number): Seg2 {
	return {
		ax,
		ay,
		bx,
		by,
		minX: Math.min(ax, bx),
		maxX: Math.max(ax, bx),
		minY: Math.min(ay, by),
		maxY: Math.max(ay, by)
	}
}

function signedArea(ring: readonly Pt2[]): number {
	let a = 0
	for (let i = 0; i < ring.length; i++) {
		const p = ring[i]!
		const q = ring[(i + 1) % ring.length]!
		a += p.x * q.y - q.x * p.y
	}
	return a * 0.5
}

function intersectSeg2(s1: Seg2, s2: Seg2): [number, number] | null {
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

function closestPointOnSeg(
	px: number,
	py: number,
	s: Seg2
): { x: number; y: number; dist: number } {
	const dx = s.bx - s.ax
	const dy = s.by - s.ay
	const l2 = dx * dx + dy * dy
	if (l2 < 1e-8) return { x: s.ax, y: s.ay, dist: Math.hypot(px - s.ax, py - s.ay) }
	const t = Math.max(0, Math.min(1, ((px - s.ax) * dx + (py - s.ay) * dy) / l2))
	const qx = s.ax + dx * t
	const qy = s.ay + dy * t
	return { x: qx, y: qy, dist: Math.hypot(px - qx, py - qy) }
}

function flattenInputsToSegs(inputs: readonly LivePaintInputPath[]): {
	segs: Seg2[]
	openEndpoints: Array<{ x: number; y: number; segIdx: number }>
} {
	const segs: Seg2[] = []
	const openEndpoints: Array<{ x: number; y: number; segIdx: number }> = []

	for (const inp of inputs) {
		for (const sp of inp.path.subPaths) {
			const n = sp.nodes.length
			if (n < 2) continue
			const segCount = sp.closed ? n : n - 1
			const pts: Pt2[] = []
			for (let i = 0; i < segCount; i++) {
				const a = sp.nodes[i]!
				const b = sp.nodes[(i + 1) % n]!
				const p0 = applyMatrixToPoint(inp.transform, a.x, a.y)
				const p3 = applyMatrixToPoint(inp.transform, b.x, b.y)
				if (isCurvedSegment(a, b)) {
					const p1 = applyMatrixToPoint(inp.transform, a.x + a.outX, a.y + a.outY)
					const p2 = applyMatrixToPoint(inp.transform, b.x + b.inX, b.y + b.inY)
					const steps = 14
					for (let k = 0; k < steps; k++) {
						pts.push(evalCubic(p0, p1, p2, p3, k / steps))
					}
				} else {
					pts.push(p0)
				}
			}
			if (sp.closed) {
				for (let i = 0; i < pts.length; i++) {
					const a = pts[i]!
					const b = pts[(i + 1) % pts.length]!
					if (Math.hypot(b.x - a.x, b.y - a.y) > 0.25) segs.push(makeSeg(a.x, a.y, b.x, b.y))
				}
			} else {
				const last = applyMatrixToPoint(inp.transform, sp.nodes[n - 1]!.x, sp.nodes[n - 1]!.y)
				pts.push(last)
				const startIdx = segs.length
				for (let i = 0; i < pts.length - 1; i++) {
					const a = pts[i]!
					const b = pts[i + 1]!
					if (Math.hypot(b.x - a.x, b.y - a.y) > 0.25) segs.push(makeSeg(a.x, a.y, b.x, b.y))
				}
				if (segs.length > startIdx) {
					openEndpoints.push({ x: pts[0]!.x, y: pts[0]!.y, segIdx: startIdx })
					openEndpoints.push({
						x: pts[pts.length - 1]!.x,
						y: pts[pts.length - 1]!.y,
						segIdx: segs.length - 1
					})
				}
			}
		}
	}
	return { segs, openEndpoints }
}

function findInteriorPt(outer: PolyRing, holes: readonly PolyRing[]): Pt2 {
	const rings = [outer, ...holes]
	const n = outer.length
	for (let i = 0; i < n; i++) {
		const prev = outer[(i - 1 + n) % n]!
		const cur = outer[i]!
		const next = outer[(i + 1) % n]!
		const c = { x: (prev.x + cur.x + next.x) / 3, y: (prev.y + cur.y + next.y) / 3 }
		if (pointInRingsEvenOdd(rings, c.x, c.y)) return c
	}
	let sx = 0
	let sy = 0
	for (const p of outer) {
		sx += p.x
		sy += p.y
	}
	return { x: sx / Math.max(1, n), y: sy / Math.max(1, n) }
}

/**
 * Builds the exact planar face graph of enclosed regions across any combination of open lines,
 * open Bézier curves, and closed shapes (with optional `gapTolerancePx` endpoint bridging).
 */
export function buildLivePaintArrangement(
	inputs: readonly LivePaintInputPath[],
	gapTolerancePx = 4
): LivePaintArrangement {
	const { segs, openEndpoints } = flattenInputsToSegs(inputs)
	if (segs.length < 3) return { faces: [], bounds: null }

	// Optional gap detection: bridge open endpoints that fall within gapTolerancePx of another segment
	if (gapTolerancePx > 0.5 && openEndpoints.length > 0) {
		const bridgeSegs: Seg2[] = []
		for (const ep of openEndpoints) {
			let bestDist = gapTolerancePx
			let bestPt: Pt2 | null = null
			for (let si = 0; si < segs.length; si++) {
				if (si === ep.segIdx) continue
				const hit = closestPointOnSeg(ep.x, ep.y, segs[si]!)
				if (hit.dist > 0.25 && hit.dist <= bestDist) {
					bestDist = hit.dist
					bestPt = { x: hit.x, y: hit.y }
				}
			}
			if (bestPt) bridgeSegs.push(makeSeg(ep.x, ep.y, bestPt.x, bestPt.y))
		}
		for (const bs of bridgeSegs) segs.push(bs)
	}

	// 1. Collect all split parameters along every segment
	const splitTs: number[][] = segs.map(() => [0, 1])
	for (let i = 0; i < segs.length; i++) {
		for (let j = i + 1; j < segs.length; j++) {
			const hit = intersectSeg2(segs[i]!, segs[j]!)
			if (!hit) continue
			splitTs[i]!.push(hit[0])
			splitTs[j]!.push(hit[1])
		}
	}

	// 2. Quantized vertex welding + undirected deduplication
	const verts: Pt2[] = []
	const vertMap = new Map<string, number>()
	const snapKey = (x: number, y: number) => `${Math.round(x * 20)},${Math.round(y * 20)}`
	const getOrAddVert = (x: number, y: number): number => {
		const key = snapKey(x, y)
		const ex = vertMap.get(key)
		if (ex !== undefined) return ex
		const id = verts.length
		verts.push({ x, y })
		vertMap.set(key, id)
		return id
	}

	const edgePairs = new Set<string>()
	const rawEdges: Array<[number, number]> = []
	for (let i = 0; i < segs.length; i++) {
		const s = segs[i]!
		const ts = splitTs[i]!.sort((a, b) => a - b)
		for (let k = 0; k < ts.length - 1; k++) {
			if (ts[k + 1]! - ts[k]! < 1e-5) continue
			const u0 = ts[k]!
			const u1 = ts[k + 1]!
			const v0 = getOrAddVert(s.ax + (s.bx - s.ax) * u0, s.ay + (s.by - s.ay) * u0)
			const v1 = getOrAddVert(s.ax + (s.bx - s.ax) * u1, s.ay + (s.by - s.ay) * u1)
			if (v0 === v1) continue
			const ek = v0 < v1 ? `${v0}:${v1}` : `${v1}:${v0}`
			if (!edgePairs.has(ek)) {
				edgePairs.add(ek)
				rawEdges.push([v0, v1])
			}
		}
	}

	// 3. Iteratively prune dangling open-line "hairs" (degree <= 1 vertices cannot bound a closed region!)
	const deg = new Int32Array(verts.length)
	const alive = new Uint8Array(rawEdges.length).fill(1)
	const adjEdges: number[][] = Array.from({ length: verts.length }, () => [])
	for (let ei = 0; ei < rawEdges.length; ei++) {
		const [a, b] = rawEdges[ei]!
		deg[a]!++
		deg[b]!++
		adjEdges[a]!.push(ei)
		adjEdges[b]!.push(ei)
	}
	const queue: number[] = []
	for (let vi = 0; vi < verts.length; vi++) {
		if (deg[vi]! === 1) queue.push(vi)
	}
	while (queue.length > 0) {
		const vi = queue.pop()!
		for (const ei of adjEdges[vi]!) {
			if (!alive[ei]) continue
			alive[ei] = 0
			const [a, b] = rawEdges[ei]!
			const other = a === vi ? b : a
			deg[a]!--
			deg[b]!--
			if (deg[other]! === 1) queue.push(other)
		}
	}

	// 4. Build directed half-edges & trace minimal bounded CCW faces (positive screen-Y area)
	interface HalfEdge {
		id: number
		from: number
		to: number
		twin: number
		angle: number
	}
	const halfEdges: HalfEdge[] = []
	const outEdges: number[][] = Array.from({ length: verts.length }, () => [])
	for (let ei = 0; ei < rawEdges.length; ei++) {
		if (!alive[ei]) continue
		const [u, v] = rawEdges[ei]!
		const pu = verts[u]!
		const pv = verts[v]!
		const id0 = halfEdges.length
		const id1 = id0 + 1
		halfEdges.push({
			id: id0,
			from: u,
			to: v,
			twin: id1,
			angle: Math.atan2(pv.y - pu.y, pv.x - pu.x)
		})
		halfEdges.push({
			id: id1,
			from: v,
			to: u,
			twin: id0,
			angle: Math.atan2(pu.y - pv.y, pu.x - pv.x)
		})
		outEdges[u]!.push(id0)
		outEdges[v]!.push(id1)
	}

	for (const list of outEdges) {
		list.sort((a, b) => halfEdges[a]!.angle - halfEdges[b]!.angle)
	}

	const visited = new Uint8Array(halfEdges.length)
	const positiveRings: Array<{ ring: PolyRing; area: number }> = []
	const holeRings: Array<{ ring: PolyRing; area: number }> = []

	for (let heId = 0; heId < halfEdges.length; heId++) {
		if (visited[heId]) continue
		const ring: PolyRing = []
		let cur = heId
		let guard = 0
		while (!visited[cur] && guard++ < halfEdges.length + 2) {
			visited[cur] = 1
			const he = halfEdges[cur]!
			ring.push(verts[he.from]!)
			const outs = outEdges[he.to]!
			if (outs.length === 0) break
			const twinPos = outs.indexOf(he.twin)
			// Next CW edge around `he.to` bounds minimal interior face on the right (positive area in +Y-down screen coords)
			const nextPos = (twinPos - 1 + outs.length) % outs.length
			cur = outs[nextPos]!
			if (cur === heId) break
		}
		if (ring.length >= 3 && cur === heId) {
			const area = signedArea(ring)
			if (area > 4) {
				positiveRings.push({ ring, area })
			} else if (area < -4) {
				holeRings.push({ ring, area: Math.abs(area) })
			}
		}
	}

	// Nest inner hole loops inside their smallest enclosing positive face
	positiveRings.sort((a, b) => a.area - b.area)
	const faces: LivePaintFace[] = positiveRings.map((p) => ({
		id: makeId('lpface'),
		outer: p.ring,
		holes: [],
		area: p.area,
		interiorPt: findInteriorPt(p.ring, [])
	}))

	// Discard the single largest negative ring (outer unbounded boundary), nest any remaining interior holes
	if (holeRings.length > 1) {
		holeRings.sort((a, b) => b.area - a.area)
		for (let hi = 1; hi < holeRings.length; hi++) {
			const hr = holeRings[hi]!
			const sample = hr.ring[0]!
			for (const face of faces) {
				if (pointInRingsEvenOdd([face.outer], sample.x, sample.y)) {
					face.holes.push(hr.ring)
					face.interiorPt = findInteriorPt(face.outer, face.holes)
					break
				}
			}
		}
	}

	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const f of faces) {
		for (const p of f.outer) {
			if (p.x < minX) minX = p.x
			if (p.x > maxX) maxX = p.x
			if (p.y < minY) minY = p.y
			if (p.y > maxY) maxY = p.y
		}
	}

	return {
		faces,
		bounds: Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null
	}
}

export function hitTestLivePaintFace(
	arr: LivePaintArrangement,
	ax: number,
	ay: number
): LivePaintFace | null {
	for (const face of arr.faces) {
		if (pointInRingsEvenOdd([face.outer, ...face.holes], ax, ay)) return face
	}
	return null
}

/** Converts a clicked `LivePaintFace` into a cleanly fitted local `VectorPathSpec` + artboard position. */
export function buildVectorPathFromLivePaintFace(face: LivePaintFace): {
	x: number
	y: number
	width: number
	height: number
	path: VectorPathSpec
} | null {
	const fitted = ringsToFittedVectorPath([face.outer, ...face.holes], 1)
	if (!fitted) return null
	return {
		x: fitted.x,
		y: fitted.y,
		width: fitted.width,
		height: fitted.height,
		path: { ...fitted.path, fillRule: 'evenodd' }
	}
}
