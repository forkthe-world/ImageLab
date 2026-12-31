// Live Export Studio <dialog> (Modular Atelier Orchestrator — M1 + Cross-Platform WebKit)
// ---------------------------------------------------------------------------------------
// Description: Streamlined Export Studio uniting preset & 1-click format pills, honest WebP/AVIF
// capability probes (pure-Rust WebP fallback on macOS/Linux Tauri), synchronous-gesture Copy PNG
// to Clipboard (Safari/WKWebView safe), Export Scope (Canvas/Page, Selected Layers, Active
// Selection), Filename Token Templates, optional Multi-Output Queue, Print PDF 1.7, Layered PSD,
// 16-bit PNG/TIFF, SVG, Packs, and Browser/Tauri Folder delivery.

import { strToU8, zipSync } from 'fflate'
import { Download, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getEffectiveKey } from '../../lib/aiClient'
import { buildAovPackZip } from '../../lib/aovExport'
import {
	buildArtboardSvgMarkup,
	getEffectiveArtboards,
	sanitizeArtboardFileSlug
} from '../../lib/artboards'
import { dataUrlToBytes, IMAGELAB_MIMETYPE, PROJECT_FILE_EXT } from '../../lib/container'
import { saveProjectContainerAsync } from '../../lib/containerClient'
import {
	exportDocumentToPrintPdf,
	getEffectivePrintSettings,
	isEditorialDocument,
	parsePageRange,
	runEditorialPreflight,
	type CmykProfileId,
	type PdfColorSpace,
	type PdfExportMode,
	type PdfImageCompression,
	type PdfTextMode
} from '../../lib/editorial'
import {
	deduplicateExportFilenames,
	deleteCustomExportPreset,
	formatExportFilename,
	getAllExportPresets,
	loadLastExportConfig,
	readDocExportRecipe,
	saveCustomExportPreset,
	saveLastExportConfig,
	type ExportOutputRow,
	type ExportPreset,
	type ExportPresetConfig,
	type ExportScopeKind,
	type ExportTarget
} from '../../lib/exportPresets'
import { applySelectionMaskToCanvas, buildScopedExportDocument } from '../../lib/exportScope'
import {
	computeCustomAspectDim,
	computeOpaqueAlphaBounds,
	computeScaledExportDims,
	detectAvifEncodeSupport,
	detectWebpEncodeSupport,
	formatByteSize,
	formatExtensionForMime,
	processExportCanvas,
	type ExportImageFormat,
	type ExportResampleMode,
	type ExportScale,
	type WebpEncodeSupport
} from '../../lib/exportUtils'
import { useT, useTr } from '../../lib/i18n'
import { normalizeSelectedIds } from '../../lib/layerSelection'
import { saveBytesWithPicker } from '../../lib/localFiles'
import {
	buildSinglePageExportDocument,
	computeBatchPageTargetDims,
	resolveExportPageEntries,
	saveEntriesToPickedFolder,
	supportsDirectoryExportPicker,
	type ExportPageScope,
	type MultiPageDeliveryMode
} from '../../lib/multiPageExport'
import { copyImagePromiseToClipboard, formatRuntimeError } from '../../lib/platform'
import { renderProceduralSvgMarkup } from '../../lib/proceduralSvg'
import { exportDocumentToPsd } from '../../lib/psdInterop'
import { decodeRawLinearBuffer } from '../../lib/raw/rawDecoder'
import { DEFAULT_RAW_DEVELOP } from '../../lib/raw/rawFormats'
import {
	developLinearHalfBufferToRgb16,
	encodePng16,
	encodeTiff16Rgb,
	rgba8ToRgb16
} from '../../lib/raw/rawExportEncoders'
import { getCachedRawBuffer } from '../../lib/raw/rawTextureCache'
import { buildDocumentSvgMarkup } from '../../lib/svgParser'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { ExportFormatPanels, type ExportDocStats } from './export/ExportFormatPanels'
import { ExportMultiOutputQueue } from './export/ExportMultiOutputQueue'
import { ExportPresetBar } from './export/ExportPresetBar'
import { ExportPreviewStage } from './export/ExportPreviewStage'
import { useNativeDialog } from './useNativeDialog'
import { getActiveCompositor } from './Viewport'

const MAX_SAFE_EXPORT_PIXELS = 67_108_864 // 8192 × 8192 safety ceiling

const DEFAULT_OUTPUT_ROWS: ExportOutputRow[] = [
	{ id: 'row-1x-webp', format: 'image/webp', scale: 1, quality: 0.86, suffix: '' },
	{ id: 'row-2x-png', format: 'image/png', scale: 2, quality: 1, suffix: '@2x' }
]

function isRasterTarget(target: ExportTarget): target is ExportImageFormat {
	return (
		target === 'image/png' ||
		target === 'image/webp' ||
		target === 'image/jpeg' ||
		target === 'image/avif'
	)
}

function targetSupportsScope(target: ExportTarget): boolean {
	return (
		target !== 'imagelab' &&
		target !== 'print-pdf' &&
		target !== 'layers-zip' &&
		target !== 'aov-zip' &&
		target !== 'artboards-zip'
	)
}

async function decodeBlobToCanvas(blob: Blob): Promise<HTMLCanvasElement> {
	const bmp = await createImageBitmap(blob)
	try {
		const canvas = document.createElement('canvas')
		canvas.width = bmp.width
		canvas.height = bmp.height
		const ctx = canvas.getContext('2d')!
		ctx.drawImage(bmp, 0, 0)
		return canvas
	} finally {
		bmp.close()
	}
}

