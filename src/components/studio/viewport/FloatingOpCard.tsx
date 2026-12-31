// Fusion 360-Style Floating Operation Parameter Card
// ----------------------------------------------------
// Description: Compact, draggable floating card on the viewport that blooms open with live
// parameters for the active tool, parametric shape, layer modifier, 3D light, or history tile.

import { GripHorizontal, PanelRight, RefreshCw, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BRUSH_SLIDER_CURVE, computeAdaptiveBrushMax } from '../../../lib/brushGeometry'
import { DEFAULT_ADJUSTMENTS, DEFAULT_POST_FX } from '../../../lib/demoProjects'
import { useT, useTr } from '../../../lib/i18n'
import { buildStarterProceduralSwatches } from '../../../lib/patternLibrary'
import { estimateRequestCost, formatUsd } from '../../../lib/pricing'
import { getProceduralGenerator } from '../../../lib/proceduralSvg'
import type {
	ActiveOpCardKind,
	BrushPresetId,
	InspectorTab,
	Layer,
	LayerModuleId,
	StudioDocument,
	SymmetryMode,
	VectorShapeKind
} from '../../../lib/types'
import { useStudioStore } from '../../../store/studioStore'
import { ColorWheelControl } from '../ColorWheelControl'
import { FilterStackControls } from '../inspector/FilterStackControls'
import { GradientControls } from '../inspector/GradientControls'
import { LayerFxControls } from '../inspector/LayerFxControls'
import { RawDevelopControls } from '../inspector/RawDevelopControls'
import { PatternControls } from '../PatternControls'
import { ProceduralControls } from '../ProceduralControls'
import { StudioSlider } from '../StudioSlider'
import { getActiveCompositor } from '../Viewport'

export interface FloatingOpCardProps {
	activeDoc: StudioDocument
	selectedLayer: Layer | undefined
	containerWidth: number
	containerHeight: number
}

const safeHexColor = (val: string | undefined, fallback: string): string =>
	val && /^#[0-9a-f]{6}$/i.test(val.trim()) ? val.trim() : fallback

const CARD_TITLES: Record<ActiveOpCardKind, string> = {
	raw: 'RAW Develop',
	shape: 'Vector Shape',
	procedural: 'Procedural Vector',
	pattern: 'Pattern Fill',
	gradient: 'Gradient Fill',
	effects: 'Layer FX',
	filters: 'Live Filters',
	text: 'Live Text',
	paint: 'Paint Brush',
	tone: 'Tone & Exposure',
	darkroom: 'Darkroom HDR',
	wheels: '3-Way Wheels',
	'print-fx': 'Print & Film FX',
	mask: 'Layer Mask',
	light: '3D Light',
	relight: '3D Relighting',
	perception: '3D & PBR Maps',
	'ai-op': 'AI Operation'
}

