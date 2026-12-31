// Shoot Persona Right Dock — Capture One Darkroom Grading & Client Proof Export
// -----------------------------------------------------------------------------
// Description: Dedicated color-grading rack combining White Balance (+ Neutral Gray picker),
// Exposure & HDR recovery, GPU 1D-LUT Cubic Tone Curves, 3-Way Color Wheels, and
// batch Picks / Offline HTML+ZIP Client Proof Sheet deliverables.

import { Download, FileArchive, Pipette, RotateCcw, Save } from 'lucide-react'
import { DEFAULT_ADJUSTMENTS } from '../../../lib/demoProjects'
import { useT, useTr } from '../../../lib/i18n'
import { useShootStore } from '../../../store/shootStore'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { ColorWheelControl } from '../ColorWheelControl'
import { ToneCurveEditor } from '../inspector/ToneCurveEditor'
import { StudioSlider } from '../StudioSlider'

export function DarkroomGradingPanel() {
	const tr = useTr()
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const pickingWhiteBalance = useStudioStore((s) => s.pickingWhiteBalance)
	const showClippingZebras = useStudioStore((s) => s.showClippingZebras)

	const setPickingWhiteBalance = useStudioStore((s) => s.setPickingWhiteBalance)
	const setShowClippingZebras = useStudioStore((s) => s.setShowClippingZebras)
	const updateLayerAdjustments = useStudioStore((s) => s.updateLayerAdjustments)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const setExportOpen = useStudioStore((s) => s.setExportOpen)

	const items = useShootStore((s) => s.items)
	const canWriteSidecars = useShootStore((s) => s.canWriteSidecars)
	const exportingProof = useShootStore((s) => s.exportingProof)
	const saveActiveSidecar = useShootStore((s) => s.saveActiveSidecar)
	const exportShootBatchProofZip = useShootStore((s) => s.exportShootBatchProofZip)

	const selectedLayer =
		activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId) ??
		activeDoc.layers[activeDoc.layers.length - 1]
	const picksCount = items.filter((i) => i.flag === 'pick').length

	if (!selectedLayer) {
		return (
			<div className="text-ink-muted py-6 text-center text-[11px]">
				{tr('Open an image or shoot folder to grade.')}
			</div>
		)
	}

	const adj = selectedLayer.adjustments

	return (
		<div className="space-y-3 text-[11px]">
			{/* White Balance + Neutral Gray Eyedropper + Zebras */}
			<section className="space-y-1.5">
				<div className="flex items-center justify-between">
					<span className="text-ink-muted text-[10px] font-semibold tracking-wide uppercase">
						{tr('White Balance')}
					</span>
					<div className="flex items-center gap-1">
						<button
							type="button"
							aria-pressed={pickingWhiteBalance}
							title={tr('Click neutral gray pixel on canvas to balance Temperature & Tint')}
							onClick={() => setPickingWhiteBalance(!pickingWhiteBalance)}
							className={`flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] ${
								pickingWhiteBalance
									? 'bg-accent-soft text-accent border-transparent font-semibold'
									: 'border-border-subtle bg-surface hover:bg-hover'
							}`}
						>
							<Pipette className="h-2.5 w-2.5" aria-hidden="true" />
							<span>{tr('Pick Gray')}</span>
						</button>
						<button
							type="button"
							aria-pressed={showClippingZebras}
							title={tr('Toggle Highlight (>=98.5%) & Shadow (<=1.2%) clipping warning zebras')}
							onClick={() => setShowClippingZebras(!showClippingZebras)}
							className={`h-5 rounded border px-1.5 text-[10px] ${
								showClippingZebras
									? 'bg-accent-soft text-accent border-transparent font-semibold'
									: 'border-border-subtle bg-surface hover:bg-hover'
							}`}
						>
							{tr('Zebras')}
						</button>
					</div>
				</div>

				<StudioSlider
					label={t('temperature')}
					value={adj.temperature}
					defaultValue={0}
					min={-1}
					max={1}
					step={0.02}
					onChange={(v) => updateLayerAdjustments(selectedLayer.id, { temperature: v })}
					onCommit={() => commitHistory('White Balance', 'layer')}
					labelClassName="text-ink-muted w-20 truncate"
					readoutClassName="font-mono-num w-9 text-right"
				/>
				<StudioSlider
					label={t('tint')}
					value={adj.tint}
					defaultValue={0}
					min={-1}
					max={1}
					step={0.02}
					onChange={(v) => updateLayerAdjustments(selectedLayer.id, { tint: v })}
					onCommit={() => commitHistory('White Balance', 'layer')}
					labelClassName="text-ink-muted w-20 truncate"
					readoutClassName="font-mono-num w-9 text-right"
				/>
			</section>

			{/* Exposure & HDR Recovery */}
			<section className="border-border-subtle space-y-1.5 border-t pt-2.5">
				<div className="flex items-center justify-between">
					<span className="text-ink-muted text-[10px] font-semibold tracking-wide uppercase">
						{tr('Exposure & HDR')}
					</span>
					<button
						type="button"
						title={tr('Reset all grading on this layer')}
						aria-label={tr('Reset grading')}
						onClick={() =>
							updateLayerAdjustments(selectedLayer.id, { ...DEFAULT_ADJUSTMENTS }, true)
						}
						className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
					>
						<RotateCcw className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>

				{(
					[
						['exposure', -2, 2, 0.05],
						['contrast', -0.8, 1.2, 0.05],
						['highlights', -1, 1, 0.05],
						['shadows', -1, 1, 0.05],
						['whites', -1, 1, 0.05],
						['blacks', -1, 1, 0.05],
						['clarity', -1, 1, 0.05],
						['dehaze', -1, 1, 0.05],
						['saturation', -1, 1, 0.05],
						['vignette', 0, 1, 0.05]
					] as const
				).map(([key, min, max, step]) => (
					<StudioSlider
						key={key}
						label={t(key)}
						value={adj[key] ?? 0}
						defaultValue={DEFAULT_ADJUSTMENTS[key] ?? 0}
						min={min}
						max={max}
						step={step}
						onChange={(v) => updateLayerAdjustments(selectedLayer.id, { [key]: v })}
						onCommit={() => commitHistory('Darkroom Grade', 'layer')}
						labelClassName="text-ink-muted w-20 truncate"
						readoutClassName="font-mono-num w-9 text-right"
					/>
				))}
			</section>

			{/* GPU 1D-LUT Cubic Tone Curve */}
			<section className="border-border-subtle space-y-1.5 border-t pt-2.5">
				<span className="text-ink-muted block text-[10px] font-semibold tracking-wide uppercase">
					{tr('Cubic Tone Curve (GPU LUT)')}
				</span>
				<ToneCurveEditor
					curves={adj.curves}
					onChange={(nextCurves) =>
						updateLayerAdjustments(selectedLayer.id, { curves: nextCurves }, false)
					}
					onCommit={() => commitHistory('Tone Curve', 'layer')}
				/>
			</section>

			{/* 3-Way Color Balance Wheels */}
			<section className="border-border-subtle space-y-1.5 border-t pt-2.5">
				<span className="text-ink-muted block text-[10px] font-semibold tracking-wide uppercase">
					{t('colorWheelsTitle')}
				</span>
				<div className="grid grid-cols-3 gap-1 pt-0.5">
					<ColorWheelControl
						label={t('wheelShadows')}
						value={adj.shadowTint ?? [0, 0]}
						onChange={(next) => updateLayerAdjustments(selectedLayer.id, { shadowTint: next })}
						onCommit={() => commitHistory('Color Wheels', 'layer')}
					/>
					<ColorWheelControl
						label={t('wheelMidtones')}
						value={adj.midtoneTint ?? [0, 0]}
						onChange={(next) => updateLayerAdjustments(selectedLayer.id, { midtoneTint: next })}
						onCommit={() => commitHistory('Color Wheels', 'layer')}
					/>
					<ColorWheelControl
						label={t('wheelHighlights')}
						value={adj.highlightTint ?? [0, 0]}
						onChange={(next) => updateLayerAdjustments(selectedLayer.id, { highlightTint: next })}
						onCommit={() => commitHistory('Color Wheels', 'layer')}
					/>
				</div>
			</section>

			{/* Deliverables & Client Proof Sheet ZIP */}
			<section className="border-border-subtle space-y-1.5 border-t pt-2.5">
				<span className="text-ink-muted block text-[10px] font-semibold tracking-wide uppercase">
					{tr('Deliverables')}
				</span>
				{items.length > 0 ? (
					<div className="space-y-1.5">
						<div className="flex gap-1.5">
							{canWriteSidecars && (
								<button
									type="button"
									onClick={() => void saveActiveSidecar()}
									className="border-border-subtle bg-surface hover:bg-hover flex h-7 items-center justify-center gap-1 rounded border px-2 text-[10.5px]"
								>
									<Save className="h-3 w-3" aria-hidden="true" />
									<span>{tr('Sidecar')}</span>
								</button>
							)}
							<button
								type="button"
								disabled={exportingProof}
								onClick={() =>
									void exportShootBatchProofZip({
										scope: picksCount > 0 ? 'picks' : 'visible',
										includeHtmlProof: false
									})
								}
								className="ds-btn ds-btn-secondary h-7 flex-1 px-2 text-[10.5px] disabled:opacity-50"
							>
								<Download className="h-3 w-3" aria-hidden="true" />
								<span>
									{tr('Export')} {picksCount > 0 ? `${picksCount} Picks` : tr('Visible')} ZIP
								</span>
							</button>
						</div>
						<button
							type="button"
							disabled={exportingProof}
							title={tr('Build self-contained offline HTML gallery + JPEG contact sheet ZIP')}
							onClick={() =>
								void exportShootBatchProofZip({
									scope: 'visible',
									includeHtmlProof: true
								})
							}
							className="ds-btn ds-btn-primary h-7 w-full px-2.5 text-[10.5px] disabled:opacity-50"
						>
							<FileArchive className="h-3.5 w-3.5" aria-hidden="true" />
							<span>
								{exportingProof ? tr('Packing Proof ZIP…') : tr('Client Proof HTML + ZIP')}
							</span>
						</button>
					</div>
				) : (
					<button
						type="button"
						onClick={() => setExportOpen(true)}
						className="ds-btn ds-btn-primary h-7 w-full px-2.5 text-[11px]"
					>
						<Download className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{tr('Export Graded Shot…')}</span>
					</button>
				)}
			</section>
		</div>
	)
}
