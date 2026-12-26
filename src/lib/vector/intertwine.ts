// Non-Destructive Intertwine Engine (Over / Under Weaving)
// --------------------------------------------------------
// Description: Computes overlapping crossing zones across children of a VectorGroupNode using
// the planar arrangement kernel (including expanded strokes so hollow rings/ribbons weave
// seamlessly), applies 1-click Auto-Alternating Basket-Weave, supports click/lasso crossing flips,
// and emits non-destructive clip-patch instructions for both VectorRenderer and inline SVG export.

import { makeId } from '../id'
import type { VectorPathSpec } from '../types'
import {
	extractPathSpecWorldRings,
	pointInRingsEvenOdd,
	ringsToFittedVectorPath,
	type PolyRing,
	type Pt2
} from '../vectorBoolean'
import { createCornerNode } from '../vectorPath'
import { computeVectorNodeBounds, primitiveNodeToPathSpec, type Vec2 } from './bezierMath'
import { IDENTITY_MATRIX, multiplyMatrix } from './matrix2d'
import {
	buildPlanarArrangement,
	type ArrangementCell,
	type ArrangementInputShape
} from './planarArrangement'
import { expandStrokeToPath } from './strokeExpander'
import type {
	Matrix2D,
	VectorGroupNode,
	VectorIntertwineSpec,
	VectorIntertwineZone,
	VectorNode
} from './vectorTypes'

export interface IntertwineCrossing {
	id: string
	/** All elementary planar cells clustered into this crossing region. */
	cells: ArrangementCell[]
	/** Exact polygon rings of the crossing (used for clipping & hover preview). */
	rings: PolyRing[]
	/** Closed VectorPathSpec ready for Canvas clip() or SVG <clipPath>. */
	clipSpec: VectorPathSpec
	centroid: Vec2
	area: number
	/** Participating direct child indices (bottom-to-top in group.children). */
	participantIndices: number[]
	/** Participating direct child node IDs (bottom-to-top base order). */
	participantIds: string[]
	/** Effective bottom-to-top draw order inside this crossing. */
	effectiveOrder: string[]
	/** Whether this crossing overrides the base Z-order. */
	isOverridden: boolean
}

export interface IntertwineRenderPatch {
	clipSpec: VectorPathSpec
	/** Child IDs to overdraw inside `clipSpec` in bottom-to-top order. */
	childIds: string[]
}

function ringsToPolygonPathSpec(rings: ReadonlyArray<PolyRing>, inflatePx = 0): VectorPathSpec {
	const subPaths = rings
		.filter((r) => r.length >= 3)
		.map((ring) => {
			let pts = ring
			if (inflatePx > 0.01) {
				// Slight outward expansion (~0.75px) prevents subpixel anti-aliasing seams around clip boundary
				let cx = 0
				let cy = 0
				for (const p of ring) {
					cx += p.x
					cy += p.y
				}
				cx /= ring.length
				cy /= ring.length
				pts = ring.map((p) => {
					const dx = p.x - cx
					const dy = p.y - cy
					const len = Math.hypot(dx, dy)
					if (len < 1e-4) return p
					return { x: p.x + (dx / len) * inflatePx, y: p.y + (dy / len) * inflatePx }
				})
			}
			return {
				id: makeId('iwsp'),
				closed: true,
				nodes: pts.map((p) => createCornerNode(p.x, p.y))
			}
		})
	return { subPaths, fillRule: 'evenodd' }
}

