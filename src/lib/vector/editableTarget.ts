// Unified Editable Vector Target (Standalone shapeSpec + VectorGroup Child Nodes)
// -------------------------------------------------------------------------------
// Description: Eliminates the shapeSpec vs. vectorScene split brain across Direct Select (A),
// Live Corners, Pen edit modes, Width Tool, Gradient/Freeform/Mesh annotators, Paint Bucket,
// Offset Path, Type on a Path, and Eyedropper — with exact affine transforms and safe
// undoable auto-detach for live Symbol Sets and Live Graphs on direct child geometry edits.

import { makeId } from '../id'
import type { Layer, StudioDocument, VectorPathSpec, VectorShapeSpec } from '../types'
import { convertShapeSpecToPath, hitTestVectorPath } from '../vectorPath'
import { buildVectorShapeSvg, buildVectorShapeSvgDataUrl } from '../vectorShapes'
import { computePathTightBounds, primitiveNodeToPathSpec, type RectBounds } from './bezierMath'
import { resolveLayerVectorScene, shapeSpecToVectorScene } from './legacyAdapter'
import { ensureShapeSpecAppearance, syncShapeSpecFromAppearance } from './recolorArtwork'
import { applyCornerRadiiToPath } from './liveCorners'
import {
	applyMatrixToPoint,
	computeMatrixScaleFactor,
	invertMatrix,
	multiplyMatrix
} from './matrix2d'
import { serializeVectorSceneToSvg } from './svgCodec'
import {
	findVectorNodeById,
	hitTestVectorSceneChildAt,
	updateVectorNodeInScene
} from './vectorRenderer'
import {
	artboardToSceneMatrix,
	layerPxToArtboardMatrix,
	reframeVectorSceneLayer,
	sceneToArtboardMatrix,
	syncVectorSceneLayerFields,
	type VectorTargetRef
} from './vectorSelection'
import type {
	Matrix2D,
	VectorAppearance,
	VectorCornerRadius,
	VectorGradientMeshSpec,
	VectorGroupNode,
	VectorIsolationState,
	VectorNode,
	VectorPaint,
	VectorPathNode,
	VectorPrimitiveNode,
	VectorScene
} from './vectorTypes'

export type LiveContainerLinkKind = 'symbolSet' | 'graphSpec'

export interface EditableVectorTarget {
	kind: 'shape-spec' | 'scene-node'
	layer: Layer
	/** Set when `kind === 'scene-node'`. */
	nodeId?: string
	/** Editable path in target-local coordinates (layer px for shape-spec, node-local scene units for scene-node). */
	path: VectorPathSpec
	/** Optional un-filleted corner base path in target-local coordinates. */
	cornerBasePath?: VectorPathSpec
	cornerRadii?: VectorCornerRadius[]
	/** Resolved appearance stack (fills, strokes, effects, etc.). */
	appearance: VectorAppearance
	/** Optional bicubic Gradient Mesh in target-local coordinates. */
	mesh?: VectorGradientMeshSpec
	/** Exact affine transform mapping target-local coordinates -> Artboard pixels. */
	localToArt: Matrix2D
	/** Exact inverse affine transform mapping Artboard pixels -> target-local coordinates. */
	artToLocal: Matrix2D
	/** Target-local units per 1 artboard pixel (for uniform screen-space hit tolerances). */
	localUnitsPerArtPx: number
	/** Present when editing child geometry will auto-detach a live Symbol Set or Live Graph. */
	liveLinkKind?: LiveContainerLinkKind
}

export function getLiveLinkDetachToast(
	kind: LiveContainerLinkKind | null | undefined
): string | null {
	if (kind === 'symbolSet') return 'Detached from Symbol Set · Ctrl+Z to restore'
	if (kind === 'graphSpec') return 'Expanded live Graph · Ctrl+Z to restore'
	return null
}

