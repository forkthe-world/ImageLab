// Scoped Document Isolation & 1-Click Quick Export Engine (M1)
// ------------------------------------------------------------
// Description: Isolates `Document / Page`, `Selected Layers (N)`, or `Active Selection`
// into a clean `(0, 0)`-origin `StudioDocument` ready for raster, SVG, PSD, 16-bit, or
// multi-output export—and powers instant `Ctrl+Alt+Shift+E` Quick Export without modals.

import { strToU8, zipSync } from 'fflate'
import { getEffectiveArtboards } from './artboards'
import { IMAGELAB_MIMETYPE, PROJECT_FILE_EXT } from './container'
import { saveProjectContainerAsync } from './containerClient'
import { exportDocumentToPrintPdf } from './editorial'
import {
	BUILTIN_EXPORT_PRESETS,
	deduplicateExportFilenames,
	formatExportFilename,
	loadLastExportConfig,
	readDocExportRecipe,
	type ExportPresetConfig,
	type ExportScopeKind
} from './exportPresets'
import {
	computeScaledExportDims,
	formatByteSize,
	formatExtensionForMime,
	processExportCanvas,
	type ExportImageFormat
} from './exportUtils'
import { saveBytesWithPicker } from './localFiles'
import { buildSinglePageExportDocument } from './multiPageExport'
import { renderProceduralSvgMarkup } from './proceduralSvg'
import { exportDocumentToPsd } from './psdInterop'
import { buildDocumentSvgMarkup } from './svgParser'
import type { CanvasSelection, Layer, StudioDocument } from './types'

export interface ScopedExportResult {
	doc: StudioDocument
	effectiveScope: ExportScopeKind
	layerCount: number
	/** Active soft/non-rectangular selection mask to apply on raster exports (in scoped coords). */
	selectionMaskDataUrl?: string
	selectionShape?: CanvasSelection['shape']
	selectionPoints?: Array<{ x: number; y: number }>
}

/**
 * Computes conservative visual bounding box covering one or more selected layers in world space,
 * accounting for rotation, negative scale, and Layer FX (drop shadows / strokes / glows).
 */
export function computeLayersUnionBounds(
	layers: readonly Layer[],
	fxPadPx = 0
): { x: number; y: number; width: number; height: number } | null {
	if (layers.length === 0) return null
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity

	for (const l of layers) {
		const w = Math.max(1, Math.abs(l.width * (l.scaleX || 1)))
		const h = Math.max(1, Math.abs(l.height * (l.scaleY || 1)))
		const cx = l.x + w * 0.5
		const cy = l.y + h * 0.5
		const rad = ((l.rotation || 0) * Math.PI) / 180
		const cos = Math.abs(Math.cos(rad))
		const sin = Math.abs(Math.sin(rad))
		const rotW = w * cos + h * sin
		const rotH = w * sin + h * cos

		// Extra pad when layer has enabled Drop Shadow / Outer Glow / Stroke FX
		let pad = fxPadPx
		if (l.effects?.enabled !== false && l.effects?.items) {
			for (const item of l.effects.items) {
				if (!item.enabled) continue
				if (item.kind === 'drop-shadow') {
					const dist = Math.hypot(item.distance || 0, item.size || 0)
					pad = Math.max(pad, Math.ceil(dist + (item.spread || 0) * (item.size || 0) + 4))
				} else if (item.kind === 'outer-glow') {
					pad = Math.max(
						pad,
						Math.ceil((item.size || 0) + (item.spread || 0) * (item.size || 0) + 4)
					)
				} else if (item.kind === 'stroke') {
					pad = Math.max(pad, Math.ceil((item.size || 0) + 2))
				}
			}
		}

		const x0 = cx - rotW * 0.5 - pad
		const y0 = cy - rotH * 0.5 - pad
		const x1 = cx + rotW * 0.5 + pad
		const y1 = cy + rotH * 0.5 + pad
		if (x0 < minX) minX = x0
		if (y0 < minY) minY = y0
		if (x1 > maxX) maxX = x1
		if (y1 > maxY) maxY = y1
	}

	if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return null
	return {
		x: Math.floor(minX),
		y: Math.floor(minY),
		width: Math.max(1, Math.min(8192, Math.ceil(maxX - Math.floor(minX)))),
		height: Math.max(1, Math.min(8192, Math.ceil(maxY - Math.floor(minY))))
	}
}

