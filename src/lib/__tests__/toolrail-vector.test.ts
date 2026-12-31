// ToolRail, Workflow Persona, Cubic Bézier & Pathfinder Unit Tests
// -----------------------------------------------------------------
// Description: Verifies the declarative 16-tool registry, StudioLink workflow persona scoping,
// legacy tool/mode migrations, cubic Bézier de Casteljau math, 2D Pathfinder booleans,
// Sobel Magnetic Edge Lasso snapping, AI Guide export exclusion, and .imagelab container round-trip.

import assert from 'node:assert/strict'
import test from 'node:test'
import {
	cycleEraserMode,
	cycleHealMode,
	cycleLassoKind,
	cycleMarqueeKind,
	cyclePenMode,
	cyclePixelPencilSize,
	cycleSmartSelectKind,
	cycleToneBrushMode
} from '../../components/studio/toolVariants'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { createCustomDocument } from '../documentFactory'
import { getDefaultDockPresetForWorkflow } from '../dockLayout'
import { stripAiGuideLayers } from '../layerRasterize'
import { isLassoLikeShape, normalizeLassoSelection, snapPointToLocalEdge } from '../selectionOps'
import {
	ACTIVE_WORKFLOW_PERSONAS,
	ALL_TOOL_IDS,
	getToolGroupsForWorkflow,
	isToolAvailableInWorkflow,
	normalizeLegacyToolId,
	normalizeLegacyWorkspaceMode,
	resolveToolByHotkey,
	TOOL_DEFINITIONS,
	WORKFLOW_CONFIGS
} from '../toolRegistry'
import type { Layer, VectorPathSpec, VectorShapeKind } from '../types'
import { computeLayersVectorBoolean } from '../vectorBoolean'
import {
	alignSelectedNodes,
	applyAnchorHandleDrag,
	applyCurvatureAutoHandles,
	autoSmoothSelectedNodes,
	bendCubicSegment,
	breakPathAtNodes,
	collectVisibleHandleNodeIds,
	computeVectorPathBounds,
	convertShapeSpecToPath,
	createCornerNode,
	equalizeNodeHandles,
	evaluateCubicSegment,
	hitTestVectorPath,
	insertAnchorOnSubPath,
	joinSelectedEndpoints,
	reframeVectorPathBounds,
	retractNodeHandles,
	reverseVectorPath,
	sampleVectorPathToArtboardPoints,
	serializeVectorPathD,
	setNodeAnchorKind,
	simplifyVectorPath,
	splitCubicSegmentAt,
	subdivideVectorPath,
	toggleNodeAnchorKind
} from '../vectorPath'
import { buildVectorShapeSvg, buildVectorShapeSvgDataUrl } from '../vectorShapes'

// Minimal 1x1 red PNG data URL for lossless container round-trip testing
const TINY_PNG =
	'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

