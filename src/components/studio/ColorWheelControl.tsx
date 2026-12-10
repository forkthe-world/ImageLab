// Tactile 2D Color Balance Wheel
// --------------------------------
// Description: Draggable circular Shadow/Midtone/Highlight color wheel (double-click resets to [0,0]).

import { useRef } from 'react'

export function ColorWheelControl({
	label,
	value,
	onChange,
	onCommit
}: {
	label: string
	value: [number, number]
	onChange: (next: [number, number]) => void
	onCommit: () => void
}) {
	const wheelRef = useRef<HTMLDivElement>(null)
	const draggingRef = useRef(false)

	const updateFromClient = (clientX: number, clientY: number) => {
		const el = wheelRef.current
		if (!el) return
		const rect = el.getBoundingClientRect()
		const r = rect.width * 0.5
		let nx = (clientX - (rect.left + r)) / r
		let ny = (clientY - (rect.top + r)) / r
		const dist = Math.hypot(nx, ny)
		if (dist > 1) {
			nx /= dist
			ny /= dist
		}
		onChange([Number(nx.toFixed(3)), Number((-ny).toFixed(3))])
	}

	const puckLeftPct = 50 + Math.max(-1, Math.min(1, value[0])) * 42
	const puckTopPct = 50 - Math.max(-1, Math.min(1, value[1])) * 42

	return (
		<div className="flex flex-col items-center gap-1">
			<div
				ref={wheelRef}
				role="slider"
				tabIndex={0}
				aria-label={label}
				title={`${label} (double-click to reset)`}
				onDoubleClick={() => {
					onChange([0, 0])
					onCommit()
				}}
				onPointerDown={(e) => {
					e.currentTarget.setPointerCapture(e.pointerId)
					draggingRef.current = true
					updateFromClient(e.clientX, e.clientY)
				}}
				onPointerMove={(e) => {
					if (!draggingRef.current) return
					updateFromClient(e.clientX, e.clientY)
				}}
				onPointerUp={() => {
					if (!draggingRef.current) return
					draggingRef.current = false
					onCommit()
				}}
				style={{
					background:
						'radial-gradient(circle at 50% 50%, rgba(130,120,110,0.18) 0%, rgba(196,104,30,0.22) 70%, rgba(196,104,30,0.4) 100%), conic-gradient(from 0deg, rgba(63,125,88,0.4), rgba(196,104,30,0.45), rgba(180,35,24,0.4), rgba(92,107,122,0.45), rgba(63,125,88,0.4))'
				}}
				className="border-border-strong relative h-16 w-16 cursor-crosshair rounded-full border shadow-inner"
			>
				<span className="bg-border-subtle pointer-events-none absolute top-1/2 right-1 left-1 h-px" />
				<span className="bg-border-subtle pointer-events-none absolute top-1 bottom-1 left-1/2 w-px" />
				<span
					style={{ left: `${puckLeftPct}%`, top: `${puckTopPct}%` }}
					className="border-ink bg-accent pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border shadow"
				/>
			</div>
			<span className="text-ink-muted text-[10px]">{label}</span>
		</div>
	)
}

