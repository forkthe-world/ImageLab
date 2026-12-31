// Editorial & Print Publishing Milestone 1 Unit Tests
// ---------------------------------------------------
// Description: Verifies physical unit math & rulers (px/mm/cm/in/pt), Facing Spreads layout &
// zero-drift artwork reflow (insert/reorder/delete), Master Page behind/above inheritance with
// dynamic {{page}}/{{page2}}/{{total}} tokens & Ctrl+Shift+Click local overrides, mirrored
// inside/outside margins + bleed/column/baseline grids, .ilb v1.10 ZIP round-trip, delta history
// undo/redo, and the 'pages' dock / 'editorial' workspace preset.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { createDockPreset, isDockPanelId } from '../dockLayout'
import { createCustomDocument } from '../documentFactory'
import {
	arrangeEditorialPages,
	computePageGridGeometry,
	computePageNumberForIndex,
	computePhysicalRulerStep,
	createDefaultMasterPage,
	createDefaultPrintSettings,
	deleteEditorialPage,
	formatPhysicalMeasure,
	insertEditorialPages,
	mmToPx,
	overrideMasterLayerOnPage,
	ptToPx,
	pxToMm,
	pxToPt,
	reorderEditorialPage,
	resolveAllDocumentMasterLayers,
	resolveEditorialTokens,
	resolvePageMasterLayers,
	type MasterLayer,
	type RulerUnit
} from '../editorial'
import { applyHistoryDelta, computeHistoryDelta, snapshotFromDoc } from '../historyDelta'
import { makeId } from '../id'
import type { Layer } from '../types'

const TINY_PNG =
	'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function makeFourPageFacingDoc() {
	const doc = createCustomDocument({
		name: 'Atelier Zine',
		width: 1200,
		height: 1600,
		dpi: 300,
		backgroundColor: '#f9f6f1'
	})
	doc.printSettings = createDefaultPrintSettings({
		facingPages: true,
		rulerUnit: 'mm',
		bleedMm: { top: 3, bottom: 3, inside: 3, outside: 3 },
		defaultMarginsMm: { top: 15, bottom: 18, inside: 20, outside: 12 },
		defaultColumns: 3,
		defaultColumnGutterMm: 5,
		baselineGrid: { enabled: true, startMm: 15, incrementPt: 12, relativeTo: 'page' }
	})
	const master = createDefaultMasterPage(doc, { facing: true, includeStarterFolio: true })
	// Add a 'behind' raster watermark layer on the right side of the master to verify asset round-trip & placement split
	const bgWatermark: MasterLayer = {
		id: 'ml-watermark',
		name: 'Paper Watermark',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 0.25,
		blendMode: 'multiply',
		x: doc.width + 120,
		y: 200,
		width: 300,
		height: 300,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		srcDataUrl: TINY_PNG,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {},
		masterPlacement: 'behind'
	}
	master.layers.push(bgWatermark)
	doc.masterPages = [master]

	const rawPages = Array.from({ length: 4 }, (_, i) => ({
		id: `page-${i + 1}`,
		name: `Page ${i + 1}`,
		x: 0,
		y: 0,
		width: doc.width,
		height: doc.height,
		backgroundColor: doc.backgroundColor,
		masterPageId: i === 0 ? null : master.id
	}))
	const arranged = arrangeEditorialPages(doc, { facingPages: true, pagesOverride: rawPages })
	doc.artboards = arranged.artboards
	doc.activeArtboardId = arranged.artboards[0]!.id
	return { doc, master }
}

