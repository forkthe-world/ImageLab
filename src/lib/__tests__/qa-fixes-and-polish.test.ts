// Regression Unit Tests — P1/P2 Bug Fixes & Daily-Driver Polish
// -------------------------------------------------------------
// Description: Covers RGBA-edge Spot Heal noise guard, extended Adjustment Layer math
// (Levels, Vibrance, B&W, Gradient Map, Photo Filter, Invert, Threshold, Posterize),
// Project Library helpers, 2.5D unmapped cast shadows shader, hardened GPU filters,
// and Cloverpatch autotile safe-core math.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { evaluateDarkroomRgb } from '../darkroomMath'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { getFilterCatalogEntry } from '../filterCatalog'
import {
	ADJUSTMENT_LAYER_PRESETS,
	GRADIENT_MAP_RAMPS,
	hasNonZeroTone,
	PHOTO_FILTER_GELS
} from '../layerModules'
import {
	filterLibraryProjects,
	formatStorageBytes,
	summarizeLibraryRecord
} from '../projectLibrary'
import { applySpotHealDab } from '../retouchEngine'
import { parseDelimitedGraphData } from '../vector/graphEngine'
import { shapeSpecToVectorScene } from '../vector/legacyAdapter'
import {
	FILTER_DISTORT_FRAG,
	FILTER_OPTICS_FRAG,
	FILTER_STYLIZE_FRAG
} from '../webgl/filterShaders'
import { LAYER_FRAG } from '../webgl/shaders'

describe('P1/P2 Bug Fix Regressions', () => {
	it('Spot Heal preserves transparent exterior and avoids black/white fringe artifacts on RGBA edges', () => {
		const w = 64
		const h = 64
		const data = new Uint8ClampedArray(w * h * 4)
		// Paint a clean green cactus strip on x in [24..56] with dark/noisy unpremultiplied transparent border on x < 24
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				const i = (y * w + x) * 4
				if (x >= 24 && x <= 56 && y >= 8 && y <= 56) {
					data[i] = 78
					data[i + 1] = 128
					data[i + 2] = 68
					data[i + 3] = 255
				} else if (x === 23 && y >= 8 && y <= 56) {
					// Semi-transparent anti-aliased fringe with noisy bright RGB
					data[i] = 255
					data[i + 1] = 255
					data[i + 2] = 255
					data[i + 3] = 40
				} else {
					// Fully transparent with black RGB
					data[i] = 0
					data[i + 1] = 0
					data[i + 2] = 0
					data[i + 3] = 0
				}
			}
		}
		// Place a dark blemish right near the RGBA edge at (27, 32)
		const blemishIdx = (32 * w + 27) * 4
		data[blemishIdx] = 20
		data[blemishIdx + 1] = 20
		data[blemishIdx + 2] = 20

		const changed = applySpotHealDab({ width: w, height: h, data }, 27, 32, 6, 0.5)
		assert.equal(changed, true)

		// All transparent exterior pixels must stay strictly transparent (alpha === 0)
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < 23; x++) {
				assert.equal(data[(y * w + x) * 4 + 3], 0)
			}
		}
		// Healed blemish pixel should converge back toward clean cactus green (no white/black spike)
		assert.ok(data[blemishIdx]! >= 55 && data[blemishIdx]! <= 110)
		assert.ok(data[blemishIdx + 1]! >= 100 && data[blemishIdx + 1]! <= 155)
	})

	it('Filter shaders & catalog include hardened multi-tap optical & grain fixes', () => {
		const ripple = getFilterCatalogEntry('ripple')
		const angleParam = ripple.params.find((p) => p.key === 'angle')
		assert.ok(angleParam && angleParam.kind === 'slider' && angleParam.max === 360)

		assert.match(FILTER_OPTICS_FRAG, /const int TS_TAPS = 56/)
		assert.match(FILTER_OPTICS_FRAG, /for \(int i = -24; i <= 24; i\+\+\)/)
		assert.match(FILTER_OPTICS_FRAG, /for \(int s = -36; s <= 36; s\+\+\)/)
		assert.match(FILTER_OPTICS_FRAG, /const int TAPS = 108/)
		assert.match(FILTER_DISTORT_FRAG, /1\.0 \/ \(1\.0 \+ \(-amt\) \* 0\.55 \* r2\)/)
		assert.match(FILTER_STYLIZE_FRAG, /const mat2 rot37/)
	})

	it('LAYER_FRAG applies 2.5D cast shadows even on flat unmapped receiver layers', () => {
		assert.match(
			LAYER_FRAG,
			/if \(uHasShadowMap == 1 && uShadowStrength > 0\.001 && uLightCount > 0\)/
		)
	})
})

