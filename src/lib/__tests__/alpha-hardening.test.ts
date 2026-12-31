import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { unzipSync } from 'fflate'
import { buildAovPackZip } from '../aovExport'
import { sha256HexSync } from '../container'
import { DEFAULT_ADJUSTMENTS, defaultDepthFx, defaultRelight } from '../demoProjects'
import { createDefaultFxItem } from '../layerFx/fxSchema'
import {
	applyHistoryDelta,
	commitDeltaHistory,
	computeHistoryDelta,
	getHistoryStateAt,
	snapshotFromDoc
} from '../historyDelta'
import {
	createInitialTimelineFromSnapshot,
	deleteProceduralFeature,
	deriveProceduralFeatureFromTransition,
	evaluateProceduralTimeline,
	isPureVisibilityOrToggleTransition,
	recordFeatureAtRollback,
	syncVisibilityToggleIntoTimeline
} from '../proceduralTimeline'
import { pushDocHistory } from '../../store/studioHelpers'
import { formatPsdImportToast } from '../psdInterop'
import { buildDocumentSvgMarkup, sanitizeSvgMarkup } from '../svgParser'
import type { Layer, StudioDocument } from '../types'

const TINY_PNG_DATA_URL =
	'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function makeBaseDoc(layers: Layer[] = []): StudioDocument {
	return {
		id: 'doc-alpha',
		name: 'Alpha Test',
		formatVersion: 1,
		schemaRevision: '1.7',
		width: 1024,
		height: 1024,
		dpi: 72,
		aspectRatio: '1:1',
		backgroundColor: '#ffffff',
		layers,
		guides: [],
		selectedLayerId: layers[0]?.id ?? null,
		relight: defaultRelight(),
		depthFx: defaultDepthFx(),
		references: [],
		brandKit: { swatches: [], fonts: [] },
		conversation: [],
		history: [],
		historyIndex: -1,
		modifiedAt: Date.now()
	}
}

function makeLayer(overrides: Partial<Layer> = {}): Layer {
	return {
		id: 'layer-1',
		name: 'Base',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 100,
		y: 120,
		width: 400,
		height: 300,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		srcDataUrl: TINY_PNG_DATA_URL,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {},
		...overrides
	}
}

describe('Alpha 0.1 — SHA-256 plain-HTTP fallback', () => {
	it('matches NIST FIPS-180-4 vectors and Web Crypto sha256Hex', async () => {
		const enc = new TextEncoder()
		assert.equal(
			sha256HexSync(enc.encode('')),
			'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
		)
		assert.equal(
			sha256HexSync(enc.encode('abc')),
			'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
		)
		const payload = enc.encode('ImageLab Alpha 0.1 '.repeat(120))
		const syncDigest = sha256HexSync(payload)
		const subtleBuf = await globalThis.crypto.subtle.digest('SHA-256', payload)
		const asyncDigest = Array.from(new Uint8Array(subtleBuf))
			.map((b) => b.toString(16).padStart(2, '0'))
			.join('')
		assert.equal(syncDigest, asyncDigest)
	})
})

