// 27 Curated Pro Workhorse Brush Presets (5 Folders)
// ----------------------------------------------------
// Description: Hand-tuned studio rotation inspired by the classics (CSP inking,
// SAI sketching, Photoshop round/rake/scatter, Procreate dry grain, Rebelle
// Kubelka-Munk wet oils & 3D Impasto). Every preset uses the canonical v1 schema.

import {
	type BrushPreset,
	DEFAULT_BRUSH_COLOR_DYNAMICS,
	DEFAULT_BRUSH_DUAL,
	DEFAULT_BRUSH_GRAIN,
	DEFAULT_BRUSH_IMPASTO,
	DEFAULT_BRUSH_STABILIZATION,
	DEFAULT_BRUSH_WATERCOLOR,
	DEFAULT_BRUSH_WET,
	DEFAULT_LINEAR_CURVE
} from './brushTypes'

function makeBase(
	partial: Pick<BrushPreset, 'id' | 'name' | 'folder' | 'tip'> &
		Partial<Omit<BrushPreset, 'id' | 'name' | 'folder' | 'tip' | 'version'>>
): BrushPreset {
	return {
		version: 1,
		builtIn: true,
		sourceFormat: 'builtin',
		opacity: partial.opacity ?? 1,
		flow: partial.flow ?? 1,
		buildup: partial.buildup ?? false,
		wetEdges: partial.wetEdges ?? 0,
		antiAlias: partial.antiAlias ?? 1,
		spectralBlend: partial.spectralBlend ?? false,
		dual: { ...DEFAULT_BRUSH_DUAL, ...(partial.dual ?? {}) },
		grain: { ...DEFAULT_BRUSH_GRAIN, ...(partial.grain ?? {}) },
		colorDynamics: { ...DEFAULT_BRUSH_COLOR_DYNAMICS, ...(partial.colorDynamics ?? {}) },
		wet: { ...DEFAULT_BRUSH_WET, ...(partial.wet ?? {}) },
		watercolor: { ...DEFAULT_BRUSH_WATERCOLOR, ...(partial.watercolor ?? {}) },
		impasto: { ...DEFAULT_BRUSH_IMPASTO, ...(partial.impasto ?? {}) },
		stabilization: { ...DEFAULT_BRUSH_STABILIZATION, ...(partial.stabilization ?? {}) },
		dynamics: partial.dynamics ?? {},
		...partial
	}
}

const P_CURVE_SNAPPY = [
	{ x: 0, y: 0.02 },
	{ x: 0.35, y: 0.25 },
	{ x: 0.72, y: 0.78 },
	{ x: 1, y: 1 }
]

const P_CURVE_SOFT = [
	{ x: 0, y: 0.05 },
	{ x: 0.45, y: 0.56 },
	{ x: 1, y: 1 }
]

const P_CURVE_PAINTERLY = [
	{ x: 0, y: 0.04 },
	{ x: 0.28, y: 0.44 },
	{ x: 0.65, y: 0.86 },
	{ x: 1, y: 1 }
]

const P_CURVE_WATERCOLOR_OPACITY = [
	{ x: 0, y: 0.14 },
	{ x: 0.26, y: 0.48 },
	{ x: 0.62, y: 0.9 },
	{ x: 1, y: 1 }
]

