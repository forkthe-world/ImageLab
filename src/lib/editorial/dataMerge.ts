// Pure-TS CSV / TSV / JSON Data Merge Engine (M4)
// -----------------------------------------------
// Description: Parses CSV, TSV, semicolon-delimited, or JSON record arrays; substitutes
// `{{field}}` tokens across Text layers, Rich Story paragraphs, and Editorial Table cells plus
// `{{@imageField}}` bindings on Picture Frames; supports live non-destructive single-record
// preview on canvas and multi-page (1/page, 2x2, 2x4 N-up grid) merged document generation.

import { getEffectiveArtboards } from '../artboards'
import { makeId } from '../id'
import type { ArtboardSpec, Layer, StudioDocument } from '../types'
import { serializeVectorSceneToSvg } from '../vector/svgCodec'
import type { DataMergeSpec, EditorialStory } from './editorialTypes'
import { arrangeEditorialPages, getEffectivePrintSettings } from './spreadEngine'
import { buildVectorSceneFromTableSpec } from './tableEngine'

export type DataMergeLayoutMode = 'single-page' | 'grid-2x2' | 'grid-2x4'

const RESERVED_SYSTEM_TOKENS = new Set(['page', 'total', 'section', 'docname'])

export const SAMPLE_DATA_MERGE_CSV = [
	'name,role,edition,city,quote',
	'Claire Moreau,Editorial Director,No. 01,Paris,"Typography is architecture for the eye."',
	'Kenji Takahashi,Print Master,No. 02,Kyoto,"Ink on cotton paper holds light differently."',
	'Elena Rossi,Art Director,No. 03,Milan,"Margins give every image room to breathe."',
	'Lukas Lindqvist,Type Designer,No. 04,Stockholm,"Clarity is the quietest form of craft."'
].join('\n')

function parseDelimitedRows(
	raw: string
): { headers: string[]; records: Array<Record<string, string>> } | null {
	const lines = raw
		.replace(/\r\n/g, '\n')
		.split('\n')
		.map((l) => l.trimEnd())
		.filter((l) => l.trim().length > 0)
	if (lines.length < 2) return null

	const first = lines[0]!
	const delim = first.includes('\t')
		? '\t'
		: first.includes(';') && !first.includes(',')
			? ';'
			: ','

	const splitRow = (line: string): string[] => {
		if (delim === '\t') return line.split('\t').map((s) => s.trim())
		const out: string[] = []
		let cur = ''
		let inQ = false
		for (let i = 0; i < line.length; i++) {
			const ch = line[i]!
			if (ch === '"') {
				if (inQ && line[i + 1] === '"') {
					cur += '"'
					i++
				} else {
					inQ = !inQ
				}
			} else if (ch === delim && !inQ) {
				out.push(cur.trim())
				cur = ''
			} else {
				cur += ch
			}
		}
		out.push(cur.trim())
		return out
	}

	const rawHeaders = splitRow(first)
	const headers = rawHeaders.map((h, i) => h.replace(/^\uFEFF/, '').trim() || `col_${i + 1}`)
	const records: Array<Record<string, string>> = []
	for (let r = 1; r < lines.length; r++) {
		const vals = splitRow(lines[r]!)
		const rec: Record<string, string> = {}
		for (let c = 0; c < headers.length; c++) {
			rec[headers[c]!] = vals[c] ?? ''
		}
		records.push(rec)
	}
	return records.length > 0 ? { headers, records } : null
}

/** Parses pasted or uploaded CSV, TSV, semicolon-CSV, or JSON array into a `DataMergeSpec`. */
export function parseDataMergeSource(raw: string): DataMergeSpec | null {
	const trimmed = raw.trim()
	if (!trimmed) return null

	if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
		try {
			const parsed = JSON.parse(trimmed) as unknown
			const arr = Array.isArray(parsed)
				? parsed
				: parsed &&
					  typeof parsed === 'object' &&
					  Array.isArray((parsed as { records?: unknown }).records)
					? (parsed as { records: unknown[] }).records
					: null
			if (arr && arr.length > 0) {
				const headerSet = new Set<string>()
				const records: Array<Record<string, string>> = []
				for (const item of arr) {
					if (!item || typeof item !== 'object' || Array.isArray(item)) continue
					const rec: Record<string, string> = {}
					for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
						headerSet.add(k)
						rec[k] = v === null || v === undefined ? '' : String(v)
					}
					records.push(rec)
				}
				const headers = [...headerSet]
				if (headers.length > 0 && records.length > 0) {
					return {
						headers,
						records,
						previewRecordIndex: 0,
						previewEnabled: true
					}
				}
			}
		} catch {
			// Fall through to delimited parser
		}
	}

	const delimRes = parseDelimitedRows(trimmed)
	if (!delimRes) return null
	return {
		headers: delimRes.headers,
		records: delimRes.records,
		previewRecordIndex: 0,
		previewEnabled: true
	}
}

