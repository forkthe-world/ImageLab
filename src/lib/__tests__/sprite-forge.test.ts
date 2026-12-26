import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import { buildDomainGuidedPrompt } from '../domainProfiles'
import { DEFAULT_COZY_16_STYLE_BIBLE } from '../oklabPalette'
import {
	analyzeImportedSpriteDimensions,
	buildCardsFromTemplate,
	buildSpritePackZip,
	createSpriteCardFromPreset,
	slugifySpriteName,
	syncSpriteCardsFromCanvasLayers
} from '../spriteForge'
import { hydrateSpriteForgePack, serializeSpriteForgePack } from '../spriteForgePersistence'

// Minimal valid 1x1 transparent PNG data URL
const TINY_PNG_DATA_URL =
	'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

describe('Sprite Forge pack model & ZIP exporter', () => {
	it('builds coherent starter templates with pinned hero anchors', () => {
		const cozy = buildCardsFromTemplate('cozy-rpg')
		assert.equal(cozy.template.profileId, 'pixel-16-cozy')
		assert.equal(cozy.cards.length, 6)
		assert.equal(
			cozy.cards.filter((c) => c.pinnedAnchor).length,
			4,
			'cozy-rpg starter should pin 4 hero anchor cards'
		)

		const grass = cozy.cards.find((c) => c.name === 'Meadow Grass Tile')
		assert.ok(grass)
		assert.equal(grass.params.seamlessTile, true)
		assert.equal(grass.params.removeBg, false)
		assert.equal(grass.params.outlineMode, 'none')

		const hero = cozy.cards.find((c) => c.name === 'Hero Adventurer')
		assert.ok(hero)
		assert.equal(hero.params.targetW, 24)
		assert.equal(hero.params.targetH, 32)
		assert.equal(hero.params.removeBg, true)

		const iso = buildCardsFromTemplate('iso-tactics')
		assert.equal(iso.template.profileId, 'pixel-32-iso')
		assert.equal(iso.cards.length, 5)
	})

	it('creates multi-frame strip cards with proper grid dimensions & aspect ratio', () => {
		const strip = createSpriteCardFromPreset('strip-4x1', 'pixel-16-cozy', {
			name: 'Hero Walk',
			category: 'character',
			prompt: '4-frame walk cycle'
		})
		assert.equal(strip.params.cols, 4)
		assert.equal(strip.params.rows, 1)
		assert.equal(strip.params.targetW, 96)
		assert.equal(strip.params.targetH, 32)
		assert.equal(strip.aspectRatio, '4:1')
		assert.equal(strip.status, 'pending')
	})

	it('slugifies sprite names safely for filenames', () => {
		assert.equal(slugifySpriteName('Hero Adventurer!'), 'hero-adventurer')
		assert.equal(slugifySpriteName('  Oak Tree (v2)  '), 'oak-tree-v2')
		assert.equal(slugifySpriteName('***'), 'sprite')
	})

	it('packs ready sprites + pack.json into a valid ZIP with deduplicated filenames', () => {
		const cardA = createSpriteCardFromPreset('char-24x32', 'pixel-16-cozy', {
			name: 'Hero',
			category: 'character',
			prompt: 'hero front',
			pinnedAnchor: true
		})
		cardA.status = 'ready'
		cardA.processedDataUrl = TINY_PNG_DATA_URL
		cardA.frameW = 24
		cardA.frameH = 32
		cardA.anchorX = 12
		cardA.anchorY = 30

		const cardB = createSpriteCardFromPreset('char-24x32', 'pixel-16-cozy', {
			name: 'Hero',
			category: 'character',
			prompt: 'hero alt'
		})
		cardB.status = 'ready'
		cardB.processedDataUrl = TINY_PNG_DATA_URL

		const cardPending = createSpriteCardFromPreset('prop-16', 'pixel-16-cozy', {
			name: 'Unfinished Chest',
			category: 'prop',
			prompt: 'chest'
		})

		const { bytes, exportedCount, filename } = buildSpritePackZip(
			'Cozy Village',
			DEFAULT_COZY_16_STYLE_BIBLE,
			[cardA, cardB, cardPending]
		)
		assert.equal(exportedCount, 2)
		assert.equal(filename, 'cozy-village-sprites.zip')
		const entries = unzipSync(bytes)

		assert.ok(entries['pack.json'], 'ZIP must include pack.json manifest')
		assert.ok(entries['sprites/hero.png'], 'ZIP must include first hero PNG')
		assert.ok(entries['sprites/hero-2.png'], 'ZIP must deduplicate duplicate sprite slugs')
		assert.equal(entries['sprites/unfinished-chest.png'], undefined, 'pending sprites omitted')

		// Verify PNG magic signature on packed bytes
		const heroBytes = entries['sprites/hero.png']!
		assert.equal(heroBytes[0], 0x89)
		assert.equal(heroBytes[1], 0x50)
		assert.equal(heroBytes[2], 0x4e)
		assert.equal(heroBytes[3], 0x47)

		const manifest = JSON.parse(strFromU8(entries['pack.json']!))
		assert.equal(manifest.packName, 'Cozy Village')
		assert.equal(manifest.sprites.length, 2)
		assert.equal(manifest.sprites[0].file, 'sprites/hero.png')
		assert.equal(manifest.sprites[0].pinnedAnchor, true)
		assert.equal(manifest.sprites[1].file, 'sprites/hero-2.png')
		assert.ok(Array.isArray(manifest.styleBible.paletteRamps))
	})

	it('enforces strict orthographic lock, anchor authority & category pixel budgets in prompts', () => {
		const cottage = createSpriteCardFromPreset('prop-48', 'pixel-16-cozy', {
			name: 'Wood Cottage',
			category: 'building',
			prompt: 'cozy timber cottage'
		})
		const buildingPrompt = buildDomainGuidedPrompt(
			cottage.prompt,
			'pixel-16-cozy',
			DEFAULT_COZY_16_STYLE_BIBLE,
			cottage.params,
			{
				category: 'building',
				strictMode: true,
				anchorNames: ['Hero Adventurer', 'Meadow Grass Tile']
			}
		)
		assert.match(buildingPrompt.prompt, /ORTHOGRAPHIC 3\/4 ALIGNMENT LOCK/)
		assert.match(buildingPrompt.prompt, /APPROVED PACK ANCHORS/)
		assert.match(buildingPrompt.prompt, /Hero Adventurer, Meadow Grass Tile/)
		assert.match(buildingPrompt.prompt, /BUILDING COMPOSITION LOCK/)
		assert.ok(buildingPrompt.chromaKeyHex)

		const cobble = createSpriteCardFromPreset('tile-16', 'pixel-16-cozy', {
			name: 'Cobble Path',
			category: 'tile',
			prompt: 'warm cobblestone path'
		})
		assert.equal(cobble.params.downsampleMethod, 'center')
		const tilePrompt = buildDomainGuidedPrompt(
			cobble.prompt,
			'pixel-16-cozy',
			DEFAULT_COZY_16_STYLE_BIBLE,
			cobble.params,
			{ category: 'tile', strictMode: true }
		)
		assert.match(tilePrompt.prompt, /TILE PIXEL BUDGET/)
		assert.match(tilePrompt.prompt, /SEAMLESS EDGE-TO-EDGE LOCK/)
		assert.equal(tilePrompt.chromaKeyHex, undefined)

		const chest = createSpriteCardFromPreset('prop-16', 'pixel-16-cozy', {
			name: 'Treasure Chest',
			category: 'prop',
			prompt: 'compact oak chest'
		})
		const propPrompt = buildDomainGuidedPrompt(
			chest.prompt,
			'pixel-16-cozy',
			DEFAULT_COZY_16_STYLE_BIBLE,
			chest.params,
			{ category: 'prop', strictMode: true }
		)
		assert.match(propPrompt.prompt, /SMALL SPRITE CLARITY LOCK/)
	})

	it('syncs hand-painted Pixel Canvas edits live back into linked Sprite Forge cards & anchors', () => {
		const { cards } = buildCardsFromTemplate('cozy-rpg')
		const hero = cards[0]!
		const initialPng = TINY_PNG_DATA_URL
		const paintedPng =
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
		const regenPng =
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

		const readyCards = cards.map((c) =>
			c.id === hero.id ? { ...c, status: 'ready' as const, processedDataUrl: initialPng } : c
		)
		const observed = new Map<string, string>([[hero.id, initialPng]])

		// Simulate a Pixel Pencil stroke committing paintedPng onto the linked canvas layer
		const linkedLayer = {
			srcDataUrl: paintedPng,
			pixelSpec: {
				rawSrcDataUrl: initialPng,
				spriteForgeCardId: hero.id,
				frameW: 24,
				frameH: 32,
				params: hero.params
			}
		}
		const synced = syncSpriteCardsFromCanvasLayers(readyCards, [linkedLayer], observed, 1000)
		assert.equal(synced.changed, true)
		assert.equal(
			synced.cards[0]?.processedDataUrl,
			paintedPng,
			'hand-painted pixels must automatically sync back into the Sprite Forge anchor card'
		)

		// Verify a newer regen inside Sprite Forge is NOT clobbered by unrelated Studio updates
		const afterRegen = synced.cards.map((c) =>
			c.id === hero.id ? { ...c, processedDataUrl: regenPng } : c
		)
		const unrelated = syncSpriteCardsFromCanvasLayers(afterRegen, [linkedLayer], observed, 2000)
		assert.equal(unrelated.changed, false)
		assert.equal(
			unrelated.cards[0]?.processedDataUrl,
			regenPng,
			'unrelated canvas edits must not overwrite a newer Sprite Forge regeneration'
		)
	})

	it('serializes & hydrates Sprite Forge packs cleanly across reloads and recovers stuck generating cards', () => {
		const { template, cards } = buildCardsFromTemplate('cozy-rpg')
		const cardsWithInFlight = cards.map((c, idx) =>
			idx === 0
				? {
						...c,
						status: 'generating' as const,
						processedDataUrl: TINY_PNG_DATA_URL,
						rawSrcDataUrl: TINY_PNG_DATA_URL
					}
				: idx === 1
					? { ...c, status: 'generating' as const }
					: c
		)

		const packed = serializeSpriteForgePack(
			{
				packName: 'My Persistent Village',
				templateId: template.id,
				profileId: template.profileId,
				activeTab: 'inspect',
				selectedCardId: cards[0]!.id,
				strictConsistency: true,
				cards: cardsWithInFlight
			},
			123456
		)
		const restored = hydrateSpriteForgePack(JSON.parse(JSON.stringify(packed)))
		assert.ok(restored)
		assert.equal(restored.packName, 'My Persistent Village')
		assert.equal(restored.activeTab, 'inspect')
		assert.equal(restored.selectedCardId, cards[0]!.id)
		assert.equal(
			restored.cards[0]?.status,
			'ready',
			'card with processedDataUrl interrupted mid-regen should recover to ready'
		)
		assert.equal(
			restored.cards[1]?.status,
			'pending',
			'card without output interrupted mid-gen should recover to pending'
		)
		assert.equal(restored.cards[0]?.processedDataUrl, TINY_PNG_DATA_URL)
		assert.equal(hydrateSpriteForgePack({ version: 99, cards: [] }), null)
	})

	it('checks imported image dimensions, auto-detects strips, and flags native/aspect mismatches', () => {
		const exact = analyzeImportedSpriteDimensions(24, 32, {
			targetW: 24,
			targetH: 32,
			cols: 1,
			rows: 1
		})
		assert.equal(exact.isNativePixelArt, true)
		assert.equal(exact.checkKind, 'exact')

		const mismatch = analyzeImportedSpriteDimensions(48, 48, {
			targetW: 24,
			targetH: 32,
			cols: 1,
			rows: 1
		})
		assert.equal(mismatch.isNativePixelArt, true)
		assert.equal(mismatch.checkKind, 'native-mismatch')
		assert.equal(mismatch.suggestedW, 48)
		assert.equal(mismatch.suggestedH, 48)

		const strip = analyzeImportedSpriteDimensions(64, 16)
		assert.equal(strip.isNativePixelArt, true)
		assert.equal(strip.suggestedCols, 4)
		assert.equal(strip.suggestedRows, 1)

		const highResMatch = analyzeImportedSpriteDimensions(1024, 1024, {
			targetW: 32,
			targetH: 32,
			cols: 1,
			rows: 1
		})
		assert.equal(highResMatch.isNativePixelArt, false)
		assert.equal(highResMatch.checkKind, 'highres-match')

		const highResMismatch = analyzeImportedSpriteDimensions(1024, 1024, {
			targetW: 24,
			targetH: 32,
			cols: 1,
			rows: 1
		})
		assert.equal(highResMismatch.isNativePixelArt, false)
		assert.equal(highResMismatch.checkKind, 'highres-aspect-mismatch')
	})
})
