// Pure MIT-0 2D Vector Pathfinder Boolean Engine
// ----------------------------------------------
// Description: Performs Unite, Subtract (Minus Front), Intersect, and Exclude (XOR) boolean
// operations on two or more vector layers in artboard coordinates via adaptive cubic flattening,
// exact segment-intersection subdivision, midpoint classification, and oriented ring stitching.

import { makeId } from './id'
import type {
	Layer,
	VectorAnchorNode,
	VectorPathSpec,
	VectorShapeBooleanOp,
	VectorSubPath
} from './types'
import { fitCubicSubPathToPolyline } from './vector/bezierMath'
import { convertShapeSpecToPath, createCornerNode, isCurvedSegment } from './vectorPath'

export interface Pt2 {
	x: number
	y: number
}

type Ring = Pt2[]

interface DirectedSeg {
	ax: number
	ay: number
	bx: number
	by: number
}

function signedRingArea(ring: Ring): number {
	let area = 0
	const n = ring.length
	for (let i = 0; i < n; i++) {
		const a = ring[i]!
		const b = ring[(i + 1) % n]!
		area += a.x * b.y - b.x * a.y
	}
	return area * 0.5
}

/** Even-odd point-in-multi-polygon test. */
export function pointInRingsEvenOdd(rings: readonly Ring[], px: number, py: number): boolean {
	let inside = false
	for (const ring of rings) {
		const n = ring.length
		if (n < 3) continue
		for (let i = 0, j = n - 1; i < n; j = i++) {
			const xi = ring[i]!.x
			const yi = ring[i]!.y
			const xj = ring[j]!.x
			const yj = ring[j]!.y
			const intersects = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi
			if (intersects) inside = !inside
		}
	}
	return inside
}

function flattenCubicAdaptive(
	x0: number,
	y0: number,
	x1: number,
	y1: number,
	x2: number,
	y2: number,
	x3: number,
	y3: number,
	tolSq: number,
	depth: number,
	out: Pt2[]
): void {
	const dx = x3 - x0
	const dy = y3 - y0
	const lenSq = dx * dx + dy * dy
	const d1 =
		lenSq > 1e-8 ? ((x1 - x0) * dy - (y1 - y0) * dx) ** 2 / lenSq : (x1 - x0) ** 2 + (y1 - y0) ** 2
	const d2 =
		lenSq > 1e-8 ? ((x2 - x0) * dy - (y2 - y0) * dx) ** 2 / lenSq : (x2 - x0) ** 2 + (y2 - y0) ** 2

	if ((d1 <= tolSq && d2 <= tolSq) || depth >= 8) {
		out.push({ x: x3, y: y3 })
		return
	}

	const q0x = (x0 + x1) * 0.5
	const q0y = (y0 + y1) * 0.5
	const q1x = (x1 + x2) * 0.5
	const q1y = (y1 + y2) * 0.5
	const q2x = (x2 + x3) * 0.5
	const q2y = (y2 + y3) * 0.5

	const r0x = (q0x + q1x) * 0.5
	const r0y = (q0y + q1y) * 0.5
	const r1x = (q1x + q2x) * 0.5
	const r1y = (q1y + q2y) * 0.5

	const sx = (r0x + r1x) * 0.5
	const sy = (r0y + r1y) * 0.5

	flattenCubicAdaptive(x0, y0, q0x, q0y, r0x, r0y, sx, sy, tolSq, depth + 1, out)
	flattenCubicAdaptive(sx, sy, r1x, r1y, q2x, q2y, x3, y3, tolSq, depth + 1, out)
}

