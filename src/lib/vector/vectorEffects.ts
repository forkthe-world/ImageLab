// Non-Destructive Live Vector Geometry Effects
// --------------------------------------------
// Description: Pure-TS procedural path modifiers evaluated non-destructively inside
// VectorAppearance.effects (Offset Path, Zig Zag, Pucker & Bloat, Roughen, Twist,
// and Transform Copy) while preserving original base anchors in Outline View (Ctrl+Y).

import { makeId } from '../id'
import type { VectorAnchorNode, VectorPathSpec, VectorSubPath } from '../types'
import { createCornerNode, isCurvedSegment } from '../vectorPath'
import {
	computePathTightBounds,
	computeVectorNodeBounds,
	evalCubic,
	splitCubic,
	type RectBounds
} from './bezierMath'
import { evaluateVectorBlendGroup } from './blendEngine'
import { computeGradientMeshBounds } from './gradientMesh'
import { offsetVectorPath } from './strokeExpander'
import { computeRepeatExpandedBounds } from './warpAndRepeat'
import type { VectorEffectEntry, VectorEffectKind, VectorNode, VectorScene } from './vectorTypes'

function hashSigned(index: number, seed: number): number {
	const v = Math.sin((index + 1) * 91.3458 + seed * 47.193) * 43758.5453123
	return (v - Math.floor(v)) * 2 - 1
}

export function createDefaultVectorEffect(kind: VectorEffectKind): VectorEffectEntry {
	const id = makeId('vfx')
	switch (kind) {
		case 'offset-path':
			return { id, kind, enabled: true, offsetPx: 12, join: 'round', miterLimit: 4 }
		case 'zig-zag':
			return { id, kind, enabled: true, sizePx: 10, detail: 4, smooth: false }
		case 'pucker-bloat':
			return { id, kind, enabled: true, amountPct: 45 }
		case 'roughen':
			return { id, kind, enabled: true, sizePx: 6, detail: 4, smooth: true, seed: 13 }
		case 'twist':
			return { id, kind, enabled: true, angleDeg: 60 }
		case 'transform-copy':
			return {
				id,
				kind,
				enabled: true,
				copies: 3,
				moveX: 18,
				moveY: 12,
				scalePct: 92,
				rotateDeg: 8
			}
	}
}

function getPathCenter(spec: VectorPathSpec): { cx: number; cy: number; radius: number } {
	const b = computePathTightBounds(spec)
	if (!b) return { cx: 0, cy: 0, radius: 1 }
	const cx = (b.minX + b.maxX) * 0.5
	const cy = (b.minY + b.maxY) * 0.5
	const radius = Math.max(1, Math.hypot(b.maxX - b.minX, b.maxY - b.minY) * 0.5)
	return { cx, cy, radius }
}

function subdivideSubPathUniform(sp: VectorSubPath, cutsPerSeg: number): VectorSubPath {
	const n = sp.nodes.length
	if (n < 2 || cutsPerSeg <= 1) return sp
	const segCount = sp.closed ? n : n - 1
	const out: VectorAnchorNode[] = []

	for (let i = 0; i < segCount; i++) {
		const a = sp.nodes[i]!
		const b = sp.nodes[(i + 1) % n]!
		let curP0 = { x: a.x, y: a.y }
		let curP1 = { x: a.x + a.outX, y: a.y + a.outY }
		let curP2 = { x: b.x + b.inX, y: b.y + b.inY }
		const endP3 = { x: b.x, y: b.y }
		const curved = isCurvedSegment(a, b)

		if (i === 0) {
			out.push({ ...a, id: makeId('nd'), outX: 0, outY: 0 })
		}

		for (let step = 0; step < cutsPerSeg; step++) {
			const remain = cutsPerSeg - step
			if (remain === 1) {
				const prev = out[out.length - 1]!
				if (curved) {
					prev.outX = curP1.x - prev.x
					prev.outY = curP1.y - prev.y
				}
				if (i === segCount - 1 && sp.closed) {
					const first = out[0]!
					if (curved) {
						first.inX = curP2.x - first.x
						first.inY = curP2.y - first.y
					}
				} else {
					out.push({
						id: makeId('nd'),
						x: endP3.x,
						y: endP3.y,
						inX: curved ? curP2.x - endP3.x : 0,
						inY: curved ? curP2.y - endP3.y : 0,
						outX: 0,
						outY: 0,
						kind: b.kind
					})
				}
			} else {
				const frac = 1 / remain
				if (curved) {
					const { left, right } = splitCubic(curP0, curP1, curP2, endP3, frac)
					const prev = out[out.length - 1]!
					prev.outX = left[1].x - prev.x
					prev.outY = left[1].y - prev.y
					out.push({
						id: makeId('nd'),
						x: left[3].x,
						y: left[3].y,
						inX: left[2].x - left[3].x,
						inY: left[2].y - left[3].y,
						outX: 0,
						outY: 0,
						kind: 'smooth'
					})
					curP0 = right[0]
					curP1 = right[1]
					curP2 = right[2]
				} else {
					const mx = curP0.x + (endP3.x - curP0.x) * frac
					const my = curP0.y + (endP3.y - curP0.y) * frac
					out.push(createCornerNode(mx, my))
					curP0 = { x: mx, y: my }
				}
			}
		}
	}
	return { ...sp, id: makeId('sub'), nodes: out }
}

