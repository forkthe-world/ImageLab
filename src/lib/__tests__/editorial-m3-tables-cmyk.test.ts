// Editorial Milestone 3 Unit Tests — Tables, Live Preflight & 17^3 CMYK 3D LUT Soft-Proof
// ---------------------------------------------------------------------------------------
// Description: Verifies native Editorial Table operations (merge/split, add/delete rows & cols,
// divider resizing, CSV/TSV round-trip, 4 Zero-Purple themes + Brand Kit sync, VectorScene SVG
// generation, Flatplan table block materialization), calibrated CMYK press profiles & 17^3 LUT
// packing, all 7 live Print Preflight rules with quick-fix metadata, Preflight dock registration,
// layer classification, and lossless .ilb v1.10 ZIP + delta history persistence.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { createDockPreset, isDockPanelId } from '../dockLayout'
import { createCustomDocument } from '../documentFactory'
import {
	addTableCol,
	addTableRow,
	applyTableTheme,
	arrangeEditorialPages,
	buildCmykProofLut17,
	buildVectorSceneFromTableSpec,
	CMYK_LUT_SIZE,
	CMYK_PROFILE_LIST,
	CMYK_PROFILES,
	computeTableDimensions,
	createDefaultPictureFrameSpec,
	createDefaultPrintSettings,
	createDefaultStoryFrameSpec,
	createDefaultTableSpec,
	createStoryFromText,
	DEFAULT_CHARACTER_STYLES,
	DEFAULT_PARAGRAPH_STYLES,
	deleteTableCol,
	deleteTableRow,
	EDITORIAL_TABLE_THEMES,
	materializeFlatplanBlocksToLayers,
	mergeTableCells,
	mmToPx,
	parseDelimitedTableData,
	resizeTableColumn,
	resizeTableRow,
	rgbToDeviceCmyk,
	runEditorialPreflight,
	serializeTableToCsv,
	softProofRgb,
	splitTableCell,
	updateTableCell
} from '../editorial'
import { applyHistoryDelta, computeHistoryDelta, snapshotFromDoc } from '../historyDelta'
import { getLayerTypeInfo } from '../layerClassification'
import type { Layer } from '../types'
import { serializeVectorSceneToSvg } from '../vector'

function makePrintDoc() {
	const doc = createCustomDocument({
		name: 'Editorial M3 Press Issue',
		width: 1200,
		height: 1600,
		dpi: 300,
		backgroundColor: '#f9f6f1'
	})
	doc.printSettings = createDefaultPrintSettings({
		facingPages: true,
		rulerUnit: 'mm',
		bleedMm: { top: 3, bottom: 3, inside: 0, outside: 3 }
	})
	doc.paragraphStyles = DEFAULT_PARAGRAPH_STYLES.map((s) => ({ ...s }))
	doc.characterStyles = DEFAULT_CHARACTER_STYLES.map((s) => ({ ...s }))
	const arranged = arrangeEditorialPages(doc, {
		facingPages: true,
		pagesOverride: Array.from({ length: 4 }, (_, i) => ({
			id: `p-${i + 1}`,
			name: `Page ${i + 1}`,
			x: 0,
			y: 0,
			width: doc.width,
			height: doc.height,
			backgroundColor: doc.backgroundColor
		}))
	})
	doc.artboards = arranged.artboards
	doc.activeArtboardId = arranged.artboards[0]!.id
	// Keep Brand Kit strictly print-safe in baseline clean document
	doc.brandKit = {
		...doc.brandKit,
		swatches: [
			{ id: 'sw-paper', name: 'Warm Écru', hex: '#f4efe8' },
			{ id: 'sw-ink', name: 'Atelier Charcoal', hex: '#2a2420' }
		]
	}
	return doc
}

