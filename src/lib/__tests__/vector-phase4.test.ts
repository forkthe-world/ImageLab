import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { createCustomDocument } from '../documentFactory'
import type { Layer, VectorPathSpec, VectorShapeSpec } from '../types'
import { convertShapeSpecToPath } from '../vectorPath'
import {
	addFreeformStop,
	applyEnvelopeToPath,
	applyTransformEachToLayer,
	buildLivePaintArrangement,
	buildVectorPathFromLivePaintFace,
	computePathTightBounds,
	computeRepeatExpandedBounds,
	computeVectorSceneBleed,
	createDefaultBlendSpineFromNodes,
	createDefaultFreeformGradient,
	createDefaultVectorEnvelope,
	createDefaultVectorRepeat,
	createGradientMeshForBounds,
	evaluateCoonsPatchPoint,
	evaluateCoonsPatchRgba,
	evaluateFreeformGradientAt,
	evaluateRepeatTransforms,
	evaluateVectorBlendGroup,
	expandGradientStopsWithMidpoints,
	expandRepeatNodeToGroup,
	expandVectorBlendGroup,
	getMeshVertex,
	hitTestLivePaintFace,
	IDENTITY_MATRIX,
	insertMeshIntersectionAt,
	moveMeshVertex,
	moveMeshVertexTangent,
	reverseBlendSpine,
	serializeVectorSceneToSvg,
	setMeshVertexColor,
	shapeSpecToVectorScene,
	VECTOR_WARP_PRESETS,
	type VectorGroupNode,
	type VectorPathNode,
	type VectorScene
} from '../vector'

function makeTestVectorLayer(
	id: string,
	name: string,
	spec: VectorShapeSpec,
	x = 80,
	y = 80
): Layer {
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
		width: spec.width,
		height: spec.height,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		shapeSpec: spec,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
}

