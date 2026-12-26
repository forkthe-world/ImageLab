// Crop Canvas Tool Options
// ------------------------
// Description: Aspect ratio presets, W/H pixel inputs, Trim, Reset, Resize dialog, Cancel & Apply.

import { Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CROP_ASPECT_PRESETS, type CropAspectPreset } from '../../../lib/canvasCrop'
import { useT } from '../../../lib/i18n'
import { isCropExpandingCanvas } from '../../../lib/magicOps'
import { estimateRequestCost, formatUsd } from '../../../lib/pricing'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { getActiveCompositor } from '../Viewport'

export function CropOptions() {
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const settings = useStudioStore((s) => s.settings)
	const busyJob = useStudioStore((s) => s.busyJob)
	const cropRect = useStudioStore((s) => s.cropRect)
	const cropAspect = useStudioStore((s) => s.cropAspect)
	const setCropRect = useStudioStore((s) => s.setCropRect)
	const setCropAspect = useStudioStore((s) => s.setCropAspect)
	const applyActiveCrop = useStudioStore((s) => s.applyActiveCrop)
	const cancelActiveCrop = useStudioStore((s) => s.cancelActiveCrop)
	const trimCropToVisible = useStudioStore((s) => s.trimCropToVisible)
	const setCropDialogOpen = useStudioStore((s) => s.setCropDialogOpen)
	const runGenerativeExpand = useStudioStore((s) => s.runGenerativeExpand)

	const [cropDraftW, setCropDraftW] = useState('')
	const [cropDraftH, setCropDraftH] = useState('')
	const [expandHint, setExpandHint] = useState('')
	const isExpanding = isCropExpandingCanvas(activeDoc.width, activeDoc.height, cropRect)
	const expandEstCost = estimateRequestCost({
		resolution: settings.defaultResolution,
		layerCount: 1,
		effort: settings.defaultEffort,
		webSearch: false,
		promptChars: 340 + expandHint.length
	})
	const cropWidthVal = cropRect?.width ?? activeDoc.width
	const cropHeightVal = cropRect?.height ?? activeDoc.height

	useEffect(() => {
		setCropDraftW(String(Math.round(cropWidthVal)))
		setCropDraftH(String(Math.round(cropHeightVal)))
	}, [cropWidthVal, cropHeightVal])

	const commitCropDim = (axis: 'width' | 'height', raw: string, clampOnInvalid: boolean) => {
		const base = cropRect ?? { x: 0, y: 0, width: activeDoc.width, height: activeDoc.height }
		const parsed = Number.parseInt(raw, 10)
		if (!Number.isFinite(parsed)) {
			if (clampOnInvalid) {
				setCropDraftW(String(Math.round(base.width)))
				setCropDraftH(String(Math.round(base.height)))
			}
			return
		}
		if (!clampOnInvalid && (parsed < 64 || parsed > 16384)) return
		const clamped = Math.max(64, Math.min(16384, parsed))
		setCropRect({ ...base, [axis]: clamped })
		if (clampOnInvalid) {
			if (axis === 'width') setCropDraftW(String(clamped))
			else setCropDraftH(String(clamped))
		}
	}

	return (
		<div className="flex items-center gap-1.5">
			<label className="flex items-center gap-1">
				<span className="text-ink-muted text-[11px]">Ratio</span>
				<select
					value={cropAspect}
					aria-label="Crop aspect ratio"
					onChange={(e) => setCropAspect(e.target.value as CropAspectPreset)}
					className="bg-well border-border-subtle h-6 rounded border px-1.5 text-[11px]"
				>
					{CROP_ASPECT_PRESETS.map((p) => (
						<option key={p.id} value={p.id}>
							{p.label}
						</option>
					))}
				</select>
			</label>
			<label className="flex items-center gap-1">
				<span className="text-ink-muted text-[11px]">W</span>
				<input
					type="number"
					min={64}
					max={16384}
					aria-label="Crop width in pixels"
					value={cropDraftW}
					onChange={(e) => {
						setCropDraftW(e.target.value)
						commitCropDim('width', e.target.value, false)
					}}
					onBlur={() => commitCropDim('width', cropDraftW, true)}
					onKeyDown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault()
							commitCropDim('width', cropDraftW, true)
						}
					}}
					className="bg-well border-border-subtle font-mono-num h-6 w-16 rounded border px-1.5 text-[11px]"
				/>
			</label>
			<label className="flex items-center gap-1">
				<span className="text-ink-muted text-[11px]">H</span>
				<input
					type="number"
					min={64}
					max={16384}
					aria-label="Crop height in pixels"
					value={cropDraftH}
					onChange={(e) => {
						setCropDraftH(e.target.value)
						commitCropDim('height', e.target.value, false)
					}}
					onBlur={() => commitCropDim('height', cropDraftH, true)}
					onKeyDown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault()
							commitCropDim('height', cropDraftH, true)
						}
					}}
					className="bg-well border-border-subtle font-mono-num h-6 w-16 rounded border px-1.5 text-[11px]"
				/>
			</label>
			<button
				type="button"
				onClick={trimCropToVisible}
				title="Fit crop frame tightly to visible layers"
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				Trim
			</button>
			<button
				type="button"
				onClick={() => {
					setCropRect({ x: 0, y: 0, width: activeDoc.width, height: activeDoc.height })
					setCropAspect('free')
				}}
				title="Reset crop frame to current canvas"
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				Reset
			</button>
			<button
				type="button"
				onClick={() => setCropDialogOpen(true)}
				title={t('cropResizeTitle')}
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				Resize…
			</button>
			<span
				role="separator"
				aria-orientation="vertical"
				className="bg-border-subtle mx-0.5 h-4 w-px shrink-0"
			/>
			<button
				type="button"
				onClick={cancelActiveCrop}
				title="Cancel crop (Esc)"
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				Cancel
			</button>
			<button
				type="button"
				onClick={applyActiveCrop}
				title="Apply non-destructive canvas crop (Enter)"
				className="ds-btn ds-btn-primary h-6 px-2.5 text-[11px] whitespace-nowrap"
			>
				Apply
			</button>
			{isExpanding && (
				<>
					<span
						role="separator"
						aria-orientation="vertical"
						className="bg-border-subtle mx-0.5 h-4 w-px shrink-0"
					/>
					<input
						type="text"
						value={expandHint}
						onChange={(e) => setExpandHint(e.target.value)}
						placeholder="Outpaint hint (optional)…"
						aria-label="Generative expand prompt hint"
						className="bg-well border-border-subtle h-6 w-36 rounded border px-2 text-[11px]"
					/>
					<button
						type="button"
						disabled={Boolean(busyJob)}
						onClick={() => void runGenerativeExpand(getActiveCompositor(), expandHint)}
						title={`Outpaint expanded border with NB3 (~${formatUsd(expandEstCost)} · byte-preserves original interior)`}
						className="bg-accent-soft border-transparent text-accent hover:bg-accent/20 flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-medium whitespace-nowrap disabled:opacity-45"
					>
						<Sparkles className="h-3 w-3" aria-hidden="true" />
						<span>Gen Expand · {formatUsd(expandEstCost)}</span>
					</button>
				</>
			)}
		</div>
	)
}
