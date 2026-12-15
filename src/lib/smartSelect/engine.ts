// Unified Smart Selection Engine (Tier 0 / Tier 1 / Tier 2 / Tier 3)
// ------------------------------------------------------------------
// Description: Orchestrates artboard-aligned layer/composite sampling, Tier-0 instant CIELAB
// Smart Wand, Quick Select Brush, Color/Luma/Depth/Normal Range, Guided Filter Edge Refine,
// Tier-1 local WebGPU EdgeTAM/SlimSAM hover & +/- pins, Tier-2 local BiRefNet-Lite Select Subject,
// and Tier-3 BYOK Nano Banana 3 semantic text-to-selection.

import { runNanoBanana } from '../aiClient'
import { rasterizeLayerToDataUrl } from '../layerRasterize'
import { loadImageElement, prepareAlignedSource, unpadImageResult } from '../perceptionAlign'
import { buildRasterSelectionFromAlpha, rasterizeSelectionToAlpha } from '../selectionMask'
import type {
	ApiSettings,
	CanvasSelection,
	Layer,
	PerceptionUvTransform,
	SelectionPoint,
	SmartObjectPin,
	SmartRangeKind,
	StudioDocument
} from '../types'
import type { ImageLabCompositor } from '../webgl/compositor'
import { refineSelectionEdgeAlpha } from './guidedFilter'
import {
	decodeSmartObjectInWorker,
	encodeImageInWorker,
	NeuralCancelledError,
	runLocalSubjectMatte
} from './neuralClient'
import {
	computeColorRangeAlpha,
	computeDepthRangeAlpha,
	computeLuminosityRangeAlpha,
	computeNormalAngleAlpha,
	computeSmartBrushAlpha,
	computeSmartWandAlpha
} from './tier0'

export interface SampledArtboardBuffer {
	rgba: Uint8ClampedArray
	bufW: number
	bufH: number
	scaleX: number
	scaleY: number
	imageKey: string
	dataUrl?: string
}

function fastStringHash(str: string): string {
	let h = 2166136261
	const step = Math.max(1, Math.floor(str.length / 256))
	for (let i = 0; i < str.length; i += step) {
		h ^= str.charCodeAt(i)
		h = Math.imul(h, 16777619)
	}
	return `${str.length}:${(h >>> 0).toString(36)}`
}

async function renderLayerSourceToArtboard(
	doc: StudioDocument,
	layer: Layer,
	sourceUrl: string,
	bufW: number,
	bufH: number,
	uvXform?: PerceptionUvTransform
): Promise<Uint8ClampedArray | null> {
	if (typeof document === 'undefined') return null
	const img = await loadImageElement(sourceUrl)
	const canvas = document.createElement('canvas')
	canvas.width = bufW
	canvas.height = bufH
	const ctx = canvas.getContext('2d')
	if (!ctx) return null

	const sxDoc = bufW / Math.max(1, doc.width)
	const syDoc = bufH / Math.max(1, doc.height)
	const absW = layer.width * Math.abs(layer.scaleX)
	const absH = layer.height * Math.abs(layer.scaleY)
	const cx = (layer.x + absW * 0.5) * sxDoc
	const cy = (layer.y + absH * 0.5) * syDoc
	const dw = absW * sxDoc
	const dh = absH * syDoc

	ctx.save()
	ctx.translate(cx, cy)
	ctx.rotate((layer.rotation * Math.PI) / 180)
	ctx.scale(layer.scaleX < 0 ? -1 : 1, layer.scaleY < 0 ? -1 : 1)
	if (uvXform) {
		const ox = (uvXform.offsetX ?? 0) * dw
		const oy = (uvXform.offsetY ?? 0) * dh
		const ux = uvXform.scaleX ?? 1
		const uy = uvXform.scaleY ?? 1
		ctx.drawImage(img, -dw * 0.5 * ux + ox, -dh * 0.5 * uy + oy, dw * ux, dh * uy)
	} else {
		ctx.drawImage(img, -dw * 0.5, -dh * 0.5, dw, dh)
	}
	ctx.restore()
	return ctx.getImageData(0, 0, bufW, bufH).data
}

