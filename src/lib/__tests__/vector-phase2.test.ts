// Phase 2 Illustrator-Class Vector Engine Unit Tests
// --------------------------------------------------
// Description: Verifies Schneider smooth cubic refitting on booleans (<16 nodes on 2 circles,
// exact 8 corners on 2 rects), planar half-edge arrangement + all 6 advanced Pathfinder ops
// (Divide/Trim/Merge/Crop/Outline/Minus Back), Shape Builder cell merge/erase, Live Compound
// Shapes + Expand, Live Corners (Round/Inverted/Chamfer + clamping), Pencil/Smooth/Path Eraser,
// Scissors & Knife slicing, Average/Grid/CleanUp, Smart Vector Snapping, Compound Path (Ctrl+8),
// Vector Clipping Mask (Ctrl+7), and Per-Layer Vector Mask .imagelab ZIP round-trip.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { createCustomDocument } from '../documentFactory'
import type { Layer, VectorPathSpec, VectorShapeSpec } from '../types'
import {
	addMidpointAnchorsToPath,
	applyCornerRadiiToPath,
	applyShapeBuilderToArrangement,
	averageSelectedNodes,
	buildPlanarArrangement,
	cleanupVectorPath,
	computeAdvancedPathfinder,
	computeCornerWidgets,
	createCompoundShapeGroupLayer,
	createDefaultVectorMaskPath,
	cycleCornerStyle,
	erasePathAlongStroke,
	expandCompoundShapeLayer,
	extractDocumentArrangementInputs,
	fitPencilStrokeToPath,
	hitTestArrangementCell,
	isLayerCrispVectorOrText,
	makeCompoundPathFromLayers,
	makeVectorClippingGroupFromLayers,
	releaseCompoundPathLayer,
	releaseVectorClippingGroupLayer,
	serializeVectorSceneToSvg,
	sliceShapesWithKnifePolyline,
	smoothPathAlongStroke,
	snapVectorArtPoint,
	splitBoundsIntoGridNodes,
	splitPathWithScissors,
	updateCornerRadiusList
} from '../vector'
import { computeLayersVectorBoolean } from '../vectorBoolean'
import { convertShapeSpecToPath, createCornerNode, isCurvedSegment } from '../vectorPath'
import { buildVectorShapeSvg } from '../vectorShapes'

