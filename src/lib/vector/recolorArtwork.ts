// Global Swatches, Graphic Styles & Interactive Recolor Artwork Engine
// --------------------------------------------------------------------
// Description: Extracts distinct vector palettes across shapeSpec & VectorScene layers,
// rotates harmonies interactively on the HSB color wheel, remaps swatches, propagates
// Global Swatch updates document-wide, and ships curated Atelier Graphic Styles.

import { hexToHsb, hsbToHex, parseFlexibleHex } from '../colorMath'
import type { Layer, VectorShapeSpec } from '../types'
import { buildVectorShapeSvgDataUrl } from '../vectorShapes'
import { shapeSpecToVectorScene } from './legacyAdapter'
import { serializeVectorSceneToSvg } from './svgCodec'
import type {
	VectorAppearance,
	VectorFillEntry,
	VectorGraphicStyle,
	VectorNode,
	VectorPaint,
	VectorScene,
	VectorStrokeEntry
} from './vectorTypes'

export interface ExtractedPaletteColor {
	hex: string
	count: number
	globalSwatchId?: string
}

export interface RecolorArtworkOptions {
	hueDeltaDeg: number
	satDeltaPct: number
	brightDeltaPct: number
	/** Explicit per-source-hex overrides (normalized lowercase `#rrggbb` -> `#rrggbb`). */
	overrides?: Record<string, string>
}

