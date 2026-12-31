import assert from 'node:assert/strict'
import test from 'node:test'
import { exportAbrV6Binary, exportImagelabBrushBundle } from '../brush/abrExporter'
import {
	BinaryReader,
	decodePackBits,
	encodePackBits,
	parseAbrFile,
	parseImagelabBrushBundle
} from '../brush/abrParser'
import {
	applyGlobalStylusPressure,
	evaluateBrushCurve,
	evaluateDabParameters
} from '../brush/brushCurves'
import {
	cloneBrushPreset,
	DEFAULT_BRUSH_COLOR_DYNAMICS,
	DEFAULT_BRUSH_WET,
	DEFAULT_GLOBAL_CALIBRATION,
	type BrushBitmapAsset,
	type InterpolatedDab,
	type RawPointerSample,
	type VectorBrushNode
} from '../brush/brushTypes'
import { DEFAULT_BRUSH_PRESETS, getDefaultBrushPreset } from '../brush/defaultBrushes'
import { shiftRgbHsl, stepWetBristleMix, type WetBristleState } from '../brush/gpuBrushEngine'
import { blendNormalsRnm, computeImpastoNormalBuffer } from '../brush/impastoMath'
import { applyEndTaperToDabs, StrokeInputStream } from '../brush/strokeInput'
import {
	buildDabsFromVectorStroke,
	createVectorBrushStroke,
	eraseVectorStrokeToIntersection,
	hitTestVectorBrushStroke,
	pinchVectorStrokeWidth,
	simplifyVectorBrushNodes,
	swapVectorStrokeStyle
} from '../brush/vectorStrokeEngine'

test('default brush library ships 27 curated presets across 5 folders', () => {
	assert.equal(DEFAULT_BRUSH_PRESETS.length, 27)
	const ids = new Set(DEFAULT_BRUSH_PRESETS.map((p) => p.id))
	assert.equal(ids.size, 27)
	const folders = new Set(DEFAULT_BRUSH_PRESETS.map((p) => p.folder))
	assert.equal(folders.size, 5)
	const hotkeys = DEFAULT_BRUSH_PRESETS.map((p) => p.hotkey).filter(Boolean)
	assert.ok(hotkeys.length >= 6)
})

test('Fritsch-Carlson curve evaluator stays monotone without overshoot', () => {
	const pts = [
		{ x: 0, y: 0 },
		{ x: 0.25, y: 0.05 },
		{ x: 0.5, y: 0.8 },
		{ x: 1, y: 1 }
	]
	let prev = -1
	for (let i = 0; i <= 50; i++) {
		const x = i / 50
		const y = evaluateBrushCurve(pts, x)
		assert.ok(y >= 0 && y <= 1, `y out of range: ${y}`)
		assert.ok(y >= prev - 1e-6, `curve dipped at x=${x}: ${prev} -> ${y}`)
		prev = y
	}
	assert.equal(evaluateBrushCurve(pts, 0), 0)
	assert.equal(evaluateBrushCurve(pts, 1), 1)
})

test('global stylus pressure applies dead-zone, pen-only curve, and mouse passthrough', () => {
	const cal = {
		...DEFAULT_GLOBAL_CALIBRATION,
		deadZone: 0.1,
		curve: [
			{ x: 0, y: 0 },
			{ x: 0.5, y: 0.72 },
			{ x: 1, y: 1 }
		]
	}
	assert.equal(applyGlobalStylusPressure(0.05, 'pen', cal), 0)
	assert.equal(applyGlobalStylusPressure(1, 'pen', cal), 1)
	assert.equal(applyGlobalStylusPressure(0.5, 'mouse', cal), 1)
	const mid = applyGlobalStylusPressure(0.55, 'pen', cal)
	assert.ok(mid > 0.65 && mid < 0.8, `expected boosted mid pressure, got ${mid}`)
})

