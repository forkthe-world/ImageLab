// Brush Library Store & IndexedDB Persistence
// -------------------------------------------
// Description: Manages ImageLab's canonical brush library (16 curated pro defaults +
// user custom brushes + imported Photoshop .abr packs), non-destructive active draft
// tweaks (dirty detection + 1-click Reset), Same-Brush Eraser mode, Global Stylus
// Calibration curve, per-preset hotkeys, and durable IndexedDB persistence.

import { create } from 'zustand'
import { makeId } from '../id'
import { registerBrushBitmapAsset } from './brushTextures'
import {
	type BrushBitmapAsset,
	type BrushPreset,
	cloneBrushPreset,
	DEFAULT_GLOBAL_CALIBRATION,
	type GlobalStylusCalibration,
	STYLUS_CALIBRATION_VERSION
} from './brushTypes'
import { DEFAULT_BRUSH_PRESETS, getDefaultBrushPreset } from './defaultBrushes'

const DB_NAME = 'imagelab_brushes_v1'
const DB_VERSION = 1
const META_STORE = 'meta'
const ASSET_STORE = 'assets'
const META_KEY = 'library_state'

interface PersistedBrushState {
	version: 1
	userPresets: BrushPreset[]
	favoriteIds: string[]
	hotkeys: Record<string, string>
	activePresetId: string
	calibration: GlobalStylusCalibration
	sameBrushEraser: boolean
	eraserPresetId: string
}

function openBrushDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		if (typeof indexedDB === 'undefined') {
			reject(new Error('IndexedDB unavailable'))
			return
		}
		const req = indexedDB.open(DB_NAME, DB_VERSION)
		req.onupgradeneeded = () => {
			const db = req.result
			if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE)
			if (!db.objectStoreNames.contains(ASSET_STORE)) db.createObjectStore(ASSET_STORE)
		}
		req.onsuccess = () => resolve(req.result)
		req.onerror = () => reject(req.error ?? new Error('Failed to open Brush DB'))
	})
}

async function saveLibraryMeta(meta: PersistedBrushState): Promise<void> {
	if (typeof indexedDB === 'undefined') return
	try {
		const db = await openBrushDb()
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(META_STORE, 'readwrite')
			tx.objectStore(META_STORE).put(meta, META_KEY)
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(tx.error ?? new Error('Failed to save brush library'))
		})
		db.close()
	} catch {
		// Best effort
	}
}

async function saveBrushAssets(assets: readonly BrushBitmapAsset[]): Promise<void> {
	if (typeof indexedDB === 'undefined' || assets.length === 0) return
	try {
		const db = await openBrushDb()
		const CHUNK = 32
		for (let i = 0; i < assets.length; i += CHUNK) {
			const slice = assets.slice(i, i + CHUNK)
			await new Promise<void>((resolve, reject) => {
				const tx = db.transaction(ASSET_STORE, 'readwrite')
				const store = tx.objectStore(ASSET_STORE)
				for (const a of slice) store.put(a, a.id)
				tx.oncomplete = () => resolve()
				tx.onerror = () => reject(tx.error ?? new Error('Failed to save brush bitmap assets'))
			})
		}
		db.close()
	} catch {
		// Best effort
	}
}

async function loadLibraryFromIdb(): Promise<{
	meta: PersistedBrushState | null
	assets: BrushBitmapAsset[]
}> {
	if (typeof indexedDB === 'undefined') return { meta: null, assets: [] }
	try {
		const db = await openBrushDb()
		const meta = await new Promise<PersistedBrushState | null>((resolve, reject) => {
			const tx = db.transaction(META_STORE, 'readonly')
			const req = tx.objectStore(META_STORE).get(META_KEY)
			req.onsuccess = () => resolve((req.result as PersistedBrushState | undefined) ?? null)
			req.onerror = () => reject(req.error ?? new Error('Failed to read brush library'))
		})
		const assets = await new Promise<BrushBitmapAsset[]>((resolve, reject) => {
			const tx = db.transaction(ASSET_STORE, 'readonly')
			const req = tx.objectStore(ASSET_STORE).getAll()
			req.onsuccess = () => resolve((req.result as BrushBitmapAsset[] | undefined) ?? [])
			req.onerror = () => reject(req.error ?? new Error('Failed to read brush assets'))
		})
		db.close()
		return { meta, assets }
	} catch {
		return { meta: null, assets: [] }
	}
}

function stableJson(preset: BrushPreset): string {
	return JSON.stringify({
		opacity: preset.opacity,
		flow: preset.flow,
		buildup: preset.buildup,
		wetEdges: preset.wetEdges,
		antiAlias: preset.antiAlias,
		spectralBlend: preset.spectralBlend,
		tip: preset.tip,
		dual: preset.dual,
		grain: preset.grain,
		colorDynamics: preset.colorDynamics,
		wet: preset.wet,
		watercolor: preset.watercolor,
		impasto: preset.impasto,
		stabilization: preset.stabilization,
		dynamics: preset.dynamics
	})
}