/** Collects visible filled + expanded-stroke silhouettes of a node in group-local coordinates. */
function extractNodeSilhouetteRings(
	node: VectorNode,
	parentMat: Matrix2D = IDENTITY_MATRIX
): PolyRing[] {
	if (!node.visible || node.opacity <= 0.001) return []
	const m = multiplyMatrix(parentMat, node.transform)
	if (node.type === 'group') {
		const out: PolyRing[] = []
		for (const ch of node.children) out.push(...extractNodeSilhouetteRings(ch, m))
		return out
	}
	if (node.type === 'text') return []

	const baseSpec = node.type === 'path' ? node.path : primitiveNodeToPathSpec(node)
	const rings: PolyRing[] = []

	const hasVisibleFill = node.appearance.fills.some(
		(f) => f.visible && f.opacity > 0.01 && f.paint.kind !== 'none'
	)
	if (hasVisibleFill) {
		rings.push(...extractPathSpecWorldRings(baseSpec, m))
	}

	for (const st of node.appearance.strokes) {
		if (!st.visible || st.width <= 0.25 || st.opacity <= 0.01 || st.paint.kind === 'none') continue
		const expanded = expandStrokeToPath(baseSpec, st)
		if (expanded.subPaths.length > 0) {
			rings.push(...extractPathSpecWorldRings(expanded, m))
		}
	}

	// Fallback if node had neither fill nor stroke (still allow weaving silhouette)
	if (rings.length === 0) {
		rings.push(...extractPathSpecWorldRings(baseSpec, m))
	}
	return rings
}

function cellsTouchOrNear(a: ArrangementCell, b: ArrangementCell, eps = 1.5): boolean {
	// Quick bbox check + vertex proximity check to cluster adjacent overlap sub-cells
	let aMinX = Infinity
	let aMinY = Infinity
	let aMaxX = -Infinity
	let aMaxY = -Infinity
	for (const p of a.outer) {
		if (p.x < aMinX) aMinX = p.x
		if (p.y < aMinY) aMinY = p.y
		if (p.x > aMaxX) aMaxX = p.x
		if (p.y > aMaxY) aMaxY = p.y
	}
	let bMinX = Infinity
	let bMinY = Infinity
	let bMaxX = -Infinity
	let bMaxY = -Infinity
	for (const p of b.outer) {
		if (p.x < bMinX) bMinX = p.x
		if (p.y < bMinY) bMinY = p.y
		if (p.x > bMaxX) bMaxX = p.x
		if (p.y > bMaxY) bMaxY = p.y
	}
	if (aMaxX + eps < bMinX || bMaxX + eps < aMinX || aMaxY + eps < bMinY || bMaxY + eps < aMinY) {
		return false
	}
	for (const pa of a.outer) {
		for (const pb of b.outer) {
			if (Math.hypot(pa.x - pb.x, pa.y - pb.y) <= eps) return true
		}
	}
	return false
}

function sameNumberArray(a: readonly number[], b: readonly number[]): boolean {
	if (a.length !== b.length) return false
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
	return true
}

function polygonAreaCentroid(ring: PolyRing): Vec2 | null {
	if (ring.length < 3) return null
	let area2 = 0
	let cx = 0
	let cy = 0
	for (let i = 0; i < ring.length; i++) {
		const a = ring[i]!
		const b = ring[(i + 1) % ring.length]!
		const cross = a.x * b.y - b.x * a.y
		area2 += cross
		cx += (a.x + b.x) * cross
		cy += (a.y + b.y) * cross
	}
	if (Math.abs(area2) < 1e-6) return null
	return { x: cx / (3 * area2), y: cy / (3 * area2) }
}

function computeCellVisualCenter(cell: ArrangementCell): Vec2 {
	const polyC = polygonAreaCentroid(cell.outer)
	if (polyC && pointInRingsEvenOdd([cell.outer, ...cell.holes], polyC.x, polyC.y)) {
		return polyC
	}
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const p of cell.outer) {
		if (p.x < minX) minX = p.x
		if (p.y < minY) minY = p.y
		if (p.x > maxX) maxX = p.x
		if (p.y > maxY) maxY = p.y
	}
	const mid = { x: (minX + maxX) * 0.5, y: (minY + maxY) * 0.5 }
	if (pointInRingsEvenOdd([cell.outer, ...cell.holes], mid.x, mid.y)) {
		return mid
	}
	return cell.interiorPt
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
	if (a.length !== b.length) return false
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
	return true
}

