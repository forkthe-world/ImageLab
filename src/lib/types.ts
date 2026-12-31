// Canonical Types
// ---------------
// Description: Shared TypeScript types for ImageLab documents, layers, 3D lights, AI requests, and settings.

import type { LocaleId } from './i18n/locales'

export type ProviderId = 'openrouter' | 'gemini-direct'

export type ModelId =
	'google/gemini-nano-banana-3' | 'google/gemini-nano-banana-2.1' | (string & {})

export type ViewportDisplayQuality = 'fast' | 'typical' | 'high'

export interface PdfLayerSourceMeta {
	sourceId: string
	fileName: string
	pageNumber: number
	dpi: number
	cropBox: 'crop' | 'media' | 'trim' | 'bleed'
	backdrop: 'white' | 'transparent'
}

export type ResolutionTier = '0.5K' | '1K' | '2K' | '4K' | '8K'

export type AspectRatio =
	| '1:1'
	| '1:4'
	| '1:8'
	| '2:3'
	| '3:2'
	| '3:4'
	| '4:1'
	| '4:3'
	| '4:5'
	| '5:4'
	| '8:1'
	| '9:16'
	| '16:9'
	| '21:9'

export type ReasoningEffort = 'none' | 'minimal' | 'high'

export type BlendMode =
	| 'normal'
	| 'behind'
	| 'erase'
	| 'darken'
	| 'multiply'
	| 'color-burn'
	| 'linear-burn'
	| 'darker-color'
	| 'lighten'
	| 'screen'
	| 'color-dodge'
	| 'linear-dodge'
	| 'optical-add'
	| 'lighter-color'
	| 'overlay'
	| 'soft-light'
	| 'hard-light'
	| 'vivid-light'
	| 'linear-light'
	| 'pin-light'
	| 'hard-mix'
	| 'difference'
	| 'exclusion'
	| 'subtract'
	| 'divide'
	| 'grain-extract'
	| 'grain-merge'
	| 'hue'
	| 'saturation'
	| 'color'
	| 'luminosity'
	| 'oklab-color'
	| 'oklab-luminosity'
	| 'pigment-mix'
	| 'depth-intersect'

export type WorkspaceMode = 'compose' | 'generate' | 'shoot' | 'layout'

export type ViewChannel =
	'composite' | 'alpha' | 'albedo' | 'normals' | 'depth' | 'mask' | 'segmentation'

export type DepthColormap = 'grayscale' | 'relief'

export type WipeMode = 'relight' | 'history'

export type AiInputSource = 'layer' | 'canvas'

export type MaskMode = 'ai-edit' | 'opacity'

export type LayerEditTarget = 'content' | 'mask' | 'vector-mask'

export type RailCraftMode = 'auto' | 'photo' | 'vector'

export type KeymapMode = 'auto' | 'photoshop' | 'illustrator'

export type ToolId =
	| 'select'
	| 'direct-select'
	| 'marquee'
	| 'lasso'
	| 'smart-select'
	| 'crop'
	| 'pixel-pencil'
	| 'heal'
	| 'clone'
	| 'tone-brush'
	| 'paint'
	| 'eraser'
	| 'fill'
	| 'pen'
	| 'shape'
	| 'shape-builder'
	| 'width'
	| 'blend'
	| 'mesh'
	| 'live-paint'
	| 'intertwine'
	| 'text'
	| 'touch-type'
	| 'symbol-sprayer'
	| 'perspective-grid'
	| 'graph'
	| 'artboard'
	| 'light'
	| 'eyedropper'
	| 'hand'
	| 'zoom'

export type HealToolMode = 'spot-heal' | 'heal-brush' | 'remove' | 'patch'

export type RetouchSampleMode = 'current' | 'current-and-below' | 'all'

export type RetouchBlendMode = 'normal' | 'replace' | 'lighten' | 'darken'

export type PatchToolMode = 'source' | 'destination'

export type RemoveBrushMode = 'auto' | 'multi-stroke'

export type RemoveEngineMode = 'local' | 'ai'

export interface CloneSourceTransform {
	rotationDeg: number
	scale: number
	flipX: boolean
	flipY: boolean
	showOverlay: boolean
	overlayOpacity: number
}

export interface VisualizeSpotsSettings {
	enabled: boolean
	threshold: number
}

export interface RetouchPinSpec {
	id: string
	kind: 'spot-heal' | 'heal-brush' | 'clone'
	enabled: boolean
	points: Array<{ x: number; y: number }>
	radius: number
	hardness: number
	opacity: number
	diffusion: number
	blendMode: RetouchBlendMode
	sourceOffset: { dx: number; dy: number }
	sourceTransform?: { rotationDeg: number; scale: number; flipX: boolean; flipY: boolean }
}

export type ToneBrushMode = 'dodge' | 'burn' | 'sponge'

export type ToneRange = 'shadows' | 'midtones' | 'highlights'

export type GenerateStageMode = 'canvas' | 'batch' | 'pixel'

export type BatchSweepMode = 'seed' | 'models'

export type ShootStageMode = 'loupe' | 'grid' | 'compare' | 'liveview'

export type DomainProfileId =
	'freeform' | 'pixel-16-cozy' | 'pixel-32-iso' | 'icon-pack' | 'sticker-pack'

export interface PaletteRamp {
	name: string
	colors: string[]
}

export interface StyleContradiction {
	aspect: string
	issue: string
	suggestedResolution: string
}

export interface StyleBible {
	name: string
	summary: string
	pixelScaleHint: string
	perspectiveRule: string
	outlineStyle: 'tinted_dark' | 'pure_black' | 'none'
	outlineColor: string
	lightDirection: string
	shadingRampLength: number
	ditheringPolicy: string
	antiAliasingAllowed: boolean
	proportionNotes: string
	simplificationRules: string[]
	negativeRules: string[]
	paletteRamps: PaletteRamp[]
	flatPalette: string[]
	contradictions: StyleContradiction[]
}

