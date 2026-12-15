// Layer Type Classification, Schneider Bézier Tracing & Pixel-Art Quantizer Unit Tests
// ------------------------------------------------------------------------------------
// Description: Verifies Phase 1 layer taxonomy, silhouette/hole tracing, K-Means multi-color
// Image Trace, direct SVG->VectorPathSpec parsing, and Pixel-Art palette quantization/dithering.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { createBlankDocument, DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { getLayerTypeInfo, getQuickConvertActions } from '../layerClassification'
import { hasAnyNonDefaultAdjustments, inferActiveLayerModules } from '../layerModules'
import { PIXEL_QUANTIZE_PALETTES, quantizeRgbaToPixelArt } from '../pixelQuantize'
import { exportDocumentToPsd, importPsdToDocument } from '../psdInterop'
import {
	buildSmartContainerFromLayers,
	cloneSmartSourceIndependent,
	countSmartSourceInstances,
	flattenSmartEditStackForPersistence,
	propagateSmartSourceUpdate,
	pruneUnusedSmartSources,
	unpackSmartContainerLayers
} from '../smartContainer'
import type { Layer, StudioDocument } from '../types'
import { computeVectorPathBounds } from '../vectorPath'
import {
	parseSvgMarkupToVectorRegions,
	traceRgbaMulticolorToVectorRegions,
	traceRgbaSilhouetteToVectorPath
} from '../vectorTrace'

function makeBaseLayer(patch: Partial<Layer>): Layer {
	return {
		id: 'l-1',
		name: 'Test Layer',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 0,
		y: 0,
		width: 128,
		height: 128,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {},
		...patch
	}
}

test('layerClassification: classifies all core families, path-only tracé, and quick convert targets', () => {
	const raster = getLayerTypeInfo(makeBaseLayer({ kind: 'raster' }))
	assert.equal(raster.family, 'raster')
	assert.equal(raster.shortBadge, 'IMG')
	assert.deepEqual(raster.targets, ['vector', 'pixel-art', 'pattern'])

	const pathOnly = getLayerTypeInfo(
		makeBaseLayer({
			kind: 'svg',
			shapeSpec: {
				kind: 'path',
				width: 100,
				height: 100,
				fillColor: '#c4681e',
				fillOpacity: 0,
				strokeColor: '#201815',
				strokeWidth: 0,
				path: { subPaths: [] }
			}
		})
	)
	assert.equal(pathOnly.family, 'vector')
	assert.equal(pathOnly.subtype, 'path-only')
	assert.equal(pathOnly.isPathOnly, true)
	assert.equal(pathOnly.shortBadge, 'TRACÉ')

	const proc = getLayerTypeInfo(
		makeBaseLayer({
			kind: 'svg',
			proceduralSpec: {
				generatorId: 'blob',
				seed: '1',
				paletteId: 'copper',
				params: {},
				polish: { grain: 0, shadow: false, transparentBg: true }
			}
		})
	)
	assert.equal(proc.family, 'dynamic')
	assert.equal(proc.subtype, 'procedural')
	assert.equal(getQuickConvertActions(makeBaseLayer({ kind: 'text' }))[0]?.target, 'vector')
})

test('vectorTrace: silhouette tracer extracts outer ring + inner hole with accurate fill color', () => {
	const w = 96
	const h = 96
	const rgba = new Uint8ClampedArray(w * h * 4)
	const cx = 48
	const cy = 48
	// Burnished Copper ring (outer r=34, inner hole r=14)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const d = Math.hypot(x - cx, y - cy)
			if (d <= 34 && d >= 14) {
				const o = (y * w + x) * 4
				rgba[o] = 196
				rgba[o + 1] = 104
				rgba[o + 2] = 30
				rgba[o + 3] = 255
			}
		}
	}

	const traced = traceRgbaSilhouetteToVectorPath(rgba, w, h, { smoothness: 0.4, minAreaPx: 20 })
	assert.ok(traced)
	assert.equal(traced.fillColor, '#c4681e')
	assert.equal(traced.path.fillRule, 'evenodd')
	assert.equal(traced.path.subPaths.length, 2)
	const bounds = computeVectorPathBounds(traced.path)
	assert.ok(bounds)
	assert.ok(Math.abs(bounds.minX - 14) <= 2.5)
	assert.ok(Math.abs(bounds.maxX - 82) <= 2.5)
})

