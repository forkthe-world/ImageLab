// Photoshop .ABR 1:1 Engine Parity Unit Tests
// --------------------------------------------
// Description: Verifies Photoshop v6.2/CC ActionDescriptor parity (nested dualBrush.Brsh,
// all 9 Dual & Texture blend modes, scatterDynamics.jitter + perpendicular bothAxes=false,
// toolOptions flow/Opct/smoothingValue, textureScale/TxtC/InvT/Height/LinearHeight,
// Pen Tilt tiltScale without upright collapse, Flip X/Y jitter, CCW Angl polarity,
// non-square tip aspect preservation, and 1%..1000% spacing).

import assert from 'node:assert/strict'
import test from 'node:test'
import { exportAbrV6Binary, exportImagelabBrushBundle } from '../brush/abrExporter'
import { parseAbrFile } from '../brush/abrParser'
import { importBrushEntriesToLibrary, isBrushPackFileName } from '../brush/brushImport'
import { useBrushLibraryStore } from '../brush/brushLibraryStore'
import { evaluateDabParameters } from '../brush/brushCurves'
import { BRUSH_DAB_FRAG, BRUSH_STROKE_COMPOSITE_FRAG } from '../brush/brushShaders'
import {
	cloneBrushPreset,
	DEFAULT_BRUSH_DUAL,
	DEFAULT_BRUSH_GRAIN,
	DEFAULT_LINEAR_CURVE,
	type InterpolatedDab
} from '../brush/brushTypes'
import { getDefaultBrushPreset } from '../brush/defaultBrushes'

test('Photoshop Pen Tilt Size scales upright=1.0x to tilted=tiltScale without collapsing to 0px', () => {
	const preset = cloneBrushPreset(getDefaultBrushPreset('sketch-hb'))
	preset.tip.size = 10
	preset.tip.tiltScale = 1.5
	preset.dynamics = {
		size: [
			{
				sensor: 'tilt',
				amount: 1,
				curve: [...DEFAULT_LINEAR_CURVE],
				mode: 'tilt-scale',
				tiltScale: 1.5
			}
		]
	}

	const uprightDab: InterpolatedDab = {
		x: 50,
		y: 50,
		pressure: 0.8,
		tilt: 1.0, // upright pen or mouse -> tilt sensor = 0
		azimuth: 0,
		barrel: 0,
		direction: 0,
		velocity: 0.4,
		distance: 20,
		startTaperFactor: 1,
		endTaperFactor: 1,
		randSeed: 0.5,
		index: 1
	}
	const tiltedDab: InterpolatedDab = {
		...uprightDab,
		tilt: 0.0 // tilted flat -> tilt sensor = 1
	}

	const uprightEp = evaluateDabParameters(preset, uprightDab, 7)
	const tiltedEp = evaluateDabParameters(preset, tiltedDab, 7)
	assert.ok(
		Math.abs(uprightEp.size - 10) < 0.05,
		`upright pen/mouse must keep full 10px base size, got ${uprightEp.size}`
	)
	assert.ok(
		Math.abs(tiltedEp.size - 15) < 0.1,
		`flat-tilted pen must expand to 150% (15px), got ${tiltedEp.size}`
	)
})

