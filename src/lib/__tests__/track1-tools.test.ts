// Track #1 Unit Tests — Smart Guides, Magic Ops, Gradient/Bucket & Layer FX
// -------------------------------------------------------------------------
// Description: Verifies sibling snapping & equal-spacing guides, Magic Remove / Generative Expand
// byte-preserving outpaint masks, Gradient & CIELAB Paint Bucket fills, and Layer FX persistence.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { buildToolFlyoutOptions, cycleFillToolMode } from '../../components/studio/toolVariants'
import {
	BRUSH_SLIDER_CURVE,
	buildQuickBrushSizes,
	compensateLayerBrushSize,
	computeAdaptiveBrushMax,
	computeAdaptiveSmartBrushMax,
	computeAltDragBrushPatch,
	stepBrushSize
} from '../brushGeometry'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { applyCanvasResize, resolveAnchorOffset } from '../canvasCrop'
import { createBlankDocument, DEFAULT_ADJUSTMENTS } from '../demoProjects'
import {
	angleDistanceToOffset,
	type DropShadowFxItem,
	type OuterGlowFxItem,
	type StrokeFxItem
} from '../layerFx/fxSchema'
import {
	ATELIER_GRADIENT_PRESETS,
	computeFloodFillRgba,
	createDefaultGradientSpec,
	hexToRgbTuple,
	normalizeGradientStops,
	sampleGradientStopsRgba,
	snapGradientEnd45
} from '../fillEngine'
import {
	hasActiveLayerEffects,
	inferActiveLayerModules,
	resolveHistoryOpFeature
} from '../layerModules'
import {
	buildOutpaintExpandPlan,
	dilateSelectionMaskForRemoval,
	isCropExpandingCanvas
} from '../magicOps'
import { buildGenerativeExpandPrompt, buildMagicRemovePrompt } from '../prompts'
import { sliderRatioToValue, sliderValueToRatio } from '../sliderMath'
import { computeMoveSnap, computeResizeSnap } from '../smartGuides'
import { TOOL_CURSOR_SPEC } from '../toolCursors'

test('smartGuides: snaps to artboard, guides, sibling edges/centers, equal-spacing gaps, and resize handles', () => {
	const siblings = [
		{ x: 100, y: 100, width: 100, height: 100 }, // A: [100..200]
		{ x: 360, y: 100, width: 100, height: 100 } // C: [360..460]
	]

	// 1. Centered equal-spacing between A [100..200] and C [360..460]:
	// Available space = 160px; placing 80px-wide box B at x=242 (ideal 240 -> 40px gap on both sides!)
	const centered = computeMoveSnap(
		{ x: 242, y: 102, width: 80, height: 100 },
		siblings,
		[],
		1000,
		800,
		6
	)
	assert.equal(centered.x, 240, 'Must snap moving box into exact centered equal spacing')
	assert.equal(centered.y, 100, 'Must snap top edge to sibling top edge')
	assert.equal(centered.spacingGuides.length, 2, 'Must emit two equal-spacing pills')
	assert.equal(centered.spacingGuides[0]!.gapPx, 40)
	assert.equal(centered.spacingGuides[1]!.gapPx, 40)
	assert.ok(centered.alignGuides.some((g) => g.axis === 'y' && g.pos === 100 && g.kind === 'layer'))

	// 2. Match existing adjacent gap A [100..200] <-> B [230..330] (gap = 30px) when placing C near x=363
	const pairSibs = [
		{ x: 100, y: 50, width: 100, height: 80 },
		{ x: 230, y: 50, width: 100, height: 80 }
	]
	const matchedGap = computeMoveSnap(
		{ x: 363, y: 50, width: 100, height: 80 },
		pairSibs,
		[],
		1000,
		800,
		6
	)
	assert.equal(matchedGap.x, 360, 'Must match 30px sibling gap at x=360')
	assert.equal(matchedGap.spacingGuides.length, 2)
	assert.equal(matchedGap.spacingGuides[0]!.gapPx, 30)
	assert.equal(matchedGap.spacingGuides[1]!.gapPx, 30)

	// 3. Resize snap on East + South handles against sibling edges while leaving West/North locked
	const resized = computeResizeSnap(
		{ x: 50, y: 50, width: 147, height: 148 }, // right=197 (near 200), bottom=198 (near 200)
		'se',
		[{ x: 100, y: 100, width: 100, height: 100 }],
		[],
		1000,
		800,
		6
	)
	assert.equal(resized.box.x, 50)
	assert.equal(resized.box.y, 50)
	assert.equal(resized.box.width, 150, 'East handle must snap right edge to sibling right=200')
	assert.equal(resized.box.height, 150, 'South handle must snap bottom edge to sibling bottom=200')
	assert.equal(resized.alignGuides.length, 2)
})

