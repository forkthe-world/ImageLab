// Unified Brush (B) & Eraser (E) Options
// --------------------------------------
// Description: Lean primary controls in ToolOptionsBar (Mode, Preset, Size, Hardness, Opacity)
// with secondary dynamics (Flow, Smooth, Symmetry, Seamless Wrap, Mask/Layer actions)
// progressively disclosed inside OptionsMorePopover.

import {
	ArrowLeftRight,
	Droplets,
	Eye,
	EyeOff,
	Pause,
	Play,
	RotateCcw,
	SlidersHorizontal,
	Sparkles
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useBrushLibraryStore } from '../../../lib/brush/brushLibraryStore'
import {
	DEFAULT_BRUSH_WATERCOLOR,
	DEFAULT_DOCUMENT_PAPER_SUBSTRATE,
	OIL_MEDIUM_PRESETS,
	type OilMediumPresetId,
	PAPER_SUBSTRATE_LIST,
	type PaperSubstrateId,
	STYLUS_FEEL_PRESETS
} from '../../../lib/brush/brushTypes'
import { swapVectorStrokeStyle } from '../../../lib/brush/vectorStrokeEngine'
import {
	dryActiveWetPaperNow,
	getViewportWetPaperStatus,
	replayVectorBrushLayerToDataUrl,
	reWetActiveLayerPaper,
	setViewportWetPaperKeepWet,
	setViewportWetPaperPaused,
	setViewportWetPaperShowSheen,
	subscribeViewportWetPaperStatus,
	type ViewportWetPaperStatus
} from '../../../lib/brush/viewportBrushSession'
import { BRUSH_SLIDER_CURVE, computeAdaptiveBrushMax } from '../../../lib/brushGeometry'
import { useT, useTr } from '../../../lib/i18n'
import type { CanvasWrapMode, SymmetryMode } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'
import { ERASER_MODES } from '../toolVariants'
import { OptionsMorePopover } from './OptionsMorePopover'

