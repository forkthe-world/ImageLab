// Live Vector Repeaters (Radial, Grid, Mirror), Envelope Distort (15 Warps + Mesh) & Transform Each
// -------------------------------------------------------------------------------------------------
// Description: Pure-TS non-destructive Phase 4 engines (FT-9.4.2.2) powering live Radial/Grid/Mirror
// Repeaters, smooth cubic-Bézier Envelope Distort (15 Illustrator Warp presets + custom cage), and
// Transform Each (Alt+Shift+Ctrl+D) with pivot-aware scale/move/rotate/reflect/shear & jitter.

import { makeId } from '../id'
import type { Layer, VectorAnchorNode, VectorPathSpec, VectorSubPath } from '../types'
import { isCurvedSegment } from '../vectorPath'
import {
	computeVectorNodeBounds,
	evalCubic,
	primitiveNodeToPathSpec,
	type RectBounds,
	type Vec2
} from './bezierMath'
import {
	applyMatrixToPoint,
	IDENTITY_MATRIX,
	multiplyMatrix,
	rotateMatrix,
	scaleMatrix,
	translateMatrix
} from './matrix2d'
import type {
	Matrix2D,
	VectorEnvelopeSpec,
	VectorGroupNode,
	VectorNode,
	VectorPathNode,
	VectorRepeatSpec,
	VectorWarpPreset
} from './vectorTypes'

function clamp(v: number, lo: number, hi: number): number {
	return Math.max(lo, Math.min(hi, v))
}

// ============================================================================
// 1. Envelope Distort — 15 Illustrator Warp Presets + Custom Mesh Cage
// ============================================================================

export const VECTOR_WARP_PRESETS: ReadonlyArray<{ id: VectorWarpPreset; label: string }> = [
	{ id: 'arc', label: 'Arc' },
	{ id: 'arc-lower', label: 'Arc Lower' },
	{ id: 'arc-upper', label: 'Arc Upper' },
	{ id: 'arch', label: 'Arch' },
	{ id: 'bulge', label: 'Bulge' },
	{ id: 'shell-lower', label: 'Shell Lower' },
	{ id: 'shell-upper', label: 'Shell Upper' },
	{ id: 'flag', label: 'Flag' },
	{ id: 'wave', label: 'Wave' },
	{ id: 'fish', label: 'Fish' },
	{ id: 'rise', label: 'Rise' },
	{ id: 'fisheye', label: 'Fisheye' },
	{ id: 'inflate', label: 'Inflate' },
	{ id: 'squeeze', label: 'Squeeze' },
	{ id: 'twist', label: 'Twist' },
	{ id: 'mesh', label: 'Warp Mesh' }
]

export function createDefaultVectorEnvelope(preset: VectorWarpPreset = 'arc'): VectorEnvelopeSpec {
	return {
		preset,
		enabled: true,
		bendPct: 35,
		horizDistortPct: 0,
		vertDistortPct: 0,
		axis: 'horizontal',
		...(preset === 'mesh'
			? {
					cageRows: 3,
					cageCols: 3,
					cagePoints: buildIdentityWarpCage(3, 3)
				}
			: {})
	}
}

export function buildIdentityWarpCage(rows: number, cols: number): Array<{ u: number; v: number }> {
	const pts: Array<{ u: number; v: number }> = []
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			pts.push({ u: c / Math.max(1, cols - 1), v: r / Math.max(1, rows - 1) })
		}
	}
	return pts
}

