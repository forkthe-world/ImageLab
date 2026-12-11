// Top Tool Options Bar (Photoshop Style)
// --------------------------------------
// Description: Dedicated horizontal bar beneath ActionBar showing live, tailored properties
// for whichever of the 15 studio tools is currently active, plus persistent active-selection actions.

import {
	AlignCenter,
	AlignCenterHorizontal,
	AlignCenterVertical,
	AlignEndHorizontal,
	AlignEndVertical,
	AlignHorizontalSpaceAround,
	AlignLeft,
	AlignRight,
	AlignStartHorizontal,
	AlignStartVertical,
	AlignVerticalSpaceAround,
	ArrowLeftRight,
	Copy,
	Crop,
	FlipHorizontal2,
	FlipVertical2,
	Grid,
	Italic,
	Minus,
	Plus,
	SplitSquareHorizontal,
	X
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { CROP_ASPECT_PRESETS, type CropAspectPreset } from '../../lib/canvasCrop'
import { useT } from '../../lib/i18n'
import { normalizeSelectedIds } from '../../lib/layerSelection'
import type { BrushPresetId, Light3D, SymmetryMode, VectorShapeKind } from '../../lib/types'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { MarqueeShapeIcon, ToolIcon } from './StudioIcons'
import { StudioSlider } from './StudioSlider'
import { BRUSH_PRESETS, MARQUEE_SHAPES, SHAPE_KINDS } from './toolVariants'
import { stepActiveViewportZoom } from './Viewport'

const FONT_FAMILIES = [
	'DM Serif Display',
	'Libre Baskerville',
	'Raleway',
	'Source Code Pro',
	'sans-serif'
] as const

export function ToolOptionsBar() {
	const t = useT()
	const activeTool = useStudioStore((s) => s.activeTool)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)
	const settings = useStudioStore((s) => s.settings)

	const marqueeShape = useStudioStore((s) => s.marqueeShape)
	const activeSelection = useStudioStore((s) => s.activeSelection)
	const cropRect = useStudioStore((s) => s.cropRect)
	const cropAspect = useStudioStore((s) => s.cropAspect)
	const brushSize = useStudioStore((s) => s.brushSize)
	const brushHardness = useStudioStore((s) => s.brushHardness)
	const brushOpacity = useStudioStore((s) => s.brushOpacity)
	const brushColor = useStudioStore((s) => s.brushColor)
	const brushSecondaryColor = useStudioStore((s) => s.brushSecondaryColor)
	const brushPreset = useStudioStore((s) => s.brushPreset)
	const symmetryMode = useStudioStore((s) => s.symmetryMode)
	const doodleColor = useStudioStore((s) => s.doodleColor)
	const shapeKind = useStudioStore((s) => s.shapeKind)
	const shapeDrawMode = useStudioStore((s) => s.shapeDrawMode)
	const shapeFill = useStudioStore((s) => s.shapeFill)
	const shapeFill2 = useStudioStore((s) => s.shapeFill2)
	const shapeUseGradient = useStudioStore((s) => s.shapeUseGradient)
	const shapeStroke = useStudioStore((s) => s.shapeStroke)
	const shapeStrokeWidth = useStudioStore((s) => s.shapeStrokeWidth)
	const selectedLightId = useStudioStore((s) => s.selectedLightId)
	const eyedropperHex = useStudioStore((s) => s.eyedropperHex)
	const wipeEnabled = useStudioStore((s) => s.wipeEnabled)
	const wipeMode = useStudioStore((s) => s.wipeMode)
	const wipeX = useStudioStore((s) => s.wipeX)
	const zoom = useStudioStore((s) => s.zoom)

	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const setMarqueeShape = useStudioStore((s) => s.setMarqueeShape)
	const setCropRect = useStudioStore((s) => s.setCropRect)
	const setCropAspect = useStudioStore((s) => s.setCropAspect)
	const applyActiveCrop = useStudioStore((s) => s.applyActiveCrop)
	const cancelActiveCrop = useStudioStore((s) => s.cancelActiveCrop)
	const trimCropToVisible = useStudioStore((s) => s.trimCropToVisible)
	const setActiveSelection = useStudioStore((s) => s.setActiveSelection)
	const applySelectionToMask = useStudioStore((s) => s.applySelectionToMask)
	const clearSelectedRegion = useStudioStore((s) => s.clearSelectedRegion)
	const fillSelectedRegion = useStudioStore((s) => s.fillSelectedRegion)
	const duplicateSelectionToLayer = useStudioStore((s) => s.duplicateSelectionToLayer)
	const setBrush = useStudioStore((s) => s.setBrush)
	const swapBrushColors = useStudioStore((s) => s.swapBrushColors)
	const addBlankPaintLayer = useStudioStore((s) => s.addBlankPaintLayer)
	const clearDoodle = useStudioStore((s) => s.clearDoodle)
	const updateLayer = useStudioStore((s) => s.updateLayer)
	const updateTextStyle = useStudioStore((s) => s.updateTextStyle)
	const addTextLayer = useStudioStore((s) => s.addTextLayer)
	const invertLayerMask = useStudioStore((s) => s.invertLayerMask)
	const clearLayerMask = useStudioStore((s) => s.clearLayerMask)
	const setShapeOptions = useStudioStore((s) => s.setShapeOptions)
	const updateVectorShapeSpec = useStudioStore((s) => s.updateVectorShapeSpec)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const setPatternDialogOpen = useStudioStore((s) => s.setPatternDialogOpen)
	const alignSelectedLayers = useStudioStore((s) => s.alignSelectedLayers)
	const distributeSelectedLayers = useStudioStore((s) => s.distributeSelectedLayers)
	const centerLayers = useStudioStore((s) => s.centerLayers)
	const flipLayers = useStudioStore((s) => s.flipLayers)
	const setCropDialogOpen = useStudioStore((s) => s.setCropDialogOpen)
	const requestFitView = useStudioStore((s) => s.requestFitView)
	const updateRelight = useStudioStore((s) => s.updateRelight)
	const updateLight = useStudioStore((s) => s.updateLight)
	const addLight = useStudioStore((s) => s.addLight)
	const setWipeEnabled = useStudioStore((s) => s.setWipeEnabled)
	const setWipeMode = useStudioStore((s) => s.setWipeMode)
	const setWipeX = useStudioStore((s) => s.setWipeX)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const showToast = useStudioStore((s) => s.showToast)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)
	const selectedLight =
		activeDoc.relight.lights.find((l) => l.id === selectedLightId) ?? activeDoc.relight.lights[0]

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

	const [cropDraftW, setCropDraftW] = useState('')
	const [cropDraftH, setCropDraftH] = useState('')
	const cropWidthVal = cropRect?.width ?? activeDoc.width
	const cropHeightVal = cropRect?.height ?? activeDoc.height
	useEffect(() => {
		setCropDraftW(String(Math.round(cropWidthVal)))
		setCropDraftH(String(Math.round(cropHeightVal)))
	}, [cropWidthVal, cropHeightVal])

	const commitCropDim = (axis: 'width' | 'height', raw: string, clampOnInvalid: boolean) => {
		const base = cropRect ?? { x: 0, y: 0, width: activeDoc.width, height: activeDoc.height }
		const parsed = Number.parseInt(raw, 10)
		if (!Number.isFinite(parsed)) {
			if (clampOnInvalid) {
				setCropDraftW(String(Math.round(base.width)))
				setCropDraftH(String(Math.round(base.height)))
			}
			return
		}
		if (!clampOnInvalid && (parsed < 64 || parsed > 16384)) return
		const clamped = Math.max(64, Math.min(16384, parsed))
		setCropRect({ ...base, [axis]: clamped })
		if (clampOnInvalid) {
			if (axis === 'width') setCropDraftW(String(clamped))
			else setCropDraftH(String(clamped))
		}
	}

	const toolBadgeLabel = (() => {
		switch (activeTool) {
			case 'select':
				return t('toolSelect')
			case 'marquee':
				return MARQUEE_SHAPES.find((m) => m.id === marqueeShape)?.short ?? 'Marquee'
			case 'crop':
				return t('cropTab')
			case 'hand':
				return t('toolHand')
			case 'zoom':
				return t('toolZoom')
			case 'paint':
				return `${t('toolPaint')} · ${brushPreset}`
			case 'mask-brush':
				return t('toolMaskBrush')
			case 'mask-eraser':
				return t('toolMaskEraser')
			case 'doodle':
				return t('toolDoodle')
			case 'shape':
				return SHAPE_KINDS.find((s) => s.id === shapeKind)?.label ?? t('toolShape')
			case 'cutout':
				return t('toolCutout')
			case 'text':
				return t('toolText')
			case 'light':
				return t('toolLight')
			case 'eyedropper':
				return t('toolEyedropper')
			case 'wipe':
				return t('toolWipe')
		}
	})()

	const runQuickAi = (action: 'cutout' | 'explode') => {
		void executeAiAction({
			action,
			prompt:
				action === 'explode'
					? 'Decompose this image into cleanly separated background and foreground layers.'
					: 'the main foreground subject',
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

	const selectionActions = activeSelection && (
		<>
			<span className="text-ink-muted font-mono-num text-[10px] whitespace-nowrap">
				{activeSelection.width}×{activeSelection.height}
			</span>
			<button
				type="button"
				onClick={() => void fillSelectedRegion()}
				title="Fill selection with brush color (Alt+Del)"
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				Fill
			</button>
			<button
				type="button"
				onClick={() => void clearSelectedRegion()}
				title="Clear pixels inside selection (Del)"
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				Clear
			</button>
			<button
				type="button"
				onClick={() => void duplicateSelectionToLayer()}
				title="Copy selection to new layer (Ctrl+J)"
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				To Layer
			</button>
			<button
				type="button"
				onClick={() => applySelectionToMask('opacity')}
				title="Convert selection to layer mask"
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				To Mask
			</button>
			<button
				type="button"
				onClick={() => setActiveSelection(null)}
				title="Deselect (Ctrl+D / Esc)"
				aria-label="Deselect"
				className="hover:bg-hover text-ink-muted rounded p-1"
			>
				<X className="h-3 w-3" aria-hidden="true" />
			</button>
		</>
	)

	return (
		<div
			role="toolbar"
			aria-label="Tool options"
			className="bg-surface border-border-subtle flex h-8 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b px-2.5 text-xs select-none"
		>
			<div className="flex min-w-0 items-center gap-2">
				{/* Active Tool Identity Chip */}
				<div className="text-ink flex shrink-0 items-center gap-1.5 text-[11px] font-medium capitalize">
					{activeTool === 'marquee' ? (
						<MarqueeShapeIcon shape={marqueeShape} className="text-accent h-3.5 w-3.5" />
					) : (
						<ToolIcon tool={activeTool} className="h-3.5 w-3.5" />
					)}
					<span className="whitespace-nowrap">{toolBadgeLabel}</span>
				</div>

				<span
					role="separator"
					aria-orientation="vertical"
					className="bg-border-subtle h-4 w-px shrink-0"
				/>

				{/* Select / Move */}
				{activeTool === 'select' && (
					<div className="flex items-center gap-1.5">
						{selectedIds.length > 0 && (
							<>
								<div className="ds-segmented">
									<button
										type="button"
										className="ds-chrome-toggle"
										title={t('alignLeft')}
										aria-label={t('alignLeft')}
										onClick={() => alignSelectedLayers('left')}
									>
										<AlignStartVertical className="h-3.5 w-3.5" aria-hidden="true" />
									</button>
									<button
										type="button"
										className="ds-chrome-toggle"
										title={t('alignCenterH')}
										aria-label={t('alignCenterH')}
										onClick={() => alignSelectedLayers('center-h')}
									>
										<AlignCenterVertical className="h-3.5 w-3.5" aria-hidden="true" />
									</button>
									<button
										type="button"
										className="ds-chrome-toggle"
										title={t('alignRight')}
										aria-label={t('alignRight')}
										onClick={() => alignSelectedLayers('right')}
									>
										<AlignEndVertical className="h-3.5 w-3.5" aria-hidden="true" />
									</button>
									<button
										type="button"
										className="ds-chrome-toggle"
										title={t('alignTop')}
										aria-label={t('alignTop')}
										onClick={() => alignSelectedLayers('top')}
									>
										<AlignStartHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
									</button>
									<button
										type="button"
										className="ds-chrome-toggle"
										title={t('alignCenterV')}
										aria-label={t('alignCenterV')}
										onClick={() => alignSelectedLayers('center-v')}
									>
										<AlignCenterHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
									</button>
									<button
										type="button"
										className="ds-chrome-toggle"
										title={t('alignBottom')}
										aria-label={t('alignBottom')}
										onClick={() => alignSelectedLayers('bottom')}
									>
										<AlignEndHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
									</button>
									<button
										type="button"
										disabled={selectedIds.length < 3}
										className="ds-chrome-toggle disabled:opacity-35"
										title={t('distributeH')}
										aria-label={t('distributeH')}
										onClick={() => distributeSelectedLayers('h')}
									>
										<AlignHorizontalSpaceAround className="h-3.5 w-3.5" aria-hidden="true" />
									</button>
									<button
										type="button"
										disabled={selectedIds.length < 3}
										className="ds-chrome-toggle disabled:opacity-35"
										title={t('distributeV')}
										aria-label={t('distributeV')}
										onClick={() => distributeSelectedLayers('v')}
									>
										<AlignVerticalSpaceAround className="h-3.5 w-3.5" aria-hidden="true" />
									</button>
								</div>
								<button
									type="button"
									onClick={() => flipLayers(selectedIds, 'h')}
									title={t('flipH')}
									aria-label={t('flipH')}
									className="hover:bg-hover border-border-subtle h-6 rounded border px-1.5"
								>
									<FlipHorizontal2 className="h-3 w-3" aria-hidden="true" />
								</button>
								<button
									type="button"
									onClick={() => flipLayers(selectedIds, 'v')}
									title={t('flipV')}
									aria-label={t('flipV')}
									className="hover:bg-hover border-border-subtle h-6 rounded border px-1.5"
								>
									<FlipVertical2 className="h-3 w-3" aria-hidden="true" />
								</button>
								<button
									type="button"
									onClick={() => centerLayers(selectedIds)}
									className="hover:bg-hover border-border-subtle h-6 rounded border px-2 text-[11px] whitespace-nowrap"
								>
									Center
								</button>
							</>
						)}
						{selectedLayer && selectedIds.length === 1 && (
							<span className="text-ink-muted font-mono-num hidden text-[10px] whitespace-nowrap lg:inline">
								X:{Math.round(selectedLayer.x)} Y:{Math.round(selectedLayer.y)} ·{' '}
								{Math.round(selectedLayer.width * Math.abs(selectedLayer.scaleX))}×
								{Math.round(selectedLayer.height * Math.abs(selectedLayer.scaleY))} ·{' '}
								{Math.round(selectedLayer.rotation)}°
							</span>
						)}
						<button
							type="button"
							onClick={() => setActiveTool('crop')}
							title={`${t('cropTab')} (C)`}
							className="hover:bg-hover border-border-subtle flex h-6 items-center gap-1 rounded border px-2 text-[11px] whitespace-nowrap"
						>
							<Crop className="h-3 w-3" aria-hidden="true" />
							<span>{t('cropTab')}</span>
						</button>
						<button
							type="button"
							onClick={() => setPatternDialogOpen(true)}
							title={t('patternMakerTitle')}
							className="hover:bg-hover border-border-subtle flex h-6 items-center gap-1 rounded border px-2 text-[11px] whitespace-nowrap"
						>
							<Grid className="h-3 w-3" aria-hidden="true" />
							<span>Pattern</span>
						</button>
					</div>
				)}

				{/* Marquee / Lasso Selection */}
				{activeTool === 'marquee' && (
					<div className="flex items-center gap-1.5">
						<div className="ds-segmented">
							{MARQUEE_SHAPES.map((m) => (
								<button
									key={m.id}
									type="button"
									aria-pressed={marqueeShape === m.id}
									onClick={() => setMarqueeShape(m.id)}
									className="ds-segmented-btn h-6 gap-1 px-2 text-[11px]"
								>
									<MarqueeShapeIcon shape={m.id} className="h-3 w-3" />
									<span>{m.short}</span>
								</button>
							))}
						</div>
						{selectionActions ?? (
							<span className="text-ink-muted text-[11px] whitespace-nowrap">
								{marqueeShape === 'lasso'
									? 'Drag freehand loop to select · Shift+M switch mode'
									: 'Drag to select · Shift square · Alt center · Shift+M switch mode'}
							</span>
						)}
					</div>
				)}

				{/* Crop Canvas */}
				{activeTool === 'crop' && (
					<div className="flex items-center gap-1.5">
						<label className="flex items-center gap-1">
							<span className="text-ink-muted text-[11px]">Ratio</span>
							<select
								value={cropAspect}
								aria-label="Crop aspect ratio"
								onChange={(e) => setCropAspect(e.target.value as CropAspectPreset)}
								className="bg-well border-border-subtle h-6 rounded border px-1.5 text-[11px]"
							>
								{CROP_ASPECT_PRESETS.map((p) => (
									<option key={p.id} value={p.id}>
										{p.label}
									</option>
								))}
							</select>
						</label>
						<label className="flex items-center gap-1">
							<span className="text-ink-muted text-[11px]">W</span>
							<input
								type="number"
								min={64}
								max={16384}
								aria-label="Crop width in pixels"
								value={cropDraftW}
								onChange={(e) => {
									setCropDraftW(e.target.value)
									commitCropDim('width', e.target.value, false)
								}}
								onBlur={() => commitCropDim('width', cropDraftW, true)}
								onKeyDown={(e) => {
									if (e.key === 'Enter') {
										e.preventDefault()
										commitCropDim('width', cropDraftW, true)
									}
								}}
								className="bg-well border-border-subtle font-mono-num h-6 w-16 rounded border px-1.5 text-[11px]"
							/>
						</label>
						<label className="flex items-center gap-1">
							<span className="text-ink-muted text-[11px]">H</span>
							<input
								type="number"
								min={64}
								max={16384}
								aria-label="Crop height in pixels"
								value={cropDraftH}
								onChange={(e) => {
									setCropDraftH(e.target.value)
									commitCropDim('height', e.target.value, false)
								}}
								onBlur={() => commitCropDim('height', cropDraftH, true)}
								onKeyDown={(e) => {
									if (e.key === 'Enter') {
										e.preventDefault()
										commitCropDim('height', cropDraftH, true)
									}
								}}
								className="bg-well border-border-subtle font-mono-num h-6 w-16 rounded border px-1.5 text-[11px]"
							/>
						</label>
						<button
							type="button"
							onClick={trimCropToVisible}
							title="Fit crop frame tightly to visible layers"
							className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
						>
							Trim
						</button>
						<button
							type="button"
							onClick={() => {
								setCropRect({ x: 0, y: 0, width: activeDoc.width, height: activeDoc.height })
								setCropAspect('free')
							}}
							title="Reset crop frame to current canvas"
							className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
						>
							Reset
						</button>
						<button
							type="button"
							onClick={() => setCropDialogOpen(true)}
							title={t('cropResizeTitle')}
							className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
						>
							Resize…
						</button>
						<span
							role="separator"
							aria-orientation="vertical"
							className="bg-border-subtle mx-0.5 h-4 w-px shrink-0"
						/>
						<button
							type="button"
							onClick={cancelActiveCrop}
							title="Cancel crop (Esc)"
							className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
						>
							Cancel
						</button>
						<button
							type="button"
							onClick={applyActiveCrop}
							title="Apply non-destructive canvas crop (Enter)"
							className="ds-btn ds-btn-primary h-6 px-2.5 text-[11px] whitespace-nowrap"
						>
							Apply
						</button>
					</div>
				)}

				{/* Hand / Zoom */}
				{(activeTool === 'hand' || activeTool === 'zoom') && (
					<div className="flex items-center gap-1.5">
						<button
							type="button"
							aria-label="Zoom out"
							onClick={() => stepActiveViewportZoom(0.8)}
							className="hover:bg-hover border-border-subtle h-6 rounded border px-1.5"
						>
							<Minus className="h-3 w-3" aria-hidden="true" />
						</button>
						<span className="font-mono-num w-11 text-center text-[11px]">
							{Math.round(zoom * 100)}%
						</span>
						<button
							type="button"
							aria-label="Zoom in"
							onClick={() => stepActiveViewportZoom(1.25)}
							className="hover:bg-hover border-border-subtle h-6 rounded border px-1.5"
						>
							<Plus className="h-3 w-3" aria-hidden="true" />
						</button>
						<button
							type="button"
							onClick={() => stepActiveViewportZoom(1, true)}
							className="hover:bg-hover border-border-subtle h-6 rounded border px-2 text-[11px]"
						>
							100%
						</button>
						<button
							type="button"
							onClick={requestFitView}
							className="hover:bg-hover border-border-subtle h-6 rounded border px-2 text-[11px] whitespace-nowrap"
						>
							Fit Screen
						</button>
					</div>
				)}

				{/* Paint / Mask Brush / Mask Eraser / Doodle */}
				{(activeTool === 'paint' ||
					activeTool === 'mask-brush' ||
					activeTool === 'mask-eraser' ||
					activeTool === 'doodle') && (
					<div className="flex items-center gap-2">
						{activeTool === 'paint' && (
							<>
								<div className="flex items-center gap-1">
									<input
										type="color"
										aria-label={t('brushColor')}
										title="Foreground color (Alt+Click canvas to pick)"
										value={brushColor}
										onChange={(e) => setBrush({ color: e.target.value })}
										className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
									/>
									<button
										type="button"
										onClick={swapBrushColors}
										title="Swap foreground / secondary color (X)"
										aria-label="Swap brush colors"
										className="hover:bg-hover text-ink-muted rounded p-0.5"
									>
										<ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
									</button>
									<input
										type="color"
										aria-label="Secondary brush color"
										title="Secondary color (X to swap)"
										value={brushSecondaryColor}
										onChange={(e) => setBrush({ secondaryColor: e.target.value })}
										className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent opacity-80"
									/>
								</div>
								<select
									value={brushPreset}
									aria-label={t('brushPreset')}
									onChange={(e) => setBrush({ preset: e.target.value as BrushPresetId })}
									className="bg-well border-border-subtle h-6 rounded border px-1.5 text-[11px]"
								>
									{BRUSH_PRESETS.map((p) => (
										<option key={p.id} value={p.id}>
											{p.label.replace(' Brush', '')}
										</option>
									))}
								</select>
							</>
						)}
						{activeTool === 'doodle' && (
							<input
								type="color"
								aria-label="Doodle ink color"
								value={doodleColor}
								onChange={(e) => setBrush({ doodleColor: e.target.value })}
								className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
							/>
						)}
						<StudioSlider
							label={t('brushSize')}
							value={brushSize}
							defaultValue={42}
							min={4}
							max={180}
							step={1}
							decimals={0}
							unit="px"
							onChange={(v) => setBrush({ size: v })}
							className="flex items-center gap-1.5 text-[11px]"
							labelClassName="text-ink-muted shrink-0"
							trackClassName="w-20"
							readoutClassName="font-mono-num w-9 text-right"
						/>
						{activeTool !== 'doodle' && (
							<>
								<StudioSlider
									label={t('hardness')}
									value={brushHardness}
									defaultValue={0.72}
									min={0.05}
									max={1}
									step={0.05}
									displayScale={100}
									decimals={0}
									unit="%"
									onChange={(v) => setBrush({ hardness: v })}
									className="flex items-center gap-1.5 text-[11px]"
									labelClassName="text-ink-muted shrink-0"
									trackClassName="w-14"
									readoutClassName="font-mono-num w-8 text-right"
								/>
								<StudioSlider
									label={t('opacity')}
									value={brushOpacity}
									defaultValue={1}
									min={0.1}
									max={1}
									step={0.05}
									displayScale={100}
									decimals={0}
									unit="%"
									onChange={(v) => setBrush({ opacity: v })}
									className="flex items-center gap-1.5 text-[11px]"
									labelClassName="text-ink-muted shrink-0"
									trackClassName="w-14"
									readoutClassName="font-mono-num w-8 text-right"
								/>
							</>
						)}
						{activeTool === 'paint' ? (
							<>
								<label className="flex items-center gap-1">
									<span className="text-ink-muted">{t('symmetryLabel')}</span>
									<select
										value={symmetryMode}
										onChange={(e) => setBrush({ symmetry: e.target.value as SymmetryMode })}
										className="bg-well border-border-subtle h-6 rounded border px-1.5 text-[11px]"
									>
										<option value="none">Off</option>
										<option value="vertical">Vert</option>
										<option value="horizontal">Horiz</option>
										<option value="quad">Quad</option>
										<option value="radial-6">6-Fold</option>
									</select>
								</label>
								<button
									type="button"
									onClick={addBlankPaintLayer}
									className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
								>
									{t('newPaintLayer')}
								</button>
							</>
						) : activeTool === 'doodle' ? (
							<button
								type="button"
								onClick={clearDoodle}
								className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px]"
							>
								{t('clearDoodle')}
							</button>
						) : (
							selectedLayer && (
								<>
									<button
										type="button"
										onClick={() =>
											updateLayer(selectedLayer.id, {
												maskMode: selectedLayer.maskMode === 'opacity' ? 'ai-edit' : 'opacity'
											})
										}
										className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
									>
										{selectedLayer.maskMode === 'opacity' ? t('maskModeOpacity') : t('maskModeAi')}
									</button>
									<button
										type="button"
										onClick={() => invertLayerMask(selectedLayer.id)}
										className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px]"
									>
										{t('invertMask')}
									</button>
									<button
										type="button"
										onClick={() => clearLayerMask(selectedLayer.id)}
										className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px]"
									>
										{t('clearMask')}
									</button>
								</>
							)
						)}
					</div>
				)}

				{/* Vector Shape */}
				{activeTool === 'shape' &&
					(() => {
						const spec = selectedLayer?.shapeSpec
						const curKind = spec?.kind ?? shapeKind
						const curFill = spec?.fillColor ?? shapeFill
						const curFill2 = spec?.fillColor2 ?? shapeFill2
						const curGrad = Boolean(spec?.useGradient ?? shapeUseGradient)
						const curStroke = spec?.strokeColor ?? shapeStroke
						const curStrokeW = spec?.strokeWidth ?? shapeStrokeWidth

						const patchShape = (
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
								updateVectorShapeSpec(selectedLayer.id, patch, commit)
							}
						}

						return (
							<div className="flex items-center gap-2">
								<div className="ds-segmented" role="group" aria-label="Shape output mode">
									<button
										type="button"
										aria-pressed={shapeDrawMode === 'layer'}
										title="Create editable vector shape layer"
										onClick={() => setShapeOptions({ drawMode: 'layer' })}
										className="ds-segmented-btn h-6 px-2 text-[11px]"
									>
										Layer
									</button>
									<button
										type="button"
										aria-pressed={shapeDrawMode === 'pixels'}
										title="Stamp shape directly into selected layer pixels"
										onClick={() => setShapeOptions({ drawMode: 'pixels' })}
										className="ds-segmented-btn h-6 px-2 text-[11px]"
									>
										Pixels
									</button>
								</div>
								<select
									value={curKind}
									aria-label={t('shapeKind')}
									onChange={(e) => patchShape({ kind: e.target.value as VectorShapeKind }, true)}
									className="bg-well border-border-subtle h-6 rounded border px-1.5 text-[11px]"
								>
									{SHAPE_KINDS.map((s) => (
										<option key={s.id} value={s.id}>
											{s.label}
										</option>
									))}
								</select>
								{spec && curKind === 'rounded-rect' && (
									<StudioSlider
										label="Radius"
										value={spec.cornerRadius ?? 24}
										defaultValue={24}
										min={0}
										max={120}
										step={1}
										decimals={0}
										unit="px"
										onChange={(v) => patchShape({ cornerRadius: v }, false)}
										onCommit={() => commitHistory('Edit Shape', 'layer')}
										className="flex items-center gap-1 text-[11px]"
										labelClassName="text-ink-muted shrink-0"
										trackClassName="w-14"
										readoutClassName="font-mono-num w-8 text-right"
									/>
								)}
								{spec && (curKind === 'polygon' || curKind === 'star') && (
									<StudioSlider
										label="Sides"
										value={spec.sides ?? (curKind === 'star' ? 5 : 6)}
										defaultValue={curKind === 'star' ? 5 : 6}
										min={3}
										max={12}
										step={1}
										decimals={0}
										onChange={(v) => patchShape({ sides: v }, false)}
										onCommit={() => commitHistory('Edit Shape', 'layer')}
										className="flex items-center gap-1 text-[11px]"
										labelClassName="text-ink-muted shrink-0"
										trackClassName="w-12"
										readoutClassName="font-mono-num w-5 text-right"
									/>
								)}
								<label className="flex items-center gap-1">
									<span className="text-ink-muted">{t('shapeFill')}</span>
									<input
										type="color"
										value={curFill}
										onChange={(e) => {
											const val = e.target.value
											scheduleColorUpdate(() => patchShape({ fillColor: val }, false))
										}}
										onBlur={() => {
											if (selectedLayer?.shapeSpec) commitHistory('Edit Shape', 'layer')
										}}
										className="h-5 w-6 cursor-pointer border-0 bg-transparent"
									/>
								</label>
								<label className="flex items-center gap-1 text-[11px]">
									<input
										type="checkbox"
										checked={curGrad}
										onChange={(e) => patchShape({ useGradient: e.target.checked }, true)}
									/>
									<span>{t('shapeGradient')}</span>
								</label>
								{curGrad && (
									<input
										type="color"
										value={curFill2}
										onChange={(e) => {
											const val = e.target.value
											scheduleColorUpdate(() => patchShape({ fillColor2: val }, false))
										}}
										onBlur={() => {
											if (selectedLayer?.shapeSpec) commitHistory('Edit Shape', 'layer')
										}}
										className="h-5 w-6 cursor-pointer border-0 bg-transparent"
									/>
								)}
								<label className="flex items-center gap-1">
									<span className="text-ink-muted">{t('shapeStroke')}</span>
									<input
										type="color"
										value={curStroke}
										onChange={(e) => {
											const val = e.target.value
											scheduleColorUpdate(() => patchShape({ strokeColor: val }, false))
										}}
										onBlur={() => {
											if (selectedLayer?.shapeSpec) commitHistory('Edit Shape', 'layer')
										}}
										className="h-5 w-6 cursor-pointer border-0 bg-transparent"
									/>
									<input
										type="number"
										min={0}
										max={24}
										value={curStrokeW}
										onChange={(e) => patchShape({ strokeWidth: Number(e.target.value) }, false)}
										onBlur={() => {
											if (selectedLayer?.shapeSpec) commitHistory('Edit Shape', 'layer')
										}}
										className="bg-well border-border-subtle font-mono-num h-6 w-11 rounded border px-1 text-[11px]"
									/>
								</label>
								<button
									type="button"
									onClick={() => setPatternDialogOpen(true)}
									className="hover:bg-hover border-border-subtle flex h-6 items-center gap-1 rounded border px-2 text-[11px]"
								>
									<Grid className="h-3 w-3" aria-hidden="true" />
									<span>Pattern</span>
								</button>
							</div>
						)
					})()}

				{/* Text */}
				{activeTool === 'text' && (
					<div className="flex items-center gap-2">
						{selectedLayer?.kind === 'text' && selectedLayer.textStyle ? (
							<>
								<select
									aria-label="Font family"
									value={selectedLayer.textStyle.fontFamily}
									onChange={(e) =>
										updateTextStyle(selectedLayer.id, { fontFamily: e.target.value }, true)
									}
									className="bg-well border-border-subtle h-6 rounded border px-1.5 text-[11px]"
								>
									{FONT_FAMILIES.map((f) => (
										<option key={f} value={f}>
											{f}
										</option>
									))}
								</select>
								<input
									type="number"
									aria-label="Font size"
									min={8}
									max={400}
									value={selectedLayer.textStyle.fontSize}
									onChange={(e) =>
										updateTextStyle(
											selectedLayer.id,
											{ fontSize: Math.max(8, Number(e.target.value) || 24) },
											true
										)
									}
									className="bg-well border-border-subtle font-mono-num h-6 w-14 rounded border px-1.5 text-[11px]"
								/>
								<input
									type="color"
									aria-label="Text color"
									value={selectedLayer.textStyle.color}
									onChange={(e) => {
										const val = e.target.value
										scheduleColorUpdate(() =>
											updateTextStyle(selectedLayer.id, { color: val }, false)
										)
									}}
									onBlur={() => commitHistory('Edit Text', 'text')}
									className="h-5 w-6 cursor-pointer border-0 bg-transparent"
								/>
								<button
									type="button"
									aria-pressed={selectedLayer.textStyle.italic}
									aria-label="Italic"
									onClick={() =>
										updateTextStyle(
											selectedLayer.id,
											{ italic: !selectedLayer.textStyle!.italic },
											true
										)
									}
									className={`border-border-subtle h-6 rounded border px-1.5 ${
										selectedLayer.textStyle.italic
											? 'bg-accent-soft text-accent border-accent'
											: 'hover:bg-hover'
									}`}
								>
									<Italic className="h-3 w-3" aria-hidden="true" />
								</button>
								<div className="ds-segmented">
									{(
										[
											{ id: 'left', Icon: AlignLeft },
											{ id: 'center', Icon: AlignCenter },
											{ id: 'right', Icon: AlignRight }
										] as const
									).map(({ id, Icon }) => (
										<button
											key={id}
											type="button"
											aria-label={`Align ${id}`}
											aria-pressed={selectedLayer.textStyle!.align === id}
											onClick={() => updateTextStyle(selectedLayer.id, { align: id }, true)}
											className="ds-chrome-toggle"
										>
											<Icon className="h-3 w-3" aria-hidden="true" />
										</button>
									))}
								</div>
							</>
						) : (
							<span className="text-ink-muted text-[11px] whitespace-nowrap">
								Click canvas to place text
							</span>
						)}
						<button
							type="button"
							onClick={() => addTextLayer('IMAGELAB')}
							className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
						>
							+ Text
						</button>
					</div>
				)}

				{/* 3D Light */}
				{activeTool === 'light' && (
					<div className="flex items-center gap-2">
						<label className="flex items-center gap-1 text-[11px] whitespace-nowrap">
							<input
								type="checkbox"
								checked={activeDoc.relight.enabled}
								onChange={(e) => updateRelight({ enabled: e.target.checked }, true)}
							/>
							<span>Relight</span>
						</label>
						{selectedLight && (
							<>
								<select
									aria-label="Light kind"
									value={selectedLight.kind}
									onChange={(e) =>
										updateLight(selectedLight.id, { kind: e.target.value as Light3D['kind'] }, true)
									}
									className="bg-well border-border-subtle h-6 rounded border px-1.5 text-[11px]"
								>
									<option value="point">Point</option>
									<option value="directional">Directional</option>
									<option value="rim">Rim</option>
								</select>
								<input
									type="color"
									aria-label="Light color"
									value={selectedLight.color}
									onChange={(e) => {
										const val = e.target.value
										scheduleColorUpdate(() => updateLight(selectedLight.id, { color: val }, false))
									}}
									onBlur={() => commitHistory('Move 3D Light', 'relight')}
									className="h-5 w-6 cursor-pointer border-0 bg-transparent"
								/>
								<StudioSlider
									label="Int"
									value={selectedLight.intensity}
									defaultValue={1.5}
									min={0}
									max={4}
									step={0.05}
									decimals={2}
									onChange={(intensity) => updateLight(selectedLight.id, { intensity })}
									className="flex items-center gap-1 text-[11px]"
									labelClassName="text-ink-muted"
									trackClassName="w-16"
									readoutClassName="font-mono-num w-8 text-right"
								/>
								<StudioSlider
									label="Z"
									value={selectedLight.z}
									defaultValue={0.5}
									min={0}
									max={1.6}
									step={0.01}
									decimals={2}
									onChange={(z) => updateLight(selectedLight.id, { z })}
									className="flex items-center gap-1 text-[11px]"
									labelClassName="text-ink-muted"
									trackClassName="w-14"
									readoutClassName="font-mono-num w-8 text-right"
								/>
							</>
						)}
						<button
							type="button"
							onClick={addLight}
							className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
						>
							+ Light
						</button>
					</div>
				)}

				{/* Eyedropper */}
				{activeTool === 'eyedropper' && (
					<div className="flex items-center gap-2">
						{eyedropperHex ? (
							<>
								<span
									className="border-border-strong h-4 w-4 rounded border"
									style={{ backgroundColor: eyedropperHex }}
								/>
								<span className="font-mono-num text-[11px] font-medium">{eyedropperHex}</span>
								<button
									type="button"
									onClick={() => {
										if (typeof navigator !== 'undefined' && navigator.clipboard) {
											void navigator.clipboard.writeText(eyedropperHex)
											showToast(`Copied ${eyedropperHex}`, 'success')
										}
									}}
									className="border-border-subtle hover:bg-hover flex h-6 items-center gap-1 rounded border px-2 text-[11px]"
								>
									<Copy className="h-3 w-3" aria-hidden="true" />
									<span>Copy</span>
								</button>
								<button
									type="button"
									onClick={() => {
										setBrush({ color: eyedropperHex })
										showToast(`Brush color set to ${eyedropperHex}`, 'info')
									}}
									className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px]"
								>
									→ Brush
								</button>
								<button
									type="button"
									onClick={() => {
										setShapeOptions({ fill: eyedropperHex })
										showToast(`Shape fill set to ${eyedropperHex}`, 'info')
									}}
									className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px]"
								>
									→ Shape
								</button>
							</>
						) : (
							<span className="text-ink-muted text-[11px]">Click canvas to sample pixel HEX</span>
						)}
					</div>
				)}

				{/* Cutout */}
				{activeTool === 'cutout' && (
					<div className="flex items-center gap-2">
						<span className="bg-well border-border-subtle font-mono-num rounded border px-1.5 py-0.5 text-[10px]">
							{settings.defaultResolution}
						</span>
						<button
							type="button"
							onClick={() => runQuickAi('cutout')}
							className="ds-btn ds-btn-secondary h-6 px-2 text-[11px]"
						>
							{t('cutoutShort')}
						</button>
						<button
							type="button"
							onClick={() => runQuickAi('explode')}
							className="ds-btn ds-btn-secondary h-6 px-2 text-[11px]"
						>
							{t('explodeShort')} ×3
						</button>
					</div>
				)}

				{/* Wipe */}
				{activeTool === 'wipe' && (
					<div className="flex items-center gap-2">
						<button
							type="button"
							aria-pressed={wipeEnabled}
							onClick={() => setWipeEnabled(!wipeEnabled)}
							className={`border-border-subtle flex h-6 items-center gap-1 rounded border px-2 text-[11px] ${
								wipeEnabled ? 'bg-accent-soft text-accent border-accent' : 'hover:bg-hover'
							}`}
						>
							<SplitSquareHorizontal className="h-3 w-3" aria-hidden="true" />
							<span>{t('splitWipe')}</span>
						</button>
						<div className="ds-segmented">
							<button
								type="button"
								aria-pressed={wipeMode === 'relight'}
								onClick={() => setWipeMode('relight')}
								className="ds-segmented-btn h-6 px-2 text-[11px]"
							>
								{t('wipeModeRelight')}
							</button>
							<button
								type="button"
								aria-pressed={wipeMode === 'history'}
								onClick={() => setWipeMode('history')}
								className="ds-segmented-btn h-6 px-2 text-[11px]"
							>
								{t('wipeModeHistory')}
							</button>
						</div>
						<StudioSlider
							label="Split"
							value={wipeX}
							defaultValue={0.5}
							min={0.02}
							max={0.98}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(v) => setWipeX(v)}
							className="flex items-center gap-1 text-[11px]"
							labelClassName="text-ink-muted"
							trackClassName="w-20"
							readoutClassName="font-mono-num w-8 text-right"
						/>
					</div>
				)}
			</div>

			{/* Persistent compact selection actions when using another tool */}
			{activeTool !== 'marquee' && activeSelection && (
				<div className="border-border-subtle flex shrink-0 items-center gap-1.5 border-l pl-2">
					<span className="text-accent text-[10px] font-semibold uppercase">Sel</span>
					{selectionActions}
				</div>
			)}
		</div>
	)
}
