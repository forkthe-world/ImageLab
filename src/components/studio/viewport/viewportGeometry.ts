// Viewport Geometry & Draft Helpers
// ---------------------------------
// Description: Pure artboard/layer coordinate math, transform handles, cursor mapping,
// and imperative drag-draft composition helpers shared by Viewport and its overlay renderer.

import type { CropHandleKind, CropRect } from '../../../lib/canvasCrop'
import {
	getLayerContentFrame,
	solveLayerOriginForAnchor,
	type LayerContentFrame
} from '../../../lib/contentBounds'
import { normalizeSelectedIds } from '../../../lib/layerSelection'
import type { SmartAlignGuide, SmartSpacingGuide } from '../../../lib/smartGuides'
import type {
	CanvasSelection,
	Layer,
	Light3D,
	SelectionBooleanOp,
	SelectionPoint,
	StudioDocument,
	VectorAnchorNode,
	VectorPathSpec
} from '../../../lib/types'
import {
	buildPlanarArrangement,
	collectVectorSceneLeafTargets,
	extractDocumentArrangementInputs,
	isVectorCapableLayer,
	type PlanarArrangement,
	type VectorTargetRef
} from '../../../lib/vector'

export { getLayerContentFrame, solveLayerOriginForAnchor, type LayerContentFrame }

export const RULER_PX = 17

export type HandleKind = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rot'

export interface HandlePt {
	kind: HandleKind
	ax: number
	ay: number
}

export interface ViewportCam {
	panX: number
	panY: number
	zoom: number
}

export interface ViewportDraft {
	layerPatch: Record<string, Partial<Layer>>
	lightPatch: Record<string, Partial<Light3D>>
	wipeX: number | null
	parallaxX: number | null
	parallaxY: number | null
	liveMaskOverride: { layerId: string; canvas: HTMLCanvasElement } | null
	liveRasterOverride: { layerId: string; canvas: HTMLCanvasElement } | null
	draftShape: { x0: number; y0: number; x1: number; y1: number } | null
	draftGradient: {
		x0: number
		y0: number
		x1: number
		y1: number
		kind: 'linear' | 'radial' | 'conic'
	} | null
	hoverLayer: Layer | null
	hoverHandle: HandleKind | null
	hoverLightId: string | null
	hoverWipe: boolean
	hoverGuideAxis: 'x' | 'y' | null
	draftGuide: { guideId: string | null; axis: 'x' | 'y'; pos: number } | null
	snapX: number | null
	snapY: number | null
	smartGuides: SmartAlignGuide[]
	spacingGuides: SmartSpacingGuide[]
	hudText: string | null
	loupeHex: string | null
	marquee: { x0: number; y0: number; x1: number; y1: number } | null
	zoomBox: { x0: number; y0: number; x1: number; y1: number } | null
	draftSelection: CanvasSelection | null
	polyDraft: { points: SelectionPoint[]; cursor: SelectionPoint; nearStart: boolean } | null
	smartBrushPts: SelectionPoint[] | null
	smartObjectBox: { x0: number; y0: number; x1: number; y1: number } | null
	smartHoverSelection: CanvasSelection | null
	draftCrop: CropRect | null
	hoverCropHandle: CropHandleKind | null
	brushResizePreview: {
		sx: number
		sy: number
		size: number
		hardness: number
		color: string
		isSmartBrush: boolean
	} | null
	penDraft: {
		nodes: VectorAnchorNode[]
		cursor: { x: number; y: number }
		nearStart: boolean
		resume?: {
			layerId: string
			subPathId: string
		}
	} | null
	vectorSegmentHover: {
		ax: number
		ay: number
		kind: 'add' | 'delete' | 'convert' | 'anchor' | 'handle' | 'segment'
	} | null
	nodeMarquee: { x0: number; y0: number; x1: number; y1: number } | null
	compareUnlit: boolean
	shapeBuilderCache: {
		key: string
		targets: import('../../../lib/vector/vectorSelection').VectorTargetRef[]
		arr: import('../../../lib/vector/planarArrangement').PlanarArrangement
	} | null
	shapeBuilderHoverCellId: string | null
	shapeBuilderDragCellIds: string[]
	shapeBuilderEraseMode: boolean
	shapeBuilderTrail: Array<{ x: number; y: number }>
	freehandVectorPts: Array<{ x: number; y: number }> | null
	freehandVectorMode: 'pencil' | 'smooth' | 'join' | 'path-eraser' | 'knife' | null
	vectorSnap: import('../../../lib/vector/pathTools').VectorSnapResult | null
	hoverCornerWidget: { layerId: string; nodeId: string; x: number; y: number } | null
	widthToolHover: {
		layerId: string
		t: number
		ax: number
		ay: number
		leftAx: number
		leftAy: number
		rightAx: number
		rightAy: number
		totalPx: number
	} | null
	livePaintCache: {
		key: string
		arr: import('../../../lib/vector/livePaint').LivePaintArrangement
	} | null
	livePaintHoverFaceId: string | null
	intertwineHoverCrossingId: string | null
	intertwineLassoPts: Array<{ x: number; y: number }> | null
	blendHoverLayerId: string | null
	draftArtboardRect: { x: number; y: number; width: number; height: number } | null
	draftGraphFrame: { x0: number; y0: number; x1: number; y1: number } | null
	draftStoryFrameBox: { x0: number; y0: number; x1: number; y1: number } | null
	hoverTableDivider: { layerId: string; axis: 'col' | 'row'; index: number } | null
	hoverPerspectiveHandle: import('./vectorAnnotators').PerspectiveGridHandlePart | null
	/** Cached artboard-space source canvas for 120fps live transformed Clone/Heal ghost cursor overlay. */
	clonePreviewCanvas: HTMLCanvasElement | null
	/** Active tracking source position in artboard coordinates during Clone/Heal drag. */
	cloneActiveSrcArt: { x: number; y: number } | null
	/** Live painted stroke mask strokes (artboard coords) for Stroke-Mask Spot Heal & Remove Brush. */
	retouchMaskStrokes: Array<{
		points: Array<{ x: number; y: number }>
		radiusArt: number
		erase?: boolean
	}>
	/** Interactive Patch Tool lasso + live drag offset preview. */
	patchDraft: {
		phase: 'lasso' | 'drag'
		points: Array<{ x: number; y: number }>
		offsetX: number
		offsetY: number
		previewCanvas: HTMLCanvasElement | null
	} | null
}