test('magicOps: outpaint expand plan preserves exact-0 interior, feathers only exposed edges, and dilates removal mask', () => {
	assert.equal(isCropExpandingCanvas(100, 100, { x: 10, y: 10, width: 80, height: 80 }), false)
	assert.equal(isCropExpandingCanvas(100, 100, { x: 0, y: 0, width: 120, height: 100 }), true)
	assert.equal(isCropExpandingCanvas(100, 100, { x: -20, y: 0, width: 120, height: 100 }), true)

	// Expand ONLY on the right by +40px (doc 100x100 -> crop [0, 0, 140, 100])
	const plan = buildOutpaintExpandPlan(
		100,
		100,
		{ x: 0, y: 0, width: 140, height: 100 },
		{ seamOverlapPx: 8 }
	)
	assert.equal(plan.isExpanding, true)
	assert.equal(plan.expandsLeft, false)
	assert.equal(plan.expandsRight, true)
	assert.equal(plan.expandsTop, false)
	assert.equal(plan.expandsBottom, false)
	assert.equal(plan.outWidth, 140)
	assert.equal(plan.outHeight, 100)
	assert.equal(plan.offsetX, 0)
	assert.equal(plan.offsetY, 0)

	// Deep interior AND non-expanded left/top/bottom borders must remain exact 0 (byte-preserving!)
	assert.equal(plan.maskAlpha[50 * 140 + 0], 0, 'Non-expanded left edge must stay exact 0')
	assert.equal(plan.maskAlpha[0 * 140 + 50], 0, 'Non-expanded top edge must stay exact 0')
	assert.equal(plan.maskAlpha[50 * 140 + 50], 0, 'Center interior must stay exact 0')
	assert.equal(plan.maskAlpha[50 * 140 + 90], 0, 'Beyond seamOverlapPx must stay exact 0')
	// Feathered seam right near exposed right edge (x = 96, 4px from 100)
	const seamVal = plan.maskAlpha[50 * 140 + 96]!
	assert.ok(seamVal > 20 && seamVal < 235, `Expected feathered seam, got ${seamVal}`)
	// Exterior expanded region must be exact 255
	assert.equal(plan.maskAlpha[50 * 140 + 120], 255)

	// Removal mask dilation expands a 4x4 center square in 24x24 by 3px -> 10x10
	const mask = new Uint8Array(24 * 24)
	for (let y = 10; y < 14; y++) {
		for (let x = 10; x < 14; x++) mask[y * 24 + x] = 255
	}
	const dilated = dilateSelectionMaskForRemoval(mask, 24, 24, 3)
	assert.equal(dilated[7 * 24 + 12], 255)
	assert.equal(dilated[6 * 24 + 12], 0)

	const rmPrompt = buildMagicRemovePrompt('remove tripod')
	assert.ok(rmPrompt.toLowerCase().includes('remove'))
	assert.ok(rmPrompt.toLowerCase().includes('pixel-identical'))
	const exPrompt = buildGenerativeExpandPrompt('wooden studio floor')
	assert.ok(exPrompt.toLowerCase().includes('outpaint'))
	assert.ok(exPrompt.toLowerCase().includes('pixel-identical'))
})