test('StrokeInputStream supports weighted, lazy-mouse tether, and velocity-adaptive stabilization', () => {
	const sampleAt = (x: number, y: number, t: number): RawPointerSample => ({
		x,
		y,
		pressure: 0.8,
		tiltX: 10,
		tiltY: -5,
		tilt: 0.85,
		azimuth: 0.3,
		barrel: 0,
		t,
		pointerType: 'pen'
	})

	// 1. Lazy Mouse tether holds position inside dead-zone radius, pulls outside
	const lazy = new StrokeInputStream({
		mode: 'lazy-mouse',
		strength: 0.6,
		lazyRadius: 30,
		taperStartLength: 20,
		taperEndLength: 20,
		taperMinSize: 0.15,
		taperOpacity: 0
	})
	lazy.begin(sampleAt(0, 0, 0), 20, 0.2)
	const insideDabs = lazy.push(sampleAt(10, 0, 16), 20, 0.2)
	assert.equal(insideDabs.length, 0)
	assert.ok(lazy.activeTether !== null, 'expected active lazy mouse tether')
	const outsideDabs = lazy.push(sampleAt(100, 0, 32), 20, 0.2)
	assert.ok(outsideDabs.length > 0, 'expected dabs once outside lazy tether radius')
	const tailDabs = lazy.finish(20, 0.2)
	assert.ok(Array.isArray(tailDabs))

	// 2. Weighted moving average smooths sharp Y jitter
	const weighted = new StrokeInputStream({
		mode: 'weighted',
		strength: 0.85,
		lazyRadius: 0,
		taperStartLength: 0,
		taperEndLength: 0,
		taperMinSize: 0,
		taperOpacity: 0
	})
	weighted.begin(sampleAt(0, 0, 0), 16, 0.25)
	const ys: number[] = []
	for (let i = 1; i <= 12; i++) {
		const emitted = weighted.push(sampleAt(i * 12, i % 2 === 0 ? 10 : -10, i * 16), 16, 0.25)
		for (const d of emitted) ys.push(d.y)
	}
	const maxAbsY = Math.max(...ys.map((y) => Math.abs(y)))
	assert.ok(maxAbsY < 9.5, `expected smoothing to dampen jitter, maxAbsY=${maxAbsY}`)

	// 3. Velocity-adaptive stream emits cleanly & applyEndTaperToDabs tapers tail
	const adaptive = new StrokeInputStream({
		mode: 'velocity-adaptive',
		strength: 0.5,
		lazyRadius: 0,
		taperStartLength: 15,
		taperEndLength: 40,
		taperMinSize: 0.2,
		taperOpacity: 0
	})
	const all: InterpolatedDab[] = []
	all.push(...adaptive.begin(sampleAt(0, 0, 0), 20, 0.2))
	all.push(...adaptive.push(sampleAt(40, 0, 20), 20, 0.2))
	all.push(...adaptive.push(sampleAt(90, 0, 40), 20, 0.2))
	applyEndTaperToDabs(all, 40, 0.2)
	assert.ok(all.length >= 2)
	assert.ok(all[all.length - 1]!.endTaperFactor <= all[0]!.endTaperFactor)
})

