import { create } from 'zustand'
import { AiClientError, getEffectiveKey, runNanoBanana } from '../lib/aiClient'
import { requestStudioConfirm } from '../lib/confirmDialog'
import { DEFAULT_ADJUSTMENTS } from '../lib/demoProjects'
import {
	buildDomainGuidedPrompt,
	DOMAIN_PROFILES,
	type SpriteBlueprintPromptMode
} from '../lib/domainProfiles'
import { makeId } from '../lib/id'
import { nextDerivedLayerName } from '../lib/layerNaming'
import { flattenStyleBiblePalette, pickChromaKey } from '../lib/oklabPalette'
import {
	decodeDataUrlToRgba,
	encodeRgbaToDataUrl,
	processCellGridRgba,
	synthesizeIdleBreathingStripRgba,
	type RgbaBuffer
} from '../lib/pixelPipeline'
import { saveBinaryFile } from '../lib/platform'
import { formatUsd } from '../lib/pricing'
import {
	packCombinedTerrainAtlasRgba,
	processTerrainAutotileRgba,
	type CombinedAtlasInputTerrain
} from '../lib/spriteAutotile'
import {
	buildCoScaledGridBlueprintRgba,
	buildCoScaledSingleBlueprintRgba,
	buildGrassRimAutotileGuideRgba,
	extractBlueprintTargetRoiRgba,
	sliceAtlasGridCellsRgba,
	type CoScaledBlueprintResult
} from '../lib/spriteBlueprint'
import {
	analyzeImportedSpriteDimensions,
	buildCardsFromTemplate,
	buildSpritePackZip,
	createDefaultWorldPreviewMap,
	createSpriteCardFromPreset,
	decodeBase64DataUrlBytes,
	getPresetById,
	slugifySpriteName,
	syncSpriteCardsFromCanvasLayers,
	type BuildSpritePackZipOptions,
	type SpriteCardCategory,
	type SpriteCardStatus,
	type SpriteForgeCard,
	type SpriteForgeTab,
	type SpritePackTemplate,
	type SpriteTerrainRole,
	type WorldPreviewMapState
} from '../lib/spriteForge'
import {
	hydrateSpriteForgePack,
	loadSpriteForgePackFromIdb,
	saveSpriteForgePackToIdb,
	serializeSpriteForgePack,
	type SpriteForgePersistedPack
} from '../lib/spriteForgePersistence'
import { deriveOklabRecolorVariantRgba } from '../lib/spriteRecolor'
import type {
	DomainProfileId,
	Layer,
	LayerPixelSpec,
	PixelPostProcessParams,
	ReferenceSlot,
	StyleBible,
	UsageLedgerEntry
} from '../lib/types'
import { getActiveDocument, pushDocHistory, updateActiveDoc } from './studioHelpers'
import { useStudioStore } from './studioStore'

let activeForgeAbort: AbortController | null = null
const lastObservedLayerSrcByCardId = new Map<string, string>()

export interface SpriteBatchProgress {
	completed: number
	total: number
	currentName: string
}

export interface PropAtlasItemInput {
	name: string
	prompt: string
	w?: number
	h?: number
}

export interface SpriteForgeState {
	activeTab: SpriteForgeTab
	templateId: SpritePackTemplate['id']
	packName: string
	profileId: Extract<DomainProfileId, 'pixel-16-cozy' | 'pixel-32-iso'>
	cards: SpriteForgeCard[]
	worldMap: WorldPreviewMapState
	selectedCardId: string | null
	categoryFilter: SpriteCardCategory | 'all'
	statusFilter: 'all' | 'pending' | 'ready' | 'anchors'
	strictConsistency: boolean
	hydrated: boolean
	lastSavedAt: number | null
	batchRunning: boolean
	batchProgress: SpriteBatchProgress | null
	stopBatchRequested: boolean

	hydrateFromStorage: () => Promise<void>
	setActiveTab: (tab: SpriteForgeTab) => void
	setPackName: (name: string) => void
	setProfileId: (profileId: Extract<DomainProfileId, 'pixel-16-cozy' | 'pixel-32-iso'>) => void
	setCategoryFilter: (cat: SpriteCardCategory | 'all') => void
	setStatusFilter: (status: 'all' | 'pending' | 'ready' | 'anchors') => void
	setStrictConsistency: (enabled: boolean) => void
	selectCard: (id: string, openInspect?: boolean) => void

	loadTemplate: (templateId: SpritePackTemplate['id']) => Promise<void>
	addCard: (input: {
		name: string
		category: SpriteCardCategory
		presetId: string
		prompt: string
		pinnedAnchor?: boolean
	}) => string
	updateCard: (
		id: string,
		patch: Partial<
			Pick<SpriteForgeCard, 'name' | 'category' | 'prompt' | 'pinnedAnchor' | 'scaleAnchorCardId'>
		>
	) => void
	setCardScaleAnchor: (cardId: string, anchorId: string | 'auto' | 'none') => void
	applyPresetToCard: (id: string, presetId: string) => Promise<void>
	deleteCard: (id: string) => void
	duplicateCard: (id: string) => void
	togglePinAnchor: (id: string) => void

	generateCard: (
		cardId: string,
		opts?: { mode?: 'fresh' | 'edit'; editPrompt?: string }
	) => Promise<boolean>
	reprocessCard: (cardId: string, patch?: Partial<PixelPostProcessParams>) => Promise<void>
	reprocessAllReady: () => Promise<void>
	revertCardRaw: (cardId: string) => Promise<void>
	importImageToCard: (cardId: string, dataUrl: string) => Promise<void>
	importImagesAsNewCards: (
		items: Array<{ name: string; dataUrl: string }>,
		opts?: { pinAsAnchor?: boolean; openInspect?: boolean }
	) => Promise<string[]>
	sendStudioLayerToForge: (layerId: string, opts?: { pinAsAnchor?: boolean }) => Promise<void>
	synthesizeIdleCard: (cardId: string) => Promise<void>

	expandTerrainTilesetFromAnchor: (grassCardId?: string) => string[]
	expandCharacterTurnaround: (cardId: string, autoGenerate?: boolean) => Promise<string | null>
	expandCharacterWalkStrip: (
		cardId: string,
		actionName?: string,
		autoGenerate?: boolean
	) => Promise<string | null>
	createRecolorVariant: (
		cardId: string,
		opts: { name?: string; hueShiftDeg: number; rampName?: string }
	) => Promise<string | null>
	generatePropAtlasBatch: (items: PropAtlasItemInput[]) => Promise<string[]>

	paintWorldTile: (tx: number, ty: number, terrain: SpriteTerrainRole) => void
	placeWorldProp: (tx: number, ty: number, cardId: string) => void
	removeWorldProp: (propId: string) => void
	resetWorldMap: () => void

	runBatchPending: () => Promise<void>
	stopBatch: () => void

	syncCardFromCanvasLayer: (cardId: string, dataUrl: string) => void
	openCardOnCanvas: (cardId: string, opts?: { switchToCompose?: boolean }) => void
	exportPackZip: () => Promise<void>
}

function resolveActiveStyleBible(
	profileId: Extract<DomainProfileId, 'pixel-16-cozy' | 'pixel-32-iso'>
): StyleBible | undefined {
	const studio = useStudioStore.getState()
	const doc = getActiveDocument(studio)
	return doc.styleBible ?? DOMAIN_PROFILES[profileId]?.defaultStyleBible
}

/**
 * Measures the intrinsic pixel width & height of an image data URL in the browser.
 */
async function measureDataUrlDimensions(
	dataUrl: string
): Promise<{ width: number; height: number }> {
	if (typeof Image === 'undefined') return { width: 32, height: 32 }
	return new Promise((resolve, reject) => {
		const img = new Image()
		img.onload = () =>
			resolve({ width: img.naturalWidth || img.width, height: img.naturalHeight || img.height })
		img.onerror = () => reject(new Error('Could not decode image dimensions'))
		img.src = dataUrl
	})
}

/**
 * Upscales a small native pixel sprite (e.g. 16x16 or 24x32) with crisp nearest-neighbor
 * magnification (~512px) on a clean neutral mat so multimodal image models actually see
 * sharp pixel clusters, outline ink weight, and color ramps instead of a blurred thumbnail.
 */
