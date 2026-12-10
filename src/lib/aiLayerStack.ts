// Non-Destructive AI Filter Layer Stack Helpers
// ----------------------------------------------
// Description: Places visual AI filter outputs (De-Light, Render Polish, Edit, Upscale, Cutout)
// as a new visible layer directly above the source layer(s) while hiding the originals.

import { DEFAULT_ADJUSTMENTS } from './demoProjects'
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

