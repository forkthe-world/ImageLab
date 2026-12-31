import {
	ChevronDown,
	Copy,
	Eye,
	Grid3X3,
	Layers,
	Loader2,
	Lock,
	Map as MapIcon,
	Pin,
	Play,
	Plus,
	RefreshCw,
	SlidersHorizontal,
	Sparkles,
	Square,
	Trash2,
	Unlock,
	Upload,
	X
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { PIXEL_PRESET_FORMATS } from '../../../lib/domainProfiles'
import { formatUsd } from '../../../lib/pricing'
import {
	SPRITE_CATEGORY_OPTIONS,
	type SpriteCardCategory,
	type SpriteCardKind,
	type SpriteForgeCard
} from '../../../lib/spriteForge'
import { useSpriteForgeStore, type PropAtlasItemInput } from '../../../store/spriteForgeStore'
import { pickImageDataUrls } from './pickImageFiles'
import { useTr } from '../../../lib/i18n'

const DEFAULT_PROP_ATLAS_ROWS: PropAtlasItemInput[] = [
	{ name: 'Copper Lantern', prompt: 'warm glowing hanging copper village lantern', w: 16, h: 16 },
	{
		name: 'Oak Barrel',
		prompt: 'front-facing sturdy oak wood barrel with iron hoops',
		w: 16,
		h: 16
	},
	{
		name: 'Wooden Signpost',
		prompt: 'cozy weathered wooden village direction signpost',
		w: 16,
		h: 24
	},
	{ name: 'Flower Pot', prompt: 'terracotta pot with tiny sunlit meadow blooms', w: 16, h: 16 }
]

const KIND_BADGE_LABELS: Partial<Record<SpriteCardKind, string>> = {
	'autotile-terrain': 'Autotile',
	turnaround: '3×1 Turn',
	'anim-strip': '4×1 Strip',
	'grass-patch-64': '4×4 Patch',
	'decos-grid': 'Decos 4×4'
}

export function SpritePackGridView() {
	const tr = useTr()
	const cards = useSpriteForgeStore((s) => s.cards)
	const selectedCardId = useSpriteForgeStore((s) => s.selectedCardId)
	const categoryFilter = useSpriteForgeStore((s) => s.categoryFilter)
	const statusFilter = useSpriteForgeStore((s) => s.statusFilter)
	const strictConsistency = useSpriteForgeStore((s) => s.strictConsistency)
	const batchRunning = useSpriteForgeStore((s) => s.batchRunning)
	const batchProgress = useSpriteForgeStore((s) => s.batchProgress)

	const setCategoryFilter = useSpriteForgeStore((s) => s.setCategoryFilter)
	const setStatusFilter = useSpriteForgeStore((s) => s.setStatusFilter)
	const setStrictConsistency = useSpriteForgeStore((s) => s.setStrictConsistency)
	const selectCard = useSpriteForgeStore((s) => s.selectCard)
	const addCard = useSpriteForgeStore((s) => s.addCard)
	const deleteCard = useSpriteForgeStore((s) => s.deleteCard)
	const duplicateCard = useSpriteForgeStore((s) => s.duplicateCard)
	const togglePinAnchor = useSpriteForgeStore((s) => s.togglePinAnchor)
	const generateCard = useSpriteForgeStore((s) => s.generateCard)
	const importImageToCard = useSpriteForgeStore((s) => s.importImageToCard)
	const importImagesAsNewCards = useSpriteForgeStore((s) => s.importImagesAsNewCards)
	const reprocessAllReady = useSpriteForgeStore((s) => s.reprocessAllReady)
	const expandTerrainTilesetFromAnchor = useSpriteForgeStore(
		(s) => s.expandTerrainTilesetFromAnchor
	)
	const generatePropAtlasBatch = useSpriteForgeStore((s) => s.generatePropAtlasBatch)
	const runBatchPending = useSpriteForgeStore((s) => s.runBatchPending)
	const stopBatch = useSpriteForgeStore((s) => s.stopBatch)

	const [draftName, setDraftName] = useState('')
	const [draftCategory, setDraftCategory] = useState<SpriteCardCategory>('prop')
	const [draftPresetId, setDraftPresetId] = useState('prop-16')
	const [draftPrompt, setDraftPrompt] = useState('')
	const [draftPinned, setDraftPinned] = useState(false)
	const [expandMenuOpen, setExpandMenuOpen] = useState(false)
	const [atlasDrawerOpen, setAtlasDrawerOpen] = useState(false)
	const [atlasRows, setAtlasRows] = useState<PropAtlasItemInput[]>(() =>
		DEFAULT_PROP_ATLAS_ROWS.map((r) => ({ ...r }))
	)
	const expandMenuRef = useRef<HTMLDivElement>(null)

	useEffect(() => {
		if (!expandMenuOpen) return
		const onDown = (e: PointerEvent) => {
			if (expandMenuRef.current && !expandMenuRef.current.contains(e.target as Node)) {
				setExpandMenuOpen(false)
			}
		}
		window.addEventListener('pointerdown', onDown)
		return () => window.removeEventListener('pointerdown', onDown)
	}, [expandMenuOpen])

	const counts = useMemo(() => {
		let pending = 0
		let ready = 0
		let anchors = 0
		for (const c of cards) {
			if (c.status === 'ready') ready++
			else if (c.status === 'pending' || c.status === 'error') pending++
			if (c.pinnedAnchor) anchors++
		}
		return { pending, ready, anchors }
	}, [cards])

	const filteredCards = useMemo(() => {
		return cards.filter((c) => {
			if (categoryFilter !== 'all' && c.category !== categoryFilter) return false
			if (statusFilter === 'pending' && c.status === 'ready') return false
			if (statusFilter === 'ready' && c.status !== 'ready') return false
			if (statusFilter === 'anchors' && !c.pinnedAnchor) return false
			return true
		})
	}, [cards, categoryFilter, statusFilter])

	const handleCreateSprite = () => {
		const rawPrompt = draftPrompt.trim()
		const derivedName =
			draftName.trim() ||
			(rawPrompt ? rawPrompt.split(/[,.;]/)[0]!.trim().slice(0, 28) : 'New Sprite')
		addCard({
			name: derivedName,
			category: draftCategory,
			presetId: draftPresetId,
			prompt: rawPrompt || derivedName,
			pinnedAnchor: draftPinned
		})
		setDraftName('')
		setDraftPrompt('')
		setDraftPinned(false)
	}

	const triggerCardUpload = async (cardId: string) => {
		try {
			const items = await pickImageDataUrls({ multiple: false, limit: 1 })
			if (items[0]) {
				await importImageToCard(cardId, items[0].dataUrl)
			}
		} catch {
			// handled by store
		}
	}

	const handleImportImagesToPack = async () => {
		try {
			const items = await pickImageDataUrls({ multiple: true, limit: 12 })
			if (items.length > 0) {
				await importImagesAsNewCards(items)
			}
		} catch {
			// handled by store
		}
	}

	const estPendingUsd = counts.pending * 0.035

	return (
		<div className="flex flex-1 flex-col overflow-hidden">
			{/* Action & Filter Toolbar */}
			<div className="border-border-subtle bg-toolbar/75 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
				{/* Left: Category & Status filters */}
				<div className="flex flex-wrap items-center gap-1.5">
					<div role="group" aria-label={tr('Sprite status filter')} className="ds-segmented">
						{(
							[
								{ id: 'all', label: `All (${cards.length})` },
								{ id: 'anchors', label: `Anchors (${counts.anchors})` },
								{ id: 'ready', label: `Ready (${counts.ready})` },
								{ id: 'pending', label: `Pending (${counts.pending})` }
							] as const
						).map((opt) => (
							<button
								key={opt.id}
								type="button"
								aria-pressed={statusFilter === opt.id}
								onClick={() => setStatusFilter(opt.id)}
								className="ds-segmented-btn h-6 px-2 text-[11px]"
							>
								{opt.label}
							</button>
						))}
					</div>

					<select
						id="sf-category-filter"
						name="sf-category-filter"
						value={categoryFilter}
						onChange={(e) => setCategoryFilter(e.target.value as SpriteCardCategory | 'all')}
						title={tr('Filter by sprite category')}
						className="bg-surface border-border-subtle text-ink h-6 rounded border px-2 text-[11px]"
					>
						<option value="all">{tr('All Categories')}</option>
						{SPRITE_CATEGORY_OPTIONS.map((cat) => (
							<option key={cat.id} value={cat.id}>
								{cat.label}
							</option>
						))}
					</select>
				</div>

				{/* Right: Pack actions */}
				<div className="flex items-center gap-1.5">
					{/* Expand Anchors Dropdown */}
					<div ref={expandMenuRef} className="relative">
						<button
							type="button"
							aria-expanded={expandMenuOpen}
							onClick={() => setExpandMenuOpen((v) => !v)}
							title={tr('Expand approved anchors into a Terrain Tileset Kit or 1-call Prop Atlas')}
							className={`flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-medium transition-colors ${
								expandMenuOpen || atlasDrawerOpen
									? 'bg-accent-soft text-accent-ink border-transparent'
									: 'bg-surface border-border-subtle text-ink hover:bg-hover'
							}`}
						>
							<Layers className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Expand')}</span>
							<ChevronDown className="h-3 w-3 opacity-70" aria-hidden="true" />
						</button>

						{expandMenuOpen && (
							<div className="bg-elevated border-border-strong absolute top-7 right-0 z-40 w-[236px] rounded-lg border p-1 shadow-lg">
								<button
									type="button"
									onClick={() => {
										setExpandMenuOpen(false)
										expandTerrainTilesetFromAnchor()
									}}
									className="hover:bg-hover flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left"
								>
									<MapIcon className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />
									<div className="min-w-0">
										<div className="text-ink text-[11.5px] font-medium">
											{tr('Terrain Tileset Kit')}
										</div>
										<div className="text-ink-faint text-[10px]">
											{tr('Grass 64×64 + Path/Soil/Pond + Decos')}
										</div>
									</div>
								</button>
								<button
									type="button"
									onClick={() => {
										setExpandMenuOpen(false)
										setAtlasDrawerOpen((v) => !v)
									}}
									className="hover:bg-hover flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left"
								>
									<Grid3X3 className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />
									<div className="min-w-0">
										<div className="text-ink text-[11.5px] font-medium">
											{tr('Prop Atlas Batch')}
										</div>
										<div className="text-ink-faint text-[10px]">
											{tr('2–8 co-scaled props · 1 call (~$0.035)')}
										</div>
									</div>
								</button>
							</div>
						)}
					</div>

					<button
						type="button"
						onClick={() => void handleImportImagesToPack()}
						title={tr(
							'Import PNG/WebP/JPG sprites into this pack (auto-checks dimensions & preserves native pixel art 1:1)'
						)}
						className="ds-btn ds-btn-ghost h-6 px-2 text-[11px]"
					>
						<Upload className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Import')}</span>
					</button>

					<button
						type="button"
						aria-pressed={strictConsistency}
						onClick={() => setStrictConsistency(!strictConsistency)}
						title={
							strictConsistency
								? tr(
										'Strict Pack Lock ON: enforces orthographic alignment, upscaled anchor refs, tile pixel budgets, and drops conflicting moodboards once 2+ anchors are forged'
									)
								: tr('Strict Pack Lock OFF: looser creative exploration with moodboard refs')
						}
						className={`flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-medium transition-colors ${
							strictConsistency
								? 'bg-accent-soft text-accent-ink border-transparent'
								: 'bg-surface border-border-subtle text-ink-muted hover:text-ink'
						}`}
					>
						{strictConsistency ? (
							<Lock className="h-3 w-3" aria-hidden="true" />
						) : (
							<Unlock className="h-3 w-3" aria-hidden="true" />
						)}
						<span>{tr('Strict Lock')}</span>
					</button>

					{counts.ready > 0 && (
						<button
							type="button"
							disabled={batchRunning}
							onClick={() => void reprocessAllReady()}
							title={tr('Re-run deterministic pixel pipeline on all ready sprites ($0)')}
							className="ds-btn ds-btn-ghost h-6 px-2.5 text-[11px]"
						>
							<RefreshCw className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Reprocess ($0)')}</span>
						</button>
					)}

					{batchRunning ? (
						<button
							type="button"
							onClick={() => stopBatch()}
							className="bg-danger text-on-accent flex h-6 items-center gap-1.5 rounded px-3 text-[11px] font-medium"
						>
							<Square className="h-3 w-3 fill-current" aria-hidden="true" />
							<span>
								{tr('Stop (')}
								{batchProgress ? `${batchProgress.completed}/${batchProgress.total}` : '...'})
							</span>
						</button>
					) : (
						<button
							type="button"
							disabled={counts.pending === 0}
							onClick={() => void runBatchPending()}
							title={tr(
								'Generates pinned anchors first, then injects them as visual references for remaining sprites'
							)}
							className="ds-btn ds-btn-primary h-6 px-3 text-[11px] disabled:opacity-45"
						>
							<Play className="h-3 w-3 fill-current" aria-hidden="true" />
							<span>
								{tr('Generate Pending (')}
								{counts.pending}
								{counts.pending > 0 ? ` · ~${formatUsd(estPendingUsd)}` : ''})
							</span>
						</button>
					)}
				</div>
			</div>

			{/* Inline Prop Atlas Batch Composer (2–8 Small Props in 1 API Call) */}
			{atlasDrawerOpen && (
				<div className="border-border-subtle bg-panel border-b px-4 py-2.5">
					<div className="mx-auto max-w-[1280px]">
						<div className="mb-2 flex items-center justify-between gap-2">
							<div className="flex items-center gap-2">
								<Grid3X3 className="text-accent h-3.5 w-3.5" aria-hidden="true" />
								<span className="text-ink text-[11.5px] font-semibold">
									{tr('Prop Atlas Batch (')}
									{atlasRows.filter((r) => r.name.trim()).length}/8 props · 1 call)
								</span>
							</div>
							<div className="flex items-center gap-1.5">
								{atlasRows.length < 8 && (
									<button
										type="button"
										onClick={() =>
											setAtlasRows((cur) => [...cur, { name: '', prompt: '', w: 16, h: 16 }])
										}
										className="ds-btn ds-btn-ghost h-6 px-2 text-[11px]"
									>
										<Plus className="h-3 w-3" aria-hidden="true" />
										<span>{tr('Add Row')}</span>
									</button>
								)}
								<button
									type="button"
									disabled={batchRunning || atlasRows.filter((r) => r.name.trim()).length < 2}
									onClick={() => {
										void generatePropAtlasBatch(atlasRows).then((ids) => {
											if (ids.length > 0) setAtlasDrawerOpen(false)
										})
									}}
									className="ds-btn ds-btn-primary h-6 px-2.5 text-[11px] disabled:opacity-45"
								>
									<Sparkles className="h-3 w-3" aria-hidden="true" />
									<span>
										{tr('Forge')} {atlasRows.filter((r) => r.name.trim()).length}{' '}
										{tr('Props (~$0.035)')}
									</span>
								</button>
								<button
									type="button"
									onClick={() => setAtlasDrawerOpen(false)}
									aria-label={tr('Close Prop Atlas batch')}
									className="text-ink-muted hover:text-ink rounded p-1"
								>
									<X className="h-3.5 w-3.5" aria-hidden="true" />
								</button>
							</div>
						</div>

						<div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
							{atlasRows.map((row, idx) => (
								<div
									key={idx}
									className="bg-surface border-border-subtle flex items-center gap-1.5 rounded-md border px-2 py-1"
								>
									<span className="text-ink-faint font-mono-num w-4 text-[10px]">{idx + 1}.</span>
									<input
										id={`sf-atlas-name-${idx}`}
										name={`sf-atlas-name-${idx}`}
										type="text"
										value={row.name}
										onChange={(e) =>
											setAtlasRows((cur) =>
												cur.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r))
											)
										}
										placeholder={tr('Prop name')}
										className="bg-panel border-border-subtle text-ink h-6 w-[112px] shrink-0 rounded border px-1.5 text-[11px]"
									/>
									<input
										id={`sf-atlas-prompt-${idx}`}
										name={`sf-atlas-prompt-${idx}`}
										type="text"
										value={row.prompt}
										onChange={(e) =>
											setAtlasRows((cur) =>
												cur.map((r, i) => (i === idx ? { ...r, prompt: e.target.value } : r))
											)
										}
										placeholder={tr('Short visual details…')}
										className="text-ink placeholder:text-ink-faint h-6 min-w-0 flex-1 bg-transparent px-1 text-[11px] focus:outline-none"
									/>
									<select
										id={`sf-atlas-size-${idx}`}
										name={`sf-atlas-size-${idx}`}
										value={`${row.w ?? 16}x${row.h ?? 16}`}
										onChange={(e) => {
											const [w, h] = e.target.value.split('x').map(Number)
											setAtlasRows((cur) =>
												cur.map((r, i) => (i === idx ? { ...r, w: w || 16, h: h || 16 } : r))
											)
										}}
										aria-label={tr('Prop cell size')}
										className="bg-panel border-border-subtle text-ink-muted font-mono-num h-6 rounded border px-1 text-[10px]"
									>
										<option value="16x16">16×16</option>
										<option value="16x24">16×24</option>
										<option value="24x24">24×24</option>
										<option value="32x32">32×32</option>
									</select>
									<button
										type="button"
										disabled={atlasRows.length <= 2}
										onClick={() => setAtlasRows((cur) => cur.filter((_, i) => i !== idx))}
										aria-label={tr('Remove prop row')}
										className="text-ink-faint hover:text-danger p-0.5 disabled:opacity-30"
									>
										<Trash2 className="h-3 w-3" aria-hidden="true" />
									</button>
								</div>
							))}
						</div>
					</div>
				</div>
			)}

			{/* Inviting Prompt-First Quick Add Bar */}
			<div className="border-border-subtle bg-panel/70 border-b px-4 py-2.5">
				<div className="bg-surface border-border-strong focus-within:border-border-strong mx-auto flex max-w-[1280px] flex-wrap items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors">
					<Sparkles className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					<input
						id="sf-add-prompt"
						name="sf-add-prompt"
						type="text"
						value={draftPrompt}
						onChange={(e) => setDraftPrompt(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === 'Enter' && (draftPrompt.trim() || draftName.trim())) {
								handleCreateSprite()
							}
						}}
						placeholder={tr(
							'Describe a new sprite to add to the pack (e.g. glowing copper village lantern, stone well)…'
						)}
						className="text-ink placeholder:text-ink-faint h-7 min-w-[240px] flex-1 bg-transparent text-[12.5px] focus:outline-none"
					/>
					<input
						id="sf-add-name"
						name="sf-add-name"
						type="text"
						value={draftName}
						onChange={(e) => setDraftName(e.target.value)}
						placeholder={tr('Name (optional)')}
						className="bg-panel border-border-subtle text-ink h-7 w-[124px] rounded-md border px-2 text-[11px]"
					/>
					<select
						id="sf-add-preset"
						name="sf-add-preset"
						value={draftPresetId}
						onChange={(e) => setDraftPresetId(e.target.value)}
						aria-label={tr('Sprite format preset')}
						className="bg-panel border-border-subtle text-ink h-7 rounded-md border px-2 text-[11px]"
					>
						{PIXEL_PRESET_FORMATS.map((p) => (
							<option key={p.id} value={p.id}>
								{p.label}
							</option>
						))}
					</select>
					<select
						id="sf-add-category"
						name="sf-add-category"
						value={draftCategory}
						onChange={(e) => setDraftCategory(e.target.value as SpriteCardCategory)}
						aria-label={tr('Sprite category')}
						className="bg-panel border-border-subtle text-ink h-7 rounded-md border px-2 text-[11px]"
					>
						{SPRITE_CATEGORY_OPTIONS.map((c) => (
							<option key={c.id} value={c.id}>
								{c.label}
							</option>
						))}
					</select>
					<button
						type="button"
						aria-pressed={draftPinned}
						onClick={() => setDraftPinned((v) => !v)}
						title={tr('Pin new sprite as a style Anchor reference')}
						className={`flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
							draftPinned
								? 'bg-accent text-on-accent border-transparent'
								: 'border-border-subtle bg-panel text-ink-muted hover:text-ink'
						}`}
					>
						<Pin className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Anchor')}</span>
					</button>
					<button
						type="button"
						disabled={!draftPrompt.trim() && !draftName.trim()}
						onClick={handleCreateSprite}
						className="ds-btn ds-btn-primary h-7 px-3 text-[11px] disabled:opacity-45"
					>
						<Plus className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{tr('Add Sprite')}</span>
					</button>
				</div>
			</div>

			{/* Main Sprite Card Grid */}
			<div className="flex-1 overflow-y-auto p-3.5">
				<div className="mx-auto grid max-w-[1280px] grid-cols-[repeat(auto-fill,minmax(196px,1fr))] gap-3">
					{filteredCards.map((card) => (
						<SpriteCardTile
							key={card.id}
							card={card}
							selected={card.id === selectedCardId}
							batchRunning={batchRunning}
							onSelect={() => selectCard(card.id, false)}
							onInspect={() => selectCard(card.id, true)}
							onTogglePin={() => togglePinAnchor(card.id)}
							onGenerate={() => void generateCard(card.id, { mode: 'fresh' })}
							onUpload={() => void triggerCardUpload(card.id)}
							onDuplicate={() => duplicateCard(card.id)}
							onDelete={() => deleteCard(card.id)}
						/>
					))}
				</div>
			</div>
		</div>
	)
}

