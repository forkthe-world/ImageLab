// Full Cloverpatch Sprite World Engine Unit Tests
// -----------------------------------------------
// Covers:
//   - 76-item / 97-PNG catalog integrity, 4 Hero Anchors, 21 Player strips, 8 NPCs, 4 Animals
//   - Meadow 8-part autotile assembly (240x192), Fence ring (96x64), Windmill 4-blade cross (102x102)
//   - Turnaround Head-Lock, $0 1px breathing idle, source-guided OKLab recolor
//   - Deterministic QA (seam score, eye symmetry, overlay leak, temporal drift, auto-retry ranking)
//   - Guide geometry & prompt composition (blueprint / silhouette / retexture + shop open window)
//   - Cloverpatch ZIP exporter (`pack.json` manifest + exact relative PNG paths) & meta persistence

import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { unzipSync, strFromU8 } from 'fflate'
import { ASSET_KEYS } from '../cloverpatch/assets'
import { createBlankDocument, DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { createDefaultPixelParams } from '../domainProfiles'
import { DEFAULT_COZY_16_STYLE_BIBLE } from '../oklabPalette'
import { computeBodySpineAndFoot, removeBackgroundRgba, type RgbaBuffer } from '../pixelPipeline'
import {
	applyCloseSpriteEditDoc,
	applyOpenSpriteEditDoc,
	createIsolatedSpriteDocument,
	type SpriteEditSession
} from '../spriteEditSession'
import {
	ACTIVE_CROPS,
	createInitialAssetSlotState,
	defaultProceduralIdle,
	estimateWorldApiCalls,
	getDefaultWorldParams,
	supportsHeadLock,
	TOTAL_WORLD_PNG_COUNT,
	WORLD_CATALOG,
	WORLD_CATALOG_BY_ID,
	WORLD_HERO_ITEMS,
	WORLD_PROP_ATLAS_PRESETS,
	WORLD_RECOLOR_CHILDREN
} from '../spriteCatalog'
import {
	composeWorldPrompt,
	computeWorldGridGeometry,
	toSoftSilhouetteRgba
} from '../spriteWorldGenerator'
import {
	createDefaultAssetStates,
	hydrateWorldMeta,
	serializeWorldMeta
} from '../spriteWorldPersistence'
import {
	applyTurnaroundHeadLockRgba,
	assembleFenceFromRingRgba,
	assembleMeadowSheetRgba,
	assembleWindmillCrossRgba,
	deriveSourceGuidedRecolorRgba,
	makeEmptyRgba,
	scaleRowUniformToHeightRgba,
	scaleVfxStripUniformRgba,
	stripStrayFloorLineRgba,
	synthesizeIdleBreathingFramesRgba
} from '../spriteWorldPipeline'
import {
	computeSeamScoreRgba,
	evaluateAnimationTemporalQaRgba,
	evaluateCharacterEyesQaRgba,
	evaluateOverlayQaRgba,
	isQaBetter,
	qaNeedsRetry
} from '../spriteWorldQa'
import { buildCloverpatchPackZip } from '../spriteWorldZip'

function makeFilledBuffer(
	width: number,
	height: number,
	rgba: [number, number, number, number]
): RgbaBuffer {
	const data = new Uint8ClampedArray(width * height * 4)
	for (let i = 0; i < width * height; i++) {
		data[i * 4] = rgba[0]
		data[i * 4 + 1] = rgba[1]
		data[i * 4 + 2] = rgba[2]
		data[i * 4 + 3] = rgba[3]
	}
	return { width, height, data }
}

function setPx(
	buf: RgbaBuffer,
	x: number,
	y: number,
	rgba: [number, number, number, number]
): void {
	if (x < 0 || y < 0 || x >= buf.width || y >= buf.height) return
	const idx = (y * buf.width + x) * 4
	buf.data[idx] = rgba[0]
	buf.data[idx + 1] = rgba[1]
	buf.data[idx + 2] = rgba[2]
	buf.data[idx + 3] = rgba[3]
}

function getPx(buf: RgbaBuffer, x: number, y: number): [number, number, number, number] {
	const idx = (y * buf.width + x) * 4
	return [buf.data[idx]!, buf.data[idx + 1]!, buf.data[idx + 2]!, buf.data[idx + 3]!]
}

describe('Cloverpatch 76-item / 97-PNG Catalog', () => {
	it('contains all 76 catalog items covering all 97 Cloverpatch runtime PNGs', () => {
		assert.equal(WORLD_CATALOG.length, 76)
		assert.equal(TOTAL_WORLD_PNG_COUNT, 97)
		assert.equal(ASSET_KEYS.length, 97)
		assert.equal(WORLD_HERO_ITEMS.length, 4)

		const outputs = new Set<string>()
		for (const item of WORLD_CATALOG) {
			for (const rel of item.outputs) outputs.add(rel)
		}
		assert.equal(outputs.size, 97)
		for (const key of ASSET_KEYS) {
			assert.ok(outputs.has(`${key}.png`), `Missing catalog output for Cloverpatch key ${key}`)
		}
	})

	it('wires 4 Hero Anchors, 21 Player strips, 8 NPCs, 4 Animals, 6 Crops & 2 Prop Atlases', () => {
		assert.deepEqual(
			WORLD_HERO_ITEMS.map((h) => h.id),
			['tiles--meadow', 'structures--cabin', 'props--tree-oak', 'player--turnaround']
		)
		assert.equal(WORLD_CATALOG_BY_ID['tiles--meadow']!.subSpecs.length, 8)
		assert.equal(WORLD_CATALOG.filter((i) => i.family === 'player_strip').length, 21)
		assert.equal(WORLD_CATALOG.filter((i) => i.family === 'npc_sheet').length, 8)
		assert.equal(WORLD_CATALOG.filter((i) => i.category === 'animals').length, 4)
		assert.equal(WORLD_CATALOG.filter((i) => i.family === 'animal_sheet').length, 3)
		assert.equal(ACTIVE_CROPS.length, 6)
		assert.equal(WORLD_PROP_ATLAS_PRESETS.nature_small.length, 6)
		assert.equal(WORLD_PROP_ATLAS_PRESETS.village_small.length, 8)
		assert.ok((WORLD_RECOLOR_CHILDREN['structures--shop']?.length ?? 0) >= 2)
		assert.ok((WORLD_RECOLOR_CHILDREN['animals--cow']?.length ?? 0) >= 1)
	})

	it('correctly identifies $0 procedural idles, head-lock eligibility & API call estimates', () => {
		const idleDown = WORLD_CATALOG_BY_ID['player--idle-down']!
		const walkDown = WORLD_CATALOG_BY_ID['player--walk-down']!
		const cow = WORLD_CATALOG_BY_ID['animals--cow']!
		const shopBlue = WORLD_CATALOG_BY_ID['structures--shop-blue']!

		assert.equal(defaultProceduralIdle(idleDown, null), true)
		assert.equal(defaultProceduralIdle(walkDown, null), false)
		assert.equal(defaultProceduralIdle(cow, 'idle'), true)
		assert.equal(supportsHeadLock(walkDown, null), true)
		assert.equal(supportsHeadLock(WORLD_CATALOG_BY_ID['player--hoe-down']!, null), false)

		const states = createDefaultAssetStates()
		assert.equal(estimateWorldApiCalls([idleDown, shopBlue], states), 0)
		assert.equal(estimateWorldApiCalls([walkDown], states), 1)
	})
})

describe('Cloverpatch Pixel Pipeline, Autotile, Windmill & Recolor', () => {
	it('assembles a 240x192 Meadow autotile sheet with grass theme & concave corners', () => {
		const grass = makeFilledBuffer(64, 64, [108, 162, 68, 255])
		const path = makeFilledBuffer(48, 48, [188, 152, 114, 255])
		// Paint grass rim around outer 2px of path so keying detects rim
		for (let y = 0; y < 48; y++) {
			for (let x = 0; x < 48; x++) {
				if (x < 2 || x >= 46 || y < 2 || y >= 46) setPx(path, x, y, [108, 162, 68, 255])
			}
		}
		const soil = makeFilledBuffer(48, 48, [118, 76, 48, 255])
		const pond = makeFilledBuffer(48, 48, [64, 138, 178, 255])
		const { sheet, theme } = assembleMeadowSheetRgba({
			grassTile: grass,
			pathBlock: path,
			soilBlock: soil,
			pondBlock: pond
		})
		assert.equal(sheet.width, 240)
		assert.equal(sheet.height, 192)
		assert.match(theme.grassHex, /^#[0-9a-f]{6}$/i)
		// Grass 4x4 block at (160, 112) must be opaque
		assert.equal(getPx(sheet, 180, 130)[3], 255)
		// Path center tile at (176 + 24, 0 + 24) must be opaque
		assert.equal(getPx(sheet, 200, 24)[3], 255)
		// Pond center tile at (32 + 24, 48 + 24) must be opaque
		assert.equal(getPx(sheet, 56, 72)[3], 255)
	})

	it('assembles 96x64 fence autotile sheet from a 64x64 ring', () => {
		const ring = makeEmptyRgba(64, 64)
		for (let y = 6; y < 58; y++) {
			for (let x = 6; x < 58; x++) {
				if (x < 12 || x >= 52 || y < 12 || y >= 52) {
					setPx(ring, x, y, [146, 98, 56, 255])
				}
			}
		}
		const sheet = assembleFenceFromRingRgba(ring)
		assert.equal(sheet.width, 96)
		assert.equal(sheet.height, 64)
		let opaque = 0
		for (let i = 3; i < sheet.data.length; i += 4) {
			if (sheet.data[i]! > 0) opaque++
		}
		assert.ok(opaque > 200)
	})

	it('assembles 102x102 4-blade windmill cross with central hub & 4-quadrant symmetry', () => {
		const blade = makeEmptyRgba(22, 52)
		for (let y = 4; y < 50; y++) {
			for (let x = 6; x < 18; x++) {
				setPx(blade, x, y, [168, 128, 84, 255])
			}
		}
		const cross = assembleWindmillCrossRgba(blade, 102)
		assert.equal(cross.width, 102)
		assert.equal(cross.height, 102)
		// Hub center around (51, 51) is opaque
		assert.equal(getPx(cross, 51, 51)[3], 255)
		// Verify overlay QA detects zero corner leaks on clean cross
		const findings = evaluateOverlayQaRgba(cross, 'village--mill-sails')
		assert.equal(findings.filter(([lvl]) => lvl === 'fail').length, 0)
	})

	it('synthesizes 4-frame $0 breathing idle and enforces Turnaround Head-Lock', () => {
		const base = makeEmptyRgba(29, 38)
		// Draw chibi head (rows 6..18) + body (rows 19..33)
		for (let y = 6; y <= 18; y++) {
			for (let x = 9; x <= 19; x++) setPx(base, x, y, [242, 206, 172, 255])
		}
		for (let y = 19; y <= 33; y++) {
			for (let x = 10; x <= 18; x++) setPx(base, x, y, [88, 124, 168, 255])
		}
		const idleFrames = synthesizeIdleBreathingFramesRgba(base, 4)
		assert.equal(idleFrames.length, 4)
		assert.equal(idleFrames[0]!.width, 29)
		assert.equal(idleFrames[0]!.height, 38)

		// Corrupt head in animated frame and verify head-lock restores turnaround head color
		const animFrame = makeEmptyRgba(29, 38)
		for (let y = 6; y <= 18; y++) {
			for (let x = 9; x <= 19; x++) setPx(animFrame, x, y, [40, 200, 60, 255])
		}
		for (let y = 19; y <= 33; y++) {
			for (let x = 10; x <= 18; x++) setPx(animFrame, x, y, [88, 124, 168, 255])
		}
		const locked = applyTurnaroundHeadLockRgba(animFrame, base, 0.58, 1)
		const headPx = getPx(locked, 14, 12)
		assert.equal(headPx[0], 242)
		assert.equal(headPx[1], 206)
	})

	it('scales uniform body-spine rows and VFX strips cleanly', () => {
		const f1 = makeEmptyRgba(29, 38)
		for (let y = 10; y <= 30; y++) {
			for (let x = 11; x <= 17; x++) setPx(f1, x, y, [180, 120, 80, 255])
		}
		const scaledRow = scaleRowUniformToHeightRgba([f1, f1], 29, 38, 20, [14, 34])
		assert.equal(scaledRow.length, 2)
		assert.ok(scaledRow[0]!.width >= 29)

		const strip = makeEmptyRgba(58, 38)
		for (let y = 10; y <= 30; y++) {
			for (let x = 11; x <= 17; x++) {
				setPx(strip, x, y, [180, 120, 80, 255])
				setPx(strip, x + 29, y, [180, 120, 80, 255])
			}
		}
		const vfx = scaleVfxStripUniformRgba(strip, [0, 29, 58], 29, 38, [8, 8, 20, 32], 1.0)
		assert.equal(vfx.length, 2)
		assert.ok(vfx[0]!.width >= 29)
	})

	it('performs source-guided OKLab recolor only on pixels that differ between parent & variant templates', () => {
		// Parent generated building: red roof (top half) + warm cream walls (bottom half)
		const parentGen = makeFilledBuffer(16, 16, [218, 200, 172, 255])
		for (let y = 0; y < 8; y++) {
			for (let x = 0; x < 16; x++) setPx(parentGen, x, y, [196, 80, 64, 255])
		}
		const parentSrc = makeFilledBuffer(16, 16, [210, 194, 168, 255])
		const variantSrc = makeFilledBuffer(16, 16, [210, 194, 168, 255])
		// Top half (roof) changes from red -> blue in template; bottom half (walls) stays identical
		for (let y = 0; y < 8; y++) {
			for (let x = 0; x < 16; x++) {
				setPx(parentSrc, x, y, [180, 70, 60, 255])
				setPx(variantSrc, x, y, [60, 110, 195, 255])
			}
		}
		const params = getDefaultWorldParams(WORLD_CATALOG_BY_ID['structures--shop-blue']!, null)
		const recolored = deriveSourceGuidedRecolorRgba(
			parentGen,
			parentSrc,
			variantSrc,
			params,
			DEFAULT_COZY_16_STYLE_BIBLE,
			'water'
		)
		const roofPx = getPx(recolored, 8, 3)
		const wallPx = getPx(recolored, 8, 12)
		// Walls must stay bit-identical to parentGen
		assert.deepEqual(wallPx, [218, 200, 172, 255])
		// Roof must shift away from red
		assert.notDeepEqual(roofPx, [196, 80, 64, 255])
	})

	it('strips enclosed interior chroma-key pockets (Market Stall window, Well arch, Fence ring) without touching wood frame', () => {
		// 32x32 wood frame enclosing a magenta + shaded-pink interior hole on a #ff00ff background
		const buf = makeFilledBuffer(32, 32, [255, 0, 255, 255])
		for (let y = 4; y < 28; y++) {
			for (let x = 4; x < 28; x++) {
				const isFrame = x < 9 || x >= 23 || y < 9 || y >= 23
				if (isFrame) {
					setPx(buf, x, y, [142, 88, 52, 255])
				} else {
					// Top half of enclosed window is slightly shaded pink (#f05ca8), bottom is #ff00ff
					setPx(buf, x, y, y < 16 ? [240, 92, 168, 255] : [255, 0, 255, 255])
				}
			}
		}
		const cut = removeBackgroundRgba(buf, [255, 0, 255], 0.14, 'binary', 1, true)
		// Exterior background cleared
		assert.equal(getPx(cut, 0, 0)[3], 0)
		// Enclosed pure magenta hole cleared
		assert.equal(getPx(cut, 16, 19)[3], 0)
		// Enclosed shaded pink pocket (like under Well eaves / Market Stall counter) cleared
		assert.equal(getPx(cut, 16, 12)[3], 0)
		// Wooden frame remains 100% opaque
		assert.equal(getPx(cut, 6, 16)[3], 255)
	})
})

describe('Deterministic Sprite World QA & Ranking', () => {
	it('computes high seam score on uniform tile and flags bad eyes / overlay leaks', () => {
		const uniform = makeFilledBuffer(16, 16, [110, 160, 70, 255])
		assert.ok(computeSeamScoreRgba(uniform) > 0.99)

		// Front view with symmetric dark 2px eyes on light skin
		const goodFace = makeEmptyRgba(29, 38)
		for (let y = 8; y <= 32; y++) {
			for (let x = 9; x <= 19; x++) setPx(goodFace, x, y, [240, 205, 175, 255])
		}
		// Left & right eyes
		setPx(goodFace, 12, 16, [25, 20, 25, 255])
		setPx(goodFace, 12, 17, [25, 20, 25, 255])
		setPx(goodFace, 16, 16, [25, 20, 25, 255])
		setPx(goodFace, 16, 17, [25, 20, 25, 255])
		const goodFindings = evaluateCharacterEyesQaRgba(goodFace)
		assert.equal(goodFindings.filter(([lvl]) => lvl === 'fail').length, 0)

		// Overlay check: solid dark windmill canvas should fail
		const solidDark = makeFilledBuffer(102, 102, [20, 20, 25, 255])
		const badOverlay = evaluateOverlayQaRgba(solidDark, 'village--mill-sails')
		assert.ok(badOverlay.length > 0)

		// Temporal QA on identical stable frames passes cleanly
		const { findings, metrics } = evaluateAnimationTemporalQaRgba([[goodFace, goodFace]], {
			rowAnchors: [goodFace],
			checkChurn: true
		})
		assert.equal(findings.filter(([l]) => l === 'fail').length, 0)
		assert.equal(metrics.temporalDriftPx, 0)

		// QA ranking & retry trigger
		const qaOk = {
			status: 'ok' as const,
			offPaletteRatio: 0.05,
			semiTransparentPixels: 0,
			notes: []
		}
		const qaFail = {
			status: 'fail' as const,
			offPaletteRatio: 0.4,
			semiTransparentPixels: 12,
			notes: ['Spine drift too high']
		}
		assert.equal(qaNeedsRetry(qaOk), null)
		assert.ok(qaNeedsRetry(qaFail))
		assert.equal(isQaBetter(qaOk, qaFail), true)
	})

	it('clamps ballooning action frames, strips stray floor lines & flags scale jumps in QA', () => {
		const drawChar = (w: number, h: number, bodyW: number, bodyH: number, footY: number) => {
			const buf = makeEmptyRgba(w, h)
			const x0 = Math.floor((w - bodyW) / 2)
			const y0 = footY - bodyH + 1
			for (let y = Math.max(0, y0); y <= Math.min(h - 1, footY); y++) {
				for (let x = Math.max(0, x0); x < Math.min(w, x0 + bodyW); x++) {
					setPx(buf, x, y, [180, 110, 75, 255])
				}
			}
			return buf
		}

		// 3 HD cells: two normal 80px-tall bodies and one 120px (1.5x) ballooned axe frame
		const hdNormal1 = drawChar(196, 180, 48, 80, 150)
		const hdNormal2 = drawChar(196, 180, 48, 82, 150)
		const hdGiant = drawChar(196, 180, 72, 120, 155)
		const scaled = scaleRowUniformToHeightRgba(
			[hdNormal1, hdNormal2, hdGiant],
			49,
			45,
			20,
			[24, 33],
			1.0,
			true
		)
		const h0 = computeBodySpineAndFoot(scaled[0]!).coreHeight
		const hGiant = computeBodySpineAndFoot(scaled[2]!).coreHeight
		// Giant 1.5x frame must be soft-clamped within <= 12% of the normal frames
		assert.ok(
			hGiant / Math.max(1, h0) <= 1.12,
			`expected giant frame clamped near normal height, got ${hGiant} vs ${h0}`
		)

		// Stray full-width floor line under feet in 49x45 cell is stripped while boots remain
		const withFloor = drawChar(49, 45, 10, 20, 33)
		for (let x = 2; x <= 46; x++) setPx(withFloor, x, 34, [40, 32, 28, 255])
		const cleaned = stripStrayFloorLineRgba(withFloor)
		assert.equal(getPx(cleaned, 4, 34)[3], 0)
		assert.equal(getPx(cleaned, 44, 34)[3], 0)
		assert.equal(getPx(cleaned, 24, 33)[3], 255)

		// Temporal QA flags both severe inter-frame scale jump + turnaround inflation + stray floor line
		const turnAnchor = drawChar(29, 38, 10, 20, 35)
		const inflatedFrame = drawChar(49, 45, 14, 28, 33)
		const normalFrame = drawChar(49, 45, 10, 20, 33)
		const { findings } = evaluateAnimationTemporalQaRgba(
			[[normalFrame, inflatedFrame, inflatedFrame, inflatedFrame, withFloor]],
			{ rowAnchors: [turnAnchor], isAction: true, checkChurn: false }
		)
		assert.ok(findings.some(([lvl, msg]) => lvl === 'fail' && msg.includes('scale jump')))
		assert.ok(findings.some(([lvl, msg]) => lvl === 'fail' && msg.includes('inflated')))
		assert.ok(findings.some(([, msg]) => msg.includes('floor-line')))

		// Axe action prompt enforces strict 1:1 scale & zero ground lines
		const axePrompt = composeWorldPrompt({
			item: WORLD_CATALOG_BY_ID['player--axe-down']!,
			subId: null,
			bible: DEFAULT_COZY_16_STYLE_BIBLE,
			worldLore: 'Sunmill Provençal Atelier',
			chromaHex: '#ff00ff',
			mode: 'fresh',
			guideMode: 'silhouette',
			hasGuideImg: true,
			hasScaleStage: true
		})
		assert.ok(axePrompt.includes('ACTION SCALE & GROUND LOCK'))
	})
})

describe('Guide Geometry, Prompt Composer, Persistence & Cloverpatch ZIP Export', () => {
	it('computes grid geometry, soft silhouettes & prompts with shop open-window rule', () => {
		const shop = WORLD_CATALOG_BY_ID['structures--shop']!
		const geom = computeWorldGridGeometry(shop, null, 'blueprint')
		assert.equal(geom.mode, 'single')
		assert.equal(geom.w, shop.width)

		const prompt = composeWorldPrompt({
			item: shop,
			subId: null,
			bible: DEFAULT_COZY_16_STYLE_BIBLE,
			worldLore: 'Sunlit Provençal copper village',
			chromaHex: '#ff00ff',
			mode: 'fresh',
			guideMode: 'blueprint',
			hasGuideImg: true,
			hasScaleStage: true
		})
		assert.ok(prompt.includes('OPEN COUNTER WINDOW'))
		assert.ok(prompt.includes('Sunlit Provençal copper village'))
		assert.ok(prompt.includes('#FF00FF'))

		const sample = makeFilledBuffer(12, 12, [180, 120, 90, 255])
		const sil = toSoftSilhouetteRgba(sample)
		assert.equal(sil.width, 12)
		assert.equal(sil.height, 12)
	})

	it('serializes/hydrates world metadata and packages Cloverpatch ZIP with pack.json', () => {
		const states = createDefaultAssetStates()
		states['structures--cabin'] = {
			...createInitialAssetSlotState(WORLD_CATALOG_BY_ID['structures--cabin']!),
			approved: true,
			status: 'approved',
			hasProcessed: true
		}
		const snap = serializeWorldMeta({
			packName: 'Atelier Village',
			worldLore: 'Warm copper dusk',
			activeTab: 'catalog',
			defaultGuideMode: 'blueprint',
			moodboardAfterHeroes: 'non_conflicting',
			autoRetryQa: true,
			batchConcurrency: 3,
			selectedAssetId: 'structures--cabin',
			selectedSubId: null,
			grassTheme: {
				grassHex: '#6ca244',
				grassDarkHex: '#4f7d32',
				grassLightHex: '#86be5c',
				borderHex: '#375822',
				shadowHex: '#161c22',
				hasGrassPatch64: true
			},
			assetStates: states
		})
		const hydrated = hydrateWorldMeta(snap)
		assert.ok(hydrated)
		assert.equal(hydrated.packName, 'Atelier Village')
		assert.equal(hydrated.assetStates['structures--cabin']?.approved, true)

		const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
		const { zipBytes, manifest, fileCount } = buildCloverpatchPackZip({
			packName: 'Atelier Village',
			worldLore: 'Warm copper dusk',
			styleBible: DEFAULT_COZY_16_STYLE_BIBLE,
			grassTheme: snap.grassTheme,
			assetStates: states,
			outputsByRelPath: {
				'tiles/meadow.png': fakePng,
				'structures/cabin.png': fakePng
			},
			includeFallback: false
		})
		assert.equal(fileCount, 2)
		assert.equal(manifest.generatedCount, 2)
		assert.equal(manifest.totalCount, 97)
		assert.equal(manifest.hasGrassPatch64, true)

		const unzipped = unzipSync(zipBytes)
		assert.ok(unzipped['pack.json'])
		assert.ok(unzipped['tiles/meadow.png'])
		assert.ok(unzipped['structures/cabin.png'])
		const parsed = JSON.parse(strFromU8(unzipped['pack.json']!))
		assert.equal(parsed.name, 'Atelier Village')
		assert.equal(parsed.grassHex, '#6ca244')
	})

	it('ships all 97 first-party Sunmill template PNGs on disk with zero legacy template-cloverpatch files', () => {
		const sunmillRoot = path.resolve('public/sprite-forge/template-sunmill')
		const legacyRoot = path.resolve('public/sprite-forge/template-cloverpatch')
		assert.equal(
			fs.existsSync(legacyRoot),
			false,
			'Legacy third-party public/sprite-forge/template-cloverpatch must not exist'
		)
		assert.equal(fs.existsSync(sunmillRoot), true, 'Missing public/sprite-forge/template-sunmill')

		const pngSig = [137, 80, 78, 71, 13, 10, 26, 10]
		for (const key of ASSET_KEYS) {
			const filePath = path.join(sunmillRoot, `${key}.png`)
			assert.equal(fs.existsSync(filePath), true, `Missing Sunmill template PNG: ${key}.png`)
			const bytes = fs.readFileSync(filePath)
			for (let i = 0; i < pngSig.length; i++) {
				assert.equal(bytes[i], pngSig[i], `Invalid PNG signature for ${key}.png`)
			}
			const w = bytes.readUInt32BE(16)
			const h = bytes.readUInt32BE(20)
			assert.ok(w > 0 && h > 0, `Invalid PNG dimensions for ${key}.png: ${w}x${h}`)
		}
	})

	it('isolates Paint into a dedicated sprite document with transactional Validate / Discard back to Sprite Forge', () => {
		const userDoc = createBlankDocument('Untitled Artwork', '16:9', '1K', '#f9f6f1')
		userDoc.width = 1344
		userDoc.height = 756
		userDoc.layers = [
			{
				id: 'user-moodboard-1',
				name: 'Moodboard Sheet',
				kind: 'raster',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				x: 0,
				y: 0,
				width: 1344,
				height: 756,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: 0,
				srcDataUrl:
					'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {}
			}
		]
		userDoc.selectedLayerId = 'user-moodboard-1'

		const origCabinUrl =
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
		const { doc: spriteDoc1, layerId: layerId1 } = createIsolatedSpriteDocument({
			label: 'Homestead Cabin',
			width: 83,
			height: 103,
			dataUrl: origCabinUrl,
			styleBible: DEFAULT_COZY_16_STYLE_BIBLE,
			pixelSpec: {
				rawSrcDataUrl: origCabinUrl,
				chromaKeyHex: '#ff00ff',
				spriteForgeCardId: 'structures--cabin',
				frameW: 83,
				frameH: 103,
				anchorX: 41,
				anchorY: 101,
				previewMode: 'static',
				previewFps: 6,
				params: { ...createDefaultPixelParams('pixel-16-cozy'), targetW: 83, targetH: 103 }
			}
		})

		// 1. Opening Paint appends an isolated 83x103 transparent pixel-art doc without touching userDoc
		const docsOpen1 = applyOpenSpriteEditDoc([userDoc], null, spriteDoc1)
		assert.equal(docsOpen1.length, 2)
		const untouchedUser = docsOpen1.find((d) => d.id === userDoc.id)!
		assert.equal(untouchedUser.width, 1344)
		assert.equal(untouchedUser.height, 756)
		assert.equal(untouchedUser.layers.length, 1)
		assert.equal(untouchedUser.layers[0]!.id, 'user-moodboard-1')

		assert.equal(spriteDoc1.width, 83)
		assert.equal(spriteDoc1.height, 103)
		assert.equal(spriteDoc1.pixelArtMode, true)
		assert.equal(spriteDoc1.backgroundColor, 'transparent')
		assert.equal(spriteDoc1.layers.length, 1)
		assert.equal(spriteDoc1.selectedLayerId, layerId1)
		assert.equal(spriteDoc1.layers[0]!.x, 0)
		assert.equal(spriteDoc1.layers[0]!.y, 0)

		const session1: SpriteEditSession = {
			docId: spriteDoc1.id,
			layerId: layerId1,
			itemId: 'structures--cabin',
			subId: null,
			label: 'Homestead Cabin',
			width: 83,
			height: 103,
			returnDocId: userDoc.id,
			returnWorkspaceMode: 'generate',
			returnGenerateStageMode: 'pixel',
			returnForgeTab: 'heroes',
			mode: 'paint'
		}

		// 2. Opening a second sprite while a prior session is open replaces only the ephemeral doc
		const { doc: spriteDoc2 } = createIsolatedSpriteDocument({
			label: 'Farm Barn',
			width: 125,
			height: 113,
			dataUrl: origCabinUrl,
			pixelSpec: spriteDoc1.layers[0]!.pixelSpec!
		})
		const docsOpen2 = applyOpenSpriteEditDoc(docsOpen1, session1, spriteDoc2)
		assert.equal(docsOpen2.length, 2)
		assert.equal(
			docsOpen2.some((d) => d.id === spriteDoc1.id),
			false
		)
		assert.equal(
			docsOpen2.some((d) => d.id === userDoc.id),
			true
		)

		// 3. Closing (Validate or Discard) removes only the ephemeral doc and restores userDoc cleanly
		const closed = applyCloseSpriteEditDoc(docsOpen2, {
			docId: spriteDoc2.id,
			returnDocId: userDoc.id
		})
		assert.equal(closed.documents.length, 1)
		assert.equal(closed.restoredDoc.id, userDoc.id)
		assert.equal(closed.restoredDoc.layers.length, 1)

		// 4. Verify UI & store wiring contracts for transactional Validate / Discard commit bar
		const storeSrc = fs.readFileSync(path.resolve('src/store/spriteWorldStore.ts'), 'utf8')
		const viewportSrc = fs.readFileSync(path.resolve('src/components/studio/Viewport.tsx'), 'utf8')
		const optsSrc = fs.readFileSync(
			path.resolve('src/components/studio/options/PixelPencilOptions.tsx'),
			'utf8'
		)
		assert.ok(storeSrc.includes('commitSpriteEditSession'))
		assert.ok(storeSrc.includes('discardSpriteEditSession'))
		assert.ok(storeSrc.includes('if (session && doc.id === session.docId) return'))
		assert.ok(viewportSrc.includes('Sprite Forge Edit Session'))
		assert.ok(optsSrc.includes('isIsolatedSpriteEdit'))
	})
})
