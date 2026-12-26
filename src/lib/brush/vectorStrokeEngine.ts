// Dedicated Editable Vector Brush Layer Engine (CSP / SAI Workflow)
// ------------------------------------------------------------------
// Description: Pure spline stroke model storing editable spine nodes + per-node
// pressure/widthScale + BrushPreset snapshot. Replays strokes through the EXACT
// same GpuBrushEngine (full .abr/grain/dual-brush/impasto parity!) and provides:
//   - Hit-testing along stroke spines
//   - Control-point node drag & Ramer-Douglas-Peucker simplification
//   - Smooth Width Pinch modulation (thicken / thin linework post-stroke)
//   - Vector Intersection Overshoot Eraser (slices dangling tails up to crossings!)
//   - One-click Brush Preset & Color swapping

import { makeId } from '../id'
import { hashRand01 } from './brushCurves'
import type { BrushPreset, InterpolatedDab, VectorBrushNode, VectorBrushStroke } from './brushTypes'
import { applyEndTaperToDabs, tiltDegreesToSpherical } from './strokeInput'

function distToSegSq(
	px: number,
	py: number,
	x0: number,
	y0: number,
	x1: number,
	y1: number
): { distSq: number; t: number } {
	const dx = x1 - x0
	const dy = y1 - y0
	const lenSq = dx * dx + dy * dy
	if (lenSq <= 1e-6) return { distSq: (px - x0) ** 2 + (py - y0) ** 2, t: 0 }
	const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / lenSq))
	const cx = x0 + dx * t
	const cy = y0 + dy * t
	return { distSq: (px - cx) ** 2 + (py - cy) ** 2, t }
}

/** Ramer-Douglas-Peucker stroke simplifier preserving node pressure/tilt/width metadata. */
export function simplifyVectorBrushNodes(
	nodes: readonly VectorBrushNode[],
	epsilon = 1.6
): VectorBrushNode[] {
	if (nodes.length <= 2) return nodes.map((n) => ({ ...n }))
	const epsSq = epsilon * epsilon

	let maxDistSq = -1
	let splitIdx = 0
	const first = nodes[0]!
	const last = nodes[nodes.length - 1]!

	for (let i = 1; i < nodes.length - 1; i++) {
		const n = nodes[i]!
		const { distSq } = distToSegSq(n.x, n.y, first.x, first.y, last.x, last.y)
		if (distSq > maxDistSq) {
			maxDistSq = distSq
			splitIdx = i
		}
	}

	if (maxDistSq > epsSq) {
		const left = simplifyVectorBrushNodes(nodes.slice(0, splitIdx + 1), epsilon)
		const right = simplifyVectorBrushNodes(nodes.slice(splitIdx), epsilon)
		return [...left.slice(0, -1), ...right]
	}
	return [{ ...first }, { ...last }]
}

/** Creates a finalized VectorBrushStroke from raw recorded nodes and active preset snapshot. */
export function createVectorBrushStroke(
	nodes: readonly VectorBrushNode[],
	color: string,
	preset: BrushPreset,
	opts?: { bgColor?: string; erase?: boolean; seed?: number; simplifyEpsilon?: number }
): VectorBrushStroke {
	const cleanNodes =
		nodes.length > 3 && (opts?.simplifyEpsilon ?? 1.2) > 0
			? simplifyVectorBrushNodes(nodes, opts?.simplifyEpsilon ?? 1.2)
			: nodes.map((n) => ({ ...n }))
	return {
		id: makeId('vstroke'),
		nodes: cleanNodes,
		color,
		bgColor: opts?.bgColor,
		preset,
		erase: opts?.erase,
		seed: opts?.seed ?? Math.floor(Math.random() * 100000),
		createdAt: Date.now()
	}
}

