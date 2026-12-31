// Export Presets, Sticky Settings, Multi-Output Recipes & Filename Tokens (M1)
// ----------------------------------------------------------------------------
// Description: Zero-DOM pure-TS preset & recipe model for ImageLab's Export Studio.
// Provides 6 curated craft presets, custom user preset CRUD in Web Storage, sticky
// last-used export settings, optional per-document recipes persisted in `.ilb`,
// multi-output queue rows (`@1x WebP + @2x PNG + SVG`), and safe filename tokens.

import type {
	CmykProfileId,
	PdfColorSpace,
	PdfExportMode,
	PdfImageCompression,
	PdfTextMode
} from './editorial'
import type { ExportImageFormat, ExportResampleMode, ExportScale } from './exportUtils'
import type { ExportPageScope, MultiPageDeliveryMode } from './multiPageExport'
import type { StudioDocument } from './types'

export type ExportTarget =
	| ExportImageFormat
	| 'png-16'
	| 'tiff-16'
	| 'print-pdf'
	| 'imagelab'
	| 'psd'
	| 'svg'
	| 'layers-zip'
	| 'aov-zip'
	| 'artboards-zip'

export type ExportScopeKind = 'document' | 'selected-layers' | 'selection'

export type MultiOutputRowFormat = ExportImageFormat | 'svg'

export interface ExportOutputRow {
	id: string
	format: MultiOutputRowFormat
	scale: ExportScale
	quality: number
	suffix: string
}

export interface ExportPresetConfig {
	target: ExportTarget
	scope?: ExportScopeKind
	quality: number
	scale: ExportScale | null
	/** Optional fixed long-edge / custom dimensions (e.g. Social 1080px). */
	maxEdgePx?: number
	dpi: number
	transparentBg: boolean
	trimTransparent: boolean
	resampleMode: ExportResampleMode
	pageScope?: ExportPageScope
	deliveryMode?: MultiPageDeliveryMode
	/** Optional custom filename template supporting {doc}, {page}, {page2}, {pageName}, {scale}, {w}, {h}, {date}. */
	filenameTemplate?: string
	/** Optional multi-output recipe rows (when non-empty & enabled, exports all rows together). */
	multiOutputEnabled?: boolean
	outputRows?: ExportOutputRow[]
	// Print PDF options
	pdfMode?: PdfExportMode
	pdfColorSpace?: PdfColorSpace
	pdfCmykProfile?: Exclude<CmykProfileId, 'none'>
	pdfTextMode?: PdfTextMode
	pdfRasterDpi?: number
	pdfImageCompression?: PdfImageCompression
	pdfImageQuality?: number
	pdfIncludeBleed?: boolean
	pdfCropMarks?: boolean
	pdfBleedMarks?: boolean
	pdfRegMarks?: boolean
	pdfColorBars?: boolean
	pdfPageInfo?: boolean
	// PSD options
	psdComposite?: boolean
	psdIncludeBackground?: boolean
	psdPreserveText?: boolean
	psdIncludeMasks?: boolean
	psdIncludeGroups?: boolean
}

export interface ExportPreset {
	id: string
	name: string
	category: 'web' | 'print' | 'archive' | 'custom'
	builtIn: boolean
	config: ExportPresetConfig
}

