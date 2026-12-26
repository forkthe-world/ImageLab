// Phase 3 Illustrator-Class Vector Engine Unit Tests
// --------------------------------------------------
// Description: Verifies Multi-Fill/Multi-Stroke Appearance Stack ordering (stroke-below-fill),
// Inside/Outside stroke alignment, corner-aligned dashes, oriented arrowheads, all 6 Live Vector
// Effects (Offset Path, Zig Zag, Pucker & Bloat, Roughen, Twist, Transform Copy), Variable-Width
// strokes (symmetric + asymmetric Alt stops + profiles), Offset Path (+16/-10 px) & Outline Stroke,
// Calligraphic/Art/Pattern/Scatter Vector Brushes, Graphic Styles, Global Swatches propagation,
// Interactive Recolor Artwork (+90 deg harmony rotation), and .imagelab ZIP persistence.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { createCustomDocument } from '../documentFactory'
import type { Layer, VectorPathSpec, VectorShapeSpec } from '../types'
import {
	applyVectorEffectsToPaths,
	buildDashedSubPaths,
	buildRecolorMap,
	buildWidthProfileFromPreset,
	computePathTightBounds,
	computeVectorSceneBleed,
	createDefaultVectorEffect,
	ensureShapeSpecAppearance,
	evaluateWidthAtT,
	expandStrokeToPath,
	expandVectorBrushToPath,
	extractVectorPaletteFromLayers,
	offsetVectorPath,
	projectPointOntoPath,
	propagateGlobalSwatchToLayers,
	remapLayerVectorColors,
	removeWidthStopNear,
	serializeVectorSceneToSvg,
	shapeSpecToVectorScene,
	STARTER_GRAPHIC_STYLES,
	syncShapeSpecFromAppearance,
	upsertWidthStop,
	VECTOR_BRUSH_PRESETS,
	type VectorAppearance,
	type VectorStrokeEntry
} from '../vector'
import { convertShapeSpecToPath } from '../vectorPath'

