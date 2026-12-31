import {
	ChevronLeft,
	ChevronRight,
	Crosshair,
	Footprints,
	Grid3X3,
	Layers,
	Link2,
	Loader2,
	Map as MapIcon,
	Palette,
	Pause,
	Pencil,
	Pin,
	Play,
	RotateCcw,
	RotateCw,
	Sparkles,
	SunMedium,
	Upload,
	Wand2
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { DOMAIN_PROFILES, PIXEL_PRESET_FORMATS } from '../../../lib/domainProfiles'
import { decodeDataUrlToRgba, type RgbaBuffer } from '../../../lib/pixelPipeline'
import { SPRITE_CATEGORY_OPTIONS, type SpriteCardCategory } from '../../../lib/spriteForge'
import { deriveOklabRecolorVariantRgba } from '../../../lib/spriteRecolor'
import type { PixelPostProcessParams } from '../../../lib/types'
import { useSpriteForgeStore } from '../../../store/spriteForgeStore'
import { getActiveDocument } from '../../../store/studioHelpers'
import { useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'
import { pickImageDataUrls } from './pickImageFiles'
import { useTr } from '../../../lib/i18n'

type InspectViewMode = 'final' | 'compare' | 'tile' | 'anim' | 'autotile'
type InspectMat = 'dark' | 'mid' | 'light'

const MAT_COLORS: Record<InspectMat, { bg: string; checkA: string; checkB: string }> = {
	dark: { bg: '#161210', checkA: '#1d1815', checkB: '#26201c' },
	mid: { bg: '#6e655c', checkA: '#686058', checkB: '#776e65' },
	light: { bg: '#ede6dc', checkA: '#e4dcd0', checkB: '#f2ece3' }
}

export function SpriteInspectorView() {
	const tr = useTr()
	const cards = useSpriteForgeStore((s) => s.cards)
	const profileId = useSpriteForgeStore((s) => s.profileId)
	const selectedCardId = useSpriteForgeStore((s) => s.selectedCardId)
	const batchRunning = useSpriteForgeStore((s) => s.batchRunning)

	const selectCard = useSpriteForgeStore((s) => s.selectCard)
	const updateCard = useSpriteForgeStore((s) => s.updateCard)
	const setCardScaleAnchor = useSpriteForgeStore((s) => s.setCardScaleAnchor)
	const applyPresetToCard = useSpriteForgeStore((s) => s.applyPresetToCard)
	const togglePinAnchor = useSpriteForgeStore((s) => s.togglePinAnchor)
	const generateCard = useSpriteForgeStore((s) => s.generateCard)
	const reprocessCard = useSpriteForgeStore((s) => s.reprocessCard)
	const revertCardRaw = useSpriteForgeStore((s) => s.revertCardRaw)
	const importImageToCard = useSpriteForgeStore((s) => s.importImageToCard)
	const synthesizeIdleCard = useSpriteForgeStore((s) => s.synthesizeIdleCard)
	const expandTerrainTilesetFromAnchor = useSpriteForgeStore(
		(s) => s.expandTerrainTilesetFromAnchor
	)
	const expandCharacterTurnaround = useSpriteForgeStore((s) => s.expandCharacterTurnaround)
	const expandCharacterWalkStrip = useSpriteForgeStore((s) => s.expandCharacterWalkStrip)
	const createRecolorVariant = useSpriteForgeStore((s) => s.createRecolorVariant)
	const openCardOnCanvas = useSpriteForgeStore((s) => s.openCardOnCanvas)

	const activeBible = useStudioStore(
		(s) => getActiveDocument(s).styleBible ?? DOMAIN_PROFILES[profileId]?.defaultStyleBible
	)

	const cardIndex = useMemo(() => {
		const idx = cards.findIndex((c) => c.id === selectedCardId)
		return idx >= 0 ? idx : 0
	}, [cards, selectedCardId])

	const card = cards[cardIndex] ?? null

	const readyAnchorCandidates = useMemo(
		() => cards.filter((c) => c.id !== card?.id && Boolean(c.processedDataUrl)),
		[cards, card?.id]
	)

	const [viewMode, setViewMode] = useState<InspectViewMode>('final')
	const [mat, setMat] = useState<InspectMat>('dark')
	const [showGrid, setShowGrid] = useState(true)
	const [showAnchor, setShowAnchor] = useState(false)
	const [animPlaying, setAnimPlaying] = useState(true)
	const [animFps, setAnimFps] = useState<4 | 6 | 8 | 12>(6)
	const [animFrame, setAnimFrame] = useState(0)
	const [editInstruction, setEditInstruction] = useState('')
	const [editModeOpen, setEditModeOpen] = useState(false)
	const [recolorOpen, setRecolorOpen] = useState(false)
	const [recolorHue, setRecolorHue] = useState(45)
	const [recolorRamp, setRecolorRamp] = useState('')
	const [zoomMult, setZoomMult] = useState<number>(0)

	const canvasRef = useRef<HTMLCanvasElement>(null)
	const recolorPreviewRef = useRef<HTMLCanvasElement>(null)
	const stageWrapRef = useRef<HTMLDivElement>(null)
	const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null)
	const [recolorSrcBuf, setRecolorSrcBuf] = useState<RgbaBuffer | null>(null)
	const [stageBox, setStageBox] = useState({ w: 480, h: 420 })

	useEffect(() => {
		const el = stageWrapRef.current
		if (!el) return
		const ro = new ResizeObserver((entries) => {
			const rect = entries[0]?.contentRect
			if (rect && rect.width > 40 && rect.height > 40) {
				setStageBox({ w: Math.floor(rect.width), h: Math.floor(rect.height) })
			}
		})
		ro.observe(el)
		return () => ro.disconnect()
	}, [])

	useEffect(() => {
		if (!card) return
		setAnimFrame(0)
		setEditModeOpen(false)
		setEditInstruction('')
		setRecolorOpen(false)
		if (card.kind === 'autotile-terrain' && card.autotileInnerDataUrl) {
			setViewMode('autotile')
		} else if (card.params.seamlessTile) {
			setViewMode('tile')
		} else if (card.params.cols > 1 || card.params.rows > 1) {
			setViewMode('anim')
		} else {
			setViewMode('final')
		}
	}, [card?.id])

	// Decode processed image once whenever $0 Recolor tray is open for instant slider preview
	useEffect(() => {
		if (!recolorOpen || !card?.processedDataUrl) {
			setRecolorSrcBuf(null)
			return
		}
		let alive = true
		void decodeDataUrlToRgba(card.processedDataUrl)
			.then((buf) => {
				if (alive) setRecolorSrcBuf(buf)
			})
			.catch(() => {
				if (alive) setRecolorSrcBuf(null)
			})
		return () => {
			alive = false
		}
	}, [recolorOpen, card?.processedDataUrl])

	useEffect(() => {
		const cv = recolorPreviewRef.current
		if (!cv || !recolorOpen || !recolorSrcBuf) return
		const ramp = recolorRamp
			? activeBible?.paletteRamps.find((r) => r.name === recolorRamp)
			: undefined
		const next = deriveOklabRecolorVariantRgba(recolorSrcBuf, {
			hueShiftDeg: recolorHue,
			targetRampColors: ramp?.colors,
			bible: activeBible
		})
		cv.width = next.width
		cv.height = next.height
		const ctx = cv.getContext('2d')
		if (!ctx) return
		ctx.putImageData(new ImageData(new Uint8ClampedArray(next.data), next.width, next.height), 0, 0)
	}, [recolorOpen, recolorSrcBuf, recolorHue, recolorRamp, activeBible])

	useEffect(() => {
		const src = card?.processedDataUrl
		if (!src) {
			setLoadedImg(null)
			return
		}
		let alive = true
		const img = new Image()
		img.onload = () => {
			if (alive) setLoadedImg(img)
		}
		img.src = src
		return () => {
			alive = false
		}
	}, [card?.processedDataUrl])

	const totalFrames = card ? Math.max(1, card.params.cols * card.params.rows) : 1

	useEffect(() => {
		if (viewMode !== 'anim' || !animPlaying || totalFrames <= 1) return
		const interval = window.setInterval(
			() => {
				setAnimFrame((f) => (f + 1) % totalFrames)
			},
			Math.round(1000 / animFps)
		)
		return () => window.clearInterval(interval)
	}, [viewMode, animPlaying, animFps, totalFrames])

	useEffect(() => {
		const canvas = canvasRef.current
		if (!canvas || !card || !loadedImg || viewMode === 'compare' || viewMode === 'autotile') return

		const cols = Math.max(1, card.params.cols)
		const rows = Math.max(1, card.params.rows)
		const cellW = Math.max(1, Math.floor(loadedImg.width / cols))
		const cellH = Math.max(1, Math.floor(loadedImg.height / rows))

		const srcW =
			viewMode === 'tile' ? loadedImg.width * 3 : viewMode === 'anim' ? cellW : loadedImg.width
		const srcH =
			viewMode === 'tile' ? loadedImg.height * 3 : viewMode === 'anim' ? cellH : loadedImg.height

		const availW = Math.max(120, stageBox.w - 48)
		const availH = Math.max(120, stageBox.h - 48)
		const autoScale = Math.max(1, Math.min(24, Math.floor(Math.min(availW / srcW, availH / srcH))))
		const scale = zoomMult > 0 ? zoomMult : autoScale

		const outW = srcW * scale
		const outH = srcH * scale
		canvas.width = outW
		canvas.height = outH

		const ctx = canvas.getContext('2d')
		if (!ctx) return
		ctx.imageSmoothingEnabled = false

		const colors = MAT_COLORS[mat]
		const checker = Math.max(8, Math.min(16, scale))
		for (let y = 0; y < outH; y += checker) {
			for (let x = 0; x < outW; x += checker) {
				const even = ((x / checker + y / checker) & 1) === 0
				ctx.fillStyle = even ? colors.checkA : colors.checkB
				ctx.fillRect(x, y, checker, checker)
			}
		}

		if (viewMode === 'tile') {
			for (let ty = 0; ty < 3; ty++) {
				for (let tx = 0; tx < 3; tx++) {
					ctx.drawImage(
						loadedImg,
						tx * loadedImg.width * scale,
						ty * loadedImg.height * scale,
						loadedImg.width * scale,
						loadedImg.height * scale
					)
				}
			}
		} else if (viewMode === 'anim') {
			const safeFrame = animFrame % totalFrames
			const fc = safeFrame % cols
			const fr = Math.floor(safeFrame / cols)
			ctx.drawImage(loadedImg, fc * cellW, fr * cellH, cellW, cellH, 0, 0, outW, outH)
		} else {
			ctx.drawImage(loadedImg, 0, 0, outW, outH)
		}

		if (showGrid && scale >= 4) {
			ctx.strokeStyle = mat === 'light' ? 'rgba(30,22,16,0.12)' : 'rgba(255,255,255,0.1)'
			ctx.lineWidth = 1
			ctx.beginPath()
			for (let x = scale; x < outW; x += scale) {
				ctx.moveTo(x + 0.5, 0)
				ctx.lineTo(x + 0.5, outH)
			}
			for (let y = scale; y < outH; y += scale) {
				ctx.moveTo(0, y + 0.5)
				ctx.lineTo(outW, y + 0.5)
			}
			ctx.stroke()

			if (viewMode === 'tile') {
				ctx.strokeStyle = 'rgba(196, 104, 30, 0.55)'
				ctx.beginPath()
				for (let i = 1; i < 3; i++) {
					const gx = i * loadedImg.width * scale + 0.5
					const gy = i * loadedImg.height * scale + 0.5
					ctx.moveTo(gx, 0)
					ctx.lineTo(gx, outH)
					ctx.moveTo(0, gy)
					ctx.lineTo(outW, gy)
				}
				ctx.stroke()
			} else if (viewMode === 'final' && (cols > 1 || rows > 1)) {
				ctx.strokeStyle = 'rgba(196, 104, 30, 0.55)'
				ctx.beginPath()
				for (let c = 1; c < cols; c++) {
					const gx = c * cellW * scale + 0.5
					ctx.moveTo(gx, 0)
					ctx.lineTo(gx, outH)
				}
				for (let r = 1; r < rows; r++) {
					const gy = r * cellH * scale + 0.5
					ctx.moveTo(0, gy)
					ctx.lineTo(outW, gy)
				}
				ctx.stroke()
			}
		}

		if (showAnchor && viewMode !== 'tile') {
			const ax = ((card.anchorX ?? Math.floor(cellW * 0.5)) + 0.5) * scale
			const ay = ((card.anchorY ?? Math.max(1, cellH - 2)) + 0.5) * scale
			ctx.strokeStyle = '#c4681e'
			ctx.lineWidth = 1.5
			ctx.beginPath()
			ctx.moveTo(ax - 8, ay)
			ctx.lineTo(ax + 8, ay)
			ctx.moveTo(ax, ay - 8)
			ctx.lineTo(ax, ay + 8)
			ctx.stroke()
		}
	}, [
		card,
		loadedImg,
		viewMode,
		mat,
		showGrid,
		showAnchor,
		animFrame,
		totalFrames,
		stageBox,
		zoomMult
	])

	if (!card) {
		return (
			<div className="text-ink-muted flex flex-1 items-center justify-center text-[12px]">
				{tr('No sprite selected.')}
			</div>
		)
	}

	const isBusy = card.status === 'generating'
	const patchParam = (patch: Partial<PixelPostProcessParams>) => {
		void reprocessCard(card.id, patch)
	}

	const handleUpload = async () => {
		try {
			const items = await pickImageDataUrls({ multiple: false, limit: 1 })
			if (items[0]) {
				await importImageToCard(card.id, items[0].dataUrl)
			}
		} catch {
			// handled by store
		}
	}

	const stepCard = (delta: -1 | 1) => {
		if (cards.length <= 1) return
		const nextIdx = (cardIndex + delta + cards.length) % cards.length
		selectCard(cards[nextIdx]!.id, true)
	}

	return (
		<div className="flex flex-1 overflow-hidden">
			{/* Center Pixel Preview Stage */}
			<div className="flex min-w-0 flex-1 flex-col overflow-hidden">
				{/* Viewer Top Bar */}
				<div className="border-border-subtle bg-toolbar/80 flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5">
					{/* Sprite pager */}
					<div className="flex items-center gap-1">
						<button
							type="button"
							disabled={cards.length <= 1}
							onClick={() => stepCard(-1)}
							title={tr('Previous sprite')}
							className="ds-btn ds-btn-ghost h-6 w-6 justify-center p-0 disabled:opacity-35"
						>
							<ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<span className="text-ink max-w-[160px] truncate px-1 text-[12px] font-medium">
							{card.name}
						</span>
						<span className="text-ink-faint font-mono-num text-[10px]">
							{cardIndex + 1}/{cards.length}
						</span>
						<button
							type="button"
							disabled={cards.length <= 1}
							onClick={() => stepCard(1)}
							title={tr('Next sprite')}
							className="ds-btn ds-btn-ghost h-6 w-6 justify-center p-0 disabled:opacity-35"
						>
							<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					</div>

					{/* View Mode Segmented Switcher */}
					<div role="group" aria-label={tr('Sprite preview mode')} className="ds-segmented">
						{(
							[
								{ id: 'final', label: 'Final' },
								{ id: 'compare', label: 'Compare' },
								{ id: 'tile', label: '3×3 Tile' },
								{ id: 'anim', label: `Anim${totalFrames > 1 ? ` (${totalFrames}f)` : ''}` },
								...(card.kind === 'autotile-terrain'
									? ([{ id: 'autotile', label: 'Autotile' }] as const)
									: [])
							] as ReadonlyArray<{ id: InspectViewMode; label: string }>
						).map((m) => (
							<button
								key={m.id}
								type="button"
								aria-pressed={viewMode === m.id}
								onClick={() => setViewMode(m.id)}
								className="ds-segmented-btn h-5 px-2 text-[10.5px]"
							>
								{m.label}
							</button>
						))}
					</div>

					{/* Mat + Grid + Anchor + Zoom */}
					<div className="flex items-center gap-1.5">
						<div role="group" aria-label={tr('Backdrop mat')} className="ds-segmented">
							{(['dark', 'mid', 'light'] as const).map((m) => (
								<button
									key={m}
									type="button"
									aria-pressed={mat === m}
									onClick={() => setMat(m)}
									title={`${m} backdrop`}
									className="ds-segmented-btn h-5 px-1.5 text-[10px] capitalize"
								>
									{m}
								</button>
							))}
						</div>

						<button
							type="button"
							aria-pressed={showGrid}
							onClick={() => setShowGrid((v) => !v)}
							title={tr('Toggle pixel grid')}
							className={`flex h-6 w-6 items-center justify-center rounded transition-colors ${
								showGrid ? 'bg-elevated text-ink' : 'text-ink-muted hover:bg-hover hover:text-ink'
							}`}
						>
							<Grid3X3 className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							aria-pressed={showAnchor}
							onClick={() => setShowAnchor((v) => !v)}
							title={tr('Toggle anchor crosshair')}
							className={`flex h-6 w-6 items-center justify-center rounded transition-colors ${
								showAnchor ? 'bg-elevated text-ink' : 'text-ink-muted hover:bg-hover hover:text-ink'
							}`}
						>
							<Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
						</button>

						<select
							id="sf-inspect-zoom"
							name="sf-inspect-zoom"
							value={zoomMult}
							onChange={(e) => setZoomMult(Number(e.target.value))}
							title={tr('Integer pixel zoom')}
							className="bg-surface border-border-subtle text-ink font-mono-num h-6 rounded border px-1.5 text-[10px]"
						>
							<option value={0}>{tr('Auto')}</option>
							<option value={2}>2×</option>
							<option value={4}>4×</option>
							<option value={6}>6×</option>
							<option value={8}>8×</option>
							<option value={12}>12×</option>
							<option value={16}>16×</option>
						</select>
					</div>
				</div>

				{/* Stage Body */}
				<div
					ref={stageWrapRef}
					className="relative flex flex-1 items-center justify-center overflow-auto p-6"
					style={{ backgroundColor: MAT_COLORS[mat].bg }}
				>
					{!card.processedDataUrl ? (
						<div className="bg-panel/95 border-border-subtle flex flex-col items-center gap-3 rounded-lg border px-6 py-5 text-center shadow-md">
							{isBusy ? (
								<>
									<Loader2 className="text-accent h-6 w-6 animate-spin" aria-hidden="true" />
									<span className="text-ink text-[12px] font-medium">
										{tr('Forging')} {card.name}...
									</span>
								</>
							) : (
								<>
									<span className="text-ink-muted font-mono-num text-[11px]">
										{card.params.targetW}×{card.params.targetH} px
									</span>
									<div className="flex items-center gap-2">
										<button
											type="button"
											disabled={batchRunning}
											onClick={() => void generateCard(card.id, { mode: 'fresh' })}
											className="ds-btn ds-btn-primary h-7 px-3 text-[11px]"
										>
											<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
											<span>{tr('Generate Sprite')}</span>
										</button>
										<button
											type="button"
											onClick={() => void handleUpload()}
											className="ds-btn ds-btn-ghost h-7 px-3 text-[11px]"
										>
											<Upload className="h-3.5 w-3.5" aria-hidden="true" />
											<span>{tr('Upload PNG')}</span>
										</button>
									</div>
								</>
							)}
						</div>
					) : viewMode === 'autotile' ? (
						<div className="grid max-h-full w-full max-w-[780px] grid-cols-3 gap-3">
							<div className="bg-panel/90 border-border-subtle flex flex-col items-center gap-2 rounded-lg border p-3">
								<span className="text-ink-muted font-mono-num text-[10px] font-semibold uppercase">
									{tr('Outer 48×48 (3×3)')}
								</span>
								<img
									src={card.processedDataUrl}
									alt={`${card.name} outer`}
									className="h-[192px] w-[192px] object-contain"
									style={{ imageRendering: 'pixelated' }}
								/>
							</div>
							<div className="bg-panel/90 border-border-subtle flex flex-col items-center gap-2 rounded-lg border p-3">
								<span className="text-ink-muted font-mono-num text-[10px] font-semibold uppercase">
									{tr('Inner 32×32 ($0)')}
								</span>
								{card.autotileInnerDataUrl ? (
									<img
										src={card.autotileInnerDataUrl}
										alt={`${card.name} inner corners`}
										className="h-[192px] w-[192px] object-contain"
										style={{ imageRendering: 'pixelated' }}
									/>
								) : (
									<span className="text-ink-faint py-16 text-[11px]">{tr('Not synthesized')}</span>
								)}
							</div>
							<div className="bg-panel/90 border-border-subtle flex flex-col items-center gap-2 rounded-lg border p-3">
								<span className="text-ink-muted font-mono-num text-[10px] font-semibold uppercase">
									{tr('Strip 16×48 ($0)')}
								</span>
								{card.autotileStripDataUrl ? (
									<img
										src={card.autotileStripDataUrl}
										alt={`${card.name} vertical strip`}
										className="h-[192px] w-[64px] object-contain"
										style={{ imageRendering: 'pixelated' }}
									/>
								) : (
									<span className="text-ink-faint py-16 text-[11px]">{tr('Not synthesized')}</span>
								)}
							</div>
						</div>
					) : viewMode === 'compare' ? (
						<div className="grid max-h-full w-full max-w-[820px] grid-cols-2 gap-4">
							<div className="bg-panel/90 border-border-subtle flex flex-col items-center gap-2 rounded-lg border p-3">
								<span className="text-ink-muted text-[10px] font-semibold tracking-wider uppercase">
									{tr('Raw AI Source')}
								</span>
								{card.rawSrcDataUrl ? (
									<img
										src={card.rawSrcDataUrl}
										alt={`${card.name} raw`}
										className="max-h-[380px] max-w-full rounded object-contain"
									/>
								) : (
									<span className="text-ink-faint py-16 text-[11px]">{tr('No raw source')}</span>
								)}
							</div>
							<div className="bg-panel/90 border-border-subtle flex flex-col items-center gap-2 rounded-lg border p-3">
								<span className="text-ink-muted text-[10px] font-semibold tracking-wider uppercase">
									{tr('Pixel Final (')}
									{card.params.targetW}×{card.params.targetH})
								</span>
								<img
									src={card.processedDataUrl}
									alt={`${card.name} final`}
									className="max-h-[380px] w-full object-contain"
									style={{ imageRendering: 'pixelated' }}
								/>
							</div>
						</div>
					) : (
						<canvas
							ref={canvasRef}
							className="rounded border border-black/30 shadow-md"
							style={{ imageRendering: 'pixelated' }}
						/>
					)}

					{/* Floating Anim Transport Pill */}
					{viewMode === 'anim' && card.processedDataUrl && (
						<div className="bg-panel/95 border-border-subtle absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border px-3 py-1 shadow-md backdrop-blur-xs">
							<button
								type="button"
								onClick={() => setAnimPlaying((p) => !p)}
								className="text-ink hover:bg-hover rounded p-1"
							>
								{animPlaying ? (
									<Pause className="h-3.5 w-3.5" aria-hidden="true" />
								) : (
									<Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
								)}
							</button>
							<span className="text-ink-muted font-mono-num text-[11px]">
								F{(animFrame % totalFrames) + 1}/{totalFrames}
							</span>
							<div className="flex items-center gap-0.5">
								{([4, 6, 8, 12] as const).map((fps) => (
									<button
										key={fps}
										type="button"
										onClick={() => setAnimFps(fps)}
										className={`font-mono-num rounded px-1.5 py-0.5 text-[10px] ${
											animFps === fps ? 'bg-elevated text-ink' : 'text-ink-muted hover:text-ink'
										}`}
									>
										{fps}fps
									</button>
								))}
							</div>
						</div>
					)}
				</div>
			</div>

			{/* Right Inspector & Live $0 Post-Pipeline Rail */}
			<aside className="border-border-subtle bg-panel flex w-[328px] shrink-0 flex-col overflow-y-auto border-l p-3.5">
				{/* Identity, Anchor & Hero Prompt Composer */}
				<div className="mb-3 flex flex-col gap-2">
					<div className="flex items-center gap-1.5">
						<input
							id="sf-inspect-name"
							name="sf-inspect-name"
							type="text"
							value={card.name}
							onChange={(e) => updateCard(card.id, { name: e.target.value })}
							className="bg-surface border-border-subtle text-ink h-7 min-w-0 flex-1 rounded-md border px-2.5 text-[12px] font-medium"
						/>
						<select
							id="sf-inspect-category"
							name="sf-inspect-category"
							value={card.category}
							onChange={(e) =>
								updateCard(card.id, { category: e.target.value as SpriteCardCategory })
							}
							aria-label={tr('Sprite category')}
							className="bg-surface border-border-subtle text-ink-muted h-7 rounded-md border px-1.5 text-[11px]"
						>
							{SPRITE_CATEGORY_OPTIONS.map((c) => (
								<option key={c.id} value={c.id}>
									{c.label}
								</option>
							))}
						</select>
						<button
							type="button"
							onClick={() => togglePinAnchor(card.id)}
							title={tr('Pin as Anchor reference for other sprites')}
							className={`flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
								card.pinnedAnchor
									? 'bg-accent text-on-accent border-transparent'
									: 'border-border-subtle bg-surface text-ink-muted hover:text-ink'
							}`}
						>
							<Pin className="h-3 w-3" aria-hidden="true" />
						</button>
					</div>

					{/* Inviting Prompt Composer Card */}
					<div className="bg-surface border-border-strong focus-within:border-border-strong overflow-hidden rounded-lg border transition-colors">
						<textarea
							id="sf-inspect-prompt"
							name="sf-inspect-prompt"
							rows={4}
							value={card.prompt}
							onChange={(e) => updateCard(card.id, { prompt: e.target.value })}
							onKeyDown={(e) => {
								if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !isBusy && !batchRunning) {
									e.preventDefault()
									void generateCard(card.id, { mode: 'fresh' })
								}
							}}
							placeholder={tr(
								'Describe silhouette, materials, pose, and mood… (Ctrl+Enter to forge)'
							)}
							className="text-ink placeholder:text-ink-faint block w-full resize-none bg-transparent px-3 pt-2.5 pb-2 text-[12px] leading-relaxed focus:outline-none"
						/>
						<div className="border-border-subtle/70 bg-well/40 flex items-center justify-between gap-1 border-t px-2 py-1">
							<div className="flex items-center gap-1">
								<button
									type="button"
									onClick={() => void handleUpload()}
									title={tr('Import a local PNG into this sprite ($0)')}
									className="text-ink-muted hover:bg-hover hover:text-ink flex h-5 items-center gap-1 rounded px-1.5 text-[10.5px]"
								>
									<Upload className="h-3 w-3" aria-hidden="true" />
									<span>{tr('Upload')}</span>
								</button>
								<button
									type="button"
									disabled={!card.prevRawSrcDataUrl}
									onClick={() => void revertCardRaw(card.id)}
									title={tr('Revert to previous raw AI image ($0)')}
									className="text-ink-muted hover:bg-hover hover:text-ink flex h-5 items-center gap-1 rounded px-1.5 text-[10.5px] disabled:opacity-35"
								>
									<RotateCcw className="h-3 w-3" aria-hidden="true" />
									<span>{tr('Revert')}</span>
								</button>
							</div>
							<button
								type="button"
								disabled={!card.rawSrcDataUrl || isBusy || batchRunning}
								onClick={() => setEditModeOpen((v) => !v)}
								title={tr('Make a targeted AI edit to the current sprite')}
								className={`flex h-5 items-center gap-1 rounded px-1.5 text-[10.5px] transition-colors disabled:opacity-35 ${
									editModeOpen
										? 'bg-accent-soft text-accent-ink font-medium'
										: 'text-ink-muted hover:bg-hover hover:text-ink'
								}`}
							>
								<Wand2 className="h-3 w-3" aria-hidden="true" />
								<span>{tr('AI Edit')}</span>
							</button>
						</div>
					</div>

					{editModeOpen && card.rawSrcDataUrl && (
						<div className="bg-surface border-border-subtle focus-within:border-border-strong flex items-center gap-1.5 rounded-lg border p-1.5">
							<input
								id="sf-inspect-edit-note"
								name="sf-inspect-edit-note"
								type="text"
								value={editInstruction}
								onChange={(e) => setEditInstruction(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === 'Enter' && editInstruction.trim()) {
										void generateCard(card.id, {
											mode: 'edit',
											editPrompt: editInstruction
										})
									}
								}}
								placeholder={tr('e.g. warmer copper cloak, add lantern…')}
								className="text-ink placeholder:text-ink-faint h-6 min-w-0 flex-1 bg-transparent px-1.5 text-[11.5px] focus:outline-none"
							/>
							<button
								type="button"
								disabled={isBusy || !editInstruction.trim()}
								onClick={() =>
									void generateCard(card.id, { mode: 'edit', editPrompt: editInstruction })
								}
								className="ds-btn ds-btn-primary h-6 shrink-0 px-2.5 text-[11px] disabled:opacity-45"
							>
								{tr('Apply')}
							</button>
						</div>
					)}

					<button
						type="button"
						disabled={isBusy || batchRunning}
						onClick={() => void generateCard(card.id, { mode: 'fresh' })}
						title="Ctrl+Enter to forge"
						className="ds-btn ds-btn-primary h-8 w-full justify-center text-[12px] disabled:opacity-45"
					>
						{isBusy ? (
							<Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
						) : (
							<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
						)}
						<span>{card.processedDataUrl ? tr('Regenerate Sprite') : tr('Forge Sprite')}</span>
					</button>

					{/* Per-Card Co-Scaled Blueprint Anchor Lock */}
					<div className="flex items-center gap-1.5">
						<Link2 className="text-ink-faint h-3.5 w-3.5 shrink-0" aria-hidden="true" />
						<label
							htmlFor="sf-inspect-scale-anchor"
							className="text-ink-faint shrink-0 text-[10.5px]"
						>
							{tr('Scale Lock')}
						</label>
						<select
							id="sf-inspect-scale-anchor"
							name="sf-inspect-scale-anchor"
							value={card.scaleAnchorCardId ?? 'auto'}
							onChange={(e) => setCardScaleAnchor(card.id, e.target.value)}
							title={tr(
								'Anchor sprite placed 1:1 on the co-scaled blueprint stage for exact pixel scale & style lock'
							)}
							className="bg-surface border-border-subtle text-ink h-6 min-w-0 flex-1 rounded border px-1.5 text-[10.5px]"
						>
							<option value="auto">{tr('Auto (Pack Anchor)')}</option>
							<option value="none">{tr('Off (Standalone)')}</option>
							{readyAnchorCandidates.map((cand) => (
								<option key={cand.id} value={cand.id}>
									{cand.name} ({cand.params.targetW}×{cand.params.targetH})
								</option>
							))}
						</select>
					</div>
				</div>

				{/* Contextual Anchor Expansion, $0 Recolor & Studio Handoffs */}
				<div className="border-border-subtle mb-3 border-y py-2.5">
					<div className="text-ink-faint mb-1.5 text-[10px] font-semibold tracking-wider uppercase">
						{tr('Expand & Studio Handoff')}
					</div>

					{/* Contextual Expansion Row */}
					{(card.category === 'character' || card.category === 'creature') && (
						<div className="mb-1.5 grid grid-cols-3 gap-1.5">
							<button
								type="button"
								disabled={!card.processedDataUrl || isBusy || batchRunning}
								onClick={() => void expandCharacterTurnaround(card.id, true)}
								title={tr(
									'Lock Front anchor in Slot 1 and forge matching Side & Back views (3×1 Turnaround)'
								)}
								className="ds-btn ds-btn-ghost h-auto flex-col justify-center gap-1 py-1.5 text-[10px] disabled:opacity-35"
							>
								<RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
								<span>{tr('3×1 Turn')}</span>
							</button>
							<button
								type="button"
								disabled={!card.processedDataUrl || isBusy || batchRunning}
								onClick={() => void expandCharacterWalkStrip(card.id, 'Walk', true)}
								title={tr('Forge a co-scaled 4-frame looping walk cycle anchored to this sprite')}
								className="ds-btn ds-btn-ghost h-auto flex-col justify-center gap-1 py-1.5 text-[10px] disabled:opacity-35"
							>
								<Footprints className="h-3.5 w-3.5" aria-hidden="true" />
								<span>{tr('4×1 Walk')}</span>
							</button>
							<button
								type="button"
								disabled={!card.processedDataUrl}
								onClick={() => void synthesizeIdleCard(card.id)}
								title={tr('Synthesize 4-frame breathing idle strip ($0)')}
								className="ds-btn ds-btn-ghost h-auto flex-col justify-center gap-1 py-1.5 text-[10px] disabled:opacity-35"
							>
								<Layers className="h-3.5 w-3.5" aria-hidden="true" />
								<span>{tr('$0 4f Idle')}</span>
							</button>
						</div>
					)}

					{card.category === 'tile' && card.kind !== 'autotile-terrain' && (
						<button
							type="button"
							disabled={!card.processedDataUrl}
							onClick={() => expandTerrainTilesetFromAnchor(card.id)}
							title={tr(
								'Spawn linked 64×64 Grass Patch + Cobble Path, Tilled Soil, Pond Water Autotiles & 4×4 Ground Decos anchored to this tile'
							)}
							className="ds-btn ds-btn-ghost mb-1.5 h-7 w-full justify-center text-[11px] disabled:opacity-35"
						>
							<MapIcon className="text-accent h-3.5 w-3.5" aria-hidden="true" />
							<span>{tr('Expand Terrain Tileset Kit')}</span>
						</button>
					)}

					{/* Universal Actions Row */}
					<div className="grid grid-cols-3 gap-1.5">
						<button
							type="button"
							aria-pressed={recolorOpen}
							disabled={!card.processedDataUrl}
							onClick={() => setRecolorOpen((v) => !v)}
							title={tr('Instant $0 outline-preserving OKLab hue & palette ramp recolor')}
							className={`ds-btn h-auto flex-col justify-center gap-1 py-1.5 text-[10px] disabled:opacity-35 ${
								recolorOpen ? 'bg-accent-soft text-accent-ink border-transparent' : 'ds-btn-ghost'
							}`}
						>
							<Palette className="h-3.5 w-3.5" aria-hidden="true" />
							<span>{tr('$0 Recolor')}</span>
						</button>
						<button
							type="button"
							disabled={!card.processedDataUrl}
							onClick={() => openCardOnCanvas(card.id, { switchToCompose: false })}
							title={tr('Send crisp sprite to Pixel Canvas with Pixel Pencil active')}
							className="ds-btn ds-btn-ghost h-auto flex-col justify-center gap-1 py-1.5 text-[10px] disabled:opacity-35"
						>
							<Pencil className="h-3.5 w-3.5" aria-hidden="true" />
							<span>{tr('Pixel Paint')}</span>
						</button>
						<button
							type="button"
							disabled={!card.processedDataUrl}
							onClick={() => openCardOnCanvas(card.id, { switchToCompose: true })}
							title={tr('Open sprite in Compose for 3D Normal Map & Dynamic Relighting')}
							className="ds-btn ds-btn-ghost h-auto flex-col justify-center gap-1 py-1.5 text-[10px] disabled:opacity-35"
						>
							<SunMedium className="h-3.5 w-3.5" aria-hidden="true" />
							<span>{tr('3D Relight')}</span>
						</button>
					</div>

					{/* Inline $0 OKLab Recolor Tray */}
					{recolorOpen && card.processedDataUrl && (
						<div className="bg-surface border-border-subtle mt-2 flex flex-col gap-2 rounded-lg border p-2.5">
							<div className="flex items-center gap-2.5">
								<div className="bg-well border-border-subtle flex h-14 w-14 shrink-0 items-center justify-center rounded border p-1">
									<canvas
										ref={recolorPreviewRef}
										className="max-h-full max-w-full object-contain"
										style={{ imageRendering: 'pixelated' }}
									/>
								</div>
								<div className="flex min-w-0 flex-1 flex-col gap-1.5">
									<StudioSlider
										label="Hue"
										value={recolorHue}
										defaultValue={0}
										min={-180}
										max={180}
										step={5}
										decimals={0}
										unit="°"
										onChange={setRecolorHue}
										onCommit={setRecolorHue}
										labelClassName="text-ink-muted w-8 shrink-0"
										readoutClassName="font-mono-num w-10 text-right"
									/>
									<select
										id="sf-recolor-ramp"
										name="sf-recolor-ramp"
										value={recolorRamp}
										onChange={(e) => setRecolorRamp(e.target.value)}
										aria-label={tr('Target Style Bible ramp')}
										className="bg-panel border-border-subtle text-ink h-6 rounded border px-1.5 text-[10.5px]"
									>
										<option value="">{tr('Hue Rotation Only')}</option>
										{(activeBible?.paletteRamps ?? []).map((r) => (
											<option key={r.name} value={r.name}>
												{tr('Bias:')} {r.name}
											</option>
										))}
									</select>
								</div>
							</div>
							<button
								type="button"
								onClick={() => {
									void createRecolorVariant(card.id, {
										hueShiftDeg: recolorHue,
										rampName: recolorRamp || undefined
									})
									setRecolorOpen(false)
								}}
								className="ds-btn ds-btn-primary h-6 w-full justify-center text-[11px]"
							>
								{tr('Save Variant ($0)')}
							</button>
						</div>
					)}
				</div>

				{/* Live $0 Pixel Post-Pipeline */}
				<div className="flex flex-col gap-2.5">
					<div className="text-ink-faint text-[10px] font-semibold tracking-wider uppercase">
						{tr('Pixel Post-Pipeline ($0 Live)')}
					</div>

					<select
						id="sf-pipe-preset"
						name="sf-pipe-preset"
						value={card.presetId}
						onChange={(e) => void applyPresetToCard(card.id, e.target.value)}
						className="bg-surface border-border-subtle text-ink h-7 rounded border px-2 text-[11px]"
					>
						{PIXEL_PRESET_FORMATS.map((p) => (
							<option key={p.id} value={p.id}>
								{p.label}
							</option>
						))}
					</select>

					<div className="grid grid-cols-4 gap-1.5">
						{(
							[
								{ id: 'targetW', label: 'W', min: 8, max: 512 },
								{ id: 'targetH', label: 'H', min: 8, max: 512 },
								{ id: 'cols', label: 'Cols', min: 1, max: 16 },
								{ id: 'rows', label: 'Rows', min: 1, max: 16 }
							] as const
						).map((field) => (
							<label key={field.id} className="text-ink-faint flex flex-col gap-0.5 text-[10px]">
								<span>{field.label}</span>
								<input
									id={`sf-pipe-${field.id}`}
									name={`sf-pipe-${field.id}`}
									type="number"
									min={field.min}
									max={field.max}
									value={card.params[field.id]}
									onChange={(e) => {
										const val = Math.max(
											field.min,
											Math.min(field.max, Number(e.target.value) || field.min)
										)
										patchParam({ [field.id]: val })
									}}
									className="bg-surface border-border-subtle text-ink font-mono-num h-6 rounded border px-1.5 text-[11px]"
								/>
							</label>
						))}
					</div>

					{/* Checkboxes */}
					<div className="text-ink-muted grid grid-cols-2 gap-x-2 gap-y-1.5 text-[11px]">
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								id="sf-pipe-removebg"
								name="sf-pipe-removebg"
								type="checkbox"
								checked={card.params.removeBg}
								onChange={(e) => patchParam({ removeBg: e.target.checked })}
								className="accent-accent"
							/>
							<span>{tr('Chroma Cutout')}</span>
						</label>
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								id="sf-pipe-phase"
								name="sf-pipe-phase"
								type="checkbox"
								checked={card.params.autoGridAlign}
								onChange={(e) => patchParam({ autoGridAlign: e.target.checked })}
								className="accent-accent"
							/>
							<span>{tr('Auto-Phase Lock')}</span>
						</label>
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								id="sf-pipe-clean"
								name="sf-pipe-clean"
								type="checkbox"
								checked={card.params.cleanOrphans}
								onChange={(e) =>
									patchParam({
										cleanOrphans: e.target.checked,
										cleanClusters: e.target.checked
									})
								}
								className="accent-accent"
							/>
							<span>{tr('Eye-Safe Clean')}</span>
						</label>
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								id="sf-pipe-quantize"
								name="sf-pipe-quantize"
								type="checkbox"
								checked={card.params.quantize}
								onChange={(e) => patchParam({ quantize: e.target.checked })}
								className="accent-accent"
							/>
							<span>{tr('OKLab Palette')}</span>
						</label>
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								id="sf-pipe-seamless"
								name="sf-pipe-seamless"
								type="checkbox"
								checked={card.params.seamlessTile}
								onChange={(e) => patchParam({ seamlessTile: e.target.checked })}
								className="accent-accent"
							/>
							<span>{tr('Seamless Tile')}</span>
						</label>
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								id="sf-pipe-shadow"
								name="sf-pipe-shadow"
								type="checkbox"
								checked={card.params.groundShadow}
								onChange={(e) => patchParam({ groundShadow: e.target.checked })}
								className="accent-accent"
							/>
							<span>{tr('Ground Shadow')}</span>
						</label>
					</div>

					{/* BG Tolerance slider */}
					{card.params.removeBg && (
						<StudioSlider
							label="BG Tol"
							value={card.params.bgTolerance}
							defaultValue={0.15}
							min={0.02}
							max={0.45}
							step={0.01}
							decimals={2}
							onChange={(v) => patchParam({ bgTolerance: v })}
							onCommit={(v) => patchParam({ bgTolerance: v })}
							labelClassName="text-ink-muted w-12 shrink-0"
							readoutClassName="font-mono-num w-10 text-right"
						/>
					)}

					{/* Kernel + Dither + Outline */}
					<div className="grid grid-cols-3 gap-1.5">
						<label className="text-ink-faint flex flex-col gap-0.5 text-[10px]">
							<span>{tr('Kernel')}</span>
							<select
								id="sf-pipe-kernel"
								name="sf-pipe-kernel"
								value={card.params.downsampleMethod}
								onChange={(e) =>
									patchParam({
										downsampleMethod: e.target.value as PixelPostProcessParams['downsampleMethod']
									})
								}
								className="bg-surface border-border-subtle text-ink h-6 rounded border px-1 text-[10px]"
							>
								<option value="mode">{tr('Mode')}</option>
								<option value="center">{tr('Center')}</option>
								<option value="median">{tr('Median')}</option>
								<option value="area">{tr('Area')}</option>
							</select>
						</label>
						<label className="text-ink-faint flex flex-col gap-0.5 text-[10px]">
							<span>{tr('Dither')}</span>
							<select
								id="sf-pipe-dither"
								name="sf-pipe-dither"
								value={card.params.ditherMode}
								onChange={(e) =>
									patchParam({
										ditherMode: e.target.value as PixelPostProcessParams['ditherMode']
									})
								}
								className="bg-surface border-border-subtle text-ink h-6 rounded border px-1 text-[10px]"
							>
								<option value="none">{tr('None')}</option>
								<option value="bayer2">{tr('Bayer 2×2')}</option>
								<option value="bayer4">{tr('Bayer 4×4')}</option>
							</select>
						</label>
						<label className="text-ink-faint flex flex-col gap-0.5 text-[10px]">
							<span>{tr('Outline')}</span>
							<select
								id="sf-pipe-outline"
								name="sf-pipe-outline"
								value={card.params.outlineMode}
								onChange={(e) =>
									patchParam({
										outlineMode: e.target.value as PixelPostProcessParams['outlineMode']
									})
								}
								className="bg-surface border-border-subtle text-ink h-6 rounded border px-1 text-[10px]"
							>
								<option value="tinted_dark">{tr('1px Tinted')}</option>
								<option value="pure_black">{tr('1px Black')}</option>
								<option value="none">{tr('None')}</option>
							</select>
						</label>
					</div>
				</div>
			</aside>
		</div>
	)
}