export const BUILTIN_EXPORT_PRESETS: readonly ExportPreset[] = [
	{
		id: 'preset-web-crisp',
		name: 'Web Crisp (WebP 85%)',
		category: 'web',
		builtIn: true,
		config: {
			target: 'image/webp',
			quality: 0.85,
			scale: 1,
			dpi: 72,
			transparentBg: true,
			trimTransparent: false,
			resampleMode: 'high',
			multiOutputEnabled: false
		}
	},
	{
		id: 'preset-ui-retina-pack',
		name: 'UI Retina Pack (1× WebP + 2× PNG + SVG)',
		category: 'web',
		builtIn: true,
		config: {
			target: 'image/png',
			quality: 0.9,
			scale: 1,
			dpi: 72,
			transparentBg: true,
			trimTransparent: false,
			resampleMode: 'high',
			multiOutputEnabled: true,
			outputRows: [
				{ id: 'row-1x-webp', format: 'image/webp', scale: 1, quality: 0.86, suffix: '' },
				{ id: 'row-2x-png', format: 'image/png', scale: 2, quality: 1, suffix: '@2x' },
				{ id: 'row-svg', format: 'svg', scale: 1, quality: 1, suffix: '' }
			]
		}
	},
	{
		id: 'preset-social-1080',
		name: 'Social 1080p (JPEG 90%)',
		category: 'web',
		builtIn: true,
		config: {
			target: 'image/jpeg',
			quality: 0.9,
			scale: null,
			maxEdgePx: 1080,
			dpi: 72,
			transparentBg: false,
			trimTransparent: false,
			resampleMode: 'high',
			multiOutputEnabled: false
		}
	},
	{
		id: 'preset-print-press-cmyk',
		name: 'Print Press (CMYK FOGRA39 · 300 DPI)',
		category: 'print',
		builtIn: true,
		config: {
			target: 'print-pdf',
			quality: 0.92,
			scale: 1,
			dpi: 300,
			transparentBg: false,
			trimTransparent: false,
			resampleMode: 'high',
			multiOutputEnabled: false,
			pdfMode: 'pages',
			pdfColorSpace: 'cmyk',
			pdfCmykProfile: 'fogra39',
			pdfTextMode: 'selectable',
			pdfRasterDpi: 300,
			pdfImageCompression: 'lossless',
			pdfImageQuality: 0.92,
			pdfIncludeBleed: true,
			pdfCropMarks: true,
			pdfBleedMarks: false,
			pdfRegMarks: true,
			pdfColorBars: false,
			pdfPageInfo: true
		}
	},
	{
		id: 'preset-client-proof-pdf',
		name: 'Client Proof PDF (Compact sRGB 150 DPI)',
		category: 'print',
		builtIn: true,
		config: {
			target: 'print-pdf',
			quality: 0.85,
			scale: 1,
			dpi: 150,
			transparentBg: false,
			trimTransparent: false,
			resampleMode: 'high',
			multiOutputEnabled: false,
			pdfMode: 'spreads',
			pdfColorSpace: 'srgb',
			pdfTextMode: 'selectable',
			pdfRasterDpi: 150,
			pdfImageCompression: 'jpeg',
			pdfImageQuality: 0.84,
			pdfIncludeBleed: false,
			pdfCropMarks: false,
			pdfBleedMarks: false,
			pdfRegMarks: false,
			pdfColorBars: false,
			pdfPageInfo: false
		}
	},
	{
		id: 'preset-master-archive-16',
		name: 'Master Archive (16-bit PNG · 300 DPI)',
		category: 'archive',
		builtIn: true,
		config: {
			target: 'png-16',
			quality: 1,
			scale: 1,
			dpi: 300,
			transparentBg: true,
			trimTransparent: false,
			resampleMode: 'high',
			multiOutputEnabled: false
		}
	}
]

const CUSTOM_PRESETS_KEY = 'imagelab.export.customPresets.v1'
const LAST_EXPORT_CONFIG_KEY = 'imagelab.export.lastConfig.v1'
export const DOC_EXPORT_RECIPE_EXT_KEY = 'exportRecipe'

function getStorageSafe(): Storage | null {
	try {
		if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
	} catch {
		// Private browsing or SSR
	}
	return null
}

export function loadCustomExportPresets(storageOverride?: Storage | null): ExportPreset[] {
	const st = storageOverride === undefined ? getStorageSafe() : storageOverride
	if (!st) return []
	try {
		const raw = st.getItem(CUSTOM_PRESETS_KEY)
		if (!raw) return []
		const parsed = JSON.parse(raw) as unknown
		if (!Array.isArray(parsed)) return []
		return parsed
			.filter(
				(item): item is ExportPreset =>
					Boolean(item) &&
					typeof item === 'object' &&
					typeof (item as ExportPreset).id === 'string' &&
					typeof (item as ExportPreset).name === 'string' &&
					Boolean((item as ExportPreset).config)
			)
			.map((p) => ({ ...p, category: 'custom' as const, builtIn: false }))
	} catch {
		return []
	}
}

