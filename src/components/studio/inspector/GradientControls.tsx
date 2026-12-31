// Live Gradient Layer Controls
// ----------------------------
// Description: Editable controls for non-destructive layer.gradientSpec (Linear, Radial, Conic,
// Atelier presets, start/end colors, reverse, and dither).

import { ATELIER_GRADIENT_PRESETS } from '../../../lib/fillEngine'
import type { GradientKind, Layer } from '../../../lib/types'
import { useStudioStore } from '../../../store/studioStore'
import { useTr } from '../../../lib/i18n'

export function GradientControls({ layer }: { layer: Layer }) {
	const tr = useTr()
	const updateLayerGradientSpec = useStudioStore((s) => s.updateLayerGradientSpec)
	const spec = layer.gradientSpec
	if (!spec) return null

	const stops = spec.stops
	const first = stops[0] ?? { offset: 0, color: '#c4681e', opacity: 1 }
	const last = stops[stops.length - 1] ?? { offset: 1, color: '#201815', opacity: 1 }

	return (
		<div className="space-y-2 text-[11px]">
			<div className="ds-segmented w-full">
				{(['linear', 'radial', 'conic'] as GradientKind[]).map((k) => (
					<button
						key={k}
						type="button"
						aria-pressed={spec.kind === k}
						onClick={() => updateLayerGradientSpec(layer.id, { kind: k }, true)}
						className="ds-segmented-btn h-6 flex-1 text-[10.5px] capitalize"
					>
						{k}
					</button>
				))}
			</div>
			<div className="flex items-center justify-between gap-2">
				<label className="flex items-center gap-1.5">
					<span className="text-ink-muted">{tr('Start')}</span>
					<input
						type="color"
						value={first.color}
						onChange={(e) =>
							updateLayerGradientSpec(
								layer.id,
								{
									stops: stops.map((s, i) => (i === 0 ? { ...s, color: e.target.value } : s))
								},
								false
							)
						}
						onBlur={() => updateLayerGradientSpec(layer.id, {}, true)}
						className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
					/>
				</label>
				<label className="flex items-center gap-1.5">
					<span className="text-ink-muted">{tr('End')}</span>
					<input
						type="color"
						value={last.color}
						onChange={(e) =>
							updateLayerGradientSpec(
								layer.id,
								{
									stops: stops.map((s, i) =>
										i === stops.length - 1 ? { ...s, color: e.target.value } : s
									)
								},
								false
							)
						}
						onBlur={() => updateLayerGradientSpec(layer.id, {}, true)}
						className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
					/>
				</label>
			</div>
			<div className="grid grid-cols-6 gap-1">
				{ATELIER_GRADIENT_PRESETS.map((preset) => {
					const cssStops = preset.stops
						.map((s) => {
							const alphaHex =
								s.opacity !== undefined && s.opacity < 1
									? Math.round(Math.max(0, Math.min(1, s.opacity)) * 255)
											.toString(16)
											.padStart(2, '0')
									: ''
							return `${s.color}${alphaHex} ${Math.round(s.offset * 100)}%`
						})
						.join(', ')
					return (
						<button
							key={preset.id}
							type="button"
							title={preset.name}
							onClick={() =>
								updateLayerGradientSpec(
									layer.id,
									{ stops: preset.stops.map((s) => ({ ...s })) },
									true
								)
							}
							className="checker-bg border-border-subtle hover:border-border-strong h-5 overflow-hidden rounded border p-0"
						>
							<span
								className="block h-full w-full"
								style={{ background: `linear-gradient(90deg, ${cssStops})` }}
							/>
						</button>
					)
				})}
			</div>
			<div className="flex items-center justify-between gap-2">
				<label className="flex cursor-pointer items-center gap-1.5">
					<input
						type="checkbox"
						checked={Boolean(spec.reverse)}
						onChange={(e) => updateLayerGradientSpec(layer.id, { reverse: e.target.checked }, true)}
					/>
					<span className="text-ink-muted">{tr('Reverse')}</span>
				</label>
				<label className="flex cursor-pointer items-center gap-1.5">
					<input
						type="checkbox"
						checked={spec.dither !== false}
						onChange={(e) => updateLayerGradientSpec(layer.id, { dither: e.target.checked }, true)}
					/>
					<span className="text-ink-muted">{tr('Dither')}</span>
				</label>
			</div>
		</div>
	)
}
