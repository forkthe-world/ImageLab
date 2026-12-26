// Selection, Masking, Smart Select & Procedural/Pattern Unit Tests
// ----------------------------------------------------------------
// Description: Verifies layer masks, Marching Squares contours, Tier-0/Guided Filter/SAM
// Smart Selections, blob-creator v0.3.0 procedural engine, and seamless Pattern Studio.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { unzipSync } from 'fflate'
import { buildToolFlyoutOptions } from '../../components/studio/toolVariants'
import { computeWrappedDabPoints } from '../brushGeometry'
import { PALETTE_COMMANDS, matchCommands } from '../commandPalette'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { createBlankDocument, DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { inferActiveLayerModules, resolveHistoryOpFeature } from '../layerModules'
import { stripSourceKindModules } from '../layerRasterize'
import {
	clampMaskDensity,
	colorHexToMaskGray,
	computeEffectiveMaskAlpha,
	traceMaskBoundsToSelection
} from '../maskOps'
import { buildStarterProceduralSwatches, loadCustomPatterns } from '../patternLibrary'
import {
	computePatternTilePlacements,
	createDefaultPatternSpec,
	offsetRgbaBuffer
} from '../patternMaker'
import {
	ATELIER_PROCEDURAL_PALETTES,
	createDefaultProceduralSpec,
	generateProceduralCohesiveSet,
	heightMapRgbaToNormalRgba,
	listProceduralGenerators,
	proceduralSvgToDataUrl,
	renderProceduralSvgMarkup
} from '../proceduralSvg'
import { buildSeamHealPrompt, buildSeamlessTilePrompt } from '../prompts'
import { buildCenterCrossSeamMaskBuffer } from '../seamlessAi'
import {
	combineAlphaBuffers,
	computeAlphaBounds,
	extractMarchingSquaresContours,
	invertAlphaBuffer,
	morphAlphaBuffer,
	resolveThumbSelectionOp
} from '../selectionMask'
import { isPointInSelection } from '../selectionOps'
import { guidedFilterAlpha, refineSelectionEdgeAlpha } from '../smartSelect/guidedFilter'
import { computeValidMaskFraction, decodeSamPredMaskToAlpha } from '../smartSelect/maskDecode'
import {
	clearNeuralModelCache,
	detectWebGpuSupport,
	getNeuralCacheSummary,
	NEURAL_MODEL_SPECS
} from '../smartSelect/modelCache'
import {
	computeColorRangeAlpha,
	computeDepthRangeAlpha,
	computeLuminosityRangeAlpha,
	computeNormalAngleAlpha,
	computeSmartBrushAlpha,
	computeSmartWandAlpha,
	deltaE76,
	rgbToLab
} from '../smartSelect/tier0'
import { buildVectorShapeSvg } from '../vectorShapes'

test('maskOps: grayscale ink, density/disable evaluation, contour selection, and .imagelab persistence', async () => {
	assert.equal(colorHexToMaskGray('#ffffff'), '#ffffff')
	assert.equal(colorHexToMaskGray('#000000'), '#000000')
	assert.equal(colorHexToMaskGray('#fff'), '#ffffff')
	assert.equal(colorHexToMaskGray('#000'), '#000000')
	// Rec.709 luminance of Burnished Copper (#c4681e): 0.2126*196 + 0.7152*104 + 0.0722*30 = 118.2 -> #767676
	assert.equal(colorHexToMaskGray('#c4681e'), '#767676')

	assert.equal(clampMaskDensity(undefined), 1)
	assert.equal(clampMaskDensity(1.5), 1)
	assert.equal(clampMaskDensity(-0.2), 0)

	// Normal, inverted, density, and disabled evaluation
	assert.equal(computeEffectiveMaskAlpha(0, { density: 1, disabled: false }), 0)
	assert.equal(computeEffectiveMaskAlpha(1, { density: 1, disabled: false }), 1)
	assert.equal(computeEffectiveMaskAlpha(0, { inverted: true, density: 1 }), 1)
	assert.equal(computeEffectiveMaskAlpha(0, { density: 0.5 }), 0.5)
	assert.equal(computeEffectiveMaskAlpha(1, { density: 0.5 }), 1)
	assert.equal(computeEffectiveMaskAlpha(0, { density: 1, disabled: true }), 1)

	const layerBox = {
		x: 100,
		y: 50,
		width: 200,
		height: 200,
		scaleX: 1,
		scaleY: 1,
		rotation: 0
	}

	// 1. Rectangular revealed mask -> crisp 'rect' selection
	const w = 40
	const h = 40
	const rectBuf = new Uint8ClampedArray(w * h * 4)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const off = (y * w + x) * 4
			const inside = x >= 10 && x < 30 && y >= 10 && y < 30
			const v = inside ? 255 : 0
			rectBuf[off] = v
			rectBuf[off + 1] = v
			rectBuf[off + 2] = v
			rectBuf[off + 3] = 255
		}
	}
	const rectSel = traceMaskBoundsToSelection(rectBuf, w, h, layerBox)
	assert.deepEqual(rectSel, {
		shape: 'rect',
		x: 150,
		y: 100,
		width: 100,
		height: 100
	})

	// 2. Circular revealed mask -> smooth contoured 'lasso' selection
	const circBuf = new Uint8ClampedArray(w * h * 4)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const off = (y * w + x) * 4
			const inside = Math.hypot(x - 20, y - 20) <= 12
			const v = inside ? 255 : 0
			circBuf[off] = v
			circBuf[off + 1] = v
			circBuf[off + 2] = v
			circBuf[off + 3] = 255
		}
	}
	const circSel = traceMaskBoundsToSelection(circBuf, w, h, layerBox)
	assert.ok(circSel && circSel.shape === 'lasso')
	assert.equal(circSel.smoothed, true)
	assert.ok((circSel.points?.length ?? 0) >= 6)
	assert.equal(isPointInSelection(circSel, 200, 150), true)
	assert.equal(isPointInSelection(circSel, 105, 55), false)

	// 3. Empty black mask -> null; inverted empty mask -> full rect
	const emptyBuf = new Uint8ClampedArray(w * h * 4)
	for (let i = 3; i < emptyBuf.length; i += 4) emptyBuf[i] = 255
	assert.equal(traceMaskBoundsToSelection(emptyBuf, w, h, layerBox), null)
	const invSel = traceMaskBoundsToSelection(emptyBuf, w, h, layerBox, { inverted: true })
	assert.deepEqual(invSel, { shape: 'rect', x: 100, y: 50, width: 200, height: 200 })

	// 4. Schema + .imagelab ZIP round-trip persists maskDisabled & maskDensity
	const schema = JSON.parse(fs.readFileSync('docs/format/imagelab-v1.schema.json', 'utf8'))
	assert.equal(schema.properties.layers.items.properties.maskDisabled.type, 'boolean')
	assert.equal(schema.properties.layers.items.properties.maskDensity.type, 'number')

	const doc = createBlankDocument('Mask Persistence Test', '1:1', '1K', '#f9f6f1')
	doc.layers.push({
		id: 'layer-masked',
		name: 'Masked Layer',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 0,
		y: 0,
		width: 64,
		height: 64,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskDataUrl:
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
		maskMode: 'opacity',
		maskInverted: true,
		maskFeather: 6.5,
		maskDisabled: true,
		maskDensity: 0.65,
		adjustments: { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, vignette: 0 },
		perception: {}
	})
	const saved = await saveProjectContainer(doc)
	const loaded = await loadProjectContainer(saved)
	const restored = loaded.layers.find((l) => l.id === 'layer-masked')
	assert.ok(restored)
	assert.equal(restored.maskMode, 'opacity')
	assert.equal(restored.maskInverted, true)
	assert.equal(restored.maskFeather, 6.5)
	assert.equal(restored.maskDisabled, true)
	assert.equal(restored.maskDensity, 0.65)
	assert.ok(restored.maskDataUrl?.startsWith('data:image/png;base64,'))
})