const crossingCache = new WeakMap<VectorGroupNode, IntertwineCrossing[]>()

/**
 * Computes all discrete overlapping crossing regions among direct children of `group`
 * and matches each crossing to any persisted `group.intertwine.zones` override.
 */
export function computeIntertwineCrossings(group: VectorGroupNode): IntertwineCrossing[] {
	const cached = crossingCache.get(group)
	if (cached) return cached

	if (group.children.length < 2) {
		crossingCache.set(group, [])
		return []
	}

	const inputs: ArrangementInputShape[] = []
	const childIdxToId: string[] = []
	for (const ch of group.children) {
		const rings = extractNodeSilhouetteRings(ch, IDENTITY_MATRIX)
		if (rings.length === 0) continue
		childIdxToId.push(ch.id)
		inputs.push({
			id: ch.id,
			rings,
			fillColor: '#c4681e',
			appearance: { fills: [], strokes: [] },
			strokeWidth: 0
		})
	}
	if (inputs.length < 2) {
		crossingCache.set(group, [])
		return []
	}

	const arrangement = buildPlanarArrangement(inputs)
	const overlapCells = arrangement.cells.filter((c) => c.coveredBy.length >= 2 && c.area > 1.5)
	if (overlapCells.length === 0) {
		crossingCache.set(group, [])
		return []
	}

	// Cluster adjacent overlap cells sharing identical participant sets into discrete crossings
	const visited = new Array<boolean>(overlapCells.length).fill(false)
	const clusters: ArrangementCell[][] = []
	for (let i = 0; i < overlapCells.length; i++) {
		if (visited[i]) continue
		visited[i] = true
		const seed = overlapCells[i]!
		const cluster: ArrangementCell[] = [seed]
		const queue = [seed]
		while (queue.length > 0) {
			const cur = queue.shift()!
			for (let j = 0; j < overlapCells.length; j++) {
				if (visited[j]) continue
				const cand = overlapCells[j]!
				if (sameNumberArray(cur.coveredBy, cand.coveredBy) && cellsTouchOrNear(cur, cand, 1.8)) {
					visited[j] = true
					cluster.push(cand)
					queue.push(cand)
				}
			}
		}
		clusters.push(cluster)
	}

	const zones = group.intertwine?.zones ?? []
	const crossings: IntertwineCrossing[] = clusters.map((cluster, idx) => {
		const participantIndices = [...cluster[0]!.coveredBy].sort((a, b) => a - b)
		const participantIds = participantIndices.map((ci) => childIdxToId[ci]!)
		const rings: PolyRing[] = []
		let totalArea = 0
		let wx = 0
		let wy = 0
		for (const cell of cluster) {
			rings.push(cell.outer, ...cell.holes)
			totalArea += cell.area
			const vc = computeCellVisualCenter(cell)
			wx += vc.x * cell.area
			wy += vc.y * cell.area
		}
		const weightedCenter: Vec2 =
			totalArea > 1e-4
				? { x: wx / totalArea, y: wy / totalArea }
				: computeCellVisualCenter(cluster[0]!)
		const centroid: Vec2 = cluster.some((cell) =>
			pointInRingsEvenOdd([cell.outer, ...cell.holes], weightedCenter.x, weightedCenter.y)
		)
			? weightedCenter
			: computeCellVisualCenter(
					cluster.reduce((best, cur) => (cur.area > best.area ? cur : best), cluster[0]!)
				)

		// Find matching zone override whose anchor falls inside this crossing (or closest within reach)
		let matchedZone: VectorIntertwineZone | undefined
		for (const z of zones) {
			if (
				cluster.some((cell) =>
					pointInRingsEvenOdd([cell.outer, ...cell.holes], z.anchorX, z.anchorY)
				)
			) {
				matchedZone = z
				break
			}
		}
		if (!matchedZone) {
			let bestDist = 28
			for (const z of zones) {
				const d = Math.hypot(z.anchorX - centroid.x, z.anchorY - centroid.y)
				if (d < bestDist) {
					bestDist = d
					matchedZone = z
				}
			}
		}

		// Filter override to still-valid participant IDs
		const validSet = new Set(participantIds)
		const filteredOverride = matchedZone
			? [
					...matchedZone.orderOverride.filter((id) => validSet.has(id)),
					...participantIds.filter((id) => !matchedZone!.orderOverride.includes(id))
				]
			: participantIds
		const isOverridden = !sameStringArray(filteredOverride, participantIds)

		// Fit clean polygon clip spec with subtle outward inflation to avoid AA seams
		const clipSpec = ringsToPolygonPathSpec(rings, 0.75)

		return {
			id: `iwc-${idx}`,
			cells: cluster,
			rings,
			clipSpec,
			centroid,
			area: totalArea,
			participantIndices,
			participantIds,
			effectiveOrder: filteredOverride,
			isOverridden
		}
	})

	// Sort crossings deterministically by angle around group center (clean auto-weave ordering!)
	const gb = computeVectorNodeBounds({ ...group, transform: IDENTITY_MATRIX })
	const gcx = gb ? (gb.minX + gb.maxX) * 0.5 : 0
	const gcy = gb ? (gb.minY + gb.maxY) * 0.5 : 0
	crossings.sort(
		(a, b) =>
			Math.atan2(a.centroid.y - gcy, a.centroid.x - gcx) -
			Math.atan2(b.centroid.y - gcy, b.centroid.x - gcx)
	)

	crossingCache.set(group, crossings)
	return crossings
}

