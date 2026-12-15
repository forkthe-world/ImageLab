// Non-Destructive Layer FX Controls
// ---------------------------------
// Description: Live GPU Layer FX rack (Gaussian Blur, Drop Shadow, Outer Glow, Stroke)
// shared between LayerInspectorTab and FloatingOpCard. Zero purple defaults.

import type { Layer, LayerEffects } from '../../../lib/types'
import { useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'

export function LayerFxControls({ layer }: { layer: Layer }) {
	const updateLayerEffects = useStudioStore((s) => s.updateLayerEffects)
	const commitHistory = useStudioStore((s) => s.commitHistory)

	const fx: LayerEffects = layer.effects ?? {}
	const ds = fx.dropShadow ?? {
		enabled: false,
		color: '#130f0c',
		opacity: 0.45,
		offsetX: 8,
		offsetY: 12,
		blur: 18,
		spread: 0
	}
	const og = fx.outerGlow ?? {
		enabled: false,
		color: '#e58e45',
		opacity: 0.6,
		blur: 20,
		spread: 0.1
	}
	const st = fx.stroke ?? {
		enabled: false,
		color: '#c4681e',
		opacity: 1,
		width: 4,
		position: 'outside' as const
	}

	const patchFx = (patch: Partial<LayerEffects>, commit = false) => {
		updateLayerEffects(layer.id, patch, commit)
	}

	return (
		<div className="space-y-2.5 text-[11px]">
			{/* Gaussian Blur */}
			<div className="space-y-1">
				<StudioSlider
					label="Gaussian Blur"
					value={fx.blurRadius ?? 0}
					defaultValue={0}
					min={0}
					max={64}
					step={0.5}
					decimals={1}
					unit="px"
					onChange={(v) => patchFx({ blurRadius: v }, false)}
					onCommit={() => commitHistory('Gaussian Blur', 'layer')}
				/>
			</div>

			{/* Drop Shadow */}
			<div className="border-border-subtle space-y-1.5 border-t pt-2">
				<div className="flex items-center justify-between gap-2">
					<label className="flex cursor-pointer items-center gap-1.5 font-medium">
						<input
							type="checkbox"
							checked={ds.enabled}
							onChange={(e) => patchFx({ dropShadow: { ...ds, enabled: e.target.checked } }, true)}
						/>
						<span>Drop Shadow</span>
					</label>
					{ds.enabled && (
						<input
							type="color"
							aria-label="Drop shadow color"
							value={ds.color}
							onChange={(e) => patchFx({ dropShadow: { ...ds, color: e.target.value } }, false)}
							onBlur={() => commitHistory('Drop Shadow', 'layer')}
							className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
						/>
					)}
				</div>
				{ds.enabled && (
					<div className="space-y-1 pl-1">
						<StudioSlider
							label="Opacity"
							value={ds.opacity}
							defaultValue={0.45}
							min={0}
							max={1}
							step={0.02}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(opacity) => patchFx({ dropShadow: { ...ds, opacity } }, false)}
							onCommit={() => commitHistory('Drop Shadow', 'layer')}
						/>
						<StudioSlider
							label="Blur"
							value={ds.blur}
							defaultValue={18}
							min={0}
							max={80}
							step={1}
							decimals={0}
							unit="px"
							onChange={(blur) => patchFx({ dropShadow: { ...ds, blur } }, false)}
							onCommit={() => commitHistory('Drop Shadow', 'layer')}
						/>
						<StudioSlider
							label="Offset X"
							value={ds.offsetX}
							defaultValue={8}
							min={-120}
							max={120}
							step={1}
							decimals={0}
							unit="px"
							onChange={(offsetX) => patchFx({ dropShadow: { ...ds, offsetX } }, false)}
							onCommit={() => commitHistory('Drop Shadow', 'layer')}
						/>
						<StudioSlider
							label="Offset Y"
							value={ds.offsetY}
							defaultValue={12}
							min={-120}
							max={120}
							step={1}
							decimals={0}
							unit="px"
							onChange={(offsetY) => patchFx({ dropShadow: { ...ds, offsetY } }, false)}
							onCommit={() => commitHistory('Drop Shadow', 'layer')}
						/>
						<StudioSlider
							label="Spread"
							value={ds.spread}
							defaultValue={0}
							min={0}
							max={0.85}
							step={0.02}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(spread) => patchFx({ dropShadow: { ...ds, spread } }, false)}
							onCommit={() => commitHistory('Drop Shadow', 'layer')}
						/>
					</div>
				)}
			</div>

			{/* Outer Glow */}
			<div className="border-border-subtle space-y-1.5 border-t pt-2">
				<div className="flex items-center justify-between gap-2">
					<label className="flex cursor-pointer items-center gap-1.5 font-medium">
						<input
							type="checkbox"
							checked={og.enabled}
							onChange={(e) => patchFx({ outerGlow: { ...og, enabled: e.target.checked } }, true)}
						/>
						<span>Outer Glow</span>
					</label>
					{og.enabled && (
						<input
							type="color"
							aria-label="Outer glow color"
							value={og.color}
							onChange={(e) => patchFx({ outerGlow: { ...og, color: e.target.value } }, false)}
							onBlur={() => commitHistory('Outer Glow', 'layer')}
							className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
						/>
					)}
				</div>
				{og.enabled && (
					<div className="space-y-1 pl-1">
						<StudioSlider
							label="Opacity"
							value={og.opacity}
							defaultValue={0.6}
							min={0}
							max={1}
							step={0.02}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(opacity) => patchFx({ outerGlow: { ...og, opacity } }, false)}
							onCommit={() => commitHistory('Outer Glow', 'layer')}
						/>
						<StudioSlider
							label="Blur"
							value={og.blur}
							defaultValue={20}
							min={1}
							max={80}
							step={1}
							decimals={0}
							unit="px"
							onChange={(blur) => patchFx({ outerGlow: { ...og, blur } }, false)}
							onCommit={() => commitHistory('Outer Glow', 'layer')}
						/>
						<StudioSlider
							label="Spread"
							value={og.spread}
							defaultValue={0.1}
							min={0}
							max={0.85}
							step={0.02}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(spread) => patchFx({ outerGlow: { ...og, spread } }, false)}
							onCommit={() => commitHistory('Outer Glow', 'layer')}
						/>
					</div>
				)}
			</div>

			{/* Stroke */}
			<div className="border-border-subtle space-y-1.5 border-t pt-2">
				<div className="flex items-center justify-between gap-2">
					<label className="flex cursor-pointer items-center gap-1.5 font-medium">
						<input
							type="checkbox"
							checked={st.enabled}
							onChange={(e) => patchFx({ stroke: { ...st, enabled: e.target.checked } }, true)}
						/>
						<span>Stroke</span>
					</label>
					{st.enabled && (
						<input
							type="color"
							aria-label="Stroke color"
							value={st.color}
							onChange={(e) => patchFx({ stroke: { ...st, color: e.target.value } }, false)}
							onBlur={() => commitHistory('Layer FX', 'layer')}
							className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
						/>
					)}
				</div>
				{st.enabled && (
					<div className="space-y-1.5 pl-1">
						<div className="ds-segmented w-full">
							{(['outside', 'center', 'inside'] as const).map((pos) => (
								<button
									key={pos}
									type="button"
									aria-pressed={st.position === pos}
									onClick={() => patchFx({ stroke: { ...st, position: pos } }, true)}
									className="ds-segmented-btn h-5 flex-1 text-[10px] capitalize"
								>
									{pos}
								</button>
							))}
						</div>
						<StudioSlider
							label="Width"
							value={st.width}
							defaultValue={4}
							min={1}
							max={36}
							step={0.5}
							decimals={1}
							unit="px"
							onChange={(width) => patchFx({ stroke: { ...st, width } }, false)}
							onCommit={() => commitHistory('Layer FX', 'layer')}
						/>
						<StudioSlider
							label="Opacity"
							value={st.opacity}
							defaultValue={1}
							min={0.05}
							max={1}
							step={0.05}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(opacity) => patchFx({ stroke: { ...st, opacity } }, false)}
							onCommit={() => commitHistory('Layer FX', 'layer')}
						/>
					</div>
				)}
			</div>
		</div>
	)
}