export type ViewportDragState =
	| null
	| { kind: 'pan'; startX: number; startY: number; origPanX: number; origPanY: number }
	| {
			kind: 'zoom-box'
			startSx: number
			startSy: number
			startAx: number
			startAy: number
			dragged: boolean
			zoomOut: boolean
	  }
	| {
			kind: 'layer'
			primaryId: string
			startX: number
			startY: number
			moved: boolean
			collapseOnClickId: string | null
			items: Array<{ id: string; origX: number; origY: number }>
	  }
	| {
			kind: 'marquee'
			startAx: number
			startAy: number
			additive: boolean
			baseIds: string[]
	  }
	| {
			kind: 'pixel-marquee'
			startAx: number
			startAy: number
			points?: Array<{ x: number; y: number }>
			booleanOp?: SelectionBooleanOp
	  }
	| {
			kind: 'poly-lasso-seg'
			startAx: number
			startAy: number
			dragged: boolean
	  }
	| {
			kind: 'smart-brush'
			points: SelectionPoint[]
			booleanOp: SelectionBooleanOp
	  }
	| {
			kind: 'smart-object-box'
			startAx: number
			startAy: number
			dragged: boolean
			isNegative: boolean
			isAdditive: boolean
	  }
	| {
			kind: 'resize'
			layerId: string
			handle: Exclude<HandleKind, 'rot'>
			startAx: number
			startAy: number
			origLayer: Layer
	  }
	| {
			kind: 'rotate'
			layerId: string
			cx: number
			cy: number
			startAngle: number
			origRot: number
			origLayer: Layer
			pivotLocal: { lx: number; ly: number }
	  }
	| { kind: 'light'; lightId: string; zMode: boolean; startSy: number; origZ: number }
	| { kind: 'wipe' }
	| { kind: 'guide'; guideId: string | null; axis: 'x' | 'y'; pos: number }
	| {
			kind: 'paint'
			mode: 'mask' | 'erase-mask' | 'color' | 'erase-pixel'
			layerId: string
			maskColor?: string
			useBrushPreset?: boolean
			useGpuBrush?: boolean
	  }
	| {
			kind: 'pen-new-node'
			nodeIndex: number
			startAx: number
			startAy: number
	  }
	| {
			kind: 'vector-node-move'
			layerId: string
			sceneNodeId?: string
			origLayer?: Layer
			localToArt?: import('../../../lib/vector/vectorTypes').Matrix2D
			artToLocal?: import('../../../lib/vector/vectorTypes').Matrix2D
			startLx: number
			startLy: number
			basePath: VectorPathSpec
			origPositions: Record<string, { x: number; y: number }>
			moved: boolean
			isVectorMask?: boolean
	  }
	| {
			kind: 'vector-handle-drag'
			layerId: string
			sceneNodeId?: string
			origLayer?: Layer
			localToArt?: import('../../../lib/vector/vectorTypes').Matrix2D
			artToLocal?: import('../../../lib/vector/vectorTypes').Matrix2D
			subPathId: string
			nodeId: string
			which: 'in' | 'out'
			basePath: VectorPathSpec
			pullFromAnchor?: boolean
			moved?: boolean
			isVectorMask?: boolean
	  }
	| {
			kind: 'vector-segment-bend'
			layerId: string
			sceneNodeId?: string
			origLayer?: Layer
			localToArt?: import('../../../lib/vector/vectorTypes').Matrix2D
			artToLocal?: import('../../../lib/vector/vectorTypes').Matrix2D
			subPathId: string
			segIndex: number
			t: number
			startLx: number
			startLy: number
			basePath: VectorPathSpec
			moved: boolean
			isVectorMask?: boolean
	  }
	| {
			kind: 'vector-node-marquee'
			layerId: string
			sceneNodeId?: string
			localToArt?: import('../../../lib/vector/vectorTypes').Matrix2D
			startAx: number
			startAy: number
			additive: boolean
			baseNodeIds: string[]
			isVectorMask?: boolean
	  }
	| {
			kind: 'live-corner-drag'
			layerId: string
			sceneNodeId?: string
			origLayer?: Layer
			localToArt?: import('../../../lib/vector/vectorTypes').Matrix2D
			artToLocal?: import('../../../lib/vector/vectorTypes').Matrix2D
			localUnitsPerArtPx?: number
			basePath: VectorPathSpec
			widget: import('../../../lib/vector/liveCorners').CornerWidgetInfo
			targetNodeIds: string[]
			baseRadii: import('../../../lib/vector/vectorTypes').VectorCornerRadius[]
			nextRadii: import('../../../lib/vector/vectorTypes').VectorCornerRadius[]
			moved: boolean
	  }
	| {
			kind: 'width-tool-drag'
			layerId: string
			sceneNodeId?: string
			origLayer?: Layer
			localToArt?: import('../../../lib/vector/vectorTypes').Matrix2D
			artToLocal?: import('../../../lib/vector/vectorTypes').Matrix2D
			t: number
			originLx: number
			originLy: number
			nx: number
			ny: number
			baseWidth: number
			startLeft: number
			startRight: number
			baseAppearance: import('../../../lib/vector/vectorTypes').VectorAppearance
			nextAppearance: import('../../../lib/vector/vectorTypes').VectorAppearance
			moved: boolean
	  }
	| {
			kind: 'vector-gradient-annotator'
			layerId: string
			sceneNodeId?: string
			origLayer?: Layer
			localToArt?: import('../../../lib/vector/vectorTypes').Matrix2D
			artToLocal?: import('../../../lib/vector/vectorTypes').Matrix2D
			part: 'start' | 'end' | 'focal' | 'aspect' | 'stop' | 'midpoint'
			stopIndex?: number
			bounds: import('../../../lib/vector/bezierMath').RectBounds
			baseAppearance: import('../../../lib/vector/vectorTypes').VectorAppearance
			nextPaint: import('./vectorAnnotators').GradientPaintEditable
			removedStop?: boolean
			moved: boolean
	  }
	| {
			kind: 'vector-freeform-drag'
			layerId: string
			sceneNodeId?: string
			origLayer?: Layer
			localToArt?: import('../../../lib/vector/vectorTypes').Matrix2D
			artToLocal?: import('../../../lib/vector/vectorTypes').Matrix2D
			part: 'point' | 'spread'
			stopId: string
			bounds: import('../../../lib/vector/bezierMath').RectBounds
			baseAppearance: import('../../../lib/vector/vectorTypes').VectorAppearance
			nextPaint: import('../../../lib/vector/vectorTypes').VectorFreeformGradientPaint
			moved: boolean
	  }
	| {
			kind: 'vector-mesh-drag'
			layerId: string
			sceneNodeId?: string
			origLayer?: Layer
			localToArt?: import('../../../lib/vector/vectorTypes').Matrix2D
			artToLocal?: import('../../../lib/vector/vectorTypes').Matrix2D
			part: 'vertex' | 'tangent'
			vertexId: string
			arm?: import('../../../lib/vector/gradientMesh').MeshTangentArm
			baseMesh: import('../../../lib/vector/vectorTypes').VectorGradientMeshSpec
			nextMesh: import('../../../lib/vector/vectorTypes').VectorGradientMeshSpec
			moved: boolean
	  }
	| {
			kind: 'vector-repeat-gizmo'
			layerId: string
			part: import('./vectorAnnotators').RepeatGizmoHit['part']
			startAx: number
			startAy: number
			baseRepeat: import('../../../lib/vector/vectorTypes').VectorRepeatSpec
			nextRepeat: import('../../../lib/vector/vectorTypes').VectorRepeatSpec
			moved: boolean
	  }
	| {
			kind: 'intertwine-lasso'
			layerId: string
			startAx: number
			startAy: number
			artPoints: Array<{ x: number; y: number }>
			reverse: boolean
			dragged: boolean
	  }
	| {
			kind: 'touch-type-glyph'
			layerId: string
			glyphIndex: number
			part: import('../../../lib/vector/touchType').TouchTypeHandlePart
			startLx: number
			startLy: number
			centerLx: number
			centerLy: number
			startAngle: number
			startDist: number
			baseTransform: import('../../../lib/types').TouchTypeGlyphTransform
			moved: boolean
	  }
	| {
			kind: 'symbol-sprayer'
			altReverse: boolean
			lastAx: number
			lastAy: number
			moved: boolean
	  }
	| {
			kind: 'artboard-move'
			artboardId: string
			startAx: number
			startAy: number
			lastAx: number
			lastAy: number
			origX: number
			origY: number
			duplicateMode: boolean
			moved: boolean
	  }
	| {
			kind: 'artboard-resize'
			artboardId: string
			handle: Exclude<HandleKind, 'rot'>
			startAx: number
			startAy: number
			origRect: { x: number; y: number; width: number; height: number }
			moved: boolean
	  }
	| {
			kind: 'artboard-new'
			startAx: number
			startAy: number
			curAx: number
			curAy: number
	  }
	| {
			kind: 'perspective-grid-handle'
			part: import('./vectorAnnotators').PerspectiveGridHandlePart
			startAx: number
			startAy: number
			origGrid: import('../../../lib/types').PerspectiveGridSpec
			moved: boolean
	  }
	| {
			kind: 'graph-frame'
			startAx: number
			startAy: number
			curAx: number
			curAy: number
			moved: boolean
	  }
	| {
			kind: 'vector-blend-spine-drag'
			layerId: string
			part: 'anchor' | 'handle' | 'segment'
			subPathId: string
			nodeId?: string
			which?: 'in' | 'out'
			segIndex?: number
			t?: number
			startSx: number
			startSy: number
			baseSpine: VectorPathSpec
			nextSpine: VectorPathSpec
			moved: boolean
	  }
	| {
			kind: 'shape-builder'
			targets: import('../../../lib/vector/vectorSelection').VectorTargetRef[]
			arr: import('../../../lib/vector/planarArrangement').PlanarArrangement
			cellIds: string[]
			eraseMode: boolean
			trail: Array<{ x: number; y: number }>
	  }
	| {
			kind: 'picture-frame-pan'
			layerId: string
			startAx: number
			startAy: number
			origOffsetX: number
			origOffsetY: number
			origScaleX: number
			origScaleY: number
			moved: boolean
	  }
	| {
			kind: 'story-thread-draw'
			sourceLayerId: string
			storyId: string
			startAx: number
			startAy: number
			moved: boolean
	  }
	| {
			kind: 'table-divider'
			layerId: string
			axis: 'col' | 'row'
			index: number
			startAx: number
			startAy: number
			origSpec: import('../../../lib/editorial').VectorTableSpec
			origSize: number
			moved: boolean
	  }
	| {
			kind: 'vector-freehand'
			mode: 'pencil' | 'smooth' | 'join' | 'path-eraser' | 'knife'
			layerId: string | null
			sceneNodeId?: string
			artToLocal?: import('../../../lib/vector/vectorTypes').Matrix2D
			localUnitsPerArtPx?: number
			artPoints: Array<{ x: number; y: number }>
	  }
	| {
			kind: 'vector-target-move'
			startAx: number
			startAy: number
			targets: import('../../../lib/vector/vectorSelection').VectorTargetRef[]
			origLayers: Record<string, Layer>
			detachedKind?: import('../../../lib/vector/editableTarget').LiveContainerLinkKind | null
			moved: boolean
	  }
	| { kind: 'shape'; startAx: number; startAy: number }
	| { kind: 'gradient'; startAx: number; startAy: number; gradKind: 'linear' | 'radial' | 'conic' }
	| {
			kind: 'crop'
			handle: CropHandleKind
			startAx: number
			startAy: number
			origRect: CropRect
			newDraw?: boolean
	  }
	| {
			kind: 'brush-resize'
			startClientX: number
			startClientY: number
			anchorSx: number
			anchorSy: number
			startSize: number
			startHardness: number
			target: 'brush' | 'smart-brush'
			maxSize: number
			color: string
	  }
	| {
			kind: 'pixel-pencil'
			layerId: string
			canvas: HTMLCanvasElement
			buf: import('../../../lib/pixelPipeline').RgbaBuffer
			snapshot: Uint8ClampedArray
			rawPoints: Array<[number, number]>
			colorTuple: [number, number, number, number]
			frameW: number | null
	  }
	| {
			kind: 'retouch'
			tool: 'heal' | 'clone' | 'tone-brush'
			healMode: import('../../../lib/types').HealToolMode
			layerId: string
			canvas: HTMLCanvasElement
			imgData: ImageData
			buf: import('../../../lib/pixelPipeline').RgbaBuffer
			sourceSnapshot: import('../../../lib/pixelPipeline').RgbaBuffer
			referenceBg: import('../../../lib/pixelPipeline').RgbaBuffer
			lastLx: number
			lastLy: number
			cloneOffX: number
			cloneOffY: number
			hasCloneSource: boolean
			/** Artboard-space source offset for live tracking `+` crosshair during drag. */
			artOffX: number
			artOffY: number
	  }
	| {
			kind: 'retouch-mask-stroke'
			mode: 'spot-heal' | 'remove'
			layerId: string
			strokeIndex: number
			erase: boolean
	  }
	| {
			kind: 'patch-lasso'
			layerId: string
			points: Array<{ x: number; y: number }>
	  }
	| {
			kind: 'patch-drag'
			layerId: string
			points: Array<{ x: number; y: number }>
			startAx: number
			startAy: number
			offsetX: number
			offsetY: number
	  }
	| {
			kind: 'retouch-pin-drag'
			layerId: string
			pinId: string
			part: 'target' | 'source'
			startLx: number
			startLy: number
			origPoints: Array<{ x: number; y: number }>
			origOffset: { dx: number; dy: number }
	  }

