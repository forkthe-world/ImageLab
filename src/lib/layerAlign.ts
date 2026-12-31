// Layer Alignment & Distribution Engine
// ---------------------------------------
// Description: Pure geometric alignment (artboard or multi-selection bounds) and uniform gap distribution.

import { getLayerContentArtboardAabb } from './contentBounds'
import type { Layer } from './types'

export type AlignOp = 'left' | 'center-h' | 'right' | 'top' | 'center-v' | 'bottom'
export type DistributeAxis = 'h' | 'v'

export interface LayerBounds {
	x: number
	y: number
	w: number
	h: number
}

export function getLayerVisualBounds(layer: Layer): LayerBounds {
	const aabb = getLayerContentArtboardAabb(layer)
	if (aabb) {
		return {
			x: aabb.x,
			y: aabb.y,
			w: aabb.width,
			h: aabb.height
		}
	}
	return {
		x: layer.x,
		y: layer.y,
		w: layer.width * Math.abs(layer.scaleX),
		h: layer.height * Math.abs(layer.scaleY)
	}
}

export function computeAlignedLayerPatches(
	layers: Layer[],
	targetIds: string[],
	artW: number,
	artH: number,
	op: AlignOp
): Record<string, Partial<Layer>> {
	const idSet = new Set(targetIds)
	const targets = layers.filter((l) => idSet.has(l.id) && !l.locked)
	if (targets.length === 0) return {}

	let refMinX = 0
	let refMaxX = artW
	let refMinY = 0
	let refMaxY = artH

	if (targets.length >= 2) {
		refMinX = Infinity
		refMaxX = -Infinity
		refMinY = Infinity
		refMaxY = -Infinity
		for (const layer of targets) {
			const b = getLayerVisualBounds(layer)
			if (b.x < refMinX) refMinX = b.x
			if (b.x + b.w > refMaxX) refMaxX = b.x + b.w
			if (b.y < refMinY) refMinY = b.y
			if (b.y + b.h > refMaxY) refMaxY = b.y + b.h
		}
	}

	const refMidX = (refMinX + refMaxX) * 0.5
	const refMidY = (refMinY + refMaxY) * 0.5
	const patches: Record<string, Partial<Layer>> = {}

	for (const layer of targets) {
		const b = getLayerVisualBounds(layer)
		let nextX = layer.x
		let nextY = layer.y

		switch (op) {
			case 'left':
				nextX = Math.round(layer.x + (refMinX - b.x))
				break
			case 'center-h':
				nextX = Math.round(layer.x + (refMidX - b.w * 0.5 - b.x))
				break
			case 'right':
				nextX = Math.round(layer.x + (refMaxX - b.w - b.x))
				break
			case 'top':
				nextY = Math.round(layer.y + (refMinY - b.y))
				break
			case 'center-v':
				nextY = Math.round(layer.y + (refMidY - b.h * 0.5 - b.y))
				break
			case 'bottom':
				nextY = Math.round(layer.y + (refMaxY - b.h - b.y))
				break
		}

		const patch: Partial<Layer> = {}
		if (nextX !== layer.x) patch.x = nextX
		if (nextY !== layer.y) patch.y = nextY
		if (Object.keys(patch).length > 0) {
			patches[layer.id] = patch
		}
	}

	return patches
}

export function computeDistributedLayerPatches(
	layers: Layer[],
	targetIds: string[],
	axis: DistributeAxis
): Record<string, Partial<Layer>> {
	const idSet = new Set(targetIds)
	const targets = layers.filter((l) => idSet.has(l.id) && !l.locked)
	if (targets.length < 3) return {}

	const items = targets.map((layer) => {
		const b = getLayerVisualBounds(layer)
		return {
			layer,
			bounds: b,
			center: axis === 'h' ? b.x + b.w * 0.5 : b.y + b.h * 0.5,
			start: axis === 'h' ? b.x : b.y,
			size: axis === 'h' ? b.w : b.h
		}
	})

	items.sort((a, b) => a.center - b.center)

	const firstStart = items[0].start
	const lastEnd = items[items.length - 1].start + items[items.length - 1].size
	const totalSpan = lastEnd - firstStart
	const sumSizes = items.reduce((acc, it) => acc + it.size, 0)
	const gap = (totalSpan - sumSizes) / (items.length - 1)

	const patches: Record<string, Partial<Layer>> = {}
	let cursor = firstStart + items[0].size + gap

	for (let i = 1; i < items.length - 1; i++) {
		const it = items[i]
		const delta = cursor - it.start
		if (axis === 'h') {
			const nextPos = Math.round(it.layer.x + delta)
			if (nextPos !== it.layer.x) patches[it.layer.id] = { x: nextPos }
		} else {
			const nextPos = Math.round(it.layer.y + delta)
			if (nextPos !== it.layer.y) patches[it.layer.id] = { y: nextPos }
		}
		cursor += it.size + gap
	}

	return patches
}
