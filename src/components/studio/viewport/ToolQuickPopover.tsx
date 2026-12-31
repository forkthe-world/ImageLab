// Per-Tool Right-Click Parameter Helper Popover
// ---------------------------------------------
// Description: Compact, cursor-anchored quick parameter helper opened on canvas right-click
// for every parametric studio tool, with one-click fallback to the Layer context menu.

import {
	AlignCenter,
	AlignLeft,
	AlignRight,
	Copy,
	Italic,
	Layers,
	RotateCcw,
	SlidersHorizontal,
	X
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useBrushLibraryStore } from '../../../lib/brush/brushLibraryStore'
import { renderBrushStrokePreviewDataUrl } from '../../../lib/brush/brushTextures'
import {
	BRUSH_SLIDER_CURVE,
	buildQuickBrushSizes,
	computeAdaptiveBrushMax,
	computeAdaptiveSmartBrushMax
} from '../../../lib/brushGeometry'
import type { CropAspectPreset } from '../../../lib/canvasCrop'
import { ATELIER_GRADIENT_PRESETS } from '../../../lib/fillEngine'
import { useT, useTr } from '../../../lib/i18n'
import { clampSelectionToCanvas, normalizeLassoSelection } from '../../../lib/selectionOps'
import type {
	Layer,
	Light3D,
	SelectionBooleanOp,
	StudioDocument,
	SymmetryMode,
	ToolId,
	VectorAnchorKind,
	VectorPathSpec,
	VectorShapeKind
} from '../../../lib/types'
import {
	autoSmoothSelectedNodes,
	breakPathAtNodes,
	convertShapeSpecToPath,
	equalizeNodeHandles,
	joinSelectedEndpoints,
	retractNodeHandles,
	sampleVectorPathToArtboardPoints,
	setNodeAnchorKind,
	subdivideVectorPath
} from '../../../lib/vectorPath'
import { useStudioStore } from '../../../store/studioStore'
import { ToolIcon } from '../StudioIcons'
import { StudioSlider } from '../StudioSlider'
import {
	ERASER_MODES,
	FILL_MODES,
	HEAL_MODES,
	LASSO_KINDS,
	MARQUEE_KINDS,
	PEN_MODES,
	SHAPE_KINDS,
	SMART_SELECT_KINDS,
	TONE_BRUSH_MODES,
	VECTOR_BOOLEAN_OPS
} from '../toolVariants'
import { stepActiveViewportZoom } from '../Viewport'
import { layerPxToArt, RULER_PX } from './viewportGeometry'

const FONT_FAMILIES = [
	'DM Serif Display',
	'Libre Baskerville',
	'Raleway',
	'Source Code Pro',
	'sans-serif'
] as const

const CROP_ASPECTS: ReadonlyArray<{ id: CropAspectPreset; label: string }> = [
	{ id: 'free', label: 'Free' },
	{ id: '1:1', label: '1:1' },
	{ id: '4:3', label: '4:3' },
	{ id: '16:9', label: '16:9' },
	{ id: '4:5', label: '4:5' },
	{ id: '9:16', label: '9:16' }
]

const TOOL_HELPER_TITLE: Record<ToolId, string> = {
	select: 'Select & Move',
	'direct-select': 'Direct Select (Nodes)',
	marquee: 'Marquee Selection',
	lasso: 'Lasso Selection',
	'smart-select': 'Smart Selection',
	crop: 'Crop & Expand',
	'pixel-pencil': 'Pixel Pencil',
	heal: 'Heal & Retouch',
	clone: 'Clone Stamp',
	'tone-brush': 'Dodge, Burn & Sponge',
	hand: 'View',
	zoom: 'Zoom',
	paint: 'Brush',
	eraser: 'Eraser',
	fill: 'Gradient & Fill',
	pen: 'Bezier Pen',
	shape: 'Vector Shape',
	'shape-builder': 'Shape Builder',
	width: 'Variable Width',
	blend: 'Live Blend',
	mesh: 'Gradient Mesh',
	'live-paint': 'Live Paint Bucket',
	intertwine: 'Intertwine',
	text: 'Text',
	'touch-type': 'Touch Type',
	'symbol-sprayer': 'Symbol Sprayer',
	artboard: 'Artboards',
	'perspective-grid': 'Perspective Grid',
	graph: 'Vector Graph',
	light: '3D Light',
	eyedropper: 'Eyedropper'
}

export function hasToolQuickParams(tool: ToolId): boolean {
	return tool !== 'select'
}

export interface ToolQuickPopoverProps {
	pos: { x: number; y: number }
	containerWidth: number
	containerHeight: number
	activeDoc: StudioDocument
	selectedLayer: Layer | undefined
	onSwitchToLayerMenu: () => void
	onClose: () => void
}

