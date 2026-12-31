// Core Vector Engine Types
// ------------------------
// Description: Canonical resolution-independent vector scene graph, affine Matrix2D transforms,
// Illustrator-class multi-fill/stroke Appearance stack, and Isolation state used across ImageLab.

import type {
	BlendMode,
	GradientStop,
	VectorPathSpec,
	VectorShapeBooleanOp,
	VectorShapeKind
} from '../types'

/** Column-major 2D affine transform matrix: [a, b, c, d, tx, ty] mapping (x, y) -> (a*x + c*y + tx, b*x + d*y + ty). */
export type Matrix2D = readonly [number, number, number, number, number, number]

export type VectorStrokeAlign = 'center' | 'inside' | 'outside'

export type VectorStrokeCap = 'butt' | 'round' | 'square'

export type VectorStrokeJoin = 'miter' | 'round' | 'bevel'

export type VectorMarkerKind = 'none' | 'arrow' | 'stealth' | 'circle' | 'square' | 'diamond'

export type VectorCornerStyle = 'round' | 'inverted-round' | 'chamfer'

export interface VectorCornerRadius {
	nodeId: string
	radius: number
	style: VectorCornerStyle
}

export type VectorStrokeBrushKind = 'uniform' | 'calligraphic' | 'art' | 'scatter' | 'pattern'

export type VectorStrokeBrushMotif =
	| 'tapered-ink'
	| 'brush-dry'
	| 'arrow-ribbon'
	| 'leaf-vine'
	| 'diamond-chain'
	| 'scallop-border'
	| 'dots-scatter'
	| 'stars-scatter'

export interface VectorStrokeBrushSpec {
	kind: VectorStrokeBrushKind
	presetId: string
	/** Calligraphic elliptical nib angle (deg) and roundness (0.1..1). */
	angleDeg?: number
	roundness?: number
	/** Art / Pattern / Scatter motif geometry along the path spine. */
	motif?: VectorStrokeBrushMotif
	scale?: number
	spacing?: number
	scatter?: number
	rotationJitterDeg?: number
	seed?: number
}

export type VectorEffectKind =
	'offset-path' | 'roughen' | 'zig-zag' | 'pucker-bloat' | 'twist' | 'transform-copy'

export interface VectorEffectEntry {
	id: string
	kind: VectorEffectKind
	enabled: boolean
	/** Offset Path (px, positive = outward, negative = inward). */
	offsetPx?: number
	join?: VectorStrokeJoin
	miterLimit?: number
	/** Roughen / Zig Zag amplitude (px), detail/ridges, smooth peaks, and deterministic seed. */
	sizePx?: number
	detail?: number
	smooth?: boolean
	seed?: number
	/** Pucker & Bloat percentage (-100..+100). */
	amountPct?: number
	/** Twist angle (deg, -360..+360). */
	angleDeg?: number
	/** Transform Copy live step-and-repeat parameters. */
	copies?: number
	moveX?: number
	moveY?: number
	scalePct?: number
	rotateDeg?: number
}

export interface VectorWidthStop {
	/** Normalized parameter along subpath length in [0..1]. */
	t: number
	/** Half-width to the left of the path normal (px). */
	left: number
	/** Half-width to the right of the path normal (px). */
	right: number
}

export interface VectorLinearGradientPaint {
	kind: 'linear-gradient'
	x1: number
	y1: number
	x2: number
	y2: number
	/** 'objectBoundingBox' (0..1 relative to node bounds) or 'userSpaceOnUse' (scene units). */
	units: 'objectBoundingBox' | 'userSpaceOnUse'
	stops: GradientStop[]
	transform?: Matrix2D
}

export interface VectorRadialGradientPaint {
	kind: 'radial-gradient'
	cx: number
	cy: number
	r: number
	fx?: number
	fy?: number
	aspectRatio?: number
	angleDeg?: number
	units: 'objectBoundingBox' | 'userSpaceOnUse'
	stops: GradientStop[]
	transform?: Matrix2D
}

export interface VectorFreeformStop {
	id: string
	/** Normalized [0..1] X coordinate within objectBoundingBox. */
	x: number
	/** Normalized [0..1] Y coordinate within objectBoundingBox. */
	y: number
	color: string
	opacity?: number
	/** Influence spread multiplier in [0.25..3.0] (default 1.0). */
	spread?: number
}

export interface VectorFreeformLine {
	id: string
	points: VectorFreeformStop[]
}

export interface VectorFreeformGradientPaint {
	kind: 'freeform-gradient'
	points: VectorFreeformStop[]
	lines?: VectorFreeformLine[]
}

export interface VectorMeshVertex {
	id: string
	x: number
	y: number
	color: string
	opacity?: number
	tTopX: number
	tTopY: number
	tRightX: number
	tRightY: number
	tBottomX: number
	tBottomY: number
	tLeftX: number
	tLeftY: number
}

