import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
	ALL_BLEND_MODES,
	BLEND_MODE_CATALOG,
	BLEND_MODE_CATEGORIES,
	BLEND_MODE_INDEX,
	evaluateModernBlendRgb,
	evaluatePigmentMix,
	FILTER_COMPATIBLE_BLEND_MODES,
	getBlendModeLabel
} from '../blendModes'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { createBlankDocument } from '../demoProjects'
import { imageLabBlendModeToPsd, psdBlendModeToImageLab } from '../psdInterop'
import {
	FILTER_DISTORT_FRAG,
	FILTER_GEO3D_FRAG,
	FILTER_OPTICS_FRAG,
	FILTER_STYLIZE_FRAG
} from '../webgl/filterShaders'
import { BLEND_ENGINE_GLSL, FX_STYLE_FRAG, LAYER_FRAG } from '../webgl/shaders'

describe('35-Mode Blend Engine — Registry, Perceptual/Physical Math, PSD Parity & Shaders', () => {
	it('defines 35 unique blend modes across 7 categories with locked legacy indices 0..11', () => {
		assert.equal(BLEND_MODE_CATALOG.length, 35)
		assert.equal(ALL_BLEND_MODES.length, 35)
		assert.equal(new Set(ALL_BLEND_MODES).size, 35)
		assert.equal(new Set(BLEND_MODE_CATALOG.map((m) => m.index)).size, 35)
		assert.equal(BLEND_MODE_CATEGORIES.length, 7)

		// Legacy 0..11 indices stay locked for shader compatibility
		assert.equal(BLEND_MODE_INDEX.normal, 0)
		assert.equal(BLEND_MODE_INDEX.multiply, 1)
		assert.equal(BLEND_MODE_INDEX.screen, 2)
		assert.equal(BLEND_MODE_INDEX.overlay, 3)
		assert.equal(BLEND_MODE_INDEX.exclusion, 11)

		// Filter-compatible subset excludes stack-only alpha/3D modes
		assert.equal(FILTER_COMPATIBLE_BLEND_MODES.length, 32)
		assert.ok(!FILTER_COMPATIBLE_BLEND_MODES.includes('erase'))
		assert.ok(!FILTER_COMPATIBLE_BLEND_MODES.includes('behind'))
		assert.ok(!FILTER_COMPATIBLE_BLEND_MODES.includes('depth-intersect'))
		assert.equal(getBlendModeLabel('oklab-color'), 'OKLab Color')
	})

	it('mixes Blue + Yellow into vibrant natural Green via Kubelka-Munk Spectral Pigment', () => {
		const blue: [number, number, number] = [0.08, 0.22, 0.85]
		const yellow: [number, number, number] = [0.96, 0.9, 0.08]
		const mixed = evaluatePigmentMix(blue, yellow, 0.5)
		assert.ok(
			mixed[1] > mixed[0] && mixed[1] > mixed[2],
			`Expected green dominance from Blue+Yellow pigment mix, got ${mixed.join(', ')}`
		)
	})

	it('evaluates OKLab Color/Luminosity, Optical Glow, and Grain Extract/Merge inverse cleanly', () => {
		// Optical Glow adds in linear light with soft highlight rolloff (stays < 1 even at bright sums)
		const glow = evaluateModernBlendRgb('optical-add', [0.85, 0.4, 0.1], [0.85, 0.35, 0.05])
		assert.ok(glow[0] > 0.9 && glow[0] < 1.0 && glow[0] > glow[1] && glow[1] > glow[2])

		// Grain Extract + Grain Merge round-trips midtone texture accurately
		const base: [number, number, number] = [0.45, 0.42, 0.38]
		const target: [number, number, number] = [0.58, 0.49, 0.31]
		const grain = evaluateModernBlendRgb('grain-extract', target, base)
		const merged = evaluateModernBlendRgb('grain-merge', base, grain)
		assert.ok(Math.abs(merged[0] - target[0]) < 1e-4)
		assert.ok(Math.abs(merged[1] - target[1]) < 1e-4)
		assert.ok(Math.abs(merged[2] - target[2]) < 1e-4)

		// OKLab Color keeps dark base dark even when recoloring with bright yellow
		const darkGreen: [number, number, number] = [0.12, 0.22, 0.14]
		const brightYellow: [number, number, number] = [0.98, 0.95, 0.2]
		const recolored = evaluateModernBlendRgb('oklab-color', darkGreen, brightYellow)
		assert.ok(recolored[0] < 0.45 && recolored[1] < 0.45, 'OKLab Color locks dark base lightness')
		assert.ok(recolored[0] > recolored[2] && recolored[1] > recolored[2], 'adopts warm yellow hue')
	})

	it('round-trips all 26 Photoshop PSD-native blend modes 1:1', () => {
		const psdPairs: Array<[string, Parameters<typeof imageLabBlendModeToPsd>[0]]> = [
			['normal', 'normal'],
			['darken', 'darken'],
			['multiply', 'multiply'],
			['color burn', 'color-burn'],
			['linear burn', 'linear-burn'],
			['darker color', 'darker-color'],
			['lighten', 'lighten'],
			['screen', 'screen'],
			['color dodge', 'color-dodge'],
			['linear dodge', 'linear-dodge'],
			['lighter color', 'lighter-color'],
			['overlay', 'overlay'],
			['soft light', 'soft-light'],
			['hard light', 'hard-light'],
			['vivid light', 'vivid-light'],
			['linear light', 'linear-light'],
			['pin light', 'pin-light'],
			['hard mix', 'hard-mix'],
			['difference', 'difference'],
			['exclusion', 'exclusion'],
			['subtract', 'subtract'],
			['divide', 'divide'],
			['hue', 'hue'],
			['saturation', 'saturation'],
			['color', 'color'],
			['luminosity', 'luminosity']
		]
		for (const [psdName, ilMode] of psdPairs) {
			assert.equal(psdBlendModeToImageLab(psdName), ilMode)
			assert.equal(imageLabBlendModeToPsd(ilMode), psdName)
		}
	})

	it('persists modern blend modes through .imagelab ZIP and exposes GLSL modes 0..34', async () => {
		const doc = createBlankDocument('Blend Modes Test', '1:1', '1K')
		doc.layers = [
			{
				id: 'l-pigment',
				name: 'Pigment Wash',
				kind: 'raster',
				visible: true,
				locked: false,
				opacity: 0.9,
				blendMode: 'pigment-mix',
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
				adjustments: {
					exposure: 0,
					contrast: 0,
					saturation: 0,
					temperature: 0,
					tint: 0,
					vignette: 0
				},
				perception: {}
			},
			{
				id: 'l-depth',
				name: '3D Intersect Title',
				kind: 'raster',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'depth-intersect',
				x: 0,
				y: 0,
				width: 512,
				height: 512,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: 0.4,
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
		]

		const zip = await saveProjectContainer(doc)
		const loaded = await loadProjectContainer(zip)
		assert.equal(loaded.layers[0]?.blendMode, 'pigment-mix')
		assert.equal(loaded.layers[1]?.blendMode, 'depth-intersect')

		assert.ok(BLEND_ENGINE_GLSL.includes('mode == 31'))
		assert.ok(LAYER_FRAG.includes('uBlendMode == 32'))
		assert.ok(LAYER_FRAG.includes('uBlendMode == 33'))
		assert.ok(LAYER_FRAG.includes('uBlendMode == 34'))
		assert.ok(LAYER_FRAG.includes('uSceneDepthTex'))
		assert.ok(FX_STYLE_FRAG.includes('uBlendMode == 32'))
		assert.ok(FILTER_OPTICS_FRAG.includes('bndPigmentMix('))
	})

	it('keeps OKLab Color black on #0000FF over #000000, Pigment Mix idempotent on copper, and hardens GLSL filters', () => {
		const blackBlue = evaluateModernBlendRgb('oklab-color', [0, 0, 0], [0, 0, 1])
		assert.ok(
			blackBlue[0] < 0.01 && blackBlue[1] < 0.01 && blackBlue[2] < 0.01,
			`Expected pure black to stay black under OKLab Color #0000FF, got ${blackBlue.join(', ')}`
		)

		const copper: [number, number, number] = [196 / 255, 104 / 255, 30 / 255]
		const selfMix = evaluatePigmentMix(copper, copper, 0.5)
		assert.ok(Math.abs(selfMix[0] - copper[0]) < 1e-4)
		assert.ok(Math.abs(selfMix[1] - copper[1]) < 1e-4)
		assert.ok(Math.abs(selfMix[2] - copper[2]) < 1e-4)

		// GLSL parity checks for Pass 1 QA shader fixes
		assert.ok(BLEND_ENGINE_GLSL.includes('bndOklabToLin(vec3(L, 0.0, 0.0))'))
		assert.ok(BLEND_ENGINE_GLSL.includes('bndPigmentMixRaw('))
		assert.ok(FILTER_DISTORT_FRAG.includes('1.0 / (1.0 + (-amt) * 0.55 * r2)'))
		assert.ok(FILTER_DISTORT_FRAG.includes('vec3 preRgb = vec3(0.0);'))
		assert.ok(FILTER_STYLIZE_FRAG.includes('float nFine = fltValueNoise(gp * 1.45) - 0.5;'))
		assert.ok(FILTER_OPTICS_FRAG.includes('const int TS_TAPS = 48;'))
		assert.ok(FILTER_OPTICS_FRAG.includes('const int TAPS = 84;'))
		assert.ok(FILTER_GEO3D_FRAG.includes('const int DB_TAPS = 64;'))
	})
})