export type PixelDownsampleMethod = 'mode' | 'center' | 'median' | 'area'

export type PixelDitherMode = 'none' | 'bayer2' | 'bayer4'

export type PixelOutlineMode = 'tinted_dark' | 'pure_black' | 'none'

export type PixelAlphaMode = 'binary' | 'soft'

export interface PixelPostProcessParams {
	targetW: number
	targetH: number
	cols: number
	rows: number
	removeBg: boolean
	bgTolerance: number
	alphaMode: PixelAlphaMode
	defringeStrength: number
	autoGridAlign: boolean
	smartGridCuts: boolean
	alignFrames: boolean
	framePadding: number
	downsampleMethod: PixelDownsampleMethod
	cleanOrphans: boolean
	cleanClusters: boolean
	quantize: boolean
	ditherMode: PixelDitherMode
	outlineMode: PixelOutlineMode
	outlineColor: string
	groundShadow: boolean
	shadowOpacity: number
	seamlessTile: boolean
	tileBlendWidth: number
}

export interface LayerPixelSpec {
	rawSrcDataUrl: string
	chromaKeyHex?: string
	spriteForgeCardId?: string
	frameW: number
	frameH: number
	anchorX?: number
	anchorY?: number
	previewMode?: 'static' | 'strip' | 'tile'
	previewFps?: number
	params: PixelPostProcessParams
}

export interface BatchCandidate {
	id: string
	index: number
	prompt: string
	modelId: string
	seed: number
	status: 'pending' | 'running' | 'done' | 'error'
	rawDataUrl?: string
	processedDataUrl?: string
	pixelSpec?: LayerPixelSpec
	costUsd?: number
	durationMs?: number
	promotedLayerId?: string
	error?: string
}

export interface OpenRouterModelInfo {
	id: string
	name: string
	contextLength: number
	inputModalities: string[]
	outputModalities: string[]
	promptPricePer1M: number
	completionPricePer1M: number
	imageOutputPrice?: number
}

export interface ToneCurvePoint {
	x: number
	y: number
}

export interface ToneCurveSet {
	rgb: ToneCurvePoint[]
	r: ToneCurvePoint[]
	g: ToneCurvePoint[]
	b: ToneCurvePoint[]
}

export type MarqueeKind = 'rect' | 'ellipse'

export type LassoKind = 'lasso' | 'poly-lasso' | 'magnetic-lasso'

export type SmartSelectKind = 'smart-object' | 'smart-brush' | 'smart-wand' | 'smart-range'

export type BrushTargetMode = 'auto' | 'ai-mask'

export type EraserMode = 'pixel' | 'mask'

export type PenToolMode =
	| 'pen'
	| 'curvature'
	| 'pencil'
	| 'smooth'
	| 'join'
	| 'path-eraser'
	| 'scissors'
	| 'knife'
	| 'add-anchor'
	| 'delete-anchor'
	| 'convert-anchor'

export type VectorShapeBooleanOp = 'unite' | 'subtract' | 'intersect' | 'exclude'

export type VectorBooleanOp =
	VectorShapeBooleanOp | 'divide' | 'trim' | 'merge' | 'crop' | 'outline' | 'minus-back'

export interface SelectionPoint {
	x: number
	y: number
}

export type SelectionShape =
	| 'rect'
	| 'ellipse'
	| 'lasso'
	| 'poly-lasso'
	| 'magnetic-lasso'
	| 'smart-wand'
	| 'smart-brush'
	| 'smart-object'
	| 'smart-range'
	| 'mask'

export type SelectionBooleanOp = 'replace' | 'add' | 'subtract' | 'intersect'

export type SmartRangeKind = 'color' | 'luminosity' | 'depth' | 'normal'

export interface SmartObjectPin {
	x: number
	y: number
	label: 1 | 0
}

export interface CanvasSelection {
	shape: SelectionShape
	x: number
	y: number
	width: number
	height: number
	points?: SelectionPoint[]
	smoothed?: boolean
	featherPx?: number
	/** Soft 8-bit grayscale alpha PNG mapped to [x, y, width, height] in artboard space. */
	maskDataUrl?: string
	/** Pre-extracted closed marching-ants contour rings (supports multi-island + holes). */
	contourRings?: SelectionPoint[][]
}

export type BrushPresetId = 'round' | 'calligraphy' | 'bristle' | 'spray' | 'charcoal'

export type SymmetryMode = 'none' | 'vertical' | 'horizontal' | 'quad' | 'radial-6'

export type CanvasWrapMode = 'off' | 'grid' | 'brick-row' | 'brick-col'

export type PatternRepeatMode = 'grid' | 'brick-row' | 'brick-col' | 'mirror' | 'hex' | 'mandala'

export interface ShapePatternFill {
	tileDataUrl: string
	patternId?: string
	scale: number
	rotationDeg: number
}

export interface ProceduralPaletteSpec {
	name: string
	background: string
	colors: string[]
}

export interface ProceduralSvgSpec {
	generatorId: string
	seed: string
	paletteId: string
	customPalette?: ProceduralPaletteSpec
	params: Record<string, unknown>
	polish: {
		grain: number
		shadow: boolean
		transparentBg: boolean
	}
	bleed?: number
	/** Enable native seamless toroidal/periodic tiling (blob-creator v0.3.0+). */
	tileable?: boolean
	/** Render standard color artwork or monochrome elevation heightmap (v0.3.0+). */
	outputMode?: 'color' | 'height'
}

export interface PatternLayerSpec {
	sourceType: 'custom' | 'procedural' | 'tile-asset'
	patternId?: string
	tileDataUrl?: string
	tileWidth?: number
	tileHeight?: number
	proceduralSpec?: ProceduralSvgSpec
	repeatMode: PatternRepeatMode
	tileScale: number
	rotationDeg: number
	tileRotationDeg: number
	spacingX: number
	spacingY: number
	offsetX: number
	offsetY: number
	jitterPos: number
	jitterRot: number
	seed: string
	backgroundColor?: string | null
}