export interface VectorGradientMeshSpec {
	rows: number
	cols: number
	/** Row-major vertex grid of length `rows * cols`. */
	vertices: VectorMeshVertex[]
}

export type VectorBlendSpacing = 'smooth-color' | 'steps' | 'distance'

export interface VectorBlendSpec {
	spacing: VectorBlendSpacing
	steps: number
	distancePx: number
	orientToPath: boolean
	reversedStack?: boolean
	/** Optional custom cubic Bézier spine in group-local coordinates. */
	spine?: VectorPathSpec
}

export type VectorRepeatKind = 'radial' | 'grid' | 'mirror'

export interface VectorRepeatSpec {
	kind: VectorRepeatKind
	/** Radial repeat parameters. */
	count?: number
	radiusPx?: number
	startAngleDeg?: number
	endAngleDeg?: number
	rotateInstances?: boolean
	/** Grid repeat parameters. */
	rows?: number
	cols?: number
	gapX?: number
	gapY?: number
	gridPattern?: 'grid' | 'brick-row' | 'brick-col'
	/** Mirror repeat parameters. */
	axisAngleDeg?: number
	axisOffsetPx?: number
}

export type VectorWarpPreset =
	| 'arc'
	| 'arc-lower'
	| 'arc-upper'
	| 'arch'
	| 'bulge'
	| 'shell-lower'
	| 'shell-upper'
	| 'flag'
	| 'wave'
	| 'fish'
	| 'rise'
	| 'fisheye'
	| 'inflate'
	| 'squeeze'
	| 'twist'
	| 'mesh'

export interface VectorEnvelopeSpec {
	preset: VectorWarpPreset
	enabled: boolean
	bendPct: number
	horizDistortPct: number
	vertDistortPct: number
	axis: 'horizontal' | 'vertical'
	cageRows?: number
	cageCols?: number
	cagePoints?: Array<{ u: number; v: number }>
}

export interface VectorConicGradientPaint {
	kind: 'conic-gradient'
	cx: number
	cy: number
	angleDeg: number
	units: 'objectBoundingBox' | 'userSpaceOnUse'
	stops: GradientStop[]
}

export interface VectorSolidPaint {
	kind: 'solid'
	color: string
	/** Optional link to a document BrandKit / global swatch ID. */
	globalSwatchId?: string
}

export interface VectorPatternPaint {
	kind: 'pattern'
	tileDataUrl: string
	patternId?: string
	scale: number
	rotationDeg: number
}

export type VectorPaint =
	| { kind: 'none' }
	| VectorSolidPaint
	| VectorLinearGradientPaint
	| VectorRadialGradientPaint
	| VectorConicGradientPaint
	| VectorFreeformGradientPaint
	| VectorPatternPaint

export interface VectorFillEntry {
	id: string
	visible: boolean
	paint: VectorPaint
	opacity: number
	blendMode: BlendMode
}

export interface VectorStrokeEntry {
	id: string
	visible: boolean
	paint: VectorPaint
	width: number
	opacity: number
	blendMode: BlendMode
	align: VectorStrokeAlign
	cap: VectorStrokeCap
	join: VectorStrokeJoin
	miterLimit: number
	dashArray?: number[]
	dashOffset?: number
	dashAlignToCorners?: boolean
	widthProfile?: VectorWidthStop[]
	startMarker?: VectorMarkerKind
	endMarker?: VectorMarkerKind
	brush?: VectorStrokeBrushSpec
}

export interface VectorAppearance {
	fills: VectorFillEntry[]
	strokes: VectorStrokeEntry[]
	/** Optional explicit bottom-to-top render order of fill & stroke entry IDs (enables stroke-below-fill stacking). */
	order?: string[]
	/** Non-destructive live vector geometry effects evaluated before fills & strokes. */
	effects?: VectorEffectEntry[]
	/** Non-destructive live Radial / Grid / Mirror Repeater (Phase 4). */
	repeat?: VectorRepeatSpec
	/** Non-destructive live Envelope Distort / Warp cage (Phase 4). */
	envelope?: VectorEnvelopeSpec
}

export interface VectorGraphicStyle {
	id: string
	name: string
	appearance: VectorAppearance
	builtIn?: boolean
}

export interface VectorNodeBase {
	id: string
	name: string
	visible: boolean
	locked: boolean
	opacity: number
	blendMode: BlendMode
	transform: Matrix2D
	/** Optional clipping geometry in this node's local coordinate space. */
	clipPath?: VectorPathSpec
	clipTransform?: Matrix2D
}

export interface VectorIntertwineZone {
	id: string
	/** Representative group-local point inside the crossing region. */
	anchorX: number
	anchorY: number
	/** Ordered child node IDs from bottom to top inside THIS crossing zone. */
	orderOverride: string[]
}