function localToWorldPoint(layer: Layer, lx: number, ly: number): Pt2 {
	const cx = layer.width * 0.5
	const cy = layer.height * 0.5
	const sx = (lx - cx) * layer.scaleX
	const sy = (ly - cy) * layer.scaleY
	const rad = (layer.rotation * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const rx = sx * cos - sy * sin
	const ry = sx * sin + sy * cos
	const wcx = layer.x + cx * Math.abs(layer.scaleX)
	const wcy = layer.y + cy * Math.abs(layer.scaleY)
	return { x: wcx + rx, y: wcy + ry }
}

/** Extracts world-space closed polygon rings from a vector shape layer, normalized to consistent orientation. */
export function extractLayerWorldRings(layer: Layer, flatnessPx = 0.6): Ring[] {
	if (!layer.shapeSpec) return []
	const pathSpec = convertShapeSpecToPath(layer.shapeSpec)
	const tolSq = flatnessPx * flatnessPx
	const rawRings: Ring[] = []

	for (const sub of pathSpec.subPaths) {
		if (sub.nodes.length < 3) continue
		const pts: Pt2[] = []
		const first = localToWorldPoint(layer, sub.nodes[0]!.x, sub.nodes[0]!.y)
		pts.push(first)
		for (let i = 0; i < sub.nodes.length; i++) {
			const a = sub.nodes[i]!
			const b = sub.nodes[(i + 1) % sub.nodes.length]!
			const wa = localToWorldPoint(layer, a.x, a.y)
			const wb = localToWorldPoint(layer, b.x, b.y)
			if (isCurvedSegment(a, b)) {
				const wc1 = localToWorldPoint(layer, a.x + a.outX, a.y + a.outY)
				const wc2 = localToWorldPoint(layer, b.x + b.inX, b.y + b.inY)
				flattenCubicAdaptive(wa.x, wa.y, wc1.x, wc1.y, wc2.x, wc2.y, wb.x, wb.y, tolSq, 0, pts)
			} else {
				pts.push(wb)
			}
		}
		// Deduplicate closing point
		const clean: Ring = []
		for (const p of pts) {
			const prev = clean[clean.length - 1]
			if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-3) {
				clean.push(p)
			}
		}
		if (clean.length > 2) {
			const f = clean[0]!
			const l = clean[clean.length - 1]!
			if (Math.hypot(f.x - l.x, f.y - l.y) <= 1e-3) clean.pop()
		}
		if (clean.length >= 3 && Math.abs(signedRingArea(clean)) > 0.25) {
			rawRings.push(clean)
		}
	}

	return normalizeMultiRingOrientation(rawRings)
}

/**
 * Orients outer rings positively (`signedArea > 0` in screen `+Y` down = clockwise)
 * and hole rings negatively (`signedArea < 0`) so interior is always to the right in screen coords.
 */
function normalizeMultiRingOrientation(rings: Ring[]): Ring[] {
	return rings.map((ring, idx) => {
		// Test sample point inside an edge's inward normal or ring nesting depth
		const others = rings.filter((_, j) => j !== idx)
		const isHole = pointInRingsEvenOdd(others, ring[0]!.x, ring[0]!.y)
		const area = signedRingArea(ring)
		const wantPositive = !isHole
		if (area > 0 !== wantPositive) {
			return [...ring].reverse()
		}
		return ring
	})
}

function intersectSegmentsParam(s1: DirectedSeg, s2: DirectedSeg): [number, number] | null {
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
	if (t > -1e-7 && t < 1 + 1e-7 && u > -1e-7 && u < 1 + 1e-7) {
		return [Math.max(0, Math.min(1, t)), Math.max(0, Math.min(1, u))]
	}
	return null
}

function ringsToSegments(rings: readonly Ring[], offsetEps = 0): DirectedSeg[] {
	const segs: DirectedSeg[] = []
	for (const ring of rings) {
		const n = ring.length
		for (let i = 0; i < n; i++) {
			const a = ring[i]!
			const b = ring[(i + 1) % n]!
			segs.push({
				ax: a.x + offsetEps,
				ay: a.y + offsetEps * 0.73,
				bx: b.x + offsetEps,
				by: b.y + offsetEps * 0.73
			})
		}
	}
	return segs
}

function subdivideSegmentsAgainst(segsA: DirectedSeg[], segsB: DirectedSeg[]): DirectedSeg[] {
	const out: DirectedSeg[] = []
	for (let i = 0; i < segsA.length; i++) {
		const a = segsA[i]!
		const splits: number[] = [0, 1]
		for (let j = 0; j < segsB.length; j++) {
			const hit = intersectSegmentsParam(a, segsB[j]!)
			if (hit) {
				const t = hit[0]
				if (t > 1e-5 && t < 1 - 1e-5) splits.push(t)
			}
		}
		splits.sort((u, v) => u - v)
		for (let k = 0; k < splits.length - 1; k++) {
			const t0 = splits[k]!
			const t1 = splits[k + 1]!
			if (t1 - t0 < 1e-5) continue
			const ax = a.ax + (a.bx - a.ax) * t0
			const ay = a.ay + (a.by - a.ay) * t0
			const bx = a.ax + (a.bx - a.ax) * t1
			const by = a.ay + (a.by - a.ay) * t1
			if (Math.hypot(bx - ax, by - ay) > 1e-4) {
				out.push({ ax, ay, bx, by })
			}
		}
	}
	return out
}

