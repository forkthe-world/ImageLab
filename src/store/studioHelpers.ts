import { isDockPanelOpen, saveDockLayoutToStorage, type DockLayoutState } from '../lib/dockLayout'
import { applyDocumentLang, detectBrowserLocale, normalizeLocale } from '../lib/i18n/locales'
import {
	commitDeltaHistory,
	computeHistoryDelta,
	ensureInitialSnapshot,
	isMeaningfulHistoryDelta,
	materializeHistoryState,
	snapshotFromDoc,
	summarizeHistoryTransition
} from '../lib/historyDelta'
import { makeId } from '../lib/id'
import { normalizeSelectedIds } from '../lib/layerSelection'
import {
	createInitialTimelineFromSnapshot,
	deriveProceduralFeatureFromTransition,
	evaluateProceduralTimeline,
	isPureVisibilityOrToggleTransition,
	patchFeatureInPlaceFromTransition,
	recordFeatureAtRollback,
	syncVisibilityToggleIntoTimeline
} from '../lib/proceduralTimeline'
import type {
	ApiSettings,
	DocumentContentSnapshot,
	HistoryOpKind,
	ProceduralFeatureKind,
	StudioDocument
} from '../lib/types'
import type { StudioState } from './studioTypes'

const SETTINGS_STORAGE_KEY = 'imagelab_settings_v1'
const SETTINGS_SESSION_KEY = 'imagelab_session_keys_v1'
const COLOR_SCHEME_KEY = 'imagelab-color-scheme'
export const MAX_HISTORY = 80

export const DEFAULT_SETTINGS: ApiSettings = {
	provider: 'openrouter',
	model: 'google/gemini-nano-banana-3',
	openRouterKey: '',
	geminiKey: '',
	keyStorageMode: 'local',
	defaultResolution: '1K',
	defaultEffort: 'minimal',
	webSearchEnabled: false,
	spendConfirmThresholdUsd: 0.25,
	colorScheme: 'light',
	locale: 'en',
	keymapMode: 'auto',
	checkUpdatesOnStartup: false
}

export function loadInitialSettings(): ApiSettings {
	if (typeof window === 'undefined') return DEFAULT_SETTINGS
	try {
		const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY)
		const parsed = raw ? (JSON.parse(raw) as Partial<ApiSettings>) : {}
		const resolvedLocale = normalizeLocale(parsed.locale) ?? detectBrowserLocale()
		applyDocumentLang(resolvedLocale)
		const mode = parsed.keyStorageMode === 'session' ? 'session' : 'local'
		if (mode === 'session') {
			const sesRaw = window.sessionStorage.getItem(SETTINGS_SESSION_KEY)
			const sesKeys = sesRaw
				? (JSON.parse(sesRaw) as { openRouterKey?: string; geminiKey?: string })
				: {}
			return {
				...DEFAULT_SETTINGS,
				...parsed,
				locale: resolvedLocale,
				keyStorageMode: 'session',
				openRouterKey: sesKeys.openRouterKey ?? '',
				geminiKey: sesKeys.geminiKey ?? ''
			}
		}
		return { ...DEFAULT_SETTINGS, ...parsed, locale: resolvedLocale, keyStorageMode: 'local' }
	} catch {
		const detected = detectBrowserLocale()
		applyDocumentLang(detected)
		return { ...DEFAULT_SETTINGS, locale: detected }
	}
}

export function persistSettingsToStorage(next: ApiSettings): void {
	if (typeof window === 'undefined') return
	const mode = next.keyStorageMode === 'session' ? 'session' : 'local'
	try {
		if (mode === 'session') {
			const safePrefs: ApiSettings = {
				...next,
				keyStorageMode: 'session',
				openRouterKey: '',
				geminiKey: ''
			}
			window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(safePrefs))
			window.sessionStorage.setItem(
				SETTINGS_SESSION_KEY,
				JSON.stringify({
					openRouterKey: next.openRouterKey,
					geminiKey: next.geminiKey
				})
			)
		} else {
			window.localStorage.setItem(
				SETTINGS_STORAGE_KEY,
				JSON.stringify({ ...next, keyStorageMode: 'local' })
			)
			window.sessionStorage.removeItem(SETTINGS_SESSION_KEY)
		}
	} catch {
		// Ignore storage restrictions
	}
}

