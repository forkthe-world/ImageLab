// Non-Destructive GPU Filter Catalog & Parametric Definitions
// -----------------------------------------------------------
// Description: Authoritative registry of 45 real-time WebGL2 layer filters spanning Classics,
// Modern Optical/Painterly/Pixel-Art algorithms, and ImageLab-exclusive 3D Geometry-Aware filters.

import { FILTER_COMPATIBLE_BLEND_MODES } from './blendModes'
import { makeId } from './id'
import { nextDerivedLayerName } from './layerNaming'
import type { BlendMode, Layer, LayerFilterNode } from './types'

export type LayerFilterCategory =
	'blur' | 'sharpen' | 'distort' | 'stylize' | 'film' | 'geometry-3d'

export type LayerFilterTier = 'classic' | 'modern' | '3d'

export type LayerFilterId =
	// Blur & Optics (10)
	| 'gaussian-blur'
	| 'motion-blur'
	| 'radial-blur'
	| 'tilt-shift'
	| 'bilateral-blur'
	| 'halation'
	| 'orton-glow'
	| 'starburst'
	| 'spectral-smear'
	| 'polygon-bokeh'
	// Sharpen & Detail (4)
	| 'unsharp-mask'
	| 'high-pass'
	| 'clarity'
	| 'detail-enhance'
	// Distort & Refract (10)
	| 'fluted-glass'
	| 'twirl'
	| 'pinch'
	| 'ripple'
	| 'kaleidoscope'
	| 'polar'
	| 'fisheye'
	| 'glitch'
	| 'crt-monitor'
	| 'prism-glass'
	// Stylize & Artistic (11)
	| 'kuwahara'
	| 'halftone'
	| 'risograph'
	| 'mosaic'
	| 'ink-sketch'
	| 'dither'
	| 'emboss'
	| 'watercolor'
	| 'stained-glass'
	| 'ascii-art'
	| 'solarize'
	// Noise & Film (5)
	| 'film-grain'
	| 'chromatic-aberration'
	| 'lens-vignette'
	| 'infrared-aero'
	| 'light-leak'
	// 3D Geometry-Aware (5)
	| 'toon-3d'
	| 'iridescence-3d'
	| 'fresnel-rim-3d'
	| 'depth-haze'
	| 'depth-bokeh'

export type FilterParamDef =
	| {
			key: string
			label: string
			kind: 'slider'
			min: number
			max: number
			step: number
			unit?: string
			prefix?: string
			curve?: number
			decimals?: number
			defaultValue: number
			advanced?: boolean
	  }
	| {
			key: string
			label: string
			kind: 'select'
			options: Array<{ value: number; label: string }>
			defaultValue: number
			advanced?: boolean
	  }
	| {
			key: string
			label: string
			kind: 'color'
			defaultValue: string
			advanced?: boolean
	  }

export interface FilterCatalogEntry {
	id: LayerFilterId
	name: string
	shortName: string
	category: LayerFilterCategory
	tier: LayerFilterTier
	defaultBlendMode?: BlendMode
	defaultOpacity?: number
	usesNormals?: boolean
	usesDepth?: boolean
	params: FilterParamDef[]
}

export const FILTER_CATEGORIES: ReadonlyArray<{
	id: LayerFilterCategory
	label: string
	shortLabel: string
}> = [
	{ id: 'blur', label: 'Blur & Optics', shortLabel: 'Blur' },
	{ id: 'sharpen', label: 'Sharpen & Detail', shortLabel: 'Sharpen' },
	{ id: 'distort', label: 'Distort & Refract', shortLabel: 'Distort' },
	{ id: 'stylize', label: 'Stylize & Artistic', shortLabel: 'Stylize' },
	{ id: 'film', label: 'Noise & Film', shortLabel: 'Film' },
	{ id: 'geometry-3d', label: '3D Geometry-Aware', shortLabel: '3D Geo' }
]

export const FILTER_BLEND_MODES: readonly BlendMode[] = FILTER_COMPATIBLE_BLEND_MODES