function evalCustomCage(u: number, v: number, env: VectorEnvelopeSpec): { u: number; v: number } {
	const rows = Math.max(2, env.cageRows ?? 3)
	const cols = Math.max(2, env.cageCols ?? 3)
	const pts = env.cagePoints
	if (!pts || pts.length !== rows * cols) return { u, v }

	const cu = clamp(u, 0, 1) * (cols - 1)
	const cv = clamp(v, 0, 1) * (rows - 1)
	const c0 = Math.min(cols - 2, Math.floor(cu))
	const r0 = Math.min(rows - 2, Math.floor(cv))
	const fu = cu - c0
	const fv = cv - r0
	// Smooth Hermite blend inside cage cell
	const su = fu * fu * (3 - 2 * fu)
	const sv = fv * fv * (3 - 2 * fv)
	const p00 = pts[r0 * cols + c0]!
	const p10 = pts[r0 * cols + c0 + 1]!
	const p01 = pts[(r0 + 1) * cols + c0]!
	const p11 = pts[(r0 + 1) * cols + c0 + 1]!
	const mu = 1 - su
	const mv = 1 - sv
	return {
		u: mu * mv * p00.u + su * mv * p10.u + mu * sv * p01.u + su * sv * p11.u,
		v: mu * mv * p00.v + su * mv * p10.v + mu * sv * p01.v + su * sv * p11.v
	}
}

/**
 * Maps normalized coordinates `(u, v) ∈ [0..1]²` through any of the 15 Illustrator Warp
 * presets (or custom Warp Mesh cage) plus Horizontal/Vertical perspective distortion.
 */
export function evaluateEnvelopeNormalized(
	rawU: number,
	rawV: number,
	env: VectorEnvelopeSpec,
	rawAspect = 1
): { u: number; v: number } {
	if (!env.enabled) return { u: rawU, v: rawV }
	if (env.preset === 'mesh') return evalCustomCage(rawU, rawV, env)

	// Swap axes cleanly when vertical warp axis is selected
	const u = env.axis === 'vertical' ? rawV : rawU
	const v = env.axis === 'vertical' ? rawU : rawV
	const aspect = clamp(
		env.axis === 'vertical' ? 1 / Math.max(0.05, rawAspect) : rawAspect,
		0.2,
		5.0
	)

	const x = u * 2 - 1 // [-1..1]
	const y = v * 2 - 1 // [-1..1]
	const b = clamp(env.bendPct, -100, 100) / 100
	const hDist = clamp(env.horizDistortPct, -100, 100) / 100
	const vDist = clamp(env.vertDistortPct, -100, 100) / 100

	let nx = x
	let ny = y

	// Perspective taper (horizontal / vertical distortion)
	if (Math.abs(hDist) > 1e-4) {
		ny *= 1 + hDist * 0.45 * x
		nx += hDist * 0.12 * (1 - x * x)
	}
	if (Math.abs(vDist) > 1e-4) {
		nx *= 1 + vDist * 0.45 * y
		ny += vDist * 0.12 * (1 - y * y)
	}

	const archCurve = 1 - x * x
	switch (env.preset) {
		case 'arc': {
			// True aspect-preserving circular fan bend (positive bend arches upward like a ribbon badge)
			if (Math.abs(b) > 0.01) {
				const thetaMax = Math.abs(b) * (Math.PI * 0.5)
				const sgn = b >= 0 ? 1 : -1
				const rMid = aspect / thetaMax
				const thickScale = Math.min(1, rMid * 0.72)
				const ang = nx * thetaMax
				const r = Math.max(0.2, rMid - sgn * ny * thickScale)
				const sagitta = rMid * (1 - Math.cos(thetaMax))
				nx = (Math.sin(ang) * r) / aspect
				ny = sgn * (rMid - Math.cos(ang) * r - sagitta * 0.5)
			}
			break
		}
		case 'arc-lower':
			ny += b * 0.75 * archCurve * ((y + 1) * 0.5)
			break
		case 'arc-upper':
			ny -= b * 0.75 * archCurve * ((1 - y) * 0.5)
			break
		case 'arch':
			ny -= b * 0.75 * archCurve
			break
		case 'bulge':
			ny *= 1 + b * 0.65 * archCurve
			break
		case 'shell-lower':
			ny += b * 0.75 * Math.cos(x * Math.PI * 0.5) * ((y + 1) * 0.5)
			nx *= 1 + b * 0.25 * ((y + 1) * 0.5)
			break
		case 'shell-upper':
			ny -= b * 0.75 * Math.cos(x * Math.PI * 0.5) * ((1 - y) * 0.5)
			nx *= 1 + b * 0.25 * ((1 - y) * 0.5)
			break
		case 'flag':
			ny -= b * 0.55 * Math.sin(x * Math.PI)
			break
		case 'wave':
			ny -= b * 0.45 * Math.sin(x * Math.PI * 1.5)
			nx += b * 0.14 * Math.sin(y * Math.PI)
			break
		case 'fish':
			ny *= 1 + b * 0.65 * Math.sin((x + 0.35) * Math.PI)
			break
		case 'rise':
			ny -= b * 0.55 * x
			break
		case 'fisheye': {
			const r = Math.hypot(nx, ny)
			const factor = 1 + b * 0.65 * Math.max(0, 1 - r * 0.75)
			nx *= factor
			ny *= factor
			break
		}
		case 'inflate': {
			const r2 = nx * nx + ny * ny
			const factor = 1 + b * 0.55 * Math.exp(-r2 * 0.9)
			nx *= factor
			ny *= factor
			break
		}
		case 'squeeze':
			ny *= 1 - b * 0.55 * archCurve
			nx *= 1 + b * 0.2 * (1 - y * y)
			break
		case 'twist': {
			const r = Math.hypot(nx, ny)
			const ang = b * Math.PI * 0.85 * Math.max(0, 1 - r * 0.5)
			const cs = Math.cos(ang)
			const sn = Math.sin(ang)
			const tx = nx * cs - ny * sn
			const ty = nx * sn + ny * cs
			nx = tx
			ny = ty
			break
		}
	}

	const outU = (nx + 1) * 0.5
	const outV = (ny + 1) * 0.5
	return env.axis === 'vertical' ? { u: outV, v: outU } : { u: outU, v: outV }
}

