// Editorial Milestone 4 Unit Tests — Print PDF 1.7 Writer, Data Merge & Atelier Zine Demo
// ---------------------------------------------------------------------------------------
// Description: Verifies binary PDF 1.7 structure (exact byte-accurate xref table, FlateDecode
// decompression, /MediaBox /BleedBox /TrimBox /ArtBox in PDF points, sRGB & DeviceCMYK color
// operators, Crop/Bleed/Registration/ColorBar press marks, Single Pages vs Facing Spreads,
// Selectable WinAnsi text vs real opentype.js Outlined Bézier glyph curves, /SMask alpha image
// embedding, AI Guide exclusion), CSV/TSV/JSON Data Merge (token preservation, non-destructive
// preview, 1/page & 2x2 grid generation), and the curated 4-page "Atelier Zine" demo.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { unzlibSync } from 'fflate'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { createAtelierZineDemo, DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { createCustomDocument } from '../documentFactory'
import {
	buildMergedRecordPreviewDoc,
	createDefaultPictureFrameSpec,
	createDefaultTableSpec,
	DEFAULT_FLATPLAN_SECTIONS,
	exportDocumentToPrintPdf,
	generateMergedMultiPageDocument,
	layoutEditorialStory,
	parseDataMergeSource,
	parsePageRange,
	runEditorialPreflight,
	SAMPLE_DATA_MERGE_CSV,
	substituteMergeTokens
} from '../editorial'
import type { Layer } from '../types'
import { parseOpenTypeFontBuffer } from '../vector/fontOutlines'

function bytesToLatin1(bytes: Uint8Array): string {
	let s = ''
	for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!)
	return s
}

/** Verifies exact ISO 32000-1 byte offsets in the PDF xref table against actual `N 0 obj` headers. */
function assertValidPdfXref(bytes: Uint8Array): string {
	const raw = bytesToLatin1(bytes)
	assert.ok(raw.startsWith('%PDF-1.7\n'), 'PDF must start with %PDF-1.7 header')
	assert.ok(raw.trimEnd().endsWith('%%EOF'), 'PDF must end with %%EOF')

	const startXrefMatch = raw.match(/startxref\n(\d+)\n%%EOF/)
	assert.ok(startXrefMatch, 'PDF must include startxref offset')
	const xrefPos = Number(startXrefMatch[1])
	assert.equal(raw.slice(xrefPos, xrefPos + 5), 'xref\n', 'startxref must point exactly to xref')

	const xrefBody = raw.slice(xrefPos)
	const headerMatch = xrefBody.match(/^xref\n0 (\d+)\n/)
	assert.ok(headerMatch, 'xref header must declare object count')
	const total = Number(headerMatch[1])
	const lines = xrefBody.split('\n').slice(2, 2 + total)
	assert.equal(lines.length, total)
	assert.equal(lines[0], '0000000000 65535 f ')

	for (let id = 1; id < total; id++) {
		const entry = lines[id]!
		const m = entry.match(/^(\d{10}) 00000 n $/)
		assert.ok(m, `xref entry ${id} must be valid 20-byte in-use line: "${entry}"`)
		const off = Number(m[1])
		const expectedPrefix = `${id} 0 obj\n`
		assert.equal(
			raw.slice(off, off + expectedPrefix.length),
			expectedPrefix,
			`Object ${id} byte offset ${off} must align exactly`
		)
	}
	return raw
}

/** Extracts and decompresses all FlateDecode content streams (non-image streams) from a PDF binary. */
function extractDecompressedContentStreams(bytes: Uint8Array): string[] {
	const raw = bytesToLatin1(bytes)
	const streams: string[] = []
	const re = /<<([^>]*)>>\nstream\n/g
	let m: RegExpExecArray | null
	while ((m = re.exec(raw)) !== null) {
		const dict = m[1]!
		if (dict.includes('/Subtype /Image')) continue
		const lenMatch = dict.match(/\/Length (\d+)/)
		if (!lenMatch) continue
		const len = Number(lenMatch[1])
		const start = m.index + m[0].length
		const slice = bytes.subarray(start, start + len)
		const text = dict.includes('/FlateDecode')
			? bytesToLatin1(unzlibSync(slice))
			: bytesToLatin1(slice)
		streams.push(text)
	}
	return streams
}