async function upscaleAnchorForReference(dataUrl: string, bgHex = '#2c2623'): Promise<string> {
	if (typeof document === 'undefined') return dataUrl
	return new Promise((resolve) => {
		const img = new Image()
		img.onload = () => {
			const maxEdge = Math.max(img.width, img.height, 1)
			const scale = Math.max(1, Math.min(24, Math.floor(512 / maxEdge)))
			if (scale <= 1) {
				resolve(dataUrl)
				return
			}
			const pad = Math.max(16, Math.round(scale * 1.5))
			const outW = img.width * scale + pad * 2
			const outH = img.height * scale + pad * 2
			const canvas = document.createElement('canvas')
			canvas.width = outW
			canvas.height = outH
			const ctx = canvas.getContext('2d')
			if (!ctx) {
				resolve(dataUrl)
				return
			}
			ctx.fillStyle = bgHex
			ctx.fillRect(0, 0, outW, outH)
			ctx.imageSmoothingEnabled = false
			ctx.drawImage(img, pad, pad, img.width * scale, img.height * scale)
			resolve(canvas.toDataURL('image/png'))
		}
		img.onerror = () => resolve(dataUrl)
		img.src = dataUrl
	})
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
) {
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

function extractFirstFrameRgba(buf: RgbaBuffer, card: SpriteForgeCard): RgbaBuffer {
	const fw =
		card.frameW && card.frameW > 0 && card.frameW < buf.width
			? card.frameW
			: card.params.cols > 1
				? Math.max(1, Math.floor(buf.width / card.params.cols))
				: buf.width
	const fh =
		card.frameH && card.frameH > 0 && card.frameH < buf.height
			? card.frameH
			: card.params.rows > 1
				? Math.max(1, Math.floor(buf.height / card.params.rows))
				: buf.height
	if (fw === buf.width && fh === buf.height) return buf
	const out = new Uint8ClampedArray(fw * fh * 4)
	for (let y = 0; y < fh; y++) {
		const sOff = y * buf.width * 4
		out.set(buf.data.subarray(sOff, sOff + fw * 4), y * fw * 4)
	}
	return { width: fw, height: fh, data: out }
}

function findBestGrassAnchorCard(
	cards: ReadonlyArray<SpriteForgeCard>,
	preferredId?: string
): SpriteForgeCard | null {
	const ready = cards.filter((c) => Boolean(c.processedDataUrl))
	if (preferredId) {
		const exact = ready.find((c) => c.id === preferredId)
		if (exact) return exact
	}
	return (
		ready.find((c) => c.kind === 'grass-patch-64') ??
		ready.find((c) => c.terrainRole === 'grass') ??
		ready.find((c) => c.category === 'tile' && /grass|meadow|turf|lawn/i.test(c.name)) ??
		ready.find((c) => c.category === 'tile' && c.pinnedAnchor) ??
		ready.find((c) => c.category === 'tile') ??
		null
	)
}

function findBestScaleAnchorCard(
	cards: ReadonlyArray<SpriteForgeCard>,
	target: SpriteForgeCard
): SpriteForgeCard | null {
	if (target.scaleAnchorCardId === 'none') return null
	const candidates = cards.filter((c) => c.id !== target.id && Boolean(c.processedDataUrl))
	if (target.scaleAnchorCardId && target.scaleAnchorCardId !== 'auto') {
		return candidates.find((c) => c.id === target.scaleAnchorCardId) ?? null
	}
	if (target.sourceParentCardId) {
		const parent = candidates.find((c) => c.id === target.sourceParentCardId)
		if (parent) return parent
	}
	const pinnedNonTiles = candidates.filter((c) => c.pinnedAnchor && c.category !== 'tile')
	return (
		pinnedNonTiles.find((c) => c.category === 'character') ??
		pinnedNonTiles.find((c) => c.category === target.category) ??
		pinnedNonTiles[0] ??
		candidates.find((c) => c.category === 'character') ??
		null
	)
}

const TEMPLATE_DEFAULT_PACK_NAMES: Record<SpritePackTemplate['id'], string> = {
	'cozy-rpg': 'Cozy Village Pack',
	'iso-tactics': 'Citadel Tactics Pack',
	blank: 'Custom Sprite Pack'
}

const initialSeed = buildCardsFromTemplate('cozy-rpg')
const hmrHotData =
	typeof import.meta !== 'undefined' &&
	(import.meta as ImportMeta & { hot?: { data?: { spriteForgeState?: unknown } } }).hot?.data
const hmrRestored: SpriteForgePersistedPack | null = hmrHotData?.spriteForgeState
	? hydrateSpriteForgePack(hmrHotData.spriteForgeState)
	: null

let userMutatedBeforeHydrate = false

export const useSpriteForgeStore = create<SpriteForgeState>((set, get) => ({
	activeTab: hmrRestored?.activeTab ?? 'pack',
	templateId: hmrRestored?.templateId ?? initialSeed.template.id,
	packName: hmrRestored?.packName ?? TEMPLATE_DEFAULT_PACK_NAMES[initialSeed.template.id],
	profileId: hmrRestored?.profileId ?? initialSeed.template.profileId,
	cards: hmrRestored?.cards ?? initialSeed.cards,
	worldMap:
		hmrRestored?.worldMap ?? createDefaultWorldPreviewMap(hmrRestored?.cards ?? initialSeed.cards),
	selectedCardId: hmrRestored?.selectedCardId ?? initialSeed.cards[0]?.id ?? null,
	categoryFilter: 'all',
	statusFilter: 'all',
	strictConsistency: hmrRestored?.strictConsistency ?? true,
	hydrated: Boolean(hmrRestored),
	lastSavedAt: hmrRestored?.savedAt ?? null,
	batchRunning: false,
	batchProgress: null,
	stopBatchRequested: false,

	hydrateFromStorage: async () => {
		if (get().hydrated) return
		const restored = await loadSpriteForgePackFromIdb()
		if (userMutatedBeforeHydrate) {
			set({ hydrated: true })
			return
		}
		if (restored) {
			set({
				activeTab: restored.activeTab,
				templateId: restored.templateId,
				packName: restored.packName,
				profileId: restored.profileId,
				cards: restored.cards,
				worldMap: restored.worldMap ?? createDefaultWorldPreviewMap(restored.cards),
				selectedCardId: restored.selectedCardId,
				strictConsistency: restored.strictConsistency,
				hydrated: true,
				lastSavedAt: restored.savedAt
			})
		} else {
			set({ hydrated: true })
		}
	},

	setActiveTab: (tab) => set({ activeTab: tab }),

	setPackName: (name) => set({ packName: name }),

	setProfileId: (profileId) => {
		set({ profileId })
		const studio = useStudioStore.getState()
		studio.setDocumentDomainProfile(profileId)
	},

	setCategoryFilter: (cat) => set({ categoryFilter: cat }),

	setStatusFilter: (status) => set({ statusFilter: status }),

	setStrictConsistency: (enabled) => set({ strictConsistency: enabled }),

	selectCard: (id, openInspect = false) =>
		set((cur) => ({
			selectedCardId: id,
			activeTab: openInspect ? 'inspect' : cur.activeTab
		})),

	loadTemplate: async (templateId) => {
		const readyCount = get().cards.filter((c) => Boolean(c.processedDataUrl)).length
		if (readyCount > 0) {
			const choice = await requestStudioConfirm({
				title: 'Replace Current Sprite Pack?',
				message: `Switching templates will replace ${readyCount} generated sprite${readyCount === 1 ? '' : 's'} in "${get().packName}". Export your pack first if you want to keep them.`,
				confirmLabel: 'Replace Pack',
				cancelLabel: 'Keep Current'
			})
			if (choice !== 'confirm') return
		}
		const { template, cards } = buildCardsFromTemplate(templateId)
		set({
			templateId: template.id,
			packName: TEMPLATE_DEFAULT_PACK_NAMES[template.id],
			profileId: template.profileId,
			cards,
			worldMap: createDefaultWorldPreviewMap(cards),
			selectedCardId: cards[0]?.id ?? null,
			categoryFilter: 'all',
			statusFilter: 'all'
		})
		useStudioStore.getState().setDocumentDomainProfile(template.profileId)
		useStudioStore
			.getState()
			.showToast(`Loaded "${template.label}" (${cards.length} sprites)`, 'info')
	},

	addCard: ({ name, category, presetId, prompt, pinnedAnchor }) => {
		const { profileId } = get()
		const card = createSpriteCardFromPreset(presetId, profileId, {
			name: name.trim() || 'New Sprite',
			category,
			prompt: prompt.trim(),
			pinnedAnchor: Boolean(pinnedAnchor)
		})
		set((cur) => ({
			cards: [...cur.cards, card],
			selectedCardId: card.id
		}))
		return card.id
	},

	updateCard: (id, patch) =>
		set((cur) => ({
			cards: cur.cards.map((c) => (c.id === id ? { ...c, ...patch } : c))
		})),

	setCardScaleAnchor: (cardId, anchorId) =>
		set((cur) => ({
			cards: cur.cards.map((c) => (c.id === cardId ? { ...c, scaleAnchorCardId: anchorId } : c))
		})),

	applyPresetToCard: async (id, presetId) => {
		const card = get().cards.find((c) => c.id === id)
		if (!card) return
		const preset = getPresetById(presetId)
		const isSeamless = Boolean(preset.seamlessTile)
		const nextParams: PixelPostProcessParams = {
			...card.params,
			targetW: preset.targetW,
			targetH: preset.targetH,
			cols: preset.cols,
			rows: preset.rows,
			seamlessTile: isSeamless,
			removeBg: !isSeamless,
			outlineMode: isSeamless ? 'none' : card.params.outlineMode
		}
		set((cur) => ({
			cards: cur.cards.map((c) =>
				c.id === id
					? { ...c, presetId: preset.id, aspectRatio: preset.aspectRatio, params: nextParams }
					: c
			)
		}))
		if (card.rawSrcDataUrl) {
			await get().reprocessCard(id)
		}
	},

	deleteCard: (id) =>
		set((cur) => {
			const nextCards = cur.cards.filter((c) => c.id !== id)
			const nextSelected =
				cur.selectedCardId === id ? (nextCards[0]?.id ?? null) : cur.selectedCardId
			return { cards: nextCards, selectedCardId: nextSelected }
		}),

	duplicateCard: (id) =>
		set((cur) => {
			const idx = cur.cards.findIndex((c) => c.id === id)
			if (idx < 0) return cur
			const src = cur.cards[idx]!
			const copy: SpriteForgeCard = {
				...src,
				id: makeId('sprite'),
				name: `${src.name} Copy`,
				pinnedAnchor: false,
				params: { ...src.params },
				status: src.processedDataUrl ? 'ready' : 'pending',
				error: undefined
			}
			const nextCards = [...cur.cards]
			nextCards.splice(idx + 1, 0, copy)
			return { cards: nextCards, selectedCardId: copy.id }
		}),

	togglePinAnchor: (id) =>
		set((cur) => ({
			cards: cur.cards.map((c) => (c.id === id ? { ...c, pinnedAnchor: !c.pinnedAnchor } : c))
		})),

	generateCard: async (cardId, opts) => {
		const state = get()
		const card = state.cards.find((c) => c.id === cardId)
		if (!card) return false

		const studio = useStudioStore.getState()
		const settings = studio.settings
		const key = getEffectiveKey(settings.provider, settings)
		if (!key) {
			studio.showToast('Add an API key in Settings to generate sprites.', 'error')
			studio.setSettingsOpen(true)
			return false
		}

		const mode = opts?.mode === 'edit' && card.rawSrcDataUrl ? 'edit' : 'fresh'
		const basePrompt =
			mode === 'edit' && opts?.editPrompt?.trim()
				? `${card.prompt.trim()}\nEdit instruction: ${opts.editPrompt.trim()}`
				: card.prompt.trim() || card.name

		const bible = resolveActiveStyleBible(state.profileId)

		// Collect pinned hero anchors (same-category first, then hero/tile anchors) and upscale
		// nearest-neighbor to ~512px so NB3 sees crisp pixel blocks instead of tiny 16px thumbnails.
		const doc = getActiveDocument(studio)
		const readyAnchors = state.cards
			.filter((c) => c.id !== cardId && c.pinnedAnchor && Boolean(c.processedDataUrl))
			.sort((a, b) => {
				const aSame = a.category === card.category ? 0 : 1
				const bSame = b.category === card.category ? 0 : 1
				return aSame - bSame
			})
			.slice(0, 4)

		const anchorRefs: ReferenceSlot[] = await Promise.all(
			readyAnchors.map(async (c) => ({
				id: `anchor_${c.id}`,
				label: `APPROVED PACK ANCHOR — ${c.name} (${c.category}, ${c.params.targetW}x${c.params.targetH})`,
				role: 'style' as const,
				dataUrl: await upscaleAnchorForReference(c.processedDataUrl!),
				enabled: true
			}))
		)

		// In Strict Pack Lock mode, once >= 2 pack anchors are forged, drop raw moodboard art
		// (which may have conflicting camera angles like isometric 3D) so anchors own style unity.
		const moodboardCap = state.strictConsistency
			? readyAnchors.length >= 2
				? 0
				: readyAnchors.length === 1
					? 2
					: 4
			: 6

		const docRefs: ReferenceSlot[] = doc.references
			.filter((r) => r.enabled)
			.slice(0, moodboardCap)
			.map((r) => ({
				...r,
				label: `Moodboard inspiration only (color/vibe only — DO NOT copy camera angle): ${r.label}`
			}))

		const combinedRefs = [...anchorRefs, ...docRefs].slice(0, 13)

		// Build Co-Scaled Stage Blueprint or Grass-Rim Autotile Guide when appropriate
		let blueprintMode: SpriteBlueprintPromptMode | undefined
		let blueprintInfo: CoScaledBlueprintResult | null = null
		let effectiveAspectRatio = card.aspectRatio
		let grassAnchorBuf: RgbaBuffer | null = null
		const predictedChromaHex = pickChromaKey(flattenStyleBiblePalette(bible))

		if (mode === 'fresh' && card.scaleAnchorCardId !== 'none') {
			if (card.kind === 'autotile-terrain') {
				const grassCard = findBestGrassAnchorCard(
					state.cards,
					card.scaleAnchorCardId !== 'auto' ? card.scaleAnchorCardId : undefined
				)
				if (grassCard?.processedDataUrl) {
					grassAnchorBuf = await decodeDataUrlToRgba(grassCard.processedDataUrl)
					const innerKind =
						card.terrainRole === 'soil' || card.terrainRole === 'pond' ? card.terrainRole : 'path'
					const { guide, aspectRatio } = buildGrassRimAutotileGuideRgba(grassAnchorBuf, innerKind)
					combinedRefs.push({
						id: `blueprint_${card.id}`,
						label:
							'LAYOUT BLUEPRINT — 48×48 Grass-Rim Autotile Guide (preserve outer 5px grass border)',
						role: 'layout',
						dataUrl: encodeRgbaToDataUrl(guide),
						enabled: true
					})
					blueprintMode = 'grass-rim-autotile'
					effectiveAspectRatio = aspectRatio
				}
			} else if (card.kind === 'turnaround') {
				const scaleCard = findBestScaleAnchorCard(state.cards, card)
				if (scaleCard?.processedDataUrl) {
					const rawAnchor = await decodeDataUrlToRgba(scaleCard.processedDataUrl)
					const anchorFrame = extractFirstFrameRgba(rawAnchor, scaleCard)
					const cols = Math.max(2, card.params.cols)
					const rows = Math.max(1, card.params.rows)
					const fw = Math.max(8, Math.round(card.params.targetW / cols))
					const fh = Math.max(8, Math.round(card.params.targetH / rows))
					blueprintInfo = buildCoScaledGridBlueprintRgba(
						anchorFrame,
						cols,
						rows,
						fw,
						fh,
						predictedChromaHex,
						{ lockSlot0: true }
					)
					combinedRefs.push({
						id: `blueprint_${card.id}`,
						label:
							'CO-SCALED TURNAROUND BLUEPRINT — Slot 1 is approved Front Anchor; paint matching Side & Back slots',
						role: 'layout',
						dataUrl: encodeRgbaToDataUrl(blueprintInfo.guide),
						enabled: true
					})
					blueprintMode = 'coscaled-turnaround'
					effectiveAspectRatio = blueprintInfo.aspectRatio
				}
			} else if (card.kind === 'anim-strip') {
				const scaleCard = findBestScaleAnchorCard(state.cards, card)
				if (scaleCard?.processedDataUrl) {
					const rawAnchor = await decodeDataUrlToRgba(scaleCard.processedDataUrl)
					const anchorFrame = extractFirstFrameRgba(rawAnchor, scaleCard)
					const cols = Math.max(2, card.params.cols)
					const rows = Math.max(1, card.params.rows)
					const fw = Math.max(8, Math.round(card.params.targetW / cols))
					const fh = Math.max(8, Math.round(card.params.targetH / rows))
					blueprintInfo = buildCoScaledGridBlueprintRgba(
						anchorFrame,
						cols,
						rows,
						fw,
						fh,
						predictedChromaHex,
						{ lockSlot0: false }
					)
					combinedRefs.push({
						id: `blueprint_${card.id}`,
						label:
							'CO-SCALED ANIMATION BLUEPRINT — Match left 1:1 Anchor height & baseline across right-hand animation slots',
						role: 'layout',
						dataUrl: encodeRgbaToDataUrl(blueprintInfo.guide),
						enabled: true
					})
					blueprintMode = 'coscaled-anim'
					effectiveAspectRatio = blueprintInfo.aspectRatio
				}
			} else if (
				(state.strictConsistency ||
					(card.scaleAnchorCardId && card.scaleAnchorCardId !== 'auto')) &&
				!card.params.seamlessTile &&
				card.kind !== 'grass-patch-64' &&
				card.kind !== 'decos-grid' &&
				card.params.cols === 1 &&
				card.params.rows === 1
			) {
				const scaleCard = findBestScaleAnchorCard(state.cards, card)
				if (scaleCard?.processedDataUrl) {
					const rawAnchor = await decodeDataUrlToRgba(scaleCard.processedDataUrl)
					const anchorFrame = extractFirstFrameRgba(rawAnchor, scaleCard)
					blueprintInfo = buildCoScaledSingleBlueprintRgba(
						anchorFrame,
						card.params.targetW,
						card.params.targetH,
						predictedChromaHex
					)
					combinedRefs.push({
						id: `blueprint_${card.id}`,
						label: `CO-SCALED STAGE BLUEPRINT — Left is 1:1 Anchor (${scaleCard.name}); paint new sprite inside right dashed box on shared baseline`,
						role: 'layout',
						dataUrl: encodeRgbaToDataUrl(blueprintInfo.guide),
						enabled: true
					})
					blueprintMode = 'coscaled-single'
					effectiveAspectRatio = blueprintInfo.aspectRatio
				}
			}
		}

		const guided = buildDomainGuidedPrompt(basePrompt, state.profileId, bible, card.params, {
			category: card.category,
			strictMode: state.strictConsistency,
			anchorNames: readyAnchors.map((a) => a.name),
			moodboardCount: docRefs.length,
			blueprintMode
		})

		const prevStatus: SpriteCardStatus = card.processedDataUrl ? 'ready' : 'pending'
		set((cur) => ({
			cards: cur.cards.map((c) =>
				c.id === cardId ? { ...c, status: 'generating', error: undefined } : c
			)
		}))

		const controller = new AbortController()
		activeForgeAbort = controller

		try {
			const res = await runNanoBanana(
				{
					action: mode === 'edit' ? 'edit' : 'generate',
					prompt: guided.prompt,
					aspectRatio: effectiveAspectRatio,
					resolution: '1K',
					transparent: false,
					effort: settings.defaultEffort,
					webSearch: false,
					sourceImageDataUrl: mode === 'edit' ? card.rawSrcDataUrl : undefined,
					references: combinedRefs.slice(0, 14)
				},
				settings,
				controller.signal
			)

			const rawDataUrl = res.images[0]?.dataUrl
			if (!rawDataUrl) {
				throw new Error('Model returned no sprite image.')
			}

			const rawBuf = await decodeDataUrlToRgba(rawDataUrl)
			const workingRawBuf = blueprintInfo
				? extractBlueprintTargetRoiRgba(rawBuf, blueprintInfo.targetRoi, blueprintInfo.logicalSize)
				: rawBuf
			const storedRawDataUrl = blueprintInfo ? encodeRgbaToDataUrl(workingRawBuf) : rawDataUrl

			const latestCard = get().cards.find((c) => c.id === cardId) ?? card
			const latestBible = resolveActiveStyleBible(get().profileId)
			const proc = processCellGridRgba(
				workingRawBuf,
				latestCard.params,
				latestBible,
				guided.chromaKeyHex
			)

			let processedDataUrl = encodeRgbaToDataUrl(proc.sheet)
			let autotileInnerDataUrl: string | undefined
			let autotileStripDataUrl: string | undefined
			let outW = proc.sheet.width
			let outH = proc.sheet.height

			if (latestCard.kind === 'autotile-terrain') {
				const auto = processTerrainAutotileRgba(proc.sheet, grassAnchorBuf, {
					flattenCenter: latestCard.terrainRole !== 'pond'
				})
				processedDataUrl = encodeRgbaToDataUrl(auto.outer48)
				autotileInnerDataUrl = encodeRgbaToDataUrl(auto.inner32)
				autotileStripDataUrl = encodeRgbaToDataUrl(auto.strip16x48)
				outW = auto.outer48.width
				outH = auto.outer48.height
			}

			set((cur) => ({
				cards: cur.cards.map((c) =>
					c.id === cardId
						? {
								...c,
								status: 'ready',
								error: undefined,
								prevRawSrcDataUrl: c.rawSrcDataUrl ?? c.prevRawSrcDataUrl,
								rawSrcDataUrl: storedRawDataUrl,
								processedDataUrl,
								autotileInnerDataUrl: autotileInnerDataUrl ?? c.autotileInnerDataUrl,
								autotileStripDataUrl: autotileStripDataUrl ?? c.autotileStripDataUrl,
								chromaKeyHex: guided.chromaKeyHex ?? c.chromaKeyHex,
								frameW: proc.frameW,
								frameH: proc.frameH,
								anchorX: proc.anchorX,
								anchorY: proc.anchorY,
								updatedAt: Date.now()
							}
						: c
				)
			}))

			recordStudioUsage(mode === 'edit' ? 'edit' : 'generate', res)
			studio.showToast(
				`Forged "${card.name}" (${outW}×${outH} · ${formatUsd(res.costUsd)})`,
				'success'
			)
			return true
		} catch (err) {
			const aborted =
				(err instanceof AiClientError && err.kind === 'aborted') || controller.signal.aborted
			const msg = err instanceof Error ? err.message : 'Sprite generation failed'
			set((cur) => ({
				cards: cur.cards.map((c) =>
					c.id === cardId
						? {
								...c,
								status: aborted ? prevStatus : 'error',
								error: aborted ? undefined : msg
							}
						: c
				)
			}))
			if (!aborted) {
				studio.showToast(`${card.name}: ${msg}`, 'error')
			}
			return false
		} finally {
			if (activeForgeAbort === controller) {
				activeForgeAbort = null
			}
		}
	},

	reprocessCard: async (cardId, patch) => {
		const state = get()
		const card = state.cards.find((c) => c.id === cardId)
		if (!card) return

		const nextParams = patch ? { ...card.params, ...patch } : card.params
		if (patch) {
			set((cur) => ({
				cards: cur.cards.map((c) => (c.id === cardId ? { ...c, params: nextParams } : c))
			}))
		}

		if (!card.rawSrcDataUrl) return
		try {
			const rawBuf = await decodeDataUrlToRgba(card.rawSrcDataUrl)
			const bible = resolveActiveStyleBible(state.profileId)
			const proc = processCellGridRgba(rawBuf, nextParams, bible, card.chromaKeyHex)
			let processedDataUrl = encodeRgbaToDataUrl(proc.sheet)
			let autotileInnerDataUrl = card.autotileInnerDataUrl
			let autotileStripDataUrl = card.autotileStripDataUrl

			if (card.kind === 'autotile-terrain') {
				const grassCard = findBestGrassAnchorCard(
					state.cards,
					card.scaleAnchorCardId !== 'auto' ? card.scaleAnchorCardId : undefined
				)
				const grassBuf = grassCard?.processedDataUrl
					? await decodeDataUrlToRgba(grassCard.processedDataUrl)
					: null
				const auto = processTerrainAutotileRgba(proc.sheet, grassBuf, {
					flattenCenter: card.terrainRole !== 'pond'
				})
				processedDataUrl = encodeRgbaToDataUrl(auto.outer48)
				autotileInnerDataUrl = encodeRgbaToDataUrl(auto.inner32)
				autotileStripDataUrl = encodeRgbaToDataUrl(auto.strip16x48)
			}

			set((cur) => ({
				cards: cur.cards.map((c) =>
					c.id === cardId
						? {
								...c,
								params: nextParams,
								processedDataUrl,
								autotileInnerDataUrl,
								autotileStripDataUrl,
								frameW: proc.frameW,
								frameH: proc.frameH,
								anchorX: proc.anchorX,
								anchorY: proc.anchorY,
								status: 'ready',
								error: undefined,
								updatedAt: Date.now()
							}
						: c
				)
			}))
		} catch (err) {
			useStudioStore
				.getState()
				.showToast(err instanceof Error ? err.message : 'Reprocess failed', 'error')
		}
	},

	reprocessAllReady: async () => {
		const { cards, reprocessCard } = get()
		const ready = cards.filter((c) => Boolean(c.rawSrcDataUrl))
		if (ready.length === 0) {
			useStudioStore.getState().showToast('No generated sprites to reprocess yet.', 'info')
			return
		}
		for (const card of ready) {
			await reprocessCard(card.id)
		}
		useStudioStore
			.getState()
			.showToast(
				`Reprocessed ${ready.length} sprite${ready.length === 1 ? '' : 's'} ($0)`,
				'success'
			)
	},

	revertCardRaw: async (cardId) => {
		const card = get().cards.find((c) => c.id === cardId)
		if (!card?.prevRawSrcDataUrl) return
		const restored = card.prevRawSrcDataUrl
		set((cur) => ({
			cards: cur.cards.map((c) =>
				c.id === cardId ? { ...c, rawSrcDataUrl: restored, prevRawSrcDataUrl: undefined } : c
			)
		}))
		await get().reprocessCard(cardId)
		useStudioStore.getState().showToast(`Reverted "${card.name}" raw source`, 'info')
	},

	importImageToCard: async (cardId, dataUrl) => {
		const card = get().cards.find((c) => c.id === cardId)
		if (!card) return
		const studio = useStudioStore.getState()

		try {
			const { width: imgW, height: imgH } = await measureDataUrlDimensions(dataUrl)
			const analysis = analyzeImportedSpriteDimensions(imgW, imgH, card.params)

			// 1. Exact native pixel-art match: preserve every pixel 1:1 without lossy re-quantization
			if (analysis.checkKind === 'exact') {
				const frameW = Math.max(1, Math.floor(imgW / Math.max(1, card.params.cols)))
				const frameH = Math.max(1, Math.floor(imgH / Math.max(1, card.params.rows)))
				set((cur) => ({
					cards: cur.cards.map((c) =>
						c.id === cardId
							? {
									...c,
									prevRawSrcDataUrl: c.rawSrcDataUrl ?? c.prevRawSrcDataUrl,
									rawSrcDataUrl: dataUrl,
									processedDataUrl: dataUrl,
									frameW,
									frameH,
									anchorX: Math.floor(frameW * 0.5),
									anchorY: Math.max(1, frameH - 2),
									status: 'ready',
									error: undefined,
									updatedAt: Date.now()
								}
							: c
					)
				}))
				studio.showToast(
					`Imported exact ${imgW}×${imgH} sprite into "${card.name}" (1:1 pixels)`,
					'success'
				)
				return
			}

			// 2. Native pixel-art image with different dimensions: ask whether to resize card 1:1 or fit
			if (analysis.checkKind === 'native-mismatch') {
				const choice = await requestStudioConfirm({
					title: `Dimension Check (${imgW}×${imgH} px)`,
					message: `Imported pixel sprite is ${imgW}×${imgH} px, while "${card.name}" is ${card.params.targetW}×${card.params.targetH} px. Resize card to ${imgW}×${imgH} to keep exact 1:1 pixels, or fit it into ${card.params.targetW}×${card.params.targetH}?`,
					confirmLabel: `Resize to ${imgW}×${imgH} (1:1)`,
					cancelLabel: `Fit to ${card.params.targetW}×${card.params.targetH}`
				})
				if (choice === 'confirm') {
					const nextParams: PixelPostProcessParams = {
						...card.params,
						targetW: imgW,
						targetH: imgH,
						cols: analysis.suggestedCols,
						rows: analysis.suggestedRows
					}
					const frameW = Math.max(1, Math.floor(imgW / Math.max(1, nextParams.cols)))
					const frameH = Math.max(1, Math.floor(imgH / Math.max(1, nextParams.rows)))
					set((cur) => ({
						cards: cur.cards.map((c) =>
							c.id === cardId
								? {
										...c,
										presetId: analysis.suggestedPresetId,
										aspectRatio: analysis.suggestedAspectRatio,
										params: nextParams,
										prevRawSrcDataUrl: c.rawSrcDataUrl ?? c.prevRawSrcDataUrl,
										rawSrcDataUrl: dataUrl,
										processedDataUrl: dataUrl,
										frameW,
										frameH,
										anchorX: Math.floor(frameW * 0.5),
										anchorY: Math.max(1, frameH - 2),
										status: 'ready',
										error: undefined,
										updatedAt: Date.now()
									}
								: c
						)
					}))
					studio.showToast(
						`Resized "${card.name}" to ${imgW}×${imgH} (1:1 exact pixels)`,
						'success'
					)
					return
				}
			}

			// 3. High-res image with notable aspect ratio mismatch: offer aspect-safe resize
			if (analysis.checkKind === 'highres-aspect-mismatch') {
				const choice = await requestStudioConfirm({
					title: `Aspect Ratio Check (${imgW}×${imgH} px)`,
					message: `Imported image is ${imgW}×${imgH} px, which differs from "${card.name}" (${card.params.targetW}×${card.params.targetH} px). Adjust target grid to ${analysis.suggestedW}×${analysis.suggestedH} to avoid stretching?`,
					confirmLabel: `Adjust to ${analysis.suggestedW}×${analysis.suggestedH}`,
					cancelLabel: `Keep ${card.params.targetW}×${card.params.targetH}`
				})
				if (choice === 'confirm') {
					set((cur) => ({
						cards: cur.cards.map((c) =>
							c.id === cardId
								? {
										...c,
										presetId: analysis.suggestedPresetId,
										aspectRatio: analysis.suggestedAspectRatio,
										params: {
											...c.params,
											targetW: analysis.suggestedW,
											targetH: analysis.suggestedH,
											cols: analysis.suggestedCols,
											rows: analysis.suggestedRows
										},
										prevRawSrcDataUrl: c.rawSrcDataUrl ?? c.prevRawSrcDataUrl,
										rawSrcDataUrl: dataUrl
									}
								: c
						)
					}))
					await get().reprocessCard(cardId)
					studio.showToast(
						`Pixelized ${imgW}×${imgH} → ${analysis.suggestedW}×${analysis.suggestedH} ($0)`,
						'success'
					)
					return
				}
			}

			// 4. Default path: store raw & run deterministic $0 pixel post-pipeline
			set((cur) => ({
				cards: cur.cards.map((c) =>
					c.id === cardId
						? {
								...c,
								prevRawSrcDataUrl: c.rawSrcDataUrl ?? c.prevRawSrcDataUrl,
								rawSrcDataUrl: dataUrl
							}
						: c
				)
			}))
			await get().reprocessCard(cardId)
			studio.showToast(
				`Imported ${imgW}×${imgH} into "${card.name}" (${card.params.targetW}×${card.params.targetH} · $0)`,
				'success'
			)
		} catch (err) {
			studio.showToast(err instanceof Error ? err.message : 'Image import failed', 'error')
		}
	},

	importImagesAsNewCards: async (items, opts) => {
		if (items.length === 0) return []
		const studio = useStudioStore.getState()
		const state = get()
		const bible = resolveActiveStyleBible(state.profileId)
		const createdCards: SpriteForgeCard[] = []
		const dimLabels: string[] = []

		for (const item of items) {
			try {
				const { width: imgW, height: imgH } = await measureDataUrlDimensions(item.dataUrl)
				const analysis = analyzeImportedSpriteDimensions(imgW, imgH)
				const card = createSpriteCardFromPreset(analysis.suggestedPresetId, state.profileId, {
					name: item.name.trim() || 'Imported Sprite',
					category: analysis.suggestedCols > 1 ? 'character' : 'prop',
					prompt: item.name.trim() || 'imported pixel sprite',
					pinnedAnchor: Boolean(opts?.pinAsAnchor),
					params: {
						targetW: analysis.suggestedW,
						targetH: analysis.suggestedH,
						cols: analysis.suggestedCols,
						rows: analysis.suggestedRows,
						seamlessTile: false,
						removeBg: !analysis.isNativePixelArt
					}
				})
				card.aspectRatio = analysis.suggestedAspectRatio
				card.rawSrcDataUrl = item.dataUrl

				if (analysis.isNativePixelArt) {
					// Preserve hand-drawn / native pixel art 1:1
					const frameW = Math.max(1, Math.floor(imgW / Math.max(1, analysis.suggestedCols)))
					const frameH = Math.max(1, Math.floor(imgH / Math.max(1, analysis.suggestedRows)))
					card.processedDataUrl = item.dataUrl
					card.frameW = frameW
					card.frameH = frameH
					card.anchorX = Math.floor(frameW * 0.5)
					card.anchorY = Math.max(1, frameH - 2)
					card.status = 'ready'
					card.updatedAt = Date.now()
					dimLabels.push(`${imgW}×${imgH} 1:1`)
				} else {
					// High-res image: pixelize cleanly at $0 while keeping raw source editable
					const rawBuf = await decodeDataUrlToRgba(item.dataUrl)
					const proc = processCellGridRgba(rawBuf, card.params, bible, undefined)
					card.processedDataUrl = encodeRgbaToDataUrl(proc.sheet)
					card.frameW = proc.frameW
					card.frameH = proc.frameH
					card.anchorX = proc.anchorX
					card.anchorY = proc.anchorY
					card.status = 'ready'
					card.updatedAt = Date.now()
					dimLabels.push(`${imgW}×${imgH}→${proc.sheet.width}×${proc.sheet.height}`)
				}
				createdCards.push(card)
			} catch (err) {
				studio.showToast(
					`${item.name}: ${err instanceof Error ? err.message : 'Failed to import'}`,
					'error'
				)
			}
		}

		if (createdCards.length === 0) return []
		set((cur) => ({
			cards: [...cur.cards, ...createdCards],
			selectedCardId: createdCards[0]!.id,
			activeTab: opts?.openInspect ? 'inspect' : cur.activeTab
		}))
		studio.showToast(
			createdCards.length === 1
				? `Imported "${createdCards[0]!.name}" (${dimLabels[0]})`
				: `Imported ${createdCards.length} sprites (${dimLabels.slice(0, 3).join(', ')}${dimLabels.length > 3 ? '…' : ''})`,
			'success'
		)
		return createdCards.map((c) => c.id)
	},

	sendStudioLayerToForge: async (layerId, opts) => {
		const studio = useStudioStore.getState()
		const doc = getActiveDocument(studio)
		const layer = doc.layers.find((l) => l.id === layerId)
		if (!layer?.srcDataUrl) {
			studio.showToast('Select a raster layer with pixels to send to Sprite Forge.', 'info')
			return
		}

		// If this layer is already linked to a Sprite Forge card, sync & jump straight to it
		const existingId = layer.pixelSpec?.spriteForgeCardId
		const existingCard = existingId ? get().cards.find((c) => c.id === existingId) : undefined
		if (existingCard) {
			lastObservedLayerSrcByCardId.set(existingCard.id, layer.srcDataUrl)
			get().syncCardFromCanvasLayer(existingCard.id, layer.srcDataUrl)
			if (opts?.pinAsAnchor && !existingCard.pinnedAnchor) {
				get().togglePinAnchor(existingCard.id)
			}
			set({ selectedCardId: existingCard.id, activeTab: 'inspect' })
			studio.setWorkspaceMode('generate')
			studio.setGenerateStageMode('pixel')
			studio.showToast(`Synced "${existingCard.name}" to Sprite Forge`, 'success')
			return
		}

		// Otherwise import as a new Sprite Forge card (preserving native pixel art 1:1!) and link for live sync
		const newIds = await get().importImagesAsNewCards(
			[{ name: layer.name, dataUrl: layer.srcDataUrl }],
			{ pinAsAnchor: opts?.pinAsAnchor ?? true, openInspect: true }
		)
		const newCardId = newIds[0]
		if (!newCardId) return
		const created = get().cards.find((c) => c.id === newCardId)
		if (created) {
			lastObservedLayerSrcByCardId.set(newCardId, layer.srcDataUrl)
			const nextPixelSpec: LayerPixelSpec = {
				rawSrcDataUrl: layer.pixelSpec?.rawSrcDataUrl ?? layer.srcDataUrl,
				chromaKeyHex: layer.pixelSpec?.chromaKeyHex,
				spriteForgeCardId: newCardId,
				frameW: created.frameW ?? created.params.targetW,
				frameH: created.frameH ?? created.params.targetH,
				anchorX: created.anchorX,
				anchorY: created.anchorY,
				previewMode: created.params.cols > 1 ? 'strip' : 'static',
				previewFps: 6,
				params: { ...created.params }
			}
			useStudioStore.getState().updateLayer(layer.id, { pixelSpec: nextPixelSpec }, false)
		}
		studio.setWorkspaceMode('generate')
		studio.setGenerateStageMode('pixel')
	},

	synthesizeIdleCard: async (cardId) => {
		const state = get()
		const card = state.cards.find((c) => c.id === cardId)
		if (!card?.processedDataUrl) {
			useStudioStore.getState().showToast('Generate or import this sprite first.', 'info')
			return
		}
		try {
			const srcBuf = await decodeDataUrlToRgba(card.processedDataUrl)
			const baseFrameW =
				card.frameW && card.frameW > 0 && card.frameW < srcBuf.width ? card.frameW : srcBuf.width
			let anchorBuf = srcBuf
			if (baseFrameW < srcBuf.width) {
				const frame0 = new Uint8ClampedArray(baseFrameW * srcBuf.height * 4)
				for (let y = 0; y < srcBuf.height; y++) {
					const sOff = y * srcBuf.width * 4
					frame0.set(srcBuf.data.subarray(sOff, sOff + baseFrameW * 4), y * baseFrameW * 4)
				}
				anchorBuf = { width: baseFrameW, height: srcBuf.height, data: frame0 }
			}

			const { strip } = synthesizeIdleBreathingStripRgba(anchorBuf, 4, 0.62)
			const stripUrl = encodeRgbaToDataUrl(strip)
			const newCard: SpriteForgeCard = {
				id: makeId('sprite'),
				name: `${card.name} Idle 4f`,
				category: card.category,
				prompt: `${card.prompt} (4-frame idle breathing strip)`,
				presetId: 'strip-4x1',
				aspectRatio: '4:1',
				params: {
					...card.params,
					targetW: strip.width,
					targetH: strip.height,
					cols: 4,
					rows: 1,
					seamlessTile: false
				},
				pinnedAnchor: false,
				status: 'ready',
				rawSrcDataUrl: stripUrl,
				processedDataUrl: stripUrl,
				frameW: anchorBuf.width,
				frameH: anchorBuf.height,
				anchorX: Math.floor(anchorBuf.width * 0.5),
				anchorY: Math.max(1, anchorBuf.height - 2),
				updatedAt: Date.now()
			}
			set((cur) => {
				const idx = cur.cards.findIndex((c) => c.id === cardId)
				const nextCards = [...cur.cards]
				nextCards.splice(idx >= 0 ? idx + 1 : nextCards.length, 0, newCard)
				return {
					cards: nextCards,
					selectedCardId: newCard.id,
					activeTab: 'inspect'
				}
			})
			useStudioStore
				.getState()
				.showToast(
					`Synthesized 4-frame idle strip (${strip.width}×${strip.height} · $0)`,
					'success'
				)
		} catch (err) {
			useStudioStore
				.getState()
				.showToast(err instanceof Error ? err.message : 'Idle strip synthesis failed', 'error')
		}
	},

	expandTerrainTilesetFromAnchor: (grassCardId) => {
		const state = get()
		const studio = useStudioStore.getState()
		const grassCard = findBestGrassAnchorCard(state.cards, grassCardId)
		const anchorId = grassCard?.id ?? 'auto'
		const existingKeys = new Set(
			state.cards.map((c) => `${c.kind ?? 'standard'}:${c.terrainRole ?? ''}`)
		)

		const kitSeeds: Array<{
			key: string
			name: string
			kind: SpriteForgeCard['kind']
			terrainRole?: SpriteTerrainRole
			presetId: string
			category: SpriteCardCategory
			prompt: string
			params: Partial<PixelPostProcessParams>
		}> = [
			{
				key: 'grass-patch-64:grass',
				name: 'Meadow Grass 4×4 Patch',
				kind: 'grass-patch-64',
				terrainRole: 'grass',
				presetId: 'sheet-4x4',
				category: 'tile',
				prompt:
					'seamless 64×64 (4×4 of 16px tiles) calm walkable meadow grass patch matching the approved Grass Anchor tone, quiet even sunlit green with sparse tiny 2–3px organic grass blade tufts and occasional subtle clover cluster, zero grid lines, zero diagonal bands',
				params: {
					targetW: 64,
					targetH: 64,
					cols: 1,
					rows: 1,
					seamlessTile: true,
					removeBg: false,
					downsampleMethod: 'center',
					outlineMode: 'none'
				}
			},
			{
				key: 'autotile-terrain:path',
				name: 'Cobble Path Autotile',
				kind: 'autotile-terrain',
				terrainRole: 'path',
				presetId: 'prop-48',
				category: 'tile',
				prompt:
					'warm rounded cobblestone & packed dirt village path 3×3 autotile island surrounded by a thin 5px outer border of matching meadow grass, organic grassy tufts softening the stone-to-grass transition, calm walkable flat interior',
				params: {
					targetW: 48,
					targetH: 48,
					cols: 1,
					rows: 1,
					seamlessTile: false,
					removeBg: false,
					downsampleMethod: 'center',
					outlineMode: 'none'
				}
			},
			{
				key: 'autotile-terrain:soil',
				name: 'Tilled Soil Autotile',
				kind: 'autotile-terrain',
				terrainRole: 'soil',
				presetId: 'prop-48',
				category: 'tile',
				prompt:
					'rich warm dark-brown garden tilled earth 3×3 autotile bed with gentle horizontal furrow rows surrounded by a thin 5px outer border of matching meadow grass, soft organic grassy edge tufts',
				params: {
					targetW: 48,
					targetH: 48,
					cols: 1,
					rows: 1,
					seamlessTile: false,
					removeBg: false,
					downsampleMethod: 'center',
					outlineMode: 'none'
				}
			},
			{
				key: 'autotile-terrain:pond',
				name: 'Pond Water Autotile',
				kind: 'autotile-terrain',
				terrainRole: 'pond',
				presetId: 'prop-48',
				category: 'tile',
				prompt:
					'tranquil sunlit clear blue-teal village pond water 3×3 autotile basin with subtle soft-shaded earthen shoreline bank and thin 5px outer border of matching meadow grass, gentle minimal water glints',
				params: {
					targetW: 48,
					targetH: 48,
					cols: 1,
					rows: 1,
					seamlessTile: false,
					removeBg: false,
					downsampleMethod: 'center',
					outlineMode: 'none'
				}
			},
			{
				key: 'decos-grid:',
				name: 'Ground Decos 4×4',
				kind: 'decos-grid',
				presetId: 'sheet-4x4',
				category: 'prop',
				prompt:
					'4×4 grid of 16 small cozy meadow ground decorations (tiny wildflower tufts, clover patches, small mossy pebbles, red-cap mushrooms, fallen oak leaves, grass blades), each cleanly centered inside its 16×16 cell on solid chroma key',
				params: {
					targetW: 64,
					targetH: 64,
					cols: 4,
					rows: 4,
					seamlessTile: false,
					removeBg: true,
					outlineMode: 'tinted_dark'
				}
			}
		]

		const created: SpriteForgeCard[] = []
		for (const seed of kitSeeds) {
			if (existingKeys.has(seed.key)) continue
			const card = createSpriteCardFromPreset(seed.presetId, state.profileId, {
				name: seed.name,
				category: seed.category,
				kind: seed.kind,
				terrainRole: seed.terrainRole,
				prompt: seed.prompt,
				pinnedAnchor: false,
				scaleAnchorCardId: anchorId,
				sourceParentCardId: grassCard?.id,
				params: seed.params
			})
			card.aspectRatio = '1:1'
			created.push(card)
		}

		if (created.length === 0) {
			studio.showToast('Terrain Tileset Kit cards are already in your pack.', 'info')
			return []
		}

		set((cur) => ({
			cards: [...cur.cards, ...created],
			selectedCardId: created[0]!.id,
			activeTab: 'pack',
			categoryFilter: 'all',
			statusFilter: 'all'
		}))
		studio.showToast(
			`Added ${created.length} linked Terrain Tileset cards (anchored to ${grassCard ? grassCard.name : 'Auto Grass'})`,
			'success'
		)
		return created.map((c) => c.id)
	},

	expandCharacterTurnaround: async (cardId, autoGenerate = true) => {
		const state = get()
		const card = state.cards.find((c) => c.id === cardId)
		if (!card?.processedDataUrl) {
			useStudioStore.getState().showToast('Generate or import this character first.', 'info')
			return null
		}
		const fw =
			card.frameW && card.frameW > 0
				? card.frameW
				: Math.max(12, Math.floor(card.params.targetW / Math.max(1, card.params.cols)))
		const fh =
			card.frameH && card.frameH > 0
				? card.frameH
				: Math.max(12, Math.floor(card.params.targetH / Math.max(1, card.params.rows)))

		const turnCard = createSpriteCardFromPreset('turnaround-3x1', state.profileId, {
			name: `${card.name} Turnaround 3×1`,
			category: card.category,
			kind: 'turnaround',
			prompt: `3-direction RPG turnaround sheet (Front Down, Side Profile, Back Up) of ${card.prompt.trim() || card.name}`,
			pinnedAnchor: false,
			scaleAnchorCardId: card.id,
			sourceParentCardId: card.id,
			params: {
				...card.params,
				targetW: fw * 3,
				targetH: fh,
				cols: 3,
				rows: 1,
				seamlessTile: false,
				removeBg: true,
				alignFrames: true
			}
		})

		set((cur) => {
			const idx = cur.cards.findIndex((c) => c.id === cardId)
			const nextCards = [...cur.cards]
			nextCards.splice(idx >= 0 ? idx + 1 : nextCards.length, 0, turnCard)
			return {
				cards: nextCards,
				selectedCardId: turnCard.id,
				activeTab: 'inspect'
			}
		})

		if (autoGenerate) {
			await get().generateCard(turnCard.id, { mode: 'fresh' })
		}
		return turnCard.id
	},

	expandCharacterWalkStrip: async (cardId, actionName = 'Walk', autoGenerate = true) => {
		const state = get()
		const card = state.cards.find((c) => c.id === cardId)
		if (!card?.processedDataUrl) {
			useStudioStore.getState().showToast('Generate or import this character first.', 'info')
			return null
		}
		const fw =
			card.frameW && card.frameW > 0
				? card.frameW
				: Math.max(12, Math.floor(card.params.targetW / Math.max(1, card.params.cols)))
		const fh =
			card.frameH && card.frameH > 0
				? card.frameH
				: Math.max(12, Math.floor(card.params.targetH / Math.max(1, card.params.rows)))

		const cleanAction = actionName.trim() || 'Walk'
		const stripCard = createSpriteCardFromPreset('strip-4x1', state.profileId, {
			name: `${card.name} ${cleanAction} 4×1`,
			category: card.category,
			kind: 'anim-strip',
			prompt: `4-frame looping ${cleanAction.toLowerCase()} animation cycle (step left, passing neutral, step right, passing neutral) of ${card.prompt.trim() || card.name}`,
			pinnedAnchor: false,
			scaleAnchorCardId: card.id,
			sourceParentCardId: card.id,
			params: {
				...card.params,
				targetW: fw * 4,
				targetH: fh,
				cols: 4,
				rows: 1,
				seamlessTile: false,
				removeBg: true,
				alignFrames: true
			}
		})

		set((cur) => {
			const idx = cur.cards.findIndex((c) => c.id === cardId)
			const nextCards = [...cur.cards]
			nextCards.splice(idx >= 0 ? idx + 1 : nextCards.length, 0, stripCard)
			return {
				cards: nextCards,
				selectedCardId: stripCard.id,
				activeTab: 'inspect'
			}
		})

		if (autoGenerate) {
			await get().generateCard(stripCard.id, { mode: 'fresh' })
		}
		return stripCard.id
	},

	createRecolorVariant: async (cardId, opts) => {
		const state = get()
		const card = state.cards.find((c) => c.id === cardId)
		const studio = useStudioStore.getState()
		if (!card?.processedDataUrl) {
			studio.showToast('Generate or import this sprite first.', 'info')
			return null
		}
		try {
			const bible = resolveActiveStyleBible(state.profileId)
			const ramp = opts.rampName
				? bible?.paletteRamps.find((r) => r.name === opts.rampName)
				: undefined
			const srcBuf = await decodeDataUrlToRgba(card.processedDataUrl)
			const recolored = deriveOklabRecolorVariantRgba(srcBuf, {
				hueShiftDeg: opts.hueShiftDeg,
				targetRampColors: ramp?.colors,
				bible
			})
			const outUrl = encodeRgbaToDataUrl(recolored)
			const suffix =
				opts.name?.trim() ||
				(ramp ? ramp.name : `${opts.hueShiftDeg >= 0 ? '+' : ''}${Math.round(opts.hueShiftDeg)}°`)
			const variantCard: SpriteForgeCard = {
				...card,
				id: makeId('sprite'),
				name: `${card.name} (${suffix})`,
				pinnedAnchor: false,
				sourceParentCardId: card.id,
				recolorHueShift: opts.hueShiftDeg,
				recolorRampName: opts.rampName || undefined,
				params: { ...card.params },
				rawSrcDataUrl: outUrl,
				prevRawSrcDataUrl: undefined,
				processedDataUrl: outUrl,
				status: 'ready',
				error: undefined,
				updatedAt: Date.now()
			}
			set((cur) => {
				const idx = cur.cards.findIndex((c) => c.id === cardId)
				const nextCards = [...cur.cards]
				nextCards.splice(idx >= 0 ? idx + 1 : nextCards.length, 0, variantCard)
				return {
					cards: nextCards,
					selectedCardId: variantCard.id,
					activeTab: 'inspect'
				}
			})
			studio.showToast(`Created $0 OKLab variant "${variantCard.name}"`, 'success')
			return variantCard.id
		} catch (err) {
			studio.showToast(err instanceof Error ? err.message : 'Recolor failed', 'error')
			return null
		}
	},

	generatePropAtlasBatch: async (items) => {
		const validItems = items
			.map((it) => ({
				name: it.name.trim(),
				prompt: it.prompt.trim() || it.name.trim(),
				w: Math.max(12, Math.min(44, Math.round(it.w ?? 16))),
				h: Math.max(12, Math.min(44, Math.round(it.h ?? 16)))
			}))
			.filter((it) => it.name.length > 0)
			.slice(0, 8)

		const studio = useStudioStore.getState()
		if (validItems.length < 2) {
			studio.showToast('Add at least 2 props to forge a Prop Atlas.', 'info')
			return []
		}
		const settings = studio.settings
		const key = getEffectiveKey(settings.provider, settings)
		if (!key) {
			studio.showToast('Add an API key in Settings to forge a Prop Atlas.', 'error')
			studio.setSettingsOpen(true)
			return []
		}

		const state = get()
		const bible = resolveActiveStyleBible(state.profileId)
		const chromaHex = pickChromaKey(flattenStyleBiblePalette(bible))
		const cols = validItems.length <= 4 ? 2 : validItems.length <= 6 ? 3 : 4
		const rows = Math.ceil(validItems.length / cols)
		const cellW = Math.max(...validItems.map((i) => i.w))
		const cellH = Math.max(...validItems.map((i) => i.h))
		const padPx = 4

		// Anchor to Hero / pinned character for 1:1 scale lock
		const readyAnchors = state.cards
			.filter((c) => c.pinnedAnchor && Boolean(c.processedDataUrl))
			.sort((a, b) => (a.category === 'character' ? -1 : b.category === 'character' ? 1 : 0))
			.slice(0, 3)

		const heroAnchor =
			readyAnchors.find((c) => c.category === 'character') ??
			readyAnchors.find((c) => c.category !== 'tile') ??
			null
		const anchorFrame = heroAnchor?.processedDataUrl
			? extractFirstFrameRgba(await decodeDataUrlToRgba(heroAnchor.processedDataUrl), heroAnchor)
			: null

		const bp = buildCoScaledGridBlueprintRgba(anchorFrame, cols, rows, cellW, cellH, chromaHex, {
			padPx,
			lockSlot0: false
		})

		const anchorRefs: ReferenceSlot[] = await Promise.all(
			readyAnchors.map(async (c) => ({
				id: `atlas_anchor_${c.id}`,
				label: `APPROVED PACK ANCHOR — ${c.name} (${c.category}, ${c.params.targetW}x${c.params.targetH})`,
				role: 'style' as const,
				dataUrl: await upscaleAnchorForReference(c.processedDataUrl!),
				enabled: true
			}))
		)
		anchorRefs.push({
			id: `atlas_blueprint_${Date.now()}`,
			label:
				'CO-SCALED PROP ATLAS BLUEPRINT — Match left 1:1 Anchor scale and paint each prop inside its dashed cell',
			role: 'layout',
			dataUrl: encodeRgbaToDataUrl(bp.guide),
			enabled: true
		})

		const atlasParams: PixelPostProcessParams = {
			...DOMAIN_PROFILES[state.profileId].defaultPixelParams,
			targetW: cellW * cols,
			targetH: cellH * rows,
			cols,
			rows,
			seamlessTile: false,
			removeBg: true
		}
		const guided = buildDomainGuidedPrompt(
			`cohesive RPG small village prop sheet: ${validItems.map((i) => i.name).join(', ')}`,
			state.profileId,
			bible,
			atlasParams,
			{
				category: 'prop',
				strictMode: state.strictConsistency,
				anchorNames: readyAnchors.map((a) => a.name),
				blueprintMode: 'coscaled-atlas',
				atlasSlotLabels: validItems.map((i) => `${i.name} (${i.prompt})`)
			}
		)

		set({
			batchRunning: true,
			stopBatchRequested: false,
			batchProgress: {
				completed: 0,
				total: validItems.length,
				currentName: `Prop Atlas (${validItems.length} props)`
			}
		})

		const controller = new AbortController()
		activeForgeAbort = controller

		try {
			const res = await runNanoBanana(
				{
					action: 'generate',
					prompt: guided.prompt,
					aspectRatio: bp.aspectRatio,
					resolution: '1K',
					transparent: false,
					effort: settings.defaultEffort,
					webSearch: false,
					references: anchorRefs.slice(0, 14)
				},
				settings,
				controller.signal
			)

			const rawDataUrl = res.images[0]?.dataUrl
			if (!rawDataUrl) throw new Error('Model returned no Prop Atlas image.')

			const rawBuf = await decodeDataUrlToRgba(rawDataUrl)
			const roiBuf = extractBlueprintTargetRoiRgba(rawBuf, bp.targetRoi, bp.logicalSize)
			const cellBufs = sliceAtlasGridCellsRgba(roiBuf, cols, rows, cellW, cellH, padPx)

			const createdCards: SpriteForgeCard[] = []
			for (let i = 0; i < validItems.length; i++) {
				const item = validItems[i]!
				const cellBuf = cellBufs[i]
				if (!cellBuf) continue
				const presetId =
					item.w <= 16 && item.h <= 16
						? 'prop-16'
						: item.w <= 32 && item.h <= 32
							? 'sprite-32'
							: 'prop-48'
				const card = createSpriteCardFromPreset(presetId, state.profileId, {
					name: item.name,
					category: 'prop',
					prompt: item.prompt,
					pinnedAnchor: false,
					scaleAnchorCardId: heroAnchor?.id ?? 'auto',
					params: {
						targetW: item.w,
						targetH: item.h,
						cols: 1,
						rows: 1,
						seamlessTile: false,
						removeBg: true
					}
				})
				const proc = processCellGridRgba(
					cellBuf,
					card.params,
					bible,
					guided.chromaKeyHex ?? chromaHex
				)
				card.rawSrcDataUrl = encodeRgbaToDataUrl(cellBuf)
				card.processedDataUrl = encodeRgbaToDataUrl(proc.sheet)
				card.chromaKeyHex = guided.chromaKeyHex ?? chromaHex
				card.frameW = proc.frameW
				card.frameH = proc.frameH
				card.anchorX = proc.anchorX
				card.anchorY = proc.anchorY
				card.status = 'ready'
				card.updatedAt = Date.now()
				createdCards.push(card)
			}

			set((cur) => ({
				cards: [...cur.cards, ...createdCards],
				selectedCardId: createdCards[0]?.id ?? cur.selectedCardId,
				batchRunning: false,
				batchProgress: null,
				stopBatchRequested: false
			}))
			recordStudioUsage('generate', res)
			studio.showToast(
				`Forged ${createdCards.length} props in 1 API call (${formatUsd(res.costUsd)})`,
				'success'
			)
			return createdCards.map((c) => c.id)
		} catch (err) {
			const aborted =
				(err instanceof AiClientError && err.kind === 'aborted') || controller.signal.aborted
			set({ batchRunning: false, batchProgress: null, stopBatchRequested: false })
			if (!aborted) {
				studio.showToast(err instanceof Error ? err.message : 'Prop Atlas failed', 'error')
			}
			return []
		} finally {
			if (activeForgeAbort === controller) {
				activeForgeAbort = null
			}
		}
	},

	paintWorldTile: (tx, ty, terrain) =>
		set((cur) => {
			const { cols, rows, tiles } = cur.worldMap
			if (tx < 0 || ty < 0 || tx >= cols || ty >= rows) return cur
			const idx = ty * cols + tx
			if (tiles[idx] === terrain) return cur
			const nextTiles = [...tiles]
			nextTiles[idx] = terrain
			return {
				worldMap: {
					...cur.worldMap,
					tiles: nextTiles
				}
			}
		}),

	placeWorldProp: (tx, ty, cardId) =>
		set((cur) => {
			const { cols, rows, props } = cur.worldMap
			if (tx < 0 || ty < 0 || tx >= cols || ty >= rows) return cur
			const filtered = props.filter((p) => !(p.tx === tx && p.ty === ty && p.cardId === cardId))
			return {
				worldMap: {
					...cur.worldMap,
					props: [...filtered, { id: makeId('wprop'), cardId, tx, ty }]
				}
			}
		}),

	removeWorldProp: (propId) =>
		set((cur) => ({
			worldMap: {
				...cur.worldMap,
				props: cur.worldMap.props.filter((p) => p.id !== propId)
			}
		})),

	resetWorldMap: () =>
		set((cur) => ({
			worldMap: createDefaultWorldPreviewMap(cur.cards)
		})),

	runBatchPending: async () => {
		const initial = get()
		if (initial.batchRunning) return

		const studio = useStudioStore.getState()
		const key = getEffectiveKey(studio.settings.provider, studio.settings)
		if (!key) {
			studio.showToast('Add an API key in Settings to run batch generation.', 'error')
			studio.setSettingsOpen(true)
			return
		}

		const pending = initial.cards.filter((c) => c.status === 'pending' || c.status === 'error')
		if (pending.length === 0) {
			studio.showToast('All sprites in this pack are already generated.', 'info')
			return
		}

		// Anchors first (character & tile anchors establish scale + ground warmth before buildings/props!)
		const anchorOrder: Record<SpriteCardCategory, number> = {
			character: 0,
			tile: 1,
			creature: 2,
			prop: 3,
			building: 4,
			icon: 5,
			vfx: 6
		}
		const anchorQueue = pending
			.filter((c) => c.pinnedAnchor)
			.sort((a, b) => anchorOrder[a.category] - anchorOrder[b.category])
		const restQueue = pending.filter((c) => !c.pinnedAnchor)
		const queue = [...anchorQueue, ...restQueue]

		set({
			batchRunning: true,
			stopBatchRequested: false,
			batchProgress: { completed: 0, total: queue.length, currentName: queue[0]!.name }
		})

		let completed = 0
		for (const item of queue) {
			if (get().stopBatchRequested) break
			set({
				batchProgress: { completed, total: queue.length, currentName: item.name }
			})
			await get().generateCard(item.id, { mode: 'fresh' })
			completed += 1
		}

		const stopped = get().stopBatchRequested
		set({
			batchRunning: false,
			stopBatchRequested: false,
			batchProgress: null
		})
		studio.showToast(
			stopped
				? `Batch stopped (${completed}/${queue.length} forged)`
				: `Pack batch complete (${completed}/${queue.length} sprites forged)`,
			stopped ? 'info' : 'success'
		)
	},

	stopBatch: () => {
		set({ stopBatchRequested: true })
		if (activeForgeAbort) {
			activeForgeAbort.abort()
			activeForgeAbort = null
		}
	},

	syncCardFromCanvasLayer: (cardId, dataUrl) => {
		if (!dataUrl) return
		set((cur) => {
			const card = cur.cards.find((c) => c.id === cardId)
			if (!card || card.processedDataUrl === dataUrl) return cur
			return {
				cards: cur.cards.map((c) =>
					c.id === cardId
						? {
								...c,
								processedDataUrl: dataUrl,
								status: 'ready',
								updatedAt: Date.now()
							}
						: c
				)
			}
		})
	},

	openCardOnCanvas: (cardId, opts) => {
		const card = get().cards.find((c) => c.id === cardId)
		if (!card?.processedDataUrl) {
			useStudioStore.getState().showToast('Generate or import this sprite first.', 'info')
			return
		}
		const w = card.params.targetW
		const h = card.params.targetH
		lastObservedLayerSrcByCardId.set(card.id, card.processedDataUrl)
		const pixelSpec: LayerPixelSpec = {
			rawSrcDataUrl: card.rawSrcDataUrl ?? card.processedDataUrl,
			chromaKeyHex: card.chromaKeyHex,
			spriteForgeCardId: card.id,
			frameW: card.frameW ?? Math.max(1, Math.floor(w / Math.max(1, card.params.cols))),
			frameH: card.frameH ?? Math.max(1, Math.floor(h / Math.max(1, card.params.rows))),
			anchorX: card.anchorX ?? Math.floor(w * 0.5),
			anchorY: card.anchorY ?? Math.max(1, h - 2),
			previewMode: card.params.seamlessTile ? 'tile' : card.params.cols > 1 ? 'strip' : 'static',
			previewFps: 6,
			params: { ...card.params }
		}

		useStudioStore.setState((cur) => {
			const doc = getActiveDocument(cur)
			const existing = doc.layers.find((l) => l.pixelSpec?.spriteForgeCardId === card.id)
			const targetId = existing?.id ?? makeId('layer')
			const resizeCanvas =
				doc.layers.length === 0 ||
				(doc.layers.length === 1 && Boolean(doc.layers[0]?.pixelSpec?.spriteForgeCardId))
			const nextW = resizeCanvas ? w : doc.width
			const nextH = resizeCanvas ? h : doc.height

			const nextLayers: Layer[] = existing
				? doc.layers.map((l) =>
						l.id === existing.id
							? {
									...l,
									visible: true,
									width: w,
									height: h,
									x: resizeCanvas ? 0 : l.x,
									y: resizeCanvas ? 0 : l.y,
									pixelSampling: 'nearest' as const,
									srcDataUrl: card.processedDataUrl,
									pixelSpec
								}
							: l
					)
				: [
						...doc.layers,
						{
							id: targetId,
							name: nextDerivedLayerName(card.name, '', doc.layers).trim() || card.name,
							kind: 'raster',
							visible: true,
							locked: false,
							opacity: 1,
							blendMode: 'normal',
							x: resizeCanvas ? 0 : Math.round((nextW - w) * 0.5),
							y: resizeCanvas ? 0 : Math.round((nextH - h) * 0.5),
							width: w,
							height: h,
							scaleX: 1,
							scaleY: 1,
							rotation: 0,
							zDepth: 0.4,
							pixelSampling: 'nearest',
							srcDataUrl: card.processedDataUrl,
							pixelSpec,
							maskInverted: false,
							maskFeather: 0,
							adjustments: { ...DEFAULT_ADJUSTMENTS },
							perception: {}
						}
					]

			return {
				...updateActiveDoc(cur, (d) =>
					pushDocHistory(
						{
							...d,
							width: nextW,
							height: nextH,
							pixelArtMode: true,
							layers: nextLayers,
							selectedLayerId: targetId,
							modifiedAt: Date.now()
						},
						`Edit Sprite "${card.name}"`,
						'layer'
					)
				),
				selectedLayerIds: [targetId],
				workspaceMode: opts?.switchToCompose ? 'compose' : 'generate',
				generateStageMode: 'canvas',
				activeTool: opts?.switchToCompose ? 'select' : 'pixel-pencil',
				inspectorTab: opts?.switchToCompose ? 'relight' : cur.inspectorTab,
				fitRequestSeq: cur.fitRequestSeq + 1,
				toast: {
					id: Date.now(),
					message: opts?.switchToCompose
						? `Opened "${card.name}" in Compose for 3D Relight`
						: `Editing "${card.name}" (${w}×${h}) — pixel edits sync live back to Sprite Forge`,
					tone: 'success'
				}
			}
		})
	},

	exportPackZip: async () => {
		const { packName, profileId, cards } = get()
		const ready = cards.filter((c) => Boolean(c.processedDataUrl))
		if (ready.length === 0) {
			useStudioStore.getState().showToast('Generate at least one sprite before exporting.', 'info')
			return
		}
		try {
			const bible =
				resolveActiveStyleBible(profileId) ?? DOMAIN_PROFILES['pixel-16-cozy'].defaultStyleBible!

			// Build combined tilesets/tileset.png atlas whenever Grass or Autotile cards are ready
			let zipOpts: BuildSpritePackZipOptions | undefined
			const grassCard = findBestGrassAnchorCard(cards)
			const autotileCards = ready.filter((c) => c.kind === 'autotile-terrain')
			const decosCard = ready.find((c) => c.kind === 'decos-grid')
			if (grassCard?.processedDataUrl || autotileCards.length > 0) {
				const grassBuf = grassCard?.processedDataUrl
					? await decodeDataUrlToRgba(grassCard.processedDataUrl)
					: null
				const decosBuf = decosCard?.processedDataUrl
					? await decodeDataUrlToRgba(decosCard.processedDataUrl)
					: null
				const terrains: CombinedAtlasInputTerrain[] = []
				for (const tc of autotileCards) {
					if (!tc.processedDataUrl) continue
					const outer48 = await decodeDataUrlToRgba(tc.processedDataUrl)
					const inner32 = tc.autotileInnerDataUrl
						? await decodeDataUrlToRgba(tc.autotileInnerDataUrl)
						: undefined
					const strip16x48 = tc.autotileStripDataUrl
						? await decodeDataUrlToRgba(tc.autotileStripDataUrl)
						: undefined
					terrains.push({
						id: slugifySpriteName(tc.name),
						terrainRole:
							tc.terrainRole === 'soil' || tc.terrainRole === 'pond' ? tc.terrainRole : 'path',
						outer48,
						inner32,
						strip16x48
					})
				}
				const packed = packCombinedTerrainAtlasRgba({
					grass: grassBuf,
					terrains,
					decos: decosBuf
				})
				const atlasDataUrl = encodeRgbaToDataUrl(packed.atlas)
				const atlasBytes = decodeBase64DataUrlBytes(atlasDataUrl)
				if (atlasBytes && atlasBytes.byteLength > 0) {
					zipOpts = {
						combinedAtlasPngBytes: atlasBytes,
						combinedAtlasEntries: packed.entries,
						theme: packed.theme
					}
				}
			}

			const { bytes, exportedCount, filename } = buildSpritePackZip(packName, bible, cards, zipOpts)
			const saved = await saveBinaryFile({
				filename,
				bytes,
				description: 'Sprite Pack ZIP',
				mime: 'application/zip',
				extensions: ['.zip']
			})
			if (saved) {
				useStudioStore
					.getState()
					.showToast(
						`Exported ${exportedCount} sprites${zipOpts ? ' + Tileset Atlas' : ''} to ${filename}`,
						'success'
					)
			}
		} catch (err) {
			useStudioStore
				.getState()
				.showToast(err instanceof Error ? err.message : 'Pack export failed', 'error')
		}
	}
}))

// Live Two-Way Sync: whenever a Sprite-Forge-linked canvas layer's pixels actually change
// (from Pixel Pencil, Eraser, Fill, Undo/Redo, etc.), mirror the updated PNG straight back
// into the Sprite Forge card & pinned Anchor without ever clobbering newer Sprite Forge regens.
let lastSyncedLayersRef: Layer[] | null = null
useStudioStore.subscribe((studioState) => {
	const doc = getActiveDocument(studioState)
	if (doc.layers === lastSyncedLayersRef) return
	lastSyncedLayersRef = doc.layers

	const cur = useSpriteForgeStore.getState()
	const { cards: nextCards, changed } = syncSpriteCardsFromCanvasLayers(
		cur.cards,
		doc.layers,
		lastObservedLayerSrcByCardId
	)
	if (changed) {
		useSpriteForgeStore.setState({ cards: nextCards })
	}
})

// Durable IndexedDB Autosave + Vite HMR State Preservation
// --------------------------------------------------------
let saveTimer: ReturnType<typeof setTimeout> | null = null

async function flushSpriteForgeSave(): Promise<void> {
	if (typeof indexedDB === 'undefined') return
	const s = useSpriteForgeStore.getState()
	if (!s.hydrated) return
	const pack = serializeSpriteForgePack(s)
	try {
		await saveSpriteForgePackToIdb(pack)
		useSpriteForgeStore.setState({ lastSavedAt: pack.savedAt })
	} catch {
		// Non-fatal if storage is unavailable
	}
}

if (typeof window !== 'undefined') {
	// Hydrate persisted sprites from IndexedDB on boot
	void useSpriteForgeStore.getState().hydrateFromStorage()

	// Autosave whenever pack metadata or sprite cards change
	useSpriteForgeStore.subscribe((state, prev) => {
		const contentChanged =
			state.cards !== prev.cards ||
			state.worldMap !== prev.worldMap ||
			state.packName !== prev.packName ||
			state.templateId !== prev.templateId ||
			state.profileId !== prev.profileId ||
			state.activeTab !== prev.activeTab ||
			state.selectedCardId !== prev.selectedCardId ||
			state.strictConsistency !== prev.strictConsistency

		if (!contentChanged) return
		if (!state.hydrated) {
			userMutatedBeforeHydrate = true
			return
		}

		if (saveTimer) clearTimeout(saveTimer)
		saveTimer = setTimeout(() => {
			saveTimer = null
			void flushSpriteForgeSave()
		}, 180)
	})

	const flushOnLeave = () => {
		if (saveTimer) {
			clearTimeout(saveTimer)
			saveTimer = null
		}
		void flushSpriteForgeSave()
	}
	window.addEventListener('pagehide', flushOnLeave)
	window.addEventListener('beforeunload', flushOnLeave)
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden') flushOnLeave()
	})

	// Preserve full live Sprite Forge pack synchronously across Vite HMR module reloads
	const viteHot = (
		import.meta as ImportMeta & {
			hot?: { dispose: (cb: (data: Record<string, unknown>) => void) => void }
		}
	).hot
	if (viteHot) {
		viteHot.dispose((data) => {
			if (saveTimer) {
				clearTimeout(saveTimer)
				saveTimer = null
			}
			const snapshot = serializeSpriteForgePack(useSpriteForgeStore.getState())
			data.spriteForgeState = snapshot
			void saveSpriteForgePackToIdb(snapshot).catch(() => {})
		})
	}
}
