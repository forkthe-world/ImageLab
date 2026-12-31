// Non-Destructive Live Corners Engine
// -----------------------------------
// Description: Computes on-canvas Live Corner widgets for sharp polygon/path vertices and
// generates exact circular-arc ('round'), concave ('inverted-round'), and beveled ('chamfer')
// corner fillets with automatic adjacent-edge setback clamping so segments never cross over.

import { makeId } from '../id'
import type { VectorAnchorNode, VectorPathSpec, VectorSubPath } from '../types'
import { isCurvedSegment } from '../vectorPath'
import type { VectorCornerRadius, VectorCornerStyle } from './vectorTypes'

export interface CornerWidgetInfo {
	subPathId: string
	nodeId: string
	cornerIndex: number
	/** Original corner vertex position in path-local coordinates. */
	x: number
	y: number
	/** Inward unit bisector pointing toward the interior of the corner. */
	bisectorX: number
	bisectorY: number
	/** Half of the interior corner angle in radians (in (0, pi/2)). */
	halfAngle: number
	/** Maximum safe radius (px) before touching half of either incident edge. */
	maxRadius: number
	/** Currently active radius (px) for this corner. */
	radius: number
	/** Currently active corner style. */
	style: VectorCornerStyle
	/** On-canvas widget handle center in path-local coordinates. */
	widgetX: number
	widgetY: number
}

export function cycleCornerStyle(style: VectorCornerStyle): VectorCornerStyle {
	if (style === 'round') return 'inverted-round'
	if (style === 'inverted-round') return 'chamfer'
	return 'round'
}

interface CornerGeometry {
	subPathId: string
	nodeIndex: number
	nodeId: string
	prevIndex: number
	nextIndex: number
	uxPrev: number
	uyPrev: number
	lenPrev: number
	uxNext: number
	uyNext: number
	lenNext: number
	halfAngle: number
	bisectorX: number
	bisectorY: number
	maxRadius: number
	/** Distance from corner vertex to arc center per unit radius = 1 / sin(halfAngle). */
	centerDistFactor: number
	/** Setback distance along each edge per unit radius = 1 / tan(halfAngle). */
	setbackFactor: number
}

function analyzeEligibleCorners(sub: VectorSubPath): Map<number, CornerGeometry> {
	const map = new Map<number, CornerGeometry>()
	const n = sub.nodes.length
	if (n < 3) return map

	for (let i = 0; i < n; i++) {
		if (!sub.closed && (i === 0 || i === n - 1)) continue
		const prevIdx = (i - 1 + n) % n
		const nextIdx = (i + 1) % n
		const prev = sub.nodes[prevIdx]!
		const cur = sub.nodes[i]!
		const next = sub.nodes[nextIdx]!

		// Only sharp linear-to-linear corners are eligible for Live Corner widgets
		if (isCurvedSegment(prev, cur) || isCurvedSegment(cur, next)) continue

		const dxP = prev.x - cur.x
		const dyP = prev.y - cur.y
		const lenPrev = Math.hypot(dxP, dyP)
		const dxN = next.x - cur.x
		const dyN = next.y - cur.y
		const lenNext = Math.hypot(dxN, dyN)
		if (lenPrev < 2 || lenNext < 2) continue

		const uxPrev = dxP / lenPrev
		const uyPrev = dyP / lenPrev
		const uxNext = dxN / lenNext
		const uyNext = dyN / lenNext

		const cosFull = Math.max(-1, Math.min(1, uxPrev * uxNext + uyPrev * uyNext))
		const fullAngle = Math.acos(cosFull)
		// Reject nearly straight (> 175 deg) or needle-sharp (< 5 deg) angles
		if (fullAngle > (175 * Math.PI) / 180 || fullAngle < (5 * Math.PI) / 180) continue

		const halfAngle = fullAngle * 0.5
		const bx = uxPrev + uxNext
		const by = uyPrev + uyNext
		const bLen = Math.hypot(bx, by)
		if (bLen < 1e-6) continue
		const bisectorX = bx / bLen
		const bisectorY = by / bLen

		const tanHalf = Math.tan(halfAngle)
		const sinHalf = Math.sin(halfAngle)
		if (tanHalf < 1e-4 || sinHalf < 1e-4) continue

		// Safe independent limit (capped at 49% of shortest edge; edge-pair clamping also enforces total <= 98%)
		const maxSetback = Math.min(lenPrev, lenNext) * 0.49
		const maxRadius = Math.max(0, maxSetback * tanHalf)

		map.set(i, {
			subPathId: sub.id,
			nodeIndex: i,
			nodeId: cur.id,
			prevIndex: prevIdx,
			nextIndex: nextIdx,
			uxPrev,
			uyPrev,
			lenPrev,
			uxNext,
			uyNext,
			lenNext,
			halfAngle,
			bisectorX,
			bisectorY,
			maxRadius,
			centerDistFactor: 1 / sinHalf,
			setbackFactor: 1 / tanHalf
		})
	}
	return map
}

