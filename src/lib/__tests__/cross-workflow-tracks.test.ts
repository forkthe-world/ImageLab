// Cross-Workflow Interop & Tracks 1–3 Unit Tests
// ----------------------------------------------
// Description: Verifies Track 1 (unified EditableVectorTarget across standalone shapeSpec and
// nested VectorGroup/SymbolSet/Graph child paths with zero sibling drift & auto-detach),
// Track 2 (18-slot craft-clean Compose ToolRail, paired Lasso<->Symbol Sprayer, stacked
// Perspective Grid, separated Heal vs. Graph flyouts, and honest Shift+ shortcuts), and
// Track 3 (non-destructive Paint layer insertion above vectors & clean VectorScene rasterize).

import assert from 'node:assert/strict'
import test from 'node:test'
import {
	buildToolFlyoutOptions,
	type ToolFlyoutContext
} from '../../components/studio/toolVariants'
import {
	createInitialViewportDraft,
	resolveShapeBuilderSession
} from '../../components/studio/viewport/viewportGeometry'
import { createBlankDocument, DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { buildRasterizedLayerRecord } from '../layerRasterize'
import {
	getToolGroupsForWorkflow,
	PAIRED_TOOL_SLOTS,
	resolveAdaptiveHotkeyTool,
	resolveRailSlotTool,
	TOOL_DEFINITIONS
} from '../toolRegistry'
import type { Layer, StudioDocument } from '../types'
import {
	applyShapeBuilderToArrangement,
	applySymbolSprayerStroke,
	artToTargetLocal,
	buildDefaultGraphSpec,
	buildEditableTargetAppearancePatch,
	buildEditableTargetCornerRadiiPatch,
	buildEditableTargetFillPaintPatch,
	buildEditableTargetMeshPatch,
	buildEditableTargetPathPatch,
	buildGraphVectorScene,
	buildStarterSymbols,
	collectVectorSceneLeafTargets,
	createGradientMeshForBounds,
	createVectorGroupWithShape,
	expandStrokeToPath,
	getEditableTargetLocalBounds,
	getLiveLinkDetachToast,
	IDENTITY_MATRIX,
	offsetVectorPath,
	pickEditableVectorTargetAt,
	pruneEmptyVectorGroups,
	recolorVectorNode,
	resolveActiveEditableVectorTarget,
	resolveEditableVectorTargetFromNode,
	syncSymbolGroupScene,
	syncVectorSceneLayerFields,
	targetLocalToArt,
	updateVectorNodeInScene,
	type VectorGroupNode,
	type VectorNode
} from '../vector'

function collectLeafPathIds(node: VectorNode, out: string[] = []): string[] {
	if (node.type === 'group') {
		for (const ch of node.children) collectLeafPathIds(ch, out)
	} else if (node.type === 'path' || node.type === 'primitive') {
		out.push(node.id)
	}
	return out
}

function makeSprayedBotanicalDoc(): { doc: StudioDocument; layer: Layer; leafIds: string[] } {
	const doc = createBlankDocument('Sprayed Botanical', '1:1', '1K')
	const starters = buildStarterSymbols()
	const botanical = starters.find((s) => /botanical|sprig|leaf/i.test(s.name)) ?? starters[0]!
	const sprayed = applySymbolSprayerStroke(
		{ symbolId: botanical.id, instances: [] },
		botanical.id,
		[
			{ x: 320, y: 360 },
			{ x: 540, y: 500 }
		],
		{
			mode: 'spray',
			radiusPx: 100,
			density: 1,
			intensity: 0.7,
			tintColor: '#c4681e',
			scaleJitter: 0.1,
			rotationJitterDeg: 15,
			seed: 7
		}
	)
	const scene = syncSymbolGroupScene(
		{
			version: 1,
			viewBox: { x: 0, y: 0, width: 1024, height: 1024 },
			root: {
				id: 'symset-root',
				name: botanical.name,
				type: 'group',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				transform: [1, 0, 0, 1, 0, 0],
				symbolSet: sprayed.spec,
				children: []
			}
		},
		starters
	)
	const fields = syncVectorSceneLayerFields(scene)
	const layer: Layer = {
		id: 'layer-botanical',
		name: botanical.name,
		kind: 'svg',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 0,
		y: 0,
		width: 1024,
		height: 1024,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		...fields,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
	doc.layers = [layer]
	doc.selectedLayerId = layer.id
	doc.vectorSymbols = starters
	const leafIds = collectLeafPathIds(scene.root)
	return { doc, layer, leafIds }
}

function makeDummyFlyoutContext(overrides: Partial<ToolFlyoutContext> = {}): ToolFlyoutContext {
	const noop = () => {}
	return {
		activeTool: 'select',
		marqueeKind: 'rect',
		lassoKind: 'lasso',
		smartSelectKind: 'smart-object',
		cropAspect: 'free',
		brushPreset: 'round',
		brushTargetMode: 'auto',
		eraserMode: 'pixel',
		penMode: 'pen',
		fillToolMode: 'linear',
		pixelPencilSize: 1,
		pixelMirrorX: false,
		healMode: 'spot-heal',
		toneBrushMode: 'dodge',
		shapeKind: 'rounded-rect',
		hasMask: false,
		hasSelectedLayer: true,
		canConvertShapeToPath: true,
		canApplyBoolean: true,
		eyedropperHex: '#c4681e',
		selectTool: noop,
		setMarqueeKind: noop,
		setLassoKind: noop,
		setSmartSelectKind: noop,
		setCropAspect: noop,
		trimCropToVisible: noop,
		setBrushPreset: noop,
		setBrushTargetMode: noop,
		setEraserMode: noop,
		setPenMode: noop,
		setFillToolMode: noop,
		setPixelPencilSize: noop,
		togglePixelMirrorX: noop,
		setHealMode: noop,
		setToneBrushMode: noop,
		setShapeKind: noop,
		convertSelectedToPath: noop,
		applyVectorBoolean: noop,
		openProceduralDialog: noop,
		openPatternDialog: noop,
		openRecolorDialog: noop,
		openImageTracePanel: noop,
		openSymbolsPanel: noop,
		setSymbolSprayerMode: noop,
		symbolSprayerMode: 'spray',
		activeGraphKind: 'column',
		setActiveGraphKind: noop,
		openGraphDataPanel: noop,
		perspectiveGridMode: '2-point',
		setPerspectiveGridMode: noop,
		togglePerspectiveGrid: noop,
		createTextOutlines: noop,
		attachTypeOnPath: noop,
		makeIntertwine: noop,
		applyRepeatKind: noop,
		invertSelectedMask: noop,
		addAiGuideLayer: noop,
		centerSelected: noop,
		fitSelected: noop,
		openCropDialog: noop,
		fitCanvas: noop,
		zoomStep: noop,
		addHeadingText: noop,
		setSelectedLightKind: noop,
		addLight: noop,
		applyEyedropperTo: noop,
		...overrides
	}
}

test('Track 1: Direct Select on sprayed Botanical Sprig resolves curve handles, reshapes leaf cleanly, detaches symbolSet & preserves sibling artboard positions', () => {
	const { doc, layer, leafIds } = makeSprayedBotanicalDoc()
	assert.ok(leafIds.length >= 2, 'Sprayed botanical must have multiple editable leaf path nodes')

	const leafId = leafIds[0]!
	const siblingId = leafIds[leafIds.length - 1]!
	const resolved = resolveEditableVectorTargetFromNode(layer, leafId, doc.brandKit)
	assert.ok(resolved, 'Must resolve sprayed leaf as an EditableVectorTarget')
	assert.equal(resolved.kind, 'scene-node')
	assert.equal(resolved.nodeId, leafId)
	assert.equal(resolved.liveLinkKind, 'symbolSet')
	assert.ok(resolved.path.subPaths.length >= 1 && resolved.path.subPaths[0]!.nodes.length >= 2)

	// Hit-test an actual anchor on the leaf in artboard space via pickEditableVectorTargetAt
	const anchor0 = resolved.path.subPaths[0]!.nodes[0]!
	const anchorArt = targetLocalToArt(resolved, anchor0.x, anchor0.y)
	const roundTripLocal = artToTargetLocal(resolved, anchorArt.ax, anchorArt.ay)
	assert.ok(
		Math.hypot(roundTripLocal.lx - anchor0.x, roundTripLocal.ly - anchor0.y) < 1e-4,
		'localToArt / artToLocal must round-trip with sub-pixel precision'
	)

	const picked = pickEditableVectorTargetAt(doc, anchorArt.ax, anchorArt.ay, 12, false)
	assert.ok(
		picked && picked.kind === 'scene-node',
		'pickEditableVectorTargetAt must hit sprayed leaf'
	)

	// Resolving via selectedVectorTargets works identically (pierced leaf)
	const activeTarget = resolveActiveEditableVectorTarget(doc, [
		{ kind: 'node', layerId: layer.id, nodeId: leafId }
	])
	assert.ok(activeTarget && activeTarget.nodeId === leafId)

	// Record sibling leaf's exact artboard position BEFORE editing leafId
	const siblingBefore = resolveEditableVectorTargetFromNode(layer, siblingId, doc.brandKit)!
	const sibNode0 = siblingBefore.path.subPaths[0]!.nodes[0]!
	const sibArtBefore = targetLocalToArt(siblingBefore, sibNode0.x, sibNode0.y)

	// Drag leaf anchor by (+42, -31) artboard px (outside original bounds to stress reframe!)
	const targetArtX = anchorArt.ax + 42
	const targetArtY = anchorArt.ay - 31
	const targetLocal = artToTargetLocal(resolved, targetArtX, targetArtY)
	const nextPath = structuredClone(resolved.path)
	nextPath.subPaths[0]!.nodes[0]!.x = targetLocal.lx
	nextPath.subPaths[0]!.nodes[0]!.y = targetLocal.ly

	const built = buildEditableTargetPathPatch(layer, resolved, nextPath, { reframe: true })
	assert.ok(built, 'buildEditableTargetPathPatch must build valid layer patch')
	assert.equal(built.detachedKind, 'symbolSet')
	assert.equal(
		getLiveLinkDetachToast(built.detachedKind),
		'Detached from Symbol Set · Ctrl+Z to restore'
	)

	const updatedLayer: Layer = { ...layer, ...built.patch }
	assert.equal(
		updatedLayer.vectorScene?.root.symbolSet,
		undefined,
		'Editing leaf geometry auto-detaches live symbolSet metadata cleanly'
	)

	// Verify moved anchor landed at exact target artboard coords after reframing
	const afterTarget = resolveEditableVectorTargetFromNode(updatedLayer, leafId, doc.brandKit)!
	const afterNode0 = afterTarget.path.subPaths[0]!.nodes[0]!
	const afterArt = targetLocalToArt(afterTarget, afterNode0.x, afterNode0.y)
	assert.ok(
		Math.hypot(afterArt.ax - targetArtX, afterArt.ay - targetArtY) < 1.0,
		`Edited anchor must stay at exact artboard coords (got Δ=${Math.hypot(afterArt.ax - targetArtX, afterArt.ay - targetArtY).toFixed(3)})`
	)

	// Verify untouched sibling leaf did NOT drift after reframing!
	const siblingAfter = resolveEditableVectorTargetFromNode(updatedLayer, siblingId, doc.brandKit)!
	const sibNodeAfter = siblingAfter.path.subPaths[0]!.nodes[0]!
	const sibArtAfter = targetLocalToArt(siblingAfter, sibNodeAfter.x, sibNodeAfter.y)
	assert.ok(
		Math.hypot(sibArtAfter.ax - sibArtBefore.ax, sibArtAfter.ay - sibArtBefore.ay) < 1.0,
		'Sibling leaf must experience zero artboard drift when another leaf is reshaped & reframed'
	)
})

test('Track 1: Live Corners, Fill Paint, Appearance & Gradient Mesh patches work identically on VectorGroup children & Live Graphs', () => {
	const created = createVectorGroupWithShape(
		{
			kind: 'rect',
			x: 160,
			y: 140,
			width: 240,
			height: 180,
			fillColor: '#c4681e',
			strokeColor: '#201815',
			strokeWidth: 4,
			cornerRadius: 0
		},
		'Card Rect',
		'Rotated Group'
	)
	assert.ok(created)
	const rotatedGroup: Layer = {
		...created.layer,
		rotation: 27,
		scaleX: 1.2,
		scaleY: 0.9
	}

	const target = resolveEditableVectorTargetFromNode(rotatedGroup, created.nodeId)
	assert.ok(target && target.kind === 'scene-node')

	// 1. Live Corners auto-promotes primitive -> path and preserves reversible cornerBasePath
	const n0 = target.path.subPaths[0]!.nodes[0]!
	const cornerBuilt = buildEditableTargetCornerRadiiPatch(rotatedGroup, target, [
		{ nodeId: n0.id, radius: 24, style: 'round' }
	])
	assert.ok(cornerBuilt)
	const withCorners: Layer = { ...rotatedGroup, ...cornerBuilt.patch }
	const afterCornerTarget = resolveEditableVectorTargetFromNode(withCorners, created.nodeId)!
	assert.ok(
		afterCornerTarget.cornerBasePath,
		'Live Corners must preserve cornerBasePath inside VectorGroup'
	)
	assert.equal(afterCornerTarget.cornerRadii?.[0]?.radius, 24)
	assert.ok(
		afterCornerTarget.path.subPaths[0]!.nodes.length > target.path.subPaths[0]!.nodes.length,
		'Filleted corner must insert smooth arc endpoints'
	)

	// 2. Fill Paint patch updates child fill color + SVG markup cleanly
	const fillBuilt = buildEditableTargetFillPaintPatch(withCorners, afterCornerTarget, {
		kind: 'solid',
		color: '#2e6f5e'
	})
	assert.ok(fillBuilt)
	const withFill: Layer = { ...withCorners, ...fillBuilt.patch }
	assert.ok(withFill.svgMarkup?.toLowerCase().includes('#2e6f5e'))

	// 3. Appearance patch updates stroke width + variable width stops on child node
	const nextApp = structuredClone(afterCornerTarget.appearance)
	if (nextApp.strokes[0]) {
		nextApp.strokes[0].width = 10
		nextApp.strokes[0].widthProfile = [{ t: 0.5, left: 16, right: 8 }]
	}
	const appBuilt = buildEditableTargetAppearancePatch(withFill, afterCornerTarget, nextApp)
	assert.ok(appBuilt)
	const withApp: Layer = { ...withFill, ...appBuilt.patch }
	const afterAppTarget = resolveEditableVectorTargetFromNode(withApp, created.nodeId)!
	assert.equal(afterAppTarget.appearance.strokes[0]?.width, 10)
	assert.equal(afterAppTarget.appearance.strokes[0]?.widthProfile?.length, 1)

	// 4. Gradient Mesh patch attaches Coons patch directly on VectorGroup child node
	const bounds = getEditableTargetLocalBounds(afterAppTarget)
	const mesh = createGradientMeshForBounds(bounds, 2, 2, '#c4681e')
	const meshBuilt = buildEditableTargetMeshPatch(withApp, afterAppTarget, mesh)
	assert.ok(meshBuilt)
	const withMesh: Layer = { ...withApp, ...meshBuilt.patch }
	const afterMeshTarget = resolveEditableVectorTargetFromNode(withMesh, created.nodeId)!
	assert.equal(afterMeshTarget.mesh?.rows, 3, '2x2 Coons patches require 3x3 vertex grid')
	assert.equal(afterMeshTarget.mesh?.cols, 3)

	// 5. Editing a bar inside a Live Vector Graph cleanly reports detachedKind === 'graphSpec'
	const graphSpec = buildDefaultGraphSpec('column')
	const graphScene = buildGraphVectorScene(graphSpec, 520, 340)
	const graphFields = syncVectorSceneLayerFields(graphScene)
	const graphLayer: Layer = {
		id: 'layer-graph',
		name: 'Sales Chart',
		kind: 'svg',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 100,
		y: 100,
		width: 520,
		height: 340,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		...graphFields,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
	const graphLeafId = collectLeafPathIds(graphScene.root)[0]!
	const graphTarget = resolveEditableVectorTargetFromNode(graphLayer, graphLeafId)!
	assert.equal(graphTarget.liveLinkKind, 'graphSpec')
	const graphEdit = buildEditableTargetFillPaintPatch(graphLayer, graphTarget, {
		kind: 'solid',
		color: '#c4681e'
	})
	assert.ok(graphEdit)
	assert.equal(graphEdit.detachedKind, 'graphSpec')
	assert.equal(
		getLiveLinkDetachToast(graphEdit.detachedKind),
		'Expanded live Graph · Ctrl+Z to restore'
	)
	assert.equal(graphEdit.patch.vectorScene?.root.graphSpec, undefined)
})

test('Track 2: 20-slot Compose ToolRail, craft-paired Clone<->Symbol Sprayer, stacked Perspective Grid, clean Heal/Graph/Shape flyouts & truthful Shift+ hints', () => {
	const composeTools = getToolGroupsForWorkflow('compose')
		.flat()
		.map((t) => t.id)
	assert.equal(
		composeTools.length,
		20,
		'Compose rail must have exactly 20 base slots (10 even rows)'
	)
	assert.equal(
		composeTools.includes('symbol-sprayer'),
		false,
		'Symbol Sprayer must not clutter photo-mode base slots permanently'
	)
	assert.equal(
		composeTools.includes('perspective-grid'),
		false,
		'Perspective Grid must be stacked under Crop/Artboard rather than permanent slot'
	)

	// Paired slot: Clone (S) <-> Symbol Sprayer (Shift+S)
	assert.equal(PAIRED_TOOL_SLOTS.clone?.photo, 'clone')
	assert.equal(PAIRED_TOOL_SLOTS.clone?.vector, 'symbol-sprayer')
	assert.equal(resolveRailSlotTool('clone', 'photo', 'select', 'compose'), 'clone')
	assert.equal(resolveRailSlotTool('clone', 'vector', 'select', 'compose'), 'symbol-sprayer')
	assert.equal(
		resolveAdaptiveHotkeyTool('s', true, 'photo', 'auto', 'select', 'compose')?.tool,
		'symbol-sprayer'
	)
	assert.equal(
		resolveAdaptiveHotkeyTool('p', true, 'photo', 'auto', 'select', 'compose')?.tool,
		'perspective-grid'
	)

	// Flyout cleanliness: Heal has zero 6-chart clutter (at most 1 paired switcher); Graph has all 6 charts; Crop stacks Perspective Grid & Artboard; Shape has zero Repeat commands
	const ctx = makeDummyFlyoutContext()
	const healOpts = buildToolFlyoutOptions('heal', ctx)
	assert.equal(
		healOpts.some((o) => o.id.startsWith('graph-')),
		false,
		'Spot Heal (J) flyout must never mix the 6 individual Data Graph items into photo retouching'
	)
	assert.ok(
		healOpts.length <= 6,
		'Heal flyout stays terse (Spot, Heal Brush, Remove, Patch + Clone & Graph switches)'
	)
	assert.ok(healOpts.some((o) => o.id === 'heal-spot-heal'))
	assert.ok(healOpts.some((o) => o.id === 'heal-heal-brush'))
	assert.ok(healOpts.some((o) => o.id === 'heal-remove'))
	assert.ok(healOpts.some((o) => o.id === 'heal-patch'))
	assert.ok(healOpts.some((o) => o.id === 'heal-to-clone'))

	const graphOpts = buildToolFlyoutOptions('graph', ctx)
	assert.ok(
		graphOpts.filter((o) => o.id.startsWith('graph-')).length >= 6,
		'Graph (J vector) flyout must expose all 6 chart types'
	)

	const cropOpts = buildToolFlyoutOptions('crop', ctx)
	assert.ok(cropOpts.some((o) => o.id === 'artboard-tool'))
	assert.ok(cropOpts.some((o) => o.id === 'persp-grid-tool'))

	const shapeOpts = buildToolFlyoutOptions('shape', ctx)
	assert.equal(
		shapeOpts.some((o) => o.id.includes('repeat')),
		false,
		'Shape (U) flyout must not clutter drawing primitives with one-shot Repeat commands'
	)

	// Truthful Shift+ cycling flags & hints (no Shift+M/W/P/O lies!)
	assert.equal(Boolean(TOOL_DEFINITIONS.marquee.supportsShiftCycle), false)
	assert.equal(Boolean(TOOL_DEFINITIONS['smart-select'].supportsShiftCycle), false)
	assert.equal(Boolean(TOOL_DEFINITIONS.pen.supportsShiftCycle), false)
	assert.equal(Boolean(TOOL_DEFINITIONS['tone-brush'].supportsShiftCycle), false)

	const marqueeOpts = buildToolFlyoutOptions('marquee', ctx)
	assert.equal(
		marqueeOpts.some((o) => o.hint === 'Shift+M' && o.id === 'marquee-ellipse'),
		false,
		'Elliptical Marquee must not claim Shift+M (owned by Shape Builder)'
	)
	const smartOpts = buildToolFlyoutOptions('smart-select', ctx)
	assert.equal(
		smartOpts.some((o) => o.hint === 'Shift+W'),
		false,
		'Smart Select sub-modes must not claim Shift+W (owned by Width Tool)'
	)
	const penOpts = buildToolFlyoutOptions('pen', ctx)
	assert.equal(
		penOpts.some((o) => o.hint === 'Shift+P'),
		false,
		'Pen sub-modes must not claim Shift+P (owned by Perspective Grid)'
	)
	const toneOpts = buildToolFlyoutOptions('tone-brush', ctx)
	assert.equal(
		toneOpts.some((o) => o.hint === 'Shift+O'),
		false,
		'Dodge/Burn/Sponge must not claim Shift+O (owned by Artboard)'
	)
})

test('Track 3: buildRasterizedLayerRecord cleanly strips vectorScene so rasterized groups carry no stale vector data', () => {
	const { layer } = makeSprayedBotanicalDoc()
	assert.ok(layer.vectorScene, 'Precondition: layer has live vectorScene')
	const rasterized = buildRasterizedLayerRecord(
		layer,
		'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
		1024,
		1024
	)
	assert.equal(rasterized.kind, 'raster')
	assert.equal(rasterized.vectorScene, undefined, 'Rasterizing must strip vectorScene cleanly')
	assert.equal(rasterized.shapeSpec, undefined)
	assert.equal(rasterized.svgMarkup, undefined)
	assert.equal(rasterized.width, 1024)
	assert.equal(rasterized.height, 1024)
	// Still preserves exterior metadata (opacity, blendMode, adjustments, zDepth)
	assert.equal(rasterized.opacity, layer.opacity)
	assert.equal(rasterized.blendMode, layer.blendMode)
	assert.equal(rasterized.zDepth, layer.zDepth)
})

test('Track 1 edge case: updateVectorNodeInScene preserves untouched sibling branches intact during deep nested mutation', () => {
	const { layer, leafIds } = makeSprayedBotanicalDoc()
	const targetId = leafIds[0]!
	const mutated = updateVectorNodeInScene(layer.vectorScene!, targetId, (n) => ({
		...n,
		name: 'Edited Leaf'
	}))
	const names: string[] = []
	const walk = (n: VectorNode) => {
		names.push(n.name)
		if (n.type === 'group') for (const c of n.children) walk(c)
	}
	walk(mutated.root)
	assert.ok(names.includes('Edited Leaf'))
	assert.equal(collectLeafPathIds(mutated.root).length, leafIds.length)
})

test('Pass 10 Regressions: single-VGRP Shape Builder, nested empty group pruning, VGRP leaf recolor, offset & stroke outline', () => {
	// 1. Single VGRP (like a broken-link symbol set) expands into leaf targets for Shape Builder
	const { doc, layer } = makeSprayedBotanicalDoc()
	const leaves = collectVectorSceneLeafTargets(layer)
	assert.ok(leaves.length >= 2, 'Botanical VGRP must yield >= 2 leaf VectorTargetRefs')
	const draft = createInitialViewportDraft()
	const sbSession = resolveShapeBuilderSession(doc, [layer.id], [], draft)
	assert.ok(
		sbSession && sbSession.targets.length >= 2 && sbSession.arr.cells.length >= 1,
		'Shape Builder must activate directly on a single selected VGRP without forcing Ungroup'
	)
	// Merging first two cells yields valid closed pieces
	const cellIds = sbSession.arr.cells.slice(0, 2).map((c) => c.id)
	const pieces = applyShapeBuilderToArrangement(sbSession.arr, cellIds, [])
	assert.ok(pieces.length >= 1, 'Shape Builder merge on single VGRP produces valid pieces')

	// 2. pruneEmptyVectorGroups cleanly eliminates empty nested sub-groups
	const nested: VectorGroupNode = {
		id: 'root',
		name: 'Root',
		type: 'group',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: IDENTITY_MATRIX,
		children: [
			{
				id: 'empty-sub',
				name: 'Empty Instance',
				type: 'group',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				transform: IDENTITY_MATRIX,
				children: []
			}
		]
	}
	assert.equal(pruneEmptyVectorGroups(nested).children.length, 0)

	// 3. Recoloring a single leaf inside VGRP updates only that leaf & refreshes SVG markup
	const leaf0 = leaves[0]!
	assert.equal(leaf0.kind, 'node')
	const recoloredScene = updateVectorNodeInScene(layer.vectorScene!, leaf0.nodeId, (n) =>
		recolorVectorNode(n, '#bd4441', 'fill')
	)
	const synced = syncVectorSceneLayerFields(recoloredScene)
	assert.ok(synced.svgMarkup?.includes('#bd4441'), 'Recolored VGRP leaf must appear in SVG markup')

	// 4. Offset Path (+12px) and Outline Stroke on a VGRP leaf produce non-empty closed curves
	const resolvedLeaf = resolveEditableVectorTargetFromNode(layer, leaf0.nodeId)!
	const offPath = offsetVectorPath(resolvedLeaf.path, 12, 'round', 4)
	assert.ok(offPath.subPaths.length >= 1, 'Offset Path +12px on VGRP leaf yields valid curves')
	const outlined = expandStrokeToPath(resolvedLeaf.path, {
		id: 'st-test',
		visible: true,
		opacity: 1,
		blendMode: 'normal',
		paint: { kind: 'solid', color: '#201815' },
		width: 6,
		align: 'center',
		cap: 'round',
		join: 'round',
		miterLimit: 4
	})
	assert.ok(outlined.subPaths.length >= 1, 'Outline Stroke on VGRP leaf yields filled curve')
})
