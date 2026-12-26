// Sprite Forge — Pack Model, Starter Templates & Game-Ready ZIP Exporter
// ----------------------------------------------------------------------
// Pure client-side data model and pack serializer powering Generate -> Sprite Forge.
// Zero React or Node dependencies so it runs identically in Browser, Tauri, and unit tests.

import { zipSync } from 'fflate'
import { DOMAIN_PROFILES, PIXEL_PRESET_FORMATS, type PixelPresetFormat } from './domainProfiles'
import { makeId } from './id'
import type { CombinedTilesetAtlasEntry, GrassThemeMeta } from './spriteAutotile'
import type {
	AspectRatio,
	DomainProfileId,
	Layer,
	PixelPostProcessParams,
	StyleBible
} from './types'

export type SpriteForgeTab = 'bible' | 'pack' | 'inspect' | 'world'

export type SpriteCardCategory =
	'character' | 'tile' | 'prop' | 'building' | 'creature' | 'icon' | 'vfx'

export type SpriteCardKind =
	'standard' | 'autotile-terrain' | 'turnaround' | 'anim-strip' | 'grass-patch-64' | 'decos-grid'

export type SpriteTerrainRole = 'grass' | 'path' | 'soil' | 'pond'

export type SpriteCardStatus = 'pending' | 'generating' | 'ready' | 'error'

export interface SpriteForgeCard {
	id: string
	name: string
	category: SpriteCardCategory
	kind?: SpriteCardKind
	terrainRole?: SpriteTerrainRole
	prompt: string
	presetId: string
	aspectRatio: AspectRatio
	params: PixelPostProcessParams
	pinnedAnchor: boolean
	scaleAnchorCardId?: string | 'auto' | 'none'
	sourceParentCardId?: string
	status: SpriteCardStatus
	error?: string
	rawSrcDataUrl?: string
	prevRawSrcDataUrl?: string
	processedDataUrl?: string
	autotileInnerDataUrl?: string
	autotileStripDataUrl?: string
	recolorHueShift?: number
	recolorRampName?: string
	chromaKeyHex?: string
	frameW?: number
	frameH?: number
	anchorX?: number
	anchorY?: number
	updatedAt?: number
}

export interface WorldPreviewPropPlacement {
	id: string
	cardId: string
	tx: number
	ty: number
}

export interface WorldPreviewMapState {
	cols: number
	rows: number
	tiles: SpriteTerrainRole[]
	props: WorldPreviewPropPlacement[]
}

export interface SpritePackTemplateCardSeed {
	name: string
	category: SpriteCardCategory
	presetId: string
	prompt: string
	pinnedAnchor?: boolean
}

export interface SpritePackTemplate {
	id: 'cozy-rpg' | 'iso-tactics' | 'blank'
	label: string
	profileId: Extract<DomainProfileId, 'pixel-16-cozy' | 'pixel-32-iso'>
	cards: SpritePackTemplateCardSeed[]
}

export const SPRITE_CATEGORY_OPTIONS: ReadonlyArray<{
	id: SpriteCardCategory
	label: string
}> = [
	{ id: 'character', label: 'Character' },
	{ id: 'tile', label: 'Tile' },
	{ id: 'prop', label: 'Prop' },
	{ id: 'building', label: 'Building' },
	{ id: 'creature', label: 'Creature' },
	{ id: 'icon', label: 'Icon' },
	{ id: 'vfx', label: 'VFX' }
]