export const STARTER_GRAPHIC_STYLES: readonly VectorGraphicStyle[] = [
	{
		id: 'gs-atelier-badge',
		name: 'Copper Double Badge',
		builtIn: true,
		appearance: {
			fills: [
				{
					id: 'gs-f1',
					visible: true,
					opacity: 1,
					blendMode: 'normal',
					paint: {
						kind: 'linear-gradient',
						x1: 0,
						y1: 0,
						x2: 1,
						y2: 1,
						units: 'objectBoundingBox',
						stops: [
							{ offset: 0, color: '#e58e45' },
							{ offset: 1, color: '#c4681e' }
						]
					}
				}
			],
			strokes: [
				{
					id: 'gs-s-outer',
					visible: true,
					opacity: 1,
					blendMode: 'normal',
					paint: { kind: 'solid', color: '#201815' },
					width: 10,
					align: 'outside',
					cap: 'round',
					join: 'round',
					miterLimit: 4
				},
				{
					id: 'gs-s-inner',
					visible: true,
					opacity: 0.9,
					blendMode: 'normal',
					paint: { kind: 'solid', color: '#f8f4ed' },
					width: 2.5,
					align: 'inside',
					cap: 'round',
					join: 'round',
					miterLimit: 4,
					dashArray: [6, 4],
					dashAlignToCorners: true
				}
			],
			order: ['gs-s-outer', 'gs-f1', 'gs-s-inner']
		}
	},
	{
		id: 'gs-editorial-stamp',
		name: 'Zigzag Stamp',
		builtIn: true,
		appearance: {
			fills: [
				{
					id: 'gs-z-f1',
					visible: true,
					opacity: 1,
					blendMode: 'normal',
					paint: { kind: 'solid', color: '#c4681e' }
				}
			],
			strokes: [
				{
					id: 'gs-z-s1',
					visible: true,
					opacity: 1,
					blendMode: 'normal',
					paint: { kind: 'solid', color: '#f8f4ed' },
					width: 3,
					align: 'inside',
					cap: 'round',
					join: 'round',
					miterLimit: 4
				}
			],
			effects: [
				{ id: 'gs-z-fx', kind: 'zig-zag', enabled: true, sizePx: 7, detail: 5, smooth: false }
			]
		}
	},
	{
		id: 'gs-ink-calligraphy',
		name: 'Calligraphic Ink',
		builtIn: true,
		appearance: {
			fills: [],
			strokes: [
				{
					id: 'gs-c-s1',
					visible: true,
					opacity: 1,
					blendMode: 'normal',
					paint: { kind: 'solid', color: '#201815' },
					width: 12,
					align: 'center',
					cap: 'round',
					join: 'round',
					miterLimit: 4,
					brush: { kind: 'calligraphic', presetId: 'callig-35', angleDeg: 35, roundness: 0.24 }
				}
			]
		}
	},
	{
		id: 'gs-offset-bloom',
		name: 'Offset Bloom',
		builtIn: true,
		appearance: {
			fills: [
				{
					id: 'gs-b-f1',
					visible: true,
					opacity: 0.92,
					blendMode: 'normal',
					paint: { kind: 'solid', color: '#3b6e5c' }
				}
			],
			strokes: [
				{
					id: 'gs-b-s1',
					visible: true,
					opacity: 1,
					blendMode: 'normal',
					paint: { kind: 'solid', color: '#201815' },
					width: 3,
					align: 'center',
					cap: 'round',
					join: 'round',
					miterLimit: 4
				}
			],
			effects: [{ id: 'gs-b-fx', kind: 'pucker-bloat', enabled: true, amountPct: 48 }]
		}
	},
	// === Atelier Dark Glass (3 Signature Variants) ===
	{
		id: 'gs-dark-glass-espresso',
		name: 'Dark Glass · Smoked Espresso',
		builtIn: true,
		appearance: {
			fills: [
				{
					id: 'gs-dge-base',
					visible: true,
					opacity: 0.88,
					blendMode: 'normal',
					paint: {
						kind: 'linear-gradient',
						x1: 0,
						y1: 0,
						x2: 1,
						y2: 1,
						units: 'objectBoundingBox',
						stops: [
							{ offset: 0, color: '#332721' },
							{ offset: 0.55, color: '#221a16' },
							{ offset: 1, color: '#15100d' }
						]
					}
				},
				{
					id: 'gs-dge-sheen',
					visible: true,
					opacity: 0.22,
					blendMode: 'screen',
					paint: {
						kind: 'linear-gradient',
						x1: 0,
						y1: 0,
						x2: 0.85,
						y2: 0.65,
						units: 'objectBoundingBox',
						stops: [
							{ offset: 0, color: '#f5efe6' },
							{ offset: 0.45, color: '#f5efe6' },
							{ offset: 1, color: '#241c18' }
						]
					}
				}
			],
			strokes: [
				{
					id: 'gs-dge-inner',
					visible: true,
					opacity: 0.34,
					blendMode: 'normal',
					paint: { kind: 'solid', color: '#f0e7de' },
					width: 1.5,
					align: 'inside',
					cap: 'round',
					join: 'round',
					miterLimit: 4
				},
				{
					id: 'gs-dge-outer',
					visible: true,
					opacity: 0.85,
					blendMode: 'normal',
					paint: { kind: 'solid', color: '#110c09' },
					width: 1,
					align: 'outside',
					cap: 'round',
					join: 'round',
					miterLimit: 4
				}
			],
			order: ['gs-dge-outer', 'gs-dge-base', 'gs-dge-sheen', 'gs-dge-inner']
		}
	},
	{
		id: 'gs-dark-glass-copper',
		name: 'Dark Glass · Copper Bevel',
		builtIn: true,
		appearance: {
			fills: [
				{
					id: 'gs-dgc-base',
					visible: true,
					opacity: 0.9,
					blendMode: 'normal',
					paint: {
						kind: 'linear-gradient',
						x1: 0,
						y1: 0,
						x2: 1,
						y2: 1,
						units: 'objectBoundingBox',
						stops: [
							{ offset: 0, color: '#3b2416' },
							{ offset: 0.5, color: '#211713' },
							{ offset: 1, color: '#140f0c' }
						]
					}
				},
				{
					id: 'gs-dgc-sheen',
					visible: true,
					opacity: 0.28,
					blendMode: 'screen',
					paint: {
						kind: 'linear-gradient',
						x1: 0,
						y1: 0,
						x2: 0.8,
						y2: 0.75,
						units: 'objectBoundingBox',
						stops: [
							{ offset: 0, color: '#e58e45' },
							{ offset: 0.42, color: '#c4681e' },
							{ offset: 1, color: '#1e1612' }
						]
					}
				}
			],
			strokes: [
				{
					id: 'gs-dgc-inner',
					visible: true,
					opacity: 0.88,
					blendMode: 'normal',
					paint: {
						kind: 'linear-gradient',
						x1: 0,
						y1: 0,
						x2: 1,
						y2: 1,
						units: 'objectBoundingBox',
						stops: [
							{ offset: 0, color: '#f0b67f' },
							{ offset: 0.5, color: '#c4681e' },
							{ offset: 1, color: '#6e3711' }
						]
					},
					width: 2,
					align: 'inside',
					cap: 'round',
					join: 'round',
					miterLimit: 4
				}
			],
			order: ['gs-dgc-base', 'gs-dgc-sheen', 'gs-dgc-inner']
		}
	},
	{
		id: 'gs-dark-glass-obsidian',
		name: 'Dark Glass · Obsidian Frost',
		builtIn: true,
		appearance: {
			fills: [
				{
					id: 'gs-dgo-base',
					visible: true,
					opacity: 0.78,
					blendMode: 'normal',
					paint: {
						kind: 'linear-gradient',
						x1: 0,
						y1: 0,
						x2: 0.4,
						y2: 1,
						units: 'objectBoundingBox',
						stops: [
							{ offset: 0, color: '#2b231e' },
							{ offset: 1, color: '#120e0b' }
						]
					}
				},
				{
					id: 'gs-dgo-sheen',
					visible: true,
					opacity: 0.16,
					blendMode: 'screen',
					paint: {
						kind: 'linear-gradient',
						x1: 0,
						y1: 0,
						x2: 0,
						y2: 1,
						units: 'objectBoundingBox',
						stops: [
							{ offset: 0, color: '#faf6f0' },
							{ offset: 0.35, color: '#d8cfc5' },
							{ offset: 1, color: '#14100d' }
						]
					}
				}
			],
			strokes: [
				{
					id: 'gs-dgo-inner',
					visible: true,
					opacity: 0.45,
					blendMode: 'normal',
					paint: { kind: 'solid', color: '#f5efe6' },
					width: 1.5,
					align: 'inside',
					cap: 'round',
					join: 'round',
					miterLimit: 4
				}
			],
			order: ['gs-dgo-base', 'gs-dgo-sheen', 'gs-dgo-inner']
		}
	},
	// === Atelier Écru Glass (3 Signature Variants) ===
	{
		id: 'gs-ecru-glass-satin',
		name: 'Écru Glass · Papier Satin',
		builtIn: true,
		appearance: {
			fills: [
				{
					id: 'gs-egs-base',
					visible: true,
					opacity: 0.86,
					blendMode: 'normal',
					paint: {
						kind: 'linear-gradient',
						x1: 0,
						y1: 0,
						x2: 1,
						y2: 1,
						units: 'objectBoundingBox',
						stops: [
							{ offset: 0, color: '#fdfbf7' },
							{ offset: 0.58, color: '#f5efe6' },
							{ offset: 1, color: '#ebe2d5' }
						]
					}
				},
				{
					id: 'gs-egs-sheen',
					visible: true,
					opacity: 0.55,
					blendMode: 'screen',
					paint: {
						kind: 'linear-gradient',
						x1: 0,
						y1: 0,
						x2: 0.5,
						y2: 0.65,
						units: 'objectBoundingBox',
						stops: [
							{ offset: 0, color: '#ffffff' },
							{ offset: 1, color: '#f2ece3' }
						]
					}
				}
			],
			strokes: [
				{
					id: 'gs-egs-inner',
					visible: true,
					opacity: 0.9,
					blendMode: 'normal',
					paint: { kind: 'solid', color: '#fffdf9' },
					width: 1.5,
					align: 'inside',
					cap: 'round',
					join: 'round',
					miterLimit: 4
				},
				{
					id: 'gs-egs-outer',
					visible: true,
					opacity: 0.85,
					blendMode: 'normal',
					paint: { kind: 'solid', color: '#cfc3b4' },
					width: 1,
					align: 'outside',
					cap: 'round',
					join: 'round',
					miterLimit: 4
				}
			],
			order: ['gs-egs-outer', 'gs-egs-base', 'gs-egs-sheen', 'gs-egs-inner']
		}
	},
	{
		id: 'gs-ecru-glass-copper',
		name: 'Écru Glass · Copper Glaze',
		builtIn: true,
		appearance: {
			fills: [
				{
					id: 'gs-egc-base',
					visible: true,
					opacity: 0.88,
					blendMode: 'normal',
					paint: {
						kind: 'linear-gradient',
						x1: 0,
						y1: 0,
						x2: 1,
						y2: 1,
						units: 'objectBoundingBox',
						stops: [
							{ offset: 0, color: '#fbf5ec' },
							{ offset: 0.55, color: '#f3e5d4' },
							{ offset: 1, color: '#e8d0b5' }
						]
					}
				},
				{
					id: 'gs-egc-sheen',
					visible: true,
					opacity: 0.24,
					blendMode: 'multiply',
					paint: {
						kind: 'linear-gradient',
						x1: 0,
						y1: 0,
						x2: 1,
						y2: 1,
						units: 'objectBoundingBox',
						stops: [
							{ offset: 0, color: '#ffffff' },
							{ offset: 1, color: '#e58e45' }
						]
					}
				}
			],
			strokes: [
				{
					id: 'gs-egc-inner',
					visible: true,
					opacity: 0.9,
					blendMode: 'normal',
					paint: {
						kind: 'linear-gradient',
						x1: 0,
						y1: 0,
						x2: 1,
						y2: 1,
						units: 'objectBoundingBox',
						stops: [
							{ offset: 0, color: '#e58e45' },
							{ offset: 1, color: '#c4681e' }
						]
					},
					width: 1.8,
					align: 'inside',
					cap: 'round',
					join: 'round',
					miterLimit: 4
				}
			],
			order: ['gs-egc-base', 'gs-egc-sheen', 'gs-egc-inner']
		}
	},
	{
		id: 'gs-ecru-glass-linen',
		name: 'Écru Glass · Clear Linen',
		builtIn: true,
		appearance: {
			fills: [
				{
					id: 'gs-egl-base',
					visible: true,
					opacity: 0.68,
					blendMode: 'normal',
					paint: {
						kind: 'linear-gradient',
						x1: 0,
						y1: 0,
						x2: 0.85,
						y2: 1,
						units: 'objectBoundingBox',
						stops: [
							{ offset: 0, color: '#ffffff' },
							{ offset: 1, color: '#f1e9de' }
						]
					}
				}
			],
			strokes: [
				{
					id: 'gs-egl-inner',
					visible: true,
					opacity: 0.95,
					blendMode: 'normal',
					paint: { kind: 'solid', color: '#fffefb' },
					width: 2,
					align: 'inside',
					cap: 'round',
					join: 'round',
					miterLimit: 4
				},
				{
					id: 'gs-egl-outer',
					visible: true,
					opacity: 0.72,
					blendMode: 'normal',
					paint: { kind: 'solid', color: '#bfb2a0' },
					width: 1,
					align: 'outside',
					cap: 'round',
					join: 'round',
					miterLimit: 4
				}
			],
			order: ['gs-egl-outer', 'gs-egl-base', 'gs-egl-inner']
		}
	}
]

