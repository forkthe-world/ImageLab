// Parallel Offset, Variable-Width Ribbon, Corner-Aligned Dash & Vector Brush Expander
// ------------------------------------------------------------------------------------
// Description: Pure-TS resolution-independent stroke & offset geometry engine powering
// Offset Path, Outline Stroke, Variable-Width Tool (Shift+W), Inside/Outside stroke
// alignment, corner-aligned dashes, arrowheads, and Calligraphic/Art/Pattern/Scatter brushes.

import { makeId } from '../id'
import type { VectorAnchorNode, VectorPathSpec, VectorSubPath } from '../types'
import { booleanMultiRings, ringsToFittedVectorPath, type PolyRing } from '../vectorBoolean'
import { createCornerNode, isCurvedSegment } from '../vectorPath'
import { evalCubic, type Vec2 } from './bezierMath'
import { buildPlanarArrangement } from './planarArrangement'
import type {
	VectorMarkerKind,
	VectorStrokeBrushSpec,
	VectorStrokeEntry,
	VectorStrokeJoin,
	VectorWidthStop
} from './vectorTypes'

export interface SampledSpinePoint {
	x: number
	y: number
	/** Cumulative arc length from start of subpath (px). */
	s: number
	/** Normalized position along subpath length [0..1]. */
	t: number
	/** Unit tangent vector pointing forward. */
	tx: number
	ty: number
	/** Unit left-hand normal (-ty, tx). */
	nx: number
	ny: number
	/** True when this vertex originates from a sharp corner anchor in the source subpath. */
	isCorner: boolean
}

export interface SampledSubPath {
	points: SampledSpinePoint[]
	closed: boolean
	totalLength: number
}

export interface PathProjectionResult {
	subPathIndex: number
	t: number
	x: number
	y: number
	tx: number
	ty: number
	nx: number
	ny: number
	dist: number
	totalLength: number
}

export interface WidthProfilePreset {
	id: string
	name: string
	/** Normalized multipliers relative to half-stroke width (`1.0` = full base half-width). */
	stops: ReadonlyArray<{ t: number; left: number; right: number }>
}

export const WIDTH_PROFILE_PRESETS: readonly WidthProfilePreset[] = [
	{
		id: 'uniform',
		name: 'Uniform',
		stops: []
	},
	{
		id: 'taper-both',
		name: 'Taper Both',
		stops: [
			{ t: 0, left: 0.08, right: 0.08 },
			{ t: 0.5, left: 1.35, right: 1.35 },
			{ t: 1, left: 0.08, right: 0.08 }
		]
	},
	{
		id: 'taper-end',
		name: 'Taper End',
		stops: [
			{ t: 0, left: 1.25, right: 1.25 },
			{ t: 0.55, left: 0.85, right: 0.85 },
			{ t: 1, left: 0.06, right: 0.06 }
		]
	},
	{
		id: 'swell',
		name: 'Swell',
		stops: [
			{ t: 0, left: 0.35, right: 0.35 },
			{ t: 0.32, left: 1.45, right: 1.45 },
			{ t: 0.72, left: 0.65, right: 0.65 },
			{ t: 1, left: 0.2, right: 0.2 }
		]
	},
	{
		id: 'wedge',
		name: 'Wedge',
		stops: [
			{ t: 0, left: 0.06, right: 0.06 },
			{ t: 1, left: 1.4, right: 1.4 }
		]
	},
	{
		id: 'asymmetric',
		name: 'Asymmetric Ink',
		stops: [
			{ t: 0, left: 0.15, right: 0.1 },
			{ t: 0.4, left: 1.6, right: 0.45 },
			{ t: 0.8, left: 0.7, right: 1.25 },
			{ t: 1, left: 0.1, right: 0.1 }
		]
	}
]

export interface VectorBrushPresetItem {
	id: string
	name: string
	spec: VectorStrokeBrushSpec
}

export const VECTOR_BRUSH_PRESETS: readonly VectorBrushPresetItem[] = [
	{
		id: 'uniform',
		name: 'Uniform Stroke',
		spec: { kind: 'uniform', presetId: 'uniform' }
	},
	{
		id: 'callig-35',
		name: 'Calligraphic 35° Nib',
		spec: { kind: 'calligraphic', presetId: 'callig-35', angleDeg: 35, roundness: 0.24 }
	},
	{
		id: 'art-tapered-ink',
		name: 'Art: Tapered Ink',
		spec: { kind: 'art', presetId: 'art-tapered-ink', motif: 'tapered-ink', scale: 1 }
	},
	{
		id: 'art-dry-brush',
		name: 'Art: Dry Charcoal Ribbon',
		spec: { kind: 'art', presetId: 'art-dry-brush', motif: 'brush-dry', scale: 1 }
	},
	{
		id: 'art-arrow-ribbon',
		name: 'Art: Directional Arrow',
		spec: { kind: 'art', presetId: 'art-arrow-ribbon', motif: 'arrow-ribbon', scale: 1 }
	},
	{
		id: 'pat-leaf-vine',
		name: 'Pattern: Leaf Vine',
		spec: { kind: 'pattern', presetId: 'pat-leaf-vine', motif: 'leaf-vine', scale: 1, spacing: 2.2 }
	},
	{
		id: 'pat-diamond-chain',
		name: 'Pattern: Diamond Chain',
		spec: {
			kind: 'pattern',
			presetId: 'pat-diamond-chain',
			motif: 'diamond-chain',
			scale: 1,
			spacing: 1.7
		}
	},
	{
		id: 'pat-scallop-border',
		name: 'Pattern: Scallop Lace',
		spec: {
			kind: 'pattern',
			presetId: 'pat-scallop-border',
			motif: 'scallop-border',
			scale: 1,
			spacing: 1.5
		}
	},
	{
		id: 'scat-dots',
		name: 'Scatter: Organic Dots',
		spec: {
			kind: 'scatter',
			presetId: 'scat-dots',
			motif: 'dots-scatter',
			scale: 1,
			spacing: 1.8,
			scatter: 0.75,
			seed: 17
		}
	},
	{
		id: 'scat-stars',
		name: 'Scatter: Sparkle Stars',
		spec: {
			kind: 'scatter',
			presetId: 'scat-stars',
			motif: 'stars-scatter',
			scale: 1,
			spacing: 2.6,
			scatter: 0.9,
			rotationJitterDeg: 45,
			seed: 41
		}
	}
]

function hash01(i: number, seed: number): number {
	const x = Math.sin((i + 1) * 127.1 + seed * 311.7) * 43758.5453123
	return x - Math.floor(x)
}

function signedPolyArea(pts: readonly Vec2[]): number {
	let a = 0
	const n = pts.length
	for (let i = 0; i < n; i++) {
		const p = pts[i]!
		const q = pts[(i + 1) % n]!
		a += p.x * q.y - q.x * p.y
	}
	return a * 0.5
}

