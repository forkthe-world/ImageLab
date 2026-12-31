// ImageLab Core Unit Tests
// ------------------------
// Description: Verifies pricing, prompt builders, byte-preserving mask invariant, .imagelab ZIP SHA-256, SVG sanitizer, and command palette.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { buildDerivedAiFilterLayer, insertAiFilterLayerAbove } from '../aiLayerStack'
import { requestStudioConfirm, useConfirmStore } from '../confirmDialog'
import { PALETTE_COMMANDS, buildDynamicLayerCommands, matchCommands } from '../commandPalette'
import {
	clampSelectionToCanvas,
	isPointInSelection,
	normalizeLassoSelection,
	normalizeSelectionRect,
	smoothLassoPoints,
	snapSegmentAngle45
} from '../selectionOps'
import {
	buildToolFlyoutOptions,
	clampFlyoutTop,
	cycleMarqueeShape,
	type ToolFlyoutContext
} from '../../components/studio/toolVariants'
import {
	buildRasterizedLayerRecord,
	computeLayersUnionBounds,
	stripSourceKindModules
} from '../layerRasterize'
import { computeScaledExportDims, formatByteSize } from '../exportUtils'
import {
	clampContextMenuPos,
	clampLayerPanelWidth
} from '../../components/studio/layers/layerPanelConstants'
import { inferActiveLayerModules, resolveHistoryOpFeature } from '../layerModules'
import {
	artToLayerPx,
	clampViewportZoom,
	computeRulerStep,
	computeWheelZoomFactor,
	cursorForCropHandle,
	cursorForHandle,
	getLayerHandles,
	getRulerThemePalette,
	hitTestCropHandle,
	localToArt
} from '../../components/studio/viewport/viewportGeometry'
import { computeSymmetryPoints, resolvePressureScale } from '../brushGeometry'
import { computePatternTilePlacements } from '../patternMaker'
import { buildVectorShapeSvg } from '../vectorShapes'
import { buildAovPackZip } from '../aovExport'
import {
	applyCanvasCrop,
	applyCanvasResize,
	computeVisibleLayersBounds,
	fitCropRectToAspect,
	parseCropAspect,
	updateCropRectByHandle
} from '../canvasCrop'
import { computeHistoryCoalesceKey, pushCoalescedHistory } from '../historyCoalesce'
import { ContainerFormatError, validateAndNormalizeProjectV1 } from '../containerMigrations'
import {
	defaultProjectFileName,
	isBrushBundleFileName,
	isProjectFileName,
	loadProjectContainer,
	saveProjectContainer
} from '../container'
import { loadProjectContainerAsync, saveProjectContainerAsync } from '../containerClient'
import { createBlankDocument, DEFAULT_ADJUSTMENTS, DEFAULT_POST_FX } from '../demoProjects'
import {
	CANVAS_FORMAT_TEMPLATES,
	clampCanvasPixels,
	createCustomDocument,
	createDocumentFromImages,
	pixelsToUnit,
	stripFileExtension,
	unitToPixels
} from '../documentFactory'
import { computeDocumentIdsToClose, isDocumentDirty } from '../documentTabs'
import { evaluateDarkroomRgb } from '../darkroomMath'
import { buildGroupMap, resolveEffectiveLayerProps } from '../layerGroups'
import { computeAlignedLayerPatches, computeDistributedLayerPatches } from '../layerAlign'
import { filterLayers } from '../layerFilter'
import { computeHistogramBins } from '../scopes'
import { clearDocFileHandle, getDocNativePath, setDocNativePath } from '../fileHandles'
import {
	getPathBasename,
	getRuntimePlatform,
	isTauriRuntime,
	joinNativePath,
	setDesktopWindowTitle,
	subscribeDesktopCloseRequested,
	subscribeTauriDesktopEvents,
	takeTauriStartupFiles
} from '../platform'
import {
	computeRangeSelection,
	normalizeSelectedIds,
	reorderLayerBlock,
	stepLayerBlockOrder,
	toggleSelectionId
} from '../layerSelection'
import { compositeMaskedRgba, preserveAlphaChannelRgba } from '../maskComposite'
import {
	applyPerceptionUv,
	buildAlphaWeightMask,
	computeAspectFitTransform,
	computePadPlan,
	computeRgbaEdgeField,
	computeUnpadRect,
	convertUvTransformToLayerBox,
	estimateMaskedEdgeTransform,
	estimatePerceptionTransformFromEdges,
	pickClosestAspectRatio,
	premultiplyTransparentRgba,
	remapPerceptionTransformBetweenBoxes,
	resolveExplodeBackgroundTransform,
	resolvePerceptionTargetDims
} from '../perceptionAlign'
import {
	ASPECT_RATIOS,
	computeCanvasDims,
	computeUsageCostUsd,
	estimateRequestCost
} from '../pricing'
import {
	buildCutoutPrompt,
	buildExplodePrompt,
	buildGeneratePrompt,
	buildPerceptionPrompt,
	buildRelightPolishPrompt,
	summarizeRelightLights
} from '../prompts'
import { formatSliderReadout, parseSliderInput } from '../sliderMath'
import { buildMaskFromSegColorRgba, extractCutoutFromMaskRgba } from '../segmentationMask'
import { extractEditableSvgLayers, sanitizeSvgMarkup } from '../svgParser'
import {
	applyLookToDocument,
	extractLookFromDocument,
	filterAndSortShootItems,
	getSidecarNameForPhoto,
	isSupportedShootImage,
	mergeScannedShootEntries,
	type ShootItem
} from '../shootLibrary'
import {
	TOOL_CURSOR_SPEC,
	buildCssCursorValue,
	computeCursorHotspot,
	getToolCssCursor
} from '../toolCursors'
import { computeNormalRotMat2, decodeNormalSample, transformNormalXY } from '../webgl/normalMath'
import {
	acesToneMapChannel,
	applyDelightRgb,
	computeCalibratedWorldDepth,
	computeLayerBaseZ,
	computeLightZWeights,
	computePointShadowProjectionT,
	evaluateClearcoatLobe,
	evaluateDirectCookTorrance,
	evaluateSubsurfaceWrap,
	fresnelSchlickRgb,
	linearChannelToSrgb,
	srgbChannelToLinear,
	toneMapAgX,
	toneMapPbrNeutral
} from '../webgl/pbrMath'
import {
	packWorkspaceSnapshot,
	slicesShallowEqual,
	unpackWorkspaceSnapshot,
	type PersistedWorkspaceSlice
} from '../workspacePersistence'

test('pricing: verified NB3 token math and 14 aspect ratios', () => {
	assert.equal(ASPECT_RATIOS.length, 14)
	const oneK = computeUsageCostUsd({ promptTokens: 0, reasoningTokens: 0, imageTokens: 1120 })
	assert.ok(Math.abs(oneK - 0.0336) < 1e-6)

	const eightK = computeUsageCostUsd({ promptTokens: 0, reasoningTokens: 0, imageTokens: 11340 })
	assert.ok(Math.abs(eightK - 0.3402) < 1e-6)

	const withSearch = estimateRequestCost({
		resolution: '1K',
		layerCount: 1,
		effort: 'none',
		webSearch: true,
		promptChars: 120
	})
	const withoutSearch = estimateRequestCost({
		resolution: '1K',
		layerCount: 1,
		effort: 'none',
		webSearch: false,
		promptChars: 120
	})
	assert.ok(Math.abs(withSearch - withoutSearch - 0.014) < 1e-6)

	for (const ar of ASPECT_RATIOS) {
		const dims = computeCanvasDims(ar, '1K')
		assert.ok(dims.width >= 128 && dims.height >= 128)
	}
})