export function getSceneLiveLinkKind(
	scene?: VectorScene | null
): LiveContainerLinkKind | undefined {
	if (!scene) return undefined
	if (scene.root.symbolSet) return 'symbolSet'
	if (scene.root.graphSpec) return 'graphSpec'
	return undefined
}

/**
 * Strips live `symbolSet` or `graphSpec` regeneration metadata when the user directly edits
 * child geometry inside the scene, preserving all materialized vector paths cleanly.
 */
export function detachLiveContainerLink(scene: VectorScene): {
	scene: VectorScene
	detachedKind: LiveContainerLinkKind | null
} {
	if (!scene.root.symbolSet && !scene.root.graphSpec) {
		return { scene, detachedKind: null }
	}
	const detachedKind: LiveContainerLinkKind = scene.root.symbolSet ? 'symbolSet' : 'graphSpec'
	const nextRoot: VectorGroupNode = { ...scene.root }
	if (nextRoot.symbolSet) delete nextRoot.symbolSet
	if (nextRoot.graphSpec) delete nextRoot.graphSpec
	return {
		scene: { ...scene, root: nextRoot },
		detachedKind
	}
}

export function targetLocalToArt(
	target: Pick<EditableVectorTarget, 'localToArt'>,
	lx: number,
	ly: number
): { ax: number; ay: number } {
	const pt = applyMatrixToPoint(target.localToArt, lx, ly)
	return { ax: pt.x, ay: pt.y }
}

export function artToTargetLocal(
	target: Pick<EditableVectorTarget, 'artToLocal'>,
	ax: number,
	ay: number
): { lx: number; ly: number } {
	const pt = applyMatrixToPoint(target.artToLocal, ax, ay)
	return { lx: pt.x, ly: pt.y }
}

export function hitToleranceForTarget(
	target: Pick<EditableVectorTarget, 'localUnitsPerArtPx'>,
	camZoom: number,
	screenPx = 10
): number {
	return (screenPx / Math.max(0.1, camZoom)) * Math.max(1e-4, target.localUnitsPerArtPx)
}

export function getEditableTargetLocalBounds(target: EditableVectorTarget): RectBounds {
	const b = computePathTightBounds(target.path)
	if (b) return b
	if (target.kind === 'shape-spec' && target.layer.shapeSpec) {
		return {
			minX: 0,
			minY: 0,
			maxX: target.layer.shapeSpec.width,
			maxY: target.layer.shapeSpec.height
		}
	}
	return { minX: 0, minY: 0, maxX: target.layer.width, maxY: target.layer.height }
}

export function resolveEditableVectorTargetFromShapeLayer(
	layer: Layer
): EditableVectorTarget | null {
	if (layer.kind !== 'svg' || !layer.shapeSpec) return null
	const localToArt = layerPxToArtboardMatrix(layer)
	const artToLocal = invertMatrix(localToArt)
	if (!artToLocal) return null
	const path = layer.shapeSpec.path
		? structuredClone(layer.shapeSpec.path)
		: convertShapeSpecToPath(layer.shapeSpec)
	return {
		kind: 'shape-spec',
		layer,
		path,
		cornerBasePath: layer.shapeSpec.cornerBasePath
			? structuredClone(layer.shapeSpec.cornerBasePath)
			: undefined,
		cornerRadii: layer.shapeSpec.cornerRadii
			? structuredClone(layer.shapeSpec.cornerRadii)
			: undefined,
		appearance: ensureShapeSpecAppearance(layer.shapeSpec),
		mesh: layer.shapeSpec.mesh ? structuredClone(layer.shapeSpec.mesh) : undefined,
		localToArt,
		artToLocal,
		localUnitsPerArtPx: computeMatrixScaleFactor(artToLocal)
	}
}

function collectEditableLeafNodeIds(node: VectorNode, out: string[]): void {
	if (!node.visible || node.locked) return
	if (node.type === 'group') {
		for (const ch of node.children) collectEditableLeafNodeIds(ch, out)
		return
	}
	if (node.type === 'path' || node.type === 'primitive') {
		out.push(node.id)
	}
}

