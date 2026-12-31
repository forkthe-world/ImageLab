// Unified Vector Selection, Exact Artboard Transforms & Direct Pierce
// -------------------------------------------------------------------
// Description: Provides VectorTargetRef (layer OR deep nested VectorNode), exact affine
// transforms between VectorNode/VectorScene/Layer/Artboard spaces, Ctrl+Click Direct Pierce
// hit-testing across all vector layers, stroke-aware bounds, and zero-shift scene reframing.

import { makeId } from '../id'
import type { BrandKit, Layer, StudioDocument } from '../types'
import {
	computePathTightBounds,
	mergeBounds,
	primitiveNodeToPathSpec,
	type RectBounds
} from './bezierMath'
import { resolveLayerVectorScene } from './legacyAdapter'
import {
	applyMatrixToPoint,
	applyMatrixToVector,
	computeMatrixScaleFactor,
	IDENTITY_MATRIX,
	invertMatrix,
	isIdentityMatrix,
	multiplyMatrix,
	rotateMatrix,
	scaleMatrix,
	translateMatrix
} from './matrix2d'
import { serializeVectorSceneToSvg } from './svgCodec'
import {
	findVectorNodeById,
	hitTestVectorSceneChildAt,
	updateVectorNodeInScene
} from './vectorRenderer'
import type { Matrix2D, VectorGroupNode, VectorNode, VectorPaint, VectorScene } from './vectorTypes'

/**
 * Unified vector selection reference: targets either a standalone vector `Layer` or a specific
 * `VectorNode` (path, primitive, text, or nested sub-group) inside any `VectorScene` layer.
 */
export type VectorTargetRef =
	{ kind: 'layer'; layerId: string } | { kind: 'node'; layerId: string; nodeId: string }

export function vectorTargetKey(ref: VectorTargetRef): string {
	return ref.kind === 'layer' ? `layer:${ref.layerId}` : `node:${ref.layerId}:${ref.nodeId}`
}

export function sameVectorTarget(a: VectorTargetRef, b: VectorTargetRef): boolean {
	if (a.kind !== b.kind || a.layerId !== b.layerId) return false
	return a.kind === 'layer' || (b.kind === 'node' && a.nodeId === b.nodeId)
}

export function dedupeVectorTargets(refs: readonly VectorTargetRef[]): VectorTargetRef[] {
	const seen = new Set<string>()
	const out: VectorTargetRef[] = []
	for (const r of refs) {
		const k = vectorTargetKey(r)
		if (seen.has(k)) continue
		seen.add(k)
		out.push(r)
	}
	return out
}

/** True when `layer` is an explicit multi-shape/scene Vector Group (not a single primitive shapeSpec). */
export function isVectorGroupLayer(layer: Layer): boolean {
	return Boolean(layer.vectorScene && !layer.shapeSpec && !layer.proceduralSpec)
}

/** True when `layer` can be represented cleanly as a `VectorScene` (shape, path, group, procedural, SVG). */
export function isVectorCapableLayer(layer: Layer, brandKit?: BrandKit): boolean {
	if (layer.kind === 'adjustment' || layer.kind === 'smart' || layer.kind === 'text') return false
	if (layer.vectorScene) return true
	if (layer.shapeSpec && !layer.shapeSpec.patternFill) return true
	return Boolean(resolveLayerVectorScene(layer, brandKit))
}

/** Maps Layer local pixels `[0..layer.width, 0..layer.height]` into Artboard pixels. */
export function layerPxToArtboardMatrix(layer: Layer): Matrix2D {
	const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
	const cx = layer.x + layer.width * absSx * 0.5
	const cy = layer.y + layer.height * absSy * 0.5
	const sx = (layer.scaleX < 0 ? -1 : 1) * absSx
	const sy = (layer.scaleY < 0 ? -1 : 1) * absSy
	let m: Matrix2D = translateMatrix(cx, cy)
	if (layer.rotation) m = multiplyMatrix(m, rotateMatrix(layer.rotation))
	m = multiplyMatrix(m, scaleMatrix(sx, sy))
	m = multiplyMatrix(m, translateMatrix(-layer.width * 0.5, -layer.height * 0.5))
	return m
}

