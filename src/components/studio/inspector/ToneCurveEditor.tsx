// Interactive GPU 1D-LUT Cubic Hermite Tone Curve Editor
// ------------------------------------------------------
// Description: Capture One-style interactive Fritsch-Carlson spline editor across
// Master RGB + R/G/B channels with live background histogram, presets, and 60fps GPU LUT updates.

import { RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { computeHistogramBins, type HistogramReport } from '../../../lib/scopes'
import {
	createIdentityToneCurveSet,
	evaluateChannelCurveLut,
	isDefaultToneCurveSet,
	isIdentityChannelCurve,
	normalizeCurvePoints,
	TONE_CURVE_PRESETS,
	type ToneCurveChannel
} from '../../../lib/toneCurve'
import type { ToneCurvePoint, ToneCurveSet } from '../../../lib/types'
import { getActiveCompositor } from '../Viewport'

const VIEW_W = 240
const VIEW_H = 164
const PAD = 8
const PLOT_W = VIEW_W - PAD * 2
const PLOT_H = VIEW_H - PAD * 2

const CHANNEL_TABS: ReadonlyArray<{
	id: ToneCurveChannel
	label: string
	stroke: string
}> = [
	{ id: 'rgb', label: 'RGB', stroke: 'var(--ds-accent)' },
	{ id: 'r', label: 'R', stroke: '#e05a47' },
	{ id: 'g', label: 'G', stroke: '#48a86c' },
	{ id: 'b', label: 'B', stroke: '#4b89b8' }
]

function toSvgX(x01: number): number {
	return PAD + Math.max(0, Math.min(1, x01)) * PLOT_W
}

function toSvgY(y01: number): number {
	return PAD + (1 - Math.max(0, Math.min(1, y01))) * PLOT_H
}

function buildLutSvgPath(points: ReadonlyArray<ToneCurvePoint> | undefined): string {
	const lut = evaluateChannelCurveLut(points)
	const steps = 64
	let d = ''
	for (let i = 0; i <= steps; i++) {
		const idx = Math.min(255, Math.round((i / steps) * 255))
		const x = toSvgX(idx / 255)
		const y = toSvgY(lut[idx]!)
		d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
	}
	return d
}

export function ToneCurveEditor({
	curves,
	onChange,
	onCommit
}: {
	curves: ToneCurveSet | undefined
	onChange: (next: ToneCurveSet) => void
	onCommit: () => void
}) {
	const [channel, setChannel] = useState<ToneCurveChannel>('rgb')
	const [activePtIdx, setActivePtIdx] = useState<number | null>(null)
	const [hoverReadout, setHoverReadout] = useState<{ inVal: number; outVal: number } | null>(null)
	const [hist, setHist] = useState<HistogramReport | null>(null)
	const svgRef = useRef<SVGSVGElement>(null)
	const dragIdxRef = useRef<number | null>(null)

	const safeCurves: ToneCurveSet = useMemo(() => {
		const base = createIdentityToneCurveSet()
		if (!curves) return base
		return {
			rgb: normalizeCurvePoints(curves.rgb),
			r: normalizeCurvePoints(curves.r),
			g: normalizeCurvePoints(curves.g),
			b: normalizeCurvePoints(curves.b)
		}
	}, [curves])

	const activePoints = safeCurves[channel]

	useEffect(() => {
		const timer = window.setTimeout(() => {
			const comp = getActiveCompositor()
			if (!comp) return
			const rgba = comp.sampleCompositeRgba(112)
			if (!rgba) return
			setHist(computeHistogramBins(rgba, 48))
		}, 140)
		return () => window.clearTimeout(timer)
	}, [curves])

	const histPath = useMemo(() => {
		if (!hist) return ''
		const bins =
			channel === 'r' ? hist.r : channel === 'g' ? hist.g : channel === 'b' ? hist.b : hist.luma
		if (!bins || bins.length === 0) return ''
		let d = `M${PAD},${PAD + PLOT_H}`
		for (let i = 0; i < bins.length; i++) {
			const px = PAD + (i / Math.max(1, bins.length - 1)) * PLOT_W
			const py = PAD + PLOT_H - Math.min(1, bins[i]!) * (PLOT_H - 6)
			d += `L${px.toFixed(1)},${py.toFixed(1)}`
		}
		d += `L${PAD + PLOT_W},${PAD + PLOT_H}Z`
		return d
	}, [hist, channel])

	const clientToNorm = (clientX: number, clientY: number): { x: number; y: number } => {
		const svg = svgRef.current
		if (!svg) return { x: 0.5, y: 0.5 }
		const rect = svg.getBoundingClientRect()
		const sx = ((clientX - rect.left) / Math.max(1, rect.width)) * VIEW_W
		const sy = ((clientY - rect.top) / Math.max(1, rect.height)) * VIEW_H
		const x = Math.max(0, Math.min(1, (sx - PAD) / PLOT_W))
		const y = Math.max(0, Math.min(1, 1 - (sy - PAD) / PLOT_H))
		return { x, y }
	}

	const updatePointAt = (idx: number, rawX: number, rawY: number) => {
		const pts = activePoints.map((p) => ({ ...p }))
		if (idx < 0 || idx >= pts.length) return
		const minX = idx === 0 ? 0 : Math.min(1, pts[idx - 1]!.x + 0.015)
		const maxX = idx === pts.length - 1 ? 1 : Math.max(0, pts[idx + 1]!.x - 0.015)
		const clampedX =
			idx === 0 && pts.length > 1
				? Math.min(maxX, Math.max(0, rawX))
				: idx === pts.length - 1 && pts.length > 1
					? Math.max(minX, Math.min(1, rawX))
					: Math.max(minX, Math.min(maxX, rawX))
		const clampedY = Math.max(0, Math.min(1, rawY))
		pts[idx] = { x: Number(clampedX.toFixed(3)), y: Number(clampedY.toFixed(3)) }
		setHoverReadout({
			inVal: Math.round(clampedX * 255),
			outVal: Math.round(clampedY * 255)
		})
		onChange({
			...safeCurves,
			[channel]: pts
		})
	}

	const removePointAt = (idx: number) => {
		if (activePoints.length <= 2) return
		// Keep endpoints pinned unless >2 points and interior removed
		if (idx === 0 || idx === activePoints.length - 1) {
			const resetEnd = activePoints.map((p, i) =>
				i === idx ? { x: idx === 0 ? 0 : 1, y: idx === 0 ? 0 : 1 } : p
			)
			onChange({ ...safeCurves, [channel]: resetEnd })
			onCommit()
			return
		}
		const next = activePoints.filter((_, i) => i !== idx)
		setActivePtIdx(null)
		onChange({ ...safeCurves, [channel]: next })
		onCommit()
	}

	const activeStroke = CHANNEL_TABS.find((c) => c.id === channel)?.stroke ?? 'var(--ds-accent)'
	const hasAnyEdit = !isDefaultToneCurveSet(safeCurves)

	return (
		<div className="space-y-1.5 text-[10.5px] select-none">
			{/* Channel Tabs + Reset */}
			<div className="flex items-center justify-between gap-1">
				<div className="ds-segmented">
					{CHANNEL_TABS.map((tab) => {
						const edited = !isIdentityChannelCurve(safeCurves[tab.id])
						return (
							<button
								key={tab.id}
								type="button"
								aria-pressed={channel === tab.id}
								onClick={() => setChannel(tab.id)}
								className="ds-segmented-btn h-5 gap-1 px-2 text-[10px]"
							>
								<span>{tab.label}</span>
								{edited && (
									<span
										style={{ backgroundColor: tab.stroke }}
										className="inline-block h-1.5 w-1.5 rounded-full"
									/>
								)}
							</button>
						)
					})}
				</div>

				<div className="flex items-center gap-1.5">
					{hoverReadout && (
						<span className="font-mono-num text-ink-faint text-[9.5px]">
							{hoverReadout.inVal}→{hoverReadout.outVal}
						</span>
					)}
					<button
						type="button"
						disabled={!hasAnyEdit}
						title="Reset all tone curves to linear"
						aria-label="Reset tone curves"
						onClick={() => {
							onChange(createIdentityToneCurveSet())
							onCommit()
						}}
						className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5 disabled:opacity-35"
					>
						<RotateCcw className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>
			</div>

			{/* Interactive Spline Plot */}
			<div className="bg-well border-border-subtle overflow-hidden rounded border">
				<svg
					ref={svgRef}
					viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
					aria-label={`Tone curve (${channel.toUpperCase()})`}
					onContextMenu={(e) => {
						e.preventDefault()
						const pt = clientToNorm(e.clientX, e.clientY)
						let nearest = -1
						let bestDist = 0.075
						for (let i = 0; i < activePoints.length; i++) {
							const d = Math.hypot(activePoints[i]!.x - pt.x, activePoints[i]!.y - pt.y)
							if (d < bestDist) {
								bestDist = d
								nearest = i
							}
						}
						if (nearest >= 0) removePointAt(nearest)
					}}
					onPointerDown={(e) => {
						if (e.button !== 0) return
						const pt = clientToNorm(e.clientX, e.clientY)
						let hitIdx = -1
						let bestDist = 0.068
						for (let i = 0; i < activePoints.length; i++) {
							const d = Math.hypot(activePoints[i]!.x - pt.x, activePoints[i]!.y - pt.y)
							if (d < bestDist) {
								bestDist = d
								hitIdx = i
							}
						}
						if (hitIdx === -1 && activePoints.length < 14) {
							const nextPts = normalizeCurvePoints([...activePoints, pt])
							let insertedIdx = 0
							let minDx = Infinity
							for (let i = 0; i < nextPts.length; i++) {
								const dx = Math.abs(nextPts[i]!.x - pt.x)
								if (dx < minDx) {
									minDx = dx
									insertedIdx = i
								}
							}
							onChange({ ...safeCurves, [channel]: nextPts })
							hitIdx = insertedIdx
						}
						if (hitIdx >= 0) {
							e.currentTarget.setPointerCapture(e.pointerId)
							dragIdxRef.current = hitIdx
							setActivePtIdx(hitIdx)
							updatePointAt(hitIdx, pt.x, pt.y)
						}
					}}
					onPointerMove={(e) => {
						const pt = clientToNorm(e.clientX, e.clientY)
						if (dragIdxRef.current !== null) {
							updatePointAt(dragIdxRef.current, pt.x, pt.y)
						} else {
							setHoverReadout({
								inVal: Math.round(pt.x * 255),
								outVal: Math.round(pt.y * 255)
							})
						}
					}}
					onPointerUp={() => {
						if (dragIdxRef.current !== null) {
							dragIdxRef.current = null
							onCommit()
						}
					}}
					onPointerLeave={() => {
						if (dragIdxRef.current === null) setHoverReadout(null)
					}}
					className="block h-[156px] w-full cursor-crosshair touch-none"
				>
					{/* Live Background Histogram */}
					{histPath && <path d={histPath} fill="rgba(196, 104, 30, 0.13)" />}

					{/* Quarter-Tone Grid */}
					{[0.25, 0.5, 0.75].map((f) => (
						<g key={f}>
							<line
								x1={toSvgX(f)}
								y1={PAD}
								x2={toSvgX(f)}
								y2={PAD + PLOT_H}
								stroke="rgba(140, 125, 112, 0.22)"
								strokeWidth="1"
							/>
							<line
								x1={PAD}
								y1={toSvgY(f)}
								x2={PAD + PLOT_W}
								y2={toSvgY(f)}
								stroke="rgba(140, 125, 112, 0.22)"
								strokeWidth="1"
							/>
						</g>
					))}

					{/* Diagonal Identity Baseline */}
					<line
						x1={toSvgX(0)}
						y1={toSvgY(0)}
						x2={toSvgX(1)}
						y2={toSvgY(1)}
						stroke="rgba(140, 125, 112, 0.36)"
						strokeDasharray="3 3"
						strokeWidth="1"
					/>

					{/* Ghost curves of inactive edited channels */}
					{CHANNEL_TABS.filter(
						(t) => t.id !== channel && !isIdentityChannelCurve(safeCurves[t.id])
					).map((t) => (
						<path
							key={t.id}
							d={buildLutSvgPath(safeCurves[t.id])}
							fill="none"
							stroke={t.stroke}
							strokeOpacity="0.38"
							strokeWidth="1.25"
						/>
					))}

					{/* Active Monotonic Cubic Spline */}
					<path
						d={buildLutSvgPath(activePoints)}
						fill="none"
						stroke={activeStroke}
						strokeWidth="1.9"
						strokeLinecap="round"
					/>

					{/* Control Points */}
					{activePoints.map((pt, idx) => {
						const cx = toSvgX(pt.x)
						const cy = toSvgY(pt.y)
						const isFocused = activePtIdx === idx
						return (
							<circle
								key={idx}
								cx={cx}
								cy={cy}
								r={isFocused ? 4.4 : 3.5}
								fill="var(--ds-surface)"
								stroke={activeStroke}
								strokeWidth={isFocused ? 2.1 : 1.6}
								onDoubleClick={(e) => {
									e.stopPropagation()
									removePointAt(idx)
								}}
							/>
						)
					})}
				</svg>
			</div>

			{/* Quick Curve Presets */}
			<div className="grid grid-cols-4 gap-1">
				{(
					Object.entries(TONE_CURVE_PRESETS) as Array<
						[keyof typeof TONE_CURVE_PRESETS, (typeof TONE_CURVE_PRESETS)['linear']]
					>
				).map(([key, preset]) => (
					<button
						key={key}
						type="button"
						onClick={() => {
							onChange({
								rgb: preset.curves.rgb.map((p) => ({ ...p })),
								r: preset.curves.r.map((p) => ({ ...p })),
								g: preset.curves.g.map((p) => ({ ...p })),
								b: preset.curves.b.map((p) => ({ ...p }))
							})
							onCommit()
						}}
						className="border-border-subtle bg-surface hover:bg-hover h-5 truncate rounded border px-1 text-[9.5px]"
					>
						{preset.label.replace('Soft S-Curve', 'Soft S').replace('Crisp Contrast', 'Contrast')}
					</button>
				))}
			</div>
		</div>
	)
}
