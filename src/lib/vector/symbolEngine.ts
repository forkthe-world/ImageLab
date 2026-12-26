// Vector Symbols & 6-Mode Symbol Sprayer Engine (Phase 5)
// -------------------------------------------------------
// Description: Manages reusable document-level VectorSymbolDef masters, curated Atelier starter
// symbols, live master-to-instance propagation, all 6 Illustrator Symbol Sprayer brush modes
// (Spray · Shift · Size · Spin · Stain · Screen), tint blending, and Break Link expansion.

import { makeId } from '../id'
import type { BrandKit, Layer, SymbolSprayerMode, VectorPathSpec } from '../types'
import { convertShapeSpecToPath } from '../vectorPath'
import { computeVectorNodeBounds, type Vec2 } from './bezierMath'
import { IDENTITY_MATRIX, composeMatrix, multiplyMatrix } from './matrix2d'
import { resolveLayerVectorScene } from './legacyAdapter'
import type {
	VectorAppearance,
	VectorGroupNode,
	VectorNode,
	VectorPaint,
	VectorPathNode,
	VectorScene,
	VectorSymbolDef,
	VectorSymbolInstance,
	VectorSymbolSetSpec
} from './vectorTypes'

export interface SymbolSprayerStrokeOptions {
	mode: SymbolSprayerMode
	radiusPx: number
	density: number
	intensity: number
	tintColor: string
	scaleJitter: number
	rotationJitterDeg: number
	altReverse?: boolean
	seed?: number
}

function makePathNode(
	id: string,
	name: string,
	path: VectorPathSpec,
	fillColor: string,
	strokeColor?: string,
	strokeWidth = 0
): VectorPathNode {
	return {
		id,
		name,
		type: 'path',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: IDENTITY_MATRIX,
		path,
		appearance: {
			fills:
				fillColor !== 'none'
					? [
							{
								id: `${id}-f`,
								visible: true,
								opacity: 1,
								blendMode: 'normal',
								paint: { kind: 'solid', color: fillColor }
							}
						]
					: [],
			strokes:
				strokeColor && strokeWidth > 0
					? [
							{
								id: `${id}-s`,
								visible: true,
								opacity: 1,
								blendMode: 'normal',
								paint: { kind: 'solid', color: strokeColor },
								width: strokeWidth,
								align: 'center',
								cap: 'round',
								join: 'round',
								miterLimit: 4
							}
						]
					: []
		}
	}
}

function makeStarterScene(
	id: string,
	name: string,
	size: number,
	children: VectorNode[]
): VectorSymbolDef {
	return {
		id,
		name,
		createdAt: 0,
		scene: {
			version: 1,
			viewBox: { x: 0, y: 0, width: size, height: size },
			sourceKind: 'native',
			root: {
				id: `${id}-root`,
				name,
				type: 'group',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				transform: IDENTITY_MATRIX,
				children
			}
		}
	}
}

