// Sprite Forge — Stage 4: Playable Cloverpatch Farm & Village World
// -----------------------------------------------------------------
// Description: Full live playable Cloverpatch engine running 100% client-side
// via src/lib/cloverpatch/previewController.ts — Farm + Village zones, 8 NPCs,
// 4 farm animals, crops, windmill, lighting, WASD/drag pan, forced player
// action preview, and instant Forged vs Template A/B toggle.

import { Crosshair, List, RefreshCw, Sparkles, Sun, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ASSET_KEYS } from '../../../lib/cloverpatch/assets'
import { PreviewController } from '../../../lib/cloverpatch/previewController'
import type { Facing, PlayerAction, ZoneId } from '../../../lib/cloverpatch/types'
import {
	TOTAL_WORLD_PNG_COUNT,
	WORLD_CATALOG,
	WORLD_CATEGORY_OPTIONS,
	type WorldAssetCategory
} from '../../../lib/spriteCatalog'
import { worldImageKey, worldOutputKey } from '../../../lib/spriteWorldPersistence'
import { useSpriteWorldStore } from '../../../store/spriteWorldStore'
import { useTr } from '../../../lib/i18n'

const TEMPLATE_BASE = '/sprite-forge/template-sunmill'

type LightingPreset = 'morning' | 'golden' | 'twilight'

const LIGHTING_PROGRESS: Record<LightingPreset, number> = {
	morning: 0.15,
	golden: 0.72,
	twilight: 0.94
}

const ACTIONS: ReadonlyArray<{ id: PlayerAction | null; label: string }> = [
	{ id: null, label: 'Free' },
	{ id: 'idle', label: 'Idle' },
	{ id: 'walk', label: 'Walk' },
	{ id: 'run', label: 'Run' },
	{ id: 'hoe', label: 'Hoe' },
	{ id: 'axe', label: 'Axe' },
	{ id: 'pickaxe', label: 'Pickaxe' },
	{ id: 'pickup', label: 'Pickup' }
]

const FACINGS: ReadonlyArray<{ id: Facing; label: string }> = [
	{ id: 'down', label: '↓' },
	{ id: 'side', label: '→' },
	{ id: 'up', label: '↑' }
]

