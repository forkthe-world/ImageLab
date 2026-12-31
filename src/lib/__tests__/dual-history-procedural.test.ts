// Unit Tests: Dual History System & Fusion 360 Procedural Feature Timeline
// ------------------------------------------------------------------------
// Description: Verifies Hybrid Replay evaluation, In-Place Feature Editing without
// downstream truncation, Suppress/Unsuppress, Stale AI checkpoint flagging, Rollback
// Marker + Insert Here, dependency-guarded Drag-to-Reorder, collapsible Feature Groups,
// ephemeral rollback + Ctrl+Z safety, and .imagelab v1.7 SHA-256 deduplication.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { unzipSync } from 'fflate'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { createBlankDocument, DEFAULT_ADJUSTMENTS } from '../demoProjects'
import {
	commitDeltaHistory,
	createDocumentSnapshot,
	ensureInitialSnapshot,
	getHistoryStateAt,
	snapshotFromDoc
} from '../historyDelta'
import {
	canReorderFeature,
	clearFeatureStaleFlag,
	createInitialTimelineFromSnapshot,
	deleteProceduralFeature,
	deriveProceduralFeatureFromTransition,
	evaluateProceduralTimeline,
	groupProceduralFeatures,
	patchFeatureInPlaceFromTransition,
	recordFeatureAtRollback,
	reorderProceduralFeature,
	toggleFeatureSuppressed,
	toggleProceduralGroupCollapsed,
	ungroupProceduralGroup
} from '../proceduralTimeline'
import type { DocumentContentSnapshot, Layer } from '../types'
import { packWorkspaceToBlobs, unpackWorkspaceFromBlobs } from '../workspacePersistence'

const TINY_PNG =
	'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function makeRasterLayer(id: string, name: string, overrides: Partial<Layer> = {}): Layer {
	return {
		id,
		name,
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 100,
		y: 100,
		width: 200,
		height: 200,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		srcDataUrl: TINY_PNG,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {},
		...overrides
	}
}

