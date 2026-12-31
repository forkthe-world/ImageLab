// Canonical Pro Brush Preset Schema & Engine Types
// --------------------------------------------------
// Description: Versioned JSON-serializable schema unifying built-in pro brushes,
// custom brushes, imported Photoshop .abr packs, .imagelab-brush bundles,
// and Editable Vector Brush Layer stroke snapshots.

export type BrushTipKind =
	| 'round'
	| 'calligraphy'
	| 'bristle'
	| 'rake'
	| 'oil-filbert'
	| 'oil-hog'
	| 'oil-knife'
	| 'charcoal'
	| 'pastel'
	| 'spray'
	| 'flat'
	| 'watercolor'
	| 'watercolor-cloud'
	| 'watercolor-sable'
	| 'foliage'
	| 'splash-plume'
	| 'splash-mist'
	| 'splash-arc'
	| 'bitmap'

export type BrushSensorId =
	| 'pressure'
	| 'tilt'
	| 'azimuth'
	| 'barrel'
	| 'direction'
	| 'velocity'
	| 'dwell'
	| 'distance'
	| 'fade'
	| 'random-dab'
	| 'random-stroke'

export type BrushOutputTarget =
	| 'size'
	| 'opacity'
	| 'flow'
	| 'water'
	| 'edge-pool'
	| 'granulation'
	| 'bleed'
	| 'roundness'
	| 'angle'
	| 'scatter'
	| 'spacing'
	| 'hardness'
	| 'grain-depth'
	| 'mix'
	| 'hue'
	| 'saturation'
	| 'luminance'
	| 'impasto'

export type BrushDualBlendMode =
	| 'multiply'
	| 'subtract'
	| 'linear-burn'
	| 'darken'
	| 'color-burn'
	| 'overlay'
	| 'color-dodge'
	| 'hard-mix'
	| 'linear-height'

export type BrushGrainBlendMode =
	| 'multiply'
	| 'subtract'
	| 'linear-burn'
	| 'height'
	| 'linear-height'
	| 'darken'
	| 'overlay'
	| 'color-dodge'
	| 'color-burn'

export type BrushGrainMode = 'texturized' | 'moving'

export type BrushStabilizerMode = 'off' | 'weighted' | 'lazy-mouse' | 'velocity-adaptive'

export type BrushFolderId =
	'inking' | 'sketch-dry' | 'paint-oil' | 'blend-wet' | 'texture-fx' | 'imported' | 'custom'

export interface BrushCurvePoint {
	x: number
	y: number
}

export interface BrushSensorBinding {
	sensor: BrushSensorId
	/** Strength 0..1 of how strongly this sensor modulates the target parameter. */
	amount: number
	/** If true, inverts the curve response (1 - y). */
	invert?: boolean
	/** Monotone cubic curve points from (0,0) to (1,1). */
	curve: BrushCurvePoint[]
	/** Fade distance in pixels when sensor === 'fade'. */
	fadeLength?: number
	/** Photoshop Pen Tilt size expansion: upright = 1.0x, tilted flat = tiltScale (e.g. 1.5x..2.0x). */
	mode?: 'scale' | 'tilt-scale'
	/** Maximum scale multiplier when mode === 'tilt-scale' (default 2.0). */
	tiltScale?: number
}

export type BrushDynamicsMatrix = Partial<Record<BrushOutputTarget, BrushSensorBinding[]>>

export interface BrushTipSettings {
	kind: BrushTipKind
	/** Primary bitmap tip ID (registered in brushTextures / IndexedDB). */
	tipId?: string
	/** Optional multiple RGBA/grayscale tip IDs cycled sequentially or randomly. */
	tipIds?: string[]
	tipCycleMode?: 'sequential' | 'random'
	/** Default base diameter in pixels (1..4000). */
	size: number
	/** Hardness 0..1 for procedural round/flat tips. */
	hardness: number
	/** Elliptical roundness ratio 0.05..1. */
	roundness: number
	/** Base angle in degrees (-180..180). */
	angle: number
	/** Dab spacing as fraction of diameter (0.02..2.0). */
	spacing: number
	/** Scatter perpendicular & parallel to stroke direction (0..10 × diameter). */
	scatterX: number
	scatterY: number
	/** Photoshop Scattering 'Both Axes' flag (false = perpendicular to stroke direction only). */
	scatterBothAxes?: boolean
	/** Number of dabs stamped per spacing interval (1..12). */
	count: number
	flipX: boolean
	flipY: boolean
	/** Photoshop Shape Dynamics per-dab random Flip X / Flip Y jitter. */
	flipXJitter?: boolean
	flipYJitter?: boolean
	/** Rotate tip continuously to follow stroke movement tangent (PS Angle: Direction). */
	followStroke: boolean
	/** Lock tip angle to initial stroke heading (PS Angle: Initial Direction). */
	initialDirection?: boolean
	/** Stretch tip image continuously along stroke spine (chains, hair, stitches). */
	ribbon: boolean
	/** Photoshop Noise toggle: adds subtle stochastic edge grain per pixel. */
	noise?: boolean
	/** Photoshop Pen Tilt Size Scale multiplier (1..4, e.g. 1.5 = 150%). */
	tiltScale?: number
	/** Preserve full RGBA channels on bitmap tip rather than tinting alpha mask. */
	coloredTip?: boolean
}