export function applyColorSchemeMeta(scheme: 'system' | 'light' | 'dark'): void {
	if (typeof document === 'undefined') return
	const meta = document.querySelector('meta[name="color-scheme"]')
	const val = scheme === 'system' ? 'light dark' : scheme
	if (meta) meta.setAttribute('content', val)
	try {
		window.localStorage.setItem(COLOR_SCHEME_KEY, scheme)
	} catch {
		// Ignore storage restrictions
	}
}

export function makeSnapshot(doc: StudioDocument): DocumentContentSnapshot {
	return snapshotFromDoc(doc)
}

export function pushDocHistory(
	doc: StudioDocument,
	label: string,
	kind: HistoryOpKind,
	costUsd?: number,
	opts?: { skipTimelineCapture?: boolean }
): StudioDocument {
	const rawNextSnap = snapshotFromDoc(doc)
	const prevCommittedSnap =
		doc.history.length > 0 && doc.historyIndex >= 0
			? materializeHistoryState(doc.history, -1, doc.historyIndex, rawNextSnap)
			: rawNextSnap

	// Zero-diff guard: skip ghost commits when nothing actually changed (e.g. input blur without edit)
	const rawDelta =
		doc.history.length > 0 ? computeHistoryDelta(prevCommittedSnap, rawNextSnap) : null
	if (
		rawDelta &&
		!isMeaningfulHistoryDelta(rawDelta) &&
		!(typeof costUsd === 'number' && costUsd > 0) &&
		!opts?.skipTimelineCapture
	) {
		return doc
	}

	const summary = rawDelta
		? summarizeHistoryTransition(prevCommittedSnap, rawNextSnap, rawDelta)
		: {}
	const snapshots = ensureInitialSnapshot(doc.snapshots, prevCommittedSnap)
	let finalDoc: StudioDocument = { ...doc, snapshots }
	let historyLabel = label
	let linkedFeatureId: string | undefined
	let linkedFeatureKind: ProceduralFeatureKind | undefined

	if (!opts?.skipTimelineCapture) {
		const baseTimeline = doc.timeline ?? createInitialTimelineFromSnapshot(prevCommittedSnap)
		const prevCanvasSnap = baseTimeline.ephemeralRollback
			? evaluateProceduralTimeline(baseTimeline)
			: prevCommittedSnap
		const nowIso = new Date().toISOString()

		if (isPureVisibilityOrToggleTransition(prevCanvasSnap, rawNextSnap)) {
			const syncedTimeline = syncVisibilityToggleIntoTimeline(
				baseTimeline,
				prevCanvasSnap,
				rawNextSnap
			)
			finalDoc = { ...finalDoc, timeline: syncedTimeline }
		} else if (baseTimeline.editingFeatureId) {
			const patched = patchFeatureInPlaceFromTransition(
				baseTimeline,
				baseTimeline.editingFeatureId,
				prevCanvasSnap,
				rawNextSnap,
				{
					label,
					kind,
					selectedLayerId: rawNextSnap.selectedLayerId,
					costUsd,
					timestamp: nowIso
				}
			)
			if (patched.appliedInPlace) {
				const replayed = evaluateProceduralTimeline(patched.timeline)
				const editedFeat = patched.timeline.features.find(
					(f) => f.id === baseTimeline.editingFeatureId
				)
				historyLabel = editedFeat ? `Edit Feature: ${editedFeat.label}` : label
				linkedFeatureId = editedFeat?.id
				linkedFeatureKind = editedFeat?.kind
				finalDoc = {
					...finalDoc,
					...replayed,
					timeline: patched.timeline
				}
			} else {
				// Structural unrelated edit automatically exits In-Place Feature Edit Mode and records normally
				const exitedTimeline = { ...baseTimeline, editingFeatureId: null }
				const feat = deriveProceduralFeatureFromTransition(prevCanvasSnap, rawNextSnap, {
					label,
					kind,
					selectedLayerId: rawNextSnap.selectedLayerId,
					costUsd,
					timestamp: nowIso
				})
				if (feat) {
					if (!feat.targetName && summary.targetName) feat.targetName = summary.targetName
					if (!feat.detail && summary.detail) feat.detail = summary.detail
				}
				const nextTimeline = feat
					? recordFeatureAtRollback(exitedTimeline, feat)
					: { ...exitedTimeline, ephemeralRollback: false }
				const activeFeat =
					nextTimeline.rollbackIndex > 0
						? nextTimeline.features[nextTimeline.rollbackIndex - 1]
						: undefined
				linkedFeatureId = activeFeat?.id
				linkedFeatureKind = activeFeat?.kind
				finalDoc = { ...finalDoc, timeline: nextTimeline }
			}
		} else {
			const feat = deriveProceduralFeatureFromTransition(prevCanvasSnap, rawNextSnap, {
				label,
				kind,
				selectedLayerId: rawNextSnap.selectedLayerId,
				costUsd,
				timestamp: nowIso
			})
			if (feat) {
				if (!feat.targetName && summary.targetName) feat.targetName = summary.targetName
				if (!feat.detail && summary.detail) feat.detail = summary.detail
			}
			const nextTimeline = feat
				? recordFeatureAtRollback(baseTimeline, feat)
				: { ...baseTimeline, ephemeralRollback: false }
			const activeFeat =
				nextTimeline.rollbackIndex > 0
					? nextTimeline.features[nextTimeline.rollbackIndex - 1]
					: undefined
			linkedFeatureId = activeFeat?.id
			linkedFeatureKind = activeFeat?.kind
			finalDoc = { ...finalDoc, timeline: nextTimeline }
		}
	} else if (finalDoc.timeline) {
		finalDoc = {
			...finalDoc,
			timeline: { ...finalDoc.timeline, ephemeralRollback: false }
		}
	}

	const { history, historyIndex } = commitDeltaHistory(
		finalDoc.history,
		finalDoc.historyIndex,
		snapshotFromDoc(finalDoc),
		{
			id: makeId('op'),
			label: historyLabel,
			kind,
			timestamp: new Date().toISOString(),
			costUsd,
			...(summary.targetName ? { targetName: summary.targetName } : {}),
			...(summary.detail ? { detail: summary.detail } : {}),
			...(linkedFeatureId ? { featureId: linkedFeatureId } : {}),
			...(linkedFeatureKind ? { featureKind: linkedFeatureKind } : {})
		},
		MAX_HISTORY
	)
	return {
		...finalDoc,
		history,
		historyIndex,
		modifiedAt: Date.now()
	}
}