/**
 * Samples either the active layer or the full composited canvas into an artboard-aligned RGBA buffer
 * capped at `maxDim` (keeping Tier-0 < 5ms and Tier-1/2 neural fast even on 8K documents).
 */
export async function captureSelectionSampleBuffer(
	doc: StudioDocument,
	targetLayer: Layer | null,
	sampleAllLayers: boolean,
	compositor: ImageLabCompositor | null,
	maxDim = 1024
): Promise<SampledArtboardBuffer | null> {
	if (typeof document === 'undefined') return null
	const scale = Math.min(1, maxDim / Math.max(1, doc.width, doc.height))
	const bufW = Math.max(16, Math.round(doc.width * scale))
	const bufH = Math.max(16, Math.round(doc.height * scale))
	const scaleX = doc.width / bufW
	const scaleY = doc.height / bufH

	if (sampleAllLayers && compositor) {
		const dataUrl = await compositor.exportCanvasDataUrl(doc, true)
		const img = await loadImageElement(dataUrl)
		const c = document.createElement('canvas')
		c.width = bufW
		c.height = bufH
		const ctx = c.getContext('2d')
		if (!ctx) return null
		ctx.drawImage(img, 0, 0, bufW, bufH)
		const rgba = ctx.getImageData(0, 0, bufW, bufH).data
		const imageKey = `comp:${doc.id}:${bufW}x${bufH}:${fastStringHash(dataUrl)}`
		return { rgba, bufW, bufH, scaleX, scaleY, imageKey, dataUrl }
	}

	if (!targetLayer) return null
	let srcUrl = targetLayer.srcDataUrl
	if (!srcUrl && targetLayer.kind !== 'raster') {
		const rendered = await rasterizeLayerToDataUrl(targetLayer)
		srcUrl = rendered?.dataUrl
	}
	if (!srcUrl) return null
	const rgba = await renderLayerSourceToArtboard(doc, targetLayer, srcUrl, bufW, bufH)
	if (!rgba) return null
	const imageKey = `layer:${targetLayer.id}:${bufW}x${bufH}:${targetLayer.x},${targetLayer.y},${targetLayer.scaleX},${targetLayer.scaleY},${targetLayer.rotation}:${fastStringHash(srcUrl)}`
	return { rgba, bufW, bufH, scaleX, scaleY, imageKey, dataUrl: srcUrl }
}

export async function runSmartWandSelection(
	doc: StudioDocument,
	targetLayer: Layer | null,
	artX: number,
	artY: number,
	opts: {
		tolerance: number
		contiguous: boolean
		sampleAllLayers: boolean
		featherPx: number
		compositor: ImageLabCompositor | null
	}
): Promise<CanvasSelection | null> {
	const sample = await captureSelectionSampleBuffer(
		doc,
		targetLayer,
		opts.sampleAllLayers,
		opts.compositor,
		1280
	)
	if (!sample) return null
	const bx = artX / sample.scaleX
	const by = artY / sample.scaleY
	const alpha = computeSmartWandAlpha(sample.rgba, sample.bufW, sample.bufH, bx, by, {
		tolerance: opts.tolerance,
		contiguous: opts.contiguous
	})
	return buildRasterSelectionFromAlpha(alpha, sample.bufW, sample.bufH, doc.width, doc.height, {
		featherPx: opts.featherPx
	})
}

export async function runSmartBrushSelection(
	doc: StudioDocument,
	targetLayer: Layer | null,
	strokeArtPts: SelectionPoint[],
	brushRadiusArtPx: number,
	opts: {
		tolerance: number
		sampleAllLayers: boolean
		featherPx: number
		compositor: ImageLabCompositor | null
	}
): Promise<CanvasSelection | null> {
	const sample = await captureSelectionSampleBuffer(
		doc,
		targetLayer,
		opts.sampleAllLayers,
		opts.compositor,
		768
	)
	if (!sample) return null
	const pts = strokeArtPts.map((p) => ({ x: p.x / sample.scaleX, y: p.y / sample.scaleY }))
	const radiusBuf = Math.max(2, brushRadiusArtPx / Math.max(sample.scaleX, sample.scaleY))
	const alpha = computeSmartBrushAlpha(sample.rgba, sample.bufW, sample.bufH, pts, radiusBuf, {
		tolerance: opts.tolerance
	})
	return buildRasterSelectionFromAlpha(alpha, sample.bufW, sample.bufH, doc.width, doc.height, {
		featherPx: opts.featherPx
	})
}

