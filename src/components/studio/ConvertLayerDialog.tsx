// Convert Layer & Illustrator Image Trace Studio Dialog
// -----------------------------------------------------
// Description: Native <dialog> with interactive zoomable/split/outline preview canvas,
// Illustrator-style Image Trace presets & modes (Color, Grayscale, B&W, Alpha, AI Clean),
// Rasterize scaling, Pixel-Art quantization, and Pattern Tile conversion.

import { Loader2, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getEffectiveKey } from '../../lib/aiClient'
import { getLayerTypeInfo } from '../../lib/layerClassification'
import { computeLayerConversion, type LayerConversionResult } from '../../lib/layerConvert'
import { renderLayerToCanvas } from '../../lib/layerRasterize'
import { PIXEL_QUANTIZE_PALETTES } from '../../lib/pixelQuantize'
import type {
	LayerConvertOptions,
	LayerConvertTarget,
	PixelQuantizePaletteId,
	QuantizeDitherMode,
	VectorizeMethod,
	VectorTraceColorMode
} from '../../lib/types'
import { isCurvedSegment } from '../../lib/vectorPath'
import {
	computeVectorSceneStats,
	drawVectorSceneOutline,
	renderVectorSceneToCanvas
} from '../../lib/vector'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { StudioSlider } from './StudioSlider'
import { useTr } from '../../lib/i18n'

const TARGET_LABEL: Record<LayerConvertTarget, string> = {
	vector: 'Vectorize',
	raster: 'Raster',
	'pixel-art': 'Pixel Art',
	pattern: 'Pattern'
}

type PreviewViewMode = 'result' | 'result-outlines' | 'outlines' | 'split' | 'source'
type PreviewZoomMode = 'fit' | 1 | 2 | 4

interface VectorTracePreset {
	id: string
	label: string
	method: VectorizeMethod
	colorMode: VectorTraceColorMode
	colorCount: number
	threshold: number
	pathFit: number
	cornerAngleDeg: number
	minAreaPx: number
	ignoreWhite: boolean
	fills: boolean
	strokes: boolean
}

const VECTOR_TRACE_PRESETS: readonly VectorTracePreset[] = [
	{
		id: 'logo-bw',
		label: 'Logo B&W',
		method: 'silhouette',
		colorMode: 'bw',
		colorCount: 2,
		threshold: 140,
		pathFit: 72,
		cornerAngleDeg: 118,
		minAreaPx: 14,
		ignoreWhite: true,
		fills: true,
		strokes: false
	},
	{
		id: '3-color',
		label: '3 Colors',
		method: 'multicolor',
		colorMode: 'color',
		colorCount: 3,
		threshold: 128,
		pathFit: 55,
		cornerAngleDeg: 115,
		minAreaPx: 28,
		ignoreWhite: false,
		fills: true,
		strokes: false
	},
	{
		id: '6-color',
		label: '6 Colors',
		method: 'multicolor',
		colorMode: 'color',
		colorCount: 6,
		threshold: 128,
		pathFit: 62,
		cornerAngleDeg: 115,
		minAreaPx: 20,
		ignoreWhite: false,
		fills: true,
		strokes: false
	},
	{
		id: '16-color',
		label: '16 High-Fi',
		method: 'multicolor',
		colorMode: 'color',
		colorCount: 16,
		threshold: 128,
		pathFit: 78,
		cornerAngleDeg: 110,
		minAreaPx: 10,
		ignoreWhite: false,
		fills: true,
		strokes: false
	},
	{
		id: 'grayscale',
		label: 'Grayscale',
		method: 'multicolor',
		colorMode: 'grayscale',
		colorCount: 6,
		threshold: 128,
		pathFit: 60,
		cornerAngleDeg: 115,
		minAreaPx: 22,
		ignoreWhite: false,
		fills: true,
		strokes: false
	},
	{
		id: 'line-art',
		label: 'Line Art',
		method: 'silhouette',
		colorMode: 'bw',
		colorCount: 2,
		threshold: 155,
		pathFit: 80,
		cornerAngleDeg: 122,
		minAreaPx: 8,
		ignoreWhite: true,
		fills: false,
		strokes: true
	},
	{
		id: 'silhouette',
		label: 'Silhouette',
		method: 'silhouette',
		colorMode: 'alpha',
		colorCount: 2,
		threshold: 128,
		pathFit: 65,
		cornerAngleDeg: 115,
		minAreaPx: 16,
		ignoreWhite: false,
		fills: true,
		strokes: false
	},
	{
		id: 'ai-clean',
		label: 'AI Clean',
		method: 'ai-clean',
		colorMode: 'color',
		colorCount: 8,
		threshold: 128,
		pathFit: 70,
		cornerAngleDeg: 115,
		minAreaPx: 18,
		ignoreWhite: false,
		fills: true,
		strokes: false
	}
]

function loadImg(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image()
		img.onload = () => resolve(img)
		img.onerror = () => reject(new Error('Image decode failed'))
		img.src = src
	})
}