test('toolRegistry: defines 31 canonical tools with unique Photoshop/Illustrator/Capture One hotkeys per workflow', () => {
	assert.equal(ALL_TOOL_IDS.length, 31)
	assert.deepEqual(ACTIVE_WORKFLOW_PERSONAS, ['compose', 'generate', 'shoot'])

	const expectedHotkeys: Record<string, string> = {
		select: 'V',
		'direct-select': 'A',
		marquee: 'M',
		lasso: 'L',
		'smart-select': 'W',
		crop: 'C',
		'pixel-pencil': 'N',
		heal: 'J',
		clone: 'S',
		'tone-brush': 'O',
		paint: 'B',
		eraser: 'E',
		fill: 'G',
		pen: 'P',
		shape: 'U',
		'shape-builder': 'M',
		width: 'O',
		blend: 'W',
		mesh: 'U',
		'live-paint': 'K',
		intertwine: '',
		text: 'T',
		'touch-type': 'T',
		'symbol-sprayer': 'S',
		artboard: 'Shift+O',
		'perspective-grid': 'Shift+P',
		graph: 'J',
		light: 'K',
		eyedropper: 'I',
		hand: 'H',
		zoom: 'Z'
	}

	const pairedVectorTools = new Set([
		'shape-builder',
		'width',
		'blend',
		'mesh',
		'live-paint',
		'intertwine',
		'touch-type',
		'symbol-sprayer',
		'artboard',
		'perspective-grid',
		'graph'
	])
	for (const toolId of ALL_TOOL_IDS) {
		const def = TOOL_DEFINITIONS[toolId]
		assert.ok(def, `Missing definition for ${toolId}`)
		assert.equal(def.hotkey, expectedHotkeys[toolId])
		if (!pairedVectorTools.has(toolId)) {
			assert.equal(resolveToolByHotkey(def.hotkey.toLowerCase())?.id, toolId)
		}
	}

	// Compose exposes 20 clean base slots (10 even 2-col rows), Generate exposes 15, Shoot exposes 12
	const composeGroups = getToolGroupsForWorkflow('compose')
	assert.equal(composeGroups.length, 4)
	assert.equal(composeGroups.flat().length, 20)
	assert.equal(
		composeGroups.flat().some((t) => t.id === 'heal'),
		true
	)
	assert.equal(
		composeGroups.flat().some((t) => t.id === 'clone'),
		true
	)
	assert.equal(
		composeGroups.flat().some((t) => t.id === 'tone-brush'),
		true
	)

	const generateGroups = getToolGroupsForWorkflow('generate')
	assert.equal(
		generateGroups.flat().some((t) => t.id === 'pixel-pencil'),
		true
	)

	const shootGroups = getToolGroupsForWorkflow('shoot')
	assert.equal(shootGroups.flat().length, 12)
	assert.equal(
		shootGroups.flat().some((t) => t.id === 'heal'),
		true
	)
	assert.equal(
		shootGroups.flat().some((t) => t.id === 'clone'),
		true
	)
	assert.equal(
		shootGroups.flat().some((t) => t.id === 'tone-brush'),
		true
	)

	for (const wf of ['compose', 'generate', 'shoot', 'layout'] as const) {
		const seen = new Set<string>()
		for (const def of getToolGroupsForWorkflow(wf).flat()) {
			assert.equal(seen.has(def.hotkey), false, `Duplicate hotkey ${def.hotkey} in ${wf}`)
			seen.add(def.hotkey)
		}
		assert.equal(WORKFLOW_CONFIGS[wf].defaultDockPreset, getDefaultDockPresetForWorkflow(wf))
	}

	assert.equal(isToolAvailableInWorkflow('pen', 'compose'), true)
	assert.equal(isToolAvailableInWorkflow('shape', 'compose'), true)
	assert.equal(isToolAvailableInWorkflow('light', 'compose'), true)
	assert.equal(isToolAvailableInWorkflow('light', 'layout'), false)
	assert.equal(isToolAvailableInWorkflow('pen', 'layout'), true)
})

test('toolRegistry & toolVariants: migrates legacy tools/modes and cycles Shift+<hotkey> sub-variants', () => {
	assert.equal(normalizeLegacyToolId('mask-brush'), 'paint')
	assert.equal(normalizeLegacyToolId('doodle'), 'paint')
	assert.equal(normalizeLegacyToolId('mask-eraser'), 'eraser')
	assert.equal(normalizeLegacyToolId('cutout'), 'select')
	assert.equal(normalizeLegacyToolId('wipe'), 'select')
	assert.equal(normalizeLegacyToolId('pen'), 'pen')
	assert.equal(normalizeLegacyToolId('direct-select'), 'direct-select')

	assert.equal(normalizeLegacyWorkspaceMode('relight'), 'compose')
	assert.equal(normalizeLegacyWorkspaceMode('inspect'), 'compose')
	assert.equal(normalizeLegacyWorkspaceMode('compose'), 'compose')
	assert.equal(normalizeLegacyWorkspaceMode('vector'), 'compose')
	assert.equal(normalizeLegacyWorkspaceMode('generate'), 'generate')
	assert.equal(normalizeLegacyWorkspaceMode('shoot'), 'shoot')
	assert.equal(normalizeLegacyWorkspaceMode('layout'), 'layout')

	assert.equal(cycleMarqueeKind('rect'), 'ellipse')
	assert.equal(cycleMarqueeKind('ellipse'), 'rect')

	assert.equal(cycleLassoKind('lasso'), 'poly-lasso')
	assert.equal(cycleLassoKind('poly-lasso'), 'magnetic-lasso')
	assert.equal(cycleLassoKind('magnetic-lasso'), 'lasso')

	assert.equal(cycleSmartSelectKind('smart-object'), 'smart-brush')
	assert.equal(cycleSmartSelectKind('smart-brush'), 'smart-wand')
	assert.equal(cycleSmartSelectKind('smart-wand'), 'smart-range')
	assert.equal(cycleSmartSelectKind('smart-range'), 'smart-object')

	assert.equal(cycleEraserMode('pixel'), 'mask')
	assert.equal(cycleEraserMode('mask'), 'pixel')

	assert.equal(cyclePenMode('pen'), 'curvature')
	assert.equal(cyclePenMode('curvature'), 'pencil')
	assert.equal(cyclePenMode('pencil'), 'smooth')
	assert.equal(cyclePenMode('smooth'), 'join')
	assert.equal(cyclePenMode('join'), 'path-eraser')
	assert.equal(cyclePenMode('path-eraser'), 'scissors')
	assert.equal(cyclePenMode('scissors'), 'knife')
	assert.equal(cyclePenMode('knife'), 'add-anchor')
	assert.equal(cyclePenMode('add-anchor'), 'delete-anchor')
	assert.equal(cyclePenMode('delete-anchor'), 'convert-anchor')
	assert.equal(cyclePenMode('convert-anchor'), 'pen')

	assert.equal(cyclePixelPencilSize(1), 2)
	assert.equal(cyclePixelPencilSize(2), 1)

	assert.equal(cycleHealMode('spot-heal'), 'heal-brush')
	assert.equal(cycleHealMode('heal-brush'), 'remove')
	assert.equal(cycleHealMode('remove'), 'patch')
	assert.equal(cycleHealMode('patch'), 'spot-heal')

	assert.equal(cycleToneBrushMode('dodge'), 'burn')
	assert.equal(cycleToneBrushMode('burn'), 'sponge')
	assert.equal(cycleToneBrushMode('sponge'), 'dodge')
})