test('fillEngine & toolVariants: Atelier zero-purple gradients, 45° snap, CIELAB flood-fill with alphaLock/selection/pattern, and 16 tool cursors', () => {
	// Zero Purple Invariant check across all gradient presets: blue never dominates red+green into violet
	assert.ok(ATELIER_GRADIENT_PRESETS.length >= 6)
	for (const preset of ATELIER_GRADIENT_PRESETS) {
		for (const stop of preset.stops) {
			const [r, g, b] = hexToRgbTuple(stop.color)
			const isPurple = b > g + 25 && r > g + 15
			assert.equal(
				isPurple,
				false,
				`Preset "${preset.name}" color ${stop.color} violates zero-purple`
			)
		}
	}

	// Stop normalization, reversal & linear sampling
	const rev = normalizeGradientStops(
		[
			{ offset: 0, color: '#000000', opacity: 1 },
			{ offset: 1, color: '#ffffff', opacity: 0.5 }
		],
		true
	)
	assert.equal(rev[0]!.color, '#ffffff')
	assert.equal(rev[1]!.color, '#000000')
	const mid = sampleGradientStopsRgba(
		[
			{ offset: 0, color: '#000000', opacity: 1 },
			{ offset: 1, color: '#ffffff', opacity: 0 }
		],
		0.5
	)
	assert.equal(mid[0], 128)
	assert.equal(mid[3], 128)

	// 45° snap
	const snapped = snapGradientEnd45(0, 0, 100, 92)
	assert.ok(Math.abs(snapped.x - snapped.y) < 0.01)

	// CIELAB flood-fill: 12x12 image split by dark vertical wall at x=6
	const w = 12
	const h = 12
	const img = new Uint8ClampedArray(w * h * 4)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const o = (y * w + x) * 4
			const isWall = x === 6
			img[o] = isWall ? 10 : 240
			img[o + 1] = isWall ? 10 : 235
			img[o + 2] = isWall ? 10 : 225
			img[o + 3] = y === 0 ? 0 : 255 // Top row transparent to test alphaLock
		}
	}

	// Contiguous solid fill on left side respects wall & alphaLock
	const filled = computeFloodFillRgba(img, w, h, 2, 5, {
		tolerance: 20,
		contiguous: true,
		fillColorHex: '#c4681e',
		opacity: 1,
		alphaLock: true
	})
	assert.equal(
		filled[(5 * w + 2) * 4],
		196,
		'Left opaque region filled with Burnished Copper R=196'
	)
	assert.equal(filled[(5 * w + 9) * 4], 240, 'Right side across wall untouched in contiguous mode')
	assert.equal(filled[(0 * w + 2) * 4 + 3], 0, 'Transparent top row preserved under alphaLock')

	// Selection mask constrains flood-fill strictly to selected pixels
	const sel = new Uint8Array(w * h)
	sel[5 * w + 2] = 255
	const patRgba = new Uint8ClampedArray([10, 180, 90, 255]) // 1x1 sage pattern
	const patFilled = computeFloodFillRgba(img, w, h, 2, 5, {
		tolerance: 20,
		contiguous: true,
		patternTile: { rgba: patRgba, width: 1, height: 1 },
		selectionAlpha: sel
	})
	assert.equal(patFilled[(5 * w + 2) * 4 + 1], 180, 'Selected pixel receives pattern green')
	assert.equal(patFilled[(5 * w + 3) * 4 + 1], 235, 'Unselected pixel remains untouched')

	// 30 tool cursors (19 base + 6 M1 + 3 M2 + 2 M3 vector tools) + fill flyout cycling
	assert.equal(Object.keys(TOOL_CURSOR_SPEC).length, 31)
	assert.ok(TOOL_CURSOR_SPEC.fill)
	assert.equal(cycleFillToolMode('linear'), 'radial')
	assert.equal(cycleFillToolMode('bucket'), 'linear')
	const flyout = buildToolFlyoutOptions('fill', {
		activeTool: 'fill',
		marqueeKind: 'rect',
		lassoKind: 'lasso',
		smartSelectKind: 'smart-object',
		cropAspect: 'free',
		brushPreset: 'round',
		brushTargetMode: 'auto',
		eraserMode: 'pixel',
		penMode: 'pen',
		fillToolMode: 'linear',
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
		setFillToolMode: () => {},
		setShapeKind: () => {},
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
	// Linear, Radial, Conic, Paint Bucket, Gradient Mesh (Shift+U), Live Paint Bucket (Shift+K)
	assert.equal(flyout.length, 6)
})