export interface BrushDualSettings {
	enabled: boolean
	tipKind: BrushTipKind
	tipId?: string
	blendMode: BrushDualBlendMode
	sizeRatio: number
	spacing: number
	scatter: number
	count: number
	roundness: number
	angle: number
	flipX: boolean
	flipY: boolean
	/** Photoshop Dual Brush 'Flip' checkbox (inverts dual mask alpha). */
	flip?: boolean
	/** Dual Brush hardness when using computed round tip (0..1). */
	hardness?: number
	/** Photoshop Dual Brush 'Both Axes' scatter toggle. */
	bothAxes?: boolean
}

export interface BrushGrainSettings {
	enabled: boolean
	/** Procedural grain ID ('paper-cold' | 'canvas-weave' | 'speckle' | 'charcoal-tooth') or custom bitmap ID. */
	grainId: string
	mode: BrushGrainMode
	/** Grain tile scale factor (0.25..4.0). */
	scale: number
	/** Modulation depth (0..1). */
	depth: number
	/** Minimum depth floor when depth dynamics are active (0..1). */
	minimumDepth?: number
	/** Contrast adjustment (-1..1). */
	contrast: number
	/** Brightness bias (-1..1). */
	brightness: number
	blendMode: BrushGrainBlendMode
	/** Photoshop Texture 'Invert' checkbox (`1 - g`), distinct from SAI breakup. */
	invertTexture?: boolean
	/** SAI/Krita beloved toggle: break dry paint naturally over paper valleys. */
	invertForTransparency: boolean
}

export interface BrushColorDynamics {
	enabled: boolean
	applyPerTip: boolean
	/** Foreground/background mix jitter (0..1). */
	fgBgJitter: number
	/** Hue jitter (-0.5..0.5, fractional turns). */
	hueJitter: number
	/** Saturation jitter (0..1). */
	saturationJitter: number
	/** Luminance jitter (0..1). */
	luminanceJitter: number
	/** Purity shift (-1..1). */
	purity: number
}

export interface BrushWetSettings {
	enabled: boolean
	/** Pure smudge / blender mode with no foreground replenishment (Load = 0). */
	smudgeOnly?: boolean
	/** How much foreground paint is loaded onto the virtual bristle tip (0..1; 1.0 = infinite load). */
	load: number
	/** How readily existing canvas paint picks up and flows (0..1). */
	wetness: number
	/** How long picked-up color stays on the brush before depleting (0..1). */
	persistence: number
	/** Color mix balance between foreground and picked-up canvas color (0..1). */
	mix: number
	/** Sample flattened composite of all visible layers beneath when picking up paint. */
	sampleAllLayers: boolean
	/** Clean virtual bristle pickup buffer cleanly on each stroke start (false = Dirty Bristle carryover). */
	cleanBetweenStrokes: boolean
	/** Optical Kubelka-Munk spectral pigment mixing (Blue + Yellow -> vibrant Green). */
	spectralPigment: boolean
	/** 16-strand per-bristle multi-color GPU ribbon pickup (each tuft drags its own underlying color). */
	multiBristle?: boolean
	/** Separation crispness between adjacent bristle pigment ribbons (0..1, default 0.85). */
	ribbonStrength?: number
	/** Natural paint load depletion rate along a stroke into dry-bristle canvas skip (0..1; ignored when load >= 0.995). */
	depletion?: number
}

export type OilMediumPresetId = 'lean' | 'alla-prima' | 'impasto' | 'knife'

export interface OilMediumPresetSpec {
	id: OilMediumPresetId
	label: string
	short: string
	title: string
	load: number
	wetness: number
	persistence: number
	mix: number
	depletion: number
	body: number
	gloss: number
	opacity: number
	flow: number
	grainDepth: number
}