export function createInitialViewportDraft(): ViewportDraft {
	return {
		layerPatch: {},
		lightPatch: {},
		wipeX: null,
		parallaxX: null,
		parallaxY: null,
		liveMaskOverride: null,
		liveRasterOverride: null,
		draftShape: null,
		draftGradient: null,
		hoverLayer: null,
		hoverHandle: null,
		hoverLightId: null,
		hoverWipe: false,
		hoverGuideAxis: null,
		draftGuide: null,
		snapX: null,
		snapY: null,
		smartGuides: [],
		spacingGuides: [],
		hudText: null,
		loupeHex: null,
		marquee: null,
		zoomBox: null,
		draftSelection: null,
		polyDraft: null,
		smartBrushPts: null,
		smartObjectBox: null,
		smartHoverSelection: null,
		draftCrop: null,
		hoverCropHandle: null,
		brushResizePreview: null,
		penDraft: null,
		vectorSegmentHover: null,
		nodeMarquee: null,
		compareUnlit: false,
		shapeBuilderCache: null,
		shapeBuilderHoverCellId: null,
		shapeBuilderDragCellIds: [],
		shapeBuilderEraseMode: false,
		shapeBuilderTrail: [],
		freehandVectorPts: null,
		freehandVectorMode: null,
		vectorSnap: null,
		hoverCornerWidget: null,
		widthToolHover: null,
		livePaintCache: null,
		livePaintHoverFaceId: null,
		intertwineHoverCrossingId: null,
		intertwineLassoPts: null,
		blendHoverLayerId: null,
		draftArtboardRect: null,
		draftGraphFrame: null,
		draftStoryFrameBox: null,
		hoverTableDivider: null,
		hoverPerspectiveHandle: null,
		clonePreviewCanvas: null,
		cloneActiveSrcArt: null,
		retouchMaskStrokes: [],
		patchDraft: null
	}
}