function makeVectorLayer(
	id: string,
	name: string,
	kind: VectorShapeSpec['kind'],
	x: number,
	y: number,
	width: number,
	height: number,
	fillColor: string,
	strokeColor = '#201815',
	strokeWidth = 4
): Layer {
	const shapeSpec: VectorShapeSpec = {
		kind,
		width,
		height,
		fillColor,
		fillOpacity: 1,
		strokeColor,
		strokeWidth
	}
	return {
		id,
		name,
		kind: 'svg',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x,
		y,
		width,
		height,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskInverted: false,
		maskFeather: 0,
		shapeSpec,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
}

test('FT-9.3.1.1 Multi-fill & multi-stroke Appearance Stack respects stroke-below-fill ordering in SVG', () => {
	const layer = makeVectorLayer('v1', 'Badge', 'rect', 40, 40, 200, 140, '#c4681e', '#201815', 14)
	const appearance: VectorAppearance = {
		fills: [
			{
				id: 'f-base',
				visible: true,
				opacity: 1,
				blendMode: 'normal',
				paint: { kind: 'solid', color: '#c4681e' }
			},
			{
				id: 'f-tint',
				visible: true,
				opacity: 0.5,
				blendMode: 'multiply',
				paint: { kind: 'solid', color: '#3b6e5c' }
			}
		],
		strokes: [
			{
				id: 's-thick',
				visible: true,
				opacity: 1,
				blendMode: 'normal',
				paint: { kind: 'solid', color: '#201815' },
				width: 16,
				align: 'outside',
				cap: 'round',
				join: 'round',
				miterLimit: 4
			},
			{
				id: 's-thin',
				visible: true,
				opacity: 1,
				blendMode: 'normal',
				paint: { kind: 'solid', color: '#f8f4ed' },
				width: 2,
				align: 'center',
				cap: 'round',
				join: 'round',
				miterLimit: 4
			}
		],
		// Thick stroke rendered FIRST (underneath fills), thin stroke LAST (on top)
		order: ['s-thick', 'f-base', 'f-tint', 's-thin']
	}
	const nextSpec = syncShapeSpecFromAppearance(layer.shapeSpec!, appearance)
	const scene = shapeSpecToVectorScene(nextSpec)
	const svg = serializeVectorSceneToSvg(scene)

	const idxThick = svg.indexOf('#201815')
	const idxFill = svg.indexOf('#c4681e')
	const idxTint = svg.indexOf('#3b6e5c')
	const idxThin = svg.indexOf('#f8f4ed')
	assert.ok(idxThick > 0 && idxFill > idxThick && idxTint > idxFill && idxThin > idxTint)
	assert.ok(svg.includes('mix-blend-mode:multiply'))
})

test('FT-9.3.1.2 Inside/Outside alignment, corner-aligned dashes & oriented arrowheads', () => {
	const rectSpec: VectorShapeSpec = {
		kind: 'rect',
		width: 200,
		height: 120,
		fillColor: '#c4681e',
		strokeColor: '#201815',
		strokeWidth: 16
	}
	const rectPath = convertShapeSpecToPath(rectSpec)
	const cornerDashes = buildDashedSubPaths(rectPath.subPaths[0]!, [14, 8], 0, true)
	assert.ok(
		cornerDashes.length >= 8,
		'Corner-aligned dashes should emit symmetric segments on all 4 sides'
	)

	// Open S-curve with start circle marker & end arrow marker
	const openCurve: VectorPathSpec = {
		subPaths: [
			{
				id: 's1',
				closed: false,
				nodes: [
					{ id: 'n1', x: 20, y: 100, inX: 0, inY: 0, outX: 60, outY: -60, kind: 'corner' },
					{ id: 'n2', x: 220, y: 100, inX: -60, inY: 60, outX: 0, outY: 0, kind: 'corner' }
				]
			}
		]
	}
	const arrowStroke: VectorStrokeEntry = {
		id: 'st-arr',
		visible: true,
		opacity: 1,
		blendMode: 'normal',
		paint: { kind: 'solid', color: '#201815' },
		width: 6,
		align: 'center',
		cap: 'round',
		join: 'round',
		miterLimit: 4,
		startMarker: 'circle',
		endMarker: 'arrow'
	}
	const expanded = expandStrokeToPath(openCurve, arrowStroke)
	// Ribbon body + start circle + end arrow >= 3 subpaths
	assert.ok(expanded.subPaths.length >= 3)

	// Inside vs Outside alignment produces distinct expanded bounding boxes
	const insideExp = expandStrokeToPath(rectPath, {
		...arrowStroke,
		width: 16,
		align: 'inside',
		startMarker: 'none',
		endMarker: 'none'
	})
	const outsideExp = expandStrokeToPath(rectPath, {
		...arrowStroke,
		width: 16,
		align: 'outside',
		startMarker: 'none',
		endMarker: 'none'
	})
	const inB = computePathTightBounds(insideExp)!
	const outB = computePathTightBounds(outsideExp)!
	assert.ok(outB.maxX - outB.minX > inB.maxX - inB.minX + 20)
})

test('FT-9.3.1.3 All 6 Live Non-Destructive Vector Effects + bleed estimation + disable reversibility', () => {
	const circleSpec: VectorShapeSpec = {
		kind: 'ellipse',
		width: 180,
		height: 180,
		fillColor: '#c4681e',
		strokeColor: '#201815',
		strokeWidth: 2
	}
	const basePath = convertShapeSpecToPath(circleSpec)
	const baseBounds = computePathTightBounds(basePath)!

	for (const kind of [
		'offset-path',
		'zig-zag',
		'pucker-bloat',
		'roughen',
		'twist',
		'transform-copy'
	] as const) {
		const fx = createDefaultVectorEffect(kind)
		const out = applyVectorEffectsToPaths(basePath, [fx])
		assert.ok(out.length >= 1, `Effect ${kind} should return at least 1 path`)
		if (kind === 'transform-copy') {
			assert.equal(out.length, 4, 'Transform Copy (copies: 3) should emit original + 3 copies')
		} else {
			assert.ok(out[0]!.subPaths[0]!.nodes.length >= 4)
		}
		// Disabling restores base path identically
		const disabled = applyVectorEffectsToPaths(basePath, [{ ...fx, enabled: false }])
		assert.equal(disabled.length, 1)
		assert.equal(disabled[0]!.subPaths[0]!.nodes.length, basePath.subPaths[0]!.nodes.length)
	}

	// Zig Zag expands beyond base circle and computeVectorSceneBleed reports positive bleed
	const zzFx = createDefaultVectorEffect('zig-zag')
	const zzOut = applyVectorEffectsToPaths(basePath, [zzFx])[0]!
	const zzBounds = computePathTightBounds(zzOut)!
	assert.ok(zzBounds.maxX - zzBounds.minX > baseBounds.maxX - baseBounds.minX + 8)

	const sceneWithZz = shapeSpecToVectorScene({
		...circleSpec,
		appearance: { ...ensureShapeSpecAppearance(circleSpec), effects: [zzFx] }
	})
	assert.ok(computeVectorSceneBleed(sceneWithZz) >= 14)
})

test('FT-9.3.2.1 Variable-Width Tool (Shift+W): symmetric, asymmetric Alt stops, projection & presets', () => {
	const openCurve: VectorPathSpec = {
		subPaths: [
			{
				id: 'w1',
				closed: false,
				nodes: [
					{ id: 'a', x: 20, y: 120, inX: 0, inY: 0, outX: 70, outY: -90, kind: 'corner' },
					{ id: 'b', x: 260, y: 120, inX: -70, inY: 90, outX: 0, outY: 0, kind: 'corner' }
				]
			}
		]
	}

	const proj = projectPointOntoPath(openCurve, 140, 120)
	assert.ok(proj && proj.t > 0.35 && proj.t < 0.65)

	// Insert symmetric mid stop (14 + 14 = 28px) then asymmetric Alt stop (18 left, 3 right)
	let profile = upsertWidthStop(undefined, 0.5, 14, 14, 8)
	profile = upsertWidthStop(profile, 0.78, 18, 3, 8)
	const midW = evaluateWidthAtT(0.5, 8, profile)
	assert.ok(Math.abs(midW.left - 14) < 0.2 && Math.abs(midW.right - 14) < 0.2)
	const asymW = evaluateWidthAtT(0.78, 8, profile)
	assert.ok(
		asymW.left > 16 && asymW.right < 5,
		'Alt asymmetric stop must keep opposite side independent'
	)

	// Remove stop works cleanly
	const pruned = removeWidthStopNear(profile, 0.78)
	assert.ok(pruned && pruned.length === profile.length - 1)

	// Taper Both preset tapers ends < center
	const taper = buildWidthProfileFromPreset('taper-both', 16)!
	assert.ok(evaluateWidthAtT(0, 16, taper).left < evaluateWidthAtT(0.5, 16, taper).left)
	assert.ok(evaluateWidthAtT(1, 16, taper).left < evaluateWidthAtT(0.5, 16, taper).left)
})

test('FT-9.3.2.2 Offset Path (+16 / -10 px) & Outline Stroke on variable-width curve', () => {
	const starSpec: VectorShapeSpec = {
		kind: 'star',
		sides: 5,
		width: 240,
		height: 240,
		fillColor: '#c4681e',
		strokeColor: '#201815',
		strokeWidth: 2
	}
	const starPath = convertShapeSpecToPath(starSpec)
	const starBounds = computePathTightBounds(starPath)!

	const outward = offsetVectorPath(starPath, 16, 'round', 4)
	const outBounds = computePathTightBounds(outward)!
	assert.ok(outward.subPaths.length >= 1)
	assert.ok(outBounds.maxX - outBounds.minX > starBounds.maxX - starBounds.minX + 20)

	const inward = offsetVectorPath(starPath, -10, 'round', 4)
	const inBounds = computePathTightBounds(inward)!
	assert.ok(inward.subPaths.length >= 1)
	assert.ok(inBounds.maxX - inBounds.minX < starBounds.maxX - starBounds.minX - 10)

	// Outline Stroke on variable-width S-curve produces closed filled path
	const sCurve: VectorPathSpec = {
		subPaths: [
			{
				id: 'sc',
				closed: false,
				nodes: [
					{ id: 'n1', x: 20, y: 120, inX: 0, inY: 0, outX: 80, outY: -80, kind: 'corner' },
					{ id: 'n2', x: 240, y: 120, inX: -80, inY: 80, outX: 0, outY: 0, kind: 'corner' }
				]
			}
		]
	}
	const varStroke: VectorStrokeEntry = {
		id: 'vs1',
		visible: true,
		opacity: 1,
		blendMode: 'normal',
		paint: { kind: 'solid', color: '#201815' },
		width: 14,
		align: 'center',
		cap: 'round',
		join: 'round',
		miterLimit: 4,
		widthProfile: buildWidthProfileFromPreset('taper-both', 14)
	}
	const outlined = expandStrokeToPath(sCurve, varStroke)
	assert.ok(outlined.subPaths.length >= 1)
	assert.equal(outlined.subPaths[0]!.closed, true)
})

test('FT-9.3.2.3 Vector Brushes (Calligraphic, Art, Pattern, Scatter) follow curved spine', () => {
	const arc: VectorPathSpec = {
		subPaths: [
			{
				id: 'arc1',
				closed: false,
				nodes: [
					{ id: 'a1', x: 20, y: 140, inX: 0, inY: 0, outX: 60, outY: -100, kind: 'corner' },
					{ id: 'a2', x: 240, y: 140, inX: -60, inY: -100, outX: 0, outY: 0, kind: 'corner' }
				]
			}
		]
	}
	const kindsTested = new Set<string>()
	for (const preset of VECTOR_BRUSH_PRESETS) {
		if (preset.spec.kind === 'uniform') continue
		const expanded = expandVectorBrushToPath(arc, {
			id: 'vb',
			visible: true,
			opacity: 1,
			blendMode: 'normal',
			paint: { kind: 'solid', color: '#201815' },
			width: 12,
			align: 'center',
			cap: 'round',
			join: 'round',
			miterLimit: 4,
			brush: preset.spec
		})
		assert.ok(expanded.subPaths.length >= 1, `Brush ${preset.id} should emit vector subpaths`)
		kindsTested.add(preset.spec.kind)
	}
	assert.deepEqual([...kindsTested].sort(), ['art', 'calligraphic', 'pattern', 'scatter'])
})

test('FT-9.3.1.4 & FT-9.3.2.4 Global Swatches cascade, Recolor Artwork +90 deg & Graphic Styles .ilb round-trip', async () => {
	const l1 = makeVectorLayer('l1', 'Rect 1', 'rect', 20, 20, 120, 120, '#c4681e', '#201815', 3)
	const l2 = makeVectorLayer(
		'l2',
		'Circle 2',
		'ellipse',
		180,
		40,
		120,
		120,
		'#c4681e',
		'#3b6e5c',
		4
	)
	const l3 = makeVectorLayer('l3', 'Star 3', 'star', 340, 40, 120, 120, '#2a6f97', '#201815', 2)

	// Link l1 and l2 fills to Global Swatch 'sw-brand'
	const app1 = ensureShapeSpecAppearance(l1.shapeSpec!)
	app1.fills[0]!.paint = { kind: 'solid', color: '#c4681e', globalSwatchId: 'sw-brand' }
	l1.shapeSpec = syncShapeSpecFromAppearance(l1.shapeSpec!, app1)

	const app2 = ensureShapeSpecAppearance(l2.shapeSpec!)
	app2.fills[0]!.paint = { kind: 'solid', color: '#c4681e', globalSwatchId: 'sw-brand' }
	l2.shapeSpec = syncShapeSpecFromAppearance(l2.shapeSpec!, app2)

	// Updating Global Swatch updates BOTH l1 and l2 simultaneously (leaving unlinked l3 untouched)
	const prop = propagateGlobalSwatchToLayers([l1, l2, l3], 'sw-brand', '#1e7a5e')
	assert.equal(prop.changedCount, 2)
	assert.equal(prop.layers[0]!.shapeSpec!.fillColor, '#1e7a5e')
	assert.equal(prop.layers[1]!.shapeSpec!.fillColor, '#1e7a5e')
	assert.equal(prop.layers[2]!.shapeSpec!.fillColor, '#2a6f97')

	// Recolor Artwork +90 deg hue rotation shifts entire extracted palette cleanly
	const palette = extractVectorPaletteFromLayers(prop.layers)
	assert.ok(palette.length >= 3)
	const colorMap = buildRecolorMap(palette, {
		hueDeltaDeg: 90,
		satDeltaPct: 0,
		brightDeltaPct: 0
	})
	assert.notEqual(colorMap['#1e7a5e'], '#1e7a5e')
	const recolored = remapLayerVectorColors(prop.layers[0]!, colorMap)
	assert.equal(recolored.changed, true)
	assert.equal(recolored.layer.shapeSpec!.fillColor, colorMap['#1e7a5e'])

	// Lossless .ilb ZIP round-trip preserves Appearance stack, Global Swatch flag & Graphic Styles
	const doc = createCustomDocument({
		name: 'Phase3 Styles',
		width: 512,
		height: 512,
		backgroundColor: '#f9f6f1'
	})
	doc.layers = prop.layers
	doc.brandKit.swatches.push({
		id: 'sw-brand',
		name: 'Global Forest',
		hex: '#1e7a5e',
		isGlobal: true
	})
	doc.graphicStyles = [
		{
			id: 'gs-custom-1',
			name: 'My Badge',
			appearance: structuredClone(STARTER_GRAPHIC_STYLES[0]!.appearance)
		}
	]
	const zipBytes = await saveProjectContainer(doc)
	const loaded = await loadProjectContainer(zipBytes)
	assert.equal(loaded.brandKit.swatches.find((s) => s.id === 'sw-brand')?.isGlobal, true)
	assert.equal(loaded.graphicStyles?.length, 1)
	assert.equal(loaded.graphicStyles?.[0]?.name, 'My Badge')
	assert.equal(loaded.layers[0]?.shapeSpec?.appearance?.fills[0]?.paint.kind, 'solid')
})

test('Live vector node/handle drag bleed prevents fill clipping outside original shape bounds', () => {
	// 1. Unedited filled rectangle inside [0..200, 0..160] with no stroke needs 0 bleed
	const rectSpec: VectorShapeSpec = {
		kind: 'rect',
		width: 200,
		height: 160,
		fillColor: '#ffffff',
		strokeColor: 'none',
		strokeWidth: 0
	}
	const basePath = convertShapeSpecToPath(rectSpec)
	assert.equal(computeVectorSceneBleed(shapeSpecToVectorScene(rectSpec)), 0)

	// 2. Dragging an anchor +120, -110 px past the original box requests >= 122 px bleed
	const movedPath: VectorPathSpec = {
		...basePath,
		subPaths: basePath.subPaths.map((sp) => ({
			...sp,
			nodes: sp.nodes.map((nd, idx) => (idx === 1 ? { ...nd, x: nd.x + 120, y: nd.y - 110 } : nd))
		}))
	}
	const movedSpec: VectorShapeSpec = { ...rectSpec, kind: 'path', path: movedPath }
	const movedBleed = computeVectorSceneBleed(shapeSpecToVectorScene(movedSpec))
	assert.ok(
		movedBleed >= 122,
		`Expected live node drag bleed >= 122 px to cover +120/-110 overflow, got ${movedBleed}`
	)

	// 3. Pulling a Bezier handle outside the original box while anchors stay inside also requests bleed
	const curvedPath: VectorPathSpec = {
		...basePath,
		subPaths: basePath.subPaths.map((sp) => ({
			...sp,
			nodes: sp.nodes.map((nd, idx) =>
				idx === 1 ? { ...nd, outX: 160, outY: 0 } : idx === 2 ? { ...nd, inX: 160, inY: 0 } : nd
			)
		}))
	}
	const curvedSpec: VectorShapeSpec = { ...rectSpec, kind: 'path', path: curvedPath }
	const curvedBleed = computeVectorSceneBleed(shapeSpecToVectorScene(curvedSpec))
	assert.ok(curvedBleed >= 115, `Expected Bezier curve bulge bleed >= 115 px, got ${curvedBleed}`)
})