test('vectorPath: converts all 7 parametric primitives and preserves exact cubic curves under de Casteljau split', () => {
	const primitives: Exclude<VectorShapeKind, 'path'>[] = [
		'rect',
		'rounded-rect',
		'ellipse',
		'polygon',
		'star',
		'line',
		'arrow'
	]

	for (const kind of primitives) {
		const path = convertShapeSpecToPath({
			kind,
			width: 160,
			height: 120,
			fillColor: '#c4681e',
			strokeColor: '#201815',
			strokeWidth: 2,
			cornerRadius: 18,
			sides: 5
		})
		assert.ok(path.subPaths.length >= 1, `${kind} should produce at least 1 subPath`)
		const d = serializeVectorPathD(path)
		assert.match(d, /^M /)
		const svg = buildVectorShapeSvg({
			kind: 'path',
			width: 160,
			height: 120,
			fillColor: '#c4681e',
			strokeColor: '#201815',
			strokeWidth: 2,
			path
		})
		assert.match(svg, /<path /)
	}

	// Exact de Casteljau subdivision invariance test at tSplit = 0.37
	const a = {
		id: 'n0',
		x: 20,
		y: 120,
		inX: 0,
		inY: 0,
		outX: 45,
		outY: -95,
		kind: 'smooth' as const
	}
	const b = {
		id: 'n1',
		x: 220,
		y: 140,
		inX: -60,
		inY: -80,
		outX: 0,
		outY: 0,
		kind: 'smooth' as const
	}
	const tSplit = 0.37
	const split = splitCubicSegmentAt(a, b, tSplit, 'n-mid')

	for (const u of [0.1, 0.25, 0.37, 0.6, 0.85]) {
		const orig = evaluateCubicSegment(a, b, u)
		const sub =
			u <= tSplit
				? evaluateCubicSegment(split.prevNode, split.insertedNode, u / tSplit)
				: evaluateCubicSegment(split.insertedNode, split.nextNode, (u - tSplit) / (1 - tSplit))
		assert.ok(Math.hypot(orig.x - sub.x, orig.y - sub.y) < 1e-6)
	}
})

