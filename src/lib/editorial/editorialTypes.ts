// Canonical Editorial & Print Publishing Types (.ilb v1.10)
// ---------------------------------------------------------
// Description: Shared TypeScript data models for Facing Spreads, Master (Parent) Pages,
// Bleed/Slug/Margin/Baseline grids, Rich Stories & Style Sheets, Alpha-Silhouette Text Wrap,
// Picture Frames, Native Editorial Tables, CMYK Soft-Proofing, Preflight, and Data Merge.

import type { Layer, VectorPathSpec } from '../types'

export type RulerUnit = 'px' | 'mm' | 'cm' | 'in' | 'pt'

export type CmykProfileId = 'none' | 'fogra39' | 'swop-v2' | 'fogra47' | 'newsprint'

export interface EdgeInsetsMm {
	top: number
	bottom: number
	/** Left margin/bleed on single & right-hand pages; spine/gutter edge on facing left-hand pages. */
	inside: number
	/** Right margin/bleed on single & right-hand pages; outer edge on facing left-hand pages. */
	outside: number
}

export interface BaselineGridSpec {
	enabled: boolean
	startMm: number
	incrementPt: number
	relativeTo: 'page' | 'margin'
	snapThresholdPx?: number
}

export interface CmykSoftProofSettings {
	enabled: boolean
	profile: CmykProfileId
	simulatePaperWhite: boolean
	showGamutWarning: boolean
	showTacHeatmap: boolean
	tacLimitPct: number
}

export interface PrintDocSettings {
	facingPages: boolean
	startPageNumber: number
	rulerUnit: RulerUnit
	bleedMm: EdgeInsetsMm
	slugMm: EdgeInsetsMm
	defaultMarginsMm: EdgeInsetsMm
	defaultColumns: number
	defaultColumnGutterMm: number
	baselineGrid: BaselineGridSpec
	/** Transient/toggleable Alt+W clean print preview (hides guides, margins, bleed, frame edges & pasteboard). */
	printPreviewMode?: boolean
	showMargins?: boolean
	showBleed?: boolean
	showBaselineGrid?: boolean
	showTextThreads?: boolean
	/** Show translucent Chemin de Fer wireframe blueprint directly over real canvas pages while designing. */
	showFlatplanOverlay?: boolean
	/** Opacity (0.05..0.85, default 0.28) of the on-canvas Chemin de Fer Blueprint Ghost Overlay. */
	flatplanOverlayOpacity?: number
	/** Print binding signature / cahier size (4, 8, or 16 pages) for Chemin de Fer parity checks. */
	signatureSize?: 4 | 8 | 16
	/** Optional named color-coded editorial sections (Zero-Purple Atelier palette) for Chemin de Fer. */
	sections?: FlatplanSectionDef[]
	cmykSoftProof: CmykSoftProofSettings
}

// --- Chemin de Fer (Flatplan) Blueprint Model (M1.5) ---

export type FlatplanPageStatus = 'planned' | 'draft' | 'review' | 'ready'

export type FlatplanBlockKind =
	'image' | 'text' | 'heading' | 'pullquote' | 'ad' | 'table' | 'graph'

export interface FlatplanSectionDef {
	id: string
	name: string
	/** Zero-Purple Atelier editorial swatch (e.g. Copper, Amber, Sage, Slate, Terracotta, Espresso). */
	color: string
}

export interface FlatplanBlock {
	id: string
	kind: FlatplanBlockKind
	/** Normalized page-relative coordinates (`0..1`; `x + w > 1` on a left page spans across the spread!). */
	x: number
	y: number
	w: number
	h: number
	label?: string
	rotationDeg?: number
}

export interface PageFlatplanSpec {
	workingTitle?: string
	sectionId?: string | null
	status?: FlatplanPageStatus
	notes?: string
	blocks?: FlatplanBlock[]
}

export type MasterLayerPlacement = 'behind' | 'above'

export type MasterLayer = Layer & {
	/** Master items render behind page content by default; 'above' floats folios/headers over full-bleed photos. */
	masterPlacement?: MasterLayerPlacement
}

export interface MasterPageDef {
	id: string
	prefix: string
	name: string
	facing: boolean
	width: number
	height: number
	marginsMm?: EdgeInsetsMm
	columns?: number
	columnGutterMm?: number
	layers: MasterLayer[]
}

export interface PageEditorialFields {
	spreadId?: string
	pageSide?: 'single' | 'left' | 'right'
	masterPageId?: string | null
	/** Master layer IDs locally overridden on this page via Ctrl+Shift+Click so they don't double-render. */
	overriddenMasterLayerIds?: string[]
	marginsMm?: EdgeInsetsMm
	columns?: number
	columnGutterMm?: number
	sectionPrefix?: string
	pageNumberOverride?: number
	/** Chemin de Fer (Flatplan) blueprint metadata & schematic layout blocks (M1.5). */
	flatplan?: PageFlatplanSpec
}

