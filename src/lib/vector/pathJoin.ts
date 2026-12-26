// Scrub Join Tool Engine (Auto-Trim Overhangs & Gap Bridging)
// -----------------------------------------------------------
// Description: Freehand Illustrator-style Join Tool that scrubs across messy intersecting open
// vector paths to clip overhanging tails at exact cubic-cubic intersections, or smoothly bridges
// nearby non-touching open endpoints into a single continuous cubic Bézier subpath.

import { makeId } from '../id'
import type { VectorAnchorNode, VectorPathSpec, VectorSubPath } from '../types'
import { isCurvedSegment } from '../vectorPath'
import { cubicTightBounds, evalCubic, evalCubicDeriv, splitCubic, type Vec2 } from './bezierMath'

export interface CubicIntersection {
	tA: number
	tB: number
	x: number
	y: number
}

function pointToSegDist(
	px: number,
	py: number,
	ax: number,
	ay: number,
	bx: number,
	by: number
): number {
	const dx = bx - ax
	const dy = by - ay
	const lenSq = dx * dx + dy * dy
	if (lenSq < 1e-8) return Math.hypot(px - ax, py - ay)
	const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
	return Math.hypot(px - (ax + dx * t), py - (ay + dy * t))
}

function distToPolyline(px: number, py: number, poly: ReadonlyArray<Vec2>): number {
	if (poly.length === 0) return Infinity
	if (poly.length === 1) return Math.hypot(px - poly[0]!.x, py - poly[0]!.y)
	let best = Infinity
	for (let i = 0; i < poly.length - 1; i++) {
		const a = poly[i]!
		const b = poly[i + 1]!
		const d = pointToSegDist(px, py, a.x, a.y, b.x, b.y)
		if (d < best) best = d
	}
	return best
}

function lineSegIntersection(
	a0: Vec2,
	a1: Vec2,
	b0: Vec2,
	b1: Vec2
): { tA: number; tB: number; x: number; y: number } | null {
	const rx = a1.x - a0.x
	const ry = a1.y - a0.y
	const sx = b1.x - b0.x
	const sy = b1.y - b0.y
	const denom = rx * sy - ry * sx
	if (Math.abs(denom) < 1e-9) return null
	const qpx = b0.x - a0.x
	const qpy = b0.y - a0.y
	const tA = (qpx * sy - qpy * sx) / denom
	const tB = (qpx * ry - qpy * rx) / denom
	if (tA >= -1e-5 && tA <= 1 + 1e-5 && tB >= -1e-5 && tB <= 1 + 1e-5) {
		const ca = Math.max(0, Math.min(1, tA))
		const cb = Math.max(0, Math.min(1, tB))
		return { tA: ca, tB: cb, x: a0.x + rx * ca, y: a0.y + ry * ca }
	}
	return null
}

function cubicFlatnessError(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2): number {
	const ux = 3 * p1.x - 2 * p0.x - p3.x
	const uy = 3 * p1.y - 2 * p0.y - p3.y
	const vx = 3 * p2.x - 2 * p3.x - p0.x
	const vy = 3 * p2.y - 2 * p3.y - p0.y
	return Math.max(ux * ux, vx * vx) + Math.max(uy * uy, vy * vy)
}