/**
 * Replaces `{{field}}` tokens using case-insensitive field lookup while keeping built-in page
 * master tokens (`{{page}}`, `{{total}}`, `{{section}}`, `{{docName}}`) untouched.
 */
export function substituteMergeTokens(text: string, record: Record<string, string>): string {
	if (!text.includes('{{')) return text
	const lowerLookup = new Map<string, string>()
	for (const [k, v] of Object.entries(record)) {
		lowerLookup.set(k.trim().toLowerCase(), v)
	}
	return text.replace(/\{\{\s*@?([^}]+?)\s*\}\}/g, (full, rawKey: string) => {
		const norm = rawKey.trim().toLowerCase()
		if (RESERVED_SYSTEM_TOKENS.has(norm)) return full
		if (lowerLookup.has(norm)) return lowerLookup.get(norm)!
		return full
	})
}

function resolveRecordImageDataUrl(
	layer: Layer,
	record: Record<string, string>,
	imageAssets?: Record<string, string>
): string | null {
	const match = layer.name.match(/\{\{\s*@([^}]+?)\s*\}\}/)
	if (!match) return null
	const key = match[1]!.trim().toLowerCase()
	let val: string | undefined
	for (const [k, v] of Object.entries(record)) {
		if (k.trim().toLowerCase() === key) {
			val = v.trim()
			break
		}
	}
	if (!val) return null
	if (
		val.startsWith('data:image/') ||
		val.startsWith('http://') ||
		val.startsWith('https://') ||
		val.startsWith('/')
	) {
		return val
	}
	if (imageAssets && imageAssets[val]) return imageAssets[val]!
	return null
}

function applyRecordToLayer(
	layer: Layer,
	record: Record<string, string>,
	imageAssets?: Record<string, string>
): Layer {
	let next = layer
	if (next.textStyle && next.textStyle.text.includes('{{')) {
		next = {
			...next,
			textStyle: {
				...next.textStyle,
				text: substituteMergeTokens(next.textStyle.text, record)
			}
		}
	}
	if (next.tableSpec) {
		let changed = false
		const cells = next.tableSpec.cells.map((row) =>
			row.map((cell) => {
				if (!cell.text.includes('{{')) return cell
				const sub = substituteMergeTokens(cell.text, record)
				if (sub === cell.text) return cell
				changed = true
				return { ...cell, text: sub }
			})
		)
		if (changed) {
			const tableSpec = { ...next.tableSpec, cells }
			const vectorScene = buildVectorSceneFromTableSpec(tableSpec)
			next = {
				...next,
				tableSpec,
				vectorScene,
				svgMarkup: serializeVectorSceneToSvg(vectorScene)
			}
		}
	}
	if (next.frameSpec) {
		const imgUrl = resolveRecordImageDataUrl(next, record, imageAssets)
		if (imgUrl) {
			next = {
				...next,
				srcDataUrl: imgUrl,
				frameSpec: { ...next.frameSpec, emptyPlaceholder: false }
			}
		}
	}
	return next
}

function applyRecordToStory(story: EditorialStory, record: Record<string, string>): EditorialStory {
	let changed = false
	const paragraphs = story.paragraphs.map((p) => {
		const runs = p.runs.map((r) => {
			if (!r.text.includes('{{')) return r
			const sub = substituteMergeTokens(r.text, record)
			if (sub === r.text) return r
			changed = true
			return { ...r, text: sub }
		})
		return changed ? { ...p, runs } : p
	})
	return changed ? { ...story, paragraphs } : story
}

/**
 * Non-destructively previews a single Data Merge record across the entire document without
 * modifying template `{{field}}` tokens in store history.
 */
export function buildMergedRecordPreviewDoc(
	doc: StudioDocument,
	record: Record<string, string>,
	imageAssets?: Record<string, string>
): StudioDocument {
	const assets = imageAssets ?? doc.dataMerge?.imageAssets
	return {
		...doc,
		layers: doc.layers.map((l) => applyRecordToLayer(l, record, assets)),
		...(doc.stories ? { stories: doc.stories.map((st) => applyRecordToStory(st, record)) } : {})
	}
}

/**
 * Generates a standalone multi-page merged `StudioDocument` from `doc.dataMerge.records`, cloning
 * the active template page either `1 / page` or as an N-up card/badge grid (`2×2` or `2×4`).
 */
