// Fluid Layer Rasterization, Merging & Pixel Stamping
// ---------------------------------------------------
// Description: Converts text/SVG layers into raster PNGs while preserving exterior layer metadata
// (masks, opacity, blend mode, adjustments, perception maps, relight overrides, tags), computes
// unclipped rotated union bounds (preserving off-canvas pixels), merges layers accurately, and
// stamps vector shapes onto existing raster layers.

import { evaluateDarkroomRgb } from './darkroomMath'
import { DEFAULT_ADJUSTMENTS } from './demoProjects'
import { makeId } from './id'
import { renderPatternSpecToCanvas } from './patternMaker'
import { proceduralSvgToDataUrl, renderProceduralSvgMarkup } from './proceduralSvg'
import { sanitizeSvgMarkup } from './svgParser'
import type { BlendMode, Layer, LayerModuleId, StudioDocument, VectorShapeSpec } from './types'
import { buildVectorShapeSvg } from './vectorShapes'
import { renderTextToCanvas } from './webgl/compositor'

const BLEND_TO_COMPOSITE_OP: Record<BlendMode, GlobalCompositeOperation> = {
	normal: 'source-over',
	multiply: 'multiply',
	screen: 'screen',
	overlay: 'overlay',
	darken: 'darken',
	lighten: 'lighten',
	'color-dodge': 'color-dodge',
	'color-burn': 'color-burn',
	'hard-light': 'hard-light',
	'soft-light': 'soft-light',
	difference: 'difference',
	exclusion: 'exclusion'
}

export interface RectBounds {
	x: number
	y: number
	width: number
	height: number
}

/** Axis-aligned bounding box of a single layer in artboard coordinates (unclipped — keeps exterior data). */
export function computeLayerArtBounds(
	layer: Pick<Layer, 'x' | 'y' | 'width' | 'height' | 'scaleX' | 'scaleY' | 'rotation'>
): RectBounds {
	const w = Math.max(1, layer.width * Math.abs(layer.scaleX || 1))
	const h = Math.max(1, layer.height * Math.abs(layer.scaleY || 1))
	if (!layer.rotation) {
		return {
			x: Math.floor(layer.x),
			y: Math.floor(layer.y),
			width: Math.max(1, Math.ceil(layer.x + w) - Math.floor(layer.x)),
			height: Math.max(1, Math.ceil(layer.y + h) - Math.floor(layer.y))
		}
	}
	const cx = layer.x + w * 0.5
	const cy = layer.y + h * 0.5
	const rad = (layer.rotation * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const hw = w * 0.5
	const hh = h * 0.5
	const corners = [
		[-hw, -hh],
		[hw, -hh],
		[hw, hh],
		[-hw, hh]
	]
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const [dx, dy] of corners) {
		const px = cx + dx * cos - dy * sin
		const py = cy + dx * sin + dy * cos
		if (px < minX) minX = px
		if (py < minY) minY = py
		if (px > maxX) maxX = px
		if (py > maxY) maxY = py
	}
	const x0 = Math.floor(minX)
	const y0 = Math.floor(minY)
	return {
		x: x0,
		y: y0,
		width: Math.max(1, Math.ceil(maxX) - x0),
		height: Math.max(1, Math.ceil(maxY) - y0)
	}
}

/** Exact union AABB across multiple layers (supports negative/off-canvas coordinates). */
export function computeLayersUnionBounds(
	layers: ReadonlyArray<
		Pick<Layer, 'x' | 'y' | 'width' | 'height' | 'scaleX' | 'scaleY' | 'rotation'>
	>
): RectBounds | null {
	if (layers.length === 0) return null
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const l of layers) {
		const b = computeLayerArtBounds(l)
		if (b.x < minX) minX = b.x
		if (b.y < minY) minY = b.y
		if (b.x + b.width > maxX) maxX = b.x + b.width
		if (b.y + b.height > maxY) maxY = b.y + b.height
	}
	return {
		x: minX,
		y: minY,
		width: Math.max(1, maxX - minX),
		height: Math.max(1, maxY - minY)
	}
}

/** Retains all effect/modifier modules when converting text/SVG/pattern layers into raster pixels. */
export function stripSourceKindModules(
	modules: LayerModuleId[] | undefined,
	fromKind: Layer['kind']
): LayerModuleId[] | undefined {
	if (!modules) return undefined
	const drops = new Set<LayerModuleId>(
		fromKind === 'svg'
			? ['shape', 'procedural', 'pattern']
			: fromKind === 'text'
				? ['text']
				: ['pattern']
	)
	const next = modules.filter((m) => !drops.has(m))
	return next.length > 0 ? next : undefined
}

