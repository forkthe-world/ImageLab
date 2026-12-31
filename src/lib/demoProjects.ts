// Demo Project Builders
// ---------------------
// Description: Loads real pre-generated Nano Banana 3 assets from public/demo/ into StudioDocuments.

import {
	arrangeEditorialPages,
	buildVectorSceneFromTableSpec,
	computeTableDimensions,
	createDefaultMasterPage,
	createDefaultPictureFrameSpec,
	createDefaultPrintSettings,
	createDefaultStoryFrameSpec,
	createDefaultTableSpec,
	createStoryFromText,
	DEFAULT_CHARACTER_STYLES,
	DEFAULT_FLATPLAN_SECTIONS,
	DEFAULT_PARAGRAPH_STYLES,
	parseDataMergeSource,
	SAMPLE_DATA_MERGE_CSV
} from './editorial'
import { detId } from './id'
import {
	createDefaultFxItem,
	type BevelFxItem,
	type DepthGroundShadowFxItem,
	type DropShadowFxItem,
	type FoilShimmerFxItem,
	type LiquidGlassFxItem,
	type LongShadowFxItem,
	type NeonTubeFxItem,
	type StickerDiecutFxItem,
	type StrokeFxItem
} from './layerFx/fxSchema'
import { fetchAssetAsDataUrl } from './localFiles'
import { computeCanvasDims } from './pricing'
import {
	buildDefaultGraphSpec,
	buildGraphVectorScene,
	serializeVectorSceneToSvg,
	shapeSpecToVectorScene
} from './vector'
import type {
	ArtboardSpec,
	AspectRatio,
	ColorAdjustments,
	DepthFxSettings,
	Layer,
	PostFilterSettings,
	RelightSettings,
	ResolutionTier,
	StudioDocument
} from './types'

export const DEFAULT_ADJUSTMENTS: ColorAdjustments = {
	exposure: 0,
	contrast: 0,
	saturation: 0,
	temperature: 0,
	tint: 0,
	vignette: 0,
	highlights: 0,
	shadows: 0,
	whites: 0,
	blacks: 0,
	clarity: 0,
	dehaze: 0,
	shadowTint: [0, 0],
	midtoneTint: [0, 0],
	highlightTint: [0, 0]
}

export const DEFAULT_POST_FX: PostFilterSettings = {
	filmGrain: 0,
	chromaticAberration: 0,
	halftone: 0,
	halftoneScale: 10,
	risograph: 0,
	paperEmboss: 0,
	bloom: 0
}

export function defaultRelight(enabled = false): RelightSettings {
	return {
		enabled,
		ambientIntensity: 0.42,
		ambientColor: '#efe9e1',
		roughness: 0.78,
		metallic: 0.0,
		normalStrength: 0.85,
		bumpFromDepth: false,
		flipNormalX: false,
		flipNormalY: false,
		depthHeightScale: 0.14,
		layerDepthSpread: 0.4,
		castShadows: true,
		shadowStrength: 0.45,
		shadowSoftness: 0.6,
		toneMapper: 'pbr-neutral',
		clearcoat: 0,
		clearcoatRoughness: 0.15,
		subsurface: 0,
		subsurfaceColor: '#ff6b4a',
		microBump: 0,
		selfShadowStrength: 0,
		ssaoStrength: 0,
		ssaoRadius: 8,
		lights: [
			{
				id: 'light-key',
				name: 'Soft Key',
				enabled: true,
				kind: 'point',
				x: 0.28,
				y: 0.24,
				z: 0.78,
				color: '#fff1e0',
				intensity: 1.25,
				radius: 1.85,
				specular: 0
			},
			{
				id: 'light-fill',
				name: 'Soft Fill',
				enabled: true,
				kind: 'directional',
				x: 0.82,
				y: 0.32,
				z: 0.85,
				color: '#dce8f8',
				intensity: 0.42,
				radius: 1.6,
				specular: 0
			}
		]
	}
}

export function defaultDepthFx(): DepthFxSettings {
	return {
		dofEnabled: false,
		focusDepth: 0.85,
		aperture: 0.45,
		maxBlurPx: 14,
		fogEnabled: false,
		fogColor: '#11151c',
		fogDensity: 0.25,
		fogStart: 0.35,
		parallaxEnabled: false,
		parallaxStrength: 18,
		parallaxX: 0,
		parallaxY: 0
	}
}

function makeStudioGradientDataUrl(width = 1024, height = 1024): string {
	if (typeof document === 'undefined') return ''
	const canvas = document.createElement('canvas')
	canvas.width = width
	canvas.height = height
	const ctx = canvas.getContext('2d')
	if (!ctx) return ''
	const grad = ctx.createRadialGradient(
		width * 0.48,
		height * 0.42,
		width * 0.06,
		width * 0.5,
		height * 0.5,
		width * 0.72
	)
	grad.addColorStop(0, '#272c36')
	grad.addColorStop(0.6, '#171a21')
	grad.addColorStop(1, '#0e1015')
	ctx.fillStyle = grad
	ctx.fillRect(0, 0, width, height)
	return canvas.toDataURL('image/png')
}

function makeRoundedGlassCardDataUrl(width = 640, height = 310, radius = 44): string {
	if (typeof document === 'undefined') return ''
	const canvas = document.createElement('canvas')
	canvas.width = width
	canvas.height = height
	const ctx = canvas.getContext('2d')
	if (!ctx) return ''
	const r = Math.min(radius, width * 0.5, height * 0.5)
	ctx.clearRect(0, 0, width, height)
	ctx.beginPath()
	ctx.moveTo(r, 0)
	ctx.lineTo(width - r, 0)
	ctx.quadraticCurveTo(width, 0, width, r)
	ctx.lineTo(width, height - r)
	ctx.quadraticCurveTo(width, height, width - r, height)
	ctx.lineTo(r, height)
	ctx.quadraticCurveTo(0, height, 0, height - r)
	ctx.lineTo(0, r)
	ctx.quadraticCurveTo(0, 0, r, 0)
	ctx.closePath()
	ctx.fillStyle = '#f4efe8'
	ctx.fill()
	return canvas.toDataURL('image/png')
}