/** Creates concrete pixel `VectorWidthStop[]` from a named width profile preset and stroke width. */
export function buildWidthProfileFromPreset(
	presetId: string,
	strokeWidth: number
): VectorWidthStop[] | undefined {
	const preset = WIDTH_PROFILE_PRESETS.find((p) => p.id === presetId)
	if (!preset || preset.stops.length === 0) return undefined
	const half = Math.max(0.5, strokeWidth * 0.5)
	return preset.stops.map((st) => ({
		t: st.t,
		left: Number((st.left * half).toFixed(2)),
		right: Number((st.right * half).toFixed(2))
	}))
}

/** Smoothly evaluates left & right half-widths at normalized position `t ∈ [0..1]`. */
export function evaluateWidthAtT(
	t: number,
	baseWidth: number,
	profile?: readonly VectorWidthStop[]
): { left: number; right: number } {
	const baseHalf = Math.max(0.25, baseWidth * 0.5)
	if (!profile || profile.length === 0) {
		return { left: baseHalf, right: baseHalf }
	}
	const sorted = [...profile].sort((a, b) => a.t - b.t)
	const clampedT = Math.max(0, Math.min(1, t))
	if (sorted.length === 1) {
		return { left: Math.max(0.15, sorted[0]!.left), right: Math.max(0.15, sorted[0]!.right) }
	}
	if (clampedT <= sorted[0]!.t) {
		return { left: Math.max(0.15, sorted[0]!.left), right: Math.max(0.15, sorted[0]!.right) }
	}
	const last = sorted[sorted.length - 1]!
	if (clampedT >= last.t) {
		return { left: Math.max(0.15, last.left), right: Math.max(0.15, last.right) }
	}
	for (let i = 0; i < sorted.length - 1; i++) {
		const a = sorted[i]!
		const b = sorted[i + 1]!
		if (clampedT >= a.t && clampedT <= b.t) {
			const span = Math.max(1e-5, b.t - a.t)
			const u = (clampedT - a.t) / span
			// Smoothstep cosine interpolation (C1 continuous across width handles!)
			const mu = 0.5 - 0.5 * Math.cos(u * Math.PI)
			return {
				left: Math.max(0.15, a.left + (b.left - a.left) * mu),
				right: Math.max(0.15, a.right + (b.right - a.right) * mu)
			}
		}
	}
	return { left: baseHalf, right: baseHalf }
}

/** Inserts or updates a width stop near `t` (snapping to existing stop within `mergeTol`). */
export function upsertWidthStop(
	existing: readonly VectorWidthStop[] | undefined,
	t: number,
	left: number,
	right: number,
	baseWidth: number,
	mergeTol = 0.035
): VectorWidthStop[] {
	const clampedT = Math.max(0, Math.min(1, Number(t.toFixed(4))))
	const safeL = Math.max(0.2, Math.min(240, Number(left.toFixed(2))))
	const safeR = Math.max(0.2, Math.min(240, Number(right.toFixed(2))))
	const baseHalf = Math.max(0.5, baseWidth * 0.5)
	const list =
		existing && existing.length > 0
			? existing.map((s) => ({ ...s }))
			: [
					{ t: 0, left: baseHalf, right: baseHalf },
					{ t: 1, left: baseHalf, right: baseHalf }
				]
	let foundIdx = -1
	let bestDt = mergeTol
	for (let i = 0; i < list.length; i++) {
		const dt = Math.abs(list[i]!.t - clampedT)
		if (dt < bestDt) {
			bestDt = dt
			foundIdx = i
		}
	}
	if (foundIdx >= 0) {
		list[foundIdx] = { t: list[foundIdx]!.t, left: safeL, right: safeR }
	} else {
		list.push({ t: clampedT, left: safeL, right: safeR })
	}
	return list.sort((a, b) => a.t - b.t)
}

/** Removes a width stop near `t` (keeping endpoints intact if removing leaves < 2 stops). */
export function removeWidthStopNear(
	existing: readonly VectorWidthStop[] | undefined,
	t: number,
	tol = 0.04
): VectorWidthStop[] | undefined {
	if (!existing || existing.length === 0) return undefined
	const filtered = existing.filter((s) => Math.abs(s.t - t) > tol)
	return filtered.length >= 2 ? filtered : undefined
}

/** Samples a `VectorSubPath` into an arc-length parameterized polyline preserving sharp corner flags. */
export function sampleSubPathWithArcLength(sp: VectorSubPath, maxSegLenPx = 3.5): SampledSubPath {
	const nodes = sp.nodes
	const n = nodes.length
	if (n < 2) {
		if (n === 1) {
			const p = nodes[0]!
			return {
				points: [{ x: p.x, y: p.y, s: 0, t: 0, tx: 1, ty: 0, nx: 0, ny: 1, isCorner: true }],
				closed: sp.closed,
				totalLength: 0
			}
		}
		return { points: [], closed: sp.closed, totalLength: 0 }
	}

	const raw: { x: number; y: number; isCorner: boolean }[] = []
	const segCount = sp.closed ? n : n - 1
	for (let i = 0; i < segCount; i++) {
		const a = nodes[i]!
		const b = nodes[(i + 1) % n]!
		const aIsCorner =
			a.kind === 'corner' || (Math.hypot(a.inX, a.inY) < 0.05 && Math.hypot(a.outX, a.outY) < 0.05)

		if (i === 0) {
			raw.push({ x: a.x, y: a.y, isCorner: aIsCorner })
		}

		if (isCurvedSegment(a, b)) {
			const p0 = { x: a.x, y: a.y }
			const p1 = { x: a.x + a.outX, y: a.y + a.outY }
			const p2 = { x: b.x + b.inX, y: b.y + b.inY }
			const p3 = { x: b.x, y: b.y }
			const chordEst =
				Math.hypot(p1.x - p0.x, p1.y - p0.y) +
				Math.hypot(p2.x - p1.x, p2.y - p1.y) +
				Math.hypot(p3.x - p2.x, p3.y - p2.y)
			const steps = Math.max(4, Math.min(72, Math.ceil(chordEst / Math.max(1, maxSegLenPx))))
			for (let k = 1; k <= steps; k++) {
				const pt = evalCubic(p0, p1, p2, p3, k / steps)
				const isEndAnchor = k === steps
				const bIsCorner =
					isEndAnchor &&
					(b.kind === 'corner' ||
						(Math.hypot(b.inX, b.inY) < 0.05 && Math.hypot(b.outX, b.outY) < 0.05))
				raw.push({ x: pt.x, y: pt.y, isCorner: bIsCorner })
			}
		} else {
			const bIsCorner =
				b.kind === 'corner' ||
				(Math.hypot(b.inX, b.inY) < 0.05 && Math.hypot(b.outX, b.outY) < 0.05)
			raw.push({ x: b.x, y: b.y, isCorner: bIsCorner })
		}
	}

	// Deduplicate near-coincident points while preserving corner flags
	const dedup: { x: number; y: number; isCorner: boolean }[] = []
	for (const p of raw) {
		const prev = dedup[dedup.length - 1]
		if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-3) {
			dedup.push(p)
		} else if (p.isCorner) {
			prev.isCorner = true
		}
	}
	if (sp.closed && dedup.length > 2) {
		const f = dedup[0]!
		const l = dedup[dedup.length - 1]!
		if (Math.hypot(f.x - l.x, f.y - l.y) <= 1e-3) {
			if (l.isCorner) f.isCorner = true
			dedup.pop()
		}
	}

	const m = dedup.length
	if (m < 2) {
		return { points: [], closed: sp.closed, totalLength: 0 }
	}

	// Cumulative arc length
	const sArr: number[] = [0]
	let totalLen = 0
	for (let i = 1; i < m; i++) {
		totalLen += Math.hypot(dedup[i]!.x - dedup[i - 1]!.x, dedup[i]!.y - dedup[i - 1]!.y)
		sArr.push(totalLen)
	}
	if (sp.closed) {
		totalLen += Math.hypot(dedup[0]!.x - dedup[m - 1]!.x, dedup[0]!.y - dedup[m - 1]!.y)
	}
	const safeTotal = Math.max(1e-5, totalLen)

	const points: SampledSpinePoint[] = []
	for (let i = 0; i < m; i++) {
		const prev = sp.closed ? dedup[(i - 1 + m) % m]! : dedup[Math.max(0, i - 1)]!
		const cur = dedup[i]!
		const next = sp.closed ? dedup[(i + 1) % m]! : dedup[Math.min(m - 1, i + 1)]!
		let tx = next.x - prev.x
		let ty = next.y - prev.y
		let len = Math.hypot(tx, ty)
		if (len < 1e-5) {
			tx = next.x - cur.x
			ty = next.y - cur.y
			len = Math.hypot(tx, ty)
		}
		if (len < 1e-5) {
			tx = 1
			ty = 0
		} else {
			tx /= len
			ty /= len
		}
		points.push({
			x: cur.x,
			y: cur.y,
			s: sArr[i]!,
			t: Math.min(1, sArr[i]! / safeTotal),
			tx,
			ty,
			nx: -ty,
			ny: tx,
			isCorner: cur.isCorner
		})
	}

	return { points, closed: sp.closed, totalLength: totalLen }
}

