// Interactive Contour Curve Editor (Zero Dependencies)
// ----------------------------------------------------
// Description: Compact SVG contour editor supporting 12 presets, click-to-add control
// points, drag-to-shape, double-click corner toggle, right-click delete, and invert.

import { useRef, useState } from 'react'
import {
	CONTOUR_PRESETS,
	createContourSpec,
	evaluateContourLut256,
	type ContourPresetId,
	type ContourSpec
} from '../../../lib/layerFx/contourPresets'
import { useTr } from '../../../lib/i18n'

const W = 136
const H = 68

export function ContourEditor({
	label,
	value,
	onChange
}: {
	label: string
	value?: ContourSpec
	onChange: (next: ContourSpec) => void
}) {
	const tr = useTr()
	const spec = value ?? createContourSpec('linear')
	const svgRef = useRef<SVGSVGElement>(null)
	const [dragIdx, setDragIdx] = useState<number | null>(null)
	const [expanded, setExpanded] = useState(false)

	const lut = evaluateContourLut256(spec)
	const pathD = Array.from({ length: 64 }, (_, i) => {
		const idx = Math.min(255, Math.round((i / 63) * 255))
		const x = (i / 63) * W
		const y = H - (lut[idx]! / 255) * H
		return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
	}).join(' ')

	const pointerToNorm = (clientX: number, clientY: number) => {
		const el = svgRef.current
		if (!el) return { x: 0, y: 0 }
		const r = el.getBoundingClientRect()
		return {
			x: Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width))),
			y: Math.max(0, Math.min(1, 1 - (clientY - r.top) / Math.max(1, r.height)))
		}
	}

	const updatePoint = (idx: number, x: number, y: number) => {
		const nextPts = spec.points.map((pt, i) => {
			if (i !== idx) return pt
			const isEnd = i === 0 || i === spec.points.length - 1
			return { ...pt, x: isEnd ? (i === 0 ? 0 : 1) : x, y }
		})
		onChange({ ...spec, presetId: 'custom', points: nextPts })
	}

	const displayLabel = tr(label)

	return (
		<div className="space-y-1.5">
			<div className="flex items-center justify-between gap-2">
				<span className="text-ink-muted shrink-0 text-[10.5px]">{displayLabel}</span>
				<div className="flex min-w-0 flex-1 items-center gap-1">
					<select
						aria-label={`${displayLabel} ${tr('preset')}`}
						value={spec.presetId}
						onChange={(e) => {
							const id = e.target.value as ContourPresetId
							if (id !== 'custom') onChange(createContourSpec(id))
						}}
						className="ds-select h-6 min-w-0 flex-1 text-[10px]"
					>
						{CONTOUR_PRESETS.map((p) => (
							<option key={p.id} value={p.id}>
								{tr(p.label)}
							</option>
						))}
						{spec.presetId === 'custom' && <option value="custom">{tr('Custom')}</option>}
					</select>
					<button
						type="button"
						aria-expanded={expanded}
						onClick={() => setExpanded((v) => !v)}
						title={tr('Edit curve points')}
						className="border-border-subtle bg-well hover:bg-hover h-6 w-12 shrink-0 overflow-hidden rounded border p-0.5"
					>
						<svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full">
							<path d={pathD} fill="none" stroke="var(--ds-accent)" strokeWidth="5" />
						</svg>
					</button>
				</div>
			</div>

			{expanded && (
				<div className="border-border-subtle bg-well/60 space-y-1.5 rounded border p-2">
					<svg
						ref={svgRef}
						viewBox={`0 0 ${W} ${H}`}
						className="bg-surface border-border-subtle h-[84px] w-full cursor-crosshair rounded border select-none"
						onPointerDown={(e) => {
							if (e.button !== 0 || (e.target as Element).tagName === 'circle') return
							const { x, y } = pointerToNorm(e.clientX, e.clientY)
							const nextPts = [...spec.points, { x, y }].sort((a, b) => a.x - b.x)
							onChange({ ...spec, presetId: 'custom', points: nextPts })
						}}
						onPointerMove={(e) => {
							if (dragIdx === null || e.buttons !== 1) return
							const { x, y } = pointerToNorm(e.clientX, e.clientY)
							updatePoint(dragIdx, x, y)
						}}
						onPointerUp={() => setDragIdx(null)}
					>
						<line x1="0" y1={H / 2} x2={W} y2={H / 2} stroke="currentColor" strokeOpacity="0.12" />
						<line x1={W / 2} y1="0" x2={W / 2} y2={H} stroke="currentColor" strokeOpacity="0.12" />
						<path d={pathD} fill="none" stroke="var(--ds-accent)" strokeWidth="1.8" />
						{spec.points.map((pt, i) => (
							<circle
								key={i}
								cx={pt.x * W}
								cy={H - pt.y * H}
								r={pt.corner ? 3.8 : 4}
								fill={pt.corner ? 'var(--ds-accent)' : 'var(--ds-surface)'}
								stroke="var(--ds-accent)"
								strokeWidth="1.6"
								className="cursor-grab"
								onPointerDown={(e) => {
									if (e.button !== 0) return
									e.stopPropagation()
									svgRef.current?.setPointerCapture(e.pointerId)
									setDragIdx(i)
								}}
								onDoubleClick={(e) => {
									e.stopPropagation()
									const nextPts = spec.points.map((p, pi) =>
										pi === i ? { ...p, corner: !p.corner } : p
									)
									onChange({ ...spec, presetId: 'custom', points: nextPts })
								}}
								onContextMenu={(e) => {
									e.preventDefault()
									e.stopPropagation()
									if (i === 0 || i === spec.points.length - 1 || spec.points.length <= 2) return
									onChange({
										...spec,
										presetId: 'custom',
										points: spec.points.filter((_, pi) => pi !== i)
									})
								}}
							/>
						))}
					</svg>
					<div className="flex items-center justify-between text-[10px]">
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								type="checkbox"
								checked={Boolean(spec.invert)}
								onChange={(e) => onChange({ ...spec, invert: e.target.checked })}
							/>
							<span>{tr('Invert')}</span>
						</label>
						<button
							type="button"
							onClick={() => onChange(createContourSpec('linear'))}
							className="text-ink-muted hover:text-ink"
						>
							{tr('Reset')}
						</button>
					</div>
				</div>
			)}
		</div>
	)
}
