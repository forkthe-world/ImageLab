// Sprite Forge Local-First IndexedDB Persistence
// ----------------------------------------------
// Description: Durable IndexedDB autosave & hydration for Sprite Forge packs (including 1K raw
// sources, processed pixel sheets, hand-painted edits, pinned anchors, and pack settings) so
// Vite HMR reloads, page refreshes, and app restarts never lose paid sprite work.

import type { DomainProfileId } from './types'
import type {
	SpriteForgeCard,
	SpriteForgeTab,
	SpritePackTemplate,
	WorldPreviewMapState
} from './spriteForge'

const DB_NAME = 'imagelab_sprite_forge_v1'
const DB_VERSION = 1
const PACKS_STORE = 'packs'
const ACTIVE_PACK_KEY = 'current'

export interface SpriteForgePersistedPack {
	version: 1
	savedAt: number
	packName: string
	templateId: SpritePackTemplate['id']
	profileId: Extract<DomainProfileId, 'pixel-16-cozy' | 'pixel-32-iso'>
	activeTab: SpriteForgeTab
	selectedCardId: string | null
	strictConsistency: boolean
	cards: SpriteForgeCard[]
	worldMap?: WorldPreviewMapState
}

export interface SpriteForgeSerializableState {
	packName: string
	templateId: SpritePackTemplate['id']
	profileId: Extract<DomainProfileId, 'pixel-16-cozy' | 'pixel-32-iso'>
	activeTab: SpriteForgeTab
	selectedCardId: string | null
	strictConsistency: boolean
	cards: SpriteForgeCard[]
	worldMap?: WorldPreviewMapState
}

const LEGACY_GRASS_PROMPTS = new Set([
	'seamless top-down lush sunlit meadow grass tile with subtle clover tufts and warm dappled pixel texture',
	'calm walkable sunlit meadow grass ground tile in warm cohesive green tones with 2–3 tiny organic grass blade tufts, low contrast, no polka-dot grid'
])

const IMPROVED_GRASS_PROMPT =
	'seamless hand-pixeled sunlit RPG meadow grass floor: ~85% quiet even warm base meadow green, accented only by 2–3 sparse tiny 2–3px grass blade tufts (tiny V/W blades in one lighter green + subtle darker root pixel); no diagonal stripes, no large bright patches or blobs, no flowers, no dirt'

function sanitizeCardForPersistence(card: SpriteForgeCard): SpriteForgeCard {
	const safeStatus =
		card.status === 'generating' ? (card.processedDataUrl ? 'ready' : 'pending') : card.status
	const migratedPrompt = LEGACY_GRASS_PROMPTS.has(card.prompt.trim())
		? IMPROVED_GRASS_PROMPT
		: card.prompt
	return {
		...card,
		prompt: migratedPrompt,
		status: safeStatus,
		params: { ...card.params }
	}
}

export function serializeSpriteForgePack(
	state: SpriteForgeSerializableState,
	now = Date.now()
): SpriteForgePersistedPack {
	return {
		version: 1,
		savedAt: now,
		packName: state.packName,
		templateId: state.templateId,
		profileId: state.profileId,
		activeTab: state.activeTab,
		selectedCardId: state.selectedCardId,
		strictConsistency: state.strictConsistency,
		cards: state.cards.map(sanitizeCardForPersistence),
		worldMap: state.worldMap
			? {
					cols: state.worldMap.cols,
					rows: state.worldMap.rows,
					tiles: [...state.worldMap.tiles],
					props: state.worldMap.props.map((p) => ({ ...p }))
				}
			: undefined
	}
}