/** Finds all intersections between two cubic Bézier segments via adaptive de Casteljau subdivision. */
export function intersectCubics(
	a0: Vec2,
	a1: Vec2,
	a2: Vec2,
	a3: Vec2,
	b0: Vec2,
	b1: Vec2,
	b2: Vec2,
	b3: Vec2,
	tol = 0.08
): CubicIntersection[] {
	const results: CubicIntersection[] = []
	const tolSq = tol * tol * 16

	const recurse = (
		ca: [Vec2, Vec2, Vec2, Vec2],
		ta0: number,
		ta1: number,
		cb: [Vec2, Vec2, Vec2, Vec2],
		tb0: number,
		tb1: number,
		depth: number
	) => {
		const ba = cubicTightBounds(ca[0], ca[1], ca[2], ca[3])
		const bb = cubicTightBounds(cb[0], cb[1], cb[2], cb[3])
		if (
			ba.maxX + tol < bb.minX ||
			bb.maxX + tol < ba.minX ||
			ba.maxY + tol < bb.minY ||
			bb.maxY + tol < ba.minY
		) {
			return
		}
		const flatA = cubicFlatnessError(ca[0], ca[1], ca[2], ca[3]) <= tolSq
		const flatB = cubicFlatnessError(cb[0], cb[1], cb[2], cb[3]) <= tolSq
		if ((flatA && flatB) || depth >= 11) {
			const hit = lineSegIntersection(ca[0], ca[3], cb[0], cb[3])
			if (hit) {
				const tA = ta0 + (ta1 - ta0) * hit.tA
				const tB = tb0 + (tb1 - tb0) * hit.tB
				if (!results.some((r) => Math.abs(r.tA - tA) < 1e-3 && Math.abs(r.tB - tB) < 1e-3)) {
					const pt = evalCubic(a0, a1, a2, a3, tA)
					results.push({ tA, tB, x: pt.x, y: pt.y })
				}
			}
			return
		}
		const sa = splitCubic(ca[0], ca[1], ca[2], ca[3], 0.5)
		const sb = splitCubic(cb[0], cb[1], cb[2], cb[3], 0.5)
		const tam = (ta0 + ta1) * 0.5
		const tbm = (tb0 + tb1) * 0.5
		recurse(sa.left, ta0, tam, sb.left, tb0, tbm, depth + 1)
		recurse(sa.left, ta0, tam, sb.right, tbm, tb1, depth + 1)
		recurse(sa.right, tam, ta1, sb.left, tb0, tbm, depth + 1)
		recurse(sa.right, tam, ta1, sb.right, tbm, tb1, depth + 1)
	}

	recurse([a0, a1, a2, a3], 0, 1, [b0, b1, b2, b3], 0, 1, 0)
	return results
}

function cloneNode(n: VectorAnchorNode): VectorAnchorNode {
	return { ...n }
}

function reverseSubPathNodes(nodes: ReadonlyArray<VectorAnchorNode>): VectorAnchorNode[] {
	return [...nodes].reverse().map((n) => ({
		...n,
		inX: n.outX,
		inY: n.outY,
		outX: n.inX,
		outY: n.inY
	}))
}

function getSegmentCubic(a: VectorAnchorNode, b: VectorAnchorNode): [Vec2, Vec2, Vec2, Vec2] {
	if (!isCurvedSegment(a, b)) {
		return [
			{ x: a.x, y: a.y },
			{ x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 },
			{ x: a.x + ((b.x - a.x) * 2) / 3, y: a.y + ((b.y - a.y) * 2) / 3 },
			{ x: b.x, y: b.y }
		]
	}
	return [
		{ x: a.x, y: a.y },
		{ x: a.x + a.outX, y: a.y + a.outY },
		{ x: b.x + b.inX, y: b.y + b.inY },
		{ x: b.x, y: b.y }
	]
}

function approxSubPathTailLen(
	nodes: ReadonlyArray<VectorAnchorNode>,
	fromIdx: number,
	toEnd: boolean
): number {
	let total = 0
	if (toEnd) {
		for (let i = fromIdx; i < nodes.length - 1; i++) {
			total += Math.hypot(nodes[i + 1]!.x - nodes[i]!.x, nodes[i + 1]!.y - nodes[i]!.y)
		}
	} else {
		for (let i = 0; i < fromIdx; i++) {
			total += Math.hypot(nodes[i + 1]!.x - nodes[i]!.x, nodes[i + 1]!.y - nodes[i]!.y)
		}
	}
	return total
}

/**
 * Splits an open subpath at segment `segIdx`, parameter `t`, and keeps either the prefix
 * (`keepBefore === true`, ending at the split point) or the suffix (`keepBefore === false`,
 * starting at the split point).
 */
