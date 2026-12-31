// PDF Import Unit Tests
// ---------------------
// Verifies page-range parsing/formatting, DPI/8192px clamping, PDF box & bleed extraction
// from real ImageLab Print PDF 1.7 bytes, baseline text-run clustering, Multi-Page Facing
// Spread & Single-Page document assembly, atomic layer placement, and .ilb round-trip.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { createAtelierZineDemo } from '../demoProjects'
import { exportDocumentToPrintPdf } from '../editorial/pdfWriter'
import {
	clearPdfSourceCache,
	computePdfRerenderLayerPatch,
	getPdfSourceEntry,
	registerPdfSourceBytes
} from '../pdfSourceCache'
import {
	buildPdfMultiPageDocument,
	buildPdfSinglePageDocument,
	buildPlacedLayersFromPdfImages,
	buildPlacedLayersFromPdfPages,
	computePdfBleedMm,
	computePdfPagePixelSize,
	extractPdfBoxesByPageFromBytes,
	formatPdfPageRange,
	groupPdfTextItemsIntoLines,
	isPdfFileName,
	parsePdfPageRange,
	ptToMm,
	resolvePdfBoxForKind,
	type PdfEmbeddedImageAsset,
	type PdfPageMeta,
	type PdfRenderedPagePayload
} from '../pdfImportMath'

const TINY_PNG_DATA_URL =
	'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC'

test('isPdfFileName matches .pdf case-insensitively and rejects others', () => {
	assert.equal(isPdfFileName('magazine.pdf'), true)
	assert.equal(isPdfFileName('  PRINT_PROOF.PDF '), true)
	assert.equal(isPdfFileName('project.ilb'), false)
	assert.equal(isPdfFileName('poster.psd'), false)
	assert.equal(isPdfFileName('pdf.png'), false)
})

test('parsePdfPageRange and formatPdfPageRange handle complex print ranges', () => {
	assert.deepEqual(parsePdfPageRange('1, 3-5, 8-', 10), {
		pages: [1, 3, 4, 5, 8, 9, 10],
		error: null
	})
	assert.deepEqual(parsePdfPageRange('-3, 7-5', 10), {
		pages: [1, 2, 3, 5, 6, 7],
		error: null
	})
	assert.deepEqual(parsePdfPageRange('all', 4), {
		pages: [1, 2, 3, 4],
		error: null
	})
	assert.equal(formatPdfPageRange([1, 2, 3, 6, 8, 9, 10, 6]), '1-3, 6, 8-10')
	assert.equal(formatPdfPageRange([]), '')

	// Validation errors
	const oob = parsePdfPageRange('1, 15', 10)
	assert.ok(oob.error && oob.error.includes('15'))
	const badTok = parsePdfPageRange('1, abc', 10)
	assert.ok(badTok.error)
	const emptyDash = parsePdfPageRange('-', 10)
	assert.ok(emptyDash.error)
})

test('computePdfPagePixelSize converts points to pixels and clamps safely to 8192px', () => {
	// A4 = 595.28 x 841.89 pt
	const a4150 = computePdfPagePixelSize(595.28, 841.89, 150)
	assert.equal(a4150.width, 1240)
	assert.equal(a4150.height, 1754)
	assert.equal(a4150.effectiveDpi, 150)
	assert.equal(a4150.clamped, false)

	// Huge architectural A0 poster at 600 DPI must clamp to 8192px preserving aspect ratio
	const a0600 = computePdfPagePixelSize(2383.94, 3370.39, 600)
	assert.equal(a0600.clamped, true)
	assert.equal(Math.max(a0600.width, a0600.height), 8192)
	assert.ok(a0600.effectiveDpi < 600)
	assert.ok(Math.abs(a0600.width / a0600.height - 2383.94 / 3370.39) < 0.005)
})

