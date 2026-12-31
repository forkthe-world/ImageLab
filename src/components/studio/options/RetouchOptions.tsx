// Pro Photo Retouching Tool Options (J Heal/Remove/Patch, S Clone Stamp, O Dodge/Burn/Sponge)
// -------------------------------------------------------------------------------------------
// Description: Compact 32px ToolOptionsBar controls with progressive disclosure via OptionsMorePopover.
// Exposes Sample (Current / Below / All), Blend (Normal / Replace / Lighten / Darken), Diffusion (1..7),
// Clone Source Transform HUD (Rotate / Scale / Flip H/V / Ghost Overlay), Live GPU Visualize Spots,
// Parametric Pins toggle, OKLab Protect Tones, and 1-click 50% Gray Dodge & Burn layer creation.

import { Eye, FlipHorizontal2, FlipVertical2, Layers, RotateCcw, Sparkles } from 'lucide-react'
import { BRUSH_SLIDER_CURVE, computeAdaptiveBrushMax } from '../../../lib/brushGeometry'
import { DEFAULT_ADJUSTMENTS } from '../../../lib/demoProjects'
import { buildNeutralGrayRgba } from '../../../lib/frequencySeparation'
import { useT, useTr } from '../../../lib/i18n'
import { makeId } from '../../../lib/id'
import { nextNumberedLayerName } from '../../../lib/layerNaming'
import type { Layer, RetouchBlendMode, RetouchSampleMode } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'
import { HEAL_MODES, TONE_BRUSH_MODES } from '../toolVariants'
import { getActiveCompositor } from '../Viewport'
import { OptionsMorePopover } from './OptionsMorePopover'

const SAMPLE_MODES: ReadonlyArray<{ id: RetouchSampleMode; label: string }> = [
	{ id: 'current', label: 'Current' },
	{ id: 'current-and-below', label: 'Below' },
	{ id: 'all', label: 'All' }
]

const BLEND_MODES: ReadonlyArray<{ id: RetouchBlendMode; label: string }> = [
	{ id: 'normal', label: 'Normal' },
	{ id: 'replace', label: 'Replace' },
	{ id: 'lighten', label: 'Lighten' },
	{ id: 'darken', label: 'Darken' }
]

