// Isolated Sprite Forge Edit Session Helpers
// ------------------------------------------
// Pure, zero-DOM helpers for opening a Sprite Forge slot in an ephemeral,
// exact-W×H transparent pixel-art StudioDocument without mutating any open
// user document, plus clean Validate / Discard return transitions.

import { createBlankDocument, DEFAULT_ADJUSTMENTS } from './demoProjects'
import { makeId } from './id'
import { DEFAULT_COZY_16_STYLE_BIBLE } from './oklabPalette'
import type { SpriteWorldTab } from './spriteWorldPersistence'
import type { Layer, LayerPixelSpec, StudioDocument, StyleBible, WorkspaceMode } from './types'
import { makeSnapshot } from '../store/studioHelpers'

export interface SpriteEditSession {
	docId: string
	layerId: string
	itemId: string
	subId: string | null
	label: string
	width: number
	height: number
	returnDocId: string
	returnWorkspaceMode: WorkspaceMode
	returnGenerateStageMode: 'canvas' | 'batch' | 'pixel'
	returnForgeTab: SpriteWorldTab
	mode: 'paint' | 'relight'
}

export function createIsolatedSpriteDocument(opts: {
	label: string
	width: number
	height: number
	dataUrl: string
	pixelSpec: LayerPixelSpec
	styleBible?: StyleBible | null
}): { doc: StudioDocument; layerId: string } {
	const layerId = makeId('layer')
	const spriteLayer: Layer = {
		id: layerId,
		name: opts.label,
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 0,
		y: 0,
		width: opts.width,
		height: opts.height,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.4,
		pixelSampling: 'nearest',
		srcDataUrl: opts.dataUrl,
		pixelSpec: opts.pixelSpec,
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}

	const baseDoc = createBlankDocument(`Sprite · ${opts.label}`, '1:1', '1K', 'transparent')
	const docRaw: StudioDocument = {
		...baseDoc,
		id: makeId('doc'),
		name: `Sprite · ${opts.label}`,
		width: opts.width,
		height: opts.height,
		backgroundColor: 'transparent',
		pixelArtMode: true,
		domainProfile: 'pixel-16-cozy',
		styleBible: opts.styleBible ?? DEFAULT_COZY_16_STYLE_BIBLE,
		layers: [spriteLayer],
		selectedLayerId: layerId,
		history: [],
		historyIndex: 0,
		modifiedAt: Date.now()
	}

	const doc: StudioDocument = {
		...docRaw,
		history: [
			{
				id: makeId('op'),
				label: `Open "${opts.label}"`,
				kind: 'create',
				timestamp: new Date().toISOString(),
				snapshot: makeSnapshot(docRaw)
			}
		],
		historyIndex: 0,
		timeline: undefined
	}

	return { doc, layerId }
}

/** Appends or replaces the ephemeral sprite document without mutating any existing user document. */
export function applyOpenSpriteEditDoc(
	documents: readonly StudioDocument[],
	prevSession: SpriteEditSession | null,
	spriteDoc: StudioDocument
): StudioDocument[] {
	const kept = prevSession ? documents.filter((d) => d.id !== prevSession.docId) : [...documents]
	return [...kept, spriteDoc]
}

/** Removes only the ephemeral sprite document and resolves the original document to restore. */
export function applyCloseSpriteEditDoc(
	documents: readonly StudioDocument[],
	session: Pick<SpriteEditSession, 'docId' | 'returnDocId'>
): { documents: StudioDocument[]; restoredDoc: StudioDocument } {
	const remaining = documents.filter((d) => d.id !== session.docId)
	const nextDocs =
		remaining.length > 0
			? remaining
			: [createBlankDocument('Untitled Canvas', '1:1', '1K', '#f6f3ec')]
	const restoredDoc =
		nextDocs.find((d) => d.id === session.returnDocId) ?? nextDocs[nextDocs.length - 1]!
	return { documents: nextDocs, restoredDoc }
}
