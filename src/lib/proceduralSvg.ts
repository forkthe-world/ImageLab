// Procedural Vector Adapter (blob-creator)
// ----------------------------------------
// Description: Single facade over blob-creator's 21 deterministic procedural SVG generators,
// warm Atelier default palettes (zero purple), SVG sanitization, cohesive sets, and layer mask rasterization.

import {
	CURATED_PALETTES,
	createRng,
	exportSvg,
	generateHarmony,
	generateSet,
	getGenerator,
	listGenerators,
	renderElement,
	sanitizeParams,
	type AnyElementGenerator,
	type ElementCategory,
	type HarmonyMode,
	type OutputMode,
	type Palette,
	type SetCohesion
} from 'blob-creator'
import { renderPatternSpecToCanvas } from './patternMaker'
import { sanitizeSvgMarkup } from './svgParser'
import type { BrandKit, PatternLayerSpec, ProceduralPaletteSpec, ProceduralSvgSpec } from './types'

export type { AnyElementGenerator, ElementCategory, HarmonyMode, OutputMode, Palette, SetCohesion }

/** Warm Atelier palettes honoring ImageLab's Zero Purple Invariant. */
export const ATELIER_PROCEDURAL_PALETTES: readonly Palette[] = [
	{
		id: 'atelier-copper',
		name: 'Atelier Copper',
		theme: 'light',
		background: '#f9f6f1',
		colors: ['#c4681e', '#e58e45', '#201815', '#8b5a2b', '#e8dfd3']
	},
	{
		id: 'atelier-darkroom',
		name: 'Darkroom Espresso',
		theme: 'dark',
		background: '#130f0c',
		colors: ['#e58e45', '#c4681e', '#f4efe8', '#9c6638', '#3c2d23']
	},
	{
		id: 'terracotta-linen',
		name: 'Terracotta Linen',
		theme: 'light',
		background: '#f4efe8',
		colors: ['#b54d2b', '#d98a5f', '#2f241f', '#6b7d65', '#e4d5c3']
	},
	{
		id: 'botanical-sage',
		name: 'Botanical Sage',
		theme: 'light',
		background: '#f6f5ef',
		colors: ['#4a6b53', '#8ca382', '#c4681e', '#263128', '#dce0d2']
	},
	{
		id: 'charcoal-brass',
		name: 'Charcoal & Brass',
		theme: 'dark',
		background: '#171513',
		colors: ['#d4a259', '#b87638', '#e7decb', '#6d6259', '#38302a']
	},
	{
		id: 'coastal-slate',
		name: 'Coastal Slate',
		theme: 'light',
		background: '#f4f5f3',
		colors: ['#2e5361', '#5c8491', '#c4681e', '#1e2b30', '#d8e1e2']
	}
]

export const DEFAULT_ATELIER_PALETTE_ID = 'atelier-copper'

export const PROCEDURAL_CATEGORY_LABELS: Record<ElementCategory, string> = {
	organic: 'Organic',
	geometric: 'Geometric',
	editorial: 'Editorial',
	botanical: 'Botanical',
	dimensional: '3D / Grid',
	tech: 'Tech',
	retro: 'Optical',
	atmosphere: 'Atmosphere',
	'ui-utility': 'Masks & Tiles'
}

export const PROCEDURAL_CATEGORY_ORDER: readonly ElementCategory[] = [
	'organic',
	'geometric',
	'botanical',
	'editorial',
	'retro',
	'dimensional',
	'tech',
	'atmosphere',
	'ui-utility'
]

export function listProceduralGenerators(): readonly AnyElementGenerator[] {
	return listGenerators()
}

export function getProceduralGenerator(id: string): AnyElementGenerator {
	return getGenerator(id)
}

export function listAllProceduralPalettes(): readonly Palette[] {
	const atelierIds = new Set(ATELIER_PROCEDURAL_PALETTES.map((p) => p.id))
	const extra = CURATED_PALETTES.filter((p) => !atelierIds.has(p.id))
	return [...ATELIER_PROCEDURAL_PALETTES, ...extra]
}

