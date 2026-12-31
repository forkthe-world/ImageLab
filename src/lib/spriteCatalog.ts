// Complete Cloverpatch 76-Item / 97-PNG Sprite World Catalog & Types
// ------------------------------------------------------------------
// Faithful TypeScript port of sprite_creator/backend/app/catalog.py + schemas.py.
// Pure data & helper functions with zero DOM or React dependencies.

export type GuideMode = 'blueprint' | 'silhouette' | 'retexture'

export type MoodboardAfterHeroesPolicy = 'non_conflicting' | 'none' | 'all'

export type WorldAssetFamily =
	| 'terrain_meadow'
	| 'terrain_fence'
	| 'crops_sheet'
	| 'static_structure'
	| 'static_prop'
	| 'vfx_strip'
	| 'recolor_variant'
	| 'char_turnaround'
	| 'player_strip'
	| 'npc_sheet'
	| 'animal_sheet'

export type WorldAssetCategory =
	'terrain' | 'buildings' | 'props' | 'crops' | 'vfx' | 'player' | 'npcs' | 'animals'

export type WorldSubSpecKind =
	'tile_seamless' | 'autotile_block' | 'pond_block' | 'deco_grid' | 'cliff_block' | 'anim_grid'

export type MoodboardRole =
	'atmosphere' | 'architecture' | 'character' | 'creature' | 'palette' | 'exclude'

export interface WorldPostProcessParams {
	scaleMethod: 'mode' | 'center' | 'median' | 'area'
	gridOffsetX: number
	gridOffsetY: number
	autoPhase: boolean
	bgTolerance: number
	defringeStrength: number
	alphaMode: 'binary' | 'soft'
	alphaThreshold: number
	paletteLock: boolean
	paletteStrength: number
	ditherMode: 'none' | 'bayer2' | 'bayer4'
	despeckle: boolean
	outlineOverride: 'bible' | 'tinted_dark' | 'pure_black' | 'none'
	outlineThickness: 0 | 1
	addShadow: boolean
	shadowOpacity: number
	autoAlignAnchor: boolean
	seamlessBlend: number
	recolorHueShift: number
	fitMode: 'canvas' | 'fit_source' | 'fit_height'
	fitScale: number
	clusterClean: number
	flattenTileCenter: boolean
	lockHeadToTurnaround: boolean
	headLockRatio: number
}

export interface WorldQAReport {
	status: 'ok' | 'warn' | 'fail'
	seamScore?: number | null
	anchorDriftPx?: [number, number] | null
	footprintCoverage?: number | null
	offPaletteRatio: number
	semiTransparentPixels: number
	temporalDriftPx?: number | null
	turnaroundColorDelta?: number | null
	frameChurnMax?: number | null
	notes: string[]
}

export interface WorldSubSlotState {
	subId: string
	hasRaw: boolean
	hasPrevRaw: boolean
	hasGuide: boolean
	hasProcessed: boolean
	isIdleOverridden: boolean
	npcWalkOnly?: boolean
	params: WorldPostProcessParams
	qa?: WorldQAReport | null
	updatedAt?: number | null
	lastModel?: string | null
	chromaKey?: string | null
	guideTargetRoi?: [number, number, number, number] | null
	stageLogicalSize?: [number, number] | null
}

export interface WorldAssetSlotState {
	status: 'pending' | 'generated' | 'approved' | 'manual'
	approved: boolean
	pinnedAnchor: boolean
	isRecolorOverridden: boolean
	isIdleOverridden: boolean
	customPromptNote: string
	guideMode: GuideMode | null
	contextRefs: string[]
	useScaleStage: boolean
	fenceRing?: boolean
	singleBlade?: boolean
	guideTargetRoi?: [number, number, number, number] | null
	stageLogicalSize?: [number, number] | null
	hasRaw: boolean
	hasPrevRaw: boolean
	hasGuide: boolean
	hasProcessed: boolean
	params: WorldPostProcessParams
	qa?: WorldQAReport | null
	updatedAt?: number | null
	lastModel?: string | null
	lastPrompt?: string | null
	chromaKey?: string | null
	subStates: Record<string, WorldSubSlotState>
}

export interface PreviewAnimDef {
	label: string
	row: number
	frames: number | readonly number[]
	fps: number
}

export interface CatalogSubSpec {
	subId: string
	label: string
	width: number
	height: number
	promptHint: string
	kind: WorldSubSpecKind
	cellW: number
	cellH: number
	cols: number
	rows: number
	sourceCells: ReadonlyArray<readonly [number, number]>
	targetRows: readonly number[]
	loopToCounts: readonly number[]
	cropBox?: readonly [number, number, number, number]
	hasTransparentBg: boolean
}

export interface CropDef {
	cropId: string
	label: string
	baseCol: number
	row: number
}

export interface CatalogItem {
	id: string
	key: string
	label: string
	family: WorldAssetFamily
	category: WorldAssetCategory
	width: number
	height: number
	outputs: readonly string[]
	promptHint: string
	moodboardRoles: readonly MoodboardRole[]
	isHero: boolean
	heroOrder?: number
	inVerticalSlice: boolean
	isVirtual: boolean
	isOverlay: boolean
	singleBladeCross: boolean
	recolorParent?: string
	recolorRamp?: string
	recolorDefaultShift: number
	defaultShadow: boolean
	alphaMode: 'binary' | 'soft'
	frameW?: number
	frameH?: number
	frameCount?: number
	activeFrames: readonly number[]
	cropBox?: readonly [number, number, number, number]
	anchorX?: number
	anchorY?: number
	subSpecs: readonly CatalogSubSpec[]
	previewAnimations: readonly PreviewAnimDef[]
}

export const WORLD_CATEGORY_OPTIONS: ReadonlyArray<{
	id: 'all' | WorldAssetCategory
	label: string
}> = [
	{ id: 'all', label: 'All' },
	{ id: 'terrain', label: 'Terrain' },
	{ id: 'buildings', label: 'Buildings' },
	{ id: 'props', label: 'Props' },
	{ id: 'crops', label: 'Crops' },
	{ id: 'vfx', label: 'VFX' },
	{ id: 'player', label: 'Player' },
	{ id: 'npcs', label: 'NPCs' },
	{ id: 'animals', label: 'Animals' }
]

// Exact Cloverpatch atlas coordinates (from world.ts, village.ts, renderer.ts & autotile.py)
export const MEADOW_DECOS: ReadonlyArray<readonly [number, number, string]> = [
	[1, 0, 'small blossom cluster A'],
	[2, 0, 'tiny single flower'],
	[3, 0, 'small twin wildflower'],
	[4, 0, 'small round flower B'],
	[1, 1, 'forageable red/accent cap mushroom'],
	[1, 2, 'forageable brown earthy mushroom'],
	[4, 1, 'tiny ground pebble group A'],
	[4, 2, 'tiny ground pebble group B'],
	[5, 2, 'small water lily pad'],
	[5, 3, 'large notched water lily pad'],
	[5, 4, 'water reed / cattail stalk'],
	[5, 5, 'warm accent flower trio']
]

export const MEADOW_PATH_OUTER = [11 * 16, 0] as const // (176, 0), 48x48
export const MEADOW_PATH_INNER = [13 * 16, 3 * 16] as const // (208, 48), 32x32
export const MEADOW_SOIL_OUTER = [2 * 16, 8 * 16] as const // (32, 128), 48x48
export const MEADOW_SOIL_INNER = [0, 8 * 16] as const // (0, 128), 32x32
export const MEADOW_POND_RECT = [32, 48, 48, 48] as const
export const MEADOW_GRASS_PATCH_RECT = [160, 112, 64, 64] as const
export const MEADOW_CLIFF_RECT = [112, 0, 64, 84] as const
export const MEADOW_WATER_BRIDGE_RECT = [32, 96, 80, 32] as const
export const MEADOW_VPATH_POS = [224, 0] as const
export const MEADOW_VSTREAM_POS = [16, 48] as const

export const MEADOW_STONES: ReadonlyArray<readonly [number, number, string]> = [
	[0, 0, 'stone stairs top'],
	[0, 1, 'stone stairs mid A'],
	[0, 2, 'stone stairs mid B'],
	[0, 3, 'stone stairs broken'],
	[0, 4, 'stone wall edge'],
	[0, 5, 'round stone boulder'],
	[2, 1, 'stepping stones TL'],
	[3, 1, 'stepping stones TR'],
	[2, 2, 'stepping stones BL'],
	[3, 2, 'stepping stones BR']
]