describe('proceduralTimeline — Fusion 360 Hybrid Replay Engine', () => {
	it('records transitions, replays relative transforms + stacked Tone/Darkroom/FX, and supports Suppress/Unsuppress', () => {
		const doc = createBlankDocument('Recipe Test', '1:1', '1K', '#f9f6f1')
		const s0 = snapshotFromDoc(doc)
		let tl = createInitialTimelineFromSnapshot(s0)
		assert.equal(tl.features.length, 0)
		assert.equal(tl.rollbackIndex, 0)

		// Feature 1: Create Shape/Raster Layer
		const layerA = makeRasterLayer('l-a', 'Hero Card')
		const s1: DocumentContentSnapshot = { ...s0, layers: [layerA], selectedLayerId: 'l-a' }
		const f1 = deriveProceduralFeatureFromTransition(s0, s1, {
			label: 'Add Hero Card',
			kind: 'layer',
			selectedLayerId: 'l-a'
		})
		assert.ok(f1 && f1.kind === 'layer-create')
		tl = recordFeatureAtRollback(tl, f1!)

		// Feature 2: Move Layer (+40, -20)
		const s2: DocumentContentSnapshot = {
			...s1,
			layers: [{ ...layerA, x: 140, y: 80 }]
		}
		const f2 = deriveProceduralFeatureFromTransition(s1, s2, {
			label: 'Move Layer',
			kind: 'layer',
			selectedLayerId: 'l-a'
		})
		assert.ok(f2 && f2.kind === 'transform' && f2.payload.transformDelta?.dx === 40)
		tl = recordFeatureAtRollback(tl, f2!)

		// Feature 3: Tone Grade (exposure +0.35)
		const s3: DocumentContentSnapshot = {
			...s2,
			layers: [{ ...s2.layers[0]!, adjustments: { ...DEFAULT_ADJUSTMENTS, exposure: 0.35 } }]
		}
		const f3 = deriveProceduralFeatureFromTransition(s2, s3, {
			label: 'Color Adjust',
			kind: 'layer',
			selectedLayerId: 'l-a'
		})
		assert.ok(f3 && f3.kind === 'tone-grade')
		tl = recordFeatureAtRollback(tl, f3!)

		// Feature 4: Darkroom HDR (clarity +0.42) — stacks cleanly on top of Tone Grade!
		const s4: DocumentContentSnapshot = {
			...s3,
			layers: [
				{
					...s3.layers[0]!,
					adjustments: { ...DEFAULT_ADJUSTMENTS, exposure: 0.35, clarity: 0.42 }
				}
			]
		}
		const f4 = deriveProceduralFeatureFromTransition(s3, s4, {
			label: 'Darkroom HDR',
			kind: 'layer',
			selectedLayerId: 'l-a'
		})
		assert.ok(f4 && f4.kind === 'darkroom-grade')
		tl = recordFeatureAtRollback(tl, f4!)

		// Feature 5: Layer FX (Drop Shadow)
		const s5: DocumentContentSnapshot = {
			...s4,
			layers: [
				{
					...s4.layers[0]!,
					effects: {
						dropShadow: {
							enabled: true,
							color: '#130f0c',
							opacity: 0.45,
							offsetX: 6,
							offsetY: 12,
							blur: 18,
							spread: 0
						}
					}
				}
			]
		}
		const f5 = deriveProceduralFeatureFromTransition(s4, s5, {
			label: 'Drop Shadow',
			kind: 'layer',
			selectedLayerId: 'l-a'
		})
		assert.ok(f5 && f5.kind === 'layer-fx')
		tl = recordFeatureAtRollback(tl, f5!)

		// Full replay reproduces exact final state
		const fullEval = evaluateProceduralTimeline(tl)
		assert.equal(fullEval.layers.length, 1)
		assert.equal(fullEval.layers[0]!.x, 140)
		assert.equal(fullEval.layers[0]!.adjustments.exposure, 0.35)
		assert.equal(fullEval.layers[0]!.adjustments.clarity, 0.42)
		assert.equal(fullEval.layers[0]!.effects?.dropShadow?.blur, 18)

		// Suppress Feature 3 (Tone Grade): exposure reverts to 0 while Move, Darkroom Clarity & Drop Shadow stay active!
		const suppressedTl = toggleFeatureSuppressed(tl, tl.features[2]!.id)
		const evalSup = evaluateProceduralTimeline(suppressedTl)
		assert.equal(evalSup.layers[0]!.x, 140)
		assert.equal(evalSup.layers[0]!.adjustments.exposure, 0)
		assert.equal(evalSup.layers[0]!.adjustments.clarity, 0.42)
		assert.equal(evalSup.layers[0]!.effects?.dropShadow?.blur, 18)

		// Unsuppress restores exposure cleanly
		const unsuppressedTl = toggleFeatureSuppressed(suppressedTl, tl.features[2]!.id)
		assert.equal(evaluateProceduralTimeline(unsuppressedTl).layers[0]!.adjustments.exposure, 0.35)
	})

	it('supports In-Place Feature Editing without truncating downstream features and flags stale AI checkpoints', () => {
		const doc = createBlankDocument('Hybrid Replay', '1:1', '1K', '#f9f6f1')
		const s0 = snapshotFromDoc(doc)
		let tl = createInitialTimelineFromSnapshot(s0)

		const baseLayer = makeRasterLayer('l-1', 'Portrait')
		const s1: DocumentContentSnapshot = { ...s0, layers: [baseLayer], selectedLayerId: 'l-1' }
		tl = recordFeatureAtRollback(
			tl,
			deriveProceduralFeatureFromTransition(s0, s1, {
				label: 'Import Portrait',
				kind: 'import',
				selectedLayerId: 'l-1'
			})!
		)

		// Feature 2: Tone exposure +0.2
		const s2: DocumentContentSnapshot = {
			...s1,
			layers: [{ ...baseLayer, adjustments: { ...DEFAULT_ADJUSTMENTS, exposure: 0.2 } }]
		}
		tl = recordFeatureAtRollback(
			tl,
			deriveProceduralFeatureFromTransition(s1, s2, {
				label: 'Color Adjust',
				kind: 'layer',
				selectedLayerId: 'l-1'
			})!
		)

		// Feature 3: Paid AI Checkpoint (NB3 Cutout) depending on l-1
		const aiCutout = makeRasterLayer('l-ai', 'Portrait · Cutout', {
			aiMeta: {
				prompt: 'cutout portrait',
				model: 'google/gemini-nano-banana-3',
				resolution: '1K',
				costUsd: 0.034,
				createdAt: new Date().toISOString()
			}
		})
		const s3: DocumentContentSnapshot = {
			...s2,
			layers: [{ ...s2.layers[0]!, visible: false }, aiCutout],
			selectedLayerId: 'l-ai'
		}
		const aiFeat = deriveProceduralFeatureFromTransition(s2, s3, {
			label: 'NB3 Cutout',
			kind: 'ai-cutout',
			selectedLayerId: 'l-ai',
			costUsd: 0.034
		})!
		assert.equal(aiFeat.kind, 'ai-checkpoint')
		assert.equal(aiFeat.stale, undefined)
		tl = recordFeatureAtRollback(tl, aiFeat)

		// Feature 4: Post-FX Bloom downstream of AI Checkpoint
		const s4: DocumentContentSnapshot = {
			...s3,
			postFx: {
				filmGrain: 0.2,
				chromaticAberration: 0,
				halftone: 0,
				halftoneScale: 6,
				risograph: 0,
				paperEmboss: 0,
				bloom: 0.35
			}
		}
		tl = recordFeatureAtRollback(
			tl,
			deriveProceduralFeatureFromTransition(s3, s4, {
				label: 'Print-FX Filter',
				kind: 'relight',
				selectedLayerId: 'l-ai'
			})!
		)

		assert.equal(tl.features.length, 4)

		// Edit Feature 2 (Color Adjust) IN-PLACE: change exposure from 0.2 -> 0.75
		const prevRendered = evaluateProceduralTimeline(tl)
		const editedRendered: DocumentContentSnapshot = {
			...prevRendered,
			layers: prevRendered.layers.map((l) =>
				l.id === 'l-1' ? { ...l, adjustments: { ...l.adjustments, exposure: 0.75 } } : l
			)
		}
		const patched = patchFeatureInPlaceFromTransition(
			tl,
			tl.features[1]!.id,
			prevRendered,
			editedRendered,
			{ label: 'Color Adjust', kind: 'layer', selectedLayerId: 'l-1' }
		)
		assert.equal(patched.appliedInPlace, true)
		// Downstream features #3 (AI Cutout) and #4 (Post-FX) MUST stay alive!
		assert.equal(patched.timeline.features.length, 4)
		assert.equal(patched.timeline.rollbackIndex, 4)
		// Downstream AI Checkpoint is automatically flagged stale while keeping its cached output at $0!
		assert.equal(patched.timeline.features[2]!.stale, true)

		const replayed = evaluateProceduralTimeline(patched.timeline)
		assert.equal(replayed.layers.find((l) => l.id === 'l-1')?.adjustments.exposure, 0.75)
		assert.equal(replayed.layers.find((l) => l.id === 'l-ai')?.srcDataUrl, TINY_PNG)
		assert.equal(replayed.postFx?.bloom, 0.35)

		// Explicit user re-run clears stale badge cleanly
		const cleared = clearFeatureStaleFlag(patched.timeline, patched.timeline.features[2]!.id)
		assert.equal(cleared.features[2]!.stale, false)
	})

	it('enforces Rollback Marker + Insert Here, dependency-guarded Drag-to-Reorder, Groups, and Delete cascade', () => {
		const doc = createBlankDocument('Graph Safety', '1:1', '1K', '#f9f6f1')
		const s0 = snapshotFromDoc(doc)
		let tl = createInitialTimelineFromSnapshot(s0)

		const l1 = makeRasterLayer('l-1', 'Base')
		const s1: DocumentContentSnapshot = { ...s0, layers: [l1], selectedLayerId: 'l-1' }
		tl = recordFeatureAtRollback(
			tl,
			deriveProceduralFeatureFromTransition(s0, s1, {
				label: 'Add Base',
				kind: 'layer',
				selectedLayerId: 'l-1'
			})!
		)

		const s2: DocumentContentSnapshot = { ...s1, layers: [{ ...l1, x: 150 }] }
		tl = recordFeatureAtRollback(
			tl,
			deriveProceduralFeatureFromTransition(s1, s2, {
				label: 'Move +50',
				kind: 'layer',
				selectedLayerId: 'l-1'
			})!
		)

		const s3: DocumentContentSnapshot = { ...s2, layers: [{ ...s2.layers[0]!, opacity: 0.6 }] }
		tl = recordFeatureAtRollback(
			tl,
			deriveProceduralFeatureFromTransition(s2, s3, {
				label: 'Layer Opacity',
				kind: 'layer',
				selectedLayerId: 'l-1'
			})!
		)

		// Dependency guard: CANNOT drag Move (+50) before Add Base (idx 0)!
		const blocked = canReorderFeature(tl.features, 1, 0)
		assert.equal(blocked.ok, false)

		// Valid reorder: swap Move (+50) [idx 1] and Layer Opacity [idx 2]
		const reordered = reorderProceduralFeature(tl, 2, 1)
		assert.equal(reordered.ok, true)
		assert.equal(reordered.timeline.features[1]!.label, 'Layer Opacity')
		assert.equal(reordered.timeline.features[2]!.label, 'Move +50')
		tl = reordered.timeline

		// Rollback Marker to index 1 (right after Add Base, before Opacity & Move) and INSERT a new feature!
		const rolled = { ...tl, rollbackIndex: 1, ephemeralRollback: true }
		const atRb1 = evaluateProceduralTimeline(rolled)
		assert.equal(atRb1.layers[0]!.x, 100)
		assert.equal(atRb1.layers[0]!.opacity, 1)

		const insertedSnap: DocumentContentSnapshot = {
			...atRb1,
			layers: [{ ...atRb1.layers[0]!, y: 125 }]
		}
		const insertedFeat = deriveProceduralFeatureFromTransition(atRb1, insertedSnap, {
			label: 'Move Down +25',
			kind: 'layer',
			selectedLayerId: 'l-1'
		})!
		const afterInsert = recordFeatureAtRollback(rolled, insertedFeat)
		// Total features grew from 3 -> 4 (downstream Opacity & Move +50 strictly preserved!)
		assert.equal(afterInsert.features.length, 4)
		assert.equal(afterInsert.rollbackIndex, 2)
		assert.equal(afterInsert.features[1]!.label, 'Move Down +25')
		// Roll back to end: all 4 features compose cleanly (x = 150, y = 125, opacity = 0.6)!
		const atEnd = evaluateProceduralTimeline({ ...afterInsert, rollbackIndex: 4 })
		assert.equal(atEnd.layers[0]!.x, 150)
		assert.equal(atEnd.layers[0]!.y, 125)
		assert.equal(atEnd.layers[0]!.opacity, 0.6)

		// Collapsible Feature Groups
		let grouped = groupProceduralFeatures(
			afterInsert,
			[afterInsert.features[1]!.id, afterInsert.features[2]!.id],
			'Look Pass'
		)
		assert.equal(grouped.groups.length, 1)
		grouped = toggleProceduralGroupCollapsed(grouped, grouped.groups[0]!.id)
		assert.equal(grouped.groups[0]!.collapsed, true)
		grouped = ungroupProceduralGroup(grouped, grouped.groups[0]!.id)
		assert.equal(grouped.groups.length, 0)

		// Deleting Add Base cascades to dependent modifiers cleanly
		const delRes = deleteProceduralFeature(afterInsert, afterInsert.features[0]!.id)
		assert.equal(delRes.removedCount, 4)
		assert.equal(delRes.timeline.features.length, 0)
	})
})

