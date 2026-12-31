// Interactive 1/2/3-Point Perspective Grid & Exact 3×3 Homography Projection Engine (Phase 5B)
// --------------------------------------------------------------------------------------------
// Description: Pure-TS projective geometry engine solving exact 8-DOF planar homographies for
// Left, Right, and Floor perspective planes across 1-point, 2-point, and 3-point setups,
// adaptive cubic Bézier projection with 1/3-2/3 control refitting, inverse plane unprojection,
// grid snapping, and non-destructive Switch Plane / Release / Expand operations.

import { makeId } from '../id'
import type {
	PerspectiveGridMode,
	PerspectiveGridSpec,
	PerspectivePlaneId,
	VectorAnchorNode,
	VectorPathSpec,
	VectorSubPath
} from '../types'
import {
	computeVectorNodeBounds,
	evalCubic,
	primitiveNodeToPathSpec,
	type RectBounds,
	type Vec2
} from './bezierMath'
import { applyMatrixToPoint, IDENTITY_MATRIX, multiplyMatrix } from './matrix2d'
import type {
	Matrix2D,
	VectorGroupNode,
	VectorNode,
	VectorPathNode,
	VectorScene
} from './vectorTypes'

/** Row-major 3×3 projective homography matrix `[h00, h01, h02, h10, h11, h12, h20, h21, h22]`. */
export type Homography3x3 = readonly [
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number
]

export type PerspectiveActivePlane = Exclude<PerspectivePlaneId, 'none'>

export interface PerspectivePlaneQuad {
	/** Top-left corner `(u=0, v=0)` in artboard pixels. */
	tl: Vec2
	/** Top-right corner `(u=1, v=0)` in artboard pixels. */
	tr: Vec2
	/** Bottom-right corner `(u=1, v=1)` in artboard pixels. */
	br: Vec2
	/** Bottom-left corner `(u=0, v=1)` in artboard pixels. */
	bl: Vec2
}

/** Creates a balanced architectural default Perspective Grid sized to `(docW, docH)`. */
export function createDefaultPerspectiveGrid(
	docW: number,
	docH: number,
	mode: PerspectiveGridMode = '2-point'
): PerspectiveGridSpec {
	const w = Math.max(256, docW)
	const h = Math.max(256, docH)
	const horizonY = Math.round(h * 0.42)
	const groundY = Math.round(h * 0.8)
	const spineX = Math.round(w * 0.5)
	if (mode === '1-point') {
		return {
			mode,
			visible: true,
			snapEnabled: true,
			activePlane: 'left',
			horizonY,
			groundY,
			spineX: Math.round(w * 0.5),
			vpLeft: { x: Math.round(w * 0.5), y: horizonY },
			vpRight: { x: Math.round(w * 0.5), y: horizonY },
			vpVertical: { x: Math.round(w * 0.5), y: Math.round(h * 2.2) },
			planeWidthPx: Math.round(w * 0.34),
			planeHeightPx: Math.round(h * 0.44),
			floorDepthPx: Math.round(h * 0.28),
			gridCells: 8,
			opacity: 0.72
		}
	}
	if (mode === '3-point') {
		return {
			mode,
			visible: true,
			snapEnabled: true,
			activePlane: 'left',
			horizonY: Math.round(h * 0.3),
			groundY: Math.round(h * 0.78),
			spineX,
			vpLeft: { x: Math.round(-w * 0.12), y: Math.round(h * 0.3) },
			vpRight: { x: Math.round(w * 1.12), y: Math.round(h * 0.3) },
			vpVertical: { x: spineX, y: Math.round(h * 1.65) },
			planeWidthPx: Math.round(w * 0.34),
			planeHeightPx: Math.round(h * 0.44),
			floorDepthPx: Math.round(h * 0.28),
			gridCells: 8,
			opacity: 0.72
		}
	}
	// Classic 2-point architectural grid
	return {
		mode: '2-point',
		visible: true,
		snapEnabled: true,
		activePlane: 'left',
		horizonY,
		groundY,
		spineX,
		vpLeft: { x: Math.round(-w * 0.08), y: horizonY },
		vpRight: { x: Math.round(w * 1.08), y: horizonY },
		vpVertical: { x: spineX, y: Math.round(h * 2.4) },
		planeWidthPx: Math.round(w * 0.35),
		planeHeightPx: Math.round(h * 0.46),
		floorDepthPx: Math.round(h * 0.3),
		gridCells: 8,
		opacity: 0.72
	}
}