export interface CustomPatternSwatch {
	id: string
	name: string
	createdAt: number
	width: number
	height: number
	tileDataUrl: string
	sourceKind: 'layer' | 'selection' | 'canvas' | 'import' | 'procedural' | 'ai-seamless'
	proceduralSpec?: ProceduralSvgSpec
	tags?: string[]
}

export type VectorAnchorKind = 'corner' | 'smooth' | 'symmetric'

export interface VectorAnchorNode {
	id: string
	x: number
	y: number
	/** Incoming control handle offset relative to (x, y); (0, 0) = straight corner. */
	inX: number
	inY: number
	/** Outgoing control handle offset relative to (x, y); (0, 0) = straight corner. */
	outX: number
	outY: number
	kind: VectorAnchorKind
}

export interface VectorSubPath {
	id: string
	closed: boolean
	nodes: VectorAnchorNode[]
}

export interface VectorPathSpec {
	subPaths: VectorSubPath[]
	fillRule?: 'nonzero' | 'evenodd'
	strokeLinecap?: 'butt' | 'round' | 'square'
	strokeLinejoin?: 'miter' | 'round' | 'bevel'
	strokeDasharray?: string
}

export type VectorShapeKind =
	'rect' | 'rounded-rect' | 'ellipse' | 'polygon' | 'star' | 'line' | 'arrow' | 'path'

export interface VectorShapeSpec {
	kind: VectorShapeKind
	width: number
	height: number
	fillColor: string
	fillOpacity?: number
	fillColor2?: string
	useGradient?: boolean
	gradientAngle?: number
	patternFill?: ShapePatternFill
	strokeColor: string
	strokeWidth: number
	cornerRadius?: number
	sides?: number
	path?: VectorPathSpec
	/** Non-destructive Live Corner per-node radii/styles (Phase 2). */
	cornerRadii?: import('./vector/vectorTypes').VectorCornerRadius[]
	/** Un-filleted base path preserved whenever Live Corners are active. */
	cornerBasePath?: VectorPathSpec
	/** Illustrator-class multi-fill, multi-stroke, live vector effects & brush Appearance stack (Phase 3). */
	appearance?: import('./vector/vectorTypes').VectorAppearance
	/** Bicubic Coons-patch Gradient Mesh clipped to this shape silhouette (Phase 4). */
	mesh?: import('./vector/vectorTypes').VectorGradientMeshSpec
}

export type GradientKind = 'linear' | 'radial' | 'conic'

export type FillToolMode = GradientKind | 'bucket'

export interface GradientStop {
	offset: number
	color: string
	opacity?: number
	/** Midpoint bias between this stop and the next stop in [0.05..0.95] (default 0.5). */
	midpoint?: number
}

export interface GradientSpec {
	kind: GradientKind
	startX: number
	startY: number
	endX: number
	endY: number
	stops: GradientStop[]
	reverse?: boolean
	dither?: boolean
}

export interface LayerDropShadowFx {
	enabled: boolean
	color: string
	opacity: number
	offsetX: number
	offsetY: number
	blur: number
	spread: number
}

export interface LayerOuterGlowFx {
	enabled: boolean
	color: string
	opacity: number
	blur: number
	spread: number
}

export interface LayerStrokeFx {
	enabled: boolean
	color: string
	opacity: number
	width: number
	position: 'outside' | 'center' | 'inside'
}

export type {
	LayerRawSpec,
	RawColorProfile,
	RawDevelopParams,
	RawExifMeta,
	RawWbPreset
} from './raw/rawFormats'

export interface LayerFilterNode {
	id: string
	type: import('./filterCatalog').LayerFilterId
	enabled: boolean
	opacity: number
	/** Separates interior fill opacity (0..1) from Layer FX opacity, matching Photoshop Fill %. */
	fillOpacity?: number
	blendMode: BlendMode
	blendOptions?: import('./layerFx/fxSchema').LayerBlendOptions
	params: Record<string, number | string>
}

export interface LayerEffects {
	enabled?: boolean
	blurRadius?: number
	items?: import('./layerFx/fxSchema').LayerFxItem[]
	// Legacy flat fields retained for seamless reading & migration of older .imagelab files
	dropShadow?: LayerDropShadowFx
	outerGlow?: LayerOuterGlowFx
	stroke?: LayerStrokeFx
}

export type {
	BevelFxItem,
	BevelStyle,
	BevelTechnique,
	BlendIfRange,
	ColorOverlayFxItem,
	DropShadowFxItem,
	FxGlobalLight,
	FxKind,
	GradientOverlayFxItem,
	InnerGlowFxItem,
	InnerShadowFxItem,
	LayerBlendOptions,
	LayerEffectsV2,
	LayerFxItem,
	OuterGlowFxItem,
	PatternOverlayFxItem,
	SatinFxItem,
	StrokeFxItem
} from './layerFx/fxSchema'

export type LayerModuleId =
	| 'shape'
	| 'procedural'
	| 'pattern'
	| 'gradient'
	| 'effects'
	| 'filters'
	| 'raw'
	| 'text'
	| 'tone'
	| 'darkroom'
	| 'wheels'
	| 'print-fx'
	| 'mask'
	| 'perception'

export type ActiveOpCardKind = LayerModuleId | 'paint' | 'light' | 'relight' | 'ai-op'

export type InspectorTab = 'ai' | 'layer' | 'relight' | 'refs'

export type LayerKind = 'raster' | 'text' | 'svg' | 'adjustment' | 'smart'

export type LayerTypeFamily = 'raster' | 'vector' | 'text' | 'dynamic' | 'smart'