export function buildBrandKitPalette(brandKit?: BrandKit): Palette | null {
	if (!brandKit || brandKit.swatches.length === 0) return null
	const colors = brandKit.swatches
		.map((s) => s.hex)
		.filter((c) => typeof c === 'string' && c.trim().length >= 4)
	if (colors.length === 0) return null
	return {
		id: 'brand-kit',
		name: 'Document Brand Kit',
		theme: 'both',
		background: '#f9f6f1',
		colors: [
			colors[0] ?? '#c4681e',
			colors[1] ?? '#201815',
			colors[2] ?? '#e58e45',
			colors[3] ?? '#6b5a4d',
			colors[4] ?? '#eae3d8'
		]
	}
}

export function resolveProceduralPalette(spec: ProceduralSvgSpec, brandKit?: BrandKit): Palette {
	if (spec.customPalette && spec.customPalette.colors.length > 0) {
		return {
			id: spec.paletteId || 'custom',
			name: spec.customPalette.name || 'Custom',
			theme: 'both',
			background: spec.customPalette.background || '#f9f6f1',
			colors: spec.customPalette.colors
		}
	}
	if (spec.paletteId === 'brand-kit') {
		const bk = buildBrandKitPalette(brandKit)
		if (bk) return bk
	}
	const fromAtelier = ATELIER_PROCEDURAL_PALETTES.find((p) => p.id === spec.paletteId)
	if (fromAtelier) return fromAtelier
	const fromCurated = CURATED_PALETTES.find((p) => p.id === spec.paletteId)
	if (fromCurated) return fromCurated
	return ATELIER_PROCEDURAL_PALETTES[0]!
}

export function generateHarmonyPalette(
	seed: string,
	mode: HarmonyMode,
	theme: 'light' | 'dark' = 'light'
): ProceduralPaletteSpec {
	const pal = generateHarmony(createRng(seed), mode, theme)
	return {
		name: pal.name,
		background: pal.background,
		colors: [...pal.colors]
	}
}

export function makeRandomSeed(prefix = 'il'): string {
	return `${prefix}-${Math.random().toString(36).slice(2, 8)}`
}

export function createDefaultProceduralSpec(
	generatorId = 'bauhaus',
	options?: {
		seed?: string
		paletteId?: string
		brandKit?: BrandKit
		transparentBg?: boolean
		tileable?: boolean
		outputMode?: OutputMode
	}
): ProceduralSvgSpec {
	const gen = getGenerator(generatorId)
	const paletteId =
		options?.paletteId ??
		(options?.brandKit && options.brandKit.swatches.length > 0
			? 'brand-kit'
			: DEFAULT_ATELIER_PALETTE_ID)
	return {
		generatorId: gen.id,
		seed: options?.seed ?? `${gen.id}-01`,
		paletteId,
		params: sanitizeParams(gen, { ...gen.defaults }),
		polish: {
			grain: 0,
			shadow: false,
			transparentBg: options?.transparentBg ?? gen.defaultTransparentBg
		},
		tileable: Boolean(options?.tileable && gen.supportsTileable),
		outputMode: options?.outputMode ?? 'color'
	}
}

/**
 * Renders a deterministic, sanitized SVG string for any `ProceduralSvgSpec`.
 * Always passes through `sanitizeSvgMarkup` to enforce ImageLab's SVG security invariant.
 */
export function renderProceduralSvgMarkup(
	spec: ProceduralSvgSpec,
	width: number,
	height: number,
	brandKit?: BrandKit,
	overrides?: { outputMode?: OutputMode; tileable?: boolean; transparentBg?: boolean }
): string {
	const gen = getGenerator(spec.generatorId)
	const safeW = Math.max(32, Math.round(width || gen.defaultSize.width))
	const safeH = Math.max(32, Math.round(height || gen.defaultSize.height))
	const palette = resolveProceduralPalette(spec, brandKit)
	const outputMode: OutputMode =
		overrides?.outputMode ??
		(spec.outputMode === 'height' && gen.supportsHeightMap ? 'height' : 'color')
	const tileable =
		overrides?.tileable !== undefined
			? Boolean(overrides.tileable && gen.supportsTileable)
			: Boolean(spec.tileable && gen.supportsTileable)
	const scene = renderElement({
		generatorId: gen.id,
		seed: spec.seed || 'imagelab-01',
		params: sanitizeParams(gen, spec.params),
		palette,
		width: safeW,
		height: safeH,
		tileable,
		outputMode,
		polish: {
			grain: outputMode === 'height' ? 0 : Math.max(0, Math.min(0.09, spec.polish.grain ?? 0)),
			shadow: outputMode === 'height' ? false : Boolean(spec.polish.shadow),
			transparentBg:
				outputMode === 'height'
					? false
					: Boolean(overrides?.transparentBg ?? spec.polish.transparentBg),
			motion: 'none',
			motionSpeed: 'medium'
		},
		...(spec.bleed && spec.bleed > 0 ? { bleed: spec.bleed } : {})
	})
	return sanitizeSvgMarkup(exportSvg(scene, { includeDimensions: true }))
}