/**
 * Applies a non-destructive `VectorEnvelopeSpec` to any `VectorPathSpec` inside `bounds`,
 * adaptively subdividing long edges and reconstructing smooth cubic Bézier handles.
 */
export function applyEnvelopeToPath(
	spec: VectorPathSpec,
	bounds: RectBounds,
	env: VectorEnvelopeSpec
): VectorPathSpec {
	if (!env.enabled) return spec
	const bw = Math.max(1e-3, bounds.maxX - bounds.minX)
	const bh = Math.max(1e-3, bounds.maxY - bounds.minY)
	const aspect = bw / bh
	const mapPt = (x: number, y: number): Vec2 => {
		const mapped = evaluateEnvelopeNormalized(
			(x - bounds.minX) / bw,
			(y - bounds.minY) / bh,
			env,
			aspect
		)
		return { x: bounds.minX + mapped.u * bw, y: bounds.minY + mapped.v * bh }
	}

	const maxEdgeLen = Math.max(10, Math.hypot(bw, bh) / 14)
	const subPaths: VectorSubPath[] = spec.subPaths.map((sp) => {
		const n = sp.nodes.length
		if (n < 2) return sp
		const segCount = sp.closed ? n : n - 1
		// Build subdivided cubic segments with smooth warped handles
		const segs: Array<{ p0: Vec2; p1: Vec2; p2: Vec2; p3: Vec2 }> = []
		for (let i = 0; i < segCount; i++) {
			const a = sp.nodes[i]!
			const b = sp.nodes[(i + 1) % n]!
			const p0 = { x: a.x, y: a.y }
			const p1 = { x: a.x + a.outX, y: a.y + a.outY }
			const p2 = { x: b.x + b.inX, y: b.y + b.inY }
			const p3 = { x: b.x, y: b.y }
			const approxLen =
				Math.hypot(p1.x - p0.x, p1.y - p0.y) +
				Math.hypot(p2.x - p1.x, p2.y - p1.y) +
				Math.hypot(p3.x - p2.x, p3.y - p2.y)
			const sub = Math.max(2, Math.min(12, Math.ceil(approxLen / maxEdgeLen)))
			const curved = isCurvedSegment(a, b)
			const evalOrig = (t: number) =>
				curved
					? evalCubic(p0, p1, p2, p3, t)
					: { x: p0.x + (p3.x - p0.x) * t, y: p0.y + (p3.y - p0.y) * t }

			for (let k = 0; k < sub; k++) {
				const t0 = k / sub
				const t1 = (k + 1) / sub
				const q0 = mapPt(evalOrig(t0).x, evalOrig(t0).y)
				const q3 = mapPt(evalOrig(t1).x, evalOrig(t1).y)
				// Sample 1/3 and 2/3 points and solve exact cubic passing through q(1/3), q(2/3)
				const o1 = evalOrig(t0 + (t1 - t0) / 3)
				const o2 = evalOrig(t0 + ((t1 - t0) * 2) / 3)
				const m1 = mapPt(o1.x, o1.y)
				const m2 = mapPt(o2.x, o2.y)
				// Exact cubic interpolation through t=0, 1/3, 2/3, 1:
				// c1 = (-5*q0 + 18*m1 - 9*m2 + 2*q3) / 6
				// c2 = ( 2*q0 -  9*m1 + 18*m2 - 5*q3) / 6
				const c1: Vec2 = {
					x: (-5 * q0.x + 18 * m1.x - 9 * m2.x + 2 * q3.x) / 6,
					y: (-5 * q0.y + 18 * m1.y - 9 * m2.y + 2 * q3.y) / 6
				}
				const c2: Vec2 = {
					x: (2 * q0.x - 9 * m1.x + 18 * m2.x - 5 * q3.x) / 6,
					y: (2 * q0.y - 9 * m1.y + 18 * m2.y - 5 * q3.y) / 6
				}
				segs.push({ p0: q0, p1: c1, p2: c2, p3: q3 })
			}
		}

		const outNodes: VectorAnchorNode[] = []
		if (sp.closed) {
			for (let i = 0; i < segs.length; i++) {
				const prevSeg = segs[(i - 1 + segs.length) % segs.length]!
				const nextSeg = segs[i]!
				const p = nextSeg.p0
				outNodes.push({
					id: makeId('wnd'),
					x: p.x,
					y: p.y,
					inX: prevSeg.p2.x - p.x,
					inY: prevSeg.p2.y - p.y,
					outX: nextSeg.p1.x - p.x,
					outY: nextSeg.p1.y - p.y,
					kind: 'corner'
				})
			}
		} else {
			for (let i = 0; i <= segs.length; i++) {
				const prevSeg = i > 0 ? segs[i - 1]! : null
				const nextSeg = i < segs.length ? segs[i]! : null
				const p = nextSeg ? nextSeg.p0 : prevSeg!.p3
				outNodes.push({
					id: makeId('wnd'),
					x: p.x,
					y: p.y,
					inX: prevSeg ? prevSeg.p2.x - p.x : 0,
					inY: prevSeg ? prevSeg.p2.y - p.y : 0,
					outX: nextSeg ? nextSeg.p1.x - p.x : 0,
					outY: nextSeg ? nextSeg.p1.y - p.y : 0,
					kind: 'corner'
				})
			}
		}

		return { ...sp, id: makeId('wsp'), nodes: outNodes }
	})

	return { ...spec, subPaths }
}

