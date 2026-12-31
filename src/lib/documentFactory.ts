// Document Factory & Dimension Math
// ---------------------------------
// Description: Photoshop-smart blank canvas dimensions, physical unit/DPI conversions,
// curated format templates, and image-to-document creation helpers.

import { DEFAULT_ADJUSTMENTS, defaultDepthFx, defaultRelight } from './demoProjects'
import { detId } from './id'
import { pickClosestAspectRatio } from './perceptionAlign'
import type { Layer, StudioDocument } from './types'

export type DocUnit = 'px' | 'mm' | 'cm' | 'in'
export type CanvasCategory = 'screen' | 'social' | 'photo' | 'print' | 'ai'

export interface CanvasFormatTemplate {
	id: string
	category: CanvasCategory
	name: string
	width: number
	height: number
	unit: DocUnit
	dpi: number
	note?: string
}

export interface ImportedImageInput {
	name: string
	srcDataUrl: string
	width: number
	height: number
}

export const MIN_CANVAS_PX = 8
export const MAX_CANVAS_PX = 8192

export function clampCanvasPixels(px: number): number {
	if (!Number.isFinite(px)) return 1024
	return Math.max(MIN_CANVAS_PX, Math.min(MAX_CANVAS_PX, Math.round(px)))
}

export function unitToPixels(value: number, unit: DocUnit, dpi: number): number {
	const safeDpi = Math.max(36, Math.min(1200, Number.isFinite(dpi) ? dpi : 72))
	const safeVal = Number.isFinite(value) ? value : 0
	let px = safeVal
	if (unit === 'in') px = safeVal * safeDpi
	else if (unit === 'mm') px = (safeVal / 25.4) * safeDpi
	else if (unit === 'cm') px = (safeVal / 2.54) * safeDpi
	return clampCanvasPixels(px)
}

export function pixelsToUnit(px: number, unit: DocUnit, dpi: number): number {
	const safeDpi = Math.max(36, Math.min(1200, Number.isFinite(dpi) ? dpi : 72))
	const safePx = clampCanvasPixels(px)
	if (unit === 'px') return safePx
	if (unit === 'in') return Number((safePx / safeDpi).toFixed(2))
	if (unit === 'mm') return Number(((safePx / safeDpi) * 25.4).toFixed(1))
	return Number(((safePx / safeDpi) * 2.54).toFixed(2))
}

export function stripFileExtension(filename: string): string {
	const clean = filename
		.trim()
		.replace(/\.[^./\\]+$/, '')
		.trim()
	return clean || 'Untitled'
}

export const CANVAS_FORMAT_TEMPLATES: CanvasFormatTemplate[] = [
	// Screen
	{
		id: 'fhd',
		category: 'screen',
		name: 'Full HD 1080p',
		width: 1920,
		height: 1080,
		unit: 'px',
		dpi: 72,
		note: '16:9'
	},
	{
		id: 'uhd-4k',
		category: 'screen',
		name: '4K UHD',
		width: 3840,
		height: 2160,
		unit: 'px',
		dpi: 72,
		note: '16:9'
	},
	{
		id: 'desktop',
		category: 'screen',
		name: 'Desktop 1440',
		width: 1440,
		height: 900,
		unit: 'px',
		dpi: 72,
		note: '16:10'
	},
	// Social
	{
		id: 'ig-square',
		category: 'social',
		name: 'Square Post',
		width: 1080,
		height: 1080,
		unit: 'px',
		dpi: 72,
		note: '1:1'
	},
	{
		id: 'ig-portrait',
		category: 'social',
		name: 'Portrait Feed',
		width: 1080,
		height: 1350,
		unit: 'px',
		dpi: 72,
		note: '4:5'
	},
	{
		id: 'story-reel',
		category: 'social',
		name: 'Story / Reel',
		width: 1080,
		height: 1920,
		unit: 'px',
		dpi: 72,
		note: '9:16'
	},
	{
		id: 'cover-16-9',
		category: 'social',
		name: 'Cover Banner',
		width: 1600,
		height: 900,
		unit: 'px',
		dpi: 72,
		note: '16:9'
	},
	// Photo
	{
		id: 'photo-35mm',
		category: 'photo',
		name: '35mm Frame',
		width: 3000,
		height: 2000,
		unit: 'px',
		dpi: 300,
		note: '3:2'
	},
	{
		id: 'photo-portrait',
		category: 'photo',
		name: 'Studio Portrait',
		width: 2400,
		height: 3000,
		unit: 'px',
		dpi: 300,
		note: '4:5'
	},
	{
		id: 'photo-mf',
		category: 'photo',
		name: 'Medium Format',
		width: 3200,
		height: 2400,
		unit: 'px',
		dpi: 300,
		note: '4:3'
	},
	// Print
	{
		id: 'print-a4',
		category: 'print',
		name: 'A4',
		width: 210,
		height: 297,
		unit: 'mm',
		dpi: 300,
		note: 'ISO'
	},
	{
		id: 'print-a3',
		category: 'print',
		name: 'A3',
		width: 297,
		height: 420,
		unit: 'mm',
		dpi: 300,
		note: 'ISO'
	},
	{
		id: 'print-a5',
		category: 'print',
		name: 'A5',
		width: 148,
		height: 210,
		unit: 'mm',
		dpi: 300,
		note: 'ISO'
	},
	{
		id: 'print-letter',
		category: 'print',
		name: 'US Letter',
		width: 8.5,
		height: 11,
		unit: 'in',
		dpi: 300,
		note: 'ANSI'
	},
	// NB3 AI-Native
	{
		id: 'nb3-1k',
		category: 'ai',
		name: 'NB3 1K Square',
		width: 1024,
		height: 1024,
		unit: 'px',
		dpi: 72,
		note: '1:1'
	},
	{
		id: 'nb3-2k-cinema',
		category: 'ai',
		name: 'NB3 2K Cinema',
		width: 2560,
		height: 1440,
		unit: 'px',
		dpi: 72,
		note: '16:9'
	},
	{
		id: 'nb3-2k-portrait',
		category: 'ai',
		name: 'NB3 2K Portrait',
		width: 1536,
		height: 2048,
		unit: 'px',
		dpi: 72,
		note: '3:4'
	},
	{
		id: 'nb3-4k',
		category: 'ai',
		name: 'NB3 4K Square',
		width: 4096,
		height: 4096,
		unit: 'px',
		dpi: 72,
		note: '1:1'
	}
]