/** Expands a VectorBrushStroke into evenly spaced GPU-ready InterpolatedDabs (with Taper!). */
export function buildDabsFromVectorStroke(stroke: VectorBrushStroke): InterpolatedDab[] {
	const nodes = stroke.nodes
	if (nodes.length === 0) return []
	const preset = stroke.preset
	const baseSize = Math.max(1, preset.tip.size)
	const stepDist = Math.max(
		baseSize <= 4 ? 0.5 : 0.75,
		baseSize * Math.max(0.03, preset.tip.spacing)
	)

	if (nodes.length === 1) {
		const n = nodes[0]!
		const { tilt, azimuth } = tiltDegreesToSpherical(n.tiltX, n.tiltY)
		return [
			{
				x: n.x,
				y: n.y,
				pressure: Math.max(0.05, Math.min(1, n.pressure * n.widthScale)),
				tilt,
				azimuth,
				barrel: n.barrel,
				direction: 0,
				velocity: 0.4,
				distance: 0,
				startTaperFactor: 1,
				endTaperFactor: 1,
				randSeed: hashRand01(1, stroke.seed),
				index: 0
			}
		]
	}

	const catmull = (a: number, b: number, c: number, d: number, t: number) => {
		const t2 = t * t
		const t3 = t2 * t
		return (
			0.5 *
			(2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)
		)
	}

	const dabs: InterpolatedDab[] = []
	let totalDist = 0
	let carry = 0
	let idx = 0
	const startLen = Math.max(0, preset.stabilization.taperStartLength)
	const minS = Math.max(0, Math.min(1, preset.stabilization.taperMinSize))

	const pushDab = (
		x: number,
		y: number,
		p: number,
		tx: number,
		ty: number,
		barrel: number,
		dir: number
	) => {
		const { tilt, azimuth } = tiltDegreesToSpherical(tx, ty)
		let startFactor = 1
		if (startLen > 0.5 && totalDist < startLen) {
			const u = Math.max(0, Math.min(1, totalDist / startLen))
			startFactor = minS + (1 - minS) * (1 - (1 - u) * (1 - u))
		}
		dabs.push({
			x,
			y,
			pressure: Math.max(0.02, Math.min(2.5, p)),
			tilt,
			azimuth,
			barrel,
			direction: dir,
			velocity: 0.5,
			distance: totalDist,
			startTaperFactor: startFactor,
			endTaperFactor: 1,
			randSeed: hashRand01(idx + 1, stroke.seed),
			index: idx++
		})
	}

	const first = nodes[0]!
	pushDab(
		first.x,
		first.y,
		first.pressure * first.widthScale,
		first.tiltX,
		first.tiltY,
		first.barrel,
		0
	)

	for (let i = 0; i < nodes.length - 1; i++) {
		const p0 = nodes[Math.max(0, i - 1)]!
		const p1 = nodes[i]!
		const p2 = nodes[i + 1]!
		const p3 = nodes[Math.min(nodes.length - 1, i + 2)]!
		const chord = Math.hypot(p2.x - p1.x, p2.y - p1.y)
		const subSteps = Math.max(2, Math.min(24, Math.ceil(chord / 2.5)))
		let px = p1.x
		let py = p1.y
		for (let s = 1; s <= subSteps; s++) {
			const t = s / subSteps
			const x = catmull(p0.x, p1.x, p2.x, p3.x, t)
			const y = catmull(p0.y, p1.y, p2.y, p3.y, t)
			const dx = x - px
			const dy = y - py
			const d = Math.hypot(dx, dy)
			if (d < 1e-4) continue
			const dir = Math.atan2(dy, dx)
			const effP = Math.max(
				0.02,
				catmull(
					p0.pressure * p0.widthScale,
					p1.pressure * p1.widthScale,
					p2.pressure * p2.widthScale,
					p3.pressure * p3.widthScale,
					t
				)
			)
			const tx = catmull(p0.tiltX, p1.tiltX, p2.tiltX, p3.tiltX, t)
			const ty = catmull(p0.tiltY, p1.tiltY, p2.tiltY, p3.tiltY, t)
			const br = p1.barrel + (p2.barrel - p1.barrel) * t

			let rem = stepDist - carry
			if (rem <= 0) rem = stepDist
			let cursor = 0
			while (cursor + rem <= d) {
				cursor += rem
				const f = cursor / d
				totalDist += stepDist
				pushDab(px + dx * f, py + dy * f, effP, tx, ty, br, dir)
				rem = stepDist
				carry = 0
			}
			carry += d - cursor
			px = x
			py = y
		}
	}

	return applyEndTaperToDabs(dabs, preset.stabilization.taperEndLength, minS)
}