export function generateMergedMultiPageDocument(
	doc: StudioDocument,
	options?: {
		layout?: DataMergeLayoutMode
		imageAssets?: Record<string, string>
	}
): StudioDocument {
	const dm = doc.dataMerge
	if (!dm || dm.records.length === 0) return doc
	const layout: DataMergeLayoutMode = options?.layout ?? 'single-page'
	const assets = options?.imageAssets ?? dm.imageAssets
	const pages = getEffectiveArtboards(doc)
	const tplPage = pages.find((p) => p.id === doc.activeArtboardId) ?? pages[0]!

	const cols = layout === 'grid-2x2' || layout === 'grid-2x4' ? 2 : 1
	const rows = layout === 'grid-2x4' ? 4 : layout === 'grid-2x2' ? 2 : 1
	const slotsPerPage = cols * rows
	const pageCount = Math.max(1, Math.ceil(dm.records.length / slotsPerPage))

	// Find layers belonging to the active template page
	const tplLayers = doc.layers.filter((l) => {
		const lw = l.width * Math.abs(l.scaleX || 1)
		const lh = l.height * Math.abs(l.scaleY || 1)
		const cx = l.x + lw * 0.5
		const cy = l.y + lh * 0.5
		return (
			cx >= tplPage.x - 64 &&
			cx <= tplPage.x + tplPage.width + 64 &&
			cy >= tplPage.y - 64 &&
			cy <= tplPage.y + tplPage.height + 64
		)
	})
	const tplStoriesById = new Map((doc.stories ?? []).map((st) => [st.id, st]))

	const rawPages: ArtboardSpec[] = Array.from({ length: pageCount }, (_, i) => ({
		...structuredClone(tplPage),
		id: makeId('page'),
		name: `Merged ${i + 1}`
	}))
	const ps = getEffectivePrintSettings(doc)
	const arranged = arrangeEditorialPages(
		{ ...doc, printSettings: { ...ps, facingPages: false } },
		{ facingPages: false, pagesOverride: rawPages }
	)

	const nextLayers: Layer[] = []
	const nextStories: EditorialStory[] = []
	const gridGap = 24
	const cellW = (tplPage.width - gridGap * (cols + 1)) / cols
	const cellH = (tplPage.height - gridGap * (rows + 1)) / rows
	const slotScale =
		slotsPerPage === 1
			? 1
			: Math.min(cellW / Math.max(1, tplPage.width), cellH / Math.max(1, tplPage.height))

	for (let recIdx = 0; recIdx < dm.records.length; recIdx++) {
		const record = dm.records[recIdx]!
		const outPageIdx = Math.floor(recIdx / slotsPerPage)
		const slotIdx = recIdx % slotsPerPage
		const outPage = arranged.artboards[outPageIdx]!
		const slotCol = slotIdx % cols
		const slotRow = Math.floor(slotIdx / cols)
		const slotOriginX =
			slotsPerPage === 1
				? outPage.x
				: outPage.x +
					gridGap +
					slotCol * (cellW + gridGap) +
					(cellW - tplPage.width * slotScale) * 0.5
		const slotOriginY =
			slotsPerPage === 1
				? outPage.y
				: outPage.y +
					gridGap +
					slotRow * (cellH + gridGap) +
					(cellH - tplPage.height * slotScale) * 0.5

		const storyIdRemap = new Map<string, string>()

		for (const srcLayer of tplLayers) {
			const cloned = structuredClone(srcLayer)
			const newLayerId = makeId('layer')
			cloned.id = newLayerId
			cloned.x = Math.round(slotOriginX + (srcLayer.x - tplPage.x) * slotScale)
			cloned.y = Math.round(slotOriginY + (srcLayer.y - tplPage.y) * slotScale)
			if (slotsPerPage > 1) {
				cloned.scaleX = (srcLayer.scaleX || 1) * slotScale
				cloned.scaleY = (srcLayer.scaleY || 1) * slotScale
			}

			if (cloned.storyFrame) {
				const oldStoryId = cloned.storyFrame.storyId
				let newStoryId = storyIdRemap.get(oldStoryId)
				if (!newStoryId) {
					const origStory = tplStoriesById.get(oldStoryId)
					newStoryId = makeId('story')
					storyIdRemap.set(oldStoryId, newStoryId)
					if (origStory) {
						const mergedStory = applyRecordToStory(
							{
								...structuredClone(origStory),
								id: newStoryId,
								name: `${origStory.name} #${recIdx + 1}`,
								frameLayerIds: [newLayerId]
							},
							record
						)
						nextStories.push(mergedStory)
					}
				} else {
					const existing = nextStories.find((s) => s.id === newStoryId)
					if (existing) existing.frameLayerIds.push(newLayerId)
				}
				cloned.storyFrame = { ...cloned.storyFrame, storyId: newStoryId }
			}

			nextLayers.push(applyRecordToLayer(cloned, record, assets))
		}
	}

	return {
		...doc,
		id: makeId('doc'),
		name: `${doc.name} (Merged ${dm.records.length})`,
		width: tplPage.width,
		height: tplPage.height,
		artboards: arranged.artboards,
		activeArtboardId: arranged.artboards[0]?.id,
		printSettings: { ...ps, facingPages: false },
		layers: nextLayers,
		stories: nextStories,
		selectedLayerId: nextLayers[0]?.id ?? null,
		dataMerge: { ...dm, previewEnabled: false },
		history: [],
		historyIndex: -1,
		modifiedAt: Date.now()
	}
}
