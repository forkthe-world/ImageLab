// Gradient & Flood-Fill Bucket Tool Options (G)
// ---------------------------------------------
// Description: Photoshop-style top options bar for Linear, Radial, and Angular gradients
// (with warm Atelier presets, stop pickers, Reverse, Dither, Layer/Pixels output) plus
// CIELAB Paint Bucket (Color or Custom Pattern swatch fill, tolerance, contiguous, opacity).

import { ArrowLeftRight } from 'lucide-react'
import { useMemo } from 'react'
import { ATELIER_GRADIENT_PRESETS } from '../../../lib/fillEngine'
import { useT } from '../../../lib/i18n'
import { buildStarterProceduralSwatches } from '../../../lib/patternLibrary'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'
import { ToolSubIcon } from '../StudioIcons'
import { FILL_MODES } from '../toolVariants'
import { OptionsMorePopover } from './OptionsMorePopover'

export function FillOptions() {
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const fillToolMode = useStudioStore((s) => s.fillToolMode)
	const fillDrawMode = useStudioStore((s) => s.fillDrawMode)
	const fillBucketSource = useStudioStore((s) => s.fillBucketSource)
	const fillBucketPatternId = useStudioStore((s) => s.fillBucketPatternId)
	const fillBucketTolerance = useStudioStore((s) => s.fillBucketTolerance)
	const fillBucketContiguous = useStudioStore((s) => s.fillBucketContiguous)
	const fillBucketOpacity = useStudioStore((s) => s.fillBucketOpacity)
	const gradientStops = useStudioStore((s) => s.gradientStops)
	const gradientReverse = useStudioStore((s) => s.gradientReverse)
	const gradientDither = useStudioStore((s) => s.gradientDither)
	const brushColor = useStudioStore((s) => s.brushColor)
	const customPatterns = useStudioStore((s) => s.customPatterns)

	const setFillOptions = useStudioStore((s) => s.setFillOptions)
	const setBrush = useStudioStore((s) => s.setBrush)
	const updateLayerGradientSpec = useStudioStore((s) => s.updateLayerGradientSpec)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const activeGradSpec = selectedLayer?.gradientSpec
	const stops = activeGradSpec?.stops ?? gradientStops
	const firstStop = stops[0] ?? { offset: 0, color: '#c4681e', opacity: 1 }
	const lastStop = stops[stops.length - 1] ?? { offset: 1, color: '#201815', opacity: 1 }

	const starterSwatches = useMemo(() => buildStarterProceduralSwatches(), [])
	const allPatternSwatches = useMemo(
		() => [...customPatterns, ...starterSwatches],
		[customPatterns, starterSwatches]
	)

	const updateStops = (nextStops: typeof gradientStops, commit = true) => {
		setFillOptions({ stops: nextStops })
		if (selectedLayer?.gradientSpec) {
			updateLayerGradientSpec(selectedLayer.id, { stops: nextStops }, commit)
		}
	}

	return (
		<div className="flex items-center gap-2">
			{/* Sub-mode switcher: Linear / Radial / Conic / Bucket */}
			<div className="ds-segmented" role="group" aria-label="Fill tool mode">
				{FILL_MODES.map((m) => (
					<button
						key={m.id}
						type="button"
						title={`${m.label} (Shift+G)`}
						aria-label={m.label}
						aria-pressed={fillToolMode === m.id}
						onClick={() => {
							setFillOptions({ mode: m.id })
							if (m.id !== 'bucket' && selectedLayer?.gradientSpec) {
								updateLayerGradientSpec(selectedLayer.id, { kind: m.id }, true)
							}
						}}
						className="ds-segmented-btn h-6 gap-1 px-1.5 text-[11px]"
					>
						<ToolSubIcon icon={m.icon} className="h-3.5 w-3.5" />
						<span>{m.short}</span>
					</button>
				))}
			</div>

			{fillToolMode !== 'bucket' ? (
				<>
					{/* Output mode: Live Layer vs Pixels */}
					<div className="ds-segmented" role="group" aria-label="Gradient output mode">
						<button
							type="button"
							aria-pressed={fillDrawMode === 'layer'}
							title="Create or edit live non-destructive Gradient Layer"
							onClick={() => setFillOptions({ drawMode: 'layer' })}
							className="ds-segmented-btn h-6 px-2 text-[11px]"
						>
							Layer
						</button>
						<button
							type="button"
							aria-pressed={fillDrawMode === 'pixels'}
							title="Stamp gradient directly into selected raster layer pixels"
							onClick={() => setFillOptions({ drawMode: 'pixels' })}
							className="ds-segmented-btn h-6 px-2 text-[11px]"
						>
							Pixels
						</button>
					</div>

					{/* Start / End Stop Color Pickers */}
					<div className="flex items-center gap-1">
						<input
							type="color"
							aria-label="Gradient start color"
							title="Start stop color"
							value={firstStop.color}
							onChange={(e) => {
								const next = stops.map((s, i) => (i === 0 ? { ...s, color: e.target.value } : s))
								updateStops(next, false)
							}}
							onBlur={() => {
								if (selectedLayer?.gradientSpec) {
									updateLayerGradientSpec(selectedLayer.id, {}, true)
								}
							}}
							className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
						/>
						<button
							type="button"
							title="Reverse gradient direction"
							aria-label="Reverse gradient"
							aria-pressed={activeGradSpec?.reverse ?? gradientReverse}
							onClick={() => {
								const nextRev = !(activeGradSpec?.reverse ?? gradientReverse)
								setFillOptions({ reverse: nextRev })
								if (selectedLayer?.gradientSpec) {
									updateLayerGradientSpec(selectedLayer.id, { reverse: nextRev }, true)
								}
							}}
							className={`hover:bg-hover rounded p-0.5 ${
								(activeGradSpec?.reverse ?? gradientReverse) ? 'text-accent' : 'text-ink-muted'
							}`}
						>
							<ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
						</button>
						<input
							type="color"
							aria-label="Gradient end color"
							title="End stop color"
							value={lastStop.color}
							onChange={(e) => {
								const lastIdx = stops.length - 1
								const next = stops.map((s, i) =>
									i === lastIdx ? { ...s, color: e.target.value } : s
								)
								updateStops(next, false)
							}}
							onBlur={() => {
								if (selectedLayer?.gradientSpec) {
									updateLayerGradientSpec(selectedLayer.id, {}, true)
								}
							}}
							className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
						/>
					</div>

					{/* Progressive Disclosure: Gradient Presets & Dither */}
					<OptionsMorePopover
						label={t('presets')}
						title="Gradient presets & dithering"
						widthClassName="w-[244px]"
					>
						<div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Gradient presets">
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
										onClick={() =>
											updateStops(
												preset.stops.map((s) => ({ ...s })),
												true
											)
										}
										className="border-border-subtle bg-panel hover:border-accent flex items-center gap-1.5 rounded border p-1 text-left text-[10.5px]"
									>
										<span className="checker-bg border-border-subtle h-4 w-7 shrink-0 overflow-hidden rounded border">
											<span
												className="block h-full w-full"
												style={{ background: `linear-gradient(90deg, ${cssStops})` }}
											/>
										</span>
										<span className="truncate">{preset.name}</span>
									</button>
								)
							})}
						</div>
						<label
							htmlFor="options-gradient-dither"
							className="border-border-subtle flex cursor-pointer items-center justify-between border-t pt-2 text-[11px]"
						>
							<span className="text-ink-muted">Dither</span>
							<input
								id="options-gradient-dither"
								name="gradientDither"
								type="checkbox"
								checked={activeGradSpec?.dither ?? gradientDither}
								onChange={(e) => {
									setFillOptions({ dither: e.target.checked })
									if (selectedLayer?.gradientSpec) {
										updateLayerGradientSpec(selectedLayer.id, { dither: e.target.checked }, true)
									}
								}}
							/>
						</label>
					</OptionsMorePopover>
				</>
			) : (
				<>
					{/* Paint Bucket: Solid Color vs Custom Pattern */}
					<div className="ds-segmented" role="group" aria-label="Bucket fill source">
						<button
							type="button"
							aria-pressed={fillBucketSource === 'color'}
							onClick={() => setFillOptions({ bucketSource: 'color' })}
							className="ds-segmented-btn h-6 px-2 text-[11px]"
						>
							Color
						</button>
						<button
							type="button"
							aria-pressed={fillBucketSource === 'pattern'}
							onClick={() => setFillOptions({ bucketSource: 'pattern' })}
							className="ds-segmented-btn h-6 px-2 text-[11px]"
						>
							Pattern
						</button>
					</div>

					{fillBucketSource === 'color' ? (
						<input
							type="color"
							aria-label="Bucket fill color"
							title="Fill color (shared with foreground brush color)"
							value={brushColor}
							onChange={(e) => setBrush({ color: e.target.value })}
							className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
						/>
					) : (
						<div className="flex items-center gap-1">
							{allPatternSwatches.slice(0, 6).map((sw) => {
								const active =
									fillBucketPatternId === sw.id ||
									(!fillBucketPatternId && sw.id === allPatternSwatches[0]?.id)
								return (
									<button
										key={sw.id}
										type="button"
										title={`Flood-fill with "${sw.name}"`}
										onClick={() => setFillOptions({ bucketPatternId: sw.id })}
										className={`checker-bg h-5 w-5 overflow-hidden rounded border ${
											active ? 'border-accent ring-accent/40 ring-1' : 'border-border-subtle'
										}`}
									>
										<img
											src={sw.tileDataUrl}
											alt={sw.name}
											className="h-full w-full object-cover"
										/>
									</button>
								)
							})}
						</div>
					)}

					<StudioSlider
						label="ΔE"
						value={fillBucketTolerance}
						defaultValue={28}
						min={2}
						max={100}
						step={1}
						decimals={0}
						onChange={(v) => setFillOptions({ tolerance: v })}
						className="flex items-center gap-1.5 text-[11px]"
						labelClassName="text-ink-muted shrink-0"
						trackClassName="w-14"
						readoutClassName="font-mono-num w-6 text-right"
					/>
					<StudioSlider
						label="Opacity"
						value={fillBucketOpacity}
						defaultValue={1}
						min={0.05}
						max={1}
						step={0.05}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={(v) => setFillOptions({ opacity: v })}
						className="flex items-center gap-1.5 text-[11px]"
						labelClassName="text-ink-muted shrink-0"
						trackClassName="w-14"
						readoutClassName="font-mono-num w-8 text-right"
					/>
					<label className="flex cursor-pointer items-center gap-1 text-[11px] whitespace-nowrap">
						<input
							type="checkbox"
							checked={fillBucketContiguous}
							onChange={(e) => setFillOptions({ contiguous: e.target.checked })}
						/>
						<span className="text-ink-muted">Contiguous</span>
					</label>
				</>
			)}
		</div>
	)
}