function normHex(c?: string): string | null {
	if (!c || c === 'none' || c === 'transparent') return null
	return parseFlexibleHex(c)
}

function collectPaintColors(paint: VectorPaint, map: Map<string, ExtractedPaletteColor>): void {
	if (paint.kind === 'solid') {
		const h = normHex(paint.color)
		if (!h) return
		const prev = map.get(h)
		if (prev) {
			prev.count++
			if (!prev.globalSwatchId && paint.globalSwatchId) prev.globalSwatchId = paint.globalSwatchId
		} else {
			map.set(h, { hex: h, count: 1, globalSwatchId: paint.globalSwatchId })
		}
		return
	}
	if (
		paint.kind === 'linear-gradient' ||
		paint.kind === 'radial-gradient' ||
		paint.kind === 'conic-gradient'
	) {
		for (const st of paint.stops) {
			const h = normHex(st.color)
			if (!h) continue
			const prev = map.get(h)
			if (prev) prev.count++
			else map.set(h, { hex: h, count: 1 })
		}
	}
}

function collectAppearanceColors(
	app: VectorAppearance,
	map: Map<string, ExtractedPaletteColor>
): void {
	for (const f of app.fills) {
		if (f.visible) collectPaintColors(f.paint, map)
	}
	for (const s of app.strokes) {
		if (s.visible && s.width > 0) collectPaintColors(s.paint, map)
	}
}

