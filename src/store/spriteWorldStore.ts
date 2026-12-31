// Sprite World Store — Complete 76-Item / 97-PNG Cloverpatch Forge Engine
// -----------------------------------------------------------------------
// Description: 100% client-side orchestration store (Browser + Tauri Desktop)
// porting sprite_creator's full Cloverpatch generation pipeline:
//   - 4 Hero Anchors (8-part Meadow Autotile, Cabin, Oak Tree, Player Turnaround)
//   - 21 Player Animation Strips, 8 NPCs (4 sub-specs each), 4 Farm Animals
//   - 12 Buildings, 19 Props, 6×4 Crops, Pasture Fence, 4 VFX Strips
//   - $0 procedural breathing idles, $0 source-guided OKLab recolors, 1-call Prop Atlases
//   - Turnaround-anchored pose guides, Head-Lock, Body-Spine scaling & QA auto-retry
//   - Live two-way ImageLab Pixel Canvas & 3D Relight bridge + incremental IndexedDB

import { create } from 'zustand'
import { getEffectiveKey, runNanoBanana } from '../lib/aiClient'
import { ASSET_KEYS } from '../lib/cloverpatch/assets'
import { DOMAIN_PROFILES } from '../lib/domainProfiles'
import { clearDocFileHandle } from '../lib/fileHandles'
import { makeId } from '../lib/id'
import {
	DEFAULT_COZY_16_STYLE_BIBLE,
	flattenStyleBiblePalette,
	hexToRgb,
	pickChromaKey
} from '../lib/oklabPalette'
import {
	computeSmartGridCuts,
	cropRgbaRect,
	decodeDataUrlToRgba,
	encodeRgbaToDataUrl,
	type RgbaBuffer
} from '../lib/pixelPipeline'
import { saveBinaryFile } from '../lib/platform'
import { blitOverRgba } from '../lib/spriteBlueprint'
import {
	applyCloseSpriteEditDoc,
	applyOpenSpriteEditDoc,
	createIsolatedSpriteDocument,
	type SpriteEditSession
} from '../lib/spriteEditSession'
export type { SpriteEditSession }
import {
	ACTIVE_CROPS,
	type CatalogItem,
	type CatalogSubSpec,
	CHAR_TIGHT_CROP,
	createInitialAssetSlotState,
	defaultProceduralIdle,
	getDefaultWorldParams,
	type GuideMode,
	type MoodboardAfterHeroesPolicy,
	supportsHeadLock,
	WORLD_CATALOG,
	WORLD_CATALOG_BY_ID,
	WORLD_HERO_ITEMS,
	WORLD_PROP_ATLAS_PRESETS,
	WORLD_RECOLOR_CHILDREN,
	type WorldAssetSlotState,
	type WorldPostProcessParams,
	type WorldQAReport,
	type WorldSubSlotState
} from '../lib/spriteCatalog'
import {
	buildWorldGuideRgba,
	buildWorldPropAtlasPlan,
	composeWorldPrompt,
	computeAnimRowTargetHeights,
	computeWorldGridGeometry,
	getCropsCompactSourceRgba,
	getPlayerCompactSourceRgba,
	getTemplateAssetUrl,
	getTurnaroundRowAnchorsRgba,
	getWorldSourceRgba,
	loadTemplateRgba,
	type ProcessedRgbaResolver,
	resolveWorldGuideMode,
	selectWorldReferences
} from '../lib/spriteWorldGenerator'
import {
	clearWorldIdb,
	createDefaultAssetStates,
	loadWorldFromIdb,
	putWorldBlobsToIdb,
	saveWorldMetaToIdb,
	serializeWorldMeta,
	type SpriteWorldTab,
	worldImageKey,
	worldOutputKey
} from '../lib/spriteWorldPersistence'
import {
	assembleFenceFromGridRgba,
	assembleFenceFromRingRgba,
	assembleMeadowSheetRgba,
	assembleWindmillCrossRgba,
	type Box4,
	deriveSourceGuidedRecolorRgba,
	extractContextTargetRgba,
	extractFenceCompactSourceRgba,
	extractFenceRingSourceRgba,
	type GrassThemeMeta,
	makeEmptyRgba,
	processWorldCellGridRgba,
	processWorldSingleSpriteRgba,
	sourceOpaqueBoxRgba,
	synthesizeIdleBreathingFramesRgba
} from '../lib/spriteWorldPipeline'
import {
	evaluateAnimationTemporalQaRgba,
	evaluateCharacterEyesQaRgba,
	evaluateOverlayQaRgba,
	evaluateSpriteQaRgba,
	isQaBetter,
	mergeQaFindings,
	qaNeedsRetry
} from '../lib/spriteWorldQa'
import { buildCloverpatchPackZip, dataUrlToBytes } from '../lib/spriteWorldZip'
import type {
	LayerPixelSpec,
	PixelPostProcessParams,
	ReferenceSlot,
	StyleBible,
	UsageLedgerEntry
} from '../lib/types'
import { syncLayoutWithDocuments } from '../lib/viewportLayout'
import { getActiveCompositor } from '../components/studio/viewport/viewportRegistry'
import { getActiveDocument } from './studioHelpers'
import { useStudioStore } from './studioStore'

function utcNowMs(): number {
	return Date.now()
}

function recordStudioUsage(
	action: 'generate' | 'edit',
	res: {
		providerUsed: UsageLedgerEntry['provider']
		modelUsed: string
		promptTokens: number
		reasoningTokens: number
		imageTokens: number
		costUsd: number
		durationMs: number
		reasoningText?: string
	}
): void {
	const entry: UsageLedgerEntry = {
		id: makeId('use'),
		timestamp: new Date().toISOString(),
		action,
		provider: res.providerUsed,
		model: res.modelUsed,
		resolution: '1K',
		imageCount: 1,
		promptTokens: res.promptTokens,
		reasoningTokens: res.reasoningTokens,
		imageTokens: res.imageTokens,
		costUsd: res.costUsd,
		durationMs: res.durationMs,
		reasoningText: res.reasoningText
	}
	useStudioStore.setState((cur) => ({
		usageLedger: [entry, ...cur.usageLedger].slice(0, 120),
		sessionSpendUsd: cur.sessionSpendUsd + res.costUsd
	}))
}

function pasteRgbaOnto(dst: RgbaBuffer, src: RgbaBuffer, dx: number, dy: number): void {
	const ox = Math.round(dx)
	const oy = Math.round(dy)
	for (let y = 0; y < src.height; y++) {
		const ty = oy + y
		if (ty < 0 || ty >= dst.height) continue
		for (let x = 0; x < src.width; x++) {
			const tx = ox + x
			if (tx < 0 || tx >= dst.width) continue
			const si = (y * src.width + x) * 4
			const di = (ty * dst.width + tx) * 4
			dst.data[di] = src.data[si]!
			dst.data[di + 1] = src.data[si + 1]!
			dst.data[di + 2] = src.data[si + 2]!
			dst.data[di + 3] = src.data[si + 3]!
		}
	}
}

export function encodeForgeLinkId(itemId: string, subId?: string | null): string {
	return subId ? `${itemId}::${subId}` : itemId
}

export function decodeForgeLinkId(linkId: string): { itemId: string; subId: string | null } {
	const sep = linkId.indexOf('::')
	if (sep < 0) return { itemId: linkId, subId: null }
	const itemId = linkId.slice(0, sep)
	const subId = linkId.slice(sep + 2) || null
	return { itemId, subId }
}

function getSlotKey(itemId: string, subId?: string | null): string {
	return subId ? `${itemId}:${subId}` : itemId
}

function getSubSpec(item: CatalogItem, subId: string | null | undefined): CatalogSubSpec | null {
	if (!subId) return null
	return item.subSpecs.find((s) => s.subId === subId) ?? null
}

export function getEffectiveSlotParams(
	item: CatalogItem,
	slotState: WorldAssetSlotState | undefined,
	subId?: string | null
): WorldPostProcessParams {
	const def = getDefaultWorldParams(item, subId)
	if (!slotState) return def
	if (subId) {
		const subEntry = slotState.subStates[subId]
		return { ...def, ...(subEntry?.params ?? {}) }
	}
	return { ...def, ...slotState.params }
}

export function getSlotQa(
	slotState: WorldAssetSlotState | undefined,
	subId?: string | null
): WorldQAReport | null {
	if (!slotState) return null
	if (subId) return slotState.subStates[subId]?.qa ?? null
	return slotState.qa ?? null
}

function aggregateSubQa(subStates: Record<string, WorldSubSlotState>): WorldQAReport | null {
	const entries = Object.entries(subStates).filter(([k, v]) => !k.startsWith('_') && Boolean(v?.qa))
	if (entries.length === 0) return null
	let status: 'ok' | 'warn' | 'fail' = 'ok'
	const notes: string[] = []
	const seams: number[] = []
	const tDrifts: number[] = []
	const cDeltas: number[] = []
	const churns: number[] = []
	let maxOffPalette = 0
	let sumSemiTrans = 0
	for (const [k, v] of entries) {
		const q = v.qa!
		if (q.status === 'fail') status = 'fail'
		else if (q.status === 'warn' && status === 'ok') status = 'warn'
		if (typeof q.seamScore === 'number') seams.push(q.seamScore)
		if (typeof q.temporalDriftPx === 'number') tDrifts.push(q.temporalDriftPx)
		if (typeof q.turnaroundColorDelta === 'number') cDeltas.push(q.turnaroundColorDelta)
		if (typeof q.frameChurnMax === 'number') churns.push(q.frameChurnMax)
		maxOffPalette = Math.max(maxOffPalette, q.offPaletteRatio)
		sumSemiTrans += q.semiTransparentPixels
		for (const n of q.notes) notes.push(`[${k}] ${n}`)
	}
	return {
		status,
		seamScore: seams.length > 0 ? Math.min(...seams) : null,
		offPaletteRatio: Number(maxOffPalette.toFixed(3)),
		semiTransparentPixels: sumSemiTrans,
		anchorDriftPx: null,
		temporalDriftPx: tDrifts.length > 0 ? Math.max(...tDrifts) : null,
		turnaroundColorDelta: cDeltas.length > 0 ? Math.max(...cDeltas) : null,
		frameChurnMax: churns.length > 0 ? Math.max(...churns) : null,
		notes: notes.slice(0, 8)
	}
}

function getActiveStyleBible(): StyleBible {
	const st = useStudioStore.getState()
	const doc = getActiveDocument(st)
	const profile =
		DOMAIN_PROFILES[doc.domainProfile ?? 'pixel-16-cozy'] ?? DOMAIN_PROFILES['pixel-16-cozy']
	return doc.styleBible ?? profile.defaultStyleBible ?? DEFAULT_COZY_16_STYLE_BIBLE
}

function getActiveMoodboardRefs(): ReferenceSlot[] {
	const st = useStudioStore.getState()
	const doc = getActiveDocument(st)
	return doc.references.filter((r) => r.enabled)
}

function makeFallbackGrassHex(bible: StyleBible | null): string {
	const ramp = bible?.paletteRamps.find((r) => r.name === 'grass')
	return ramp?.colors[2] ?? '#75a743'
}

export interface GenerateWorldSlotOptions {
	mode?: 'fresh' | 'edit'
	correctionPrompt?: string
	subId?: string | null
	guideMode?: GuideMode | null
	useScaleStage?: boolean | null
	forceAi?: boolean
}

export interface SpriteWorldState {
	activeTab: SpriteWorldTab
	packName: string
	worldLore: string
	defaultGuideMode: GuideMode
	moodboardAfterHeroes: MoodboardAfterHeroesPolicy
	autoRetryQa: boolean
	batchConcurrency: 1 | 3 | 4
	selectedAssetId: string | null
	selectedSubId: string | null
	grassTheme: GrassThemeMeta | null
	assetStates: Record<string, WorldAssetSlotState>
	images: Record<string, string>
	busyKeys: string[]
	batchRunning: boolean
	batchLabel: string | null
	batchProgress: { done: number; total: number } | null
	reprocessingAll: boolean
	previewRev: number
	hydrated: boolean
	lastSavedAt: string | null
	spriteEditSession: SpriteEditSession | null