export const DEFAULT_BRUSH_PRESETS: readonly BrushPreset[] = [
	// --- INKING (3) ---
	makeBase({
		id: 'ink-gpen',
		name: 'G-Pen Inker',
		folder: 'inking',
		favorite: true,
		hotkey: '1',
		tags: ['ink', 'lineart', 'comic'],
		tip: {
			kind: 'round',
			size: 10,
			hardness: 0.96,
			roundness: 1,
			angle: 0,
			spacing: 0.06,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: false,
			ribbon: false
		},
		stabilization: {
			mode: 'lazy-mouse',
			strength: 0.42,
			lazyRadius: 18,
			taperStartLength: 18,
			taperEndLength: 26,
			taperMinSize: 0.08,
			taperOpacity: 0.12
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.92, curve: P_CURVE_SNAPPY }]
		}
	}),
	makeBase({
		id: 'ink-calligraphy',
		name: 'Calligraphy Nib',
		folder: 'inking',
		tags: ['ink', 'flat', 'lettering'],
		tip: {
			kind: 'calligraphy',
			size: 26,
			hardness: 0.94,
			roundness: 0.42,
			angle: -35,
			spacing: 0.06,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: false,
			ribbon: false
		},
		stabilization: {
			mode: 'velocity-adaptive',
			strength: 0.5,
			lazyRadius: 24,
			taperStartLength: 14,
			taperEndLength: 22,
			taperMinSize: 0.2,
			taperOpacity: 0
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.65, curve: P_CURVE_SNAPPY }],
			angle: [{ sensor: 'tilt', amount: 0.35, curve: [...DEFAULT_LINEAR_CURVE] }]
		}
	}),
	makeBase({
		id: 'ink-fineliner',
		name: 'Technical Fineliner',
		folder: 'inking',
		tags: ['ink', 'architectural', 'mono'],
		tip: {
			kind: 'round',
			size: 5,
			hardness: 0.98,
			roundness: 1,
			angle: 0,
			spacing: 0.08,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: false,
			ribbon: false
		},
		stabilization: {
			mode: 'weighted',
			strength: 0.58,
			lazyRadius: 28,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 1,
			taperOpacity: 0
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.16, curve: P_CURVE_SOFT }]
		}
	}),

	// --- SKETCH & DRY (3) ---
	makeBase({
		id: 'sketch-hb',
		name: 'HB Graphite Pencil',
		folder: 'sketch-dry',
		favorite: true,
		hotkey: '2',
		opacity: 0.96,
		flow: 0.9,
		tags: ['sketch', 'pencil', 'dry'],
		tip: {
			kind: 'charcoal',
			size: 10,
			hardness: 0.78,
			roundness: 0.88,
			angle: 0,
			spacing: 0.06,
			scatterX: 0.02,
			scatterY: 0.02,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: false,
			ribbon: false
		},
		grain: {
			enabled: true,
			grainId: 'paper-cold',
			mode: 'texturized',
			scale: 0.7,
			depth: 0.52,
			contrast: 0.3,
			brightness: 0,
			blendMode: 'multiply',
			invertForTransparency: true
		},
		stabilization: {
			mode: 'velocity-adaptive',
			strength: 0.22,
			lazyRadius: 20,
			taperStartLength: 6,
			taperEndLength: 10,
			taperMinSize: 0.25,
			taperOpacity: 0.2
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.52, curve: P_CURVE_PAINTERLY }],
			flow: [{ sensor: 'pressure', amount: 0.78, curve: P_CURVE_PAINTERLY }],
			roundness: [{ sensor: 'tilt', amount: 0.42, invert: true, curve: [...DEFAULT_LINEAR_CURVE] }],
			'grain-depth': [
				{ sensor: 'pressure', amount: 0.36, invert: true, curve: [...DEFAULT_LINEAR_CURVE] }
			]
		}
	}),
	makeBase({
		id: 'sketch-charcoal',
		name: 'Vine Charcoal',
		folder: 'sketch-dry',
		favorite: true,
		opacity: 0.96,
		flow: 0.88,
		tags: ['charcoal', 'dry', 'grain'],
		tip: {
			kind: 'charcoal',
			size: 32,
			hardness: 0.62,
			roundness: 0.82,
			angle: 18,
			spacing: 0.07,
			scatterX: 0.06,
			scatterY: 0.04,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: false,
			ribbon: false
		},
		dual: {
			enabled: false,
			tipKind: 'charcoal',
			blendMode: 'multiply',
			sizeRatio: 0.92,
			spacing: 0.24,
			scatter: 0.28,
			count: 1,
			roundness: 0.8,
			angle: 45,
			flipX: true,
			flipY: false
		},
		grain: {
			enabled: true,
			grainId: 'charcoal-tooth',
			mode: 'texturized',
			scale: 0.85,
			depth: 0.44,
			contrast: 0.35,
			brightness: 0,
			blendMode: 'height',
			invertForTransparency: true
		},
		stabilization: {
			mode: 'weighted',
			strength: 0.12,
			lazyRadius: 20,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.2,
			taperOpacity: 0
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.55, curve: P_CURVE_SOFT }],
			flow: [{ sensor: 'pressure', amount: 0.8, curve: P_CURVE_SOFT }],
			angle: [{ sensor: 'random-dab', amount: 0.2, curve: [...DEFAULT_LINEAR_CURVE] }]
		}
	}),
	makeBase({
		id: 'sketch-pastel',
		name: 'Oily Chalk Pastel',
		folder: 'sketch-dry',
		favorite: true,
		opacity: 0.98,
		flow: 0.82,
		spectralBlend: true,
		tags: ['pastel', 'oil-pastel', 'chalk', 'oily', 'waxy', 'textured'],
		tip: {
			kind: 'pastel',
			size: 46,
			hardness: 0.88,
			roundness: 0.78,
			angle: 12,
			spacing: 0.085,
			scatterX: 0.015,
			scatterY: 0.015,
			count: 1,
			flipX: false,
			flipY: false,
			flipXJitter: true,
			flipYJitter: true,
			followStroke: true,
			ribbon: false,
			noise: true,
			tiltScale: 1.85
		},
		grain: {
			enabled: true,
			grainId: 'pastel-grit',
			mode: 'texturized',
			scale: 0.85,
			depth: 0.94,
			minimumDepth: 0.42,
			contrast: 0.56,
			brightness: -0.06,
			blendMode: 'height',
			invertForTransparency: false
		},
		colorDynamics: {
			enabled: true,
			applyPerTip: true,
			fgBgJitter: 0,
			hueJitter: 0.004,
			saturationJitter: 0.03,
			luminanceJitter: 0.035,
			purity: 0
		},
		wet: {
			enabled: true,
			load: 0.76,
			wetness: 0.46,
			persistence: 0.52,
			mix: 0.54,
			sampleAllLayers: false,
			cleanBetweenStrokes: true,
			spectralPigment: true
		},
		impasto: {
			enabled: true,
			depth: 0.16,
			ridgeSharpness: 0.1,
			gloss: 0.12,
			scrape: false
		},
		stabilization: {
			mode: 'weighted',
			strength: 0.1,
			lazyRadius: 18,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.3,
			taperOpacity: 0
		},
		dynamics: {
			size: [
				{ sensor: 'pressure', amount: 0.36, curve: P_CURVE_PAINTERLY },
				{
					sensor: 'tilt',
					amount: 1,
					mode: 'tilt-scale',
					tiltScale: 1.85,
					curve: [...DEFAULT_LINEAR_CURVE]
				}
			],
			flow: [{ sensor: 'pressure', amount: 0.78, curve: P_CURVE_PAINTERLY }],
			opacity: [{ sensor: 'pressure', amount: 0.28, curve: P_CURVE_PAINTERLY }],
			'grain-depth': [{ sensor: 'pressure', amount: 0.4, invert: true, curve: P_CURVE_PAINTERLY }],
			angle: [{ sensor: 'random-dab', amount: 0.035, curve: [...DEFAULT_LINEAR_CURVE] }]
		}
	}),

	// --- PAINT & OIL (4) ---
	makeBase({
		id: 'paint-hard-round',
		name: 'Hard Round Painter',
		folder: 'paint-oil',
		favorite: true,
		hotkey: '3',
		opacity: 1,
		flow: 0.62,
		spectralBlend: true,
		tags: ['concept', 'blocking', 'workhorse'],
		tip: {
			kind: 'round',
			size: 42,
			hardness: 0.86,
			roundness: 1,
			angle: 0,
			spacing: 0.09,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: false,
			ribbon: false
		},
		stabilization: {
			mode: 'weighted',
			strength: 0.14,
			lazyRadius: 24,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.15,
			taperOpacity: 0
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.72, curve: P_CURVE_SOFT }],
			flow: [{ sensor: 'pressure', amount: 0.82, curve: P_CURVE_SOFT }]
		}
	}),
	makeBase({
		id: 'paint-soft-air',
		name: 'Soft Round Airbrush',
		folder: 'paint-oil',
		favorite: true,
		opacity: 0.9,
		flow: 0.18,
		buildup: true,
		tags: ['soft', 'airbrush', 'glaze'],
		tip: {
			kind: 'round',
			size: 120,
			hardness: 0.04,
			roundness: 1,
			angle: 0,
			spacing: 0.08,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: false,
			ribbon: false
		},
		stabilization: {
			mode: 'weighted',
			strength: 0.18,
			lazyRadius: 24,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.2,
			taperOpacity: 0
		},
		dynamics: {
			flow: [{ sensor: 'pressure', amount: 0.88, curve: P_CURVE_SOFT }]
		}
	}),
	makeBase({
		id: 'paint-alla-prima',
		name: 'Alla Prima Filbert',
		folder: 'paint-oil',
		favorite: true,
		hotkey: '4',
		opacity: 0.98,
		flow: 0.84,
		spectralBlend: true,
		tags: ['oil', 'alla-prima', 'filbert', 'painterly', 'impasto', 'blend'],
		tip: {
			kind: 'oil-filbert',
			size: 50,
			hardness: 0.78,
			roundness: 0.92,
			angle: 0,
			spacing: 0.055,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: true,
			ribbon: false
		},
		grain: {
			enabled: true,
			grainId: 'canvas-weave',
			mode: 'texturized',
			scale: 0.9,
			depth: 0.06,
			contrast: 0.22,
			brightness: 0,
			blendMode: 'linear-height',
			invertForTransparency: false
		},
		wet: {
			enabled: true,
			smudgeOnly: false,
			load: 0.84,
			wetness: 0.44,
			persistence: 0.66,
			mix: 0.64,
			sampleAllLayers: false,
			cleanBetweenStrokes: true,
			spectralPigment: true,
			multiBristle: true,
			ribbonStrength: 0.82,
			depletion: 0.34
		},
		impasto: {
			enabled: true,
			depth: 0.4,
			ridgeSharpness: 0.42,
			gloss: 0.24,
			scrape: false
		},
		stabilization: {
			mode: 'weighted',
			strength: 0.08,
			lazyRadius: 20,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.25,
			taperOpacity: 0
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.46, curve: P_CURVE_PAINTERLY }],
			flow: [{ sensor: 'pressure', amount: 0.76, curve: P_CURVE_PAINTERLY }],
			impasto: [{ sensor: 'pressure', amount: 0.88, curve: P_CURVE_PAINTERLY }],
			'grain-depth': [{ sensor: 'pressure', amount: 0.42, invert: true, curve: P_CURVE_PAINTERLY }]
		}
	}),
	makeBase({
		id: 'paint-oil-glaze',
		name: 'Thin Oil Glaze',
		folder: 'paint-oil',
		opacity: 0.76,
		flow: 0.54,
		spectralBlend: true,
		tags: ['oil', 'glaze', 'lean', 'wash', 'thin', 'shadow'],
		tip: {
			kind: 'oil-filbert',
			size: 76,
			hardness: 0.46,
			roundness: 0.94,
			angle: 0,
			spacing: 0.055,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: true,
			ribbon: false
		},
		grain: {
			enabled: true,
			grainId: 'canvas-weave',
			mode: 'texturized',
			scale: 0.95,
			depth: 0.04,
			contrast: 0.16,
			brightness: 0.04,
			blendMode: 'linear-height',
			invertForTransparency: false
		},
		wet: {
			enabled: true,
			smudgeOnly: false,
			load: 0.72,
			wetness: 0.66,
			persistence: 0.58,
			mix: 0.42,
			sampleAllLayers: false,
			cleanBetweenStrokes: true,
			spectralPigment: true,
			multiBristle: true,
			ribbonStrength: 0.6,
			depletion: 0.2
		},
		impasto: {
			enabled: false,
			depth: 0,
			ridgeSharpness: 0.4,
			gloss: 0.14,
			scrape: false
		},
		stabilization: {
			mode: 'weighted',
			strength: 0.12,
			lazyRadius: 22,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.3,
			taperOpacity: 0
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.38, curve: P_CURVE_PAINTERLY }],
			flow: [{ sensor: 'pressure', amount: 0.84, curve: P_CURVE_PAINTERLY }],
			opacity: [{ sensor: 'pressure', amount: 0.48, curve: P_CURVE_PAINTERLY }]
		}
	}),
	makeBase({
		id: 'paint-flat-oil',
		name: 'Loaded Hog Flat',
		folder: 'paint-oil',
		favorite: true,
		opacity: 1,
		flow: 0.94,
		spectralBlend: true,
		tags: ['oil', 'impasto', 'hog', 'flat', 'thick', '3d', 'pigment'],
		tip: {
			kind: 'oil-hog',
			size: 58,
			hardness: 0.86,
			roundness: 0.94,
			angle: 0,
			spacing: 0.055,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: true,
			ribbon: false
		},
		grain: {
			enabled: true,
			grainId: 'canvas-weave',
			mode: 'texturized',
			scale: 0.92,
			depth: 0.08,
			contrast: 0.26,
			brightness: 0,
			blendMode: 'linear-height',
			invertForTransparency: false
		},
		wet: {
			enabled: true,
			smudgeOnly: false,
			load: 0.9,
			wetness: 0.42,
			persistence: 0.78,
			mix: 0.64,
			sampleAllLayers: false,
			cleanBetweenStrokes: true,
			spectralPigment: true,
			multiBristle: true,
			ribbonStrength: 0.94,
			depletion: 0.48
		},
		impasto: {
			enabled: true,
			depth: 0.74,
			ridgeSharpness: 0.72,
			gloss: 0.28,
			scrape: false
		},
		stabilization: {
			mode: 'off',
			strength: 0,
			lazyRadius: 24,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.25,
			taperOpacity: 0
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.36, curve: P_CURVE_PAINTERLY }],
			impasto: [{ sensor: 'pressure', amount: 0.86, curve: P_CURVE_PAINTERLY }],
			'grain-depth': [{ sensor: 'pressure', amount: 0.38, invert: true, curve: P_CURVE_PAINTERLY }]
		}
	}),
	makeBase({
		id: 'paint-rake-bristle',
		name: 'Dry Scumble Rake',
		folder: 'paint-oil',
		opacity: 0.96,
		flow: 0.9,
		spectralBlend: true,
		tags: ['oil', 'bristle', 'rake', 'scumble', 'dry-brush', 'impasto'],
		tip: {
			kind: 'rake',
			size: 58,
			hardness: 0.88,
			roundness: 0.92,
			angle: 0,
			spacing: 0.06,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: true,
			ribbon: false
		},
		grain: {
			enabled: true,
			grainId: 'canvas-weave',
			mode: 'texturized',
			scale: 1.0,
			depth: 0.34,
			contrast: 0.34,
			brightness: 0,
			blendMode: 'height',
			invertForTransparency: false
		},
		wet: {
			enabled: true,
			smudgeOnly: false,
			load: 0.8,
			wetness: 0.1,
			persistence: 0.72,
			mix: 0.86,
			sampleAllLayers: false,
			cleanBetweenStrokes: true,
			spectralPigment: true,
			multiBristle: true,
			ribbonStrength: 0.9,
			depletion: 0.54
		},
		impasto: {
			enabled: true,
			depth: 0.46,
			ridgeSharpness: 0.88,
			gloss: 0.24,
			scrape: false
		},
		stabilization: {
			mode: 'weighted',
			strength: 0.08,
			lazyRadius: 20,
			taperStartLength: 0,
			taperEndLength: 14,
			taperMinSize: 0.35,
			taperOpacity: 0.2
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.38, curve: P_CURVE_PAINTERLY }],
			flow: [{ sensor: 'pressure', amount: 0.7, curve: P_CURVE_PAINTERLY }],
			'grain-depth': [{ sensor: 'pressure', amount: 0.42, curve: P_CURVE_PAINTERLY, invert: true }]
		}
	}),

	// --- BLEND & WET (8) ---
	makeBase({
		id: 'blend-oil-smudge',
		name: 'Soft Fan Blender',
		folder: 'blend-wet',
		favorite: true,
		hotkey: '5',
		opacity: 1,
		flow: 0.72,
		spectralBlend: true,
		tags: ['smudge', 'blend', 'fan', 'oil', 'wet'],
		tip: {
			kind: 'bristle',
			size: 66,
			hardness: 0.48,
			roundness: 0.92,
			angle: 0,
			spacing: 0.075,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: true,
			ribbon: false
		},
		wet: {
			enabled: true,
			smudgeOnly: true,
			load: 0,
			wetness: 0.78,
			persistence: 0.82,
			mix: 0.28,
			sampleAllLayers: true,
			cleanBetweenStrokes: true,
			spectralPigment: true,
			multiBristle: true,
			ribbonStrength: 0.9,
			depletion: 0
		},
		stabilization: {
			mode: 'weighted',
			strength: 0.16,
			lazyRadius: 22,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.22,
			taperOpacity: 0
		},
		dynamics: {
			flow: [{ sensor: 'pressure', amount: 0.72, curve: P_CURVE_PAINTERLY }],
			size: [{ sensor: 'pressure', amount: 0.4, curve: P_CURVE_PAINTERLY }]
		}
	}),
	makeBase({
		id: 'blend-watercolor',
		name: 'Watercolor Pooling Wash',
		folder: 'blend-wet',
		favorite: true,
		hotkey: '6',
		opacity: 0.74,
		flow: 0.48,
		wetEdges: 0.68,
		spectralBlend: true,
		tags: ['watercolor', 'pooling', 'wet', 'glaze', 'capillary'],
		tip: {
			kind: 'watercolor',
			size: 74,
			hardness: 0.26,
			roundness: 0.92,
			angle: 0,
			spacing: 0.07,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: false,
			ribbon: false
		},
		grain: {
			enabled: true,
			grainId: 'paper-cold',
			mode: 'texturized',
			scale: 1.05,
			depth: 0.2,
			contrast: 0.14,
			brightness: 0,
			blendMode: 'multiply',
			invertForTransparency: false
		},
		wet: {
			enabled: true,
			smudgeOnly: false,
			load: 0.86,
			wetness: 0.24,
			persistence: 0.4,
			mix: 0.6,
			sampleAllLayers: false,
			cleanBetweenStrokes: true,
			spectralPigment: true
		},
		watercolor: {
			enabled: true,
			depositionMode: 'optical-glaze',
			waterAmount: 0.74,
			edgePooling: 0.76,
			rimWidthPx: 14,
			interiorDepletion: 0.44,
			terminalBead: 0.8,
			asymmetricPush: 0.74,
			oppositeLighten: 0.56,
			flowDriver: 'hybrid',
			gravityAngleDeg: 90,
			gravityStrength: 0.26,
			granulation: 0.46,
			paperWarp: 0.58,
			glazeTransparency: 0.84,
			liveDiffusion: 0,
			bleedSpeed: 0.36,
			dryingSpeed: 0.5,
			backrunBloom: 0.52,
			useDocumentPaper: true
		},
		stabilization: {
			mode: 'velocity-adaptive',
			strength: 0.18,
			lazyRadius: 20,
			taperStartLength: 8,
			taperEndLength: 12,
			taperMinSize: 0.28,
			taperOpacity: 0.12
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.62, curve: P_CURVE_PAINTERLY }],
			opacity: [{ sensor: 'pressure', amount: 0.8, curve: P_CURVE_WATERCOLOR_OPACITY }],
			angle: [{ sensor: 'random-dab', amount: 0.18, curve: [...DEFAULT_LINEAR_CURVE] }],
			water: [
				{ sensor: 'pressure', amount: 0.44, curve: P_CURVE_PAINTERLY },
				{ sensor: 'dwell', amount: 0.36, curve: [...DEFAULT_LINEAR_CURVE] }
			],
			'edge-pool': [{ sensor: 'dwell', amount: 0.46, curve: [...DEFAULT_LINEAR_CURVE] }]
		}
	}),
	makeBase({
		id: 'wc-soft-blush',
		name: 'Soft Wet Blush',
		folder: 'blend-wet',
		favorite: true,
		opacity: 0.52,
		flow: 0.36,
		wetEdges: 0.46,
		spectralBlend: true,
		tags: ['watercolor', 'blush', 'soft', 'wet-on-wet', 'sky', 'portrait'],
		tip: {
			kind: 'watercolor',
			size: 116,
			hardness: 0.14,
			roundness: 0.96,
			angle: 0,
			spacing: 0.075,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: false,
			ribbon: false
		},
		grain: {
			enabled: true,
			grainId: 'paper-cold',
			mode: 'texturized',
			scale: 1,
			depth: 0.14,
			contrast: 0.08,
			brightness: 0,
			blendMode: 'multiply',
			invertForTransparency: false
		},
		wet: {
			enabled: true,
			smudgeOnly: false,
			load: 0.88,
			wetness: 0.22,
			persistence: 0.35,
			mix: 0.62,
			sampleAllLayers: false,
			cleanBetweenStrokes: true,
			spectralPigment: true
		},
		watercolor: {
			enabled: true,
			depositionMode: 'optical-glaze',
			waterAmount: 0.82,
			edgePooling: 0.56,
			rimWidthPx: 16,
			interiorDepletion: 0.24,
			terminalBead: 0.44,
			asymmetricPush: 0.44,
			oppositeLighten: 0.5,
			flowDriver: 'hybrid',
			gravityAngleDeg: 90,
			gravityStrength: 0.16,
			granulation: 0.24,
			paperWarp: 0.46,
			glazeTransparency: 0.9,
			liveDiffusion: 0.44,
			bleedSpeed: 0.36,
			dryingSpeed: 0.48,
			backrunBloom: 0.36,
			useDocumentPaper: true
		},
		stabilization: {
			mode: 'velocity-adaptive',
			strength: 0.2,
			lazyRadius: 20,
			taperStartLength: 10,
			taperEndLength: 14,
			taperMinSize: 0.32,
			taperOpacity: 0.18
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.52, curve: P_CURVE_PAINTERLY }],
			opacity: [{ sensor: 'pressure', amount: 0.84, curve: P_CURVE_WATERCOLOR_OPACITY }],
			angle: [{ sensor: 'random-dab', amount: 0.22, curve: [...DEFAULT_LINEAR_CURVE] }]
		}
	}),
	makeBase({
		id: 'wc-fluffy-cloud',
		name: 'Fluffy Cloud Wash',
		folder: 'blend-wet',
		favorite: true,
		opacity: 0.56,
		flow: 0.34,
		wetEdges: 0.38,
		spectralBlend: true,
		tags: ['watercolor', 'fluffy', 'cloud', 'bloom', 'wet-on-wet', 'sky', 'mist'],
		tip: {
			kind: 'watercolor-cloud',
			size: 142,
			hardness: 0.08,
			roundness: 0.84,
			angle: 0,
			spacing: 0.1,
			scatterX: 0.12,
			scatterY: 0.1,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: false,
			ribbon: false
		},
		dual: {
			enabled: true,
			tipKind: 'watercolor-cloud',
			blendMode: 'multiply',
			sizeRatio: 1.45,
			spacing: 0.22,
			scatter: 0.22,
			count: 1,
			roundness: 0.88,
			angle: 42,
			flipX: false,
			flipY: false
		},
		grain: {
			enabled: true,
			grainId: 'paper-cold',
			mode: 'texturized',
			scale: 1.15,
			depth: 0.22,
			contrast: 0.14,
			brightness: 0,
			blendMode: 'multiply',
			invertForTransparency: false
		},
		wet: {
			enabled: true,
			smudgeOnly: false,
			load: 0.86,
			wetness: 0.26,
			persistence: 0.38,
			mix: 0.58,
			sampleAllLayers: false,
			cleanBetweenStrokes: true,
			spectralPigment: true
		},
		watercolor: {
			enabled: true,
			depositionMode: 'optical-glaze',
			waterAmount: 0.88,
			edgePooling: 0.44,
			rimWidthPx: 18,
			interiorDepletion: 0.28,
			terminalBead: 0.46,
			asymmetricPush: 0.46,
			oppositeLighten: 0.56,
			flowDriver: 'hybrid',
			gravityAngleDeg: 90,
			gravityStrength: 0.18,
			granulation: 0.3,
			paperWarp: 0.6,
			glazeTransparency: 0.9,
			liveDiffusion: 0.58,
			bleedSpeed: 0.52,
			dryingSpeed: 0.42,
			backrunBloom: 0.46,
			useDocumentPaper: true
		},
		stabilization: {
			mode: 'velocity-adaptive',
			strength: 0.18,
			lazyRadius: 20,
			taperStartLength: 12,
			taperEndLength: 16,
			taperMinSize: 0.34,
			taperOpacity: 0.2
		},
		dynamics: {
			size: [
				{ sensor: 'pressure', amount: 0.56, curve: P_CURVE_PAINTERLY },
				{ sensor: 'random-dab', amount: 0.2, curve: [...DEFAULT_LINEAR_CURVE] }
			],
			opacity: [{ sensor: 'pressure', amount: 0.86, curve: P_CURVE_WATERCOLOR_OPACITY }],
			angle: [{ sensor: 'random-dab', amount: 1, curve: [...DEFAULT_LINEAR_CURVE] }],
			scatter: [{ sensor: 'pressure', amount: 0.3, invert: true, curve: [...DEFAULT_LINEAR_CURVE] }]
		}
	}),
	makeBase({
		id: 'wc-granulating',
		name: 'Granulating Cold-Press',
		folder: 'blend-wet',
		opacity: 0.78,
		flow: 0.5,
		wetEdges: 0.7,
		spectralBlend: true,
		tags: ['watercolor', 'granulation', 'cold-press', 'mineral', 'paper'],
		tip: {
			kind: 'watercolor',
			size: 82,
			hardness: 0.3,
			roundness: 0.88,
			angle: 12,
			spacing: 0.075,
			scatterX: 0.02,
			scatterY: 0.02,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: false,
			ribbon: false
		},
		grain: {
			enabled: true,
			grainId: 'paper-rough',
			mode: 'texturized',
			scale: 1,
			depth: 0.28,
			contrast: 0.2,
			brightness: 0,
			blendMode: 'multiply',
			invertForTransparency: false
		},
		wet: {
			enabled: true,
			smudgeOnly: false,
			load: 0.84,
			wetness: 0.22,
			persistence: 0.42,
			mix: 0.62,
			sampleAllLayers: false,
			cleanBetweenStrokes: true,
			spectralPigment: true
		},
		watercolor: {
			enabled: true,
			depositionMode: 'optical-glaze',
			waterAmount: 0.72,
			edgePooling: 0.76,
			rimWidthPx: 14,
			interiorDepletion: 0.44,
			terminalBead: 0.74,
			asymmetricPush: 0.66,
			oppositeLighten: 0.5,
			flowDriver: 'hybrid',
			gravityAngleDeg: 90,
			gravityStrength: 0.32,
			granulation: 0.86,
			paperWarp: 0.68,
			glazeTransparency: 0.82,
			liveDiffusion: 0,
			bleedSpeed: 0.36,
			dryingSpeed: 0.52,
			backrunBloom: 0.58,
			useDocumentPaper: true
		},
		stabilization: {
			mode: 'velocity-adaptive',
			strength: 0.16,
			lazyRadius: 18,
			taperStartLength: 0,
			taperEndLength: 8,
			taperMinSize: 0.32,
			taperOpacity: 0.08
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.54, curve: P_CURVE_PAINTERLY }],
			opacity: [{ sensor: 'pressure', amount: 0.76, curve: P_CURVE_WATERCOLOR_OPACITY }],
			angle: [{ sensor: 'random-dab', amount: 0.2, curve: [...DEFAULT_LINEAR_CURVE] }],
			granulation: [
				{ sensor: 'pressure', amount: 0.38, invert: true, curve: [...DEFAULT_LINEAR_CURVE] }
			]
		}
	}),
	makeBase({
		id: 'wc-water-brush',
		name: 'Water Brush',
		folder: 'blend-wet',
		favorite: true,
		opacity: 0.92,
		flow: 0.68,
		wetEdges: 0.25,
		spectralBlend: false,
		tags: ['watercolor', 'water', 'pre-wet', 'wet-in-wet', 'diffuse', 'clean'],
		tip: {
			kind: 'watercolor',
			size: 112,
			hardness: 0.18,
			roundness: 0.96,
			angle: 0,
			spacing: 0.065,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: false,
			ribbon: false
		},
		watercolor: {
			enabled: true,
			depositionMode: 'water-wet',
			waterAmount: 0.95,
			edgePooling: 0.48,
			rimWidthPx: 14,
			interiorDepletion: 0.18,
			terminalBead: 0.35,
			asymmetricPush: 0.36,
			oppositeLighten: 0.42,
			flowDriver: 'hybrid',
			gravityAngleDeg: 90,
			gravityStrength: 0.14,
			granulation: 0.34,
			paperWarp: 0.54,
			glazeTransparency: 0.88,
			liveDiffusion: 0.92,
			bleedSpeed: 0.64,
			dryingSpeed: 0.06,
			backrunBloom: 0.24,
			useDocumentPaper: true
		},
		stabilization: {
			mode: 'velocity-adaptive',
			strength: 0.18,
			lazyRadius: 20,
			taperStartLength: 8,
			taperEndLength: 10,
			taperMinSize: 0.32,
			taperOpacity: 0.08
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.64, curve: P_CURVE_PAINTERLY }],
			water: [{ sensor: 'pressure', amount: 0.65, curve: P_CURVE_PAINTERLY }]
		}
	}),
	makeBase({
		id: 'wc-water-bloomer',
		name: 'Clear-Water Bloomer',
		folder: 'blend-wet',
		favorite: true,
		opacity: 0.88,
		flow: 0.56,
		wetEdges: 0.62,
		spectralBlend: false,
		tags: ['watercolor', 'water', 'bloom', 'backrun', 'blender'],
		tip: {
			kind: 'watercolor',
			size: 78,
			hardness: 0.24,
			roundness: 0.96,
			angle: 0,
			spacing: 0.08,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: false,
			ribbon: false
		},
		watercolor: {
			enabled: true,
			depositionMode: 'water-push',
			waterAmount: 0.96,
			edgePooling: 0.84,
			rimWidthPx: 18,
			interiorDepletion: 0.58,
			terminalBead: 0.65,
			asymmetricPush: 0.62,
			oppositeLighten: 0.45,
			flowDriver: 'stroke-dir',
			gravityAngleDeg: 90,
			gravityStrength: 0.22,
			granulation: 0.44,
			paperWarp: 0.72,
			glazeTransparency: 0.85,
			liveDiffusion: 0.74,
			bleedSpeed: 0.76,
			dryingSpeed: 0.42,
			backrunBloom: 0.88,
			useDocumentPaper: true
		},
		stabilization: {
			mode: 'velocity-adaptive',
			strength: 0.16,
			lazyRadius: 18,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.3,
			taperOpacity: 0
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.62, curve: P_CURVE_PAINTERLY }],
			opacity: [{ sensor: 'pressure', amount: 0.78, curve: P_CURVE_PAINTERLY }],
			water: [{ sensor: 'pressure', amount: 0.7, curve: P_CURVE_PAINTERLY }]
		}
	}),
	makeBase({
		id: 'wc-detail-liner',
		name: 'Sable Wet Liner',
		folder: 'blend-wet',
		opacity: 0.84,
		flow: 0.72,
		wetEdges: 0.52,
		spectralBlend: true,
		tags: ['watercolor', 'sable', 'detail', 'liner', 'ink-wash'],
		tip: {
			kind: 'watercolor-sable',
			size: 22,
			hardness: 0.74,
			roundness: 0.82,
			angle: 0,
			spacing: 0.045,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: true,
			ribbon: false
		},
		watercolor: {
			enabled: true,
			depositionMode: 'optical-glaze',
			waterAmount: 0.52,
			edgePooling: 0.64,
			rimWidthPx: 5,
			interiorDepletion: 0.26,
			terminalBead: 0.72,
			asymmetricPush: 0.58,
			oppositeLighten: 0.44,
			flowDriver: 'stroke-dir',
			gravityAngleDeg: 90,
			gravityStrength: 0.12,
			granulation: 0.24,
			paperWarp: 0.28,
			glazeTransparency: 0.76,
			liveDiffusion: 0,
			bleedSpeed: 0.24,
			dryingSpeed: 0.65,
			backrunBloom: 0.3,
			useDocumentPaper: true
		},
		stabilization: {
			mode: 'velocity-adaptive',
			strength: 0.32,
			lazyRadius: 18,
			taperStartLength: 8,
			taperEndLength: 14,
			taperMinSize: 0.12,
			taperOpacity: 0.12
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.84, curve: P_CURVE_PAINTERLY }],
			opacity: [{ sensor: 'pressure', amount: 0.72, curve: P_CURVE_WATERCOLOR_OPACITY }]
		}
	}),
	makeBase({
		id: 'blend-palette-knife',
		name: 'Expressive Palette Knife',
		folder: 'blend-wet',
		favorite: true,
		opacity: 1,
		flow: 0.92,
		spectralBlend: true,
		tags: ['knife', 'oil', 'scrape', 'smear', 'impasto', 'ribbon'],
		tip: {
			kind: 'oil-knife',
			size: 68,
			hardness: 0.95,
			roundness: 0.9,
			angle: 0,
			spacing: 0.045,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: true,
			ribbon: false
		},
		grain: {
			enabled: true,
			grainId: 'canvas-weave',
			mode: 'texturized',
			scale: 0.95,
			depth: 0.05,
			contrast: 0.22,
			brightness: 0,
			blendMode: 'linear-height',
			invertForTransparency: false
		},
		wet: {
			enabled: true,
			smudgeOnly: false,
			load: 0.34,
			wetness: 0.78,
			persistence: 0.86,
			mix: 0.3,
			sampleAllLayers: false,
			cleanBetweenStrokes: true,
			spectralPigment: true,
			multiBristle: true,
			ribbonStrength: 0.98,
			depletion: 0.5
		},
		impasto: {
			enabled: true,
			depth: 0.52,
			ridgeSharpness: 0.26,
			gloss: 0.28,
			scrape: false
		},
		stabilization: {
			mode: 'off',
			strength: 0,
			lazyRadius: 20,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.2,
			taperOpacity: 0
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.26, curve: P_CURVE_PAINTERLY }],
			impasto: [{ sensor: 'pressure', amount: 0.85, curve: P_CURVE_PAINTERLY }]
		}
	}),

	// --- TEXTURE & FX (6) ---
	makeBase({
		id: 'fx-spray-plume',
		name: 'Seafoam Spray Plume',
		folder: 'texture-fx',
		favorite: true,
		opacity: 1,
		flow: 0.94,
		tags: ['splash', 'spray', 'mist', 'seafoam', 'clouds', 'atmosphere'],
		tip: {
			kind: 'splash-plume',
			size: 220,
			hardness: 0.82,
			roundness: 1,
			angle: 0,
			spacing: 0.22,
			scatterX: 0,
			scatterY: 0,
			scatterBothAxes: true,
			count: 1,
			flipX: false,
			flipY: false,
			flipXJitter: true,
			flipYJitter: false,
			followStroke: false,
			ribbon: false
		},
		stabilization: {
			mode: 'off',
			strength: 0,
			lazyRadius: 20,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.2,
			taperOpacity: 0
		},
		dynamics: {
			size: [
				{
					sensor: 'random-dab',
					amount: 0.92,
					curve: [
						{ x: 0, y: 0.16 },
						{ x: 1, y: 1 }
					]
				},
				{ sensor: 'pressure', amount: 0.28, curve: P_CURVE_PAINTERLY }
			],
			angle: [{ sensor: 'random-dab', amount: 0.09, curve: [...DEFAULT_LINEAR_CURVE] }],
			flow: [
				{ sensor: 'pressure', amount: 0.96, curve: P_CURVE_PAINTERLY },
				{ sensor: 'random-dab', amount: 0.36, curve: [...DEFAULT_LINEAR_CURVE] }
			]
		}
	}),
	makeBase({
		id: 'fx-mist-drift',
		name: 'Mist & Foam Drift',
		folder: 'texture-fx',
		favorite: true,
		opacity: 1,
		flow: 0.92,
		tags: ['splash', 'mist', 'foam', 'clouds', 'fog', 'atmosphere'],
		tip: {
			kind: 'splash-mist',
			size: 200,
			hardness: 0.8,
			roundness: 1,
			angle: 0,
			spacing: 0.24,
			scatterX: 0,
			scatterY: 0,
			scatterBothAxes: true,
			count: 1,
			flipX: false,
			flipY: false,
			flipXJitter: true,
			flipYJitter: false,
			followStroke: false,
			ribbon: false
		},
		stabilization: {
			mode: 'off',
			strength: 0,
			lazyRadius: 20,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.2,
			taperOpacity: 0
		},
		dynamics: {
			size: [
				{
					sensor: 'random-dab',
					amount: 0.9,
					curve: [
						{ x: 0, y: 0.16 },
						{ x: 1, y: 1 }
					]
				}
			],
			roundness: [
				{
					sensor: 'pressure',
					amount: 0.95,
					curve: [
						{ x: 0, y: 0.06 },
						{ x: 0.45, y: 0.52 },
						{ x: 1, y: 1 }
					]
				}
			],
			flow: [
				{ sensor: 'pressure', amount: 0.96, curve: P_CURVE_PAINTERLY },
				{ sensor: 'random-dab', amount: 0.26, curve: [...DEFAULT_LINEAR_CURVE] }
			]
		}
	}),
	makeBase({
		id: 'fx-wave-crest',
		name: 'Cresting Wave Spray',
		folder: 'texture-fx',
		opacity: 1,
		flow: 0.96,
		tags: ['splash', 'wave', 'water', 'droplets', 'spray', 'kinetic'],
		tip: {
			kind: 'splash-arc',
			size: 165,
			hardness: 0.86,
			roundness: 1,
			angle: 0,
			spacing: 0.23,
			scatterX: 0.12,
			scatterY: 0.09,
			scatterBothAxes: true,
			count: 1,
			flipX: false,
			flipY: false,
			flipXJitter: false,
			flipYJitter: true,
			followStroke: true,
			ribbon: false
		},
		stabilization: {
			mode: 'off',
			strength: 0,
			lazyRadius: 20,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.2,
			taperOpacity: 0
		},
		dynamics: {
			size: [
				{ sensor: 'pressure', amount: 0.82, curve: P_CURVE_PAINTERLY },
				{ sensor: 'random-dab', amount: 0.64, curve: [...DEFAULT_LINEAR_CURVE] }
			],
			angle: [{ sensor: 'random-dab', amount: 0.11, curve: [...DEFAULT_LINEAR_CURVE] }],
			flow: [
				{ sensor: 'pressure', amount: 0.92, curve: P_CURVE_PAINTERLY },
				{ sensor: 'random-dab', amount: 0.3, curve: [...DEFAULT_LINEAR_CURVE] }
			]
		}
	}),
	makeBase({
		id: 'fx-spray-spatter',
		name: 'Mineral Spatter',
		folder: 'texture-fx',
		opacity: 0.92,
		flow: 0.82,
		tags: ['spray', 'grunge', 'scatter'],
		tip: {
			kind: 'spray',
			size: 86,
			hardness: 0.7,
			roundness: 1,
			angle: 0,
			spacing: 0.28,
			scatterX: 0.62,
			scatterY: 0.62,
			count: 2,
			flipX: false,
			flipY: false,
			followStroke: false,
			ribbon: false
		},
		colorDynamics: {
			enabled: true,
			applyPerTip: true,
			fgBgJitter: 0,
			hueJitter: 0.008,
			saturationJitter: 0.06,
			luminanceJitter: 0.12,
			purity: 0
		},
		stabilization: {
			mode: 'off',
			strength: 0,
			lazyRadius: 20,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.2,
			taperOpacity: 0
		},
		dynamics: {
			angle: [{ sensor: 'random-dab', amount: 1, curve: [...DEFAULT_LINEAR_CURVE] }],
			size: [{ sensor: 'random-dab', amount: 0.45, curve: [...DEFAULT_LINEAR_CURVE] }]
		}
	}),
	makeBase({
		id: 'fx-foliage-scatter',
		name: 'Foliage Scatter',
		folder: 'texture-fx',
		opacity: 1,
		flow: 0.92,
		tags: ['foliage', 'nature', 'scatter', 'color-dynamics'],
		tip: {
			kind: 'foliage',
			size: 46,
			hardness: 0.9,
			roundness: 0.95,
			angle: 0,
			spacing: 0.28,
			scatterX: 0.55,
			scatterY: 0.28,
			count: 2,
			flipX: false,
			flipY: false,
			followStroke: false,
			ribbon: false
		},
		colorDynamics: {
			enabled: true,
			applyPerTip: true,
			fgBgJitter: 0,
			hueJitter: 0.015,
			saturationJitter: 0.08,
			luminanceJitter: 0.14,
			purity: 0
		},
		stabilization: {
			mode: 'off',
			strength: 0,
			lazyRadius: 20,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.2,
			taperOpacity: 0
		},
		dynamics: {
			angle: [{ sensor: 'random-dab', amount: 0.14, curve: [...DEFAULT_LINEAR_CURVE] }],
			size: [{ sensor: 'pressure', amount: 0.45, curve: P_CURVE_SOFT }]
		}
	}),
	makeBase({
		id: 'fx-ribbon-chain',
		name: 'Stitched Ribbon',
		folder: 'texture-fx',
		opacity: 1,
		flow: 1,
		tags: ['ribbon', 'decoration', 'stitch'],
		tip: {
			kind: 'flat',
			size: 20,
			hardness: 0.94,
			roundness: 0.85,
			angle: 0,
			spacing: 0.14,
			scatterX: 0,
			scatterY: 0,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: true,
			ribbon: true
		},
		stabilization: {
			mode: 'weighted',
			strength: 0.45,
			lazyRadius: 24,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.5,
			taperOpacity: 0
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.35, curve: P_CURVE_SOFT }]
		}
	})
]

export function getDefaultBrushPreset(id = 'paint-hard-round'): BrushPreset {
	return DEFAULT_BRUSH_PRESETS.find((b) => b.id === id) ?? DEFAULT_BRUSH_PRESETS[0]!
}