function collectNodeColors(node: VectorNode, map: Map<string, ExtractedPaletteColor>): void {
	if (node.type === 'group') {
		for (const ch of node.children) collectNodeColors(ch, map)
		return
	}
	collectAppearanceColors(node.appearance, map)
}

/** Extracts all unique colors used across selected (or all) vector layers, sorted by frequency. */
export function extractVectorPaletteFromLayers(
	layers: readonly Layer[],
	targetLayerIds?: readonly string[]
): ExtractedPaletteColor[] {
	const idSet = targetLayerIds && targetLayerIds.length > 0 ? new Set(targetLayerIds) : null
	const map = new Map<string, ExtractedPaletteColor>()

	for (const l of layers) {
		if (idSet && !idSet.has(l.id)) continue
		if (l.vectorScene) {
			collectNodeColors(l.vectorScene.root, map)
			continue
		}
		if (l.shapeSpec) {
			if (l.shapeSpec.appearance) {
				collectAppearanceColors(l.shapeSpec.appearance, map)
			} else {
				const f = normHex(l.shapeSpec.fillColor)
				if (f && (l.shapeSpec.fillOpacity ?? 1) > 0.001) {
					const prev = map.get(f)
					if (prev) prev.count++
					else map.set(f, { hex: f, count: 1 })
				}
				if (l.shapeSpec.useGradient) {
					const f2 = normHex(l.shapeSpec.fillColor2)
					if (f2) {
						const prev = map.get(f2)
						if (prev) prev.count++
						else map.set(f2, { hex: f2, count: 1 })
					}
				}
				if (l.shapeSpec.strokeWidth > 0) {
					const s = normHex(l.shapeSpec.strokeColor)
					if (s) {
						const prev = map.get(s)
						if (prev) prev.count++
						else map.set(s, { hex: s, count: 1 })
					}
				}
			}
		}
	}

	return [...map.values()].sort((a, b) => b.count - a.count)
}