	// UI & Project Controls
	setActiveTab: (tab: SpriteWorldTab) => void
	setPackName: (name: string) => void
	setWorldLore: (lore: string) => void
	setDefaultGuideMode: (mode: GuideMode) => void
	setMoodboardAfterHeroes: (policy: MoodboardAfterHeroesPolicy) => void
	setAutoRetryQa: (enabled: boolean) => void
	setBatchConcurrency: (n: 1 | 3 | 4) => void
	selectAsset: (itemId: string | null, subId?: string | null) => void
	patchAsset: (itemId: string, patch: Partial<WorldAssetSlotState>) => void
	resetWorldPack: () => Promise<void>
	hydrateFromStorage: () => Promise<void>

	// Engine Actions
	materializeCompositeParent: (itemId: string) => Promise<void>
	materializeProceduralIdle: (itemId: string, subId?: string | null) => Promise<void>
	reprocessSlot: (
		itemId: string,
		params: WorldPostProcessParams,
		subId?: string | null,
		cascade?: boolean
	) => Promise<void>
	generateSlot: (itemId: string, opts?: GenerateWorldSlotOptions) => Promise<void>
	runBatch: (itemIds: string[]) => Promise<void>
	stopBatch: () => void
	generatePropAtlas: (presetKey: 'nature_small' | 'village_small') => Promise<void>
	reprocessAllReady: () => Promise<void>
	uploadManualPng: (itemId: string, dataUrl: string, subId?: string | null) => Promise<void>
	revertRaw: (itemId: string, subId?: string | null) => Promise<void>
	exportPackZip: (includeFallback?: boolean) => Promise<void>

	// Studio Bridge (Isolated Sprite Edit Session with Validate / Discard)
	openSlotOnCanvas: (
		itemId: string,
		subId?: string | null,
		opts?: { switchToCompose?: boolean }
	) => Promise<void>
	commitSpriteEditSession: (compositedDataUrl?: string | null) => Promise<void>
	discardSpriteEditSession: () => void
	sendStudioLayerToForge: (layerId: string) => Promise<void>
	syncCanvasLayerToForge: (linkId: string, dataUrl: string) => Promise<void>
}

let batchCancelFlag = false
let metaSaveTimer: ReturnType<typeof setTimeout> | null = null
let pendingBlobsQueue = new Map<string, string>()
let blobFlushTimer: ReturnType<typeof setTimeout> | null = null

function scheduleMetaPersist(state: SpriteWorldState): void {
	if (typeof window === 'undefined' || !state.hydrated) return
	if (metaSaveTimer) clearTimeout(metaSaveTimer)
	metaSaveTimer = setTimeout(() => {
		const cur = useSpriteWorldStore.getState()
		const snap = serializeWorldMeta(cur)
		void saveWorldMetaToIdb(snap).then(() => {
			useSpriteWorldStore.setState({ lastSavedAt: snap.savedAt })
		})
	}, 260)
}

function enqueueBlobPersist(entries: ReadonlyArray<readonly [string, string]>): void {
	if (typeof window === 'undefined' || entries.length === 0) return
	for (const [k, v] of entries) pendingBlobsQueue.set(k, v)
	if (blobFlushTimer) clearTimeout(blobFlushTimer)
	blobFlushTimer = setTimeout(() => {
		const batch = Array.from(pendingBlobsQueue.entries())
		pendingBlobsQueue = new Map()
		void putWorldBlobsToIdb(batch)
	}, 180)
}