// 8 active cells of tiles/fence.png (96x64) in compact 2x4 guide (32x64)
export const FENCE_ACTIVE_SLOTS: ReadonlyArray<readonly [number, number, number, number]> = [
	[0, 0, 0, 0],
	[1, 0, 16, 0],
	[0, 1, 0, 16],
	[1, 1, 80, 16],
	[0, 2, 0, 32],
	[1, 2, 80, 32],
	[0, 3, 0, 48],
	[1, 3, 16, 48]
]

export const ACTIVE_CROPS: readonly CropDef[] = [
	{ cropId: 'turnip', label: 'Turnip / pale root', baseCol: 0, row: 0 },
	{ cropId: 'pumpkin', label: 'Pumpkin / gourd', baseCol: 0, row: 1 },
	{ cropId: 'sunflower', label: 'Sunflower / tall bloom', baseCol: 4, row: 1 },
	{ cropId: 'wheat', label: 'Wheat / grain sheaf', baseCol: 0, row: 2 },
	{ cropId: 'beet', label: 'Beet / dark root', baseCol: 0, row: 5 },
	{ cropId: 'carrot', label: 'Carrot / amber root', baseCol: 0, row: 6 }
]

export const CHAR_FRAME_W = 59
export const CHAR_FRAME_H = 49
export const CHAR_ANCHOR_X = 29
export const CHAR_ANCHOR_Y = 35
export const CHAR_TIGHT_CROP = [15, 0, 44, 38] as const // 29x38, local feet (14, 35)
export const CHAR_ACTION_CROP = [5, 2, 54, 47] as const // 49x45, local feet (24, 33)

export const BASE_WORLD_PARAMS: WorldPostProcessParams = {
	scaleMethod: 'mode',
	gridOffsetX: 0,
	gridOffsetY: 0,
	autoPhase: true,
	bgTolerance: 0.14,
	defringeStrength: 1,
	alphaMode: 'binary',
	alphaThreshold: 128,
	paletteLock: true,
	paletteStrength: 0.8,
	ditherMode: 'none',
	despeckle: true,
	outlineOverride: 'none',
	outlineThickness: 0,
	addShadow: false,
	shadowOpacity: 0.34,
	autoAlignAnchor: false,
	seamlessBlend: 2,
	recolorHueShift: 0,
	fitMode: 'canvas',
	fitScale: 1,
	clusterClean: 0,
	flattenTileCenter: false,
	lockHeadToTurnaround: false,
	headLockRatio: 0.58
}

export function supportsHeadLock(item: CatalogItem, subId: string | null = null): boolean {
	if (item.family === 'player_strip') {
		return ['walk', 'run', 'pickup'].some((act) => item.id.startsWith(`player--${act}-`))
	}
	if (item.family === 'npc_sheet') {
		return subId === 'down' || subId === 'up' || subId === 'side'
	}
	return false
}

export function defaultProceduralIdle(item: CatalogItem, subId: string | null = null): boolean {
	if (item.family === 'player_strip' && item.id.startsWith('player--idle-')) return true
	if (item.family === 'animal_sheet' && subId === 'idle') return true
	return false
}

export function recommendedGuideMode(item: CatalogItem, subId: string | null = null): GuideMode {
	if (item.family === 'terrain_meadow' && subId === 'cliffs') return 'silhouette'
	if (item.family === 'player_strip') return 'silhouette'
	if ((item.family === 'npc_sheet' || item.family === 'animal_sheet') && subId !== 'turnaround') {
		return 'silhouette'
	}
	return 'blueprint'
}

export function getDefaultWorldParams(
	item: CatalogItem,
	subId: string | null = null
): WorldPostProcessParams {
	if (subId && item.family === 'terrain_meadow') {
		const sub = item.subSpecs.find((s) => s.subId === subId)
		if (
			sub &&
			(sub.kind === 'tile_seamless' || sub.kind === 'autotile_block' || sub.kind === 'pond_block')
		) {
			const isBlock = sub.kind === 'autotile_block'
			const isSeamless = sub.kind === 'tile_seamless'
			return {
				...BASE_WORLD_PARAMS,
				scaleMethod: isBlock || isSeamless ? 'center' : 'mode',
				alphaMode: 'binary',
				paletteLock: true,
				paletteStrength: isBlock ? 0.55 : isSeamless ? 0.6 : 0.85,
				outlineOverride: 'none',
				outlineThickness: 0,
				addShadow: false,
				despeckle: false,
				autoAlignAnchor: false,
				seamlessBlend: isSeamless ? 4 : 0,
				flattenTileCenter: subId === 'grass' || subId === 'path' || subId === 'soil',
				fitMode: 'canvas'
			}
		}
		if (sub && sub.kind === 'deco_grid') {
			return {
				...BASE_WORLD_PARAMS,
				scaleMethod: 'mode',
				paletteStrength: 0.75,
				despeckle: true,
				clusterClean: 1,
				fitMode: 'canvas'
			}
		}
		if (sub && sub.kind === 'cliff_block') {
			return {
				...BASE_WORLD_PARAMS,
				scaleMethod: 'mode',
				paletteStrength: 0.8,
				despeckle: true,
				clusterClean: 1,
				fitMode: 'canvas'
			}
		}
	}

	if (item.alphaMode === 'soft') {
		return {
			...BASE_WORLD_PARAMS,
			scaleMethod: 'area',
			alphaMode: 'soft',
			bgTolerance: 0.12,
			defringeStrength: 1,
			paletteLock: false,
			paletteStrength: 0.65,
			despeckle: false,
			fitMode: 'fit_source',
			fitScale: 1
		}
	}

	if (item.family === 'char_turnaround') {
		return {
			...BASE_WORLD_PARAMS,
			scaleMethod: 'center',
			paletteStrength: 0.68,
			despeckle: true,
			autoAlignAnchor: true,
			fitMode: 'fit_source',
			fitScale: 1.05,
			clusterClean: 1
		}
	}

	if (
		item.family === 'player_strip' ||
		item.family === 'npc_sheet' ||
		item.family === 'animal_sheet'
	) {
		return {
			...BASE_WORLD_PARAMS,
			scaleMethod: 'center',
			paletteStrength: 0.68,
			despeckle: true,
			autoAlignAnchor: true,
			fitMode: subId === 'turnaround' ? 'fit_source' : 'fit_height',
			fitScale: subId === 'turnaround' ? 1.05 : 1,
			clusterClean: 1,
			lockHeadToTurnaround: supportsHeadLock(item, subId),
			headLockRatio: 0.58
		}
	}

	if (item.family === 'recolor_variant') {
		return {
			...BASE_WORLD_PARAMS,
			paletteLock: true,
			paletteStrength: 0.85,
			despeckle: false,
			recolorHueShift: item.recolorDefaultShift
		}
	}

	if (item.family === 'terrain_fence') {
		return {
			...BASE_WORLD_PARAMS,
			scaleMethod: 'mode',
			paletteStrength: 0.8,
			despeckle: true,
			fitMode: 'fit_source',
			fitScale: 1,
			clusterClean: 1
		}
	}

	if (item.family === 'static_structure' || item.family === 'static_prop') {
		return {
			...BASE_WORLD_PARAMS,
			scaleMethod: 'mode',
			paletteStrength: 0.8,
			despeckle: true,
			addShadow: item.defaultShadow,
			fitMode: 'fit_source',
			fitScale: 1,
			clusterClean: 1
		}
	}

	return {
		...BASE_WORLD_PARAMS,
		addShadow: item.defaultShadow
	}
}

export function createInitialAssetSlotState(item: CatalogItem): WorldAssetSlotState {
	const subStates: Record<string, WorldSubSlotState> = {}
	for (const sub of item.subSpecs) {
		subStates[sub.subId] = {
			subId: sub.subId,
			hasRaw: false,
			hasPrevRaw: false,
			hasGuide: false,
			hasProcessed: false,
			isIdleOverridden: false,
			params: getDefaultWorldParams(item, sub.subId),
			qa: null,
			updatedAt: null,
			lastModel: null,
			chromaKey: null
		}
	}
	return {
		status: 'pending',
		approved: false,
		pinnedAnchor: false,
		isRecolorOverridden: false,
		isIdleOverridden: false,
		customPromptNote: '',
		guideMode: null,
		contextRefs: [],
		useScaleStage: !item.isOverlay,
		hasRaw: false,
		hasPrevRaw: false,
		hasGuide: false,
		hasProcessed: false,
		params: getDefaultWorldParams(item, null),
		qa: null,
		updatedAt: null,
		lastModel: null,
		lastPrompt: null,
		chromaKey: null,
		subStates
	}
}

