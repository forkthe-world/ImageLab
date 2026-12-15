// Demo Project Builders
// ---------------------
// Description: Loads real pre-generated Nano Banana 3 assets from public/demo/ into StudioDocuments.

import { detId } from './id'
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
		ambientIntensity: 0.34,
		ambientColor: '#dce6f5',
		roughness: 0.28,
		metallic: 0.0,
		normalStrength: 1.0,
		bumpFromDepth: false,
		flipNormalX: false,
		flipNormalY: false,
		depthHeightScale: 0.14,
		layerDepthSpread: 0.4,
		castShadows: true,
		shadowStrength: 0.58,
		shadowSoftness: 0.45,
		toneMapper: 'aces',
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
				name: 'Warm Key',
				enabled: true,
				kind: 'point',
				x: 0.24,
				y: 0.22,
				z: 0.55,
				color: '#ffd9a8',
				intensity: 1.85,
				radius: 1.35,
				specular: 1.15
			},
			{
				id: 'light-rim',
				name: 'Cobalt Rim',
				enabled: true,
				kind: 'rim',
				x: 0.84,
				y: 0.32,
				z: 0.38,
				color: '#4c8dff',
				intensity: 1.45,
				radius: 1.25,
				specular: 0.9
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
	relight.clearcoat = 0.42
	relight.clearcoatRoughness = 0.12
	relight.selfShadowStrength = 0.28
	relight.ssaoStrength = 0.22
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