export function resolveEditableVectorTargetFromNode(
	layer: Layer,
	nodeId: string,
	brandKit?: StudioDocument['brandKit']
): EditableVectorTarget | null {
	const scene = layer.vectorScene ?? resolveLayerVectorScene(layer, brandKit)
	if (!scene) return null
	const found = findVectorNodeById(scene.root, nodeId)
	if (!found) return null
	const node = found.node
	if (node.type !== 'path' && node.type !== 'primitive') return null
	const sceneToArt = sceneToArtboardMatrix(layer, scene)
	const localToArt = multiplyMatrix(sceneToArt, found.worldMatrix)
	const artToLocal = invertMatrix(localToArt)
	if (!artToLocal) return null
	const path = node.type === 'path' ? structuredClone(node.path) : primitiveNodeToPathSpec(node)
	return {
		kind: 'scene-node',
		layer,
		nodeId: node.id,
		path,
		cornerBasePath:
			node.type === 'path' && node.cornerBasePath
				? structuredClone(node.cornerBasePath)
				: undefined,
		cornerRadii:
			node.type === 'path' && node.cornerRadii ? structuredClone(node.cornerRadii) : undefined,
		appearance: structuredClone(node.appearance),
		mesh: node.type === 'path' && node.mesh ? structuredClone(node.mesh) : undefined,
		localToArt,
		artToLocal,
		localUnitsPerArtPx: computeMatrixScaleFactor(artToLocal),
		liveLinkKind: getSceneLiveLinkKind(scene)
	}
}

/**
 * Resolves the single currently active `EditableVectorTarget` across:
 * 1. Isolated group selected child node
 * 2. Direct-Pierced / inline-tree selected child node (`selectedVectorTargets`)
 * 3. Active standalone `shapeSpec` layer
 * 4. Active single-leaf `vectorScene` layer (or first leaf when `fallbackToFirstLeaf` is true)
 */
export function resolveActiveEditableVectorTarget(
	doc: StudioDocument,
	selectedVectorTargets: readonly VectorTargetRef[] = [],
	vectorIsolation: VectorIsolationState | null = null,
	opts?: { allowLocked?: boolean; fallbackToFirstLeaf?: boolean }
): EditableVectorTarget | null {
	const allowLocked = Boolean(opts?.allowLocked)

	// 1. Vector Isolation selected child node
	if (vectorIsolation && vectorIsolation.selectedNodeIds.length > 0) {
		const isoLayer = doc.layers.find((l) => l.id === vectorIsolation.layerId)
		if (isoLayer && isoLayer.visible && (allowLocked || !isoLayer.locked)) {
			for (const nid of vectorIsolation.selectedNodeIds) {
				const resolved = resolveEditableVectorTargetFromNode(isoLayer, nid, doc.brandKit)
				if (resolved) return resolved
			}
		}
	}

	// 2. Direct Pierce / Inline Tree selected child node
	for (const ref of selectedVectorTargets) {
		if (ref.kind !== 'node') continue
		const layer = doc.layers.find((l) => l.id === ref.layerId)
		if (!layer || !layer.visible || (!allowLocked && layer.locked)) continue
		const resolved = resolveEditableVectorTargetFromNode(layer, ref.nodeId, doc.brandKit)
		if (resolved) return resolved
	}

	// 3. Selected layer: standalone shapeSpec OR vectorScene
	const selLayer = doc.layers.find((l) => l.id === doc.selectedLayerId)
	if (!selLayer || !selLayer.visible || (!allowLocked && selLayer.locked)) return null
	if (selLayer.kind === 'svg' && selLayer.shapeSpec) {
		return resolveEditableVectorTargetFromShapeLayer(selLayer)
	}
	if (selLayer.vectorScene) {
		const leaves: string[] = []
		collectEditableLeafNodeIds(selLayer.vectorScene.root, leaves)
		if (leaves.length === 1 || (opts?.fallbackToFirstLeaf && leaves.length > 0)) {
			return resolveEditableVectorTargetFromNode(selLayer, leaves[0]!, doc.brandKit)
		}
	}
	return null
}