test('selectionMask: boolean ops, invert, expand/contract, and Marching Squares multi-ring holes', () => {
	const a = new Uint8Array([0, 128, 255, 200])
	const b = new Uint8Array([255, 64, 100, 255])

	assert.deepEqual([...combineAlphaBuffers(a, b, 'replace')], [255, 64, 100, 255])
	assert.deepEqual([...combineAlphaBuffers(a, b, 'add')], [255, 128, 255, 255])
	assert.deepEqual([...combineAlphaBuffers(a, b, 'subtract')], [0, 64, 155, 0])
	assert.deepEqual([...combineAlphaBuffers(a, b, 'intersect')], [0, 64, 100, 200])
	assert.deepEqual([...invertAlphaBuffer(a)], [255, 127, 0, 55])

	// Expand / contract on a 24x24 buffer with a centered 8x8 square [8..15]
	const w = 24
	const h = 24
	const sq = new Uint8Array(w * h)
	for (let y = 8; y < 16; y++) {
		for (let x = 8; x < 16; x++) sq[y * w + x] = 255
	}
	const expanded = morphAlphaBuffer(sq, w, h, 2)
	const contracted = morphAlphaBuffer(sq, w, h, -2)
	const expBounds = computeAlphaBounds(expanded, w, h)
	const conBounds = computeAlphaBounds(contracted, w, h)
	assert.deepEqual(expBounds, { x: 6, y: 6, width: 12, height: 12 })
	assert.deepEqual(conBounds, { x: 10, y: 10, width: 4, height: 4 })

	// Donut (outer square with center hole) -> 2 closed rings + accurate even-odd hit-testing
	const dw = 32
	const dh = 32
	const donut = new Uint8Array(dw * dh)
	for (let y = 4; y < 28; y++) {
		for (let x = 4; x < 28; x++) {
			const inHole = x >= 12 && x < 20 && y >= 12 && y < 20
			if (!inHole) donut[y * dw + x] = 255
		}
	}
	const rings = extractMarchingSquaresContours(donut, dw, dh, 0, 0, 10, 10)
	assert.equal(rings.length, 2, `expected outer + inner hole rings, got ${rings.length}`)
	const maskSel = {
		shape: 'mask' as const,
		x: 40,
		y: 40,
		width: 240,
		height: 240,
		contourRings: rings,
		points: rings[0]
	}
	assert.equal(isPointInSelection(maskSel, 80, 80), true)
	assert.equal(isPointInSelection(maskSel, 160, 160), false)
	assert.equal(isPointInSelection(maskSel, 10, 10), false)
})

