// Sprite Forge — Slide-Over Asset Inspector & Live $0 Pixel Post-Pipeline
// -----------------------------------------------------------------------
// Description: Faithful port of sprite_creator's SpriteInspector.tsx integrated
// with ImageLab's Atelier design system and live Pixel Paint / 3D Relight handoffs.

import {
	Check,
	Eye,
	Grid,
	Loader2,
	Paintbrush,
	Pause,
	Pin,
	Play,
	RefreshCw,
	RotateCcw,
	Sparkles,
	Sun,
	Upload,
	Wand2,
	X
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { encodeRgbaToDataUrl } from '../../../lib/pixelPipeline'
import {
	type CatalogItem,
	defaultProceduralIdle,
	getDefaultWorldParams,
	type GuideMode,
	recommendedGuideMode,
	supportsHeadLock,
	WORLD_CATALOG_BY_ID,
	type WorldPostProcessParams
} from '../../../lib/spriteCatalog'
import { getTemplateAssetUrl, getWorldSourceRgba } from '../../../lib/spriteWorldGenerator'
import { worldImageKey } from '../../../lib/spriteWorldPersistence'
import {
	getEffectiveSlotParams,
	getSlotQa,
	useSpriteWorldStore
} from '../../../store/spriteWorldStore'
import { pickImageDataUrls } from './pickImageFiles'
import { useTr } from '../../../lib/i18n'

type ViewerMode = 'final' | 'compare' | 'tile3x3' | 'anim'
type MatMode = 'dark' | 'mid' | 'light'

function useSlotSourceUrl(item: CatalogItem, subId: string | null): string {
	const [url, setUrl] = useState('')
	useEffect(() => {
		if (!subId && item.outputs.length === 1 && item.family !== 'player_strip') {
			setUrl(getTemplateAssetUrl(item.outputs[0]!))
			return
		}
		let cancelled = false
		void getWorldSourceRgba(item, subId)
			.then((buf) => {
				if (!cancelled) setUrl(encodeRgbaToDataUrl(buf))
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [item, subId])
	return url
}

function AnimStripPreview({
	srcUrl,
	cols,
	rows,
	cellW,
	cellH,
	fps,
	playing,
	rowIndex
}: {
	srcUrl: string
	cols: number
	rows: number
	cellW: number
	cellH: number
	fps: number
	playing: boolean
	rowIndex: number
}) {
	const canvasRef = useRef<HTMLCanvasElement | null>(null)
	const [frame, setFrame] = useState(0)

	useEffect(() => {
		if (!playing || cols <= 1) return
		const timer = setInterval(
			() => {
				setFrame((f) => (f + 1) % cols)
			},
			Math.max(50, Math.round(1000 / Math.max(1, fps)))
		)
		return () => clearInterval(timer)
	}, [playing, cols, fps])

	useEffect(() => {
		const canvas = canvasRef.current
		if (!canvas || !srcUrl) return
		let cancelled = false
		const img = new Image()
		img.onload = () => {
			if (cancelled) return
			const ctx = canvas.getContext('2d')
			if (!ctx) return
			const safeRow = Math.min(Math.max(0, rowIndex), Math.max(0, rows - 1))
			const safeCol = frame % Math.max(1, cols)
			const scale = Math.max(2, Math.min(6, Math.floor(176 / Math.max(cellW, cellH))))
			canvas.width = cellW * scale
			canvas.height = cellH * scale
			ctx.imageSmoothingEnabled = false
			ctx.clearRect(0, 0, canvas.width, canvas.height)
			ctx.drawImage(
				img,
				safeCol * cellW,
				safeRow * cellH,
				cellW,
				cellH,
				0,
				0,
				canvas.width,
				canvas.height
			)
		}
		img.src = srcUrl
		return () => {
			cancelled = true
		}
	}, [srcUrl, frame, cols, rows, cellW, cellH, rowIndex])

	return (
		<canvas
			ref={canvasRef}
			className="max-h-44 max-w-full"
			style={{ imageRendering: 'pixelated' }}
		/>
	)
}

export function SpriteWorldInspector() {
	const tr = useTr()
	const selectedAssetId = useSpriteWorldStore((s) => s.selectedAssetId)
	const selectedSubId = useSpriteWorldStore((s) => s.selectedSubId)
	const assetStates = useSpriteWorldStore((s) => s.assetStates)
	const images = useSpriteWorldStore((s) => s.images)
	const busyKeys = useSpriteWorldStore((s) => s.busyKeys)
	const batchRunning = useSpriteWorldStore((s) => s.batchRunning)

	const selectAsset = useSpriteWorldStore((s) => s.selectAsset)
	const patchAsset = useSpriteWorldStore((s) => s.patchAsset)
	const generateSlot = useSpriteWorldStore((s) => s.generateSlot)
	const reprocessSlot = useSpriteWorldStore((s) => s.reprocessSlot)
	const uploadManualPng = useSpriteWorldStore((s) => s.uploadManualPng)
	const revertRaw = useSpriteWorldStore((s) => s.revertRaw)
	const openSlotOnCanvas = useSpriteWorldStore((s) => s.openSlotOnCanvas)

	const item = selectedAssetId ? WORLD_CATALOG_BY_ID[selectedAssetId] : null
	const slotState = item ? assetStates[item.id] : undefined
	const activeSub = useMemo(
		() =>
			item && selectedSubId ? (item.subSpecs.find((s) => s.subId === selectedSubId) ?? null) : null,
		[item, selectedSubId]
	)

	const [viewerMode, setViewerMode] = useState<ViewerMode>('final')
	const [mat, setMat] = useState<MatMode>('dark')
	const [showGrid, setShowGrid] = useState(false)
	const [showGhost, setShowGhost] = useState(false)
	const [fps, setFps] = useState(6)
	const [playing, setPlaying] = useState(true)
	const [animRow, setAnimRow] = useState(0)
	const [editPrompt, setEditPrompt] = useState('')
	const [showPipeline, setShowPipeline] = useState(true)

	// Reset animRow & viewerMode cleanly on item/sub change
	useEffect(() => {
		setAnimRow(0)
		setEditPrompt('')
		if (viewerMode === 'tile3x3' && item && item.family !== 'terrain_meadow') {
			setViewerMode('final')
		}
	}, [selectedAssetId, selectedSubId])

	const sourceUrl = useSlotSourceUrl(
		item ?? WORLD_CATALOG_BY_ID['tiles--meadow']!,
		item ? selectedSubId : null
	)

	// Animation geometry for Anim viewer tab (must stay above early return for Rules of Hooks)
	const animGeom = useMemo(() => {
		if (!item) return null
		if (activeSub && (activeSub.cols > 1 || activeSub.rows > 1)) {
			return {
				cols: activeSub.cols,
				rows: activeSub.rows,
				cellW: activeSub.cellW,
				cellH: activeSub.cellH
			}
		}
		if (item.family === 'player_strip' && item.frameCount && item.frameW && item.frameH) {
			return { cols: item.frameCount, rows: 1, cellW: item.frameW, cellH: item.frameH }
		}
		if (item.family === 'vfx_strip' && item.frameCount) {
			return {
				cols: item.frameCount,
				rows: 1,
				cellW: Math.floor(item.width / item.frameCount),
				cellH: item.height
			}
		}
		if (
			(item.family === 'npc_sheet' || item.family === 'animal_sheet') &&
			item.frameW &&
			item.frameH
		) {
			return {
				cols: Math.max(1, Math.floor(item.width / item.frameW)),
				rows: Math.max(1, Math.floor(item.height / item.frameH)),
				cellW: item.frameW,
				cellH: item.frameH
			}
		}
		return null
	}, [item, activeSub])

	if (!item || !slotState) return null

	const subId = activeSub?.subId ?? null
	const procUrl = images[worldImageKey('processed', item.id, subId)] ?? null
	const rawUrl = images[worldImageKey('raw', item.id, subId)] ?? null
	const prevRawUrl = images[worldImageKey('prevRaw', item.id, subId)] ?? null
	const guideUrl = images[worldImageKey('guide', item.id, subId)] ?? null

	const qa = getSlotQa(slotState, subId)
	const params = getEffectiveSlotParams(item, slotState, subId)
	const isBusy =
		busyKeys.includes(subId ? `${item.id}:${subId}` : item.id) || busyKeys.includes(item.id)
	const hasRaw = Boolean(rawUrl)
	const isRecolor = item.family === 'recolor_variant'
	const isProcIdle = defaultProceduralIdle(item, subId)
	const canHeadLock = supportsHeadLock(item, subId)
	const isTerrain = item.family === 'terrain_meadow' || activeSub?.kind === 'tile_seamless'

	const displayW = activeSub
		? activeSub.cellW > 0
			? activeSub.cols * activeSub.cellW
			: activeSub.width
		: item.width
	const displayH = activeSub
		? activeSub.cellH > 0
			? activeSub.rows * activeSub.cellH
			: activeSub.height
		: item.height

	const updateParam = (patch: Partial<WorldPostProcessParams>) => {
		const next = { ...params, ...patch }
		if (hasRaw || (isRecolor && !slotState.isRecolorOverridden)) {
			void reprocessSlot(item.id, next, subId, true)
		} else {
			if (subId) {
				const prevSub = slotState.subStates[subId] ?? {
					subId,
					hasRaw: false,
					hasPrevRaw: false,
					hasGuide: false,
					hasProcessed: false,
					isIdleOverridden: false,
					params: getDefaultWorldParams(item, subId)
				}
				patchAsset(item.id, {
					subStates: {
						...slotState.subStates,
						[subId]: { ...prevSub, params: next }
					}
				})
			} else {
				patchAsset(item.id, { params: next })
			}
		}
	}

	const handleUploadPng = async () => {
		const picked = await pickImageDataUrls({ multiple: false })
		if (picked[0]) {
			await uploadManualPng(item.id, picked[0].dataUrl, subId)
		}
	}

	const matBgClass =
		mat === 'dark' ? 'bg-[#171311]' : mat === 'mid' ? 'bg-[#4d4640]' : 'bg-[#ebe4da]'

	return (
		<aside className="bg-panel border-border-subtle flex h-full w-[392px] shrink-0 flex-col overflow-hidden border-l">
			{/* Header */}
			<div className="border-border-subtle flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2">
				<div className="min-w-0">
					<div className="flex items-center gap-1.5">
						<h3 className="text-ink truncate text-[12.5px] font-semibold">{item.label}</h3>
						<span className="text-ink-muted font-mono-num shrink-0 text-[10px]">
							{displayW}×{displayH}
						</span>
					</div>
					<div className="text-ink-muted font-mono-num truncate text-[9.5px]">
						{subId ? `${item.id} · ${subId}` : item.id}
					</div>
				</div>

				<div className="flex shrink-0 items-center gap-1">
					<button
						type="button"
						disabled={!procUrl}
						onClick={() => patchAsset(item.id, { approved: !slotState.approved })}
						title={slotState.approved ? tr('Approved') : tr('Approve asset')}
						className={`flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] font-medium disabled:opacity-40 ${
							slotState.approved
								? 'border-success/45 bg-success/12 text-success'
								: 'bg-elevated border-border-subtle text-ink-muted hover:text-ink'
						}`}
					>
						<Check className="h-3 w-3" aria-hidden="true" />
					</button>
					<button
						type="button"
						disabled={!procUrl}
						onClick={() => patchAsset(item.id, { pinnedAnchor: !slotState.pinnedAnchor })}
						title={slotState.pinnedAnchor ? tr('Unpin style anchor') : tr('Pin as style anchor')}
						className={`flex h-6 items-center justify-center rounded border px-1.5 disabled:opacity-40 ${
							slotState.pinnedAnchor
								? 'bg-accent-soft text-accent-ink border-transparent'
								: 'bg-elevated border-border-subtle text-ink-muted hover:text-ink'
						}`}
					>
						<Pin className="h-3 w-3" aria-hidden="true" />
					</button>
					<button
						type="button"
						onClick={() => selectAsset(null)}
						title={tr('Close inspector')}
						className="text-ink-muted hover:bg-hover hover:text-ink flex h-6 w-6 items-center justify-center rounded"
					>
						<X className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
				</div>
			</div>

			{/* Sub-Part Selector Chips (for Meadow 8-part, NPCs 4-part, Animals 5-part) */}
			{item.subSpecs.length > 0 && (
				<div className="border-border-subtle bg-well/50 flex shrink-0 flex-wrap items-center gap-1 border-b px-3 py-1.5">
					<button
						type="button"
						onClick={() => selectAsset(item.id, null)}
						className={`h-5.5 rounded border px-1.5 text-[10px] transition-colors ${
							!subId
								? 'bg-accent-soft text-accent-ink border-transparent font-medium'
								: 'bg-elevated border-border-subtle text-ink-muted hover:text-ink'
						}`}
					>
						{tr('Assembled')}
					</button>
					{item.subSpecs.map((sub) => {
						const subSlot = slotState.subStates[sub.subId]
						const ready = Boolean(subSlot?.hasProcessed)
						const subQa = subSlot?.qa?.status
						const dotClass = !ready
							? 'bg-ink-muted/35'
							: subQa === 'fail'
								? 'bg-danger'
								: subQa === 'warn'
									? 'bg-warning'
									: 'bg-success'
						const active = subId === sub.subId
						return (
							<button
								key={sub.subId}
								type="button"
								onClick={() => selectAsset(item.id, sub.subId)}
								className={`flex h-5.5 items-center gap-1 rounded border px-1.5 text-[10px] transition-colors ${
									active
										? 'bg-accent-soft text-accent-ink border-transparent font-medium'
										: 'bg-elevated border-border-subtle text-ink-muted hover:text-ink'
								}`}
							>
								<span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
								<span>{sub.label.replace(/ \(.*\)$/, '')}</span>
							</button>
						)
					})}
				</div>
			)}

			{/* Scrollable Inspector Body */}
			<div className="min-h-0 flex-1 overflow-y-auto px-3 py-2.5">
				{/* Viewer Toolbar */}
				<div className="mb-1.5 flex items-center justify-between gap-1">
					<div className="ds-segmented">
						<button
							type="button"
							aria-pressed={viewerMode === 'final'}
							onClick={() => setViewerMode('final')}
							className="ds-segmented-btn h-5.5 px-2 text-[10px]"
						>
							{tr('Final')}
						</button>
						<button
							type="button"
							aria-pressed={viewerMode === 'compare'}
							onClick={() => setViewerMode('compare')}
							className="ds-segmented-btn h-5.5 px-2 text-[10px]"
						>
							{tr('Compare')}
						</button>
						{isTerrain && (
							<button
								type="button"
								aria-pressed={viewerMode === 'tile3x3'}
								onClick={() => setViewerMode('tile3x3')}
								className="ds-segmented-btn h-5.5 px-2 text-[10px]"
							>
								3×3
							</button>
						)}
						{animGeom && (
							<button
								type="button"
								aria-pressed={viewerMode === 'anim'}
								onClick={() => setViewerMode('anim')}
								className="ds-segmented-btn h-5.5 px-2 text-[10px]"
							>
								{tr('Anim')}
							</button>
						)}
					</div>

					<div className="flex items-center gap-1">
						<div className="ds-segmented">
							{(['dark', 'mid', 'light'] as const).map((m) => (
								<button
									key={m}
									type="button"
									aria-pressed={mat === m}
									onClick={() => setMat(m)}
									className="ds-segmented-btn h-5.5 px-1.5 text-[9.5px] capitalize"
								>
									{m[0]}
								</button>
							))}
						</div>
						<button
							type="button"
							aria-pressed={showGrid}
							onClick={() => setShowGrid((v) => !v)}
							title={tr('Toggle 16px grid overlay')}
							className={`flex h-5.5 w-5.5 items-center justify-center rounded border ${
								showGrid
									? 'bg-accent-soft text-accent-ink border-transparent'
									: 'bg-elevated border-border-subtle text-ink-muted'
							}`}
						>
							<Grid className="h-3 w-3" aria-hidden="true" />
						</button>
						<button
							type="button"
							aria-pressed={showGhost}
							onClick={() => setShowGhost((v) => !v)}
							title={tr('Overlay ghost template silhouette')}
							className={`flex h-5.5 w-5.5 items-center justify-center rounded border ${
								showGhost
									? 'bg-accent-soft text-accent-ink border-transparent'
									: 'bg-elevated border-border-subtle text-ink-muted'
							}`}
						>
							<Eye className="h-3 w-3" aria-hidden="true" />
						</button>
					</div>
				</div>

				{/* Preview Canvas */}
				<div
					className={`${matBgClass} border-border-subtle relative flex min-h-[196px] items-center justify-center overflow-hidden rounded-lg border p-3`}
				>
					{isBusy ? (
						<div className="text-accent flex flex-col items-center gap-1.5">
							<Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
							<span className="text-[11px] font-medium">{tr('Forging & QA verifying…')}</span>
						</div>
					) : viewerMode === 'compare' ? (
						<div className="grid w-full grid-cols-2 gap-1.5">
							{[
								{ label: 'Template', url: sourceUrl },
								{ label: 'Guide', url: guideUrl },
								{ label: 'Raw 1K', url: rawUrl },
								{ label: 'Final', url: procUrl }
							].map((pane) => (
								<div
									key={pane.label}
									className="bg-well/70 border-border-subtle relative flex h-24 items-center justify-center overflow-hidden rounded border p-1"
								>
									<span className="bg-panel/85 text-ink-muted absolute top-1 left-1 rounded px-1 text-[8.5px]">
										{pane.label}
									</span>
									{pane.url ? (
										<img
											src={pane.url}
											alt={pane.label}
											className="max-h-20 max-w-full object-contain"
											style={{ imageRendering: pane.label === 'Raw 1K' ? 'auto' : 'pixelated' }}
										/>
									) : (
										<span className="text-ink-muted text-[9.5px]">—</span>
									)}
								</div>
							))}
						</div>
					) : viewerMode === 'tile3x3' ? (
						<div
							className="h-44 w-44 rounded border border-white/10"
							style={{
								backgroundImage: `url(${procUrl ?? sourceUrl})`,
								backgroundRepeat: 'repeat',
								backgroundSize: '33.333% 33.333%',
								imageRendering: 'pixelated'
							}}
						/>
					) : viewerMode === 'anim' && animGeom ? (
						<div className="flex flex-col items-center gap-2">
							<AnimStripPreview
								srcUrl={procUrl ?? sourceUrl}
								cols={animGeom.cols}
								rows={animGeom.rows}
								cellW={animGeom.cellW}
								cellH={animGeom.cellH}
								fps={fps}
								playing={playing}
								rowIndex={animRow}
							/>
							<div className="flex items-center gap-1.5">
								<button
									type="button"
									onClick={() => setPlaying((p) => !p)}
									className="bg-panel/85 border-border-subtle text-ink flex h-5.5 items-center gap-1 rounded border px-2 text-[10px]"
								>
									{playing ? <Pause className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
									<span>{playing ? tr('Pause') : tr('Play')}</span>
								</button>
								<div className="ds-segmented">
									{[4, 6, 8, 10].map((v) => (
										<button
											key={v}
											type="button"
											aria-pressed={fps === v}
											onClick={() => setFps(v)}
											className="ds-segmented-btn font-mono-num h-5.5 px-1.5 text-[9.5px]"
										>
											{v}fps
										</button>
									))}
								</div>
								{animGeom.rows > 1 && (
									<select
										id="sf-anim-row"
										name="animRow"
										value={animRow}
										onChange={(e) => setAnimRow(Number(e.target.value))}
										className="bg-panel border-border-subtle text-ink h-5.5 rounded border px-1 text-[10px]"
									>
										{Array.from({ length: animGeom.rows }, (_, i) => (
											<option key={i} value={i}>
												{tr('Row')} {i + 1}
											</option>
										))}
									</select>
								)}
							</div>
						</div>
					) : (
						<div
							onDoubleClick={() =>
								void openSlotOnCanvas(item.id, subId, { switchToCompose: false })
							}
							title={tr('Double-click to open isolated pixel editor')}
							className="relative flex cursor-pointer items-center justify-center"
						>
							{procUrl || sourceUrl ? (
								<img
									src={procUrl ?? sourceUrl}
									alt={item.label}
									className={`max-h-44 max-w-full object-contain ${procUrl ? '' : 'opacity-45'}`}
									style={{ imageRendering: 'pixelated' }}
								/>
							) : (
								<span className="text-ink-muted text-[11px]">{tr('No preview')}</span>
							)}
							{showGhost && sourceUrl && procUrl && (
								<img
									src={sourceUrl}
									alt=""
									className="pointer-events-none absolute inset-0 m-auto max-h-44 max-w-full object-contain opacity-35"
									style={{ imageRendering: 'pixelated' }}
								/>
							)}
							{showGrid && (
								<div
									className="pointer-events-none absolute inset-0 opacity-30"
									style={{
										backgroundImage:
											'linear-gradient(to right, rgba(255,255,255,0.45) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.45) 1px, transparent 1px)',
										backgroundSize: '16px 16px'
									}}
								/>
							)}
						</div>
					)}
				</div>

				{/* QA Report Banner */}
				{qa && (
					<div
						className={`mt-2 rounded-md border px-2.5 py-1.5 text-[10.5px] ${
							qa.status === 'ok'
								? 'border-success/35 bg-success/10 text-success'
								: qa.status === 'warn'
									? 'border-warning/40 bg-warning/10 text-warning'
									: 'border-danger/40 bg-danger/10 text-danger'
						}`}
					>
						<div className="flex items-center justify-between font-semibold uppercase">
							<span>
								{tr('QA')} {qa.status}
							</span>
							<span className="font-mono-num text-[9.5px] font-normal opacity-90">
								{typeof qa.seamScore === 'number' ? `Seam ${Math.round(qa.seamScore)}% · ` : ''}
								{typeof qa.temporalDriftPx === 'number'
									? `Drift ${qa.temporalDriftPx.toFixed(1)}px · `
									: ''}
								{tr('Off-pal')} {Math.round(qa.offPaletteRatio * 100)}%
							</span>
						</div>
						{qa.notes.length > 0 && (
							<ul className="mt-1 space-y-0.5 text-[10px] opacity-90">
								{qa.notes.slice(0, 3).map((n, i) => (
									<li key={i} className="leading-snug">
										• {n}
									</li>
								))}
							</ul>
						)}
					</div>
				)}

				{/* Primary Actions */}
				<div className="mt-2.5 flex flex-col gap-1.5">
					<div className="flex items-center gap-1.5">
						<button
							type="button"
							disabled={isBusy || batchRunning}
							onClick={() => void generateSlot(item.id, { mode: 'fresh', subId })}
							className="ds-btn ds-btn-primary h-7.5 flex-1 gap-1.5 text-[11.5px]"
						>
							{isBusy ? (
								<Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
							) : (
								<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
							)}
							<span>
								{isRecolor && !slotState.isRecolorOverridden
									? tr('Derive $0 Recolor')
									: isProcIdle && !slotState.isIdleOverridden
										? tr('Synthesize $0 Idle')
										: procUrl
											? tr('Regenerate')
											: tr('Forge Sprite')}
							</span>
						</button>

						{(isRecolor || isProcIdle) && (
							<button
								type="button"
								disabled={isBusy || batchRunning}
								onClick={() => void generateSlot(item.id, { mode: 'fresh', subId, forceAi: true })}
								title={tr('Override $0 derivation and call AI model')}
								className="ds-btn ds-btn-secondary h-7.5 px-2 text-[10.5px]"
							>
								{tr('Force AI')}
							</button>
						)}
					</div>

					{/* Studio Handoffs + Upload / Revert */}
					<div className="grid grid-cols-4 gap-1">
						<button
							type="button"
							onClick={() => void openSlotOnCanvas(item.id, subId, { switchToCompose: false })}
							title={tr(
								'Edit sprite in isolated pixel view (Validate or Discard back to Sprite Forge)'
							)}
							className="ds-btn ds-btn-secondary h-6.5 gap-1 px-1.5 text-[10px]"
						>
							<Paintbrush className="text-accent h-3 w-3 shrink-0" aria-hidden="true" />
							<span>{tr('Paint')}</span>
						</button>
						<button
							type="button"
							onClick={() => void openSlotOnCanvas(item.id, subId, { switchToCompose: true })}
							title={tr(
								'Relight sprite in isolated 3D view (Validate or Discard back to Sprite Forge)'
							)}
							className="ds-btn ds-btn-secondary h-6.5 gap-1 px-1.5 text-[10px]"
						>
							<Sun className="text-accent h-3 w-3 shrink-0" aria-hidden="true" />
							<span>{tr('Relight')}</span>
						</button>
						<button
							type="button"
							onClick={() => void handleUploadPng()}
							title={tr('Import custom 1:1 PNG or high-res art into this slot')}
							className="ds-btn ds-btn-secondary h-6.5 gap-1 px-1.5 text-[10px]"
						>
							<Upload className="h-3 w-3 shrink-0" aria-hidden="true" />
							<span>{tr('Import')}</span>
						</button>
						<button
							type="button"
							disabled={!prevRawUrl || isBusy}
							onClick={() => void revertRaw(item.id, subId)}
							title={tr('Revert to previous AI render')}
							className="ds-btn ds-btn-secondary h-6.5 gap-1 px-1.5 text-[10px] disabled:opacity-40"
						>
							<RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
							<span>{tr('Revert')}</span>
						</button>
					</div>

					{/* Targeted AI Edit (when raw render exists) */}
					{hasRaw && (
						<div className="flex items-center gap-1 pt-0.5">
							<input
								id="sf-ai-edit-prompt"
								name="aiEditPrompt"
								type="text"
								value={editPrompt}
								onChange={(e) => setEditPrompt(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === 'Enter' && editPrompt.trim() && !isBusy) {
										void generateSlot(item.id, {
											mode: 'edit',
											subId,
											correctionPrompt: editPrompt.trim()
										})
									}
								}}
								placeholder={tr('Targeted AI fix (e.g. warmer roof, cleaner eyes)…')}
								className="bg-surface border-border-subtle text-ink placeholder:text-ink-faint focus:border-border-strong h-6.5 min-w-0 flex-1 rounded border px-2 text-[10.5px] outline-none"
							/>
							<button
								type="button"
								disabled={!editPrompt.trim() || isBusy || batchRunning}
								onClick={() =>
									void generateSlot(item.id, {
										mode: 'edit',
										subId,
										correctionPrompt: editPrompt.trim()
									})
								}
								className="ds-btn ds-btn-secondary h-6.5 gap-1 px-2 text-[10px] disabled:opacity-40"
							>
								<Wand2 className="h-3 w-3" aria-hidden="true" />
								<span>{tr('Fix')}</span>
							</button>
						</div>
					)}
				</div>

				{/* Guide & Custom Note */}
				<div className="border-border-subtle mt-3 space-y-2 border-t pt-2.5">
					<div className="flex items-center justify-between gap-2">
						<label
							htmlFor="sf-slot-guide-mode"
							className="text-ink-muted text-[10.5px] font-medium"
						>
							{tr('Guide Mode')}
						</label>
						<select
							id="sf-slot-guide-mode"
							name="slotGuideMode"
							value={slotState.guideMode ?? 'auto'}
							onChange={(e) => {
								const val = e.target.value
								patchAsset(item.id, {
									guideMode: val === 'auto' ? null : (val as GuideMode)
								})
							}}
							className="bg-surface border-border-subtle text-ink h-6 rounded border px-1.5 text-[10.5px]"
						>
							<option value="auto">
								{tr('Auto (')}
								{recommendedGuideMode(item, subId)})
							</option>
							<option value="blueprint">{tr('Blueprint')}</option>
							<option value="silhouette">{tr('Pose Silhouette')}</option>
							<option value="retexture">{tr('Retexture')}</option>
						</select>
					</div>

					{!item.isOverlay && (
						<label className="flex cursor-pointer items-center justify-between text-[10.5px]">
							<span className="text-ink-muted">{tr('Co-Scaled 1:1 Anchor Stage')}</span>
							<input
								id="sf-slot-scale-stage"
								name="useScaleStage"
								type="checkbox"
								checked={slotState.useScaleStage}
								onChange={(e) => patchAsset(item.id, { useScaleStage: e.target.checked })}
								className="accent-[var(--ds-accent)]"
							/>
						</label>
					)}

					<input
						id="sf-slot-custom-note"
						name="customPromptNote"
						type="text"
						value={slotState.customPromptNote}
						onChange={(e) => patchAsset(item.id, { customPromptNote: e.target.value })}
						placeholder={tr('Slot prompt note (e.g. moss-covered copper roof)…')}
						className="bg-surface border-border-subtle text-ink placeholder:text-ink-faint focus:border-border-strong h-6.5 w-full rounded border px-2 text-[10.5px] outline-none"
					/>
				</div>

				{/* Live $0 Pixel Post-Pipeline */}
				<div className="border-border-subtle mt-3 border-t pt-2.5">
					<div className="mb-2 flex items-center justify-between">
						<button
							type="button"
							onClick={() => setShowPipeline((v) => !v)}
							className="text-ink text-[11px] font-semibold tracking-tight"
						>
							{tr('Pixel Post-Pipeline ($0 live)')} {showPipeline ? '▾' : '▸'}
						</button>
						<button
							type="button"
							onClick={() => updateParam(getDefaultWorldParams(item, subId))}
							title={tr('Reset slot pipeline parameters to defaults')}
							className="text-ink-muted hover:text-ink flex items-center gap-0.5 text-[10px]"
						>
							<RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
							<span>{tr('Reset')}</span>
						</button>
					</div>

					{showPipeline && (
						<div className="space-y-2 text-[10.5px]">
							{/* Fit Mode & Scale Method */}
							<div className="grid grid-cols-2 gap-1.5">
								<label className="flex flex-col gap-0.5">
									<span className="text-ink-muted text-[9.5px]">{tr('Fit Mode')}</span>
									<select
										id="sf-pp-fit-mode"
										name="fitMode"
										value={params.fitMode}
										onChange={(e) =>
											updateParam({ fitMode: e.target.value as WorldPostProcessParams['fitMode'] })
										}
										className="bg-surface border-border-subtle text-ink h-6 rounded border px-1.5 text-[10.5px]"
									>
										<option value="fit_source">{tr('Fit Source')}</option>
										<option value="fit_height">{tr('Fit Height')}</option>
										<option value="canvas">{tr('Full Canvas')}</option>
									</select>
								</label>
								<label className="flex flex-col gap-0.5">
									<span className="text-ink-muted text-[9.5px]">{tr('Downsample')}</span>
									<select
										id="sf-pp-scale-method"
										name="scaleMethod"
										value={params.scaleMethod}
										onChange={(e) =>
											updateParam({
												scaleMethod: e.target.value as WorldPostProcessParams['scaleMethod']
											})
										}
										className="bg-surface border-border-subtle text-ink h-6 rounded border px-1.5 text-[10.5px]"
									>
										<option value="mode">{tr('Mode (Crisp)')}</option>
										<option value="center">{tr('Center')}</option>
										<option value="median">{tr('Median')}</option>
										<option value="area">{tr('Area')}</option>
									</select>
								</label>
							</div>

							{/* BG Tolerance & Fit Scale */}
							<div className="space-y-1.5">
								<div className="flex items-center justify-between gap-2">
									<label htmlFor="sf-pp-bg-tol" className="text-ink-muted">
										{tr('BG Tolerance')}
									</label>
									<span className="font-mono-num text-ink text-[10px]">
										{params.bgTolerance.toFixed(2)}
									</span>
								</div>
								<input
									id="sf-pp-bg-tol"
									name="bgTolerance"
									type="range"
									min={0.04}
									max={0.4}
									step={0.01}
									value={params.bgTolerance}
									onChange={(e) => updateParam({ bgTolerance: Number(e.target.value) })}
									className="w-full accent-[var(--ds-accent)]"
								/>

								<div className="flex items-center justify-between gap-2">
									<label htmlFor="sf-pp-fit-scale" className="text-ink-muted">
										{tr('Fit Scale')}
									</label>
									<span className="font-mono-num text-ink text-[10px]">
										{params.fitScale.toFixed(2)}×
									</span>
								</div>
								<input
									id="sf-pp-fit-scale"
									name="fitScale"
									type="range"
									min={0.7}
									max={1.35}
									step={0.02}
									value={params.fitScale}
									onChange={(e) => updateParam({ fitScale: Number(e.target.value) })}
									className="w-full accent-[var(--ds-accent)]"
								/>

								<div className="flex items-center justify-between gap-2">
									<label htmlFor="sf-pp-pal-str" className="text-ink-muted">
										{tr('OKLab Palette Lock')}
									</label>
									<span className="font-mono-num text-ink text-[10px]">
										{Math.round(params.paletteStrength * 100)}%
									</span>
								</div>
								<input
									id="sf-pp-pal-str"
									name="paletteStrength"
									type="range"
									min={0}
									max={1}
									step={0.05}
									value={params.paletteStrength}
									onChange={(e) => updateParam({ paletteStrength: Number(e.target.value) })}
									className="w-full accent-[var(--ds-accent)]"
								/>
							</div>

							{/* Outline & Dither */}
							<div className="grid grid-cols-2 gap-1.5">
								<label className="flex flex-col gap-0.5">
									<span className="text-ink-muted text-[9.5px]">{tr('Outline')}</span>
									<select
										id="sf-pp-outline"
										name="outlineOverride"
										value={params.outlineOverride}
										onChange={(e) => {
											const val = e.target.value as WorldPostProcessParams['outlineOverride']
											updateParam({
												outlineOverride: val,
												outlineThickness: val === 'none' ? 0 : 1
											})
										}}
										className="bg-surface border-border-subtle text-ink h-6 rounded border px-1.5 text-[10.5px]"
									>
										<option value="bible">{tr('Style Bible')}</option>
										<option value="tinted_dark">{tr('1px Tinted')}</option>
										<option value="pure_black">{tr('1px Dark')}</option>
										<option value="none">{tr('None')}</option>
									</select>
								</label>
								<label className="flex flex-col gap-0.5">
									<span className="text-ink-muted text-[9.5px]">{tr('Dither')}</span>
									<select
										id="sf-pp-dither"
										name="ditherMode"
										value={params.ditherMode}
										onChange={(e) =>
											updateParam({
												ditherMode: e.target.value as WorldPostProcessParams['ditherMode']
											})
										}
										className="bg-surface border-border-subtle text-ink h-6 rounded border px-1.5 text-[10.5px]"
									>
										<option value="none">{tr('None')}</option>
										<option value="bayer2">{tr('Bayer 2×2')}</option>
										<option value="bayer4">{tr('Bayer 4×4')}</option>
									</select>
								</label>
							</div>

							{/* Toggles Grid */}
							<div className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-0.5">
								<label className="flex cursor-pointer items-center gap-1.5">
									<input
										id="sf-pp-autophase"
										name="autoPhase"
										type="checkbox"
										checked={params.autoPhase}
										onChange={(e) => updateParam({ autoPhase: e.target.checked })}
										className="accent-[var(--ds-accent)]"
									/>
									<span className="text-ink-muted">{tr('Auto-Phase')}</span>
								</label>
								<label className="flex cursor-pointer items-center gap-1.5">
									<input
										id="sf-pp-despeckle"
										name="despeckle"
										type="checkbox"
										checked={params.despeckle}
										onChange={(e) => updateParam({ despeckle: e.target.checked })}
										className="accent-[var(--ds-accent)]"
									/>
									<span className="text-ink-muted">{tr('Despeckle')}</span>
								</label>
								<label className="flex cursor-pointer items-center gap-1.5">
									<input
										id="sf-pp-clusters"
										name="clusterClean"
										type="checkbox"
										checked={params.clusterClean > 0}
										onChange={(e) => updateParam({ clusterClean: e.target.checked ? 2 : 0 })}
										className="accent-[var(--ds-accent)]"
									/>
									<span className="text-ink-muted">{tr('Cluster Clean')}</span>
								</label>
								<label className="flex cursor-pointer items-center gap-1.5">
									<input
										id="sf-pp-shadow"
										name="addShadow"
										type="checkbox"
										checked={params.addShadow}
										onChange={(e) => updateParam({ addShadow: e.target.checked })}
										className="accent-[var(--ds-accent)]"
									/>
									<span className="text-ink-muted">{tr('Ground Shadow')}</span>
								</label>
							</div>

							{/* Head-Lock to Turnaround (Animations) */}
							{canHeadLock && (
								<div className="bg-surface/70 border-border-subtle space-y-1.5 rounded border p-2">
									<label className="flex cursor-pointer items-center justify-between">
										<span className="text-ink font-medium">{tr('Head-Lock to Turnaround')}</span>
										<input
											id="sf-pp-headlock"
											name="lockHeadToTurnaround"
											type="checkbox"
											checked={params.lockHeadToTurnaround}
											onChange={(e) => updateParam({ lockHeadToTurnaround: e.target.checked })}
											className="accent-[var(--ds-accent)]"
										/>
									</label>
									{params.lockHeadToTurnaround && (
										<>
											<div className="flex items-center justify-between">
												<label htmlFor="sf-pp-head-ratio" className="text-ink-muted text-[9.5px]">
													{tr('Head Ratio')}
												</label>
												<span className="font-mono-num text-[9.5px]">
													{Math.round(params.headLockRatio * 100)}%
												</span>
											</div>
											<input
												id="sf-pp-head-ratio"
												name="headLockRatio"
												type="range"
												min={0.4}
												max={0.72}
												step={0.02}
												value={params.headLockRatio}
												onChange={(e) => updateParam({ headLockRatio: Number(e.target.value) })}
												className="w-full accent-[var(--ds-accent)]"
											/>
										</>
									)}
								</div>
							)}

							{/* Terrain Seamless Controls */}
							{isTerrain && (
								<div className="bg-surface/70 border-border-subtle space-y-1.5 rounded border p-2">
									<label className="flex cursor-pointer items-center justify-between">
										<span className="text-ink-muted">{tr('Flatten Tile Center')}</span>
										<input
											id="sf-pp-flatten"
											name="flattenTileCenter"
											type="checkbox"
											checked={params.flattenTileCenter}
											onChange={(e) => updateParam({ flattenTileCenter: e.target.checked })}
											className="accent-[var(--ds-accent)]"
										/>
									</label>
									<div className="flex items-center justify-between">
										<label htmlFor="sf-pp-seamless" className="text-ink-muted text-[9.5px]">
											{tr('Seamless Edge Blend')}
										</label>
										<span className="font-mono-num text-[9.5px]">{params.seamlessBlend}px</span>
									</div>
									<input
										id="sf-pp-seamless"
										name="seamlessBlend"
										type="range"
										min={0}
										max={6}
										step={1}
										value={params.seamlessBlend}
										onChange={(e) => updateParam({ seamlessBlend: Number(e.target.value) })}
										className="w-full accent-[var(--ds-accent)]"
									/>
								</div>
							)}

							{/* Recolor Hue Shift */}
							{isRecolor && (
								<div className="bg-surface/70 border-border-subtle space-y-1.5 rounded border p-2">
									<div className="flex items-center justify-between">
										<label htmlFor="sf-pp-hue" className="text-ink-muted text-[9.5px]">
											{tr('OKLab Hue Shift')}
										</label>
										<span className="font-mono-num text-[9.5px]">
											{Math.round(params.recolorHueShift)}°
										</span>
									</div>
									<input
										id="sf-pp-hue"
										name="recolorHueShift"
										type="range"
										min={-180}
										max={180}
										step={5}
										value={params.recolorHueShift}
										onChange={(e) => updateParam({ recolorHueShift: Number(e.target.value) })}
										className="w-full accent-[var(--ds-accent)]"
									/>
								</div>
							)}
						</div>
					)}
				</div>
			</div>
		</aside>
	)
}