function stitchDirectedSegmentsToRings(segments: DirectedSeg[]): Ring[] {
	if (segments.length === 0) return []
	const SNAP = 1e-3
	const vertices: Pt2[] = []
	const getVertexId = (x: number, y: number): number => {
		for (let i = 0; i < vertices.length; i++) {
			const v = vertices[i]!
			if (Math.abs(v.x - x) <= SNAP && Math.abs(v.y - y) <= SNAP) return i
		}
		vertices.push({ x, y })
		return vertices.length - 1
	}

	interface Edge {
		from: number
		to: number
		used: boolean
		angle: number
	}

	const edges: Edge[] = []
	const outgoing = new Map<number, number[]>()

	for (const s of segments) {
		const from = getVertexId(s.ax, s.ay)
		const to = getVertexId(s.bx, s.by)
		if (from === to) continue
		const idx = edges.length
		edges.push({
			from,
			to,
			used: false,
			angle: Math.atan2(s.by - s.ay, s.bx - s.ax)
		})
		const list = outgoing.get(from)
		if (list) list.push(idx)
		else outgoing.set(from, [idx])
	}

	const rings: Ring[] = []
	for (let startIdx = 0; startIdx < edges.length; startIdx++) {
		const startEdge = edges[startIdx]!
		if (startEdge.used) continue
		startEdge.used = true
		const ringIds: number[] = [startEdge.from]
		let curEdge = startEdge
		let safety = 0

		while (curEdge.to !== startEdge.from && safety++ < edges.length + 4) {
			ringIds.push(curEdge.to)
			const candidates = (outgoing.get(curEdge.to) ?? []).filter((ei) => !edges[ei]!.used)
			if (candidates.length === 0) break

			// At multi-way vertices, turn tightest clockwise/interior angle
			let bestEi = candidates[0]!
			if (candidates.length > 1) {
				const inAngle = curEdge.angle
				let bestTurn = Infinity
				for (const ei of candidates) {
					let delta = edges[ei]!.angle - (inAngle + Math.PI)
					while (delta <= -Math.PI * 2) delta += Math.PI * 2
					while (delta > 0) delta -= Math.PI * 2
					const turn = -delta
					if (turn < bestTurn) {
						bestTurn = turn
						bestEi = ei
					}
				}
			}
			const nextEdge = edges[bestEi]!
			nextEdge.used = true
			curEdge = nextEdge
		}

		if (curEdge.to === startEdge.from && ringIds.length >= 3) {
			const simplified = simplifyCollinearRing(
				ringIds.map((vid) => vertices[vid]!),
				0.05
			)
			if (simplified.length >= 3 && Math.abs(signedRingArea(simplified)) > 0.5) {
				rings.push(simplified)
			}
		}
	}

	return normalizeMultiRingOrientation(rings)
}

function simplifyCollinearRing(ring: Ring, tolPx: number): Ring {
	if (ring.length <= 3) return ring
	let cur = [...ring]
	let changed = true
	while (changed && cur.length > 3) {
		changed = false
		const next: Ring = []
		const n = cur.length
		for (let i = 0; i < n; i++) {
			const pt = cur[i]!
			// Guarantee a closed ring can never collapse below 3 vertices
			if (next.length + (n - 1 - i) < 3) {
				next.push(pt)
				continue
			}
			// Anchor `prev` on the last kept vertex (or cur[n-1] before any kept vertex),
			// never sliding forward over dropped points on smooth curves!
			const prev = next.length > 0 ? next[next.length - 1]! : cur[n - 1]!
			const after = cur[(i + 1) % n]!
			const dx = after.x - prev.x
			const dy = after.y - prev.y
			const len = Math.hypot(dx, dy)
			const perp =
				len > 1e-5
					? Math.abs((pt.x - prev.x) * dy - (pt.y - prev.y) * dx) / len
					: Math.hypot(pt.x - prev.x, pt.y - prev.y)
			// Only merge nearly-collinear points (preserve all true corners!)
			const v1x = pt.x - prev.x
			const v1y = pt.y - prev.y
			const v2x = after.x - pt.x
			const v2y = after.y - pt.y
			const dot = v1x * v2x + v1y * v2y
			if (perp <= tolPx && dot > 0) {
				changed = true
			} else {
				next.push(pt)
			}
		}
		cur = next
	}
	return cur
}