export interface BrushLibraryState {
	presets: BrushPreset[]
	activePresetId: string
	activeDraft: BrushPreset
	isDirty: boolean
	eraserPresetId: string
	sameBrushEraser: boolean
	quickEraseHeld: boolean
	calibration: GlobalStylusCalibration
	brushStudioOpen: boolean
	brushStudioSection: string
	/** Vector Brush Layer post-stroke tool mode: paint | pinch-width | erase-intersect */
	vectorStrokeMode: 'paint' | 'pinch-width' | 'erase-intersect'
	/** Signals BrushesPanel to auto-focus a newly imported .abr / .ilbr pack from any drop/open surface. */
	lastImportedPack: { label: string; nonce: number } | null
	hydrated: boolean

	// Actions
	hydrate: () => Promise<void>
	selectPreset: (id: string) => void
	updateDraft: (updater: (cur: BrushPreset) => BrushPreset) => void
	resetDraftToPreset: () => void
	saveDraftToPreset: () => void
	saveDraftAsNewPreset: (name: string, folder?: BrushPreset['folder']) => BrushPreset
	duplicatePreset: (id: string) => BrushPreset | null
	deletePreset: (id: string) => void
	deleteImportedPack: (packLabel: string) => void
	toggleFavorite: (id: string) => void
	setPresetHotkey: (id: string, hotkey: string | undefined) => void
	importPresetsAndAssets: (
		presets: BrushPreset[],
		assets: BrushBitmapAsset[],
		packLabel?: string
	) => number
	setLastImportedPack: (label: string) => void
	setSameBrushEraser: (enabled: boolean) => void
	setEraserPresetId: (id: string) => void
	setQuickEraseHeld: (held: boolean) => void
	setCalibration: (patch: Partial<GlobalStylusCalibration>) => void
	setBrushStudioOpen: (open: boolean, section?: string) => void
	setVectorStrokeMode: (mode: 'paint' | 'pinch-width' | 'erase-intersect') => void
	getEffectiveBrushForTool: (isEraserTool: boolean) => BrushPreset
	findPresetByHotkey: (keyCombo: string) => BrushPreset | null
}

