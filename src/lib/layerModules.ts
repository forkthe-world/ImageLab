// Modular Layer Stack & Parametric History Discovery
// --------------------------------------------------
// Description: Pure helpers that infer active per-layer modules for progressive disclosure
// and map bottom parametric history tiles to their inspector tab, module, and floating op card.

import { hasActiveLayerFilters } from './filterCatalog'
import { countActiveLayerFx, hasActiveBlendOptions } from './layerFx/fxSchema'
import type {
	ActiveOpCardKind,
	AiActionKind,
	HistoryOp,
	InspectorTab,
	Layer,
	LayerModuleId,
	PostFilterSettings
} from './types'

export interface LayerModuleMeta {
	id: LayerModuleId
	label: string
	removable: boolean
}

export const LAYER_MODULE_CATALOG: LayerModuleMeta[] = [
	{ id: 'filters', label: 'Live GPU Filters', removable: true },
	{ id: 'effects', label: 'Layer FX (Shadow / Glow / Blur / Stroke)', removable: true },
	{ id: 'tone', label: 'Tone & Exposure', removable: true },
	{ id: 'darkroom', label: 'Darkroom HDR', removable: true },
	{ id: 'wheels', label: '3-Way Color Wheels', removable: true },
	{ id: 'print-fx', label: 'Canvas FX (Print & Film)', removable: true },
	{ id: 'perception', label: '3D & PBR Maps', removable: true }
]

const MODULE_ORDER: LayerModuleId[] = [
	'raw',
	'shape',
	'procedural',
	'pattern',
	'gradient',
	'text',
	'filters',
	'effects',
	'tone',
	'darkroom',
	'wheels',
	'print-fx',
	'mask',
	'perception'
]

export function hasNonZeroTone(adj: Layer['adjustments']): boolean {
	return (
		Math.abs(adj.exposure) > 1e-4 ||
		Math.abs(adj.contrast) > 1e-4 ||
		Math.abs(adj.saturation) > 1e-4 ||
		Math.abs(adj.temperature) > 1e-4 ||
		Math.abs(adj.tint) > 1e-4 ||
		Math.abs(adj.vignette) > 1e-4
	)
}

export function hasNonZeroDarkroom(adj: Layer['adjustments']): boolean {
	return (
		Math.abs(adj.highlights ?? 0) > 1e-4 ||
		Math.abs(adj.shadows ?? 0) > 1e-4 ||
		Math.abs(adj.whites ?? 0) > 1e-4 ||
		Math.abs(adj.blacks ?? 0) > 1e-4 ||
		Math.abs(adj.clarity ?? 0) > 1e-4 ||
		Math.abs(adj.dehaze ?? 0) > 1e-4 ||
		Boolean(adj.curves)
	)
}

export function hasNonZeroWheels(adj: Layer['adjustments']): boolean {
	const check = (pair?: [number, number]) =>
		pair ? Math.abs(pair[0]) > 1e-4 || Math.abs(pair[1]) > 1e-4 : false
	return check(adj.shadowTint) || check(adj.midtoneTint) || check(adj.highlightTint)
}

export function hasAnyNonDefaultAdjustments(adj: Layer['adjustments']): boolean {
	return hasNonZeroTone(adj) || hasNonZeroDarkroom(adj) || hasNonZeroWheels(adj)
}

export function hasNonDefaultPostFx(postFx?: PostFilterSettings): boolean {
	if (!postFx) return false
	return (
		postFx.filmGrain > 1e-4 ||
		postFx.bloom > 1e-4 ||
		postFx.chromaticAberration > 1e-4 ||
		postFx.halftone > 1e-4 ||
		postFx.risograph > 1e-4 ||
		postFx.paperEmboss > 1e-4
	)
}

