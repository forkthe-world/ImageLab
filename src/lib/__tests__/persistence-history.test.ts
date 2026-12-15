// Persistence, Binary Asset Store & Sparse Delta Undo Unit Tests
// --------------------------------------------------------------
// Description: Verifies Phase 1 sparse structural-sharing undo history (80 steps),
// OPFS/IDB binary blob encoding/hashing, and workspacePersistence v3 packing & v2 migration.

import assert from 'node:assert/strict'
import test from 'node:test'
import {
	BLOB_ASSET_PREFIX,
	bytesAndMimeToDataUrl,
	decodeOpfsEnvelope,
	encodeOpfsEnvelope,
	extractDataUrlMimeAndBytes,
	hashBinaryAsset,
	putBinaryAsset,
	resetAssetStoreCachesForTest,
	sweepUnusedAssets
} from '../assetStore'
import { createBlankDocument, DEFAULT_ADJUSTMENTS } from '../demoProjects'
import {
	applyHistoryDelta,
	commitDeltaHistory,
	computeHistoryDelta,
	getHistoryStateAt,
	materializeHistoryState,
	snapshotFromDoc,
	trimHistoryWithAnchor
} from '../historyDelta'
import type { Layer, StudioDocument } from '../types'
import {
	packWorkspaceSnapshot,
	packWorkspaceToBlobs,
	unpackWorkspaceFromBlobs,
	WORKSPACE_SNAPSHOT_V3,
	type PersistedWorkspaceSlice
} from '../workspacePersistence'

