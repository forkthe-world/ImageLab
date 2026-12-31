// Non-Blocking Floating Offset Path Panel
// ---------------------------------------
// Description: Compact floating panel for creating positive (+outward) or negative (-inward)
// parallel offset curves with Miter, Round, or Bevel joins on the selected vector shape.

import { GripHorizontal, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { VectorStrokeJoin } from '../../lib/vector'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { StudioSlider } from './StudioSlider'
import { useTr } from '../../lib/i18n'

export function OffsetPathPanel() {
	const tr = useTr()
	const open = useStudioStore((s) => s.offsetPathDialogOpen)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const setOffsetPathDialogOpen = useStudioStore((s) => s.setOffsetPathDialogOpen)
	const applyOffsetPathToLayer = useStudioStore((s) => s.applyOffsetPathToLayer)

	const [offsetPx, setOffsetPx] = useState(16)
	const [join, setJoin] = useState<VectorStrokeJoin>('round')
	const [miterLimit, setMiterLimit] = useState(4)
	const [mode, setMode] = useState<'new-layer' | 'replace'>('new-layer')
	const [pos, setPos] = useState({ dx: 0, dy: 0 })
	const dragRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)

	if (!open) return null
	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)

	const handleApply = () => {
		if (selectedLayer) {
			applyOffsetPathToLayer(selectedLayer.id, offsetPx, join, miterLimit, mode)
		}
		setOffsetPathDialogOpen(false)
	}

	return (
		<div
			role="region"
			aria-label={tr('Offset Path')}
			style={{ transform: `translate(${pos.dx}px, ${pos.dy}px)` }}
			className="floating-panel border-border-strong fixed top-24 right-[304px] z-40 flex w-[252px] flex-col overflow-hidden rounded-lg border text-[11px] shadow-xl select-none"
		>
			<div
				onPointerDown={(e) => {
					if ((e.target as HTMLElement).closest('button')) return
					e.currentTarget.setPointerCapture(e.pointerId)
					dragRef.current = { sx: e.clientX, sy: e.clientY, ox: pos.dx, oy: pos.dy }
				}}
				onPointerMove={(e) => {
					if (!dragRef.current) return
					setPos({
						dx: dragRef.current.ox + (e.clientX - dragRef.current.sx),
						dy: dragRef.current.oy + (e.clientY - dragRef.current.sy)
					})
				}}
				onPointerUp={() => {
					dragRef.current = null
				}}
				className="bg-toolbar border-border-subtle flex cursor-grab items-center justify-between border-b px-2.5 py-1.5 active:cursor-grabbing"
			>
				<div className="flex items-center gap-1.5">
					<GripHorizontal className="text-ink-faint h-3.5 w-3.5" aria-hidden="true" />
					<span className="text-ink font-semibold">{tr('Offset Path')}</span>
				</div>
				<button
					type="button"
					aria-label={tr('Close Offset Path')}
					onClick={() => setOffsetPathDialogOpen(false)}
					className="text-ink-muted hover:bg-hover hover:text-ink rounded p-0.5"
				>
					<X className="h-3.5 w-3.5" aria-hidden="true" />
				</button>
			</div>

			<div className="space-y-2 p-2.5">
				<StudioSlider
					label="Offset"
					value={offsetPx}
					defaultValue={16}
					min={-80}
					max={80}
					step={1}
					decimals={0}
					unit="px"
					labelClassName="text-ink-muted w-12 shrink-0"
					readoutClassName="font-mono-num w-10 shrink-0 text-right"
					onChange={setOffsetPx}
				/>

				<div className="flex items-center justify-between gap-2">
					<span className="text-ink-muted">{tr('Joins')}</span>
					<div className="ds-segmented">
						{(['miter', 'round', 'bevel'] as const).map((j) => (
							<button
								key={j}
								type="button"
								aria-pressed={join === j}
								onClick={() => setJoin(j)}
								className="ds-segmented-btn h-5 px-2 text-[10px] capitalize"
							>
								{j}
							</button>
						))}
					</div>
				</div>

				{join === 'miter' && (
					<StudioSlider
						label="Miter"
						value={miterLimit}
						defaultValue={4}
						min={1}
						max={12}
						step={0.5}
						decimals={1}
						labelClassName="text-ink-muted w-12 shrink-0"
						readoutClassName="font-mono-num w-10 shrink-0 text-right"
						onChange={setMiterLimit}
					/>
				)}

				<div className="flex items-center justify-between gap-2">
					<span className="text-ink-muted">{tr('Output')}</span>
					<div className="ds-segmented">
						<button
							type="button"
							aria-pressed={mode === 'new-layer'}
							onClick={() => setMode('new-layer')}
							className="ds-segmented-btn h-5 px-2 text-[10px]"
						>
							{tr('New Layer')}
						</button>
						<button
							type="button"
							aria-pressed={mode === 'replace'}
							onClick={() => setMode('replace')}
							className="ds-segmented-btn h-5 px-2 text-[10px]"
						>
							{tr('Replace')}
						</button>
					</div>
				</div>

				<div className="border-border-subtle flex items-center justify-end gap-1.5 border-t pt-2">
					<button
						type="button"
						onClick={() => setOffsetPathDialogOpen(false)}
						className="ds-btn ds-btn-secondary h-7 px-3 text-[11px]"
					>
						{tr('Cancel')}
					</button>
					<button
						type="button"
						disabled={!selectedLayer || (!selectedLayer.shapeSpec && !selectedLayer.vectorScene)}
						onClick={handleApply}
						className="ds-btn ds-btn-primary h-7 px-3 text-[11px] disabled:opacity-40"
					>
						{tr('Apply')}
					</button>
				</div>
			</div>
		</div>
	)
}
