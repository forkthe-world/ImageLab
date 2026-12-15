// Extensible Domain Pack & Sprite Profile Registry
// ------------------------------------------------
// Description: Configures domain-specific prompt engineering, default Style Bibles,
// nearest-neighbor viewport mode, and deterministic post-processing defaults so
// 16px Cozy RPG sprites work out of the box with sprite_creator parity while
// remaining extensible to 32px Iso, Icon Packs, Sticker Packs, and Freeform Art.

import {
	DEFAULT_COZY_16_STYLE_BIBLE,
	expandRampTo5HueShifted,
	flattenStyleBiblePalette,
	pickChromaKey
} from './oklabPalette'
import type { AspectRatio, DomainProfileId, PixelPostProcessParams, StyleBible } from './types'

export interface PixelPresetFormat {
	id: string
	label: string
	targetW: number
	targetH: number
	cols: number
	rows: number
	aspectRatio: AspectRatio
	seamlessTile?: boolean
}

export interface DomainProfileDefinition {
	id: DomainProfileId
	label: string
	shortLabel: string
	usesPixelPipeline: boolean
	nearestNeighborCanvas: boolean
	defaultStyleBible?: StyleBible
	defaultPixelParams: PixelPostProcessParams
	presets: ReadonlyArray<PixelPresetFormat>
}

export const PIXEL_PRESET_FORMATS: readonly PixelPresetFormat[] = [
	{
		id: 'tile-16',
		label: '16×16 Seamless Tile',
		targetW: 16,
		targetH: 16,
		cols: 1,
		rows: 1,
		aspectRatio: '1:1',
		seamlessTile: true
	},
	{
		id: 'prop-16',
		label: '16×16 Prop / Item',
		targetW: 16,
		targetH: 16,
		cols: 1,
		rows: 1,
		aspectRatio: '1:1'
	},
	{
		id: 'char-24x32',
		label: '24×32 Cozy Character',
		targetW: 24,
		targetH: 32,
		cols: 1,
		rows: 1,
		aspectRatio: '3:4'
	},
	{
		id: 'sprite-32',
		label: '32×32 Standard Sprite',
		targetW: 32,
		targetH: 32,
		cols: 1,
		rows: 1,
		aspectRatio: '1:1'
	},
	{
		id: 'prop-48',
		label: '48×48 Structure / Boss',
		targetW: 48,
		targetH: 48,
		cols: 1,
		rows: 1,
		aspectRatio: '1:1'
	},
	{
		id: 'turnaround-3x1',
		label: '3×1 Turnaround (72×32)',
		targetW: 72,
		targetH: 32,
		cols: 3,
		rows: 1,
		aspectRatio: '21:9'
	},
	{
		id: 'strip-4x1',
		label: '4×1 Anim Strip (96×32)',
		targetW: 96,
		targetH: 32,
		cols: 4,
		rows: 1,
		aspectRatio: '4:1'
	},
	{
		id: 'sheet-4x4',
		label: '4×4 Icon / Crop Sheet (64×64)',
		targetW: 64,
		targetH: 64,
		cols: 4,
		rows: 4,
		aspectRatio: '1:1'
	}
]

const BASE_PIXEL_PARAMS: PixelPostProcessParams = {
	targetW: 24,
	targetH: 32,
	cols: 1,
	rows: 1,
	removeBg: true,
	bgTolerance: 0.15,
	alphaMode: 'binary',
	defringeStrength: 1,
	autoGridAlign: true,
	smartGridCuts: true,
	alignFrames: true,
	framePadding: 2,
	downsampleMethod: 'mode',
	cleanOrphans: true,
	cleanClusters: true,
	quantize: true,
	ditherMode: 'none',
	outlineMode: 'tinted_dark',
	outlineColor: '#1e191c',
	groundShadow: false,
	shadowOpacity: 0.34,
	seamlessTile: false,
	tileBlendWidth: 2
}

const ISO_32_STYLE_BIBLE: StyleBible = {
	...DEFAULT_COZY_16_STYLE_BIBLE,
	name: 'Tactical 32px Isometric',
	summary:
		'Crisp 2:1 dimetric pixel art (32x32–64x64) with bold architectural planes, top-left warm sun, cool ambient bounce, and 5-tone OKLab ramps.',
	pixelScaleHint: '32x32 to 64x64 dimetric 2:1 pixel grid (2px horizontal : 1px vertical step)',
	perspectiveRule:
		'Strict 2:1 pixel-art dimetric projection (exact 2px across, 1px up staircase lines; zero perspective vanishing points).',
	simplificationRules: [
		'Enforce clean 2:1 staircase diagonals without jagged sub-steps',
		'Separate top, left, and right planes by distinct value steps from 5-tone ramps',
		'Zero anti-aliasing or blurred drop-shadows'
	]
}