function makeShapeLayer(
	id: string,
	name: string,
	kind: VectorShapeSpec['kind'],
	x: number,
	y: number,
	width: number,
	height: number,
	fillColor = '#c4681e',
	strokeWidth = 2
): Layer {
	const shapeSpec: VectorShapeSpec = {
		kind,
		width,
		height,
		fillColor,
		fillOpacity: 1,
		strokeColor: '#201815',
		strokeWidth,
		sides: kind === 'star' ? 5 : 6
	}
	const svgMarkup = buildVectorShapeSvg(shapeSpec)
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
		shapeSpec,
		svgMarkup,
		srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`,
		enabledModules: ['shape'],
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
}

test('FT-9.2.1.5 Schneider cubic refit: 2 united circles produce < 16 smooth curved nodes, 2 rects keep exact 8 corners', () => {
	const c1 = makeShapeLayer('c1', 'Circle 1', 'ellipse', 100, 100, 160, 160, '#c4681e')
	const c2 = makeShapeLayer('c2', 'Circle 2', 'ellipse', 190, 100, 160, 160, '#2a6f97')
	const unitedCircles = computeLayersVectorBoolean([c1, c2], 'unite', 2)
	assert.ok(unitedCircles)
	assert.equal(unitedCircles.path.subPaths.length, 1)
	const nodes = unitedCircles.path.subPaths[0]!.nodes
	assert.ok(
		nodes.length >= 4 && nodes.length < 16,
		`Expected <16 fitted nodes, got ${nodes.length}`
	)
	const curvedSegs = nodes.filter((a, i) =>
		isCurvedSegment(a, nodes[(i + 1) % nodes.length]!)
	).length
	assert.ok(curvedSegs >= 2, `Expected true cubic Bézier segments, got ${curvedSegs}`)

	const r1 = makeShapeLayer('r1', 'Rect 1', 'rect', 100, 100, 140, 140, '#c4681e')
	const r2 = makeShapeLayer('r2', 'Rect 2', 'rect', 170, 150, 140, 140, '#2a6f97')
	const unitedRects = computeLayersVectorBoolean([r1, r2], 'unite', 2)
	assert.ok(unitedRects)
	assert.equal(unitedRects.path.subPaths[0]!.nodes.length, 8)
})

test('FT-9.2.1.3 & FT-9.2.1.4 Planar Arrangement + 6 Advanced Pathfinder ops (Divide, Trim, Merge, Crop, Outline, Minus Back)', () => {
	const doc = createCustomDocument({
		name: 'Pathfinder Test',
		width: 600,
		height: 400,
		backgroundColor: '#ffffff'
	})
	const c1 = makeShapeLayer('c1', 'Circle A', 'ellipse', 100, 100, 160, 160, '#c4681e')
	const c2 = makeShapeLayer('c2', 'Circle B', 'ellipse', 180, 100, 160, 160, '#2a6f97')
	const c3 = makeShapeLayer('c3', 'Circle C', 'ellipse', 260, 100, 160, 160, '#2a6f97')
	doc.layers = [c1, c2, c3]

	const twoInputs = extractDocumentArrangementInputs(doc, [
		{ kind: 'layer', layerId: 'c1' },
		{ kind: 'layer', layerId: 'c2' }
	])
	assert.equal(twoInputs.length, 2)

	// Divide 2 overlapping circles -> exactly 3 pieces (left crescent, center lens, right crescent)
	const divided = computeAdvancedPathfinder(twoInputs, 'divide')
	assert.equal(divided.length, 3, `Expected 3 pieces from Divide, got ${divided.length}`)

	// Trim -> 2 non-overlapping pieces (top intact + rear clipped)
	const trimmed = computeAdvancedPathfinder(twoInputs, 'trim')
	assert.equal(trimmed.length, 2)

	// Merge on [orange, blue, blue] -> 2 merged pieces (1 orange + 1 united blue!)
	const threeInputs = extractDocumentArrangementInputs(doc, [
		{ kind: 'layer', layerId: 'c1' },
		{ kind: 'layer', layerId: 'c2' },
		{ kind: 'layer', layerId: 'c3' }
	])
	const merged = computeAdvancedPathfinder(threeInputs, 'merge')
	assert.equal(
		merged.length,
		2,
		`Expected Merge to unite adjacent same-fill circles into 2 pieces, got ${merged.length}`
	)

	// Crop -> only the overlapping interior inside top shape
	const cropped = computeAdvancedPathfinder(twoInputs, 'crop')
	assert.equal(cropped.length, 1)

	// Outline -> stroke-only segments with zero fills
	const outlined = computeAdvancedPathfinder(twoInputs, 'outline')
	assert.ok(outlined.length >= 2)
	assert.equal(outlined[0]!.appearance.fills.length, 0)
	assert.ok(outlined[0]!.appearance.strokes.length >= 1)

	// Minus Back -> top shape minus bottom shape = 1 right crescent piece
	const minusBack = computeAdvancedPathfinder(twoInputs, 'minus-back')
	assert.equal(minusBack.length, 1)
	assert.ok(minusBack[0]!.x > 160)
})

test('FT-9.2.1.1 Shape Builder: cell hit-test, drag merge & Alt erase', () => {
	const doc = createCustomDocument({
		name: 'Shape Builder',
		width: 600,
		height: 400,
		backgroundColor: '#ffffff'
	})
	const c1 = makeShapeLayer('c1', 'Left', 'ellipse', 100, 100, 160, 160, '#c4681e')
	const c2 = makeShapeLayer('c2', 'Right', 'ellipse', 180, 100, 160, 160, '#2a6f97')
	doc.layers = [c1, c2]

	const inputs = extractDocumentArrangementInputs(doc, [
		{ kind: 'layer', layerId: 'c1' },
		{ kind: 'layer', layerId: 'c2' }
	])
	const arr = buildPlanarArrangement(inputs)
	assert.equal(arr.cells.length, 3)

	const leftCell = hitTestArrangementCell(arr, 130, 180)
	const midCell = hitTestArrangementCell(arr, 220, 180)
	const rightCell = hitTestArrangementCell(arr, 310, 180)
	assert.ok(leftCell && midCell && rightCell)
	assert.notEqual(leftCell.id, midCell.id)
	assert.notEqual(midCell.id, rightCell.id)

	// Drag merge left + mid -> leaves 2 pieces (1 merged + 1 untouched right crescent)
	const mergedPieces = applyShapeBuilderToArrangement(arr, [leftCell.id, midCell.id], [])
	assert.equal(mergedPieces.length, 2)

	// Alt-erase center lens -> leaves 2 untouched crescents
	const erasedPieces = applyShapeBuilderToArrangement(arr, [], [midCell.id])
	assert.equal(erasedPieces.length, 2)
})

test('FT-9.2.1.2 Non-destructive Compound Shapes (Alt+Click) + Expand', () => {
	const r1 = makeShapeLayer('r1', 'Base Rect', 'rect', 100, 100, 200, 200, '#c4681e')
	const c1 = makeShapeLayer('c1', 'Cut Circle', 'ellipse', 160, 160, 100, 100, '#201815')
	const compound = createCompoundShapeGroupLayer(
		[r1, c1],
		undefined,
		'subtract',
		'Subtract (Compound)'
	)
	assert.ok(compound && compound.vectorScene)
	assert.equal(compound.vectorScene.root.compoundOp, 'subtract')
	assert.equal(compound.vectorScene.root.children.length, 2)

	const expanded = expandCompoundShapeLayer(compound)
	assert.ok(expanded)
	assert.equal(expanded.vectorScene, undefined)
	assert.ok(expanded.shapeSpec?.path && expanded.shapeSpec.path.subPaths.length >= 1)
})

test('FT-9.2.2.1 Live Corners: Round, Inverted-Round, Chamfer, edge clamping & non-destructive reversibility', () => {
	const rectSpec = convertShapeSpecToPath({
		kind: 'rect',
		width: 200,
		height: 120,
		fillColor: '#c4681e',
		strokeColor: '#201815',
		strokeWidth: 2
	})
	const widgets = computeCornerWidgets(rectSpec)
	assert.equal(widgets.length, 4)
	assert.equal(cycleCornerStyle('round'), 'inverted-round')
	assert.equal(cycleCornerStyle('inverted-round'), 'chamfer')
	assert.equal(cycleCornerStyle('chamfer'), 'round')

	// Single-corner Round fillet
	const oneId = widgets[0]!.nodeId
	const oneRound = updateCornerRadiusList([], [oneId], 24, 'round')
	const filletedOne = applyCornerRadiiToPath(rectSpec, oneRound)
	assert.equal(filletedOne.subPaths[0]!.nodes.length, 5) // 1 corner split into 2 arc endpoints + 3 straight corners

	// All corners huge radius -> strictly clamped, zero crossover, works in chamfer & inverted-round
	const allIds = widgets.map((w) => w.nodeId)
	const chamfered = applyCornerRadiiToPath(
		rectSpec,
		updateCornerRadiusList([], allIds, 999, 'chamfer')
	)
	assert.equal(chamfered.subPaths[0]!.nodes.length, 8)
	const inverted = applyCornerRadiiToPath(
		rectSpec,
		updateCornerRadiusList([], allIds, 20, 'inverted-round')
	)
	assert.equal(inverted.subPaths[0]!.nodes.length, 8)
	// Reversible to R = 0
	const restored = applyCornerRadiiToPath(
		rectSpec,
		updateCornerRadiusList(oneRound, allIds, 0, 'round')
	)
	assert.equal(restored.subPaths[0]!.nodes.length, 4)
})

test('FT-9.2.2.2 & FT-9.2.2.3 Pencil, Smooth, Path Eraser, Scissors & Knife', () => {
	// Pencil: dense noisy sine wave -> minimal cubic Bézier
	const wavePts = Array.from({ length: 40 }, (_, i) => ({
		x: i * 8,
		y: 100 + Math.sin(i * 0.35) * 28 + (i % 2 === 0 ? 1.5 : -1.5)
	}))
	const pencilPath = fitPencilStrokeToPath(wavePts, 3.0, 14)
	assert.ok(pencilPath && pencilPath.subPaths[0]!.nodes.length < 18)
	assert.equal(pencilPath.subPaths[0]!.closed, false)

	// Pencil auto-close when ending near start
	const loopPts = Array.from({ length: 24 }, (_, i) => {
		const a = (i / 23) * Math.PI * 2
		return { x: 120 + Math.cos(a) * 60, y: 120 + Math.sin(a) * 60 }
	})
	const closedLoop = fitPencilStrokeToPath(loopPts, 2.5, 16)
	assert.ok(closedLoop && closedLoop.subPaths[0]!.closed)

	// Smooth tool relaxes jittery middle nodes while leaving far nodes untouched
	const jagged: VectorPathSpec = {
		subPaths: [
			{
				id: 'jag',
				closed: false,
				nodes: [
					createCornerNode(0, 100, 'n0'),
					createCornerNode(40, 100, 'n1'),
					createCornerNode(60, 82, 'n2'),
					createCornerNode(80, 118, 'n3'),
					createCornerNode(100, 100, 'n4'),
					createCornerNode(300, 100, 'n5')
				]
			}
		]
	}
	const smoothed = smoothPathAlongStroke(
		jagged,
		[
			{ x: 60, y: 100 },
			{ x: 80, y: 100 }
		],
		28,
		0.7
	)
	assert.equal(smoothed.changed, true)
	const untouchedEnd = smoothed.spec.subPaths[0]!.nodes.find((n) => n.id === 'n5')
	assert.equal(untouchedEnd?.x, 300)
	assert.equal(untouchedEnd?.y, 100)

	// Path Eraser splits middle section cleanly into 2 open subpaths
	const lineSpec: VectorPathSpec = {
		subPaths: [
			{ id: 'l', closed: false, nodes: [createCornerNode(0, 50), createCornerNode(200, 50)] }
		]
	}
	const erased = erasePathAlongStroke(
		lineSpec,
		[
			{ x: 100, y: 40 },
			{ x: 100, y: 60 }
		],
		16
	)
	assert.equal(erased.changed, true)
	assert.equal(erased.spec.subPaths.length, 2)

	// Scissors: click 1 opens closed circle, click 2 splits into 2 open arcs!
	const circlePath = convertShapeSpecToPath({
		kind: 'ellipse',
		width: 160,
		height: 160,
		fillColor: 'none',
		strokeColor: '#201815',
		strokeWidth: 2
	})
	const topNode = circlePath.subPaths[0]!.nodes[0]!
	const botNode = circlePath.subPaths[0]!.nodes[2]!
	const cut1 = splitPathWithScissors(circlePath, topNode.x, topNode.y, 10)
	assert.equal(cut1.split, true)
	assert.equal(cut1.spec.subPaths.length, 1)
	assert.equal(cut1.spec.subPaths[0]!.closed, false)

	const cut2 = splitPathWithScissors(cut1.spec, botNode.x, botNode.y, 10)
	assert.equal(cut2.split, true)
	assert.equal(cut2.spec.subPaths.length, 2)

	// Knife: S-curve through closed square creates 2 independent closed halves!
	const doc = createCustomDocument({
		name: 'Knife',
		width: 400,
		height: 400,
		backgroundColor: '#ffffff'
	})
	doc.layers = [makeShapeLayer('sq', 'Square', 'rect', 100, 100, 160, 160)]
	const inputs = extractDocumentArrangementInputs(doc, [{ kind: 'layer', layerId: 'sq' }])
	const sliced = sliceShapesWithKnifePolyline(inputs, [
		{ x: 80, y: 180 },
		{ x: 150, y: 150 },
		{ x: 210, y: 210 },
		{ x: 290, y: 180 }
	])
	assert.equal(sliced.length, 2, `Expected 2 closed Knife halves, got ${sliced.length}`)
})

test('FT-9.2.2.4 & FT-9.2.2.5 Average, Add Anchors, Split Grid, Clean Up & Smart Vector Snapping', () => {
	const path: VectorPathSpec = {
		subPaths: [
			{
				id: 'sp1',
				closed: false,
				nodes: [
					createCornerNode(10, 20, 'a'),
					createCornerNode(50, 80, 'b'),
					createCornerNode(50, 80, 'b-dup')
				]
			},
			{
				id: 'stray',
				closed: false,
				nodes: [createCornerNode(99, 99, 'lone')]
			}
		]
	}

	const cleaned = cleanupVectorPath(path)
	assert.equal(cleaned.removedStraySubPaths, 1)
	assert.equal(cleaned.removedDuplicateNodes, 1)
	assert.equal(cleaned.spec.subPaths.length, 1)
	assert.equal(cleaned.spec.subPaths[0]!.nodes.length, 2)

	const subdivided = addMidpointAnchorsToPath(cleaned.spec)
	assert.equal(subdivided.subPaths[0]!.nodes.length, 3)

	const avg = averageSelectedNodes(cleaned.spec, ['a', 'b'], 'both')
	assert.equal(avg.count, 2)
	assert.equal(avg.spec.subPaths[0]!.nodes[0]!.x, 30)
	assert.equal(avg.spec.subPaths[0]!.nodes[0]!.y, 50)
	assert.equal(avg.spec.subPaths[0]!.nodes[1]!.x, 30)

	const gridNodes = splitBoundsIntoGridNodes({ minX: 0, minY: 0, maxX: 320, maxY: 210 }, 2, 3, 10, {
		fills: [],
		strokes: []
	})
	assert.equal(gridNodes.length, 6)

	// Smart Vector Snapping: exact anchor & midpoint snapping
	const doc = createCustomDocument({
		name: 'Snap',
		width: 500,
		height: 500,
		backgroundColor: '#ffffff'
	})
	doc.layers = [makeShapeLayer('r', 'Rect', 'rect', 100, 100, 100, 100)]
	const anchorSnap = snapVectorArtPoint(doc, 104, 103, { toleranceArtPx: 8 })
	assert.ok(anchorSnap && anchorSnap.kind === 'anchor')
	const midSnap = snapVectorArtPoint(doc, 150, 104, { toleranceArtPx: 8 })
	assert.ok(midSnap && midSnap.kind === 'midpoint')
})

test('FT-9.2.3.1..FT-9.2.3.3 Compound Path (Ctrl+8), Clipping Mask (Ctrl+7), Vector Mask & .imagelab ZIP round-trip', async () => {
	// 1. Compound Path (Ctrl+8) + Release
	const outer = makeShapeLayer('o', 'Outer', 'ellipse', 50, 50, 200, 200, '#c4681e')
	const inner = makeShapeLayer('i', 'Inner', 'ellipse', 100, 100, 100, 100, '#201815')
	const cmpPath = makeCompoundPathFromLayers([outer, inner], undefined, 'Donut')
	assert.ok(cmpPath?.shapeSpec?.path)
	assert.equal(cmpPath.shapeSpec.path.fillRule, 'evenodd')
	assert.equal(cmpPath.shapeSpec.path.subPaths.length, 2)
	const releasedPaths = releaseCompoundPathLayer(cmpPath)
	assert.equal(releasedPaths.length, 2)

	// 2. Vector Clipping Group (Ctrl+7) + Release
	const clipGroup = makeVectorClippingGroupFromLayers([outer, inner], undefined, 'Clip Group')
	assert.ok(clipGroup?.vectorScene?.root.isClippingGroup)
	assert.equal(clipGroup.vectorScene.root.children.length, 2)
	const releasedClip = releaseVectorClippingGroupLayer(clipGroup)
	assert.equal(releasedClip.length, 2)

	// 3. Per-Layer Vector Mask on raster photo layer + lossless .imagelab ZIP round-trip!
	const doc = createCustomDocument({
		name: 'Phase2 Container',
		width: 512,
		height: 512,
		backgroundColor: '#f9f6f1'
	})
	const maskPath = createDefaultVectorMaskPath(512, 512, 'circle')
	const photoLayer: Layer = {
		id: 'photo-1',
		name: 'Photo',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 0,
		y: 0,
		width: 512,
		height: 512,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		srcDataUrl:
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
		maskInverted: false,
		maskFeather: 0,
		vectorMask: maskPath,
		vectorMaskInverted: true,
		vectorMaskFeather: 8.5,
		vectorMaskDisabled: false,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
	assert.equal(isLayerCrispVectorOrText(photoLayer), true)
	doc.layers = [photoLayer, clipGroup]

	const zipBytes = await saveProjectContainer(doc)
	const loaded = await loadProjectContainer(zipBytes)
	const loadedPhoto = loaded.layers.find((l) => l.id === 'photo-1')
	assert.ok(loadedPhoto?.vectorMask)
	assert.equal(loadedPhoto.vectorMask.subPaths.length, 1)
	assert.equal(loadedPhoto.vectorMaskInverted, true)
	assert.equal(loadedPhoto.vectorMaskFeather, 8.5)
	assert.equal(loadedPhoto.vectorMaskDisabled, false)
	const loadedClip = loaded.layers.find((l) => l.id === clipGroup.id)
	assert.equal(loadedClip?.vectorScene?.root.isClippingGroup, true)

	// 4. SVG serialization of Vector Clipping Group & Live Compound Shape emits real <clipPath> and evaluated boolean!
	const clipSvg = serializeVectorSceneToSvg(clipGroup.vectorScene!)
	assert.match(clipSvg, /<clipPath id="/)
	assert.match(clipSvg, /clip-path="url\(#/)
	const cmpGroup = createCompoundShapeGroupLayer([outer, inner], undefined, 'subtract', 'Cmp Sub')
	assert.ok(cmpGroup?.vectorScene)
	const cmpSvg = serializeVectorSceneToSvg(cmpGroup.vectorScene)
	const pathTagCount = (cmpSvg.match(/<path /g) ?? []).length
	assert.equal(pathTagCount, 1, 'Compound Shape SVG should emit a single evaluated boolean <path>')

	// 5. Large 500px overlapping ellipses unite cleanly into < 16 smooth anchor nodes
	const bigC1 = makeShapeLayer('bc1', 'Big Circle 1', 'ellipse', 80, 120, 320, 320, '#c4681e')
	const bigC2 = makeShapeLayer('bc2', 'Big Circle 2', 'ellipse', 260, 120, 320, 320, '#2a6f97')
	const bigUnite = computeLayersVectorBoolean([bigC1, bigC2], 'unite')
	assert.ok(bigUnite)
	const bigNodeCount = bigUnite.path.subPaths[0]!.nodes.length
	assert.ok(
		bigNodeCount >= 4 && bigNodeCount < 16,
		`Expected < 16 smooth anchor nodes for large circle union, got ${bigNodeCount}`
	)
})