/** Curated zero-purple Atelier starter vector symbols shipped out of the box. */
export function buildStarterSymbols(): VectorSymbolDef[] {
	const starPath = convertShapeSpecToPath({
		kind: 'star',
		width: 64,
		height: 64,
		fillColor: '#c4681e',
		strokeColor: '#201815',
		strokeWidth: 1.5,
		sides: 5
	})
	const hexPath = convertShapeSpecToPath({
		kind: 'polygon',
		width: 64,
		height: 64,
		fillColor: '#3e6b58',
		strokeColor: '#201815',
		strokeWidth: 1.5,
		sides: 6
	})
	const sparkPath = convertShapeSpecToPath({
		kind: 'star',
		width: 64,
		height: 64,
		fillColor: '#d49a2a',
		strokeColor: '#201815',
		strokeWidth: 1.2,
		sides: 4
	})
	const pebblePath = convertShapeSpecToPath({
		kind: 'ellipse',
		width: 64,
		height: 48,
		fillColor: '#8a5429',
		strokeColor: '#201815',
		strokeWidth: 1.5
	})

	// Botanical leaf with smooth curved spine
	const leafPath: VectorPathSpec = {
		subPaths: [
			{
				id: 'sym-leaf-sp',
				closed: true,
				nodes: [
					{ id: 'lf0', x: 32, y: 4, inX: -22, inY: 14, outX: 22, outY: 14, kind: 'corner' },
					{ id: 'lf1', x: 32, y: 60, inX: 22, inY: -14, outX: -22, outY: -14, kind: 'corner' }
				]
			}
		],
		fillRule: 'nonzero'
	}
	const leafVein: VectorPathSpec = {
		subPaths: [
			{
				id: 'sym-leaf-vn',
				closed: false,
				nodes: [
					{ id: 'lv0', x: 32, y: 12, inX: 0, inY: 0, outX: 0, outY: 0, kind: 'corner' },
					{ id: 'lv1', x: 32, y: 54, inX: 0, inY: 0, outX: 0, outY: 0, kind: 'corner' }
				]
			}
		],
		fillRule: 'nonzero'
	}

	// Compass diamond
	const diamondPath: VectorPathSpec = {
		subPaths: [
			{
				id: 'sym-dia-sp',
				closed: true,
				nodes: [
					{ id: 'dm0', x: 32, y: 4, inX: 0, inY: 0, outX: 0, outY: 0, kind: 'corner' },
					{ id: 'dm1', x: 56, y: 32, inX: 0, inY: 0, outX: 0, outY: 0, kind: 'corner' },
					{ id: 'dm2', x: 32, y: 60, inX: 0, inY: 0, outX: 0, outY: 0, kind: 'corner' },
					{ id: 'dm3', x: 8, y: 32, inX: 0, inY: 0, outX: 0, outY: 0, kind: 'corner' }
				]
			}
		],
		fillRule: 'nonzero'
	}

	return [
		makeStarterScene('sym-atelier-star', 'Atelier Star', 64, [
			makePathNode('sym-star-p', 'Star', starPath, '#c4681e', '#201815', 1.5)
		]),
		makeStarterScene('sym-botanical-leaf', 'Botanical Leaf', 64, [
			makePathNode('sym-leaf-p', 'Leaf', leafPath, '#3e6b58', '#201815', 1.5),
			makePathNode('sym-vein-p', 'Vein', leafVein, 'none', '#f5efe6', 1.6)
		]),
		makeStarterScene('sym-warm-spark', 'Warm Spark', 64, [
			makePathNode('sym-spark-p', 'Spark', sparkPath, '#d49a2a', '#201815', 1.2)
		]),
		makeStarterScene('sym-compass-diamond', 'Compass Diamond', 64, [
			makePathNode('sym-dia-p', 'Diamond', diamondPath, '#4f6b7d', '#201815', 1.5)
		]),
		makeStarterScene('sym-atelier-hex', 'Atelier Hex', 64, [
			makePathNode('sym-hex-p', 'Hexagon', hexPath, '#3e6b58', '#201815', 1.5)
		]),
		makeStarterScene('sym-clay-pebble', 'Clay Pebble', 64, [
			makePathNode('sym-peb-p', 'Pebble', pebblePath, '#b2653b', '#201815', 1.5)
		])
	]
}

export function getEffectiveSymbols(docSymbols?: readonly VectorSymbolDef[]): VectorSymbolDef[] {
	const starters = buildStarterSymbols()
	if (!docSymbols || docSymbols.length === 0) return starters
	const customIds = new Set(docSymbols.map((s) => s.id))
	return [...docSymbols, ...starters.filter((s) => !customIds.has(s.id))]
}

/** Captures any vector layer or Vector Group into a reusable normalized `VectorSymbolDef`. */
export function createSymbolFromLayer(
	layer: Layer,
	brandKit?: BrandKit,
	customName?: string
): VectorSymbolDef | null {
	const scene = layer.vectorScene ?? resolveLayerVectorScene(layer, brandKit)
	if (!scene || scene.root.children.length === 0) return null
	const cloned = structuredClone(scene)
	const bounds = computeVectorNodeBounds(cloned.root)
	if (bounds) {
		const bw = bounds.maxX - bounds.minX
		const bh = bounds.maxY - bounds.minY
		if (bw > 1 && bh > 1) {
			const pad = 4
			cloned.viewBox = {
				x: bounds.minX - pad,
				y: bounds.minY - pad,
				width: bw + pad * 2,
				height: bh + pad * 2
			}
		}
	}
	return {
		id: makeId('sym'),
		name: customName?.trim() || layer.name || 'Symbol',
		scene: cloned,
		createdAt: Date.now()
	}
}

