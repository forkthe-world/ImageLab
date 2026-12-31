// 120 FPS Watercolor Physics, Wacom Sensitivity & Paper Substrate Unit Tests
// --------------------------------------------------------------------------
// Description: Verifies expressive Wacom calibration & 1-stroke auto-fitter,
// Windows Ink zero-pressure contact guard, dwell sensor & watercolor dynamics,
// 3-MRT + Tier-2 Live Wet-Paper GLSL ES 3.00 shader contracts, 4 paper substrate
// heightfields, curated 6-brush Watercolor/Graphite suite, and .ilb v1.11 round-trip.

import assert from 'node:assert/strict'
import test from 'node:test'
import {
	applyGlobalStylusPressure,
	evaluateBrushCurve,
	evaluateDabParameters,
	fitStylusCalibrationFromSamples
} from '../brush/brushCurves'
import {
	BRUSH_DAB_FRAG,
	BRUSH_STROKE_COMPOSITE_FRAG,
	WET_SIM_COMPOSITE_FRAG,
	WET_SIM_INJECT_FRAG,
	WET_SIM_MASK_RESTORE_FRAG,
	WET_SIM_MIST_FRAG,
	WET_SIM_STEP_FRAG
} from '../brush/brushShaders'
import { generateGrainBuffer, generateProceduralTipBuffer } from '../brush/brushTextures'
import {
	cloneBrushPreset,
	DEFAULT_BRUSH_WATERCOLOR,
	DEFAULT_GLOBAL_CALIBRATION,
	PAPER_SUBSTRATE_LIST,
	STYLUS_CALIBRATION_VERSION,
	STYLUS_FEEL_PRESETS,
	type InterpolatedDab
} from '../brush/brushTypes'
import { DEFAULT_BRUSH_PRESETS, getDefaultBrushPreset } from '../brush/defaultBrushes'
import { pointerEventToRawSample, StrokeInputStream } from '../brush/strokeInput'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { createBlankDocument } from '../demoProjects'

test('Wacom Painterly Balanced calibration delivers whisper light touches & effortless rich ceiling', () => {
	assert.equal(DEFAULT_GLOBAL_CALIBRATION.calibrationVersion, STYLUS_CALIBRATION_VERSION)
	assert.equal(DEFAULT_GLOBAL_CALIBRATION.feelPreset, 'painterly')
	assert.ok(
		DEFAULT_GLOBAL_CALIBRATION.deadZone <= 0.005,
		'deadZone must let whisper strokes register'
	)

	const whisper = applyGlobalStylusPressure(0.03, 'pen', DEFAULT_GLOBAL_CALIBRATION)
	const mid = applyGlobalStylusPressure(0.3, 'pen', DEFAULT_GLOBAL_CALIBRATION)
	const comfortableFirm = applyGlobalStylusPressure(0.6, 'pen', DEFAULT_GLOBAL_CALIBRATION)
	const full = applyGlobalStylusPressure(1.0, 'pen', DEFAULT_GLOBAL_CALIBRATION)

	assert.ok(whisper > 0.01 && whisper < 0.14, `whisper stroke should be delicate, got ${whisper}`)
	assert.ok(mid > 0.42 && mid < 0.65, `mid pressure should feel fluid, got ${mid}`)
	assert.ok(
		comfortableFirm >= 0.82,
		`comfortable 60% Wacom force should reach >=82% output, got ${comfortableFirm}`
	)
	assert.equal(full, 1)

	// Pressure gain amplifies sensitivity cleanly
	const boosted = applyGlobalStylusPressure(0.4, 'pen', {
		...DEFAULT_GLOBAL_CALIBRATION,
		pressureGain: 1.35
	})
	assert.ok(boosted > applyGlobalStylusPressure(0.4, 'pen', DEFAULT_GLOBAL_CALIBRATION))

	// All 4 named feel presets produce valid monotone curves
	for (const [id, preset] of Object.entries(STYLUS_FEEL_PRESETS)) {
		let prev = -1
		for (let i = 0; i <= 25; i++) {
			const y = evaluateBrushCurve(preset.curve, i / 25)
			assert.ok(y >= prev - 1e-6, `preset ${id} dipped at step ${i}`)
			prev = y
		}
	}
})