/**
 * Picks the topmost editable vector target (`shapeSpec` or nested `VectorPathNode`/`VectorPrimitiveNode`)
 * under artboard coordinates `(ax, ay)` — powers Illustrator-style white arrow (`A`), Pen edits,
 * Width Tool, Gradient/Mesh annotators, and Paint Bucket directly inside ANY Vector Group!
 */
export function pickEditableVectorTargetAt(
	doc: StudioDocument,
	ax: number,
	ay: number,
	tolArtPx = 8,
	outlineOnly = false
): EditableVectorTarget | null {
	for (let i = doc.layers.length - 1; i >= 0; i--) {
		const layer = doc.layers[i]!
		if (!layer.visible || layer.locked || layer.kind === 'adjustment') continue

		if (layer.kind === 'svg' && layer.shapeSpec) {
			const target = resolveEditableVectorTargetFromShapeLayer(layer)
			if (!target) continue
			const loc = artToTargetLocal(target, ax, ay)
			const tolLocal = Math.max(0.5, tolArtPx * target.localUnitsPerArtPx)
			const pathHit = hitTestVectorPath(target.path, loc.lx, loc.ly, tolLocal)
			if (pathHit) return target
			if (!outlineOnly) {
				const b = getEditableTargetLocalBounds(target)
				if (
					loc.lx >= b.minX - tolLocal &&
					loc.lx <= b.maxX + tolLocal &&
					loc.ly >= b.minY - tolLocal &&
					loc.ly <= b.maxY + tolLocal
				) {
					const scene = shapeSpecToVectorScene(layer.shapeSpec)
					const artToScene = artboardToSceneMatrix(layer, scene)
					if (artToScene) {
						const pt = applyMatrixToPoint(artToScene, ax, ay)
						const scTol = Math.max(0.5, tolArtPx * computeMatrixScaleFactor(artToScene))
						const leaf = hitTestVectorSceneChildAt(scene, [], pt.x, pt.y, scTol, false, true)
						if (leaf) return target
					} else {
						return target
					}
				}
			}
			continue
		}

		if (layer.vectorScene) {
			const scene = layer.vectorScene
			const artToScene = artboardToSceneMatrix(layer, scene)
			if (!artToScene) continue
			const pt = applyMatrixToPoint(artToScene, ax, ay)
			const scTol = Math.max(0.5, tolArtPx * computeMatrixScaleFactor(artToScene))
			const hitLeaf = hitTestVectorSceneChildAt(scene, [], pt.x, pt.y, scTol, outlineOnly, true)
			if (hitLeaf && (hitLeaf.type === 'path' || hitLeaf.type === 'primitive')) {
				const resolved = resolveEditableVectorTargetFromNode(layer, hitLeaf.id, doc.brandKit)
				if (resolved) return resolved
			}
		}
	}
	return null
}

function promoteNodeToPathNode(
	node: VectorPathNode | VectorPrimitiveNode,
	nextPath: VectorPathSpec
): VectorPathNode {
	if (node.type === 'path') {
		return {
			...node,
			path: structuredClone(nextPath)
		}
	}
	return {
		id: node.id,
		name: node.name,
		visible: node.visible,
		locked: node.locked,
		opacity: node.opacity,
		blendMode: node.blendMode,
		transform: node.transform,
		...(node.clipPath ? { clipPath: node.clipPath } : {}),
		...(node.clipTransform ? { clipTransform: node.clipTransform } : {}),
		type: 'path',
		path: structuredClone(nextPath),
		appearance: structuredClone(node.appearance)
	}
}

