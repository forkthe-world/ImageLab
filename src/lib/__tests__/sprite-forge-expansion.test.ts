import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { unzipSync } from 'fflate'
import { buildDomainGuidedPrompt, DOMAIN_PROFILES } from '../domainProfiles'
import type { RgbaBuffer } from '../pixelPipeline'
import {
	deriveGrassThemeRgba,
	flattenAutotileCenterRgba,
	keyOuterGrassTransparentRgba,
	packCombinedTerrainAtlasRgba,
	processTerrainAutotileRgba,
	synthesizeInnerCornerBlockRgba,
	synthesizeVerticalStripRgba
} from '../spriteAutotile'
import {
	buildCoScaledGridBlueprintRgba,
	buildCoScaledSingleBlueprintRgba,
	buildGrassRimAutotileGuideRgba,
	extractBlueprintTargetRoiRgba,
	sliceAtlasGridCellsRgba
} from '../spriteBlueprint'
import {
	buildSpritePackZip,
	createDefaultWorldPreviewMap,
	createSpriteCardFromPreset
} from '../spriteForge'
import { hydrateSpriteForgePack, serializeSpriteForgePack } from '../spriteForgePersistence'
import { deriveOklabRecolorVariantRgba } from '../spriteRecolor'

function makeSolidBuffer(
	width: number,
	height: number,
	r: number,
	g: number,
	b: number,
	a = 255
): RgbaBuffer {
	const data = new Uint8ClampedArray(width * height * 4)
	for (let i = 0; i < data.length; i += 4) {
		data[i] = r
		data[i + 1] = g
		data[i + 2] = b
		data[i + 3] = a
	}
	return { width, height, data }
}

const TINY_PNG_DATA_URL =
	'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

describe('Co-Scaled Stage Blueprints & Prop Atlas Slicing', () => {
	it('builds a co-scaled single blueprint and round-trips ROI extraction', () => {
		const anchor = makeSolidBuffer(24, 32, 196, 104, 30, 255)
		const bp = buildCoScaledSingleBlueprintRgba(anchor, 48, 48, '#ff00ff')
		assert.ok(bp.guide.width >= 300 && bp.guide.height >= 200)
		assert.equal(bp.targetRoi.length, 4)
		assert.ok(bp.targetRoi[0] > 0.25 && bp.targetRoi[2] <= 1.0)

		const roi = extractBlueprintTargetRoiRgba(bp.guide, bp.targetRoi, bp.logicalSize)
		const ratio = roi.width / roi.height
		assert.ok(Math.abs(ratio - 1.0) < 0.08, `Expected ~1:1 ROI ratio, got ${ratio}`)
	})

	it('builds locked-slot-0 turnaround blueprint and left-anchor anim/atlas grid blueprint', () => {
		const anchor = makeSolidBuffer(24, 32, 196, 104, 30, 255)
		const turnBp = buildCoScaledGridBlueprintRgba(anchor, 3, 1, 24, 32, '#ff00ff', {
			lockSlot0: true
		})
		assert.ok(turnBp.guide.width > turnBp.guide.height)
		// Slot 0 should contain the anchor orange color inside the guide
		let sawOrange = false
		for (let i = 0; i < turnBp.guide.data.length; i += 4) {
			if (turnBp.guide.data[i] === 196 && turnBp.guide.data[i + 1] === 104) {
				sawOrange = true
				break
			}
		}
		assert.ok(sawOrange, 'Expected Slot 0 turnaround guide to embed approved Front anchor')

		const atlasBp = buildCoScaledGridBlueprintRgba(anchor, 2, 2, 16, 16, '#ff00ff', {
			padPx: 4,
			lockSlot0: false
		})
		const roi = extractBlueprintTargetRoiRgba(atlasBp.guide, atlasBp.targetRoi, atlasBp.logicalSize)
		const cells = sliceAtlasGridCellsRgba(roi, 2, 2, 16, 16, 4)
		assert.equal(cells.length, 4)
		for (const cell of cells) {
			assert.ok(cell.width > 10 && cell.height > 10)
		}
	})

	it('builds a 768x768 grass-rim autotile guide preserving the outer grass border', () => {
		const grass = makeSolidBuffer(16, 16, 108, 158, 66, 255)
		const { guide, aspectRatio } = buildGrassRimAutotileGuideRgba(grass, 'path')
		assert.equal(aspectRatio, '1:1')
		assert.equal(guide.width, 768)
		assert.equal(guide.height, 768)
		// Top-left corner pixel must match the approved grass tile
		assert.equal(guide.data[0], 108)
		assert.equal(guide.data[1], 158)
		assert.equal(guide.data[2], 66)
		// Center pixel should be the inner path guide fill, not grass
		const cOff = (384 * 768 + 384) * 4
		assert.notEqual(guide.data[cOff], 108)
	})
})