test('evaluateDabParameters applies pressure, tilt, random-dab, and color dynamics', () => {
	const preset = cloneBrushPreset(getDefaultBrushPreset('paint-hard-round'))
	preset.colorDynamics = {
		...DEFAULT_BRUSH_COLOR_DYNAMICS,
		enabled: true,
		hueJitter: 0.2,
		luminanceJitter: 0.15
	}
	preset.dynamics = {
		size: [
			{
				sensor: 'pressure',
				curve: [
					{ x: 0, y: 0.1 },
					{ x: 1, y: 1 }
				],
				amount: 1
			}
		],
		scatter: [
			{
				sensor: 'random-dab',
				curve: [
					{ x: 0, y: 0 },
					{ x: 1, y: 1 }
				],
				amount: 0.5
			}
		],
		angle: [
			{
				sensor: 'tilt',
				curve: [
					{ x: 0, y: 0 },
					{ x: 1, y: 1 }
				],
				amount: 1
			}
		]
	}

	const lowDab: InterpolatedDab = {
		x: 10,
		y: 10,
		pressure: 0.1,
		tilt: 0.2,
		azimuth: 0,
		barrel: 0,
		direction: 0,
		velocity: 0.2,
		distance: 10,
		startTaperFactor: 1,
		endTaperFactor: 1,
		randSeed: 0.3,
		index: 1
	}
	const highDab: InterpolatedDab = { ...lowDab, pressure: 1, tilt: 0.9, randSeed: 0.85, index: 2 }

	const lowP = evaluateDabParameters(preset, lowDab, 42, 40, 1, 1, 1)
	const highP = evaluateDabParameters(preset, highDab, 42, 40, 1, 1, 1)
	assert.ok(
		highP.size > lowP.size * 2.5,
		`expected pressure size scaling: ${lowP.size} vs ${highP.size}`
	)
	assert.notEqual(lowP.angleRad, highP.angleRad)

	const shifted = shiftRgbHsl([0.8, 0.2, 0.2], 0.5, 0, 0)
	assert.ok(
		shifted[2] > shifted[0] || shifted[1] > shifted[0],
		'hue shift should rotate away from red'
	)
})

test('stepWetBristleMix blends blue + yellow optically toward green with Kubelka-Munk', () => {
	const baseWet = {
		...DEFAULT_BRUSH_WET,
		enabled: true,
		load: 0.6,
		wetness: 0.85,
		mix: 0.2,
		persistence: 0.5,
		sampleAllLayers: false,
		smudgeOnly: false,
		spectralPigment: true
	}
	const kmState: WetBristleState = { color: [0, 0, 0], loadRemaining: 0, initialized: false }
	const rgbState: WetBristleState = { color: [0, 0, 0], loadRemaining: 0, initialized: false }

	const blue: [number, number, number] = [0.08, 0.25, 0.92]
	const yellow: [number, number, number] = [0.96, 0.88, 0.1]

	// Dab 1 loads foreground blue; Dab 2 picks up canvas yellow optically
	stepWetBristleMix(kmState, blue, blue, baseWet, 0.0)
	const kmOut = stepWetBristleMix(kmState, blue, yellow, baseWet, 0.0)

	stepWetBristleMix(rgbState, blue, blue, { ...baseWet, spectralPigment: false }, 0.0)
	const rgbOut = stepWetBristleMix(
		rgbState,
		blue,
		yellow,
		{ ...baseWet, spectralPigment: false },
		0.0
	)
	assert.ok(kmOut && rgbOut)
	// Green dominance over red & blue relative to naive sRGB linear mix
	const kmGreenMargin = kmOut[1] - (kmOut[0] + kmOut[2]) * 0.5
	const rgbGreenMargin = rgbOut[1] - (rgbOut[0] + rgbOut[2]) * 0.5
	assert.ok(
		kmGreenMargin > rgbGreenMargin + 0.04,
		`expected KM blue+yellow greener than RGB (${kmGreenMargin.toFixed(3)} vs ${rgbGreenMargin.toFixed(3)})`
	)

	// Smudge-only mode picks up exact canvas color on initial contact without drift or fg leak
	const smudgeState: WetBristleState = { color: [0, 0, 0], loadRemaining: 0, initialized: false }
	const smudged = stepWetBristleMix(smudgeState, [1, 0, 0], [0, 0.9, 0.2], {
		...baseWet,
		smudgeOnly: true,
		load: 0
	})
	assert.ok(smudged)
	assert.ok(smudged[1] > 0.85 && smudged[0] < 0.05)
})

