// Layer Type Taxonomy & Conversion Discovery
// ------------------------------------------
// Description: Classifies any ImageLab layer into one of the 5 core LayerTypeFamily categories
// (raster, vector, text, dynamic, smart) with exact subtype badges and valid conversion targets.

import type { Layer, LayerConvertTarget, LayerSubtype, LayerTypeFamily } from './types'

export interface LayerTypeInfo {
	family: LayerTypeFamily
	subtype: LayerSubtype
	label: string
	shortBadge: string
	isPathOnly: boolean
	targets: LayerConvertTarget[]
}

export interface QuickConvertAction {
	target: LayerConvertTarget
	label: string
	shortLabel: string
}

export function isPathOnlyLayer(layer: Layer): boolean {
	const sp = layer.shapeSpec
	if (!sp || sp.kind !== 'path') return false
	const noFill = (sp.fillOpacity ?? 1) <= 0.001 || sp.fillColor === 'none'
	return noFill && sp.strokeWidth <= 0
}

/** Classifies a layer into its canonical family, subtype, human label, and valid conversion targets. */
export function getLayerTypeInfo(layer: Layer): LayerTypeInfo {
	if (layer.kind === 'smart') {
		return {
			family: 'smart',
			subtype: 'smart',
			label: 'Smart Container',
			shortBadge: 'SMART',
			isPathOnly: false,
			targets: ['raster', 'vector', 'pixel-art', 'pattern']
		}
	}

	if (layer.kind === 'adjustment') {
		return {
			family: 'dynamic',
			subtype: 'adjustment',
			label: 'Adjustment',
			shortBadge: 'ADJ',
			isPathOnly: false,
			targets: []
		}
	}

	if (layer.kind === 'text') {
		if (layer.storyFrame) {
			return {
				family: 'text',
				subtype: 'text',
				label: 'Story Frame',
				shortBadge: 'STORY',
				isPathOnly: false,
				targets: ['raster', 'pixel-art']
			}
		}
		return {
			family: 'text',
			subtype: 'text',
			label: 'Text',
			shortBadge: 'TXT',
			isPathOnly: false,
			targets: ['vector', 'raster', 'pixel-art', 'pattern']
		}
	}

	if (layer.kind === 'svg') {
		if (layer.tableSpec) {
			return {
				family: 'vector',
				subtype: 'svg',
				label: 'Editorial Table',
				shortBadge: 'TBL',
				isPathOnly: false,
				targets: ['vector', 'raster']
			}
		}
		if (layer.proceduralSpec) {
			return {
				family: 'dynamic',
				subtype: 'procedural',
				label: 'Procedural',
				shortBadge: 'PROC',
				isPathOnly: false,
				targets: ['vector', 'raster', 'pixel-art', 'pattern']
			}
		}
		if (layer.shapeSpec) {
			if (layer.shapeSpec.kind === 'path') {
				const pathOnly = isPathOnlyLayer(layer)
				return {
					family: 'vector',
					subtype: pathOnly ? 'path-only' : 'path',
					label: pathOnly ? 'Work Path' : 'Vector Path',
					shortBadge: pathOnly ? 'TRACÉ' : 'VEC',
					isPathOnly: pathOnly,
					targets: ['raster', 'pixel-art', 'pattern']
				}
			}
			return {
				family: 'vector',
				subtype: 'shape',
				label: 'Vector Shape',
				shortBadge: 'SHP',
				isPathOnly: false,
				targets: ['vector', 'raster', 'pixel-art', 'pattern']
			}
		}
		if (layer.vectorScene && layer.vectorScene.sourceKind === 'native') {
			return {
				family: 'vector',
				subtype: 'svg',
				label: 'Vector Group',
				shortBadge: 'VGRP',
				isPathOnly: false,
				targets: ['vector', 'raster', 'pixel-art', 'pattern']
			}
		}
		return {
			family: 'vector',
			subtype: 'svg',
			label: 'Vector SVG',
			shortBadge: 'SVG',
			isPathOnly: false,
			targets: ['vector', 'raster', 'pixel-art', 'pattern']
		}
	}

	// Raster-backed Dynamic & Pixel-Art layers
	if (layer.gradientSpec) {
		return {
			family: 'dynamic',
			subtype: 'gradient',
			label: 'Gradient',
			shortBadge: 'GRAD',
			isPathOnly: false,
			targets: ['raster', 'pixel-art', 'pattern']
		}
	}

	if (layer.patternSpec) {
		return {
			family: 'dynamic',
			subtype: 'pattern',
			label: 'Pattern',
			shortBadge: 'PAT',
			isPathOnly: false,
			targets: ['raster', 'vector', 'pixel-art']
		}
	}

	if (layer.frameSpec) {
		return {
			family: 'raster',
			subtype: 'raster',
			label: 'Picture Frame',
			shortBadge: 'FRM',
			isPathOnly: false,
			targets: ['raster', 'vector', 'pixel-art']
		}
	}

	if (layer.pixelSpec) {
		return {
			family: 'raster',
			subtype: 'pixel-art',
			label: 'Pixel Art',
			shortBadge: 'PXL',
			isPathOnly: false,
			targets: ['raster', 'vector', 'pattern']
		}
	}

	if (Array.isArray(layer.vectorBrushStrokes)) {
		return {
			family: 'vector',
			subtype: 'vector-ink',
			label: 'Vector Ink',
			shortBadge: 'INK',
			isPathOnly: false,
			targets: ['raster', 'pixel-art', 'pattern']
		}
	}

	return {
		family: 'raster',
		subtype: 'raster',
		label: 'Raster',
		shortBadge: 'IMG',
		isPathOnly: false,
		targets: ['vector', 'pixel-art', 'pattern']
	}
}

/** Returns terse 1-click quick conversion actions for a layer (ordered by highest utility). */
export function getQuickConvertActions(layer: Layer): QuickConvertAction[] {
	const info = getLayerTypeInfo(layer)
	const actions: QuickConvertAction[] = []

	for (const target of info.targets) {
		if (target === 'vector') {
			if (info.subtype === 'shape') {
				actions.push({ target: 'vector', label: 'Convert Shape to Path', shortLabel: 'To Path' })
			} else if (info.subtype === 'text') {
				actions.push({ target: 'vector', label: 'Text to Vector Paths', shortLabel: 'To Vector' })
			} else if (info.subtype === 'procedural' || info.subtype === 'svg') {
				actions.push({
					target: 'vector',
					label: 'Convert to Editable Paths',
					shortLabel: 'To Paths'
				})
			} else {
				actions.push({ target: 'vector', label: 'Vectorize (Trace)', shortLabel: 'Vectorize' })
			}
		} else if (target === 'raster') {
			actions.push({ target: 'raster', label: 'Rasterize', shortLabel: 'Rasterize' })
		} else if (target === 'pixel-art') {
			actions.push({ target: 'pixel-art', label: 'Convert to Pixel Art', shortLabel: 'Pixel Art' })
		} else if (target === 'pattern') {
			actions.push({ target: 'pattern', label: 'Convert to Pattern Tile', shortLabel: 'Pattern' })
		}
	}
	return actions
}
