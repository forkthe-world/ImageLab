// Crop Canvas Tool Options
// ------------------------
// Description: Aspect ratio presets, W/H pixel inputs, Trim, Reset, Resize dialog, Cancel & Apply.

import { Sparkles, Wand2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CROP_ASPECT_PRESETS, type CropAspectPreset } from '../../../lib/canvasCrop'
import { DEFAULT_ADJUSTMENTS } from '../../../lib/demoProjects'
import { useT, useTr } from '../../../lib/i18n'
import { makeId } from '../../../lib/id'
import { runInpaintAsync } from '../../../lib/inpaint/inpaintClient'
import { nextNumberedLayerName } from '../../../lib/layerNaming'
import { buildOutpaintExpandPlan, isCropExpandingCanvas } from '../../../lib/magicOps'
import { estimateRequestCost, formatUsd } from '../../../lib/pricing'
import type { Layer } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { getActiveCompositor } from '../Viewport'

export function CropOptions() {
	const tr = useTr()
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
	const [fillingEdges, setFillingEdges] = useState(false)
	const showToast = useStudioStore((s) => s.showToast)

	const handleLocalFillEdges = async () => {
		if (!cropRect || fillingEdges) return
		const compositor = getActiveCompositor()
		if (!compositor) return
		setFillingEdges(true)
		try {
			const plan = buildOutpaintExpandPlan(activeDoc.width, activeDoc.height, cropRect, {
				seamOverlapPx: 6
			})
			const srcCanvas = await compositor.renderCompositeSliceToCanvas(activeDoc, 'all', null)
			const expandedCanvas = document.createElement('canvas')
			expandedCanvas.width = plan.outWidth
			expandedCanvas.height = plan.outHeight
			const ectx = expandedCanvas.getContext('2d', { willReadFrequently: true })!
			ectx.drawImage(srcCanvas, plan.offsetX, plan.offsetY, activeDoc.width, activeDoc.height)
			const expandedImg = ectx.getImageData(0, 0, plan.outWidth, plan.outHeight)
			const res = await runInpaintAsync(
				new Uint8ClampedArray(expandedImg.data),
				plan.maskAlpha,
				plan.outWidth,
				plan.outHeight,
				{ quality: 'high', diffusion: 4, structureWeight: 0.7 }
			)
			const outCanvas = document.createElement('canvas')
			outCanvas.width = plan.outWidth
			outCanvas.height = plan.outHeight
			const view = new Uint8ClampedArray(
				res.rgba.buffer as ArrayBuffer,
				res.rgba.byteOffset,
				res.rgba.byteLength
			)
			outCanvas
				.getContext('2d')!
				.putImageData(new ImageData(view, plan.outWidth, plan.outHeight), 0, 0)
			const outUrl = outCanvas.toDataURL('image/png')

			// Apply crop geometry first, then insert non-destructive filled edge backdrop below
			applyActiveCrop()
			const nextDoc = getActiveDocument(useStudioStore.getState())
			const fillLayer: Layer = {
				id: makeId('layer'),
				name: nextNumberedLayerName(nextDoc.layers, 'Edge Fill ($0)'),
				kind: 'raster',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				x: 0,
				y: 0,
				width: nextDoc.width,
				height: nextDoc.height,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: 0.85,
				srcDataUrl: outUrl,
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {}
			}
			useStudioStore.getState().replaceDocument({
				...nextDoc,
				layers: [fillLayer, ...nextDoc.layers],
				modifiedAt: Date.now()
			})
			compositor.commitLayerSource(fillLayer.id, outUrl, outCanvas)
			showToast(tr('Expanded edges filled locally ($0)'), 'success')
		} catch (err) {
			showToast(err instanceof Error ? err.message : tr('Edge fill failed'), 'error')
		} finally {
			setFillingEdges(false)
		}
	}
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
				<span className="text-ink-muted text-[11px]">{tr('Ratio')}</span>
				<select
					value={cropAspect}
					aria-label={tr('Crop aspect ratio')}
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
					aria-label={tr('Crop width in pixels')}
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
					aria-label={tr('Crop height in pixels')}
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
				title={tr('Fit crop frame tightly to visible layers')}
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				{tr('Trim')}
			</button>
			<button
				type="button"
				onClick={() => {
					setCropRect({ x: 0, y: 0, width: activeDoc.width, height: activeDoc.height })
					setCropAspect('free')
				}}
				title={tr('Reset crop frame to current canvas')}
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				{tr('Reset')}
			</button>
			<button
				type="button"
				onClick={() => setCropDialogOpen(true)}
				title={t('cropResizeTitle')}
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				{tr('Resize…')}
			</button>
			<span
				role="separator"
				aria-orientation="vertical"
				className="bg-border-subtle mx-0.5 h-4 w-px shrink-0"
			/>
			<button
				type="button"
				onClick={cancelActiveCrop}
				title={tr('Cancel crop (Esc)')}
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				{tr('Cancel')}
			</button>
			<button
				type="button"
				onClick={applyActiveCrop}
				title={tr('Apply non-destructive canvas crop (Enter)')}
				className="ds-btn ds-btn-primary h-6 px-2.5 text-[11px] whitespace-nowrap"
			>
				{tr('Apply')}
			</button>
			{isExpanding && (
				<>
					<span
						role="separator"
						aria-orientation="vertical"
						className="bg-border-subtle mx-0.5 h-4 w-px shrink-0"
					/>
					<button
						type="button"
						disabled={Boolean(busyJob) || fillingEdges}
						onClick={() => void handleLocalFillEdges()}
						title={tr('Fill expanded border & corner wedges locally via PatchMatch ($0)')}
						className="border-border-subtle bg-panel hover:bg-hover text-ink flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-medium whitespace-nowrap disabled:opacity-45"
					>
						<Wand2 className="h-3 w-3" aria-hidden="true" />
						<span>{fillingEdges ? tr('Filling…') : tr('Fill Edges ($0)')}</span>
					</button>
					<input
						type="text"
						value={expandHint}
						onChange={(e) => setExpandHint(e.target.value)}
						placeholder={tr('Outpaint hint (optional)…')}
						aria-label={tr('Generative expand prompt hint')}
						className="bg-well border-border-subtle h-6 w-36 rounded border px-2 text-[11px]"
					/>
					<button
						type="button"
						disabled={Boolean(busyJob)}
						onClick={() => void runGenerativeExpand(getActiveCompositor(), expandHint)}
						title={`Outpaint expanded border with NB3 (~${formatUsd(expandEstCost)} · byte-preserves original interior)`}
						className="bg-accent-soft text-accent hover:bg-accent/20 flex h-6 items-center gap-1 rounded border border-transparent px-2 text-[11px] font-medium whitespace-nowrap disabled:opacity-45"
					>
						<Sparkles className="h-3 w-3" aria-hidden="true" />
						<span>
							{tr('Gen Expand ·')} {formatUsd(expandEstCost)}
						</span>
					</button>
				</>
			)}
		</div>
	)
}