// --- Rich Story & Editorial Style Sheets (M2) ---

export interface CharacterStyleDef {
	id: string
	name: string
	fontFamily?: string
	fontWeight?: number
	italic?: boolean
	fontSize?: number
	color?: string
	letterSpacing?: number
	baselineShift?: number
	underline?: boolean
	strikethrough?: boolean
	allCaps?: boolean
	smallCaps?: boolean
	opentypeLigatures?: boolean
}

export interface ParagraphStyleDef {
	id: string
	name: string
	basedOnId?: string
	align: 'left' | 'center' | 'right' | 'justify' | 'justify-all'
	fontFamily: string
	fontWeight: number
	italic: boolean
	fontSize: number
	lineHeight: number
	color: string
	letterSpacing: number
	spaceBeforePx: number
	spaceAfterPx: number
	firstLineIndentPx: number
	leftIndentPx: number
	rightIndentPx: number
	dropCapLines?: number
	dropCapChars?: number
	alignToBaselineGrid?: boolean
	opticalMarginAlignment?: boolean
	hyphenate?: boolean
	listKind?: 'none' | 'bullet' | 'numbered'
	tabStopIntervalPx?: number
}

export interface StoryRun {
	text: string
	charStyleId?: string
	overrides?: Partial<Omit<CharacterStyleDef, 'id' | 'name'>>
}

export interface StoryParagraph {
	id: string
	paragraphStyleId?: string
	overrides?: Partial<Omit<ParagraphStyleDef, 'id' | 'name' | 'basedOnId'>>
	runs: StoryRun[]
}

export interface EditorialStory {
	id: string
	name: string
	paragraphs: StoryParagraph[]
	/** Ordered chain of layer IDs carrying `storyFrame` through which this story flows. */
	frameLayerIds: string[]
}

export interface StoryFrameSpec {
	storyId: string
	columns: number
	gutterPx: number
	insetTopPx: number
	insetRightPx: number
	insetBottomPx: number
	insetLeftPx: number
	verticalAlign: 'top' | 'middle' | 'bottom'
	ignoreTextWrap?: boolean
}

// --- Text Wrap & Picture Frames (M2) ---

export type TextWrapMode =
	'none' | 'bounding-box' | 'object-shape' | 'alpha-silhouette' | 'jump-object'

export interface TextWrapSpec {
	mode: TextWrapMode
	offsetTopPx: number
	offsetBottomPx: number
	offsetLeftPx: number
	offsetRightPx: number
	alphaThreshold?: number
	invertWrap?: boolean
}

export type PictureFrameShape = 'rect' | 'rounded-rect' | 'ellipse' | 'polygon' | 'custom-path'

export interface PictureFrameSpec {
	shape: PictureFrameShape
	cornerRadius?: number
	sides?: number
	customPath?: VectorPathSpec
	contentOffsetX: number
	contentOffsetY: number
	contentScaleX: number
	contentScaleY: number
	contentRotation: number
	fitMode: 'fill-proportional' | 'fit-content' | 'manual'
	emptyPlaceholder?: boolean
	strokeColor?: string
	strokeWidth?: number
}

// --- Native Editorial Tables (M3) ---

export type VectorTableThemeId =
	'atelier-ecru-glass' | 'atelier-dark-glass' | 'editorial-hairline' | 'minimal-rules'

export interface VectorTableCell {
	text: string
	rowSpan?: number
	colSpan?: number
	mergedInto?: { row: number; col: number }
	align?: 'left' | 'center' | 'right'
	valign?: 'top' | 'middle' | 'bottom'
	fillColor?: string
	textColor?: string
	fontWeight?: number
	italic?: boolean
}

export interface VectorTableSpec {
	rows: number
	cols: number
	headerRows: number
	footerRows: number
	colWidths: number[]
	rowHeights: number[]
	cellPaddingX: number
	cellPaddingY: number
	fontFamily: string
	fontSize: number
	themeId: VectorTableThemeId
	headerFill: string
	headerTextColor: string
	rowFillEven: string
	rowFillOdd: string
	textColor: string
	strokeColor: string
	strokeWidth: number
	outerBorderWidth: number
	backdropGlass?: boolean
	cells: VectorTableCell[][]
}

// --- CSV/JSON Data Merge (M4) ---

