// Live Export Studio <dialog>
// ---------------------------
// Description: Unified single-format Export Studio with zoomable/pannable live preview,
// draggable Original vs Compressed split comparator, progressive format controls
// (PNG/WebP/JPEG/AVIF, .ilb, Layered .psd, .svg, Layers ZIP, 3D AOV Pack),
// binary DPI metadata injection, transparent-bounds trim, and inline AI Upscale.

import { strToU8, zipSync } from 'fflate'
import { Columns2, Download, Link2, Link2Off, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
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
	computeCustomAspectDim,
	computeOpaqueAlphaBounds,
	computeScaledExportDims,
	detectAvifEncodeSupport,
	formatByteSize,
	formatExtensionForMime,
	formatSavingsDelta,
	processExportCanvas,
	type ExportImageFormat,
	type ExportResampleMode,
	type ExportScale
} from '../../lib/exportUtils'
import { useT } from '../../lib/i18n'
import { saveBytesWithPicker } from '../../lib/localFiles'
import { estimateRequestCost, formatUsd } from '../../lib/pricing'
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
import { StudioSlider } from './StudioSlider'
import { useNativeDialog } from './useNativeDialog'
import { getActiveCompositor } from './Viewport'

type ExportTarget =
	| ExportImageFormat
	| 'png-16'
	| 'tiff-16'
	| 'imagelab'
	| 'psd'
	| 'svg'
	| 'layers-zip'
	| 'aov-zip'
	| 'artboards-zip'

type PreviewBackdrop = 'checker' | 'light' | 'dark'
type ZoomPreset = 'fit' | 0.5 | 1 | 2 | 4

const SCALE_PRESETS: readonly ExportScale[] = [0.25, 0.5, 1, 2, 3]
const DPI_PRESETS = [72, 150, 300] as const
const MAX_SAFE_EXPORT_PIXELS = 67_108_864 // 8192 × 8192 safety ceiling

