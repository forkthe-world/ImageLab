// Native Crop & Resize <dialog>
// ------------------------------
// Description: Non-destructive canvas crop (aspect presets + tight trim) and proportional canvas resize.

import { Crop, Maximize, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { computeVisibleLayersBounds } from '../../lib/canvasCrop'
import { useT } from '../../lib/i18n'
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

export function CropResizeDialog() {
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
	const [cropX, setCropX] = useState(0)
	const [cropY, setCropY] = useState(0)
	const [cropW, setCropW] = useState(activeDoc.width)
	const [cropH, setCropH] = useState(activeDoc.height)
	const [resW, setResW] = useState(activeDoc.width)
	const [resH, setResH] = useState(activeDoc.height)
	const [lockAspect, setLockAspect] = useState(true)

	useEffect(() => {
		if (!open) return
		setCropX(0)
		setCropY(0)
		setCropW(activeDoc.width)
		setCropH(activeDoc.height)
		setResW(activeDoc.width)
		setResH(activeDoc.height)
	}, [open, activeDoc.id, activeDoc.width, activeDoc.height])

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
		setCropW(Math.max(64, nextW))
		setCropH(Math.max(64, nextH))
		setCropX(Math.round((activeDoc.width - nextW) * 0.5))
		setCropY(Math.round((activeDoc.height - nextH) * 0.5))
	}

	const handleTrimToVisible = () => {
		const bounds = computeVisibleLayersBounds(activeDoc.layers)
		if (!bounds) return
		setCropX(bounds.x)
		setCropY(bounds.y)
		setCropW(bounds.width)
		setCropH(bounds.height)
	}

	const handleResizeWChange = (val: number) => {
		const w = Math.max(64, Math.min(16384, val || 64))
		setResW(w)
		if (lockAspect && activeDoc.width > 0) {
			setResH(Math.max(64, Math.min(16384, Math.round((w * activeDoc.height) / activeDoc.width))))
		}
	}

	const handleResizeHChange = (val: number) => {
		const h = Math.max(64, Math.min(16384, val || 64))
		setResH(h)
		if (lockAspect && activeDoc.height > 0) {
			setResW(Math.max(64, Math.min(16384, Math.round((h * activeDoc.width) / activeDoc.height))))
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
			className="w-[440px]"
		>
			<div className="border-border-subtle flex items-center justify-between border-b px-4 py-3">
				<h1 id="crop-resize-title" className="font-heading text-base">
					{t('cropResizeTitle')}
				</h1>
				<button
					type="button"
					aria-label={t('close')}
					onClick={() => dialogRef.current?.close()}
					className="hover:bg-hover rounded p-1"
				>
					<X className="h-4 w-4" aria-hidden="true" />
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
						<div className="flex items-center gap-4">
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
								<button
									type="button"
									onClick={handleTrimToVisible}
									className="ds-btn ds-btn-secondary w-full text-[11px]"
								>
									{t('trimToLayers')}
								</button>
							</div>
						</div>

						<div className="grid grid-cols-4 gap-2">
							<label className="space-y-1">
								<span className="text-ink-muted block text-[10px]">X (px)</span>
								<input
									type="number"
									value={cropX}
									onChange={(e) => setCropX(Number(e.target.value))}
									className="bg-surface border-border-strong font-mono-num w-full rounded border px-2 py-1"
								/>
							</label>
							<label className="space-y-1">
								<span className="text-ink-muted block text-[10px]">Y (px)</span>
								<input
									type="number"
									value={cropY}
									onChange={(e) => setCropY(Number(e.target.value))}
									className="bg-surface border-border-strong font-mono-num w-full rounded border px-2 py-1"
								/>
							</label>
							<label className="space-y-1">
								<span className="text-ink-muted block text-[10px]">W (px)</span>
								<input
									type="number"
									min={64}
									max={16384}
									value={cropW}
									onChange={(e) => setCropW(Math.max(64, Number(e.target.value)))}
									className="bg-surface border-border-strong font-mono-num w-full rounded border px-2 py-1"
								/>
							</label>
							<label className="space-y-1">
								<span className="text-ink-muted block text-[10px]">H (px)</span>
								<input
									type="number"
									min={64}
									max={16384}
									value={cropH}
									onChange={(e) => setCropH(Math.max(64, Number(e.target.value)))}
									className="bg-surface border-border-strong font-mono-num w-full rounded border px-2 py-1"
								/>
							</label>
						</div>

						<div className="flex justify-end gap-2 pt-1">
							<button
								type="button"
								onClick={() => dialogRef.current?.close()}
								className="ds-btn ds-btn-secondary"
							>
								{t('cancel')}
							</button>
							<button
								type="button"
								onClick={() => {
									cropDocumentCanvas({ x: cropX, y: cropY, width: cropW, height: cropH })
									requestFitView()
									dialogRef.current?.close()
								}}
								className="ds-btn ds-btn-primary"
							>
								{t('applyCrop')}
							</button>
						</div>
					</>
				) : (
					<>
						<div className="grid grid-cols-2 gap-3">
							<label className="space-y-1">
								<span className="text-ink-muted block font-medium">Width (px)</span>
								<input
									type="number"
									min={64}
									max={16384}
									value={resW}
									onChange={(e) => handleResizeWChange(Number(e.target.value))}
									className="bg-surface border-border-strong font-mono-num w-full rounded border px-2 py-1.5"
								/>
							</label>
							<label className="space-y-1">
								<span className="text-ink-muted block font-medium">Height (px)</span>
								<input
									type="number"
									min={64}
									max={16384}
									value={resH}
									onChange={(e) => handleResizeHChange(Number(e.target.value))}
									className="bg-surface border-border-strong font-mono-num w-full rounded border px-2 py-1.5"
								/>
							</label>
						</div>

						<div className="flex items-center justify-between">
							<label className="flex items-center gap-2">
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
											setResW(Math.max(64, Math.min(16384, Math.round(activeDoc.width * mult))))
											setResH(Math.max(64, Math.min(16384, Math.round(activeDoc.height * mult))))
										}}
										className="bg-surface border-border-subtle hover:bg-hover font-mono-num rounded border px-2 py-0.5 text-[10px]"
									>
										{mult}×
									</button>
								))}
							</div>
						</div>

						<div className="flex justify-end gap-2 pt-1">
							<button
								type="button"
								onClick={() => dialogRef.current?.close()}
								className="ds-btn ds-btn-secondary"
							>
								{t('cancel')}
							</button>
							<button
								type="button"
								onClick={() => {
									resizeDocumentCanvas(resW, resH)
									requestFitView()
									dialogRef.current?.close()
								}}
								className="ds-btn ds-btn-primary"
							>
								{t('applyResize')}
							</button>
						</div>
					</>
				)}
			</div>
		</dialog>
	)
}

