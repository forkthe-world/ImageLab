// Illustrator-Class Precision Vector Path Toolkit
// -----------------------------------------------
// Description: Freehand Vector Pencil (Schneider cubic fit + auto-close), Localized Smooth Tool,
// Path Eraser, Scissors click-to-split, Average (Alt+Ctrl+J), Add Anchor Points, Split Into Grid,
// Clean Up stray paths, and Smart Vector Snapping (Anchor / Midpoint / Intersect / H-V Guides).

import { makeId } from '../id'
import type { StudioDocument, VectorAnchorNode, VectorPathSpec, VectorSubPath } from '../types'
import {
	breakPathAtNodes,
	createCornerNode,
	evaluateCubicSegment,
	hitTestVectorPath,
	insertAnchorOnSubPath,
	isCurvedSegment,
	subdivideVectorPath
} from '../vectorPath'
import {
	fitCubicSubPathToPolyline,
	primitiveNodeToPathSpec,
	type RectBounds,
	type Vec2
} from './bezierMath'
import { resolveLayerVectorScene } from './legacyAdapter'
import { applyMatrixToPoint, IDENTITY_MATRIX, multiplyMatrix } from './matrix2d'
import { sceneToArtboardMatrix } from './vectorSelection'
import type { Matrix2D, VectorAppearance, VectorNode, VectorPathNode } from './vectorTypes'

/** Resamples a raw freehand polyline to remove sub-pixel pointer jitter while keeping sharp corners. */
function dedupePolyline(pts: readonly Vec2[], minStepPx = 2.0): Vec2[] {
	if (pts.length === 0) return []
	const out: Vec2[] = [pts[0]!]
	for (let i = 1; i < pts.length; i++) {
		const prev = out[out.length - 1]!
		const cur = pts[i]!
		if (Math.hypot(cur.x - prev.x, cur.y - prev.y) >= minStepPx || i === pts.length - 1) {
			out.push(cur)
		}
	}
	return out
}

/**
 * **Freehand Vector Pencil (`P -> Pencil`):** Fits a smooth minimal cubic Bézier `VectorPathSpec`
 * to a raw pointer stroke using Schneider iterative fitting. Automatically closes into a smooth
 * closed loop when the stroke ends within `closeDistPx` of its starting point!
 */
export function fitPencilStrokeToPath(
	rawPts: readonly Vec2[],
	fidelityPx = 2.5,
	closeDistPx = 14
): VectorPathSpec | null {
	const cleaned = dedupePolyline(rawPts, Math.max(1.2, fidelityPx * 0.45))
	if (cleaned.length < 2) return null

	const first = cleaned[0]!
	const last = cleaned[cleaned.length - 1]!
	let totalLen = 0
	for (let i = 1; i < cleaned.length; i++) {
		totalLen += Math.hypot(cleaned[i]!.x - cleaned[i - 1]!.x, cleaned[i]!.y - cleaned[i - 1]!.y)
	}
	if (totalLen < 2) return null

	const shouldClose =
		cleaned.length >= 4 &&
		totalLen > closeDistPx * 2.4 &&
		Math.hypot(last.x - first.x, last.y - first.y) <= closeDistPx

	const fitPts = shouldClose ? cleaned.slice(0, -1) : cleaned
	const subPath = fitCubicSubPathToPolyline(fitPts, shouldClose, Math.max(0.5, fidelityPx))
	if (subPath.nodes.length < 2) return null

	return {
		subPaths: [subPath],
		strokeLinecap: 'round',
		strokeLinejoin: 'round'
	}
}

function minDistToPolyline(px: number, py: number, poly: readonly Vec2[]): number {
	if (poly.length === 0) return Infinity
	if (poly.length === 1) return Math.hypot(px - poly[0]!.x, py - poly[0]!.y)
	let best = Infinity
	for (let i = 0; i + 1 < poly.length; i++) {
		const a = poly[i]!
		const b = poly[i + 1]!
		const dx = b.x - a.x
		const dy = b.y - a.y
		const lenSq = dx * dx + dy * dy
		const t =
			lenSq > 1e-6 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / lenSq)) : 0
		const d = Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t))
		if (d < best) best = d
	}
	return best
}

