// Unit Tests — Export Studio M1 (Presets, Recipes, Filename Tokens & Scoped Isolation)
// ------------------------------------------------------------------------------------
// Description: Verifies Export Studio M1 pure engines without browser DOM: 6 built-in craft
// presets, custom preset CRUD, sticky last-used persistence, `.ilb` container recipe round-trip,
// filename token expansion + deduplication, and scoped layer/selection isolation with FX padding.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { createBlankDocument, DEFAULT_ADJUSTMENTS } from '../demoProjects'
import {
	BUILTIN_EXPORT_PRESETS,
	buildDocExportRecipeExtensions,
	deduplicateExportFilenames,
	deleteCustomExportPreset,
	formatExportFilename,
	getAllExportPresets,
	loadCustomExportPresets,
	loadLastExportConfig,
	readDocExportRecipe,
	saveCustomExportPreset,
	saveLastExportConfig,
	type ExportPresetConfig
} from '../exportPresets'
import {
	buildScopedExportDocument,
	collectSelectedExportLayers,
	computeLayersUnionBounds,
	resolveQuickExportConfig
} from '../exportScope'
import type { CanvasSelection, Layer } from '../types'

function createMemoryStorage(): Storage {
	const map = new Map<string, string>()
	return {
		get length() {
			return map.size
		},
		clear() {
			map.clear()
		},
		getItem(key: string) {
			return map.has(key) ? map.get(key)! : null
		},
		key(index: number) {
			return [...map.keys()][index] ?? null
		},
		removeItem(key: string) {
			map.delete(key)
		},
		setItem(key: string, value: string) {
			map.set(key, String(value))
		}
	}
}

function makeTestLayer(overrides: Partial<Layer> & { id: string; name: string }): Layer {
	return {
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 0,
		y: 0,
		width: 100,
		height: 100,
		rotation: 0,
		scaleX: 1,
		scaleY: 1,
		zDepth: 0,
		maskMode: 'opacity',
		maskInverted: false,
		maskFeather: 0,
		perception: {},
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		...overrides
	}
}

test('Export Studio M1 — 6 built-in craft presets & custom preset CRUD', () => {
	assert.equal(BUILTIN_EXPORT_PRESETS.length, 6)
	const retina = BUILTIN_EXPORT_PRESETS.find((p) => p.id === 'preset-ui-retina-pack')
	assert.ok(retina)
	assert.equal(retina.config.multiOutputEnabled, true)
	assert.equal(retina.config.outputRows?.length, 3)

	const storage = createMemoryStorage()
	assert.equal(loadCustomExportPresets(storage).length, 0)
	assert.equal(getAllExportPresets(storage).length, 6)

	const sampleConfig: ExportPresetConfig = {
		target: 'image/webp',
		quality: 0.78,
		scale: 2,
		dpi: 144,
		transparentBg: true,
		trimTransparent: true,
		resampleMode: 'high',
		filenameTemplate: '{doc}-{w}x{h}'
	}

	const afterSave = saveCustomExportPreset('Portfolio Hero', sampleConfig, storage)
	assert.equal(afterSave.length, 1)
	assert.equal(afterSave[0]!.name, 'Portfolio Hero')
	assert.equal(afterSave[0]!.builtIn, false)
	assert.equal(getAllExportPresets(storage).length, 7)

	// Re-saving under the same name updates in place rather than duplicating
	const afterUpdate = saveCustomExportPreset(
		'portfolio hero',
		{ ...sampleConfig, quality: 0.91 },
		storage
	)
	assert.equal(afterUpdate.length, 1)
	assert.equal(afterUpdate[0]!.config.quality, 0.91)

	const afterDelete = deleteCustomExportPreset(afterUpdate[0]!.id, storage)
	assert.equal(afterDelete.length, 0)
	assert.equal(getAllExportPresets(storage).length, 6)
})

test('Export Studio M1 — sticky last-used config & .ilb embedded document recipe round-trip', async () => {
	const storage = createMemoryStorage()
	const cfg: ExportPresetConfig = {
		target: 'image/jpeg',
		quality: 0.84,
		scale: 1,
		dpi: 150,
		transparentBg: false,
		trimTransparent: false,
		resampleMode: 'high',
		filenameTemplate: '{doc}-{date}'
	}

	saveLastExportConfig(cfg, storage)
	const loaded = loadLastExportConfig(storage)
	assert.deepEqual(loaded, cfg)

	// Round-trip inside real .ilb ZIP container with SHA-256 verification
	const doc = {
		...createBlankDocument('Editorial Spec', '4:3', '1K'),
		width: 640,
		height: 480
	}
	const withRecipe = {
		...doc,
		extensions: buildDocExportRecipeExtensions(doc, cfg)
	}
	assert.deepEqual(readDocExportRecipe(withRecipe), cfg)
	assert.deepEqual(resolveQuickExportConfig(withRecipe), cfg)

	const ilbBytes = await saveProjectContainer(withRecipe)
	const reopened = await loadProjectContainer(ilbBytes)
	assert.deepEqual(readDocExportRecipe(reopened), cfg)

	// Clearing recipe removes the key cleanly
	const cleared = {
		...reopened,
		extensions: buildDocExportRecipeExtensions(reopened, null)
	}
	assert.equal(readDocExportRecipe(cleared), null)
})