/** Maps a `VectorScene`'s viewBox coordinates into Layer local pixels. */
export function sceneToLayerPxMatrix(layer: Layer, scene: VectorScene): Matrix2D {
	const vb = scene.viewBox
	let m: Matrix2D = scaleMatrix(
		layer.width / Math.max(1e-4, vb.width),
		layer.height / Math.max(1e-4, vb.height)
	)
	if (vb.x !== 0 || vb.y !== 0) {
		m = multiplyMatrix(m, translateMatrix(-vb.x, -vb.y))
	}
	return m
}

/** Maps a `VectorScene`'s viewBox coordinates directly into Artboard pixels. */
export function sceneToArtboardMatrix(layer: Layer, scene: VectorScene): Matrix2D {
	return multiplyMatrix(layerPxToArtboardMatrix(layer), sceneToLayerPxMatrix(layer, scene))
}

/** Maps Artboard pixels directly into a `VectorScene`'s viewBox coordinates. */
export function artboardToSceneMatrix(layer: Layer, scene: VectorScene): Matrix2D | null {
	return invertMatrix(sceneToArtboardMatrix(layer, scene))
}

/**
 * Exact stroke-aware analytic tight bounds of any `VectorNode` (optionally including hidden nodes
 * so toggling visibility inside a Vector Group never shifts or crops sibling geometry).
 */
export function computeVectorNodeFullBounds(
	node: VectorNode,
	parentMatrix: Matrix2D = IDENTITY_MATRIX,
	includeHidden = true
): RectBounds | null {
	if (!includeHidden && !node.visible) return null
	const m = multiplyMatrix(parentMatrix, node.transform)
	if (node.type === 'group') {
		let acc: RectBounds | null = null
		for (const ch of node.children) {
			acc = mergeBounds(acc, computeVectorNodeFullBounds(ch, m, includeHidden))
		}
		return acc
	}
	let raw: RectBounds | null = null
	if (node.type === 'path') {
		raw = computePathTightBounds(node.path, m)
	} else if (node.type === 'primitive') {
		raw = computePathTightBounds(primitiveNodeToPathSpec(node), m)
	} else {
		const w = node.boxWidth ?? Math.max(node.fontSize * 0.6 * node.text.length, node.fontSize)
		const h = node.boxHeight ?? node.fontSize * (node.lineHeight || 1.15)
		const corners = [
			applyMatrixToPoint(m, node.x, node.y - node.fontSize),
			applyMatrixToPoint(m, node.x + w, node.y - node.fontSize),
			applyMatrixToPoint(m, node.x + w, node.y - node.fontSize + h),
			applyMatrixToPoint(m, node.x, node.y - node.fontSize + h)
		]
		raw = {
			minX: Math.min(...corners.map((c) => c.x)),
			minY: Math.min(...corners.map((c) => c.y)),
			maxX: Math.max(...corners.map((c) => c.x)),
			maxY: Math.max(...corners.map((c) => c.y))
		}
	}
	if (!raw) return null
	const maxStroke = node.appearance.strokes.reduce(
		(mx, s) =>
			s.visible && s.paint.kind !== 'none'
				? Math.max(mx, s.align === 'outside' ? s.width * 2 : s.width)
				: mx,
		0
	)
	const pad = maxStroke > 0 ? maxStroke * 0.55 * computeMatrixScaleFactor(m) : 0
	if (pad <= 0) return raw
	return {
		minX: raw.minX - pad,
		minY: raw.minY - pad,
		maxX: raw.maxX + pad,
		maxY: raw.maxY + pad
	}
}