export function PaintMaskOptions() {
	const tr = useTr()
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
	const setDocumentPaperSubstrate = useStudioStore((s) => s.setDocumentPaperSubstrate)

	const activeDraft = useBrushLibraryStore((s) => s.activeDraft)
	const isDirty = useBrushLibraryStore((s) => s.isDirty)
	const sameBrushEraser = useBrushLibraryStore((s) => s.sameBrushEraser)
	const quickEraseHeld = useBrushLibraryStore((s) => s.quickEraseHeld)
	const vectorStrokeMode = useBrushLibraryStore((s) => s.vectorStrokeMode)
	const calibration = useBrushLibraryStore((s) => s.calibration)
	const updateDraft = useBrushLibraryStore((s) => s.updateDraft)
	const resetDraftToPreset = useBrushLibraryStore((s) => s.resetDraftToPreset)
	const setSameBrushEraser = useBrushLibraryStore((s) => s.setSameBrushEraser)
	const setBrushStudioOpen = useBrushLibraryStore((s) => s.setBrushStudioOpen)
	const setVectorStrokeMode = useBrushLibraryStore((s) => s.setVectorStrokeMode)

	const [wetStatus, setWetStatus] = useState<ViewportWetPaperStatus>(() =>
		getViewportWetPaperStatus()
	)
	useEffect(() => subscribeViewportWetPaperStatus(setWetStatus), [])

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const isVectorInkLayer = Boolean(selectedLayer?.vectorBrushStrokes)
	const isEditingMaskThumb = Boolean(layerEditTarget === 'mask' && selectedLayer?.maskDataUrl)
	const isAiMaskBrush = activeTool === 'paint' && brushTargetMode === 'ai-mask'
	const isMaskEraser = activeTool === 'eraser' && (eraserMode === 'mask' || isEditingMaskThumb)
	const isMaskContext = Boolean(
		(isEditingMaskThumb || isMaskEraser || isAiMaskBrush) && selectedLayer
	)
	const adaptiveBrushMax = computeAdaptiveBrushMax(activeDoc.width, activeDoc.height)
	const isWatercolorBrush = !isMaskContext && Boolean(activeDraft.watercolor?.enabled)
	const isWetBrush = !isMaskContext && activeDraft.wet.enabled
	const isOilBrush =
		!isMaskContext && !isWatercolorBrush && (activeDraft.wet.enabled || activeDraft.impasto.enabled)
	const oilBodyVal = activeDraft.impasto.enabled ? activeDraft.impasto.depth : 0
	const activeOilMedium: OilMediumPresetId =
		activeDraft.tip.kind === 'oil-knife'
			? 'knife'
			: oilBodyVal < 0.14
				? 'lean'
				: oilBodyVal >= 0.62
					? 'impasto'
					: 'alla-prima'
	const applyOilMedium = (mediumId: OilMediumPresetId) => {
		const m = OIL_MEDIUM_PRESETS[mediumId]
		setBrush({ opacity: m.opacity, flow: m.flow })
		updateDraft((c) => ({
			...c,
			opacity: m.opacity,
			flow: m.flow,
			spectralBlend: true,
			wet: {
				...c.wet,
				enabled: true,
				smudgeOnly: m.load <= 0.005,
				load: m.load,
				wetness: m.wetness,
				persistence: m.persistence,
				mix: m.mix,
				depletion: m.depletion,
				spectralPigment: true,
				multiBristle: c.wet.multiBristle ?? true
			},
			impasto: {
				...c.impasto,
				enabled: m.body > 0.03,
				depth: m.body,
				gloss: m.gloss,
				scrape: false
			},
			grain: c.grain.enabled ? { ...c.grain, depth: m.grainDepth } : c.grain
		}))
	}
	const wc = { ...DEFAULT_BRUSH_WATERCOLOR, ...(activeDraft.watercolor ?? {}) }
	const docPaper = activeDoc.paperSubstrate ?? DEFAULT_DOCUMENT_PAPER_SUBSTRATE
	const feelPresetId = calibration.feelPreset ?? 'painterly'
	const feelShortLabel =
		feelPresetId === 'custom'
			? 'Custom'
			: (STYLUS_FEEL_PRESETS[feelPresetId]?.label.split(' ')[0] ?? 'Painterly')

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
		<div className={`flex items-center ${isOilBrush || isWatercolorBrush ? 'gap-1.5' : 'gap-2.5'}`}>
			{/* Eraser Mode Switcher (Real Pixel Alpha vs Non-Destructive Layer Mask) */}
			{activeTool === 'eraser' && (
				<div className="ds-segmented" role="group" aria-label={tr('Eraser mode')}>
					{ERASER_MODES.map((m) => (
						<button
							key={m.id}
							type="button"
							aria-pressed={eraserMode === m.id}
							title={tr(m.label)}
							onClick={() => setEraserMode(m.id)}
							className="ds-segmented-btn px-2 text-[10.5px]"
						>
							{tr(m.short)}
						</button>
					))}
				</div>
			)}

			{/* Brush Target Context: Layer Pixels / Layer Mask / AI Edit Mask */}
			{activeTool === 'paint' && (
				<div className="ds-segmented" role="group" aria-label={tr('Brush target')}>
					<button
						type="button"
						aria-pressed={brushTargetMode === 'auto'}
						title={
							isEditingMaskThumb
								? tr('Painting on active Layer Mask (click content thumbnail to paint pixels)')
								: tr(
										'Paint color on layer pixels (or grayscale when a Layer Mask thumbnail is selected)'
									)
						}
						onClick={() => setBrushTargetMode('auto')}
						className="ds-segmented-btn px-1.5 text-[10.5px]"
					>
						{isEditingMaskThumb ? tr('Mask') : tr('Paint')}
					</button>
					<button
						type="button"
						aria-pressed={brushTargetMode === 'ai-mask'}
						title={tr('Paint red AI Edit / Inpaint Mask on selected layer')}
						onClick={() => setBrushTargetMode('ai-mask')}
						className="ds-segmented-btn px-1.5 text-[10.5px]"
					>
						{tr('AI Mask')}
					</button>
				</div>
			)}

			{/* Dedicated Vector Ink Layer Post-Stroke Modes */}
			{isVectorInkLayer && !isMaskContext && (
				<div className="ds-segmented" role="group" aria-label={tr('Vector ink stroke mode')}>
					<button
						type="button"
						aria-pressed={vectorStrokeMode === 'paint'}
						title={tr('Draw new editable vector brush strokes')}
						onClick={() => setVectorStrokeMode('paint')}
						className="ds-segmented-btn px-1.5 text-[10.5px]"
					>
						{tr('Draw')}
					</button>
					<button
						type="button"
						aria-pressed={vectorStrokeMode === 'pinch-width'}
						title={tr('Click stroke to thicken (Alt+Click to thin)')}
						onClick={() => setVectorStrokeMode('pinch-width')}
						className="ds-segmented-btn px-1.5 text-[10.5px]"
					>
						{tr('Pinch')}
					</button>
					<button
						type="button"
						aria-pressed={vectorStrokeMode === 'erase-intersect'}
						title={tr('Eraser trims overshoot segments up to the nearest intersection')}
						onClick={() => setVectorStrokeMode('erase-intersect')}
						className="ds-segmented-btn px-1.5 text-[10.5px]"
					>
						{tr('Trim')}
					</button>
					<button
						type="button"
						disabled={!selectedLayer?.vectorBrushStrokes?.length}
						title={tr(
							'Apply active brush style & foreground color to all strokes on this Vector Ink layer'
						)}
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
						{tr('Restyle')}
					</button>
				</div>
			)}

			{/* Quick Mask Hide / Reveal when actively editing a Layer Mask */}
			{activeTool === 'paint' && !isAiMaskBrush && isEditingMaskThumb && selectedLayer && (
				<>
					<button
						type="button"
						onClick={() => setLayerEditTarget('content', selectedLayer.id)}
						title={tr('Editing Layer Mask — click to return to layer pixels')}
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
							<span>{tr('Hide')}</span>
						</button>
						<button
							type="button"
							aria-pressed={maskBrushColor.toLowerCase() === '#ffffff'}
							onClick={() => setBrush({ maskColor: '#ffffff', maskSecondaryColor: '#000000' })}
							title={t('maskRevealInk')}
							className="ds-segmented-btn flex items-center gap-1 px-1.5 text-[10.5px]"
						>
							<span className="border-border-strong inline-block h-2.5 w-2.5 rounded-sm border bg-white" />
							<span>{tr('Reveal')}</span>
						</button>
					</div>
				</>
			)}

			{/* Active Preset Pill + Dirty Dot + 1-Click Reset */}
			<div className="flex items-center gap-0.5">
				<button
					type="button"
					onClick={() => activateDockPanel('brushes', { expandIfIcons: true, unhideColumn: true })}
					title={tr('Open Brushes Library')}
					className={`bg-well border-border-subtle hover:border-border-strong flex h-[22px] items-center gap-1.5 rounded border px-2 text-[11px] font-medium whitespace-nowrap ${
						isOilBrush || isWatercolorBrush ? 'max-w-[112px]' : 'max-w-[140px]'
					}`}
				>
					<span className="truncate">
						{activeDraft.builtIn ? tr(activeDraft.name) : activeDraft.name}
					</span>
					{isDirty && (
						<span
							className="bg-accent inline-block h-1.5 w-1.5 shrink-0 rounded-full"
							title={tr('Modified from saved preset')}
						/>
					)}
				</button>
				{isDirty && (
					<button
						type="button"
						onClick={handleResetPreset}
						title={tr('Reset tweaks to saved preset')}
						aria-label={tr('Reset brush preset')}
						className="text-ink-muted hover:text-ink hover:bg-hover flex h-[22px] w-[22px] items-center justify-center rounded"
					>
						<RotateCcw className="h-3 w-3" aria-hidden="true" />
					</button>
				)}
			</div>

			{/* Same-Brush Eraser Indicator */}
			{(quickEraseHeld || (activeTool === 'eraser' && sameBrushEraser)) && (
				<span
					title={tr('Same-Brush Eraser preserves tip, grain & dynamics (hold ~ while painting)')}
					className="bg-accent-soft text-accent rounded border border-transparent px-1.5 py-0.5 text-[9.5px] font-semibold tracking-wide whitespace-nowrap uppercase"
				>
					{quickEraseHeld ? tr('Erase (~)') : tr('Same Brush')}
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
				title={tr('Size ([ / ] or Alt+Right-Drag horizontal)')}
				onChange={(v) => {
					setBrush({ size: v })
					updateDraft((c) => ({ ...c, tip: { ...c.tip, size: v } }))
				}}
				className="flex items-center gap-1 pr-0.5 text-[11px]"
				labelClassName="text-ink-muted shrink-0"
				trackClassName={isOilBrush ? 'w-11' : 'w-14'}
				readoutClassName="font-mono-num w-9 shrink-0 text-right"
			/>
			<StudioSlider
				label="Op"
				value={brushOpacity}
				defaultValue={activeDraft.opacity}
				min={0.01}
				max={1}
				step={0.01}
				displayScale={100}
				decimals={0}
				unit="%"
				title={tr('Opacity')}
				onChange={(v) => {
					setBrush({ opacity: v })
					updateDraft((c) => ({ ...c, opacity: v }))
				}}
				className="flex items-center gap-1 pr-0.5 text-[11px]"
				labelClassName="text-ink-muted shrink-0"
				trackClassName={isOilBrush ? 'w-7' : 'w-9'}
				readoutClassName="font-mono-num w-8 shrink-0 text-right"
			/>
			<StudioSlider
				label="Fl"
				value={brushFlow}
				defaultValue={activeDraft.flow}
				min={0.05}
				max={1}
				step={0.01}
				displayScale={100}
				decimals={0}
				unit="%"
				title={tr('Flow')}
				onChange={(v) => {
					setBrush({ flow: v })
					updateDraft((c) => ({ ...c, flow: v }))
				}}
				className="flex items-center gap-1 pr-0.5 text-[11px]"
				labelClassName="text-ink-muted shrink-0"
				trackClassName={isOilBrush ? 'w-7' : 'w-9'}
				readoutClassName="font-mono-num w-8 shrink-0 text-right"
			/>
			{!isWatercolorBrush && !isOilBrush && (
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
					className="flex items-center gap-1 pr-0.5 text-[11px]"
					labelClassName="text-ink-muted shrink-0"
					trackClassName="w-9"
					readoutClassName="font-mono-num w-8 shrink-0 text-right"
				/>
			)}
			{isWatercolorBrush ? (
				<>
					<StudioSlider
						label="Water"
						value={wc.waterAmount}
						defaultValue={0.72}
						min={0}
						max={1}
						step={0.01}
						displayScale={100}
						decimals={0}
						unit="%"
						title={tr('Watercolor Water Load')}
						onChange={(v) =>
							updateDraft((c) => ({
								...c,
								watercolor: { ...DEFAULT_BRUSH_WATERCOLOR, ...(c.watercolor ?? {}), waterAmount: v }
							}))
						}
						className="flex items-center gap-1 pr-0.5 text-[11px]"
						labelClassName="text-ink-muted shrink-0"
						trackClassName="w-9"
						readoutClassName="font-mono-num w-8 shrink-0 text-right"
					/>
					<StudioSlider
						label="Pool"
						value={wc.edgePooling}
						defaultValue={0.74}
						min={0}
						max={1}
						step={0.01}
						displayScale={100}
						decimals={0}
						unit="%"
						title={tr('Capillary Edge Pooling & Terminal Bead')}
						onChange={(v) =>
							updateDraft((c) => ({
								...c,
								watercolor: { ...DEFAULT_BRUSH_WATERCOLOR, ...(c.watercolor ?? {}), edgePooling: v }
							}))
						}
						className="flex items-center gap-1 pr-0.5 text-[11px]"
						labelClassName="text-ink-muted shrink-0"
						trackClassName="w-9"
						readoutClassName="font-mono-num w-8 shrink-0 text-right"
					/>
					<StudioSlider
						label="Bleed"
						value={wc.liveDiffusion}
						defaultValue={0.32}
						min={0}
						max={1}
						step={0.01}
						displayScale={100}
						decimals={0}
						unit="%"
						title={tr('Live Wet-Paper Diffusion (0% = instant dry-on-lift)')}
						onChange={(v) =>
							updateDraft((c) => ({
								...c,
								watercolor: {
									...DEFAULT_BRUSH_WATERCOLOR,
									...(c.watercolor ?? {}),
									liveDiffusion: v
								}
							}))
						}
						className="flex items-center gap-1 pr-0.5 text-[11px]"
						labelClassName="text-ink-muted shrink-0"
						trackClassName="w-9"
						readoutClassName="font-mono-num w-8 shrink-0 text-right"
					/>
					{wetStatus.active ? (
						<div className="bg-well border-border-subtle flex h-[22px] items-center gap-1 rounded border px-1.5 text-[10px]">
							<Droplets className="text-accent h-3 w-3 shrink-0" aria-hidden="true" />
							<span className="font-mono-num text-ink">{wetStatus.wetnessPct}%</span>
							<button
								type="button"
								onClick={() => {
									dryActiveWetPaperNow()
									showToast('Dried wet watercolor layer', 'info')
								}}
								title={tr('Dry wet paper now (Shift+D)')}
								className="bg-accent-soft text-accent-ink rounded px-1.5 py-0.5 font-semibold hover:opacity-90"
							>
								{tr('Dry')}
							</button>
							<button
								type="button"
								aria-pressed={wetStatus.keepWet}
								onClick={() => setViewportWetPaperKeepWet(!wetStatus.keepWet)}
								title={tr('Keep paper wet indefinitely')}
								className={`rounded px-1 py-0.5 ${
									wetStatus.keepWet
										? 'bg-accent-soft text-accent-ink font-semibold'
										: 'text-ink-muted hover:text-ink'
								}`}
							>
								{tr('Lock')}
							</button>
							<button
								type="button"
								aria-pressed={wetStatus.showWaterSheen}
								onClick={() => setViewportWetPaperShowSheen(!wetStatus.showWaterSheen)}
								title={
									wetStatus.showWaterSheen
										? tr('Hide live wet-paper water sheen preview')
										: tr('Show live wet-paper water sheen preview')
								}
								aria-label={
									wetStatus.showWaterSheen ? tr('Hide wet-paper sheen') : tr('Show wet-paper sheen')
								}
								className={`rounded p-0.5 ${
									wetStatus.showWaterSheen
										? 'text-accent hover:opacity-85'
										: 'text-ink-muted hover:text-ink'
								}`}
							>
								{wetStatus.showWaterSheen ? (
									<Eye className="h-2.5 w-2.5" aria-hidden="true" />
								) : (
									<EyeOff className="h-2.5 w-2.5" aria-hidden="true" />
								)}
							</button>
							<button
								type="button"
								aria-pressed={wetStatus.paused}
								onClick={() => setViewportWetPaperPaused(!wetStatus.paused)}
								title={wetStatus.paused ? tr('Resume wet flow') : tr('Pause wet flow')}
								aria-label={wetStatus.paused ? tr('Resume wet flow') : tr('Pause wet flow')}
								className="text-ink-muted hover:text-ink p-0.5"
							>
								{wetStatus.paused ? (
									<Play className="h-2.5 w-2.5" aria-hidden="true" />
								) : (
									<Pause className="h-2.5 w-2.5" aria-hidden="true" />
								)}
							</button>
						</div>
					) : (
						<button
							type="button"
							onClick={() => {
								if (selectedLayer) {
									reWetActiveLayerPaper(selectedLayer.id, 0.45, docPaper)
									showToast('Misted active layer paper', 'info')
								}
							}}
							title={tr('Re-Wet active layer paper for wet-on-wet blooms')}
							className="border-border-subtle bg-panel hover:bg-hover flex h-[22px] items-center gap-1 rounded border px-1.5 text-[10px] font-medium whitespace-nowrap"
						>
							<Droplets className="text-accent h-3 w-3" aria-hidden="true" />
							<span>{tr('Re-Wet')}</span>
						</button>
					)}
				</>
			) : isOilBrush ? (
				<>
					<div className="ds-segmented" role="group" aria-label={tr('Oil medium')}>
						{(['lean', 'alla-prima', 'impasto'] as const).map((mid) => {
							const spec = OIL_MEDIUM_PRESETS[mid]
							return (
								<button
									key={mid}
									type="button"
									aria-pressed={activeOilMedium === mid}
									title={tr(spec.title)}
									onClick={() => applyOilMedium(mid)}
									className="ds-segmented-btn px-1.5 text-[10px]"
								>
									{tr(spec.short)}
								</button>
							)
						})}
					</div>
					<StudioSlider
						label="Load"
						value={activeDraft.wet.smudgeOnly ? 0 : activeDraft.wet.load}
						defaultValue={0.82}
						min={0}
						max={1}
						step={0.01}
						displayScale={100}
						decimals={0}
						unit="%"
						title={tr(
							'Paint Load (0% = Pure Smudge, 100% = Infinite Load, <100% = Natural Dry-Brush Tail)'
						)}
						onChange={(v) =>
							updateDraft((c) => ({
								...c,
								wet: {
									...c.wet,
									enabled: true,
									load: v,
									smudgeOnly: v <= 0.005
								}
							}))
						}
						className="flex items-center gap-1 pr-0.5 text-[11px]"
						labelClassName="text-ink-muted shrink-0"
						trackClassName="w-7"
						readoutClassName="font-mono-num w-8 shrink-0 text-right"
					/>
					<StudioSlider
						label="Blend"
						value={activeDraft.wet.wetness}
						defaultValue={0.48}
						min={0}
						max={1}
						step={0.01}
						displayScale={100}
						decimals={0}
						unit="%"
						title={tr(
							'Oil Blendiness (0% = Stiff Opaque Paint, 100% = Slick Wet-into-Wet Multi-Bristle Mixing)'
						)}
						onChange={(v) =>
							updateDraft((c) => ({
								...c,
								wet: {
									...c.wet,
									enabled: true,
									wetness: v,
									mix: Math.max(0.18, Math.min(0.92, 0.9 - v * 0.62))
								}
							}))
						}
						className="flex items-center gap-1 pr-0.5 text-[11px]"
						labelClassName="text-ink-muted shrink-0"
						trackClassName="w-7"
						readoutClassName="font-mono-num w-8 shrink-0 text-right"
					/>
					<StudioSlider
						label="Body"
						value={oilBodyVal}
						defaultValue={0.42}
						min={0}
						max={1}
						step={0.01}
						displayScale={100}
						decimals={0}
						unit="%"
						title={tr(
							'Oil Body / 3D Impasto Thickness (0% = Thin Fast Wash, 100% = Thick Sculpted Ridges)'
						)}
						onChange={(v) =>
							updateDraft((c) => ({
								...c,
								impasto: {
									...c.impasto,
									enabled: v > 0.03,
									depth: v
								}
							}))
						}
						className="flex items-center gap-1 pr-0.5 text-[11px]"
						labelClassName="text-ink-muted shrink-0"
						trackClassName="w-7"
						readoutClassName="font-mono-num w-8 shrink-0 text-right"
					/>
					<button
						type="button"
						aria-pressed={!activeDraft.wet.cleanBetweenStrokes}
						onClick={() =>
							updateDraft((c) => ({
								...c,
								wet: {
									...c.wet,
									enabled: true,
									cleanBetweenStrokes: !c.wet.cleanBetweenStrokes
								}
							}))
						}
						title={
							activeDraft.wet.cleanBetweenStrokes
								? tr(
										'Clean Bristle: fresh color each stroke (click to carry picked-up colors across strokes)'
									)
								: tr(
										'Dirty Bristle: carries multi-color picked-up oil across strokes (click to clean between strokes)'
									)
						}
						className={`border-border-subtle flex h-[22px] items-center rounded border px-1.5 text-[10px] font-medium whitespace-nowrap ${
							!activeDraft.wet.cleanBetweenStrokes
								? 'bg-accent-soft text-accent-ink border-transparent font-semibold'
								: 'bg-well text-ink-muted hover:text-ink'
						}`}
					>
						<span>{activeDraft.wet.cleanBetweenStrokes ? tr('Clean') : tr('Dirty')}</span>
					</button>
				</>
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
					title={tr('Hardness ({ / } or Alt+Right-Drag vertical)')}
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

			{/* Quick Wacom / Stylus Feel Pill (opens floating Brush Studio directly on Stylus Curve) */}
			{!isMaskContext && (
				<button
					type="button"
					onClick={() => setBrushStudioOpen(true, 'calibration')}
					title={tr('Wacom / Stylus Pressure Curve & Auto-Calibrator')}
					className="border-border-subtle bg-well hover:bg-hover text-ink-muted hover:text-ink flex h-[22px] items-center rounded border px-1.5 text-[10px] font-medium whitespace-nowrap"
				>
					<span>
						{!isOilBrush && !isWatercolorBrush
							? `${tr('Pen')}: ${tr(feelShortLabel)}`
							: tr(feelShortLabel)}
					</span>
				</button>
			)}

			{/* Open Floating Brush Studio */}
			<button
				type="button"
				onClick={() => setBrushStudioOpen(true, isWatercolorBrush ? 'watercolor' : undefined)}
				title={tr(
					'Open Floating Brush Studio (Watercolor Fluid, Dual Tip, Grain, Dynamics, Wet Mix, 3D Impasto, Stylus Curve)'
				)}
				className="border-border-subtle bg-panel hover:bg-hover flex h-[22px] items-center gap-1 rounded border px-2 text-[10.5px] font-medium whitespace-nowrap"
			>
				<SlidersHorizontal className="text-accent h-3 w-3" aria-hidden="true" />
				<span>{tr('Studio')}</span>
			</button>

			{/* Progressive Disclosure: Symmetry, Seamless Wrap, Eraser Mode, Mask & Layer Actions */}
			<OptionsMorePopover
				label={t('optMore')}
				title={tr('Hardness, Same-Brush Eraser, Symmetry, Wrap & Layer Actions')}
				activeCount={secondaryActiveCount}
			>
				{!isMaskContext && (
					<div className="space-y-2 text-[11px]">
						<label className="flex items-center justify-between gap-2">
							<span className="text-ink-muted">{tr('Same-Brush Eraser (E)')}</span>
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
							<span className="text-ink-muted">{tr('Spectral Pigment Mix')}</span>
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
							<span className="text-ink-muted">{tr('3D Impasto Height')}</span>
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
						{!isMaskContext && (
							<div className="flex items-center justify-between gap-2">
								<span className="text-ink-muted">{tr('Paper Stock')}</span>
								<select
									id="options-doc-paper"
									name="optionsDocPaper"
									value={docPaper.id}
									onChange={(e) =>
										setDocumentPaperSubstrate({ id: e.target.value as PaperSubstrateId })
									}
									className="bg-surface border-border-subtle text-ink h-6 rounded border px-1.5 text-[10.5px]"
								>
									{PAPER_SUBSTRATE_LIST.map((p) => (
										<option key={p.id} value={p.id}>
											{tr(p.label)}
										</option>
									))}
								</select>
							</div>
						)}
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
								<span className="text-ink-muted">{tr('Mask Ink')}</span>
								<div className="flex items-center gap-1">
									<input
										id="options-mask-fg-ink"
										name="maskFgInk"
										type="color"
										aria-label={tr('Mask grayscale ink')}
										value={maskBrushColor}
										onChange={(e) => setBrush({ maskColor: e.target.value })}
										className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
									/>
									<button
										type="button"
										onClick={swapBrushColors}
										title={tr('Swap Hide / Reveal mask ink (X)')}
										aria-label={tr('Swap mask inks')}
										className="hover:bg-hover text-ink-muted rounded p-0.5"
									>
										<ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
									</button>
									<input
										id="options-mask-bg-ink"
										name="maskBgInk"
										type="color"
										aria-label={tr('Secondary mask ink')}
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
										{tr('Rubylith (Q)')}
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
										{tr('Solo B&W')}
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
								<option value="none">{tr('Off')}</option>
								<option value="vertical">{tr('Vert')}</option>
								<option value="horizontal">{tr('Horiz')}</option>
								<option value="quad">{tr('Quad')}</option>
								<option value="radial-6">{tr('6-Fold')}</option>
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
									<option value="off">{tr('Off')}</option>
									<option value="grid">{tr('Grid')}</option>
									<option value="brick-row">{tr('Half-Brick')}</option>
									<option value="brick-col">{tr('Half-Drop')}</option>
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
									onClick={() => addBlankPaintLayer()}
									className="border-border-subtle bg-panel hover:bg-hover h-6 flex-1 rounded border px-2 text-[10.5px] whitespace-nowrap"
								>
									{t('newPaintLayer')}
								</button>
								<button
									type="button"
									onClick={addAiGuideLayer}
									title={tr(
										'Add non-exporting AI Guide sketch layer (automatically sent to NB3 and hidden from exports)'
									)}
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