/** Warps an entire `VectorNode` (single path, primitive, or multi-shape Vector Group) inside `bounds`. */
export function applyEnvelopeToVectorNode(
	node: VectorNode,
	bounds: RectBounds,
	env: VectorEnvelopeSpec,
	parentMat: Matrix2D = IDENTITY_MATRIX
): VectorNode {
	if (!env.enabled) return node
	const m = multiplyMatrix(parentMat, node.transform)
	if (node.type === 'group') {
		return {
			...node,
			transform: IDENTITY_MATRIX,
			envelope: undefined,
			children: node.children.map((ch) => applyEnvelopeToVectorNode(ch, bounds, env, m))
		}
	}
	if (node.type === 'text') return node
	const rawSpec = node.type === 'path' ? node.path : primitiveNodeToPathSpec(node)
	const worldPath: VectorPathSpec = {
		...rawSpec,
		subPaths: rawSpec.subPaths.map((sp) => ({
			...sp,
			nodes: sp.nodes.map((nd) => {
				const p = applyMatrixToPoint(m, nd.x, nd.y)
				const pi = applyMatrixToPoint(m, nd.x + nd.inX, nd.y + nd.inY)
				const po = applyMatrixToPoint(m, nd.x + nd.outX, nd.y + nd.outY)
				return {
					...nd,
					x: p.x,
					y: p.y,
					inX: pi.x - p.x,
					inY: pi.y - p.y,
					outX: po.x - p.x,
					outY: po.y - p.y
				}
			})
		}))
	}
	const warped = applyEnvelopeToPath(worldPath, bounds, env)
	const asPath: VectorPathNode = {
		type: 'path',
		id: node.id,
		name: node.name,
		visible: node.visible,
		locked: node.locked,
		opacity: node.opacity,
		blendMode: node.blendMode,
		transform: IDENTITY_MATRIX,
		path: warped,
		appearance: { ...node.appearance, envelope: undefined }
	}
	return asPath
}