/** Shifts a single hex color by hue/saturation/brightness deltas while keeping achromatic tones stable. */
export function shiftHexColorHsb(
	hex: string,
	hueDeltaDeg: number,
	satDeltaPct: number,
	brightDeltaPct: number
): string {
	const clean = normHex(hex)
	if (!clean) return hex
	const hsb = hexToHsb(clean)
	const nextH = (((hsb.h + hueDeltaDeg) % 360) + 360) % 360
	const nextS =
		hsb.s < 2 && satDeltaPct <= 0 ? hsb.s : Math.max(0, Math.min(100, hsb.s + satDeltaPct))
	const nextB = Math.max(0, Math.min(100, hsb.b + brightDeltaPct))
	return hsbToHex({ h: nextH, s: nextS, b: nextB })
}

/** Builds a source->target hex map for interactive Recolor Artwork harmony rotation & overrides. */
export function buildRecolorMap(
	palette: readonly ExtractedPaletteColor[],
	opts: RecolorArtworkOptions
): Record<string, string> {
	const out: Record<string, string> = {}
	for (const item of palette) {
		const key = item.hex.toLowerCase()
		const override = opts.overrides?.[key]
		if (override) {
			out[key] = override.toLowerCase()
		} else {
			out[key] = shiftHexColorHsb(
				key,
				opts.hueDeltaDeg,
				opts.satDeltaPct,
				opts.brightDeltaPct
			).toLowerCase()
		}
	}
	return out
}

function remapPaint(
	paint: VectorPaint,
	colorMap: Readonly<Record<string, string>>,
	globalSwatchPatch?: { swatchId: string; newHex: string }
): { paint: VectorPaint; changed: boolean } {
	if (paint.kind === 'solid') {
		if (globalSwatchPatch && paint.globalSwatchId === globalSwatchPatch.swatchId) {
			if (paint.color.toLowerCase() === globalSwatchPatch.newHex.toLowerCase()) {
				return { paint, changed: false }
			}
			return { paint: { ...paint, color: globalSwatchPatch.newHex }, changed: true }
		}
		const key = normHex(paint.color)?.toLowerCase()
		const mapped = key ? colorMap[key] : undefined
		if (mapped && mapped !== key) {
			return { paint: { ...paint, color: mapped }, changed: true }
		}
		return { paint, changed: false }
	}
	if (
		paint.kind === 'linear-gradient' ||
		paint.kind === 'radial-gradient' ||
		paint.kind === 'conic-gradient'
	) {
		let changed = false
		const stops = paint.stops.map((st) => {
			const key = normHex(st.color)?.toLowerCase()
			const mapped = key ? colorMap[key] : undefined
			if (mapped && mapped !== key) {
				changed = true
				return { ...st, color: mapped }
			}
			return st
		})
		return changed ? { paint: { ...paint, stops }, changed: true } : { paint, changed: false }
	}
	return { paint, changed: false }
}