export async function runSmartRangeSelection(
	doc: StudioDocument,
	targetLayer: Layer | null,
	kind: SmartRangeKind,
	opts: {
		minVal: number
		maxVal: number
		softness: number
		fuzziness: number
		seedArtX?: number
		seedArtY?: number
		sampleAllLayers: boolean
		featherPx: number
		compositor: ImageLabCompositor | null
	}
): Promise<{ selection: CanvasSelection | null; notice?: string }> {
	if (kind === 'depth') {
		if (!targetLayer?.perception.depthDataUrl) {
			return {
				selection: null,
				notice:
					'Selected layer has no 3D Depth map yet — generate Depth in Relight/Inspector first.'
			}
		}
		const scale = Math.min(1, 1024 / Math.max(1, doc.width, doc.height))
		const bufW = Math.max(16, Math.round(doc.width * scale))
		const bufH = Math.max(16, Math.round(doc.height * scale))
		const depthRgba = await renderLayerSourceToArtboard(
			doc,
			targetLayer,
			targetLayer.perception.depthDataUrl,
			bufW,
			bufH,
			targetLayer.perception.depthTransform
		)
		if (!depthRgba) return { selection: null }
		const alpha = computeDepthRangeAlpha(
			depthRgba,
			bufW,
			bufH,
			opts.minVal,
			opts.maxVal,
			opts.softness
		)
		return {
			selection: buildRasterSelectionFromAlpha(alpha, bufW, bufH, doc.width, doc.height, {
				featherPx: opts.featherPx
			})
		}
	}

	if (kind === 'normal') {
		if (!targetLayer?.perception.normalDataUrl) {
			return {
				selection: null,
				notice:
					'Selected layer has no 3D Normal map yet — generate Normals in Relight/Inspector first.'
			}
		}
		const scale = Math.min(1, 1024 / Math.max(1, doc.width, doc.height))
		const bufW = Math.max(16, Math.round(doc.width * scale))
		const bufH = Math.max(16, Math.round(doc.height * scale))
		const normalRgba = await renderLayerSourceToArtboard(
			doc,
			targetLayer,
			targetLayer.perception.normalDataUrl,
			bufW,
			bufH,
			targetLayer.perception.normalTransform
		)
		if (!normalRgba) return { selection: null }
		const sx = (opts.seedArtX ?? doc.width * 0.5) / (doc.width / bufW)
		const sy = (opts.seedArtY ?? doc.height * 0.5) / (doc.height / bufH)
		const alpha = computeNormalAngleAlpha(
			normalRgba,
			bufW,
			bufH,
			sx,
			sy,
			Math.max(5, Math.min(90, opts.fuzziness))
		)
		return {
			selection: buildRasterSelectionFromAlpha(alpha, bufW, bufH, doc.width, doc.height, {
				featherPx: opts.featherPx
			})
		}
	}

	const sample = await captureSelectionSampleBuffer(
		doc,
		targetLayer,
		opts.sampleAllLayers,
		opts.compositor,
		768
	)
	if (!sample) return { selection: null }

	if (kind === 'luminosity') {
		const alpha = computeLuminosityRangeAlpha(
			sample.rgba,
			sample.bufW,
			sample.bufH,
			opts.minVal,
			opts.maxVal,
			opts.softness
		)
		return {
			selection: buildRasterSelectionFromAlpha(
				alpha,
				sample.bufW,
				sample.bufH,
				doc.width,
				doc.height,
				{
					featherPx: opts.featherPx
				}
			)
		}
	}

	// Color range sampled at clicked point
	const sx = Math.max(
		0,
		Math.min(sample.bufW - 1, Math.round((opts.seedArtX ?? doc.width * 0.5) / sample.scaleX))
	)
	const sy = Math.max(
		0,
		Math.min(sample.bufH - 1, Math.round((opts.seedArtY ?? doc.height * 0.5) / sample.scaleY))
	)
	const o = (sy * sample.bufW + sx) * 4
	const alpha = computeColorRangeAlpha(
		sample.rgba,
		sample.bufW,
		sample.bufH,
		[sample.rgba[o]!, sample.rgba[o + 1]!, sample.rgba[o + 2]!],
		opts.fuzziness
	)
	return {
		selection: buildRasterSelectionFromAlpha(
			alpha,
			sample.bufW,
			sample.bufH,
			doc.width,
			doc.height,
			{
				featherPx: opts.featherPx
			}
		)
	}
}