/** Projects a local-space point `(px, py)` onto the closest point along any subpath in `pathSpec`. */
export function projectPointOntoPath(
	pathSpec: VectorPathSpec,
	px: number,
	py: number
): PathProjectionResult | null {
	let best: PathProjectionResult | null = null
	for (let si = 0; si < pathSpec.subPaths.length; si++) {
		const sp = pathSpec.subPaths[si]!
		const sampled = sampleSubPathWithArcLength(sp, 3.0)
		const pts = sampled.points
		const m = pts.length
		if (m < 2 || sampled.totalLength <= 1e-4) continue
		const segCount = sampled.closed ? m : m - 1
		for (let i = 0; i < segCount; i++) {
			const a = pts[i]!
			const b = pts[(i + 1) % m]!
			const dx = b.x - a.x
			const dy = b.y - a.y
			const lenSq = dx * dx + dy * dy
			const u =
				lenSq > 1e-8 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / lenSq)) : 0
			const qx = a.x + dx * u
			const qy = a.y + dy * u
			const dist = Math.hypot(px - qx, py - qy)
			if (!best || dist < best.dist) {
				const segLen = Math.sqrt(lenSq)
				const tx = segLen > 1e-5 ? dx / segLen : a.tx
				const ty = segLen > 1e-5 ? dy / segLen : a.ty
				const sHere = a.s + segLen * u
				best = {
					subPathIndex: si,
					t: Math.max(0, Math.min(1, sHere / sampled.totalLength)),
					x: qx,
					y: qy,
					tx,
					ty,
					nx: -ty,
					ny: tx,
					dist,
					totalLength: sampled.totalLength
				}
			}
		}
	}
	return best
}

/** Evaluates position & Frenet frame at normalized arc-length `t ∈ [0..1]` on a sampled subpath. */
export function sampleSpineAtT(sampled: SampledSubPath, t: number): SampledSpinePoint | null {
	const pts = sampled.points
	const m = pts.length
	if (m === 0) return null
	if (m === 1 || sampled.totalLength <= 1e-5) return pts[0]!
	const targetS = Math.max(0, Math.min(sampled.totalLength, t * sampled.totalLength))
	const segCount = sampled.closed ? m : m - 1
	for (let i = 0; i < segCount; i++) {
		const a = pts[i]!
		const b = pts[(i + 1) % m]!
		const nextS = i === m - 1 ? sampled.totalLength : b.s
		if (targetS <= nextS + 1e-5 || i === segCount - 1) {
			const span = Math.max(1e-5, nextS - a.s)
			const u = Math.max(0, Math.min(1, (targetS - a.s) / span))
			const dx = b.x - a.x
			const dy = b.y - a.y
			const segLen = Math.hypot(dx, dy)
			const tx = segLen > 1e-5 ? dx / segLen : a.tx
			const ty = segLen > 1e-5 ? dy / segLen : a.ty
			return {
				x: a.x + dx * u,
				y: a.y + dy * u,
				s: targetS,
				t: Math.max(0, Math.min(1, t)),
				tx,
				ty,
				nx: -ty,
				ny: tx,
				isCorner: false
			}
		}
	}
	return pts[m - 1]!
}

// ---------------------------------------------------------------------------
// Signed Parallel Offset Polygon Builder (with Miter / Round / Bevel Joins)
// ---------------------------------------------------------------------------

function appendJoinArc(
	out: Vec2[],
	cx: number,
	cy: number,
	r: number,
	n1x: number,
	n1y: number,
	n2x: number,
	n2y: number,
	join: VectorStrokeJoin,
	miterLimit: number
): void {
	const absR = Math.abs(r)
	if (absR < 1e-4) {
		out.push({ x: cx, y: cy })
		return
	}
	const p1 = { x: cx + n1x * r, y: cy + n1y * r }
	const p2 = { x: cx + n2x * r, y: cy + n2y * r }
	const cross = n1x * n2y - n1y * n2x
	const dot = Math.max(-1, Math.min(1, n1x * n2x + n1y * n2y))
	// Reflex/outer turn check (in screen coords +Y down with outward normals on CW positive-area ring):
	// An outer corner has `cross * r > 0` (e.g., n1=(0,-1), n2=(1,0) => cross=+1, r>0 => outer corner!)
	const isOuter = cross * r > 1e-4
	if (!isOuter || dot > 0.996) {
		// Inner corner (or star tip under negative offset): intersect shifted lines cleanly
		const halfDot = 1 + dot
		if (halfDot > 0.08) {
			const bx = n1x + n2x
			const by = n1y + n2y
			const bLenSq = bx * bx + by * by
			if (bLenSq > 1e-5) {
				const scale = (2 * r) / bLenSq
				const miterDist = Math.hypot(bx * scale, by * scale)
				if (miterDist <= absR * Math.max(2.5, miterLimit)) {
					out.push({ x: cx + bx * scale, y: cy + by * scale })
					return
				}
			}
		}
		out.push(p1, p2)
		return
	}

	if (join === 'bevel') {
		out.push(p1, p2)
		return
	}

	if (join === 'miter') {
		const bx = n1x + n2x
		const by = n1y + n2y
		const bLenSq = bx * bx + by * by
		if (bLenSq > 1e-6) {
			const scale = (2 * r) / bLenSq
			const miterLen = Math.hypot(bx * scale, by * scale)
			if (miterLen <= absR * Math.max(1, miterLimit)) {
				out.push({ x: cx + bx * scale, y: cy + by * scale })
				return
			}
		}
		out.push(p1, p2)
		return
	}

	// Round join arc from p1 -> p2 around (cx, cy)
	const a1 = Math.atan2(p1.y - cy, p1.x - cx)
	let a2 = Math.atan2(p2.y - cy, p2.x - cx)
	let da = a2 - a1
	while (da > Math.PI) da -= Math.PI * 2
	while (da < -Math.PI) da += Math.PI * 2
	const steps = Math.max(2, Math.min(14, Math.ceil((Math.abs(da) * absR) / 3.5)))
	for (let i = 0; i <= steps; i++) {
		const ang = a1 + (da * i) / steps
		out.push({ x: cx + Math.cos(ang) * absR, y: cy + Math.sin(ang) * absR })
	}
}