/** Converts a layer descriptor to raster while preserving all exterior metadata (Photoshop semantics). */
export function buildRasterizedLayerRecord(
	layer: Layer,
	srcDataUrl: string,
	renderedWidth: number,
	renderedHeight: number
): Layer {
	const next: Layer = {
		...layer,
		kind: 'raster',
		width: Math.max(1, Math.round(renderedWidth)),
		height: Math.max(1, Math.round(renderedHeight)),
		srcDataUrl,
		enabledModules: stripSourceKindModules(layer.enabledModules, layer.kind)
	}
	delete next.textStyle
	delete next.svgMarkup
	delete next.shapeSpec
	delete next.proceduralSpec
	delete next.patternSpec
	delete next.smartSourceId
	return next
}

function loadImage(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image()
		img.onload = () => resolve(img)
		img.onerror = () => reject(new Error('Failed to decode layer source image'))
		img.src = src
	})
}

async function applyOpacityMaskToCanvas(
	sourceCanvas: HTMLCanvasElement,
	maskDataUrl: string,
	inverted: boolean
): Promise<HTMLCanvasElement> {
	const maskImg = await loadImage(maskDataUrl)
	const w = sourceCanvas.width
	const h = sourceCanvas.height
	const maskCanvas = document.createElement('canvas')
	maskCanvas.width = w
	maskCanvas.height = h
	const mctx = maskCanvas.getContext('2d')
	if (!mctx) return sourceCanvas
	mctx.drawImage(maskImg, 0, 0, w, h)
	const imgData = mctx.getImageData(0, 0, w, h)
	const d = imgData.data
	for (let i = 0; i < d.length; i += 4) {
		const luma = Math.round(d[i]! * 0.299 + d[i + 1]! * 0.587 + d[i + 2]! * 0.114)
		const alpha = inverted ? 255 - luma : luma
		d[i] = 255
		d[i + 1] = 255
		d[i + 2] = 255
		d[i + 3] = alpha
	}
	mctx.putImageData(imgData, 0, 0)

	const out = document.createElement('canvas')
	out.width = w
	out.height = h
	const octx = out.getContext('2d')
	if (!octx) return sourceCanvas
	octx.drawImage(sourceCanvas, 0, 0)
	octx.globalCompositeOperation = 'destination-in'
	octx.drawImage(maskCanvas, 0, 0)
	return out
}