export interface VectorIntertwineSpec {
	enabled: boolean
	zones: VectorIntertwineZone[]
}

export type VectorSymbolCategory = 'botanical' | 'geometric' | 'space' | 'custom'

export interface VectorSymbolDef {
	id: string
	name: string
	category?: VectorSymbolCategory
	scene: VectorScene
	createdAt?: number
}

export interface VectorSymbolInstance {
	id: string
	symbolId: string
	x: number
	y: number
	scale: number
	rotationDeg: number
	tintColor?: string
	tintStrength: number
	opacity: number
}

export interface VectorSymbolSetSpec {
	symbolId: string
	instances: VectorSymbolInstance[]
}

export interface VectorPerspectiveProjectionSpec {
	plane: Exclude<import('../types').PerspectivePlaneId, 'none'>
	/** Normalized plane UV rectangle [u0..u1, v0..v1] occupied by the projected artwork. */
	u0: number
	v0: number
	u1: number
	v1: number
	/** Untouched flat original VectorScene retained for non-destructive Switch Plane / Release! */
	sourceScene: VectorScene
}

export interface VectorGroupNode extends VectorNodeBase {
	type: 'group'
	isolated?: boolean
	/** When true, the last/top child acts as a vector clipping mask (Illustrator Ctrl+7). */
	isClippingGroup?: boolean
	/** When set, renders children via live non-destructive Compound Shape boolean (Alt+Click Pathfinder). */
	compoundOp?: VectorShapeBooleanOp
	/** When set, interpolates shapes/colors between children along an editable spine (Phase 4 Blend). */
	blendSpec?: VectorBlendSpec
	/** When set, weaves overlapping children over/under at crossing zones non-destructively (Intertwine). */
	intertwine?: VectorIntertwineSpec
	/** When set, stamps linked vector symbol instances sprayed/sculpted by the Symbol Sprayer (Phase 5). */
	symbolSet?: VectorSymbolSetSpec
	/** When set, stores live non-destructive Perspective Grid projection metadata & flat source (Phase 5B). */
	perspective?: VectorPerspectiveProjectionSpec
	/** When set, drives a live parametric vector chart (Column/Bar, Line, Area, Pie, Radar, Scatter) (Phase 5B). */
	graphSpec?: import('../types').VectorGraphSpec
	/** Non-destructive live Radial / Grid / Mirror Repeater applied to the whole group (Phase 4). */
	repeat?: VectorRepeatSpec
	/** Non-destructive live Envelope Distort applied to the whole group (Phase 4). */
	envelope?: VectorEnvelopeSpec
	children: VectorNode[]
}

export interface VectorPathNode extends VectorNodeBase {
	type: 'path'
	path: VectorPathSpec
	appearance: VectorAppearance
	cornerRadii?: VectorCornerRadius[]
	/** Un-filleted base path preserved whenever Live Corners are active. */
	cornerBasePath?: VectorPathSpec
	/** Optional bicubic Coons-patch Gradient Mesh clipped to this path silhouette (Phase 4). */
	mesh?: VectorGradientMeshSpec
}

export interface VectorPrimitiveNode extends VectorNodeBase {
	type: 'primitive'
	primitiveKind: VectorShapeKind
	x: number
	y: number
	width: number
	height: number
	cornerRadius?: number
	sides?: number
	innerRadiusRatio?: number
	appearance: VectorAppearance
}

export interface VectorTextNode extends VectorNodeBase {
	type: 'text'
	text: string
	x: number
	y: number
	fontFamily: string
	fontSize: number
	fontWeight: number
	italic: boolean
	letterSpacing: number
	lineHeight: number
	align: 'left' | 'center' | 'right'
	mode: 'point' | 'area' | 'path'
	boxWidth?: number
	boxHeight?: number
	pathRefId?: string
	appearance: VectorAppearance
}

export type VectorNode = VectorGroupNode | VectorPathNode | VectorPrimitiveNode | VectorTextNode

export interface VectorViewBox {
	x: number
	y: number
	width: number
	height: number
}

export type VectorSceneSourceKind = 'native' | 'svg-import' | 'procedural' | 'trace' | 'ai-svg'

export interface VectorScene {
	version: 1
	viewBox: VectorViewBox
	root: VectorGroupNode
	sourceKind?: VectorSceneSourceKind
}

export interface VectorIsolationState {
	layerId: string
	/** Ordered group node IDs drilled into (excluding root). */
	groupPath: string[]
	/** Selected child node IDs within the active isolated scope. */
	selectedNodeIds: string[]
}

export interface VectorSceneStats {
	nodeCount: number
	pathCount: number
	anchorCount: number
	colorCount: number
}
