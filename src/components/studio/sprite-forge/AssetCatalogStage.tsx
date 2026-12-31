// Sprite Forge — Stage 3: Full 76-Item / 97-PNG Asset Catalog
// -----------------------------------------------------------
// Description: Complete Sunmill catalog browser with Vertical Slice (29) vs
// Full Pack (76) scope, 1×/3×/4× parallel worker selector, 1-call Prop Atlases
// (Nature 6 props, Village 8 props), $0 Reprocess All, category & status filters.

import {
	Check,
	Grid3X3,
	Loader2,
	Pin,
	RefreshCw,
	Search,
	Sparkles,
	Square,
	Star
} from 'lucide-react'
import { useMemo, useState } from 'react'
import {
	type CatalogItem,
	defaultProceduralIdle,
	estimateWorldApiCalls,
	WORLD_CATALOG,
	WORLD_CATEGORY_OPTIONS,
	WORLD_PROP_ATLAS_PRESETS,
	type WorldAssetCategory
} from '../../../lib/spriteCatalog'
import { getTemplateAssetUrl } from '../../../lib/spriteWorldGenerator'
import { worldImageKey } from '../../../lib/spriteWorldPersistence'
import { useSpriteWorldStore } from '../../../store/spriteWorldStore'
import { useTr } from '../../../lib/i18n'

type StatusFilter = 'all' | 'pending' | 'ready' | 'qa'

