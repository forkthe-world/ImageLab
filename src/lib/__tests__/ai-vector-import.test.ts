// Adobe Illustrator (.ai) & Shared PDF Native Vector Extractor Unit Tests
// -----------------------------------------------------------------------
// Verifies PDF.js v6.5 operator-stream vector extraction (cubic/quadratic Béziers, CMYK/RGB/Gray
// colors, dashes, transforms, clipping paths, Illustrator OCG named layers, shading fallback),
// .ai format sniffing (PDF-compat, CC no-PDF stub, legacy PostScript), legacy PostScript .ai
// parsing, and .ilb container round-trip fidelity.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { buildPdfSinglePageDocument, type PdfRenderedPagePayload } from '../pdfImportMath'
import {
	dispatchAiImportBytes,
	isAiFileName,
	parseLegacyAiPostScript,
	sniffAiFormat
} from '../vector/aiLegacyParser'
import {
	extractVectorLayersFromPdfOpList,
	PDF_DRAW_OPS,
	type PdfOcgInfo,
	type PdfOpsTable
} from '../vector/pdfVectorExtractor'
import type { VectorPathNode } from '../vector/vectorTypes'

const MOCK_OPS: PdfOpsTable = {
	save: 10,
	restore: 11,
	transform: 12,
	constructPath: 91,
	stroke: 20,
	closeStroke: 21,
	fill: 22,
	eoFill: 23,
	fillStroke: 24,
	eoFillStroke: 25,
	closeFillStroke: 26,
	closeEOFillStroke: 27,
	endPath: 28,
	clip: 29,
	eoClip: 30,
	setLineWidth: 2,
	setLineCap: 3,
	setLineJoin: 4,
	setMiterLimit: 5,
	setDash: 6,
	setGState: 9,
	setFillRGBColor: 59,
	setStrokeRGBColor: 58,
	setFillCMYKColor: 61,
	setStrokeCMYKColor: 60,
	setFillGray: 57,
	setStrokeGray: 56,
	setFillTransparent: 94,
	setStrokeTransparent: 95,
	shadingFill: 68,
	beginMarkedContentProps: 70,
	endMarkedContent: 71
}

function enc(text: string): Uint8Array {
	return new TextEncoder().encode(text)
}

test('isAiFileName and sniffAiFormat classify modern PDF-compat, CC stub, and legacy PostScript .ai', () => {
	assert.equal(isAiFileName('brand-logo.ai'), true)
	assert.equal(isAiFileName('  POSTER_V2.AI '), true)
	assert.equal(isAiFileName('magazine.pdf'), false)

	assert.equal(
		sniffAiFormat(enc('%PDF-1.6\n1 0 obj\n<< /Type /Catalog >>\n%%EOF')),
		'pdf-compatible'
	)
	assert.equal(
		sniffAiFormat(
			enc('%PDF-1.5\n(This is an Adobe Illustrator File that was saved without PDF Content)\n%%EOF')
		),
		'cc-no-pdf-stub'
	)
	assert.equal(
		sniffAiFormat(
			enc('%!PS-Adobe-3.0\n%%Creator: Adobe Illustrator(R) 8.0\n%%BoundingBox: 0 0 200 200')
		),
		'legacy-postscript'
	)
	assert.equal(sniffAiFormat(enc('not-a-valid-file')), 'unknown')
})