function makeSub(
	partial: Partial<CatalogSubSpec> &
		Pick<CatalogSubSpec, 'subId' | 'label' | 'width' | 'height' | 'promptHint'>
): CatalogSubSpec {
	return {
		kind: 'anim_grid',
		cellW: 0,
		cellH: 0,
		cols: 1,
		rows: 1,
		sourceCells: [],
		targetRows: [],
		loopToCounts: [],
		hasTransparentBg: true,
		...partial
	}
}

function makeItem(
	partial: Partial<CatalogItem> &
		Pick<
			CatalogItem,
			'id' | 'key' | 'label' | 'family' | 'category' | 'width' | 'height' | 'outputs' | 'promptHint'
		>
): CatalogItem {
	return {
		moodboardRoles: ['atmosphere'],
		isHero: false,
		inVerticalSlice: false,
		isVirtual: false,
		isOverlay: false,
		singleBladeCross: false,
		recolorDefaultShift: 0,
		defaultShadow: false,
		alphaMode: 'binary',
		activeFrames: [],
		subSpecs: [],
		previewAnimations: [],
		...partial
	}
}

export const MEADOW_SUBS: readonly CatalogSubSpec[] = [
	makeSub({
		subId: 'grass',
		label: 'Grass 4×4 Seamless (64×64)',
		width: 64,
		height: 64,
		kind: 'tile_seamless',
		hasTransparentBg: false,
		promptHint:
			'A seamlessly tileable 64x64 (4x4 tiles) calm, lush, hand-pixeled 16px top-down RPG meadow grass floor. Keep ~85% of the surface a quiet, cohesive base meadow green, accented ONLY by delicate, sparse 2-to-4-pixel hand-crafted grass-blade tufts (tiny V/W blade clusters in one slightly lighter highlight green with a subtle darker root pixel) and tiny scattered clover pixels spaced organically and irregularly across the entire 64x64 area. STRICTLY FORBIDDEN: NO large bright round moss blobs, NO circular patches, NO brown dirt/mud blotches, NO flowers, NO rocks, NO visible 16x16 or 32x32 repeating grid cells. Every edge wraps seamlessly with zero seam.'
	}),
	makeSub({
		subId: 'path',
		label: 'Path Autotile (48×48)',
		width: 48,
		height: 48,
		kind: 'autotile_block',
		hasTransparentBg: false,
		promptHint:
			'A richly styled 48x48 3x3 top-down autotile block of a worn medieval village path surrounded along its thin outer 5px rim by grass turf matching the hero grass floor. Style the ENTIRE inner road with authentic hand-pixeled detail matching the moodboard: packed warm earth inlaid with irregular weathered cobblestones, worn flagstones, small scattered pebbles, and crisp darker earth crevices using BOTH the dirt ramp AND stone ramp colors (visible lighter stone/sand highlights + darker outlines/crevices between stones). Distribute the stones and earth grain evenly across the whole road (NO single bright central bullseye/rosette, AND NEVER a plain flat single-color brown fill). Break up all four outer edges organically with jagged overhanging grass blades and mossy edge pebbles.'
	}),
	makeSub({
		subId: 'soil',
		label: 'Tilled Soil Autotile (48×48)',
		width: 48,
		height: 48,
		kind: 'autotile_block',
		hasTransparentBg: false,
		promptHint:
			'A 48x48 3x3 autotile block showing rich dark tilled farm soil surrounded on all four outer sides by matching grass turf. CRITICAL: Keep the entire central soil square uniform horizontal/even tilled earth with ZERO radial vignette or central bright spot, clearly darker and richer than the dirt path.'
	}),
	makeSub({
		subId: 'pond',
		label: 'Pond 3×3 (48×48)',
		width: 48,
		height: 48,
		kind: 'pond_block',
		hasTransparentBg: false,
		promptHint:
			'A 48x48 top-down 3x3 small pond block surrounded by grassy earthy banks along its outer rim, with a calm readable water basin in the center matching the water ramp. Preserve the exact layout.'
	}),
	makeSub({
		subId: 'decos',
		label: '12 Ground Decos (4×3)',
		width: 64,
		height: 48,
		kind: 'deco_grid',
		cellW: 16,
		cellH: 16,
		cols: 4,
		rows: 3,
		hasTransparentBg: true,
		promptHint:
			'A 4x3 grid of 12 bold, readable 16x16 top-down ground decorations — EACH sprite MUST fill 65–80% (10–13px wide) of its 16x16 cell (NEVER tiny 3px dots!): row 1: four lush wildflower & lavender blossom clusters; row 2: chunky terracotta-cap mushroom, chunky brown earthy mushroom, bold stone pebble cluster A, bold stone pebble cluster B; row 3: wide green lily pad, large notched lily pad, tall pond cattail reed stalk, warm blossom trio.'
	}),
	makeSub({
		subId: 'cliffs',
		label: 'Cliffs & Ledges (64×84)',
		width: 64,
		height: 84,
		kind: 'cliff_block',
		hasTransparentBg: true,
		promptHint:
			'STRICT RECTILINEAR 16px tilemap elevation cliff strips filling the EXACT rectangular silhouette of the guide (NEVER a floating round grassy boulder island!): top half = crisp rectangular grass-topped plateau edge with clean scalloped grass overhang; bottom half = straight vertical terraced limestone & warm earth cliff wall faces with flat horizontal bottom baseline.'
	}),
	makeSub({
		subId: 'stones',
		label: 'Stairs & Stepping Stones (5×2)',
		width: 80,
		height: 32,
		kind: 'deco_grid',
		cellW: 16,
		cellH: 16,
		cols: 5,
		rows: 2,
		hasTransparentBg: true,
		promptHint:
			'A 5x2 grid of 10 isolated 16x16 top-down weathered stone stair segments, stone wall edge, round boulder, and flat stepping stones strictly centered inside each cell.'
	}),
	makeSub({
		subId: 'water_bridge',
		label: 'Water Channel & Stepping Islands (80×32)',
		width: 80,
		height: 32,
		kind: 'pond_block',
		hasTransparentBg: false,
		promptHint:
			'A calm dark water channel (80x32) with two small mossy grass stepping islands matching the hero grass floor and pond water.'
	})
]

function makeNpcSubs(): CatalogSubSpec[] {
	return [
		makeSub({
			subId: 'turnaround',
			label: 'Turnaround (Front / Back / Side)',
			width: 29 * 3,
			height: 38,
			kind: 'anim_grid',
			cellW: 29,
			cellH: 38,
			cols: 3,
			rows: 1,
			cropBox: CHAR_TIGHT_CROP,
			sourceCells: [
				[0, 1],
				[0, 3],
				[0, 5]
			],
			promptHint:
				'Three turnaround sprites of the SAME medieval villager in strict 3/4 top-down 16px chibi proportions: left = front facing down, center = back facing up, right = side profile facing right. Keep identical outfit, hair, silhouette height, and palette across all 3 views.'
		}),
		makeSub({
			subId: 'down',
			label: 'Front (Idle + Walk)',
			width: 29 * 4,
			height: 38 * 2,
			kind: 'anim_grid',
			cellW: 29,
			cellH: 38,
			cols: 4,
			rows: 2,
			cropBox: CHAR_TIGHT_CROP,
			targetRows: [1, 2],
			promptHint:
				'1 row x 4 columns front-facing walk cycle sprite sheet matching the approved villager turnaround (facing down). Keep exact poses, consistent outfit, head, and colors on ALL 4 frames, and feet alignment.'
		}),
		makeSub({
			subId: 'up',
			label: 'Back (Idle + Walk)',
			width: 29 * 4,
			height: 38 * 2,
			kind: 'anim_grid',
			cellW: 29,
			cellH: 38,
			cols: 4,
			rows: 2,
			cropBox: CHAR_TIGHT_CROP,
			targetRows: [3, 4],
			promptHint:
				'1 row x 4 columns back-facing walk cycle sprite sheet matching the approved villager turnaround (facing up). Keep exact poses, consistent outfit, head, and colors on ALL 4 frames, and feet alignment.'
		}),
		makeSub({
			subId: 'side',
			label: 'Side (Idle + Walk)',
			width: 29 * 4,
			height: 38 * 2,
			kind: 'anim_grid',
			cellW: 29,
			cellH: 38,
			cols: 4,
			rows: 2,
			cropBox: CHAR_TIGHT_CROP,
			targetRows: [5, 6],
			promptHint:
				'1 row x 4 columns side-profile walk cycle sprite sheet (facing right) matching the approved villager turnaround. Keep exact poses, consistent shirt, hair, and hat color on ALL 4 frames, and feet alignment.'
		})
	]
}