/** Pure binary 2D boolean operation on two multi-ring polygon sets. */
export function booleanMultiRings(
	ringsA: readonly Ring[],
	ringsB: readonly Ring[],
	op: VectorShapeBooleanOp
): Ring[] {
	if (ringsA.length === 0) return op === 'unite' || op === 'exclude' ? [...ringsB] : []
	if (ringsB.length === 0) return op === 'intersect' ? [] : [...ringsA]

	if (op === 'exclude') {
		const aMinusB = booleanMultiRings(ringsA, ringsB, 'subtract')
		const bMinusA = booleanMultiRings(ringsB, ringsA, 'subtract')
		return normalizeMultiRingOrientation([...aMinusB, ...bMinusA])
	}

	// Micro-perturbation on B prevents degenerate shared-collinear edge ambiguity
	const perturbedB: Ring[] = ringsB.map((r) =>
		r.map((p) => ({ x: p.x + 1.37e-4, y: p.y - 1.13e-4 }))
	)
	const segsA = ringsToSegments(ringsA)
	const segsB = ringsToSegments(perturbedB)

	const subA = subdivideSegmentsAgainst(segsA, segsB)
	const subB = subdivideSegmentsAgainst(segsB, segsA)

	const kept: DirectedSeg[] = []

	for (const s of subA) {
		const mx = (s.ax + s.bx) * 0.5
		const my = (s.ay + s.by) * 0.5
		const inB = pointInRingsEvenOdd(perturbedB, mx, my)
		if (op === 'unite' && !inB) kept.push(s)
		else if (op === 'intersect' && inB) kept.push(s)
		else if (op === 'subtract' && !inB) kept.push(s)
	}

	for (const s of subB) {
		const mx = (s.ax + s.bx) * 0.5
		const my = (s.ay + s.by) * 0.5
		const inA = pointInRingsEvenOdd(ringsA, mx, my)
		if (op === 'unite' && !inA) kept.push(s)
		else if (op === 'intersect' && inA) kept.push(s)
		else if (op === 'subtract' && inA) {
			// Reverse orientation so B's interior edge forms the inward cutout boundary of A \ B
			kept.push({ ax: s.bx, ay: s.by, bx: s.ax, by: s.ay })
		}
	}

	return stitchDirectedSegmentsToRings(kept)
}

function rdpOpenChain(pts: readonly Pt2[], tol: number): Pt2[] {
	if (pts.length <= 2) return [...pts]
	const a = pts[0]!
	const b = pts[pts.length - 1]!
	const dx = b.x - a.x
	const dy = b.y - a.y
	const lenSq = dx * dx + dy * dy
	let maxDistSq = -1
	let splitIdx = -1
	for (let i = 1; i < pts.length - 1; i++) {
		const p = pts[i]!
		let distSq: number
		if (lenSq < 1e-8) {
			distSq = (p.x - a.x) ** 2 + (p.y - a.y) ** 2
		} else {
			const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq))
			const qx = a.x + dx * u
			const qy = a.y + dy * u
			distSq = (p.x - qx) ** 2 + (p.y - qy) ** 2
		}
		if (distSq > maxDistSq) {
			maxDistSq = distSq
			splitIdx = i
		}
	}
	if (maxDistSq > tol * tol && splitIdx > 0) {
		const left = rdpOpenChain(pts.slice(0, splitIdx + 1), tol)
		const right = rdpOpenChain(pts.slice(splitIdx), tol)
		return [...left.slice(0, -1), ...right]
	}
	return [a, b]
}