test('extractVectorLayersFromPdfOpList extracts cubic/quadratic paths, CMYK/RGB, dashes, clips & OCG layers', () => {
	// PDF 200x200 pt page mapped 1:1 into top-left 200x200 px canvas (flip Y: [1, 0, 0, -1, 0, 200])
	const viewportTransform = [1, 0, 0, -1, 0, 200] as const

	// Layer 1 ("Backdrop"): filled CMYK rectangle via constructPath + DrawOPS
	const rectData = new Float32Array([
		PDF_DRAW_OPS.moveTo,
		10,
		10,
		PDF_DRAW_OPS.lineTo,
		190,
		10,
		PDF_DRAW_OPS.lineTo,
		190,
		190,
		PDF_DRAW_OPS.lineTo,
		10,
		190,
		PDF_DRAW_OPS.closePath
	])

	// Layer 2 ("Hero Curves"): stroked cubic + quadratic Bézier curve with dash & clip
	const clipRectData = new Float32Array([
		PDF_DRAW_OPS.moveTo,
		20,
		20,
		PDF_DRAW_OPS.lineTo,
		180,
		20,
		PDF_DRAW_OPS.lineTo,
		180,
		180,
		PDF_DRAW_OPS.lineTo,
		20,
		180,
		PDF_DRAW_OPS.closePath
	])
	const curveData = new Float32Array([
		PDF_DRAW_OPS.moveTo,
		30,
		40,
		PDF_DRAW_OPS.curveTo,
		60,
		140,
		120,
		140,
		150,
		40,
		PDF_DRAW_OPS.quadraticCurveTo,
		160,
		100,
		170,
		60
	])

	const fnArray: number[] = [
		// OCG Layer 1: Backdrop
		MOCK_OPS.beginMarkedContentProps!,
		MOCK_OPS.save,
		MOCK_OPS.setFillCMYKColor!,
		MOCK_OPS.constructPath,
		MOCK_OPS.restore,
		MOCK_OPS.endMarkedContent!,

		// OCG Layer 2: Hero Curves (hidden initially, dashed RGB stroke + clip + shading marker)
		MOCK_OPS.beginMarkedContentProps!,
		MOCK_OPS.save,
		MOCK_OPS.constructPath, // clip path
		MOCK_OPS.clip,
		MOCK_OPS.setStrokeRGBColor,
		MOCK_OPS.setLineWidth,
		MOCK_OPS.setLineCap,
		MOCK_OPS.setLineJoin,
		MOCK_OPS.setDash,
		MOCK_OPS.setGState!,
		MOCK_OPS.constructPath,
		MOCK_OPS.shadingFill!,
		MOCK_OPS.restore,
		MOCK_OPS.endMarkedContent!
	]

	const argsArray: unknown[][] = [
		['OC', { id: 'oc-bg' }],
		[],
		[0, 0.5, 0.85, 0.1], // warm copper CMYK
		[MOCK_OPS.fill, [rectData], [10, 10, 190, 190]],
		[],
		[],

		['OC', { id: 'oc-curves' }],
		[],
		[MOCK_OPS.endPath, [clipRectData], [20, 20, 180, 180]],
		[],
		['#c4681e'],
		[3],
		[1], // round cap
		[1], // round join
		[[6, 3], 1],
		[
			[
				['CA', 0.8],
				['BM', 'Multiply']
			]
		],
		[MOCK_OPS.stroke, [curveData], [30, 40, 170, 140]],
		['Sh1'],
		[],
		[]
	]

	const ocgMap = new Map<string, PdfOcgInfo>([
		['oc-bg', { id: 'oc-bg', name: 'Backdrop', visible: true }],
		['oc-curves', { id: 'oc-curves', name: 'Hero Curves', visible: false }]
	])

	const result = extractVectorLayersFromPdfOpList({
		fnArray,
		argsArray,
		ops: MOCK_OPS,
		viewportTransform,
		pageWidthPx: 200,
		pageHeightPx: 200,
		pageNumber: 1,
		ocgMap
	})

	assert.equal(result.stats.pathCount, 2)
	assert.equal(result.stats.ocgLayerCount, 2)
	assert.equal(result.stats.hadComplexShading, true)
	assert.equal(result.layers.length, 2)

	const bgLayer = result.layers.find((l) => l.name === 'Backdrop')
	const curveLayer = result.layers.find((l) => l.name === 'Hero Curves')
	assert.ok(bgLayer && bgLayer.kind === 'svg' && bgLayer.vectorScene)
	assert.ok(curveLayer && curveLayer.kind === 'svg' && curveLayer.vectorScene)
	assert.equal(bgLayer.visible, true)
	assert.equal(curveLayer.visible, false)

	// Verify cubic + promoted quadratic Bézier handles and stroke appearance survived cleanly
	const curveNode = curveLayer.vectorScene.root.children[0] as VectorPathNode
	assert.equal(curveNode.type, 'path')
	assert.equal(curveNode.path.subPaths[0]!.nodes.length, 3)
	assert.ok(
		Math.hypot(
			curveNode.path.subPaths[0]!.nodes[0]!.outX,
			curveNode.path.subPaths[0]!.nodes[0]!.outY
		) > 1
	)
	assert.ok(curveNode.clipPath, 'Active clip path should be attached to clipped vector node')
	const stroke = curveNode.appearance.strokes[0]!
	assert.equal(stroke.cap, 'round')
	assert.equal(stroke.join, 'round')
	assert.equal(stroke.width, 3)
	assert.deepEqual(stroke.dashArray, [6, 3])
	assert.equal(curveNode.blendMode, 'multiply')

	// Verify buildPdfSinglePageDocument emits pure editable vectors without mandatory raster when clean
	const payload: PdfRenderedPagePayload = {
		pageNumber: 1,
		widthPx: 200,
		heightPx: 200,
		widthPt: 200,
		heightPt: 200,
		dpi: 72,
		bleedMm: null,
		srcDataUrl: '',
		textLines: [],
		vectorLayers: result.layers,
		vectorStats: {
			pathCount: 2,
			ocgLayerCount: 2,
			hadComplexShading: false,
			truncated: false
		}
	}
	const vecDoc = buildPdfSinglePageDocument('brand.ai', payload, {
		backdrop: 'transparent'
	})
	assert.equal(vecDoc.layers.length, 2)
	assert.equal(vecDoc.layers[0]!.kind, 'svg')
})

