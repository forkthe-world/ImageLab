import { activateDockPanel } from '../../lib/dockLayout'
import {
	createDocumentSnapshot,
	ensureInitialSnapshot,
	getHistoryStateAt,
	snapshotFromDoc
} from '../../lib/historyDelta'
import { detId, makeId } from '../../lib/id'
import { resolveHistoryOpFeature } from '../../lib/layerModules'
import {
	clearFeatureStaleFlag,
	deleteProceduralFeature as deleteTimelineFeaturePure,
	ensureDocumentTimeline,
	evaluateProceduralTimeline,
	groupProceduralFeatures as groupTimelineFeaturesPure,
	renameProceduralFeature as renameTimelineFeaturePure,
	reorderProceduralFeature as reorderTimelineFeaturePure,
	toggleFeatureSuppressed as toggleTimelineFeatureSuppressedPure,
	toggleProceduralGroupCollapsed as toggleTimelineGroupCollapsedPure,
	ungroupProceduralGroup as ungroupTimelineGroupPure
} from '../../lib/proceduralTimeline'
import { syncLayoutWithDocuments } from '../../lib/viewportLayout'
import type { DocumentContentSnapshot, StudioDocument } from '../../lib/types'
import {
	getActiveDocument,
	pushDocHistory,
	syncDockDerived,
	updateActiveDoc
} from '../studioHelpers'
import type { StudioSliceCreator, StudioState } from '../studioTypes'

export type HistorySlice = Pick<
	StudioState,
	| 'undo'
	| 'redo'
	| 'jumpToHistory'
	| 'openHistoryFeature'
	| 'captureSnapshot'
	| 'renameSnapshot'
	| 'deleteSnapshot'
	| 'restoreSnapshot'
	| 'setCompareSnapshot'
	| 'branchHistoryStateToNewDoc'
	| 'clearUndoHistory'
	| 'setTimelineScopeFilter'
	| 'setTimelineSelectedFeatureIds'
	| 'setTimelinePlaying'
	| 'setHoveredTimelineFeatureId'
	| 'setTimelineRollbackIndex'
	| 'beginEditTimelineFeature'
	| 'endEditTimelineFeature'
	| 'toggleTimelineFeatureSuppressed'
	| 'reorderTimelineFeature'
	| 'deleteTimelineFeature'
	| 'renameTimelineFeature'
	| 'groupTimelineFeatures'
	| 'ungroupTimelineGroup'
	| 'toggleTimelineGroupCollapsed'
	| 'rerunStaleAiFeature'
>