function trimOpenSubPathAt(
	sp: VectorSubPath,
	segIdx: number,
	t: number,
	keepBefore: boolean
): VectorAnchorNode[] {
	const a = sp.nodes[segIdx]!
	const b = sp.nodes[segIdx + 1]!
	const curved = isCurvedSegment(a, b)
	const [p0, p1, p2, p3] = getSegmentCubic(a, b)
	const { left, right } = splitCubic(p0, p1, p2, p3, t)
	const cutPt = left[3]

	if (keepBefore) {
		const out = sp.nodes.slice(0, segIdx + 1).map(cloneNode)
		const prev = out[out.length - 1]!
		if (curved) {
			prev.outX = left[1].x - prev.x
			prev.outY = left[1].y - prev.y
		} else {
			prev.outX = 0
			prev.outY = 0
		}
		out.push({
			id: makeId('nd'),
			x: cutPt.x,
			y: cutPt.y,
			inX: curved ? left[2].x - cutPt.x : 0,
			inY: curved ? left[2].y - cutPt.y : 0,
			outX: 0,
			outY: 0,
			kind: 'corner'
		})
		return out
	}

	const out = sp.nodes.slice(segIdx + 1).map(cloneNode)
	const next = out[0]!
	if (curved) {
		next.inX = right[2].x - next.x
		next.inY = right[2].y - next.y
	} else {
		next.inX = 0
		next.inY = 0
	}
	return [
		{
			id: makeId('nd'),
			x: cutPt.x,
			y: cutPt.y,
			inX: 0,
			inY: 0,
			outX: curved ? right[1].x - cutPt.x : 0,
			outY: curved ? right[1].y - cutPt.y : 0,
			kind: 'corner'
		},
		...out
	]
}

function weldOrderedChains(
	chainA: VectorAnchorNode[],
	chainB: VectorAnchorNode[]
): VectorAnchorNode[] {
	if (chainA.length === 0) return chainB
	if (chainB.length === 0) return chainA
	const endA = chainA[chainA.length - 1]!
	const startB = chainB[0]!
	const mergedJunction: VectorAnchorNode = {
		id: makeId('nd'),
		x: (endA.x + startB.x) * 0.5,
		y: (endA.y + startB.y) * 0.5,
		inX: endA.inX,
		inY: endA.inY,
		outX: startB.outX,
		outY: startB.outY,
		kind: 'corner'
	}
	return [...chainA.slice(0, -1), mergedJunction, ...chainB.slice(1)]
}

function estimateEndpointOutwardTangent(
	nodes: ReadonlyArray<VectorAnchorNode>,
	atEnd: boolean
): Vec2 {
	if (nodes.length < 2) return { x: 1, y: 0 }
	const a = atEnd ? nodes[nodes.length - 2]! : nodes[1]!
	const b = atEnd ? nodes[nodes.length - 1]! : nodes[0]!
	const [p0, p1, p2, p3] = atEnd ? getSegmentCubic(a, b) : getSegmentCubic(b, a)
	const d = atEnd ? evalCubicDeriv(p0, p1, p2, p3, 1) : evalCubicDeriv(p0, p1, p2, p3, 0)
	const dir = atEnd ? d : { x: -d.x, y: -d.y }
	const len = Math.hypot(dir.x, dir.y)
	if (len > 1e-5) return { x: dir.x / len, y: dir.y / len }
	const dx = b.x - a.x
	const dy = b.y - a.y
	const dl = Math.hypot(dx, dy)
	return dl > 1e-5 ? { x: dx / dl, y: dy / dl } : { x: 1, y: 0 }
}

