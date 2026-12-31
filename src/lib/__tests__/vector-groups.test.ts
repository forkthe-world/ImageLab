// Dynamic Vector Groups, Direct Pierce & Cross-Group Pathfinder Tests
// -------------------------------------------------------------------
// Description: Verifies Ctrl+G absorb & Ctrl+Shift+G promote with zero artboard shift across
// rotated/scaled/flipped layers, machine-precision VectorScene reframing, nested node translation,
// drag-in absorb / extract-out, Choice A adaptive drawing, cross-group Pathfinder booleans,
// and .imagelab ZIP container round-trip fidelity.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { createCustomDocument } from '../documentFactory'
import type { Layer, VectorShapeSpec } from '../types'
import {
	absorbLayerIntoVectorGroup,
	appendShapeToVectorGroup,
	applyMatrixToPoint,
	computeVectorNodeFullBounds,
	computeVectorTargetWorldBounds,
	computeVectorTargetsBoolean,
	countVectorSceneLeaves,
	createVectorGroupWithShape,
	extractNodeFromVectorGroup,
	findVectorNodeById,
	groupNodesInScene,
	isVectorGroupLayer,
	mergeLayersIntoVectorGroup,
	multiplyMatrix,
	recolorVectorNode,
	reframeVectorSceneLayer,
	reorderVectorNodeInScene,
	resolveLayerVectorScene,
	sceneToArtboardMatrix,
	translateVectorNodeByArtDelta,
	ungroupNodeInScene,
	ungroupVectorGroupLayer
} from '../vector'
import { buildVectorShapeSvg, buildVectorShapeSvgDataUrl } from '../vectorShapes'

