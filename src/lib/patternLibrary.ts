// Custom Pattern Swatch Library & Motif Capture
// ---------------------------------------------
// Description: Persistent IndexedDB pattern swatch CRUD, built-in Atelier procedural starter swatches,
// and motif capture from any layer (raster/SVG/text/pattern), active selection, canvas, or uploaded file.

import { makeId } from './id'
import { rasterizeLayerToDataUrl } from './layerRasterize'
import {
	deleteCustomPatternRecord,
	loadCustomPatternRecords,
	saveCustomPatternRecord
} from './localFiles'
import {
	createDefaultProceduralSpec,
	proceduralSvgToDataUrl,
	renderProceduralSvgMarkup
} from './proceduralSvg'
import { extractLayerSelectionCutout } from './selectionOps'
import { sanitizeSvgMarkup } from './svgParser'
import type { BrandKit, CanvasSelection, CustomPatternSwatch, Layer, StudioDocument } from './types'
import type { ImageLabCompositor } from './webgl/compositor'

const MAX_SWATCH_DIM = 512

/** Built-in starter procedural tiles built deterministically via blob-creator (0 KB static weight). */
export function buildStarterProceduralSwatches(): CustomPatternSwatch[] {
	const defs: Array<{
		id: string
		name: string
		generatorId: string
		seed: string
		paletteId: string
		params?: Record<string, unknown>
		transparentBg?: boolean
		tileable?: boolean
	}> = [
		{
			id: 'starter-guilloche',
			name: 'Watch Guilloché',
			generatorId: 'guilloche',
			seed: 'atelier-guilloche-01',
			paletteId: 'charcoal-brass',
			params: { style: 'clou-de-paris', dialFrame: false, metallicSheen: true },
			transparentBg: false,
			tileable: true
		},
		{
			id: 'starter-weave',
			name: 'Kumiko Weave',
			generatorId: 'weave',
			seed: 'atelier-weave-01',
			paletteId: 'atelier-copper',
			params: { pattern: 'kumiko', fillMode: 'duotone' },
			transparentBg: false,
			tileable: true
		},
		{
			id: 'starter-terrazzo',
			name: 'Warm Terrazzo',
			generatorId: 'terrazzo',
			seed: 'atelier-terrazzo-01',
			paletteId: 'terracotta-linen',
			params: { chipCount: 44, mineralVeins: true },
			transparentBg: false,
			tileable: true
		},
		{
			id: 'starter-woodcut',
			name: 'Cedar Woodgrain',
			generatorId: 'woodcut',
			seed: 'atelier-wood-01',
			paletteId: 'atelier-copper',
			params: { style: 'woodgrain', woodTones: true, gougeMarks: true },
			transparentBg: false,
			tileable: true
		},
		{
			id: 'starter-truchet',
			name: 'Atelier Truchet Weave',
			generatorId: 'bauhaus',
			seed: 'atelier-truchet-01',
			paletteId: 'atelier-copper',
			params: { style: 'truchet', gridSize: 4, trailingEnds: false },
			transparentBg: false,
			tileable: true
		},
		{
			id: 'starter-botanical',
			name: 'Botanical Sprig',
			generatorId: 'leaf',
			seed: 'atelier-leaf-04',
			paletteId: 'botanical-sage',
			params: { style: 'sprig', leafShape: 'eucalyptus', blossoms: 'berries' },
			transparentBg: true,
			tileable: false
		},
		{
			id: 'starter-cellular',
			name: 'Terracotta Cells',
			generatorId: 'cellular',
			seed: 'atelier-cell-02',
			paletteId: 'terracotta-linen',
			params: { style: 'organic', cells: 18, shading: 'gradient' },
			transparentBg: false,
			tileable: true
		},
		{
			id: 'starter-topo',
			name: 'Contour Lines',
			generatorId: 'topo',
			seed: 'atelier-topo-03',
			paletteId: 'coastal-slate',
			params: { levels: 9, style: 'accented' },
			transparentBg: true,
			tileable: true
		}
	]

	return defs.map((d) => {
		const base = createDefaultProceduralSpec(d.generatorId, {
			seed: d.seed,
			paletteId: d.paletteId,
			transparentBg: d.transparentBg,
			tileable: d.tileable
		})
		const spec = {
			...base,
			params: { ...base.params, ...(d.params ?? {}) }
		}
		const svg = renderProceduralSvgMarkup(spec, 320, 320)
		return {
			id: d.id,
			name: d.name,
			createdAt: 0,
			width: 320,
			height: 320,
			tileDataUrl: proceduralSvgToDataUrl(svg),
			sourceKind: 'procedural',
			proceduralSpec: spec
		}
	})
}