export type LayerSubtype =
	| 'raster'
	| 'pixel-art'
	| 'vector-ink'
	| 'path'
	| 'path-only'
	| 'shape'
	| 'svg'
	| 'text'
	| 'gradient'
	| 'pattern'
	| 'procedural'
	| 'adjustment'
	| 'smart'

export type LayerPixelSampling = 'smooth' | 'nearest'

export type LayerConvertTarget = 'raster' | 'vector' | 'pixel-art' | 'pattern'

export type VectorizeMethod = 'silhouette' | 'multicolor' | 'ai-clean'

export type VectorTraceColorMode = 'auto' | 'alpha' | 'bw' | 'grayscale' | 'color'

export type PixelQuantizePaletteId = 'adaptive' | 'db32' | 'pico8' | 'gameboy' | 'endesga32'

export type QuantizeDitherMode = 'none' | 'bayer4' | 'floyd-steinberg'

export interface LayerConvertOptions {
	target: LayerConvertTarget
	outputMode?: 'replace' | 'duplicate' | 'smart'
	// Rasterize options
	rasterScale?: 1 | 2 | 4
	bakeAdjustments?: boolean
	// Vectorize options
	vectorMethod?: VectorizeMethod
	traceColorMode?: VectorTraceColorMode
	threshold?: number
	invertThreshold?: boolean
	ignoreWhite?: boolean
	colorCount?: number
	smoothness?: number
	cornerAngleDeg?: number
	minAreaPx?: number
	strokeOnly?: boolean
	includeStroke?: boolean
	// Pixel-Art options
	pixelSize?: number
	paletteId?: PixelQuantizePaletteId
	paletteColors?: number
	ditherMode?: QuantizeDitherMode
	// Pattern options
	patternScale?: number
}

export type LayerColorTag = 'none' | 'copper' | 'amber' | 'sage' | 'slate' | 'crimson'

export interface ColorAdjustments {
	exposure: number
	contrast: number
	saturation: number
	temperature: number
	tint: number
	vignette: number
	highlights?: number
	shadows?: number
	whites?: number
	blacks?: number
	clarity?: number
	dehaze?: number
	shadowTint?: [number, number]
	midtoneTint?: [number, number]
	highlightTint?: [number, number]
	curves?: ToneCurveSet
	// Extended Non-Destructive Adjustment Layer controls (optional, zero-overhead when unset)
	levelsBlack?: number
	levelsGamma?: number
	levelsWhite?: number
	vibrance?: number
	bwEnabled?: boolean
	bwFilterDeg?: number
	gradientMapEnabled?: boolean
	gradientMapShadow?: string
	gradientMapMid?: string
	gradientMapHighlight?: string
	photoFilterColor?: string
	photoFilterDensity?: number
	invert?: boolean
	threshold?: number
	posterize?: number
}

export interface PostFilterSettings {
	filmGrain: number
	chromaticAberration: number
	halftone: number
	halftoneScale: number
	risograph: number
	paperEmboss: number
	bloom: number
}

export interface LayerGroup {
	id: string
	name: string
	visible: boolean
	locked: boolean
	opacity: number
	collapsed: boolean
	colorTag?: LayerColorTag
}

export interface TouchTypeGlyphTransform {
	dx: number
	dy: number
	scaleX: number
	scaleY: number
	rotationDeg: number
}

export interface TextPathOptions {
	/** Local-space cubic Bézier path along which live text flows. */
	path: VectorPathSpec
	/** Start offset along path length in [0..100]%. */
	startOffsetPct: number
	/** End clip offset along path length in [0..100]%. */
	endOffsetPct: number
	/** Flip text to the opposite side (inside) of the path. */
	flipSide: boolean
	/** Vertical offset perpendicular to the path tangent (px). */
	baselineShift: number
}

export interface TextAreaOptions {
	columns: number
	gutterPx: number
	insetPx: number
	verticalAlign: 'top' | 'middle' | 'bottom'
}

export type SymbolSprayerMode = 'spray' | 'shift' | 'size' | 'spin' | 'stain' | 'screen'

export interface ArtboardSpec {
	id: string
	name: string
	x: number
	y: number
	width: number
	height: number
	preset?: string
	backgroundColor?: string | 'transparent'
	// Editorial Page & Spread fields (.ilb v1.10 — all optional)
	spreadId?: string
	pageSide?: 'single' | 'left' | 'right'
	masterPageId?: string | null
	overriddenMasterLayerIds?: string[]
	marginsMm?: import('./editorial/editorialTypes').EdgeInsetsMm
	columns?: number
	columnGutterMm?: number
	sectionPrefix?: string
	pageNumberOverride?: number
	flatplan?: import('./editorial/editorialTypes').PageFlatplanSpec
}

export type PerspectiveGridMode = '1-point' | '2-point' | '3-point'

export type PerspectivePlaneId = 'left' | 'right' | 'floor' | 'none'

export interface PerspectiveGridSpec {
	mode: PerspectiveGridMode
	visible: boolean
	snapEnabled: boolean
	activePlane: PerspectivePlaneId
	horizonY: number
	groundY: number
	spineX: number
	vpLeft: { x: number; y: number }
	vpRight: { x: number; y: number }
	vpVertical: { x: number; y: number }
	planeWidthPx: number
	planeHeightPx: number
	floorDepthPx: number
	gridCells: number
	opacity: number
}

export type VectorGraphKind = 'column' | 'line' | 'area' | 'pie' | 'radar' | 'scatter'

export type VectorGraphThemeId =
	| 'ecru-glass-satin'
	| 'ecru-glass-copper'
	| 'ecru-glass-linen'
	| 'dark-glass-espresso'
	| 'dark-glass-copper'
	| 'dark-glass-obsidian'
	| 'editorial-minimal'
	| 'transparent'

export interface VectorGraphRow {
	label: string
	values: number[]
}

