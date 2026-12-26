// Live Vector Blend / Step Repeater Engine (Phase 4 — FT-9.4.2.1)
// ---------------------------------------------------------------
// Description: Interpolates shape geometry, OKLab colors, stroke widths, and opacities between
// 2+ vector nodes (Smooth Color, Specified Steps, Specified Distance) along a straight or
// editable cubic Bézier spine with tangent orientation, Reverse Spine, Reverse Stack & Expand.

import { makeId } from '../id'
import { hexToRgb, oklabPixelToSrgb, rgbToHex, srgbPixelToOklab } from '../oklabPalette'
import type { VectorAnchorNode, VectorPathSpec, VectorSubPath } from '../types'
import { createCornerNode, isCurvedSegment } from '../vectorPath'
import {
	computePathTightBounds,
	computeVectorNodeBounds,
	evalCubic,
	evalCubicDeriv,
	primitiveNodeToPathSpec,
	type Vec2
} from './bezierMath'
import { applyMatrixToPoint, multiplyMatrix, rotateMatrix, translateMatrix } from './matrix2d'
import type {
	Matrix2D,
	VectorAppearance,
	VectorBlendSpec,
	VectorGroupNode,
	VectorNode,
	VectorPaint,
	VectorPathNode
} from './vectorTypes'

function clamp(v: number, lo: number, hi: number): number {
	return Math.max(lo, Math.min(hi, v))
}

function mixHexOklab(hexA: string, hexB: string, t: number): string {
	const u = clamp(t, 0, 1)
	const [rA, gA, bA] = hexToRgb(hexA)
	const [rB, gB, bB] = hexToRgb(hexB)
	const la = srgbPixelToOklab(rA, gA, bA)
	const lb = srgbPixelToOklab(rB, gB, bB)
	const [r, g, b] = oklabPixelToSrgb(
		la[0] + (lb[0] - la[0]) * u,
		la[1] + (lb[1] - la[1]) * u,
		la[2] + (lb[2] - la[2]) * u
	)
	return rgbToHex(r, g, b)
}

function getPaintPrimaryHex(paint: VectorPaint | undefined): string | null {
	if (!paint || paint.kind === 'none') return null
	if (paint.kind === 'solid') return paint.color
	if (
		paint.kind === 'linear-gradient' ||
		paint.kind === 'radial-gradient' ||
		paint.kind === 'conic-gradient'
	) {
		return paint.stops[0]?.color ?? null
	}
	if (paint.kind === 'freeform-gradient') return paint.points[0]?.color ?? null
	return null
}

function sampleSubPathUniform(sp: VectorSubPath, count: number): Vec2[] {
	const n = sp.nodes.length
	if (n === 0 || count <= 0) return []
	if (n === 1)
		return Array.from({ length: count }, () => ({ x: sp.nodes[0]!.x, y: sp.nodes[0]!.y }))

	const segCount = sp.closed ? n : n - 1
	const dense: Vec2[] = []
	const cumLen: number[] = [0]
	const stepsPerSeg = 18

	for (let i = 0; i < segCount; i++) {
		const a = sp.nodes[i]!
		const b = sp.nodes[(i + 1) % n]!
		const curved = isCurvedSegment(a, b)
		const subSteps = curved ? stepsPerSeg : 2
		for (let k = 0; k < subSteps; k++) {
			const t = k / subSteps
			const p = curved
				? evalCubic(
						{ x: a.x, y: a.y },
						{ x: a.x + a.outX, y: a.y + a.outY },
						{ x: b.x + b.inX, y: b.y + b.inY },
						{ x: b.x, y: b.y },
						t
					)
				: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
			if (dense.length > 0) {
				const prev = dense[dense.length - 1]!
				cumLen.push(cumLen[cumLen.length - 1]! + Math.hypot(p.x - prev.x, p.y - prev.y))
			}
			dense.push(p)
		}
	}
	const endNode = sp.closed ? sp.nodes[0]! : sp.nodes[n - 1]!
	const prevLast = dense[dense.length - 1]!
	cumLen.push(
		cumLen[cumLen.length - 1]! + Math.hypot(endNode.x - prevLast.x, endNode.y - prevLast.y)
	)
	dense.push({ x: endNode.x, y: endNode.y })

	const totalLen = cumLen[cumLen.length - 1] ?? 0
	if (totalLen < 1e-6) return Array.from({ length: count }, () => ({ ...dense[0]! }))

	const out: Vec2[] = []
	let cursor = 0
	const denom = sp.closed ? count : Math.max(1, count - 1)
	for (let i = 0; i < count; i++) {
		const target = (i / denom) * totalLen
		while (cursor < cumLen.length - 2 && cumLen[cursor + 1]! < target) cursor++
		const l0 = cumLen[cursor]!
		const l1 = cumLen[cursor + 1]!
		const f = l1 > l0 + 1e-7 ? (target - l0) / (l1 - l0) : 0
		const p0 = dense[cursor]!
		const p1 = dense[cursor + 1]!
		out.push({ x: p0.x + (p1.x - p0.x) * f, y: p0.y + (p1.y - p0.y) * f })
	}
	return out
}

