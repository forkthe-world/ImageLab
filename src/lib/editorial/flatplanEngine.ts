// Chemin de Fer (Flatplan) Editorial Blueprint Engine (M1.5)
// ----------------------------------------------------------
// Description: Pure-TS engine for double-page spread wall planning up to 128 pages: Zero-Purple
// Atelier section taxonomy, 11 curated page & double-page-spread wireframe archetypes, signature /
// cahier (4/8/16) parity diagnostics, zero-drift spread reordering, section pacing metrics,
// on-canvas block geometry mapping, and publication-grade SVG Chemin de Fer sheet export.

import { getEffectiveArtboards, isLayerInsideArtboard } from '../artboards'
import { makeId } from '../id'
import type { ArtboardSpec, Layer, StudioDocument } from '../types'
import type {
	FlatplanBlock,
	FlatplanBlockKind,
	FlatplanPageStatus,
	FlatplanSectionDef,
	PageFlatplanSpec
} from './editorialTypes'
import {
	arrangeEditorialPages,
	computePageNumberForIndex,
	getEffectivePrintSettings,
	insertEditorialPages,
	type Rect2D,
	type ResolvedPageNumber
} from './spreadEngine'

/** Default Zero-Purple Atelier editorial sections for Chemin de Fer pacing. */
export const DEFAULT_FLATPLAN_SECTIONS: readonly FlatplanSectionDef[] = [
	{ id: 'cover', name: 'Cover', color: '#c4681e' },
	{ id: 'editorial', name: 'Editorial', color: '#2f6c69' },
	{ id: 'feature', name: 'Feature', color: '#d99b52' },
	{ id: 'photo', name: 'Photo Essay', color: '#4c7c68' },
	{ id: 'ad', name: 'Advert', color: '#5a7284' },
	{ id: 'guide', name: 'Guide & Index', color: '#8c5a3c' }
]

export const FLATPLAN_STATUS_META: Record<
	FlatplanPageStatus,
	{ label: string; color: string; short: string }
> = {
	planned: { label: 'Planned', color: '#8c7e72', short: 'Plan' },
	draft: { label: 'Draft', color: '#d99b52', short: 'Draft' },
	review: { label: 'Review', color: '#c4681e', short: 'Rev' },
	ready: { label: 'Print Ready', color: '#48a86c', short: 'Ready' }
}

export const FLATPLAN_BLOCK_STYLE: Record<
	FlatplanBlockKind,
	{ fill: string; stroke: string; label: string }
> = {
	image: { fill: '#e5a454', stroke: '#8c4b14', label: 'Main Image' },
	heading: { fill: '#d6cdc2', stroke: '#3a2d24', label: 'Heading' },
	text: { fill: '#e5dfd7', stroke: '#5e5248', label: 'Article Text' },
	pullquote: { fill: '#f3e7d7', stroke: '#c4681e', label: 'Pull Quote' },
	ad: { fill: '#cbd5dc', stroke: '#4a6070', label: 'Full Advert' },
	table: { fill: '#dbe3de', stroke: '#3f6957', label: 'Table' },
	graph: { fill: '#dce6e5', stroke: '#2f6c69', label: 'Data Graph' }
}

export type FlatplanArchetypeId =
	| 'cover-masthead'
	| 'hero-article'
	| 'full-bleed-photo'
	| 'photo-grid-6'
	| 'interview-quote'
	| 'full-ad'
	| 'directory-list'
	| 'back-cover'
	| 'dps-full-bleed'
	| 'dps-opener'
	| 'dps-feature-essay'

export interface FlatplanArchetypeDef {
	id: FlatplanArchetypeId
	name: string
	scope: 'page' | 'spread'
	defaultSectionId: string
	defaultTitle: string
	leftBlocks: Array<Omit<FlatplanBlock, 'id'>>
	rightBlocks?: Array<Omit<FlatplanBlock, 'id'>>
}