function buildOffsetPolyFromRing(
	ring: readonly Vec2[],
	signedOffset: number,
	join: VectorStrokeJoin,
	miterLimit: number
): PolyRing {
	const n = ring.length
	if (n < 3) return []
	// Edge normals pointing OUTWARD for CW rings (positive signedArea in +Y down screen space):
	// For edge (dx, dy), right-hand normal (dy, -dx) points outward when signedArea > 0!
	const edgeNorms: Vec2[] = []
	for (let i = 0; i < n; i++) {
		const a = ring[i]!
		const b = ring[(i + 1) % n]!
		const dx = b.x - a.x
		const dy = b.y - a.y
		const len = Math.hypot(dx, dy)
		if (len > 1e-5) {
			edgeNorms.push({ x: dy / len, y: -dx / len })
		} else {
			edgeNorms.push({ x: 0, y: -1 })
		}
	}

	const out: Vec2[] = []
	for (let i = 0; i < n; i++) {
		const cur = ring[i]!
		const nPrev = edgeNorms[(i - 1 + n) % n]!
		const nNext = edgeNorms[i]!
		appendJoinArc(
			out,
			cur.x,
			cur.y,
			signedOffset,
			nPrev.x,
			nPrev.y,
			nNext.x,
			nNext.y,
			join,
			miterLimit
		)
	}
	return out
}

function distPointToRingBoundary(px: number, py: number, ring: readonly Vec2[]): number {
	let minDistSq = Infinity
	const n = ring.length
	for (let i = 0; i < n; i++) {
		const a = ring[i]!
		const b = ring[(i + 1) % n]!
		const dx = b.x - a.x
		const dy = b.y - a.y
		const lenSq = dx * dx + dy * dy
		const u =
			lenSq > 1e-8 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / lenSq)) : 0
		const qx = a.x + dx * u
		const qy = a.y + dy * u
		const dSq = (px - qx) ** 2 + (py - qy) ** 2
		if (dSq < minDistSq) minDistSq = dSq
	}
	return Math.sqrt(minDistSq)
}

function cleanSelfIntersectingOffsetRing(
	raw: PolyRing,
	origRing: readonly Vec2[],
	offsetPx: number
): PolyRing[] {
	if (raw.length < 3) return []
	const dedup: PolyRing = []
	for (const p of raw) {
		const prev = dedup[dedup.length - 1]
		if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.15) dedup.push(p)
	}
	if (dedup.length > 2) {
		const f = dedup[0]!
		const l = dedup[dedup.length - 1]!
		if (Math.hypot(f.x - l.x, f.y - l.y) <= 0.15) dedup.pop()
	}
	if (dedup.length < 3) return []

	// Split any self-intersections cleanly via planar arrangement and classify cells by exact boundary distance!
	const absOff = Math.abs(offsetPx)
	const arr = buildPlanarArrangement([
		{
			id: 'off',
			rings: [dedup],
			fillColor: '#000000',
			appearance: { fills: [], strokes: [] },
			strokeWidth: 0
		}
	])

	if (arr.cells.length > 0) {
		const keptCells: PolyRing[] = []
		for (const cell of arr.cells) {
			if (Math.abs(cell.area) < 4) continue
			const sx = cell.interiorPt.x
			const sy = cell.interiorPt.y
			if (offsetPx < 0) {
				// True inward offset cells lie strictly inside origRing at distance >= |offset| (eliminates star-tip bowties!)
				if (
					pointInRingEvenOdd(sx, sy, origRing) &&
					distPointToRingBoundary(sx, sy, origRing) >= absOff - 0.85
				) {
					keptCells.push(cell.outer)
				}
			} else {
				// Outward offset keeps all positive-area cells covered by the offset boundary
				if (
					pointInRingEvenOdd(sx, sy, origRing) ||
					distPointToRingBoundary(sx, sy, origRing) <= absOff + 1.5
				) {
					keptCells.push(cell.outer)
				}
			}
		}
		if (keptCells.length === 0) return []
		if (keptCells.length === 1) return keptCells
		let acc: PolyRing[] = [keptCells[0]!]
		for (let i = 1; i < keptCells.length; i++) {
			acc = booleanMultiRings(acc, [keptCells[i]!], 'unite')
		}
		return acc.filter((r) => Math.abs(signedPolyArea(r)) >= 4)
	}

	const cleaned = booleanMultiRings([dedup], [dedup], 'unite')
	if (cleaned.length === 0) return Math.abs(signedPolyArea(dedup)) > 4 ? [dedup] : []
	return cleaned.filter((r) => Math.abs(signedPolyArea(r)) >= 4)
}

function pointInRingEvenOdd(x: number, y: number, ring: readonly Vec2[]): boolean {
	let inside = false
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const xi = ring[i]!.x
		const yi = ring[i]!.y
		const xj = ring[j]!.x
		const yj = ring[j]!.y
		if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) {
			inside = !inside
		}
	}
	return inside
}

function shiftFittedSpecBackToLocal(fitted: {
	path: VectorPathSpec
	x: number
	y: number
}): VectorPathSpec {
	return {
		...fitted.path,
		subPaths: fitted.path.subPaths.map((sp) => ({
			...sp,
			nodes: sp.nodes.map((nd) => ({
				...nd,
				x: nd.x + fitted.x,
				y: nd.y + fitted.y
			}))
		}))
	}
}

/**
 * Offsets every closed subpath outward (`offsetPx > 0`) or inward (`offsetPx < 0`),
 * and expands open subpaths into rounded/mitered ribbons when `offsetPx > 0`.
 */