interface SpriteCardTileProps {
	card: SpriteForgeCard
	selected: boolean
	batchRunning: boolean
	onSelect: () => void
	onInspect: () => void
	onTogglePin: () => void
	onGenerate: () => void
	onUpload: () => void
	onDuplicate: () => void
	onDelete: () => void
}

function SpriteCardTile({
	card,
	selected,
	batchRunning,
	onSelect,
	onInspect,
	onTogglePin,
	onGenerate,
	onUpload,
	onDuplicate,
	onDelete
}: SpriteCardTileProps) {
	const tr = useTr()
	const isBusy = card.status === 'generating'
	const dimLabel =
		card.params.cols > 1 || card.params.rows > 1
			? `${card.params.targetW}×${card.params.targetH} · ${card.params.cols}×${card.params.rows}`
			: `${card.params.targetW}×${card.params.targetH}`

	return (
		<div
			onClick={onSelect}
			onDoubleClick={onInspect}
			className={`group flex cursor-pointer flex-col overflow-hidden rounded-lg border transition-colors ${
				selected
					? 'border-border-strong bg-elevated'
					: 'border-border-subtle bg-panel hover:border-border-strong'
			}`}
		>
			{/* Top Preview Stage */}
			<div className="bg-well relative flex aspect-square items-center justify-center overflow-hidden p-4">
				<div
					className="pointer-events-none absolute inset-0 opacity-30"
					style={{
						backgroundImage:
							'linear-gradient(45deg, var(--ds-border-subtle) 25%, transparent 25%), linear-gradient(-45deg, var(--ds-border-subtle) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, var(--ds-border-subtle) 75%), linear-gradient(-45deg, transparent 75%, var(--ds-border-subtle) 75%)',
						backgroundSize: '14px 14px',
						backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0'
					}}
				/>

				{card.processedDataUrl ? (
					<img
						src={card.processedDataUrl}
						alt={card.name}
						className="relative z-10 max-h-full max-w-full object-contain"
						style={{ imageRendering: 'pixelated', width: '76%', height: '76%' }}
					/>
				) : (
					<div className="text-ink-faint relative z-10 flex flex-col items-center gap-1.5">
						{isBusy ? (
							<Loader2 className="text-accent h-5 w-5 animate-spin" aria-hidden="true" />
						) : (
							<Sparkles className="h-5 w-5 opacity-45" aria-hidden="true" />
						)}
						<span className="font-mono-num text-[10px] opacity-80">{dimLabel}</span>
					</div>
				)}

				{/* Top-left Anchor Lock pill */}
				<button
					type="button"
					onClick={(e) => {
						e.stopPropagation()
						onTogglePin()
					}}
					title={
						card.pinnedAnchor
							? tr('Pinned Anchor: injected as visual reference for other sprites')
							: tr('Pin as Anchor reference')
					}
					className={`absolute top-1.5 left-1.5 z-20 flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
						card.pinnedAnchor
							? 'bg-accent text-on-accent'
							: 'bg-panel/90 text-ink-muted hover:text-ink opacity-0 group-hover:opacity-100'
					}`}
				>
					<Pin className="h-2.5 w-2.5" aria-hidden="true" />
					{card.pinnedAnchor ? <span>{tr('Anchor')}</span> : null}
				</button>

				{/* Top-right Quick Card Actions */}
				<div className="absolute top-1.5 right-1.5 z-20 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
					<button
						type="button"
						onClick={(e) => {
							e.stopPropagation()
							onUpload()
						}}
						title={tr('Import PNG into this sprite card ($0)')}
						className="bg-panel/90 text-ink-muted hover:text-ink rounded p-1"
					>
						<Upload className="h-3 w-3" aria-hidden="true" />
					</button>
					<button
						type="button"
						onClick={(e) => {
							e.stopPropagation()
							onDuplicate()
						}}
						title={tr('Duplicate card')}
						className="bg-panel/90 text-ink-muted hover:text-ink rounded p-1"
					>
						<Copy className="h-3 w-3" aria-hidden="true" />
					</button>
					<button
						type="button"
						onClick={(e) => {
							e.stopPropagation()
							onDelete()
						}}
						title={tr('Delete card')}
						className="bg-panel/90 text-ink-muted hover:text-danger rounded p-1"
					>
						<Trash2 className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>

				{/* Bottom-left Kind Badge */}
				{card.kind && KIND_BADGE_LABELS[card.kind] && (
					<span className="bg-panel/90 text-accent-ink font-mono-num absolute bottom-1.5 left-1.5 z-20 rounded px-1.5 py-0.5 text-[9.5px] font-medium">
						{KIND_BADGE_LABELS[card.kind]}
					</span>
				)}

				{/* Bottom-right Dimensions */}
				<span className="bg-panel/90 text-ink-muted font-mono-num absolute right-1.5 bottom-1.5 z-20 rounded px-1.5 py-0.5 text-[9.5px]">
					{dimLabel}
				</span>
			</div>

			{/* Card Metadata & Primary Actions */}
			<div className="flex flex-1 flex-col gap-1.5 p-2.5">
				<div className="min-w-0">
					<div className="text-ink truncate text-[12px] font-medium">{card.name}</div>
					<div className="text-ink-faint truncate text-[10px] capitalize">
						{card.category}
						{card.status === 'error' && card.error ? ` · ${card.error}` : ''}
					</div>
				</div>

				<p className="text-ink-muted line-clamp-2 text-[10px] leading-snug">{card.prompt}</p>

				<div className="mt-auto flex items-center gap-1.5 pt-1">
					<button
						type="button"
						disabled={isBusy || batchRunning}
						onClick={(e) => {
							e.stopPropagation()
							onGenerate()
						}}
						className={`ds-btn h-6 flex-1 justify-center px-2 text-[11px] disabled:opacity-45 ${
							card.processedDataUrl ? 'ds-btn-ghost' : 'ds-btn-primary'
						}`}
					>
						{isBusy ? (
							<Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
						) : (
							<Sparkles className="h-3 w-3" aria-hidden="true" />
						)}
						<span>{card.processedDataUrl ? tr('Regen') : tr('Generate')}</span>
					</button>

					<button
						type="button"
						onClick={(e) => {
							e.stopPropagation()
							onInspect()
						}}
						title={tr('Inspect, preview tile/animation & tune pixel pipeline')}
						className="ds-btn ds-btn-ghost h-6 px-2 text-[11px]"
					>
						{card.processedDataUrl ? (
							<SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
						) : (
							<Eye className="h-3 w-3" aria-hidden="true" />
						)}
						<span>{tr('Inspect')}</span>
					</button>
				</div>
			</div>
		</div>
	)
}