export const FLATPLAN_ARCHETYPES: readonly FlatplanArchetypeDef[] = [
	{
		id: 'cover-masthead',
		name: 'Cover Masthead',
		scope: 'page',
		defaultSectionId: 'cover',
		defaultTitle: 'Cover',
		leftBlocks: [
			{ kind: 'image', x: 0, y: 0, w: 1, h: 1, label: 'Cover Image' },
			{ kind: 'heading', x: 0.08, y: 0.04, w: 0.84, h: 0.14, label: 'MASTHEAD' },
			{ kind: 'pullquote', x: 0.08, y: 0.24, w: 0.36, h: 0.12, label: 'Cover Line' },
			{ kind: 'text', x: 0.08, y: 0.68, w: 0.42, h: 0.22, label: 'Cover Lines' }
		]
	},
	{
		id: 'hero-article',
		name: 'Hero + 2-Col Article',
		scope: 'page',
		defaultSectionId: 'editorial',
		defaultTitle: 'Editorial Feature',
		leftBlocks: [
			{ kind: 'heading', x: 0.08, y: 0.06, w: 0.84, h: 0.11, label: 'Main Title' },
			{ kind: 'image', x: 0.08, y: 0.2, w: 0.84, h: 0.34, label: 'Main Image' },
			{ kind: 'text', x: 0.08, y: 0.58, w: 0.4, h: 0.34, label: 'Article Col 1' },
			{ kind: 'text', x: 0.52, y: 0.58, w: 0.4, h: 0.34, label: 'Article Col 2' }
		]
	},
	{
		id: 'full-bleed-photo',
		name: 'Full-Bleed Image',
		scope: 'page',
		defaultSectionId: 'photo',
		defaultTitle: 'Photo Plate',
		leftBlocks: [
			{ kind: 'image', x: 0, y: 0, w: 1, h: 1, label: 'Full Bleed Image' },
			{ kind: 'text', x: 0.08, y: 0.84, w: 0.52, h: 0.1, label: 'Caption' }
		]
	},
	{
		id: 'photo-grid-6',
		name: 'Photo Grid (2×3)',
		scope: 'page',
		defaultSectionId: 'photo',
		defaultTitle: 'Visual Index',
		leftBlocks: [
			{ kind: 'heading', x: 0.08, y: 0.06, w: 0.84, h: 0.09, label: 'Heading' },
			{ kind: 'image', x: 0.08, y: 0.18, w: 0.4, h: 0.22, label: 'Image 1' },
			{ kind: 'image', x: 0.52, y: 0.18, w: 0.4, h: 0.22, label: 'Image 2' },
			{ kind: 'image', x: 0.08, y: 0.43, w: 0.4, h: 0.22, label: 'Image 3' },
			{ kind: 'image', x: 0.52, y: 0.43, w: 0.4, h: 0.22, label: 'Image 4' },
			{ kind: 'image', x: 0.08, y: 0.68, w: 0.4, h: 0.22, label: 'Image 5' },
			{ kind: 'image', x: 0.52, y: 0.68, w: 0.4, h: 0.22, label: 'Image 6' }
		]
	},
	{
		id: 'interview-quote',
		name: 'Interview + Pull Quote',
		scope: 'page',
		defaultSectionId: 'feature',
		defaultTitle: 'Interview',
		leftBlocks: [
			{ kind: 'heading', x: 0.08, y: 0.06, w: 0.84, h: 0.1, label: 'Interview Heading' },
			{ kind: 'image', x: 0.08, y: 0.2, w: 0.42, h: 0.34, label: 'Portrait' },
			{ kind: 'pullquote', x: 0.54, y: 0.24, w: 0.38, h: 0.24, label: 'PULL QUOTE' },
			{ kind: 'text', x: 0.08, y: 0.58, w: 0.84, h: 0.34, label: 'Text — Interview' }
		]
	},
	{
		id: 'full-ad',
		name: 'Full-Page Advert',
		scope: 'page',
		defaultSectionId: 'ad',
		defaultTitle: 'Full-Page Advert',
		leftBlocks: [{ kind: 'ad', x: 0.04, y: 0.04, w: 0.92, h: 0.92, label: 'ADVERT' }]
	},
	{
		id: 'directory-list',
		name: 'Guide / Directory',
		scope: 'page',
		defaultSectionId: 'guide',
		defaultTitle: 'Directory & Dates',
		leftBlocks: [
			{ kind: 'heading', x: 0.08, y: 0.06, w: 0.84, h: 0.09, label: 'GUIDE' },
			{ kind: 'table', x: 0.08, y: 0.18, w: 0.84, h: 0.42, label: 'Listings Table' },
			{ kind: 'image', x: 0.08, y: 0.64, w: 0.36, h: 0.26, label: 'Spot Image' },
			{ kind: 'text', x: 0.48, y: 0.64, w: 0.44, h: 0.26, label: 'Notes & Dates' }
		]
	},
	{
		id: 'back-cover',
		name: 'Back Cover / Colophon',
		scope: 'page',
		defaultSectionId: 'cover',
		defaultTitle: 'Back Cover',
		leftBlocks: [
			{ kind: 'ad', x: 0.06, y: 0.06, w: 0.88, h: 0.72, label: 'Back Cover Visual' },
			{ kind: 'text', x: 0.08, y: 0.82, w: 0.52, h: 0.1, label: 'Colophon / Barcode' }
		]
	},
	{
		id: 'dps-full-bleed',
		name: 'Double-Page Bleed Spread',
		scope: 'spread',
		defaultSectionId: 'feature',
		defaultTitle: 'Double-Page Spread',
		leftBlocks: [
			{ kind: 'image', x: 0, y: 0, w: 2, h: 1, label: 'DOUBLE-PAGE MAIN IMAGE' },
			{ kind: 'heading', x: 0.08, y: 0.08, w: 0.78, h: 0.14, label: 'Spread Heading' },
			{ kind: 'text', x: 0.08, y: 0.72, w: 0.76, h: 0.2, label: 'Intro Article' }
		],
		rightBlocks: [{ kind: 'pullquote', x: 0.48, y: 0.74, w: 0.44, h: 0.18, label: 'PULL QUOTE' }]
	},
	{
		id: 'dps-opener',
		name: 'Chapter Opener Spread',
		scope: 'spread',
		defaultSectionId: 'feature',
		defaultTitle: 'Chapter Opener',
		leftBlocks: [{ kind: 'image', x: 0, y: 0, w: 1, h: 1, label: 'Full Bleed Opener' }],
		rightBlocks: [
			{ kind: 'heading', x: 0.1, y: 0.14, w: 0.8, h: 0.18, label: 'Chapter Title' },
			{ kind: 'pullquote', x: 0.1, y: 0.36, w: 0.74, h: 0.12, label: 'Deck / Standfirst' },
			{ kind: 'text', x: 0.1, y: 0.54, w: 0.8, h: 0.36, label: 'Opening Article' }
		]
	},
	{
		id: 'dps-feature-essay',
		name: 'Feature Essay + Data',
		scope: 'spread',
		defaultSectionId: 'editorial',
		defaultTitle: 'Feature Essay',
		leftBlocks: [
			{ kind: 'heading', x: 0.08, y: 0.06, w: 0.84, h: 0.1, label: 'Essay Heading' },
			{ kind: 'text', x: 0.08, y: 0.19, w: 0.4, h: 0.72, label: 'Column 1' },
			{ kind: 'text', x: 0.52, y: 0.19, w: 0.4, h: 0.44, label: 'Column 2' },
			{ kind: 'pullquote', x: 0.52, y: 0.67, w: 0.4, h: 0.24, label: 'PULL QUOTE' }
		],
		rightBlocks: [
			{ kind: 'image', x: 0.08, y: 0.06, w: 0.84, h: 0.46, label: 'Hero Photo' },
			{ kind: 'graph', x: 0.08, y: 0.56, w: 0.84, h: 0.35, label: 'Data Graphic' }
		]
	}
]