/**
 * Tier-0 Fast Guided Filter Edge Refinement ("Refine Hair / Edges", 0 MB, < 15 ms):
 * Snaps any selection's boundary onto fine hair strands and sharp image contours.
 */
export async function runGuidedEdgeRefineSelection(
	doc: StudioDocument,
	targetLayer: Layer | null,
	sel: CanvasSelection,
	opts: {
		radius?: number
		shiftPx?: number
		contrast?: number
		sampleAllLayers: boolean
		compositor: ImageLabCompositor | null
	}
): Promise<CanvasSelection | null> {
	const sample = await captureSelectionSampleBuffer(
		doc,
		targetLayer,
		opts.sampleAllLayers,
		opts.compositor,
		1280
	)
	if (!sample) return null
	const r = await rasterizeSelectionToAlpha(
		sel,
		doc.width,
		doc.height,
		Math.max(sample.bufW, sample.bufH)
	)
	if (!r) return null
	// Ensure guide & mask match exact grid dimensions
	let maskAlpha = r.alpha
	if (r.bufW !== sample.bufW || r.bufH !== sample.bufH) {
		const resampled = new Uint8Array(sample.bufW * sample.bufH)
		for (let y = 0; y < sample.bufH; y++) {
			const sy = Math.min(r.bufH - 1, Math.floor((y * r.bufH) / sample.bufH))
			for (let x = 0; x < sample.bufW; x++) {
				const sx = Math.min(r.bufW - 1, Math.floor((x * r.bufW) / sample.bufW))
				resampled[y * sample.bufW + x] = r.alpha[sy * r.bufW + sx]!
			}
		}
		maskAlpha = resampled
	}
	const refined = refineSelectionEdgeAlpha(sample.rgba, maskAlpha, sample.bufW, sample.bufH, {
		radius: opts.radius ?? 6,
		shiftPx: opts.shiftPx ?? 0,
		contrast: opts.contrast ?? 0.18
	})
	return buildRasterSelectionFromAlpha(refined, sample.bufW, sample.bufH, doc.width, doc.height, {
		featherPx: sel.featherPx
	})
}

/**
 * Tier-1 Interactive Neural Smart Object (EdgeTAM / SlimSAM on local WebGPU/WASM):
 * Encodes image once per layer revision, then decodes +/- pins and optional box in < 15 ms.
 */