export function saveCustomExportPreset(
	name: string,
	config: ExportPresetConfig,
	storageOverride?: Storage | null
): ExportPreset[] {
	const cleanName = name.trim().slice(0, 64)
	if (!cleanName) return loadCustomExportPresets(storageOverride)
	const existing = loadCustomExportPresets(storageOverride)
	const slug = cleanName
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
	const id = `custom-${slug || 'preset'}-${Date.now().toString(36)}`
	const withoutSameName = existing.filter((p) => p.name.toLowerCase() !== cleanName.toLowerCase())
	const next: ExportPreset[] = [
		...withoutSameName,
		{
			id,
			name: cleanName,
			category: 'custom',
			builtIn: false,
			config: structuredClone(config)
		}
	]
	const st = storageOverride === undefined ? getStorageSafe() : storageOverride
	try {
		st?.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(next))
	} catch {
		// Ignore quota error
	}
	return next
}

export function deleteCustomExportPreset(
	presetId: string,
	storageOverride?: Storage | null
): ExportPreset[] {
	const next = loadCustomExportPresets(storageOverride).filter((p) => p.id !== presetId)
	const st = storageOverride === undefined ? getStorageSafe() : storageOverride
	try {
		st?.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(next))
	} catch {
		// Ignore quota error
	}
	return next
}

export function getAllExportPresets(storageOverride?: Storage | null): ExportPreset[] {
	return [...BUILTIN_EXPORT_PRESETS, ...loadCustomExportPresets(storageOverride)]
}

export function loadLastExportConfig(storageOverride?: Storage | null): ExportPresetConfig | null {
	const st = storageOverride === undefined ? getStorageSafe() : storageOverride
	if (!st) return null
	try {
		const raw = st.getItem(LAST_EXPORT_CONFIG_KEY)
		if (!raw) return null
		const parsed = JSON.parse(raw) as ExportPresetConfig
		if (!parsed || typeof parsed !== 'object' || typeof parsed.target !== 'string') return null
		return parsed
	} catch {
		return null
	}
}

export function saveLastExportConfig(
	config: ExportPresetConfig,
	storageOverride?: Storage | null
): void {
	const st = storageOverride === undefined ? getStorageSafe() : storageOverride
	try {
		st?.setItem(LAST_EXPORT_CONFIG_KEY, JSON.stringify(config))
	} catch {
		// Ignore quota error
	}
}

/** Reads an optional per-document export recipe embedded inside `.ilb` (`doc.extensions.exportRecipe`). */
export function readDocExportRecipe(doc: StudioDocument): ExportPresetConfig | null {
	const raw = doc.extensions?.[DOC_EXPORT_RECIPE_EXT_KEY]
	if (!raw || typeof raw !== 'object') return null
	const cfg = raw as ExportPresetConfig
	if (typeof cfg.target !== 'string') return null
	return cfg
}

/** Returns a shallow `doc.extensions` patch saving or clearing the per-document `.ilb` export recipe. */
export function buildDocExportRecipeExtensions(
	doc: StudioDocument,
	recipe: ExportPresetConfig | null
): Record<string, unknown> {
	const next: Record<string, unknown> = { ...(doc.extensions ?? {}) }
	if (recipe) {
		next[DOC_EXPORT_RECIPE_EXT_KEY] = structuredClone(recipe)
	} else {
		delete next[DOC_EXPORT_RECIPE_EXT_KEY]
	}
	return next
}

// --- Safe Filename Token Formatter ---

export interface ExportFilenameContext {
	docName: string
	pageNumber?: number
	totalPages?: number
	pageName?: string
	scale?: number | null
	width?: number
	height?: number
	suffix?: string
	date?: Date
}

export function sanitizeFilenameSegment(raw: string): string {
	return (
		raw
			.normalize('NFKD')
			.replace(/[\u0300-\u036f]/g, '')
			.replace(/[^a-zA-Z0-9._-]+/g, '_')
			.replace(/^[_.-]+|[_.-]+$/g, '')
			.slice(0, 80) || 'export'
	)
}