test('M4 Curated 4-Page Atelier Zine Demo: Complete Structure & Zero-Error Print Ready Preflight', async () => {
	const zine = await createAtelierZineDemo({ skipAssetFetch: true })
	assert.equal(zine.dpi, 300)
	assert.equal(zine.artboards?.length, 4)
	assert.equal(zine.printSettings?.facingPages, true)
	assert.equal(zine.printSettings?.rulerUnit, 'mm')
	assert.equal(zine.masterPages?.length, 1)
	assert.equal(zine.artboards![0]!.masterPageId, null, 'Page 1 Cover suppresses A-Master')
	assert.equal(zine.artboards![1]!.masterPageId, zine.masterPages![0]!.id)
	assert.equal(zine.stories?.length, 1)
	assert.equal(zine.stories![0]!.frameLayerIds.length, 2)
	const storyLayout = layoutEditorialStory(zine, zine.stories![0]!)
	assert.equal(
		storyLayout.overset,
		false,
		'Atelier Zine threaded story must fit cleanly with zero overset'
	)
	const p2Lines = storyLayout.framesById.get(zine.stories![0]!.frameLayerIds[0]!)?.lines.length ?? 0
	const p3Lines = storyLayout.framesById.get(zine.stories![0]!.frameLayerIds[1]!)?.lines.length ?? 0
	assert.ok(
		p2Lines >= 40,
		`Expected P02 2-col frame to be richly filled (>= 40 lines), got ${p2Lines}`
	)
	assert.ok(
		p3Lines >= 18,
		`Expected story to flow onto P03 continuation frame wrapping cactus (>= 18 lines), got ${p3Lines}`
	)

	const validSectionIds = new Set(DEFAULT_FLATPLAN_SECTIONS.map((s) => s.id))
	for (const ab of zine.artboards!) {
		assert.ok(
			ab.flatplan?.sectionId && validSectionIds.has(ab.flatplan.sectionId),
			`Page "${ab.name}" flatplan sectionId "${ab.flatplan?.sectionId}" must match DEFAULT_FLATPLAN_SECTIONS`
		)
	}
	assert.ok(
		zine.layers.some((l) => Boolean(l.tableSpec)),
		'Page 4 includes native Editorial Table'
	)
	assert.ok(
		zine.layers.some((l) => Boolean(l.vectorScene?.root.graphSpec)),
		'Page 4 includes live Atelier Glass Vector Graph'
	)
	assert.ok(zine.dataMerge && zine.dataMerge.records.length === 4)

	// Zero errors and zero warnings out of the box (100% Print Ready!)
	const report = runEditorialPreflight(zine)
	assert.equal(
		report.errorCount,
		0,
		`Expected 0 preflight errors, got: ${JSON.stringify(report.issues)}`
	)
	assert.equal(
		report.warningCount,
		0,
		`Expected 0 preflight warnings, got: ${JSON.stringify(report.issues)}`
	)
	assert.equal(report.status, 'clean')

	// Lossless .ilb v1.10 ZIP round-trip preserves Data Merge + Editorial Tables + Stories
	const saved = await saveProjectContainer(zine)
	const loaded = await loadProjectContainer(saved)
	assert.equal(loaded.artboards?.length, 4)
	assert.equal(loaded.dataMerge?.records.length, 4)
	assert.equal(loaded.stories?.length, 1)
})