export interface VectorGraphSpec {
	kind: VectorGraphKind
	title?: string
	subtitle?: string
	themeId?: VectorGraphThemeId
	backdropGlass?: boolean
	barRadius?: number
	headers: string[]
	rows: VectorGraphRow[]
	stacked?: boolean
	horizontal?: boolean
	smoothCurve?: boolean
	donutRatio?: number
	explodeIndex?: number
	showGrid?: boolean
	showLegend?: boolean
	showValues?: boolean
	showTrendline?: boolean
	paletteColors: string[]
	useBrandKit?: boolean
}

export interface TextLayerStyle {
	text: string
	fontFamily: string
	fontSize: number
	fontWeight: number
	italic: boolean
	letterSpacing: number
	lineHeight: number
	color: string
	align: 'left' | 'center' | 'right'
	shadowBlur: number
	shadowColor: string
	shadowOffsetX: number
	shadowOffsetY: number
	/** Universal Touch Type per-character offset/scale/rotation overrides (Phase 5). */
	glyphTransforms?: Record<number, TouchTypeGlyphTransform>
	/** Layout mode: point text, multi-column area type, or type on a curved path (Phase 5). */
	textMode?: 'point' | 'area' | 'path'
	pathOptions?: TextPathOptions
	areaOptions?: TextAreaOptions
}

export interface PerceptionUvTransform {
	offsetX: number
	offsetY: number
	scaleX: number
	scaleY: number
}

export type IntrinsicPbrMapKind = 'albedo' | 'roughness' | 'metallic' | 'ao' | 'emissive'

export interface PerceptionMaps {
	normalDataUrl?: string
	normalTransform?: PerceptionUvTransform
	depthDataUrl?: string
	depthTransform?: PerceptionUvTransform
	segmentationDataUrl?: string
	segmentationTransform?: PerceptionUvTransform
	albedoDataUrl?: string
	albedoTransform?: PerceptionUvTransform
	roughnessDataUrl?: string
	metallicDataUrl?: string
	aoDataUrl?: string
	emissiveDataUrl?: string
}

export interface LayerAiMeta {
	prompt: string
	model: string
	resolution: ResolutionTier
	costUsd: number
	seed?: number
	createdAt: string
}

export type ToneMapperMode = 'aces' | 'agx' | 'pbr-neutral' | 'reinhard' | 'linear'

export interface LayerRelightOverride {
	enabled?: boolean
	castShadow?: boolean
	intensity?: number
	roughness?: number
	metallic?: number
	clearcoat?: number
	subsurface?: number
}

export interface Layer {
	id: string
	name: string
	kind: LayerKind
	visible: boolean
	locked: boolean
	opacity: number
	/** Separates interior fill opacity (0..1) from Layer FX opacity, matching Photoshop Fill %. */
	fillOpacity?: number
	blendMode: BlendMode
	blendOptions?: import('./layerFx/fxSchema').LayerBlendOptions
	x: number
	y: number
	width: number
	height: number
	scaleX: number
	scaleY: number
	rotation: number
	zDepth: number
	srcDataUrl?: string
	maskDataUrl?: string
	maskMode?: MaskMode
	maskInverted: boolean
	maskFeather: number
	maskDisabled?: boolean
	maskDensity?: number
	clippedToBelow?: boolean
	alphaLock?: boolean
	/** Per-layer texture sampling override (`smooth` bilinear vs `nearest` pixel-crisp). */
	pixelSampling?: LayerPixelSampling
	/** Non-exporting visual annotation layer sent to AI generation/edit as sketch guidance. */
	isAiGuide?: boolean
	colorTag?: LayerColorTag
	groupId?: string
	/** Links a `kind: 'smart'` layer instance to a reusable `SmartContainerSource` in `doc.smartSources`. */
	smartSourceId?: string
	/** Unified resolution-independent hierarchical vector scene graph (.imagelab v1.8). */
	vectorScene?: import('./vector/vectorTypes').VectorScene
	/** Non-destructive per-layer vector clipping mask usable on raster, 3D, group, or vector layers. */
	vectorMask?: VectorPathSpec
	vectorMaskInverted?: boolean
	vectorMaskFeather?: number
	vectorMaskDisabled?: boolean
	svgMarkup?: string
	shapeSpec?: VectorShapeSpec
	proceduralSpec?: ProceduralSvgSpec
	patternSpec?: PatternLayerSpec
	gradientSpec?: GradientSpec
	pixelSpec?: LayerPixelSpec
	effects?: LayerEffects
	filters?: LayerFilterNode[]
	rawSpec?: import('./raw/rawFormats').LayerRawSpec
	/** Lazy per-layer 3D Impasto heightmap PNG (allocated only when impasto strokes are painted). */
	impastoHeightDataUrl?: string
	/** Editable non-destructive brush strokes for Dedicated Vector Brush Layers (`vector-ink`). */
	vectorBrushStrokes?: import('./brush/brushTypes').VectorBrushStroke[]
	enabledModules?: LayerModuleId[]
	textStyle?: TextLayerStyle
	/** Linked Rich Story frame binding (.ilb v1.10 Editorial M2). */
	storyFrame?: import('./editorial/editorialTypes').StoryFrameSpec
	/** Opt-in non-destructive Picture Frame crop & inner content transform (.ilb v1.10 Editorial M2). */
	frameSpec?: import('./editorial/editorialTypes').PictureFrameSpec
	/** Editorial Text Wrap obstacle contour (.ilb v1.10 Editorial M2). */
	textWrap?: import('./editorial/editorialTypes').TextWrapSpec
	/** First-class live Editorial Table geometry (.ilb v1.10 Editorial M3). */
	tableSpec?: import('./editorial/editorialTypes').VectorTableSpec
	/** Lightweight session binding for imported PDF pages enabling 1-click DPI re-render. */
	pdfSource?: PdfLayerSourceMeta
	/** Non-destructive parametric Heal/Clone pins auto-re-evaluated over RAW/Raster layers (.ilb v1.12). */
	retouchPins?: RetouchPinSpec[]
	adjustments: ColorAdjustments
	perception: PerceptionMaps
	relight?: LayerRelightOverride
	aiMeta?: LayerAiMeta
	extensions?: Record<string, unknown>
}