test('vectorPath: handle symmetry coupling, corner/smooth toggle, hit-testing, and bounds reframing', () => {
	const symNode = {
		id: 'p1',
		x: 100,
		y: 100,
		inX: -20,
		inY: 0,
		outX: 20,
		outY: 0,
		kind: 'symmetric' as const
	}
	const draggedSym = applyAnchorHandleDrag(symNode, 'out', 30, 40, false)
	assert.equal(draggedSym.inX, -30)
	assert.equal(draggedSym.inY, -40)

	const smoothNode = { ...symNode, kind: 'smooth' as const, inX: -10, inY: 0 }
	const draggedSmooth = applyAnchorHandleDrag(smoothNode, 'out', 0, 50, false)
	assert.ok(Math.abs(draggedSmooth.inX) < 1e-6)
	assert.ok(Math.abs(draggedSmooth.inY - -10) < 1e-6)

	const broken = applyAnchorHandleDrag(symNode, 'out', 15, 25, true)
	assert.equal(broken.kind, 'corner')
	assert.equal(broken.inX, -20)
	assert.equal(broken.inY, 0)

	let triSub = {
		id: 'sub-1',
		closed: true,
		nodes: [
			createCornerNode(20, 20, 'a'),
			createCornerNode(120, 20, 'b'),
			createCornerNode(70, 110, 'c')
		]
	}
	triSub = toggleNodeAnchorKind(triSub, 'b')
	assert.equal(triSub.nodes[1]!.kind, 'smooth')
	assert.ok(Math.hypot(triSub.nodes[1]!.outX, triSub.nodes[1]!.outY) > 1)
	triSub = toggleNodeAnchorKind(triSub, 'b')
	assert.equal(triSub.nodes[1]!.kind, 'corner')
	assert.equal(triSub.nodes[1]!.outX, 0)

	const curvedSub = applyCurvatureAutoHandles({
		id: 'sub-curv',
		closed: false,
		nodes: [
			{ ...createCornerNode(0, 50, 'c0'), kind: 'smooth' },
			{ ...createCornerNode(50, 0, 'c1'), kind: 'smooth' },
			{ ...createCornerNode(100, 50, 'c2'), kind: 'smooth' }
		]
	})
	assert.ok(Math.abs(curvedSub.nodes[1]!.outX) > 5)

	const inserted = insertAnchorOnSubPath(triSub, 0, 0.5)
	assert.equal(inserted.subPath.nodes.length, 4)

	const pathSpec: VectorPathSpec = { subPaths: [triSub] }
	const anchorHit = hitTestVectorPath(pathSpec, 21, 21, 5)
	assert.equal(anchorHit?.kind, 'anchor')
	const segHit = hitTestVectorPath(pathSpec, 70, 20, 5)
	assert.equal(segHit?.kind, 'segment')

	// Reframing shifts local coordinates while keeping world coordinates (layerX + node.x) invariant
	const worldBefore = triSub.nodes.map((n) => ({ wx: 50 + n.x, wy: 80 + n.y }))
	const reframed = reframeVectorPathBounds(pathSpec, 50, 80, 2)
	const worldAfter = reframed.path.subPaths[0]!.nodes.map((n) => ({
		wx: reframed.x + n.x,
		wy: reframed.y + n.y
	}))
	for (let i = 0; i < worldBefore.length; i++) {
		assert.ok(Math.abs(worldBefore[i]!.wx - worldAfter[i]!.wx) <= 1)
		assert.ok(Math.abs(worldBefore[i]!.wy - worldAfter[i]!.wy) <= 1)
	}
	assert.ok(computeVectorPathBounds(reframed.path))
})