/**
 * **Smooth Tool (`P -> Smooth`):** Locally smooths and reduces jittery anchors ONLY along the
 * segments touched by the user's stroke while leaving all untouched portions of the path intact.
 */
export function smoothPathAlongStroke(
	spec: VectorPathSpec,
	strokePts: readonly Vec2[],
	brushRadius = 22,
	strength = 0.55
): { spec: VectorPathSpec; changed: boolean } {
	if (strokePts.length === 0) return { spec, changed: false }
	let changed = false
	const r = Math.max(4, brushRadius)
	const s = Math.max(0.1, Math.min(1, strength))

	const nextSubs: VectorSubPath[] = spec.subPaths.map((sub) => {
		const n = sub.nodes.length
		if (n < 3) return sub
		const touched = sub.nodes.map((node) => minDistToPolyline(node.x, node.y, strokePts) <= r)
		if (!touched.some(Boolean)) return sub
		changed = true

		// 1. Laplacian relaxation on touched interior anchors (or all touched anchors on closed paths)
		let relaxed: VectorAnchorNode[] = sub.nodes.map((node, i) => {
			if (!touched[i]) return { ...node }
			if (!sub.closed && (i === 0 || i === n - 1)) return { ...node }
			const prev = sub.nodes[(i - 1 + n) % n]!
			const next = sub.nodes[(i + 1) % n]!
			const mx = (prev.x + next.x) * 0.5
			const my = (prev.y + next.y) * 0.5
			const nx = node.x + (mx - node.x) * s * 0.55
			const ny = node.y + (my - node.y) * s * 0.55
			// Catmull-Rom smooth tangent aligned to neighbors
			const tx = (next.x - prev.x) * 0.22
			const ty = (next.y - prev.y) * 0.22
			return {
				...node,
				x: nx,
				y: ny,
				inX: node.inX * (1 - s) - tx * s,
				inY: node.inY * (1 - s) - ty * s,
				outX: node.outX * (1 - s) + tx * s,
				outY: node.outY * (1 - s) + ty * s,
				kind: 'smooth'
			}
		})

		// 2. Prune redundant micro-jitter nodes inside the touched region while keeping path shape
		const minKeep = sub.closed ? 3 : 2
		const kept: VectorAnchorNode[] = []
		for (let i = 0; i < relaxed.length; i++) {
			const node = relaxed[i]!
			const wasTouched = touched[i]
			const isEndpoint = !sub.closed && (i === 0 || i === relaxed.length - 1)
			if (wasTouched && !isEndpoint && kept.length + (relaxed.length - i - 1) >= minKeep) {
				const prev =
					kept.length > 0
						? kept[kept.length - 1]!
						: relaxed[(i - 1 + relaxed.length) % relaxed.length]!
				const next = relaxed[(i + 1) % relaxed.length]!
				const mid = evaluateCubicSegment(prev, next, 0.5)
				if (Math.hypot(node.x - mid.x, node.y - mid.y) <= 2.2 * (0.5 + s)) {
					continue
				}
			}
			kept.push(node)
		}
		relaxed = kept.length >= minKeep ? kept : relaxed

		return { ...sub, nodes: relaxed }
	})

	return { spec: { ...spec, subPaths: nextSubs }, changed }
}

/**
 * **Path Eraser (`P -> Path Eraser`):** Erases any portion of vector path segments swept by
 * `strokePts` within `brushRadius`, cleanly opening closed paths and returning surviving smooth subpaths.
 */