export interface FlatplanSpreadSlot {
	spreadIndex: number
	spreadId: string
	signatureIndex: number
	isSignatureStart: boolean
	left: { page: ArtboardSpec; index: number; num: ResolvedPageNumber; layerCount: number } | null
	right: { page: ArtboardSpec; index: number; num: ResolvedPageNumber; layerCount: number } | null
}

export interface FlatplanMetrics {
	totalPages: number
	totalSpreads: number
	signatureSize: 4 | 8 | 16
	signatureCount: number
	remainderPages: number
	pagesNeededForSignature: number
	byStatus: Record<FlatplanPageStatus, number>
	bySection: Array<{
		sectionId: string | null
		name: string
		color: string
		count: number
		pct: number
	}>
}

export function getEffectiveFlatplanSections(doc: StudioDocument): FlatplanSectionDef[] {
	const custom = doc.printSettings?.sections
	return custom && custom.length > 0 ? custom : [...DEFAULT_FLATPLAN_SECTIONS]
}

/** Converts a normalized flatplan block on `page` into artboard pixels (supporting spine-spanning `x + w > 1`). */
export function computeBlockArtRect(page: ArtboardSpec, block: FlatplanBlock): Rect2D {
	return {
		x: page.x + block.x * page.width,
		y: page.y + block.y * page.height,
		width: Math.max(4, block.w * page.width),
		height: Math.max(4, block.h * page.height)
	}
}