test('impasto Scharr normal generator & RNM blender produce unit normals and cavity AO', () => {
	const rnm = blendNormalsRnm([0.2, -0.1, 0.97], [-0.3, 0.25, 0.92])
	assert.ok(Math.abs(Math.hypot(rnm[0], rnm[1], rnm[2]) - 1) < 1e-4)

	const w = 8
	const h = 8
	const heightBuf = new Uint8ClampedArray(w * h * 4)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const off = (y * w + x) * 4
			// Raised ridge across center with recessed valley at (2,2)
			const val = x >= 4 ? 220 : x === 2 && y === 2 ? 10 : 90
			heightBuf[off] = val
			heightBuf[off + 1] = val
			heightBuf[off + 2] = val
			heightBuf[off + 3] = 255
		}
	}
	const out = computeImpastoNormalBuffer(heightBuf, w, h, 3.5)
	// Slope at x=3 should tilt normal toward -X (red < 128)
	const edgeOff = (4 * w + 3) * 4
	assert.ok(out[edgeOff]! < 110, `expected negative X normal on rising edge, got ${out[edgeOff]}`)
	// Valley at (2,2) should have lower cavity AO alpha than flat plateau (6,4)
	const valleyAo = out[(2 * w + 2) * 4 + 3]!
	const flatAo = out[(4 * w + 6) * 4 + 3]!
	assert.ok(valleyAo < flatAo, `expected cavity AO darker in valley (${valleyAo} < ${flatAo})`)
})