export function erasePathAlongStroke(
	spec: VectorPathSpec,
	strokePts: readonly Vec2[],
	brushRadius = 14
): { spec: VectorPathSpec; changed: boolean } {
	if (strokePts.length === 0) return { spec, changed: false }
	const r = Math.max(3, brushRadius)
	let changed = false
	const outSubs: VectorSubPath[] = []

	for (const sub of spec.subPaths) {
		const n = sub.nodes.length
		if (n < 2) {
			outSubs.push(sub)
			continue
		}
		// Sample path densely into points with hit flags
		const samples: Array<{ x: number; y: number; erased: boolean }> = []
		const segCount = sub.closed ? n : n - 1
		let anyErased = false
		for (let i = 0; i < segCount; i++) {
			const a = sub.nodes[i]!
			const b = sub.nodes[(i + 1) % n]!
			const chord = Math.hypot(b.x - a.x, b.y - a.y)
			const steps = Math.max(isCurvedSegment(a, b) ? 14 : 4, Math.min(48, Math.ceil(chord / 3)))
			const startS = i === 0 ? 0 : 1
			for (let s = startS; s <= steps; s++) {
				const pt =
					s === 0
						? { x: a.x, y: a.y }
						: s === steps
							? { x: b.x, y: b.y }
							: evaluateCubicSegment(a, b, s / steps)
				const erased = minDistToPolyline(pt.x, pt.y, strokePts) <= r
				if (erased) anyErased = true
				samples.push({ x: pt.x, y: pt.y, erased })
			}
		}

		if (!anyErased) {
			outSubs.push(sub)
			continue
		}
		changed = true

		// Extract contiguous surviving runs (wrapping closed path runs across index 0 cleanly!)
		const runs: Vec2[][] = []
		let curRun: Vec2[] = []
		for (const smp of samples) {
			if (!smp.erased) {
				curRun.push({ x: smp.x, y: smp.y })
			} else if (curRun.length > 0) {
				runs.push(curRun)
				curRun = []
			}
		}
		if (curRun.length > 0) runs.push(curRun)

		if (
			sub.closed &&
			runs.length >= 2 &&
			!samples[0]!.erased &&
			!samples[samples.length - 1]!.erased
		) {
			const tail = runs.pop()!
			runs[0] = [...tail, ...runs[0]!]
		}

		for (const run of runs) {
			if (run.length < 2) continue
			let len = 0
			for (let i = 1; i < run.length; i++) {
				len += Math.hypot(run[i]!.x - run[i - 1]!.x, run[i]!.y - run[i - 1]!.y)
			}
			if (len < 3) continue
			const fitted = fitCubicSubPathToPolyline(dedupePolyline(run, 1.5), false, 1.4)
			if (fitted.nodes.length >= 2) outSubs.push(fitted)
		}
	}

	return { spec: { ...spec, subPaths: outSubs }, changed }
}

/**
 * **Scissors Tool (`P -> Scissors`):** Click any anchor or segment on a path to split it cleanly:
 * - Click 1 on a closed loop opens it at that exact point (`closed = false`).
 * - Click 2 on an open path cuts it into 2 independent open arcs.
 */
export function splitPathWithScissors(
	spec: VectorPathSpec,
	lx: number,
	ly: number,
	tolPx = 10
): { spec: VectorPathSpec; split: boolean; splitNodeId: string | null } {
	const hit = hitTestVectorPath(spec, lx, ly, tolPx, new Set())
	if (!hit) return { spec, split: false, splitNodeId: null }

	if (hit.kind === 'anchor') {
		const sub = spec.subPaths.find((sp) => sp.id === hit.subPathId)
		if (!sub) return { spec, split: false, splitNodeId: null }
		// Splitting an open endpoint is a no-op
		if (!sub.closed && (hit.isFirstOfOpen || hit.isLastOfOpen)) {
			return { spec, split: false, splitNodeId: null }
		}
		const broken = breakPathAtNodes(spec, [hit.nodeId])
		return { spec: broken, split: true, splitNodeId: hit.nodeId }
	}

	if (hit.kind === 'segment') {
		let insertedId = ''
		const withInserted: VectorPathSpec = {
			...spec,
			subPaths: spec.subPaths.map((sp) => {
				if (sp.id !== hit.subPathId) return sp
				const res = insertAnchorOnSubPath(sp, hit.segIndex, hit.t)
				insertedId = res.insertedNodeId
				return res.subPath
			})
		}
		if (!insertedId) return { spec, split: false, splitNodeId: null }
		const broken = breakPathAtNodes(withInserted, [insertedId])
		return { spec: broken, split: true, splitNodeId: insertedId }
	}

	return { spec, split: false, splitNodeId: null }
}

/**
 * **Average Anchors (`Alt+Ctrl+J`):** Averages the X, Y, or Both coordinates of 2+ selected anchor
 * points (moving them onto their shared centroid while keeping their relative Bézier handles).
 */