/** Hit-tests the closest VectorBrushStroke segment to `(x, y)` within `tolerance`. */
export function hitTestVectorBrushStroke(
	strokes: readonly VectorBrushStroke[],
	x: number,
	y: number,
	tolerance = 10
): { strokeId: string; segmentIndex: number; nodeIndex: number; dist: number } | null {
	let best: { strokeId: string; segmentIndex: number; nodeIndex: number; dist: number } | null =
		null
	const tolSq = tolerance * tolerance

	for (let si = strokes.length - 1; si >= 0; si--) {
		const st = strokes[si]!
		for (let i = 0; i < st.nodes.length - 1; i++) {
			const a = st.nodes[i]!
			const b = st.nodes[i + 1]!
			const { distSq, t } = distToSegSq(x, y, a.x, a.y, b.x, b.y)
			if (distSq <= tolSq) {
				const dist = Math.sqrt(distSq)
				if (!best || dist < best.dist) {
					best = {
						strokeId: st.id,
						segmentIndex: i,
						nodeIndex: t < 0.5 ? i : i + 1,
						dist
					}
				}
			}
		}
	}
	return best
}

/**
 * Smoothly thickens or thins vector stroke nodes inside `radius` around `(cx, cy)`.
 * Positive `delta` thickens; negative `delta` pinches thinner (CSP Width Adjust tool).
 */
export function pinchVectorStrokeWidth(
	strokes: readonly VectorBrushStroke[],
	cx: number,
	cy: number,
	radius: number,
	delta: number
): VectorBrushStroke[] {
	const r = Math.max(4, radius)
	return strokes.map((st) => {
		let touched = false
		const nextNodes = st.nodes.map((n) => {
			const d = Math.hypot(n.x - cx, n.y - cy)
			if (d >= r) return n
			touched = true
			const falloff = Math.cos((d / r) * Math.PI * 0.5)
			const nextScale = Math.max(0.12, Math.min(4, n.widthScale + delta * falloff))
			return { ...n, widthScale: nextScale }
		})
		return touched ? { ...st, nodes: nextNodes } : st
	})
}

function segmentIntersect(
	ax: number,
	ay: number,
	bx: number,
	by: number,
	cx: number,
	cy: number,
	dx: number,
	dy: number
): { t: number; u: number; x: number; y: number } | null {
	const rX = bx - ax
	const rY = by - ay
	const sX = dx - cx
	const sY = dy - cy
	const denom = rX * sY - rY * sX
	if (Math.abs(denom) < 1e-6) return null
	const qpx = cx - ax
	const qpy = cy - ay
	const t = (qpx * sY - qpy * sX) / denom
	const u = (qpx * rY - qpy * rX) / denom
	if (t >= 0.001 && t <= 0.999 && u >= 0.001 && u <= 0.999) {
		return { t, u, x: ax + t * rX, y: ay + t * rY }
	}
	return null
}

function interpolateNode(a: VectorBrushNode, b: VectorBrushNode, t: number): VectorBrushNode {
	return {
		x: a.x + (b.x - a.x) * t,
		y: a.y + (b.y - a.y) * t,
		pressure: a.pressure + (b.pressure - a.pressure) * t,
		tiltX: a.tiltX + (b.tiltX - a.tiltX) * t,
		tiltY: a.tiltY + (b.tiltY - a.tiltY) * t,
		barrel: a.barrel + (b.barrel - a.barrel) * t,
		widthScale: a.widthScale + (b.widthScale - a.widthScale) * t
	}
}

/**
 * CSP/SAI Vector Intersection Overshoot Eraser:
 * Finds the stroke segment touched at `(x, y)` and cleanly erases ONLY the section
 * between the two nearest intersections with other strokes (or stroke endpoint!).
 */