export const OIL_MEDIUM_PRESETS: Record<OilMediumPresetId, OilMediumPresetSpec> = {
	lean: {
		id: 'lean',
		label: 'Lean Glaze',
		short: 'Lean',
		title:
			'Thin solvent-thinned oil wash: fast translucent glazes, smooth blending, zero heavy ridges',
		load: 0.74,
		wetness: 0.64,
		persistence: 0.58,
		mix: 0.46,
		depletion: 0.22,
		body: 0,
		gloss: 0.14,
		opacity: 0.76,
		flow: 0.56,
		grainDepth: 0.04
	},
	'alla-prima': {
		id: 'alla-prima',
		label: 'Alla Prima',
		short: 'Alla',
		title:
			'Creamy direct tube oil: effortless wet-into-wet blending on light touch, sculpted highlights on firm press',
		load: 0.84,
		wetness: 0.44,
		persistence: 0.66,
		mix: 0.64,
		depletion: 0.36,
		body: 0.4,
		gloss: 0.24,
		opacity: 0.98,
		flow: 0.86,
		grainDepth: 0.06
	},
	impasto: {
		id: 'impasto',
		label: 'Thick Impasto',
		short: 'Thick',
		title:
			'Heavy-body buttery oil: thick sculpted 3D bristle ridges, crisp multi-color ribbons, dry-brush tail breakup',
		load: 0.9,
		wetness: 0.42,
		persistence: 0.78,
		mix: 0.64,
		depletion: 0.48,
		body: 0.74,
		gloss: 0.28,
		opacity: 1,
		flow: 0.94,
		grainDepth: 0.08
	},
	knife: {
		id: 'knife',
		label: 'Palette Knife',
		short: 'Knife',
		title:
			'Planar steel knife drag: long multi-color paint smears, crisp scraped planes, bold pushed edge beads',
		load: 0.34,
		wetness: 0.78,
		persistence: 0.86,
		mix: 0.3,
		depletion: 0.5,
		body: 0.52,
		gloss: 0.28,
		opacity: 1,
		flow: 0.94,
		grainDepth: 0.05
	}
}

export interface BrushImpastoSettings {
	enabled: boolean
	/** Thickness deposited per stroke (0..1). */
	depth: number
	/** Ridge edge crispness / bristle groove contrast (0..1). */
	ridgeSharpness: number
	/** Specular oil sheen gloss factor (0..1). */
	gloss: number
	/** Scrape/flatten existing impasto height instead of building up. */
	scrape: boolean
}

export type BrushWatercolorDepositionMode =
	'normal' | 'optical-glaze' | 'water-push' | 'water-wet' | 'pigment-lift'

export type BrushWatercolorFlowDriver = 'stroke-dir' | 'pen-tilt' | 'gravity' | 'hybrid'

export interface BrushWatercolorSettings {
	enabled: boolean
	/** How pigment interacts with dry/wet washes beneath: optical translucent glaze, normal, clear-water push, or blot lift. */
	depositionMode: BrushWatercolorDepositionMode
	/** Water load carried by the brush (0..1); drives capillary flow, dilution & wet diffusion injection. */
	waterAmount: number
	/** Capillary coffee-ring pigment concentration around puddle perimeters (0..1). */
	edgePooling: number
	/** Capillary meniscus rim width in pixels (2..32). */
	rimWidthPx: number
	/** Center wash depletion as pigment migrates outward to the meniscus (0..1). */
	interiorDepletion: number
	/** Extra pigment/water bead pooling at slowdowns, turns & stroke endings (0..1). */
	terminalBead: number
	/** One-sided directional bundling: pigment concentrates on pushed edge (0..1). */
	asymmetricPush: number
	/** Opposite/leading edge dilution & softening so one side stays airy (0..1). */
	oppositeLighten: number
	/** What drives directional pigment push: stroke tangent, pen tilt azimuth, canvas gravity, or hybrid. */
	flowDriver: BrushWatercolorFlowDriver
	/** Gravity/flow angle in degrees (default 90° = downward gravity). */
	gravityAngleDeg: number
	/** Gravity pull influence (0..1) in stroke pooling & live diffusion. */
	gravityStrength: number
	/** Heavy mineral pigment settling into cotton paper valleys (0..1). */
	granulation: number
	/** Organic paper-fiber warping of capillary edges (0..1). */
	paperWarp: number
	/** Optical Beer-Lambert translucent glaze richness (0..1). */
	glazeTransparency: number
	/** Tier-2 opt-in Live Wet-Paper Fluid Diffusion (0 = instant Tier-1 stroke physics, >0 = live wet-into-wet blooms). */
	liveDiffusion: number
	/** Capillary spreading speed during live wet diffusion (0..1). */
	bleedSpeed: number
	/** Smart Auto-Settle evaporation speed (0..1; 0.45 ≈ 2.5s natural settle). */
	dryingSpeed: number
	/** Backrun cauliflower bloom contrast where wet water pushes into damp pigment (0..1). */
	backrunBloom: number
	/** Use the shared Document Paper Substrate heightfield instead of isolated brush grain. */
	useDocumentPaper: boolean
}