export interface Light3D {
	id: string
	name: string
	enabled: boolean
	kind: 'point' | 'directional' | 'rim'
	x: number
	y: number
	z: number
	color: string
	intensity: number
	radius: number
	specular: number
	affectedLayerIds?: string[]
}

export interface RelightSettings {
	enabled: boolean
	ambientIntensity: number
	ambientColor: string
	roughness: number
	metallic?: number
	normalStrength: number
	bumpFromDepth: boolean
	flipNormalX?: boolean
	flipNormalY?: boolean
	depthHeightScale?: number
	layerDepthSpread?: number
	castShadows?: boolean
	shadowStrength?: number
	shadowSoftness?: number
	toneMapper?: ToneMapperMode
	clearcoat?: number
	clearcoatRoughness?: number
	subsurface?: number
	subsurfaceColor?: string
	microBump?: number
	selfShadowStrength?: number
	ssaoStrength?: number
	ssaoRadius?: number
	delightStrength?: number
	lights: Light3D[]
}

export interface DepthFxSettings {
	dofEnabled: boolean
	focusDepth: number
	aperture: number
	maxBlurPx: number
	fogEnabled: boolean
	fogColor: string
	fogDensity: number
	fogStart: number
	parallaxEnabled: boolean
	parallaxStrength: number
	parallaxX: number
	parallaxY: number
}

export interface ReferenceSlot {
	id: string
	label: string
	role: 'subject' | 'style' | 'texture' | 'layout'
	dataUrl: string
	enabled: boolean
}

export interface BrandSwatch {
	id: string
	name: string
	hex: string
	/** When true, editing this swatch updates every linked vector fill/stroke document-wide. */
	isGlobal?: boolean
}

export interface BrandKit {
	swatches: BrandSwatch[]
	fonts: string[]
}

export interface ConversationTurn {
	role: 'user' | 'assistant'
	text: string
	reasoningText?: string
	reasoningDetails?: unknown[]
	interactionId?: string
	timestamp: string
}

export type HistoryOpKind =
	| 'create'
	| 'ai-generate'
	| 'ai-explode'
	| 'ai-edit'
	| 'ai-cutout'
	| 'ai-perception'
	| 'ai-upscale'
	| 'layer'
	| 'mask'
	| 'relight'
	| 'text'
	| 'import'

export type ProceduralFeatureKind =
	| 'base-canvas'
	| 'layer-create'
	| 'layer-delete'
	| 'layer-reorder'
	| 'transform'
	| 'layer-style'
	| 'vector-edit'
	| 'procedural-edit'
	| 'pattern-edit'
	| 'gradient-edit'
	| 'text-edit'
	| 'raster-stroke'
	| 'mask-edit'
	| 'tone-grade'
	| 'darkroom-grade'
	| 'layer-fx'
	| 'relight-3d'
	| 'post-fx'
	| 'pixel-pipeline'
	| 'canvas-crop'
	| 'ai-checkpoint'

export interface ProceduralTransformDelta {
	dx: number
	dy: number
	scaleXMul: number
	scaleYMul: number
	dRot: number
	width?: number
	height?: number
}

export interface ProceduralFeaturePayload {
	/** Layers newly added by this feature (`layer-create` or `ai-checkpoint`) */
	addedLayers?: Layer[]
	/** Layer IDs deleted by this feature (`layer-delete`) */
	removedLayerIds?: string[]
	/** Explicit layer order (`layer-reorder` or multi-layer restructure) */
	layerOrder?: string[]
	/** Layers hidden non-destructively (e.g. AI derived layers hiding source) */
	hiddenLayerIds?: string[]
	/** Relative transform delta (`transform`) */
	transformDelta?: ProceduralTransformDelta
	/** Typed per-layer property patch (`layer-style`, `vector-edit`, `procedural-edit`, `pattern-edit`, `gradient-edit`, `text-edit`, `mask-edit`, `layer-fx`, `pixel-pipeline`, `raster-stroke`) */
	layerPatch?: Partial<Layer>
	/** Layer fields explicitly removed/unset */
	layerUnset?: string[]
	/** Partial `ColorAdjustments` patch (`tone-grade` or `darkroom-grade`) so Tone & Darkroom features compose cleanly without overwriting each other! */
	adjustmentsPatch?: Partial<ColorAdjustments>
	/** Document-wide 3D relighting / Depth FX (`relight-3d`) */
	relight?: RelightSettings
	depthFx?: DepthFxSettings
	/** Document-wide print/film post-FX (`post-fx`) */
	postFx?: PostFilterSettings | null
	/** Layer groups patch */
	groups?: LayerGroup[] | null
	/** Non-destructive canvas crop/resize (`canvas-crop`) */
	canvasSize?: {
		width: number
		height: number
		aspectRatio: AspectRatio
		backgroundColor?: string | 'transparent'
		/** Offset applied to existing layers on crop, or scale factors on resize */
		mode: 'crop' | 'resize' | 'background' | 'upscale'
		cropX?: number
		cropY?: number
	}
	/** Style Bible / Domain profile / Pixel Art mode changes */
	domainProfile?: DomainProfileId | null
	styleBible?: StyleBible | null
	pixelArtMode?: boolean | null
	/** Fallback multi-layer patches for multi-select ops (align, distribute, group edits, AI perception updates) */
	multiLayerPatches?: Record<string, Partial<Layer>>
	multiLayerUnset?: Record<string, string[]>
}

