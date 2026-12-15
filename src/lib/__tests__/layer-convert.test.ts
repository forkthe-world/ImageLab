// Layer Type Classification, Schneider Bézier Tracing & Pixel-Art Quantizer Unit Tests
// ------------------------------------------------------------------------------------
// Description: Verifies Phase 1 layer taxonomy, silhouette/hole tracing, K-Means multi-color
// Image Trace, direct SVG->VectorPathSpec parsing, and Pixel-Art palette quantization/dithering.

import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { getLayerTypeInfo, getQuickConvertActions } from '../layerClassification'
import { PIXEL_QUANTIZE_PALETTES, quantizeRgbaToPixelArt } from '../pixelQuantize'
import type { Layer } from '../types'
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