/** Line-line intersection helper `(a1->a2) ∩ (b1->b2)`. */
function intersectLines(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): Vec2 | null {
	const d1x = a2.x - a1.x
	const d1y = a2.y - a1.y
	const d2x = b2.x - b1.x
	const d2y = b2.y - b1.y
	const denom = d1x * d2y - d1y * d2x
	if (Math.abs(denom) < 1e-6) return null
	const t = ((b1.x - a1.x) * d2y - (b1.y - a1.y) * d2x) / denom
	return { x: a1.x + t * d1x, y: a1.y + t * d1y }
}

/** Moves a point `from` toward target `vp` by fraction `frac` of distance (clamped safely away from VP). */
function lerpToward(from: Vec2, vp: Vec2, frac: number): Vec2 {
	const f = Math.max(0.08, Math.min(0.86, frac))
	return { x: from.x + (vp.x - from.x) * f, y: from.y + (vp.y - from.y) * f }
}

/** Computes the exact 4 screen/artboard corners of the requested perspective plane (`left | right | floor`). */
export function getPerspectivePlaneQuad(
	grid: PerspectiveGridSpec,
	plane: PerspectiveActivePlane
): PerspectivePlaneQuad {
	const { mode, spineX, groundY, planeWidthPx, planeHeightPx } = grid
	const vpL = { x: grid.vpLeft.x, y: grid.horizonY }
	const vpR = { x: grid.vpRight.x, y: grid.horizonY }
	const vpV = grid.vpVertical

	if (mode === '1-point') {
		const vp = vpL
		const halfW = Math.max(80, planeWidthPx)
		const hPx = Math.max(80, planeHeightPx)
		const leftX = spineX - halfW
		const rightX = spineX + halfW
		const topY = groundY - hPx
		const depthFrac = Math.max(0.25, Math.min(0.72, grid.floorDepthPx / Math.max(120, hPx * 1.4)))

		const frontBL = { x: leftX, y: groundY }
		const frontBR = { x: rightX, y: groundY }
		const frontTL = { x: leftX, y: topY }
		const frontTR = { x: rightX, y: topY }
		const backBL = lerpToward(frontBL, vp, depthFrac)
		const backBR = lerpToward(frontBR, vp, depthFrac)
		const backTL = lerpToward(frontTL, vp, depthFrac)

		if (plane === 'left') {
			return { tl: frontTL, tr: backTL, br: backBL, bl: frontBL }
		}
		if (plane === 'right') {
			// Orthographic front wall in 1-point perspective (ideal for signage, logos & interiors)
			return { tl: frontTL, tr: frontTR, br: frontBR, bl: frontBL }
		}
		// Floor receding cleanly toward central VP
		return { tl: backBL, tr: backBR, br: frontBR, bl: frontBL }
	}

	// Shared 2-point & 3-point corner geometry anchored at the central spine
	const spineBottom: Vec2 = { x: spineX, y: groundY }
	const spineTop: Vec2 =
		mode === '3-point'
			? (() => {
					const dx = spineBottom.x - vpV.x
					const dy = spineBottom.y - vpV.y
					const len = Math.hypot(dx, dy) || 1
					// Step upward away from nadir (or toward zenith if vpV is above ground)
					const sign = vpV.y > groundY ? 1 : -1
					const step = Math.min(planeHeightPx, len * 0.65)
					return {
						x: spineBottom.x + (dx / len) * step * sign,
						y: spineBottom.y + (dy / len) * step * sign
					}
				})()
			: { x: spineX, y: groundY - planeHeightPx }

	const distL = Math.max(120, Math.abs(spineX - vpL.x))
	const distR = Math.max(120, Math.abs(vpR.x - spineX))
	const fracL = Math.max(0.22, Math.min(0.75, planeWidthPx / distL))
	const fracR = Math.max(0.22, Math.min(0.75, planeWidthPx / distR))

	const leftBottom = lerpToward(spineBottom, vpL, fracL)
	const rightBottom = lerpToward(spineBottom, vpR, fracR)

	const leftTop =
		mode === '3-point'
			? (intersectLines(spineTop, vpL, leftBottom, vpV) ?? lerpToward(spineTop, vpL, fracL))
			: {
					x: leftBottom.x,
					y:
						spineTop.y +
						(vpL.y - spineTop.y) * ((leftBottom.x - spineTop.x) / (vpL.x - spineTop.x || 1))
				}

	const rightTop =
		mode === '3-point'
			? (intersectLines(spineTop, vpR, rightBottom, vpV) ?? lerpToward(spineTop, vpR, fracR))
			: {
					x: rightBottom.x,
					y:
						spineTop.y +
						(vpR.y - spineTop.y) * ((rightBottom.x - spineTop.x) / (vpR.x - spineTop.x || 1))
				}

	if (plane === 'left') {
		// Left plane: left outer edge (u=0) -> central spine (u=1), top (v=0) -> ground (v=1)
		return { tl: leftTop, tr: spineTop, br: spineBottom, bl: leftBottom }
	}
	if (plane === 'right') {
		// Right plane: central spine (u=0) -> right outer edge (u=1), top (v=0) -> ground (v=1)
		return { tl: spineTop, tr: rightTop, br: rightBottom, bl: spineBottom }
	}
	// Floor plane: spanned by the 2 ground edges converging at their far back corner!
	const farCorner = intersectLines(leftBottom, vpR, rightBottom, vpL) ?? {
		x: spineX,
		y: (leftBottom.y + rightBottom.y) * 0.5 - Math.abs(groundY - grid.horizonY) * 0.45
	}
	return { tl: leftBottom, tr: farCorner, br: rightBottom, bl: spineBottom }
}