/** Builds ordered double-page spread cards for the Chemin de Fer wall (with Cover `[X|01]` and Back `[N|X]`). */
export function buildFlatplanSpreads(doc: StudioDocument): FlatplanSpreadSlot[] {
	const pages = getEffectiveArtboards(doc)
	const ps = getEffectivePrintSettings(doc)
	const sigSize = ps.signatureSize ?? 8

	// Count layers belonging to each page once
	const layerCounts = new Map<string, number>()
	for (const l of doc.layers) {
		if (!l.visible) continue
		for (const p of pages) {
			if (isLayerInsideArtboard(l, p)) {
				layerCounts.set(p.id, (layerCounts.get(p.id) ?? 0) + 1)
				break
			}
		}
	}

	const rawSpreads: Array<{
		spreadId: string
		left: FlatplanSpreadSlot['left']
		right: FlatplanSpreadSlot['right']
	}> = []

	if (!ps.facingPages) {
		for (let i = 0; i < pages.length; i++) {
			const page = pages[i]!
			rawSpreads.push({
				spreadId: page.spreadId ?? `single-${i}`,
				left: null,
				right: {
					page,
					index: i,
					num: computePageNumberForIndex(doc, i),
					layerCount: layerCounts.get(page.id) ?? 0
				}
			})
		}
	} else {
		const startNum = Math.max(1, Math.round(ps.startPageNumber ?? 1))
		let i = 0
		while (i < pages.length) {
			const page = pages[i]!
			const pageNum = startNum + i
			const entry = {
				page,
				index: i,
				num: computePageNumberForIndex(doc, i),
				layerCount: layerCounts.get(page.id) ?? 0
			}
			if (i === 0 && pageNum % 2 === 1) {
				rawSpreads.push({
					spreadId: page.spreadId ?? 'spread-1',
					left: null,
					right: entry
				})
				i += 1
				continue
			}
			const next = pages[i + 1]
			const rightEntry = next
				? {
						page: next,
						index: i + 1,
						num: computePageNumberForIndex(doc, i + 1),
						layerCount: layerCounts.get(next.id) ?? 0
					}
				: null
			rawSpreads.push({
				spreadId: page.spreadId ?? `spread-${rawSpreads.length + 1}`,
				left: entry,
				right: rightEntry
			})
			i += next ? 2 : 1
		}
	}

	let prevSig = 0
	return rawSpreads.map((sp, spreadIndex) => {
		const firstPageIdx = sp.left?.index ?? sp.right?.index ?? 0
		const signatureIndex = Math.floor(firstPageIdx / sigSize) + 1
		const isSignatureStart = signatureIndex !== prevSig
		prevSig = signatureIndex
		return {
			spreadIndex,
			spreadId: sp.spreadId,
			signatureIndex,
			isSignatureStart,
			left: sp.left,
			right: sp.right
		}
	})
}

