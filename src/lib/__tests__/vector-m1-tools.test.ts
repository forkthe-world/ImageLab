import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { createCustomDocument } from '../documentFactory'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import {
	ALL_TOOL_IDS,
	resolveAdaptiveHotkeyTool,
	resolveEffectiveCraft,
	resolveRailSlotTool
} from '../toolRegistry'
import type { Layer, VectorPathSpec, VectorShapeSpec } from '../types'
import {
	buildAutoWeaveIntertwine,
	buildIntertwineRenderPatches,
	computeIntertwineCrossings,
	IDENTITY_MATRIX,
	intersectCubics,
	scrubJoinOpenPaths,
	serializeVectorSceneToSvg,
	shapeSpecToVectorScene,
	toggleIntertwineByLasso,
	toggleIntertwineCrossingAtPoint,
	type VectorGroupNode,
	type VectorPathNode,
	type VectorScene
} from '../vector'
import { convertShapeSpecToPath, createCornerNode } from '../vectorPath'
import {
	traceCenterlinePaths,
	tracedRegionsToVectorScene,
	traceRgbaMulticolorToVectorRegions
} from '../vectorTrace'

function makeLayer(id: string, kind: Layer['kind'], hasShape = false): Layer {
	return {
		id,
		name: id,
		kind,
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 0,
		y: 0,
		width: 200,
		height: 200,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		srcDataUrl: '',
		...(hasShape
			? {
					shapeSpec: {
						kind: 'rect',
						width: 200,
						height: 200,
						fillColor: '#c4681e',
						strokeColor: '#201815',
						strokeWidth: 2
					}
				}
			: {}),
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
}

test('M1 Auto-Adaptive Paired-Slot ToolRail & Selection-Adaptive Keymaps', () => {
	// All 6 first-class M1 vector tools registered canonically
	for (const id of ['shape-builder', 'width', 'blend', 'mesh', 'live-paint', 'intertwine']) {
		assert.ok((ALL_TOOL_IDS as readonly string[]).includes(id), `ALL_TOOL_IDS includes ${id}`)
	}

	const raster = makeLayer('photo', 'raster')
	const vector = makeLayer('vec', 'svg', true)
	const text = makeLayer('txt', 'text')
	const layers = [raster, vector, text]

	assert.equal(resolveEffectiveCraft(layers, ['photo'], 'auto'), 'photo')
	assert.equal(resolveEffectiveCraft(layers, ['vec'], 'auto'), 'vector')
	assert.equal(resolveEffectiveCraft(layers, ['txt'], 'auto'), 'vector')
	assert.equal(resolveEffectiveCraft(layers, ['photo'], 'vector'), 'vector')
	assert.equal(resolveEffectiveCraft(layers, ['vec'], 'photo'), 'photo')

	// Paired slots swap faces cleanly without reordering, while preserving active tool face
	assert.equal(resolveRailSlotTool('marquee', 'photo', 'select', 'compose'), 'marquee')
	assert.equal(resolveRailSlotTool('marquee', 'vector', 'select', 'compose'), 'shape-builder')
	assert.equal(resolveRailSlotTool('smart-select', 'vector', 'select', 'compose'), 'blend')
	assert.equal(resolveRailSlotTool('tone-brush', 'vector', 'select', 'compose'), 'width')
	assert.equal(resolveRailSlotTool('light', 'vector', 'select', 'compose'), 'live-paint')
	// Never hide active paired partner even if selected layer is opposite craft
	assert.equal(resolveRailSlotTool('smart-select', 'photo', 'blend', 'compose'), 'blend')
	assert.equal(resolveRailSlotTool('fill', 'photo', 'mesh', 'compose'), 'mesh')
	assert.equal(resolveRailSlotTool('shape', 'photo', 'intertwine', 'compose'), 'intertwine')

	// Adaptive hotkeys: U stays Shape everywhere; Shift+U = Mesh; Shift+M/W/K/B unconditional
	assert.equal(
		resolveAdaptiveHotkeyTool('u', false, 'vector', 'auto', 'select', 'compose')?.tool,
		'shape'
	)
	assert.equal(
		resolveAdaptiveHotkeyTool('u', true, 'photo', 'auto', 'select', 'compose')?.tool,
		'mesh'
	)
	assert.equal(
		resolveAdaptiveHotkeyTool('m', true, 'photo', 'auto', 'marquee', 'compose')?.tool,
		'shape-builder'
	)
	assert.equal(
		resolveAdaptiveHotkeyTool('w', true, 'photo', 'auto', 'smart-select', 'compose')?.tool,
		'width'
	)
	assert.equal(
		resolveAdaptiveHotkeyTool('k', true, 'photo', 'auto', 'light', 'compose')?.tool,
		'live-paint'
	)
	assert.equal(
		resolveAdaptiveHotkeyTool('b', true, 'photo', 'auto', 'paint', 'compose')?.tool,
		'blend'
	)

	// Single-key paired slots follow visible rail face in Auto mode & respect Photoshop/Illustrator locks
	assert.equal(
		resolveAdaptiveHotkeyTool('w', false, 'photo', 'auto', 'select', 'compose')?.tool,
		'smart-select'
	)
	assert.equal(
		resolveAdaptiveHotkeyTool('w', false, 'vector', 'auto', 'select', 'compose')?.tool,
		'blend'
	)
	assert.equal(
		resolveAdaptiveHotkeyTool('k', false, 'vector', 'auto', 'select', 'compose')?.tool,
		'live-paint'
	)
	assert.equal(
		resolveAdaptiveHotkeyTool('w', false, 'vector', 'photoshop', 'select', 'compose')?.tool,
		'smart-select'
	)
	assert.equal(
		resolveAdaptiveHotkeyTool('w', false, 'photo', 'illustrator', 'select', 'compose')?.tool,
		'blend'
	)
})

test('M1 Scrub Join Tool trims crossing overhangs & bridges nearby open endpoints', () => {
	// 1. Exact cubic-cubic intersection sanity
	const hits = intersectCubics(
		{ x: 0, y: 50 },
		{ x: 33, y: 50 },
		{ x: 66, y: 50 },
		{ x: 100, y: 50 },
		{ x: 50, y: 0 },
		{ x: 50, y: 33 },
		{ x: 50, y: 66 },
		{ x: 50, y: 100 }
	)
	assert.equal(hits.length, 1)
	assert.ok(Math.abs(hits[0]!.x - 50) < 0.2 && Math.abs(hits[0]!.y - 50) < 0.2)

	// 2. Two crossing open paths with overhanging tails (0..120 on y=100, 0..120 on x=100; overhang = 20px each)
	const crossingSpec: VectorPathSpec = {
		subPaths: [
			{
				id: 'sp1',
				closed: false,
				nodes: [createCornerNode(0, 100), createCornerNode(120, 100)]
			},
			{
				id: 'sp2',
				closed: false,
				nodes: [createCornerNode(100, 0), createCornerNode(100, 120)]
			}
		],
		fillRule: 'nonzero'
	}
	const trimmed = scrubJoinOpenPaths(
		crossingSpec,
		[
			{ x: 96, y: 96 },
			{ x: 104, y: 104 }
		],
		18
	)
	assert.equal(trimmed.changed, true)
	assert.equal(trimmed.mode, 'trim-join')
	assert.equal(
		trimmed.path.subPaths.length,
		1,
		'Both open paths welded into 1 continuous corner path'
	)
	assert.equal(trimmed.path.subPaths[0]!.nodes.length, 3)
	assert.ok(Math.hypot(trimmed.joinPoint.x - 100, trimmed.joinPoint.y - 100) < 0.5)

	// 3. Two non-touching open lines stopping 12px short of corner (100, 100) -> tangent extend & join
	const gapSpec: VectorPathSpec = {
		subPaths: [
			{
				id: 'g1',
				closed: false,
				nodes: [createCornerNode(10, 100), createCornerNode(88, 100)]
			},
			{
				id: 'g2',
				closed: false,
				nodes: [createCornerNode(100, 10), createCornerNode(100, 88)]
			}
		],
		fillRule: 'nonzero'
	}
	const extended = scrubJoinOpenPaths(
		gapSpec,
		[
			{ x: 86, y: 98 },
			{ x: 98, y: 86 }
		],
		22
	)
	assert.equal(extended.changed, true)
	assert.equal(extended.mode, 'corner-extend')
	assert.equal(extended.path.subPaths.length, 1)
	assert.ok(Math.hypot(extended.joinPoint.x - 100, extended.joinPoint.y - 100) < 1.0)
})

test('M1 Non-Destructive Intertwine auto-weaves linked rings, flips via click/lasso, exports SVG <clipPath> & round-trips .ilb', async () => {
	const ringSpecA: VectorShapeSpec = {
		kind: 'ellipse',
		width: 140,
		height: 140,
		fillColor: 'none',
		fillOpacity: 0,
		strokeColor: '#c4681e',
		strokeWidth: 18
	}
	const ringSpecB: VectorShapeSpec = {
		kind: 'ellipse',
		width: 140,
		height: 140,
		fillColor: 'none',
		fillOpacity: 0,
		strokeColor: '#2a6f7b',
		strokeWidth: 18
	}

	const nodeA: VectorPathNode = {
		type: 'path',
		id: 'ring-a',
		name: 'Ring A',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: [1, 0, 0, 1, 20, 40],
		path: convertShapeSpecToPath(ringSpecA),
		appearance: (shapeSpecToVectorScene(ringSpecA).root.children[0] as VectorPathNode).appearance
	}
	const nodeB: VectorPathNode = {
		type: 'path',
		id: 'ring-b',
		name: 'Ring B',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: [1, 0, 0, 1, 100, 40],
		path: convertShapeSpecToPath(ringSpecB),
		appearance: (shapeSpecToVectorScene(ringSpecB).root.children[0] as VectorPathNode).appearance
	}
	const baseGroup: VectorGroupNode = {
		type: 'group',
		id: 'iw-grp',
		name: 'Linked Rings',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: IDENTITY_MATRIX,
		children: [nodeA, nodeB]
	}

	const crossings = computeIntertwineCrossings(baseGroup)
	assert.equal(
		crossings.length,
		2,
		'Two linked rings must produce exactly 2 discrete crossing regions'
	)

	// Auto-Alternating Basket-Weave flips exactly 1 of the 2 crossings (over at top, under at bottom!)
	const autoSpec = buildAutoWeaveIntertwine(baseGroup)
	assert.equal(autoSpec.enabled, true)
	assert.equal(
		autoSpec.zones.length,
		1,
		'Alternating 2-crossing weave overrides exactly 1 crossing'
	)

	const wovenGroup: VectorGroupNode = { ...baseGroup, intertwine: autoSpec }
	const patches = buildIntertwineRenderPatches(wovenGroup)
	assert.equal(patches.length, 1)
	assert.deepEqual(patches[0]!.childIds, ['ring-b', 'ring-a'])

	// Clicking the overridden crossing toggles it back to base order; lassoing flips it again
	const cOver = computeIntertwineCrossings(wovenGroup).find((c) => c.isOverridden)!
	const unflipped = toggleIntertwineCrossingAtPoint(wovenGroup, cOver.centroid.x, cOver.centroid.y)
	assert.ok(unflipped)
	assert.equal(unflipped.zones.length, 0, 'Clicking flipped crossing toggles back to base Z-order')

	const lassoed = toggleIntertwineByLasso({ ...wovenGroup, intertwine: unflipped }, [
		{ x: cOver.centroid.x - 40, y: cOver.centroid.y - 40 },
		{ x: cOver.centroid.x + 40, y: cOver.centroid.y - 40 },
		{ x: cOver.centroid.x + 40, y: cOver.centroid.y + 40 },
		{ x: cOver.centroid.x - 40, y: cOver.centroid.y + 40 }
	])
	assert.ok(lassoed && lassoed.zones.length === 1, 'Lasso around crossing flips weave zone')

	// True inline SVG export emits <clipPath id="...-iwp-..."> non-destructively
	const scene: VectorScene = {
		version: 1,
		viewBox: { x: 0, y: 0, width: 300, height: 220 },
		root: wovenGroup
	}
	const svg = serializeVectorSceneToSvg(scene)
	assert.ok(svg.includes('-iwp-'), 'SVG export must emit Intertwine <clipPath> weave patch')

	// .imagelab ZIP container round-trip preserves Intertwine zones losslessly
	const doc = createCustomDocument({ name: 'Intertwine Test', width: 512, height: 512 })
	doc.layers.push({
		...makeLayer('iw-layer', 'svg'),
		vectorScene: scene,
		svgMarkup: svg
	})
	const saved = await saveProjectContainer(doc)
	const loaded = await loadProjectContainer(saved)
	const rt = loaded.layers.find((l) => l.id === 'iw-layer')
	assert.equal(rt?.vectorScene?.root.intertwine?.enabled, true)
	assert.equal(rt?.vectorScene?.root.intertwine?.zones.length, 1)
})

test('M1 Image Trace Centerline skeletonizer & Brand Kit palette lock', () => {
	// Draw a crisp dark 6px horizontal + vertical cross (+) on white 100x100 canvas
	const w = 100
	const h = 100
	const rgba = new Uint8ClampedArray(w * h * 4)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const o = (y * w + x) * 4
			const isInk =
				(y >= 47 && y <= 52 && x >= 15 && x <= 85) || (x >= 47 && x <= 52 && y >= 15 && y <= 85)
			rgba[o] = isInk ? 32 : 255
			rgba[o + 1] = isInk ? 24 : 255
			rgba[o + 2] = isInk ? 21 : 255
			rgba[o + 3] = 255
		}
	}

	const centerlines = traceCenterlinePaths(rgba, w, h, { threshold: 140, smoothness: 0.4 })
	assert.equal(centerlines.length, 1)
	assert.equal(centerlines[0]!.color, 'none')
	assert.ok(centerlines[0]!.path.subPaths.length >= 2, 'Cross skeleton produces clean stroke paths')
	assert.ok((centerlines[0]!.strokeWidth ?? 0) >= 2 && (centerlines[0]!.strokeWidth ?? 0) <= 12)

	// Brand Kit palette lock forces traced regions strictly into provided swatch HEXs
	const colorImg = new Uint8ClampedArray(w * h * 4)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const o = (y * w + x) * 4
			const left = x < 50
			colorImg[o] = left ? 210 : 40
			colorImg[o + 1] = left ? 95 : 130
			colorImg[o + 2] = left ? 30 : 120
			colorImg[o + 3] = 255
		}
	}
	const brandPalette = ['#c4681e', '#2a6f7b']
	const locked = traceRgbaMulticolorToVectorRegions(colorImg, w, h, {
		colorMode: 'color',
		colorCount: 2,
		ignoreWhite: false,
		paletteColors: brandPalette
	})
	assert.ok(locked.length === 2)
	for (const r of locked) {
		assert.ok(brandPalette.includes(r.color.toLowerCase()), `Color ${r.color} locked to Brand Kit`)
	}

	const scene = tracedRegionsToVectorScene(centerlines, w, h)
	assert.equal(scene.sourceKind, 'trace')
	assert.equal(scene.root.children.length, 1)
})
