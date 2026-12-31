// Raster Canvas Bounds, Selection Clipboard & Live FX Unit Tests
// --------------------------------------------------------------
// Description: Verifies tight content bounding boxes (Photoshop / Illustrator / InDesign
// unified rules), content-pivot rotation & resize math, Smart Guides & alignment on tight
// painted artwork, unbounded raster auto-expansion, in-place selection clipboard pasting,
// and live GPU Layer FX cache invalidation + soft-stroke SDF threshold contracts.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { getLayerHandles, layerPxToArt } from '../../components/studio/viewport/viewportGeometry'
import {
	computeLayerMoveDrag,
	computeLayerResizeDrag,
	computeLayerRotateDrag
} from '../../components/studio/viewport/viewportTransform'
import {
	clearCachedContentBounds,
	computeRgbaContentBounds,
	getEffectiveLocalBounds,
	getLayerContentArtboardAabb,
	getLayerContentFrame,
	setCachedContentBounds,
	solveLayerOriginForAnchor
} from '../contentBounds'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { createDefaultPictureFrameSpec } from '../editorial/pictureFrame'
import { computeAlignedLayerPatches, computeDistributedLayerPatches } from '../layerAlign'
import { cloneClipboardLayersForDoc, type LayerClipboardPayload } from '../layerClipboard'
import { computeExpandedPaintRect } from '../rasterBounds'
import type { Layer, StudioDocument } from '../types'

const FAKE_PNG =
	'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function makeRasterLayer(overrides: Partial<Layer> = {}): Layer {
	return {
		id: overrides.id ?? 'layer-1',
		name: overrides.name ?? 'Paint 1',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 0,
		y: 0,
		width: 1024,
		height: 1024,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		srcDataUrl: FAKE_PNG,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {},
		...overrides
	}
}

test('computeRgbaContentBounds handles empty, sparse, and downsampled RGBA buffers', () => {
	const empty = new Uint8ClampedArray(64 * 64 * 4)
	assert.equal(computeRgbaContentBounds(empty, 64, 64), null)

	// 1:1 scan with exact painted rect [10..24] x [15..29] (15x15)
	const rgba = new Uint8ClampedArray(64 * 64 * 4)
	for (let y = 15; y <= 29; y++) {
		for (let x = 10; x <= 24; x++) {
			const off = (y * 64 + x) * 4
			rgba[off] = 200
			rgba[off + 3] = 255
		}
	}
	assert.deepEqual(computeRgbaContentBounds(rgba, 64, 64, 64, 64), {
		x: 10,
		y: 15,
		width: 15,
		height: 15
	})

	// Downsampled projection (64 -> 1024) conservatively pads outward so AA edges are never clipped
	const proj = computeRgbaContentBounds(rgba, 64, 64, 1024, 1024)
	assert.ok(proj)
	assert.ok(proj.x <= 10 * 16)
	assert.ok(proj.y <= 15 * 16)
	assert.ok(proj.x + proj.width >= 25 * 16)
	assert.ok(proj.y + proj.height >= 30 * 16)
})

test('Unified 3-discipline bounds: blank raster=null, tight raster=pixels, editorial frame=frame, vector=artwork', () => {
	clearCachedContentBounds()

	// Empty blank raster layer shows NO Move box or handles
	const blank = makeRasterLayer({ id: 'blank', srcDataUrl: undefined })
	assert.equal(getEffectiveLocalBounds(blank), null)
	assert.equal(getLayerContentFrame(blank), null)
	assert.deepEqual(getLayerHandles(blank, 1), [])

	// Workspace raster layer with cached sparse paint stroke wraps tight pixels
	const painted = makeRasterLayer({ id: 'painted', width: 1024, height: 1024 })
	setCachedContentBounds('painted', FAKE_PNG, 1024, 1024, {
		x: 200,
		y: 300,
		width: 120,
		height: 80
	})
	const pFrame = getLayerContentFrame(painted)
	assert.ok(pFrame)
	assert.equal(pFrame.cx, 260)
	assert.equal(pFrame.cy, 340)
	assert.equal(pFrame.w, 120)
	assert.equal(pFrame.h, 80)
	const pAabb = getLayerContentArtboardAabb(painted)
	assert.deepEqual(pAabb, { x: 200, y: 300, width: 120, height: 80 })
	const handles = getLayerHandles(painted, 1)
	assert.equal(handles.length, 9)
	const nw = handles.find((h) => h.kind === 'nw')!
	const se = handles.find((h) => h.kind === 'se')!
	assert.equal(Math.round(nw.ax), 200)
	assert.equal(Math.round(nw.ay), 300)
	assert.equal(Math.round(se.ax), 320)
	assert.equal(Math.round(se.ay), 380)

	// InDesign Picture Frame keeps explicit container frame even when raster has empty alpha
	const frameLayer = makeRasterLayer({
		id: 'pic-frame',
		x: 40,
		y: 60,
		width: 400,
		height: 300,
		srcDataUrl: undefined,
		frameSpec: createDefaultPictureFrameSpec({ emptyPlaceholder: true })
	})
	assert.deepEqual(getEffectiveLocalBounds(frameLayer), { x: 0, y: 0, width: 400, height: 300 })

	// Illustrator Vector layer keeps exact analytical bounds
	const vecLayer = makeRasterLayer({
		id: 'vec',
		kind: 'svg',
		x: 80,
		y: 90,
		width: 240,
		height: 160,
		srcDataUrl: undefined
	})
	assert.deepEqual(getEffectiveLocalBounds(vecLayer), { x: 0, y: 0, width: 240, height: 160 })

	// Adjustment layer has no bounding frame
	const adjLayer = makeRasterLayer({ id: 'adj', kind: 'adjustment' })
	assert.equal(getLayerContentFrame(adjLayer), null)
	clearCachedContentBounds()
})