export function RetouchOptions() {
	const tr = useTr()
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const activeTool = useStudioStore((s) => s.activeTool)
	const brushSize = useStudioStore((s) => s.brushSize)
	const brushHardness = useStudioStore((s) => s.brushHardness)
	const brushOpacity = useStudioStore((s) => s.brushOpacity)
	const healMode = useStudioStore((s) => s.healMode)
	const retouchSampleMode = useStudioStore((s) => s.retouchSampleMode)
	const retouchBlendMode = useStudioStore((s) => s.retouchBlendMode)
	const healDiffusion = useStudioStore((s) => s.healDiffusion)
	const cloneSourcePt = useStudioStore((s) => s.cloneSourcePt)
	const cloneAligned = useStudioStore((s) => s.cloneAligned)
	const cloneTransform = useStudioStore((s) => s.cloneTransform)
	const removeMode = useStudioStore((s) => s.removeMode)
	const removeEngine = useStudioStore((s) => s.removeEngine)
	const patchMode = useStudioStore((s) => s.patchMode)
	const visualizeSpots = useStudioStore((s) => s.visualizeSpots)
	const retouchPinsMode = useStudioStore((s) => s.retouchPinsMode)
	const toneBrushMode = useStudioStore((s) => s.toneBrushMode)
	const toneBrushRange = useStudioStore((s) => s.toneBrushRange)
	const toneBrushStrength = useStudioStore((s) => s.toneBrushStrength)
	const toneProtectTones = useStudioStore((s) => s.toneProtectTones)
	const spongeSaturate = useStudioStore((s) => s.spongeSaturate)
	const activeSelection = useStudioStore((s) => s.activeSelection)
	const settings = useStudioStore((s) => s.settings)

	const setBrush = useStudioStore((s) => s.setBrush)
	const setRetouchOptions = useStudioStore((s) => s.setRetouchOptions)
	const resetCloneTransform = useStudioStore((s) => s.resetCloneTransform)
	const runMagicObjectRemoval = useStudioStore((s) => s.runMagicObjectRemoval)
	const setContentAwareFillDialogOpen = useStudioStore((s) => s.setContentAwareFillDialogOpen)
	const bakeLayerRetouchPins = useStudioStore((s) => s.bakeLayerRetouchPins)
	const showToast = useStudioStore((s) => s.showToast)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const activePinCount = selectedLayer?.retouchPins?.length ?? 0

	const handleBakePins = async () => {
		if (!selectedLayer || activePinCount === 0) return
		const compositor = getActiveCompositor()
		if (!compositor) return
		const bakedUrl = await compositor.renderSingleLayerWithFiltersDataUrl(
			activeDoc,
			selectedLayer.id
		)
		if (bakedUrl) {
			bakeLayerRetouchPins(selectedLayer.id, bakedUrl)
			showToast(tr('Baked retouch pins into layer'), 'success')
		}
	}

	const maxBrush = computeAdaptiveBrushMax(activeDoc.width, activeDoc.height)
	const hasApiKey = Boolean(
		settings.provider === 'gemini-direct'
			? settings.geminiKey.trim()
			: settings.openRouterKey.trim()
	)
	const sourceModifiedCount =
		(cloneTransform.rotationDeg !== 0 ? 1 : 0) +
		(Math.abs(cloneTransform.scale - 1) > 0.005 ? 1 : 0) +
		(cloneTransform.flipX ? 1 : 0) +
		(cloneTransform.flipY ? 1 : 0)

	const renderSpotsToggle = () => (
		<div className="flex items-center gap-1.5">
			<button
				type="button"
				aria-pressed={visualizeSpots.enabled}
				title={tr('Live GPU high-contrast dust & blemish map (120fps)')}
				onClick={() => setRetouchOptions({ visualizeSpots: { enabled: !visualizeSpots.enabled } })}
				className={`flex h-5 items-center gap-1 rounded border px-1.5 text-[10.5px] font-medium transition-colors ${
					visualizeSpots.enabled
						? 'bg-accent-soft text-accent-ink border-transparent'
						: 'border-border-subtle bg-panel hover:bg-hover text-ink-muted hover:text-ink'
				}`}
			>
				<Eye className="h-3 w-3" aria-hidden="true" />
				<span>{tr('Spots')}</span>
			</button>
			{visualizeSpots.enabled && (
				<StudioSlider
					label={tr('Thr')}
					value={visualizeSpots.threshold}
					defaultValue={0.35}
					min={0.05}
					max={0.95}
					step={0.01}
					displayScale={100}
					decimals={0}
					unit="%"
					onChange={(v) => setRetouchOptions({ visualizeSpots: { threshold: v } })}
					labelClassName="text-ink-muted"
					trackClassName="w-14"
					readoutClassName="font-mono-num w-9 text-right"
				/>
			)}
		</div>
	)

	const renderSourceTransformPopover = () => (
		<OptionsMorePopover
			label="Source"
			title={tr('Clone / Heal source transform & ghost preview (Alt+Shift+, / . rotate)')}
			activeCount={sourceModifiedCount}
			widthClassName="w-[264px]"
		>
			<div className="flex items-center justify-between">
				<span className="text-ink font-medium">{tr('Source Transform')}</span>
				<button
					type="button"
					onClick={resetCloneTransform}
					title={tr('Reset source rotation, scale and flip')}
					className="text-ink-muted hover:text-ink flex items-center gap-1 text-[10.5px]"
				>
					<RotateCcw className="h-3 w-3" aria-hidden="true" />
					<span>{t('reset')}</span>
				</button>
			</div>

			<StudioSlider
				label={tr('Rotate')}
				value={cloneTransform.rotationDeg}
				defaultValue={0}
				min={-180}
				max={180}
				step={1}
				decimals={0}
				unit="°"
				onChange={(v) => setRetouchOptions({ cloneTransform: { rotationDeg: v } })}
				labelClassName="text-ink-muted w-14 shrink-0"
				readoutClassName="font-mono-num w-11 shrink-0 text-right"
			/>

			<StudioSlider
				label={tr('Scale')}
				value={cloneTransform.scale}
				defaultValue={1}
				min={0.25}
				max={3}
				step={0.01}
				displayScale={100}
				decimals={0}
				unit="%"
				onChange={(v) => setRetouchOptions({ cloneTransform: { scale: v } })}
				labelClassName="text-ink-muted w-14 shrink-0"
				readoutClassName="font-mono-num w-11 shrink-0 text-right"
			/>

			<div className="flex items-center gap-1.5">
				<button
					type="button"
					aria-pressed={cloneTransform.flipX}
					onClick={() => setRetouchOptions({ cloneTransform: { flipX: !cloneTransform.flipX } })}
					className={`flex h-6 flex-1 items-center justify-center gap-1 rounded border text-[10.5px] font-medium ${
						cloneTransform.flipX
							? 'bg-accent-soft text-accent-ink border-transparent'
							: 'border-border-subtle bg-panel hover:bg-hover text-ink-muted'
					}`}
				>
					<FlipHorizontal2 className="h-3 w-3" aria-hidden="true" />
					<span>{tr('Flip H')}</span>
				</button>
				<button
					type="button"
					aria-pressed={cloneTransform.flipY}
					onClick={() => setRetouchOptions({ cloneTransform: { flipY: !cloneTransform.flipY } })}
					className={`flex h-6 flex-1 items-center justify-center gap-1 rounded border text-[10.5px] font-medium ${
						cloneTransform.flipY
							? 'bg-accent-soft text-accent-ink border-transparent'
							: 'border-border-subtle bg-panel hover:bg-hover text-ink-muted'
					}`}
				>
					<FlipVertical2 className="h-3 w-3" aria-hidden="true" />
					<span>{tr('Flip V')}</span>
				</button>
			</div>

			<div className="border-border-subtle space-y-2 border-t pt-2">
				<label className="flex cursor-pointer items-center justify-between">
					<span className="text-ink-muted">{tr('Ghost Overlay')}</span>
					<input
						type="checkbox"
						checked={cloneTransform.showOverlay}
						onChange={(e) =>
							setRetouchOptions({ cloneTransform: { showOverlay: e.target.checked } })
						}
					/>
				</label>
				{cloneTransform.showOverlay && (
					<StudioSlider
						label={t('opacity')}
						value={cloneTransform.overlayOpacity}
						defaultValue={0.45}
						min={0.1}
						max={0.85}
						step={0.05}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={(v) => setRetouchOptions({ cloneTransform: { overlayOpacity: v } })}
						labelClassName="text-ink-muted w-14 shrink-0"
						readoutClassName="font-mono-num w-11 shrink-0 text-right"
					/>
				)}
			</div>

			<div className="text-ink-faint font-mono-num text-[10px]">
				{cloneSourcePt
					? `${tr('Source')}: ${Math.round(cloneSourcePt.x)}, ${Math.round(cloneSourcePt.y)} px`
					: tr('Alt+Click canvas to set source')}
			</div>
		</OptionsMorePopover>
	)

	if (activeTool === 'clone') {
		return (
			<div className="flex items-center gap-2 text-[11px] whitespace-nowrap">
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
					trackClassName="w-16"
					readoutClassName="font-mono-num w-10 text-right"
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
					trackClassName="w-14"
					readoutClassName="font-mono-num w-9 text-right"
				/>

				<StudioSlider
					label={t('opacity')}
					value={brushOpacity}
					defaultValue={1}
					min={0.05}
					max={1}
					step={0.01}
					displayScale={100}
					decimals={0}
					unit="%"
					onChange={(v) => setBrush({ opacity: v })}
					labelClassName="text-ink-muted"
					trackClassName="w-14"
					readoutClassName="font-mono-num w-9 text-right"
				/>

				<span
					role="separator"
					aria-orientation="vertical"
					className="bg-border-subtle h-4 w-px shrink-0"
				/>

				<label className="flex items-center gap-1">
					<span className="text-ink-muted">{tr('Sample')}</span>
					<select
						aria-label={tr('Retouch sample layers')}
						value={retouchSampleMode}
						onChange={(e) =>
							setRetouchOptions({ retouchSampleMode: e.target.value as RetouchSampleMode })
						}
						className="ds-select h-5 px-1.5 text-[10.5px]"
					>
						{SAMPLE_MODES.map((m) => (
							<option key={m.id} value={m.id}>
								{tr(m.label)}
							</option>
						))}
					</select>
				</label>

				<label className="flex items-center gap-1">
					<span className="text-ink-muted">{t('blendMode')}</span>
					<select
						aria-label={tr('Clone blend mode')}
						title={tr(
							'Darken removes white dust on dark metal/velvet; Lighten removes black specks'
						)}
						value={retouchBlendMode}
						onChange={(e) =>
							setRetouchOptions({ retouchBlendMode: e.target.value as RetouchBlendMode })
						}
						className="ds-select h-5 px-1.5 text-[10.5px]"
					>
						{BLEND_MODES.map((m) => (
							<option key={m.id} value={m.id}>
								{tr(m.label)}
							</option>
						))}
					</select>
				</label>

				<label className="flex cursor-pointer items-center gap-1">
					<input
						type="checkbox"
						checked={cloneAligned}
						onChange={(e) => setRetouchOptions({ cloneAligned: e.target.checked })}
					/>
					<span>{tr('Aligned')}</span>
				</label>

				{renderSourceTransformPopover()}
				{renderSpotsToggle()}

				<label
					className="flex cursor-pointer items-center gap-1"
					title={tr('Create non-destructive editable Clone Pins on RAW or Raster layers')}
				>
					<input
						type="checkbox"
						checked={retouchPinsMode}
						onChange={(e) => setRetouchOptions({ retouchPinsMode: e.target.checked })}
					/>
					<span>{tr('Pins')}</span>
				</label>
				{activePinCount > 0 && (
					<button
						type="button"
						onClick={() => void handleBakePins()}
						title={tr('Bake parametric retouch pins permanently into layer pixels')}
						className="border-border-subtle bg-panel hover:bg-hover text-accent-ink h-5 rounded border px-1.5 text-[10px] font-medium"
					>
						{tr('Bake Pins')} ({activePinCount})
					</button>
				)}
			</div>
		)
	}

	if (activeTool === 'heal') {
		const moreActiveCount =
			(retouchBlendMode !== 'normal' ? 1 : 0) +
			(healDiffusion !== 4 ? 1 : 0) +
			(retouchPinsMode ? 1 : 0) +
			(brushOpacity < 0.99 ? 1 : 0)

		return (
			<div className="flex items-center gap-2 text-[11px] whitespace-nowrap">
				<div className="ds-segmented">
					{HEAL_MODES.map((m) => (
						<button
							key={m.id}
							type="button"
							aria-pressed={healMode === m.id}
							title={tr(m.label)}
							onClick={() => setRetouchOptions({ healMode: m.id })}
							className="ds-segmented-btn h-5 px-2 text-[10.5px]"
						>
							{tr(m.short)}
						</button>
					))}
				</div>

				{healMode !== 'patch' && (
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
						trackClassName="w-16"
						readoutClassName="font-mono-num w-10 text-right"
					/>
				)}

				{healMode !== 'patch' && (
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
						trackClassName="w-14"
						readoutClassName="font-mono-num w-9 text-right"
					/>
				)}

				<span
					role="separator"
					aria-orientation="vertical"
					className="bg-border-subtle h-4 w-px shrink-0"
				/>

				{healMode === 'patch' && (
					<div className="ds-segmented">
						<button
							type="button"
							aria-pressed={patchMode === 'source'}
							onClick={() => setRetouchOptions({ patchMode: 'source' })}
							className="ds-segmented-btn h-5 px-2 text-[10.5px]"
						>
							{tr('Source')}
						</button>
						<button
							type="button"
							aria-pressed={patchMode === 'destination'}
							onClick={() => setRetouchOptions({ patchMode: 'destination' })}
							className="ds-segmented-btn h-5 px-2 text-[10.5px]"
						>
							{tr('Destination')}
						</button>
					</div>
				)}

				{healMode === 'remove' && (
					<>
						<div className="ds-segmented">
							<button
								type="button"
								aria-pressed={removeMode === 'auto'}
								title={tr('Heal automatically when releasing stroke')}
								onClick={() => setRetouchOptions({ removeMode: 'auto' })}
								className="ds-segmented-btn h-5 px-1.5 text-[10px]"
							>
								{tr('Auto')}
							</button>
							<button
								type="button"
								aria-pressed={removeMode === 'multi-stroke'}
								title={tr('Paint multiple strokes, Alt subtracts, Enter applies')}
								onClick={() => setRetouchOptions({ removeMode: 'multi-stroke' })}
								className="ds-segmented-btn h-5 px-1.5 text-[10px]"
							>
								{tr('Multi')}
							</button>
						</div>
						{hasApiKey && (
							<div className="ds-segmented">
								<button
									type="button"
									aria-pressed={removeEngine === 'local'}
									onClick={() => setRetouchOptions({ removeEngine: 'local' })}
									className="ds-segmented-btn h-5 px-1.5 text-[10px]"
								>
									{tr('Local $0')}
								</button>
								<button
									type="button"
									aria-pressed={removeEngine === 'ai'}
									onClick={() => setRetouchOptions({ removeEngine: 'ai' })}
									className="ds-segmented-btn h-5 px-1.5 text-[10px]"
								>
									{tr('AI ROI')}
								</button>
							</div>
						)}
					</>
				)}

				<label className="flex items-center gap-1">
					<span className="text-ink-muted">{tr('Sample')}</span>
					<select
						aria-label={tr('Retouch sample layers')}
						value={retouchSampleMode}
						onChange={(e) =>
							setRetouchOptions({ retouchSampleMode: e.target.value as RetouchSampleMode })
						}
						className="ds-select h-5 px-1.5 text-[10.5px]"
					>
						{SAMPLE_MODES.map((m) => (
							<option key={m.id} value={m.id}>
								{tr(m.label)}
							</option>
						))}
					</select>
				</label>

				{healMode === 'heal-brush' && (
					<>
						<label className="flex cursor-pointer items-center gap-1">
							<input
								type="checkbox"
								checked={cloneAligned}
								onChange={(e) => setRetouchOptions({ cloneAligned: e.target.checked })}
							/>
							<span>{tr('Aligned')}</span>
						</label>
						{renderSourceTransformPopover()}
					</>
				)}

				{renderSpotsToggle()}

				<OptionsMorePopover
					label="More"
					title={tr('Blend Mode, Poisson Diffusion (1-7), Opacity & Parametric Pins')}
					activeCount={moreActiveCount}
					widthClassName="w-[260px]"
				>
					<label className="flex items-center justify-between gap-2">
						<span className="text-ink-muted">{t('blendMode')}</span>
						<select
							aria-label={tr('Heal blend mode')}
							value={retouchBlendMode}
							onChange={(e) =>
								setRetouchOptions({ retouchBlendMode: e.target.value as RetouchBlendMode })
							}
							className="ds-select h-6 w-32 px-1.5 text-[11px]"
						>
							{BLEND_MODES.map((m) => (
								<option key={m.id} value={m.id}>
									{tr(m.label)}
								</option>
							))}
						</select>
					</label>

					<StudioSlider
						label={tr('Diffusion')}
						value={healDiffusion}
						defaultValue={4}
						min={1}
						max={7}
						step={1}
						decimals={0}
						onChange={(v) => setRetouchOptions({ healDiffusion: v })}
						labelClassName="text-ink-muted w-16 shrink-0"
						readoutClassName="font-mono-num w-8 shrink-0 text-right"
					/>

					<StudioSlider
						label={t('opacity')}
						value={brushOpacity}
						defaultValue={1}
						min={0.05}
						max={1}
						step={0.01}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={(v) => setBrush({ opacity: v })}
						labelClassName="text-ink-muted w-16 shrink-0"
						readoutClassName="font-mono-num w-10 shrink-0 text-right"
					/>

					<label
						className="border-border-subtle flex cursor-pointer items-center justify-between border-t pt-2"
						title={tr('Store editable Heal/Clone Pins that auto-adapt to RAW Develop sliders')}
					>
						<span className="text-ink">{tr('Parametric Pins')}</span>
						<input
							type="checkbox"
							checked={retouchPinsMode}
							onChange={(e) => setRetouchOptions({ retouchPinsMode: e.target.checked })}
						/>
					</label>
				</OptionsMorePopover>

				{activePinCount > 0 && (
					<button
						type="button"
						onClick={() => void handleBakePins()}
						title={tr('Bake parametric retouch pins permanently into layer pixels')}
						className="border-border-subtle bg-panel hover:bg-hover text-accent-ink h-5 rounded border px-1.5 text-[10px] font-medium"
					>
						{tr('Bake Pins')} ({activePinCount})
					</button>
				)}

				{activeSelection && (
					<div className="flex items-center gap-1">
						<button
							type="button"
							title={tr('Fill active selection using local PatchMatch or AI (Shift+Backspace)')}
							onClick={() => setContentAwareFillDialogOpen(true)}
							className="border-border-subtle bg-panel hover:bg-hover text-ink flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium"
						>
							<span>{tr('Fill Selection')}</span>
						</button>
						<button
							type="button"
							title={tr('AI Magic Remove active selection (High-Res ROI)')}
							onClick={() => void runMagicObjectRemoval(getActiveCompositor())}
							className="bg-accent-soft text-accent flex h-5 items-center gap-1 rounded border border-transparent px-2 text-[10px] font-medium"
						>
							<Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
							<span>{tr('Magic Remove')}</span>
						</button>
					</div>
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
						{tr(m.short)}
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
							{tr(rng)}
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
						{tr('Desaturate')}
					</button>
					<button
						type="button"
						aria-pressed={spongeSaturate}
						onClick={() => setRetouchOptions({ spongeSaturate: true })}
						className="ds-segmented-btn h-5 px-2 text-[10px]"
					>
						{tr('Saturate')}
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
				trackClassName="w-16"
				readoutClassName="font-mono-num w-10 text-right"
			/>

			<StudioSlider
				label={t('exposure')}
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
				trackClassName="w-14"
				readoutClassName="font-mono-num w-9 text-right"
			/>

			{toneBrushMode !== 'sponge' && (
				<>
					<span
						role="separator"
						aria-orientation="vertical"
						className="bg-border-subtle h-4 w-px shrink-0"
					/>
					<label
						className="flex cursor-pointer items-center gap-1"
						title={tr(
							'Preserve natural OKLab chroma & prevent highlight clipping during Dodge/Burn'
						)}
					>
						<input
							type="checkbox"
							checked={toneProtectTones}
							onChange={(e) => setRetouchOptions({ toneProtectTones: e.target.checked })}
						/>
						<span>{tr('Protect Tones')}</span>
					</label>
					<button
						type="button"
						title={tr('Create a non-destructive 50% Gray Soft Light layer for Dodge & Burn')}
						onClick={() => {
							const st = useStudioStore.getState()
							const doc = getActiveDocument(st)
							const gray = buildNeutralGrayRgba(doc.width, doc.height)
							const canvas = document.createElement('canvas')
							canvas.width = doc.width
							canvas.height = doc.height
							const view = new Uint8ClampedArray(
								gray.buffer as ArrayBuffer,
								gray.byteOffset,
								gray.byteLength
							)
							canvas
								.getContext('2d')!
								.putImageData(new ImageData(view, doc.width, doc.height), 0, 0)
							const url = canvas.toDataURL('image/png')
							const id = makeId('layer')
							const layer: Layer = {
								id,
								name: nextNumberedLayerName(doc.layers, 'Dodge & Burn (50% Gray)'),
								kind: 'raster',
								visible: true,
								locked: false,
								opacity: 1,
								blendMode: 'soft-light',
								x: 0,
								y: 0,
								width: doc.width,
								height: doc.height,
								scaleX: 1,
								scaleY: 1,
								rotation: 0,
								zDepth: 0.45,
								srcDataUrl: url,
								maskInverted: false,
								maskFeather: 0,
								adjustments: { ...DEFAULT_ADJUSTMENTS },
								perception: {}
							}
							st.replaceDocument({
								...doc,
								layers: [...doc.layers, layer],
								selectedLayerId: id,
								modifiedAt: Date.now()
							})
							getActiveCompositor()?.commitLayerSource(id, url, canvas)
							st.showToast(tr('50% Gray Dodge & Burn layer added'), 'success')
						}}
						className="border-border-subtle bg-panel hover:bg-hover text-ink flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium"
					>
						<Layers className="h-3 w-3" aria-hidden="true" />
						<span>{tr('+ 50% Gray')}</span>
					</button>
				</>
			)}
		</div>
	)
}
