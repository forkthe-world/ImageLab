// Tool Sub-Variants Registry & Pure Flyout Helpers
// ------------------------------------------------
// Description: Declarative registry of working sub-tool alternatives shown on ToolRail right-click
// or long-press (Photoshop style), plus pure cycling & vertical viewport clamping helpers.

import type { CropAspectPreset } from '../../lib/canvasCrop'
import type {
	BrushPresetId,
	Light3D,
	SelectionShape,
	ToolId,
	VectorShapeKind,
	WipeMode
} from '../../lib/types'

export const MARQUEE_SHAPES: ReadonlyArray<{ id: SelectionShape; label: string; short: string }> = [
	{ id: 'rect', label: 'Rectangular Marquee', short: 'Rect' },
	{ id: 'ellipse', label: 'Elliptical Marquee', short: 'Ellipse' },
	{ id: 'lasso', label: 'Freehand Lasso', short: 'Lasso' }
]

export const BRUSH_PRESETS: ReadonlyArray<{ id: BrushPresetId; label: string }> = [
	{ id: 'round', label: 'Round Brush' },
	{ id: 'calligraphy', label: 'Calligraphy Brush' },
	{ id: 'bristle', label: 'Bristle Brush' },
	{ id: 'spray', label: 'Spray Airbrush' },
	{ id: 'charcoal', label: 'Charcoal Brush' }
]

export const SHAPE_KINDS: ReadonlyArray<{ id: VectorShapeKind; label: string }> = [
	{ id: 'rect', label: 'Rectangle' },
	{ id: 'rounded-rect', label: 'Rounded Rect' },
	{ id: 'ellipse', label: 'Ellipse' },
	{ id: 'polygon', label: 'Polygon' },
	{ id: 'star', label: 'Star' },
	{ id: 'line', label: 'Line' },
	{ id: 'arrow', label: 'Arrow' }
]

export function cycleMarqueeShape(current: SelectionShape): SelectionShape {
	const idx = MARQUEE_SHAPES.findIndex((s) => s.id === current)
	return MARQUEE_SHAPES[(idx + 1) % MARQUEE_SHAPES.length]!.id
}

export function clampFlyoutTop(
	anchorTop: number,
	itemCount: number,
	viewportHeight: number,
	pad = 8
): number {
	const estimatedHeight = Math.max(1, itemCount) * 28 + 12
	const maxTop = Math.max(pad, viewportHeight - estimatedHeight - pad)
	return Math.round(Math.min(maxTop, Math.max(pad, anchorTop)))
}

export interface ToolFlyoutOption {
	id: string
	label: string
	hint?: string
	active?: boolean
	dividerBefore?: boolean
	onSelect: () => void
}

export interface ToolFlyoutContext {
	activeTool: ToolId
	marqueeShape: SelectionShape
	cropAspect: CropAspectPreset
	brushPreset: BrushPresetId
	shapeKind: VectorShapeKind
	selectedMaskMode?: 'opacity' | 'ai-edit'
	hasMask: boolean
	hasSelectedLayer: boolean
	selectedLightKind?: Light3D['kind']
	eyedropperHex: string | null
	wipeEnabled: boolean
	wipeMode: WipeMode
	selectTool: (tool: ToolId) => void
	setMarqueeShape: (shape: SelectionShape) => void
	setCropAspect: (aspect: CropAspectPreset) => void
	trimCropToVisible: () => void
	setBrushPreset: (preset: BrushPresetId) => void
	setShapeKind: (kind: VectorShapeKind) => void
	setSelectedMaskMode: (mode: 'opacity' | 'ai-edit') => void
	invertSelectedMask: () => void
	clearDoodle: () => void
	centerSelected: () => void
	fitSelected: () => void
	openCropDialog: () => void
	fitCanvas: () => void
	zoomStep: (target: number, isAbsolute?: boolean) => void
	runQuickAi: (action: 'cutout' | 'explode') => void
	addHeadingText: () => void
	setSelectedLightKind: (kind: Light3D['kind']) => void
	addLight: () => void
	applyEyedropperTo: (target: 'brush' | 'shape' | 'copy') => void
	setWipeMode: (mode: WipeMode) => void
	toggleWipe: () => void
}

