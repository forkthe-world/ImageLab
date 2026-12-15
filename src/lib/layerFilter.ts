// Layer Stack Search & Filter Engine
// ------------------------------------
// Description: Filters layers by name substring, kind, 3D/PBR map presence, and color tag.

import type { Layer, LayerColorTag } from './types'

export interface LayerFilterCriteria {
	query: string
	kind: 'all' | 'raster' | 'text' | 'svg' | 'adjustment'
	mapsOnly: boolean
	colorTag: LayerColorTag | 'any'
}

export function layerHasAny3dMap(layer: Layer): boolean {
	const p = layer.perception
	return Boolean(
		p.normalDataUrl ||
		p.depthDataUrl ||
		p.segmentationDataUrl ||
		p.albedoDataUrl ||
		p.roughnessDataUrl ||
		p.metallicDataUrl ||
		p.aoDataUrl ||
		p.emissiveDataUrl
	)
}

export function filterLayers(layers: Layer[], criteria: LayerFilterCriteria): Layer[] {
	const q = criteria.query.trim().toLowerCase()
	return layers.filter((layer) => {
		if (q && !layer.name.toLowerCase().includes(q)) return false
		if (criteria.kind !== 'all' && layer.kind !== criteria.kind) return false
		if (criteria.mapsOnly && !layerHasAny3dMap(layer)) return false
		if (criteria.colorTag !== 'any') {
			const tag = layer.colorTag ?? 'none'
			if (tag !== criteria.colorTag) return false
		}
		return true
	})
}
