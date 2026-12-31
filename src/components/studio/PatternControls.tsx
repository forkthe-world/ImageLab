// Shared Live Pattern Layer Controls
// ----------------------------------
// Description: Reusable non-destructive pattern lattice editor (Grid, Brick, Drop, Mirror, Hex,
// Mandala, scale, angles, spacing, offset, scatter jitter, backdrop, and swatch switching).

import { Dices } from 'lucide-react'
import { makeRandomSeed } from '../../lib/proceduralSvg'
import type { CustomPatternSwatch, PatternLayerSpec, PatternRepeatMode } from '../../lib/types'
import { StudioSlider } from './StudioSlider'
import { useTr } from '../../lib/i18n'

export const PATTERN_REPEAT_MODES: ReadonlyArray<{ id: PatternRepeatMode; label: string }> = [
	{ id: 'grid', label: 'Grid' },
	{ id: 'brick-row', label: 'Half-Brick' },
	{ id: 'brick-col', label: 'Half-Drop' },
	{ id: 'mirror', label: 'Mirror' },
	{ id: 'hex', label: 'Hex' },
	{ id: 'mandala', label: 'Mandala' }
]

export interface PatternControlsProps {
	spec: PatternLayerSpec
	swatches?: readonly CustomPatternSwatch[]
	compact?: boolean
	onChange: (patch: Partial<PatternLayerSpec>, commit?: boolean) => void
}