export const FILTER_CATALOG: readonly FilterCatalogEntry[] = [
	// --- 1. BLUR & OPTICS ---
	{
		id: 'gaussian-blur',
		name: 'Gaussian Blur',
		shortName: 'Gaussian',
		category: 'blur',
		tier: 'classic',
		params: [
			{
				key: 'radius',
				label: 'Radius',
				kind: 'slider',
				min: 0,
				max: 96,
				step: 0.5,
				unit: 'px',
				decimals: 1,
				defaultValue: 12
			}
		]
	},
	{
		id: 'motion-blur',
		name: 'Motion Blur',
		shortName: 'Motion',
		category: 'blur',
		tier: 'classic',
		params: [
			{
				key: 'distance',
				label: 'Distance',
				kind: 'slider',
				min: 0,
				max: 80,
				step: 1,
				unit: 'px',
				decimals: 0,
				defaultValue: 22
			},
			{
				key: 'angle',
				label: 'Angle',
				kind: 'slider',
				min: 0,
				max: 360,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: 0
			}
		]
	},
	{
		id: 'radial-blur',
		name: 'Radial / Zoom Blur',
		shortName: 'Radial',
		category: 'blur',
		tier: 'classic',
		params: [
			{
				key: 'mode',
				label: 'Mode',
				kind: 'select',
				options: [
					{ value: 0, label: 'Zoom' },
					{ value: 1, label: 'Spin' }
				],
				defaultValue: 0
			},
			{
				key: 'amount',
				label: 'Amount',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.28
			},
			{
				key: 'centerX',
				label: 'Center X',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.5
			},
			{
				key: 'centerY',
				label: 'Center Y',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.5
			}
		]
	},
	{
		id: 'tilt-shift',
		name: 'Tilt-Shift Lens',
		shortName: 'Tilt-Shift',
		category: 'blur',
		tier: 'classic',
		params: [
			{
				key: 'blur',
				label: 'Blur',
				kind: 'slider',
				min: 0,
				max: 42,
				step: 0.5,
				unit: 'px',
				decimals: 1,
				defaultValue: 16
			},
			{
				key: 'focusY',
				label: 'Focus Plane',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.5
			},
			{
				key: 'band',
				label: 'Focus Band',
				kind: 'slider',
				min: 0.04,
				max: 0.65,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.22
			},
			{
				key: 'angle',
				label: 'Tilt Angle',
				kind: 'slider',
				min: -90,
				max: 90,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: 0
			},
			{
				key: 'bokehBoost',
				label: 'Bokeh Glow',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.3
			}
		]
	},
	{
		id: 'bilateral-blur',
		name: 'Surface / Bilateral Blur',
		shortName: 'Bilateral',
		category: 'blur',
		tier: 'modern',
		params: [
			{
				key: 'radius',
				label: 'Radius',
				kind: 'slider',
				min: 1,
				max: 18,
				step: 0.5,
				unit: 'px',
				decimals: 1,
				defaultValue: 7
			},
			{
				key: 'threshold',
				label: 'Edge Keep',
				kind: 'slider',
				min: 0.02,
				max: 0.45,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.14
			}
		]
	},
	{
		id: 'halation',
		name: 'Anamorphic Halation',
		shortName: 'Halation',
		category: 'blur',
		tier: 'modern',
		params: [
			{
				key: 'intensity',
				label: 'Intensity',
				kind: 'slider',
				min: 0,
				max: 1.6,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.72
			},
			{
				key: 'threshold',
				label: 'Threshold',
				kind: 'slider',
				min: 0.35,
				max: 0.96,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.72
			},
			{
				key: 'spread',
				label: 'Spread',
				kind: 'slider',
				min: 4,
				max: 48,
				step: 1,
				unit: 'px',
				decimals: 0,
				defaultValue: 18
			},
			{
				key: 'streak',
				label: 'Anamorphic',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.45
			},
			{
				key: 'color',
				label: 'Tint',
				kind: 'color',
				defaultValue: '#e85d22'
			}
		]
	},
	{
		id: 'orton-glow',
		name: 'Orton Ethereal Glow',
		shortName: 'Orton Glow',
		category: 'blur',
		tier: 'modern',
		params: [
			{
				key: 'amount',
				label: 'Glow',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.52
			},
			{
				key: 'radius',
				label: 'Radius',
				kind: 'slider',
				min: 4,
				max: 48,
				step: 1,
				unit: 'px',
				decimals: 0,
				defaultValue: 18
			},
			{
				key: 'contrast',
				label: 'Contrast',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.35
			},
			{
				key: 'warmth',
				label: 'Warmth',
				kind: 'slider',
				min: -0.5,
				max: 0.5,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.14,
				advanced: true
			}
		]
	},
	{
		id: 'starburst',
		name: 'Starburst Diffraction',
		shortName: 'Starburst',
		category: 'blur',
		tier: 'modern',
		params: [
			{
				key: 'points',
				label: 'Points',
				kind: 'select',
				options: [
					{ value: 4, label: '4-Point Cross' },
					{ value: 6, label: '6-Point Star' },
					{ value: 8, label: '8-Point Cinema' }
				],
				defaultValue: 6
			},
			{
				key: 'threshold',
				label: 'Threshold',
				kind: 'slider',
				min: 0.25,
				max: 0.98,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.65
			},
			{
				key: 'intensity',
				label: 'Intensity',
				kind: 'slider',
				min: 0,
				max: 2.5,
				step: 0.05,
				decimals: 2,
				defaultValue: 1.15
			},
			{
				key: 'length',
				label: 'Ray Length',
				kind: 'slider',
				min: 12,
				max: 180,
				step: 1,
				curve: 1.7,
				unit: 'px',
				decimals: 0,
				defaultValue: 64
			},
			{
				key: 'angle',
				label: 'Angle',
				kind: 'slider',
				min: 0,
				max: 90,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: 18,
				advanced: true
			},
			{
				key: 'dispersion',
				label: 'Prism Split',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.45,
				advanced: true
			}
		]
	},
	{
		id: 'spectral-smear',
		name: 'Spectral Smear',
		shortName: 'Dispersion',
		category: 'blur',
		tier: 'modern',
		params: [
			{
				key: 'mode',
				label: 'Mode',
				kind: 'select',
				options: [
					{ value: 0, label: 'Directional Smear' },
					{ value: 1, label: 'Radial Dispersion' },
					{ value: 2, label: 'Echo Ghosts' },
					{ value: 3, label: 'Vortex Whirl' }
				],
				defaultValue: 1
			},
			{
				key: 'amount',
				label: 'Amount',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.58
			},
			{
				key: 'dispersion',
				label: 'Dispersion',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.78
			},
			{
				key: 'echoes',
				label: 'Echoes',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.35
			},
			{
				key: 'glow',
				label: 'Glow',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.42
			},
			{
				key: 'angle',
				label: 'Angle',
				kind: 'slider',
				min: -180,
				max: 180,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: -32,
				advanced: true
			},
			{
				key: 'threshold',
				label: 'Threshold',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.38,
				advanced: true
			},
			{
				key: 'centerX',
				label: 'Center X',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.5,
				advanced: true
			},
			{
				key: 'centerY',
				label: 'Center Y',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.5,
				advanced: true
			}
		]
	},
	{
		id: 'polygon-bokeh',
		name: 'Polygon Bokeh',
		shortName: 'Poly Bokeh',
		category: 'blur',
		tier: 'modern',
		params: [
			{
				key: 'radius',
				label: 'Radius',
				kind: 'slider',
				min: 0,
				max: 48,
				step: 1,
				curve: 1.5,
				unit: 'px',
				decimals: 0,
				defaultValue: 16
			},
			{
				key: 'blades',
				label: 'Aperture',
				kind: 'select',
				options: [
					{ value: 5, label: 'Pentagon (5)' },
					{ value: 6, label: 'Hexagon (6)' },
					{ value: 7, label: 'Heptagon (7)' },
					{ value: 8, label: 'Octagon (8)' },
					{ value: 0, label: 'Round' }
				],
				defaultValue: 6
			},
			{
				key: 'highlightBoost',
				label: 'Specular Boost',
				kind: 'slider',
				min: 0,
				max: 2,
				step: 0.05,
				decimals: 2,
				defaultValue: 1.25
			},
			{
				key: 'threshold',
				label: 'Threshold',
				kind: 'slider',
				min: 0.2,
				max: 0.95,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.58
			},
			{
				key: 'dispersion',
				label: 'Edge Fringe',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.38
			},
			{
				key: 'rotation',
				label: 'Rotation',
				kind: 'slider',
				min: -180,
				max: 180,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: 0,
				advanced: true
			}
		]
	},

	// --- 2. SHARPEN & DETAIL ---
	{
		id: 'unsharp-mask',
		name: 'Unsharp Mask',
		shortName: 'Unsharp',
		category: 'sharpen',
		tier: 'classic',
		params: [
			{
				key: 'amount',
				label: 'Amount',
				kind: 'slider',
				min: 0,
				max: 3,
				step: 0.05,
				decimals: 2,
				defaultValue: 1.15
			},
			{
				key: 'radius',
				label: 'Radius',
				kind: 'slider',
				min: 0.5,
				max: 24,
				step: 0.5,
				unit: 'px',
				decimals: 1,
				defaultValue: 2.5
			},
			{
				key: 'threshold',
				label: 'Threshold',
				kind: 'slider',
				min: 0,
				max: 0.25,
				step: 0.005,
				decimals: 3,
				defaultValue: 0.02
			}
		]
	},
	{
		id: 'high-pass',
		name: 'High Pass',
		shortName: 'High Pass',
		category: 'sharpen',
		tier: 'classic',
		defaultBlendMode: 'overlay',
		params: [
			{
				key: 'radius',
				label: 'Radius',
				kind: 'slider',
				min: 0.5,
				max: 36,
				step: 0.5,
				unit: 'px',
				decimals: 1,
				defaultValue: 4.5
			},
			{
				key: 'contrast',
				label: 'Gain',
				kind: 'slider',
				min: 0.5,
				max: 3,
				step: 0.05,
				decimals: 2,
				defaultValue: 1.2
			}
		]
	},
	{
		id: 'clarity',
		name: 'Local Micro-Contrast',
		shortName: 'Clarity',
		category: 'sharpen',
		tier: 'modern',
		params: [
			{
				key: 'strength',
				label: 'Strength',
				kind: 'slider',
				min: -1,
				max: 2,
				step: 0.05,
				decimals: 2,
				defaultValue: 0.65
			},
			{
				key: 'radius',
				label: 'Radius',
				kind: 'slider',
				min: 4,
				max: 42,
				step: 1,
				unit: 'px',
				decimals: 0,
				defaultValue: 16
			}
		]
	},
	{
		id: 'detail-enhance',
		name: 'Multi-Scale Detail Boost',
		shortName: 'Detail Boost',
		category: 'sharpen',
		tier: 'modern',
		params: [
			{
				key: 'fine',
				label: 'Fine Texture',
				kind: 'slider',
				min: -1,
				max: 2,
				step: 0.05,
				decimals: 2,
				defaultValue: 0.65
			},
			{
				key: 'medium',
				label: 'Mid Structure',
				kind: 'slider',
				min: -1,
				max: 2,
				step: 0.05,
				decimals: 2,
				defaultValue: 0.45
			},
			{
				key: 'scale',
				label: 'Detail Scale',
				kind: 'slider',
				min: 0.5,
				max: 4,
				step: 0.1,
				curve: 1.5,
				unit: '×',
				decimals: 1,
				defaultValue: 1
			},
			{
				key: 'haloGuard',
				label: 'Halo Guard',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.55
			}
		]
	},

	// --- 3. DISTORT & REFRACT ---
	{
		id: 'fluted-glass',
		name: 'Fluted & Frosted Glass',
		shortName: 'Glass',
		category: 'distort',
		tier: 'modern',
		params: [
			{
				key: 'style',
				label: 'Pattern',
				kind: 'select',
				options: [
					{ value: 0, label: 'Fluted Ribs' },
					{ value: 1, label: 'Frosted' },
					{ value: 2, label: 'Hex Prism' },
					{ value: 3, label: 'Rain Drops' }
				],
				defaultValue: 0
			},
			{
				key: 'scale',
				label: 'Ribs / Scale',
				kind: 'slider',
				min: 3,
				max: 120,
				step: 1,
				curve: 1.5,
				decimals: 0,
				defaultValue: 26
			},
			{
				key: 'refraction',
				label: 'Refraction',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.45
			},
			{
				key: 'dispersion',
				label: 'Dispersion',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.35
			},
			{
				key: 'angle',
				label: 'Angle',
				kind: 'slider',
				min: -90,
				max: 90,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: 0,
				advanced: true
			},
			{
				key: 'frost',
				label: 'Frost Blur',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.15,
				advanced: true
			}
		]
	},
	{
		id: 'twirl',
		name: 'Twirl / Swirl',
		shortName: 'Twirl',
		category: 'distort',
		tier: 'classic',
		params: [
			{
				key: 'angle',
				label: 'Angle',
				kind: 'slider',
				min: -540,
				max: 540,
				step: 2,
				unit: '°',
				decimals: 0,
				defaultValue: 120
			},
			{
				key: 'radius',
				label: 'Radius',
				kind: 'slider',
				min: 0.1,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.55
			},
			{
				key: 'centerX',
				label: 'Center X',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.5
			},
			{
				key: 'centerY',
				label: 'Center Y',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.5
			}
		]
	},
	{
		id: 'pinch',
		name: 'Pinch / Bulge',
		shortName: 'Pinch',
		category: 'distort',
		tier: 'classic',
		params: [
			{
				key: 'amount',
				label: 'Amount',
				kind: 'slider',
				min: -1,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.42
			},
			{
				key: 'radius',
				label: 'Radius',
				kind: 'slider',
				min: 0.1,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.55
			},
			{
				key: 'centerX',
				label: 'Center X',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.5
			},
			{
				key: 'centerY',
				label: 'Center Y',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.5
			}
		]
	},
	{
		id: 'ripple',
		name: 'Ripple / Wave',
		shortName: 'Ripple',
		category: 'distort',
		tier: 'classic',
		params: [
			{
				key: 'amplitude',
				label: 'Amplitude',
				kind: 'slider',
				min: 0,
				max: 40,
				step: 0.5,
				unit: 'px',
				decimals: 1,
				defaultValue: 10
			},
			{
				key: 'frequency',
				label: 'Frequency',
				kind: 'slider',
				min: 1,
				max: 32,
				step: 0.5,
				decimals: 1,
				defaultValue: 8
			},
			{
				key: 'phase',
				label: 'Phase',
				kind: 'slider',
				min: 0,
				max: 360,
				step: 2,
				unit: '°',
				decimals: 0,
				defaultValue: 0
			},
			{
				key: 'angle',
				label: 'Angle',
				kind: 'slider',
				min: 0,
				max: 360,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: 25
			}
		]
	},
	{
		id: 'kaleidoscope',
		name: 'Kaleidoscope',
		shortName: 'Kaleido',
		category: 'distort',
		tier: 'modern',
		params: [
			{
				key: 'segments',
				label: 'Segments',
				kind: 'slider',
				min: 3,
				max: 16,
				step: 1,
				decimals: 0,
				defaultValue: 6
			},
			{
				key: 'rotation',
				label: 'Rotation',
				kind: 'slider',
				min: 0,
				max: 360,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: 0
			},
			{
				key: 'zoom',
				label: 'Zoom',
				kind: 'slider',
				min: 0.5,
				max: 2.5,
				step: 0.05,
				decimals: 2,
				defaultValue: 1
			},
			{
				key: 'centerX',
				label: 'Center X',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.5
			},
			{
				key: 'centerY',
				label: 'Center Y',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.5
			}
		]
	},
	{
		id: 'polar',
		name: 'Polar Coordinates',
		shortName: 'Polar',
		category: 'distort',
		tier: 'classic',
		params: [
			{
				key: 'mode',
				label: 'Mapping',
				kind: 'select',
				options: [
					{ value: 0, label: 'Rect → Polar' },
					{ value: 1, label: 'Polar → Rect' }
				],
				defaultValue: 0
			},
			{
				key: 'rotation',
				label: 'Rotation',
				kind: 'slider',
				min: 0,
				max: 360,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: 0
			}
		]
	},
	{
		id: 'fisheye',
		name: 'Fisheye / Spherize',
		shortName: 'Fisheye',
		category: 'distort',
		tier: 'classic',
		params: [
			{
				key: 'strength',
				label: 'Curvature',
				kind: 'slider',
				min: -1,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.55
			},
			{
				key: 'zoom',
				label: 'Zoom',
				kind: 'slider',
				min: 0.6,
				max: 1.8,
				step: 0.02,
				decimals: 2,
				defaultValue: 1.05
			},
			{
				key: 'caShift',
				label: 'Edge Fringe',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.25,
				advanced: true
			}
		]
	},
	{
		id: 'glitch',
		name: 'Glitch & Scanlines',
		shortName: 'Glitch',
		category: 'distort',
		tier: 'modern',
		params: [
			{
				key: 'amount',
				label: 'Shear',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.42
			},
			{
				key: 'rgbSplit',
				label: 'RGB Split',
				kind: 'slider',
				min: 0,
				max: 64,
				step: 0.5,
				curve: 1.6,
				unit: 'px',
				decimals: 1,
				defaultValue: 8
			},
			{
				key: 'slices',
				label: 'Bands',
				kind: 'slider',
				min: 4,
				max: 48,
				step: 1,
				decimals: 0,
				defaultValue: 18
			},
			{
				key: 'scanlines',
				label: 'Scanlines',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.25
			},
			{
				key: 'scale',
				label: 'Scanline Scale',
				kind: 'slider',
				min: 0.5,
				max: 8,
				step: 0.1,
				curve: 1.6,
				unit: '×',
				decimals: 1,
				defaultValue: 2,
				advanced: true
			},
			{
				key: 'curvature',
				label: 'Tube Curve',
				kind: 'slider',
				min: 0,
				max: 0.4,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.08,
				advanced: true
			},
			{
				key: 'seed',
				label: 'Seed',
				kind: 'slider',
				min: 0,
				max: 100,
				step: 1,
				decimals: 0,
				defaultValue: 17,
				advanced: true
			}
		]
	},
	{
		id: 'crt-monitor',
		name: 'CRT Arcade Monitor',
		shortName: 'CRT Monitor',
		category: 'distort',
		tier: 'modern',
		params: [
			{
				key: 'scale',
				label: 'Scale',
				kind: 'slider',
				min: 0.5,
				max: 10,
				step: 0.1,
				curve: 1.8,
				unit: '×',
				decimals: 1,
				defaultValue: 2.5
			},
			{
				key: 'scanlines',
				label: 'Scanlines',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.55
			},
			{
				key: 'maskStyle',
				label: 'Phosphor',
				kind: 'select',
				options: [
					{ value: 0, label: 'Aperture Grille' },
					{ value: 1, label: 'Shadow Mask' },
					{ value: 2, label: 'Slot Mask' }
				],
				defaultValue: 0
			},
			{
				key: 'curvature',
				label: 'Curvature',
				kind: 'slider',
				min: 0,
				max: 0.45,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.16
			},
			{
				key: 'bloom',
				label: 'Phosphor Glow',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.32
			},
			{
				key: 'maskStrength',
				label: 'Mask Depth',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.4,
				advanced: true
			},
			{
				key: 'vignette',
				label: 'Bezel Shadow',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.38,
				advanced: true
			}
		]
	},
	{
		id: 'prism-glass',
		name: 'Prism Glass',
		shortName: 'Prism Glass',
		category: 'distort',
		tier: 'modern',
		params: [
			{
				key: 'mode',
				label: 'Glass Mode',
				kind: 'select',
				options: [
					{ value: 0, label: 'Linear Slats' },
					{ value: 1, label: 'Split Ghosts' },
					{ value: 2, label: 'Voronoi Facets' },
					{ value: 3, label: 'Kaleido Prism' },
					{ value: 4, label: 'Warp Tunnel' },
					{ value: 5, label: 'Bevel Pane' }
				],
				defaultValue: 2
			},
			{
				key: 'scale',
				label: 'Scale',
				kind: 'slider',
				min: 2,
				max: 32,
				step: 0.5,
				curve: 1.5,
				decimals: 1,
				defaultValue: 6
			},
			{
				key: 'refraction',
				label: 'Refraction',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.62
			},
			{
				key: 'dispersion',
				label: 'Dispersion',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.55
			},
			{
				key: 'ghosts',
				label: 'Ghosts',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.38
			},
			{
				key: 'edgeGlint',
				label: 'Edge Glint',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.55
			},
			{
				key: 'angle',
				label: 'Angle',
				kind: 'slider',
				min: -180,
				max: 180,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: 0,
				advanced: true
			},
			{
				key: 'twist',
				label: 'Twist',
				kind: 'slider',
				min: -2,
				max: 2,
				step: 0.05,
				decimals: 2,
				defaultValue: 0.45,
				advanced: true
			},
			{
				key: 'centerX',
				label: 'Center X',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.5,
				advanced: true
			},
			{
				key: 'centerY',
				label: 'Center Y',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.5,
				advanced: true
			}
		]
	},

	// --- 4. STYLIZE & ARTISTIC ---
	{
		id: 'kuwahara',
		name: 'Anisotropic Oil Paint',
		shortName: 'Oil Paint',
		category: 'stylize',
		tier: 'modern',
		params: [
			{
				key: 'radius',
				label: 'Brush Size',
				kind: 'slider',
				min: 2,
				max: 9,
				step: 1,
				unit: 'px',
				decimals: 0,
				defaultValue: 5
			},
			{
				key: 'scale',
				label: 'Brush Scale',
				kind: 'slider',
				min: 0.5,
				max: 5,
				step: 0.1,
				curve: 1.6,
				unit: '×',
				decimals: 1,
				defaultValue: 1.2
			},
			{
				key: 'sharpness',
				label: 'Crispness',
				kind: 'slider',
				min: 1,
				max: 12,
				step: 0.5,
				decimals: 1,
				defaultValue: 6
			},
			{
				key: 'saturation',
				label: 'Pigment',
				kind: 'slider',
				min: 0.5,
				max: 1.8,
				step: 0.05,
				decimals: 2,
				defaultValue: 1.15
			},
			{
				key: 'impasto',
				label: 'Impasto Relief',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.28,
				advanced: true
			},
			{
				key: 'canvasTooth',
				label: 'Canvas Tooth',
				kind: 'slider',
				min: 0,
				max: 0.6,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.14,
				advanced: true
			}
		]
	},
	{
		id: 'halftone',
		name: 'CMYK / Screen Halftone',
		shortName: 'Halftone',
		category: 'stylize',
		tier: 'classic',
		params: [
			{
				key: 'mode',
				label: 'Screen',
				kind: 'select',
				options: [
					{ value: 0, label: 'CMYK 4-Plate' },
					{ value: 1, label: 'Mono Dots' },
					{ value: 2, label: 'Engrave Lines' }
				],
				defaultValue: 0
			},
			{
				key: 'dotShape',
				label: 'Dot Shape',
				kind: 'select',
				options: [
					{ value: 0, label: 'Round' },
					{ value: 1, label: 'Diamond' },
					{ value: 2, label: 'Line' },
					{ value: 3, label: 'Cross' }
				],
				defaultValue: 0
			},
			{
				key: 'dotSize',
				label: 'Pitch',
				kind: 'slider',
				min: 3,
				max: 64,
				step: 0.5,
				curve: 1.7,
				unit: 'px',
				decimals: 1,
				defaultValue: 8
			},
			{
				key: 'angle',
				label: 'Angle',
				kind: 'slider',
				min: 0,
				max: 90,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: 15
			},
			{
				key: 'contrast',
				label: 'Contrast',
				kind: 'slider',
				min: 0.5,
				max: 2,
				step: 0.05,
				decimals: 2,
				defaultValue: 1.1,
				advanced: true
			},
			{
				key: 'paperColor',
				label: 'Paper',
				kind: 'color',
				defaultValue: '#f7f3eb',
				advanced: true
			}
		]
	},
	{
		id: 'risograph',
		name: 'Risograph Duotone',
		shortName: 'Risograph',
		category: 'stylize',
		tier: 'modern',
		params: [
			{
				key: 'inkA',
				label: 'Dark Ink',
				kind: 'color',
				defaultValue: '#221b16'
			},
			{
				key: 'inkB',
				label: 'Accent Ink',
				kind: 'color',
				defaultValue: '#c4681e'
			},
			{
				key: 'paper',
				label: 'Paper',
				kind: 'color',
				defaultValue: '#f4efe6'
			},
			{
				key: 'misalign',
				label: 'Misregister',
				kind: 'slider',
				min: 0,
				max: 32,
				step: 0.5,
				curve: 1.5,
				unit: 'px',
				decimals: 1,
				defaultValue: 3.5
			},
			{
				key: 'grain',
				label: 'Ink Grain',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.45,
				advanced: true
			},
			{
				key: 'scale',
				label: 'Grain Scale',
				kind: 'slider',
				min: 0.5,
				max: 8,
				step: 0.1,
				curve: 1.6,
				unit: '×',
				decimals: 1,
				defaultValue: 1.8,
				advanced: true
			}
		]
	},
	{
		id: 'mosaic',
		name: 'Mosaic & Pixel Art',
		shortName: 'Pixel / Mosaic',
		category: 'stylize',
		tier: 'classic',
		params: [
			{
				key: 'style',
				label: 'Style',
				kind: 'select',
				options: [
					{ value: 0, label: 'Pixel Art' },
					{ value: 1, label: 'Hexagon' },
					{ value: 2, label: 'Voronoi Crystal' },
					{ value: 3, label: 'Diamond Tile' }
				],
				defaultValue: 0
			},
			{
				key: 'cellSize',
				label: 'Pixel Size',
				kind: 'slider',
				min: 2,
				max: 128,
				step: 1,
				curve: 1.8,
				unit: 'px',
				decimals: 0,
				defaultValue: 8
			},
			{
				key: 'palette',
				label: 'Palette',
				kind: 'select',
				options: [
					{ value: 0, label: 'Full Color' },
					{ value: 1, label: 'Quantized' },
					{ value: 2, label: 'GameBoy 4' },
					{ value: 3, label: 'PICO-8 16' },
					{ value: 4, label: 'NES Warm 16' },
					{ value: 5, label: 'Atelier Écru 8' },
					{ value: 6, label: '1-Bit Ink' }
				],
				defaultValue: 1
			},
			{
				key: 'colorSteps',
				label: 'Color Depth',
				kind: 'slider',
				min: 2,
				max: 24,
				step: 1,
				decimals: 0,
				defaultValue: 8
			},
			{
				key: 'dither',
				label: 'Bayer Dither',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.18,
				advanced: true
			},
			{
				key: 'sampling',
				label: 'Sampling',
				kind: 'select',
				options: [
					{ value: 0, label: 'Area Avg' },
					{ value: 1, label: 'Nearest' }
				],
				defaultValue: 0,
				advanced: true
			},
			{
				key: 'edgeDarken',
				label: 'Grid / Edge',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.1,
				advanced: true
			},
			{
				key: 'crispness',
				label: 'Pixel Pop',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.2,
				advanced: true
			}
		]
	},
	{
		id: 'ink-sketch',
		name: 'Ink Sketch (DoG)',
		shortName: 'Ink Sketch',
		category: 'stylize',
		tier: 'modern',
		params: [
			{
				key: 'radius',
				label: 'Line Width',
				kind: 'slider',
				min: 1,
				max: 16,
				step: 0.25,
				curve: 1.5,
				unit: 'px',
				decimals: 2,
				defaultValue: 2.2
			},
			{
				key: 'threshold',
				label: 'Threshold',
				kind: 'slider',
				min: 0.02,
				max: 0.6,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.12
			},
			{
				key: 'detail',
				label: 'Sensitivity',
				kind: 'slider',
				min: 0.5,
				max: 5,
				step: 0.1,
				decimals: 1,
				defaultValue: 2.2
			},
			{
				key: 'paperMix',
				label: 'Color Wash',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.18
			},
			{
				key: 'hatching',
				label: 'Cross-Hatch',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.35,
				advanced: true
			},
			{
				key: 'hatchAngle',
				label: 'Hatch Angle',
				kind: 'slider',
				min: 0,
				max: 180,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: 45,
				advanced: true
			},
			{
				key: 'hatchScale',
				label: 'Hatch Scale',
				kind: 'slider',
				min: 0.5,
				max: 6,
				step: 0.1,
				curve: 1.6,
				unit: '×',
				decimals: 1,
				defaultValue: 1.5,
				advanced: true
			},
			{
				key: 'inkColor',
				label: 'Ink',
				kind: 'color',
				defaultValue: '#221b16',
				advanced: true
			},
			{
				key: 'paperColor',
				label: 'Paper',
				kind: 'color',
				defaultValue: '#f7f2e8',
				advanced: true
			}
		]
	},
	{
		id: 'dither',
		name: 'Ordered Bayer Dither',
		shortName: 'Dither',
		category: 'stylize',
		tier: 'modern',
		params: [
			{
				key: 'palette',
				label: 'Palette',
				kind: 'select',
				options: [
					{ value: 0, label: 'Color Quantized' },
					{ value: 1, label: '1-Bit Mono' },
					{ value: 2, label: 'Copper Écru' }
				],
				defaultValue: 0
			},
			{
				key: 'levels',
				label: 'Levels',
				kind: 'slider',
				min: 2,
				max: 16,
				step: 1,
				decimals: 0,
				defaultValue: 4
			},
			{
				key: 'scale',
				label: 'Pixel Scale',
				kind: 'slider',
				min: 1,
				max: 24,
				step: 1,
				curve: 1.7,
				unit: '×',
				decimals: 0,
				defaultValue: 2
			}
		]
	},
	{
		id: 'emboss',
		name: 'Relief Emboss',
		shortName: 'Emboss',
		category: 'stylize',
		tier: 'classic',
		params: [
			{
				key: 'depth',
				label: 'Depth',
				kind: 'slider',
				min: 0.2,
				max: 5,
				step: 0.1,
				decimals: 1,
				defaultValue: 1.8
			},
			{
				key: 'scale',
				label: 'Bevel Width',
				kind: 'slider',
				min: 0.5,
				max: 16,
				step: 0.25,
				curve: 1.7,
				unit: 'px',
				decimals: 1,
				defaultValue: 2.5
			},
			{
				key: 'angle',
				label: 'Light Angle',
				kind: 'slider',
				min: 0,
				max: 360,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: 135
			},
			{
				key: 'blendOriginal',
				label: 'Keep Color',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.35
			}
		]
	},
	{
		id: 'watercolor',
		name: 'Watercolor Wash',
		shortName: 'Watercolor',
		category: 'stylize',
		tier: 'modern',
		params: [
			{
				key: 'scale',
				label: 'Wash Scale',
				kind: 'slider',
				min: 0.4,
				max: 5,
				step: 0.1,
				curve: 1.6,
				unit: '×',
				decimals: 1,
				defaultValue: 1.2
			},
			{
				key: 'bleed',
				label: 'Pigment Bleed',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.55
			},
			{
				key: 'edgeDarken',
				label: 'Wet Edge',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.58
			},
			{
				key: 'paperGrain',
				label: 'Paper Tooth',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.42
			},
			{
				key: 'granulation',
				label: 'Granulation',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.35,
				advanced: true
			},
			{
				key: 'paperColor',
				label: 'Paper',
				kind: 'color',
				defaultValue: '#f6f1e6',
				advanced: true
			}
		]
	},
	{
		id: 'stained-glass',
		name: 'Stained Glass / Lead',
		shortName: 'Stained Glass',
		category: 'stylize',
		tier: 'classic',
		params: [
			{
				key: 'cellSize',
				label: 'Pane Size',
				kind: 'slider',
				min: 8,
				max: 160,
				step: 1,
				curve: 1.7,
				unit: 'px',
				decimals: 0,
				defaultValue: 26
			},
			{
				key: 'leadWidth',
				label: 'Lead Width',
				kind: 'slider',
				min: 0.02,
				max: 0.25,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.09
			},
			{
				key: 'glow',
				label: 'Backlight',
				kind: 'slider',
				min: 0,
				max: 1.2,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.48
			},
			{
				key: 'bevel',
				label: 'Glass Bevel',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.4,
				advanced: true
			},
			{
				key: 'leadColor',
				label: 'Lead Came',
				kind: 'color',
				defaultValue: '#191410',
				advanced: true
			}
		]
	},
	{
		id: 'ascii-art',
		name: 'ASCII / Block Art',
		shortName: 'ASCII Art',
		category: 'stylize',
		tier: 'modern',
		params: [
			{
				key: 'style',
				label: 'Glyph Set',
				kind: 'select',
				options: [
					{ value: 0, label: 'ASCII Density' },
					{ value: 1, label: 'Block Shade' },
					{ value: 2, label: 'Braille Dots' }
				],
				defaultValue: 0
			},
			{
				key: 'cellSize',
				label: 'Glyph Size',
				kind: 'slider',
				min: 4,
				max: 64,
				step: 1,
				curve: 1.6,
				unit: 'px',
				decimals: 0,
				defaultValue: 9
			},
			{
				key: 'colorMix',
				label: 'Source Color',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.72
			},
			{
				key: 'inkColor',
				label: 'Glyph Tint',
				kind: 'color',
				defaultValue: '#d87a2e',
				advanced: true
			},
			{
				key: 'bgColor',
				label: 'Paper / Screen',
				kind: 'color',
				defaultValue: '#14100d',
				advanced: true
			}
		]
	},
	{
		id: 'solarize',
		name: 'Darkroom Solarize',
		shortName: 'Solarize',
		category: 'stylize',
		tier: 'classic',
		params: [
			{
				key: 'threshold',
				label: 'Sabattier Peak',
				kind: 'slider',
				min: 0.1,
				max: 0.9,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.5
			},
			{
				key: 'contrast',
				label: 'Silver Curve',
				kind: 'slider',
				min: 0.5,
				max: 2.2,
				step: 0.05,
				decimals: 2,
				defaultValue: 1.25
			},
			{
				key: 'colorKeep',
				label: 'Color Retain',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.65
			},
			{
				key: 'tintColor',
				label: 'Silver Tint',
				kind: 'color',
				defaultValue: '#d48b4b',
				advanced: true
			}
		]
	},

	// --- 5. NOISE & FILM ---
	{
		id: 'film-grain',
		name: 'Organic Silver Grain',
		shortName: 'Film Grain',
		category: 'film',
		tier: 'classic',
		params: [
			{
				key: 'amount',
				label: 'Amount',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.32
			},
			{
				key: 'size',
				label: 'Grain Scale',
				kind: 'slider',
				min: 1,
				max: 12,
				step: 0.1,
				curve: 1.7,
				unit: '×',
				decimals: 1,
				defaultValue: 1.5
			},
			{
				key: 'chroma',
				label: 'Color Grain',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.2
			}
		]
	},
	{
		id: 'chromatic-aberration',
		name: 'Optical Chromatic Shift',
		shortName: 'Chromatic',
		category: 'film',
		tier: 'modern',
		params: [
			{
				key: 'amount',
				label: 'Shift',
				kind: 'slider',
				min: 0,
				max: 24,
				step: 0.5,
				unit: 'px',
				decimals: 1,
				defaultValue: 6
			},
			{
				key: 'radial',
				label: 'Radial Lens',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.85
			},
			{
				key: 'angle',
				label: 'Lateral Angle',
				kind: 'slider',
				min: 0,
				max: 360,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: 0
			}
		]
	},
	{
		id: 'lens-vignette',
		name: 'Optical Lens Vignette',
		shortName: 'Vignette',
		category: 'film',
		tier: 'classic',
		params: [
			{
				key: 'amount',
				label: 'Amount',
				kind: 'slider',
				min: -1,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.45
			},
			{
				key: 'midpoint',
				label: 'Midpoint',
				kind: 'slider',
				min: 0.15,
				max: 0.9,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.52
			},
			{
				key: 'feather',
				label: 'Feather',
				kind: 'slider',
				min: 0.1,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.55
			},
			{
				key: 'roundness',
				label: 'Roundness',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.65
			}
		]
	},
	{
		id: 'infrared-aero',
		name: 'Infrared Aerochrome',
		shortName: 'Infrared',
		category: 'film',
		tier: 'modern',
		params: [
			{
				key: 'mode',
				label: 'Film Stock',
				kind: 'select',
				options: [
					{ value: 0, label: 'Aerochrome Red' },
					{ value: 1, label: '720nm Gold' },
					{ value: 2, label: '850nm Silver IR' }
				],
				defaultValue: 0
			},
			{
				key: 'foliageShift',
				label: 'IR Foliage',
				kind: 'slider',
				min: 0,
				max: 1.5,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.92
			},
			{
				key: 'skyDarken',
				label: 'Sky Deepen',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.55
			},
			{
				key: 'woodGlow',
				label: 'Wood Glow',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.32,
				advanced: true
			}
		]
	},
	{
		id: 'light-leak',
		name: 'Analog Light Leak',
		shortName: 'Light Leak',
		category: 'film',
		tier: 'modern',
		params: [
			{
				key: 'intensity',
				label: 'Exposure',
				kind: 'slider',
				min: 0,
				max: 1.5,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.72
			},
			{
				key: 'angle',
				label: 'Edge Angle',
				kind: 'slider',
				min: 0,
				max: 360,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: 28
			},
			{
				key: 'spread',
				label: 'Spread',
				kind: 'slider',
				min: 0.15,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.52
			},
			{
				key: 'colorA',
				label: 'Core Burn',
				kind: 'color',
				defaultValue: '#e85d22'
			},
			{
				key: 'colorB',
				label: 'Flare Edge',
				kind: 'color',
				defaultValue: '#f4b459',
				advanced: true
			},
			{
				key: 'seed',
				label: 'Pattern',
				kind: 'slider',
				min: 0,
				max: 50,
				step: 1,
				decimals: 0,
				defaultValue: 12,
				advanced: true
			}
		]
	},

	// --- 6. 3D GEOMETRY-AWARE (IMAGELAB EXCLUSIVE) ---
	{
		id: 'toon-3d',
		name: '3D Normal Cel / Toon Ink',
		shortName: '3D Toon',
		category: 'geometry-3d',
		tier: '3d',
		usesNormals: true,
		params: [
			{
				key: 'shadeMode',
				label: 'Shading',
				kind: 'select',
				options: [
					{ value: 0, label: 'Soft Cel' },
					{ value: 1, label: 'Hard Cut' },
					{ value: 2, label: 'Hatch Shadows' }
				],
				defaultValue: 0
			},
			{
				key: 'bands',
				label: 'Cel Bands',
				kind: 'slider',
				min: 2,
				max: 8,
				step: 1,
				decimals: 0,
				defaultValue: 4
			},
			{
				key: 'edgeStrength',
				label: 'Contour Ink',
				kind: 'slider',
				min: 0,
				max: 2,
				step: 0.05,
				decimals: 2,
				defaultValue: 1.05
			},
			{
				key: 'edgeThreshold',
				label: 'Sensitivity',
				kind: 'slider',
				min: 0.05,
				max: 0.7,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.22
			},
			{
				key: 'lineScale',
				label: 'Line Width',
				kind: 'slider',
				min: 0.5,
				max: 6,
				step: 0.1,
				curve: 1.6,
				unit: '×',
				decimals: 1,
				defaultValue: 1.25
			},
			{
				key: 'rimLight',
				label: 'Rim Highlight',
				kind: 'slider',
				min: 0,
				max: 1.5,
				step: 0.05,
				decimals: 2,
				defaultValue: 0.35,
				advanced: true
			},
			{
				key: 'inkColor',
				label: 'Ink',
				kind: 'color',
				defaultValue: '#1b1410',
				advanced: true
			},
			{
				key: 'shadowTint',
				label: 'Shadow Tint',
				kind: 'color',
				defaultValue: '#352720',
				advanced: true
			}
		]
	},
	{
		id: 'iridescence-3d',
		name: 'Thin-Film Iridescence',
		shortName: 'Iridescence',
		category: 'geometry-3d',
		tier: '3d',
		usesNormals: true,
		params: [
			{
				key: 'strength',
				label: 'Intensity',
				kind: 'slider',
				min: 0,
				max: 1.5,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.72
			},
			{
				key: 'thickness',
				label: 'Film Shift',
				kind: 'slider',
				min: 0.2,
				max: 3.5,
				step: 0.05,
				decimals: 2,
				defaultValue: 1.4
			},
			{
				key: 'phase',
				label: 'Hue Phase',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.15
			},
			{
				key: 'fresnelPower',
				label: 'Fresnel',
				kind: 'slider',
				min: 1,
				max: 5,
				step: 0.1,
				decimals: 1,
				defaultValue: 2.2
			}
		]
	},
	{
		id: 'fresnel-rim-3d',
		name: '3D Fresnel Rim Glow',
		shortName: '3D Rim Glow',
		category: 'geometry-3d',
		tier: '3d',
		usesNormals: true,
		params: [
			{
				key: 'intensity',
				label: 'Intensity',
				kind: 'slider',
				min: 0,
				max: 2.5,
				step: 0.05,
				decimals: 2,
				defaultValue: 1.15
			},
			{
				key: 'power',
				label: 'Tightness',
				kind: 'slider',
				min: 1,
				max: 6,
				step: 0.1,
				decimals: 1,
				defaultValue: 2.6
			},
			{
				key: 'angle',
				label: 'Light Angle',
				kind: 'slider',
				min: 0,
				max: 360,
				step: 1,
				unit: '°',
				decimals: 0,
				defaultValue: 35
			},
			{
				key: 'rimColor',
				label: 'Rim Color',
				kind: 'color',
				defaultValue: '#f09a46'
			},
			{
				key: 'wrap',
				label: 'Directional',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.45,
				advanced: true
			}
		]
	},
	{
		id: 'depth-haze',
		name: 'Depth Atmospheric Haze',
		shortName: 'Depth Haze',
		category: 'geometry-3d',
		tier: '3d',
		usesDepth: true,
		params: [
			{
				key: 'density',
				label: 'Density',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.58
			},
			{
				key: 'start',
				label: 'Start Depth',
				kind: 'slider',
				min: 0,
				max: 0.9,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.25
			},
			{
				key: 'falloff',
				label: 'Curve',
				kind: 'slider',
				min: 0.4,
				max: 3,
				step: 0.05,
				decimals: 2,
				defaultValue: 1.25
			},
			{
				key: 'hazeColor',
				label: 'Mist Color',
				kind: 'color',
				defaultValue: '#e6d8c3'
			}
		]
	},
	{
		id: 'depth-bokeh',
		name: 'Depth-Aware Bokeh',
		shortName: 'Depth Bokeh',
		category: 'geometry-3d',
		tier: '3d',
		usesDepth: true,
		params: [
			{
				key: 'focusDepth',
				label: 'Focus Plane',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.72
			},
			{
				key: 'aperture',
				label: 'Aperture',
				kind: 'slider',
				min: 0.95,
				max: 22,
				step: 0.05,
				curve: 2.2,
				prefix: 'f/',
				decimals: 1,
				defaultValue: 2.0
			},
			{
				key: 'maxBlur',
				label: 'Max Blur',
				kind: 'slider',
				min: 2,
				max: 64,
				step: 1,
				unit: 'px',
				decimals: 0,
				defaultValue: 20
			},
			{
				key: 'highlightPop',
				label: 'Bokeh Pop',
				kind: 'slider',
				min: 0,
				max: 1,
				step: 0.02,
				decimals: 2,
				defaultValue: 0.35
			},
			{
				key: 'bokehShape',
				label: 'Iris Shape',
				kind: 'select',
				options: [
					{ value: 0, label: 'Circular' },
					{ value: 1, label: 'Hexagon 6' },
					{ value: 2, label: 'Octagon 8' },
					{ value: 3, label: 'Anamorphic' }
				],
				defaultValue: 0,
				advanced: true
			},
			{
				key: 'focusRange',
				label: 'Focus Slab',
				kind: 'slider',
				min: 0,
				max: 0.35,
				step: 0.01,
				decimals: 2,
				defaultValue: 0.04,
				advanced: true
			}
		]
	}
]