export function remapAppearanceColors(
	app: VectorAppearance,
	colorMap: Readonly<Record<string, string>>,
	globalSwatchPatch?: { swatchId: string; newHex: string }
): { appearance: VectorAppearance; changed: boolean } {
	let changed = false
	const fills: VectorFillEntry[] = app.fills.map((f) => {
		const res = remapPaint(f.paint, colorMap, globalSwatchPatch)
		if (res.changed) {
			changed = true
			return { ...f, paint: res.paint }
		}
		return f
	})
	const strokes: VectorStrokeEntry[] = app.strokes.map((s) => {
		const res = remapPaint(s.paint, colorMap, globalSwatchPatch)
		if (res.changed) {
			changed = true
			return { ...s, paint: res.paint }
		}
		return s
	})
	return changed
		? { appearance: { ...app, fills, strokes }, changed: true }
		: { appearance: app, changed: false }
}

function remapVectorNode(
	node: VectorNode,
	colorMap: Readonly<Record<string, string>>,
	globalSwatchPatch?: { swatchId: string; newHex: string }
): { node: VectorNode; changed: boolean } {
	if (node.type === 'group') {
		let changed = false
		const children = node.children.map((ch) => {
			const res = remapVectorNode(ch, colorMap, globalSwatchPatch)
			if (res.changed) changed = true
			return res.node
		})
		return changed ? { node: { ...node, children }, changed: true } : { node, changed: false }
	}
	const res = remapAppearanceColors(node.appearance, colorMap, globalSwatchPatch)
	return res.changed
		? { node: { ...node, appearance: res.appearance }, changed: true }
		: { node, changed: false }
}