export const SPRITE_PACK_TEMPLATES: ReadonlyArray<SpritePackTemplate> = [
	{
		id: 'cozy-rpg',
		label: '16px Cozy RPG Starter',
		profileId: 'pixel-16-cozy',
		cards: [
			{
				name: 'Hero Adventurer',
				category: 'character',
				presetId: 'char-24x32',
				prompt:
					'front-facing chibi RPG village hero adventurer, warm copper cloak, tunic, boots, crisp 2px dark eyes, grounded feet',
				pinnedAnchor: true
			},
			{
				name: 'Meadow Grass Tile',
				category: 'tile',
				presetId: 'tile-16',
				prompt:
					'seamless hand-pixeled sunlit RPG meadow grass floor: ~85% quiet even warm base meadow green, accented only by 2–3 sparse tiny 2–3px grass blade tufts (tiny V/W blades in one lighter green + subtle darker root pixel); no diagonal stripes, no large bright patches or blobs, no flowers, no dirt',
				pinnedAnchor: true
			},
			{
				name: 'Oak Tree',
				category: 'prop',
				presetId: 'prop-48',
				prompt:
					'front-facing cozy storybook round-canopy oak tree with clustered sunlit leaf puffs and warm shaded bark trunk',
				pinnedAnchor: true
			},
			{
				name: 'Wood Cottage',
				category: 'building',
				presetId: 'prop-48',
				prompt:
					'strictly front-facing horizontal timber-framed village cottage with horizontal terracotta shingle roof eaves, centered wooden door, warm glowing window, stone chimney',
				pinnedAnchor: true
			},
			{
				name: 'Cobble Path Tile',
				category: 'tile',
				presetId: 'tile-16',
				prompt:
					'calm walkable village cobblestone path tile with 4–6 chunky rounded warm gray-tan stones and soft earth mortar joints, muted cohesive stone/dirt tones only',
				pinnedAnchor: false
			},
			{
				name: 'Treasure Chest',
				category: 'prop',
				presetId: 'prop-16',
				prompt:
					'strictly front-facing compact oak treasure chest with horizontal lid seam, dark iron bands, and bright burnished brass front clasp filling 80% of the 16x16 frame',
				pinnedAnchor: false
			}
		]
	},
	{
		id: 'iso-tactics',
		label: '32px Isometric Tactics',
		profileId: 'pixel-32-iso',
		cards: [
			{
				name: 'Vanguard Knight',
				category: 'character',
				presetId: 'sprite-32',
				prompt:
					'isometric tactics knight unit in steel armor with burnished copper cape and kite shield, 2:1 dimetric view',
				pinnedAnchor: true
			},
			{
				name: 'Stone Floor Tile',
				category: 'tile',
				presetId: 'sprite-32',
				prompt:
					'isometric 2:1 diamond carved stone tactical floor tile with crisp beveled edges and warm top-left lighting',
				pinnedAnchor: true
			},
			{
				name: 'Watchtower',
				category: 'building',
				presetId: 'prop-48',
				prompt: 'isometric stone fortress watchtower with wooden parapet and copper banner',
				pinnedAnchor: true
			},
			{
				name: 'Supply Crate',
				category: 'prop',
				presetId: 'sprite-32',
				prompt: 'isometric reinforced wooden supply crate with iron straps'
			},
			{
				name: 'Campfire Strip',
				category: 'vfx',
				presetId: 'strip-4x1',
				prompt: '4-frame looping crackling stone-ring campfire flame animation strip'
			}
		]
	},
	{
		id: 'blank',
		label: 'Blank Custom Pack',
		profileId: 'pixel-16-cozy',
		cards: [
			{
				name: 'Main Sprite',
				category: 'character',
				presetId: 'char-24x32',
				prompt: 'cozy RPG character sprite facing forward, clear readable silhouette',
				pinnedAnchor: true
			}
		]
	}
]

export function getPresetById(presetId: string): PixelPresetFormat {
	return PIXEL_PRESET_FORMATS.find((p) => p.id === presetId) ?? PIXEL_PRESET_FORMATS[2]!
}