test('M3 Editorial Table Engine: Rows/Cols, Merge/Split, Resize, CSV/TSV, Themes & VectorScene', () => {
	let spec = createDefaultTableSpec({ themeId: 'atelier-ecru-glass' })
	assert.equal(spec.rows, 4)
	assert.equal(spec.cols, 4)
	const dims0 = computeTableDimensions(spec)
	assert.equal(dims0.width, 170 + 175 + 145 + 110)
	assert.equal(dims0.height, 44 + 38 * 3)

	// Edit cell, add/delete row & col
	spec = updateTableCell(spec, 1, 0, { text: 'Atelier No. 01 · Deluxe', fontWeight: 700 })
	assert.equal(spec.cells[1]![0]!.text, 'Atelier No. 01 · Deluxe')
	spec = addTableRow(spec, 4)
	assert.equal(spec.rows, 5)
	spec = addTableCol(spec, 4)
	assert.equal(spec.cols, 5)
	spec = deleteTableRow(spec, 4)
	spec = deleteTableCol(spec, 4)
	assert.equal(spec.rows, 4)
	assert.equal(spec.cols, 4)

	// Merge top-left 2x1 header cells then split cleanly back
	const merged = mergeTableCells(spec, 0, 0, 0, 1)
	assert.equal(merged.cells[0]![0]!.colSpan, 2)
	assert.deepEqual(merged.cells[0]![1]!.mergedInto, { row: 0, col: 0 })
	assert.match(merged.cells[0]![0]!.text, /Edition/)
	assert.match(merged.cells[0]![0]!.text, /Paper Stock/)

	const split = splitTableCell(merged, 0, 0)
	assert.equal(split.cells[0]![0]!.colSpan, 1)
	assert.equal(split.cells[0]![1]!.mergedInto, undefined)

	// Interactive divider resizing with sensible clamping
	const resizedCol = resizeTableColumn(spec, 0, 240)
	assert.equal(resizedCol.colWidths[0], 240)
	const clampedCol = resizeTableColumn(spec, 0, 12)
	assert.equal(clampedCol.colWidths[0], 32)
	const resizedRow = resizeTableRow(spec, 1, 72)
	assert.equal(resizedRow.rowHeights[1], 72)

	// CSV & TSV paste parsing and round-trip
	const parsedTsv = parseDelimitedTableData('Item\tQty\tPrice\nZine\t500\t12.50\nPoster\t200\t8.00')
	assert.ok(parsedTsv)
	assert.equal(parsedTsv.rows, 3)
	assert.equal(parsedTsv.cols, 3)
	assert.equal(parsedTsv.cells[1]![2]!.align, 'right')
	const csv = serializeTableToCsv(spec)
	assert.match(csv, /Edition,Paper Stock,Binding,Print Run/)

	// All 4 themes are Zero-Purple and Brand Kit accent sync overrides header fill cleanly
	assert.equal(EDITORIAL_TABLE_THEMES.length, 4)
	const darkGlass = applyTableTheme(spec, 'atelier-dark-glass')
	assert.equal(darkGlass.themeId, 'atelier-dark-glass')
	assert.equal(darkGlass.backdropGlass, true)
	const doc = makePrintDoc()
	const synced = applyTableTheme(darkGlass, 'atelier-dark-glass', {
		...doc.brandKit,
		swatches: [{ id: 's1', name: 'Forest', hex: '#2f6c69' }]
	})
	assert.equal(synced.headerFill, '#2f6c69')

	// Resolution-independent VectorScene & valid SVG output
	const scene = buildVectorSceneFromTableSpec(merged)
	assert.equal(scene.viewBox.width, computeTableDimensions(merged).width)
	assert.ok(scene.root.children.length > 12)
	const svg = serializeVectorSceneToSvg(scene)
	assert.match(svg, /^<svg\b/)
	assert.match(svg, /Atelier No\. 01/)

	// Flatplan 'table' wireframe block materializes directly into a live Editorial Table layer
	const p0 = doc.artboards![0]!
	p0.flatplan = {
		status: 'draft',
		blocks: [{ id: 'blk-tbl', kind: 'table', x: 0.1, y: 0.2, w: 0.8, h: 0.4, label: 'Spec Table' }]
	}
	const mat = materializeFlatplanBlocksToLayers(doc, [p0.id])
	assert.equal(mat.layers.length, 1)
	assert.ok(mat.layers[0]!.tableSpec)
	assert.equal(getLayerTypeInfo(mat.layers[0]!).shortBadge, 'TBL')
})

