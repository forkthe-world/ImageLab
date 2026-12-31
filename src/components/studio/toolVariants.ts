// Tool Sub-Variants Registry & Pure Flyout Helpers
// ------------------------------------------------
// Description: Declarative registry of working sub-tool alternatives shown on ToolRail right-click
// or long-press (Photoshop/Illustrator style), plus pure cycling & vertical viewport clamping helpers.

import type { CropAspectPreset } from '../../lib/canvasCrop'
import type {
	BrushPresetId,
	BrushTargetMode,
	EraserMode,
	FillToolMode,
	HealToolMode,
	LassoKind,
	Light3D,
	MarqueeKind,
	PenToolMode,
	SelectionShape,
	SmartSelectKind,
	ToneBrushMode,
	ToolId,
	VectorBooleanOp,
	VectorGraphKind,
	VectorShapeKind
} from '../../lib/types'

export const MARQUEE_KINDS: ReadonlyArray<{
	id: MarqueeKind
	label: string
	short: string
	icon: ToolSubIconId
}> = [
	{ id: 'rect', label: 'Rectangular Marquee', short: 'Rect', icon: 'marquee-rect' },
	{ id: 'ellipse', label: 'Elliptical Marquee', short: 'Ellipse', icon: 'marquee-ellipse' }
]

export const LASSO_KINDS: ReadonlyArray<{
	id: LassoKind
	label: string
	short: string
	icon: ToolSubIconId
}> = [
	{ id: 'lasso', label: 'Freehand Lasso', short: 'Lasso', icon: 'marquee-lasso' },
	{ id: 'poly-lasso', label: 'Polygonal Lasso', short: 'Poly', icon: 'marquee-poly-lasso' },
	{
		id: 'magnetic-lasso',
		label: 'Magnetic Edge Lasso',
		short: 'Magnetic',
		icon: 'marquee-magnetic-lasso'
	}
]

export const SMART_SELECT_KINDS: ReadonlyArray<{
	id: SmartSelectKind
	label: string
	short: string
	icon: ToolSubIconId
}> = [
	{
		id: 'smart-object',
		label: 'Smart Object (Neural)',
		short: 'Object',
		icon: 'marquee-smart-object'
	},
	{
		id: 'smart-brush',
		label: 'Quick Select Brush',
		short: 'Brush',
		icon: 'marquee-smart-brush'
	},
	{
		id: 'smart-wand',
		label: 'Smart Wand (CIELAB)',
		short: 'Wand',
		icon: 'marquee-smart-wand'
	},
	{
		id: 'smart-range',
		label: 'Color / Luma / 3D Range',
		short: 'Range',
		icon: 'marquee-smart-range'
	}
]

export const MARQUEE_SHAPES: ReadonlyArray<{
	id: Exclude<SelectionShape, 'mask'>
	label: string
	short: string
	group: 'geometric' | 'lasso' | 'smart'
	tool: 'marquee' | 'lasso' | 'smart-select'
	hotkey: string
}> = [
	{
		id: 'rect',
		label: 'Rectangular Marquee',
		short: 'Rect',
		group: 'geometric',
		tool: 'marquee',
		hotkey: 'M'
	},
	{
		id: 'ellipse',
		label: 'Elliptical Marquee',
		short: 'Ellipse',
		group: 'geometric',
		tool: 'marquee',
		hotkey: 'Shift+M'
	},
	{
		id: 'lasso',
		label: 'Freehand Lasso',
		short: 'Lasso',
		group: 'lasso',
		tool: 'lasso',
		hotkey: 'L'
	},
	{
		id: 'poly-lasso',
		label: 'Polygonal Lasso',
		short: 'Poly',
		group: 'lasso',
		tool: 'lasso',
		hotkey: 'Shift+L'
	},
	{
		id: 'magnetic-lasso',
		label: 'Magnetic Edge Lasso',
		short: 'Magnetic',
		group: 'lasso',
		tool: 'lasso',
		hotkey: 'Shift+L'
	},
	{
		id: 'smart-object',
		label: 'Smart Object (Neural)',
		short: 'Object',
		group: 'smart',
		tool: 'smart-select',
		hotkey: 'W'
	},
	{
		id: 'smart-brush',
		label: 'Quick Select Brush',
		short: 'Brush',
		group: 'smart',
		tool: 'smart-select',
		hotkey: 'Shift+W'
	},
	{
		id: 'smart-wand',
		label: 'Smart Wand (CIELAB)',
		short: 'Wand',
		group: 'smart',
		tool: 'smart-select',
		hotkey: 'Shift+W'
	},
	{
		id: 'smart-range',
		label: 'Color / Luma / 3D Range',
		short: 'Range',
		group: 'smart',
		tool: 'smart-select',
		hotkey: 'Shift+W'
	}
]

export const BRUSH_PRESETS: ReadonlyArray<{ id: BrushPresetId; label: string }> = [
	{ id: 'round', label: 'Round Brush' },
	{ id: 'calligraphy', label: 'Calligraphy Brush' },
	{ id: 'bristle', label: 'Bristle Brush' },
	{ id: 'spray', label: 'Spray Airbrush' },
	{ id: 'charcoal', label: 'Charcoal Brush' }
]

export const ERASER_MODES: ReadonlyArray<{
	id: EraserMode
	label: string
	short: string
	icon: ToolSubIconId
}> = [
	{ id: 'pixel', label: 'Pixel Eraser (Alpha)', short: 'Pixels', icon: 'eraser-pixel' },
	{ id: 'mask', label: 'Mask Eraser (Non-Destructive)', short: 'Mask', icon: 'mask-opacity' }
]