/**
 * Resolves the exact subset of layers to export when `scope === 'selected-layers'`:
 * keeps selected layers in original z-order PLUS any layers clipped directly above a selected layer.
 */
export function collectSelectedExportLayers(
	doc: StudioDocument,
	selectedLayerIds: readonly string[]
): Layer[] {
	const idSet = new Set(selectedLayerIds)
	if (idSet.size === 0 && doc.selectedLayerId) {
		idSet.add(doc.selectedLayerId)
	}
	if (idSet.size === 0) return []

	const out: Layer[] = []
	let lastIncluded = false
	for (const layer of doc.layers) {
		if (layer.isAiGuide) {
			lastIncluded = false
			continue
		}
		if (idSet.has(layer.id)) {
			out.push(layer)
			lastIncluded = true
		} else if (lastIncluded && layer.clippedToBelow && layer.visible) {
			out.push(layer)
		} else {
			lastIncluded = false
		}
	}
	return out
}

/**
 * Builds an isolated `(0, 0)`-origin `StudioDocument` for Export Studio & Quick Export:
 * - `'document'`: active artboard/page (with inherited Master Page layers!)
 * - `'selected-layers'`: tight union bounds of selected layer(s) on transparent background
 * - `'selection'`: active marquee/lasso/smart selection bounds shifted to `(0, 0)`
 */
export function buildScopedExportDocument(
	doc: StudioDocument,
	opts: {
		scope: ExportScopeKind
		pageIndex?: number
		selectedLayerIds?: readonly string[]
		selection?: CanvasSelection | null
	}
): ScopedExportResult {
	const safePageIdx = opts.pageIndex ?? 0

	if (opts.scope === 'selected-layers') {
		const picked = collectSelectedExportLayers(doc, opts.selectedLayerIds ?? [])
		const bounds = computeLayersUnionBounds(picked)
		if (picked.length > 0 && bounds) {
			const shifted = picked.map((l) => ({
				...l,
				visible: true,
				x: l.x - bounds.x,
				y: l.y - bounds.y
			}))
			return {
				doc: {
					...doc,
					width: bounds.width,
					height: bounds.height,
					backgroundColor: 'transparent',
					artboards: undefined,
					activeArtboardId: null,
					masterPages: undefined,
					layers: shifted
				},
				effectiveScope: 'selected-layers',
				layerCount: shifted.length
			}
		}
	}

	if (
		opts.scope === 'selection' &&
		opts.selection &&
		opts.selection.width >= 1 &&
		opts.selection.height >= 1
	) {
		const sel = opts.selection
		const x = Math.floor(sel.x)
		const y = Math.floor(sel.y)
		const width = Math.max(1, Math.min(8192, Math.ceil(sel.width)))
		const height = Math.max(1, Math.min(8192, Math.ceil(sel.height)))
		const shiftedLayers = doc.layers
			.filter((l) => !l.isAiGuide)
			.map((l) => ({
				...l,
				x: l.x - x,
				y: l.y - y
			}))
		const shiftedPoints = sel.points?.map((p) => ({ x: p.x - x, y: p.y - y }))
		return {
			doc: {
				...doc,
				width,
				height,
				artboards: undefined,
				activeArtboardId: null,
				masterPages: undefined,
				layers: shiftedLayers
			},
			effectiveScope: 'selection',
			layerCount: shiftedLayers.filter((l) => l.visible).length,
			selectionMaskDataUrl: sel.maskDataUrl,
			selectionShape: sel.shape,
			selectionPoints: shiftedPoints
		}
	}

	const pageDoc = buildSinglePageExportDocument(doc, safePageIdx)
	return {
		doc: pageDoc,
		effectiveScope: 'document',
		layerCount: pageDoc.layers.filter((l) => l.visible && !l.isAiGuide).length
	}
}

