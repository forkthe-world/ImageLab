// Native Seamless Pattern & Tile Maker <dialog>
// ---------------------------------------------
// Description: Interactive live tile repeater (Grid, Brick, Mirror, Mandala) inserting a seamless raster pattern layer.

import { Grid, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useT } from '../../lib/i18n'
import { computePatternTilePlacements, type PatternRepeatMode } from '../../lib/patternMaker'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { StudioSlider } from './StudioSlider'
import { useNativeDialog } from './useNativeDialog'

const REPEAT_MODES: Array<{ id: PatternRepeatMode; label: string }> = [
	{ id: 'grid', label: 'Grid' },
	{ id: 'brick-row', label: 'Brick Row' },
	{ id: 'brick-col', label: 'Brick Col' },
	{ id: 'mirror', label: 'Mirror' },
	{ id: 'mandala', label: 'Mandala' }
]

function drawFallbackTile(ctx: CanvasRenderingContext2D, w: number, h: number) {
	ctx.fillStyle = '#c4681e'
	ctx.beginPath()
	ctx.moveTo(w * 0.5, h * 0.1)
	ctx.lineTo(w * 0.9, h * 0.5)
	ctx.lineTo(w * 0.5, h * 0.9)
	ctx.lineTo(w * 0.1, h * 0.5)
	ctx.closePath()
	ctx.fill()
	ctx.strokeStyle = '#efe8de'
	ctx.lineWidth = Math.max(2, w * 0.06)
	ctx.stroke()
}