export type PaperSubstrateId = 'cold-press' | 'rough' | 'hot-press' | 'washi' | 'off'

export interface DocumentPaperSubstrate {
	id: PaperSubstrateId
	/** Tile scale multiplier (0.4..2.5, default 1.0). */
	scale: number
	/** Surface tooth depth / valley contrast (0..1, default 0.72). */
	tooth: number
	/** Capillary absorbency affecting live wet spread (0..1, default 0.55). */
	absorbency: number
}

export const PAPER_SUBSTRATE_LIST: ReadonlyArray<{
	id: PaperSubstrateId
	label: string
	grainId: string
}> = [
	{ id: 'cold-press', label: 'Cold-Press 300gsm', grainId: 'paper-cold' },
	{ id: 'rough', label: 'Rough Torchon', grainId: 'paper-rough' },
	{ id: 'hot-press', label: 'Hot-Press Satin', grainId: 'paper-hot' },
	{ id: 'washi', label: 'Washi Rice Fiber', grainId: 'paper-washi' },
	{ id: 'off', label: 'Smooth (Off)', grainId: 'paper-cold' }
]

export const DEFAULT_DOCUMENT_PAPER_SUBSTRATE: DocumentPaperSubstrate = {
	id: 'cold-press',
	scale: 1,
	tooth: 0.72,
	absorbency: 0.55
}

export interface BrushStabilizationSettings {
	mode: BrushStabilizerMode
	/** Stabilization amount (0..1). */
	strength: number
	/** Lazy Mouse / String-Pull tether radius in canvas pixels (4..180). */
	lazyRadius: number
	/** Start taper distance in canvas pixels (0..400). */
	taperStartLength: number
	/** End taper distance in canvas pixels (0..400). */
	taperEndLength: number
	/** Minimum tip size multiplier at taper extremes (0..1). */
	taperMinSize: number
	/** Taper opacity along start/end fade (0..1). */
	taperOpacity: number
}

export interface BrushPreset {
	version: 1
	id: string
	name: string
	folder: BrushFolderId
	/** Optional custom display folder label for imported .abr packs. */
	folderLabel?: string
	tags?: string[]
	favorite?: boolean
	/** Built-in brushes cannot be deleted, only duplicated or temporarily tweaked. */
	builtIn?: boolean
	/** Optional single-key quick-switch hotkey (e.g. '1', '2', 'Shift+B'). */
	hotkey?: string
	/** Stroke ceiling alpha (0.01..1). */
	opacity: number
	/** Per-dab deposition alpha (0.01..1). */
	flow: number
	/** Continuous accumulation mode (airbrush / ink wash). */
	buildup: boolean
	/** Darkened pigment ring around wet stroke borders (CSP/PS Watercolor Edge). */
	wetEdges: number
	/** Smoothness anti-aliasing (0..1). */
	antiAlias: number
	/** Lightweight optical Kubelka-Munk blend toggle even on non-wet raster strokes. */
	spectralBlend: boolean
	tip: BrushTipSettings
	dual: BrushDualSettings
	grain: BrushGrainSettings
	colorDynamics: BrushColorDynamics
	wet: BrushWetSettings
	watercolor?: BrushWatercolorSettings
	impasto: BrushImpastoSettings
	stabilization: BrushStabilizationSettings
	dynamics: BrushDynamicsMatrix
	/** ISO timestamp for user/imported presets. */
	updatedAt?: string
	/** Source attribution when imported from Photoshop .abr. */
	sourceFormat?: 'builtin' | 'imagelab' | 'abr'
}

export interface BrushBitmapAsset {
	id: string
	name: string
	kind: 'tip' | 'grain'
	width: number
	height: number
	/** Single-channel alpha/height grayscale or RGBA image data URL (PNG). */
	dataUrl: string
	/** True when bitmap stores full RGBA color information. */
	isRgba?: boolean
}