test('vectorBoolean: executes Unite, Subtract, Intersect, and Exclude Pathfinder operations on vector layers', () => {
	const makeRectLayer = (id: string, x: number, y: number, w: number, h: number): Layer => {
		const shapeSpec = {
			kind: 'rect' as const,
			width: w,
			height: h,
			fillColor: '#c4681e',
			strokeColor: '#201815',
			strokeWidth: 2
		}
		return {
			id,
			name: id,
			kind: 'svg',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x,
			y,
			width: w,
			height: h,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.5,
			shapeSpec,
			srcDataUrl: buildVectorShapeSvgDataUrl(shapeSpec),
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		}
	}

	const back = makeRectLayer('back', 100, 100, 120, 120)
	const front = makeRectLayer('front', 160, 160, 120, 120)

	const united = computeLayersVectorBoolean([back, front], 'unite', 2)
	assert.ok(united)
	assert.ok(united.width > 170 && united.height > 170)
	// Two overlapping axis-aligned rectangles unite into an exact 8-corner L/step polygon
	assert.equal(united.path.subPaths[0]!.nodes.length, 8)
	assert.ok(united.path.subPaths[0]!.nodes.every((n) => n.kind === 'corner'))

	// Two overlapping ellipses unite into a compact curve with fitted smooth Bezier handles + sharp intersection corners
	const ellipseA: Layer = {
		...back,
		id: 'ell-a',
		shapeSpec: { ...back.shapeSpec!, kind: 'ellipse' }
	}
	const ellipseB: Layer = {
		...front,
		id: 'ell-b',
		shapeSpec: { ...front.shapeSpec!, kind: 'ellipse' }
	}
	const unitedEllipses = computeLayersVectorBoolean([ellipseA, ellipseB], 'unite', 2)
	assert.ok(unitedEllipses)
	const ellNodes = unitedEllipses.path.subPaths[0]!.nodes
	assert.ok(
		ellNodes.length <= 28,
		`Expected simplified Bezier ring <= 28 nodes, got ${ellNodes.length}`
	)
	assert.ok(ellNodes.some((n) => n.kind === 'smooth' && Math.hypot(n.outX, n.outY) > 1))

	const intersected = computeLayersVectorBoolean([back, front], 'intersect', 2)
	assert.ok(intersected)
	assert.ok(intersected.width < 80 && intersected.height < 80)

	const subtracted = computeLayersVectorBoolean([back, front], 'subtract', 2)
	assert.ok(subtracted)
	assert.ok(subtracted.path.subPaths.length >= 1)

	const excluded = computeLayersVectorBoolean([back, front], 'exclude', 2)
	assert.ok(excluded)
	assert.ok(excluded.path.subPaths.length >= 1)
})

test('selectionOps: Sobel Magnetic Edge Lasso snaps cursor onto strongest local luminance edge', () => {
	const w = 64
	const h = 64
	const rgba = new Uint8ClampedArray(w * h * 4)
	// Crisp vertical edge at x = 32 (dark left <= 31, bright right >= 32)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const idx = (y * w + x) * 4
			const v = x >= 32 ? 245 : 15
			rgba[idx] = v
			rgba[idx + 1] = v
			rgba[idx + 2] = v
			rgba[idx + 3] = 255
		}
	}

	const snapped = snapPointToLocalEdge(rgba, w, h, 27, 30, 10)
	assert.ok(Math.abs(snapped.x - 31.5) <= 1.5, `Expected x near edge 31..32, got ${snapped.x}`)

	// Uniform region far from edge leaves point unchanged
	const flat = snapPointToLocalEdge(rgba, w, h, 8, 30, 6)
	assert.deepEqual(flat, { x: 8, y: 30 })

	assert.equal(isLassoLikeShape('magnetic-lasso'), true)
	const magSel = normalizeLassoSelection(
		[
			{ x: 10, y: 10 },
			{ x: 90, y: 10 },
			{ x: 90, y: 80 }
		],
		{ shape: 'magnetic-lasso', featherPx: 2 }
	)
	assert.equal(magSel?.shape, 'magnetic-lasso')
})

