// Milestone 3 (Phase 5B) Unit Tests — 1/2/3-Point Perspective Grid & 6-Type Live Vector Graphs
// ---------------------------------------------------------------------------------------------
import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { createBlankDocument, DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { hexToRgbTuple } from '../fillEngine'
import {
	ALL_TOOL_IDS,
	getToolGroupsForWorkflow,
	PAIRED_TOOL_SLOTS,
	resolveAdaptiveHotkeyTool,
	resolveRailSlotTool
} from '../toolRegistry'
import type { BrandKit, Layer, VectorGraphKind } from '../types'
import {
	applyHomography,
	ATELIER_GRAPH_PALETTE,
	buildDefaultGraphSpec,
	buildGraphVectorScene,
	computePlaneHomography,
	createDefaultPerspectiveGrid,
	expandGraphScene,
	expandPerspectiveInScene,
	getPerspectivePlaneQuad,
	invertHomography3x3,
	parseDelimitedGraphData,
	projectPlaneUvToArt,
	projectVectorSceneToPerspectivePlane,
	releasePerspectiveFromScene,
	resolveGraphPalette,
	serializeGraphDataToCsv,
	serializeVectorSceneToSvg,
	shapeSpecToVectorScene,
	snapArtPointToPerspectiveGrid,
	solveHomography3x3,
	syncVectorSceneLayerFields,
	transposeGraphData,
	unprojectArtToPlaneUv
} from '../vector'

test('M3 Registry: 31 canonical tools, 20 clean Compose slots (10 even 2-col rows), J Heal<->Graph, S Clone<->Symbol Sprayer & Shift+P Perspective Grid', () => {
	assert.equal(ALL_TOOL_IDS.length, 31)
	const composeFlat = getToolGroupsForWorkflow('compose').flat()
	assert.equal(composeFlat.length, 20, 'Compose has 20 even slots (10 balanced rows in 2-col rail)')
	assert.equal(PAIRED_TOOL_SLOTS.heal?.vector, 'graph')
	assert.equal(PAIRED_TOOL_SLOTS.heal?.hotkey, 'J')
	assert.equal(PAIRED_TOOL_SLOTS.clone?.vector, 'symbol-sprayer')
	assert.equal(PAIRED_TOOL_SLOTS.clone?.hotkey, 'S')

	// Auto-adaptive J swaps Heal <-> Graph cleanly
	assert.equal(resolveRailSlotTool('heal', 'photo', 'select', 'compose'), 'heal')
	assert.equal(resolveRailSlotTool('heal', 'vector', 'select', 'compose'), 'graph')
	assert.equal(
		resolveAdaptiveHotkeyTool('j', false, 'photo', 'auto', 'select', 'compose')?.tool,
		'heal'
	)
	assert.equal(
		resolveAdaptiveHotkeyTool('j', false, 'vector', 'auto', 'select', 'compose')?.tool,
		'graph'
	)
	// Shift+P activates Perspective Grid unconditionally in Auto / Illustrator keymap
	assert.equal(
		resolveAdaptiveHotkeyTool('p', true, 'photo', 'auto', 'select', 'compose')?.tool,
		'perspective-grid'
	)
})

test('M3 Perspective Grid: 1/2/3-pt exact 3×3 homography, inverse round-trip, snapping, Switch Plane, Release & .ilb', async () => {
	// Exact 3×3 homography round-trip
	const H = solveHomography3x3(
		[
			{ x: 0, y: 0 },
			{ x: 1, y: 0 },
			{ x: 1, y: 1 },
			{ x: 0, y: 1 }
		],
		[
			{ x: 180, y: 240 },
			{ x: 512, y: 160 },
			{ x: 512, y: 780 },
			{ x: 180, y: 690 }
		]
	)
	assert.ok(H)
	const inv = invertHomography3x3(H)
	assert.ok(inv)
	for (const [u, v] of [
		[0, 0],
		[1, 0],
		[1, 1],
		[0, 1],
		[0.37, 0.62]
	] as const) {
		const mapped = applyHomography(H, u, v)
		const back = applyHomography(inv, mapped.x, mapped.y)
		assert.ok(
			Math.hypot(back.x - u, back.y - v) < 1e-6,
			'Homography inverse must round-trip < 1e-6'
		)
	}

	// 1-point, 2-point & 3-point plane quads and projection round-trips
	for (const mode of ['1-point', '2-point', '3-point'] as const) {
		const grid = createDefaultPerspectiveGrid(1024, 1024, mode)
		for (const plane of ['left', 'right', 'floor'] as const) {
			const q = getPerspectivePlaneQuad(grid, plane)
			assert.ok(Number.isFinite(q.tl.x) && Number.isFinite(q.br.y))
			assert.ok(computePlaneHomography(grid, plane))
			const art = projectPlaneUvToArt(grid, plane, 0.4, 0.55)
			const uv = unprojectArtToPlaneUv(grid, plane, art.x, art.y)
			assert.ok(uv && Math.hypot(uv.x - 0.4, uv.y - 0.55) < 1e-4)
		}
	}

	// Grid snapping snaps a nearby point onto the exact grid intersection
	const grid2 = createDefaultPerspectiveGrid(1024, 1024, '2-point')
	const exactCell = projectPlaneUvToArt(grid2, 'left', 0.5, 0.5)
	const snapped = snapArtPointToPerspectiveGrid(grid2, exactCell.x + 4, exactCell.y - 3, 12)
	assert.equal(snapped.snapped, true)
	assert.ok(Math.hypot(snapped.x - exactCell.x, snapped.y - exactCell.y) < 1e-3)

	// Non-destructive Project -> Switch Plane -> Release -> Expand
	const flatScene = shapeSpecToVectorScene({
		kind: 'rounded-rect',
		width: 200,
		height: 160,
		fillColor: '#c4681e',
		strokeColor: '#201815',
		strokeWidth: 3,
		cornerRadius: 20
	})
	const projLeft = projectVectorSceneToPerspectivePlane(flatScene, grid2, 'left')
	assert.ok(projLeft)
	assert.equal(projLeft.scene.root.perspective?.plane, 'left')
	assert.ok(projLeft.scene.root.perspective?.sourceScene)

	// Switching from Left -> Right re-projects cleanly from untouched sourceScene (zero compounding drift!)
	const projRight = projectVectorSceneToPerspectivePlane(projLeft.scene, grid2, 'right')
	assert.ok(projRight)
	assert.equal(projRight.scene.root.perspective?.plane, 'right')
	assert.ok(
		projRight.artBounds.minX > projLeft.artBounds.minX + 100,
		'Right plane projection sits to the right of Left plane projection'
	)

	// Release restores flat original scene; Expand drops perspective link while keeping projected paths
	const released = releasePerspectiveFromScene(projRight.scene)
	assert.ok(released)
	assert.equal(released.root.perspective, undefined)
	assert.equal(released.viewBox.width, 200)

	const expanded = expandPerspectiveInScene(projRight.scene)
	assert.ok(expanded)
	assert.equal(expanded.root.perspective, undefined)
	assert.ok(serializeVectorSceneToSvg(expanded).includes('<path '))

	// .ilb ZIP round-trip preserves doc.perspectiveGrid + layer perspective metadata
	const doc = createBlankDocument('Persp ZIP', '1:1', '1K')
	doc.perspectiveGrid = grid2
	const layer: Layer = {
		id: 'p-layer',
		name: 'Projected Logo',
		kind: 'svg',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: Math.round(projLeft.artBounds.minX),
		y: Math.round(projLeft.artBounds.minY),
		width: Math.round(projLeft.artBounds.maxX - projLeft.artBounds.minX),
		height: Math.round(projLeft.artBounds.maxY - projLeft.artBounds.minY),
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {},
		...syncVectorSceneLayerFields(projLeft.scene)
	}
	doc.layers.push(layer)
	const zip = await saveProjectContainer(doc)
	const restored = await loadProjectContainer(zip)
	assert.equal(restored.perspectiveGrid?.mode, '2-point')
	assert.equal(restored.perspectiveGrid?.visible, true)
	assert.equal(restored.layers[0]?.vectorScene?.root.perspective?.plane, 'left')
})

test('M3 Live Vector Graphs: all 6 types, CSV/TSV paste, Transpose, Brand Kit sync, Expand & .ilb round-trip', async () => {
	// Zero-Purple Invariant check on default Atelier data palette
	for (const hex of ATELIER_GRAPH_PALETTE) {
		const [r, g, b] = hexToRgbTuple(hex)
		assert.equal(b > g + 25 && r > g + 15, false, `Graph palette color ${hex} must not be purple`)
	}

	const kinds: VectorGraphKind[] = ['column', 'line', 'area', 'pie', 'radar', 'scatter']
	for (const kind of kinds) {
		const spec = buildDefaultGraphSpec(kind)
		const scene = buildGraphVectorScene(spec, 520, 340)
		assert.equal(scene.root.graphSpec?.kind, kind)
		const hasPath = scene.root.children.some((c) => c.type === 'path')
		const hasText = scene.root.children.some((c) => c.type === 'text')
		assert.ok(hasPath && hasText, `${kind} graph must emit vector paths and text labels`)
		const svg = serializeVectorSceneToSvg(scene)
		assert.ok(svg.includes('<path ') && svg.includes('<text '), `${kind} graph exports inline SVG`)
	}

	// Stacked horizontal bar & exploded donut variants
	const barSpec = {
		...buildDefaultGraphSpec('column'),
		stacked: true,
		horizontal: true,
		showValues: true
	}
	const barScene = buildGraphVectorScene(barSpec, 480, 300)
	assert.ok(barScene.root.children.length > 10)

	const donutSpec = { ...buildDefaultGraphSpec('pie'), donutRatio: 0.5, explodeIndex: 1 }
	const donutScene = buildGraphVectorScene(donutSpec, 400, 320)
	assert.ok(donutScene.root.children.length > 6)

	// Excel/Sheets TSV & CSV parsing + round-trip + Transpose
	const tsv = 'Quarter\tStudio\tPrint\nQ1\t$45\t30%\nQ2\t82\t64'
	const parsed = parseDelimitedGraphData(tsv)
	assert.ok(parsed)
	assert.deepEqual(parsed.headers, ['Studio', 'Print'])
	assert.equal(parsed.rows.length, 2)
	assert.deepEqual(parsed.rows[0], { label: 'Q1', values: [45, 30] })

	const csv = serializeGraphDataToCsv(parsed)
	const reparsed = parseDelimitedGraphData(csv)
	assert.deepEqual(reparsed, parsed)

	const transposed = transposeGraphData(parsed)
	assert.deepEqual(transposed.headers, ['Q1', 'Q2'])
	assert.deepEqual(transposed.rows[0], { label: 'Studio', values: [45, 82] })

	// Brand Kit palette synchronization
	const kit: BrandKit = {
		swatches: [
			{ id: 's1', name: 'Copper', hex: '#c4681e' },
			{ id: 's2', name: 'Forest', hex: '#2e5d4b' }
		],
		fonts: ['Raleway']
	}
	const syncedSpec = { ...buildDefaultGraphSpec('column'), useBrandKit: true }
	assert.deepEqual(resolveGraphPalette(syncedSpec, kit), ['#c4681e', '#2e5d4b'])

	// Expand detaches graphSpec cleanly
	const liveScene = buildGraphVectorScene(syncedSpec, 500, 320, kit)
	const expanded = expandGraphScene(liveScene)
	assert.ok(expanded)
	assert.equal(expanded.root.graphSpec, undefined)
	assert.equal(expanded.root.children.length, liveScene.root.children.length)

	// .ilb ZIP round-trip preserves live graphSpec
	const doc = createBlankDocument('Graph ZIP', '1:1', '1K')
	doc.layers.push({
		id: 'g-1',
		name: 'Quarterly Chart',
		kind: 'svg',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 120,
		y: 180,
		width: 500,
		height: 320,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {},
		...syncVectorSceneLayerFields(liveScene)
	})
	const zip = await saveProjectContainer(doc)
	const restored = await loadProjectContainer(zip)
	assert.equal(restored.layers[0]?.vectorScene?.root.graphSpec?.kind, 'column')
	assert.equal(restored.layers[0]?.vectorScene?.root.graphSpec?.rows.length, 4)
})
