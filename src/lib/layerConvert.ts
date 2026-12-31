// Unified 2-Tier Layer Conversion Orchestrator
// --------------------------------------------
// Description: Converts layers between Raster, Vector (Silhouette, 2-16 Color Image Trace,
// SVG->Path, 4x Text->Path, and optional NB3 AI Clean-Vectorize), Pixel-Art Sprite, and
// Dynamic Pattern Tile — supporting live preview and Replace / Duplicate output modes.

import { getEffectiveKey, runNanoBanana } from './aiClient'
import { DEFAULT_ADJUSTMENTS } from './demoProjects'
import { makeId } from './id'
import { nextDerivedLayerName, stripDerivedLayerSuffix } from './layerNaming'
import { buildRasterizedLayerRecord, renderLayerToCanvas } from './layerRasterize'
import { renderPatternSpecToCanvas } from './patternMaker'
import { quantizeRgbaToPixelArt } from './pixelQuantize'
import { renderProceduralSvgMarkup } from './proceduralSvg'
import type {
	ApiSettings,
	Layer,
	LayerConvertOptions,
	PatternLayerSpec,
	VectorPathSpec,
	VectorShapeSpec
} from './types'
import { convertShapeSpecToPath, reframeVectorPathBounds } from './vectorPath'
import { buildVectorShapeSvg, buildVectorShapeSvgDataUrl } from './vectorShapes'
import {
	computeVectorSceneStats,
	createTextOutlinesScene,
	importSvgMarkupToVectorScene,
	renderVectorSceneToCanvas,
	serializeVectorSceneToSvg
} from './vector'
import {
	parseSvgMarkupToVectorRegions,
	type TracedVectorRegion,
	traceRgbaMulticolorToVectorRegions,
	traceRgbaSilhouetteToVectorPath
} from './vectorTrace'
import { renderTextToCanvas } from './webgl/compositor'

export interface LayerConversionResult {
	previewDataUrl: string
	layers: Layer[]
	groupName?: string
	summary: string
	historyLabel: string
	aiCostUsd?: number
}

function loadImage(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image()
		img.onload = () => resolve(img)
		img.onerror = () => reject(new Error('Failed to decode image'))
		img.src = src
	})
}

function rgbaToDataUrl(rgba: Uint8ClampedArray, width: number, height: number): string {
	const c = document.createElement('canvas')
	c.width = width
	c.height = height
	const ctx = c.getContext('2d')!
	const copy = new Uint8ClampedArray(rgba.length)
	copy.set(rgba)
	ctx.putImageData(new ImageData(copy, width, height), 0, 0)
	return c.toDataURL('image/png')
}

function scaleVectorPath(spec: VectorPathSpec, sx: number, sy: number): VectorPathSpec {
	return {
		...spec,
		subPaths: spec.subPaths.map((sp) => ({
			...sp,
			nodes: sp.nodes.map((n) => ({
				...n,
				x: n.x * sx,
				y: n.y * sy,
				inX: n.inX * sx,
				inY: n.inY * sy,
				outX: n.outX * sx,
				outY: n.outY * sy
			}))
		}))
	}
}

function buildVectorLayerFromRegion(
	sourceLayer: Layer,
	region: TracedVectorRegion,
	name: string,
	strokeOnly = false,
	includeStroke = false
): Layer {
	const strokeW = strokeOnly
		? 2
		: includeStroke
			? Math.max(1.5, region.strokeWidth ?? 1.5)
			: (region.strokeWidth ?? 0)
	const fillOp = strokeOnly ? 0 : (region.fillOpacity ?? 1)
	const reframed = reframeVectorPathBounds(
		region.path,
		sourceLayer.x,
		sourceLayer.y,
		Math.max(1, strokeW)
	)
	const shapeSpec: VectorShapeSpec = {
		kind: 'path',
		width: reframed.width,
		height: reframed.height,
		fillColor: region.color,
		fillOpacity: fillOp,
		strokeColor: region.strokeColor ?? (includeStroke ? '#201815' : region.color),
		strokeWidth: strokeW,
		path: reframed.path
	}
	const svgMarkup = buildVectorShapeSvg(shapeSpec)
	const sx = sourceLayer.scaleX || 1
	const sy = sourceLayer.scaleY || 1
	const localOffX = reframed.x - sourceLayer.x
	const localOffY = reframed.y - sourceLayer.y
	const nextX =
		sx < 0
			? sourceLayer.x + (sourceLayer.width - localOffX - reframed.width) * Math.abs(sx)
			: sourceLayer.x + localOffX * Math.abs(sx)
	const nextY =
		sy < 0
			? sourceLayer.y + (sourceLayer.height - localOffY - reframed.height) * Math.abs(sy)
			: sourceLayer.y + localOffY * Math.abs(sy)
	const next: Layer = {
		...sourceLayer,
		id: makeId('path'),
		name,
		kind: 'svg',
		x: nextX,
		y: nextY,
		width: reframed.width,
		height: reframed.height,
		svgMarkup,
		shapeSpec,
		srcDataUrl: buildVectorShapeSvgDataUrl(shapeSpec),
		enabledModules: ['shape']
	}
	delete next.textStyle
	delete next.proceduralSpec
	delete next.patternSpec
	delete next.gradientSpec
	delete next.pixelSpec
	return next
}