test('FT-9.4.1.1 Midpoint-biased gradient stops & elliptical radial focal SVG export', () => {
	const stops = [
		{ offset: 0, color: '#c4681e', midpoint: 0.25 },
		{ offset: 1, color: '#f4efe8' }
	]
	const expanded = expandGradientStopsWithMidpoints(stops)
	assert.ok(expanded.length > 5, 'Biased midpoint 0.25 must insert smooth intermediate stops')
	assert.equal(expanded[0]!.offset, 0)
	assert.equal(expanded[expanded.length - 1]!.offset, 1)

	// Radial gradient with off-center focal point + elliptical aspect ratio exports gradientTransform + fx/fy
	const ellipseSpec: VectorShapeSpec = {
		kind: 'ellipse',
		width: 240,
		height: 240,
		fillColor: '#c4681e',
		strokeColor: 'none',
		strokeWidth: 0,
		appearance: {
			fills: [
				{
					id: 'f1',
					visible: true,
					opacity: 1,
					blendMode: 'normal',
					paint: {
						kind: 'radial-gradient',
						cx: 0.5,
						cy: 0.5,
						r: 0.5,
						fx: 0.3,
						fy: 0.28,
						aspectRatio: 0.6,
						angleDeg: 25,
						units: 'objectBoundingBox',
						stops
					}
				}
			],
			strokes: []
		}
	}
	const svg = serializeVectorSceneToSvg(shapeSpecToVectorScene(ellipseSpec))
	assert.match(svg, /<radialGradient[^>]*fx="30%"[^>]*fy="28%"/)
	assert.match(svg, /gradientTransform="matrix\(/)
})

test('FT-9.4.1.2 Gradient Mesh: Coons patch creation, de Casteljau line split, vertex color & tangent bend', () => {
	const bounds = { minX: 0, minY: 0, maxX: 200, maxY: 160 }
	const mesh0 = createGradientMeshForBounds(bounds, 2, 2, '#b93829')
	assert.equal(mesh0.rows, 3)
	assert.equal(mesh0.cols, 3)
	assert.equal(mesh0.vertices.length, 9)

	// Click inside patch -> inserts a new row + column cleanly without distorting corners
	const inserted = insertMeshIntersectionAt(mesh0, 140, 110)
	assert.equal(inserted.mesh.rows, 4)
	assert.equal(inserted.mesh.cols, 4)
	assert.equal(inserted.mesh.vertices.length, 16)

	// Recolor new interior vertex and pull its tangent handle
	let mesh = setMeshVertexColor(inserted.mesh, inserted.vertexId, '#f7e58b')
	mesh = moveMeshVertex(mesh, inserted.vertexId, 145, 105)
	mesh = moveMeshVertexTangent(mesh, inserted.vertexId, 'right', 42, -18)
	const v = mesh.vertices.find((it) => it.id === inserted.vertexId)!
	assert.equal(v.color, '#f7e58b')
	assert.equal(v.x, 145)
	assert.equal(v.tRightX, 42)

	// Coons patch point & color evaluation remain C1 smooth and finite across (0..1)^2
	const v00 = getMeshVertex(mesh, 1, 1)
	const v10 = getMeshVertex(mesh, 1, 2)
	const v01 = getMeshVertex(mesh, 2, 1)
	const v11 = getMeshVertex(mesh, 2, 2)
	const midPt = evaluateCoonsPatchPoint(v00, v10, v01, v11, 0.5, 0.5)
	assert.ok(Number.isFinite(midPt.x) && Number.isFinite(midPt.y))
	const midRgba = evaluateCoonsPatchRgba(
		[185, 56, 41, 1],
		[247, 229, 139, 1],
		[185, 56, 41, 1],
		[185, 56, 41, 1],
		0.5,
		0.5
	)
	assert.ok(midRgba[0] > 190 && midRgba[1] > 80)
})

test('FT-9.4.1.3 Freeform Gradient: organic point placement, spread weighting & smooth evaluation', () => {
	const ff0 = createDefaultFreeformGradient('#c4681e', '#f4efe8')
	assert.equal(ff0.points.length, 4)
	const { paint: ff1, stopId } = addFreeformStop(ff0, 0.5, 0.5, '#1e7a5e', 1.8)
	assert.equal(ff1.points.length, 5)
	assert.ok(stopId)

	// Near the added teal center point, green dominates; near top-left copper point, red dominates
	const centerCol = evaluateFreeformGradientAt(ff1, 0.5, 0.5)
	const cornerCol = evaluateFreeformGradientAt(ff1, 0.22, 0.24)
	assert.ok(centerCol[1] > centerCol[0], 'Center freeform sample should reflect teal point')
	assert.ok(
		cornerCol[0] > cornerCol[2],
		'Top-left freeform sample should reflect warm copper point'
	)
})

test('FT-9.4.2.1 Live Blend: 12 steps circle->star morph, curved spine, reverse spine & expand', () => {
	const circleSpec: VectorShapeSpec = {
		kind: 'ellipse',
		width: 60,
		height: 60,
		fillColor: '#c4681e',
		strokeColor: '#201815',
		strokeWidth: 2
	}
	const starSpec: VectorShapeSpec = {
		kind: 'star',
		sides: 5,
		width: 140,
		height: 140,
		fillColor: '#f4efe8',
		strokeColor: '#201815',
		strokeWidth: 4
	}
	const nodeA: VectorPathNode = {
		type: 'path',
		id: 'ba',
		name: 'Circle',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: [1, 0, 0, 1, 20, 100],
		path: convertShapeSpecToPath(circleSpec),
		appearance:
			shapeSpecToVectorScene(circleSpec).root.children[0]!.type === 'path'
				? (shapeSpecToVectorScene(circleSpec).root.children[0] as VectorPathNode).appearance
				: { fills: [], strokes: [] }
	}
	const nodeB: VectorPathNode = {
		type: 'path',
		id: 'bb',
		name: 'Star',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: [1, 0, 0, 1, 320, 100],
		path: convertShapeSpecToPath(starSpec),
		appearance: (shapeSpecToVectorScene(starSpec).root.children[0] as VectorPathNode).appearance
	}
	const baseSpine = createDefaultBlendSpineFromNodes([nodeA, nodeB])
	// Curve the spine upward into an arch
	const curvedSpine: VectorPathSpec = {
		...baseSpine,
		subPaths: baseSpine.subPaths.map((sp) => ({
			...sp,
			nodes: sp.nodes.map((nd, i) =>
				i === 0 ? { ...nd, outX: 80, outY: -120 } : { ...nd, inX: -80, inY: -120 }
			)
		}))
	}
	const blendGroup: VectorGroupNode = {
		type: 'group',
		id: 'bgrp',
		name: 'Blend',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: IDENTITY_MATRIX,
		blendSpec: {
			spacing: 'steps',
			steps: 12,
			distancePx: 16,
			orientToPath: true,
			spine: curvedSpine
		},
		children: [nodeA, nodeB]
	}

	const evaluated = evaluateVectorBlendGroup(blendGroup)
	assert.equal(evaluated.length, 14, '12 intermediate steps + 2 source endpoints = 14 shapes')
	// Midpoint step must arch upward along the curved spine (ty < endpoint y)
	const midStep = evaluated[7]!
	assert.ok(
		midStep.transform[5] < evaluated[0]!.transform[5] - 30,
		'Midpoint should follow arched spine'
	)

	// Reverse spine flips traversal direction
	const rev = reverseBlendSpine(blendGroup.blendSpec!, blendGroup.children)
	const revEval = evaluateVectorBlendGroup({ ...blendGroup, blendSpec: rev })
	assert.ok(Math.abs(revEval[0]!.transform[4] - evaluated[evaluated.length - 1]!.transform[4]) < 2)

	// Expand Blend bakes all 14 shapes cleanly and removes blendSpec
	const expanded = expandVectorBlendGroup(blendGroup)
	assert.equal(expanded.blendSpec, undefined)
	assert.equal(expanded.children.length, 14)

	// SVG export emits real <path> elements for every blended step
	const scene: VectorScene = {
		version: 1,
		viewBox: { x: 0, y: 0, width: 500, height: 300 },
		root: blendGroup
	}
	const svg = serializeVectorSceneToSvg(scene)
	assert.ok((svg.match(/<path\b/g) ?? []).length >= 14)
})

test('FT-9.4.2.2 Live Repeaters (Radial/Grid/Mirror), 15 Envelope Warps & Transform Each', () => {
	const rectSpec: VectorShapeSpec = {
		kind: 'rect',
		width: 120,
		height: 40,
		fillColor: '#c4681e',
		strokeColor: '#201815',
		strokeWidth: 2
	}
	const basePath = convertShapeSpecToPath(rectSpec)
	const baseBounds = computePathTightBounds(basePath)!

	// Radial Repeat (12 petals), Grid Repeat (3x4), Mirror Repeat (2 copies)
	const radial = createDefaultVectorRepeat('radial')
	radial.count = 12
	radial.radiusPx = 100
	assert.equal(evaluateRepeatTransforms(baseBounds, radial).length, 12)
	const repBounds = computeRepeatExpandedBounds(baseBounds, radial)
	assert.ok(repBounds.maxX - repBounds.minX > 180)

	const grid = createDefaultVectorRepeat('grid')
	grid.rows = 3
	grid.cols = 4
	assert.equal(evaluateRepeatTransforms(baseBounds, grid).length, 12)

	const mirror = createDefaultVectorRepeat('mirror')
	assert.equal(evaluateRepeatTransforms(baseBounds, mirror).length, 2)

	// Expand Repeat turns a single path node into a 12-child VectorGroupNode
	const sc = shapeSpecToVectorScene({
		...rectSpec,
		appearance: {
			fills: [
				{
					id: 'f0',
					visible: true,
					opacity: 1,
					blendMode: 'normal',
					paint: { kind: 'solid', color: '#c4681e' }
				}
			],
			strokes: [],
			repeat: radial
		}
	})
	assert.ok(computeVectorSceneBleed(sc) > 80, 'Radial repeat must request virtual bleed padding')
	const expandedGroup = expandRepeatNodeToGroup(sc.root.children[0]!, radial)
	assert.equal(expandedGroup.children.length, 12)

	// All 15 Warp presets + Mesh bend cleanly without NaN and Arc produces smooth arched curves
	for (const preset of VECTOR_WARP_PRESETS) {
		const env = createDefaultVectorEnvelope(preset.id)
		const warped = applyEnvelopeToPath(basePath, baseBounds, env)
		assert.ok(warped.subPaths[0]!.nodes.length >= 4, `Preset ${preset.id} produced valid path`)
		const wb = computePathTightBounds(warped)!
		assert.ok(Number.isFinite(wb.minX) && Number.isFinite(wb.maxY))
	}
	const arcWarped = applyEnvelopeToPath(basePath, baseBounds, createDefaultVectorEnvelope('arc'))
	const arcBounds = computePathTightBounds(arcWarped)!
	assert.ok(
		arcBounds.maxY - arcBounds.minY > baseBounds.maxY - baseBounds.minY + 12,
		'Arc +35% must noticeably curve a flat horizontal banner'
	)

	// Transform Each applies independent scale/move/rotate/reflect around pivot
	const l = makeTestVectorLayer('te-1', 'Card', rectSpec, 100, 100)
	const transformed = applyTransformEachToLayer(
		l,
		{
			scaleXPct: 150,
			scaleYPct: 100,
			moveX: 20,
			moveY: -10,
			rotateDeg: 15,
			reflectX: true,
			reflectY: false,
			random: false,
			seed: 1,
			pivotX: 0.5,
			pivotY: 0.5
		},
		0
	)
	assert.equal(transformed.scaleX, -1.5)
	assert.equal(transformed.rotation, 15)
	// Width grew from 120 -> 180 around center (pivotX = 0.5 -> shiftX = -30), plus moveX +20 => 90
	assert.equal(transformed.x, 90)
	assert.equal(transformed.y, 90)
})

test('FT-9.4.2.3 Live Paint Bucket detects enclosed square inside 4 crossing open lines (#) & .ilb round-trip', async () => {
	// 4 open straight lines forming a '#' hash enclosing a 100x100 square [100..200, 100..200]
	const makeLine = (id: string, x1: number, y1: number, x2: number, y2: number) => ({
		id,
		transform: IDENTITY_MATRIX,
		path: {
			subPaths: [
				{
					id: `${id}-sp`,
					closed: false,
					nodes: [
						{
							id: `${id}-a`,
							x: x1,
							y: y1,
							inX: 0,
							inY: 0,
							outX: 0,
							outY: 0,
							kind: 'corner' as const
						},
						{
							id: `${id}-b`,
							x: x2,
							y: y2,
							inX: 0,
							inY: 0,
							outX: 0,
							outY: 0,
							kind: 'corner' as const
						}
					]
				}
			]
		}
	})
	const inputs = [
		makeLine('top', 40, 100, 260, 100),
		makeLine('bot', 40, 200, 260, 200),
		makeLine('left', 100, 40, 100, 260),
		makeLine('right', 200, 40, 200, 260)
	]

	const arr = buildLivePaintArrangement(inputs, 0)
	assert.equal(
		arr.faces.length,
		1,
		'4 crossing open lines (#) must yield exactly 1 enclosed center square'
	)
	assert.ok(
		Math.abs(arr.faces[0]!.area - 10000) < 25,
		`Center face area should be ~10000, got ${arr.faces[0]!.area}`
	)

	const hitInside = hitTestLivePaintFace(arr, 150, 150)
	const hitOutside = hitTestLivePaintFace(arr, 60, 60)
	assert.ok(hitInside && hitInside.id === arr.faces[0]!.id)
	assert.equal(hitOutside, null)

	const fitted = buildVectorPathFromLivePaintFace(hitInside!)
	assert.ok(
		fitted &&
			fitted.width >= 100 &&
			fitted.width <= 110 &&
			fitted.height >= 100 &&
			fitted.height <= 110
	)

	// Lossless .ilb ZIP round-trip preserves Gradient Mesh, Freeform Gradient, Repeat & Envelope Warp
	const doc = createCustomDocument({
		name: 'Phase4 Persistence',
		width: 512,
		height: 512,
		backgroundColor: '#f9f6f1'
	})
	const mesh = createGradientMeshForBounds(
		{ minX: 0, minY: 0, maxX: 160, maxY: 160 },
		2,
		2,
		'#c4681e'
	)
	const meshLayer = makeTestVectorLayer('l-mesh', 'Mesh Orb', {
		kind: 'ellipse',
		width: 160,
		height: 160,
		fillColor: '#c4681e',
		strokeColor: 'none',
		strokeWidth: 0,
		mesh,
		appearance: {
			fills: [
				{
					id: 'ff',
					visible: true,
					opacity: 1,
					blendMode: 'normal',
					paint: createDefaultFreeformGradient('#c4681e', '#f4efe8')
				}
			],
			strokes: [],
			repeat: createDefaultVectorRepeat('radial'),
			envelope: createDefaultVectorEnvelope('arc')
		}
	})
	doc.layers = [meshLayer]
	const zip = await saveProjectContainer(doc)
	const loaded = await loadProjectContainer(zip)
	assert.equal(loaded.layers[0]?.shapeSpec?.mesh?.vertices.length, 9)
	assert.equal(loaded.layers[0]?.shapeSpec?.appearance?.fills[0]?.paint.kind, 'freeform-gradient')
	assert.equal(loaded.layers[0]?.shapeSpec?.appearance?.repeat?.kind, 'radial')
	assert.equal(loaded.layers[0]?.shapeSpec?.appearance?.envelope?.preset, 'arc')
})