function intersectForwardRays(
	pA: Vec2,
	dirA: Vec2,
	pB: Vec2,
	dirB: Vec2,
	maxReach: number
): Vec2 | null {
	const denom = dirA.x * dirB.y - dirA.y * dirB.x
	if (Math.abs(denom) < 0.08) return null
	const qpx = pB.x - pA.x
	const qpy = pB.y - pA.y
	const tA = (qpx * dirB.y - qpy * dirB.x) / denom
	const tB = (qpx * dirA.y - qpy * dirA.x) / denom
	if (tA > 0.5 && tB > 0.5 && tA <= maxReach && tB <= maxReach) {
		return { x: pA.x + dirA.x * tA, y: pA.y + dirA.y * tA }
	}
	return null
}

export interface ScrubJoinResult {
	path: VectorPathSpec
	mode: 'trim-join' | 'corner-extend' | 'bridge-join' | 'close-self'
	joinPoint: Vec2
	changed: boolean
}

/**
 * Executes Illustrator-style **Scrub Join** over open subpaths in `spec` using a freehand
 * `scrubPolyline` and brush reach `brushRadius` (in path-local coordinates).
 *
 * 1. If two open segments intersect within `brushRadius` of the scrub trail, clips both
 *    overhanging tails at the exact cubic intersection and welds them into one clean corner.
 * 2. Otherwise, finds the two closest open endpoints touched by the scrub trail:
 *    - Extends their tangents to a crisp corner if the rays converge cleanly nearby, or
 *    - Bridges them smoothly into one continuous subpath (closing if same subpath).
 */
