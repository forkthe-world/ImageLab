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
import { useTr } from '../../../lib/i18n'

const VIEW_W = 240
const VIEW_H = 164
const PAD = 10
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
	const steps = 128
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
	const tr = useTr()
	const [channel, setChannel] = useState<ToneCurveChannel>('rgb')
	const [activePtIdx, setActivePtIdx] = useState<number | null>(null)
	const [hoverReadout, setHoverReadout] = useState<{ inVal: number; outVal: number } | null>(null)
	const [activeModLabel, setActiveModLabel] = useState<string | null>(null)
	const [isDragging, setIsDragging] = useState(false)
	const [hist, setHist] = useState<HistogramReport | null>(null)
	const svgRef = useRef<SVGSVGElement>(null)
	const dragStateRef = useRef<{
		idx: number
		originPt: ToneCurvePoint
		accumPt: { x: number; y: number }
		lastNorm: { x: number; y: number }
		moved: boolean
	} | null>(null)
	const livePointsRef = useRef<ToneCurvePoint[]>([])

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
	livePointsRef.current = activePoints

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

	const clientToSvg = (clientX: number, clientY: number): { sx: number; sy: number } => {
		const svg = svgRef.current
		if (!svg) return { sx: VIEW_W * 0.5, sy: VIEW_H * 0.5 }
		const ctm = svg.getScreenCTM()
		if (ctm) {
			const inv = ctm.inverse()
			return {
				sx: inv.a * clientX + inv.c * clientY + inv.e,
				sy: inv.b * clientX + inv.d * clientY + inv.f
			}
		}
		const rect = svg.getBoundingClientRect()
		return {
			sx: ((clientX - rect.left) / Math.max(1, rect.width)) * VIEW_W,
			sy: ((clientY - rect.top) / Math.max(1, rect.height)) * VIEW_H
		}
	}

	const clientToNorm = (clientX: number, clientY: number): { x: number; y: number } => {
		const { sx, sy } = clientToSvg(clientX, clientY)
		const x = Math.max(0, Math.min(1, (sx - PAD) / PLOT_W))
		const y = Math.max(0, Math.min(1, 1 - (sy - PAD) / PLOT_H))
		return { x, y }
	}

	const findHitPointIndex = (
		clientX: number,
		clientY: number,
		pts: ReadonlyArray<ToneCurvePoint>
	): number => {
		const { sx, sy } = clientToSvg(clientX, clientY)
		let hitIdx = -1
		let bestDist = Infinity
		for (let i = 0; i < pts.length; i++) {
			const isEnd = i === 0 || i === pts.length - 1
			const maxRadius = isEnd ? 18 : 13
			const d = Math.hypot(toSvgX(pts[i]!.x) - sx, toSvgY(pts[i]!.y) - sy)
			if (d <= maxRadius && d < bestDist) {
				bestDist = d
				hitIdx = i
			}
		}
		return hitIdx
	}

	const applyModifiersToTarget = (
		pt: { x: number; y: number },
		drag: {
			idx: number
			originPt: ToneCurvePoint
			accumPt: { x: number; y: number }
			lastNorm: { x: number; y: number }
		},
		mods: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }
	): { x: number; y: number; modLabel: string | null } => {
		// Incremental delta scaling: Alt switches smoothly to 0.25x fine precision mid-drag with zero jump
		const scale = mods.altKey ? 0.25 : 1
		drag.accumPt = {
			x: Math.max(-0.2, Math.min(1.2, drag.accumPt.x + (pt.x - drag.lastNorm.x) * scale)),
			y: Math.max(-0.2, Math.min(1.2, drag.accumPt.y + (pt.y - drag.lastNorm.y) * scale))
		}
		drag.lastNorm = pt

		let nextX = drag.accumPt.x
		let nextY = drag.accumPt.y
		const tags: string[] = []
		if (mods.altKey) tags.push('FINE')

		// Ctrl / Cmd: lock to dominant axis from drag origin (horizontal slide or vertical lift/pull)
		let lockedAxis: 'x' | 'y' | null = null
		if (mods.ctrlKey || mods.metaKey) {
			const dx = Math.abs(nextX - drag.originPt.x)
			const dy = Math.abs(nextY - drag.originPt.y)
			if (dx > dy * 1.25) {
				nextY = drag.originPt.y
				lockedAxis = 'y'
				tags.push('LOCK Y')
			} else {
				nextX = drag.originPt.x
				lockedAxis = 'x'
				tags.push('LOCK X')
			}
		}

		// Shift: snap unlocked axis/axes to 1/8 tonal grid stops (0, 32, 64, ..., 255)
		if (mods.shiftKey) {
			if (lockedAxis !== 'x') nextX = Math.round(nextX * 8) / 8
			if (lockedAxis !== 'y') nextY = Math.round(nextY * 8) / 8
			tags.push('SNAP')
		}

		return {
			x: Math.max(0, Math.min(1, nextX)),
			y: Math.max(0, Math.min(1, nextY)),
			modLabel: tags.length > 0 ? tags.join(' · ') : null
		}
	}

	const updatePointAt = (
		idx: number,
		rawX: number,
		rawY: number,
		basePoints: ReadonlyArray<ToneCurvePoint> = livePointsRef.current
	) => {
		const pts = basePoints.map((p) => ({ ...p }))
		if (idx < 0 || idx >= pts.length) return
		const minX = idx === 0 ? 0 : Math.min(1, pts[idx - 1]!.x + 0.015)
		const maxX = idx === pts.length - 1 ? 1 : Math.max(0, pts[idx + 1]!.x - 0.015)
		const clampedX = Math.max(minX, Math.min(maxX, rawX))
		const clampedY = Math.max(0, Math.min(1, rawY))
		pts[idx] = { x: Number(clampedX.toFixed(3)), y: Number(clampedY.toFixed(3)) }
		livePointsRef.current = pts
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
		const pts = livePointsRef.current
		if (idx < 0 || idx >= pts.length) return
		// First & last handles always reset cleanly to (0,0) / (1,1) on double-click / right-click
		if (idx === 0 || idx === pts.length - 1) {
			const resetEnd = pts.map((p, i) =>
				i === idx ? { x: idx === 0 ? 0 : 1, y: idx === 0 ? 0 : 1 } : p
			)
			livePointsRef.current = resetEnd
			onChange({ ...safeCurves, [channel]: resetEnd })
			onCommit()
			return
		}
		if (pts.length <= 2) return
		const next = pts.filter((_, i) => i !== idx)
		livePointsRef.current = next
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
					{activeModLabel && (
						<span className="bg-accent/15 text-accent rounded border border-transparent px-1 py-px text-[8.5px] font-semibold tracking-wide">
							{activeModLabel}
						</span>
					)}
					{hoverReadout && (
						<span className="font-mono-num text-ink-faint text-[9.5px]">
							{hoverReadout.inVal}→{hoverReadout.outVal}
						</span>
					)}
					<button
						type="button"
						disabled={!hasAnyEdit}
						title={tr('Reset active channel to linear (Shift+Click: reset all channels)')}
						aria-label={`Reset ${channel.toUpperCase()} tone curve`}
						onClick={(e) => {
							if (e.shiftKey) {
								onChange(createIdentityToneCurveSet())
							} else {
								const next = {
									...safeCurves,
									[channel]: [
										{ x: 0, y: 0 },
										{ x: 1, y: 1 }
									]
								}
								onChange(next)
							}
							setActivePtIdx(null)
							onCommit()
						}}
						className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5 disabled:opacity-35"
					>
						<RotateCcw className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>
			</div>

			{/* Interactive Spline Plot */}
			<div
				title={tr(
					'Drag handles (including black/white corners) · Alt+Drag: fine · Ctrl+Drag: lock axis · Shift+Drag: snap · Right-click or Dbl-click: reset/remove'
				)}
				className="bg-well border-border-subtle overflow-hidden rounded border"
			>
				<svg
					ref={svgRef}
					tabIndex={0}
					viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
					aria-label={`Tone curve (${channel.toUpperCase()})`}
					onKeyDown={(e) => {
						if (activePtIdx === null || activePtIdx >= livePointsRef.current.length) return
						if (e.key === 'Delete' || e.key === 'Backspace') {
							e.preventDefault()
							removePointAt(activePtIdx)
							return
						}
						const step = e.shiftKey ? 10 / 255 : 1 / 255
						const cur = livePointsRef.current[activePtIdx]!
						if (e.key === 'ArrowUp') {
							e.preventDefault()
							updatePointAt(activePtIdx, cur.x, cur.y + step)
							onCommit()
						} else if (e.key === 'ArrowDown') {
							e.preventDefault()
							updatePointAt(activePtIdx, cur.x, cur.y - step)
							onCommit()
						} else if (e.key === 'ArrowLeft') {
							e.preventDefault()
							updatePointAt(activePtIdx, cur.x - step, cur.y)
							onCommit()
						} else if (e.key === 'ArrowRight') {
							e.preventDefault()
							updatePointAt(activePtIdx, cur.x + step, cur.y)
							onCommit()
						}
					}}
					onContextMenu={(e) => {
						e.preventDefault()
						const nearest = findHitPointIndex(e.clientX, e.clientY, livePointsRef.current)
						if (nearest >= 0) removePointAt(nearest)
					}}
					onDoubleClick={(e) => {
						const nearest = findHitPointIndex(e.clientX, e.clientY, livePointsRef.current)
						if (nearest >= 0) {
							e.preventDefault()
							removePointAt(nearest)
						}
					}}
					onPointerDown={(e) => {
						if (e.button !== 0) return
						e.currentTarget.focus({ preventScroll: true })
						const currentPts = livePointsRef.current
						const pt = clientToNorm(e.clientX, e.clientY)
						const targetEl = e.target as Element | null
						const attrIdx = targetEl?.getAttribute?.('data-curve-pt-idx')
						let hitIdx =
							attrIdx !== null && attrIdx !== undefined && attrIdx !== ''
								? Number(attrIdx)
								: findHitPointIndex(e.clientX, e.clientY, currentPts)
						if (!Number.isInteger(hitIdx) || hitIdx < 0 || hitIdx >= currentPts.length) {
							hitIdx = findHitPointIndex(e.clientX, e.clientY, currentPts)
						}
						let workingPoints: ToneCurvePoint[] = currentPts
						let insertedNew = false
						if (hitIdx === -1 && currentPts.length < 14) {
							const clampedNewPt = {
								x: Number(Math.max(0.015, Math.min(0.985, pt.x)).toFixed(3)),
								y: Number(Math.max(0, Math.min(1, pt.y)).toFixed(3))
							}
							const nextPts = normalizeCurvePoints([...currentPts, clampedNewPt])
							let insertedIdx = 0
							let minDx = Infinity
							for (let i = 0; i < nextPts.length; i++) {
								const dx = Math.abs(nextPts[i]!.x - clampedNewPt.x)
								if (dx < minDx) {
									minDx = dx
									insertedIdx = i
								}
							}
							workingPoints = nextPts
							livePointsRef.current = nextPts
							hitIdx = insertedIdx
							insertedNew = true
						}
						if (hitIdx >= 0) {
							e.currentTarget.setPointerCapture(e.pointerId)
							const originPt = { ...workingPoints[hitIdx]! }
							dragStateRef.current = {
								idx: hitIdx,
								originPt,
								accumPt: { x: originPt.x, y: originPt.y },
								lastNorm: pt,
								moved: insertedNew
							}
							setActivePtIdx(hitIdx)
							setIsDragging(true)
							if (insertedNew) {
								updatePointAt(hitIdx, originPt.x, originPt.y, workingPoints)
							} else {
								setHoverReadout({
									inVal: Math.round(originPt.x * 255),
									outVal: Math.round(originPt.y * 255)
								})
							}
						}
					}}
					onPointerMove={(e) => {
						const pt = clientToNorm(e.clientX, e.clientY)
						const drag = dragStateRef.current
						if (drag !== null) {
							drag.moved = true
							const target = applyModifiersToTarget(pt, drag, e)
							setActiveModLabel(target.modLabel)
							updatePointAt(drag.idx, target.x, target.y)
						} else {
							setHoverReadout({
								inVal: Math.round(pt.x * 255),
								outVal: Math.round(pt.y * 255)
							})
						}
					}}
					onPointerUp={() => {
						const drag = dragStateRef.current
						setIsDragging(false)
						setActiveModLabel(null)
						if (drag !== null) {
							dragStateRef.current = null
							if (drag.moved) onCommit()
						}
					}}
					onPointerCancel={() => {
						dragStateRef.current = null
						setIsDragging(false)
						setActiveModLabel(null)
					}}
					onPointerLeave={() => {
						if (dragStateRef.current === null) setHoverReadout(null)
					}}
					className="block aspect-[240/164] max-h-[196px] w-full cursor-crosshair touch-none focus:outline-none"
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

					{/* Active Drag Crosshair Guide */}
					{isDragging && activePtIdx !== null && activePoints[activePtIdx] && (
						<g className="pointer-events-none" opacity="0.45">
							<line
								x1={toSvgX(activePoints[activePtIdx]!.x)}
								y1={PAD}
								x2={toSvgX(activePoints[activePtIdx]!.x)}
								y2={PAD + PLOT_H}
								stroke={activeStroke}
								strokeDasharray="2 2"
								strokeWidth="0.9"
							/>
							<line
								x1={PAD}
								y1={toSvgY(activePoints[activePtIdx]!.y)}
								x2={PAD + PLOT_W}
								y2={toSvgY(activePoints[activePtIdx]!.y)}
								stroke={activeStroke}
								strokeDasharray="2 2"
								strokeWidth="0.9"
							/>
						</g>
					)}

					{/* Control Points (endpoints rendered as draggable rounded-square black/white anchors) */}
					{activePoints.map((pt, idx) => {
						const cx = toSvgX(pt.x)
						const cy = toSvgY(pt.y)
						const isFocused = activePtIdx === idx
						const isEndpoint = idx === 0 || idx === activePoints.length - 1
						const half = isFocused ? 4.5 : 3.8
						return (
							<g key={idx} className="cursor-grab active:cursor-grabbing">
								<circle
									cx={cx}
									cy={cy}
									r={isEndpoint ? 14 : 10}
									fill="transparent"
									data-curve-pt-idx={idx}
								/>
								{isEndpoint ? (
									<rect
										x={cx - half}
										y={cy - half}
										width={half * 2}
										height={half * 2}
										rx="1.6"
										fill={isFocused ? activeStroke : 'var(--ds-surface)'}
										stroke={activeStroke}
										strokeWidth={isFocused ? 2 : 1.7}
										className="pointer-events-none"
									/>
								) : (
									<circle
										cx={cx}
										cy={cy}
										r={isFocused ? 4.4 : 3.5}
										fill={isFocused ? activeStroke : 'var(--ds-surface)'}
										stroke={activeStroke}
										strokeWidth={isFocused ? 2.1 : 1.6}
										className="pointer-events-none"
									/>
								)}
							</g>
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
