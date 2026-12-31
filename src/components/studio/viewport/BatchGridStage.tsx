// Generate Persona 2x2 / 4-Up Batch Contact Sheet Stage
// ------------------------------------------------------
// Description: Interactive center-stage contact sheet for parallel Seed Sweep & Multi-Model
// Shootout generations with Raw-vs-Pixel comparison and 1-click Promote-to-Layer.

import { ArrowUpRight, CheckCircle2, Layers, Loader2, Sparkles } from 'lucide-react'
import { DOMAIN_PROFILES } from '../../../lib/domainProfiles'
import { formatShortModelLabel } from '../../../lib/openRouterModels'
import { formatUsd } from '../../../lib/pricing'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { useTr } from '../../../lib/i18n'

export function BatchGridStage() {
	const tr = useTr()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const batchCount = useStudioStore((s) => s.batchCount)
	const batchSweepMode = useStudioStore((s) => s.batchSweepMode)
	const batchCandidates = useStudioStore((s) => s.batchCandidates)
	const batchShowRaw = useStudioStore((s) => s.batchShowRaw)
	const pinnedShootoutModels = useStudioStore((s) => s.pinnedShootoutModels)

	const setBatchOptions = useStudioStore((s) => s.setBatchOptions)
	const setGenerateStageMode = useStudioStore((s) => s.setGenerateStageMode)
	const promoteBatchCandidateToLayer = useStudioStore((s) => s.promoteBatchCandidateToLayer)
	const activateDockPanel = useStudioStore((s) => s.activateDockPanel)

	const profile = DOMAIN_PROFILES[activeDoc.domainProfile ?? 'freeform'] ?? DOMAIN_PROFILES.freeform
	const hasPixelCandidates =
		profile.usesPixelPipeline || batchCandidates.some((c) => Boolean(c.pixelSpec))
	const readyCandidates = batchCandidates.filter((c) => c.status === 'done')

	const handlePromoteAll = () => {
		for (const cand of readyCandidates) {
			promoteBatchCandidateToLayer(cand.id)
		}
		setGenerateStageMode(hasPixelCandidates ? 'pixel' : 'canvas')
	}

	return (
		<div className="bg-well flex h-full w-full flex-col overflow-hidden select-none">
			{/* Top Contact-Sheet Strip */}
			<div className="bg-toolbar border-border-subtle flex h-8 shrink-0 items-center justify-between gap-2 border-b px-3 text-[11px]">
				<div className="flex items-center gap-2">
					<span className="text-ink-muted font-medium">{tr('Batch')}</span>
					<div className="ds-segmented">
						{([1, 2, 4] as const).map((cnt) => (
							<button
								key={cnt}
								type="button"
								aria-pressed={batchCount === cnt}
								onClick={() => setBatchOptions({ count: cnt })}
								className="ds-segmented-btn font-mono-num h-5 px-2 text-[10.5px]"
							>
								{cnt}×
							</button>
						))}
					</div>

					<div className="ds-segmented">
						<button
							type="button"
							aria-pressed={batchSweepMode === 'seed'}
							onClick={() => setBatchOptions({ sweepMode: 'seed' })}
							className="ds-segmented-btn h-5 px-2 text-[10.5px]"
						>
							{tr('Seed Sweep')}
						</button>
						<button
							type="button"
							aria-pressed={batchSweepMode === 'models'}
							onClick={() => setBatchOptions({ sweepMode: 'models' })}
							className="ds-segmented-btn h-5 px-2 text-[10.5px]"
						>
							{tr('Model Shootout (')}
							{pinnedShootoutModels.length})
						</button>
					</div>

					{hasPixelCandidates && (
						<div className="ds-segmented">
							<button
								type="button"
								aria-pressed={!batchShowRaw}
								onClick={() => setBatchOptions({ showRaw: false })}
								className="ds-segmented-btn h-5 px-2 text-[10.5px]"
							>
								{tr('Pixel Grid')}
							</button>
							<button
								type="button"
								aria-pressed={batchShowRaw}
								onClick={() => setBatchOptions({ showRaw: true })}
								className="ds-segmented-btn h-5 px-2 text-[10.5px]"
							>
								{tr('Raw HD')}
							</button>
						</div>
					)}
				</div>

				<div className="flex items-center gap-1.5">
					{readyCandidates.length > 1 && (
						<button
							type="button"
							onClick={handlePromoteAll}
							className="border-border-subtle bg-surface hover:bg-hover flex h-6 items-center gap-1 rounded border px-2 text-[10.5px] font-medium"
						>
							<Layers className="h-3 w-3" aria-hidden="true" />
							<span>
								{tr('Promote All (')}
								{readyCandidates.length})
							</span>
						</button>
					)}
					<button
						type="button"
						onClick={() => setGenerateStageMode('canvas')}
						className="border-border-subtle bg-surface hover:bg-hover h-6 rounded border px-2 text-[10.5px]"
					>
						{tr('Canvas View')}
					</button>
				</div>
			</div>

			{/* Contact Sheet Body */}
			{batchCandidates.length === 0 ? (
				<div className="flex min-h-0 flex-1 items-center justify-center p-6">
					<div className="border-border-subtle bg-panel flex max-w-sm flex-col items-center gap-2.5 rounded-lg border p-5 text-center shadow-sm">
						<Sparkles className="text-accent h-6 w-6" aria-hidden="true" />
						<div className="text-xs font-semibold">
							{batchCount}× {batchSweepMode === 'models' ? tr('Model Shootout') : tr('Seed Sweep')}{' '}
							{tr('Ready')}
						</div>
						<div className="text-ink-muted font-mono text-[10.5px]">
							{batchSweepMode === 'models'
								? pinnedShootoutModels.map(formatShortModelLabel).join(' · ')
								: `${profile.shortLabel} · parallel generation`}
						</div>
						<div className="flex items-center gap-2 pt-1">
							<button
								type="button"
								onClick={() => activateDockPanel('ai', { expandIfIcons: true, unhideColumn: true })}
								className="ds-btn ds-btn-primary h-7 px-3 text-[11px]"
							>
								{tr('Focus Prompt Panel')}
							</button>
							<button
								type="button"
								onClick={() => setGenerateStageMode('canvas')}
								className="ds-btn ds-btn-secondary h-7 px-3 text-[11px]"
							>
								{tr('Return to Canvas')}
							</button>
						</div>
					</div>
				</div>
			) : (
				<div
					className={`grid min-h-0 flex-1 gap-3 overflow-y-auto p-3 ${
						batchCandidates.length === 1 ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'
					}`}
				>
					{batchCandidates.map((cand, idx) => {
						const modelLabel = formatShortModelLabel(cand.modelId)
						const imgSrc =
							batchShowRaw || !cand.processedDataUrl ? cand.rawDataUrl : cand.processedDataUrl
						const renderPixelated = Boolean(cand.pixelSpec && !batchShowRaw)
						return (
							<div
								key={cand.id}
								className="border-border-subtle bg-panel flex min-h-[210px] flex-col overflow-hidden rounded-md border shadow-xs"
							>
								{/* Candidate Header */}
								<div className="border-border-subtle bg-surface flex h-7 shrink-0 items-center justify-between gap-2 border-b px-2.5 text-[10.5px]">
									<div className="flex min-w-0 items-center gap-1.5">
										<span className="font-mono-num text-ink-faint">#{idx + 1}</span>
										<span className="text-accent-ink truncate font-semibold">{modelLabel}</span>
										<span className="font-mono-num text-ink-muted">s:{cand.seed}</span>
									</div>
									<div className="font-mono-num text-ink-muted flex shrink-0 items-center gap-2 text-[10px]">
										{cand.durationMs !== undefined && (
											<span>{(cand.durationMs / 1000).toFixed(1)}s</span>
										)}
										{cand.costUsd !== undefined && <span>{formatUsd(cand.costUsd)}</span>}
									</div>
								</div>

								{/* Image Well */}
								<div className="checker-bg relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
									{cand.status === 'running' || cand.status === 'pending' ? (
										<div className="text-ink-muted flex flex-col items-center gap-1.5 text-[11px]">
											<Loader2 className="text-accent h-5 w-5 animate-spin" aria-hidden="true" />
											<span>
												{tr('Generating')} {modelLabel}…
											</span>
										</div>
									) : cand.status === 'error' ? (
										<div className="text-danger max-w-xs px-3 text-center text-[11px]">
											{cand.error || tr('Generation failed')}
										</div>
									) : imgSrc ? (
										<img
											src={imgSrc}
											alt={`Candidate ${idx + 1} (${modelLabel})`}
											style={
												renderPixelated
													? {
															imageRendering: 'pixelated',
															width: 'min(78%, 240px)',
															height: 'min(78%, 240px)'
														}
													: undefined
											}
											className="max-h-full max-w-full object-contain drop-shadow-sm"
										/>
									) : null}
								</div>

								{/* Candidate Footer */}
								<div className="border-border-subtle bg-surface flex h-8 shrink-0 items-center justify-between gap-2 border-t px-2.5 text-[10.5px]">
									<span className="font-mono-num text-ink-muted text-[10px]">
										{cand.pixelSpec
											? `${cand.pixelSpec.params.targetW}×${cand.pixelSpec.params.targetH} px${
													cand.pixelSpec.params.cols > 1 || cand.pixelSpec.params.rows > 1
														? ` (${cand.pixelSpec.params.cols}×${cand.pixelSpec.params.rows})`
														: ''
												}`
											: cand.status === 'done'
												? tr('HD Raster')
												: cand.status}
									</span>
									{cand.status === 'done' && (
										<button
											type="button"
											onClick={() => {
												promoteBatchCandidateToLayer(cand.id)
												if (cand.promotedLayerId) return
											}}
											className={`flex h-6 items-center gap-1 rounded px-2 text-[10.5px] font-medium ${
												cand.promotedLayerId
													? 'bg-accent-soft text-accent border border-transparent'
													: 'ds-btn ds-btn-primary'
											}`}
										>
											{cand.promotedLayerId ? (
												<>
													<CheckCircle2 className="h-3 w-3" aria-hidden="true" />
													<span>{tr('In Layers')}</span>
												</>
											) : (
												<>
													<span>{tr('Promote to Layer')}</span>
													<ArrowUpRight className="h-3 w-3" aria-hidden="true" />
												</>
											)}
										</button>
									)}
								</div>
							</div>
						)
					})}
				</div>
			)}
		</div>
	)
}