function parseHexRgb(hex: string): [number, number, number] {
	const clean = hex.replace('#', '').trim()
	if (clean.length === 3) {
		return [
			parseInt(clean[0]! + clean[0]!, 16),
			parseInt(clean[1]! + clean[1]!, 16),
			parseInt(clean[2]! + clean[2]!, 16)
		]
	}
	if (clean.length >= 6) {
		return [
			parseInt(clean.slice(0, 2), 16) || 0,
			parseInt(clean.slice(2, 4), 16) || 0,
			parseInt(clean.slice(4, 6), 16) || 0
		]
	}
	return [196, 104, 30]
}

function rgbToHex(r: number, g: number, b: number): string {
	const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
	return (
		'#' +
		clamp(r).toString(16).padStart(2, '0') +
		clamp(g).toString(16).padStart(2, '0') +
		clamp(b).toString(16).padStart(2, '0')
	)
}

export function blendHexColors(baseHex: string, tintHex: string, strength: number): string {
	const t = Math.max(0, Math.min(1, strength))
	if (t <= 1e-4) return baseHex
	const [r0, g0, b0] = parseHexRgb(baseHex)
	const [r1, g1, b1] = parseHexRgb(tintHex)
	return rgbToHex(r0 + (r1 - r0) * t, g0 + (g1 - g0) * t, b0 + (b1 - b0) * t)
}

function tintVectorPaint(paint: VectorPaint, tintColor: string, strength: number): VectorPaint {
	if (paint.kind === 'solid') {
		return { ...paint, color: blendHexColors(paint.color, tintColor, strength) }
	}
	if (
		paint.kind === 'linear-gradient' ||
		paint.kind === 'radial-gradient' ||
		paint.kind === 'conic-gradient'
	) {
		return {
			...paint,
			stops: paint.stops.map((st) => ({
				...st,
				color: blendHexColors(st.color, tintColor, strength)
			}))
		}
	}
	return paint
}

function tintAppearance(
	app: VectorAppearance,
	tintColor: string,
	strength: number
): VectorAppearance {
	return {
		...app,
		fills: app.fills.map((f) => ({ ...f, paint: tintVectorPaint(f.paint, tintColor, strength) })),
		strokes: app.strokes.map((s) => ({
			...s,
			paint: tintVectorPaint(s.paint, tintColor, strength)
		}))
	}
}

function cloneNodeWithTint(node: VectorNode, tintColor?: string, tintStrength = 0): VectorNode {
	const copy = structuredClone(node)
	if (!tintColor || tintStrength <= 1e-3) return copy
	const walk = (n: VectorNode) => {
		if (n.type === 'group') {
			for (const ch of n.children) walk(ch)
		} else {
			n.appearance = tintAppearance(n.appearance, tintColor, tintStrength)
		}
	}
	walk(copy)
	return copy
}

/** Recolors all solid fills inside a symbol master's VectorScene (live master edit helper). */
export function recolorSymbolMasterScene(scene: VectorScene, fillHex: string): VectorScene {
	const next = structuredClone(scene)
	const walk = (n: VectorNode) => {
		if (n.type === 'group') {
			for (const ch of n.children) walk(ch)
			return
		}
		for (const f of n.appearance.fills) {
			if (f.paint.kind === 'solid') {
				f.paint = { ...f.paint, color: fillHex }
			}
		}
	}
	walk(next.root)
	return next
}

/**
 * Expands a `VectorSymbolSetSpec` into positioned, scaled, rotated, tinted child `VectorGroupNode`s
 * using the current master `VectorSymbolDef`. Used by renderer, SVG exporter, and Break Link!
 */