export function eraseVectorStrokeToIntersection(
	strokes: readonly VectorBrushStroke[],
	x: number,
	y: number,
	tolerance = 14
): VectorBrushStroke[] {
	const hit = hitTestVectorBrushStroke(strokes, x, y, tolerance)
	if (!hit) return [...strokes]

	const target = strokes.find((s) => s.id === hit.strokeId)
	if (!target || target.nodes.length < 2) return strokes.filter((s) => s.id !== hit.strokeId)

	// Measure cumulative arc-length parameterization on target stroke
	const arc: number[] = [0]
	for (let i = 0; i < target.nodes.length - 1; i++) {
		const a = target.nodes[i]!
		const b = target.nodes[i + 1]!
		arc.push(arc[i]! + Math.hypot(b.x - a.x, b.y - a.y))
	}
	const totalLen = arc[arc.length - 1]!
	const hitSegStart = target.nodes[hit.segmentIndex]!
	const hitSegEnd = target.nodes[hit.segmentIndex + 1]!
	const { t: hitSegT } = distToSegSq(x, y, hitSegStart.x, hitSegStart.y, hitSegEnd.x, hitSegEnd.y)
	const hitArc =
		arc[hit.segmentIndex]! + hitSegT * (arc[hit.segmentIndex + 1]! - arc[hit.segmentIndex]!)

	// Collect all intersection arc positions against other strokes
	const cuts: number[] = []
	for (const other of strokes) {
		if (other.id === target.id || other.nodes.length < 2) continue
		for (let i = 0; i < target.nodes.length - 1; i++) {
			const a = target.nodes[i]!
			const b = target.nodes[i + 1]!
			for (let j = 0; j < other.nodes.length - 1; j++) {
				const c = other.nodes[j]!
				const d = other.nodes[j + 1]!
				const inter = segmentIntersect(a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y)
				if (inter) {
					const pos = arc[i]! + inter.t * (arc[i + 1]! - arc[i]!)
					cuts.push(pos)
				}
			}
		}
	}

	if (cuts.length === 0) {
		// No intersections -> remove entire stroke
		return strokes.filter((s) => s.id !== target.id)
	}

	let prevCut = 0
	let nextCut = totalLen
	for (const c of cuts) {
		if (c < hitArc && c > prevCut) prevCut = c
		if (c > hitArc && c < nextCut) nextCut = c
	}

	const sliceRange = (sArc: number, eArc: number): VectorBrushNode[] => {
		if (eArc - sArc < 1) return []
		const out: VectorBrushNode[] = []
		const sampleAt = (pos: number): VectorBrushNode => {
			for (let i = 0; i < arc.length - 1; i++) {
				if (pos >= arc[i]! && pos <= arc[i + 1]!) {
					const segL = Math.max(1e-5, arc[i + 1]! - arc[i]!)
					return interpolateNode(target.nodes[i]!, target.nodes[i + 1]!, (pos - arc[i]!) / segL)
				}
			}
			return { ...target.nodes[target.nodes.length - 1]! }
		}
		out.push(sampleAt(sArc))
		for (let i = 1; i < target.nodes.length - 1; i++) {
			if (arc[i]! > sArc + 0.5 && arc[i]! < eArc - 0.5) out.push({ ...target.nodes[i]! })
		}
		out.push(sampleAt(eArc))
		return out
	}

	const pieces: VectorBrushStroke[] = []
	const beforeNodes = sliceRange(0, prevCut)
	const afterNodes = sliceRange(nextCut, totalLen)
	if (beforeNodes.length >= 2) {
		pieces.push({ ...target, id: makeId('vstroke'), nodes: beforeNodes })
	}
	if (afterNodes.length >= 2) {
		pieces.push({ ...target, id: makeId('vstroke'), nodes: afterNodes })
	}

	const next: VectorBrushStroke[] = []
	for (const s of strokes) {
		if (s.id === target.id) {
			next.push(...pieces)
		} else {
			next.push(s)
		}
	}
	return next
}

/** One-click brush preset or color swap across one or all strokes on a Vector Brush Layer. */
export function swapVectorStrokeStyle(
	strokes: readonly VectorBrushStroke[],
	strokeId: string | null,
	patch: { preset?: BrushPreset; color?: string }
): VectorBrushStroke[] {
	return strokes.map((s) => {
		if (strokeId && s.id !== strokeId) return s
		return {
			...s,
			...(patch.preset ? { preset: patch.preset } : {}),
			...(patch.color ? { color: patch.color } : {})
		}
	})
}