test('vectorTrace: K-Means multicolor tracer separates distinct color regions cleanly', () => {
	const w = 80
	const h = 80
	const rgba = new Uint8ClampedArray(w * h * 4)
	for (let y = 10; y < 70; y++) {
		for (let x = 10; x < 70; x++) {
			const o = (y * w + x) * 4
			if (x < 40) {
				rgba[o] = 220
				rgba[o + 1] = 60
				rgba[o + 2] = 40
			} else {
				rgba[o] = 30
				rgba[o + 1] = 120
				rgba[o + 2] = 200
			}
			rgba[o + 3] = 255
		}
	}

	const regions = traceRgbaMulticolorToVectorRegions(rgba, w, h, { colorCount: 2, minAreaPx: 20 })
	assert.equal(regions.length, 2)
	const hexes = regions.map((r) => r.color).sort()
	assert.ok(hexes.some((hHex) => hHex.startsWith('#1e78') || hHex.startsWith('#1d78')))
	assert.ok(hexes.some((hHex) => hHex.startsWith('#dc3c') || hHex.startsWith('#db3c')))
})

test('vectorTrace: ignoreWhite excludes white background & grayscale mode outputs neutral shades', () => {
	const w = 80
	const h = 80
	const rgba = new Uint8ClampedArray(w * h * 4)
	// Solid white background with a colored copper square + dark slate square
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const o = (y * w + x) * 4
			rgba[o] = 255
			rgba[o + 1] = 255
			rgba[o + 2] = 255
			rgba[o + 3] = 255
			if (x >= 12 && x < 38 && y >= 20 && y < 60) {
				rgba[o] = 196
				rgba[o + 1] = 104
				rgba[o + 2] = 30
			} else if (x >= 44 && x < 68 && y >= 20 && y < 60) {
				rgba[o] = 32
				rgba[o + 1] = 48
				rgba[o + 2] = 96
			}
		}
	}

	const withoutWhite = traceRgbaMulticolorToVectorRegions(rgba, w, h, {
		colorCount: 3,
		minAreaPx: 20,
		ignoreWhite: true
	})
	assert.equal(withoutWhite.length, 2)
	assert.ok(withoutWhite.every((r) => r.color !== '#ffffff'))

	const grayRegions = traceRgbaMulticolorToVectorRegions(rgba, w, h, {
		colorCount: 2,
		minAreaPx: 20,
		colorMode: 'grayscale',
		ignoreWhite: true
	})
	assert.equal(grayRegions.length, 2)
	for (const r of grayRegions) {
		const rr = r.color.slice(1, 3)
		const gg = r.color.slice(3, 5)
		const bb = r.color.slice(5, 7)
		assert.equal(rr, gg)
		assert.equal(gg, bb)
	}

	const bw = traceRgbaSilhouetteToVectorPath(rgba, w, h, {
		colorMode: 'bw',
		threshold: 180,
		ignoreWhite: true,
		minAreaPx: 20
	})
	assert.ok(bw)
	assert.equal(bw.path.subPaths.length, 2)

	const bwInverted = traceRgbaSilhouetteToVectorPath(rgba, w, h, {
		colorMode: 'bw',
		threshold: 180,
		invertThreshold: true,
		ignoreWhite: false,
		minAreaPx: 20
	})
	assert.ok(bwInverted)
	assert.ok(bwInverted.path.subPaths.length >= 1)
})

test('vectorTrace: dense Schneider + Newton-Raphson fit stays sub-pixel without outward bulge on sparse large layers', () => {
	// 320x200 ellipse sitting inside a large 1280x960 layer (previously inflated by maxGrid=320 step & pre-RDP!)
	const w = 1280
	const h = 960
	const rgba = new Uint8ClampedArray(w * h * 4)
	const cx = 640
	const cy = 480
	const rx = 160
	const ry = 100
	for (let y = 360; y < 600; y++) {
		for (let x = 460; x < 820; x++) {
			const d = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry)
			if (d <= 1) {
				const o = (y * w + x) * 4
				rgba[o] = 196
				rgba[o + 1] = 104
				rgba[o + 2] = 30
				rgba[o + 3] = 255
			}
		}
	}

	const traced = traceRgbaSilhouetteToVectorPath(rgba, w, h, {
		colorMode: 'alpha',
		threshold: 128,
		smoothness: 0.35
	})
	assert.ok(traced)
	assert.equal(traced.path.subPaths.length, 1)
	const nodes = traced.path.subPaths[0]!.nodes
	assert.ok(nodes.length >= 4 && nodes.length <= 16)

	// Verify every point sampled along every cubic segment stays within 1.2px of the true boundary
	let maxAbsErr = 0
	for (let i = 0; i < nodes.length; i++) {
		const a = nodes[i]!
		const b = nodes[(i + 1) % nodes.length]!
		for (let s = 0; s <= 16; s++) {
			const t = s / 16
			const om = 1 - t
			const x =
				om * om * om * a.x +
				3 * om * om * t * (a.x + a.outX) +
				3 * om * t * t * (b.x + b.inX) +
				t * t * t * b.x
			const y =
				om * om * om * a.y +
				3 * om * om * t * (a.y + a.outY) +
				3 * om * t * t * (b.y + b.inY) +
				t * t * t * b.y
			const errPx = Math.abs(Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) * Math.min(rx, ry)
			if (errPx > maxAbsErr) maxAbsErr = errPx
		}
	}
	assert.ok(maxAbsErr < 1.2, `Expected <1.2px radial error, got ${maxAbsErr.toFixed(2)}px`)
})