test('AI Guide & container: stripAiGuideLayers excludes guides from export and .imagelab preserves path + isAiGuide', async () => {
	const doc = createCustomDocument({
		name: 'Vector & Guide Test',
		width: 512,
		height: 512,
		backgroundColor: 'transparent'
	})

	const pathSpec: VectorPathSpec = {
		subPaths: [
			{
				id: 'sub-pen',
				closed: true,
				nodes: [
					{ id: 'n1', x: 20, y: 20, inX: -10, inY: 0, outX: 10, outY: 0, kind: 'symmetric' },
					{ id: 'n2', x: 140, y: 80, inX: 0, inY: -20, outX: 0, outY: 20, kind: 'symmetric' },
					{ id: 'n3', x: 30, y: 150, inX: 0, inY: 0, outX: 0, outY: 0, kind: 'corner' }
				]
			}
		]
	}
	const shapeSpec = {
		kind: 'path' as const,
		width: 160,
		height: 170,
		fillColor: '#c4681e',
		strokeColor: '#201815',
		strokeWidth: 2,
		path: pathSpec
	}

	const vectorLayer: Layer = {
		id: 'vec-path-1',
		name: 'Bezier Curve',
		kind: 'svg',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 40,
		y: 50,
		width: 160,
		height: 170,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		shapeSpec,
		svgMarkup: buildVectorShapeSvg(shapeSpec),
		srcDataUrl: buildVectorShapeSvgDataUrl(shapeSpec),
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}

	const guideLayer: Layer = {
		id: 'guide-1',
		name: 'AI Guide 1',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 0.9,
		blendMode: 'normal',
		x: 0,
		y: 0,
		width: 512,
		height: 512,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.9,
		isAiGuide: true,
		srcDataUrl: TINY_PNG,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}

	const richDoc = {
		...doc,
		layers: [vectorLayer, guideLayer],
		selectedLayerId: 'guide-1'
	}

	const stripped = stripAiGuideLayers(richDoc)
	assert.equal(stripped.layers.length, 1)
	assert.equal(stripped.layers[0]!.id, 'vec-path-1')

	const bytes = await saveProjectContainer(richDoc)
	const unpacked = await loadProjectContainer(bytes)
	assert.equal(unpacked.layers.length, 2)
	const restoredVec = unpacked.layers.find((l) => l.id === 'vec-path-1')
	const restoredGuide = unpacked.layers.find((l) => l.id === 'guide-1')
	assert.equal(restoredVec?.shapeSpec?.kind, 'path')
	assert.equal(restoredVec?.shapeSpec?.path?.subPaths[0]?.nodes.length, 3)
	assert.equal(restoredGuide?.isAiGuide, true)
})

test('vectorPath: anchor kind conversion, handle retract/equalize, curve bending & neighbor handle visibility', () => {
	const sub = {
		id: 'sub-1',
		closed: false,
		nodes: [
			{ id: 'n0', x: 0, y: 0, inX: 0, inY: 0, outX: 20, outY: 0, kind: 'corner' as const },
			{ id: 'n1', x: 100, y: 0, inX: -30, inY: -10, outX: 10, outY: -20, kind: 'corner' as const },
			{ id: 'n2', x: 200, y: 40, inX: -20, inY: 0, outX: 0, outY: 0, kind: 'corner' as const }
		]
	}

	// Visible handles include selected node + immediate neighbors
	const vis = collectVisibleHandleNodeIds({ subPaths: [sub] }, ['n1'])
	assert.equal(vis.has('n0'), true)
	assert.equal(vis.has('n1'), true)
	assert.equal(vis.has('n2'), true)

	// Hit-test distinguishes first vs last open endpoint
	const hitStart = hitTestVectorPath({ subPaths: [sub] }, 0, 0, 6)
	assert.equal(hitStart?.kind, 'anchor')
	if (hitStart?.kind === 'anchor') {
		assert.equal(hitStart.isFirstOfOpen, true)
		assert.equal(hitStart.isLastOfOpen, false)
	}
	const hitEnd = hitTestVectorPath({ subPaths: [sub] }, 200, 40, 6)
	assert.equal(hitEnd?.kind, 'anchor')
	if (hitEnd?.kind === 'anchor') {
		assert.equal(hitEnd.isFirstOfOpen, false)
		assert.equal(hitEnd.isLastOfOpen, true)
	}

	// Set Smooth aligns in/out collinearly while preserving lengths
	const smoothed = setNodeAnchorKind(sub, 'n1', 'smooth')
	const sn1 = smoothed.nodes[1]!
	assert.equal(sn1.kind, 'smooth')
	assert.ok(Math.abs(Math.hypot(sn1.inX, sn1.inY) - Math.hypot(-30, -10)) < 1e-3)
	assert.ok(Math.abs(Math.hypot(sn1.outX, sn1.outY) - Math.hypot(10, -20)) < 1e-3)
	// Collinear opposite check: cross product ~ 0 and dot product < 0
	assert.ok(Math.abs(sn1.inX * sn1.outY - sn1.inY * sn1.outX) < 1e-3)
	assert.ok(sn1.inX * sn1.outX + sn1.inY * sn1.outY < 0)

	// Equalize (mirror out -> in) makes symmetric equal handles
	const eq = equalizeNodeHandles(sub, 'n1', 'out')
	assert.equal(eq.nodes[1]!.kind, 'symmetric')
	assert.equal(eq.nodes[1]!.inX, -10)
	assert.equal(eq.nodes[1]!.inY, 20)

	// Retract in / both
	const retIn = retractNodeHandles(eq, 'n1', 'in')
	assert.equal(retIn.nodes[1]!.inX, 0)
	assert.equal(retIn.nodes[1]!.inY, 0)
	assert.equal(retIn.nodes[1]!.outX, 10)
	const retBoth = retractNodeHandles(eq, 'n1', 'both')
	assert.equal(retBoth.nodes[1]!.kind, 'corner')
	assert.equal(retBoth.nodes[1]!.outX, 0)

	// Direct curve bending passes through the dragged target at t=0.5
	const a = createCornerNode(0, 0, 'a')
	const b = createCornerNode(100, 0, 'b')
	const bent = bendCubicSegment(a, b, 0.5, 0, -40)
	const mid = evaluateCubicSegment(bent.a, bent.b, 0.5)
	assert.ok(Math.abs(mid.x - 50) < 0.5)
	assert.ok(Math.abs(mid.y - -40) < 0.5)
})