export function buildEditableTargetPathPatch(
	origLayer: Layer,
	target: Pick<EditableVectorTarget, 'kind' | 'nodeId'>,
	nextPath: VectorPathSpec,
	opts?: { reframe?: boolean; clearCornerRadii?: boolean }
): { patch: Partial<Layer>; detachedKind: LiveContainerLinkKind | null } | null {
	if (target.kind === 'shape-spec') {
		if (!origLayer.shapeSpec) return null
		const nextSpec: VectorShapeSpec = {
			...origLayer.shapeSpec,
			kind: 'path',
			path: structuredClone(nextPath),
			...(opts?.clearCornerRadii ? { cornerBasePath: undefined, cornerRadii: undefined } : {})
		}
		return {
			patch: {
				shapeSpec: nextSpec,
				svgMarkup: buildVectorShapeSvg(nextSpec),
				srcDataUrl: buildVectorShapeSvgDataUrl(nextSpec)
			},
			detachedKind: null
		}
	}

	if (!origLayer.vectorScene || !target.nodeId) return null
	const updatedScene = updateVectorNodeInScene(origLayer.vectorScene, target.nodeId, (n) => {
		if (n.type !== 'path' && n.type !== 'primitive') return n
		const promoted = promoteNodeToPathNode(n, nextPath)
		if (opts?.clearCornerRadii) {
			const clean: VectorPathNode = { ...promoted }
			delete clean.cornerBasePath
			delete clean.cornerRadii
			return clean
		}
		return promoted
	})
	const { scene: detachedScene, detachedKind } = detachLiveContainerLink(updatedScene)
	if (opts?.reframe !== false) {
		const reframed = reframeVectorSceneLayer(origLayer, detachedScene)
		return {
			patch: {
				x: reframed.x,
				y: reframed.y,
				width: reframed.width,
				height: reframed.height,
				vectorScene: reframed.vectorScene,
				svgMarkup: reframed.svgMarkup,
				srcDataUrl: reframed.srcDataUrl
			},
			detachedKind
		}
	}
	return {
		patch: syncVectorSceneLayerFields(detachedScene),
		detachedKind
	}
}

export function buildEditableTargetCornerRadiiPatch(
	origLayer: Layer,
	target: Pick<EditableVectorTarget, 'kind' | 'nodeId' | 'path' | 'cornerBasePath'>,
	cornerRadii: VectorCornerRadius[]
): { patch: Partial<Layer>; detachedKind: LiveContainerLinkKind | null } | null {
	const basePath = target.cornerBasePath
		? structuredClone(target.cornerBasePath)
		: structuredClone(target.path)
	const filleted = applyCornerRadiiToPath(basePath, cornerRadii)

	if (target.kind === 'shape-spec') {
		if (!origLayer.shapeSpec) return null
		const nextSpec: VectorShapeSpec = {
			...origLayer.shapeSpec,
			kind: 'path',
			path: filleted,
			cornerBasePath: basePath,
			cornerRadii: structuredClone(cornerRadii)
		}
		return {
			patch: {
				shapeSpec: nextSpec,
				svgMarkup: buildVectorShapeSvg(nextSpec),
				srcDataUrl: buildVectorShapeSvgDataUrl(nextSpec)
			},
			detachedKind: null
		}
	}

	if (!origLayer.vectorScene || !target.nodeId) return null
	const updatedScene = updateVectorNodeInScene(origLayer.vectorScene, target.nodeId, (n) => {
		if (n.type !== 'path' && n.type !== 'primitive') return n
		const promoted = promoteNodeToPathNode(n, filleted)
		return {
			...promoted,
			cornerBasePath: basePath,
			cornerRadii: structuredClone(cornerRadii)
		}
	})
	const { scene: detachedScene, detachedKind } = detachLiveContainerLink(updatedScene)
	const reframed = reframeVectorSceneLayer(origLayer, detachedScene)
	return {
		patch: {
			x: reframed.x,
			y: reframed.y,
			width: reframed.width,
			height: reframed.height,
			vectorScene: reframed.vectorScene,
			svgMarkup: reframed.svgMarkup,
			srcDataUrl: reframed.srcDataUrl
		},
		detachedKind
	}
}