test('adjustmentLayer: classification, module inference, .imagelab ZIP & .psd bidirectional round-trip', async () => {
	const adjLayer = makeBaseLayer({
		id: 'adj-1',
		name: 'Warm Grade',
		kind: 'adjustment',
		opacity: 0.75,
		blendMode: 'soft-light',
		clippedToBelow: true,
		adjustments: {
			...DEFAULT_ADJUSTMENTS,
			exposure: 0.45,
			contrast: 0.2,
			saturation: -0.15,
			highlights: -0.3,
			shadowTint: [-0.1, 0.05],
			curves: {
				rgb: [
					{ x: 0, y: 0.04 },
					{ x: 0.5, y: 0.56 },
					{ x: 1, y: 0.96 }
				],
				r: [
					{ x: 0, y: 0 },
					{ x: 1, y: 1 }
				],
				g: [
					{ x: 0, y: 0 },
					{ x: 1, y: 1 }
				],
				b: [
					{ x: 0, y: 0 },
					{ x: 1, y: 1 }
				]
			}
		}
	})

	const info = getLayerTypeInfo(adjLayer)
	assert.equal(info.family, 'dynamic')
	assert.equal(info.subtype, 'adjustment')
	assert.equal(info.shortBadge, 'ADJ')
	assert.deepEqual(info.targets, [])
	assert.equal(hasAnyNonDefaultAdjustments(adjLayer.adjustments), true)
	assert.equal(hasAnyNonDefaultAdjustments(DEFAULT_ADJUSTMENTS), false)
	const mods = inferActiveLayerModules(adjLayer)
	assert.ok(mods.includes('tone') && mods.includes('darkroom') && mods.includes('wheels'))

	// .imagelab container ZIP round-trip
	const doc: StudioDocument = {
		...createBlankDocument('Adj Test', '1:1', '0.5K', '#f9f6f1'),
		id: 'doc-adj',
		width: 128,
		height: 128,
		layers: [adjLayer],
		selectedLayerId: adjLayer.id
	}

	const zip = await saveProjectContainer(doc)
	const loaded = await loadProjectContainer(zip)
	const loadedAdj = loaded.layers[0]!
	assert.equal(loadedAdj.kind, 'adjustment')
	assert.equal(loadedAdj.clippedToBelow, true)
	assert.equal(loadedAdj.blendMode, 'soft-light')
	assert.ok(Math.abs(loadedAdj.adjustments.exposure - 0.45) < 1e-4)
	assert.deepEqual(loadedAdj.adjustments.shadowTint, [-0.1, 0.05])
	assert.equal(loadedAdj.adjustments.curves?.rgb.length, 3)

	// .psd bidirectional export -> import round-trip (curves + clipping + blend mode + opacity)
	const psdBytes = await exportDocumentToPsd(doc, {
		includeComposite: false,
		includeBackground: false
	})
	const fromPsd = importPsdToDocument(psdBytes, 'AdjTest.psd')
	const psdAdj = fromPsd.layers.find((l) => l.kind === 'adjustment')
	assert.ok(psdAdj, 'Expected imported PSD to contain live adjustment layer')
	assert.equal(psdAdj.name, 'Warm Grade')
	assert.equal(psdAdj.clippedToBelow, true)
	assert.equal(psdAdj.blendMode, 'soft-light')
	assert.ok(Math.abs(psdAdj.opacity - 0.75) < 0.02)
	assert.equal(psdAdj.adjustments.curves?.rgb.length, 3)
})

