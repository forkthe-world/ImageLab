// Canonical Layer Styles v2 Schema, Defaults & Legacy Migration
// -------------------------------------------------------------
// Description: Multi-instance Photoshop-parity Layer Styles data model (10 core styles +
// Fill Opacity + Global Light + Blend Options/Blend If) with lossless migration from legacy LayerEffects.

import { makeId } from '../id'
import type {
	BlendMode,
	LayerDropShadowFx,
	LayerEffects,
	LayerOuterGlowFx,
	LayerStrokeFx
} from '../types'
import { createContourSpec, type ContourSpec } from './contourPresets'

export interface FxGradientStop {
	id: string
	pos: number
	color: string
	opacity: number
}

export interface FxGradientSpec {
	kind: 'linear' | 'radial' | 'conic' | 'diamond'
	angleDeg: number
	stops: FxGradientStop[]
	reverse?: boolean
	dither?: boolean
}

export interface FxPatternSpec {
	patternId: 'dots' | 'grid' | 'stripes' | 'linen'
	fgColor: string
	bgColor: string
	scale: number
	rotationDeg: number
	offsetX: number
	offsetY: number
	seed: string
}

export type PsCoreFxKind =
	| 'drop-shadow'
	| 'inner-shadow'
	| 'outer-glow'
	| 'inner-glow'
	| 'bevel'
	| 'satin'
	| 'color-overlay'
	| 'gradient-overlay'
	| 'pattern-overlay'
	| 'stroke'

export type ModernFxKind =
	| 'liquid-glass'
	| 'long-shadow'
	| 'neon-tube'
	| 'foil-shimmer'
	| 'sticker-diecut'
	| 'depth-ground-shadow'

export type FxKind = PsCoreFxKind | ModernFxKind

export interface FxGlobalLight {
	angle: number // degrees, Photoshop default 120 (upper-left)
	altitude: number // degrees 0..90, default 30
}

export const DEFAULT_GLOBAL_LIGHT: FxGlobalLight = { angle: 120, altitude: 30 }

export interface BlendIfRange {
	srcMin: number
	srcMinFeather: number
	srcMaxFeather: number
	srcMax: number
	dstMin: number
	dstMinFeather: number
	dstMaxFeather: number
	dstMax: number
}

export const DEFAULT_BLEND_IF_RANGE: BlendIfRange = {
	srcMin: 0,
	srcMinFeather: 0,
	srcMaxFeather: 255,
	srcMax: 255,
	dstMin: 0,
	dstMinFeather: 0,
	dstMaxFeather: 255,
	dstMax: 255
}

export interface LayerBlendOptions {
	blendInteriorEffectsAsGroup?: boolean
	transparencyShapesLayer?: boolean
	layerMaskHidesEffects?: boolean
	knockout?: 'none' | 'shallow' | 'deep'
	blendIf?: {
		gray: BlendIfRange
		red?: BlendIfRange
		green?: BlendIfRange
		blue?: BlendIfRange
	}
}

interface FxItemBase {
	id: string
	kind: FxKind
	enabled: boolean
	blendMode: BlendMode
	opacity: number
}

export interface DropShadowFxItem extends FxItemBase {
	kind: 'drop-shadow'
	color: string
	useGlobalLight: boolean
	angle: number
	distance: number
	spread: number // 0..1 choke/spread
	size: number // blur radius px
	noise: number // 0..1
	contour?: ContourSpec
	layerKnocksOut?: boolean
}

export interface InnerShadowFxItem extends FxItemBase {
	kind: 'inner-shadow'
	color: string
	useGlobalLight: boolean
	angle: number
	distance: number
	choke: number // 0..1
	size: number // blur radius px
	noise: number // 0..1
	contour?: ContourSpec
}

export interface OuterGlowFxItem extends FxItemBase {
	kind: 'outer-glow'
	fillType: 'color' | 'gradient'
	color: string
	gradient?: FxGradientSpec
	technique: 'softer' | 'precise'
	spread: number // 0..1
	size: number // px
	noise: number // 0..1
	range: number // 0..1
	contour?: ContourSpec
}