test('resolveThumbSelectionOp: maps all Ctrl/Cmd + Shift/Alt thumbnail combos', () => {
	const m = (ctrlKey: boolean, metaKey: boolean, shiftKey: boolean, altKey: boolean) =>
		resolveThumbSelectionOp({ ctrlKey, metaKey, shiftKey, altKey })

	// Without Ctrl/Cmd, plain/Shift-only/Alt-only keep layer & mask behavior
	assert.equal(m(false, false, false, false), null)
	assert.equal(m(false, false, true, false), null)
	assert.equal(m(false, false, false, true), null)
	assert.equal(m(false, false, true, true), null)

	// Windows/Linux Ctrl combos
	assert.equal(m(true, false, false, false), 'replace')
	assert.equal(m(true, false, true, false), 'add')
	assert.equal(m(true, false, false, true), 'subtract')
	assert.equal(m(true, false, true, true), 'intersect')

	// macOS Cmd combos
	assert.equal(m(false, true, false, false), 'replace')
	assert.equal(m(false, true, true, false), 'add')
	assert.equal(m(false, true, false, true), 'subtract')
	assert.equal(m(false, true, true, true), 'intersect')

	// Ensure mask & content thumbnails check resolveThumbSelectionOp before Shift/Alt fallbacks
	const panelSrc = fs.readFileSync('src/components/studio/LayersPanel.tsx', 'utf8')
	assert.ok(panelSrc.includes('loadLayerPixelsAsSelection(layer.id, selOp)'))
	assert.ok(panelSrc.includes('loadMaskAsSelection(layer.id, selOp)'))
	const maskHandlerIdx = panelSrc.indexOf('onSelectMaskThumb={(e) => {')
	const selOpIdx = panelSrc.indexOf('resolveThumbSelectionOp(e)', maskHandlerIdx)
	const shiftIdx = panelSrc.indexOf('if (e.shiftKey)', maskHandlerIdx)
	assert.ok(maskHandlerIdx > 0 && selOpIdx > maskHandlerIdx && selOpIdx < shiftIdx)
})