test('Export Studio M1 — filename tokens formatting & batch deduplication', () => {
	const fixedDate = new Date(2026, 11, 30)
	const formatted = formatExportFilename('{doc}-p{page2}-{pageName}-{w}x{h}-{date}{scale}', {
		docName: 'Atelier Écru Cover!',
		pageNumber: 3,
		totalPages: 12,
		pageName: 'Chapitre 01',
		scale: 2,
		width: 1920,
		height: 1080,
		date: fixedDate
	})
	assert.equal(formatted, 'atelier_ecru_cover-p03-chapitre_01-1920x1080-2026-12-30@2x')

	// Suffix auto-appended when template omits {scale}/{suffix}
	const withSuffix = formatExportFilename('{doc}-asset', {
		docName: 'Icon Kit',
		suffix: '@3x',
		width: 96,
		height: 96
	})
	assert.equal(withSuffix, 'icon_kit-asset@3x')

	// Default pattern when template is blank
	const defaultMulti = formatExportFilename('', {
		docName: 'Zine',
		pageNumber: 2,
		totalPages: 8,
		scale: 2
	})
	assert.equal(defaultMulti, 'zine-p02@2x')

	// Deduplication prevents ZIP / Folder collisions
	const deduped = deduplicateExportFilenames([
		{ fileName: 'hero.png', bytes: new Uint8Array([1]) },
		{ fileName: 'hero.png', bytes: new Uint8Array([2]) },
		{ fileName: 'Hero.PNG', bytes: new Uint8Array([3]) },
		{ fileName: 'icon.svg', bytes: new Uint8Array([4]) }
	])
	assert.deepEqual(
		deduped.map((e) => e.fileName),
		['hero.png', 'hero-2.png', 'Hero-3.PNG', 'icon.svg']
	)
})

test('Export Studio M1 — scoped layer & selection document isolation (with FX pad & clipped layers)', () => {
	const base = {
		...createBlankDocument('Poster', '1:1', '1K', '#ffffff'),
		width: 1000,
		height: 800
	}
	const bg = makeTestLayer({ id: 'bg', name: 'Background', x: 0, y: 0, width: 1000, height: 800 })
	const badge = makeTestLayer({
		id: 'badge',
		name: 'Badge',
		x: 200,
		y: 150,
		width: 120,
		height: 80,
		effects: {
			enabled: true,
			blurRadius: 0,
			items: [
				{
					id: 'fx-ds',
					kind: 'drop-shadow',
					enabled: true,
					blendMode: 'multiply',
					opacity: 0.5,
					color: '#000000',
					useGlobalLight: false,
					angle: 120,
					distance: 10,
					spread: 0,
					size: 10,
					noise: 0
				}
			]
		}
	})
	const clippedTint = makeTestLayer({
		id: 'clip-tint',
		name: 'Badge Tint',
		x: 190,
		y: 140,
		width: 140,
		height: 100,
		clippedToBelow: true
	})
	const guide = makeTestLayer({
		id: 'ai-guide',
		name: 'AI Guide',
		x: 0,
		y: 0,
		width: 1000,
		height: 800,
		isAiGuide: true
	})

	const doc = { ...base, layers: [bg, badge, clippedTint, guide], selectedLayerId: 'badge' }

	// Selected layer pulls its clipped-above tint layer and excludes bg & AI guides
	const picked = collectSelectedExportLayers(doc, ['badge'])
	assert.deepEqual(
		picked.map((l) => l.id),
		['badge', 'clip-tint']
	)

	// Union bounds account for drop-shadow FX padding (> bare 140×100)
	const bounds = computeLayersUnionBounds(picked)
	assert.ok(bounds)
	assert.ok(bounds.width > 140)
	assert.ok(bounds.height > 100)

	// Scoped document shifts layers to origin and forces transparent canvas
	const scopedLayer = buildScopedExportDocument(doc, {
		scope: 'selected-layers',
		selectedLayerIds: ['badge']
	})
	assert.equal(scopedLayer.effectiveScope, 'selected-layers')
	assert.equal(scopedLayer.doc.backgroundColor, 'transparent')
	assert.equal(scopedLayer.doc.width, bounds.width)
	assert.equal(scopedLayer.doc.height, bounds.height)
	assert.equal(scopedLayer.doc.layers.length, 2)
	assert.equal(scopedLayer.doc.layers[0]!.x, badge.x - bounds.x)
	assert.equal(scopedLayer.doc.layers[0]!.y, badge.y - bounds.y)

	// Active selection scope crops cleanly & preserves ellipse shape metadata
	const sel: CanvasSelection = {
		x: 100,
		y: 50,
		width: 300,
		height: 200,
		shape: 'ellipse'
	}
	const scopedSel = buildScopedExportDocument(doc, {
		scope: 'selection',
		selection: sel
	})
	assert.equal(scopedSel.effectiveScope, 'selection')
	assert.equal(scopedSel.doc.width, 300)
	assert.equal(scopedSel.doc.height, 200)
	assert.equal(scopedSel.selectionShape, 'ellipse')
	assert.equal(
		scopedSel.doc.layers.some((l) => l.isAiGuide),
		false
	)
	assert.equal(scopedSel.doc.layers.find((l) => l.id === 'badge')?.x, 100)
	assert.equal(scopedSel.doc.layers.find((l) => l.id === 'badge')?.y, 100)
})
