// Legacy Layer <-> Unified VectorScene Upcaster
// ---------------------------------------------
// Description: Lazily upcasts legacy shapeSpec, proceduralSpec, and raw svgMarkup layers into
// cached VectorScene instances so every vector layer in ImageLab immediately gains synchronous
// infinite-zoom rendering, Outline View (Ctrl+Y), Isolation Mode, and true inline SVG export.

import { makeId } from '../id'
import { renderProceduralSvgMarkup } from '../proceduralSvg'
import type { BrandKit, Layer, VectorShapeSpec } from '../types'
import { convertShapeSpecToPath } from '../vectorPath'
import { IDENTITY_MATRIX } from './matrix2d'
import { importSvgMarkupToVectorScene } from './svgCodec'
import type {
	VectorAppearance,
	VectorFillEntry,
	VectorGroupNode,
	VectorPathNode,
	VectorScene,
	VectorStrokeEntry
} from './vectorTypes'

/** Returns true if raw SVG uses exotic SVG features (filters or embedded raster images) better left to browser SVG decode. */
export function svgNeedsBrowserImageFallback(svgMarkup?: string): boolean {
	if (!svgMarkup) return false
	return /<(?:filter|fe[A-Z]|image|foreignObject)\b/i.test(svgMarkup)
}

/** Converts a legacy `VectorShapeSpec` into a canonical `VectorScene` without losing gradient or dash metadata. */
export function shapeSpecToVectorScene(spec: VectorShapeSpec): VectorScene {
	const w = Math.max(1, spec.width)
	const h = Math.max(1, spec.height)
	const path = spec.kind === 'path' && spec.path ? spec.path : convertShapeSpecToPath(spec)
	const fills: VectorFillEntry[] = []
	const fillOp = spec.fillOpacity ?? 1

	if (
		spec.kind !== 'line' &&
		fillOp > 0 &&
		spec.fillColor !== 'transparent' &&
		spec.fillColor !== 'none'
	) {
		if (spec.useGradient && spec.fillColor2) {
			const rad = (((spec.gradientAngle ?? 45) - 90) * Math.PI) / 180
			const dx = Math.cos(rad) * 0.5
			const dy = Math.sin(rad) * 0.5
			fills.push({
				id: 'fill-0',
				visible: true,
				opacity: fillOp,
				blendMode: 'normal',
				paint: {
					kind: 'linear-gradient',
					x1: 0.5 - dx,
					y1: 0.5 - dy,
					x2: 0.5 + dx,
					y2: 0.5 + dy,
					units: 'objectBoundingBox',
					stops: [
						{ offset: 0, color: spec.fillColor },
						{ offset: 1, color: spec.fillColor2 }
					]
				}
			})
		} else {
			fills.push({
				id: 'fill-0',
				visible: true,
				opacity: fillOp,
				blendMode: 'normal',
				paint: { kind: 'solid', color: spec.fillColor }
			})
		}
	}

	const strokes: VectorStrokeEntry[] = []
	if (spec.strokeWidth > 0 && spec.strokeColor !== 'transparent' && spec.strokeColor !== 'none') {
		const dashArray = path.strokeDasharray
			? path.strokeDasharray
					.trim()
					.split(/[\s,]+/)
					.map(Number)
					.filter((n) => Number.isFinite(n) && n >= 0)
			: undefined
		strokes.push({
			id: 'stroke-0',
			visible: true,
			opacity: 1,
			blendMode: 'normal',
			paint: { kind: 'solid', color: spec.strokeColor },
			width: spec.strokeWidth,
			align: 'center',
			cap: path.strokeLinecap ?? 'round',
			join: path.strokeLinejoin ?? 'round',
			miterLimit: 4,
			dashArray: dashArray && dashArray.length > 0 ? dashArray : undefined
		})
	}

	const appearance: VectorAppearance = spec.appearance ? spec.appearance : { fills, strokes }
	const pathNode: VectorPathNode = {
		type: 'path',
		id: 'shape-path',
		name: spec.kind === 'path' ? 'Path' : spec.kind,
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: IDENTITY_MATRIX,
		path,
		appearance,
		...(spec.mesh ? { mesh: spec.mesh } : {})
	}

	const root: VectorGroupNode = {
		type: 'group',
		id: makeId('vroot'),
		name: 'Vector Root',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: IDENTITY_MATRIX,
		children: [pathNode]
	}

	return {
		version: 1,
		viewBox: { x: 0, y: 0, width: w, height: h },
		root,
		sourceKind: 'native'
	}
}

