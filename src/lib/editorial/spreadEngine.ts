// Facing Spreads, Master (Parent) Pages, Bleed/Slug & Physical Ruler Engine (M1)
// ------------------------------------------------------------------------------
// Description: Pure-TS layout engine unifying ImageLab's Multi-Artboards with InDesign-class
// Facing Spreads, Master Page inheritance (behind/above + dynamic page tokens + Ctrl+Shift+Click
// local overrides), mirrored inside/outside margins, column/baseline grids, and physical rulers.

import { getEffectiveArtboards, isLayerInsideArtboard } from '../artboards'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { makeId } from '../id'
import type { ArtboardSpec, Layer, StudioDocument } from '../types'
import {
	createDefaultPrintSettings,
	hasNonZeroInsets,
	mmToPx,
	pixelsPerRulerUnit,
	ptToPx,
	safeDocDpi,
	type EdgeInsetsMm,
	type MasterLayer,
	type MasterPageDef,
	type PrintDocSettings,
	type RulerUnit
} from './editorialTypes'

export const MAX_DOCUMENT_PAGES = 128
export const DEFAULT_SPREAD_GAP_Y = 140
export const DEFAULT_PAGE_GAP_X = 120
export const MASTER_LAYER_ID_PREFIX = '__master__:'

export interface Rect2D {
	x: number
	y: number
	width: number
	height: number
}

export interface PageGridGeometry {
	pageId: string
	pageSide: 'single' | 'left' | 'right'
	trimRect: Rect2D
	bleedRect: Rect2D
	slugRect: Rect2D
	marginRect: Rect2D
	columnRects: Rect2D[]
	baselineYs: number[]
	hasBleed: boolean
	hasSlug: boolean
}

export interface ResolvedPageNumber {
	index: number
	number: number
	total: number
	section: string
	label: string
	padded2: string
}

export interface PhysicalRulerStep {
	unit: RulerUnit
	/** Major tick spacing in document pixels. */
	majorPx: number
	/** Major tick spacing in display units (e.g. 10 mm, 0.5 in, 72 pt, 100 px). */
	majorUnits: number
	subdivisions: number
	decimals: number
}

export function isEditorialDocument(doc: StudioDocument): boolean {
	if (doc.printSettings) {
		if (
			doc.printSettings.facingPages ||
			hasNonZeroInsets(doc.printSettings.bleedMm) ||
			hasNonZeroInsets(doc.printSettings.slugMm) ||
			doc.printSettings.baselineGrid?.enabled ||
			doc.printSettings.rulerUnit !== 'px' ||
			doc.printSettings.cmykSoftProof?.enabled
		) {
			return true
		}
	}
	if (doc.masterPages && doc.masterPages.length > 0) return true
	if (doc.artboards && doc.artboards.length > 1) return true
	if (doc.artboards?.some((a) => Boolean(a.masterPageId || a.spreadId || a.marginsMm))) return true
	return false
}

export function getEffectivePrintSettings(doc: StudioDocument): PrintDocSettings {
	return doc.printSettings
		? createDefaultPrintSettings(doc.printSettings)
		: createDefaultPrintSettings()
}

export function computePageNumberForIndex(
	doc: StudioDocument,
	pageIndex: number
): ResolvedPageNumber {
	const pages = getEffectiveArtboards(doc)
	const total = pages.length
	const startNum = Math.max(1, Math.round(doc.printSettings?.startPageNumber ?? 1))
	let num = startNum
	let section = ''
	for (let i = 0; i <= pageIndex && i < pages.length; i++) {
		const p = pages[i]!
		if (p.sectionPrefix !== undefined) section = p.sectionPrefix
		if (typeof p.pageNumberOverride === 'number' && Number.isFinite(p.pageNumberOverride)) {
			num = Math.max(1, Math.round(p.pageNumberOverride))
		} else if (i > 0) {
			num += 1
		}
	}
	const padded2 = String(num).padStart(2, '0')
	return {
		index: pageIndex,
		number: num,
		total,
		section,
		label: section ? `${section}${num}` : String(num),
		padded2
	}
}