function makeTestLayer(id: string, name: string, srcDataUrl: string, x = 0): Layer {
	return {
		id,
		name,
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x,
		y: 0,
		width: 256,
		height: 256,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		srcDataUrl,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
}

test('historyDelta: 80-step delta undo/redo shares untouched layers, preserves unset fields, and coalesces edits', () => {
	const sharedSrc = `data:image/png;base64,${'A'.repeat(600)}`
	const maskSrc = `data:image/png;base64,${'M'.repeat(600)}`

	const doc: StudioDocument = createBlankDocument('Delta Test', '1:1', '1K', '#f9f6f1')
	const baseLayer = makeTestLayer('l1', 'Hero', sharedSrc, 10)
	baseLayer.maskDataUrl = maskSrc
	doc.layers = [baseLayer]
	doc.selectedLayerId = 'l1'
	doc.history = [
		{
			id: 'op-0',
			label: 'Init',
			kind: 'create',
			timestamp: '2026-12-12T00:00:00.000Z',
			snapshot: snapshotFromDoc(doc)
		}
	]
	doc.historyIndex = 0

	// Push 85 distinct structural/non-coalescing steps to verify anchor trimming at maxHistory=80
	for (let step = 1; step <= 85; step++) {
		const prevLayers = doc.layers
		const updatedHero: Layer = { ...prevLayers[0]!, x: 10 + step * 4 }
		if (step === 20) {
			// Explicitly remove maskDataUrl to verify JSON-safe unsetLayerFields!
			delete updatedHero.maskDataUrl
		}
		if (step === 40) {
			updatedHero.maskDataUrl = maskSrc
		}
		doc.layers = [updatedHero]
		const res = commitDeltaHistory(
			doc.history,
			doc.historyIndex,
			snapshotFromDoc(doc),
			{
				id: `op-${step}`,
				label: `Add Step ${step}`,
				kind: 'layer',
				timestamp: `2026-12-12T00:00:${String(step % 60).padStart(2, '0')}.000Z`
			},
			80
		)
		doc.history = res.history
		doc.historyIndex = res.historyIndex
	}

	assert.equal(doc.history.length, 80, 'History must cap at MAX_HISTORY=80')
	assert.equal(doc.historyIndex, 79)
	assert.ok(doc.history[0]?.snapshot, 'Trimmed history[0] must re-anchor a full snapshot')
	assert.equal(doc.history[79]?.snapshot, undefined, 'Delta ops must NOT store full snapshots')
	assert.ok(doc.history[79]?.forward, 'Delta ops must store forward patch')
	assert.ok(doc.history[79]?.backward, 'Delta ops must store backward patch')

	// Simulate JSON round-trip (like IndexedDB persistence) to prove unsetLayerFields survives JSON!
	const roundTripped: StudioDocument = JSON.parse(JSON.stringify(doc))

	// Step 20 is at index 20 - 6 = 14 (since 6 oldest ops 0..5 were trimmed when reaching 85 -> 80)
	const atStep19 = getHistoryStateAt(roundTripped, 13)
	const atStep20 = getHistoryStateAt(roundTripped, 14)
	const atStep40 = getHistoryStateAt(roundTripped, 34)
	const atStep85 = getHistoryStateAt(roundTripped, 79)

	assert.equal(atStep19.layers[0]?.x, 10 + 19 * 4)
	assert.equal(atStep19.layers[0]?.maskDataUrl, maskSrc)
	assert.equal(atStep20.layers[0]?.x, 10 + 20 * 4)
	assert.equal(
		atStep20.layers[0]?.maskDataUrl,
		undefined,
		'Unset optional field must remain undefined after JSON round-trip and undo!'
	)
	assert.equal(atStep40.layers[0]?.maskDataUrl, maskSrc)
	assert.equal(atStep85.layers[0]?.x, 10 + 85 * 4)

	// Structural sharing check: untouched srcDataUrl string is not duplicated in forward patch
	assert.equal(doc.history[79]?.forward?.patchedLayers?.l1?.srcDataUrl, undefined)

	// Consecutive coalescing edits on same layer merge cleanly into 1 delta relative to before-prev
	const preCoalesceCount = doc.history.length
	doc.layers = [{ ...doc.layers[0]!, opacity: 0.8 }]
	let c = commitDeltaHistory(
		doc.history,
		doc.historyIndex,
		snapshotFromDoc(doc),
		{ id: 'c1', label: 'Opacity', kind: 'layer', timestamp: '2026-12-12T00:02:00.000Z' },
		90
	)
	doc.history = c.history
	doc.historyIndex = c.historyIndex
	doc.layers = [{ ...doc.layers[0]!, opacity: 0.45 }]
	c = commitDeltaHistory(
		doc.history,
		doc.historyIndex,
		snapshotFromDoc(doc),
		{ id: 'c2', label: 'Opacity', kind: 'layer', timestamp: '2026-12-12T00:02:01.000Z' },
		90
	)
	doc.history = c.history
	doc.historyIndex = c.historyIndex
	assert.equal(doc.history.length, preCoalesceCount + 1)
	assert.equal(doc.history[doc.historyIndex]?.mergeCount, 2)
	const undoneCoalesced = getHistoryStateAt(doc, doc.historyIndex - 1)
	assert.equal(undoneCoalesced.layers[0]?.opacity, 1)

	// Direct delta compute/apply sanity with layer add/remove/reorder
	const snapA = snapshotFromDoc(doc)
	const layerB = makeTestLayer('l2', 'Second', sharedSrc, 90)
	const snapB = { ...snapA, layers: [layerB, snapA.layers[0]!] }
	const fwd = computeHistoryDelta(snapA, snapB)
	const bwd = computeHistoryDelta(snapB, snapA)
	const appliedFwd = applyHistoryDelta(snapA, fwd)
	assert.deepEqual(
		appliedFwd.layers.map((l) => l.id),
		['l2', 'l1']
	)
	const appliedBwd = applyHistoryDelta(appliedFwd, bwd)
	assert.deepEqual(
		appliedBwd.layers.map((l) => l.id),
		['l1']
	)

	// trimHistoryWithAnchor preserves materializeHistoryState
	const trimmed = trimHistoryWithAnchor(doc.history, doc.historyIndex, 5, snapshotFromDoc(doc))
	assert.equal(trimmed.history.length, 5)
	assert.ok(trimmed.history[0]?.snapshot)
	const restoredEnd = materializeHistoryState(
		trimmed.history,
		0,
		trimmed.historyIndex,
		trimmed.history[0]!.snapshot!
	)
	assert.equal(restoredEnd.layers[0]?.opacity, 0.45)
})

test('assetStore: binary dataUrl <-> bytes, OPFS envelope framing, hashing, and SSR safety', async () => {
	resetAssetStoreCachesForTest()

	const rawBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 250, 255, 0, 42])
	const dataUrl = bytesAndMimeToDataUrl(rawBytes, 'image/png')
	assert.ok(dataUrl.startsWith('data:image/png;base64,'))

	const decoded = extractDataUrlMimeAndBytes(dataUrl)
	assert.ok(decoded)
	assert.equal(decoded.mime, 'image/png')
	assert.deepEqual(Array.from(decoded.bytes), Array.from(rawBytes))

	// OPFS binary envelope round-trip
	const env = encodeOpfsEnvelope(rawBytes, 'image/webp')
	const envDecoded = decodeOpfsEnvelope(env)
	assert.ok(envDecoded)
	assert.equal(envDecoded.mime, 'image/webp')
	assert.deepEqual(Array.from(envDecoded.bytes), Array.from(rawBytes))
	assert.equal(decodeOpfsEnvelope(new Uint8Array([0, 1, 2])), null)

	// Deterministic content hash
	const h1 = await hashBinaryAsset(rawBytes, 'image/png')
	const h2 = await hashBinaryAsset(rawBytes, 'image/png')
	const h3 = await hashBinaryAsset(rawBytes, 'image/jpeg')
	assert.equal(h1, h2)
	assert.notEqual(h1, h3)
	assert.equal(h1.length, 32)

	// SSR/Node fallback (no OPFS / no IndexedDB) returns original dataUrl safely without throwing
	const bigUrl = `data:image/png;base64,${'Q'.repeat(400)}`
	assert.equal(await putBinaryAsset(bigUrl), bigUrl)
	assert.equal(await sweepUnusedAssets(new Set()), 0)
})