function catmullRomSmoothNodes(
	pts: { x: number; y: number }[],
	closed: boolean
): VectorAnchorNode[] {
	const n = pts.length
	if (n < 2) return pts.map((p) => createCornerNode(p.x, p.y))
	const out: VectorAnchorNode[] = []
	for (let i = 0; i < n; i++) {
		const prev = closed ? pts[(i - 1 + n) % n]! : pts[Math.max(0, i - 1)]!
		const cur = pts[i]!
		const next = closed ? pts[(i + 1) % n]! : pts[Math.min(n - 1, i + 1)]!
		const tx = (next.x - prev.x) / 6
		const ty = (next.y - prev.y) / 6
		out.push({
			id: makeId('nd'),
			x: cur.x,
			y: cur.y,
			inX: !closed && i === 0 ? 0 : -tx,
			inY: !closed && i === 0 ? 0 : -ty,
			outX: !closed && i === n - 1 ? 0 : tx,
			outY: !closed && i === n - 1 ? 0 : ty,
			kind: 'smooth'
		})
	}
	return out
}

function applyZigZag(spec: VectorPathSpec, fx: VectorEffectEntry): VectorPathSpec {
	const amp = Math.max(0, fx.sizePx ?? 10)
	if (amp < 0.05) return spec
	const ridges = Math.max(1, Math.min(24, Math.round(fx.detail ?? 4)))
	const smooth = Boolean(fx.smooth)

	const subPaths: VectorSubPath[] = spec.subPaths.map((sp) => {
		const n = sp.nodes.length
		if (n < 2) return sp
		const segCount = sp.closed ? n : n - 1
		const pts: { x: number; y: number }[] = []
		let parity = 1

		for (let i = 0; i < segCount; i++) {
			const a = sp.nodes[i]!
			const b = sp.nodes[(i + 1) % n]!
			const p0 = { x: a.x, y: a.y }
			const p1 = { x: a.x + a.outX, y: a.y + a.outY }
			const p2 = { x: b.x + b.inX, y: b.y + b.inY }
			const p3 = { x: b.x, y: b.y }
			const curved = isCurvedSegment(a, b)
			const subSteps = ridges * 2

			for (let s = 0; s < subSteps; s++) {
				const t = s / subSteps
				const tNext = Math.min(1, (s + 0.25) / subSteps)
				const pos = curved
					? evalCubic(p0, p1, p2, p3, t)
					: { x: p0.x + (p3.x - p0.x) * t, y: p0.y + (p3.y - p0.y) * t }
				const ahead = curved
					? evalCubic(p0, p1, p2, p3, tNext)
					: { x: p0.x + (p3.x - p0.x) * tNext, y: p0.y + (p3.y - p0.y) * tNext }
				const dx = ahead.x - pos.x
				const dy = ahead.y - pos.y
				const len = Math.hypot(dx, dy)
				const nx = len > 1e-5 ? -dy / len : 0
				const ny = len > 1e-5 ? dx / len : -1
				const offset = s === 0 && !sp.closed && i === 0 ? 0 : parity * amp
				pts.push({ x: pos.x + nx * offset, y: pos.y + ny * offset })
				parity = -parity
			}
		}
		if (!sp.closed) {
			const last = sp.nodes[n - 1]!
			pts.push({ x: last.x, y: last.y })
		}

		return {
			...sp,
			id: makeId('zz'),
			nodes: smooth
				? catmullRomSmoothNodes(pts, sp.closed)
				: pts.map((p) => createCornerNode(p.x, p.y))
		}
	})

	return { ...spec, subPaths }
}

