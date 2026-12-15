// Unit Tests: sprite_creator OKLab Palette, Pixel Pipeline, Domain Profiles & .imagelab v1.6
// -----------------------------------------------------------------------------------------
// Description: Verifies sRGB<->OKLab round-trip, 5-tone hue-shifted ramp expansion, chroma-key
// selection, border flood-fill cutout, grid downsample, eye-safe cluster cleanup, 1px outlines,
// 4-frame idle breathing synthesis, L-corner pixel-perfect filter, OpenRouter catalog parsing,
// and native 16x16 .imagelab v1.6 container persistence.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { createCustomDocument } from '../documentFactory'
import { buildDomainGuidedPrompt, createDefaultPixelParams } from '../domainProfiles'
import {
	DEFAULT_COZY_16_STYLE_BIBLE,
	expandRampTo5HueShifted,
	hexToRgb,
	oklabPixelToSrgb,
	pickChromaKey,
	quantizeToPalette,
	srgbPixelToOklab
} from '../oklabPalette'
import {
	estimateModelImageCostUsd,
	formatShortModelLabel,
	parseOpenRouterModelsPayload
} from '../openRouterModels'
import {
	applyPixelOutline,
	bresenhamLine,
	cleanPixelClusters,
	downsampleToPixelGrid,
	filterLCornerPixelPerfect,
	floodFillExactRgba,
	mirrorCoordX,
	processCellGridRgba,
	removeBackgroundRgba,
	type RgbaBuffer,
	stampPixelBrush,
	synthesizeIdleBreathingStripRgba
} from '../pixelPipeline'
import type { Layer } from '../types'

const TINY_PNG =
	'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

describe('oklabPalette — Perceptual OKLab Ramps, Chroma Key & Quantizer', () => {
	it('round-trips sRGB <-> OKLab within <= 1 byte across neutral and saturated colors', () => {
		const samples: Array<[number, number, number]> = [
			[0, 0, 0],
			[255, 255, 255],
			[196, 104, 30],
			[34, 27, 22],
			[72, 168, 108],
			[224, 90, 71],
			[249, 246, 241]
		]
		for (const [r, g, b] of samples) {
			const [L, a, ob] = srgbPixelToOklab(r, g, b)
			const [rr, gg, bb] = oklabPixelToSrgb(L, a, ob)
			assert.ok(Math.abs(rr - r) <= 1, `R drift ${rr} vs ${r}`)
			assert.ok(Math.abs(gg - g) <= 1, `G drift ${gg} vs ${g}`)
			assert.ok(Math.abs(bb - b) <= 1, `B drift ${bb} vs ${b}`)
		}
	})

	it('expands 1..4 swatches into 5 monotonically lighter hue-shifted tones and preserves 5-tone ramps', () => {
		const fromOne = expandRampTo5HueShifted(['#c4681e'])
		assert.equal(fromOne.length, 5)
		const lightnesses = fromOne.map((hex) => {
			const [r, g, b] = hexToRgb(hex)
			return srgbPixelToOklab(r, g, b)[0]
		})
		for (let i = 1; i < lightnesses.length; i++) {
			assert.ok(
				lightnesses[i]! > lightnesses[i - 1]!,
				`Expected strictly increasing OKLab L: ${lightnesses.join(', ')}`
			)
		}

		// Idempotent when already 5 sorted colors
		const again = expandRampTo5HueShifted(fromOne)
		assert.deepEqual(again, fromOne)
	})

	it('picks the furthest chroma key from the active palette and quantizes with optional Bayer dithering', () => {
		// When magenta #ff00ff is inside the palette, pickChromaKey must avoid #ff00ff
		const key = pickChromaKey(['#ff00ff', '#eb12e8', '#331133'])
		assert.notEqual(key.toLowerCase(), '#ff00ff')

		const palette = ['#201815', '#c4681e', '#f9f6f1']
		const data = new Uint8ClampedArray(4 * 4 * 4)
		for (let i = 0; i < 16; i++) {
			data[i * 4] = 190
			data[i * 4 + 1] = 102
			data[i * 4 + 2] = 35
			data[i * 4 + 3] = 255
		}
		const quantized = quantizeToPalette(data, 4, 4, palette, 1.0, 'none')
		assert.deepEqual([quantized[0], quantized[1], quantized[2]], [196, 104, 30])

		const bayered = quantizeToPalette(data, 4, 4, palette, 1.0, 'bayer4')
		assert.equal(bayered[3], 255)
	})
})

