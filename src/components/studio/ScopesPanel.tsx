// Real-Time RGB Histogram, Parade & Vectorscope Panel
// ---------------------------------------------------
// Description: Dockable (and standalone) HiDPI Canvas2D scopes rack with Histogram,
// 3-channel RGB Waveform Parade, and Rec. 709 polar Vectorscope + clipping diagnostics.

import { X } from 'lucide-react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { useT, useTr } from '../../lib/i18n'
import {
	computeHistogramBins,
	computeParadeBins,
	computeVectorscopeBins,
	type HistogramReport
} from '../../lib/scopes'
import type { ImageLabCompositor } from '../../lib/webgl/compositor'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { getActiveCompositor } from './Viewport'

type ScopeMode = 'histogram' | 'parade' | 'vectorscope'

const VECTOR_TARGETS: ReadonlyArray<{
	label: string
	r: number
	g: number
	b: number
	ink: string
}> = [
	{ label: 'R', r: 1, g: 0, b: 0, ink: 'rgba(205, 58, 42, 0.92)' },
	{ label: 'Y', r: 1, g: 1, b: 0, ink: 'rgba(176, 128, 0, 0.94)' },
	{ label: 'G', r: 0, g: 1, b: 0, ink: 'rgba(46, 146, 78, 0.92)' },
	{ label: 'C', r: 0, g: 1, b: 1, ink: 'rgba(28, 134, 152, 0.92)' },
	{ label: 'B', r: 0, g: 0, b: 1, ink: 'rgba(54, 108, 178, 0.92)' },
	{ label: 'M', r: 1, g: 0, b: 1, ink: 'rgba(156, 72, 66, 0.92)' }
]