// ============================================================================
// 2. Live Vector Repeaters (Radial, Grid, Mirror)
// ============================================================================

export function createDefaultVectorRepeat(kind: VectorRepeatSpec['kind']): VectorRepeatSpec {
	if (kind === 'radial') {
		return {
			kind: 'radial',
			count: 8,
			radiusPx: 90,
			startAngleDeg: 0,
			endAngleDeg: 360,
			rotateInstances: true
		}
	}
	if (kind === 'grid') {
		return {
			kind: 'grid',
			rows: 3,
			cols: 3,
			gapX: 24,
			gapY: 24,
			gridPattern: 'grid'
		}
	}
	return {
		kind: 'mirror',
		axisAngleDeg: 0,
		axisOffsetPx: 24
	}
}

/**
 * Evaluates local-space `Matrix2D[]` instance transforms for a live Radial, Grid, or Mirror Repeater.
 * Instance 0 is always positioned predictably so editing the base shape updates all copies at 60 FPS.
 */
export function evaluateRepeatTransforms(bounds: RectBounds, spec: VectorRepeatSpec): Matrix2D[] {
	const bw = Math.max(1, bounds.maxX - bounds.minX)
	const bh = Math.max(1, bounds.maxY - bounds.minY)
	const cx = (bounds.minX + bounds.maxX) * 0.5
	const cy = (bounds.minY + bounds.maxY) * 0.5

	if (spec.kind === 'radial') {
		const count = Math.max(2, Math.min(64, Math.round(spec.count ?? 8)))
		const radius = Math.max(0, spec.radiusPx ?? Math.max(bw, bh) * 0.75)
		const startDeg = spec.startAngleDeg ?? 0
		const endDeg = spec.endAngleDeg ?? 360
		const fullCircle = Math.abs(endDeg - startDeg - 360) < 0.1
		const rotateInst = spec.rotateInstances !== false
		// Anchor radial ring center below the source petal so instance 0 stays aligned cleanly
		const ringCx = cx
		const ringCy = cy + radius
		const out: Matrix2D[] = []

		for (let i = 0; i < count; i++) {
			const frac = fullCircle ? i / count : i / Math.max(1, count - 1)
			const angDeg = startDeg + (endDeg - startDeg) * frac
			const angRad = (angDeg * Math.PI) / 180
			// Move shape center to origin, place at (0, -radius), rotate by angDeg, move to (ringCx, ringCy)
			let m = translateMatrix(-cx, -cy)
			if (rotateInst) {
				m = multiplyMatrix(translateMatrix(0, -radius), m)
				m = multiplyMatrix(rotateMatrix(angDeg), m)
				m = multiplyMatrix(translateMatrix(ringCx, ringCy), m)
			} else {
				const ox = Math.sin(angRad) * radius
				const oy = -Math.cos(angRad) * radius
				m = multiplyMatrix(translateMatrix(ringCx + ox, ringCy + oy), m)
			}
			out.push(m)
		}
		return out
	}

	if (spec.kind === 'grid') {
		const rows = Math.max(1, Math.min(12, Math.round(spec.rows ?? 3)))
		const cols = Math.max(1, Math.min(12, Math.round(spec.cols ?? 3)))
		const stepX = bw + (spec.gapX ?? 24)
		const stepY = bh + (spec.gapY ?? 24)
		const pattern = spec.gridPattern ?? 'grid'
		const out: Matrix2D[] = []
		for (let r = 0; r < rows; r++) {
			for (let c = 0; c < cols; c++) {
				const brickX = pattern === 'brick-row' && r % 2 === 1 ? stepX * 0.5 : 0
				const brickY = pattern === 'brick-col' && c % 2 === 1 ? stepY * 0.5 : 0
				out.push(translateMatrix(c * stepX + brickX, r * stepY + brickY))
			}
		}
		return out
	}

	// Mirror Repeat: original + reflected copy across axis passing through (bounds.maxX + offset, cy) rotated by axisAngleDeg
	const angDeg = spec.axisAngleDeg ?? 0
	const offset = spec.axisOffsetPx ?? 16
	const axisX = bounds.maxX + offset
	const axisY = cy
	// Reflect across vertical line at origin -> scaleX(-1), rotated by angDeg around (axisX, axisY)
	let refl = translateMatrix(-axisX, -axisY)
	refl = multiplyMatrix(rotateMatrix(-angDeg), refl)
	refl = multiplyMatrix(scaleMatrix(-1, 1), refl)
	refl = multiplyMatrix(rotateMatrix(angDeg), refl)
	refl = multiplyMatrix(translateMatrix(axisX, axisY), refl)
	return [IDENTITY_MATRIX, refl]
}

