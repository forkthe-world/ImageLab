import assert from 'node:assert/strict'
import test from 'node:test'
import { BRUSH_DAB_FRAG, BRUSH_IMPASTO_DAB_FRAG } from '../brush/brushShaders'
import { generateGrainBuffer, generateProceduralTipBuffer } from '../brush/brushTextures'
import { DEFAULT_BRUSH_WET, OIL_MEDIUM_PRESETS } from '../brush/brushTypes'
import { getDefaultBrushPreset } from '../brush/defaultBrushes'
import {
	computeOilLoadDryness,
	createMultiBristleOilState,
	OIL_BRISTLE_STRANDS,
	sampleBristleStripFromRgba,
	stepMultiBristleOilMix
} from '../brush/gpuBrushEngine'

test('16-strand multi-bristle oil engine preserves distinct parallel color ribbons without muddying', () => {
	// 128x128 RGBA buffer: top half (y < 64) vivid cyan, bottom half (y >= 64) warm ochre
	const w = 128
	const h = 128
	const rgba = new Uint8ClampedArray(w * h * 4)
	for (let y = 0; y < h; y++) {
		const isTop = y < 64
		for (let x = 0; x < w; x++) {
			const off = (y * w + x) * 4
			rgba[off] = isTop ? 24 : 235
			rgba[off + 1] = isTop ? 205 : 155
			rgba[off + 2] = isTop ? 230 : 40
			rgba[off + 3] = 255
		}
	}

	// Horizontal stroke (angle = 0) puts perp along +Y: strands 0..7 hit cyan, strands 8..15 hit ochre
	const strip = sampleBristleStripFromRgba(rgba, w, h, w, h, 64, 64, 80, 1, 0)
	assert.equal(strip.length, OIL_BRISTLE_STRANDS)
	assert.ok(strip[1] && strip[1][2] > 0.8 && strip[1][0] < 0.2, 'top strand should sample cyan')
	assert.ok(
		strip[14] && strip[14][0] > 0.8 && strip[14][2] < 0.3,
		'bottom strand should sample ochre'
	)

	const state = createMultiBristleOilState()
	const wet = {
		...DEFAULT_BRUSH_WET,
		enabled: true,
		load: 0.45,
		wetness: 0.78,
		persistence: 0.84,
		mix: 0.35,
		multiBristle: true,
		ribbonStrength: 0.95,
		depletion: 0.4
	}
	const fg: [number, number, number] = [0.95, 0.92, 0.86]
	const out = new Float32Array(OIL_BRISTLE_STRANDS * 4)

	// Step 12 dabs across the split wet paint band, then 10 dabs over clean blank canvas
	for (let i = 0; i < 12; i++) {
		const res = stepMultiBristleOilMix(state, fg, strip, wet, undefined, 0.35, 0, out)
		assert.equal(res.anyPaint, true)
	}
	const blankStrip = new Array<[number, number, number] | null>(OIL_BRISTLE_STRANDS).fill(null)
	for (let i = 0; i < 10; i++) {
		stepMultiBristleOilMix(state, fg, blankStrip, wet, undefined, 0.35, 0.15, out)
	}

	// Strand 1 must still carry distinctly cooler cyan (B > R) while Strand 14 carries warm ochre (R > B)
	const topR = out[1 * 4]!
	const topB = out[1 * 4 + 2]!
	const botR = out[14 * 4]!
	const botB = out[14 * 4 + 2]!
	assert.ok(
		topB - topR > 0.18,
		`expected top bristle strand to retain cyan ribbon, got R=${topR.toFixed(2)} B=${topB.toFixed(2)}`
	)
	assert.ok(
		botR - botB > 0.18,
		`expected bottom bristle strand to retain ochre ribbon, got R=${botR.toFixed(2)} B=${botB.toFixed(2)}`
	)
})

test('natural oil paint load depletion rises smoothly on finite load and disables at Load = 100%', () => {
	const hog = getDefaultBrushPreset('paint-flat-oil')
	const startDry = computeOilLoadDryness(10, 58, hog.wet)
	const midDry = computeOilLoadDryness(450, 58, hog.wet)
	const tailDry = computeOilLoadDryness(1400, 58, hog.wet)

	assert.equal(startDry, 0, 'fresh stroke head should stay fully loaded')
	assert.ok(midDry > startDry, `mid stroke should begin depleting (${midDry})`)
	assert.ok(tailDry > midDry && tailDry <= 0.88, `tail should break into dry bristles (${tailDry})`)

	// Load = 100% disables depletion for infinite continuous paint strokes
	const infiniteDry = computeOilLoadDryness(3000, 58, { ...hog.wet, load: 1 })
	assert.equal(infiniteDry, 0, 'Load = 100% must disable paint depletion')

	// Pure smudge-only blenders never artificially deplete
	const smudge = getDefaultBrushPreset('blend-oil-smudge')
	assert.equal(computeOilLoadDryness(2000, 64, smudge.wet), 0)
})