export interface DataMergeSpec {
	headers: string[]
	records: Array<Record<string, string>>
	previewRecordIndex: number
	previewEnabled: boolean
	imageAssets?: Record<string, string>
}

// --- Defaults & Physical Unit Conversion Helpers ---

export const DEFAULT_BLEED_MM: EdgeInsetsMm = { top: 0, bottom: 0, inside: 0, outside: 0 }
export const DEFAULT_PRINT_BLEED_MM: EdgeInsetsMm = { top: 3, bottom: 3, inside: 3, outside: 3 }
export const DEFAULT_MARGINS_MM: EdgeInsetsMm = { top: 14, bottom: 16, inside: 16, outside: 14 }

export function createDefaultPrintSettings(
	overrides?: Partial<PrintDocSettings>
): PrintDocSettings {
	const baseBleed: EdgeInsetsMm = { ...DEFAULT_BLEED_MM }
	const baseSlug: EdgeInsetsMm = { top: 0, bottom: 0, inside: 0, outside: 0 }
	const baseMargins: EdgeInsetsMm = { ...DEFAULT_MARGINS_MM }
	const baseBaseline: BaselineGridSpec = {
		enabled: false,
		startMm: 14,
		incrementPt: 12,
		relativeTo: 'page'
	}
	const baseCmyk: CmykSoftProofSettings = {
		enabled: false,
		profile: 'fogra39',
		simulatePaperWhite: false,
		showGamutWarning: false,
		showTacHeatmap: false,
		tacLimitPct: 300
	}
	return {
		facingPages: false,
		startPageNumber: 1,
		rulerUnit: 'px',
		bleedMm: baseBleed,
		slugMm: baseSlug,
		defaultMarginsMm: baseMargins,
		defaultColumns: 2,
		defaultColumnGutterMm: 4,
		baselineGrid: baseBaseline,
		printPreviewMode: false,
		showMargins: true,
		showBleed: true,
		showBaselineGrid: false,
		showTextThreads: true,
		showFlatplanOverlay: false,
		flatplanOverlayOpacity: 0.28,
		signatureSize: 8,
		cmykSoftProof: baseCmyk,
		...overrides,
		...(overrides?.bleedMm ? { bleedMm: { ...baseBleed, ...overrides.bleedMm } } : {}),
		...(overrides?.slugMm ? { slugMm: { ...baseSlug, ...overrides.slugMm } } : {}),
		...(overrides?.defaultMarginsMm
			? { defaultMarginsMm: { ...baseMargins, ...overrides.defaultMarginsMm } }
			: {}),
		...(overrides?.baselineGrid
			? { baselineGrid: { ...baseBaseline, ...overrides.baselineGrid } }
			: {}),
		...(overrides?.cmykSoftProof
			? { cmykSoftProof: { ...baseCmyk, ...overrides.cmykSoftProof } }
			: {})
	}
}

export function safeDocDpi(dpi?: number): number {
	if (typeof dpi === 'number' && Number.isFinite(dpi) && dpi >= 36 && dpi <= 2400) {
		return dpi
	}
	return 72
}

export function mmToPx(mm: number, dpi = 300): number {
	return (mm / 25.4) * safeDocDpi(dpi)
}

export function pxToMm(px: number, dpi = 300): number {
	return (px / safeDocDpi(dpi)) * 25.4
}

export function ptToPx(pt: number, dpi = 300): number {
	return (pt / 72) * safeDocDpi(dpi)
}

export function pxToPt(px: number, dpi = 300): number {
	return (px / safeDocDpi(dpi)) * 72
}

/** Number of document pixels corresponding to 1 unit in `unit` at `dpi`. */
export function pixelsPerRulerUnit(unit: RulerUnit, dpi = 72): number {
	const d = safeDocDpi(dpi)
	switch (unit) {
		case 'px':
			return 1
		case 'mm':
			return d / 25.4
		case 'cm':
			return d / 2.54
		case 'in':
			return d
		case 'pt':
			return d / 72
	}
}

export function formatPhysicalMeasure(px: number, unit: RulerUnit, dpi = 72): string {
	const val = px / pixelsPerRulerUnit(unit, dpi)
	if (unit === 'px') return `${Math.round(val)} px`
	if (unit === 'pt') return `${Math.round(val * 10) / 10} pt`
	if (unit === 'mm') return `${Math.round(val * 10) / 10} mm`
	if (unit === 'cm') return `${Math.round(val * 100) / 100} cm`
	return `${Math.round(val * 100) / 100} in`
}

export function hasNonZeroInsets(insets?: EdgeInsetsMm | null): boolean {
	if (!insets) return false
	return insets.top > 0 || insets.bottom > 0 || insets.inside > 0 || insets.outside > 0
}