export const createHistorySlice: StudioSliceCreator<HistorySlice> = (set, get) => ({
	undo: () =>
		set((s) => {
			const doc = getActiveDocument(s)
			if (doc.historyIndex <= 0) return s
			const nextIdx = doc.historyIndex - 1
			const snap = getHistoryStateAt(doc, nextIdx)
			const prevIds = new Set(doc.layers.map((l) => l.id))
			const restored = snap.layers.filter((l) => !prevIds.has(l.id))
			const nextSelectedId =
				restored.length > 0 ? restored[restored.length - 1]!.id : snap.selectedLayerId
			const nextTimeline = snap.timeline
				? { ...snap.timeline, editingFeatureId: null, ephemeralRollback: false }
				: doc.timeline
			return {
				...updateActiveDoc(s, (d) => ({
					...d,
					...snap,
					timeline: nextTimeline,
					selectedLayerId: nextSelectedId,
					historyIndex: nextIdx,
					modifiedAt: Date.now()
				})),
				selectedLayerIds: nextSelectedId ? [nextSelectedId] : [],
				selectedVectorTargets: []
			}
		}),

	redo: () =>
		set((s) => {
			const doc = getActiveDocument(s)
			if (doc.historyIndex >= doc.history.length - 1) return s
			const nextIdx = doc.historyIndex + 1
			const snap = getHistoryStateAt(doc, nextIdx)
			const nextTimeline = snap.timeline
				? { ...snap.timeline, editingFeatureId: null, ephemeralRollback: false }
				: doc.timeline
			return {
				...updateActiveDoc(s, (d) => ({
					...d,
					...snap,
					timeline: nextTimeline,
					historyIndex: nextIdx,
					modifiedAt: Date.now()
				})),
				selectedLayerIds: snap.selectedLayerId ? [snap.selectedLayerId] : [],
				selectedVectorTargets: []
			}
		}),

	jumpToHistory: (index) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				if (index < 0 || index >= doc.history.length) return doc
				const snap = getHistoryStateAt(doc, index)
				const nextTimeline = snap.timeline
					? { ...snap.timeline, editingFeatureId: null, ephemeralRollback: false }
					: doc.timeline
				return {
					...doc,
					...snap,
					timeline: nextTimeline,
					historyIndex: index,
					modifiedAt: Date.now()
				}
			})
		),

	openHistoryFeature: (index) =>
		set((s) => {
			const curDoc = getActiveDocument(s)
			if (index < 0 || index >= curDoc.history.length) return {}
			const op = curDoc.history[index]
			const target = resolveHistoryOpFeature(op)
			const snap = getHistoryStateAt(curDoc, index)
			const nextDock = activateDockPanel(s.dockLayout, target.inspectorTab, { unhideColumn: true })
			return {
				...updateActiveDoc(s, (doc) => ({
					...doc,
					...snap,
					historyIndex: index,
					modifiedAt: Date.now()
				})),
				selectedLayerIds: snap.selectedLayerId ? [snap.selectedLayerId] : [],
				...syncDockDerived(nextDock),
				inspectorTab: target.inspectorTab,
				focusedLayerModule: target.moduleId ?? null,
				activeOpCard: target.opCard ?? null,
				...(target.aiAction ? { aiAction: target.aiAction } : {})
			}
		}),

	// Dual History: Dockable History Panel Actions
	captureSnapshot: (name, thumbDataUrl) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const baseSnap = snapshotFromDoc(doc)
			const initialSnaps = ensureInitialSnapshot(
				doc.snapshots,
				doc.history.length > 0 ? getHistoryStateAt(doc, 0) : baseSnap
			)
			const nextNum = initialSnaps.filter((sn) => !sn.isInitial).length + 1
			const label = name?.trim() || `Snapshot ${nextNum}`
			const created = createDocumentSnapshot(baseSnap, label, thumbDataUrl, false)
			return {
				...updateActiveDoc(s, (d) => ({
					...d,
					snapshots: [...initialSnaps, created]
				})),
				toast: { id: Date.now(), message: `Saved "${label}"`, tone: 'success' }
			}
		}),

	renameSnapshot: (snapshotId, name) =>
		set((s) => {
			const trimmed = name.trim()
			if (!trimmed) return {}
			return updateActiveDoc(s, (d) => ({
				...d,
				snapshots: (d.snapshots ?? []).map((sn) =>
					sn.id === snapshotId ? { ...sn, name: trimmed } : sn
				)
			}))
		}),

	deleteSnapshot: (snapshotId) =>
		set((s) => ({
			...(s.compareSnapshotId === snapshotId
				? { compareSnapshotId: null, wipeEnabled: false }
				: {}),
			...updateActiveDoc(s, (d) => ({
				...d,
				snapshots: (d.snapshots ?? []).filter((sn) => sn.id !== snapshotId || sn.isInitial)
			}))
		})),

	restoreSnapshot: (snapshotId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const snaps = ensureInitialSnapshot(
				doc.snapshots,
				doc.history.length > 0 ? getHistoryStateAt(doc, 0) : snapshotFromDoc(doc)
			)
			const target = snaps.find((sn) => sn.id === snapshotId)
			if (!target) return {}
			const snap = target.snapshot
			return {
				...updateActiveDoc(s, (d) => {
					const restoredDoc: StudioDocument = {
						...d,
						...snap,
						snapshots: snaps,
						timeline:
							snap.timeline ?? ensureDocumentTimeline({ ...d, ...snap, timeline: undefined })
					}
					return pushDocHistory(restoredDoc, `Restore: ${target.name}`, 'layer', undefined, {
						skipTimelineCapture: true
					})
				}),
				selectedLayerIds: snap.selectedLayerId ? [snap.selectedLayerId] : [],
				toast: { id: Date.now(), message: `Restored "${target.name}"`, tone: 'info' }
			}
		}),

	setCompareSnapshot: (snapshotId) =>
		set((s) => {
			if (!snapshotId || s.compareSnapshotId === snapshotId) {
				return {
					compareSnapshotId: null,
					wipeEnabled: s.wipeMode === 'history' ? false : s.wipeEnabled
				}
			}
			return {
				compareSnapshotId: snapshotId,
				wipeMode: 'history',
				wipeEnabled: true
			}
		}),

	branchHistoryStateToNewDoc: (target) =>
		set((s) => {
			const doc = getActiveDocument(s)
			let snap: DocumentContentSnapshot | null = null
			let suffix = 'Branch'
			if (target.kind === 'history') {
				if (target.index < 0 || target.index >= doc.history.length) return {}
				snap = getHistoryStateAt(doc, target.index)
				suffix = doc.history[target.index]?.label ?? `Step ${target.index + 1}`
			} else {
				const snaps = ensureInitialSnapshot(
					doc.snapshots,
					doc.history.length > 0 ? getHistoryStateAt(doc, 0) : snapshotFromDoc(doc)
				)
				const found = snaps.find((sn) => sn.id === target.snapshotId)
				if (!found) return {}
				snap = found.snapshot
				suffix = found.name
			}
			if (!snap) return {}

			const branchId = detId('doc', `${doc.name}-branch-${Date.now()}`)
			const branchName = `${doc.name} · ${suffix}`.slice(0, 48)
			const cleanSnap = structuredClone(snap)
			const branchTimeline =
				cleanSnap.timeline ?? ensureDocumentTimeline({ ...doc, ...cleanSnap, timeline: undefined })
			const branchDoc: StudioDocument = {
				...structuredClone(doc),
				...cleanSnap,
				id: branchId,
				name: branchName,
				sourceFileName: undefined,
				lastSavedAt: undefined,
				timeline: { ...branchTimeline, editingFeatureId: null, ephemeralRollback: false },
				snapshots: [createDocumentSnapshot(cleanSnap, 'Initial State', undefined, true)],
				history: [
					{
						id: makeId('op'),
						label: `Branched (${suffix})`,
						kind: 'create',
						timestamp: new Date().toISOString(),
						snapshot: { ...cleanSnap, timeline: branchTimeline }
					}
				],
				historyIndex: 0,
				modifiedAt: Date.now()
			}

			const idx = s.documents.findIndex((d) => d.id === doc.id)
			const nextDocs =
				idx >= 0
					? [...s.documents.slice(0, idx + 1), branchDoc, ...s.documents.slice(idx + 1)]
					: [...s.documents, branchDoc]
			return {
				documents: nextDocs,
				activeDocId: branchId,
				viewportLayout: syncLayoutWithDocuments(
					s.viewportLayout,
					nextDocs.map((d) => d.id),
					branchId
				),
				selectedLayerIds: branchDoc.selectedLayerId ? [branchDoc.selectedLayerId] : [],
				selectedLightId: branchDoc.relight.lights[0]?.id ?? null,
				compareSnapshotId: null,
				timelinePlaying: false,
				fitRequestSeq: s.fitRequestSeq + 1,
				toast: { id: Date.now(), message: `Branched into "${branchName}"`, tone: 'success' }
			}
		}),

	clearUndoHistory: () =>
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				const curSnap = snapshotFromDoc(doc)
				const snaps = ensureInitialSnapshot(doc.snapshots, curSnap)
				return {
					...doc,
					snapshots: snaps,
					history: [
						{
							id: makeId('op'),
							label: 'History Checkpoint',
							kind: 'create',
							timestamp: new Date().toISOString(),
							snapshot: curSnap
						}
					],
					historyIndex: 0
				}
			}),
			toast: { id: Date.now(), message: 'Cleared undo history (timeline preserved)', tone: 'info' }
		})),

	// Dual History: Fusion 360 Procedural Feature Timeline Actions
	setTimelineScopeFilter: (timelineScopeFilter) => set({ timelineScopeFilter }),
	setTimelineSelectedFeatureIds: (timelineSelectedFeatureIds) =>
		set({ timelineSelectedFeatureIds }),
	setTimelinePlaying: (timelinePlaying) => set({ timelinePlaying }),
	setHoveredTimelineFeatureId: (hoveredTimelineFeatureId) => set({ hoveredTimelineFeatureId }),

	setTimelineRollbackIndex: (index) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const tl = ensureDocumentTimeline(doc)
				const clamped = Math.max(0, Math.min(tl.features.length, Math.round(index)))
				if (clamped === tl.rollbackIndex && doc.timeline) return doc
				const nextTl = {
					...tl,
					rollbackIndex: clamped,
					editingFeatureId: null,
					ephemeralRollback: true
				}
				const evaluated = evaluateProceduralTimeline(nextTl)
				// Sync History Panel active step index cleanly with the timeline rollback slot.
				// Initial seed layers (which all belong to History step 0) map back to 0 instead
				// of falsely advancing into downstream history steps.
				let syncedHistoryIndex = doc.historyIndex
				if (doc.history.length > 0) {
					if (clamped === 0) {
						syncedHistoryIndex = 0
					} else if (clamped >= tl.features.length) {
						syncedHistoryIndex = doc.history.length - 1
					} else {
						let matched = -1
						for (let fi = clamped - 1; fi >= 0; fi--) {
							const feat = tl.features[fi]
							if (!feat) continue
							for (let hi = doc.history.length - 1; hi >= 1; hi--) {
								if (doc.history[hi]!.label === feat.label) {
									matched = hi
									break
								}
							}
							if (matched >= 0) break
						}
						syncedHistoryIndex = matched >= 0 ? matched : 0
					}
				}
				return {
					...doc,
					...evaluated,
					historyIndex: syncedHistoryIndex,
					timeline: nextTl
				}
			})
		),

	beginEditTimelineFeature: (featureId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const tl = ensureDocumentTimeline(doc)
			const idx = tl.features.findIndex((f) => f.id === featureId)
			if (idx < 0) return {}
			const feat = tl.features[idx]!
			const target = resolveHistoryOpFeature({ kind: feat.iconKind, label: feat.label })
			const nextDock = activateDockPanel(s.dockLayout, target.inspectorTab, {
				unhideColumn: true
			})
			const nextTl = { ...tl, editingFeatureId: featureId }
			const nextSelId =
				feat.targetLayerId && doc.layers.some((l) => l.id === feat.targetLayerId)
					? feat.targetLayerId
					: doc.selectedLayerId
			return {
				...updateActiveDoc(s, (d) => ({
					...d,
					selectedLayerId: nextSelId,
					timeline: nextTl
				})),
				selectedLayerIds: nextSelId ? [nextSelId] : s.selectedLayerIds,
				...syncDockDerived(nextDock),
				inspectorTab: target.inspectorTab,
				focusedLayerModule: target.moduleId ?? null,
				activeOpCard: target.opCard ?? null,
				...(target.aiAction ? { aiAction: target.aiAction } : {}),
				timelineSelectedFeatureIds: [featureId]
			}
		}),

	endEditTimelineFeature: () =>
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				if (!doc.timeline?.editingFeatureId) return doc
				return {
					...doc,
					timeline: { ...doc.timeline, editingFeatureId: null }
				}
			}),
			activeOpCard: null
		})),

	toggleTimelineFeatureSuppressed: (featureId) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const tl = ensureDocumentTimeline(doc)
				const feat = tl.features.find((f) => f.id === featureId)
				if (!feat) return doc
				const nextTl = toggleTimelineFeatureSuppressedPure(tl, featureId)
				const evaluated = evaluateProceduralTimeline(nextTl)
				return pushDocHistory(
					{ ...doc, ...evaluated, timeline: nextTl },
					`${feat.suppressed ? 'Unsuppress' : 'Suppress'}: ${feat.label}`,
					'layer',
					undefined,
					{ skipTimelineCapture: true }
				)
			})
		),

	reorderTimelineFeature: (fromIdx, toIdx) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const tl = ensureDocumentTimeline(doc)
			const res = reorderTimelineFeaturePure(tl, fromIdx, toIdx)
			if (!res.ok) {
				return {
					toast: {
						id: Date.now(),
						message: res.reason ?? 'Cannot reorder across layer dependency',
						tone: 'error'
					}
				}
			}
			const moved = res.timeline.features[toIdx]
			const evaluated = evaluateProceduralTimeline(res.timeline)
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, ...evaluated, timeline: res.timeline },
						`Reorder Feature: ${moved?.label ?? 'Feature'}`,
						'layer',
						undefined,
						{ skipTimelineCapture: true }
					)
				)
			}
		}),

	deleteTimelineFeature: (featureId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const tl = ensureDocumentTimeline(doc)
			const target = tl.features.find((f) => f.id === featureId)
			if (!target) return {}
			const { timeline: nextTl, removedCount } = deleteTimelineFeaturePure(tl, featureId)
			const evaluated = evaluateProceduralTimeline(nextTl)
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, ...evaluated, timeline: nextTl },
						`Delete Feature: ${target.label}`,
						'layer',
						undefined,
						{ skipTimelineCapture: true }
					)
				),
				selectedLayerIds: evaluated.selectedLayerId ? [evaluated.selectedLayerId] : [],
				timelineSelectedFeatureIds: [],
				toast: {
					id: Date.now(),
					message:
						removedCount > 1
							? `Deleted "${target.label}" and ${removedCount - 1} dependent feature${removedCount - 1 === 1 ? '' : 's'}`
							: `Deleted feature "${target.label}"`,
					tone: 'info'
				}
			}
		}),

	renameTimelineFeature: (featureId, label) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const tl = ensureDocumentTimeline(doc)
				const nextTl = renameTimelineFeaturePure(tl, featureId, label)
				return { ...doc, timeline: nextTl }
			})
		),

	groupTimelineFeatures: (featureIds, name) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const tl = ensureDocumentTimeline(doc)
				const nextTl = groupTimelineFeaturesPure(tl, featureIds, name)
				return pushDocHistory(
					{ ...doc, timeline: nextTl },
					`Group ${featureIds.length} Features`,
					'layer',
					undefined,
					{ skipTimelineCapture: true }
				)
			})
		),

	ungroupTimelineGroup: (groupId) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const tl = ensureDocumentTimeline(doc)
				const nextTl = ungroupTimelineGroupPure(tl, groupId)
				return pushDocHistory(
					{ ...doc, timeline: nextTl },
					'Ungroup Features',
					'layer',
					undefined,
					{ skipTimelineCapture: true }
				)
			})
		),

	toggleTimelineGroupCollapsed: (groupId) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const tl = ensureDocumentTimeline(doc)
				return { ...doc, timeline: toggleTimelineGroupCollapsedPure(tl, groupId) }
			})
		),

	rerunStaleAiFeature: async (featureId) => {
		const st = get()
		const doc = getActiveDocument(st)
		const tl = ensureDocumentTimeline(doc)
		const feat = tl.features.find((f) => f.id === featureId)
		if (!feat || feat.kind !== 'ai-checkpoint' || !feat.aiMeta) return

		// Explicitly re-run via executeAiAction only when user triggers it
		const meta = feat.aiMeta
		const action = meta.action
		if (
			action === 'albedo' ||
			action === 'roughness' ||
			action === 'metallic' ||
			action === 'ao' ||
			action === 'emissive'
		) {
			const targetId = feat.dependsOnLayerIds?.[0] ?? feat.targetLayerId ?? doc.selectedLayerId
			if (targetId) {
				await st.generatePbrMap(targetId, action, meta.resolution ?? st.settings.defaultResolution)
			}
		} else {
			await st.executeAiAction({
				action: action === 'relight-polish' ? 'edit' : action,
				prompt: meta.prompt,
				resolution: meta.resolution ?? st.settings.defaultResolution,
				aspectRatio: doc.aspectRatio,
				transparent: true,
				effort: st.settings.defaultEffort,
				webSearch: false,
				continueConversation: false,
				bytePreserveMask: true
			})
		}

		// Clear stale indicator on the original checkpoint if still present
		set((cur) =>
			updateActiveDoc(cur, (d) => {
				if (!d.timeline) return d
				return { ...d, timeline: clearFeatureStaleFlag(d.timeline, featureId) }
			})
		)
	}
})