test('extractPdfBoxesByPageFromBytes parses real 4-page Print PDF TrimBox & BleedBox', async () => {
	const zine = await createAtelierZineDemo()
	const pdf = await exportDocumentToPrintPdf(zine, {
		exportMode: 'pages',
		includeBleed: true,
		cropMarks: true,
		imageResolver: async () => ({
			width: 2,
			height: 2,
			rgba: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255])
		})
	})

	const boxes = extractPdfBoxesByPageFromBytes(pdf.bytes)
	assert.equal(boxes.length, 4)
	const p1 = boxes[0]!
	assert.ok(p1.mediaBox, 'expected MediaBox')
	assert.ok(p1.trimBox, 'expected TrimBox')
	assert.ok(p1.bleedBox, 'expected BleedBox')

	const bleed = computePdfBleedMm(p1.trimBox, p1.bleedBox)
	assert.ok(bleed, 'expected 3mm bleed detected from TrimBox vs BleedBox')
	assert.ok(Math.abs(bleed.top - 3) <= 0.2)
	assert.ok(Math.abs(bleed.outside - 3) <= 0.2)

	const meta: PdfPageMeta = {
		pageNumber: 1,
		widthPt: p1.mediaBox![2] - p1.mediaBox![0],
		heightPt: p1.mediaBox![3] - p1.mediaBox![1],
		rotation: 0,
		viewBox: p1.mediaBox!,
		boxes: p1,
		hasTrimBox: true,
		hasBleedBox: true,
		bleedMm: bleed
	}
	assert.deepEqual(resolvePdfBoxForKind(meta, 'trim'), p1.trimBox)
	assert.deepEqual(resolvePdfBoxForKind(meta, 'bleed'), p1.bleedBox)
	assert.equal(ptToMm(72), 25.4)
})

test('groupPdfTextItemsIntoLines clusters horizontal baseline runs into clean editable lines', () => {
	const lines = groupPdfTextItemsIntoLines([
		{ str: 'ATELIER', x: 40, y: 100, width: 120, height: 28, fontSize: 28, fontName: 'Times-Bold' },
		{ str: 'ZINE', x: 170, y: 101, width: 80, height: 28, fontSize: 28, fontName: 'Times-Bold' },
		{ str: 'Issue 04', x: 40, y: 160, width: 90, height: 14, fontSize: 14, fontName: 'Courier' }
	])
	assert.equal(lines.length, 2)
	assert.equal(lines[0]!.text, 'ATELIER ZINE')
	assert.equal(lines[0]!.fontWeight, 700)
	assert.equal(lines[0]!.fontFamily, 'DM Serif Display')
	assert.equal(lines[1]!.text, 'Issue 04')
	assert.equal(lines[1]!.fontFamily, 'Source Code Pro')
})

test('buildPdfMultiPageDocument assembles Facing Spreads + text layers and round-trips through .ilb', async () => {
	const samplePages: PdfRenderedPagePayload[] = [1, 2, 3, 4].map((p) => ({
		pageNumber: p,
		widthPx: 600,
		heightPx: 840,
		widthPt: 288,
		heightPt: 403.2,
		dpi: 150,
		bleedMm: { top: 3, bottom: 3, inside: 3, outside: 3 },
		srcDataUrl: TINY_PNG_DATA_URL,
		pdfSource: {
			sourceId: 'pdfsrc-test',
			fileName: 'Catalog.pdf',
			pageNumber: p,
			dpi: 150,
			cropBox: 'trim',
			backdrop: 'white'
		},
		textLines: [
			{
				text: `Headline Page ${p}`,
				x: 40,
				y: 50,
				width: 240,
				height: 36,
				fontSize: 28,
				fontWeight: 700,
				italic: false,
				fontFamily: 'DM Serif Display',
				color: '#221b16'
			}
		]
	}))

	const doc = buildPdfMultiPageDocument('Catalog.pdf', samplePages, {
		backdrop: 'white',
		facingPages: true
	})

	assert.equal(doc.name, 'Catalog')
	assert.equal(doc.dpi, 150)
	assert.equal(doc.artboards?.length, 4)
	assert.equal(doc.printSettings?.facingPages, true)
	assert.equal(doc.printSettings?.bleedMm.outside, 3)
	// 4 raster page layers + 4 editable text layers
	assert.equal(doc.layers.length, 8)
	assert.equal(doc.layers[0]!.pdfSource?.pageNumber, 1)
	assert.equal(doc.layers.filter((l) => l.kind === 'text').length, 4)

	// Facing spread layout: pages 2 & 3 sit side-by-side at identical Y
	const ab2 = doc.artboards![1]!
	const ab3 = doc.artboards![2]!
	assert.equal(ab2.y, ab3.y)
	assert.equal(ab3.x, ab2.x + ab2.width)

	// Container .ilb binary round-trip preserves artboards, printSettings & layers
	const bytes = await saveProjectContainer(doc)
	const reloaded = await loadProjectContainer(bytes)
	assert.equal(reloaded.artboards?.length, 4)
	assert.equal(reloaded.layers.length, 8)
	assert.equal(reloaded.printSettings?.facingPages, true)
	assert.equal(reloaded.printSettings?.bleedMm.outside, 3)
})