export async function runNeuralSmartObjectSelection(
	doc: StudioDocument,
	targetLayer: Layer | null,
	pins: SmartObjectPin[],
	opts: {
		box?: { x0: number; y0: number; x1: number; y1: number }
		sampleAllLayers: boolean
		featherPx: number
		refineEdges?: boolean
		compositor: ImageLabCompositor | null
	}
): Promise<{
	selection: CanvasSelection | null
	backend: 'webgpu' | 'wasm' | 'tier0-fallback'
	modelId: string
	iouScore: number
	sampleMeta?: {
		imageKey: string
		bufW: number
		bufH: number
		scaleX: number
		scaleY: number
	}
}> {
	const sample = await captureSelectionSampleBuffer(
		doc,
		targetLayer,
		opts.sampleAllLayers,
		opts.compositor,
		768
	)
	if (!sample) {
		return { selection: null, backend: 'tier0-fallback', modelId: 'none', iouScore: 0 }
	}
	const sampleMeta = {
		imageKey: sample.imageKey,
		bufW: sample.bufW,
		bufH: sample.bufH,
		scaleX: sample.scaleX,
		scaleY: sample.scaleY
	}

	try {
		await encodeImageInWorker(sample.imageKey, sample.rgba, sample.bufW, sample.bufH)
		const pts: Array<[number, number]> = pins.map((p) => [
			Math.max(0, Math.min(sample.bufW - 1, p.x / sample.scaleX)),
			Math.max(0, Math.min(sample.bufH - 1, p.y / sample.scaleY))
		])
		const labels: Array<1 | 0> = pins.map((p) => p.label)
		const boxBuf: [number, number, number, number] | undefined = opts.box
			? [
					Math.min(opts.box.x0, opts.box.x1) / sample.scaleX,
					Math.min(opts.box.y0, opts.box.y1) / sample.scaleY,
					Math.max(opts.box.x0, opts.box.x1) / sample.scaleX,
					Math.max(opts.box.y0, opts.box.y1) / sample.scaleY
				]
			: undefined

		const res = await decodeSmartObjectInWorker(sample.imageKey, pts, labels, boxBuf)
		const alpha = opts.refineEdges
			? refineSelectionEdgeAlpha(sample.rgba, res.alpha, sample.bufW, sample.bufH, {
					radius: 5,
					contrast: 0.2
				})
			: res.alpha
		const selection = buildRasterSelectionFromAlpha(
			alpha,
			sample.bufW,
			sample.bufH,
			doc.width,
			doc.height,
			{ featherPx: opts.featherPx }
		)
		return {
			selection,
			backend: res.backend,
			modelId: res.modelId,
			iouScore: res.iouScore,
			sampleMeta
		}
	} catch (err) {
		if (err instanceof NeuralCancelledError) {
			throw err
		}
		// Graceful offline / non-WebGPU fallback using Tier-0 perceptual edge-snapping flood
		const pos = pins.find((p) => p.label === 1)
		if (!pos) {
			return { selection: null, backend: 'tier0-fallback', modelId: 'cielab-fallback', iouScore: 0 }
		}
		const rawAlpha = computeSmartWandAlpha(
			sample.rgba,
			sample.bufW,
			sample.bufH,
			pos.x / sample.scaleX,
			pos.y / sample.scaleY,
			{ tolerance: 24, contiguous: true }
		)
		const alpha = refineSelectionEdgeAlpha(sample.rgba, rawAlpha, sample.bufW, sample.bufH, {
			radius: 5
		})
		return {
			selection: buildRasterSelectionFromAlpha(
				alpha,
				sample.bufW,
				sample.bufH,
				doc.width,
				doc.height,
				{
					featherPx: opts.featherPx
				}
			),
			backend: 'tier0-fallback',
			modelId: 'cielab-fallback',
			iouScore: 0.7
		}
	}
}

/**
 * Tier-2 One-Click Local Select Subject (BiRefNet-Lite WebGPU, MIT license, $0):
 * Produces true 8-bit translucent hair/fur/glass alpha matting locally.
 */
export async function runLocalSelectSubject(
	doc: StudioDocument,
	targetLayer: Layer | null,
	opts: {
		sampleAllLayers: boolean
		featherPx: number
		compositor: ImageLabCompositor | null
	}
): Promise<{
	selection: CanvasSelection | null
	backend: 'webgpu' | 'wasm'
	modelId: string
}> {
	const sample = await captureSelectionSampleBuffer(
		doc,
		targetLayer,
		opts.sampleAllLayers,
		opts.compositor,
		768
	)
	if (!sample) throw new Error('No visible image content to select subject from')
	const res = await runLocalSubjectMatte(sample.rgba, sample.bufW, sample.bufH)
	const selection = buildRasterSelectionFromAlpha(
		res.alpha,
		sample.bufW,
		sample.bufH,
		doc.width,
		doc.height,
		{ featherPx: opts.featherPx }
	)
	return { selection, backend: res.backend, modelId: res.modelId }
}

/**
 * Tier-3 Semantic Text-to-Selection (BYOK Nano Banana 3):
 * Runs geometry-locked RGBA cutout isolation for natural-language queries ("all brass jewelry",
 * "glass reflections", "people in background") and extracts the exact 8-bit alpha selection.
 */