export const useSpriteWorldStore = create<SpriteWorldState>((set, get) => {
	const setBusy = (key: string, busy: boolean) => {
		set((s) => ({
			busyKeys: busy
				? s.busyKeys.includes(key)
					? s.busyKeys
					: [...s.busyKeys, key]
				: s.busyKeys.filter((k) => k !== key)
		}))
	}

	const setImages = (entries: ReadonlyArray<readonly [string, string]>) => {
		if (entries.length === 0) return
		set((s) => {
			const next = { ...s.images }
			for (const [k, v] of entries) next[k] = v
			return { images: next, previewRev: s.previewRev + 1 }
		})
		enqueueBlobPersist(entries)
	}

	const updateAssetState = (
		itemId: string,
		updater: (cur: WorldAssetSlotState) => WorldAssetSlotState
	) => {
		set((s) => {
			const item = WORLD_CATALOG_BY_ID[itemId]
			const base = s.assetStates[itemId] ?? (item ? createInitialAssetSlotState(item) : undefined)
			if (!base) return s
			return {
				assetStates: {
					...s.assetStates,
					[itemId]: updater(base)
				}
			}
		})
		scheduleMetaPersist(get())
	}

	const setSlotMeta = (
		item: CatalogItem,
		subId: string | null,
		meta: {
			params?: WorldPostProcessParams
			qa?: WorldQAReport | null
			hasRaw?: boolean
			hasPrevRaw?: boolean
			hasGuide?: boolean
			hasProcessed?: boolean
			model?: string
			chromaKey?: string
			guideTargetRoi?: [number, number, number, number] | null
			stageLogicalSize?: [number, number] | null
			clearTargetRoi?: boolean
			fenceRing?: boolean
			singleBlade?: boolean
			npcWalkOnly?: boolean
			isIdleOverridden?: boolean
			isRecolorOverridden?: boolean
			lastPrompt?: string
			status?: WorldAssetSlotState['status']
		}
	) => {
		const now = utcNowMs()
		updateAssetState(item.id, (cur) => {
			const next: WorldAssetSlotState = {
				...cur,
				subStates: { ...cur.subStates },
				updatedAt: now
			}
			if (meta.fenceRing !== undefined) next.fenceRing = meta.fenceRing
			if (meta.singleBlade !== undefined) next.singleBlade = meta.singleBlade
			if (meta.lastPrompt !== undefined) next.lastPrompt = meta.lastPrompt
			if (meta.isRecolorOverridden !== undefined)
				next.isRecolorOverridden = meta.isRecolorOverridden
			if (meta.status !== undefined) next.status = meta.status

			if (subId) {
				const existingSub = next.subStates[subId]
				const prevSub: WorldSubSlotState = existingSub
					? { ...existingSub }
					: {
							subId,
							hasRaw: false,
							hasPrevRaw: false,
							hasGuide: false,
							hasProcessed: false,
							isIdleOverridden: false,
							params: getDefaultWorldParams(item, subId)
						}
				if (meta.params) prevSub.params = { ...meta.params }
				if (meta.qa !== undefined) prevSub.qa = meta.qa
				if (meta.hasRaw !== undefined) prevSub.hasRaw = meta.hasRaw
				if (meta.hasPrevRaw !== undefined) prevSub.hasPrevRaw = meta.hasPrevRaw
				if (meta.hasGuide !== undefined) prevSub.hasGuide = meta.hasGuide
				if (meta.hasProcessed !== undefined) prevSub.hasProcessed = meta.hasProcessed
				if (meta.model !== undefined) prevSub.lastModel = meta.model
				if (meta.chromaKey !== undefined) prevSub.chromaKey = meta.chromaKey
				if (meta.guideTargetRoi) prevSub.guideTargetRoi = meta.guideTargetRoi
				else if (meta.clearTargetRoi) prevSub.guideTargetRoi = null
				if (meta.stageLogicalSize) prevSub.stageLogicalSize = meta.stageLogicalSize
				else if (meta.clearTargetRoi) prevSub.stageLogicalSize = null
				if (meta.npcWalkOnly !== undefined) prevSub.npcWalkOnly = meta.npcWalkOnly
				if (meta.isIdleOverridden !== undefined) prevSub.isIdleOverridden = meta.isIdleOverridden
				prevSub.updatedAt = now
				next.subStates[subId] = prevSub
				const agg = aggregateSubQa(next.subStates)
				if (agg) next.qa = agg
			} else {
				if (meta.params) next.params = { ...meta.params }
				if (meta.qa !== undefined) next.qa = meta.qa
				if (meta.hasRaw !== undefined) next.hasRaw = meta.hasRaw
				if (meta.hasPrevRaw !== undefined) next.hasPrevRaw = meta.hasPrevRaw
				if (meta.hasGuide !== undefined) next.hasGuide = meta.hasGuide
				if (meta.hasProcessed !== undefined) next.hasProcessed = meta.hasProcessed
				if (meta.model !== undefined) next.lastModel = meta.model
				if (meta.chromaKey !== undefined) next.chromaKey = meta.chromaKey
				if (meta.guideTargetRoi) next.guideTargetRoi = meta.guideTargetRoi
				else if (meta.clearTargetRoi) next.guideTargetRoi = null
				if (meta.stageLogicalSize) next.stageLogicalSize = meta.stageLogicalSize
				else if (meta.clearTargetRoi) next.stageLogicalSize = null
				if (meta.isIdleOverridden !== undefined) next.isIdleOverridden = meta.isIdleOverridden
			}
			return next
		})
	}

	const resolveProcessedRgba: ProcessedRgbaResolver = async (itemId, subId = null) => {
		const url = get().images[worldImageKey('processed', itemId, subId)]
		if (!url) return null
		try {
			return await decodeDataUrlToRgba(url)
		} catch {
			return null
		}
	}

	const resolveOutputRgba = async (relPath: string): Promise<RgbaBuffer | null> => {
		const url = get().images[worldOutputKey(relPath)]
		if (!url) return null
		try {
			return await decodeDataUrlToRgba(url)
		} catch {
			return null
		}
	}

	const cascadeTurnaroundDependents = async (item: CatalogItem, subId: string | null) => {
		if (item.id === 'player--turnaround' && !subId) {
			for (const pid of ['player--idle-down', 'player--idle-side', 'player--idle-up']) {
				const pItem = WORLD_CATALOG_BY_ID[pid]
				if (!pItem) continue
				const pst = get().assetStates[pid]
				if (!pst?.isIdleOverridden && pst?.status !== 'manual') {
					try {
						await get().materializeProceduralIdle(pid, null)
					} catch {
						// ignore
					}
				}
			}
		} else if (item.family === 'animal_sheet' && subId === 'turnaround') {
			const ast = get().assetStates[item.id]
			const idleSub = ast?.subStates.idle
			if (!idleSub?.isIdleOverridden && idleSub?.lastModel !== 'manual-edit') {
				try {
					await get().materializeProceduralIdle(item.id, 'idle')
				} catch {
					// ignore
				}
			}
		} else if (item.family === 'npc_sheet' && subId === 'turnaround') {
			for (const dsid of ['down', 'up', 'side'] as const) {
				if (!get().images[worldImageKey('raw', item.id, dsid)]) continue
				const nst = get().assetStates[item.id]
				if (nst?.subStates[dsid]?.lastModel === 'manual-edit') continue
				const subParams = getEffectiveSlotParams(item, nst, dsid)
				try {
					await get().reprocessSlot(item.id, subParams, dsid, false)
				} catch {
					// ignore
				}
			}
		}
	}

	return {
		activeTab: 'heroes',
		packName: 'Sunmill Pack',
		worldLore: '',
		defaultGuideMode: 'blueprint',
		moodboardAfterHeroes: 'non_conflicting',
		autoRetryQa: true,
		batchConcurrency: 3,
		selectedAssetId: null,
		selectedSubId: null,
		grassTheme: null,
		assetStates: createDefaultAssetStates(),
		images: {},
		busyKeys: [],
		batchRunning: false,
		batchLabel: null,
		batchProgress: null,
		reprocessingAll: false,
		previewRev: 0,
		hydrated: false,
		lastSavedAt: null,
		spriteEditSession: null,

		setActiveTab: (activeTab) => {
			set({ activeTab })
			scheduleMetaPersist(get())
		},
		setPackName: (packName) => {
			set({ packName })
			scheduleMetaPersist(get())
		},
		setWorldLore: (worldLore) => {
			set({ worldLore })
			scheduleMetaPersist(get())
		},
		setDefaultGuideMode: (defaultGuideMode) => {
			set({ defaultGuideMode })
			scheduleMetaPersist(get())
		},
		setMoodboardAfterHeroes: (moodboardAfterHeroes) => {
			set({ moodboardAfterHeroes })
			scheduleMetaPersist(get())
		},
		setAutoRetryQa: (autoRetryQa) => {
			set({ autoRetryQa })
			scheduleMetaPersist(get())
		},
		setBatchConcurrency: (batchConcurrency) => {
			set({ batchConcurrency })
			scheduleMetaPersist(get())
		},
		selectAsset: (itemId, subId = null) => {
			set({ selectedAssetId: itemId, selectedSubId: itemId ? subId : null })
			scheduleMetaPersist(get())
		},
		patchAsset: (itemId, patch) => {
			updateAssetState(itemId, (cur) => ({
				...cur,
				...patch,
				updatedAt: utcNowMs()
			}))
		},

		resetWorldPack: async () => {
			batchCancelFlag = true
			await clearWorldIdb()
			set({
				packName: 'Sunmill Pack',
				worldLore: '',
				selectedAssetId: null,
				selectedSubId: null,
				grassTheme: null,
				assetStates: createDefaultAssetStates(),
				images: {},
				busyKeys: [],
				batchRunning: false,
				batchLabel: null,
				batchProgress: null,
				previewRev: get().previewRev + 1,
				lastSavedAt: null,
				spriteEditSession: null
			})
			useStudioStore.getState().showToast('Reset Sunmill pack to template defaults', 'info')
		},

		hydrateFromStorage: async () => {
			if (get().hydrated) return
			const { meta, blobs } = await loadWorldFromIdb()
			if (meta) {
				set({
					packName: meta.packName,
					worldLore: meta.worldLore,
					activeTab: meta.activeTab,
					defaultGuideMode: meta.defaultGuideMode,
					moodboardAfterHeroes: meta.moodboardAfterHeroes,
					autoRetryQa: meta.autoRetryQa,
					batchConcurrency: meta.batchConcurrency,
					selectedAssetId: meta.selectedAssetId,
					selectedSubId: meta.selectedSubId,
					grassTheme: meta.grassTheme,
					assetStates: meta.assetStates,
					images: blobs,
					hydrated: true,
					lastSavedAt: meta.savedAt,
					previewRev: get().previewRev + 1
				})
			} else {
				set({ hydrated: true })
			}
		},

		materializeCompositeParent: async (itemId) => {
			const item = WORLD_CATALOG_BY_ID[itemId]
			if (!item) return
			const bible = getActiveStyleBible()
			const slotState = get().assetStates[item.id]

			if (item.family === 'terrain_meadow') {
				const [g, pa, so, po, de, cl, stGrid, wb, cropsIm] = await Promise.all([
					resolveProcessedRgba(item.id, 'grass'),
					resolveProcessedRgba(item.id, 'path'),
					resolveProcessedRgba(item.id, 'soil'),
					resolveProcessedRgba(item.id, 'pond'),
					resolveProcessedRgba(item.id, 'decos'),
					resolveProcessedRgba(item.id, 'cliffs'),
					resolveProcessedRgba(item.id, 'stones'),
					resolveProcessedRgba(item.id, 'water_bridge'),
					resolveOutputRgba('farm/crops.png')
				])
				if (!g && !pa && !so && !po && !de && !cl && !stGrid && !wb) return

				const pathFlat = slotState?.subStates.path?.params?.flattenTileCenter !== false
				const soilFlat = slotState?.subStates.soil?.params?.flattenTileCenter !== false
				const { sheet, theme } = assembleMeadowSheetRgba({
					grassTile: g,
					pathBlock: pa,
					soilBlock: so,
					pondBlock: po,
					decosGrid: de,
					fallbackGrassHex: makeFallbackGrassHex(bible),
					flattenPath: pathFlat,
					flattenSoil: soilFlat,
					cliffsBlock: cl,
					stonesGrid: stGrid,
					waterBridgeBlock: wb,
					cropsSheet: cropsIm
				})
				const dataUrl = encodeRgbaToDataUrl(sheet)
				setImages([
					[worldImageKey('processed', item.id), dataUrl],
					[worldOutputKey('tiles/meadow.png'), dataUrl]
				])
				if (g) {
					set({ grassTheme: theme })
				}
				updateAssetState(item.id, (cur) => ({
					...cur,
					hasProcessed: true,
					status: cur.status === 'pending' ? 'generated' : cur.status,
					qa: aggregateSubQa(cur.subStates) ?? cur.qa,
					updatedAt: utcNowMs()
				}))
				return
			}

			if (item.family === 'npc_sheet' || item.family === 'animal_sheet') {
				const fw = item.frameW ?? 59
				const fh = item.frameH ?? 49
				const sheet = makeEmptyRgba(item.width, item.height)
				let anyRows = false
				for (const sub of item.subSpecs) {
					if (!sub.targetRows || sub.targetRows.length === 0) continue
					const gridImg = await resolveProcessedRgba(item.id, sub.subId)
					if (!gridImg) continue
					anyRows = true
					const [x0, y0] = sub.cropBox ?? [0, 0, fw, fh]
					for (let gr = 0; gr < sub.targetRows.length; gr++) {
						const sr = sub.targetRows[gr]!
						const frames: RgbaBuffer[] = []
						for (let gc = 0; gc < sub.cols; gc++) {
							frames.push(
								cropRgbaRect(
									gridImg,
									gc * sub.cellW,
									gr * sub.cellH,
									(gc + 1) * sub.cellW,
									(gr + 1) * sub.cellH
								)
							)
						}
						const targetCount =
							sub.loopToCounts && gr < sub.loopToCounts.length ? sub.loopToCounts[gr]! : sub.cols
						const seq: RgbaBuffer[] = []
						if (targetCount > frames.length && frames.length >= 3) {
							// Gentle ping-pong loop for 9..15f animal grazing/eating cycles
							const cycle = [...frames, ...frames.slice(1, -1).reverse()]
							for (let i = 0; i < targetCount; i++) seq.push(cycle[i % cycle.length]!)
						} else {
							for (let i = 0; i < targetCount; i++) seq.push(frames[i % frames.length]!)
						}
						for (let sc = 0; sc < seq.length; sc++) {
							pasteRgbaOnto(sheet, seq[sc]!, sc * fw + x0, sr * fh + y0)
						}
					}
				}
				if (anyRows) {
					const dataUrl = encodeRgbaToDataUrl(sheet)
					setImages([
						[worldImageKey('processed', item.id), dataUrl],
						[worldOutputKey(item.outputs[0]!), dataUrl]
					])
					updateAssetState(item.id, (cur) => ({
						...cur,
						hasProcessed: true,
						status: cur.status === 'pending' ? 'generated' : cur.status,
						qa: aggregateSubQa(cur.subStates) ?? cur.qa,
						updatedAt: utcNowMs()
					}))
				}
			}
		},

		materializeProceduralIdle: async (itemId, subId = null) => {
			const item = WORLD_CATALOG_BY_ID[itemId]
			if (!item) return
			const rowAnchors = await getTurnaroundRowAnchorsRgba(item, subId, resolveProcessedRgba)
			if (!rowAnchors || rowAnchors.length === 0) {
				throw new Error(
					'Generate the matching Turnaround first before synthesizing $0 procedural idle.'
				)
			}

			let qa: WorldQAReport = {
				status: 'ok',
				seamScore: null,
				offPaletteRatio: 0,
				semiTransparentPixels: 0,
				anchorDriftPx: null,
				temporalDriftPx: 0,
				turnaroundColorDelta: 0,
				frameChurnMax: 0,
				notes: ['1px procedural breathing idle derived from turnaround ($0, 0 drift).']
			}

			if (item.family === 'player_strip') {
				const framesImgs = synthesizeIdleBreathingFramesRgba(rowAnchors[0]!.img, 4)
				const fw = item.frameW ?? 59
				const [x0, y0] = item.cropBox ?? CHAR_TIGHT_CROP
				const activeFrames = item.activeFrames ?? [0, 1, 2, 3]
				const sheet = makeEmptyRgba(item.width, item.height)
				for (let idx = 0; idx < activeFrames.length; idx++) {
					const fc = activeFrames[idx]!
					pasteRgbaOnto(sheet, framesImgs[idx % framesImgs.length]!, fc * fw + x0, y0)
				}
				const dataUrl = encodeRgbaToDataUrl(sheet)
				setImages([
					[worldImageKey('processed', item.id), dataUrl],
					[worldOutputKey(item.outputs[0]!), dataUrl]
				])
				if (item.id === 'player--idle-down') {
					qa = mergeQaFindings(qa, evaluateCharacterEyesQaRgba(rowAnchors[0]!.img))
				}
				const curSt = get().assetStates[item.id]
				setSlotMeta(item, null, {
					qa,
					hasProcessed: true,
					model: 'procedural-idle',
					isIdleOverridden: false,
					status:
						!curSt || curSt.status === 'pending' || curSt.status === 'manual'
							? 'generated'
							: curSt.status
				})
				return
			}

			if (item.family === 'animal_sheet' && subId === 'idle') {
				const sub = getSubSpec(item, 'idle')
				if (!sub) return
				const compact = makeEmptyRgba(sub.cols * sub.cellW, sub.rows * sub.cellH)
				for (let r = 0; r < sub.rows; r++) {
					const rowFrames = synthesizeIdleBreathingFramesRgba(rowAnchors[r]!.img, sub.cols)
					for (let c = 0; c < rowFrames.length; c++) {
						pasteRgbaOnto(compact, rowFrames[c]!, c * sub.cellW, r * sub.cellH)
					}
				}
				const dataUrl = encodeRgbaToDataUrl(compact)
				setImages([[worldImageKey('processed', item.id, 'idle'), dataUrl]])
				setSlotMeta(item, 'idle', {
					qa,
					hasProcessed: true,
					model: 'procedural-idle',
					isIdleOverridden: false
				})
				await get().materializeCompositeParent(item.id)
				return
			}

			throw new Error(
				`Procedural idle is not supported for '${item.id}' (subId=${subId ?? 'none'}).`
			)
		},

		reprocessSlot: async (itemId, params, subId = null, cascade = true) => {
			const item = WORLD_CATALOG_BY_ID[itemId]
			if (!item) return
			const bible = getActiveStyleBible()
			const slotState = get().assetStates[item.id] ?? createInitialAssetSlotState(item)

			// 1. $0 Source-Guided OKLab Recolor Variant
			if (
				item.family === 'recolor_variant' &&
				!slotState.isRecolorOverridden &&
				item.recolorParent
			) {
				const parentItem = WORLD_CATALOG_BY_ID[item.recolorParent]
				const parentGen = await resolveProcessedRgba(item.recolorParent, null)
				if (!parentItem || !parentGen) {
					throw new Error(
						`Generate parent asset (${item.recolorParent}) before deriving this variant.`
					)
				}
				const [parentSrc, variantSrc] = await Promise.all([
					loadTemplateRgba(parentItem.outputs[0]!),
					loadTemplateRgba(item.outputs[0]!)
				])
				const result = deriveSourceGuidedRecolorRgba(
					parentGen,
					parentSrc,
					variantSrc,
					params,
					bible,
					item.recolorRamp
				)
				const dataUrl = encodeRgbaToDataUrl(result)
				setImages([
					[worldImageKey('processed', item.id), dataUrl],
					[worldOutputKey(item.outputs[0]!), dataUrl]
				])
				const qa = evaluateSpriteQaRgba(result, variantSrc, bible, {
					alphaMode: item.alphaMode,
					hasProceduralShadow: item.defaultShadow
				})
				setSlotMeta(item, null, {
					params,
					qa,
					hasProcessed: true,
					model: 'recolor-oklab',
					status: slotState.status === 'pending' ? 'generated' : slotState.status
				})
				return
			}

			// 2. Composite parent fan-out when subId is omitted
			if (item.subSpecs.length > 0 && !subId) {
				let any = false
				for (const sub of item.subSpecs) {
					const freshSt = get().assetStates[item.id]
					if (defaultProceduralIdle(item, sub.subId)) {
						const subEntry = freshSt?.subStates[sub.subId]
						if (
							!subEntry?.isIdleOverridden &&
							(await getTurnaroundRowAnchorsRgba(item, sub.subId, resolveProcessedRgba))
						) {
							await get().materializeProceduralIdle(item.id, sub.subId)
							any = true
							continue
						}
					}
					if (get().images[worldImageKey('raw', item.id, sub.subId)]) {
						const subParams = getEffectiveSlotParams(item, freshSt, sub.subId)
						await get().reprocessSlot(item.id, subParams, sub.subId, false)
						any = true
					}
				}
				if (!any) {
					throw new Error('No cached raw sub-sheet available to reprocess for this asset.')
				}
				return
			}

			// 3. $0 Procedural Idle when not overridden
			const isIdleOverridden = subId
				? Boolean(slotState.subStates[subId]?.isIdleOverridden)
				: Boolean(slotState.isIdleOverridden)
			if (defaultProceduralIdle(item, subId) && !isIdleOverridden) {
				const anchors = await getTurnaroundRowAnchorsRgba(item, subId, resolveProcessedRgba)
				if (anchors) {
					await get().materializeProceduralIdle(item.id, subId)
					return
				}
			}

			// 4. Decode cached raw image
			const rawDataUrl = get().images[worldImageKey('raw', item.id, subId)]
			if (!rawDataUrl) {
				throw new Error('No cached raw image available to reprocess for this slot.')
			}
			const rawImg = await decodeDataUrlToRgba(rawDataUrl)

			const subEntry = subId ? slotState.subStates[subId] : undefined
			const chroma = (subId ? subEntry?.chromaKey : slotState.chromaKey) || '#ff00ff'
			const isFenceRing = item.family === 'terrain_fence' && Boolean(slotState.fenceRing)
			const isSingleBlade = Boolean(item.singleBladeCross) && Boolean(slotState.singleBlade)
			const isNpcDir =
				item.family === 'npc_sheet' && (subId === 'down' || subId === 'up' || subId === 'side')
			const npcWalkOnly = isNpcDir && Boolean(subEntry?.npcWalkOnly)

			const geomGuideMode: GuideMode | null =
				isFenceRing || isSingleBlade
					? 'blueprint'
					: item.singleBladeCross && !isSingleBlade
						? 'retexture'
						: null
			const geom = computeWorldGridGeometry(item, subId, geomGuideMode, npcWalkOnly)

			const targetRoi = subId
				? (subEntry?.guideTargetRoi ?? null)
				: (slotState.guideTargetRoi ?? null)
			const stageLogicalSize = subId
				? (subEntry?.stageLogicalSize ?? null)
				: (slotState.stageLogicalSize ?? null)

			if (geom.mode === 'single') {
				let srcForBox: RgbaBuffer | null = null
				let sourceBox: Box4 | null = null
				if (geom.singleBladeCross) {
					sourceBox = [3, 1, 20, 50]
				} else if (geom.transparent) {
					srcForBox = isFenceRing
						? extractFenceRingSourceRgba(await loadTemplateRgba(item.outputs[0]!))
						: await getWorldSourceRgba(item, subId)
					sourceBox = sourceOpaqueBoxRgba(srcForBox)
				}

				const processed = processWorldSingleSpriteRgba(
					rawImg,
					geom.w ?? item.width,
					geom.h ?? item.height,
					params,
					bible,
					{
						hasTransparentBg: geom.transparent,
						chromaKeyHex: chroma,
						isSeamless: Boolean(geom.seamless),
						targetRoi,
						stageLogicalSize,
						sourceBox
					}
				)

				if (geom.fenceRing) {
					const sheet = assembleFenceFromRingRgba(processed)
					const dataUrl = encodeRgbaToDataUrl(sheet)
					setImages([
						[worldImageKey('processed', item.id), dataUrl],
						[worldOutputKey('tiles/fence.png'), dataUrl]
					])
					const qa = evaluateSpriteQaRgba(processed, srcForBox, bible)
					setSlotMeta(item, null, { params, qa, hasProcessed: true })
				} else if (geom.singleBladeCross) {
					const cross = assembleWindmillCrossRgba(processed, item.width)
					const dataUrl = encodeRgbaToDataUrl(cross)
					setImages([
						[worldImageKey('processed', item.id), dataUrl],
						[worldOutputKey(item.outputs[0]!), dataUrl]
					])
					const tplSrc = await getWorldSourceRgba(item, null)
					let qa = evaluateSpriteQaRgba(cross, tplSrc, bible, { alphaMode: params.alphaMode })
					qa = mergeQaFindings(qa, evaluateOverlayQaRgba(cross, item.id))
					setSlotMeta(item, null, { params, qa, hasProcessed: true })
				} else {
					const dataUrl = encodeRgbaToDataUrl(processed)
					const updates: Array<readonly [string, string]> = [
						[worldImageKey('processed', item.id, subId), dataUrl]
					]
					if (
						(item.family === 'static_structure' ||
							item.family === 'static_prop' ||
							item.family === 'recolor_variant') &&
						item.outputs[0]
					) {
						updates.push([worldOutputKey(item.outputs[0]), dataUrl])
					}
					setImages(updates)
					let qa = evaluateSpriteQaRgba(processed, srcForBox, bible, {
						alphaMode: params.alphaMode,
						hasProceduralShadow: params.addShadow && geom.transparent,
						checkSeam: Boolean(geom.seamless),
						checkEdgeClip:
							item.family === 'static_structure' ||
							item.family === 'static_prop' ||
							item.family === 'recolor_variant'
					})
					if (item.isOverlay) {
						qa = mergeQaFindings(qa, evaluateOverlayQaRgba(processed, item.id))
					}
					setSlotMeta(item, subId, { params, qa, hasProcessed: true })
				}
			} else {
				// Grid processing (turnarounds, animations, decos, stones, crops, vfx, fence grid)
				const cols = geom.cols ?? 1
				const rows = geom.rows ?? 1
				const cw = geom.cellW ?? 16
				const ch = geom.cellH ?? 16
				const useBodySpine =
					(item.family === 'player_strip' ||
						item.family === 'npc_sheet' ||
						item.family === 'animal_sheet') &&
					subId !== 'turnaround'

				let cellBoxes: Box4[] | null = null
				let rowTargetHeights: number[] | null = null
				let uniformVfxUnionBox: Box4 | null = null

				if (
					item.family === 'char_turnaround' ||
					((item.family === 'npc_sheet' || item.family === 'animal_sheet') &&
						subId === 'turnaround')
				) {
					const srcC = await getWorldSourceRgba(item, subId)
					cellBoxes = []
					for (let r = 0; r < rows; r++) {
						for (let c = 0; c < cols; c++) {
							const cell = cropRgbaRect(srcC, c * cw, r * ch, (c + 1) * cw, (r + 1) * ch)
							cellBoxes.push(sourceOpaqueBoxRgba(cell))
						}
					}
				} else if (item.family === 'vfx_strip' && params.fitMode !== 'canvas') {
					const srcC = await getWorldSourceRgba(item, subId)
					const boxes: Box4[] = []
					for (let c = 0; c < cols; c++) {
						const cell = cropRgbaRect(srcC, c * cw, 0, (c + 1) * cw, ch)
						boxes.push(sourceOpaqueBoxRgba(cell, params.alphaMode))
					}
					uniformVfxUnionBox = [
						Math.min(...boxes.map((b) => b[0])),
						Math.min(...boxes.map((b) => b[1])),
						Math.max(...boxes.map((b) => b[2])),
						Math.max(...boxes.map((b) => b[3]))
					]
				} else if (useBodySpine) {
					rowTargetHeights = await computeAnimRowTargetHeights(
						item,
						subId,
						geom,
						resolveProcessedRgba
					)
				}

				let rowHeadAnchors: Array<RgbaBuffer | null> | null = null
				let turnRowImgs: Array<RgbaBuffer | null> | null = null
				const headLockMaxDownDy = item.id.includes('-pickup-') ? 4 : 1

				if (useBodySpine) {
					const rowAnchorsMeta = await getTurnaroundRowAnchorsRgba(
						item,
						subId,
						resolveProcessedRgba,
						npcWalkOnly
					)
					if (rowAnchorsMeta) {
						turnRowImgs = rowAnchorsMeta.map((a) => a.img)
						if (supportsHeadLock(item, subId) && params.lockHeadToTurnaround) {
							if (isNpcDir && !npcWalkOnly) {
								rowHeadAnchors = [null, rowAnchorsMeta[0]!.img]
							} else {
								rowHeadAnchors = rowAnchorsMeta.map((a) => a.img)
							}
						}
					}
				}

				const { grid, avgDrift: anchorDrift } = processWorldCellGridRgba(
					rawImg,
					cols,
					rows,
					cw,
					ch,
					params,
					bible,
					{
						chromaKeyHex: chroma,
						guidePaddingPx: geom.pad,
						cellAnchor: geom.cellAnchor ?? null,
						maxAnchorShift: geom.maxShift ?? 4,
						targetRoi,
						stageLogicalSize,
						cellSourceBoxes: cellBoxes,
						rowTargetHeights,
						useBodySpine,
						uniformVfxUnionBox,
						rowHeadAnchors,
						headLockRatio: params.headLockRatio,
						headLockMaxDownDy,
						alignFrontEyePhase:
							item.family === 'char_turnaround' ||
							(item.family === 'npc_sheet' && subId === 'turnaround')
					}
				)

				const compact = makeEmptyRgba(cols * cw, rows * ch)
				for (let r = 0; r < rows; r++) {
					for (let c = 0; c < cols; c++) {
						pasteRgbaOnto(compact, grid[r]![c]!, c * cw, r * ch)
					}
				}

				if (item.family === 'terrain_meadow' && (subId === 'decos' || subId === 'stones')) {
					const dataUrl = encodeRgbaToDataUrl(compact)
					setImages([[worldImageKey('processed', item.id, subId), dataUrl]])
					const qa = evaluateSpriteQaRgba(compact, await getWorldSourceRgba(item, subId), bible)
					setSlotMeta(item, subId, { params, qa, hasProcessed: true })
				} else if (item.family === 'terrain_fence') {
					const sheet = assembleFenceFromGridRgba(grid)
					const dataUrl = encodeRgbaToDataUrl(sheet)
					setImages([
						[worldImageKey('processed', item.id), dataUrl],
						[worldOutputKey('tiles/fence.png'), dataUrl]
					])
					const tplSrc = extractFenceCompactSourceRgba(await loadTemplateRgba(item.outputs[0]!))
					const qa = evaluateSpriteQaRgba(compact, tplSrc, bible)
					setSlotMeta(item, null, { params, qa, hasProcessed: true })
				} else if (item.family === 'crops_sheet') {
					const sheet = makeEmptyRgba(128, 160)
					for (let r = 0; r < ACTIVE_CROPS.length; r++) {
						const crop = ACTIVE_CROPS[r]!
						for (let c = 0; c < 4; c++) {
							pasteRgbaOnto(sheet, grid[r]![c]!, (crop.baseCol + c) * 16, crop.row * 16)
						}
					}
					const dataUrl = encodeRgbaToDataUrl(sheet)
					setImages([
						[worldImageKey('processed', item.id), dataUrl],
						[worldOutputKey('farm/crops.png'), dataUrl]
					])
					const qa = evaluateSpriteQaRgba(compact, await getCropsCompactSourceRgba(), bible)
					setSlotMeta(item, null, { params, qa, hasProcessed: true })
					// Refresh meadow crop bed if meadow already materialized
					if (get().assetStates['tiles--meadow']?.hasProcessed) {
						await get().materializeCompositeParent('tiles--meadow')
					}
				} else if (item.family === 'vfx_strip') {
					const updates: Array<readonly [string, string]> = [
						[worldImageKey('processed', item.id), encodeRgbaToDataUrl(compact)]
					]
					for (let idx = 0; idx < item.outputs.length; idx++) {
						updates.push([worldOutputKey(item.outputs[idx]!), encodeRgbaToDataUrl(grid[0]![idx]!)])
					}
					setImages(updates)
					let qa = evaluateSpriteQaRgba(compact, await getWorldSourceRgba(item, null), bible, {
						alphaMode: params.alphaMode
					})
					if (item.isOverlay) {
						qa = mergeQaFindings(qa, evaluateOverlayQaRgba(compact, item.id))
					}
					setSlotMeta(item, null, { params, qa, hasProcessed: true })
				} else if (item.family === 'char_turnaround') {
					setImages([[worldImageKey('processed', item.id), encodeRgbaToDataUrl(compact)]])
					let qa = evaluateSpriteQaRgba(compact, await getWorldSourceRgba(item, null), bible, {
						anchorDriftPx: anchorDrift
					})
					qa = mergeQaFindings(qa, evaluateCharacterEyesQaRgba(grid[0]![0]!))
					setSlotMeta(item, null, { params, qa, hasProcessed: true })
				} else if (item.family === 'player_strip') {
					const fw = item.frameW ?? 59
					const [x0, y0] = item.cropBox ?? CHAR_TIGHT_CROP
					const activeFrames = item.activeFrames ?? [0, 1, 2, 3]
					const sheet = makeEmptyRgba(item.width, item.height)
					for (let idx = 0; idx < activeFrames.length; idx++) {
						pasteRgbaOnto(sheet, grid[0]![idx]!, activeFrames[idx]! * fw + x0, y0)
					}
					const dataUrl = encodeRgbaToDataUrl(sheet)
					setImages([
						[worldImageKey('processed', item.id), dataUrl],
						[worldOutputKey(item.outputs[0]!), dataUrl]
					])
					let qa = evaluateSpriteQaRgba(compact, await getPlayerCompactSourceRgba(item), bible, {
						anchorDriftPx: anchorDrift
					})
					const isAction = ['hoe', 'axe', 'pickaxe', 'pickup'].some((a) =>
						item.id.startsWith(`player--${a}-`)
					)
					const checkChurn = ['walk', 'run'].some((a) => item.id.startsWith(`player--${a}-`))
					const { findings: tFindings, metrics: tMetrics } = evaluateAnimationTemporalQaRgba(grid, {
						rowAnchors: turnRowImgs,
						isAction,
						checkChurn
					})
					const extraFindings = [...tFindings]
					if (
						item.id === 'player--idle-down' ||
						item.id === 'player--walk-down' ||
						item.id === 'player--run-down' ||
						item.id === 'player--pickup-down'
					) {
						for (let fi = 0; fi < grid[0]!.length; fi++) {
							const ef = evaluateCharacterEyesQaRgba(grid[0]![fi]!)
							if (ef.length > 0) {
								for (const [lvl, msg] of ef) extraFindings.push([lvl, `Frame ${fi + 1}: ${msg}`])
								break
							}
						}
					}
					qa = mergeQaFindings(qa, extraFindings, tMetrics)
					setSlotMeta(item, null, { params, qa, hasProcessed: true })
				} else if ((item.family === 'npc_sheet' || item.family === 'animal_sheet') && subId) {
					if (isNpcDir) {
						const dirAnchor = turnRowImgs?.[0] ?? null
						const walkRow = npcWalkOnly ? grid[0]! : (grid[1] ?? grid[0]!)
						const idleRow = dirAnchor
							? synthesizeIdleBreathingFramesRgba(dirAnchor, cols)
							: npcWalkOnly
								? walkRow
								: grid[0]!
						const fullGrid = [idleRow, walkRow]
						const npcCompact = makeEmptyRgba(cols * cw, 2 * ch)
						for (let rr = 0; rr < fullGrid.length; rr++) {
							for (let cc = 0; cc < fullGrid[rr]!.length; cc++) {
								pasteRgbaOnto(npcCompact, fullGrid[rr]![cc]!, cc * cw, rr * ch)
							}
						}
						setImages([
							[worldImageKey('processed', item.id, subId), encodeRgbaToDataUrl(npcCompact)]
						])
						let qa = evaluateSpriteQaRgba(
							npcCompact,
							await getWorldSourceRgba(item, subId),
							bible,
							{
								anchorDriftPx: anchorDrift
							}
						)
						const { findings: tFindings, metrics: tMetrics } = evaluateAnimationTemporalQaRgba(
							fullGrid,
							{
								rowAnchors: [dirAnchor, dirAnchor],
								isAction: false,
								checkChurn: true,
								skipRows: [0]
							}
						)
						const extraFindings = [...tFindings]
						if (subId === 'down') {
							for (let fi = 0; fi < walkRow.length; fi++) {
								const ef = evaluateCharacterEyesQaRgba(walkRow[fi]!)
								if (ef.length > 0) {
									for (const [lvl, msg] of ef) extraFindings.push([lvl, `Frame ${fi + 1}: ${msg}`])
									break
								}
							}
						}
						qa = mergeQaFindings(qa, extraFindings, tMetrics)
						setSlotMeta(item, subId, { params, qa, hasProcessed: true })
					} else {
						setImages([[worldImageKey('processed', item.id, subId), encodeRgbaToDataUrl(compact)]])
						let qa = evaluateSpriteQaRgba(compact, await getWorldSourceRgba(item, subId), bible, {
							anchorDriftPx: anchorDrift
						})
						if (item.family === 'npc_sheet' && subId === 'turnaround') {
							qa = mergeQaFindings(qa, evaluateCharacterEyesQaRgba(grid[0]![0]!))
						}
						if (subId !== 'turnaround') {
							const { findings: tFindings, metrics: tMetrics } = evaluateAnimationTemporalQaRgba(
								grid,
								{
									rowAnchors: turnRowImgs,
									isAction: subId === 'eat',
									checkChurn: subId === 'walk' || subId === 'eat' || subId === 'sit'
								}
							)
							qa = mergeQaFindings(qa, tFindings, tMetrics)
						}
						setSlotMeta(item, subId, { params, qa, hasProcessed: true })
					}
				}
			}

			// 5. Post-materialization & cascading
			if (subId) {
				await get().materializeCompositeParent(item.id)
			} else {
				const stNow = get().assetStates[item.id]
				if (stNow && (stNow.status === 'pending' || stNow.status === 'manual')) {
					updateAssetState(item.id, (c) => ({ ...c, status: 'generated' }))
				}
			}

			// Auto-derive $0 recolor children
			if (!subId && WORLD_RECOLOR_CHILDREN[item.id]) {
				for (const child of WORLD_RECOLOR_CHILDREN[item.id]!) {
					const cst = get().assetStates[child.id]
					if (!cst?.isRecolorOverridden && cst?.status !== 'manual') {
						try {
							await get().reprocessSlot(
								child.id,
								getEffectiveSlotParams(child, cst, null),
								null,
								false
							)
						} catch {
							// ignore child failure
						}
					}
				}
			}

			if (cascade && (item.id === 'player--turnaround' || subId === 'turnaround')) {
				await cascadeTurnaroundDependents(item, subId)
			}
		},

		generateSlot: async (itemId, opts = {}) => {
			const item = WORLD_CATALOG_BY_ID[itemId]
			if (!item) return
			const mode = opts.mode ?? 'fresh'
			const correctionPrompt = opts.correctionPrompt ?? ''
			const subId = opts.subId ?? null
			const guideModeOverride = opts.guideMode ?? null
			const useScaleStageOverride = opts.useScaleStage ?? null
			const forceAi = Boolean(opts.forceAi)

			const busyKey = getSlotKey(item.id, subId)
			setBusy(busyKey, true)
			const studio = useStudioStore.getState()

			try {
				// 1. $0 Recolor variant fast path
				if (item.family === 'recolor_variant' && !forceAi) {
					const st = get().assetStates[item.id]
					if (st?.isRecolorOverridden) {
						updateAssetState(item.id, (c) => ({ ...c, isRecolorOverridden: false }))
					}
					await get().reprocessSlot(item.id, getEffectiveSlotParams(item, st, null), null, true)
					studio.showToast(`Derived $0 OKLab recolor for ${item.label}`, 'success')
					return
				}

				// 2. Composite parent loop (when subId omitted)
				if (item.subSpecs.length > 0 && !subId) {
					for (const sub of item.subSpecs) {
						if (batchCancelFlag && get().batchRunning) break
						await get().generateSlot(item.id, {
							mode,
							correctionPrompt,
							subId: sub.subId,
							guideMode: guideModeOverride,
							useScaleStage: useScaleStageOverride,
							forceAi
						})
					}
					return
				}

				// 3. $0 Procedural idle fast path
				if (defaultProceduralIdle(item, subId) && !forceAi && mode === 'fresh') {
					const anchors = await getTurnaroundRowAnchorsRgba(item, subId, resolveProcessedRgba)
					if (anchors) {
						await get().materializeProceduralIdle(item.id, subId)
						studio.showToast(`Synthesized $0 breathing idle for ${item.label}`, 'success')
						return
					}
				}

				// 4. Transparent passthrough for village--door in blueprint mode
				const slotState = get().assetStates[item.id] ?? createInitialAssetSlotState(item)
				const guideMode = resolveWorldGuideMode(
					item,
					slotState,
					subId,
					get().defaultGuideMode,
					guideModeOverride
				)
				if (
					item.id === 'village--door' &&
					guideMode === 'blueprint' &&
					!forceAi &&
					mode === 'fresh'
				) {
					const empty = makeEmptyRgba(item.width, item.height)
					const dataUrl = encodeRgbaToDataUrl(empty)
					setImages([
						[worldImageKey('processed', item.id), dataUrl],
						[worldOutputKey(item.outputs[0]!), dataUrl]
					])
					setSlotMeta(item, null, {
						hasProcessed: true,
						model: 'passthrough-transparent',
						status: 'generated',
						qa: {
							status: 'ok',
							seamScore: null,
							offPaletteRatio: 0,
							semiTransparentPixels: 0,
							anchorDriftPx: null,
							temporalDriftPx: null,
							turnaroundColorDelta: null,
							frameChurnMax: null,
							notes: ['Transparent door overlay passthrough ($0 — doors baked into buildings).']
						}
					})
					return
				}

				// 5. Verify API Key
				const settings = studio.settings
				const provider = settings.provider
				const key = getEffectiveKey(provider, settings)
				if (!key) {
					studio.showToast(
						'Add your OpenRouter or Gemini API key in Settings before generating sprites.',
						'error'
					)
					return
				}

				const bible = getActiveStyleBible()
				const moodboardRefs = getActiveMoodboardRefs()
				const useScaleStage = item.isOverlay
					? false
					: useScaleStageOverride === null
						? slotState.useScaleStage
						: useScaleStageOverride
				const isNpcWalkOnly =
					item.family === 'npc_sheet' &&
					(subId === 'down' || subId === 'up' || subId === 'side') &&
					guideMode !== 'retexture'
				const isSingleBlade = Boolean(item.singleBladeCross && guideMode !== 'retexture')
				const chromaHex = pickChromaKey(flattenStyleBiblePalette(bible))

				const builtGuide = await buildWorldGuideRgba(
					item,
					subId,
					chromaHex,
					guideMode,
					bible,
					useScaleStage,
					isNpcWalkOnly,
					resolveProcessedRgba,
					get().grassTheme?.grassHex ?? makeFallbackGrassHex(bible)
				)

				if (builtGuide.guide) {
					setImages([
						[worldImageKey('guide', item.id, subId), encodeRgbaToDataUrl(builtGuide.guide)]
					])
				}

				const hasScaleStage = builtGuide.targetRoi !== null
				const prevRawUrl = get().images[worldImageKey('raw', item.id, subId)] ?? null
				const refs = await selectWorldReferences({
					item,
					subId,
					state: slotState,
					allStates: get().assetStates,
					moodboardRefs,
					moodboardAfterHeroes: get().moodboardAfterHeroes,
					guideImg: builtGuide.guide,
					mode,
					prevRawDataUrl: prevRawUrl,
					guideMode,
					hasScaleStage,
					resolveProcessed: resolveProcessedRgba
				})

				const prompt = composeWorldPrompt({
					item,
					subId,
					bible,
					worldLore: get().worldLore,
					chromaHex,
					mode,
					guideMode,
					correctionPrompt,
					customNote: slotState.customPromptNote,
					hasGuideImg: builtGuide.guide !== null,
					hasScaleStage,
					npcWalkOnly: isNpcWalkOnly
				})

				const callAi = async (activePrompt: string) => {
					const stSettings = useStudioStore.getState().settings
					const res = await runNanoBanana(
						{
							action: mode === 'edit' ? 'edit' : 'generate',
							prompt: activePrompt,
							resolution: '1K',
							aspectRatio: builtGuide.aspectRatio as never,
							transparent: false,
							effort: stSettings.defaultEffort,
							webSearch: false,
							sourceImageDataUrl: mode === 'edit' ? (prevRawUrl ?? undefined) : undefined,
							references: refs
						},
						stSettings
					)
					recordStudioUsage(mode === 'edit' ? 'edit' : 'generate', res)
					return res
				}

				const commitAttempt = async (rawDataUrl: string, usedPrompt: string, modelUsed: string) => {
					const rawKey = worldImageKey('raw', item.id, subId)
					const prevKey = worldImageKey('prevRaw', item.id, subId)
					const existingRaw = get().images[rawKey]
					const updates: Array<readonly [string, string]> = [[rawKey, rawDataUrl]]
					let hasPrev = Boolean(get().images[prevKey])
					if (existingRaw) {
						updates.push([prevKey, existingRaw])
						hasPrev = true
					}
					setImages(updates)

					const stCur = get().assetStates[item.id]
					const params = getEffectiveSlotParams(item, stCur, subId)
					setSlotMeta(item, subId, {
						params,
						hasRaw: true,
						hasPrevRaw: hasPrev,
						hasGuide: builtGuide.guide !== null,
						model: modelUsed,
						chromaKey: chromaHex,
						guideTargetRoi: builtGuide.targetRoi,
						stageLogicalSize: builtGuide.stageLogicalSize,
						clearTargetRoi: builtGuide.targetRoi === null,
						fenceRing: item.family === 'terrain_fence' && guideMode === 'blueprint',
						singleBlade: item.singleBladeCross ? isSingleBlade : undefined,
						npcWalkOnly:
							item.family === 'npc_sheet' &&
							(subId === 'down' || subId === 'up' || subId === 'side')
								? isNpcWalkOnly
								: undefined,
						isRecolorOverridden: item.family === 'recolor_variant' && forceAi ? true : undefined,
						isIdleOverridden: defaultProceduralIdle(item, subId) && forceAi ? true : undefined,
						lastPrompt: usedPrompt
					})
					await get().reprocessSlot(item.id, params, subId, true)
					return getSlotQa(get().assetStates[item.id], subId)
				}

				const res1 = await callAi(prompt)
				const img1 = res1.images[0]!.dataUrl
				const qa1 = await commitAttempt(img1, prompt, res1.modelUsed)

				// 6. Deterministic QA Auto-Retry Loop (up to 2 retries on animations/overlays/turnarounds, 1 elsewhere)
				const maxRetries =
					item.isOverlay ||
					item.family === 'char_turnaround' ||
					item.family === 'player_strip' ||
					item.family === 'npc_sheet' ||
					item.family === 'animal_sheet'
						? 2
						: 1

				let bestUrl = img1
				let bestQa = qa1
				let bestPrompt = prompt
				let lastUrl = img1
				let runnerUpUrl: string | null = null
				let curQa = qa1

				for (let attempt = 0; attempt < maxRetries; attempt++) {
					const retryReason = get().autoRetryQa && mode === 'fresh' ? qaNeedsRetry(curQa) : null
					if (!retryReason) break
					const retryPrompt = `${prompt}\n\nCRITICAL AUTOMATIC QA CORRECTION (previous attempt failed checks): ${retryReason}`
					try {
						const retryRes = await callAi(retryPrompt)
						const retryUrl = retryRes.images[0]!.dataUrl
						const candQa = await commitAttempt(retryUrl, retryPrompt, retryRes.modelUsed)
						if (isQaBetter(candQa, bestQa)) {
							runnerUpUrl = bestUrl
							bestUrl = retryUrl
							bestQa = candQa
							bestPrompt = retryPrompt
						} else {
							runnerUpUrl = retryUrl
						}
						curQa = candQa
						lastUrl = retryUrl
					} catch {
						break
					}
				}

				// Restore best attempt if a later retry scored lower
				if (bestUrl !== lastUrl) {
					const updates: Array<readonly [string, string]> = [
						[worldImageKey('raw', item.id, subId), bestUrl]
					]
					if (runnerUpUrl) updates.push([worldImageKey('prevRaw', item.id, subId), runnerUpUrl])
					setImages(updates)
					const stBest = get().assetStates[item.id]
					const paramsBest = getEffectiveSlotParams(item, stBest, subId)
					setSlotMeta(item, subId, { lastPrompt: bestPrompt })
					await get().reprocessSlot(item.id, paramsBest, subId, true)
				}
			} catch (err) {
				studio.showToast(
					err instanceof Error ? err.message : `Failed generating ${item.label}`,
					'error'
				)
			} finally {
				setBusy(busyKey, false)
			}
		},

		runBatch: async (itemIds) => {
			if (get().batchRunning || itemIds.length === 0) return
			const studio = useStudioStore.getState()
			const key = getEffectiveKey(studio.settings.provider, studio.settings)
			if (!key) {
				studio.showToast('Add your OpenRouter or Gemini API key in Settings first.', 'error')
				return
			}

			batchCancelFlag = false
			const items = itemIds
				.map((id) => WORLD_CATALOG_BY_ID[id])
				.filter((it): it is CatalogItem => Boolean(it))

			// Exact 3-tier execution from sprite_creator:
			// Tier 0: Hero Anchors sequentially (each feeds the next!)
			// Tier 1: Parallel N-worker pool for independent assets
			// Tier 2: $0 Recolor variants sequentially
			const heroOrder = new Map(WORLD_HERO_ITEMS.map((h, i) => [h.id, i]))
			const tier0 = items
				.filter((it) => it.isHero)
				.sort((a, b) => (heroOrder.get(a.id) ?? 99) - (heroOrder.get(b.id) ?? 99))
			const tier1 = items.filter((it) => !it.isHero && it.family !== 'recolor_variant')
			const tier2 = items.filter((it) => it.family === 'recolor_variant')

			const total = tier0.length + tier1.length + tier2.length
			let done = 0
			let failed = 0
			set({
				batchRunning: true,
				batchLabel: `Generating ${total} assets…`,
				batchProgress: { done: 0, total }
			})

			try {
				for (const item of tier0) {
					if (batchCancelFlag) break
					set({ batchLabel: `Hero Anchor: ${item.label}` })
					try {
						await get().generateSlot(item.id, { mode: 'fresh' })
					} catch {
						failed++
					}
					done++
					set({ batchProgress: { done, total } })
				}

				if (!batchCancelFlag && tier1.length > 0) {
					const concurrency = Math.max(1, Math.min(4, get().batchConcurrency))
					let cursor = 0
					const worker = async () => {
						while (!batchCancelFlag) {
							const idx = cursor++
							if (idx >= tier1.length) return
							const item = tier1[idx]!
							set({ batchLabel: `Forging: ${item.label}` })
							try {
								await get().generateSlot(item.id, { mode: 'fresh' })
							} catch {
								failed++
							}
							done++
							set({ batchProgress: { done, total } })
						}
					}
					await Promise.all(
						Array.from({ length: Math.min(concurrency, tier1.length) }, () => worker())
					)
				}

				for (const item of tier2) {
					if (batchCancelFlag) break
					set({ batchLabel: `$0 Recolor: ${item.label}` })
					try {
						await get().generateSlot(item.id, { mode: 'fresh' })
					} catch {
						failed++
					}
					done++
					set({ batchProgress: { done, total } })
				}

				if (batchCancelFlag) {
					studio.showToast(`Batch stopped (${done}/${total} processed).`, 'info')
				} else if (failed > 0) {
					studio.showToast(
						`Batch complete: ${done - failed}/${total} succeeded, ${failed} failed.`,
						'error'
					)
				} else {
					studio.showToast(`Batch forged ${done} Sunmill assets.`, 'success')
				}
			} finally {
				batchCancelFlag = false
				set({ batchRunning: false, batchLabel: null, batchProgress: null })
			}
		},

		stopBatch: () => {
			batchCancelFlag = true
			set({ batchLabel: 'Stopping after current call…' })
		},

		generatePropAtlas: async (presetKey) => {
			if (get().batchRunning) return
			const studio = useStudioStore.getState()
			const key = getEffectiveKey(studio.settings.provider, studio.settings)
			if (!key) {
				studio.showToast('Add your OpenRouter or Gemini API key in Settings first.', 'error')
				return
			}

			const presetIds = WORLD_PROP_ATLAS_PRESETS[presetKey]
			const presetLabel = presetKey === 'nature_small' ? 'Nature Props' : 'Village Props'
			set({
				batchRunning: true,
				batchLabel: `1-Call Atlas: ${presetLabel} (${presetIds.length} props)…`,
				batchProgress: { done: 0, total: presetIds.length }
			})

			try {
				const bible = getActiveStyleBible()
				const plan = await buildWorldPropAtlasPlan({
					itemIds: presetIds,
					bible,
					worldLore: get().worldLore,
					allStates: get().assetStates,
					resolveProcessed: resolveProcessedRgba
				})

				const refs: ReferenceSlot[] = []
				for (const hid of ['structures--cabin', 'props--tree-oak', 'player--turnaround']) {
					const hst = get().assetStates[hid]
					if (!hst?.approved && !hst?.pinnedAnchor) continue
					const hp = await resolveProcessedRgba(hid, null)
					if (hp) {
						refs.push({
							id: `atlas_hero_${hid}`,
							label: `APPROVED HERO STYLE ANCHOR (${hid})`,
							role: 'style',
							dataUrl: encodeRgbaToDataUrl(hp),
							enabled: true
						})
					}
				}
				refs.push({
					id: 'atlas_guide',
					label:
						'CO-SCALED PROP ATLAS BLUEPRINT — paint each prop strictly inside its dashed box on pure flat chroma-key',
					role: 'layout',
					dataUrl: encodeRgbaToDataUrl(plan.guide),
					enabled: true
				})

				const stSettings = useStudioStore.getState().settings
				const res = await runNanoBanana(
					{
						action: 'generate',
						prompt: plan.prompt,
						resolution: '1K',
						aspectRatio: plan.aspectRatio as never,
						transparent: false,
						effort: stSettings.defaultEffort,
						webSearch: false,
						references: refs
					},
					stSettings
				)
				recordStudioUsage('generate', res)

				const atlasImg = await decodeDataUrlToRgba(res.images[0]!.dataUrl)
				const roiImg = plan.targetRoi
					? extractContextTargetRgba(
							atlasImg,
							plan.targetRoi,
							plan.chromaHex,
							plan.stageLogicalSize,
							true
						)
					: atlasImg

				const { xCuts, yCuts } = computeSmartGridCuts(
					roiImg,
					hexToRgb(plan.chromaHex),
					plan.cols,
					plan.rows,
					plan.cellW,
					plan.cellH,
					plan.padG,
					0.16
				)
				let done = 0
				for (let idx = 0; idx < plan.items.length; idx++) {
					const propItem = plan.items[idx]!
					const r = Math.floor(idx / plan.cols)
					const c = idx % plan.cols
					const cx0 = xCuts[c] ?? Math.floor((c * roiImg.width) / plan.cols)
					const cx1 = xCuts[c + 1] ?? Math.floor(((c + 1) * roiImg.width) / plan.cols)
					const cy0 = yCuts[r] ?? Math.floor((r * roiImg.height) / plan.rows)
					const cy1 = yCuts[r + 1] ?? Math.floor(((r + 1) * roiImg.height) / plan.rows)
					const cellBuf = cropRgbaRect(
						roiImg,
						cx0,
						cy0,
						Math.max(cx0 + 1, cx1),
						Math.max(cy0 + 1, cy1)
					)
					const cellUrl = encodeRgbaToDataUrl(cellBuf)
					const rawKey = worldImageKey('raw', propItem.id)
					const prevKey = worldImageKey('prevRaw', propItem.id)
					const updates: Array<readonly [string, string]> = [[rawKey, cellUrl]]
					const oldRaw = get().images[rawKey]
					if (oldRaw) updates.push([prevKey, oldRaw])
					setImages(updates)

					const pst = get().assetStates[propItem.id]
					const params = getEffectiveSlotParams(propItem, pst, null)
					setSlotMeta(propItem, null, {
						params,
						hasRaw: true,
						hasPrevRaw: Boolean(oldRaw || get().images[prevKey]),
						hasGuide: false,
						model: `${res.modelUsed}:atlas`,
						chromaKey: plan.chromaHex,
						clearTargetRoi: true,
						lastPrompt: plan.prompt
					})
					await get().reprocessSlot(propItem.id, params, null, false)
					done++
					set({ batchProgress: { done, total: plan.items.length } })
				}
				studio.showToast(`Forged ${done} props in 1 API call (${presetLabel})!`, 'success')
			} catch (err) {
				studio.showToast(
					err instanceof Error ? err.message : 'Prop Atlas generation failed.',
					'error'
				)
			} finally {
				set({ batchRunning: false, batchLabel: null, batchProgress: null })
			}
		},

		reprocessAllReady: async () => {
			if (get().reprocessingAll) return
			set({ reprocessingAll: true })
			let count = 0
			try {
				// First pass: regular items & composite sub-parts with cached raw
				for (const item of WORLD_CATALOG) {
					if (item.family === 'recolor_variant') continue
					const st = get().assetStates[item.id]
					if (item.subSpecs.length > 0) {
						let anySub = false
						for (const sub of item.subSpecs) {
							if (get().images[worldImageKey('raw', item.id, sub.subId)]) {
								const p = getEffectiveSlotParams(item, st, sub.subId)
								try {
									await get().reprocessSlot(item.id, p, sub.subId, true)
									anySub = true
								} catch {
									// ignore
								}
							}
						}
						if (anySub) count++
					} else if (get().images[worldImageKey('raw', item.id)]) {
						const p = getEffectiveSlotParams(item, st, null)
						try {
							await get().reprocessSlot(item.id, p, null, true)
							count++
						} catch {
							// ignore
						}
					}
				}
				useStudioStore
					.getState()
					.showToast(`Reprocessed ${count} assets with current Style Bible ($0).`, 'success')
			} finally {
				set({ reprocessingAll: false })
			}
		},

		uploadManualPng: async (itemId, dataUrl, subId = null) => {
			const item = WORLD_CATALOG_BY_ID[itemId]
			if (!item) return
			const decoded = await decodeDataUrlToRgba(dataUrl)
			const sub = getSubSpec(item, subId)
			const targetW = sub ? sub.cols * sub.cellW : item.width
			const targetH = sub ? sub.rows * sub.cellH : item.height

			// If exact 1:1 native dimensions, accept directly as manual pixel-art edit!
			if (decoded.width === targetW && decoded.height === targetH) {
				const updates: Array<readonly [string, string]> = [
					[worldImageKey('processed', item.id, subId), dataUrl]
				]
				if (!subId && item.outputs.length === 1) {
					updates.push([worldOutputKey(item.outputs[0]!), dataUrl])
				}
				setImages(updates)
				const bible = getActiveStyleBible()
				const src = await getWorldSourceRgba(item, subId)
				const qa = evaluateSpriteQaRgba(decoded, src, bible, { alphaMode: item.alphaMode })
				setSlotMeta(item, subId, {
					qa,
					hasProcessed: true,
					model: 'manual-edit',
					status: subId ? undefined : 'manual'
				})
				if (subId) {
					await get().materializeCompositeParent(item.id)
				}
				if (item.id === 'player--turnaround' || subId === 'turnaround') {
					await cascadeTurnaroundDependents(item, subId)
				}
				useStudioStore
					.getState()
					.showToast(`Imported exact ${targetW}×${targetH} PNG into ${item.label}.`, 'success')
				return
			}

			// Otherwise store as raw and run pixel post-pipeline to downsample cleanly to target dimensions
			const rawKey = worldImageKey('raw', item.id, subId)
			const prevKey = worldImageKey('prevRaw', item.id, subId)
			const updates: Array<readonly [string, string]> = [[rawKey, dataUrl]]
			const oldRaw = get().images[rawKey]
			if (oldRaw) updates.push([prevKey, oldRaw])
			setImages(updates)
			const st = get().assetStates[item.id]
			const params = getEffectiveSlotParams(item, st, subId)
			setSlotMeta(item, subId, {
				params,
				hasRaw: true,
				hasPrevRaw: Boolean(oldRaw || get().images[prevKey]),
				model: 'manual-upload',
				clearTargetRoi: true
			})
			await get().reprocessSlot(item.id, params, subId, true)
			useStudioStore
				.getState()
				.showToast(
					`Imported ${decoded.width}×${decoded.height} image → pixel-fitted to ${targetW}×${targetH} (${item.label}).`,
					'success'
				)
		},

		revertRaw: async (itemId, subId = null) => {
			const item = WORLD_CATALOG_BY_ID[itemId]
			if (!item) return
			const rawKey = worldImageKey('raw', item.id, subId)
			const prevKey = worldImageKey('prevRaw', item.id, subId)
			const prevUrl = get().images[prevKey]
			if (!prevUrl) return
			const curUrl = get().images[rawKey]
			const updates: Array<readonly [string, string]> = [[rawKey, prevUrl]]
			if (curUrl) updates.push([prevKey, curUrl])
			setImages(updates)
			const params = getEffectiveSlotParams(item, get().assetStates[item.id], subId)
			await get().reprocessSlot(item.id, params, subId, true)
			useStudioStore.getState().showToast(`Reverted ${item.label} to previous render.`, 'info')
		},

		exportPackZip: async (includeFallback = true) => {
			const studio = useStudioStore.getState()
			const outputsByRelPath: Record<string, Uint8Array> = {}
			const fallbackByRelPath: Record<string, Uint8Array> = {}

			for (const rel of ASSET_KEYS) {
				const relPng = rel.endsWith('.png') ? rel : `${rel}.png`
				const dataUrl = get().images[worldOutputKey(relPng)] ?? get().images[worldOutputKey(rel)]
				if (dataUrl) {
					const bytes = dataUrlToBytes(dataUrl)
					if (bytes) {
						outputsByRelPath[relPng] = bytes
						continue
					}
				}
				if (includeFallback) {
					try {
						const resp = await fetch(getTemplateAssetUrl(relPng))
						if (resp.ok) {
							fallbackByRelPath[relPng] = new Uint8Array(await resp.arrayBuffer())
						}
					} catch {
						// skip unreachable fallback
					}
				}
			}

			const { zipBytes, fileCount } = buildCloverpatchPackZip({
				packName: get().packName,
				worldLore: get().worldLore,
				styleBible: getActiveStyleBible(),
				grassTheme: get().grassTheme,
				assetStates: get().assetStates,
				outputsByRelPath,
				fallbackByRelPath,
				includeFallback
			})

			const safeName = (get().packName.trim() || 'sunmill-pack')
				.toLowerCase()
				.replace(/[^a-z0-9-_]+/g, '-')
			await saveBinaryFile({
				filename: `${safeName}.zip`,
				bytes: zipBytes,
				description: 'Sunmill Sprite Pack ZIP',
				mime: 'application/zip',
				extensions: ['zip']
			})
			studio.showToast(`Exported ${safeName}.zip (${fileCount} PNGs + pack.json).`, 'success')
		},

		openSlotOnCanvas: async (itemId, subId = null, opts = {}) => {
			const item = WORLD_CATALOG_BY_ID[itemId]
			if (!item) return
			const linkId = encodeForgeLinkId(item.id, subId)
			const sub = getSubSpec(item, subId)
			const label = sub ? `${item.label} · ${sub.label}` : item.label

			// Resolve current generated processed PNG or fall back to crisp template source
			let dataUrl = get().images[worldImageKey('processed', item.id, subId)] ?? null
			let width = sub ? (sub.cellW > 0 ? sub.cols * sub.cellW : sub.width) : item.width
			let height = sub ? (sub.cellH > 0 ? sub.rows * sub.cellH : sub.height) : item.height

			if (!dataUrl) {
				const srcBuf = await getWorldSourceRgba(item, subId)
				dataUrl = encodeRgbaToDataUrl(srcBuf)
				width = srcBuf.width
				height = srcBuf.height
			} else {
				const decoded = await decodeDataUrlToRgba(dataUrl)
				width = decoded.width
				height = decoded.height
			}

			const rawUrl = get().images[worldImageKey('raw', item.id, subId)] ?? dataUrl
			const slotState = get().assetStates[item.id]
			const slotParams = getEffectiveSlotParams(item, slotState, subId)
			const canvasParams: PixelPostProcessParams = {
				targetW: width,
				targetH: height,
				cols: sub?.cols ?? 1,
				rows: sub?.rows ?? 1,
				removeBg: sub ? sub.hasTransparentBg : item.family !== 'terrain_meadow',
				bgTolerance: slotParams.bgTolerance,
				alphaMode: slotParams.alphaMode,
				defringeStrength: slotParams.defringeStrength,
				autoGridAlign: slotParams.autoPhase,
				smartGridCuts: true,
				alignFrames: slotParams.autoAlignAnchor,
				framePadding: 0,
				downsampleMethod: slotParams.scaleMethod,
				cleanOrphans: slotParams.despeckle,
				cleanClusters: slotParams.clusterClean > 0,
				quantize: slotParams.paletteLock,
				ditherMode: slotParams.ditherMode,
				outlineMode:
					slotParams.outlineOverride === 'none'
						? 'none'
						: slotParams.outlineOverride === 'pure_black'
							? 'pure_black'
							: 'tinted_dark',
				outlineColor: '#221a18',
				groundShadow: slotParams.addShadow,
				shadowOpacity: slotParams.shadowOpacity,
				seamlessTile: sub?.kind === 'tile_seamless',
				tileBlendWidth: slotParams.seamlessBlend
			}
			const pixelSpec: LayerPixelSpec = {
				rawSrcDataUrl: rawUrl,
				chromaKeyHex: slotState?.chromaKey ?? '#ff00ff',
				spriteForgeCardId: linkId,
				frameW: sub?.cellW ?? item.frameW ?? width,
				frameH: sub?.cellH ?? item.frameH ?? height,
				anchorX: item.anchorX ?? Math.floor(width * 0.5),
				anchorY: item.anchorY ?? Math.max(1, height - 2),
				previewMode:
					sub?.kind === 'tile_seamless'
						? 'tile'
						: (sub?.cols ?? item.frameCount ?? 1) > 1
							? 'strip'
							: 'static',
				previewFps: 6,
				params: canvasParams
			}

			const prevSession = get().spriteEditSession
			const studioBefore = useStudioStore.getState()
			const currentActiveDoc = getActiveDocument(studioBefore)
			const returnDocId =
				prevSession && studioBefore.documents.some((d) => d.id === prevSession.returnDocId)
					? prevSession.returnDocId
					: currentActiveDoc.id
			const inheritedStyleBible =
				studioBefore.documents.find((d) => d.id === returnDocId)?.styleBible ??
				currentActiveDoc.styleBible ??
				DEFAULT_COZY_16_STYLE_BIBLE
			const returnForgeTab = prevSession?.returnForgeTab ?? get().activeTab

			const { doc: spriteDoc, layerId: spriteLayerId } = createIsolatedSpriteDocument({
				label,
				width,
				height,
				dataUrl,
				pixelSpec,
				styleBible: inheritedStyleBible
			})

			const session: SpriteEditSession = {
				docId: spriteDoc.id,
				layerId: spriteLayerId,
				itemId: item.id,
				subId,
				label,
				width,
				height,
				returnDocId,
				returnWorkspaceMode: 'generate',
				returnGenerateStageMode: 'pixel',
				returnForgeTab,
				mode: opts.switchToCompose ? 'relight' : 'paint'
			}
			set({ spriteEditSession: session })

			if (prevSession) clearDocFileHandle(prevSession.docId)
			useStudioStore.setState((cur) => {
				const nextDocs = applyOpenSpriteEditDoc(cur.documents, prevSession, spriteDoc)
				return {
					documents: nextDocs,
					activeDocId: spriteDoc.id,
					viewportLayout: syncLayoutWithDocuments(
						cur.viewportLayout,
						nextDocs.map((d) => d.id),
						spriteDoc.id
					),
					selectedLayerIds: [spriteLayerId],
					selectedVectorTargets: [],
					vectorIsolation: null,
					selectedLightId: spriteDoc.relight.lights[0]?.id ?? null,
					cropRect: null,
					workspaceMode: opts.switchToCompose ? 'compose' : 'generate',
					generateStageMode: 'canvas',
					activeTool: opts.switchToCompose ? 'select' : 'pixel-pencil',
					pixelGridVisible: !opts.switchToCompose ? true : cur.pixelGridVisible,
					inspectorTab: opts.switchToCompose ? 'relight' : cur.inspectorTab,
					fitRequestSeq: cur.fitRequestSeq + 1,
					toast: {
						id: Date.now(),
						message: opts.switchToCompose
							? `Relighting "${label}" (${width}×${height}) — Validate to apply or Discard`
							: `Editing "${label}" (${width}×${height}) — Validate to apply or Discard`,
						tone: 'info'
					}
				}
			})
		},

		commitSpriteEditSession: async (compositedDataUrl = null) => {
			const session = get().spriteEditSession
			if (!session) return
			const item = WORLD_CATALOG_BY_ID[session.itemId]
			const studioState = useStudioStore.getState()
			const spriteDoc = studioState.documents.find((d) => d.id === session.docId)

			// Close isolated session cleanly first so subscription never double-fires
			set({ spriteEditSession: null })

			let finalDataUrl: string | null = compositedDataUrl
			if (!finalDataUrl && spriteDoc) {
				const sole = spriteDoc.layers.length === 1 ? spriteDoc.layers[0] : null
				const isPureSingleRaster = Boolean(
					sole &&
					sole.kind === 'raster' &&
					sole.visible &&
					sole.srcDataUrl &&
					sole.opacity >= 0.999 &&
					sole.scaleX === 1 &&
					sole.scaleY === 1 &&
					sole.rotation === 0 &&
					!sole.maskDataUrl &&
					!sole.effects &&
					(!sole.filters || sole.filters.length === 0) &&
					!spriteDoc.relight.enabled &&
					!spriteDoc.postFx
				)
				if (isPureSingleRaster && sole?.srcDataUrl) {
					if (
						sole.x === 0 &&
						sole.y === 0 &&
						sole.width === session.width &&
						sole.height === session.height
					) {
						finalDataUrl = sole.srcDataUrl
					} else {
						// Layer was moved or auto-expanded beyond sprite bounds — clip back to exact WxH canvas
						const srcBuf = await decodeDataUrlToRgba(sole.srcDataUrl)
						const clipped = makeEmptyRgba(session.width, session.height)
						blitOverRgba(clipped, srcBuf, Math.round(sole.x), Math.round(sole.y))
						finalDataUrl = encodeRgbaToDataUrl(clipped)
					}
				} else {
					const comp = getActiveCompositor()
					if (comp) {
						try {
							finalDataUrl = await comp.exportCanvasDataUrl(spriteDoc, false)
						} catch {
							// Fall back to visible base layer below
						}
					}
					if (!finalDataUrl) {
						const fallbackLayer =
							spriteDoc.layers.find((l) => l.id === session.layerId && l.srcDataUrl) ??
							spriteDoc.layers.find((l) => l.visible && l.srcDataUrl)
						if (fallbackLayer?.srcDataUrl) {
							const srcBuf = await decodeDataUrlToRgba(fallbackLayer.srcDataUrl)
							const clipped = makeEmptyRgba(session.width, session.height)
							blitOverRgba(
								clipped,
								srcBuf,
								Math.round(fallbackLayer.x),
								Math.round(fallbackLayer.y)
							)
							finalDataUrl = encodeRgbaToDataUrl(clipped)
						}
					}
				}
			}

			if (item && finalDataUrl) {
				const linkId = encodeForgeLinkId(item.id, session.subId)
				await get().syncCanvasLayerToForge(linkId, finalDataUrl)
			}

			// Close only the ephemeral sprite document and restore user's original document & Sprite Forge view
			clearDocFileHandle(session.docId)
			useStudioStore.setState((cur) => {
				const { documents: nextDocs, restoredDoc } = applyCloseSpriteEditDoc(cur.documents, session)
				return {
					documents: nextDocs,
					activeDocId: restoredDoc.id,
					viewportLayout: syncLayoutWithDocuments(
						cur.viewportLayout,
						nextDocs.map((d) => d.id),
						restoredDoc.id
					),
					selectedLayerIds: restoredDoc.selectedLayerId ? [restoredDoc.selectedLayerId] : [],
					selectedVectorTargets: [],
					vectorIsolation: null,
					selectedLightId: restoredDoc.relight.lights[0]?.id ?? null,
					cropRect: null,
					workspaceMode: 'generate',
					generateStageMode: 'pixel',
					fitRequestSeq: cur.fitRequestSeq + 1,
					toast: {
						id: Date.now(),
						message: `Validated edits to "${session.label}"`,
						tone: 'success'
					}
				}
			})
			set({
				activeTab: session.returnForgeTab,
				selectedAssetId: session.itemId,
				selectedSubId: session.subId
			})
		},

		discardSpriteEditSession: () => {
			const session = get().spriteEditSession
			if (!session) return
			set({ spriteEditSession: null })
			clearDocFileHandle(session.docId)
			useStudioStore.setState((cur) => {
				const { documents: nextDocs, restoredDoc } = applyCloseSpriteEditDoc(cur.documents, session)
				return {
					documents: nextDocs,
					activeDocId: restoredDoc.id,
					viewportLayout: syncLayoutWithDocuments(
						cur.viewportLayout,
						nextDocs.map((d) => d.id),
						restoredDoc.id
					),
					selectedLayerIds: restoredDoc.selectedLayerId ? [restoredDoc.selectedLayerId] : [],
					selectedVectorTargets: [],
					vectorIsolation: null,
					selectedLightId: restoredDoc.relight.lights[0]?.id ?? null,
					cropRect: null,
					workspaceMode: 'generate',
					generateStageMode: 'pixel',
					fitRequestSeq: cur.fitRequestSeq + 1,
					toast: {
						id: Date.now(),
						message: `Discarded edits to "${session.label}"`,
						tone: 'info'
					}
				}
			})
			set({
				activeTab: session.returnForgeTab,
				selectedAssetId: session.itemId,
				selectedSubId: session.subId
			})
		},

		sendStudioLayerToForge: async (layerId) => {
			const studio = useStudioStore.getState()
			const doc = getActiveDocument(studio)
			const session = get().spriteEditSession
			if (session && doc.id === session.docId) {
				await get().commitSpriteEditSession()
				return
			}
			const layer = doc.layers.find((l) => l.id === layerId)
			if (!layer?.srcDataUrl) return

			const linked = layer.pixelSpec?.spriteForgeCardId
			if (linked) {
				const { itemId, subId } = decodeForgeLinkId(linked)
				if (WORLD_CATALOG_BY_ID[itemId]) {
					await get().syncCanvasLayerToForge(linked, layer.srcDataUrl)
					set({ selectedAssetId: itemId, selectedSubId: subId, activeTab: 'catalog' })
					studio.setWorkspaceMode('generate')
					studio.setGenerateStageMode('pixel')
					studio.showToast(`Synced "${layer.name}" to Sprite Forge.`, 'success')
					return
				}
			}

			const targetId = get().selectedAssetId ?? 'props--crate'
			const targetSub = get().selectedAssetId ? get().selectedSubId : null
			await get().uploadManualPng(targetId, layer.srcDataUrl, targetSub)
			set({ selectedAssetId: targetId, selectedSubId: targetSub, activeTab: 'catalog' })
			studio.setWorkspaceMode('generate')
			studio.setGenerateStageMode('pixel')
		},

		syncCanvasLayerToForge: async (linkId, dataUrl) => {
			const { itemId, subId } = decodeForgeLinkId(linkId)
			const item = WORLD_CATALOG_BY_ID[itemId]
			if (!item) return
			const procKey = worldImageKey('processed', item.id, subId)
			if (get().images[procKey] === dataUrl) return

			const updates: Array<readonly [string, string]> = [[procKey, dataUrl]]
			let decodedBuf: RgbaBuffer | null = null
			try {
				decodedBuf = await decodeDataUrlToRgba(dataUrl)
			} catch {
				decodedBuf = null
			}

			if (!subId && item.outputs.length === 1) {
				updates.push([worldOutputKey(item.outputs[0]!), dataUrl])
			} else if (!subId && item.family === 'vfx_strip' && item.outputs.length > 1 && decodedBuf) {
				const fw = Math.max(1, Math.floor(decodedBuf.width / item.outputs.length))
				for (let idx = 0; idx < item.outputs.length; idx++) {
					const frameBuf = cropRgbaRect(
						decodedBuf,
						idx * fw,
						0,
						Math.min(decodedBuf.width, (idx + 1) * fw),
						decodedBuf.height
					)
					updates.push([worldOutputKey(item.outputs[idx]!), encodeRgbaToDataUrl(frameBuf)])
				}
			}

			setImages(updates)

			let qa: WorldQAReport | undefined
			if (decodedBuf) {
				try {
					const bible = getActiveStyleBible()
					const srcForQa = await getWorldSourceRgba(item, subId).catch(() => null)
					const effParams = getEffectiveSlotParams(item, get().assetStates[item.id], subId)
					qa = evaluateSpriteQaRgba(decodedBuf, srcForQa, bible, {
						alphaMode: item.alphaMode ?? 'binary',
						hasProceduralShadow: Boolean(effParams.addShadow || item.defaultShadow)
					})
				} catch {
					qa = undefined
				}
			}

			setSlotMeta(item, subId, {
				hasProcessed: true,
				model: 'manual-edit',
				status: subId ? undefined : 'manual',
				...(qa ? { qa } : {})
			})
			if (subId) {
				await get().materializeCompositeParent(item.id)
			}
			if (item.id === 'player--turnaround' || subId === 'turnaround') {
				await cascadeTurnaroundDependents(item, subId)
			}
			if (!subId && WORLD_RECOLOR_CHILDREN[item.id]) {
				for (const child of WORLD_RECOLOR_CHILDREN[item.id]!) {
					const cst = get().assetStates[child.id]
					if (!cst?.isRecolorOverridden) {
						try {
							await get().reprocessSlot(
								child.id,
								getEffectiveSlotParams(child, cst, null),
								null,
								false
							)
						} catch {
							// ignore child derivation error
						}
					}
				}
			}
		}
	}
})