function applyPuckerBloat(spec: VectorPathSpec, fx: VectorEffectEntry): VectorPathSpec {
	const pct = Math.max(-150, Math.min(150, fx.amountPct ?? 45)) / 100
	if (Math.abs(pct) < 1e-4) return spec
	const { cx, cy } = getPathCenter(spec)

	// Illustrator Pucker & Bloat:
	// Anchors move toward center by `pct * 0.5` (bloat > 0 pulls anchors inward while handles puff outward into petals!)
	// Handles push outward (or inward for pucker < 0) around the center!
	const subPaths: VectorSubPath[] = spec.subPaths.map((sp) => {
		const n = sp.nodes.length
		if (n < 2) return sp
		const nodes: VectorAnchorNode[] = sp.nodes.map((nd, idx) => {
			const prev = sp.nodes[(idx - 1 + n) % n]!
			const next = sp.nodes[(idx + 1) % n]!
			// Ensure straight edges get virtual 1/3 tangent handles so polygons bloom into flowers too!
			const hasIn = Math.hypot(nd.inX, nd.inY) > 0.05
			const hasOut = Math.hypot(nd.outX, nd.outY) > 0.05
			const baseInX = hasIn ? nd.x + nd.inX : nd.x + (prev.x - nd.x) / 3
			const baseInY = hasIn ? nd.y + nd.inY : nd.y + (prev.y - nd.y) / 3
			const baseOutX = hasOut ? nd.x + nd.outX : nd.x + (next.x - nd.x) / 3
			const baseOutY = hasOut ? nd.y + nd.outY : nd.y + (next.y - nd.y) / 3

			const ax = nd.x + (cx - nd.x) * pct * 0.45
			const ay = nd.y + (cy - nd.y) * pct * 0.45
			const inWorldX = baseInX + (baseInX - cx) * pct * 0.95
			const inWorldY = baseInY + (baseInY - cy) * pct * 0.95
			const outWorldX = baseOutX + (baseOutX - cx) * pct * 0.95
			const outWorldY = baseOutY + (baseOutY - cy) * pct * 0.95

			return {
				...nd,
				id: makeId('nd'),
				x: ax,
				y: ay,
				inX: !sp.closed && idx === 0 ? 0 : inWorldX - ax,
				inY: !sp.closed && idx === 0 ? 0 : inWorldY - ay,
				outX: !sp.closed && idx === n - 1 ? 0 : outWorldX - ax,
				outY: !sp.closed && idx === n - 1 ? 0 : outWorldY - ay,
				kind: 'corner'
			}
		})
		return { ...sp, id: makeId('pb'), nodes }
	})

	return { ...spec, subPaths }
}

function applyRoughen(spec: VectorPathSpec, fx: VectorEffectEntry): VectorPathSpec {
	const amp = Math.max(0, fx.sizePx ?? 6)
	if (amp < 0.05) return spec
	const cuts = Math.max(1, Math.min(16, Math.round(fx.detail ?? 4)))
	const smooth = fx.smooth !== false
	const seed = fx.seed ?? 13

	const subPaths: VectorSubPath[] = spec.subPaths.map((sp, spIdx) => {
		const sub = subdivideSubPathUniform(sp, cuts)
		const pts = sub.nodes.map((nd, idx) => {
			const jx = hashSigned(spIdx * 997 + idx * 2, seed) * amp
			const jy = hashSigned(spIdx * 997 + idx * 2 + 1, seed) * amp
			return { x: nd.x + jx, y: nd.y + jy }
		})
		return {
			...sub,
			id: makeId('rg'),
			nodes: smooth
				? catmullRomSmoothNodes(pts, sp.closed)
				: pts.map((p) => createCornerNode(p.x, p.y))
		}
	})

	return { ...spec, subPaths }
}

