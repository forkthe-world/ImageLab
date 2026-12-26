// Dynamic Vector Groups — Absorb, Promote, Adaptive Drawing & Cross-Group Pathfinder
// ----------------------------------------------------------------------------------
// Description: Unifies standalone vector layers and multi-shape Illustrator-style VectorScene
// groups with zero visual shift: Ctrl+G absorb, Ctrl+Shift+G promote, drag-in/extract-out,
// Choice A adaptive drawing, nested sub-groups, and cross-group Pathfinder boolean ops.

import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { makeId } from '../id'
import type {
	BrandKit,
	Layer,
	StudioDocument,
	VectorPathSpec,
	VectorShapeBooleanOp,
	VectorShapeSpec
} from '../types'
import {
	booleanMultiRings,
	extractPathSpecWorldRings,
	ringsToFittedVectorPath,
	type PolyRing
} from '../vectorBoolean'
import { convertShapeSpecToPath } from '../vectorPath'
import { buildVectorShapeSvg } from '../vectorShapes'
import { mergeBounds, primitiveNodeToPathSpec, type RectBounds } from './bezierMath'
import { resolveLayerVectorScene, shapeSpecToVectorScene } from './legacyAdapter'
import {
	computeMatrixScaleFactor,
	IDENTITY_MATRIX,
	invertMatrix,
	multiplyMatrix,
	transformVectorPath,
	translateMatrix
} from './matrix2d'
import {
	computeAdvancedPathfinder,
	pieceResultToArtboardNode,
	type ArrangementInputShape,
	type PathfinderPieceResult
} from './planarArrangement'
import { findVectorNodeById, updateVectorNodeInScene } from './vectorRenderer'
import {
	computeVectorNodeFullBounds,
	findVectorNodeParentInfo,
	reframeVectorSceneLayer,
	sceneToArtboardMatrix,
	syncVectorSceneLayerFields,
	type VectorTargetRef
} from './vectorSelection'
import type {
	Matrix2D,
	VectorAppearance,
	VectorGroupNode,
	VectorNode,
	VectorPathNode,
	VectorScene
} from './vectorTypes'

/** Deep-clones a `VectorNode` ensuring every ID is unique against `usedIds` (replacing generic IDs like `shape-path`). */
export function ensureUniqueNodeIds(node: VectorNode, usedIds: Set<string>): VectorNode {
	const needsFresh =
		!node.id ||
		usedIds.has(node.id) ||
		node.id === 'shape-path' ||
		node.id.startsWith('vroot')
	const nextId = needsFresh
		? makeId(node.type === 'group' ? 'vgrp' : node.type === 'text' ? 'vtxt' : 'vpath')
		: node.id
	usedIds.add(nextId)
	if (node.type === 'group') {
		return {
			...node,
			id: nextId,
			children: node.children.map((ch) => ensureUniqueNodeIds(ch, usedIds))
		}
	}
	return { ...node, id: nextId }
}

/** Collects every node ID currently present inside a `VectorNode` tree. */
export function collectVectorNodeIds(node: VectorNode, out = new Set<string>()): Set<string> {
	out.add(node.id)
	if (node.type === 'group') {
		for (const ch of node.children) collectVectorNodeIds(ch, out)
	}
	return out
}

/** Converts a `Layer` into artboard-space `VectorNode`(s) preserving exact position, scale, rotation, opacity & blend mode. */
function layerToArtboardNode(
	layer: Layer,
	brandKit: BrandKit | undefined,
	usedIds: Set<string>
): VectorNode | null {
	const scene = resolveLayerVectorScene(layer, brandKit)
	if (!scene || scene.root.children.length === 0) return null
	const layerToArt = sceneToArtboardMatrix(layer, scene)
	const rootToArt = multiplyMatrix(layerToArt, scene.root.transform)

	const isSingleSimpleChild =
		scene.root.children.length === 1 &&
		layer.opacity >= 0.999 &&
		layer.blendMode === 'normal' &&
		scene.root.opacity >= 0.999 &&
		scene.root.blendMode === 'normal' &&
		!scene.root.clipPath

	if (isSingleSimpleChild) {
		const only = scene.root.children[0]!
		const hoisted: VectorNode = {
			...only,
			name: layer.name,
			visible: layer.visible && only.visible,
			locked: layer.locked || only.locked,
			transform: multiplyMatrix(rootToArt, only.transform)
		}
		return ensureUniqueNodeIds(hoisted, usedIds)
	}

	const groupNode: VectorGroupNode = {
		type: 'group',
		id: makeId('vgrp'),
		name: layer.name,
		visible: layer.visible,
		locked: layer.locked,
		opacity: layer.opacity * scene.root.opacity,
		blendMode: layer.blendMode !== 'normal' ? layer.blendMode : scene.root.blendMode,
		transform: rootToArt,
		clipPath: scene.root.clipPath,
		children: scene.root.children.map((ch) => ensureUniqueNodeIds(ch, usedIds))
	}
	usedIds.add(groupNode.id)
	return groupNode
}