test('smartSelect Tier-0: CIELAB Smart Wand, Quick Select Brush, and Luminosity/Color/Depth/Normal Ranges', () => {
	const labBlack = rgbToLab(0, 0, 0)
	const labWhite = rgbToLab(255, 255, 255)
	assert.ok(Math.abs(deltaE76(labBlack, labWhite) - 100) < 0.5)
	assert.equal(deltaE76(labWhite, labWhite), 0)

	const w = 30
	const h = 20
	const rgba = new Uint8ClampedArray(w * h * 4)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const o = (y * w + x) * 4
			const isWall = x >= 10 && x < 20
			rgba[o] = isWall ? 15 : 200
			rgba[o + 1] = isWall ? 15 : 100
			rgba[o + 2] = isWall ? 15 : 30
			rgba[o + 3] = 255
		}
	}

	const contig = computeSmartWandAlpha(rgba, w, h, 3, 10, { tolerance: 18, contiguous: true })
	const global = computeSmartWandAlpha(rgba, w, h, 3, 10, { tolerance: 18, contiguous: false })
	assert.ok(contig[10 * w + 3]! > 220)
	assert.equal(contig[10 * w + 15], 0)
	assert.equal(contig[10 * w + 25], 0)
	assert.ok(global[10 * w + 25]! > 220)
	assert.equal(global[10 * w + 15], 0)

	const brushAlpha = computeSmartBrushAlpha(
		rgba,
		w,
		h,
		[
			{ x: 3, y: 5 },
			{ x: 3, y: 15 }
		],
		3,
		{ tolerance: 24 }
	)
	assert.ok(brushAlpha[10 * w + 8]! > 200)
	assert.equal(brushAlpha[10 * w + 14], 0)

	const colRange = computeColorRangeAlpha(rgba, w, h, [200, 100, 30], 20)
	assert.ok(colRange[10 * w + 2]! > 220 && colRange[10 * w + 25]! > 220)
	assert.equal(colRange[10 * w + 15], 0)

	const lumRange = computeLuminosityRangeAlpha(rgba, w, h, 0, 0.2, 0.04)
	assert.ok(lumRange[10 * w + 15]! > 220)
	assert.equal(lumRange[10 * w + 2], 0)

	const depthRgba = new Uint8ClampedArray(w * h * 4)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const o = (y * w + x) * 4
			const v = x < 15 ? 25 : 230
			depthRgba[o] = v
			depthRgba[o + 1] = v
			depthRgba[o + 2] = v
			depthRgba[o + 3] = 255
		}
	}
	const nearSlice = computeDepthRangeAlpha(depthRgba, w, h, 0.7, 1.0, 0.05)
	assert.equal(nearSlice[10 * w + 5], 0)
	assert.ok(nearSlice[10 * w + 22]! > 220)

	const normRgba = new Uint8ClampedArray(w * h * 4)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const o = (y * w + x) * 4
			normRgba[o] = x < 15 ? 255 : 128
			normRgba[o + 1] = 128
			normRgba[o + 2] = x < 15 ? 128 : 255
			normRgba[o + 3] = 255
		}
	}
	const frontFaces = computeNormalAngleAlpha(normRgba, w, h, 22, 10, 25)
	assert.ok(frontFaces[10 * w + 22]! > 220)
	assert.equal(frontFaces[10 * w + 5], 0)
})

test('smartSelect Guided Filter: aligns soft trimap edge onto crisp image boundary while preserving interior/exterior', () => {
	const w = 32
	const h = 24
	const guide = new Uint8ClampedArray(w * h * 4)
	const roughMask = new Uint8Array(w * h)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const o = (y * w + x) * 4
			const val = x >= 16 ? 240 : 20
			guide[o] = val
			guide[o + 1] = val
			guide[o + 2] = val
			guide[o + 3] = 255
			roughMask[y * w + x] = x >= 14 ? 255 : 0
		}
	}

	const gf = guidedFilterAlpha(guide, roughMask, w, h, 4, 0.002)
	assert.ok(gf[12 * w + 14]! < 120, `expected dark px suppressed, got ${gf[12 * w + 14]}`)
	assert.ok(gf[12 * w + 17]! > 170, `expected bright px preserved, got ${gf[12 * w + 17]}`)

	const refined = refineSelectionEdgeAlpha(guide, roughMask, w, h, { radius: 4, contrast: 0.2 })
	assert.equal(refined[12 * w + 2], 0)
	assert.equal(refined[12 * w + 29], 255)
	assert.ok(refined[12 * w + 14]! < refined[12 * w + 17]!)
})

