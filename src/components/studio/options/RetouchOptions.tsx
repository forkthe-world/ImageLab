// Local $0 Photographic Retouch Tools (J Spot Heal/Clone & O Dodge/Burn/Sponge) Options
// -------------------------------------------------------------------------------------
// Description: Compact 32px-bar option controls for Spot Healing Brush, Clone Stamp,
// and OKLab range-targeted Dodge, Burn & Sponge brushes.

import { Sparkles } from 'lucide-react'
import { BRUSH_SLIDER_CURVE, computeAdaptiveBrushMax } from '../../../lib/brushGeometry'
import { useT } from '../../../lib/i18n'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'
import { HEAL_MODES, TONE_BRUSH_MODES } from '../toolVariants'
import { getActiveCompositor } from '../Viewport'

export function RetouchOptions() {
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const activeTool = useStudioStore((s) => s.activeTool)
	const brushSize = useStudioStore((s) => s.brushSize)
	const brushHardness = useStudioStore((s) => s.brushHardness)
	const healMode = useStudioStore((s) => s.healMode)
	const cloneSourcePt = useStudioStore((s) => s.cloneSourcePt)
	const cloneAligned = useStudioStore((s) => s.cloneAligned)
	const toneBrushMode = useStudioStore((s) => s.toneBrushMode)
	const toneBrushRange = useStudioStore((s) => s.toneBrushRange)
	const toneBrushStrength = useStudioStore((s) => s.toneBrushStrength)
	const spongeSaturate = useStudioStore((s) => s.spongeSaturate)
	const activeSelection = useStudioStore((s) => s.activeSelection)

	const setBrush = useStudioStore((s) => s.setBrush)
	const setRetouchOptions = useStudioStore((s) => s.setRetouchOptions)
	const runMagicObjectRemoval = useStudioStore((s) => s.runMagicObjectRemoval)

	const maxBrush = computeAdaptiveBrushMax(activeDoc.width, activeDoc.height)

	if (activeTool === 'heal') {
		return (
			<div className="flex items-center gap-2 text-[11px] whitespace-nowrap">
				<div className="ds-segmented">
					{HEAL_MODES.map((m) => (
						<button
							key={m.id}
							type="button"
							aria-pressed={healMode === m.id}
							onClick={() => setRetouchOptions({ healMode: m.id })}
							className="ds-segmented-btn h-5 px-2 text-[10.5px]"
						>
							{m.short}
						</button>
					))}
				</div>

				<StudioSlider
					label={t('brushSize')}
					value={brushSize}
					defaultValue={36}
					min={2}
					max={maxBrush}
					step={1}
					curve={BRUSH_SLIDER_CURVE}
					decimals={0}
					unit="px"
					onChange={(v) => setBrush({ size: v })}
					labelClassName="text-ink-muted"
					trackClassName="w-20"
					readoutClassName="font-mono-num w-11 text-right"
				/>

				<StudioSlider
					label={t('hardness')}
					value={brushHardness}
					defaultValue={0.55}
					min={0}
					max={1}
					step={0.01}
					displayScale={100}
					decimals={0}
					unit="%"
					onChange={(v) => setBrush({ hardness: v })}
					labelClassName="text-ink-muted"
					trackClassName="w-16"
					readoutClassName="font-mono-num w-9 text-right"
				/>

				{healMode === 'clone' && (
					<>
						<label className="flex cursor-pointer items-center gap-1">
							<input
								type="checkbox"
								checked={cloneAligned}
								onChange={(e) => setRetouchOptions({ cloneAligned: e.target.checked })}
							/>
							<span>Aligned</span>
						</label>
						<span className="font-mono-num text-ink-faint text-[10px]">
							{cloneSourcePt
								? `Src ${Math.round(cloneSourcePt.x)},${Math.round(cloneSourcePt.y)}`
								: 'Alt+Click source'}
						</span>
					</>
				)}

				{activeSelection && (
					<button
						type="button"
						title="AI Magic Remove active selection via Nano Banana 3"
						onClick={() => void runMagicObjectRemoval(getActiveCompositor())}
						className="bg-accent-soft border-transparent text-accent flex h-5 items-center gap-1 rounded border px-2 text-[10px] font-medium"
					>
						<Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
						<span>Magic Remove</span>
					</button>
				)}
			</div>
		)
	}

	return (
		<div className="flex items-center gap-2 text-[11px] whitespace-nowrap">
			<div className="ds-segmented">
				{TONE_BRUSH_MODES.map((m) => (
					<button
						key={m.id}
						type="button"
						aria-pressed={toneBrushMode === m.id}
						onClick={() => setRetouchOptions({ toneBrushMode: m.id })}
						className="ds-segmented-btn h-5 px-2 text-[10.5px]"
					>
						{m.short}
					</button>
				))}
			</div>

			{toneBrushMode !== 'sponge' ? (
				<div className="ds-segmented">
					{(['shadows', 'midtones', 'highlights'] as const).map((rng) => (
						<button
							key={rng}
							type="button"
							aria-pressed={toneBrushRange === rng}
							onClick={() => setRetouchOptions({ toneBrushRange: rng })}
							className="ds-segmented-btn h-5 px-1.5 text-[10px] capitalize"
						>
							{rng}
						</button>
					))}
				</div>
			) : (
				<div className="ds-segmented">
					<button
						type="button"
						aria-pressed={!spongeSaturate}
						onClick={() => setRetouchOptions({ spongeSaturate: false })}
						className="ds-segmented-btn h-5 px-2 text-[10px]"
					>
						Desaturate
					</button>
					<button
						type="button"
						aria-pressed={spongeSaturate}
						onClick={() => setRetouchOptions({ spongeSaturate: true })}
						className="ds-segmented-btn h-5 px-2 text-[10px]"
					>
						Saturate
					</button>
				</div>
			)}

			<StudioSlider
				label={t('brushSize')}
				value={brushSize}
				defaultValue={48}
				min={4}
				max={maxBrush}
				step={1}
				curve={BRUSH_SLIDER_CURVE}
				decimals={0}
				unit="px"
				onChange={(v) => setBrush({ size: v })}
				labelClassName="text-ink-muted"
				trackClassName="w-20"
				readoutClassName="font-mono-num w-11 text-right"
			/>

			<StudioSlider
				label="Exposure"
				value={toneBrushStrength}
				defaultValue={0.25}
				min={0.02}
				max={1}
				step={0.01}
				displayScale={100}
				decimals={0}
				unit="%"
				onChange={(v) => setRetouchOptions({ toneBrushStrength: v })}
				labelClassName="text-ink-muted"
				trackClassName="w-16"
				readoutClassName="font-mono-num w-9 text-right"
			/>
		</div>
	)
}