const ATELIER_SWATCHES = [
	{ id: 'sw-copper', name: 'Burnished Copper', hex: '#c4681e' },
	{ id: 'sw-ochre', name: 'Warm Ochre', hex: '#d97706' },
	{ id: 'sw-ecru', name: 'Papier Ecru', hex: '#f6f3ec' },
	{ id: 'sw-espresso', name: 'Darkroom Espresso', hex: '#130f0c' }
]

export function createCustomDocument(params: {
	name?: string
	width: number
	height: number
	dpi?: number
	backgroundColor?: string | 'transparent'
}): StudioDocument {
	const width = clampCanvasPixels(params.width)
	const height = clampCanvasPixels(params.height)
	const dpi =
		typeof params.dpi === 'number' && Number.isFinite(params.dpi)
			? Math.max(36, Math.min(2400, Math.round(params.dpi)))
			: 72
	const name = params.name?.trim() || 'Untitled Artwork'
	const backgroundColor = params.backgroundColor ?? '#f6f3ec'
	const aspectRatio = pickClosestAspectRatio(width, height).aspectRatio
	const relight = defaultRelight(false)
	const depthFx = defaultDepthFx()

	return {
		id: detId('doc', `${name}-${Date.now()}`),
		name,
		formatVersion: 1,
		width,
		height,
		dpi,
		aspectRatio,
		backgroundColor,
		layers: [],
		selectedLayerId: null,
		relight,
		depthFx,
		references: [],
		brandKit: {
			swatches: ATELIER_SWATCHES.map((s) => ({ ...s })),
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

export function createDocumentFromImages(
	images: ImportedImageInput[],
	options: { docName?: string; backgroundColor?: string | 'transparent' } = {}
): StudioDocument {
	const first = images[0]
	if (!first) {
		return createCustomDocument({
			name: options.docName,
			width: 1024,
			height: 1024,
			backgroundColor: options.backgroundColor ?? 'transparent'
		})
	}

	const rawW = Math.max(1, first.width || 1024)
	const rawH = Math.max(1, first.height || 1024)
	const downScale = Math.max(rawW, rawH) > MAX_CANVAS_PX ? MAX_CANVAS_PX / Math.max(rawW, rawH) : 1
	const width = clampCanvasPixels(rawW * downScale)
	const height = clampCanvasPixels(rawH * downScale)
	const docName = options.docName?.trim() || stripFileExtension(first.name)
	const backgroundColor = options.backgroundColor ?? 'transparent'
	const aspectRatio = pickClosestAspectRatio(width, height).aspectRatio
	const relight = defaultRelight(false)
	const depthFx = defaultDepthFx()

	const layers: Layer[] = images.map((img, idx) => {
		const natW = Math.max(1, img.width || width)
		const natH = Math.max(1, img.height || height)
		let lw = width
		let lh = height
		let lx = 0
		let ly = 0

		if (idx > 0) {
			const fitScale = Math.min(1, width / natW, height / natH)
			lw = Math.max(1, Math.round(natW * fitScale))
			lh = Math.max(1, Math.round(natH * fitScale))
			lx = Math.round((width - lw) / 2)
			ly = Math.round((height - lh) / 2)
		}

		const zDepth =
			images.length === 1
				? 0.5
				: Number((0.85 - (idx / Math.max(1, images.length - 1)) * 0.65).toFixed(2))

		return {
			id: detId('img', `${idx}-${img.name}`),
			name: stripFileExtension(img.name),
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: lx,
			y: ly,
			width: lw,
			height: lh,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth,
			srcDataUrl: img.srcDataUrl,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		}
	})

	const selectedLayerId = layers[layers.length - 1]?.id ?? null

	return {
		id: detId('doc', `${docName}-${Date.now()}`),
		name: docName,
		formatVersion: 1,
		width,
		height,
		aspectRatio,
		backgroundColor,
		layers,
		selectedLayerId,
		relight,
		depthFx,
		references: [],
		brandKit: {
			swatches: ATELIER_SWATCHES.map((s) => ({ ...s })),
			fonts: ['DM Serif Display', 'Libre Baskerville', 'Raleway', 'Source Code Pro']
		},
		conversation: [],
		history: [
			{
				id: 'op-import-init',
				label: 'Import Image',
				kind: 'import',
				timestamp: new Date().toISOString(),
				snapshot: {
					width,
					height,
					aspectRatio,
					backgroundColor,
					layers: structuredClone(layers),
					selectedLayerId,
					relight,
					depthFx
				}
			}
		],
		historyIndex: 0,
		modifiedAt: Date.now()
	}
}