export const PEN_MODES: ReadonlyArray<{
	id: PenToolMode
	label: string
	short: string
	icon: ToolSubIconId
}> = [
	{ id: 'pen', label: 'Bezier Pen Tool', short: 'Pen', icon: 'pen-tool' },
	{ id: 'curvature', label: 'Curvature Pen', short: 'Curve', icon: 'pen-curvature' },
	{ id: 'pencil', label: 'Vector Pencil (Freehand)', short: 'Pencil', icon: 'pen-pencil' },
	{ id: 'smooth', label: 'Smooth Path Tool', short: 'Smooth', icon: 'pen-smooth' },
	{ id: 'join', label: 'Scrub Join (Trim & Connect)', short: 'Join', icon: 'pen-join' },
	{ id: 'path-eraser', label: 'Path Eraser', short: 'P.Erase', icon: 'pen-eraser' },
	{ id: 'scissors', label: 'Scissors (Split Path)', short: 'Scissors', icon: 'pen-scissors' },
	{ id: 'knife', label: 'Knife (Slice Closed Shape)', short: 'Knife', icon: 'pen-knife' },
	{ id: 'add-anchor', label: 'Add Anchor Point (+)', short: '+ Node', icon: 'pen-add' },
	{ id: 'delete-anchor', label: 'Delete Anchor Point (−)', short: '− Node', icon: 'pen-delete' },
	{
		id: 'convert-anchor',
		label: 'Convert Anchor (Corner / Smooth)',
		short: 'Convert',
		icon: 'pen-convert'
	}
]

export const VECTOR_BOOLEAN_OPS: ReadonlyArray<{
	id: 'unite' | 'subtract' | 'intersect' | 'exclude'
	label: string
	short: string
	icon: ToolSubIconId
}> = [
	{ id: 'unite', label: 'Unite Shapes (Alt: Compound)', short: 'Unite', icon: 'bool-unite' },
	{
		id: 'subtract',
		label: 'Subtract Front (Alt: Compound)',
		short: 'Subtract',
		icon: 'bool-subtract'
	},
	{
		id: 'intersect',
		label: 'Intersect Shapes (Alt: Compound)',
		short: 'Intersect',
		icon: 'bool-intersect'
	},
	{
		id: 'exclude',
		label: 'Exclude Overlap (Alt: Compound)',
		short: 'Exclude',
		icon: 'bool-exclude'
	}
]

export const VECTOR_PATHFINDER_OPS: ReadonlyArray<{
	id: 'divide' | 'trim' | 'merge' | 'crop' | 'outline' | 'minus-back'
	label: string
	short: string
	icon: ToolSubIconId
}> = [
	{ id: 'divide', label: 'Divide (Split All Intersections)', short: 'Divide', icon: 'bool-divide' },
	{ id: 'trim', label: 'Trim (Remove Hidden Overlaps)', short: 'Trim', icon: 'bool-trim' },
	{ id: 'merge', label: 'Merge (Unite Same-Fill Touches)', short: 'Merge', icon: 'bool-merge' },
	{ id: 'crop', label: 'Crop (Cookie-Cut by Top Shape)', short: 'Crop', icon: 'bool-crop' },
	{
		id: 'outline',
		label: 'Outline (Split to Stroke Segments)',
		short: 'Outline',
		icon: 'bool-outline'
	},
	{
		id: 'minus-back',
		label: 'Minus Back (Subtract Rear)',
		short: 'Minus Back',
		icon: 'bool-minus-back'
	}
]

export const SHAPE_KINDS: ReadonlyArray<{
	id: Exclude<VectorShapeKind, 'path'>
	label: string
}> = [
	{ id: 'rect', label: 'Rectangle' },
	{ id: 'rounded-rect', label: 'Rounded Rect' },
	{ id: 'ellipse', label: 'Ellipse' },
	{ id: 'polygon', label: 'Polygon' },
	{ id: 'star', label: 'Star' },
	{ id: 'line', label: 'Line' },
	{ id: 'arrow', label: 'Arrow' }
]

export const FILL_MODES: ReadonlyArray<{
	id: FillToolMode
	label: string
	short: string
	icon: ToolSubIconId
}> = [
	{ id: 'linear', label: 'Linear Gradient', short: 'Linear', icon: 'fill-linear' },
	{ id: 'radial', label: 'Radial Gradient', short: 'Radial', icon: 'fill-radial' },
	{ id: 'conic', label: 'Angular Gradient', short: 'Conic', icon: 'fill-conic' },
	{ id: 'bucket', label: 'Paint Bucket', short: 'Bucket', icon: 'fill-bucket' }
]

export const HEAL_MODES: ReadonlyArray<{
	id: HealToolMode
	label: string
	short: string
	icon: ToolSubIconId
}> = [
	{ id: 'spot-heal', label: 'Spot Healing Brush ($0)', short: 'Spot', icon: 'heal-spot' },
	{
		id: 'heal-brush',
		label: 'Healing Brush (Poisson Alt+Click)',
		short: 'Heal',
		icon: 'heal-brush'
	},
	{ id: 'remove', label: 'Remove Brush (Local $0 / AI)', short: 'Remove', icon: 'heal-remove' },
	{ id: 'patch', label: 'Patch Tool (Source / Dest)', short: 'Patch', icon: 'heal-patch' }
]

export const TONE_BRUSH_MODES: ReadonlyArray<{
	id: ToneBrushMode
	label: string
	short: string
	icon: ToolSubIconId
}> = [
	{ id: 'dodge', label: 'Dodge (Lighten)', short: 'Dodge', icon: 'tone-dodge' },
	{ id: 'burn', label: 'Burn (Darken)', short: 'Burn', icon: 'tone-burn' },
	{ id: 'sponge', label: 'Sponge (Saturation)', short: 'Sponge', icon: 'tone-sponge' }
]

export function cyclePixelPencilSize(current: 1 | 2): 1 | 2 {
	return current === 1 ? 2 : 1
}

export function cycleHealMode(current: HealToolMode): HealToolMode {
	const idx = HEAL_MODES.findIndex((m) => m.id === current)
	return HEAL_MODES[(idx + 1) % HEAL_MODES.length]!.id
}

export function cycleToneBrushMode(current: ToneBrushMode): ToneBrushMode {
	const idx = TONE_BRUSH_MODES.findIndex((m) => m.id === current)
	return TONE_BRUSH_MODES[(idx + 1) % TONE_BRUSH_MODES.length]!.id
}

export function cycleMarqueeKind(current: MarqueeKind): MarqueeKind {
	const idx = MARQUEE_KINDS.findIndex((m) => m.id === current)
	return MARQUEE_KINDS[(idx + 1) % MARQUEE_KINDS.length]!.id
}