test('parseLegacyAiPostScript parses multi-layer AI v8 PostScript paths & round-trips via .ilb', async () => {
	const legacyAi = [
		'%!PS-Adobe-3.0',
		'%%Creator: Adobe Illustrator(R) 8.0',
		'%%BoundingBox: 0 0 300 200',
		'%%EndComments',
		'%AI5_BeginLayer',
		'1 1 1 1 0 0 0 79 128 255 Lb',
		'(Paper Card) Ln',
		'0 0.05 0.12 0.02 k',
		'20 20 m',
		'280 20 l',
		'280 180 l',
		'20 180 l',
		'f',
		'%AI5_EndLayer',
		'%AI5_BeginLayer',
		'1 1 1 1 0 0 0 255 79 79 Lb',
		'(Copper Ribbon) Ln',
		'0.77 0.41 0.12 XA',
		'4 w',
		'1 J',
		'1 j',
		'40 60 m',
		'100 160 200 160 260 60 c',
		'S',
		'%AI5_EndLayer',
		'%%EOF'
	].join('\n')

	const bytes = enc(legacyAi)
	const doc = parseLegacyAiPostScript(bytes, 'atelier-badge.ai')
	assert.equal(doc.name, 'atelier-badge')
	assert.equal(doc.layers.length, 2)
	assert.equal(doc.layers[0]!.name, 'Paper Card')
	assert.equal(doc.layers[1]!.name, 'Copper Ribbon')
	assert.ok(doc.layers[0]!.vectorScene)
	assert.ok(doc.layers[1]!.vectorScene)

	// Verify dispatchAiImportBytes routes legacy PS directly to onDocument and PDF-compat to dialog
	let dispatchedDocLayers = 0
	dispatchAiImportBytes('atelier-badge.ai', bytes, {
		onDocument: (d) => {
			dispatchedDocLayers = d.layers.length
		},
		onOpenPdfDialog: () => assert.fail('Legacy PS .ai should not route to PDF dialog'),
		onError: (msg) => assert.fail(msg)
	})
	assert.equal(dispatchedDocLayers, 2)

	let openedDialog = false
	dispatchAiImportBytes('modern.ai', enc('%PDF-1.7\n%%EOF'), {
		onDocument: () => assert.fail('PDF-compat .ai should route to dialog'),
		onOpenPdfDialog: () => {
			openedDialog = true
		},
		onError: (msg) => assert.fail(msg)
	})
	assert.equal(openedDialog, true)

	// Verify .ilb save/reload round-trip fidelity
	const saved = await saveProjectContainer(doc)
	const reloaded = await loadProjectContainer(saved)
	assert.equal(reloaded.layers.length, 2)
	assert.equal(reloaded.layers[1]!.name, 'Copper Ribbon')
	assert.ok(reloaded.layers[1]!.vectorScene)
})