export function computeFlatplanMetrics(doc: StudioDocument): FlatplanMetrics {
	const pages = getEffectiveArtboards(doc)
	const ps = getEffectivePrintSettings(doc)
	const sections = getEffectiveFlatplanSections(doc)
	const sigSize = ps.signatureSize ?? 8
	const totalPages = pages.length
	const remainderPages = totalPages % sigSize
	const pagesNeededForSignature = remainderPages === 0 ? 0 : sigSize - remainderPages

	const byStatus: Record<FlatplanPageStatus, number> = {
		planned: 0,
		draft: 0,
		review: 0,
		ready: 0
	}
	const secCounts = new Map<string, number>()

	for (const p of pages) {
		const st: FlatplanPageStatus = p.flatplan?.status ?? 'planned'
		byStatus[st] = (byStatus[st] ?? 0) + 1
		const sid = p.flatplan?.sectionId ?? '__unassigned__'
		secCounts.set(sid, (secCounts.get(sid) ?? 0) + 1)
	}

	const bySection: FlatplanMetrics['bySection'] = []
	for (const sec of sections) {
		const count = secCounts.get(sec.id) ?? 0
		if (count > 0) {
			bySection.push({
				sectionId: sec.id,
				name: sec.name,
				color: sec.color,
				count,
				pct: totalPages > 0 ? Math.round((count / totalPages) * 100) : 0
			})
		}
	}
	const unassigned = secCounts.get('__unassigned__') ?? 0
	if (unassigned > 0) {
		bySection.push({
			sectionId: null,
			name: 'Unassigned',
			color: '#a3988c',
			count: unassigned,
			pct: totalPages > 0 ? Math.round((unassigned / totalPages) * 100) : 0
		})
	}

	return {
		totalPages,
		totalSpreads: buildFlatplanSpreads(doc).length,
		signatureSize: sigSize,
		signatureCount: Math.max(1, Math.ceil(totalPages / sigSize)),
		remainderPages,
		pagesNeededForSignature,
		byStatus,
		bySection
	}
}

/** Applies a single-page or double-page-spread wireframe archetype cleanly with fresh block IDs. */
export function buildArchetypePagePatches(
	archetypeId: FlatplanArchetypeId,
	targetPage: ArtboardSpec,
	partnerRightPage?: ArtboardSpec | null
): Array<{ pageId: string; flatplan: PageFlatplanSpec }> {
	const def = FLATPLAN_ARCHETYPES.find((a) => a.id === archetypeId)
	if (!def) return []

	const stampBlocks = (list: Array<Omit<FlatplanBlock, 'id'>>): FlatplanBlock[] =>
		list.map((b) => ({ ...b, id: makeId('fpb') }))

	const patches: Array<{ pageId: string; flatplan: PageFlatplanSpec }> = [
		{
			pageId: targetPage.id,
			flatplan: {
				...(targetPage.flatplan ?? {}),
				workingTitle: targetPage.flatplan?.workingTitle || def.defaultTitle,
				sectionId: targetPage.flatplan?.sectionId ?? def.defaultSectionId,
				status: targetPage.flatplan?.status ?? 'planned',
				blocks: stampBlocks(def.leftBlocks)
			}
		}
	]

	if (def.scope === 'spread' && partnerRightPage) {
		patches.push({
			pageId: partnerRightPage.id,
			flatplan: {
				...(partnerRightPage.flatplan ?? {}),
				workingTitle: partnerRightPage.flatplan?.workingTitle || def.defaultTitle,
				sectionId: partnerRightPage.flatplan?.sectionId ?? def.defaultSectionId,
				status: partnerRightPage.flatplan?.status ?? 'planned',
				blocks: stampBlocks(def.rightBlocks ?? [])
			}
		})
	}

	return patches
}