export function cycleLassoKind(current: LassoKind): LassoKind {
	const idx = LASSO_KINDS.findIndex((m) => m.id === current)
	return LASSO_KINDS[(idx + 1) % LASSO_KINDS.length]!.id
}

export function cycleSmartSelectKind(current: SmartSelectKind): SmartSelectKind {
	const idx = SMART_SELECT_KINDS.findIndex((m) => m.id === current)
	return SMART_SELECT_KINDS[(idx + 1) % SMART_SELECT_KINDS.length]!.id
}

export function cycleEraserMode(current: EraserMode): EraserMode {
	return current === 'pixel' ? 'mask' : 'pixel'
}

export function cyclePenMode(current: PenToolMode): PenToolMode {
	const idx = PEN_MODES.findIndex((m) => m.id === current)
	return PEN_MODES[(idx + 1) % PEN_MODES.length]!.id
}

export function cycleShapeKind(current: VectorShapeKind): Exclude<VectorShapeKind, 'path'> {
	const idx = SHAPE_KINDS.findIndex((m) => m.id === current)
	return SHAPE_KINDS[(idx + 1) % SHAPE_KINDS.length]!.id
}

export function cycleFillToolMode(current: FillToolMode): FillToolMode {
	const idx = FILL_MODES.findIndex((m) => m.id === current)
	return FILL_MODES[(idx + 1) % FILL_MODES.length]!.id
}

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

export type ToolSubIconId =
	| 'move'
	| 'direct-select'
	| 'center-layer'
	| 'fit-canvas'
	| 'marquee-rect'
	| 'marquee-ellipse'
	| 'marquee-lasso'
	| 'marquee-poly-lasso'
	| 'marquee-magnetic-lasso'
	| 'marquee-smart-object'
	| 'marquee-smart-brush'
	| 'marquee-smart-wand'
	| 'marquee-smart-range'
	| 'select-subject'
	| 'crop-free'
	| 'ratio-square'
	| 'ratio-portrait'
	| 'ratio-landscape'
	| 'crop-trim'
	| 'canvas-resize'
	| 'hand-pan'
	| 'zoom-tool'
	| 'zoom-in'
	| 'zoom-out'
	| 'zoom-100'
	| 'brush-round'
	| 'brush-calligraphy'
	| 'brush-bristle'
	| 'brush-spray'
	| 'brush-charcoal'
	| 'fill-linear'
	| 'fill-radial'
	| 'fill-conic'
	| 'fill-bucket'
	| 'mask-ai'
	| 'mask-opacity'
	| 'mask-invert'
	| 'eraser-pixel'
	| 'eraser-opacity'
	| 'eraser-ai'
	| 'doodle-ink'
	| 'clear-overlay'
	| 'pen-tool'
	| 'pen-curvature'
	| 'pen-pencil'
	| 'pen-smooth'
	| 'pen-join'
	| 'pen-eraser'
	| 'pen-scissors'
	| 'pen-knife'
	| 'pen-add'
	| 'pen-delete'
	| 'pen-convert'
	| 'bool-unite'
	| 'bool-subtract'
	| 'bool-intersect'
	| 'bool-exclude'
	| 'bool-divide'
	| 'bool-trim'
	| 'bool-merge'
	| 'bool-crop'
	| 'bool-outline'
	| 'bool-minus-back'
	| 'shape-builder'
	| 'width-tool'
	| 'blend-tool'
	| 'mesh-tool'
	| 'live-paint'
	| 'intertwine'
	| 'repeat-radial'
	| 'repeat-grid'
	| 'repeat-mirror'
	| 'recolor-artwork'
	| 'image-trace'
	| 'ai-guide'
	| 'shape-rect'
	| 'shape-rounded-rect'
	| 'shape-ellipse'
	| 'shape-polygon'
	| 'shape-star'
	| 'shape-line'
	| 'shape-arrow'
	| 'procedural-studio'
	| 'pattern-studio'
	| 'cutout-tool'
	| 'ai-cutout'
	| 'ai-explode'
	| 'text-type'
	| 'text-heading'
	| 'text-on-path'
	| 'touch-type'
	| 'symbol-sprayer'
	| 'artboard'
	| 'perspective-grid'
	| 'graph-column'
	| 'graph-line'
	| 'graph-area'
	| 'graph-pie'
	| 'graph-radar'
	| 'graph-scatter'
	| 'light-point'
	| 'light-directional'
	| 'light-rim'
	| 'light-add'
	| 'eyedropper'
	| 'swatch-brush'
	| 'swatch-shape'
	| 'copy'
	| 'wipe-relight'
	| 'wipe-history'
	| 'wipe-toggle'
	| 'pixel-1px'
	| 'pixel-2px'
	| 'pixel-mirror'
	| 'heal-spot'
	| 'heal-brush'
	| 'heal-remove'
	| 'heal-patch'
	| 'heal-clone'
	| 'tone-dodge'
	| 'tone-burn'
	| 'tone-sponge'

export interface ToolFlyoutOption {
	id: string
	label: string
	icon: ToolSubIconId
	swatchColor?: string
	hint?: string
	active?: boolean
	dividerBefore?: boolean
	onSelect: () => void
}