export function scrubJoinOpenPaths(
	spec: VectorPathSpec,
	scrubPolyline: ReadonlyArray<Vec2>,
	brushRadius = 18
): ScrubJoinResult {
	const emptyResult: ScrubJoinResult = {
		path: spec,
		mode: 'bridge-join',
		joinPoint: scrubPolyline[0] ?? { x: 0, y: 0 },
		changed: false
	}
	if (scrubPolyline.length === 0) return emptyResult

	const openIndices: number[] = []
	for (let i = 0; i < spec.subPaths.length; i++) {
		const sp = spec.subPaths[i]!
		if (!sp.closed && sp.nodes.length >= 2) openIndices.push(i)
	}
	if (openIndices.length === 0) return emptyResult

	const reach = Math.max(8, brushRadius)

	// -------------------------------------------------------------------------
	// Pass 1: Detect crossing open segments near the scrub trail -> Trim & Weld
	// -------------------------------------------------------------------------
	interface CrossingCandidate {
		spIdxA: number
		segA: number
		tA: number
		spIdxB: number
		segB: number
		tB: number
		pt: Vec2
		distToScrub: number
	}
	let bestCross: CrossingCandidate | null = null

	for (let oi = 0; oi < openIndices.length; oi++) {
		const idxA = openIndices[oi]!
		const spA = spec.subPaths[idxA]!
		for (let oj = oi; oj < openIndices.length; oj++) {
			const idxB = openIndices[oj]!
			const spB = spec.subPaths[idxB]!
			for (let sA = 0; sA < spA.nodes.length - 1; sA++) {
				const startB = idxA === idxB ? sA + 2 : 0
				for (let sB = startB; sB < spB.nodes.length - 1; sB++) {
					const ca = getSegmentCubic(spA.nodes[sA]!, spA.nodes[sA + 1]!)
					const cb = getSegmentCubic(spB.nodes[sB]!, spB.nodes[sB + 1]!)
					const hits = intersectCubics(ca[0], ca[1], ca[2], ca[3], cb[0], cb[1], cb[2], cb[3])
					for (const hit of hits) {
						const d = distToPolyline(hit.x, hit.y, scrubPolyline)
						if (d <= reach * 1.4 && (!bestCross || d < bestCross.distToScrub)) {
							bestCross = {
								spIdxA: idxA,
								segA: sA,
								tA: hit.tA,
								spIdxB: idxB,
								segB: sB,
								tB: hit.tB,
								pt: { x: hit.x, y: hit.y },
								distToScrub: d
							}
						}
					}
				}
			}
		}
	}

	if (bestCross) {
		const { spIdxA, segA, tA, spIdxB, segB, tB, pt } = bestCross
		if (spIdxA === spIdxB) {
			// Self-crossing open loop -> trim both overhanging tails and close into a crisp loop!
			const sp = spec.subPaths[spIdxA]!
			const firstTrim = trimOpenSubPathAt(sp, segA, tA, false)
			const shift = segB - segA
			const loopNodes =
				shift > 0 && shift < firstTrim.length - 1
					? trimOpenSubPathAt({ ...sp, nodes: firstTrim }, shift, tB, true)
					: firstTrim
			if (loopNodes.length >= 3) {
				const first = loopNodes[0]!
				const last = loopNodes[loopNodes.length - 1]!
				first.inX = last.inX
				first.inY = last.inY
				first.kind = 'corner'
				loopNodes.pop()
				const nextSubs = spec.subPaths.map((s, idx) =>
					idx === spIdxA ? { ...s, closed: true, nodes: loopNodes } : s
				)
				return {
					path: { ...spec, subPaths: nextSubs },
					mode: 'close-self',
					joinPoint: pt,
					changed: true
				}
			}
		} else {
			// Two distinct open paths crossing -> keep the longer body of each, discard overhanging tails!
			const spA = spec.subPaths[spIdxA]!
			const spB = spec.subPaths[spIdxB]!
			const beforeA = approxSubPathTailLen(spA.nodes, segA, false) + tA * 20
			const afterA = approxSubPathTailLen(spA.nodes, segA + 1, true) + (1 - tA) * 20
			const keepBeforeA = beforeA >= afterA

			const beforeB = approxSubPathTailLen(spB.nodes, segB, false) + tB * 20
			const afterB = approxSubPathTailLen(spB.nodes, segB + 1, true) + (1 - tB) * 20
			const keepBeforeB = beforeB >= afterB

			let chainA = trimOpenSubPathAt(spA, segA, tA, keepBeforeA)
			if (!keepBeforeA) chainA = reverseSubPathNodes(chainA)

			let chainB = trimOpenSubPathAt(spB, segB, tB, keepBeforeB)
			if (keepBeforeB) chainB = reverseSubPathNodes(chainB)

			const welded = weldOrderedChains(chainA, chainB)
			const nextSubs: VectorSubPath[] = []
			for (let i = 0; i < spec.subPaths.length; i++) {
				if (i === spIdxA) nextSubs.push({ id: makeId('sub'), closed: false, nodes: welded })
				else if (i === spIdxB) continue
				else nextSubs.push(spec.subPaths[i]!)
			}
			return {
				path: { ...spec, subPaths: nextSubs },
				mode: 'trim-join',
				joinPoint: pt,
				changed: true
			}
		}
	}

	// -------------------------------------------------------------------------
	// Pass 2: Bridge / Extend two nearby open endpoints touched by the scrub
	// -------------------------------------------------------------------------
	interface OpenEndpoint {
		spIdx: number
		atEnd: boolean
		pt: Vec2
		distToScrub: number
	}
	const endpoints: OpenEndpoint[] = []
	for (const spIdx of openIndices) {
		const sp = spec.subPaths[spIdx]!
		const first = sp.nodes[0]!
		const last = sp.nodes[sp.nodes.length - 1]!
		const dFirst = distToPolyline(first.x, first.y, scrubPolyline)
		const dLast = distToPolyline(last.x, last.y, scrubPolyline)
		if (dFirst <= reach * 1.8) {
			endpoints.push({ spIdx, atEnd: false, pt: { x: first.x, y: first.y }, distToScrub: dFirst })
		}
		if (dLast <= reach * 1.8) {
			endpoints.push({ spIdx, atEnd: true, pt: { x: last.x, y: last.y }, distToScrub: dLast })
		}
	}

	if (endpoints.length < 2) return emptyResult
	endpoints.sort((a, b) => a.distToScrub - b.distToScrub)
	const epA = endpoints[0]!
	// Prefer an endpoint on a DIFFERENT subpath if available, else the opposite end of same subpath
	const epB =
		endpoints.find((e) => e.spIdx !== epA.spIdx) ??
		endpoints.find((e) => e.spIdx === epA.spIdx && e.atEnd !== epA.atEnd)
	if (!epB) return emptyResult

	if (epA.spIdx === epB.spIdx) {
		// Close the open subpath cleanly
		const sp = spec.subPaths[epA.spIdx]!
		const nodes = sp.nodes.map(cloneNode)
		const first = nodes[0]!
		const last = nodes[nodes.length - 1]!
		const gap = Math.hypot(first.x - last.x, first.y - last.y)
		if (gap <= 4 && nodes.length >= 3) {
			first.inX = last.inX
			first.inY = last.inY
			nodes.pop()
		}
		const nextSubs = spec.subPaths.map((s, idx) =>
			idx === epA.spIdx ? { ...s, closed: true, nodes } : s
		)
		return {
			path: { ...spec, subPaths: nextSubs },
			mode: 'close-self',
			joinPoint: { x: (first.x + last.x) * 0.5, y: (first.y + last.y) * 0.5 },
			changed: true
		}
	}

	const spA = spec.subPaths[epA.spIdx]!
	const spB = spec.subPaths[epB.spIdx]!
	const chainA = epA.atEnd ? spA.nodes.map(cloneNode) : reverseSubPathNodes(spA.nodes)
	const chainB = epB.atEnd ? reverseSubPathNodes(spB.nodes) : spB.nodes.map(cloneNode)

	const endA = chainA[chainA.length - 1]!
	const startB = chainB[0]!
	const gap = Math.hypot(endA.x - startB.x, endA.y - startB.y)

	const dirA = estimateEndpointOutwardTangent(chainA, true)
	const dirB = estimateEndpointOutwardTangent(chainB, false)
	const cornerMeet =
		gap > 2.5
			? intersectForwardRays(endA, dirA, startB, dirB, Math.max(reach * 3, gap * 2.5))
			: null

	let joinedNodes: VectorAnchorNode[]
	let mode: ScrubJoinResult['mode']
	let joinPoint: Vec2

	if (gap <= 2.5) {
		joinedNodes = weldOrderedChains(chainA, chainB)
		mode = 'bridge-join'
		joinPoint = { x: (endA.x + startB.x) * 0.5, y: (endA.y + startB.y) * 0.5 }
	} else if (cornerMeet) {
		endA.outX = 0
		endA.outY = 0
		startB.inX = 0
		startB.inY = 0
		const cornerNode: VectorAnchorNode = {
			id: makeId('nd'),
			x: cornerMeet.x,
			y: cornerMeet.y,
			inX: 0,
			inY: 0,
			outX: 0,
			outY: 0,
			kind: 'corner'
		}
		joinedNodes = [...chainA, cornerNode, ...chainB]
		mode = 'corner-extend'
		joinPoint = cornerMeet
	} else {
		// Smooth C1 cubic bridge when tangents don't form a sharp exterior corner
		const handleLen = Math.min(gap * 0.35, reach * 1.2)
		endA.outX = dirA.x * handleLen
		endA.outY = dirA.y * handleLen
		startB.inX = dirB.x * handleLen
		startB.inY = dirB.y * handleLen
		joinedNodes = [...chainA, ...chainB]
		mode = 'bridge-join'
		joinPoint = { x: (endA.x + startB.x) * 0.5, y: (endA.y + startB.y) * 0.5 }
	}

	const nextSubs: VectorSubPath[] = []
	for (let i = 0; i < spec.subPaths.length; i++) {
		if (i === epA.spIdx) nextSubs.push({ id: makeId('sub'), closed: false, nodes: joinedNodes })
		else if (i === epB.spIdx) continue
		else nextSubs.push(spec.subPaths[i]!)
	}
	return {
		path: { ...spec, subPaths: nextSubs },
		mode,
		joinPoint,
		changed: true
	}
}