/** Computes expanded bounding box of a Repeat transform set (used for exact bleed & reframing). */
export function computeRepeatExpandedBounds(
	bounds: RectBounds,
	spec: VectorRepeatSpec
): RectBounds {
	const mats = evaluateRepeatTransforms(bounds, spec)
	const corners: Vec2[] = [
		{ x: bounds.minX, y: bounds.minY },
		{ x: bounds.maxX, y: bounds.minY },
		{ x: bounds.maxX, y: bounds.maxY },
		{ x: bounds.minX, y: bounds.maxY }
	]
	let minX = bounds.minX
	let minY = bounds.minY
	let maxX = bounds.maxX
	let maxY = bounds.maxY
	for (const m of mats) {
		for (const pt of corners) {
			const t = applyMatrixToPoint(m, pt.x, pt.y)
			if (t.x < minX) minX = t.x
			if (t.x > maxX) maxX = t.x
			if (t.y < minY) minY = t.y
			if (t.y > maxY) maxY = t.y
		}
	}
	return { minX, minY, maxX, maxY }
}

/** Expands a live Repeater on a node into independent editable children inside a `VectorGroupNode`. */
export function expandRepeatNodeToGroup(node: VectorNode, spec: VectorRepeatSpec): VectorGroupNode {
	const bounds = computeVectorNodeBounds(node) ?? { minX: 0, minY: 0, maxX: 100, maxY: 100 }
	const mats = evaluateRepeatTransforms(bounds, spec)
	const cleanBase: VectorNode =
		node.type === 'group'
			? { ...node, repeat: undefined }
			: { ...node, appearance: { ...node.appearance, repeat: undefined } }
	const children: VectorNode[] = mats.map((m, i) => ({
		...structuredClone(cleanBase),
		id: makeId('vrep'),
		name: `${node.name} ${i + 1}`,
		transform: multiplyMatrix(m, cleanBase.transform)
	}))
	return {
		type: 'group',
		id: makeId('vgrp'),
		name: `${node.name} Repeat`,
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: IDENTITY_MATRIX,
		children
	}
}