export function CloverpatchWorldStage() {
	const tr = useTr()
	const images = useSpriteWorldStore((s) => s.images)
	const assetStates = useSpriteWorldStore((s) => s.assetStates)
	const selectedAssetId = useSpriteWorldStore((s) => s.selectedAssetId)
	const selectAsset = useSpriteWorldStore((s) => s.selectAsset)
	const grassTheme = useSpriteWorldStore((s) => s.grassTheme)
	const previewRev = useSpriteWorldStore((s) => s.previewRev)

	const canvasRef = useRef<HTMLCanvasElement | null>(null)
	const ctrlRef = useRef<PreviewController | null>(null)

	const [drawerOpen, setDrawerOpen] = useState(true)
	const [catFilter, setCatFilter] = useState<'all' | WorldAssetCategory>('all')
	const [zone, setZone] = useState<ZoneId>('homestead')
	const [lighting, setLighting] = useState<LightingPreset>('morning')
	const [zoom, setZoom] = useState(3)
	const [allUpgrades, setAllUpgrades] = useState(true)
	const [useGrassPatch, setUseGrassPatch] = useState(true)
	const [abMode, setAbMode] = useState<'generated' | 'template'>('generated')
	const [forcedAction, setForcedAction] = useState<PlayerAction | null>(null)
	const [forcedFacing, setForcedFacing] = useState<Facing>('down')
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState<string | null>(null)

	const overridesMap = useMemo(() => {
		const out: Record<string, string> = {}
		for (const key of ASSET_KEYS) {
			const dataUrl = images[worldOutputKey(`${key}.png`)] ?? images[worldOutputKey(key)]
			if (dataUrl) out[key] = dataUrl
		}
		return out
	}, [images])

	const replacedCount = Object.keys(overridesMap).length

	const filteredWorldItems = useMemo(
		() =>
			catFilter === 'all' ? WORLD_CATALOG : WORLD_CATALOG.filter((it) => it.category === catFilter),
		[catFilter]
	)

	// Mount PreviewController once
	useEffect(() => {
		const canvas = canvasRef.current
		if (!canvas) return
		const ctrl = new PreviewController(canvas, {
			zone: 'homestead',
			dayProgress: LIGHTING_PROGRESS.morning,
			zoom: 3,
			allUpgrades: true,
			forcedAction: null,
			forcedFacing: null
		})
		ctrlRef.current = ctrl
		return () => {
			ctrl.destroy()
			ctrlRef.current = null
		}
	}, [])

	// Non-passive wheel zoom listener so Chrome never logs a passive-listener intervention
	useEffect(() => {
		const canvas = canvasRef.current
		if (!canvas) return
		const handleWheel = (e: WheelEvent) => {
			e.preventDefault()
			const dir = e.deltaY < 0 ? 1 : -1
			setZoom((z) => Math.max(2, Math.min(4, z + dir)))
		}
		canvas.addEventListener('wheel', handleWheel, { passive: false })
		return () => canvas.removeEventListener('wheel', handleWheel)
	}, [])

	// Sync reactive options into controller
	useEffect(() => {
		ctrlRef.current?.updateOptions({
			zone,
			dayProgress: LIGHTING_PROGRESS[lighting],
			zoom,
			allUpgrades,
			forcedAction,
			forcedFacing: forcedAction ? forcedFacing : null
		})
	}, [zone, lighting, zoom, allUpgrades, forcedAction, forcedFacing])

	// Hot-swap pack textures & grass theme on every generation or A/B toggle
	useEffect(() => {
		const ctrl = ctrlRef.current
		if (!ctrl) return
		let cancelled = false
		const useGenerated = abMode === 'generated'
		const theme = useGenerated && grassTheme ? grassTheme : null
		setLoading(true)
		setError(null)
		void ctrl
			.loadPack(
				TEMPLATE_BASE,
				'',
				theme
					? {
							grassHex: theme.grassHex,
							grassDarkHex: theme.grassDarkHex,
							grassLightHex: theme.grassLightHex,
							borderHex: theme.borderHex,
							shadowHex: theme.shadowHex,
							hasGrassPatch64: useGrassPatch && Boolean(overridesMap['tiles/meadow'])
						}
					: {
							grassHex: '#748c4d',
							grassDarkHex: '#647b3d',
							grassLightHex: '#849d5d',
							borderHex: '#465926',
							shadowHex: '#161c22',
							hasGrassPatch64: useGrassPatch
						},
				useGenerated ? overridesMap : undefined
			)
			.then(() => {
				if (!cancelled) setLoading(false)
			})
			.catch((err: unknown) => {
				if (!cancelled) {
					setLoading(false)
					setError(err instanceof Error ? err.message : 'Failed to load Sunmill textures')
				}
			})
		return () => {
			cancelled = true
		}
	}, [abMode, previewRev, grassTheme, overridesMap, useGrassPatch])

	const forceReload = () => {
		const ctrl = ctrlRef.current
		if (!ctrl) return
		const useGenerated = abMode === 'generated'
		setLoading(true)
		void ctrl
			.loadPack(
				TEMPLATE_BASE,
				`r=${Date.now()}`,
				useGenerated && grassTheme ? grassTheme : undefined,
				useGenerated ? overridesMap : undefined
			)
			.then(() => setLoading(false))
			.catch((err: unknown) => {
				setLoading(false)
				setError(err instanceof Error ? err.message : 'Reload failed')
			})
	}

	return (
		<div className="bg-well relative flex h-full min-h-0 flex-1 overflow-hidden select-none">
			{/* Collapsible Left World Asset Browser */}
			{drawerOpen && (
				<aside className="bg-panel border-border-subtle z-20 flex w-[212px] shrink-0 flex-col border-r">
					<div className="border-border-subtle flex h-9 shrink-0 items-center justify-between border-b px-2.5">
						<span className="text-ink-muted text-[10px] font-semibold tracking-wide uppercase">
							{tr('World Assets (')}
							{filteredWorldItems.length})
						</span>
						<button
							type="button"
							aria-label={tr('Close world asset list')}
							onClick={() => setDrawerOpen(false)}
							className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
						>
							<X className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					</div>
					<div className="border-border-subtle flex flex-wrap gap-1 border-b p-1.5">
						{WORLD_CATEGORY_OPTIONS.map((c) => (
							<button
								key={c.id}
								type="button"
								aria-pressed={catFilter === c.id}
								onClick={() => setCatFilter(c.id)}
								className={`rounded px-1.5 py-0.5 text-[9.5px] font-medium ${
									catFilter === c.id
										? 'bg-accent-soft text-accent-ink'
										: 'bg-surface text-ink-muted hover:bg-hover hover:text-ink'
								}`}
							>
								{c.label}
							</button>
						))}
					</div>
					<div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-1.5">
						{filteredWorldItems.map((it) => {
							const st = assetStates[it.id]
							const isSel = selectedAssetId === it.id
							const ready = Boolean(images[worldImageKey('processed', it.id)])
							const qaBadge = st?.qa?.status
							return (
								<button
									key={it.id}
									type="button"
									aria-pressed={isSel}
									onClick={() => selectAsset(it.id, null)}
									className={`flex w-full items-center justify-between gap-1.5 rounded px-2 py-1 text-left text-[10.5px] transition-colors ${
										isSel
											? 'ds-glass-active-row text-ink font-semibold'
											: 'text-ink-muted hover:bg-hover hover:text-ink'
									}`}
								>
									<span className="truncate">{it.label}</span>
									<span className="font-mono-num flex shrink-0 items-center gap-1 text-[9px] opacity-75">
										{qaBadge === 'ok' && (
											<span className="h-1.5 w-1.5 rounded-full bg-[#48a86c]" title={tr('QA OK')} />
										)}
										{qaBadge === 'warn' && (
											<span className="bg-amber h-1.5 w-1.5 rounded-full" title={tr('QA Warn')} />
										)}
										{qaBadge === 'fail' && (
											<span className="bg-danger h-1.5 w-1.5 rounded-full" title={tr('QA Fail')} />
										)}
										{!qaBadge && ready && (
											<span className="bg-accent h-1.5 w-1.5 rounded-full" title={tr('Forged')} />
										)}
										<span>
											{it.width}×{it.height}
										</span>
									</span>
								</button>
							)
						})}
					</div>
				</aside>
			)}

			<div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
				{/* Top Floating Toolbar */}
				<div className="pointer-events-none absolute top-2.5 right-3 left-3 z-20 flex flex-wrap items-center justify-between gap-2">
					<div className="bg-panel/92 border-border-subtle pointer-events-auto flex flex-wrap items-center gap-2 rounded-lg border px-2 py-1.5 shadow-md backdrop-blur">
						<button
							type="button"
							aria-pressed={drawerOpen}
							onClick={() => setDrawerOpen((v) => !v)}
							title={tr('Toggle World Assets browser')}
							className={`flex h-6 items-center gap-1 rounded border px-2 text-[10.5px] transition-colors ${
								drawerOpen
									? 'bg-accent-soft text-accent-ink border-transparent font-medium'
									: 'bg-elevated border-border-subtle text-ink-muted hover:text-ink'
							}`}
						>
							<List className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Assets')}</span>
						</button>

						{/* Zone */}
						<div className="ds-segmented">
							{(
								[
									{ id: 'homestead', label: 'Farm' },
									{ id: 'village', label: 'Village' }
								] as const
							).map((z) => (
								<button
									key={z.id}
									type="button"
									aria-pressed={zone === z.id}
									onClick={() => setZone(z.id)}
									className="ds-segmented-btn h-6 px-2.5 text-[11px]"
								>
									{z.label}
								</button>
							))}
						</div>

						{/* Lighting */}
						<div className="ds-segmented" title={tr('Time of day lighting')}>
							<span className="text-ink-muted flex items-center pl-1.5">
								<Sun className="h-3 w-3" aria-hidden="true" />
							</span>
							{(
								[
									{ id: 'morning', label: 'Morning' },
									{ id: 'golden', label: 'Golden' },
									{ id: 'twilight', label: 'Twilight' }
								] as const
							).map((l) => (
								<button
									key={l.id}
									type="button"
									aria-pressed={lighting === l.id}
									onClick={() => setLighting(l.id)}
									className="ds-segmented-btn h-6 px-2 text-[10.5px]"
								>
									{l.label}
								</button>
							))}
						</div>

						{/* Zoom */}
						<div className="ds-segmented">
							{([2, 3, 4] as const).map((z) => (
								<button
									key={z}
									type="button"
									aria-pressed={zoom === z}
									onClick={() => setZoom(z)}
									className="ds-segmented-btn font-mono-num h-6 px-2 text-[10.5px]"
								>
									{z}×
								</button>
							))}
						</div>

						{/* Barn Demo & 4×4 Grass */}
						<button
							type="button"
							aria-pressed={allUpgrades}
							onClick={() => setAllUpgrades((v) => !v)}
							className={`h-6 rounded border px-2 text-[10.5px] transition-colors ${
								allUpgrades
									? 'bg-accent-soft text-accent-ink border-transparent font-medium'
									: 'bg-elevated border-border-subtle text-ink-muted hover:text-ink'
							}`}
						>
							{tr('Barn & Herd')}
						</button>
						<button
							type="button"
							aria-pressed={useGrassPatch}
							onClick={() => setUseGrassPatch((v) => !v)}
							className={`h-6 rounded border px-2 text-[10.5px] transition-colors ${
								useGrassPatch
									? 'bg-accent-soft text-accent-ink border-transparent font-medium'
									: 'bg-elevated border-border-subtle text-ink-muted hover:text-ink'
							}`}
						>
							{tr('4×4 Grass')}
						</button>
					</div>

					<div className="bg-panel/92 border-border-subtle pointer-events-auto flex items-center gap-2 rounded-lg border px-2 py-1.5 shadow-md backdrop-blur">
						{/* Live Swatch + Replaced Count */}
						<div className="flex items-center gap-1.5 px-1">
							<span
								className="border-border-strong h-3 w-3 rounded-sm border"
								style={{
									background: abMode === 'generated' && grassTheme ? grassTheme.grassHex : '#75a743'
								}}
							/>
							<span className="text-ink-muted font-mono-num text-[10.5px]">
								{replacedCount}/{TOTAL_WORLD_PNG_COUNT} {tr('PNGs')}
							</span>
						</div>

						{/* A/B Mode */}
						<div className="ds-segmented">
							<button
								type="button"
								aria-pressed={abMode === 'generated'}
								onClick={() => setAbMode('generated')}
								className="ds-segmented-btn h-6 gap-1 px-2 text-[10.5px]"
							>
								<Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
								<span>{tr('Forged')}</span>
							</button>
							<button
								type="button"
								aria-pressed={abMode === 'template'}
								onClick={() => setAbMode('template')}
								className="ds-segmented-btn h-6 px-2 text-[10.5px]"
							>
								{tr('Template')}
							</button>
						</div>

						<button
							type="button"
							onClick={() => ctrlRef.current?.centerOnPlayer()}
							title={tr('Center camera on player')}
							className="bg-elevated border-border-subtle text-ink-muted hover:text-ink flex h-6 w-6 items-center justify-center rounded border"
						>
							<Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							onClick={forceReload}
							title={tr('Reload textures')}
							className="bg-elevated border-border-subtle text-ink-muted hover:text-ink flex h-6 w-6 items-center justify-center rounded border"
						>
							<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					</div>
				</div>

				{/* Main Interactive Canvas */}
				<canvas
					ref={canvasRef}
					className="block h-full w-full cursor-grab active:cursor-grabbing"
					style={{ imageRendering: 'pixelated' }}
				/>

				{/* Loading / Error overlay */}
				{(loading || error) && (
					<div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
						<div className="bg-panel/90 border-border-subtle text-ink rounded-lg border px-4 py-2 text-[12px] shadow-md">
							{error ? `Error: ${error}` : tr('Loading Sunmill world…')}
						</div>
					</div>
				)}

				{/* Bottom Floating Action Tester Bar */}
				<div className="pointer-events-none absolute right-3 bottom-3 left-3 z-20 flex flex-wrap items-center justify-between gap-2">
					<div className="bg-panel/92 border-border-subtle pointer-events-auto flex flex-wrap items-center gap-2 rounded-lg border px-2 py-1.5 shadow-md backdrop-blur">
						<div className="ds-segmented">
							{ACTIONS.map((act) => (
								<button
									key={act.label}
									type="button"
									aria-pressed={forcedAction === act.id}
									onClick={() => setForcedAction(act.id)}
									className="ds-segmented-btn h-6 px-2 text-[10.5px]"
								>
									{act.label}
								</button>
							))}
						</div>

						<div className="ds-segmented">
							{FACINGS.map((f) => (
								<button
									key={f.id}
									type="button"
									aria-pressed={forcedFacing === f.id}
									onClick={() => setForcedFacing(f.id)}
									className="ds-segmented-btn h-6 px-2 text-[11px]"
								>
									{f.label}
								</button>
							))}
						</div>
					</div>

					<div className="bg-panel/85 border-border-subtle text-ink-muted rounded-md border px-2.5 py-1 text-[10.5px] backdrop-blur">
						{tr('WASD move · Drag pan · Wheel zoom')}
					</div>
				</div>
			</div>
		</div>
	)
}
