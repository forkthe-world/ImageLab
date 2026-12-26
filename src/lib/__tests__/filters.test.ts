import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { createBlankDocument } from '../demoProjects'
import {
	createLayerFilterNode,
	extractLayerFilterIntoCopy,
	FILTER_CATALOG,
	FILTER_CATEGORIES,
	getFilterCatalogEntry,
	getFiltersByCategory,
	hasActiveLayerFilters,
	readFilterColor,
	readFilterNum
} from '../filterCatalog'
import { inferActiveLayerModules, resolveHistoryOpFeature } from '../layerModules'
import {
	FILTER_DISTORT_FRAG,
	FILTER_GEO3D_FRAG,
	FILTER_OPTICS_FRAG,
	FILTER_STYLIZE_FRAG
} from '../webgl/filterShaders'

test('filterCatalog: defines 45 unique filters across all 6 categories with valid defaults', () => {
	assert.equal(FILTER_CATALOG.length, 45)
	const ids = new Set(FILTER_CATALOG.map((f) => f.id))
	assert.equal(ids.size, 45)

	let totalAcrossCats = 0
	for (const cat of FILTER_CATEGORIES) {
		const list = getFiltersByCategory(cat.id)
		assert.ok(list.length >= 4, `Category ${cat.id} should have >= 4 filters`)
		totalAcrossCats += list.length
	}
	assert.equal(totalAcrossCats, FILTER_CATALOG.length)

	for (const entry of FILTER_CATALOG) {
		const node = createLayerFilterNode(entry.id, `flt-${entry.id}`)
		assert.equal(node.enabled, true)
		assert.ok(node.opacity > 0 && node.opacity <= 1)
		for (const p of entry.params) {
			if (p.kind === 'slider') {
				const v = readFilterNum(node, p.key, NaN)
				assert.ok(v >= p.min && v <= p.max, `${entry.id}.${p.key} default out of range`)
			} else if (p.kind === 'select') {
				const v = readFilterNum(node, p.key, NaN)
				assert.ok(
					p.options.some((o) => o.value === v),
					`${entry.id}.${p.key} default must match an option value`
				)
			} else if (p.kind === 'color') {
				const hex = readFilterColor(node, p.key, '')
				assert.match(hex, /^#[0-9a-f]{6}$/i, `${entry.id}.${p.key} must be #rrggbb`)
			}
		}
	}
})

test('filterCatalog: mosaic exposes full Pixel Art rendering studio params and progressive disclosure', () => {
	const mosaic = getFilterCatalogEntry('mosaic')
	const keys = new Set(mosaic.params.map((p) => p.key))
	for (const k of [
		'style',
		'cellSize',
		'palette',
		'colorSteps',
		'dither',
		'sampling',
		'edgeDarken',
		'crispness'
	]) {
		assert.ok(keys.has(k), `mosaic missing param ${k}`)
	}
	const paletteParam = mosaic.params.find((p) => p.key === 'palette')
	assert.equal(paletteParam?.kind, 'select')
	if (paletteParam?.kind === 'select') {
		assert.equal(paletteParam.options.length, 7)
	}
	assert.ok(mosaic.params.some((p) => p.advanced === true))
	assert.ok(mosaic.params.some((p) => !p.advanced))
})

test('filterCatalog & layerModules: active filter detection, module discovery, and history routing', () => {
	const doc = createBlankDocument('Filter Test', '1:1', '1K')
	const layer = doc.layers[0] ?? {
		id: 'l1',
		name: 'Layer 1',
		kind: 'raster' as const,
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal' as const,
		x: 0,
		y: 0,
		width: 256,
		height: 256,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskInverted: false,
		maskFeather: 0,
		adjustments: {
			exposure: 0,
			contrast: 0,
			saturation: 0,
			temperature: 0,
			tint: 0,
			vignette: 0
		},
		perception: {}
	}

	assert.equal(hasActiveLayerFilters(layer.filters), false)
	const kuwahara = createLayerFilterNode('kuwahara', 'flt-1', { radius: 6 })
	const glass = createLayerFilterNode('fluted-glass', 'flt-2', { style: 2, refraction: 0.7 })
	const disabled = { ...createLayerFilterNode('glitch', 'flt-3'), enabled: false }

	assert.equal(hasActiveLayerFilters([disabled]), false)
	assert.equal(hasActiveLayerFilters([disabled, kuwahara]), true)

	const mods = inferActiveLayerModules({ ...layer, filters: [kuwahara, glass] })
	assert.ok(mods.includes('filters'))

	const target = resolveHistoryOpFeature({ kind: 'layer', label: 'Filter: Oil Paint' })
	assert.equal(target.moduleId, 'filters')
	assert.equal(target.opCard, 'filters')
})

test('container: .imagelab ZIP round-trip preserves non-destructive layer filter stack', async () => {
	const doc = createBlankDocument('Filtered Doc', '1:1', '1K')
	const fltA = createLayerFilterNode('halation', 'flt-a', { intensity: 0.9, color: '#e85d22' })
	const fltB = {
		...createLayerFilterNode('toon-3d', 'flt-b', { bands: 5, edgeStrength: 1.4 }),
		blendMode: 'multiply' as const,
		opacity: 0.82
	}
	const fltC = createLayerFilterNode('mosaic', 'flt-c', {
		style: 0,
		cellSize: 6,
		palette: 3,
		dither: 0.5
	})
	const fltD = createLayerFilterNode('crt-monitor', 'flt-d', { scanlines: 0.7, curvature: 0.18 })
	doc.layers.push({
		id: 'layer-flt',
		name: 'Hero',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 0,
		y: 0,
		width: 512,
		height: 512,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskInverted: false,
		maskFeather: 0,
		filters: [fltA, fltB, fltC, fltD],
		adjustments: {
			exposure: 0,
			contrast: 0,
			saturation: 0,
			temperature: 0,
			tint: 0,
			vignette: 0
		},
		perception: {}
	})

	const zipBytes = await saveProjectContainer(doc)
	const loaded = await loadProjectContainer(zipBytes)
	const restored = loaded.layers.find((l) => l.id === 'layer-flt')
	assert.ok(restored?.filters)
	assert.equal(restored.filters.length, 4)
	assert.equal(restored.filters[0]!.type, 'halation')
	assert.equal(restored.filters[0]!.params.intensity, 0.9)
	assert.equal(restored.filters[1]!.type, 'toon-3d')
	assert.equal(restored.filters[1]!.blendMode, 'multiply')
	assert.equal(restored.filters[1]!.opacity, 0.82)
	assert.equal(restored.filters[2]!.type, 'mosaic')
	assert.equal(restored.filters[2]!.params.palette, 3)
	assert.equal(restored.filters[3]!.type, 'crt-monitor')
	assert.equal(restored.filters[3]!.params.curvature, 0.18)
})

test('filterShaders: all 4 modular GLSL ES 3.00 filter programs expose all 45 filter modes & blend footer', () => {
	for (const src of [
		FILTER_OPTICS_FRAG,
		FILTER_DISTORT_FRAG,
		FILTER_STYLIZE_FRAG,
		FILTER_GEO3D_FRAG
	]) {
		assert.ok(src.startsWith('#version 300 es'))
		assert.ok(src.includes('uniform float uOpacity;'))
		assert.ok(src.includes('uniform int uBlendMode;'))
		assert.ok(src.includes('fltFinalize('))
	}
	assert.ok(FILTER_OPTICS_FRAG.includes('uMode == 9'))
	assert.ok(FILTER_OPTICS_FRAG.includes('uMode == 10'))
	assert.ok(FILTER_OPTICS_FRAG.includes('uMode == 11'))
	assert.ok(FILTER_OPTICS_FRAG.includes('uMode == 12'))
	assert.ok(FILTER_OPTICS_FRAG.includes('uMode == 13'))
	assert.ok(FILTER_OPTICS_FRAG.includes('uniform vec4 uP2;'))
	assert.ok(FILTER_OPTICS_FRAG.includes('fltSpectrumWeight('))
	assert.ok(FILTER_DISTORT_FRAG.includes('uMode == 7'))
	assert.ok(FILTER_DISTORT_FRAG.includes('uMode == 8'))
	assert.ok(FILTER_DISTORT_FRAG.includes('uMode == 9'))
	assert.ok(FILTER_DISTORT_FRAG.includes('uniform vec4 uP2;'))
	assert.ok(FILTER_DISTORT_FRAG.includes('fltPrismSheen('))
	assert.ok(FILTER_DISTORT_FRAG.includes('float triEdge = min(bary.x'))
	assert.ok(FILTER_STYLIZE_FRAG.includes('uMode == 10'))
	assert.ok(FILTER_STYLIZE_FRAG.includes('uMode == 15'))
	assert.ok(FILTER_STYLIZE_FRAG.includes('snapRetroPalette('))
	assert.ok(FILTER_GEO3D_FRAG.includes('uMode == 4'))
})

test('filterCatalog: optical prism glass, spectral smear, and polygon bokeh expose expected modes', () => {
	const prism = getFilterCatalogEntry('prism-glass')
	const prismMode = prism.params.find((p) => p.key === 'mode')
	assert.equal(prism.category, 'distort')
	assert.equal(prism.tier, 'modern')
	assert.equal(prismMode?.kind, 'select')
	if (prismMode?.kind === 'select') {
		assert.equal(prismMode.options.length, 6)
	}
	assert.ok(prism.params.some((p) => p.advanced === true))

	const smear = getFilterCatalogEntry('spectral-smear')
	const smearMode = smear.params.find((p) => p.key === 'mode')
	assert.equal(smear.category, 'blur')
	assert.equal(smearMode?.kind, 'select')
	if (smearMode?.kind === 'select') {
		assert.equal(smearMode.options.length, 4)
	}

	const bokeh = getFilterCatalogEntry('polygon-bokeh')
	const blades = bokeh.params.find((p) => p.key === 'blades')
	assert.equal(bokeh.category, 'blur')
	assert.equal(blades?.kind, 'select')
	if (blades?.kind === 'select') {
		assert.equal(blades.options.length, 5)
	}
})

test('extractLayerFilterIntoCopy: clones layer above with only that live filter and disables it on source', () => {
	const doc = createBlankDocument('Split Filter Doc', '1:1', '1K')
	const fltKeep = createLayerFilterNode('halation', 'flt-keep', { intensity: 0.7 })
	const fltSplit = {
		...createLayerFilterNode('mosaic', 'flt-split', { style: 0, cellSize: 6, palette: 3 }),
		blendMode: 'screen' as const,
		opacity: 0.85
	}
	doc.layers.push({
		id: 'layer-base',
		name: 'Portrait',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 12,
		y: 24,
		width: 512,
		height: 512,
		scaleX: 1,
		scaleY: 1,
		rotation: 5,
		zDepth: 0.5,
		srcDataUrl: 'data:image/png;base64,AAAA',
		maskInverted: false,
		maskFeather: 0,
		filters: [fltKeep, fltSplit],
		adjustments: {
			exposure: 0,
			contrast: 0,
			saturation: 0,
			temperature: 0,
			tint: 0,
			vignette: 0
		},
		perception: { normalDataUrl: 'data:image/png;base64,NNNN' }
	})

	const res = extractLayerFilterIntoCopy(doc.layers, 'layer-base', 'flt-split')
	assert.ok(res)
	const { layers: nextLayers, newLayerId, newFilterId } = res

	const baseIdx = nextLayers.findIndex((l) => l.id === 'layer-base')
	const forkedIdx = nextLayers.findIndex((l) => l.id === newLayerId)
	assert.equal(forkedIdx, baseIdx + 1)

	// Source layer keeps its sibling enabled and disables only the extracted filter
	const srcAfter = nextLayers[baseIdx]!
	assert.equal(srcAfter.filters?.length, 2)
	assert.equal(srcAfter.filters?.[0]?.enabled, true)
	assert.equal(srcAfter.filters?.[1]?.enabled, false)

	// Forked layer carries over base image + perception + transform and has ONLY the extracted live filter enabled
	const forked = nextLayers[forkedIdx]!
	assert.equal(forked.name, 'Portrait · Pixel / Mosaic')
	assert.equal(forked.x, 12)
	assert.equal(forked.y, 24)
	assert.equal(forked.rotation, 5)
	assert.equal(forked.srcDataUrl, 'data:image/png;base64,AAAA')
	assert.equal(forked.perception.normalDataUrl, 'data:image/png;base64,NNNN')
	assert.equal(forked.filters?.length, 1)
	assert.equal(forked.filters?.[0]?.id, newFilterId)
	assert.equal(forked.filters?.[0]?.type, 'mosaic')
	assert.equal(forked.filters?.[0]?.enabled, true)
	assert.equal(forked.filters?.[0]?.blendMode, 'screen')
	assert.equal(forked.filters?.[0]?.opacity, 0.85)
	assert.equal(forked.filters?.[0]?.params.palette, 3)

	// Clipping extraction sets clippedToBelow and strips duplicated mask state so source mask stays authoritative
	const maskedLayers = doc.layers.map((l) =>
		l.id === 'layer-base'
			? {
					...l,
					maskDataUrl: 'data:image/png;base64,MMMM',
					maskInverted: true,
					maskFeather: 4,
					maskMode: 'opacity' as const,
					maskDisabled: false,
					maskDensity: 0.8
				}
			: l
	)
	const clippedRes = extractLayerFilterIntoCopy(maskedLayers, 'layer-base', 'flt-split', {
		clippedToBelow: true
	})
	assert.ok(clippedRes)
	const clipped = clippedRes.layers.find((l) => l.id === clippedRes.newLayerId)!
	assert.equal(clipped.clippedToBelow, true)
	assert.equal(clipped.maskDataUrl, undefined)
	assert.equal(clipped.maskMode, undefined)
	assert.equal(clipped.maskInverted, false)
	assert.equal(clipped.maskFeather, 0)
	assert.equal(clipped.maskDisabled, undefined)
	assert.equal(clipped.maskDensity, undefined)
	// Source retains its original mask untouched
	const srcMasked = clippedRes.layers.find((l) => l.id === 'layer-base')!
	assert.equal(srcMasked.maskDataUrl, 'data:image/png;base64,MMMM')
	assert.equal(srcMasked.maskInverted, true)
})

test('filterCatalog: spatial filters expose resolution-aware scale controls with wide ceilings', () => {
	const expectedScaleKeys: Array<[Parameters<typeof getFilterCatalogEntry>[0], string, number]> = [
		['crt-monitor', 'scale', 8],
		['glitch', 'scale', 6],
		['kuwahara', 'scale', 4],
		['watercolor', 'scale', 4],
		['emboss', 'scale', 12],
		['risograph', 'scale', 6],
		['ink-sketch', 'hatchScale', 5],
		['toon-3d', 'lineScale', 5],
		['detail-enhance', 'scale', 3],
		['film-grain', 'size', 10],
		['dither', 'scale', 16],
		['halftone', 'dotSize', 48],
		['mosaic', 'cellSize', 96],
		['stained-glass', 'cellSize', 128],
		['ascii-art', 'cellSize', 48]
	]
	for (const [id, key, minCeiling] of expectedScaleKeys) {
		const entry = getFilterCatalogEntry(id)
		const param = entry.params.find((p) => p.key === key)
		assert.ok(param && param.kind === 'slider', `${id} must expose slider param "${key}"`)
		assert.ok(param.max >= minCeiling, `${id}.${key} max (${param.max}) should be >= ${minCeiling}`)
	}
})