function makeAnimalSubs(
	animalDesc: string,
	cropBox: readonly [number, number, number, number],
	walkCounts: readonly [number, number, number],
	eatCounts: readonly [number, number, number]
): CatalogSubSpec[] {
	const cw = cropBox[2] - cropBox[0]
	const ch = cropBox[3] - cropBox[1]
	const walkCols = Math.max(...walkCounts)
	const eatKeyCols = 5
	return [
		makeSub({
			subId: 'turnaround',
			label: 'Turnaround (Side / Front / Back)',
			width: cw * 3,
			height: ch,
			kind: 'anim_grid',
			cellW: cw,
			cellH: ch,
			cols: 3,
			rows: 1,
			cropBox,
			sourceCells: [
				[0, 1],
				[0, 2],
				[0, 3]
			],
			promptHint: `Three turnaround sprites of the SAME tiny 16px top-down ${animalDesc}: left = side profile facing right, center = front facing down, right = back facing up. Preserve the exact compact silhouette, proportions, and cozy ground-readable pose.`
		}),
		makeSub({
			subId: 'idle',
			label: 'Idle (3 dir × 4f · $0)',
			width: cw * 4,
			height: ch * 3,
			kind: 'anim_grid',
			cellW: cw,
			cellH: ch,
			cols: 4,
			rows: 3,
			cropBox,
			targetRows: [1, 2, 3],
			loopToCounts: [4, 4, 4],
			promptHint: `3 rows x 4 columns idle animation sheet for the approved ${animalDesc}: row 1 = side facing right, row 2 = front facing down, row 3 = back facing up.`
		}),
		makeSub({
			subId: 'walk',
			label: `Walk (3 dir × ${walkCols}f)`,
			width: cw * walkCols,
			height: ch * 3,
			kind: 'anim_grid',
			cellW: cw,
			cellH: ch,
			cols: walkCols,
			rows: 3,
			cropBox,
			targetRows: [4, 5, 6],
			loopToCounts: walkCounts,
			promptHint: `3 rows x ${walkCols} columns walk cycle sheet for the approved ${animalDesc}: row 1 = side facing right, row 2 = front facing down, row 3 = back facing up. Match each pose strictly.`
		}),
		makeSub({
			subId: 'eat',
			label: 'Eat / Graze (3 dir × 5f looped)',
			width: cw * eatKeyCols,
			height: ch * 3,
			kind: 'anim_grid',
			cellW: cw,
			cellH: ch,
			cols: eatKeyCols,
			rows: 3,
			cropBox,
			targetRows: [7, 8, 9],
			loopToCounts: eatCounts,
			promptHint: `3 rows x ${eatKeyCols} columns seamless grazing/pecking animation for the approved ${animalDesc}: row 1 = side facing right, row 2 = front facing down, row 3 = back facing up.`
		}),
		makeSub({
			subId: 'sit',
			label: 'Sit / Rest (3 dir × 4f)',
			width: cw * 4,
			height: ch * 3,
			kind: 'anim_grid',
			cellW: cw,
			cellH: ch,
			cols: 4,
			rows: 3,
			cropBox,
			targetRows: [10, 11, 12],
			loopToCounts: [4, 4, 4],
			promptHint: `3 rows x 4 columns resting/sitting idle animation for the approved ${animalDesc}: row 1 = side facing right, row 2 = front facing down, row 3 = back facing up.`
		})
	]
}