export function getLayerGeometry(layer: Layer) {
	const absSx = Math.max(0.01, Math.abs(layer.scaleX))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY))
	const w = layer.width * absSx
	const h = layer.height * absSy
	const cx = layer.x + w * 0.5
	const cy = layer.y + h * 0.5
	const rad = (layer.rotation * Math.PI) / 180
	return { w, h, cx, cy, rad, cos: Math.cos(rad), sin: Math.sin(rad) }
}

export function localToArt(layer: Layer, lx: number, ly: number): { ax: number; ay: number } {
	const { cx, cy, cos, sin } = getLayerGeometry(layer)
	return {
		ax: cx + lx * cos - ly * sin,
		ay: cy + lx * sin + ly * cos
	}
}

export function artToLayerPx(layer: Layer, ax: number, ay: number): { lx: number; ly: number } {
	const absSx = Math.max(0.01, Math.abs(layer.scaleX))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY))
	const cx = layer.x + layer.width * absSx * 0.5
	const cy = layer.y + layer.height * absSy * 0.5
	const rad = (layer.rotation * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const sx = (layer.scaleX < 0 ? -1 : 1) * absSx
	const sy = (layer.scaleY < 0 ? -1 : 1) * absSy
	const dx = ax - cx
	const dy = ay - cy
	return {
		lx: (dx * cos + dy * sin) / sx + layer.width * 0.5,
		ly: (-dx * sin + dy * cos) / sy + layer.height * 0.5
	}
}

