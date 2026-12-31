// Non-Blocking Floating Transform Each Panel (Alt+Shift+Ctrl+D)
// -------------------------------------------------------------
// Description: Applies independent scale, move, rotate, reflect, and optional random
// variance around each selected layer's own 9-point anchor pivot.

import { GripHorizontal, Shuffle, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useStudioStore } from '../../store/studioStore'
import { StudioSlider } from './StudioSlider'
import { useTr } from '../../lib/i18n'

const ANCHOR_CELLS: ReadonlyArray<{ px: number; py: number; label: string }> = [
	{ px: 0, py: 0, label: 'Top Left' },
	{ px: 0.5, py: 0, label: 'Top Center' },
	{ px: 1, py: 0, label: 'Top Right' },
	{ px: 0, py: 0.5, label: 'Middle Left' },
	{ px: 0.5, py: 0.5, label: 'Center' },
	{ px: 1, py: 0.5, label: 'Middle Right' },
	{ px: 0, py: 1, label: 'Bottom Left' },
	{ px: 0.5, py: 1, label: 'Bottom Center' },
	{ px: 1, py: 1, label: 'Bottom Right' }
]

export function TransformEachPanel() {
	const tr = useTr()
	const open = useStudioStore((s) => s.transformEachDialogOpen)
	const setTransformEachDialogOpen = useStudioStore((s) => s.setTransformEachDialogOpen)
	const applyTransformEachToSelection = useStudioStore((s) => s.applyTransformEachToSelection)

	const [scaleXPct, setScaleXPct] = useState(100)
	const [scaleYPct, setScaleYPct] = useState(100)
	const [moveX, setMoveX] = useState(0)
	const [moveY, setMoveY] = useState(0)
	const [rotateDeg, setRotateDeg] = useState(0)
	const [reflectX, setReflectX] = useState(false)
	const [reflectY, setReflectY] = useState(false)
	const [random, setRandom] = useState(false)
	const [seed, setSeed] = useState(7)
	const [pivotX, setPivotX] = useState(0.5)
	const [pivotY, setPivotY] = useState(0.5)
	const [pos, setPos] = useState({ dx: 0, dy: 0 })
	const dragRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)

	if (!open) return null

	const handleApply = () => {
		applyTransformEachToSelection({
			scaleXPct,
			scaleYPct,
			moveX,
			moveY,
			rotateDeg,
			reflectX,
			reflectY,
			random,
			seed,
			pivotX,
			pivotY
		})
	}

	const handleReset = () => {
		setScaleXPct(100)
		setScaleYPct(100)
		setMoveX(0)
		setMoveY(0)
		setRotateDeg(0)
		setReflectX(false)
		setReflectY(false)
		setRandom(false)
		setPivotX(0.5)
		setPivotY(0.5)
	}

	return (
		<div
			role="region"
			aria-label={tr('Transform Each')}
			style={{ transform: `translate(${pos.dx}px, ${pos.dy}px)` }}
			className="floating-panel border-border-strong fixed top-24 right-[304px] z-40 flex w-[268px] flex-col overflow-hidden rounded-lg border text-[11px] shadow-xl select-none"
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
					<span className="text-ink font-semibold">{tr('Transform Each')}</span>
				</div>
				<button
					type="button"
					aria-label={tr('Close Transform Each')}
					onClick={() => setTransformEachDialogOpen(false)}
					className="text-ink-muted hover:bg-hover hover:text-ink rounded p-0.5"
				>
					<X className="h-3.5 w-3.5" aria-hidden="true" />
				</button>
			</div>

			<div className="space-y-2 p-2.5">
				<StudioSlider
					label="Scale X"
					value={scaleXPct}
					defaultValue={100}
					min={10}
					max={300}
					step={1}
					decimals={0}
					unit="%"
					labelClassName="text-ink-muted w-14 shrink-0"
					readoutClassName="font-mono-num w-10 shrink-0 text-right"
					onChange={setScaleXPct}
				/>
				<StudioSlider
					label="Scale Y"
					value={scaleYPct}
					defaultValue={100}
					min={10}
					max={300}
					step={1}
					decimals={0}
					unit="%"
					labelClassName="text-ink-muted w-14 shrink-0"
					readoutClassName="font-mono-num w-10 shrink-0 text-right"
					onChange={setScaleYPct}
				/>
				<StudioSlider
					label="Move X"
					value={moveX}
					defaultValue={0}
					min={-300}
					max={300}
					step={1}
					decimals={0}
					unit="px"
					labelClassName="text-ink-muted w-14 shrink-0"
					readoutClassName="font-mono-num w-10 shrink-0 text-right"
					onChange={setMoveX}
				/>
				<StudioSlider
					label="Move Y"
					value={moveY}
					defaultValue={0}
					min={-300}
					max={300}
					step={1}
					decimals={0}
					unit="px"
					labelClassName="text-ink-muted w-14 shrink-0"
					readoutClassName="font-mono-num w-10 shrink-0 text-right"
					onChange={setMoveY}
				/>
				<StudioSlider
					label="Rotate"
					value={rotateDeg}
					defaultValue={0}
					min={-180}
					max={180}
					step={1}
					decimals={0}
					unit="°"
					labelClassName="text-ink-muted w-14 shrink-0"
					readoutClassName="font-mono-num w-10 shrink-0 text-right"
					onChange={setRotateDeg}
				/>

				<div className="border-border-subtle flex items-center justify-between gap-2 border-t pt-2">
					<div className="space-y-1">
						<div className="flex items-center gap-3">
							<label className="flex cursor-pointer items-center gap-1 text-[10.5px]">
								<input
									type="checkbox"
									checked={reflectX}
									onChange={(e) => setReflectX(e.target.checked)}
								/>
								<span>{tr('Reflect X')}</span>
							</label>
							<label className="flex cursor-pointer items-center gap-1 text-[10.5px]">
								<input
									type="checkbox"
									checked={reflectY}
									onChange={(e) => setReflectY(e.target.checked)}
								/>
								<span>{tr('Reflect Y')}</span>
							</label>
						</div>
						<div className="flex items-center gap-2">
							<label className="flex cursor-pointer items-center gap-1 text-[10.5px]">
								<input
									type="checkbox"
									checked={random}
									onChange={(e) => setRandom(e.target.checked)}
								/>
								<span>{tr('Random')}</span>
							</label>
							{random && (
								<button
									type="button"
									title={tr('Reseed random variance')}
									onClick={() => setSeed((v) => v + 1)}
									className="border-border-subtle hover:bg-hover flex h-5 items-center gap-1 rounded border px-1.5 text-[10px]"
								>
									<Shuffle className="h-2.5 w-2.5" aria-hidden="true" />
									<span className="font-mono-num">#{seed}</span>
								</button>
							)}
						</div>
					</div>

					{/* 9-Point Pivot Grid */}
					<div
						role="group"
						aria-label={tr('Transform anchor pivot')}
						className="border-border-subtle bg-well grid shrink-0 grid-cols-3 gap-0.5 rounded border p-1"
					>
						{ANCHOR_CELLS.map((cell) => {
							const active = Math.abs(pivotX - cell.px) < 0.01 && Math.abs(pivotY - cell.py) < 0.01
							return (
								<button
									key={cell.label}
									type="button"
									title={cell.label}
									aria-label={cell.label}
									aria-pressed={active}
									onClick={() => {
										setPivotX(cell.px)
										setPivotY(cell.py)
									}}
									className={`h-2.5 w-2.5 rounded-[2px] ${
										active ? 'bg-accent' : 'bg-border-strong/60 hover:bg-ink-muted'
									}`}
								/>
							)
						})}
					</div>
				</div>

				<div className="border-border-subtle flex items-center justify-between gap-1.5 border-t pt-2">
					<button
						type="button"
						onClick={handleReset}
						className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[10.5px]"
					>
						{tr('Reset')}
					</button>
					<div className="flex items-center gap-1.5">
						<button
							type="button"
							onClick={() => setTransformEachDialogOpen(false)}
							className="border-border-subtle hover:bg-hover h-6 rounded border px-2.5 text-[10.5px]"
						>
							{tr('Close')}
						</button>
						<button
							type="button"
							onClick={handleApply}
							className="bg-accent hover:bg-accent-hover h-6 rounded px-3 text-[10.5px] font-medium text-white"
						>
							{tr('Apply')}
						</button>
					</div>
				</div>
			</div>
		</div>
	)
}