test('Windows Ink zero-pressure contact guard & 1-stroke Wacom Auto-Calibrator', () => {
	// Windows Ink sometimes emits pressure=0 on pen contact while buttons=1
	const sample = pointerEventToRawSample(
		100,
		120,
		{ pointerType: 'pen', pressure: 0, buttons: 1, tiltX: 12, tiltY: -8, timeStamp: 10 },
		DEFAULT_GLOBAL_CALIBRATION
	)
	assert.ok(
		sample.pressure > 0.01,
		`expected guarded pen contact pressure > 0.01, got ${sample.pressure}`
	)

	// Hover (buttons=0, pressure=0) stays strictly 0 when not in an active stroke
	const hover = pointerEventToRawSample(
		100,
		120,
		{ pointerType: 'pen', pressure: 0, buttons: 0, timeStamp: 12 },
		DEFAULT_GLOBAL_CALIBRATION
	)
	assert.equal(hover.pressure, 0)

	// Coalesced Windows Ink pointermove with buttons=0 & pressure=0 during active stroke is guarded
	const coalescedDrop = pointerEventToRawSample(
		110,
		122,
		{ pointerType: 'pen', pressure: 0, buttons: 0, timeStamp: 14 },
		DEFAULT_GLOBAL_CALIBRATION,
		true
	)
	assert.ok(
		coalescedDrop.pressure > 0.01,
		'active coalesced pen move must not drop to zero pressure'
	)

	// Mid-stroke pen pressure=0 packet holds previous non-zero pressure instead of grey dropout
	const guardStream = new StrokeInputStream({
		mode: 'off',
		strength: 0,
		lazyRadius: 0,
		taperStartLength: 0,
		taperEndLength: 0,
		taperMinSize: 0.2,
		taperOpacity: 0
	})
	guardStream.begin(
		{
			x: 0,
			y: 0,
			pressure: 0.72,
			tiltX: 0,
			tiltY: 0,
			tilt: 1,
			azimuth: 0,
			barrel: 0,
			t: 0,
			pointerType: 'pen'
		},
		20,
		0.1
	)
	const guardedDabs = guardStream.push(
		{
			x: 30,
			y: 0,
			pressure: 0,
			tiltX: 0,
			tiltY: 0,
			tilt: 1,
			azimuth: 0,
			barrel: 0,
			t: 16,
			pointerType: 'pen'
		},
		20,
		0.1
	)
	assert.ok(guardedDabs.length > 0 && guardedDabs.every((d) => d.pressure >= 0.7))

	// Simulate a typical light-handed Wacom sweep peaking around 0.62 hardware force
	const sweep = Array.from({ length: 40 }, (_, i) => 0.018 + (i / 39) * 0.6)
	const fitted = fitStylusCalibrationFromSamples(sweep)
	assert.equal(fitted.feelPreset, 'custom')
	assert.ok(fitted.deadZone >= 0.002 && fitted.deadZone <= 0.05)

	// Monotone & maps comfortable 0.60 press near full output
	let prev = -1
	for (let i = 0; i <= 30; i++) {
		const y = evaluateBrushCurve(fitted.curve, i / 30)
		assert.ok(y >= prev - 1e-6, 'auto-calibrated curve must be strictly monotone')
		prev = y
	}
	const mappedMax = applyGlobalStylusPressure(0.6, 'pen', {
		...DEFAULT_GLOBAL_CALIBRATION,
		...fitted
	})
	assert.ok(mappedMax >= 0.9, `expected 0.60 hardware max to map >=0.90, got ${mappedMax}`)
})