export function ConvertLayerDialog() {
	const tr = useTr()
	const dialogRef = useRef<HTMLDialogElement>(null)
	const previewCanvasRef = useRef<HTMLCanvasElement>(null)
	const sourceImgRef = useRef<HTMLCanvasElement | null>(null)
	const resultImgRef = useRef<HTMLImageElement | null>(null)

	const convertDialogState = useStudioStore((s) => s.convertDialogState)
	const closeConvertLayerDialog = useStudioStore((s) => s.closeConvertLayerDialog)
	const applyLayerConversionResult = useStudioStore((s) => s.applyLayerConversionResult)
	const settings = useStudioStore((s) => s.settings)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))

	const layer = useMemo(
		() =>
			convertDialogState
				? (activeDoc.layers.find((l) => l.id === convertDialogState.layerId) ?? null)
				: null,
		[activeDoc.layers, convertDialogState]
	)

	const typeInfo = useMemo(() => (layer ? getLayerTypeInfo(layer) : null), [layer])
	const validTargets = useMemo<LayerConvertTarget[]>(
		() => typeInfo?.targets ?? ['vector', 'raster', 'pixel-art', 'pattern'],
		[typeInfo]
	)

	const [target, setTarget] = useState<LayerConvertTarget>('vector')
	const [outputMode, setOutputMode] = useState<'replace' | 'duplicate' | 'smart'>('replace')

	// Preview controls
	const [viewMode, setViewMode] = useState<PreviewViewMode>('result')
	const [zoomMode, setZoomMode] = useState<PreviewZoomMode>('fit')
	const [splitRatio, setSplitRatio] = useState(0.5)
	const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
	const [sourceReadySeq, setSourceReadySeq] = useState(0)
	const [resultReadySeq, setResultReadySeq] = useState(0)
	const dragRef = useRef<
		| null
		| { kind: 'split' }
		| { kind: 'pan'; startX: number; startY: number; origX: number; origY: number }
	>(null)

	// Rasterize params
	const [rasterScale, setRasterScale] = useState<1 | 2 | 4>(1)
	const [bakeAdjustments, setBakeAdjustments] = useState(false)

	// Illustrator Image Trace params
	const [activePresetId, setActivePresetId] = useState<string>('6-color')
	const [vectorMethod, setVectorMethod] = useState<VectorizeMethod>('multicolor')
	const [traceColorMode, setTraceColorMode] = useState<VectorTraceColorMode>('color')
	const [threshold, setThreshold] = useState(128)
	const [invertThreshold, setInvertThreshold] = useState(false)
	const [ignoreWhite, setIgnoreWhite] = useState(false)
	const [colorCount, setColorCount] = useState(6)
	const [pathFit, setPathFit] = useState(62)
	const [cornerAngleDeg, setCornerAngleDeg] = useState(115)
	const [minAreaPx, setMinAreaPx] = useState(20)
	const [fillsEnabled, setFillsEnabled] = useState(true)
	const [strokesEnabled, setStrokesEnabled] = useState(false)

	// Pixel-Art params
	const [pixelSize, setPixelSize] = useState(8)
	const [paletteId, setPaletteId] = useState<PixelQuantizePaletteId>('adaptive')
	const [paletteColors, setPaletteColors] = useState(16)
	const [ditherMode, setDitherMode] = useState<QuantizeDitherMode>('bayer4')

	// Pattern params
	const [patternScale, setPatternScale] = useState(0.35)

	// Async computation state
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [preview, setPreview] = useState<LayerConversionResult | null>(null)
	const runSeqRef = useRef(0)

	const applyPreset = (p: VectorTracePreset) => {
		setActivePresetId(p.id)
		setVectorMethod(p.method)
		setTraceColorMode(p.colorMode)
		setColorCount(p.colorCount)
		setThreshold(p.threshold)
		setPathFit(p.pathFit)
		setCornerAngleDeg(p.cornerAngleDeg)
		setMinAreaPx(p.minAreaPx)
		setIgnoreWhite(p.ignoreWhite)
		setFillsEnabled(p.fills)
		setStrokesEnabled(p.strokes)
	}

	// Sync target, source snapshot & native dialog open state
	useEffect(() => {
		const dlg = dialogRef.current
		if (!dlg) return
		if (convertDialogState && layer) {
			const nextTarget =
				convertDialogState.initialTarget && validTargets.includes(convertDialogState.initialTarget)
					? convertDialogState.initialTarget
					: (validTargets[0] ?? 'raster')
			setTarget(nextTarget)
			setOutputMode('replace')
			setViewMode(nextTarget === 'vector' ? 'result-outlines' : 'result')
			setZoomMode('fit')
			setPan({ x: 0, y: 0 })
			setSplitRatio(0.5)
			setPreview(null)
			setError(null)
			resultImgRef.current = null
			sourceImgRef.current = null

			// Render source snapshot once for instant 60fps Split / Source comparison
			let cancelled = false
			void renderLayerToCanvas(layer).then((c) => {
				if (cancelled) return
				sourceImgRef.current = c
				setSourceReadySeq((n) => n + 1)
			})

			if (!dlg.open) {
				dlg.showModal()
				dlg.focus()
			}
			return () => {
				cancelled = true
			}
		} else if (dlg.open) {
			dlg.close()
		}
		return undefined
	}, [convertDialogState, layer, validTargets])

	// Decode result preview image whenever preview updates
	useEffect(() => {
		if (!preview?.previewDataUrl) {
			resultImgRef.current = null
			setResultReadySeq((n) => n + 1)
			return
		}
		let cancelled = false
		void loadImg(preview.previewDataUrl).then((img) => {
			if (cancelled) return
			resultImgRef.current = img
			setResultReadySeq((n) => n + 1)
		})
		return () => {
			cancelled = true
		}
	}, [preview?.previewDataUrl])

	const buildOptions = (): LayerConvertOptions => ({
		target,
		outputMode,
		rasterScale,
		bakeAdjustments,
		vectorMethod,
		traceColorMode,
		threshold,
		invertThreshold,
		ignoreWhite,
		colorCount,
		// Higher Path Fit % -> tighter Bezier curve tolerance (lower smoothness)
		smoothness: Math.max(0, Math.min(1, (100 - pathFit) / 100)),
		cornerAngleDeg,
		minAreaPx,
		strokeOnly: !fillsEnabled && strokesEnabled,
		includeStroke: strokesEnabled
	})

	const buildFullOptions = (): LayerConvertOptions => ({
		...buildOptions(),
		pixelSize,
		paletteId,
		paletteColors,
		ditherMode,
		patternScale
	})

	const isDirectVectorSource = Boolean(
		target === 'vector' &&
		typeInfo &&
		(typeInfo.subtype === 'shape' ||
			typeInfo.subtype === 'procedural' ||
			typeInfo.subtype === 'svg' ||
			typeInfo.subtype === 'text')
	)
	const isAiVectorize = target === 'vector' && !isDirectVectorSource && vectorMethod === 'ai-clean'
	const hasApiKey = Boolean(getEffectiveKey(settings.provider, settings))

	const runPreview = async () => {
		if (!layer) return
		const seq = ++runSeqRef.current
		setBusy(true)
		setError(null)
		try {
			const res = await computeLayerConversion(
				layer,
				buildFullOptions(),
				{ width: activeDoc.width, height: activeDoc.height },
				settings
			)
			if (runSeqRef.current !== seq) return
			setPreview(res)
		} catch (err) {
			if (runSeqRef.current !== seq) return
			setPreview(null)
			setError(err instanceof Error ? err.message : 'Conversion failed')
		} finally {
			if (runSeqRef.current === seq) setBusy(false)
		}
	}

	// Auto-run debounced local ($0) preview whenever parameters change (never auto-runs paid AI!)
	useEffect(() => {
		if (!convertDialogState || !layer || isAiVectorize) {
			if (isAiVectorize) {
				setPreview(null)
				setError(null)
			}
			return
		}
		const timer = window.setTimeout(() => {
			void runPreview()
		}, 120)
		return () => window.clearTimeout(timer)
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [
		convertDialogState,
		layer?.id,
		target,
		rasterScale,
		bakeAdjustments,
		vectorMethod,
		traceColorMode,
		threshold,
		invertThreshold,
		ignoreWhite,
		colorCount,
		pathFit,
		cornerAngleDeg,
		minAreaPx,
		fillsEnabled,
		strokesEnabled,
		pixelSize,
		paletteId,
		paletteColors,
		ditherMode,
		patternScale,
		isAiVectorize
	])

	// Compute live Illustrator-style telemetry stats
	const vectorStats = useMemo(() => {
		if (!preview || target !== 'vector') return null
		let paths = 0
		let anchors = 0
		let colors = 0
		for (const l of preview.layers) {
			if (l.vectorScene) {
				const st = computeVectorSceneStats(l.vectorScene)
				paths += st.pathCount
				anchors += st.anchorCount
				colors += st.colorCount
				continue
			}
			const sp = l.shapeSpec?.path
			if (!sp) continue
			colors += 1
			paths += sp.subPaths.length
			for (const sub of sp.subPaths) anchors += sub.nodes.length
		}
		return {
			colors: Math.max(1, colors),
			paths,
			anchors
		}
	}, [preview, target])

	// Imperative HiDPI Interactive Preview Canvas Renderer (Result / Outlines / Split / Zoom / Pan)
	useEffect(() => {
		const canvas = previewCanvasRef.current
		if (!canvas || !layer) return
		const rect = canvas.getBoundingClientRect()
		const cw = Math.max(120, Math.round(rect.width || 380))
		const ch = Math.max(120, Math.round(rect.height || 360))
		const dpr = window.devicePixelRatio || 1
		if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
			canvas.width = Math.round(cw * dpr)
			canvas.height = Math.round(ch * dpr)
		}
		const ctx = canvas.getContext('2d')
		if (!ctx) return

		ctx.save()
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
		ctx.clearRect(0, 0, cw, ch)

		const lw = Math.max(1, layer.width)
		const lh = Math.max(1, layer.height)
		const fitScale = Math.min((cw - 24) / lw, (ch - 24) / lh)
		const scale = zoomMode === 'fit' ? fitScale : zoomMode
		const drawW = lw * scale
		const drawH = lh * scale
		const ox = (cw - drawW) * 0.5 + (zoomMode === 'fit' ? 0 : pan.x)
		const oy = (ch - drawH) * 0.5 + (zoomMode === 'fit' ? 0 : pan.y)

		const srcCanvas = sourceImgRef.current
		const resImg = resultImgRef.current

		const drawSource = () => {
			if (!srcCanvas) return
			ctx.save()
			ctx.imageSmoothingEnabled = layer.pixelSampling !== 'nearest' && !layer.pixelSpec
			ctx.drawImage(srcCanvas, ox, oy, drawW, drawH)
			ctx.restore()
		}

		const drawResult = () => {
			// Render VectorScene synchronously at exact zoomed preview pixels (crisp even at 400%!)
			const singleSceneLayer =
				target === 'vector' && preview?.layers.length === 1 ? preview.layers[0] : null
			if (singleSceneLayer?.vectorScene) {
				const vw = Math.max(1, Math.round(cw * dpr))
				const vh = Math.max(1, Math.round(ch * dpr))
				const vb = singleSceneLayer.vectorScene.viewBox
				const subU0 = -ox / Math.max(1e-4, drawW)
				const subV0 = -oy / Math.max(1e-4, drawH)
				const subUSpan = cw / Math.max(1e-4, drawW)
				const subVSpan = ch / Math.max(1e-4, drawH)
				if (vb.width > 0 && vb.height > 0) {
					const crispCanvas = renderVectorSceneToCanvas(singleSceneLayer.vectorScene, vw, vh, {
						u0: subU0,
						v0: subV0,
						uSpan: subUSpan,
						vSpan: subVSpan
					})
					ctx.save()
					ctx.drawImage(crispCanvas, 0, 0, cw, ch)
					ctx.restore()
					return
				}
			}
			if (!resImg) return
			ctx.save()
			ctx.imageSmoothingEnabled = target !== 'pixel-art'
			ctx.drawImage(resImg, ox, oy, drawW, drawH)
			ctx.restore()
		}

		const drawVectorOutlines = (showAnchors: boolean) => {
			if (!preview || target !== 'vector') return
			const lScaleX = Math.max(1e-4, Math.abs(layer.scaleX || 1))
			const lScaleY = Math.max(1e-4, Math.abs(layer.scaleY || 1))
			ctx.save()
			for (const vl of preview.layers) {
				if (vl.vectorScene) {
					const vb = vl.vectorScene.viewBox
					const sx = (drawW * dpr) / Math.max(1e-4, vb.width)
					const sy = (drawH * dpr) / Math.max(1e-4, vb.height)
					const mat: [number, number, number, number, number, number] = [
						sx,
						0,
						0,
						sy,
						ox * dpr - vb.x * sx,
						oy * dpr - vb.y * sy
					]
					drawVectorSceneOutline(ctx, vl.vectorScene, mat, {
						strokeColor: 'rgba(19, 15, 12, 0.72)',
						lineWidth: 1.8 * dpr
					})
					drawVectorSceneOutline(ctx, vl.vectorScene, mat, {
						strokeColor: '#f9f6f1',
						lineWidth: 0.9 * dpr
					})
					ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
					continue
				}
				const pathSpec = vl.shapeSpec?.path
				if (!pathSpec) continue
				const offX = (vl.x - layer.x) / lScaleX
				const offY = (vl.y - layer.y) / lScaleY
				const mapPt = (px: number, py: number) => ({
					x: ox + (offX + px) * scale,
					y: oy + (offY + py) * scale
				})
				for (const sub of pathSpec.subPaths) {
					if (sub.nodes.length < 2) continue
					ctx.beginPath()
					const p0 = mapPt(sub.nodes[0]!.x, sub.nodes[0]!.y)
					ctx.moveTo(p0.x, p0.y)
					const segCount = sub.closed ? sub.nodes.length : sub.nodes.length - 1
					for (let i = 0; i < segCount; i++) {
						const a = sub.nodes[i]!
						const b = sub.nodes[(i + 1) % sub.nodes.length]!
						const pb = mapPt(b.x, b.y)
						if (isCurvedSegment(a, b)) {
							const c1 = mapPt(a.x + a.outX, a.y + a.outY)
							const c2 = mapPt(b.x + b.inX, b.y + b.inY)
							ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, pb.x, pb.y)
						} else {
							ctx.lineTo(pb.x, pb.y)
						}
					}
					if (sub.closed) ctx.closePath()
					// Dual-contrast hairline so outlines stay crisp on both light and copper fills
					ctx.strokeStyle = 'rgba(19, 15, 12, 0.72)'
					ctx.lineWidth = 2.1
					ctx.stroke()
					ctx.strokeStyle = '#f9f6f1'
					ctx.lineWidth = 1
					ctx.stroke()

					if (showAnchors && sub.nodes.length <= 240) {
						for (const node of sub.nodes) {
							const pt = mapPt(node.x, node.y)
							ctx.fillStyle = node.kind === 'corner' ? '#c4681e' : '#f9f6f1'
							ctx.strokeStyle = '#130f0c'
							ctx.lineWidth = 1
							ctx.fillRect(pt.x - 2.2, pt.y - 2.2, 4.4, 4.4)
							ctx.strokeRect(pt.x - 2.2, pt.y - 2.2, 4.4, 4.4)
						}
					}
				}
			}
			ctx.restore()
		}

		if (viewMode === 'source') {
			drawSource()
		} else if (viewMode === 'result') {
			drawResult()
		} else if (viewMode === 'result-outlines') {
			drawResult()
			drawVectorOutlines(true)
		} else if (viewMode === 'outlines') {
			drawVectorOutlines(true)
		} else if (viewMode === 'split') {
			const splitX = Math.round(cw * splitRatio)
			ctx.save()
			ctx.beginPath()
			ctx.rect(0, 0, splitX, ch)
			ctx.clip()
			drawSource()
			ctx.restore()

			ctx.save()
			ctx.beginPath()
			ctx.rect(splitX, 0, cw - splitX, ch)
			ctx.clip()
			drawResult()
			ctx.restore()

			// Burnished Copper interactive split divider + pill tags
			ctx.save()
			ctx.strokeStyle = '#c4681e'
			ctx.lineWidth = 1.75
			ctx.beginPath()
			ctx.moveTo(splitX + 0.5, 0)
			ctx.lineTo(splitX + 0.5, ch)
			ctx.stroke()
			ctx.fillStyle = '#c4681e'
			ctx.beginPath()
			ctx.arc(splitX + 0.5, ch * 0.5, 7, 0, Math.PI * 2)
			ctx.fill()
			ctx.strokeStyle = '#f9f6f1'
			ctx.lineWidth = 1.4
			ctx.stroke()

			ctx.font = '600 9px "Source Code Pro", monospace'
			const drawBadge = (txt: string, bx: number) => {
				const bw = ctx.measureText(txt).width + 10
				ctx.fillStyle = 'rgba(19, 15, 12, 0.82)'
				ctx.beginPath()
				ctx.roundRect(bx, 8, bw, 16, 4)
				ctx.fill()
				ctx.fillStyle = '#f9f6f1'
				ctx.fillText(txt, bx + 5, 19)
			}
			drawBadge('SOURCE', 8)
			drawBadge(TARGET_LABEL[target].toUpperCase(), Math.max(splitX + 8, cw - 76))
			ctx.restore()
		}

		ctx.restore()
	}, [layer, preview, target, viewMode, zoomMode, splitRatio, pan, sourceReadySeq, resultReadySeq])

	const handlePreviewPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
		const rect = e.currentTarget.getBoundingClientRect()
		const sx = e.clientX - rect.left
		if (viewMode === 'split') {
			e.currentTarget.setPointerCapture(e.pointerId)
			dragRef.current = { kind: 'split' }
			setSplitRatio(Math.max(0.05, Math.min(0.95, sx / Math.max(1, rect.width))))
			return
		}
		if (zoomMode !== 'fit') {
			e.currentTarget.setPointerCapture(e.pointerId)
			dragRef.current = {
				kind: 'pan',
				startX: e.clientX,
				startY: e.clientY,
				origX: pan.x,
				origY: pan.y
			}
		}
	}

	const handlePreviewPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
		const drag = dragRef.current
		if (!drag) return
		if (drag.kind === 'split') {
			const rect = e.currentTarget.getBoundingClientRect()
			const sx = e.clientX - rect.left
			setSplitRatio(Math.max(0.05, Math.min(0.95, sx / Math.max(1, rect.width))))
		} else {
			setPan({
				x: drag.origX + (e.clientX - drag.startX),
				y: drag.origY + (e.clientY - drag.startY)
			})
		}
	}

	const handlePreviewPointerUp = () => {
		dragRef.current = null
	}

	const handleApply = async () => {
		if (!layer) return
		if (preview) {
			applyLayerConversionResult(layer.id, preview, outputMode)
			closeConvertLayerDialog()
			return
		}
		const seq = ++runSeqRef.current
		setBusy(true)
		setError(null)
		try {
			const res = await computeLayerConversion(
				layer,
				buildFullOptions(),
				{ width: activeDoc.width, height: activeDoc.height },
				settings
			)
			if (runSeqRef.current !== seq) return
			applyLayerConversionResult(layer.id, res, outputMode)
			closeConvertLayerDialog()
		} catch (err) {
			if (runSeqRef.current !== seq) return
			setError(err instanceof Error ? err.message : 'Conversion failed')
		} finally {
			if (runSeqRef.current === seq) setBusy(false)
		}
	}

	return (
		<dialog
			ref={dialogRef}
			tabIndex={-1}
			closedby="any"
			onClose={closeConvertLayerDialog}
			aria-labelledby="convert-layer-title"
			className="bg-panel text-ink border-border-subtle fixed inset-0 m-auto max-h-[88dvh] w-[min(95vw,820px)] flex-col overflow-hidden rounded-lg border p-0 shadow-2xl outline-none backdrop:bg-black/55 open:flex"
		>
			{layer && typeInfo && (
				<>
					{/* Header */}
					<div className="border-border-subtle flex items-center justify-between border-b px-3.5 py-2.5">
						<div className="flex items-center gap-2">
							<h2 id="convert-layer-title" className="text-[12.5px] font-semibold">
								{target === 'vector' && !isDirectVectorSource
									? tr('Image Trace · Vectorize')
									: tr('Convert Layer')}
							</h2>
							<span className="bg-well border-border-subtle text-ink-muted rounded border px-1.5 py-0.5 font-mono text-[9.5px] uppercase">
								{typeInfo.shortBadge}
							</span>
							<span className="text-ink-muted max-w-[260px] truncate text-[11px]">
								{layer.name}
							</span>
						</div>
						<button
							type="button"
							aria-label={tr('Close')}
							onClick={closeConvertLayerDialog}
							className="text-ink-muted hover:text-ink hover:bg-hover rounded p-1"
						>
							<X className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					</div>

					{/* Body: Interactive Preview Stage (left) + Target & Method Controls (right) */}
					<div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 overflow-y-auto p-3.5 sm:grid-cols-[1.2fr_1fr]">
						{/* Left Column: Interactive View Mode Bar + HiDPI Preview Canvas + Telemetry */}
						<div className="flex min-h-0 flex-col gap-2">
							<div className="flex flex-wrap items-center justify-between gap-1.5">
								<div className="ds-segmented" role="group" aria-label={tr('Preview view mode')}>
									{(target === 'vector'
										? ([
												['result', 'Result'],
												['result-outlines', '+Outlines'],
												['outlines', 'Outlines'],
												['split', 'Split'],
												['source', 'Source']
											] as const)
										: ([
												['result', 'Result'],
												['split', 'Split'],
												['source', 'Source']
											] as const)
									).map(([vm, lbl]) => (
										<button
											key={vm}
											type="button"
											aria-pressed={viewMode === vm}
											onClick={() => setViewMode(vm)}
											className="ds-segmented-btn h-6 px-2 text-[10px]"
										>
											{lbl}
										</button>
									))}
								</div>

								<div className="ds-segmented" role="group" aria-label={tr('Preview zoom')}>
									{(['fit', 1, 2, 4] as const).map((zm) => (
										<button
											key={String(zm)}
											type="button"
											aria-pressed={zoomMode === zm}
											onClick={() => {
												setZoomMode(zm)
												if (zm === 'fit') setPan({ x: 0, y: 0 })
											}}
											className="ds-segmented-btn font-mono-num h-6 px-1.5 text-[10px]"
										>
											{zm === 'fit' ? tr('Fit') : `${zm * 100}%`}
										</button>
									))}
								</div>
							</div>

							<div className="checker-bg border-border-subtle relative flex min-h-[300px] flex-1 items-center justify-center overflow-hidden rounded border">
								<canvas
									ref={previewCanvasRef}
									onPointerDown={handlePreviewPointerDown}
									onPointerMove={handlePreviewPointerMove}
									onPointerUp={handlePreviewPointerUp}
									onPointerCancel={handlePreviewPointerUp}
									style={{
										cursor:
											viewMode === 'split' ? 'col-resize' : zoomMode !== 'fit' ? 'grab' : 'default'
									}}
									className="h-full w-full touch-none"
								/>

								{!preview && !busy && isAiVectorize && (
									<div className="bg-panel/90 border-border-subtle pointer-events-none absolute rounded border px-3 py-1.5 text-[11px]">
										{tr('Click Run AI Preview')}
									</div>
								)}

								{busy && (
									<div className="bg-panel/90 border-border-subtle absolute right-2 bottom-2 flex items-center gap-1.5 rounded border px-2 py-1 text-[10.5px]">
										<Loader2 className="text-accent h-3.5 w-3.5 animate-spin" aria-hidden="true" />
										<span>{tr('Tracing…')}</span>
									</div>
								)}
							</div>

							{/* Illustrator-style Bottom Telemetry Bar */}
							<div className="bg-well border-border-subtle flex items-center justify-between gap-2 rounded border px-2.5 py-1 text-[10.5px]">
								{error ? (
									<span className="text-danger truncate">{error}</span>
								) : vectorStats ? (
									<div className="font-mono-num text-ink-muted flex items-center gap-3">
										<span>
											{tr('Paths')} <strong className="text-ink">{vectorStats.paths}</strong>
										</span>
										<span>
											{tr('Anchors')} <strong className="text-ink">{vectorStats.anchors}</strong>
										</span>
										<span>
											{tr('Colors')} <strong className="text-ink">{vectorStats.colors}</strong>
										</span>
									</div>
								) : (
									<span className="text-ink-muted truncate">
										{preview?.summary ?? `${layer.width}×${layer.height} px`}
									</span>
								)}
								<span className="text-ink-faint font-mono-num shrink-0 text-[10px]">
									{isAiVectorize ? tr('NB3 API') : tr('$0 Local')}
								</span>
							</div>
						</div>

						{/* Right Column: Target Tabs + Illustrator Presets + Method & Params */}
						<div className="flex flex-col gap-2.5 text-[11px]">
							{/* Target Type Tabs */}
							<div
								className="ds-segmented w-full"
								role="tablist"
								aria-label={tr('Target layer type')}
							>
								{validTargets.map((tgt) => (
									<button
										key={tgt}
										type="button"
										role="tab"
										aria-selected={target === tgt}
										aria-pressed={target === tgt}
										onClick={() => {
											setTarget(tgt)
											if (
												tgt !== 'vector' &&
												(viewMode === 'outlines' || viewMode === 'result-outlines')
											) {
												setViewMode('result')
											}
										}}
										className="ds-segmented-btn h-7 flex-1 px-1.5 text-[10.5px]"
									>
										{TARGET_LABEL[tgt]}
									</button>
								))}
							</div>

							{/* ILLUSTRATOR IMAGE TRACE CONTROLS */}
							{target === 'vector' && (
								<div className="space-y-2.5">
									{!isDirectVectorSource && (
										<>
											{/* 1-Click Illustrator Trace Presets */}
											<div className="space-y-1">
												<span className="text-ink-faint block text-[9.5px] font-semibold tracking-wide uppercase">
													{tr('Presets')}
												</span>
												<div className="grid grid-cols-4 gap-1">
													{VECTOR_TRACE_PRESETS.map((p) => (
														<button
															key={p.id}
															type="button"
															aria-pressed={activePresetId === p.id}
															onClick={() => applyPreset(p)}
															className={`flex h-6 items-center justify-center gap-1 rounded border px-1 text-[10px] ${
																activePresetId === p.id
																	? 'bg-accent-soft text-accent border-transparent font-medium'
																	: 'border-border-subtle bg-surface hover:bg-hover text-ink-muted'
															}`}
														>
															{p.id === 'ai-clean' && (
																<Sparkles className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
															)}
															<span className="truncate">{p.label}</span>
														</button>
													))}
												</div>
											</div>

											{/* Color / Detection Mode */}
											<div className="flex items-center justify-between gap-2">
												<span className="text-ink-muted shrink-0">{tr('Mode')}</span>
												<div
													className="ds-segmented flex-1"
													role="group"
													aria-label={tr('Trace color mode')}
												>
													{(
														[
															['color', 'Color', 'multicolor'],
															['grayscale', 'Gray', 'multicolor'],
															['bw', 'B&W', 'silhouette'],
															['alpha', 'Alpha', 'silhouette']
														] as const
													).map(([cm, lbl, meth]) => {
														const active = !isAiVectorize && traceColorMode === cm
														return (
															<button
																key={cm}
																type="button"
																aria-pressed={active}
																onClick={() => {
																	setActivePresetId('')
																	setVectorMethod(meth)
																	setTraceColorMode(cm)
																}}
																className="ds-segmented-btn h-6 flex-1 px-1 text-[10px]"
															>
																{lbl}
															</button>
														)
													})}
												</div>
											</div>

											{/* Primary Mode Slider (Colors / Shades / Threshold) */}
											{traceColorMode === 'color' ||
											traceColorMode === 'grayscale' ||
											isAiVectorize ? (
												<StudioSlider
													label={traceColorMode === 'grayscale' ? 'Shades' : 'Colors'}
													value={colorCount}
													defaultValue={6}
													min={2}
													max={traceColorMode === 'grayscale' ? 12 : 16}
													step={1}
													decimals={0}
													onChange={(v) => {
														setActivePresetId('')
														setColorCount(v)
													}}
													labelClassName="text-ink-muted w-20 shrink-0"
													readoutClassName="font-mono-num w-10 shrink-0 text-right"
												/>
											) : (
												<StudioSlider
													label="Threshold"
													value={threshold}
													defaultValue={128}
													min={8}
													max={248}
													step={1}
													decimals={0}
													onChange={(v) => {
														setActivePresetId('')
														setThreshold(v)
													}}
													labelClassName="text-ink-muted w-20 shrink-0"
													readoutClassName="font-mono-num w-10 shrink-0 text-right"
												/>
											)}
										</>
									)}

									{/* Curve Fitting Sliders (Paths, Corners, Noise) */}
									{typeInfo.subtype !== 'shape' &&
										typeInfo.subtype !== 'procedural' &&
										typeInfo.subtype !== 'svg' && (
											<div className="border-border-subtle space-y-2 border-t pt-2">
												<StudioSlider
													label="Paths Fit"
													value={pathFit}
													defaultValue={62}
													min={0}
													max={100}
													step={2}
													decimals={0}
													unit="%"
													onChange={(v) => {
														setActivePresetId('')
														setPathFit(v)
													}}
													labelClassName="text-ink-muted w-20 shrink-0"
													readoutClassName="font-mono-num w-10 shrink-0 text-right"
												/>
												<StudioSlider
													label="Corners"
													value={cornerAngleDeg}
													defaultValue={115}
													min={60}
													max={160}
													step={1}
													decimals={0}
													unit="°"
													onChange={(v) => {
														setActivePresetId('')
														setCornerAngleDeg(v)
													}}
													labelClassName="text-ink-muted w-20 shrink-0"
													readoutClassName="font-mono-num w-10 shrink-0 text-right"
												/>
												<StudioSlider
													label="Noise"
													value={minAreaPx}
													defaultValue={20}
													min={2}
													max={200}
													step={2}
													decimals={0}
													unit="px"
													onChange={(v) => {
														setActivePresetId('')
														setMinAreaPx(v)
													}}
													labelClassName="text-ink-muted w-20 shrink-0"
													readoutClassName="font-mono-num w-10 shrink-0 text-right"
												/>
											</div>
										)}

									{/* Create: Fills / Strokes / Ignore White / Invert */}
									{typeInfo.subtype !== 'shape' && (
										<div className="border-border-subtle flex flex-wrap items-center gap-3 border-t pt-2 text-[10.5px]">
											<label
												htmlFor="convert-vec-fills"
												className="flex cursor-pointer items-center gap-1.5"
											>
												<input
													id="convert-vec-fills"
													name="convertVecFills"
													type="checkbox"
													checked={fillsEnabled}
													onChange={(e) => {
														const next = e.target.checked
														setFillsEnabled(next)
														if (!next && !strokesEnabled) setStrokesEnabled(true)
													}}
													className="accent-accent"
												/>
												<span>{tr('Fills')}</span>
											</label>
											<label
												htmlFor="convert-vec-strokes"
												className="flex cursor-pointer items-center gap-1.5"
											>
												<input
													id="convert-vec-strokes"
													name="convertVecStrokes"
													type="checkbox"
													checked={strokesEnabled}
													onChange={(e) => {
														const next = e.target.checked
														setStrokesEnabled(next)
														if (!next && !fillsEnabled) setFillsEnabled(true)
													}}
													className="accent-accent"
												/>
												<span>{tr('Strokes')}</span>
											</label>
											{!isDirectVectorSource && (
												<label
													htmlFor="convert-vec-ignore-white"
													title={tr('Skip near-white background pixels')}
													className="flex cursor-pointer items-center gap-1.5"
												>
													<input
														id="convert-vec-ignore-white"
														name="convertVecIgnoreWhite"
														type="checkbox"
														checked={ignoreWhite}
														onChange={(e) => {
															setActivePresetId('')
															setIgnoreWhite(e.target.checked)
														}}
														className="accent-accent"
													/>
													<span>{tr('Ignore White')}</span>
												</label>
											)}
											{!isDirectVectorSource && traceColorMode === 'bw' && (
												<label
													htmlFor="convert-vec-invert"
													className="flex cursor-pointer items-center gap-1.5"
												>
													<input
														id="convert-vec-invert"
														name="convertVecInvert"
														type="checkbox"
														checked={invertThreshold}
														onChange={(e) => setInvertThreshold(e.target.checked)}
														className="accent-accent"
													/>
													<span>{tr('Invert')}</span>
												</label>
											)}
										</div>
									)}

									{isAiVectorize && (
										<button
											type="button"
											disabled={busy || !hasApiKey}
											onClick={() => void runPreview()}
											className="ds-btn ds-btn-secondary w-full justify-center gap-1.5 py-1.5 text-[11px] disabled:opacity-45"
										>
											<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
											<span>
												{hasApiKey ? tr('Run AI Vectorize Preview') : tr('Set API Key in Settings')}
											</span>
										</button>
									)}
								</div>
							)}

							{/* RASTERIZE CONTROLS */}
							{target === 'raster' && (
								<div className="space-y-2.5">
									<div className="flex items-center justify-between gap-2">
										<span className="text-ink-muted">{tr('Resolution Scale')}</span>
										<div className="ds-segmented">
											{([1, 2, 4] as const).map((sc) => (
												<button
													key={sc}
													type="button"
													aria-pressed={rasterScale === sc}
													onClick={() => setRasterScale(sc)}
													className="ds-segmented-btn px-2.5 text-[10.5px]"
												>
													{sc}×
												</button>
											))}
										</div>
									</div>
									<label
										htmlFor="convert-raster-bake-adj"
										className="flex cursor-pointer items-center justify-between"
									>
										<span className="text-ink-muted">{tr('Bake Exposure / Contrast / Sat')}</span>
										<input
											id="convert-raster-bake-adj"
											name="convertRasterBakeAdj"
											type="checkbox"
											checked={bakeAdjustments}
											onChange={(e) => setBakeAdjustments(e.target.checked)}
											className="accent-accent"
										/>
									</label>
								</div>
							)}

							{/* PIXEL-ART QUANTIZE CONTROLS */}
							{target === 'pixel-art' && (
								<div className="space-y-2">
									<StudioSlider
										label="Pixel Size"
										value={pixelSize}
										defaultValue={8}
										min={2}
										max={32}
										step={1}
										decimals={0}
										unit="px"
										onChange={setPixelSize}
										labelClassName="text-ink-muted w-20 shrink-0"
										readoutClassName="font-mono-num w-10 shrink-0 text-right"
									/>
									<div className="flex items-center justify-between gap-2">
										<label htmlFor="convert-pixel-palette" className="text-ink-muted">
											{tr('Palette')}
										</label>
										<select
											id="convert-pixel-palette"
											name="convertPixelPalette"
											value={paletteId}
											onChange={(e) => setPaletteId(e.target.value as PixelQuantizePaletteId)}
											className="bg-well border-border-subtle h-6 rounded border px-1.5 text-[10.5px]"
										>
											<option value="adaptive">{tr('Adaptive (K-Means)')}</option>
											{Object.entries(PIXEL_QUANTIZE_PALETTES).map(([id, p]) => (
												<option key={id} value={id}>
													{p.label}
												</option>
											))}
										</select>
									</div>
									{paletteId === 'adaptive' && (
										<StudioSlider
											label="Colors"
											value={paletteColors}
											defaultValue={16}
											min={2}
											max={32}
											step={1}
											decimals={0}
											onChange={setPaletteColors}
											labelClassName="text-ink-muted w-20 shrink-0"
											readoutClassName="font-mono-num w-10 shrink-0 text-right"
										/>
									)}
									<div className="flex items-center justify-between gap-2">
										<span className="text-ink-muted">{tr('Dither')}</span>
										<div className="ds-segmented">
											{(
												[
													['none', 'None'],
													['bayer4', 'Bayer'],
													['floyd-steinberg', 'Floyd']
												] as const
											).map(([id, lbl]) => (
												<button
													key={id}
													type="button"
													aria-pressed={ditherMode === id}
													onClick={() => setDitherMode(id)}
													className="ds-segmented-btn px-2 text-[10px]"
												>
													{lbl}
												</button>
											))}
										</div>
									</div>
								</div>
							)}

							{/* PATTERN TILE CONTROLS */}
							{target === 'pattern' && (
								<div className="space-y-2">
									<StudioSlider
										label="Tile Scale"
										value={patternScale}
										defaultValue={0.35}
										min={0.1}
										max={1.5}
										step={0.05}
										displayScale={100}
										decimals={0}
										unit="%"
										onChange={setPatternScale}
										labelClassName="text-ink-muted w-20 shrink-0"
										readoutClassName="font-mono-num w-10 shrink-0 text-right"
									/>
								</div>
							)}

							{/* Output Mode: Replace | Keep Original | Smart Container */}
							<div className="border-border-subtle mt-auto flex items-center justify-between gap-2 border-t pt-2.5">
								<span className="text-ink-muted">{tr('Output')}</span>
								<div
									className="ds-segmented"
									role="group"
									aria-label={tr('Conversion output mode')}
								>
									<button
										type="button"
										aria-pressed={outputMode === 'replace'}
										onClick={() => setOutputMode('replace')}
										className="ds-segmented-btn px-2 text-[10.5px]"
									>
										{tr('Replace')}
									</button>
									<button
										type="button"
										aria-pressed={outputMode === 'duplicate'}
										onClick={() => setOutputMode('duplicate')}
										className="ds-segmented-btn px-2 text-[10.5px]"
									>
										{tr('Duplicate')}
									</button>
									<button
										type="button"
										aria-pressed={outputMode === 'smart'}
										title={tr('Keep original layer inside a reusable Smart Container')}
										onClick={() => setOutputMode('smart')}
										className="ds-segmented-btn px-2 text-[10.5px]"
									>
										{tr('Smart')}
									</button>
								</div>
							</div>
						</div>
					</div>

					{/* Footer */}
					<div className="border-border-subtle flex items-center justify-end gap-2 border-t px-3.5 py-2.5">
						<button
							type="button"
							onClick={closeConvertLayerDialog}
							className="border-border-subtle hover:bg-hover h-7 rounded border px-3 text-[11px]"
						>
							{tr('Cancel')}
						</button>
						<button
							type="button"
							disabled={busy || (isAiVectorize && !hasApiKey && !preview)}
							onClick={() => void handleApply()}
							className="ds-btn-primary h-7 rounded px-3.5 text-[11px] font-medium disabled:opacity-45"
						>
							{busy
								? tr('Tracing…')
								: target === 'vector' && !isDirectVectorSource
									? tr('Expand to Vector')
									: tr('Apply Conversion')}
						</button>
					</div>
				</>
			)}
		</dialog>
	)
}