const ICON_PACK_BIBLE: StyleBible = {
	name: 'Tactile UI Icon Pack',
	summary:
		'Consistent centered UI icon family on clean uniform background with unified warm lighting, crisp silhouette margin, and cohesive material ramps.',
	pixelScaleHint: 'High-res crisp icon silhouette with 12% outer margin',
	perspectiveRule: 'Front-facing or subtle 15-degree elevated product angle, strictly centered.',
	outlineStyle: 'none',
	outlineColor: '#221b16',
	lightDirection: 'Top-left studio softbox key with warm copper rim highlight.',
	shadingRampLength: 5,
	ditheringPolicy: 'Smooth clean material gradients without noisy surface grain.',
	antiAliasingAllowed: true,
	proportionNotes: 'Chunky rounded geometry readable down to 24x24 px.',
	simplificationRules: [
		'Single centered subject with generous breathing margin',
		'Max 3 primary material colors per icon'
	],
	negativeRules: ['busy backgrounds', 'text labels', 'cropped edges', 'multiple scattered objects'],
	paletteRamps: [
		{ name: 'warm-glass', colors: expandRampTo5HueShifted(['#4a3c32', '#9e8c7e', '#f7f2eb']) },
		{ name: 'copper', colors: expandRampTo5HueShifted(['#5c2d0c', '#c4681e', '#f5b87a']) },
		{ name: 'slate', colors: expandRampTo5HueShifted(['#23272e', '#525a66', '#aeb6c2']) }
	],
	flatPalette: [],
	contradictions: []
}

const STICKER_PACK_BIBLE: StyleBible = {
	...ICON_PACK_BIBLE,
	name: 'Die-Cut Vinyl Sticker Pack',
	summary:
		'Expressive die-cut illustrated stickers with thick uniform white vinyl contour border and bold flat-cel shading.',
	perspectiveRule: 'Flat 2D vector-cel illustration with crisp die-cut white vinyl outline.',
	simplificationRules: [
		'Wrap entire silhouette in a clean uniform white die-cut sticker border',
		'Use bold cel-shaded color blocks and crisp linework'
	]
}

export const DOMAIN_PROFILES: Record<DomainProfileId, DomainProfileDefinition> = {
	freeform: {
		id: 'freeform',
		label: 'Freeform Illustration & Photo',
		shortLabel: 'Freeform',
		usesPixelPipeline: false,
		nearestNeighborCanvas: false,
		defaultPixelParams: { ...BASE_PIXEL_PARAMS, targetW: 64, targetH: 64, quantize: false },
		presets: PIXEL_PRESET_FORMATS
	},
	'pixel-16-cozy': {
		id: 'pixel-16-cozy',
		label: '16px Cozy Top-Down RPG',
		shortLabel: '16px Cozy RPG',
		usesPixelPipeline: true,
		nearestNeighborCanvas: true,
		defaultStyleBible: DEFAULT_COZY_16_STYLE_BIBLE,
		defaultPixelParams: { ...BASE_PIXEL_PARAMS },
		presets: PIXEL_PRESET_FORMATS
	},
	'pixel-32-iso': {
		id: 'pixel-32-iso',
		label: '32px Isometric Tactics',
		shortLabel: '32px Isometric',
		usesPixelPipeline: true,
		nearestNeighborCanvas: true,
		defaultStyleBible: ISO_32_STYLE_BIBLE,
		defaultPixelParams: {
			...BASE_PIXEL_PARAMS,
			targetW: 32,
			targetH: 32
		},
		presets: PIXEL_PRESET_FORMATS
	},
	'icon-pack': {
		id: 'icon-pack',
		label: 'Cohesive UI Icon Pack',
		shortLabel: 'Icon Pack',
		usesPixelPipeline: false,
		nearestNeighborCanvas: false,
		defaultStyleBible: ICON_PACK_BIBLE,
		defaultPixelParams: {
			...BASE_PIXEL_PARAMS,
			targetW: 64,
			targetH: 64,
			quantize: false,
			outlineMode: 'none'
		},
		presets: PIXEL_PRESET_FORMATS
	},
	'sticker-pack': {
		id: 'sticker-pack',
		label: 'Die-Cut Sticker Pack',
		shortLabel: 'Sticker Pack',
		usesPixelPipeline: false,
		nearestNeighborCanvas: false,
		defaultStyleBible: STICKER_PACK_BIBLE,
		defaultPixelParams: {
			...BASE_PIXEL_PARAMS,
			targetW: 64,
			targetH: 64,
			quantize: false,
			outlineMode: 'none'
		},
		presets: PIXEL_PRESET_FORMATS
	}
}