/** Builds a tightly framed standalone `VectorScene` Layer from artboard-space children. */
export function buildVectorGroupLayerFromArtboardNodes(
	artboardNodes: VectorNode[],
	name: string,
	templateLayer?: Layer,
	padPx = 4,
	groupMeta?: { compoundOp?: VectorShapeBooleanOp; isClippingGroup?: boolean }
): Layer | null {
	if (artboardNodes.length === 0) return null
	let bounds: RectBounds | null = null
	for (const n of artboardNodes) {
		bounds = mergeBounds(bounds, computeVectorNodeFullBounds(n, IDENTITY_MATRIX, true))
	}
	const minX = bounds ? Math.floor(bounds.minX - padPx) : 0
	const minY = bounds ? Math.floor(bounds.minY - padPx) : 0
	const width = bounds ? Math.max(16, Math.ceil(bounds.maxX + padPx) - minX) : 128
	const height = bounds ? Math.max(16, Math.ceil(bounds.maxY + padPx) - minY) : 128

	const shift = translateMatrix(-minX, -minY)
	const localChildren = artboardNodes.map((n) => ({
		...n,
		transform: multiplyMatrix(shift, n.transform)
	}))

	const scene: VectorScene = {
		version: 1,
		viewBox: { x: 0, y: 0, width, height },
		root: {
			type: 'group',
			id: makeId('vroot'),
			name: 'Vector Root',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			transform: IDENTITY_MATRIX,
			...(groupMeta?.compoundOp ? { compoundOp: groupMeta.compoundOp } : {}),
			...(groupMeta?.isClippingGroup ? { isClippingGroup: true } : {}),
			children: localChildren
		},
		sourceKind: 'native'
	}

	return {
		id: makeId('vgrp'),
		name,
		kind: 'svg',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: minX,
		y: minY,
		width,
		height,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: templateLayer?.zDepth ?? 0.5,
		groupId: templateLayer?.groupId,
		enabledModules: [],
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {},
		...syncVectorSceneLayerFields(scene)
	}
}

/**
 * **Absorb (`Ctrl+G`):** Merges 2+ vector-capable layers (in bottom-to-top Z-order) into one
 * clean `VectorScene` Vector Group layer with exact artboard preservation and tight bounds.
 */
export function mergeLayersIntoVectorGroup(
	orderedLayers: readonly Layer[],
	brandKit: BrandKit | undefined,
	groupName: string
): Layer | null {
	if (orderedLayers.length < 2) return null
	const usedIds = new Set<string>()
	const artNodes: VectorNode[] = []
	for (const l of orderedLayers) {
		const node = layerToArtboardNode(l, brandKit, usedIds)
		if (!node) return null
		artNodes.push(node)
	}
	return buildVectorGroupLayerFromArtboardNodes(
		artNodes,
		groupName,
		orderedLayers[orderedLayers.length - 1]
	)
}