/** Applies a feathered/lasso/ellipse selection mask onto a rendered scoped export canvas (in-place). */
export async function applySelectionMaskToCanvas(
	canvas: HTMLCanvasElement,
	scoped: ScopedExportResult
): Promise<HTMLCanvasElement> {
	if (scoped.effectiveScope !== 'selection') return canvas
	const ctx = canvas.getContext('2d')
	if (!ctx) return canvas

	if (scoped.selectionMaskDataUrl) {
		const img = await new Promise<HTMLImageElement | null>((resolve) => {
			const el = new Image()
			el.onload = () => resolve(el)
			el.onerror = () => resolve(null)
			el.src = scoped.selectionMaskDataUrl!
		})
		if (img) {
			// Build alpha mask from grayscale PNG
			const maskCanvas = document.createElement('canvas')
			maskCanvas.width = canvas.width
			maskCanvas.height = canvas.height
			const mctx = maskCanvas.getContext('2d')!
			mctx.drawImage(img, 0, 0, canvas.width, canvas.height)
			const mData = mctx.getImageData(0, 0, canvas.width, canvas.height)
			const d = mData.data
			for (let i = 0; i < d.length; i += 4) {
				d[i + 3] = d[i]!
			}
			mctx.putImageData(mData, 0, 0)
			ctx.save()
			ctx.globalCompositeOperation = 'destination-in'
			ctx.drawImage(maskCanvas, 0, 0)
			ctx.restore()
		}
		return canvas
	}

	if (scoped.selectionShape === 'ellipse') {
		const out = document.createElement('canvas')
		out.width = canvas.width
		out.height = canvas.height
		const octx = out.getContext('2d')!
		octx.beginPath()
		octx.ellipse(
			canvas.width * 0.5,
			canvas.height * 0.5,
			canvas.width * 0.5,
			canvas.height * 0.5,
			0,
			0,
			Math.PI * 2
		)
		octx.clip()
		octx.drawImage(canvas, 0, 0)
		return out
	}

	if (
		(scoped.selectionShape === 'lasso' ||
			scoped.selectionShape === 'poly-lasso' ||
			scoped.selectionShape === 'magnetic-lasso') &&
		scoped.selectionPoints &&
		scoped.selectionPoints.length >= 3
	) {
		const out = document.createElement('canvas')
		out.width = canvas.width
		out.height = canvas.height
		const octx = out.getContext('2d')!
		octx.beginPath()
		scoped.selectionPoints.forEach((p, idx) => {
			if (idx === 0) octx.moveTo(p.x, p.y)
			else octx.lineTo(p.x, p.y)
		})
		octx.closePath()
		octx.clip()
		octx.drawImage(canvas, 0, 0)
		return out
	}

	return canvas
}

/** Resolves the active Quick Export config: `.ilb` embedded recipe -> sticky last-used -> Web Crisp PNG/WebP default. */
export function resolveQuickExportConfig(doc: StudioDocument): ExportPresetConfig {
	return (
		readDocExportRecipe(doc) ??
		loadLastExportConfig() ?? {
			...BUILTIN_EXPORT_PRESETS[0]!.config,
			target: 'image/png',
			quality: 0.92,
			dpi: doc.dpi ?? 72,
			transparentBg: doc.backgroundColor === 'transparent'
		}
	)
}

interface CompositorLike {
	exportCompositedBlob: (
		doc: StudioDocument,
		mime: 'image/png' | 'image/jpeg' | 'image/webp',
		quality: number,
		transparentBg: boolean
	) => Promise<Blob>
}

async function blobToCanvas(blob: Blob): Promise<HTMLCanvasElement> {
	const bmp = await createImageBitmap(blob)
	try {
		const c = document.createElement('canvas')
		c.width = bmp.width
		c.height = bmp.height
		c.getContext('2d')!.drawImage(bmp, 0, 0)
		return c
	} finally {
		bmp.close()
	}
}

/**
 * Executes instant 1-click Quick Export (`Ctrl+Alt+Shift+E` / `File → Quick Export`) using the
 * active/last-used preset without opening the Export dialog.
 */