const CATALOG_MAP = new Map<LayerFilterId, FilterCatalogEntry>(
	FILTER_CATALOG.map((entry) => [entry.id, entry])
)

export function getFilterCatalogEntry(id: LayerFilterId): FilterCatalogEntry {
	return CATALOG_MAP.get(id) ?? FILTER_CATALOG[0]!
}

export function getFiltersByCategory(category: LayerFilterCategory): FilterCatalogEntry[] {
	return FILTER_CATALOG.filter((f) => f.category === category)
}

export function getDefaultFilterParams(id: LayerFilterId): Record<string, number | string> {
	const entry = getFilterCatalogEntry(id)
	const out: Record<string, number | string> = {}
	for (const p of entry.params) {
		out[p.key] = p.defaultValue
	}
	return out
}

export function createLayerFilterNode(
	id: LayerFilterId,
	nodeId: string,
	overrides?: Record<string, number | string>
): LayerFilterNode {
	const entry = getFilterCatalogEntry(id)
	return {
		id: nodeId,
		type: id,
		enabled: true,
		opacity: entry.defaultOpacity ?? 1,
		blendMode: entry.defaultBlendMode ?? 'normal',
		params: {
			...getDefaultFilterParams(id),
			...(overrides ?? {})
		}
	}
}

export function hasActiveLayerFilters(filters?: LayerFilterNode[]): boolean {
	if (!filters || filters.length === 0) return false
	return filters.some((f) => f.enabled && f.opacity > 0.001)
}