export interface InnerGlowFxItem extends FxItemBase {
	kind: 'inner-glow'
	fillType: 'color' | 'gradient'
	color: string
	gradient?: FxGradientSpec
	technique: 'softer' | 'precise'
	source: 'edge' | 'center'
	choke: number // 0..1
	size: number // px
	noise: number // 0..1
	range: number // 0..1
	contour?: ContourSpec
}

export type BevelStyle =
	'inner-bevel' | 'outer-bevel' | 'emboss' | 'pillow-emboss' | 'stroke-emboss'
export type BevelTechnique = 'smooth' | 'chisel-hard' | 'chisel-soft'

export interface BevelFxItem extends FxItemBase {
	kind: 'bevel'
	style: BevelStyle
	technique: BevelTechnique
	depth: number // 0..4 (1 = 100%)
	direction: 'up' | 'down'
	size: number // px
	soften: number // px
	useGlobalLight: boolean
	angle: number
	altitude: number
	glossContour?: ContourSpec
	highlightMode: BlendMode
	highlightColor: string
	highlightOpacity: number
	shadowMode: BlendMode
	shadowColor: string
	shadowOpacity: number
	contourEnabled?: boolean
	contour?: ContourSpec
	contourRange?: number // 0..1
	textureEnabled?: boolean
	textureScale?: number
	textureDepth?: number
	normalMapMix?: number // 0..1 ImageLab 3D normal blend hook
}

export interface SatinFxItem extends FxItemBase {
	kind: 'satin'
	color: string
	angle: number
	distance: number
	size: number
	invert: boolean
	contour?: ContourSpec
}

export interface ColorOverlayFxItem extends FxItemBase {
	kind: 'color-overlay'
	color: string
}

export interface GradientOverlayFxItem extends FxItemBase {
	kind: 'gradient-overlay'
	gradient: FxGradientSpec
	scale: number // 0.1..3 (1 = 100%)
	offsetX: number // -1..1
	offsetY: number // -1..1
	alignWithLayer: boolean
	dither: boolean
	reverse: boolean
}

export interface PatternOverlayFxItem extends FxItemBase {
	kind: 'pattern-overlay'
	pattern: FxPatternSpec
}

export interface StrokeFxItem extends FxItemBase {
	kind: 'stroke'
	size: number // px (0.5..128)
	position: 'outside' | 'center' | 'inside'
	fillType: 'color' | 'gradient' | 'pattern'
	color: string
	gradient?: FxGradientSpec
	pattern?: FxPatternSpec
	overprint?: boolean
}

export interface LiquidGlassFxItem extends FxItemBase {
	kind: 'liquid-glass'
	frostBlur: number // px (0..40)
	refraction: number // px offset strength (0..48)
	bevelWidth: number // px inward meniscus width (4..96)
	dispersion: number // 0..1 RGB chromatic rim split
	tintColor: string
	tintOpacity: number // 0..1
	specular: number // 0..1 Fresnel rim highlight
	useGlobalLight: boolean
	angle: number
	/** When true, composites layer foreground pixels crisply on top of the refracted glass plate. */
	preserveContent?: boolean
}

export type LongShadowMode = 'solid' | 'fade' | 'extrude'

export interface LongShadowFxItem extends FxItemBase {
	kind: 'long-shadow'
	mode: LongShadowMode
	color: string
	highlightColor: string
	useGlobalLight: boolean
	angle: number
	length: number // px (4..240)
}

export interface NeonTubeFxItem extends FxItemBase {
	kind: 'neon-tube'
	coreColor: string
	outerColor: string
	coreWidth: number // px (1..24)
	haloSize: number // px (8..120)
	intensity: number // 0.2..2.5
	tubeRim: number // 0..1
}

export type FoilPalette = 'copper' | 'gold' | 'silver' | 'verdigris'