export interface ProceduralFeature {
	id: string
	kind: ProceduralFeatureKind
	label: string
	timestamp: string
	iconKind: HistoryOpKind
	targetLayerId?: string
	createdLayerIds?: string[]
	dependsOnLayerIds?: string[]
	suppressed?: boolean
	groupId?: string
	stale?: boolean
	coalesceKey?: string
	mergeCount?: number
	/** Target layer display name for scannable timeline tooltips (e.g. "Rounded Rect 3"). */
	targetName?: string
	/** Concise human delta summary (e.g. "513×360", "65%", "45°"). */
	detail?: string
	aiMeta?: {
		action: AiActionKind
		prompt: string
		costUsd: number
		model?: string
		resolution?: ResolutionTier
	}
	payload: ProceduralFeaturePayload
}

export interface ProceduralFeatureGroup {
	id: string
	name: string
	collapsed: boolean
	colorTag?: LayerColorTag
}

export interface ProceduralTimelineState {
	/** Base state prior to feature[0] */
	baseSnapshot: DocumentContentSnapshot
	features: ProceduralFeature[]
	groups: ProceduralFeatureGroup[]
	/** End-of-Timeline rollback cursor (`0..features.length`); features `>= rollbackIndex` are rolled back but preserved */
	rollbackIndex: number
	/** Active feature ID currently being edited in-place without truncating downstream features */
	editingFeatureId?: string | null
	/** True when rollbackIndex was moved ephemerally without committing a new undo step */
	ephemeralRollback?: boolean
}

export interface DocumentSnapshot {
	id: string
	name: string
	createdAt: string
	snapshot: DocumentContentSnapshot
	thumbDataUrl?: string
	isInitial?: boolean
}

export interface SmartContainerSource {
	id: string
	name: string
	width: number
	height: number
	layers: Layer[]
	groups?: LayerGroup[]
}

export interface SmartEditFrame {
	sourceId: string
	layerId: string
	sourceName: string
	parentName: string
	parentWidth: number
	parentHeight: number
	parentAspectRatio: AspectRatio
	parentBackgroundColor: string | 'transparent'
	parentLayers: Layer[]
	parentGroups?: LayerGroup[]
	parentGuides?: CanvasGuide[]
	parentSelectedLayerId: string | null
	parentHistory: HistoryOp[]
	parentHistoryIndex: number
	parentSnapshots?: DocumentSnapshot[]
	parentTimeline?: ProceduralTimelineState
}

export interface DocumentContentSnapshot {
	width: number
	height: number
	dpi?: number
	aspectRatio: AspectRatio
	backgroundColor: string | 'transparent'
	layers: Layer[]
	groups?: LayerGroup[]
	smartSources?: Record<string, SmartContainerSource>
	guides?: CanvasGuide[]
	artboards?: ArtboardSpec[]
	activeArtboardId?: string | null
	printSettings?: import('./editorial/editorialTypes').PrintDocSettings
	masterPages?: import('./editorial/editorialTypes').MasterPageDef[]
	stories?: import('./editorial/editorialTypes').EditorialStory[]
	paragraphStyles?: import('./editorial/editorialTypes').ParagraphStyleDef[]
	characterStyles?: import('./editorial/editorialTypes').CharacterStyleDef[]
	dataMerge?: import('./editorial/editorialTypes').DataMergeSpec
	vectorSymbols?: import('./vector/vectorTypes').VectorSymbolDef[]
	perspectiveGrid?: PerspectiveGridSpec
	postFx?: PostFilterSettings
	globalLight?: import('./layerFx/fxSchema').FxGlobalLight
	domainProfile?: DomainProfileId
	styleBible?: StyleBible
	pixelArtMode?: boolean
	selectedLayerId: string | null
	relight: RelightSettings
	depthFx: DepthFxSettings
	timeline?: ProceduralTimelineState
}

export interface DocumentHistoryDelta {
	width?: number
	height?: number
	dpi?: number | null
	aspectRatio?: AspectRatio
	backgroundColor?: string | 'transparent'
	selectedLayerId?: string | null
	groups?: LayerGroup[] | null
	smartSources?: Record<string, SmartContainerSource> | null
	guides?: CanvasGuide[] | null
	artboards?: ArtboardSpec[] | null
	activeArtboardId?: string | null
	printSettings?: import('./editorial/editorialTypes').PrintDocSettings | null
	masterPages?: import('./editorial/editorialTypes').MasterPageDef[] | null
	stories?: import('./editorial/editorialTypes').EditorialStory[] | null
	paragraphStyles?: import('./editorial/editorialTypes').ParagraphStyleDef[] | null
	characterStyles?: import('./editorial/editorialTypes').CharacterStyleDef[] | null
	dataMerge?: import('./editorial/editorialTypes').DataMergeSpec | null
	vectorSymbols?: import('./vector/vectorTypes').VectorSymbolDef[] | null
	perspectiveGrid?: PerspectiveGridSpec | null
	postFx?: PostFilterSettings | null
	domainProfile?: DomainProfileId | null
	styleBible?: StyleBible | null
	pixelArtMode?: boolean | null
	relight?: RelightSettings
	depthFx?: DepthFxSettings
	timeline?: ProceduralTimelineState | null
	layerOrder?: string[]
	addedLayers?: Layer[]
	removedLayerIds?: string[]
	patchedLayers?: Record<string, Partial<Layer>>
	unsetLayerFields?: Record<string, string[]>
}

export interface HistoryOp {
	id: string
	label: string
	kind: HistoryOpKind
	timestamp: string
	costUsd?: number
	coalesceKey?: string
	mergeCount?: number
	/** Target layer display name (e.g. "Rounded Rect 3"). */
	targetName?: string
	/** Concise delta readout (e.g. "513×360", "65%", "45°"). */
	detail?: string
	/** Linked Procedural Timeline feature ID for bidirectional highlight correlation. */
	featureId?: string
	/** Semantic feature kind for distinct per-action iconography. */
	featureKind?: ProceduralFeatureKind
	snapshot?: DocumentContentSnapshot
	forward?: DocumentHistoryDelta
	backward?: DocumentHistoryDelta
}

