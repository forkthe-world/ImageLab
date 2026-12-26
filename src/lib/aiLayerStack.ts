// Non-Destructive AI Filter Layer Stack Helpers
// ----------------------------------------------
// Description: Places visual AI filter outputs (De-Light, Render Polish, Edit, Upscale, Cutout)
// as a new visible layer directly above the source layer(s) while hiding the originals.

import { DEFAULT_ADJUSTMENTS } from './demoProjects'
import { type LayerBox, remapPerceptionTransformBetweenBoxes } from './perceptionAlign'
import type { Layer } from './types'

export function insertAiFilterLayerAbove(
	layers: Layer[],
	newLayer: Layer,
	options: {
		anchorLayerId?: string | null
		hideLayerIds?: Iterable<string>
	} = {}
): Layer[] {
	const hideSet = new Set(options.hideLayerIds ?? [])
	const updated =
		hideSet.size > 0
			? layers.map((l) => (hideSet.has(l.id) ? { ...l, visible: false } : l))
			: [...layers]

	if (options.anchorLayerId) {
		const idx = updated.findIndex((l) => l.id === options.anchorLayerId)
		if (idx >= 0) {
			return [...updated.slice(0, idx + 1), newLayer, ...updated.slice(idx + 1)]
		}
	}

	return [...updated, newLayer]
}

export function buildDerivedAiFilterLayer(
	source: Layer | undefined,
	params: {
		id: string
		name: string
		srcDataUrl: string
		width: number
		height: number
		preservePerception?: boolean
		perceptionOverride?: Partial<Layer['perception']>
		relightOverride?: Layer['relight']
		aiMeta?: Layer['aiMeta']
	}
): Layer {
	if (!source) {
		return {
			id: params.id,
			name: params.name,
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: params.width,
			height: params.height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.1,
			srcDataUrl: params.srcDataUrl,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: params.perceptionOverride ? { ...params.perceptionOverride } : {},
			...(params.relightOverride ? { relight: params.relightOverride } : {}),
			...(params.aiMeta ? { aiMeta: params.aiMeta } : {})
		}
	}

	const perception: Layer['perception'] = params.preservePerception
		? {
				...structuredClone(source.perception),
				...(params.perceptionOverride ?? {})
			}
		: params.perceptionOverride
			? { ...params.perceptionOverride }
			: {}

	return {
		id: params.id,
		name: params.name,
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: source.opacity,
		blendMode: source.blendMode,
		x: source.x,
		y: source.y,
		width: params.width,
		height: params.height,
		scaleX: source.scaleX,
		scaleY: source.scaleY,
		rotation: source.rotation,
		zDepth: source.zDepth,
		srcDataUrl: params.srcDataUrl,
		maskInverted: false,
		maskFeather: 0,
		adjustments: structuredClone(source.adjustments),
		perception,
		...(params.relightOverride
			? { relight: params.relightOverride }
			: source.relight
				? { relight: structuredClone(source.relight) }
				: {}),
		...(source.groupId ? { groupId: source.groupId } : {}),
		...(source.colorTag ? { colorTag: source.colorTag } : {}),
		...(params.aiMeta ? { aiMeta: params.aiMeta } : {})
	}
}

/**
 * Collects existing 3D perception maps (normals, depth, segmentation, PBR) from the active
 * document's layers and remaps their UV transforms onto a full-artboard derived layer
 * (such as `NB3 Render Polish`) so AI relight polishing never erases the scene's normal/depth maps.
 */
export function collectInheritedArtboardPerception(
	layers: ReadonlyArray<Layer>,
	selectedLayerId: string | null,
	docWidth: number,
	docHeight: number
): Partial<Layer['perception']> {
	const toBox: LayerBox = {
		x: 0,
		y: 0,
		width: docWidth,
		height: docHeight,
		scaleX: 1,
		scaleY: 1,
		rotation: 0
	}

	// Candidate priority: selected layer -> topmost visible layers -> any remaining layers
	const selected = selectedLayerId ? layers.find((l) => l.id === selectedLayerId) : undefined
	const visibleTopDown = [...layers].reverse().filter((l) => l.visible && l.id !== selected?.id)
	const hiddenTopDown = [...layers].reverse().filter((l) => !l.visible && l.id !== selected?.id)
	const ordered: Layer[] = [...(selected ? [selected] : []), ...visibleTopDown, ...hiddenTopDown]

	const makeFromBox = (src: Layer): LayerBox => ({
		x: src.x,
		y: src.y,
		width: src.width,
		height: src.height,
		scaleX: src.scaleX,
		scaleY: src.scaleY,
		rotation: src.rotation
	})

	const out: Partial<Layer['perception']> = {}

	const normSrc = ordered.find((l) => Boolean(l.perception.normalDataUrl))
	if (normSrc?.perception.normalDataUrl) {
		out.normalDataUrl = normSrc.perception.normalDataUrl
		const remapped = remapPerceptionTransformBetweenBoxes(
			makeFromBox(normSrc),
			toBox,
			normSrc.perception.normalTransform
		)
		if (remapped) out.normalTransform = remapped
	}

	const depthSrc = ordered.find((l) => Boolean(l.perception.depthDataUrl))
	if (depthSrc?.perception.depthDataUrl) {
		out.depthDataUrl = depthSrc.perception.depthDataUrl
		const remapped = remapPerceptionTransformBetweenBoxes(
			makeFromBox(depthSrc),
			toBox,
			depthSrc.perception.depthTransform
		)
		if (remapped) out.depthTransform = remapped
	}

	const segSrc = ordered.find((l) => Boolean(l.perception.segmentationDataUrl))
	if (segSrc?.perception.segmentationDataUrl) {
		out.segmentationDataUrl = segSrc.perception.segmentationDataUrl
		const remapped = remapPerceptionTransformBetweenBoxes(
			makeFromBox(segSrc),
			toBox,
			segSrc.perception.segmentationTransform
		)
		if (remapped) out.segmentationTransform = remapped
	}

	const albedoSrc = ordered.find((l) => Boolean(l.perception.albedoDataUrl))
	if (albedoSrc?.perception.albedoDataUrl) {
		out.albedoDataUrl = albedoSrc.perception.albedoDataUrl
		const remapped = remapPerceptionTransformBetweenBoxes(
			makeFromBox(albedoSrc),
			toBox,
			albedoSrc.perception.albedoTransform
		)
		if (remapped) out.albedoTransform = remapped
	}

	const roughSrc = ordered.find((l) => Boolean(l.perception.roughnessDataUrl))
	if (roughSrc?.perception.roughnessDataUrl)
		out.roughnessDataUrl = roughSrc.perception.roughnessDataUrl

	const metalSrc = ordered.find((l) => Boolean(l.perception.metallicDataUrl))
	if (metalSrc?.perception.metallicDataUrl)
		out.metallicDataUrl = metalSrc.perception.metallicDataUrl

	const aoSrc = ordered.find((l) => Boolean(l.perception.aoDataUrl))
	if (aoSrc?.perception.aoDataUrl) out.aoDataUrl = aoSrc.perception.aoDataUrl

	const emissiveSrc = ordered.find((l) => Boolean(l.perception.emissiveDataUrl))
	if (emissiveSrc?.perception.emissiveDataUrl)
		out.emissiveDataUrl = emissiveSrc.perception.emissiveDataUrl

	return out
}