export function createSpriteCardFromPreset(
	presetId: string,
	profileId: DomainProfileId,
	overrides: Partial<
		Pick<
			SpriteForgeCard,
			| 'name'
			| 'category'
			| 'kind'
			| 'terrainRole'
			| 'prompt'
			| 'pinnedAnchor'
			| 'scaleAnchorCardId'
			| 'sourceParentCardId'
		>
	> & {
		params?: Partial<PixelPostProcessParams>
	} = {}
): SpriteForgeCard {
	const preset = getPresetById(presetId)
	const profile = DOMAIN_PROFILES[profileId] ?? DOMAIN_PROFILES['pixel-16-cozy']
	const isSeamless = Boolean(preset.seamlessTile)
	const baseParams: PixelPostProcessParams = {
		...profile.defaultPixelParams,
		targetW: preset.targetW,
		targetH: preset.targetH,
		cols: preset.cols,
		rows: preset.rows,
		seamlessTile: isSeamless,
		removeBg: !isSeamless,
		downsampleMethod: isSeamless ? 'center' : profile.defaultPixelParams.downsampleMethod,
		outlineMode: isSeamless ? 'none' : profile.defaultPixelParams.outlineMode,
		...(overrides.params ?? {})
	}
	return {
		id: makeId('sprite'),
		name: overrides.name?.trim() || preset.label,
		category: overrides.category ?? (isSeamless ? 'tile' : 'prop'),
		kind: overrides.kind,
		terrainRole: overrides.terrainRole,
		prompt: overrides.prompt ?? '',
		presetId: preset.id,
		aspectRatio: preset.aspectRatio,
		params: baseParams,
		pinnedAnchor: Boolean(overrides.pinnedAnchor),
		scaleAnchorCardId: overrides.scaleAnchorCardId,
		sourceParentCardId: overrides.sourceParentCardId,
		status: 'pending'
	}
}

/**
 * Generates a cozy 20×14 starter village tilemap for `4. World Preview` with a winding path,
 * garden soil bed, pond, and scenic auto-placements for any ready buildings, trees, or props.
 */
export function createDefaultWorldPreviewMap(
	cards: ReadonlyArray<SpriteForgeCard> = []
): WorldPreviewMapState {
	const cols = 20
	const rows = 14
	const tiles: SpriteTerrainRole[] = new Array<SpriteTerrainRole>(cols * rows).fill('grass')
	const setTile = (tx: number, ty: number, role: SpriteTerrainRole) => {
		if (tx < 0 || ty < 0 || tx >= cols || ty >= rows) return
		tiles[ty * cols + tx] = role
	}

	// Winding 2-tile-wide cobble road across the village + south branch
	for (let x = 0; x < cols; x++) {
		const bend = x >= 11 ? 7 : 6
		setTile(x, bend, 'path')
		setTile(x, bend + 1, 'path')
	}
	for (let y = 6; y < rows; y++) {
		setTile(9, y, 'path')
		setTile(10, y, 'path')
	}

	// Cozy garden tilled soil patch in the south-west
	for (let y = 9; y <= 11; y++) {
		for (let x = 3; x <= 6; x++) {
			setTile(x, y, 'soil')
		}
	}

	// Small village pond in the south-east
	for (let y = 9; y <= 12; y++) {
		for (let x = 13; x <= 17; x++) {
			if ((x === 13 && y === 9) || (x === 17 && y === 12)) continue
			setTile(x, y, 'pond')
		}
	}

	const props: WorldPreviewPropPlacement[] = []
	const ready = cards.filter((c) => c.status === 'ready' && c.processedDataUrl)
	const building = ready.find((c) => c.category === 'building')
	const tree = ready.find(
		(c) =>
			(c.category === 'prop' && /tree|oak|pine|bush/i.test(c.name)) ||
			(c.category === 'prop' && c.params.targetW >= 40)
	)
	const smallProps = ready.filter(
		(c) =>
			c.category === 'prop' &&
			c.id !== tree?.id &&
			c.kind !== 'decos-grid' &&
			c.params.cols === 1 &&
			c.params.rows === 1
	)

	if (building) {
		props.push({ id: makeId('wprop'), cardId: building.id, tx: 6, ty: 5 })
	}
	if (tree) {
		props.push({ id: makeId('wprop'), cardId: tree.id, tx: 2, ty: 4 })
		props.push({ id: makeId('wprop'), cardId: tree.id, tx: 14, ty: 4 })
		props.push({ id: makeId('wprop'), cardId: tree.id, tx: 17, ty: 5 })
	}
	if (smallProps[0]) {
		props.push({ id: makeId('wprop'), cardId: smallProps[0].id, tx: 8, ty: 5 })
	}
	if (smallProps[1]) {
		props.push({ id: makeId('wprop'), cardId: smallProps[1].id, tx: 12, ty: 8 })
	}

	return { cols, rows, tiles, props }
}