export function hasAnyPerceptionMap(layer: Layer): boolean {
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

export function hasActiveLayerEffects(effects?: Layer['effects']): boolean {
	return countActiveLayerFx(effects) > 0
}

export function layerNeedsFxPipeline(layer: Layer): boolean {
	return (
		hasActiveLayerEffects(layer.effects) ||
		(layer.fillOpacity !== undefined && layer.fillOpacity < 0.999) ||
		hasActiveBlendOptions(layer.blendOptions)
	)
}

export function inferActiveLayerModules(
	layer: Layer,
	postFx?: PostFilterSettings
): LayerModuleId[] {
	const set = new Set<LayerModuleId>(layer.enabledModules ?? [])
	if (layer.kind === 'adjustment') {
		set.add('tone')
		set.add('darkroom')
		set.add('wheels')
	}
	if (layer.rawSpec) set.add('raw')
	if (layer.shapeSpec) set.add('shape')
	if (layer.proceduralSpec) set.add('procedural')
	if (layer.patternSpec) set.add('pattern')
	if (layer.gradientSpec) set.add('gradient')
	if (layer.kind === 'text' && layer.textStyle) set.add('text')
	if (hasActiveLayerFilters(layer.filters) || (layer.filters && layer.filters.length > 0)) {
		set.add('filters')
	}
	if (hasActiveLayerEffects(layer.effects)) set.add('effects')
	if (hasNonZeroTone(layer.adjustments)) set.add('tone')
	if (hasNonZeroDarkroom(layer.adjustments)) set.add('darkroom')
	if (hasNonZeroWheels(layer.adjustments)) set.add('wheels')
	if (hasNonDefaultPostFx(postFx)) set.add('print-fx')
	if (layer.maskDataUrl) set.add('mask')
	if (hasAnyPerceptionMap(layer)) set.add('perception')

	return MODULE_ORDER.filter((id) => set.has(id))
}

export interface HistoryOpFeatureTarget {
	inspectorTab: InspectorTab
	moduleId?: LayerModuleId
	opCard?: ActiveOpCardKind
	aiAction?: AiActionKind
}

export function resolveHistoryOpFeature(
	op: Pick<HistoryOp, 'kind' | 'label'>
): HistoryOpFeatureTarget {
	const lbl = op.label.toLowerCase()
	if (lbl.startsWith('raw:') || lbl.includes('raw develop') || lbl.includes('white balance')) {
		return { inspectorTab: 'layer', moduleId: 'raw', opCard: 'raw' }
	}
	if (
		lbl.startsWith('filter:') ||
		lbl.includes('filter opacity') ||
		lbl.includes('bake filter') ||
		lbl.includes('reorder filter') ||
		lbl.includes('duplicate filter') ||
		lbl.includes('remove filter') ||
		lbl.includes('clear filter')
	) {
		return { inspectorTab: 'layer', moduleId: 'filters', opCard: 'filters' }
	}
	if (lbl.includes('procedural') || lbl.includes('blob')) {
		return { inspectorTab: 'layer', moduleId: 'procedural', opCard: 'procedural' }
	}
	if (lbl.includes('pattern')) {
		return { inspectorTab: 'layer', moduleId: 'pattern', opCard: 'pattern' }
	}
	if (lbl.includes('gradient')) {
		return { inspectorTab: 'layer', moduleId: 'gradient', opCard: 'gradient' }
	}
	if (
		lbl.includes('layer fx') ||
		lbl.includes('layer style') ||
		lbl.includes('drop shadow') ||
		lbl.includes('inner shadow') ||
		lbl.includes('outer glow') ||
		lbl.includes('inner glow') ||
		lbl.includes('bevel') ||
		lbl.includes('satin') ||
		lbl.includes('color overlay') ||
		lbl.includes('gradient overlay') ||
		lbl.includes('pattern overlay') ||
		lbl.includes('liquid glass') ||
		lbl.includes('long shadow') ||
		lbl.includes('neon tube') ||
		lbl.includes('foil') ||
		lbl.includes('sticker') ||
		lbl.includes('ground shadow') ||
		lbl.includes('blend if') ||
		lbl.includes('global light') ||
		lbl.includes('fill opacity') ||
		lbl.includes('gaussian blur')
	) {
		return { inspectorTab: 'layer', moduleId: 'effects', opCard: 'effects' }
	}
	if (lbl.includes('shape')) {
		return { inspectorTab: 'layer', moduleId: 'shape', opCard: 'shape' }
	}
	if (lbl.includes('paint')) {
		return { inspectorTab: 'layer', opCard: 'paint' }
	}
	if (lbl.includes('color adjust')) {
		return { inspectorTab: 'layer', moduleId: 'tone', opCard: 'tone' }
	}
	if (lbl.includes('darkroom')) {
		return { inspectorTab: 'layer', moduleId: 'darkroom', opCard: 'darkroom' }
	}
	if (lbl.includes('wheel')) {
		return { inspectorTab: 'layer', moduleId: 'wheels', opCard: 'wheels' }
	}
	if (lbl.includes('print-fx')) {
		return { inspectorTab: 'layer', moduleId: 'print-fx', opCard: 'print-fx' }
	}

	switch (op.kind) {
		case 'text':
			return { inspectorTab: 'layer', moduleId: 'text', opCard: 'text' }
		case 'mask':
			return { inspectorTab: 'layer', moduleId: 'mask', opCard: 'mask' }
		case 'relight':
			return {
				inspectorTab: 'relight',
				opCard: lbl.includes('light') ? 'light' : 'relight'
			}
		case 'ai-perception':
			return { inspectorTab: 'layer', moduleId: 'perception', opCard: 'perception' }
		case 'ai-explode':
			return { inspectorTab: 'ai', opCard: 'ai-op', aiAction: 'explode' }
		case 'ai-cutout':
			return { inspectorTab: 'ai', opCard: 'ai-op', aiAction: 'cutout' }
		case 'ai-upscale':
			return { inspectorTab: 'ai', opCard: 'ai-op', aiAction: 'upscale' }
		case 'ai-edit':
			return { inspectorTab: 'ai', opCard: 'ai-op', aiAction: 'edit' }
		case 'ai-generate':
			return { inspectorTab: 'ai', opCard: 'ai-op', aiAction: 'generate' }
		default:
			return { inspectorTab: 'layer' }
	}
}