export function materializeSymbolSetChildren(
	symbolSet: VectorSymbolSetSpec,
	symbols: readonly VectorSymbolDef[]
): VectorGroupNode[] {
	const symMap = new Map<string, VectorSymbolDef>()
	for (const s of symbols) symMap.set(s.id, s)

	const out: VectorGroupNode[] = []
	for (const inst of symbolSet.instances) {
		const def = symMap.get(inst.symbolId) ?? symMap.get(symbolSet.symbolId)
		if (!def) continue
		const vb = def.scene.viewBox
		const halfW = vb.x + vb.width * 0.5
		const halfH = vb.y + vb.height * 0.5
		// Center master at origin, then apply instance scale/rotation/translation
		const centerToOrigin: readonly [number, number, number, number, number, number] = [
			1,
			0,
			0,
			1,
			-halfW,
			-halfH
		]
		const placeMat = composeMatrix(inst.x, inst.y, inst.scale, inst.scale, inst.rotationDeg)
		const combined = multiplyMatrix(placeMat, centerToOrigin)

		const tintedRoot = cloneNodeWithTint(
			def.scene.root,
			inst.tintColor,
			inst.tintStrength
		) as VectorGroupNode
		tintedRoot.id = `${inst.id}-node`
		tintedRoot.name = `${def.name} Instance`
		tintedRoot.opacity = Math.max(0.05, Math.min(1, inst.opacity))
		tintedRoot.transform = multiplyMatrix(combined, tintedRoot.transform)
		out.push(tintedRoot)
	}
	return out
}

/** Synchronizes a Symbol Set group's `children` array from its live `symbolSet` + current masters. */
export function syncSymbolGroupScene(
	scene: VectorScene,
	symbols: readonly VectorSymbolDef[]
): VectorScene {
	if (!scene.root.symbolSet) return scene
	const children = materializeSymbolSetChildren(scene.root.symbolSet, symbols)
	return {
		...scene,
		root: {
			...scene.root,
			children
		}
	}
}

/** Breaks the symbol link on a Symbol Set scene, leaving ordinary editable vector groups. */
export function breakSymbolSetLink(
	scene: VectorScene,
	symbols: readonly VectorSymbolDef[]
): VectorScene {
	const synced = syncSymbolGroupScene(scene, symbols)
	const nextRoot: VectorGroupNode = { ...synced.root }
	delete nextRoot.symbolSet
	return { ...synced, root: nextRoot }
}

