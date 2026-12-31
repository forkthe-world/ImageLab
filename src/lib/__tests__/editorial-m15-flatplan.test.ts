// Editorial Milestone 1.5 — Chemin de Fer (Flatplan) & Blueprint Ghost Overlay Tests
// ----------------------------------------------------------------------------------
// Description: Verifies 128-page facing-spread wall construction ([X|01], [02|03], ..., [N|X]),
// signature/cahier (4/8/16) parity & 1-click padding, all 11 page & double-page-spread wireframe
// archetypes (including spine-spanning blocks w=2), zero-drift spread reordering, XML-safe SVG
// Chemin de Fer sheet export, and lossless .ilb v1.10 ZIP + delta history round-trip.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { createCustomDocument } from '../documentFactory'
import {
	arrangeEditorialPages,
	buildArchetypePagePatches,
	buildFlatplanSpreads,
	computeBlockArtRect,
	computeFlatplanMetrics,
	createDefaultPrintSettings,
	DEFAULT_FLATPLAN_SECTIONS,
	exportFlatplanSheetSvg,
	FLATPLAN_ARCHETYPES,
	MAX_DOCUMENT_PAGES,
	padDocumentToSignatureMultiple,
	reorderFlatplanSpreadInDoc
} from '../editorial'
import { applyHistoryDelta, computeHistoryDelta, snapshotFromDoc } from '../historyDelta'
import type { Layer } from '../types'

function makePublication(pageCount: number, signatureSize: 4 | 8 | 16 = 8) {
	const doc = createCustomDocument({
		name: 'Atelier Mag & Issue #04',
		width: 1200,
		height: 1600,
		dpi: 300,
		backgroundColor: '#f9f6f1'
	})
	doc.printSettings = createDefaultPrintSettings({
		facingPages: true,
		rulerUnit: 'mm',
		signatureSize,
		showFlatplanOverlay: true,
		flatplanOverlayOpacity: 0.34,
		sections: [...DEFAULT_FLATPLAN_SECTIONS]
	})
	const rawPages = Array.from({ length: pageCount }, (_, i) => ({
		id: `p-${i + 1}`,
		name: `Page ${i + 1}`,
		x: 0,
		y: 0,
		width: doc.width,
		height: doc.height,
		backgroundColor: doc.backgroundColor
	}))
	const arranged = arrangeEditorialPages(doc, { facingPages: true, pagesOverride: rawPages })
	doc.artboards = arranged.artboards
	doc.activeArtboardId = arranged.artboards[0]!.id
	return doc
}

test('M1.5 128-page support & Facing Spread Flatplan Wall ([X|01], [02|03], ..., [68|X])', () => {
	assert.equal(MAX_DOCUMENT_PAGES, 128)

	// 68-page magazine just like a full print issue
	const doc68 = makePublication(68, 16)
	const spreads = buildFlatplanSpreads(doc68)
	assert.equal(spreads.length, 35, '68 facing pages = [X|01] + 33 inner spreads + [68|X] = 35')
	assert.equal(spreads[0]!.left, null)
	assert.equal(spreads[0]!.right!.num.padded2, '01')
	assert.equal(spreads[1]!.left!.num.padded2, '02')
	assert.equal(spreads[1]!.right!.num.padded2, '03')
	assert.equal(spreads[34]!.left!.num.padded2, '68')
	assert.equal(spreads[34]!.right, null)
	assert.equal(spreads[0]!.signatureIndex, 1)
	assert.equal(spreads[0]!.isSignatureStart, true)

	// 128-page full book support
	const doc128 = makePublication(128, 16)
	const metrics128 = computeFlatplanMetrics(doc128)
	assert.equal(metrics128.totalPages, 128)
	assert.equal(metrics128.signatureCount, 8)
	assert.equal(metrics128.pagesNeededForSignature, 0)
})

