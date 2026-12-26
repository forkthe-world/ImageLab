// Unified Brush (B) & Eraser (E) Options
// --------------------------------------
// Description: Lean primary controls in ToolOptionsBar (Mode, Preset, Size, Hardness, Opacity)
// with secondary dynamics (Flow, Smooth, Symmetry, Seamless Wrap, Mask/Layer actions)
// progressively disclosed inside OptionsMorePopover.

import { ArrowLeftRight, RotateCcw, SlidersHorizontal, Sparkles } from 'lucide-react'
import { useBrushLibraryStore } from '../../../lib/brush/brushLibraryStore'
import { swapVectorStrokeStyle } from '../../../lib/brush/vectorStrokeEngine'
import { replayVectorBrushLayerToDataUrl } from '../../../lib/brush/viewportBrushSession'
import { BRUSH_SLIDER_CURVE, computeAdaptiveBrushMax } from '../../../lib/brushGeometry'
import { useT } from '../../../lib/i18n'
import type { CanvasWrapMode, SymmetryMode } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'
import { ERASER_MODES } from '../toolVariants'
import { OptionsMorePopover } from './OptionsMorePopover'

export function PaintMaskOptions() {
	const t = useT()
	const activeTool = useStudioStore((s) => s.activeTool)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const brushSize = useStudioStore((s) => s.brushSize)
	const brushHardness = useStudioStore((s) => s.brushHardness)
	const brushOpacity = useStudioStore((s) => s.brushOpacity)
	const brushFlow = useStudioStore((s) => s.brushFlow)
	const brushColor = useStudioStore((s) => s.brushColor)
	const maskBrushColor = useStudioStore((s) => s.maskBrushColor)
	const maskBrushSecondaryColor = useStudioStore((s) => s.maskBrushSecondaryColor)
	const brushTargetMode = useStudioStore((s) => s.brushTargetMode)
	const eraserMode = useStudioStore((s) => s.eraserMode)
	const layerEditTarget = useStudioStore((s) => s.layerEditTarget)
	const maskRubylithOverlay = useStudioStore((s) => s.maskRubylithOverlay)
	const viewChannel = useStudioStore((s) => s.viewChannel)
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
	const updateLayer = useStudioStore((s) => s.updateLayer)
	const showToast = useStudioStore((s) => s.showToast)
	const invertLayerMask = useStudioStore((s) => s.invertLayerMask)
	const clearLayerMask = useStudioStore((s) => s.clearLayerMask)
	const setCanvasWrapMode = useStudioStore((s) => s.setCanvasWrapMode)
	const offsetActiveLayer50 = useStudioStore((s) => s.offsetActiveLayer50)
	const activateDockPanel = useStudioStore((s) => s.activateDockPanel)

	const activeDraft = useBrushLibraryStore((s) => s.activeDraft)
	const isDirty = useBrushLibraryStore((s) => s.isDirty)
	const sameBrushEraser = useBrushLibraryStore((s) => s.sameBrushEraser)
	const quickEraseHeld = useBrushLibraryStore((s) => s.quickEraseHeld)
	const vectorStrokeMode = useBrushLibraryStore((s) => s.vectorStrokeMode)
	const updateDraft = useBrushLibraryStore((s) => s.updateDraft)
	const resetDraftToPreset = useBrushLibraryStore((s) => s.resetDraftToPreset)
	const setSameBrushEraser = useBrushLibraryStore((s) => s.setSameBrushEraser)
	const setBrushStudioOpen = useBrushLibraryStore((s) => s.setBrushStudioOpen)
	const setVectorStrokeMode = useBrushLibraryStore((s) => s.setVectorStrokeMode)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const isVectorInkLayer = Boolean(selectedLayer?.vectorBrushStrokes)
	const isEditingMaskThumb = Boolean(layerEditTarget === 'mask' && selectedLayer?.maskDataUrl)
	const isAiMaskBrush = activeTool === 'paint' && brushTargetMode === 'ai-mask'
	const isMaskEraser = activeTool === 'eraser' && (eraserMode === 'mask' || isEditingMaskThumb)
	const isMaskContext = Boolean(
		(isEditingMaskThumb || isMaskEraser || isAiMaskBrush) && selectedLayer
	)
	const adaptiveBrushMax = computeAdaptiveBrushMax(activeDoc.width, activeDoc.height)
	const isWetBrush = !isMaskContext && activeDraft.wet.enabled

	const secondaryActiveCount =
		(!isMaskContext && symmetryMode !== 'none' ? 1 : 0) +
		(!isMaskContext && canvasWrapMode !== 'off' ? 1 : 0) +
		(!isMaskContext && activeDraft.impasto.enabled ? 1 : 0) +
		(!isMaskContext && activeDraft.spectralBlend ? 1 : 0)

	const handleResetPreset = () => {
		resetDraftToPreset()
		const fresh = useBrushLibraryStore.getState().activeDraft
		setBrush({
			size: fresh.tip.size,
			hardness: fresh.tip.hardness,
			opacity: fresh.opacity,
			flow: fresh.flow,
			spacing: fresh.tip.spacing,
			smoothing: fresh.stabilization.strength
		})
	}

	return (
		<div className="flex items-center gap-2.5">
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

			{/* Dedicated Vector Ink Layer Post-Stroke Modes */}
			{isVectorInkLayer && !isMaskContext && (
				<div className="ds-segmented" role="group" aria-label="Vector ink stroke mode">
					<button
						type="button"
						aria-pressed={vectorStrokeMode === 'paint'}
						title="Draw new editable vector brush strokes"
						onClick={() => setVectorStrokeMode('paint')}
						className="ds-segmented-btn px-1.5 text-[10.5px]"
					>
						Draw
					</button>
					<button
						type="button"
						aria-pressed={vectorStrokeMode === 'pinch-width'}
						title="Click stroke to thicken (Alt+Click to thin)"
						onClick={() => setVectorStrokeMode('pinch-width')}
						className="ds-segmented-btn px-1.5 text-[10.5px]"
					>
						Pinch
					</button>
					<button
						type="button"
						aria-pressed={vectorStrokeMode === 'erase-intersect'}
						title="Eraser trims overshoot segments up to the nearest intersection"
						onClick={() => setVectorStrokeMode('erase-intersect')}
						className="ds-segmented-btn px-1.5 text-[10.5px]"
					>
						Trim
					</button>
					<button
						type="button"
						disabled={!selectedLayer?.vectorBrushStrokes?.length}
						title="Apply active brush style & foreground color to all strokes on this Vector Ink layer"
						onClick={() => {
							if (!selectedLayer?.vectorBrushStrokes?.length) return
							const nextStrokes = swapVectorStrokeStyle(selectedLayer.vectorBrushStrokes, null, {
								preset: structuredClone(activeDraft),
								color: brushColor
							})
							const srcDataUrl = replayVectorBrushLayerToDataUrl({
								...selectedLayer,
								vectorBrushStrokes: nextStrokes
							})
							if (srcDataUrl) {
								updateLayer(
									selectedLayer.id,
									{ vectorBrushStrokes: nextStrokes, srcDataUrl },
									true,
									'Restyle Vector Ink'
								)
								showToast(`Restyled ${nextStrokes.length} vector ink stroke(s)`, 'success')
							}
						}}
						className="ds-segmented-btn px-1.5 text-[10.5px] disabled:opacity-35"
					>
						Restyle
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
						className="bg-accent-soft text-accent rounded border border-transparent px-1.5 text-[10.5px] font-semibold whitespace-nowrap"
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

			{/* Active Preset Pill + Dirty Dot + 1-Click Reset */}
			<div className="flex items-center gap-0.5">
				<button
					type="button"
					onClick={() => activateDockPanel('brushes', { unhideColumn: true })}
					title="Open Brushes Library"
					className="bg-well border-border-subtle hover:border-border-strong flex h-[22px] max-w-[140px] items-center gap-1.5 rounded border px-2 text-[11px] font-medium whitespace-nowrap"
				>
					<span className="truncate">{activeDraft.name}</span>
					{isDirty && (
						<span
							className="bg-accent inline-block h-1.5 w-1.5 shrink-0 rounded-full"
							title="Modified from saved preset"
						/>
					)}
				</button>
				{isDirty && (
					<button
						type="button"
						onClick={handleResetPreset}
						title="Reset tweaks to saved preset"
						aria-label="Reset brush preset"
						className="text-ink-muted hover:text-ink hover:bg-hover flex h-[22px] w-[22px] items-center justify-center rounded"
					>
						<RotateCcw className="h-3 w-3" aria-hidden="true" />
					</button>
				)}
			</div>

			{/* Same-Brush Eraser Indicator */}
			{(quickEraseHeld || (activeTool === 'eraser' && sameBrushEraser)) && (
				<span
					title="Same-Brush Eraser preserves tip, grain & dynamics (hold ~ while painting)"
					className="bg-accent-soft text-accent rounded border border-transparent px-1.5 py-0.5 text-[9.5px] font-semibold tracking-wide whitespace-nowrap uppercase"
				>
					{quickEraseHeld ? 'Erase (~)' : 'Same Brush'}
				</span>
			)}

			{/* 5 Daily Core Sliders: Size · Opacity · Flow · Stabilizer · Wet Mix / Hardness */}
			<span className="bg-border-subtle h-4 w-px shrink-0" aria-hidden="true" />
			<StudioSlider
				label={t('brushSize')}
				value={brushSize}
				defaultValue={activeDraft.tip.size}
				min={1}
				max={adaptiveBrushMax}
				step={1}
				curve={BRUSH_SLIDER_CURVE}
				decimals={0}
				unit="px"
				title="Size ([ / ] or Alt+Right-Drag horizontal)"
				onChange={(v) => {
					setBrush({ size: v })
					updateDraft((c) => ({ ...c, tip: { ...c.tip, size: v } }))
				}}
				className="flex items-center gap-1.5 pr-1 text-[11px]"
				labelClassName="text-ink-muted shrink-0"
				trackClassName="w-14"
				readoutClassName="font-mono-num w-10 shrink-0 text-right"
			/>
			<StudioSlider
				label="Opac."
				value={brushOpacity}
				defaultValue={activeDraft.opacity}
				min={0.01}
				max={1}
				step={0.01}
				displayScale={100}
				decimals={0}
				unit="%"
				onChange={(v) => {
					setBrush({ opacity: v })
					updateDraft((c) => ({ ...c, opacity: v }))
				}}
				className="flex items-center gap-1.5 pr-1 text-[11px]"
				labelClassName="text-ink-muted shrink-0"
				trackClassName="w-11"
				readoutClassName="font-mono-num w-9 shrink-0 text-right"
			/>
			<StudioSlider
				label="Flow"
				value={brushFlow}
				defaultValue={activeDraft.flow}
				min={0.05}
				max={1}
				step={0.01}
				displayScale={100}
				decimals={0}
				unit="%"
				onChange={(v) => {
					setBrush({ flow: v })
					updateDraft((c) => ({ ...c, flow: v }))
				}}
				className="flex items-center gap-1.5 pr-1 text-[11px]"
				labelClassName="text-ink-muted shrink-0"
				trackClassName="w-11"
				readoutClassName="font-mono-num w-9 shrink-0 text-right"
			/>
			<StudioSlider
				label="Stab."
				value={activeDraft.stabilization.strength}
				defaultValue={0.15}
				min={0}
				max={0.95}
				step={0.01}
				displayScale={100}
				decimals={0}
				unit="%"
				title={`Stabilizer (${activeDraft.stabilization.mode})`}
				onChange={(v) => {
					setBrush({ smoothing: v })
					updateDraft((c) => ({ ...c, stabilization: { ...c.stabilization, strength: v } }))
				}}
				className="flex items-center gap-1.5 pr-1 text-[11px]"
				labelClassName="text-ink-muted shrink-0"
				trackClassName="w-10"
				readoutClassName="font-mono-num w-9 shrink-0 text-right"
			/>
			{isWetBrush ? (
				<StudioSlider
					label="Wet"
					value={activeDraft.wet.wetness}
					defaultValue={0.55}
					min={0}
					max={1}
					step={0.01}
					displayScale={100}
					decimals={0}
					unit="%"
					title="Color Smudge / Wet Dilution"
					onChange={(v) => updateDraft((c) => ({ ...c, wet: { ...c.wet, wetness: v } }))}
					className="flex items-center gap-1.5 pr-1 text-[11px]"
					labelClassName="text-ink-muted shrink-0"
					trackClassName="w-10"
					readoutClassName="font-mono-num w-9 shrink-0 text-right"
				/>
			) : (
				<StudioSlider
					label="Hard"
					value={brushHardness}
					defaultValue={activeDraft.tip.hardness}
					min={0}
					max={1}
					step={0.01}
					displayScale={100}
					decimals={0}
					unit="%"
					title="Hardness ({ / } or Alt+Right-Drag vertical)"
					onChange={(v) => {
						setBrush({ hardness: v })
						updateDraft((c) => ({ ...c, tip: { ...c.tip, hardness: v } }))
					}}
					className="flex items-center gap-1.5 pr-1 text-[11px]"
					labelClassName="text-ink-muted shrink-0"
					trackClassName="w-10"
					readoutClassName="font-mono-num w-9 shrink-0 text-right"
				/>
			)}

			{/* Open Full Brush Studio Modal */}
			<button
				type="button"
				onClick={() => setBrushStudioOpen(true)}
				title="Open Brush Studio (Dual Tip, Grain, Dynamics, Wet Mix, 3D Impasto, Stylus Curve)"
				className="border-border-subtle bg-panel hover:bg-hover flex h-[22px] items-center gap-1 rounded border px-2 text-[10.5px] font-medium whitespace-nowrap"
			>
				<SlidersHorizontal className="text-accent h-3 w-3" aria-hidden="true" />
				<span>Studio</span>
			</button>

			{/* Progressive Disclosure: Symmetry, Seamless Wrap, Eraser Mode, Mask & Layer Actions */}
			<OptionsMorePopover
				label={t('optMore')}
				title="Hardness, Same-Brush Eraser, Symmetry, Wrap & Layer Actions"
				activeCount={secondaryActiveCount}
			>
				{!isMaskContext && (
					<div className="space-y-2 text-[11px]">
						<label className="flex items-center justify-between gap-2">
							<span className="text-ink-muted">Same-Brush Eraser (E)</span>
							<input
								id="options-same-brush-eraser"
								name="sameBrushEraser"
								type="checkbox"
								checked={sameBrushEraser}
								onChange={(e) => setSameBrushEraser(e.target.checked)}
								className="accent-accent"
							/>
						</label>
						<label className="flex items-center justify-between gap-2">
							<span className="text-ink-muted">Spectral Pigment Mix</span>
							<input
								id="options-spectral-mix"
								name="spectralBlend"
								type="checkbox"
								checked={activeDraft.spectralBlend}
								onChange={(e) => updateDraft((c) => ({ ...c, spectralBlend: e.target.checked }))}
								className="accent-accent"
							/>
						</label>
						<label className="flex items-center justify-between gap-2">
							<span className="text-ink-muted">3D Impasto Height</span>
							<input
								id="options-impasto-enabled"
								name="impastoEnabled"
								type="checkbox"
								checked={activeDraft.impasto.enabled}
								onChange={(e) =>
									updateDraft((c) => ({
										...c,
										impasto: { ...c.impasto, enabled: e.target.checked }
									}))
								}
								className="accent-accent"
							/>
						</label>
						{isWetBrush && (
							<StudioSlider
								label="Hardness"
								value={brushHardness}
								defaultValue={activeDraft.tip.hardness}
								min={0}
								max={1}
								step={0.01}
								displayScale={100}
								decimals={0}
								unit="%"
								onChange={(v) => {
									setBrush({ hardness: v })
									updateDraft((c) => ({ ...c, tip: { ...c.tip, hardness: v } }))
								}}
								labelClassName="text-ink-muted w-16 shrink-0"
								readoutClassName="font-mono-num w-9 shrink-0 text-right"
							/>
						)}
					</div>
				)}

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
												? 'bg-accent-soft text-accent border-transparent font-medium'
												: 'border-border-subtle bg-panel hover:bg-hover'
										}`}
									>
										Rubylith (Q)
									</button>
									<button
										type="button"
										aria-pressed={viewChannel === 'mask'}
										onClick={() => toggleInspectChannel('mask', selectedLayer.id)}
										className={`h-6 rounded border px-2 text-[10.5px] ${
											viewChannel === 'mask'
												? 'bg-accent-soft text-accent border-transparent font-medium'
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
											? 'bg-accent-soft text-accent border-transparent font-medium'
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
