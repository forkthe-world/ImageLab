// Unit Tests: QA Pass 2 Bug Fixes & Resilience Contracts
// --------------------------------------------------------
// Description: Verifies Oil Color Smudge blank-pixel guard, Vector Ink classification,
// Bevel 3D normal UV flip, Satin post-contour Invert, seamless stripes tiling, gradient LUT
// straight-alpha upload, Brush Studio Escape, and WebGL2-to-Canvas2D init fallback.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { stepWetBristleMix } from '../brush/gpuBrushEngine'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { getLayerTypeInfo } from '../layerClassification'
import type { Layer } from '../types'
import { FX_BEVEL_FRAG, FX_OVERLAY_STROKE_FRAG } from '../webgl/layerFxShaders'

describe('QA Pass 2 — Bug Fixes & Shader Contracts', () => {
	it('keeps pure smudge/load=0 brushes completely transparent on blank canvas pixels', () => {
		const wetState = {
			color: [0.9, 0.2, 0.1] as [number, number, number],
			loadRemaining: 0,
			initialized: false
		}
		const out = stepWetBristleMix(
			wetState,
			[0.1, 0.7, 0.9],
			null,
			{
				enabled: true,
				smudgeOnly: true,
				load: 0,
				wetness: 0.76,
				persistence: 0.78,
				mix: 0.3,
				sampleAllLayers: true,
				cleanBetweenStrokes: true,
				spectralPigment: true
			},
			0.3,
			0.5
		)
		assert.equal(out, null)
		assert.equal(wetState.initialized, false)

		const picked = stepWetBristleMix(
			wetState,
			[0.1, 0.7, 0.9],
			[0.2, 0.4, 0.8],
			{
				enabled: true,
				smudgeOnly: true,
				load: 0,
				wetness: 0.76,
				persistence: 0.78,
				mix: 0.3,
				sampleAllLayers: true,
				cleanBetweenStrokes: true,
				spectralPigment: true
			},
			0.3,
			0.5
		)
		assert.ok(picked)
		assert.ok(Math.abs(picked[0] - 0.2) < 1e-4 && Math.abs(picked[2] - 0.8) < 1e-4)
	})

	it('classifies Vector Ink layers as vector-ink (INK) instead of raster IMG', () => {
		const layer: Layer = {
			id: 'l-ink',
			name: 'Vector Ink',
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
			vectorBrushStrokes: [],
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		}
		const info = getLayerTypeInfo(layer)
		assert.equal(info.family, 'vector')
		assert.equal(info.subtype, 'vector-ink')
		assert.equal(info.shortBadge, 'INK')
	})

	it('enforces Layer FX shader fixes, Brush Studio Escape, and Canvas2D OOM fallback', () => {
		// Bevel 3D normal samples top-down layerUv with flipped Y
		assert.ok(FX_BEVEL_FRAG.includes('uLayerBoxUv'))
		assert.ok(FX_BEVEL_FRAG.includes('-(nSample.g * 2.0 - 1.0)'))

		// Satin applies Invert strictly after Contour LUT (so symmetric Ring flips visibly)
		const contourIdx = FX_OVERLAY_STROKE_FRAG.indexOf('if (uHasContour == 1) sat = fxSampleContour')
		const invertIdx = FX_OVERLAY_STROKE_FRAG.indexOf('if (uInvert == 1) sat = 1.0 - sat;')
		assert.ok(contourIdx > 0 && invertIdx > contourIdx)

		// Pattern Overlay uses REPEAT wrap directly instead of fract() seam
		assert.equal(FX_OVERLAY_STROKE_FRAG.includes('fract(rotPx'), false)

		const runnerSrc = readFileSync('src/lib/webgl/layerFxRunner.ts', 'utf8')
		assert.ok(runnerSrc.includes('p += 32'))
		assert.ok(
			(runnerSrc.match(/UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0/g) ?? []).length >= 2,
			'Both contour and gradient LUTs must disable premultiplied alpha upload'
		)

		const brushDialogSrc = readFileSync('src/components/studio/BrushStudioDialog.tsx', 'utf8')
		assert.ok(brushDialogSrc.includes("e.key === 'Escape'"))

		const styleDialogSrc = readFileSync('src/components/studio/LayerStyleDialog.tsx', 'utf8')
		assert.equal(styleDialogSrc.includes('go.gradient.stops.slice(0, 2)'), false)
		assert.equal(/\n\tOK\s*\n\}/.test(styleDialogSrc), false)

		const compSrc = readFileSync('src/lib/webgl/compositor.ts', 'utf8')
		assert.ok(compSrc.includes('WebGL2 init failed, falling back to Canvas2D'))
		assert.ok(compSrc.includes('WebGL2 restore failed, falling back to Canvas2D'))
	})
})