export function updateDocById(
	state: StudioState,
	docId: string,
	updater: (doc: StudioDocument) => StudioDocument
): Partial<StudioState> {
	const idx = state.documents.findIndex((d) => d.id === docId)
	if (idx < 0) return {}
	const next = [...state.documents]
	next[idx] = updater(next[idx])
	return { documents: next }
}

export function updateActiveDoc(
	state: StudioState,
	updater: (doc: StudioDocument) => StudioDocument
): Partial<StudioState> {
	return updateDocById(state, state.activeDocId, updater)
}

export function getActiveDocument(state: StudioState): StudioDocument {
	return state.documents.find((d) => d.id === state.activeDocId) ?? state.documents[0]
}

export function getSelectedLayerIds(state: StudioState): string[] {
	const doc = getActiveDocument(state)
	return normalizeSelectedIds(
		doc.layers.map((l) => l.id),
		state.selectedLayerIds,
		doc.selectedLayerId
	)
}

export function syncDockDerived(layout: DockLayoutState, persist = true) {
	if (persist) saveDockLayoutToStorage(layout)
	return {
		dockLayout: layout,
		leftPanelOpen:
			!layout.zenMode &&
			!layout.docksHidden &&
			layout.left.mode !== 'hidden' &&
			layout.left.groups.length > 0,
		rightPanelOpen:
			!layout.zenMode &&
			!layout.docksHidden &&
			layout.right.mode !== 'hidden' &&
			layout.right.groups.length > 0,
		scopesOpen: isDockPanelOpen(layout, 'scopes')
	}
}