function simplifyClosedRing(ring: readonly Pt2[], tol = 1.25): Pt2[] {
	if (ring.length <= 4) return [...ring]
	// Anchor RDP split at the sharpest turn vertex + antipodal vertex so sharp boolean cusps never drift
	let bestCornerIdx = 0
	let minCos = 2
	const n = ring.length
	for (let i = 0; i < n; i++) {
		const prev = ring[(i - 1 + n) % n]!
		const cur = ring[i]!
		const next = ring[(i + 1) % n]!
		const v1x = cur.x - prev.x
		const v1y = cur.y - prev.y
		const v2x = next.x - cur.x
		const v2y = next.y - cur.y
		const denom = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y)
		if (denom > 1e-6) {
			const c = (v1x * v2x + v1y * v2y) / denom
			if (c < minCos) {
				minCos = c
				bestCornerIdx = i
			}
		}
	}
	const rotated = [...ring.slice(bestCornerIdx), ...ring.slice(0, bestCornerIdx)]
	let farIdx = 1
	let farDistSq = -1
	const start = rotated[0]!
	for (let i = 1; i < rotated.length; i++) {
		const dSq = (rotated[i]!.x - start.x) ** 2 + (rotated[i]!.y - start.y) ** 2
		if (dSq > farDistSq) {
			farDistSq = dSq
			farIdx = i
		}
	}
	const half1 = rdpOpenChain(rotated.slice(0, farIdx + 1), tol)
	const half2 = rdpOpenChain([...rotated.slice(farIdx), start], tol)
	const merged = [...half1.slice(0, -1), ...half2.slice(0, -1)]
	return merged.length >= 3 ? merged : [...ring]
}

function isStraightChain(pts: readonly Pt2[], maxDev = 0.55): boolean {
	if (pts.length <= 2) return true
	const a = pts[0]!
	const b = pts[pts.length - 1]!
	const dx = b.x - a.x
	const dy = b.y - a.y
	const len = Math.hypot(dx, dy)
	if (len < 1e-4) return true
	for (let i = 1; i < pts.length - 1; i++) {
		const p = pts[i]!
		const perp = Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len
		if (perp > maxDev) return false
	}
	return true
}

function findSharpRingCornerIndices(ring: readonly Pt2[]): number[] {
	const n = ring.length
	if (n < 3) return []
	const candidates: { idx: number; cosTurn: number }[] = []
	for (let i = 0; i < n; i++) {
		const cur = ring[i]!
		// Walk backward/forward at least 2.5px along chord so tiny tessellation micro-steps don't fake corners
		let prev = ring[(i - 1 + n) % n]!
		for (let step = 1; step < Math.min(6, n - 1); step++) {
			const cand = ring[(i - step + n) % n]!
			prev = cand
			if (Math.hypot(cur.x - cand.x, cur.y - cand.y) >= 2.5) break
		}
		let next = ring[(i + 1) % n]!
		for (let step = 1; step < Math.min(6, n - 1); step++) {
			const cand = ring[(i + step) % n]!
			next = cand
			if (Math.hypot(cand.x - cur.x, cand.y - cur.y) >= 2.5) break
		}
		const v1x = cur.x - prev.x
		const v1y = cur.y - prev.y
		const v2x = next.x - cur.x
		const v2y = next.y - cur.y
		const l1 = Math.hypot(v1x, v1y)
		const l2 = Math.hypot(v2x, v2y)
		if (l1 > 1e-4 && l2 > 1e-4) {
			const cosTurn = (v1x * v2x + v1y * v2y) / (l1 * l2)
			// Turn > ~32° -> genuine sharp corner / boolean cusp
			if (cosTurn < 0.848) {
				candidates.push({ idx: i, cosTurn })
			}
		}
	}
	if (candidates.length <= 1) return candidates.map((c) => c.idx)

	// Non-maximum suppression: merge shoulder hits within 8px of a sharper true boolean cusp
	const kept: { idx: number; cosTurn: number }[] = []
	for (const cand of candidates) {
		const p = ring[cand.idx]!
		const last = kept[kept.length - 1]
		if (last && Math.hypot(p.x - ring[last.idx]!.x, p.y - ring[last.idx]!.y) < 8) {
			if (cand.cosTurn < last.cosTurn) kept[kept.length - 1] = cand
		} else {
			kept.push(cand)
		}
	}
	if (kept.length > 1) {
		const first = kept[0]!
		const last = kept[kept.length - 1]!
		if (
			Math.hypot(ring[first.idx]!.x - ring[last.idx]!.x, ring[first.idx]!.y - ring[last.idx]!.y) < 8
		) {
			if (last.cosTurn < first.cosTurn) {
				kept[0] = last
			}
			kept.pop()
		}
	}
	return kept.map((c) => c.idx).sort((a, b) => a - b)
}

