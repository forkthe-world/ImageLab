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

export type SpriteBlueprintPromptMode =
	| 'coscaled-single'
	| 'coscaled-turnaround'
	| 'coscaled-anim'
	| 'coscaled-atlas'
	| 'grass-rim-autotile'

export interface SpritePromptContext {
	category?: 'character' | 'tile' | 'prop' | 'building' | 'creature' | 'icon' | 'vfx'
	strictMode?: boolean
	anchorNames?: string[]
	moodboardCount?: number
	blueprintMode?: SpriteBlueprintPromptMode
	atlasSlotLabels?: string[]
}

/**
 * Decorates a user prompt with Style Bible rules, strict orthographic/perspective locks,
 * category-specific pixel-budget constraints, anchor authority instructions, and an optimal
 * solid OKLab chroma-key background color when generating pixel-art sprites or domain packs.
 */
export function buildDomainGuidedPrompt(
	userPrompt: string,
	profileId: DomainProfileId,
	bible: StyleBible | undefined,
	pixelParams?: PixelPostProcessParams,
	ctx?: SpritePromptContext
): { prompt: string; chromaKeyHex?: string } {
	const profile = DOMAIN_PROFILES[profileId] ?? DOMAIN_PROFILES.freeform
	const activeBible = bible ?? profile.defaultStyleBible
	if (profileId === 'freeform' && !activeBible) {
		return { prompt: userPrompt }
	}

	const strictMode = ctx?.strictMode ?? true
	const category = ctx?.category
	const anchorNames = ctx?.anchorNames ?? []
	const lines: string[] = []
	let chromaKeyHex: string | undefined

	const perspLower = (activeBible?.perspectiveRule ?? '').toLowerCase()
	const isIso =
		profileId === 'pixel-32-iso' || perspLower.includes('2:1') || perspLower.includes('dimetric')
	const isSide = !isIso && perspLower.includes('side')

	// 1. Lead & Subject
	if (profile.usesPixelPipeline && pixelParams) {
		lines.push(
			`Create an authentic, production-ready ${pixelParams.targetW}x${pixelParams.targetH} native-resolution indie RPG pixel-art sprite.`
		)
	}
	lines.push(`SUBJECT: ${userPrompt.trim()}`)

	// 2. Approved Pack Anchor Authority (overrides moodboard drift)
	if (anchorNames.length > 0) {
		lines.push(
			`APPROVED PACK ANCHORS (HIGHEST PRIORITY): Reference images labeled "APPROVED PACK ANCHOR" (${anchorNames.join(', ')}) are finished sprites from THIS EXACT GAME PACK. Strictly match their pixel cluster size, outline thickness, lighting warmth, shading contrast, saturation, and camera projection. Any Moodboard references are secondary color/theme inspiration ONLY and must NEVER override the anchors' perspective or pixel style.`
		)
	}

	// 3. Strict Orthographic / Isometric Alignment Lock
	if (profile.usesPixelPipeline && strictMode) {
		if (isIso) {
			lines.push(
				'ISOMETRIC ALIGNMENT LOCK (MANDATORY): Strictly follow 2:1 dimetric pixel-art projection (exact 2px across : 1px up staircase diagonals, zero vanishing points, zero flat front-facing walls).'
			)
		} else if (isSide) {
			lines.push(
				'SIDE-VIEW ALIGNMENT LOCK (MANDATORY): Strictly flat 2D orthographic side-scroller view with horizontal ground plane and vertical walls — zero 3D rotation or foreshortening.'
			)
		} else {
			lines.push(
				'ORTHOGRAPHIC 3/4 ALIGNMENT LOCK (MANDATORY): Front facades, roof ridges, eaves, doors, chest lids, and shoulders MUST run strictly HORIZONTAL/parallel to the bottom ground line with strictly VERTICAL side walls — ZERO 30-degree or 45-degree isometric diamond rotation, ZERO angled corner perspective, EVEN IF a moodboard reference is isometric.'
			)
		}
	}

	// 4. Category-Specific Composition & Pixel-Budget Rules
	if (profile.usesPixelPipeline && pixelParams && strictMode) {
		const isTiny = Math.max(pixelParams.targetW, pixelParams.targetH) <= 24
		if (pixelParams.seamlessTile || category === 'tile') {
			const lowerPrompt = userPrompt.toLowerCase()
			const isMasonryTile =
				/\b(cobble|stone|brick|flagstone|paver|plank|parquet|tile floor|masonry|slate)\b/.test(
					lowerPrompt
				)
			if (isMasonryTile) {
				lines.push(
					`TILE PIXEL BUDGET (MASONRY STRICT): Calm, walkable ${pixelParams.targetW}x${pixelParams.targetH} stone/paved floor tile. Draw ONLY 4–6 chunky rounded irregular stones or planks separated by soft darker mortar/earth crevices using 2–4 harmonious shades from ONE terrain ramp — NEVER high-frequency speckled confetti, NEVER diagonal bands, NEVER unrelated blue/orange/purple accent pixels.`
				)
			} else {
				lines.push(
					`TILE PIXEL BUDGET (ORGANIC GROUND STRICT): Calm, walkable ${pixelParams.targetW}x${pixelParams.targetH} seamless ground tile. Keep ~85% of the surface a quiet, even, flat base terrain color, accented ONLY by 2–4 sparse, tiny 2-to-3px hand-pixeled surface tufts (e.g. tiny V/W grass blades in one slightly lighter green + one subtle darker root pixel) scattered irregularly. STRICTLY FORBIDDEN: NO diagonal stripes or bands, NO large bright blobs or swooshes, NO circular patches, NO polka-dot grids, NO flowers, NO unrelated accent hues.`
				)
			}
		} else if (category === 'building') {
			lines.push(
				'BUILDING COMPOSITION LOCK: Front-facing horizontal-baseline RPG facade filling 82–88% of the frame width/height, strictly horizontal roof eaves and bottom foundation, clear readable door and warm window blocks, crisp simplified shingle bands.'
			)
		} else if (category === 'character' || category === 'creature') {
			lines.push(
				'CHARACTER COMPOSITION LOCK: Front-facing orthographic RPG sprite filling 80–86% of frame height, clear readable silhouette and head-to-body chibi proportions, crisp 2-pixel dark eyes (never smudged), balanced grounded feet.'
			)
		} else if (isTiny) {
			lines.push(
				`SMALL SPRITE CLARITY LOCK (${pixelParams.targetW}x${pixelParams.targetH}): Bold, iconic front-facing silhouette filling 78–85% of the frame (keep only 1–2px margin — NEVER shrink into a tiny blurry speck). Use at most 2–3 cohesive material tones with big, immediately recognizable focal shapes and zero micro-grain noise.`
			)
		}
	}

	// 5. Style Bible Rules & Material Ramp Discipline
	if (activeBible) {
		lines.push(
			`ART DIRECTION (${activeBible.name}): ${activeBible.summary || activeBible.perspectiveRule}`
		)
		lines.push(`PERSPECTIVE RULE: ${activeBible.perspectiveRule}`)
		if (activeBible.pixelScaleHint) {
			lines.push(`TARGET PIXEL SCALE: ${activeBible.pixelScaleHint}.`)
		}
		if (activeBible.lightDirection) {
			lines.push(`LIGHTING & SHADING: ${activeBible.lightDirection} ${activeBible.ditheringPolicy}`)
		}
		const outlineText =
			activeBible.outlineStyle === 'pure_black'
				? 'crisp 1px pure black #000000 outer pixel outline'
				: activeBible.outlineStyle === 'none'
					? 'lineless silhouette separation (zero dark outer outline)'
					: `crisp 1px hue-shifted dark outer pixel outline anchored around ${activeBible.outlineColor || '#1e191c'}`
		lines.push(`OUTLINE POLICY: ${outlineText}.`)
		if (activeBible.simplificationRules.length > 0) {
			lines.push(`SIMPLIFICATION RULES: ${activeBible.simplificationRules.join('; ')}.`)
		}
		const pal = flattenStyleBiblePalette(activeBible)
		if (pal.length > 0) {
			const sampleHexes = activeBible.paletteRamps
				.slice(0, 12)
				.map((r) => `${r.name}[${r.colors.join(',')}]`)
				.join(' | ')
			if (sampleHexes) {
				lines.push(
					`PALETTE RAMPS (pick ONLY the 1–3 ramps matching this subject's materials — NEVER bleed unrelated accent hues into stone, grass, or wood): ${sampleHexes}.`
				)
			}
		}
		if (activeBible.negativeRules.length > 0) {
			lines.push(
				`FORBIDDEN: ${activeBible.negativeRules.join(', ')}, mixels, anti-aliased blur, soft airbrushing, noisy single-pixel confetti.`
			)
		}
	}

	// 6. Grid Layout, Co-Scaled Stage Blueprints & Background Chroma-Key Isolation
	if (profile.usesPixelPipeline && pixelParams) {
		const pal = flattenStyleBiblePalette(activeBible)
		const blueprintMode = ctx?.blueprintMode
		if (blueprintMode === 'grass-rim-autotile') {
			lines.push(
				'AUTOTILE GRASS-RIM BLUEPRINT (MANDATORY): Treat the LAST reference image as a pixel-exact 48×48 (3×3 tiles of 16px) layout guide. Keep the thin outer 5px grass border matching the approved Grass Anchor tile seamlessly along all four edges. Break up the inner transition organically with irregular grassy tufts/pebbles (no stiff straight rectangle box), and fill the inner 3×3 block with cohesive walkable 16px terrain texture. Fill 100% of the 48×48 canvas edge-to-edge with crisp opaque pixels.'
			)
		} else if (pixelParams.seamlessTile) {
			lines.push(
				`SEAMLESS EDGE-TO-EDGE LOCK: Fill 100% of the canvas edge-to-edge with crisp opaque ${pixelParams.targetW}x${pixelParams.targetH} pixel terrain (zero borders, zero margins, zero vignette). Left edge MUST wrap seamlessly into right edge, and top edge MUST wrap seamlessly into bottom edge.`
			)
		} else {
			chromaKeyHex = pickChromaKey(pal)
			const cols = Math.max(1, pixelParams.cols)
			const rows = Math.max(1, pixelParams.rows)
			const fw = Math.max(4, Math.round(pixelParams.targetW / cols))
			const fh = Math.max(4, Math.round(pixelParams.targetH / rows))
			if (blueprintMode === 'coscaled-single') {
				lines.push(
					`CO-SCALED STAGE BLUEPRINT (MANDATORY): The LAST reference image is a pixel-exact 1:1 scale blueprint. Keep the LEFT approved anchor sprite untouched as your scale & pixel-size ruler. Paint ONLY the requested new sprite strictly inside the RIGHT-HAND dashed box, resting on the exact shared ground baseline with identical pixel thickness, outline weight, and lighting. Completely ERASE all dashed border lines and divider lines so the empty background is 100% flat solid ${chromaKeyHex}.`
				)
			} else if (blueprintMode === 'coscaled-turnaround') {
				lines.push(
					`3×1 TURNAROUND BLUEPRINT (MANDATORY): The LAST reference image is a 3-slot turnaround stage where Slot 1 (left) ALREADY contains the approved Front (Down) character sprite. Preserve Slot 1 faithfully and paint matching Side Profile (Slot 2, middle) and Back/Up View (Slot 3, right) of the EXACT SAME character at identical head height, foot baseline, outfit colors, hair silhouette, and pixel density. Completely ERASE all dashed box outlines into flat solid ${chromaKeyHex}.`
				)
			} else if (blueprintMode === 'coscaled-anim') {
				lines.push(
					`4×1 ANIMATION STRIP BLUEPRINT (MANDATORY): The LAST reference image places the approved 1:1 Anchor sprite on the left for scale and identity lock. Paint a smooth ${cols}×${rows} looping animation strip across the ${cols * rows} right-hand dashed slots (left-to-right), preserving exact head height, foot baseline, outfit colors, and pixel scale in every frame. Completely ERASE all dashed box outlines and divider lines into flat solid ${chromaKeyHex}.`
				)
			} else if (blueprintMode === 'coscaled-atlas') {
				const labels = (ctx?.atlasSlotLabels ?? [])
					.map((label, idx) => `Slot ${idx + 1}: ${label}`)
					.join('; ')
				lines.push(
					`CO-SCALED PROP ATLAS BLUEPRINT (MANDATORY): The LAST reference image places the approved 1:1 Anchor sprite on the left as a strict pixel-scale ruler. Paint each distinct prop cleanly centered inside its numbered dashed cell on the right (left-to-right, top-to-bottom): ${labels}. Keep identical pixel density, outline weight, and lighting across every cell, with zero overlap across cell walls. Completely ERASE all dashed lines and divider lines into flat solid ${chromaKeyHex}.`
				)
			} else if (cols > 1 || rows > 1) {
				lines.push(
					`STRICT GRID SLOTS: Output an exact ${cols}x${rows} uniform sprite grid (${cols} columns by ${rows} rows, each frame ${fw}x${fh} native pixel scale) separated by clean ${chromaKeyHex} gutters, locking identical character height and foot baseline across every cell.`
				)
			} else {
				const marginHint =
					Math.max(pixelParams.targetW, pixelParams.targetH) <= 24
						? 'tight 1–2px empty chroma-key margin so the sprite fills ~82% of the frame'
						: 'clean empty chroma-key breathing margin on all four sides without clipping'
				lines.push(
					`FRAMING & NATIVE GRID: Single centered ${pixelParams.targetW}x${pixelParams.targetH} pixel-art sprite drawn with uniform chunky square pixels and ${marginHint}.`
				)
			}
			lines.push(
				`BACKGROUND ISOLATION: Fill 100% of the empty background with ONE completely flat, unshaded solid ${chromaKeyHex} chroma key — zero floor shadow, zero vignette, zero gradient, zero checkerboard, and zero anti-aliased halo.`
			)
		}
	}

	return {
		prompt: lines.filter(Boolean).join('\n\n'),
		chromaKeyHex
	}
}
