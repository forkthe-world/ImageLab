// 1-Click Frequency Separation Dialog (Layer -> Frequency Separation…)
// --------------------------------------------------------------------
// Description: Live-preview Gaussian & Edge-Preserving Bilateral Frequency Separation dialog
// creating a grouped Low (Tone & Color) + High (Texture · Linear Light) retouch stack.

import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { DEFAULT_ADJUSTMENTS } from '../../lib/demoProjects'
import {
	computeFrequencySeparation,
	reconstructLinearLightRgba,
	type FrequencySeparationMethod
} from '../../lib/frequencySeparation'
import { useT, useTr } from '../../lib/i18n'
import { makeId } from '../../lib/id'
import { decodeDataUrlToRgba } from '../../lib/pixelPipeline'
import type { Layer, LayerGroup } from '../../lib/types'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { StudioSlider } from './StudioSlider'
import { useNativeDialog } from './useNativeDialog'
import { getActiveCompositor } from './Viewport'

type PreviewView = 'composite' | 'low' | 'high'
type SourceKind = 'selected' | 'merged'

function rgbaToDataUrl(
	rgba: Uint8ClampedArray,
	w: number,
	h: number
): {
	url: string
	canvas: HTMLCanvasElement
} {
	const canvas = document.createElement('canvas')
	canvas.width = w
	canvas.height = h
	const view = new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, rgba.byteLength)
	canvas.getContext('2d')!.putImageData(new ImageData(view, w, h), 0, 0)
	return { url: canvas.toDataURL('image/png'), canvas }
}