export interface FoilShimmerFxItem extends FxItemBase {
	kind: 'foil-shimmer'
	palette: FoilPalette
	useGlobalLight: boolean
	angle: number
	anisotropy: number // 0..1
	iridescence: number // 0..1
	scale: number // 0.3..3
}

export type CurlCorner = 'br' | 'bl' | 'tr' | 'tl'

export interface StickerDiecutFxItem extends FxItemBase {
	kind: 'sticker-diecut'
	borderColor: string
	borderWidth: number // px (2..48)
	sheen: number // 0..1 glossy laminate highlight
	curlAmount: number // 0..1 asymmetric curl shadow
	curlCorner: CurlCorner
}

export interface DepthGroundShadowFxItem extends FxItemBase {
	kind: 'depth-ground-shadow'
	color: string
	useGlobalLight: boolean
	followRelight: boolean
	angle: number
	altitude: number
	stretch: number // 0.1..1.2 vertical squash
	skew: number // -1.2..1.2 horizontal slant override
	softness: number // px (0..64)
	groundOffset: number // px vertical offset below cutout
}

export type LayerFxItem =
	| DropShadowFxItem
	| InnerShadowFxItem
	| OuterGlowFxItem
	| InnerGlowFxItem
	| BevelFxItem
	| SatinFxItem
	| ColorOverlayFxItem
	| GradientOverlayFxItem
	| PatternOverlayFxItem
	| StrokeFxItem
	| LiquidGlassFxItem
	| LongShadowFxItem
	| NeonTubeFxItem
	| FoilShimmerFxItem
	| StickerDiecutFxItem
	| DepthGroundShadowFxItem

export interface LayerEffectsV2 {
	enabled?: boolean
	blurRadius?: number
	items?: LayerFxItem[]
	// Legacy flat fields retained for seamless reading & migration of older .imagelab files
	dropShadow?: LayerDropShadowFx
	outerGlow?: LayerOuterGlowFx
	stroke?: LayerStrokeFx
}

export interface FxCatalogEntry {
	kind: FxKind
	label: string
	shortLabel: string
	multiInstance: boolean
	modern?: boolean
}

export const FX_CATALOG: readonly FxCatalogEntry[] = [
	{ kind: 'bevel', label: 'Bevel & Emboss', shortLabel: 'Bevel', multiInstance: false },
	{ kind: 'stroke', label: 'Stroke', shortLabel: 'Stroke', multiInstance: true },
	{ kind: 'inner-shadow', label: 'Inner Shadow', shortLabel: 'Inner Shdw', multiInstance: true },
	{ kind: 'inner-glow', label: 'Inner Glow', shortLabel: 'Inner Glow', multiInstance: false },
	{ kind: 'satin', label: 'Satin', shortLabel: 'Satin', multiInstance: false },
	{ kind: 'color-overlay', label: 'Color Overlay', shortLabel: 'Color Ovr', multiInstance: true },
	{
		kind: 'gradient-overlay',
		label: 'Gradient Overlay',
		shortLabel: 'Grad Ovr',
		multiInstance: true
	},
	{
		kind: 'pattern-overlay',
		label: 'Pattern Overlay',
		shortLabel: 'Pattern Ovr',
		multiInstance: false
	},
	{ kind: 'outer-glow', label: 'Outer Glow', shortLabel: 'Outer Glow', multiInstance: false },
	{ kind: 'drop-shadow', label: 'Drop Shadow', shortLabel: 'Drop Shdw', multiInstance: true },
	// Wave 3 — Modern & 3D Perception FX (beyond Photoshop)
	{
		kind: 'liquid-glass',
		label: 'Liquid Glass',
		shortLabel: 'Glass',
		multiInstance: false,
		modern: true
	},
	{
		kind: 'long-shadow',
		label: 'Long Shadow / Extrude',
		shortLabel: 'Long Shdw',
		multiInstance: true,
		modern: true
	},
	{
		kind: 'neon-tube',
		label: 'Neon Tube',
		shortLabel: 'Neon',
		multiInstance: true,
		modern: true
	},
	{
		kind: 'foil-shimmer',
		label: 'Foil & Iridescent Rim',
		shortLabel: 'Foil',
		multiInstance: false,
		modern: true
	},
	{
		kind: 'sticker-diecut',
		label: 'Sticker Die-Cut',
		shortLabel: 'Sticker',
		multiInstance: false,
		modern: true
	},
	{
		kind: 'depth-ground-shadow',
		label: 'Depth Ground Shadow',
		shortLabel: 'Ground Shdw',
		multiInstance: false,
		modern: true
	}
]