function buildWorldCatalog(): CatalogItem[] {
	const items: CatalogItem[] = [
		// --- TERRAIN ---
		makeItem({
			id: 'tiles--meadow',
			key: 'tiles/meadow',
			label: 'Meadow Terrain (Autotiles)',
			family: 'terrain_meadow',
			category: 'terrain',
			width: 240,
			height: 192,
			outputs: ['tiles/meadow.png'],
			promptHint:
				'Core terrain tileset (grass, dirt path, tilled soil, pond, and ground decorations).',
			moodboardRoles: ['atmosphere', 'architecture', 'palette'],
			isHero: true,
			heroOrder: 1,
			inVerticalSlice: true,
			subSpecs: MEADOW_SUBS
		}),
		makeItem({
			id: 'tiles--fence',
			key: 'tiles/fence',
			label: 'Pasture Fence',
			family: 'terrain_fence',
			category: 'terrain',
			width: 96,
			height: 64,
			outputs: ['tiles/fence.png'],
			promptHint:
				'A single continuous 4-sided enclosed 4x4-tile (64x64) sturdy wooden pasture fence rectangle surrounding an empty transparent center courtyard: the top & bottom horizontal sides must form solid continuous connected timber rails from left to right, and the left & right vertical sides must form thick 4-5px continuous vertical side-on wooden rails and posts running unbroken from top to bottom (ZERO gaps, ZERO floating isolated corner posts, ZERO hairline broken dashes).',
			moodboardRoles: ['architecture', 'atmosphere'],
			inVerticalSlice: true
		}),
		makeItem({
			id: 'tiles--water-dot',
			key: 'tiles/water-dot',
			label: 'Water Ripples (5f)',
			family: 'vfx_strip',
			category: 'vfx',
			width: 16 * 5,
			height: 16,
			outputs: [
				'tiles/water-dot-1.png',
				'tiles/water-dot-2.png',
				'tiles/water-dot-3.png',
				'tiles/water-dot-4.png',
				'tiles/water-dot-5.png'
			],
			promptHint:
				'A 5-frame horizontal loop of tiny delicate water ripple sparkles inside 16x16 cells.',
			moodboardRoles: ['atmosphere', 'palette'],
			inVerticalSlice: true,
			isOverlay: true,
			alphaMode: 'soft',
			frameW: 16,
			frameH: 16,
			frameCount: 5,
			previewAnimations: [{ label: 'Ripple', row: 0, frames: 5, fps: 3.5 }]
		}),
		// --- CROPS ---
		makeItem({
			id: 'farm--crops',
			key: 'farm/crops',
			label: 'Active Crops (6 × 4 stages)',
			family: 'crops_sheet',
			category: 'crops',
			width: 128,
			height: 160,
			outputs: ['farm/crops.png'],
			promptHint:
				'A 4-column x 6-row grid of 16x16 pixel art farm crops growing in stages from RIGHT (tiny sprout, col 4) to LEFT (fully mature harvestable plant, col 1): row 1 = turnip/pale root, row 2 = pumpkin/gourd, row 3 = tall sunflower/bloom, row 4 = wheat/grain bundle, row 5 = dark beet root, row 6 = carrot/amber root.',
			moodboardRoles: ['atmosphere', 'architecture', 'palette'],
			inVerticalSlice: true
		}),
		// --- FARM BUILDINGS ---
		makeItem({
			id: 'structures--cabin',
			key: 'structures/cabin',
			label: 'Homestead Cabin',
			family: 'static_structure',
			category: 'buildings',
			width: 83,
			height: 103,
			outputs: ['structures/cabin.png'],
			promptHint:
				"Player's cozy homestead cottage in strict 3/4 top-down orthographic view, resting solidly on a flat, continuous, level limestone & timber ground foundation along the entire bottom edge of the footprint (ZERO floating porches, ZERO detached base gaps, compact roof ridge without a tall spire), matching the footprint and door placement of the source cabin.",
			moodboardRoles: ['architecture', 'atmosphere'],
			isHero: true,
			heroOrder: 2,
			inVerticalSlice: true,
			defaultShadow: true
		}),
		makeItem({
			id: 'structures--barn',
			key: 'structures/barn',
			label: 'Farm Barn',
			family: 'static_structure',
			category: 'buildings',
			width: 125,
			height: 113,
			outputs: ['structures/barn.png'],
			promptHint:
				'Wide rustic timber barn/storehouse in strict 3/4 top-down view keeping the source footprint and wide front double-door silhouette.',
			moodboardRoles: ['architecture', 'atmosphere'],
			defaultShadow: true
		}),
		makeItem({
			id: 'structures--coop',
			key: 'structures/coop',
			label: 'Chicken Coop',
			family: 'static_structure',
			category: 'buildings',
			width: 35,
			height: 56,
			outputs: ['structures/coop.png'],
			promptHint:
				'Small tall wooden poultry coop/hutch matching the compact footprint of the source sprite.',
			moodboardRoles: ['architecture', 'atmosphere'],
			defaultShadow: true
		}),
		makeItem({
			id: 'structures--shop',
			key: 'structures/shop',
			label: 'Market Stall (Base)',
			family: 'static_structure',
			category: 'buildings',
			width: 51,
			height: 56,
			outputs: ['structures/shop.png'],
			promptHint:
				'Small open-front wooden market stall with striped cloth awning canopy and front counter ledge. CRITICAL: The rectangular counter window between the awning and front counter MUST be 100% empty transparent chroma-key background (NO back wall, NO dark wooden interior) so a shopkeeper sprite standing behind remains clearly visible.',
			moodboardRoles: ['architecture', 'atmosphere'],
			inVerticalSlice: true,
			defaultShadow: true
		}),
		makeItem({
			id: 'structures--shop-blue',
			key: 'structures/shop-blue',
			label: 'Market Stall (Blue)',
			family: 'recolor_variant',
			category: 'buildings',
			width: 51,
			height: 56,
			outputs: ['structures/shop-blue.png'],
			promptHint:
				'Market stall variant with a cool slate-blue/teal cloth awning matching the base stall structure.',
			moodboardRoles: ['architecture', 'palette'],
			inVerticalSlice: true,
			recolorParent: 'structures--shop',
			recolorRamp: 'water',
			recolorDefaultShift: 140,
			defaultShadow: true
		}),
		makeItem({
			id: 'structures--shop-plum',
			key: 'structures/shop-plum',
			label: 'Market Stall (Plum)',
			family: 'recolor_variant',
			category: 'buildings',
			width: 51,
			height: 56,
			outputs: ['structures/shop-plum.png'],
			promptHint:
				'Market stall variant with a muted plum/berry cloth awning matching the base stall structure.',
			moodboardRoles: ['architecture', 'palette'],
			inVerticalSlice: true,
			recolorParent: 'structures--shop',
			recolorRamp: 'accent',
			recolorDefaultShift: -75,
			defaultShadow: true
		}),
		makeItem({
			id: 'structures--well',
			key: 'structures/well',
			label: 'Farm Well',
			family: 'static_structure',
			category: 'buildings',
			width: 53,
			height: 63,
			outputs: ['structures/well.png'],
			promptHint:
				'Stone water well with wooden roof canopy and crossbar bucket mechanism matching the source footprint.',
			moodboardRoles: ['architecture', 'atmosphere'],
			inVerticalSlice: true,
			defaultShadow: true
		}),
		makeItem({
			id: 'structures--well-village',
			key: 'structures/well-village',
			label: 'Village Plaza Well',
			family: 'static_structure',
			category: 'buildings',
			width: 53,
			height: 63,
			outputs: ['structures/well-village.png'],
			promptHint:
				'Slightly more ornate village plaza stone well with timber canopy matching the source footprint.',
			moodboardRoles: ['architecture', 'atmosphere'],
			defaultShadow: true
		}),
		// --- VILLAGE BUILDINGS ---
		makeItem({
			id: 'village--house-wide-red',
			key: 'village/house-wide-red',
			label: 'Wide House (Warm Roof)',
			family: 'static_structure',
			category: 'buildings',
			width: 127,
			height: 104,
			outputs: ['village/house-wide-red.png'],
			promptHint:
				'Wide asymmetric village house with gabled main wing, stone chimney on the upper-left side of the roof, lower side extension, and ONE cohesive integrated wooden front entrance door resting neatly on the bottom ground foundation. Strict 3/4 top-down view within the exact source footprint.',
			moodboardRoles: ['architecture', 'atmosphere'],
			inVerticalSlice: true,
			defaultShadow: true
		}),
		makeItem({
			id: 'village--house-gable-blue',
			key: 'village/house-gable-blue',
			label: 'Gable House (Base)',
			family: 'static_structure',
			category: 'buildings',
			width: 86,
			height: 101,
			outputs: ['village/house-gable-blue.png'],
			promptHint:
				'Tall gabled timber-and-stone village house with cool slate roof shingles, stone chimney on the upper-left side of the roof, and ONE cohesive centered wooden front entrance door resting neatly on the bottom ground foundation, matching the source footprint.',
			moodboardRoles: ['architecture', 'atmosphere'],
			defaultShadow: true
		}),
		makeItem({
			id: 'village--house-gable-plum',
			key: 'village/house-gable-plum',
			label: 'Gable House (Plum)',
			family: 'recolor_variant',
			category: 'buildings',
			width: 86,
			height: 101,
			outputs: ['village/house-gable-plum.png'],
			promptHint: 'Gabled village house variant with muted plum/weathered roof tiles.',
			moodboardRoles: ['architecture', 'palette'],
			recolorParent: 'village--house-gable-blue',
			recolorRamp: 'accent',
			recolorDefaultShift: 65,
			defaultShadow: true
		}),
		makeItem({
			id: 'village--house-hip-blue',
			key: 'village/house-hip-blue',
			label: 'Hip-Roof House',
			family: 'static_structure',
			category: 'buildings',
			width: 80,
			height: 90,
			outputs: ['village/house-hip-blue.png'],
			promptHint:
				'Compact hip-roofed village cottage with stone foundations, stone chimney on the upper-left side of the roof, and ONE cohesive centered wooden front entrance door resting neatly on the bottom ground foundation, matching the source footprint.',
			moodboardRoles: ['architecture', 'atmosphere'],
			defaultShadow: true
		}),
		makeItem({
			id: 'village--door',
			key: 'village/door',
			label: 'Door Overlay (Auto-Clear)',
			family: 'static_prop',
			category: 'buildings',
			width: 29,
			height: 19,
			outputs: ['village/door.png'],
			promptHint:
				'Standalone flat flush-bottom arched wooden entrance door panel ONLY filling the exact 29x19 wall cutout — NO porch, NO stone steps, NO surrounding flowers or grass.',
			moodboardRoles: ['architecture'],
			isOverlay: true,
			defaultShadow: false
		}),
		makeItem({
			id: 'village--mill-tower',
			key: 'village/mill-tower',
			label: 'Windmill Tower',
			family: 'static_structure',
			category: 'buildings',
			width: 82,
			height: 151,
			outputs: ['village/mill-tower.png'],
			promptHint:
				'Tall weathered stone-and-timber windmill tower without sails (sails are layered separately).',
			moodboardRoles: ['architecture', 'atmosphere'],
			defaultShadow: true
		}),
		makeItem({
			id: 'village--mill-sails',
			key: 'village/mill-sails',
			label: 'Windmill Sails (4-Blade)',
			family: 'static_prop',
			category: 'buildings',
			width: 102,
			height: 102,
			outputs: ['village/mill-sails.png'],
			promptHint:
				'ONE single upright vertical wooden windmill blade arm ONLY (sturdy vertical wooden spar near the left edge with a rectangular lattice/cloth sail panel extending cleanly to its right side, plus a short bare wooden shaft stub at the bottom for the center hub). Pure flat background — STRICTLY NO windmill tower, NO house, NO roof, NO ground, NO crossed/second blade.',
			moodboardRoles: ['architecture'],
			isOverlay: true,
			singleBladeCross: true,
			defaultShadow: false
		}),
		// --- VILLAGE PROPS ---
		makeItem({
			id: 'village--cart-red',
			key: 'village/cart-red',
			label: 'Cargo Cart',
			family: 'static_prop',
			category: 'props',
			width: 98,
			height: 87,
			outputs: ['village/cart-red.png'],
			promptHint:
				'Wooden village cargo wagon/cart with spoked wheels and canvas detail matching the source footprint.',
			moodboardRoles: ['architecture', 'atmosphere'],
			defaultShadow: true
		}),
		makeItem({
			id: 'village--lamp-both',
			key: 'village/lamp-both',
			label: 'Double Street Lamp',
			family: 'static_prop',
			category: 'props',
			width: 29,
			height: 39,
			outputs: ['village/lamp-both.png'],
			promptHint: 'Twin-arm hanging iron/wood street lantern post with warm lit glass panes.',
			moodboardRoles: ['architecture', 'atmosphere'],
			defaultShadow: true
		}),
		makeItem({
			id: 'village--bench-front',
			key: 'village/bench-front',
			label: 'Wooden Bench',
			family: 'static_prop',
			category: 'props',
			width: 38,
			height: 24,
			outputs: ['village/bench-front.png'],
			promptHint: 'Simple front-facing weathered wooden village bench.',
			moodboardRoles: ['architecture'],
			defaultShadow: true
		}),
		makeItem({
			id: 'village--crate-produce',
			key: 'village/crate-produce',
			label: 'Produce Crate',
			family: 'static_prop',
			category: 'props',
			width: 22,
			height: 28,
			outputs: ['village/crate-produce.png'],
			promptHint: 'Small wooden market crate filled with harvested goods matching the theme.',
			moodboardRoles: ['architecture', 'atmosphere'],
			defaultShadow: true
		}),
		makeItem({
			id: 'village--crate-wood',
			key: 'village/crate-wood',
			label: 'Wood Crate',
			family: 'static_prop',
			category: 'props',
			width: 19,
			height: 21,
			outputs: ['village/crate-wood.png'],
			promptHint: 'Compact braced wooden storage crate.',
			moodboardRoles: ['architecture'],
			defaultShadow: true
		}),
		makeItem({
			id: 'village--signpost',
			key: 'village/signpost',
			label: 'Signpost',
			family: 'static_prop',
			category: 'props',
			width: 25,
			height: 28,
			outputs: ['village/signpost.png'],
			promptHint: 'Small weathered wooden signpost with unreadable pixel lines (no actual text).',
			moodboardRoles: ['architecture'],
			defaultShadow: true
		}),
		makeItem({
			id: 'village--barrel',
			key: 'village/barrel',
			label: 'Barrel',
			family: 'static_prop',
			category: 'props',
			width: 20,
			height: 22,
			outputs: ['village/barrel.png'],
			promptHint: 'Stout iron-banded wooden barrel.',
			moodboardRoles: ['architecture'],
			defaultShadow: true
		}),
		makeItem({
			id: 'village--smoke',
			key: 'village/smoke',
			label: 'Chimney Smoke (8f)',
			family: 'vfx_strip',
			category: 'vfx',
			width: 33 * 8,
			height: 45,
			outputs: Array.from({ length: 8 }, (_, i) => `village/smoke-${i + 1}.png`),
			promptHint:
				'8-frame horizontal animation strip of ISOLATED soft curling pale smoke wisps ONLY floating in pure empty background air — STRICTLY NO chimney, NO brick stack, NO pipe, NO roof tiles, NO pot, NO wood, NO solid base underneath (this translucent VFX layers directly above a separate house roof chimney). Frame 1 starts as a tiny pale puff near bottom-center, frames 2-5 billow smoothly upward from that exact same bottom-center anchor, and frames 6-8 break into smaller dissipating wisps drifting higher.',
			moodboardRoles: ['atmosphere', 'palette'],
			isOverlay: true,
			alphaMode: 'soft',
			frameW: 33,
			frameH: 45,
			frameCount: 8,
			previewAnimations: [{ label: 'Chimney Smoke', row: 0, frames: 8, fps: 6 }]
		}),
		// --- NATURE PROPS & VFX ---
		makeItem({
			id: 'props--campfire',
			key: 'props/campfire',
			label: 'Campfire Base',
			family: 'static_prop',
			category: 'props',
			width: 22,
			height: 19,
			outputs: ['props/campfire.png'],
			promptHint:
				'Small stone-ringed campfire base with crossed charred wooden logs (flames are animated separately on top).',
			moodboardRoles: ['atmosphere', 'architecture'],
			inVerticalSlice: true,
			defaultShadow: false
		}),
		makeItem({
			id: 'props--fire',
			key: 'props/fire',
			label: 'Campfire Flames (5f)',
			family: 'vfx_strip',
			category: 'vfx',
			width: 19 * 5,
			height: 31,
			outputs: Array.from({ length: 5 }, (_, i) => `props/fire-${i + 1}.png`),
			promptHint:
				'5-frame horizontal seamless loop of ISOLATED flickering bright warm fire flames ONLY hovering over pure empty chroma background — STRICTLY NO stone ring, NO rocks, NO wooden logs, NO sticks, NO ash pile, NO ground shadow, NO campfire pit underneath (this flame overlay layers transparently on top of a separate campfire stone base). Anchor the rounded yellow-white base of the flame at the EXACT same bottom-center position inside every single slot so only the upper orange tongues dance without sliding.',
			moodboardRoles: ['atmosphere', 'palette'],
			inVerticalSlice: true,
			isOverlay: true,
			alphaMode: 'soft',
			frameW: 19,
			frameH: 31,
			frameCount: 5,
			previewAnimations: [{ label: 'Burn', row: 0, frames: 5, fps: 8 }]
		}),
		makeItem({
			id: 'props--smoke',
			key: 'props/smoke',
			label: 'Campfire Smoke (8f)',
			family: 'vfx_strip',
			category: 'vfx',
			width: 40 * 8,
			height: 39,
			outputs: Array.from({ length: 8 }, (_, i) => `props/smoke-${i + 1}.png`),
			promptHint:
				'8-frame horizontal animation strip of ISOLATED light drifting pale smoke wisps ONLY floating in open air — STRICTLY NO flames, NO glowing sparks at the base, NO stones, NO logs, NO chimney, NO container underneath. Keep all 8 frames progressing smoothly upward from the exact same horizontal center anchor as wisps curl and fade.',
			moodboardRoles: ['atmosphere', 'palette'],
			isOverlay: true,
			alphaMode: 'soft',
			frameW: 40,
			frameH: 39,
			frameCount: 8,
			previewAnimations: [{ label: 'Camp Smoke', row: 0, frames: 8, fps: 6 }]
		}),
		makeItem({
			id: 'props--hay-wide',
			key: 'props/hay-wide',
			label: 'Wide Hay Bale',
			family: 'static_prop',
			category: 'props',
			width: 29,
			height: 22,
			outputs: ['props/hay-wide.png'],
			promptHint: 'Wide tied straw/hay bale in 3/4 top-down pixel art.',
			moodboardRoles: ['atmosphere', 'architecture'],
			inVerticalSlice: true,
			defaultShadow: true
		}),
		makeItem({
			id: 'props--hay-square',
			key: 'props/hay-square',
			label: 'Square Hay Bale',
			family: 'static_prop',
			category: 'props',
			width: 22,
			height: 22,
			outputs: ['props/hay-square.png'],
			promptHint: 'Compact square tied straw/hay bale.',
			moodboardRoles: ['atmosphere', 'architecture'],
			inVerticalSlice: true,
			defaultShadow: true
		}),
		makeItem({
			id: 'props--trough',
			key: 'props/trough',
			label: 'Water Trough',
			family: 'static_prop',
			category: 'props',
			width: 37,
			height: 18,
			outputs: ['props/trough.png'],
			promptHint:
				'Long wooden pasture water trough filled with still water matching the water ramp.',
			moodboardRoles: ['architecture', 'atmosphere'],
			defaultShadow: true
		}),
		makeItem({
			id: 'props--tree-oak',
			key: 'props/tree-oak',
			label: 'Oak Tree (Foliage Anchor)',
			family: 'static_prop',
			category: 'props',
			width: 55,
			height: 54,
			outputs: ['props/tree-oak.png'],
			promptHint:
				'Lush sturdy broadleaf tree (hero foliage anchor) with readable layered leaf clusters and short gnarled trunk base, matching the exact source canopy silhouette footprint.',
			moodboardRoles: ['atmosphere', 'architecture'],
			isHero: true,
			heroOrder: 3,
			inVerticalSlice: true,
			defaultShadow: true
		}),
		makeItem({
			id: 'props--tree-birch',
			key: 'props/tree-birch',
			label: 'Slender Birch Tree',
			family: 'static_prop',
			category: 'props',
			width: 32,
			height: 60,
			outputs: ['props/tree-birch.png'],
			promptHint:
				'Slender tall pale-bark woodland tree matching the narrow tall footprint of the source sprite.',
			moodboardRoles: ['atmosphere', 'architecture'],
			inVerticalSlice: true,
			defaultShadow: true
		}),
		makeItem({
			id: 'props--tree-pine',
			key: 'props/tree-pine',
			label: 'Pine / Conifer Tree',
			family: 'static_prop',
			category: 'props',
			width: 38,
			height: 55,
			outputs: ['props/tree-pine.png'],
			promptHint: "Tiered evergreen pine/conifer tree echoing the hero oak's shading style.",
			moodboardRoles: ['atmosphere', 'architecture'],
			inVerticalSlice: true,
			defaultShadow: true
		}),
		makeItem({
			id: 'props--bush',
			key: 'props/bush',
			label: 'Bush',
			family: 'static_prop',
			category: 'props',
			width: 20,
			height: 22,
			outputs: ['props/bush.png'],
			promptHint:
				'Compact leafy shrub matching the hero oak foliage ramp, with tiny optional thematic buds/berries.',
			moodboardRoles: ['atmosphere'],
			inVerticalSlice: true,
			defaultShadow: true
		}),
		makeItem({
			id: 'props--stump',
			key: 'props/stump',
			label: 'Tree Stump',
			family: 'static_prop',
			category: 'props',
			width: 23,
			height: 20,
			outputs: ['props/stump.png'],
			promptHint: 'Cut weathered tree stump with subtle mossy roots matching the tree bark ramp.',
			moodboardRoles: ['atmosphere'],
			inVerticalSlice: true,
			defaultShadow: true
		}),
		makeItem({
			id: 'props--rock-1',
			key: 'props/rock-1',
			label: 'Rock 1',
			family: 'static_prop',
			category: 'props',
			width: 25,
			height: 18,
			outputs: ['props/rock-1.png'],
			promptHint: 'Low weathered boulder using the stone ramp with a touch of matching moss.',
			moodboardRoles: ['atmosphere', 'architecture'],
			inVerticalSlice: true,
			defaultShadow: true
		}),
		makeItem({
			id: 'props--rock-2',
			key: 'props/rock-2',
			label: 'Rock 2',
			family: 'static_prop',
			category: 'props',
			width: 26,
			height: 19,
			outputs: ['props/rock-2.png'],
			promptHint: 'Angular medium field stone using the stone ramp.',
			moodboardRoles: ['atmosphere', 'architecture'],
			inVerticalSlice: true,
			defaultShadow: true
		}),
		makeItem({
			id: 'props--rock-3',
			key: 'props/rock-3',
			label: 'Rock 3',
			family: 'static_prop',
			category: 'props',
			width: 21,
			height: 22,
			outputs: ['props/rock-3.png'],
			promptHint: 'Rounded upright stone boulder with subtle moss.',
			moodboardRoles: ['atmosphere', 'architecture'],
			inVerticalSlice: true,
			defaultShadow: true
		}),
		makeItem({
			id: 'props--ore-gold',
			key: 'props/ore-gold',
			label: 'Ore / Crystal Vein',
			family: 'static_prop',
			category: 'props',
			width: 21,
			height: 20,
			outputs: ['props/ore-gold.png'],
			promptHint:
				'Small rock node embedded with gleaming precious ore or crystal flecks fitting the world lore.',
			moodboardRoles: ['atmosphere', 'palette'],
			defaultShadow: false
		}),
		// --- PLAYER TURNAROUND (HERO #4) ---
		makeItem({
			id: 'player--turnaround',
			key: 'player/turnaround',
			label: 'Player Turnaround (3 Views)',
			family: 'char_turnaround',
			category: 'player',
			width: 29 * 3,
			height: 38,
			outputs: [],
			promptHint:
				'Hero player character 3-view turnaround (left = front facing down, center = side profile facing right, right = back facing up). Strictly preserve compact 16px chibi RPG proportions (~18x25 px body resting on the bottom foot line, with clear empty margin above the head/hood), styled to fit the world bible.',
			moodboardRoles: ['character', 'atmosphere'],
			isHero: true,
			heroOrder: 4,
			inVerticalSlice: true,
			isVirtual: true,
			frameW: 29,
			frameH: 38,
			frameCount: 3,
			cropBox: CHAR_TIGHT_CROP,
			anchorX: 14,
			anchorY: 35
		})
	]

	// --- 21 PLAYER ANIMATION STRIPS ---
	const playerActions: ReadonlyArray<{
		slug: string
		label: string
		sheetCols: number
		fps: number
		activeDown: readonly number[]
		crop: readonly [number, number, number, number]
		desc: string
	}> = [
		{
			slug: 'idle',
			label: 'Idle',
			sheetCols: 4,
			fps: 4,
			activeDown: [0, 1, 2, 3],
			crop: CHAR_TIGHT_CROP,
			desc: 'subtle idle breathing'
		},
		{
			slug: 'walk',
			label: 'Walk',
			sheetCols: 4,
			fps: 7,
			activeDown: [0, 1, 2, 3],
			crop: CHAR_TIGHT_CROP,
			desc: 'walk cycle'
		},
		{
			slug: 'run',
			label: 'Run',
			sheetCols: 6,
			fps: 10,
			activeDown: [0, 1, 2, 3, 4, 5],
			crop: CHAR_TIGHT_CROP,
			desc: 'brisk run cycle'
		},
		{
			slug: 'hoe',
			label: 'Hoe',
			sheetCols: 7,
			fps: 10,
			activeDown: [0, 2, 3, 4, 5, 6],
			crop: CHAR_ACTION_CROP,
			desc: 'tilling ground with a hoe'
		},
		{
			slug: 'axe',
			label: 'Axe',
			sheetCols: 6,
			fps: 10,
			activeDown: [0, 1, 2, 3, 4, 5],
			crop: CHAR_ACTION_CROP,
			desc: 'chopping with a wood axe'
		},
		{
			slug: 'pickaxe',
			label: 'Pickaxe',
			sheetCols: 6,
			fps: 10,
			activeDown: [0, 1, 2, 3, 4, 5],
			crop: CHAR_ACTION_CROP,
			desc: 'mining with a pickaxe'
		},
		{
			slug: 'pickup',
			label: 'Pickup',
			sheetCols: 3,
			fps: 7,
			activeDown: [0, 1, 2],
			crop: CHAR_TIGHT_CROP,
			desc: 'bending to pick up an item'
		}
	]

	const dirLabels: ReadonlyArray<readonly [string, string, string]> = [
		['down', 'Front', 'facing down'],
		['side', 'Side', 'side profile facing right'],
		['up', 'Back', 'facing up (back view)']
	]

	for (const act of playerActions) {
		for (const [dirSlug, dirLabel, dirEn] of dirLabels) {
			const cols =
				act.slug === 'hoe' && dirSlug === 'down'
					? act.sheetCols
					: act.slug === 'hoe'
						? 6
						: act.sheetCols
			const active =
				act.slug === 'hoe' && dirSlug === 'down'
					? act.activeDown
					: Array.from({ length: cols }, (_, i) => i)
			const inVs = act.slug === 'idle' || act.slug === 'walk'
			items.push(
				makeItem({
					id: `player--${act.slug}-${dirSlug}`,
					key: `player/${act.slug}-${dirSlug}`,
					label: `Player ${act.label} (${dirLabel})`,
					family: 'player_strip',
					category: 'player',
					width: cols * CHAR_FRAME_W,
					height: CHAR_FRAME_H,
					outputs: [`player/${act.slug}-${dirSlug}.png`],
					promptHint: `${active.length}-frame horizontal strip of the APPROVED hero player character performing a ${act.desc}, ${dirEn}. Match the exact costume, colors, head size, silhouette, and per-frame limb poses of the guide.`,
					moodboardRoles: ['character'],
					inVerticalSlice: inVs,
					frameW: CHAR_FRAME_W,
					frameH: CHAR_FRAME_H,
					frameCount: cols,
					activeFrames: active,
					cropBox: act.crop,
					anchorX: CHAR_ANCHOR_X,
					anchorY: CHAR_ANCHOR_Y,
					previewAnimations: [
						{ label: `${act.label} ${dirLabel}`, row: 0, frames: [...active], fps: act.fps }
					]
				})
			)
		}
	}

	// --- 8 VILLAGE NPCS ---
	const npcArchetypes: ReadonlyArray<readonly [number, string, string]> = [
		[
			1,
			'NPC 1 (Alden)',
			'steady village craftsman wearing a muted slate-indigo jacket, cream shirt collar, and dark boots (keep clear dark symmetric 2px pixel eyes on the front view)'
		],
		[2, 'NPC 2 (Mara, Merchant)', 'warm hooded market keeper with apron/shawl and satchel accents'],
		[
			3,
			'NPC 3 (Bram)',
			'sturdy woodcutter/miller villager wearing an olive-ochre vest over a cream tunic and brown trousers (keep clear dark symmetric 2px pixel eyes on the front view)'
		],
		[4, 'NPC 4 (Soren)', 'quiet watchman/scout villager in muted cloak and dark trousers'],
		[5, 'NPC 5 (Nora)', 'herbalist villager with earthy scarf and woven tunic'],
		[6, 'NPC 6 (Talia)', 'village weaver wearing a muted patterned tunic'],
		[7, 'NPC 7 (Rowan)', 'elder villager with pale hair and humble draped shawl'],
		[8, 'NPC 8 (Pip)', 'young nimble apprentice villager with short capelet']
	]
	const npcAnims: PreviewAnimDef[] = [
		{ label: 'Idle Front', row: 1, frames: 4, fps: 4 },
		{ label: 'Walk Front', row: 2, frames: 4, fps: 6.5 },
		{ label: 'Idle Back', row: 3, frames: 4, fps: 4 },
		{ label: 'Walk Back', row: 4, frames: 4, fps: 6.5 },
		{ label: 'Idle Side', row: 5, frames: 4, fps: 4 },
		{ label: 'Walk Side', row: 6, frames: 4, fps: 6.5 }
	]
	for (const [idx, npcLabel, npcDesc] of npcArchetypes) {
		items.push(
			makeItem({
				id: `npcs--npc-${idx}`,
				key: `npcs/npc-${idx}`,
				label: npcLabel,
				family: 'npc_sheet',
				category: 'npcs',
				width: 4 * CHAR_FRAME_W,
				height: 7 * CHAR_FRAME_H,
				outputs: [`npcs/npc-${idx}.png`],
				promptHint: `Compact 16px top-down villager NPC: ${npcDesc}. Distinct hair and garment hue from the player while sharing the world palette.`,
				moodboardRoles: ['character'],
				inVerticalSlice: idx === 2,
				frameW: CHAR_FRAME_W,
				frameH: CHAR_FRAME_H,
				frameCount: 4,
				cropBox: CHAR_TIGHT_CROP,
				anchorX: CHAR_ANCHOR_X,
				anchorY: CHAR_ANCHOR_Y,
				subSpecs: makeNpcSubs(),
				previewAnimations: npcAnims
			})
		)
	}

	// --- 4 FARM ANIMALS ---
	items.push(
		makeItem({
			id: 'animals--chicken',
			key: 'animals/chicken',
			label: 'Chicken',
			family: 'animal_sheet',
			category: 'animals',
			width: 297,
			height: 338,
			outputs: ['animals/chicken.png'],
			promptHint: 'plump rustic village hen/fowl keeping the exact tiny silhouette',
			moodboardRoles: ['creature', 'atmosphere'],
			inVerticalSlice: true,
			frameW: 33,
			frameH: 26,
			anchorX: 16,
			anchorY: 21,
			cropBox: [4, 0, 29, 24],
			subSpecs: makeAnimalSubs('plump rustic village hen', [4, 0, 29, 24], [5, 6, 6], [9, 9, 9]),
			previewAnimations: [
				{ label: 'Idle Side', row: 1, frames: 4, fps: 4 },
				{ label: 'Idle Front', row: 2, frames: 4, fps: 4 },
				{ label: 'Walk Side', row: 4, frames: 5, fps: 7.5 },
				{ label: 'Walk Front', row: 5, frames: 6, fps: 7.5 },
				{ label: 'Eat Side', row: 7, frames: 9, fps: 5.5 },
				{ label: 'Sit Side', row: 10, frames: 4, fps: 3 }
			]
		}),
		makeItem({
			id: 'animals--cow',
			key: 'animals/cow',
			label: 'Cow (Base)',
			family: 'animal_sheet',
			category: 'animals',
			width: 462,
			height: 432,
			outputs: ['animals/cow.png'],
			promptHint: 'sturdy rustic spotted pasture cow keeping the exact compact 33x27 silhouette',
			moodboardRoles: ['creature', 'atmosphere'],
			frameW: 33,
			frameH: 27,
			anchorX: 16,
			anchorY: 24,
			cropBox: [0, 0, 33, 27],
			subSpecs: makeAnimalSubs(
				'sturdy rustic pasture cow',
				[0, 0, 33, 27],
				[6, 6, 6],
				[14, 14, 14]
			),
			previewAnimations: [
				{ label: 'Idle Side', row: 1, frames: 4, fps: 4 },
				{ label: 'Walk Side', row: 4, frames: 6, fps: 7.5 },
				{ label: 'Eat Side', row: 7, frames: 14, fps: 5.5 },
				{ label: 'Sit Side', row: 10, frames: 4, fps: 3 }
			]
		}),
		makeItem({
			id: 'animals--cow-alt',
			key: 'animals/cow-alt',
			label: 'Cow (Chestnut)',
			family: 'recolor_variant',
			category: 'animals',
			width: 462,
			height: 432,
			outputs: ['animals/cow-alt.png'],
			promptHint: 'Chestnut/warm-brown coat recolor variant of the base cow.',
			moodboardRoles: ['creature', 'palette'],
			recolorParent: 'animals--cow',
			recolorRamp: 'wood',
			recolorDefaultShift: 28,
			frameW: 33,
			frameH: 27,
			anchorX: 16,
			anchorY: 24,
			previewAnimations: [
				{ label: 'Idle Side', row: 1, frames: 4, fps: 4 },
				{ label: 'Walk Side', row: 4, frames: 6, fps: 7.5 }
			]
		}),
		makeItem({
			id: 'animals--sheep',
			key: 'animals/sheep',
			label: 'Sheep',
			family: 'animal_sheet',
			category: 'animals',
			width: 495,
			height: 416,
			outputs: ['animals/sheep.png'],
			promptHint: 'woolly rustic pasture sheep keeping the exact compact 33x26 silhouette',
			moodboardRoles: ['creature', 'atmosphere'],
			frameW: 33,
			frameH: 26,
			anchorX: 16,
			anchorY: 22,
			cropBox: [0, 0, 33, 26],
			subSpecs: makeAnimalSubs(
				'woolly rustic pasture sheep',
				[0, 0, 33, 26],
				[6, 6, 6],
				[14, 14, 15]
			),
			previewAnimations: [
				{ label: 'Idle Side', row: 1, frames: 4, fps: 4 },
				{ label: 'Walk Side', row: 4, frames: 6, fps: 7.5 },
				{ label: 'Eat Side', row: 7, frames: 14, fps: 5.5 },
				{ label: 'Sit Side', row: 10, frames: 4, fps: 3 }
			]
		})
	)

	return items
}