function ringToFittedBezierNodes(
	ring: readonly Pt2[],
	shiftX: number,
	shiftY: number
): VectorAnchorNode[] {
	const n = ring.length
	if (n < 3) return ring.map((p) => createCornerNode(p.x - shiftX, p.y - shiftY))

	const shifted: Pt2[] = ring.map((p) => ({ x: p.x - shiftX, y: p.y - shiftY }))
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const p of shifted) {
		if (p.x < minX) minX = p.x
		if (p.x > maxX) maxX = p.x
		if (p.y < minY) minY = p.y
		if (p.y > maxY) maxY = p.y
	}
	const ringDiag = Math.hypot(maxX - minX, maxY - minY)
	const fitTol = Math.max(1.35, Math.min(2.6, ringDiag * 0.004))
	const cornerIdxs = findSharpRingCornerIndices(shifted)

	// Smooth closed curve with zero sharp cusps (e.g. ellipse) -> direct Schneider cubic fit!
	if (cornerIdxs.length === 0) {
		const fitted = fitCubicSubPathToPolyline(shifted, true, fitTol)
		if (fitted.nodes.length >= 3) return fitted.nodes
		return simplifyClosedRing(shifted, 1.25).map((p) => createCornerNode(p.x, p.y))
	}

	// Split closed ring at sharp corner / boolean cusp indices and fit each span independently!
	const outNodes: VectorAnchorNode[] = []
	for (let ci = 0; ci < cornerIdxs.length; ci++) {
		const startIdx = cornerIdxs[ci]!
		const endIdx = cornerIdxs[(ci + 1) % cornerIdxs.length]!
		const span: Pt2[] = []
		let k = startIdx
		let guard = 0
		while (guard++ <= n) {
			span.push(shifted[k]!)
			if (k === endIdx && span.length >= 2) break
			k = (k + 1) % n
		}
		if (span.length < 2) continue

		if (isStraightChain(span, 0.6)) {
			// Crisp straight segment between two sharp corners (preserves exact 8-node rect unions!)
			if (outNodes.length === 0) {
				outNodes.push(createCornerNode(span[0]!.x, span[0]!.y))
			}
			if (ci < cornerIdxs.length - 1) {
				outNodes.push(createCornerNode(span[span.length - 1]!.x, span[span.length - 1]!.y))
			}
			continue
		}

		// Curved span between two cusps -> Schneider iterative cubic Bézier fitting!
		const fitted = fitCubicSubPathToPolyline(span, false, fitTol)
		const fnodes = fitted.nodes
		if (fnodes.length < 2) {
			if (outNodes.length === 0) outNodes.push(createCornerNode(span[0]!.x, span[0]!.y))
			if (ci < cornerIdxs.length - 1) {
				outNodes.push(createCornerNode(span[span.length - 1]!.x, span[span.length - 1]!.y))
			}
			continue
		}
		if (outNodes.length === 0) {
			outNodes.push({
				...fnodes[0]!,
				inX: 0,
				inY: 0,
				kind: 'corner'
			})
		} else {
			const prevCorner = outNodes[outNodes.length - 1]!
			prevCorner.outX = fnodes[0]!.outX
			prevCorner.outY = fnodes[0]!.outY
			prevCorner.kind = 'corner'
		}
		for (let j = 1; j < fnodes.length - 1; j++) {
			outNodes.push(fnodes[j]!)
		}
		const lastFitted = fnodes[fnodes.length - 1]!
		if (ci === cornerIdxs.length - 1) {
			// Wrap incoming tangent cleanly into node 0
			const first = outNodes[0]!
			first.inX = lastFitted.inX
			first.inY = lastFitted.inY
			first.kind = 'corner'
		} else {
			outNodes.push({
				...lastFitted,
				outX: 0,
				outY: 0,
				kind: 'corner'
			})
		}
	}

	return outNodes.length >= 3
		? outNodes
		: simplifyClosedRing(shifted, 1.25).map((p) => createCornerNode(p.x, p.y))
}

export type PolyRing = Ring