export function buildCardsFromTemplate(templateId: SpritePackTemplate['id']): {
	template: SpritePackTemplate
	cards: SpriteForgeCard[]
} {
	const template =
		SPRITE_PACK_TEMPLATES.find((t) => t.id === templateId) ?? SPRITE_PACK_TEMPLATES[0]!
	const cards = template.cards.map((seed) =>
		createSpriteCardFromPreset(seed.presetId, template.profileId, {
			name: seed.name,
			category: seed.category,
			prompt: seed.prompt,
			pinnedAnchor: seed.pinnedAnchor
		})
	)
	return { template, cards }
}

export function slugifySpriteName(name: string): string {
	const cleaned = name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
	return cleaned || 'sprite'
}

export function decodeBase64DataUrlBytes(dataUrl: string): Uint8Array | null {
	const idx = dataUrl.indexOf(',')
	if (idx < 0) return null
	const b64 = dataUrl.slice(idx + 1)
	if (typeof atob === 'function') {
		const bin = atob(b64)
		const out = new Uint8Array(bin.length)
		for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
		return out
	}
	if (typeof Buffer !== 'undefined') {
		return new Uint8Array(Buffer.from(b64, 'base64'))
	}
	return null
}

export interface BuildSpritePackZipOptions {
	combinedAtlasPngBytes?: Uint8Array
	combinedAtlasEntries?: CombinedTilesetAtlasEntry[]
	theme?: GrassThemeMeta
}

/**
 * Packs all processed Sprite Forge cards into a game-engine-ready ZIP archive containing:
 * - `sprites/<slug>.png` for every ready sprite
 * - `tilesets/<slug>-outer-48.png`, `-inner-32.png`, `-strip-16x48.png` for modular autotiles
 * - `tilesets/tileset.png` combined atlas (when provided) with Godot/Tiled coordinates in `pack.json`
 */
export function buildSpritePackZip(
	packName: string,
	styleBible: StyleBible,
	cards: SpriteForgeCard[],
	opts?: BuildSpritePackZipOptions
): { bytes: Uint8Array; exportedCount: number; filename: string } {
	const files: Record<string, Uint8Array> = {}
	const usedSlugs = new Set<string>()
	const manifestSprites: Array<Record<string, unknown>> = []
	const manifestAutotiles: Array<Record<string, unknown>> = []

	for (const card of cards) {
		if (!card.processedDataUrl) continue
		const pngBytes = decodeBase64DataUrlBytes(card.processedDataUrl)
		if (!pngBytes || pngBytes.byteLength === 0) continue

		const baseSlug = slugifySpriteName(card.name)
		let slug = baseSlug
		let n = 2
		while (usedSlugs.has(slug)) {
			slug = `${baseSlug}-${n++}`
		}
		usedSlugs.add(slug)

		const relPath = `sprites/${slug}.png`
		files[relPath] = pngBytes
		manifestSprites.push({
			id: card.id,
			name: card.name,
			category: card.category,
			kind: card.kind ?? 'standard',
			terrainRole: card.terrainRole,
			file: relPath,
			width: card.params.targetW,
			height: card.params.targetH,
			cols: card.params.cols,
			rows: card.params.rows,
			frameW: card.frameW ?? Math.floor(card.params.targetW / Math.max(1, card.params.cols)),
			frameH: card.frameH ?? Math.floor(card.params.targetH / Math.max(1, card.params.rows)),
			anchorX: card.anchorX ?? Math.floor(card.params.targetW * 0.5),
			anchorY: card.anchorY ?? Math.max(1, card.params.targetH - 1),
			seamlessTile: card.params.seamlessTile,
			pinnedAnchor: card.pinnedAnchor
		})

		if (card.kind === 'autotile-terrain') {
			const outerFile = `tilesets/${slug}-outer-48.png`
			files[outerFile] = pngBytes
			let innerFile: string | undefined
			let stripFile: string | undefined
			if (card.autotileInnerDataUrl) {
				const innerBytes = decodeBase64DataUrlBytes(card.autotileInnerDataUrl)
				if (innerBytes && innerBytes.byteLength > 0) {
					innerFile = `tilesets/${slug}-inner-32.png`
					files[innerFile] = innerBytes
				}
			}
			if (card.autotileStripDataUrl) {
				const stripBytes = decodeBase64DataUrlBytes(card.autotileStripDataUrl)
				if (stripBytes && stripBytes.byteLength > 0) {
					stripFile = `tilesets/${slug}-strip-16x48.png`
					files[stripFile] = stripBytes
				}
			}
			manifestAutotiles.push({
				id: card.id,
				name: card.name,
				terrainRole: card.terrainRole ?? 'path',
				tileSize: 16,
				outerFile,
				innerFile,
				stripFile
			})
		}
	}

	let tilesetAtlas: Record<string, unknown> | undefined
	if (opts?.combinedAtlasPngBytes && opts.combinedAtlasPngBytes.byteLength > 0) {
		files['tilesets/tileset.png'] = opts.combinedAtlasPngBytes
		tilesetAtlas = {
			file: 'tilesets/tileset.png',
			tileSize: 16,
			entries: opts.combinedAtlasEntries ?? [],
			theme: opts.theme
		}
	}

	const manifest: Record<string, unknown> = {
		format: 'imagelab-sprite-pack-v1',
		packName,
		exportedAt: new Date().toISOString(),
		styleBible: {
			name: styleBible.name,
			outlineStyle: styleBible.outlineStyle,
			outlineColor: styleBible.outlineColor,
			lightDirection: styleBible.lightDirection,
			paletteRamps: styleBible.paletteRamps
		},
		sprites: manifestSprites
	}
	if (manifestAutotiles.length > 0) manifest.autotiles = manifestAutotiles
	if (tilesetAtlas) manifest.tilesetAtlas = tilesetAtlas
	files['pack.json'] = new TextEncoder().encode(JSON.stringify(manifest, null, '\t'))

	const bytes = zipSync(files, { level: 6 })
	return {
		bytes,
		exportedCount: manifestSprites.length,
		filename: `${slugifySpriteName(packName)}-sprites.zip`
	}
}