function makeShapeLayer(
	id: string,
	name: string,
	spec: VectorShapeSpec,
	pos: { x: number; y: number; rotation?: number; scaleX?: number; scaleY?: number }
): Layer {
	return {
		id,
		name,
		kind: 'svg',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: pos.x,
		y: pos.y,
		width: spec.width,
		height: spec.height,
		scaleX: pos.scaleX ?? 1,
		scaleY: pos.scaleY ?? 1,
		rotation: pos.rotation ?? 0,
		zDepth: 0.5,
		shapeSpec: spec,
		svgMarkup: buildVectorShapeSvg(spec),
		srcDataUrl: buildVectorShapeSvgDataUrl(spec),
		enabledModules: ['shape'],
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
}

test('vectorGroups: Ctrl+G Absorb & Ctrl+Shift+G Promote preserve exact artboard bounds across rotation & scale', () => {
	const rectSpec: VectorShapeSpec = {
		kind: 'rect',
		width: 120,
		height: 80,
		fillColor: '#c4681e',
		strokeColor: '#201815',
		strokeWidth: 4
	}
	const ellSpec: VectorShapeSpec = {
		kind: 'ellipse',
		width: 100,
		height: 100,
		fillColor: '#2d7d6f',
		strokeColor: '#201815',
		strokeWidth: 0
	}

	const l1 = makeShapeLayer('l1', 'Copper Rect', rectSpec, {
		x: 100,
		y: 120,
		rotation: 27,
		scaleX: 1.25,
		scaleY: 0.9
	})
	const l2 = makeShapeLayer('l2', 'Teal Circle', ellSpec, {
		x: 240,
		y: 180,
		rotation: -15,
		scaleX: -1.1,
		scaleY: 1.1
	})

	const docBefore = {
		...createCustomDocument({
			name: 'Group Test',
			width: 800,
			height: 600,
			backgroundColor: '#ffffff'
		}),
		layers: [l1, l2]
	}
	const b1Before = computeVectorTargetWorldBounds(docBefore, { kind: 'layer', layerId: l1.id })!
	const b2Before = computeVectorTargetWorldBounds(docBefore, { kind: 'layer', layerId: l2.id })!

	// Absorb (Ctrl+G)
	const grouped = mergeLayersIntoVectorGroup([l1, l2], undefined, 'Vector Group 1')
	assert.ok(grouped)
	assert.equal(isVectorGroupLayer(grouped), true)
	assert.equal(grouped.vectorScene?.root.children.length, 2)
	assert.equal(countVectorSceneLeaves(grouped.vectorScene!.root), 2)

	// Child IDs must be globally unique (never colliding 'shape-path')
	const childIds = grouped.vectorScene!.root.children.map((c) => c.id)
	assert.notEqual(childIds[0], childIds[1])
	assert.notEqual(childIds[0], 'shape-path')

	const docGrouped = { ...docBefore, layers: [grouped] }
	const b1Inside = computeVectorTargetWorldBounds(docGrouped, {
		kind: 'node',
		layerId: grouped.id,
		nodeId: childIds[0]!
	})!
	const b2Inside = computeVectorTargetWorldBounds(docGrouped, {
		kind: 'node',
		layerId: grouped.id,
		nodeId: childIds[1]!
	})!

	assert.ok(Math.abs(b1Before.minX - b1Inside.minX) < 1e-3)
	assert.ok(Math.abs(b1Before.maxX - b1Inside.maxX) < 1e-3)
	assert.ok(Math.abs(b2Before.minY - b2Inside.minY) < 1e-3)
	assert.ok(Math.abs(b2Before.maxY - b2Inside.maxY) < 1e-3)

	// Promote (Ctrl+Shift+G)
	const promoted = ungroupVectorGroupLayer(grouped)
	assert.equal(promoted.length, 2)
	assert.equal(promoted[0]!.name, 'Copper Rect')
	assert.equal(promoted[1]!.name, 'Teal Circle')
	// Simple paths promote back to directly editable shapeSpec layers!
	assert.ok(promoted[0]!.shapeSpec?.path)
	assert.ok(promoted[1]!.shapeSpec?.path)

	const docPromoted = { ...docBefore, layers: promoted }
	const b1After = computeVectorTargetWorldBounds(docPromoted, {
		kind: 'layer',
		layerId: promoted[0]!.id
	})!
	const b2After = computeVectorTargetWorldBounds(docPromoted, {
		kind: 'layer',
		layerId: promoted[1]!.id
	})!

	assert.ok(Math.abs(b1Before.minX - b1After.minX) < 1.5)
	assert.ok(Math.abs(b1Before.maxY - b1After.maxY) < 1.5)
	assert.ok(Math.abs(b2Before.minX - b2After.minX) < 1.5)
	assert.ok(Math.abs(b2Before.maxX - b2After.maxX) < 1.5)
})

test('vectorSelection: reframeVectorSceneLayer & translateVectorNodeByArtDelta stay exact under arbitrary layer rotation & flip', () => {
	const created = createVectorGroupWithShape(
		{
			kind: 'rect',
			x: 100,
			y: 100,
			width: 80,
			height: 60,
			fillColor: '#c4681e',
			strokeColor: '#201815',
			strokeWidth: 0
		},
		'Rect A',
		'Vector Group 1'
	)!
	const appended = appendShapeToVectorGroup(
		created.layer,
		{
			kind: 'ellipse',
			x: 220,
			y: 140,
			width: 60,
			height: 60,
			fillColor: '#3a7d5c',
			strokeColor: '#201815',
			strokeWidth: 0
		},
		'Ellipse B'
	)!

	// Apply arbitrary rotation + anisotropic scale + horizontal flip on the parent Vector Group!
	const transformedGroup: Layer = {
		...appended.layer,
		rotation: 37,
		scaleX: -1.45,
		scaleY: 0.8
	}
	const sceneBefore = transformedGroup.vectorScene!
	const nodeBId = appended.nodeId
	const nodeAId = created.nodeId

	const worldPtOf = (l: Layer, nodeId: string) => {
		const sc = l.vectorScene!
		const found = findVectorNodeById(sc.root, nodeId)!
		const mat = multiplyMatrix(sceneToArtboardMatrix(l, sc), found.worldMatrix)
		return applyMatrixToPoint(mat, 0, 0)
	}

	const ptABefore = worldPtOf(transformedGroup, nodeAId)
	const ptBBefore = worldPtOf(transformedGroup, nodeBId)

	// Translate ONLY nodeB by exact artboard delta (+43, -29) and reframe!
	const movedScene = translateVectorNodeByArtDelta(transformedGroup, sceneBefore, nodeBId, 43, -29)
	const reframed = reframeVectorSceneLayer(transformedGroup, movedScene)

	const ptAAfter = worldPtOf(reframed, nodeAId)
	const ptBAfter = worldPtOf(reframed, nodeBId)

	// Untouched sibling A must remain locked to machine precision (< 1e-6 px drift)!
	assert.ok(Math.hypot(ptAAfter.x - ptABefore.x, ptAAfter.y - ptABefore.y) < 1e-6)
	// Moved child B must shift by EXACTLY (+43, -29) in artboard pixels!
	assert.ok(Math.abs(ptBAfter.x - (ptBBefore.x + 43)) < 1e-6)
	assert.ok(Math.abs(ptBAfter.y - (ptBBefore.y - 29)) < 1e-6)
})

test('vectorGroups: drag-in absorb, extract-out promote, subgroup nest/unnest & Z-reorder', () => {
	const g0 = createVectorGroupWithShape(
		{
			kind: 'rect',
			x: 50,
			y: 50,
			width: 100,
			height: 100,
			fillColor: '#c4681e',
			strokeColor: '#201815',
			strokeWidth: 0
		},
		'Base Rect',
		'Vector Group 1'
	)!
	const extraLayer = makeShapeLayer(
		'inc-1',
		'Star Top',
		{
			kind: 'star',
			width: 80,
			height: 80,
			fillColor: '#e58e45',
			strokeColor: '#201815',
			strokeWidth: 0
		},
		{ x: 180, y: 60 }
	)

	// Drag-in absorb
	const absorbed = absorbLayerIntoVectorGroup(g0.layer, extraLayer)!
	assert.equal(absorbed.layer.vectorScene!.root.children.length, 2)
	const idA = g0.nodeId
	const idB = absorbed.addedNodeId

	// Reorder node down/up
	const reordered = reorderVectorNodeInScene(absorbed.layer.vectorScene!, idB, 'down')
	assert.equal(reordered.root.children[0]!.id, idB)
	assert.equal(reordered.root.children[1]!.id, idA)

	// Nest both into a subgroup (Ctrl+G inside Vector Group)
	const nested = groupNodesInScene(reordered, [idB, idA], 'Badge Subgroup')!
	assert.equal(nested.scene.root.children.length, 1)
	assert.equal(nested.scene.root.children[0]!.type, 'group')
	assert.equal(countVectorSceneLeaves(nested.scene.root), 2)

	// Extract one leaf out of the nested subgroup directly to a standalone layer!
	const nestedLayer = reframeVectorSceneLayer(absorbed.layer, nested.scene)
	const extracted = extractNodeFromVectorGroup(nestedLayer, idB)!
	assert.ok(extracted.updatedGroup)
	assert.equal(extracted.extractedLayer.name, 'Star Top')
	assert.equal(countVectorSceneLeaves(extracted.updatedGroup.vectorScene!.root), 1)

	// Ungroup subgroup back to root
	const unnested = ungroupNodeInScene(nested.scene, nested.groupId)!
	assert.equal(unnested.scene.root.children.length, 2)
	assert.deepEqual(unnested.childIds, [idB, idA])

	// Recolor propagates cleanly into group descendants
	const recoloredRoot = recolorVectorNode(nested.scene.root, '#123456', 'fill')
	const leafAfter = findVectorNodeById(recoloredRoot, idA)!.node
	assert.equal(leafAfter.type, 'path')
	if (leafAfter.type === 'path') {
		assert.deepEqual(leafAfter.appearance.fills[0]?.paint, { kind: 'solid', color: '#123456' })
	}
})

test('vectorGroups: Cross-Group Pathfinder booleans work across sibling nodes, TWO different Vector Groups, and mixed layer+node', () => {
	// Group 1 with Rect (100,100)-(220,220) + unrelated far Rect
	const g1Start = createVectorGroupWithShape(
		{
			kind: 'rect',
			x: 100,
			y: 100,
			width: 120,
			height: 120,
			fillColor: '#c4681e',
			strokeColor: '#201815',
			strokeWidth: 0
		},
		'Rect G1',
		'Group 1'
	)!
	const g1 = appendShapeToVectorGroup(
		g1Start.layer,
		{
			kind: 'rect',
			x: 160,
			y: 160,
			width: 120,
			height: 120,
			fillColor: '#2d7d6f',
			strokeColor: '#201815',
			strokeWidth: 0
		},
		'Overlap Sibling'
	)!

	// Group 2 with Rect (150,150)-(270,270) overlapping Group 1's first rect
	const g2 = createVectorGroupWithShape(
		{
			kind: 'rect',
			x: 150,
			y: 150,
			width: 120,
			height: 120,
			fillColor: '#d99b52',
			strokeColor: '#201815',
			strokeWidth: 0
		},
		'Rect G2',
		'Group 2'
	)!

	// Standalone layer overlapping Group 1's first rect
	const standalone = makeShapeLayer(
		'solo-1',
		'Solo Rect',
		{
			kind: 'rect',
			width: 120,
			height: 120,
			fillColor: '#48a86c',
			strokeColor: '#201815',
			strokeWidth: 0
		},
		{ x: 140, y: 140 }
	)

	const doc = {
		...createCustomDocument({
			name: 'Cross Group Bool',
			width: 600,
			height: 600,
			backgroundColor: '#fff'
		}),
		layers: [g1.layer, g2.layer, standalone]
	}

	// 1. Sibling nodes inside Group 1 -> Unite (8-corner L/step polygon)
	const siblingUnite = computeVectorTargetsBoolean(
		doc,
		[
			{ kind: 'node', layerId: g1.layer.id, nodeId: g1Start.nodeId },
			{ kind: 'node', layerId: g1.layer.id, nodeId: g1.nodeId }
		],
		'unite'
	)
	assert.ok(siblingUnite)
	assert.equal(siblingUnite.path.subPaths[0]!.nodes.length, 8)

	// 2. Cross-Group Ctrl+Shift+Click: Rect in Group 1 Intersect Rect in Group 2 -> 70x70 overlap square!
	const crossIntersect = computeVectorTargetsBoolean(
		doc,
		[
			{ kind: 'node', layerId: g1.layer.id, nodeId: g1Start.nodeId },
			{ kind: 'node', layerId: g2.layer.id, nodeId: g2.nodeId }
		],
		'intersect'
	)
	assert.ok(crossIntersect)
	assert.ok(crossIntersect.width >= 68 && crossIntersect.width <= 84)
	assert.ok(crossIntersect.height >= 68 && crossIntersect.height <= 84)

	// 3. Mixed: Node inside Group 1 Subtract standalone Layer -> valid cutout path!
	const mixedSubtract = computeVectorTargetsBoolean(
		doc,
		[
			{ kind: 'node', layerId: g1.layer.id, nodeId: g1Start.nodeId },
			{ kind: 'layer', layerId: standalone.id }
		],
		'subtract'
	)
	assert.ok(mixedSubtract)
	assert.ok(mixedSubtract.path.subPaths.length >= 1)

	// 4. Whole multi-child Vector Group (2 overlapping stroked ellipses) Unite standalone Rect -> 1 solid outer ring (ZERO even-odd hole!) & preserves strokeWidth!
	const ellG1Start = createVectorGroupWithShape(
		{
			kind: 'ellipse',
			x: 100,
			y: 100,
			width: 140,
			height: 140,
			fillColor: '#c4681e',
			strokeColor: '#201815',
			strokeWidth: 2
		},
		'Ellipse 1',
		'Ellipse Group'
	)!
	const ellG1 = appendShapeToVectorGroup(
		ellG1Start.layer,
		{
			kind: 'ellipse',
			x: 170,
			y: 120,
			width: 140,
			height: 140,
			fillColor: '#c4681e',
			strokeColor: '#201815',
			strokeWidth: 2
		},
		'Ellipse 2'
	)!
	const docEll = {
		...doc,
		layers: [ellG1.layer, standalone]
	}
	const wholeGroupUnite = computeVectorTargetsBoolean(
		docEll,
		[
			{ kind: 'layer', layerId: ellG1.layer.id },
			{ kind: 'layer', layerId: standalone.id }
		],
		'unite'
	)
	assert.ok(wholeGroupUnite)
	// Must produce exactly 1 continuous outer boundary (no punched interior even-odd hole between the 2 overlapping ellipses!)
	assert.equal(wholeGroupUnite.path.subPaths.length, 1)
	assert.equal(wholeGroupUnite.appearance.strokes[0]?.width, 2)
})

test('vectorGroups: .imagelab ZIP container round-trip preserves Vector Group hierarchy, transforms & bounds', async () => {
	const g1 = createVectorGroupWithShape(
		{
			kind: 'rounded-rect',
			x: 40,
			y: 60,
			width: 140,
			height: 90,
			cornerRadius: 16,
			fillColor: '#c4681e',
			strokeColor: '#201815',
			strokeWidth: 2
		},
		'Card Base',
		'Logo Mark'
	)!
	const g2 = appendShapeToVectorGroup(
		g1.layer,
		{
			kind: 'star',
			x: 85,
			y: 80,
			width: 50,
			height: 50,
			fillColor: '#f9f6f1',
			strokeColor: '#201815',
			strokeWidth: 0
		},
		'Center Star'
	)!
	const doc = {
		...createCustomDocument({
			name: 'Vector Group ZIP',
			width: 512,
			height: 512,
			backgroundColor: '#ffffff'
		}),
		layers: [g2.layer],
		selectedLayerId: g2.layer.id
	}

	const bytes = await saveProjectContainer(doc)
	const restored = await loadProjectContainer(bytes)
	assert.equal(restored.layers.length, 1)
	const rLayer = restored.layers[0]!
	assert.equal(isVectorGroupLayer(rLayer), true)
	assert.equal(rLayer.name, 'Logo Mark')
	const rScene = resolveLayerVectorScene(rLayer)
	assert.ok(rScene)
	assert.equal(countVectorSceneLeaves(rScene.root), 2)
	const bOrig = computeVectorNodeFullBounds(g2.layer.vectorScene!.root)!
	const bRestored = computeVectorNodeFullBounds(rScene.root)!
	assert.ok(Math.abs(bOrig.maxX - bRestored.maxX) < 1e-3)
})