test('Content-pivot rotation and opposite-corner resize keep anchors locked to <0.02px', () => {
	clearCachedContentBounds()
	const painted = makeRasterLayer({
		id: 'rot-layer',
		x: 0,
		y: 0,
		width: 1024,
		height: 1024,
		rotation: 0
	})
	const localRect = { x: 100, y: 600, width: 120, height: 80 }
	setCachedContentBounds('rot-layer', FAKE_PNG, 1024, 1024, localRect)
	const frame = getLayerContentFrame(painted)!
	assert.equal(frame.cx, 160)
	assert.equal(frame.cy, 640)

	// Rotate 90° around content center (160, 640) — content center must stay pinned!
	const startAngle = -Math.PI / 2
	const rotRes = computeLayerRotateDrag({
		origRot: 0,
		cx: frame.cx,
		cy: frame.cy,
		startAngle,
		ax: frame.cx + 100,
		ay: frame.cy,
		shiftKey: false,
		origLayer: painted,
		pivotLocal: { lx: 160, ly: 640 }
	})
	assert.equal(rotRes.rotation, 90)
	const rotated: Layer = {
		...painted,
		x: rotRes.x!,
		y: rotRes.y!,
		rotation: rotRes.rotation
	}
	const afterCenter = layerPxToArt(rotated, 160, 640)
	assert.ok(Math.abs(afterCenter.ax - 160) < 0.02, `cx drifted: ${afterCenter.ax}`)
	assert.ok(Math.abs(afterCenter.ay - 640) < 0.02, `cy drifted: ${afterCenter.ay}`)

	// Resize SE handle on rotated layer (+30°): opposite NW local corner (100, 600) must stay pinned!
	const tilted = makeRasterLayer({
		id: 'tilt-resize',
		x: 25,
		y: -15,
		width: 1024,
		height: 1024,
		rotation: 30
	})
	setCachedContentBounds('tilt-resize', FAKE_PNG, 1024, 1024, localRect)
	const nwBefore = layerPxToArt(tilted, 100, 600)
	const seBefore = layerPxToArt(tilted, 220, 680)
	const resizeRes = computeLayerResizeDrag({
		origLayer: tilted,
		allLayers: [tilted],
		handle: 'se',
		startAx: seBefore.ax,
		startAy: seBefore.ay,
		ax: seBefore.ax + 50,
		ay: seBefore.ay + 30,
		docWidth: 1024,
		docHeight: 1024,
		guides: [],
		zoom: 1,
		shiftKey: false,
		altKey: false,
		snapEnabled: false
	})
	const resized: Layer = { ...tilted, ...resizeRes.patch }
	const nwAfter = layerPxToArt(resized, 100, 600)
	assert.ok(
		Math.abs(nwAfter.ax - nwBefore.ax) < 0.05,
		`NW X drifted: ${nwAfter.ax} vs ${nwBefore.ax}`
	)
	assert.ok(
		Math.abs(nwAfter.ay - nwBefore.ay) < 0.05,
		`NW Y drifted: ${nwAfter.ay} vs ${nwBefore.ay}`
	)

	// Flipped layer (scaleX = -1) dragging E handle pins local right edge (x=220 -> artboard left edge)
	const flipped = makeRasterLayer({
		id: 'flip-resize',
		x: 0,
		y: 0,
		width: 1024,
		height: 1024,
		scaleX: -1,
		scaleY: 1,
		rotation: 0
	})
	setCachedContentBounds('flip-resize', FAKE_PNG, 1024, 1024, localRect)
	const artLeftBefore = layerPxToArt(flipped, 220, 640)
	const artRightBefore = layerPxToArt(flipped, 100, 640)
	assert.ok(artLeftBefore.ax < artRightBefore.ax)
	const flipRes = computeLayerResizeDrag({
		origLayer: flipped,
		allLayers: [flipped],
		handle: 'e',
		startAx: artRightBefore.ax,
		startAy: artRightBefore.ay,
		ax: artRightBefore.ax + 60,
		ay: artRightBefore.ay,
		docWidth: 1024,
		docHeight: 1024,
		guides: [],
		zoom: 1,
		shiftKey: false,
		altKey: false,
		snapEnabled: false
	})
	const afterFlip: Layer = { ...flipped, ...flipRes.patch }
	const artLeftAfter = layerPxToArt(afterFlip, 220, 640)
	assert.ok(Math.abs(artLeftAfter.ax - artLeftBefore.ax) <= 1)
	assert.ok(afterFlip.scaleX < 0)

	// solveLayerOriginForAnchor exact roundtrip
	const solved = solveLayerOriginForAnchor(
		{ width: 1024, height: 1024, scaleX: 1.5, scaleY: 0.75, rotation: 42 },
		310,
		420,
		500,
		600
	)
	const verifyPt = layerPxToArt(
		{ ...painted, x: solved.x, y: solved.y, scaleX: 1.5, scaleY: 0.75, rotation: 42 },
		310,
		420
	)
	assert.ok(Math.abs(verifyPt.ax - 500) < 1e-6)
	assert.ok(Math.abs(verifyPt.ay - 600) < 1e-6)
	clearCachedContentBounds()
})

