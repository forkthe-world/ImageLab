// Sprite Animation Strip & 3x3 Seamless Tile Live Preview Card
// ------------------------------------------------------------
// Description: Live integer-scaled canvas preview for sprite strips (2-12 FPS),
// 3x3 seamless tiles, and 1-click $0 4-Frame Idle Breathing animation synthesis.

import { Pause, Play, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Layer } from '../../../lib/types'
import { useStudioStore } from '../../../store/studioStore'
import { useTr } from '../../../lib/i18n'

export function PixelPreviewCard({ layer }: { layer: Layer | undefined }) {
	const tr = useTr()
	const synthesizeLayerIdleStrip = useStudioStore((s) => s.synthesizeLayerIdleStrip)

	const cols = Math.max(1, layer?.pixelSpec?.params.cols ?? 1)
	const rows = Math.max(1, layer?.pixelSpec?.params.rows ?? 1)
	const totalFrames = cols * rows
	const isSeamless = Boolean(layer?.pixelSpec?.params.seamlessTile)

	const [mode, setMode] = useState<'anim' | 'tile' | 'single'>(() =>
		totalFrames > 1 ? 'anim' : isSeamless ? 'tile' : 'single'
	)
	const [fps, setFps] = useState<4 | 6 | 8 | 12>(6)
	const [playing, setPlaying] = useState(true)
	const [frameIdx, setFrameIdx] = useState(0)
	const canvasRef = useRef<HTMLCanvasElement>(null)
	const imgRef = useRef<HTMLImageElement | null>(null)
	const [imgLoadedSeq, setImgLoadedSeq] = useState(0)

	useEffect(() => {
		if (totalFrames > 1) setMode('anim')
		else if (isSeamless) setMode('tile')
	}, [totalFrames, isSeamless])

	useEffect(() => {
		if (!layer?.srcDataUrl || typeof Image === 'undefined') {
			imgRef.current = null
			return
		}
		const img = new Image()
		img.onload = () => {
			imgRef.current = img
			setImgLoadedSeq((n) => n + 1)
		}
		img.src = layer.srcDataUrl
	}, [layer?.srcDataUrl])

	useEffect(() => {
		if (mode !== 'anim' || !playing || totalFrames <= 1) return
		const timer = window.setInterval(
			() => {
				setFrameIdx((f) => (f + 1) % totalFrames)
			},
			Math.round(1000 / fps)
		)
		return () => window.clearInterval(timer)
	}, [mode, playing, fps, totalFrames])

	useEffect(() => {
		const canvas = canvasRef.current
		const img = imgRef.current
		if (!canvas) return
		const ctx = canvas.getContext('2d')
		if (!ctx) return
		ctx.clearRect(0, 0, canvas.width, canvas.height)
		if (!img || !img.naturalWidth || !img.naturalHeight) return

		ctx.imageSmoothingEnabled = false

		if (mode === 'tile') {
			const tw = img.naturalWidth
			const th = img.naturalHeight
			const scale = Math.max(
				1,
				Math.floor(Math.min((canvas.width - 8) / (tw * 3), (canvas.height - 8) / (th * 3)))
			)
			const drawW = tw * scale
			const drawH = th * scale
			const ox = Math.floor((canvas.width - drawW * 3) * 0.5)
			const oy = Math.floor((canvas.height - drawH * 3) * 0.5)
			for (let ry = 0; ry < 3; ry++) {
				for (let rx = 0; rx < 3; rx++) {
					ctx.drawImage(img, ox + rx * drawW, oy + ry * drawH, drawW, drawH)
				}
			}
		} else if (mode === 'anim' && totalFrames > 1) {
			const safeFrame = frameIdx % totalFrames
			const col = safeFrame % cols
			const row = Math.floor(safeFrame / cols)
			const fw = Math.max(1, Math.floor(img.naturalWidth / cols))
			const fh = Math.max(1, Math.floor(img.naturalHeight / rows))
			const scale = Math.max(
				1,
				Math.floor(Math.min((canvas.width - 12) / fw, (canvas.height - 12) / fh))
			)
			const dw = fw * scale
			const dh = fh * scale
			const ox = Math.floor((canvas.width - dw) * 0.5)
			const oy = Math.floor((canvas.height - dh) * 0.5)
			ctx.drawImage(img, col * fw, row * fh, fw, fh, ox, oy, dw, dh)
		} else {
			const sw = img.naturalWidth
			const sh = img.naturalHeight
			const scale = Math.max(
				1,
				Math.floor(Math.min((canvas.width - 12) / sw, (canvas.height - 12) / sh))
			)
			const dw = sw * scale
			const dh = sh * scale
			const ox = Math.floor((canvas.width - dw) * 0.5)
			const oy = Math.floor((canvas.height - dh) * 0.5)
			ctx.drawImage(img, ox, oy, dw, dh)
		}
	}, [mode, frameIdx, cols, rows, totalFrames, imgLoadedSeq])

	if (!layer || layer.kind !== 'raster') return null

	return (
		<div className="border-border-subtle bg-surface space-y-1.5 rounded border p-2 text-[10.5px]">
			<div className="flex items-center justify-between gap-1">
				<div className="ds-segmented">
					<button
						type="button"
						aria-pressed={mode === 'single'}
						onClick={() => setMode('single')}
						className="ds-segmented-btn h-5 px-1.5 text-[10px]"
					>
						1:1
					</button>
					<button
						type="button"
						aria-pressed={mode === 'anim'}
						onClick={() => setMode('anim')}
						className="ds-segmented-btn h-5 px-1.5 text-[10px]"
					>
						{tr('Anim (')}
						{totalFrames}f)
					</button>
					<button
						type="button"
						aria-pressed={mode === 'tile'}
						onClick={() => setMode('tile')}
						className="ds-segmented-btn h-5 px-1.5 text-[10px]"
					>
						{tr('3×3 Tile')}
					</button>
				</div>

				{mode === 'anim' && totalFrames > 1 && (
					<div className="flex items-center gap-1">
						<button
							type="button"
							aria-label={playing ? tr('Pause animation') : tr('Play animation')}
							onClick={() => setPlaying((p) => !p)}
							className="border-border-subtle hover:bg-hover flex h-5 w-5 items-center justify-center rounded border"
						>
							{playing ? (
								<Pause className="h-2.5 w-2.5" aria-hidden="true" />
							) : (
								<Play className="h-2.5 w-2.5" aria-hidden="true" />
							)}
						</button>
						<select
							aria-label={tr('Animation FPS')}
							value={fps}
							onChange={(e) => setFps(Number(e.target.value) as 4 | 6 | 8 | 12)}
							className="bg-panel border-border-subtle h-5 rounded border px-1 font-mono text-[9.5px]"
						>
							<option value={4}>4fps</option>
							<option value={6}>6fps</option>
							<option value={8}>8fps</option>
							<option value={12}>12fps</option>
						</select>
					</div>
				)}
			</div>

			<div className="checker-bg border-border-subtle relative flex h-28 items-center justify-center overflow-hidden rounded border">
				<canvas
					ref={canvasRef}
					width={240}
					height={108}
					style={{ imageRendering: 'pixelated' }}
					className="h-full w-full object-contain"
				/>
				{mode === 'anim' && totalFrames > 1 && (
					<span className="bg-panel/90 border-border-subtle font-mono-num text-ink-muted absolute right-1.5 bottom-1 rounded border px-1 text-[9px]">
						{(frameIdx % totalFrames) + 1}/{totalFrames}
					</span>
				)}
			</div>

			<button
				type="button"
				disabled={layer.locked}
				title={tr(
					'Synthesize a deterministic 4-frame idle breathing animation strip from this sprite ($0)'
				)}
				onClick={() => void synthesizeLayerIdleStrip(layer.id)}
				className="border-border-subtle bg-panel hover:bg-hover flex h-6 w-full items-center justify-center gap-1.5 rounded border font-medium disabled:opacity-45"
			>
				<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
				<span>{tr('Synthesize 4f Idle Strip ($0)')}</span>
			</button>
		</div>
	)
}
