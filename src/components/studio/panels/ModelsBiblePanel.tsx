// OpenRouter Image Model Hub Panel
// --------------------------------
// Description: Left dock panel for Generate Studio & Batch modes: selects the active image model,
// pins shootout models for Multi-Model Batch comparison, and links directly to Sprite Forge.

import { ArrowRight, Pin, RefreshCw, Search, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { fetchOpenRouterModelCatalog, getEffectiveKey } from '../../../lib/aiClient'
import { DOMAIN_PROFILE_LIST } from '../../../lib/domainProfiles'
import {
	estimateModelImageCostUsd,
	formatShortModelLabel,
	getCachedOpenRouterModels
} from '../../../lib/openRouterModels'
import { formatUsd } from '../../../lib/pricing'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { useTr } from '../../../lib/i18n'

export function ModelsBiblePanel() {
	const tr = useTr()
	const settings = useStudioStore((s) => s.settings)
	const activeProfileId = useStudioStore((s) => getActiveDocument(s).domainProfile ?? 'freeform')
	const pinnedShootoutModels = useStudioStore((s) => s.pinnedShootoutModels)

	const updateSettings = useStudioStore((s) => s.updateSettings)
	const setDocumentDomainProfile = useStudioStore((s) => s.setDocumentDomainProfile)
	const togglePinnedShootoutModel = useStudioStore((s) => s.togglePinnedShootoutModel)
	const setGenerateStageMode = useStudioStore((s) => s.setGenerateStageMode)

	const [catalog, setCatalog] = useState(() => getCachedOpenRouterModels())
	const [loadingModels, setLoadingModels] = useState(false)
	const [query, setQuery] = useState('')

	const hasOpenRouterKey = Boolean(getEffectiveKey('openrouter', settings))

	useEffect(() => {
		if (!hasOpenRouterKey) return
		let cancelled = false
		setLoadingModels(true)
		void fetchOpenRouterModelCatalog(false)
			.then((next) => {
				if (!cancelled) setCatalog(next)
			})
			.catch(() => {
				// Keep cached curated list on network errors
			})
			.finally(() => {
				if (!cancelled) setLoadingModels(false)
			})
		return () => {
			cancelled = true
		}
	}, [hasOpenRouterKey])

	const handleRefreshModels = async () => {
		setLoadingModels(true)
		try {
			const next = await fetchOpenRouterModelCatalog(true)
			setCatalog(next)
		} finally {
			setLoadingModels(false)
		}
	}

	const filteredModels = useMemo(() => {
		const q = query.trim().toLowerCase()
		if (!q) return catalog.imageModels
		return catalog.imageModels.filter(
			(m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)
		)
	}, [catalog.imageModels, query])

	return (
		<div className="flex h-full flex-col gap-3 text-[11px]">
			{/* Creative Profile Selector */}
			<section className="shrink-0 space-y-1">
				<span className="text-ink-muted block text-[10px] font-semibold tracking-wide uppercase">
					{tr('Creative Profile')}
				</span>
				<select
					id="models-domain-profile"
					name="domainProfile"
					aria-label={tr('Creative profile')}
					value={activeProfileId}
					onChange={(e) =>
						setDocumentDomainProfile(e.target.value as (typeof DOMAIN_PROFILE_LIST)[number]['id'])
					}
					className="ds-select h-7 w-full px-2 text-[11px] font-medium"
				>
					{DOMAIN_PROFILE_LIST.map((p) => (
						<option key={p.id} value={p.id}>
							{p.shortLabel}
						</option>
					))}
				</select>
			</section>

			{/* OpenRouter Image Model Hub */}
			<section className="flex min-h-0 flex-1 flex-col gap-1.5">
				<div className="flex items-center justify-between">
					<span className="text-ink-muted text-[10px] font-semibold tracking-wide uppercase">
						{tr('Image Models (')}
						{filteredModels.length})
					</span>
					<div className="flex items-center gap-1">
						<span
							className="text-ink-faint font-mono-num text-[9.5px]"
							title={tr('Pinned models for Multi-Model Batch Shootout')}
						>
							{pinnedShootoutModels.length} {tr('pinned')}
						</span>
						<button
							type="button"
							aria-label={tr('Refresh OpenRouter model catalog')}
							title={tr('Refresh live OpenRouter /models catalog')}
							disabled={loadingModels}
							onClick={() => void handleRefreshModels()}
							className="hover:bg-hover text-ink-muted hover:text-ink rounded p-1 disabled:opacity-40"
						>
							<RefreshCw
								className={`h-3 w-3 ${loadingModels ? 'animate-spin' : ''}`}
								aria-hidden="true"
							/>
						</button>
					</div>
				</div>

				<div className="relative">
					<Search
						className="text-ink-faint pointer-events-none absolute top-1.5 left-2 h-3.5 w-3.5"
						aria-hidden="true"
					/>
					<input
						id="models-filter-input"
						name="modelsFilter"
						type="search"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder={tr('Filter models (nb3, flux, gpt…)')}
						className="bg-surface border-border-subtle h-7 w-full rounded border pr-2 pl-7 text-[11px]"
					/>
				</div>

				<div className="border-border-subtle bg-surface min-h-0 flex-1 divide-y overflow-y-auto rounded border">
					{filteredModels.slice(0, 60).map((m) => {
						const isActive = settings.model === m.id
						const isPinned = pinnedShootoutModels.includes(m.id)
						const unitCost = estimateModelImageCostUsd(m.id, 1)
						return (
							<div
								key={m.id}
								className={`border-border-subtle/60 flex items-center justify-between gap-1 px-2 py-1.5 ${
									isActive ? 'bg-accent-soft/70' : 'hover:bg-hover/60'
								}`}
							>
								<button
									type="button"
									aria-pressed={isActive}
									title={`${m.name} (${m.id})`}
									onClick={() => updateSettings({ model: m.id })}
									className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
								>
									<span
										className={`h-1.5 w-1.5 shrink-0 rounded-full ${
											isActive ? 'bg-accent' : 'bg-border-strong'
										}`}
									/>
									<span
										className={`truncate text-[11px] ${
											isActive ? 'text-accent-ink font-semibold' : 'text-ink'
										}`}
									>
										{m.name.replace(/^[^:]+:\s*/, '')}
									</span>
								</button>
								<div className="flex shrink-0 items-center gap-1">
									<span className="font-mono-num text-ink-faint text-[9.5px]">
										{formatUsd(unitCost)}
									</span>
									<button
										type="button"
										aria-pressed={isPinned}
										aria-label={`Pin ${formatShortModelLabel(m.id)} for shootout`}
										title={
											isPinned
												? tr('Pinned for Batch Model Shootout')
												: tr('Pin model for Batch Model Shootout (up to 4)')
										}
										onClick={() => togglePinnedShootoutModel(m.id)}
										className={`rounded p-0.5 transition-colors ${
											isPinned ? 'text-accent' : 'text-ink-faint hover:text-ink'
										}`}
									>
										<Pin className="h-3 w-3" aria-hidden="true" />
									</button>
								</div>
							</div>
						)
					})}
				</div>
			</section>

			{/* Direct Handoff to Full-Stage Sprite Forge */}
			<button
				type="button"
				onClick={() => setGenerateStageMode('pixel')}
				title={tr(
					'Open dedicated Sprite Forge workspace (Style Bible, Pack Anchors & Pixel Inspector)'
				)}
				className="border-border-subtle bg-surface hover:bg-hover flex shrink-0 items-center justify-between rounded-md border px-2.5 py-2 text-left transition-colors"
			>
				<span className="flex items-center gap-1.5 text-[11px] font-medium">
					<Sparkles className="text-accent h-3.5 w-3.5" aria-hidden="true" />
					<span>{tr('Sprite Forge')}</span>
				</span>
				<ArrowRight className="text-ink-muted h-3.5 w-3.5" aria-hidden="true" />
			</button>
		</div>
	)
}