export function averageSelectedNodes(
	spec: VectorPathSpec,
	selectedNodeIds: readonly string[],
	axis: 'x' | 'y' | 'both' = 'both'
): { spec: VectorPathSpec; count: number } {
	if (selectedNodeIds.length < 2) return { spec, count: 0 }
	const selSet = new Set(selectedNodeIds)
	let sumX = 0
	let sumY = 0
	let count = 0

	for (const sub of spec.subPaths) {
		for (const node of sub.nodes) {
			if (!selSet.has(node.id)) continue
			sumX += node.x
			sumY += node.y
			count++
		}
	}
	if (count < 2) return { spec, count: 0 }

	const avgX = Math.round((sumX / count) * 100) / 100
	const avgY = Math.round((sumY / count) * 100) / 100

	return {
		count,
		spec: {
			...spec,
			subPaths: spec.subPaths.map((sub) => ({
				...sub,
				nodes: sub.nodes.map((node) => {
					if (!selSet.has(node.id)) return node
					return {
						...node,
						x: axis === 'y' ? node.x : avgX,
						y: axis === 'x' ? node.y : avgY
					}
				})
			}))
		}
	}
}

/** **Add Anchor Points:** Inserts exact de Casteljau midpoint anchors on selected segments (or every segment). */
export function addMidpointAnchorsToPath(
	spec: VectorPathSpec,
	selectedNodeIds: readonly string[] = []
): VectorPathSpec {
	return subdivideVectorPath(spec, selectedNodeIds)
}

/**
 * **Split Into Grid:** Subdivides a rectangular bounding box into `rows × cols` crisp artboard-space
 * `VectorPathNode` rectangles separated by `gutterPx`.
 */
export function splitBoundsIntoGridNodes(
	bounds: RectBounds,
	rows: number,
	cols: number,
	gutterPx: number,
	appearance: VectorAppearance
): VectorPathNode[] {
	const r = Math.max(1, Math.min(24, Math.round(rows)))
	const c = Math.max(1, Math.min(24, Math.round(cols)))
	const g = Math.max(0, gutterPx)
	const totalW = Math.max(4, bounds.maxX - bounds.minX)
	const totalH = Math.max(4, bounds.maxY - bounds.minY)
	const cellW = Math.max(2, (totalW - g * (c - 1)) / c)
	const cellH = Math.max(2, (totalH - g * (r - 1)) / r)

	const nodes: VectorPathNode[] = []
	for (let row = 0; row < r; row++) {
		for (let col = 0; col < c; col++) {
			const x0 = bounds.minX + col * (cellW + g)
			const y0 = bounds.minY + row * (cellH + g)
			const x1 = x0 + cellW
			const y1 = y0 + cellH
			nodes.push({
				type: 'path',
				id: makeId('vgrid'),
				name: `Cell ${row + 1}×${col + 1}`,
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				transform: IDENTITY_MATRIX,
				path: {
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
				},
				appearance: structuredClone(appearance)
			})
		}
	}
	return nodes
}

/**
 * **Clean Up:** Removes stray 0- or 1-node subpaths and collapses coincident zero-length duplicate
 * anchors (`dist < 0.05px` with zero handles).
 */
export function cleanupVectorPath(spec: VectorPathSpec): {
	spec: VectorPathSpec
	removedStraySubPaths: number
	removedDuplicateNodes: number
} {
	let removedStraySubPaths = 0
	let removedDuplicateNodes = 0
	const nextSubs: VectorSubPath[] = []

	for (const sub of spec.subPaths) {
		if (sub.nodes.length < 2) {
			removedStraySubPaths++
			continue
		}
		const cleanNodes: VectorAnchorNode[] = []
		for (const node of sub.nodes) {
			const prev = cleanNodes[cleanNodes.length - 1]
			if (
				prev &&
				Math.hypot(node.x - prev.x, node.y - prev.y) < 0.05 &&
				!isCurvedSegment(prev, node)
			) {
				removedDuplicateNodes++
				continue
			}
			cleanNodes.push(node)
		}
		if (sub.closed && cleanNodes.length > 2) {
			const first = cleanNodes[0]!
			const last = cleanNodes[cleanNodes.length - 1]!
			if (Math.hypot(first.x - last.x, first.y - last.y) < 0.05 && !isCurvedSegment(last, first)) {
				cleanNodes.pop()
				removedDuplicateNodes++
			}
		}
		if (cleanNodes.length < 2 || (sub.closed && cleanNodes.length < 3)) {
			removedStraySubPaths++
			continue
		}
		nextSubs.push({ ...sub, nodes: cleanNodes })
	}

	return {
		spec: { ...spec, subPaths: nextSubs },
		removedStraySubPaths,
		removedDuplicateNodes
	}
}