describe('Daily-Driver Polish — Extended Adjustment Layers & Project Library', () => {
	it('evaluates Levels, Vibrance, B&W, Gradient Map, Photo Filter, Invert, Threshold, and Posterize deterministically', () => {
		const mid: [number, number, number] = [0.6, 0.4, 0.2]

		// Identity defaults stay unchanged
		const idOut = evaluateDarkroomRgb(mid, DEFAULT_ADJUSTMENTS)
		assert.ok(Math.abs(idOut[0] - 0.6) < 1e-4)
		assert.equal(hasNonZeroTone(DEFAULT_ADJUSTMENTS), false)

		// Invert
		const invAdj = { ...DEFAULT_ADJUSTMENTS, invert: true }
		assert.equal(hasNonZeroTone(invAdj), true)
		const invOut = evaluateDarkroomRgb(mid, invAdj)
		assert.ok(Math.abs(invOut[0] - 0.4) < 1e-4 && Math.abs(invOut[2] - 0.8) < 1e-4)

		// Black & White produces neutral monochrome
		const bwAdj = { ...DEFAULT_ADJUSTMENTS, bwEnabled: true, bwFilterDeg: 45 }
		assert.equal(hasNonZeroTone(bwAdj), true)
		const bwOut = evaluateDarkroomRgb(mid, bwAdj)
		assert.ok(Math.abs(bwOut[0] - bwOut[1]) < 1e-5 && Math.abs(bwOut[1] - bwOut[2]) < 1e-5)

		// Threshold yields pure 0 or 1
		const thrHigh = evaluateDarkroomRgb([0.8, 0.8, 0.8], { ...DEFAULT_ADJUSTMENTS, threshold: 0.5 })
		const thrLow = evaluateDarkroomRgb([0.2, 0.2, 0.2], { ...DEFAULT_ADJUSTMENTS, threshold: 0.5 })
		assert.deepEqual(thrHigh, [1, 1, 1])
		assert.deepEqual(thrLow, [0, 0, 0])

		// Posterize quantizes to exact 4 levels (0, 1/3, 2/3, 1)
		const postOut = evaluateDarkroomRgb([0.62, 0.31, 0.05], {
			...DEFAULT_ADJUSTMENTS,
			posterize: 4
		})
		assert.ok(Math.abs(postOut[0] - 2 / 3) < 1e-4)
		assert.ok(Math.abs(postOut[1] - 1 / 3) < 1e-4)
		assert.ok(Math.abs(postOut[2] - 0) < 1e-4)

		// Levels compresses darks below black point to 0
		const lvOut = evaluateDarkroomRgb([0.1, 0.5, 0.95], {
			...DEFAULT_ADJUSTMENTS,
			levelsBlack: 0.2,
			levelsWhite: 0.9,
			levelsGamma: 1
		})
		assert.equal(lvOut[0], 0)
		assert.equal(lvOut[2], 1)

		// Gradient Map maps black -> shadow stop and white -> highlight stop
		const gmAdj = {
			...DEFAULT_ADJUSTMENTS,
			gradientMapEnabled: true,
			gradientMapShadow: '#1a120d',
			gradientMapMid: '#c4681e',
			gradientMapHighlight: '#f8f2e8'
		}
		const gmDark = evaluateDarkroomRgb([0, 0, 0], gmAdj)
		const gmLight = evaluateDarkroomRgb([1, 1, 1], gmAdj)
		assert.ok(gmDark[0] < 0.15 && gmLight[0] > 0.92)

		// Vibrance boosts muted tones without clipping
		const vibOut = evaluateDarkroomRgb([0.55, 0.5, 0.45], { ...DEFAULT_ADJUSTMENTS, vibrance: 0.8 })
		assert.ok(vibOut[0] - vibOut[2] > 0.1)

		// Photo Filter warms a neutral grey
		const pfOut = evaluateDarkroomRgb([0.5, 0.5, 0.5], {
			...DEFAULT_ADJUSTMENTS,
			photoFilterColor: '#ec8a00',
			photoFilterDensity: 0.5
		})
		assert.ok(pfOut[0] > pfOut[2])

		// Catalog sanity
		assert.equal(ADJUSTMENT_LAYER_PRESETS.length, 10)
		assert.equal(GRADIENT_MAP_RAMPS.length, 4)
		assert.equal(PHOTO_FILTER_GELS.length, 4)
	})

	it('Project Library helpers filter, summarize, and format byte sizes cleanly', () => {
		const summary = summarizeLibraryRecord({
			id: 'p1',
			name: 'Atelier Poster',
			width: 1024,
			height: 1024,
			layerCount: 4,
			aspectRatio: '1:1',
			updatedAt: 1000,
			byteLength: 1536 * 1024,
			ilbBytes: new Uint8Array([1, 2, 3])
		})
		assert.equal('ilbBytes' in summary, false)
		assert.equal(summary.name, 'Atelier Poster')

		const filtered = filterLibraryProjects(
			[
				{ name: 'Mug 3D Relight', aspectRatio: '1:1' },
				{ name: 'Editorial Spread', aspectRatio: '16:9' }
			],
			'16:9'
		)
		assert.equal(filtered.length, 1)
		assert.equal(filtered[0]!.name, 'Editorial Spread')

		assert.equal(formatStorageBytes(0), '0 KB')
		assert.equal(formatStorageBytes(512), '512 B')
		assert.equal(formatStorageBytes(2048), '2.0 KB')
		assert.equal(formatStorageBytes(1.5 * 1024 * 1024), '1.5 MB')
	})

	it('P9 QA polish: headerless TSV auto-detects Series 1..N and Line shapes omit hidden fills', () => {
		const headerless = parseDelimitedGraphData('Q1\t10\t25\nQ2\t22\t18\nQ3\t30\t35')
		assert.ok(headerless)
		assert.deepEqual(headerless.headers, ['Series 1', 'Series 2'])
		assert.equal(headerless.rows.length, 3)
		assert.equal(headerless.rows[0]!.label, 'Q1')
		assert.deepEqual(headerless.rows[0]!.values, [10, 25])

		const headed = parseDelimitedGraphData('Quarter\tPrint\tWeb\nQ1\t10\t25\nQ2\t22\t18')
		assert.ok(headed)
		assert.deepEqual(headed.headers, ['Print', 'Web'])
		assert.equal(headed.rows.length, 2)

		const lineScene = shapeSpecToVectorScene({
			kind: 'line',
			width: 200,
			height: 20,
			fillColor: '#c4681e',
			strokeColor: '#201815',
			strokeWidth: 4
		})
		const lineNode = lineScene.root.children[0]
		assert.ok(lineNode && lineNode.type === 'path')
		assert.equal(lineNode.appearance.fills.length, 0)
		assert.equal(lineNode.appearance.strokes.length, 1)
	})
})
