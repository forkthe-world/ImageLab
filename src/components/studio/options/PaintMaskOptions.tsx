// Unified Brush (B) & Eraser (E) Options
// --------------------------------------
// Description: Lean primary controls in ToolOptionsBar (Mode, Preset, Size, Hardness, Opacity)
// with secondary dynamics (Flow, Smooth, Symmetry, Seamless Wrap, Mask/Layer actions)
// progressively disclosed inside OptionsMorePopover.

import { ArrowLeftRight, Sparkles } from 'lucide-react'
import { BRUSH_SLIDER_CURVE, computeAdaptiveBrushMax } from '../../../lib/brushGeometry'
import { useT } from '../../../lib/i18n'
import type { BrushPresetId, CanvasWrapMode, SymmetryMode } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'
import { BRUSH_PRESETS, ERASER_MODES } from '../toolVariants'
import { OptionsMorePopover } from './OptionsMorePopover'

export function PaintMaskOptions() {
	const t = useT()
	const activeTool = useStudioStore((s) => s.activeTool)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const brushSize = useStudioStore((s) => s.brushSize)
	const brushHardness = useStudioStore((s) => s.brushHardness)
	const brushOpacity = useStudioStore((s) => s.brushOpacity)
	const brushFlow = useStudioStore((s) => s.brushFlow)
	const brushSmoothing = useStudioStore((s) => s.brushSmoothing)
	const maskBrushColor = useStudioStore((s) => s.maskBrushColor)
	const maskBrushSecondaryColor = useStudioStore((s) => s.maskBrushSecondaryColor)
	const brushTargetMode = useStudioStore((s) => s.brushTargetMode)
	const eraserMode = useStudioStore((s) => s.eraserMode)
	const layerEditTarget = useStudioStore((s) => s.layerEditTarget)
	const maskRubylithOverlay = useStudioStore((s) => s.maskRubylithOverlay)
	const viewChannel = useStudioStore((s) => s.viewChannel)
	const brushPreset = useStudioStore((s) => s.brushPreset)
	const symmetryMode = useStudioStore((s) => s.symmetryMode)
	const canvasWrapMode = useStudioStore((s) => s.canvasWrapMode)

	const setBrush = useStudioStore((s) => s.setBrush)
	const setBrushTargetMode = useStudioStore((s) => s.setBrushTargetMode)
	const setEraserMode = useStudioStore((s) => s.setEraserMode)
	const swapBrushColors = useStudioStore((s) => s.swapBrushColors)
	const setLayerEditTarget = useStudioStore((s) => s.setLayerEditTarget)
	const toggleMaskRubylithOverlay = useStudioStore((s) => s.toggleMaskRubylithOverlay)
	const toggleInspectChannel = useStudioStore((s) => s.toggleInspectChannel)
	const addBlankPaintLayer = useStudioStore((s) => s.addBlankPaintLayer)
	const addAiGuideLayer = useStudioStore((s) => s.addAiGuideLayer)
	const invertLayerMask = useStudioStore((s) => s.invertLayerMask)
	const clearLayerMask = useStudioStore((s) => s.clearLayerMask)
	const setCanvasWrapMode = useStudioStore((s) => s.setCanvasWrapMode)
	const offsetActiveLayer50 = useStudioStore((s) => s.offsetActiveLayer50)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const isEditingMaskThumb = Boolean(layerEditTarget === 'mask' && selectedLayer?.maskDataUrl)
	const isAiMaskBrush = activeTool === 'paint' && brushTargetMode === 'ai-mask'
	const isMaskEraser = activeTool === 'eraser' && (eraserMode === 'mask' || isEditingMaskThumb)
	const isMaskContext = Boolean(
		(isEditingMaskThumb || isMaskEraser || isAiMaskBrush) && selectedLayer
	)
	const adaptiveBrushMax = computeAdaptiveBrushMax(activeDoc.width, activeDoc.height)

	const secondaryActiveCount =
		(brushFlow < 0.99 ? 1 : 0) +
		(Math.abs(brushSmoothing - 0.15) > 0.01 ? 1 : 0) +
		(!isMaskContext && symmetryMode !== 'none' ? 1 : 0) +
		(!isMaskContext && canvasWrapMode !== 'off' ? 1 : 0)

	return (
		<div className="flex items-center gap-2">
			{/* Eraser Mode Switcher (Real Pixel Alpha vs Non-Destructive Layer Mask) */}
			{activeTool === 'eraser' && (
				<div className="ds-segmented" role="group" aria-label="Eraser mode">
					{ERASER_MODES.map((m) => (
						<button
							key={m.id}
							type="button"
							aria-pressed={eraserMode === m.id}
							title={m.label}
							onClick={() => setEraserMode(m.id)}
							className="ds-segmented-btn px-2 text-[10.5px]"
						>
							{m.short}
						</button>
					))}
				</div>
			)}

			{/* Brush Target Context: Layer Pixels / Layer Mask / AI Edit Mask */}
			{activeTool === 'paint' && (
				<div className="ds-segmented" role="group" aria-label="Brush target">
					<button
						type="button"
						aria-pressed={brushTargetMode === 'auto'}
						title={
							isEditingMaskThumb
								? 'Painting on active Layer Mask (click content thumbnail to paint pixels)'
								: 'Paint color on layer pixels (or grayscale when a Layer Mask thumbnail is selected)'
						}
						onClick={() => setBrushTargetMode('auto')}
						className="ds-segmented-btn px-1.5 text-[10.5px]"
					>
						{isEditingMaskThumb ? 'Mask' : 'Paint'}
					</button>
					<button
						type="button"
						aria-pressed={brushTargetMode === 'ai-mask'}
						title="Paint red AI Edit / Inpaint Mask on selected layer"
						onClick={() => setBrushTargetMode('ai-mask')}
						className="ds-segmented-btn px-1.5 text-[10.5px]"
					>
						AI Mask
					</button>
				</div>
			)}

			{/* Quick Mask Hide / Reveal when actively editing a Layer Mask */}
			{activeTool === 'paint' && !isAiMaskBrush && isEditingMaskThumb && selectedLayer && (
				<>
					<button
						type="button"
						onClick={() => setLayerEditTarget('content', selectedLayer.id)}
						title="Editing Layer Mask — click to return to layer pixels"
						className="bg-accent-soft border-accent text-accent rounded border px-1.5 text-[10.5px] font-semibold whitespace-nowrap"
					>
						{t('editingMask')}
					</button>
					<div className="ds-segmented">
						<button
							type="button"
							aria-pressed={maskBrushColor.toLowerCase() === '#000000'}
							onClick={() => setBrush({ maskColor: '#000000', maskSecondaryColor: '#ffffff' })}
							title={t('maskHideInk')}
							className="ds-segmented-btn flex items-center gap-1 px-1.5 text-[10.5px]"
						>
							<span className="border-border-strong inline-block h-2.5 w-2.5 rounded-sm border bg-black" />
							<span>Hide</span>
						</button>
						<button
							type="button"
							aria-pressed={maskBrushColor.toLowerCase() === '#ffffff'}
							onClick={() => setBrush({ maskColor: '#ffffff', maskSecondaryColor: '#000000' })}
							title={t('maskRevealInk')}
							className="ds-segmented-btn flex items-center gap-1 px-1.5 text-[10.5px]"
						>
							<span className="border-border-strong inline-block h-2.5 w-2.5 rounded-sm border bg-white" />
							<span>Reveal</span>
						</button>
					</div>
				</>
			)}

			{/* Brush Tip Preset */}
			<select
				id="options-brush-preset"
				name="brushPreset"
				value={brushPreset}
				aria-label={t('brushPreset')}
				onChange={(e) => setBrush({ preset: e.target.value as BrushPresetId })}
				className="bg-well border-border-subtle h-[22px] rounded border px-1.5 text-[11px]"
			>
				{BRUSH_PRESETS.map((p) => (
					<option key={p.id} value={p.id}>
						{p.label.replace(' Brush', '')}
					</option>
				))}
			</select>

			{/* Primary Brush Sliders */}
			<StudioSlider
				label={t('brushSize')}
				value={brushSize}
				defaultValue={42}
				min={1}
				max={adaptiveBrushMax}
				step={1}
				curve={BRUSH_SLIDER_CURVE}
				decimals={0}
				unit="px"
				title="Size ([ / ] or Alt+Right-Drag horizontal)"
				onChange={(v) => setBrush({ size: v })}
				className="flex items-center gap-1.5 text-[11px]"
				labelClassName="text-ink-muted shrink-0"
				trackClassName="w-16"
				readoutClassName="font-mono-num w-10 shrink-0 text-right"
			/>
			<StudioSlider
				label={t('hardness')}
				value={brushHardness}
				defaultValue={0.72}
				min={0}
				max={1}
				step={0.01}
				displayScale={100}
				decimals={0}
				unit="%"
				title="Hardness ({ / } or Alt+Right-Drag vertical)"
				onChange={(v) => setBrush({ hardness: v })}
				className="flex items-center gap-1.5 text-[11px]"
				labelClassName="text-ink-muted shrink-0"
				trackClassName="w-12"
				readoutClassName="font-mono-num w-9 shrink-0 text-right"
			/>
			<StudioSlider
				label={t('opacity')}
				value={brushOpacity}
				defaultValue={1}
				min={0.01}
				max={1}
				step={0.01}
				displayScale={100}
				decimals={0}
				unit="%"
				onChange={(v) => setBrush({ opacity: v })}
				className="flex items-center gap-1.5 text-[11px]"
				labelClassName="text-ink-muted shrink-0"
				trackClassName="w-12"
				readoutClassName="font-mono-num w-9 shrink-0 text-right"
			/>

			{/* Progressive Disclosure: Flow, Smooth, Symmetry, Seamless Wrap & Layer/Mask Actions */}
			<OptionsMorePopover
				label={t('optMore')}
				title="Flow, Smoothing, Symmetry, Seamless Wrap & Layer Actions"
				activeCount={secondaryActiveCount}
			>
				<div className="space-y-2 text-[11px]">
					<StudioSlider
						label="Flow"
						value={brushFlow}
						defaultValue={1}
						min={0.05}
						max={1}
						step={0.01}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={(v) => setBrush({ flow: v })}
						labelClassName="text-ink-muted w-16 shrink-0"
						readoutClassName="font-mono-num w-9 shrink-0 text-right"
					/>
					<StudioSlider
						label="Smooth"
						value={brushSmoothing}
						defaultValue={0.15}
						min={0}
						max={0.9}
						step={0.05}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={(v) => setBrush({ smoothing: v })}
						labelClassName="text-ink-muted w-16 shrink-0"
						readoutClassName="font-mono-num w-9 shrink-0 text-right"
					/>
				</div>

				{isMaskContext && selectedLayer ? (
					<div className="border-border-subtle space-y-2 border-t pt-2 text-[11px]">
						{activeTool === 'paint' && !isAiMaskBrush && (
							<div className="flex items-center justify-between gap-2">
								<span className="text-ink-muted">Mask Ink</span>
								<div className="flex items-center gap-1">
									<input
										id="options-mask-fg-ink"
										name="maskFgInk"
										type="color"
										aria-label="Mask grayscale ink"
										value={maskBrushColor}
										onChange={(e) => setBrush({ maskColor: e.target.value })}
										className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
									/>
									<button
										type="button"
										onClick={swapBrushColors}
										title="Swap Hide / Reveal mask ink (X)"
										aria-label="Swap mask inks"
										className="hover:bg-hover text-ink-muted rounded p-0.5"
									>
										<ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
									</button>
									<input
										id="options-mask-bg-ink"
										name="maskBgInk"
										type="color"
										aria-label="Secondary mask ink"
										value={maskBrushSecondaryColor}
										onChange={(e) => setBrush({ maskSecondaryColor: e.target.value })}
										className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent opacity-80"
									/>
								</div>
							</div>
						)}
						<div className="flex flex-wrap gap-1.5">
							{!isAiMaskBrush && selectedLayer.maskDataUrl && (
								<>
									<button
										type="button"
										aria-pressed={maskRubylithOverlay}
										onClick={toggleMaskRubylithOverlay}
										className={`h-6 rounded border px-2 text-[10.5px] ${
											maskRubylithOverlay
												? 'bg-accent-soft border-accent text-accent font-medium'
												: 'border-border-subtle bg-panel hover:bg-hover'
										}`}
									>
										Rubylith (\)
									</button>
									<button
										type="button"
										aria-pressed={viewChannel === 'mask'}
										onClick={() => toggleInspectChannel('mask', selectedLayer.id)}
										className={`h-6 rounded border px-2 text-[10.5px] ${
											viewChannel === 'mask'
												? 'bg-accent-soft border-accent text-accent font-medium'
												: 'border-border-subtle bg-panel hover:bg-hover'
										}`}
									>
										Solo B&amp;W
									</button>
								</>
							)}
							{selectedLayer.maskDataUrl && (
								<>
									<button
										type="button"
										onClick={() => invertLayerMask(selectedLayer.id)}
										className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-2 text-[10.5px]"
									>
										{t('invertMask')}
									</button>
									{isAiMaskBrush && (
										<button
											type="button"
											onClick={() => clearLayerMask(selectedLayer.id)}
											className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-2 text-[10.5px]"
										>
											{t('clearMask')}
										</button>
									)}
								</>
							)}
						</div>
					</div>
				) : (
					<div className="border-border-subtle space-y-2 border-t pt-2 text-[11px]">
						<label
							htmlFor="options-brush-symmetry"
							className="flex items-center justify-between gap-2"
						>
							<span className="text-ink-muted">{t('symmetryLabel')}</span>
							<select
								id="options-brush-symmetry"
								name="brushSymmetry"
								value={symmetryMode}
								onChange={(e) => setBrush({ symmetry: e.target.value as SymmetryMode })}
								className="bg-well border-border-subtle h-6 w-28 rounded border px-1.5 text-[11px]"
							>
								<option value="none">Off</option>
								<option value="vertical">Vert</option>
								<option value="horizontal">Horiz</option>
								<option value="quad">Quad</option>
								<option value="radial-6">6-Fold</option>
							</select>
						</label>
						<div className="flex items-center justify-between gap-2">
							<label htmlFor="options-brush-wrap" className="text-ink-muted">
								{t('seamlessWrapLabel')}
							</label>
							<div className="flex items-center gap-1">
								<select
									id="options-brush-wrap"
									name="canvasWrapMode"
									aria-label={t('seamlessWrapLabel')}
									value={canvasWrapMode}
									onChange={(e) => setCanvasWrapMode(e.target.value as CanvasWrapMode)}
									className={`h-6 w-28 rounded border px-1.5 text-[11px] ${
										canvasWrapMode !== 'off'
											? 'bg-accent-soft border-accent text-accent font-medium'
											: 'bg-well border-border-subtle'
									}`}
								>
									<option value="off">Off</option>
									<option value="grid">Grid</option>
									<option value="brick-row">Half-Brick</option>
									<option value="brick-col">Half-Drop</option>
								</select>
								{canvasWrapMode !== 'off' && (
									<button
										type="button"
										title={t('offset50Label')}
										onClick={() => void offsetActiveLayer50()}
										className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1.5 text-[10.5px]"
									>
										50%
									</button>
								)}
							</div>
						</div>
						{activeTool === 'paint' && (
							<div className="border-border-subtle flex items-center gap-1.5 border-t pt-2">
								<button
									type="button"
									onClick={addBlankPaintLayer}
									className="border-border-subtle bg-panel hover:bg-hover h-6 flex-1 rounded border px-2 text-[10.5px] whitespace-nowrap"
								>
									{t('newPaintLayer')}
								</button>
								<button
									type="button"
									onClick={addAiGuideLayer}
									title="Add non-exporting AI Guide sketch layer (automatically sent to NB3 and hidden from exports)"
									className="border-border-subtle bg-panel hover:bg-hover flex h-6 flex-1 items-center justify-center gap-1 rounded border px-2 text-[10.5px] whitespace-nowrap"
								>
									<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
									<span>{t('addAiGuide')}</span>
								</button>
							</div>
						)}
					</div>
				)}
			</OptionsMorePopover>
		</div>
	)
}