// Deterministic fast PRNG for reproducible scattering & unit tests
function mulberry32(seed: number): () => number {
	let a = seed >>> 0
	return () => {
		a = (a + 0x6d2b79f5) >>> 0
		let t = Math.imul(a ^ (a >>> 15), 1 | a)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

/**
 * Applies any of the **6 Illustrator Symbol Sprayer Brush Modes** along a pointer stroke:
 * - `spray`: scatter new linked instances (`Alt` erases under brush)
 * - `shift`: push instances smoothly along drag direction
 * - `size`: scale instances up (`Alt` shrinks)
 * - `spin`: rotate instances toward drag tangent (`Alt` spins counter-clockwise)
 * - `stain`: tint instances toward `opts.tintColor` (`Alt` restores master color)
 * - `screen`: lower opacity smoothly (`Alt` restores opacity to 1.0)
 */
export function applySymbolSprayerStroke(
	prev: VectorSymbolSetSpec,
	symbolId: string,
	strokePts: readonly Vec2[],
	opts: SymbolSprayerStrokeOptions
): { spec: VectorSymbolSetSpec; changed: boolean } {
	if (strokePts.length === 0) return { spec: prev, changed: false }
	const radius = Math.max(12, opts.radiusPx)
	const intensity = Math.max(0.05, Math.min(1, opts.intensity))
	const rand = mulberry32(
		opts.seed ?? Math.round((strokePts[0]!.x * 73856093) ^ (strokePts[0]!.y * 19349663) ^ prev.instances.length)
	)

	let instances: VectorSymbolInstance[] = prev.instances.map((inst) => ({ ...inst }))
	let changed = false

	if (opts.mode === 'spray') {
		if (opts.altReverse) {
			const before = instances.length
			instances = instances.filter(
				(inst) => !strokePts.some((p) => Math.hypot(inst.x - p.x, inst.y - p.y) <= radius)
			)
			changed = instances.length !== before
		} else {
			const minSpacing = Math.max(14, (radius * 0.65) / Math.max(0.4, opts.density))
			const placed: Vec2[] = []
			for (let i = 0; i < strokePts.length; i++) {
				const p = strokePts[i]!
				if (
					placed.length > 0 &&
					Math.hypot(p.x - placed[placed.length - 1]!.x, p.y - placed[placed.length - 1]!.y) <
						minSpacing
				) {
					continue
				}
				placed.push(p)
				const countHere = Math.max(1, Math.round(opts.density))
				for (let k = 0; k < countHere; k++) {
					const angle = rand() * Math.PI * 2
					const dist = countHere === 1 && strokePts.length === 1 ? 0 : Math.sqrt(rand()) * radius * 0.78
					const ix = p.x + Math.cos(angle) * dist
					const iy = p.y + Math.sin(angle) * dist
					// Avoid dense overlap right on top of existing instances
					const tooClose = instances.some(
						(ex) => Math.hypot(ex.x - ix, ex.y - iy) < Math.max(10, minSpacing * 0.45)
					)
					if (tooClose && instances.length > 0 && strokePts.length > 1) continue
					const scaleDelta = (rand() * 2 - 1) * opts.scaleJitter
					const rotDelta = (rand() * 2 - 1) * opts.rotationJitterDeg
					instances.push({
						id: makeId('syminst'),
						symbolId,
						x: Number(ix.toFixed(2)),
						y: Number(iy.toFixed(2)),
						scale: Number(Math.max(0.25, Math.min(3.5, 1 + scaleDelta)).toFixed(3)),
						rotationDeg: Number(rotDelta.toFixed(1)),
						tintStrength: 0,
						opacity: 1
					})
					changed = true
				}
			}
		}
		return {
			spec: { symbolId: prev.symbolId || symbolId, instances },
			changed
		}
	}

	// Sculpting modes (`shift`, `size`, `spin`, `stain`, `screen`) operate on existing instances along stroke
	for (let sIdx = 0; sIdx < strokePts.length; sIdx++) {
		const p = strokePts[sIdx]!
		const prevPt = sIdx > 0 ? strokePts[sIdx - 1]! : p
		const vx = p.x - prevPt.x
		const vy = p.y - prevPt.y
		const segLen = Math.hypot(vx, vy)

		for (const inst of instances) {
			const dist = Math.hypot(inst.x - p.x, inst.y - p.y)
			if (dist > radius) continue
			const falloff = 1 - dist / radius // Smooth linear/radial weight in (0..1]
			const w = falloff * intensity

			if (opts.mode === 'shift') {
				if (segLen > 0.2) {
					const dir = opts.altReverse ? -1 : 1
					inst.x = Number((inst.x + vx * w * 0.85 * dir).toFixed(2))
					inst.y = Number((inst.y + vy * w * 0.85 * dir).toFixed(2))
					changed = true
				}
			} else if (opts.mode === 'size') {
				const factor = opts.altReverse ? 1 - 0.14 * w : 1 + 0.16 * w
				const nextScale = Math.max(0.18, Math.min(5, inst.scale * factor))
				if (Math.abs(nextScale - inst.scale) > 1e-4) {
					inst.scale = Number(nextScale.toFixed(3))
					changed = true
				}
			} else if (opts.mode === 'spin') {
				if (segLen > 0.5 && !opts.altReverse) {
					const targetDeg = (Math.atan2(vy, vx) * 180) / Math.PI
					let diff = ((targetDeg - inst.rotationDeg + 540) % 360) - 180
					inst.rotationDeg = Number((inst.rotationDeg + diff * Math.min(1, w * 0.55)).toFixed(1))
					changed = true
				} else {
					const delta = (opts.altReverse ? -18 : 18) * w
					inst.rotationDeg = Number((inst.rotationDeg + delta).toFixed(1))
					changed = true
				}
			} else if (opts.mode === 'stain') {
				if (opts.altReverse) {
					const nextStr = Math.max(0, inst.tintStrength - 0.25 * w)
					if (Math.abs(nextStr - inst.tintStrength) > 1e-4) {
						inst.tintStrength = Number(nextStr.toFixed(3))
						changed = true
					}
				} else {
					inst.tintColor = opts.tintColor
					const nextStr = Math.min(1, inst.tintStrength + 0.22 * w)
					if (Math.abs(nextStr - inst.tintStrength) > 1e-4) {
						inst.tintStrength = Number(nextStr.toFixed(3))
						changed = true
					}
				}
			} else if (opts.mode === 'screen') {
				const nextOp = opts.altReverse
					? Math.min(1, inst.opacity + 0.22 * w)
					: Math.max(0.08, inst.opacity - 0.18 * w)
				if (Math.abs(nextOp - inst.opacity) > 1e-4) {
					inst.opacity = Number(nextOp.toFixed(3))
					changed = true
				}
			}
		}
	}

	return {
		spec: { symbolId: prev.symbolId || symbolId, instances },
		changed
	}
}