function svgToDataUrl(svg: string): string {
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/** Mirrors primary fill & stroke colors from a rich `VectorAppearance` back to flat `VectorShapeSpec` fields. */
export function syncShapeSpecFromAppearance(
	spec: VectorShapeSpec,
	appearance: VectorAppearance
): VectorShapeSpec {
	const firstFill = appearance.fills.find((f) => f.visible && f.paint.kind !== 'none')
	const firstStroke = appearance.strokes.find(
		(s) => s.visible && s.width > 0 && s.paint.kind !== 'none'
	)

	let fillColor = spec.fillColor
	let fillColor2 = spec.fillColor2
	let useGradient = spec.useGradient
	let fillOpacity = firstFill ? firstFill.opacity : 0

	if (firstFill) {
		if (firstFill.paint.kind === 'solid') {
			fillColor = firstFill.paint.color
			useGradient = false
		} else if (
			firstFill.paint.kind === 'linear-gradient' ||
			firstFill.paint.kind === 'radial-gradient' ||
			firstFill.paint.kind === 'conic-gradient'
		) {
			fillColor = firstFill.paint.stops[0]?.color ?? fillColor
			fillColor2 = firstFill.paint.stops[firstFill.paint.stops.length - 1]?.color ?? fillColor2
			useGradient = true
		}
	}

	let strokeColor = spec.strokeColor
	let strokeWidth = firstStroke ? firstStroke.width : 0
	if (firstStroke) {
		if (firstStroke.paint.kind === 'solid') {
			strokeColor = firstStroke.paint.color
		} else if (
			firstStroke.paint.kind === 'linear-gradient' ||
			firstStroke.paint.kind === 'radial-gradient' ||
			firstStroke.paint.kind === 'conic-gradient'
		) {
			strokeColor = firstStroke.paint.stops[0]?.color ?? strokeColor
		}
	}

	return {
		...spec,
		fillColor,
		fillColor2,
		useGradient,
		fillOpacity,
		strokeColor,
		strokeWidth,
		appearance
	}
}

/** Ensures a `VectorShapeSpec` has a concrete `VectorAppearance` object ready for multi-layer editing. */
export function ensureShapeSpecAppearance(spec: VectorShapeSpec): VectorAppearance {
	if (spec.appearance) return structuredClone(spec.appearance)
	const scene = shapeSpecToVectorScene(spec)
	const first = scene.root.children[0]
	if (first && first.type !== 'group') {
		return structuredClone(first.appearance)
	}
	return { fills: [], strokes: [] }
}

/** Applies a source->target color map OR a Global Swatch live update to a single `Layer`. */
export function remapLayerVectorColors(
	layer: Layer,
	colorMap: Readonly<Record<string, string>>,
	globalSwatchPatch?: { swatchId: string; newHex: string }
): { layer: Layer; changed: boolean } {
	if (layer.vectorScene) {
		const res = remapVectorNode(layer.vectorScene.root, colorMap, globalSwatchPatch)
		if (!res.changed) return { layer, changed: false }
		const nextScene: VectorScene = {
			...layer.vectorScene,
			root: res.node as VectorScene['root']
		}
		const svgMarkup = serializeVectorSceneToSvg(nextScene)
		return {
			changed: true,
			layer: {
				...layer,
				vectorScene: nextScene,
				svgMarkup,
				srcDataUrl: svgToDataUrl(svgMarkup)
			}
		}
	}

	if (layer.shapeSpec) {
		if (layer.shapeSpec.appearance) {
			const res = remapAppearanceColors(layer.shapeSpec.appearance, colorMap, globalSwatchPatch)
			if (!res.changed) return { layer, changed: false }
			const nextSpec = syncShapeSpecFromAppearance(layer.shapeSpec, res.appearance)
			const scene = shapeSpecToVectorScene(nextSpec)
			const svgMarkup = serializeVectorSceneToSvg(scene)
			return {
				changed: true,
				layer: {
					...layer,
					shapeSpec: nextSpec,
					svgMarkup,
					srcDataUrl: svgToDataUrl(svgMarkup)
				}
			}
		}

		// Legacy flat shapeSpec without explicit appearance (only remaps by hex map)
		if (globalSwatchPatch) return { layer, changed: false }
		let changed = false
		let fillColor = layer.shapeSpec.fillColor
		let fillColor2 = layer.shapeSpec.fillColor2
		let strokeColor = layer.shapeSpec.strokeColor

		const fk = normHex(fillColor)?.toLowerCase()
		if (fk && colorMap[fk] && colorMap[fk] !== fk) {
			fillColor = colorMap[fk]!
			changed = true
		}
		const f2k = normHex(fillColor2)?.toLowerCase()
		if (f2k && colorMap[f2k] && colorMap[f2k] !== f2k) {
			fillColor2 = colorMap[f2k]!
			changed = true
		}
		const sk = normHex(strokeColor)?.toLowerCase()
		if (sk && colorMap[sk] && colorMap[sk] !== sk) {
			strokeColor = colorMap[sk]!
			changed = true
		}
		if (!changed) return { layer, changed: false }
		const nextSpec: VectorShapeSpec = {
			...layer.shapeSpec,
			fillColor,
			fillColor2,
			strokeColor
		}
		return {
			changed: true,
			layer: {
				...layer,
				shapeSpec: nextSpec,
				srcDataUrl: buildVectorShapeSvgDataUrl(nextSpec)
			}
		}
	}

	return { layer, changed: false }
}

/** Propagates an edited Global Swatch (`swatchId -> newHex`) to every linked vector layer in the document. */
export function propagateGlobalSwatchToLayers(
	layers: readonly Layer[],
	swatchId: string,
	newHex: string
): { layers: Layer[]; changedCount: number } {
	const clean = normHex(newHex)
	if (!clean) return { layers: [...layers], changedCount: 0 }
	let changedCount = 0
	const next = layers.map((l) => {
		const res = remapLayerVectorColors(l, {}, { swatchId, newHex: clean })
		if (res.changed) changedCount++
		return res.layer
	})
	return { layers: next, changedCount }
}