describe('Alpha 0.1 — Hardened SVG sanitizer & exporter', () => {
	it('strips <style>, <animate>, <set>, malformed </script >, slash event handlers, external hrefs, and obfuscated javascript:', () => {
		const malicious = [
			'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" /onload="alert(1)">',
			'<style>rect { fill: url(https://evil.example/x); }</style>',
			'<script>alert(1)</script >',
			'<animate attributeName="href" to="javascript:alert(2)" />',
			'<set attributeName="onmouseover" to="alert(3)" />',
			'<use href="https://evil.example/sprite.svg#icon" />',
			'<use href="#local-ok" />',
			'<a href="&#x6a;avascript:alert(4)"><rect style="background:url(https://evil.example/track)" width="10" height="10" /></a>',
			`<image href="${TINY_PNG_DATA_URL}" width="10" height="10" />`,
			'<image href="https://evil.example/pixel.png" width="10" height="10" />',
			'</svg>'
		].join('')

		const safe = sanitizeSvgMarkup(malicious)
		assert.doesNotMatch(safe, /<script/i)
		assert.doesNotMatch(safe, /<style/i)
		assert.doesNotMatch(safe, /<animate/i)
		assert.doesNotMatch(safe, /<set\b/i)
		assert.doesNotMatch(safe, /onload\s*=/i)
		assert.doesNotMatch(safe, /evil\.example/i)
		assert.doesNotMatch(safe, /avascript:/i)
		assert.match(safe, /href="#local-ok"/)
		assert.match(safe, /data:image\/png;base64,/)
	})

	it('exports SVG with XML escaping, multiline <tspan>, safe flipped transforms, svgMarkup layers, and filters out isAiGuide', () => {
		const doc = makeBaseDoc([
			makeLayer({ id: 'guide', name: 'AI Guide', isAiGuide: true }),
			makeLayer({
				id: 'txt',
				name: 'Headline',
				kind: 'text',
				srcDataUrl: undefined,
				x: 40,
				y: 50,
				width: 300,
				height: 120,
				textStyle: {
					text: 'Line 1 & <A>\nLine 2',
					fontFamily: 'DM "Serif" Display',
					fontSize: 32,
					fontWeight: 700,
					italic: true,
					letterSpacing: 1,
					lineHeight: 1.2,
					color: '#111111',
					align: 'left',
					shadowBlur: 0,
					shadowColor: '#000',
					shadowOffsetX: 0,
					shadowOffsetY: 0
				}
			}),
			makeLayer({
				id: 'vec',
				name: 'Vector',
				kind: 'svg',
				srcDataUrl: undefined,
				svgMarkup:
					'<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#c4681e"/></svg>',
				scaleX: -1,
				rotation: 15
			})
		])

		const out = buildDocumentSvgMarkup(doc)
		assert.doesNotMatch(out, /AI Guide/)
		assert.match(out, /<tspan[^>]*>Line 1 &amp; &lt;A&gt;<\/tspan>/)
		assert.match(out, /<tspan[^>]*>Line 2<\/tspan>/)
		assert.match(out, /font-family="DM &quot;Serif&quot; Display"/)
		assert.match(out, /transform="translate\([^)]+\) rotate\(15\.00\) scale\(-1 1\)/)
		assert.match(out, /<g id="vec"[^>]*>/)
		assert.match(out, /<path d="M 50 10 C [^"]+" fill="#c4681e"\/>/)
		assert.doesNotMatch(out, /data:image\/svg\+xml;charset=utf-8,/)
	})

	it('excludes isAiGuide layers and preserves svgMarkup layers in AOV Pack ZIP', () => {
		const doc = makeBaseDoc([
			makeLayer({ id: 'guide', name: 'AI Guide', isAiGuide: true }),
			makeLayer({
				id: 'vec',
				name: 'Logo Vector',
				kind: 'svg',
				srcDataUrl: undefined,
				svgMarkup: '<svg viewBox="0 0 64 64"><rect width="64" height="64" fill="#c4681e"/></svg>'
			})
		])
		const zip = buildAovPackZip(doc, new Uint8Array([1, 2, 3]), new Uint8Array([4, 5, 6]))
		const entries = Object.keys(unzipSync(zip))
		assert.ok(!entries.some((e) => e.includes('AI_Guide')))
		assert.ok(entries.some((e) => e.endsWith('Logo_Vector/rgb.svg')))
	})
})

describe('Alpha 0.1 — Procedural timeline & delta history fidelity', () => {
	it('does not classify $0 AI Guide layer creation as a paid ai-checkpoint', () => {
		const doc0 = makeBaseDoc()
		const snap0 = snapshotFromDoc(doc0)
		const doc1 = makeBaseDoc([makeLayer({ id: 'g1', name: 'AI Guide', isAiGuide: true })])
		const feat = deriveProceduralFeatureFromTransition(snap0, snapshotFromDoc(doc1), {
			label: 'AI Guide Layer',
			kind: 'layer',
			selectedLayerId: 'g1'
		})
		assert.ok(feat)
		assert.equal(feat.kind, 'layer-create')
	})

	it('classifies ai-upscale with mode=upscale so pre-existing layers are not stretched on replay', () => {
		const baseLayer = makeLayer({ id: 'base', x: 50, y: 60, scaleX: 1, scaleY: 1 })
		const snap0 = snapshotFromDoc(makeBaseDoc([baseLayer]))
		const upscaledLayer = makeLayer({ id: 'up1', name: 'Upscale 2K', width: 2048, height: 2048 })
		const doc1 = makeBaseDoc([{ ...baseLayer, visible: false }, upscaledLayer])
		doc1.width = 2048
		doc1.height = 2048

		const feat = deriveProceduralFeatureFromTransition(snap0, snapshotFromDoc(doc1), {
			label: 'Upscale 2K',
			kind: 'ai-upscale',
			selectedLayerId: 'up1',
			costUsd: 0.08
		})
		assert.ok(feat)
		assert.equal(feat.payload.canvasSize?.mode, 'upscale')

		let tl = createInitialTimelineFromSnapshot(snap0)
		tl = recordFeatureAtRollback(tl, feat)
		const replayed = evaluateProceduralTimeline(tl)
		const replayedBase = replayed.layers.find((l) => l.id === 'base')
		assert.equal(replayed.width, 2048)
		assert.equal(replayedBase?.scaleX, 1)
		assert.equal(replayedBase?.x, 50)
	})

	it('keeps uniform canvas crop relative and cascades delete for multiLayerPatches dependents', () => {
		const l1 = makeLayer({ id: 'l1', x: 200, y: 200 })
		const snap0 = snapshotFromDoc(makeBaseDoc([l1]))
		const docCropped = makeBaseDoc([{ ...l1, x: 100, y: 120 }])
		docCropped.width = 800
		docCropped.height = 800

		const cropFeat = deriveProceduralFeatureFromTransition(snap0, snapshotFromDoc(docCropped), {
			label: 'Crop Canvas',
			kind: 'layer',
			selectedLayerId: 'l1'
		})
		assert.ok(cropFeat)
		assert.equal(cropFeat.kind, 'canvas-crop')
		assert.equal(cropFeat.payload.canvasSize?.cropX, 100)
		assert.equal(cropFeat.payload.canvasSize?.cropY, 80)
		assert.equal(cropFeat.payload.multiLayerPatches, undefined)

		// Verify cascade deletion catches multiLayerPatches dependents on orphaned layers
		let tl = createInitialTimelineFromSnapshot(snapshotFromDoc(makeBaseDoc()))
		const createFeat = deriveProceduralFeatureFromTransition(
			snapshotFromDoc(makeBaseDoc()),
			snap0,
			{ label: 'Add Layer', kind: 'layer', selectedLayerId: 'l1' }
		)!
		tl = recordFeatureAtRollback(tl, createFeat)
		tl = recordFeatureAtRollback(tl, {
			id: 'dep-multi',
			kind: 'layer-style',
			label: 'Batch Opacity',
			timestamp: new Date().toISOString(),
			iconKind: 'layer',
			dependsOnLayerIds: ['l1'],
			payload: { multiLayerPatches: { l1: { opacity: 0.5 } } }
		})
		const deleted = deleteProceduralFeature(tl, createFeat.id)
		assert.equal(deleted.removedCount, 2)
		assert.equal(deleted.timeline.features.length, 0)
	})

	it('preserves dpi and guides across history delta round-trips', () => {
		const docA = makeBaseDoc([makeLayer()])
		docA.dpi = 72
		docA.guides = [{ id: 'g1', axis: 'x', pos: 256 }]
		const docB = {
			...docA,
			dpi: 300,
			guides: [
				{ id: 'g1', axis: 'x' as const, pos: 256 },
				{ id: 'g2', axis: 'y' as const, pos: 512 }
			]
		}
		const snapA = snapshotFromDoc(docA)
		const snapB = snapshotFromDoc(docB)
		const fwd = computeHistoryDelta(snapA, snapB)
		const bwd = computeHistoryDelta(snapB, snapA)

		const appliedFwd = applyHistoryDelta(snapA, fwd)
		assert.equal(appliedFwd.dpi, 300)
		assert.equal(appliedFwd.guides?.length, 2)

		const appliedBwd = applyHistoryDelta(appliedFwd, bwd)
		assert.equal(appliedBwd.dpi, 72)
		assert.equal(appliedBwd.guides?.length, 1)
	})

	it('formats PSD import toast with skipped adjustment warning when present', () => {
		const doc = makeBaseDoc([makeLayer()])
		doc.extensions = { psdImportSkippedAdjustments: 2 }
		const notice = formatPsdImportToast('poster.psd', doc)
		assert.equal(notice.tone, 'info')
		assert.match(notice.message, /2 unsupported PSD adjustments skipped/)
	})

	it('keeps Layer FX eye toggles off the timeline, preserves hidden state on replay, and cancels net-zero toggles/edits', () => {
		const ds = createDefaultFxItem('drop-shadow', 'fx-ds-1')
		const camLayer = makeLayer({
			id: 'cam-1',
			name: 'Rangefinder Camera',
			effects: { enabled: true, items: [ds] }
		})
		let doc = makeBaseDoc([camLayer])
		doc.timeline = createInitialTimelineFromSnapshot(snapshotFromDoc(doc))
		const seeded = commitDeltaHistory(
			[],
			-1,
			snapshotFromDoc(doc),
			{
				id: 'op-0',
				label: 'Open Field Guide',
				kind: 'create',
				timestamp: new Date().toISOString()
			},
			80
		)
		doc = { ...doc, history: seeded.history, historyIndex: seeded.historyIndex }
		assert.equal(doc.timeline!.features.length, 1)
		assert.equal(doc.history.length, 1)

		// Toggle Drop Shadow eye OFF -> 0 new timeline tiles, replay keeps Drop Shadow hidden, 1 undoable history entry
		const offDoc: StudioDocument = {
			...doc,
			layers: doc.layers.map((l) => ({
				...l,
				effects: { ...l.effects!, items: [{ ...ds, enabled: false }] }
			}))
		}
		assert.equal(
			isPureVisibilityOrToggleTransition(snapshotFromDoc(doc), snapshotFromDoc(offDoc)),
			true
		)
		const afterOff = pushDocHistory(offDoc, 'Layer Style: Drop Shadow', 'layer')
		assert.equal(
			afterOff.timeline!.features.length,
			1,
			'Toggling Drop Shadow eye OFF must not add a timeline tile'
		)
		assert.equal(afterOff.history.length, 2, 'Undo history still records a single toggle step')
		const replayedOff = evaluateProceduralTimeline(afterOff.timeline!)
		assert.equal(
			replayedOff.layers[0]?.effects?.items?.[0]?.enabled,
			false,
			'Timeline replay must keep Drop Shadow hidden (no resurrection on scrub)'
		)

		// Undo (historyIndex 0) restores Drop Shadow ON cleanly
		const undoneSnap = getHistoryStateAt(afterOff, 0)
		assert.equal(undoneSnap.layers[0]?.effects?.items?.[0]?.enabled, true)

		// Toggle Drop Shadow eye back ON -> net-zero cancellation pops the history entry completely!
		const onAgainDoc: StudioDocument = {
			...afterOff,
			layers: afterOff.layers.map((l) => ({
				...l,
				effects: { ...l.effects!, items: [{ ...ds, enabled: true }] }
			}))
		}
		const afterOnAgain = pushDocHistory(onAgainDoc, 'Layer Style: Drop Shadow', 'layer')
		assert.equal(afterOnAgain.timeline!.features.length, 1)
		assert.equal(
			afterOnAgain.history.length,
			1,
			'Off -> On net-zero toggle must cancel out cleanly in undo history'
		)
		assert.equal(
			evaluateProceduralTimeline(afterOnAgain.timeline!).layers[0]?.effects?.items?.[0]?.enabled,
			true
		)

		// Net-zero cancellation for parametric edits on Timeline (+50px then -50px nudge)
		const movedRight = pushDocHistory(
			{
				...afterOnAgain,
				layers: afterOnAgain.layers.map((l) => ({ ...l, x: l.x + 50 }))
			},
			'Nudge Layer',
			'layer'
		)
		assert.equal(movedRight.timeline!.features.length, 2)
		const movedBack = pushDocHistory(
			{
				...movedRight,
				layers: movedRight.layers.map((l) => ({ ...l, x: l.x - 50 }))
			},
			'Nudge Layer',
			'layer'
		)
		assert.equal(
			movedBack.timeline!.features.length,
			1,
			'Net-zero coalesced transform (+50 then -50) must cancel out on timeline'
		)
		assert.equal(
			movedBack.history.length,
			1,
			'Net-zero coalesced transform (+50 then -50) must cancel out in undo history'
		)

		// Direct syncVisibilityToggleIntoTimeline keeps GPU filter eye toggles off timeline too
		const fltSync = syncVisibilityToggleIntoTimeline(
			afterOnAgain.timeline!,
			snapshotFromDoc(afterOnAgain),
			snapshotFromDoc(offDoc)
		)
		assert.equal(fltSync.features.length, 1)
		assert.equal(evaluateProceduralTimeline(fltSync).layers[0]?.effects?.items?.[0]?.enabled, false)
	})

	it('makes layer, solo, and group visibility toggles 1:1 undoable via Ctrl+Z without adding timeline tiles', () => {
		const layerA = makeLayer({ id: 'vis-a', name: 'Sketch', visible: true, groupId: 'grp-1' })
		const layerB = makeLayer({ id: 'vis-b', name: 'Ink', visible: true })
		let doc = makeBaseDoc([layerA, layerB])
		doc.groups = [
			{ id: 'grp-1', name: 'Drafts', collapsed: false, visible: true, locked: false, opacity: 1 }
		]
		doc.timeline = createInitialTimelineFromSnapshot(snapshotFromDoc(doc))
		const seeded = commitDeltaHistory(
			[],
			-1,
			snapshotFromDoc(doc),
			{
				id: 'op-0',
				label: 'New Document',
				kind: 'create',
				timestamp: new Date().toISOString()
			},
			80
		)
		doc = { ...doc, history: seeded.history, historyIndex: seeded.historyIndex }
		const baseFeatCount = doc.timeline!.features.length

		// 1. Hide layerA -> recorded in undo history with detail "Hidden", 0 new timeline tiles
		const hidA = pushDocHistory(
			{ ...doc, layers: doc.layers.map((l) => (l.id === 'vis-a' ? { ...l, visible: false } : l)) },
			'Visibility',
			'layer'
		)
		assert.equal(hidA.history.length, 2)
		assert.equal(hidA.historyIndex, 1)
		assert.equal(hidA.history[1]?.detail, 'Hidden')
		assert.equal(hidA.timeline!.features.length, baseFeatCount)
		assert.equal(evaluateProceduralTimeline(hidA.timeline!).layers[0]?.visible, false)

		// Ctrl+Z restores layerA visible = true
		const undoneHide = getHistoryStateAt(hidA, 0)
		assert.equal(undoneHide.layers[0]?.visible, true)

		// 2. Show layerA again -> discrete undo entry so immediate Ctrl+Z toggles it hidden again
		const shownA = pushDocHistory(
			{ ...hidA, layers: hidA.layers.map((l) => (l.id === 'vis-a' ? { ...l, visible: true } : l)) },
			'Visibility',
			'layer'
		)
		assert.equal(shownA.history.length, 3)
		assert.equal(shownA.history[2]?.detail, 'Shown')
		assert.equal(shownA.timeline!.features.length, baseFeatCount)
		assert.equal(getHistoryStateAt(shownA, 1).layers[0]?.visible, false)

		// 3. Solo Layer (Alt+Click on vis-b) -> hides vis-a, undoable, 0 timeline tiles
		const soloed = pushDocHistory(
			{
				...shownA,
				layers: shownA.layers.map((l) => ({ ...l, visible: l.id === 'vis-b' })),
				selectedLayerId: 'vis-b'
			},
			'Solo Layer',
			'layer'
		)
		assert.equal(soloed.history.length, 4)
		assert.equal(soloed.timeline!.features.length, baseFeatCount)
		assert.equal(getHistoryStateAt(soloed, 2).layers[0]?.visible, true)

		// 4. Group visibility toggle -> undoable, 0 new timeline tiles, preserved on replay
		const hidGroup = pushDocHistory(
			{
				...soloed,
				groups: soloed.groups!.map((g) => (g.id === 'grp-1' ? { ...g, visible: false } : g))
			},
			'Group Visibility',
			'layer'
		)
		assert.equal(hidGroup.history.length, 5)
		assert.equal(hidGroup.timeline!.features.length, baseFeatCount)
		assert.equal(evaluateProceduralTimeline(hidGroup.timeline!).groups?.[0]?.visible, false)
		assert.equal(getHistoryStateAt(hidGroup, 3).groups?.[0]?.visible, true)
	})
})