/**
 * Generates an automatic **Alternating Basket-Weave** `VectorIntertwineSpec` for `group`:
 * visits crossings in angular order around the shared center and alternates over/under parity
 * so linked rings, Celtic knots, and overlapping typography weave immediately in 1 click!
 */
export function buildAutoWeaveIntertwine(group: VectorGroupNode): VectorIntertwineSpec {
	const cleanGroup: VectorGroupNode = { ...group, intertwine: undefined }
	const crossings = computeIntertwineCrossings(cleanGroup)
	const zones: VectorIntertwineZone[] = []

	// Track per-pair parity so every pair of overlapping objects alternates over/under cleanly
	const pairCount = new Map<string, number>()
	for (const c of crossings) {
		const key = c.participantIds.join('|')
		const seen = pairCount.get(key) ?? 0
		pairCount.set(key, seen + 1)
		// Flip odd crossings (1, 3, 5...) so crossing 0 stays base order and crossing 1 weaves under/over!
		if (seen % 2 === 1) {
			const flipped = [...c.participantIds].reverse()
			zones.push({
				id: makeId('iwz'),
				anchorX: Number(c.centroid.x.toFixed(2)),
				anchorY: Number(c.centroid.y.toFixed(2)),
				orderOverride: flipped
			})
		}
	}

	return { enabled: true, zones }
}

/** Hit-tests which crossing lies under or within `tolerancePx` of group-local `(lx, ly)`. */
export function hitTestIntertwineCrossing(
	group: VectorGroupNode,
	lx: number,
	ly: number,
	tolerancePx = 16
): IntertwineCrossing | null {
	const crossings = computeIntertwineCrossings(group)
	for (const c of crossings) {
		if (c.cells.some((cell) => pointInRingsEvenOdd([cell.outer, ...cell.holes], lx, ly))) {
			return c
		}
	}
	// Generous proximity fallback around centroid or crossing vertices so thin strokes flip reliably
	let best: IntertwineCrossing | null = null
	let bestDist = tolerancePx
	for (const c of crossings) {
		const dCenter = Math.hypot(lx - c.centroid.x, ly - c.centroid.y)
		if (dCenter < bestDist) {
			bestDist = dCenter
			best = c
		}
		for (const cell of c.cells) {
			for (const pt of cell.outer) {
				const d = Math.hypot(lx - pt.x, ly - pt.y)
				if (d < bestDist) {
					bestDist = d
					best = c
				}
			}
		}
	}
	return best
}