// ---------------------------------------------------------------------------
// Smart Vector Snapping (Anchor / Intersect / Midpoint / H-V Alignment Guides)
// ---------------------------------------------------------------------------

export type VectorSnapKind = 'anchor' | 'intersect' | 'midpoint' | 'align'

export interface VectorSnapGuide {
	x1: number
	y1: number
	x2: number
	y2: number
}

export interface VectorSnapResult {
	x: number
	y: number
	kind: VectorSnapKind
	label: string
	guides: VectorSnapGuide[]
}

interface WorldSeg {
	ax: number
	ay: number
	bx: number
	by: number
	layerId: string
}

function collectSnapFeaturesFromNode(
	node: VectorNode,
	parentMat: Matrix2D,
	layerId: string,
	excludeNodeIds: ReadonlySet<string>,
	anchors: Vec2[],
	midpoints: Vec2[],
	segs: WorldSeg[]
): void {
	if (!node.visible) return
	const m = multiplyMatrix(parentMat, node.transform)
	if (node.type === 'group') {
		for (const ch of node.children) {
			collectSnapFeaturesFromNode(ch, m, layerId, excludeNodeIds, anchors, midpoints, segs)
		}
		return
	}
	if (node.type === 'text') return
	const spec = node.type === 'path' ? node.path : primitiveNodeToPathSpec(node)
	for (const sp of spec.subPaths) {
		const n = sp.nodes.length
		if (n === 0) continue
		for (let i = 0; i < n; i++) {
			const nd = sp.nodes[i]!
			if (excludeNodeIds.has(nd.id)) continue
			anchors.push(applyMatrixToPoint(m, nd.x, nd.y))
		}
		if (n >= 2) {
			const segCount = sp.closed ? n : n - 1
			for (let i = 0; i < segCount; i++) {
				const a = sp.nodes[i]!
				const b = sp.nodes[(i + 1) % n]!
				if (excludeNodeIds.has(a.id) || excludeNodeIds.has(b.id)) continue
				const midLocal = isCurvedSegment(a, b)
					? evaluateCubicSegment(a, b, 0.5)
					: { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 }
				midpoints.push(applyMatrixToPoint(m, midLocal.x, midLocal.y))
				const wa = applyMatrixToPoint(m, a.x, a.y)
				const wb = applyMatrixToPoint(m, b.x, b.y)
				segs.push({ ax: wa.x, ay: wa.y, bx: wb.x, by: wb.y, layerId })
			}
		}
	}
}

function segmentIntersect(s1: WorldSeg, s2: WorldSeg): Vec2 | null {
	const rX = s1.bx - s1.ax
	const rY = s1.by - s1.ay
	const sX = s2.bx - s2.ax
	const sY = s2.by - s2.ay
	const denom = rX * sY - rY * sX
	if (Math.abs(denom) < 1e-6) return null
	const qpx = s2.ax - s1.ax
	const qpy = s2.ay - s1.ay
	const t = (qpx * sY - qpy * sX) / denom
	const u = (qpx * rY - qpy * rX) / denom
	if (t > 0.02 && t < 0.98 && u > 0.02 && u < 0.98) {
		return { x: s1.ax + rX * t, y: s1.ay + rY * t }
	}
	return null
}

/**
 * **Smart Vector Snapping:** Snaps an artboard-space point `(artX, artY)` to nearby vector anchor
 * points, path intersections, segment midpoints, or H/V anchor alignments within `toleranceArtPx`.
 */