async function renderVectorLayersPreview(
	layers: Layer[],
	baseWidth: number,
	baseHeight: number,
	originX: number,
	originY: number,
	scaleX: number,
	scaleY: number
): Promise<string> {
	const w = Math.max(1, Math.round(baseWidth))
	const h = Math.max(1, Math.round(baseHeight))
	const c = document.createElement('canvas')
	c.width = w
	c.height = h
	const ctx = c.getContext('2d')!
	for (const l of layers) {
		if (!l.svgMarkup) continue
		const img = await loadImage(
			`data:image/svg+xml;charset=utf-8,${encodeURIComponent(l.svgMarkup)}`
		)
		const lx = (l.x - originX) / Math.max(1e-4, Math.abs(scaleX || 1))
		const ly = (l.y - originY) / Math.max(1e-4, Math.abs(scaleY || 1))
		ctx.drawImage(img, lx, ly, l.width, l.height)
	}
	return c.toDataURL('image/png')
}

async function renderLayerAtScale(
	layer: Layer,
	scaleFactor: 1 | 2 | 4
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number } | null> {
	const w = Math.max(1, Math.round(layer.width * scaleFactor))
	const h = Math.max(1, Math.round(layer.height * scaleFactor))

	if (layer.kind === 'text' && layer.textStyle) {
		const scaledStyle = {
			...layer.textStyle,
			fontSize: layer.textStyle.fontSize * scaleFactor,
			letterSpacing: layer.textStyle.letterSpacing * scaleFactor,
			shadowBlur: layer.textStyle.shadowBlur * scaleFactor,
			shadowOffsetX: layer.textStyle.shadowOffsetX * scaleFactor,
			shadowOffsetY: layer.textStyle.shadowOffsetY * scaleFactor
		}
		const c = renderTextToCanvas(scaledStyle, w, h)
		return { canvas: c, width: c.width, height: c.height }
	}

	if (layer.kind === 'svg' && (layer.svgMarkup || layer.proceduralSpec)) {
		const rawSvg = layer.proceduralSpec
			? renderProceduralSvgMarkup(layer.proceduralSpec, w, h)
			: layer.svgMarkup!
		const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(rawSvg)}`
		const img = await loadImage(url)
		const c = document.createElement('canvas')
		c.width = w
		c.height = h
		const ctx = c.getContext('2d')!
		ctx.drawImage(img, 0, 0, w, h)
		return { canvas: c, width: w, height: h }
	}

	const base = await renderLayerToCanvas(layer)
	if (!base) return null
	if (scaleFactor === 1) return { canvas: base, width: base.width, height: base.height }

	const scaled = document.createElement('canvas')
	scaled.width = w
	scaled.height = h
	const ctx = scaled.getContext('2d')!
	ctx.imageSmoothingEnabled = layer.pixelSampling !== 'nearest' && !layer.pixelSpec
	ctx.imageSmoothingQuality = 'high'
	ctx.drawImage(base, 0, 0, w, h)
	return { canvas: scaled, width: w, height: h }
}

/**
 * Computes a complete layer conversion + live PNG preview without mutating the document store.
 */
export async function computeLayerConversion(
	layer: Layer,
	options: LayerConvertOptions,
	docSize: { width: number; height: number },
	aiSettings?: ApiSettings
): Promise<LayerConversionResult> {
	const { target } = options

	// 1. TARGET: RASTER
	if (target === 'raster') {
		const scaleFactor = options.rasterScale ?? 1
		const rendered = await renderLayerAtScale(layer, scaleFactor)
		if (!rendered) throw new Error('Could not render layer to pixels')

		const ctx = rendered.canvas.getContext('2d')!
		if (options.bakeAdjustments) {
			const { exposure, contrast, saturation } = layer.adjustments
			const bri = Math.pow(2, exposure) * 100
			const con = (1 + contrast) * 100
			const sat = (1 + saturation) * 100
			const baked = document.createElement('canvas')
			baked.width = rendered.width
			baked.height = rendered.height
			const bctx = baked.getContext('2d')!
			bctx.filter = `brightness(${bri.toFixed(1)}%) contrast(${con.toFixed(1)}%) saturate(${sat.toFixed(1)}%)`
			bctx.drawImage(rendered.canvas, 0, 0)
			ctx.clearRect(0, 0, rendered.width, rendered.height)
			ctx.drawImage(baked, 0, 0)
		}

		const dataUrl = rendered.canvas.toDataURL('image/png')
		const rec = buildRasterizedLayerRecord(layer, dataUrl, rendered.width, rendered.height)
		rec.name = stripDerivedLayerSuffix(layer.name)
		delete rec.gradientSpec
		delete rec.pixelSpec
		rec.pixelSampling = 'smooth'
		if (scaleFactor > 1) {
			rec.scaleX = (layer.scaleX || 1) / scaleFactor
			rec.scaleY = (layer.scaleY || 1) / scaleFactor
		}
		if (options.bakeAdjustments) {
			rec.adjustments = { ...DEFAULT_ADJUSTMENTS }
		}
		return {
			previewDataUrl: dataUrl,
			layers: [rec],
			summary: `Raster ${rendered.width}×${rendered.height} px (${scaleFactor}×)`,
			historyLabel: scaleFactor > 1 ? `Rasterize (${scaleFactor}×)` : 'Rasterize Layer'
		}
	}

	// 2. TARGET: VECTOR
	if (target === 'vector') {
		// 2a. Primitive Shape -> Editable Bézier Path (exact, lossless)
		if (layer.kind === 'svg' && layer.shapeSpec && layer.shapeSpec.kind !== 'path') {
			const path = convertShapeSpecToPath(layer.shapeSpec)
			const nextSpec: VectorShapeSpec = { ...layer.shapeSpec, kind: 'path', path }
			const svgMarkup = buildVectorShapeSvg(nextSpec)
			const nextLayer: Layer = {
				...layer,
				shapeSpec: nextSpec,
				svgMarkup,
				srcDataUrl: buildVectorShapeSvgDataUrl(nextSpec)
			}
			const preview = await renderVectorLayersPreview(
				[nextLayer],
				layer.width,
				layer.height,
				layer.x,
				layer.y,
				layer.scaleX,
				layer.scaleY
			)
			const ptCount = path.subPaths.reduce((acc, s) => acc + s.nodes.length, 0)
			return {
				previewDataUrl: preview,
				layers: [nextLayer],
				summary: `Editable Bézier path · ${ptCount} anchors`,
				historyLabel: 'Convert Shape to Path'
			}
		}

		// 2b. Procedural SVG (blob-creator) or raw SVG -> Hierarchical Editable VectorScene
		if (layer.kind === 'svg' && (layer.proceduralSpec || layer.svgMarkup) && !layer.shapeSpec) {
			const rawSvg = layer.proceduralSpec
				? renderProceduralSvgMarkup(layer.proceduralSpec, layer.width, layer.height)
				: layer.svgMarkup!
			const scene = importSvgMarkupToVectorScene(
				rawSvg,
				layer.width,
				layer.height,
				layer.proceduralSpec ? 'procedural' : 'svg-import'
			)
			const stats = computeVectorSceneStats(scene)
			if (stats.nodeCount === 0) {
				throw new Error('No vector shapes found in SVG markup')
			}

			// Optionally convert fills to stroke-only wireframe when requested
			const applyStrokeOnly = (
				node: import('./vector/vectorTypes').VectorNode
			): import('./vector/vectorTypes').VectorNode => {
				if (node.type === 'group') {
					return { ...node, children: node.children.map(applyStrokeOnly) }
				}
				const primaryFill = node.appearance.fills.find((f) => f.visible && f.paint.kind !== 'none')
				const strokePaint = node.appearance.strokes[0]?.paint ??
					primaryFill?.paint ?? { kind: 'solid' as const, color: '#201815' }
				return {
					...node,
					appearance: {
						fills: [],
						strokes: [
							{
								id: makeId('str'),
								visible: true,
								paint: strokePaint,
								width: Math.max(1.5, node.appearance.strokes[0]?.width ?? 2),
								opacity: 1,
								blendMode: 'normal',
								align: 'center',
								cap: 'round',
								join: 'round',
								miterLimit: 4
							}
						]
					}
				}
			}
			const finalScene = options.strokeOnly
				? {
						...scene,
						root: applyStrokeOnly(scene.root) as import('./vector/vectorTypes').VectorGroupNode
					}
				: scene

			const inlineSvg = serializeVectorSceneToSvg(finalScene)
			const previewCanvas = renderVectorSceneToCanvas(
				finalScene,
				Math.max(1, Math.round(layer.width)),
				Math.max(1, Math.round(layer.height))
			)
			const previewDataUrl = previewCanvas.toDataURL('image/png')

			const nextLayer: Layer = {
				...layer,
				id: makeId('vec'),
				name: nextDerivedLayerName(layer.name, 'Vector'),
				kind: 'svg',
				vectorScene: finalScene,
				svgMarkup: inlineSvg,
				srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(inlineSvg)}`,
				enabledModules: ['shape']
			}
			delete nextLayer.proceduralSpec
			delete nextLayer.shapeSpec
			delete nextLayer.textStyle
			delete nextLayer.patternSpec
			delete nextLayer.gradientSpec
			delete nextLayer.pixelSpec

			return {
				previewDataUrl,
				layers: [nextLayer],
				summary: `${stats.pathCount} editable path${stats.pathCount > 1 ? 's' : ''} · ${stats.anchorCount} anchors`,
				historyLabel: 'Convert SVG to Vector Paths'
			}
		}

		// 2c. Live Text -> Exact OpenType Bézier Outlines (falls back to 4x supersampled trace if font unavailable)
		if (layer.kind === 'text' && layer.textStyle) {
			const otScene = await createTextOutlinesScene(layer.textStyle, layer.width, layer.height)
			if (otScene && otScene.root.children.length > 0) {
				const stats = computeVectorSceneStats(otScene)
				const inlineSvg = serializeVectorSceneToSvg(otScene)
				const previewCanvas = renderVectorSceneToCanvas(
					otScene,
					Math.max(1, Math.round(layer.width)),
					Math.max(1, Math.round(layer.height))
				)
				const previewDataUrl = previewCanvas
					? previewCanvas.toDataURL('image/png')
					: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(inlineSvg)}`
				const nextLayer: Layer = {
					...layer,
					id: makeId('vec'),
					name: nextDerivedLayerName(layer.name, 'Outlines'),
					kind: 'svg',
					vectorScene: otScene,
					svgMarkup: inlineSvg,
					srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(inlineSvg)}`,
					enabledModules: ['shape']
				}
				delete nextLayer.textStyle
				delete nextLayer.shapeSpec
				return {
					previewDataUrl,
					layers: [nextLayer],
					summary: `Exact OpenType outlines · ${stats.pathCount} glyph paths · ${stats.anchorCount} anchors`,
					historyLabel: 'Create Outlines'
				}
			}

			const superScale = 4
			const rendered = await renderLayerAtScale(layer, superScale)
			if (!rendered) throw new Error('Could not render text for outline tracing')
			const ctx = rendered.canvas.getContext('2d')!
			const imgData = ctx.getImageData(0, 0, rendered.width, rendered.height)
			const traced = traceRgbaSilhouetteToVectorPath(
				imgData.data,
				rendered.width,
				rendered.height,
				{
					threshold: 120,
					smoothness: options.smoothness ?? 0.25,
					cornerAngleDeg: options.cornerAngleDeg ?? 112,
					minAreaPx: 12
				}
			)
			if (!traced) throw new Error('Text produced no traceable outlines')
			const unscaledPath = scaleVectorPath(traced.path, 1 / superScale, 1 / superScale)
			const region: TracedVectorRegion = {
				color: layer.textStyle.color,
				path: unscaledPath,
				area: traced.area / (superScale * superScale)
			}
			const vecLayer = buildVectorLayerFromRegion(
				layer,
				region,
				nextDerivedLayerName(layer.name, 'Outlines'),
				Boolean(options.strokeOnly)
			)
			const preview = await renderVectorLayersPreview(
				[vecLayer],
				layer.width,
				layer.height,
				layer.x,
				layer.y,
				layer.scaleX,
				layer.scaleY
			)
			const ptCount = unscaledPath.subPaths.reduce((acc, s) => acc + s.nodes.length, 0)
			return {
				previewDataUrl: preview,
				layers: [vecLayer],
				summary: `Text outlines · ${unscaledPath.subPaths.length} contours · ${ptCount} anchors`,
				historyLabel: 'Text to Vector Paths'
			}
		}

		// 2d. Raster / Dynamic -> Vector (Silhouette, Multi-Color Image Trace, or AI Clean-Vectorize)
		const method = options.vectorMethod ?? 'silhouette'
		let sourceCanvas = await renderLayerToCanvas(layer)
		if (!sourceCanvas) throw new Error('Could not read layer pixels for vectorization')
		let aiCostUsd: number | undefined

		if (method === 'ai-clean') {
			if (!aiSettings) throw new Error('API settings required for AI Vectorize')
			const apiKey = getEffectiveKey(aiSettings.provider, aiSettings)
			if (!apiKey) {
				throw new Error('Add an OpenRouter or Gemini API key in Settings to use AI Vectorize')
			}
			const srcUrl = sourceCanvas.toDataURL('image/png')
			const res = await runNanoBanana(
				{
					action: aiSettings.provider === 'gemini-direct' ? 'svg_layering' : 'edit',
					prompt:
						'Redraw this exact subject as a crisp, ultra-clean flat vector graphic illustration with bold clean shapes, flat solid colors (maximum 8 colors), zero gradients, zero noise, and transparent or clean solid background, keeping exact composition and silhouette.',
					sourceImageDataUrl: srcUrl,
					aspectRatio: '1:1',
					resolution: '1K',
					transparent: true,
					effort: 'minimal',
					webSearch: false
				},
				aiSettings
			)
			aiCostUsd = res.costUsd
			if (res.svgMarkup) {
				const regions = parseSvgMarkupToVectorRegions(res.svgMarkup, layer.width, layer.height)
				if (regions.length > 0) {
					const baseName = stripDerivedLayerSuffix(layer.name)
					const vecLayers = regions.map((reg, idx) =>
						buildVectorLayerFromRegion(
							layer,
							reg,
							regions.length === 1
								? nextDerivedLayerName(layer.name, 'AI Vector')
								: `${baseName} · Path ${idx + 1}`,
							Boolean(options.strokeOnly)
						)
					)
					const preview = await renderVectorLayersPreview(
						vecLayers,
						layer.width,
						layer.height,
						layer.x,
						layer.y,
						layer.scaleX,
						layer.scaleY
					)
					return {
						previewDataUrl: preview,
						layers: vecLayers,
						groupName:
							vecLayers.length > 1 ? nextDerivedLayerName(layer.name, 'AI Vector') : undefined,
						summary: `AI SVG · ${vecLayers.length} paths`,
						historyLabel: 'AI Vectorize Layer',
						aiCostUsd
					}
				}
			}
			const aiOutUrl = res.images[0]?.dataUrl
			if (aiOutUrl) {
				const aiImg = await loadImage(aiOutUrl)
				const cleanCanvas = document.createElement('canvas')
				cleanCanvas.width = layer.width
				cleanCanvas.height = layer.height
				cleanCanvas.getContext('2d')!.drawImage(aiImg, 0, 0, layer.width, layer.height)
				sourceCanvas = cleanCanvas
			}
		}

		const sctx = sourceCanvas.getContext('2d')!
		const imgData = sctx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height)

		const effectiveColorMode =
			options.traceColorMode ??
			(method === 'multicolor' || method === 'ai-clean' ? 'color' : 'auto')
		const useMultiRegion =
			method === 'multicolor' ||
			method === 'ai-clean' ||
			effectiveColorMode === 'color' ||
			effectiveColorMode === 'grayscale'

		if (useMultiRegion) {
			const regions = traceRgbaMulticolorToVectorRegions(
				imgData.data,
				sourceCanvas.width,
				sourceCanvas.height,
				{
					colorMode: effectiveColorMode === 'grayscale' ? 'grayscale' : 'color',
					ignoreWhite: options.ignoreWhite,
					colorCount: options.colorCount ?? 6,
					smoothness: options.smoothness ?? 0.45,
					cornerAngleDeg: options.cornerAngleDeg ?? 115,
					minAreaPx: options.minAreaPx ?? 24
				}
			)
			if (regions.length === 0) {
				throw new Error(
					'No traceable color regions found (try lower Min Area or uncheck Ignore White)'
				)
			}
			const baseName = stripDerivedLayerSuffix(layer.name)
			const vecLayers = regions.map((reg, idx) =>
				buildVectorLayerFromRegion(
					layer,
					reg,
					regions.length === 1
						? nextDerivedLayerName(layer.name, 'Vector')
						: `${baseName} · Color ${idx + 1}`,
					Boolean(options.strokeOnly),
					Boolean(options.includeStroke)
				)
			)
			const preview = await renderVectorLayersPreview(
				vecLayers,
				sourceCanvas.width,
				sourceCanvas.height,
				layer.x,
				layer.y,
				layer.scaleX,
				layer.scaleY
			)
			const totalPaths = regions.reduce((acc, r) => acc + r.path.subPaths.length, 0)
			const totalNodes = regions.reduce(
				(acc, r) => acc + r.path.subPaths.reduce((s, sp) => s + sp.nodes.length, 0),
				0
			)
			return {
				previewDataUrl: preview,
				layers: vecLayers,
				groupName: vecLayers.length > 1 ? nextDerivedLayerName(layer.name, 'Vector') : undefined,
				summary: `${regions.length} colors · ${totalPaths} paths · ${totalNodes} anchors`,
				historyLabel:
					method === 'ai-clean'
						? 'AI Vectorize Layer'
						: effectiveColorMode === 'grayscale'
							? 'Image Trace (Grayscale)'
							: 'Image Trace (Color)',
				aiCostUsd
			}
		}

		// Silhouette / B&W / Alpha Trace ($0 instant)
		const traced = traceRgbaSilhouetteToVectorPath(
			imgData.data,
			sourceCanvas.width,
			sourceCanvas.height,
			{
				colorMode: effectiveColorMode,
				threshold: options.threshold ?? 128,
				invertThreshold: options.invertThreshold,
				ignoreWhite: options.ignoreWhite,
				smoothness: options.smoothness ?? 0.45,
				cornerAngleDeg: options.cornerAngleDeg ?? 115,
				minAreaPx: options.minAreaPx ?? 16
			}
		)
		if (!traced) {
			throw new Error('No contour found — adjust Threshold, Mode, or Invert')
		}
		const vecLayer = buildVectorLayerFromRegion(
			layer,
			{ color: traced.fillColor, path: traced.path, area: traced.area },
			nextDerivedLayerName(layer.name, 'Vector'),
			Boolean(options.strokeOnly),
			Boolean(options.includeStroke)
		)
		const preview = await renderVectorLayersPreview(
			[vecLayer],
			sourceCanvas.width,
			sourceCanvas.height,
			layer.x,
			layer.y,
			layer.scaleX,
			layer.scaleY
		)
		const ptCount = traced.path.subPaths.reduce((acc, s) => acc + s.nodes.length, 0)
		return {
			previewDataUrl: preview,
			layers: [vecLayer],
			summary: `1 color · ${traced.path.subPaths.length} paths · ${ptCount} anchors`,
			historyLabel: 'Vectorize Silhouette'
		}
	}

	// 3. TARGET: PIXEL ART
	if (target === 'pixel-art') {
		const sourceCanvas = await renderLayerToCanvas(layer)
		if (!sourceCanvas) throw new Error('Could not read layer pixels')
		const imgData = sourceCanvas
			.getContext('2d')!
			.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height)
		const quant = quantizeRgbaToPixelArt(imgData.data, sourceCanvas.width, sourceCanvas.height, {
			pixelSize: options.pixelSize ?? 8,
			paletteId: options.paletteId ?? 'adaptive',
			paletteColors: options.paletteColors ?? 16,
			ditherMode: options.ditherMode ?? 'bayer4'
		})
		const spriteUrl = rgbaToDataUrl(quant.data, quant.width, quant.height)
		const physW = layer.width * Math.abs(layer.scaleX || 1)
		const physH = layer.height * Math.abs(layer.scaleY || 1)
		const nextLayer = buildRasterizedLayerRecord(layer, spriteUrl, quant.width, quant.height)
		nextLayer.name = nextDerivedLayerName(layer.name, 'Pixel Art')
		delete nextLayer.gradientSpec
		nextLayer.scaleX = (layer.scaleX < 0 ? -1 : 1) * (physW / Math.max(1, quant.width))
		nextLayer.scaleY = (layer.scaleY < 0 ? -1 : 1) * (physH / Math.max(1, quant.height))
		nextLayer.pixelSampling = 'nearest'
		nextLayer.pixelSpec = {
			rawSrcDataUrl: sourceCanvas.toDataURL('image/png'),
			frameW: quant.width,
			frameH: quant.height,
			params: {
				targetW: quant.width,
				targetH: quant.height,
				cols: 1,
				rows: 1,
				removeBg: false,
				bgTolerance: 24,
				alphaMode: 'binary',
				defringeStrength: 0,
				autoGridAlign: false,
				smartGridCuts: false,
				alignFrames: false,
				framePadding: 0,
				downsampleMethod: 'area',
				cleanOrphans: false,
				cleanClusters: false,
				quantize: true,
				ditherMode: options.ditherMode === 'none' ? 'none' : 'bayer4',
				outlineMode: 'none',
				outlineColor: '#130f0c',
				groundShadow: false,
				shadowOpacity: 0.35,
				seamlessTile: false,
				tileBlendWidth: 0
			}
		}
		return {
			previewDataUrl: spriteUrl,
			layers: [nextLayer],
			summary: `Pixel Art ${quant.width}×${quant.height} · ${quant.paletteHex.length} colors`,
			historyLabel: 'Convert to Pixel Art'
		}
	}

	// 4. TARGET: PATTERN TILE
	const tileCanvas = await renderLayerToCanvas(layer)
	if (!tileCanvas) throw new Error('Could not capture tile from layer')
	const tileDataUrl = tileCanvas.toDataURL('image/png')
	const patternSpec: PatternLayerSpec = {
		sourceType: 'custom',
		tileDataUrl,
		tileWidth: tileCanvas.width,
		tileHeight: tileCanvas.height,
		repeatMode: 'grid',
		tileScale: options.patternScale ?? 0.35,
		rotationDeg: 0,
		tileRotationDeg: 0,
		spacingX: 0,
		spacingY: 0,
		offsetX: 0,
		offsetY: 0,
		jitterPos: 0,
		jitterRot: 0,
		seed: 'tile'
	}
	const outW = Math.max(64, docSize.width)
	const outH = Math.max(64, docSize.height)
	const tileImg = await loadImage(tileDataUrl)
	const patCanvas = renderPatternSpecToCanvas(patternSpec, tileImg, outW, outH)
	const patUrl = patCanvas.toDataURL('image/png')
	const nextLayer: Layer = {
		...layer,
		id: makeId('pat'),
		name: nextDerivedLayerName(layer.name, 'Pattern'),
		kind: 'raster',
		x: 0,
		y: 0,
		width: outW,
		height: outH,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		srcDataUrl: patUrl,
		patternSpec,
		enabledModules: ['pattern']
	}
	delete nextLayer.shapeSpec
	delete nextLayer.svgMarkup
	delete nextLayer.textStyle
	delete nextLayer.proceduralSpec
	delete nextLayer.gradientSpec
	delete nextLayer.pixelSpec
	delete nextLayer.smartSourceId
	return {
		previewDataUrl: patUrl,
		layers: [nextLayer],
		summary: `Live Pattern Tile (${tileCanvas.width}×${tileCanvas.height}px)`,
		historyLabel: 'Convert to Pattern Tile'
	}
}