export function readFilterNum(node: LayerFilterNode, key: string, fallback: number): number {
	const raw = node.params[key]
	return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback
}

export function readFilterColor(node: LayerFilterNode, key: string, fallback: string): string {
	const raw = node.params[key]
	return typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw) ? raw : fallback
}

/**
 * Pure helper: duplicates `layerId` right above itself with ONLY `filterId` enabled (live & non-destructive),
 * while disabling `filterId` on the source layer so masking or blend-mode compositing works immediately.
 */
export function extractLayerFilterIntoCopy(
	layers: ReadonlyArray<Layer>,
	layerId: string,
	filterId: string,
	opts?: { clippedToBelow?: boolean }
): { layers: Layer[]; newLayerId: string; newFilterId: string; shortName: string } | null {
	const srcIdx = layers.findIndex((l) => l.id === layerId)
	if (srcIdx === -1) return null
	const srcLayer = layers[srcIdx]!
	const targetFilter = srcLayer.filters?.find((f) => f.id === filterId)
	if (!targetFilter) return null

	const entry = getFilterCatalogEntry(targetFilter.type)
	const newLayerId = makeId('layer')
	const newFilterId = makeId('flt')

	const extractedFilter: LayerFilterNode = {
		...structuredClone(targetFilter),
		id: newFilterId,
		enabled: true
	}

	const forkedLayer: Layer = structuredClone(srcLayer)
	forkedLayer.id = newLayerId
	forkedLayer.name = nextDerivedLayerName(srcLayer.name, entry.shortName, layers)
	forkedLayer.visible = true
	forkedLayer.locked = false
	forkedLayer.filters = [extractedFilter]
	if (opts?.clippedToBelow) {
		forkedLayer.clippedToBelow = true
		// Keep source layer's mask as single source of truth so a new mask targets only the effect.
		forkedLayer.maskDataUrl = undefined
		forkedLayer.maskMode = undefined
		forkedLayer.maskInverted = false
		forkedLayer.maskFeather = 0
		forkedLayer.maskDisabled = undefined
		forkedLayer.maskDensity = undefined
	}
	const mods = new Set(forkedLayer.enabledModules ?? [])
	mods.add('filters')
	forkedLayer.enabledModules = Array.from(mods)

	const updatedSource: Layer = {
		...srcLayer,
		filters: srcLayer.filters?.map((f) => (f.id === filterId ? { ...f, enabled: false } : f))
	}

	const nextLayers = [...layers]
	nextLayers[srcIdx] = updatedSource
	nextLayers.splice(srcIdx + 1, 0, forkedLayer)

	return { layers: nextLayers, newLayerId, newFilterId, shortName: entry.shortName }
}