test('Smart Guides move snap and Align/Distribute operate on tight painted content bounds', () => {
	clearCachedContentBounds()
	const painted = makeRasterLayer({ id: 'hero', x: 0, y: 0, width: 1024, height: 1024 })
	setCachedContentBounds('hero', FAKE_PNG, 1024, 1024, { x: 100, y: 100, width: 100, height: 100 })
	const emptySibling = makeRasterLayer({ id: 'empty-sib', srcDataUrl: undefined })

	// Move painted box (center X=150) by +360 -> 510, within 6px of artboard center X=512 -> snaps +2px!
	const moveRes = computeLayerMoveDrag({
		items: [{ id: 'hero', origX: 0, origY: 0 }],
		primaryLayer: painted,
		allLayers: [painted, emptySibling],
		rawDx: 360,
		rawDy: 0,
		docWidth: 1024,
		docHeight: 1024,
		guides: [],
		zoom: 1,
		altKey: false,
		snapEnabled: true
	})
	assert.equal(moveRes.patches.hero?.x, 362)
	assert.equal(moveRes.snapX, 512)

	// Center on Canvas aligns painted 100x100 artwork to center 512 (not raw 1024 box!)
	const centerPatch = computeAlignedLayerPatches([painted], ['hero'], 1024, 1024, 'center-h')
	assert.equal(centerPatch.hero?.x, 362)

	// Distribute 3 full-workspace layers by their painted tight boxes
	const a = makeRasterLayer({ id: 'da', x: 0, y: 0, width: 1024, height: 1024 })
	const b = makeRasterLayer({ id: 'db', x: 0, y: 0, width: 1024, height: 1024 })
	const c = makeRasterLayer({ id: 'dc', x: 0, y: 0, width: 1024, height: 1024 })
	setCachedContentBounds('da', FAKE_PNG, 1024, 1024, { x: 100, y: 100, width: 100, height: 100 })
	setCachedContentBounds('db', FAKE_PNG, 1024, 1024, { x: 250, y: 100, width: 100, height: 100 })
	setCachedContentBounds('dc', FAKE_PNG, 1024, 1024, { x: 700, y: 100, width: 100, height: 100 })
	const dist = computeDistributedLayerPatches([a, b, c], ['da', 'db', 'dc'], 'h')
	// Span 100..800 = 700, widths = 300 -> gap = 200 -> db content should start at 400 (+150 shift)
	assert.equal(dist.db?.x, 150)
	clearCachedContentBounds()
})