/**
 * Pure two-way sync reducer: detects Sprite-Forge-linked canvas layers whose `srcDataUrl`
 * changed since last observation (e.g. Pixel Pencil stroke, Eraser, Fill, Undo/Redo) and
 * returns updated cards without ever clobbering newer Sprite Forge regenerations.
 */
export function syncSpriteCardsFromCanvasLayers(
	cards: SpriteForgeCard[],
	layers: ReadonlyArray<Pick<Layer, 'srcDataUrl' | 'pixelSpec'>>,
	observedLayerSrcByCardId: Map<string, string>,
	now = Date.now()
): { cards: SpriteForgeCard[]; changed: boolean } {
	const updates = new Map<string, string>()
	for (const layer of layers) {
		const cardId = layer.pixelSpec?.spriteForgeCardId
		const src = layer.srcDataUrl
		if (!cardId || !src) continue
		const prev = observedLayerSrcByCardId.get(cardId)
		if (prev === src) continue
		observedLayerSrcByCardId.set(cardId, src)
		if (prev !== undefined) {
			updates.set(cardId, src)
		}
	}

	if (updates.size === 0) return { cards, changed: false }

	let changed = false
	const nextCards = cards.map((card) => {
		const nextSrc = updates.get(card.id)
		if (!nextSrc || nextSrc === card.processedDataUrl) return card
		changed = true
		return {
			...card,
			processedDataUrl: nextSrc,
			status: 'ready' as const,
			updatedAt: now
		}
	})
	return { cards: changed ? nextCards : cards, changed }
}

export type ImportedImageCheckKind =
	'exact' | 'native-mismatch' | 'highres-match' | 'highres-aspect-mismatch'

export interface ImportedSpriteAnalysis {
	imgW: number
	imgH: number
	isNativePixelArt: boolean
	suggestedW: number
	suggestedH: number
	suggestedCols: number
	suggestedRows: number
	suggestedAspectRatio: AspectRatio
	suggestedPresetId: string
	checkKind: ImportedImageCheckKind
	aspectRatioDelta: number
}

function pickBestAspectRatio(w: number, h: number): AspectRatio {
	const r = w / Math.max(1, h)
	if (r >= 3.2) return '4:1'
	if (r >= 2.0) return '21:9'
	if (r >= 1.55) return '16:9'
	if (r >= 1.2) return '4:3'
	if (r <= 0.62) return '9:16'
	if (r <= 0.85) return '3:4'
	return '1:1'
}