test('layerEffects & gradientSpec: module inference, history routing, schema, and .imagelab ZIP round-trip', async () => {
	assert.equal(hasActiveLayerEffects(undefined), false)
	assert.equal(hasActiveLayerEffects({ blurRadius: 0 }), false)
	assert.equal(hasActiveLayerEffects({ blurRadius: 6 }), true)
	assert.equal(
		hasActiveLayerEffects({
			dropShadow: {
				enabled: true,
				color: '#130f0c',
				opacity: 0.45,
				offsetX: 6,
				offsetY: 10,
				blur: 14,
				spread: 0
			}
		}),
		true
	)

	assert.equal(resolveHistoryOpFeature({ kind: 'layer', label: 'Drop Shadow' }).moduleId, 'effects')
	assert.equal(
		resolveHistoryOpFeature({ kind: 'layer', label: 'Edit Gradient' }).moduleId,
		'gradient'
	)

	const doc = createBlankDocument('FX Container Test', '1:1', '1K', '#f9f6f1')
	const gradSpec = createDefaultGradientSpec('radial')
	doc.layers.push({
		id: 'l-fx',
		name: 'Styled Gradient',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 0,
		y: 0,
		width: 256,
		height: 256,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		gradientSpec: gradSpec,
		effects: {
			blurRadius: 4.5,
			dropShadow: {
				enabled: true,
				color: '#130f0c',
				opacity: 0.5,
				offsetX: 10,
				offsetY: 14,
				blur: 20,
				spread: 0.1
			},
			outerGlow: {
				enabled: true,
				color: '#e58e45',
				opacity: 0.65,
				blur: 18,
				spread: 0.15
			},
			stroke: {
				enabled: true,
				color: '#c4681e',
				opacity: 1,
				width: 3,
				position: 'outside'
			}
		},
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	})

	const mods = inferActiveLayerModules(doc.layers[doc.layers.length - 1]!)
	assert.ok(mods.includes('gradient'))
	assert.ok(mods.includes('effects'))

	const zipBytes = await saveProjectContainer(doc)
	const loaded = await loadProjectContainer(zipBytes)
	const restored = loaded.layers.find((l) => l.id === 'l-fx')
	assert.ok(restored)
	assert.equal(restored.gradientSpec?.kind, 'radial')
	assert.equal(restored.effects?.blurRadius, 4.5)
	const restoredDs = restored.effects?.items?.find((i) => i.kind === 'drop-shadow') as
		DropShadowFxItem | undefined
	const restoredOg = restored.effects?.items?.find((i) => i.kind === 'outer-glow') as
		OuterGlowFxItem | undefined
	const restoredSt = restored.effects?.items?.find((i) => i.kind === 'stroke') as
		StrokeFxItem | undefined
	assert.ok(restoredDs)
	assert.ok(Math.abs(angleDistanceToOffset(restoredDs.angle, restoredDs.distance).y - 14) < 0.6)
	assert.equal(restoredOg?.color, '#e58e45')
	assert.equal(restoredSt?.position, 'outside')

	const schemaText = fs.readFileSync('docs/format/imagelab-v1.schema.json', 'utf8')
	assert.ok(schemaText.includes('"gradientSpec"'))
	assert.ok(schemaText.includes('"effects"'))
})