export function layerPxToArt(layer: Layer, lx: number, ly: number): { ax: number; ay: number } {
	const absSx = Math.max(0.01, Math.abs(layer.scaleX))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY))
	const cx = layer.x + layer.width * absSx * 0.5
	const cy = layer.y + layer.height * absSy * 0.5
	const rad = (layer.rotation * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const sx = (layer.scaleX < 0 ? -1 : 1) * absSx
	const sy = (layer.scaleY < 0 ? -1 : 1) * absSy
	const rx = (lx - layer.width * 0.5) * sx
	const ry = (ly - layer.height * 0.5) * sy
	return {
		ax: cx + rx * cos - ry * sin,
		ay: cy + rx * sin + ry * cos
	}
}

export function getLayerHandles(layer: Layer, zoom: number): HandlePt[] {
	const frame = getLayerContentFrame(layer)
	if (!frame) return []
	const { cx, cy, w, h, cos, sin } = frame
	const hw = w * 0.5
	const hh = h * 0.5
	const rotDist = 26 / Math.max(0.1, zoom)
	const pts: Array<[HandleKind, number, number]> = [
		['nw', -hw, -hh],
		['n', 0, -hh],
		['ne', hw, -hh],
		['e', hw, 0],
		['se', hw, hh],
		['s', 0, hh],
		['sw', -hw, hh],
		['w', -hw, 0],
		['rot', 0, -hh - rotDist]
	]
	return pts.map(([kind, lx, ly]) => ({
		kind,
		ax: cx + lx * cos - ly * sin,
		ay: cy + lx * sin + ly * cos
	}))
}