test('Watercolor presets, dwell sensor, and dynamic per-dab opacity/water/edgePool math', () => {
	const wcWash = getDefaultBrushPreset('blend-watercolor')
	assert.equal(wcWash.name, 'Watercolor Pooling Wash')
	assert.ok(wcWash.watercolor?.enabled)
	assert.equal(wcWash.watercolor?.depositionMode, 'optical-glaze')
	assert.ok((wcWash.watercolor?.asymmetricPush ?? 0) >= 0.6)
	assert.ok((wcWash.watercolor?.terminalBead ?? 0) >= 0.7)

	for (const id of [
		'blend-watercolor',
		'wc-soft-blush',
		'wc-fluffy-cloud',
		'wc-granulating',
		'wc-water-brush',
		'wc-water-bloomer',
		'wc-detail-liner'
	]) {
		const p = DEFAULT_BRUSH_PRESETS.find((b) => b.id === id)
		assert.ok(p, `missing curated watercolor preset ${id}`)
		assert.ok(p.watercolor?.enabled, `${id} must enable watercolor physics`)
		const cloned = cloneBrushPreset(p)
		assert.deepEqual(cloned.watercolor, p.watercolor)
	}
	const waterBrush = getDefaultBrushPreset('wc-water-brush')
	assert.equal(waterBrush.name, 'Water Brush')
	assert.equal(waterBrush.watercolor?.depositionMode, 'water-wet')
	assert.ok((waterBrush.watercolor?.waterAmount ?? 0) >= 0.9)
	assert.ok(
		(waterBrush.watercolor?.dryingSpeed ?? 1) <= 0.1,
		'Water Brush must stay damp long enough to switch brushes'
	)
	assert.equal(getDefaultBrushPreset('wc-water-bloomer').watercolor?.depositionMode, 'water-push')

	const lightFastDab: InterpolatedDab = {
		x: 50,
		y: 50,
		pressure: 0.08,
		tilt: 0.95,
		azimuth: 0,
		barrel: 0,
		direction: 0,
		velocity: 1.6,
		dwell: 0.05,
		distance: 40,
		startTaperFactor: 1,
		endTaperFactor: 1,
		randSeed: 0.5,
		index: 4
	}
	const firmSlowDab: InterpolatedDab = {
		...lightFastDab,
		pressure: 0.85,
		velocity: 0.05,
		dwell: 0.95
	}

	const lightEp = evaluateDabParameters(wcWash, lightFastDab, 42)
	const firmEp = evaluateDabParameters(wcWash, firmSlowDab, 42)
	assert.ok(
		firmEp.opacity > lightEp.opacity * 2.2,
		'pressure must strongly modulate per-dab opacity'
	)
	assert.ok(firmEp.size > lightEp.size * 1.4, 'pressure must smoothly scale watercolor size')
	assert.ok(firmEp.water > lightEp.water, 'pressure + dwell must increase water load')
	assert.ok(firmEp.edgePool > lightEp.edgePool, 'dwell must boost terminal edge pooling')

	// StrokeInputStream records elevated dwell at stroke termination for terminal bead pooling
	const stream = new StrokeInputStream(wcWash.stabilization, 123)
	stream.begin(
		{
			x: 0,
			y: 0,
			pressure: 0.5,
			tiltX: 0,
			tiltY: 0,
			tilt: 1,
			azimuth: 0,
			barrel: 0,
			t: 0,
			pointerType: 'pen'
		},
		60,
		0.08
	)
	stream.push(
		{
			x: 40,
			y: 0,
			pressure: 0.5,
			tiltX: 0,
			tiltY: 0,
			tilt: 1,
			azimuth: 0,
			barrel: 0,
			t: 40,
			pointerType: 'pen'
		},
		60,
		0.08
	)
	const tail = stream.finish(60, 0.08)
	assert.ok(tail.length >= 1, 'stroke finish emits terminal dab')
	assert.ok(
		(tail[tail.length - 1]!.dwell ?? 0) >= 0.8,
		'terminal dab carries high dwell for bead pooling'
	)
})