/** Computes the exact artboard-space bounding box of a `VectorTargetRef`. */
export function computeVectorTargetWorldBounds(
	doc: StudioDocument,
	target: VectorTargetRef
): RectBounds | null {
	const layer = doc.layers.find((l) => l.id === target.layerId)
	if (!layer) return null
	const scene = resolveLayerVectorScene(layer, doc.brandKit)
	if (!scene) {
		const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
		const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
		return {
			minX: layer.x,
			minY: layer.y,
			maxX: layer.x + layer.width * absSx,
			maxY: layer.y + layer.height * absSy
		}
	}
	const sceneToArt = sceneToArtboardMatrix(layer, scene)
	if (target.kind === 'layer') {
		return computeVectorNodeFullBounds(scene.root, sceneToArt, true)
	}
	const found = findVectorNodeById(scene.root, target.nodeId)
	if (!found) return null
	// `found.worldMatrix` already includes `found.node.transform`, so pass parent matrix via invert or evaluate with identity
	const invLocal = invertMatrix(found.node.transform)
	const parentWorld = invLocal ? multiplyMatrix(found.worldMatrix, invLocal) : IDENTITY_MATRIX
	return computeVectorNodeFullBounds(found.node, multiplyMatrix(sceneToArt, parentWorld), true)
}

/**
 * Finds the exact parent matrix (in scene coordinates, excluding the target node's own `transform`)
 * and parent `VectorGroupNode` for `nodeId`.
 */
export function findVectorNodeParentInfo(
	root: VectorGroupNode,
	nodeId: string
): {
	parent: VectorGroupNode
	index: number
	node: VectorNode
	parentWorldMatrix: Matrix2D
} | null {
	const walk = (
		grp: VectorGroupNode,
		grpWorldMat: Matrix2D
	): {
		parent: VectorGroupNode
		index: number
		node: VectorNode
		parentWorldMatrix: Matrix2D
	} | null => {
		for (let i = 0; i < grp.children.length; i++) {
			const ch = grp.children[i]!
			if (ch.id === nodeId) {
				return { parent: grp, index: i, node: ch, parentWorldMatrix: grpWorldMat }
			}
			if (ch.type === 'group') {
				const found = walk(ch, multiplyMatrix(grpWorldMat, ch.transform))
				if (found) return found
			}
		}
		return null
	}
	return walk(root, root.transform)
}

/**
 * `Ctrl+Click` Direct Pierce hit-testing across ALL visible, unlocked vector layers top-to-bottom.
 * Picks the exact topmost leaf `VectorNode` inside any Vector Group without entering modal Isolation;
 * returns `{ kind: 'layer', layerId }` for standalone single-shape layers so cross-group multi-selection
 * works seamlessly across standalone shapes and grouped shapes alike.
 */
export function pierceHitTestVectorTarget(
	doc: StudioDocument,
	artX: number,
	artY: number,
	toleranceArtPx = 6,
	outlineOnly = false
): VectorTargetRef | null {
	for (let i = doc.layers.length - 1; i >= 0; i--) {
		const layer = doc.layers[i]!
		if (!layer.visible || layer.locked || layer.kind === 'adjustment') continue
		const scene = resolveLayerVectorScene(layer, doc.brandKit)
		if (!scene) continue
		const artToScene = artboardToSceneMatrix(layer, scene)
		if (!artToScene) continue
		const pt = applyMatrixToPoint(artToScene, artX, artY)
		const sceneScale = computeMatrixScaleFactor(artToScene)
		const sceneTol = Math.max(0.5, toleranceArtPx * sceneScale)
		const hitLeaf = hitTestVectorSceneChildAt(scene, [], pt.x, pt.y, sceneTol, outlineOnly, true)
		if (!hitLeaf) continue
		if (isVectorGroupLayer(layer) || countVectorSceneLeaves(scene.root) > 1) {
			return { kind: 'node', layerId: layer.id, nodeId: hitLeaf.id }
		}
		return { kind: 'layer', layerId: layer.id }
	}
	return null
}

/** Counts drawable leaf nodes (paths, primitives, text) recursively inside a Vector Group. */
export function countVectorSceneLeaves(node: VectorNode): number {
	if (node.type !== 'group') return 1
	let total = 0
	for (const ch of node.children) total += countVectorSceneLeaves(ch)
	return total
}