export function offsetVectorPath(
	pathSpec: VectorPathSpec,
	offsetPx: number,
	join: VectorStrokeJoin = 'round',
	miterLimit = 4
): VectorPathSpec {
	if (Math.abs(offsetPx) < 0.05) return structuredClone(pathSpec)

	const outRings: PolyRing[] = []
	for (const sp of pathSpec.subPaths) {
		const sampled = sampleSubPathWithArcLength(sp, 3.0)
		if (sampled.points.length < 2) continue

		if (sampled.closed && sampled.points.length >= 3) {
			const baseRing: Vec2[] = sampled.points.map((p) => ({ x: p.x, y: p.y }))
			const area = signedPolyArea(baseRing)
			// Normalize to positive-area CW (+Y down) so positive offset always expands outward!
			const oriented = area >= 0 ? baseRing : [...baseRing].reverse()
			const rawOffset = buildOffsetPolyFromRing(oriented, offsetPx, join, miterLimit)
			const cleaned = cleanSelfIntersectingOffsetRing(rawOffset, oriented, offsetPx)
			for (const r of cleaned) outRings.push(r)
		} else if (!sampled.closed && offsetPx > 0) {
			const ribbon = buildRibbonPolygonFromSpine(
				sampled,
				offsetPx * 2,
				undefined,
				'round',
				join,
				miterLimit
			)
			if (ribbon.length >= 3) outRings.push(ribbon)
		}
	}

	if (outRings.length === 0) {
		return { subPaths: [], fillRule: pathSpec.fillRule ?? 'evenodd' }
	}
	const fitted = ringsToFittedVectorPath(outRings, 0)
	if (!fitted) return { subPaths: [], fillRule: 'evenodd' }
	return shiftFittedSpecBackToLocal(fitted)
}

// ---------------------------------------------------------------------------
// Variable-Width & Uniform Ribbon Builder (Open & Closed Paths)
// ---------------------------------------------------------------------------

function buildRibbonPolygonFromSpine(
	sampled: SampledSubPath,
	baseWidth: number,
	widthProfile: readonly VectorWidthStop[] | undefined,
	cap: VectorStrokeEntry['cap'],
	join: VectorStrokeJoin,
	miterLimit: number,
	align: VectorStrokeEntry['align'] = 'center'
): PolyRing {
	const pts = sampled.points
	const m = pts.length
	if (m < 2) return []

	const leftPts: Vec2[] = []
	const rightPts: Vec2[] = []

	for (let i = 0; i < m; i++) {
		const p = pts[i]!
		const w = evaluateWidthAtT(p.t, baseWidth, widthProfile)
		let l = w.left
		let r = w.right
		if (align === 'inside') {
			r = 0
			l = w.left + w.right
		} else if (align === 'outside') {
			l = 0
			r = w.left + w.right
		}
		// Compute local miter correction at sharp corners
		let lScale = 1
		let rScale = 1
		let nx = p.nx
		let ny = p.ny
		if (i > 0 && i < m - 1) {
			const prev = pts[i - 1]!
			const next = pts[i + 1]!
			const d1x = p.x - prev.x
			const d1y = p.y - prev.y
			const d2x = next.x - p.x
			const d2y = next.y - p.y
			const len1 = Math.hypot(d1x, d1y)
			const len2 = Math.hypot(d2x, d2y)
			if (len1 > 1e-4 && len2 > 1e-4) {
				const n1x = -d1y / len1
				const n1y = d1x / len1
				const n2x = -d2y / len2
				const n2y = d2x / len2
				const bx = n1x + n2x
				const by = n1y + n2y
				const bLen = Math.hypot(bx, by)
				if (bLen > 1e-4) {
					nx = bx / bLen
					ny = by / bLen
					const cosHalf = nx * n1x + ny * n1y
					const miterFactor = cosHalf > 0.2 ? Math.min(miterLimit, 1 / cosHalf) : 1
					if (join === 'miter') {
						lScale = miterFactor
						rScale = miterFactor
					} else {
						lScale = Math.min(1.4, miterFactor)
						rScale = Math.min(1.4, miterFactor)
					}
				}
			}
		}
		leftPts.push({ x: p.x + nx * l * lScale, y: p.y + ny * l * lScale })
		rightPts.push({ x: p.x - nx * r * rScale, y: p.y - ny * r * rScale })
	}

	const poly: Vec2[] = []
	// Start cap
	const start = pts[0]!
	const sw = evaluateWidthAtT(start.t, baseWidth, widthProfile)
	const startR = Math.max(0.2, (sw.left + sw.right) * 0.5)
	if (cap === 'square') {
		poly.push({
			x: rightPts[0]!.x - start.tx * startR,
			y: rightPts[0]!.y - start.ty * startR
		})
		poly.push({
			x: leftPts[0]!.x - start.tx * startR,
			y: leftPts[0]!.y - start.ty * startR
		})
	} else if (cap === 'round' && startR > 0.6) {
		const baseAng = Math.atan2(-start.ny, -start.nx)
		const steps = Math.max(4, Math.min(12, Math.ceil(startR * 0.6)))
		for (let k = 0; k <= steps; k++) {
			const ang = baseAng - (Math.PI * k) / steps
			poly.push({
				x: start.x + Math.cos(ang) * startR,
				y: start.y + Math.sin(ang) * startR
			})
		}
	}

	for (const p of leftPts) poly.push(p)

	// End cap
	const end = pts[m - 1]!
	const ew = evaluateWidthAtT(end.t, baseWidth, widthProfile)
	const endR = Math.max(0.2, (ew.left + ew.right) * 0.5)
	if (cap === 'square') {
		poly.push({
			x: leftPts[m - 1]!.x + end.tx * endR,
			y: leftPts[m - 1]!.y + end.ty * endR
		})
		poly.push({
			x: rightPts[m - 1]!.x + end.tx * endR,
			y: rightPts[m - 1]!.y + end.ty * endR
		})
	} else if (cap === 'round' && endR > 0.6) {
		const baseAng = Math.atan2(end.ny, end.nx)
		const steps = Math.max(4, Math.min(12, Math.ceil(endR * 0.6)))
		for (let k = 0; k <= steps; k++) {
			const ang = baseAng - (Math.PI * k) / steps
			poly.push({
				x: end.x + Math.cos(ang) * endR,
				y: end.y + Math.sin(ang) * endR
			})
		}
	}

	for (let i = rightPts.length - 1; i >= 0; i--) poly.push(rightPts[i]!)
	return poly
}

// ---------------------------------------------------------------------------
// Corner-Aligned Dash Splitting (Symmetrical Dashes at Every Rectangle Corner!)
// ---------------------------------------------------------------------------

/**
 * Splits a subpath into dashed `VectorSubPath[]` segments.
 * When `alignToCorners` is true, each corner-to-corner span adjusts its dash/gap scale slightly
 * so every sharp corner lands cleanly centered on a dash — matching Illustrator's Corner Dash mode!
 */