/**
 * Computes on-canvas Live Corner widget positions & limits for `basePath`.
 * When `selectedNodeIds` is non-empty, only widgets for selected corners are returned (matching Illustrator).
 * When `selectedNodeIds` is empty, all eligible sharp corners on the path are returned.
 */
export function computeCornerWidgets(
	basePath: VectorPathSpec,
	cornerRadii: readonly VectorCornerRadius[] = [],
	selectedNodeIds: readonly string[] = [],
	minHandleOffsetPx = 14
): CornerWidgetInfo[] {
	const radiiMap = new Map<string, VectorCornerRadius>()
	for (const cr of cornerRadii) radiiMap.set(cr.nodeId, cr)
	const filterSet = selectedNodeIds.length > 0 ? new Set(selectedNodeIds) : null
	const widgets: CornerWidgetInfo[] = []

	for (const sub of basePath.subPaths) {
		const eligible = analyzeEligibleCorners(sub)
		for (const [idx, geom] of eligible.entries()) {
			if (filterSet && !filterSet.has(geom.nodeId)) continue
			const cur = sub.nodes[idx]!
			const entry = radiiMap.get(geom.nodeId)
			const radius = Math.max(0, Math.min(geom.maxRadius, entry?.radius ?? 0))
			const style: VectorCornerStyle = entry?.style ?? 'round'
			const baseDist = Math.min(
				Math.max(minHandleOffsetPx, radius * geom.centerDistFactor),
				(Math.min(geom.lenPrev, geom.lenNext) * 0.48) / Math.max(0.25, Math.cos(geom.halfAngle))
			)
			widgets.push({
				subPathId: sub.id,
				nodeId: geom.nodeId,
				cornerIndex: idx,
				x: cur.x,
				y: cur.y,
				bisectorX: geom.bisectorX,
				bisectorY: geom.bisectorY,
				halfAngle: geom.halfAngle,
				maxRadius: geom.maxRadius,
				radius,
				style,
				widgetX: cur.x + geom.bisectorX * baseDist,
				widgetY: cur.y + geom.bisectorY * baseDist
			})
		}
	}
	return widgets
}

/**
 * Projects a pointer drag `(lx, ly)` onto a Live Corner widget's inward bisector to compute its
 * clamped live radius in path-local pixels.
 */
export function computeDraggedCornerRadius(
	widget: CornerWidgetInfo,
	lx: number,
	ly: number,
	minHandleOffsetPx = 14
): number {
	const proj = (lx - widget.x) * widget.bisectorX + (ly - widget.y) * widget.bisectorY
	if (proj <= minHandleOffsetPx * 0.4) return 0
	const rawR = proj * Math.sin(widget.halfAngle)
	return Math.round(Math.max(0, Math.min(widget.maxRadius, rawR)) * 10) / 10
}

/** Updates one or more corner node radii/styles immutably. */
export function updateCornerRadiusList(
	prev: readonly VectorCornerRadius[] | undefined,
	nodeIds: readonly string[],
	nextRadius: number,
	nextStyle?: VectorCornerStyle
): VectorCornerRadius[] {
	const map = new Map<string, VectorCornerRadius>()
	for (const cr of prev ?? []) map.set(cr.nodeId, { ...cr })
	const clampedR = Math.max(0, Math.round(nextRadius * 10) / 10)
	for (const nid of nodeIds) {
		const existing = map.get(nid)
		const style = nextStyle ?? existing?.style ?? 'round'
		if (clampedR <= 0.05 && style === 'round') {
			map.delete(nid)
		} else {
			map.set(nid, { nodeId: nid, radius: clampedR, style })
		}
	}
	return Array.from(map.values())
}

/**
 * Generates the rendered `VectorPathSpec` from an un-filleted `basePath` + `cornerRadii` list.
 * Supports `'round'` (convex circular arc), `'inverted-round'` (concave scoop), and `'chamfer'`
 * (straight bevel) while strictly clamping shared-edge setbacks so segments NEVER overlap.
 */