/** Checks if a leaf `VectorPathNode` / `VectorPrimitiveNode` can promote cleanly to a direct `shapeSpec` layer without losing Appearance fidelity. */
function tryPromoteArtboardLeafToShapeLayer(
	artNode: VectorNode,
	templateLayer: Layer
): Layer | null {
	if (artNode.type !== 'path' && artNode.type !== 'primitive') return null
	if (artNode.clipPath) return null
	const visFills = artNode.appearance.fills.filter((f) => f.visible && f.paint.kind !== 'none')
	const visStrokes = artNode.appearance.strokes.filter(
		(s) => s.visible && s.width > 0 && s.paint.kind !== 'none'
	)
	if (visFills.length > 1 || visStrokes.length > 1) return null

	const f = visFills[0]
	const s = visStrokes[0]
	if (
		f &&
		f.paint.kind !== 'solid' &&
		!(f.paint.kind === 'linear-gradient' && f.paint.stops.length === 2 && !f.paint.transform)
	) {
		return null
	}
	if (s && (s.paint.kind !== 'solid' || s.align !== 'center')) return null

	const basePath = artNode.type === 'path' ? artNode.path : primitiveNodeToPathSpec(artNode)
	const worldPath = transformVectorPath(basePath, artNode.transform)
	const scaleFactor = computeMatrixScaleFactor(artNode.transform)
	const strokeWidth = s ? Number((s.width * scaleFactor).toFixed(2)) : 0
	const bounds = computeVectorNodeFullBounds(
		{
			...artNode,
			type: 'path',
			transform: IDENTITY_MATRIX,
			path: worldPath,
			appearance: {
				fills: artNode.appearance.fills,
				strokes: s ? [{ ...s, width: strokeWidth }] : []
			}
		},
		IDENTITY_MATRIX,
		true
	)
	if (!bounds) return null

	const pad = Math.ceil(Math.max(4, strokeWidth * 0.5 + 2))
	const originX = Math.floor(bounds.minX - pad)
	const originY = Math.floor(bounds.minY - pad)
	const width = Math.max(12, Math.ceil(bounds.maxX + pad) - originX)
	const height = Math.max(12, Math.ceil(bounds.maxY + pad) - originY)
	const localPath = transformVectorPath(worldPath, translateMatrix(-originX, -originY))

	let fillColor = 'none'
	let fillColor2: string | undefined
	let useGradient = false
	let gradientAngle: number | undefined
	let fillOpacity = 0
	if (f) {
		fillOpacity = f.opacity
		if (f.paint.kind === 'solid') {
			fillColor = f.paint.color
		} else if (f.paint.kind === 'linear-gradient') {
			fillColor = f.paint.stops[0]?.color ?? '#c4681e'
			fillColor2 = f.paint.stops[1]?.color ?? '#201815'
			useGradient = true
			const angRad = Math.atan2(f.paint.y2 - f.paint.y1, f.paint.x2 - f.paint.x1)
			gradientAngle = Math.round(((angRad * 180) / Math.PI + 90 + 360) % 360)
		}
	}

	const shapeSpec: VectorShapeSpec = {
		kind: 'path',
		width,
		height,
		fillColor,
		fillColor2,
		useGradient: useGradient || undefined,
		gradientAngle,
		fillOpacity,
		strokeColor: s && s.paint.kind === 'solid' ? s.paint.color : '#201815',
		strokeWidth,
		path: {
			...localPath,
			strokeLinecap: s?.cap ?? localPath.strokeLinecap,
			strokeLinejoin: s?.join ?? localPath.strokeLinejoin,
			strokeDasharray: s?.dashArray?.length ? s.dashArray.join(' ') : localPath.strokeDasharray
		}
	}
	const svgMarkup = buildVectorShapeSvg(shapeSpec)

	return {
		id: makeId('path'),
		name: artNode.name || 'Vector Path',
		kind: 'svg',
		visible: templateLayer.visible && artNode.visible,
		locked: templateLayer.locked || artNode.locked,
		opacity: templateLayer.opacity * artNode.opacity,
		blendMode: artNode.blendMode !== 'normal' ? artNode.blendMode : templateLayer.blendMode,
		x: originX,
		y: originY,
		width,
		height,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: templateLayer.zDepth,
		groupId: templateLayer.groupId,
		svgMarkup,
		srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`,
		shapeSpec,
		enabledModules: ['shape'],
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
}

/** Promotes a single artboard-space `VectorNode` into a standalone `Layer`. */
function promoteArtboardNodeToLayer(artNode: VectorNode, templateLayer: Layer): Layer | null {
	const simple = tryPromoteArtboardLeafToShapeLayer(artNode, templateLayer)
	if (simple) return simple

	// Nested VectorGroupNode -> unwrap into a standalone Vector Group layer
	if (artNode.type === 'group') {
		const liftedChildren = artNode.children.map((ch) => ({
			...ch,
			transform: multiplyMatrix(artNode.transform, ch.transform)
		}))
		const built = buildVectorGroupLayerFromArtboardNodes(
			liftedChildren,
			artNode.name || 'Vector Group',
			templateLayer
		)
		if (!built) return null
		return {
			...built,
			visible: templateLayer.visible && artNode.visible,
			locked: templateLayer.locked || artNode.locked,
			opacity: templateLayer.opacity * artNode.opacity,
			blendMode: artNode.blendMode !== 'normal' ? artNode.blendMode : templateLayer.blendMode
		}
	}

	// Rich Appearance leaf or VectorTextNode -> single-node VectorScene layer
	const built = buildVectorGroupLayerFromArtboardNodes(
		[artNode],
		artNode.name || 'Vector Object',
		templateLayer
	)
	if (!built) return null
	return {
		...built,
		visible: templateLayer.visible && artNode.visible,
		locked: templateLayer.locked || artNode.locked,
		opacity: templateLayer.opacity * artNode.opacity,
		blendMode: artNode.blendMode !== 'normal' ? artNode.blendMode : templateLayer.blendMode
	}
}

/**
 * **Promote (`Ctrl+Shift+G`):** Ungroups a Vector Group (or multi-child SVG layer) into standalone
 * top-level vector layers at their exact artboard coordinates.
 */
export function ungroupVectorGroupLayer(layer: Layer, brandKit?: BrandKit): Layer[] {
	const scene = resolveLayerVectorScene(layer, brandKit)
	if (!scene || scene.root.children.length === 0) return []
	const rootToArt = multiplyMatrix(sceneToArtboardMatrix(layer, scene), scene.root.transform)
	const out: Layer[] = []
	for (const ch of scene.root.children) {
		const artNode: VectorNode = {
			...ch,
			transform: multiplyMatrix(rootToArt, ch.transform)
		}
		const promoted = promoteArtboardNodeToLayer(artNode, layer)
		if (promoted) out.push(promoted)
	}
	return out
}

/**
 * **Drag-In Absorb:** Absorbs an existing standalone vector `Layer` into an existing Vector Group
 * layer at its exact visual position without shifting any existing sibling nodes.
 */
export function absorbLayerIntoVectorGroup(
	groupLayer: Layer,
	incomingLayer: Layer,
	brandKit?: BrandKit
): { layer: Layer; addedNodeId: string } | null {
	const groupScene = groupLayer.vectorScene ?? resolveLayerVectorScene(groupLayer, brandKit)
	if (!groupScene) return null
	const usedIds = collectVectorNodeIds(groupScene.root)
	const artNode = layerToArtboardNode(incomingLayer, brandKit, usedIds)
	if (!artNode) return null

	const rootToArt = multiplyMatrix(
		sceneToArtboardMatrix(groupLayer, groupScene),
		groupScene.root.transform
	)
	const artToRootChildren = invertMatrix(rootToArt)
	if (!artToRootChildren) return null

	const childInGroup: VectorNode = {
		...artNode,
		transform: multiplyMatrix(artToRootChildren, artNode.transform)
	}
	const nextScene: VectorScene = {
		...groupScene,
		sourceKind: 'native',
		root: {
			...groupScene.root,
			children: [...groupScene.root.children, childInGroup]
		}
	}
	const baseGroup: Layer = {
		...groupLayer,
		kind: 'svg',
		shapeSpec: undefined,
		proceduralSpec: undefined
	}
	return {
		layer: reframeVectorSceneLayer(baseGroup, nextScene),
		addedNodeId: childInGroup.id
	}
}

/** Prunes empty nested sub-groups after removing a node. */
function pruneEmptySubGroups(grp: VectorGroupNode, isRoot = true): VectorGroupNode {
	const nextChildren: VectorNode[] = []
	for (const ch of grp.children) {
		if (ch.type === 'group') {
			const cleaned = pruneEmptySubGroups(ch, false)
			if (cleaned.children.length > 0) nextChildren.push(cleaned)
		} else {
			nextChildren.push(ch)
		}
	}
	if (!isRoot && nextChildren.length === 0) return { ...grp, children: [] }
	return { ...grp, children: nextChildren }
}

/**
 * **Drag-Out / Extract Promote:** Extracts any node (at any nesting depth) out of a Vector Group
 * into a standalone top-level `Layer` at its exact artboard position, cleanly reframing the group.
 */
export function extractNodeFromVectorGroup(
	groupLayer: Layer,
	nodeId: string,
	brandKit?: BrandKit
): { updatedGroup: Layer | null; extractedLayer: Layer } | null {
	const scene = groupLayer.vectorScene ?? resolveLayerVectorScene(groupLayer, brandKit)
	if (!scene) return null
	const found = findVectorNodeById(scene.root, nodeId)
	if (!found || found.node === scene.root) return null

	const sceneToArt = sceneToArtboardMatrix(groupLayer, scene)
	const artTransform = multiplyMatrix(sceneToArt, found.worldMatrix)
	const artNode: VectorNode = {
		...found.node,
		transform: artTransform
	}
	const extractedLayer = promoteArtboardNodeToLayer(artNode, groupLayer)
	if (!extractedLayer) return null

	const removed = updateVectorNodeInScene(scene, nodeId, () => null)
	const prunedRoot = pruneEmptySubGroups(removed.root, true)
	if (prunedRoot.children.length === 0) {
		return { updatedGroup: null, extractedLayer }
	}
	const updatedGroup = reframeVectorSceneLayer(groupLayer, {
		...removed,
		root: prunedRoot
	})
	return { updatedGroup, extractedLayer }
}

/**
 * **Choice A Adaptive Drawing:** Appends a newly drawn `VectorShapeSpec` (or pen path) directly
 * into an existing Vector Group (or nested sub-group) at its exact artboard coordinates.
 */
export function appendShapeToVectorGroup(
	groupLayer: Layer,
	spec: VectorShapeSpec & { x: number; y: number },
	name: string,
	brandKit?: BrandKit,
	targetSubGroupId?: string
): { layer: Layer; nodeId: string } | null {
	const groupScene = groupLayer.vectorScene ?? resolveLayerVectorScene(groupLayer, brandKit)
	if (!groupScene) return null

	const tempScene = shapeSpecToVectorScene(spec)
	const rawChild = tempScene.root.children[0]
	if (!rawChild) return null

	const usedIds = collectVectorNodeIds(groupScene.root)
	const uniqueChild = ensureUniqueNodeIds(
		{
			...rawChild,
			name
		},
		usedIds
	)

	// Target parent group matrix in artboard coordinates
	let targetGroupMat: Matrix2D = multiplyMatrix(
		sceneToArtboardMatrix(groupLayer, groupScene),
		groupScene.root.transform
	)
	if (targetSubGroupId) {
		const foundSub = findVectorNodeById(groupScene.root, targetSubGroupId)
		if (foundSub && foundSub.node.type === 'group') {
			targetGroupMat = multiplyMatrix(
				sceneToArtboardMatrix(groupLayer, groupScene),
				foundSub.worldMatrix
			)
		}
	}
	const artToTargetParent = invertMatrix(targetGroupMat)
	if (!artToTargetParent) return null

	const positionedChild: VectorNode = {
		...uniqueChild,
		transform: multiplyMatrix(
			artToTargetParent,
			multiplyMatrix(translateMatrix(spec.x, spec.y), uniqueChild.transform)
		)
	}

	let nextScene: VectorScene
	if (targetSubGroupId) {
		nextScene = updateVectorNodeInScene(groupScene, targetSubGroupId, (n) =>
			n.type === 'group' ? { ...n, children: [...n.children, positionedChild] } : n
		)
	} else {
		nextScene = {
			...groupScene,
			sourceKind: 'native',
			root: {
				...groupScene.root,
				children: [...groupScene.root.children, positionedChild]
			}
		}
	}

	const baseGroup: Layer = {
		...groupLayer,
		kind: 'svg',
		shapeSpec: undefined,
		proceduralSpec: undefined
	}
	return {
		layer: reframeVectorSceneLayer(baseGroup, nextScene),
		nodeId: positionedChild.id
	}
}

/** Creates a brand-new `Vector Group` layer seeded with a single freshly drawn shape/path (Choice A in Vector workspace). */
export function createVectorGroupWithShape(
	spec: VectorShapeSpec & { x: number; y: number },
	shapeName: string,
	groupName: string
): { layer: Layer; nodeId: string } | null {
	const tempScene = shapeSpecToVectorScene(spec)
	const rawChild = tempScene.root.children[0]
	if (!rawChild) return null
	const usedIds = new Set<string>()
	const artChild = ensureUniqueNodeIds(
		{
			...rawChild,
			name: shapeName,
			transform: multiplyMatrix(translateMatrix(spec.x, spec.y), rawChild.transform)
		},
		usedIds
	)
	const layer = buildVectorGroupLayerFromArtboardNodes([artChild], groupName)
	if (!layer) return null
	return { layer, nodeId: artChild.id }
}

/** Nests 2+ sibling nodes inside a `VectorScene` into a new sub-`VectorGroupNode` (`Ctrl+G` inside a Vector Group). */
export function groupNodesInScene(
	scene: VectorScene,
	nodeIds: readonly string[],
	groupName = 'Subgroup'
): { scene: VectorScene; groupId: string } | null {
	if (nodeIds.length < 2) return null
	const idSet = new Set(nodeIds)
	const firstInfo = findVectorNodeParentInfo(scene.root, nodeIds[0]!)
	if (!firstInfo) return null
	const parent = firstInfo.parent

	// Only nest nodes sharing the same direct parent group (keep Z-order clean)
	const matching = parent.children.filter((c) => idSet.has(c.id))
	if (matching.length < 2) return null

	const subGroupId = makeId('vgrp')
	const subGroup: VectorGroupNode = {
		type: 'group',
		id: subGroupId,
		name: groupName,
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: IDENTITY_MATRIX,
		children: matching
	}

	const insertIndex = parent.children.findIndex((c) => idSet.has(c.id))
	const rebuildParent = (grp: VectorGroupNode): VectorGroupNode => {
		const kept = grp.children.filter((c) => !idSet.has(c.id))
		const clampedIdx = Math.max(0, Math.min(kept.length, insertIndex))
		kept.splice(clampedIdx, 0, subGroup)
		return { ...grp, children: kept }
	}

	if (parent.id === scene.root.id) {
		return {
			scene: { ...scene, root: rebuildParent(scene.root) },
			groupId: subGroupId
		}
	}
	return {
		scene: updateVectorNodeInScene(scene, parent.id, (n) =>
			n.type === 'group' ? rebuildParent(n) : n
		),
		groupId: subGroupId
	}
}

/** Dissolves a nested sub-`VectorGroupNode` back into its parent group (`Ctrl+Shift+G` inside a Vector Group). */
export function ungroupNodeInScene(
	scene: VectorScene,
	groupNodeId: string
): { scene: VectorScene; childIds: string[] } | null {
	const info = findVectorNodeParentInfo(scene.root, groupNodeId)
	if (!info || info.node.type !== 'group') return null
	const targetGrp = info.node
	const promotedChildren = targetGrp.children.map((ch) => ({
		...ch,
		opacity: ch.opacity * targetGrp.opacity,
		transform: multiplyMatrix(targetGrp.transform, ch.transform)
	}))
	const childIds = promotedChildren.map((c) => c.id)

	const spliceInto = (parent: VectorGroupNode): VectorGroupNode => {
		const idx = parent.children.findIndex((c) => c.id === groupNodeId)
		if (idx < 0) return parent
		const next = [...parent.children]
		next.splice(idx, 1, ...promotedChildren)
		return { ...parent, children: next }
	}

	if (info.parent.id === scene.root.id) {
		return { scene: { ...scene, root: spliceInto(scene.root) }, childIds }
	}
	return {
		scene: updateVectorNodeInScene(scene, info.parent.id, (n) =>
			n.type === 'group' ? spliceInto(n) : n
		),
		childIds
	}
}

/** Reorders a `VectorNode` up/down within its immediate parent's Z-order stack. */
export function reorderVectorNodeInScene(
	scene: VectorScene,
	nodeId: string,
	direction: 'up' | 'down'
): VectorScene {
	const info = findVectorNodeParentInfo(scene.root, nodeId)
	if (!info) return scene
	const { parent, index } = info
	const targetIdx = direction === 'up' ? index + 1 : index - 1
	if (targetIdx < 0 || targetIdx >= parent.children.length) return scene

	const swap = (grp: VectorGroupNode): VectorGroupNode => {
		const next = [...grp.children]
		const [item] = next.splice(index, 1)
		next.splice(targetIdx, 0, item!)
		return { ...grp, children: next }
	}

	if (parent.id === scene.root.id) {
		return { ...scene, root: swap(scene.root) }
	}
	return updateVectorNodeInScene(scene, parent.id, (n) => (n.type === 'group' ? swap(n) : n))
}

// ---------------------------------------------------------------------------
// Cross-Group Pathfinder Boolean Engine (Layers, Sibling Nodes, OR Cross-Group Nodes!)
// ---------------------------------------------------------------------------

function collectNodeWorldRings(
	node: VectorNode,
	parentWorldMat: Matrix2D,
	out: PolyRing[]
): void {
	if (!node.visible) return
	const m = multiplyMatrix(parentWorldMat, node.transform)
	if (node.type === 'group') {
		// Combine sibling children cleanly (honoring live Compound Shape op when present!)
		const groupOp: VectorShapeBooleanOp = node.compoundOp ?? 'unite'
		let groupAcc: PolyRing[] = []
		for (const ch of node.children) {
			const childRings: PolyRing[] = []
			collectNodeWorldRings(ch, m, childRings)
			if (childRings.length === 0) continue
			groupAcc = groupAcc.length === 0 ? childRings : booleanMultiRings(groupAcc, childRings, groupOp)
		}
		for (const r of groupAcc) out.push(r)
		return
	}
	if (node.type === 'text') return
	const spec: VectorPathSpec = node.type === 'path' ? node.path : primitiveNodeToPathSpec(node)
	const rings = extractPathSpecWorldRings(spec, m)
	for (const r of rings) out.push(r)
}

function getFirstAppearance(node: VectorNode): VectorAppearance | null {
	if (node.type === 'group') {
		for (const ch of node.children) {
			const a = getFirstAppearance(ch)
			if (a) return a
		}
		return null
	}
	return node.appearance
}

/** Extracts world-space oriented polygon rings + base Appearance from any `VectorTargetRef`. */
export function extractVectorTargetGeometry(
	doc: StudioDocument,
	target: VectorTargetRef
): { rings: PolyRing[]; appearance: VectorAppearance | null; strokeWidth: number } | null {
	const layer = doc.layers.find((l) => l.id === target.layerId)
	if (!layer) return null
	const scene = resolveLayerVectorScene(layer, doc.brandKit)
	if (!scene) return null
	const sceneToArt = sceneToArtboardMatrix(layer, scene)

	if (target.kind === 'layer') {
		const rings: PolyRing[] = []
		collectNodeWorldRings(scene.root, sceneToArt, rings)
		const appearance = getFirstAppearance(scene.root)
		const sw = appearance?.strokes[0]?.width ?? layer.shapeSpec?.strokeWidth ?? 0
		return { rings, appearance, strokeWidth: sw }
	}

	const info = findVectorNodeParentInfo(scene.root, target.nodeId)
	if (!info) return null
	const parentWorld = multiplyMatrix(sceneToArt, info.parentWorldMatrix)
	const rings: PolyRing[] = []
	collectNodeWorldRings(info.node, parentWorld, rings)
	const appearance = getFirstAppearance(info.node)
	const sw = appearance?.strokes[0]?.width ?? 0
	return { rings, appearance, strokeWidth: sw }
}

/**
 * Executes a Pathfinder Boolean (`unite | subtract | intersect | exclude`) across 2+ arbitrary
 * `VectorTargetRef`s — works identically for standalone layers, sibling nodes inside one Vector Group,
 * OR mixed cross-group `Ctrl+Shift+Click` selections!
 */
export function computeVectorTargetsBoolean(
	doc: StudioDocument,
	targets: readonly VectorTargetRef[],
	op: VectorShapeBooleanOp
): {
	path: VectorPathSpec
	x: number
	y: number
	width: number
	height: number
	appearance: VectorAppearance
} | null {
	if (targets.length < 2) return null
	const extracted = targets
		.map((ref) => extractVectorTargetGeometry(doc, ref))
		.filter((g): g is NonNullable<typeof g> => Boolean(g && g.rings.length > 0))
	if (extracted.length < 2) return null

	let acc = extracted[0]!.rings
	for (let i = 1; i < extracted.length; i++) {
		acc = booleanMultiRings(acc, extracted[i]!.rings, op)
	}
	const fitted = ringsToFittedVectorPath(acc, extracted[0]!.strokeWidth)
	if (!fitted) return null

	const baseAppearance: VectorAppearance = extracted[0]!.appearance ?? {
		fills: [
			{
				id: makeId('fill'),
				visible: true,
				opacity: 1,
				blendMode: 'normal',
				paint: { kind: 'solid', color: '#c4681e' }
			}
		],
		strokes: []
	}

	return {
		...fitted,
		appearance: structuredClone(baseAppearance)
	}
}

/** Builds a `VectorPathNode` positioned at artboard `(x, y)` from a boolean result. */
export function buildPathNodeFromBooleanResult(
	result: {
		path: VectorPathSpec
		x: number
		y: number
		appearance: VectorAppearance
	},
	name: string
): VectorPathNode {
	return {
		type: 'path',
		id: makeId('vbool'),
		name,
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: translateMatrix(result.x, result.y),
		path: result.path,
		appearance: result.appearance
	}
}

// ---------------------------------------------------------------------------
// Phase 2: 10-Op Planar Pathfinder, Compound Shapes, Compound Paths (Ctrl+8),
// Vector Clipping Groups (Ctrl+7) & Per-Layer Vector Mask Helpers
// ---------------------------------------------------------------------------

function extractPrimaryFillHex(appearance: VectorAppearance | null): string {
	const fill = appearance?.fills.find((f) => f.visible && f.paint.kind !== 'none')
	if (!fill) return 'none'
	if (fill.paint.kind === 'solid') return fill.paint.color
	if (fill.paint.kind === 'linear-gradient' || fill.paint.kind === 'radial-gradient') {
		return fill.paint.stops[0]?.color ?? '#c4681e'
	}
	return '#c4681e'
}

/** Extracts `ArrangementInputShape[]` (in artboard coordinates) for 1+ selected vector layers/nodes. */
export function extractDocumentArrangementInputs(
	doc: StudioDocument,
	targets: readonly VectorTargetRef[]
): ArrangementInputShape[] {
	const out: ArrangementInputShape[] = []
	for (let i = 0; i < targets.length; i++) {
		const ref = targets[i]!
		const geom = extractVectorTargetGeometry(doc, ref)
		if (!geom || geom.rings.length === 0) continue
		const appearance: VectorAppearance = geom.appearance
			? structuredClone(geom.appearance)
			: {
					fills: [
						{
							id: makeId('fill'),
							visible: true,
							opacity: 1,
							blendMode: 'normal',
							paint: { kind: 'solid', color: '#c4681e' }
						}
					],
					strokes: []
				}
		out.push({
			id: ref.kind === 'node' ? `${ref.layerId}:${ref.nodeId}` : ref.layerId,
			rings: geom.rings,
			fillColor: extractPrimaryFillHex(appearance),
			appearance,
			strokeWidth: geom.strokeWidth
		})
	}
	return out
}

/** Runs one of the 6 advanced Pathfinder ops (`divide | trim | merge | crop | outline | minus-back`) on selected document targets. */
export function computeDocumentAdvancedPathfinder(
	doc: StudioDocument,
	targets: readonly VectorTargetRef[],
	op: 'divide' | 'trim' | 'merge' | 'crop' | 'outline' | 'minus-back'
): PathfinderPieceResult[] {
	const inputs = extractDocumentArrangementInputs(doc, targets)
	if (inputs.length < 2) return []
	return computeAdvancedPathfinder(inputs, op)
}

/** Packages `PathfinderPieceResult[]` into a tightly framed `Vector Group` layer (or a single standalone shape layer when length === 1). */
export function buildVectorGroupLayerFromPieces(
	pieces: readonly PathfinderPieceResult[],
	groupName: string,
	templateLayer?: Layer
): Layer | null {
	if (pieces.length === 0) return null
	const artNodes = pieces.map((p) => pieceResultToArtboardNode(p))
	if (artNodes.length === 1 && templateLayer) {
		const promoted = tryPromoteArtboardLeafToShapeLayer(artNodes[0]!, templateLayer)
		if (promoted) return { ...promoted, name: groupName }
	}
	return buildVectorGroupLayerFromArtboardNodes(artNodes, groupName, templateLayer)
}

/**
 * **Non-Destructive Compound Shape (`Alt+Click` Pathfinder):** Wraps 2+ vector layers into a live
 * `VectorGroupNode` with `compoundOp` set so children stay individually movable via `Ctrl+Click`!
 */
export function createCompoundShapeGroupLayer(
	orderedLayers: readonly Layer[],
	brandKit: BrandKit | undefined,
	op: VectorShapeBooleanOp,
	groupName: string
): Layer | null {
	if (orderedLayers.length < 2) return null
	const usedIds = new Set<string>()
	const artNodes: VectorNode[] = []
	for (const l of orderedLayers) {
		const node = layerToArtboardNode(l, brandKit, usedIds)
		if (!node) return null
		artNodes.push(node)
	}
	return buildVectorGroupLayerFromArtboardNodes(
		artNodes,
		groupName,
		orderedLayers[orderedLayers.length - 1],
		4,
		{ compoundOp: op }
	)
}

/**
 * **Expand Compound Shape:** Evaluates a live `compoundOp` Vector Group into a single permanent,
 * clean cubic Bézier vector layer.
 */
export function expandCompoundShapeLayer(layer: Layer, brandKit?: BrandKit): Layer | null {
	const scene = layer.vectorScene ?? resolveLayerVectorScene(layer, brandKit)
	if (!scene || !scene.root.compoundOp || scene.root.children.length < 2) return null
	const sceneToArt = sceneToArtboardMatrix(layer, scene)
	const rings: PolyRing[] = []
	collectNodeWorldRings(scene.root, sceneToArt, rings)
	if (rings.length === 0) return null
	const appearance = getFirstAppearance(scene.root) ?? {
		fills: [
			{
				id: makeId('fill'),
				visible: true,
				opacity: 1,
				blendMode: 'normal',
				paint: { kind: 'solid', color: '#c4681e' }
			}
		],
		strokes: []
	}
	const sw = appearance.strokes[0]?.width ?? 0
	const fitted = ringsToFittedVectorPath(rings, sw)
	if (!fitted) return null
	const artNode: VectorPathNode = {
		type: 'path',
		id: makeId('vexp'),
		name: layer.name.replace(/\s*\(Compound\)$/i, '') || 'Expanded Shape',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: translateMatrix(fitted.x, fitted.y),
		path: fitted.path,
		appearance: structuredClone(appearance)
	}
	const promoted = promoteArtboardNodeToLayer(artNode, layer)
	return promoted ? { ...promoted, id: layer.id } : null
}

/**
 * **Compound Path (`Ctrl+8`):** Combines 2+ vector layers/nodes into ONE single `VectorPathSpec`
 * with `fillRule: 'evenodd'` so overlapping inner contours punch crisp holes and share a single
 * continuous gradient or solid fill!
 */
export function makeCompoundPathFromLayers(
	orderedLayers: readonly Layer[],
	brandKit: BrandKit | undefined,
	name = 'Compound Path'
): Layer | null {
	if (orderedLayers.length < 2) return null
	const allSubPaths: VectorPathSpec['subPaths'] = []
	let primaryAppearance: VectorAppearance | null = null
	let primaryStrokeW = 0

	const collectWorldSubPaths = (node: VectorNode, parentMat: Matrix2D) => {
		if (!node.visible) return
		const m = multiplyMatrix(parentMat, node.transform)
		if (node.type === 'group') {
			for (const ch of node.children) collectWorldSubPaths(ch, m)
			return
		}
		if (node.type === 'text') return
		if (!primaryAppearance) {
			primaryAppearance = node.appearance
			primaryStrokeW = node.appearance.strokes[0]?.width ?? 0
		}
		const spec = node.type === 'path' ? node.path : primitiveNodeToPathSpec(node)
		const worldSpec = transformVectorPath(spec, m)
		for (const sp of worldSpec.subPaths) {
			if (sp.nodes.length >= 2) {
				allSubPaths.push({
					...sp,
					id: makeId('sub'),
					nodes: sp.nodes.map((nd) => ({ ...nd, id: makeId('pt') }))
				})
			}
		}
	}

	for (const l of orderedLayers) {
		const scene = resolveLayerVectorScene(l, brandKit)
		if (!scene) continue
		collectWorldSubPaths(scene.root, sceneToArtboardMatrix(l, scene))
	}
	if (allSubPaths.length < 2) return null

	const combinedWorld: VectorPathSpec = {
		subPaths: allSubPaths,
		fillRule: 'evenodd',
		strokeLinejoin: 'round'
	}
	const app: VectorAppearance = primaryAppearance ?? {
		fills: [
			{
				id: makeId('fill'),
				visible: true,
				opacity: 1,
				blendMode: 'normal',
				paint: { kind: 'solid', color: '#c4681e' }
			}
		],
		strokes: []
	}
	const artNode: VectorPathNode = {
		type: 'path',
		id: makeId('vcmp'),
		name,
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		transform: IDENTITY_MATRIX,
		path: combinedWorld,
		appearance: structuredClone(app)
	}
	void primaryStrokeW
	return promoteArtboardNodeToLayer(artNode, orderedLayers[orderedLayers.length - 1]!)
}

/**
 * **Release Compound Path (`Alt+Shift+Ctrl+8`):** Splits a multi-subpath compound path back into
 * individual standalone vector layers at their exact artboard coordinates!
 */
export function releaseCompoundPathLayer(layer: Layer, brandKit?: BrandKit): Layer[] {
	const scene = resolveLayerVectorScene(layer, brandKit)
	if (!scene) return []
	const sceneToArt = sceneToArtboardMatrix(layer, scene)
	const out: Layer[] = []

	const walk = (node: VectorNode, parentMat: Matrix2D) => {
		const m = multiplyMatrix(parentMat, node.transform)
		if (node.type === 'group') {
			for (const ch of node.children) walk(ch, m)
			return
		}
		if (node.type !== 'path' || node.path.subPaths.length < 2) return
		const worldPath = transformVectorPath(node.path, m)
		for (let i = 0; i < worldPath.subPaths.length; i++) {
			const sp = worldPath.subPaths[i]!
			const artLeaf: VectorPathNode = {
				...node,
				id: makeId('vrel'),
				name: `${layer.name} ${i + 1}`,
				transform: IDENTITY_MATRIX,
				path: { ...worldPath, subPaths: [sp], fillRule: 'nonzero' }
			}
			const promoted = promoteArtboardNodeToLayer(artLeaf, layer)
			if (promoted) out.push(promoted)
		}
	}
	walk(scene.root, sceneToArt)
	return out
}

/**
 * **Vector Clipping Mask (`Ctrl+7`):** Absorbs 2+ vector layers into a `VectorGroupNode` with
 * `isClippingGroup: true` where the topmost selected shape clips all siblings below it while
 * every child remains individually movable via `Ctrl+Click`!
 */
export function makeVectorClippingGroupFromLayers(
	orderedLayers: readonly Layer[],
	brandKit: BrandKit | undefined,
	groupName = 'Clipping Group'
): Layer | null {
	if (orderedLayers.length < 2) return null
	const usedIds = new Set<string>()
	const artNodes: VectorNode[] = []
	for (const l of orderedLayers) {
		const node = layerToArtboardNode(l, brandKit, usedIds)
		if (!node) return null
		artNodes.push(node)
	}
	return buildVectorGroupLayerFromArtboardNodes(
		artNodes,
		groupName,
		orderedLayers[orderedLayers.length - 1],
		4,
		{ isClippingGroup: true }
	)
}

/** **Release Vector Clipping Mask (`Alt+Ctrl+7`):** Releases a clipping group back into standalone layers! */
export function releaseVectorClippingGroupLayer(layer: Layer, brandKit?: BrandKit): Layer[] {
	const scene = layer.vectorScene ?? resolveLayerVectorScene(layer, brandKit)
	if (!scene || !scene.root.isClippingGroup) return []
	return ungroupVectorGroupLayer(layer, brandKit)
}

/** Creates a crisp preset `VectorPathSpec` mask in layer-local `(0..width, 0..height)` coordinates. */
export function createDefaultVectorMaskPath(
	width: number,
	height: number,
	preset: 'circle' | 'rounded-rect' | 'rect' = 'circle'
): VectorPathSpec {
	const w = Math.max(16, width)
	const h = Math.max(16, height)
	const marginX = w * 0.12
	const marginY = h * 0.12
	const iw = Math.max(8, w - marginX * 2)
	const ih = Math.max(8, h - marginY * 2)
	const kind = preset === 'circle' ? 'ellipse' : preset
	const raw = convertShapeSpecToPath({
		kind,
		width: iw,
		height: ih,
		fillColor: '#ffffff',
		strokeColor: 'none',
		strokeWidth: 0,
		cornerRadius: preset === 'rounded-rect' ? Math.min(iw, ih) * 0.18 : 0
	})
	return transformVectorPath(raw, translateMatrix(marginX, marginY))
}