export function proceduralSvgToDataUrl(svgMarkup: string): string {
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sanitizeSvgMarkup(svgMarkup))}`
}

export interface ProceduralSetOutputItem {
	index: number
	label: string
	spec: ProceduralSvgSpec
	svgMarkup: string
}

/**
 * Generates 2..12 cohesive deterministic sibling procedural specs & SVGs sharing one aesthetic seed.
 */
export function generateProceduralCohesiveSet(
	baseSpec: ProceduralSvgSpec,
	count: number,
	cohesion: SetCohesion,
	width: number,
	height: number,
	brandKit?: BrandKit
): ProceduralSetOutputItem[] {
	const gen = getGenerator(baseSpec.generatorId)
	const safeCount = Math.max(2, Math.min(12, Math.round(count)))
	const palette = resolveProceduralPalette(baseSpec, brandKit)
	const items = generateSet({
		generatorId: gen.id,
		seed: baseSpec.seed || 'set-01',
		count: safeCount,
		cohesion,
		params: sanitizeParams(gen, baseSpec.params),
		palette,
		width: Math.max(64, Math.round(width)),
		height: Math.max(64, Math.round(height)),
		tileable: Boolean(baseSpec.tileable && gen.supportsTileable),
		outputMode: baseSpec.outputMode ?? 'color',
		polish: {
			grain: baseSpec.polish.grain ?? 0,
			shadow: Boolean(baseSpec.polish.shadow),
			transparentBg: true,
			motion: 'none',
			motionSpeed: 'medium'
		}
	})
	return items.map((item) => {
		const spec: ProceduralSvgSpec = {
			generatorId: gen.id,
			seed: item.seed,
			paletteId: item.palette.id,
			customPalette: {
				name: item.palette.name,
				background: item.palette.background,
				colors: [...item.palette.colors]
			},
			params: { ...item.params },
			polish: { ...baseSpec.polish, transparentBg: true },
			bleed: baseSpec.bleed,
			tileable: Boolean(baseSpec.tileable && gen.supportsTileable),
			outputMode: baseSpec.outputMode ?? 'color'
		}
		return {
			index: item.index,
			label: `${gen.shortName} ${String(item.index + 1).padStart(2, '0')}`,
			spec,
			svgMarkup: sanitizeSvgMarkup(exportSvg(item.scene, { includeDimensions: true }))
		}
	})
}

/**
 * Rasterizes a procedural SVG silhouette (e.g. `mask`, `blob`, `leaf`, `burst`) into a
 * crisp white-on-black grayscale PNG dataUrl suitable for ImageLab's per-layer opacity masks.
 */
export async function renderProceduralMaskDataUrl(
	spec: ProceduralSvgSpec,
	width: number,
	height: number
): Promise<string> {
	if (typeof document === 'undefined') {
		throw new Error('Mask rasterization requires a browser DOM environment')
	}
	const w = Math.max(16, Math.round(width))
	const h = Math.max(16, Math.round(height))
	const maskSpec: ProceduralSvgSpec = {
		...spec,
		paletteId: 'mask-mono',
		customPalette: {
			name: 'Mask White',
			background: '#000000',
			colors: ['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff']
		},
		polish: {
			grain: 0,
			shadow: false,
			transparentBg: true
		}
	}
	const svg = renderProceduralSvgMarkup(maskSpec, w, h)
	const url = proceduralSvgToDataUrl(svg)
	const img = new Image()
	img.crossOrigin = 'anonymous'
	await new Promise<void>((resolve, reject) => {
		img.onload = () => resolve()
		img.onerror = () => reject(new Error('Failed to rasterize procedural mask'))
		img.src = url
	})

	// Extract rendered alpha silhouette onto opaque white-over-black grayscale mask
	const alphaCanvas = document.createElement('canvas')
	alphaCanvas.width = w
	alphaCanvas.height = h
	const actx = alphaCanvas.getContext('2d')!
	actx.clearRect(0, 0, w, h)
	actx.drawImage(img, 0, 0, w, h)
	const imgData = actx.getImageData(0, 0, w, h)
	const d = imgData.data
	for (let i = 0; i < d.length; i += 4) {
		const a = d[i + 3]!
		d[i] = a
		d[i + 1] = a
		d[i + 2] = a
		d[i + 3] = 255
	}
	actx.putImageData(imgData, 0, 0)
	return alphaCanvas.toDataURL('image/png')
}

/**
 * Pure 3×3 Sobel heightmap-to-OpenGL-normal-map converter (+X right in R, +Y up in G, +Z out in B).
 * Supports toroidal edge wrapping when `wrapEdges` is true so seamless procedural tiles have zero normal seam.
 */
export function heightMapRgbaToNormalRgba(
	heightRgba: Uint8ClampedArray,
	width: number,
	height: number,
	strength = 2.8,
	wrapEdges = false
): Uint8ClampedArray {
	const out = new Uint8ClampedArray(width * height * 4)
	if (width <= 0 || height <= 0) return out

	const sampleH = (x: number, y: number): number => {
		const sx = wrapEdges ? ((x % width) + width) % width : Math.max(0, Math.min(width - 1, x))
		const sy = wrapEdges ? ((y % height) + height) % height : Math.max(0, Math.min(height - 1, y))
		const off = (sy * width + sx) * 4
		const r = heightRgba[off] ?? 0
		const g = heightRgba[off + 1] ?? r
		const b = heightRgba[off + 2] ?? r
		return (0.299 * r + 0.587 * g + 0.114 * b) / 255
	}

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const tl = sampleH(x - 1, y - 1)
			const t = sampleH(x, y - 1)
			const tr = sampleH(x + 1, y - 1)
			const l = sampleH(x - 1, y)
			const r = sampleH(x + 1, y)
			const bl = sampleH(x - 1, y + 1)
			const b = sampleH(x, y + 1)
			const br = sampleH(x + 1, y + 1)

			// 3×3 Sobel derivatives in screen coords (+X right, +Y down)
			const dHdx = (tr + 2 * r + br - (tl + 2 * l + bl)) * 0.25
			const dHdyDown = (bl + 2 * b + br - (tl + 2 * t + tr)) * 0.25

			// OpenGL right-handed tangent normal (+X right, +Y up, +Z toward camera)
			const nx = -dHdx * strength
			const ny = dHdyDown * strength
			const nz = 1.0
			const invLen = 1 / Math.hypot(nx, ny, nz)

			const off = (y * width + x) * 4
			out[off] = Math.max(0, Math.min(255, Math.round((nx * invLen * 0.5 + 0.5) * 255)))
			out[off + 1] = Math.max(0, Math.min(255, Math.round((ny * invLen * 0.5 + 0.5) * 255)))
			out[off + 2] = Math.max(0, Math.min(255, Math.round((nz * invLen * 0.5 + 0.5) * 255)))
			out[off + 3] = 255
		}
	}
	return out
}

/**
 * Generates $0, instant, mathematically pixel-aligned 3D Depth + OpenGL Normal PNG maps directly from
 * blob-creator v0.3.0's deterministic monochrome elevation heightmap (`outputMode: 'height'`).
 */
export async function renderProceduralHeightAndNormalMaps(
	spec: ProceduralSvgSpec,
	width: number,
	height: number,
	options?: { strength?: number; brandKit?: BrandKit }
): Promise<{ depthDataUrl: string; normalDataUrl: string }> {
	if (typeof document === 'undefined') {
		throw new Error('Height/Normal map rasterization requires a browser DOM environment')
	}
	const gen = getGenerator(spec.generatorId)
	if (!gen.supportsHeightMap) {
		throw new Error(`Generator "${gen.name}" does not emit a native 3D height map`)
	}
	const maxDim = 1024
	const rawW = Math.max(64, Math.round(width))
	const rawH = Math.max(64, Math.round(height))
	const scale = Math.min(1, maxDim / Math.max(rawW, rawH))
	const w = Math.max(64, Math.round(rawW * scale))
	const h = Math.max(64, Math.round(rawH * scale))

	const heightSvg = renderProceduralSvgMarkup(spec, w, h, options?.brandKit, {
		outputMode: 'height',
		transparentBg: false
	})
	const svgUrl = proceduralSvgToDataUrl(heightSvg)
	const img = new Image()
	img.crossOrigin = 'anonymous'
	await new Promise<void>((resolve, reject) => {
		img.onload = () => resolve()
		img.onerror = () => reject(new Error('Failed to rasterize procedural height map'))
		img.src = svgUrl
	})

	const depthCanvas = document.createElement('canvas')
	depthCanvas.width = w
	depthCanvas.height = h
	const dctx = depthCanvas.getContext('2d')!
	dctx.fillStyle = '#000000'
	dctx.fillRect(0, 0, w, h)
	dctx.drawImage(img, 0, 0, w, h)
	const heightData = dctx.getImageData(0, 0, w, h)

	const normalRgba = heightMapRgbaToNormalRgba(
		heightData.data,
		w,
		h,
		options?.strength ?? 3.2,
		Boolean(spec.tileable && gen.supportsTileable)
	)
	const normCanvas = document.createElement('canvas')
	normCanvas.width = w
	normCanvas.height = h
	normCanvas
		.getContext('2d')!
		.putImageData(new ImageData(new Uint8ClampedArray(normalRgba), w, h), 0, 0)

	return {
		depthDataUrl: depthCanvas.toDataURL('image/png'),
		normalDataUrl: normCanvas.toDataURL('image/png')
	}
}

/**
 * Tiles a heightmap-capable procedural motif across a `PatternLayerSpec` lattice to synthesize
 * $0 pixel-locked 3D Depth + OpenGL Normal maps for an entire repeating Pattern Layer.
 */
export async function renderTiledProceduralHeightAndNormalMaps(
	patternSpec: PatternLayerSpec,
	width: number,
	height: number,
	options?: { strength?: number; brandKit?: BrandKit }
): Promise<{ depthDataUrl: string; normalDataUrl: string }> {
	if (typeof document === 'undefined') {
		throw new Error('Height/Normal map rasterization requires a browser DOM environment')
	}
	const procSpec = patternSpec.proceduralSpec
	if (!procSpec) {
		throw new Error('Pattern layer has no procedural source for $0 3D maps')
	}
	const gen = getGenerator(procSpec.generatorId)
	if (!gen.supportsHeightMap) {
		throw new Error(`Generator "${gen.name}" does not emit a native 3D height map`)
	}

	const maxDim = 1024
	const rawW = Math.max(64, Math.round(width))
	const rawH = Math.max(64, Math.round(height))
	const scale = Math.min(1, maxDim / Math.max(rawW, rawH))
	const w = Math.max(64, Math.round(rawW * scale))
	const h = Math.max(64, Math.round(rawH * scale))

	const tileSize = 320
	const heightSvg = renderProceduralSvgMarkup(procSpec, tileSize, tileSize, options?.brandKit, {
		outputMode: 'height',
		transparentBg: false
	})
	const svgUrl = proceduralSvgToDataUrl(heightSvg)
	const tileImg = new Image()
	tileImg.crossOrigin = 'anonymous'
	await new Promise<void>((resolve, reject) => {
		tileImg.onload = () => resolve()
		tileImg.onerror = () => reject(new Error('Failed to decode tiled procedural height map'))
		tileImg.src = svgUrl
	})

	const depthCanvas = renderPatternSpecToCanvas(
		{ ...patternSpec, backgroundColor: '#000000' },
		tileImg,
		w,
		h
	)
	const dctx = depthCanvas.getContext('2d')!
	const heightData = dctx.getImageData(0, 0, w, h)
	const normalRgba = heightMapRgbaToNormalRgba(
		heightData.data,
		w,
		h,
		options?.strength ?? 3.2,
		false
	)
	const normCanvas = document.createElement('canvas')
	normCanvas.width = w
	normCanvas.height = h
	normCanvas
		.getContext('2d')!
		.putImageData(new ImageData(new Uint8ClampedArray(normalRgba), w, h), 0, 0)

	return {
		depthDataUrl: depthCanvas.toDataURL('image/png'),
		normalDataUrl: normCanvas.toDataURL('image/png')
	}
}