test('vectorPath: subdivide, break, join, reverse, simplify, align & path-to-selection sampling', () => {
	const baseSpec: VectorPathSpec = {
		subPaths: [
			{
				id: 'sp-1',
				closed: true,
				nodes: [
					createCornerNode(0, 0, 'p0'),
					createCornerNode(100, 0, 'p1'),
					createCornerNode(100, 100, 'p2'),
					createCornerNode(0, 100, 'p3')
				]
			}
		]
	}

	// Subdivide selected segment p0->p1 inserts 1 midpoint
	const subd = subdivideVectorPath(baseSpec, ['p0', 'p1'])
	assert.equal(subd.subPaths[0]!.nodes.length, 5)
	assert.ok(Math.abs(subd.subPaths[0]!.nodes[1]!.x - 50) < 1e-3)

	// Simplify removes collinear midpoint
	const simp = simplifyVectorPath(subd, 2)
	assert.equal(simp.subPaths[0]!.nodes.length, 4)

	// Break closed path opens it at p1
	const broken = breakPathAtNodes(baseSpec, ['p1'])
	assert.equal(broken.subPaths.length, 1)
	assert.equal(broken.subPaths[0]!.closed, false)
	assert.equal(broken.subPaths[0]!.nodes.length, 5)

	// Break open path at interior node splits into 2 open subpaths
	const midId = broken.subPaths[0]!.nodes[2]!.id
	const splitTwo = breakPathAtNodes(broken, [midId])
	assert.equal(splitTwo.subPaths.length, 2)

	// Join endpoints across the two open subpaths re-merges them into 1 open subpath
	const endA = splitTwo.subPaths[0]!.nodes[splitTwo.subPaths[0]!.nodes.length - 1]!.id
	const startB = splitTwo.subPaths[1]!.nodes[0]!.id
	const joined = joinSelectedEndpoints(splitTwo, [endA, startB])
	assert.equal(joined.joined, true)
	assert.equal(joined.spec.subPaths.length, 1)

	// Reverse swaps handle direction and node order
	const rev = reverseVectorPath(baseSpec)
	assert.equal(rev.subPaths[0]!.nodes[0]!.id, 'p3')
	assert.equal(rev.subPaths[0]!.nodes[3]!.id, 'p0')

	// Align nodes
	const aligned = alignSelectedNodes(baseSpec, ['p0', 'p2'], 'right')
	assert.equal(aligned.subPaths[0]!.nodes[0]!.x, 100)
	assert.equal(aligned.subPaths[0]!.nodes[2]!.x, 100)

	// Auto-smooth + path-to-selection sampling
	const curved = autoSmoothSelectedNodes(baseSpec, [])
	const pts = sampleVectorPathToArtboardPoints(
		curved,
		(lx, ly) => ({ ax: lx + 10, ay: ly + 20 }),
		8
	)
	assert.ok(pts.length >= 32)
	assert.equal(pts[0]!.x, 10)
	assert.equal(pts[0]!.y, 20)

	// Path-only (Tracé) mode cancels fill & stroke cleanly in SVG output
	const pathOnlySvg = buildVectorShapeSvg({
		kind: 'path',
		width: 120,
		height: 120,
		fillColor: '#c4681e',
		fillOpacity: 0,
		strokeColor: '#ffffff',
		strokeWidth: 0,
		path: baseSpec
	})
	assert.ok(pathOnlySvg.includes('fill="none"'))
	assert.ok(pathOnlySvg.includes('stroke="none"'))
})
