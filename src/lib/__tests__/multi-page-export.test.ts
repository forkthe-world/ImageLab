// Multi-Page Recursive Export & Print PDF Compression Unit Tests
// --------------------------------------------------------------
// Verifies Current/All/Range page resolution, Master Page isolation per page,
// proportional multi-page target scaling, and Print PDF /DCTDecode JPEG & rasterDpi wiring.

import assert from 'node:assert/strict'
import test from 'node:test'
import { createAtelierZineDemo, DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { exportDocumentToPrintPdf } from '../editorial/pdfWriter'
import {
	buildSinglePageExportDocument,
	computeBatchPageTargetDims,
	resolveExportPageEntries
} from '../multiPageExport'

test('resolveExportPageEntries handles current, all, print ranges, and validation errors', async () => {
	const zine = await createAtelierZineDemo()

	const cur = resolveExportPageEntries(zine, {
		scope: 'current',
		rangeInput: '1-4',
		currentPageIndex: 1
	})
	assert.equal(cur.error, null)
	assert.equal(cur.entries.length, 1)
	assert.equal(cur.entries[0]!.pageNumber, 2)
	assert.ok(cur.entries[0]!.fileSlug.startsWith('02-'))

	const all = resolveExportPageEntries(zine, {
		scope: 'all',
		rangeInput: '',
		currentPageIndex: 0
	})
	assert.equal(all.error, null)
	assert.deepEqual(
		all.entries.map((e) => e.pageNumber),
		[1, 2, 3, 4]
	)

	const range = resolveExportPageEntries(zine, {
		scope: 'range',
		rangeInput: '1, 3-4',
		currentPageIndex: 0
	})
	assert.equal(range.error, null)
	assert.deepEqual(
		range.entries.map((e) => e.pageNumber),
		[1, 3, 4]
	)

	const badRange = resolveExportPageEntries(zine, {
		scope: 'range',
		rangeInput: '1, 9',
		currentPageIndex: 0
	})
	assert.ok(badRange.error)
	assert.equal(badRange.entries.length, 0)

	const emptyRange = resolveExportPageEntries(zine, {
		scope: 'range',
		rangeInput: '   ',
		currentPageIndex: 0
	})
	assert.ok(emptyRange.error)
})

test('buildSinglePageExportDocument isolates one page to (0,0) and merges Master Page layers', async () => {
	const zine = await createAtelierZineDemo()
	const p2Doc = buildSinglePageExportDocument(zine, 1)

	assert.equal(p2Doc.artboards, undefined)
	assert.equal(p2Doc.masterPages, undefined)
	assert.equal(p2Doc.width, Math.round(zine.artboards![1]!.width))
	assert.equal(p2Doc.height, Math.round(zine.artboards![1]!.height))

	// Master folio text layer for Page 2 ("02") must be resolved into the isolated page doc
	const hasFolio = p2Doc.layers.some((l) => l.kind === 'text' && l.textStyle?.text.includes('02'))
	assert.equal(hasFolio, true, 'expected Master Page folio layer resolved onto Page 2')

	// Layers strictly on Page 4 (far below Page 2) must not leak into Page 2 isolation
	const p4OnlyTable = p2Doc.layers.some((l) => Boolean(l.tableSpec))
	assert.equal(p4OnlyTable, false, 'expected Page 4 table excluded from Page 2 isolation')
})

test('computeBatchPageTargetDims scales mixed-orientation pages proportionally and clamps to 8192px', () => {
	// Uniform 2x scale preset
	assert.deepEqual(
		computeBatchPageTargetDims(600, 800, {
			scalePreset: 2,
			refPageWidth: 600,
			refPageHeight: 800,
			refTargetWidth: 1200,
			refTargetHeight: 1600
		}),
		{ width: 1200, height: 1600 }
	)

	// Custom dimensions on portrait ref (600x800 -> 300x400 = 0.5x) applied to landscape page (800x600)
	assert.deepEqual(
		computeBatchPageTargetDims(800, 600, {
			scalePreset: null,
			refPageWidth: 600,
			refPageHeight: 800,
			refTargetWidth: 300,
			refTargetHeight: 400
		}),
		{ width: 400, height: 300 }
	)

	// Safety 8192px ceiling clamp
	const huge = computeBatchPageTargetDims(4000, 3000, {
		scalePreset: 3,
		refPageWidth: 4000,
		refPageHeight: 3000,
		refTargetWidth: 12000,
		refTargetHeight: 9000
	})
	assert.equal(Math.max(huge.width, huge.height), 8192)
})

test('exportDocumentToPrintPdf emits /DCTDecode JPEG streams & forwards rasterDpi/imageQuality', async () => {
	const zine = await createAtelierZineDemo()
	const ab1 = zine.artboards![0]!
	zine.layers.push({
		id: 'pdf-jpeg-test-raster',
		name: 'Cover Photo',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: ab1.x + 20,
		y: ab1.y + 20,
		width: 200,
		height: 200,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.4,
		srcDataUrl:
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC',
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	})

	let seenOpts: { rasterDpi?: number; wantJpeg?: boolean; jpegQuality?: number } | undefined
	const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9])
	const res = await exportDocumentToPrintPdf(zine, {
		exportMode: 'pages',
		pageRange: '1-2',
		colorSpace: 'srgb',
		rasterDpi: 150,
		imageCompression: 'jpeg',
		imageQuality: 0.75,
		imageResolver: async (_layer, _doc, opts) => {
			seenOpts = opts
			return {
				width: 2,
				height: 2,
				rgba: new Uint8Array([
					255, 100, 20, 255, 255, 100, 20, 255, 255, 100, 20, 255, 255, 100, 20, 255
				]),
				jpegBytes: fakeJpeg
			}
		}
	})

	assert.equal(res.pdfPageCount, 2)
	assert.deepEqual(seenOpts, { rasterDpi: 150, wantJpeg: true, jpegQuality: 0.75 })
	const ascii = new TextDecoder('latin1').decode(res.bytes)
	assert.ok(ascii.includes('/Filter /DCTDecode'), 'expected /DCTDecode JPEG XObject stream in PDF')
	assert.ok(ascii.includes('/ColorSpace /DeviceRGB'), 'expected /DeviceRGB colorspace for JPEG PDF')
})