export function ExportDialog() {
	const tr = useTr()
	const t = useT()
	const open = useStudioStore((s) => s.exportOpen)
	const exportInitialScope = useStudioStore((s) => s.exportInitialScope)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const rawSelectedLayerIds = useStudioStore((s) => s.selectedLayerIds)
	const activeSelection = useStudioStore((s) => s.activeSelection)
	const settings = useStudioStore((s) => s.settings)
	const setExportOpen = useStudioStore((s) => s.setExportOpen)
	const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen)
	const setActiveDocExportRecipe = useStudioStore((s) => s.setActiveDocExportRecipe)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const setStatusMessage = useStudioStore((s) => s.setStatusMessage)
	const showToast = useStudioStore((s) => s.showToast)
	const hasKey = Boolean(getEffectiveKey(settings.provider, settings))

	const dialogRef = useRef<HTMLDialogElement>(null)
	useNativeDialog(dialogRef, open, () => setExportOpen(false))

	const selectedLayerIds = useMemo(
		() =>
			normalizeSelectedIds(
				activeDoc.layers.map((l) => l.id),
				rawSelectedLayerIds,
				activeDoc.selectedLayerId
			),
		[activeDoc.layers, activeDoc.selectedLayerId, rawSelectedLayerIds]
	)
	const hasSelection = Boolean(
		activeSelection && activeSelection.width >= 1 && activeSelection.height >= 1
	)

	// --- Presets, Scope, Target & Format Options ---
	const [presets, setPresets] = useState<ExportPreset[]>(() => getAllExportPresets())
	const [activePresetId, setActivePresetId] = useState<string | null>(null)
	const [target, setTarget] = useState<ExportTarget>('image/png')
	const [scope, setScope] = useState<ExportScopeKind>('document')
	const [avifSupported, setAvifSupported] = useState(false)
	const [webpSupport, setWebpSupport] = useState<WebpEncodeSupport>('canvas')
	const [quality, setQuality] = useState(0.9)
	const [scale, setScale] = useState<ExportScale | null>(1)
	const [targetWidth, setTargetWidth] = useState(activeDoc.width)
	const [targetHeight, setTargetHeight] = useState(activeDoc.height)
	const [aspectLocked, setAspectLocked] = useState(true)
	const [dpi, setDpi] = useState(activeDoc.dpi ?? 72)
	const [transparentBg, setTransparentBg] = useState(activeDoc.backgroundColor === 'transparent')
	const [matteColor, setMatteColor] = useState(
		activeDoc.backgroundColor !== 'transparent' ? activeDoc.backgroundColor : '#ffffff'
	)
	const [trimTransparent, setTrimTransparent] = useState(false)
	const [resampleMode, setResampleMode] = useState<ExportResampleMode>('high')
	const [filenameTemplate, setFilenameTemplate] = useState('')

	// --- Multi-Output Queue ---
	const [multiOutputEnabled, setMultiOutputEnabled] = useState(false)
	const [outputRows, setOutputRows] = useState<ExportOutputRow[]>(DEFAULT_OUTPUT_ROWS)

	// --- Layered PSD options ---
	const [psdComposite, setPsdComposite] = useState(true)
	const [psdIncludeBackground, setPsdIncludeBackground] = useState(
		activeDoc.backgroundColor !== 'transparent'
	)
	const [psdPreserveText, setPsdPreserveText] = useState(true)
	const [psdIncludeMasks, setPsdIncludeMasks] = useState(true)
	const [psdIncludeGroups, setPsdIncludeGroups] = useState(true)

	// --- Multi-Page & Legacy Artboards options ---
	const effectiveArtboards = useMemo(() => getEffectiveArtboards(activeDoc), [activeDoc])
	const isMultiPage = effectiveArtboards.length > 1
	const [previewPageIndex, setPreviewPageIndex] = useState(0)
	const [pageScope, setPageScope] = useState<ExportPageScope>('current')
	const [pageRangeInput, setPageRangeInput] = useState('1-2')
	const [deliveryMode, setDeliveryMode] = useState<MultiPageDeliveryMode>('zip')
	const [batchProgress, setBatchProgress] = useState<{
		done: number
		total: number
		label: string
	} | null>(null)
	const canSaveToFolder = useMemo(() => supportsDirectoryExportPicker(), [])

	const [selectedArtboardIds, setSelectedArtboardIds] = useState<string[]>([])
	const [screensFormat, setScreensFormat] = useState<
		'image/png' | 'image/webp' | 'image/jpeg' | 'svg'
	>('image/png')
	const [screensScales, setScreensScales] = useState<Array<1 | 2 | 3>>([1, 2])

	// --- Print PDF 1.7 options ---
	const [pdfMode, setPdfMode] = useState<PdfExportMode>('pages')
	const [pdfRange, setPdfRange] = useState('all')
	const [pdfColorSpace, setPdfColorSpace] = useState<PdfColorSpace>('cmyk')
	const [pdfCmykProfile, setPdfCmykProfile] = useState<Exclude<CmykProfileId, 'none'>>('fogra39')
	const [pdfTextMode, setPdfTextMode] = useState<PdfTextMode>('selectable')
	const [pdfRasterDpi, setPdfRasterDpi] = useState<number>(300)
	const [pdfImageCompression, setPdfImageCompression] = useState<PdfImageCompression>('lossless')
	const [pdfImageQuality, setPdfImageQuality] = useState<number>(0.88)
	const [pdfIncludeBleed, setPdfIncludeBleed] = useState(true)
	const [pdfCropMarks, setPdfCropMarks] = useState(true)
	const [pdfBleedMarks, setPdfBleedMarks] = useState(false)
	const [pdfRegMarks, setPdfRegMarks] = useState(true)
	const [pdfColorBars, setPdfColorBars] = useState(false)
	const [pdfPageInfo, setPdfPageInfo] = useState(true)
	const pdfPreflight = useMemo(
		() => (open && target === 'print-pdf' ? runEditorialPreflight(activeDoc) : null),
		[open, target, activeDoc]
	)

	// --- Preview & Clipboard state ---
	const [sourceCanvas, setSourceCanvas] = useState<HTMLCanvasElement | null>(null)
	const [sourcePreviewUrl, setSourcePreviewUrl] = useState<string | null>(null)
	const [sourceCompareUrl, setSourceCompareUrl] = useState<string | null>(null)
	const [baselinePngBytes, setBaselinePngBytes] = useState<number | null>(null)
	const [previewUrl, setPreviewUrl] = useState<string | null>(null)
	const [previewBytes, setPreviewBytes] = useState<number | null>(null)
	const [previewDims, setPreviewDims] = useState({
		width: activeDoc.width,
		height: activeDoc.height
	})
	const [previewLoading, setPreviewLoading] = useState(false)
	const [splitCompare, setSplitCompare] = useState(false)
	const [copiedFeedback, setCopiedFeedback] = useState(false)
	const [busy, setBusy] = useState(false)
	const [exportError, setExportError] = useState<string | null>(null)
	const copyTimerRef = useRef<number | null>(null)

	useEffect(() => {
		if (open) setExportError(null)
	}, [open])

	const reportExportError = (prefix: string, err: unknown) => {
		const msg = `${prefix}: ${formatRuntimeError(err)}`
		setExportError(msg)
		setStatusMessage(msg)
		showToast(msg, 'error')
	}

	const reportExportSuccess = (msg: string) => {
		setExportError(null)
		setStatusMessage(msg)
		showToast(msg, 'success')
	}

	useEffect(() => {
		return () => {
			if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
		}
	}, [])

	const hasDocRecipe = Boolean(readDocExportRecipe(activeDoc))
	const isRaster = isRasterTarget(target)
	const rasterFormat: ExportImageFormat = isRaster ? target : 'image/png'
	const effectiveScope: ExportScopeKind =
		scope === 'selected-layers' && selectedLayerIds.length === 0
			? 'document'
			: scope === 'selection' && !hasSelection
				? 'document'
				: scope
	const safePreviewPageIdx = Math.max(0, Math.min(effectiveArtboards.length - 1, previewPageIndex))

	// Build scoped preview document (`document` / `selected-layers` / `selection`)
	const scopedPreview = useMemo(
		() =>
			buildScopedExportDocument(activeDoc, {
				scope: effectiveScope,
				pageIndex: safePreviewPageIdx,
				selectedLayerIds,
				selection: activeSelection
			}),
		[activeDoc, effectiveScope, safePreviewPageIdx, selectedLayerIds, activeSelection]
	)
	const refPageW = scopedPreview.doc.width
	const refPageH = scopedPreview.doc.height

	const supportsPerPageScope =
		isMultiPage &&
		effectiveScope === 'document' &&
		(multiOutputEnabled ||
			isRaster ||
			target === 'png-16' ||
			target === 'tiff-16' ||
			target === 'svg' ||
			target === 'psd')

	const resolvedPages = useMemo(
		() =>
			resolveExportPageEntries(activeDoc, {
				scope: supportsPerPageScope ? pageScope : 'current',
				rangeInput: pageRangeInput,
				currentPageIndex: safePreviewPageIdx
			}),
		[activeDoc, pageRangeInput, pageScope, safePreviewPageIdx, supportsPerPageScope]
	)
	const isMultiPageBatch = supportsPerPageScope && resolvedPages.entries.length > 1

	// Probe browser AVIF & WebP encoding capability once
	useEffect(() => {
		let active = true
		void detectAvifEncodeSupport().then((ok) => {
			if (active) setAvifSupported(ok)
		})
		void detectWebpEncodeSupport().then((mode) => {
			if (active) {
				setWebpSupport(mode)
				if (mode === 'none') {
					setTarget((prev) => (prev === 'image/webp' ? 'image/png' : prev))
				}
			}
		})
		return () => {
			active = false
		}
	}, [])

	const applyPresetConfig = (cfg: ExportPresetConfig, baseW: number, baseH: number) => {
		setTarget(cfg.target === 'image/webp' && webpSupport === 'none' ? 'image/png' : cfg.target)
		if (cfg.scope) setScope(cfg.scope)
		setQuality(cfg.quality)
		setDpi(cfg.dpi)
		setTransparentBg(cfg.transparentBg)
		setTrimTransparent(cfg.trimTransparent)
		setResampleMode(cfg.resampleMode)
		if (cfg.filenameTemplate !== undefined) setFilenameTemplate(cfg.filenameTemplate)
		if (cfg.deliveryMode) setDeliveryMode(cfg.deliveryMode)
		if (cfg.multiOutputEnabled && cfg.outputRows && cfg.outputRows.length > 0) {
			setMultiOutputEnabled(true)
			setOutputRows(cfg.outputRows.map((r) => ({ ...r })))
		} else {
			setMultiOutputEnabled(false)
		}
		if (cfg.maxEdgePx && cfg.maxEdgePx > 0) {
			setScale(null)
			const longEdge = Math.max(baseW, baseH)
			if (longEdge > cfg.maxEdgePx) {
				const ratio = cfg.maxEdgePx / longEdge
				setTargetWidth(Math.max(1, Math.round(baseW * ratio)))
				setTargetHeight(Math.max(1, Math.round(baseH * ratio)))
			} else {
				setTargetWidth(baseW)
				setTargetHeight(baseH)
			}
		} else {
			const nextScale = cfg.scale ?? 1
			setScale(nextScale)
			const dims = computeScaledExportDims(baseW, baseH, nextScale)
			setTargetWidth(dims.width)
			setTargetHeight(dims.height)
		}
		if (cfg.pdfMode) setPdfMode(cfg.pdfMode)
		if (cfg.pdfColorSpace) setPdfColorSpace(cfg.pdfColorSpace)
		if (cfg.pdfCmykProfile) setPdfCmykProfile(cfg.pdfCmykProfile)
		if (cfg.pdfTextMode) setPdfTextMode(cfg.pdfTextMode)
		if (cfg.pdfRasterDpi !== undefined) setPdfRasterDpi(cfg.pdfRasterDpi)
		if (cfg.pdfImageCompression) setPdfImageCompression(cfg.pdfImageCompression)
		if (cfg.pdfImageQuality !== undefined) setPdfImageQuality(cfg.pdfImageQuality)
		if (cfg.pdfIncludeBleed !== undefined) setPdfIncludeBleed(cfg.pdfIncludeBleed)
		if (cfg.pdfCropMarks !== undefined) setPdfCropMarks(cfg.pdfCropMarks)
		if (cfg.pdfBleedMarks !== undefined) setPdfBleedMarks(cfg.pdfBleedMarks)
		if (cfg.pdfRegMarks !== undefined) setPdfRegMarks(cfg.pdfRegMarks)
		if (cfg.pdfColorBars !== undefined) setPdfColorBars(cfg.pdfColorBars)
		if (cfg.pdfPageInfo !== undefined) setPdfPageInfo(cfg.pdfPageInfo)
		if (cfg.psdComposite !== undefined) setPsdComposite(cfg.psdComposite)
		if (cfg.psdIncludeBackground !== undefined) setPsdIncludeBackground(cfg.psdIncludeBackground)
		if (cfg.psdPreserveText !== undefined) setPsdPreserveText(cfg.psdPreserveText)
		if (cfg.psdIncludeMasks !== undefined) setPsdIncludeMasks(cfg.psdIncludeMasks)
		if (cfg.psdIncludeGroups !== undefined) setPsdIncludeGroups(cfg.psdIncludeGroups)
	}

	const collectCurrentConfig = (): ExportPresetConfig => ({
		target,
		scope: effectiveScope,
		quality,
		scale,
		dpi,
		transparentBg,
		trimTransparent,
		resampleMode,
		pageScope,
		deliveryMode,
		filenameTemplate: filenameTemplate.trim() || undefined,
		multiOutputEnabled,
		outputRows: outputRows.map((r) => ({ ...r })),
		pdfMode,
		pdfColorSpace,
		pdfCmykProfile,
		pdfTextMode,
		pdfRasterDpi,
		pdfImageCompression,
		pdfImageQuality,
		pdfIncludeBleed,
		pdfCropMarks,
		pdfBleedMarks,
		pdfRegMarks,
		pdfColorBars,
		pdfPageInfo,
		psdComposite,
		psdIncludeBackground,
		psdPreserveText,
		psdIncludeMasks,
		psdIncludeGroups
	})

	// Hydrate dialog state on open (initialScope -> .ilb recipe -> sticky config -> doc default)
	useEffect(() => {
		if (!open) return
		setPresets(getAllExportPresets())
		setActivePresetId(null)
		setCopiedFeedback(false)
		setBatchProgress(null)

		const pages = getEffectiveArtboards(activeDoc)
		const initialPageIdx = Math.max(
			0,
			pages.findIndex((p) => p.id === activeDoc.activeArtboardId)
		)
		const activeAb = pages[initialPageIdx]
		const initW = activeAb?.width ?? activeDoc.width
		const initH = activeAb?.height ?? activeDoc.height

		setPreviewPageIndex(initialPageIdx)
		setPageScope(pages.length > 1 ? 'all' : 'current')
		setPageRangeInput(pages.length > 1 ? `1-${pages.length}` : '1')
		setSelectedArtboardIds(pages.map((a) => a.id))
		setPsdIncludeBackground(activeDoc.backgroundColor !== 'transparent')
		if (activeDoc.backgroundColor !== 'transparent') {
			setMatteColor(activeDoc.backgroundColor)
		}
		const ps = getEffectivePrintSettings(activeDoc)
		if (ps.cmykSoftProof.profile !== 'none') {
			setPdfCmykProfile(ps.cmykSoftProof.profile)
		}

		const docRecipe = readDocExportRecipe(activeDoc)
		const stickyCfg = loadLastExportConfig()
		const hydrated = docRecipe ?? stickyCfg

		if (hydrated) {
			applyPresetConfig(hydrated, initW, initH)
		} else {
			setMultiOutputEnabled(false)
			setScale(1)
			setTargetWidth(initW)
			setTargetHeight(initH)
			setDpi(activeDoc.dpi ?? 72)
			setPdfRasterDpi(activeDoc.dpi && activeDoc.dpi <= 150 ? 150 : 300)
			setTransparentBg(activeDoc.backgroundColor === 'transparent')
			setDeliveryMode('zip')
			if (
				useStudioStore.getState().activeTool === 'artboard' &&
				activeDoc.artboards &&
				activeDoc.artboards.length > 1
			) {
				setTarget('artboards-zip')
			} else if (isEditorialDocument(activeDoc)) {
				setTarget('print-pdf')
			} else {
				setTarget('image/png')
			}
		}

		if (exportInitialScope) {
			setScope(exportInitialScope)
			if (exportInitialScope === 'selected-layers') {
				setTransparentBg(true)
			}
			const currTarget = hydrated?.target ?? 'image/png'
			if (!targetSupportsScope(currTarget)) {
				setTarget('image/png')
			}
		} else {
			setScope('document')
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, activeDoc.id, exportInitialScope])

	// Keep target dimensions synced to active scoped bounds when using a scale preset
	useEffect(() => {
		if (!open || scale === null) return
		const dims = computeScaledExportDims(refPageW, refPageH, scale)
		setTargetWidth(dims.width)
		setTargetHeight(dims.height)
	}, [open, refPageW, refPageH, scale])

	// Capture lossless WebGL2 composite for the current scoped preview document
	useEffect(() => {
		if (!open) {
			setSourceCanvas(null)
			setBaselinePngBytes(null)
			setSourcePreviewUrl((prev) => {
				if (prev) URL.revokeObjectURL(prev)
				return null
			})
			setSourceCompareUrl((prev) => {
				if (prev) URL.revokeObjectURL(prev)
				return null
			})
			setPreviewUrl((prev) => {
				if (prev) URL.revokeObjectURL(prev)
				return null
			})
			setPreviewBytes(null)
			return
		}
		let cancelled = false
		setPreviewLoading(true)
		void (async () => {
			try {
				const comp = getActiveCompositor()
				if (!comp) return
				const losslessBlob = await comp.exportCompositedBlob(
					scopedPreview.doc,
					'image/png',
					1,
					true
				)
				if (cancelled) return
				let canvas = await decodeBlobToCanvas(losslessBlob)
				canvas = await applySelectionMaskToCanvas(canvas, scopedPreview)
				if (cancelled) return

				let displayBlob = losslessBlob
				if (scopedPreview.effectiveScope === 'selection') {
					const maskedBlob = await new Promise<Blob | null>((resolve) =>
						canvas.toBlob((b) => resolve(b), 'image/png')
					)
					if (maskedBlob) displayBlob = maskedBlob
				}
				if (cancelled) return

				const srcUrl = URL.createObjectURL(displayBlob)
				setSourceCanvas(canvas)
				setBaselinePngBytes(displayBlob.size)
				setPreviewDims({ width: canvas.width, height: canvas.height })
				setSourcePreviewUrl((prev) => {
					if (prev) URL.revokeObjectURL(prev)
					return srcUrl
				})
				setPreviewLoading(false)
			} catch (err) {
				console.warn('[ExportDialog] Failed to capture master composite:', err)
				if (!cancelled) setPreviewLoading(false)
			}
		})()
		return () => {
			cancelled = true
		}
	}, [open, scopedPreview, activeDoc.modifiedAt])

	// Re-encode live compressed preview whenever raster parameters change (debounced)
	useEffect(() => {
		if (!open || !sourceCanvas || !isRaster) return
		let cancelled = false
		setPreviewLoading(true)
		const timer = window.setTimeout(() => {
			void (async () => {
				try {
					const res = await processExportCanvas(sourceCanvas, {
						format: rasterFormat,
						quality,
						targetWidth,
						targetHeight,
						transparentBg,
						matteColor,
						trimTransparent,
						resampleMode,
						dpi
					})
					if (cancelled) return
					const nextUrl = URL.createObjectURL(res.blob)
					setPreviewUrl((prev) => {
						if (prev) URL.revokeObjectURL(prev)
						return nextUrl
					})
					setPreviewBytes(res.bytes.byteLength)
					setPreviewDims({ width: res.width, height: res.height })

					if (splitCompare) {
						const refRes = await processExportCanvas(sourceCanvas, {
							format: 'image/png',
							quality: 1,
							targetWidth,
							targetHeight,
							transparentBg: rasterFormat === 'image/jpeg' ? false : transparentBg,
							matteColor,
							trimTransparent,
							resampleMode,
							dpi: 0
						})
						if (cancelled) return
						const refUrl = URL.createObjectURL(refRes.blob)
						setSourceCompareUrl((prev) => {
							if (prev) URL.revokeObjectURL(prev)
							return refUrl
						})
					}
				} catch (err) {
					console.warn('[ExportDialog] Preview encode failed:', err)
				} finally {
					if (!cancelled) setPreviewLoading(false)
				}
			})()
		}, 120)
		return () => {
			cancelled = true
			window.clearTimeout(timer)
		}
	}, [
		open,
		sourceCanvas,
		isRaster,
		rasterFormat,
		quality,
		targetWidth,
		targetHeight,
		transparentBg,
		matteColor,
		trimTransparent,
		resampleMode,
		dpi,
		splitCompare
	])

	const docStats: ExportDocStats = useMemo(() => {
		let rasterCount = 0
		let vectorCount = 0
		let textCount = 0
		let maskCount = 0
		let mapCount = 0
		for (const layer of activeDoc.layers) {
			if (layer.kind === 'text') textCount++
			else if (layer.vectorScene || layer.shapeSpec || layer.kind === 'svg') vectorCount++
			else rasterCount++
			if (layer.maskDataUrl) maskCount++
			if (layer.perception.normalDataUrl) mapCount++
			if (layer.perception.depthDataUrl) mapCount++
			if (layer.perception.albedoDataUrl) mapCount++
		}
		return {
			total: activeDoc.layers.length,
			rasterCount,
			vectorCount,
			textCount,
			maskCount,
			mapCount,
			groupCount: activeDoc.groups?.length ?? 0,
			guideCount: activeDoc.guides?.length ?? 0,
			historyCount: activeDoc.history.length
		}
	}, [activeDoc.layers, activeDoc.groups, activeDoc.guides, activeDoc.history.length])

	const stageImageDims = isRaster ? previewDims : { width: refPageW, height: refPageH }

	const trimNotice = useMemo(() => {
		if (!isRaster || !trimTransparent || !sourceCanvas) return null
		const ctx = sourceCanvas.getContext('2d')
		if (!ctx) return null
		const bounds = computeOpaqueAlphaBounds(
			ctx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height).data,
			sourceCanvas.width,
			sourceCanvas.height
		)
		if (!bounds) return 'Fully transparent'
		if (bounds.width === sourceCanvas.width && bounds.height === sourceCanvas.height) {
			return 'No margins to trim'
		}
		return `${bounds.width}×${bounds.height} source bounds`
	}, [isRaster, trimTransparent, sourceCanvas])

	const handleSelectScale = (sc: ExportScale) => {
		setActivePresetId(null)
		setScale(sc)
		const dims = computeScaledExportDims(refPageW, refPageH, sc)
		setTargetWidth(dims.width)
		setTargetHeight(dims.height)
	}

	const handleCustomWidth = (raw: number) => {
		if (!Number.isFinite(raw) || raw < 1) return
		setActivePresetId(null)
		setScale(null)
		if (aspectLocked) {
			const next = computeCustomAspectDim('width', raw, refPageW, refPageH)
			setTargetWidth(next.width)
			setTargetHeight(next.height)
		} else {
			setTargetWidth(Math.max(1, Math.min(16384, Math.round(raw))))
		}
	}

	const handleCustomHeight = (raw: number) => {
		if (!Number.isFinite(raw) || raw < 1) return
		setActivePresetId(null)
		setScale(null)
		if (aspectLocked) {
			const next = computeCustomAspectDim('height', raw, refPageW, refPageH)
			setTargetWidth(next.width)
			setTargetHeight(next.height)
		} else {
			setTargetHeight(Math.max(1, Math.min(16384, Math.round(raw))))
		}
	}

	const handleChangeScope = (nextScope: ExportScopeKind) => {
		setActivePresetId(null)
		setScope(nextScope)
		if (nextScope === 'selected-layers') {
			setTransparentBg(true)
		} else if (nextScope === 'document') {
			setTransparentBg(activeDoc.backgroundColor === 'transparent')
		}
	}

	const handleCopyToClipboard = () => {
		if (!sourceCanvas) return
		const snapCanvas = sourceCanvas
		const params = {
			format: 'image/png' as const,
			quality: 1,
			targetWidth: isRaster ? targetWidth : snapCanvas.width,
			targetHeight: isRaster ? targetHeight : snapCanvas.height,
			transparentBg: isRaster ? transparentBg : true,
			matteColor,
			trimTransparent: isRaster ? trimTransparent : false,
			resampleMode,
			dpi: 0
		}
		let copyDims = { width: params.targetWidth, height: params.targetHeight }
		// Call navigator.clipboard.write synchronously inside the click gesture (required by Safari/WKWebView)
		const blobPromise = processExportCanvas(snapCanvas, params).then((res) => {
			copyDims = { width: res.width, height: res.height }
			return res.blob
		})
		void copyImagePromiseToClipboard(blobPromise, 'image/png')
			.then((ok) => {
				if (ok) {
					setCopiedFeedback(true)
					setStatusMessage(`Copied PNG to clipboard (${copyDims.width}×${copyDims.height})`)
					if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
					copyTimerRef.current = window.setTimeout(() => setCopiedFeedback(false), 1800)
				} else {
					setStatusMessage('Clipboard image copy unavailable in this browser context.')
				}
			})
			.catch((err) => {
				setStatusMessage(
					`Clipboard copy failed: ${err instanceof Error ? err.message : 'Unknown error'}`
				)
			})
	}

	const deliverBatchEntries = async (
		files: ReadonlyArray<{ fileName: string; bytes: Uint8Array }>,
		zipFileName: string,
		zipDescription: string
	): Promise<boolean> => {
		const unique = deduplicateExportFilenames([...files])
		if (deliveryMode === 'folder' && canSaveToFolder) {
			const res = await saveEntriesToPickedFolder(unique)
			if (!res.saved) return false
			reportExportSuccess(
				`Exported ${res.count} file${res.count === 1 ? '' : 's'} into "${res.folderName ?? 'folder'}"`
			)
			return true
		}
		const zipMap: Record<string, Uint8Array> = {}
		for (const f of unique) zipMap[f.fileName] = f.bytes
		const zipBytes = zipSync(zipMap, { level: 6 })
		const ok = await saveBytesWithPicker(zipFileName, zipBytes, zipDescription, 'application/zip', [
			'.zip'
		])
		if (!ok) return false
		reportExportSuccess(
			`Exported ${unique.length} file${unique.length === 1 ? '' : 's'} to ${zipFileName} (${formatByteSize(zipBytes.byteLength)})`
		)
		return true
	}

	const buildStem = (opts?: {
		pageNumber?: number
		totalPages?: number
		pageName?: string
		scale?: number | null
		suffix?: string
		width?: number
		height?: number
	}) =>
		formatExportFilename(filenameTemplate, {
			docName: activeDoc.name,
			pageNumber: opts?.pageNumber,
			totalPages: opts?.totalPages,
			pageName: opts?.pageName,
			scale: opts?.scale,
			suffix: opts?.suffix,
			width: opts?.width ?? stageImageDims.width,
			height: opts?.height ?? stageImageDims.height
		})

	const handlePrimaryExport = async () => {
		setExportError(null)
		if (supportsPerPageScope && (resolvedPages.error || resolvedPages.entries.length === 0)) {
			const msg = resolvedPages.error ?? 'Select at least one page to export.'
			setExportError(msg)
			setStatusMessage(msg)
			return
		}

		// Persist sticky last-used export settings before dispatching export
		saveLastExportConfig(collectCurrentConfig())

		const renderProc = (layer: (typeof activeDoc.layers)[number]) =>
			layer.proceduralSpec
				? renderProceduralSvgMarkup(
						layer.proceduralSpec,
						layer.width,
						layer.height,
						activeDoc.brandKit
					)
				: null

		// --- Multi-Output Pack Runner ---
		if (multiOutputEnabled && outputRows.length > 0) {
			const comp = getActiveCompositor()
			if (!comp) {
				setStatusMessage('Compositor unavailable for Multi-Output export.')
				return
			}
			setBusy(true)
			try {
				const outFiles: Array<{ fileName: string; bytes: Uint8Array }> = []
				const pagesToRun =
					isMultiPageBatch && effectiveScope === 'document'
						? resolvedPages.entries
						: [
								{
									pageIndex: safePreviewPageIdx,
									pageNumber: safePreviewPageIdx + 1,
									artboard: effectiveArtboards[safePreviewPageIdx]!,
									fileSlug: buildStem()
								}
							]

				const totalJobs = pagesToRun.length * outputRows.length
				let doneJobs = 0

				for (const pageEntry of pagesToRun) {
					const pageScoped =
						effectiveScope === 'document'
							? buildScopedExportDocument(activeDoc, {
									scope: 'document',
									pageIndex: pageEntry.pageIndex
								})
							: scopedPreview
					const pDoc = pageScoped.doc
					let pageCanvas: HTMLCanvasElement | null = null

					for (const row of outputRows) {
						doneJobs += 1
						setBatchProgress({
							done: doneJobs - 1,
							total: totalJobs,
							label: `Exporting ${doneJobs}/${totalJobs}…`
						})

						const scaledDims = computeScaledExportDims(pDoc.width, pDoc.height, row.scale)
						const outW = row.format === 'svg' ? pDoc.width : scaledDims.width
						const outH = row.format === 'svg' ? pDoc.height : scaledDims.height
						const stem = buildStem({
							pageNumber:
								isMultiPage && effectiveScope === 'document' ? pageEntry.pageNumber : undefined,
							totalPages: effectiveScope === 'document' ? effectiveArtboards.length : 1,
							pageName: pageEntry.artboard?.name,
							scale: row.scale,
							suffix: row.suffix,
							width: outW,
							height: outH
						})

						if (row.format === 'svg') {
							const svg = buildDocumentSvgMarkup(pDoc, { renderProceduralSvg: renderProc })
							outFiles.push({ fileName: `${stem}.svg`, bytes: strToU8(svg) })
							continue
						}

						if (!pageCanvas) {
							if (
								pageEntry.pageIndex === safePreviewPageIdx &&
								sourceCanvas &&
								(effectiveScope !== 'document' || pagesToRun.length === 1)
							) {
								pageCanvas = sourceCanvas
							} else {
								const rawBlob = await comp.exportCompositedBlob(pDoc, 'image/png', 1, true)
								pageCanvas = await applySelectionMaskToCanvas(
									await decodeBlobToCanvas(rawBlob),
									pageScoped
								)
							}
						}

						if (outW * outH > MAX_SAFE_EXPORT_PIXELS) {
							throw new Error(`${stem} (${outW}×${outH}) exceeds 67 MP browser memory limit.`)
						}
						const res = await processExportCanvas(pageCanvas, {
							format: row.format,
							quality: row.quality,
							targetWidth: outW,
							targetHeight: outH,
							transparentBg,
							matteColor,
							trimTransparent,
							resampleMode,
							dpi: dpi * row.scale
						})
						const actualExt = formatExtensionForMime(
							(res.actualMime as ExportImageFormat) || row.format
						)
						outFiles.push({
							fileName: `${stem}.${actualExt}`,
							bytes: res.bytes
						})
					}
				}

				const saved = await deliverBatchEntries(
					outFiles,
					`${buildStem()}-pack.zip`,
					'Multi-Output Export Pack'
				)
				if (saved) dialogRef.current?.close()
			} catch (err) {
				reportExportError('Multi-Output export failed', err)
			} finally {
				setBusy(false)
				setBatchProgress(null)
			}
			return
		}

		// --- Raster Export (PNG / WebP / JPEG / AVIF) ---
		if (isRaster) {
			if (!isMultiPageBatch && !sourceCanvas) return
			if (targetWidth * targetHeight > MAX_SAFE_EXPORT_PIXELS) {
				setStatusMessage(
					`Export size ${targetWidth}×${targetHeight} exceeds the 67 MP (8192×8192) browser memory limit.`
				)
				return
			}
			setBusy(true)
			try {
				const ext = formatExtensionForMime(rasterFormat)

				if (!isMultiPageBatch) {
					const singleEntry = resolvedPages.entries[0]
					let pageCanvas = sourceCanvas!
					if (
						effectiveScope === 'document' &&
						singleEntry &&
						singleEntry.pageIndex !== safePreviewPageIdx
					) {
						const comp = getActiveCompositor()
						if (!comp) throw new Error('Compositor unavailable')
						const pageDoc = buildSinglePageExportDocument(activeDoc, singleEntry.pageIndex)
						const blob = await comp.exportCompositedBlob(pageDoc, 'image/png', 1, true)
						pageCanvas = await decodeBlobToCanvas(blob)
					}
					const singleDims =
						effectiveScope === 'document' && singleEntry
							? computeBatchPageTargetDims(
									singleEntry.artboard.width,
									singleEntry.artboard.height,
									{
										scalePreset: scale,
										refPageWidth: refPageW,
										refPageHeight: refPageH,
										refTargetWidth: targetWidth,
										refTargetHeight: targetHeight
									}
								)
							: { width: targetWidth, height: targetHeight }
					const res = await processExportCanvas(pageCanvas, {
						format: rasterFormat,
						quality,
						targetWidth: singleDims.width,
						targetHeight: singleDims.height,
						transparentBg,
						matteColor,
						trimTransparent,
						resampleMode,
						dpi
					})
					const stem = buildStem({
						pageNumber:
							isMultiPage && effectiveScope === 'document' ? singleEntry?.pageNumber : undefined,
						totalPages: effectiveScope === 'document' ? effectiveArtboards.length : 1,
						pageName: singleEntry?.artboard.name,
						scale,
						width: res.width,
						height: res.height
					})
					const actualExt = formatExtensionForMime(
						(res.actualMime as ExportImageFormat) || rasterFormat
					)
					const fileName = `${stem}.${actualExt}`
					const saved = await saveBytesWithPicker(
						fileName,
						res.bytes,
						'Image Export',
						res.actualMime,
						[`.${actualExt}`]
					)
					if (saved) {
						reportExportSuccess(
							`Exported ${fileName} (${res.width}×${res.height} · ${formatByteSize(res.bytes.byteLength)})`
						)
						dialogRef.current?.close()
					}
					return
				}

				const comp = getActiveCompositor()
				if (!comp) throw new Error('Compositor unavailable for multi-page export')
				const entries = resolvedPages.entries
				const outFiles: Array<{ fileName: string; bytes: Uint8Array }> = []
				for (let i = 0; i < entries.length; i++) {
					const entry = entries[i]!
					setBatchProgress({
						done: i,
						total: entries.length,
						label: `Exporting page ${entry.pageNumber} (${i + 1}/${entries.length})…`
					})
					const pageDoc = buildSinglePageExportDocument(activeDoc, entry.pageIndex)
					const blob = await comp.exportCompositedBlob(pageDoc, 'image/png', 1, true)
					const pageCanvas = await decodeBlobToCanvas(blob)
					const pageDims = computeBatchPageTargetDims(entry.artboard.width, entry.artboard.height, {
						scalePreset: scale,
						refPageWidth: refPageW,
						refPageHeight: refPageH,
						refTargetWidth: targetWidth,
						refTargetHeight: targetHeight
					})
					if (pageDims.width * pageDims.height > MAX_SAFE_EXPORT_PIXELS) {
						throw new Error(`Page ${entry.pageNumber} exceeds 67 MP browser memory limit.`)
					}
					const res = await processExportCanvas(pageCanvas, {
						format: rasterFormat,
						quality,
						targetWidth: pageDims.width,
						targetHeight: pageDims.height,
						transparentBg,
						matteColor,
						trimTransparent,
						resampleMode,
						dpi
					})
					const stem = buildStem({
						pageNumber: entry.pageNumber,
						totalPages: effectiveArtboards.length,
						pageName: entry.artboard.name,
						scale,
						width: res.width,
						height: res.height
					})
					const actualExt = formatExtensionForMime(
						(res.actualMime as ExportImageFormat) || rasterFormat
					)
					outFiles.push({ fileName: `${stem}.${actualExt}`, bytes: res.bytes })
				}
				const saved = await deliverBatchEntries(
					outFiles,
					`${buildStem()}-pages-${ext}.zip`,
					'Multi-Page Image Export'
				)
				if (saved) dialogRef.current?.close()
			} catch (err) {
				reportExportError('Export failed', err)
			} finally {
				setBusy(false)
				setBatchProgress(null)
			}
			return
		}

		// --- Layered Photoshop (.psd) ---
		if (target === 'psd') {
			setBusy(true)
			try {
				const comp = getActiveCompositor()
				const renderPsdForDoc = async (
					pageDoc: typeof activeDoc,
					cachedCanvas?: HTMLCanvasElement | null
				) => {
					let compositeImageData:
						{ width: number; height: number; data: Uint8ClampedArray } | undefined
					if (psdComposite) {
						let src = cachedCanvas ?? null
						if (!src && comp) {
							const blob = await comp.exportCompositedBlob(pageDoc, 'image/png', 1, true)
							src = await decodeBlobToCanvas(blob)
						}
						if (src) {
							const flatCanvas = document.createElement('canvas')
							flatCanvas.width = pageDoc.width
							flatCanvas.height = pageDoc.height
							const fctx = flatCanvas.getContext('2d')!
							if (pageDoc.backgroundColor && pageDoc.backgroundColor !== 'transparent') {
								fctx.fillStyle = pageDoc.backgroundColor
								fctx.fillRect(0, 0, flatCanvas.width, flatCanvas.height)
							}
							fctx.drawImage(src, 0, 0, flatCanvas.width, flatCanvas.height)
							const img = fctx.getImageData(0, 0, flatCanvas.width, flatCanvas.height)
							compositeImageData = { width: img.width, height: img.height, data: img.data }
						}
					}
					return exportDocumentToPsd(pageDoc, {
						includeComposite: psdComposite,
						includeBackground: psdIncludeBackground,
						preserveText: psdPreserveText,
						includeMasks: psdIncludeMasks,
						includeGroups: psdIncludeGroups,
						dpi,
						compositeImageData
					})
				}

				if (!isMultiPageBatch) {
					const singleEntry = resolvedPages.entries[0]
					const pageDoc =
						effectiveScope !== 'document'
							? scopedPreview.doc
							: isMultiPage && singleEntry
								? buildSinglePageExportDocument(activeDoc, singleEntry.pageIndex)
								: activeDoc
					const useCached =
						effectiveScope !== 'document' ||
						!singleEntry ||
						singleEntry.pageIndex === safePreviewPageIdx
					const psdBytes = await renderPsdForDoc(pageDoc, useCached ? sourceCanvas : null)
					const stem = buildStem({
						pageNumber:
							isMultiPage && effectiveScope === 'document' ? singleEntry?.pageNumber : undefined,
						totalPages: effectiveScope === 'document' ? effectiveArtboards.length : 1,
						pageName: singleEntry?.artboard.name,
						width: pageDoc.width,
						height: pageDoc.height
					})
					const fileName = `${stem}.psd`
					const saved = await saveBytesWithPicker(
						fileName,
						psdBytes,
						'Adobe Photoshop Document',
						'image/vnd.adobe.photoshop',
						['.psd']
					)
					if (saved) {
						reportExportSuccess(
							`Exported ${fileName} (${pageDoc.layers.length} layers · ${formatByteSize(psdBytes.byteLength)})`
						)
						dialogRef.current?.close()
					}
					return
				}

				const entries = resolvedPages.entries
				const outFiles: Array<{ fileName: string; bytes: Uint8Array }> = []
				for (let i = 0; i < entries.length; i++) {
					const entry = entries[i]!
					setBatchProgress({
						done: i,
						total: entries.length,
						label: `Exporting PSD page ${entry.pageNumber} (${i + 1}/${entries.length})…`
					})
					const pageDoc = buildSinglePageExportDocument(activeDoc, entry.pageIndex)
					const psdBytes = await renderPsdForDoc(pageDoc, null)
					const stem = buildStem({
						pageNumber: entry.pageNumber,
						totalPages: effectiveArtboards.length,
						pageName: entry.artboard.name,
						width: pageDoc.width,
						height: pageDoc.height
					})
					outFiles.push({ fileName: `${stem}.psd`, bytes: psdBytes })
				}
				const saved = await deliverBatchEntries(
					outFiles,
					`${buildStem()}-pages-psd.zip`,
					'Multi-Page PSD Export'
				)
				if (saved) dialogRef.current?.close()
			} catch (err) {
				reportExportError('PSD export failed', err)
			} finally {
				setBusy(false)
				setBatchProgress(null)
			}
			return
		}

		// --- 16-bit PNG / TIFF ---
		if (target === 'png-16' || target === 'tiff-16') {
			setBusy(true)
			try {
				const isTiff = target === 'tiff-16'
				const ext = isTiff ? 'tif' : 'png'

				if (isMultiPageBatch) {
					const comp = getActiveCompositor()
					if (!comp) throw new Error('Compositor unavailable for multi-page 16-bit export')
					const entries = resolvedPages.entries
					const outFiles: Array<{ fileName: string; bytes: Uint8Array }> = []
					for (let i = 0; i < entries.length; i++) {
						const entry = entries[i]!
						setBatchProgress({
							done: i,
							total: entries.length,
							label: `Encoding 16-bit page ${entry.pageNumber} (${i + 1}/${entries.length})…`
						})
						const pageDoc = buildSinglePageExportDocument(activeDoc, entry.pageIndex)
						const blob = await comp.exportCompositedBlob(pageDoc, 'image/png', 1, true)
						const pageCanvas = await decodeBlobToCanvas(blob)
						const pctx = pageCanvas.getContext('2d')!
						const imgData = pctx.getImageData(0, 0, pageCanvas.width, pageCanvas.height)
						const rgb16 = rgba8ToRgb16(imgData.data, pageCanvas.width, pageCanvas.height)
						const bytes = isTiff
							? encodeTiff16Rgb(pageCanvas.width, pageCanvas.height, rgb16, dpi)
							: encodePng16(pageCanvas.width, pageCanvas.height, rgb16, 3, dpi)
						const stem = buildStem({
							pageNumber: entry.pageNumber,
							totalPages: effectiveArtboards.length,
							pageName: entry.artboard.name,
							width: pageCanvas.width,
							height: pageCanvas.height
						})
						outFiles.push({ fileName: `${stem}.${ext}`, bytes })
					}
					const saved = await deliverBatchEntries(
						outFiles,
						`${buildStem()}-pages-${ext}16.zip`,
						'Multi-Page 16-bit Export'
					)
					if (saved) dialogRef.current?.close()
					return
				}

				const visibleLayers = activeDoc.layers.filter((l) => l.visible && !l.isAiGuide)
				const singleRawLayer =
					effectiveScope === 'document' &&
					!isMultiPage &&
					visibleLayers.length === 1 &&
					visibleLayers[0]?.rawSpec &&
					!activeDoc.relight.enabled &&
					(!visibleLayers[0].filters || visibleLayers[0].filters.length === 0)
						? visibleLayers[0]
						: null

				let rgb16: Uint16Array
				let outW: number
				let outH: number

				if (singleRawLayer?.rawSpec) {
					const cached = getCachedRawBuffer(singleRawLayer.rawSpec.rawAssetId)
					let halfRgba = cached?.halfFloatRgba ?? null
					outW = cached?.width ?? singleRawLayer.rawSpec.workingWidth
					outH = cached?.height ?? singleRawLayer.rawSpec.workingHeight

					const nativePath = cached?.sourceNativePath ?? singleRawLayer.rawSpec.sourceNativePath
					const sourceFile = cached?.sourceFile
					if (nativePath || sourceFile) {
						try {
							setStatusMessage(
								`Developing full-resolution RAW ${singleRawLayer.rawSpec.sourceFileName}…`
							)
							const fullDecoded = await decodeRawLinearBuffer(
								{
									name: singleRawLayer.rawSpec.sourceFileName,
									nativePath,
									file: sourceFile
								},
								{ maxEdge: 0, cacheBuffer: false }
							)
							halfRgba = fullDecoded.buffer.halfFloatRgba
							outW = fullDecoded.buffer.width
							outH = fullDecoded.buffer.height
						} catch {
							// Fall back to cached working linear buffer
						}
					}

					if (halfRgba) {
						rgb16 = developLinearHalfBufferToRgb16(
							halfRgba,
							outW,
							outH,
							{
								...singleRawLayer.rawSpec,
								develop: { ...DEFAULT_RAW_DEVELOP, ...singleRawLayer.rawSpec.develop }
							},
							singleRawLayer.adjustments
						)
					} else if (sourceCanvas) {
						const ctx = sourceCanvas.getContext('2d')!
						const imgData = ctx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height)
						outW = sourceCanvas.width
						outH = sourceCanvas.height
						rgb16 = rgba8ToRgb16(imgData.data, outW, outH)
					} else {
						throw new Error('No image buffer available for 16-bit export')
					}
				} else if (sourceCanvas) {
					const ctx = sourceCanvas.getContext('2d')!
					const imgData = ctx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height)
					outW = sourceCanvas.width
					outH = sourceCanvas.height
					rgb16 = rgba8ToRgb16(imgData.data, outW, outH)
				} else {
					throw new Error('Composite buffer is still loading')
				}

				const bytes = isTiff
					? encodeTiff16Rgb(outW, outH, rgb16, dpi)
					: encodePng16(outW, outH, rgb16, 3, dpi)
				const singleEntry = resolvedPages.entries[0]
				const stem = buildStem({
					pageNumber:
						isMultiPage && effectiveScope === 'document' ? singleEntry?.pageNumber : undefined,
					totalPages: effectiveScope === 'document' ? effectiveArtboards.length : 1,
					pageName: singleEntry?.artboard.name,
					width: outW,
					height: outH
				})
				const fileName = `${stem}.${ext}`
				const saved = await saveBytesWithPicker(
					fileName,
					bytes,
					isTiff ? '16-bit TIFF Image' : '16-bit PNG Image',
					isTiff ? 'image/tiff' : 'image/png',
					[`.${ext}`]
				)
				if (saved) {
					reportExportSuccess(
						`Exported ${fileName} (16-bit · ${outW}×${outH} · ${formatByteSize(bytes.byteLength)})`
					)
					dialogRef.current?.close()
				}
			} catch (err) {
				reportExportError('16-bit export failed', err)
			} finally {
				setBusy(false)
				setBatchProgress(null)
			}
			return
		}

		// --- ImageLab Archive (.ilb) ---
		if (target === 'imagelab') {
			setBusy(true)
			try {
				const bytes = await saveProjectContainerAsync(activeDoc)
				const fileName = `${buildStem()}.${PROJECT_FILE_EXT}`
				const saved = await saveBytesWithPicker(
					fileName,
					bytes,
					'ImageLab Project',
					IMAGELAB_MIMETYPE,
					[`.${PROJECT_FILE_EXT}`]
				)
				if (saved) {
					reportExportSuccess(`Saved ${fileName}`)
					dialogRef.current?.close()
				}
			} catch (err) {
				reportExportError('Save failed', err)
			} finally {
				setBusy(false)
			}
			return
		}

		// --- Layered SVG ---
		if (target === 'svg') {
			setBusy(true)
			try {
				if (!isMultiPageBatch) {
					const singleEntry = resolvedPages.entries[0]
					const targetSvgDoc =
						effectiveScope !== 'document'
							? scopedPreview.doc
							: isMultiPage && singleEntry
								? buildSinglePageExportDocument(activeDoc, singleEntry.pageIndex)
								: activeDoc
					const svgDoc = buildDocumentSvgMarkup(targetSvgDoc, { renderProceduralSvg: renderProc })
					const stem = buildStem({
						pageNumber:
							isMultiPage && effectiveScope === 'document' ? singleEntry?.pageNumber : undefined,
						totalPages: effectiveScope === 'document' ? effectiveArtboards.length : 1,
						pageName: singleEntry?.artboard.name,
						width: targetSvgDoc.width,
						height: targetSvgDoc.height
					})
					const fileName = `${stem}.svg`
					const saved = await saveBytesWithPicker(
						fileName,
						strToU8(svgDoc),
						'Layered SVG',
						'image/svg+xml',
						['.svg']
					)
					if (saved) {
						reportExportSuccess(`Exported ${fileName}`)
						dialogRef.current?.close()
					}
					return
				}

				const entries = resolvedPages.entries
				const outFiles: Array<{ fileName: string; bytes: Uint8Array }> = []
				for (let i = 0; i < entries.length; i++) {
					const entry = entries[i]!
					setBatchProgress({
						done: i,
						total: entries.length,
						label: `Exporting SVG page ${entry.pageNumber} (${i + 1}/${entries.length})…`
					})
					const pageDoc = buildSinglePageExportDocument(activeDoc, entry.pageIndex)
					const svg = buildDocumentSvgMarkup(pageDoc, { renderProceduralSvg: renderProc })
					const stem = buildStem({
						pageNumber: entry.pageNumber,
						totalPages: effectiveArtboards.length,
						pageName: entry.artboard.name,
						width: pageDoc.width,
						height: pageDoc.height
					})
					outFiles.push({ fileName: `${stem}.svg`, bytes: strToU8(svg) })
				}
				const saved = await deliverBatchEntries(
					outFiles,
					`${buildStem()}-pages-svg.zip`,
					'Multi-Page SVG Export'
				)
				if (saved) dialogRef.current?.close()
			} catch (err) {
				reportExportError('SVG export failed', err)
			} finally {
				setBusy(false)
				setBatchProgress(null)
			}
			return
		}

		// --- Layers + Perception Maps ZIP ---
		if (target === 'layers-zip') {
			setBusy(true)
			try {
				const files: Record<string, Uint8Array> = {}
				let exportIdx = 0
				for (const layer of activeDoc.layers) {
					if (layer.isAiGuide) continue
					exportIdx += 1
					const prefix = `${String(exportIdx).padStart(2, '0')}_${layer.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}`
					if (layer.srcDataUrl) {
						const p = dataUrlToBytes(layer.srcDataUrl)
						files[`${prefix}.${p.ext}`] = p.bytes
					} else if (layer.kind === 'svg' && layer.svgMarkup) {
						files[`${prefix}.svg`] = strToU8(layer.svgMarkup)
					} else if (layer.proceduralSpec) {
						files[`${prefix}.svg`] = strToU8(
							renderProceduralSvgMarkup(
								layer.proceduralSpec,
								layer.width,
								layer.height,
								activeDoc.brandKit
							)
						)
					}
					if (layer.perception.normalDataUrl) {
						const p = dataUrlToBytes(layer.perception.normalDataUrl)
						files[`${prefix}_normals.${p.ext}`] = p.bytes
					}
					if (layer.perception.depthDataUrl) {
						const p = dataUrlToBytes(layer.perception.depthDataUrl)
						files[`${prefix}_depth.${p.ext}`] = p.bytes
					}
					if (layer.maskDataUrl) {
						const p = dataUrlToBytes(layer.maskDataUrl)
						files[`${prefix}_mask.${p.ext}`] = p.bytes
					}
				}
				const zipBytes = zipSync(files, { level: 6 })
				const fileName = `${buildStem()}_layers.zip`
				const saved = await saveBytesWithPicker(
					fileName,
					zipBytes,
					'ZIP Archive',
					'application/zip',
					['.zip']
				)
				if (saved) {
					reportExportSuccess(`Exported ${fileName}`)
					dialogRef.current?.close()
				}
			} catch (err) {
				reportExportError('Layers ZIP export failed', err)
			} finally {
				setBusy(false)
			}
			return
		}

		// --- 3D AOV Render-Pass Pack ---
		if (target === 'aov-zip') {
			const comp = getActiveCompositor()
			if (!comp) return
			setBusy(true)
			try {
				const beautyBlob = await comp.exportCompositedBlob(activeDoc, 'image/png', 1, transparentBg)
				const unlitDoc = { ...activeDoc, relight: { ...activeDoc.relight, enabled: false } }
				const unlitBlob = await comp.exportCompositedBlob(unlitDoc, 'image/png', 1, transparentBg)
				const beautyBytes = new Uint8Array(await beautyBlob.arrayBuffer())
				const unlitBytes = new Uint8Array(await unlitBlob.arrayBuffer())
				const zipBytes = buildAovPackZip(activeDoc, beautyBytes, unlitBytes)
				const fileName = `${buildStem()}-aov-pack.zip`
				const saved = await saveBytesWithPicker(
					fileName,
					zipBytes,
					'AOV Render-Pass Pack',
					'application/zip',
					['.zip']
				)
				if (saved) {
					reportExportSuccess(`Exported ${fileName}`)
					dialogRef.current?.close()
				}
			} catch (err) {
				reportExportError('AOV export failed', err)
			} finally {
				setBusy(false)
			}
			return
		}

		// --- Commercial Print PDF 1.7 ---
		if (target === 'print-pdf') {
			setBusy(true)
			try {
				const res = await exportDocumentToPrintPdf(activeDoc, {
					exportMode: pdfMode,
					pageRange: pdfRange,
					colorSpace: pdfColorSpace,
					cmykProfile: pdfCmykProfile,
					textMode: pdfTextMode,
					includeBleed: pdfIncludeBleed,
					cropMarks: pdfCropMarks,
					bleedMarks: pdfBleedMarks,
					registrationMarks: pdfRegMarks,
					colorBars: pdfColorBars,
					pageInfo: pdfPageInfo,
					rasterDpi: pdfRasterDpi > 0 ? pdfRasterDpi : undefined,
					imageCompression: pdfImageCompression,
					imageQuality: pdfImageQuality
				})
				const fileName = `${buildStem()}.pdf`
				const saved = await saveBytesWithPicker(
					fileName,
					res.bytes,
					'Print PDF 1.7',
					'application/pdf',
					['.pdf']
				)
				if (saved) {
					reportExportSuccess(
						`Exported ${fileName} (${res.pdfPageCount}P · ${formatByteSize(res.bytes.byteLength)})`
					)
					dialogRef.current?.close()
				}
			} catch (err) {
				reportExportError('Print PDF export failed', err)
			} finally {
				setBusy(false)
			}
			return
		}

		// --- Artboards Screens ZIP ---
		if (target === 'artboards-zip') {
			setBusy(true)
			try {
				const chosen = effectiveArtboards.filter((ab) => selectedArtboardIds.includes(ab.id))
				if (chosen.length === 0) throw new Error('Select at least one artboard to export')
				const comp = getActiveCompositor()
				const entries: Record<string, Uint8Array> = {}
				const scales: Array<1 | 2 | 3> =
					screensFormat === 'svg' ? [1] : screensScales.length > 0 ? screensScales : [1]

				for (let i = 0; i < chosen.length; i++) {
					const ab = chosen[i]!
					const slug = `${String(i + 1).padStart(2, '0')}-${sanitizeArtboardFileSlug(ab.name)}`
					if (screensFormat === 'svg') {
						const svg = buildArtboardSvgMarkup(activeDoc, ab, {
							renderProceduralSvg: renderProc
						})
						entries[`${slug}.svg`] = strToU8(svg)
						continue
					}
					if (!comp) throw new Error('Compositor unavailable for screen export')
					const abIdx = effectiveArtboards.findIndex((a) => a.id === ab.id)
					const abDoc = buildSinglePageExportDocument(activeDoc, Math.max(0, abIdx))
					const baseBlob = await comp.exportCompositedBlob(abDoc, 'image/png', 1, transparentBg)
					const abCanvas = await decodeBlobToCanvas(baseBlob)
					for (const sc of scales) {
						const outW = Math.min(8192, Math.max(1, Math.round(ab.width * sc)))
						const outH = Math.min(8192, Math.max(1, Math.round(ab.height * sc)))
						const processed = await processExportCanvas(abCanvas, {
							format: screensFormat,
							quality,
							targetWidth: outW,
							targetHeight: outH,
							dpi: dpi * sc,
							transparentBg,
							matteColor,
							trimTransparent: false,
							resampleMode
						})
						const ext = formatExtensionForMime(
							(processed.actualMime as ExportImageFormat) || screensFormat
						)
						entries[`${slug}${sc > 1 ? `@${sc}x` : ''}.${ext}`] = processed.bytes
					}
				}

				const zipBytes = zipSync(entries, { level: 6 })
				const fileName = `${buildStem()}-screens.zip`
				const saved = await saveBytesWithPicker(
					fileName,
					zipBytes,
					'Artboards Export for Screens',
					'application/zip',
					['.zip']
				)
				if (saved) {
					reportExportSuccess(
						`Exported ${Object.keys(entries).length} screen asset(s) to ${fileName}`
					)
					dialogRef.current?.close()
				}
			} catch (err) {
				reportExportError('Screens export failed', err)
			} finally {
				setBusy(false)
			}
		}
	}

	// --- Readout, Badge & Primary CTA Labels ---
	const formatBadge = multiOutputEnabled
		? `${outputRows.length}× PACK`
		: isRaster
			? formatExtensionForMime(rasterFormat).toUpperCase()
			: target === 'png-16'
				? 'PNG 16-BIT'
				: target === 'tiff-16'
					? 'TIFF 16-BIT'
					: target === 'print-pdf'
						? 'PDF 1.7'
						: target === 'imagelab'
							? 'IMAGELAB'
							: target === 'psd'
								? 'PSD'
								: target === 'svg'
									? 'SVG'
									: target === 'aov-zip'
										? 'AOV ZIP'
										: target === 'artboards-zip'
											? 'SCREENS ZIP'
											: 'LAYERS ZIP'

	const batchCount = resolvedPages.entries.length
	const batchSuffixLabel = deliveryMode === 'folder' && canSaveToFolder ? 'Folder' : '.zip'
	const multiOutTotalFiles =
		(isMultiPageBatch && effectiveScope === 'document' ? batchCount : 1) * outputRows.length

	const activeFileNamePreview = multiOutputEnabled
		? deliveryMode === 'folder' && canSaveToFolder
			? `${multiOutTotalFiles} files → folder`
			: `${buildStem()}-pack.zip (${multiOutTotalFiles})`
		: isMultiPageBatch
			? deliveryMode === 'folder' && canSaveToFolder
				? `${batchCount} files → folder`
				: `${buildStem()}-pages-${isRaster ? formatExtensionForMime(rasterFormat) : target}.zip`
			: `${buildStem({
					pageNumber:
						isMultiPage && effectiveScope === 'document' ? safePreviewPageIdx + 1 : undefined,
					totalPages: effectiveScope === 'document' ? effectiveArtboards.length : 1,
					pageName: effectiveArtboards[safePreviewPageIdx]?.name,
					scale: isRaster ? scale : 1,
					width: stageImageDims.width,
					height: stageImageDims.height
				})}.${
					isRaster
						? formatExtensionForMime(rasterFormat)
						: target === 'png-16'
							? 'png'
							: target === 'tiff-16'
								? 'tif'
								: target === 'print-pdf'
									? 'pdf'
									: target === 'imagelab'
										? PROJECT_FILE_EXT
										: target === 'psd'
											? 'psd'
											: target === 'svg'
												? 'svg'
												: 'zip'
				}`

	const pdfSelectedPageCount =
		target === 'print-pdf' ? parsePageRange(pdfRange, effectiveArtboards.length).length : 0

	const primaryCtaLabel = busy
		? (batchProgress?.label ?? t('exportExporting'))
		: multiOutputEnabled
			? `Export ${multiOutTotalFiles} Output${multiOutTotalFiles === 1 ? '' : 's'} (${batchSuffixLabel})`
			: isMultiPageBatch
				? `Export ${batchCount} Pages · ${formatBadge} (${batchSuffixLabel})`
				: isRaster
					? `${t('export')} ${formatBadge} (${previewDims.width}×${previewDims.height})`
					: target === 'png-16' || target === 'tiff-16'
						? `${t('export')} ${formatBadge}`
						: target === 'print-pdf'
							? `Export Print PDF (${pdfSelectedPageCount}P · ${pdfColorSpace === 'cmyk' ? 'CMYK' : 'sRGB'})`
							: target === 'imagelab'
								? t('exportCtaSaveImagelab')
								: target === 'psd'
									? `${t('exportCtaPsd')} (${scopedPreview.doc.layers.length}L)`
									: target === 'svg'
										? t('exportCtaSvg')
										: target === 'aov-zip'
											? t('exportCtaAov')
											: target === 'artboards-zip'
												? `Export ${selectedArtboardIds.length} Artboard${selectedArtboardIds.length === 1 ? '' : 's'} (.zip)`
												: t('exportCtaLayersZip')

	const displayPreviewUrl = isRaster ? (previewUrl ?? sourcePreviewUrl) : sourcePreviewUrl
	const compareLeftUrl = sourceCompareUrl ?? sourcePreviewUrl
	const layeredMetaText =
		target === 'psd'
			? `${scopedPreview.doc.layers.length}L · ${docStats.groupCount}G · ${docStats.textCount}T · ${docStats.maskCount}M`
			: target === 'imagelab'
				? `${docStats.total}L · ${docStats.mapCount} maps · ${docStats.historyCount} hist`
				: null

	const primaryDisabled =
		busy ||
		(multiOutputEnabled && outputRows.length === 0) ||
		(supportsPerPageScope &&
			(Boolean(resolvedPages.error) || resolvedPages.entries.length === 0)) ||
		(!multiOutputEnabled &&
			isRaster &&
			((!isMultiPageBatch && !sourceCanvas) ||
				targetWidth * targetHeight > MAX_SAFE_EXPORT_PIXELS)) ||
		(!multiOutputEnabled &&
			(target === 'png-16' || target === 'tiff-16') &&
			!isMultiPageBatch &&
			!sourceCanvas) ||
		(!multiOutputEnabled && target === 'artboards-zip' && selectedArtboardIds.length === 0) ||
		(!multiOutputEnabled && target === 'print-pdf' && pdfSelectedPageCount === 0)

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="export-dialog-title"
			className="ds-dialog-shell w-[min(96vw,1000px)]"
		>
			{/* Header */}
			<div className="border-border-subtle flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2.5">
				<div className="flex min-w-0 items-center gap-2.5">
					<h1
						id="export-dialog-title"
						className="text-[13.5px] font-semibold tracking-tight whitespace-nowrap"
					>
						{t('exportTitle')}
					</h1>
					<span className="text-ink-muted bg-panel border-border-subtle hidden truncate rounded border px-2 py-0.5 text-[11px] sm:inline-block">
						{activeDoc.name} · {refPageW}×{refPageH}
						{effectiveScope === 'selected-layers'
							? ` · ${scopedPreview.layerCount}L`
							: effectiveScope === 'selection'
								? tr(' · Selection')
								: ` · ${docStats.total}L`}
					</span>
				</div>
				<button
					type="button"
					onClick={() => dialogRef.current?.close()}
					aria-label={t('close')}
					className="hover:bg-hover flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
				>
					<X className="h-4 w-4" aria-hidden="true" />
				</button>
			</div>

			{/* Main Two-Column Studio Workspace */}
			<div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-[1fr_360px]">
				{/* Left: Interactive Live Preview Stage */}
				<ExportPreviewStage
					open={open}
					target={target}
					isRaster={isRaster && !multiOutputEnabled}
					rasterFormat={rasterFormat}
					formatBadge={formatBadge}
					quality={quality}
					dpi={dpi}
					resampleMode={resampleMode}
					isMultiPage={isMultiPage && effectiveScope === 'document'}
					pageCount={effectiveArtboards.length}
					previewPageIndex={safePreviewPageIdx}
					onChangePreviewPage={setPreviewPageIndex}
					stageImageDims={stageImageDims}
					displayPreviewUrl={displayPreviewUrl}
					compareLeftUrl={compareLeftUrl}
					compressedPreviewUrl={previewUrl}
					previewBytes={previewBytes}
					baselinePngBytes={baselinePngBytes}
					previewLoading={previewLoading}
					splitCompare={splitCompare}
					onToggleSplitCompare={() => setSplitCompare((v) => !v)}
					canvasBgColor={
						!isRaster &&
						effectiveScope === 'document' &&
						activeDoc.backgroundColor !== 'transparent'
							? activeDoc.backgroundColor
							: undefined
					}
					layeredMetaText={layeredMetaText}
					canCopyClipboard={Boolean(sourceCanvas) && !busy}
					copiedFeedback={copiedFeedback}
					onCopyToClipboard={handleCopyToClipboard}
				/>

				{/* Right: Preset Bar + Format Controls + Multi-Output Queue + Sticky CTA */}
				<div className="bg-surface border-border-subtle flex min-h-0 flex-col border-t md:border-t-0 md:border-l">
					<ExportPresetBar
						target={target}
						multiOutputEnabled={multiOutputEnabled}
						avifSupported={avifSupported}
						webpSupport={webpSupport}
						presets={presets}
						activePresetId={activePresetId}
						hasDocRecipe={hasDocRecipe}
						onSelectTarget={(nextTarget) => {
							setActivePresetId(null)
							setMultiOutputEnabled(false)
							setTarget(nextTarget)
							if (!targetSupportsScope(nextTarget) && effectiveScope !== 'document') {
								setScope('document')
							}
						}}
						onApplyPreset={(preset) => {
							setActivePresetId(preset.id)
							applyPresetConfig(preset.config, refPageW, refPageH)
						}}
						onSaveCustomPreset={(name) => {
							const saved = saveCustomExportPreset(name, collectCurrentConfig())
							setPresets(getAllExportPresets())
							const newest = saved[saved.length - 1]
							if (newest) setActivePresetId(newest.id)
							setStatusMessage(`Saved export preset "${name}"`)
						}}
						onDeleteCustomPreset={(presetId) => {
							deleteCustomExportPreset(presetId)
							setPresets(getAllExportPresets())
							setActivePresetId(null)
							setStatusMessage('Deleted custom export preset')
						}}
						onToggleDocRecipe={() => {
							if (hasDocRecipe) {
								setActiveDocExportRecipe(null)
								setStatusMessage('Cleared pinned .ilb export recipe')
							} else {
								setActiveDocExportRecipe(collectCurrentConfig())
								setStatusMessage('Pinned export recipe into this .ilb document')
							}
						}}
					/>

					<div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3.5 py-2.5">
						<ExportFormatPanels
							activeDoc={activeDoc}
							docStats={docStats}
							target={target}
							isRaster={isRaster}
							rasterFormat={rasterFormat}
							webpSupport={webpSupport}
							multiOutputEnabled={multiOutputEnabled}
							scope={effectiveScope}
							selectedLayerCount={selectedLayerIds.length}
							hasSelection={hasSelection}
							onChangeScope={handleChangeScope}
							supportsPerPageScope={supportsPerPageScope}
							effectiveArtboards={effectiveArtboards}
							safePreviewPageIdx={safePreviewPageIdx}
							pageScope={pageScope}
							pageRangeInput={pageRangeInput}
							resolvedPagesCount={resolvedPages.entries.length}
							resolvedPagesError={resolvedPages.error}
							isMultiPageBatch={isMultiPageBatch}
							deliveryMode={deliveryMode}
							canSaveToFolder={canSaveToFolder}
							onChangePageScope={(v) => {
								setActivePresetId(null)
								setPageScope(v)
							}}
							onChangePageRangeInput={(v) => {
								setActivePresetId(null)
								setPageRangeInput(v)
							}}
							onChangeDeliveryMode={(v) => {
								setActivePresetId(null)
								setDeliveryMode(v)
							}}
							quality={quality}
							scale={scale}
							refPageW={refPageW}
							refPageH={refPageH}
							targetWidth={targetWidth}
							targetHeight={targetHeight}
							aspectLocked={aspectLocked}
							dpi={dpi}
							transparentBg={transparentBg}
							matteColor={matteColor}
							trimTransparent={trimTransparent}
							trimNotice={trimNotice}
							resampleMode={resampleMode}
							hasKey={hasKey}
							busy={busy}
							onChangeQuality={(v) => {
								setActivePresetId(null)
								setQuality(v)
							}}
							onSelectScale={handleSelectScale}
							onChangeCustomWidth={handleCustomWidth}
							onChangeCustomHeight={handleCustomHeight}
							onToggleAspectLocked={() => setAspectLocked((v) => !v)}
							onChangeDpi={(v) => {
								setActivePresetId(null)
								setDpi(v)
							}}
							onChangeTransparentBg={(v) => {
								setActivePresetId(null)
								setTransparentBg(v)
							}}
							onChangeMatteColor={(v) => {
								setActivePresetId(null)
								setMatteColor(v)
							}}
							onChangeTrimTransparent={(v) => {
								setActivePresetId(null)
								setTrimTransparent(v)
							}}
							onChangeResampleMode={(v) => {
								setActivePresetId(null)
								setResampleMode(v)
							}}
							onAiUpscale={(tier) => {
								dialogRef.current?.close()
								void executeAiAction({
									action: 'upscale',
									prompt:
										'Upscale and enhance crisp high-frequency textures while preserving exact composition and colors.',
									resolution: tier,
									aspectRatio: activeDoc.aspectRatio,
									transparent: transparentBg,
									effort: 'minimal',
									webSearch: false,
									continueConversation: false,
									bytePreserveMask: false
								})
							}}
							onOpenSettings={() => {
								dialogRef.current?.close()
								setSettingsOpen(true)
							}}
							filenameTemplate={filenameTemplate}
							activeFileNamePreview={activeFileNamePreview}
							onChangeFilenameTemplate={(v) => {
								setActivePresetId(null)
								setFilenameTemplate(v)
							}}
							pdfPreflight={pdfPreflight}
							pdfMode={pdfMode}
							pdfRange={pdfRange}
							pdfColorSpace={pdfColorSpace}
							pdfCmykProfile={pdfCmykProfile}
							pdfTextMode={pdfTextMode}
							pdfRasterDpi={pdfRasterDpi}
							pdfImageCompression={pdfImageCompression}
							pdfImageQuality={pdfImageQuality}
							pdfIncludeBleed={pdfIncludeBleed}
							pdfCropMarks={pdfCropMarks}
							pdfBleedMarks={pdfBleedMarks}
							pdfRegMarks={pdfRegMarks}
							pdfColorBars={pdfColorBars}
							pdfPageInfo={pdfPageInfo}
							onChangePdfMode={(v) => {
								setActivePresetId(null)
								setPdfMode(v)
							}}
							onChangePdfRange={(v) => {
								setActivePresetId(null)
								setPdfRange(v)
							}}
							onChangePdfColorSpace={(v) => {
								setActivePresetId(null)
								setPdfColorSpace(v)
							}}
							onChangePdfCmykProfile={(v) => {
								setActivePresetId(null)
								setPdfCmykProfile(v)
							}}
							onChangePdfTextMode={(v) => {
								setActivePresetId(null)
								setPdfTextMode(v)
							}}
							onChangePdfRasterDpi={(v) => {
								setActivePresetId(null)
								setPdfRasterDpi(v)
							}}
							onChangePdfImageCompression={(v) => {
								setActivePresetId(null)
								setPdfImageCompression(v)
							}}
							onChangePdfImageQuality={(v) => {
								setActivePresetId(null)
								setPdfImageQuality(v)
							}}
							onChangePdfFlag={(flag, v) => {
								setActivePresetId(null)
								if (flag === 'bleed') setPdfIncludeBleed(v)
								else if (flag === 'crop') setPdfCropMarks(v)
								else if (flag === 'bleedMarks') setPdfBleedMarks(v)
								else if (flag === 'reg') setPdfRegMarks(v)
								else if (flag === 'bars') setPdfColorBars(v)
								else if (flag === 'info') setPdfPageInfo(v)
							}}
							psdComposite={psdComposite}
							psdIncludeBackground={psdIncludeBackground}
							psdPreserveText={psdPreserveText}
							psdIncludeMasks={psdIncludeMasks}
							psdIncludeGroups={psdIncludeGroups}
							onChangePsdFlag={(flag, v) => {
								setActivePresetId(null)
								if (flag === 'composite') setPsdComposite(v)
								else if (flag === 'bg') setPsdIncludeBackground(v)
								else if (flag === 'text') setPsdPreserveText(v)
								else if (flag === 'masks') setPsdIncludeMasks(v)
								else if (flag === 'groups') setPsdIncludeGroups(v)
							}}
							selectedArtboardIds={selectedArtboardIds}
							screensFormat={screensFormat}
							screensScales={screensScales}
							onChangeSelectedArtboardIds={setSelectedArtboardIds}
							onChangeScreensFormat={setScreensFormat}
							onChangeScreensScales={setScreensScales}
						/>

						{/* Optional Multi-Output Queue (`+ Add Output`) */}
						{(isRaster || target === 'svg' || multiOutputEnabled) && (
							<ExportMultiOutputQueue
								enabled={multiOutputEnabled}
								rows={outputRows}
								avifSupported={avifSupported}
								webpSupport={webpSupport}
								deliveryMode={deliveryMode}
								canSaveToFolder={canSaveToFolder}
								onToggleEnabled={(next) => {
									setActivePresetId(null)
									setMultiOutputEnabled(next)
									if (next && outputRows.length === 0) {
										setOutputRows(DEFAULT_OUTPUT_ROWS)
									}
								}}
								onAddRow={() => {
									setActivePresetId(null)
									setOutputRows((prev) => [
										...prev,
										{
											id: `row-${Date.now().toString(36)}-${prev.length}`,
											format: 'image/png',
											scale: 2,
											quality: 0.9,
											suffix: '@2x'
										}
									])
								}}
								onUpdateRow={(id, patch) => {
									setActivePresetId(null)
									setOutputRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)))
								}}
								onRemoveRow={(id) => {
									setActivePresetId(null)
									setOutputRows((prev) => prev.filter((r) => r.id !== id))
								}}
								onChangeDeliveryMode={(mode) => {
									setActivePresetId(null)
									setDeliveryMode(mode)
								}}
							/>
						)}
					</div>

					{/* Sticky Primary Export Footer */}
					<div className="border-border-subtle bg-panel/60 shrink-0 space-y-1.5 border-t px-3.5 py-2.5">
						{exportError && (
							<div
								role="alert"
								className="border-danger/35 bg-danger/10 text-danger rounded border px-2 py-1 text-[10.5px] leading-snug break-words"
							>
								{exportError}
							</div>
						)}
						<div className="flex items-center justify-between gap-2 text-[10.5px]">
							<span className="text-ink-muted truncate font-mono" title={activeFileNamePreview}>
								{activeFileNamePreview}
							</span>
							{!multiOutputEnabled && isRaster && previewBytes !== null && !previewLoading && (
								<span className="font-mono-num text-ink-muted shrink-0">
									{formatByteSize(previewBytes)}
								</span>
							)}
						</div>
						<button
							type="button"
							disabled={primaryDisabled}
							onClick={() => void handlePrimaryExport()}
							data-export-primary-cta
							className="ds-btn ds-btn-primary flex h-8.5 w-full items-center justify-center gap-1.5 text-xs font-semibold disabled:opacity-45"
						>
							<Download className="h-3.5 w-3.5" aria-hidden="true" />
							<span className="truncate">{primaryCtaLabel}</span>
						</button>
					</div>
				</div>
			</div>
		</dialog>
	)
}
