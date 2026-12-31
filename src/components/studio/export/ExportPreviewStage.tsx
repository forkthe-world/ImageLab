// Export Studio Interactive Preview Stage (M1)
// --------------------------------------------
// Description: Zoomable, pannable live preview canvas with Original-vs-Export split wipe,
// multi-page pager (`< P1/N >`), 1-click Copy PNG to Clipboard, backdrop switcher, live
// dimension/size readout bar, and clean overlay slot for M2 Print Marks & M4 Animation.

import { Check, ChevronLeft, ChevronRight, Columns2, Copy } from 'lucide-react'
import {
	useEffect,
	useMemo,
	useRef,
	useState,
	type PointerEvent as ReactPointerEvent,
	type ReactNode
} from 'react'
import type { ExportTarget } from '../../../lib/exportPresets'
import {
	formatByteSize,
	formatSavingsDelta,
	type ExportImageFormat,
	type ExportResampleMode
} from '../../../lib/exportUtils'
import { useT, useTr } from '../../../lib/i18n'

type PreviewBackdrop = 'checker' | 'light' | 'dark'
type ZoomPreset = 'fit' | 0.5 | 1 | 2 | 4

export interface ExportPreviewStageProps {
	open: boolean
	target: ExportTarget
	isRaster: boolean
	rasterFormat: ExportImageFormat
	formatBadge: string
	quality: number
	dpi: number
	resampleMode: ExportResampleMode
	isMultiPage: boolean
	pageCount: number
	previewPageIndex: number
	onChangePreviewPage: (nextIndex: number) => void
	stageImageDims: { width: number; height: number }
	displayPreviewUrl: string | null
	compareLeftUrl: string | null
	compressedPreviewUrl: string | null
	previewBytes: number | null
	baselinePngBytes: number | null
	previewLoading: boolean
	splitCompare: boolean
	onToggleSplitCompare: () => void
	canvasBgColor?: string
	layeredMetaText?: string | null
	canCopyClipboard: boolean
	copiedFeedback: boolean
	onCopyToClipboard: () => void
	/** Extension slot for M2 Print Marks overlay and M4 Animation playback controls. */
	stageOverlay?: ReactNode
}

