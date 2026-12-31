// Vector Symbols & 6-Mode Symbol Sprayer Engine (blob-creator Atelier Edition)
// ----------------------------------------------------------------------------
// Description: Manages reusable document-level VectorSymbolDef masters, 12 curated blob-creator
// Atelier starter symbols (<= 30 paths each, cached in memory), 1-click procedural Remix,
// luminance-preserving multi-tone Master Recolor, Brand Kit Sync, all 6 Illustrator Symbol Sprayer
// brush modes (Spray · Shift · Size · Spin · Stain · Screen), tint blending, and Break Link.

import { hexToHsb, hsbToHex, parseFlexibleHex } from '../colorMath'
import { makeId } from '../id'
import {
	createDefaultProceduralSpec,
	makeRandomSeed,
	renderProceduralSvgMarkup
} from '../proceduralSvg'
import type { BrandKit, Layer, SymbolSprayerMode } from '../types'
import { computeVectorNodeBounds, type Vec2 } from './bezierMath'
import { resolveLayerVectorScene } from './legacyAdapter'
import { IDENTITY_MATRIX, composeMatrix, multiplyMatrix } from './matrix2d'
import { importSvgMarkupToVectorScene } from './svgCodec'
import type {
	VectorAppearance,
	VectorGroupNode,
	VectorNode,
	VectorPaint,
	VectorScene,
	VectorSymbolCategory,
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

interface BlobStarterPreset {
	id: string
	name: string
	category: Exclude<VectorSymbolCategory, 'custom'>
	generatorId: string
	seed: string
	paletteId: string
	params: Record<string, unknown>
}

const BLOB_STARTER_PRESETS: readonly BlobStarterPreset[] = [
	// Botanical & Organic (4)
	{
		id: 'sym-blob-sprig',
		name: 'Botanical Sprig',
		category: 'botanical',
		generatorId: 'leaf',
		seed: 'atelier-sprig-01',
		paletteId: 'botanical-sage',
		params: {
			style: 'sprig',
			leafShape: 'lanceolate',
			stems: 1,
			leaves: 7,
			arrangement: 'alternate',
			blossoms: 'dots',
			veins: true,
			fillMode: 'solid',
			strokeWidth: 1.6,
			scale: 0.9
		}
	},
	{
		id: 'sym-blob-rosette',
		name: 'Folia Rosette',
		category: 'botanical',
		generatorId: 'leaf',
		seed: 'atelier-rosette-02',
		paletteId: 'terracotta-linen',
		params: {
			style: 'rosette',
			leafShape: 'ovate',
			stems: 1,
			leaves: 8,
			blossoms: 'none',
			veins: true,
			fillMode: 'solid',
			strokeWidth: 1.5,
			scale: 0.88
		}
	},
	{
		id: 'sym-blob-stone',
		name: 'Organic Pebble',
		category: 'botanical',
		generatorId: 'blob',
		seed: 'atelier-stone-03',
		paletteId: 'atelier-copper',
		params: {
			shapeMode: 'organic',
			points: 7,
			variance: 0.24,
			smoothness: 1,
			layers: 2,
			layerSpread: 0.12,
			fillMode: 'solid',
			strokeWidth: 3,
			scale: 0.88
		}
	},
	{
		id: 'sym-blob-cells',
		name: 'Botanical Cells',
		category: 'botanical',
		generatorId: 'cellular',
		seed: 'atelier-cells-04',
		paletteId: 'botanical-sage',
		params: {
			style: 'organic',
			cells: 12,
			irregularity: 0.32,
			relaxation: 1,
			inset: 0.16,
			roundness: 0.82,
			strokeWidth: 1.8,
			shading: 'flat',
			colorFlow: 'scattered',
			nuclei: false,
			frame: 'rounded'
		}
	},
	// Geometric & Seals (5)
	{
		id: 'sym-blob-bauhaus',
		name: 'Bauhaus Emblem',
		category: 'geometric',
		generatorId: 'bauhaus',
		seed: 'atelier-bauhaus-05',
		paletteId: 'atelier-copper',
		params: {
			style: 'classic',
			gridSize: 3,
			subdivide: 0.15,
			density: 0.9,
			ribbonWidth: 0.24,
			pinstripe: false,
			trailingEnds: false,
			cornerRadius: 6,
			scale: 0.9
		}
	},
	{
		id: 'sym-blob-burst',
		name: 'Sunburst Seal',
		category: 'geometric',
		generatorId: 'burst',
		seed: 'atelier-burst-06',
		paletteId: 'charcoal-brass',
		params: {
			style: 'wedges',
			rays: 12,
			innerRadius: 0.24,
			variance: 0.12,
			wedgeWidth: 0.52,
			strokeWidth: 1,
			coreDot: true,
			scale: 0.9
		}
	},
	{
		id: 'sym-blob-guilloche',
		name: 'Watch Rosette',
		category: 'geometric',
		generatorId: 'guilloche',
		seed: 'atelier-rosette-07',
		paletteId: 'atelier-copper',
		params: {
			style: 'grain-dorge',
			petals: 8,
			harmonics: 2,
			strands: 4,
			phaseSpread: 0.45,
			strokeWidth: 3.4,
			modulation: 0.24,
			dialFrame: false,
			metallicSheen: false
		}
	},
	{
		id: 'sym-blob-scallop',
		name: 'Scallop Stamp',
		category: 'geometric',
		generatorId: 'mask',
		seed: 'atelier-scallop-08',
		paletteId: 'terracotta-linen',
		params: {
			shape: 'scallop',
			lobes: 12,
			depth: 0.08,
			fillMode: 'solid',
			scale: 0.9
		}
	},
	{
		id: 'sym-blob-frame',
		name: 'Atelier Seal',
		category: 'geometric',
		generatorId: 'frame',
		seed: 'atelier-seal-09',
		paletteId: 'atelier-copper',
		params: {
			style: 'art-deco',
			inset: 0.1,
			strokeWidth: 4.2,
			cornerSize: 36,
			ornamentDensity: 0.72,
			fillMode: 'duotone'
		}
	},
	// Space & Architectural (3)
	{
		id: 'sym-blob-iso',
		name: 'Iso Monolith',
		category: 'space',
		generatorId: 'isometric',
		seed: 'atelier-iso-10',
		paletteId: 'coastal-slate',
		params: {
			layout: 'cluster',
			blocks: 5,
			heightScale: 1,
			slabThickness: 0.34,
			spacing: 0.12,
			style: 'shaded',
			faceContrast: 0.12,
			strokeWidth: 1.6,
			scale: 0.88
		}
	},
	{
		id: 'sym-blob-rings',
		name: 'Orbital Rings',
		category: 'space',
		generatorId: 'rings',
		seed: 'atelier-rings-11',
		paletteId: 'atelier-copper',
		params: {
			rings: 5,
			spacing: 'harmonic',
			style: 'orbital',
			strokeWidth: 3.6,
			dashDensity: 1,
			accents: 4,
			fadeEdge: false
		}
	},
	{
		id: 'sym-blob-constellation',
		name: 'Star Chart',
		category: 'space',
		generatorId: 'constellation',
		seed: 'atelier-stars-12',
		paletteId: 'atelier-copper',
		params: {
			layout: 'radial',
			nodes: 8,
			hubCount: 2,
			connectDist: 0.45,
			maxConnections: 3,
			nodeSize: 1.45,
			nodeShape: 'circle',
			edgeWeight: 2.8,
			showFacets: true,
			showHalos: false,
			ambientStars: false,
			fadeEdge: false
		}
	}
]

function buildSymbolSceneFromBlobPreset(
	preset: BlobStarterPreset,
	brandKit?: BrandKit,
	size = 128
): VectorSymbolDef {
	const base = createDefaultProceduralSpec(preset.generatorId, {
		seed: preset.seed,
		paletteId: brandKit && brandKit.swatches.length >= 3 ? 'brand-kit' : preset.paletteId,
		brandKit,
		transparentBg: true
	})
	const spec = {
		...base,
		params: { ...base.params, ...preset.params },
		polish: { grain: 0, shadow: false, transparentBg: true }
	}
	const svg = renderProceduralSvgMarkup(spec, size, size, brandKit, { transparentBg: true })
	const imported = importSvgMarkupToVectorScene(svg, size, size)
	const scene: VectorScene = imported ?? {
		version: 1,
		viewBox: { x: 0, y: 0, width: size, height: size },
		sourceKind: 'procedural',
		root: {
			id: `${preset.id}-root`,
			name: preset.name,
			type: 'group',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			transform: IDENTITY_MATRIX,
			children: []
		}
	}
	scene.viewBox = { x: 0, y: 0, width: size, height: size }
	scene.root.name = preset.name
	return {
		id: preset.id,
		name: preset.name,
		category: preset.category,
		scene,
		createdAt: 0
	}
}

let cachedStarterSymbols: VectorSymbolDef[] | null = null

/** 12 curated zero-purple Atelier starter vector symbols powered by `blob-creator` (cached). */
export function buildStarterSymbols(): VectorSymbolDef[] {
	if (!cachedStarterSymbols) {
		cachedStarterSymbols = BLOB_STARTER_PRESETS.map((preset) =>
			buildSymbolSceneFromBlobPreset(preset)
		)
	}
	return cachedStarterSymbols.map((s) => ({ ...s, scene: structuredClone(s.scene) }))
}

/** Generates a fresh procedural `blob-creator` Atelier symbol ready for the document's Symbols panel. */
export function generateRemixBlobSymbol(
	category?: Exclude<VectorSymbolCategory, 'custom'>,
	seed?: string,
	brandKit?: BrandKit
): VectorSymbolDef {
	const pool = category
		? BLOB_STARTER_PRESETS.filter((p) => p.category === category)
		: BLOB_STARTER_PRESETS
	const seedStr = seed ?? makeRandomSeed('sym')
	let hash = 0
	for (let i = 0; i < seedStr.length; i++) {
		hash = (Math.imul(31, hash) + seedStr.charCodeAt(i)) | 0
	}
	const picked = pool[Math.abs(hash) % pool.length] ?? BLOB_STARTER_PRESETS[0]!
	const sym = buildSymbolSceneFromBlobPreset(
		{
			...picked,
			id: makeId('sym'),
			name: `${picked.name} Remix`,
			seed: seedStr
		},
		brandKit
	)
	return { ...sym, category: 'custom', createdAt: Date.now() }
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
		category: 'custom',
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

function remapPaintColors(paint: VectorPaint, mapColor: (hex: string) => string): VectorPaint {
	if (paint.kind === 'solid') {
		const norm = parseFlexibleHex(paint.color)
		return norm ? { ...paint, color: mapColor(norm) } : paint
	}
	if (
		paint.kind === 'linear-gradient' ||
		paint.kind === 'radial-gradient' ||
		paint.kind === 'conic-gradient'
	) {
		return {
			...paint,
			stops: paint.stops.map((st) => {
				const norm = parseFlexibleHex(st.color)
				return norm ? { ...st, color: mapColor(norm) } : st
			})
		}
	}
	return paint
}

function collectSymbolColors(
	scene: VectorScene
): Array<{ hex: string; count: number; sat: number }> {
	const counts = new Map<string, number>()
	const record = (raw: string) => {
		const h = parseFlexibleHex(raw)?.toLowerCase()
		if (!h) return
		counts.set(h, (counts.get(h) ?? 0) + 1)
	}
	const recordPaint = (p: VectorPaint) => {
		if (p.kind === 'solid') record(p.color)
		else if (
			p.kind === 'linear-gradient' ||
			p.kind === 'radial-gradient' ||
			p.kind === 'conic-gradient'
		) {
			for (const st of p.stops) record(st.color)
		}
	}
	const walk = (n: VectorNode) => {
		if (n.type === 'group') {
			for (const ch of n.children) walk(ch)
			return
		}
		for (const f of n.appearance.fills) if (f.visible) recordPaint(f.paint)
		for (const s of n.appearance.strokes) if (s.visible && s.width > 0) recordPaint(s.paint)
	}
	walk(scene.root)
	return Array.from(counts.entries())
		.map(([hex, count]) => ({ hex, count, sat: hexToHsb(hex).s }))
		.sort((a, b) => b.count * (0.4 + b.sat / 100) - a.count * (0.4 + a.sat / 100))
}

/**
 * Harmoniously recolors a symbol master toward `fillHex`:
 * - Single-color symbols map directly to `fillHex`.
 * - Multi-tone `blob-creator` symbols shift their dominant color to `fillHex` while rotating
 *   secondary hues and preserving dark ink / light vein contrast so detail is never flattened!
 */
export function recolorSymbolMasterScene(scene: VectorScene, fillHex: string): VectorScene {
	const targetHex = parseFlexibleHex(fillHex)?.toLowerCase() ?? '#c4681e'
	const next = structuredClone(scene)
	const palette = collectSymbolColors(next)
	if (palette.length <= 1) {
		const walkSingle = (n: VectorNode) => {
			if (n.type === 'group') {
				for (const ch of n.children) walkSingle(ch)
				return
			}
			for (const f of n.appearance.fills) {
				f.paint = remapPaintColors(f.paint, () => targetHex)
			}
			if (n.appearance.fills.length === 0) {
				for (const s of n.appearance.strokes) {
					s.paint = remapPaintColors(s.paint, () => targetHex)
				}
			}
		}
		walkSingle(next.root)
		return next
	}

	const primaryHex = palette[0]!.hex
	const pHsb = hexToHsb(primaryHex)
	const tHsb = hexToHsb(targetHex)
	const hueDelta = tHsb.h - pHsb.h
	const hasAnyFill = (() => {
		let found = false
		const check = (n: VectorNode) => {
			if (found) return
			if (n.type === 'group') n.children.forEach(check)
			else if (n.appearance.fills.some((f) => f.visible)) found = true
		}
		check(next.root)
		return found
	})()

	const transformColor = (hex: string): string => {
		const low = hex.toLowerCase()
		if (low === primaryHex) return targetHex
		const hsb = hexToHsb(low)
		// Preserve deep dark ink and bright ivory highlight veins with a gentle tint whisper
		if ((hsb.b < 24 && hsb.s < 24) || (hsb.b > 86 && hsb.s < 18)) {
			return blendHexColors(low, targetHex, 0.14)
		}
		const nextH = (hsb.h + hueDelta + 360) % 360
		const nextS = Math.max(8, Math.min(95, hsb.s * 0.65 + tHsb.s * 0.35))
		const nextB = Math.max(18, Math.min(96, hsb.b * 0.78 + tHsb.b * 0.22))
		return hsbToHex({ h: nextH, s: nextS, b: nextB })
	}

	const walk = (n: VectorNode) => {
		if (n.type === 'group') {
			for (const ch of n.children) walk(ch)
			return
		}
		for (const f of n.appearance.fills) {
			f.paint = remapPaintColors(f.paint, transformColor)
		}
		// Recolor strokes on stroke-only symbols (e.g. Guilloché, Rings, Seal) or chromatic strokes
		for (const s of n.appearance.strokes) {
			if (!hasAnyFill) {
				s.paint = remapPaintColors(s.paint, transformColor)
			} else if (s.paint.kind === 'solid') {
				const hsb = hexToHsb(s.paint.color)
				if (hsb.s >= 22 || hsb.b > 28) {
					s.paint = remapPaintColors(s.paint, transformColor)
				}
			}
		}
	}
	walk(next.root)
	return next
}

/** Remaps a symbol master's distinct colors onto the active document's Brand Kit palette. */
export function syncSymbolMasterToBrandKit(scene: VectorScene, brandKit?: BrandKit): VectorScene {
	const swatches = (brandKit?.swatches ?? [])
		.map((sw) => parseFlexibleHex(sw.hex)?.toLowerCase())
		.filter((h): h is string => Boolean(h))
	const targetSwatches =
		swatches.length > 0 ? swatches : ['#c4681e', '#201815', '#e58e45', '#4a6b53', '#efe8de']
	const next = structuredClone(scene)
	const existing = collectSymbolColors(next)
	const colorMap = new Map<string, string>()
	existing.forEach((entry, idx) => {
		colorMap.set(entry.hex, targetSwatches[idx % targetSwatches.length]!)
	})
	const remap = (hex: string) => colorMap.get(hex.toLowerCase()) ?? targetSwatches[0]!
	const walk = (n: VectorNode) => {
		if (n.type === 'group') {
			for (const ch of n.children) walk(ch)
			return
		}
		for (const f of n.appearance.fills) f.paint = remapPaintColors(f.paint, remap)
		for (const s of n.appearance.strokes) s.paint = remapPaintColors(s.paint, remap)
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
		opts.seed ??
			Math.round(
				(strokePts[0]!.x * 73856093) ^ (strokePts[0]!.y * 19349663) ^ prev.instances.length
			)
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
					const dist =
						countHere === 1 && strokePts.length === 1 ? 0 : Math.sqrt(rand()) * radius * 0.78
					const ix = p.x + Math.cos(angle) * dist
					const iy = p.y + Math.sin(angle) * dist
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

	for (let sIdx = 0; sIdx < strokePts.length; sIdx++) {
		const p = strokePts[sIdx]!
		const prevPt = sIdx > 0 ? strokePts[sIdx - 1]! : p
		const vx = p.x - prevPt.x
		const vy = p.y - prevPt.y
		const segLen = Math.hypot(vx, vy)

		for (const inst of instances) {
			const dist = Math.hypot(inst.x - p.x, inst.y - p.y)
			if (dist > radius) continue
			const falloff = 1 - dist / radius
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
