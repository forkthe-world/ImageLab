// Sprite Forge — Complete 4-Stage Sunmill World Forge
// ---------------------------------------------------
// Description: Full 76-item / 97-PNG RPG world generation workspace ported from
// sprite_creator directly into ImageLab (100% client-side, Browser + Tauri):
//   1. Style Bible   — Art direction, World Lore, Moodboard & OKLab 5-tone ramps
//   2. Hero Anchors  — 4 World Pillars (8-part Meadow, Cabin, Oak Tree, Turnaround)
//   3. Asset Catalog — All 76 items / 97 PNGs, parallel workers, 1-call Prop Atlases
//   4. Sunmill World — Real playable Farm & Village world with live texture hot-swap

import {
	BookOpen,
	Download,
	Grid2X2,
	Loader2,
	Map as MapIcon,
	RotateCcw,
	ShieldCheck,
	Square,
	Star
} from 'lucide-react'
import { useMemo } from 'react'
import { ASSET_KEYS } from '../../../lib/cloverpatch/assets'
import { type GuideMode, TOTAL_WORLD_PNG_COUNT, WORLD_HERO_ITEMS } from '../../../lib/spriteCatalog'
import { worldOutputKey } from '../../../lib/spriteWorldPersistence'
import { useSpriteWorldStore } from '../../../store/spriteWorldStore'
import { AssetCatalogStage } from './AssetCatalogStage'
import { CloverpatchWorldStage } from './CloverpatchWorldStage'
import { HeroAnchorsStage } from './HeroAnchorsStage'
import { SpriteStyleBibleView } from './SpriteStyleBibleView'
import { SpriteWorldInspector } from './SpriteWorldInspector'
import { useTr } from '../../../lib/i18n'

