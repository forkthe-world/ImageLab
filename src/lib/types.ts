// Canonical Types
// ---------------
// Description: Shared TypeScript types for ImageLab documents, layers, 3D lights, AI requests, and settings.

export type ProviderId = 'openrouter' | 'gemini-direct'

export type ModelId = 'google/gemini-nano-banana-3' | 'google/gemini-nano-banana-2.1'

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
	| 'multiply'
	| 'screen'
	| 'overlay'
	| 'darken'
	| 'lighten'
	| 'color-dodge'
	| 'color-burn'
	| 'hard-light'
	| 'soft-light'
	| 'difference'
	| 'exclusion'

export type WorkspaceMode = 'compose' | 'generate' | 'relight' | 'inspect'

export type ViewChannel =
	'composite' | 'alpha' | 'albedo' | 'normals' | 'depth' | 'mask' | 'segmentation'

export type DepthColormap = 'grayscale' | 'relief'

export type WipeMode = 'relight' | 'history'

export type AiInputSource = 'layer' | 'canvas'

export type MaskMode = 'ai-edit' | 'opacity'

export type ToolId =
	| 'select'
	| 'marquee'
	| 'crop'
	| 'hand'
	| 'zoom'
	| 'mask-brush'
	| 'mask-eraser'
	| 'paint'
	| 'shape'
	| 'doodle'
	| 'text'
	| 'light'
	| 'eyedropper'
	| 'wipe'
	| 'cutout'

export interface SelectionPoint {
	x: number
	y: number
}

export type SelectionShape = 'rect' | 'ellipse' | 'lasso'

export interface CanvasSelection {
	shape: SelectionShape
	x: number
	y: number
	width: number
	height: number
	points?: SelectionPoint[]
}

export type BrushPresetId = 'round' | 'calligraphy' | 'bristle' | 'spray' | 'charcoal'

export type SymmetryMode = 'none' | 'vertical' | 'horizontal' | 'quad' | 'radial-6'

export type VectorShapeKind =
	'rect' | 'rounded-rect' | 'ellipse' | 'polygon' | 'star' | 'line' | 'arrow'

export interface VectorShapeSpec {
	kind: VectorShapeKind
	width: number
	height: number
	fillColor: string
	fillColor2?: string
	useGradient?: boolean
	gradientAngle?: number
	strokeColor: string
	strokeWidth: number
	cornerRadius?: number
	sides?: number
}

export type LayerModuleId =
	'shape' | 'text' | 'tone' | 'darkroom' | 'wheels' | 'print-fx' | 'mask' | 'perception'

export type ActiveOpCardKind = LayerModuleId | 'paint' | 'light' | 'relight' | 'ai-op'

export type InspectorTab = 'ai' | 'layer' | 'relight' | 'refs'

export type LayerKind = 'raster' | 'text' | 'svg'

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
	blendMode: BlendMode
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
	clippedToBelow?: boolean
	alphaLock?: boolean
	colorTag?: LayerColorTag
	groupId?: string
	svgMarkup?: string
	shapeSpec?: VectorShapeSpec
	enabledModules?: LayerModuleId[]
	textStyle?: TextLayerStyle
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

export interface DocumentContentSnapshot {
	width: number
	height: number
	aspectRatio: AspectRatio
	backgroundColor: string | 'transparent'
	layers: Layer[]
	groups?: LayerGroup[]
	postFx?: PostFilterSettings
	selectedLayerId: string | null
	relight: RelightSettings
	depthFx: DepthFxSettings
}

export interface HistoryOp {
	id: string
	label: string
	kind: HistoryOpKind
	timestamp: string
	costUsd?: number
	coalesceKey?: string
	mergeCount?: number
	snapshot: DocumentContentSnapshot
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
	aspectRatio: AspectRatio
	backgroundColor: string | 'transparent'
	layers: Layer[]
	groups?: LayerGroup[]
	guides?: CanvasGuide[]
	postFx?: PostFilterSettings
	selectedLayerId: string | null
	relight: RelightSettings
	depthFx: DepthFxSettings
	references: ReferenceSlot[]
	brandKit: BrandKit
	conversation: ConversationTurn[]
	history: HistoryOp[]
	historyIndex: number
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
	colorScheme: 'system' | 'light' | 'dark'
	locale: 'en' | 'fr'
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
	maskImageDataUrl?: string
	doodleImageDataUrl?: string
	references?: ReferenceSlot[]
	brandKit?: BrandKit
	conversation?: ConversationTurn[]
	continueConversation?: boolean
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
