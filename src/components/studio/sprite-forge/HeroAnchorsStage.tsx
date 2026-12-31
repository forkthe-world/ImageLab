// Sprite Forge — Stage 2: Hero Anchors (4 World Pillars)
// ------------------------------------------------------
// Description: Dedicated 4-anchor calibration stage mirroring sprite_creator:
//   #1 Meadow Terrain (with 8 clickable sub-parts: grass, path, soil, pond, decos, cliffs, stones, bridge)
//   #2 Homestead Cabin
//   #3 Oak Tree
//   #4 Player Turnaround
// Each Hero feeds the next in sequence; approving anchors locks world style.

import {
	ArrowRight,
	Check,
	CheckCircle2,
	Loader2,
	SlidersHorizontal,
	Sparkles,
	Square,
	Star
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { WORLD_HERO_ITEMS, type CatalogItem } from '../../../lib/spriteCatalog'
import { getTemplateAssetUrl, getWorldSourceRgba } from '../../../lib/spriteWorldGenerator'
import { encodeRgbaToDataUrl } from '../../../lib/pixelPipeline'
import { worldImageKey } from '../../../lib/spriteWorldPersistence'
import { useSpriteWorldStore } from '../../../store/spriteWorldStore'
import { useTr } from '../../../lib/i18n'

function useTemplatePreviewUrl(item: CatalogItem): string {
	const [url, setUrl] = useState<string>(() =>
		item.outputs[0] ? getTemplateAssetUrl(item.outputs[0]) : ''
	)
	useEffect(() => {
		if (item.outputs[0]) {
			setUrl(getTemplateAssetUrl(item.outputs[0]))
			return
		}
		let cancelled = false
		void getWorldSourceRgba(item, null)
			.then((buf) => {
				if (!cancelled) setUrl(encodeRgbaToDataUrl(buf))
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [item])
	return url
}

function HeroAnchorCard({ item, index }: { item: CatalogItem; index: number }) {
	const tr = useTr()
	const slotState = useSpriteWorldStore((s) => s.assetStates[item.id])
	const processedUrl = useSpriteWorldStore((s) => s.images[worldImageKey('processed', item.id)])
	const busyKeys = useSpriteWorldStore((s) => s.busyKeys)
	const selectedAssetId = useSpriteWorldStore((s) => s.selectedAssetId)
	const selectedSubId = useSpriteWorldStore((s) => s.selectedSubId)
	const batchRunning = useSpriteWorldStore((s) => s.batchRunning)

	const selectAsset = useSpriteWorldStore((s) => s.selectAsset)
	const patchAsset = useSpriteWorldStore((s) => s.patchAsset)
	const generateSlot = useSpriteWorldStore((s) => s.generateSlot)

	const tplUrl = useTemplatePreviewUrl(item)
	const isSelected = selectedAssetId === item.id
	const isBusy = busyKeys.some((k) => k === item.id || k.startsWith(`${item.id}:`))
	const approved = Boolean(slotState?.approved)
	const qa = slotState?.qa

	const subsDone =
		item.subSpecs.length > 0
			? item.subSpecs.filter((sub) => Boolean(slotState?.subStates[sub.subId]?.hasProcessed)).length
			: 0

	return (
		<div
			className={`bg-surface flex flex-col gap-2.5 rounded-lg border p-3 transition-colors ${
				isSelected
					? 'border-border-strong ring-border-strong ring-1'
					: approved
						? 'border-success/45'
						: 'border-border-subtle hover:border-border-strong'
			}`}
		>
			{/* Card Header */}
			<div className="flex items-start justify-between gap-2">
				<div className="min-w-0">
					<div className="flex items-center gap-1.5">
						<span className="bg-accent-soft text-accent-ink font-mono-num inline-flex h-4.5 items-center gap-0.5 rounded px-1.5 text-[10px] font-semibold">
							<Star className="h-2.5 w-2.5 fill-current" aria-hidden="true" />#{index + 1}
						</span>
						<h3 className="text-ink truncate text-[12.5px] font-semibold">{item.label}</h3>
						<span className="text-ink-muted font-mono-num text-[10px]">
							{item.width}×{item.height}
						</span>
					</div>
					<p className="text-ink-muted mt-0.5 truncate text-[10.5px]">{item.promptHint}</p>
				</div>

				<div className="flex shrink-0 items-center gap-1">
					{qa && (
						<span
							title={qa.notes.join('\n') || `QA: ${qa.status}`}
							className={`font-mono-num rounded px-1.5 py-0.5 text-[9.5px] font-semibold uppercase ${
								qa.status === 'ok'
									? 'bg-success/12 text-success'
									: qa.status === 'warn'
										? 'bg-warning/15 text-warning'
										: 'bg-danger/15 text-danger'
							}`}
						>
							{qa.status}
						</span>
					)}
					<button
						type="button"
						disabled={!processedUrl}
						onClick={() => patchAsset(item.id, { approved: !approved })}
						title={
							approved
								? tr('Approved Hero Anchor — feeds downstream style refs')
								: tr('Approve as Hero Style Anchor')
						}
						className={`flex h-6 items-center gap-1 rounded border px-2 text-[10.5px] font-medium transition-colors disabled:opacity-40 ${
							approved
								? 'border-success/45 bg-success/12 text-success'
								: 'bg-elevated border-border-subtle text-ink-muted hover:text-ink'
						}`}
					>
						<Check className="h-3 w-3" aria-hidden="true" />
						<span>{approved ? tr('Approved') : tr('Approve')}</span>
					</button>
				</div>
			</div>

			{/* Side-by-side Template vs Forged Preview */}
			<div
				onClick={() => selectAsset(item.id, null)}
				className="grid cursor-pointer grid-cols-2 gap-2"
			>
				<div className="bg-well border-border-subtle relative flex h-36 flex-col items-center justify-center overflow-hidden rounded border p-2">
					<span className="bg-panel/85 text-ink-muted absolute top-1.5 left-1.5 rounded px-1.5 py-0.5 text-[9px] font-medium uppercase">
						{tr('Template')}
					</span>
					{tplUrl && (
						<img
							src={tplUrl}
							alt={`${item.label} template`}
							className="max-h-28 max-w-full object-contain opacity-85"
							style={{ imageRendering: 'pixelated' }}
						/>
					)}
				</div>

				<div className="bg-well border-border-subtle relative flex h-36 flex-col items-center justify-center overflow-hidden rounded border p-2">
					<span className="bg-panel/85 text-accent-ink absolute top-1.5 left-1.5 rounded px-1.5 py-0.5 text-[9px] font-medium uppercase">
						{tr('Forged')}
					</span>
					{isBusy ? (
						<div className="text-accent flex flex-col items-center gap-1.5">
							<Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
							<span className="text-[10.5px] font-medium">{tr('Forging…')}</span>
						</div>
					) : processedUrl ? (
						<img
							src={processedUrl}
							alt={`${item.label} forged`}
							className="max-h-28 max-w-full object-contain"
							style={{ imageRendering: 'pixelated' }}
						/>
					) : (
						<span className="text-ink-muted text-[11px]">{tr('Not forged yet')}</span>
					)}
				</div>
			</div>

			{/* Sub-parts chips for Meadow Terrain (8 parts) */}
			{item.subSpecs.length > 0 && (
				<div className="flex flex-wrap items-center gap-1">
					<span className="text-ink-muted font-mono-num mr-1 text-[10px]">
						{subsDone}/{item.subSpecs.length}
					</span>
					{item.subSpecs.map((sub) => {
						const subSlot = slotState?.subStates[sub.subId]
						const subReady = Boolean(subSlot?.hasProcessed)
						const subQa = subSlot?.qa?.status
						const subBusy = busyKeys.includes(`${item.id}:${sub.subId}`)
						const subActive = isSelected && selectedSubId === sub.subId
						const subW = sub.cellW > 0 ? sub.cols * sub.cellW : sub.width
						const subH = sub.cellH > 0 ? sub.rows * sub.cellH : sub.height
						const subTitle = sub.label.includes('×')
							? `Inspect or forge ${sub.label}`
							: `Inspect or forge ${sub.label} (${subW}×${subH})`
						const dotClass = !subReady
							? 'bg-ink-muted/40'
							: subQa === 'fail'
								? 'bg-danger'
								: subQa === 'warn'
									? 'bg-warning'
									: 'bg-success'
						return (
							<button
								key={sub.subId}
								type="button"
								onClick={() => selectAsset(item.id, sub.subId)}
								title={subTitle}
								className={`flex h-5.5 items-center gap-1 rounded border px-1.5 text-[10px] transition-colors ${
									subActive
										? 'bg-accent-soft text-accent-ink border-transparent font-medium'
										: subReady
											? 'bg-elevated text-ink hover:border-border-strong border-success/40'
											: 'bg-well border-border-subtle text-ink-muted hover:text-ink'
								}`}
							>
								{subBusy ? (
									<Loader2 className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
								) : (
									<span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
								)}
								<span>{sub.label.replace(/ \(.*\)$/, '')}</span>
							</button>
						)
					})}
				</div>
			)}

			{/* Card Actions */}
			<div className="mt-auto flex items-center gap-1.5 pt-0.5">
				<button
					type="button"
					disabled={isBusy || batchRunning}
					onClick={() => void generateSlot(item.id, { mode: 'fresh' })}
					className="ds-btn ds-btn-primary h-7 flex-1 gap-1.5 text-[11px]"
				>
					{isBusy ? (
						<Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
					) : (
						<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
					)}
					<span>
						{processedUrl
							? tr('Regenerate')
							: item.subSpecs.length > 0
								? tr('Forge All Parts')
								: tr('Forge Anchor')}
					</span>
				</button>
				<button
					type="button"
					onClick={() => selectAsset(item.id, null)}
					className="ds-btn ds-btn-secondary h-7 gap-1 px-2.5 text-[11px]"
				>
					<SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
					<span>{tr('Inspect')}</span>
				</button>
			</div>
		</div>
	)
}

export function HeroAnchorsStage() {
	const tr = useTr()
	const assetStates = useSpriteWorldStore((s) => s.assetStates)
	const batchRunning = useSpriteWorldStore((s) => s.batchRunning)
	const runBatch = useSpriteWorldStore((s) => s.runBatch)
	const stopBatch = useSpriteWorldStore((s) => s.stopBatch)
	const setActiveTab = useSpriteWorldStore((s) => s.setActiveTab)

	const approvedCount = WORLD_HERO_ITEMS.filter((h) => assetStates[h.id]?.approved).length
	const pendingHeroes = WORLD_HERO_ITEMS.filter((h) => !assetStates[h.id]?.hasProcessed).map(
		(h) => h.id
	)

	return (
		<div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
			{/* Top Action Strip */}
			<div className="border-border-subtle bg-panel/60 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
				<div className="flex items-center gap-2">
					<span className="text-ink text-[12px] font-semibold">{tr('Hero Anchors')}</span>
					<span
						className={`font-mono-num inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-medium ${
							approvedCount === WORLD_HERO_ITEMS.length
								? 'bg-success/12 text-success'
								: 'bg-elevated text-ink-muted'
						}`}
					>
						<CheckCircle2 className="h-3 w-3" aria-hidden="true" />
						{approvedCount}/{WORLD_HERO_ITEMS.length} {tr('approved')}
					</span>
				</div>

				<div className="flex items-center gap-2">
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
							onClick={() =>
								void runBatch(
									pendingHeroes.length > 0 ? pendingHeroes : WORLD_HERO_ITEMS.map((h) => h.id)
								)
							}
							className="ds-btn ds-btn-primary h-7 gap-1.5 px-3 text-[11px]"
						>
							<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
							<span>
								{pendingHeroes.length > 0
									? `Forge Remaining (${pendingHeroes.length})`
									: tr('Regenerate All 4 Heroes')}
							</span>
						</button>
					)}

					<button
						type="button"
						onClick={() => setActiveTab('catalog')}
						className="ds-btn ds-btn-secondary h-7 gap-1 px-2.5 text-[11px]"
					>
						<span>{tr('Asset Catalog')}</span>
						<ArrowRight className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>
			</div>

			{/* 2×2 Hero Cards Grid */}
			<div className="min-h-0 flex-1 overflow-y-auto p-4">
				<div className="mx-auto grid max-w-[1180px] grid-cols-1 gap-3.5 xl:grid-cols-2">
					{WORLD_HERO_ITEMS.map((item, idx) => (
						<HeroAnchorCard key={item.id} item={item} index={idx} />
					))}
				</div>
			</div>
		</div>
	)
}
