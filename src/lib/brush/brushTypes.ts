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
	| 'charcoal'
	| 'spray'
	| 'flat'
	| 'watercolor'
	| 'foliage'
	| 'bitmap'

export type BrushSensorId =
	| 'pressure'
	| 'tilt'
	| 'azimuth'
	| 'barrel'
	| 'direction'
	| 'velocity'
	| 'distance'
	| 'fade'
	| 'random-dab'
	| 'random-stroke'

export type BrushOutputTarget =
	| 'size'
	| 'opacity'
	| 'flow'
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

export type BrushDualBlendMode = 'multiply' | 'subtract' | 'linear-burn' | 'darken' | 'color-burn'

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
	/** Scatter perpendicular & parallel to stroke direction (0..4 × diameter). */
	scatterX: number
	scatterY: number
	/** Number of dabs stamped per spacing interval (1..12). */
	count: number
	flipX: boolean
	flipY: boolean
	/** Rotate tip continuously to follow stroke movement tangent. */
	followStroke: boolean
	/** Stretch tip image continuously along stroke spine (chains, hair, stitches). */
	ribbon: boolean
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
	/** Contrast adjustment (-1..1). */
	contrast: number
	/** Brightness bias (-1..1). */
	brightness: number
	blendMode: 'multiply' | 'subtract' | 'linear-burn' | 'height'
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
	/** How much foreground paint is loaded onto the virtual bristle tip (0..1). */
	load: number
	/** How readily existing canvas paint picks up and flows (0..1). */
	wetness: number
	/** How long picked-up color stays on the brush before depleting (0..1). */
	persistence: number
	/** Color mix balance between foreground and picked-up canvas color (0..1). */
	mix: number
	/** Sample flattened composite of all visible layers beneath when picking up paint. */
	sampleAllLayers: boolean
	/** Clean virtual bristle pickup buffer cleanly on each stroke start. */
	cleanBetweenStrokes: boolean
	/** Optical Kubelka-Munk spectral pigment mixing (Blue + Yellow -> vibrant Green). */
	spectralPigment: boolean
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

export interface GlobalStylusCalibration {
	curve: BrushCurvePoint[]
	/** Minimum pen pressure before ink triggers (0..0.3). */
	deadZone: number
	/** Global tilt sensitivity multiplier (0.25..2.0). */
	tiltSensitivity: number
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
	curve: [
		{ x: 0, y: 0 },
		{ x: 0.5, y: 0.5 },
		{ x: 1, y: 1 }
	],
	deadZone: 0.015,
	tiltSensitivity: 1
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
		impasto: { ...preset.impasto },
		stabilization: { ...preset.stabilization },
		dynamics: cloneMatrix
	}
}