export function cursorForHandle(kind: HandleKind, rotationDeg: number): string {
	if (kind === 'rot') return 'grab'
	const baseAngle: Record<Exclude<HandleKind, 'rot'>, number> = {
		e: 0,
		se: 45,
		s: 90,
		sw: 135,
		w: 180,
		nw: 225,
		n: 270,
		ne: 315
	}
	const ang = (((baseAngle[kind] + rotationDeg) % 180) + 180) % 180
	if (ang < 22.5 || ang >= 157.5) return 'ew-resize'
	if (ang < 67.5) return 'nwse-resize'
	if (ang < 112.5) return 'ns-resize'
	return 'nesw-resize'
}

export function hitTestCropHandle(
	rect: CropRect,
	sx: number,
	sy: number,
	cam: ViewportCam,
	threshold = 10
): CropHandleKind | null {
	const left = cam.panX + rect.x * cam.zoom
	const top = cam.panY + rect.y * cam.zoom
	const right = left + rect.width * cam.zoom
	const bottom = top + rect.height * cam.zoom
	const cornerR = threshold + 2

	const corners: Array<[CropHandleKind, number, number]> = [
		['nw', left, top],
		['ne', right, top],
		['se', right, bottom],
		['sw', left, bottom]
	]
	for (const [kind, cx, cy] of corners) {
		if (Math.hypot(sx - cx, sy - cy) <= cornerR) return kind
	}

	if (sx >= left - threshold && sx <= right + threshold) {
		if (Math.abs(sy - top) <= threshold) return 'n'
		if (Math.abs(sy - bottom) <= threshold) return 's'
	}
	if (sy >= top - threshold && sy <= bottom + threshold) {
		if (Math.abs(sx - left) <= threshold) return 'w'
		if (Math.abs(sx - right) <= threshold) return 'e'
	}

	if (sx >= left && sx <= right && sy >= top && sy <= bottom) return 'move'
	return null
}

export function cursorForCropHandle(handle: CropHandleKind | null): string {
	if (!handle) return 'crosshair'
	if (handle === 'move') return 'move'
	return cursorForHandle(handle, 0)
}

export const MIN_VIEWPORT_ZOOM = 0.05
export const MAX_VIEWPORT_ZOOM = 64

export function clampViewportZoom(zoom: number): number {
	if (!Number.isFinite(zoom)) return 1
	return Math.min(MAX_VIEWPORT_ZOOM, Math.max(MIN_VIEWPORT_ZOOM, zoom))
}

export function computeZoomBoxTarget(
	box: { x0: number; y0: number; x1: number; y1: number },
	viewW: number,
	viewH: number,
	currentZoom: number,
	zoomOut: boolean
): { zoom: number; panX: number; panY: number } {
	const bw = Math.max(4, Math.abs(box.x1 - box.x0))
	const bh = Math.max(4, Math.abs(box.y1 - box.y0))
	const midAx = (box.x0 + box.x1) * 0.5
	const midAy = (box.y0 + box.y1) * 0.5
	const availW = Math.max(64, viewW - RULER_PX - 24)
	const availH = Math.max(64, viewH - RULER_PX - 24)
	const fitZoom = Math.min(availW / bw, availH / bh)
	const nextZoom = zoomOut
		? clampViewportZoom(
				currentZoom * Math.min(0.8, currentZoom / Math.max(currentZoom * 1.25, fitZoom))
			)
		: clampViewportZoom(fitZoom)
	const centerSx = RULER_PX + (viewW - RULER_PX) * 0.5
	const centerSy = RULER_PX + (viewH - RULER_PX) * 0.5
	return {
		zoom: nextZoom,
		panX: centerSx - midAx * nextZoom,
		panY: centerSy - midAy * nextZoom
	}
}