function applyTwist(spec: VectorPathSpec, fx: VectorEffectEntry): VectorPathSpec {
	const maxDeg = fx.angleDeg ?? 60
	if (Math.abs(maxDeg) < 0.1) return spec
	const { cx, cy, radius } = getPathCenter(spec)
	const maxRad = (maxDeg * Math.PI) / 180

	const swirl = (x: number, y: number): { x: number; y: number } => {
		const dx = x - cx
		const dy = y - cy
		const r = Math.hypot(dx, dy)
		const frac = Math.min(1.5, r / radius)
		const ang = maxRad * frac
		const c = Math.cos(ang)
		const s = Math.sin(ang)
		return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c }
	}

	const subPaths: VectorSubPath[] = spec.subPaths.map((sp) => {
		const sub = subdivideSubPathUniform(sp, 3)
		const nodes: VectorAnchorNode[] = sub.nodes.map((nd) => {
			const p = swirl(nd.x, nd.y)
			const pi = swirl(nd.x + nd.inX, nd.y + nd.inY)
			const po = swirl(nd.x + nd.outX, nd.y + nd.outY)
			return {
				...nd,
				id: makeId('nd'),
				x: p.x,
				y: p.y,
				inX: pi.x - p.x,
				inY: pi.y - p.y,
				outX: po.x - p.x,
				outY: po.y - p.y
			}
		})
		return { ...sub, id: makeId('tw'), nodes }
	})

	return { ...spec, subPaths }
}

function applyTransformCopy(spec: VectorPathSpec, fx: VectorEffectEntry): VectorPathSpec[] {
	const copies = Math.max(0, Math.min(24, Math.round(fx.copies ?? 3)))
	if (copies === 0) return [spec]
	const { cx, cy } = getPathCenter(spec)
	const moveX = fx.moveX ?? 18
	const moveY = fx.moveY ?? 12
	const scaleStep = Math.max(0.2, Math.min(2.5, (fx.scalePct ?? 92) / 100))
	const rotStep = ((fx.rotateDeg ?? 8) * Math.PI) / 180

	const results: VectorPathSpec[] = [spec]
	for (let k = 1; k <= copies; k++) {
		const s = Math.pow(scaleStep, k)
		const ang = rotStep * k
		const cosA = Math.cos(ang)
		const sinA = Math.sin(ang)
		const tx = moveX * k
		const ty = moveY * k
		const xform = (x: number, y: number) => {
			const dx = (x - cx) * s
			const dy = (y - cy) * s
			return {
				x: cx + dx * cosA - dy * sinA + tx,
				y: cy + dx * sinA + dy * cosA + ty
			}
		}
		results.push({
			...spec,
			subPaths: spec.subPaths.map((sp) => ({
				...sp,
				id: makeId('tc'),
				nodes: sp.nodes.map((nd) => {
					const p = xform(nd.x, nd.y)
					const pi = xform(nd.x + nd.inX, nd.y + nd.inY)
					const po = xform(nd.x + nd.outX, nd.y + nd.outY)
					return {
						...nd,
						id: makeId('nd'),
						x: p.x,
						y: p.y,
						inX: pi.x - p.x,
						inY: pi.y - p.y,
						outX: po.x - p.x,
						outY: po.y - p.y
					}
				})
			}))
		})
	}
	return results
}

/**
 * Evaluates all enabled `VectorEffectEntry[]` in order on `basePath`, returning one or more
 * local-space `VectorPathSpec` silhouettes ready for fill/stroke rendering and SVG serialization.
 */
export function applyVectorEffectsToPaths(
	basePath: VectorPathSpec,
	effects?: readonly VectorEffectEntry[]
): VectorPathSpec[] {
	if (!effects || effects.length === 0) return [basePath]
	let paths: VectorPathSpec[] = [basePath]

	for (const fx of effects) {
		if (!fx.enabled) continue
		const next: VectorPathSpec[] = []
		for (const p of paths) {
			switch (fx.kind) {
				case 'offset-path':
					next.push(offsetVectorPath(p, fx.offsetPx ?? 12, fx.join ?? 'round', fx.miterLimit ?? 4))
					break
				case 'zig-zag':
					next.push(applyZigZag(p, fx))
					break
				case 'pucker-bloat':
					next.push(applyPuckerBloat(p, fx))
					break
				case 'roughen':
					next.push(applyRoughen(p, fx))
					break
				case 'twist':
					next.push(applyTwist(p, fx))
					break
				case 'transform-copy':
					for (const c of applyTransformCopy(p, fx)) next.push(c)
					break
			}
		}
		paths = next.filter((p) => p.subPaths.length > 0)
		if (paths.length === 0) break
	}

	return paths
}

/**
 * Estimates extra scene-unit bleed padding needed outside a `VectorScene.viewBox` so
 * live effects (Zig Zag, Pucker & Bloat, Offset Path, Transform Copy), outside strokes,
 * variable-width swells, arrowheads, and vector brushes never clip against tight layer bounds.
 */
