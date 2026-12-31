// Native Crop & Resize <dialog>
// ------------------------------
// Description: Non-destructive canvas crop (aspect presets + tight trim) and anchored canvas/image resize.

import { Crop, Maximize, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
	computeVisibleLayersBounds,
	resolveAnchorOffset,
	type CanvasAnchor
} from '../../lib/canvasCrop'
import { useT, useTr } from '../../lib/i18n'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { useNativeDialog } from './useNativeDialog'

const CROP_RATIOS: Array<{ id: string; ratio: number | null }> = [
	{ id: 'Free', ratio: null },
	{ id: '1:1', ratio: 1 },
	{ id: '16:9', ratio: 16 / 9 },
	{ id: '9:16', ratio: 9 / 16 },
	{ id: '4:5', ratio: 4 / 5 },
	{ id: '3:2', ratio: 3 / 2 },
	{ id: '4:3', ratio: 4 / 3 },
	{ id: '21:9', ratio: 21 / 9 }
]

const ANCHOR_CELLS: CanvasAnchor[] = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br']

function clampDim(raw: string, fallback: number): number {
	const n = Number(raw)
	if (!Number.isFinite(n)) return fallback
	return Math.max(64, Math.min(16384, Math.round(n)))
}

function parseIntOr(raw: string, fallback: number): number {
	const n = Number(raw)
	return Number.isFinite(n) ? Math.round(n) : fallback
}

function AnchorGrid({
	value,
	onChange,
	ariaLabel
}: {
	value: CanvasAnchor
	onChange: (a: CanvasAnchor) => void
	ariaLabel: string
}) {
	return (
		<div
			role="radiogroup"
			aria-label={ariaLabel}
			className="bg-well border-border-subtle grid h-[60px] w-[60px] shrink-0 grid-cols-3 gap-0.5 rounded border p-1"
		>
			{ANCHOR_CELLS.map((cell) => {
				const active = value === cell
				return (
					<button
						key={cell}
						type="button"
						role="radio"
						aria-checked={active}
						aria-label={`Anchor ${cell.toUpperCase()}`}
						onClick={() => onChange(cell)}
						className={`flex items-center justify-center rounded-sm transition-colors ${
							active ? 'bg-accent text-on-accent' : 'hover:bg-hover text-ink-faint'
						}`}
					>
						<span
							className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-white' : 'bg-current opacity-55'}`}
						/>
					</button>
				)
			})}
		</div>
	)
}