export function applyCornerRadiiToPath(
	basePath: VectorPathSpec,
	cornerRadii: readonly VectorCornerRadius[] | undefined
): VectorPathSpec {
	if (!cornerRadii || cornerRadii.length === 0) return structuredClone(basePath)
	const activeMap = new Map<string, VectorCornerRadius>()
	for (const cr of cornerRadii) {
		if (cr.radius > 0.1) activeMap.set(cr.nodeId, cr)
	}
	if (activeMap.size === 0) return structuredClone(basePath)

	const nextSubs: VectorSubPath[] = basePath.subPaths.map((sub) => {
		const eligible = analyzeEligibleCorners(sub)
		if (eligible.size === 0) return structuredClone(sub)

		const n = sub.nodes.length
		// 1. Compute desired setback per vertex
		const setbacks = new Float64Array(n)
		const styles = new Map<number, VectorCornerStyle>()
		for (const [idx, geom] of eligible.entries()) {
			const cr = activeMap.get(geom.nodeId)
			if (!cr || cr.radius <= 0.1) continue
			const r = Math.min(cr.radius, geom.maxRadius)
			setbacks[idx] = r * geom.setbackFactor
			styles.set(idx, cr.style)
		}

		// 2. Clamp pairwise edge setbacks so setback[a] + setback[b] <= edgeLen * 0.98
		const segCount = sub.closed ? n : n - 1
		for (let i = 0; i < segCount; i++) {
			const j = (i + 1) % n
			const sa = setbacks[i]!
			const sb = setbacks[j]!
			if (sa <= 0 && sb <= 0) continue
			const a = sub.nodes[i]!
			const b = sub.nodes[j]!
			const edgeLen = Math.hypot(b.x - a.x, b.y - a.y)
			const maxSum = edgeLen * 0.98
			if (sa + sb > maxSum && sa + sb > 1e-6) {
				const scale = maxSum / (sa + sb)
				setbacks[i] = sa * scale
				setbacks[j] = sb * scale
			}
		}

		// 3. Emit exact Bézier corner fillets
		const outNodes: VectorAnchorNode[] = []
		for (let i = 0; i < n; i++) {
			const node = sub.nodes[i]!
			const sb = setbacks[i]!
			const geom = eligible.get(i)
			if (!geom || sb <= 0.15) {
				outNodes.push({ ...node })
				continue
			}

			const style = styles.get(i) ?? 'round'
			const pInX = node.x + geom.uxPrev * sb
			const pInY = node.y + geom.uyPrev * sb
			const pOutX = node.x + geom.uxNext * sb
			const pOutY = node.y + geom.uyNext * sb

			if (style === 'chamfer') {
				outNodes.push({
					id: `${node.id}_c0`,
					x: pInX,
					y: pInY,
					inX: 0,
					inY: 0,
					outX: 0,
					outY: 0,
					kind: 'corner'
				})
				outNodes.push({
					id: `${node.id}_c1`,
					x: pOutX,
					y: pOutY,
					inX: 0,
					inY: 0,
					outX: 0,
					outY: 0,
					kind: 'corner'
				})
				continue
			}

			if (style === 'round') {
				// Exact circular arc sweep = pi - 2 * halfAngle; handle length = (4/3) * tan(sweep / 4) * R
				const effR = sb / geom.setbackFactor
				const sweep = Math.PI - 2 * geom.halfAngle
				const h = (4 / 3) * Math.tan(sweep * 0.25) * effR
				// Tangent at pIn points toward corner (-uxPrev, -uyPrev); tangent at pOut points toward corner (-uxNext, -uyNext)
				outNodes.push({
					id: `${node.id}_r0`,
					x: pInX,
					y: pInY,
					inX: 0,
					inY: 0,
					outX: -geom.uxPrev * h,
					outY: -geom.uyPrev * h,
					kind: 'corner'
				})
				outNodes.push({
					id: `${node.id}_r1`,
					x: pOutX,
					y: pOutY,
					inX: -geom.uxNext * h,
					inY: -geom.uyNext * h,
					outX: 0,
					outY: 0,
					kind: 'corner'
				})
				continue
			}

			// style === 'inverted-round': concave circular arc centered at the original corner vertex (radius = sb)
			const sweep = 2 * geom.halfAngle
			const h = (4 / 3) * Math.tan(sweep * 0.25) * sb
			// Tangent perpendicular to radial vector (uxPrev, uyPrev) pointing toward interior bisector
			const dotP = geom.uxPrev * geom.bisectorX + geom.uyPrev * geom.bisectorY
			let tInX = geom.bisectorX - dotP * geom.uxPrev
			let tInY = geom.bisectorY - dotP * geom.uyPrev
			const tInLen = Math.hypot(tInX, tInY) || 1
			tInX = (tInX / tInLen) * h
			tInY = (tInY / tInLen) * h

			const dotN = geom.uxNext * geom.bisectorX + geom.uyNext * geom.bisectorY
			let tOutX = geom.bisectorX - dotN * geom.uxNext
			let tOutY = geom.bisectorY - dotN * geom.uyNext
			const tOutLen = Math.hypot(tOutX, tOutY) || 1
			tOutX = (tOutX / tOutLen) * h
			tOutY = (tOutY / tOutLen) * h

			outNodes.push({
				id: `${node.id}_i0`,
				x: pInX,
				y: pInY,
				inX: 0,
				inY: 0,
				outX: tInX,
				outY: tInY,
				kind: 'corner'
			})
			outNodes.push({
				id: `${node.id}_i1`,
				x: pOutX,
				y: pOutY,
				inX: tOutX,
				inY: tOutY,
				outX: 0,
				outY: 0,
				kind: 'corner'
			})
		}

		return {
			id: sub.id || makeId('sub'),
			closed: sub.closed,
			nodes: outNodes
		}
	})

	return {
		...basePath,
		subPaths: nextSubs
	}
}