export interface WheelLikeEvent {
	deltaX: number
	deltaY: number
	deltaMode: number
	ctrlKey: boolean
	metaKey: boolean
	altKey: boolean
}

export interface NormalizedWheelAction {
	dx: number
	dy: number
	mode: 'pinch-zoom' | 'wheel-zoom' | 'trackpad-pan'
}

/**
 * Normalizes wheel/trackpad events across Chromium, Firefox (`DOM_DELTA_LINE`), Safari,
 * macOS WKWebView, and Linux WebKitGTK:
 * - Scales Firefox `deltaMode === 1` lines (33 px/line) and pages (400 px/page) to CSS px.
 * - Routes trackpad pinch (`ctrlKey`) & `Cmd/Alt+Wheel` to cursor-anchored zoom.
 * - Routes 2-finger trackpad scroll (horizontal delta or fine continuous pixel ticks) to pan.
 * - Routes discrete mouse wheel notches to cursor-anchored zoom.
 */
export function normalizeWheelDelta(e: WheelLikeEvent): NormalizedWheelAction {
	const mult = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1
	const dx = Number.isFinite(e.deltaX) ? e.deltaX * mult : 0
	const dy = Number.isFinite(e.deltaY) ? e.deltaY * mult : 0

	if (e.ctrlKey && !e.metaKey) {
		return { dx, dy, mode: 'pinch-zoom' }
	}
	if (e.metaKey || e.altKey) {
		return { dx, dy, mode: 'wheel-zoom' }
	}

	const absX = Math.abs(dx)
	const absY = Math.abs(dy)
	const isFinePixelScroll =
		e.deltaMode === 0 &&
		absY > 0 &&
		absY < 48 &&
		Math.round(absY) % 40 !== 0 &&
		Math.round(absY) % 50 !== 0 &&
		Math.round(absY) % 100 !== 0 &&
		Math.round(absY) % 120 !== 0

	if (absX > 0.5 || isFinePixelScroll) {
		return { dx, dy, mode: 'trackpad-pan' }
	}
	return { dx, dy, mode: 'wheel-zoom' }
}

export function computeWheelZoomFactor(deltaY: number, isPinch: boolean): number {
	if (!Number.isFinite(deltaY) || deltaY === 0) return 1
	const limit = isPinch ? 80 : 140
	const clamped = Math.max(-limit, Math.min(limit, deltaY))
	return Math.exp(-clamped * (isPinch ? 0.008 : 0.0014))
}

export function getWorkspaceBgHex(colorScheme: 'light' | 'dark' | 'system'): string {
	if (typeof window === 'undefined') return '#e5ded4'
	const sysDark = window.matchMedia('(prefers-color-scheme: dark)').matches
	const isDark = colorScheme === 'dark' || (colorScheme === 'system' && sysDark)
	return isDark ? '#130f0c' : '#e0d9ce'
}

export interface RulerStepSpec {
	major: number
	subdivisions: number
}

const RULER_STEP_LADDER: RulerStepSpec[] = [
	{ major: 1, subdivisions: 1 },
	{ major: 2, subdivisions: 2 },
	{ major: 5, subdivisions: 5 },
	{ major: 10, subdivisions: 5 },
	{ major: 20, subdivisions: 4 },
	{ major: 25, subdivisions: 5 },
	{ major: 50, subdivisions: 5 },
	{ major: 100, subdivisions: 5 },
	{ major: 200, subdivisions: 4 },
	{ major: 250, subdivisions: 5 },
	{ major: 500, subdivisions: 5 },
	{ major: 1000, subdivisions: 5 },
	{ major: 2000, subdivisions: 4 },
	{ major: 2500, subdivisions: 5 },
	{ major: 5000, subdivisions: 5 },
	{ major: 10000, subdivisions: 5 }
]

export function computeRulerStep(zoom: number, minMajorPx = 72): RulerStepSpec {
	const safeZoom = Math.max(0.005, Number.isFinite(zoom) ? zoom : 1)
	for (const entry of RULER_STEP_LADDER) {
		if (entry.major * safeZoom >= minMajorPx) {
			return entry
		}
	}
	return RULER_STEP_LADDER[RULER_STEP_LADDER.length - 1]!
}

export interface RulerThemePalette {
	bg: string
	cornerBg: string
	artSpanBg: string
	border: string
	majorTick: string
	minorTick: string
	label: string
	outsideLabel: string
	cursorTick: string
}