export function getFxCatalogEntry(kind: FxKind): FxCatalogEntry {
	return FX_CATALOG.find((e) => e.kind === kind) ?? FX_CATALOG[0]!
}

function defaultCopperGradient(): FxGradientSpec {
	return {
		kind: 'linear',
		angleDeg: 135,
		stops: [
			{ id: 's0', pos: 0, color: '#f3d5a5', opacity: 1 },
			{ id: 's1', pos: 0.52, color: '#c4681e', opacity: 1 },
			{ id: 's2', pos: 1, color: '#4a2614', opacity: 1 }
		],
		reverse: false,
		dither: true
	}
}

function defaultOverlayPattern(): FxPatternSpec {
	return {
		patternId: 'dots',
		fgColor: '#251e18',
		bgColor: '#f9f6f1',
		scale: 1,
		rotationDeg: 0,
		offsetX: 0,
		offsetY: 0,
		seed: 'atelier-dots-1'
	}
}

export function createDefaultFxItem(kind: FxKind, id = makeId('fx')): LayerFxItem {
	switch (kind) {
		case 'drop-shadow':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'multiply',
				opacity: 0.45,
				color: '#130f0c',
				useGlobalLight: true,
				angle: DEFAULT_GLOBAL_LIGHT.angle,
				distance: 14,
				spread: 0,
				size: 18,
				noise: 0,
				contour: createContourSpec('linear'),
				layerKnocksOut: true
			}
		case 'inner-shadow':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'multiply',
				opacity: 0.42,
				color: '#130f0c',
				useGlobalLight: true,
				angle: DEFAULT_GLOBAL_LIGHT.angle,
				distance: 6,
				choke: 0,
				size: 10,
				noise: 0,
				contour: createContourSpec('linear')
			}
		case 'outer-glow':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'screen',
				opacity: 0.65,
				fillType: 'color',
				color: '#e58e45',
				gradient: defaultCopperGradient(),
				technique: 'softer',
				spread: 0.1,
				size: 20,
				noise: 0,
				range: 0.5,
				contour: createContourSpec('linear')
			}
		case 'inner-glow':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'screen',
				opacity: 0.55,
				fillType: 'color',
				color: '#f7d8a8',
				gradient: defaultCopperGradient(),
				technique: 'softer',
				source: 'edge',
				choke: 0,
				size: 14,
				noise: 0,
				range: 0.5,
				contour: createContourSpec('linear')
			}
		case 'bevel':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'normal',
				opacity: 1,
				style: 'inner-bevel',
				technique: 'smooth',
				depth: 1.0,
				direction: 'up',
				size: 8,
				soften: 0,
				useGlobalLight: true,
				angle: DEFAULT_GLOBAL_LIGHT.angle,
				altitude: DEFAULT_GLOBAL_LIGHT.altitude,
				glossContour: createContourSpec('linear'),
				highlightMode: 'screen',
				highlightColor: '#fff8ee',
				highlightOpacity: 0.72,
				shadowMode: 'multiply',
				shadowColor: '#1a120d',
				shadowOpacity: 0.55,
				contourEnabled: false,
				contour: createContourSpec('linear'),
				contourRange: 0.5,
				normalMapMix: 0
			}
		case 'satin':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'multiply',
				opacity: 0.38,
				color: '#3a2214',
				angle: 19,
				distance: 11,
				size: 14,
				invert: true,
				contour: createContourSpec('ring')
			}
		case 'color-overlay':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'normal',
				opacity: 0.85,
				color: '#c4681e'
			}
		case 'gradient-overlay':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'normal',
				opacity: 1,
				gradient: defaultCopperGradient(),
				scale: 1,
				offsetX: 0,
				offsetY: 0,
				alignWithLayer: true,
				dither: true,
				reverse: false
			}
		case 'pattern-overlay':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'multiply',
				opacity: 0.35,
				pattern: defaultOverlayPattern()
			}
		case 'stroke':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'normal',
				opacity: 1,
				size: 4,
				position: 'outside',
				fillType: 'color',
				color: '#c4681e',
				gradient: defaultCopperGradient(),
				pattern: defaultOverlayPattern(),
				overprint: false
			}
		case 'liquid-glass':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'normal',
				opacity: 1,
				frostBlur: 10,
				refraction: 18,
				bevelWidth: 28,
				dispersion: 0.35,
				tintColor: '#f4efe8',
				tintOpacity: 0.16,
				specular: 0.72,
				useGlobalLight: true,
				angle: DEFAULT_GLOBAL_LIGHT.angle
			}
		case 'long-shadow':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'normal',
				opacity: 0.82,
				mode: 'fade',
				color: '#2b1e16',
				highlightColor: '#c4681e',
				useGlobalLight: true,
				angle: DEFAULT_GLOBAL_LIGHT.angle,
				length: 72
			}
		case 'neon-tube':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'screen',
				opacity: 1,
				coreColor: '#fff6e0',
				outerColor: '#e58e45',
				coreWidth: 3.5,
				haloSize: 42,
				intensity: 1.35,
				tubeRim: 0.65
			}
		case 'foil-shimmer':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'normal',
				opacity: 0.85,
				palette: 'copper',
				useGlobalLight: true,
				angle: DEFAULT_GLOBAL_LIGHT.angle,
				anisotropy: 0.65,
				iridescence: 0.45,
				scale: 1
			}
		case 'sticker-diecut':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'normal',
				opacity: 1,
				borderColor: '#f8f4ed',
				borderWidth: 16,
				sheen: 0.35,
				curlAmount: 0.55,
				curlCorner: 'br'
			}
		case 'depth-ground-shadow':
			return {
				id,
				kind,
				enabled: true,
				blendMode: 'multiply',
				opacity: 0.48,
				color: '#17110d',
				useGlobalLight: true,
				followRelight: true,
				angle: DEFAULT_GLOBAL_LIGHT.angle,
				altitude: DEFAULT_GLOBAL_LIGHT.altitude,
				stretch: 0.32,
				skew: 0.45,
				softness: 18,
				groundOffset: 0
			}
	}
}