describe('pixelPipeline — sprite_creator Deterministic Post-Processing & Drawing', () => {
	it('removes exterior chroma background via border flood-fill while preserving enclosed interior colors', () => {
		const w = 16
		const h = 16
		const data = new Uint8ClampedArray(w * h * 4)
		// Fill entire canvas with magenta chroma key
		for (let i = 0; i < w * h; i++) {
			data[i * 4] = 255
			data[i * 4 + 1] = 0
			data[i * 4 + 2] = 255
			data[i * 4 + 3] = 255
		}
		// Draw closed dark outline box [4..11] enclosing an interior magenta gem at (7, 7)
		for (let y = 4; y <= 11; y++) {
			for (let x = 4; x <= 11; x++) {
				const isBorder = x === 4 || x === 11 || y === 4 || y === 11
				const idx = (y * w + x) * 4
				if (isBorder) {
					data[idx] = 30
					data[idx + 1] = 25
					data[idx + 2] = 28
				} else if (x !== 7 || y !== 7) {
					data[idx] = 196
					data[idx + 1] = 104
					data[idx + 2] = 30
				}
			}
		}

		const cut = removeBackgroundRgba(
			{ width: w, height: h, data },
			[255, 0, 255],
			0.14,
			'binary',
			0
		)
		// Exterior corner pixel stripped to alpha 0
		assert.equal(cut.data[3], 0)
		// Enclosed interior magenta pixel at (7, 7) strictly preserved opaque!
		const gemIdx = (7 * w + 7) * 4
		assert.equal(cut.data[gemIdx + 3], 255)
		assert.equal(cut.data[gemIdx], 255)
		assert.equal(cut.data[gemIdx + 2], 255)
	})

	it('downsamples an 8x upscaled sprite back to exact 16x16 and preserves 1x1 dark eyes during cluster cleanup', () => {
		// Build a 16x16 character face with a 1x1 dark pupil at (6, 7) inside a light face [4..11, 4..11]
		// plus a 1x1 stray exterior noise pixel at (5, 5) of a different hue
		const nativeW = 16
		const nativeH = 16
		const nativeBuf: RgbaBuffer = {
			width: nativeW,
			height: nativeH,
			data: new Uint8ClampedArray(nativeW * nativeH * 4)
		}
		const setPx = (
			buf: RgbaBuffer,
			x: number,
			y: number,
			r: number,
			g: number,
			b: number,
			a = 255
		) => {
			const i = (y * buf.width + x) * 4
			buf.data[i] = r
			buf.data[i + 1] = g
			buf.data[i + 2] = b
			buf.data[i + 3] = a
		}
		for (let y = 4; y <= 11; y++) {
			for (let x = 4; x <= 11; x++) {
				setPx(nativeBuf, x, y, 240, 205, 180, 255)
			}
		}
		// 1x1 dark pupil at (6, 7) surrounded on all 4 sides by bright skin
		setPx(nativeBuf, 6, 7, 28, 22, 24, 255)

		// Upscale 8x to 128x128
		const upW = 128
		const upH = 128
		const upBuf: RgbaBuffer = {
			width: upW,
			height: upH,
			data: new Uint8ClampedArray(upW * upH * 4)
		}
		for (let y = 0; y < upH; y++) {
			for (let x = 0; x < upW; x++) {
				const sx = Math.floor(x / 8)
				const sy = Math.floor(y / 8)
				const si = (sy * nativeW + sx) * 4
				const di = (y * upW + x) * 4
				upBuf.data[di] = nativeBuf.data[si]!
				upBuf.data[di + 1] = nativeBuf.data[si + 1]!
				upBuf.data[di + 2] = nativeBuf.data[si + 2]!
				upBuf.data[di + 3] = nativeBuf.data[si + 3]!
			}
		}

		const recovered = downsampleToPixelGrid(upBuf, 16, 16, 'mode', 0, 0)
		const cleaned = cleanPixelClusters(recovered, 2)
		const eyeIdx = (7 * 16 + 6) * 4
		assert.equal(cleaned.data[eyeIdx + 3], 255)
		assert.ok(cleaned.data[eyeIdx]! < 50, 'Dark 1x1 eye pupil must be preserved!')

		const outlined = applyPixelOutline(cleaned, 'tinted_dark')
		// Pixel at (3, 7) directly outside the face edge at x=4 receives a 1px outline
		assert.equal(outlined.data[(7 * 16 + 3) * 4 + 3], 255)
	})

	it('synthesizes a $0 4-frame idle breathing strip and processes multi-cell sprite strips', () => {
		const charBuf: RgbaBuffer = {
			width: 16,
			height: 24,
			data: new Uint8ClampedArray(16 * 24 * 4)
		}
		for (let y = 6; y <= 21; y++) {
			for (let x = 5; x <= 10; x++) {
				const idx = (y * 16 + x) * 4
				charBuf.data[idx] = 196
				charBuf.data[idx + 1] = 104
				charBuf.data[idx + 2] = 30
				charBuf.data[idx + 3] = 255
			}
		}

		const idle = synthesizeIdleBreathingStripRgba(charBuf)
		assert.equal(idle.frames.length, 4)
		assert.equal(idle.strip.width, 64)
		assert.equal(idle.strip.height, 24)
		// Foot baseline at y = 21 stays planted in frame 0 (x=7) and frame 2 (x = 32 + 7 = 39)
		assert.equal(idle.strip.data[(21 * 64 + 7) * 4 + 3], 255)
		assert.equal(idle.strip.data[(21 * 64 + 39) * 4 + 3], 255)

		// Process 4x1 grid
		const params = {
			...createDefaultPixelParams('pixel-16-cozy'),
			targetW: 64,
			targetH: 24,
			cols: 4,
			rows: 1,
			removeBg: false
		}
		const gridRes = processCellGridRgba(idle.strip, params, DEFAULT_COZY_16_STYLE_BIBLE)
		assert.equal(gridRes.sheet.width, 64)
		assert.equal(gridRes.frameW, 16)
		assert.equal(gridRes.cells[0]?.length, 4)
	})

	it('filters L-corner doubles in pixel-perfect strokes and mirrors coordinates per strip frame', () => {
		const rawStroke: Array<[number, number]> = [
			[2, 2],
			[3, 2],
			[3, 3],
			[4, 3]
		]
		const perfect = filterLCornerPixelPerfect(rawStroke)
		// (3, 2) is an L-elbow between (2, 2) and (3, 3) -> removed!
		assert.deepEqual(perfect, [
			[2, 2],
			[3, 3],
			[4, 3]
		])

		const line = bresenhamLine(0, 0, 3, 3)
		assert.equal(line.length, 4)

		// Whole-sprite mirror vs 16px-frame strip mirror on 64px strip
		assert.equal(mirrorCoordX(2, 16, null), 13)
		assert.equal(mirrorCoordX(18, 64, 16), 29) // Frame #1 [16..31]: 16 + (15 - 2) = 29

		const canvasBuf: RgbaBuffer = {
			width: 16,
			height: 16,
			data: new Uint8ClampedArray(16 * 16 * 4)
		}
		stampPixelBrush(canvasBuf, 2, 4, [196, 104, 30, 255], 1, true, null)
		assert.equal(canvasBuf.data[(4 * 16 + 2) * 4 + 3], 255)
		assert.equal(canvasBuf.data[(4 * 16 + 13) * 4 + 3], 255)

		floodFillExactRgba(canvasBuf, 0, 0, [34, 27, 22, 255])
		assert.equal(canvasBuf.data[0], 34)
	})
})