/** Extracts world-space closed polygon rings from an arbitrary `VectorPathSpec` and 2D affine matrix `[a,b,c,d,tx,ty]`. */
export function extractPathSpecWorldRings(
	pathSpec: VectorPathSpec,
	m: readonly [number, number, number, number, number, number],
	flatnessPx = 0.6
): Ring[] {
	const tolSq = flatnessPx * flatnessPx
	const rawRings: Ring[] = []
	const mapPt = (lx: number, ly: number): Pt2 => ({
		x: m[0] * lx + m[2] * ly + m[4],
		y: m[1] * lx + m[3] * ly + m[5]
	})

	for (const sub of pathSpec.subPaths) {
		if (sub.nodes.length < 3) continue
		const pts: Pt2[] = []
		pts.push(mapPt(sub.nodes[0]!.x, sub.nodes[0]!.y))
		for (let i = 0; i < sub.nodes.length; i++) {
			const a = sub.nodes[i]!
			const b = sub.nodes[(i + 1) % sub.nodes.length]!
			const wa = mapPt(a.x, a.y)
			const wb = mapPt(b.x, b.y)
			if (isCurvedSegment(a, b)) {
				const wc1 = mapPt(a.x + a.outX, a.y + a.outY)
				const wc2 = mapPt(b.x + b.inX, b.y + b.inY)
				flattenCubicAdaptive(wa.x, wa.y, wc1.x, wc1.y, wc2.x, wc2.y, wb.x, wb.y, tolSq, 0, pts)
			} else {
				pts.push(wb)
			}
		}
		const clean: Ring = []
		for (const p of pts) {
			const prev = clean[clean.length - 1]
			if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-3) {
				clean.push(p)
			}
		}
		if (clean.length > 2) {
			const f = clean[0]!
			const l = clean[clean.length - 1]!
			if (Math.hypot(f.x - l.x, f.y - l.y) <= 1e-3) clean.pop()
		}
		if (clean.length >= 3 && Math.abs(signedRingArea(clean)) > 0.25) {
			rawRings.push(clean)
		}
	}

	return normalizeMultiRingOrientation(rawRings)
}

/** Packs oriented world-space rings into a tight local `VectorPathSpec` with artboard bounds. */
export function ringsToFittedVectorPath(
	rings: readonly Ring[],
	strokeWidth = 2
): {
	path: VectorPathSpec
	x: number
	y: number
	width: number
	height: number
} | null {
	if (rings.length === 0) return null
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const ring of rings) {
		for (const p of ring) {
			if (p.x < minX) minX = p.x
			if (p.x > maxX) maxX = p.x
			if (p.y < minY) minY = p.y
			if (p.y > maxY) maxY = p.y
		}
	}
	if (!Number.isFinite(minX)) return null

	const pad = Math.ceil(Math.max(2, strokeWidth * 0.5 + 2))
	const shiftX = minX - pad
	const shiftY = minY - pad
	const width = Math.max(12, Math.ceil(maxX - minX + pad * 2))
	const height = Math.max(12, Math.ceil(maxY - minY + pad * 2))

	const subPaths: VectorSubPath[] = rings.map((ring) => ({
		id: makeId('sub'),
		closed: true,
		nodes: ringToFittedBezierNodes(ring, shiftX, shiftY)
	}))

	return {
		path: {
			subPaths,
			fillRule: 'evenodd',
			strokeLinejoin: 'round'
		},
		x: Math.round(shiftX),
		y: Math.round(shiftY),
		width,
		height
	}
}

/**
 * Executes a Pathfinder Boolean operation (`unite | subtract | intersect | exclude`) across 2+
 * vector layers ordered bottom-to-top, returning the merged local `VectorPathSpec` and artboard bounds.
 */
export function computeLayersVectorBoolean(
	orderedLayers: readonly Layer[],
	op: VectorShapeBooleanOp,
	strokeWidth = 2
): {
	path: VectorPathSpec
	x: number
	y: number
	width: number
	height: number
} | null {
	const valid = orderedLayers.filter((l) => Boolean(l.shapeSpec))
	if (valid.length < 2) return null

	let acc = extractLayerWorldRings(valid[0]!)
	for (let i = 1; i < valid.length; i++) {
		const nextRings = extractLayerWorldRings(valid[i]!)
		acc = booleanMultiRings(acc, nextRings, op)
	}
	return ringsToFittedVectorPath(acc, strokeWidth)
}