test('smartSelect modelCache: enforces permissive MIT/Apache-2.0 licenses and SSR-safe cache queries', async () => {
	for (const spec of Object.values(NEURAL_MODEL_SPECS)) {
		assert.ok(
			spec.license === 'Apache-2.0' || spec.license === 'MIT',
			`Local model ${spec.id} must use permissive MIT/Apache-2.0 license`
		)
	}
	assert.equal(await detectWebGpuSupport(), false)
	const summary = await getNeuralCacheSummary()
	assert.equal(summary.supported, false)
	assert.equal(summary.entryCount, 0)
	assert.equal(await clearNeuralModelCache(), false)
})

test('smartSelect maskDecode: extracts winning SAM/EdgeTAM logit slice and crops aspect padding accurately', () => {
	assert.deepEqual(computeValidMaskFraction([[1024, 1024]], 1024, 1024), { fracW: 1, fracH: 1 })
	assert.deepEqual(computeValidMaskFraction([[512, 1024]], 1024, 1024), { fracW: 1, fracH: 0.5 })

	const w = 8
	const h = 8
	const raw = new Float32Array(2 * w * h).fill(-4)
	for (let y = 0; y < 4; y++) {
		for (let x = 0; x < 4; x++) {
			raw[w * h + y * w + x] = 4
		}
	}
	const alpha = decodeSamPredMaskToAlpha(raw, [1, 1, 2, h, w], 1, 16, 8, 1, 0.5)
	assert.ok(alpha[1 * 16 + 2]! > 240, `top-left should be solid, got ${alpha[1 * 16 + 2]}`)
	assert.ok(
		alpha[6 * 16 + 2]! > 240,
		`bottom-left of unpadded region should be solid, got ${alpha[6 * 16 + 2]}`
	)
	assert.ok(alpha[1 * 16 + 13]! < 15, `right half should be empty, got ${alpha[1 * 16 + 13]}`)
})