const shapeSceneCache = new WeakMap<VectorShapeSpec, VectorScene>()
const procSceneCache = new WeakMap<object, { key: string; scene: VectorScene }>()
const svgSceneCache = new Map<string, VectorScene>()

/**
 * Resolves a cached `VectorScene` for any vector-capable `Layer`:
 * 1. Native `layer.vectorScene` (zero overhead)
 * 2. Legacy `layer.shapeSpec` (unless it carries a raster patternFill)
 * 3. Live `layer.proceduralSpec` (`blob-creator` SVG parsed directly into a VectorScene)
 * 4. Raw `layer.svgMarkup` (when it does not require SVG `<filter>`/`<image>` browser decode)
 */
export function resolveLayerVectorScene(layer: Layer, brandKit?: BrandKit): VectorScene | null {
	if (layer.vectorScene) return layer.vectorScene

	if (layer.shapeSpec && !layer.shapeSpec.patternFill) {
		let cached = shapeSceneCache.get(layer.shapeSpec)
		if (!cached) {
			cached = shapeSpecToVectorScene(layer.shapeSpec)
			shapeSceneCache.set(layer.shapeSpec, cached)
		}
		return cached
	}

	if (layer.proceduralSpec) {
		const w = Math.max(32, Math.round(layer.width))
		const h = Math.max(32, Math.round(layer.height))
		const bkKey = brandKit ? brandKit.swatches.map((s) => s.hex).join(',') : ''
		const key = `${w}x${h}:${bkKey}`
		const prev = procSceneCache.get(layer.proceduralSpec)
		if (prev && prev.key === key) return prev.scene
		const svg = renderProceduralSvgMarkup(layer.proceduralSpec, w, h, brandKit)
		if (svgNeedsBrowserImageFallback(svg)) return null
		const scene = importSvgMarkupToVectorScene(svg, w, h, 'procedural')
		procSceneCache.set(layer.proceduralSpec, { key, scene })
		return scene
	}

	if (layer.kind === 'svg' && layer.svgMarkup && !svgNeedsBrowserImageFallback(layer.svgMarkup)) {
		const w = Math.max(1, Math.round(layer.width))
		const h = Math.max(1, Math.round(layer.height))
		const key = `${w}x${h}:${layer.svgMarkup.length}:${layer.svgMarkup.slice(0, 64)}:${layer.svgMarkup.slice(-64)}`
		let cached = svgSceneCache.get(key)
		if (!cached) {
			if (svgSceneCache.size > 64) svgSceneCache.clear()
			cached = importSvgMarkupToVectorScene(layer.svgMarkup, w, h, 'svg-import')
			svgSceneCache.set(key, cached)
		}
		return cached
	}

	return null
}

/** Returns true if a layer benefits from infinite-zoom frustum compositing (vectors, procedural SVGs, text, or vector masks). */
export function isLayerCrispVectorOrText(layer: Layer): boolean {
	if (!layer.visible) return false
	return Boolean(
		layer.vectorScene ||
		layer.shapeSpec ||
		layer.proceduralSpec ||
		(layer.vectorMask && !layer.vectorMaskDisabled) ||
		layer.kind === 'svg' ||
		layer.kind === 'text' ||
		layer.srcDataUrl?.startsWith('data:image/svg+xml')
	)
}