export function FloatingOpCard({
	activeDoc,
	selectedLayer,
	containerWidth,
	containerHeight
}: FloatingOpCardProps) {
	const tr = useTr()
	const t = useT()
	const activeOpCard = useStudioStore((s) => s.activeOpCard)
	const selectedLightId = useStudioStore((s) => s.selectedLightId)
	const aiAction = useStudioStore((s) => s.aiAction)
	const settings = useStudioStore((s) => s.settings)
	const brushSize = useStudioStore((s) => s.brushSize)
	const brushHardness = useStudioStore((s) => s.brushHardness)
	const brushOpacity = useStudioStore((s) => s.brushOpacity)
	const brushFlow = useStudioStore((s) => s.brushFlow)
	const brushSmoothing = useStudioStore((s) => s.brushSmoothing)
	const brushColor = useStudioStore((s) => s.brushColor)
	const brushPreset = useStudioStore((s) => s.brushPreset)
	const symmetryMode = useStudioStore((s) => s.symmetryMode)
	const shapeKind = useStudioStore((s) => s.shapeKind)
	const shapeFill = useStudioStore((s) => s.shapeFill)
	const shapeFill2 = useStudioStore((s) => s.shapeFill2)
	const shapeUseGradient = useStudioStore((s) => s.shapeUseGradient)
	const shapeStroke = useStudioStore((s) => s.shapeStroke)
	const shapeStrokeWidth = useStudioStore((s) => s.shapeStrokeWidth)

	const setActiveOpCard = useStudioStore((s) => s.setActiveOpCard)
	const setRightPanelOpen = useStudioStore((s) => s.setRightPanelOpen)
	const setInspectorTab = useStudioStore((s) => s.setInspectorTab)
	const setFocusedLayerModule = useStudioStore((s) => s.setFocusedLayerModule)
	const setBrush = useStudioStore((s) => s.setBrush)
	const addBlankPaintLayer = useStudioStore((s) => s.addBlankPaintLayer)
	const setShapeOptions = useStudioStore((s) => s.setShapeOptions)
	const updateVectorShapeSpec = useStudioStore((s) => s.updateVectorShapeSpec)
	const updateProceduralLayerSpec = useStudioStore((s) => s.updateProceduralLayerSpec)
	const updatePatternLayerSpec = useStudioStore((s) => s.updatePatternLayerSpec)
	const generateProceduralRelightMaps = useStudioStore((s) => s.generateProceduralRelightMaps)
	const customPatterns = useStudioStore((s) => s.customPatterns)
	const updateTextStyle = useStudioStore((s) => s.updateTextStyle)
	const updateLayerAdjustments = useStudioStore((s) => s.updateLayerAdjustments)
	const updatePostFx = useStudioStore((s) => s.updatePostFx)
	const resetPostFx = useStudioStore((s) => s.resetPostFx)
	const updateLayer = useStudioStore((s) => s.updateLayer)
	const invertLayerMask = useStudioStore((s) => s.invertLayerMask)
	const clearLayerMask = useStudioStore((s) => s.clearLayerMask)
	const toggleLayerMaskDisabled = useStudioStore((s) => s.toggleLayerMaskDisabled)
	const applyLayerMask = useStudioStore((s) => s.applyLayerMask)
	const updateLight = useStudioStore((s) => s.updateLight)
	const updateRelight = useStudioStore((s) => s.updateRelight)
	const applyLightingPreset = useStudioStore((s) => s.applyLightingPreset)
	const toggleInspectChannel = useStudioStore((s) => s.toggleInspectChannel)
	const generatePbrMap = useStudioStore((s) => s.generatePbrMap)
	const generateFullPbrPack = useStudioStore((s) => s.generateFullPbrPack)
	const runRelightPolish = useStudioStore((s) => s.runRelightPolish)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const commitHistory = useStudioStore((s) => s.commitHistory)

	const [offset, setOffset] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 })
	const starterSwatches = useMemo(() => buildStarterProceduralSwatches(), [])
	const allSwatches = useMemo(
		() => [...customPatterns, ...starterSwatches],
		[customPatterns, starterSwatches]
	)
	const dragOriginRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)
	const colorRafRef = useRef<number | null>(null)
	const pendingColorFnRef = useRef<(() => void) | null>(null)

	const scheduleColorUpdate = (fn: () => void) => {
		pendingColorFnRef.current = fn
		if (colorRafRef.current !== null) return
		colorRafRef.current = window.requestAnimationFrame(() => {
			colorRafRef.current = null
			const run = pendingColorFnRef.current
			pendingColorFnRef.current = null
			run?.()
		})
	}

	useEffect(() => {
		return () => {
			if (colorRafRef.current !== null) window.cancelAnimationFrame(colorRafRef.current)
		}
	}, [])

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape' && useStudioStore.getState().activeOpCard) {
				setActiveOpCard(null)
			}
		}
		window.addEventListener('keydown', onKey)
		return () => window.removeEventListener('keydown', onKey)
	}, [setActiveOpCard])

	useEffect(() => {
		if (
			activeOpCard === 'shape' &&
			selectedLayer &&
			!selectedLayer.shapeSpec &&
			!selectedLayer.vectorScene
		) {
			setActiveOpCard(null)
		}
	}, [
		activeOpCard,
		selectedLayer,
		selectedLayer?.id,
		selectedLayer?.shapeSpec,
		selectedLayer?.vectorScene,
		setActiveOpCard
	])

	if (!activeOpCard) return null

	const dockToPanel = () => {
		const tab: InspectorTab =
			activeOpCard === 'light' || activeOpCard === 'relight'
				? 'relight'
				: activeOpCard === 'ai-op'
					? 'ai'
					: 'layer'
		setRightPanelOpen(true)
		setInspectorTab(tab)
		if (
			activeOpCard === 'raw' ||
			activeOpCard === 'shape' ||
			activeOpCard === 'procedural' ||
			activeOpCard === 'pattern' ||
			activeOpCard === 'text' ||
			activeOpCard === 'tone' ||
			activeOpCard === 'darkroom' ||
			activeOpCard === 'wheels' ||
			activeOpCard === 'print-fx' ||
			activeOpCard === 'mask' ||
			activeOpCard === 'perception'
		) {
			setFocusedLayerModule(activeOpCard as LayerModuleId)
		}
		setActiveOpCard(null)
	}

	const clampX = Math.max(-(containerWidth - 304), Math.min(8, offset.dx))
	const clampY = Math.max(-24, Math.min(Math.max(40, containerHeight - 240), offset.dy))

	const activeLight =
		activeDoc.relight.lights.find((l) => l.id === selectedLightId) ?? activeDoc.relight.lights[0]

	const aiCost = formatUsd(
		estimateRequestCost({
			resolution: settings.defaultResolution,
			layerCount: aiAction === 'explode' ? 3 : 1,
			effort: settings.defaultEffort,
			webSearch: false,
			promptChars: 160
		})
	)

	return (
		<div
			style={{ transform: `translate(${clampX}px, ${clampY}px)` }}
			className="floating-panel absolute top-10 right-3 z-30 flex w-72 flex-col overflow-hidden text-[11px] shadow-lg"
		>
			{/* Draggable Header */}
			<div
				onPointerDown={(e) => {
					if ((e.target as HTMLElement).closest('button, input, select, a')) return
					e.currentTarget.setPointerCapture(e.pointerId)
					dragOriginRef.current = {
						sx: e.clientX,
						sy: e.clientY,
						ox: offset.dx,
						oy: offset.dy
					}
				}}
				onPointerMove={(e) => {
					if (!dragOriginRef.current) return
					setOffset({
						dx: dragOriginRef.current.ox + (e.clientX - dragOriginRef.current.sx),
						dy: dragOriginRef.current.oy + (e.clientY - dragOriginRef.current.sy)
					})
				}}
				onPointerUp={() => {
					dragOriginRef.current = null
				}}
				onPointerCancel={() => {
					dragOriginRef.current = null
				}}
				className="ds-glass-header border-border-subtle flex cursor-grab items-center justify-between border-b px-2.5 py-1.5 active:cursor-grabbing"
			>
				<div className="flex items-center gap-1.5">
					<GripHorizontal className="text-ink-faint h-3.5 w-3.5" aria-hidden="true" />
					<span className="text-ink font-semibold">{CARD_TITLES[activeOpCard]}</span>
				</div>
				<div className="flex items-center gap-1" onPointerDown={(e) => e.stopPropagation()}>
					<button
						type="button"
						title={t('openInPanel')}
						aria-label={t('openInPanel')}
						onClick={dockToPanel}
						className="text-ink-muted hover:bg-hover hover:text-ink rounded p-0.5"
					>
						<PanelRight className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
					<button
						type="button"
						aria-label={tr('Close parameter card')}
						title={tr('Close (Esc)')}
						onClick={() => setActiveOpCard(null)}
						className="text-ink-muted hover:bg-hover hover:text-ink rounded p-0.5"
					>
						<X className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
				</div>
			</div>

			{/* Card Body */}
			<div className="max-h-[60vh] min-w-0 space-y-2 overflow-x-hidden overflow-y-auto p-2.5">
				{activeOpCard === 'raw' && selectedLayer?.rawSpec && (
					<RawDevelopControls layer={selectedLayer} />
				)}
				{activeOpCard === 'shape' &&
					(() => {
						const spec = selectedLayer?.shapeSpec
						const curKind = spec?.kind ?? shapeKind
						const curFill = spec?.fillColor ?? shapeFill
						const curFill2 = spec?.fillColor2 ?? shapeFill2
						const curGrad = spec?.useGradient ?? shapeUseGradient
						const curStroke = spec?.strokeColor ?? shapeStroke
						const curStrokeW = spec?.strokeWidth ?? shapeStrokeWidth

						const updateShape = (
							patch: Partial<{
								kind: VectorShapeKind
								fillColor: string
								fillColor2: string
								useGradient: boolean
								strokeColor: string
								strokeWidth: number
								cornerRadius: number
								sides: number
							}>,
							commit = true
						) => {
							setShapeOptions({
								...(patch.kind ? { kind: patch.kind } : {}),
								...(patch.fillColor ? { fill: patch.fillColor } : {}),
								...(patch.fillColor2 ? { fill2: patch.fillColor2 } : {}),
								...(patch.useGradient !== undefined ? { useGradient: patch.useGradient } : {}),
								...(patch.strokeColor ? { stroke: patch.strokeColor } : {}),
								...(patch.strokeWidth !== undefined ? { strokeWidth: patch.strokeWidth } : {})
							})
							if (selectedLayer?.shapeSpec) {
								const cleanPatch =
									selectedLayer.shapeSpec.kind === 'path' && 'kind' in patch
										? (({ kind: _ignored, ...rest }) => rest)(patch)
										: patch
								if (Object.keys(cleanPatch).length > 0) {
									updateVectorShapeSpec(selectedLayer.id, cleanPatch, commit)
								}
							}
						}

						return (
							<div className="space-y-1.5">
								<label className="flex items-center justify-between gap-2">
									<span className="text-ink-muted">{t('shapeKind')}</span>
									<select
										value={curKind === 'path' ? shapeKind : curKind}
										onChange={(e) => updateShape({ kind: e.target.value as VectorShapeKind })}
										className="bg-surface border-border-subtle rounded border px-1.5 py-0.5 text-[11px]"
									>
										<option value="rect">{tr('Rectangle')}</option>
										<option value="rounded-rect">{tr('Rounded Rect')}</option>
										<option value="ellipse">{tr('Ellipse')}</option>
										<option value="polygon">{tr('Polygon')}</option>
										<option value="star">{tr('Star')}</option>
										<option value="line">{tr('Line')}</option>
										<option value="arrow">{tr('Arrow')}</option>
									</select>
								</label>
								{spec && curKind === 'rounded-rect' && (
									<StudioSlider
										label={t('shapeCornerRadius')}
										value={spec.cornerRadius ?? 24}
										defaultValue={24}
										min={0}
										max={120}
										step={1}
										decimals={0}
										unit="px"
										onChange={(v) => updateShape({ cornerRadius: v }, false)}
										onCommit={() => commitHistory('Edit Shape', 'layer')}
										labelClassName="text-ink-muted w-14 truncate"
										readoutClassName="font-mono-num w-9 text-right"
									/>
								)}
								{spec && (curKind === 'polygon' || curKind === 'star') && (
									<StudioSlider
										label={t('shapeSides')}
										value={spec.sides ?? (curKind === 'star' ? 5 : 6)}
										defaultValue={curKind === 'star' ? 5 : 6}
										min={3}
										max={12}
										step={1}
										decimals={0}
										onChange={(v) => updateShape({ sides: v })}
										labelClassName="text-ink-muted w-20 truncate"
										readoutClassName="font-mono-num w-6 text-right"
									/>
								)}
								<div className="grid grid-cols-2 gap-1.5">
									<label className="flex items-center justify-between">
										<span className="text-ink-muted">{t('shapeFill')}</span>
										<input
											type="color"
											value={safeHexColor(curFill, '#c4681e')}
											onChange={(e) => {
												const val = e.target.value
												scheduleColorUpdate(() => updateShape({ fillColor: val }, false))
											}}
											onBlur={() => {
												if (selectedLayer?.shapeSpec) commitHistory('Edit Shape', 'layer')
											}}
											className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
										/>
									</label>
									<label className="flex items-center justify-between">
										<span className="text-ink-muted">{t('shapeStroke')}</span>
										<input
											type="color"
											value={safeHexColor(curStroke, '#201815')}
											onChange={(e) => {
												const val = e.target.value
												scheduleColorUpdate(() => updateShape({ strokeColor: val }, false))
											}}
											onBlur={() => {
												if (selectedLayer?.shapeSpec) commitHistory('Edit Shape', 'layer')
											}}
											className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
										/>
									</label>
								</div>
								<div className="flex items-center justify-between">
									<label className="flex items-center gap-1.5">
										<input
											type="checkbox"
											checked={curGrad}
											onChange={(e) => updateShape({ useGradient: e.target.checked })}
										/>
										<span className="text-ink-muted">{t('shapeGradient')}</span>
									</label>
									{curGrad && (
										<input
											type="color"
											value={safeHexColor(curFill2, '#e58e45')}
											onChange={(e) => {
												const val = e.target.value
												scheduleColorUpdate(() => updateShape({ fillColor2: val }, false))
											}}
											onBlur={() => {
												if (selectedLayer?.shapeSpec) commitHistory('Edit Shape', 'layer')
											}}
											className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
										/>
									)}
								</div>
								<StudioSlider
									label={t('shapeStroke')}
									value={curStrokeW}
									defaultValue={2}
									min={0}
									max={24}
									step={1}
									decimals={0}
									unit="px"
									onChange={(v) => updateShape({ strokeWidth: v }, false)}
									onCommit={() => commitHistory('Edit Shape', 'layer')}
									labelClassName="text-ink-muted w-14 truncate"
									readoutClassName="font-mono-num w-8 text-right"
								/>
							</div>
						)
					})()}

				{activeOpCard === 'gradient' && selectedLayer?.gradientSpec && (
					<GradientControls layer={selectedLayer} />
				)}

				{activeOpCard === 'effects' && selectedLayer && <LayerFxControls layer={selectedLayer} />}

				{activeOpCard === 'filters' && selectedLayer && (
					<FilterStackControls layer={selectedLayer} compact />
				)}

				{activeOpCard === 'paint' && (
					<div className="space-y-1.5">
						<div className="flex items-center justify-between gap-2">
							<input
								type="color"
								aria-label={t('brushColor')}
								value={brushColor}
								onChange={(e) => setBrush({ color: e.target.value })}
								className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
							/>
							<select
								value={brushPreset}
								onChange={(e) => setBrush({ preset: e.target.value as BrushPresetId })}
								className="bg-surface border-border-subtle flex-1 rounded border px-1.5 py-0.5 text-[11px]"
							>
								<option value="round">{tr('Round')}</option>
								<option value="calligraphy">{tr('Calligraphy')}</option>
								<option value="bristle">{tr('Bristle')}</option>
								<option value="spray">{tr('Spray')}</option>
								<option value="charcoal">{tr('Charcoal')}</option>
							</select>
						</div>
						<StudioSlider
							label={t('brushSize')}
							value={brushSize}
							defaultValue={42}
							min={1}
							max={computeAdaptiveBrushMax(activeDoc.width, activeDoc.height)}
							step={1}
							curve={BRUSH_SLIDER_CURVE}
							decimals={0}
							unit="px"
							onChange={(v) => setBrush({ size: v })}
							labelClassName="text-ink-muted w-14 truncate"
							readoutClassName="font-mono-num w-11 text-right"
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
							onChange={(v) => setBrush({ hardness: v })}
							labelClassName="text-ink-muted w-14 truncate"
							readoutClassName="font-mono-num w-11 text-right"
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
							labelClassName="text-ink-muted w-14 truncate"
							readoutClassName="font-mono-num w-11 text-right"
						/>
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
							labelClassName="text-ink-muted w-14 truncate"
							readoutClassName="font-mono-num w-11 text-right"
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
							labelClassName="text-ink-muted w-14 truncate"
							readoutClassName="font-mono-num w-11 text-right"
						/>
						<label className="flex items-center justify-between gap-2">
							<span className="text-ink-muted">{t('symmetryLabel')}</span>
							<select
								value={symmetryMode}
								onChange={(e) => setBrush({ symmetry: e.target.value as SymmetryMode })}
								className="bg-surface border-border-subtle rounded border px-1.5 py-0.5 text-[11px]"
							>
								<option value="none">{tr('Off')}</option>
								<option value="vertical">{tr('Vertical')}</option>
								<option value="horizontal">{tr('Horizontal')}</option>
								<option value="quad">{tr('Quad')}</option>
								<option value="radial-6">{tr('6-Fold Radial')}</option>
							</select>
						</label>
						<button
							type="button"
							onClick={() => addBlankPaintLayer()}
							className="ds-btn ds-btn-secondary w-full justify-center py-1 text-[11px]"
						>
							{t('newPaintLayer')}
						</button>
					</div>
				)}

				{activeOpCard === 'tone' && selectedLayer && (
					<div className="space-y-1.5">
						{(
							[
								['exposure', -2, 2, 0.05],
								['contrast', -0.8, 1.2, 0.05],
								['saturation', -1, 1, 0.05],
								['temperature', -1, 1, 0.05],
								['tint', -1, 1, 0.05],
								['vignette', 0, 1, 0.05]
							] as const
						).map(([key, min, max, step]) => (
							<StudioSlider
								key={key}
								label={t(key)}
								value={selectedLayer.adjustments[key]}
								defaultValue={DEFAULT_ADJUSTMENTS[key]}
								min={min}
								max={max}
								step={step}
								onChange={(v) => updateLayerAdjustments(selectedLayer.id, { [key]: v })}
								onCommit={() => commitHistory('Color Adjust', 'layer')}
								labelClassName="text-ink-muted w-16 truncate"
								readoutClassName="font-mono-num w-8 text-right"
							/>
						))}
						<button
							type="button"
							onClick={() =>
								updateLayerAdjustments(
									selectedLayer.id,
									{
										exposure: DEFAULT_ADJUSTMENTS.exposure,
										contrast: DEFAULT_ADJUSTMENTS.contrast,
										saturation: DEFAULT_ADJUSTMENTS.saturation,
										temperature: DEFAULT_ADJUSTMENTS.temperature,
										tint: DEFAULT_ADJUSTMENTS.tint,
										vignette: DEFAULT_ADJUSTMENTS.vignette
									},
									true
								)
							}
							className="ds-btn ds-btn-ghost w-full justify-center py-0.5 text-[10px]"
						>
							{t('reset')}
						</button>
					</div>
				)}

				{activeOpCard === 'darkroom' && selectedLayer && (
					<div className="space-y-1.5">
						{(
							[
								['highlights', -1, 1, 0.05],
								['shadows', -1, 1, 0.05],
								['whites', -1, 1, 0.05],
								['blacks', -1, 1, 0.05],
								['clarity', -1, 1, 0.05],
								['dehaze', -1, 1, 0.05]
							] as const
						).map(([key, min, max, step]) => (
							<StudioSlider
								key={key}
								label={t(key)}
								value={selectedLayer.adjustments[key] ?? 0}
								defaultValue={0}
								min={min}
								max={max}
								step={step}
								onChange={(v) => updateLayerAdjustments(selectedLayer.id, { [key]: v })}
								onCommit={() => commitHistory('Darkroom HDR', 'layer')}
								labelClassName="text-ink-muted w-16 truncate"
								readoutClassName="font-mono-num w-8 text-right"
							/>
						))}
					</div>
				)}

				{activeOpCard === 'wheels' && selectedLayer && (
					<div className="grid grid-cols-3 gap-1">
						<ColorWheelControl
							label={t('wheelShadows')}
							value={selectedLayer.adjustments.shadowTint ?? [0, 0]}
							onChange={(next) => updateLayerAdjustments(selectedLayer.id, { shadowTint: next })}
							onCommit={() => commitHistory('Color Wheels', 'layer')}
						/>
						<ColorWheelControl
							label={t('wheelMidtones')}
							value={selectedLayer.adjustments.midtoneTint ?? [0, 0]}
							onChange={(next) => updateLayerAdjustments(selectedLayer.id, { midtoneTint: next })}
							onCommit={() => commitHistory('Color Wheels', 'layer')}
						/>
						<ColorWheelControl
							label={t('wheelHighlights')}
							value={selectedLayer.adjustments.highlightTint ?? [0, 0]}
							onChange={(next) => updateLayerAdjustments(selectedLayer.id, { highlightTint: next })}
							onCommit={() => commitHistory('Color Wheels', 'layer')}
						/>
					</div>
				)}

				{activeOpCard === 'print-fx' && (
					<div className="space-y-1.5">
						{(
							[
								['filmGrain', 0, 1, 0.02],
								['bloom', 0, 1, 0.02],
								['chromaticAberration', 0, 1, 0.02],
								['halftone', 0, 1, 0.02],
								['halftoneScale', 4, 24, 1],
								['risograph', 0, 1, 0.02],
								['paperEmboss', 0, 1, 0.02]
							] as const
						).map(([key, min, max, step]) => {
							const curVal = (activeDoc.postFx ?? DEFAULT_POST_FX)[key]
							return (
								<StudioSlider
									key={key}
									label={t(key)}
									value={curVal}
									defaultValue={DEFAULT_POST_FX[key]}
									min={min}
									max={max}
									step={step}
									decimals={key === 'halftoneScale' ? 0 : 2}
									unit={key === 'halftoneScale' ? 'px' : ''}
									onChange={(v) => updatePostFx({ [key]: v })}
									onCommit={() => commitHistory('Print-FX Filter', 'relight')}
									labelClassName="text-ink-muted w-20 truncate"
									readoutClassName="font-mono-num w-8 text-right"
								/>
							)
						})}
						<button
							type="button"
							onClick={resetPostFx}
							className="ds-btn ds-btn-ghost w-full justify-center py-0.5 text-[10px]"
						>
							{t('reset')}
						</button>
					</div>
				)}

				{activeOpCard === 'mask' && selectedLayer && (
					<div className="space-y-1.5">
						<div className="flex items-center justify-between">
							<span className="text-ink-muted">{t('maskControls')}</span>
							<button
								type="button"
								onClick={() =>
									updateLayer(selectedLayer.id, {
										maskMode: selectedLayer.maskMode === 'ai-edit' ? 'opacity' : 'ai-edit'
									})
								}
								className="bg-surface border-border-subtle rounded border px-1.5 py-0.5 text-[10px]"
							>
								{selectedLayer.maskMode === 'ai-edit' ? tr('AI Edit') : tr('Opacity')}
							</button>
						</div>
						<StudioSlider
							label={t('maskDensity')}
							value={selectedLayer.maskDensity ?? 1}
							defaultValue={1}
							min={0}
							max={1}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(v) => updateLayer(selectedLayer.id, { maskDensity: v })}
							onCommit={() => commitHistory('Mask Density', 'mask')}
							labelClassName="text-ink-muted w-14 truncate"
							readoutClassName="font-mono-num w-8 text-right"
						/>
						<StudioSlider
							label={t('feather')}
							value={selectedLayer.maskFeather}
							defaultValue={0}
							min={0}
							max={40}
							step={0.5}
							decimals={1}
							unit="px"
							onChange={(v) => updateLayer(selectedLayer.id, { maskFeather: v })}
							onCommit={() => commitHistory('Mask Feather', 'mask')}
							labelClassName="text-ink-muted w-14 truncate"
							readoutClassName="font-mono-num w-8 text-right"
						/>
						<div className="grid grid-cols-2 gap-1">
							<button
								type="button"
								onClick={() => invertLayerMask(selectedLayer.id)}
								className="ds-btn ds-btn-secondary justify-center py-0.5 text-[10px]"
							>
								{t('invertMask')}
							</button>
							<button
								type="button"
								onClick={() => toggleLayerMaskDisabled(selectedLayer.id)}
								className="ds-btn ds-btn-secondary justify-center py-0.5 text-[10px]"
							>
								{selectedLayer.maskDisabled ? tr('Enable') : tr('Disable')}
							</button>
							{selectedLayer.maskMode !== 'ai-edit' && !selectedLayer.maskDisabled && (
								<button
									type="button"
									onClick={() => void applyLayerMask(selectedLayer.id)}
									className="ds-btn ds-btn-secondary justify-center py-0.5 text-[10px]"
								>
									{tr('Apply')}
								</button>
							)}
							<button
								type="button"
								onClick={() => clearLayerMask(selectedLayer.id)}
								className="ds-btn ds-btn-secondary text-danger justify-center py-0.5 text-[10px]"
							>
								{t('deleteMask')}
							</button>
						</div>
					</div>
				)}

				{activeOpCard === 'text' && selectedLayer?.kind === 'text' && selectedLayer.textStyle && (
					<div className="space-y-1.5">
						<textarea
							rows={2}
							value={selectedLayer.textStyle.text}
							onChange={(e) => updateTextStyle(selectedLayer.id, { text: e.target.value })}
							className="bg-surface border-border-subtle w-full rounded border p-1 text-xs"
						/>
						<div className="flex items-center gap-1.5">
							<select
								value={selectedLayer.textStyle.fontFamily}
								onChange={(e) =>
									updateTextStyle(selectedLayer.id, { fontFamily: e.target.value }, true)
								}
								className="bg-surface border-border-subtle flex-1 rounded border px-1 py-0.5 text-[11px]"
							>
								{['DM Serif Display', 'Libre Baskerville', 'Raleway', 'Source Code Pro'].map(
									(f) => (
										<option key={f} value={f}>
											{f}
										</option>
									)
								)}
							</select>
							<input
								type="color"
								value={selectedLayer.textStyle.color}
								onChange={(e) => updateTextStyle(selectedLayer.id, { color: e.target.value })}
								className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent"
							/>
						</div>
					</div>
				)}

				{(activeOpCard === 'light' || activeOpCard === 'relight') && activeLight && (
					<div className="space-y-1.5">
						<div className="flex items-center justify-between gap-2">
							<span className="truncate font-medium">{activeLight.name}</span>
							<input
								type="color"
								value={activeLight.color}
								onChange={(e) => {
									const val = e.target.value
									scheduleColorUpdate(() => updateLight(activeLight.id, { color: val }, false))
								}}
								onBlur={() => commitHistory('Move 3D Light', 'relight')}
								className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
							/>
						</div>
						<StudioSlider
							label="Power"
							value={activeLight.intensity}
							defaultValue={1.8}
							min={0}
							max={5}
							step={0.1}
							decimals={1}
							onChange={(v) => updateLight(activeLight.id, { intensity: v })}
							onCommit={() => commitHistory('Move 3D Light', 'relight')}
							labelClassName="text-ink-muted w-14 truncate"
							readoutClassName="font-mono-num w-8 text-right"
						/>
						<StudioSlider
							label="Z Height"
							value={activeLight.z}
							defaultValue={0.5}
							min={0.05}
							max={1.2}
							step={0.02}
							onChange={(v) => updateLight(activeLight.id, { z: v })}
							onCommit={() => commitHistory('Move 3D Light', 'relight')}
							labelClassName="text-ink-muted w-14 truncate"
							readoutClassName="font-mono-num w-8 text-right"
						/>
						<StudioSlider
							label="De-Light"
							value={activeDoc.relight.delightStrength ?? 0}
							defaultValue={0}
							min={0}
							max={1}
							step={0.02}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(v) => updateRelight({ delightStrength: v })}
							onCommit={() => commitHistory('De-Light Shadows', 'relight')}
							labelClassName="text-ink-muted w-14 truncate"
							readoutClassName="font-mono-num w-8 text-right"
						/>
						<div className="grid grid-cols-5 gap-1 pt-1">
							{(['studio', 'golden', 'cyber', 'noir', 'flat'] as const).map((preset) => (
								<button
									key={preset}
									type="button"
									onClick={() => applyLightingPreset(preset)}
									className="ds-btn ds-btn-secondary justify-center px-1 py-0.5 text-[9.5px] capitalize"
								>
									{preset}
								</button>
							))}
						</div>
						<div className="flex gap-1 pt-1">
							{selectedLayer?.srcDataUrl && !selectedLayer.perception.albedoDataUrl && (
								<button
									type="button"
									onClick={() => void generatePbrMap(selectedLayer.id, 'albedo', '1K')}
									className="ds-btn ds-btn-primary flex-1 justify-center gap-1 py-1 text-[10px]"
								>
									<Sparkles className="h-3 w-3" aria-hidden="true" />
									<span>{tr('AI De-Light')}</span>
								</button>
							)}
							<button
								type="button"
								onClick={async () => {
									const comp = getActiveCompositor()
									if (!comp) return
									const relitUrl = await comp.exportCanvasDataUrl(activeDoc, false)
									const unlitUrl = await comp.exportCanvasDataUrl(
										{ ...activeDoc, relight: { ...activeDoc.relight, enabled: false } },
										false
									)
									void runRelightPolish(relitUrl, '1K', unlitUrl)
								}}
								className="ds-btn ds-btn-secondary flex-1 justify-center gap-1 py-1 text-[10px]"
							>
								<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
								<span>{t('renderPolishShort')}</span>
							</button>
						</div>
					</div>
				)}

				{activeOpCard === 'perception' && selectedLayer && (
					<div className="space-y-1.5">
						<div className="grid grid-cols-3 gap-1">
							{(
								[
									['normals', 'Normals', Boolean(selectedLayer.perception.normalDataUrl)],
									['depth', 'Depth', Boolean(selectedLayer.perception.depthDataUrl)],
									['segmentation', 'Seg', Boolean(selectedLayer.perception.segmentationDataUrl)]
								] as const
							).map(([ch, lbl, ready]) => (
								<div key={ch} className="flex items-center gap-0.5">
									<button
										type="button"
										onClick={() => toggleInspectChannel(ch, selectedLayer.id)}
										className={`ds-btn flex-1 justify-center py-1 text-[10px] ${
											ready ? 'ds-btn-secondary' : 'ds-btn-ghost'
										}`}
									>
										{lbl}
									</button>
									{selectedLayer.srcDataUrl && (
										<button
											type="button"
											title={ready ? `Regenerate ${lbl}` : `Generate ${lbl}`}
											aria-label={ready ? `Regenerate ${lbl}` : `Generate ${lbl}`}
											onClick={() =>
												void executeAiAction({
													action: ch,
													prompt: '',
													resolution: '1K',
													aspectRatio: activeDoc.aspectRatio,
													transparent: true,
													effort: 'minimal',
													webSearch: false,
													continueConversation: false,
													bytePreserveMask: false
												})
											}
											className="ds-btn ds-btn-ghost h-6 w-6 shrink-0 justify-center p-0"
										>
											<RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
										</button>
									)}
								</div>
							))}
						</div>
						{selectedLayer.srcDataUrl && (
							<div className="grid grid-cols-5 gap-1">
								{(
									[
										['albedo', 'Alb', Boolean(selectedLayer.perception.albedoDataUrl)],
										['roughness', 'Rgh', Boolean(selectedLayer.perception.roughnessDataUrl)],
										['metallic', 'Met', Boolean(selectedLayer.perception.metallicDataUrl)],
										['ao', 'AO', Boolean(selectedLayer.perception.aoDataUrl)],
										['emissive', 'Emt', Boolean(selectedLayer.perception.emissiveDataUrl)]
									] as const
								).map(([kind, lbl, ready]) => (
									<button
										key={kind}
										type="button"
										title={ready ? `Regenerate ${kind}` : `Generate ${kind}`}
										onClick={() => void generatePbrMap(selectedLayer.id, kind, '1K')}
										className={`rounded border py-0.5 text-[9.5px] font-medium ${
											ready
												? 'bg-accent-soft text-accent-ink border-transparent'
												: 'border-border-subtle bg-surface text-ink-muted hover:text-ink'
										}`}
									>
										{lbl}
									</button>
								))}
							</div>
						)}
						{selectedLayer.srcDataUrl && (
							<button
								type="button"
								onClick={() => void generateFullPbrPack(selectedLayer.id, '1K')}
								className="ds-btn ds-btn-primary w-full justify-center gap-1 py-1 text-[11px]"
							>
								<Sparkles className="h-3 w-3" aria-hidden="true" />
								<span>{t('fullPbrPack')}</span>
							</button>
						)}
					</div>
				)}

				{activeOpCard === 'procedural' && selectedLayer?.proceduralSpec && (
					<div className="space-y-2">
						<ProceduralControls
							spec={selectedLayer.proceduralSpec}
							brandKit={activeDoc.brandKit}
							showGeneratorSelect
							compact
							onChange={(patch, commit) =>
								updateProceduralLayerSpec(selectedLayer.id, patch, commit)
							}
						/>
						{getProceduralGenerator(selectedLayer.proceduralSpec.generatorId).supportsHeightMap && (
							<button
								type="button"
								onClick={() => void generateProceduralRelightMaps(selectedLayer.id)}
								className="ds-btn ds-btn-secondary h-7 w-full justify-center gap-1 px-2 text-[10.5px]"
							>
								<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
								<span>{tr('$0 3D Relight Maps')}</span>
							</button>
						)}
					</div>
				)}

				{activeOpCard === 'pattern' && selectedLayer?.patternSpec && (
					<div className="space-y-2">
						<PatternControls
							spec={selectedLayer.patternSpec}
							swatches={allSwatches}
							compact
							onChange={(patch, commit) => updatePatternLayerSpec(selectedLayer.id, patch, commit)}
						/>
						{selectedLayer.patternSpec.proceduralSpec &&
							getProceduralGenerator(selectedLayer.patternSpec.proceduralSpec.generatorId)
								.supportsHeightMap && (
								<button
									type="button"
									onClick={() => void generateProceduralRelightMaps(selectedLayer.id)}
									className="ds-btn ds-btn-secondary h-7 w-full justify-center gap-1 px-2 text-[10.5px]"
								>
									<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
									<span>{tr('$0 3D Relight Maps')}</span>
								</button>
							)}
					</div>
				)}

				{activeOpCard === 'ai-op' && (
					<div className="space-y-2">
						<div className="flex items-center justify-between">
							<span className="text-ink-muted uppercase">{aiAction}</span>
							<span className="font-mono-num text-accent font-semibold">~{aiCost}</span>
						</div>
						<div className="flex gap-1.5">
							<button
								type="button"
								onClick={() =>
									void executeAiAction({
										action: aiAction,
										prompt:
											aiAction === 'explode'
												? 'Decompose this image into cleanly separated background and foreground layers.'
												: '',
										resolution: settings.defaultResolution,
										aspectRatio: activeDoc.aspectRatio,
										transparent: true,
										effort: settings.defaultEffort,
										webSearch: false,
										continueConversation: false,
										bytePreserveMask: true,
										layerCount: 3
									})
								}
								className="ds-btn ds-btn-primary flex-1 justify-center gap-1 py-1 text-[11px]"
							>
								<Sparkles className="h-3 w-3" aria-hidden="true" />
								<span>{t('runAi')}</span>
							</button>
							<button
								type="button"
								onClick={dockToPanel}
								className="ds-btn ds-btn-secondary px-2 py-1 text-[10px]"
							>
								{t('openInPanel')}
							</button>
						</div>
					</div>
				)}
			</div>
		</div>
	)
}
