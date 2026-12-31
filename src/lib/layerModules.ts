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
		Math.abs(adj.vignette) > 1e-4 ||
		Math.abs(adj.levelsBlack ?? 0) > 1e-4 ||
		Math.abs((adj.levelsGamma ?? 1) - 1) > 1e-4 ||
		Math.abs((adj.levelsWhite ?? 1) - 1) > 1e-4 ||
		Math.abs(adj.vibrance ?? 0) > 1e-4 ||
		Boolean(adj.bwEnabled) ||
		Boolean(adj.gradientMapEnabled) ||
		(adj.photoFilterDensity ?? 0) > 1e-4 ||
		Boolean(adj.invert) ||
		(adj.threshold ?? 0) > 0.005 ||
		(adj.posterize ?? 0) >= 2
	)
}

export interface AdjustmentLayerPreset {
	id: string
	name: string
	i18nKey:
		| 'adjPresetExposure'
		| 'adjPresetCurves'
		| 'adjPresetLevels'
		| 'adjPresetVibrance'
		| 'adjPresetBw'
		| 'adjPresetGradientMap'
		| 'adjPresetPhotoFilter'
		| 'adjPresetInvert'
		| 'adjPresetThreshold'
		| 'adjPresetPosterize'
	adjustments: Partial<Layer['adjustments']>
}

export const ADJUSTMENT_LAYER_PRESETS: readonly AdjustmentLayerPreset[] = [
	{ id: 'exposure', name: 'Exposure & Tone', i18nKey: 'adjPresetExposure', adjustments: {} },
	{
		id: 'curves',
		name: 'Tone Curves',
		i18nKey: 'adjPresetCurves',
		adjustments: { contrast: 0.08 }
	},
	{
		id: 'levels',
		name: 'Levels',
		i18nKey: 'adjPresetLevels',
		adjustments: { levelsBlack: 0.04, levelsGamma: 1, levelsWhite: 0.96 }
	},
	{
		id: 'vibrance',
		name: 'Vibrance & Color',
		i18nKey: 'adjPresetVibrance',
		adjustments: { vibrance: 0.3 }
	},
	{
		id: 'bw',
		name: 'Black & White',
		i18nKey: 'adjPresetBw',
		adjustments: { bwEnabled: true, bwFilterDeg: 45 }
	},
	{
		id: 'gradient-map',
		name: 'Gradient Map',
		i18nKey: 'adjPresetGradientMap',
		adjustments: {
			gradientMapEnabled: true,
			gradientMapShadow: '#1a120d',
			gradientMapMid: '#c4681e',
			gradientMapHighlight: '#f8f2e8'
		}
	},
	{
		id: 'photo-filter',
		name: 'Photo Filter',
		i18nKey: 'adjPresetPhotoFilter',
		adjustments: { photoFilterColor: '#ec8a00', photoFilterDensity: 0.3 }
	},
	{
		id: 'invert',
		name: 'Invert',
		i18nKey: 'adjPresetInvert',
		adjustments: { invert: true }
	},
	{
		id: 'threshold',
		name: 'Threshold',
		i18nKey: 'adjPresetThreshold',
		adjustments: { threshold: 0.5 }
	},
	{
		id: 'posterize',
		name: 'Posterize',
		i18nKey: 'adjPresetPosterize',
		adjustments: { posterize: 6 }
	}
]

export const GRADIENT_MAP_RAMPS = [
	{ id: 'copper', label: 'Copper', shadow: '#1a120d', mid: '#c4681e', highlight: '#f8f2e8' },
	{ id: 'selenium', label: 'Selenium', shadow: '#121316', mid: '#6e7680', highlight: '#f3efe8' },
	{
		id: 'teal-ochre',
		label: 'Teal & Ochre',
		shadow: '#0e2c30',
		mid: '#3e6b58',
		highlight: '#f2d08f'
	},
	{ id: 'sepia', label: 'Sepia Print', shadow: '#22150e', mid: '#8c5b34', highlight: '#f7ecda' }
] as const

export const PHOTO_FILTER_GELS = [
	{ id: 'warm85', label: 'Warm 85', color: '#ec8a00' },
	{ id: 'cool80', label: 'Cool 80', color: '#2b78c5' },
	{ id: 'sepia', label: 'Sepia', color: '#ac7a33' },
	{ id: 'emerald', label: 'Deep Pine', color: '#2f7a52' }
] as const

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
