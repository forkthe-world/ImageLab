// Layer Groups / Folders Resolver
// -------------------------------
// Description: Resolves inherited visibility, lock state, and multiplied opacity for grouped layers.

import type { Layer, LayerGroup } from './types'

export function buildGroupMap(groups?: LayerGroup[]): Map<string, LayerGroup> {
	const map = new Map<string, LayerGroup>()
	if (!groups) return map
	for (const g of groups) {
		map.set(g.id, g)
	}
	return map
}

export function resolveEffectiveLayerProps(
	layer: Layer,
	groupMap: Map<string, LayerGroup>
): { visible: boolean; locked: boolean; opacity: number } {
	if (!layer.groupId) {
		return { visible: layer.visible, locked: layer.locked, opacity: layer.opacity }
	}
	const g = groupMap.get(layer.groupId)
	if (!g) {
		return { visible: layer.visible, locked: layer.locked, opacity: layer.opacity }
	}
	return {
		visible: layer.visible && g.visible,
		locked: layer.locked || g.locked,
		opacity: Math.max(0, Math.min(1, layer.opacity * g.opacity))
	}
}