/** Solves an 8×8 linear system via Gaussian elimination with partial pivoting. */
function solveLinear8(A: number[][], b: number[]): number[] | null {
	const n = 8
	const M = A.map((row, i) => [...row, b[i]!])
	for (let col = 0; col < n; col++) {
		let pivot = col
		let maxAbs = Math.abs(M[col]![col]!)
		for (let r = col + 1; r < n; r++) {
			const v = Math.abs(M[r]![col]!)
			if (v > maxAbs) {
				maxAbs = v
				pivot = r
			}
		}
		if (maxAbs < 1e-12) return null
		if (pivot !== col) {
			const tmp = M[col]!
			M[col] = M[pivot]!
			M[pivot] = tmp
		}
		const diag = M[col]![col]!
		for (let c = col; c <= n; c++) M[col]![c]! /= diag
		for (let r = 0; r < n; r++) {
			if (r === col) continue
			const factor = M[r]![col]!
			if (Math.abs(factor) < 1e-15) continue
			for (let c = col; c <= n; c++) {
				M[r]![c]! -= factor * M[col]![c]!
			}
		}
	}
	return M.map((row) => row[n]!)
}

/** Computes exact 3×3 projective homography `H` mapping 4 source points `src` to 4 destination points `dst`. */
export function solveHomography3x3(
	src: readonly [Vec2, Vec2, Vec2, Vec2],
	dst: readonly [Vec2, Vec2, Vec2, Vec2]
): Homography3x3 | null {
	const A: number[][] = []
	const b: number[] = []
	for (let i = 0; i < 4; i++) {
		const { x, y } = src[i]!
		const { x: u, y: v } = dst[i]!
		A.push([x, y, 1, 0, 0, 0, -u * x, -u * y])
		b.push(u)
		A.push([0, 0, 0, x, y, 1, -v * x, -v * y])
		b.push(v)
	}
	const sol = solveLinear8(A, b)
	if (!sol) return null
	return [sol[0]!, sol[1]!, sol[2]!, sol[3]!, sol[4]!, sol[5]!, sol[6]!, sol[7]!, 1]
}

/** Exact analytical inverse of a 3×3 homography matrix. */
export function invertHomography3x3(H: Homography3x3): Homography3x3 | null {
	const [a, b, c, d, e, f, g, h, i] = H
	const c00 = e * i - f * h
	const c01 = -(d * i - f * g)
	const c02 = d * h - e * g
	const det = a * c00 + b * c01 + c * c02
	if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null
	const inv = 1 / det
	return [
		c00 * inv,
		-(b * i - c * h) * inv,
		(b * f - c * e) * inv,
		c01 * inv,
		(a * i - c * g) * inv,
		-(a * f - c * d) * inv,
		c02 * inv,
		-(a * h - b * g) * inv,
		(a * e - b * d) * inv
	]
}

