// OpenRouter Model Hub & Style Bible / 5-Tone OKLab Ramps Panel
// -------------------------------------------------------------
// Description: Left dock panel for the Generate persona combining live/curated OpenRouter
// image-model selection & shootout pinning, Domain Profile switching, and sprite_creator
// Style Bible 5-tone hue-shifted OKLab palette ramps.

import { AlertTriangle, Pin, Plus, RefreshCw, Search, Sparkles, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { fetchOpenRouterModelCatalog, getEffectiveKey } from '../../../lib/aiClient'
import { DOMAIN_PROFILE_LIST, DOMAIN_PROFILES } from '../../../lib/domainProfiles'
import {
	DEFAULT_COZY_16_STYLE_BIBLE,
	expandRampTo5HueShifted,
	normalizeHex
} from '../../../lib/oklabPalette'
import {
	estimateModelImageCostUsd,
	formatShortModelLabel,
	getCachedOpenRouterModels
} from '../../../lib/openRouterModels'
import { formatUsd } from '../../../lib/pricing'
import type { DomainProfileId, StyleBible } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'

export function ModelsBiblePanel() {
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const settings = useStudioStore((s) => s.settings)
	const brushColor = useStudioStore((s) => s.brushColor)
	const busyJob = useStudioStore((s) => s.busyJob)
	const pinnedShootoutModels = useStudioStore((s) => s.pinnedShootoutModels)

	const updateSettings = useStudioStore((s) => s.updateSettings)
	const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen)
	const setBrush = useStudioStore((s) => s.setBrush)
	const togglePinnedShootoutModel = useStudioStore((s) => s.togglePinnedShootoutModel)
	const setDocumentDomainProfile = useStudioStore((s) => s.setDocumentDomainProfile)
	const setDocumentPixelArtMode = useStudioStore((s) => s.setDocumentPixelArtMode)
	const updateDocumentStyleBible = useStudioStore((s) => s.updateDocumentStyleBible)
	const expandDocumentStyleBibleRamps = useStudioStore((s) => s.expandDocumentStyleBibleRamps)
	const analyzeDocumentStyleBible = useStudioStore((s) => s.analyzeDocumentStyleBible)

	const [catalog, setCatalog] = useState(() => getCachedOpenRouterModels())
	const [loadingModels, setLoadingModels] = useState(false)
	const [query, setQuery] = useState('')
	const [analyzeOpen, setAnalyzeOpen] = useState(false)
	const [loreNotes, setLoreNotes] = useState('')
	const [visionModel, setVisionModel] = useState('google/gemini-2.5-flash')
	const [addingRamp, setAddingRamp] = useState(false)
	const [newRampName, setNewRampName] = useState('')
	const [newRampSeedHex, setNewRampSeedHex] = useState('#c4681e')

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

	const profileId: DomainProfileId = activeDoc.domainProfile ?? 'freeform'
	const profile = DOMAIN_PROFILES[profileId] ?? DOMAIN_PROFILES.freeform
	const activeBible: StyleBible =
		activeDoc.styleBible ?? profile.defaultStyleBible ?? DEFAULT_COZY_16_STYLE_BIBLE

	const handleAddRamp = () => {
		const cleanName = newRampName.trim() || `ramp-${activeBible.paletteRamps.length + 1}`
		const hex = normalizeHex(newRampSeedHex) || '#c4681e'
		const colors = expandRampTo5HueShifted([hex])
		const nextRamps = [...activeBible.paletteRamps, { name: cleanName, colors }]
		updateDocumentStyleBible(
			{
				...activeBible,
				paletteRamps: nextRamps,
				flatPalette: nextRamps.flatMap((r) => r.colors)
			},
			true
		)
		setNewRampName('')
		setAddingRamp(false)
	}

	return (
		<div className="space-y-3 text-[11px]">
			{/* Domain Profile & Nearest-Neighbor Pixel Toggle */}
			<section className="space-y-1.5">
				<div className="flex items-center justify-between">
					<span className="text-ink-muted text-[10px] font-semibold tracking-wide uppercase">
						Domain Profile
					</span>
					<button
						type="button"
						aria-pressed={Boolean(activeDoc.pixelArtMode)}
						title="Toggle crisp integer GL_NEAREST pixel-art viewport mode"
						onClick={() => setDocumentPixelArtMode(!activeDoc.pixelArtMode)}
						className={`h-5 rounded border px-1.5 font-mono text-[9.5px] ${
							activeDoc.pixelArtMode
								? 'bg-accent-soft border-accent text-accent font-semibold'
								: 'border-border-subtle text-ink-muted hover:bg-hover'
						}`}
					>
						GL_NEAREST {activeDoc.pixelArtMode ? 'ON' : 'OFF'}
					</button>
				</div>
				<select
					aria-label="Domain Profile"
					value={profileId}
					onChange={(e) => setDocumentDomainProfile(e.target.value as DomainProfileId)}
					className="bg-surface border-border-subtle h-7 w-full rounded border px-2 text-[11px] font-medium"
				>
					{DOMAIN_PROFILE_LIST.map((p) => (
						<option key={p.id} value={p.id}>
							{p.label}
						</option>
					))}
				</select>
			</section>

			{/* OpenRouter Image Model Hub */}
			<section className="border-border-subtle space-y-1.5 border-t pt-2.5">
				<div className="flex items-center justify-between">
					<span className="text-ink-muted text-[10px] font-semibold tracking-wide uppercase">
						Image Models ({filteredModels.length})
					</span>
					<div className="flex items-center gap-1">
						<span
							className="text-ink-faint font-mono text-[9.5px]"
							title="Pinned models for Multi-Model Batch Shootout"
						>
							{pinnedShootoutModels.length} pinned
						</span>
						<button
							type="button"
							aria-label="Refresh OpenRouter model catalog"
							title="Refresh live OpenRouter /models catalog"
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
						type="search"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="Filter models (nb3, flux, gpt…)"
						className="bg-surface border-border-subtle h-6 w-full rounded border pr-2 pl-7 text-[11px]"
					/>
				</div>

				<div className="border-border-subtle bg-surface max-h-40 divide-y overflow-y-auto rounded border">
					{filteredModels.slice(0, 40).map((m) => {
						const isActive = settings.model === m.id
						const isPinned = pinnedShootoutModels.includes(m.id)
						const unitCost = estimateModelImageCostUsd(m.id, 1)
						return (
							<div
								key={m.id}
								className={`border-border-subtle/60 flex items-center justify-between gap-1 px-1.5 py-1 ${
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
												? 'Pinned for Batch Model Shootout'
												: 'Pin model for Batch Model Shootout (up to 4)'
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

			{/* Style Bible & 5-Tone Hue-Shifted OKLab Ramps */}
			<section className="border-border-subtle space-y-2 border-t pt-2.5">
				<div className="flex items-center justify-between gap-1">
					<span
						className="text-ink-muted truncate text-[10px] font-semibold tracking-wide uppercase"
						title={activeBible.summary}
					>
						Style Bible · {activeBible.paletteRamps.length} Ramps
					</span>
					<div className="flex shrink-0 items-center gap-1">
						<button
							type="button"
							title="Expand all palette ramps to 5 hue-shifted OKLab tones ($0)"
							onClick={expandDocumentStyleBibleRamps}
							className="border-border-subtle bg-surface hover:bg-hover flex h-5 items-center gap-1 rounded border px-1.5 text-[10px]"
						>
							<Wand2 className="h-2.5 w-2.5" aria-hidden="true" />
							<span>5-Tone</span>
						</button>
						<button
							type="button"
							aria-expanded={analyzeOpen}
							title="Synthesize Style Bible & 5-tone ramps from References via Vision AI"
							onClick={() => setAnalyzeOpen((v) => !v)}
							className={`flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium ${
								analyzeOpen
									? 'bg-accent-soft border-accent text-accent'
									: 'border-border-subtle bg-surface hover:bg-hover'
							}`}
						>
							<Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
							<span>Analyze</span>
						</button>
					</div>
				</div>

				{analyzeOpen && (
					<div className="border-border-subtle bg-surface space-y-1.5 rounded border p-2">
						<textarea
							rows={2}
							value={loreNotes}
							onChange={(e) => setLoreNotes(e.target.value)}
							placeholder="World brief / art rules (analyzes enabled Refs)…"
							className="bg-panel border-border-subtle w-full resize-none rounded border p-1.5 text-[11px]"
						/>
						<div className="flex items-center gap-1.5">
							<select
								aria-label="Vision model"
								value={visionModel}
								onChange={(e) => setVisionModel(e.target.value)}
								className="bg-panel border-border-subtle h-6 min-w-0 flex-1 rounded border px-1.5 text-[10.5px]"
							>
								{catalog.visionModels.slice(0, 12).map((vm) => (
									<option key={vm.id} value={vm.id}>
										{vm.name}
									</option>
								))}
							</select>
							{hasOpenRouterKey ? (
								<button
									type="button"
									disabled={Boolean(busyJob)}
									onClick={() => void analyzeDocumentStyleBible(loreNotes, visionModel)}
									className="ds-btn ds-btn-primary h-6 shrink-0 px-2 text-[10.5px]"
								>
									Run
								</button>
							) : (
								<button
									type="button"
									onClick={() => setSettingsOpen(true)}
									className="bg-accent-soft text-accent border-accent/40 h-6 shrink-0 rounded border px-2 text-[10px] font-medium"
								>
									Add Key
								</button>
							)}
						</div>
					</div>
				)}

				{activeBible.contradictions.length > 0 && (
					<div className="space-y-1">
						{activeBible.contradictions.slice(0, 3).map((c, idx) => (
							<div
								key={`${c.aspect}-${idx}`}
								title={`${c.issue} → ${c.suggestedResolution}`}
								className="bg-accent-soft/60 border-accent/40 text-accent-ink flex items-center gap-1.5 rounded border px-1.5 py-1 text-[10px]"
							>
								<AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
								<span className="truncate">
									<strong>{c.aspect}:</strong> {c.issue}
								</span>
							</div>
						))}
					</div>
				)}

				{/* Outline Policy Row */}
				<div className="flex items-center justify-between gap-1.5">
					<span className="text-ink-muted text-[10.5px]">Outline</span>
					<div className="flex items-center gap-1">
						<select
							aria-label="Outline style"
							value={activeBible.outlineStyle}
							onChange={(e) =>
								updateDocumentStyleBible(
									{
										...activeBible,
										outlineStyle: e.target.value as StyleBible['outlineStyle']
									},
									true
								)
							}
							className="bg-surface border-border-subtle h-6 rounded border px-1.5 text-[10.5px]"
						>
							<option value="tinted_dark">Tinted Dark</option>
							<option value="pure_black">Pure Black</option>
							<option value="none">None</option>
						</select>
						<input
							type="color"
							aria-label="Outline color"
							value={activeBible.outlineColor || '#1e191c'}
							onChange={(e) =>
								updateDocumentStyleBible({ ...activeBible, outlineColor: e.target.value }, false)
							}
							className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent"
						/>
					</div>
				</div>

				{/* Clickable 5-Tone OKLab Ramps */}
				<div className="max-h-60 space-y-1 overflow-y-auto pr-0.5">
					{activeBible.paletteRamps.map((ramp, rIdx) => (
						<div
							key={`${ramp.name}-${rIdx}`}
							className="border-border-subtle/70 bg-surface flex items-center justify-between gap-1.5 rounded border px-1.5 py-1"
						>
							<span className="text-ink-muted w-16 shrink-0 truncate font-mono text-[10px]">
								{ramp.name}
							</span>
							<div className="grid flex-1 grid-cols-5 gap-0.5">
								{ramp.colors.map((hex, cIdx) => {
									const selected = brushColor.toLowerCase() === hex.toLowerCase()
									return (
										<button
											key={`${hex}-${cIdx}`}
											type="button"
											aria-label={`${ramp.name} tone ${cIdx + 1} (${hex})`}
											title={`${ramp.name} #${cIdx + 1} · ${hex.toUpperCase()} (Click to set Brush / Pixel Pencil color)`}
											onClick={() => setBrush({ color: hex })}
											style={{ backgroundColor: hex }}
											className={`h-4 rounded-[2px] border transition-transform ${
												selected
													? 'border-accent ring-accent z-10 scale-110 ring-1'
													: 'border-black/20 hover:scale-105'
											}`}
										/>
									)
								})}
							</div>
						</div>
					))}
				</div>

				{addingRamp ? (
					<div className="border-border-subtle bg-surface flex items-center gap-1 rounded border p-1.5">
						<input
							type="text"
							value={newRampName}
							onChange={(e) => setNewRampName(e.target.value)}
							placeholder="ramp name"
							className="bg-panel border-border-subtle h-6 min-w-0 flex-1 rounded border px-1.5 text-[10.5px]"
						/>
						<input
							type="color"
							aria-label="Seed color"
							value={newRampSeedHex}
							onChange={(e) => setNewRampSeedHex(e.target.value)}
							className="h-5 w-6 shrink-0 cursor-pointer border-0 bg-transparent"
						/>
						<button
							type="button"
							onClick={handleAddRamp}
							className="ds-btn ds-btn-primary h-6 shrink-0 px-2 text-[10px]"
						>
							Add
						</button>
					</div>
				) : (
					<button
						type="button"
						onClick={() => setAddingRamp(true)}
						className="border-border-subtle hover:bg-hover text-ink-muted hover:text-ink flex h-6 w-full items-center justify-center gap-1 rounded border text-[10.5px]"
					>
						<Plus className="h-3 w-3" aria-hidden="true" />
						<span>Add 5-Tone Ramp ($0)</span>
					</button>
				)}
			</section>
		</div>
	)
}