function CatalogCard({ item }: { item: CatalogItem }) {
	const tr = useTr()
	const slotState = useSpriteWorldStore((s) => s.assetStates[item.id])
	const processedUrl = useSpriteWorldStore((s) => s.images[worldImageKey('processed', item.id)])
	const selectedAssetId = useSpriteWorldStore((s) => s.selectedAssetId)
	const busyKeys = useSpriteWorldStore((s) => s.busyKeys)
	const batchRunning = useSpriteWorldStore((s) => s.batchRunning)

	const selectAsset = useSpriteWorldStore((s) => s.selectAsset)
	const generateSlot = useSpriteWorldStore((s) => s.generateSlot)

	const isSelected = selectedAssetId === item.id
	const isBusy = busyKeys.some((k) => k === item.id || k.startsWith(`${item.id}:`))
	const isReady = Boolean(processedUrl)
	const approved = Boolean(slotState?.approved)
	const pinned = Boolean(slotState?.pinnedAnchor)
	const qa = slotState?.qa
	const isFreeRecolor = item.family === 'recolor_variant' && !slotState?.isRecolorOverridden
	const isFreeIdle = defaultProceduralIdle(item, null) && !slotState?.isIdleOverridden

	const tplUrl = item.outputs[0] ? getTemplateAssetUrl(item.outputs[0]) : null
	const subsDone =
		item.subSpecs.length > 0
			? item.subSpecs.filter((sub) => Boolean(slotState?.subStates[sub.subId]?.hasProcessed)).length
			: 0

	return (
		<div
			onClick={() => selectAsset(item.id, null)}
			className={`bg-surface group flex cursor-pointer flex-col rounded-lg border p-2 transition-colors ${
				isSelected
					? 'border-border-strong ring-border-strong ring-1'
					: approved
						? 'border-success/35 hover:border-success/60'
						: 'border-border-subtle hover:border-border-strong'
			}`}
		>
			{/* Preview Box */}
			<div className="bg-well border-border-subtle relative flex h-24 items-center justify-center overflow-hidden rounded border p-1.5">
				{/* Top-left badges */}
				<div className="absolute top-1 left-1 z-10 flex items-center gap-0.5">
					{item.isHero && (
						<span
							title={tr('Hero Anchor')}
							className="bg-accent-soft text-accent-ink flex h-4 w-4 items-center justify-center rounded"
						>
							<Star className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
						</span>
					)}
					{pinned && (
						<span
							title={tr('Pinned Style Anchor')}
							className="bg-accent-soft text-accent-ink flex h-4 w-4 items-center justify-center rounded"
						>
							<Pin className="h-2.5 w-2.5" aria-hidden="true" />
						</span>
					)}
					{isFreeRecolor && (
						<span
							title={tr('$0 OKLab Recolor Variant')}
							className="bg-elevated text-ink-muted font-mono-num rounded px-1 text-[9px] font-semibold"
						>
							$0
						</span>
					)}
					{isFreeIdle && (
						<span
							title={tr('$0 Procedural Breathing Idle')}
							className="bg-elevated text-ink-muted font-mono-num rounded px-1 text-[9px] font-semibold"
						>
							$0
						</span>
					)}
				</div>

				{/* Top-right QA / Approved badges */}
				<div className="absolute top-1 right-1 z-10 flex items-center gap-1">
					{qa && (
						<span
							title={qa.notes.join('\n') || `QA: ${qa.status}`}
							className={`h-2 w-2 rounded-full ${
								qa.status === 'ok'
									? 'bg-success'
									: qa.status === 'warn'
										? 'bg-warning'
										: 'bg-danger'
							}`}
						/>
					)}
					{approved && (
						<span
							title={tr('Approved')}
							className="bg-success/15 text-success flex h-4 w-4 items-center justify-center rounded-full"
						>
							<Check className="h-2.5 w-2.5" aria-hidden="true" />
						</span>
					)}
				</div>

				{/* Image */}
				{isBusy ? (
					<Loader2 className="text-accent h-5 w-5 animate-spin" aria-hidden="true" />
				) : processedUrl ? (
					<img
						src={processedUrl}
						alt={item.label}
						className="max-h-20 max-w-full object-contain"
						style={{ imageRendering: 'pixelated' }}
					/>
				) : tplUrl ? (
					<img
						src={tplUrl}
						alt={`${item.label} template`}
						className="max-h-20 max-w-full object-contain opacity-35 transition-opacity group-hover:opacity-60"
						style={{ imageRendering: 'pixelated' }}
					/>
				) : (
					<span className="text-ink-muted text-[10px]">{tr('Turnaround')}</span>
				)}

				{/* Bottom-right dimensions / sub count */}
				<span className="bg-panel/85 text-ink-muted font-mono-num absolute right-1 bottom-1 rounded px-1 text-[9px]">
					{item.subSpecs.length > 0
						? `${subsDone}/${item.subSpecs.length}`
						: `${item.width}×${item.height}`}
				</span>
			</div>

			{/* Footer */}
			<div className="mt-1.5 flex items-center justify-between gap-1">
				<div className="min-w-0">
					<div className="text-ink truncate text-[11px] font-medium">{item.label}</div>
					<div className="text-ink-muted truncate text-[9.5px]">{item.category}</div>
				</div>
				<button
					type="button"
					disabled={isBusy || batchRunning}
					onClick={(e) => {
						e.stopPropagation()
						void generateSlot(item.id, { mode: 'fresh' })
					}}
					title={isReady ? `Regenerate ${item.label}` : `Forge ${item.label}`}
					className="bg-elevated border-border-subtle text-ink-muted hover:border-border-strong hover:text-accent flex h-6 w-6 shrink-0 items-center justify-center rounded border transition-colors disabled:opacity-40"
				>
					{isBusy ? (
						<Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
					) : (
						<Sparkles className="h-3 w-3" aria-hidden="true" />
					)}
				</button>
			</div>
		</div>
	)
}

