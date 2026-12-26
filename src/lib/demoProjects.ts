// Demo Project Builders
// ---------------------
// Description: Loads real pre-generated Nano Banana 3 assets from public/demo/ into StudioDocuments.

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
import type {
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
