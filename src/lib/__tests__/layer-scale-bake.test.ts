import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
	AUTO_BAKE_SCALE_THRESHOLD,
	computeLayerScaleInfo,
	MAX_BAKED_LAYER_DIM,
	renormalizeNormalRgba
} from '../layerScaleBake'
import type { Layer } from '../types'

function makeLayer(overrides: Partial<Layer> = {}): Layer {
	return {
		id: 'layer-1',
		name: 'Image 1',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 0,
		y: 0,
		width: 200,
		height: 160,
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
		perception: {},
		...overrides
	}
}

describe('layerScaleBake — Upscaled Raster Layer Detection & Normal Re-normalization', () => {
	it('flags upscaled raster layers above threshold and resets flips cleanly', () => {
		const info = computeLayerScaleInfo(makeLayer({ scaleX: -6.8, scaleY: 6.75 }))
		assert.equal(info.isScaled, true)
		assert.equal(info.isUpscaled, true)
		assert.equal(info.canBake, true)
		assert.equal(info.canAutoBake, true)
		assert.equal(info.targetW, 1360)
		assert.equal(info.targetH, 1080)
		assert.equal(info.nextScaleX, -1)
		assert.equal(info.nextScaleY, 1)
	})

	it('skips auto-bake at or below AUTO_BAKE_SCALE_THRESHOLD and downscaled layers', () => {
		const mild = computeLayerScaleInfo(makeLayer({ scaleX: AUTO_BAKE_SCALE_THRESHOLD, scaleY: 1 }))
		assert.equal(mild.isUpscaled, false)
		assert.equal(mild.canAutoBake, false)
		assert.equal(mild.canBake, true)

		const tiny = computeLayerScaleInfo(makeLayer({ scaleX: 1.01, scaleY: 1 }))
		assert.equal(tiny.isScaled, false)
		assert.equal(tiny.canBake, false)

		const down = computeLayerScaleInfo(makeLayer({ scaleX: 0.5, scaleY: 0.5 }))
		assert.equal(down.isUpscaled, false)
		assert.equal(down.canAutoBake, false)
		assert.equal(down.canBake, true)
		assert.equal(down.targetW, 100)
		assert.equal(down.targetH, 80)
	})

	it('caps baked dimensions proportionally at MAX_BAKED_LAYER_DIM while preserving visual size', () => {
		const info = computeLayerScaleInfo(
			makeLayer({ width: 1000, height: 500, scaleX: 6, scaleY: 6 })
		)
		assert.equal(info.targetW, MAX_BAKED_LAYER_DIM)
		assert.equal(info.targetH, 2048)
		assert.ok(Math.abs(info.targetW * info.nextScaleX - 6000) < 1)
		assert.ok(Math.abs(info.targetH * info.nextScaleY - 3000) < 1)
	})

	it('blocks auto-bake for pixel art and blocks all baking for locked, RAW, vector, and non-raster layers', () => {
		const crisp = computeLayerScaleInfo(
			makeLayer({ scaleX: 4, scaleY: 4, pixelSampling: 'nearest' })
		)
		assert.equal(crisp.isPixelArt, true)
		assert.equal(crisp.canBake, true)
		assert.equal(crisp.canAutoBake, false)

		const docCrisp = computeLayerScaleInfo(makeLayer({ scaleX: 4, scaleY: 4 }), true)
		assert.equal(docCrisp.canAutoBake, false)

		const locked = computeLayerScaleInfo(makeLayer({ scaleX: 4, scaleY: 4, locked: true }))
		assert.equal(locked.canBake, false)
		assert.equal(locked.canAutoBake, false)

		const text = computeLayerScaleInfo(makeLayer({ kind: 'text', scaleX: 4, scaleY: 4 }))
		assert.equal(text.canBake, false)

		const raw = computeLayerScaleInfo(
			makeLayer({
				scaleX: 4,
				scaleY: 4,
				rawSpec: {
					rawAssetId: 'raw-1',
					sourceFileName: 'test.dng',
					format: 'DNG',
					fullWidth: 200,
					fullHeight: 160,
					workingWidth: 200,
					workingHeight: 160
				} as Layer['rawSpec']
			})
		)
		assert.equal(raw.canBake, false)

		const vecStroke = computeLayerScaleInfo(
			makeLayer({
				scaleX: 4,
				scaleY: 4,
				vectorBrushStrokes: [
					{
						id: 's1',
						color: '#000000',
						bgColor: '#ffffff',
						erase: false,
						seed: 1,
						createdAt: 0,
						preset: {} as never,
						nodes: []
					}
				]
			})
		)
		assert.equal(vecStroke.canBake, false)
	})

	it('re-normalizes tangent-space normal RGB vectors to unit length while leaving alpha intact', () => {
		const buf = new Uint8ClampedArray([180, 140, 170, 193, 128, 128, 128, 210])
		renormalizeNormalRgba(buf)
		const nx = (buf[0]! / 255) * 2 - 1
		const ny = (buf[1]! / 255) * 2 - 1
		const nz = (buf[2]! / 255) * 2 - 1
		assert.ok(Math.abs(Math.hypot(nx, ny, nz) - 1) < 0.02)
		assert.equal(buf[3], 193)
		// Degenerate zero-length normal resets cleanly to neutral +Z
		assert.equal(buf[4], 128)
		assert.equal(buf[5], 128)
		assert.equal(buf[6], 255)
		assert.equal(buf[7], 210)
	})
})