export async function executeQuickExport(
	doc: StudioDocument,
	compositor: CompositorLike | null,
	opts?: {
		selectedLayerIds?: readonly string[]
		selection?: CanvasSelection | null
		configOverride?: ExportPresetConfig
	}
): Promise<{ saved: boolean; summary: string }> {
	const cfg = opts?.configOverride ?? resolveQuickExportConfig(doc)
	const pages = getEffectiveArtboards(doc)
	const activePageIdx = Math.max(
		0,
		pages.findIndex((p) => p.id === doc.activeArtboardId)
	)
	const scope: ExportScopeKind = cfg.scope ?? 'document'
	const scoped = buildScopedExportDocument(doc, {
		scope,
		pageIndex: activePageIdx,
		selectedLayerIds: opts?.selectedLayerIds,
		selection: opts?.selection
	})
	const sDoc = scoped.doc
	const baseFilename = formatExportFilename(cfg.filenameTemplate, {
		docName: doc.name,
		pageNumber: activePageIdx + 1,
		totalPages: pages.length,
		pageName: pages[activePageIdx]?.name,
		scale: cfg.scale,
		width: sDoc.width,
		height: sDoc.height
	})

	// Multi-output preset (e.g. UI Retina Pack -> 1x WebP + 2x PNG + SVG)
	if (cfg.multiOutputEnabled && cfg.outputRows && cfg.outputRows.length > 0) {
		if (!compositor) throw new Error('Compositor unavailable for Quick Export')
		const rawBlob = await compositor.exportCompositedBlob(sDoc, 'image/png', 1, true)
		const baseCanvas = await applySelectionMaskToCanvas(await blobToCanvas(rawBlob), scoped)
		const batchFiles: Array<{ fileName: string; bytes: Uint8Array }> = []
		for (const row of cfg.outputRows) {
			const rowBase = formatExportFilename(cfg.filenameTemplate, {
				docName: doc.name,
				pageNumber: activePageIdx + 1,
				totalPages: pages.length,
				pageName: pages[activePageIdx]?.name,
				scale: row.scale,
				suffix: row.suffix,
				width: Math.round(sDoc.width * row.scale),
				height: Math.round(sDoc.height * row.scale)
			})
			if (row.format === 'svg') {
				const svg = buildDocumentSvgMarkup(sDoc, {
					renderProceduralSvg: (l) =>
						l.proceduralSpec
							? renderProceduralSvgMarkup(l.proceduralSpec, l.width, l.height, doc.brandKit)
							: null
				})
				batchFiles.push({ fileName: `${rowBase}.svg`, bytes: strToU8(svg) })
			} else {
				const dims = computeScaledExportDims(sDoc.width, sDoc.height, row.scale)
				const res = await processExportCanvas(baseCanvas, {
					format: row.format,
					quality: row.quality,
					targetWidth: dims.width,
					targetHeight: dims.height,
					transparentBg: cfg.transparentBg,
					matteColor: doc.backgroundColor !== 'transparent' ? doc.backgroundColor : '#ffffff',
					trimTransparent: cfg.trimTransparent,
					resampleMode: cfg.resampleMode,
					dpi: cfg.dpi * row.scale
				})
				const actualExt = formatExtensionForMime(
					(res.actualMime as ExportImageFormat) || row.format
				)
				batchFiles.push({
					fileName: `${rowBase}.${actualExt}`,
					bytes: res.bytes
				})
			}
		}
		const unique = deduplicateExportFilenames(batchFiles)
		const zipMap: Record<string, Uint8Array> = {}
		for (const f of unique) zipMap[f.fileName] = f.bytes
		const zipBytes = zipSync(zipMap, { level: 6 })
		const zipName = `${baseFilename}-pack.zip`
		const saved = await saveBytesWithPicker(
			zipName,
			zipBytes,
			'Quick Export Pack',
			'application/zip',
			['.zip']
		)
		return {
			saved,
			summary: `Quick exported ${unique.length} outputs → ${zipName} (${formatByteSize(zipBytes.byteLength)})`
		}
	}

	if (cfg.target === 'imagelab') {
		const bytes = await saveProjectContainerAsync(doc)
		const fileName = `${baseFilename}.${PROJECT_FILE_EXT}`
		const saved = await saveBytesWithPicker(
			fileName,
			bytes,
			'ImageLab Project',
			IMAGELAB_MIMETYPE,
			[`.${PROJECT_FILE_EXT}`]
		)
		return { saved, summary: `Quick saved ${fileName}` }
	}

	if (cfg.target === 'svg') {
		const svg = buildDocumentSvgMarkup(sDoc, {
			renderProceduralSvg: (l) =>
				l.proceduralSpec
					? renderProceduralSvgMarkup(l.proceduralSpec, l.width, l.height, doc.brandKit)
					: null
		})
		const fileName = `${baseFilename}.svg`
		const saved = await saveBytesWithPicker(fileName, strToU8(svg), 'SVG', 'image/svg+xml', [
			'.svg'
		])
		return { saved, summary: `Quick exported ${fileName}` }
	}

	if (cfg.target === 'print-pdf') {
		const res = await exportDocumentToPrintPdf(doc, {
			exportMode: cfg.pdfMode ?? 'pages',
			colorSpace: cfg.pdfColorSpace ?? 'cmyk',
			cmykProfile: cfg.pdfCmykProfile ?? 'fogra39',
			textMode: cfg.pdfTextMode ?? 'selectable',
			rasterDpi: cfg.pdfRasterDpi,
			imageCompression: cfg.pdfImageCompression ?? 'lossless',
			imageQuality: cfg.pdfImageQuality ?? 0.88,
			includeBleed: cfg.pdfIncludeBleed ?? true,
			cropMarks: cfg.pdfCropMarks ?? true,
			bleedMarks: cfg.pdfBleedMarks ?? false,
			registrationMarks: cfg.pdfRegMarks ?? true,
			colorBars: cfg.pdfColorBars ?? false,
			pageInfo: cfg.pdfPageInfo ?? true
		})
		const fileName = `${baseFilename}.pdf`
		const saved = await saveBytesWithPicker(
			fileName,
			res.bytes,
			'Print PDF 1.7',
			'application/pdf',
			['.pdf']
		)
		return {
			saved,
			summary: `Quick exported ${fileName} (${res.pdfPageCount}P · ${formatByteSize(res.bytes.byteLength)})`
		}
	}

	if (cfg.target === 'psd') {
		const bytes = await exportDocumentToPsd(sDoc, {
			includeComposite: cfg.psdComposite ?? true,
			includeBackground: cfg.psdIncludeBackground ?? sDoc.backgroundColor !== 'transparent',
			preserveText: cfg.psdPreserveText ?? true,
			includeMasks: cfg.psdIncludeMasks ?? true,
			includeGroups: cfg.psdIncludeGroups ?? true,
			dpi: cfg.dpi
		})
		const fileName = `${baseFilename}.psd`
		const saved = await saveBytesWithPicker(
			fileName,
			bytes,
			'Photoshop Document',
			'image/vnd.adobe.photoshop',
			['.psd']
		)
		return { saved, summary: `Quick exported ${fileName} (${formatByteSize(bytes.byteLength)})` }
	}

	// Default / Raster Quick Export (PNG / WebP / JPEG / AVIF)
	if (!compositor) throw new Error('Compositor unavailable for Quick Export')
	const mime: ExportImageFormat =
		cfg.target === 'image/webp' || cfg.target === 'image/jpeg' || cfg.target === 'image/avif'
			? cfg.target
			: 'image/png'
	const rawBlob = await compositor.exportCompositedBlob(sDoc, 'image/png', 1, true)
	const canvas = await applySelectionMaskToCanvas(await blobToCanvas(rawBlob), scoped)
	let outW = sDoc.width
	let outH = sDoc.height
	if (cfg.maxEdgePx && Math.max(outW, outH) > cfg.maxEdgePx) {
		const r = cfg.maxEdgePx / Math.max(outW, outH)
		outW = Math.max(1, Math.round(outW * r))
		outH = Math.max(1, Math.round(outH * r))
	} else if (cfg.scale && cfg.scale !== 1) {
		const d = computeScaledExportDims(outW, outH, cfg.scale)
		outW = d.width
		outH = d.height
	}
	const res = await processExportCanvas(canvas, {
		format: mime,
		quality: cfg.quality,
		targetWidth: outW,
		targetHeight: outH,
		transparentBg: cfg.transparentBg,
		matteColor: doc.backgroundColor !== 'transparent' ? doc.backgroundColor : '#ffffff',
		trimTransparent: cfg.trimTransparent,
		resampleMode: cfg.resampleMode,
		dpi: cfg.dpi
	})
	const ext = formatExtensionForMime((res.actualMime as ExportImageFormat) || mime)
	const fileName = `${baseFilename}.${ext}`
	const saved = await saveBytesWithPicker(fileName, res.bytes, 'Quick Export', res.actualMime, [
		`.${ext}`
	])
	return {
		saved,
		summary: `Quick exported ${fileName} (${res.width}×${res.height} · ${formatByteSize(res.bytes.byteLength)})`
	}
}