export function createBlankDocument(
	name = 'Untitled Project',
	aspectRatio: AspectRatio = '1:1',
	tier: ResolutionTier = '1K',
	backgroundColor: string | 'transparent' = '#f6f3ec'
): StudioDocument {
	const { width, height } = computeCanvasDims(aspectRatio, tier)
	const relight = defaultRelight(false)
	const depthFx = defaultDepthFx()
	return {
		id: detId('doc', `${name}-${Date.now()}`),
		name,
		formatVersion: 1,
		width,
		height,
		aspectRatio,
		backgroundColor,
		layers: [],
		selectedLayerId: null,
		relight,
		depthFx,
		references: [],
		brandKit: {
			swatches: [
				{ id: 'sw-1', name: 'Copper', hex: '#c4681e' },
				{ id: 'sw-2', name: 'Ochre', hex: '#d99b52' },
				{ id: 'sw-3', name: 'Ecru Paper', hex: '#f6f3ec' }
			],
			fonts: ['DM Serif Display', 'Libre Baskerville', 'Raleway', 'Source Code Pro']
		},
		conversation: [],
		history: [
			{
				id: 'op-init',
				label: 'New Canvas',
				kind: 'create',
				timestamp: new Date().toISOString(),
				snapshot: {
					width,
					height,
					aspectRatio,
					backgroundColor,
					layers: [],
					selectedLayerId: null,
					relight,
					depthFx
				}
			}
		],
		historyIndex: 0,
		modifiedAt: Date.now()
	}
}