function cycleOrder(order: readonly string[], reverse: boolean): string[] {
	if (order.length <= 1) return [...order]
	if (order.length === 2) return [order[1]!, order[0]!]
	if (reverse) {
		return [order[order.length - 1]!, ...order.slice(0, -1)]
	}
	return [...order.slice(1), order[0]!]
}

/** Toggles/cycles which child passes on top at the crossing under group-local `(lx, ly)`. */
export function toggleIntertwineCrossingAtPoint(
	group: VectorGroupNode,
	lx: number,
	ly: number,
	reverse = false
): VectorIntertwineSpec | null {
	const hit = hitTestIntertwineCrossing(group, lx, ly)
	if (!hit) return null

	const nextOrder = cycleOrder(hit.effectiveOrder, reverse)
	const baseZones = group.intertwine?.zones ?? []
	// Remove any existing zone that maps to this crossing
	const kept = baseZones.filter(
		(z) =>
			!hit.cells.some((cell) =>
				pointInRingsEvenOdd([cell.outer, ...cell.holes], z.anchorX, z.anchorY)
			) && Math.hypot(z.anchorX - hit.centroid.x, z.anchorY - hit.centroid.y) >= 16
	)

	if (!sameStringArray(nextOrder, hit.participantIds)) {
		kept.push({
			id: makeId('iwz'),
			anchorX: Number(hit.centroid.x.toFixed(2)),
			anchorY: Number(hit.centroid.y.toFixed(2)),
			orderOverride: nextOrder
		})
	}
	return { enabled: true, zones: kept }
}

/** Flips every crossing whose centroid or interior falls inside a freehand lasso polygon. */
export function toggleIntertwineByLasso(
	group: VectorGroupNode,
	lassoPts: ReadonlyArray<Pt2>,
	reverse = false
): VectorIntertwineSpec | null {
	if (lassoPts.length < 3) return null
	const crossings = computeIntertwineCrossings(group)
	const hitCrossings = crossings.filter((c) =>
		pointInRingsEvenOdd([lassoPts as PolyRing], c.centroid.x, c.centroid.y)
	)
	if (hitCrossings.length === 0) return null

	let curSpec: VectorIntertwineSpec = group.intertwine
		? { enabled: true, zones: [...group.intertwine.zones] }
		: { enabled: true, zones: [] }
	let workingGroup: VectorGroupNode = { ...group, intertwine: curSpec }
	for (const hc of hitCrossings) {
		const updated = toggleIntertwineCrossingAtPoint(
			workingGroup,
			hc.centroid.x,
			hc.centroid.y,
			reverse
		)
		if (updated) {
			curSpec = updated
			workingGroup = { ...workingGroup, intertwine: curSpec }
		}
	}
	return curSpec
}

/**
 * Returns non-destructive clip+overdraw patches for every overridden crossing in `group`.
 * Both `vectorRenderer.ts` and `svgCodec.ts` execute this exact patch list after drawing
 * base children normally, guaranteeing 1:1 visual parity between live canvas and SVG export!
 */
export function buildIntertwineRenderPatches(group: VectorGroupNode): IntertwineRenderPatch[] {
	if (!group.intertwine?.enabled || group.intertwine.zones.length === 0) return []
	const crossings = computeIntertwineCrossings(group)
	const patches: IntertwineRenderPatch[] = []
	for (const c of crossings) {
		if (!c.isOverridden) continue
		patches.push({
			clipSpec: c.clipSpec,
			childIds: c.effectiveOrder
		})
	}
	return patches
}

export { ringsToFittedVectorPath }