describe('Terrain Autotile Post-Processor & Combined Atlas Packer', () => {
	it('extracts grass theme, keys outer grass border, and synthesizes 32x32 inner + 16x48 strip', () => {
		const grass = makeSolidBuffer(16, 16, 108, 158, 66, 255)
		const theme = deriveGrassThemeRgba(grass)
		assert.match(theme.grassHex, /^#[0-9a-f]{6}$/)

		// Build synthetic 48x48 path block framed by grass outer border
		const raw48 = makeSolidBuffer(48, 48, 108, 158, 66, 255)
		for (let y = 7; y < 41; y++) {
			for (let x = 7; x < 41; x++) {
				const off = (y * 48 + x) * 4
				raw48.data[off] = 178
				raw48.data[off + 1] = 152
				raw48.data[off + 2] = 118
				raw48.data[off + 3] = 255
			}
		}

		const flat = flattenAutotileCenterRgba(raw48)
		assert.equal(flat.width, 48)
		const keyed = keyOuterGrassTransparentRgba(flat, [108, 158, 66])
		// Outer corner must be transparent; center must remain opaque
		assert.equal(keyed.data[3], 0)
		const centerOff = (24 * 48 + 24) * 4
		assert.equal(keyed.data[centerOff + 3], 255)

		const inner = synthesizeInnerCornerBlockRgba(keyed, [108, 158, 66])
		assert.equal(inner.width, 32)
		assert.equal(inner.height, 32)
		// Centered concave grass island (15,15) must be transparent while outer corner (0,0) stays opaque
		assert.equal(inner.data[3], 255)
		assert.equal(inner.data[(15 * 32 + 15) * 4 + 3], 0)

		const strip = synthesizeVerticalStripRgba(keyed)
		assert.equal(strip.width, 16)
		assert.equal(strip.height, 48)

		const full = processTerrainAutotileRgba(raw48, grass)
		assert.equal(full.outer48.width, 48)
		assert.equal(full.inner32.width, 32)
		assert.equal(full.strip16x48.height, 48)

		const packed = packCombinedTerrainAtlasRgba({
			grass,
			terrains: [
				{
					id: 'cobble-path',
					terrainRole: 'path',
					outer48: full.outer48,
					inner32: full.inner32,
					strip16x48: full.strip16x48
				}
			]
		})
		assert.ok(packed.atlas.width >= 128 && packed.atlas.height >= 112)
		assert.ok(packed.entries.some((e) => e.kind === 'grass-patch'))
		assert.ok(packed.entries.some((e) => e.kind === 'autotile-outer'))
		assert.ok(packed.entries.some((e) => e.kind === 'autotile-inner'))
		assert.ok(packed.entries.some((e) => e.kind === 'autotile-strip'))
	})
})

describe('$0 OKLab Outline-Preserving Recolor', () => {
	it('rotates saturated body pixels while preserving transparent background & dark ink outlines', () => {
		const buf = makeSolidBuffer(4, 4, 0, 0, 0, 0)
		// Pixel (1,1): dark outline ink (L < 0.24)
		const outOff = (1 * 4 + 1) * 4
		buf.data[outOff] = 28
		buf.data[outOff + 1] = 24
		buf.data[outOff + 2] = 28
		buf.data[outOff + 3] = 255
		// Pixel (2,2): bright warm copper tunic
		const bodyOff = (2 * 4 + 2) * 4
		buf.data[bodyOff] = 212
		buf.data[bodyOff + 1] = 108
		buf.data[bodyOff + 2] = 36
		buf.data[bodyOff + 3] = 255

		const recolored = deriveOklabRecolorVariantRgba(buf, { hueShiftDeg: 120 })
		// Transparent corner stays transparent
		assert.equal(recolored.data[3], 0)
		// Dark outline pixel stays bit-identical
		assert.equal(recolored.data[outOff], 28)
		assert.equal(recolored.data[outOff + 1], 24)
		assert.equal(recolored.data[outOff + 2], 28)
		// Warm copper pixel rotated noticeably away from red-orange
		assert.notEqual(recolored.data[bodyOff], 212)
	})
})

describe('Blueprint Prompts, Dual ZIP Export & World Map Persistence', () => {
	it('emits dedicated blueprint instructions for all 5 blueprint modes', () => {
		const profile = DOMAIN_PROFILES['pixel-16-cozy']
		const modes = [
			'coscaled-single',
			'coscaled-turnaround',
			'coscaled-anim',
			'coscaled-atlas',
			'grass-rim-autotile'
		] as const
		for (const blueprintMode of modes) {
			const res = buildDomainGuidedPrompt(
				'cozy village lantern',
				'pixel-16-cozy',
				profile.defaultStyleBible,
				profile.defaultPixelParams,
				{
					category: 'prop',
					strictMode: true,
					blueprintMode,
					atlasSlotLabels: ['Lantern', 'Barrel']
				}
			)
			assert.ok(res.prompt.includes('BLUEPRINT'), `Missing BLUEPRINT clause for ${blueprintMode}`)
		}
	})

	it('exports both modular autotile files and combined tilesets/tileset.png atlas in ZIP', () => {
		const bible = DOMAIN_PROFILES['pixel-16-cozy'].defaultStyleBible!
		const pathCard = createSpriteCardFromPreset('prop-48', 'pixel-16-cozy', {
			name: 'Cobble Path Autotile',
			category: 'tile',
			kind: 'autotile-terrain',
			terrainRole: 'path',
			prompt: 'cobble path'
		})
		pathCard.status = 'ready'
		pathCard.processedDataUrl = TINY_PNG_DATA_URL
		pathCard.autotileInnerDataUrl = TINY_PNG_DATA_URL
		pathCard.autotileStripDataUrl = TINY_PNG_DATA_URL

		const { bytes, exportedCount } = buildSpritePackZip('Village Pack', bible, [pathCard], {
			combinedAtlasPngBytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
			combinedAtlasEntries: [
				{
					id: 'cobble-path-outer',
					kind: 'autotile-outer',
					terrainRole: 'path',
					x: 0,
					y: 64,
					width: 48,
					height: 48,
					tileSize: 16
				}
			]
		})
		assert.equal(exportedCount, 1)

		const unzipped = unzipSync(bytes)
		assert.ok(unzipped['sprites/cobble-path-autotile.png'])
		assert.ok(unzipped['tilesets/cobble-path-autotile-outer-48.png'])
		assert.ok(unzipped['tilesets/cobble-path-autotile-inner-32.png'])
		assert.ok(unzipped['tilesets/cobble-path-autotile-strip-16x48.png'])
		assert.ok(unzipped['tilesets/tileset.png'])

		const manifest = JSON.parse(new TextDecoder().decode(unzipped['pack.json']!))
		assert.equal(manifest.autotiles.length, 1)
		assert.equal(manifest.tilesetAtlas.file, 'tilesets/tileset.png')
		assert.equal(manifest.tilesetAtlas.entries.length, 1)
	})

	it('persists and hydrates activeTab="world" and worldMap cleanly', () => {
		const card = createSpriteCardFromPreset('char-24x32', 'pixel-16-cozy', {
			name: 'Hero',
			category: 'character',
			prompt: 'hero'
		})
		const worldMap = createDefaultWorldPreviewMap([card])
		assert.equal(worldMap.tiles.length, worldMap.cols * worldMap.rows)

		const serialized = serializeSpriteForgePack({
			packName: 'Cozy Village',
			templateId: 'cozy-rpg',
			profileId: 'pixel-16-cozy',
			activeTab: 'world',
			selectedCardId: card.id,
			strictConsistency: true,
			cards: [card],
			worldMap
		})
		const hydrated = hydrateSpriteForgePack(serialized)
		assert.ok(hydrated)
		assert.equal(hydrated.activeTab, 'world')
		assert.equal(hydrated.worldMap?.cols, worldMap.cols)
		assert.equal(hydrated.worldMap?.tiles.length, worldMap.tiles.length)
	})
})