export type StylusFeelPresetId = 'feather' | 'painterly' | 'firm' | 'linear' | 'custom'

export const STYLUS_CALIBRATION_VERSION = 2

export interface GlobalStylusCalibration {
	curve: BrushCurvePoint[]
	/** Minimum pen pressure before ink triggers (0..0.3). */
	deadZone: number
	/** Global tilt sensitivity multiplier (0.25..2.0). */
	tiltSensitivity: number
	/** Named Wacom feel preset for 1-click switching. */
	feelPreset?: StylusFeelPresetId
	/** Overall input pressure sensitivity gain (0.6..1.8, default 1.0). */
	pressureGain?: number
	/** Internal schema version so legacy untouched linear curves upgrade once to Painterly Balanced. */
	calibrationVersion?: number
}

export const STYLUS_FEEL_PRESETS: Record<
	Exclude<StylusFeelPresetId, 'custom'>,
	{ label: string; deadZone: number; pressureGain: number; curve: BrushCurvePoint[] }
> = {
	feather: {
		label: 'Feather Light',
		deadZone: 0.002,
		pressureGain: 1.15,
		curve: [
			{ x: 0, y: 0 },
			{ x: 0.14, y: 0.34 },
			{ x: 0.44, y: 0.86 },
			{ x: 1, y: 1 }
		]
	},
	painterly: {
		label: 'Painterly Balanced',
		deadZone: 0.004,
		pressureGain: 1,
		curve: [
			{ x: 0, y: 0 },
			{ x: 0.18, y: 0.3 },
			{ x: 0.55, y: 0.82 },
			{ x: 1, y: 1 }
		]
	},
	firm: {
		label: 'Firm Ink',
		deadZone: 0.012,
		pressureGain: 0.95,
		curve: [
			{ x: 0, y: 0 },
			{ x: 0.36, y: 0.26 },
			{ x: 0.76, y: 0.78 },
			{ x: 1, y: 1 }
		]
	},
	linear: {
		label: 'Linear 1:1',
		deadZone: 0.01,
		pressureGain: 1,
		curve: [
			{ x: 0, y: 0 },
			{ x: 0.5, y: 0.5 },
			{ x: 1, y: 1 }
		]
	}
}

export interface RawPointerSample {
	x: number
	y: number
	pressure: number
	tiltX: number
	tiltY: number
	/** Derived tilt altitude 0 (flat) .. 1 (perpendicular). */
	tilt: number
	/** Derived azimuth direction in radians (-PI..PI). */
	azimuth: number
	/** Stylus barrel rotation in radians (-PI..PI). */
	barrel: number
	/** Timestamp in milliseconds (`event.timeStamp` or `performance.now()`). */
	t: number
	pointerType: string
}

export interface InterpolatedDab {
	x: number
	y: number
	pressure: number
	tilt: number
	azimuth: number
	barrel: number
	direction: number
	velocity: number
	/** Normalized slow-down / hover dwell accumulation (0..1) for watercolor terminal bead pooling. */
	dwell?: number
	distance: number
	/** Position along total stroke estimate for taper evaluation. */
	startTaperFactor: number
	endTaperFactor: number
	/** Random seed 0..1 deterministic per dab index. */
	randSeed: number
	/** Sequential index within this stroke. */
	index: number
}

export interface VectorBrushNode {
	x: number
	y: number
	pressure: number
	tiltX: number
	tiltY: number
	barrel: number
	/** Per-node post-stroke width pinch multiplier (0.1..4.0, default 1.0). */
	widthScale: number
}

export interface VectorBrushStroke {
	id: string
	nodes: VectorBrushNode[]
	color: string
	bgColor?: string
	preset: BrushPreset
	erase?: boolean
	/** Monotonic stroke seed so scatter/multi-tip stays 100% deterministic on replay. */
	seed: number
	createdAt: number
}

export interface BrushFolderMeta {
	id: BrushFolderId
	label: string
	order: number
}

export const BRUSH_FOLDERS: readonly BrushFolderMeta[] = [
	{ id: 'inking', label: 'Inking', order: 0 },
	{ id: 'sketch-dry', label: 'Sketch & Dry', order: 1 },
	{ id: 'paint-oil', label: 'Paint & Oil', order: 2 },
	{ id: 'blend-wet', label: 'Blend & Wet', order: 3 },
	{ id: 'texture-fx', label: 'Texture & FX', order: 4 },
	{ id: 'imported', label: 'Imported .ABR', order: 5 },
	{ id: 'custom', label: 'Custom', order: 6 }
]