function isRasterTarget(target: ExportTarget): target is ExportImageFormat {
	return (
		target === 'image/png' ||
		target === 'image/webp' ||
		target === 'image/jpeg' ||
		target === 'image/avif'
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
	const t = useT()
	const open = useStudioStore((s) => s.exportOpen)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const settings = useStudioStore((s) => s.settings)
	const setExportOpen = useStudioStore((s) => s.setExportOpen)
	const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const setStatusMessage = useStudioStore((s) => s.setStatusMessage)
	const hasKey = Boolean(getEffectiveKey(settings.provider, settings))

	const dialogRef = useRef<HTMLDialogElement>(null)
	useNativeDialog(dialogRef, open, () => setExportOpen(false))

	// --- Unified export target & format options ---
	const [target, setTarget] = useState<ExportTarget>('image/png')
	const [avifSupported, setAvifSupported] = useState(false)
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

	// --- Layered PSD options ---
	const [psdComposite, setPsdComposite] = useState(true)
	const [psdIncludeBackground, setPsdIncludeBackground] = useState(
		activeDoc.backgroundColor !== 'transparent'
	)
	const [psdPreserveText, setPsdPreserveText] = useState(true)
	const [psdIncludeMasks, setPsdIncludeMasks] = useState(true)
	const [psdIncludeGroups, setPsdIncludeGroups] = useState(true)

	// --- Export for Screens (Multi-Artboards) options ---
	const effectiveArtboards = useMemo(() => getEffectiveArtboards(activeDoc), [activeDoc])
	const [selectedArtboardIds, setSelectedArtboardIds] = useState<string[]>([])
	const [screensFormat, setScreensFormat] = useState<'image/png' | 'image/webp' | 'svg'>(
		'image/png'
	)
	const [screensScales, setScreensScales] = useState<Array<1 | 2 | 3>>([1, 2])

	// --- Preview & split comparator state ---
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
	const [busy, setBusy] = useState(false)

	const [backdrop, setBackdrop] = useState<PreviewBackdrop>('checker')
	const [splitCompare, setSplitCompare] = useState(false)
	const [splitRatio, setSplitRatio] = useState(0.5)
	const [zoomMode, setZoomMode] = useState<ZoomPreset>('fit')
	const [customZoom, setCustomZoom] = useState<number | null>(null)
	const [pan, setPan] = useState({ x: 0, y: 0 })
	const [stageSize, setStageSize] = useState({ width: 520, height: 420 })

	const stageRef = useRef<HTMLDivElement>(null)
	const panDragRef = useRef<{
		pointerId: number
		startX: number
		startY: number
		origX: number
		origY: number
	} | null>(null)
	const splitDragRef = useRef<number | null>(null)

	const isRaster = isRasterTarget(target)
	const rasterFormat: ExportImageFormat = isRaster ? target : 'image/png'

	// Probe browser AVIF encoding capability once
	useEffect(() => {
		let active = true
		void detectAvifEncodeSupport().then((ok) => {
			if (active) setAvifSupported(ok)
		})
		return () => {
			active = false
		}
	}, [])

	// Sync document defaults when dialog opens or active document changes
	useEffect(() => {
		if (!open) return
		setScale(1)
		setTargetWidth(activeDoc.width)
		setTargetHeight(activeDoc.height)
		setDpi(activeDoc.dpi ?? 72)
		setTransparentBg(activeDoc.backgroundColor === 'transparent')
		setPsdIncludeBackground(activeDoc.backgroundColor !== 'transparent')
		if (activeDoc.backgroundColor !== 'transparent') {
			setMatteColor(activeDoc.backgroundColor)
		}
		setZoomMode('fit')
		setCustomZoom(null)
		setPan({ x: 0, y: 0 })
		setSelectedArtboardIds(getEffectiveArtboards(activeDoc).map((a) => a.id))
		if (
			useStudioStore.getState().activeTool === 'artboard' &&
			activeDoc.artboards &&
			activeDoc.artboards.length > 1
		) {
			setTarget('artboards-zip')
		}
	}, [
		open,
		activeDoc.id,
		activeDoc.width,
		activeDoc.height,
		activeDoc.dpi,
		activeDoc.backgroundColor
	])

	// Observe preview stage size for exact Fit zoom math
	useEffect(() => {
		const el = stageRef.current
		if (!el || !open) return
		const update = () => {
			const rect = el.getBoundingClientRect()
			if (rect.width > 10 && rect.height > 10) {
				setStageSize({ width: rect.width, height: rect.height })
			}
		}
		update()
		const ro = new ResizeObserver(update)
		ro.observe(el)
		return () => ro.disconnect()
	}, [open])

	// Capture lossless full-resolution WebGL2 composite ONCE per dialog open / doc edit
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
				const losslessBlob = await comp.exportCompositedBlob(activeDoc, 'image/png', 1, true)
				if (cancelled) return
				const canvas = await decodeBlobToCanvas(losslessBlob)
				if (cancelled) return
				const srcUrl = URL.createObjectURL(losslessBlob)
				setSourceCanvas(canvas)
				setBaselinePngBytes(losslessBlob.size)
				setSourcePreviewUrl((prev) => {
					if (prev) URL.revokeObjectURL(prev)
					return srcUrl
				})
			} catch (err) {
				console.warn('[ExportDialog] Failed to capture master composite:', err)
			}
		})()
		return () => {
			cancelled = true
		}
	}, [open, activeDoc.id, activeDoc.modifiedAt])

	// Re-encode live preview whenever raster parameters change (debounced)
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

	const baseName =
		activeDoc.name
			.replace(/[^a-zA-Z0-9_-]+/g, '_')
			.replace(/^_+|_+$/g, '')
			.toLowerCase() || 'imagelab_export'

	const docStats = useMemo(() => {
		let rasterCount = 0
		let textCount = 0
		let maskCount = 0
		let mapCount = 0
		for (const layer of activeDoc.layers) {
			if (layer.kind === 'text') textCount++
			else rasterCount++
			if (layer.maskDataUrl) maskCount++
			if (layer.perception.normalDataUrl) mapCount++
			if (layer.perception.depthDataUrl) mapCount++
			if (layer.perception.albedoDataUrl) mapCount++
		}
		return {
			total: activeDoc.layers.length,
			rasterCount,
			textCount,
			maskCount,
			mapCount,
			groupCount: activeDoc.groups?.length ?? 0,
			guideCount: activeDoc.guides?.length ?? 0,
			historyCount: activeDoc.history.length
		}
	}, [activeDoc.layers, activeDoc.groups, activeDoc.guides, activeDoc.history.length])

	const stageImageDims = isRaster
		? previewDims
		: { width: activeDoc.width, height: activeDoc.height }

	const fitScale = useMemo(() => {
		const pad = 32
		const availW = Math.max(80, stageSize.width - pad)
		const availH = Math.max(80, stageSize.height - pad)
		const imgW = Math.max(1, stageImageDims.width)
		const imgH = Math.max(1, stageImageDims.height)
		return Math.min(availW / imgW, availH / imgH, 1)
	}, [stageSize.width, stageSize.height, stageImageDims.width, stageImageDims.height])

	const effectiveScale = customZoom ?? (zoomMode === 'fit' ? fitScale : zoomMode)
	const effectiveScaleRef = useRef(effectiveScale)
	effectiveScaleRef.current = effectiveScale

	// Non-passive native wheel listener for smooth zoom without browser warnings
	useEffect(() => {
		const el = stageRef.current
		if (!el || !open) return
		const onWheel = (e: WheelEvent) => {
			e.preventDefault()
			const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15
			const next = Math.max(0.1, Math.min(8, effectiveScaleRef.current * factor))
			setCustomZoom(next)
		}
		el.addEventListener('wheel', onWheel, { passive: false })
		return () => el.removeEventListener('wheel', onWheel)
	}, [open])

	// Map stage-space split divider X onto exact image-space clip percentage
	const imgDispW = Math.max(1, stageImageDims.width * effectiveScale)
	const imgLeftInStage = stageSize.width * 0.5 + pan.x - imgDispW * 0.5
	const splitXInStage = splitRatio * stageSize.width
	const imgSplitPct = Math.max(
		0,
		Math.min(100, ((splitXInStage - imgLeftInStage) / imgDispW) * 100)
	)

	const handleSelectScale = (sc: ExportScale) => {
		setScale(sc)
		const dims = computeScaledExportDims(activeDoc.width, activeDoc.height, sc)
		setTargetWidth(dims.width)
		setTargetHeight(dims.height)
	}

	const handleCustomWidth = (raw: number) => {
		if (!Number.isFinite(raw) || raw < 1) return
		setScale(null)
		if (aspectLocked) {
			const next = computeCustomAspectDim('width', raw, activeDoc.width, activeDoc.height)
			setTargetWidth(next.width)
			setTargetHeight(next.height)
		} else {
			setTargetWidth(Math.max(1, Math.min(16384, Math.round(raw))))
		}
	}

	const handleCustomHeight = (raw: number) => {
		if (!Number.isFinite(raw) || raw < 1) return
		setScale(null)
		if (aspectLocked) {
			const next = computeCustomAspectDim('height', raw, activeDoc.width, activeDoc.height)
			setTargetWidth(next.width)
			setTargetHeight(next.height)
		} else {
			setTargetHeight(Math.max(1, Math.min(16384, Math.round(raw))))
		}
	}

	const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (e.button !== 0) return
		e.currentTarget.setPointerCapture(e.pointerId)
		panDragRef.current = {
			pointerId: e.pointerId,
			startX: e.clientX,
			startY: e.clientY,
			origX: pan.x,
			origY: pan.y
		}
	}

	const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (splitDragRef.current === e.pointerId && stageRef.current) {
			const rect = stageRef.current.getBoundingClientRect()
			const ratio = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width))
			setSplitRatio(ratio)
			return
		}
		const drag = panDragRef.current
		if (!drag || drag.pointerId !== e.pointerId) return
		setPan({
			x: drag.origX + (e.clientX - drag.startX),
			y: drag.origY + (e.clientY - drag.startY)
		})
	}

	const handleStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (splitDragRef.current === e.pointerId) splitDragRef.current = null
		if (panDragRef.current?.pointerId === e.pointerId) panDragRef.current = null
	}

	// --- Unified Export Action ---

	const handlePrimaryExport = async () => {
		if (isRaster) {
			if (!sourceCanvas) return
			if (targetWidth * targetHeight > MAX_SAFE_EXPORT_PIXELS) {
				setStatusMessage(
					`Export size ${targetWidth}×${targetHeight} exceeds the 67 MP (8192×8192) browser memory limit.`
				)
				return
			}
			setBusy(true)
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
				const ext = formatExtensionForMime(rasterFormat)
				const scaleSuffix = scale && scale !== 1 ? `@${scale}x` : ''
				const fileName = `${baseName}${scaleSuffix}.${ext}`
				await saveBytesWithPicker(fileName, res.bytes, 'Image Export', res.actualMime, [`.${ext}`])
				setStatusMessage(
					`Exported ${fileName} (${res.width}×${res.height} · ${formatByteSize(res.bytes.byteLength)})`
				)
				dialogRef.current?.close()
			} catch (err) {
				setStatusMessage(`Export failed: ${err instanceof Error ? err.message : 'Unknown error'}`)
			} finally {
				setBusy(false)
			}
			return
		}

		if (target === 'psd') {
			setBusy(true)
			try {
				let compositeImageData:
					{ width: number; height: number; data: Uint8ClampedArray } | undefined
				if (psdComposite && sourceCanvas) {
					const flatCanvas = document.createElement('canvas')
					flatCanvas.width = activeDoc.width
					flatCanvas.height = activeDoc.height
					const fctx = flatCanvas.getContext('2d')!
					if (activeDoc.backgroundColor && activeDoc.backgroundColor !== 'transparent') {
						fctx.fillStyle = activeDoc.backgroundColor
						fctx.fillRect(0, 0, flatCanvas.width, flatCanvas.height)
					}
					fctx.drawImage(sourceCanvas, 0, 0, flatCanvas.width, flatCanvas.height)
					const img = fctx.getImageData(0, 0, flatCanvas.width, flatCanvas.height)
					compositeImageData = { width: img.width, height: img.height, data: img.data }
				}
				const psdBytes = await exportDocumentToPsd(activeDoc, {
					includeComposite: psdComposite,
					includeBackground: psdIncludeBackground,
					preserveText: psdPreserveText,
					includeMasks: psdIncludeMasks,
					includeGroups: psdIncludeGroups,
					dpi,
					compositeImageData
				})
				await saveBytesWithPicker(
					`${baseName}.psd`,
					psdBytes,
					'Adobe Photoshop Document',
					'image/vnd.adobe.photoshop',
					['.psd']
				)
				setStatusMessage(
					`Exported ${baseName}.psd (${activeDoc.layers.length} layers · ${formatByteSize(psdBytes.byteLength)})`
				)
				dialogRef.current?.close()
			} catch (err) {
				setStatusMessage(
					`PSD export failed: ${err instanceof Error ? err.message : 'Unknown error'}`
				)
			} finally {
				setBusy(false)
			}
			return
		}

		if (target === 'png-16' || target === 'tiff-16') {
			setBusy(true)
			try {
				const visibleLayers = activeDoc.layers.filter((l) => l.visible && !l.isAiGuide)
				const singleRawLayer =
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

					// Re-develop full sensor resolution from original RAW source when available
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

				const isTiff = target === 'tiff-16'
				const bytes = isTiff
					? encodeTiff16Rgb(outW, outH, rgb16, dpi)
					: encodePng16(outW, outH, rgb16, 3, dpi)
				const ext = isTiff ? 'tif' : 'png'
				await saveBytesWithPicker(
					`${baseName}.${ext}`,
					bytes,
					isTiff ? '16-bit TIFF Image' : '16-bit PNG Image',
					isTiff ? 'image/tiff' : 'image/png',
					[`.${ext}`]
				)
				setStatusMessage(
					`Exported ${baseName}.${ext} (16-bit · ${outW}×${outH} · ${formatByteSize(bytes.byteLength)})`
				)
				dialogRef.current?.close()
			} catch (err) {
				setStatusMessage(
					`16-bit export failed: ${err instanceof Error ? err.message : 'Unknown error'}`
				)
			} finally {
				setBusy(false)
			}
			return
		}

		if (target === 'imagelab') {
			setBusy(true)
			try {
				const bytes = await saveProjectContainerAsync(activeDoc)
				await saveBytesWithPicker(
					`${baseName}.${PROJECT_FILE_EXT}`,
					bytes,
					'ImageLab Project',
					IMAGELAB_MIMETYPE,
					[`.${PROJECT_FILE_EXT}`]
				)
				setStatusMessage(`Saved ${baseName}.${PROJECT_FILE_EXT}`)
				dialogRef.current?.close()
			} finally {
				setBusy(false)
			}
			return
		}

		if (target === 'svg') {
			const svgDoc = buildDocumentSvgMarkup(activeDoc, {
				renderProceduralSvg: (layer) =>
					layer.proceduralSpec
						? renderProceduralSvgMarkup(
								layer.proceduralSpec,
								layer.width,
								layer.height,
								activeDoc.brandKit
							)
						: null
			})
			const bytes = strToU8(svgDoc)
			await saveBytesWithPicker(`${baseName}.svg`, bytes, 'Layered SVG', 'image/svg+xml', ['.svg'])
			setStatusMessage(`Exported ${baseName}.svg`)
			dialogRef.current?.close()
			return
		}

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
				await saveBytesWithPicker(
					`${baseName}_layers.zip`,
					zipBytes,
					'ZIP Archive',
					'application/zip',
					['.zip']
				)
				setStatusMessage(`Exported ${baseName}_layers.zip`)
				dialogRef.current?.close()
			} catch (err) {
				setStatusMessage(
					`Layers ZIP export failed: ${err instanceof Error ? err.message : 'Unknown error'}`
				)
			} finally {
				setBusy(false)
			}
			return
		}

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
				await saveBytesWithPicker(
					`${baseName}-aov-pack.zip`,
					zipBytes,
					'AOV Render-Pass Pack',
					'application/zip',
					['.zip']
				)
				setStatusMessage(`Exported ${baseName}-aov-pack.zip`)
				dialogRef.current?.close()
			} catch (err) {
				setStatusMessage(
					`AOV export failed: ${err instanceof Error ? err.message : 'Unknown error'}`
				)
			} finally {
				setBusy(false)
			}
			return
		}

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
							renderProceduralSvg: (layer) =>
								layer.proceduralSpec
									? renderProceduralSvgMarkup(layer.proceduralSpec, layer.width, layer.height)
									: null
						})
						entries[`${slug}.svg`] = strToU8(svg)
						continue
					}
					if (!comp) throw new Error('Compositor unavailable for screen export')
					const abDoc = {
						...activeDoc,
						width: Math.max(1, Math.round(ab.width)),
						height: Math.max(1, Math.round(ab.height)),
						backgroundColor: ab.backgroundColor ?? activeDoc.backgroundColor,
						artboards: undefined,
						layers: activeDoc.layers.map((l) => ({
							...l,
							x: l.x - ab.x,
							y: l.y - ab.y
						}))
					}
					const baseBlob = await comp.exportCompositedBlob(
						abDoc,
						'image/png',
						1,
						transparentBg
					)
					const abCanvas = await decodeBlobToCanvas(baseBlob)
					const ext = formatExtensionForMime(screensFormat)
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
						const bytes = new Uint8Array(await processed.blob.arrayBuffer())
						entries[`${slug}${sc > 1 ? `@${sc}x` : ''}.${ext}`] = bytes
					}
				}

				const zipBytes = zipSync(entries, { level: 6 })
				await saveBytesWithPicker(
					`${baseName}-screens.zip`,
					zipBytes,
					'Artboards Export for Screens',
					'application/zip',
					['.zip']
				)
				setStatusMessage(
					`Exported ${Object.keys(entries).length} screen asset(s) to ${baseName}-screens.zip`
				)
				dialogRef.current?.close()
			} catch (err) {
				setStatusMessage(
					`Screens export failed: ${err instanceof Error ? err.message : 'Unknown error'}`
				)
			} finally {
				setBusy(false)
			}
		}
	}

	// Readout & naming helpers
	const formatBadge = isRaster
		? formatExtensionForMime(rasterFormat).toUpperCase()
		: target === 'png-16'
			? 'PNG 16-BIT'
			: target === 'tiff-16'
				? 'TIFF 16-BIT'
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

	const activeFileName = isRaster
		? `${baseName}${scale && scale !== 1 ? `@${scale}x` : ''}.${formatExtensionForMime(rasterFormat)}`
		: target === 'png-16'
			? `${baseName}.png`
			: target === 'tiff-16'
				? `${baseName}.tif`
				: target === 'imagelab'
					? `${baseName}.${PROJECT_FILE_EXT}`
					: target === 'psd'
						? `${baseName}.psd`
						: target === 'svg'
							? `${baseName}.svg`
							: target === 'aov-zip'
								? `${baseName}-aov-pack.zip`
								: target === 'artboards-zip'
									? `${baseName}-screens.zip`
									: `${baseName}_layers.zip`

	const primaryCtaLabel = busy
		? t('exportExporting')
		: isRaster
			? `${t('export')} ${formatBadge} (${previewDims.width}×${previewDims.height})`
			: target === 'png-16' || target === 'tiff-16'
				? `${t('export')} ${formatBadge}`
				: target === 'imagelab'
					? t('exportCtaSaveImagelab')
					: target === 'psd'
						? `${t('exportCtaPsd')} (${docStats.total}L)`
						: target === 'svg'
							? t('exportCtaSvg')
							: target === 'aov-zip'
								? t('exportCtaAov')
								: target === 'artboards-zip'
									? `Export ${selectedArtboardIds.length} Artboard${selectedArtboardIds.length === 1 ? '' : 's'} (.zip)`
									: t('exportCtaLayersZip')

	const savingsLabel =
		isRaster && previewBytes !== null && rasterFormat !== 'image/png'
			? formatSavingsDelta(previewBytes, baselinePngBytes)
			: null
	const physicalWIn = dpi > 0 ? (stageImageDims.width / dpi).toFixed(2) : null
	const physicalHIn = dpi > 0 ? (stageImageDims.height / dpi).toFixed(2) : null

	const stageBackdropClass =
		backdrop === 'checker' ? 'checker-bg' : backdrop === 'light' ? 'bg-[#f4efe8]' : 'bg-[#17120e]'

	const displayPreviewUrl = isRaster ? (previewUrl ?? sourcePreviewUrl) : sourcePreviewUrl
	const compareLeftUrl = sourceCompareUrl ?? sourcePreviewUrl
	const showSplit = isRaster && splitCompare && Boolean(compareLeftUrl && previewUrl)
	const showMatteControl = rasterFormat === 'image/jpeg' || !transparentBg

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

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="export-dialog-title"
			className="ds-dialog-shell w-[min(96vw,960px)]"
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
						{activeDoc.name} · {activeDoc.width}×{activeDoc.height} · {docStats.total}L
					</span>
				</div>

				<button
					type="button"
					aria-label={t('close')}
					onClick={() => dialogRef.current?.close()}
					className="hover:bg-hover rounded p-1"
				>
					<X className="h-4 w-4" aria-hidden="true" />
				</button>
			</div>

			{/* Two-Column Body */}
			<div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-[minmax(0,1fr)_348px]">
				{/* Left Column — Interactive Live Preview Stage */}
				<div className="bg-well flex min-h-0 flex-col overflow-hidden">
					{/* Preview Controls Toolbar */}
					<div className="bg-surface border-border-subtle flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px]">
						<div className="flex items-center gap-1.5">
							<div role="group" aria-label="Preview Zoom" className="ds-segmented">
								{(['fit', 0.5, 1, 2, 4] as const).map((z) => {
									const isActive = customZoom === null && zoomMode === z
									return (
										<button
											key={String(z)}
											type="button"
											aria-pressed={isActive}
											onClick={() => {
												setZoomMode(z)
												setCustomZoom(null)
												if (z === 'fit') setPan({ x: 0, y: 0 })
											}}
											className="ds-segmented-btn px-2 text-[10.5px]"
										>
											{z === 'fit' ? t('fitView') : `${Math.round(z * 100)}%`}
										</button>
									)
								})}
							</div>
							{customZoom !== null && (
								<span className="font-mono-num text-ink-muted text-[10.5px]">
									{Math.round(effectiveScale * 100)}%
								</span>
							)}
						</div>

						<div className="flex items-center gap-2">
							{isRaster && (
								<button
									type="button"
									aria-pressed={splitCompare}
									onClick={() => setSplitCompare((v) => !v)}
									title="Compare lossless original vs compressed output"
									className={`flex h-6 items-center gap-1.5 rounded border px-2 text-[10.5px] font-medium transition-colors ${
										splitCompare
											? 'border-transparent bg-accent-soft text-accent'
											: 'border-border-subtle bg-panel text-ink-muted hover:bg-hover'
									}`}
								>
									<Columns2 className="h-3 w-3" aria-hidden="true" />
									<span>{t('exportCompare')}</span>
								</button>
							)}

							<div role="group" aria-label="Preview Backdrop" className="ds-segmented">
								{(
									[
										['checker', t('exportBackdropGrid')],
										['light', t('exportBackdropLight')],
										['dark', t('exportBackdropDark')]
									] as const
								).map(([id, label]) => (
									<button
										key={id}
										type="button"
										aria-pressed={backdrop === id}
										onClick={() => setBackdrop(id)}
										className="ds-segmented-btn px-2 text-[10.5px]"
									>
										{label}
									</button>
								))}
							</div>
						</div>
					</div>

					{/* Zoomable & Pannable Preview Canvas */}
					<div
						ref={stageRef}
						onPointerDown={handleStagePointerDown}
						onPointerMove={handleStagePointerMove}
						onPointerUp={handleStagePointerUp}
						onPointerCancel={handleStagePointerUp}
						onDoubleClick={() => {
							setZoomMode('fit')
							setCustomZoom(null)
							setPan({ x: 0, y: 0 })
						}}
						className={`relative min-h-0 flex-1 cursor-grab overflow-hidden select-none active:cursor-grabbing ${stageBackdropClass}`}
						style={{ touchAction: 'none' }}
					>
						{displayPreviewUrl ? (
							<div
								className="pointer-events-none absolute top-1/2 left-1/2 shadow-lg"
								style={{
									width: `${Math.max(1, stageImageDims.width)}px`,
									height: `${Math.max(1, stageImageDims.height)}px`,
									transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) scale(${effectiveScale})`,
									transformOrigin: 'center center',
									backgroundColor:
										target === 'psd' &&
										psdIncludeBackground &&
										activeDoc.backgroundColor !== 'transparent'
											? activeDoc.backgroundColor
											: undefined
								}}
							>
								<img
									src={showSplit ? compareLeftUrl! : displayPreviewUrl}
									alt={t('exportPreview')}
									draggable={false}
									className="block h-full w-full"
									style={{
										imageRendering:
											resampleMode === 'pixelated' || effectiveScale >= 2 ? 'pixelated' : 'auto'
									}}
								/>

								{showSplit && (
									<img
										src={previewUrl!}
										alt="Compressed Export Preview"
										draggable={false}
										className="absolute inset-0 block h-full w-full"
										style={{
											imageRendering:
												resampleMode === 'pixelated' || effectiveScale >= 2 ? 'pixelated' : 'auto',
											clipPath: `inset(0 0 0 ${imgSplitPct.toFixed(2)}%)`
										}}
									/>
								)}
							</div>
						) : (
							<div className="text-ink-muted bg-surface/90 border-border-subtle absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded border px-3 py-1.5 text-xs">
								{previewLoading ? t('exportRendering') : t('exportPreview')}
							</div>
						)}

						{/* Draggable Split Comparator Handle */}
						{showSplit && (
							<>
								<div
									className="pointer-events-none absolute inset-y-0 z-10 w-[2px]"
									style={{
										left: `${splitRatio * 100}%`,
										backgroundColor: 'var(--ds-accent)'
									}}
								/>
								<button
									type="button"
									aria-label="Drag to compare Original vs Export"
									onPointerDown={(e) => {
										e.stopPropagation()
										stageRef.current?.setPointerCapture(e.pointerId)
										splitDragRef.current = e.pointerId
									}}
									className="ds-btn-primary absolute top-1/2 z-20 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-full shadow-md"
									style={{ left: `${splitRatio * 100}%` }}
								>
									<Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
								</button>
								<div className="bg-surface/90 border-border-subtle text-ink pointer-events-none absolute top-2.5 left-2.5 z-10 rounded border px-2 py-0.5 text-[10px] font-medium backdrop-blur-xs">
									{t('exportOriginalLossless')}
								</div>
								<div className="bg-surface/90 border-border-strong text-accent pointer-events-none absolute top-2.5 right-2.5 z-10 rounded border px-2 py-0.5 text-[10px] font-semibold backdrop-blur-xs">
									{formatBadge}
									{rasterFormat !== 'image/png' ? ` ${Math.round(quality * 100)}%` : ''}
								</div>
							</>
						)}

						{/* Compact Structure Readout for Layered Formats */}
						{(target === 'psd' || target === 'imagelab') && (
							<div className="bg-surface/92 border-border-subtle text-ink-muted pointer-events-none absolute right-2.5 bottom-2.5 left-2.5 flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[10.5px] backdrop-blur-xs">
								<span className="text-ink font-semibold">{target === 'psd' ? 'PSD' : '.ilb'}</span>
								<span className="font-mono-num">
									{docStats.rasterCount} raster · {docStats.textCount} text · {docStats.groupCount}{' '}
									groups · {docStats.maskCount} masks
									{target === 'imagelab'
										? ` · ${docStats.mapCount} maps`
										: ` · ${docStats.guideCount} guides`}
								</span>
							</div>
						)}
					</div>

					{/* Bottom Live Readout Bar */}
					<div className="bg-surface border-border-subtle flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-[11px]">
						<div className="font-mono-num flex items-center gap-2">
							<span className="text-ink font-semibold">
								{stageImageDims.width} × {stageImageDims.height} px
							</span>
							{physicalWIn && physicalHIn && (
								<span className="text-ink-muted hidden sm:inline">
									({physicalWIn} × {physicalHIn} in @ {dpi} DPI)
								</span>
							)}
						</div>
						<div className="font-mono-num flex items-center gap-2">
							<span className="bg-panel border-border-subtle rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase">
								{formatBadge}
							</span>
							{isRaster && (
								<>
									<span className="text-accent font-semibold">
										{previewLoading
											? t('exportEncoding')
											: previewBytes !== null
												? formatByteSize(previewBytes)
												: '—'}
									</span>
									{savingsLabel && !previewLoading && (
										<span
											className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
												savingsLabel.startsWith('-')
													? 'bg-accent-soft text-accent-ink'
													: 'bg-panel text-ink-muted'
											}`}
										>
											{savingsLabel}
										</span>
									)}
								</>
							)}
						</div>
					</div>
				</div>

				{/* Right Column — Single Unified Format Selector + Progressive Parameters */}
				<div className="border-border-subtle bg-surface flex min-h-0 flex-col overflow-hidden border-t md:border-t-0 md:border-l">
					<div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-4 text-xs">
						{/* Single Format Selector */}
						<label htmlFor="export-format-select" className="block space-y-1.5">
							<span className="text-ink-muted block font-medium">{t('exportFormat')}</span>
							<select
								id="export-format-select"
								name="exportFormat"
								aria-label={t('exportFormat')}
								value={target}
								onChange={(e) => setTarget(e.target.value as ExportTarget)}
								className="ds-select h-8 w-full px-2.5 text-xs font-medium"
							>
								<optgroup label={t('exportGroupImage')}>
									<option value="image/png">PNG</option>
									<option value="png-16">PNG (16-bit)</option>
									<option value="tiff-16">TIFF (16-bit)</option>
									<option value="image/webp">WebP</option>
									<option value="image/jpeg">JPEG</option>
									<option value="image/avif" disabled={!avifSupported}>
										{avifSupported ? 'AVIF' : 'AVIF (Unavailable)'}
									</option>
								</optgroup>
								<optgroup label={t('exportGroupLayeredVector')}>
									<option value="imagelab">ImageLab (.ilb)</option>
									<option value="psd">Photoshop (.psd)</option>
									<option value="svg">SVG (.svg)</option>
								</optgroup>
								<optgroup label={t('exportGroupAssetPacks')}>
									<option value="artboards-zip">
										Artboards · Export for Screens ({effectiveArtboards.length}) (.zip)
									</option>
									<option value="layers-zip">Layers + Maps (.zip)</option>
									<option value="aov-zip">3D AOV Pack (.zip)</option>
								</optgroup>
							</select>
						</label>

						{/* Raster Options */}
						{isRaster && (
							<>
								{rasterFormat !== 'image/png' && (
									<div className="space-y-1">
										<span className="text-ink-muted block font-medium">{t('exportQuality')}</span>
										<StudioSlider
											ariaLabel={t('exportQuality')}
											value={quality}
											defaultValue={0.9}
											min={0.1}
											max={1}
											step={0.01}
											displayScale={100}
											decimals={0}
											unit="%"
											onChange={(v) => setQuality(v)}
											className="flex items-center gap-2 text-[11px]"
											readoutClassName="font-mono-num w-9 text-right"
										/>
									</div>
								)}

								{/* Dimensions, Scale & Inline AI Upscale */}
								<div className="bg-panel border-border-subtle space-y-2.5 rounded border p-3">
									<div className="flex items-center justify-between">
										<span className="text-ink-muted font-medium">{t('exportScaleAndSize')}</span>
										<span className="font-mono-num text-ink-faint text-[10px]">
											{activeDoc.width}×{activeDoc.height}
										</span>
									</div>

									<div role="group" aria-label={t('exportScale')} className="ds-segmented w-full">
										{SCALE_PRESETS.map((sc) => (
											<button
												key={sc}
												type="button"
												aria-pressed={scale === sc}
												onClick={() => handleSelectScale(sc)}
												className="ds-segmented-btn flex-1 px-1.5 text-[10.5px]"
											>
												{sc}×
											</button>
										))}
									</div>

									<div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
										<label htmlFor="export-width" className="space-y-1">
											<span className="text-ink-muted block text-[10.5px]">{t('exportWidth')}</span>
											<input
												id="export-width"
												name="exportWidth"
												type="number"
												min={1}
												max={16384}
												value={targetWidth}
												onChange={(e) => handleCustomWidth(Number(e.target.value))}
												className="bg-surface border-border-strong text-ink focus:border-border-strong font-mono-num h-7 w-full rounded border px-2 text-xs focus:outline-none"
											/>
										</label>
										<button
											type="button"
											aria-pressed={aspectLocked}
											title={aspectLocked ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
											onClick={() => setAspectLocked((v) => !v)}
											className={`mb-0.5 flex h-7 w-7 items-center justify-center rounded border ${
												aspectLocked
													? 'border-transparent bg-accent-soft text-accent'
													: 'border-border-subtle bg-surface text-ink-muted hover:bg-hover'
											}`}
										>
											{aspectLocked ? (
												<Link2 className="h-3.5 w-3.5" aria-hidden="true" />
											) : (
												<Link2Off className="h-3.5 w-3.5" aria-hidden="true" />
											)}
										</button>
										<label htmlFor="export-height" className="space-y-1">
											<span className="text-ink-muted block text-[10.5px]">
												{t('exportHeight')}
											</span>
											<input
												id="export-height"
												name="exportHeight"
												type="number"
												min={1}
												max={16384}
												value={targetHeight}
												onChange={(e) => handleCustomHeight(Number(e.target.value))}
												className="bg-surface border-border-strong text-ink focus:border-border-strong font-mono-num h-7 w-full rounded border px-2 text-xs focus:outline-none"
											/>
										</label>
									</div>

									{targetWidth * targetHeight > MAX_SAFE_EXPORT_PIXELS && (
										<p className="text-danger text-[10.5px] font-medium">
											{`${((targetWidth * targetHeight) / 1_000_000).toFixed(1)} MP > 67 MP limit`}
										</p>
									)}

									{/* Inline AI Upscale */}
									<div className="border-border-subtle flex items-center justify-between gap-2 border-t pt-2">
										<span className="text-ink-muted flex items-center gap-1 text-[10.5px] font-medium">
											<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
											<span>AI Upscale</span>
										</span>
										{hasKey ? (
											<div className="flex items-center gap-1">
												{(['2K', '4K', '8K'] as const).map((tier) => {
													const cost = estimateRequestCost({
														resolution: tier,
														layerCount: 1,
														effort: 'minimal',
														webSearch: false
													})
													return (
														<button
															key={tier}
															type="button"
															disabled={busy}
															title={`Upscale artwork to ${tier} (~${formatUsd(cost)})`}
															onClick={() => {
																dialogRef.current?.close()
																void executeAiAction({
																	action: 'upscale',
																	prompt: '',
																	resolution: tier,
																	aspectRatio: activeDoc.aspectRatio,
																	transparent: false,
																	effort: 'minimal',
																	webSearch: false,
																	continueConversation: false,
																	bytePreserveMask: false
																})
															}}
															className="bg-surface border-border-strong hover:bg-hover font-mono-num rounded border px-1.5 py-0.5 text-[10px] font-semibold"
														>
															{tier}
														</button>
													)
												})}
											</div>
										) : (
											<button
												type="button"
												onClick={() => {
													dialogRef.current?.close()
													setSettingsOpen(true)
												}}
												className="text-accent text-[10.5px] underline"
											>
												API Key
											</button>
										)}
									</div>
								</div>

								{/* Print DPI Metadata */}
								<div className="space-y-1.5">
									<div className="flex items-center justify-between">
										<span className="text-ink-muted font-medium">{t('exportResDpi')}</span>
										{(rasterFormat === 'image/png' || rasterFormat === 'image/jpeg') && (
											<span className="text-ink-faint text-[10px]">
												{rasterFormat === 'image/png' ? 'PNG pHYs' : 'JPEG JFIF'}
											</span>
										)}
									</div>
									<div className="flex items-center gap-2">
										<div role="group" aria-label="DPI Presets" className="ds-segmented">
											{DPI_PRESETS.map((preset) => (
												<button
													key={preset}
													type="button"
													aria-pressed={dpi === preset}
													onClick={() => setDpi(preset)}
													className="ds-segmented-btn px-2.5 text-[10.5px]"
												>
													{preset}
												</button>
											))}
										</div>
										<input
											id="export-raster-dpi"
											name="exportRasterDpi"
											type="number"
											min={1}
											max={2400}
											aria-label="Custom DPI"
											value={dpi}
											onChange={(e) => {
												const val = Number(e.target.value)
												if (Number.isFinite(val) && val > 0) {
													setDpi(Math.max(1, Math.min(2400, Math.round(val))))
												}
											}}
											className="bg-surface border-border-strong text-ink focus:border-border-strong font-mono-num h-7 w-20 rounded border px-2 text-xs focus:outline-none"
										/>
									</div>
								</div>

								{/* Background, Trim & Resampling */}
								<div className="bg-panel border-border-subtle space-y-2.5 rounded border p-3">
									<div className="flex items-center justify-between gap-2">
										{rasterFormat !== 'image/jpeg' ? (
											<label
												htmlFor="export-transparent-bg"
												className="flex cursor-pointer items-center gap-2"
											>
												<input
													id="export-transparent-bg"
													name="exportTransparentBg"
													type="checkbox"
													checked={transparentBg}
													onChange={(e) => setTransparentBg(e.target.checked)}
												/>
												<span>{t('transparentRgba')}</span>
											</label>
										) : (
											<span className="text-ink-muted">{t('exportMatte')}</span>
										)}

										{showMatteControl && (
											<label htmlFor="export-matte-color" className="flex items-center gap-1.5">
												<input
													id="export-matte-color"
													name="exportMatteColor"
													type="color"
													aria-label="Matte Background Color"
													value={matteColor}
													onChange={(e) => setMatteColor(e.target.value)}
													className="border-border-strong h-6 w-7 cursor-pointer rounded border bg-transparent p-0.5"
												/>
												<span className="font-mono-num text-ink-muted text-[10.5px] uppercase">
													{matteColor}
												</span>
											</label>
										)}
									</div>

									<label
										htmlFor="export-trim-transparent"
										className="flex cursor-pointer items-center gap-2"
									>
										<input
											id="export-trim-transparent"
											name="exportTrimTransparent"
											type="checkbox"
											checked={trimTransparent}
											onChange={(e) => setTrimTransparent(e.target.checked)}
										/>
										<span>{t('exportTrimMargins')}</span>
									</label>
									{trimNotice && (
										<div className="text-ink-muted pl-5 text-[10.5px]">{trimNotice}</div>
									)}

									<div className="flex items-center justify-between gap-2 pt-0.5">
										<span className="text-ink-muted font-medium">{t('exportResampling')}</span>
										<div role="group" aria-label="Resampling Filter" className="ds-segmented">
											<button
												type="button"
												aria-pressed={resampleMode === 'high'}
												onClick={() => setResampleMode('high')}
												className="ds-segmented-btn px-2.5 text-[10.5px]"
											>
												{t('exportResampleSmooth')}
											</button>
											<button
												type="button"
												aria-pressed={resampleMode === 'pixelated'}
												onClick={() => setResampleMode('pixelated')}
												className="ds-segmented-btn px-2.5 text-[10.5px]"
											>
												{t('exportResamplePixel')}
											</button>
										</div>
									</div>
								</div>
							</>
						)}

						{/* 16-bit PNG / TIFF Options */}
						{(target === 'png-16' || target === 'tiff-16') && (
							<div className="space-y-1.5">
								<div className="flex items-center justify-between">
									<span className="text-ink-muted font-medium">{t('exportResDpi')}</span>
									<span className="text-ink-faint text-[10px]">
										{target === 'png-16' ? '16-bit RGB · pHYs' : '16-bit RGB · TIFF'}
									</span>
								</div>
								<div className="flex items-center gap-2">
									<div role="group" aria-label="16-bit DPI Presets" className="ds-segmented">
										{DPI_PRESETS.map((preset) => (
											<button
												key={preset}
												type="button"
												aria-pressed={dpi === preset}
												onClick={() => setDpi(preset)}
												className="ds-segmented-btn px-2.5 text-[10.5px]"
											>
												{preset}
											</button>
										))}
									</div>
									<input
										id="export-16bit-dpi"
										name="export16BitDpi"
										type="number"
										min={1}
										max={2400}
										aria-label="Custom DPI"
										value={dpi}
										onChange={(e) => {
											const val = Number(e.target.value)
											if (Number.isFinite(val) && val > 0) {
												setDpi(Math.max(1, Math.min(2400, Math.round(val))))
											}
										}}
										className="bg-surface border-border-strong text-ink focus:border-border-strong font-mono-num h-7 w-20 rounded border px-2 text-xs focus:outline-none"
									/>
								</div>
							</div>
						)}

						{/* Photoshop (.psd) Options */}
						{target === 'psd' && (
							<>
								<div className="bg-panel border-border-subtle space-y-2.5 rounded border p-3">
									<label
										htmlFor="export-psd-bg"
										className="flex cursor-pointer items-center justify-between gap-2"
										title="Include a locked bottom Background layer matching the artboard canvas color"
									>
										<span className="flex items-center gap-2">
											<input
												id="export-psd-bg"
												name="exportPsdBg"
												type="checkbox"
												checked={
													psdIncludeBackground && activeDoc.backgroundColor !== 'transparent'
												}
												disabled={activeDoc.backgroundColor === 'transparent'}
												onChange={(e) => setPsdIncludeBackground(e.target.checked)}
											/>
											<span
												className={activeDoc.backgroundColor === 'transparent' ? 'opacity-50' : ''}
											>
												{t('exportPsdBgLayer')}
											</span>
										</span>
										{activeDoc.backgroundColor !== 'transparent' && (
											<span className="flex items-center gap-1">
												<span
													style={{ backgroundColor: activeDoc.backgroundColor }}
													className="border-border-strong inline-block h-3 w-3 rounded-[2px] border"
												/>
												<span className="font-mono-num text-ink-faint text-[10px] uppercase">
													{activeDoc.backgroundColor}
												</span>
											</span>
										)}
									</label>

									<label
										htmlFor="export-psd-composite"
										className="flex cursor-pointer items-center gap-2"
										title="Embed flattened WebGL2 composite with 3D relighting and Layer FX for thumbnail previews"
									>
										<input
											id="export-psd-composite"
											name="exportPsdComposite"
											type="checkbox"
											checked={psdComposite}
											onChange={(e) => setPsdComposite(e.target.checked)}
										/>
										<span>{t('exportPsdFlatPreview')}</span>
									</label>

									<label
										htmlFor="export-psd-text"
										className="flex cursor-pointer items-center gap-2"
									>
										<input
											id="export-psd-text"
											name="exportPsdText"
											type="checkbox"
											checked={psdPreserveText}
											onChange={(e) => setPsdPreserveText(e.target.checked)}
										/>
										<span>
											{t('exportPsdEditableText')} ({docStats.textCount})
										</span>
									</label>

									<label
										htmlFor="export-psd-masks"
										className="flex cursor-pointer items-center gap-2"
									>
										<input
											id="export-psd-masks"
											name="exportPsdMasks"
											type="checkbox"
											checked={psdIncludeMasks}
											onChange={(e) => setPsdIncludeMasks(e.target.checked)}
										/>
										<span>
											{t('exportPsdOpacityMasks')} ({docStats.maskCount})
										</span>
									</label>

									<label
										htmlFor="export-psd-groups"
										className="flex cursor-pointer items-center gap-2"
									>
										<input
											id="export-psd-groups"
											name="exportPsdGroups"
											type="checkbox"
											checked={psdIncludeGroups}
											onChange={(e) => setPsdIncludeGroups(e.target.checked)}
										/>
										<span>
											{t('exportPsdGroups')} ({docStats.groupCount})
										</span>
									</label>
								</div>

								<div className="space-y-1.5">
									<span className="text-ink-muted block font-medium">{t('exportResPpi')}</span>
									<div className="flex items-center gap-2">
										<div role="group" aria-label="PSD DPI Presets" className="ds-segmented">
											{DPI_PRESETS.map((preset) => (
												<button
													key={preset}
													type="button"
													aria-pressed={dpi === preset}
													onClick={() => setDpi(preset)}
													className="ds-segmented-btn px-2.5 text-[10.5px]"
												>
													{preset}
												</button>
											))}
										</div>
										<input
											id="export-psd-dpi"
											name="exportPsdDpi"
											type="number"
											min={1}
											max={2400}
											aria-label="PSD Custom DPI"
											value={dpi}
											onChange={(e) => {
												const val = Number(e.target.value)
												if (Number.isFinite(val) && val > 0) {
													setDpi(Math.max(1, Math.min(2400, Math.round(val))))
												}
											}}
											className="bg-surface border-border-strong text-ink focus:border-border-strong font-mono-num h-7 w-20 rounded border px-2 text-xs focus:outline-none"
										/>
										<span className="text-ink-muted text-[11px]">PPI</span>
									</div>
								</div>
							</>
						)}

						{/* ImageLab (.ilb) Summary */}
						{target === 'imagelab' && (
							<div className="bg-panel border-border-subtle grid grid-cols-2 gap-2 rounded border p-3 text-[11px]">
								<div className="flex justify-between">
									<span className="text-ink-muted">{t('dockLayers')}</span>
									<span className="font-mono-num font-semibold">{docStats.total}</span>
								</div>
								<div className="flex justify-between">
									<span className="text-ink-muted">{t('exportGroups')}</span>
									<span className="font-mono-num font-semibold">{docStats.groupCount}</span>
								</div>
								<div className="flex justify-between">
									<span className="text-ink-muted">{t('exportMasks')}</span>
									<span className="font-mono-num font-semibold">{docStats.maskCount}</span>
								</div>
								<div className="flex justify-between">
									<span className="text-ink-muted">{t('exportMaps3d')}</span>
									<span className="font-mono-num font-semibold">{docStats.mapCount}</span>
								</div>
								<div className="flex justify-between">
									<span className="text-ink-muted">{t('dockHistory')}</span>
									<span className="font-mono-num font-semibold">{docStats.historyCount}</span>
								</div>
								<div className="flex justify-between">
									<span className="text-ink-muted">{t('exportGuides')}</span>
									<span className="font-mono-num font-semibold">{docStats.guideCount}</span>
								</div>
							</div>
						)}

						{/* SVG Summary */}
						{target === 'svg' && (
							<div className="bg-panel border-border-subtle divide-border-subtle grid grid-cols-2 divide-x rounded border p-2.5 text-[11px]">
								<div className="flex items-center justify-between pr-3">
									<span className="text-ink-muted">{t('exportTextLayers')}</span>
									<span className="font-mono-num font-semibold">{docStats.textCount}</span>
								</div>
								<div className="flex items-center justify-between pl-3">
									<span className="text-ink-muted">{t('exportRasterLayers')}</span>
									<span className="font-mono-num font-semibold">{docStats.rasterCount}</span>
								</div>
							</div>
						)}

						{/* Layers + Maps ZIP Summary */}
						{target === 'layers-zip' && (
							<div className="bg-panel border-border-subtle grid grid-cols-2 gap-2 rounded border p-3 text-[11px]">
								<div className="flex justify-between">
									<span className="text-ink-muted">{t('dockLayers')}</span>
									<span className="font-mono-num font-semibold">{docStats.total}</span>
								</div>
								<div className="flex justify-between">
									<span className="text-ink-muted">{t('exportMasks')}</span>
									<span className="font-mono-num font-semibold">{docStats.maskCount}</span>
								</div>
								<div className="flex justify-between">
									<span className="text-ink-muted">{t('exportMaps3d')}</span>
									<span className="font-mono-num font-semibold">{docStats.mapCount}</span>
								</div>
							</div>
						)}

						{/* 3D AOV Pack Options */}
						{target === 'aov-zip' && (
							<div className="bg-panel border-border-subtle space-y-2.5 rounded border p-3">
								<label
									htmlFor="export-aov-transparent"
									className="flex cursor-pointer items-center gap-2"
								>
									<input
										id="export-aov-transparent"
										name="exportAovTransparent"
										type="checkbox"
										checked={transparentBg}
										onChange={(e) => setTransparentBg(e.target.checked)}
									/>
									<span>{t('transparentRgba')}</span>
								</label>
								<div className="text-ink-muted font-mono-num text-[10.5px]">
									beauty · unlit · normals · depth · layers ({docStats.total})
								</div>
							</div>
						)}

						{/* Artboards · Export for Screens */}
						{target === 'artboards-zip' && (
							<div className="bg-panel border-border-subtle space-y-3 rounded border p-3 text-[11px]">
								<div className="flex items-center justify-between">
									<span className="text-ink-muted font-medium">
										Artboards ({selectedArtboardIds.length}/{effectiveArtboards.length})
									</span>
									<button
										type="button"
										onClick={() =>
											setSelectedArtboardIds(
												selectedArtboardIds.length === effectiveArtboards.length
													? []
													: effectiveArtboards.map((a) => a.id)
											)
										}
										className="text-accent hover:underline text-[10.5px]"
									>
										{selectedArtboardIds.length === effectiveArtboards.length
											? 'Clear'
											: 'Select All'}
									</button>
								</div>

								<div className="max-h-36 space-y-1 overflow-y-auto pr-1">
									{effectiveArtboards.map((ab, idx) => {
										const checked = selectedArtboardIds.includes(ab.id)
										return (
											<label
												key={ab.id}
												className="hover:bg-hover flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-1"
											>
												<span className="flex min-w-0 items-center gap-1.5">
													<input
														type="checkbox"
														checked={checked}
														onChange={(e) =>
															setSelectedArtboardIds((prev) =>
																e.target.checked
																	? [...prev, ab.id]
																	: prev.filter((id) => id !== ab.id)
															)
														}
													/>
													<span className="truncate font-medium">
														{String(idx + 1).padStart(2, '0')} · {ab.name}
													</span>
												</span>
												<span className="font-mono-num text-ink-faint shrink-0 text-[10px]">
													{ab.width}×{ab.height}
												</span>
											</label>
										)
									})}
								</div>

								<div className="border-border-subtle space-y-2 border-t pt-2.5">
									<div role="group" aria-label="Screens format" className="ds-segmented w-full">
										{(
											[
												['image/png', 'PNG'],
												['image/webp', 'WebP'],
												['svg', 'SVG']
											] as const
										).map(([fmt, lbl]) => (
											<button
												key={fmt}
												type="button"
												aria-pressed={screensFormat === fmt}
												onClick={() => setScreensFormat(fmt)}
												className="ds-segmented-btn flex-1 px-2 text-[10.5px]"
											>
												{lbl}
											</button>
										))}
									</div>

									{screensFormat !== 'svg' && (
										<div className="flex items-center justify-between gap-2">
											<span className="text-ink-muted">Scales</span>
											<div className="flex items-center gap-2">
												{([1, 2, 3] as const).map((sc) => {
													const on = screensScales.includes(sc)
													return (
														<label
															key={sc}
															className="flex cursor-pointer items-center gap-1 font-mono text-[10.5px]"
														>
															<input
																type="checkbox"
																checked={on}
																onChange={(e) =>
																	setScreensScales((prev) =>
																		e.target.checked
																			? [...prev, sc].sort()
																			: prev.filter((v) => v !== sc)
																	)
																}
															/>
															<span>@{sc}x</span>
														</label>
													)
												})}
											</div>
										</div>
									)}
								</div>
							</div>
						)}
					</div>

					{/* Sticky Unified Export Footer */}
					<div className="border-border-subtle bg-panel shrink-0 space-y-2 border-t p-3">
						<div className="text-ink-muted flex items-center justify-between text-[10.5px]">
							<span className="font-mono-num truncate">{activeFileName}</span>
							{isRaster && previewBytes !== null && (
								<span className="font-mono-num text-ink shrink-0 pl-2 font-medium">
									{formatByteSize(previewBytes)}
								</span>
							)}
						</div>
						<button
							type="button"
							disabled={busy || (isRaster && !sourceCanvas)}
							onClick={() => void handlePrimaryExport()}
							className="ds-btn-primary flex h-9 w-full items-center justify-center gap-2 rounded font-medium disabled:opacity-50"
						>
							<Download className="h-4 w-4" aria-hidden="true" />
							<span>{primaryCtaLabel}</span>
						</button>
					</div>
				</div>
			</div>
		</dialog>
	)
}