export interface ToolFlyoutContext {
	activeTool: ToolId
	marqueeKind: MarqueeKind
	lassoKind: LassoKind
	smartSelectKind: SmartSelectKind
	cropAspect: CropAspectPreset
	brushPreset: BrushPresetId
	brushTargetMode: BrushTargetMode
	eraserMode: EraserMode
	penMode: PenToolMode
	fillToolMode?: FillToolMode
	pixelPencilSize?: 1 | 2
	pixelMirrorX?: boolean
	healMode?: HealToolMode
	toneBrushMode?: ToneBrushMode
	shapeKind: VectorShapeKind
	hasMask: boolean
	hasSelectedLayer: boolean
	canConvertShapeToPath?: boolean
	canApplyBoolean?: boolean
	selectedLightKind?: Light3D['kind']
	eyedropperHex: string | null
	selectTool: (tool: ToolId) => void
	setMarqueeKind: (kind: MarqueeKind) => void
	setLassoKind: (kind: LassoKind) => void
	setSmartSelectKind: (kind: SmartSelectKind) => void
	runSelectSubject?: () => void
	setCropAspect: (aspect: CropAspectPreset) => void
	trimCropToVisible: () => void
	setBrushPreset: (preset: BrushPresetId) => void
	setBrushTargetMode: (mode: BrushTargetMode) => void
	setEraserMode: (mode: EraserMode) => void
	setPenMode: (mode: PenToolMode) => void
	setFillToolMode?: (mode: FillToolMode) => void
	setPixelPencilSize?: (size: 1 | 2) => void
	togglePixelMirrorX?: () => void
	setHealMode?: (mode: HealToolMode) => void
	setToneBrushMode?: (mode: ToneBrushMode) => void
	setShapeKind: (kind: VectorShapeKind) => void
	convertSelectedToPath?: () => void
	applyVectorBoolean?: (op: VectorBooleanOp) => void
	openProceduralDialog?: () => void
	openPatternDialog?: () => void
	openRecolorDialog?: () => void
	openImageTracePanel?: () => void
	openSymbolsPanel?: () => void
	setSymbolSprayerMode?: (mode: import('../../lib/types').SymbolSprayerMode) => void
	symbolSprayerMode?: import('../../lib/types').SymbolSprayerMode
	activeGraphKind?: VectorGraphKind
	setActiveGraphKind?: (kind: VectorGraphKind) => void
	openGraphDataPanel?: () => void
	perspectiveGridMode?: import('../../lib/types').PerspectiveGridMode
	setPerspectiveGridMode?: (mode: import('../../lib/types').PerspectiveGridMode) => void
	togglePerspectiveGrid?: () => void
	createTextOutlines?: () => void
	attachTypeOnPath?: () => void
	makeIntertwine?: () => void
	applyRepeatKind?: (kind: 'radial' | 'grid' | 'mirror') => void
	invertSelectedMask: () => void
	addAiGuideLayer?: () => void
	centerSelected: () => void
	fitSelected: () => void
	openCropDialog: () => void
	fitCanvas: () => void
	zoomStep: (target: number, isAbsolute?: boolean) => void
	addHeadingText: () => void
	setSelectedLightKind: (kind: Light3D['kind']) => void
	addLight: () => void
	applyEyedropperTo: (target: 'brush' | 'shape' | 'copy') => void
}