export function CropResizeDialog() {
	const tr = useTr()
	const t = useT()
	const open = useStudioStore((s) => s.cropDialogOpen)
	const setCropDialogOpen = useStudioStore((s) => s.setCropDialogOpen)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const cropDocumentCanvas = useStudioStore((s) => s.cropDocumentCanvas)
	const resizeDocumentCanvas = useStudioStore((s) => s.resizeDocumentCanvas)
	const requestFitView = useStudioStore((s) => s.requestFitView)

	const dialogRef = useRef<HTMLDialogElement>(null)
	useNativeDialog(dialogRef, open, () => setCropDialogOpen(false))

	const [tab, setTab] = useState<'crop' | 'resize'>('crop')
	const [cropXStr, setCropXStr] = useState('0')
	const [cropYStr, setCropYStr] = useState('0')
	const [cropWStr, setCropWStr] = useState(String(activeDoc.width))
	const [cropHStr, setCropHStr] = useState(String(activeDoc.height))
	const [resWStr, setResWStr] = useState(String(activeDoc.width))
	const [resHStr, setResHStr] = useState(String(activeDoc.height))
	const [anchor, setAnchor] = useState<CanvasAnchor>('mc')
	const [resizeMode, setResizeMode] = useState<'scale' | 'canvas'>('scale')
	const [lockAspect, setLockAspect] = useState(true)

	useEffect(() => {
		if (!open) return
		setCropXStr('0')
		setCropYStr('0')
		setCropWStr(String(activeDoc.width))
		setCropHStr(String(activeDoc.height))
		setResWStr(String(activeDoc.width))
		setResHStr(String(activeDoc.height))
	}, [open, activeDoc.id, activeDoc.width, activeDoc.height])

	const cropX = parseIntOr(cropXStr, 0)
	const cropY = parseIntOr(cropYStr, 0)
	const cropW = clampDim(cropWStr, activeDoc.width)
	const cropH = clampDim(cropHStr, activeDoc.height)
	const resW = clampDim(resWStr, activeDoc.width)
	const resH = clampDim(resHStr, activeDoc.height)

	const applyCropAnchor = (nextAnchor: CanvasAnchor) => {
		setAnchor(nextAnchor)
		const { ox, oy } = resolveAnchorOffset(
			activeDoc.width - cropW,
			activeDoc.height - cropH,
			nextAnchor
		)
		setCropXStr(String(ox))
		setCropYStr(String(oy))
	}

	const applyAspectPreset = (ratio: number | null) => {
		if (!ratio) return
		const maxW = activeDoc.width
		const maxH = activeDoc.height
		let nextW = maxW
		let nextH = Math.round(nextW / ratio)
		if (nextH > maxH) {
			nextH = maxH
			nextW = Math.round(nextH * ratio)
		}
		const w = Math.max(64, nextW)
		const h = Math.max(64, nextH)
		const { ox, oy } = resolveAnchorOffset(activeDoc.width - w, activeDoc.height - h, anchor)
		setCropWStr(String(w))
		setCropHStr(String(h))
		setCropXStr(String(ox))
		setCropYStr(String(oy))
	}

	const handleTrimToVisible = () => {
		const bounds = computeVisibleLayersBounds(activeDoc.layers)
		if (!bounds) return
		setCropXStr(String(bounds.x))
		setCropYStr(String(bounds.y))
		setCropWStr(String(bounds.width))
		setCropHStr(String(bounds.height))
	}

	const handleResizeWChange = (raw: string) => {
		setResWStr(raw)
		const n = Number(raw)
		if (lockAspect && Number.isFinite(n) && n >= 1 && activeDoc.width > 0) {
			const h = Math.max(64, Math.min(16384, Math.round((n * activeDoc.height) / activeDoc.width)))
			setResHStr(String(h))
		}
	}

	const handleResizeHChange = (raw: string) => {
		setResHStr(raw)
		const n = Number(raw)
		if (lockAspect && Number.isFinite(n) && n >= 1 && activeDoc.height > 0) {
			const w = Math.max(64, Math.min(16384, Math.round((n * activeDoc.width) / activeDoc.height)))
			setResWStr(String(w))
		}
	}

	// Rule-of-thirds visual proportion preview
	const previewBox = (() => {
		const minX = Math.min(0, cropX)
		const minY = Math.min(0, cropY)
		const maxX = Math.max(activeDoc.width, cropX + cropW)
		const maxY = Math.max(activeDoc.height, cropY + cropH)
		const span = Math.max(1, maxX - minX, maxY - minY)
		const scale = 120 / span
		return {
			docStyle: {
				left: `${(0 - minX) * scale}px`,
				top: `${(0 - minY) * scale}px`,
				width: `${activeDoc.width * scale}px`,
				height: `${activeDoc.height * scale}px`
			},
			cropStyle: {
				left: `${(cropX - minX) * scale}px`,
				top: `${(cropY - minY) * scale}px`,
				width: `${cropW * scale}px`,
				height: `${cropH * scale}px`
			}
		}
	})()

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="crop-resize-title"
			className="w-[460px]"
		>
			<div className="border-border-subtle flex items-center justify-between border-b px-4 py-2.5">
				<h1 id="crop-resize-title" className="text-[13.5px] font-semibold tracking-tight">
					{t('cropResizeTitle')}
				</h1>
				<button
					type="button"
					aria-label={t('close')}
					onClick={() => dialogRef.current?.close()}
					className="text-ink-muted hover:bg-hover hover:text-ink rounded p-1"
				>
					<X className="h-3.5 w-3.5" aria-hidden="true" />
				</button>
			</div>

			<div className="space-y-4 p-4 text-xs">
				<div className="ds-segmented w-full">
					<button
						type="button"
						aria-pressed={tab === 'crop'}
						onClick={() => setTab('crop')}
						className="ds-segmented-btn flex-1"
					>
						<Crop className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('cropTab')}</span>
					</button>
					<button
						type="button"
						aria-pressed={tab === 'resize'}
						onClick={() => setTab('resize')}
						className="ds-segmented-btn flex-1"
					>
						<Maximize className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('resizeTab')}</span>
					</button>
				</div>

				{tab === 'crop' ? (
					<>
						<div className="flex items-center gap-3">
							<div className="bg-well border-border-subtle relative h-[124px] w-[124px] shrink-0 overflow-hidden rounded border">
								<div
									style={previewBox.docStyle}
									className="border-border-strong bg-surface/60 absolute border"
								/>
								<div
									style={previewBox.cropStyle}
									className="border-accent bg-accent/15 absolute border-2"
								>
									<span className="bg-accent/35 absolute top-1/3 right-0 left-0 h-px" />
									<span className="bg-accent/35 absolute top-2/3 right-0 left-0 h-px" />
									<span className="bg-accent/35 absolute top-0 bottom-0 left-1/3 w-px" />
									<span className="bg-accent/35 absolute top-0 bottom-0 left-2/3 w-px" />
								</div>
							</div>
							<div className="flex-1 space-y-2">
								<div className="flex flex-wrap gap-1">
									{CROP_RATIOS.map((p) => (
										<button
											key={p.id}
											type="button"
											onClick={() => applyAspectPreset(p.ratio)}
											className="bg-surface border-border-subtle hover:bg-hover rounded border px-1.5 py-0.5 text-[10px]"
										>
											{p.id}
										</button>
									))}
								</div>
								<div className="flex items-center gap-2">
									<AnchorGrid
										value={anchor}
										onChange={applyCropAnchor}
										ariaLabel={t('anchorPointLabel')}
									/>
									<button
										type="button"
										onClick={handleTrimToVisible}
										className="ds-btn ds-btn-secondary h-7 flex-1 px-2.5 text-[11px]"
									>
										{t('trimToLayers')}
									</button>
								</div>
							</div>
						</div>

						<div className="grid grid-cols-4 gap-2">
							<label className="space-y-1">
								<span className="text-ink-muted block text-[10px]">{tr('X (px)')}</span>
								<input
									type="number"
									value={cropXStr}
									onChange={(e) => setCropXStr(e.target.value)}
									onBlur={() => setCropXStr(String(cropX))}
									className="bg-surface border-border-strong font-mono-num w-full rounded border px-2 py-1"
								/>
							</label>
							<label className="space-y-1">
								<span className="text-ink-muted block text-[10px]">{tr('Y (px)')}</span>
								<input
									type="number"
									value={cropYStr}
									onChange={(e) => setCropYStr(e.target.value)}
									onBlur={() => setCropYStr(String(cropY))}
									className="bg-surface border-border-strong font-mono-num w-full rounded border px-2 py-1"
								/>
							</label>
							<label className="space-y-1">
								<span className="text-ink-muted block text-[10px]">{tr('W (px)')}</span>
								<input
									type="number"
									min={64}
									max={16384}
									value={cropWStr}
									onChange={(e) => setCropWStr(e.target.value)}
									onBlur={() => setCropWStr(String(cropW))}
									className="bg-surface border-border-strong font-mono-num w-full rounded border px-2 py-1"
								/>
							</label>
							<label className="space-y-1">
								<span className="text-ink-muted block text-[10px]">{tr('H (px)')}</span>
								<input
									type="number"
									min={64}
									max={16384}
									value={cropHStr}
									onChange={(e) => setCropHStr(e.target.value)}
									onBlur={() => setCropHStr(String(cropH))}
									className="bg-surface border-border-strong font-mono-num w-full rounded border px-2 py-1"
								/>
							</label>
						</div>
					</>
				) : (
					<>
						<div className="flex items-center gap-3">
							<div className="grid flex-1 grid-cols-2 gap-3">
								<label className="space-y-1">
									<span className="text-ink-muted block font-medium">{t('cropWidthPx')}</span>
									<input
										type="number"
										min={64}
										max={16384}
										value={resWStr}
										onChange={(e) => handleResizeWChange(e.target.value)}
										onBlur={() => setResWStr(String(resW))}
										className="bg-surface border-border-strong font-mono-num w-full rounded border px-2 py-1.5"
									/>
								</label>
								<label className="space-y-1">
									<span className="text-ink-muted block font-medium">{t('cropHeightPx')}</span>
									<input
										type="number"
										min={64}
										max={16384}
										value={resHStr}
										onChange={(e) => handleResizeHChange(e.target.value)}
										onBlur={() => setResHStr(String(resH))}
										className="bg-surface border-border-strong font-mono-num w-full rounded border px-2 py-1.5"
									/>
								</label>
							</div>
							{resizeMode === 'canvas' && (
								<AnchorGrid value={anchor} onChange={setAnchor} ariaLabel={t('anchorPointLabel')} />
							)}
						</div>

						<div className="flex items-center justify-between gap-2">
							<div className="ds-segmented">
								<button
									type="button"
									aria-pressed={resizeMode === 'scale'}
									onClick={() => setResizeMode('scale')}
									className="ds-segmented-btn h-6 px-2 text-[10.5px]"
								>
									{t('resizeModeScale')}
								</button>
								<button
									type="button"
									aria-pressed={resizeMode === 'canvas'}
									onClick={() => setResizeMode('canvas')}
									className="ds-segmented-btn h-6 px-2 text-[10.5px]"
								>
									{t('resizeModeCanvas')}
								</button>
							</div>
							<label className="flex items-center gap-1.5">
								<input
									type="checkbox"
									checked={lockAspect}
									onChange={(e) => setLockAspect(e.target.checked)}
								/>
								<span>{t('keepAspect')}</span>
							</label>
							<div className="flex gap-1">
								{[0.5, 1, 2].map((mult) => (
									<button
										key={mult}
										type="button"
										onClick={() => {
											setResWStr(
												String(Math.max(64, Math.min(16384, Math.round(activeDoc.width * mult))))
											)
											setResHStr(
												String(Math.max(64, Math.min(16384, Math.round(activeDoc.height * mult))))
											)
										}}
										className="bg-surface border-border-subtle hover:bg-hover font-mono-num rounded border px-2 py-0.5 text-[10px]"
									>
										{mult}×
									</button>
								))}
							</div>
						</div>
					</>
				)}
			</div>

			<div className="border-border-subtle flex items-center justify-end gap-2 border-t px-4 py-2.5">
				<button
					type="button"
					onClick={() => dialogRef.current?.close()}
					className="ds-btn ds-btn-secondary h-7 px-3 text-[11.5px]"
				>
					{t('cancel')}
				</button>
				{tab === 'crop' ? (
					<button
						type="button"
						onClick={() => {
							cropDocumentCanvas({ x: cropX, y: cropY, width: cropW, height: cropH })
							requestFitView()
							dialogRef.current?.close()
						}}
						className="ds-btn ds-btn-primary h-7 px-3.5 text-[11.5px]"
					>
						{t('applyCrop')}
					</button>
				) : (
					<button
						type="button"
						onClick={() => {
							resizeDocumentCanvas(resW, resH, resizeMode === 'canvas' ? anchor : undefined)
							requestFitView()
							dialogRef.current?.close()
						}}
						className="ds-btn ds-btn-primary h-7 px-3.5 text-[11.5px]"
					>
						{t('applyResize')}
					</button>
				)}
			</div>
		</dialog>
	)
}