test('prompts: brand HEX, fonts, references, and layer decomposition', () => {
	const p = buildGeneratePrompt('Minimalist ceramic vase', {
		transparent: true,
		brandKit: {
			swatches: [{ id: '1', name: 'Cobalt', hex: '#2563eb' }],
			fonts: ['DM Serif Display']
		},
		references: [
			{
				id: 'r1',
				label: 'Studio Lamp',
				role: 'style',
				dataUrl: 'data:image/png;base64,AA==',
				enabled: true
			}
		]
	})
	assert.match(p, /#2563eb/)
	assert.match(p, /DM Serif Display/)
	assert.match(p, /Reference 1 \(style\): Studio Lamp/)
	assert.match(p, /4-channel RGBA PNG/)

	const ex = buildExplodePrompt('Desert poster', { layerCount: 4, hasSourceImage: true })
	assert.match(ex, /4 separate full-canvas registered layers/)
	assert.match(ex, /Decompose the provided source image/)

	const norm = buildPerceptionPrompt('normals')
	assert.match(norm, /3D surface normal map/)
})

test('maskComposite: strictly byte-preserves unmasked pixels', () => {
	const w = 4
	const h = 4
	const orig = new Uint8ClampedArray(w * h * 4)
	const edit = new Uint8ClampedArray(w * h * 4)
	const mask = new Uint8ClampedArray(w * h)

	for (let i = 0; i < w * h; i++) {
		orig[i * 4] = (i * 13) % 255
		orig[i * 4 + 1] = (i * 29) % 255
		orig[i * 4 + 2] = (i * 47) % 255
		orig[i * 4 + 3] = 200
		edit[i * 4] = 250
		edit[i * 4 + 1] = 10
		edit[i * 4 + 2] = 20
		edit[i * 4 + 3] = 255
		mask[i] = i < 8 ? 0 : 255
	}

	const out = compositeMaskedRgba(orig, edit, mask, w, h)
	for (let i = 0; i < 8; i++) {
		const o = i * 4
		assert.equal(out[o], orig[o])
		assert.equal(out[o + 1], orig[o + 1])
		assert.equal(out[o + 2], orig[o + 2])
		assert.equal(out[o + 3], orig[o + 3])
	}
	for (let i = 8; i < 16; i++) {
		const o = i * 4
		assert.equal(out[o], edit[o])
		assert.equal(out[o + 1], edit[o + 1])
		assert.equal(out[o + 2], edit[o + 2])
		assert.equal(out[o + 3], edit[o + 3])
	}

	// Inverted mask flips preservation
	const inv = compositeMaskedRgba(orig, edit, mask, w, h, { invert: true })
	assert.equal(inv[0], edit[0])
	assert.equal(inv[8 * 4], orig[8 * 4])

	// Feathering stays bounded
	const feathered = compositeMaskedRgba(orig, edit, mask, w, h, { featherPx: 1 })
	assert.equal(feathered.length, orig.length)

	// RGBA mask with R=255, A=0 must preserve original bytes (soft/destination-out compatibility)
	const rgbaMask = new Uint8ClampedArray(w * h * 4)
	for (let i = 0; i < w * h; i++) {
		rgbaMask[i * 4] = 255
		rgbaMask[i * 4 + 1] = 255
		rgbaMask[i * 4 + 2] = 255
		rgbaMask[i * 4 + 3] = i < 8 ? 0 : 255
	}
	const rgbaOut = compositeMaskedRgba(orig, edit, rgbaMask, w, h)
	assert.equal(rgbaOut[0], orig[0])
	assert.equal(rgbaOut[8 * 4], edit[8 * 4])
})

test('container: .imagelab ZIP round-trip, unknown-part preservation, tamper & version rejection', async () => {
	const doc = createBlankDocument('Test Archive', '1:1', '1K', '#f6f3ec')
	const tinyPng =
		'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
	doc.layers.push({
		id: 'layer-test-1',
		name: 'Pixel Layer',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 0.85,
		blendMode: 'multiply',
		x: 12,
		y: 24,
		width: 1024,
		height: 1024,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.4,
		srcDataUrl: tinyPng,
		maskMode: 'ai-edit',
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {
			normalDataUrl: tinyPng,
			normalTransform: { offsetX: 0.02, offsetY: -0.015, scaleX: 0.96, scaleY: 1.04 }
		}
	})
	doc.containerExtras = { 'custom/note.txt': strToU8('keep-me') }

	const zipBytes = await saveProjectContainer(doc)
	const reopened = await loadProjectContainer(zipBytes)

	assert.equal(reopened.name, 'Test Archive')
	assert.equal(reopened.layers.length, 1)
	assert.equal(reopened.layers[0].blendMode, 'multiply')
	assert.equal(reopened.layers[0].maskMode, 'ai-edit')
	assert.equal(reopened.layers[0].srcDataUrl, tinyPng)
	assert.equal(reopened.layers[0].perception.normalDataUrl, tinyPng)
	assert.deepEqual(reopened.layers[0].perception.normalTransform, {
		offsetX: 0.02,
		offsetY: -0.015,
		scaleX: 0.96,
		scaleY: 1.04
	})
	assert.ok(reopened.containerExtras?.['custom/note.txt'])

	// Tamper test: modify project.json without updating manifest SHA-256
	const rawEntries = unzipSync(zipBytes)
	rawEntries['project.json'] = strToU8(JSON.stringify({ tampered: true }))
	const tamperedZip = zipSync(rawEntries)
	await assert.rejects(() => loadProjectContainer(tamperedZip), /SHA-256 mismatch/)

	// Future formatVersion test
	const v99Entries = unzipSync(zipBytes)
	const m = JSON.parse(new TextDecoder().decode(v99Entries['manifest.json']))
	m.formatVersion = 99
	v99Entries['manifest.json'] = strToU8(JSON.stringify(m))
	await assert.rejects(
		() => loadProjectContainer(zipSync(v99Entries)),
		/Unsupported \.ilb format version/
	)

	// Extension helpers accept primary .ilb/.ilbr and legacy .imagelab/.imagelab-brush
	assert.equal(defaultProjectFileName('Hero Shot!'), 'hero_shot_.ilb')
	assert.equal(isProjectFileName('hero.ilb'), true)
	assert.equal(isProjectFileName('HERO.ILB'), true)
	assert.equal(isProjectFileName('legacy.imagelab'), true)
	assert.equal(isProjectFileName('photo.png'), false)
	assert.equal(isBrushBundleFileName('atelier.ilbr'), true)
	assert.equal(isBrushBundleFileName('atelier.imagelab-brush'), true)
	assert.equal(isBrushBundleFileName('pack.abr'), false)
})

test('svgParser: strips XSS vectors and extracts live text + raster layers', () => {
	const dirty = `<svg viewBox="0 0 1000 1000">
		<script>alert(1)</script>
		<rect width="1000" height="1000" fill="#f6f3ec" onload="hack()" />
		<a href="javascript:evil()"><text x="500" y="200" text-anchor="middle" font-size="64" fill="#1a1816">HELLO</text></a>
	</svg>`
	const clean = sanitizeSvgMarkup(dirty)
	assert.ok(!clean.includes('<script'))
	assert.ok(!clean.includes('onload='))
	assert.ok(!clean.includes('javascript:'))

	const extracted = extractEditableSvgLayers(dirty, 1000, 1000)
	assert.ok(extracted.some((l) => l.kind === 'text' && l.textStyle?.text === 'HELLO'))
	assert.ok(extracted.some((l) => l.kind === 'svg'))
})

test('commandPalette: fuzzy matching ranks relevant commands first', () => {
	const hits = matchCommands('/rel')
	assert.ok(hits.length > 0)
	assert.equal(hits[0].id, 'relight')
	assert.equal(matchCommands('/zzzzqqqqxxxx').length, 0)
})

test('normalMath: computeNormalRotMat2 transforms normals across flips and rotations', () => {
	const approx = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} !== ${b}`)

	const id = computeNormalRotMat2(1, 1, 0)
	let [x, y] = transformNormalXY(0.6, -0.8, id)
	approx(x, 0.6)
	approx(y, -0.8)

	const flipH = computeNormalRotMat2(-1, 1, 0)
	;[x, y] = transformNormalXY(0.7, 0.2, flipH)
	approx(x, -0.7)
	approx(y, 0.2)

	const flipV = computeNormalRotMat2(1, -1, 0)
	;[x, y] = transformNormalXY(0.7, 0.2, flipV)
	approx(x, 0.7)
	approx(y, -0.2)

	const rot90 = computeNormalRotMat2(1, 1, 90)
	;[x, y] = transformNormalXY(1, 0, rot90)
	approx(x, 0)
	approx(y, 1)
	;[x, y] = transformNormalXY(0, 1, rot90)
	approx(x, -1)
	approx(y, 0)

	const rot180 = computeNormalRotMat2(1, 1, 180)
	;[x, y] = transformNormalXY(0.5, -0.4, rot180)
	approx(x, -0.5)
	approx(y, 0.4)

	const flipHRot90 = computeNormalRotMat2(-1, 1, 90)
	;[x, y] = transformNormalXY(1, 0, flipHRot90)
	approx(x, 0)
	approx(y, -1)
})

test('normalMath: decodeNormalSample cleans alpha/black/flat artifacts and honors flips', () => {
	// Valid OpenGL upper-rim normal (134, 172, 244, 255) -> +X, upward (-Y screen), +Z
	const rim = decodeNormalSample(134, 172, 244, 255)
	assert.equal(rim.validity, 1)
	assert.ok(rim.nx > 0)
	assert.ok(rim.ny < 0)
	assert.ok(rim.nz > 0.8)

	const rimFlipY = decodeNormalSample(134, 172, 244, 255, { flipY: true })
	assert.ok(Math.abs(rimFlipY.ny + rim.ny) < 1e-6)

	const rimFlipX = decodeNormalSample(134, 172, 244, 255, { flipX: true })
	assert.ok(Math.abs(rimFlipX.nx + rim.nx) < 1e-6)

	// Transparent warm-grey edge artifact from mug-normals.png (148, 144, 137, 0) -> neutral +Z
	const trans = decodeNormalSample(148, 144, 137, 0)
	assert.equal(trans.validity, 0)
	assert.equal(trans.nx, 0)
	assert.equal(trans.ny, 0)
	assert.equal(trans.nz, 1)

	// Opaque black background (0, 0, 0, 255) -> negative Z invalid -> neutral +Z
	const blk = decodeNormalSample(0, 0, 0, 255)
	assert.equal(blk.validity, 0)
	assert.equal(blk.nz, 1)

	// Flat opaque grey (128, 128, 128, 255) -> zero vector length -> neutral +Z
	const flat = decodeNormalSample(128, 128, 128, 255)
	assert.equal(flat.validity, 0)
	assert.equal(flat.nz, 1)
})

test('perceptionAlign: aspect matching, pad/unpad round-trip, and fit modes', () => {
	assert.equal(pickClosestAspectRatio(1024, 1024).aspectRatio, '1:1')
	assert.equal(pickClosestAspectRatio(1920, 1080).aspectRatio, '16:9')
	assert.equal(pickClosestAspectRatio(800, 1200).aspectRatio, '2:3')

	const exact = computePadPlan(1024, 1024)
	assert.equal(exact.padded, false)

	// Non-preset ratio 1000x700 (1.4286) -> padded to 3:2 (1.5) or 4:3 (1.333)
	const plan = computePadPlan(1000, 700)
	assert.equal(plan.padded, true)
	assert.ok(plan.padW >= 1000 && plan.padH >= 700)
	const rect = computeUnpadRect(plan, plan.padW * 2, plan.padH * 2)
	assert.ok(rect !== null)
	assert.ok(Math.abs(rect.cropW / rect.cropH - 1000 / 700) < 0.01)

	// Mismatched output ratio rejects unpad
	assert.equal(computeUnpadRect(plan, 1024, 2048), null)

	// Contain/Cover for 1600x900 layer with 1024x1024 map
	const contain = computeAspectFitTransform(1600, 900, 1024, 1024, 'contain')
	assert.ok(Math.abs(contain.scaleX - 900 / 1600) < 0.01)
	assert.equal(contain.scaleY, 1)

	const cover = computeAspectFitTransform(1600, 900, 1024, 1024, 'cover')
	assert.equal(cover.scaleX, 1)
	assert.ok(Math.abs(cover.scaleY - 1600 / 900) < 0.01)

	// applyPerceptionUv shifts feature right for +offsetX and widens for scaleX > 1
	const [mu] = applyPerceptionUv(0.6, 0.5, { offsetX: 0.1, offsetY: 0, scaleX: 1, scaleY: 1 })
	assert.ok(Math.abs(mu - 0.5) < 1e-6)
})

test('perceptionAlign: estimatePerceptionTransformFromEdges recovers shift and scale', () => {
	const w = 96
	const h = 96
	const drawScene = (ox: number, oy: number, sx: number, sy: number) => {
		const rgba = new Uint8ClampedArray(w * h * 4)
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				const u = x / (w - 1)
				const v = y / (h - 1)
				const su = 0.5 + (u - 0.5) * sx + ox
				const sv = 0.5 + (v - 0.5) * sy + oy
				const inRect = su > 0.24 && su < 0.72 && sv > 0.28 && sv < 0.76
				const inCircle = Math.hypot(su - 0.52, sv - 0.48) < 0.16
				const idx = (y * w + x) * 4
				rgba[idx] = inRect ? 180 : 30
				rgba[idx + 1] = inCircle ? 220 : 40
				rgba[idx + 2] = inRect && !inCircle ? 200 : 50
				rgba[idx + 3] = 255
			}
		}
		return computeRgbaEdgeField(rgba, w, h, true)
	}

	const srcEdge = drawScene(0, 0, 1, 1)

	// Identity input stays un-applied
	const idEst = estimatePerceptionTransformFromEdges(srcEdge, srcEdge, w, h)
	assert.equal(idEst.applied, false)

	// Shifted (+0.06, -0.04) & scaled (0.92, 1.06) map
	const shiftedMapEdge = drawScene(0.06, -0.04, 0.92, 1.06)
	const est = estimatePerceptionTransformFromEdges(srcEdge, shiftedMapEdge, w, h)
	assert.equal(est.applied, true)
	assert.ok(Math.abs(est.transform.offsetX - 0.06) <= 0.02, `offsetX ${est.transform.offsetX}`)
	assert.ok(Math.abs(est.transform.offsetY - -0.04) <= 0.02, `offsetY ${est.transform.offsetY}`)
	assert.ok(Math.abs(est.transform.scaleX - 0.92) <= 0.025, `scaleX ${est.transform.scaleX}`)
	assert.ok(Math.abs(est.transform.scaleY - 1.06) <= 0.025, `scaleY ${est.transform.scaleY}`)

	// Perception map sizing locks exact base dimensions and preserves aspect ratio when capped
	assert.deepEqual(resolvePerceptionTargetDims(1832, 1031), { width: 1832, height: 1031 })
	const capped = resolvePerceptionTargetDims(6000, 4000, 2048)
	assert.equal(capped.width, 2048)
	assert.ok(Math.abs(capped.width / capped.height - 1.5) < 0.005)
})

test('workspacePersistence: deduplicates shared base64 assets, trims history, and round-trips', () => {
	const sharedDataUrl = `data:image/png;base64,${'A'.repeat(400)}`
	const doc1 = createBlankDocument('Doc One', '16:9', '1K', '#0e1015')
	const layer1 = {
		id: 'l1',
		name: 'Hero',
		kind: 'raster' as const,
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal' as const,
		x: 10,
		y: 20,
		width: 800,
		height: 450,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.3,
		srcDataUrl: sharedDataUrl,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {
			normalDataUrl: sharedDataUrl,
			normalTransform: { offsetX: 0.01, offsetY: -0.02, scaleX: 1.05, scaleY: 0.95 }
		}
	}
	doc1.layers = [layer1]
	doc1.selectedLayerId = 'l1'
	doc1.history = Array.from({ length: 12 }, (_, idx) => ({
		id: `op-${idx}`,
		label: `Step ${idx}`,
		kind: 'layer' as const,
		timestamp: '2026-12-09T00:00:00.000Z',
		snapshot: {
			width: doc1.width,
			height: doc1.height,
			aspectRatio: doc1.aspectRatio,
			backgroundColor: doc1.backgroundColor,
			layers: [{ ...layer1, x: 10 + idx }],
			selectedLayerId: 'l1',
			relight: doc1.relight,
			depthFx: doc1.depthFx
		}
	}))
	doc1.historyIndex = 11

	const doc2 = createBlankDocument('Doc Two', '1:1', '1K', '#f6f3ec')

	const slice: PersistedWorkspaceSlice = {
		documents: [doc1, doc2],
		activeDocId: doc1.id,
		workspaceMode: 'generate',
		activeTool: 'select',
		inspectorTab: 'layer',
		viewChannel: 'normals',
		inspectSoloSelected: true,
		depthColormap: 'relief',
		normalDiagOverlay: true,
		inspectOverlayOpacity: 0.6,
		leftPanelOpen: true,
		rightPanelOpen: true,
		selectedLightId: doc1.relight.lights[0]?.id ?? null,
		usageLedger: [],
		sessionSpendUsd: 0.035
	}

	const packed = packWorkspaceSnapshot(slice)
	assert.equal(Object.keys(packed.assets).length, 1)
	assert.equal(packed.state.documents.length, 2)
	assert.equal(packed.state.documents[0].history.length, 8)
	assert.equal(packed.state.documents[0].historyIndex, 7)
	assert.equal('settings' in (packed.state as unknown as Record<string, unknown>), false)
	assert.equal('openRouterKey' in (packed.state as unknown as Record<string, unknown>), false)

	const restored = unpackWorkspaceSnapshot(packed)
	assert.ok(restored !== null)
	assert.equal(restored.state.documents.length, 2)
	assert.equal(restored.state.viewChannel, 'normals')
	assert.equal(restored.state.inspectOverlayOpacity, 0.6)
	assert.equal(restored.state.documents[0].layers[0].srcDataUrl, sharedDataUrl)
	assert.deepEqual(restored.state.documents[0].layers[0].perception.normalTransform, {
		offsetX: 0.01,
		offsetY: -0.02,
		scaleX: 1.05,
		scaleY: 0.95
	})
	assert.equal(restored.state.documents[0].history[7].snapshot?.layers[0].srcDataUrl, sharedDataUrl)

	assert.equal(unpackWorkspaceSnapshot({ version: 99 }), null)
	assert.equal(slicesShallowEqual(slice, { ...slice }), true)
	assert.equal(slicesShallowEqual(slice, { ...slice, viewChannel: 'depth' }), false)
})

test('layerSelection: normalize, toggle, range, and block reorder', () => {
	const all = ['a', 'b', 'c', 'd']
	assert.deepEqual(normalizeSelectedIds(all, ['z', 'c', 'a', 'c'], 'b'), ['c', 'a'])
	assert.deepEqual(normalizeSelectedIds(all, ['z'], 'b'), ['b'])

	// Toggle add & remove
	const t1 = toggleSelectionId(all, ['b'], 'b', 'd')
	assert.deepEqual(t1.ids, ['b', 'd'])
	assert.equal(t1.primaryId, 'd')

	const t2 = toggleSelectionId(all, t1.ids, t1.primaryId, 'd')
	assert.deepEqual(t2.ids, ['b'])
	assert.equal(t2.primaryId, 'b')

	// Cannot empty the last remaining layer via toggle
	const t3 = toggleSelectionId(all, ['b'], 'b', 'b')
	assert.deepEqual(t3.ids, ['b'])

	// Forward & backward range selection preserving anchor
	const rFwd = computeRangeSelection(all, 'b', 'd')
	assert.deepEqual(rFwd.ids, ['b', 'c', 'd'])
	assert.equal(rFwd.primaryId, 'b')

	const rBack = computeRangeSelection(all, 'c', 'a')
	assert.deepEqual(rBack.ids, ['a', 'b', 'c'])
	assert.equal(rBack.primaryId, 'c')

	// Block reorder preserves relative order of non-contiguous selection
	const layers = all.map((id) => ({ id }))
	const movedAbove = reorderLayerBlock(layers, ['a', 'c'], 'd', 'above')
	assert.deepEqual(
		movedAbove.map((l) => l.id),
		['b', 'd', 'a', 'c']
	)

	const movedBelow = reorderLayerBlock(layers, ['b', 'd'], 'a', 'below')
	assert.deepEqual(
		movedBelow.map((l) => l.id),
		['b', 'd', 'a', 'c']
	)

	// Step block up/down and clamp at ends
	const steppedUp = stepLayerBlockOrder(layers, ['a', 'c'], 'up')
	assert.deepEqual(
		steppedUp.map((l) => l.id),
		['b', 'a', 'd', 'c']
	)
	const clampedDown = stepLayerBlockOrder(layers, ['a', 'b'], 'down')
	assert.equal(clampedDown, layers)
})

test('perceptionAlign: masked edge registration locks onto sparse transparent sprite over clutter', () => {
	const w = 96
	const h = 64
	const srcRgba = new Uint8ClampedArray(w * h * 4)

	// Render dense unrelated background clutter on right half + distinctive foreground sprite on left half
	for (let y = 0; y < h; y++) {
		const v = y / (h - 1)
		for (let x = 0; x < w; x++) {
			const u = x / (w - 1)
			const idx = (y * w + x) * 4
			const inClutter =
				u > 0.56 && ((x * 3 + y * 5) % 7 < 3 || Math.hypot(u - 0.78, v - 0.5) < 0.16)
			const inSpriteRect = u > 0.16 && u < 0.38 && v > 0.24 && v < 0.72
			const inSpriteCircle = Math.hypot(u - 0.27, v - 0.44) < 0.09
			srcRgba[idx] = inSpriteRect ? 210 : inClutter ? 190 : 28
			srcRgba[idx + 1] = inSpriteCircle ? 235 : inClutter ? 140 : 34
			srcRgba[idx + 2] = inSpriteRect && !inSpriteCircle ? 220 : inClutter ? 90 : 42
			srcRgba[idx + 3] = 255
		}
	}
	const srcEdge = computeRgbaEdgeField(srcRgba, w, h, true)

	const makeSpriteLayer = (ox: number, oy: number, sx: number, sy: number) => {
		const rgba = new Uint8ClampedArray(w * h * 4)
		for (let y = 0; y < h; y++) {
			const v = y / (h - 1)
			for (let x = 0; x < w; x++) {
				const u = x / (w - 1)
				const su = 0.5 + (u - 0.5) * sx + ox
				const sv = 0.5 + (v - 0.5) * sy + oy
				const inSpriteRect = su > 0.16 && su < 0.38 && sv > 0.24 && sv < 0.72
				const inSpriteCircle = Math.hypot(su - 0.27, sv - 0.44) < 0.09
				const idx = (y * w + x) * 4
				if (inSpriteRect || inSpriteCircle) {
					rgba[idx] = inSpriteRect ? 210 : 28
					rgba[idx + 1] = inSpriteCircle ? 235 : 34
					rgba[idx + 2] = inSpriteRect && !inSpriteCircle ? 220 : 42
					rgba[idx + 3] = 255
				} else {
					// Hidden noisy RGB in fully transparent alpha===0 pixels
					rgba[idx] = (x * 41 + y * 17) % 255
					rgba[idx + 1] = (x * 13 + y * 53) % 255
					rgba[idx + 2] = (x * 29 + y * 31) % 255
					rgba[idx + 3] = 0
				}
			}
		}
		return rgba
	}

	// Unshifted transparent sprite stays un-applied
	const alignedRgba = makeSpriteLayer(0, 0, 1, 1)
	const { mask: mask0, opaqueFraction: op0 } = buildAlphaWeightMask(alignedRgba, w, h)
	assert.ok(op0 < 0.35 && mask0 !== null)
	const edge0 = computeRgbaEdgeField(premultiplyTransparentRgba(alignedRgba), w, h, true)
	const est0 = estimateMaskedEdgeTransform(
		srcEdge,
		edge0,
		mask0,
		w,
		h,
		[
			[0.92, 0.92],
			[1.08, 1.08]
		],
		{
			maxOffset: 0.14,
			minScale: 0.78,
			maxScale: 1.28,
			minGain: 0.045,
			extraRefinePass: true
		}
	)
	assert.equal(est0.applied, false)

	// Shifted (+0.06, -0.05) and scaled (0.91, 1.08) sparse transparent sprite
	const shiftedRgba = makeSpriteLayer(0.06, -0.05, 0.91, 1.08)
	const { mask: mask1, opaqueFraction: op1 } = buildAlphaWeightMask(shiftedRgba, w, h)
	assert.ok(op1 < 0.35 && mask1 !== null)
	const edge1 = computeRgbaEdgeField(premultiplyTransparentRgba(shiftedRgba), w, h, true)
	const est1 = estimateMaskedEdgeTransform(
		srcEdge,
		edge1,
		mask1,
		w,
		h,
		[
			[0.92, 0.92],
			[1.08, 1.08]
		],
		{
			maxOffset: 0.14,
			minScale: 0.78,
			maxScale: 1.28,
			minGain: 0.045,
			extraRefinePass: true
		}
	)
	assert.equal(est1.applied, true)
	assert.ok(Math.abs(est1.transform.offsetX - 0.06) <= 0.02, `offsetX ${est1.transform.offsetX}`)
	assert.ok(Math.abs(est1.transform.offsetY - -0.05) <= 0.02, `offsetY ${est1.transform.offsetY}`)
	assert.ok(Math.abs(est1.transform.scaleX - 0.91) <= 0.03, `scaleX ${est1.transform.scaleX}`)
	assert.ok(Math.abs(est1.transform.scaleY - 1.08) <= 0.03, `scaleY ${est1.transform.scaleY}`)
})

test('perceptionAlign: convertUvTransformToLayerBox preserves flips, rotation, and center-relative scaling', () => {
	const base = { x: 100, y: 50, width: 400, height: 200, scaleX: 1, scaleY: 1, rotation: 0 }

	// Identity
	assert.deepEqual(
		convertUvTransformToLayerBox(base, { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1 }),
		base
	)

	// Unrotated offset + anisotropic scale around center
	const scaled = convertUvTransformToLayerBox(base, {
		offsetX: 0.1,
		offsetY: -0.05,
		scaleX: 1.2,
		scaleY: 0.8
	})
	// cx = 300 + 40 = 340, newW = 480 -> x = 100; cy = 150 - 10 = 140, newH = 160 -> y = 60
	assert.equal(scaled.x, 100)
	assert.equal(scaled.y, 60)
	assert.equal(scaled.scaleX, 1.2)
	assert.equal(scaled.scaleY, 0.8)

	// Horizontally flipped layer (scaleX < 0) negates local X shift in artboard space
	const flipped = convertUvTransformToLayerBox(
		{ ...base, scaleX: -1 },
		{ offsetX: 0.1, offsetY: 0, scaleX: 1, scaleY: 1 }
	)
	assert.equal(flipped.x, 60)
	assert.equal(flipped.scaleX, -1)

	// 90-degree rotated layer maps positive offsetX to positive Y
	const rotated = convertUvTransformToLayerBox(
		{ ...base, rotation: 90 },
		{ offsetX: 0.1, offsetY: 0, scaleX: 1, scaleY: 1 }
	)
	assert.ok(Math.abs(rotated.x - 100) < 0.01)
	assert.ok(Math.abs(rotated.y - 90) < 0.01)

	// Explode background clean plate stays locked & centered (0 offset) unless aspect ratio mismatches
	const sameRatio = resolveExplodeBackgroundTransform(1920, 1080, 1344, 768)
	assert.equal(sameRatio.applied, false)
	assert.deepEqual(sameRatio.transform, { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1 })

	const mismatchRatio = resolveExplodeBackgroundTransform(1920, 1080, 1024, 1024)
	assert.equal(mismatchRatio.applied, true)
	assert.equal(mismatchRatio.transform.offsetX, 0)
	assert.equal(mismatchRatio.transform.offsetY, 0)
	assert.ok(mismatchRatio.transform.scaleY > 1.7)
})

test('prompts: explode and cutout include registration and padding clauses when padded', () => {
	const ex = buildExplodePrompt('Panorama', {
		layerCount: 3,
		hasSourceImage: true,
		padded: true
	})
	assert.match(ex, /3 separate full-canvas registered layers/)
	assert.match(ex, /Decompose the provided source image/)
	assert.match(ex, /Strict Geometric Registration/)
	assert.match(ex, /Mutually Exclusive Separation/)
	assert.match(ex, /Outer Padding Preservation/)

	const cut = buildCutoutPrompt('hero', { padded: true })
	assert.match(cut, /Isolate hero/)
	assert.match(cut, /uniform transparent outer letterbox\/pillarbox padding bars/)
})

test('pbrMath: Cook-Torrance GGX energy conservation, metallic tinting, and ACES rolloff', () => {
	const gold: [number, number, number] = [0.95, 0.72, 0.22]
	const glossyDielectric = evaluateDirectCookTorrance({
		albedoLinear: gold,
		roughness: 0.16,
		metallic: 0,
		ndotl: 1,
		ndotv: 1,
		ndoth: 1,
		vdoth: 1
	})
	const matteDielectric = evaluateDirectCookTorrance({
		albedoLinear: gold,
		roughness: 0.85,
		metallic: 0,
		ndotl: 1,
		ndotv: 1,
		ndoth: 1,
		vdoth: 1
	})
	// Tight glossy lobe peaks significantly stronger than matte rough surface
	assert.ok(glossyDielectric.specular[0] > matteDielectric.specular[0] * 25)
	// Dielectric specular is achromatic (neutral reflection of light color)
	assert.ok(Math.abs(glossyDielectric.specular[0] - glossyDielectric.specular[2]) < 1e-6)

	const glossyMetal = evaluateDirectCookTorrance({
		albedoLinear: gold,
		roughness: 0.28,
		metallic: 1,
		ndotl: 1,
		ndotv: 1,
		ndoth: 1,
		vdoth: 1
	})
	// Pure metal suppresses diffuse and tints specular proportionally to linear albedo
	assert.equal(glossyMetal.diffuse[0], 0)
	assert.ok(glossyMetal.specular[0] > glossyMetal.specular[2] * 3.5)

	// Grazing-angle Schlick Fresnel approaches 1.0
	const fCenter = fresnelSchlickRgb(1, [0.04, 0.04, 0.04])
	const fGrazing = fresnelSchlickRgb(0.05, [0.04, 0.04, 0.04])
	assert.ok(fGrazing[0] > 0.75 && fGrazing[0] > fCenter[0] * 15)

	// ACES tone mapping increases monotonically and compresses HDR cleanly into [0, 1]
	const t0 = acesToneMapChannel(0.18)
	const t1 = acesToneMapChannel(1.0)
	const t2 = acesToneMapChannel(5.0)
	assert.ok(t0 > 0.12 && t0 < t1 && t1 < t2 && t2 <= 1)
})

test('pbrMath: layer-Z planes split backlighting and filter cast-shadow projection', () => {
	const bgZ = computeLayerBaseZ(0.9, 0.5)
	const fgZ = computeLayerBaseZ(0.3, 0.5)
	assert.ok(fgZ > bgZ)

	// Light well in front of foreground plane illuminates front directly
	const inFront = computeLightZWeights(fgZ + 0.25, fgZ)
	assert.equal(inFront.frontVis, 1)
	assert.equal(inFront.backRim, 0)

	// Light slipped behind foreground plane dims front light and triggers silhouette rim
	const behind = computeLightZWeights(fgZ - 0.18, fgZ)
	assert.equal(behind.frontVis, 0)
	assert.ok(behind.backRim > 0.5)

	// Shadow projection active only when light sits in front of the occluder layer
	assert.equal(computePointShadowProjectionT(bgZ, fgZ, (bgZ + fgZ) * 0.5), null)
	const tHigh = computePointShadowProjectionT(bgZ, fgZ, 1.0)
	const tLow = computePointShadowProjectionT(bgZ, fgZ, 0.55)
	assert.ok(tHigh !== null && tLow !== null && tLow > tHigh)
})

test('perceptionAlign: remapPerceptionTransformBetweenBoxes locks copied maps in artboard space', () => {
	const fromBox = { x: 0, y: 0, width: 400, height: 200, scaleX: 1, scaleY: 1, rotation: 0 }
	assert.equal(remapPerceptionTransformBetweenBoxes(fromBox, fromBox), undefined)

	const toBox = convertUvTransformToLayerBox(fromBox, {
		offsetX: 0.08,
		offsetY: -0.04,
		scaleX: 1.15,
		scaleY: 0.9
	})
	const remapped = remapPerceptionTransformBetweenBoxes(fromBox, toBox)
	assert.ok(remapped)

	// Artboard pixel (120, 80) should map to identical normalized texture UV on both boxes
	const ax = 120
	const ay = 80
	const uA = (ax - fromBox.x) / fromBox.width
	const vA = (ay - fromBox.y) / fromBox.height
	const uB = (ax - toBox.x) / (toBox.width * toBox.scaleX)
	const vB = (ay - toBox.y) / (toBox.height * toBox.scaleY)
	const [muB, mvB] = applyPerceptionUv(uB, vB, remapped)
	assert.ok(Math.abs(muB - uA) < 0.002, `muB ${muB} vs uA ${uA}`)
	assert.ok(Math.abs(mvB - vA) < 0.002, `mvB ${mvB} vs vA ${vA}`)
})

test('platform: safely detects browser fallback in Node/SSR without throwing', async () => {
	assert.equal(isTauriRuntime(), false)
	assert.equal(getRuntimePlatform(), 'browser')
	const startup = await takeTauriStartupFiles()
	assert.deepEqual(startup, [])

	assert.equal(
		joinNativePath('C:\\Users\\eliea\\Shoots\\', 'IMG_01.imagelab'),
		'C:\\Users\\eliea\\Shoots\\IMG_01.imagelab'
	)
	assert.equal(
		joinNativePath('/Users/eliea/Shoots/', 'IMG_01.imagelab'),
		'/Users/eliea/Shoots/IMG_01.imagelab'
	)
	assert.equal(getPathBasename('C:\\Users\\eliea\\Projects\\studio.imagelab'), 'studio.imagelab')
	assert.equal(getPathBasename('/tmp/work/hero.png/'), 'hero.png')

	setDocNativePath('doc-native-1', 'C:\\Projects\\hero.imagelab')
	assert.equal(getDocNativePath('doc-native-1'), 'C:\\Projects\\hero.imagelab')
	clearDocFileHandle('doc-native-1')
	assert.equal(getDocNativePath('doc-native-1'), undefined)

	await setDesktopWindowTitle('Test — ImageLab')
	const unsubEvents = await subscribeTauriDesktopEvents({})
	unsubEvents()
	const unsubClose = await subscribeDesktopCloseRequested({
		getDirtyCount: () => 0,
		onBeforeQuit: async () => {}
	})
	unsubClose()
})

test('containerClient: async save/load round-trips PBR relight, maskMode, and uvTransforms', async () => {
	const doc = createBlankDocument('PBR Desktop Project', '16:9', '1K', '#0d0f12')
	doc.relight.metallic = 0.65
	doc.relight.layerDepthSpread = 0.52
	doc.relight.castShadows = true
	doc.relight.shadowStrength = 0.72
	doc.relight.shadowSoftness = 0.35
	doc.layers = [
		{
			id: 'layer-pbr',
			name: 'Hero Armor',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: doc.width,
			height: doc.height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.25,
			srcDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
			maskDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
			maskMode: 'opacity',
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {
				normalDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
				normalTransform: { offsetX: 0.02, offsetY: -0.01, scaleX: 1.04, scaleY: 0.98 }
			},
			relight: { enabled: true, castShadow: true, intensity: 1.25, roughness: 0.18, metallic: 0.9 }
		}
	]

	const bytes = await saveProjectContainerAsync(doc)
	const loaded = await loadProjectContainerAsync(bytes)
	assert.equal(loaded.relight.metallic, 0.65)
	assert.equal(loaded.relight.layerDepthSpread, 0.52)
	assert.equal(loaded.layers[0]?.maskMode, 'opacity')
	assert.deepEqual(loaded.layers[0]?.relight, doc.layers[0].relight)
	assert.deepEqual(
		loaded.layers[0]?.perception.normalTransform,
		doc.layers[0].perception.normalTransform
	)
})

test('schema: imagelab-v1.schema.json covers PBR relight, maskMode, and uvTransform fields', () => {
	const raw = fs.readFileSync('docs/format/imagelab-v1.schema.json', 'utf8')
	const schema = JSON.parse(raw) as {
		properties: {
			layers: { items: { properties: Record<string, unknown> } }
			relight: { properties: Record<string, unknown> }
		}
		$defs?: Record<string, unknown>
	}
	assert.ok('maskMode' in schema.properties.layers.items.properties)
	assert.ok('relight' in schema.properties.layers.items.properties)
	assert.ok('metallic' in schema.properties.relight.properties)
	assert.ok('toneMapper' in schema.properties.relight.properties)
	assert.ok('clearcoat' in schema.properties.relight.properties)
	assert.ok('ssaoStrength' in schema.properties.relight.properties)
	assert.ok('layerDepthSpread' in schema.properties.relight.properties)
	assert.ok('castShadows' in schema.properties.relight.properties)
	assert.ok(schema.$defs && 'uvTransform' in schema.$defs)
})

test('pbrMath: IEC 61966-2-1 sRGB round-trip, AgX & PBR Neutral tone mapping, Clearcoat, SSS, WorldDepth', () => {
	for (const c of [0, 0.01, 0.04045, 0.18, 0.5, 0.85, 1]) {
		const rt = linearChannelToSrgb(srgbChannelToLinear(c))
		assert.ok(Math.abs(rt - c) < 1e-6, `sRGB round-trip failed at ${c}: ${rt}`)
	}

	const neutralLow = toneMapPbrNeutral([0.4, 0.25, 0.0])
	assert.ok(Math.abs(neutralLow[0] - 0.4) < 1e-6)
	const neutralHigh = toneMapPbrNeutral([2.5, 1.0, 0.5])
	assert.ok(neutralHigh.every((v) => v > 0 && v < 1))
	const agxHigh = toneMapAgX([4.0, 0.8, 0.2])
	assert.ok(agxHigh.every((v) => Number.isFinite(v) && v >= 0 && v <= 1))

	const coat = evaluateClearcoatLobe({
		ndotl: 0.9,
		ndotv: 0.95,
		ndoth: 0.98,
		vdoth: 0.92,
		clearcoat: 0.6,
		clearcoatRoughness: 0.12
	})
	assert.ok(coat.specular > 0 && coat.attenuation < 1 && coat.attenuation > 0)

	assert.ok(evaluateSubsurfaceWrap(-0.2, 0.7, 0.8) > evaluateSubsurfaceWrap(-0.2, 0, 0.8))

	const frontZ = computeCalibratedWorldDepth(0.15, 0.8, true)
	const backZ = computeCalibratedWorldDepth(0.9, 0.2, true)
	assert.ok(frontZ > backZ)
})

test('historyCoalesce: keeps discrete brush/mask/transform strokes 1:1 undoable while collapsing cumulative parametric tweaks', () => {
	const doc = createBlankDocument('Coalesce', '1:1', '1K', '#f9f6f1')
	let history = doc.history
	let historyIndex = doc.historyIndex

	const push = (
		label: string,
		kind: 'layer' | 'mask' | 'text' | 'relight' | 'ai-generate',
		layerId: string | null,
		costUsd?: number
	) => {
		const res = pushCoalescedHistory(
			history,
			historyIndex,
			{
				id: `op-${Math.random().toString(36).slice(2, 7)}`,
				label,
				kind,
				timestamp: '2026-12-09T00:00:00.000Z',
				costUsd,
				coalesceKey: computeHistoryCoalesceKey(kind, label, layerId, costUsd),
				mergeCount: 1,
				snapshot: doc.history[0].snapshot
			},
			30
		)
		history = res.history
		historyIndex = res.historyIndex
	}

	// 3 consecutive Paint Strokes MUST remain 3 separate undo steps (never coalesced!)
	push('Paint Stroke', 'layer', 'l1')
	push('Paint Stroke', 'layer', 'l1')
	push('Paint Stroke', 'layer', 'l1')
	assert.equal(history.length, 4)

	// Consecutive Mask strokes MUST also remain separate undo steps
	push('Paint Mask', 'mask', 'l1')
	push('Erase Mask', 'mask', 'l1')
	push('Paint Layer Mask', 'mask', 'l1')
	assert.equal(history.length, 7)

	// Discrete transform/fill gestures remain distinct steps
	push('Move Layer', 'layer', 'l1')
	push('Resize Layer', 'layer', 'l1')
	push('Gradient Fill', 'layer', 'l1')
	assert.equal(history.length, 10)

	// Cumulative parametric edits of the same family on the same layer collapse into 1 tile
	push('Color Adjust', 'layer', 'l1')
	push('Color Adjust', 'layer', 'l1')
	push('Color Adjust', 'layer', 'l1')
	assert.equal(history.length, 11)
	assert.equal(history[10].label, 'Color Adjust')
	assert.equal(history[10].mergeCount, 3)

	// Switching edit family (Color Adjust -> Drop Shadow) or target layer starts a new tile
	push('Drop Shadow', 'layer', 'l1')
	push('Drop Shadow', 'layer', 'l1')
	assert.equal(history.length, 12)
	assert.equal(history[11].mergeCount, 2)

	push('Nudge Layer', 'layer', 'l1')
	push('Nudge Layer', 'layer', 'l1')
	push('Nudge Layer', 'layer', 'l2')
	assert.equal(history.length, 14)

	// Mask slider tweaks still coalesce without affecting Paint Mask
	push('Mask Feather', 'mask', 'l1')
	push('Mask Feather', 'mask', 'l1')
	assert.equal(history.length, 15)
	assert.equal(history[14].mergeCount, 2)

	// Add Text Layer + immediate Edit Text folds into 1 tile; adding a 2nd text layer creates a new tile
	push('Add Text Layer', 'text', 't1')
	push('Edit Text', 'text', 't1')
	push('Edit Text', 'text', 't1')
	assert.equal(history.length, 16)
	assert.equal(history[15].label, 'Add Text Layer')
	assert.equal(history[15].mergeCount, 3)

	push('Add Text Layer', 'text', 't2')
	assert.equal(history.length, 17)

	// Consecutive relight slider tweaks coalesce; presets and paid AI ops stay distinct
	push('Relight 3D', 'relight', 'l1')
	push('Relight Clearcoat', 'relight', 'l1')
	assert.equal(history.length, 18)
	assert.equal(history[17].mergeCount, 2)

	push('Preset: golden', 'relight', 'l1')
	push('NB3 Generate', 'ai-generate', 'l1', 0.0336)
	assert.equal(history.length, 20)
})

test('wave2b: intrinsic PBR prompts, relight polish prompt, segmentation click-masking, and container round-trip', async () => {
	for (const kind of ['albedo', 'roughness', 'metallic', 'ao', 'emissive'] as const) {
		const p = buildPerceptionPrompt(kind)
		assert.ok(p.length > 40, `Expected non-empty prompt for ${kind}`)
	}
	assert.ok(
		buildRelightPolishPrompt('warm rim').includes('Re-illuminate this photograph physically')
	)

	// 2x2 synthetic segmentation RGBA: top-left & bottom-left are [200, 40, 40], right column is [20, 180, 90]
	const segRgba = new Uint8ClampedArray([
		200, 40, 40, 255, 20, 180, 90, 255, 200, 40, 40, 255, 20, 180, 90, 255
	])
	const { maskRgba, matchedPixels } = buildMaskFromSegColorRgba(segRgba, 2, 2, [200, 40, 40], 20)
	assert.equal(matchedPixels, 2)
	assert.equal(maskRgba[3], 255)
	assert.equal(maskRgba[7], 0)

	const srcRgba = new Uint8ClampedArray([
		10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255
	])
	const cutout = extractCutoutFromMaskRgba(srcRgba, maskRgba)
	assert.equal(cutout[0], 10)
	assert.equal(cutout[3], 255)
	assert.equal(cutout[7], 0)

	// Container round-trip with all 5 intrinsic PBR maps
	const doc = createBlankDocument('Wave2B PBR', '1:1', '1K', '#130f0c')
	const tinyPng = 'data:image/png;base64,iVBORw0KGgo='
	doc.layers = [
		{
			id: 'pbr-1',
			name: 'Material',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: 512,
			height: 512,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.2,
			srcDataUrl: tinyPng,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {
				albedoDataUrl: tinyPng,
				roughnessDataUrl: tinyPng,
				metallicDataUrl: tinyPng,
				aoDataUrl: tinyPng,
				emissiveDataUrl: tinyPng
			}
		}
	]
	const zip = await saveProjectContainerAsync(doc)
	const loaded = await loadProjectContainerAsync(zip)
	assert.equal(loaded.layers[0]?.perception.albedoDataUrl, tinyPng)
	assert.equal(loaded.layers[0]?.perception.roughnessDataUrl, tinyPng)
	assert.equal(loaded.layers[0]?.perception.metallicDataUrl, tinyPng)
	assert.equal(loaded.layers[0]?.perception.aoDataUrl, tinyPng)
	assert.equal(loaded.layers[0]?.perception.emissiveDataUrl, tinyPng)
})

test('containerFormat: content-addressed deduplication, legacy normalization, extensions, and schema errors', async () => {
	const sharedPng =
		'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
	const doc = createBlankDocument('Dedup Format', '1:1', '1K', '#f9f6f1')
	doc.extensions = { print: { bleedMm: 3 }, capture: { profile: 'studio' } }
	doc.layers = [
		{
			id: 'l-a',
			name: 'Layer A',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: 256,
			height: 256,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.3,
			srcDataUrl: sharedPng,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: { normalDataUrl: sharedPng },
			extensions: { vector: { strokeWidth: 2 } }
		},
		{
			id: 'l-b',
			name: 'Layer B',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 10,
			y: 10,
			width: 256,
			height: 256,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.5,
			srcDataUrl: sharedPng,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: { normalDataUrl: sharedPng }
		}
	]

	const zip = await saveProjectContainer(doc)
	const entries = unzipSync(zip)
	const assetEntries = Object.keys(entries).filter((k) => k.startsWith('assets/sha256-'))
	assert.equal(
		assetEntries.length,
		1,
		'Identical assets across layers must deduplicate to 1 ZIP entry'
	)

	const reopened = await loadProjectContainer(zip)
	assert.deepEqual(reopened.extensions, { print: { bleedMm: 3 }, capture: { profile: 'studio' } })
	assert.deepEqual(reopened.layers[0]?.extensions, { vector: { strokeWidth: 2 } })
	assert.equal(reopened.lastSavedAt, reopened.modifiedAt)

	// Legacy minimal v1 project.json normalizes missing optional fields safely
	const normalized = validateAndNormalizeProjectV1({
		id: 'legacy-1',
		name: 'Legacy',
		formatVersion: 1,
		width: 512,
		height: 512,
		layers: [{ id: 'l0', name: 'Base' }]
	})
	assert.equal(normalized.schemaRevision, '1.12')
	assert.ok(Array.isArray(normalized.layers) && normalized.layers.length === 1)

	// Invalid schema throws ContainerFormatError('invalid_schema')
	assert.throws(
		() =>
			validateAndNormalizeProjectV1({
				id: 'bad',
				name: 'Bad',
				width: -10,
				height: 512,
				layers: []
			}),
		(err: unknown) => err instanceof ContainerFormatError && err.code === 'invalid_schema'
	)
})

test('wave2c: alignment, distribution, alphaLock RGBA, AOV pack ZIP, and guides/clipping container round-trip', async () => {
	const base = createBlankDocument('Wave2C Test', '1:1', '1K', '#f9f6f1')
	const tinyPng =
		'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
	const makeBox = (id: string, x: number, y: number, w = 100, h = 80, locked = false) => ({
		id,
		name: id,
		kind: 'raster' as const,
		visible: true,
		locked,
		opacity: 1,
		blendMode: 'normal' as const,
		x,
		y,
		width: w,
		height: h,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		srcDataUrl: tinyPng,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: { normalDataUrl: tinyPng, albedoDataUrl: tinyPng, roughnessDataUrl: tinyPng },
		maskDataUrl: tinyPng,
		clippedToBelow: id === 'b',
		alphaLock: id === 'a'
	})

	const layers = [
		makeBox('a', 100, 50),
		makeBox('b', 300, 150),
		makeBox('c', 700, 350),
		makeBox('locked', 10, 10, 50, 50, true)
	]

	// Single layer aligns to artboard (1024x1024)
	const singleRight = computeAlignedLayerPatches(layers, ['a'], 1024, 1024, 'right')
	assert.equal(singleRight.a?.x, 924)

	// Multi-selection aligns to union bounds and skips locked layers
	const multiCenter = computeAlignedLayerPatches(
		layers,
		['a', 'b', 'locked'],
		1024,
		1024,
		'center-h'
	)
	assert.equal(multiCenter.locked, undefined)
	// Union of a(100..200) and b(300..400) is 100..400, center = 250 -> x = 200
	assert.equal(multiCenter.a?.x, 200)
	assert.equal(multiCenter.b?.x, 200)

	// Distribution across 3 layers yields equal gaps
	const distH = computeDistributedLayerPatches(layers, ['a', 'b', 'c'], 'h')
	// Span 100..800 = 700, sumWidths = 300 -> gap = 200 -> b sits at 100 + 100 + 200 = 400
	assert.equal(distH.b?.x, 400)
	const distV = computeDistributedLayerPatches(layers, ['a', 'b', 'c'], 'v')
	// Span 50..430 = 380, sumHeights = 240 -> gap = 70 -> b sits at 50 + 80 + 70 = 200
	assert.equal(distV.b?.y, 200)

	// Alpha lock RGBA preserves original alpha bytes bit-for-bit
	const orig = new Uint8ClampedArray([10, 20, 30, 0, 40, 50, 60, 128])
	const edit = new Uint8ClampedArray([200, 210, 220, 255, 230, 240, 250, 255])
	const preserved = preserveAlphaChannelRgba(orig, edit)
	assert.equal(preserved[0], 200)
	assert.equal(preserved[3], 0)
	assert.equal(preserved[4], 230)
	assert.equal(preserved[7], 128)

	// Container round-trip preserves guides, clippedToBelow, and alphaLock
	base.layers = layers.slice(0, 2)
	base.guides = [
		{ id: 'g1', axis: 'x', pos: 256 },
		{ id: 'g2', axis: 'y', pos: 512 }
	]
	const savedZip = await saveProjectContainer(base)
	const reopened = await loadProjectContainer(savedZip)
	assert.deepEqual(reopened.guides, base.guides)
	assert.equal(reopened.layers[0]?.alphaLock, true)
	assert.equal(reopened.layers[1]?.clippedToBelow, true)

	// AOV / 3D render-pass pack ZIP contains beauty, unlit, manifest.json, and per-layer maps
	const beautyBytes = new Uint8Array([1, 2, 3, 4])
	const unlitBytes = new Uint8Array([5, 6, 7, 8])
	const aovZip = buildAovPackZip(base, beautyBytes, unlitBytes)
	const aovEntries = unzipSync(aovZip)
	assert.ok('00-beauty.png' in aovEntries)
	assert.ok('01-unlit.png' in aovEntries)
	assert.ok('manifest.json' in aovEntries)
	assert.ok('layers/01-a/rgb.png' in aovEntries)
	assert.ok('layers/01-a/normals.png' in aovEntries)
	assert.ok('layers/01-a/albedo.png' in aovEntries)
	assert.ok('layers/01-a/roughness.png' in aovEntries)
	assert.ok('layers/01-a/mask.png' in aovEntries)
})

test('wave3a: non-destructive crop/resize, layer filters, RGB/Luma scopes, and colorTag persistence', async () => {
	const doc = createBlankDocument('Wave3A Test', '1:1', '1K', '#f9f6f1')
	const tinyPng =
		'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
	doc.layers = [
		{
			id: 'l-bg',
			name: 'Backdrop Warm',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 100,
			y: 200,
			width: 400,
			height: 300,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.2,
			srcDataUrl: tinyPng,
			maskInverted: false,
			maskFeather: 0,
			colorTag: 'copper',
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: { normalDataUrl: tinyPng }
		},
		{
			id: 'l-txt',
			name: 'Headline',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 200,
			y: 250,
			width: 300,
			height: 100,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.8,
			maskInverted: false,
			maskFeather: 0,
			colorTag: 'sage',
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		}
	]
	doc.guides = [{ id: 'g1', axis: 'x', pos: 250 }]

	// Tight bounds + non-destructive crop shifts layers and guides
	const tight = computeVisibleLayersBounds(doc.layers)
	assert.deepEqual(tight, { x: 100, y: 200, width: 400, height: 300 })
	const cropped = applyCanvasCrop(doc, tight!)
	assert.equal(cropped.width, 400)
	assert.equal(cropped.height, 300)
	assert.equal(cropped.layers[0]?.x, 0)
	assert.equal(cropped.layers[0]?.y, 0)
	assert.equal(cropped.guides?.[0]?.pos, 150)

	// Resize scales layer positions, scales, and guides proportionally
	const resized = applyCanvasResize(doc, 2048, 512)
	assert.equal(resized.width, 2048)
	assert.equal(resized.layers[0]?.x, 200)
	assert.equal(resized.layers[0]?.scaleX, 2)
	assert.equal(resized.layers[0]?.scaleY, 0.5)
	assert.equal(resized.guides?.[0]?.pos, 500)

	// Layer filters: query, kind, 3D maps, colorTag
	assert.equal(
		filterLayers(doc.layers, { query: 'head', kind: 'all', mapsOnly: false, colorTag: 'any' })
			.length,
		1
	)
	assert.equal(
		filterLayers(doc.layers, { query: '', kind: 'all', mapsOnly: true, colorTag: 'any' }).length,
		1
	)
	assert.equal(
		filterLayers(doc.layers, { query: '', kind: 'all', mapsOnly: false, colorTag: 'sage' })[0]?.id,
		'l-txt'
	)

	// Scopes histogram skips alpha<8, measures clipping & luma cleanly
	const rgba = new Uint8ClampedArray([
		0,
		0,
		0,
		255, // clipped shadow
		255,
		255,
		255,
		255, // clipped highlight
		128,
		128,
		128,
		255, // midtone
		255,
		0,
		255,
		0 // transparent pixel (ignored)
	])
	const rep = computeHistogramBins(rgba, 16)
	assert.equal(rep.sampleCount, 3)
	assert.ok(Math.abs(rep.clippedShadowsPct - 100 / 3) < 0.2)
	assert.ok(Math.abs(rep.clippedHighlightsPct - 100 / 3) < 0.2)

	// Container round-trip preserves layer.colorTag
	const zip = await saveProjectContainer(doc)
	const reopened = await loadProjectContainer(zip)
	assert.equal(reopened.layers[0]?.colorTag, 'copper')
	assert.equal(reopened.layers[1]?.colorTag, 'sage')
})

test('wave3b: Darkroom HDR & 3-way wheels, layer groups inheritance, and .imagelab v1.2 persistence', async () => {
	// Darkroom shadow lift + highlight recovery
	const lifted = evaluateDarkroomRgb([0.1, 0.1, 0.1], { ...DEFAULT_ADJUSTMENTS, shadows: 0.6 })
	assert.ok(lifted[0] > 0.2, `Expected shadow lift > 0.2, got ${lifted[0]}`)

	const recovered = evaluateDarkroomRgb([0.92, 0.92, 0.92], {
		...DEFAULT_ADJUSTMENTS,
		highlights: -0.6
	})
	assert.ok(recovered[0] < 0.8, `Expected highlight recovery < 0.8, got ${recovered[0]}`)

	// Warm shadow wheel shifts red higher than blue in dark tones
	const warmShadow = evaluateDarkroomRgb([0.15, 0.15, 0.15], {
		...DEFAULT_ADJUSTMENTS,
		shadowTint: [0.8, 0]
	})
	assert.ok(warmShadow[0] > warmShadow[2])

	// Layer group inheritance
	const doc = createBlankDocument('Wave3B Groups', '1:1', '1K', '#f9f6f1')
	const tinyPng =
		'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
	doc.groups = [
		{ id: 'grp-1', name: 'Hero', visible: false, locked: true, opacity: 0.5, collapsed: false }
	]
	doc.postFx = { ...DEFAULT_POST_FX, filmGrain: 0.35, halftone: 0.4, risograph: 0.25 }
	doc.layers = [
		{
			id: 'g-l1',
			name: 'Grouped',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 0.8,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: 256,
			height: 256,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.5,
			groupId: 'grp-1',
			srcDataUrl: tinyPng,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS, clarity: 0.4, shadowTint: [0.2, -0.1] },
			perception: {}
		}
	]
	const eff = resolveEffectiveLayerProps(doc.layers[0], buildGroupMap(doc.groups))
	assert.equal(eff.visible, false)
	assert.equal(eff.locked, true)
	assert.ok(Math.abs(eff.opacity - 0.4) < 1e-6)

	// Container round-trip preserves groups, groupId, postFx, and darkroom adjustments
	const zip = await saveProjectContainer(doc)
	const reopened = await loadProjectContainer(zip)
	assert.equal(reopened.groups?.[0]?.name, 'Hero')
	assert.equal(reopened.layers[0]?.groupId, 'grp-1')
	assert.equal(reopened.postFx?.filmGrain, 0.35)
	assert.equal(reopened.layers[0]?.adjustments.clarity, 0.4)
	assert.deepEqual(reopened.layers[0]?.adjustments.shadowTint, [0.2, -0.1])
})

test('wave3c: brush symmetry/pressure, vector shape SVG, and seamless pattern maker', () => {
	// Symmetry & pressure
	assert.equal(resolvePressureScale(0.5, 'mouse'), 1)
	assert.ok(resolvePressureScale(0.25, 'pen') < 1)
	assert.ok(resolvePressureScale(0.95, 'pen') > 1)

	const ptsV = computeSymmetryPoints(100, 200, 1000, 1000, 'vertical')
	assert.equal(ptsV.length, 2)
	assert.deepEqual(ptsV[1], { x: 900, y: 200 })

	const ptsQ = computeSymmetryPoints(100, 200, 1000, 1000, 'quad')
	assert.equal(ptsQ.length, 4)

	const ptsR6 = computeSymmetryPoints(600, 500, 1000, 1000, 'radial-6')
	assert.equal(ptsR6.length, 6)

	// Vector shape SVG generation
	const starSvg = buildVectorShapeSvg({
		kind: 'star',
		width: 200,
		height: 200,
		fillColor: '#c4681e',
		fillColor2: '#2e221b',
		useGradient: true,
		strokeColor: '#ffffff',
		strokeWidth: 4
	})
	assert.ok(starSvg.includes('<svg'))
	assert.ok(starSvg.includes('<linearGradient'))
	assert.ok(starSvg.includes('<polygon'))

	const rectSvg = buildVectorShapeSvg({
		kind: 'rounded-rect',
		width: 300,
		height: 150,
		fillColor: '#c4681e',
		strokeColor: '#000000',
		strokeWidth: 2,
		cornerRadius: 16
	})
	assert.ok(rectSvg.includes('<rect') && rectSvg.includes('rx="16.0"'))

	// Seamless pattern maker placements
	const gridTiles = computePatternTilePlacements(256, 256, 128, 128, 'grid', 0)
	assert.ok(gridTiles.length >= 4)

	const brickTiles = computePatternTilePlacements(256, 256, 128, 128, 'brick-row', 0)
	assert.ok(brickTiles.some((t) => t.x === 64 || t.x === -64))

	const mirrorTiles = computePatternTilePlacements(256, 256, 128, 128, 'mirror', 0)
	assert.ok(mirrorTiles.some((t) => t.scaleX === -1 && t.scaleY === 1))
	assert.ok(mirrorTiles.some((t) => t.scaleX === -1 && t.scaleY === -1))
})

test('viewportGeometry: localToArt <-> artToLayerPx round-trip, handles, and rotated cursors', () => {
	const layer = {
		id: 'v-l1',
		name: 'Transformed',
		kind: 'raster' as const,
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal' as const,
		x: 120,
		y: 80,
		width: 200,
		height: 100,
		scaleX: -1.5,
		scaleY: 0.8,
		rotation: 35,
		zDepth: 0.5,
		srcDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}

	// Center local (0, 0) maps to layer center in artboard space, which maps back to (100, 50)
	const artCenter = localToArt(layer, 0, 0)
	const pxCenter = artToLayerPx(layer, artCenter.ax, artCenter.ay)
	assert.ok(Math.abs(pxCenter.lx - 100) < 1e-6)
	assert.ok(Math.abs(pxCenter.ly - 50) < 1e-6)

	// Offset point (40, -15) in artboard space round-trips back to (40, -15)
	const artPt = localToArt(layer, 40, -15)
	const pxPt = artToLayerPx(layer, artPt.ax, artPt.ay)
	const backToArt = localToArt(
		layer,
		(pxPt.lx - layer.width * 0.5) * layer.scaleX,
		(pxPt.ly - layer.height * 0.5) * layer.scaleY
	)
	assert.ok(Math.abs(backToArt.ax - artPt.ax) < 1e-6)
	assert.ok(Math.abs(backToArt.ay - artPt.ay) < 1e-6)

	// 9 handles (8 box + rot)
	const handles = getLayerHandles(layer, 1)
	assert.equal(handles.length, 9)
	assert.equal(handles[8]?.kind, 'rot')

	// Rotated handle cursors
	assert.equal(cursorForHandle('rot', 35), 'grab')
	assert.equal(cursorForHandle('e', 0), 'ew-resize')
	assert.equal(cursorForHandle('e', 45), 'nwse-resize')
	assert.equal(cursorForHandle('e', 90), 'ns-resize')
})

test('layerModules: progressive disclosure inference and history feature resolution', () => {
	const baseLayer = {
		id: 'lm-1',
		name: 'Base',
		kind: 'raster' as const,
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal' as const,
		x: 0,
		y: 0,
		width: 256,
		height: 256,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}

	// Quiet default raster layer has no modules
	assert.deepEqual(inferActiveLayerModules(baseLayer, DEFAULT_POST_FX), [])

	// Auto-detects tone, darkroom, wheels, mask, perception, and explicit enabledModules
	const richLayer = {
		...baseLayer,
		enabledModules: ['tone' as const],
		maskDataUrl: 'data:image/png;base64,AA==',
		adjustments: {
			...DEFAULT_ADJUSTMENTS,
			clarity: 0.25,
			shadowTint: [0.1, -0.2] as [number, number]
		},
		perception: { normalDataUrl: 'data:image/png;base64,BB==' }
	}
	assert.deepEqual(inferActiveLayerModules(richLayer, DEFAULT_POST_FX), [
		'tone',
		'darkroom',
		'wheels',
		'mask',
		'perception'
	])

	// History feature resolution maps operations to panel tabs, modules, and floating cards
	assert.deepEqual(resolveHistoryOpFeature({ kind: 'layer', label: 'Add Shape' }), {
		inspectorTab: 'layer',
		moduleId: 'shape',
		opCard: 'shape'
	})
	assert.deepEqual(resolveHistoryOpFeature({ kind: 'layer', label: 'Paint Stroke' }), {
		inspectorTab: 'layer',
		opCard: 'paint'
	})
	assert.deepEqual(resolveHistoryOpFeature({ kind: 'layer', label: 'Darkroom HDR' }), {
		inspectorTab: 'layer',
		moduleId: 'darkroom',
		opCard: 'darkroom'
	})
	assert.deepEqual(resolveHistoryOpFeature({ kind: 'relight', label: 'Print-FX Filter' }), {
		inspectorTab: 'layer',
		moduleId: 'print-fx',
		opCard: 'print-fx'
	})
	assert.deepEqual(resolveHistoryOpFeature({ kind: 'relight', label: 'Move 3D Light' }), {
		inspectorTab: 'relight',
		opCard: 'light'
	})
	assert.deepEqual(resolveHistoryOpFeature({ kind: 'ai-explode', label: 'NB3 Explode' }), {
		inspectorTab: 'ai',
		opCard: 'ai-op',
		aiAction: 'explode'
	})
})

test('delightAndPolish: GPU delight lifts shadows preserving hue, polish prompt encodes lights, container persists', async () => {
	// Zero strength preserves input
	assert.deepEqual(applyDelightRgb(0.2, 0.1, 0.05, 0.08, 0), [0.2, 0.1, 0.05])

	// Deep baked shadow is lifted while preserving RGB ratio
	const [dr, dg, db] = applyDelightRgb(0.08, 0.04, 0.02, 0.08, 1)
	assert.ok(dr > 0.08 && dg > 0.04 && db > 0.02)
	assert.ok(Math.abs(dr / dg - 2) < 1e-4)

	// Hot highlight is compressed
	const [hr] = applyDelightRgb(0.95, 0.85, 0.75, 1.2, 1)
	assert.ok(hr < 0.95)

	// Light summary & polish prompt
	const summary = summarizeRelightLights([
		{
			id: 'l1',
			name: 'Warm Key',
			enabled: true,
			kind: 'point',
			x: 0.78,
			y: 0.55,
			z: 0.62,
			color: '#ffb46b',
			intensity: 2.2,
			radius: 0.9,
			specular: 1.0
		}
	])
	assert.ok(
		summary.includes('Warm Key') && summary.includes('mid-right') && summary.includes('#ffb46b')
	)
	const polishPrompt = buildRelightPolishPrompt(summary, { padded: true })
	assert.ok(polishPrompt.includes('Completely erase any residual conflicting shadows'))
	assert.ok(polishPrompt.includes('Warm Key'))

	// Container round-trip persists delightStrength and albedoTransform
	const doc = createBlankDocument('DeLight Test', '1:1', '1K', '#f9f6f1')
	doc.relight.delightStrength = 0.68
	doc.layers = [
		{
			id: 'dl-1',
			name: 'Selfie',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: 256,
			height: 256,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.5,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {
				albedoTransform: { offsetX: 0.02, offsetY: -0.01, scaleX: 1.01, scaleY: 1.01 }
			}
		}
	]
	const zip = await saveProjectContainer(doc)
	const reopened = await loadProjectContainer(zip)
	assert.equal(reopened.relight.delightStrength, 0.68)
	assert.deepEqual(reopened.layers[0]?.perception.albedoTransform, {
		offsetX: 0.02,
		offsetY: -0.01,
		scaleX: 1.01,
		scaleY: 1.01
	})
})

test('sliderMath: parses scaled percentages, units, commas, clamps range, and formats readouts', () => {
	assert.equal(formatSliderReadout(0.5, { displayScale: 100, decimals: 0, unit: '%' }), '50%')
	assert.equal(formatSliderReadout(0.285, { decimals: 2 }), '0.28')
	assert.equal(formatSliderReadout(-1, { displayOverride: 'auto', decimals: 2 }), 'auto')

	assert.equal(parseSliderInput('75%', { min: 0, max: 1, step: 0.01, displayScale: 100 }), 0.75)
	assert.equal(parseSliderInput('150%', { min: 0, max: 1, step: 0.01, displayScale: 100 }), 1)
	assert.equal(parseSliderInput('0,45', { min: 0, max: 1, step: 0.01 }), 0.45)
	assert.equal(parseSliderInput('32px', { min: 1, max: 100, step: 1 }), 32)
	assert.equal(parseSliderInput('not-a-number', { min: 0, max: 1, step: 0.01 }), null)
})

test('prompts: deep NB3 albedo shadow-erasure and dual-input relight polish instructions', () => {
	const albedoPrompt = buildPerceptionPrompt('albedo')
	assert.match(albedoPrompt, /overcast softbox/i)
	assert.match(albedoPrompt, /erase ALL directional shadows/)

	const polishPrompt = buildRelightPolishPrompt('Warm Key', { hasUnlitReference: true })
	assert.match(polishPrompt, /Reference 1/)
	assert.match(polishPrompt, /Re-illuminate this photograph physically/)
})

test('toolCursors: covers all 19 studio tools, clamps hotspots, formats CSS url(), and falls back safely in SSR', () => {
	const tools = [
		'select',
		'direct-select',
		'marquee',
		'lasso',
		'smart-select',
		'crop',
		'paint',
		'pixel-pencil',
		'eraser',
		'heal',
		'clone',
		'tone-brush',
		'fill',
		'pen',
		'shape',
		'shape-builder',
		'width',
		'blend',
		'mesh',
		'live-paint',
		'intertwine',
		'text',
		'touch-type',
		'symbol-sprayer',
		'artboard',
		'perspective-grid',
		'graph',
		'light',
		'eyedropper',
		'hand',
		'zoom'
	] as const
	assert.equal(Object.keys(TOOL_CURSOR_SPEC).length, tools.length)
	for (const tool of tools) {
		const spec = TOOL_CURSOR_SPEC[tool]
		assert.ok(spec.icon.length > 0)
		const spot = computeCursorHotspot(26, spec.hxRatio, spec.hyRatio)
		assert.ok(spot.x >= 0 && spot.x < 26)
		assert.ok(spot.y >= 0 && spot.y < 26)
	}

	assert.deepEqual(computeCursorHotspot(26, -0.5, 1.5), { x: 0, y: 25 })
	assert.equal(
		buildCssCursorValue('data:image/png;base64,AAA', 10, 20, 'crosshair'),
		'url("data:image/png;base64,AAA") 10 20, crosshair'
	)
	assert.equal(getToolCssCursor('hand', 'grabbing'), 'grabbing')
	assert.equal(getToolCssCursor('zoom', 'zoom-out'), 'zoom-out')
	assert.equal(getToolCssCursor('eyedropper'), 'crosshair')
	assert.equal(getToolCssCursor('paint'), 'none')
	assert.equal(getToolCssCursor('eraser'), 'none')
})

test('documentFactory: converts physical units/DPI, clamps px, and builds custom & image-backed documents', () => {
	assert.equal(unitToPixels(210, 'mm', 300), 2480)
	assert.equal(unitToPixels(297, 'mm', 300), 3508)
	assert.equal(unitToPixels(8.5, 'in', 300), 2550)
	assert.equal(unitToPixels(10, 'cm', 72), 283)
	assert.equal(pixelsToUnit(2480, 'mm', 300), 210)
	assert.equal(pixelsToUnit(2550, 'in', 300), 8.5)
	assert.equal(clampCanvasPixels(4), 8)
	assert.equal(clampCanvasPixels(16), 16)
	assert.equal(clampCanvasPixels(12000), 8192)
	assert.equal(stripFileExtension('portrait.final.png'), 'portrait.final')
	assert.equal(stripFileExtension('   '), 'Untitled')
	assert.ok(CANVAS_FORMAT_TEMPLATES.length >= 15)

	const customDoc = createCustomDocument({
		name: 'A4 Poster',
		width: 2480,
		height: 3508,
		backgroundColor: '#ffffff'
	})
	assert.equal(customDoc.width, 2480)
	assert.equal(customDoc.height, 3508)
	assert.equal(customDoc.aspectRatio, '2:3')
	assert.equal(customDoc.layers.length, 0)

	const imgDoc = createDocumentFromImages([
		{ name: 'street-shot.jpg', srcDataUrl: 'data:image/png;base64,AAA', width: 1600, height: 900 },
		{ name: 'overlay.png', srcDataUrl: 'data:image/png;base64,BBB', width: 400, height: 300 }
	])
	assert.equal(imgDoc.name, 'street-shot')
	assert.equal(imgDoc.width, 1600)
	assert.equal(imgDoc.height, 900)
	assert.equal(imgDoc.aspectRatio, '16:9')
	assert.equal(imgDoc.layers.length, 2)
	assert.equal(imgDoc.layers[0]?.name, 'street-shot')
	assert.equal(imgDoc.layers[1]?.x, 600)
	assert.equal(imgDoc.layers[1]?.y, 300)
	assert.equal(imgDoc.selectedLayerId, imgDoc.layers[1]?.id)
})

test('shootLibrary: filters/sorts shots, merges live folder scans, and extracts/applies Session Looks', () => {
	assert.equal(isSupportedShootImage('DSC_0001.JPG'), true)
	assert.equal(isSupportedShootImage('hero.webp'), true)
	assert.equal(isSupportedShootImage('.DS_Store'), false)
	assert.equal(isSupportedShootImage('hero.ilb'), false)
	assert.equal(isSupportedShootImage('hero.imagelab'), false)
	assert.equal(getSidecarNameForPhoto('DSC_0042.JPG'), 'DSC_0042.ilb')

	const items: ShootItem[] = [
		{
			id: 'IMG_10.jpg',
			name: 'IMG_10.jpg',
			baseName: 'IMG_10',
			relativePath: 'IMG_10.jpg',
			lastModified: 200,
			size: 1000,
			mime: 'image/jpeg',
			hasSidecar: false,
			sidecarFileName: 'IMG_10.imagelab',
			thumbUrl: 'blob:10',
			rating: 5,
			flag: 'pick'
		},
		{
			id: 'IMG_2.jpg',
			name: 'IMG_2.jpg',
			baseName: 'IMG_2',
			relativePath: 'IMG_2.jpg',
			lastModified: 300,
			size: 1000,
			mime: 'image/jpeg',
			hasSidecar: true,
			sidecarFileName: 'IMG_2.imagelab',
			thumbUrl: 'blob:2',
			rating: 3,
			flag: 'none'
		},
		{
			id: 'IMG_1.jpg',
			name: 'IMG_1.jpg',
			baseName: 'IMG_1',
			relativePath: 'IMG_1.jpg',
			lastModified: 100,
			size: 1000,
			mime: 'image/jpeg',
			hasSidecar: false,
			sidecarFileName: 'IMG_1.imagelab',
			thumbUrl: 'blob:1',
			rating: 1,
			flag: 'reject'
		}
	]

	const sortedByName = filterAndSortShootItems(items, {
		query: '',
		flag: 'all',
		minRating: 0,
		sortBy: 'name'
	})
	assert.deepEqual(
		sortedByName.map((i) => i.name),
		['IMG_1.jpg', 'IMG_2.jpg', 'IMG_10.jpg']
	)

	const picksOnly = filterAndSortShootItems(items, {
		query: '',
		flag: 'pick',
		minRating: 4,
		sortBy: 'rating'
	})
	assert.deepEqual(
		picksOnly.map((i) => i.name),
		['IMG_10.jpg']
	)

	const merged = mergeScannedShootEntries(
		items,
		[
			{
				id: 'IMG_10.jpg',
				name: 'IMG_10.jpg',
				baseName: 'IMG_10',
				relativePath: 'IMG_10.jpg',
				lastModified: 200,
				size: 1000,
				mime: 'image/jpeg',
				hasSidecar: true,
				sidecarFileName: 'IMG_10.imagelab'
			},
			{
				id: 'IMG_11.jpg',
				name: 'IMG_11.jpg',
				baseName: 'IMG_11',
				relativePath: 'IMG_11.jpg',
				lastModified: 400,
				size: 1200,
				mime: 'image/jpeg',
				hasSidecar: false,
				sidecarFileName: 'IMG_11.imagelab'
			}
		],
		{ 'IMG_11.jpg': { rating: 4, flag: 'pick' } }
	)
	assert.deepEqual(merged.addedIds, ['IMG_11.jpg'])
	assert.deepEqual(merged.removedThumbUrls, ['blob:2', 'blob:1'])
	assert.equal(merged.items[0]?.thumbUrl, 'blob:10')
	assert.equal(merged.items[0]?.rating, 5)
	assert.equal(merged.items[1]?.rating, 4)
	assert.equal(merged.items[1]?.flag, 'pick')

	const sourceDoc = createDocumentFromImages([
		{ name: 'hero.jpg', srcDataUrl: 'data:image/png;base64,AAA', width: 800, height: 600 }
	])
	sourceDoc.layers[0]!.adjustments.exposure = 0.42
	sourceDoc.layers[0]!.adjustments.clarity = 0.25
	sourceDoc.relight.enabled = true
	sourceDoc.relight.roughness = 0.18
	const look = extractLookFromDocument(sourceDoc)
	assert.ok(look)

	const targetDoc = createDocumentFromImages([
		{ name: 'shot2.jpg', srcDataUrl: 'data:image/png;base64,BBB', width: 800, height: 600 }
	])
	const applied = applyLookToDocument(targetDoc, look!)
	assert.equal(applied.layers[0]?.adjustments.exposure, 0.42)
	assert.equal(applied.layers[0]?.adjustments.clarity, 0.25)
	assert.equal(applied.relight.enabled, true)
	assert.equal(applied.relight.roughness, 0.18)
	assert.equal(applied.history.length, 2)
})

test('viewportRulers: computeRulerStep prevents label overlap across zoom levels and uses Atelier palettes', () => {
	assert.equal(computeRulerStep(0.08).major, 1000)
	assert.equal(computeRulerStep(0.2).major, 500)
	assert.equal(computeRulerStep(1.0).major, 100)
	assert.equal(computeRulerStep(8.0).major, 10)
	for (const z of [0.05, 0.08, 0.14, 0.25, 0.5, 1, 2.5, 8, 16]) {
		const { major } = computeRulerStep(z, 72)
		assert.ok(major * z >= 72, `Expected major*zoom >= 72 at zoom=${z}, got ${major * z}`)
	}

	const darkPalette = getRulerThemePalette('dark')
	const lightPalette = getRulerThemePalette('light')
	assert.equal(darkPalette.bg, '#191411')
	assert.equal(lightPalette.bg, '#ebe5db')
	assert.equal(darkPalette.cursorTick, '#c4681e')
	assert.equal(lightPalette.cursorTick, '#c4681e')
})

test('documentTabs: computes dirty state and close-target IDs for all 5 tab context modes', () => {
	const tabs = [
		{ id: 'd1', historyIndex: 0, modifiedAt: 100 },
		{ id: 'd2', historyIndex: 2, modifiedAt: 200 },
		{ id: 'd3', historyIndex: 2, modifiedAt: 300, lastSavedAt: 300 },
		{ id: 'd4', historyIndex: 1, modifiedAt: 400, lastSavedAt: 350 }
	]
	assert.equal(isDocumentDirty(tabs[0]!), false)
	assert.equal(isDocumentDirty(tabs[1]!), true)
	assert.equal(isDocumentDirty(tabs[2]!), false)
	assert.equal(isDocumentDirty(tabs[3]!), true)

	assert.deepEqual(computeDocumentIdsToClose(tabs, 'd2', 'single'), ['d2'])
	assert.deepEqual(computeDocumentIdsToClose(tabs, 'd2', 'others'), ['d1', 'd3', 'd4'])
	assert.deepEqual(computeDocumentIdsToClose(tabs, 'd2', 'right'), ['d3', 'd4'])
	assert.deepEqual(computeDocumentIdsToClose(tabs, 'd4', 'right'), [])
	assert.deepEqual(computeDocumentIdsToClose(tabs, 'd2', 'saved'), ['d1', 'd3'])
	assert.deepEqual(computeDocumentIdsToClose(tabs, 'd2', 'all'), ['d1', 'd2', 'd3', 'd4'])
})

test('viewportZoom: computeWheelZoomFactor scales wheel & pinch smoothly and clampViewportZoom bounds [0.05, 64]', () => {
	assert.equal(computeWheelZoomFactor(0, false), 1)
	assert.ok(computeWheelZoomFactor(-100, false) > 1)
	assert.ok(computeWheelZoomFactor(100, false) < 1)
	assert.ok(computeWheelZoomFactor(-12, true) > computeWheelZoomFactor(-12, false))
	assert.equal(computeWheelZoomFactor(-9999, true), computeWheelZoomFactor(-80, true))
	assert.equal(clampViewportZoom(0.001), 0.05)
	assert.equal(clampViewportZoom(50), 50)
	assert.equal(clampViewportZoom(100), 64)
	assert.equal(clampViewportZoom(1.5), 1.5)
})

test('aiLayerStack: inserts derived AI filter layers above source and hides originals non-destructively', () => {
	const baseDoc = createDocumentFromImages([
		{ name: 'bg.jpg', srcDataUrl: 'data:image/png;base64,BG', width: 1000, height: 800 },
		{ name: 'subject.png', srcDataUrl: 'data:image/png;base64,SUB', width: 500, height: 500 },
		{ name: 'fg.png', srcDataUrl: 'data:image/png;base64,FG', width: 200, height: 200 }
	])
	const subject = baseDoc.layers[1]!
	subject.maskDataUrl = 'data:image/png;base64,MASK'
	subject.perception = { normalDataUrl: 'data:image/png;base64,NRM' }

	const delightLayer = buildDerivedAiFilterLayer(subject, {
		id: 'delight-1',
		name: `${subject.name} · AI De-Light`,
		srcDataUrl: 'data:image/png;base64,ALB',
		width: subject.width,
		height: subject.height,
		preservePerception: true,
		perceptionOverride: { albedoDataUrl: 'data:image/png;base64,ALB' }
	})

	assert.equal(delightLayer.visible, true)
	assert.equal(delightLayer.maskDataUrl, undefined)
	assert.equal(delightLayer.perception.normalDataUrl, 'data:image/png;base64,NRM')
	assert.equal(delightLayer.perception.albedoDataUrl, 'data:image/png;base64,ALB')
	assert.equal(subject.maskDataUrl, 'data:image/png;base64,MASK')

	const nextLayers = insertAiFilterLayerAbove(baseDoc.layers, delightLayer, {
		anchorLayerId: subject.id,
		hideLayerIds: [subject.id]
	})
	assert.deepEqual(
		nextLayers.map((l) => l.id),
		[baseDoc.layers[0]!.id, subject.id, 'delight-1', baseDoc.layers[2]!.id]
	)
	assert.equal(nextLayers[0]?.visible, true)
	assert.equal(nextLayers[1]?.visible, false)
	assert.equal(nextLayers[2]?.visible, true)
	assert.equal(nextLayers[3]?.visible, true)

	// Flattened-canvas filter hides all visible layers and appends on top
	const polishLayer = buildDerivedAiFilterLayer(undefined, {
		id: 'polish-1',
		name: 'NB3 Render Polish',
		srcDataUrl: 'data:image/png;base64,POL',
		width: baseDoc.width,
		height: baseDoc.height,
		relightOverride: { enabled: false }
	})
	const flattenedStack = insertAiFilterLayerAbove(nextLayers, polishLayer, {
		hideLayerIds: nextLayers.filter((l) => l.visible).map((l) => l.id)
	})
	assert.equal(flattenedStack[flattenedStack.length - 1]?.id, 'polish-1')
	assert.equal(flattenedStack[flattenedStack.length - 1]?.visible, true)
	assert.ok(flattenedStack.slice(0, -1).every((l) => l.visible === false))
})

test('wave3d: exportUtils formats byte sizes & scales, and commandPalette matches layers/presets/tools', () => {
	assert.equal(formatByteSize(0), '0 B')
	assert.equal(formatByteSize(512), '512 B')
	assert.equal(formatByteSize(2048), '2.0 KB')
	assert.equal(formatByteSize(2 * 1024 * 1024), '2.00 MB')
	assert.deepEqual(computeScaledExportDims(1920, 1080, 0.5), { width: 960, height: 540 })
	assert.deepEqual(computeScaledExportDims(1920, 1080, 2), { width: 3840, height: 2160 })

	const layerCmds = buildDynamicLayerCommands([
		{ id: 'l-hero', name: 'Hero Ceramic Mug', kind: 'raster' },
		{ id: 'l-bg', name: 'Studio Backdrop', kind: 'raster' }
	])
	assert.equal(layerCmds[0]?.id, 'select-layer:l-hero')
	assert.equal(
		matchCommands('Hero Ceramic', PALETTE_COMMANDS, layerCmds)[0]?.id,
		'select-layer:l-hero'
	)
	assert.equal(matchCommands('golden', PALETTE_COMMANDS, layerCmds)[0]?.id, 'preset:golden')
	assert.equal(matchCommands('eyedropper', PALETTE_COMMANDS, layerCmds)[0]?.id, 'tool:eyedropper')
	assert.equal(matchCommands('delight', PALETTE_COMMANDS, layerCmds)[0]?.id, 'ai-delight')
})

test('layersPanel: clampLayerPanelWidth and clampContextMenuPos stay within bounds', () => {
	assert.equal(clampLayerPanelWidth(120), 220)
	assert.equal(clampLayerPanelWidth(520), 360)
	assert.equal(clampLayerPanelWidth(284.4), 284)
	assert.equal(clampLayerPanelWidth(Number.NaN), 256)

	assert.deepEqual(clampContextMenuPos(200, 500, 200, 360, 260, 600), { x: 54, y: 234 })
	assert.deepEqual(clampContextMenuPos(-20, -10, 200, 360, 260, 600), { x: 6, y: 6 })
	assert.deepEqual(clampContextMenuPos(40, 120, 200, 360, 260, 600), { x: 40, y: 120 })
})

test('selectionOps: normalizes rect/square/center selections, hit-tests ellipse, and clamps to canvas', () => {
	assert.deepEqual(normalizeSelectionRect(100, 120, 40, 60), {
		x: 40,
		y: 60,
		width: 60,
		height: 60
	})
	assert.deepEqual(normalizeSelectionRect(10, 20, 50, 30, true, false), {
		x: 10,
		y: 20,
		width: 40,
		height: 40
	})
	assert.deepEqual(normalizeSelectionRect(100, 100, 120, 110, false, true), {
		x: 80,
		y: 90,
		width: 40,
		height: 20
	})

	const ell = { shape: 'ellipse' as const, x: 0, y: 0, width: 100, height: 100 }
	assert.equal(isPointInSelection(ell, 50, 50), true)
	assert.equal(isPointInSelection(ell, 2, 2), false)

	assert.deepEqual(
		clampSelectionToCanvas({ shape: 'rect', x: -20, y: 10, width: 80, height: 100 }, 100, 80),
		{ shape: 'rect', x: 0, y: 10, width: 60, height: 70 }
	)
	assert.equal(
		clampSelectionToCanvas({ shape: 'rect', x: 0, y: 0, width: 1, height: 10 }, 100, 100),
		null
	)

	// Freehand lasso deduplication, bbox, ray-casting hit-test, and canvas clamping
	assert.equal(
		normalizeLassoSelection([
			{ x: 0, y: 0 },
			{ x: 10, y: 10 }
		]),
		null
	)
	const tri = normalizeLassoSelection([
		{ x: 0, y: 0 },
		{ x: 0.4, y: 0.3 },
		{ x: 100, y: 0 },
		{ x: 50, y: 100 }
	])
	assert.ok(tri && tri.shape === 'lasso' && tri.points?.length === 3)
	assert.equal(isPointInSelection(tri, 50, 30), true)
	assert.equal(isPointInSelection(tri, 5, 90), false)
	const clampedTri = clampSelectionToCanvas(
		{
			shape: 'lasso',
			x: -20,
			y: 0,
			width: 140,
			height: 120,
			points: [
				{ x: -20, y: 0 },
				{ x: 120, y: 0 },
				{ x: 50, y: 120 }
			]
		},
		100,
		80
	)
	assert.deepEqual(
		clampedTri && {
			x: clampedTri.x,
			y: clampedTri.y,
			width: clampedTri.width,
			height: clampedTri.height
		},
		{ x: 0, y: 0, width: 100, height: 80 }
	)

	// Smoothing damps micro-jitter along an edge while preserving shape & feather metadata
	const jittery = [
		{ x: 0, y: 0 },
		{ x: 25, y: 4 },
		{ x: 50, y: -4 },
		{ x: 75, y: 4 },
		{ x: 100, y: 0 },
		{ x: 100, y: 100 },
		{ x: 0, y: 100 }
	]
	const smoothed = smoothLassoPoints(jittery, 0.5)
	assert.ok(smoothed.length >= 5)
	const maxTopJitter = Math.max(...smoothed.slice(1, 4).map((p) => Math.abs(p.y)))
	assert.ok(maxTopJitter < 3.5, `expected jitter damped below 3.5, got ${maxTopJitter}`)

	// Polygonal lasso preserves crisp unsmoothed vertices, featherPx, and 45° angle snapping
	const poly = normalizeLassoSelection(
		[
			{ x: 10, y: 10 },
			{ x: 110, y: 10 },
			{ x: 110, y: 90 },
			{ x: 10, y: 90 }
		],
		{ shape: 'poly-lasso', featherPx: 6 }
	)
	assert.ok(poly && poly.shape === 'poly-lasso' && poly.smoothed === false)
	assert.equal(poly.featherPx, 6)
	assert.equal(isPointInSelection(poly, 50, 50), true)
	assert.equal(isPointInSelection(poly, 2, 2), false)

	const snapped45 = snapSegmentAngle45({ x: 0, y: 0 }, { x: 100, y: 82 })
	assert.ok(Math.abs(snapped45.x - snapped45.y) < 0.2)
})

test('toolVariants: cycles marquee shapes, clamps flyout top, and assigns sub-icons to every tool option', () => {
	assert.equal(cycleMarqueeShape('rect'), 'ellipse')
	assert.equal(cycleMarqueeShape('ellipse'), 'lasso')
	assert.equal(cycleMarqueeShape('lasso'), 'poly-lasso')
	assert.equal(cycleMarqueeShape('poly-lasso'), 'magnetic-lasso')
	assert.equal(cycleMarqueeShape('magnetic-lasso'), 'smart-object')
	assert.equal(cycleMarqueeShape('smart-object'), 'smart-brush')
	assert.equal(cycleMarqueeShape('smart-brush'), 'smart-wand')
	assert.equal(cycleMarqueeShape('smart-wand'), 'smart-range')
	assert.equal(cycleMarqueeShape('smart-range'), 'rect')

	assert.equal(clampFlyoutTop(60, 3, 800), 60)
	assert.equal(clampFlyoutTop(-10, 3, 800), 8)
	assert.equal(clampFlyoutTop(780, 5, 800), 640)

	const noop = () => {}
	const ctx: ToolFlyoutContext = {
		activeTool: 'marquee',
		marqueeKind: 'rect',
		lassoKind: 'lasso',
		smartSelectKind: 'smart-object',
		cropAspect: 'free',
		brushPreset: 'round',
		brushTargetMode: 'auto',
		eraserMode: 'pixel',
		penMode: 'pen',
		fillToolMode: 'linear',
		shapeKind: 'rounded-rect',
		hasMask: true,
		hasSelectedLayer: true,
		canConvertShapeToPath: true,
		canApplyBoolean: true,
		selectedLightKind: 'point',
		eyedropperHex: '#C4681E',
		selectTool: noop,
		setMarqueeKind: noop,
		setLassoKind: noop,
		setSmartSelectKind: noop,
		runSelectSubject: noop,
		setCropAspect: noop,
		trimCropToVisible: noop,
		setBrushPreset: noop,
		setBrushTargetMode: noop,
		setEraserMode: noop,
		setPenMode: noop,
		setFillToolMode: noop,
		setShapeKind: noop,
		convertSelectedToPath: noop,
		applyVectorBoolean: noop,
		openProceduralDialog: noop,
		openPatternDialog: noop,
		invertSelectedMask: noop,
		addAiGuideLayer: noop,
		centerSelected: noop,
		fitSelected: noop,
		openCropDialog: noop,
		fitCanvas: noop,
		zoomStep: noop,
		addHeadingText: noop,
		setSelectedLightKind: noop,
		addLight: noop,
		applyEyedropperTo: noop
	}
	const allTools = [
		'select',
		'direct-select',
		'marquee',
		'lasso',
		'smart-select',
		'crop',
		'paint',
		'eraser',
		'fill',
		'pen',
		'shape',
		'shape-builder',
		'width',
		'blend',
		'mesh',
		'live-paint',
		'intertwine',
		'text',
		'touch-type',
		'symbol-sprayer',
		'artboard',
		'perspective-grid',
		'graph',
		'light',
		'eyedropper',
		'hand',
		'zoom'
	] as const

	for (const tool of allTools) {
		const opts = buildToolFlyoutOptions(tool, ctx)
		assert.ok(opts.length > 0, `${tool} should expose flyout options`)
		for (const opt of opts) {
			assert.ok(opt.icon && opt.icon.length > 0, `${tool}/${opt.id} must define a sub-icon`)
		}
	}
	const eyeOpts = buildToolFlyoutOptions('eyedropper', ctx)
	assert.equal(eyeOpts.find((o) => o.id === 'eye-brush')?.swatchColor, '#C4681E')
	const smartOpts = buildToolFlyoutOptions('smart-select', ctx)
	assert.ok(smartOpts.some((o) => o.id === 'smart-smart-object'))
	assert.ok(smartOpts.some((o) => o.id === 'smart-select-subject'))
})

test('layerRasterize: preserves off-canvas rotated union bounds and exterior layer metadata', () => {
	const union = computeLayersUnionBounds([
		{ x: -40, y: 10, width: 100, height: 80, scaleX: 1, scaleY: 1, rotation: 0 },
		{ x: 100, y: 100, width: 100, height: 40, scaleX: 1, scaleY: 1, rotation: 90 }
	])
	assert.deepEqual(union, { x: -40, y: 10, width: 210, height: 160 })

	assert.deepEqual(stripSourceKindModules(['shape', 'tone', 'mask'], 'svg'), ['tone', 'mask'])
	assert.deepEqual(stripSourceKindModules(['text'], 'text'), undefined)

	const rasterized = buildRasterizedLayerRecord(
		{
			id: 'shp-1',
			name: 'Card',
			kind: 'svg',
			visible: true,
			locked: false,
			opacity: 0.75,
			blendMode: 'multiply',
			x: -25,
			y: 40,
			width: 180,
			height: 120,
			scaleX: 1,
			scaleY: 1,
			rotation: 15,
			zDepth: 0.4,
			svgMarkup: '<svg></svg>',
			shapeSpec: {
				kind: 'rounded-rect',
				width: 180,
				height: 120,
				fillColor: '#c4681e',
				strokeColor: '#201815',
				strokeWidth: 2
			},
			enabledModules: ['shape', 'tone'],
			maskDataUrl: 'data:image/png;base64,MASK',
			maskMode: 'opacity',
			maskInverted: true,
			maskFeather: 4,
			colorTag: 'copper',
			groupId: 'grp-1',
			clippedToBelow: true,
			alphaLock: true,
			adjustments: { ...DEFAULT_ADJUSTMENTS, exposure: 0.4 },
			perception: { normalDataUrl: 'data:image/png;base64,NORM' }
		},
		'data:image/png;base64,RASTER',
		180,
		120
	)
	assert.equal(rasterized.kind, 'raster')
	assert.equal(rasterized.srcDataUrl, 'data:image/png;base64,RASTER')
	assert.equal(rasterized.svgMarkup, undefined)
	assert.equal(rasterized.shapeSpec, undefined)
	assert.equal(rasterized.opacity, 0.75)
	assert.equal(rasterized.blendMode, 'multiply')
	assert.equal(rasterized.x, -25)
	assert.equal(rasterized.rotation, 15)
	assert.equal(rasterized.maskDataUrl, 'data:image/png;base64,MASK')
	assert.equal(rasterized.maskInverted, true)
	assert.equal(rasterized.colorTag, 'copper')
	assert.equal(rasterized.groupId, 'grp-1')
	assert.equal(rasterized.clippedToBelow, true)
	assert.equal(rasterized.alphaLock, true)
	assert.equal(rasterized.adjustments.exposure, 0.4)
	assert.equal(rasterized.perception.normalDataUrl, 'data:image/png;base64,NORM')
	assert.deepEqual(rasterized.enabledModules, ['tone'])
})

test('canvasCrop interactive: aspect presets, handle resizing, outward expansion, min clamp, and hit-testing', () => {
	assert.equal(parseCropAspect('free'), null)
	assert.equal(parseCropAspect('1:1'), 1)
	assert.ok(Math.abs((parseCropAspect('16:9') ?? 0) - 16 / 9) < 1e-6)

	assert.deepEqual(fitCropRectToAspect(1200, 800, 1), {
		x: 200,
		y: 0,
		width: 800,
		height: 800
	})
	assert.deepEqual(fitCropRectToAspect(800, 1200, 16 / 9), {
		x: 0,
		y: 375,
		width: 800,
		height: 450
	})

	const base = { x: 100, y: 100, width: 400, height: 300 }
	assert.deepEqual(updateCropRectByHandle(base, 'move', -40, 25), {
		x: 60,
		y: 125,
		width: 400,
		height: 300
	})
	// Outward canvas expansion past origin
	assert.deepEqual(updateCropRectByHandle(base, 'nw', -150, -120), {
		x: -50,
		y: -20,
		width: 550,
		height: 420
	})
	// Minimum 64px clamp when dragging opposite edges past each other
	const clamped = updateCropRectByHandle(base, 'se', -390, -290)
	assert.deepEqual(clamped, { x: 100, y: 100, width: 64, height: 64 })
	// Locked 1:1 ratio anchor on SE corner
	const locked = updateCropRectByHandle({ x: 0, y: 0, width: 400, height: 400 }, 'se', -120, -40, 1)
	assert.deepEqual(locked, { x: 0, y: 0, width: 280, height: 280 })

	const cam = { panX: 50, panY: 50, zoom: 1 }
	assert.equal(hitTestCropHandle(base, 150, 150, cam), 'nw')
	assert.equal(hitTestCropHandle(base, 550, 450, cam), 'se')
	assert.equal(hitTestCropHandle(base, 300, 150, cam), 'n')
	assert.equal(hitTestCropHandle(base, 300, 300, cam), 'move')
	assert.equal(hitTestCropHandle(base, 60, 60, cam), null)
	assert.equal(cursorForCropHandle(null), 'crosshair')
	assert.equal(cursorForCropHandle('move'), 'move')
	assert.equal(cursorForCropHandle('nw'), 'nwse-resize')
})

test('confirmDialog: resolves active request, cancels superseded prompt, and degrades safely in SSR', async () => {
	// Node SSR resolves safely to cancel without throwing
	const ssrResult = await requestStudioConfirm({
		title: 'Unsaved',
		message: 'Close?',
		confirmLabel: 'Discard'
	})
	assert.equal(ssrResult, 'cancel')

	const p1 = useConfirmStore.getState().openConfirm({
		title: 'First',
		message: 'Close tab 1?',
		confirmLabel: 'Discard',
		saveLabel: 'Save & Close'
	})
	assert.equal(useConfirmStore.getState().active?.request.title, 'First')

	// Opening a second prompt cancels the first cleanly
	const p2 = useConfirmStore.getState().openConfirm({
		title: 'Second',
		message: 'Close tab 2?',
		confirmLabel: 'Discard'
	})
	assert.equal(await p1, 'cancel')
	assert.equal(useConfirmStore.getState().active?.request.title, 'Second')

	useConfirmStore.getState().resolveConfirm('save')
	assert.equal(await p2, 'save')
	assert.equal(useConfirmStore.getState().active, null)
})