test('M1.5 Signature / Cahier parity check & 1-click padDocumentToSignatureMultiple', () => {
	const doc = makePublication(10, 8)
	const m0 = computeFlatplanMetrics(doc)
	assert.equal(m0.totalPages, 10)
	assert.equal(m0.signatureSize, 8)
	assert.equal(m0.remainderPages, 2)
	assert.equal(m0.pagesNeededForSignature, 6)

	const padded = padDocumentToSignatureMultiple(doc)
	assert.equal(padded.addedCount, 6)
	assert.equal(padded.artboards.length, 16)

	const doc16 = { ...doc, artboards: padded.artboards, layers: padded.layers }
	const m1 = computeFlatplanMetrics(doc16)
	assert.equal(m1.pagesNeededForSignature, 0)
	assert.equal(m1.signatureCount, 2)

	// Second pad must be a clean no-op
	const paddedAgain = padDocumentToSignatureMultiple(doc16)
	assert.equal(paddedAgain.addedCount, 0)
})

test('M1.5 All 11 Archetype Stamps & Spine-Spanning Double-Page Bleed Geometry', () => {
	assert.equal(FLATPLAN_ARCHETYPES.length, 11)
	const doc = makePublication(8, 8)
	const spreads = buildFlatplanSpreads(doc)
	const sp1 = spreads[1]! // [02 | 03]
	assert.ok(sp1.left && sp1.right)

	// Every archetype stamps clean unique block IDs
	for (const arch of FLATPLAN_ARCHETYPES) {
		const patches = buildArchetypePagePatches(
			arch.id,
			sp1.left.page,
			arch.scope === 'spread' ? sp1.right.page : null
		)
		assert.ok(patches.length >= 1)
		if (arch.scope === 'spread') {
			assert.equal(patches.length, 2, `Spread stamp ${arch.id} must patch both facing pages`)
		}
		const ids = new Set(patches.flatMap((p) => (p.flatplan.blocks ?? []).map((b) => b.id)))
		const totalBlocks = patches.reduce((acc, p) => acc + (p.flatplan.blocks?.length ?? 0), 0)
		assert.equal(ids.size, totalBlocks, 'Block IDs must be globally unique')
	}

	// Verify Double-Page Bleed Spread block spans both pages exactly (2 * page.width)
	const dpsPatches = buildArchetypePagePatches('dps-full-bleed', sp1.left.page, sp1.right.page)
	const heroBlock = dpsPatches[0]!.flatplan.blocks!.find((b) => b.w > 1)
	assert.ok(heroBlock, 'dps-full-bleed must include a spine-spanning hero block (w=2)')
	const artRect = computeBlockArtRect(sp1.left.page, heroBlock!)
	assert.equal(artRect.x, sp1.left.page.x)
	assert.equal(artRect.y, sp1.left.page.y)
	assert.equal(artRect.width, sp1.left.page.width * 2)
	assert.equal(artRect.height, sp1.left.page.height)
})

test('M1.5 Zero-Drift Spread Reordering moves both pages & translates owned layers accurately', () => {
	const doc = makePublication(8, 8)
	const spreadsBefore = buildFlatplanSpreads(doc)
	// Spread 1 = [p-2 | p-3], Spread 2 = [p-4 | p-5]
	const p2 = spreadsBefore[1]!.left!.page
	const p4 = spreadsBefore[2]!.left!.page
	const p5 = spreadsBefore[2]!.right!.page

	const makeDummyLayer = (id: string, x: number, y: number): Layer => ({
		id,
		name: id,
		kind: 'text',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x,
		y,
		width: 240,
		height: 80,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	})

	// Place layers at known local offsets inside p-2, p-4, and p-5
	doc.layers = [
		makeDummyLayer('l-p2', p2.x + 111, p2.y + 222),
		makeDummyLayer('l-p4', p4.x + 150, p4.y + 300),
		makeDummyLayer('l-p5', p5.x + 80, p5.y + 420)
	]

	// Move Spread 2 ([p-4 | p-5]) into position 1 (before [p-2 | p-3])
	const moved = reorderFlatplanSpreadInDoc(doc, 2, 1)
	const movedById = new Map(moved.artboards.map((p) => [p.id, p]))
	assert.equal(moved.artboards[1]!.id, 'p-4')
	assert.equal(moved.artboards[2]!.id, 'p-5')
	assert.equal(moved.artboards[3]!.id, 'p-2')
	assert.equal(moved.artboards[4]!.id, 'p-3')

	const lP2 = moved.layers.find((l) => l.id === 'l-p2')!
	const lP4 = moved.layers.find((l) => l.id === 'l-p4')!
	const lP5 = moved.layers.find((l) => l.id === 'l-p5')!

	// Every layer must preserve its exact page-local (dx, dy) after reflow!
	assert.equal(lP2.x - movedById.get('p-2')!.x, 111)
	assert.equal(lP2.y - movedById.get('p-2')!.y, 222)
	assert.equal(lP4.x - movedById.get('p-4')!.x, 150)
	assert.equal(lP4.y - movedById.get('p-4')!.y, 300)
	assert.equal(lP5.x - movedById.get('p-5')!.x, 80)
	assert.equal(lP5.y - movedById.get('p-5')!.y, 420)
})