test('M4 Pure-TS Print PDF 1.7 Writer: Exact XRef, Page Boxes, CMYK, Press Marks, Spreads, Outlined Text & SMask', async () => {
	// Page range parser edge cases
	assert.deepEqual(parsePageRange('all', 4), [1, 2, 3, 4])
	assert.deepEqual(parsePageRange('1, 3-4', 6), [1, 3, 4])
	assert.deepEqual(parsePageRange('4-2', 4), [2, 3, 4])

	const zine = await createAtelierZineDemo({ skipAssetFetch: true })
	// Add a raster layer with synthetic semi-transparent RGBA cutout AND a non-exporting AI Guide
	const p1 = zine.artboards![0]!
	const rgbaLayer: Layer = {
		id: 'pdf-rgba-test',
		name: 'Synthetic Cutout',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: p1.x + 200,
		y: p1.y + 400,
		width: 320,
		height: 320,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.4,
		srcDataUrl: 'data:image/png;base64,SYNTHETIC',
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
	const aiGuide: Layer = {
		id: 'pdf-ai-guide',
		name: 'AI Sketch Guide',
		kind: 'text',
		visible: true,
		locked: false,
		opacity: 0.6,
		blendMode: 'normal',
		x: p1.x + 100,
		y: p1.y + 100,
		width: 400,
		height: 80,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.1,
		isAiGuide: true,
		textStyle: {
			text: 'SECRET_GUIDE_DO_NOT_PRINT',
			fontFamily: 'Raleway',
			fontSize: 32,
			fontWeight: 700,
			italic: false,
			letterSpacing: 0,
			lineHeight: 1.2,
			color: '#c4681e',
			align: 'left',
			shadowBlur: 0,
			shadowColor: '#000000',
			shadowOffsetX: 0,
			shadowOffsetY: 0
		},
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
	zine.layers.push(rgbaLayer, aiGuide)

	const mockRgba = new Uint8Array(8 * 8 * 4)
	for (let i = 0; i < 64; i++) {
		mockRgba[i * 4] = 196
		mockRgba[i * 4 + 1] = 104
		mockRgba[i * 4 + 2] = 30
		mockRgba[i * 4 + 3] = i < 32 ? 255 : 0 // half opaque, half transparent -> requires /SMask!
	}

	// 1. Single Pages CMYK Export with all Press Marks + RGBA /SMask
	const pagesRes = await exportDocumentToPrintPdf(zine, {
		exportMode: 'pages',
		pageRange: 'all',
		colorSpace: 'cmyk',
		cmykProfile: 'fogra39',
		textMode: 'selectable',
		includeBleed: true,
		cropMarks: true,
		bleedMarks: true,
		registrationMarks: true,
		colorBars: true,
		pageInfo: true,
		imageResolver: async (l) =>
			l.id === 'pdf-rgba-test' ? { width: 8, height: 8, rgba: mockRgba } : null
	})

	assert.equal(pagesRes.pageCount, 4)
	assert.equal(pagesRes.pdfPageCount, 4)
	assert.ok(
		pagesRes.vectorPathCount > 20,
		'Cover band, Vector Graph & Editorial Table emit native PDF paths'
	)
	assert.equal(pagesRes.imageCount, 1)

	const rawPages = assertValidPdfXref(pagesRes.bytes)
	assert.match(rawPages, /\/Type \/Pages \/Kids \[[^\]]+\] \/Count 4/)
	assert.match(rawPages, /\/TrimBox \[/)
	assert.match(rawPages, /\/BleedBox \[/)
	assert.match(rawPages, /\/ArtBox \[/)
	assert.match(rawPages, /\/ColorSpace \/DeviceCMYK/)
	assert.match(rawPages, /\/SMask \d+ 0 R/, 'Transparent RGBA cutout must emit lossless /SMask')

	const streams = extractDecompressedContentStreams(pagesRes.bytes)
	assert.equal(streams.length, 4)
	const combined = streams.join('\n')
	assert.match(combined, /1 1 1 1 K/, 'Registration black CMYK press marks emitted')
	assert.match(combined, /0\.25 w/, '0.25 pt hairline press marks emitted')
	assert.match(combined, /\/Im1 Do/, 'Embedded CMYK image XObject drawn')
	assert.equal(
		combined.includes('SECRET_GUIDE_DO_NOT_PRINT'),
		false,
		'isAiGuide must be excluded from PDF'
	)
	// Hex-encoded "ATELIER" = <4154454c494552>
	assert.ok(
		combined.includes('<4154454c494552> Tj'),
		'Selectable WinAnsi text emitted for Cover Masthead'
	)

	// 2. Facing Reader Spreads Mode: 4 pages -> 3 PDF sheets ([1], [2-3], [4])
	const spreadsRes = await exportDocumentToPrintPdf(zine, {
		exportMode: 'spreads',
		pageRange: 'all',
		colorSpace: 'srgb',
		textMode: 'selectable',
		cropMarks: true
	})
	assert.equal(spreadsRes.pageCount, 4)
	assert.equal(
		spreadsRes.pdfPageCount,
		3,
		'Facing 4-page issue produces 3 reader spread sheets ([1], [2-3], [4])'
	)
	assertValidPdfXref(spreadsRes.bytes)

	// 3. 1-Click Outline Text for Press using real bundled Atelier Raleway WOFF via opentype.js
	const woffBuf = readFileSync(resolve(process.cwd(), 'public/fonts/raleway-latin-400-normal.woff'))
	const realFont = parseOpenTypeFontBuffer(
		woffBuf.buffer.slice(woffBuf.byteOffset, woffBuf.byteOffset + woffBuf.byteLength)
	)
	const outlinedRes = await exportDocumentToPrintPdf(zine, {
		exportMode: 'pages',
		pageRange: '1-2',
		colorSpace: 'cmyk',
		textMode: 'outlined',
		cropMarks: true,
		fontResolver: async () => realFont
	})
	assert.equal(outlinedRes.pdfPageCount, 2)
	assert.ok(
		outlinedRes.outlinedGlyphRuns >= 5,
		'Text runs converted into opentype.js cubic Bézier curves'
	)
	assertValidPdfXref(outlinedRes.bytes)
	const outlinedStreams = extractDecompressedContentStreams(outlinedRes.bytes).join('\n')
	assert.match(outlinedStreams, /\bc\n/, 'Outlined glyphs emit native PDF cubic Bézier `c` curves')
})

test('M4 CSV / TSV / JSON Data Merge Engine: Parsing, Token Substitution, Live Preview, N-Up Grid & Batch PDF', async () => {
	// 1. Parse CSV with quoted strings, TSV, and JSON arrays
	const fromCsv = parseDataMergeSource(SAMPLE_DATA_MERGE_CSV)
	assert.ok(fromCsv)
	assert.deepEqual(fromCsv.headers, ['name', 'role', 'edition', 'city', 'quote'])
	assert.equal(fromCsv.records.length, 4)
	assert.equal(fromCsv.records[0]!.name, 'Claire Moreau')
	assert.equal(fromCsv.records[1]!.city, 'Kyoto')

	const fromTsv = parseDataMergeSource('id\tlabel\nA1\tCopper\nA2\tSage')
	assert.ok(fromTsv)
	assert.equal(fromTsv.records.length, 2)
	assert.equal(fromTsv.records[1]!.label, 'Sage')

	const fromJson = parseDataMergeSource(
		JSON.stringify([
			{ name: 'Ada', badge: 'Speaker' },
			{ name: 'Alan', badge: 'Keynote' }
		])
	)
	assert.ok(fromJson)
	assert.equal(fromJson.records.length, 2)
	assert.equal(fromJson.records[0]!.badge, 'Speaker')

	// 2. Token substitution preserves Master Page system tokens ({{page}}, {{total}}, {{section}})
	const sub = substituteMergeTokens(
		'Hello {{NAME}} from {{city}} — Page {{page}} of {{total}}',
		fromCsv.records[0]!
	)
	assert.equal(sub, 'Hello Claire Moreau from Paris — Page {{page}} of {{total}}')

	// 3. Build template doc with Text, Table & {{@photo}} Picture Frame bindings
	const tplDoc = createCustomDocument({
		name: 'Press Badge Template',
		width: 800,
		height: 500,
		dpi: 300,
		backgroundColor: '#f9f6f1'
	})
	tplDoc.dataMerge = {
		...fromCsv,
		imageAssets: { 'claire.png': 'data:image/png;base64,CLAIRE' }
	}
	tplDoc.dataMerge.records[0]!.photo = 'claire.png'
	const tbl = createDefaultTableSpec()
	tbl.cells[1]![0]!.text = '{{edition}}'
	tplDoc.layers = [
		{
			id: 'tpl-title',
			name: 'Name Title',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 60,
			y: 80,
			width: 500,
			height: 90,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.3,
			textStyle: {
				text: '{{name}} — {{role}}',
				fontFamily: 'DM Serif Display',
				fontSize: 42,
				fontWeight: 400,
				italic: false,
				letterSpacing: 0,
				lineHeight: 1.15,
				color: '#221b16',
				align: 'left',
				shadowBlur: 0,
				shadowColor: '#000000',
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: 'tpl-pic',
			name: 'Portrait {{@photo}}',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 580,
			y: 60,
			width: 160,
			height: 160,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.4,
			frameSpec: createDefaultPictureFrameSpec({ emptyPlaceholder: true }),
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: 'tpl-tbl',
			name: 'Edition Spec',
			kind: 'svg',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 60,
			y: 220,
			width: 500,
			height: 180,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.4,
			tableSpec: tbl,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		}
	]

	// Non-destructive single-record preview leaves tplDoc untouched
	const prev0 = buildMergedRecordPreviewDoc(tplDoc, tplDoc.dataMerge.records[0]!)
	assert.equal(prev0.layers[0]!.textStyle?.text, 'Claire Moreau — Editorial Director')
	assert.equal(prev0.layers[1]!.srcDataUrl, 'data:image/png;base64,CLAIRE')
	assert.equal(prev0.layers[1]!.frameSpec?.emptyPlaceholder, false)
	assert.equal(prev0.layers[2]!.tableSpec?.cells[1]![0]!.text, 'No. 01')
	assert.equal(tplDoc.layers[0]!.textStyle?.text, '{{name}} — {{role}}', 'Template stays immutable')

	// Generate 1/page merged doc (4 pages) and export straight to 4-page Print PDF
	const mergedSingle = generateMergedMultiPageDocument(tplDoc, { layout: 'single-page' })
	assert.equal(mergedSingle.artboards?.length, 4)
	const texts = mergedSingle.layers.filter((l) => l.textStyle).map((l) => l.textStyle!.text)
	assert.deepEqual(texts, [
		'Claire Moreau — Editorial Director',
		'Kenji Takahashi — Print Master',
		'Elena Rossi — Art Director',
		'Lukas Lindqvist — Type Designer'
	])

	const batchPdf = await exportDocumentToPrintPdf(mergedSingle, {
		exportMode: 'pages',
		colorSpace: 'cmyk',
		cropMarks: true
	})
	assert.equal(batchPdf.pdfPageCount, 4)
	assertValidPdfXref(batchPdf.bytes)

	// Generate 2x2 N-up sheet (4 records fit on 1 sheet!)
	const mergedGrid = generateMergedMultiPageDocument(tplDoc, { layout: 'grid-2x2' })
	assert.equal(mergedGrid.artboards?.length, 1)
	assert.equal(mergedGrid.layers.filter((l) => l.textStyle).length, 4)
})