test('workspacePersistence v3: offloads blobs, deduplicates pattern tiles & delta ops, and auto-migrates v2', async () => {
	const heroUrl = `data:image/png;base64,${'H'.repeat(500)}`
	const tileUrl = `data:image/svg+xml;base64,${'T'.repeat(500)}`
	const deltaPaintUrl = `data:image/png;base64,${'P'.repeat(500)}`

	const doc = createBlankDocument('V3 Test', '1:1', '1K', '#f9f6f1')
	const hero = makeTestLayer('l-hero', 'Hero', heroUrl)
	hero.patternSpec = {
		sourceType: 'custom',
		patternId: 'pat-1',
		tileDataUrl: tileUrl,
		tileWidth: 128,
		tileHeight: 128,
		repeatMode: 'grid',
		tileScale: 0.5,
		rotationDeg: 0,
		tileRotationDeg: 0,
		spacingX: 0,
		spacingY: 0,
		offsetX: 0,
		offsetY: 0,
		jitterPos: 0,
		jitterRot: 0,
		seed: 's1'
	}
	hero.shapeSpec = {
		kind: 'rect',
		width: 200,
		height: 200,
		fillColor: '#c4681e',
		strokeColor: '#201815',
		strokeWidth: 2,
		patternFill: {
			patternId: 'pat-1',
			tileDataUrl: tileUrl,
			scale: 0.25,
			rotationDeg: 0
		}
	}
	doc.layers = [hero]
	doc.selectedLayerId = 'l-hero'
	doc.history = [
		{
			id: 'op-0',
			label: 'Init',
			kind: 'create',
			timestamp: '2026-12-12T00:00:00.000Z',
			snapshot: snapshotFromDoc(doc)
		}
	]
	doc.historyIndex = 0

	// Commit a delta history entry changing srcDataUrl
	doc.layers = [{ ...hero, srcDataUrl: deltaPaintUrl }]
	const committed = commitDeltaHistory(
		doc.history,
		doc.historyIndex,
		snapshotFromDoc(doc),
		{
			id: 'op-1',
			label: 'Paint Stroke',
			kind: 'layer',
			timestamp: '2026-12-12T00:00:05.000Z'
		},
		80
	)
	doc.history = committed.history
	doc.historyIndex = committed.historyIndex

	const slice: PersistedWorkspaceSlice = {
		documents: [doc],
		activeDocId: doc.id,
		workspaceMode: 'compose',
		activeTool: 'select',
		inspectorTab: 'layer',
		viewChannel: 'composite',
		inspectSoloSelected: true,
		depthColormap: 'relief',
		normalDiagOverlay: false,
		inspectOverlayOpacity: 1,
		leftPanelOpen: true,
		rightPanelOpen: true,
		selectedLightId: null,
		usageLedger: [],
		sessionSpendUsd: 0
	}

	// Mock binary blob store in memory
	const memBlobs = new Map<string, string>()
	let putCount = 0
	const mockPut = async (url: string): Promise<string> => {
		const ref = `${BLOB_ASSET_PREFIX}h${putCount++}`
		memBlobs.set(ref, url)
		return ref
	}
	const mockGet = async (ref: string): Promise<string | undefined> => memBlobs.get(ref)

	const packedV3 = await packWorkspaceToBlobs(slice, {
		maxHistory: 24,
		savedAt: 123456,
		putAsset: mockPut
	})

	assert.equal(packedV3.version, WORKSPACE_SNAPSHOT_V3)
	// Exact 3 unique assets: heroUrl (in history[0] & backward delta), tileUrl (shared by patternSpec + shapeSpec!), deltaPaintUrl (in live layer + forward delta)
	assert.equal(
		packedV3.blobRefs.length,
		3,
		`Expected 3 unique blobs, got ${packedV3.blobRefs.length}`
	)
	assert.ok(packedV3.state.documents[0]!.layers[0]!.srcDataUrl!.startsWith(BLOB_ASSET_PREFIX))
	assert.ok(
		packedV3.state.documents[0]!.layers[0]!.patternSpec!.tileDataUrl!.startsWith(BLOB_ASSET_PREFIX)
	)
	assert.ok(
		packedV3.state.documents[0]!.layers[0]!.shapeSpec!.patternFill!.tileDataUrl.startsWith(
			BLOB_ASSET_PREFIX
		)
	)
	// Delta forward/backward patches must also use blob refs!
	assert.ok(
		packedV3.state.documents[0]!.history[1]!.forward?.patchedLayers?.[
			'l-hero'
		]?.srcDataUrl?.startsWith(BLOB_ASSET_PREFIX)
	)

	const restoredV3 = await unpackWorkspaceFromBlobs(packedV3, { getAsset: mockGet })
	assert.ok(restoredV3)
	assert.equal(restoredV3.migratedFromV2, undefined)
	const rDoc = restoredV3.state.documents[0]!
	assert.equal(rDoc.layers[0]!.srcDataUrl, deltaPaintUrl)
	assert.equal(rDoc.layers[0]!.patternSpec?.tileDataUrl, tileUrl)
	assert.equal(rDoc.layers[0]!.shapeSpec?.patternFill?.tileDataUrl, tileUrl)
	// Undo across restored v3 delta restores original heroUrl!
	const undone = getHistoryStateAt(rDoc, 0)
	assert.equal(undone.layers[0]!.srcDataUrl, heroUrl)

	// Legacy v2 auto-migration through unpackWorkspaceFromBlobs
	const legacyV2 = packWorkspaceSnapshot(slice, { maxHistory: 8, savedAt: 999 })
	const migrated = await unpackWorkspaceFromBlobs(legacyV2)
	assert.ok(migrated)
	assert.equal(migrated.migratedFromV2, true)
	assert.equal(migrated.state.documents[0]!.layers[0]!.srcDataUrl, deltaPaintUrl)
	assert.equal(migrated.state.documents[0]!.layers[0]!.patternSpec?.tileDataUrl, tileUrl)
})