export function getRulerThemePalette(colorScheme: 'light' | 'dark' | 'system'): RulerThemePalette {
	const sysDark =
		typeof window !== 'undefined' &&
		typeof window.matchMedia === 'function' &&
		window.matchMedia('(prefers-color-scheme: dark)').matches
	const isDark = colorScheme === 'dark' || (colorScheme === 'system' && sysDark)

	if (isDark) {
		return {
			bg: '#191411',
			cornerBg: '#15100d',
			artSpanBg: 'rgba(196, 104, 30, 0.08)',
			border: 'rgba(245, 235, 224, 0.12)',
			majorTick: 'rgba(245, 235, 224, 0.44)',
			minorTick: 'rgba(245, 235, 224, 0.18)',
			label: '#b5a79a',
			outsideLabel: 'rgba(181, 167, 154, 0.44)',
			cursorTick: '#c4681e'
		}
	}

	return {
		bg: '#ebe5db',
		cornerBg: '#e2dbd0',
		artSpanBg: 'rgba(196, 104, 30, 0.09)',
		border: 'rgba(44, 34, 27, 0.14)',
		majorTick: 'rgba(44, 34, 27, 0.48)',
		minorTick: 'rgba(44, 34, 27, 0.20)',
		label: '#6b5b4e',
		outsideLabel: 'rgba(107, 91, 78, 0.45)',
		cursorTick: '#c4681e'
	}
}

export function isLightsVisible(
	st: { activeTool: string; workspaceMode: string; inspectorTab: string },
	doc: StudioDocument
): boolean {
	return doc.relight.enabled && (st.activeTool === 'light' || st.inspectorTab === 'relight')
}

export function buildEffectiveDoc(baseDoc: StudioDocument, d: ViewportDraft): StudioDocument {
	const hasLayerPatches = Object.keys(d.layerPatch).length > 0
	const hasLightPatches = Object.keys(d.lightPatch).length > 0
	const hasParallax = d.parallaxX !== null && d.parallaxY !== null
	if (!hasLayerPatches && !hasLightPatches && !hasParallax) return baseDoc

	return {
		...baseDoc,
		layers: hasLayerPatches
			? baseDoc.layers.map((l) => (d.layerPatch[l.id] ? { ...l, ...d.layerPatch[l.id] } : l))
			: baseDoc.layers,
		relight: hasLightPatches
			? {
					...baseDoc.relight,
					lights: baseDoc.relight.lights.map((lt) =>
						d.lightPatch[lt.id] ? { ...lt, ...d.lightPatch[lt.id] } : lt
					)
				}
			: baseDoc.relight,
		depthFx: hasParallax
			? { ...baseDoc.depthFx, parallaxX: d.parallaxX!, parallaxY: d.parallaxY! }
			: baseDoc.depthFx
	}
}

/** Lazily computes & caches the `PlanarArrangement` for active Shape Builder (`Shift+M`) targets. */
export function resolveShapeBuilderSession(
	doc: StudioDocument,
	selectedLayerIds: readonly string[],
	selectedVectorTargets: readonly VectorTargetRef[],
	draft: ViewportDraft
): { targets: VectorTargetRef[]; arr: PlanarArrangement } | null {
	const docLayerSet = new Set(doc.layers.map((l) => l.id))
	const validTargets = selectedVectorTargets.filter((t) => docLayerSet.has(t.layerId))
	let targets: VectorTargetRef[] = []
	if (validTargets.length >= 2) {
		targets = validTargets
	} else {
		const ids = normalizeSelectedIds(
			doc.layers.map((l) => l.id),
			[...selectedLayerIds],
			doc.selectedLayerId
		)
		const vecLayers = doc.layers.filter(
			(l) => ids.includes(l.id) && !l.locked && isVectorCapableLayer(l, doc.brandKit)
		)
		if (vecLayers.length >= 2) {
			targets = vecLayers.map((l): VectorTargetRef => ({ kind: 'layer', layerId: l.id }))
		} else if (vecLayers.length === 1 && vecLayers[0]!.vectorScene) {
			const leafTargets = collectVectorSceneLeafTargets(vecLayers[0]!)
			if (leafTargets.length < 2) {
				draft.shapeBuilderCache = null
				return null
			}
			targets = leafTargets
		} else {
			draft.shapeBuilderCache = null
			return null
		}
	}

	const key =
		doc.id +
		':' +
		doc.modifiedAt +
		':' +
		targets.map((t) => (t.kind === 'node' ? `${t.layerId}#${t.nodeId}` : t.layerId)).join(',')
	if (draft.shapeBuilderCache && draft.shapeBuilderCache.key === key) {
		return { targets: draft.shapeBuilderCache.targets, arr: draft.shapeBuilderCache.arr }
	}
	const inputs = extractDocumentArrangementInputs(doc, targets)
	if (inputs.length < 2) {
		draft.shapeBuilderCache = null
		return null
	}
	const arr = buildPlanarArrangement(inputs)
	draft.shapeBuilderCache = { key, targets, arr }
	return { targets, arr }
}