/**
 * Reorders an entire double-page spread (both pages together!) cleanly from `fromSpreadIndex`
 * to `toSpreadIndex` and translates every layer owned by every moved page with zero drift.
 */
export function reorderFlatplanSpreadInDoc(
	doc: StudioDocument,
	fromSpreadIndex: number,
	toSpreadIndex: number
): { artboards: ArtboardSpec[]; layers: Layer[] } {
	const spreads = buildFlatplanSpreads(doc)
	if (
		fromSpreadIndex < 0 ||
		fromSpreadIndex >= spreads.length ||
		toSpreadIndex < 0 ||
		toSpreadIndex >= spreads.length ||
		fromSpreadIndex === toSpreadIndex
	) {
		return { artboards: getEffectiveArtboards(doc), layers: doc.layers }
	}

	const reordered = [...spreads]
	const [moved] = reordered.splice(fromSpreadIndex, 1)
	reordered.splice(toSpreadIndex, 0, moved!)

	const flatPages: ArtboardSpec[] = []
	for (const sp of reordered) {
		if (sp.left) flatPages.push({ ...sp.left.page })
		if (sp.right) flatPages.push({ ...sp.right.page })
	}
	return arrangeEditorialPages(doc, { pagesOverride: flatPages })
}

/** Pads the document with blank pages to reach the next clean signature/cahier multiple (4/8/16). */
export function padDocumentToSignatureMultiple(doc: StudioDocument): {
	artboards: ArtboardSpec[]
	layers: Layer[]
	addedCount: number
} {
	const metrics = computeFlatplanMetrics(doc)
	if (metrics.pagesNeededForSignature <= 0) {
		return { artboards: getEffectiveArtboards(doc), layers: doc.layers, addedCount: 0 }
	}
	const res = insertEditorialPages(doc, { count: metrics.pagesNeededForSignature })
	return { artboards: res.artboards, layers: res.layers, addedCount: res.created.length }
}

function escapeXml(str: string): string {
	return str
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
}

/**
 * Exports a crisp, publication-grade standalone Chemin de Fer (Flatplan) Blueprint SVG sheet
 * showing all double-page spreads (`[X|01]`, `[02|03]`, ..., `[N|X]`), section color bands,
 * schematic wireframe blocks, status dots, and print signature parity summary.
 */