export function buildToolFlyoutOptions(tool: ToolId, ctx: ToolFlyoutContext): ToolFlyoutOption[] {
	switch (tool) {
		case 'select':
			return [
				{
					id: 'select-default',
					label: 'Move & Transform',
					icon: 'move',
					hint: 'V',
					active: ctx.activeTool === 'select',
					onSelect: () => ctx.selectTool('select')
				},
				{
					id: 'select-direct',
					label: 'Direct Select (Vector Nodes)',
					icon: 'direct-select',
					hint: 'A',
					active: ctx.activeTool === 'direct-select',
					onSelect: () => ctx.selectTool('direct-select')
				},
				...(ctx.hasSelectedLayer
					? [
							{
								id: 'select-center',
								label: 'Center Layer',
								icon: 'center-layer' as const,
								dividerBefore: true,
								onSelect: ctx.centerSelected
							},
							{
								id: 'select-fit',
								label: 'Fit Layer to Canvas',
								icon: 'fit-canvas' as const,
								onSelect: ctx.fitSelected
							}
						]
					: [])
			]

		case 'direct-select':
			return [
				{
					id: 'direct-nodes',
					label: 'Direct Select (Nodes & Handles)',
					icon: 'direct-select',
					hint: 'A',
					active: ctx.activeTool === 'direct-select',
					onSelect: () => ctx.selectTool('direct-select')
				},
				{
					id: 'direct-convert-anchor',
					label: 'Convert Anchor (Corner / Smooth)',
					icon: 'pen-convert',
					onSelect: () => {
						ctx.setPenMode('convert-anchor')
						ctx.selectTool('pen')
					}
				},
				...(ctx.canConvertShapeToPath && ctx.convertSelectedToPath
					? [
							{
								id: 'direct-convert-shape',
								label: 'Convert Shape to Bezier Path',
								icon: 'pen-tool' as const,
								dividerBefore: true,
								onSelect: () => {
									ctx.convertSelectedToPath?.()
									ctx.selectTool('direct-select')
								}
							}
						]
					: [])
			]

		case 'marquee':
			return [
				...MARQUEE_KINDS.map((m, i) => ({
					id: `marquee-${m.id}`,
					label: m.label,
					icon: m.icon,
					hint: i === 0 ? 'M' : undefined,
					active: ctx.activeTool === 'marquee' && ctx.marqueeKind === m.id,
					onSelect: () => {
						ctx.setMarqueeKind(m.id)
						ctx.selectTool('marquee')
					}
				})),
				{
					id: 'vector-shape-builder',
					label: 'Shape Builder Tool',
					icon: 'shape-builder',
					hint: 'Shift+M',
					dividerBefore: true,
					active: ctx.activeTool === 'shape-builder',
					onSelect: () => ctx.selectTool('shape-builder')
				}
			]

		case 'shape-builder':
			return [
				{
					id: 'vector-shape-builder',
					label: 'Shape Builder Tool',
					icon: 'shape-builder',
					hint: 'Shift+M',
					active: ctx.activeTool === 'shape-builder',
					onSelect: () => ctx.selectTool('shape-builder')
				},
				...MARQUEE_KINDS.map((m, i) => ({
					id: `marquee-${m.id}`,
					label: m.label,
					icon: m.icon,
					hint: i === 0 ? 'M' : undefined,
					dividerBefore: i === 0,
					active: ctx.activeTool === 'marquee' && ctx.marqueeKind === m.id,
					onSelect: () => {
						ctx.setMarqueeKind(m.id)
						ctx.selectTool('marquee')
					}
				}))
			]

		case 'lasso':
			return LASSO_KINDS.map((m, i) => ({
				id: `lasso-${m.id}`,
				label: m.label,
				icon: m.icon,
				hint: i === 0 ? 'L' : 'Shift+L',
				active: ctx.activeTool === 'lasso' && ctx.lassoKind === m.id,
				onSelect: () => {
					ctx.setLassoKind(m.id)
					ctx.selectTool('lasso')
				}
			}))

		case 'smart-select':
			return [
				...SMART_SELECT_KINDS.map((m, i) => ({
					id: `smart-${m.id}`,
					label: m.label,
					icon: m.icon,
					hint: i === 0 ? 'W' : undefined,
					active: ctx.activeTool === 'smart-select' && ctx.smartSelectKind === m.id,
					onSelect: () => {
						ctx.setSmartSelectKind(m.id)
						ctx.selectTool('smart-select')
					}
				})),
				...(ctx.runSelectSubject
					? [
							{
								id: 'smart-select-subject',
								label: 'Select Subject (Local $0)',
								icon: 'select-subject' as const,
								dividerBefore: true,
								onSelect: () => {
									ctx.selectTool('smart-select')
									ctx.runSelectSubject?.()
								}
							}
						]
					: []),
				{
					id: 'vector-blend-tool',
					label: 'Blend Tool (Click A → B)',
					icon: 'blend-tool',
					hint: 'Shift+B',
					dividerBefore: true,
					active: ctx.activeTool === 'blend',
					onSelect: () => ctx.selectTool('blend')
				}
			]

		case 'blend':
			return [
				{
					id: 'vector-blend-tool',
					label: 'Blend Tool (Click A → B)',
					icon: 'blend-tool',
					hint: 'Shift+B',
					active: ctx.activeTool === 'blend',
					onSelect: () => ctx.selectTool('blend')
				},
				{
					id: 'blend-to-smart',
					label: 'Smart Select Tools',
					icon: 'marquee-smart-object',
					hint: 'W',
					dividerBefore: true,
					onSelect: () => ctx.selectTool('smart-select')
				}
			]

		case 'crop':
		case 'artboard':
			return [
				{
					id: 'crop-free',
					label: 'Free Crop',
					icon: 'crop-free',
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
					icon: 'ratio-square',
					active: ctx.activeTool === 'crop' && ctx.cropAspect === '1:1',
					onSelect: () => {
						ctx.setCropAspect('1:1')
						ctx.selectTool('crop')
					}
				},
				{
					id: 'crop-4-5',
					label: 'Portrait (4:5)',
					icon: 'ratio-portrait',
					active: ctx.activeTool === 'crop' && ctx.cropAspect === '4:5',
					onSelect: () => {
						ctx.setCropAspect('4:5')
						ctx.selectTool('crop')
					}
				},
				{
					id: 'crop-16-9',
					label: 'Landscape (16:9)',
					icon: 'ratio-landscape',
					active: ctx.activeTool === 'crop' && ctx.cropAspect === '16:9',
					onSelect: () => {
						ctx.setCropAspect('16:9')
						ctx.selectTool('crop')
					}
				},
				{
					id: 'crop-trim',
					label: 'Trim to Visible Layers',
					icon: 'crop-trim',
					dividerBefore: true,
					onSelect: () => {
						ctx.selectTool('crop')
						ctx.trimCropToVisible()
					}
				},
				{
					id: 'crop-resize-dialog',
					label: 'Resize Canvas…',
					icon: 'canvas-resize',
					onSelect: ctx.openCropDialog
				},
				{
					id: 'artboard-tool',
					label: 'Artboard Tool (Multi-Artboards)',
					icon: 'artboard',
					hint: 'Shift+O',
					dividerBefore: true,
					active: ctx.activeTool === 'artboard',
					onSelect: () => ctx.selectTool('artboard')
				},
				{
					id: 'persp-grid-tool',
					label: 'Perspective Grid (1/2/3-Pt)',
					icon: 'perspective-grid',
					hint: 'Shift+P',
					active: ctx.activeTool === 'perspective-grid',
					onSelect: () => ctx.selectTool('perspective-grid')
				}
			]

		case 'pixel-pencil':
			return [
				{
					id: 'pixel-1px',
					label: '1px Crisp Pixel Pencil',
					icon: 'pixel-1px',
					hint: 'N',
					active: ctx.activeTool === 'pixel-pencil' && (ctx.pixelPencilSize ?? 1) === 1,
					onSelect: () => {
						ctx.setPixelPencilSize?.(1)
						ctx.selectTool('pixel-pencil')
					}
				},
				{
					id: 'pixel-2px',
					label: '2×2 Pixel Block Pencil',
					icon: 'pixel-2px',
					hint: 'Shift+N',
					active: ctx.activeTool === 'pixel-pencil' && ctx.pixelPencilSize === 2,
					onSelect: () => {
						ctx.setPixelPencilSize?.(2)
						ctx.selectTool('pixel-pencil')
					}
				},
				{
					id: 'pixel-mirror-x',
					label: ctx.pixelMirrorX ? 'Mirror-X Symmetry: ON' : 'Toggle Mirror-X Symmetry',
					icon: 'pixel-mirror',
					dividerBefore: true,
					active: Boolean(ctx.pixelMirrorX),
					onSelect: () => {
						ctx.togglePixelMirrorX?.()
						ctx.selectTool('pixel-pencil')
					}
				}
			]

		case 'heal':
			return [
				...HEAL_MODES.map((m, i) => ({
					id: `heal-${m.id}`,
					label: m.label,
					icon: m.icon,
					hint: i === 0 ? 'J' : 'Shift+J',
					active: ctx.activeTool === 'heal' && (ctx.healMode ?? 'spot-heal') === m.id,
					onSelect: () => {
						ctx.setHealMode?.(m.id)
						ctx.selectTool('heal')
					}
				})),
				{
					id: 'heal-to-clone',
					label: 'Clone Stamp Tool (Alt+Click)',
					icon: 'heal-clone' as const,
					hint: 'S',
					dividerBefore: true,
					active: ctx.activeTool === 'clone',
					onSelect: () => ctx.selectTool('clone')
				},
				{
					id: 'heal-to-graph',
					label: 'Data Graph Tool',
					icon: 'graph-column' as const,
					hint: 'J (Vec)',
					dividerBefore: true,
					active: ctx.activeTool === 'graph',
					onSelect: () => ctx.selectTool('graph')
				}
			]

		case 'clone':
			return [
				{
					id: 'clone-stamp-tool',
					label: 'Clone Stamp Tool (Alt+Click)',
					icon: 'heal-clone',
					hint: 'S',
					active: ctx.activeTool === 'clone',
					onSelect: () => ctx.selectTool('clone')
				},
				{
					id: 'clone-to-heal-brush',
					label: 'Healing Brush (Poisson Alt+Click)',
					icon: 'heal-brush',
					hint: 'J',
					onSelect: () => {
						ctx.setHealMode?.('heal-brush')
						ctx.selectTool('heal')
					}
				},
				{
					id: 'clone-to-symbols',
					label: 'Symbol Sprayer Tool',
					icon: 'symbol-sprayer',
					hint: 'Shift+S',
					dividerBefore: true,
					active: ctx.activeTool === 'symbol-sprayer',
					onSelect: () => ctx.selectTool('symbol-sprayer')
				}
			]

		case 'graph':
			return [
				...(
					[
						{ id: 'column', label: 'Column / Bar Graph', icon: 'graph-column' as const },
						{ id: 'line', label: 'Line Graph', icon: 'graph-line' as const },
						{ id: 'area', label: 'Area Graph', icon: 'graph-area' as const },
						{ id: 'pie', label: 'Pie / Donut Graph', icon: 'graph-pie' as const },
						{ id: 'radar', label: 'Radar Graph', icon: 'graph-radar' as const },
						{ id: 'scatter', label: 'Scatter Graph', icon: 'graph-scatter' as const }
					] as const
				).map((g, idx) => ({
					id: `graph-${g.id}`,
					label: g.label,
					icon: g.icon,
					hint: idx === 0 ? 'J' : undefined,
					active: ctx.activeTool === 'graph' && (ctx.activeGraphKind ?? 'column') === g.id,
					onSelect: () => {
						ctx.setActiveGraphKind?.(g.id)
						ctx.selectTool('graph')
					}
				})),
				...(ctx.openGraphDataPanel
					? [
							{
								id: 'graph-open-data',
								label: 'Graph Data Editor…',
								icon: 'graph-column' as const,
								dividerBefore: true,
								onSelect: () => {
									ctx.selectTool('graph')
									ctx.openGraphDataPanel?.()
								}
							}
						]
					: []),
				{
					id: 'graph-to-heal',
					label: 'Spot Heal / Clone Stamp',
					icon: 'heal-spot' as const,
					dividerBefore: true,
					onSelect: () => ctx.selectTool('heal')
				}
			]

		case 'perspective-grid':
			return [
				...(
					[
						{ id: '1-point', label: '1-Point Perspective Grid' },
						{ id: '2-point', label: '2-Point Perspective Grid' },
						{ id: '3-point', label: '3-Point Perspective Grid' }
					] as const
				).map((m, idx) => ({
					id: `persp-${m.id}`,
					label: m.label,
					icon: 'perspective-grid' as const,
					hint: idx === 1 ? 'Shift+P' : undefined,
					active:
						ctx.activeTool === 'perspective-grid' &&
						(ctx.perspectiveGridMode ?? '2-point') === m.id,
					onSelect: () => {
						ctx.setPerspectiveGridMode?.(m.id)
						ctx.selectTool('perspective-grid')
					}
				})),
				...(ctx.togglePerspectiveGrid
					? [
							{
								id: 'persp-toggle',
								label: 'Show / Hide Perspective Grid',
								icon: 'perspective-grid' as const,
								dividerBefore: true,
								onSelect: ctx.togglePerspectiveGrid
							}
						]
					: [])
			]

		case 'tone-brush':
			return [
				...TONE_BRUSH_MODES.map((m, i) => ({
					id: `tone-${m.id}`,
					label: m.label,
					icon: m.icon,
					hint: i === 0 ? 'O' : undefined,
					active: ctx.activeTool === 'tone-brush' && (ctx.toneBrushMode ?? 'dodge') === m.id,
					onSelect: () => {
						ctx.setToneBrushMode?.(m.id)
						ctx.selectTool('tone-brush')
					}
				})),
				{
					id: 'vector-width-tool',
					label: 'Variable Width Tool',
					icon: 'width-tool',
					hint: 'Shift+W',
					dividerBefore: true,
					active: ctx.activeTool === 'width',
					onSelect: () => ctx.selectTool('width')
				}
			]

		case 'width':
			return [
				{
					id: 'vector-width-tool',
					label: 'Variable Width Tool',
					icon: 'width-tool',
					hint: 'Shift+W',
					active: ctx.activeTool === 'width',
					onSelect: () => ctx.selectTool('width')
				},
				{
					id: 'width-to-tone',
					label: 'Dodge / Burn / Sponge',
					icon: 'tone-dodge',
					dividerBefore: true,
					onSelect: () => ctx.selectTool('tone-brush')
				}
			]

		case 'paint':
			return [
				...BRUSH_PRESETS.map((p, i) => ({
					id: `paint-${p.id}`,
					label: p.label,
					icon: `brush-${p.id}` as ToolSubIconId,
					hint: i === 0 ? 'B' : undefined,
					active:
						ctx.activeTool === 'paint' &&
						ctx.brushTargetMode === 'auto' &&
						ctx.brushPreset === p.id,
					onSelect: () => {
						ctx.setBrushTargetMode('auto')
						ctx.setBrushPreset(p.id)
						ctx.selectTool('paint')
					}
				})),
				{
					id: 'paint-ai-mask',
					label: 'AI Edit Mask Brush (Red)',
					icon: 'mask-ai',
					dividerBefore: true,
					active: ctx.activeTool === 'paint' && ctx.brushTargetMode === 'ai-mask',
					onSelect: () => {
						ctx.setBrushTargetMode('ai-mask')
						ctx.selectTool('paint')
					}
				},
				...(ctx.addAiGuideLayer
					? [
							{
								id: 'paint-new-ai-guide',
								label: 'New AI Guide Layer (No Export)',
								icon: 'ai-guide' as const,
								onSelect: () => {
									ctx.addAiGuideLayer?.()
									ctx.setBrushTargetMode('auto')
									ctx.selectTool('paint')
								}
							}
						]
					: [])
			]

		case 'eraser':
			return [
				...ERASER_MODES.map((m, i) => ({
					id: `eraser-${m.id}`,
					label: m.label,
					icon: m.icon,
					hint: i === 0 ? 'E' : 'Shift+E',
					active: ctx.activeTool === 'eraser' && ctx.eraserMode === m.id,
					onSelect: () => {
						ctx.setEraserMode(m.id)
						ctx.selectTool('eraser')
					}
				})),
				...(ctx.hasMask
					? [
							{
								id: 'eraser-mask-invert',
								label: 'Invert Layer Mask',
								icon: 'mask-invert' as const,
								dividerBefore: true,
								onSelect: ctx.invertSelectedMask
							}
						]
					: [])
			]

		case 'fill':
		case 'mesh':
			return [
				...FILL_MODES.map((m, i) => ({
					id: `fill-${m.id}`,
					label: m.label,
					icon: m.icon,
					hint: i === 0 ? 'G' : 'Shift+G',
					active: ctx.activeTool === 'fill' && (ctx.fillToolMode ?? 'linear') === m.id,
					dividerBefore: m.id === 'bucket',
					onSelect: () => {
						ctx.setFillToolMode?.(m.id)
						ctx.selectTool('fill')
					}
				})),
				{
					id: 'fill-gradient-mesh',
					label: 'Gradient Mesh Tool',
					icon: 'mesh-tool',
					hint: 'Shift+U',
					dividerBefore: true,
					active: ctx.activeTool === 'mesh',
					onSelect: () => ctx.selectTool('mesh')
				},
				{
					id: 'fill-live-paint',
					label: 'Live Paint Bucket',
					icon: 'live-paint',
					hint: 'Shift+K',
					active: ctx.activeTool === 'live-paint',
					onSelect: () => ctx.selectTool('live-paint')
				}
			]

		case 'pen':
			return PEN_MODES.map((m, i) => ({
				id: `pen-${m.id}`,
				label: m.label,
				icon: m.icon,
				hint: i === 0 ? 'P' : undefined,
				dividerBefore: m.id === 'pencil' || m.id === 'scissors' || m.id === 'add-anchor',
				active: ctx.activeTool === 'pen' && ctx.penMode === m.id,
				onSelect: () => {
					ctx.setPenMode(m.id)
					ctx.selectTool('pen')
				}
			}))

		case 'shape':
		case 'intertwine':
			return [
				...SHAPE_KINDS.map((s, i) => ({
					id: `shape-${s.id}`,
					label: s.label,
					icon: `shape-${s.id}` as ToolSubIconId,
					hint: i === 0 ? 'U' : undefined,
					active: ctx.activeTool === 'shape' && ctx.shapeKind === s.id,
					onSelect: () => {
						ctx.setShapeKind(s.id)
						ctx.selectTool('shape')
					}
				})),
				{
					id: 'shape-intertwine',
					label: 'Intertwine (Over / Under Weave)',
					icon: 'intertwine',
					dividerBefore: true,
					active: ctx.activeTool === 'intertwine',
					onSelect: () => {
						if (ctx.makeIntertwine) ctx.makeIntertwine()
						else ctx.selectTool('intertwine')
					}
				},
				...(ctx.canApplyBoolean && ctx.applyVectorBoolean
					? VECTOR_BOOLEAN_OPS.map((op, idx) => ({
							id: `shape-bool-${op.id}`,
							label: `Pathfinder: ${op.label}`,
							icon: op.icon,
							dividerBefore: idx === 0,
							onSelect: () => ctx.applyVectorBoolean?.(op.id)
						}))
					: []),
				...(ctx.openImageTracePanel
					? [
							{
								id: 'shape-image-trace',
								label: 'Image Trace (Vectorize)…',
								icon: 'image-trace' as const,
								dividerBefore: true,
								onSelect: ctx.openImageTracePanel
							}
						]
					: []),
				...(ctx.openProceduralDialog
					? [
							{
								id: 'shape-procedural-studio',
								label: 'Procedural Vector Studio…',
								icon: 'procedural-studio' as const,
								dividerBefore: !ctx.openImageTracePanel,
								onSelect: ctx.openProceduralDialog
							}
						]
					: []),
				...(ctx.openPatternDialog
					? [
							{
								id: 'shape-pattern-studio',
								label: 'Pattern & Tile Studio…',
								icon: 'pattern-studio' as const,
								onSelect: ctx.openPatternDialog
							}
						]
					: [])
			]

		case 'text':
		case 'touch-type':
			return [
				{
					id: 'text-tool',
					label: 'Type Tool (Click Canvas)',
					icon: 'text-type',
					hint: 'T',
					active: ctx.activeTool === 'text',
					onSelect: () => ctx.selectTool('text')
				},
				{
					id: 'touch-type-tool',
					label: 'Touch Type Tool (Per-Glyph)',
					icon: 'touch-type',
					hint: 'Shift+T',
					active: ctx.activeTool === 'touch-type',
					onSelect: () => ctx.selectTool('touch-type')
				},
				...(ctx.attachTypeOnPath
					? [
							{
								id: 'text-on-path',
								label: 'Type on a Path',
								icon: 'text-on-path' as const,
								dividerBefore: true,
								onSelect: ctx.attachTypeOnPath
							}
						]
					: []),
				...(ctx.createTextOutlines
					? [
							{
								id: 'text-create-outlines',
								label: 'Create Outlines (Exact Curves)',
								icon: 'pen-tool' as const,
								hint: 'Ctrl+Shift+O',
								onSelect: ctx.createTextOutlines
							}
						]
					: []),
				{
					id: 'text-add',
					label: 'Add Heading Layer',
					icon: 'text-heading',
					dividerBefore: true,
					onSelect: () => {
						ctx.selectTool('text')
						ctx.addHeadingText()
					}
				}
			]

		case 'symbol-sprayer':
			return [
				...(
					[
						{ id: 'spray', label: 'Symbol Sprayer (Scatter / Alt Erase)' },
						{ id: 'shift', label: 'Symbol Shifter (Push)' },
						{ id: 'size', label: 'Symbol Sizer (Scale / Alt Shrink)' },
						{ id: 'spin', label: 'Symbol Spinner (Rotate)' },
						{ id: 'stain', label: 'Symbol Stainer (Tint)' },
						{ id: 'screen', label: 'Symbol Screener (Opacity)' }
					] as const
				).map((m, idx) => ({
					id: `sym-mode-${m.id}`,
					label: m.label,
					icon: 'symbol-sprayer' as const,
					hint: idx === 0 ? 'Shift+S' : undefined,
					active: ctx.activeTool === 'symbol-sprayer' && ctx.symbolSprayerMode === m.id,
					onSelect: () => {
						ctx.setSymbolSprayerMode?.(m.id)
						ctx.selectTool('symbol-sprayer')
					}
				})),
				...(ctx.openSymbolsPanel
					? [
							{
								id: 'sym-open-library',
								label: 'Symbols Library…',
								icon: 'symbol-sprayer' as const,
								dividerBefore: true,
								onSelect: ctx.openSymbolsPanel
							}
						]
					: []),
				{
					id: 'sym-to-clone',
					label: 'Clone Stamp Tool (Alt+Click)',
					icon: 'heal-clone' as const,
					hint: 'S',
					dividerBefore: true,
					onSelect: () => ctx.selectTool('clone')
				}
			]

		case 'light':
			return [
				{
					id: 'light-point',
					label: 'Point Light (3D)',
					icon: 'light-point',
					hint: 'K',
					active: ctx.activeTool === 'light' && ctx.selectedLightKind === 'point',
					onSelect: () => {
						ctx.selectTool('light')
						ctx.setSelectedLightKind('point')
					}
				},
				{
					id: 'light-directional',
					label: 'Directional Light',
					icon: 'light-directional',
					active: ctx.activeTool === 'light' && ctx.selectedLightKind === 'directional',
					onSelect: () => {
						ctx.selectTool('light')
						ctx.setSelectedLightKind('directional')
					}
				},
				{
					id: 'light-rim',
					label: 'Rim Backlight',
					icon: 'light-rim',
					active: ctx.activeTool === 'light' && ctx.selectedLightKind === 'rim',
					onSelect: () => {
						ctx.selectTool('light')
						ctx.setSelectedLightKind('rim')
					}
				},
				{
					id: 'light-add',
					label: 'Add New 3D Light',
					icon: 'light-add',
					dividerBefore: true,
					onSelect: () => {
						ctx.selectTool('light')
						ctx.addLight()
					}
				},
				{
					id: 'vector-live-paint',
					label: 'Live Paint Bucket',
					icon: 'live-paint',
					hint: 'Shift+K',
					dividerBefore: true,
					active: ctx.activeTool === 'live-paint',
					onSelect: () => ctx.selectTool('live-paint')
				}
			]

		case 'live-paint':
			return [
				{
					id: 'vector-live-paint',
					label: 'Live Paint Bucket',
					icon: 'live-paint',
					hint: 'Shift+K',
					active: ctx.activeTool === 'live-paint',
					onSelect: () => ctx.selectTool('live-paint')
				},
				{
					id: 'live-paint-to-light',
					label: '3D Light Tool',
					icon: 'light-point',
					hint: 'K',
					dividerBefore: true,
					onSelect: () => ctx.selectTool('light')
				}
			]

		case 'eyedropper':
			return [
				{
					id: 'eye-tool',
					label: 'Color Sampler',
					icon: 'eyedropper',
					hint: 'I / Alt',
					active: ctx.activeTool === 'eyedropper',
					onSelect: () => ctx.selectTool('eyedropper')
				},
				...(ctx.openRecolorDialog
					? [
							{
								id: 'eye-recolor-artwork',
								label: 'Recolor Artwork…',
								icon: 'recolor-artwork' as const,
								dividerBefore: true,
								onSelect: ctx.openRecolorDialog
							}
						]
					: []),
				...(ctx.eyedropperHex
					? [
							{
								id: 'eye-brush',
								label: `Apply ${ctx.eyedropperHex} → Brush`,
								icon: 'swatch-brush' as const,
								swatchColor: ctx.eyedropperHex,
								dividerBefore: true,
								onSelect: () => ctx.applyEyedropperTo('brush')
							},
							{
								id: 'eye-shape',
								label: `Apply ${ctx.eyedropperHex} → Shape`,
								icon: 'swatch-shape' as const,
								swatchColor: ctx.eyedropperHex,
								onSelect: () => ctx.applyEyedropperTo('shape')
							},
							{
								id: 'eye-copy',
								label: `Copy ${ctx.eyedropperHex}`,
								icon: 'copy' as const,
								onSelect: () => ctx.applyEyedropperTo('copy')
							}
						]
					: [])
			]

		case 'hand':
			return [
				{
					id: 'hand-pan',
					label: 'Hand Pan',
					icon: 'hand-pan',
					hint: 'H / Space',
					active: ctx.activeTool === 'hand',
					onSelect: () => ctx.selectTool('hand')
				},
				{
					id: 'hand-fit',
					label: 'Fit to Screen',
					icon: 'fit-canvas',
					hint: 'Ctrl+0',
					dividerBefore: true,
					onSelect: ctx.fitCanvas
				},
				{
					id: 'hand-100',
					label: 'Actual Pixels (100%)',
					icon: 'zoom-100',
					hint: 'Ctrl+1',
					onSelect: () => ctx.zoomStep(1, true)
				}
			]

		case 'zoom':
			return [
				{
					id: 'zoom-tool',
					label: 'Zoom Tool',
					icon: 'zoom-tool',
					hint: 'Z',
					active: ctx.activeTool === 'zoom',
					onSelect: () => ctx.selectTool('zoom')
				},
				{
					id: 'zoom-in',
					label: 'Zoom In',
					icon: 'zoom-in',
					hint: 'Ctrl++',
					dividerBefore: true,
					onSelect: () => ctx.zoomStep(1.25)
				},
				{
					id: 'zoom-out',
					label: 'Zoom Out',
					icon: 'zoom-out',
					hint: 'Ctrl+-',
					onSelect: () => ctx.zoomStep(0.8)
				},
				{
					id: 'zoom-fit',
					label: 'Fit to Screen',
					icon: 'fit-canvas',
					hint: 'Ctrl+0',
					onSelect: ctx.fitCanvas
				},
				{
					id: 'zoom-100',
					label: 'Actual Pixels (100%)',
					icon: 'zoom-100',
					hint: 'Ctrl+1',
					onSelect: () => ctx.zoomStep(1, true)
				}
			]
	}
}