/**
 * Inspects an imported image's pixel dimensions against Sprite Forge standards (and optionally
 * an existing card's target grid) so native pixel art (<= 128px) preserves 1:1 pixels cleanly,
 * horizontal strips auto-detect `cols x 1`, and size/aspect mismatches warn before processing.
 */
export function analyzeImportedSpriteDimensions(
	imgW: number,
	imgH: number,
	targetParams?: Pick<PixelPostProcessParams, 'targetW' | 'targetH' | 'cols' | 'rows'>
): ImportedSpriteAnalysis {
	const w = Math.max(1, Math.round(imgW))
	const h = Math.max(1, Math.round(imgH))
	const isNativePixelArt = w <= 128 && h <= 128

	let suggestedW = w
	let suggestedH = h
	let suggestedCols = 1
	let suggestedRows = 1
	let suggestedPresetId = 'sprite-32'

	if (isNativePixelArt) {
		// Auto-detect clean horizontal animation strips (e.g. 64x16 -> 4x1, 96x32 -> 4x1, 72x32 -> 3x1)
		if (w > h && w % h === 0 && w / h >= 2 && w / h <= 8) {
			suggestedCols = w / h
		} else if (w === 96 && h === 32) {
			suggestedCols = 4
		} else if (w === 72 && h === 32) {
			suggestedCols = 3
		} else if (
			w === 64 &&
			h === 64 &&
			targetParams &&
			targetParams.cols === 4 &&
			targetParams.rows === 4
		) {
			suggestedCols = 4
			suggestedRows = 4
		}
		const exactPreset = PIXEL_PRESET_FORMATS.find(
			(p) =>
				p.targetW === w && p.targetH === h && p.cols === suggestedCols && p.rows === suggestedRows
		)
		suggestedPresetId =
			exactPreset?.id ??
			(w <= 16 && h <= 16
				? 'prop-16'
				: w <= 24 && h <= 32
					? 'char-24x32'
					: w >= 48 || h >= 48
						? 'prop-48'
						: 'sprite-32')
	} else {
		// High-res image: pick closest aspect-matched pixel target (preserving proportions)
		const ratio = w / h
		if (ratio >= 2.5) {
			suggestedW = 96
			suggestedH = 32
			suggestedCols = 4
			suggestedPresetId = 'strip-4x1'
		} else if (ratio >= 1.8) {
			suggestedW = 72
			suggestedH = 32
			suggestedCols = 3
			suggestedPresetId = 'turnaround-3x1'
		} else if (ratio <= 0.82) {
			suggestedW = 24
			suggestedH = 32
			suggestedPresetId = 'char-24x32'
		} else if (ratio >= 1.22) {
			suggestedW = 48
			suggestedH = Math.max(16, Math.round(48 / ratio))
			suggestedPresetId = 'prop-48'
		} else {
			suggestedW = 32
			suggestedH = 32
			suggestedPresetId = 'sprite-32'
		}
	}

	const suggestedAspectRatio = pickBestAspectRatio(suggestedW, suggestedH)
	let checkKind: ImportedImageCheckKind = isNativePixelArt ? 'exact' : 'highres-match'
	let aspectRatioDelta = 0

	if (targetParams) {
		const srcRatio = w / h
		const dstRatio = targetParams.targetW / Math.max(1, targetParams.targetH)
		aspectRatioDelta = Math.abs(srcRatio - dstRatio) / Math.max(srcRatio, dstRatio)
		if (isNativePixelArt) {
			checkKind =
				w === targetParams.targetW && h === targetParams.targetH ? 'exact' : 'native-mismatch'
		} else {
			checkKind = aspectRatioDelta > 0.2 ? 'highres-aspect-mismatch' : 'highres-match'
		}
	}

	return {
		imgW: w,
		imgH: h,
		isNativePixelArt,
		suggestedW,
		suggestedH,
		suggestedCols,
		suggestedRows,
		suggestedAspectRatio,
		suggestedPresetId,
		checkKind,
		aspectRatioDelta
	}
}