test('proceduralSvg (blob-creator v0.3.0): all 26 generators, seamless tileable mode, native heightmaps, and Sobel OpenGL normals', () => {
	const gens = listProceduralGenerators()
	assert.equal(gens.length, 26, `Expected 26 blob-creator v0.3.0 generators, got ${gens.length}`)

	const ids = new Set(gens.map((g) => g.id))
	for (const added of ['terrazzo', 'guilloche', 'weave', 'frame', 'woodcut']) {
		assert.ok(ids.has(added), `Expected v0.3.0 generator "${added}"`)
	}

	assert.equal(ATELIER_PROCEDURAL_PALETTES[0]?.id, 'atelier-copper')
	assert.equal(ATELIER_PROCEDURAL_PALETTES[0]?.colors[0], '#c4681e')

	let tileableCount = 0
	let heightCount = 0
	for (const gen of gens) {
		const spec = createDefaultProceduralSpec(gen.id, {
			seed: `test-${gen.id}`,
			tileable: Boolean(gen.supportsTileable)
		})
		const svgA = renderProceduralSvgMarkup(spec, 320, 320)
		const svgB = renderProceduralSvgMarkup(spec, 320, 320)
		assert.equal(svgA, svgB, `Generator ${gen.id} must be deterministic for identical seed`)
		assert.ok(svgA.includes('<svg'), `Generator ${gen.id} must emit <svg>`)
		assert.ok(!/<script/i.test(svgA), `Generator ${gen.id} must not emit <script>`)
		assert.ok(!/javascript:/i.test(svgA), `Generator ${gen.id} must not emit javascript:`)
		if (gen.supportsTileable) tileableCount++
		if (gen.supportsHeightMap) {
			heightCount++
			const hSvg = renderProceduralSvgMarkup(spec, 256, 256, undefined, { outputMode: 'height' })
			assert.ok(hSvg.includes('<svg'), `Heightmap for ${gen.id} must emit valid SVG`)
		}
	}
	assert.ok(tileableCount >= 12, `Expected >=12 tileable generators, got ${tileableCount}`)
	assert.ok(heightCount >= 7, `Expected >=7 heightmap generators, got ${heightCount}`)

	const flat = new Uint8ClampedArray(8 * 8 * 4)
	for (let i = 0; i < 64; i++) {
		flat[i * 4] = 128
		flat[i * 4 + 1] = 128
		flat[i * 4 + 2] = 128
		flat[i * 4 + 3] = 255
	}
	const flatNorm = heightMapRgbaToNormalRgba(flat, 8, 8, 3.0, true)
	assert.equal(flatNorm[(4 * 8 + 4) * 4], 128)
	assert.equal(flatNorm[(4 * 8 + 4) * 4 + 1], 128)
	assert.equal(flatNorm[(4 * 8 + 4) * 4 + 2], 255)

	const dome = new Uint8ClampedArray(16 * 16 * 4)
	for (let y = 0; y < 16; y++) {
		for (let x = 0; x < 16; x++) {
			const dist = Math.hypot(x - 7.5, y - 7.5)
			const hVal = Math.max(0, Math.min(255, Math.round(255 - dist * 28)))
			const o = (y * 16 + x) * 4
			dome[o] = hVal
			dome[o + 1] = hVal
			dome[o + 2] = hVal
			dome[o + 3] = 255
		}
	}
	const domeNorm = heightMapRgbaToNormalRgba(dome, 16, 16, 3.0, false)
	assert.ok(domeNorm[(7 * 16 + 4) * 4]! < 110, 'Left slope must tilt -X (R < 128)')
	assert.ok(domeNorm[(7 * 16 + 11) * 4]! > 145, 'Right slope must tilt +X (R > 128)')
	assert.ok(domeNorm[(4 * 16 + 7) * 4 + 1]! > 145, 'Top slope must tilt +Y OpenGL (G > 128)')
	assert.ok(domeNorm[(11 * 16 + 7) * 4 + 1]! < 110, 'Bottom slope must tilt -Y OpenGL (G < 128)')

	const baseSpec = createDefaultProceduralSpec('guilloche', {
		seed: 'watch-set',
		tileable: true
	})
	const set = generateProceduralCohesiveSet(baseSpec, 6, 'balanced', 320, 320)
	assert.equal(set.length, 6)
	const uniqueSeeds = new Set(set.map((item) => item.spec.seed))
	assert.equal(uniqueSeeds.size, 6)
	for (const item of set) {
		assert.ok(item.svgMarkup.includes('<svg'))
		assert.equal(item.spec.tileable, true)
	}
})

test('patternMaker & brushGeometry: 6 repeat lattices, jitter, 50% toroidal offset round-trip, and wrap dabs', () => {
	const modes = ['grid', 'brick-row', 'brick-col', 'mirror', 'hex', 'mandala'] as const
	for (const m of modes) {
		const placements = computePatternTilePlacements(512, 512, 96, 96, m, {
			spacingXPx: -12,
			spacingYPx: 8,
			offsetX: 0.25,
			offsetY: -0.15,
			tileRotationDeg: 15,
			jitterPos: 0.2,
			jitterRot: 0.2,
			seed: 'det-seed'
		})
		assert.ok(placements.length > 0, `Mode ${m} must emit tile placements`)
	}

	const jA = computePatternTilePlacements(400, 400, 80, 80, 'grid', {
		jitterPos: 0.4,
		jitterRot: 0.5,
		seed: 'same-seed'
	})
	const jB = computePatternTilePlacements(400, 400, 80, 80, 'grid', {
		jitterPos: 0.4,
		jitterRot: 0.5,
		seed: 'same-seed'
	})
	const jC = computePatternTilePlacements(400, 400, 80, 80, 'grid', {
		jitterPos: 0.4,
		jitterRot: 0.5,
		seed: 'other-seed'
	})
	assert.deepEqual(jA, jB)
	assert.notDeepEqual(jA, jC)

	const w = 16
	const h = 12
	const orig = new Uint8ClampedArray(w * h * 4)
	for (let i = 0; i < orig.length; i++) orig[i] = (i * 37) % 256
	const fwd = offsetRgbaBuffer(orig, w, h, Math.floor(w / 2), Math.floor(h / 2))
	const back = offsetRgbaBuffer(fwd, w, h, -Math.floor(w / 2), -Math.floor(h / 2))
	assert.deepEqual(Array.from(back), Array.from(orig))

	assert.equal(computeWrappedDabPoints(4, 4, 10, 100, 100, 'off').length, 1)
	const gridCorner = computeWrappedDabPoints(4, 4, 10, 100, 100, 'grid')
	assert.equal(gridCorner.length, 4, 'Corner dab in grid wrap should stamp 4 corners')
	const brickRowTop = computeWrappedDabPoints(20, 3, 10, 100, 100, 'brick-row')
	assert.ok(
		brickRowTop.some((p) => p.x === 70 && p.y === 103),
		'Half-brick top wrap should shift bottom clone by +W/2'
	)
	const brickColLeft = computeWrappedDabPoints(3, 20, 10, 100, 100, 'brick-col')
	assert.ok(
		brickColLeft.some((p) => p.x === 103 && p.y === 70),
		'Half-drop left wrap should shift right clone by +H/2'
	)
})