test('vectorTrace: parseSvgMarkupToVectorRegions converts circle, rect & cubic path with viewBox scaling', () => {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
		<rect x="10" y="10" width="30" height="20" fill="#c4681e" />
		<circle cx="70" cy="70" r="15" fill="#201815" />
		<path d="M 10 80 C 20 60, 40 60, 50 80 Z" fill="#e58e45" />
	</svg>`
	const regions = parseSvgMarkupToVectorRegions(svg, 200, 200)
	assert.equal(regions.length, 3)
	// 2x viewBox scaling: rect x=10..40 -> 20..80
	assert.equal(regions[0]!.path.subPaths[0]!.nodes[0]!.x, 20)
	assert.equal(regions[0]!.path.subPaths[0]!.nodes[1]!.x, 80)
	// Circle converts to 4 symmetric cubic Bezier anchors
	assert.equal(regions[1]!.path.subPaths[0]!.nodes.length, 4)
	assert.equal(regions[1]!.path.subPaths[0]!.nodes[0]!.kind, 'symmetric')
	// Path preserves cubic handles
	assert.equal(regions[2]!.path.subPaths[0]!.closed, true)
	assert.ok(Math.abs(regions[2]!.path.subPaths[0]!.nodes[0]!.outY - -40) < 0.1)
})

test('pixelQuantize: quantizes & dithers strictly into target palette while snapping transparent pixels', () => {
	const w = 64
	const h = 64
	const rgba = new Uint8ClampedArray(w * h * 4)
	for (let y = 8; y < 56; y++) {
		for (let x = 8; x < 56; x++) {
			const o = (y * w + x) * 4
			rgba[o] = Math.round(((x - 8) / 48) * 255)
			rgba[o + 1] = Math.round(((y - 8) / 48) * 255)
			rgba[o + 2] = 90
			rgba[o + 3] = 255
		}
	}

	const gb = quantizeRgbaToPixelArt(rgba, w, h, {
		pixelSize: 4,
		paletteId: 'gameboy',
		ditherMode: 'bayer4'
	})
	assert.equal(gb.width, 16)
	assert.equal(gb.height, 16)
	// Corner pixel remains transparent
	assert.equal(gb.data[3], 0)
	// Every opaque pixel strictly matches a GameBoy palette color
	const allowed = new Set(PIXEL_QUANTIZE_PALETTES.gameboy.colors)
	let opaqueSeen = 0
	for (let i = 0; i < gb.data.length; i += 4) {
		if (gb.data[i + 3] === 0) continue
		opaqueSeen++
		const hex =
			'#' +
			[gb.data[i]!, gb.data[i + 1]!, gb.data[i + 2]!]
				.map((v) => v.toString(16).padStart(2, '0'))
				.join('')
		assert.ok(allowed.has(hex), `Unexpected color ${hex} outside GameBoy palette`)
	}
	assert.ok(opaqueSeen > 100)

	const adaptive = quantizeRgbaToPixelArt(rgba, w, h, {
		pixelSize: 8,
		paletteId: 'adaptive',
		paletteColors: 6,
		ditherMode: 'floyd-steinberg'
	})
	assert.equal(adaptive.width, 8)
	assert.equal(adaptive.height, 8)
	assert.ok(adaptive.paletteHex.length >= 2 && adaptive.paletteHex.length <= 6)
})

test('smartContainer: wraps layers with tight bounds, propagates linked instances, unpacks, and round-trips .imagelab ZIP', async () => {
	const tinyPng =
		'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='
	const layerA = makeBaseLayer({
		id: 'la',
		name: 'Badge BG',
		x: 100,
		y: 50,
		width: 80,
		height: 60,
		srcDataUrl: tinyPng
	})
	const layerB = makeBaseLayer({
		id: 'lb',
		name: 'Badge Text',
		kind: 'text',
		x: 140,
		y: 80,
		width: 100,
		height: 50,
		textStyle: {
			text: 'SOL',
			fontFamily: 'DM Serif Display',
			fontSize: 32,
			fontWeight: 400,
			italic: false,
			letterSpacing: 1,
			lineHeight: 1.1,
			color: '#c4681e',
			align: 'center',
			shadowBlur: 0,
			shadowColor: '#000000',
			shadowOffsetX: 0,
			shadowOffsetY: 0
		}
	})

	// 1. Wrap 2 offset layers into tight union bounds [100..240, 50..130] => 140x80
	const { source, smartLayer } = buildSmartContainerFromLayers(
		[layerA, layerB],
		undefined,
		[layerA, layerB],
		{ width: 512, height: 512 },
		{ name: 'Hero Badge', previewDataUrl: tinyPng }
	)
	assert.equal(smartLayer.kind, 'smart')
	assert.equal(smartLayer.smartSourceId, source.id)
	assert.equal(smartLayer.x, 100)
	assert.equal(smartLayer.y, 50)
	assert.equal(smartLayer.width, 140)
	assert.equal(smartLayer.height, 80)
	assert.equal(source.layers[0]!.x, 0)
	assert.equal(source.layers[0]!.y, 0)
	assert.equal(source.layers[1]!.x, 40)
	assert.equal(source.layers[1]!.y, 30)

	const typeInfo = getLayerTypeInfo(smartLayer)
	assert.equal(typeInfo.family, 'smart')
	assert.equal(typeInfo.shortBadge, 'SMART')

	// 2. Linked instance propagation updates every instance while preserving instance transform/opacity
	const instance2: Layer = {
		...structuredClone(smartLayer),
		id: 'smart-2',
		name: 'Hero Badge Copy',
		x: 320,
		y: 200,
		scaleX: 0.5,
		scaleY: 0.5,
		opacity: 0.7,
		rotation: 15
	}
	const sourcesMap = { [source.id]: source }
	assert.equal(countSmartSourceInstances([smartLayer, instance2], source.id, sourcesMap), 2)

	const updatedPng =
		'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8AARAwMjDAGACwBAv8p4H7kAAAAAElFTkSuQmCC'
	const prop = propagateSmartSourceUpdate([smartLayer, instance2], sourcesMap, source.id, {
		dataUrl: updatedPng,
		width: 160,
		height: 90
	})
	assert.equal(prop.updatedCount, 2)
	assert.equal(prop.layers[0]!.srcDataUrl, updatedPng)
	assert.equal(prop.layers[1]!.srcDataUrl, updatedPng)
	assert.equal(prop.layers[1]!.x, 320)
	assert.equal(prop.layers[1]!.opacity, 0.7)
	assert.equal(prop.layers[1]!.rotation, 15)

	// 3. Make independent unlinks the source with fresh IDs
	const unlinked = cloneSmartSourceIndependent(source)
	assert.notEqual(unlinked.id, source.id)
	assert.notEqual(unlinked.layers[0]!.id, source.layers[0]!.id)

	// 4. Unpack restores child layers into parent artboard space (including flipped scaleX)
	const flippedSmart: Layer = { ...smartLayer, x: 200, y: 100, scaleX: -1, scaleY: 1, opacity: 0.5 }
	const unpacked = unpackSmartContainerLayers(flippedSmart, source)
	assert.equal(unpacked.layers.length, 2)
	// Child A was at local x=0, w=80 inside container w=140 -> flipped x = 200 + (140 - 80) = 260
	assert.equal(unpacked.layers[0]!.x, 260)
	assert.equal(unpacked.layers[0]!.scaleX, -1)
	assert.equal(unpacked.layers[0]!.opacity, 0.5)

	// 5. Prune removes unreferenced smart sources
	const pruned = pruneUnusedSmartSources([smartLayer], {
		[source.id]: source,
		[unlinked.id]: unlinked
	})
	assert.ok(pruned?.[source.id])
	assert.equal(pruned?.[unlinked.id], undefined)

	// 6. Flatten active breadcrumb edit stack & verify .imagelab ZIP round-trip persistence
	const doc = createBlankDocument('Smart Roundtrip', '1:1', '1K')
	const isolatedDoc: StudioDocument = {
		...doc,
		width: source.width,
		height: source.height,
		layers: [{ ...source.layers[0]!, name: 'Edited Inside Smart' }, source.layers[1]!],
		smartSources: { [source.id]: source },
		smartEditStack: [
			{
				sourceId: source.id,
				layerId: smartLayer.id,
				sourceName: smartLayer.name,
				parentName: doc.name,
				parentWidth: doc.width,
				parentHeight: doc.height,
				parentAspectRatio: doc.aspectRatio,
				parentBackgroundColor: doc.backgroundColor,
				parentLayers: [smartLayer, instance2],
				parentSelectedLayerId: smartLayer.id,
				parentHistory: doc.history,
				parentHistoryIndex: doc.historyIndex
			}
		]
	}

	const flattened = flattenSmartEditStackForPersistence(isolatedDoc)
	assert.equal(flattened.smartEditStack, undefined)
	assert.equal(flattened.width, doc.width)
	assert.equal(flattened.layers.length, 2)
	assert.equal(flattened.smartSources?.[source.id]?.layers[0]?.name, 'Edited Inside Smart')

	const zipBytes = await saveProjectContainer(isolatedDoc)
	const reopened = await loadProjectContainer(zipBytes)
	assert.equal(reopened.width, doc.width)
	assert.equal(reopened.layers.length, 2)
	assert.equal(reopened.layers[0]!.kind, 'smart')
	assert.equal(reopened.layers[0]!.smartSourceId, source.id)
	assert.equal(reopened.smartSources?.[source.id]?.layers[0]?.name, 'Edited Inside Smart')
	assert.equal(reopened.smartSources?.[source.id]?.layers[0]?.srcDataUrl, tinyPng)
})