test('M1.5 Chemin de Fer SVG Export & Lossless .ilb v1.10 + History Delta Round-Trip', async () => {
	const doc = makePublication(8, 8)
	const p1 = doc.artboards![0]!
	const p2 = doc.artboards![1]!
	const p3 = doc.artboards![2]!

	const coverPatch = buildArchetypePagePatches('cover-masthead', p1)[0]!
	const dpsPatches = buildArchetypePagePatches('dps-full-bleed', p2, p3)
	p1.flatplan = {
		...coverPatch.flatplan,
		workingTitle: 'Cover & Masthead <Spring>',
		status: 'ready',
		notes: 'Copper foil over matte stock'
	}
	p2.flatplan = { ...dpsPatches[0]!.flatplan, status: 'review' }
	p3.flatplan = { ...dpsPatches[1]!.flatplan, status: 'draft' }

	// SVG Export sanity & XML escaping
	const svg = exportFlatplanSheetSvg(doc, { spreadsPerRow: 4 })
	assert.ok(svg.startsWith('<svg '))
	assert.ok(svg.endsWith('</svg>'))
	assert.ok(svg.includes('Atelier Mag &amp; Issue #04'), 'Title must be XML-escaped')
	assert.ok(svg.includes('DOUBLE-PAGE MAIN IMAGE'), 'Blueprint block labels must render in SVG')
	assert.ok(svg.includes('01') && svg.includes('08'), 'Folios must render in SVG')

	// Section metrics verify Zero-Purple palette & accurate counts
	const metrics = computeFlatplanMetrics(doc)
	assert.equal(metrics.byStatus.ready, 1)
	assert.equal(metrics.byStatus.review, 1)
	assert.equal(metrics.byStatus.draft, 1)
	assert.equal(metrics.byStatus.planned, 5)

	// History delta round-trip preserves flatplan & ghost overlay settings
	const snapA = snapshotFromDoc(doc)
	const docB = {
		...doc,
		printSettings: {
			...doc.printSettings!,
			showFlatplanOverlay: false,
			flatplanOverlayOpacity: 0.6
		},
		artboards: doc.artboards!.map((p, idx) =>
			idx === 0 ? { ...p, flatplan: { ...(p.flatplan ?? {}), workingTitle: 'Updated Cover' } } : p
		)
	}
	const snapB = snapshotFromDoc(docB)
	const delta = computeHistoryDelta(snapA, snapB)
	const reconstructed = applyHistoryDelta(snapA, delta)
	assert.equal(reconstructed.printSettings?.showFlatplanOverlay, false)
	assert.equal(reconstructed.printSettings?.flatplanOverlayOpacity, 0.6)
	assert.equal(reconstructed.artboards?.[0]?.flatplan?.workingTitle, 'Updated Cover')

	// .ilb v1.10 ZIP round-trip
	const savedBytes = await saveProjectContainer(doc)
	const loaded = await loadProjectContainer(savedBytes)
	assert.equal(loaded.printSettings?.showFlatplanOverlay, true)
	assert.equal(loaded.printSettings?.flatplanOverlayOpacity, 0.34)
	assert.equal(loaded.printSettings?.signatureSize, 8)
	assert.equal(loaded.artboards?.[0]?.flatplan?.workingTitle, 'Cover & Masthead <Spring>')
	assert.equal(loaded.artboards?.[0]?.flatplan?.status, 'ready')
	assert.equal(loaded.artboards?.[0]?.flatplan?.notes, 'Copper foil over matte stock')
	assert.equal(
		loaded.artboards?.[1]?.flatplan?.blocks?.some((b) => b.w === 2),
		true,
		'Spine-spanning block must survive .ilb ZIP serialization'
	)
})