/** Converts Photoshop angle (degrees, 120 = upper-left light) + distance into artboard (offsetX, offsetY). */
export function angleDistanceToOffset(
	angleDeg: number,
	distancePx: number
): { x: number; y: number } {
	const rad = (angleDeg * Math.PI) / 180
	return {
		x: -Math.cos(rad) * distancePx,
		y: Math.sin(rad) * distancePx
	}
}

export function offsetToAngleDistance(
	offsetX: number,
	offsetY: number
): { angle: number; distance: number } {
	const distance = Math.hypot(offsetX, offsetY)
	if (distance < 0.001) return { angle: DEFAULT_GLOBAL_LIGHT.angle, distance: 0 }
	const angle = ((Math.atan2(offsetY, -offsetX) * 180) / Math.PI + 360) % 360
	return { angle: Math.round(angle), distance: Math.round(distance * 10) / 10 }
}

export function resolveFxAngleAltitude(
	item: { useGlobalLight: boolean; angle: number; altitude?: number },
	globalLight?: FxGlobalLight
): { angle: number; altitude: number } {
	const gl = globalLight ?? DEFAULT_GLOBAL_LIGHT
	if (item.useGlobalLight) {
		return { angle: gl.angle, altitude: gl.altitude }
	}
	return { angle: item.angle, altitude: item.altitude ?? gl.altitude }
}