export function buildToolFlyoutOptions(tool: ToolId, ctx: ToolFlyoutContext): ToolFlyoutOption[] {
	switch (tool) {
		case 'select':
			return [
				{
					id: 'select-default',
					label: 'Move & Transform',
					hint: 'V',
					active: ctx.activeTool === 'select',
					onSelect: () => ctx.selectTool('select')
				},
				...(ctx.hasSelectedLayer
					? [
							{
								id: 'select-center',
								label: 'Center Layer',
								dividerBefore: true,
								onSelect: ctx.centerSelected
							},
							{
								id: 'select-fit',
								label: 'Fit Layer to Canvas',
								onSelect: ctx.fitSelected
							}
						]
					: []),
				{
					id: 'select-crop',
					label: 'Crop Canvas',
					hint: 'C',
					dividerBefore: !ctx.hasSelectedLayer,
					onSelect: () => ctx.selectTool('crop')
				}
			]

		case 'marquee':
			return MARQUEE_SHAPES.map((m, i) => ({
				id: `marquee-${m.id}`,
				label: m.label,
				hint: i === 0 ? 'M' : 'Shift+M',
				active: ctx.activeTool === 'marquee' && ctx.marqueeShape === m.id,
				onSelect: () => {
					ctx.setMarqueeShape(m.id)
					ctx.selectTool('marquee')
				}
			}))

		case 'crop':
			return [
				{
					id: 'crop-free',
					label: 'Free Crop',
					hint: 'C',
					active: ctx.activeTool === 'crop' && ctx.cropAspect === 'free',
					onSelect: () => {
						ctx.setCropAspect('free')
						ctx.selectTool('crop')
					}
				},
				{
					id: 'crop-1-1',
					label: 'Square (1:1)',
					active: ctx.activeTool === 'crop' && ctx.cropAspect === '1:1',
					onSelect: () => {
						ctx.setCropAspect('1:1')
						ctx.selectTool('crop')
					}
				},
				{
					id: 'crop-4-5',
					label: 'Portrait (4:5)',
					active: ctx.activeTool === 'crop' && ctx.cropAspect === '4:5',
					onSelect: () => {
						ctx.setCropAspect('4:5')
						ctx.selectTool('crop')
					}
				},
				{
					id: 'crop-16-9',
					label: 'Landscape (16:9)',
					active: ctx.activeTool === 'crop' && ctx.cropAspect === '16:9',
					onSelect: () => {
						ctx.setCropAspect('16:9')
						ctx.selectTool('crop')
					}
				},
				{
					id: 'crop-trim',
					label: 'Trim to Visible Layers',
					dividerBefore: true,
					onSelect: () => {
						ctx.selectTool('crop')
						ctx.trimCropToVisible()
					}
				},
				{
					id: 'crop-resize-dialog',
					label: 'Resize Canvas Dialog…',
					onSelect: ctx.openCropDialog
				}
			]

		case 'hand':
			return [
				{
					id: 'hand-pan',
					label: 'Hand Pan',
					hint: 'H / Space',
					active: ctx.activeTool === 'hand',
					onSelect: () => ctx.selectTool('hand')
				},
				{
					id: 'hand-fit',
					label: 'Fit to Screen',
					hint: 'Ctrl+0',
					dividerBefore: true,
					onSelect: ctx.fitCanvas
				},
				{
					id: 'hand-100',
					label: 'Actual Pixels (100%)',
					hint: 'Ctrl+1',
					onSelect: () => ctx.zoomStep(1, true)
				}
			]

		case 'zoom':
			return [
				{
					id: 'zoom-tool',
					label: 'Zoom Tool',
					hint: 'Z',
					active: ctx.activeTool === 'zoom',
					onSelect: () => ctx.selectTool('zoom')
				},
				{
					id: 'zoom-in',
					label: 'Zoom In',
					hint: 'Ctrl++',
					dividerBefore: true,
					onSelect: () => ctx.zoomStep(1.25)
				},
				{
					id: 'zoom-out',
					label: 'Zoom Out',
					hint: 'Ctrl+-',
					onSelect: () => ctx.zoomStep(0.8)
				},
				{
					id: 'zoom-fit',
					label: 'Fit to Screen',
					hint: 'Ctrl+0',
					onSelect: ctx.fitCanvas
				},
				{
					id: 'zoom-100',
					label: 'Actual Pixels (100%)',
					hint: 'Ctrl+1',
					onSelect: () => ctx.zoomStep(1, true)
				}
			]

		case 'paint':
			return BRUSH_PRESETS.map((p, i) => ({
				id: `paint-${p.id}`,
				label: p.label,
				hint: i === 0 ? 'P' : undefined,
				active: ctx.activeTool === 'paint' && ctx.brushPreset === p.id,
				onSelect: () => {
					ctx.setBrushPreset(p.id)
					ctx.selectTool('paint')
				}
			}))

		case 'mask-brush':
			return [
				{
					id: 'mask-ai',
					label: 'AI Edit Mask (Red)',
					hint: 'B',
					active:
						ctx.activeTool === 'mask-brush' && (ctx.selectedMaskMode ?? 'ai-edit') === 'ai-edit',
					onSelect: () => {
						ctx.selectTool('mask-brush')
						ctx.setSelectedMaskMode('ai-edit')
					}
				},
				{
					id: 'mask-opacity',
					label: 'Opacity Mask (Reveal)',
					active: ctx.activeTool === 'mask-brush' && ctx.selectedMaskMode === 'opacity',
					onSelect: () => {
						ctx.selectTool('mask-brush')
						ctx.setSelectedMaskMode('opacity')
					}
				},
				...(ctx.hasMask
					? [
							{
								id: 'mask-invert',
								label: 'Invert Mask',
								dividerBefore: true,
								onSelect: ctx.invertSelectedMask
							}
						]
					: [])
			]

		case 'mask-eraser':
			return [
				{
					id: 'eraser-opacity',
					label: 'Erase Layer (Opacity)',
					hint: 'E',
					active: ctx.activeTool === 'mask-eraser' && ctx.selectedMaskMode !== 'ai-edit',
					onSelect: () => {
						ctx.selectTool('mask-eraser')
						ctx.setSelectedMaskMode('opacity')
					}
				},
				{
					id: 'eraser-ai',
					label: 'Erase AI Mask Strokes',
					active: ctx.activeTool === 'mask-eraser' && ctx.selectedMaskMode === 'ai-edit',
					onSelect: () => {
						ctx.selectTool('mask-eraser')
						ctx.setSelectedMaskMode('ai-edit')
					}
				}
			]

		case 'doodle':
			return [
				{
					id: 'doodle-ink',
					label: 'Annotation Sketch Ink',
					hint: 'D',
					active: ctx.activeTool === 'doodle',
					onSelect: () => ctx.selectTool('doodle')
				},
				{
					id: 'doodle-clear',
					label: 'Clear Doodle Overlay',
					dividerBefore: true,
					onSelect: ctx.clearDoodle
				}
			]

		case 'shape':
			return SHAPE_KINDS.map((s, i) => ({
				id: `shape-${s.id}`,
				label: s.label,
				hint: i === 0 ? 'U' : undefined,
				active: ctx.activeTool === 'shape' && ctx.shapeKind === s.id,
				onSelect: () => {
					ctx.setShapeKind(s.id)
					ctx.selectTool('shape')
				}
			}))

		case 'cutout':
			return [
				{
					id: 'cutout-tool',
					label: 'RGBA Cutout Tool',
					hint: 'K',
					active: ctx.activeTool === 'cutout',
					onSelect: () => ctx.selectTool('cutout')
				},
				{
					id: 'cutout-run',
					label: 'Run Instant Cutout',
					dividerBefore: true,
					onSelect: () => ctx.runQuickAi('cutout')
				},
				{
					id: 'explode-run',
					label: 'Explode Scene (×3 Layers)',
					onSelect: () => ctx.runQuickAi('explode')
				}
			]

		case 'text':
			return [
				{
					id: 'text-tool',
					label: 'Type Tool (Click Canvas)',
					hint: 'T',
					active: ctx.activeTool === 'text',
					onSelect: () => ctx.selectTool('text')
				},
				{
					id: 'text-add',
					label: 'Add Heading Layer',
					dividerBefore: true,
					onSelect: () => {
						ctx.selectTool('text')
						ctx.addHeadingText()
					}
				}
			]

		case 'light':
			return [
				{
					id: 'light-point',
					label: 'Point Light',
					hint: 'L',
					active: ctx.activeTool === 'light' && ctx.selectedLightKind === 'point',
					onSelect: () => {
						ctx.selectTool('light')
						ctx.setSelectedLightKind('point')
					}
				},
				{
					id: 'light-directional',
					label: 'Directional Light',
					active: ctx.activeTool === 'light' && ctx.selectedLightKind === 'directional',
					onSelect: () => {
						ctx.selectTool('light')
						ctx.setSelectedLightKind('directional')
					}
				},
				{
					id: 'light-rim',
					label: 'Rim Backlight',
					active: ctx.activeTool === 'light' && ctx.selectedLightKind === 'rim',
					onSelect: () => {
						ctx.selectTool('light')
						ctx.setSelectedLightKind('rim')
					}
				},
				{
					id: 'light-add',
					label: 'Add New 3D Light',
					dividerBefore: true,
					onSelect: () => {
						ctx.selectTool('light')
						ctx.addLight()
					}
				}
			]

		case 'eyedropper':
			return [
				{
					id: 'eye-tool',
					label: 'Color Sampler',
					hint: 'I / Alt',
					active: ctx.activeTool === 'eyedropper',
					onSelect: () => ctx.selectTool('eyedropper')
				},
				...(ctx.eyedropperHex
					? [
							{
								id: 'eye-brush',
								label: `Apply ${ctx.eyedropperHex} → Brush`,
								dividerBefore: true,
								onSelect: () => ctx.applyEyedropperTo('brush')
							},
							{
								id: 'eye-shape',
								label: `Apply ${ctx.eyedropperHex} → Shape`,
								onSelect: () => ctx.applyEyedropperTo('shape')
							},
							{
								id: 'eye-copy',
								label: `Copy ${ctx.eyedropperHex}`,
								onSelect: () => ctx.applyEyedropperTo('copy')
							}
						]
					: [])
			]

		case 'wipe':
			return [
				{
					id: 'wipe-relight',
					label: 'Compare: Relight 3D',
					hint: 'W',
					active: ctx.wipeEnabled && ctx.wipeMode === 'relight',
					onSelect: () => {
						ctx.setWipeMode('relight')
						if (!ctx.wipeEnabled) ctx.toggleWipe()
						ctx.selectTool('wipe')
					}
				},
				{
					id: 'wipe-history',
					label: 'Compare: History Step',
					active: ctx.wipeEnabled && ctx.wipeMode === 'history',
					onSelect: () => {
						ctx.setWipeMode('history')
						if (!ctx.wipeEnabled) ctx.toggleWipe()
						ctx.selectTool('wipe')
					}
				},
				{
					id: 'wipe-toggle',
					label: ctx.wipeEnabled ? 'Hide Split Wipe' : 'Show Split Wipe',
					dividerBefore: true,
					onSelect: ctx.toggleWipe
				}
			]
	}
}