test('seamlessAi & vectorShapes: cross-seam mask byte-preserving quadrants and SVG patternFill', () => {
	const w = 64
	const h = 64
	const mask = buildCenterCrossSeamMaskBuffer(w, h, 0.16)
	assert.equal(mask[32 * w + 32], 255)
	assert.equal(mask[32 * w + 2], 255)
	assert.equal(mask[2 * w + 32], 255)
	assert.equal(mask[4 * w + 4], 0)
	assert.equal(mask[4 * w + 60], 0)
	assert.equal(mask[60 * w + 4], 0)
	assert.equal(mask[60 * w + 60], 0)

	const genPrompt = buildSeamlessTilePrompt('woven linen', { transparent: false })
	assert.ok(genPrompt.toLowerCase().includes('seamless'))
	const healPrompt = buildSeamHealPrompt('woven linen')
	assert.ok(healPrompt.toLowerCase().includes('cross'))

	const starter = buildStarterProceduralSwatches()[0]!
	const svg = buildVectorShapeSvg({
		kind: 'rounded-rect',
		width: 240,
		height: 180,
		fillColor: '#c4681e',
		strokeColor: '#201815',
		strokeWidth: 2,
		patternFill: {
			patternId: starter.id,
			tileDataUrl: starter.tileDataUrl,
			scale: 0.3,
			rotationDeg: 25
		}
	})
	assert.ok(svg.includes('<pattern id="il-shape-pat"'))
	assert.ok(svg.includes('patternTransform="rotate(25.0)"'))
	assert.ok(svg.includes('fill="url(#il-shape-pat)"'))
})

