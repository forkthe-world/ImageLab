// Real-Time RGB / Luma Scopes Panel
// ---------------------------------
// Description: Dockable (and standalone) histogram & clipping diagnostic panel rendered via HiDPI Canvas2D.

import { X } from 'lucide-react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { useT } from '../../lib/i18n'
import { computeHistogramBins, type HistogramReport } from '../../lib/scopes'
import type { ImageLabCompositor } from '../../lib/webgl/compositor'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { getActiveCompositor } from './Viewport'

export function ScopesPanel({
	compositorRef,
	docked = false
}: {
	compositorRef?: RefObject<ImageLabCompositor | null>
	docked?: boolean
}) {
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const setScopesOpen = useStudioStore((s) => s.setScopesOpen)
	const canvasRef = useRef<HTMLCanvasElement>(null)
	const [report, setReport] = useState<HistogramReport | null>(null)

	useEffect(() => {
		const timer = setTimeout(() => {
			const comp = compositorRef?.current ?? getActiveCompositor()
			const canvas = canvasRef.current
			if (!comp || !canvas) return
			const rgba = comp.sampleCompositeRgba(160)
			if (!rgba) return
			const rep = computeHistogramBins(rgba, 64)
			setReport(rep)

			const dpr = window.devicePixelRatio || 1
			const w = Math.max(180, Math.round(canvas.clientWidth || 232))
			const h = 86
			canvas.width = Math.round(w * dpr)
			canvas.height = Math.round(h * dpr)
			const ctx = canvas.getContext('2d')
			if (!ctx) return
			ctx.save()
			ctx.scale(dpr, dpr)
			ctx.clearRect(0, 0, w, h)

			// Subtle quarter-tone vertical guides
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
					const py = h - Math.min(1, vals[i]) * (h - 6)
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
			drawCurve(rep.b, 'rgba(196, 104, 30, 0.85)', 'rgba(196, 104, 30, 0.14)')
			drawCurve(rep.luma, 'rgba(235, 226, 214, 0.92)')

			ctx.restore()
		}, 160)

		return () => clearTimeout(timer)
	}, [compositorRef, activeDoc])

	const body = (
		<>
			<div className="bg-well border-border-subtle overflow-hidden rounded border p-1">
				<canvas ref={canvasRef} className="block h-[86px] w-full" />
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