function alignClosedRings(a: readonly Vec2[], b: readonly Vec2[]): Vec2[] {
	const n = a.length
	if (n === 0 || b.length !== n) return [...b]
	let bestShift = 0
	let bestRev = false
	let bestCost = Infinity

	for (const rev of [false, true]) {
		for (let shift = 0; shift < n; shift++) {
			let cost = 0
			for (let i = 0; i < n; i++) {
				const bi = rev ? n - 1 - ((i + shift) % n) : (i + shift) % n
				const dx = a[i]!.x - b[bi]!.x
				const dy = a[i]!.y - b[bi]!.y
				cost += dx * dx + dy * dy
			}
			if (cost < bestCost) {
				bestCost = cost
				bestShift = shift
				bestRev = rev
			}
		}
	}

	const aligned: Vec2[] = []
	for (let i = 0; i < n; i++) {
		const bi = bestRev ? n - 1 - ((i + bestShift) % n) : (i + bestShift) % n
		aligned.push(b[bi]!)
	}
	return aligned
}

function ptsToSmoothSubPath(pts: readonly Vec2[], closed: boolean): VectorSubPath {
	const n = pts.length
	if (n < 2) {
		return {
			id: makeId('bsp'),
			closed,
			nodes: pts.map((p) => createCornerNode(p.x, p.y))
		}
	}
	const nodes: VectorAnchorNode[] = []
	const tension = 1 / 6
	for (let i = 0; i < n; i++) {
		const prev = closed ? pts[(i - 1 + n) % n]! : pts[Math.max(0, i - 1)]!
		const cur = pts[i]!
		const next = closed ? pts[(i + 1) % n]! : pts[Math.min(n - 1, i + 1)]!
		const tx = (next.x - prev.x) * tension
		const ty = (next.y - prev.y) * tension
		const dPrev = Math.hypot(cur.x - prev.x, cur.y - prev.y)
		const dNext = Math.hypot(next.x - cur.x, next.y - cur.y)
		// Keep sharp corners sharp when turning angle is steep
		const dot =
			dPrev > 1e-4 && dNext > 1e-4
				? ((cur.x - prev.x) * (next.x - cur.x) + (cur.y - prev.y) * (next.y - cur.y)) /
					(dPrev * dNext)
				: 1
		const sharp = dot < 0.45
		nodes.push({
			id: makeId('bnd'),
			x: cur.x,
			y: cur.y,
			inX: sharp || (!closed && i === 0) ? 0 : -tx,
			inY: sharp || (!closed && i === 0) ? 0 : -ty,
			outX: sharp || (!closed && i === n - 1) ? 0 : tx,
			outY: sharp || (!closed && i === n - 1) ? 0 : ty,
			kind: sharp ? 'corner' : 'smooth'
		})
	}
	return { id: makeId('bsp'), closed, nodes }
}