export const WORLD_CATALOG: readonly CatalogItem[] = buildWorldCatalog()

export const WORLD_CATALOG_BY_ID: Readonly<Record<string, CatalogItem>> = Object.fromEntries(
	WORLD_CATALOG.map((item) => [item.id, item])
)

export const WORLD_HERO_ITEMS: readonly CatalogItem[] = WORLD_CATALOG.filter((i) => i.isHero).sort(
	(a, b) => (a.heroOrder ?? 99) - (b.heroOrder ?? 99)
)

export const WORLD_OUTPUT_TO_ITEM: Readonly<Record<string, CatalogItem>> = Object.fromEntries(
	WORLD_CATALOG.flatMap((item) => item.outputs.map((out) => [out, item] as const))
)

export const WORLD_RECOLOR_CHILDREN: Readonly<Record<string, CatalogItem[]>> = (() => {
	const map: Record<string, CatalogItem[]> = {}
	for (const item of WORLD_CATALOG) {
		if (item.recolorParent) {
			;(map[item.recolorParent] ??= []).push(item)
		}
	}
	return map
})()

export const WORLD_PROP_ATLAS_PRESETS: Readonly<
	Record<'nature_small' | 'village_small', readonly string[]>
> = {
	nature_small: [
		'props--bush',
		'props--stump',
		'props--rock-1',
		'props--rock-2',
		'props--rock-3',
		'props--ore-gold'
	],
	village_small: [
		'props--campfire',
		'props--hay-square',
		'props--hay-wide',
		'village--barrel',
		'village--crate-wood',
		'village--crate-produce',
		'village--signpost',
		'village--bench-front'
	]
}

export const TOTAL_WORLD_PNG_COUNT = WORLD_CATALOG.reduce((sum, it) => sum + it.outputs.length, 0)

export function estimateWorldApiCalls(
	items: readonly CatalogItem[],
	states: Readonly<Record<string, WorldAssetSlotState>>,
	defaultGuideMode: GuideMode = 'blueprint'
): number {
	return items.reduce((sum, item) => {
		const st = states[item.id]
		if (item.family === 'recolor_variant' && !st?.isRecolorOverridden) return sum
		if (defaultProceduralIdle(item, null) && !st?.isIdleOverridden) return sum
		const effMode =
			st?.guideMode ??
			(defaultGuideMode === 'blueprint' ? recommendedGuideMode(item) : defaultGuideMode)
		if (item.id === 'village--door' && effMode === 'blueprint') return sum
		if (item.subSpecs.length > 0) {
			return (
				sum +
				item.subSpecs.filter((sub) => {
					const subSt = st?.subStates[sub.subId]
					if (subSt?.hasProcessed) return false
					if (defaultProceduralIdle(item, sub.subId) && !subSt?.isIdleOverridden) return false
					return true
				}).length
			)
		}
		return sum + (st?.hasProcessed ? 0 : 1)
	}, 0)
}
