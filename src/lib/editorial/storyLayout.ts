// Pure-TS Rich Story Layout, Multi-Frame Threading & Style Sheets Engine (M2)
// ---------------------------------------------------------------------------
// Description: Deterministic InDesign-class editorial text composition engine shared identically
// by WebGL2/Canvas2D rendering, IME canvas caret/selection hit-testing, SVG export, and Print PDF.
// Supports cascading Paragraph & Character Styles, multi-column & multi-frame threading, overset
// detection, Justify/Justify-All, Drop Caps, Baseline Grid snapping, Optical Margin Alignment,
// EN/FR syllable hyphenation, live Alpha-Silhouette Text Wrap, and Flatplan -> Live Frame materialization.

import { getEffectiveArtboards } from '../artboards'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { makeId } from '../id'
import type { Layer, StudioDocument } from '../types'
import {
	mmToPx,
	ptToPx,
	safeDocDpi,
	type CharacterStyleDef,
	type EditorialStory,
	type ParagraphStyleDef,
	type StoryFrameSpec,
	type StoryParagraph,
	type StoryRun
} from './editorialTypes'
import { computeBlockArtRect } from './flatplanEngine'
import { createDefaultPictureFrameSpec } from './pictureFrame'
import { getEffectivePrintSettings } from './spreadEngine'
import {
	buildVectorSceneFromTableSpec,
	computeTableDimensions,
	createDefaultTableSpec
} from './tableEngine'
import { serializeVectorSceneToSvg } from '../vector/svgCodec'
import {
	collectTextWrapObstacles,
	computeObstacleExclusionsForBand,
	subtractExclusionsFromSpan
} from './textWrap'

/** Default Zero-Purple Atelier editorial Paragraph Styles. */
export const DEFAULT_PARAGRAPH_STYLES: readonly ParagraphStyleDef[] = [
	{
		id: 'ps-h1',
		name: 'Heading 1',
		align: 'left',
		fontFamily: 'DM Serif Display',
		fontWeight: 400,
		italic: false,
		fontSize: 64,
		lineHeight: 1.08,
		color: '#1e1713',
		letterSpacing: -0.5,
		spaceBeforePx: 0,
		spaceAfterPx: 18,
		firstLineIndentPx: 0,
		leftIndentPx: 0,
		rightIndentPx: 0,
		dropCapLines: 0,
		opticalMarginAlignment: true,
		hyphenate: false,
		listKind: 'none'
	},
	{
		id: 'ps-deck',
		name: 'Deck',
		align: 'left',
		fontFamily: 'Libre Baskerville',
		fontWeight: 400,
		italic: true,
		fontSize: 26,
		lineHeight: 1.38,
		color: '#4a3f36',
		letterSpacing: 0,
		spaceBeforePx: 0,
		spaceAfterPx: 18,
		firstLineIndentPx: 0,
		leftIndentPx: 0,
		rightIndentPx: 0,
		dropCapLines: 0,
		opticalMarginAlignment: true,
		hyphenate: false,
		listKind: 'none'
	},
	{
		id: 'ps-body',
		name: 'Body',
		align: 'justify',
		fontFamily: 'Libre Baskerville',
		fontWeight: 400,
		italic: false,
		fontSize: 21,
		lineHeight: 1.52,
		color: '#221b16',
		letterSpacing: 0,
		spaceBeforePx: 0,
		spaceAfterPx: 12,
		firstLineIndentPx: 0,
		leftIndentPx: 0,
		rightIndentPx: 0,
		dropCapLines: 0,
		dropCapChars: 1,
		alignToBaselineGrid: false,
		opticalMarginAlignment: true,
		hyphenate: true,
		listKind: 'none'
	},
	{
		id: 'ps-quote',
		name: 'Pull Quote',
		align: 'left',
		fontFamily: 'DM Serif Display',
		fontWeight: 400,
		italic: true,
		fontSize: 36,
		lineHeight: 1.24,
		color: '#c4681e',
		letterSpacing: 0,
		spaceBeforePx: 12,
		spaceAfterPx: 14,
		firstLineIndentPx: 0,
		leftIndentPx: 18,
		rightIndentPx: 10,
		dropCapLines: 0,
		opticalMarginAlignment: true,
		hyphenate: false,
		listKind: 'none'
	},
	{
		id: 'ps-caption',
		name: 'Caption',
		align: 'left',
		fontFamily: 'Raleway',
		fontWeight: 500,
		italic: false,
		fontSize: 16,
		lineHeight: 1.38,
		color: '#5e5248',
		letterSpacing: 0.2,
		spaceBeforePx: 4,
		spaceAfterPx: 8,
		firstLineIndentPx: 0,
		leftIndentPx: 0,
		rightIndentPx: 0,
		dropCapLines: 0,
		opticalMarginAlignment: false,
		hyphenate: false,
		listKind: 'none'
	},
	{
		id: 'ps-folio',
		name: 'Folio',
		align: 'left',
		fontFamily: 'Source Code Pro',
		fontWeight: 600,
		italic: false,
		fontSize: 15,
		lineHeight: 1.25,
		color: '#5e5248',
		letterSpacing: 0.8,
		spaceBeforePx: 0,
		spaceAfterPx: 0,
		firstLineIndentPx: 0,
		leftIndentPx: 0,
		rightIndentPx: 0,
		dropCapLines: 0,
		opticalMarginAlignment: false,
		hyphenate: false,
		listKind: 'none'
	}
]

/** Default Zero-Purple Atelier editorial Character Styles. */
export const DEFAULT_CHARACTER_STYLES: readonly CharacterStyleDef[] = [
	{ id: 'cs-em', name: 'Emphasis', italic: true },
	{ id: 'cs-strong', name: 'Strong', fontWeight: 700 },
	{ id: 'cs-copper', name: 'Copper Accent', color: '#c4681e', fontWeight: 600 },
	{ id: 'cs-smallcaps', name: 'Small Caps', smallCaps: true, letterSpacing: 1.4 }
]

export function getEffectiveParagraphStyles(doc: StudioDocument): ParagraphStyleDef[] {
	return doc.paragraphStyles && doc.paragraphStyles.length > 0
		? doc.paragraphStyles
		: DEFAULT_PARAGRAPH_STYLES.map((s) => ({ ...s }))
}

export function getEffectiveCharacterStyles(doc: StudioDocument): CharacterStyleDef[] {
	return doc.characterStyles && doc.characterStyles.length > 0
		? doc.characterStyles
		: DEFAULT_CHARACTER_STYLES.map((s) => ({ ...s }))
}

export function createDefaultStoryFrameSpec(
	storyId: string,
	overrides?: Partial<StoryFrameSpec>
): StoryFrameSpec {
	return {
		storyId,
		columns: 1,
		gutterPx: 24,
		insetTopPx: 14,
		insetRightPx: 14,
		insetBottomPx: 14,
		insetLeftPx: 14,
		verticalAlign: 'top',
		ignoreTextWrap: false,
		...overrides
	}
}