/** Collects visible, unlocked drawable leaf nodes (`path` / `primitive`) inside a Vector Group as `VectorTargetRef[]`. */
export function collectVectorSceneLeafTargets(layer: Layer): VectorTargetRef[] {
	if (!layer.vectorScene || layer.locked) return []
	const out: VectorTargetRef[] = []
	const walk = (node: VectorNode) => {
		if (!node.visible || node.locked) return
		if (node.type === 'group') {
			for (const ch of node.children) walk(ch)
			return
		}
		if (node.type === 'path' || node.type === 'primitive') {
			out.push({ kind: 'node', layerId: layer.id, nodeId: node.id })
		}
	}
	walk(layer.vectorScene.root)
	return out
}

/** Recursively removes empty nested sub-groups after leaf nodes are pruned from a `VectorScene`. */
export function pruneEmptyVectorGroups(group: VectorGroupNode): VectorGroupNode {
	const nextChildren: VectorNode[] = []
	for (const ch of group.children) {
		if (ch.type === 'group') {
			const cleaned = pruneEmptyVectorGroups(ch)
			if (cleaned.children.length > 0) nextChildren.push(cleaned)
		} else {
			nextChildren.push(ch)
		}
	}
	return { ...group, children: nextChildren }
}

/** Builds synchronized `vectorScene`, `svgMarkup`, and `srcDataUrl` fields for a Vector Group layer. */
export function syncVectorSceneLayerFields(
	scene: VectorScene
): Pick<Layer, 'vectorScene' | 'svgMarkup' | 'srcDataUrl'> {
	const inlineSvg = serializeVectorSceneToSvg(scene)
	return {
		vectorScene: scene,
		svgMarkup: inlineSvg,
		srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(inlineSvg)}`
	}
}

/**
 * Tightly reframes a `VectorScene` layer to its updated scene geometry with ZERO artboard-space
 * drift — mathematically exact even when the parent Vector Group is rotated, scaled, or flipped!
 */
export function reframeVectorSceneLayer(layer: Layer, nextScene: VectorScene, padPx = 4): Layer {
	const bounds = computeVectorNodeFullBounds(nextScene.root, IDENTITY_MATRIX, true)
	if (!bounds) {
		return {
			...layer,
			...syncVectorSceneLayerFields(nextScene)
		}
	}

	const oldVb = nextScene.viewBox
	const oldScaleToPxX = layer.width / Math.max(1e-4, oldVb.width)
	const oldScaleToPxY = layer.height / Math.max(1e-4, oldVb.height)
	const padSceneX = padPx / Math.max(1e-4, oldScaleToPxX)
	const padSceneY = padPx / Math.max(1e-4, oldScaleToPxY)

	const vbMinX = bounds.minX - padSceneX
	const vbMinY = bounds.minY - padSceneY
	const vbNewW = Math.max(
		16 / Math.max(1e-4, oldScaleToPxX),
		bounds.maxX - bounds.minX + padSceneX * 2
	)
	const vbNewH = Math.max(
		16 / Math.max(1e-4, oldScaleToPxY),
		bounds.maxY - bounds.minY + padSceneY * 2
	)

	const newW = Math.max(16, vbNewW * oldScaleToPxX)
	const newH = Math.max(16, vbNewH * oldScaleToPxY)

	// Map the new viewBox center through the OLD scene->artboard transform so every child stays pixel-locked
	const oldSceneToArt = sceneToArtboardMatrix(layer, nextScene)
	const newCenterArt = applyMatrixToPoint(
		oldSceneToArt,
		vbMinX + vbNewW * 0.5,
		vbMinY + vbNewH * 0.5
	)
	const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
	const newX = newCenterArt.x - newW * absSx * 0.5
	const newY = newCenterArt.y - newH * absSy * 0.5

	// Normalize viewBox origin cleanly to (0, 0) by folding (-vbMinX, -vbMinY) into root or direct children
	const shiftMat = translateMatrix(-vbMinX, -vbMinY)
	let normalizedRoot: VectorGroupNode
	if (isIdentityMatrix(nextScene.root.transform)) {
		normalizedRoot = {
			...nextScene.root,
			children: nextScene.root.children.map((ch) => ({
				...ch,
				transform: multiplyMatrix(shiftMat, ch.transform)
			}))
		}
	} else {
		normalizedRoot = {
			...nextScene.root,
			transform: multiplyMatrix(shiftMat, nextScene.root.transform)
		}
	}

	const normalizedScene: VectorScene = {
		...nextScene,
		viewBox: { x: 0, y: 0, width: vbNewW, height: vbNewH },
		root: normalizedRoot
	}

	return {
		...layer,
		x: newX,
		y: newY,
		width: newW,
		height: newH,
		...syncVectorSceneLayerFields(normalizedScene)
	}
}

/**
 * Translates a single `VectorNode` (at any nesting depth) by an exact artboard pixel delta
 * `(dArtX, dArtY)`, compensating cleanly for parent group and layer rotations/scales.
 */
export function translateVectorNodeByArtDelta(
	layer: Layer,
	scene: VectorScene,
	nodeId: string,
	dArtX: number,
	dArtY: number
): VectorScene {
	const info = findVectorNodeParentInfo(scene.root, nodeId)
	if (!info || info.node.locked) return scene
	const parentToArt = multiplyMatrix(sceneToArtboardMatrix(layer, scene), info.parentWorldMatrix)
	const invParent = invertMatrix(parentToArt)
	if (!invParent) return scene
	const localDelta = applyMatrixToVector(invParent, dArtX, dArtY)
	const deltaMat = translateMatrix(localDelta.x, localDelta.y)
	return updateVectorNodeInScene(scene, nodeId, (n) => ({
		...n,
		transform: multiplyMatrix(deltaMat, n.transform)
	}))
}

/** Recolors a `VectorNode` (or all descendants of a `VectorGroupNode`) cleanly. */
export function recolorVectorNode(
	node: VectorNode,
	hex: string,
	target: 'fill' | 'stroke' = 'fill'
): VectorNode {
	if (node.type === 'group') {
		return { ...node, children: node.children.map((ch) => recolorVectorNode(ch, hex, target)) }
	}
	if (target === 'stroke') {
		const hasStroke = node.appearance.strokes.length > 0
		const nextStrokes = hasStroke
			? node.appearance.strokes.map((st, idx) =>
					idx === 0 ? { ...st, visible: true, paint: { kind: 'solid' as const, color: hex } } : st
				)
			: [
					{
						id: makeId('str'),
						visible: true,
						paint: { kind: 'solid' as const, color: hex },
						width: 2,
						opacity: 1,
						blendMode: 'normal' as const,
						align: 'center' as const,
						cap: 'round' as const,
						join: 'round' as const,
						miterLimit: 4
					}
				]
		return { ...node, appearance: { ...node.appearance, strokes: nextStrokes } }
	}
	const hasFill = node.appearance.fills.length > 0
	const nextFills = hasFill
		? node.appearance.fills.map((fl, idx) =>
				idx === 0 ? { ...fl, visible: true, paint: { kind: 'solid' as const, color: hex } } : fl
			)
		: [
				{
					id: makeId('fill'),
					visible: true,
					paint: { kind: 'solid' as const, color: hex },
					opacity: 1,
					blendMode: 'normal' as const
				}
			]
	return { ...node, appearance: { ...node.appearance, fills: nextFills } }
}

function paintToSwatchHex(paint?: VectorPaint): string | null {
	if (!paint || paint.kind === 'none') return null
	if (paint.kind === 'solid') return paint.color
	if (
		paint.kind === 'linear-gradient' ||
		paint.kind === 'radial-gradient' ||
		paint.kind === 'conic-gradient'
	) {
		return paint.stops[0]?.color ?? null
	}
	return null
}

/** Returns the primary display swatch color of a `VectorNode` for compact Layers tree indicators. */
export function getPrimaryVectorNodeColor(node: VectorNode): string | null {
	if (node.type === 'group') {
		for (const ch of node.children) {
			const c = getPrimaryVectorNodeColor(ch)
			if (c) return c
		}
		return null
	}
	const fill = node.appearance.fills.find((f) => f.visible && f.paint.kind !== 'none')
	const fillHex = paintToSwatchHex(fill?.paint)
	if (fillHex) return fillHex
	const stroke = node.appearance.strokes.find(
		(s) => s.visible && s.width > 0 && s.paint.kind !== 'none'
	)
	return paintToSwatchHex(stroke?.paint)
}