describe('domainProfiles, openRouterModels & .imagelab v1.6 Sprite Persistence', () => {
	it('builds chroma-keyed domain prompts and parses OpenRouter /models catalogs', () => {
		const guided = buildDomainGuidedPrompt(
			'cozy blacksmith anvil',
			'pixel-16-cozy',
			DEFAULT_COZY_16_STYLE_BIBLE,
			createDefaultPixelParams('pixel-16-cozy')
		)
		assert.ok(guided.chromaKeyHex)
		assert.ok(guided.prompt.includes(guided.chromaKeyHex!))

		const parsed = parseOpenRouterModelsPayload([
			{
				id: 'black-forest-labs/flux.2-pro',
				name: 'FLUX.2 Pro',
				context_length: 32768,
				architecture: { input_modalities: ['text'], output_modalities: ['image'] },
				pricing: { prompt: '0', completion: '0', image: '0.04' }
			},
			{
				id: 'google/gemini-2.5-flash',
				name: 'Gemini 2.5 Flash',
				context_length: 1000000,
				architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
				pricing: { prompt: '0.0000003', completion: '0.0000025' }
			}
		])
		assert.equal(parsed.imageModels.length, 1)
		assert.equal(parsed.visionModels.length, 1)
		assert.equal(formatShortModelLabel('google/gemini-nano-banana-3'), 'NB3')
		assert.ok(estimateModelImageCostUsd('google/gemini-nano-banana-3', 2) > 0.05)
	})

	it('round-trips a native 16x16 pixel-art document with styleBible and layer.pixelSpec in .imagelab v1.6', async () => {
		const doc = createCustomDocument({
			name: 'Cozy 16x16 Tile',
			width: 16,
			height: 16,
			backgroundColor: 'transparent'
		})
		const spriteLayer: Layer = {
			id: 'spr-1',
			name: 'Oak Sprout',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: 16,
			height: 16,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.5,
			srcDataUrl: TINY_PNG,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {},
			pixelSpec: {
				rawSrcDataUrl: TINY_PNG,
				chromaKeyHex: '#ff00ff',
				frameW: 16,
				frameH: 16,
				anchorX: 8,
				anchorY: 14,
				previewMode: 'static',
				previewFps: 6,
				params: { ...createDefaultPixelParams('pixel-16-cozy'), targetW: 16, targetH: 16 }
			}
		}

		const fullDoc = {
			...doc,
			domainProfile: 'pixel-16-cozy' as const,
			pixelArtMode: true,
			styleBible: DEFAULT_COZY_16_STYLE_BIBLE,
			layers: [spriteLayer],
			selectedLayerId: 'spr-1'
		}

		const zipBytes = await saveProjectContainer(fullDoc)
		const restored = await loadProjectContainer(zipBytes)
		assert.equal(restored.width, 16)
		assert.equal(restored.height, 16)
		assert.equal(restored.domainProfile, 'pixel-16-cozy')
		assert.equal(restored.pixelArtMode, true)
		assert.equal(restored.styleBible?.paletteRamps.length, 12)
		const restoredLayer = restored.layers[0]!
		assert.equal(restoredLayer.pixelSpec?.params.targetW, 16)
		assert.equal(restoredLayer.pixelSpec?.rawSrcDataUrl, TINY_PNG)
		assert.equal(restoredLayer.pixelSpec?.anchorX, 8)
		assert.equal(restoredLayer.pixelSpec?.anchorY, 14)
	})
})