/** Transforms a `VectorPathSpec` into local group space and returns its centered geometry + center point. */
function extractCenteredPath(node: VectorNode): {
	path: VectorPathSpec
	center: Vec2
	appearance: VectorAppearance
	opacity: number
} | null {
	let raw: VectorPathSpec | null = null
	let app: VectorAppearance | null = null
	let mat: Matrix2D = node.transform
	if (node.type === 'path') {
		raw = node.path
		app = node.appearance
	} else if (node.type === 'primitive') {
		raw = primitiveNodeToPathSpec(node)
		app = node.appearance
	} else if (node.type === 'group' && node.children.length > 0) {
		const first = node.children.find(
			(c) => c.visible && (c.type === 'path' || c.type === 'primitive')
		)
		if (!first) return null
		mat = multiplyMatrix(node.transform, first.transform)
		raw =
			first.type === 'path'
				? first.path
				: primitiveNodeToPathSpec(first as Extract<VectorNode, { type: 'primitive' }>)
		app = (first as VectorPathNode).appearance
	}
	if (!raw || !app) return null

	const worldPath: VectorPathSpec = {
		...raw,
		subPaths: raw.subPaths.map((sp) => ({
			...sp,
			nodes: sp.nodes.map((nd) => {
				const p = applyMatrixToPoint(mat, nd.x, nd.y)
				const pi = applyMatrixToPoint(mat, nd.x + nd.inX, nd.y + nd.inY)
				const po = applyMatrixToPoint(mat, nd.x + nd.outX, nd.y + nd.outY)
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
	const b = computePathTightBounds(worldPath)
	const cx = b ? (b.minX + b.maxX) * 0.5 : 0
	const cy = b ? (b.minY + b.maxY) * 0.5 : 0
	const centered: VectorPathSpec = {
		...worldPath,
		subPaths: worldPath.subPaths.map((sp) => ({
			...sp,
			nodes: sp.nodes.map((nd) => ({ ...nd, x: nd.x - cx, y: nd.y - cy }))
		}))
	}
	return { path: centered, center: { x: cx, y: cy }, appearance: app, opacity: node.opacity }
}

/** Morphs two centered `VectorPathSpec`s at parameter `t ∈ [0..1]` using optimal phase alignment. */
export function interpolateVectorPaths(
	pathA: VectorPathSpec,
	pathB: VectorPathSpec,
	t: number
): VectorPathSpec {
	const u = clamp(t, 0, 1)
	const spA = pathA.subPaths[0]
	const spB = pathB.subPaths[0]
	if (!spA || !spB) return u < 0.5 ? pathA : pathB
	const closed = spA.closed && spB.closed
	const sampleCount = Math.min(64, Math.max(24, spA.nodes.length * 4, spB.nodes.length * 4))
	const ptsA = sampleSubPathUniform(spA, sampleCount)
	const rawPtsB = sampleSubPathUniform(spB, sampleCount)
	const ptsB = closed ? alignClosedRings(ptsA, rawPtsB) : rawPtsB

	const morphed: Vec2[] = []
	for (let i = 0; i < sampleCount; i++) {
		const a = ptsA[i]!
		const b = ptsB[i]!
		morphed.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u })
	}
	return {
		subPaths: [ptsToSmoothSubPath(morphed, closed)],
		fillRule: u < 0.5 ? pathA.fillRule : pathB.fillRule
	}
}

export function interpolateVectorAppearance(
	appA: VectorAppearance,
	appB: VectorAppearance,
	t: number
): VectorAppearance {
	const u = clamp(t, 0, 1)
	const fillA = appA.fills.find((f) => f.visible && f.paint.kind !== 'none')
	const fillB = appB.fills.find((f) => f.visible && f.paint.kind !== 'none')
	const hexFillA = getPaintPrimaryHex(fillA?.paint)
	const hexFillB = getPaintPrimaryHex(fillB?.paint)
	const fills =
		hexFillA || hexFillB
			? [
					{
						id: 'bf0',
						visible: true,
						opacity:
							(fillA ? fillA.opacity : 0) +
							((fillB ? fillB.opacity : 0) - (fillA ? fillA.opacity : 0)) * u,
						blendMode: (u < 0.5 ? fillA?.blendMode : fillB?.blendMode) ?? 'normal',
						paint: {
							kind: 'solid' as const,
							color: mixHexOklab(hexFillA ?? hexFillB!, hexFillB ?? hexFillA!, u)
						}
					}
				]
			: []

	const stA = appA.strokes.find((s) => s.visible && s.width > 0 && s.paint.kind !== 'none')
	const stB = appB.strokes.find((s) => s.visible && s.width > 0 && s.paint.kind !== 'none')
	const hexStA = getPaintPrimaryHex(stA?.paint)
	const hexStB = getPaintPrimaryHex(stB?.paint)
	const wA = stA?.width ?? 0
	const wB = stB?.width ?? 0
	const wMix = wA + (wB - wA) * u
	const strokes =
		wMix > 0.05 && (hexStA || hexStB)
			? [
					{
						id: 'bs0',
						visible: true,
						opacity: (stA?.opacity ?? 0) + ((stB?.opacity ?? 0) - (stA?.opacity ?? 0)) * u,
						blendMode: (u < 0.5 ? stA?.blendMode : stB?.blendMode) ?? 'normal',
						paint: {
							kind: 'solid' as const,
							color: mixHexOklab(hexStA ?? hexStB!, hexStB ?? hexStA!, u)
						},
						width: Number(wMix.toFixed(2)),
						align: stA?.align ?? stB?.align ?? 'center',
						cap: stA?.cap ?? stB?.cap ?? 'round',
						join: stA?.join ?? stB?.join ?? 'round',
						miterLimit: stA?.miterLimit ?? stB?.miterLimit ?? 4
					}
				]
			: []

	return { fills, strokes }
}

/** Samples a `VectorPathSpec` spine at arc-length fraction `t ∈ [0..1]`, returning position and tangent angle (rad). */
export function evaluateBlendSpineAt(
	spine: VectorPathSpec,
	t: number
): { pos: Vec2; angleRad: number; totalLength: number } {
	const sp = spine.subPaths[0]
	if (!sp || sp.nodes.length === 0) return { pos: { x: 0, y: 0 }, angleRad: 0, totalLength: 0 }
	if (sp.nodes.length === 1) {
		return { pos: { x: sp.nodes[0]!.x, y: sp.nodes[0]!.y }, angleRad: 0, totalLength: 0 }
	}
	const n = sp.nodes.length
	const segCount = sp.closed ? n : n - 1
	const samples: Array<{ x: number; y: number; dx: number; dy: number; len: number }> = []
	let totalLen = 0

	for (let i = 0; i < segCount; i++) {
		const a = sp.nodes[i]!
		const b = sp.nodes[(i + 1) % n]!
		const p0 = { x: a.x, y: a.y }
		const p1 = { x: a.x + a.outX, y: a.y + a.outY }
		const p2 = { x: b.x + b.inX, y: b.y + b.inY }
		const p3 = { x: b.x, y: b.y }
		const sub = 24
		for (let k = 0; k <= sub; k++) {
			if (i > 0 && k === 0) continue
			const u = k / sub
			const p = evalCubic(p0, p1, p2, p3, u)
			const d = evalCubicDeriv(p0, p1, p2, p3, u)
			if (samples.length > 0) {
				const prev = samples[samples.length - 1]!
				totalLen += Math.hypot(p.x - prev.x, p.y - prev.y)
			}
			samples.push({ x: p.x, y: p.y, dx: d.x, dy: d.y, len: totalLen })
		}
	}

	const target = clamp(t, 0, 1) * totalLen
	let idx = 0
	while (idx < samples.length - 2 && samples[idx + 1]!.len < target) idx++
	const s0 = samples[idx]!
	const s1 = samples[idx + 1] ?? s0
	const span = s1.len - s0.len
	const f = span > 1e-6 ? (target - s0.len) / span : 0
	const x = s0.x + (s1.x - s0.x) * f
	const y = s0.y + (s1.y - s0.y) * f
	const dx = s0.dx + (s1.dx - s0.dx) * f
	const dy = s0.dy + (s1.dy - s0.dy) * f
	return {
		pos: { x, y },
		angleRad: Math.hypot(dx, dy) > 1e-5 ? Math.atan2(dy, dx) : 0,
		totalLength: totalLen
	}
}

export function createDefaultBlendSpineFromNodes(nodes: readonly VectorNode[]): VectorPathSpec {
	const centers: Vec2[] = []
	for (const node of nodes) {
		const b = computeVectorNodeBounds(node)
		if (b) centers.push({ x: (b.minX + b.maxX) * 0.5, y: (b.minY + b.maxY) * 0.5 })
	}
	if (centers.length < 2) {
		return {
			subPaths: [
				{
					id: makeId('bspine'),
					closed: false,
					nodes: [createCornerNode(0, 0), createCornerNode(100, 0)]
				}
			]
		}
	}
	return {
		subPaths: [
			{
				id: makeId('bspine'),
				closed: false,
				nodes: centers.map((c) => createCornerNode(c.x, c.y))
			}
		]
	}
}

export function reverseBlendSpine(
	spec: VectorBlendSpec,
	fallbackNodes: readonly VectorNode[]
): VectorBlendSpec {
	const spine = spec.spine ?? createDefaultBlendSpineFromNodes(fallbackNodes)
	const reversed: VectorPathSpec = {
		...spine,
		subPaths: spine.subPaths.map((sp) => ({
			...sp,
			nodes: [...sp.nodes].reverse().map((nd) => ({
				...nd,
				inX: nd.outX,
				inY: nd.outY,
				outX: nd.inX,
				outY: nd.inY
			}))
		}))
	}
	return { ...spec, spine: reversed }
}

/**
 * Evaluates a live Blend `VectorGroupNode` into its ordered sequence of `VectorPathNode[]`
 * (endpoints + interpolated intermediate steps along the spine).
 */
export function evaluateVectorBlendGroup(group: VectorGroupNode): VectorPathNode[] {
	const spec = group.blendSpec
	if (!spec) return []
	const visibleChildren = group.children.filter((c) => c.visible)
	if (visibleChildren.length < 2) return []

	const orderedChildren = spec.reversedStack ? [...visibleChildren].reverse() : visibleChildren
	const extracted = orderedChildren
		.map((c) => extractCenteredPath(c))
		.filter((v): v is NonNullable<typeof v> => v !== null)
	if (extracted.length < 2) return []

	const spine = spec.spine ?? createDefaultBlendSpineFromNodes(orderedChildren)
	const totalSpineLen = evaluateBlendSpineAt(spine, 1).totalLength

	const computePairSteps = (
		a: (typeof extracted)[number],
		b: (typeof extracted)[number],
		segLen: number
	) => {
		if (spec.spacing === 'steps') {
			return Math.max(1, Math.min(128, Math.round(spec.steps)))
		}
		if (spec.spacing === 'distance') {
			return Math.max(1, Math.min(128, Math.floor(segLen / Math.max(2, spec.distancePx)) - 1))
		}
		// Smooth color: estimate steps from color RGB distance + geometric span
		const hA = getPaintPrimaryHex(a.appearance.fills[0]?.paint) ?? '#000000'
		const hB = getPaintPrimaryHex(b.appearance.fills[0]?.paint) ?? '#ffffff'
		const [r1, g1, b1] = hexToRgb(hA)
		const [r2, g2, b2] = hexToRgb(hB)
		const colorDiff = Math.max(Math.abs(r2 - r1), Math.abs(g2 - g1), Math.abs(b2 - b1))
		const autoSteps = Math.max(6, Math.round(Math.max(colorDiff / 8, segLen / 18)))
		return Math.min(64, autoSteps)
	}

	const pairCount = extracted.length - 1
	const out: VectorPathNode[] = []

	for (let p = 0; p < pairCount; p++) {
		const a = extracted[p]!
		const b = extracted[p + 1]!
		const tStart = p / pairCount
		const tEnd = (p + 1) / pairCount
		const segLen = Math.max(1, totalSpineLen / pairCount)
		const midSteps = computePairSteps(a, b, segLen)
		const totalInPair = midSteps + 1

		for (let s = 0; s <= totalInPair; s++) {
			if (p > 0 && s === 0) continue
			const localT = s / totalInPair
			const globalT = tStart + (tEnd - tStart) * localT
			const sample = evaluateBlendSpineAt(spine, globalT)
			const morphedPath =
				localT <= 1e-4
					? a.path
					: localT >= 1 - 1e-4
						? b.path
						: interpolateVectorPaths(a.path, b.path, localT)
			const morphedApp =
				localT <= 1e-4
					? a.appearance
					: localT >= 1 - 1e-4
						? b.appearance
						: interpolateVectorAppearance(a.appearance, b.appearance, localT)
			const baseMat = translateMatrix(sample.pos.x, sample.pos.y)
			const transform = spec.orientToPath
				? multiplyMatrix(baseMat, rotateMatrix((sample.angleRad * 180) / Math.PI))
				: baseMat
			out.push({
				type: 'path',
				id: `blend-${p}-${s}`,
				name: `Blend ${out.length + 1}`,
				visible: true,
				locked: false,
				opacity: a.opacity + (b.opacity - a.opacity) * localT,
				blendMode: 'normal',
				transform,
				path: morphedPath,
				appearance: morphedApp
			})
		}
	}

	return out
}

/** Expands a live Blend group into ordinary editable independent child `VectorPathNode`s. */
export function expandVectorBlendGroup(group: VectorGroupNode): VectorGroupNode {
	const expanded = evaluateVectorBlendGroup(group).map((n) => ({ ...n, id: makeId('vpath') }))
	const { blendSpec: _removed, ...rest } = group
	return {
		...rest,
		children: expanded.length > 0 ? expanded : group.children
	}
}
