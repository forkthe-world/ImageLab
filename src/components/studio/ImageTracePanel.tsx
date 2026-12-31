// Non-Blocking Floating Image Trace Panel (Live Preview + Centerline + Brand Kit Lock)
// ------------------------------------------------------------------------------------
// Description: Draggable Illustrator-style floating panel converting any raster layer into
// editable cubic Bézier VectorScene paths (Multi-Color, B&W Logo, Grayscale, or Zhang-Suen
// Centerline Stroke Tracing) with live preview and optional Brand Kit palette locking.

import { GripHorizontal, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { decodeDataUrlToRgba, type RgbaBuffer } from '../../lib/pixelPipeline'
import type { VectorTraceColorMode } from '../../lib/types'
import { serializeVectorSceneToSvg, type VectorScene } from '../../lib/vector'
import {
	traceCenterlinePaths,
	tracedRegionsToVectorScene,
	traceRgbaMulticolorToVectorRegions,
	type TracedVectorRegion
} from '../../lib/vectorTrace'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { StudioSlider } from './StudioSlider'
import { useTr } from '../../lib/i18n'

type TracePresetId = 'auto' | 'color-6' | 'color-3' | 'bw' | 'grayscale' | 'centerline'

const TRACE_PRESETS: ReadonlyArray<{ id: TracePresetId; label: string }> = [
	{ id: 'auto', label: 'Auto' },
	{ id: 'color-6', label: '6 Colors' },
	{ id: 'color-3', label: '3 Colors' },
	{ id: 'bw', label: 'B&W Logo' },
	{ id: 'grayscale', label: 'Grayscale' },
	{ id: 'centerline', label: 'Centerline' }
]

export function ImageTracePanel() {
	const tr = useTr()
	const open = useStudioStore((s) => s.imageTracePanelOpen)
	const setOpen = useStudioStore((s) => s.setImageTracePanelOpen)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const applyTracedVectorScene = useStudioStore((s) => s.applyTracedVectorScene)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const rasterSourceLayer =
		selectedLayer &&
		selectedLayer.srcDataUrl &&
		!selectedLayer.shapeSpec &&
		!selectedLayer.vectorScene
			? selectedLayer
			: activeDoc.layers.find((l) => l.visible && l.srcDataUrl && !l.shapeSpec && !l.vectorScene)

	const [preset, setPreset] = useState<TracePresetId>('color-6')
	const [colorCount, setColorCount] = useState(6)
	const [threshold, setThreshold] = useState(140)
	const [smoothness, setSmoothness] = useState(45)
	const [minAreaPx, setMinAreaPx] = useState(18)
	const [strokeWidth, setStrokeWidth] = useState(3)
	const [ignoreWhite, setIgnoreWhite] = useState(true)
	const [useBrandPalette, setUseBrandPalette] = useState(false)
	const [hideSource, setHideSource] = useState(false)
	const [rgbaBuf, setRgbaBuf] = useState<RgbaBuffer | null>(null)
	const [previewScene, setPreviewScene] = useState<VectorScene | null>(null)
	const [pos, setPos] = useState({ dx: 0, dy: 0 })
	const dragRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)

	const brandHexes = useMemo(
		() => activeDoc.brandKit.swatches.map((sw) => sw.hex).filter((h) => /^#[0-9a-f]{6}$/i.test(h)),
		[activeDoc.brandKit.swatches]
	)

	// Decode source raster once per selected layer
	useEffect(() => {
		if (!open || !rasterSourceLayer?.srcDataUrl) {
			setRgbaBuf(null)
			return
		}
		let cancelled = false
		void decodeDataUrlToRgba(rasterSourceLayer.srcDataUrl)
			.then((buf) => {
				if (!cancelled) setRgbaBuf(buf)
			})
			.catch(() => {
				if (!cancelled) setRgbaBuf(null)
			})
		return () => {
			cancelled = true
		}
	}, [open, rasterSourceLayer?.id, rasterSourceLayer?.srcDataUrl])

	// Live debounced vector trace preview
	useEffect(() => {
		if (!open || !rgbaBuf) {
			setPreviewScene(null)
			return
		}
		const timer = window.setTimeout(() => {
			const paletteColors = useBrandPalette && brandHexes.length > 0 ? brandHexes : undefined
			let regions: TracedVectorRegion[] = []
			if (preset === 'centerline') {
				regions = traceCenterlinePaths(rgbaBuf.data, rgbaBuf.width, rgbaBuf.height, {
					threshold,
					smoothness: smoothness / 100,
					centerlineStrokeWidth: strokeWidth,
					paletteColors
				})
			} else {
				const colorMode: VectorTraceColorMode =
					preset === 'bw'
						? 'bw'
						: preset === 'grayscale'
							? 'grayscale'
							: preset === 'auto'
								? 'auto'
								: 'color'
				regions = traceRgbaMulticolorToVectorRegions(rgbaBuf.data, rgbaBuf.width, rgbaBuf.height, {
					colorMode,
					colorCount,
					threshold,
					ignoreWhite,
					smoothness: smoothness / 100,
					minAreaPx,
					paletteColors
				})
			}
			setPreviewScene(
				regions.length > 0
					? tracedRegionsToVectorScene(regions, rgbaBuf.width, rgbaBuf.height)
					: null
			)
		}, 90)
		return () => window.clearTimeout(timer)
	}, [
		open,
		rgbaBuf,
		preset,
		colorCount,
		threshold,
		smoothness,
		minAreaPx,
		strokeWidth,
		ignoreWhite,
		useBrandPalette,
		brandHexes
	])

	const previewSvgUrl = useMemo(() => {
		if (!previewScene) return null
		const svg = serializeVectorSceneToSvg(previewScene)
		return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
	}, [previewScene])

	const pathCount = previewScene?.root.children.length ?? 0

	if (!open) return null

	const selectPreset = (next: TracePresetId) => {
		setPreset(next)
		if (next === 'color-6') setColorCount(6)
		else if (next === 'color-3') setColorCount(3)
	}

	const handleExpand = () => {
		if (!rasterSourceLayer || !previewScene) return
		applyTracedVectorScene(rasterSourceLayer.id, previewScene, { hideSource })
		setOpen(false)
	}

	return (
		<div
			role="region"
			aria-label={tr('Image Trace')}
			style={{ transform: `translate(${pos.dx}px, ${pos.dy}px)` }}
			className="floating-panel fixed top-24 right-[304px] z-40 flex w-[280px] flex-col overflow-hidden rounded-lg text-[11px] shadow-xl select-none"
		>
			<div
				onPointerDown={(e) => {
					if ((e.target as HTMLElement).closest('button')) return
					e.currentTarget.setPointerCapture(e.pointerId)
					dragRef.current = { sx: e.clientX, sy: e.clientY, ox: pos.dx, oy: pos.dy }
				}}
				onPointerMove={(e) => {
					if (!dragRef.current) return
					setPos({
						dx: dragRef.current.ox + (e.clientX - dragRef.current.sx),
						dy: dragRef.current.oy + (e.clientY - dragRef.current.sy)
					})
				}}
				onPointerUp={() => {
					dragRef.current = null
				}}
				className="ds-glass-header border-border-subtle flex cursor-grab items-center justify-between border-b px-2.5 py-1.5 active:cursor-grabbing"
			>
				<div className="flex items-center gap-1.5">
					<GripHorizontal className="text-ink-faint h-3.5 w-3.5" aria-hidden="true" />
					<span className="text-ink font-semibold">{tr('Image Trace')}</span>
				</div>
				<button
					type="button"
					aria-label={tr('Close Image Trace')}
					onClick={() => setOpen(false)}
					className="text-ink-muted hover:bg-hover hover:text-ink rounded p-0.5"
				>
					<X className="h-3.5 w-3.5" aria-hidden="true" />
				</button>
			</div>

			<div className="space-y-2 p-2.5">
				{/* Live SVG Preview Well */}
				<div className="bg-well border-border-subtle relative flex h-[126px] items-center justify-center overflow-hidden rounded border">
					{previewSvgUrl ? (
						<img
							src={previewSvgUrl}
							alt={tr('Traced vector preview')}
							className="max-h-full max-w-full object-contain"
						/>
					) : (
						<span className="text-ink-faint text-[10.5px]">
							{rasterSourceLayer ? tr('Tracing…') : tr('Select a raster layer')}
						</span>
					)}
					{pathCount > 0 && (
						<span className="bg-surface/90 border-border-subtle font-mono-num text-ink-muted absolute right-1.5 bottom-1.5 rounded border px-1.5 py-0.5 text-[9.5px]">
							{pathCount} path{pathCount === 1 ? '' : 's'}
						</span>
					)}
				</div>

				{/* Preset Grid */}
				<div className="grid grid-cols-3 gap-1" role="group" aria-label={tr('Trace preset')}>
					{TRACE_PRESETS.map((p) => (
						<button
							key={p.id}
							type="button"
							aria-pressed={preset === p.id}
							onClick={() => selectPreset(p.id)}
							className={`h-6 rounded border text-[10px] font-medium transition-colors ${
								preset === p.id
									? 'bg-accent-soft text-accent-ink border-transparent'
									: 'border-border-subtle bg-surface hover:bg-hover text-ink'
							}`}
						>
							{p.label}
						</button>
					))}
				</div>

				{/* Sliders */}
				{(preset === 'auto' ||
					preset === 'color-6' ||
					preset === 'color-3' ||
					preset === 'grayscale') && (
					<StudioSlider
						label="Colors"
						value={colorCount}
						defaultValue={6}
						min={2}
						max={16}
						step={1}
						decimals={0}
						labelClassName="text-ink-muted w-[68px] shrink-0"
						readoutClassName="font-mono-num w-8 shrink-0 text-right"
						onChange={setColorCount}
					/>
				)}
				{(preset === 'bw' || preset === 'centerline') && (
					<StudioSlider
						label="Threshold"
						value={threshold}
						defaultValue={140}
						min={20}
						max={240}
						step={2}
						decimals={0}
						labelClassName="text-ink-muted w-[68px] shrink-0"
						readoutClassName="font-mono-num w-8 shrink-0 text-right"
						onChange={setThreshold}
					/>
				)}
				{preset === 'centerline' && (
					<StudioSlider
						label="Stroke"
						value={strokeWidth}
						defaultValue={3}
						min={1}
						max={18}
						step={0.5}
						decimals={1}
						unit="px"
						labelClassName="text-ink-muted w-[68px] shrink-0"
						readoutClassName="font-mono-num w-10 shrink-0 text-right"
						onChange={setStrokeWidth}
					/>
				)}
				<StudioSlider
					label="Smooth"
					value={smoothness}
					defaultValue={45}
					min={5}
					max={95}
					step={1}
					decimals={0}
					unit="%"
					labelClassName="text-ink-muted w-[68px] shrink-0"
					readoutClassName="font-mono-num w-9 shrink-0 text-right"
					onChange={setSmoothness}
				/>
				{preset !== 'centerline' && (
					<StudioSlider
						label="Noise"
						value={minAreaPx}
						defaultValue={18}
						min={2}
						max={120}
						step={2}
						decimals={0}
						unit="px"
						labelClassName="text-ink-muted w-[68px] shrink-0"
						readoutClassName="font-mono-num w-9 shrink-0 text-right"
						onChange={setMinAreaPx}
					/>
				)}

				{/* Toggles */}
				<div className="border-border-subtle flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2 text-[10.5px]">
					{preset !== 'centerline' && (
						<label className="flex cursor-pointer items-center gap-1">
							<input
								type="checkbox"
								checked={ignoreWhite}
								onChange={(e) => setIgnoreWhite(e.target.checked)}
							/>
							<span>{tr('Ignore White')}</span>
						</label>
					)}
					{brandHexes.length > 0 && (
						<label className="flex cursor-pointer items-center gap-1">
							<input
								type="checkbox"
								checked={useBrandPalette}
								onChange={(e) => setUseBrandPalette(e.target.checked)}
							/>
							<span>{tr('Brand Palette')}</span>
						</label>
					)}
					<label className="flex cursor-pointer items-center gap-1">
						<input
							type="checkbox"
							checked={hideSource}
							onChange={(e) => setHideSource(e.target.checked)}
						/>
						<span>{tr('Hide Source')}</span>
					</label>
				</div>

				{/* Footer */}
				<div className="border-border-subtle flex items-center justify-end gap-1.5 border-t pt-2">
					<button
						type="button"
						onClick={() => setOpen(false)}
						className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[10.5px]"
					>
						{tr('Cancel')}
					</button>
					<button
						type="button"
						disabled={!previewScene || !rasterSourceLayer}
						onClick={handleExpand}
						className="ds-btn ds-btn-primary flex h-6 items-center gap-1 px-2.5 text-[10.5px] disabled:opacity-45"
					>
						<Sparkles className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Expand to Vector')}</span>
					</button>
				</div>
			</div>
		</div>
	)
}