test('adaptiveBrush & sliderCurve: scales ceilings to canvas, expands fine range, steps proportionally, and maps Alt+Drag', () => {
	// Adaptive ceilings
	assert.equal(computeAdaptiveBrushMax(512, 512), 1000, 'Small canvas gets minimum 1000px ceiling')
	assert.equal(computeAdaptiveBrushMax(1920, 1080), 2400, '1080p canvas scales to 2400px')
	assert.equal(computeAdaptiveBrushMax(6000, 4000), 4000, 'Huge canvas caps safely at 4000px')
	assert.equal(computeAdaptiveSmartBrushMax(512, 512), 240)
	assert.equal(computeAdaptiveSmartBrushMax(2048, 2048), 820)

	// Perceptual power curve: midpoint (0.5) gives fine control instead of halfway linear 1200px
	const midVal = sliderRatioToValue(0.5, 1, 2400, BRUSH_SLIDER_CURVE, 1)
	assert.ok(midVal > 150 && midVal < 500, `Expected midpoint in fine-to-medium zone, got ${midVal}`)
	const roundTripRatio = sliderValueToRatio(midVal, 1, 2400, BRUSH_SLIDER_CURVE)
	assert.ok(Math.abs(roundTripRatio - 0.5) < 0.01, 'sliderValueToRatio inverts sliderRatioToValue')
	assert.equal(sliderRatioToValue(0, 1, 2400, BRUSH_SLIDER_CURVE, 1), 1)
	assert.equal(sliderRatioToValue(1, 1, 2400, BRUSH_SLIDER_CURVE, 1), 2400)

	// Proportional bracket stepping: 1px steps under 10px, large leaps above 60px
	assert.equal(stepBrushSize(4, 1, 2400), 5)
	assert.equal(stepBrushSize(4, -1, 2400), 3)
	assert.equal(stepBrushSize(1, -1, 2400), 1)
	const largeUp = stepBrushSize(400, 1, 2400)
	assert.ok(
		largeUp >= 450 && largeUp <= 500,
		`Expected multiplicative step from 400px, got ${largeUp}`
	)
	const largeDown = stepBrushSize(400, -1, 2400)
	assert.ok(
		largeDown <= 360 && largeDown >= 320,
		`Expected proportional decrease from 400px, got ${largeDown}`
	)

	// Alt + Right-Drag: horizontal resizes proportionally, vertical adjusts hardness (up = harder)
	const zeroDrag = computeAltDragBrushPatch(120, 0.5, 0, 0, 2400)
	assert.deepEqual(zeroDrag, { size: 120, hardness: 0.5 })
	const growHarder = computeAltDragBrushPatch(120, 0.5, 150, -80, 2400)
	assert.ok(
		growHarder.size > 280,
		`Dragging right 150px from 120px should grow smoothly, got ${growHarder.size}`
	)
	assert.ok(
		growHarder.hardness > 0.85,
		`Dragging up should harden brush, got ${growHarder.hardness}`
	)
	const shrinkSofter = computeAltDragBrushPatch(120, 0.5, -140, 120, 2400)
	assert.ok(shrinkSofter.size < 60 && shrinkSofter.size >= 1)
	assert.equal(shrinkSofter.hardness, 0)

	// Scaled layer compensation matches artboard ring visually
	assert.equal(compensateLayerBrushSize(100, 2, 2), 50)
	assert.equal(compensateLayerBrushSize(100, -0.5, 0.5), 200)

	// Quick size presets cover small through large canvas sizes cleanly
	const quick1000 = buildQuickBrushSizes(1000)
	assert.ok(quick1000.includes(4) && quick1000.includes(700))
	const quick2400 = buildQuickBrushSizes(2400)
	assert.ok(quick2400.includes(1400))
})

test('applyCanvasResize: 9-point anchor shifts layer origin without scaling', () => {
	const doc = createBlankDocument('Anchor Test', '1:1', '1K', '#f9f6f1')
	doc.width = 1000
	doc.height = 1000
	doc.layers.push({
		id: 'l-anchor',
		name: 'Square',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 100,
		y: 120,
		width: 200,
		height: 200,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	})

	assert.deepEqual(resolveAnchorOffset(200, 400, 'tl'), { ox: 0, oy: 0 })
	assert.deepEqual(resolveAnchorOffset(200, 400, 'mc'), { ox: 100, oy: 200 })
	assert.deepEqual(resolveAnchorOffset(200, 400, 'br'), { ox: 200, oy: 400 })

	const expandedCenter = applyCanvasResize(doc, 1200, 1400, 'mc')
	assert.equal(expandedCenter.width, 1200)
	assert.equal(expandedCenter.height, 1400)
	assert.equal(expandedCenter.layers[0]?.x, 200)
	assert.equal(expandedCenter.layers[0]?.y, 320)
	assert.equal(expandedCenter.layers[0]?.scaleX, 1)
	assert.equal(expandedCenter.layers[0]?.scaleY, 1)

	const expandedBR = applyCanvasResize(doc, 1200, 1400, 'br')
	assert.equal(expandedBR.layers[0]?.x, 300)
	assert.equal(expandedBR.layers[0]?.y, 520)

	// Without anchor, proportional scaling behavior stays unchanged
	const scaled = applyCanvasResize(doc, 2000, 1000)
	assert.equal(scaled.layers[0]?.scaleX, 2)
	assert.equal(scaled.layers[0]?.x, 200)
})