export function PatternDialog() {
	const t = useT()
	const open = useStudioStore((s) => s.patternDialogOpen)
	const setPatternDialogOpen = useStudioStore((s) => s.setPatternDialogOpen)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const addRasterLayer = useStudioStore((s) => s.addRasterLayer)

	const dialogRef = useRef<HTMLDialogElement>(null)
	const canvasRef = useRef<HTMLCanvasElement>(null)
	useNativeDialog(dialogRef, open, () => setPatternDialogOpen(false))

	const [mode, setMode] = useState<PatternRepeatMode>('grid')
	const [scalePct, setScalePct] = useState(25)
	const [spacingPx, setSpacingPx] = useState(8)
	const [busy, setBusy] = useState(false)

	const sourceLayer = activeDoc.layers.find(
		(l) => l.id === activeDoc.selectedLayerId && Boolean(l.srcDataUrl)
	)

	useEffect(() => {
		if (!open) return
		let cancelled = false
		const renderPreview = async () => {
			const canvas = canvasRef.current
			if (!canvas) return
			const ctx = canvas.getContext('2d')
			if (!ctx) return

			let img: HTMLImageElement | null = null
			if (sourceLayer?.srcDataUrl) {
				img = new Image()
				img.crossOrigin = 'anonymous'
				await new Promise<void>((resolve) => {
					img!.onload = () => resolve()
					img!.onerror = () => resolve()
					img!.src = sourceLayer.srcDataUrl!
				})
				if (cancelled) return
			}

			const w = canvas.width
			const h = canvas.height
			ctx.clearRect(0, 0, w, h)
			const tileW = Math.max(16, Math.round(w * (scalePct / 100)))
			const tileH = Math.max(16, Math.round(h * (scalePct / 100)))
			const placements = computePatternTilePlacements(
				w,
				h,
				tileW,
				tileH,
				mode,
				Math.round(spacingPx * 0.3)
			)

			for (const p of placements) {
				ctx.save()
				ctx.translate(p.x + tileW * 0.5, p.y + tileH * 0.5)
				ctx.rotate((p.rotationDeg * Math.PI) / 180)
				ctx.scale(p.scaleX, p.scaleY)
				if (img && img.naturalWidth > 0) {
					ctx.drawImage(img, -tileW * 0.5, -tileH * 0.5, tileW, tileH)
				} else {
					ctx.translate(-tileW * 0.5, -tileH * 0.5)
					drawFallbackTile(ctx, tileW, tileH)
				}
				ctx.restore()
			}
		}

		void renderPreview()
		return () => {
			cancelled = true
		}
	}, [open, mode, scalePct, spacingPx, sourceLayer?.srcDataUrl])

	const handleInsert = async () => {
		setBusy(true)
		try {
			const out = document.createElement('canvas')
			out.width = activeDoc.width
			out.height = activeDoc.height
			const ctx = out.getContext('2d')!

			let img: HTMLImageElement | null = null
			if (sourceLayer?.srcDataUrl) {
				img = new Image()
				img.crossOrigin = 'anonymous'
				await new Promise<void>((resolve) => {
					img!.onload = () => resolve()
					img!.onerror = () => resolve()
					img!.src = sourceLayer.srcDataUrl!
				})
			}

			const tileW = Math.max(24, Math.round(activeDoc.width * (scalePct / 100)))
			const tileH = Math.max(24, Math.round(activeDoc.height * (scalePct / 100)))
			const placements = computePatternTilePlacements(
				activeDoc.width,
				activeDoc.height,
				tileW,
				tileH,
				mode,
				spacingPx
			)
			for (const p of placements) {
				ctx.save()
				ctx.translate(p.x + tileW * 0.5, p.y + tileH * 0.5)
				ctx.rotate((p.rotationDeg * Math.PI) / 180)
				ctx.scale(p.scaleX, p.scaleY)
				if (img && img.naturalWidth > 0) {
					ctx.drawImage(img, -tileW * 0.5, -tileH * 0.5, tileW, tileH)
				} else {
					ctx.translate(-tileW * 0.5, -tileH * 0.5)
					drawFallbackTile(ctx, tileW, tileH)
				}
				ctx.restore()
			}

			addRasterLayer({
				name: `Pattern · ${mode}`,
				srcDataUrl: out.toDataURL('image/png'),
				width: activeDoc.width,
				height: activeDoc.height
			})
			dialogRef.current?.close()
		} finally {
			setBusy(false)
		}
	}

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="pattern-dialog-title"
			className="w-[420px]"
		>
			<div className="border-border-subtle flex items-center justify-between border-b px-4 py-3">
				<h1 id="pattern-dialog-title" className="font-heading flex items-center gap-2 text-base">
					<Grid className="text-accent h-4 w-4" aria-hidden="true" />
					<span>{t('patternMakerTitle')}</span>
				</h1>
				<button
					type="button"
					aria-label={t('close')}
					onClick={() => dialogRef.current?.close()}
					className="hover:bg-hover rounded p-1"
				>
					<X className="h-4 w-4" aria-hidden="true" />
				</button>
			</div>

			<div className="space-y-3 p-4 text-xs">
				<div className="checker-bg border-border-subtle flex justify-center overflow-hidden rounded border p-2">
					<canvas ref={canvasRef} width={256} height={256} className="block h-56 w-56 rounded" />
				</div>

				<div className="space-y-1">
					<span className="text-ink-muted block font-medium">{t('patternRepeat')}</span>
					<div className="grid grid-cols-5 gap-1">
						{REPEAT_MODES.map((m) => (
							<button
								key={m.id}
								type="button"
								aria-pressed={mode === m.id}
								onClick={() => setMode(m.id)}
								className={`rounded border py-1 text-[10px] font-medium ${
									mode === m.id
										? 'bg-accent-soft border-accent text-accent'
										: 'bg-surface border-border-subtle hover:bg-hover'
								}`}
							>
								{m.label}
							</button>
						))}
					</div>
				</div>

				<StudioSlider
					label={t('patternScale')}
					value={scalePct}
					defaultValue={35}
					min={10}
					max={80}
					step={1}
					decimals={0}
					unit="%"
					onChange={(v) => setScalePct(v)}
					labelClassName="text-ink-muted w-24 truncate"
					readoutClassName="font-mono-num w-10 text-right"
				/>

				<StudioSlider
					label={t('patternSpacing')}
					value={spacingPx}
					defaultValue={0}
					min={0}
					max={64}
					step={1}
					decimals={0}
					unit="px"
					onChange={(v) => setSpacingPx(v)}
					labelClassName="text-ink-muted w-24 truncate"
					readoutClassName="font-mono-num w-10 text-right"
				/>

				<div className="flex justify-end gap-2 pt-1">
					<button
						type="button"
						onClick={() => dialogRef.current?.close()}
						className="ds-btn ds-btn-secondary"
					>
						{t('cancel')}
					</button>
					<button
						type="button"
						disabled={busy}
						onClick={() => void handleInsert()}
						className="ds-btn ds-btn-primary"
					>
						{t('insertPatternLayer')}
					</button>
				</div>
			</div>
		</dialog>
	)
}
