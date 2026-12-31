// Live Editorial Print Preflight & CMYK Soft-Proof Dock Panel (M3)
// ----------------------------------------------------------------
// Description: Real-time press readiness scanner covering Overset Text, Low Effective PPI,
// Short Bleed, Empty Picture Frames, High Ink TAC / Out-of-Gamut Swatches, Unbundled Fonts, and
// AI Guides—paired with 1-click jump-to-issue, 1-click Auto-Fix, and GPU CMYK Soft-Proof controls.

import {
	AlertCircle,
	AlertTriangle,
	CheckCircle2,
	Eye,
	Flame,
	Info,
	ShieldAlert,
	Sparkles,
	Wrench
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
	CMYK_PROFILE_LIST,
	CMYK_PROFILES,
	getEffectivePrintSettings,
	runEditorialPreflight,
	type CmykProfileId,
	type PreflightIssue
} from '../../../lib/editorial'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { useTr } from '../../../lib/i18n'

type SeverityFilter = 'all' | 'error' | 'warning'

export function PreflightPanel() {
	const tr = useTr()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const selectLayer = useStudioStore((s) => s.selectLayer)
	const jumpToSpreadOnCanvas = useStudioStore((s) => s.jumpToSpreadOnCanvas)
	const updateCmykSoftProof = useStudioStore((s) => s.updateCmykSoftProof)
	const applyPreflightQuickFix = useStudioStore((s) => s.applyPreflightQuickFix)

	const [filter, setFilter] = useState<SeverityFilter>('all')
	const ps = useMemo(() => getEffectivePrintSettings(activeDoc), [activeDoc])
	const cmyk = ps.cmykSoftProof
	const [tacDraft, setTacDraft] = useState<string | null>(null)

	useEffect(() => {
		setTacDraft(null)
	}, [cmyk.tacLimitPct])

	const report = useMemo(() => runEditorialPreflight(activeDoc), [activeDoc])

	const visibleIssues = useMemo(() => {
		if (filter === 'all') return report.issues
		return report.issues.filter((i) => i.severity === filter)
	}, [report.issues, filter])

	const handleSelectProfile = (profile: CmykProfileId) => {
		if (profile === 'none') {
			updateCmykSoftProof({
				enabled: false,
				profile: 'none',
				showGamutWarning: false,
				showTacHeatmap: false
			})
			return
		}
		const spec = CMYK_PROFILES[profile]
		updateCmykSoftProof({
			enabled: true,
			profile,
			tacLimitPct: spec.recommendedTacPct
		})
	}

	const handleToggleProof = () => {
		if (cmyk.enabled && cmyk.profile !== 'none') {
			updateCmykSoftProof({ enabled: false })
		} else {
			const nextProfile = cmyk.profile === 'none' ? 'fogra39' : cmyk.profile
			updateCmykSoftProof({ enabled: true, profile: nextProfile })
		}
	}

	const handleToggleGamut = () => {
		const nextOn = !(cmyk.enabled && cmyk.showGamutWarning)
		updateCmykSoftProof({
			enabled: nextOn ? true : cmyk.enabled,
			profile: cmyk.profile === 'none' ? 'fogra39' : cmyk.profile,
			showGamutWarning: nextOn,
			...(nextOn ? { showTacHeatmap: false } : {})
		})
	}

	const handleToggleTac = () => {
		const nextOn = !(cmyk.enabled && cmyk.showTacHeatmap)
		updateCmykSoftProof({
			enabled: nextOn ? true : cmyk.enabled,
			profile: cmyk.profile === 'none' ? 'fogra39' : cmyk.profile,
			showTacHeatmap: nextOn,
			...(nextOn ? { showGamutWarning: false } : {})
		})
	}

	const handleTacCommit = () => {
		if (tacDraft === null) return
		const parsed = Number(tacDraft)
		setTacDraft(null)
		if (!Number.isFinite(parsed)) return
		const clamped = Math.max(180, Math.min(360, Math.round(parsed)))
		if (clamped !== cmyk.tacLimitPct) {
			updateCmykSoftProof({ tacLimitPct: clamped })
		}
	}

	const handleJumpToIssue = (issue: PreflightIssue) => {
		if (issue.pageId) {
			jumpToSpreadOnCanvas(issue.pageId)
		}
		if (issue.layerId) {
			selectLayer(issue.layerId)
		}
	}

	const activeProfileSpec =
		cmyk.profile !== 'none' ? CMYK_PROFILES[cmyk.profile] : CMYK_PROFILES.fogra39

	return (
		<div className="flex h-full min-h-0 flex-col text-[11px]">
			{/* Live Status Header */}
			<div className="border-border-subtle flex shrink-0 items-center justify-between gap-2 border-b px-2.5 py-2">
				<div className="flex min-w-0 items-center gap-1.5">
					{report.status === 'clean' ? (
						<CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#2f7d4d]" aria-hidden="true" />
					) : report.status === 'errors' ? (
						<AlertCircle className="text-danger h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					) : (
						<AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#c4681e]" aria-hidden="true" />
					)}
					<span className="text-ink truncate font-semibold">
						{report.status === 'clean'
							? tr('Print Ready')
							: report.errorCount > 0
								? `${report.errorCount} Error${report.errorCount > 1 ? 's' : ''}`
								: `${report.warningCount} Warning${report.warningCount > 1 ? 's' : ''}`}
					</span>
				</div>
				<div className="font-mono-num flex shrink-0 items-center gap-1 text-[9.5px]">
					{report.errorCount > 0 && (
						<span className="bg-danger/15 text-danger rounded-full px-1.5 py-0.5 font-semibold">
							{report.errorCount}E
						</span>
					)}
					{report.warningCount > 0 && (
						<span className="bg-accent-soft text-accent-ink rounded-full px-1.5 py-0.5 font-semibold">
							{report.warningCount}W
						</span>
					)}
					{report.infoCount > 0 && (
						<span className="bg-elevated text-ink-muted rounded-full px-1.5 py-0.5">
							{report.infoCount}I
						</span>
					)}
				</div>
			</div>

			{/* Live WebGL2 CMYK Soft-Proof Controls */}
			<div className="border-border-subtle bg-well/35 shrink-0 space-y-1.5 border-b px-2.5 py-2">
				<div className="flex items-center justify-between gap-1.5">
					<span className="text-ink-muted text-[9.5px] font-semibold tracking-wider uppercase">
						{tr('CMYK Soft-Proof')}
					</span>
					<button
						type="button"
						aria-pressed={cmyk.enabled && cmyk.profile !== 'none'}
						onClick={handleToggleProof}
						className={`flex h-5 items-center gap-1 rounded px-1.5 text-[9.5px] font-medium transition-colors ${
							cmyk.enabled && cmyk.profile !== 'none'
								? 'bg-accent-soft text-accent-ink'
								: 'bg-surface border-border-subtle text-ink-muted hover:bg-hover border'
						}`}
					>
						<Eye className="h-2.5 w-2.5" aria-hidden="true" />
						<span>{cmyk.enabled && cmyk.profile !== 'none' ? tr('Live') : tr('Off')}</span>
					</button>
				</div>

				<div className="grid grid-cols-[1fr_64px] gap-1.5">
					<select
						aria-label={tr('CMYK press profile')}
						value={cmyk.enabled ? cmyk.profile : 'none'}
						onChange={(e) => handleSelectProfile(e.target.value as CmykProfileId)}
						className="bg-surface border-border-subtle h-6 min-w-0 rounded border px-1.5 text-[10px]"
					>
						<option value="none">{tr('sRGB (Proof Off)')}</option>
						{CMYK_PROFILE_LIST.map((p) => (
							<option key={p.id} value={p.id}>
								{p.name}
							</option>
						))}
					</select>
					<label
						className="relative flex items-center"
						title={tr('Total Ink Coverage (TAC) threshold %')}
					>
						<input
							type="number"
							aria-label={tr('Ink TAC limit percent')}
							min={180}
							max={360}
							step={10}
							value={tacDraft ?? String(cmyk.tacLimitPct ?? activeProfileSpec.recommendedTacPct)}
							onChange={(e) => setTacDraft(e.target.value)}
							onBlur={handleTacCommit}
							onKeyDown={(e) => {
								if (e.key === 'Enter') handleTacCommit()
							}}
							className="bg-surface border-border-subtle font-mono-num h-6 w-full rounded border pr-4 pl-1.5 text-[10px]"
						/>
						<span className="text-ink-faint pointer-events-none absolute right-1.5 text-[9px]">
							%
						</span>
					</label>
				</div>

				<div className="grid grid-cols-3 gap-1">
					<button
						type="button"
						aria-pressed={Boolean(cmyk.enabled && cmyk.simulatePaperWhite)}
						onClick={() =>
							updateCmykSoftProof({
								enabled: true,
								profile: cmyk.profile === 'none' ? 'fogra39' : cmyk.profile,
								simulatePaperWhite: !cmyk.simulatePaperWhite
							})
						}
						title={tr('Simulate press paper white tint')}
						className={`flex h-6 items-center justify-center gap-1 rounded border text-[9.5px] font-medium transition-colors ${
							cmyk.enabled && cmyk.simulatePaperWhite
								? 'bg-accent-soft text-accent-ink border-transparent'
								: 'border-border-subtle bg-surface text-ink-muted hover:bg-hover'
						}`}
					>
						<Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
						<span>{tr('Paper')}</span>
					</button>
					<button
						type="button"
						aria-pressed={Boolean(cmyk.enabled && cmyk.showGamutWarning)}
						onClick={handleToggleGamut}
						title={tr('Highlight unprintable RGB colors with amber/teal diagonal hatch')}
						className={`flex h-6 items-center justify-center gap-1 rounded border text-[9.5px] font-medium transition-colors ${
							cmyk.enabled && cmyk.showGamutWarning
								? 'bg-accent-soft text-accent-ink border-transparent'
								: 'border-border-subtle bg-surface text-ink-muted hover:bg-hover'
						}`}
					>
						<ShieldAlert className="h-2.5 w-2.5" aria-hidden="true" />
						<span>{tr('Gamut')}</span>
					</button>
					<button
						type="button"
						aria-pressed={Boolean(cmyk.enabled && cmyk.showTacHeatmap)}
						onClick={handleToggleTac}
						title={`Highlight pixels exceeding ${cmyk.tacLimitPct ?? 300}% total ink coverage`}
						className={`flex h-6 items-center justify-center gap-1 rounded border text-[9.5px] font-medium transition-colors ${
							cmyk.enabled && cmyk.showTacHeatmap
								? 'bg-danger/15 text-danger border-transparent font-semibold'
								: 'border-border-subtle bg-surface text-ink-muted hover:bg-hover'
						}`}
					>
						<Flame className="h-2.5 w-2.5" aria-hidden="true" />
						<span>TAC</span>
					</button>
				</div>
			</div>

			{/* Severity Filter Strip */}
			{report.issues.length > 0 && (
				<div className="border-border-subtle flex shrink-0 items-center gap-1 border-b px-2.5 py-1.5">
					<div
						className="ds-segmented grid w-full grid-cols-3"
						role="group"
						aria-label={tr('Filter preflight issues')}
					>
						{(
							[
								['all', `All (${report.issues.length})`],
								['error', `Errors (${report.errorCount})`],
								['warning', `Warn (${report.warningCount})`]
							] as const
						).map(([id, label]) => (
							<button
								key={id}
								type="button"
								aria-pressed={filter === id}
								onClick={() => setFilter(id)}
								className="ds-segmented-btn h-5 px-1 text-[9.5px]"
							>
								{label}
							</button>
						))}
					</div>
				</div>
			)}

			{/* Scrollable Preflight Issues Feed */}
			<div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
				{visibleIssues.length === 0 ? (
					<div className="text-ink-muted flex flex-col items-center justify-center gap-1.5 py-8 text-center">
						<CheckCircle2 className="h-6 w-6 text-[#2f7d4d]" aria-hidden="true" />
						<span className="text-ink font-medium">
							{report.issues.length === 0 ? tr('No print issues') : tr('No matching issues')}
						</span>
					</div>
				) : (
					visibleIssues.map((issue) => (
						<div
							key={issue.id}
							className="border-border-subtle bg-surface/85 hover:bg-hover/55 rounded-md border p-2 transition-colors"
						>
							<button
								type="button"
								onClick={() => handleJumpToIssue(issue)}
								className="flex w-full items-start gap-1.5 text-left"
							>
								{issue.severity === 'error' ? (
									<AlertCircle
										className="text-danger mt-0.5 h-3.5 w-3.5 shrink-0"
										aria-hidden="true"
									/>
								) : issue.severity === 'warning' ? (
									<AlertTriangle
										className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#c4681e]"
										aria-hidden="true"
									/>
								) : (
									<Info className="text-ink-muted mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
								)}
								<div className="min-w-0 flex-1">
									<div className="text-ink truncate text-[10.5px] leading-tight font-semibold">
										{issue.title}
									</div>
									<div className="text-ink-muted mt-0.5 text-[9.5px] leading-snug">
										{issue.detail}
									</div>
								</div>
							</button>

							{issue.quickFix && (
								<div className="mt-1.5 flex items-center justify-end">
									<button
										type="button"
										onClick={() => applyPreflightQuickFix(issue)}
										className="ds-btn ds-btn-secondary h-5.5 gap-1 px-2 text-[9.5px]"
									>
										<Wrench className="h-2.5 w-2.5" aria-hidden="true" />
										<span>{issue.quickFix.label}</span>
									</button>
								</div>
							)}
						</div>
					))
				)}
			</div>
		</div>
	)
}
