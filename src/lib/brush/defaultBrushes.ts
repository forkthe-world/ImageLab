// 16 Curated Pro Workhorse Brush Presets (5 Folders)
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
			size: [{ sensor: 'pressure', amount: 0.42, curve: P_CURVE_SOFT }],
			flow: [{ sensor: 'pressure', amount: 0.75, curve: P_CURVE_SOFT }],
			'grain-depth': [
				{ sensor: 'pressure', amount: 0.35, invert: true, curve: [...DEFAULT_LINEAR_CURVE] }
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
		name: 'Dry Chalk Pastel',
		folder: 'sketch-dry',
		opacity: 0.95,
		flow: 0.68,
		tags: ['pastel', 'chalk', 'textured'],
		tip: {
			kind: 'flat',
			size: 46,
			hardness: 0.55,
			roundness: 0.56,
			angle: 15,
			spacing: 0.12,
			scatterX: 0.05,
			scatterY: 0.05,
			count: 1,
			flipX: false,
			flipY: false,
			followStroke: true,
			ribbon: false
		},
		grain: {
			enabled: true,
			grainId: 'pastel-grit',
			mode: 'texturized',
			scale: 1.0,
			depth: 0.72,
			contrast: 0.4,
			brightness: -0.05,
			blendMode: 'multiply',
			invertForTransparency: true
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
			flow: [{ sensor: 'pressure', amount: 0.75, curve: P_CURVE_SOFT }],
			size: [{ sensor: 'pressure', amount: 0.35, curve: P_CURVE_SOFT }]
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
		id: 'paint-flat-oil',
		name: 'Impasto Flat Oil',
		folder: 'paint-oil',
		favorite: true,
		hotkey: '4',
		opacity: 1,
		flow: 0.88,
		spectralBlend: true,
		tags: ['oil', 'impasto', '3d', 'pigment'],
		tip: {
			kind: 'flat',
			size: 56,
			hardness: 0.82,
			roundness: 0.94,
			angle: 0,
			spacing: 0.05,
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
			depth: 0.34,
			contrast: 0.22,
			brightness: 0,
			blendMode: 'multiply',
			invertForTransparency: false
		},
		wet: {
			enabled: true,
			smudgeOnly: false,
			load: 0.78,
			wetness: 0.42,
			persistence: 0.68,
			mix: 0.52,
			sampleAllLayers: false,
			cleanBetweenStrokes: true,
			spectralPigment: true
		},
		impasto: {
			enabled: true,
			depth: 0.68,
			ridgeSharpness: 0.72,
			gloss: 0.48,
			scrape: false
		},
		stabilization: {
			mode: 'off',
			strength: 0,
			lazyRadius: 24,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.2,
			taperOpacity: 0
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.38, curve: P_CURVE_SOFT }],
			impasto: [{ sensor: 'pressure', amount: 0.85, curve: P_CURVE_SOFT }]
		}
	}),
	makeBase({
		id: 'paint-rake-bristle',
		name: 'Dry Rake Bristle',
		folder: 'paint-oil',
		opacity: 0.96,
		flow: 0.78,
		spectralBlend: true,
		tags: ['oil', 'bristle', 'rake', 'impasto'],
		tip: {
			kind: 'rake',
			size: 56,
			hardness: 0.88,
			roundness: 0.9,
			angle: 0,
			spacing: 0.065,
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
			grainId: 'charcoal-tooth',
			mode: 'texturized',
			scale: 1.15,
			depth: 0.52,
			contrast: 0.28,
			brightness: 0.08,
			blendMode: 'multiply',
			invertForTransparency: true
		},
		impasto: {
			enabled: true,
			depth: 0.48,
			ridgeSharpness: 0.88,
			gloss: 0.36,
			scrape: false
		},
		stabilization: {
			mode: 'weighted',
			strength: 0.1,
			lazyRadius: 20,
			taperStartLength: 0,
			taperEndLength: 18,
			taperMinSize: 0.35,
			taperOpacity: 0.25
		},
		dynamics: {
			size: [{ sensor: 'pressure', amount: 0.38, curve: P_CURVE_SOFT }],
			flow: [{ sensor: 'pressure', amount: 0.65, curve: P_CURVE_SOFT }],
			'grain-depth': [{ sensor: 'pressure', amount: 0.35, curve: P_CURVE_SOFT, invert: true }]
		}
	}),

	// --- BLEND & WET (3) ---
	makeBase({
		id: 'blend-oil-smudge',
		name: 'Oil Color Smudge',
		folder: 'blend-wet',
		favorite: true,
		hotkey: '5',
		opacity: 1,
		flow: 0.72,
		spectralBlend: true,
		tags: ['smudge', 'blend', 'wet'],
		tip: {
			kind: 'bristle',
			size: 64,
			hardness: 0.55,
			roundness: 0.9,
			angle: 0,
			spacing: 0.09,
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
			wetness: 0.76,
			persistence: 0.78,
			mix: 0.3,
			sampleAllLayers: true,
			cleanBetweenStrokes: true,
			spectralPigment: true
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
			flow: [{ sensor: 'pressure', amount: 0.7, curve: P_CURVE_SOFT }],
			size: [{ sensor: 'pressure', amount: 0.4, curve: P_CURVE_SOFT }]
		}
	}),
	makeBase({
		id: 'blend-watercolor',
		name: 'Wet Watercolor Wash',
		folder: 'blend-wet',
		opacity: 0.72,
		flow: 0.42,
		wetEdges: 0.28,
		spectralBlend: true,
		tags: ['watercolor', 'wet', 'bloom'],
		tip: {
			kind: 'watercolor',
			size: 76,
			hardness: 0.3,
			roundness: 0.95,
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
		grain: {
			enabled: true,
			grainId: 'paper-cold',
			mode: 'texturized',
			scale: 1.15,
			depth: 0.26,
			contrast: 0.14,
			brightness: 0,
			blendMode: 'multiply',
			invertForTransparency: false
		},
		wet: {
			enabled: true,
			smudgeOnly: false,
			load: 0.72,
			wetness: 0.34,
			persistence: 0.4,
			mix: 0.5,
			sampleAllLayers: false,
			cleanBetweenStrokes: true,
			spectralPigment: true
		},
		stabilization: {
			mode: 'weighted',
			strength: 0.16,
			lazyRadius: 20,
			taperStartLength: 0,
			taperEndLength: 0,
			taperMinSize: 0.2,
			taperOpacity: 0
		},
		dynamics: {
			opacity: [{ sensor: 'pressure', amount: 0.55, curve: P_CURVE_SOFT }],
			size: [{ sensor: 'pressure', amount: 0.42, curve: P_CURVE_SOFT }]
		}
	}),
	makeBase({
		id: 'blend-palette-knife',
		name: 'Impasto Palette Knife',
		folder: 'blend-wet',
		opacity: 1,
		flow: 0.85,
		tags: ['knife', 'scrape', 'impasto'],
		tip: {
			kind: 'flat',
			size: 68,
			hardness: 0.92,
			roundness: 0.85,
			angle: 0,
			spacing: 0.05,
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
			wetness: 0.82,
			persistence: 0.86,
			mix: 0.2,
			sampleAllLayers: false,
			cleanBetweenStrokes: true,
			spectralPigment: true
		},
		impasto: {
			enabled: true,
			depth: 0.62,
			ridgeSharpness: 0.92,
			gloss: 0.62,
			scrape: true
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
			size: [{ sensor: 'pressure', amount: 0.3, curve: P_CURVE_SOFT }]
		}
	}),

	// --- TEXTURE & FX (3) ---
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