export function AssetCatalogStage() {
	const tr = useTr()
	const assetStates = useSpriteWorldStore((s) => s.assetStates)
	const images = useSpriteWorldStore((s) => s.images)
	const batchConcurrency = useSpriteWorldStore((s) => s.batchConcurrency)
	const batchRunning = useSpriteWorldStore((s) => s.batchRunning)
	const reprocessingAll = useSpriteWorldStore((s) => s.reprocessingAll)

	const setBatchConcurrency = useSpriteWorldStore((s) => s.setBatchConcurrency)
	const runBatch = useSpriteWorldStore((s) => s.runBatch)
	const stopBatch = useSpriteWorldStore((s) => s.stopBatch)
	const generatePropAtlas = useSpriteWorldStore((s) => s.generatePropAtlas)
	const reprocessAllReady = useSpriteWorldStore((s) => s.reprocessAllReady)

	const [scope, setScope] = useState<'slice' | 'full'>('full')
	const [category, setCategory] = useState<WorldAssetCategory | 'all'>('all')
	const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
	const [query, setQuery] = useState('')

	const scopedItems = useMemo(
		() => (scope === 'slice' ? WORLD_CATALOG.filter((it) => it.inVerticalSlice) : WORLD_CATALOG),
		[scope]
	)

	const categoryCounts = useMemo(() => {
		const map: Record<string, { done: number; total: number }> = {
			all: { done: 0, total: scopedItems.length }
		}
		for (const opt of WORLD_CATEGORY_OPTIONS) {
			if (opt.id !== 'all') map[opt.id] = { done: 0, total: 0 }
		}
		for (const item of scopedItems) {
			const done = Boolean(images[worldImageKey('processed', item.id)])
			if (done) map.all!.done++
			const entry = map[item.category]
			if (entry) {
				entry.total++
				if (done) entry.done++
			}
		}
		return map
	}, [scopedItems, images])

	const filteredItems = useMemo(() => {
		const q = query.trim().toLowerCase()
		return scopedItems.filter((item) => {
			if (category !== 'all' && item.category !== category) return false
			const ready = Boolean(images[worldImageKey('processed', item.id)])
			const qa = assetStates[item.id]?.qa
			if (statusFilter === 'pending' && ready) return false
			if (statusFilter === 'ready' && !ready) return false
			if (statusFilter === 'qa' && (!qa || qa.status === 'ok')) return false
			if (q) {
				const hay = `${item.label} ${item.id} ${item.category} ${item.promptHint}`.toLowerCase()
				if (!hay.includes(q)) return false
			}
			return true
		})
	}, [scopedItems, category, statusFilter, query, images, assetStates])

	const pendingInView = useMemo(
		() => filteredItems.filter((it) => !images[worldImageKey('processed', it.id)]),
		[filteredItems, images]
	)
	const estCalls = useMemo(
		() => estimateWorldApiCalls(pendingInView, assetStates),
		[pendingInView, assetStates]
	)

	const readyRawCount = useMemo(
		() =>
			WORLD_CATALOG.filter((it) => {
				if (it.subSpecs.length > 0) {
					return it.subSpecs.some((s) => Boolean(images[worldImageKey('raw', it.id, s.subId)]))
				}
				return Boolean(images[worldImageKey('raw', it.id)])
			}).length,
		[images]
	)

	const sliceCount = useMemo(() => WORLD_CATALOG.filter((it) => it.inVerticalSlice).length, [])

	return (
		<div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
			{/* Top Bar: Scope + Parallel + Batch Action */}
			<div className="border-border-subtle bg-panel/60 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2">
				<div className="flex flex-wrap items-center gap-2">
					<div className="ds-segmented">
						<button
							type="button"
							aria-pressed={scope === 'slice'}
							onClick={() => setScope('slice')}
							className="ds-segmented-btn h-6 px-2.5 text-[11px]"
						>
							{tr('Vertical Slice (')}
							{sliceCount})
						</button>
						<button
							type="button"
							aria-pressed={scope === 'full'}
							onClick={() => setScope('full')}
							className="ds-segmented-btn h-6 px-2.5 text-[11px]"
						>
							{tr('Full Pack (')}
							{WORLD_CATALOG.length})
						</button>
					</div>

					<div className="bg-well border-border-subtle flex h-6 items-center gap-1 rounded border px-1.5">
						<Search className="text-ink-muted h-3 w-3 shrink-0" aria-hidden="true" />
						<input
							id="sf-catalog-search"
							name="catalogSearch"
							type="text"
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							placeholder={tr('Filter assets…')}
							className="text-ink placeholder:text-ink-muted w-28 bg-transparent text-[11px] outline-none"
						/>
					</div>

					<div className="ds-segmented">
						{(['all', 'pending', 'ready', 'qa'] as const).map((st) => (
							<button
								key={st}
								type="button"
								aria-pressed={statusFilter === st}
								onClick={() => setStatusFilter(st)}
								className="ds-segmented-btn h-6 px-2 text-[10.5px] capitalize"
							>
								{st === 'qa' ? tr('QA') : st}
							</button>
						))}
					</div>
				</div>

				<div className="flex items-center gap-2">
					<div className="ds-segmented" title={tr('Parallel AI workers')}>
						{([1, 3, 4] as const).map((n) => (
							<button
								key={n}
								type="button"
								aria-pressed={batchConcurrency === n}
								onClick={() => setBatchConcurrency(n)}
								className="ds-segmented-btn font-mono-num h-6 px-2 text-[10.5px]"
							>
								{n}×
							</button>
						))}
					</div>

					{batchRunning ? (
						<button
							type="button"
							onClick={stopBatch}
							className="ds-btn ds-btn-danger h-7 gap-1.5 px-3 text-[11px]"
						>
							<Square className="h-3 w-3 fill-current" aria-hidden="true" />
							<span>{tr('Stop')}</span>
						</button>
					) : (
						<button
							type="button"
							disabled={pendingInView.length === 0}
							onClick={() => void runBatch(pendingInView.map((it) => it.id))}
							className="ds-btn ds-btn-primary h-7 gap-1.5 px-3 text-[11px] disabled:opacity-45"
						>
							<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
							<span>
								{tr('Forge Remaining (')}
								{pendingInView.length} · ~{estCalls} {tr('calls)')}
							</span>
						</button>
					)}
				</div>
			</div>

			{/* Secondary Filter Strip: Categories + 1-Call Prop Atlases + $0 Reprocess */}
			<div className="border-border-subtle bg-panel/35 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3.5 py-1.5">
				<div className="flex flex-wrap items-center gap-1">
					{WORLD_CATEGORY_OPTIONS.map((opt) => {
						const counts = categoryCounts[opt.id] ?? { done: 0, total: 0 }
						const active = category === opt.id
						return (
							<button
								key={opt.id}
								type="button"
								onClick={() => setCategory(opt.id)}
								className={`flex h-6 items-center gap-1 rounded px-2 text-[10.5px] transition-colors ${
									active
										? 'bg-accent-soft text-accent-ink font-medium'
										: 'text-ink-muted hover:bg-hover hover:text-ink'
								}`}
							>
								<span>{opt.label}</span>
								<span className="font-mono-num text-[9.5px] opacity-75">
									{counts.done}/{counts.total}
								</span>
							</button>
						)
					})}
				</div>

				<div className="flex flex-wrap items-center gap-1.5">
					<button
						type="button"
						disabled={batchRunning}
						onClick={() => void generatePropAtlas('nature_small')}
						title={tr('Generate 6 small nature props in a single co-scaled API call')}
						className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10.5px]"
					>
						<Grid3X3 className="text-accent h-3 w-3" aria-hidden="true" />
						<span>
							{tr('Atlas Nature (')}
							{WORLD_PROP_ATLAS_PRESETS.nature_small.length})
						</span>
					</button>
					<button
						type="button"
						disabled={batchRunning}
						onClick={() => void generatePropAtlas('village_small')}
						title={tr('Generate 8 small village props in a single co-scaled API call')}
						className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10.5px]"
					>
						<Grid3X3 className="text-accent h-3 w-3" aria-hidden="true" />
						<span>
							{tr('Atlas Village (')}
							{WORLD_PROP_ATLAS_PRESETS.village_small.length})
						</span>
					</button>
					<button
						type="button"
						disabled={reprocessingAll || readyRawCount === 0}
						onClick={() => void reprocessAllReady()}
						title={tr(
							'Re-run $0 pixel post-pipeline on all cached renders with current Style Bible'
						)}
						className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10.5px] disabled:opacity-45"
					>
						<RefreshCw
							className={`h-3 w-3 ${reprocessingAll ? 'animate-spin' : ''}`}
							aria-hidden="true"
						/>
						<span>{tr('Reprocess ($0)')}</span>
					</button>
				</div>
			</div>

			{/* Asset Grid */}
			<div className="min-h-0 flex-1 overflow-y-auto p-3.5">
				{filteredItems.length === 0 ? (
					<div className="text-ink-muted flex h-40 items-center justify-center text-[12px]">
						{tr('No assets match the current filter.')}
					</div>
				) : (
					<div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-2.5">
						{filteredItems.map((item) => (
							<CatalogCard key={item.id} item={item} />
						))}
					</div>
				)}
			</div>
		</div>
	)
}