export async function renderLayerToCanvas(layer: Layer): Promise<HTMLCanvasElement | null> {
	if (typeof document === 'undefined') return null
	const w = Math.max(1, Math.round(layer.width))
	const h = Math.max(1, Math.round(layer.height))

	if (layer.kind === 'text' && layer.textStyle) {
		return renderTextToCanvas(layer.textStyle, w, h)
	}

	const canvas = document.createElement('canvas')
	canvas.width = w
	canvas.height = h
	const ctx = canvas.getContext('2d')
	if (!ctx) return null

	if (layer.patternSpec) {
		let tileUrl = layer.patternSpec.tileDataUrl
		if (!tileUrl && layer.patternSpec.proceduralSpec) {
			const svg = renderProceduralSvgMarkup(layer.patternSpec.proceduralSpec, 320, 320)
			tileUrl = proceduralSvgToDataUrl(svg)
		}
		const tileImg = tileUrl ? await loadImage(tileUrl).catch(() => null) : null
		return renderPatternSpecToCanvas(layer.patternSpec, tileImg, w, h, canvas)
	}

	if (layer.kind === 'svg' && layer.svgMarkup) {
		const safe = sanitizeSvgMarkup(layer.svgMarkup)
		const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safe)}`
		const img = await loadImage(url)
		ctx.drawImage(img, 0, 0, w, h)
		return canvas
	}

	if (layer.srcDataUrl) {
		const img = await loadImage(layer.srcDataUrl)
		ctx.drawImage(img, 0, 0, w, h)
	}
	return canvas
}

export async function rasterizeLayerToDataUrl(
	layer: Layer
): Promise<{ dataUrl: string; width: number; height: number } | null> {
	const canvas = await renderLayerToCanvas(layer)
	if (!canvas) return null
	return {
		dataUrl: canvas.toDataURL('image/png'),
		width: canvas.width,
		height: canvas.height
	}
}

function drawTransformedLayer(
	ctx: CanvasRenderingContext2D,
	source: HTMLCanvasElement,
	layer: Layer,
	originX: number,
	originY: number
): void {
	const sx = layer.scaleX || 1
	const sy = layer.scaleY || 1
	const drawW = layer.width * Math.abs(sx)
	const drawH = layer.height * Math.abs(sy)
	const cx = layer.x - originX + drawW * 0.5
	const cy = layer.y - originY + drawH * 0.5
	ctx.save()
	ctx.globalAlpha = Math.min(1, Math.max(0, layer.opacity))
	ctx.globalCompositeOperation = BLEND_TO_COMPOSITE_OP[layer.blendMode] ?? 'source-over'
	ctx.translate(cx, cy)
	if (layer.rotation) ctx.rotate((layer.rotation * Math.PI) / 180)
	ctx.scale(sx < 0 ? -1 : 1, sy < 0 ? -1 : 1)
	ctx.drawImage(source, -drawW * 0.5, -drawH * 0.5, drawW, drawH)
	ctx.restore()
}

/** Applies an Adjustment Layer's full Darkroom/Tone/Wheels/Curves grade onto a Canvas2D buffer in place. */
export async function applyAdjustmentLayerToCanvas2D(
	ctx: CanvasRenderingContext2D,
	layer: Layer,
	originX = 0,
	originY = 0
): Promise<void> {
	const w = ctx.canvas.width
	const h = ctx.canvas.height
	if (w <= 0 || h <= 0) return
	const effOp = Math.max(0, Math.min(1, layer.opacity))
	if (effOp <= 0.001) return

	let maskData: Uint8ClampedArray | null = null
	if (layer.maskDataUrl && !layer.maskDisabled && (layer.maskMode ?? 'opacity') === 'opacity') {
		const maskImg = await loadImage(layer.maskDataUrl).catch(() => null)
		if (maskImg) {
			const mc = document.createElement('canvas')
			mc.width = w
			mc.height = h
			const mctx = mc.getContext('2d')
			if (mctx) {
				mctx.drawImage(maskImg, layer.x - originX, layer.y - originY, layer.width, layer.height)
				maskData = mctx.getImageData(0, 0, w, h).data
			}
		}
	}

	const imgData = ctx.getImageData(0, 0, w, h)
	const d = imgData.data
	const maskInv = Boolean(layer.maskInverted)
	const maskDen = Math.max(0, Math.min(1, layer.maskDensity ?? 1))
	for (let i = 0; i < d.length; i += 4) {
		const a = d[i + 3]!
		if (a === 0) continue
		let mWeight = effOp
		if (maskData) {
			const raw = (maskData[i]! / 255) * (maskData[i + 3]! / 255)
			const m = maskInv ? 1 - raw : raw
			mWeight *= 1 - maskDen + m * maskDen
		}
		if (mWeight <= 0.001) continue
		const r0 = d[i]! / 255
		const g0 = d[i + 1]! / 255
		const b0 = d[i + 2]! / 255
		const [gr, gg, gb] = evaluateDarkroomRgb([r0, g0, b0], layer.adjustments)
		d[i] = Math.round((r0 + (gr - r0) * mWeight) * 255)
		d[i + 1] = Math.round((g0 + (gg - g0) * mWeight) * 255)
		d[i + 2] = Math.round((b0 + (gb - b0) * mWeight) * 255)
	}
	ctx.putImageData(imgData, 0, 0)
}

/** Composites 2+ layers (bottom-to-top order) onto their full unclipped union bounding box (or explicit fixedBounds). */
export async function mergeLayersToRaster(
	layersBottomToTop: Layer[],
	mergedName?: string,
	fixedBounds?: RectBounds
): Promise<Layer | null> {
	if (typeof document === 'undefined' || layersBottomToTop.length === 0) return null
	const contentLayers = layersBottomToTop.filter((l) => l.kind !== 'adjustment')
	const bounds =
		fixedBounds ??
		computeLayersUnionBounds(contentLayers.length > 0 ? contentLayers : layersBottomToTop)
	if (!bounds) return null

	const canvas = document.createElement('canvas')
	canvas.width = bounds.width
	canvas.height = bounds.height
	const ctx = canvas.getContext('2d')
	if (!ctx) return null

	for (const layer of layersBottomToTop) {
		if (layer.kind === 'adjustment') {
			await applyAdjustmentLayerToCanvas2D(ctx, layer, bounds.x, bounds.y)
			continue
		}
		let src = await renderLayerToCanvas(layer)
		if (!src) continue
		if (layer.maskDataUrl && layer.maskMode === 'opacity') {
			src = await applyOpacityMaskToCanvas(src, layer.maskDataUrl, Boolean(layer.maskInverted))
		}
		drawTransformedLayer(ctx, src, layer, bounds.x, bounds.y)
	}

	const base = layersBottomToTop[0]!
	const top = layersBottomToTop[layersBottomToTop.length - 1]!
	return {
		id: makeId('layer'),
		name:
			mergedName ??
			(layersBottomToTop.length === 2
				? `${base.name} + ${top.name}`
				: `Merged (${layersBottomToTop.length})`),
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: bounds.x,
		y: bounds.y,
		width: bounds.width,
		height: bounds.height,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: top.zDepth,
		srcDataUrl: canvas.toDataURL('image/png'),
		clippedToBelow: base.clippedToBelow,
		groupId: base.groupId,
		colorTag: base.colorTag,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
}

/** Stamps a vector shape directly into an existing layer's pixels, expanding to union bounds so exterior pixels stay intact. */
export async function stampVectorShapeOntoLayer(
	layer: Layer,
	spec: VectorShapeSpec & { x: number; y: number }
): Promise<{
	dataUrl: string
	x: number
	y: number
	width: number
	height: number
} | null> {
	if (typeof document === 'undefined') return null
	const shapeW = Math.max(8, Math.round(spec.width))
	const shapeH = Math.max(8, Math.round(spec.height))
	const shapeBox = {
		x: Math.round(spec.x),
		y: Math.round(spec.y),
		width: shapeW,
		height: shapeH,
		scaleX: 1,
		scaleY: 1,
		rotation: 0
	}
	const bounds = computeLayersUnionBounds([layer, shapeBox])
	if (!bounds) return null

	const canvas = document.createElement('canvas')
	canvas.width = bounds.width
	canvas.height = bounds.height
	const ctx = canvas.getContext('2d')
	if (!ctx) return null

	const existingCanvas = await renderLayerToCanvas(layer)
	if (existingCanvas) {
		const sx = layer.scaleX || 1
		const sy = layer.scaleY || 1
		const drawW = layer.width * Math.abs(sx)
		const drawH = layer.height * Math.abs(sy)
		const cx = layer.x - bounds.x + drawW * 0.5
		const cy = layer.y - bounds.y + drawH * 0.5
		ctx.save()
		ctx.translate(cx, cy)
		if (layer.rotation) ctx.rotate((layer.rotation * Math.PI) / 180)
		ctx.scale(sx < 0 ? -1 : 1, sy < 0 ? -1 : 1)
		ctx.drawImage(existingCanvas, -drawW * 0.5, -drawH * 0.5, drawW, drawH)
		ctx.restore()
	}

	const normalizedSpec: VectorShapeSpec = {
		...spec,
		width: shapeW,
		height: shapeH,
		cornerRadius: spec.cornerRadius ?? (spec.kind === 'rounded-rect' ? 24 : undefined),
		sides: spec.sides ?? (spec.kind === 'star' ? 5 : spec.kind === 'polygon' ? 6 : undefined)
	}
	const safeSvg = sanitizeSvgMarkup(buildVectorShapeSvg(normalizedSpec))
	const shapeImg = await loadImage(
		`data:image/svg+xml;charset=utf-8,${encodeURIComponent(safeSvg)}`
	)
	ctx.drawImage(shapeImg, shapeBox.x - bounds.x, shapeBox.y - bounds.y, shapeW, shapeH)

	return {
		dataUrl: canvas.toDataURL('image/png'),
		x: bounds.x,
		y: bounds.y,
		width: bounds.width,
		height: bounds.height
	}
}

/** Pure helper returning a shallow document clone with all `isAiGuide` annotation layers stripped out for export. */
export function stripAiGuideLayers(doc: StudioDocument): StudioDocument {
	if (!doc.layers.some((l) => l.isAiGuide)) return doc
	return {
		...doc,
		layers: doc.layers.filter((l) => !l.isAiGuide)
	}
}

/**
 * Composites all visible `layer.isAiGuide` layers (raster strokes, arrows, vector shapes, text callouts)
 * into a single artboard-sized transparent PNG data URL ready for Nano Banana 3 `doodleImageDataUrl`.
 */
export async function rasterizeVisibleAiGuides(doc: StudioDocument): Promise<string | undefined> {
	if (typeof document === 'undefined') return undefined
	const guides = doc.layers.filter((l) => l.isAiGuide && l.visible && l.opacity > 0.005)
	if (guides.length === 0) return undefined

	const canvas = document.createElement('canvas')
	canvas.width = Math.max(16, Math.round(doc.width))
	canvas.height = Math.max(16, Math.round(doc.height))
	const ctx = canvas.getContext('2d')
	if (!ctx) return undefined

	let drewAny = false
	for (const layer of guides) {
		const rendered = await renderLayerToCanvas(layer)
		if (!rendered) continue
		const sx = layer.scaleX || 1
		const sy = layer.scaleY || 1
		const drawW = layer.width * Math.abs(sx)
		const drawH = layer.height * Math.abs(sy)
		const cx = layer.x + drawW * 0.5
		const cy = layer.y + drawH * 0.5
		ctx.save()
		ctx.globalAlpha = Math.max(0.05, Math.min(1, layer.opacity))
		ctx.translate(cx, cy)
		if (layer.rotation) ctx.rotate((layer.rotation * Math.PI) / 180)
		ctx.scale(sx < 0 ? -1 : 1, sy < 0 ? -1 : 1)
		ctx.drawImage(rendered, -drawW * 0.5, -drawH * 0.5, drawW, drawH)
		ctx.restore()
		drewAny = true
	}

	return drewAny ? canvas.toDataURL('image/png') : undefined
}