export function computeVectorSceneBleed(scene: VectorScene): number {
	let maxBleed = 0
	const vb = scene.viewBox
	const vbDiag = Math.hypot(vb.width, vb.height)
	const geomBounds = computeVectorNodeBounds(scene.root)
	const overflowOf = (b: RectBounds | null): number =>
		b
			? Math.max(
					0,
					vb.x - b.minX,
					vb.y - b.minY,
					b.maxX - (vb.x + vb.width),
					b.maxY - (vb.y + vb.height)
				)
			: 0
	let geomOverflow = overflowOf(geomBounds)

	const inspectNode = (node: VectorNode) => {
		if (!node.visible) return
		if (node.type === 'group') {
			if (node.repeat) {
				const gb = computeVectorNodeBounds({ ...node, repeat: undefined })
				if (gb) {
					geomOverflow = Math.max(
						geomOverflow,
						overflowOf(computeRepeatExpandedBounds(gb, node.repeat))
					)
				}
			}
			if (node.envelope?.enabled) {
				maxBleed += (Math.abs(node.envelope.bendPct) / 100) * Math.min(260, vbDiag * 0.5) + 24
			}
			if (node.blendSpec && node.children.length >= 2) {
				for (const step of evaluateVectorBlendGroup(node)) {
					geomOverflow = Math.max(geomOverflow, overflowOf(computeVectorNodeBounds(step)))
				}
			}
			for (const ch of node.children) inspectNode(ch)
			return
		}
		if (node.type === 'path' && node.mesh) {
			geomOverflow = Math.max(geomOverflow, overflowOf(computeGradientMeshBounds(node.mesh)))
		}
		const app = node.appearance
		if (app.repeat) {
			const nb = computeVectorNodeBounds(node)
			if (nb) {
				geomOverflow = Math.max(
					geomOverflow,
					overflowOf(computeRepeatExpandedBounds(nb, app.repeat))
				)
			}
		}
		if (app.envelope?.enabled) {
			maxBleed += (Math.abs(app.envelope.bendPct) / 100) * Math.min(260, vbDiag * 0.5) + 24
		}
		for (const s of app.strokes) {
			if (!s.visible || s.width <= 0) continue
			let strokeExtent =
				s.align === 'outside' ? s.width * 1.25 : s.align === 'center' ? s.width * 0.65 : 0
			if (s.widthProfile && s.widthProfile.length > 0) {
				let maxStop = 0
				for (const st of s.widthProfile) {
					maxStop = Math.max(maxStop, st.left, st.right)
				}
				strokeExtent = Math.max(strokeExtent, maxStop * 1.2)
			}
			if (s.brush && s.brush.kind !== 'uniform') {
				const sc = s.brush.scale ?? 1
				strokeExtent = Math.max(
					strokeExtent,
					s.width * sc * (s.brush.kind === 'scatter' ? 1.8 : 1.3)
				)
			}
			if ((s.startMarker && s.startMarker !== 'none') || (s.endMarker && s.endMarker !== 'none')) {
				strokeExtent = Math.max(strokeExtent, Math.max(8, s.width * 2.2))
			}
			if (strokeExtent > maxBleed) maxBleed = strokeExtent
		}

		for (const fx of app.effects ?? []) {
			if (!fx.enabled) continue
			if (fx.kind === 'offset-path' && (fx.offsetPx ?? 0) > 0) {
				maxBleed += Math.abs(fx.offsetPx ?? 0) + 4
			} else if (fx.kind === 'zig-zag' || fx.kind === 'roughen') {
				maxBleed += Math.abs(fx.sizePx ?? 10) * 1.35 + 4
			} else if (fx.kind === 'pucker-bloat') {
				maxBleed += (Math.abs(fx.amountPct ?? 45) / 100) * Math.min(180, vbDiag * 0.35)
			} else if (fx.kind === 'twist') {
				maxBleed += Math.min(80, vbDiag * 0.14)
			} else if (fx.kind === 'transform-copy') {
				const copies = Math.max(0, Math.min(24, Math.round(fx.copies ?? 3)))
				maxBleed += Math.hypot((fx.moveX ?? 18) * copies, (fx.moveY ?? 12) * copies) + 16
			}
		}
	}

	inspectNode(scene.root)
	// Ignore tiny default center-stroke widths already padded inside convertShapeSpecToPath
	if (geomOverflow <= 0.5 && maxBleed <= 4) return 0
	const rawBleed = geomOverflow + maxBleed + (geomOverflow > 0.5 ? 4 : 0)
	const cap = geomOverflow > 0.5 ? 2048 : 240
	return Math.min(cap, Math.ceil(rawBleed))
}