export async function loadCustomPatterns(): Promise<CustomPatternSwatch[]> {
	return loadCustomPatternRecords()
}

export async function saveCustomPattern(swatch: CustomPatternSwatch): Promise<void> {
	await saveCustomPatternRecord(swatch)
}

export async function deleteCustomPattern(id: string): Promise<void> {
	await deleteCustomPatternRecord(id)
}

async function downscaleTileDataUrl(
	dataUrl: string,
	maxDim = MAX_SWATCH_DIM
): Promise<{ dataUrl: string; width: number; height: number }> {
	if (typeof document === 'undefined') {
		return { dataUrl, width: 256, height: 256 }
	}
	// Preserve vector SVGs untouched when compact
	if (dataUrl.startsWith('data:image/svg+xml')) {
		const img = new Image()
		img.crossOrigin = 'anonymous'
		await new Promise<void>((resolve) => {
			img.onload = () => resolve()
			img.onerror = () => resolve()
			img.src = dataUrl
		})
		return {
			dataUrl,
			width: Math.max(16, img.naturalWidth || 320),
			height: Math.max(16, img.naturalHeight || 320)
		}
	}

	const img = new Image()
	img.crossOrigin = 'anonymous'
	await new Promise<void>((resolve, reject) => {
		img.onload = () => resolve()
		img.onerror = () => reject(new Error('Failed to decode pattern tile image'))
		img.src = dataUrl
	})
	const natW = Math.max(1, img.naturalWidth)
	const natH = Math.max(1, img.naturalHeight)
	if (natW <= maxDim && natH <= maxDim) {
		return { dataUrl, width: natW, height: natH }
	}
	const scale = maxDim / Math.max(natW, natH)
	const w = Math.max(16, Math.round(natW * scale))
	const h = Math.max(16, Math.round(natH * scale))
	const c = document.createElement('canvas')
	c.width = w
	c.height = h
	const ctx = c.getContext('2d')!
	ctx.drawImage(img, 0, 0, w, h)
	return { dataUrl: c.toDataURL('image/png'), width: w, height: h }
}

/**
 * Captures ANY layer (raster, procedural SVG, vector shape, live text, or pattern) into a reusable swatch.
 */