export function resolveEditorialTokens(
	text: string,
	info: ResolvedPageNumber,
	docName: string,
	pageName: string
): string {
	if (!text.includes('{{')) return text
	return text
		.replace(/\{\{\s*page2\s*\}\}/gi, info.padded2)
		.replace(/\{\{\s*page\s*\}\}/gi, info.label)
		.replace(/\{\{\s*total\s*\}\}/gi, String(info.total))
		.replace(/\{\{\s*section\s*\}\}/gi, info.section)
		.replace(/\{\{\s*docName\s*\}\}/gi, docName)
		.replace(/\{\{\s*pageName\s*\}\}/gi, pageName)
}

/** Creates a crisp Atelier default Master Page (with optional running header & folio `{{page2}}`). */
export function createDefaultMasterPage(
	doc: StudioDocument,
	opts?: { prefix?: string; name?: string; facing?: boolean; includeStarterFolio?: boolean }
): MasterPageDef {
	const pages = getEffectiveArtboards(doc)
	const refPage = pages[0]
	const pageW = refPage?.width ?? doc.width
	const pageH = refPage?.height ?? doc.height
	const facing = opts?.facing ?? Boolean(doc.printSettings?.facingPages)
	const prefix = opts?.prefix?.trim() || nextMasterPrefix(doc.masterPages ?? [])
	const name = opts?.name?.trim() || `${prefix}-Master`
	const dpi = safeDocDpi(doc.dpi)
	const margins = doc.printSettings?.defaultMarginsMm ?? {
		top: 14,
		bottom: 16,
		inside: 16,
		outside: 14
	}
	const outMarginPx = Math.round(mmToPx(margins.outside, dpi))
	const botMarginPx = Math.round(mmToPx(margins.bottom, dpi))
	const topMarginPx = Math.round(mmToPx(margins.top, dpi))
	const folioFontSize = Math.max(11, Math.min(36, Math.round(pageH * 0.018)))
	const layers: MasterLayer[] = []

	if (opts?.includeStarterFolio !== false) {
		const makeFolioLayer = (idSuffix: string, x: number, align: 'left' | 'right'): MasterLayer => ({
			id: makeId(`ml-${idSuffix}`),
			name: align === 'left' ? 'Left Folio' : 'Right Folio',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 0.72,
			blendMode: 'normal',
			x,
			y: Math.max(8, pageH - Math.max(botMarginPx * 0.7, folioFontSize * 2.1)),
			width: Math.max(120, Math.round(pageW * 0.2)),
			height: Math.max(28, Math.round(folioFontSize * 1.8)),
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.5,
			textStyle: {
				text: '{{page2}}',
				fontFamily: 'Source Code Pro',
				fontSize: folioFontSize,
				fontWeight: 600,
				italic: false,
				color: '#221b16',
				align,
				letterSpacing: 1.5,
				lineHeight: 1.2,
				shadowColor: 'rgba(0,0,0,0)',
				shadowBlur: 0,
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {},
			masterPlacement: 'above'
		})

		const makeHeaderLayer = (
			idSuffix: string,
			x: number,
			align: 'left' | 'right'
		): MasterLayer => ({
			id: makeId(`ml-hdr-${idSuffix}`),
			name: align === 'left' ? 'Running Header (L)' : 'Running Header (R)',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 0.55,
			blendMode: 'normal',
			x,
			y: Math.max(8, Math.round(topMarginPx * 0.35)),
			width: Math.max(180, Math.round(pageW * 0.45)),
			height: Math.max(24, Math.round(folioFontSize * 1.6)),
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.5,
			textStyle: {
				text: '{{docName}}',
				fontFamily: 'Raleway',
				fontSize: Math.max(10, Math.round(folioFontSize * 0.85)),
				fontWeight: 600,
				italic: false,
				color: '#5e5248',
				align,
				letterSpacing: 1.2,
				lineHeight: 1.2,
				shadowColor: 'rgba(0,0,0,0)',
				shadowBlur: 0,
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {},
			masterPlacement: 'above'
		})

		if (facing) {
			const folioW = Math.max(120, Math.round(pageW * 0.2))
			const hdrW = Math.max(180, Math.round(pageW * 0.45))
			layers.push(makeHeaderLayer('l', Math.max(16, outMarginPx), 'left'))
			layers.push(makeFolioLayer('l', Math.max(16, outMarginPx), 'left'))
			layers.push(
				makeHeaderLayer('r', Math.max(pageW + 16, pageW * 2 - outMarginPx - hdrW), 'right')
			)
			layers.push(
				makeFolioLayer('r', Math.max(pageW + 16, pageW * 2 - outMarginPx - folioW), 'right')
			)
		} else {
			const folioW = Math.max(120, Math.round(pageW * 0.2))
			layers.push(makeHeaderLayer('s', Math.max(16, outMarginPx), 'left'))
			layers.push(makeFolioLayer('s', Math.max(16, pageW - outMarginPx - folioW), 'right'))
		}
	}

	return {
		id: makeId('master'),
		prefix,
		name,
		facing,
		width: facing ? pageW * 2 : pageW,
		height: pageH,
		layers
	}
}

function nextMasterPrefix(existing: readonly MasterPageDef[]): string {
	const used = new Set(existing.map((m) => m.prefix.toUpperCase()))
	for (let code = 65; code <= 90; code++) {
		const ch = String.fromCharCode(code)
		if (!used.has(ch)) return ch
	}
	return `M${existing.length + 1}`
}

/**
 * Reflows all pages on the infinite desk into either Facing Spreads (cover on right, then flush L+R
 * pairs stacked vertically) or Single Pages (clean horizontal row), translating every layer owned
 * by each page with exact zero-drift delta offsets.
 */
export function arrangeEditorialPages(
	doc: StudioDocument,
	opts?: {
		facingPages?: boolean
		startPageNumber?: number
		spreadGapY?: number
		singleGapX?: number
		pagesOverride?: ArtboardSpec[]
	}
): { artboards: ArtboardSpec[]; layers: Layer[] } {
	const current = (opts?.pagesOverride ?? getEffectiveArtboards(doc)).map((a) => ({ ...a }))
	if (current.length === 0) return { artboards: [], layers: doc.layers }

	const ps = getEffectivePrintSettings(doc)
	const facing = opts?.facingPages ?? ps.facingPages
	const startNum = Math.max(1, Math.round(opts?.startPageNumber ?? ps.startPageNumber ?? 1))
	const dpi = safeDocDpi(doc.dpi)
	const bleedPadY = Math.ceil(mmToPx((ps.bleedMm.top ?? 0) + (ps.bleedMm.bottom ?? 0), dpi))
	const slugPadY = Math.ceil(mmToPx((ps.slugMm.top ?? 0) + (ps.slugMm.bottom ?? 0), dpi))
	const spreadGapY = Math.max(opts?.spreadGapY ?? DEFAULT_SPREAD_GAP_Y, bleedPadY + slugPadY + 80)
	const bleedPadX = Math.ceil(mmToPx((ps.bleedMm.inside ?? 0) + (ps.bleedMm.outside ?? 0), dpi))
	const singleGapX = Math.max(opts?.singleGapX ?? DEFAULT_PAGE_GAP_X, bleedPadX + 80)

	// Record layer ownership against ORIGINAL artboard positions (from doc, not pagesOverride)
	const origPages = getEffectiveArtboards(doc)
	const origById = new Map<string, ArtboardSpec>()
	for (const p of origPages) origById.set(p.id, p)

	const layerOwner = new Map<string, string>()
	for (const l of doc.layers) {
		for (const ab of origPages) {
			if (isLayerInsideArtboard(l, ab)) {
				layerOwner.set(l.id, ab.id)
				break
			}
		}
	}

	const nextPages: ArtboardSpec[] = []
	const deltas = new Map<string, { dx: number; dy: number }>()

	if (!facing) {
		let cursorX = 0
		for (let i = 0; i < current.length; i++) {
			const ab = current[i]!
			const orig = origById.get(ab.id) ?? ab
			const nx = Math.round(cursorX)
			const ny = 0
			deltas.set(ab.id, { dx: nx - orig.x, dy: ny - orig.y })
			nextPages.push({
				...ab,
				x: nx,
				y: ny,
				spreadId: `spread-${i + 1}`,
				pageSide: 'single'
			})
			cursorX += ab.width + singleGapX
		}
	} else {
		// Standard book pagination: odd page numbers sit on the right (recto), even on the left (verso).
		let cursorY = 0
		let i = 0
		let spreadIdx = 1
		const baseSpineX = current[0]!.width

		while (i < current.length) {
			const pageNum = startNum + i
			const isFirstSingleRecto = i === 0 && pageNum % 2 === 1
			const spreadId = `spread-${spreadIdx}`

			if (isFirstSingleRecto) {
				const ab = current[i]!
				const orig = origById.get(ab.id) ?? ab
				const nx = Math.round(baseSpineX)
				const ny = Math.round(cursorY)
				deltas.set(ab.id, { dx: nx - orig.x, dy: ny - orig.y })
				nextPages.push({
					...ab,
					x: nx,
					y: ny,
					spreadId,
					pageSide: 'right'
				})
				cursorY += ab.height + spreadGapY
				i += 1
				spreadIdx += 1
				continue
			}

			const leftAb = current[i]!
			const rightAb = current[i + 1]
			const origL = origById.get(leftAb.id) ?? leftAb
			const nxL = Math.round(baseSpineX - leftAb.width)
			const nyL = Math.round(cursorY)
			deltas.set(leftAb.id, { dx: nxL - origL.x, dy: nyL - origL.y })
			nextPages.push({
				...leftAb,
				x: nxL,
				y: nyL,
				spreadId,
				pageSide: 'left'
			})

			let rowH = leftAb.height
			if (rightAb) {
				const origR = origById.get(rightAb.id) ?? rightAb
				const nxR = Math.round(baseSpineX)
				const nyR = Math.round(cursorY)
				deltas.set(rightAb.id, { dx: nxR - origR.x, dy: nyR - origR.y })
				nextPages.push({
					...rightAb,
					x: nxR,
					y: nyR,
					spreadId,
					pageSide: 'right'
				})
				rowH = Math.max(rowH, rightAb.height)
				i += 2
			} else {
				i += 1
			}
			cursorY += rowH + spreadGapY
			spreadIdx += 1
		}
	}

	const nextLayers = doc.layers.map((l) => {
		const ownerId = layerOwner.get(l.id)
		const d = ownerId ? deltas.get(ownerId) : undefined
		if (!d || (d.dx === 0 && d.dy === 0)) return l
		return { ...l, x: l.x + d.dx, y: l.y + d.dy }
	})

	return { artboards: nextPages, layers: nextLayers }
}

/** Inserts `count` new page(s) (1 page or 2-page spread) and reflows spreads cleanly. */
export function insertEditorialPages(
	doc: StudioDocument,
	opts?: {
		count?: number
		afterPageId?: string | null
		masterPageId?: string | null
		width?: number
		height?: number
		namePrefix?: string
	}
): { artboards: ArtboardSpec[]; layers: Layer[]; created: ArtboardSpec[] } {
	const current = getEffectiveArtboards(doc).map((a) => ({ ...a }))
	const count = Math.max(1, Math.min(MAX_DOCUMENT_PAGES - current.length, opts?.count ?? 1))
	if (count <= 0) return { artboards: current, layers: doc.layers, created: [] }

	const insertAfterIdx = opts?.afterPageId
		? current.findIndex((p) => p.id === opts.afterPageId)
		: current.length - 1
	const refPage = current[Math.max(0, insertAfterIdx)] ?? current[0]
	const w = Math.max(64, Math.round(opts?.width ?? refPage?.width ?? doc.width))
	const h = Math.max(64, Math.round(opts?.height ?? refPage?.height ?? doc.height))
	const defaultMasterId =
		opts?.masterPageId !== undefined
			? opts.masterPageId
			: (refPage?.masterPageId ?? doc.masterPages?.[0]?.id ?? null)

	const created: ArtboardSpec[] = []
	for (let k = 0; k < count; k++) {
		const num = current.length + k + 1
		created.push({
			id: makeId('page'),
			name: `${opts?.namePrefix ?? 'Page'} ${num}`,
			x: 0,
			y: 0,
			width: w,
			height: h,
			backgroundColor: doc.backgroundColor,
			...(defaultMasterId ? { masterPageId: defaultMasterId } : {})
		})
	}

	const insertAt = insertAfterIdx >= 0 ? insertAfterIdx + 1 : current.length
	const merged = [...current.slice(0, insertAt), ...created, ...current.slice(insertAt)]
	const arranged = arrangeEditorialPages(doc, { pagesOverride: merged })
	return { ...arranged, created }
}

/** Deletes a page (preventing deletion of the last remaining page) and reflows spreads cleanly. */
export function deleteEditorialPage(
	doc: StudioDocument,
	pageId: string,
	deleteContainedLayers = true
): { artboards: ArtboardSpec[]; layers: Layer[] } {
	const current = getEffectiveArtboards(doc)
	if (current.length <= 1) return { artboards: current, layers: doc.layers }
	const target = current.find((p) => p.id === pageId)
	if (!target) return { artboards: current, layers: doc.layers }

	const remaining = current.filter((p) => p.id !== pageId)
	const filteredLayers = deleteContainedLayers
		? doc.layers.filter((l) => !isLayerInsideArtboard(l, target))
		: doc.layers
	return arrangeEditorialPages({ ...doc, layers: filteredLayers }, { pagesOverride: remaining })
}

/** Moves a page to `targetIndex` and reflows facing spreads & artwork cleanly. */
export function reorderEditorialPage(
	doc: StudioDocument,
	pageId: string,
	targetIndex: number
): { artboards: ArtboardSpec[]; layers: Layer[] } {
	const current = getEffectiveArtboards(doc).map((a) => ({ ...a }))
	const fromIdx = current.findIndex((p) => p.id === pageId)
	if (fromIdx < 0) return { artboards: current, layers: doc.layers }
	const clampedTarget = Math.max(0, Math.min(current.length - 1, targetIndex))
	if (fromIdx === clampedTarget) return { artboards: current, layers: doc.layers }
	const [moved] = current.splice(fromIdx, 1)
	current.splice(clampedTarget, 0, moved!)
	return arrangeEditorialPages(doc, { pagesOverride: current })
}

/**
 * Resolves all inherited Master Page layers for a specific page into artboard coordinates,
 * substituting dynamic `{{page}}` / `{{page2}}` / `{{total}}` / `{{section}}` / `{{docName}}`
 * tokens and filtering out locally overridden master items (`overriddenMasterLayerIds`).
 */
export function resolvePageMasterLayers(
	doc: StudioDocument,
	page: ArtboardSpec,
	pageIndex: number
): { behind: Layer[]; above: Layer[] } {
	const behind: Layer[] = []
	const above: Layer[] = []
	if (!page.masterPageId || !doc.masterPages || doc.masterPages.length === 0) {
		return { behind, above }
	}
	const master = doc.masterPages.find((m) => m.id === page.masterPageId)
	if (!master || master.layers.length === 0) return { behind, above }

	const overridden = new Set(page.overriddenMasterLayerIds ?? [])
	const pageInfo = computePageNumberForIndex(doc, pageIndex)
	const halfW = master.facing ? master.width * 0.5 : master.width
	const isRightHalf = master.facing && (page.pageSide === 'right' || page.pageSide === 'single')

	for (const ml of master.layers) {
		if (!ml.visible || overridden.has(ml.id)) continue
		const lw = ml.width * Math.abs(ml.scaleX || 1)
		const centerX = ml.x + lw * 0.5
		if (master.facing) {
			// Assign left-half master items to verso (left) pages and right-half items to recto (right) pages
			if (isRightHalf && centerX < halfW) continue
			if (!isRightHalf && centerX >= halfW) continue
		}
		const localX = master.facing && isRightHalf ? ml.x - halfW : ml.x
		const localY = ml.y
		const materialized: Layer = {
			...ml,
			id: `${MASTER_LAYER_ID_PREFIX}${page.id}:${ml.id}`,
			x: page.x + localX,
			y: page.y + localY,
			locked: true
		}
		if (materialized.textStyle) {
			materialized.textStyle = {
				...materialized.textStyle,
				text: resolveEditorialTokens(materialized.textStyle.text, pageInfo, doc.name, page.name)
			}
		}
		if (ml.masterPlacement === 'above') {
			above.push(materialized)
		} else {
			behind.push(materialized)
		}
	}
	return { behind, above }
}

/** Collects materialized master layers across ALL pages for WebGL2 / Canvas2D rendering. */
export function resolveAllDocumentMasterLayers(doc: StudioDocument): {
	behind: Layer[]
	above: Layer[]
} {
	if (!doc.masterPages || doc.masterPages.length === 0) {
		return { behind: [], above: [] }
	}
	const pages = getEffectiveArtboards(doc)
	const behind: Layer[] = []
	const above: Layer[] = []
	for (let i = 0; i < pages.length; i++) {
		const res = resolvePageMasterLayers(doc, pages[i]!, i)
		if (res.behind.length > 0) behind.push(...res.behind)
		if (res.above.length > 0) above.push(...res.above)
	}
	return { behind, above }
}

/**
 * Ctrl+Shift+Click local override: clones a single inherited Master item onto `pageId` as an
 * editable local document layer and records `masterLayerId` in `page.overriddenMasterLayerIds`.
 */
export function overrideMasterLayerOnPage(
	doc: StudioDocument,
	pageId: string,
	masterLayerId: string
): { artboards: ArtboardSpec[]; layers: Layer[]; createdLayer: Layer | null } {
	const pages = getEffectiveArtboards(doc).map((a) => ({ ...a }))
	const pageIdx = pages.findIndex((p) => p.id === pageId)
	if (pageIdx < 0) return { artboards: pages, layers: doc.layers, createdLayer: null }
	const page = pages[pageIdx]!
	const resolved = resolvePageMasterLayers(doc, page, pageIdx)
	const expectedId = `${MASTER_LAYER_ID_PREFIX}${page.id}:${masterLayerId}`
	const match = [...resolved.behind, ...resolved.above].find((l) => l.id === expectedId)
	if (!match) return { artboards: pages, layers: doc.layers, createdLayer: null }

	const localCopy: Layer = structuredClone(match)
	localCopy.id = makeId('layer')
	localCopy.locked = false
	delete (localCopy as MasterLayer).masterPlacement

	const prevOverridden = page.overriddenMasterLayerIds ?? []
	pages[pageIdx] = {
		...page,
		overriddenMasterLayerIds: prevOverridden.includes(masterLayerId)
			? prevOverridden
			: [...prevOverridden, masterLayerId]
	}

	return {
		artboards: pages,
		layers: [...doc.layers, localCopy],
		createdLayer: localCopy
	}
}

/**
 * Computes exact artboard-pixel Trim, Bleed, Slug, Margin (mirrored on facing spreads!),
 * Column, and Baseline Grid geometry for a page.
 */
export function computePageGridGeometry(
	page: ArtboardSpec,
	printSettings: PrintDocSettings,
	dpi = 72,
	master?: MasterPageDef | null
): PageGridGeometry {
	const d = safeDocDpi(dpi)
	const side: 'single' | 'left' | 'right' = page.pageSide ?? 'single'
	const trimRect: Rect2D = { x: page.x, y: page.y, width: page.width, height: page.height }

	const bleed = printSettings.bleedMm
	const hasBleed = hasNonZeroInsets(bleed)
	// On facing spreads, suppress bleed along the shared inner spine edge so facing pages meet cleanly
	const bleedL = side === 'right' && printSettings.facingPages ? 0 : mmToPx(bleed.outside, d)
	const bleedR = side === 'left' && printSettings.facingPages ? 0 : mmToPx(bleed.outside, d)
	const bleedSingleL = side === 'single' ? mmToPx(bleed.inside, d) : bleedL
	const bleedSingleR = side === 'single' ? mmToPx(bleed.outside, d) : bleedR
	const bleedTop = mmToPx(bleed.top, d)
	const bleedBot = mmToPx(bleed.bottom, d)

	const bleedRect: Rect2D = {
		x: page.x - bleedSingleL,
		y: page.y - bleedTop,
		width: page.width + bleedSingleL + bleedSingleR,
		height: page.height + bleedTop + bleedBot
	}

	const slug = printSettings.slugMm
	const hasSlug = hasNonZeroInsets(slug)
	const slugL =
		side === 'right' && printSettings.facingPages
			? 0
			: mmToPx(side === 'single' ? slug.inside : slug.outside, d)
	const slugR = side === 'left' && printSettings.facingPages ? 0 : mmToPx(slug.outside, d)
	const slugTop = mmToPx(slug.top, d)
	const slugBot = mmToPx(slug.bottom, d)
	const slugRect: Rect2D = {
		x: bleedRect.x - slugL,
		y: bleedRect.y - slugTop,
		width: bleedRect.width + slugL + slugR,
		height: bleedRect.height + slugTop + slugBot
	}

	const margins: EdgeInsetsMm =
		page.marginsMm ?? master?.marginsMm ?? printSettings.defaultMarginsMm
	// Mirror inside/outside margins automatically for left (verso) vs. right (recto) pages!
	const mLeft = mmToPx(side === 'left' ? margins.outside : margins.inside, d)
	const mRight = mmToPx(side === 'left' ? margins.inside : margins.outside, d)
	const mTop = mmToPx(margins.top, d)
	const mBot = mmToPx(margins.bottom, d)

	const marginW = Math.max(16, page.width - mLeft - mRight)
	const marginH = Math.max(16, page.height - mTop - mBot)
	const marginRect: Rect2D = {
		x: page.x + mLeft,
		y: page.y + mTop,
		width: marginW,
		height: marginH
	}

	const cols = Math.max(
		1,
		Math.min(24, Math.round(page.columns ?? master?.columns ?? printSettings.defaultColumns ?? 1))
	)
	const gutterPx = Math.max(
		0,
		mmToPx(
			page.columnGutterMm ?? master?.columnGutterMm ?? printSettings.defaultColumnGutterMm ?? 4,
			d
		)
	)
	const totalGutter = gutterPx * Math.max(0, cols - 1)
	const colW = Math.max(4, (marginW - totalGutter) / cols)
	const columnRects: Rect2D[] = []
	for (let c = 0; c < cols; c++) {
		columnRects.push({
			x: marginRect.x + c * (colW + gutterPx),
			y: marginRect.y,
			width: colW,
			height: marginRect.height
		})
	}

	const baselineYs: number[] = []
	const bg = printSettings.baselineGrid
	if (bg && bg.incrementPt > 0) {
		const stepPx = Math.max(2, ptToPx(bg.incrementPt, d))
		const startOffset = mmToPx(bg.startMm, d)
		const originY = bg.relativeTo === 'margin' ? marginRect.y + startOffset : page.y + startOffset
		const maxY = page.y + page.height
		let y = originY
		let guard = 0
		while (y <= maxY + 0.5 && guard < 1000) {
			if (y >= page.y - 0.5) baselineYs.push(y)
			y += stepPx
			guard++
		}
	}

	return {
		pageId: page.id,
		pageSide: side,
		trimRect,
		bleedRect,
		slugRect,
		marginRect,
		columnRects,
		baselineYs,
		hasBleed,
		hasSlug
	}
}

/**
 * Computes human-friendly physical ruler intervals across `px`, `mm`, `cm`, `in`, and `pt`.
 * Ensures major labels stay ~64–140 screen pixels apart with exact metric/imperial subdivisions.
 */
export function computePhysicalRulerStep(
	zoom: number,
	unit: RulerUnit,
	dpi = 72,
	targetScreenPx = 80
): PhysicalRulerStep {
	const pxPerUnit = pixelsPerRulerUnit(unit, dpi)
	const rawUnits = targetScreenPx / Math.max(0.01, zoom * pxPerUnit)

	const candidates: ReadonlyArray<{ val: number; subs: number; dec: number }> =
		unit === 'in'
			? [
					{ val: 0.125, subs: 2, dec: 3 },
					{ val: 0.25, subs: 4, dec: 2 },
					{ val: 0.5, subs: 4, dec: 1 },
					{ val: 1, subs: 8, dec: 0 },
					{ val: 2, subs: 4, dec: 0 },
					{ val: 4, subs: 4, dec: 0 },
					{ val: 5, subs: 5, dec: 0 },
					{ val: 10, subs: 5, dec: 0 },
					{ val: 20, subs: 4, dec: 0 },
					{ val: 50, subs: 5, dec: 0 }
				]
			: unit === 'pt'
				? [
						{ val: 6, subs: 6, dec: 0 },
						{ val: 12, subs: 4, dec: 0 },
						{ val: 24, subs: 4, dec: 0 },
						{ val: 36, subs: 6, dec: 0 },
						{ val: 72, subs: 6, dec: 0 },
						{ val: 144, subs: 4, dec: 0 },
						{ val: 288, subs: 4, dec: 0 },
						{ val: 576, subs: 4, dec: 0 }
					]
				: unit === 'cm'
					? [
							{ val: 0.5, subs: 5, dec: 1 },
							{ val: 1, subs: 10, dec: 0 },
							{ val: 2, subs: 4, dec: 0 },
							{ val: 5, subs: 5, dec: 0 },
							{ val: 10, subs: 5, dec: 0 },
							{ val: 20, subs: 4, dec: 0 },
							{ val: 50, subs: 5, dec: 0 },
							{ val: 100, subs: 5, dec: 0 }
						]
					: [
							{ val: 1, subs: 2, dec: 0 },
							{ val: 2, subs: 2, dec: 0 },
							{ val: 5, subs: 5, dec: 0 },
							{ val: 10, subs: 5, dec: 0 },
							{ val: 20, subs: 4, dec: 0 },
							{ val: 25, subs: 5, dec: 0 },
							{ val: 50, subs: 5, dec: 0 },
							{ val: 100, subs: 5, dec: 0 },
							{ val: 200, subs: 4, dec: 0 },
							{ val: 250, subs: 5, dec: 0 },
							{ val: 500, subs: 5, dec: 0 },
							{ val: 1000, subs: 5, dec: 0 },
							{ val: 2000, subs: 4, dec: 0 },
							{ val: 5000, subs: 5, dec: 0 }
						]

	let picked = candidates[candidates.length - 1]!
	for (const c of candidates) {
		if (c.val >= rawUnits) {
			picked = c
			break
		}
	}

	return {
		unit,
		majorPx: picked.val * pxPerUnit,
		majorUnits: picked.val,
		subdivisions: picked.subs,
		decimals: picked.dec
	}
}