export function PatternControls({
	spec,
	swatches,
	compact = false,
	onChange
}: PatternControlsProps) {
	const tr = useTr()
	return (
		<div className={compact ? 'space-y-2 text-[11px]' : 'space-y-2.5 text-xs'}>
			{swatches && swatches.length > 0 && (
				<div className="space-y-1">
					<span className="text-ink-muted block text-[10px] font-semibold tracking-wider uppercase">
						{tr('Motif Swatch')}
					</span>
					<div className="grid grid-cols-6 gap-1">
						{swatches.slice(0, 12).map((sw) => {
							const active = spec.patternId === sw.id || spec.tileDataUrl === sw.tileDataUrl
							return (
								<button
									key={sw.id}
									type="button"
									title={sw.name}
									onClick={() =>
										onChange(
											{
												sourceType: sw.sourceKind === 'procedural' ? 'procedural' : 'custom',
												patternId: sw.id,
												tileDataUrl: sw.tileDataUrl,
												tileWidth: sw.width,
												tileHeight: sw.height,
												proceduralSpec: sw.proceduralSpec
											},
											true
										)
									}
									className={`checker-bg aspect-square overflow-hidden rounded border transition-colors ${
										active
											? 'border-border-strong ring-border-strong ring-2'
											: 'border-border-subtle hover:border-border-strong'
									}`}
								>
									<img src={sw.tileDataUrl} alt={sw.name} className="h-full w-full object-cover" />
								</button>
							)
						})}
					</div>
				</div>
			)}

			{/* Repeat Lattice */}
			<div className="space-y-1">
				<span className="text-ink-muted block text-[10px] font-semibold tracking-wider uppercase">
					{tr('Repeat Lattice')}
				</span>
				<div className="grid grid-cols-3 gap-1">
					{PATTERN_REPEAT_MODES.map((m) => {
						const active = spec.repeatMode === m.id
						return (
							<button
								key={m.id}
								type="button"
								aria-pressed={active}
								onClick={() => onChange({ repeatMode: m.id }, true)}
								className={`rounded border py-1 text-[10.5px] font-medium transition-colors ${
									active
										? 'bg-accent-soft text-accent border-transparent'
										: 'bg-surface border-border-subtle hover:bg-hover'
								}`}
							>
								{m.label}
							</button>
						)
					})}
				</div>
			</div>

			{/* Scale & Rotation */}
			<div className="space-y-1.5">
				<StudioSlider
					label="Tile Scale"
					value={spec.tileScale}
					defaultValue={0.25}
					min={0.05}
					max={1}
					step={0.01}
					displayScale={100}
					decimals={0}
					unit="%"
					onChange={(v) => onChange({ tileScale: v }, false)}
					onCommit={(v) => onChange({ tileScale: v }, true)}
					labelClassName="text-ink-muted w-20 truncate"
					readoutClassName="font-mono-num w-11 text-right"
				/>

				<StudioSlider
					label="Pattern Angle"
					value={spec.rotationDeg}
					defaultValue={0}
					min={-180}
					max={180}
					step={1}
					decimals={0}
					unit="°"
					onChange={(v) => onChange({ rotationDeg: v }, false)}
					onCommit={(v) => onChange({ rotationDeg: v }, true)}
					labelClassName="text-ink-muted w-20 truncate"
					readoutClassName="font-mono-num w-11 text-right"
				/>

				<StudioSlider
					label="Tile Rotate"
					value={spec.tileRotationDeg}
					defaultValue={0}
					min={-180}
					max={180}
					step={1}
					decimals={0}
					unit="°"
					onChange={(v) => onChange({ tileRotationDeg: v }, false)}
					onCommit={(v) => onChange({ tileRotationDeg: v }, true)}
					labelClassName="text-ink-muted w-20 truncate"
					readoutClassName="font-mono-num w-11 text-right"
				/>
			</div>

			{/* Spacing & Offset */}
			<div className="border-border-subtle space-y-1.5 border-t pt-2">
				<StudioSlider
					label="Spacing X"
					value={spec.spacingX}
					defaultValue={0}
					min={-0.25}
					max={1}
					step={0.01}
					displayScale={100}
					decimals={0}
					unit="%"
					onChange={(v) => onChange({ spacingX: v }, false)}
					onCommit={(v) => onChange({ spacingX: v }, true)}
					labelClassName="text-ink-muted w-20 truncate"
					readoutClassName="font-mono-num w-11 text-right"
				/>
				<StudioSlider
					label="Spacing Y"
					value={spec.spacingY}
					defaultValue={0}
					min={-0.25}
					max={1}
					step={0.01}
					displayScale={100}
					decimals={0}
					unit="%"
					onChange={(v) => onChange({ spacingY: v }, false)}
					onCommit={(v) => onChange({ spacingY: v }, true)}
					labelClassName="text-ink-muted w-20 truncate"
					readoutClassName="font-mono-num w-11 text-right"
				/>
				<StudioSlider
					label="Offset X"
					value={spec.offsetX}
					defaultValue={0}
					min={-1}
					max={1}
					step={0.01}
					displayScale={100}
					decimals={0}
					unit="%"
					onChange={(v) => onChange({ offsetX: v }, false)}
					onCommit={(v) => onChange({ offsetX: v }, true)}
					labelClassName="text-ink-muted w-20 truncate"
					readoutClassName="font-mono-num w-11 text-right"
				/>
				<StudioSlider
					label="Offset Y"
					value={spec.offsetY}
					defaultValue={0}
					min={-1}
					max={1}
					step={0.01}
					displayScale={100}
					decimals={0}
					unit="%"
					onChange={(v) => onChange({ offsetY: v }, false)}
					onCommit={(v) => onChange({ offsetY: v }, true)}
					labelClassName="text-ink-muted w-20 truncate"
					readoutClassName="font-mono-num w-11 text-right"
				/>
			</div>

			{/* Progressive Disclosure: Scatter Jitter & Backdrop */}
			<details className="border-border-subtle border-t pt-2">
				<summary className="text-ink-muted hover:text-ink cursor-pointer text-[10.5px] font-semibold tracking-wider uppercase select-none">
					{tr('Scatter & Backdrop')}
				</summary>
				<div className="mt-2 space-y-1.5">
					<StudioSlider
						label="Jitter Pos"
						value={spec.jitterPos}
						defaultValue={0}
						min={0}
						max={1}
						step={0.02}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={(v) => onChange({ jitterPos: v }, false)}
						onCommit={(v) => onChange({ jitterPos: v }, true)}
						labelClassName="text-ink-muted w-20 truncate"
						readoutClassName="font-mono-num w-11 text-right"
					/>
					<StudioSlider
						label="Jitter Rot"
						value={spec.jitterRot}
						defaultValue={0}
						min={0}
						max={1}
						step={0.02}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={(v) => onChange({ jitterRot: v }, false)}
						onCommit={(v) => onChange({ jitterRot: v }, true)}
						labelClassName="text-ink-muted w-20 truncate"
						readoutClassName="font-mono-num w-11 text-right"
					/>

					<div className="flex items-center gap-1.5">
						<span className="text-ink-muted w-20 shrink-0">{tr('Seed')}</span>
						<input
							type="text"
							aria-label={tr('Pattern scatter seed')}
							value={spec.seed}
							onChange={(e) => onChange({ seed: e.target.value }, false)}
							onBlur={() => onChange({ seed: spec.seed || makeRandomSeed('pat') }, true)}
							className="bg-surface border-border-subtle h-6 min-w-0 flex-1 rounded border px-1.5 font-mono text-[10.5px] outline-none"
						/>
						<button
							type="button"
							title={tr('Shuffle scatter seed')}
							onClick={() => onChange({ seed: makeRandomSeed('pat') }, true)}
							className="bg-surface border-border-subtle hover:bg-hover flex h-6 w-6 items-center justify-center rounded border"
						>
							<Dices className="text-accent h-3 w-3" aria-hidden="true" />
						</button>
					</div>

					<div className="flex items-center justify-between gap-2 pt-0.5">
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								type="checkbox"
								checked={Boolean(spec.backgroundColor)}
								onChange={(e) =>
									onChange({ backgroundColor: e.target.checked ? '#f9f6f1' : null }, true)
								}
								className="accent-accent h-3.5 w-3.5 rounded"
							/>
							<span className="text-ink-muted">{tr('Solid Backdrop')}</span>
						</label>
						{spec.backgroundColor && (
							<input
								type="color"
								aria-label={tr('Pattern backdrop color')}
								value={spec.backgroundColor}
								onChange={(e) => onChange({ backgroundColor: e.target.value }, true)}
								className="border-border-subtle h-6 w-10 cursor-pointer rounded border bg-transparent"
							/>
						)}
					</div>
				</div>
			</details>
		</div>
	)
}