test('PackBits encode/decode, full .abr v6.2 samp/patt/desc round-trip, and .imagelab-brush bundle', () => {
	// PackBits: manual literal + repeat vector
	const encoded = new Uint8Array([0x02, 10, 20, 30, 0xfd, 99])
	const reader = new BinaryReader(encoded)
	const decoded = decodePackBits(reader, [encoded.length], 7)
	assert.deepEqual(Array.from(decoded), [10, 20, 30, 99, 99, 99, 99])

	// PackBits encoder -> decoder round-trip with mixed runs and literals
	const srcRow = new Uint8Array([5, 5, 5, 5, 1, 2, 3, 4, 255, 255, 255, 255, 255, 9, 8])
	const packed = encodePackBits(srcRow, srcRow.length, 1)
	const unpacked = decodePackBits(new BinaryReader(packed.data), packed.rowCounts, srcRow.length)
	assert.deepEqual(Array.from(unpacked), Array.from(srcRow))

	const dualPreset = cloneBrushPreset(getDefaultBrushPreset('sketch-charcoal'))
	dualPreset.dual.enabled = true
	dualPreset.dual.tipKind = 'rake'
	dualPreset.grain.invertTexture = true
	dualPreset.tip.followStroke = true
	dualPreset.opacity = 0.72
	dualPreset.flow = 0.64
	dualPreset.wetEdges = 0.4
	dualPreset.dynamics.roundness = [
		{
			sensor: 'tilt',
			amount: 1,
			curve: [
				{ x: 0, y: 0.25 },
				{ x: 1, y: 1 }
			]
		}
	]

	const samplePresets = [
		getDefaultBrushPreset('ink-gpen'),
		getDefaultBrushPreset('paint-flat-oil'),
		getDefaultBrushPreset('fx-foliage-scatter'),
		dualPreset
	]
	// Full .abr v6.2 binary round-trip (8BIM samp + 8BIM patt + 8BIM desc!)
	const abrBytes = exportAbrV6Binary(samplePresets)
	const parsedAbr = parseAbrFile(abrBytes, 'Roundtrip Pack')
	assert.equal(parsedAbr.version, 6)
	assert.equal(parsedAbr.subversion, 2)
	assert.equal(
		parsedAbr.warnings.length,
		0,
		`unexpected warnings: ${parsedAbr.warnings.join('; ')}`
	)
	assert.equal(parsedAbr.presets.length, 4)

	const tipAssets = parsedAbr.assets.filter((a) => a.kind === 'tip')
	const grainAssets = parsedAbr.assets.filter((a) => a.kind === 'grain')
	assert.ok(tipAssets.length >= 3, `expected embedded samp tips, got ${tipAssets.length}`)
	assert.ok(grainAssets.length >= 2, `expected embedded patt grains, got ${grainAssets.length}`)

	const pOil = parsedAbr.presets[1]!
	assert.equal(pOil.name, 'Loaded Hog Flat')
	assert.equal(pOil.tip.kind, 'bitmap')
	assert.ok(pOil.tip.tipId, 'expected sampled tip linkage')
	assert.equal(pOil.tip.followStroke, true)
	assert.equal(pOil.grain.enabled, true)
	assert.ok(
		grainAssets.some((g) => g.id === pOil.grain.grainId),
		'expected grainId to link to real extracted 8BIM patt grain asset'
	)

	const pDual = parsedAbr.presets[3]!
	assert.equal(pDual.dual.enabled, true)
	assert.ok(pDual.dual.tipId, 'expected dual brush tip linkage')
	assert.equal(pDual.grain.invertTexture, true)
	assert.equal(pDual.grain.invertForTransparency, false)
	assert.ok(Math.abs(pDual.opacity - 0.72) < 0.02)
	assert.ok(Math.abs(pDual.flow - 0.64) < 0.02)
	assert.ok(pDual.wetEdges > 0.2)
	assert.equal(pDual.dynamics.roundness?.[0]?.sensor, 'tilt')

	const pFoliage = parsedAbr.presets[2]!
	assert.equal(pFoliage.colorDynamics.enabled, true)
	assert.ok(pFoliage.tip.scatterX > 0.1)

	// Ensure trailing 8BIM phry hierarchy block is tolerated cleanly without warnings
	const phryChunk = new Uint8Array([
		...'8BIMphry'.split('').map((c) => c.charCodeAt(0)),
		0,
		0,
		0,
		4,
		0,
		0,
		0,
		0
	])
	const withPhry = new Uint8Array(abrBytes.length + phryChunk.length)
	withPhry.set(abrBytes, 0)
	withPhry.set(phryChunk, abrBytes.length)
	const parsedPhry = parseAbrFile(withPhry, 'Phry Pack')
	assert.equal(parsedPhry.presets.length, 4)
	assert.equal(parsedPhry.warnings.length, 0)

	// .imagelab-brush lossless ZIP round-trip (including bitmap asset)
	const fakeAsset: BrushBitmapAsset = {
		id: 'tip-custom-1',
		name: 'Custom Tip',
		kind: 'tip',
		width: 2,
		height: 2,
		dataUrl: 'data:image/png;base64,iVBORw0KGgo='
	}
	const bundleBytes = exportImagelabBrushBundle(samplePresets, [fakeAsset])
	const parsedBundle = parseImagelabBrushBundle(bundleBytes)
	assert.equal(parsedBundle.presets.length, 4)
	assert.equal(parsedBundle.presets[1]!.impasto.enabled, true)
	assert.equal(parsedBundle.assets.length, 1)
	assert.equal(parsedBundle.assets[0]!.id, 'tip-custom-1')
})