export function buildDashedSubPaths(
	sp: VectorSubPath,
	dashArray: readonly number[],
	dashOffset = 0,
	alignToCorners = false
): VectorSubPath[] {
	const pattern = dashArray.filter((n) => Number.isFinite(n) && n > 0.2)
	if (pattern.length === 0) return [sp]
	const evenPattern = pattern.length % 2 === 1 ? [...pattern, ...pattern] : [...pattern]
	const sampled = sampleSubPathWithArcLength(sp, 2.5)
	const pts = sampled.points
	const m = pts.length
	if (m < 2 || sampled.totalLength < 0.5) return [sp]

	const sliceChainBetween = (
		chain: SampledSpinePoint[],
		sStart: number,
		sEnd: number
	): VectorSubPath | null => {
		const out: VectorAnchorNode[] = []
		const len = chain.length
		for (let i = 0; i < len - 1; i++) {
			const a = chain[i]!
			const b = chain[i + 1]!
			if (b.s < sStart - 1e-4) continue
			if (a.s > sEnd + 1e-4) break
			const segLen = Math.max(1e-5, b.s - a.s)
			const u0 = Math.max(0, Math.min(1, (sStart - a.s) / segLen))
			const u1 = Math.max(0, Math.min(1, (sEnd - a.s) / segLen))
			if (out.length === 0) {
				out.push(createCornerNode(a.x + (b.x - a.x) * u0, a.y + (b.y - a.y) * u0))
			}
			out.push(createCornerNode(a.x + (b.x - a.x) * u1, a.y + (b.y - a.y) * u1))
		}
		if (out.length < 2) return null
		return { id: makeId('dash'), closed: false, nodes: out }
	}

	const buildRunsForChain = (
		chain: SampledSpinePoint[],
		forceCornerFit: boolean
	): VectorSubPath[] => {
		if (chain.length < 2) return []
		// Re-zero s on this chain
		const local: SampledSpinePoint[] = []
		let acc = 0
		for (let i = 0; i < chain.length; i++) {
			const c = chain[i]!
			if (i > 0) acc += Math.hypot(c.x - chain[i - 1]!.x, c.y - chain[i - 1]!.y)
			local.push({ ...c, s: acc })
		}
		const spanLen = acc
		if (spanLen < 0.5) return []

		const dashLen = evenPattern[0]!
		const gapLen = evenPattern[1]!
		const cycle = evenPattern.reduce((a, b) => a + b, 0)
		const runs: VectorSubPath[] = []

		if (forceCornerFit && evenPattern.length === 2) {
			// Fit `k` full cycles + 1 final dash (`k * (dash + gap) + dash = spanLen`) so BOTH corners have symmetric full dashes!
			const k = Math.max(1, Math.round((spanLen - dashLen) / Math.max(1, dashLen + gapLen)))
			const scale = spanLen / (k * (dashLen + gapLen) + dashLen)
			const d = dashLen * scale
			const g = gapLen * scale
			let cur = 0
			for (let j = 0; j <= k; j++) {
				const seg = sliceChainBetween(local, cur, Math.min(spanLen, cur + d))
				if (seg) runs.push(seg)
				cur += d + g
			}
			return runs
		}

		// Standard continuous pattern walking with offset
		let pos = -(((dashOffset % cycle) + cycle) % cycle)
		let pIdx = 0
		while (pos < spanLen) {
			const step = evenPattern[pIdx % evenPattern.length]!
			const isDash = pIdx % 2 === 0
			if (isDash && pos + step > 0) {
				const s0 = Math.max(0, pos)
				const s1 = Math.min(spanLen, pos + step)
				if (s1 - s0 > 0.25) {
					const seg = sliceChainBetween(local, s0, s1)
					if (seg) runs.push(seg)
				}
			}
			pos += step
			pIdx++
		}
		return runs
	}

	const fullChain: SampledSpinePoint[] = sampled.closed
		? [...pts, { ...pts[0]!, s: sampled.totalLength }]
		: pts

	if (!alignToCorners) {
		return buildRunsForChain(fullChain, false)
	}

	// Split at sharp corner indices so each side fits symmetric dashes corner-to-corner!
	const cornerIndices: number[] = [0]
	for (let i = 1; i < fullChain.length - 1; i++) {
		if (fullChain[i]!.isCorner) cornerIndices.push(i)
	}
	cornerIndices.push(fullChain.length - 1)
	if (cornerIndices.length <= 2) {
		return buildRunsForChain(fullChain, true)
	}

	const result: VectorSubPath[] = []
	for (let c = 0; c < cornerIndices.length - 1; c++) {
		const slice = fullChain.slice(cornerIndices[c]!, cornerIndices[c + 1]! + 1)
		for (const r of buildRunsForChain(slice, true)) result.push(r)
	}
	return result
}

// ---------------------------------------------------------------------------
// Oriented Arrowhead / Endpoint Marker Geometry
// ---------------------------------------------------------------------------

/** Builds a closed local-space `VectorSubPath` marker oriented at `(tipX, tipY)` pointing along `(dirX, dirY)`. */
export function buildMarkerSubPath(
	tipX: number,
	tipY: number,
	dirX: number,
	dirY: number,
	kind: VectorMarkerKind,
	strokeWidth: number
): VectorSubPath | null {
	if (kind === 'none') return null
	const len = Math.hypot(dirX, dirY)
	const tx = len > 1e-5 ? dirX / len : 1
	const ty = len > 1e-5 ? dirY / len : 0
	const nx = -ty
	const ny = tx
	const sz = Math.max(6, strokeWidth * 2.8)
	const hw = sz * 0.48
	const mapPt = (along: number, across: number) =>
		createCornerNode(tipX + tx * along + nx * across, tipY + ty * along + ny * across)

	if (kind === 'arrow') {
		return {
			id: makeId('mkr'),
			closed: true,
			nodes: [mapPt(sz * 0.35, 0), mapPt(-sz * 0.65, hw), mapPt(-sz * 0.65, -hw)]
		}
	}
	if (kind === 'stealth') {
		return {
			id: makeId('mkr'),
			closed: true,
			nodes: [
				mapPt(sz * 0.45, 0),
				mapPt(-sz * 0.7, hw),
				mapPt(-sz * 0.42, 0),
				mapPt(-sz * 0.7, -hw)
			]
		}
	}
	if (kind === 'square') {
		const r = sz * 0.38
		return {
			id: makeId('mkr'),
			closed: true,
			nodes: [mapPt(r, r), mapPt(-r, r), mapPt(-r, -r), mapPt(r, -r)]
		}
	}
	if (kind === 'diamond') {
		const r = sz * 0.48
		return {
			id: makeId('mkr'),
			closed: true,
			nodes: [mapPt(r, 0), mapPt(0, r * 0.78), mapPt(-r, 0), mapPt(0, -r * 0.78)]
		}
	}
	if (kind === 'circle') {
		const r = sz * 0.38
		const k = 0.5522847498 * r
		const nodes: VectorAnchorNode[] = [
			{
				id: makeId('nd'),
				x: tipX + r,
				y: tipY,
				inX: 0,
				inY: -k,
				outX: 0,
				outY: k,
				kind: 'symmetric'
			},
			{
				id: makeId('nd'),
				x: tipX,
				y: tipY + r,
				inX: k,
				inY: 0,
				outX: -k,
				outY: 0,
				kind: 'symmetric'
			},
			{
				id: makeId('nd'),
				x: tipX - r,
				y: tipY,
				inX: 0,
				inY: k,
				outX: 0,
				outY: -k,
				kind: 'symmetric'
			},
			{
				id: makeId('nd'),
				x: tipX,
				y: tipY - r,
				inX: -k,
				inY: 0,
				outX: k,
				outY: 0,
				kind: 'symmetric'
			}
		]
		return { id: makeId('mkr'), closed: true, nodes }
	}
	return null
}