describe('Dual History Persistence — Ephemeral Rollback Safety, .imagelab v1.7 & Blob Offload', () => {
	it('keeps Ctrl+Z getHistoryStateAt accurate even while ephemeralRollback is active', () => {
		const doc = createBlankDocument('Undo Safety', '1:1', '1K', '#f9f6f1')
		const s0 = snapshotFromDoc(doc)
		const l1 = makeRasterLayer('l-1', 'Plate')
		const s1: DocumentContentSnapshot = { ...s0, layers: [l1], selectedLayerId: 'l-1' }
		let tl = createInitialTimelineFromSnapshot(s0)
		tl = recordFeatureAtRollback(
			tl,
			deriveProceduralFeatureFromTransition(s0, s1, {
				label: 'Add Plate',
				kind: 'layer',
				selectedLayerId: 'l-1'
			})!
		)
		const s1WithTl: DocumentContentSnapshot = { ...s1, timeline: tl }
		const h1 = commitDeltaHistory(
			doc.history,
			doc.historyIndex,
			s1WithTl,
			{ id: 'op-1', label: 'Add Plate', kind: 'layer', timestamp: new Date().toISOString() },
			80
		)
		// Now scrub rollback ephemerally to 0 (hiding Plate on canvas without committing undo)
		const scrubbedDoc = {
			...doc,
			...evaluateProceduralTimeline({ ...tl, rollbackIndex: 0 }),
			timeline: { ...tl, rollbackIndex: 0, ephemeralRollback: true },
			history: h1.history,
			historyIndex: h1.historyIndex
		}
		assert.equal(scrubbedDoc.layers.length, 0)
		// getHistoryStateAt(1) MUST still materialize the committed Add Plate state accurately!
		const restoredAt1 = getHistoryStateAt(scrubbedDoc, 1)
		assert.equal(restoredAt1.layers.length, 1)
		assert.equal(restoredAt1.layers[0]!.id, 'l-1')
	})

	it('persists procedural timeline + snapshots in .imagelab v1.7 with SHA-256 asset deduplication and OPFS/IDB v3 offload', async () => {
		const doc = createBlankDocument('v1.7 Dual History', '1:1', '1K', '#f9f6f1')
		const s0 = snapshotFromDoc(doc)
		const l1 = makeRasterLayer('l-hero', 'Hero')
		const s1: DocumentContentSnapshot = { ...s0, layers: [l1], selectedLayerId: 'l-hero' }
		let tl = createInitialTimelineFromSnapshot(s0)
		tl = recordFeatureAtRollback(
			tl,
			deriveProceduralFeatureFromTransition(s0, s1, {
				label: 'Add Hero',
				kind: 'layer',
				selectedLayerId: 'l-hero'
			})!
		)
		const s2: DocumentContentSnapshot = {
			...s1,
			layers: [{ ...l1, adjustments: { ...DEFAULT_ADJUSTMENTS, exposure: 0.5 } }]
		}
		tl = recordFeatureAtRollback(
			tl,
			deriveProceduralFeatureFromTransition(s1, s2, {
				label: 'Color Adjust',
				kind: 'layer',
				selectedLayerId: 'l-hero'
			})!
		)

		const snaps = [
			...ensureInitialSnapshot(undefined, s0),
			createDocumentSnapshot(s2, 'Warm Pass', TINY_PNG, false)
		]
		const fullDoc = {
			...doc,
			...s2,
			timeline: tl,
			snapshots: snaps
		}

		// Save .imagelab v1.7 ZIP
		const zipBytes = await saveProjectContainer(fullDoc)
		const entries = unzipSync(zipBytes)
		const assetEntries = Object.keys(entries).filter((k) => k.startsWith('assets/sha256-'))
		// Same TINY_PNG appears in layer, timeline feature, and snapshot thumb -> deduplicated to 1 ZIP part!
		assert.equal(assetEntries.length, 1)

		const restored = await loadProjectContainer(zipBytes)
		assert.equal(restored.schemaRevision, '1.12')
		assert.equal(restored.timeline?.features.length, 2)
		assert.equal(restored.snapshots?.length, 2)
		assert.equal(restored.snapshots?.[1]?.name, 'Warm Pass')
		assert.equal(restored.snapshots?.[1]?.thumbDataUrl, TINY_PNG)
		const replayed = evaluateProceduralTimeline(restored.timeline!)
		assert.equal(replayed.layers[0]?.srcDataUrl, TINY_PNG)
		assert.equal(replayed.layers[0]?.adjustments.exposure, 0.5)

		// Also verify workspacePersistence v3 blob offload round-trips timeline & snapshots
		const storeMap = new Map<string, string>()
		const packed = await packWorkspaceToBlobs(
			{
				documents: [fullDoc],
				activeDocId: fullDoc.id,
				workspaceMode: 'compose',
				activeTool: 'select',
				inspectorTab: 'layer',
				viewChannel: 'composite',
				inspectSoloSelected: true,
				depthColormap: 'relief',
				normalDiagOverlay: false,
				inspectOverlayOpacity: 1,
				leftPanelOpen: false,
				rightPanelOpen: true,
				selectedLightId: null,
				usageLedger: [],
				sessionSpendUsd: 0
			},
			{
				putAsset: async (dataUrl) => {
					const ref = `__blob_asset__:h${storeMap.size}`
					storeMap.set(ref, dataUrl)
					return ref
				}
			}
		)
		const unpacked = await unpackWorkspaceFromBlobs(packed, {
			getAsset: async (ref) => storeMap.get(ref)
		})
		assert.ok(unpacked)
		assert.equal(unpacked.state.documents[0]!.timeline?.features.length, 2)
		assert.equal(unpacked.state.documents[0]!.snapshots?.length, 2)
	})

	it('skips zero-diff ghost commits, enriches target/detail metadata, and folds consecutive same-layer transforms in the timeline', () => {
		const doc = createBlankDocument('Coherent History', '1:1', '1K', '#f9f6f1')
		const s0 = snapshotFromDoc(doc)
		const rect = makeRasterLayer('l-rect', 'Rounded Rect 3', {
			x: 100,
			y: 100,
			width: 400,
			height: 300
		})
		const s1: DocumentContentSnapshot = { ...s0, layers: [rect], selectedLayerId: 'l-rect' }

		const h1 = commitDeltaHistory(
			doc.history,
			doc.historyIndex,
			s1,
			{ id: 'op-1', label: 'Add Shape', kind: 'layer', timestamp: '2026-01-01T00:00:01Z' },
			80
		)
		assert.equal(h1.history.length, 2)
		assert.equal(h1.history[1]!.targetName, 'Rounded Rect 3')

		// No-op blur commit (identical snapshot) must NOT push a ghost entry
		const hNoOp = commitDeltaHistory(
			h1.history,
			h1.historyIndex,
			{ ...s1 },
			{ id: 'op-ghost', label: 'Resize Layer', kind: 'layer', timestamp: '2026-01-01T00:00:02Z' },
			80
		)
		assert.equal(hNoOp.history.length, 2)

		// Real resize records exact effective dimensions detail (512×360)
		const s2: DocumentContentSnapshot = {
			...s1,
			layers: [{ ...rect, x: 140, y: 120, scaleX: 1.28, scaleY: 1.2 }]
		}
		const h2 = commitDeltaHistory(
			hNoOp.history,
			hNoOp.historyIndex,
			s2,
			{ id: 'op-2', label: 'Resize Layer', kind: 'layer', timestamp: '2026-01-01T00:00:03Z' },
			80
		)
		assert.equal(h2.history.length, 3)
		assert.equal(h2.history[2]!.targetName, 'Rounded Rect 3')
		assert.equal(h2.history[2]!.detail, '512×360')

		// Procedural timeline folds consecutive Move + Resize + Resize on the same layer into 1 Transform feature
		let tl = createInitialTimelineFromSnapshot(s0)
		tl = recordFeatureAtRollback(
			tl,
			deriveProceduralFeatureFromTransition(s0, s1, {
				label: 'Add Shape',
				kind: 'layer',
				selectedLayerId: 'l-rect'
			})!
		)
		const sMove: DocumentContentSnapshot = { ...s1, layers: [{ ...rect, x: 140, y: 120 }] }
		tl = recordFeatureAtRollback(
			tl,
			deriveProceduralFeatureFromTransition(s1, sMove, {
				label: 'Move Layer',
				kind: 'layer',
				selectedLayerId: 'l-rect'
			})!
		)
		tl = recordFeatureAtRollback(
			tl,
			deriveProceduralFeatureFromTransition(sMove, s2, {
				label: 'Resize Layer',
				kind: 'layer',
				selectedLayerId: 'l-rect'
			})!
		)
		const s3: DocumentContentSnapshot = {
			...s2,
			layers: [{ ...s2.layers[0]!, scaleX: 1.5, scaleY: 1.5 }]
		}
		tl = recordFeatureAtRollback(
			tl,
			deriveProceduralFeatureFromTransition(s2, s3, {
				label: 'Resize Layer',
				kind: 'layer',
				selectedLayerId: 'l-rect'
			})!
		)

		// 1 Create + 1 folded Transform (mergeCount === 3) instead of 4 cluttered tiles!
		assert.equal(tl.features.length, 2)
		assert.equal(tl.features[1]!.kind, 'transform')
		assert.equal(tl.features[1]!.label, 'Transform Layer')
		assert.equal(tl.features[1]!.mergeCount, 3)
		assert.equal(tl.features[1]!.targetName, 'Rounded Rect 3')
		assert.equal(tl.features[1]!.detail, '600×450')

		const replayed = evaluateProceduralTimeline(tl)
		assert.equal(replayed.layers[0]!.x, 140)
		assert.equal(replayed.layers[0]!.y, 120)
		assert.ok(Math.abs(replayed.layers[0]!.scaleX - 1.5) < 0.002)
		assert.ok(Math.abs(replayed.layers[0]!.scaleY - 1.5) < 0.002)
	})
})