export async function createMugRelightDemo(): Promise<StudioDocument> {
	const [mug, normals, depth] = await Promise.all([
		fetchAssetAsDataUrl('/demo/mug-rgba.png'),
		fetchAssetAsDataUrl('/demo/mug-normals.png'),
		fetchAssetAsDataUrl('/demo/mug-depth.jpg')
	])
	const width = mug.width || 1024
	const height = mug.height || 1024
	const bgUrl = makeStudioGradientDataUrl(width, height)

	const layers: Layer[] = [
		{
			id: detId('mug', 'backdrop'),
			name: 'Studio Backdrop',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width,
			height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.92,
			srcDataUrl: bgUrl,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: detId('mug', 'title'),
			name: 'CERAMIC 03',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 0.24,
			blendMode: 'normal',
			x: Math.round(width * 0.08),
			y: Math.round(height * 0.09),
			width: Math.round(width * 0.84),
			height: Math.round(height * 0.24),
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.72,
			maskInverted: false,
			maskFeather: 0,
			textStyle: {
				text: 'CERAMIC 03',
				fontFamily: 'DM Serif Display',
				fontSize: 128,
				fontWeight: 400,
				italic: false,
				letterSpacing: 8,
				lineHeight: 1.05,
				color: '#eaecef',
				align: 'center',
				shadowBlur: 0,
				shadowColor: '#000000',
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: detId('mug', 'hero'),
			name: 'Ceramic Mug (RGBA + 3D Maps)',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width,
			height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.22,
			srcDataUrl: mug.dataUrl,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {
				normalDataUrl: normals.dataUrl,
				depthDataUrl: depth.dataUrl
			},
			aiMeta: {
				prompt: 'Glossy red ceramic coffee mug on transparent RGBA + 3D normals + metric depth',
				model: 'google/gemini-nano-banana-3',
				resolution: '1K',
				costUsd: 0.1116,
				createdAt: '2026-12-08T22:50:00Z'
			}
		}
	]

	const relight = defaultRelight(true)
	relight.toneMapper = 'agx'
	relight.roughness = 0.28
	relight.clearcoat = 0.42
	relight.clearcoatRoughness = 0.12
	relight.selfShadowStrength = 0.28
	relight.ssaoStrength = 0.22
	if (relight.lights[0]) relight.lights[0].specular = 0.65
	if (relight.lights[1]) relight.lights[1].specular = 0.4
	const depthFx = defaultDepthFx()

	return {
		id: detId('demo', 'mug-3d-relight'),
		name: 'Mug 3D Relight (NB3)',
		formatVersion: 1,
		width,
		height,
		aspectRatio: '1:1',
		backgroundColor: '#0e1015',
		layers,
		selectedLayerId: layers[2].id,
		relight,
		depthFx,
		references: [],
		brandKit: {
			swatches: [
				{ id: 'sw-red', name: 'Glaze Red', hex: '#c82822' },
				{ id: 'sw-cobalt', name: 'Rim Cobalt', hex: '#4c8dff' },
				{ id: 'sw-amber', name: 'Warm Key', hex: '#ffd9a8' }
			],
			fonts: ['DM Serif Display', 'Raleway', 'Source Code Pro']
		},
		conversation: [],
		history: [
			{
				id: 'op-mug-init',
				label: 'NB3 RGBA + 3D Maps',
				kind: 'ai-perception',
				timestamp: new Date().toISOString(),
				costUsd: 0.1116,
				snapshot: {
					width,
					height,
					aspectRatio: '1:1',
					backgroundColor: '#0e1015',
					layers: structuredClone(layers),
					selectedLayerId: layers[2].id,
					relight: structuredClone(relight),
					depthFx: structuredClone(depthFx)
				}
			}
		],
		historyIndex: 0,
		modifiedAt: Date.now()
	}
}

export async function createSolPosterDemo(): Promise<StudioDocument> {
	const [bg, cactus, textLayer] = await Promise.all([
		fetchAssetAsDataUrl('/demo/sol-bg.jpg'),
		fetchAssetAsDataUrl('/demo/sol-cactus.png'),
		fetchAssetAsDataUrl('/demo/sol-text.png')
	])
	const width = cactus.width || 1024
	const height = cactus.height || 1024

	const layers: Layer[] = [
		{
			id: detId('sol', 'wall'),
			name: 'Layer 0 · Sunlit Plaster Wall',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width,
			height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.9,
			srcDataUrl: bg.dataUrl,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: detId('sol', 'cactus'),
			name: 'Layer 1 · Cactus & Stool (RGBA)',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width,
			height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.35,
			srcDataUrl: cactus.dataUrl,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: detId('sol', 'sol-type'),
			name: 'Layer 2 · SOL Typography (RGBA)',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width,
			height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.15,
			srcDataUrl: textLayer.dataUrl,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		}
	]

	const relight = defaultRelight(false)
	const depthFx = defaultDepthFx()

	return {
		id: detId('demo', 'sol-3-layer'),
		name: 'SOL Poster (3-Layer NB3)',
		formatVersion: 1,
		width,
		height,
		aspectRatio: '1:1',
		backgroundColor: '#f6f3ec',
		layers,
		selectedLayerId: layers[1].id,
		relight,
		depthFx,
		references: [],
		brandKit: {
			swatches: [
				{ id: 'sw-sand', name: 'Sunlit Plaster', hex: '#d8c3a5' },
				{ id: 'sw-cactus', name: 'Cactus Green', hex: '#3d5a3c' },
				{ id: 'sw-ink', name: 'Poster Ink', hex: '#141414' }
			],
			fonts: ['DM Serif Display', 'Raleway']
		},
		conversation: [],
		history: [
			{
				id: 'op-sol-init',
				label: 'NB3 Explode ×3',
				kind: 'ai-explode',
				timestamp: new Date().toISOString(),
				costUsd: 0.1403,
				snapshot: {
					width,
					height,
					aspectRatio: '1:1',
					backgroundColor: '#f6f3ec',
					layers: structuredClone(layers),
					selectedLayerId: layers[1].id,
					relight: structuredClone(relight),
					depthFx: structuredClone(depthFx)
				}
			}
		],
		historyIndex: 0,
		modifiedAt: Date.now()
	}
}

export async function createNocturneNeonDemo(): Promise<StudioDocument> {
	const bg = await fetchAssetAsDataUrl('/demo/nocturne-bar.jpg')
	const width = bg.width || 1024
	const height = bg.height || 1024
	const cardW = Math.round(width * 0.66)
	const cardH = Math.round(height * 0.3)
	const cardX = Math.round((width - cardW) * 0.5)
	const cardY = Math.round(height * 0.35)
	const cardUrl = makeRoundedGlassCardDataUrl(cardW, cardH, 44)

	const glassFx: LiquidGlassFxItem = {
		...(createDefaultFxItem('liquid-glass', 'noc-lg') as LiquidGlassFxItem),
		frostBlur: 11,
		refraction: 24,
		bevelWidth: 36,
		dispersion: 0.42,
		tintColor: '#241913',
		tintOpacity: 0.24,
		specular: 0.68,
		useGlobalLight: true
	}
	const cardShadow: DropShadowFxItem = {
		...(createDefaultFxItem('drop-shadow', 'noc-card-ds') as DropShadowFxItem),
		color: '#080504',
		opacity: 0.56,
		distance: 18,
		size: 34,
		useGlobalLight: true
	}
	const neonFx: NeonTubeFxItem = {
		...(createDefaultFxItem('neon-tube', 'noc-neon') as NeonTubeFxItem),
		coreColor: '#fff5dc',
		outerColor: '#e58e45',
		coreWidth: 3.0,
		haloSize: 40,
		intensity: 1.35,
		tubeRim: 0.65,
		blendMode: 'screen'
	}
	const foilFx: FoilShimmerFxItem = {
		...(createDefaultFxItem('foil-shimmer', 'noc-foil') as FoilShimmerFxItem),
		palette: 'copper',
		anisotropy: 0.72,
		iridescence: 0.48,
		scale: 1.15,
		useGlobalLight: true
	}
	const foilBevel: BevelFxItem = {
		...(createDefaultFxItem('bevel', 'noc-bv') as BevelFxItem),
		size: 3,
		depth: 1.2,
		highlightOpacity: 0.65,
		shadowOpacity: 0.5
	}

	const layers: Layer[] = [
		{
			id: detId('noc', 'bar'),
			name: 'Layer 0 · Nocturne Listening Bar',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width,
			height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.92,
			srcDataUrl: bg.dataUrl,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: detId('noc', 'glass-card'),
			name: 'Frosted Glass Card (Liquid Glass)',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: cardX,
			y: cardY,
			width: cardW,
			height: cardH,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.48,
			srcDataUrl: cardUrl,
			maskInverted: false,
			maskFeather: 0,
			effects: {
				enabled: true,
				items: [glassFx, cardShadow]
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: detId('noc', 'neon-title'),
			name: 'ATELIER (Neon Tube)',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 1,
			fillOpacity: 0,
			blendMode: 'normal',
			x: cardX,
			y: cardY + Math.round(cardH * 0.14),
			width: cardW,
			height: Math.round(cardH * 0.52),
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.24,
			maskInverted: false,
			maskFeather: 0,
			textStyle: {
				text: 'ATELIER',
				fontFamily: 'DM Serif Display',
				fontSize: 108,
				fontWeight: 400,
				italic: false,
				letterSpacing: 12,
				lineHeight: 1.05,
				color: '#fff4da',
				align: 'center',
				shadowBlur: 0,
				shadowColor: '#000000',
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			effects: {
				enabled: true,
				items: [neonFx]
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: detId('noc', 'foil-sub'),
			name: 'NOCTURNE · 04 (Copper Foil)',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: cardX,
			y: cardY + Math.round(cardH * 0.68),
			width: cardW,
			height: Math.round(cardH * 0.22),
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.18,
			maskInverted: false,
			maskFeather: 0,
			textStyle: {
				text: 'NOCTURNE · 04',
				fontFamily: 'Raleway',
				fontSize: 28,
				fontWeight: 700,
				italic: false,
				letterSpacing: 10,
				lineHeight: 1.1,
				color: '#c4681e',
				align: 'center',
				shadowBlur: 0,
				shadowColor: '#000000',
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			effects: {
				enabled: true,
				items: [foilFx, foilBevel]
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		}
	]

	const relight = defaultRelight(false)
	const depthFx = defaultDepthFx()

	return {
		id: detId('demo', 'nocturne-neon-glass'),
		name: 'Nocturne Bar (Glass & Neon FX)',
		formatVersion: 1,
		width,
		height,
		aspectRatio: '1:1',
		backgroundColor: '#130f0c',
		globalLight: { angle: 128, altitude: 34 },
		layers,
		selectedLayerId: layers[1].id,
		relight,
		depthFx,
		references: [],
		brandKit: {
			swatches: [
				{ id: 'sw-noc-1', name: 'Warm Filament', hex: '#fff5dc' },
				{ id: 'sw-noc-2', name: 'Burnished Copper', hex: '#c4681e' },
				{ id: 'sw-noc-3', name: 'Rain Slate', hex: '#3e5c62' }
			],
			fonts: ['DM Serif Display', 'Raleway']
		},
		conversation: [],
		history: [
			{
				id: 'op-noc-init',
				label: 'FX Showcase: Glass + Neon',
				kind: 'create',
				timestamp: new Date().toISOString(),
				snapshot: {
					width,
					height,
					aspectRatio: '1:1',
					backgroundColor: '#130f0c',
					layers: structuredClone(layers),
					selectedLayerId: layers[1].id,
					relight: structuredClone(relight),
					depthFx: structuredClone(depthFx)
				}
			}
		],
		historyIndex: 0,
		modifiedAt: Date.now()
	}
}

export async function createFieldGuideStickerDemo(): Promise<StudioDocument> {
	const [linen, cam] = await Promise.all([
		fetchAssetAsDataUrl('/demo/desk-linen.jpg'),
		fetchAssetAsDataUrl('/demo/camera-cutout.png')
	])
	const width = linen.width || 1024
	const height = linen.height || 1024
	const camScale = 0.74
	const camW = cam.width || 1024
	const camH = cam.height || 1024
	const camX = Math.round((width - camW * camScale) * 0.5)
	const camY = Math.round(height * 0.17)

	const longShdwFx: LongShadowFxItem = {
		...(createDefaultFxItem('long-shadow', 'fg-ls') as LongShadowFxItem),
		mode: 'fade',
		color: '#8f7156',
		opacity: 0.44,
		length: 58,
		useGlobalLight: true
	}
	const stickerFx: StickerDiecutFxItem = {
		...(createDefaultFxItem('sticker-diecut', 'fg-stk') as StickerDiecutFxItem),
		borderColor: '#f8f4ed',
		borderWidth: 16,
		sheen: 0.3,
		curlAmount: 0.62,
		curlCorner: 'br'
	}
	const camDrop: DropShadowFxItem = {
		...(createDefaultFxItem('drop-shadow', 'fg-cam-ds') as DropShadowFxItem),
		color: '#231a13',
		opacity: 0.28,
		distance: 10,
		size: 18,
		useGlobalLight: true
	}
	const groundShadowPreset: DepthGroundShadowFxItem = {
		...(createDefaultFxItem('depth-ground-shadow', 'fg-cam-gs') as DepthGroundShadowFxItem),
		enabled: false,
		color: '#231a13',
		opacity: 0.42,
		stretch: 0.28,
		skew: 0.4,
		softness: 16,
		groundOffset: -110
	}
	const innerStroke: StrokeFxItem = {
		...(createDefaultFxItem('stroke', 'fg-st-1') as StrokeFxItem),
		color: '#f8f4ed',
		size: 7,
		position: 'outside',
		opacity: 1
	}
	const outerStroke: StrokeFxItem = {
		...(createDefaultFxItem('stroke', 'fg-st-2') as StrokeFxItem),
		color: '#c4681e',
		size: 11,
		position: 'outside',
		opacity: 1
	}
	const stampDrop: DropShadowFxItem = {
		...(createDefaultFxItem('drop-shadow', 'fg-st-ds') as DropShadowFxItem),
		color: '#1b1410',
		opacity: 0.26,
		distance: 5,
		size: 10,
		useGlobalLight: true
	}

	const layers: Layer[] = [
		{
			id: detId('fg', 'linen'),
			name: 'Layer 0 · Raw Linen Desk',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width,
			height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.92,
			srcDataUrl: linen.dataUrl,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: detId('fg', 'headline'),
			name: 'FIELD GUIDE (Long Shadow)',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: Math.round(width * 0.06),
			y: Math.round(height * 0.08),
			width: Math.round(width * 0.88),
			height: Math.round(height * 0.22),
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.62,
			maskInverted: false,
			maskFeather: 0,
			textStyle: {
				text: 'FIELD GUIDE',
				fontFamily: 'DM Serif Display',
				fontSize: 106,
				fontWeight: 400,
				italic: false,
				letterSpacing: 6,
				lineHeight: 1.05,
				color: '#251c16',
				align: 'center',
				shadowBlur: 0,
				shadowColor: '#000000',
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			effects: {
				enabled: true,
				items: [longShdwFx]
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: detId('fg', 'camera'),
			name: 'Rangefinder Camera (Sticker)',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: camX,
			y: camY,
			width: camW,
			height: camH,
			scaleX: camScale,
			scaleY: camScale,
			rotation: -3,
			zDepth: 0.28,
			srcDataUrl: cam.dataUrl,
			maskInverted: false,
			maskFeather: 0,
			effects: {
				enabled: true,
				items: [stickerFx, camDrop, groundShadowPreset]
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: detId('fg', 'stamp'),
			name: 'NO. 04 · 35MM (Double Stroke)',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: Math.round(width * 0.22),
			y: Math.round(height * 0.83),
			width: Math.round(width * 0.56),
			height: Math.round(height * 0.08),
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.18,
			maskInverted: false,
			maskFeather: 0,
			textStyle: {
				text: 'NO. 04 · 35MM',
				fontFamily: 'Source Code Pro',
				fontSize: 28,
				fontWeight: 700,
				italic: false,
				letterSpacing: 5,
				lineHeight: 1.1,
				color: '#251c16',
				align: 'center',
				shadowBlur: 0,
				shadowColor: '#000000',
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			effects: {
				enabled: true,
				items: [innerStroke, outerStroke, stampDrop]
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		}
	]

	const relight = defaultRelight(false)
	const depthFx = defaultDepthFx()

	return {
		id: detId('demo', 'field-guide-sticker'),
		name: 'Field Guide (Sticker & Print FX)',
		formatVersion: 1,
		width,
		height,
		aspectRatio: '1:1',
		backgroundColor: '#f6f3ec',
		globalLight: { angle: 132, altitude: 32 },
		layers,
		selectedLayerId: layers[2].id,
		relight,
		depthFx,
		references: [],
		brandKit: {
			swatches: [
				{ id: 'sw-fg-1', name: 'Raw Linen', hex: '#ece5d8' },
				{ id: 'sw-fg-2', name: 'Brushed Brass', hex: '#a98a58' },
				{ id: 'sw-fg-3', name: 'Burnished Copper', hex: '#c4681e' }
			],
			fonts: ['DM Serif Display', 'Source Code Pro']
		},
		conversation: [],
		history: [
			{
				id: 'op-fg-init',
				label: 'FX Showcase: Sticker + Print',
				kind: 'create',
				timestamp: new Date().toISOString(),
				snapshot: {
					width,
					height,
					aspectRatio: '1:1',
					backgroundColor: '#f6f3ec',
					layers: structuredClone(layers),
					selectedLayerId: layers[2].id,
					relight: structuredClone(relight),
					depthFx: structuredClone(depthFx)
				}
			}
		],
		historyIndex: 0,
		modifiedAt: Date.now()
	}
}

/**
 * Curated 4-page "Atelier Zine" print publication starter (100% local zero-cost assets):
 * - Page 1 (Cover): 3 mm bleed architectural band, framed studio hero, bold masthead (Master suppressed)
 * - Pages 2-3 (Facing Spread): A-Master folios (02/03), threaded 2-col Rich Story with 3-line Drop Cap
 *   wrapping around the SOL Cactus RGBA cutout via live Alpha-Silhouette Text Wrap
 * - Page 4 (Data & Spec): Live Atelier Écru Glass Vector Graph + Native Editorial Table + Sample Data Merge
 */
export async function createAtelierZineDemo(opts?: {
	skipAssetFetch?: boolean
}): Promise<StudioDocument> {
	const loadSafe = async (
		url: string
	): Promise<{ dataUrl: string; width: number; height: number }> => {
		if (opts?.skipAssetFetch || typeof fetch !== 'function' || typeof Image === 'undefined') {
			return { dataUrl: '', width: 1024, height: 1024 }
		}
		try {
			return await fetchAssetAsDataUrl(url)
		} catch {
			return { dataUrl: '', width: 1024, height: 1024 }
		}
	}

	const [cactus, mug, plaster] = await Promise.all([
		loadSafe('/demo/sol-cactus.png'),
		loadSafe('/demo/mug-rgba.png'),
		loadSafe('/demo/sol-bg.jpg')
	])

	const pageW = 1120
	const pageH = 1540
	const dpi = 300
	const bleedPx = 36 // 3 mm @ 300 DPI

	const printSettings = createDefaultPrintSettings({
		facingPages: true,
		rulerUnit: 'mm',
		bleedMm: { top: 3, bottom: 3, inside: 0, outside: 3 },
		defaultMarginsMm: { top: 14, bottom: 16, inside: 15, outside: 14 },
		defaultColumns: 2,
		defaultColumnGutterMm: 5,
		baselineGrid: { enabled: false, startMm: 14, incrementPt: 12, relativeTo: 'page' },
		showBleed: true,
		showMargins: true,
		showBaselineGrid: false,
		showTextThreads: true,
		signatureSize: 4,
		sections: DEFAULT_FLATPLAN_SECTIONS.map((s) => ({ ...s }))
	})

	const baseDocStub = {
		...createBlankDocument('Atelier Zine · Issue 04', '3:4', '1K', '#fbf8f3'),
		width: pageW,
		height: pageH,
		dpi,
		printSettings
	}
	const masterA = createDefaultMasterPage(baseDocStub, {
		prefix: 'A',
		name: 'A-Master',
		facing: false,
		includeStarterFolio: true
	})

	const rawPages: ArtboardSpec[] = [
		{
			id: 'zine-p1',
			name: 'Cover',
			x: 0,
			y: 0,
			width: pageW,
			height: pageH,
			backgroundColor: '#f7f2ea',
			masterPageId: null,
			flatplan: {
				sectionId: 'cover',
				status: 'ready',
				notes: 'Full-bleed architectural cover with copper rule and studio mug hero.',
				blocks: [
					{
						id: 'zb-1',
						kind: 'heading',
						x: 0.08,
						y: 0.07,
						w: 0.84,
						h: 0.16,
						label: 'ATELIER MASTHEAD'
					},
					{
						id: 'zb-2',
						kind: 'image',
						x: 0.12,
						y: 0.28,
						w: 0.76,
						h: 0.52,
						label: 'Cover Hero Frame'
					}
				]
			}
		},
		{
			id: 'zine-p2',
			name: 'Page 2 · Essay',
			x: 0,
			y: 0,
			width: pageW,
			height: pageH,
			backgroundColor: '#fbf8f3',
			masterPageId: masterA.id,
			flatplan: {
				sectionId: 'feature',
				status: 'ready',
				notes: '2-column editorial essay with 3-line Drop Cap threading across spine.',
				blocks: [
					{
						id: 'zb-3',
						kind: 'heading',
						x: 0.1,
						y: 0.09,
						w: 0.8,
						h: 0.12,
						label: 'Light on Paper'
					},
					{
						id: 'zb-4',
						kind: 'text',
						x: 0.1,
						y: 0.24,
						w: 0.8,
						h: 0.64,
						label: '2-Col Story (Part 1)'
					}
				]
			}
		},
		{
			id: 'zine-p3',
			name: 'Page 3 · Silhouette',
			x: 0,
			y: 0,
			width: pageW,
			height: pageH,
			backgroundColor: '#fbf8f3',
			masterPageId: masterA.id,
			flatplan: {
				sectionId: 'feature',
				status: 'ready',
				notes: 'Continuation story wrapping around SOL Cactus RGBA silhouette cutout.',
				blocks: [
					{
						id: 'zb-5',
						kind: 'text',
						x: 0.1,
						y: 0.1,
						w: 0.8,
						h: 0.56,
						label: 'Threaded Story (Cont.)'
					},
					{
						id: 'zb-6',
						kind: 'image',
						x: 0.44,
						y: 0.22,
						w: 0.46,
						h: 0.44,
						label: 'Cactus Alpha Wrap'
					}
				]
			}
		},
		{
			id: 'zine-p4',
			name: 'Page 4 · Data & Specs',
			x: 0,
			y: 0,
			width: pageW,
			height: pageH,
			backgroundColor: '#f8f4ec',
			masterPageId: masterA.id,
			flatplan: {
				sectionId: 'guide',
				status: 'ready',
				notes: 'Atelier Écru Glass Vector Graph + Native Editorial Press Specification Table.',
				blocks: [
					{
						id: 'zb-8',
						kind: 'graph',
						x: 0.1,
						y: 0.11,
						w: 0.8,
						h: 0.36,
						label: 'Edition Run Graph'
					},
					{
						id: 'zb-9',
						kind: 'table',
						x: 0.1,
						y: 0.53,
						w: 0.8,
						h: 0.32,
						label: 'Paper & Press Specs'
					}
				]
			}
		}
	]

	const arranged = arrangeEditorialPages(baseDocStub, {
		facingPages: true,
		pagesOverride: rawPages
	})
	const [p1, p2, p3, p4] = arranged.artboards as [
		ArtboardSpec,
		ArtboardSpec,
		ArtboardSpec,
		ArtboardSpec
	]

	const pStyles = DEFAULT_PARAGRAPH_STYLES.map((s) =>
		s.id === 'ps-body' ? { ...s, fontSize: 22, lineHeight: 1.54 } : { ...s }
	)
	const leadBodyStyle = {
		...pStyles.find((s) => s.id === 'ps-body')!,
		id: 'ps-lead-dropcap',
		name: 'Body · Drop Cap',
		dropCapLines: 3,
		dropCapChars: 1
	}
	const paragraphStyles = [...pStyles, leadBodyStyle]
	const characterStyles = DEFAULT_CHARACTER_STYLES.map((s) => ({ ...s }))

	const storyId = 'zine-story-feature'
	const storyFrame1Id = detId('zine', 'story-p2')
	const storyFrame2Id = detId('zine', 'story-p3')
	const essayStory = createStoryFromText(
		[
			'Craft begins where light meets uncoated cotton stock. Before a single sheet enters the offset press, every margin, column gutter, and baseline rhythm defines how the reader breathes through an issue.',
			'Traditional publishing forced makers to split their work across three disconnected suites: one for photo grading, another for vector diagrams, and a third for spreads and press marks. Each hand-off introduced flattened exports, broken links, and stale color profiles.',
			'By keeping raster darkroom layers, cubic Bézier illustrations, and threaded typography inside one local-first container, revisions stay effortless. Adjusting a portrait grade or refining a headline kerning pair updates the entire spread instantaneously with zero relinking.',
			'Facing spreads reward deliberate pacing. A dense two-column opening invites close reading on the verso page, while generous exterior margins give the thumb a quiet place to rest without crowding the ink.',
			'Master pages carry running folios, issue headers, and architectural rules cleanly across every signature while allowing single-click local overrides whenever a full-bleed photograph asks to breathe past the grid.',
			'Inside this unified studio, non-destructive cutouts, live glass charts, and rich stories share one coordinate space. Look across the spine to the right-hand page: the continuation frame flows naturally from column two without manual line breaks.',
			'Move the botanical cactus cutout anywhere across the continuation frame and every line of type immediately recalculates its path around the organic RGBA silhouette—hugging the terracotta pot, the ribbed stems, and the wooden stool with live optical margin alignment.',
			'Optical margin alignment quietly hangs quotation marks, hyphens, and serif terminals a fraction past the column edge so the eye perceives a straight vertical rail rather than a ragged mechanical fence. Combined with syllable hyphenation, narrow editorial columns hold even color from top to bottom without wide rivers of white space.',
			'Beneath the surface, the same WebGL2 compositor that drives 3D PBR ceramic relighting and linear Camera RAW development also evaluates a real-time 17×17×17 CMYK soft-proof lookup table. Designers can flip from screen sRGB to coated FOGRA39, uncoated FOGRA47, or newsprint stock in a single keypress without flattening a single layer.',
			'Paragraph and character style sheets enforce typographic discipline across forty-page catalogs and four-page studio zines alike. Change body leading, first-line indent, or drop-cap depth once and every threaded frame reflows in lockstep across the entire issue.',
			'When the layout locks, live ink-coverage heatmaps inspect every shadow for total area coverage limits, preflight catches missing bleeds or overset frames before press, and the pure-TypeScript PDF 1.7 writer outputs selectable or outlined vector typography complete with crop marks, registration targets, and exact three-millimeter bleed boxes.'
		].join('\n'),
		{
			id: storyId,
			name: 'Feature · Light on Paper',
			paragraphStyleId: 'ps-body',
			frameLayerIds: [storyFrame1Id, storyFrame2Id]
		}
	)
	if (essayStory.paragraphs[0]) {
		essayStory.paragraphs[0].paragraphStyleId = 'ps-lead-dropcap'
	}

	const coverBandW = pageW + bleedPx
	const coverBandH = 260 + bleedPx
	const coverBandScene = shapeSpecToVectorScene({
		kind: 'rect',
		width: coverBandW,
		height: coverBandH,
		fillColor: '#a85c24',
		fillOpacity: 1,
		strokeColor: 'none',
		strokeWidth: 0
	})

	const graphSpec = {
		...buildDefaultGraphSpec('column'),
		themeId: 'ecru-glass-satin' as const,
		title: 'Atelier Print Runs',
		subtitle: 'Copies per quarterly edition (Munken & Gmund stock)',
		headers: ['First Run', 'Reprint'],
		rows: [
			{ label: 'No. 01', values: [1200, 450] },
			{ label: 'No. 02', values: [1500, 600] },
			{ label: 'No. 03', values: [2000, 850] },
			{ label: 'No. 04', values: [2400, 900] }
		]
	}
	const graphW = 860
	const graphH = 510
	const graphScene = buildGraphVectorScene(graphSpec, graphW, graphH)

	const tableSpec = createDefaultTableSpec({
		themeId: 'atelier-ecru-glass',
		colWidths: [215, 255, 220, 170],
		rowHeights: [54, 48, 48, 48],
		fontSize: 18,
		headerFill: '#a85c24'
	})
	const tableDims = computeTableDimensions(tableSpec)
	const tableScene = buildVectorSceneFromTableSpec(tableSpec)

	const layers: Layer[] = [
		// --- PAGE 1: COVER ---
		{
			id: detId('zine', 'cover-band'),
			name: 'Cover · Copper Bleed Band',
			kind: 'svg',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: p1.x,
			y: p1.y - bleedPx,
			width: coverBandW,
			height: coverBandH,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.85,
			vectorScene: coverBandScene,
			svgMarkup: serializeVectorSceneToSvg(coverBandScene),
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: detId('zine', 'cover-masthead'),
			name: 'Cover · ATELIER Masthead',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: p1.x + 84,
			y: p1.y + 52,
			width: pageW - 168,
			height: 150,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.2,
			maskInverted: false,
			maskFeather: 0,
			textStyle: {
				text: 'ATELIER',
				fontFamily: 'DM Serif Display',
				fontSize: 124,
				fontWeight: 400,
				italic: false,
				letterSpacing: 16,
				lineHeight: 1.0,
				color: '#fbf8f3',
				align: 'center',
				shadowBlur: 0,
				shadowColor: '#000000',
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: detId('zine', 'cover-sub'),
			name: 'Cover · Issue Subtitle',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 0.92,
			blendMode: 'normal',
			x: p1.x + 84,
			y: p1.y + 196,
			width: pageW - 168,
			height: 44,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.22,
			maskInverted: false,
			maskFeather: 0,
			textStyle: {
				text: 'ISSUE 04 · PRINT, LIGHT & VECTOR CRAFT',
				fontFamily: 'Source Code Pro',
				fontSize: 20,
				fontWeight: 600,
				italic: false,
				letterSpacing: 4,
				lineHeight: 1.2,
				color: '#f5e9dc',
				align: 'center',
				shadowBlur: 0,
				shadowColor: '#000000',
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		...(plaster.dataUrl
			? [
					{
						id: detId('zine', 'cover-hero'),
						name: 'Cover · Sunlit Studio Frame',
						kind: 'raster' as const,
						visible: true,
						locked: false,
						opacity: 1,
						blendMode: 'normal' as const,
						x: p1.x + 120,
						y: p1.y + 340,
						width: 880,
						height: 880,
						scaleX: 1,
						scaleY: 1,
						rotation: 0,
						zDepth: 0.6,
						srcDataUrl: plaster.dataUrl,
						frameSpec: createDefaultPictureFrameSpec({
							shape: 'rounded-rect',
							cornerRadius: 24,
							emptyPlaceholder: false,
							fitMode: 'fill-proportional'
						}),
						maskInverted: false,
						maskFeather: 0,
						adjustments: { ...DEFAULT_ADJUSTMENTS },
						perception: {}
					}
				]
			: []),
		...(mug.dataUrl
			? [
					{
						id: detId('zine', 'cover-mug'),
						name: 'Cover · Ceramic Mug Hero',
						kind: 'raster' as const,
						visible: true,
						locked: false,
						opacity: 1,
						blendMode: 'normal' as const,
						x: p1.x + 260,
						y: p1.y + 490,
						width: 600,
						height: 600,
						scaleX: 1,
						scaleY: 1,
						rotation: 0,
						zDepth: 0.35,
						srcDataUrl: mug.dataUrl,
						maskInverted: false,
						maskFeather: 0,
						adjustments: { ...DEFAULT_ADJUSTMENTS },
						perception: {}
					}
				]
			: []),
		{
			id: detId('zine', 'cover-colophon'),
			name: 'Cover · Bottom Line',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 0.85,
			blendMode: 'normal',
			x: p1.x + 120,
			y: p1.y + 1310,
			width: 880,
			height: 120,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.25,
			maskInverted: false,
			maskFeather: 0,
			textStyle: {
				text: 'OPEN LABS PRESS · 300 DPI · FOGRA39 READY',
				fontFamily: 'Raleway',
				fontSize: 22,
				fontWeight: 600,
				italic: false,
				letterSpacing: 3,
				lineHeight: 1.4,
				color: '#3a2f27',
				align: 'center',
				shadowBlur: 0,
				shadowColor: '#000000',
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},

		// --- PAGE 2: LEFT SPREAD — HEADLINE + THREADED STORY PART 1 ---
		{
			id: detId('zine', 'p2-heading'),
			name: 'P02 · Feature Title',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: p2.x + 120,
			y: p2.y + 145,
			width: pageW - 240,
			height: 170,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.25,
			maskInverted: false,
			maskFeather: 0,
			textStyle: {
				text: 'Light on Paper',
				fontFamily: 'DM Serif Display',
				fontSize: 92,
				fontWeight: 400,
				italic: false,
				letterSpacing: -1,
				lineHeight: 1.05,
				color: '#221b16',
				align: 'left',
				shadowBlur: 0,
				shadowColor: '#000000',
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: detId('zine', 'p2-deck'),
			name: 'P02 · Deck Subtitle',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: p2.x + 120,
			y: p2.y + 275,
			width: pageW - 240,
			height: 96,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.25,
			maskInverted: false,
			maskFeather: 0,
			textStyle: {
				text: 'Unifying photography, vector craft, and offset publishing in a single open studio.',
				fontFamily: 'Libre Baskerville',
				fontSize: 24,
				fontWeight: 400,
				italic: true,
				letterSpacing: 0,
				lineHeight: 1.4,
				color: '#594d43',
				align: 'left',
				shadowBlur: 0,
				shadowColor: '#000000',
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: storyFrame1Id,
			name: 'P02 · Threaded Story (Col 1–2)',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: p2.x + 120,
			y: p2.y + 410,
			width: pageW - 240,
			height: 940,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.4,
			storyFrame: createDefaultStoryFrameSpec(storyId, {
				columns: 2,
				gutterPx: 42,
				insetTopPx: 8,
				insetBottomPx: 8,
				insetLeftPx: 4,
				insetRightPx: 4
			}),
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},

		// --- PAGE 3: RIGHT SPREAD — THREADED CONTINUATION + ALPHA-SILHOUETTE CACTUS WRAP ---
		{
			id: storyFrame2Id,
			name: 'P03 · Threaded Story (Cont.)',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: p3.x + 120,
			y: p3.y + 180,
			width: pageW - 240,
			height: 1120,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.42,
			storyFrame: createDefaultStoryFrameSpec(storyId, {
				columns: 1,
				gutterPx: 32,
				insetTopPx: 8,
				insetBottomPx: 8,
				insetLeftPx: 4,
				insetRightPx: 4
			}),
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		...(cactus.dataUrl
			? [
					{
						id: detId('zine', 'p3-cactus'),
						name: 'P03 · Cactus Cutout (Alpha Wrap)',
						kind: 'raster' as const,
						visible: true,
						locked: false,
						opacity: 1,
						blendMode: 'normal' as const,
						x: p3.x + 480,
						y: p3.y + 340,
						width: 560,
						height: 560,
						scaleX: 1,
						scaleY: 1,
						rotation: 0,
						zDepth: 0.3,
						srcDataUrl: cactus.dataUrl,
						textWrap: {
							mode: 'alpha-silhouette' as const,
							offsetTopPx: 18,
							offsetBottomPx: 18,
							offsetLeftPx: 22,
							offsetRightPx: 22,
							alphaThreshold: 24
						},
						maskInverted: false,
						maskFeather: 0,
						adjustments: { ...DEFAULT_ADJUSTMENTS },
						perception: {}
					}
				]
			: []),

		// --- PAGE 4: DATA & PRESS SPECS — LIVE GLASS GRAPH + NATIVE EDITORIAL TABLE ---
		{
			id: detId('zine', 'p4-title'),
			name: 'P04 · Press Specs Title',
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: p4.x + 130,
			y: p4.y + 145,
			width: 860,
			height: 84,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.25,
			maskInverted: false,
			maskFeather: 0,
			textStyle: {
				text: 'Production & Paper Specifications',
				fontFamily: 'DM Serif Display',
				fontSize: 48,
				fontWeight: 400,
				italic: false,
				letterSpacing: 0,
				lineHeight: 1.12,
				color: '#221b16',
				align: 'left',
				shadowBlur: 0,
				shadowColor: '#000000',
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: detId('zine', 'p4-graph'),
			name: 'P04 · Atelier Print Runs (Graph)',
			kind: 'svg',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: p4.x + 130,
			y: p4.y + 265,
			width: graphW,
			height: graphH,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.35,
			vectorScene: graphScene,
			svgMarkup: serializeVectorSceneToSvg(graphScene),
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		},
		{
			id: detId('zine', 'p4-table'),
			name: 'P04 · Paper Stock Table',
			kind: 'svg',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: p4.x + 130,
			y: p4.y + 845,
			width: tableDims.width,
			height: tableDims.height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.35,
			tableSpec,
			vectorScene: tableScene,
			svgMarkup: serializeVectorSceneToSvg(tableScene),
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		}
	]

	const sampleDm = parseDataMergeSource(SAMPLE_DATA_MERGE_CSV)
	const relight = defaultRelight(false)
	const depthFx = defaultDepthFx()

	return {
		id: detId('demo', 'atelier-zine-4p'),
		name: 'Atelier Zine · Issue 04 (4-Page Print)',
		formatVersion: 1,
		width: pageW,
		height: pageH,
		dpi,
		aspectRatio: '3:4',
		backgroundColor: '#fbf8f3',
		artboards: arranged.artboards,
		activeArtboardId: p2.id,
		printSettings,
		masterPages: [masterA],
		stories: [essayStory],
		paragraphStyles,
		characterStyles,
		...(sampleDm ? { dataMerge: { ...sampleDm, previewEnabled: false } } : {}),
		layers,
		selectedLayerId: storyFrame1Id,
		relight,
		depthFx,
		references: [],
		brandKit: {
			swatches: [
				{ id: 'sw-zn-1', name: 'Warm Écru', hex: '#f4efe8' },
				{ id: 'sw-zn-2', name: 'Press Copper', hex: '#a85c24' },
				{ id: 'sw-zn-3', name: 'Studio Sage', hex: '#3e6b58' },
				{ id: 'sw-zn-4', name: 'Espresso Ink', hex: '#2a2420' }
			],
			fonts: ['DM Serif Display', 'Libre Baskerville', 'Raleway', 'Source Code Pro']
		},
		conversation: [],
		history: [
			{
				id: 'op-zine-init',
				label: 'Atelier Zine (4-Page Print)',
				kind: 'create',
				timestamp: new Date().toISOString(),
				snapshot: {
					width: pageW,
					height: pageH,
					dpi,
					aspectRatio: '3:4',
					backgroundColor: '#fbf8f3',
					artboards: structuredClone(arranged.artboards),
					printSettings: structuredClone(printSettings),
					masterPages: structuredClone([masterA]),
					stories: structuredClone([essayStory]),
					paragraphStyles: structuredClone(paragraphStyles),
					characterStyles: structuredClone(characterStyles),
					layers: structuredClone(layers),
					selectedLayerId: storyFrame1Id,
					relight: structuredClone(relight),
					depthFx: structuredClone(depthFx)
				}
			}
		],
		historyIndex: 0,
		modifiedAt: Date.now()
	}
}