/** Projects a 2D point `(x, y)` through 3×3 homography `H`. */
export function applyHomography(H: Homography3x3, x: number, y: number): Vec2 {
	const w = H[6] * x + H[7] * y + H[8]
	const safeW = Math.abs(w) < 1e-6 ? (w < 0 ? -1e-6 : 1e-6) : w
	return {
		x: (H[0] * x + H[1] * y + H[2]) / safeW,
		y: (H[3] * x + H[4] * y + H[5]) / safeW
	}
}

/** Computes the exact homography mapping unit plane coordinates `[0..1]²` to artboard coordinates on `plane`. */
export function computePlaneHomography(
	grid: PerspectiveGridSpec,
	plane: PerspectiveActivePlane
): Homography3x3 | null {
	const q = getPerspectivePlaneQuad(grid, plane)
	return solveHomography3x3(
		[
			{ x: 0, y: 0 },
			{ x: 1, y: 0 },
			{ x: 1, y: 1 },
			{ x: 0, y: 1 }
		],
		[q.tl, q.tr, q.br, q.bl]
	)
}

export function projectPlaneUvToArt(
	grid: PerspectiveGridSpec,
	plane: PerspectiveActivePlane,
	u: number,
	v: number
): Vec2 {
	const H = computePlaneHomography(grid, plane)
	if (!H) return { x: grid.spineX, y: grid.groundY }
	return applyHomography(H, u, v)
}

export function unprojectArtToPlaneUv(
	grid: PerspectiveGridSpec,
	plane: PerspectiveActivePlane,
	ax: number,
	ay: number
): Vec2 | null {
	const H = computePlaneHomography(grid, plane)
	if (!H) return null
	const inv = invertHomography3x3(H)
	if (!inv) return null
	return applyHomography(inv, ax, ay)
}

/** Snaps an artboard point to the nearest grid line intersection on `grid.activePlane` if within `thresholdPx`. */
export function snapArtPointToPerspectiveGrid(
	grid: PerspectiveGridSpec,
	ax: number,
	ay: number,
	thresholdPx = 12
): { x: number; y: number; snapped: boolean } {
	if (!grid.visible || !grid.snapEnabled || grid.activePlane === 'none') {
		return { x: ax, y: ay, snapped: false }
	}
	const uv = unprojectArtToPlaneUv(grid, grid.activePlane, ax, ay)
	if (!uv) return { x: ax, y: ay, snapped: false }
	const cells = Math.max(2, Math.round(grid.gridCells))
	const su = Math.round(uv.x * cells) / cells
	const sv = Math.round(uv.y * cells) / cells
	const snappedArt = projectPlaneUvToArt(grid, grid.activePlane, su, sv)
	if (Math.hypot(snappedArt.x - ax, snappedArt.y - ay) <= thresholdPx) {
		return { x: snappedArt.x, y: snappedArt.y, snapped: true }
	}
	return { x: ax, y: ay, snapped: false }
}

/**
 * Exact 4-point cubic Bézier interpolation through `(q0, q1=B(1/3), q2=B(2/3), q3)`!
 * Guarantees that straight & curved segments projected through a non-affine homography
 * stay mathematically crisp with zero mid-curve sag.
 */
function fitCubicThroughThirds(q0: Vec2, q1: Vec2, q2: Vec2, q3: Vec2): { c1: Vec2; c2: Vec2 } {
	const c1 = {
		x: (-5 * q0.x + 18 * q1.x - 9 * q2.x + 2 * q3.x) / 6,
		y: (-5 * q0.y + 18 * q1.y - 9 * q2.y + 2 * q3.y) / 6
	}
	const c2 = {
		x: (2 * q0.x - 9 * q1.x + 18 * q2.x - 5 * q3.x) / 6,
		y: (2 * q0.y - 9 * q1.y + 18 * q2.y - 5 * q3.y) / 6
	}
	return { c1, c2 }
}