export async function capturePatternFromLayer(
	layer: Layer,
	brandKit?: BrandKit
): Promise<CustomPatternSwatch> {
	if (layer.proceduralSpec) {
		const svg = renderProceduralSvgMarkup(
			layer.proceduralSpec,
			Math.min(512, Math.max(128, Math.round(layer.width))),
			Math.min(512, Math.max(128, Math.round(layer.height))),
			brandKit
		)
		return {
			id: makeId('pat'),
			name: layer.name || 'Procedural Motif',
			createdAt: Date.now(),
			width: Math.min(512, Math.max(128, Math.round(layer.width))),
			height: Math.min(512, Math.max(128, Math.round(layer.height))),
			tileDataUrl: proceduralSvgToDataUrl(svg),
			sourceKind: 'procedural',
			proceduralSpec: structuredClone(layer.proceduralSpec)
		}
	}

	if (layer.kind === 'svg' && layer.svgMarkup) {
		const clean = sanitizeSvgMarkup(layer.svgMarkup)
		return {
			id: makeId('pat'),
			name: layer.name || 'Vector Motif',
			createdAt: Date.now(),
			width: Math.max(16, Math.round(layer.width)),
			height: Math.max(16, Math.round(layer.height)),
			tileDataUrl: proceduralSvgToDataUrl(clean),
			sourceKind: 'layer'
		}
	}

	let rawUrl = layer.srcDataUrl
	if (!rawUrl) {
		const rendered = await rasterizeLayerToDataUrl(layer)
		rawUrl = rendered?.dataUrl
	}
	if (!rawUrl) {
		throw new Error('Selected layer has no visible pixels to capture as a pattern')
	}
	const scaled = await downscaleTileDataUrl(rawUrl)
	return {
		id: makeId('pat'),
		name: layer.name || 'Layer Pattern',
		createdAt: Date.now(),
		width: scaled.width,
		height: scaled.height,
		tileDataUrl: scaled.dataUrl,
		sourceKind: 'layer'
	}
}

export async function capturePatternFromSelection(
	doc: StudioDocument,
	layer: Layer,
	selection: CanvasSelection
): Promise<CustomPatternSwatch> {
	let targetLayer = layer
	if (!targetLayer.srcDataUrl) {
		const rendered = await rasterizeLayerToDataUrl(targetLayer)
		if (rendered?.dataUrl) {
			targetLayer = { ...targetLayer, srcDataUrl: rendered.dataUrl }
		}
	}
	const cut = await extractLayerSelectionCutout(targetLayer, selection)
	if (!cut?.dataUrl) {
		throw new Error('Selection contains no visible pixels on the active layer')
	}
	const scaled = await downscaleTileDataUrl(cut.dataUrl)
	return {
		id: makeId('pat'),
		name: `${doc.name} · Selection`,
		createdAt: Date.now(),
		width: scaled.width,
		height: scaled.height,
		tileDataUrl: scaled.dataUrl,
		sourceKind: 'selection'
	}
}

export async function capturePatternFromCanvas(
	doc: StudioDocument,
	compositor: ImageLabCompositor | null
): Promise<CustomPatternSwatch> {
	if (!compositor) throw new Error('Viewport compositor unavailable')
	const raw = await compositor.exportCanvasDataUrl(doc, true)
	const scaled = await downscaleTileDataUrl(raw)
	return {
		id: makeId('pat'),
		name: `${doc.name} · Tile`,
		createdAt: Date.now(),
		width: scaled.width,
		height: scaled.height,
		tileDataUrl: scaled.dataUrl,
		sourceKind: 'canvas'
	}
}

export async function importPatternFromFile(file: File): Promise<CustomPatternSwatch> {
	const name = file.name.replace(/\.[^.]+$/, '') || 'Imported Pattern'
	const lower = file.name.toLowerCase()
	if (file.type === 'image/svg+xml' || lower.endsWith('.svg')) {
		const rawSvg = await file.text()
		const safe = sanitizeSvgMarkup(rawSvg)
		const url = proceduralSvgToDataUrl(safe)
		const info = await downscaleTileDataUrl(url)
		return {
			id: makeId('pat'),
			name,
			createdAt: Date.now(),
			width: info.width,
			height: info.height,
			tileDataUrl: info.dataUrl,
			sourceKind: 'import'
		}
	}
	const dataUrl = await new Promise<string>((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(String(reader.result ?? ''))
		reader.onerror = () => reject(new Error('Failed to read image file'))
		reader.readAsDataURL(file)
	})
	const scaled = await downscaleTileDataUrl(dataUrl)
	return {
		id: makeId('pat'),
		name,
		createdAt: Date.now(),
		width: scaled.width,
		height: scaled.height,
		tileDataUrl: scaled.dataUrl,
		sourceKind: 'import'
	}
}