// ============================================================================
// 3. Transform Each (Alt+Shift+Ctrl+D)
// ============================================================================

export interface TransformEachOptions {
	scaleXPct: number // 100 = unchanged
	scaleYPct: number // 100 = unchanged
	moveX: number
	moveY: number
	rotateDeg: number
	reflectX: boolean
	reflectY: boolean
	random: boolean
	seed: number
	/** 9-point anchor pivot in [0..1]² (0.5, 0.5 = center). */
	pivotX: number
	pivotY: number
}

function seededUnit(index: number, channel: number, seed: number): number {
	const v = Math.sin((index + 1) * 78.233 + channel * 37.719 + seed * 19.19) * 43758.5453
	return v - Math.floor(v)
}

/**
 * Applies Illustrator-style **Transform Each** independently around each layer's own pivot point,
 * with optional deterministic `random` variance across scale, move, and rotation.
 */
export function applyTransformEachToLayer(
	layer: Layer,
	opts: TransformEachOptions,
	index = 0
): Layer {
	const fScaleX = opts.random ? seededUnit(index, 1, opts.seed) : 1
	const fScaleY = opts.random ? seededUnit(index, 2, opts.seed) : 1
	const fMoveX = opts.random ? seededUnit(index, 3, opts.seed) * 2 - 1 : 1
	const fMoveY = opts.random ? seededUnit(index, 4, opts.seed) * 2 - 1 : 1
	const fRot = opts.random ? seededUnit(index, 5, opts.seed) * 2 - 1 : 1

	const sxMul = 1 + ((opts.scaleXPct - 100) / 100) * fScaleX
	const syMul = 1 + ((opts.scaleYPct - 100) / 100) * fScaleY
	const nextScaleX =
		Math.max(0.05, Math.min(20, Math.abs(layer.scaleX * sxMul))) *
		(layer.scaleX < 0 ? -1 : 1) *
		(opts.reflectX ? -1 : 1)
	const nextScaleY =
		Math.max(0.05, Math.min(20, Math.abs(layer.scaleY * syMul))) *
		(layer.scaleY < 0 ? -1 : 1) *
		(opts.reflectY ? -1 : 1)

	const prevW = layer.width * Math.abs(layer.scaleX)
	const prevH = layer.height * Math.abs(layer.scaleY)
	const nextW = layer.width * Math.abs(nextScaleX)
	const nextH = layer.height * Math.abs(nextScaleY)

	const px = clamp(opts.pivotX, 0, 1)
	const py = clamp(opts.pivotY, 0, 1)
	const anchorShiftX = (prevW - nextW) * px
	const anchorShiftY = (prevH - nextH) * py

	const dx = opts.moveX * fMoveX
	const dy = opts.moveY * fMoveY
	const dRot = opts.rotateDeg * fRot

	return {
		...layer,
		x: Number((layer.x + anchorShiftX + dx).toFixed(2)),
		y: Number((layer.y + anchorShiftY + dy).toFixed(2)),
		scaleX: Number(nextScaleX.toFixed(4)),
		scaleY: Number(nextScaleY.toFixed(4)),
		rotation: Number((layer.rotation + dRot).toFixed(2))
	}
}