export function createStoryFromText(
	text: string,
	opts?: { id?: string; name?: string; paragraphStyleId?: string; frameLayerIds?: string[] }
): EditorialStory {
	const rawParas = text.replace(/\r\n/g, '\n').split('\n')
	const paragraphs: StoryParagraph[] = rawParas.map((line) => ({
		id: makeId('sp'),
		paragraphStyleId: opts?.paragraphStyleId ?? 'ps-body',
		runs: [{ text: line }]
	}))
	return {
		id: opts?.id ?? makeId('story'),
		name: opts?.name ?? 'Editorial Story',
		paragraphs,
		frameLayerIds: opts?.frameLayerIds ?? []
	}
}

/** Flattens a rich `EditorialStory` into plain editable text (`\n` between paragraphs). */
export function storyToPlainText(story: EditorialStory): string {
	return story.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
}

/**
 * Updates an `EditorialStory`'s plain text while preserving existing per-paragraph styles
 * (paragraph `i` inherits previous paragraph `i`'s style, or the last known style for added lines).
 */
export function updateStoryPlainTextPreservingStyles(
	story: EditorialStory,
	nextText: string
): EditorialStory {
	const lines = nextText.replace(/\r\n/g, '\n').split('\n')
	const fallbackStyle = story.paragraphs[story.paragraphs.length - 1]?.paragraphStyleId ?? 'ps-body'
	const paragraphs: StoryParagraph[] = lines.map((line, i) => {
		const prev = story.paragraphs[i]
		const prevRun = prev?.runs[0]
		return {
			id: prev?.id ?? makeId('sp'),
			paragraphStyleId: prev?.paragraphStyleId ?? fallbackStyle,
			...(prev?.overrides ? { overrides: { ...prev.overrides } } : {}),
			runs: [
				{
					text: line,
					...(prevRun?.charStyleId ? { charStyleId: prevRun.charStyleId } : {}),
					...(prevRun?.overrides ? { overrides: { ...prevRun.overrides } } : {})
				}
			]
		}
	})
	return { ...story, paragraphs }
}

export interface ResolvedRunStyle {
	fontFamily: string
	fontWeight: number
	italic: boolean
	fontSize: number
	lineHeight: number
	color: string
	letterSpacing: number
	baselineShift: number
	underline: boolean
	strikethrough: boolean
	allCaps: boolean
	smallCaps: boolean
}

/** Resolves effective `ParagraphStyleDef` following `basedOnId` inheritance chains safely. */
export function resolveParagraphStyle(
	styleId: string | undefined,
	stylesMap: Map<string, ParagraphStyleDef>,
	overrides?: Partial<Omit<ParagraphStyleDef, 'id' | 'name' | 'basedOnId'>>
): ParagraphStyleDef {
	const chain: ParagraphStyleDef[] = []
	const visited = new Set<string>()
	let curId = styleId
	while (curId && !visited.has(curId)) {
		visited.add(curId)
		const found = stylesMap.get(curId)
		if (!found) break
		chain.push(found)
		curId = found.basedOnId
	}
	// Only inherit from immutable neutral defaults when the requested style exists (prevents editing Body from leaking Drop Cap into unrelated styles!)
	const base =
		chain.length > 0
			? DEFAULT_PARAGRAPH_STYLES[2]!
			: (stylesMap.get('ps-body') ?? DEFAULT_PARAGRAPH_STYLES[2]!)
	let merged: ParagraphStyleDef = { ...base, dropCapLines: 0 }
	for (let i = chain.length - 1; i >= 0; i--) {
		merged = { ...merged, ...chain[i]! }
	}
	if (overrides) merged = { ...merged, ...overrides }
	return merged
}

export function resolveRunStyle(
	pStyle: ParagraphStyleDef,
	run: StoryRun,
	charStylesMap: Map<string, CharacterStyleDef>
): ResolvedRunStyle {
	const cStyle = run.charStyleId ? charStylesMap.get(run.charStyleId) : undefined
	const ov = run.overrides
	return {
		fontFamily: ov?.fontFamily ?? cStyle?.fontFamily ?? pStyle.fontFamily,
		fontWeight: ov?.fontWeight ?? cStyle?.fontWeight ?? pStyle.fontWeight,
		italic: ov?.italic ?? cStyle?.italic ?? pStyle.italic,
		fontSize: ov?.fontSize ?? cStyle?.fontSize ?? pStyle.fontSize,
		lineHeight: pStyle.lineHeight,
		color: ov?.color ?? cStyle?.color ?? pStyle.color,
		letterSpacing: ov?.letterSpacing ?? cStyle?.letterSpacing ?? pStyle.letterSpacing,
		baselineShift: ov?.baselineShift ?? cStyle?.baselineShift ?? 0,
		underline: ov?.underline ?? cStyle?.underline ?? false,
		strikethrough: ov?.strikethrough ?? cStyle?.strikethrough ?? false,
		allCaps: ov?.allCaps ?? cStyle?.allCaps ?? false,
		smallCaps: ov?.smallCaps ?? cStyle?.smallCaps ?? false
	}
}

export function buildFontCss(style: ResolvedRunStyle, sizeOverride?: number): string {
	const italic = style.italic ? 'italic ' : ''
	const size = Math.max(4, sizeOverride ?? style.fontSize)
	return `${italic}${style.fontWeight} ${size}px "${style.fontFamily}", Georgia, serif`
}

export type MeasureTextFn = (text: string, style: ResolvedRunStyle, sizeOverride?: number) => number

let sharedMeasureCtx: CanvasRenderingContext2D | null = null

export function createDefaultMeasureTextFn(): MeasureTextFn {
	return (text, style, sizeOverride) => {
		const size = Math.max(4, sizeOverride ?? style.fontSize)
		const effectiveText = style.allCaps || style.smallCaps ? text.toUpperCase() : text
		const effectiveSize = style.smallCaps ? size * 0.82 : size
		if (typeof document !== 'undefined') {
			if (!sharedMeasureCtx) {
				const c = document.createElement('canvas')
				c.width = 4
				c.height = 4
				sharedMeasureCtx = c.getContext('2d')
			}
			if (sharedMeasureCtx) {
				sharedMeasureCtx.font = buildFontCss(style, effectiveSize)
				const base = sharedMeasureCtx.measureText(effectiveText).width
				return base + Math.max(0, effectiveText.length - 1) * (style.letterSpacing || 0)
			}
		}
		// Pure-TS deterministic character width heuristic for Node unit tests
		let w = 0
		for (let i = 0; i < effectiveText.length; i++) {
			const ch = effectiveText[i]!
			if (ch === ' ') w += effectiveSize * 0.28
			else if ("ilI1|.,:;'!`".includes(ch)) w += effectiveSize * 0.28
			else if ('mwMW@'.includes(ch)) w += effectiveSize * 0.84
			else if (ch >= 'A' && ch <= 'Z') w += effectiveSize * 0.66
			else w += effectiveSize * 0.54
		}
		return w + Math.max(0, effectiveText.length - 1) * (style.letterSpacing || 0)
	}
}

