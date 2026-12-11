import { computeHistoryCoalesceKey, pushCoalescedHistory } from '../lib/historyCoalesce'
import { makeId } from '../lib/id'
import { normalizeSelectedIds } from '../lib/layerSelection'
import type {
	ApiSettings,
	DocumentContentSnapshot,
	HistoryOpKind,
	StudioDocument
} from '../lib/types'
import type { StudioState } from './studioTypes'

const SETTINGS_STORAGE_KEY = 'imagelab_settings_v1'
const SETTINGS_SESSION_KEY = 'imagelab_session_keys_v1'
const COLOR_SCHEME_KEY = 'imagelab-color-scheme'
export const MAX_HISTORY = 30

export const DEFAULT_SETTINGS: ApiSettings = {
	provider: 'openrouter',
	model: 'google/gemini-nano-banana-3',
	openRouterKey: '',
	geminiKey: '',
	keyStorageMode: 'local',
	defaultResolution: '1K',
	defaultEffort: 'minimal',
	webSearchEnabled: false,
	colorScheme: 'light',
	locale: 'en'
}

export function loadInitialSettings(): ApiSettings {
	if (typeof window === 'undefined') return DEFAULT_SETTINGS
	try {
		const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY)
		const parsed = raw ? (JSON.parse(raw) as Partial<ApiSettings>) : {}
		const mode = parsed.keyStorageMode === 'session' ? 'session' : 'local'
		if (mode === 'session') {
			const sesRaw = window.sessionStorage.getItem(SETTINGS_SESSION_KEY)
			const sesKeys = sesRaw
				? (JSON.parse(sesRaw) as { openRouterKey?: string; geminiKey?: string })
				: {}
			return {
				...DEFAULT_SETTINGS,
				...parsed,
				keyStorageMode: 'session',
				openRouterKey: sesKeys.openRouterKey ?? '',
				geminiKey: sesKeys.geminiKey ?? ''
			}
		}
		return { ...DEFAULT_SETTINGS, ...parsed, keyStorageMode: 'local' }
	} catch {
		return DEFAULT_SETTINGS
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
	return {
		width: doc.width,
		height: doc.height,
		aspectRatio: doc.aspectRatio,
		backgroundColor: doc.backgroundColor,
		layers: structuredClone(doc.layers),
		groups: doc.groups ? structuredClone(doc.groups) : undefined,
		postFx: doc.postFx ? { ...doc.postFx } : undefined,
		selectedLayerId: doc.selectedLayerId,
		relight: structuredClone(doc.relight),
		depthFx: structuredClone(doc.depthFx)
	}
}

export function pushDocHistory(
	doc: StudioDocument,
	label: string,
	kind: HistoryOpKind,
	costUsd?: number
): StudioDocument {
	const coalesceKey = computeHistoryCoalesceKey(kind, label, doc.selectedLayerId, costUsd)
	const nextOp = {
		id: makeId('op'),
		label,
		kind,
		timestamp: new Date().toISOString(),
		costUsd,
		coalesceKey,
		mergeCount: 1,
		snapshot: makeSnapshot(doc)
	}
	const { history, historyIndex } = pushCoalescedHistory(
		doc.history,
		doc.historyIndex,
		nextOp,
		MAX_HISTORY
	)
	return {
		...doc,
		history,
		historyIndex,
		modifiedAt: Date.now()
	}
}

export function updateActiveDoc(
	state: StudioState,
	updater: (doc: StudioDocument) => StudioDocument
): Partial<StudioState> {
	const idx = state.documents.findIndex((d) => d.id === state.activeDocId)
	if (idx < 0) return {}
	const next = [...state.documents]
	next[idx] = updater(next[idx])
	return { documents: next }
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