export const DEFAULT_LINEAR_CURVE: BrushCurvePoint[] = [
	{ x: 0, y: 0 },
	{ x: 1, y: 1 }
]

export const DEFAULT_GLOBAL_CALIBRATION: GlobalStylusCalibration = {
	curve: STYLUS_FEEL_PRESETS.painterly.curve.map((p) => ({ ...p })),
	deadZone: STYLUS_FEEL_PRESETS.painterly.deadZone,
	tiltSensitivity: 1,
	feelPreset: 'painterly',
	pressureGain: STYLUS_FEEL_PRESETS.painterly.pressureGain,
	calibrationVersion: STYLUS_CALIBRATION_VERSION
}

export const DEFAULT_BRUSH_WATERCOLOR: BrushWatercolorSettings = {
	enabled: false,
	depositionMode: 'optical-glaze',
	waterAmount: 0.65,
	edgePooling: 0.62,
	rimWidthPx: 14,
	interiorDepletion: 0.34,
	terminalBead: 0.58,
	asymmetricPush: 0.54,
	oppositeLighten: 0.42,
	flowDriver: 'hybrid',
	gravityAngleDeg: 90,
	gravityStrength: 0.28,
	granulation: 0.45,
	paperWarp: 0.55,
	glazeTransparency: 0.78,
	liveDiffusion: 0,
	bleedSpeed: 0.45,
	dryingSpeed: 0.45,
	backrunBloom: 0.52,
	useDocumentPaper: true
}

export const DEFAULT_BRUSH_DUAL: BrushDualSettings = {
	enabled: false,
	tipKind: 'charcoal',
	blendMode: 'multiply',
	sizeRatio: 0.85,
	spacing: 0.25,
	scatter: 0.35,
	count: 1,
	roundness: 1,
	angle: 0,
	flipX: false,
	flipY: false
}

export const DEFAULT_BRUSH_GRAIN: BrushGrainSettings = {
	enabled: false,
	grainId: 'paper-cold',
	mode: 'texturized',
	scale: 1,
	depth: 0.45,
	contrast: 0.1,
	brightness: 0,
	blendMode: 'multiply',
	invertForTransparency: false
}

export const DEFAULT_BRUSH_COLOR_DYNAMICS: BrushColorDynamics = {
	enabled: false,
	applyPerTip: true,
	fgBgJitter: 0,
	hueJitter: 0,
	saturationJitter: 0,
	luminanceJitter: 0,
	purity: 0
}

export const DEFAULT_BRUSH_WET: BrushWetSettings = {
	enabled: false,
	smudgeOnly: false,
	load: 0.65,
	wetness: 0.45,
	persistence: 0.6,
	mix: 0.5,
	sampleAllLayers: false,
	cleanBetweenStrokes: true,
	spectralPigment: true
}

export const DEFAULT_BRUSH_IMPASTO: BrushImpastoSettings = {
	enabled: false,
	depth: 0.55,
	ridgeSharpness: 0.65,
	gloss: 0.35,
	scrape: false
}

export const DEFAULT_BRUSH_STABILIZATION: BrushStabilizationSettings = {
	mode: 'weighted',
	strength: 0.2,
	lazyRadius: 28,
	taperStartLength: 0,
	taperEndLength: 0,
	taperMinSize: 0.12,
	taperOpacity: 0
}

export function cloneBrushPreset(preset: BrushPreset): BrushPreset {
	const cloneMatrix: BrushDynamicsMatrix = {}
	for (const [key, list] of Object.entries(preset.dynamics) as Array<
		[BrushOutputTarget, BrushSensorBinding[] | undefined]
	>) {
		if (!list) continue
		cloneMatrix[key] = list.map((b) => ({
			...b,
			curve: b.curve.map((p) => ({ x: p.x, y: p.y }))
		}))
	}
	return {
		...preset,
		tags: preset.tags ? [...preset.tags] : undefined,
		tip: {
			...preset.tip,
			tipIds: preset.tip.tipIds ? [...preset.tip.tipIds] : undefined
		},
		dual: { ...preset.dual },
		grain: { ...preset.grain },
		colorDynamics: { ...preset.colorDynamics },
		wet: { ...preset.wet },
		watercolor: { ...DEFAULT_BRUSH_WATERCOLOR, ...(preset.watercolor ?? {}) },
		impasto: { ...preset.impasto },
		stabilization: { ...preset.stabilization },
		dynamics: cloneMatrix
	}
}