export function snapVectorArtPoint(
	doc: StudioDocument,
	artX: number,
	artY: number,
	opts?: {
		excludeNodeIds?: ReadonlySet<string>
		toleranceArtPx?: number
	}
): VectorSnapResult | null {
	const tol = Math.max(2, opts?.toleranceArtPx ?? 8)
	const exclude = opts?.excludeNodeIds ?? new Set<string>()

	const anchors: Vec2[] = []
	const midpoints: Vec2[] = []
	const segs: WorldSeg[] = []

	for (const layer of doc.layers) {
		if (!layer.visible) continue
		const scene = resolveLayerVectorScene(layer, doc.brandKit)
		if (!scene) continue
		const sceneToArt = sceneToArtboardMatrix(layer, scene)
		collectSnapFeaturesFromNode(scene.root, sceneToArt, layer.id, exclude, anchors, midpoints, segs)
	}

	// 1. Exact Anchor snap (highest priority)
	let bestAnchor: Vec2 | null = null
	let bestAnchorDist = tol
	for (const a of anchors) {
		const d = Math.hypot(a.x - artX, a.y - artY)
		if (d <= bestAnchorDist) {
			bestAnchorDist = d
			bestAnchor = a
		}
	}
	if (bestAnchor) {
		return {
			x: bestAnchor.x,
			y: bestAnchor.y,
			kind: 'anchor',
			label: 'Anchor',
			guides: []
		}
	}

	// 2. Path Intersection snap (only check segments whose bbox comes near cursor -> fast O(k²))
	const nearSegs = segs.filter((s) => {
		const pad = tol * 2.5
		return (
			artX >= Math.min(s.ax, s.bx) - pad &&
			artX <= Math.max(s.ax, s.bx) + pad &&
			artY >= Math.min(s.ay, s.by) - pad &&
			artY <= Math.max(s.ay, s.by) + pad
		)
	})
	let bestIx: Vec2 | null = null
	let bestIxDist = tol
	const limit = Math.min(nearSegs.length, 48)
	for (let i = 0; i < limit; i++) {
		for (let j = i + 1; j < limit; j++) {
			const ix = segmentIntersect(nearSegs[i]!, nearSegs[j]!)
			if (!ix) continue
			const d = Math.hypot(ix.x - artX, ix.y - artY)
			if (d <= bestIxDist) {
				bestIxDist = d
				bestIx = ix
			}
		}
	}
	if (bestIx) {
		return {
			x: bestIx.x,
			y: bestIx.y,
			kind: 'intersect',
			label: 'Intersect',
			guides: []
		}
	}

	// 3. Segment Midpoint snap
	let bestMid: Vec2 | null = null
	let bestMidDist = tol
	for (const m of midpoints) {
		const d = Math.hypot(m.x - artX, m.y - artY)
		if (d <= bestMidDist) {
			bestMidDist = d
			bestMid = m
		}
	}
	if (bestMid) {
		return {
			x: bestMid.x,
			y: bestMid.y,
			kind: 'midpoint',
			label: 'Midpoint',
			guides: []
		}
	}

	// 4. Smart H/V alignment guides against other anchors
	let snapX: { x: number; refY: number; dist: number } | null = null
	let snapY: { y: number; refX: number; dist: number } | null = null
	for (const a of anchors) {
		const dx = Math.abs(a.x - artX)
		if (dx <= tol * 0.75 && (!snapX || dx < snapX.dist)) {
			snapX = { x: a.x, refY: a.y, dist: dx }
		}
		const dy = Math.abs(a.y - artY)
		if (dy <= tol * 0.75 && (!snapY || dy < snapY.dist)) {
			snapY = { y: a.y, refX: a.x, dist: dy }
		}
	}
	if (snapX || snapY) {
		const fx = snapX ? snapX.x : artX
		const fy = snapY ? snapY.y : artY
		const guides: VectorSnapGuide[] = []
		if (snapX) guides.push({ x1: snapX.x, y1: snapX.refY, x2: fx, y2: fy })
		if (snapY) guides.push({ x1: snapY.refX, y1: snapY.y, x2: fx, y2: fy })
		return {
			x: fx,
			y: fy,
			kind: 'align',
			label: snapX && snapY ? 'Align X/Y' : snapX ? 'Align X' : 'Align Y',
			guides
		}
	}

	return null
}