export const EXPORT_FILENAME_TOKENS = [
	'{doc}',
	'{page}',
	'{page2}',
	'{pageName}',
	'{scale}',
	'{w}x{h}',
	'{date}'
] as const

/**
 * Formats an export filename base (without extension) from a template string or smart default.
 * Supported tokens: `{doc}`, `{page}`, `{page2}`, `{pageName}`, `{scale}`, `{w}`, `{h}`, `{date}`, `{suffix}`.
 */
export function formatExportFilename(
	template: string | undefined,
	ctx: ExportFilenameContext
): string {
	const docSlug = sanitizeFilenameSegment(ctx.docName).toLowerCase()
	const pageNum = ctx.pageNumber ?? 1
	const padLen = Math.max(2, String(ctx.totalPages ?? 1).length)
	const page2 = String(pageNum).padStart(padLen, '0')
	const pageNameSlug = sanitizeFilenameSegment(ctx.pageName ?? `page-${pageNum}`).toLowerCase()
	const scaleStr =
		typeof ctx.scale === 'number' && Number.isFinite(ctx.scale) && ctx.scale !== 1
			? `@${ctx.scale}x`
			: ''
	const wStr = String(Math.max(1, Math.round(ctx.width ?? 0)))
	const hStr = String(Math.max(1, Math.round(ctx.height ?? 0)))
	const d = ctx.date ?? new Date()
	const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
	const cleanSuffix = ctx.suffix ? ctx.suffix.trim() : ''

	const trimmed = template?.trim()
	if (!trimmed) {
		const isMulti = (ctx.totalPages ?? 1) > 1 && ctx.pageNumber !== undefined
		const pagePart = isMulti ? `-p${page2}` : ''
		const suffixPart = (cleanSuffix || scaleStr).replace(/[\\/:*?"<>|]+/g, '_')
		return `${docSlug}${pagePart}${suffixPart}`
	}

	let out = trimmed
		.replace(/\{doc\}/gi, docSlug)
		.replace(/\{page2\}/gi, page2)
		.replace(/\{pageName\}/gi, pageNameSlug)
		.replace(/\{page\}/gi, String(pageNum))
		.replace(/\{scale\}/gi, scaleStr)
		.replace(/\{w\}/gi, wStr)
		.replace(/\{h\}/gi, hStr)
		.replace(/\{date\}/gi, dateStr)
		.replace(/\{suffix\}/gi, cleanSuffix)

	// Append row suffix automatically if template didn't include {scale} or {suffix}
	if (cleanSuffix && !/\{suffix\}|\{scale\}/i.test(trimmed)) {
		out = `${out}${cleanSuffix}`
	} else if (scaleStr && !/\{scale\}|\{suffix\}/i.test(trimmed)) {
		out = `${out}${scaleStr}`
	}

	// Strip invalid path characters while preserving clean separators like `-`, `_`, `@`
	const cleaned = out
		.replace(/[\\/:*?"<>|]+/g, '_')
		.replace(/\.{2,}/g, '.')
		.replace(/[-_]{2,}/g, '-')
		.replace(/^[-_.\s]+|[-_.\s]+$/g, '')

	return cleaned || docSlug
}

/** Deduplicates a batch of filenames safely (e.g. `logo.png`, `logo-2.png`) so ZIP/Folder saves never collide. */
export function deduplicateExportFilenames<T extends { fileName: string }>(entries: T[]): T[] {
	const seen = new Map<string, number>()
	return entries.map((entry) => {
		const key = entry.fileName.toLowerCase()
		const prev = seen.get(key) ?? 0
		seen.set(key, prev + 1)
		if (prev === 0) return entry
		const dot = entry.fileName.lastIndexOf('.')
		const stem = dot > 0 ? entry.fileName.slice(0, dot) : entry.fileName
		const ext = dot > 0 ? entry.fileName.slice(dot) : ''
		return { ...entry, fileName: `${stem}-${prev + 1}${ext}` }
	})
}