export interface CanvasGuide {
	id: string
	axis: 'x' | 'y'
	pos: number
}

export interface StudioDocument {
	id: string
	name: string
	formatVersion: 1
	schemaRevision?: string
	width: number
	height: number
	dpi?: number
	aspectRatio: AspectRatio
	backgroundColor: string | 'transparent'
	layers: Layer[]
	groups?: LayerGroup[]
	smartSources?: Record<string, SmartContainerSource>
	/** Transient breadcrumb isolation stack when editing inside Smart Container(s). Not persisted to disk. */
	smartEditStack?: SmartEditFrame[]
	guides?: CanvasGuide[]
	postFx?: PostFilterSettings
	globalLight?: import('./layerFx/fxSchema').FxGlobalLight
	domainProfile?: DomainProfileId
	styleBible?: StyleBible
	pixelArtMode?: boolean
	selectedLayerId: string | null
	relight: RelightSettings
	depthFx: DepthFxSettings
	references: ReferenceSlot[]
	brandKit: BrandKit
	/** Saved reusable Illustrator-class Graphic Styles (Phase 3). */
	graphicStyles?: import('./vector/vectorTypes').VectorGraphicStyle[]
	/** Document-level reusable Vector Symbol masters (Phase 5). */
	vectorSymbols?: import('./vector/vectorTypes').VectorSymbolDef[]
	/** Multi-Artboard / Multi-Page desk frames (Phase 5 & Editorial M1). Empty/undefined implies a single implicit artboard at (0,0,width,height). */
	artboards?: ArtboardSpec[]
	activeArtboardId?: string | null
	/** Editorial & Print Publishing document settings (.ilb v1.10). */
	printSettings?: import('./editorial/editorialTypes').PrintDocSettings
	/** Master (Parent) Pages whose layers inherit dynamically across assigned pages (.ilb v1.10). */
	masterPages?: import('./editorial/editorialTypes').MasterPageDef[]
	/** Linked multi-frame Rich Text Stories (.ilb v1.10). */
	stories?: import('./editorial/editorialTypes').EditorialStory[]
	/** Reusable document-level Paragraph Styles (.ilb v1.10). */
	paragraphStyles?: import('./editorial/editorialTypes').ParagraphStyleDef[]
	/** Reusable document-level Character Styles (.ilb v1.10). */
	characterStyles?: import('./editorial/editorialTypes').CharacterStyleDef[]
	/** Optional CSV/JSON Data Merge source & preview record (.ilb v1.10). */
	dataMerge?: import('./editorial/editorialTypes').DataMergeSpec
	/** Shared physical Paper Substrate heightfield for watercolor granulation & live wet diffusion (.ilb v1.11). */
	paperSubstrate?: import('./brush/brushTypes').DocumentPaperSubstrate
	/** Interactive 1/2/3-point Perspective Grid configuration (Phase 5B). */
	perspectiveGrid?: PerspectiveGridSpec
	conversation: ConversationTurn[]
	history: HistoryOp[]
	historyIndex: number
	snapshots?: DocumentSnapshot[]
	timeline?: ProceduralTimelineState
	extensions?: Record<string, unknown>
	containerExtras?: Record<string, Uint8Array>
	modifiedAt: number
	lastSavedAt?: number
	sourceFileName?: string
}

export interface ApiSettings {
	provider: ProviderId
	model: ModelId
	openRouterKey: string
	geminiKey: string
	keyStorageMode?: 'local' | 'session'
	defaultResolution: ResolutionTier
	defaultEffort: ReasoningEffort
	webSearchEnabled: boolean
	spendConfirmThresholdUsd?: number
	colorScheme: 'system' | 'light' | 'dark'
	locale: LocaleId
	keymapMode?: KeymapMode
	/** Opt-in Tauri desktop update check on launch (strictly false by default — zero unsolicited network requests). */
	checkUpdatesOnStartup?: boolean
}

export interface UsageLedgerEntry {
	id: string
	timestamp: string
	action: AiActionKind
	provider: ProviderId
	model: string
	resolution: ResolutionTier
	imageCount: number
	promptTokens: number
	reasoningTokens: number
	imageTokens: number
	costUsd: number
	durationMs: number
	reasoningText?: string
}

export type AiActionKind =
	| 'generate'
	| 'explode'
	| 'edit'
	| 'cutout'
	| 'normals'
	| 'depth'
	| 'segmentation'
	| 'albedo'
	| 'roughness'
	| 'metallic'
	| 'ao'
	| 'emissive'
	| 'relight-polish'
	| 'upscale'
	| 'svg_layering'

export interface AiRequest {
	action: AiActionKind
	prompt: string
	aspectRatio: AspectRatio
	resolution: ResolutionTier
	customWidth?: number
	customHeight?: number
	transparent?: boolean
	effort: ReasoningEffort
	webSearch: boolean
	seed?: number
	layerCount?: number
	sourceImageDataUrl?: string
	sourcePadded?: boolean
	relightUserPrompt?: string
	relightLockBackground?: boolean
	maskImageDataUrl?: string
	doodleImageDataUrl?: string
	references?: ReferenceSlot[]
	brandKit?: BrandKit
	conversation?: ConversationTurn[]
	continueConversation?: boolean
	modelOverride?: string
}

export interface AiOutputImage {
	dataUrl: string
	mimeType: string
}

export interface AiResponse {
	images: AiOutputImage[]
	svgMarkup?: string
	text?: string
	reasoningText?: string
	reasoningDetails?: unknown[]
	interactionId?: string
	providerUsed: ProviderId
	modelUsed: string
	promptTokens: number
	reasoningTokens: number
	imageTokens: number
	costUsd: number
	durationMs: number
}

export interface OpenRouterBudget {
	label: string
	limitUsd: number | null
	remainingUsd: number | null
	spendUsd: number
	resetsAt: string | null
}