test('buildPdfSinglePageDocument & buildPlacedLayersFromPdfPages/Images preserve transparency and fit scaling', () => {
	const page: PdfRenderedPagePayload = {
		pageNumber: 2,
		widthPx: 2000,
		heightPx: 1000,
		widthPt: 960,
		heightPt: 480,
		dpi: 150,
		bleedMm: null,
		srcDataUrl: TINY_PNG_DATA_URL,
		textLines: [
			{
				text: 'Caption',
				x: 100,
				y: 200,
				width: 120,
				height: 24,
				fontSize: 20,
				fontWeight: 400,
				italic: false,
				fontFamily: 'Raleway',
				color: '#221b16'
			}
		]
	}

	const single = buildPdfSinglePageDocument('Deck.pdf', page, {
		backdrop: 'transparent',
		includePageSuffix: true
	})
	assert.equal(single.name, 'Deck — p.2')
	assert.equal(single.backgroundColor, 'transparent')
	assert.equal(single.layers.length, 2)

	// Placing 2000x1000 page into a 1000x1000 artboard fits at 0.5x non-destructively
	const placedPageLayers = buildPlacedLayersFromPdfPages('Deck.pdf', [page], {
		x: 100,
		y: 50,
		width: 1000,
		height: 1000
	})
	assert.equal(placedPageLayers.length, 2)
	assert.equal(placedPageLayers[0]!.scaleX, 0.5)
	assert.equal(placedPageLayers[0]!.x, 100)
	assert.equal(placedPageLayers[0]!.y, 300)
	// Text layer tracks scaled offset
	assert.equal(placedPageLayers[1]!.x, 150)
	assert.equal(placedPageLayers[1]!.y, 400)

	const imgs: PdfEmbeddedImageAsset[] = [
		{
			id: 'img-1',
			pageNumber: 1,
			width: 800,
			height: 600,
			srcDataUrl: TINY_PNG_DATA_URL,
			label: 'Image 1 (p.1)'
		}
	]
	const placedImgs = buildPlacedLayersFromPdfImages('Deck.pdf', imgs, {
		x: 0,
		y: 0,
		width: 1920,
		height: 1080
	})
	assert.equal(placedImgs.length, 1)
	assert.equal(placedImgs[0]!.scaleX, 1)
	assert.equal(placedImgs[0]!.x, 560)
	assert.equal(placedImgs[0]!.y, 240)
})

test('pdfSourceCache and computePdfRerenderLayerPatch preserve visual footprint across DPI upgrades', () => {
	clearPdfSourceCache()
	const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46])
	const sid = registerPdfSourceBytes('Mag.pdf', bytes)
	const entry = getPdfSourceEntry(sid)
	assert.ok(entry)
	assert.equal(entry.fileName, 'Mag.pdf')
	assert.deepEqual(Array.from(entry.bytes), [0x25, 0x50, 0x44, 0x46])

	// Original 150 DPI page: 1240x1754 at scale 1.0 -> upgrade to 300 DPI (2480x3508)
	const patch = computePdfRerenderLayerPatch(
		{
			width: 1240,
			height: 1754,
			scaleX: 1,
			scaleY: 1,
			pdfSource: {
				sourceId: sid,
				fileName: 'Mag.pdf',
				pageNumber: 3,
				dpi: 150,
				cropBox: 'trim',
				backdrop: 'white'
			}
		},
		{
			widthPx: 2480,
			heightPx: 3508,
			dpi: 300,
			srcDataUrl: TINY_PNG_DATA_URL
		}
	)

	assert.equal(patch.width, 2480)
	assert.equal(patch.height, 3508)
	assert.equal(patch.scaleX, 0.5)
	assert.equal(patch.scaleY, 0.5)
	// Exact drawn artboard footprint preserved to 0px drift!
	assert.equal(patch.width! * patch.scaleX!, 1240)
	assert.equal(patch.height! * patch.scaleY!, 1754)
	assert.equal(patch.pdfSource?.dpi, 300)
	clearPdfSourceCache()
})