test('computeExpandedPaintRect keeps full-workspace layers untouched and expands cutouts/moved layers', () => {
	const full = makeRasterLayer({ x: 0, y: 0, width: 1024, height: 1024 })
	assert.equal(computeExpandedPaintRect(full, 1024, 1024, { ax: 500, ay: 500, marginPx: 32 }), null)

	// Legacy cropped selection cutout expands to cover full workspace
	const cutout = makeRasterLayer({ x: 200, y: 150, width: 300, height: 250 })
	assert.deepEqual(computeExpandedPaintRect(cutout, 1024, 1024, { ax: 50, ay: 50, marginPx: 20 }), {
		x: 0,
		y: 0,
		width: 1024,
		height: 1024
	})

	// Moved raster layer expands to union so overhang pixels are preserved AND left workspace is paintable
	const moved = makeRasterLayer({ x: 400, y: 0, width: 1024, height: 1024 })
	assert.deepEqual(
		computeExpandedPaintRect(moved, 1024, 1024, { ax: 120, ay: 300, marginPx: 24 }),
		{ x: 0, y: 0, width: 1424, height: 1024 }
	)

	// Rotated raster layer expands to cover rotated AABB + workspace
	const rotated = makeRasterLayer({ x: 100, y: 100, width: 400, height: 200, rotation: 35 })
	const expRot = computeExpandedPaintRect(rotated, 1024, 1024)
	assert.ok(expRot)
	assert.ok(expRot.x <= 0 && expRot.y <= 0)
	assert.ok(expRot.x + expRot.width >= 1024 && expRot.y + expRot.height >= 1024)
})

test('cloneClipboardLayersForDoc pastes selectionCutout in-place (offset 0) while offsetting full layer copy', () => {
	const baseLayer = makeRasterLayer({ id: 'src-1', x: 0, y: 0, width: 1024, height: 1024 })
	const dstDoc = {
		id: 'doc-1',
		width: 1024,
		height: 1024,
		layers: [],
		groups: []
	} as unknown as StudioDocument
	const selPayload: LayerClipboardPayload = {
		format: 'imagelab-layers',
		version: 1,
		sourceDocId: 'doc-1',
		copiedAt: Date.now(),
		selectionCutout: true,
		layers: [baseLayer]
	}
	const pastedInPlace = cloneClipboardLayersForDoc(selPayload, dstDoc)
	assert.equal(pastedInPlace.layers.length, 1)
	assert.equal(pastedInPlace.layers[0]!.x, 0)
	assert.equal(pastedInPlace.layers[0]!.y, 0)

	const layerPayload: LayerClipboardPayload = {
		...selPayload,
		selectionCutout: undefined
	}
	const pastedLayer = cloneClipboardLayersForDoc(layerPayload, dstDoc)
	assert.equal(pastedLayer.layers[0]!.x, 16)
	assert.equal(pastedLayer.layers[0]!.y, 16)
})

test('Live FX hardening & selection-aware shortcut wiring contracts stay intact in source', () => {
	const root = process.cwd()
	const fxRunner = readFileSync(resolve(root, 'src/lib/webgl/layerFxRunner.ts'), 'utf8')
	const compositor = readFileSync(resolve(root, 'src/lib/webgl/compositor.ts'), 'utf8')
	const pointerDown = readFileSync(
		resolve(root, 'src/components/studio/viewport/viewportPointerDown.ts'),
		'utf8'
	)
	const studioRoot = readFileSync(resolve(root, 'src/components/studio/StudioRoot.tsx'), 'utf8')

	// Soft raster stroke JFA SDF threshold + tight contentBoxUv
	assert.ok(fxRunner.includes("layer.kind === 'raster' ? 0.12 : 0.45"))
	assert.ok(fxRunner.includes('invalidateLayer(layerId: string)'))
	assert.ok(fxRunner.includes('contentBoxUv'))

	// Monotonic per-layer revision invalidating SDF + filterCache on commit & texture reload + live mask FX
	assert.ok(compositor.includes('layerContentRev'))
	assert.ok(compositor.includes('invalidateLayerContentCaches'))
	assert.ok(compositor.includes('isLiveRasterHere || isLiveMaskHere'))

	// Auto-expand painting + Option A FX inheritance when painting above non-raster layer
	assert.ok(pointerDown.includes('ensureExpandedRasterForStroke'))
	assert.ok(pointerDown.includes('Painting on new layer with inherited FX'))

	// Selection-aware Ctrl+X / Ctrl+C / Ctrl+Shift+C / Ctrl+Shift+J routing
	assert.ok(studioRoot.includes('cutSelectionToClipboard'))
	assert.ok(studioRoot.includes('copySelectionToClipboard'))
	assert.ok(studioRoot.includes('cutSelectionToLayer'))
})