export function hydrateSpriteForgePack(raw: unknown): SpriteForgePersistedPack | null {
	if (!raw || typeof raw !== 'object') return null
	const rec = raw as Partial<SpriteForgePersistedPack>
	if (rec.version !== 1 || !Array.isArray(rec.cards) || rec.cards.length === 0) return null

	const cards = rec.cards
		.filter((c): c is SpriteForgeCard =>
			Boolean(c && typeof c === 'object' && typeof c.id === 'string' && c.params)
		)
		.map(sanitizeCardForPersistence)

	if (cards.length === 0) return null

	const templateId: SpritePackTemplate['id'] =
		rec.templateId === 'iso-tactics' || rec.templateId === 'blank' ? rec.templateId : 'cozy-rpg'
	const profileId: Extract<DomainProfileId, 'pixel-16-cozy' | 'pixel-32-iso'> =
		rec.profileId === 'pixel-32-iso' ? 'pixel-32-iso' : 'pixel-16-cozy'
	const activeTab: SpriteForgeTab =
		rec.activeTab === 'bible' || rec.activeTab === 'inspect' || rec.activeTab === 'world'
			? rec.activeTab
			: 'pack'
	const selectedCardId =
		typeof rec.selectedCardId === 'string' && cards.some((c) => c.id === rec.selectedCardId)
			? rec.selectedCardId
			: (cards[0]?.id ?? null)
	const worldMap =
		rec.worldMap &&
		typeof rec.worldMap.cols === 'number' &&
		typeof rec.worldMap.rows === 'number' &&
		Array.isArray(rec.worldMap.tiles) &&
		rec.worldMap.tiles.length === rec.worldMap.cols * rec.worldMap.rows &&
		Array.isArray(rec.worldMap.props)
			? {
					cols: rec.worldMap.cols,
					rows: rec.worldMap.rows,
					tiles: [...rec.worldMap.tiles],
					props: rec.worldMap.props.map((p) => ({ ...p }))
				}
			: undefined

	return {
		version: 1,
		savedAt: typeof rec.savedAt === 'number' ? rec.savedAt : Date.now(),
		packName:
			typeof rec.packName === 'string' && rec.packName.trim() ? rec.packName : 'Sprite Pack',
		templateId,
		profileId,
		activeTab,
		selectedCardId,
		strictConsistency: typeof rec.strictConsistency === 'boolean' ? rec.strictConsistency : true,
		cards,
		worldMap
	}
}

let cachedDbPromise: Promise<IDBDatabase> | null = null

function openSpriteForgeDb(): Promise<IDBDatabase> {
	if (cachedDbPromise) return cachedDbPromise
	const promise = new Promise<IDBDatabase>((resolve, reject) => {
		if (typeof indexedDB === 'undefined') {
			reject(new Error('IndexedDB unavailable'))
			return
		}
		const req = indexedDB.open(DB_NAME, DB_VERSION)
		req.onupgradeneeded = () => {
			if (!req.result.objectStoreNames.contains(PACKS_STORE)) {
				req.result.createObjectStore(PACKS_STORE)
			}
		}
		req.onsuccess = () => {
			const db = req.result
			db.onversionchange = () => {
				db.close()
				cachedDbPromise = null
			}
			db.onclose = () => {
				cachedDbPromise = null
			}
			resolve(db)
		}
		req.onerror = () => {
			cachedDbPromise = null
			reject(req.error)
		}
		req.onblocked = () => {
			cachedDbPromise = null
			reject(new Error('Sprite Forge IndexedDB blocked'))
		}
	})
	cachedDbPromise = promise
	return promise
}

export async function saveSpriteForgePackToIdb(pack: SpriteForgePersistedPack): Promise<void> {
	if (typeof indexedDB === 'undefined') return
	const db = await openSpriteForgeDb()
	await new Promise<void>((resolve, reject) => {
		const tx = db.transaction(PACKS_STORE, 'readwrite')
		tx.objectStore(PACKS_STORE).put(pack, ACTIVE_PACK_KEY)
		tx.oncomplete = () => resolve()
		tx.onerror = () => reject(tx.error)
		tx.onabort = () => reject(tx.error ?? new Error('Sprite Forge save aborted'))
	})
}

export async function loadSpriteForgePackFromIdb(): Promise<SpriteForgePersistedPack | null> {
	if (typeof indexedDB === 'undefined') return null
	try {
		const db = await openSpriteForgeDb()
		const raw = await new Promise<unknown>((resolve, reject) => {
			const tx = db.transaction(PACKS_STORE, 'readonly')
			const req = tx.objectStore(PACKS_STORE).get(ACTIVE_PACK_KEY)
			req.onsuccess = () => resolve(req.result)
			req.onerror = () => reject(req.error)
		})
		return hydrateSpriteForgePack(raw)
	} catch {
		return null
	}
}