export const DOMAIN_PROFILE_LIST: readonly DomainProfileDefinition[] = [
	DOMAIN_PROFILES.freeform,
	DOMAIN_PROFILES['pixel-16-cozy'],
	DOMAIN_PROFILES['pixel-32-iso'],
	DOMAIN_PROFILES['icon-pack'],
	DOMAIN_PROFILES['sticker-pack']
]

export function createDefaultPixelParams(
	profileId: DomainProfileId = 'pixel-16-cozy'
): PixelPostProcessParams {
	return { ...DOMAIN_PROFILES[profileId].defaultPixelParams }
}

/**
 * Decorates a user prompt with Style Bible rules, grid layout specs, and an optimal solid
 * OKLab chroma-key background color when generating pixel-art sprites or domain packs.
 */
export function buildDomainGuidedPrompt(
	userPrompt: string,
	profileId: DomainProfileId,
	bible: StyleBible | undefined,
	pixelParams?: PixelPostProcessParams
): { prompt: string; chromaKeyHex?: string } {
	const profile = DOMAIN_PROFILES[profileId] ?? DOMAIN_PROFILES.freeform
	const activeBible = bible ?? profile.defaultStyleBible
	if (profileId === 'freeform' && !activeBible) {
		return { prompt: userPrompt }
	}

	const lines: string[] = [userPrompt.trim()]
	let chromaKeyHex: string | undefined

	if (activeBible) {
		lines.push(`Art Direction (${activeBible.name}): ${activeBible.perspectiveRule}`)
		if (activeBible.pixelScaleHint) {
			lines.push(`Target Scale: ${activeBible.pixelScaleHint}.`)
		}
		if (activeBible.lightDirection) {
			lines.push(`Lighting: ${activeBible.lightDirection} ${activeBible.ditheringPolicy}`)
		}
		if (activeBible.simplificationRules.length > 0) {
			lines.push(`Rules: ${activeBible.simplificationRules.join('; ')}.`)
		}
		const pal = flattenStyleBiblePalette(activeBible)
		if (pal.length > 0) {
			const sampleHexes = activeBible.paletteRamps
				.slice(0, 8)
				.map((r) => `${r.name}[${r.colors.join(',')}]`)
				.join(' ')
			if (sampleHexes) {
				lines.push(`Palette Ramps: ${sampleHexes}.`)
			}
		}
		if (activeBible.negativeRules.length > 0) {
			lines.push(`Strictly Avoid: ${activeBible.negativeRules.join(', ')}.`)
		}
	}

	if (profile.usesPixelPipeline && pixelParams) {
		const pal = flattenStyleBiblePalette(activeBible)
		if (pixelParams.seamlessTile) {
			lines.push(
				`Full-bleed seamless tileable ${pixelParams.targetW}x${pixelParams.targetH} pixel-art texture filling 100% of the frame edge-to-edge with uniform pixel density and zero borders.`
			)
		} else {
			chromaKeyHex = pickChromaKey(pal)
			const cols = Math.max(1, pixelParams.cols)
			const rows = Math.max(1, pixelParams.rows)
			const fw = Math.max(4, Math.round(pixelParams.targetW / cols))
			const fh = Math.max(4, Math.round(pixelParams.targetH / rows))
			if (cols > 1 || rows > 1) {
				lines.push(
					`Arrange as an exact ${cols}x${rows} uniform sprite grid (${cols} columns by ${rows} rows, each frame ${fw}x${fh} native pixel scale) separated by clean gutters, with consistent character height and foot baseline across every cell.`
				)
			} else {
				lines.push(
					`Single centered ${pixelParams.targetW}x${pixelParams.targetH} native pixel-art sprite with crisp 1:1 uniform square pixels and generous margin inside the frame.`
				)
			}
			lines.push(
				`Background MUST be 100% flat solid unshaded ${chromaKeyHex} chroma key with zero floor shadow, zero vignette, zero gradient, and zero anti-aliased halo.`
			)
		}
	}

	return {
		prompt: lines.filter(Boolean).join('\n'),
		chromaKeyHex
	}
}