test('M3 Calibrated CMYK Press Profiles & 17^3 3D LUT Baker', () => {
	assert.equal(CMYK_PROFILE_LIST.length, 4)

	// Press black-point lift increases Coated -> Uncoated -> Newsprint
	const blkFogra = softProofRgb(0, 0, 0, 'fogra39', false)
	const blkSwop = softProofRgb(0, 0, 0, 'swop-v2', false)
	const blkUncoated = softProofRgb(0, 0, 0, 'fogra47', false)
	const blkNews = softProofRgb(0, 0, 0, 'newsprint', false)
	assert.ok(blkFogra.r < blkSwop.r)
	assert.ok(blkSwop.r < blkUncoated.r)
	assert.ok(blkUncoated.r < blkNews.r)

	// Pure black triggers realistic rich-black TAC > 260%, whereas pure white is 0% TAC & never out-of-gamut
	assert.ok(blkFogra.rawTacPct > 260)
	assert.equal(
		blkFogra.outOfGamut,
		false,
		'Neutral black must not falsely flag chroma out-of-gamut'
	)
	assert.equal(
		blkNews.outOfGamut,
		false,
		'Newsprint black lift must not falsely flag chroma out-of-gamut'
	)

	const whiteNews = softProofRgb(1, 1, 1, 'newsprint', true)
	assert.equal(whiteNews.rawTacPct, 0)
	assert.equal(whiteNews.outOfGamut, false)
	assert.ok(whiteNews.r > whiteNews.b, 'Paper white simulation warms newsprint stock')

	// Enforce TAC limit clamps total ink below profile limit
	const clampedCmyk = rgbToDeviceCmyk(0, 0, 0, 'newsprint', true)
	assert.ok(clampedCmyk.tacPct <= CMYK_PROFILES.newsprint.recommendedTacPct + 0.5)

	// Hyper-saturated neon RGB colors flag out-of-gamut accurately
	const neonGreen = softProofRgb(0, 1, 0.25, 'fogra39', false)
	const electricBlue = softProofRgb(0, 0.35, 1, 'fogra39', false)
	assert.equal(neonGreen.outOfGamut, true)
	assert.equal(electricBlue.outOfGamut, true)

	// 17x17x17 RGBA8 3D LUT dimensions, caching & endpoints
	const lutA = buildCmykProofLut17('fogra39', false)
	const lutB = buildCmykProofLut17('fogra39', false)
	assert.equal(lutA, lutB, 'Repeated LUT requests share cached buffer')
	assert.equal(lutA.length, CMYK_LUT_SIZE * CMYK_LUT_SIZE * CMYK_LUT_SIZE * 4)
	assert.equal(lutA.length, 19652)
	// Corner (0,0,0) has high TAC in alpha; corner (16,16,16) has 0 TAC in alpha & near-white RGB
	assert.ok(lutA[3]! > 160, 'Black corner encodes rich-black TAC in alpha channel')
	const lastOff = lutA.length - 4
	assert.equal(lutA[lastOff + 3]!, 0, 'White corner encodes 0% TAC')
	assert.ok(lutA[lastOff]! >= 245 && lutA[lastOff + 1]! >= 245 && lutA[lastOff + 2]! >= 245)
})