// Auto-hydrate on browser boot + clean session lifecycle / legacy non-session layer sync
if (typeof window !== 'undefined') {
	void useSpriteWorldStore.getState().hydrateFromStorage()

	const lastSyncedByLayer = new Map<string, string>()
	useStudioStore.subscribe((state) => {
		const forgeState = useSpriteWorldStore.getState()
		const session = forgeState.spriteEditSession

		// If the user closed the ephemeral Sprite Edit tab via ×, clear session cleanly without mutating Forge
		if (session && !state.documents.some((d) => d.id === session.docId)) {
			useSpriteWorldStore.setState({ spriteEditSession: null })
		}

		const doc = getActiveDocument(state)
		// Isolated Sprite Edit sessions are strictly transactional (Validate / Discard) — never auto-overwrite!
		if (session && doc.id === session.docId) return

		for (const layer of doc.layers) {
			const linkId = layer.pixelSpec?.spriteForgeCardId
			if (!linkId || !layer.srcDataUrl) continue
			if (lastSyncedByLayer.get(layer.id) === layer.srcDataUrl) continue
			lastSyncedByLayer.set(layer.id, layer.srcDataUrl)
			const { itemId, subId } = decodeForgeLinkId(linkId)
			if (!WORLD_CATALOG_BY_ID[itemId]) continue
			const curProc =
				useSpriteWorldStore.getState().images[worldImageKey('processed', itemId, subId)]
			if (curProc !== layer.srcDataUrl) {
				void useSpriteWorldStore.getState().syncCanvasLayerToForge(linkId, layer.srcDataUrl)
			}
		}
	})
}

// Vite HMR preservation
if (import.meta.hot) {
	import.meta.hot.dispose(() => {
		const cur = useSpriteWorldStore.getState()
		if (cur.hydrated) {
			void saveWorldMetaToIdb(serializeWorldMeta(cur))
		}
	})
}