/**
 * Losslessly normalizes legacy flat `{ dropShadow, outerGlow, stroke }` LayerEffects
 * into the v2 ordered `items: LayerFxItem[]` array without mutating the source object.
 */
export function normalizeLayerEffects(raw?: LayerEffects): LayerEffectsV2 {
	if (!raw) return { enabled: true, items: [] }
	const asV2 = raw as LayerEffectsV2
	if (Array.isArray(asV2.items)) {
		return {
			enabled: asV2.enabled !== false,
			...(asV2.blurRadius ? { blurRadius: asV2.blurRadius } : {}),
			items: asV2.items.map((it) => structuredClone(it))
		}
	}
	const items: LayerFxItem[] = []
	if (raw.dropShadow) {
		const ds = raw.dropShadow
		const { angle, distance } = offsetToAngleDistance(ds.offsetX, ds.offsetY)
		items.push({
			id: 'legacy-ds',
			kind: 'drop-shadow',
			enabled: ds.enabled,
			blendMode: 'normal',
			opacity: ds.opacity,
			color: ds.color,
			useGlobalLight: false,
			angle,
			distance,
			spread: ds.spread,
			size: ds.blur,
			noise: 0,
			contour: createContourSpec('linear'),
			layerKnocksOut: true
		})
	}
	if (raw.outerGlow) {
		const og = raw.outerGlow
		items.push({
			id: 'legacy-og',
			kind: 'outer-glow',
			enabled: og.enabled,
			blendMode: 'screen',
			opacity: og.opacity,
			fillType: 'color',
			color: og.color,
			technique: 'softer',
			spread: og.spread,
			size: og.blur,
			noise: 0,
			range: 0.5,
			contour: createContourSpec('linear')
		})
	}
	if (raw.stroke) {
		const st = raw.stroke
		items.push({
			id: 'legacy-st',
			kind: 'stroke',
			enabled: st.enabled,
			blendMode: 'normal',
			opacity: st.opacity,
			size: st.width,
			position: st.position,
			fillType: 'color',
			color: st.color
		})
	}
	return {
		enabled: true,
		...(raw.blurRadius ? { blurRadius: raw.blurRadius } : {}),
		items
	}
}

/** Returns canonical FX items list without cloning when already normalized (hot-path safe). */
export function getLayerFxItems(effects?: LayerEffects): LayerFxItem[] {
	if (!effects) return []
	const asV2 = effects as LayerEffectsV2
	if (Array.isArray(asV2.items)) return asV2.items
	return normalizeLayerEffects(effects).items ?? []
}

export function isLayerFxMasterEnabled(effects?: LayerEffects): boolean {
	if (!effects) return true
	return (effects as LayerEffectsV2).enabled !== false
}

export function countActiveLayerFx(effects?: LayerEffects): number {
	if (!effects || !isLayerFxMasterEnabled(effects)) return 0
	const blur = (effects.blurRadius ?? 0) > 0.05 ? 1 : 0
	const items = getLayerFxItems(effects)
	return blur + items.filter((i) => i.enabled).length
}

export function isDefaultBlendIfRange(r?: BlendIfRange): boolean {
	if (!r) return true
	return (
		r.srcMin === 0 &&
		r.srcMinFeather === 0 &&
		r.srcMaxFeather === 255 &&
		r.srcMax === 255 &&
		r.dstMin === 0 &&
		r.dstMinFeather === 0 &&
		r.dstMaxFeather === 255 &&
		r.dstMax === 255
	)
}

export function hasActiveBlendOptions(opts?: LayerBlendOptions): boolean {
	if (!opts) return false
	if (opts.layerMaskHidesEffects) return true
	if (opts.transparencyShapesLayer === false) return true
	if (opts.blendInteriorEffectsAsGroup) return true
	const bi = opts.blendIf
	if (bi) {
		if (!isDefaultBlendIfRange(bi.gray)) return true
		if (!isDefaultBlendIfRange(bi.red)) return true
		if (!isDefaultBlendIfRange(bi.green)) return true
		if (!isDefaultBlendIfRange(bi.blue)) return true
	}
	return false
}