export function FrequencySeparationDialog() {
	const tr = useTr()
	const t = useT()
	const open = useStudioStore((s) => s.frequencySeparationDialogOpen)
	const setOpen = useStudioStore((s) => s.setFrequencySeparationDialogOpen)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const setRetouchOptions = useStudioStore((s) => s.setRetouchOptions)
	const showToast = useStudioStore((s) => s.showToast)

	const [method, setMethod] = useState<FrequencySeparationMethod>('bilateral')
	const [radius, setRadius] = useState(5)
	const [edgeThreshold, setEdgeThreshold] = useState(28)
	const [sourceKind, setSourceKind] = useState<SourceKind>('merged')
	const [previewView, setPreviewView] = useState<PreviewView>('high')
	const [applying, setApplying] = useState(false)

	const previewCanvasRef = useRef<HTMLCanvasElement | null>(null)
	const previewSrcRef = useRef<{ rgba: Uint8ClampedArray; w: number; h: number } | null>(null)
	const [previewReadySeq, setPreviewReadySeq] = useState(0)

	const dialogRef = useRef<HTMLDialogElement>(null)
	useNativeDialog(dialogRef, open, () => {
		setOpen(false)
	})

	// Capture compact preview buffer (max 384px) whenever dialog opens or source changes
	useEffect(() => {
		if (!open) return
		let cancelled = false
		const loadPreview = async () => {
			const compositor = getActiveCompositor()
			if (!compositor) return
			let srcCanvas: HTMLCanvasElement | null = null
			const sel = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
			if (sourceKind === 'selected' && sel) {
				const isolated = { ...activeDoc, layers: [sel] }
				srcCanvas = await compositor.renderCompositeSliceToCanvas(isolated, 'all', null, {
					maxEdge: 384
				})
			} else {
				srcCanvas = await compositor.renderCompositeSliceToCanvas(activeDoc, 'all', null, {
					maxEdge: 384
				})
			}
			if (cancelled || !srcCanvas) return
			const img = srcCanvas
				.getContext('2d', { willReadFrequently: true })!
				.getImageData(0, 0, srcCanvas.width, srcCanvas.height)
			previewSrcRef.current = {
				rgba: new Uint8ClampedArray(img.data),
				w: srcCanvas.width,
				h: srcCanvas.height
			}
			setPreviewReadySeq((n) => n + 1)
		}
		void loadPreview()
		return () => {
			cancelled = true
		}
	}, [open, sourceKind, activeDoc])

	// Recompute live preview canvas when radius / method / threshold / tab changes
	useEffect(() => {
		if (!open || !previewSrcRef.current || !previewCanvasRef.current) return
		const { rgba, w, h } = previewSrcRef.current
		const scaleRatio = Math.max(w, h) / Math.max(1, Math.max(activeDoc.width, activeDoc.height))
		const scaledRadius = Math.max(1, Math.round(radius * Math.max(0.25, scaleRatio)))
		const { lowRgba, highRgba } = computeFrequencySeparation(rgba, w, h, {
			method,
			radius: scaledRadius,
			edgeThreshold
		})
		const disp =
			previewView === 'low'
				? lowRgba
				: previewView === 'high'
					? highRgba
					: reconstructLinearLightRgba(lowRgba, highRgba, w, h)
		const canvas = previewCanvasRef.current
		canvas.width = w
		canvas.height = h
		const view = new Uint8ClampedArray(disp.buffer as ArrayBuffer, disp.byteOffset, disp.byteLength)
		canvas.getContext('2d')!.putImageData(new ImageData(view, w, h), 0, 0)
	}, [
		open,
		method,
		radius,
		edgeThreshold,
		previewView,
		previewReadySeq,
		activeDoc.width,
		activeDoc.height
	])

	const handleApply = async () => {
		const compositor = getActiveCompositor()
		if (!compositor || applying) return
		setApplying(true)
		try {
			const selLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
			let srcRgba: Uint8ClampedArray
			let outW = activeDoc.width
			let outH = activeDoc.height
			let ox = 0
			let oy = 0
			let scaleX = 1
			let scaleY = 1
			let rotation = 0

			if (sourceKind === 'selected' && selLayer?.kind === 'raster' && selLayer.srcDataUrl) {
				const decoded = await decodeDataUrlToRgba(selLayer.srcDataUrl)
				srcRgba = decoded.data
				outW = decoded.width
				outH = decoded.height
				ox = selLayer.x
				oy = selLayer.y
				scaleX = selLayer.scaleX
				scaleY = selLayer.scaleY
				rotation = selLayer.rotation
			} else {
				const fullCanvas = await compositor.renderCompositeSliceToCanvas(activeDoc, 'all', null)
				const img = fullCanvas
					.getContext('2d', { willReadFrequently: true })!
					.getImageData(0, 0, fullCanvas.width, fullCanvas.height)
				srcRgba = new Uint8ClampedArray(img.data)
				outW = fullCanvas.width
				outH = fullCanvas.height
			}

			const { lowRgba, highRgba } = computeFrequencySeparation(srcRgba, outW, outH, {
				method,
				radius,
				edgeThreshold
			})
			const lowEnc = rgbaToDataUrl(lowRgba, outW, outH)
			const highEnc = rgbaToDataUrl(highRgba, outW, outH)

			const groupId = makeId('grp')
			const lowId = makeId('layer')
			const highId = makeId('layer')

			const group: LayerGroup = {
				id: groupId,
				name: tr('Frequency Separation'),
				visible: true,
				locked: false,
				opacity: 1,
				collapsed: false,
				colorTag: 'copper'
			}
			const lowLayer: Layer = {
				id: lowId,
				name: tr('Low — Tone & Color'),
				kind: 'raster',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				groupId,
				x: ox,
				y: oy,
				width: outW,
				height: outH,
				scaleX,
				scaleY,
				rotation,
				zDepth: 0.5,
				srcDataUrl: lowEnc.url,
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {}
			}
			const highLayer: Layer = {
				id: highId,
				name: tr('High — Texture'),
				kind: 'raster',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'linear-light',
				groupId,
				x: ox,
				y: oy,
				width: outW,
				height: outH,
				scaleX,
				scaleY,
				rotation,
				zDepth: 0.45,
				srcDataUrl: highEnc.url,
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {}
			}

			const st = useStudioStore.getState()
			st.replaceDocument({
				...activeDoc,
				groups: [...(activeDoc.groups ?? []), group],
				layers: [...activeDoc.layers, lowLayer, highLayer],
				selectedLayerId: highId,
				modifiedAt: Date.now()
			})
			compositor.commitLayerSource(lowId, lowEnc.url, lowEnc.canvas)
			compositor.commitLayerSource(highId, highEnc.url, highEnc.canvas)
			// Auto-switch Sample to Current Layer so Clone/Heal stays isolated to High texture!
			setRetouchOptions({ retouchSampleMode: 'current' })
			showToast(tr('Frequency Separation created (Sample: Current Layer)'), 'success')
			setOpen(false)
		} catch (err) {
			showToast(err instanceof Error ? err.message : tr('Frequency Separation failed'), 'error')
		} finally {
			setApplying(false)
		}
	}

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="freq-sep-title"
			className="floating-panel border-border-strong w-[min(94vw,460px)] border p-0 text-xs shadow-2xl"
		>
			<div className="border-border-subtle flex items-center justify-between border-b px-3.5 py-2.5">
				<h2 id="freq-sep-title" className="text-ink text-[12.5px] font-semibold">
					{tr('Frequency Separation')}
				</h2>
				<button
					type="button"
					aria-label={t('close')}
					onClick={() => setOpen(false)}
					className="text-ink-muted hover:text-ink hover:bg-hover flex h-6 w-6 items-center justify-center rounded"
				>
					<X className="h-3.5 w-3.5" aria-hidden="true" />
				</button>
			</div>

			<div className="space-y-3 p-3.5">
				{/* Live Split Preview Canvas */}
				<div className="bg-well border-border-subtle flex h-52 items-center justify-center overflow-hidden rounded border">
					<canvas ref={previewCanvasRef} className="max-h-full max-w-full object-contain" />
				</div>

				{/* Preview Channel Tabs */}
				<div className="ds-segmented w-full">
					{(
						[
							{ id: 'composite', label: 'Composite' },
							{ id: 'low', label: 'Low (Tone)' },
							{ id: 'high', label: 'High (Texture)' }
						] as const
					).map((tab) => (
						<button
							key={tab.id}
							type="button"
							aria-pressed={previewView === tab.id}
							onClick={() => setPreviewView(tab.id)}
							className="ds-segmented-btn h-6 flex-1 text-[11px]"
						>
							{tr(tab.label)}
						</button>
					))}
				</div>

				{/* Method: Edge-Preserving Bilateral vs Gaussian */}
				<div className="ds-segmented w-full">
					<button
						type="button"
						aria-pressed={method === 'bilateral'}
						title={tr('Preserves crisp jewelry bezels, eyelashes and hairlines without halos')}
						onClick={() => setMethod('bilateral')}
						className="ds-segmented-btn h-6 flex-1 text-[11px]"
					>
						{tr('Edge-Preserving')}
					</button>
					<button
						type="button"
						aria-pressed={method === 'gaussian'}
						title={tr('Classic smooth Gaussian blur separation')}
						onClick={() => setMethod('gaussian')}
						className="ds-segmented-btn h-6 flex-1 text-[11px]"
					>
						{tr('Gaussian')}
					</button>
				</div>

				<StudioSlider
					label={tr('Radius')}
					value={radius}
					defaultValue={5}
					min={1}
					max={24}
					step={1}
					decimals={0}
					unit="px"
					onChange={setRadius}
					labelClassName="text-ink-muted w-20 shrink-0"
					readoutClassName="font-mono-num w-10 shrink-0 text-right"
				/>

				{method === 'bilateral' && (
					<StudioSlider
						label={tr('Threshold')}
						value={edgeThreshold}
						defaultValue={28}
						min={5}
						max={80}
						step={1}
						decimals={0}
						onChange={setEdgeThreshold}
						labelClassName="text-ink-muted w-20 shrink-0"
						readoutClassName="font-mono-num w-10 shrink-0 text-right"
					/>
				)}

				<label className="flex items-center justify-between gap-2">
					<span className="text-ink-muted">{tr('Source')}</span>
					<select
						value={sourceKind}
						onChange={(e) => setSourceKind(e.target.value as SourceKind)}
						className="ds-select h-6 w-44 px-1.5 text-[11px]"
					>
						<option value="merged">{tr('Merged Visible')}</option>
						<option value="selected">{tr('Selected Layer')}</option>
					</select>
				</label>
			</div>

			<div className="border-border-subtle flex items-center justify-end gap-2 border-t px-3.5 py-2.5">
				<button
					type="button"
					onClick={() => setOpen(false)}
					className="ds-btn ds-btn-secondary h-7 px-3 text-[11px]"
				>
					{t('cancel')}
				</button>
				<button
					type="button"
					disabled={applying}
					onClick={() => void handleApply()}
					className="ds-btn ds-btn-primary h-7 px-3 text-[11px] disabled:opacity-45"
				>
					{applying ? tr('Separating…') : t('apply')}
				</button>
			</div>
		</dialog>
	)
}