export function exportFlatplanSheetSvg(
	doc: StudioDocument,
	opts?: { spreadsPerRow?: number }
): string {
	const spreads = buildFlatplanSpreads(doc)
	const metrics = computeFlatplanMetrics(doc)
	const sections = getEffectiveFlatplanSections(doc)
	const secMap = new Map(sections.map((s) => [s.id, s]))

	const ps = getEffectivePrintSettings(doc)
	const cols = Math.max(2, Math.min(8, opts?.spreadsPerRow ?? (spreads.length > 18 ? 6 : 4)))
	const refPage = getEffectiveArtboards(doc)[0]
	const aspect = refPage
		? Math.max(0.55, Math.min(1.45, refPage.width / Math.max(1, refPage.height)))
		: 0.72
	const pageH = 154
	const pageW = Math.round(pageH * aspect)
	const spreadW = ps.facingPages ? pageW * 2 : pageW
	const spreadH = pageH
	const gapX = 24
	const gapY = 38
	const padX = 36
	const headerH = 84

	const rows = Math.max(1, Math.ceil(spreads.length / cols))
	const totalW = padX * 2 + cols * spreadW + (cols - 1) * gapX
	const totalH = headerH + rows * (spreadH + gapY) + 32

	const parts: string[] = [
		`<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">`,
		`<rect width="${totalW}" height="${totalH}" fill="#f9f6f1"/>`,
		`<text x="${padX}" y="34" font-family="Raleway, sans-serif" font-size="18" font-weight="700" fill="#221b16">${escapeXml(doc.name)} — Chemin de Fer</text>`,
		`<text x="${padX}" y="54" font-family="Source Code Pro, monospace" font-size="11" fill="#5e5248">${metrics.totalPages} pages · ${metrics.totalSpreads} spreads · Signature ×${metrics.signatureSize}${metrics.pagesNeededForSignature > 0 ? ` (+${metrics.pagesNeededForSignature} needed)` : ' (OK)'}</text>`
	]

	// Legend chips
	let legX = padX
	for (const sec of metrics.bySection) {
		parts.push(`<rect x="${legX}" y="63" width="10" height="10" rx="2" fill="${sec.color}"/>`)
		const txt = `${sec.name} (${sec.count})`
		parts.push(
			`<text x="${legX + 14}" y="72" font-family="Raleway, sans-serif" font-size="10" fill="#3a2d24">${escapeXml(txt)}</text>`
		)
		legX += txt.length * 6.2 + 28
	}

	const drawEmptyX = (x: number, y: number, w: number, h: number) => {
		parts.push(
			`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ebe4da" stroke="#bfb3a3" stroke-width="1"/>`,
			`<line x1="${x}" y1="${y}" x2="${x + w}" y2="${y + h}" stroke="#a89a89" stroke-width="1"/>`,
			`<line x1="${x + w}" y1="${y}" x2="${x}" y2="${y + h}" stroke="#a89a89" stroke-width="1"/>`
		)
	}

	const drawPageBackground = (
		slot: NonNullable<FlatplanSpreadSlot['left']>,
		x: number,
		y: number,
		w: number,
		h: number
	) => {
		const fp = slot.page.flatplan
		const sec = fp?.sectionId ? secMap.get(fp.sectionId) : null
		parts.push(
			`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#3a2d24" stroke-width="1"/>`
		)
		if (sec) {
			parts.push(
				`<rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="5" fill="${sec.color}"/>`
			)
		}
	}

	const drawPageBlocks = (
		slot: NonNullable<FlatplanSpreadSlot['left']>,
		x: number,
		y: number,
		w: number,
		h: number
	) => {
		const fp = slot.page.flatplan
		// Sort background image/ad blocks below foreground heading/text/pullquote blocks
		const ordered = [...(fp?.blocks ?? [])].sort((a, b) => {
			const aBg = a.kind === 'image' || a.kind === 'ad' ? 0 : 1
			const bBg = b.kind === 'image' || b.kind === 'ad' ? 0 : 1
			return aBg - bBg
		})
		for (const blk of ordered) {
			const sty = FLATPLAN_BLOCK_STYLE[blk.kind]
			const bx = x + blk.x * w
			const by = y + blk.y * h
			const bw = Math.max(4, blk.w * w)
			const bh = Math.max(4, blk.h * h)
			parts.push(
				`<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="${sty.fill}" fill-opacity="0.78" stroke="${sty.stroke}" stroke-width="0.9"/>`
			)
			if (blk.kind === 'image' || blk.kind === 'ad') {
				parts.push(
					`<line x1="${bx.toFixed(1)}" y1="${by.toFixed(1)}" x2="${(bx + bw).toFixed(1)}" y2="${(by + bh).toFixed(1)}" stroke="${sty.stroke}" stroke-opacity="0.35" stroke-width="0.7"/>`,
					`<line x1="${(bx + bw).toFixed(1)}" y1="${by.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${(by + bh).toFixed(1)}" stroke="${sty.stroke}" stroke-opacity="0.35" stroke-width="0.7"/>`
				)
			}
			if (blk.label && bw >= 26 && bh >= 12) {
				const text = blk.label.length > 28 ? `${blk.label.slice(0, 27)}…` : blk.label
				parts.push(
					`<text x="${(bx + bw * 0.5).toFixed(1)}" y="${(by + bh * 0.5 + 3).toFixed(1)}" text-anchor="middle" font-family="Raleway, sans-serif" font-size="8" font-weight="600" fill="#221b16">${escapeXml(text)}</text>`
				)
			}
		}
		if ((!fp?.blocks || fp.blocks.length === 0) && fp?.workingTitle) {
			parts.push(
				`<text x="${(x + w * 0.5).toFixed(1)}" y="${(y + h * 0.5).toFixed(1)}" text-anchor="middle" font-family="Raleway, sans-serif" font-size="9" fill="#5e5248">${escapeXml(fp.workingTitle.slice(0, 24))}</text>`
			)
		}
	}

	const drawPageBadges = (
		slot: NonNullable<FlatplanSpreadSlot['left']>,
		x: number,
		y: number,
		w: number,
		h: number,
		side: 'left' | 'right' | 'single'
	) => {
		const fp = slot.page.flatplan
		const st = FLATPLAN_STATUS_META[fp?.status ?? 'planned']
		const numX = side === 'left' ? x + 6 : x + w - 6
		const numAnchor = side === 'left' ? 'start' : 'end'
		parts.push(
			`<text x="${numX}" y="${y + h - 5}" text-anchor="${numAnchor}" font-family="Source Code Pro, monospace" font-size="9.5" font-weight="700" fill="#221b16">${escapeXml(slot.num.padded2)}</text>`,
			`<circle cx="${side === 'left' ? x + w - 7 : x + 7}" cy="${y + h - 8}" r="3" fill="${st.color}"/>`
		)
	}

	for (let idx = 0; idx < spreads.length; idx++) {
		const sp = spreads[idx]!
		const r = Math.floor(idx / cols)
		const c = idx % cols
		const sx = padX + c * (spreadW + gapX)
		const sy = headerH + r * (spreadH + gapY)

		if (sp.isSignatureStart && ps.facingPages) {
			parts.push(
				`<text x="${sx}" y="${sy - 6}" font-family="Source Code Pro, monospace" font-size="8.5" font-weight="600" fill="#c4681e">SIG ${sp.signatureIndex}</text>`
			)
		}

		if (ps.facingPages) {
			if (sp.left) drawPageBackground(sp.left, sx, sy, pageW, pageH)
			else drawEmptyX(sx, sy, pageW, pageH)
			if (sp.right) drawPageBackground(sp.right, sx + pageW, sy, pageW, pageH)
			else drawEmptyX(sx + pageW, sy, pageW, pageH)
			if (sp.left) drawPageBlocks(sp.left, sx, sy, pageW, pageH)
			if (sp.right) drawPageBlocks(sp.right, sx + pageW, sy, pageW, pageH)
			if (sp.left) drawPageBadges(sp.left, sx, sy, pageW, pageH, 'left')
			if (sp.right) drawPageBadges(sp.right, sx + pageW, sy, pageW, pageH, 'right')
			// Spine line
			parts.push(
				`<line x1="${sx + pageW}" y1="${sy}" x2="${sx + pageW}" y2="${sy + pageH}" stroke="#221b16" stroke-width="1.2"/>`
			)
		} else if (sp.right) {
			drawPageBackground(sp.right, sx, sy, pageW, pageH)
			drawPageBlocks(sp.right, sx, sy, pageW, pageH)
			drawPageBadges(sp.right, sx, sy, pageW, pageH, 'single')
		}

		const caption =
			sp.left?.page.flatplan?.workingTitle || sp.right?.page.flatplan?.workingTitle || ''
		if (caption) {
			parts.push(
				`<text x="${sx}" y="${sy + spreadH + 12}" font-family="Raleway, sans-serif" font-size="9" fill="#5e5248">${escapeXml(caption.slice(0, 30))}</text>`
			)
		}
	}

	parts.push('</svg>')
	return parts.join('\n')
}