export function SpriteForgeStage() {
	const tr = useTr()
	const activeTab = useSpriteWorldStore((s) => s.activeTab)
	const packName = useSpriteWorldStore((s) => s.packName)
	const defaultGuideMode = useSpriteWorldStore((s) => s.defaultGuideMode)
	const autoRetryQa = useSpriteWorldStore((s) => s.autoRetryQa)
	const assetStates = useSpriteWorldStore((s) => s.assetStates)
	const images = useSpriteWorldStore((s) => s.images)
	const selectedAssetId = useSpriteWorldStore((s) => s.selectedAssetId)
	const batchRunning = useSpriteWorldStore((s) => s.batchRunning)
	const batchLabel = useSpriteWorldStore((s) => s.batchLabel)
	const batchProgress = useSpriteWorldStore((s) => s.batchProgress)

	const setActiveTab = useSpriteWorldStore((s) => s.setActiveTab)
	const setPackName = useSpriteWorldStore((s) => s.setPackName)
	const setDefaultGuideMode = useSpriteWorldStore((s) => s.setDefaultGuideMode)
	const setAutoRetryQa = useSpriteWorldStore((s) => s.setAutoRetryQa)
	const stopBatch = useSpriteWorldStore((s) => s.stopBatch)
	const exportPackZip = useSpriteWorldStore((s) => s.exportPackZip)
	const resetWorldPack = useSpriteWorldStore((s) => s.resetWorldPack)

	const heroesApproved = useMemo(
		() => WORLD_HERO_ITEMS.filter((h) => Boolean(assetStates[h.id]?.approved)).length,
		[assetStates]
	)

	const pngReadyCount = useMemo(
		() =>
			ASSET_KEYS.filter((k) =>
				Boolean(images[worldOutputKey(`${k}.png`)] ?? images[worldOutputKey(k)])
			).length,
		[images]
	)

	const showInspector =
		Boolean(selectedAssetId) &&
		(activeTab === 'heroes' || activeTab === 'catalog' || activeTab === 'world')

	return (
		<div className="bg-well flex h-full min-h-0 flex-1 flex-col overflow-hidden">
			{/* Top Single-Row Header */}
			<div className="bg-panel border-border-subtle flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5">
				{/* Left: Pack Name */}
				<div className="flex items-center gap-2">
					<input
						id="sf-pack-name"
						name="packName"
						type="text"
						value={packName}
						onChange={(e) => setPackName(e.target.value)}
						aria-label={tr('Sprite Pack Name')}
						className="bg-surface border-border-subtle text-ink focus:border-border-strong h-7 w-40 rounded-md border px-2 text-[12px] font-medium outline-none"
					/>
				</div>

				{/* Center: 4-Stage Pipeline Rail */}
				<div role="tablist" aria-label={tr('Sprite Forge Stages')} className="ds-segmented">
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === 'bible'}
						aria-pressed={activeTab === 'bible'}
						onClick={() => setActiveTab('bible')}
						className="ds-segmented-btn h-7 gap-1.5 px-2.5 text-[11.5px]"
					>
						<BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{tr('1. Style Bible')}</span>
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === 'heroes'}
						aria-pressed={activeTab === 'heroes'}
						onClick={() => setActiveTab('heroes')}
						className="ds-segmented-btn h-7 gap-1.5 px-2.5 text-[11.5px]"
					>
						<Star className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{tr('2. Hero Anchors')}</span>
						<span className="font-mono-num text-[10px] opacity-75">
							{heroesApproved}/{WORLD_HERO_ITEMS.length}
						</span>
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === 'catalog'}
						aria-pressed={activeTab === 'catalog'}
						onClick={() => setActiveTab('catalog')}
						className="ds-segmented-btn h-7 gap-1.5 px-2.5 text-[11.5px]"
					>
						<Grid2X2 className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{tr('3. Asset Catalog')}</span>
						<span className="font-mono-num text-[10px] opacity-75">
							{pngReadyCount}/{TOTAL_WORLD_PNG_COUNT}
						</span>
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === 'world'}
						aria-pressed={activeTab === 'world'}
						onClick={() => setActiveTab('world')}
						className="ds-segmented-btn h-7 gap-1.5 px-2.5 text-[11.5px]"
					>
						<MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{tr('4. Sunmill World')}</span>
					</button>
				</div>

				{/* Right: Global Guide + Auto-QA + Export ZIP */}
				<div className="flex items-center gap-1.5">
					<select
						id="sf-default-guide"
						name="defaultGuideMode"
						value={defaultGuideMode}
						onChange={(e) => setDefaultGuideMode(e.target.value as GuideMode)}
						title={tr('Default spatial guide mode for new generations')}
						className="bg-surface border-border-subtle text-ink h-7 rounded-md border px-2 text-[11px]"
					>
						<option value="blueprint">{tr('Blueprint')}</option>
						<option value="silhouette">{tr('Pose Lock')}</option>
						<option value="retexture">{tr('Retexture')}</option>
					</select>

					<button
						type="button"
						aria-pressed={autoRetryQa}
						onClick={() => setAutoRetryQa(!autoRetryQa)}
						title={tr('Automatically retry failed QA checks and keep the highest-scoring attempt')}
						className={`flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] transition-colors ${
							autoRetryQa
								? 'bg-accent-soft text-accent-ink border-transparent font-medium'
								: 'bg-surface border-border-subtle text-ink-muted hover:text-ink'
						}`}
					>
						<ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{tr('Auto-QA')}</span>
					</button>

					<button
						type="button"
						onClick={() => void exportPackZip(true)}
						title={tr('Export Sunmill ZIP (forged PNGs + fallback templates + pack.json)')}
						className="ds-btn ds-btn-primary h-7 gap-1.5 px-2.5 text-[11px]"
					>
						<Download className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{tr('Export ZIP')}</span>
					</button>

					<button
						type="button"
						disabled={batchRunning}
						onClick={() => {
							if (window.confirm('Reset all forged sprites in this Sunmill pack?')) {
								void resetWorldPack()
							}
						}}
						title={tr('Reset Sunmill pack')}
						className="text-ink-muted hover:bg-hover hover:text-ink flex h-7 w-7 items-center justify-center rounded-md disabled:opacity-40"
					>
						<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
				</div>
			</div>

			{/* Active Batch Banner */}
			{batchRunning && (
				<div className="bg-accent-soft/80 flex shrink-0 items-center justify-between gap-3 border-b border-transparent px-3.5 py-1.5 text-[11px]">
					<div className="text-accent-ink flex items-center gap-2 font-medium">
						<Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
						<span>{batchLabel ?? tr('Forging Sunmill assets…')}</span>
						{batchProgress && (
							<span className="font-mono-num opacity-80">
								({batchProgress.done}/{batchProgress.total})
							</span>
						)}
					</div>
					<button
						type="button"
						onClick={stopBatch}
						className="ds-btn ds-btn-danger h-6 gap-1 px-2 text-[10.5px]"
					>
						<Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
						<span>{tr('Stop')}</span>
					</button>
				</div>
			)}

			{/* Main Stage + Slide-Over Inspector */}
			<div className="flex min-h-0 flex-1 overflow-hidden">
				<div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
					{activeTab === 'bible' && <SpriteStyleBibleView />}
					{activeTab === 'heroes' && <HeroAnchorsStage />}
					{activeTab === 'catalog' && <AssetCatalogStage />}
					{activeTab === 'world' && <CloverpatchWorldStage />}
				</div>
				{showInspector && <SpriteWorldInspector />}
			</div>
		</div>
	)
}