export function ToolQuickPopover({
	pos,
	containerWidth,
	containerHeight,
	activeDoc,
	selectedLayer,
	onSwitchToLayerMenu,
	onClose
}: ToolQuickPopoverProps) {
	const tr = useTr()
	const t = useT()
	const panelRef = useRef<HTMLDivElement>(null)

	const activeTool = useStudioStore((s) => s.activeTool)
	const brushSize = useStudioStore((s) => s.brushSize)
	const brushHardness = useStudioStore((s) => s.brushHardness)
	const brushOpacity = useStudioStore((s) => s.brushOpacity)
	const brushFlow = useStudioStore((s) => s.brushFlow)
	const symmetryMode = useStudioStore((s) => s.symmetryMode)
	const brushColor = useStudioStore((s) => s.brushColor)
	const maskBrushColor = useStudioStore((s) => s.maskBrushColor)
	const brushTargetMode = useStudioStore((s) => s.brushTargetMode)
	const eraserMode = useStudioStore((s) => s.eraserMode)
	const penMode = useStudioStore((s) => s.penMode)
	const penOutputMode = useStudioStore((s) => s.penOutputMode)
	const layerEditTarget = useStudioStore((s) => s.layerEditTarget)
	const maskRubylithOverlay = useStudioStore((s) => s.maskRubylithOverlay)

	const marqueeKind = useStudioStore((s) => s.marqueeKind)
	const lassoKind = useStudioStore((s) => s.lassoKind)
	const smartSelectKind = useStudioStore((s) => s.smartSelectKind)
	const magneticSnapRadius = useStudioStore((s) => s.magneticSnapRadius)
	const marqueeShape = useStudioStore((s) => s.marqueeShape)
	const selectionBooleanOp = useStudioStore((s) => s.selectionBooleanOp)
	const selectionFeather = useStudioStore((s) => s.selectionFeather)
	const lassoSmoothing = useStudioStore((s) => s.lassoSmoothing)
	const smartBrushSize = useStudioStore((s) => s.smartBrushSize)
	const smartTolerance = useStudioStore((s) => s.smartTolerance)

	const fillToolMode = useStudioStore((s) => s.fillToolMode)
	const fillDrawMode = useStudioStore((s) => s.fillDrawMode)
	const fillBucketSource = useStudioStore((s) => s.fillBucketSource)
	const fillBucketTolerance = useStudioStore((s) => s.fillBucketTolerance)
	const fillBucketContiguous = useStudioStore((s) => s.fillBucketContiguous)
	const fillBucketOpacity = useStudioStore((s) => s.fillBucketOpacity)
	const gradientReverse = useStudioStore((s) => s.gradientReverse)
	const gradientDither = useStudioStore((s) => s.gradientDither)

	const shapeKind = useStudioStore((s) => s.shapeKind)
	const shapeDrawMode = useStudioStore((s) => s.shapeDrawMode)
	const shapeFill = useStudioStore((s) => s.shapeFill)
	const shapeStroke = useStudioStore((s) => s.shapeStroke)
	const shapeStrokeWidth = useStudioStore((s) => s.shapeStrokeWidth)

	const cropAspect = useStudioStore((s) => s.cropAspect)
	const pixelPencilSize = useStudioStore((s) => s.pixelPencilSize)
	const pixelPerfectMode = useStudioStore((s) => s.pixelPerfectMode)
	const pixelMirrorX = useStudioStore((s) => s.pixelMirrorX)
	const pixelGridVisible = useStudioStore((s) => s.pixelGridVisible)
	const healMode = useStudioStore((s) => s.healMode)
	const retouchSampleMode = useStudioStore((s) => s.retouchSampleMode)
	const retouchBlendMode = useStudioStore((s) => s.retouchBlendMode)
	const healDiffusion = useStudioStore((s) => s.healDiffusion)
	const cloneAligned = useStudioStore((s) => s.cloneAligned)
	const visualizeSpots = useStudioStore((s) => s.visualizeSpots)
	const toneBrushMode = useStudioStore((s) => s.toneBrushMode)
	const toneBrushRange = useStudioStore((s) => s.toneBrushRange)
	const toneBrushStrength = useStudioStore((s) => s.toneBrushStrength)
	const toneProtectTones = useStudioStore((s) => s.toneProtectTones)
	const spongeSaturate = useStudioStore((s) => s.spongeSaturate)
	const selectedNodeIds = useStudioStore((s) => s.selectedNodeIds)
	const selectedLightId = useStudioStore((s) => s.selectedLightId)
	const eyedropperHex = useStudioStore((s) => s.eyedropperHex)
	const zoom = useStudioStore((s) => s.zoom)

	const setBrush = useStudioStore((s) => s.setBrush)
	const setBrushTargetMode = useStudioStore((s) => s.setBrushTargetMode)
	const setEraserMode = useStudioStore((s) => s.setEraserMode)
	const setPenMode = useStudioStore((s) => s.setPenMode)
	const setPenOutputMode = useStudioStore((s) => s.setPenOutputMode)
	const addLayerMask = useStudioStore((s) => s.addLayerMask)
	const deleteLayers = useStudioStore((s) => s.deleteLayers)
	const toggleMaskRubylithOverlay = useStudioStore((s) => s.toggleMaskRubylithOverlay)
	const invertLayerMask = useStudioStore((s) => s.invertLayerMask)
	const setMarqueeKind = useStudioStore((s) => s.setMarqueeKind)
	const setLassoKind = useStudioStore((s) => s.setLassoKind)
	const setSmartSelectKind = useStudioStore((s) => s.setSmartSelectKind)
	const setMagneticSnapRadius = useStudioStore((s) => s.setMagneticSnapRadius)
	const convertLayerShapeToPath = useStudioStore((s) => s.convertLayerShapeToPath)
	const applyVectorBoolean = useStudioStore((s) => s.applyVectorBoolean)
	const setSelectionBooleanOp = useStudioStore((s) => s.setSelectionBooleanOp)
	const setSelectionFeather = useStudioStore((s) => s.setSelectionFeather)
	const setLassoSmoothing = useStudioStore((s) => s.setLassoSmoothing)
	const setSmartSelectOptions = useStudioStore((s) => s.setSmartSelectOptions)
	const setFillOptions = useStudioStore((s) => s.setFillOptions)
	const updateLayerGradientSpec = useStudioStore((s) => s.updateLayerGradientSpec)
	const setShapeOptions = useStudioStore((s) => s.setShapeOptions)
	const recolorSelectedVectorTargets = useStudioStore((s) => s.recolorSelectedVectorTargets)
	const setSelectedNodeIds = useStudioStore((s) => s.setSelectedNodeIds)
	const updateVectorShapeSpec = useStudioStore((s) => s.updateVectorShapeSpec)
	const updateVectorPathSpec = useStudioStore((s) => s.updateVectorPathSpec)
	const commitCanvasSelection = useStudioStore((s) => s.commitCanvasSelection)
	const updateTextStyle = useStudioStore((s) => s.updateTextStyle)
	const addTextLayer = useStudioStore((s) => s.addTextLayer)
	const updateLight = useStudioStore((s) => s.updateLight)
	const addLight = useStudioStore((s) => s.addLight)
	const setCropAspect = useStudioStore((s) => s.setCropAspect)
	const setPixelPencilOptions = useStudioStore((s) => s.setPixelPencilOptions)
	const setRetouchOptions = useStudioStore((s) => s.setRetouchOptions)
	const applyActiveCrop = useStudioStore((s) => s.applyActiveCrop)
	const cancelActiveCrop = useStudioStore((s) => s.cancelActiveCrop)
	const requestFitView = useStudioStore((s) => s.requestFitView)
	const showToast = useStudioStore((s) => s.showToast)

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.preventDefault()
				onClose()
			}
		}
		const onOutside = (e: PointerEvent) => {
			if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
				onClose()
			}
		}
		window.addEventListener('keydown', onKey)
		window.addEventListener('pointerdown', onOutside, true)
		return () => {
			window.removeEventListener('keydown', onKey)
			window.removeEventListener('pointerdown', onOutside, true)
		}
	}, [onClose])

	const panelW = 296
	const estH = 310
	const left = Math.max(8, Math.min(pos.x + 6, Math.max(8, containerWidth - panelW - 8)))
	const top = Math.max(
		RULER_PX + 6,
		Math.min(pos.y + 6, Math.max(RULER_PX + 6, containerHeight - estH - 8))
	)

	const adaptiveBrushMax = computeAdaptiveBrushMax(activeDoc.width, activeDoc.height)
	const adaptiveSmartMax = computeAdaptiveSmartBrushMax(activeDoc.width, activeDoc.height)
	const quickSizes = buildQuickBrushSizes(adaptiveBrushMax)
	const isEditingMask = Boolean(layerEditTarget === 'mask' && selectedLayer?.maskDataUrl)
	const selectedLight =
		activeDoc.relight.lights.find((l) => l.id === selectedLightId) ?? activeDoc.relight.lights[0]

	const colorScheme = useStudioStore((s) => s.settings.colorScheme)
	const brushPresets = useBrushLibraryStore((s) => s.presets)
	const activeBrushPresetId = useBrushLibraryStore((s) => s.activePresetId)
	const activeBrushDraft = useBrushLibraryStore((s) => s.activeDraft)
	const brushIsDirty = useBrushLibraryStore((s) => s.isDirty)
	const sameBrushEraser = useBrushLibraryStore((s) => s.sameBrushEraser)
	const selectBrushPreset = useBrushLibraryStore((s) => s.selectPreset)
	const updateBrushDraft = useBrushLibraryStore((s) => s.updateDraft)
	const resetBrushDraft = useBrushLibraryStore((s) => s.resetDraftToPreset)
	const setSameBrushEraser = useBrushLibraryStore((s) => s.setSameBrushEraser)
	const setBrushStudioOpen = useBrushLibraryStore((s) => s.setBrushStudioOpen)
	const isLightScheme =
		colorScheme === 'light' ||
		(colorScheme === 'system' &&
			typeof window !== 'undefined' &&
			!window.matchMedia('(prefers-color-scheme: dark)').matches)
	const quickPreviewInk = isLightScheme ? '#251e18' : '#f0e7de'
	const favoriteBrushes = brushPresets.filter((p) => p.favorite).slice(0, 6)
	const QUICK_SWATCHES = [
		'#1f1916',
		'#f6efe6',
		'#c4681e',
		'#b83a2d',
		'#d6a336',
		'#3f7a4f',
		'#2f618a',
		'#7d746b'
	]

	const isBrushTool = activeTool === 'paint' || activeTool === 'eraser'

	return (
		<div
			ref={panelRef}
			role="dialog"
			aria-label={`${TOOL_HELPER_TITLE[activeTool]} parameters`}
			style={{ left, top, width: panelW }}
			onContextMenu={(e) => e.preventDefault()}
			className="floating-panel absolute z-40 flex flex-col gap-2 p-2.5 text-[11px]"
		>
			{/* Compact Header */}
			<div className="border-border-subtle flex items-center justify-between border-b pb-1.5">
				<div className="flex items-center gap-1.5 font-medium">
					<ToolIcon tool={activeTool} className="h-3.5 w-3.5" />
					<span>{TOOL_HELPER_TITLE[activeTool]}</span>
				</div>
				<div className="flex items-center gap-1">
					<button
						type="button"
						onClick={onSwitchToLayerMenu}
						title={tr('Layer & Canvas actions')}
						className="text-ink-muted hover:text-ink hover:bg-hover flex h-5 items-center gap-1 rounded px-1.5 text-[10px]"
					>
						<Layers className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Layer')}</span>
					</button>
					<button
						type="button"
						aria-label={t('close')}
						onClick={onClose}
						className="text-ink-muted hover:text-ink hover:bg-hover rounded p-0.5"
					>
						<X className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
				</div>
			</div>

			{/* Brush / Mask Brush / Mask Eraser Radial Quick Palette */}
			{isBrushTool && (
				<div className="flex flex-col gap-2">
					{/* Active Preset Header + Reset + Studio */}
					<div className="flex items-center justify-between gap-1.5">
						<div className="flex min-w-0 items-center gap-1.5">
							<span className="truncate font-medium">{activeBrushDraft.name}</span>
							{brushIsDirty && (
								<span
									className="bg-accent inline-block h-1.5 w-1.5 shrink-0 rounded-full"
									title={tr('Modified')}
								/>
							)}
						</div>
						<div className="flex shrink-0 items-center gap-1">
							{brushIsDirty && (
								<button
									type="button"
									onClick={() => {
										resetBrushDraft()
										const fresh = useBrushLibraryStore.getState().activeDraft
										setBrush({
											size: fresh.tip.size,
											hardness: fresh.tip.hardness,
											opacity: fresh.opacity,
											flow: fresh.flow,
											spacing: fresh.tip.spacing,
											smoothing: fresh.stabilization.strength
										})
									}}
									title={tr('Reset to saved preset')}
									className="text-ink-muted hover:text-ink hover:bg-hover rounded p-1"
								>
									<RotateCcw className="h-3 w-3" aria-hidden="true" />
								</button>
							)}
							<button
								type="button"
								onClick={() => {
									setBrushStudioOpen(true)
									onClose()
								}}
								className="border-border-subtle bg-panel hover:bg-hover flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium"
							>
								<SlidersHorizontal className="text-accent h-2.5 w-2.5" aria-hidden="true" />
								<span>{tr('Studio')}</span>
							</button>
						</div>
					</div>

					{/* Favorite Brushes Quick Grid */}
					{favoriteBrushes.length > 0 && (
						<div className="grid grid-cols-2 gap-1">
							{favoriteBrushes.map((bp) => {
								const preview = renderBrushStrokePreviewDataUrl(bp, 128, 22, quickPreviewInk)
								const isSel = bp.id === activeBrushPresetId
								return (
									<button
										key={bp.id}
										type="button"
										aria-pressed={isSel}
										onClick={() => {
											selectBrushPreset(bp.id)
											setBrush({
												size: bp.tip.size,
												hardness: bp.tip.hardness,
												opacity: bp.opacity,
												flow: bp.flow,
												spacing: bp.tip.spacing,
												smoothing: bp.stabilization.strength
											})
										}}
										className={`flex flex-col gap-0.5 rounded border px-1.5 py-1 text-left transition-colors ${
											isSel
												? 'bg-accent-soft text-accent border-transparent'
												: 'border-border-subtle bg-well hover:bg-hover'
										}`}
									>
										{preview && (
											<img src={preview} alt="" className="h-4 w-full object-contain opacity-90" />
										)}
										<div className="flex w-full items-center justify-between gap-1 text-[9.5px]">
											<span className="truncate font-medium">{bp.name}</span>
											{bp.hotkey && (
												<span className="font-mono-num text-ink-muted shrink-0">{bp.hotkey}</span>
											)}
										</div>
									</button>
								)
							})}
						</div>
					)}

					<StudioSlider
						label={t('brushSize')}
						value={brushSize}
						defaultValue={activeBrushDraft.tip.size}
						min={1}
						max={adaptiveBrushMax}
						step={1}
						curve={BRUSH_SLIDER_CURVE}
						decimals={0}
						unit="px"
						onChange={(v) => {
							setBrush({ size: v })
							updateBrushDraft((c) => ({ ...c, tip: { ...c.tip, size: v } }))
						}}
						labelClassName="text-ink-muted w-16 shrink-0"
						readoutClassName="font-mono-num w-12 shrink-0 text-right"
					/>
					<div className="flex flex-wrap gap-1">
						{quickSizes.map((sz) => (
							<button
								key={sz}
								type="button"
								aria-pressed={brushSize === sz}
								onClick={() => {
									setBrush({ size: sz })
									updateBrushDraft((c) => ({ ...c, tip: { ...c.tip, size: sz } }))
								}}
								className={`font-mono-num h-5 rounded border px-1.5 text-[10px] ${
									brushSize === sz
										? 'bg-accent-soft text-accent border-transparent font-semibold'
										: 'border-border-subtle hover:bg-hover text-ink-muted'
								}`}
							>
								{sz}
							</button>
						))}
					</div>
					<StudioSlider
						label={t('opacity')}
						value={brushOpacity}
						defaultValue={activeBrushDraft.opacity}
						min={0.01}
						max={1}
						step={0.01}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={(v) => {
							setBrush({ opacity: v })
							updateBrushDraft((c) => ({ ...c, opacity: v }))
						}}
						labelClassName="text-ink-muted w-16 shrink-0"
						readoutClassName="font-mono-num w-12 shrink-0 text-right"
					/>
					<StudioSlider
						label="Flow"
						value={brushFlow}
						defaultValue={activeBrushDraft.flow}
						min={0.05}
						max={1}
						step={0.01}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={(v) => {
							setBrush({ flow: v })
							updateBrushDraft((c) => ({ ...c, flow: v }))
						}}
						labelClassName="text-ink-muted w-16 shrink-0"
						readoutClassName="font-mono-num w-12 shrink-0 text-right"
					/>
					<StudioSlider
						label="Stab."
						value={activeBrushDraft.stabilization.strength}
						defaultValue={0.15}
						min={0}
						max={0.95}
						step={0.01}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={(v) => {
							setBrush({ smoothing: v })
							updateBrushDraft((c) => ({
								...c,
								stabilization: { ...c.stabilization, strength: v }
							}))
						}}
						labelClassName="text-ink-muted w-16 shrink-0"
						readoutClassName="font-mono-num w-12 shrink-0 text-right"
					/>
					<StudioSlider
						label={t('hardness')}
						value={brushHardness}
						defaultValue={activeBrushDraft.tip.hardness}
						min={0}
						max={1}
						step={0.01}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={(v) => {
							setBrush({ hardness: v })
							updateBrushDraft((c) => ({ ...c, tip: { ...c.tip, hardness: v } }))
						}}
						labelClassName="text-ink-muted w-16 shrink-0"
						readoutClassName="font-mono-num w-12 shrink-0 text-right"
					/>

					{/* Quick Color Swatches + Same-Brush Eraser Toggle */}
					{!isEditingMask && brushTargetMode === 'auto' && (
						<div className="border-border-subtle flex items-center justify-between gap-1.5 border-t pt-1.5">
							<div className="flex items-center gap-1">
								{QUICK_SWATCHES.map((hex) => (
									<button
										key={hex}
										type="button"
										aria-label={`Color ${hex}`}
										onClick={() => setBrush({ color: hex })}
										style={{ backgroundColor: hex }}
										className={`h-4 w-4 rounded-full border ${
											brushColor.toLowerCase() === hex
												? 'border-border-strong ring-border-strong ring-1'
												: 'border-border-strong'
										}`}
									/>
								))}
							</div>
							<button
								type="button"
								aria-pressed={sameBrushEraser}
								title={tr('Same-Brush Eraser (E)')}
								onClick={() => setSameBrushEraser(!sameBrushEraser)}
								className={`h-5 rounded border px-1.5 text-[9.5px] font-medium whitespace-nowrap ${
									sameBrushEraser
										? 'bg-accent-soft text-accent border-transparent'
										: 'border-border-subtle text-ink-muted hover:bg-hover'
								}`}
							>
								{tr('Same-E')}
							</button>
						</div>
					)}

					{activeTool === 'eraser' && (
						<div className="ds-segmented w-full">
							{ERASER_MODES.map((m) => (
								<button
									key={m.id}
									type="button"
									aria-pressed={eraserMode === m.id}
									onClick={() => setEraserMode(m.id)}
									className="ds-segmented-btn h-6 flex-1 text-[10.5px]"
								>
									{m.label}
								</button>
							))}
						</div>
					)}
					{activeTool === 'paint' && (
						<>
							<div className="ds-segmented w-full">
								<button
									type="button"
									aria-pressed={brushTargetMode === 'auto'}
									onClick={() => setBrushTargetMode('auto')}
									className="ds-segmented-btn h-6 flex-1 text-[10.5px]"
								>
									{isEditingMask ? tr('Layer Mask') : tr('Layer Pixels')}
								</button>
								<button
									type="button"
									aria-pressed={brushTargetMode === 'ai-mask'}
									onClick={() => setBrushTargetMode('ai-mask')}
									className="ds-segmented-btn h-6 flex-1 text-[10.5px]"
								>
									{tr('AI Edit Mask')}
								</button>
							</div>
							{isEditingMask && selectedLayer && brushTargetMode === 'auto' ? (
								<div className="flex items-center gap-1.5 pt-0.5">
									<div className="ds-segmented">
										<button
											type="button"
											aria-pressed={maskBrushColor.toLowerCase() === '#000000'}
											onClick={() =>
												setBrush({ maskColor: '#000000', maskSecondaryColor: '#ffffff' })
											}
											className="ds-segmented-btn h-6 px-2 text-[10.5px]"
										>
											{tr('Hide')}
										</button>
										<button
											type="button"
											aria-pressed={maskBrushColor.toLowerCase() === '#ffffff'}
											onClick={() =>
												setBrush({ maskColor: '#ffffff', maskSecondaryColor: '#000000' })
											}
											className="ds-segmented-btn h-6 px-2 text-[10.5px]"
										>
											{tr('Reveal')}
										</button>
									</div>
									<button
										type="button"
										aria-pressed={maskRubylithOverlay}
										onClick={toggleMaskRubylithOverlay}
										className={`h-6 rounded border px-2 text-[10.5px] ${
											maskRubylithOverlay
												? 'bg-accent-soft text-accent border-transparent font-medium'
												: 'border-border-subtle hover:bg-hover'
										}`}
									>
										{tr('Rubylith')}
									</button>
									<button
										type="button"
										onClick={() => invertLayerMask(selectedLayer.id)}
										className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[10.5px]"
									>
										{tr('Invert')}
									</button>
								</div>
							) : (
								<div className="flex items-center justify-between gap-2 pt-0.5">
									<label htmlFor="quick-brush-color" className="flex items-center gap-1.5">
										<span className="text-ink-muted">{tr('Color')}</span>
										<input
											id="quick-brush-color"
											name="quickBrushColor"
											type="color"
											aria-label={t('brushColor')}
											value={brushColor}
											onChange={(e) => setBrush({ color: e.target.value })}
											className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
										/>
									</label>
									<label htmlFor="quick-brush-symmetry" className="flex items-center gap-1">
										<span className="text-ink-muted">{t('symmetryLabel')}</span>
										<select
											id="quick-brush-symmetry"
											name="quickBrushSymmetry"
											value={symmetryMode}
											onChange={(e) => setBrush({ symmetry: e.target.value as SymmetryMode })}
											className="bg-well border-border-subtle h-6 rounded border px-1.5 text-[10.5px]"
										>
											<option value="none">{tr('Off')}</option>
											<option value="vertical">{tr('Vert')}</option>
											<option value="horizontal">{tr('Horiz')}</option>
											<option value="quad">{tr('Quad')}</option>
											<option value="radial-6">{tr('6-Fold')}</option>
										</select>
									</label>
								</div>
							)}
						</>
					)}
				</div>
			)}

			{/* Marquee / Lasso / Smart Selection */}
			{(activeTool === 'marquee' || activeTool === 'lasso' || activeTool === 'smart-select') && (
				<div className="flex flex-col gap-2">
					<div className="ds-segmented w-full">
						{activeTool === 'marquee' &&
							MARQUEE_KINDS.map((m) => (
								<button
									key={m.id}
									type="button"
									aria-pressed={marqueeKind === m.id}
									onClick={() => setMarqueeKind(m.id)}
									className="ds-segmented-btn h-6 flex-1 text-[10.5px]"
								>
									{m.short}
								</button>
							))}
						{activeTool === 'lasso' &&
							LASSO_KINDS.map((m) => (
								<button
									key={m.id}
									type="button"
									aria-pressed={lassoKind === m.id}
									onClick={() => setLassoKind(m.id)}
									className="ds-segmented-btn h-6 flex-1 text-[10.5px]"
								>
									{m.short}
								</button>
							))}
						{activeTool === 'smart-select' &&
							SMART_SELECT_KINDS.map((m) => (
								<button
									key={m.id}
									type="button"
									aria-pressed={smartSelectKind === m.id}
									onClick={() => setSmartSelectKind(m.id)}
									className="ds-segmented-btn h-6 flex-1 text-[10.5px]"
								>
									{m.short}
								</button>
							))}
					</div>
					<div className="ds-segmented w-full">
						{(
							[
								['replace', 'New'],
								['add', '+'],
								['subtract', '−'],
								['intersect', '∩']
							] as ReadonlyArray<[SelectionBooleanOp, string]>
						).map(([op, lbl]) => (
							<button
								key={op}
								type="button"
								aria-pressed={selectionBooleanOp === op}
								onClick={() => setSelectionBooleanOp(op)}
								className="ds-segmented-btn h-6 flex-1 text-[10.5px]"
							>
								{lbl}
							</button>
						))}
					</div>
					<StudioSlider
						label="Feather"
						value={selectionFeather}
						defaultValue={0}
						min={0}
						max={80}
						step={1}
						decimals={0}
						unit="px"
						onChange={setSelectionFeather}
						labelClassName="text-ink-muted w-16 shrink-0"
						readoutClassName="font-mono-num w-12 shrink-0 text-right"
					/>
					{marqueeShape === 'magnetic-lasso' && (
						<StudioSlider
							label="Snap"
							value={magneticSnapRadius}
							defaultValue={14}
							min={4}
							max={40}
							step={1}
							decimals={0}
							unit="px"
							onChange={setMagneticSnapRadius}
							labelClassName="text-ink-muted w-16 shrink-0"
							readoutClassName="font-mono-num w-12 shrink-0 text-right"
						/>
					)}
					{marqueeShape === 'lasso' && (
						<StudioSlider
							label="Smooth"
							value={lassoSmoothing}
							defaultValue={0.3}
							min={0}
							max={1}
							step={0.05}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={setLassoSmoothing}
							labelClassName="text-ink-muted w-16 shrink-0"
							readoutClassName="font-mono-num w-12 shrink-0 text-right"
						/>
					)}
					{marqueeShape === 'smart-brush' && (
						<StudioSlider
							label="Size"
							value={smartBrushSize}
							defaultValue={28}
							min={4}
							max={adaptiveSmartMax}
							step={1}
							curve={2.2}
							decimals={0}
							unit="px"
							onChange={(v) => setSmartSelectOptions({ brushSize: v })}
							labelClassName="text-ink-muted w-16 shrink-0"
							readoutClassName="font-mono-num w-12 shrink-0 text-right"
						/>
					)}
					{(marqueeShape === 'smart-wand' || marqueeShape === 'smart-brush') && (
						<StudioSlider
							label="ΔE"
							value={smartTolerance}
							defaultValue={24}
							min={2}
							max={90}
							step={1}
							decimals={0}
							onChange={(v) => setSmartSelectOptions({ tolerance: v })}
							labelClassName="text-ink-muted w-16 shrink-0"
							readoutClassName="font-mono-num w-12 shrink-0 text-right"
						/>
					)}
				</div>
			)}

			{/* Gradient & Paint Bucket */}
			{activeTool === 'fill' && (
				<div className="flex flex-col gap-2">
					<div className="ds-segmented w-full">
						{FILL_MODES.map((m) => (
							<button
								key={m.id}
								type="button"
								aria-pressed={fillToolMode === m.id}
								onClick={() => {
									setFillOptions({ mode: m.id })
									if (m.id !== 'bucket' && selectedLayer?.gradientSpec) {
										updateLayerGradientSpec(selectedLayer.id, { kind: m.id }, true)
									}
								}}
								className="ds-segmented-btn h-6 flex-1 text-[10.5px]"
							>
								{m.short}
							</button>
						))}
					</div>
					{fillToolMode !== 'bucket' ? (
						<>
							<div className="flex items-center justify-between gap-2">
								<div className="ds-segmented">
									<button
										type="button"
										aria-pressed={fillDrawMode === 'layer'}
										onClick={() => setFillOptions({ drawMode: 'layer' })}
										className="ds-segmented-btn h-6 px-2 text-[10.5px]"
									>
										{tr('Layer')}
									</button>
									<button
										type="button"
										aria-pressed={fillDrawMode === 'pixels'}
										onClick={() => setFillOptions({ drawMode: 'pixels' })}
										className="ds-segmented-btn h-6 px-2 text-[10.5px]"
									>
										{tr('Pixels')}
									</button>
								</div>
								<div className="flex items-center gap-2">
									<label className="flex cursor-pointer items-center gap-1">
										<input
											type="checkbox"
											checked={gradientReverse}
											onChange={(e) => setFillOptions({ reverse: e.target.checked })}
										/>
										<span>{tr('Rev')}</span>
									</label>
									<label className="flex cursor-pointer items-center gap-1">
										<input
											type="checkbox"
											checked={gradientDither}
											onChange={(e) => setFillOptions({ dither: e.target.checked })}
										/>
										<span>{tr('Dither')}</span>
									</label>
								</div>
							</div>
							<div className="grid grid-cols-6 gap-1">
								{ATELIER_GRADIENT_PRESETS.map((preset) => {
									const css = `linear-gradient(90deg, ${preset.stops.map((s) => `${s.color} ${Math.round(s.offset * 100)}%`).join(', ')})`
									return (
										<button
											key={preset.id}
											type="button"
											title={preset.name}
											aria-label={preset.name}
											onClick={() => {
												const nextStops = preset.stops.map((s) => ({ ...s }))
												setFillOptions({ stops: nextStops })
												if (selectedLayer?.gradientSpec) {
													updateLayerGradientSpec(selectedLayer.id, { stops: nextStops }, true)
												}
											}}
											className="checker-bg border-border-subtle hover:border-border-strong relative h-5 overflow-hidden rounded border"
										>
											<span className="absolute inset-0 block" style={{ background: css }} />
										</button>
									)
								})}
							</div>
						</>
					) : (
						<>
							<div className="flex items-center justify-between gap-2">
								<div className="ds-segmented">
									<button
										type="button"
										aria-pressed={fillBucketSource === 'color'}
										onClick={() => setFillOptions({ bucketSource: 'color' })}
										className="ds-segmented-btn h-6 px-2 text-[10.5px]"
									>
										{tr('Color')}
									</button>
									<button
										type="button"
										aria-pressed={fillBucketSource === 'pattern'}
										onClick={() => setFillOptions({ bucketSource: 'pattern' })}
										className="ds-segmented-btn h-6 px-2 text-[10.5px]"
									>
										{tr('Pattern')}
									</button>
								</div>
								<label className="flex cursor-pointer items-center gap-1">
									<input
										type="checkbox"
										checked={fillBucketContiguous}
										onChange={(e) => setFillOptions({ contiguous: e.target.checked })}
									/>
									<span>{tr('Contig.')}</span>
								</label>
							</div>
							<StudioSlider
								label="Tol ΔE"
								value={fillBucketTolerance}
								defaultValue={24}
								min={0}
								max={100}
								step={1}
								decimals={0}
								onChange={(v) => setFillOptions({ tolerance: v })}
								labelClassName="text-ink-muted w-16 shrink-0"
								readoutClassName="font-mono-num w-12 shrink-0 text-right"
							/>
							<StudioSlider
								label={t('opacity')}
								value={fillBucketOpacity}
								defaultValue={1}
								min={0.05}
								max={1}
								step={0.05}
								displayScale={100}
								decimals={0}
								unit="%"
								onChange={(v) => setFillOptions({ opacity: v })}
								labelClassName="text-ink-muted w-16 shrink-0"
								readoutClassName="font-mono-num w-12 shrink-0 text-right"
							/>
						</>
					)}
				</div>
			)}

			{/* Shape Tool */}
			{activeTool === 'shape' && (
				<div className="flex flex-col gap-2">
					<div className="flex flex-wrap gap-1">
						{SHAPE_KINDS.map((sk) => {
							const active = (selectedLayer?.shapeSpec?.kind ?? shapeKind) === sk.id
							return (
								<button
									key={sk.id}
									type="button"
									aria-pressed={active}
									onClick={() => {
										setShapeOptions({ kind: sk.id as VectorShapeKind })
										if (selectedLayer?.shapeSpec) {
											updateVectorShapeSpec(selectedLayer.id, { kind: sk.id }, true)
										}
									}}
									className={`h-6 rounded border px-1.5 text-[10.5px] ${
										active
											? 'bg-accent-soft text-accent border-transparent font-medium'
											: 'border-border-subtle hover:bg-hover'
									}`}
								>
									{sk.label.replace('Rounded Rect', 'Round')}
								</button>
							)
						})}
					</div>
					<div className="flex items-center justify-between gap-2">
						<div className="ds-segmented">
							<button
								type="button"
								aria-pressed={shapeDrawMode === 'layer'}
								onClick={() => setShapeOptions({ drawMode: 'layer' })}
								className="ds-segmented-btn h-6 px-2 text-[10.5px]"
							>
								{tr('Layer')}
							</button>
							<button
								type="button"
								aria-pressed={shapeDrawMode === 'group'}
								onClick={() => setShapeOptions({ drawMode: 'group' })}
								className="ds-segmented-btn h-6 px-2 text-[10.5px]"
							>
								{tr('Group')}
							</button>
							<button
								type="button"
								aria-pressed={shapeDrawMode === 'pixels'}
								onClick={() => setShapeOptions({ drawMode: 'pixels' })}
								className="ds-segmented-btn h-6 px-2 text-[10.5px]"
							>
								{tr('Pixels')}
							</button>
						</div>
						<div className="flex items-center gap-2">
							<label className="flex items-center gap-1">
								<span className="text-ink-muted">{tr('Fill')}</span>
								<input
									type="color"
									aria-label={tr('Shape fill')}
									value={
										/^#[0-9a-f]{6}$/i.test(selectedLayer?.shapeSpec?.fillColor ?? '')
											? selectedLayer!.shapeSpec!.fillColor
											: shapeFill
									}
									onChange={(e) => {
										setShapeOptions({ fill: e.target.value })
										if (selectedLayer?.shapeSpec) {
											updateVectorShapeSpec(selectedLayer.id, { fillColor: e.target.value }, false)
										}
									}}
									className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
								/>
							</label>
							<label className="flex items-center gap-1">
								<span className="text-ink-muted">{tr('Line')}</span>
								<input
									type="color"
									aria-label={tr('Shape stroke')}
									value={
										/^#[0-9a-f]{6}$/i.test(selectedLayer?.shapeSpec?.strokeColor ?? '')
											? selectedLayer!.shapeSpec!.strokeColor
											: shapeStroke
									}
									onChange={(e) => {
										setShapeOptions({ stroke: e.target.value })
										if (selectedLayer?.shapeSpec) {
											updateVectorShapeSpec(
												selectedLayer.id,
												{ strokeColor: e.target.value },
												false
											)
										}
									}}
									className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
								/>
							</label>
						</div>
					</div>
					<StudioSlider
						label="Stroke"
						value={selectedLayer?.shapeSpec?.strokeWidth ?? shapeStrokeWidth}
						defaultValue={0}
						min={0}
						max={48}
						step={1}
						decimals={0}
						unit="px"
						onChange={(v) => {
							setShapeOptions({ strokeWidth: v })
							if (selectedLayer?.shapeSpec) {
								updateVectorShapeSpec(selectedLayer.id, { strokeWidth: v }, false)
							}
						}}
						labelClassName="text-ink-muted w-16 shrink-0"
						readoutClassName="font-mono-num w-12 shrink-0 text-right"
					/>
				</div>
			)}

			{/* Text Tool */}
			{activeTool === 'text' && (
				<div className="flex flex-col gap-2">
					{selectedLayer?.textStyle ? (
						<>
							<select
								aria-label={tr('Font family')}
								value={selectedLayer.textStyle.fontFamily}
								onChange={(e) =>
									updateTextStyle(selectedLayer.id, { fontFamily: e.target.value }, true)
								}
								className="bg-well border-border-subtle h-6 w-full rounded border px-1.5 text-[11px]"
							>
								{FONT_FAMILIES.map((f) => (
									<option key={f} value={f}>
										{f}
									</option>
								))}
							</select>
							<StudioSlider
								label="Size"
								value={selectedLayer.textStyle.fontSize}
								defaultValue={72}
								min={8}
								max={420}
								step={1}
								curve={2}
								decimals={0}
								unit="px"
								onChange={(v) => updateTextStyle(selectedLayer.id, { fontSize: v }, false)}
								onCommit={(v) => updateTextStyle(selectedLayer.id, { fontSize: v }, true)}
								labelClassName="text-ink-muted w-16 shrink-0"
								readoutClassName="font-mono-num w-12 shrink-0 text-right"
							/>
							<div className="flex items-center justify-between gap-2">
								<input
									type="color"
									aria-label={tr('Text color')}
									value={selectedLayer.textStyle.color}
									onChange={(e) =>
										updateTextStyle(selectedLayer.id, { color: e.target.value }, false)
									}
									className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
								/>
								<div className="flex items-center gap-1">
									<button
										type="button"
										aria-pressed={selectedLayer.textStyle.italic}
										onClick={() =>
											updateTextStyle(
												selectedLayer.id,
												{ italic: !selectedLayer.textStyle!.italic },
												true
											)
										}
										className={`h-6 rounded border px-1.5 ${
											selectedLayer.textStyle.italic
												? 'bg-accent-soft text-accent border-transparent'
												: 'border-border-subtle hover:bg-hover'
										}`}
									>
										<Italic className="h-3 w-3" aria-hidden="true" />
									</button>
									{(
										[
											['left', AlignLeft],
											['center', AlignCenter],
											['right', AlignRight]
										] as const
									).map(([al, Icon]) => (
										<button
											key={al}
											type="button"
											aria-pressed={selectedLayer.textStyle!.align === al}
											onClick={() => updateTextStyle(selectedLayer.id, { align: al }, true)}
											className={`h-6 rounded border px-1.5 ${
												selectedLayer.textStyle!.align === al
													? 'bg-accent-soft text-accent border-transparent'
													: 'border-border-subtle hover:bg-hover'
											}`}
										>
											<Icon className="h-3 w-3" aria-hidden="true" />
										</button>
									))}
								</div>
							</div>
						</>
					) : (
						<button
							type="button"
							onClick={() => {
								addTextLayer('HEADLINE')
								onClose()
							}}
							className="border-border-subtle hover:bg-hover h-7 w-full rounded border font-medium"
						>
							{tr('+ Add Text Layer')}
						</button>
					)}
				</div>
			)}

			{/* 3D Light Tool */}
			{activeTool === 'light' && (
				<div className="flex flex-col gap-2">
					{selectedLight && (
						<>
							<div className="flex items-center justify-between gap-2">
								<div className="ds-segmented flex-1">
									{(['point', 'directional', 'rim'] as ReadonlyArray<Light3D['kind']>).map((lt) => (
										<button
											key={lt}
											type="button"
											aria-pressed={selectedLight.kind === lt}
											onClick={() => updateLight(selectedLight.id, { kind: lt }, true)}
											className="ds-segmented-btn h-6 flex-1 text-[10.5px] capitalize"
										>
											{lt === 'directional' ? tr('Dir') : lt}
										</button>
									))}
								</div>
								<input
									type="color"
									aria-label={tr('Light color')}
									value={selectedLight.color}
									onChange={(e) => updateLight(selectedLight.id, { color: e.target.value }, false)}
									className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
								/>
							</div>
							<StudioSlider
								label="Intensity"
								value={selectedLight.intensity}
								defaultValue={1.6}
								min={0}
								max={5}
								step={0.05}
								onChange={(v) => updateLight(selectedLight.id, { intensity: v }, false)}
								onCommit={(v) => updateLight(selectedLight.id, { intensity: v }, true)}
								labelClassName="text-ink-muted w-16 shrink-0"
								readoutClassName="font-mono-num w-12 shrink-0 text-right"
							/>
							<StudioSlider
								label="Radius"
								value={selectedLight.radius}
								defaultValue={0.55}
								min={0.05}
								max={2}
								step={0.02}
								onChange={(v) => updateLight(selectedLight.id, { radius: v }, false)}
								onCommit={(v) => updateLight(selectedLight.id, { radius: v }, true)}
								labelClassName="text-ink-muted w-16 shrink-0"
								readoutClassName="font-mono-num w-12 shrink-0 text-right"
							/>
							<StudioSlider
								label="Z Height"
								value={selectedLight.z}
								defaultValue={0.45}
								min={0}
								max={1.6}
								step={0.02}
								onChange={(v) => updateLight(selectedLight.id, { z: v }, false)}
								onCommit={(v) => updateLight(selectedLight.id, { z: v }, true)}
								labelClassName="text-ink-muted w-16 shrink-0"
								readoutClassName="font-mono-num w-12 shrink-0 text-right"
							/>
						</>
					)}
					<button
						type="button"
						onClick={() => {
							addLight()
							onClose()
						}}
						className="border-border-subtle hover:bg-hover h-6 w-full rounded border font-medium"
					>
						{tr('+ Add 3D Light')}
					</button>
				</div>
			)}

			{/* Crop Tool */}
			{activeTool === 'crop' && (
				<div className="flex flex-col gap-2">
					<div className="grid grid-cols-3 gap-1">
						{CROP_ASPECTS.map((a) => (
							<button
								key={a.id}
								type="button"
								aria-pressed={cropAspect === a.id}
								onClick={() => setCropAspect(a.id)}
								className={`h-6 rounded border text-[10.5px] ${
									cropAspect === a.id
										? 'bg-accent-soft text-accent border-transparent font-medium'
										: 'border-border-subtle hover:bg-hover'
								}`}
							>
								{a.label}
							</button>
						))}
					</div>
					<div className="flex gap-1.5">
						<button
							type="button"
							onClick={() => {
								applyActiveCrop()
								onClose()
							}}
							className="ds-btn-primary h-6 flex-1 rounded text-[11px] font-medium"
						>
							{tr('Apply Crop')}
						</button>
						<button
							type="button"
							onClick={() => {
								cancelActiveCrop()
								onClose()
							}}
							className="border-border-subtle hover:bg-hover h-6 flex-1 rounded border text-[11px]"
						>
							{tr('Cancel')}
						</button>
					</div>
				</div>
			)}

			{/* Bezier Pen & Direct Select */}
			{(activeTool === 'pen' || activeTool === 'direct-select') &&
				(() => {
					const spec = selectedLayer?.shapeSpec
					const editPath: VectorPathSpec | null = spec
						? (spec.path ?? convertShapeSpecToPath(spec))
						: null
					const isPathOnlyLayer = Boolean(
						spec &&
						spec.kind === 'path' &&
						((spec.fillOpacity ?? 1) <= 0.001 || spec.fillColor === 'none') &&
						spec.strokeWidth <= 0
					)
					const effectiveMode: 'shape' | 'path' =
						spec && spec.kind === 'path' ? (isPathOnlyLayer ? 'path' : 'shape') : penOutputMode

					const runPathOp = (
						fn: (base: VectorPathSpec) => VectorPathSpec,
						label: string,
						clearSel = false
					) => {
						if (!selectedLayer || !editPath) return
						const next = fn(structuredClone(editPath))
						if (clearSel) setSelectedNodeIds([])
						updateVectorPathSpec(selectedLayer.id, next, { reframe: true, commit: true, label })
					}

					const buildSelectionFromPath = () => {
						if (!selectedLayer || !editPath) return null
						const pts = sampleVectorPathToArtboardPoints(editPath, (lx, ly) =>
							layerPxToArt(selectedLayer, lx, ly)
						)
						if (pts.length < 3) {
							showToast('Path needs at least 3 points', 'info')
							return null
						}
						const norm = normalizeLassoSelection(pts, {
							shape: 'poly-lasso',
							featherPx: selectionFeather
						})
						return norm ? clampSelectionToCanvas(norm, activeDoc.width, activeDoc.height) : null
					}

					const makeSelectionOp = async (op: SelectionBooleanOp) => {
						const clamped = buildSelectionFromPath()
						if (!clamped) return
						await commitCanvasSelection(clamped, op)
						showToast(
							op === 'add'
								? 'Added path to selection'
								: op === 'subtract'
									? 'Subtracted path from selection'
									: 'Created selection from path',
							'success'
						)
						onClose()
					}

					const maskLayerBelow = async () => {
						if (!selectedLayer) return
						const clamped = buildSelectionFromPath()
						if (!clamped) return
						const selIdx = activeDoc.layers.findIndex((l) => l.id === selectedLayer.id)
						let targetBelow = null
						for (let i = selIdx - 1; i >= 0; i--) {
							const cand = activeDoc.layers[i]!
							if (cand.visible && !cand.locked && cand.kind !== 'svg') {
								targetBelow = cand
								break
							}
						}
						if (!targetBelow) {
							targetBelow =
								activeDoc.layers.find((l) => l.id !== selectedLayer.id && l.visible && !l.locked) ??
								null
						}
						if (!targetBelow) {
							showToast('No unlocked layer below path to mask', 'info')
							return
						}
						await commitCanvasSelection(clamped, 'replace')
						addLayerMask(targetBelow.id, 'selection')
						showToast(`Masked "${targetBelow.name}" from path`, 'success')
						onClose()
					}

					const toggleOutputMode = (mode: 'shape' | 'path') => {
						setPenOutputMode(mode)
						if (!selectedLayer || !spec || spec.kind !== 'path') return
						if (mode === 'path') {
							updateVectorShapeSpec(selectedLayer.id, { fillOpacity: 0, strokeWidth: 0 }, true)
						} else {
							const anyClosed = Boolean(spec.path?.subPaths.some((sp) => sp.closed))
							updateVectorShapeSpec(
								selectedLayer.id,
								{
									fillColor: spec.fillColor === 'none' ? shapeFill : spec.fillColor,
									fillOpacity: anyClosed ? 1 : 0,
									strokeColor: spec.strokeColor || shapeStroke,
									strokeWidth: Math.max(2, shapeStrokeWidth)
								},
								true
							)
						}
					}

					const hasSelNodes = Boolean(editPath && selectedNodeIds.length > 0)
					const allClosed = Boolean(editPath && editPath.subPaths.every((sp) => sp.closed))

					return (
						<div className="flex flex-col gap-2">
							{/* Shape (Fill+Stroke) vs Path Only (Tracé — cancels drawing options) */}
							<div className="ds-segmented w-full" role="group" aria-label={tr('Pen output mode')}>
								<button
									type="button"
									aria-pressed={effectiveMode === 'shape'}
									onClick={() => toggleOutputMode('shape')}
									className="ds-segmented-btn h-6 flex-1 text-[10.5px]"
								>
									{tr('Shape (Draw)')}
								</button>
								<button
									type="button"
									aria-pressed={effectiveMode === 'path'}
									onClick={() => toggleOutputMode('path')}
									className="ds-segmented-btn h-6 flex-1 text-[10.5px]"
								>
									{tr('Path Only')}
								</button>
							</div>

							{/* Photoshop-Classic Path Actions */}
							{editPath && selectedLayer && (
								<div className="border-border-subtle flex flex-col gap-1.5 border-t pt-1.5">
									<div className="flex items-center gap-1">
										<button
											type="button"
											onClick={() => void makeSelectionOp('replace')}
											className="ds-btn-primary h-6 flex-1 rounded px-2 text-[10.5px] font-medium"
										>
											{tr('Make Selection')}
										</button>
										<button
											type="button"
											title={tr('Add path to current selection')}
											onClick={() => void makeSelectionOp('add')}
											className="border-border-subtle hover:bg-hover h-6 rounded border px-1.5 text-[10px] font-medium"
										>
											{tr('+Sel')}
										</button>
										<button
											type="button"
											title={tr('Subtract path from current selection')}
											onClick={() => void makeSelectionOp('subtract')}
											className="border-border-subtle hover:bg-hover h-6 rounded border px-1.5 text-[10px] font-medium"
										>
											{tr('−Sel')}
										</button>
									</div>

									<div className="grid grid-cols-3 gap-1">
										<button
											type="button"
											onClick={() => void maskLayerBelow()}
											title={tr('Create non-destructive opacity mask on layer below')}
											className="border-border-subtle hover:bg-hover h-6 rounded border px-1 text-[10px] font-medium"
										>
											{tr('Mask Below')}
										</button>
										<button
											type="button"
											onClick={() => {
												setPenOutputMode('shape')
												updateVectorShapeSpec(
													selectedLayer.id,
													{ fillColor: shapeFill, fillOpacity: 1 },
													true
												)
												onClose()
											}}
											title={tr('Fill path interior with active fill color')}
											className="border-border-subtle hover:bg-hover h-6 rounded border px-1 text-[10px]"
										>
											{tr('Fill Path')}
										</button>
										<button
											type="button"
											onClick={() => {
												setPenOutputMode('shape')
												updateVectorShapeSpec(
													selectedLayer.id,
													{
														strokeColor: shapeStroke,
														strokeWidth: Math.max(2, shapeStrokeWidth)
													},
													true
												)
												onClose()
											}}
											title={tr('Stroke path with active stroke color & width')}
											className="border-border-subtle hover:bg-hover h-6 rounded border px-1 text-[10px]"
										>
											{tr('Stroke Path')}
										</button>
									</div>

									<div className="flex items-center justify-between gap-2">
										<label
											htmlFor="quick-path-feather"
											className="text-ink-muted flex items-center gap-1.5 text-[10px]"
										>
											<span>{tr('Feather')}</span>
											<input
												id="quick-path-feather"
												name="quickPathFeather"
												type="number"
												min={0}
												max={40}
												value={selectionFeather}
												onChange={(e) => setSelectionFeather(Number(e.target.value) || 0)}
												className="bg-well border-border-subtle font-mono-num h-5 w-11 rounded border px-1 text-[10px]"
											/>
											<span>px</span>
										</label>
										<button
											type="button"
											onClick={() => {
												setSelectedNodeIds([])
												deleteLayers([selectedLayer.id])
												onClose()
											}}
											title={tr('Delete vector path layer')}
											className="border-border-subtle hover:bg-hover text-danger h-5 rounded border px-1.5 text-[10px]"
										>
											{tr('Delete Path')}
										</button>
									</div>
								</div>
							)}

							{/* Selected Point & Handle Quick Actions */}
							{hasSelNodes && (
								<div className="border-border-subtle flex flex-col gap-1.5 border-t pt-1.5">
									<div className="ds-segmented w-full">
										{(
											[
												['corner', 'Corner'],
												['smooth', 'Smooth'],
												['symmetric', 'Sym']
											] as ReadonlyArray<[VectorAnchorKind, string]>
										).map(([kind, lbl]) => (
											<button
												key={kind}
												type="button"
												onClick={() =>
													runPathOp(
														(base) => ({
															...base,
															subPaths: base.subPaths.map((sp) => {
																let cur = sp
																for (const id of selectedNodeIds) {
																	cur = setNodeAnchorKind(cur, id, kind)
																}
																return cur
															})
														}),
														`Anchor ${kind}`
													)
												}
												className="ds-segmented-btn h-6 flex-1 text-[10px]"
											>
												{lbl}
											</button>
										))}
									</div>
									<div className="grid grid-cols-3 gap-1">
										<button
											type="button"
											onClick={() =>
												runPathOp(
													(base) => ({
														...base,
														subPaths: base.subPaths.map((sp) => {
															let cur = sp
															for (const id of selectedNodeIds) {
																cur = retractNodeHandles(cur, id, 'both')
															}
															return cur
														})
													}),
													'Retract Handles'
												)
											}
											className="border-border-subtle hover:bg-hover h-6 rounded border px-1 text-[10px]"
										>
											{tr('Sharp (0)')}
										</button>
										<button
											type="button"
											onClick={() =>
												runPathOp(
													(base) => ({
														...base,
														subPaths: base.subPaths.map((sp) => {
															let cur = sp
															for (const id of selectedNodeIds) {
																cur = equalizeNodeHandles(cur, id, 'avg')
															}
															return cur
														})
													}),
													'Equalize Handles'
												)
											}
											className="border-border-subtle hover:bg-hover h-6 rounded border px-1 text-[10px]"
										>
											{tr('Equalize')}
										</button>
										<button
											type="button"
											onClick={() =>
												runPathOp(
													(base) => autoSmoothSelectedNodes(base, selectedNodeIds),
													'Auto-Smooth'
												)
											}
											className="border-border-subtle hover:bg-hover h-6 rounded border px-1 text-[10px]"
										>
											{tr('Auto-Smooth')}
										</button>
									</div>
								</div>
							)}

							{/* Path Geometry Ops */}
							{editPath && selectedLayer && (
								<div className="border-border-subtle grid grid-cols-4 gap-1 border-t pt-1.5">
									<button
										type="button"
										onClick={() =>
											runPathOp(
												(base) => ({
													...base,
													subPaths: base.subPaths.map((sp) => ({
														...sp,
														closed: sp.nodes.length >= 2 ? !allClosed : false
													}))
												}),
												allClosed ? 'Open Path' : 'Close Path'
											)
										}
										className="border-border-subtle hover:bg-hover h-6 rounded border px-1 text-[10px]"
									>
										{allClosed ? tr('Open') : tr('Close')}
									</button>
									<button
										type="button"
										onClick={() =>
											runPathOp(
												(base) => subdivideVectorPath(base, selectedNodeIds),
												'Subdivide Path'
											)
										}
										className="border-border-subtle hover:bg-hover h-6 rounded border px-1 text-[10px]"
									>
										{tr('Subdiv')}
									</button>
									<button
										type="button"
										disabled={!hasSelNodes}
										onClick={() =>
											runPathOp(
												(base) => breakPathAtNodes(base, selectedNodeIds),
												'Break Path',
												true
											)
										}
										className="border-border-subtle hover:bg-hover h-6 rounded border px-1 text-[10px] disabled:opacity-40"
									>
										{tr('Break')}
									</button>
									<button
										type="button"
										onClick={() => {
											const res = joinSelectedEndpoints(structuredClone(editPath), selectedNodeIds)
											if (res.joined) {
												setSelectedNodeIds([])
												updateVectorPathSpec(selectedLayer.id, res.spec, {
													reframe: true,
													commit: true,
													label: 'Join Path'
												})
											}
										}}
										className="border-border-subtle hover:bg-hover h-6 rounded border px-1 text-[10px]"
									>
										{tr('Join')}
									</button>
								</div>
							)}

							{activeTool === 'pen' && (
								<div className="border-border-subtle grid grid-cols-3 gap-1 border-t pt-1.5">
									{PEN_MODES.map((m) => (
										<button
											key={m.id}
											type="button"
											aria-pressed={penMode === m.id}
											onClick={() => setPenMode(m.id)}
											className={`h-6 rounded border px-1.5 text-[10px] ${
												penMode === m.id
													? 'bg-accent-soft text-accent border-transparent font-medium'
													: 'border-border-subtle hover:bg-hover'
											}`}
										>
											{m.short}
										</button>
									))}
								</div>
							)}

							{/* Shape Fill & Stroke Styling (hidden in Path-only mode) */}
							{effectiveMode === 'shape' && (
								<div className="border-border-subtle flex flex-col gap-1.5 border-t pt-1.5">
									<div className="flex items-center justify-between gap-2">
										<label htmlFor="quick-path-fill" className="flex items-center gap-1.5">
											<span className="text-ink-muted">{tr('Fill')}</span>
											<input
												id="quick-path-fill"
												name="quickPathFill"
												type="color"
												aria-label={tr('Path fill')}
												value={
													/^#[0-9a-f]{6}$/i.test(selectedLayer?.shapeSpec?.fillColor ?? '')
														? selectedLayer!.shapeSpec!.fillColor
														: shapeFill
												}
												onChange={(e) => {
													setShapeOptions({ fill: e.target.value })
													if (selectedLayer?.shapeSpec) {
														updateVectorShapeSpec(
															selectedLayer.id,
															{ fillColor: e.target.value, fillOpacity: 1 },
															false
														)
													}
												}}
												className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
											/>
										</label>
										<label htmlFor="quick-path-stroke" className="flex items-center gap-1.5">
											<span className="text-ink-muted">{tr('Stroke')}</span>
											<input
												id="quick-path-stroke"
												name="quickPathStroke"
												type="color"
												aria-label={tr('Path stroke')}
												value={
													/^#[0-9a-f]{6}$/i.test(selectedLayer?.shapeSpec?.strokeColor ?? '')
														? selectedLayer!.shapeSpec!.strokeColor
														: shapeStroke
												}
												onChange={(e) => {
													setShapeOptions({ stroke: e.target.value })
													if (selectedLayer?.shapeSpec) {
														updateVectorShapeSpec(
															selectedLayer.id,
															{ strokeColor: e.target.value },
															false
														)
													}
												}}
												className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
											/>
										</label>
									</div>
									<StudioSlider
										label="Stroke W"
										value={selectedLayer?.shapeSpec?.strokeWidth ?? shapeStrokeWidth}
										defaultValue={2}
										min={0}
										max={32}
										step={1}
										decimals={0}
										unit="px"
										onChange={(v) => {
											setShapeOptions({ strokeWidth: v })
											if (selectedLayer?.shapeSpec) {
												updateVectorShapeSpec(selectedLayer.id, { strokeWidth: v }, false)
											}
										}}
										labelClassName="text-ink-muted w-16 shrink-0"
										readoutClassName="font-mono-num w-12 shrink-0 text-right"
									/>
								</div>
							)}

							{selectedLayer?.shapeSpec && selectedLayer.shapeSpec.kind !== 'path' && (
								<button
									type="button"
									onClick={() => {
										convertLayerShapeToPath(selectedLayer.id)
										onClose()
									}}
									className="border-border-subtle hover:bg-hover h-6 rounded border text-[10.5px] font-medium"
								>
									{tr('Convert Shape to Bezier Path')}
								</button>
							)}

							{effectiveMode === 'shape' && (
								<div className="grid grid-cols-4 gap-1">
									{VECTOR_BOOLEAN_OPS.map((op) => (
										<button
											key={op.id}
											type="button"
											onClick={() => {
												applyVectorBoolean(op.id)
												onClose()
											}}
											className="border-border-subtle hover:bg-hover h-6 rounded border px-1 text-[10px]"
										>
											{op.short}
										</button>
									))}
								</div>
							)}
						</div>
					)
				})()}

			{/* Hand / Zoom */}
			{(activeTool === 'hand' || activeTool === 'zoom') && (
				<div className="flex flex-col gap-2">
					<div className="flex items-center justify-between text-[11px]">
						<span className="text-ink-muted">{tr('Zoom')}</span>
						<span className="font-mono-num font-medium">{Math.round(zoom * 100)}%</span>
					</div>
					<div className="grid grid-cols-4 gap-1">
						<button
							type="button"
							onClick={() => {
								requestFitView()
								onClose()
							}}
							className="border-border-subtle hover:bg-hover h-6 rounded border"
						>
							{tr('Fit')}
						</button>
						<button
							type="button"
							onClick={() => {
								stepActiveViewportZoom(1, true)
								onClose()
							}}
							className="border-border-subtle hover:bg-hover h-6 rounded border"
						>
							100%
						</button>
						<button
							type="button"
							onClick={() => {
								stepActiveViewportZoom(2, true)
								onClose()
							}}
							className="border-border-subtle hover:bg-hover h-6 rounded border"
						>
							200%
						</button>
						<button
							type="button"
							onClick={() => {
								stepActiveViewportZoom(4, true)
								onClose()
							}}
							className="border-border-subtle hover:bg-hover h-6 rounded border"
						>
							400%
						</button>
					</div>
				</div>
			)}

			{/* Eyedropper */}
			{activeTool === 'pixel-pencil' && (
				<div className="flex flex-col gap-2">
					<div className="ds-segmented w-full">
						{([1, 2] as const).map((sz) => (
							<button
								key={sz}
								type="button"
								aria-pressed={pixelPencilSize === sz}
								onClick={() => setPixelPencilOptions({ size: sz })}
								className="ds-segmented-btn h-6 flex-1 text-[10.5px]"
							>
								{sz === 1 ? tr('1×1 px') : tr('2×2 px')}
							</button>
						))}
					</div>
					<div className="flex items-center justify-between gap-2">
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								type="checkbox"
								checked={pixelPerfectMode}
								onChange={(e) => setPixelPencilOptions({ pixelPerfect: e.target.checked })}
							/>
							<span>{tr('Pixel-Perfect')}</span>
						</label>
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								type="checkbox"
								checked={pixelMirrorX}
								onChange={(e) => setPixelPencilOptions({ mirrorX: e.target.checked })}
							/>
							<span>{tr('Mirror-X')}</span>
						</label>
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								type="checkbox"
								checked={pixelGridVisible}
								onChange={(e) => setPixelPencilOptions({ gridVisible: e.target.checked })}
							/>
							<span>{tr('Grid')}</span>
						</label>
					</div>
					<label className="flex items-center justify-between">
						<span className="text-ink-muted">{tr('Pixel Color')}</span>
						<input
							type="color"
							aria-label={t('brushColor')}
							value={brushColor}
							onChange={(e) => setBrush({ color: e.target.value })}
							className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
						/>
					</label>
				</div>
			)}

			{(activeTool === 'heal' || activeTool === 'clone') && (
				<div className="flex flex-col gap-2">
					{activeTool === 'heal' && (
						<div className="ds-segmented w-full">
							{HEAL_MODES.map((m) => (
								<button
									key={m.id}
									type="button"
									aria-pressed={healMode === m.id}
									onClick={() => setRetouchOptions({ healMode: m.id })}
									className="ds-segmented-btn h-6 flex-1 text-[10.5px]"
								>
									{tr(m.short)}
								</button>
							))}
						</div>
					)}
					<StudioSlider
						label={t('brushSize')}
						value={brushSize}
						defaultValue={36}
						min={2}
						max={adaptiveBrushMax}
						step={1}
						curve={BRUSH_SLIDER_CURVE}
						decimals={0}
						unit="px"
						onChange={(v) => setBrush({ size: v })}
						labelClassName="text-ink-muted w-16 shrink-0"
						readoutClassName="font-mono-num w-12 shrink-0 text-right"
					/>
					<StudioSlider
						label={t('hardness')}
						value={brushHardness}
						defaultValue={0.65}
						min={0}
						max={1}
						step={0.01}
						displayScale={100}
						decimals={0}
						unit="%"
						onChange={(v) => setBrush({ hardness: v })}
						labelClassName="text-ink-muted w-16 shrink-0"
						readoutClassName="font-mono-num w-12 shrink-0 text-right"
					/>
					<div className="grid grid-cols-2 gap-1.5">
						<select
							aria-label={tr('Retouch sample layers')}
							value={retouchSampleMode}
							onChange={(e) =>
								setRetouchOptions({
									retouchSampleMode: e.target
										.value as import('../../../lib/types').RetouchSampleMode
								})
							}
							className="ds-select h-6 px-1.5 text-[10.5px]"
						>
							<option value="current">{tr('Current')}</option>
							<option value="current-and-below">{tr('Below')}</option>
							<option value="all">{tr('All')}</option>
						</select>
						<select
							aria-label={tr('Retouch blend mode')}
							value={retouchBlendMode}
							onChange={(e) =>
								setRetouchOptions({
									retouchBlendMode: e.target.value as import('../../../lib/types').RetouchBlendMode
								})
							}
							className="ds-select h-6 px-1.5 text-[10.5px]"
						>
							<option value="normal">{tr('Normal')}</option>
							<option value="replace">{tr('Replace')}</option>
							<option value="lighten">{tr('Lighten')}</option>
							<option value="darken">{tr('Darken')}</option>
						</select>
					</div>
					{activeTool === 'heal' && (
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
							readoutClassName="font-mono-num w-12 shrink-0 text-right"
						/>
					)}
					{(activeTool === 'clone' || healMode === 'heal-brush') && (
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								type="checkbox"
								checked={cloneAligned}
								onChange={(e) => setRetouchOptions({ cloneAligned: e.target.checked })}
							/>
							<span>{tr('Aligned offset (Alt+Click source)')}</span>
						</label>
					)}
					<label className="flex cursor-pointer items-center gap-1.5">
						<input
							type="checkbox"
							checked={visualizeSpots.enabled}
							onChange={(e) => setRetouchOptions({ visualizeSpots: { enabled: e.target.checked } })}
						/>
						<span>{tr('Visualize Spots')}</span>
					</label>
				</div>
			)}

			{activeTool === 'tone-brush' && (
				<div className="flex flex-col gap-2">
					<div className="ds-segmented w-full">
						{TONE_BRUSH_MODES.map((m) => (
							<button
								key={m.id}
								type="button"
								aria-pressed={toneBrushMode === m.id}
								onClick={() => setRetouchOptions({ toneBrushMode: m.id })}
								className="ds-segmented-btn h-6 flex-1 text-[10.5px]"
							>
								{m.short}
							</button>
						))}
					</div>
					{toneBrushMode !== 'sponge' ? (
						<div className="ds-segmented w-full">
							{(['shadows', 'midtones', 'highlights'] as const).map((rng) => (
								<button
									key={rng}
									type="button"
									aria-pressed={toneBrushRange === rng}
									onClick={() => setRetouchOptions({ toneBrushRange: rng })}
									className="ds-segmented-btn h-6 flex-1 text-[10.5px] capitalize"
								>
									{rng}
								</button>
							))}
						</div>
					) : (
						<div className="ds-segmented w-full">
							<button
								type="button"
								aria-pressed={!spongeSaturate}
								onClick={() => setRetouchOptions({ spongeSaturate: false })}
								className="ds-segmented-btn h-6 flex-1 text-[10.5px]"
							>
								{tr('Desaturate')}
							</button>
							<button
								type="button"
								aria-pressed={spongeSaturate}
								onClick={() => setRetouchOptions({ spongeSaturate: true })}
								className="ds-segmented-btn h-6 flex-1 text-[10.5px]"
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
						max={adaptiveBrushMax}
						step={1}
						curve={BRUSH_SLIDER_CURVE}
						decimals={0}
						unit="px"
						onChange={(v) => setBrush({ size: v })}
						labelClassName="text-ink-muted w-16 shrink-0"
						readoutClassName="font-mono-num w-12 shrink-0 text-right"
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
						labelClassName="text-ink-muted w-16 shrink-0"
						readoutClassName="font-mono-num w-12 shrink-0 text-right"
					/>
					{toneBrushMode !== 'sponge' && (
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								type="checkbox"
								checked={toneProtectTones}
								onChange={(e) => setRetouchOptions({ toneProtectTones: e.target.checked })}
							/>
							<span>{tr('Protect Tones')}</span>
						</label>
					)}
				</div>
			)}

			{activeTool === 'eyedropper' && (
				<div className="flex flex-col gap-2">
					<div className="flex items-center justify-between gap-2">
						<div className="flex items-center gap-1.5">
							<span
								className="border-border-strong inline-block h-4 w-4 rounded border"
								style={{ background: eyedropperHex ?? brushColor }}
							/>
							<span className="font-mono-num">{eyedropperHex ?? brushColor}</span>
						</div>
						<button
							type="button"
							onClick={() => {
								const hex = eyedropperHex ?? brushColor
								void navigator.clipboard?.writeText(hex)
								showToast(`Copied ${hex}`, 'info')
								onClose()
							}}
							className="border-border-subtle hover:bg-hover flex h-6 items-center gap-1 rounded border px-2"
						>
							<Copy className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Copy')}</span>
						</button>
					</div>
					<div className="flex gap-1.5">
						<button
							type="button"
							onClick={() => {
								if (eyedropperHex) setBrush({ color: eyedropperHex })
								onClose()
							}}
							className="border-border-subtle hover:bg-hover h-6 flex-1 rounded border"
						>
							{tr('To Brush')}
						</button>
						<button
							type="button"
							onClick={() => {
								if (eyedropperHex) {
									setShapeOptions({ fill: eyedropperHex })
									recolorSelectedVectorTargets(eyedropperHex, 'fill', true)
								}
								onClose()
							}}
							className="border-border-subtle hover:bg-hover h-6 flex-1 rounded border"
						>
							{tr('To Shape')}
						</button>
					</div>
				</div>
			)}
		</div>
	)
}