test('procedural oil tips (filbert, hog, knife) and primed Belgian linen weave generate rich valid masks', () => {
	for (const kind of ['oil-filbert', 'oil-hog', 'oil-knife'] as const) {
		const tip = generateProceduralTipBuffer(kind, 128, 0.85)
		let corePx = 0
		let minX = 128
		let maxX = 0
		let minY = 128
		let maxY = 0
		for (let y = 0; y < 128; y++) {
			for (let x = 0; x < 128; x++) {
				const a = tip.data[(y * 128 + x) * 4 + 3]!
				if (a > 120) corePx++
				if (a > 24) {
					if (x < minX) minX = x
					if (x > maxX) maxX = x
					if (y < minY) minY = y
					if (y > maxY) maxY = y
				}
			}
		}
		assert.ok(corePx > 700, `expected dense oil tip core for ${kind}, got ${corePx}`)
		assert.ok(
			maxY - minY > (maxX - minX) * 1.15,
			`expected ${kind} to span broad perpendicular to +X stroke (${maxY - minY} vs ${maxX - minX})`
		)
	}

	const linen = generateGrainBuffer('canvas-weave', 128)
	let minL = 255
	let maxL = 0
	for (let i = 0; i < linen.data.length; i += 4) {
		const v = linen.data[i]!
		if (v < minL) minL = v
		if (v > maxL) maxL = v
	}
	assert.ok(
		minL < 60 && maxL > 210,
		`expected crisp primed Belgian linen contrast, got ${minL}..${maxL}`
	)
})

test('6-brush oil & knife suite, parametric medium presets, and longitudinal GLSL shaders stay aligned', () => {
	const alla = getDefaultBrushPreset('paint-alla-prima')
	const glaze = getDefaultBrushPreset('paint-oil-glaze')
	const hog = getDefaultBrushPreset('paint-flat-oil')
	const rake = getDefaultBrushPreset('paint-rake-bristle')
	const knife = getDefaultBrushPreset('blend-palette-knife')
	const fan = getDefaultBrushPreset('blend-oil-smudge')

	assert.equal(alla.hotkey, '4')
	assert.equal(alla.tip.kind, 'oil-filbert')
	assert.equal(alla.wet.multiBristle, true)
	assert.equal(glaze.impasto.enabled, false)
	assert.ok(glaze.opacity < 0.85, 'Thin Oil Glaze should be semi-translucent')
	assert.equal(hog.tip.kind, 'oil-hog')
	assert.ok(hog.impasto.depth >= 0.7)
	assert.equal(rake.wet.multiBristle, true)
	assert.equal(knife.tip.kind, 'oil-knife')
	assert.ok(knife.wet.wetness >= 0.7)
	assert.equal(fan.hotkey, '5')
	assert.equal(fan.wet.smudgeOnly, true)
	assert.equal(fan.wet.multiBristle, true)

	// Fat-over-Lean medium ordering: Lean < Alla Prima < Thick Impasto body thickness
	assert.ok(
		OIL_MEDIUM_PRESETS.lean.body < OIL_MEDIUM_PRESETS['alla-prima'].body &&
			OIL_MEDIUM_PRESETS['alla-prima'].body < OIL_MEDIUM_PRESETS.impasto.body
	)

	// Shader invariants: 16-strand uniform, unflipped vLocal.y, dry breakup, and organic non-periodic vLocal.y impasto
	assert.ok(BRUSH_DAB_FRAG.includes('uniform vec4 uBristleColor[16]'))
	assert.ok(BRUSH_DAB_FRAG.includes('uLoadDryness'))
	assert.ok(BRUSH_DAB_FRAG.includes('vLocal.y'))
	assert.ok(
		BRUSH_IMPASTO_DAB_FRAG.includes('sin(vLocal.y *') &&
			!BRUSH_IMPASTO_DAB_FRAG.includes('sin(vLocal.y * 31.4'),
		'impasto micro-hairs must run longitudinally along vLocal.y without synthetic 5-lane 31.4 sine tracks'
	)
	assert.ok(
		alla.grain.depth <= 0.12 && hog.grain.depth <= 0.12 && knife.grain.depth <= 0.12,
		'freshly loaded wet oil brushes must keep low base grain depth so edges stay creamy instead of mossy'
	)
})