test('M1 Units & Physical Rulers: exact mm/pt round-trips & readable ticks across px/mm/cm/in/pt', () => {
	assert.ok(Math.abs(pxToMm(mmToPx(25.4, 300), 300) - 25.4) < 1e-6)
	assert.ok(Math.abs(mmToPx(25.4, 300) - 300) < 1e-6)
	assert.ok(Math.abs(pxToPt(ptToPx(12, 300), 300) - 12) < 1e-6)
	assert.ok(Math.abs(ptToPx(12, 300) - 50) < 1e-6, '12 pt at 300 DPI must equal exact 50 px')

	assert.equal(formatPhysicalMeasure(300, 'in', 300), '1 in')
	assert.equal(formatPhysicalMeasure(300, 'mm', 300), '25.4 mm')
	assert.equal(formatPhysicalMeasure(50, 'pt', 300), '12 pt')

	const units: RulerUnit[] = ['px', 'mm', 'cm', 'in', 'pt']
	for (const unit of units) {
		for (const zoom of [0.25, 1, 4]) {
			const step = computePhysicalRulerStep(zoom, unit, 300, 80)
			assert.ok(step.majorPx > 0 && step.majorUnits > 0)
			assert.ok(step.subdivisions >= 2)
		}
	}
})

test('M1 Facing Spreads: recto cover + flush L/R spreads, insert/reorder/delete preserve owned layer offsets with zero drift', () => {
	const { doc } = makeFourPageFacingDoc()
	const pages = doc.artboards!
	assert.equal(pages.length, 4)

	// Page 1: solo recto on right (x = W, y = 0)
	assert.equal(pages[0]!.pageSide, 'right')
	assert.equal(pages[0]!.x, 1200)
	assert.equal(pages[0]!.y, 0)

	// Pages 2–3: flush facing spread sharing spine at x = 1200
	assert.equal(pages[1]!.pageSide, 'left')
	assert.equal(pages[2]!.pageSide, 'right')
	assert.equal(pages[1]!.spreadId, pages[2]!.spreadId)
	assert.equal(pages[1]!.x, 0)
	assert.equal(pages[2]!.x, 1200)
	assert.equal(pages[1]!.y, pages[2]!.y)
	assert.ok(pages[1]!.y > 1600, 'Spread 2 sits cleanly below Cover with bleed/gap clearance')

	// Page 4: verso left page on spread 3
	assert.equal(pages[3]!.pageSide, 'left')
	assert.equal(pages[3]!.x, 0)

	// Place a layer inside Page 3 at local offset (+150, +240)
	const p3Before = pages[2]!
	const layerOnP3: Layer = {
		id: makeId('layer'),
		name: 'Hero Photo',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: p3Before.x + 150,
		y: p3Before.y + 240,
		width: 400,
		height: 300,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		srcDataUrl: TINY_PNG,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
	doc.layers = [layerOnP3]

	// 1. Insert a 2-page spread after Page 1 -> Page 3 shifts down one spread row, layer follows with 0 drift!
	const inserted = insertEditorialPages(doc, { count: 2, afterPageId: 'page-1' })
	assert.equal(inserted.artboards.length, 6)
	const p3AfterInsert = inserted.artboards.find((p) => p.id === 'page-3')!
	const movedLayer1 = inserted.layers.find((l) => l.id === layerOnP3.id)!
	assert.equal(movedLayer1.x - p3AfterInsert.x, 150)
	assert.equal(movedLayer1.y - p3AfterInsert.y, 240)

	// 2. Reorder Page 3 -> index 1 (becomes Page 2 on the left side!) -> layer follows from right to left with 0 drift!
	const docWith6 = { ...doc, artboards: inserted.artboards, layers: inserted.layers }
	const reordered = reorderEditorialPage(docWith6, 'page-3', 1)
	const p3NowLeft = reordered.artboards[1]!
	assert.equal(p3NowLeft.id, 'page-3')
	assert.equal(p3NowLeft.pageSide, 'left')
	const movedLayer2 = reordered.layers.find((l) => l.id === layerOnP3.id)!
	assert.equal(movedLayer2.x - p3NowLeft.x, 150)
	assert.equal(movedLayer2.y - p3NowLeft.y, 240)

	// 3. Delete Page 3 -> deletes its owned layer cleanly and reflows back to 5 pages
	const docReordered = { ...docWith6, artboards: reordered.artboards, layers: reordered.layers }
	const deleted = deleteEditorialPage(docReordered, 'page-3', true)
	assert.equal(deleted.artboards.length, 5)
	assert.equal(
		deleted.layers.some((l) => l.id === layerOnP3.id),
		false
	)
})

test('M1 Master Pages: behind/above inheritance, dynamic {{page2}}/{{total}} tokens & Ctrl+Shift+Click local override', () => {
	const { doc, master } = makeFourPageFacingDoc()

	// Token substitution check
	const info3 = computePageNumberForIndex(doc, 2)
	assert.equal(info3.number, 3)
	assert.equal(info3.padded2, '03')
	assert.equal(
		resolveEditorialTokens('{{docName}} · {{page2}} / {{total}}', info3, doc.name, 'Page 3'),
		'Atelier Zine · 03 / 4'
	)

	// Page 1 has masterPageId = null (clean cover)
	const resP1 = resolvePageMasterLayers(doc, doc.artboards![0]!, 0)
	assert.equal(resP1.behind.length, 0)
	assert.equal(resP1.above.length, 0)

	// Page 2 (left verso) inherits left-half header + folio ('02') in `above`, and does NOT inherit right-half watermark
	const resP2 = resolvePageMasterLayers(doc, doc.artboards![1]!, 1)
	assert.equal(resP2.behind.length, 0)
	assert.ok(resP2.above.some((l) => l.textStyle?.text === '02'))
	assert.ok(resP2.above.some((l) => l.textStyle?.text === 'Atelier Zine'))

	// Page 3 (right recto) inherits right-half folio ('03') in `above` AND right-half watermark in `behind`
	const resP3 = resolvePageMasterLayers(doc, doc.artboards![2]!, 2)
	assert.equal(resP3.behind.length, 1)
	assert.equal(resP3.behind[0]!.name, 'Paper Watermark')
	assert.ok(resP3.above.some((l) => l.textStyle?.text === '03'))

	// Document-wide resolver aggregates cleanly
	const all = resolveAllDocumentMasterLayers(doc)
	assert.ok(all.behind.length >= 1 && all.above.length >= 4)

	// Ctrl+Shift+Click local override detaches watermark ONLY on Page 3
	const overridden = overrideMasterLayerOnPage(doc, 'page-3', 'ml-watermark')
	assert.ok(overridden.createdLayer)
	assert.equal(overridden.createdLayer.locked, false)
	assert.equal(overridden.createdLayer.x, doc.artboards![2]!.x + 120)
	const updatedDoc = { ...doc, artboards: overridden.artboards, layers: overridden.layers }
	const resP3After = resolvePageMasterLayers(updatedDoc, updatedDoc.artboards![2]!, 2)
	assert.equal(
		resP3After.behind.length,
		0,
		'Overridden master item no longer double-renders on Page 3'
	)
	assert.equal(
		master.layers.some((l) => l.id === 'ml-watermark'),
		true,
		'Master itself stays untouched'
	)
})

test('M1 Page Grid Geometry: mirrored inside/outside margins, spine-clean bleed, columns & baseline grid', () => {
	const { doc, master } = makeFourPageFacingDoc()
	const ps = doc.printSettings!
	const leftPage = doc.artboards![1]! // verso (x = 0)
	const rightPage = doc.artboards![2]! // recto (x = 1200)

	const gLeft = computePageGridGeometry(leftPage, ps, 300, master)
	const gRight = computePageGridGeometry(rightPage, ps, 300, master)

	// Facing inside (20mm) vs outside (12mm) margins mirror cleanly across the spine!
	const expectedOutPx = mmToPx(12, 300)
	const expectedInPx = mmToPx(20, 300)
	assert.ok(Math.abs(gLeft.marginRect.x - (leftPage.x + expectedOutPx)) < 0.5)
	assert.ok(Math.abs(gRight.marginRect.x - (rightPage.x + expectedInPx)) < 0.5)

	// Facing bleed suppresses inner spine overlap cleanly while keeping outer/top/bottom 3mm bleed
	const expectedBleedPx = mmToPx(3, 300)
	assert.ok(Math.abs(gLeft.bleedRect.x - (leftPage.x - expectedBleedPx)) < 0.5)
	assert.ok(
		Math.abs(gLeft.bleedRect.x + gLeft.bleedRect.width - (leftPage.x + leftPage.width)) < 0.5
	)
	assert.ok(Math.abs(gRight.bleedRect.x - rightPage.x) < 0.5)
	assert.ok(
		Math.abs(
			gRight.bleedRect.x +
				gRight.bleedRect.width -
				(rightPage.x + rightPage.width + expectedBleedPx)
		) < 0.5
	)

	// 3 columns & 12pt baseline grid (50px steps at 300 DPI)
	assert.equal(gLeft.columnRects.length, 3)
	// Updating doc.printSettings.defaultColumns must propagate to A-Master-assigned pages without being shadowed
	const gLeftUpdated = computePageGridGeometry(leftPage, { ...ps, defaultColumns: 4 }, 300, master)
	assert.equal(gLeftUpdated.columnRects.length, 4)
	assert.ok(gLeft.baselineYs.length > 20)
	assert.ok(Math.abs(gLeft.baselineYs[1]! - gLeft.baselineYs[0]! - 50) < 0.5)
})

test('M1 Persistence & Dock: .ilb v1.10 ZIP round-trip, delta history undo/redo & Editorial dock preset', async () => {
	const { doc } = makeFourPageFacingDoc()

	// 1. .ilb ZIP round-trip preserves dpi, printSettings, masterPages (incl. embedded asset!), and artboards
	const zipBytes = await saveProjectContainer(doc)
	const loaded = await loadProjectContainer(zipBytes)
	assert.equal(loaded.dpi, 300)
	assert.equal(loaded.printSettings?.facingPages, true)
	assert.equal(loaded.printSettings?.rulerUnit, 'mm')
	assert.equal(loaded.printSettings?.bleedMm.outside, 3)
	assert.equal(loaded.artboards?.length, 4)
	assert.equal(loaded.masterPages?.length, 1)
	const reloadedWm = loaded.masterPages?.[0]?.layers.find((l) => l.id === 'ml-watermark')
	assert.ok(reloadedWm?.srcDataUrl?.startsWith('data:image/png;base64,'))

	// 2. Sparse delta history round-trips printSettings & masterPages losslessly
	const snapBefore = snapshotFromDoc(doc)
	const modifiedDoc = {
		...doc,
		printSettings: { ...doc.printSettings!, rulerUnit: 'in' as const },
		masterPages: []
	}
	const snapAfter = snapshotFromDoc(modifiedDoc)
	const fwd = computeHistoryDelta(snapBefore, snapAfter)
	const bwd = computeHistoryDelta(snapAfter, snapBefore)
	const appliedFwd = applyHistoryDelta(snapBefore, fwd)
	assert.equal(appliedFwd.printSettings?.rulerUnit, 'in')
	assert.equal(appliedFwd.masterPages?.length, 0)
	const appliedBwd = applyHistoryDelta(appliedFwd, bwd)
	assert.equal(appliedBwd.printSettings?.rulerUnit, 'mm')
	assert.equal(appliedBwd.masterPages?.length, 1)

	// 3. Dock layout registry supports 'pages' panel & 'editorial' preset cleanly
	assert.equal(isDockPanelId('pages'), true)
	const editorialPreset = createDockPreset('editorial')
	assert.equal(editorialPreset.preset, 'editorial')
	assert.equal(editorialPreset.left.groups[0]?.tabs.includes('pages'), true)
})