function buildInitialPresets(): BrushPreset[] {
	return DEFAULT_BRUSH_PRESETS.map((p) => cloneBrushPreset(p))
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
function schedulePersist(state: BrushLibraryState): void {
	if (typeof window === 'undefined' || !state.hydrated) return
	if (saveTimer) clearTimeout(saveTimer)
	saveTimer = setTimeout(() => {
		const cur = useBrushLibraryStore.getState()
		const userPresets = cur.presets.filter((p) => !p.builtIn)
		const favoriteIds = cur.presets.filter((p) => p.favorite).map((p) => p.id)
		const hotkeys: Record<string, string> = {}
		for (const p of cur.presets) {
			if (p.hotkey) hotkeys[p.id] = p.hotkey
		}
		void saveLibraryMeta({
			version: 1,
			userPresets,
			favoriteIds,
			hotkeys,
			activePresetId: cur.activePresetId,
			calibration: cur.calibration,
			sameBrushEraser: cur.sameBrushEraser,
			eraserPresetId: cur.eraserPresetId
		})
	}, 260)
}

export const useBrushLibraryStore = create<BrushLibraryState>((set, get) => {
	const initial = buildInitialPresets()
	const defaultActive = cloneBrushPreset(getDefaultBrushPreset('paint-hard-round'))

	return {
		presets: initial,
		activePresetId: defaultActive.id,
		activeDraft: defaultActive,
		isDirty: false,
		eraserPresetId: 'paint-hard-round',
		sameBrushEraser: true,
		quickEraseHeld: false,
		calibration: cloneCalibration(DEFAULT_GLOBAL_CALIBRATION),
		brushStudioOpen: false,
		brushStudioSection: 'tip',
		vectorStrokeMode: 'paint',
		lastImportedPack: null,
		hydrated: false,

		hydrate: async () => {
			if (get().hydrated) return
			const { meta, assets } = await loadLibraryFromIdb()
			for (const a of assets) registerBrushBitmapAsset(a)
			// Preserve any presets imported/created while IndexedDB hydration was in flight
			const curBeforeHydrate = get()
			const inFlightUsers = curBeforeHydrate.presets.filter((p) => !p.builtIn)
			if (meta && meta.version === 1) {
				const favSet = new Set(meta.favoriteIds ?? [])
				const builtins = DEFAULT_BRUSH_PRESETS.map((p) => {
					const c = cloneBrushPreset(p)
					c.favorite = favSet.has(p.id)
					if (meta.hotkeys?.[p.id]) c.hotkey = meta.hotkeys[p.id]
					return c
				})
				const users = (meta.userPresets ?? []).map((u) => {
					const c = cloneBrushPreset(u)
					c.favorite = favSet.has(u.id) || Boolean(u.favorite)
					if (meta.hotkeys?.[u.id]) c.hotkey = meta.hotkeys[u.id]
					return c
				})
				const persistedIds = new Set(users.map((u) => u.id))
				const freshInFlight = inFlightUsers.filter((u) => !persistedIds.has(u.id))
				const merged = [...builtins, ...users, ...freshInFlight]
				const active =
					freshInFlight.length > 0
						? (merged.find((p) => p.id === curBeforeHydrate.activePresetId) ?? freshInFlight[0]!)
						: (merged.find((p) => p.id === meta.activePresetId) ?? merged[0]!)
				// Migrate untouched legacy v1 linear calibration cleanly to expressive v2 Painterly Balanced
				const rawCal = meta.calibration
				const isUntouchedLegacyLinear =
					rawCal &&
					(rawCal.calibrationVersion ?? 1) < STYLUS_CALIBRATION_VERSION &&
					Math.abs(rawCal.deadZone - 0.015) < 0.002 &&
					rawCal.curve.length === 3 &&
					Math.abs((rawCal.curve[1]?.x ?? 0) - 0.5) < 0.02 &&
					Math.abs((rawCal.curve[1]?.y ?? 0) - 0.5) < 0.02
				const resolvedCal =
					!rawCal || isUntouchedLegacyLinear
						? cloneCalibration(DEFAULT_GLOBAL_CALIBRATION)
						: cloneCalibration({
								...DEFAULT_GLOBAL_CALIBRATION,
								...rawCal,
								calibrationVersion: STYLUS_CALIBRATION_VERSION
							})
				set({
					presets: merged,
					activePresetId: active.id,
					activeDraft: cloneBrushPreset(active),
					isDirty: false,
					calibration: resolvedCal,
					sameBrushEraser: meta.sameBrushEraser !== false,
					eraserPresetId: meta.eraserPresetId || 'paint-hard-round',
					hydrated: true
				})
				if (freshInFlight.length > 0) schedulePersist(get())
			} else {
				set({ hydrated: true })
				if (inFlightUsers.length > 0) schedulePersist(get())
			}
		},

		selectPreset: (id) => {
			const found = get().presets.find((p) => p.id === id)
			if (!found) return
			set({
				activePresetId: found.id,
				activeDraft: cloneBrushPreset(found),
				isDirty: false
			})
			schedulePersist(get())
		},

		updateDraft: (updater) => {
			const cur = get()
			const nextDraft = updater(cloneBrushPreset(cur.activeDraft))
			const saved = cur.presets.find((p) => p.id === cur.activePresetId)
			const dirty = saved ? stableJson(nextDraft) !== stableJson(saved) : true
			set({ activeDraft: nextDraft, isDirty: dirty })
		},

		resetDraftToPreset: () => {
			const saved = get().presets.find((p) => p.id === get().activePresetId)
			if (!saved) return
			set({ activeDraft: cloneBrushPreset(saved), isDirty: false })
		},

		saveDraftToPreset: () => {
			const cur = get()
			const saved = cur.presets.find((p) => p.id === cur.activePresetId)
			if (!saved || saved.builtIn) {
				get().saveDraftAsNewPreset(`${cur.activeDraft.name} Custom`, 'custom')
				return
			}
			const updated = cloneBrushPreset(cur.activeDraft)
			updated.updatedAt = new Date().toISOString()
			set({
				presets: cur.presets.map((p) => (p.id === saved.id ? updated : p)),
				activeDraft: cloneBrushPreset(updated),
				isDirty: false
			})
			schedulePersist(get())
		},

		saveDraftAsNewPreset: (name, folder = 'custom') => {
			const copy = cloneBrushPreset(get().activeDraft)
			copy.id = makeId('brush')
			copy.name = name.trim() || `${copy.name} Copy`
			copy.folder = folder
			copy.builtIn = false
			copy.hotkey = undefined
			copy.sourceFormat = 'imagelab'
			copy.updatedAt = new Date().toISOString()
			set((s) => ({
				presets: [...s.presets, copy],
				activePresetId: copy.id,
				activeDraft: cloneBrushPreset(copy),
				isDirty: false
			}))
			schedulePersist(get())
			return copy
		},

		duplicatePreset: (id) => {
			const src = get().presets.find((p) => p.id === id)
			if (!src) return null
			const copy = cloneBrushPreset(src)
			copy.id = makeId('brush')
			copy.name = `${src.name} Copy`
			copy.builtIn = false
			copy.hotkey = undefined
			copy.folder = src.folder === 'imported' ? 'imported' : 'custom'
			copy.updatedAt = new Date().toISOString()
			set((s) => ({
				presets: [...s.presets, copy],
				activePresetId: copy.id,
				activeDraft: cloneBrushPreset(copy),
				isDirty: false
			}))
			schedulePersist(get())
			return copy
		},

		deletePreset: (id) => {
			const cur = get()
			const target = cur.presets.find((p) => p.id === id)
			if (!target || target.builtIn) return
			const nextList = cur.presets.filter((p) => p.id !== id)
			const fallback =
				cur.activePresetId === id
					? (nextList.find((p) => p.id === 'paint-hard-round') ?? nextList[0]!)
					: null
			set({
				presets: nextList,
				...(fallback
					? {
							activePresetId: fallback.id,
							activeDraft: cloneBrushPreset(fallback),
							isDirty: false
						}
					: {})
			})
			schedulePersist(get())
		},

		deleteImportedPack: (packLabel) => {
			const cur = get()
			const nextList = cur.presets.filter(
				(p) => p.builtIn || p.folder !== 'imported' || (p.folderLabel || 'Imported') !== packLabel
			)
			if (nextList.length === cur.presets.length) return
			const activeStillPresent = nextList.some((p) => p.id === cur.activePresetId)
			const fallback = activeStillPresent
				? null
				: (nextList.find((p) => p.id === 'paint-hard-round') ?? nextList[0]!)
			set({
				presets: nextList,
				...(fallback
					? {
							activePresetId: fallback.id,
							activeDraft: cloneBrushPreset(fallback),
							isDirty: false
						}
					: {})
			})
			schedulePersist(get())
		},

		toggleFavorite: (id) => {
			set((s) => ({
				presets: s.presets.map((p) => (p.id === id ? { ...p, favorite: !p.favorite } : p))
			}))
			schedulePersist(get())
		},

		setPresetHotkey: (id, hotkey) => {
			const clean = hotkey?.trim() || undefined
			set((s) => ({
				presets: s.presets.map((p) => {
					if (p.id === id) return { ...p, hotkey: clean }
					if (clean && p.hotkey === clean) return { ...p, hotkey: undefined }
					return p
				})
			}))
			schedulePersist(get())
		},

		importPresetsAndAssets: (newPresets, newAssets, packLabel) => {
			if (newPresets.length === 0) return 0
			for (const a of newAssets) registerBrushBitmapAsset(a)
			void saveBrushAssets(newAssets)
			const cloned = newPresets.map((p) => ({
				...cloneBrushPreset(p),
				builtIn: false,
				updatedAt: new Date().toISOString()
			}))
			const resolvedLabel = packLabel ?? cloned[0]!.folderLabel ?? 'all'
			set((s) => ({
				presets: [...s.presets, ...cloned],
				activePresetId: cloned[0]!.id,
				activeDraft: cloneBrushPreset(cloned[0]!),
				isDirty: false,
				lastImportedPack: { label: resolvedLabel, nonce: (s.lastImportedPack?.nonce ?? 0) + 1 }
			}))
			schedulePersist(get())
			return cloned.length
		},

		setLastImportedPack: (label) => {
			set((s) => ({
				lastImportedPack: { label, nonce: (s.lastImportedPack?.nonce ?? 0) + 1 }
			}))
		},

		setSameBrushEraser: (sameBrushEraser) => {
			set({ sameBrushEraser })
			schedulePersist(get())
		},
		setEraserPresetId: (eraserPresetId) => {
			set({ eraserPresetId })
			schedulePersist(get())
		},
		setQuickEraseHeld: (quickEraseHeld) => set({ quickEraseHeld }),
		setCalibration: (patch) => {
			set((s) => ({ calibration: { ...s.calibration, ...patch } }))
			schedulePersist(get())
		},
		setBrushStudioOpen: (brushStudioOpen, section) =>
			set((s) => ({
				brushStudioOpen,
				brushStudioSection: section ?? s.brushStudioSection
			})),
		setVectorStrokeMode: (vectorStrokeMode) => set({ vectorStrokeMode }),

		getEffectiveBrushForTool: (isEraserTool) => {
			const cur = get()
			if (isEraserTool && !cur.sameBrushEraser) {
				const ep = cur.presets.find((p) => p.id === cur.eraserPresetId)
				if (ep) return ep
			}
			return cur.activeDraft
		},

		findPresetByHotkey: (keyCombo) => {
			const norm = keyCombo.trim().toLowerCase()
			return get().presets.find((p) => p.hotkey?.toLowerCase() === norm) ?? null
		}
	}
})

function cloneCalibration(c: GlobalStylusCalibration): GlobalStylusCalibration {
	return {
		...c,
		curve: c.curve.map((p) => ({ x: p.x, y: p.y }))
	}
}

if (typeof window !== 'undefined') {
	void useBrushLibraryStore.getState().hydrate()
}