// ---------------------------------------------------------------------------
// Unified Vector Brushes (Calligraphic, Art, Pattern, Scatter)
// ---------------------------------------------------------------------------

function makeMotifRingAlongFrame(
	cx: number,
	cy: number,
	tx: number,
	ty: number,
	rx: number,
	ry: number,
	motif: VectorStrokeBrushSpec['motif'],
	rotOffsetRad = 0
): VectorSubPath {
	const cosR = Math.cos(rotOffsetRad)
	const sinR = Math.sin(rotOffsetRad)
	const fx = tx * cosR - ty * sinR
	const fy = tx * sinR + ty * cosR
	const nx = -fy
	const ny = fx
	const pt = (u: number, v: number) => createCornerNode(cx + fx * u + nx * v, cy + fy * u + ny * v)

	if (motif === 'leaf-vine') {
		return {
			id: makeId('vbr'),
			closed: true,
			nodes: [pt(-rx, 0), pt(-rx * 0.25, -ry * 0.95), pt(rx, 0), pt(-rx * 0.25, ry * 0.95)]
		}
	}
	if (motif === 'diamond-chain') {
		return {
			id: makeId('vbr'),
			closed: true,
			nodes: [pt(rx, 0), pt(0, ry), pt(-rx, 0), pt(0, -ry)]
		}
	}
	if (motif === 'scallop-border') {
		const nodes: VectorAnchorNode[] = []
		const segs = 8
		for (let i = 0; i <= segs; i++) {
			const ang = (Math.PI * i) / segs
			nodes.push(pt(Math.cos(ang) * rx, -Math.sin(ang) * ry))
		}
		return { id: makeId('vbr'), closed: true, nodes }
	}
	if (motif === 'stars-scatter') {
		const nodes: VectorAnchorNode[] = []
		const pts = 5
		for (let i = 0; i < pts * 2; i++) {
			const r = i % 2 === 0 ? rx : rx * 0.42
			const ang = (Math.PI * i) / pts - Math.PI * 0.5
			nodes.push(pt(Math.cos(ang) * r, Math.sin(ang) * r))
		}
		return { id: makeId('vbr'), closed: true, nodes }
	}
	// Default: crisp octagon/dot for dots-scatter
	const nodes: VectorAnchorNode[] = []
	for (let i = 0; i < 8; i++) {
		const ang = (Math.PI * 2 * i) / 8
		nodes.push(pt(Math.cos(ang) * rx, Math.sin(ang) * ry))
	}
	return { id: makeId('vbr'), closed: true, nodes }
}

/** Expands a Calligraphic, Art, Pattern, or Scatter vector brush along `pathSpec` into editable closed geometry. */
export function expandVectorBrushToPath(
	pathSpec: VectorPathSpec,
	stroke: VectorStrokeEntry
): VectorPathSpec {
	const brush = stroke.brush
	if (!brush || brush.kind === 'uniform') {
		return expandStrokeToPath(pathSpec, { ...stroke, brush: undefined })
	}

	const baseW = Math.max(1, stroke.width * (brush.scale ?? 1))
	const subPaths: VectorSubPath[] = []

	for (const sp of pathSpec.subPaths) {
		const sampled = sampleSubPathWithArcLength(sp, 2.5)
		if (sampled.points.length < 2 || sampled.totalLength < 0.5) continue

		if (brush.kind === 'calligraphic') {
			const nibRad = ((brush.angleDeg ?? 35) * Math.PI) / 180
			const roundness = Math.max(0.1, Math.min(1, brush.roundness ?? 0.25))
			const halfMax = baseW * 0.5
			const leftPts: Vec2[] = []
			const rightPts: Vec2[] = []
			for (const p of sampled.points) {
				const segAng = Math.atan2(p.ty, p.tx)
				const delta = segAng - nibRad
				const sinD = Math.sin(delta)
				const cosD = Math.cos(delta)
				// Projected half-width of an elliptical nib oriented at nibRad
				const halfW = halfMax * Math.sqrt(sinD * sinD + (roundness * cosD) ** 2)
				leftPts.push({ x: p.x + p.nx * halfW, y: p.y + p.ny * halfW })
				rightPts.push({ x: p.x - p.nx * halfW, y: p.y - p.ny * halfW })
			}
			const poly = [...leftPts, ...rightPts.reverse()]
			const fitted = ringsToFittedVectorPath([poly], 0)
			if (fitted) {
				for (const fs of shiftFittedSpecBackToLocal(fitted).subPaths) subPaths.push(fs)
			}
			continue
		}

		if (brush.kind === 'art') {
			const motif = brush.motif ?? 'tapered-ink'
			const leftPts: Vec2[] = []
			const rightPts: Vec2[] = []
			const half = baseW * 0.5
			for (let i = 0; i < sampled.points.length; i++) {
				const p = sampled.points[i]!
				const t = p.t
				let lw = half
				let rw = half
				if (motif === 'tapered-ink') {
					const env = Math.sin(Math.pow(t, 0.85) * Math.PI)
					const w = half * (0.08 + 1.3 * env)
					lw = w
					rw = w
				} else if (motif === 'brush-dry') {
					const env = Math.sin(t * Math.PI)
					const jagL = 0.72 + 0.55 * hash01(i * 2, brush.seed ?? 11)
					const jagR = 0.72 + 0.55 * hash01(i * 2 + 1, brush.seed ?? 29)
					lw = half * (0.15 + env * jagL)
					rw = half * (0.15 + env * jagR)
				} else if (motif === 'arrow-ribbon') {
					if (t > 0.82) {
						const u = (t - 0.82) / 0.18
						lw = half * 2.1 * (1 - u)
						rw = lw
					} else {
						lw = half * (0.35 + 0.5 * t)
						rw = lw
					}
				}
				leftPts.push({ x: p.x + p.nx * lw, y: p.y + p.ny * lw })
				rightPts.push({ x: p.x - p.nx * rw, y: p.y - p.ny * rw })
			}
			const poly = [...leftPts, ...rightPts.reverse()]
			if (poly.length >= 3) {
				const fitted = ringsToFittedVectorPath([poly], 0)
				if (fitted) {
					for (const fs of shiftFittedSpecBackToLocal(fitted).subPaths) subPaths.push(fs)
				}
			}
			continue
		}

		if (brush.kind === 'pattern' || brush.kind === 'scatter') {
			const step = Math.max(4, baseW * (brush.spacing ?? 1.8))
			const count = Math.max(2, Math.min(260, Math.floor(sampled.totalLength / step)))
			const seed = brush.seed ?? 17
			for (let i = 0; i <= count; i++) {
				const t = count > 0 ? i / count : 0
				const frame = sampleSpineAtT(sampled, t)
				if (!frame) continue
				const scatterOff =
					brush.kind === 'scatter'
						? (hash01(i * 3, seed) * 2 - 1) * baseW * (brush.scatter ?? 0.75)
						: 0
				const scaleMul = brush.kind === 'scatter' ? 0.55 + 0.85 * hash01(i * 3 + 1, seed) : 1
				const rotJitter =
					brush.kind === 'scatter'
						? ((hash01(i * 3 + 2, seed) * 2 - 1) * (brush.rotationJitterDeg ?? 30) * Math.PI) / 180
						: 0
				const cx = frame.x + frame.nx * scatterOff
				const cy = frame.y + frame.ny * scatterOff
				const rx = Math.max(1.5, baseW * 0.55 * scaleMul)
				const ry = Math.max(1.5, baseW * 0.42 * scaleMul)
				subPaths.push(
					makeMotifRingAlongFrame(cx, cy, frame.tx, frame.ty, rx, ry, brush.motif, rotJitter)
				)
			}
		}
	}

	return { subPaths, fillRule: 'nonzero' }
}