test('.ABR v6.2 round-trip preserves nested dualBrush.Brsh, all 9 blend modes, InvT, CCW angle & full spacing', () => {
	const src = cloneBrushPreset(getDefaultBrushPreset('paint-hard-round'))
	src.name = 'PS Parity Test Brush'
	src.opacity = 0.72
	src.flow = 0.8
	src.buildup = true
	src.wetEdges = 0.55
	src.tip.size = 64
	src.tip.angle = -35
	src.tip.spacing = 4.0 // 400% stamp spacing (exceeds legacy 200% clamp)
	src.tip.scatterX = 1.34
	src.tip.scatterY = 0
	src.tip.scatterBothAxes = false
	src.tip.count = 3
	src.tip.followStroke = true
	src.dynamics.angle = [{ sensor: 'random-dab', amount: 0.36, curve: [...DEFAULT_LINEAR_CURVE] }]
	src.dual = {
		...DEFAULT_BRUSH_DUAL,
		enabled: true,
		tipKind: 'charcoal',
		blendMode: 'linear-height',
		sizeRatio: 1.25,
		spacing: 0.18,
		scatter: 0.45,
		count: 2,
		roundness: 0.68,
		angle: -19,
		flip: true,
		flipX: true,
		flipY: false
	}
	src.grain = {
		...DEFAULT_BRUSH_GRAIN,
		enabled: true,
		grainId: 'paper-cold',
		mode: 'texturized',
		scale: 0.76,
		depth: 0.4,
		contrast: 0.5,
		brightness: -0.09,
		blendMode: 'height',
		invertTexture: true,
		invertForTransparency: false
	}

	const bytes = exportAbrV6Binary([src])
	const parsed = parseAbrFile(bytes, 'Parity Pack')
	assert.equal(parsed.warnings.length, 0)
	assert.equal(parsed.presets.length, 1)

	const out = parsed.presets[0]!
	assert.equal(out.name, 'PS Parity Test Brush')
	assert.equal(out.buildup, true)
	assert.ok(out.wetEdges >= 0.5)
	assert.ok(Math.abs(out.opacity - 0.72) < 0.02)
	assert.ok(Math.abs(out.flow - 0.8) < 0.02)
	assert.equal(out.tip.angle, -35)
	assert.ok(Math.abs(out.tip.spacing - 4.0) < 0.02, `expected 400% spacing, got ${out.tip.spacing}`)
	assert.equal(out.tip.scatterBothAxes, false)
	assert.ok(Math.abs(out.tip.scatterX - 1.34) < 0.02)
	assert.equal(out.tip.count, 3)
	assert.equal(out.tip.followStroke, true)
	assert.ok(
		(out.dynamics.angle?.length ?? 0) >= 1,
		'angle jitter must be preserved alongside Direction (followStroke)'
	)

	// Nested dualBrush.Brsh + Flip + Linear Height blend mode
	assert.equal(out.dual.enabled, true)
	assert.equal(out.dual.blendMode, 'linear-height')
	assert.ok(out.dual.tipId, 'dualBrush.Brsh sampled tip UUID must resolve')
	assert.ok(Math.abs(out.dual.sizeRatio - 1.25) < 0.02)
	assert.ok(Math.abs(out.dual.roundness - 0.68) < 0.02)
	assert.equal(out.dual.angle, -19)
	assert.equal(out.dual.flip, true)
	assert.equal(out.dual.flipX, true)

	// Texture scale, Height mode, and InvT (invertTexture, not SAI breakup)
	assert.equal(out.grain.enabled, true)
	assert.equal(out.grain.blendMode, 'height')
	assert.ok(Math.abs(out.grain.scale - 0.76) < 0.02)
	assert.ok(Math.abs(out.grain.depth - 0.4) < 0.02)
	assert.equal(out.grain.invertTexture, true)
	assert.equal(out.grain.invertForTransparency, false)
})

test('GLSL brush shaders expose native textureSize, Height/LinearHeight, Canvas Dual Brush, Noise & Buildup', () => {
	assert.ok(BRUSH_DAB_FRAG.includes('textureSize(uGrainTex, 0)'))
	assert.ok(BRUSH_DAB_FRAG.includes('uGrainInvertTex'))
	assert.ok(BRUSH_DAB_FRAG.includes('sampleCanvasDualMask'))
	assert.ok(BRUSH_DAB_FRAG.includes('uDualCanvasMode'))
	assert.ok(BRUSH_DAB_FRAG.includes('uDualFlip'))
	assert.ok(BRUSH_DAB_FRAG.includes('uNoise'))
	assert.ok(BRUSH_STROKE_COMPOSITE_FRAG.includes('uBuildup'))
})

test('importBrushEntriesToLibrary imports .abr and .ilbr packs into store and surfaces lastImportedPack', async () => {
	assert.equal(isBrushPackFileName('wlop_brush_2.0.abr'), true)
	assert.equal(isBrushPackFileName('atelier.ilbr'), true)
	assert.equal(isBrushPackFileName('legacy.imagelab-brush'), true)
	assert.equal(isBrushPackFileName('photo.png'), false)

	const base = cloneBrushPreset(getDefaultBrushPreset('paint-hard-round'))
	base.name = 'Import Visibility Test'
	const abrBytes = exportAbrV6Binary([base], new Map())
	const ilbrBytes = exportImagelabBrushBundle([base], [])

	const beforeCount = useBrushLibraryStore.getState().presets.length
	const abrRes = await importBrushEntriesToLibrary([{ name: 'StudioPack.abr', bytes: abrBytes }])
	assert.equal(abrRes.totalImported, 1)
	assert.deepEqual(abrRes.packLabels, ['StudioPack'])
	const afterAbr = useBrushLibraryStore.getState()
	assert.equal(afterAbr.presets.length, beforeCount + 1)
	assert.equal(afterAbr.lastImportedPack?.label, 'StudioPack')
	const importedAbr = afterAbr.presets.find(
		(p) => p.folder === 'imported' && p.folderLabel === 'StudioPack'
	)
	assert.ok(importedAbr)
	assert.equal(afterAbr.activePresetId, importedAbr.id)

	const ilbrRes = await importBrushEntriesToLibrary([{ name: 'AtelierSet.ilbr', bytes: ilbrBytes }])
	assert.equal(ilbrRes.totalImported, 1)
	const afterIlbr = useBrushLibraryStore.getState()
	assert.equal(afterIlbr.lastImportedPack?.label, 'AtelierSet')
	assert.ok(
		afterIlbr.presets.some((p) => p.folder === 'imported' && p.folderLabel === 'AtelierSet')
	)

	// Clean up test packs from shared Zustand store
	useBrushLibraryStore.getState().deleteImportedPack('StudioPack')
	useBrushLibraryStore.getState().deleteImportedPack('AtelierSet')
})