test('vectorBrushEngine simplifies, hit-tests, pinches width, trims overshoots, and swaps styles', () => {
	const ink = getDefaultBrushPreset('ink-gpen')
	const oil = getDefaultBrushPreset('paint-rake-bristle')

	const rawNodes: VectorBrushNode[] = []
	for (let i = 0; i <= 10; i++) {
		rawNodes.push({
			x: i * 10,
			y: 50,
			pressure: 0.7,
			tiltX: 0,
			tiltY: 0,
			barrel: 0,
			widthScale: 1
		})
	}
	const simplified = simplifyVectorBrushNodes(rawNodes, 1.5)
	assert.equal(simplified.length, 2)

	const horiz = createVectorBrushStroke(
		[
			{ x: 0, y: 50, pressure: 0.8, tiltX: 0, tiltY: 0, barrel: 0, widthScale: 1 },
			{ x: 50, y: 50, pressure: 0.8, tiltX: 0, tiltY: 0, barrel: 0, widthScale: 1 },
			{ x: 100, y: 50, pressure: 0.8, tiltX: 0, tiltY: 0, barrel: 0, widthScale: 1 }
		],
		'#201815',
		ink
	)
	const vert = createVectorBrushStroke(
		[
			{ x: 50, y: 0, pressure: 0.8, tiltX: 0, tiltY: 0, barrel: 0, widthScale: 1 },
			{ x: 50, y: 100, pressure: 0.8, tiltX: 0, tiltY: 0, barrel: 0, widthScale: 1 }
		],
		'#201815',
		ink
	)

	assert.ok(buildDabsFromVectorStroke(horiz).length > 5)
	assert.ok(hitTestVectorBrushStroke([horiz], 25, 52, 8))
	assert.ok(!hitTestVectorBrushStroke([horiz], 25, 90, 8))

	const pinched = pinchVectorStrokeWidth([horiz], 50, 50, 20, 0.5)
	assert.ok(pinched[0]!.nodes[1]!.widthScale > 1.2)

	// Trim dangling right tail (x=85, y=50) past vertical crossing at x=50
	const trimmed = eraseVectorStrokeToIntersection([horiz, vert], 85, 50, 12)
	const newHoriz = trimmed.find((s) => s.id === horiz.id) ?? trimmed[0]!
	const maxX = Math.max(...newHoriz.nodes.map((n) => n.x))
	assert.ok(maxX <= 51, `expected right overshoot trimmed at intersection x=50, got maxX=${maxX}`)

	const swapped = swapVectorStrokeStyle([horiz], horiz.id, { preset: oil, color: '#c4681e' })
	assert.equal(swapped[0]!.color, '#c4681e')
	assert.equal(swapped[0]!.preset.id, oil.id)
})