export async function runSemanticPromptSelection(
	doc: StudioDocument,
	targetLayer: Layer | null,
	prompt: string,
	settings: ApiSettings,
	opts: {
		sampleAllLayers: boolean
		featherPx: number
		compositor: ImageLabCompositor | null
		signal?: AbortSignal
	}
): Promise<{
	selection: CanvasSelection | null
	costUsd: number
	providerUsed: 'openrouter' | 'gemini-direct'
	modelUsed: string
	promptTokens: number
	reasoningTokens: number
	imageTokens: number
	durationMs: number
}> {
	const query = prompt.trim()
	if (!query) throw new Error('Enter what you want to select (e.g. "the brass necklace" or "sky")')

	let sourceDataUrl: string | null = null
	let targetBox = { x: 0, y: 0, width: doc.width, height: doc.height }
	if (opts.sampleAllLayers && opts.compositor) {
		sourceDataUrl = await opts.compositor.exportCanvasDataUrl(doc, false)
	} else if (targetLayer) {
		sourceDataUrl =
			targetLayer.srcDataUrl ?? (await rasterizeLayerToDataUrl(targetLayer))?.dataUrl ?? null
		targetBox = {
			x: targetLayer.x,
			y: targetLayer.y,
			width: targetLayer.width * Math.abs(targetLayer.scaleX),
			height: targetLayer.height * Math.abs(targetLayer.scaleY)
		}
	}
	if (!sourceDataUrl) throw new Error('No source image available for semantic selection')

	const prepared = await prepareAlignedSource(sourceDataUrl, 'transparent')
	const response = await runNanoBanana(
		{
			action: 'cutout',
			prompt: query,
			resolution: '1K',
			aspectRatio: prepared.aspectRatio,
			transparent: true,
			effort: 'minimal',
			webSearch: false,
			sourceImageDataUrl: prepared.preparedDataUrl,
			sourcePadded: prepared.padded
		},
		settings,
		opts.signal
	)
	const firstImg = response.images[0]
	if (!firstImg?.dataUrl) {
		throw new Error('Semantic selector returned no image output')
	}
	const unpaddedUrl = prepared.padded
		? (await unpadImageResult(firstImg.dataUrl, prepared)).dataUrl
		: firstImg.dataUrl

	const img = await loadImageElement(unpaddedUrl)
	const scale = Math.min(1, 1024 / Math.max(1, doc.width, doc.height))
	const bufW = Math.max(16, Math.round(doc.width * scale))
	const bufH = Math.max(16, Math.round(doc.height * scale))
	const c = document.createElement('canvas')
	c.width = bufW
	c.height = bufH
	const ctx = c.getContext('2d')
	if (!ctx)
		return {
			selection: null,
			costUsd: response.costUsd,
			providerUsed: response.providerUsed,
			modelUsed: response.modelUsed,
			promptTokens: response.promptTokens,
			reasoningTokens: response.reasoningTokens,
			imageTokens: response.imageTokens,
			durationMs: response.durationMs
		}

	const sxDoc = bufW / Math.max(1, doc.width)
	const syDoc = bufH / Math.max(1, doc.height)
	if (!opts.sampleAllLayers && targetLayer) {
		const cx = (targetBox.x + targetBox.width * 0.5) * sxDoc
		const cy = (targetBox.y + targetBox.height * 0.5) * syDoc
		const dw = targetBox.width * sxDoc
		const dh = targetBox.height * syDoc
		ctx.save()
		ctx.translate(cx, cy)
		ctx.rotate((targetLayer.rotation * Math.PI) / 180)
		ctx.scale(targetLayer.scaleX < 0 ? -1 : 1, targetLayer.scaleY < 0 ? -1 : 1)
		ctx.drawImage(img, -dw * 0.5, -dh * 0.5, dw, dh)
		ctx.restore()
	} else {
		ctx.drawImage(img, 0, 0, bufW, bufH)
	}

	const data = ctx.getImageData(0, 0, bufW, bufH).data
	const alpha = new Uint8Array(bufW * bufH)
	for (let i = 0; i < alpha.length; i++) {
		alpha[i] = data[i * 4 + 3]!
	}

	const selection = buildRasterSelectionFromAlpha(alpha, bufW, bufH, doc.width, doc.height, {
		featherPx: opts.featherPx
	})
	return {
		selection,
		costUsd: response.costUsd,
		providerUsed: response.providerUsed,
		modelUsed: response.modelUsed,
		promptTokens: response.promptTokens,
		reasoningTokens: response.reasoningTokens,
		imageTokens: response.imageTokens,
		durationMs: response.durationMs
	}
}