export function buildEditableTargetAppearancePatch(
	origLayer: Layer,
	target: Pick<EditableVectorTarget, 'kind' | 'nodeId'>,
	appearance: VectorAppearance
): { patch: Partial<Layer>; detachedKind: LiveContainerLinkKind | null } | null {
	if (target.kind === 'shape-spec') {
		if (!origLayer.shapeSpec) return null
		const nextSpec = syncShapeSpecFromAppearance(origLayer.shapeSpec, structuredClone(appearance))
		const svgMarkup = serializeVectorSceneToSvg(shapeSpecToVectorScene(nextSpec))
		return {
			patch: {
				shapeSpec: nextSpec,
				svgMarkup,
				srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`
			},
			detachedKind: null
		}
	}

	if (!origLayer.vectorScene || !target.nodeId) return null
	const updatedScene = updateVectorNodeInScene(origLayer.vectorScene, target.nodeId, (n) => {
		if (n.type === 'group') return n
		return { ...n, appearance: structuredClone(appearance) }
	})
	const { scene: detachedScene, detachedKind } = detachLiveContainerLink(updatedScene)
	return {
		patch: syncVectorSceneLayerFields(detachedScene),
		detachedKind
	}
}

export function buildEditableTargetFillPaintPatch(
	origLayer: Layer,
	target: Pick<EditableVectorTarget, 'kind' | 'nodeId' | 'appearance'>,
	paint: VectorPaint
): { patch: Partial<Layer>; detachedKind: LiveContainerLinkKind | null } | null {
	const app = structuredClone(target.appearance)
	if (app.fills.length === 0) {
		app.fills.push({
			id: makeId('vfill'),
			visible: true,
			paint: structuredClone(paint),
			opacity: 1,
			blendMode: 'normal'
		})
	} else {
		app.fills[0] = {
			...app.fills[0]!,
			visible: paint.kind !== 'none',
			paint: structuredClone(paint)
		}
	}
	return buildEditableTargetAppearancePatch(origLayer, target, app)
}

export function buildEditableTargetMeshPatch(
	origLayer: Layer,
	target: Pick<EditableVectorTarget, 'kind' | 'nodeId' | 'path'>,
	mesh: VectorGradientMeshSpec | undefined
): { patch: Partial<Layer>; detachedKind: LiveContainerLinkKind | null } | null {
	if (target.kind === 'shape-spec') {
		if (!origLayer.shapeSpec) return null
		const nextSpec: VectorShapeSpec = {
			...origLayer.shapeSpec,
			mesh: mesh ? structuredClone(mesh) : undefined
		}
		const svgMarkup = serializeVectorSceneToSvg(shapeSpecToVectorScene(nextSpec))
		return {
			patch: {
				shapeSpec: nextSpec,
				svgMarkup,
				srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`
			},
			detachedKind: null
		}
	}

	if (!origLayer.vectorScene || !target.nodeId) return null
	const updatedScene = updateVectorNodeInScene(origLayer.vectorScene, target.nodeId, (n) => {
		if (n.type !== 'path' && n.type !== 'primitive') return n
		const promoted = promoteNodeToPathNode(
			n,
			n.type === 'path' ? n.path : primitiveNodeToPathSpec(n)
		)
		const next: VectorPathNode = { ...promoted }
		if (mesh) next.mesh = structuredClone(mesh)
		else delete next.mesh
		return next
	})
	const { scene: detachedScene, detachedKind } = detachLiveContainerLink(updatedScene)
	return {
		patch: syncVectorSceneLayerFields(detachedScene),
		detachedKind
	}
}