test('shader and ribbon regressions: calibrated KM identity, clean sheen-free export, smooth ribbon', async () => {
	const { BRUSH_STROKE_COMPOSITE_FRAG } = await import('../brush/brushShaders')
	const { evaluatePigmentMix } = await import('../blendModes')
	const { generateGrainBuffer, generateProceduralTipBuffer } =
		await import('../brush/brushTextures')
	assert.ok(BRUSH_STROKE_COMPOSITE_FRAG.includes('idCorr'))
	assert.ok(BRUSH_STROKE_COMPOSITE_FRAG.includes('distance(b, s) < 0.008'))

	// Calibrated CPU KM mix: Burnished Copper mixed with itself MUST NOT drift toward olive/yellow!
	const copper: [number, number, number] = [0xc4 / 255, 0x68 / 255, 0x1e / 255]
	let drifted: [number, number, number] = [...copper]
	for (let i = 0; i < 6; i++) {
		drifted = evaluatePigmentMix(drifted, copper, 0.5)
	}
	assert.ok(
		Math.abs(drifted[1] - copper[1]) < 0.01,
		`expected zero KM green drift on copper, got ${copper[1].toFixed(3)} -> ${drifted[1].toFixed(3)}`
	)

	// Hairpin 180° reversal must NOT overshoot wildly outside the stroke's bounding box
	const hairpin = new StrokeInputStream({
		mode: 'off',
		strength: 0,
		lazyRadius: 0,
		taperStartLength: 0,
		taperEndLength: 0,
		taperMinSize: 0.2,
		taperOpacity: 0
	})
	const mk = (x: number, y: number, t: number): RawPointerSample => ({
		x,
		y,
		pressure: 0.8,
		tiltX: 0,
		tiltY: 0,
		tilt: 1,
		azimuth: 0,
		barrel: 0,
		t,
		pointerType: 'pen'
	})
	const pts = [
		...hairpin.begin(mk(10, 50, 0), 12, 0.2),
		...hairpin.push(mk(60, 50, 16), 12, 0.2),
		...hairpin.push(mk(62, 52, 32), 12, 0.2),
		...hairpin.push(mk(12, 54, 48), 12, 0.2)
	]
	const maxX = Math.max(...pts.map((p) => p.x))
	assert.ok(maxX <= 66, `expected centripetal spline to avoid hairpin overshoot, got maxX=${maxX}`)

	// Follow-stroke brushes defer dab #0 until heading is known (no 0° stub on vertical starts)
	const flatStream = new StrokeInputStream({
		mode: 'off',
		strength: 0,
		lazyRadius: 0,
		taperStartLength: 0,
		taperEndLength: 0,
		taperMinSize: 0.2,
		taperOpacity: 0
	})
	assert.equal(flatStream.begin(mk(100, 100, 0), 56, 0.05, true).length, 0)
	const vertDabs = flatStream.push(mk(100, 124, 16), 56, 0.05)
	assert.ok(vertDabs.length >= 2)
	assert.ok(
		Math.abs(vertDabs[0]!.direction - Math.PI * 0.5) < 0.08,
		`expected deferred start dab aligned vertically (+90°), got ${vertDabs[0]!.direction}`
	)
	// Single tap without movement still stamps one dot on finish()
	const tapStream = new StrokeInputStream({
		mode: 'off',
		strength: 0,
		lazyRadius: 0,
		taperStartLength: 0,
		taperEndLength: 0,
		taperMinSize: 0.2,
		taperOpacity: 0
	})
	assert.equal(tapStream.begin(mk(50, 50, 0), 56, 0.05, true).length, 0)
	assert.equal(tapStream.finish(56, 0.05).length, 1)

	// Tip orientation checks: flat is taller (perpendicular to +X), foliage is non-empty
	const flatBuf = generateProceduralTipBuffer('flat', 64, 0.9)
	let minX = 64,
		maxFx = 0,
		minY = 64,
		maxFy = 0
	for (let y = 0; y < 64; y++) {
		for (let x = 0; x < 64; x++) {
			if (flatBuf.data[(y * 64 + x) * 4 + 3]! > 20) {
				minX = Math.min(minX, x)
				maxFx = Math.max(maxFx, x)
				minY = Math.min(minY, y)
				maxFy = Math.max(maxFy, y)
			}
		}
	}
	assert.ok(
		maxFy - minY > (maxFx - minX) * 1.5,
		`expected flat chisel broad perpendicular to +X heading (${maxFy - minY} vs ${maxFx - minX})`
	)

	const foliageBuf = generateProceduralTipBuffer('foliage', 64, 0.9)
	let foliagePixels = 0
	for (let i = 3; i < foliageBuf.data.length; i += 4) {
		if (foliageBuf.data[i]! > 30) foliagePixels++
	}
	assert.ok(foliagePixels > 120, `expected crisp foliage tuft pixels, got ${foliagePixels}`)

	// Volumetric splash & mist procedural tips must yield rich non-empty multi-tone masks
	for (const kind of ['splash-plume', 'splash-mist', 'splash-arc'] as const) {
		const sp = generateProceduralTipBuffer(kind, 96, 0.82)
		let midPx = 0
		let densePx = 0
		for (let i = 3; i < sp.data.length; i += 4) {
			const a = sp.data[i]!
			if (a >= 25 && a < 140) midPx++
			if (a >= 140) densePx++
		}
		assert.ok(midPx > 120, `expected airy mist gradient in ${kind}, got ${midPx}`)
		assert.ok(densePx > 80, `expected crisp dense spray/core in ${kind}, got ${densePx}`)
	}
	const plume = getDefaultBrushPreset('fx-spray-plume')
	assert.equal(plume.tip.kind, 'splash-plume')
	assert.equal(plume.tip.flipXJitter, true)
	const drift = getDefaultBrushPreset('fx-mist-drift')
	assert.equal(drift.tip.kind, 'splash-mist')
	assert.ok((drift.dynamics.roundness?.length ?? 0) >= 1)
	const crest = getDefaultBrushPreset('fx-wave-crest')
	assert.equal(crest.tip.kind, 'splash-arc')
	assert.equal(crest.tip.followStroke, true)

	// Oily Chalk Pastel: chipped pastel stick tip + high-contrast sanded pastel tooth + Height grain + KM oil smear
	const pastel = getDefaultBrushPreset('sketch-pastel')
	assert.equal(pastel.tip.kind, 'pastel')
	assert.equal(pastel.grain.blendMode, 'height')
	assert.equal(pastel.grain.invertForTransparency, false)
	assert.equal(pastel.wet.enabled, true)
	assert.equal(pastel.wet.spectralPigment, true)
	assert.equal(pastel.impasto.enabled, true)
	const pastelTip = generateProceduralTipBuffer('pastel', 96, pastel.tip.hardness)
	let pastelCore = 0
	for (let i = 3; i < pastelTip.data.length; i += 4) {
		if (pastelTip.data[i]! > 150) pastelCore++
	}
	assert.ok(pastelCore > 400, `expected chunky waxy pastel core pixels, got ${pastelCore}`)
	const pastelTooth = generateGrainBuffer('pastel-grit', 96)
	let minG = 255
	let maxG = 0
	for (let i = 0; i < pastelTooth.data.length; i += 4) {
		const v = pastelTooth.data[i]!
		if (v < minG) minG = v
		if (v > maxG) maxG = v
	}
	assert.ok(
		minG < 40 && maxG > 220,
		`expected full-contrast sanded pastel tooth, got ${minG}..${maxG}`
	)

	const ribbon = getDefaultBrushPreset('fx-ribbon-chain')
	assert.equal(ribbon.tip.kind, 'flat')
	assert.ok(ribbon.tip.spacing <= 0.2, `expected smooth ribbon spacing, got ${ribbon.tip.spacing}`)

	// HB Graphite Pencil must stay visible & full-size on mouse (no inverted-grain kill, no tilt shrink)
	const { BRUSH_DAB_FRAG } = await import('../brush/brushShaders')
	assert.ok(!BRUSH_DAB_FRAG.includes('g - (1.0 - uGrainDepth)'))
	assert.ok(BRUSH_DAB_FRAG.includes('mix(1.0, breakup'))
	const hb = getDefaultBrushPreset('sketch-hb')
	const hbMouse = evaluateDabParameters(
		hb,
		{
			x: 50,
			y: 50,
			pressure: 1,
			tilt: 1,
			azimuth: 0,
			barrel: 0,
			direction: 0,
			velocity: 0.5,
			distance: 40,
			startTaperFactor: 1,
			endTaperFactor: 1,
			randSeed: 0.5,
			index: 8
		},
		42,
		hb.tip.size,
		hb.opacity,
		hb.flow,
		1
	)
	assert.ok(hbMouse.size >= hb.tip.size * 0.9, `expected HB mouse size ~10px, got ${hbMouse.size}`)
	assert.ok(hbMouse.flow >= 0.85, `expected rich HB flow on mouse, got ${hbMouse.flow}`)

	// Charcoal grain must be isotropic organic tooth (no horizontal zebra striping!)
	const grain = generateGrainBuffer('charcoal-tooth', 128)
	const rowMeans: number[] = []
	for (let y = 0; y < 128; y++) {
		let sum = 0
		for (let x = 0; x < 128; x++) sum += grain.data[(y * 128 + x) * 4]! / 255
		rowMeans.push(sum / 128)
	}
	const minRow = Math.min(...rowMeans)
	const maxRow = Math.max(...rowMeans)
	assert.ok(
		maxRow - minRow < 0.22,
		`expected isotropic charcoal tooth without horizontal stripes, got row range ${(maxRow - minRow).toFixed(3)}`
	)
})