/** Returns true if a stroke needs geometric expansion instead of plain Canvas2D `ctx.stroke()`. */
export function strokeRequiresGeometricExpansion(stroke: VectorStrokeEntry): boolean {
	return Boolean(
		(stroke.widthProfile && stroke.widthProfile.length > 0) ||
		(stroke.brush && stroke.brush.kind !== 'uniform') ||
		(stroke.dashAlignToCorners && stroke.dashArray && stroke.dashArray.length > 0) ||
		(stroke.startMarker && stroke.startMarker !== 'none') ||
		(stroke.endMarker && stroke.endMarker !== 'none')
	)
}

/**
 * Expands any `VectorStrokeEntry` (uniform, inside/outside aligned, dashed, corner-aligned dashed,
 * variable-width ribbon, arrowheads, or vector brush) into an editable closed `VectorPathSpec`!
 */
export function expandStrokeToPath(
	pathSpec: VectorPathSpec,
	stroke: VectorStrokeEntry
): VectorPathSpec {
	if (!stroke.visible || stroke.width <= 0.05) {
		return { subPaths: [], fillRule: 'nonzero' }
	}
	if (stroke.brush && stroke.brush.kind !== 'uniform') {
		return expandVectorBrushToPath(pathSpec, stroke)
	}

	const outSubPaths: VectorSubPath[] = []
	const outRings: PolyRing[] = []
	const hasDash = Boolean(stroke.dashArray && stroke.dashArray.length > 0)
	const hasWidthProfile = Boolean(stroke.widthProfile && stroke.widthProfile.length > 0)

	for (const sp of pathSpec.subPaths) {
		const pieces = hasDash
			? buildDashedSubPaths(
					sp,
					stroke.dashArray!,
					stroke.dashOffset ?? 0,
					Boolean(stroke.dashAlignToCorners)
				)
			: [sp]

		for (const piece of pieces) {
			const sampled = sampleSubPathWithArcLength(piece, 2.5)
			if (sampled.points.length < 2) continue

			// Closed uniform stroke without variable-width profile -> outer ring + inner hole ring!
			if (sampled.closed && !hasWidthProfile && sampled.points.length >= 3) {
				const baseRing: Vec2[] = sampled.points.map((p) => ({ x: p.x, y: p.y }))
				const area = signedPolyArea(baseRing)
				const oriented = area >= 0 ? baseRing : [...baseRing].reverse()
				const half = stroke.width * 0.5
				const outerOff =
					stroke.align === 'outside' ? stroke.width : stroke.align === 'inside' ? 0 : half
				const innerOff =
					stroke.align === 'inside' ? -stroke.width : stroke.align === 'outside' ? 0 : -half

				const outerRings =
					outerOff > 0.05
						? cleanSelfIntersectingOffsetRing(
								buildOffsetPolyFromRing(oriented, outerOff, stroke.join, stroke.miterLimit),
								oriented,
								outerOff
							)
						: [oriented]
				const innerRings =
					innerOff < -0.05
						? cleanSelfIntersectingOffsetRing(
								buildOffsetPolyFromRing(oriented, innerOff, stroke.join, stroke.miterLimit),
								oriented,
								innerOff
							)
						: [oriented]
				const annular =
					innerRings.length > 0 ? booleanMultiRings(outerRings, innerRings, 'subtract') : outerRings
				for (const r of annular) outRings.push(r)
				continue
			}

			// Variable-width OR open path -> closed ribbon outline!
			const ribbonChain: SampledSubPath = sampled.closed
				? {
						...sampled,
						closed: false,
						points: [...sampled.points, { ...sampled.points[0]!, s: sampled.totalLength, t: 1 }]
					}
				: sampled
			const ribbon = buildRibbonPolygonFromSpine(
				ribbonChain,
				stroke.width,
				stroke.widthProfile,
				stroke.cap,
				stroke.join,
				stroke.miterLimit,
				stroke.align
			)
			if (ribbon.length >= 3) {
				const cleaned = cleanSelfIntersectingOffsetRing(ribbon, ribbon, 1)
				if (cleaned.length > 0) {
					for (const r of cleaned) outRings.push(r)
				} else {
					outRings.push(ribbon)
				}
			}
		}

		// Append start / end arrowheads on open (or closed start) subpaths
		if (
			(stroke.startMarker && stroke.startMarker !== 'none') ||
			(stroke.endMarker && stroke.endMarker !== 'none')
		) {
			const sampled = sampleSubPathWithArcLength(sp, 3.0)
			if (sampled.points.length >= 2) {
				if (stroke.startMarker && stroke.startMarker !== 'none') {
					const a = sampled.points[0]!
					const b = sampled.points[1]!
					const mkr = buildMarkerSubPath(
						a.x,
						a.y,
						a.x - b.x,
						a.y - b.y,
						stroke.startMarker,
						stroke.width
					)
					if (mkr) outSubPaths.push(mkr)
				}
				if (stroke.endMarker && stroke.endMarker !== 'none') {
					const a = sampled.points[sampled.points.length - 2]!
					const b = sampled.points[sampled.points.length - 1]!
					const mkr = buildMarkerSubPath(
						b.x,
						b.y,
						b.x - a.x,
						b.y - a.y,
						stroke.endMarker,
						stroke.width
					)
					if (mkr) outSubPaths.push(mkr)
				}
			}
		}
	}

	if (outRings.length > 0) {
		const fitted = ringsToFittedVectorPath(outRings, 0)
		if (fitted) {
			for (const sp of shiftFittedSpecBackToLocal(fitted).subPaths) {
				outSubPaths.push(sp)
			}
		}
	}

	return {
		subPaths: outSubPaths,
		fillRule: 'evenodd'
	}
}