/** Projects a `VectorPathSpec` (in node-local space with `nodeMatrix`) onto a perspective plane rect `(u0,v0)..(u1,v1)`. */
export function projectPathSpecToPerspective(
	path: VectorPathSpec,
	nodeMat: Matrix2D,
	srcBounds: RectBounds,
	H: Homography3x3,
	uvRect: { u0: number; v0: number; u1: number; v1: number }
): VectorPathSpec {
	const bw = Math.max(1e-3, srcBounds.maxX - srcBounds.minX)
	const bh = Math.max(1e-3, srcBounds.maxY - srcBounds.minY)
	const du = uvRect.u1 - uvRect.u0
	const dv = uvRect.v1 - uvRect.v0

	const mapPt = (lx: number, ly: number): Vec2 => {
		const w = applyMatrixToPoint(nodeMat, lx, ly)
		const u = uvRect.u0 + ((w.x - srcBounds.minX) / bw) * du
		const v = uvRect.v0 + ((w.y - srcBounds.minY) / bh) * dv
		return applyHomography(H, u, v)
	}

	const outSubPaths: VectorSubPath[] = path.subPaths.map((sp) => {
		const n = sp.nodes.length
		if (n < 2) return structuredClone(sp)
		const segCount = sp.closed ? n : n - 1
		const outNodes: VectorAnchorNode[] = []

		for (let i = 0; i < segCount; i++) {
			const a = sp.nodes[i]!
			const b = sp.nodes[(i + 1) % n]!
			const p0 = { x: a.x, y: a.y }
			const p1 = { x: a.x + a.outX, y: a.y + a.outY }
			const p2 = { x: b.x + b.inX, y: b.y + b.inY }
			const p3 = { x: b.x, y: b.y }
			const chordLen = Math.hypot(p3.x - p0.x, p3.y - p0.y)
			const isCurved = Math.hypot(a.outX, a.outY) > 0.1 || Math.hypot(b.inX, b.inY) > 0.1
			// Split curved or long segments cleanly into 2 sub-cubics for sub-pixel projective fidelity
			const pieces = isCurved || chordLen > 120 ? 2 : 1

			for (let k = 0; k < pieces; k++) {
				const t0 = k / pieces
				const t3 = (k + 1) / pieces
				const t1 = t0 + (t3 - t0) / 3
				const t2 = t0 + (2 * (t3 - t0)) / 3
				const s0 = evalCubic(p0, p1, p2, p3, t0)
				const s1 = evalCubic(p0, p1, p2, p3, t1)
				const s2 = evalCubic(p0, p1, p2, p3, t2)
				const s3 = evalCubic(p0, p1, p2, p3, t3)

				const q0 = mapPt(s0.x, s0.y)
				const q1 = mapPt(s1.x, s1.y)
				const q2 = mapPt(s2.x, s2.y)
				const q3 = mapPt(s3.x, s3.y)
				const { c1, c2 } = fitCubicThroughThirds(q0, q1, q2, q3)

				if (outNodes.length === 0) {
					outNodes.push({
						id: makeId('pt'),
						x: q0.x,
						y: q0.y,
						inX: 0,
						inY: 0,
						outX: c1.x - q0.x,
						outY: c1.y - q0.y,
						kind: 'corner'
					})
				} else {
					const prev = outNodes[outNodes.length - 1]!
					prev.outX = c1.x - prev.x
					prev.outY = c1.y - prev.y
				}

				const isClosing = sp.closed && i === segCount - 1 && k === pieces - 1
				if (isClosing) {
					const first = outNodes[0]!
					first.inX = c2.x - first.x
					first.inY = c2.y - first.y
				} else {
					outNodes.push({
						id: makeId('pt'),
						x: q3.x,
						y: q3.y,
						inX: c2.x - q3.x,
						inY: c2.y - q3.y,
						outX: 0,
						outY: 0,
						kind: 'corner'
					})
				}
			}
		}

		return {
			id: makeId('psp'),
			closed: sp.closed,
			nodes: outNodes
		}
	})

	return {
		...path,
		subPaths: outSubPaths
	}
}