test('M3 Live Editorial Print Preflight Engine Detects All 7 Press Rules & Quick Fixes', () => {
	// 1. Clean document reports Print Ready
	const cleanDoc = makePrintDoc()
	const cleanReport = runEditorialPreflight(cleanDoc)
	assert.equal(cleanReport.status, 'clean')
	assert.equal(cleanReport.errorCount, 0)
	assert.equal(cleanReport.warningCount, 0)

	// 2. Inject every single press hazard onto a test document
	const doc = makePrintDoc()
	const p0 = doc.artboards![0]!

	// (a) Overset Story
	const longStory = createStoryFromText(
		Array.from(
			{ length: 14 },
			(_, i) => `Line ${i + 1} editorial copy overflow test sentence.`
		).join('\n'),
		{ id: 'st-over', name: 'Lead Feature', paragraphStyleId: 'ps-body', frameLayerIds: ['l-story'] }
	)
	doc.stories = [longStory]
	const storyLayer: Layer = {
		id: 'l-story',
		name: 'Lead Story Frame',
		kind: 'text',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: p0.x + 100,
		y: p0.y + 100,
		width: 320,
		height: 80,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskInverted: false,
		maskFeather: 0,
		storyFrame: createDefaultStoryFrameSpec('st-over', { columns: 1 }),
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}

	// (b) Low Effective PPI (scaled 2.5x -> 120 PPI critical error!) + Short Bleed (touches top trim y=p0.y without extending to -3mm bleed)
	const lowPpiShortBleedLayer: Layer = {
		id: 'l-photo',
		name: 'Hero Photo',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: p0.x + 120,
		y: p0.y,
		width: 300,
		height: 300,
		scaleX: 2.5,
		scaleY: 2.5,
		rotation: 0,
		zDepth: 0.5,
		srcDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}

	// (c) Empty Placeholder Picture Frame
	const emptyFrameLayer: Layer = {
		id: 'l-empty-frm',
		name: 'Portrait Slot',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: p0.x + 300,
		y: p0.y + 300,
		width: 240,
		height: 240,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		frameSpec: createDefaultPictureFrameSpec({ emptyPlaceholder: true }),
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}

	// (d) Unbundled Font on Editorial Table
	const tblSpec = createDefaultTableSpec({ fontFamily: 'ExoticFoundryDisplay' })
	const tblLayer: Layer = {
		id: 'l-tbl',
		name: 'Spec Table',
		kind: 'svg',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: p0.x + 250,
		y: p0.y + 700,
		width: 500,
		height: 200,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		tableSpec: tblSpec,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}

	// (e) Non-exporting AI Guide
	const aiGuideLayer: Layer = {
		id: 'l-guide',
		name: 'Sketch Guide',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 0.5,
		blendMode: 'normal',
		x: p0.x + 200,
		y: p0.y + 200,
		width: 400,
		height: 400,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		isAiGuide: true,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}

	doc.layers = [storyLayer, lowPpiShortBleedLayer, emptyFrameLayer, tblLayer, aiGuideLayer]

	// (f) Out-of-Gamut Neon Brand Kit Swatch
	doc.brandKit = {
		...doc.brandKit,
		swatches: [{ id: 'sw-neon', name: 'Neon Acid', hex: '#00ff44' }]
	}

	const report = runEditorialPreflight(doc)
	assert.equal(report.status, 'errors')
	const rules = new Set(report.issues.map((i) => i.ruleId))
	assert.ok(rules.has('overset-text'))
	assert.ok(rules.has('low-effective-ppi'))
	assert.ok(rules.has('bleed-safety'))
	assert.ok(rules.has('empty-picture-frame'))
	assert.ok(rules.has('high-ink-tac'))
	assert.ok(rules.has('missing-font'))
	assert.ok(rules.has('ai-guide-excluded'))

	const oversetIssue = report.issues.find((i) => i.ruleId === 'overset-text')!
	assert.equal(oversetIssue.quickFix?.kind, 'spawn-story-continuation')
	const bleedIssue = report.issues.find((i) => i.ruleId === 'bleed-safety')!
	assert.equal(bleedIssue.quickFix?.kind, 'extend-to-bleed')
	const swatchIssue = report.issues.find((i) => i.ruleId === 'high-ink-tac')!
	assert.equal(swatchIssue.quickFix?.kind, 'snap-swatch-gamut')
	assert.match(swatchIssue.suggestedHex ?? '', /^#[0-9a-f]{6}$/i)

	// Extending photo to full top bleed resolves bleed-safety warning cleanly
	const bPx = Math.ceil(mmToPx(3, 300))
	lowPpiShortBleedLayer.y = p0.y - bPx
	lowPpiShortBleedLayer.scaleY =
		(lowPpiShortBleedLayer.height * lowPpiShortBleedLayer.scaleY + bPx) /
		lowPpiShortBleedLayer.height
	const afterBleed = runEditorialPreflight(doc)
	assert.equal(
		afterBleed.issues.some((i) => i.ruleId === 'bleed-safety' && i.layerId === 'l-photo'),
		false
	)
})

test('M3 Dock Preset, .ilb v1.10 ZIP & Delta History Lossless Round-Trip', async () => {
	assert.equal(isDockPanelId('preflight'), true)
	const preset = createDockPreset('editorial')
	const rightPanels = preset.right.groups.flatMap((g) => g.tabs)
	assert.ok(rightPanels.includes('preflight'))

	const doc = makePrintDoc()
	const beforeSnap = snapshotFromDoc(doc)
	const tblSpec = mergeTableCells(
		createDefaultTableSpec({ themeId: 'atelier-dark-glass' }),
		0,
		0,
		0,
		1
	)
	const scene = buildVectorSceneFromTableSpec(tblSpec)
	const dims = computeTableDimensions(tblSpec)

	doc.printSettings = createDefaultPrintSettings({
		facingPages: true,
		cmykSoftProof: {
			enabled: true,
			profile: 'fogra47',
			simulatePaperWhite: true,
			showGamutWarning: true,
			showTacHeatmap: false,
			tacLimitPct: 260
		}
	})
	doc.layers.push({
		id: 'l-m3-table',
		name: 'Issue Table',
		kind: 'svg',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 120,
		y: 160,
		width: dims.width,
		height: dims.height,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		tableSpec: tblSpec,
		vectorScene: scene,
		svgMarkup: serializeVectorSceneToSvg(scene),
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	})

	// 1. Delta History round-trip
	const afterSnap = snapshotFromDoc(doc)
	const delta = computeHistoryDelta(beforeSnap, afterSnap)
	const replayed = applyHistoryDelta(beforeSnap, delta)
	assert.equal(replayed.printSettings?.cmykSoftProof.profile, 'fogra47')
	assert.equal(replayed.printSettings?.cmykSoftProof.tacLimitPct, 260)
	const replayedTbl = replayed.layers.find((l) => l.id === 'l-m3-table')
	assert.equal(replayedTbl?.tableSpec?.themeId, 'atelier-dark-glass')
	assert.equal(replayedTbl?.tableSpec?.cells[0]![0]!.colSpan, 2)

	// 2. .ilb v1.10 ZIP round-trip
	const bytes = await saveProjectContainer(doc)
	const loaded = await loadProjectContainer(bytes)
	assert.equal(loaded.printSettings?.cmykSoftProof.enabled, true)
	assert.equal(loaded.printSettings?.cmykSoftProof.profile, 'fogra47')
	assert.equal(loaded.printSettings?.cmykSoftProof.simulatePaperWhite, true)
	const loadedTbl = loaded.layers.find((l) => l.id === 'l-m3-table')
	assert.ok(loadedTbl?.tableSpec)
	assert.equal(loadedTbl.tableSpec.themeId, 'atelier-dark-glass')
	assert.equal(loadedTbl.tableSpec.cells[0]![0]!.colSpan, 2)
	assert.deepEqual(loadedTbl.tableSpec.cells[0]![1]!.mergedInto, { row: 0, col: 0 })
})