const VOWELS = 'aeiouyàâäéèêëîïôöùûüœæAEIOUYÀÂÄÉÈÊËÎÏÔÖÙÛÜŒÆ'
const INSEPARABLE_PAIRS = new Set([
	'ch',
	'ph',
	'th',
	'sh',
	'gn',
	'qu',
	'bl',
	'br',
	'cl',
	'cr',
	'dr',
	'fl',
	'fr',
	'gl',
	'gr',
	'pl',
	'pr',
	'tr',
	'vr'
])

/**
 * Compact pure-TS EN + FR syllable hyphenation splitter (zero external deps).
 * Returns candidate split indices (each >= 2 chars from start and >= 3 chars before end).
 */
export function findHyphenationPoints(word: string): number[] {
	const clean = word.replace(/[^A-Za-zÀ-ÿœæŒÆ'-]/g, '')
	if (clean.length < 6) return []
	const pts: number[] = []
	const lower = word.toLowerCase()
	for (let i = 2; i <= word.length - 3; i++) {
		const prev = lower[i - 1]!
		const cur = lower[i]!
		const next = lower[i + 1] ?? ''
		const prevV = VOWELS.includes(prev)
		const curV = VOWELS.includes(cur)
		const nextV = VOWELS.includes(next)
		if (prev === '-' || cur === '-') continue
		// V | CV (classic French & English open-syllable break)
		if (prevV && !curV && nextV) {
			pts.push(i)
			continue
		}
		// VC | CV (split double consonants unless inseparable digraph like 'ch', 'tr', 'pl')
		if (!prevV && !curV && !INSEPARABLE_PAIRS.has(prev + cur) && i >= 3) {
			pts.push(i)
		}
	}
	return pts
}

const HANG_LEFT_CHARS = new Set(['“', '‘', '«', '"', "'", '('])
const HANG_RIGHT_CHARS = new Set(['-', '–', '—', '.', ',', ';', ':', '”', '’', '»', '"', "'"])

export interface PositionedStoryRun {
	text: string
	x: number
	y: number
	baselineY: number
	width: number
	height: number
	style: ResolvedRunStyle
	fontSizeOverride?: number
	paragraphIndex: number
	startOffset: number
	endOffset: number
	isHyphen?: boolean
	isDropCap?: boolean
	isListMarker?: boolean
}

export interface PositionedStoryLine {
	frameLayerId: string
	columnIndex: number
	x: number
	y: number
	baselineY: number
	width: number
	height: number
	paragraphIndex: number
	startOffset: number
	endOffset: number
	runs: PositionedStoryRun[]
}

export interface StoryFrameLayoutResult {
	frameLayerId: string
	lines: PositionedStoryLine[]
	overset: boolean
	startOffset: number
	endOffset: number
}

export interface StoryLayoutResult {
	storyId: string
	frames: StoryFrameLayoutResult[]
	framesById: Map<string, StoryFrameLayoutResult>
	overset: boolean
	totalChars: number
}

interface WordToken {
	text: string
	isSpace: boolean
	style: ResolvedRunStyle
	paragraphIndex: number
	paragraphStyle: ParagraphStyleDef
	startOffset: number
	endOffset: number
	isParagraphStart: boolean
	isParagraphEnd: boolean
	listMarker?: string
	dropCapText?: string
	dropCapLines?: number
}

function tokenizeStory(
	story: EditorialStory,
	pStylesMap: Map<string, ParagraphStyleDef>,
	cStylesMap: Map<string, CharacterStyleDef>
): { tokens: WordToken[]; totalChars: number } {
	const tokens: WordToken[] = []
	let offset = 0
	let numberedCounter = 0

	for (let pIdx = 0; pIdx < story.paragraphs.length; pIdx++) {
		const para = story.paragraphs[pIdx]!
		const pStyle = resolveParagraphStyle(para.paragraphStyleId, pStylesMap, para.overrides)
		if (pStyle.listKind === 'numbered') numberedCounter += 1
		else numberedCounter = 0

		const listMarker =
			pStyle.listKind === 'bullet'
				? '• '
				: pStyle.listKind === 'numbered'
					? `${numberedCounter}. `
					: undefined

		const paraRuns: StoryRun[] = para.runs.length > 0 ? para.runs : [{ text: '' }]
		const fullParaText = paraRuns.map((r) => r.text).join('')
		const wantDropCap =
			(pStyle.dropCapLines ?? 0) >= 2 &&
			!listMarker &&
			fullParaText.trim().length > (pStyle.dropCapChars ?? 1)
		const dropCapCount = wantDropCap ? Math.max(1, Math.min(3, pStyle.dropCapChars ?? 1)) : 0
		let dropCapConsumed = 0
		let emittedAnyInPara = false

		for (let rIdx = 0; rIdx < paraRuns.length; rIdx++) {
			const run = paraRuns[rIdx]!
			const rStyle = resolveRunStyle(pStyle, run, cStylesMap)
			let txt = run.text
			let runOffset = offset

			if (dropCapCount > dropCapConsumed && txt.length > 0) {
				const take = Math.min(dropCapCount - dropCapConsumed, txt.length)
				const dcStr = txt.slice(0, take)
				tokens.push({
					text: '',
					isSpace: false,
					style: rStyle,
					paragraphIndex: pIdx,
					paragraphStyle: pStyle,
					startOffset: runOffset,
					endOffset: runOffset + take,
					isParagraphStart: !emittedAnyInPara,
					isParagraphEnd: false,
					dropCapText: dcStr,
					dropCapLines: Math.max(2, Math.min(6, Math.round(pStyle.dropCapLines ?? 2)))
				})
				emittedAnyInPara = true
				dropCapConsumed += take
				txt = txt.slice(take)
				runOffset += take
			}

			// Split run into alternating words and whitespace runs
			const re = /(\s+|\S+)/g
			let m: RegExpExecArray | null
			while ((m = re.exec(txt)) !== null) {
				const seg = m[0]!
				const isSpace = /^\s+$/.test(seg)
				tokens.push({
					text: seg,
					isSpace,
					style: rStyle,
					paragraphIndex: pIdx,
					paragraphStyle: pStyle,
					startOffset: runOffset + m.index,
					endOffset: runOffset + m.index + seg.length,
					isParagraphStart: !emittedAnyInPara,
					isParagraphEnd: false,
					listMarker: !emittedAnyInPara ? listMarker : undefined
				})
				emittedAnyInPara = true
			}
			offset += run.text.length
		}

		// Empty paragraph placeholder token so blank lines occupy height & remain editable
		if (!emittedAnyInPara) {
			const rStyle = resolveRunStyle(pStyle, { text: '' }, cStylesMap)
			tokens.push({
				text: '',
				isSpace: false,
				style: rStyle,
				paragraphIndex: pIdx,
				paragraphStyle: pStyle,
				startOffset: offset,
				endOffset: offset,
				isParagraphStart: true,
				isParagraphEnd: true,
				listMarker
			})
		} else {
			tokens[tokens.length - 1]!.isParagraphEnd = true
		}

		// Account for '\n' separator between paragraphs
		if (pIdx < story.paragraphs.length - 1) offset += 1
	}

	return { tokens, totalChars: offset }
}

function snapBaselineToGrid(
	baselineArtY: number,
	minTopArtY: number,
	ascentPx: number,
	gridStartArtY: number,
	gridStepPx: number
): number {
	if (gridStepPx < 2) return baselineArtY
	const k = Math.ceil((baselineArtY - gridStartArtY - 0.01) / gridStepPx)
	let snapped = gridStartArtY + k * gridStepPx
	while (snapped - ascentPx < minTopArtY - 0.5) {
		snapped += gridStepPx
	}
	return snapped
}

/**
 * Lays out an `EditorialStory` across all linked `story.frameLayerIds` with multi-column flow,
 * live text-wrap obstacles (including alpha silhouettes), Drop Caps, Justification, Baseline Grid,
 * Optical Margins, and EN/FR Hyphenation.
 */
export function layoutEditorialStory(
	doc: StudioDocument,
	story: EditorialStory,
	measureText: MeasureTextFn = createDefaultMeasureTextFn()
): StoryLayoutResult {
	const pStyles = getEffectiveParagraphStyles(doc)
	const cStyles = getEffectiveCharacterStyles(doc)
	const pStylesMap = new Map(pStyles.map((s) => [s.id, s]))
	const cStylesMap = new Map(cStyles.map((s) => [s.id, s]))
	const { tokens, totalChars } = tokenizeStory(story, pStylesMap, cStylesMap)

	const ps = getEffectivePrintSettings(doc)
	const dpi = safeDocDpi(doc.dpi)
	const gridStepPx = ptToPx(ps.baselineGrid.incrementPt || 12, dpi)
	const gridOffsetMmPx = mmToPx(ps.baselineGrid.startMm || 0, dpi)
	const pages = getEffectiveArtboards(doc)
	const layersById = new Map(doc.layers.map((l) => [l.id, l]))

	const frameResults: StoryFrameLayoutResult[] = []
	const framesById = new Map<string, StoryFrameLayoutResult>()

	// Working queue of tokens so hyphenation can cleanly push the remainder word back to front
	const queue: WordToken[] = [...tokens]
	let qIdx = 0

	// Drop-cap active box state across lines within the same paragraph
	let activeDropCap: {
		paragraphIndex: number
		remainingLines: number
		indentPx: number
	} | null = null

	for (let fIdx = 0; fIdx < story.frameLayerIds.length; fIdx++) {
		const frameId = story.frameLayerIds[fIdx]!
		const layer = layersById.get(frameId)
		if (!layer || !layer.storyFrame) continue

		const spec = layer.storyFrame
		const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
		const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
		const frameW = Math.max(24, layer.width)
		const frameH = Math.max(24, layer.height)
		const insetL = Math.max(0, spec.insetLeftPx)
		const insetR = Math.max(0, spec.insetRightPx)
		const insetT = Math.max(0, spec.insetTopPx)
		const insetB = Math.max(0, spec.insetBottomPx)
		const innerW = Math.max(16, frameW - insetL - insetR)
		const innerH = Math.max(16, frameH - insetT - insetB)
		const cols = Math.max(1, Math.min(8, Math.round(spec.columns || 1)))
		const gutter = Math.max(0, spec.gutterPx || 0)
		const colW = Math.max(16, (innerW - gutter * (cols - 1)) / cols)

		const obstacles = spec.ignoreTextWrap ? [] : collectTextWrapObstacles(doc, layer.id)

		// Find owning page origin for baseline grid alignment
		const ownerPage =
			pages.find(
				(p) =>
					layer.x + frameW * absSx * 0.5 >= p.x &&
					layer.x + frameW * absSx * 0.5 <= p.x + p.width &&
					layer.y + frameH * absSy * 0.5 >= p.y &&
					layer.y + frameH * absSy * 0.5 <= p.y + p.height
			) ?? pages[0]
		const gridStartArtY = (ownerPage?.y ?? 0) + gridOffsetMmPx

		const frameLines: PositionedStoryLine[] = []
		const frameStartOffset = qIdx < queue.length ? queue[qIdx]!.startOffset : totalChars
		let prevParagraphIndex = -1

		for (let col = 0; col < cols; col++) {
			const colLocalX0 = insetL + col * (colW + gutter)
			const colLocalX1 = colLocalX0 + colW
			let cursorY = insetT

			let guard = 0
			while (qIdx < queue.length && cursorY < insetT + innerH && guard < 4000) {
				guard++
				const peek = queue[qIdx]!
				const pStyle = peek.paragraphStyle
				const linePx = Math.max(8, peek.style.fontSize * Math.max(0.85, pStyle.lineHeight || 1.4))
				const ascentPx = peek.style.fontSize * 0.82

				// Add paragraph spaceBefore when starting a new paragraph (not at top of column)
				if (
					peek.isParagraphStart &&
					prevParagraphIndex !== -1 &&
					peek.paragraphIndex !== prevParagraphIndex
				) {
					cursorY += Math.max(0, pStyle.spaceBeforePx || 0)
				}

				if (activeDropCap && activeDropCap.paragraphIndex !== peek.paragraphIndex) {
					activeDropCap = null
				}

				// Baseline grid snapping if enabled on this paragraph style
				let lineTopY = cursorY
				let baselineY = lineTopY + ascentPx
				if (pStyle.alignToBaselineGrid && gridStepPx >= 4) {
					const snappedArtBase = snapBaselineToGrid(
						layer.y + baselineY * absSy,
						layer.y + cursorY * absSy,
						ascentPx * absSy,
						gridStartArtY,
						gridStepPx
					)
					baselineY = (snappedArtBase - layer.y) / absSy
					lineTopY = baselineY - ascentPx
				}

				if (lineTopY + linePx > insetT + innerH + 1) {
					// Column full -> advance to next column or next threaded frame!
					break
				}

				// Query wrap obstacles across this horizontal line band in artboard space (honoring layer.scaleX/Y!)
				const bandArtTop = layer.y + lineTopY * absSy
				const bandArtBot = bandArtTop + linePx * absSy
				const colArtX0 = layer.x + colLocalX0 * absSx
				const colArtX1 = layer.x + colLocalX1 * absSx
				const exclusions =
					obstacles.length > 0
						? computeObstacleExclusionsForBand(
								obstacles,
								bandArtTop,
								bandArtBot,
								colArtX0,
								colArtX1
							)
						: []
				const slotsArt = subtractExclusionsFromSpan(
					colArtX0,
					colArtX1,
					exclusions,
					Math.max(24, peek.style.fontSize * 1.5) * absSx
				)

				if (slotsArt.length === 0) {
					// Entire line band is blocked (e.g. jump-object or full-width photo) -> advance down!
					cursorY = lineTopY + Math.max(6, Math.min(linePx * 0.65, 16))
					continue
				}

				let anyPlacedOnBand = false
				let paragraphEndedOnBand = false

				for (let sIdx = 0; sIdx < slotsArt.length && qIdx < queue.length; sIdx++) {
					const slot = slotsArt[sIdx]!
					const slotLocalX0 = (slot.x0 - layer.x) / absSx
					const slotLocalX1 = (slot.x1 - layer.x) / absSx

					const firstTok = queue[qIdx]!
					const curPIdx = firstTok.paragraphIndex
					const curPStyle = firstTok.paragraphStyle

					const leftIndent = Math.max(0, curPStyle.leftIndentPx || 0)
					const rightIndent = Math.max(0, curPStyle.rightIndentPx || 0)
					const firstIndent =
						firstTok.isParagraphStart && sIdx === 0 ? curPStyle.firstLineIndentPx || 0 : 0
					const dcIndent =
						activeDropCap && activeDropCap.paragraphIndex === curPIdx && sIdx === 0
							? activeDropCap.indentPx
							: 0

					let availX0 = slotLocalX0 + (sIdx === 0 ? leftIndent + firstIndent + dcIndent : 0)
					const availX1 = slotLocalX1 - (sIdx === slotsArt.length - 1 ? rightIndent : 0)
					let availW = availX1 - availX0
					if (availW < Math.max(18, firstTok.style.fontSize)) continue

					const lineRuns: PositionedStoryRun[] = []
					let lineUsedW = 0
					let pendingSpace: WordToken | null = null
					let slotEndedParagraph = false
					let placedDropCapRun: PositionedStoryRun | null = null

					// Emit Drop Cap token if at start of paragraph
					if (firstTok.dropCapText && firstTok.dropCapLines) {
						const dcLines = firstTok.dropCapLines
						const dcSize =
							firstTok.style.fontSize * (dcLines * (curPStyle.lineHeight || 1.4) * 0.78)
						const dcW = measureText(firstTok.dropCapText, firstTok.style, dcSize)
						const dcPad = Math.max(6, firstTok.style.fontSize * 0.35)
						placedDropCapRun = {
							text: firstTok.dropCapText,
							x: availX0,
							y: lineTopY,
							baselineY: lineTopY + linePx * (dcLines - 1) + ascentPx,
							width: dcW,
							height: linePx * dcLines,
							style: firstTok.style,
							fontSizeOverride: dcSize,
							paragraphIndex: curPIdx,
							startOffset: firstTok.startOffset,
							endOffset: firstTok.endOffset,
							isDropCap: true
						}
						activeDropCap = {
							paragraphIndex: curPIdx,
							remainingLines: dcLines,
							indentPx: dcW + dcPad
						}
						availX0 += dcW + dcPad
						availW = Math.max(12, availX1 - availX0)
						qIdx++
					}

					// Optional list bullet / number marker
					if (qIdx < queue.length && queue[qIdx]!.listMarker && sIdx === 0) {
						const mkTok = queue[qIdx]!
						const mkW = measureText(mkTok.listMarker!, mkTok.style)
						lineRuns.push({
							text: mkTok.listMarker!,
							x: availX0,
							y: lineTopY,
							baselineY,
							width: mkW,
							height: linePx,
							style: mkTok.style,
							paragraphIndex: curPIdx,
							startOffset: mkTok.startOffset,
							endOffset: mkTok.startOffset,
							isListMarker: true
						})
						lineUsedW += mkW
					}

					// Empty paragraph token
					if (
						qIdx < queue.length &&
						queue[qIdx]!.paragraphIndex === curPIdx &&
						queue[qIdx]!.text === '' &&
						queue[qIdx]!.isParagraphEnd
					) {
						const emptyTok = queue[qIdx]!
						qIdx++
						frameLines.push({
							frameLayerId: layer.id,
							columnIndex: col,
							x: availX0,
							y: lineTopY,
							baselineY,
							width: 0,
							height: linePx,
							paragraphIndex: curPIdx,
							startOffset: emptyTok.startOffset,
							endOffset: emptyTok.endOffset,
							runs: placedDropCapRun ? [placedDropCapRun, ...lineRuns] : lineRuns
						})
						anyPlacedOnBand = true
						paragraphEndedOnBand = true
						prevParagraphIndex = curPIdx
						break
					}

					// Skip leading whitespace at the beginning of a wrapped line
					while (
						qIdx < queue.length &&
						queue[qIdx]!.paragraphIndex === curPIdx &&
						queue[qIdx]!.isSpace &&
						lineRuns.length === 0
					) {
						const spTok = queue[qIdx]!
						qIdx++
						if (spTok.isParagraphEnd) {
							slotEndedParagraph = true
							break
						}
					}

					// Pack words greedily into `[availX0, availX1]` with optional EN/FR hyphenation
					while (qIdx < queue.length && !slotEndedParagraph) {
						const tok = queue[qIdx]!
						if (tok.paragraphIndex !== curPIdx) break
						if (tok.isSpace) {
							pendingSpace = tok
							qIdx++
							if (tok.isParagraphEnd) {
								slotEndedParagraph = true
								break
							}
							continue
						}

						const spaceW = pendingSpace ? measureText(' ', pendingSpace.style) : 0
						const wordW = measureText(tok.text, tok.style)
						const neededW = (lineRuns.length > 0 ? spaceW : 0) + wordW

						if (lineUsedW + neededW <= availW + 0.5) {
							if (pendingSpace && lineRuns.length > 0) {
								lineRuns.push({
									text: ' ',
									x: availX0 + lineUsedW,
									y: lineTopY,
									baselineY,
									width: spaceW,
									height: linePx,
									style: pendingSpace.style,
									paragraphIndex: curPIdx,
									startOffset: pendingSpace.startOffset,
									endOffset: pendingSpace.endOffset
								})
								lineUsedW += spaceW
							}
							pendingSpace = null
							lineRuns.push({
								text: tok.text,
								x: availX0 + lineUsedW,
								y: lineTopY,
								baselineY,
								width: wordW,
								height: linePx,
								style: tok.style,
								paragraphIndex: curPIdx,
								startOffset: tok.startOffset,
								endOffset: tok.endOffset
							})
							lineUsedW += wordW
							qIdx++
							if (tok.isParagraphEnd) {
								slotEndedParagraph = true
								break
							}
						} else {
							// Try EN/FR syllable hyphenation if enabled
							let hyphenated = false
							if (curPStyle.hyphenate && tok.text.length >= 6) {
								const hyPts = findHyphenationPoints(tok.text)
								const remainW =
									availW - lineUsedW - (pendingSpace && lineRuns.length > 0 ? spaceW : 0)
								for (let h = hyPts.length - 1; h >= 0; h--) {
									const splitAt = hyPts[h]!
									const headText = `${tok.text.slice(0, splitAt)}-`
									const headW = measureText(headText, tok.style)
									if (headW <= remainW + 0.5) {
										if (pendingSpace && lineRuns.length > 0) {
											lineRuns.push({
												text: ' ',
												x: availX0 + lineUsedW,
												y: lineTopY,
												baselineY,
												width: spaceW,
												height: linePx,
												style: pendingSpace.style,
												paragraphIndex: curPIdx,
												startOffset: pendingSpace.startOffset,
												endOffset: pendingSpace.endOffset
											})
											lineUsedW += spaceW
										}
										pendingSpace = null
										lineRuns.push({
											text: headText,
											x: availX0 + lineUsedW,
											y: lineTopY,
											baselineY,
											width: headW,
											height: linePx,
											style: tok.style,
											paragraphIndex: curPIdx,
											startOffset: tok.startOffset,
											endOffset: tok.startOffset + splitAt,
											isHyphen: true
										})
										lineUsedW += headW
										// Replace current token with tail remainder for next line/slot!
										queue[qIdx] = {
											...tok,
											text: tok.text.slice(splitAt),
											startOffset: tok.startOffset + splitAt,
											isParagraphStart: false,
											listMarker: undefined
										}
										hyphenated = true
										break
									}
								}
							}

							if (!hyphenated && lineRuns.length === 0 && sIdx === slotsArt.length - 1) {
								// Force at least one word onto the final slot of a band so layout never infinite-loops
								lineRuns.push({
									text: tok.text,
									x: availX0,
									y: lineTopY,
									baselineY,
									width: wordW,
									height: linePx,
									style: tok.style,
									paragraphIndex: curPIdx,
									startOffset: tok.startOffset,
									endOffset: tok.endOffset
								})
								lineUsedW = wordW
								qIdx++
								if (tok.isParagraphEnd) slotEndedParagraph = true
							}
							break
						}
					}

					if (lineRuns.length === 0 && !placedDropCapRun) continue

					// Alignment & Justification + Optical Margin Alignment
					const isLastLineOfParagraph =
						slotEndedParagraph || qIdx >= queue.length || queue[qIdx]!.paragraphIndex !== curPIdx
					const align = curPStyle.align
					const freeW = Math.max(0, availW - lineUsedW)

					// Optical Margin Alignment: subtly hang opening quote on left / trailing punctuation on right
					let opticalLeftShift = 0
					let opticalRightBonus = 0
					if (curPStyle.opticalMarginAlignment && lineRuns.length > 0) {
						const firstCh = lineRuns[0]!.text[0] ?? ''
						const lastRun = lineRuns[lineRuns.length - 1]!
						const lastCh = lastRun.text[lastRun.text.length - 1] ?? ''
						if (HANG_LEFT_CHARS.has(firstCh)) {
							opticalLeftShift = -lastRun.style.fontSize * 0.28
						}
						if (HANG_RIGHT_CHARS.has(lastCh)) {
							opticalRightBonus = lastRun.style.fontSize * 0.26
						}
					}

					if ((align === 'justify' && !isLastLineOfParagraph) || align === 'justify-all') {
						const spaceRuns = lineRuns.filter((r) => r.text === ' ' && !r.isListMarker)
						const targetExtra = freeW + opticalRightBonus - opticalLeftShift
						// Cap justification expansion per space to avoid awkward rivers on tiny wrap islands
						const maxPerSpace = firstTok.style.fontSize * 1.15
						if (spaceRuns.length > 0 && targetExtra > 0.5) {
							const perSpace = Math.min(maxPerSpace, targetExtra / spaceRuns.length)
							let shift = opticalLeftShift
							for (const run of lineRuns) {
								run.x += shift
								if (run.text === ' ' && !run.isListMarker) {
									run.width += perSpace
									shift += perSpace
								}
							}
							lineUsedW += perSpace * spaceRuns.length
						} else if (opticalLeftShift !== 0) {
							for (const run of lineRuns) run.x += opticalLeftShift
						}
					} else if (align === 'center') {
						const dx = freeW * 0.5
						for (const run of lineRuns) run.x += dx
					} else if (align === 'right') {
						const dx = freeW + opticalRightBonus
						for (const run of lineRuns) run.x += dx
					} else if (opticalLeftShift !== 0) {
						for (const run of lineRuns) run.x += opticalLeftShift
					}

					const finalRuns = placedDropCapRun ? [placedDropCapRun, ...lineRuns] : lineRuns
					const lineStart = finalRuns[0]!.startOffset
					const lineEnd = finalRuns[finalRuns.length - 1]!.endOffset
					frameLines.push({
						frameLayerId: layer.id,
						columnIndex: col,
						x: availX0,
						y: lineTopY,
						baselineY,
						width: lineUsedW,
						height: linePx,
						paragraphIndex: curPIdx,
						startOffset: lineStart,
						endOffset: lineEnd,
						runs: finalRuns
					})

					anyPlacedOnBand = true
					prevParagraphIndex = curPIdx
					if (isLastLineOfParagraph) {
						paragraphEndedOnBand = true
						break
					}
				}

				if (anyPlacedOnBand) {
					if (activeDropCap) {
						activeDropCap.remainingLines -= 1
						if (activeDropCap.remainingLines <= 0) activeDropCap = null
					}
					cursorY = lineTopY + linePx
					if (paragraphEndedOnBand) {
						cursorY += Math.max(0, pStyle.spaceAfterPx || 0)
					}
				} else {
					cursorY = lineTopY + Math.max(6, linePx * 0.5)
				}
			}
		}

		// Vertical alignment (middle / bottom) when single column or all columns fit with room
		if (spec.verticalAlign !== 'top' && frameLines.length > 0) {
			const maxBottom = frameLines.reduce((m, ln) => Math.max(m, ln.y + ln.height), insetT)
			const extraY = Math.max(0, insetT + innerH - maxBottom)
			const dy = spec.verticalAlign === 'middle' ? extraY * 0.5 : extraY
			if (dy > 0.5) {
				for (const ln of frameLines) {
					ln.y += dy
					ln.baselineY += dy
					for (const r of ln.runs) {
						r.y += dy
						r.baselineY += dy
					}
				}
			}
		}

		const isLastFrame = fIdx === story.frameLayerIds.length - 1
		const frameEndOffset =
			frameLines.length > 0 ? frameLines[frameLines.length - 1]!.endOffset : frameStartOffset
		const res: StoryFrameLayoutResult = {
			frameLayerId: layer.id,
			lines: frameLines,
			overset: isLastFrame && qIdx < queue.length,
			startOffset: frameStartOffset,
			endOffset: frameEndOffset
		}
		frameResults.push(res)
		framesById.set(layer.id, res)
	}

	return {
		storyId: story.id,
		frames: frameResults,
		framesById,
		overset: qIdx < queue.length,
		totalChars
	}
}

/** Hit-tests an artboard coordinate `(artX, artY)` inside a story frame to the nearest character offset. */
export function hitTestStoryFramePoint(
	layer: Layer,
	frameLayout: StoryFrameLayoutResult,
	artX: number,
	artY: number,
	measureText: MeasureTextFn = createDefaultMeasureTextFn()
): number {
	const lx = (artX - layer.x) / Math.max(0.01, Math.abs(layer.scaleX || 1))
	const ly = (artY - layer.y) / Math.max(0.01, Math.abs(layer.scaleY || 1))
	if (frameLayout.lines.length === 0) return frameLayout.startOffset

	// Find closest line vertically (preferring matching column horizontally)
	let bestLine = frameLayout.lines[0]!
	let bestScore = Infinity
	for (const ln of frameLayout.lines) {
		const cy = ln.y + ln.height * 0.5
		const dy = Math.abs(ly - cy)
		const dx =
			lx < ln.x
				? ln.x - lx
				: lx > ln.x + Math.max(24, ln.width)
					? lx - (ln.x + Math.max(24, ln.width))
					: 0
		const score = dy * 2.5 + dx * 0.6
		if (score < bestScore) {
			bestScore = score
			bestLine = ln
		}
	}

	if (bestLine.runs.length === 0) return bestLine.startOffset

	for (const run of bestLine.runs) {
		if (run.isListMarker) continue
		if (lx <= run.x + run.width) {
			const relX = Math.max(0, lx - run.x)
			const rawLen = Math.max(0, run.endOffset - run.startOffset)
			let bestOff = run.startOffset
			let prevW = 0
			for (let i = 1; i <= rawLen; i++) {
				const subW = measureText(run.text.slice(0, i), run.style, run.fontSizeOverride)
				if (relX < (prevW + subW) * 0.5) return run.startOffset + i - 1
				prevW = subW
				bestOff = run.startOffset + i
			}
			return bestOff
		}
	}
	return bestLine.endOffset
}

/** Computes exact local-frame caret rectangle for a given global character offset. */
export function getStoryCaretRect(
	frameLayout: StoryFrameLayoutResult,
	charOffset: number,
	measureText: MeasureTextFn = createDefaultMeasureTextFn()
): { x: number; y: number; height: number } | null {
	if (frameLayout.lines.length === 0) {
		return { x: 14, y: 14, height: 24 }
	}
	let targetLine = frameLayout.lines[frameLayout.lines.length - 1]!
	for (const ln of frameLayout.lines) {
		if (charOffset >= ln.startOffset && charOffset <= ln.endOffset) {
			targetLine = ln
			break
		}
		if (charOffset < ln.startOffset) {
			targetLine = ln
			break
		}
	}

	let caretX = targetLine.x
	for (const run of targetLine.runs) {
		if (run.isListMarker) continue
		if (charOffset <= run.startOffset) {
			caretX = run.x
			break
		}
		if (charOffset <= run.endOffset) {
			const subLen = charOffset - run.startOffset
			const subTxt = run.text.slice(0, subLen)
			caretX = run.x + measureText(subTxt, run.style, run.fontSizeOverride)
			break
		}
		caretX = run.x + run.width
	}
	return { x: caretX, y: targetLine.y, height: targetLine.height }
}

/** Computes local-frame highlight rectangles for an active text selection `[start, end]`. */
export function getStorySelectionRects(
	frameLayout: StoryFrameLayoutResult,
	startOffset: number,
	endOffset: number,
	measureText: MeasureTextFn = createDefaultMeasureTextFn()
): Array<{ x: number; y: number; width: number; height: number }> {
	const lo = Math.min(startOffset, endOffset)
	const hi = Math.max(startOffset, endOffset)
	if (lo === hi) return []
	const rects: Array<{ x: number; y: number; width: number; height: number }> = []
	for (const ln of frameLayout.lines) {
		if (ln.endOffset < lo || ln.startOffset > hi) continue
		const c0 = Math.max(lo, ln.startOffset)
		const c1 = Math.min(hi, ln.endOffset)
		let x0 = ln.x
		let x1 = ln.x + Math.max(6, ln.width)
		let found0 = false
		for (const run of ln.runs) {
			if (run.isListMarker) continue
			if (!found0 && c0 <= run.endOffset) {
				const sub = run.text.slice(0, Math.max(0, c0 - run.startOffset))
				x0 = run.x + measureText(sub, run.style, run.fontSizeOverride)
				found0 = true
			}
			if (c1 <= run.endOffset) {
				const sub = run.text.slice(0, Math.max(0, c1 - run.startOffset))
				x1 = run.x + measureText(sub, run.style, run.fontSizeOverride)
				break
			}
			x1 = run.x + run.width
		}
		rects.push({ x: x0, y: ln.y, width: Math.max(4, x1 - x0), height: ln.height })
	}
	return rects
}

/**
 * Renders a single `storyFrame` layer to a supersampled HiDPI Canvas2D surface for WebGL2 & Canvas2D.
 */
export function renderStoryFrameToCanvas(
	doc: StudioDocument,
	layer: Layer,
	supersample = 1,
	subUv?: { u0: number; v0: number; uSpan: number; vSpan: number }
): HTMLCanvasElement {
	const logicalW = Math.max(16, Math.round(layer.width))
	const logicalH = Math.max(16, Math.round(layer.height))
	const u0 = subUv ? subUv.u0 : 0
	const v0 = subUv ? subUv.v0 : 0
	const uSpan = subUv ? Math.max(1e-4, subUv.uSpan) : 1
	const vSpan = subUv ? Math.max(1e-4, subUv.vSpan) : 1
	const subW = logicalW * uSpan
	const subH = logicalH * vSpan
	const maxSs = Math.min(8, 2048 / Math.max(1, subW, subH))
	const ss = Math.max(0.25, Math.min(maxSs, supersample))

	const canvas = document.createElement('canvas')
	canvas.width = Math.max(4, Math.round(subW * ss))
	canvas.height = Math.max(4, Math.round(subH * ss))
	const ctx = canvas.getContext('2d')
	if (!ctx) return canvas

	ctx.clearRect(0, 0, canvas.width, canvas.height)
	const story = layer.storyFrame
		? doc.stories?.find((s) => s.id === layer.storyFrame!.storyId)
		: null
	if (!story) return canvas

	const layout = layoutEditorialStory(doc, story)
	const frameLayout = layout.framesById.get(layer.id)
	if (!frameLayout) return canvas

	ctx.save()
	ctx.scale(ss, ss)
	if (u0 !== 0 || v0 !== 0) {
		ctx.translate(-u0 * logicalW, -v0 * logicalH)
	}
	ctx.beginPath()
	ctx.rect(0, 0, logicalW, logicalH)
	ctx.clip()

	ctx.textBaseline = 'alphabetic'
	ctx.textAlign = 'left'

	for (const ln of frameLayout.lines) {
		for (const run of ln.runs) {
			if (!run.text) continue
			const st = run.style
			const effectiveText = st.allCaps || st.smallCaps ? run.text.toUpperCase() : run.text
			const effectiveSize =
				run.fontSizeOverride ?? (st.smallCaps ? st.fontSize * 0.82 : st.fontSize)
			ctx.font = buildFontCss(st, effectiveSize)
			ctx.fillStyle = st.color
			if (st.letterSpacing !== 0 && 'letterSpacing' in ctx) {
				;(ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
					`${st.letterSpacing}px`
			} else if ('letterSpacing' in ctx) {
				;(ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px'
			}
			const drawY = run.baselineY - (st.baselineShift || 0)
			ctx.fillText(effectiveText, run.x, drawY)

			if (st.underline) {
				const uy = drawY + Math.max(1.5, effectiveSize * 0.12)
				ctx.fillRect(run.x, uy, run.width, Math.max(1, effectiveSize * 0.06))
			}
			if (st.strikethrough) {
				const sy = drawY - effectiveSize * 0.3
				ctx.fillRect(run.x, sy, run.width, Math.max(1, effectiveSize * 0.06))
			}
		}
	}

	ctx.restore()
	return canvas
}

const SAMPLE_EDITORIAL_BODY =
	'Craft lives in the quiet geometry between light, paper, and intent. When typography breathes across facing columns and hugs the organic silhouette of a photograph, the page ceases to feel assembled and begins to feel authored.\n\nEvery frame in ImageLab remains non-destructive: resize a picture window to recompose without stretching a single pixel, refine a paragraph style once to harmonize an entire publication, or switch into Print Preview to judge pure visual rhythm.'

/**
 * 1-Click Flatplan Materializer: converts Chemin de Fer wireframe blocks on `pageIds` into live
 * Picture Frames (`image`/`ad`) and Threaded Editorial Story Frames (`heading`/`text`/`pullquote`).
 */
export function materializeFlatplanBlocksToLayers(
	doc: StudioDocument,
	pageIds: readonly string[]
): {
	layers: Layer[]
	stories: EditorialStory[]
	createdLayerIds: string[]
	createdPictureCount: number
	createdStoryCount: number
} {
	const idSet = new Set(pageIds)
	const pages = getEffectiveArtboards(doc).filter((p) => idSet.has(p.id))
	const nextLayers = [...doc.layers]
	const nextStories = [...(doc.stories ?? [])]
	const createdLayerIds: string[] = []
	let createdPictureCount = 0
	let createdStoryCount = 0

	const bodyFrameIds: string[] = []

	for (const page of pages) {
		const blocks = page.flatplan?.blocks ?? []
		// Reading order: top-to-bottom, left-to-right
		const ordered = [...blocks].sort((a, b) => (Math.abs(a.y - b.y) > 0.06 ? a.y - b.y : a.x - b.x))

		for (const blk of ordered) {
			const rect = computeBlockArtRect(page, blk)
			const x = Math.round(rect.x)
			const y = Math.round(rect.y)
			const width = Math.max(48, Math.round(rect.width))
			const height = Math.max(36, Math.round(rect.height))

			if (blk.kind === 'image' || blk.kind === 'ad') {
				const layerId = makeId('layer')
				nextLayers.push({
					id: layerId,
					name: blk.label?.trim() || (blk.kind === 'ad' ? 'Advert Frame' : 'Picture Frame'),
					kind: 'raster',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x,
					y,
					width,
					height,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					maskInverted: false,
					maskFeather: 0,
					frameSpec: createDefaultPictureFrameSpec({ emptyPlaceholder: true }),
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				})
				createdLayerIds.push(layerId)
				createdPictureCount++
				continue
			}

			if (blk.kind === 'table') {
				const layerId = makeId('layer')
				const spec = createDefaultTableSpec()
				const dims = computeTableDimensions(spec)
				const colScale = width / Math.max(1, dims.width)
				const rowScale = height / Math.max(1, dims.height)
				const scaledSpec = {
					...spec,
					colWidths: spec.colWidths.map((cw) => Math.max(40, Math.round(cw * colScale))),
					rowHeights: spec.rowHeights.map((rh) => Math.max(24, Math.round(rh * rowScale)))
				}
				const scaledDims = computeTableDimensions(scaledSpec)
				const scene = buildVectorSceneFromTableSpec(scaledSpec)
				nextLayers.push({
					id: layerId,
					name: blk.label?.trim() || 'Editorial Table',
					kind: 'svg',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x,
					y,
					width: scaledDims.width,
					height: scaledDims.height,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					svgMarkup: serializeVectorSceneToSvg(scene),
					vectorScene: scene,
					tableSpec: scaledSpec,
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				})
				createdLayerIds.push(layerId)
				continue
			}

			if (blk.kind === 'heading' || blk.kind === 'pullquote') {
				const storyId = makeId('story')
				const layerId = makeId('layer')
				const isQuote = blk.kind === 'pullquote'
				const story = createStoryFromText(
					blk.label?.trim() || (isQuote ? '“Form follows light.”' : 'Editorial Headline'),
					{
						id: storyId,
						name: blk.label?.trim() || (isQuote ? 'Pull Quote' : 'Heading'),
						paragraphStyleId: isQuote ? 'ps-quote' : 'ps-h1',
						frameLayerIds: [layerId]
					}
				)
				nextStories.push(story)
				nextLayers.push({
					id: layerId,
					name: story.name,
					kind: 'text',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x,
					y,
					width,
					height,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					maskInverted: false,
					maskFeather: 0,
					storyFrame: createDefaultStoryFrameSpec(storyId, { columns: 1 }),
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				})
				createdLayerIds.push(layerId)
				createdStoryCount++
				continue
			}

			if (blk.kind === 'text') {
				const layerId = makeId('layer')
				bodyFrameIds.push(layerId)
				nextLayers.push({
					id: layerId,
					name: blk.label?.trim() || `Story Frame ${bodyFrameIds.length}`,
					kind: 'text',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x,
					y,
					width,
					height,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					maskInverted: false,
					maskFeather: 0,
					// Temporary storyId patched immediately below once all body frames are collected
					storyFrame: createDefaultStoryFrameSpec('__pending__', { columns: width > 900 ? 2 : 1 }),
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				})
				createdLayerIds.push(layerId)
			}
		}
	}

	// Link all materialized body text blocks across the page/spread into ONE continuous threaded story!
	if (bodyFrameIds.length > 0) {
		const storyId = makeId('story')
		const story = createStoryFromText(SAMPLE_EDITORIAL_BODY, {
			id: storyId,
			name: pages[0]?.flatplan?.workingTitle
				? `${pages[0].flatplan.workingTitle} Story`
				: 'Threaded Article',
			paragraphStyleId: 'ps-body',
			frameLayerIds: bodyFrameIds
		})
		nextStories.push(story)
		const bodySet = new Set(bodyFrameIds)
		for (let i = 0; i < nextLayers.length; i++) {
			const l = nextLayers[i]!
			if (bodySet.has(l.id) && l.storyFrame) {
				nextLayers[i] = { ...l, storyFrame: { ...l.storyFrame, storyId } }
			}
		}
		createdStoryCount += bodyFrameIds.length
	}

	return {
		layers: nextLayers,
		stories: nextStories,
		createdLayerIds,
		createdPictureCount,
		createdStoryCount
	}
}
