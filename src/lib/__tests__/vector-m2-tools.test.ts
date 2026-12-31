// Milestone 2 (Phase 5) Unit Tests — Touch Type, opentype.js Outlines, Symbol Sprayer & Multi-Artboards
// -----------------------------------------------------------------------------------------------------
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
	arrangeArtboardsInDoc,
	buildArtboardSvgMarkup,
	createNextArtboardBeside,
	duplicateArtboardWithArtwork,
	getEffectiveArtboards,
	moveArtboardWithArtwork
} from '../artboards'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { createBlankDocument, DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { buildDocumentSvgMarkup } from '../svgParser'
import { ALL_TOOL_IDS, resolveAdaptiveHotkeyTool, resolveRailSlotTool } from '../toolRegistry'
import type { Layer, TextLayerStyle } from '../types'
import {
	applySymbolSprayerStroke,
	breakSymbolSetLink,
	buildDefaultCircleTextPath,
	buildStarterSymbols,
	computeTextStyleGlyphBleed,
	createSymbolFromLayer,
	createTextOutlinesScene,
	getGlyphHandles,
	hitTestTouchTypeGlyph,
	layoutTextGlyphs,
	parseOpenTypeFontBuffer,
	patchGlyphTransform,
	recolorSymbolMasterScene,
	serializeVectorSceneToSvg,
	syncSymbolGroupScene
} from '../vector'

function makeSampleTextStyle(overrides: Partial<TextLayerStyle> = {}): TextLayerStyle {
	return {
		text: 'SOL',
		fontFamily: 'DM Serif Display',
		fontSize: 72,
		fontWeight: 700,
		italic: false,
		letterSpacing: 0,
		lineHeight: 1.15,
		color: '#201815',
		align: 'left',
		shadowBlur: 0,
		shadowColor: 'rgba(0,0,0,0)',
		shadowOffsetX: 0,
		shadowOffsetY: 0,
		...overrides
	}
}

test('M2 Registry: 31 canonical tools + Shift+T Touch Type, Shift+S Symbol Sprayer, Shift+O Artboard', () => {
	assert.equal(ALL_TOOL_IDS.length, 31)
	assert.equal(
		resolveAdaptiveHotkeyTool('t', true, 'photo', 'auto', 'select', 'compose')?.tool,
		'touch-type'
	)
	assert.equal(
		resolveAdaptiveHotkeyTool('s', true, 'photo', 'auto', 'select', 'compose')?.tool,
		'symbol-sprayer'
	)
	assert.equal(
		resolveAdaptiveHotkeyTool('o', true, 'photo', 'auto', 'select', 'compose')?.tool,
		'artboard'
	)
	assert.equal(resolveRailSlotTool('text', 'photo', 'touch-type', 'compose'), 'touch-type')
	assert.equal(resolveRailSlotTool('artboard', 'photo', 'artboard', 'compose'), 'artboard')
})

test('M2 Universal Touch Type, Multi-Column Area Type, Type on a Path & SVG export', () => {
	const baseStyle = makeSampleTextStyle()
	const baseGlyphs = layoutTextGlyphs(baseStyle, 400, 140)
	assert.equal(baseGlyphs.length, 3)

	// Scaling glyph 0 ('S') to 1.8x pushes glyph 1 ('O') rightward and applies rotation
	const gt = patchGlyphTransform(undefined, 0, {
		dx: 6,
		dy: -10,
		scaleX: 1.8,
		scaleY: 1.8,
		rotationDeg: 22
	})
	const touchedStyle = makeSampleTextStyle({ glyphTransforms: gt })
	const touched = layoutTextGlyphs(touchedStyle, 400, 140)
	assert.ok(
		touched[1]!.cx > baseGlyphs[1]!.cx + 10,
		'Scaling glyph 0 must shift glyph 1 advance right'
	)
	assert.equal(touched[0]!.rotationDeg, 22)

	// Hit-testing move box + rotation lollipop handle
	const handles = getGlyphHandles(touched[0]!, 20)
	const hitMove = hitTestTouchTypeGlyph(touched, touched[0]!.cx, touched[0]!.cy, 0, 10, 20)
	assert.equal(hitMove?.part, 'move')
	assert.equal(hitMove?.glyphIndex, 0)
	const hitRot = hitTestTouchTypeGlyph(
		touched,
		handles.rotateHandle.x,
		handles.rotateHandle.y,
		0,
		10,
		20
	)
	assert.equal(hitRot?.part, 'rotate')

	// Multi-column Area Type distributes words across 2 columns
	const areaStyle = makeSampleTextStyle({
		text: 'Atelier Papier Ecru darkroom studio vector typography layout across two columns',
		fontSize: 22,
		textMode: 'area',
		areaOptions: { columns: 2, gutterPx: 20, insetPx: 10, verticalAlign: 'top' }
	})
	const areaGlyphs = layoutTextGlyphs(areaStyle, 360, 110)
	const hasCol2 = areaGlyphs.some((g) => g.cx > 190)
	assert.ok(hasCol2, 'Area Type must flow into column 2')

	// Type on a Circle rotates glyphs around perimeter & Flip reverses tangent
	const pathOpts = buildDefaultCircleTextPath(320, 320)
	const pathGlyphs = layoutTextGlyphs(
		makeSampleTextStyle({
			text: 'OPEN LABS',
			fontSize: 28,
			textMode: 'path',
			pathOptions: pathOpts
		}),
		320,
		320
	)
	const distinctAngles = new Set(pathGlyphs.map((g) => Math.round(g.pathAngleDeg)))
	assert.ok(distinctAngles.size >= 5, 'Type on a Circle must orient letters along curve tangent')

	// Touch Type bleed padding prevents glyph clipping when letters are moved/scaled outside layer box
	assert.equal(
		computeTextStyleGlyphBleed(baseStyle, 400, 140),
		0,
		'Untransformed text needs 0 bleed'
	)
	const highGlyph = makeSampleTextStyle({
		glyphTransforms: patchGlyphTransform(undefined, 1, { dy: -64, scaleX: 2.5, scaleY: 2.5 })
	})
	const bleed = computeTextStyleGlyphBleed(highGlyph, 400, 140)
	assert.ok(bleed >= 90, `Moved/scaled Touch Type glyph must allocate bleed >= 90px (got ${bleed})`)

	// Pro Text SVG export preserves transformed per-glyph <text> elements
	const doc = createBlankDocument('TouchType SVG', '1:1', '0.5K')
	const textLayer: Layer = {
		id: 'txt-1',
		name: 'SOL',
		kind: 'text',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 40,
		y: 60,
		width: 400,
		height: 140,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {},
		textStyle: touchedStyle
	}
	doc.layers.push(textLayer)
	const svg = buildDocumentSvgMarkup(doc)
	assert.ok(svg.includes('rotate(22.00)'), 'Exported SVG must preserve Touch Type glyph rotation')
})

test('M2 OpenType.js Create Outlines: lossless exact cubic Bézier curves + counter-holes from bundled WOFF', async () => {
	const woffBuf = readFileSync(
		'node_modules/@fontsource/dm-serif-display/files/dm-serif-display-latin-400-normal.woff'
	)
	const ab = woffBuf.buffer.slice(woffBuf.byteOffset, woffBuf.byteOffset + woffBuf.byteLength)
	const font = parseOpenTypeFontBuffer(ab)

	const style = makeSampleTextStyle({
		text: 'SOL',
		glyphTransforms: { 1: { dx: 0, dy: -8, scaleX: 1.2, scaleY: 1.2, rotationDeg: 15 } }
	})
	const scene = await createTextOutlinesScene(style, 420, 140, font)
	assert.ok(scene, 'createTextOutlinesScene must return a valid VectorScene')
	assert.equal(scene.root.children.length, 3, 'SOL produces 3 editable per-glyph VectorPathNodes')

	const glyphO = scene.root.children[1]!
	assert.equal(glyphO.type, 'path')
	if (glyphO.type === 'path') {
		assert.equal(
			glyphO.path.subPaths.length,
			2,
			'Letter O must preserve outer + inner counter-hole subpaths'
		)
		const hasHandles = glyphO.path.subPaths[0]!.nodes.some(
			(n) => Math.hypot(n.inX, n.inY) > 0.1 || Math.hypot(n.outX, n.outY) > 0.1
		)
		assert.ok(hasHandles, 'OpenType degree-elevated curves must have smooth cubic Bézier handles')
	}
	const svg = serializeVectorSceneToSvg(scene)
	assert.ok(
		svg.includes('<path ') && svg.includes('d="M'),
		'Outlined text exports true inline SVG paths'
	)
})

test('M2 Symbols Library & All 6 Symbol Sprayer Modes + Master Sync + Break Link + .ilb round-trip', async () => {
	const starters = buildStarterSymbols()
	assert.ok(starters.length >= 6)

	// Capture custom symbol from vector shape layer
	const shapeSpec = {
		kind: 'rounded-rect' as const,
		width: 80,
		height: 80,
		fillColor: '#c4681e',
		strokeColor: '#201815',
		strokeWidth: 2,
		cornerRadius: 12
	}
	const vecLayer: Layer = {
		id: 'vec-src',
		name: 'Badge',
		kind: 'svg',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 100,
		y: 100,
		width: 80,
		height: 80,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		shapeSpec,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
	const customSym = createSymbolFromLayer(vecLayer, undefined, 'Atelier Badge')
	assert.ok(customSym)
	const allSyms = [customSym, ...starters]

	// 1. Spray scatter along stroke
	const stroke = [
		{ x: 100, y: 100 },
		{ x: 160, y: 110 },
		{ x: 220, y: 120 },
		{ x: 280, y: 130 }
	]
	const sprayed = applySymbolSprayerStroke(
		{ symbolId: customSym.id, instances: [] },
		customSym.id,
		stroke,
		{
			mode: 'spray',
			radiusPx: 90,
			density: 2,
			intensity: 0.7,
			tintColor: '#3e6b58',
			scaleJitter: 0.15,
			rotationJitterDeg: 10,
			seed: 42
		}
	)
	assert.ok(
		sprayed.changed && sprayed.spec.instances.length >= 4,
		'Spray must scatter multiple instances'
	)
	const firstBefore = { ...sprayed.spec.instances[0]! }

	// 2. Shift pushes instances along drag vector
	const shifted = applySymbolSprayerStroke(
		sprayed.spec,
		customSym.id,
		[
			{ x: firstBefore.x, y: firstBefore.y },
			{ x: firstBefore.x + 30, y: firstBefore.y + 15 }
		],
		{
			mode: 'shift',
			radiusPx: 120,
			density: 1,
			intensity: 0.8,
			tintColor: '#3e6b58',
			scaleJitter: 0,
			rotationJitterDeg: 0
		}
	)
	assert.ok(
		shifted.spec.instances[0]!.x > firstBefore.x + 5,
		'Shift mode moves instance along drag'
	)

	// 3. Size scales up; Alt shrinks
	const sized = applySymbolSprayerStroke(
		shifted.spec,
		customSym.id,
		[{ x: shifted.spec.instances[0]!.x, y: shifted.spec.instances[0]!.y }],
		{
			mode: 'size',
			radiusPx: 100,
			density: 1,
			intensity: 0.9,
			tintColor: '#3e6b58',
			scaleJitter: 0,
			rotationJitterDeg: 0
		}
	)
	assert.ok(
		sized.spec.instances[0]!.scale > shifted.spec.instances[0]!.scale,
		'Size enlarges instances'
	)

	// 4. Spin rotates
	const spun = applySymbolSprayerStroke(
		sized.spec,
		customSym.id,
		[
			{ x: sized.spec.instances[0]!.x, y: sized.spec.instances[0]!.y },
			{ x: sized.spec.instances[0]!.x, y: sized.spec.instances[0]!.y + 40 }
		],
		{
			mode: 'spin',
			radiusPx: 100,
			density: 1,
			intensity: 0.9,
			tintColor: '#3e6b58',
			scaleJitter: 0,
			rotationJitterDeg: 0
		}
	)
	assert.notEqual(spun.spec.instances[0]!.rotationDeg, sized.spec.instances[0]!.rotationDeg)

	// 5. Stain tints toward color
	const stained = applySymbolSprayerStroke(
		spun.spec,
		customSym.id,
		[{ x: spun.spec.instances[0]!.x, y: spun.spec.instances[0]!.y }],
		{
			mode: 'stain',
			radiusPx: 100,
			density: 1,
			intensity: 0.9,
			tintColor: '#3e6b58',
			scaleJitter: 0,
			rotationJitterDeg: 0
		}
	)
	assert.ok(stained.spec.instances[0]!.tintStrength > 0.1, 'Stain increases tintStrength')

	// 6. Screen adjusts opacity
	const screened = applySymbolSprayerStroke(
		stained.spec,
		customSym.id,
		[{ x: stained.spec.instances[0]!.x, y: stained.spec.instances[0]!.y }],
		{
			mode: 'screen',
			radiusPx: 100,
			density: 1,
			intensity: 0.9,
			tintColor: '#3e6b58',
			scaleJitter: 0,
			rotationJitterDeg: 0
		}
	)
	assert.ok(screened.spec.instances[0]!.opacity < 0.95, 'Screen reduces opacity smoothly')

	// Master recolor propagates live across all linked instances; Break Link detaches
	const updatedMaster = {
		...customSym,
		scene: recolorSymbolMasterScene(customSym.scene, '#3e6b58')
	}
	const baseScene = syncSymbolGroupScene(
		{
			version: 1,
			viewBox: { x: 0, y: 0, width: 1024, height: 1024 },
			root: {
				id: 'symset-root',
				name: 'Badge Set',
				type: 'group',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				transform: [1, 0, 0, 1, 0, 0],
				symbolSet: screened.spec,
				children: []
			}
		},
		[updatedMaster, ...allSyms.slice(1)]
	)
	assert.equal(baseScene.root.children.length, screened.spec.instances.length)
	const broken = breakSymbolSetLink(baseScene, [updatedMaster])
	assert.equal(broken.root.symbolSet, undefined, 'Break Link strips symbolSet metadata')
	assert.equal(broken.root.children.length, screened.spec.instances.length)

	// .ilb container round-trip preserves doc.vectorSymbols
	const doc = createBlankDocument('Symbols Zip', '1:1', '0.5K')
	doc.vectorSymbols = [updatedMaster]
	const zipBytes = await saveProjectContainer(doc)
	const loaded = await loadProjectContainer(zipBytes)
	assert.equal(loaded.vectorSymbols?.length, 1)
	assert.equal(loaded.vectorSymbols?.[0]?.name, 'Atelier Badge')
})

test('M2 Multi-Artboards: add, move/duplicate with artwork, row/grid arrange, cropped SVG & .ilb round-trip', async () => {
	const doc = createBlankDocument('Brand Kit', '1:1', '1K')
	const logoLayer: Layer = {
		id: 'logo-1',
		name: 'Logo',
		kind: 'svg',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 200,
		y: 200,
		width: 240,
		height: 240,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		shapeSpec: {
			kind: 'rounded-rect',
			width: 240,
			height: 240,
			fillColor: '#c4681e',
			strokeColor: '#201815',
			strokeWidth: 2,
			cornerRadius: 16
		},
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
	doc.layers.push(logoLayer)

	// Implicit single artboard compatibility
	assert.equal(getEffectiveArtboards(doc).length, 1)

	// Add Artboard 2 beside Artboard 1 (16:9 Banner)
	const { artboards: abs2, created: ab2 } = createNextArtboardBeside(doc, {
		width: 1920,
		height: 1080,
		name: 'Banner 16:9'
	})
	doc.artboards = abs2
	doc.activeArtboardId = ab2.id
	assert.equal(doc.artboards.length, 2)
	assert.equal(ab2.x, 1024 + 120)

	// Duplicate Artboard 1 with its artwork
	const dup = duplicateArtboardWithArtwork(doc, doc.artboards[0]!.id, { duplicateArtwork: true })
	doc.artboards = dup.artboards
	doc.layers = dup.layers
	assert.equal(doc.artboards.length, 3)
	assert.equal(doc.layers.length, 2, 'Duplicating Artboard 1 must duplicate contained Logo layer')

	// Move Artboard 1 by (+50, +30) with artwork
	const moved = moveArtboardWithArtwork(doc, doc.artboards[0]!.id, 50, 30, true)
	doc.artboards = moved.artboards
	doc.layers = moved.layers
	assert.equal(doc.artboards[0]!.x, 50)
	assert.equal(doc.layers[0]!.x, 250)

	// Arrange in 2-col grid cleanly
	const arranged = arrangeArtboardsInDoc(doc, 'grid', 100, 2)
	doc.artboards = arranged.artboards
	doc.layers = arranged.layers
	assert.equal(doc.artboards[0]!.x, 0)
	assert.ok(doc.artboards[2]!.y > 0, '3rd artboard must wrap to row 2 in 2-col grid')

	// Per-artboard cropped SVG export shifts coordinates relative to artboard origin
	const svgAb3 = buildArtboardSvgMarkup(doc, doc.artboards[2]!)
	assert.ok(svgAb3.includes(`viewBox="0 0 ${doc.artboards[2]!.width} ${doc.artboards[2]!.height}"`))

	// .ilb ZIP round-trip preserves artboards & activeArtboardId
	const zipBytes = await saveProjectContainer(doc)
	const loaded = await loadProjectContainer(zipBytes)
	assert.equal(loaded.artboards?.length, 3)
	assert.equal(loaded.activeArtboardId, ab2.id)
})
