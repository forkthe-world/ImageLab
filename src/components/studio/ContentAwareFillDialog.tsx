// Content-Aware Fill Dialog (Edit -> Content-Aware Fill… / Shift+Backspace)
// -------------------------------------------------------------------------
// Description: Compact native <dialog> supporting $0 Local Guided PatchMatch + Multigrid Poisson
// OR High-Res ROI AI Generative fill on any active selection, with non-destructive New Layer output.

import { Sparkles, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { updateCachedContentBoundsFromCanvas } from '../../lib/contentBounds'
import { DEFAULT_ADJUSTMENTS } from '../../lib/demoProjects'
import { useT, useTr } from '../../lib/i18n'
import { makeId } from '../../lib/id'
import { runInpaintAsync } from '../../lib/inpaint/inpaintClient'
import { nextNumberedLayerName } from '../../lib/layerNaming'
import { dilateSelectionMaskForRemoval } from '../../lib/magicOps'
import { decodeDataUrlToRgba } from '../../lib/pixelPipeline'
import { estimateRequestCost, formatUsd } from '../../lib/pricing'
import { rasterizeSelectionToAlpha } from '../../lib/selectionMask'
import type { Layer } from '../../lib/types'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { StudioSlider } from './StudioSlider'
import { useNativeDialog } from './useNativeDialog'
import { getActiveCompositor } from './Viewport'
import { buildRetouchSamplingBuffers } from './viewport/retouchSampling'

export function ContentAwareFillDialog() {
	const tr = useTr()
	const t = useT()
	const open = useStudioStore((s) => s.contentAwareFillDialogOpen)
	const setOpen = useStudioStore((s) => s.setContentAwareFillDialogOpen)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const activeSelection = useStudioStore((s) => s.activeSelection)
	const settings = useStudioStore((s) => s.settings)
	const retouchSampleMode = useStudioStore((s) => s.retouchSampleMode)
	const runMagicObjectRemoval = useStudioStore((s) => s.runMagicObjectRemoval)
	const updateLayer = useStudioStore((s) => s.updateLayer)
	const showToast = useStudioStore((s) => s.showToast)

	const [engine, setEngine] = useState<'local' | 'ai'>('local')
	const [structurePriority, setStructurePriority] = useState(0.75)
	const [diffusion, setDiffusion] = useState(4)
	const [expandPx, setExpandPx] = useState(4)
	const [outputTarget, setOutputTarget] = useState<'new-layer' | 'current-layer'>('new-layer')
	const [aiHint, setAiHint] = useState('')
	const [running, setRunning] = useState(false)
	const [progressLabel, setProgressLabel] = useState('')
	const abortRef = useRef<AbortController | null>(null)

	const dialogRef = useRef<HTMLDialogElement>(null)
	useNativeDialog(dialogRef, open, () => {
		abortRef.current?.abort()
		setRunning(false)
		setOpen(false)
	})

	const hasApiKey = Boolean(
		settings.provider === 'gemini-direct'
			? settings.geminiKey.trim()
			: settings.openRouterKey.trim()
	)
	const estCost = estimateRequestCost({
		resolution: settings.defaultResolution,
		layerCount: 1,
		effort: settings.defaultEffort,
		webSearch: false,
		promptChars: 240 + aiHint.length
	})

	const handleApply = async () => {
		if (!activeSelection) {
			showToast(tr('Create a selection first'), 'info')
			setOpen(false)
			return
		}
		const compositor = getActiveCompositor()
		if (!compositor) return

		if (engine === 'ai') {
			setOpen(false)
			await runMagicObjectRemoval(compositor, aiHint.trim() || undefined)
			return
		}

		setRunning(true)
		setProgressLabel(tr('Preparing mask…'))
		const ac = new AbortController()
		abortRef.current = ac

		try {
			const rasterized = await rasterizeSelectionToAlpha(
				activeSelection,
				activeDoc.width,
				activeDoc.height
			)
			if (!rasterized) {
				showToast(tr('Selection is empty'), 'info')
				setRunning(false)
				return
			}
			const dilated = dilateSelectionMaskForRemoval(
				rasterized.alpha,
				rasterized.bufW,
				rasterized.bufH,
				expandPx
			)
			// Upscale/map selection alpha to exact document resolution if needed
			let maskDoc = dilated
			if (rasterized.bufW !== activeDoc.width || rasterized.bufH !== activeDoc.height) {
				maskDoc = new Uint8Array(activeDoc.width * activeDoc.height)
				const sx = rasterized.bufW / activeDoc.width
				const sy = rasterized.bufH / activeDoc.height
				for (let y = 0; y < activeDoc.height; y++) {
					const my = Math.min(rasterized.bufH - 1, Math.floor(y * sy))
					for (let x = 0; x < activeDoc.width; x++) {
						const mx = Math.min(rasterized.bufW - 1, Math.floor(x * sx))
						maskDoc[y * activeDoc.width + x] = dilated[my * rasterized.bufW + mx]!
					}
				}
			}

			const compositeCanvas = await compositor.renderCompositeSliceToCanvas(
				activeDoc,
				retouchSampleMode === 'all' ? 'all' : 'current-and-below',
				activeDoc.selectedLayerId
			)
			const compImg = compositeCanvas
				.getContext('2d', { willReadFrequently: true })!
				.getImageData(0, 0, activeDoc.width, activeDoc.height)
			const sourceRgba = new Uint8ClampedArray(compImg.data)

			const selLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)

			if (outputTarget === 'current-layer' && selLayer?.kind === 'raster' && selLayer.srcDataUrl) {
				const dstBuf = await decodeDataUrlToRgba(selLayer.srcDataUrl)
				const sampling = await buildRetouchSamplingBuffers(
					compositor,
					activeDoc,
					selLayer,
					dstBuf,
					retouchSampleMode
				)
				// Project doc mask onto layer buffer
				const layerMask = new Uint8Array(dstBuf.width * dstBuf.height)
				const absSx = Math.max(0.01, Math.abs(selLayer.scaleX))
				const absSy = Math.max(0.01, Math.abs(selLayer.scaleY))
				for (let ly = 0; ly < dstBuf.height; ly++) {
					const ay = Math.round(selLayer.y + (ly / dstBuf.height) * selLayer.height * absSy)
					if (ay < 0 || ay >= activeDoc.height) continue
					for (let lx = 0; lx < dstBuf.width; lx++) {
						const ax = Math.round(selLayer.x + (lx / dstBuf.width) * selLayer.width * absSx)
						if (ax < 0 || ax >= activeDoc.width) continue
						layerMask[ly * dstBuf.width + lx] = maskDoc[ay * activeDoc.width + ax]!
					}
				}
				const res = await runInpaintAsync(
					sampling.sourceSnapshot.data,
					layerMask,
					dstBuf.width,
					dstBuf.height,
					{
						targetRgba: dstBuf.data,
						referenceBgRgba: sampling.referenceBg.data,
						diffusion,
						structureWeight: structurePriority,
						quality: 'high',
						signal: ac.signal,
						onProgress: (_p, stage) => setProgressLabel(stage)
					}
				)
				const outCanvas = document.createElement('canvas')
				outCanvas.width = dstBuf.width
				outCanvas.height = dstBuf.height
				const view = new Uint8ClampedArray(
					res.rgba.buffer as ArrayBuffer,
					res.rgba.byteOffset,
					res.rgba.byteLength
				)
				outCanvas
					.getContext('2d')!
					.putImageData(new ImageData(view, dstBuf.width, dstBuf.height), 0, 0)
				const outUrl = outCanvas.toDataURL('image/png')
				compositor.commitLayerSource(selLayer.id, outUrl, outCanvas)
				updateCachedContentBoundsFromCanvas(
					selLayer.id,
					outUrl,
					outCanvas,
					selLayer.width,
					selLayer.height
				)
				updateLayer(selLayer.id, { srcDataUrl: outUrl }, true, 'Content-Aware Fill ($0)')
			} else {
				// Output strictly onto a new transparent non-destructive patch layer!
				const blankTarget = new Uint8ClampedArray(activeDoc.width * activeDoc.height * 4)
				const res = await runInpaintAsync(sourceRgba, maskDoc, activeDoc.width, activeDoc.height, {
					targetRgba: blankTarget,
					referenceBgRgba: sourceRgba,
					diffusion,
					structureWeight: structurePriority,
					quality: 'high',
					signal: ac.signal,
					onProgress: (_p, stage) => setProgressLabel(stage)
				})
				const outCanvas = document.createElement('canvas')
				outCanvas.width = activeDoc.width
				outCanvas.height = activeDoc.height
				const view = new Uint8ClampedArray(
					res.rgba.buffer as ArrayBuffer,
					res.rgba.byteOffset,
					res.rgba.byteLength
				)
				outCanvas
					.getContext('2d')!
					.putImageData(new ImageData(view, activeDoc.width, activeDoc.height), 0, 0)
				const outUrl = outCanvas.toDataURL('image/png')
				const newLayer: Layer = {
					id: makeId('layer'),
					name: nextNumberedLayerName(activeDoc.layers, 'Content-Aware Fill'),
					kind: 'raster',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x: 0,
					y: 0,
					width: activeDoc.width,
					height: activeDoc.height,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					srcDataUrl: outUrl,
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				const st = useStudioStore.getState()
				st.replaceDocument({
					...activeDoc,
					layers: [...activeDoc.layers, newLayer],
					selectedLayerId: newLayer.id,
					modifiedAt: Date.now()
				})
				compositor.commitLayerSource(newLayer.id, outUrl, outCanvas)
			}

			useStudioStore.getState().commitCanvasSelection(null)
			showToast(tr('Content-Aware Fill applied'), 'success')
			setOpen(false)
		} catch (err) {
			if (!(err instanceof DOMException && err.name === 'AbortError')) {
				showToast(err instanceof Error ? err.message : tr('Content-Aware Fill failed'), 'error')
			}
		} finally {
			abortRef.current = null
			setRunning(false)
			setProgressLabel('')
		}
	}

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="caf-dialog-title"
			className="floating-panel border-border-strong w-[min(92vw,420px)] border p-0 text-xs shadow-2xl"
		>
			<div className="border-border-subtle flex items-center justify-between border-b px-3.5 py-2.5">
				<h2 id="caf-dialog-title" className="text-ink text-[12.5px] font-semibold">
					{tr('Content-Aware Fill')}
				</h2>
				<button
					type="button"
					aria-label={t('close')}
					onClick={() => {
						abortRef.current?.abort()
						setOpen(false)
					}}
					className="text-ink-muted hover:text-ink hover:bg-hover flex h-6 w-6 items-center justify-center rounded"
				>
					<X className="h-3.5 w-3.5" aria-hidden="true" />
				</button>
			</div>

			<div className="space-y-3 p-3.5">
				<div className="ds-segmented w-full">
					<button
						type="button"
						aria-pressed={engine === 'local'}
						onClick={() => setEngine('local')}
						className="ds-segmented-btn h-6 flex-1 text-[11px]"
					>
						{tr('Local PatchMatch ($0)')}
					</button>
					<button
						type="button"
						disabled={!hasApiKey}
						aria-pressed={engine === 'ai'}
						onClick={() => setEngine('ai')}
						className="ds-segmented-btn flex h-6 flex-1 items-center justify-center gap-1 text-[11px] disabled:opacity-45"
					>
						<Sparkles className="h-3 w-3" aria-hidden="true" />
						<span>
							{tr('AI ROI')} · {formatUsd(estCost)}
						</span>
					</button>
				</div>

				{engine === 'local' ? (
					<div className="space-y-2.5">
						<StudioSlider
							label={tr('Structure')}
							value={structurePriority}
							defaultValue={0.75}
							min={0}
							max={1.5}
							step={0.05}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={setStructurePriority}
							labelClassName="text-ink-muted w-24 shrink-0 whitespace-nowrap"
							readoutClassName="font-mono-num w-10 shrink-0 text-right"
						/>

						<StudioSlider
							label={tr('Diffusion')}
							value={diffusion}
							defaultValue={4}
							min={1}
							max={7}
							step={1}
							decimals={0}
							onChange={setDiffusion}
							labelClassName="text-ink-muted w-24 shrink-0 whitespace-nowrap"
							readoutClassName="font-mono-num w-10 shrink-0 text-right"
						/>

						<StudioSlider
							label={tr('Expand Mask')}
							value={expandPx}
							defaultValue={4}
							min={0}
							max={16}
							step={1}
							decimals={0}
							unit="px"
							onChange={setExpandPx}
							labelClassName="text-ink-muted w-24 shrink-0 whitespace-nowrap"
							readoutClassName="font-mono-num w-10 shrink-0 text-right"
						/>

						<label className="flex items-center justify-between gap-2">
							<span className="text-ink-muted">{tr('Output')}</span>
							<select
								value={outputTarget}
								onChange={(e) => setOutputTarget(e.target.value as 'new-layer' | 'current-layer')}
								className="ds-select h-6 w-56 px-1.5 text-[11px]"
							>
								<option value="new-layer">{tr('New Layer (Non-Destructive)')}</option>
								<option value="current-layer">{tr('Current Layer')}</option>
							</select>
						</label>
					</div>
				) : (
					<label className="block space-y-1">
						<span className="text-ink-muted">{tr('Guidance Prompt')}</span>
						<input
							type="text"
							value={aiHint}
							onChange={(e) => setAiHint(e.target.value)}
							placeholder={tr('Optional clean background hint…')}
							className="bg-well border-border-subtle text-ink h-7 w-full rounded border px-2 text-[11px]"
						/>
					</label>
				)}

				{running && (
					<div className="text-accent-ink font-mono-num text-[10.5px]">
						{progressLabel || tr('Synthesizing…')}
					</div>
				)}
			</div>

			<div className="border-border-subtle flex items-center justify-end gap-2 border-t px-3.5 py-2.5">
				<button
					type="button"
					onClick={() => {
						abortRef.current?.abort()
						setRunning(false)
						setOpen(false)
					}}
					className="ds-btn ds-btn-secondary h-7 px-3 text-[11px]"
				>
					{t('cancel')}
				</button>
				<button
					type="button"
					disabled={running || !activeSelection}
					onClick={() => void handleApply()}
					className="ds-btn ds-btn-primary h-7 px-3 text-[11px] disabled:opacity-45"
				>
					{running ? tr('Filling…') : t('apply')}
				</button>
			</div>
		</dialog>
	)
}