function projectNodeTree(
	node: VectorNode,
	parentMat: Matrix2D,
	srcBounds: RectBounds,
	H: Homography3x3,
	uvRect: { u0: number; v0: number; u1: number; v1: number }
): VectorNode | null {
	if (!node.visible) return null
	const m = multiplyMatrix(parentMat, node.transform)
	if (node.type === 'group') {
		const children: VectorNode[] = []
		for (const ch of node.children) {
			const proj = projectNodeTree(ch, m, srcBounds, H, uvRect)
			if (proj) children.push(proj)
		}
		return {
			...node,
			id: makeId('pgrp'),
			transform: IDENTITY_MATRIX,
			children
		}
	}
	if (node.type === 'text') return null
	const baseSpec = node.type === 'path' ? node.path : primitiveNodeToPathSpec(node)
	const projected = projectPathSpecToPerspective(baseSpec, m, srcBounds, H, uvRect)
	const out: VectorPathNode = {
		id: makeId('ppath'),
		name: node.name,
		type: 'path',
		visible: node.visible,
		locked: node.locked,
		opacity: node.opacity,
		blendMode: node.blendMode,
		transform: IDENTITY_MATRIX,
		path: projected,
		appearance: structuredClone(node.appearance)
	}
	return out
}

/**
 * Non-destructively projects an entire `VectorScene` onto `plane` of `grid` inside normalized
 * UV bounds `uvRect` (default centered `[0.15..0.85] × [0.15..0.85]`). Retains the untouched
 * original flat scene in `root.perspective.sourceScene` for 1-click Switch Plane or Release!
 */
export function projectVectorSceneToPerspectivePlane(
	scene: VectorScene,
	grid: PerspectiveGridSpec,
	plane: PerspectiveActivePlane,
	uvRect: { u0: number; v0: number; u1: number; v1: number } = {
		u0: 0.14,
		v0: 0.14,
		u1: 0.86,
		v1: 0.86
	}
): { scene: VectorScene; artBounds: RectBounds } | null {
	const flatSource: VectorScene = scene.root.perspective?.sourceScene
		? structuredClone(scene.root.perspective.sourceScene)
		: structuredClone(scene)
	const H = computePlaneHomography(grid, plane)
	if (!H) return null
	const srcBounds = computeVectorNodeBounds(flatSource.root) ?? {
		minX: flatSource.viewBox.x,
		minY: flatSource.viewBox.y,
		maxX: flatSource.viewBox.x + flatSource.viewBox.width,
		maxY: flatSource.viewBox.y + flatSource.viewBox.height
	}

	const projRoot = projectNodeTree(flatSource.root, IDENTITY_MATRIX, srcBounds, H, uvRect)
	if (!projRoot || projRoot.type !== 'group') return null

	const worldBounds = computeVectorNodeBounds(projRoot)
	if (!worldBounds) return null
	const pad = 12
	const bx = Math.floor(worldBounds.minX - pad)
	const by = Math.floor(worldBounds.minY - pad)
	const bw = Math.max(16, Math.ceil(worldBounds.maxX - worldBounds.minX + pad * 2))
	const bh = Math.max(16, Math.ceil(worldBounds.maxY - worldBounds.minY + pad * 2))

	// Shift projected nodes into tight layer-local [0..bw, 0..bh] coordinates
	const shiftTree = (n: VectorNode): VectorNode => {
		if (n.type === 'group') {
			return { ...n, children: n.children.map(shiftTree) }
		}
		if (n.type === 'path') {
			return {
				...n,
				path: {
					...n.path,
					subPaths: n.path.subPaths.map((sp) => ({
						...sp,
						nodes: sp.nodes.map((pt) => ({ ...pt, x: pt.x - bx, y: pt.y - by }))
					}))
				}
			}
		}
		return n
	}

	const localRoot = shiftTree(projRoot) as VectorGroupNode
	localRoot.perspective = {
		plane,
		u0: uvRect.u0,
		v0: uvRect.v0,
		u1: uvRect.u1,
		v1: uvRect.v1,
		sourceScene: flatSource
	}

	return {
		scene: {
			version: 1,
			viewBox: { x: 0, y: 0, width: bw, height: bh },
			sourceKind: 'native',
			root: localRoot
		},
		artBounds: { minX: bx, minY: by, maxX: bx + bw, maxY: by + bh }
	}
}

/** Releases a perspective-projected scene cleanly back to its original flat `sourceScene`. */
export function releasePerspectiveFromScene(scene: VectorScene): VectorScene | null {
	const src = scene.root.perspective?.sourceScene
	if (!src) return null
	return structuredClone(src)
}

/** Bakes a perspective-projected scene into ordinary editable vector paths (drops `perspective` link). */
export function expandPerspectiveInScene(scene: VectorScene): VectorScene | null {
	if (!scene.root.perspective) return null
	const next = structuredClone(scene)
	delete next.root.perspective
	return next
}