export function ScopesPanel({
	compositorRef,
	docked = false
}: {
	compositorRef?: RefObject<ImageLabCompositor | null>
	docked?: boolean
}) {
	const tr = useTr()
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const setScopesOpen = useStudioStore((s) => s.setScopesOpen)
	const canvasRef = useRef<HTMLCanvasElement>(null)
	const [mode, setMode] = useState<ScopeMode>('histogram')
	const [report, setReport] = useState<HistogramReport | null>(null)

	useEffect(() => {
		const timer = setTimeout(() => {
			const comp = compositorRef?.current ?? getActiveCompositor()
			const canvas = canvasRef.current
			if (!comp || !canvas) return
			const sampleEdge = 160
			const rgba = comp.sampleCompositeRgba(sampleEdge)
			if (!rgba) return
			const rep = computeHistogramBins(rgba, 64)
			setReport(rep)

			const dpr = window.devicePixelRatio || 1
			const w = Math.max(180, Math.round(canvas.clientWidth || 232))
			const h = mode === 'vectorscope' ? 124 : 92
			canvas.width = Math.round(w * dpr)
			canvas.height = Math.round(h * dpr)
			const ctx = canvas.getContext('2d')
			if (!ctx) return
			ctx.save()
			ctx.scale(dpr, dpr)
			ctx.clearRect(0, 0, w, h)

			if (mode === 'histogram') {
				ctx.strokeStyle = 'rgba(130, 120, 110, 0.22)'
				ctx.lineWidth = 1
				for (const frac of [0.25, 0.5, 0.75]) {
					const gx = Math.round(w * frac) + 0.5
					ctx.beginPath()
					ctx.moveTo(gx, 0)
					ctx.lineTo(gx, h)
					ctx.stroke()
				}
				const drawCurve = (vals: number[], stroke: string, fill?: string) => {
					ctx.beginPath()
					ctx.moveTo(0, h)
					for (let i = 0; i < vals.length; i++) {
						const px = (i / Math.max(1, vals.length - 1)) * w
						const py = h - Math.min(1, vals[i]!) * (h - 6)
						ctx.lineTo(px, py)
					}
					ctx.lineTo(w, h)
					ctx.closePath()
					if (fill) {
						ctx.fillStyle = fill
						ctx.fill()
					}
					ctx.strokeStyle = stroke
					ctx.lineWidth = 1.25
					ctx.stroke()
				}
				drawCurve(rep.r, 'rgba(224, 90, 71, 0.85)', 'rgba(224, 90, 71, 0.14)')
				drawCurve(rep.g, 'rgba(72, 168, 108, 0.85)', 'rgba(72, 168, 108, 0.14)')
				drawCurve(rep.b, 'rgba(75, 137, 184, 0.85)', 'rgba(75, 137, 184, 0.14)')
				drawCurve(rep.luma, 'rgba(235, 226, 214, 0.92)')
			} else if (mode === 'parade') {
				// Infer actual sampled square/aspect dimensions from RGBA byte length
				const totalPx = rgba.length / 4
				const sW = Math.max(
					1,
					Math.round(Math.sqrt(totalPx * (activeDoc.width / Math.max(1, activeDoc.height))))
				)
				const sH = Math.max(1, Math.round(totalPx / sW))
				const parade = computeParadeBins(rgba, sW, sH, 56, 48)
				const gap = 4
				const panelW = (w - gap * 2) / 3
				const channels: ReadonlyArray<{ data: Float32Array; rgb: string; label: string }> = [
					{ data: parade.r, rgb: '224, 90, 71', label: 'R' },
					{ data: parade.g, rgb: '72, 168, 108', label: 'G' },
					{ data: parade.b, rgb: '75, 137, 184', label: 'B' }
				]
				channels.forEach((ch, ci) => {
					const ox = ci * (panelW + gap)
					ctx.strokeStyle = 'rgba(130, 120, 110, 0.2)'
					ctx.lineWidth = 1
					for (const gf of [0.25, 0.5, 0.75]) {
						const gy = Math.round(h * gf) + 0.5
						ctx.beginPath()
						ctx.moveTo(ox, gy)
						ctx.lineTo(ox + panelW, gy)
						ctx.stroke()
					}
					const cw = panelW / parade.cols
					const rh = (h - 6) / parade.rows
					for (let x = 0; x < parade.cols; x++) {
						for (let y = 0; y < parade.rows; y++) {
							const v = ch.data[x * parade.rows + y]!
							if (v <= 0.04) continue
							ctx.fillStyle = `rgba(${ch.rgb}, ${Math.min(0.95, v * 0.92).toFixed(2)})`
							ctx.fillRect(
								ox + x * cw,
								h - 3 - (y + 1) * rh,
								Math.max(1, cw + 0.3),
								Math.max(1, rh + 0.3)
							)
						}
					}
					ctx.fillStyle = `rgba(${ch.rgb}, 0.9)`
					ctx.font = 'bold 9px sans-serif'
					ctx.fillText(ch.label, ox + 3, 10)
				})
			} else {
				const vec = computeVectorscopeBins(rgba, 96)
				const cx = w * 0.5
				const cy = h * 0.5
				const rad = Math.min(w, h) * 0.44
				ctx.strokeStyle = 'rgba(130, 120, 110, 0.28)'
				ctx.lineWidth = 1
				for (const rf of [0.5, 1]) {
					ctx.beginPath()
					ctx.arc(cx, cy, rad * rf, 0, Math.PI * 2)
					ctx.stroke()
				}
				ctx.beginPath()
				ctx.moveTo(cx - rad, cy)
				ctx.lineTo(cx + rad, cy)
				ctx.moveTo(cx, cy - rad)
				ctx.lineTo(cx, cy + rad)
				ctx.stroke()

				// Skin-tone axis (~123 deg in Cb/Cr space)
				ctx.strokeStyle = 'rgba(196, 104, 30, 0.38)'
				ctx.beginPath()
				ctx.moveTo(cx, cy)
				ctx.lineTo(cx - Math.cos(0.576) * rad, cy - Math.sin(0.576) * rad)
				ctx.stroke()

				// Target boxes (Rec. 709)
				ctx.font = 'bold 8.5px sans-serif'
				ctx.textAlign = 'center'
				ctx.textBaseline = 'middle'
				for (const tgt of VECTOR_TARGETS) {
					const y = 0.2126 * tgt.r + 0.7152 * tgt.g + 0.0722 * tgt.b
					const cb = (tgt.b - y) / 1.8556
					const cr = (tgt.r - y) / 1.5748
					const tx = cx + cb * 2 * rad * 0.88
					const ty = cy - cr * 2 * rad * 0.88
					ctx.strokeStyle = tgt.ink
					ctx.strokeRect(tx - 4, ty - 4, 8, 8)
					ctx.fillStyle = tgt.ink
					ctx.fillText(tgt.label, tx, ty - 9)
				}

				const s = vec.size
				const scale = (rad * 2) / s
				for (let py = 0; py < s; py++) {
					for (let px = 0; px < s; px++) {
						const v = vec.density[py * s + px]!
						if (v <= 0.02) continue
						ctx.fillStyle = `rgba(229, 142, 69, ${Math.min(0.95, 0.22 + v * 0.78).toFixed(2)})`
						ctx.fillRect(
							cx - rad + px * scale,
							cy - rad + py * scale,
							Math.max(1.2, scale),
							Math.max(1.2, scale)
						)
					}
				}
			}

			ctx.restore()
		}, 160)

		return () => clearTimeout(timer)
	}, [compositorRef, activeDoc, mode])

	const body = (
		<>
			<div role="tablist" aria-label={tr('Scope mode')} className="ds-segmented mb-1.5 flex w-full">
				{(
					[
						['histogram', 'Histogram'],
						['parade', 'Parade'],
						['vectorscope', 'Vector']
					] as const
				).map(([id, label]) => (
					<button
						key={id}
						type="button"
						role="tab"
						aria-selected={mode === id}
						aria-pressed={mode === id}
						onClick={() => setMode(id)}
						className="ds-segmented-btn h-5 flex-1 px-1.5 text-[9.5px]"
					>
						{label}
					</button>
				))}
			</div>

			<div className="bg-well border-border-subtle overflow-hidden rounded border p-1">
				<canvas
					ref={canvasRef}
					className={`block w-full ${mode === 'vectorscope' ? 'h-[124px]' : 'h-[92px]'}`}
				/>
			</div>

			{report && (
				<div className="mt-1.5 grid grid-cols-3 gap-1 text-center text-[10px]">
					<div className="bg-surface rounded px-1 py-0.5">
						<div className="text-ink-faint text-[9px]">{t('avgLuma')}</div>
						<div className="font-mono-num font-semibold">{Math.round(report.avgLuma * 100)}%</div>
					</div>
					<div className="bg-surface rounded px-1 py-0.5">
						<div className="text-ink-faint text-[9px]">{t('shadowsClip')}</div>
						<div className="font-mono-num font-semibold">
							{report.clippedShadowsPct.toFixed(1)}%
						</div>
					</div>
					<div className="bg-surface rounded px-1 py-0.5">
						<div className="text-ink-faint text-[9px]">{t('highlightsClip')}</div>
						<div className="font-mono-num text-accent font-semibold">
							{report.clippedHighlightsPct.toFixed(1)}%
						</div>
					</div>
				</div>
			)}
		</>
	)

	if (docked) {
		return <div className="w-full">{body}</div>
	}

	return (
		<div className="floating-panel absolute right-3 bottom-14 z-20 w-64 p-2.5 text-[10px]">
			<div className="mb-1.5 flex items-center justify-between">
				<span className="font-semibold tracking-wide uppercase">{t('scopesTitle')}</span>
				<button
					type="button"
					onClick={() => setScopesOpen(false)}
					aria-label={t('close')}
					className="hover:bg-hover rounded p-0.5"
				>
					<X className="h-3 w-3" aria-hidden="true" />
				</button>
			</div>
			{body}
		</div>
	)
}