test('container & patternLibrary: .imagelab ZIP persists procedural/pattern/shapePatternFill and SSR library safety', async () => {
	const starters = buildStarterProceduralSwatches()
	assert.equal(starters.length, 8)
	assert.ok(starters.every((s) => s.tileDataUrl.startsWith('data:image/svg+xml')))
	assert.deepEqual(await loadCustomPatterns(), [])

	const procSpec = createDefaultProceduralSpec('bauhaus', { seed: 'zip-proc-01' })
	const procSvg = renderProceduralSvgMarkup(procSpec, 256, 256)
	const procUrl = proceduralSvgToDataUrl(procSvg)
	const patSpec = createDefaultPatternSpec({
		sourceType: 'procedural',
		patternId: starters[0]!.id,
		tileDataUrl: procUrl,
		tileWidth: 256,
		tileHeight: 256,
		repeatMode: 'hex',
		tileScale: 0.3,
		rotationDeg: 18
	})

	const doc = createBlankDocument('Pattern Container', '1:1', '1K', '#f9f6f1')
	doc.layers = [
		{
			id: 'l-proc',
			name: 'Procedural Bauhaus',
			kind: 'svg',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 100,
			y: 100,
			width: 256,
			height: 256,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.5,
			srcDataUrl: procUrl,
			svgMarkup: procSvg,
			proceduralSpec: procSpec,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: 'l-pat',
			name: 'Live Hex Pattern',
			kind: 'svg',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: 1024,
			height: 1024,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.2,
			patternSpec: patSpec,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: 'l-shape-pat',
			name: 'Pattern Filled Shape',
			kind: 'svg',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 50,
			y: 50,
			width: 200,
			height: 200,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.6,
			srcDataUrl: procUrl,
			shapeSpec: {
				kind: 'ellipse',
				width: 200,
				height: 200,
				fillColor: '#c4681e',
				strokeColor: '#201815',
				strokeWidth: 2,
				patternFill: {
					tileDataUrl: procUrl,
					scale: 0.25,
					rotationDeg: 10
				}
			},
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		}
	]

	assert.ok(inferActiveLayerModules(doc.layers[0]!).includes('procedural'))
	assert.ok(inferActiveLayerModules(doc.layers[1]!).includes('pattern'))
	assert.equal(
		resolveHistoryOpFeature({ label: 'Edit Procedural Vector', kind: 'layer' }).moduleId,
		'procedural'
	)
	assert.equal(
		resolveHistoryOpFeature({ label: 'Edit Pattern', kind: 'layer' }).moduleId,
		'pattern'
	)
	assert.deepEqual(stripSourceKindModules(['procedural', 'pattern', 'tone'], 'svg'), ['tone'])

	const zipBytes = await saveProjectContainer(doc)
	const entries = unzipSync(zipBytes)
	const svgAssets = Object.keys(entries).filter(
		(k) => k.startsWith('assets/sha256-') && k.endsWith('.svg')
	)
	assert.equal(svgAssets.length, 1, 'Shared procedural SVG tile must deduplicate to 1 .svg asset')

	const loaded = await loadProjectContainer(zipBytes)
	assert.equal(loaded.layers[0]?.proceduralSpec?.generatorId, 'bauhaus')
	assert.equal(loaded.layers[1]?.patternSpec?.repeatMode, 'hex')
	assert.equal(loaded.layers[1]?.patternSpec?.rotationDeg, 18)
	assert.ok(loaded.layers[1]?.patternSpec?.tileDataUrl?.startsWith('data:image/svg+xml'))
	assert.ok(loaded.layers[2]?.shapeSpec?.patternFill?.tileDataUrl?.startsWith('data:image/svg+xml'))

	const schemaText = fs.readFileSync('docs/format/imagelab-v1.schema.json', 'utf8')
	for (const key of [
		'proceduralSpec',
		'patternSpec',
		'patternTileRef',
		'shapeSpec',
		'shapePatternTileRef'
	]) {
		assert.ok(schemaText.includes(`"${key}"`), `Schema must declare ${key}`)
	}

	assert.ok(
		matchCommands('procedural', PALETTE_COMMANDS, []).some((c) => c.id === 'open-procedural')
	)
	assert.ok(matchCommands('wrap', PALETTE_COMMANDS, []).some((c) => c.id === 'toggle-wrap-grid'))
	const shapeFlyout = buildToolFlyoutOptions('shape', {
		activeTool: 'shape',
		marqueeKind: 'rect',
		lassoKind: 'lasso',
		smartSelectKind: 'smart-object',
		cropAspect: 'free',
		brushPreset: 'round',
		brushTargetMode: 'auto',
		eraserMode: 'pixel',
		penMode: 'pen',
		shapeKind: 'rect',
		hasMask: false,
		hasSelectedLayer: false,
		eyedropperHex: null,
		selectTool: () => {},
		setMarqueeKind: () => {},
		setLassoKind: () => {},
		setSmartSelectKind: () => {},
		setCropAspect: () => {},
		trimCropToVisible: () => {},
		setBrushPreset: () => {},
		setBrushTargetMode: () => {},
		setEraserMode: () => {},
		setPenMode: () => {},
		setShapeKind: () => {},
		openProceduralDialog: () => {},
		openPatternDialog: () => {},
		invertSelectedMask: () => {},
		centerSelected: () => {},
		fitSelected: () => {},
		openCropDialog: () => {},
		fitCanvas: () => {},
		zoomStep: () => {},
		addHeadingText: () => {},
		setSelectedLightKind: () => {},
		addLight: () => {},
		applyEyedropperTo: () => {}
	})
	assert.ok(shapeFlyout.some((o) => o.id === 'shape-procedural-studio'))
	assert.ok(shapeFlyout.some((o) => o.id === 'shape-pattern-studio'))
})