test('Paper substrates, sable tip, 3-MRT watercolor shaders, and .ilb v1.11 round-trip', async () => {
	for (const sub of PAPER_SUBSTRATE_LIST) {
		if (sub.id === 'off') continue
		const buf = generateGrainBuffer(sub.grainId, 64)
		assert.equal(buf.data.length, 64 * 64 * 4)
		let mn = 255
		let mx = 0
		for (let i = 0; i < buf.data.length; i += 4) {
			mn = Math.min(mn, buf.data[i]!)
			mx = Math.max(mx, buf.data[i]!)
		}
		assert.ok(mx - mn > 45, `paper grain ${sub.grainId} must have tactile height contrast`)
	}

	const sable = generateProceduralTipBuffer('watercolor-sable', 64, 0.65)
	let opaquePx = 0
	for (let i = 3; i < sable.data.length; i += 4) {
		if (sable.data[i]! > 32) opaquePx++
	}
	assert.ok(
		opaquePx > 400 && opaquePx < 3600,
		`sable tip alpha footprint should be tapered, got ${opaquePx}`
	)

	const cloudTip = generateProceduralTipBuffer('watercolor-cloud', 64, 0.08)
	let cloudPx = 0
	for (let i = 3; i < cloudTip.data.length; i += 4) {
		if (cloudTip.data[i]! > 20) cloudPx++
	}
	assert.ok(
		cloudPx > 600 && cloudPx < 3900,
		`cloud tip should have fluffy multi-lobe footprint, got ${cloudPx}`
	)

	// Verify GLSL ES 3.00 3-MRT & Tier-2 Wet-Paper shader contracts
	assert.ok(BRUSH_DAB_FRAG.includes('layout(location = 0) out vec4 outColor'))
	assert.ok(BRUSH_DAB_FRAG.includes('layout(location = 1) out vec4 outPhys'))
	assert.ok(BRUSH_DAB_FRAG.includes('layout(location = 2) out vec4 outFlow'))
	assert.ok(BRUSH_DAB_FRAG.includes('uOpacityEnv'))
	assert.ok(BRUSH_DAB_FRAG.includes('uPushDir'))

	assert.ok(BRUSH_STROKE_COMPOSITE_FRAG.includes('uStrokePhysTex'))
	assert.ok(BRUSH_STROKE_COMPOSITE_FRAG.includes('uStrokeFlowTex'))
	assert.ok(BRUSH_STROKE_COMPOSITE_FRAG.includes('uWcAsymmetricPush'))
	assert.ok(BRUSH_STROKE_COMPOSITE_FRAG.includes('uWcOppositeLighten'))
	assert.ok(BRUSH_STROKE_COMPOSITE_FRAG.includes('uWcTerminalBead'))
	assert.ok(BRUSH_STROKE_COMPOSITE_FRAG.includes('uWcGranulation'))
	assert.ok(BRUSH_STROKE_COMPOSITE_FRAG.includes('uWcGlazeTransparency'))

	assert.ok(WET_SIM_INJECT_FRAG.includes('layout(location = 1) out vec4 outWater'))
	assert.ok(WET_SIM_INJECT_FRAG.includes('uWetRegionOnly'))
	assert.ok(WET_SIM_INJECT_FRAG.includes('uRedissolveStrength'))
	assert.ok(WET_SIM_MASK_RESTORE_FRAG.includes('uRestoreMode'))
	assert.ok(WET_SIM_MIST_FRAG.includes('uMistAmount'))
	assert.ok(WET_SIM_STEP_FRAG.includes('uBackrunBloom'))
	assert.ok(WET_SIM_STEP_FRAG.includes('wetMaskC'))
	assert.ok(WET_SIM_STEP_FRAG.includes('pigGrad'))
	assert.ok(WET_SIM_COMPOSITE_FRAG.includes('uWetPigmentTex'))
	assert.ok(WET_SIM_COMPOSITE_FRAG.includes('uPreviewWaterTex'))
	assert.ok(WET_SIM_COMPOSITE_FRAG.includes('uShowWaterSheen'))

	// .ilb v1.11 round-trip preserves shared DocumentPaperSubstrate cleanly
	const doc = createBlankDocument('Watercolor Study', '3:4', '1K', '#fbf8f3')
	doc.paperSubstrate = { id: 'rough', scale: 1.25, tooth: 0.85, absorbency: 0.68 }
	const bytes = await saveProjectContainer(doc)
	const loaded = await loadProjectContainer(bytes)
	assert.deepEqual(loaded.paperSubstrate, doc.paperSubstrate)
	assert.equal(loaded.schemaRevision, '1.12')
	assert.equal(DEFAULT_BRUSH_WATERCOLOR.useDocumentPaper, true)
})