export function ExportPreviewStage({
	open,
	target,
	isRaster,
	rasterFormat,
	formatBadge,
	quality,
	dpi,
	resampleMode,
	isMultiPage,
	pageCount,
	previewPageIndex,
	onChangePreviewPage,
	stageImageDims,
	displayPreviewUrl,
	compareLeftUrl,
	compressedPreviewUrl,
	previewBytes,
	baselinePngBytes,
	previewLoading,
	splitCompare,
	onToggleSplitCompare,
	canvasBgColor,
	layeredMetaText,
	canCopyClipboard,
	copiedFeedback,
	onCopyToClipboard,
	stageOverlay
}: ExportPreviewStageProps) {
	const tr = useTr()
	const t = useT()
	const [backdrop, setBackdrop] = useState<PreviewBackdrop>('checker')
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

	useEffect(() => {
		if (!open) return
		setZoomMode('fit')
		setCustomZoom(null)
		setPan({ x: 0, y: 0 })
	}, [open])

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

	const imgDispW = Math.max(1, stageImageDims.width * effectiveScale)
	const imgLeftInStage = stageSize.width * 0.5 + pan.x - imgDispW * 0.5
	const splitXInStage = splitRatio * stageSize.width
	const imgSplitPct = Math.max(
		0,
		Math.min(100, ((splitXInStage - imgLeftInStage) / imgDispW) * 100)
	)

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

	const stageBackdropClass =
		backdrop === 'checker' ? 'checker-bg' : backdrop === 'light' ? 'bg-[#f4efe8]' : 'bg-[#17120e]'
	const showSplit = isRaster && splitCompare && Boolean(compareLeftUrl && compressedPreviewUrl)
	const savingsLabel =
		isRaster && previewBytes !== null && rasterFormat !== 'image/png'
			? formatSavingsDelta(previewBytes, baselinePngBytes)
			: null
	const physicalWIn = dpi > 0 ? (stageImageDims.width / dpi).toFixed(2) : null
	const physicalHIn = dpi > 0 ? (stageImageDims.height / dpi).toFixed(2) : null

	return (
		<div className="bg-well flex min-h-0 flex-col overflow-hidden">
			{/* Preview Controls Toolbar */}
			<div className="bg-surface border-border-subtle flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px]">
				<div className="flex items-center gap-1.5">
					{isMultiPage && (
						<div
							role="group"
							aria-label={tr('Preview page')}
							className="border-border-subtle bg-panel flex h-6 items-center gap-0.5 rounded border px-1"
						>
							<button
								type="button"
								aria-label={tr('Previous preview page')}
								disabled={previewPageIndex <= 0}
								onClick={() => onChangePreviewPage(Math.max(0, previewPageIndex - 1))}
								className="hover:bg-hover rounded p-0.5 disabled:opacity-35"
							>
								<ChevronLeft className="h-3 w-3" aria-hidden="true" />
							</button>
							<span className="font-mono-num px-1 text-[10.5px] font-medium">
								P{previewPageIndex + 1}/{pageCount}
							</span>
							<button
								type="button"
								aria-label={tr('Next preview page')}
								disabled={previewPageIndex >= pageCount - 1}
								onClick={() => onChangePreviewPage(Math.min(pageCount - 1, previewPageIndex + 1))}
								className="hover:bg-hover rounded p-0.5 disabled:opacity-35"
							>
								<ChevronRight className="h-3 w-3" aria-hidden="true" />
							</button>
						</div>
					)}

					<div role="group" aria-label={tr('Preview Zoom')} className="ds-segmented">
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

				<div className="flex items-center gap-1.5">
					<button
						type="button"
						disabled={!canCopyClipboard}
						onClick={onCopyToClipboard}
						data-export-copy-clipboard
						title={tr('Copy rendered PNG to clipboard')}
						className={`flex h-6 items-center gap-1 rounded border px-2 text-[10.5px] font-medium transition-colors disabled:opacity-40 ${
							copiedFeedback
								? 'border-emerald/50 bg-emerald/10 text-emerald'
								: 'border-border-subtle bg-panel text-ink-muted hover:bg-hover hover:text-ink'
						}`}
					>
						{copiedFeedback ? (
							<Check className="h-3 w-3" aria-hidden="true" />
						) : (
							<Copy className="h-3 w-3" aria-hidden="true" />
						)}
						<span>{copiedFeedback ? t('exportCopied') : t('exportCopy')}</span>
					</button>

					{isRaster && (
						<button
							type="button"
							aria-pressed={splitCompare}
							onClick={onToggleSplitCompare}
							title={tr('Compare lossless original vs compressed output')}
							className={`flex h-6 items-center gap-1 rounded border px-2 text-[10.5px] font-medium transition-colors ${
								splitCompare
									? 'bg-accent-soft text-accent border-transparent'
									: 'border-border-subtle bg-panel text-ink-muted hover:bg-hover'
							}`}
						>
							<Columns2 className="h-3 w-3" aria-hidden="true" />
							<span>{t('exportCompare')}</span>
						</button>
					)}

					<div role="group" aria-label={tr('Preview Backdrop')} className="ds-segmented">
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
							backgroundColor: canvasBgColor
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
								src={compressedPreviewUrl!}
								alt={tr('Compressed Export Preview')}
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

				{stageOverlay}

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
							aria-label={tr('Drag to compare Original vs Export')}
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
				{layeredMetaText && (target === 'psd' || target === 'imagelab') && (
					<div className="bg-surface/92 border-border-subtle text-ink-muted pointer-events-none absolute right-2.5 bottom-2.5 left-2.5 flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[10.5px] backdrop-blur-xs">
						<span className="text-ink font-semibold">{target === 'psd' ? 'PSD' : tr('.ilb')}</span>
						<span className="font-mono-num">{layeredMetaText}</span>
					</div>
				)}
			</div>

			{/* Bottom Live Readout Bar */}
			<div className="bg-surface border-border-subtle flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-[11px]">
				<div className="font-mono-num flex items-center gap-2">
					<span className="text-ink font-semibold" data-export-dims-readout>
						{stageImageDims.width} × {stageImageDims.height} px
					</span>
					{physicalWIn && physicalHIn && (
						<span className="text-ink-muted hidden sm:inline">
							({physicalWIn} × {physicalHIn} {tr('in @')} {dpi} {tr('DPI)')}
						</span>
					)}
				</div>
				<div className="font-mono-num flex items-center gap-2">
					<span className="bg-panel border-border-subtle rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase">
						{formatBadge}
					</span>
					{isRaster && (
						<>
							<span className="text-accent font-semibold" data-export-size-readout>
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
	)
}
