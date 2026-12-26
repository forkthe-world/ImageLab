// Layered Adobe PSD Import & Export Engine (ag-psd, MIT)
// ------------------------------------------------------
// Description: Bidirectional .psd interoperability preserving raster layers, groups,
// opacity masks, clipping masks, blend modes, opacity, visibility, guides, and editable text
// layers — works in both Browser (Canvas2D) and Node unit tests (pure PNG codec via fflate).

import {
	initializeCanvas,
	readPsd,
	writePsd,
	type BevelDirection as PsdBevelDirection,
	type BevelStyle as PsdBevelStyle,
	type BevelTechnique as PsdBevelTechnique,
	type EffectContour as PsdEffectContour,
	type EffectSolidGradient as PsdSolidGradient,
	type GradientStyle as PsdGradientStyle,
	type Layer as PsdLayer,
	type LayerEffectsInfo as PsdLayerEffectsInfo,
	type PixelArray,
	type Psd,
	type UnitsValue as PsdUnitsValue
} from 'ag-psd'
import { unzlibSync, zlibSync } from 'fflate'
import { hexToRgb, parseFlexibleHex } from './colorMath'
import { DEFAULT_ADJUSTMENTS, defaultDepthFx, defaultRelight } from './demoProjects'
import { renderGradientToCanvas } from './fillEngine'
import { snapshotFromDoc } from './historyDelta'
import { makeId } from './id'
import { createContourSpec, type ContourSpec } from './layerFx/contourPresets'
import {
	DEFAULT_BLEND_IF_RANGE,
	getLayerFxItems,
	isDefaultBlendIfRange,
	isLayerFxMasterEnabled,
	type BevelFxItem,
	type BlendIfRange,
	type ColorOverlayFxItem,
	type DropShadowFxItem,
	type FxGradientSpec,
	type GradientOverlayFxItem,
	type InnerGlowFxItem,
	type InnerShadowFxItem,
	type LayerBlendOptions,
	type LayerEffectsV2,
	type LayerFxItem,
	type OuterGlowFxItem,
	type PatternOverlayFxItem,
	type SatinFxItem,
	type StrokeFxItem
} from './layerFx/fxSchema'
import { renderPatternSpecToCanvas } from './patternMaker'
import { pickClosestAspectRatio } from './perceptionAlign'
import { proceduralSvgToDataUrl, renderProceduralSvgMarkup } from './proceduralSvg'
import { sanitizeSvgMarkup } from './svgParser'
import { renderTextToCanvas } from './webgl/compositor'
import type {
	BlendMode,
	CanvasGuide,
	ColorAdjustments,
	Layer,
	LayerGroup,
	StudioDocument,
	TextLayerStyle
} from './types'

if (typeof document === 'undefined') {
	initializeCanvas(
		() => {
			throw new Error('Offscreen canvas unavailable in headless runtime')
		},
		(width, height) =>
			({
				width,
				height,
				data: new Uint8ClampedArray(width * height * 4)
			}) as ImageData
	)
}

export interface PsdExportOptions {
	includeComposite?: boolean
	preserveText?: boolean
	includeMasks?: boolean
	includeGroups?: boolean
	/** When true (default), emits a locked bottom 'Background' layer filled with `doc.backgroundColor` if opaque. */
	includeBackground?: boolean
	dpi?: number
	/** Optional pre-rendered WebGL2 composite RGBA (captures 3D relighting & live Layer FX in PSD preview). */
	compositeImageData?: { width: number; height: number; data: Uint8ClampedArray }
}

const PSD_TO_IL_BLEND: Record<string, BlendMode> = {
	normal: 'normal',
	'pass through': 'normal',
	dissolve: 'normal',
	darken: 'darken',
	multiply: 'multiply',
	'color burn': 'color-burn',
	'linear burn': 'linear-burn',
	'darker color': 'darker-color',
	lighten: 'lighten',
	screen: 'screen',
	'color dodge': 'color-dodge',
	'linear dodge': 'linear-dodge',
	'lighter color': 'lighter-color',
	overlay: 'overlay',
	'soft light': 'soft-light',
	'hard light': 'hard-light',
	'vivid light': 'vivid-light',
	'linear light': 'linear-light',
	'pin light': 'pin-light',
	'hard mix': 'hard-mix',
	difference: 'difference',
	exclusion: 'exclusion',
	subtract: 'subtract',
	divide: 'divide',
	hue: 'hue',
	saturation: 'saturation',
	color: 'color',
	luminosity: 'luminosity'
}

const IL_TO_PSD_BLEND: Record<BlendMode, NonNullable<PsdLayer['blendMode']>> = {
	normal: 'normal',
	behind: 'normal',
	erase: 'normal',
	darken: 'darken',
	multiply: 'multiply',
	'color-burn': 'color burn',
	'linear-burn': 'linear burn',
	'darker-color': 'darker color',
	lighten: 'lighten',
	screen: 'screen',
	'color-dodge': 'color dodge',
	'linear-dodge': 'linear dodge',
	'optical-add': 'linear dodge',
	'lighter-color': 'lighter color',
	overlay: 'overlay',
	'soft-light': 'soft light',
	'hard-light': 'hard light',
	'vivid-light': 'vivid light',
	'linear-light': 'linear light',
	'pin-light': 'pin light',
	'hard-mix': 'hard mix',
	difference: 'difference',
	exclusion: 'exclusion',
	subtract: 'subtract',
	divide: 'divide',
	'grain-extract': 'difference',
	'grain-merge': 'linear light',
	hue: 'hue',
	saturation: 'saturation',
	color: 'color',
	luminosity: 'luminosity',
	'oklab-color': 'color',
	'oklab-luminosity': 'luminosity',
	'pigment-mix': 'multiply',
	'depth-intersect': 'normal'
}

export function psdBlendModeToImageLab(mode: string | undefined): BlendMode {
	if (!mode) return 'normal'
	return PSD_TO_IL_BLEND[mode.toLowerCase()] ?? 'normal'
}

export function imageLabBlendModeToPsd(mode: BlendMode): NonNullable<PsdLayer['blendMode']> {
	return IL_TO_PSD_BLEND[mode] ?? 'normal'
}

export function isPsdFileName(name: string): boolean {
	return name.toLowerCase().endsWith('.psd')
}

// --- Pure PNG encoder (CRC32 + zlibSync) for SSR/Node parity & fast binary encoding ---

const CRC_TABLE = (() => {
	const t = new Uint32Array(256)
	for (let n = 0; n < 256; n++) {
		let c = n
		for (let k = 0; k < 8; k++) {
			c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
		}
		t[n] = c >>> 0
	}
	return t
})()

function crc32(bytes: Uint8Array): number {
	let c = 0xffffffff
	for (let i = 0; i < bytes.length; i++) {
		c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8)
	}
	return (c ^ 0xffffffff) >>> 0
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
	const out = new Uint8Array(12 + data.length)
	const dv = new DataView(out.buffer)
	dv.setUint32(0, data.length, false)
	out[4] = type.charCodeAt(0)
	out[5] = type.charCodeAt(1)
	out[6] = type.charCodeAt(2)
	out[7] = type.charCodeAt(3)
	out.set(data, 8)
	dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false)
	return out
}

export function encodeRgbaToPngBytes(
	rgba: Uint8ClampedArray | Uint8Array,
	width: number,
	height: number
): Uint8Array {
	const w = Math.max(1, Math.round(width))
	const h = Math.max(1, Math.round(height))
	const raw = new Uint8Array(h * (1 + w * 4))
	for (let y = 0; y < h; y++) {
		const dstRow = y * (1 + w * 4)
		raw[dstRow] = 0 // filter: None
		const srcOff = y * w * 4
		raw.set(rgba.subarray(srcOff, srcOff + w * 4), dstRow + 1)
	}
	const ihdr = new Uint8Array(13)
	const idv = new DataView(ihdr.buffer)
	idv.setUint32(0, w, false)
	idv.setUint32(4, h, false)
	ihdr[8] = 8 // 8-bit depth
	ihdr[9] = 6 // RGBA color type
	const compressed = zlibSync(raw, { level: 3 })

	const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
	const cIhdr = makePngChunk('IHDR', ihdr)
	const cIdat = makePngChunk('IDAT', compressed)
	const cIend = makePngChunk('IEND', new Uint8Array(0))

	const png = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length)
	let off = 0
	png.set(sig, off)
	off += sig.length
	png.set(cIhdr, off)
	off += cIhdr.length
	png.set(cIdat, off)
	off += cIdat.length
	png.set(cIend, off)
	return png
}

function bytesToBase64(bytes: Uint8Array): string {
	if (typeof Buffer !== 'undefined') {
		return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
	}
	let bin = ''
	const chunk = 0x8000
	for (let i = 0; i < bytes.length; i += chunk) {
		bin += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length)))
	}
	return btoa(bin)
}

function toUint8ClampedRgba(raw: PixelArray): Uint8ClampedArray {
	if (raw instanceof Uint8ClampedArray) return raw
	if (raw instanceof Uint8Array)
		return new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength)
	const out = new Uint8ClampedArray(raw.length)
	if (raw instanceof Uint16Array) {
		for (let i = 0; i < raw.length; i++) out[i] = raw[i]! >> 8
		return out
	}
	// Float32Array (32-bit HDR PSDs): clamp [0, 1] -> [0, 255]
	for (let i = 0; i < raw.length; i++) {
		out[i] = Math.max(0, Math.min(255, Math.round(raw[i]! * 255)))
	}
	return out
}

function pixelDataToPngDataUrl(rgba: PixelArray, width: number, height: number): string {
	const u8 = toUint8ClampedRgba(rgba)
	if (typeof document !== 'undefined') {
		const c = document.createElement('canvas')
		c.width = width
		c.height = height
		const ctx = c.getContext('2d')
		if (ctx) {
			const copy = new Uint8ClampedArray(u8.length)
			copy.set(u8)
			ctx.putImageData(new ImageData(copy, width, height), 0, 0)
			return c.toDataURL('image/png')
		}
	}
	const png = encodeRgbaToPngBytes(u8, width, height)
	return `data:image/png;base64,${bytesToBase64(png)}`
}

function rgbColorToHex(color: unknown): string {
	if (!color || typeof color !== 'object') return '#1c1815'
	const c = color as { r?: number; g?: number; b?: number }
	const toHex = (n: number | undefined) =>
		Math.max(0, Math.min(255, Math.round(n ?? 0)))
			.toString(16)
			.padStart(2, '0')
	return `#${toHex(c.r)}${toHex(c.g)}${toHex(c.b)}`
}

function hexToPsdRgb(hex: string): { r: number; g: number; b: number } {
	const cleaned = hex.trim().replace(/^#/, '')
	const full =
		cleaned.length === 3
			? cleaned
					.split('')
					.map((ch) => ch + ch)
					.join('')
			: cleaned.padEnd(6, '0').slice(0, 6)
	const n = Number.parseInt(full, 16)
	if (!Number.isFinite(n)) return { r: 28, g: 24, b: 21 }
	return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}

function pxUnit(value: number): PsdUnitsValue {
	return { units: 'Pixels', value: Math.max(0, Number(value) || 0) }
}

function unitPx(u?: PsdUnitsValue): number {
	if (!u || typeof u.value !== 'number' || !Number.isFinite(u.value)) return 0
	return Math.max(0, u.value)
}

function contourToPsd(contour?: ContourSpec): PsdEffectContour | undefined {
	if (!contour || contour.points.length < 2) return undefined
	return {
		name: contour.presetId === 'custom' ? 'Custom' : contour.presetId,
		curve: contour.points.map((pt) => ({
			x: Math.round(Math.max(0, Math.min(1, pt.x)) * 255),
			y: Math.round(Math.max(0, Math.min(1, pt.y)) * 255),
			curved: !pt.corner
		}))
	}
}

function psdContourToIl(contour?: PsdEffectContour): ContourSpec | undefined {
	if (!contour?.curve || contour.curve.length < 2) return undefined
	const maxCoord = contour.curve.reduce((m, pt) => Math.max(m, Math.abs(pt.x), Math.abs(pt.y)), 0)
	const div = maxCoord > 1.5 ? 255 : 1
	return {
		presetId: 'custom',
		points: contour.curve.map((pt) => ({
			x: Math.max(0, Math.min(1, pt.x / div)),
			y: Math.max(0, Math.min(1, pt.y / div)),
			corner: pt.curved === false
		}))
	}
}

function fxGradKindToPsd(kind: FxGradientSpec['kind']): PsdGradientStyle {
	if (kind === 'conic') return 'angle'
	return kind
}

function psdGradKindToIl(kind?: string): FxGradientSpec['kind'] {
	if (kind === 'radial') return 'radial'
	if (kind === 'angle') return 'conic'
	if (kind === 'diamond') return 'diamond'
	return 'linear'
}

function fxGradientToPsd(grad?: FxGradientSpec): PsdSolidGradient | undefined {
	if (!grad || grad.stops.length === 0) return undefined
	return {
		name: 'ImageLab Gradient',
		type: 'solid',
		smoothness: 1,
		colorStops: grad.stops.map((s) => ({
			color: hexToPsdRgb(s.color),
			location: Math.max(0, Math.min(1, s.pos)),
			midpoint: 0.5
		})),
		opacityStops: grad.stops.map((s) => ({
			opacity: Math.max(0, Math.min(1, s.opacity ?? 1)),
			location: Math.max(0, Math.min(1, s.pos)),
			midpoint: 0.5
		}))
	}
}

function psdGradientToIl(
	grad:
		| {
				type?: string
				colorStops?: Array<{ color: unknown; location: number }>
				opacityStops?: Array<{ opacity: number; location: number }>
		  }
		| undefined,
	style?: string,
	angleDeg = 135,
	reverse = false,
	dither = true
): FxGradientSpec {
	const colorStops = grad?.type === 'solid' && grad.colorStops?.length ? grad.colorStops : undefined
	const opacityStops =
		grad?.type === 'solid' && grad.opacityStops?.length ? grad.opacityStops : undefined
	const stops = colorStops
		? colorStops.map((s, idx) => ({
				id: `st-${idx}`,
				pos: Math.max(0, Math.min(1, s.location)),
				color: rgbColorToHex(s.color),
				opacity: opacityStops?.[idx] ? Math.max(0, Math.min(1, opacityStops[idx]!.opacity)) : 1
			}))
		: [
				{ id: 'st-0', pos: 0, color: '#f3d5a5', opacity: 1 },
				{ id: 'st-1', pos: 1, color: '#c4681e', opacity: 1 }
			]
	return {
		kind: psdGradKindToIl(style),
		angleDeg,
		stops,
		reverse,
		dither
	}
}

function bevelStyleToPsd(style: BevelFxItem['style']): PsdBevelStyle {
	if (style === 'outer-bevel') return 'outer bevel'
	if (style === 'emboss') return 'emboss'
	if (style === 'pillow-emboss') return 'pillow emboss'
	if (style === 'stroke-emboss') return 'stroke emboss'
	return 'inner bevel'
}

function psdBevelStyleToIl(style?: string): BevelFxItem['style'] {
	if (style === 'outer bevel') return 'outer-bevel'
	if (style === 'emboss') return 'emboss'
	if (style === 'pillow emboss') return 'pillow-emboss'
	if (style === 'stroke emboss') return 'stroke-emboss'
	return 'inner-bevel'
}

function bevelTechToPsd(tech: BevelFxItem['technique']): PsdBevelTechnique {
	if (tech === 'chisel-hard') return 'chisel hard'
	if (tech === 'chisel-soft') return 'chisel soft'
	return 'smooth'
}

function psdBevelTechToIl(tech?: string): BevelFxItem['technique'] {
	if (tech === 'chisel hard') return 'chisel-hard'
	if (tech === 'chisel soft') return 'chisel-soft'
	return 'smooth'
}

export function ilEffectsToPsd(layer: Layer): PsdLayerEffectsInfo | undefined {
	if (!layer.effects) return undefined
	const items = getLayerFxItems(layer.effects)
	if (items.length === 0) return undefined
	const out: PsdLayerEffectsInfo = {
		disabled: !isLayerFxMasterEnabled(layer.effects),
		scale: 1
	}

	for (const item of items) {
		switch (item.kind) {
			case 'drop-shadow': {
				const ds = item as DropShadowFxItem
				out.dropShadow ??= []
				out.dropShadow.push({
					present: true,
					showInDialog: true,
					enabled: ds.enabled,
					blendMode: imageLabBlendModeToPsd(ds.blendMode),
					color: hexToPsdRgb(ds.color),
					opacity: ds.opacity,
					useGlobalLight: ds.useGlobalLight,
					angle: ds.angle,
					distance: pxUnit(ds.distance),
					choke: pxUnit(ds.spread * 100),
					size: pxUnit(ds.size),
					contour: contourToPsd(ds.contour),
					layerConceals: ds.layerKnocksOut !== false
				})
				break
			}
			case 'inner-shadow': {
				const is = item as InnerShadowFxItem
				out.innerShadow ??= []
				out.innerShadow.push({
					present: true,
					showInDialog: true,
					enabled: is.enabled,
					blendMode: imageLabBlendModeToPsd(is.blendMode),
					color: hexToPsdRgb(is.color),
					opacity: is.opacity,
					useGlobalLight: is.useGlobalLight,
					angle: is.angle,
					distance: pxUnit(is.distance),
					choke: pxUnit(is.choke * 100),
					size: pxUnit(is.size),
					contour: contourToPsd(is.contour)
				})
				break
			}
			case 'outer-glow': {
				const og = item as OuterGlowFxItem
				out.outerGlow = {
					present: true,
					showInDialog: true,
					enabled: og.enabled,
					blendMode: imageLabBlendModeToPsd(og.blendMode),
					color: hexToPsdRgb(og.color),
					opacity: og.opacity,
					technique: og.technique,
					choke: pxUnit(og.spread * 100),
					size: pxUnit(og.size),
					range: og.range,
					noise: og.noise,
					contour: contourToPsd(og.contour),
					...(og.fillType === 'gradient' && og.gradient
						? { gradient: fxGradientToPsd(og.gradient) }
						: {})
				}
				break
			}
			case 'inner-glow': {
				const ig = item as InnerGlowFxItem
				out.innerGlow = {
					present: true,
					showInDialog: true,
					enabled: ig.enabled,
					blendMode: imageLabBlendModeToPsd(ig.blendMode),
					color: hexToPsdRgb(ig.color),
					opacity: ig.opacity,
					technique: ig.technique,
					source: ig.source,
					choke: pxUnit(ig.choke * 100),
					size: pxUnit(ig.size),
					range: ig.range,
					noise: ig.noise,
					contour: contourToPsd(ig.contour),
					...(ig.fillType === 'gradient' && ig.gradient
						? { gradient: fxGradientToPsd(ig.gradient) }
						: {})
				}
				break
			}
			case 'bevel': {
				const bv = item as BevelFxItem
				out.bevel = {
					present: true,
					showInDialog: true,
					enabled: bv.enabled,
					style: bevelStyleToPsd(bv.style),
					technique: bevelTechToPsd(bv.technique),
					strength: bv.depth,
					direction: bv.direction as PsdBevelDirection,
					size: pxUnit(bv.size),
					soften: pxUnit(bv.soften),
					useGlobalLight: bv.useGlobalLight,
					angle: bv.angle,
					altitude: bv.altitude,
					highlightBlendMode: imageLabBlendModeToPsd(bv.highlightMode),
					highlightColor: hexToPsdRgb(bv.highlightColor),
					highlightOpacity: bv.highlightOpacity,
					shadowBlendMode: imageLabBlendModeToPsd(bv.shadowMode),
					shadowColor: hexToPsdRgb(bv.shadowColor),
					shadowOpacity: bv.shadowOpacity,
					contour: contourToPsd(bv.glossContour),
					useShape: Boolean(bv.contourEnabled),
					shapeContour: contourToPsd(bv.contour),
					range: bv.contourRange ?? 0.5
				}
				break
			}
			case 'satin': {
				const sa = item as SatinFxItem
				out.satin = {
					present: true,
					showInDialog: true,
					enabled: sa.enabled,
					blendMode: imageLabBlendModeToPsd(sa.blendMode),
					color: hexToPsdRgb(sa.color),
					opacity: sa.opacity,
					angle: sa.angle,
					distance: pxUnit(sa.distance),
					size: pxUnit(sa.size),
					invert: sa.invert,
					contour: contourToPsd(sa.contour)
				}
				break
			}
			case 'color-overlay': {
				const co = item as ColorOverlayFxItem
				out.solidFill ??= []
				out.solidFill.push({
					present: true,
					showInDialog: true,
					enabled: co.enabled,
					blendMode: imageLabBlendModeToPsd(co.blendMode),
					color: hexToPsdRgb(co.color),
					opacity: co.opacity
				})
				break
			}
			case 'gradient-overlay': {
				const go = item as GradientOverlayFxItem
				out.gradientOverlay ??= []
				out.gradientOverlay.push({
					present: true,
					showInDialog: true,
					enabled: go.enabled,
					blendMode: imageLabBlendModeToPsd(go.blendMode),
					opacity: go.opacity,
					type: fxGradKindToPsd(go.gradient.kind),
					angle: go.gradient.angleDeg,
					scale: go.scale,
					align: go.alignWithLayer,
					dither: go.dither,
					reverse: go.reverse,
					offset: { x: go.offsetX * 100, y: go.offsetY * 100 },
					gradient: fxGradientToPsd(go.gradient)
				})
				break
			}
			case 'pattern-overlay': {
				const po = item as PatternOverlayFxItem
				out.patternOverlay = {
					present: true,
					showInDialog: true,
					enabled: po.enabled,
					blendMode: imageLabBlendModeToPsd(po.blendMode),
					opacity: po.opacity,
					scale: po.pattern.scale,
					angle: po.pattern.rotationDeg,
					phase: { x: po.pattern.offsetX, y: po.pattern.offsetY },
					pattern: { name: po.pattern.patternId, id: po.pattern.seed || po.pattern.patternId }
				}
				break
			}
			case 'stroke': {
				const st = item as StrokeFxItem
				out.stroke ??= []
				out.stroke.push({
					present: true,
					showInDialog: true,
					enabled: st.enabled,
					overprint: Boolean(st.overprint),
					size: pxUnit(st.size),
					position: st.position,
					fillType: st.fillType,
					blendMode: imageLabBlendModeToPsd(st.blendMode),
					opacity: st.opacity,
					color: hexToPsdRgb(st.color),
					...(st.fillType === 'gradient' && st.gradient
						? {
								gradient: {
									...fxGradientToPsd(st.gradient)!,
									style: fxGradKindToPsd(st.gradient.kind),
									angle: st.gradient.angleDeg
								}
							}
						: {}),
					...(st.fillType === 'pattern' && st.pattern
						? {
								pattern: {
									name: st.pattern.patternId,
									id: st.pattern.seed || st.pattern.patternId,
									scale: st.pattern.scale,
									angle: st.pattern.rotationDeg
								}
							}
						: {})
				})
				break
			}
		}
	}
	return out
}

export function psdEffectsToIl(effects?: PsdLayerEffectsInfo): LayerEffectsV2 | undefined {
	if (!effects) return undefined
	const items: LayerFxItem[] = []

	for (const ds of effects.dropShadow ?? []) {
		if (ds.present === false) continue
		items.push({
			id: makeId('fx'),
			kind: 'drop-shadow',
			enabled: ds.enabled !== false,
			blendMode: psdBlendModeToImageLab(ds.blendMode),
			opacity: typeof ds.opacity === 'number' ? Math.max(0, Math.min(1, ds.opacity)) : 0.45,
			color: rgbColorToHex(ds.color),
			useGlobalLight: ds.useGlobalLight !== false,
			angle: typeof ds.angle === 'number' ? ds.angle : 120,
			distance: unitPx(ds.distance),
			spread: Math.max(0, Math.min(1, unitPx(ds.choke) / 100)),
			size: unitPx(ds.size),
			noise: 0,
			contour: psdContourToIl(ds.contour) ?? createContourSpec('linear'),
			layerKnocksOut: ds.layerConceals !== false
		})
	}
	for (const is of effects.innerShadow ?? []) {
		if (is.present === false) continue
		items.push({
			id: makeId('fx'),
			kind: 'inner-shadow',
			enabled: is.enabled !== false,
			blendMode: psdBlendModeToImageLab(is.blendMode),
			opacity: typeof is.opacity === 'number' ? Math.max(0, Math.min(1, is.opacity)) : 0.45,
			color: rgbColorToHex(is.color),
			useGlobalLight: is.useGlobalLight !== false,
			angle: typeof is.angle === 'number' ? is.angle : 120,
			distance: unitPx(is.distance),
			choke: Math.max(0, Math.min(1, unitPx(is.choke) / 100)),
			size: unitPx(is.size),
			noise: 0,
			contour: psdContourToIl(is.contour) ?? createContourSpec('linear')
		})
	}
	if (effects.outerGlow && effects.outerGlow.present !== false) {
		const og = effects.outerGlow
		items.push({
			id: makeId('fx'),
			kind: 'outer-glow',
			enabled: og.enabled !== false,
			blendMode: psdBlendModeToImageLab(og.blendMode),
			opacity: typeof og.opacity === 'number' ? Math.max(0, Math.min(1, og.opacity)) : 0.7,
			fillType: og.gradient ? 'gradient' : 'color',
			color: rgbColorToHex(og.color),
			...(og.gradient ? { gradient: psdGradientToIl(og.gradient) } : {}),
			technique: og.technique === 'precise' ? 'precise' : 'softer',
			spread: Math.max(0, Math.min(1, unitPx(og.choke) / 100)),
			size: Math.max(1, unitPx(og.size) || 16),
			noise: typeof og.noise === 'number' ? Math.max(0, Math.min(1, og.noise)) : 0,
			range: typeof og.range === 'number' ? Math.max(0.1, Math.min(1, og.range)) : 0.5,
			contour: psdContourToIl(og.contour) ?? createContourSpec('linear')
		})
	}
	if (effects.innerGlow && effects.innerGlow.present !== false) {
		const ig = effects.innerGlow
		items.push({
			id: makeId('fx'),
			kind: 'inner-glow',
			enabled: ig.enabled !== false,
			blendMode: psdBlendModeToImageLab(ig.blendMode),
			opacity: typeof ig.opacity === 'number' ? Math.max(0, Math.min(1, ig.opacity)) : 0.65,
			fillType: ig.gradient ? 'gradient' : 'color',
			color: rgbColorToHex(ig.color),
			...(ig.gradient ? { gradient: psdGradientToIl(ig.gradient) } : {}),
			technique: ig.technique === 'precise' ? 'precise' : 'softer',
			source: ig.source === 'center' ? 'center' : 'edge',
			choke: Math.max(0, Math.min(1, unitPx(ig.choke) / 100)),
			size: Math.max(1, unitPx(ig.size) || 12),
			noise: typeof ig.noise === 'number' ? Math.max(0, Math.min(1, ig.noise)) : 0,
			range: typeof ig.range === 'number' ? Math.max(0.1, Math.min(1, ig.range)) : 0.5,
			contour: psdContourToIl(ig.contour) ?? createContourSpec('linear')
		})
	}
	if (effects.bevel && effects.bevel.present !== false) {
		const bv = effects.bevel
		items.push({
			id: makeId('fx'),
			kind: 'bevel',
			enabled: bv.enabled !== false,
			blendMode: 'normal',
			opacity: 1,
			style: psdBevelStyleToIl(bv.style),
			technique: psdBevelTechToIl(bv.technique),
			depth: typeof bv.strength === 'number' ? Math.max(0.1, Math.min(4, bv.strength)) : 1,
			direction: bv.direction === 'down' ? 'down' : 'up',
			size: Math.max(1, unitPx(bv.size) || 6),
			soften: unitPx(bv.soften),
			useGlobalLight: bv.useGlobalLight !== false,
			angle: typeof bv.angle === 'number' ? bv.angle : 120,
			altitude: typeof bv.altitude === 'number' ? bv.altitude : 30,
			glossContour: psdContourToIl(bv.contour) ?? createContourSpec('linear'),
			highlightMode: psdBlendModeToImageLab(bv.highlightBlendMode),
			highlightColor: rgbColorToHex(bv.highlightColor),
			highlightOpacity:
				typeof bv.highlightOpacity === 'number'
					? Math.max(0, Math.min(1, bv.highlightOpacity))
					: 0.72,
			shadowMode: psdBlendModeToImageLab(bv.shadowBlendMode),
			shadowColor: rgbColorToHex(bv.shadowColor),
			shadowOpacity:
				typeof bv.shadowOpacity === 'number' ? Math.max(0, Math.min(1, bv.shadowOpacity)) : 0.55,
			contourEnabled: Boolean(bv.useShape),
			contour: psdContourToIl(bv.shapeContour) ?? createContourSpec('linear'),
			contourRange: typeof bv.range === 'number' ? Math.max(0.1, Math.min(1, bv.range)) : 0.5
		})
	}
	if (effects.satin && effects.satin.present !== false) {
		const sa = effects.satin
		items.push({
			id: makeId('fx'),
			kind: 'satin',
			enabled: sa.enabled !== false,
			blendMode: psdBlendModeToImageLab(sa.blendMode),
			opacity: typeof sa.opacity === 'number' ? Math.max(0, Math.min(1, sa.opacity)) : 0.5,
			color: rgbColorToHex(sa.color),
			angle: typeof sa.angle === 'number' ? sa.angle : 19,
			distance: unitPx(sa.distance),
			size: Math.max(1, unitPx(sa.size) || 12),
			invert: Boolean(sa.invert),
			contour: psdContourToIl(sa.contour) ?? createContourSpec('gaussian')
		})
	}
	for (const sf of effects.solidFill ?? []) {
		if (sf.present === false) continue
		items.push({
			id: makeId('fx'),
			kind: 'color-overlay',
			enabled: sf.enabled !== false,
			blendMode: psdBlendModeToImageLab(sf.blendMode),
			opacity: typeof sf.opacity === 'number' ? Math.max(0, Math.min(1, sf.opacity)) : 1,
			color: rgbColorToHex(sf.color)
		})
	}
	for (const go of effects.gradientOverlay ?? []) {
		if (go.present === false) continue
		items.push({
			id: makeId('fx'),
			kind: 'gradient-overlay',
			enabled: go.enabled !== false,
			blendMode: psdBlendModeToImageLab(go.blendMode),
			opacity: typeof go.opacity === 'number' ? Math.max(0, Math.min(1, go.opacity)) : 1,
			gradient: psdGradientToIl(
				go.gradient,
				go.type,
				go.angle ?? 135,
				Boolean(go.reverse),
				Boolean(go.dither)
			),
			scale: typeof go.scale === 'number' ? Math.max(0.1, Math.min(3, go.scale)) : 1,
			offsetX: (go.offset?.x ?? 0) / 100,
			offsetY: (go.offset?.y ?? 0) / 100,
			alignWithLayer: go.align !== false,
			dither: Boolean(go.dither),
			reverse: Boolean(go.reverse)
		})
	}
	if (effects.patternOverlay && effects.patternOverlay.present !== false) {
		const po = effects.patternOverlay
		const patName = po.pattern?.name
		const validId =
			patName === 'dots' || patName === 'grid' || patName === 'stripes' || patName === 'linen'
				? patName
				: 'linen'
		items.push({
			id: makeId('fx'),
			kind: 'pattern-overlay',
			enabled: po.enabled !== false,
			blendMode: psdBlendModeToImageLab(po.blendMode),
			opacity: typeof po.opacity === 'number' ? Math.max(0, Math.min(1, po.opacity)) : 1,
			pattern: {
				patternId: validId,
				fgColor: '#251e18',
				bgColor: '#f4efe8',
				scale: typeof po.scale === 'number' ? Math.max(0.2, Math.min(4, po.scale)) : 1,
				rotationDeg: po.angle ?? 0,
				offsetX: po.phase?.x ?? 0,
				offsetY: po.phase?.y ?? 0,
				seed: po.pattern?.id || validId
			}
		})
	}
	for (const st of effects.stroke ?? []) {
		if (st.present === false) continue
		const patName = st.pattern?.name
		const validPat =
			patName === 'dots' || patName === 'grid' || patName === 'stripes' || patName === 'linen'
				? patName
				: 'linen'
		items.push({
			id: makeId('fx'),
			kind: 'stroke',
			enabled: st.enabled !== false,
			blendMode: psdBlendModeToImageLab(st.blendMode),
			opacity: typeof st.opacity === 'number' ? Math.max(0, Math.min(1, st.opacity)) : 1,
			size: Math.max(0.5, unitPx(st.size) || 2),
			position: st.position === 'inside' || st.position === 'center' ? st.position : 'outside',
			fillType: st.fillType === 'gradient' || st.fillType === 'pattern' ? st.fillType : 'color',
			color: rgbColorToHex(st.color),
			...(st.gradient
				? { gradient: psdGradientToIl(st.gradient, st.gradient.style, st.gradient.angle ?? 135) }
				: {}),
			...(st.pattern
				? {
						pattern: {
							patternId: validPat,
							fgColor: '#251e18',
							bgColor: '#f4efe8',
							scale: st.pattern.scale ?? 1,
							rotationDeg: st.pattern.angle ?? 0,
							offsetX: 0,
							offsetY: 0,
							seed: st.pattern.id || validPat
						}
					}
				: {}),
			overprint: Boolean(st.overprint)
		})
	}

	if (items.length === 0) return undefined
	return { enabled: effects.disabled !== true, items }
}

function rangeToTuple(r: BlendIfRange): { src: number[]; dst: number[] } {
	return {
		src: [r.srcMin, r.srcMinFeather, r.srcMaxFeather, r.srcMax].map((v) =>
			Math.max(0, Math.min(255, Math.round(v)))
		),
		dst: [r.dstMin, r.dstMinFeather, r.dstMaxFeather, r.dstMax].map((v) =>
			Math.max(0, Math.min(255, Math.round(v)))
		)
	}
}

function tupleToRange(src?: number[], dst?: number[]): BlendIfRange {
	const s = src && src.length === 4 ? src : [0, 0, 255, 255]
	const d = dst && dst.length === 4 ? dst : [0, 0, 255, 255]
	return {
		srcMin: s[0]!,
		srcMinFeather: s[1]!,
		srcMaxFeather: s[2]!,
		srcMax: s[3]!,
		dstMin: d[0]!,
		dstMinFeather: d[1]!,
		dstMaxFeather: d[2]!,
		dstMax: d[3]!
	}
}

function ilBlendIfToPsd(
	blendIf?: LayerBlendOptions['blendIf']
): PsdLayer['blendingRanges'] | undefined {
	if (!blendIf) return undefined
	const hasAny =
		!isDefaultBlendIfRange(blendIf.gray) ||
		!isDefaultBlendIfRange(blendIf.red) ||
		!isDefaultBlendIfRange(blendIf.green) ||
		!isDefaultBlendIfRange(blendIf.blue)
	if (!hasAny) return undefined
	const g = rangeToTuple(blendIf.gray ?? DEFAULT_BLEND_IF_RANGE)
	const r = rangeToTuple(blendIf.red ?? DEFAULT_BLEND_IF_RANGE)
	const gr = rangeToTuple(blendIf.green ?? DEFAULT_BLEND_IF_RANGE)
	const b = rangeToTuple(blendIf.blue ?? DEFAULT_BLEND_IF_RANGE)
	return {
		compositeGrayBlendSource: g.src,
		compositeGraphBlendDestinationRange: g.dst,
		ranges: [
			{ sourceRange: r.src, destRange: r.dst },
			{ sourceRange: gr.src, destRange: gr.dst },
			{ sourceRange: b.src, destRange: b.dst }
		]
	}
}

function psdBlendIfToIl(br?: PsdLayer['blendingRanges']): LayerBlendOptions['blendIf'] | undefined {
	if (!br) return undefined
	const gray = tupleToRange(br.compositeGrayBlendSource, br.compositeGraphBlendDestinationRange)
	const red = br.ranges?.[0]
		? tupleToRange(br.ranges[0].sourceRange, br.ranges[0].destRange)
		: undefined
	const green = br.ranges?.[1]
		? tupleToRange(br.ranges[1].sourceRange, br.ranges[1].destRange)
		: undefined
	const blue = br.ranges?.[2]
		? tupleToRange(br.ranges[2].sourceRange, br.ranges[2].destRange)
		: undefined
	const hasAny =
		!isDefaultBlendIfRange(gray) ||
		!isDefaultBlendIfRange(red) ||
		!isDefaultBlendIfRange(green) ||
		!isDefaultBlendIfRange(blue)
	if (!hasAny) return undefined
	return {
		gray,
		...(red && !isDefaultBlendIfRange(red) ? { red } : {}),
		...(green && !isDefaultBlendIfRange(green) ? { green } : {}),
		...(blue && !isDefaultBlendIfRange(blue) ? { blue } : {})
	}
}

/**
 * Aligns a PSD layer mask (`mask.top/left/right/bottom`, `defaultColor`) into the layer's
 * local `[0..layerW, 0..layerH]` RGBA grayscale buffer (white = reveal, black = hide).
 */
function buildAlignedMaskDataUrl(
	psdLayer: PsdLayer,
	layerX: number,
	layerY: number,
	layerW: number,
	layerH: number
): string | undefined {
	const mask = psdLayer.mask
	if (!mask?.imageData) return undefined
	const mw = mask.imageData.width
	const mh = mask.imageData.height
	const mData = mask.imageData.data
	if (mw <= 0 || mh <= 0) return undefined

	const out = new Uint8ClampedArray(layerW * layerH * 4)
	const defVal = mask.defaultColor === 0 ? 0 : 255
	for (let i = 0; i < layerW * layerH; i++) {
		const o = i * 4
		out[o] = defVal
		out[o + 1] = defVal
		out[o + 2] = defVal
		out[o + 3] = 255
	}

	const maskX = mask.left ?? 0
	const maskY = mask.top ?? 0
	const offX = maskX - layerX
	const offY = maskY - layerY

	for (let y = 0; y < mh; y++) {
		const ly = y + offY
		if (ly < 0 || ly >= layerH) continue
		for (let x = 0; x < mw; x++) {
			const lx = x + offX
			if (lx < 0 || lx >= layerW) continue
			const v = mData[(y * mw + x) * 4] ?? defVal
			const dst = (ly * layerW + lx) * 4
			out[dst] = v
			out[dst + 1] = v
			out[dst + 2] = v
			out[dst + 3] = 255
		}
	}

	return pixelDataToPngDataUrl(out, layerW, layerH)
}

function extractTextStyleFromPsd(psdLayer: PsdLayer): TextLayerStyle | undefined {
	const txt = psdLayer.text
	if (!txt?.text) return undefined
	const style = txt.style ?? txt.styleRuns?.[0]?.style
	const para = txt.paragraphStyle ?? txt.paragraphStyleRuns?.[0]?.style
	const alignRaw = para?.justification
	const align: TextLayerStyle['align'] =
		alignRaw === 'center' ? 'center' : alignRaw === 'right' ? 'right' : 'left'
	const fontName = style?.font?.name?.trim() || 'Raleway'
	const fontSize = Math.max(8, Math.min(400, Math.round(style?.fontSize ?? 48)))
	const isBold = Boolean(style?.fauxBold || /bold|black|heavy/i.test(fontName))
	const isItalic = Boolean(style?.fauxItalic || /italic|oblique/i.test(fontName))

	return {
		text: txt.text.replace(/\r/g, '\n'),
		fontFamily: fontName,
		fontSize,
		fontWeight: isBold ? 700 : 500,
		italic: isItalic,
		letterSpacing:
			typeof style?.tracking === 'number' ? Number((style.tracking / 1000).toFixed(2)) : 0,
		lineHeight:
			typeof style?.leading === 'number' && style.leading > 0
				? Number(Math.max(0.8, Math.min(3, style.leading / fontSize)).toFixed(2))
				: 1.2,
		color: rgbColorToHex(style?.fillColor),
		align,
		shadowBlur: 0,
		shadowColor: 'rgba(0,0,0,0.35)',
		shadowOffsetX: 0,
		shadowOffsetY: 0
	}
}

function mapPsdAdjustmentToColorAdjustments(
	adj: NonNullable<PsdLayer['adjustment']>
): ColorAdjustments | null {
	const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
	switch (adj.type) {
		case 'exposure':
			return {
				...DEFAULT_ADJUSTMENTS,
				exposure: clamp(adj.exposure ?? 0, -2, 2),
				blacks: clamp((adj.offset ?? 0) * 2, -1, 1)
			}
		case 'brightness/contrast':
			return {
				...DEFAULT_ADJUSTMENTS,
				exposure: clamp((adj.brightness ?? 0) / 100, -2, 2),
				contrast: clamp((adj.contrast ?? 0) / 100, -0.8, 1.2)
			}
		case 'vibrance':
			return {
				...DEFAULT_ADJUSTMENTS,
				saturation: clamp(((adj.saturation ?? 0) + (adj.vibrance ?? 0) * 0.5) / 100, -1, 1)
			}
		case 'hue/saturation':
			return {
				...DEFAULT_ADJUSTMENTS,
				saturation: clamp((adj.master?.saturation ?? 0) / 100, -1, 1),
				exposure: clamp((adj.master?.lightness ?? 0) / 100, -2, 2)
			}
		case 'black & white':
			return {
				...DEFAULT_ADJUSTMENTS,
				saturation: -1
			}
		case 'curves': {
			const toPts = (ch?: { input: number; output: number }[]) => {
				if (!ch || ch.length < 2) return undefined
				return ch
					.map((p) => ({ x: clamp(p.input / 255, 0, 1), y: clamp(p.output / 255, 0, 1) }))
					.sort((a, b) => a.x - b.x)
			}
			const chs = adj.channels ?? []
			const identity = () => [
				{ x: 0, y: 0 },
				{ x: 1, y: 1 }
			]
			return {
				...DEFAULT_ADJUSTMENTS,
				curves: {
					rgb: toPts(chs[0]) ?? identity(),
					r: toPts(chs[1]) ?? identity(),
					g: toPts(chs[2]) ?? identity(),
					b: toPts(chs[3]) ?? identity()
				}
			}
		}
		default:
			return null
	}
}

function mapColorAdjustmentsToPsdAdjustment(
	adj: ColorAdjustments
): NonNullable<PsdLayer['adjustment']> {
	if (adj.curves && adj.curves.rgb.length >= 2) {
		const toPsdCh = (pts: { x: number; y: number }[]) =>
			pts.map(({ x, y }) => ({
				input: Math.round(Math.max(0, Math.min(1, x)) * 255),
				output: Math.round(Math.max(0, Math.min(1, y)) * 255)
			}))
		return {
			type: 'curves',
			channels: [
				toPsdCh(adj.curves.rgb),
				toPsdCh(adj.curves.r),
				toPsdCh(adj.curves.g),
				toPsdCh(adj.curves.b)
			]
		}
	}
	if (
		Math.abs(adj.saturation) > 0.05 &&
		Math.abs(adj.exposure) < 0.05 &&
		Math.abs(adj.contrast) < 0.05
	) {
		return {
			type: 'hue/saturation',
			master: {
				hue: 0,
				saturation: Math.round(Math.max(-100, Math.min(100, adj.saturation * 100))),
				lightness: 0
			}
		}
	}
	if (Math.abs(adj.contrast) > 0.01) {
		return {
			type: 'brightness/contrast',
			brightness: Math.round(Math.max(-150, Math.min(150, adj.exposure * 100))),
			contrast: Math.round(Math.max(-50, Math.min(100, adj.contrast * 100)))
		}
	}
	return {
		type: 'exposure',
		exposure: Number(Math.max(-4, Math.min(4, adj.exposure)).toFixed(2)),
		offset: Number(Math.max(-0.5, Math.min(0.5, (adj.blacks ?? 0) * 0.5)).toFixed(3)),
		gamma: 1
	}
}

/**
 * Parses a Photoshop / Procreate / Photopea `.psd` binary buffer into a full multi-layer
 * ImageLab `StudioDocument` (layers, groups, masks, clipping, blend modes, guides, text).
 */
export function importPsdToDocument(bytes: Uint8Array, fileName = 'Imported.psd'): StudioDocument {
	if (
		bytes.length < 26 ||
		bytes[0] !== 0x38 ||
		bytes[1] !== 0x42 ||
		bytes[2] !== 0x50 ||
		bytes[3] !== 0x53
	) {
		throw new Error('Invalid PSD file: missing 8BPS header')
	}

	const psd = readPsd(bytes, {
		useImageData: true,
		skipThumbnail: true,
		skipCompositeImageData: false
	})

	const docW = Math.max(1, Math.min(8192, Math.round(psd.width || 1024)))
	const docH = Math.max(1, Math.min(8192, Math.round(psd.height || 1024)))
	const docName = fileName.replace(/\.psd$/i, '').trim() || 'PSD Document'
	const aspectRatio = pickClosestAspectRatio(docW, docH).aspectRatio

	const layers: Layer[] = []
	const groups: LayerGroup[] = []
	let skippedAdjustmentCount = 0

	const walkChildren = (
		children: PsdLayer[] | undefined,
		parentGroupId?: string,
		parentVisible = true
	) => {
		if (!children) return
		for (const node of children) {
			const nodeVisible = node.hidden !== true
			const nodeOpacity =
				typeof node.opacity === 'number' ? Math.max(0, Math.min(1, node.opacity)) : 1

			if (node.children && node.children.length > 0) {
				const grpId = makeId('grp')
				groups.push({
					id: grpId,
					name: node.name?.trim() || 'Group',
					visible: parentVisible && nodeVisible,
					locked: Boolean(node.protected?.position || node.protected?.composite),
					opacity: nodeOpacity,
					collapsed: node.opened === false
				})
				walkChildren(node.children, grpId, parentVisible && nodeVisible)
				continue
			}

			const textStyle = extractTextStyleFromPsd(node)
			const imgData = node.imageData
			const rawLeft = Math.round(node.left ?? 0)
			const rawTop = Math.round(node.top ?? 0)
			const rawW = imgData?.width ?? Math.max(0, Math.round((node.right ?? 0) - rawLeft))
			const rawH = imgData?.height ?? Math.max(0, Math.round((node.bottom ?? 0) - rawTop))

			// Convert supported Photoshop Adjustment Layers into live GPU Adjustment Layers
			if (!textStyle && (!imgData || rawW <= 0 || rawH <= 0)) {
				if (node.adjustment) {
					const mappedAdj = mapPsdAdjustmentToColorAdjustments(node.adjustment)
					if (mappedAdj) {
						const maskDataUrl = buildAlignedMaskDataUrl(node, 0, 0, docW, docH)
						layers.push({
							id: makeId('adj'),
							name: node.name?.trim() || 'Adjustment',
							kind: 'adjustment',
							visible: nodeVisible,
							locked: Boolean(node.protected?.position || node.protected?.composite),
							opacity: nodeOpacity,
							blendMode: psdBlendModeToImageLab(node.blendMode),
							x: 0,
							y: 0,
							width: docW,
							height: docH,
							scaleX: 1,
							scaleY: 1,
							rotation: 0,
							zDepth: 0.5,
							enabledModules: ['tone', 'darkroom', 'wheels'],
							...(maskDataUrl
								? {
										maskDataUrl,
										maskMode: 'opacity' as const,
										maskDisabled: Boolean(node.mask?.disabled),
										maskDensity:
											typeof node.mask?.userMaskDensity === 'number'
												? Math.max(0, Math.min(1, node.mask.userMaskDensity))
												: 1
									}
								: {}),
							maskInverted: false,
							maskFeather:
								typeof node.mask?.userMaskFeather === 'number'
									? Math.max(0, Math.round(node.mask.userMaskFeather))
									: 0,
							...(node.clipping ? { clippedToBelow: true } : {}),
							...(parentGroupId ? { groupId: parentGroupId } : {}),
							adjustments: mappedAdj,
							perception: {}
						})
					} else {
						skippedAdjustmentCount++
					}
				}
				continue
			}

			const w = Math.max(1, rawW || Math.min(docW, 320))
			const h = Math.max(1, rawH || Math.min(docH, 120))
			const srcDataUrl =
				imgData && imgData.width > 0 && imgData.height > 0
					? pixelDataToPngDataUrl(imgData.data, imgData.width, imgData.height)
					: undefined

			const maskDataUrl = buildAlignedMaskDataUrl(node, rawLeft, rawTop, w, h)
			const isTextLayer = Boolean(textStyle)
			const importedEffects = psdEffectsToIl(node.effects)
			const importedBlendIf = psdBlendIfToIl(node.blendingRanges)
			const importedFillOpacity =
				typeof node.fillOpacity === 'number'
					? Math.max(0, Math.min(1, node.fillOpacity))
					: undefined
			const importedBlendOptions: LayerBlendOptions | undefined =
				node.transparencyShapesLayer === false || importedBlendIf
					? {
							...(node.transparencyShapesLayer === false ? { transparencyShapesLayer: false } : {}),
							...(importedBlendIf ? { blendIf: importedBlendIf } : {})
						}
					: undefined

			layers.push({
				id: makeId('layer'),
				name: node.name?.trim() || (isTextLayer ? textStyle!.text.slice(0, 24) : 'Layer'),
				kind: isTextLayer ? 'text' : 'raster',
				visible: nodeVisible,
				locked: Boolean(node.protected?.position || node.protected?.composite),
				opacity: nodeOpacity,
				...(importedFillOpacity !== undefined ? { fillOpacity: importedFillOpacity } : {}),
				...(importedEffects ? { effects: importedEffects } : {}),
				...(importedBlendOptions ? { blendOptions: importedBlendOptions } : {}),
				blendMode: psdBlendModeToImageLab(node.blendMode),
				x: rawLeft,
				y: rawTop,
				width: w,
				height: h,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: 0.5,
				...(srcDataUrl ? { srcDataUrl } : {}),
				...(isTextLayer ? { textStyle } : {}),
				...(maskDataUrl
					? {
							maskDataUrl,
							maskMode: 'opacity' as const,
							maskDisabled: Boolean(node.mask?.disabled),
							maskDensity:
								typeof node.mask?.userMaskDensity === 'number'
									? Math.max(0, Math.min(1, node.mask.userMaskDensity))
									: 1
						}
					: {}),
				maskInverted: false,
				maskFeather:
					typeof node.mask?.userMaskFeather === 'number'
						? Math.max(0, Math.round(node.mask.userMaskFeather))
						: 0,
				...(node.clipping ? { clippedToBelow: true } : {}),
				...(node.protected?.transparency ? { alphaLock: true } : {}),
				...(parentGroupId ? { groupId: parentGroupId } : {}),
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {}
			})
		}
	}

	walkChildren(psd.children)

	// Flattened PSD fallback (no child layers, only top-level composite imageData)
	if (layers.length === 0 && psd.imageData && psd.imageData.width > 0 && psd.imageData.height > 0) {
		layers.push({
			id: makeId('layer'),
			name: 'Background',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: psd.imageData.width,
			height: psd.imageData.height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.5,
			srcDataUrl: pixelDataToPngDataUrl(
				psd.imageData.data,
				psd.imageData.width,
				psd.imageData.height
			),
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		})
	}

	const guides: CanvasGuide[] = []
	const psdGuides = psd.imageResources?.gridAndGuidesInformation?.guides ?? []
	for (const g of psdGuides) {
		if (typeof g.location !== 'number') continue
		guides.push({
			id: makeId('guide'),
			axis: g.direction === 'vertical' ? 'x' : 'y',
			pos: Math.round(g.location)
		})
	}

	const rawRes = psd.imageResources?.resolutionInfo?.horizontalResolution
	const resUnit = psd.imageResources?.resolutionInfo?.horizontalResolutionUnit
	const parsedDpi =
		typeof rawRes === 'number' && rawRes > 0
			? Math.round(resUnit === 'PPCM' ? rawRes * 2.54 : rawRes)
			: undefined

	const now = Date.now()
	const doc: StudioDocument = {
		id: makeId('doc'),
		name: docName,
		formatVersion: 1,
		width: docW,
		height: docH,
		...(parsedDpi ? { dpi: parsedDpi } : {}),
		aspectRatio,
		backgroundColor: 'transparent',
		layers,
		...(groups.length > 0 ? { groups } : {}),
		...(guides.length > 0 ? { guides } : {}),
		selectedLayerId: layers[layers.length - 1]?.id ?? null,
		relight: defaultRelight(),
		depthFx: defaultDepthFx(),
		references: [],
		brandKit: { swatches: [], fonts: [] },
		conversation: [],
		history: [],
		historyIndex: 0,
		modifiedAt: now,
		lastSavedAt: now,
		sourceFileName: fileName,
		...(skippedAdjustmentCount > 0
			? {
					extensions: {
						psdImportSkippedAdjustments: skippedAdjustmentCount
					}
				}
			: {})
	}

	doc.history = [
		{
			id: makeId('op'),
			label: `Opened ${fileName}`,
			kind: 'import',
			timestamp: new Date().toISOString(),
			snapshot: snapshotFromDoc(doc)
		}
	]

	return doc
}

// --- PSD Export Helpers ---

interface DecodedImage {
	width: number
	height: number
	data: Uint8ClampedArray
}

async function decodeDataUrlToRgba(
	dataUrl: string,
	targetW?: number,
	targetH?: number
): Promise<DecodedImage | null> {
	if (typeof document === 'undefined') {
		// Minimal Node PNG decoder fallback for unit tests (supports 8-bit RGBA uncompressed/zlib PNGs)
		return decodePngDataUrlInNode(dataUrl)
	}
	const img = new Image()
	img.crossOrigin = 'anonymous'
	const loaded = await new Promise<boolean>((resolve) => {
		img.onload = () => resolve(true)
		img.onerror = () => resolve(false)
		img.src = dataUrl
	})
	if (!loaded || img.naturalWidth <= 0 || img.naturalHeight <= 0) return null
	const w = Math.max(1, Math.round(targetW ?? img.naturalWidth))
	const h = Math.max(1, Math.round(targetH ?? img.naturalHeight))
	const c = document.createElement('canvas')
	c.width = w
	c.height = h
	const ctx = c.getContext('2d')
	if (!ctx) return null
	ctx.imageSmoothingEnabled = true
	ctx.imageSmoothingQuality = 'high'
	ctx.drawImage(img, 0, 0, w, h)
	const id = ctx.getImageData(0, 0, w, h)
	return { width: w, height: h, data: id.data }
}

async function decodePngDataUrlInNode(dataUrl: string): Promise<DecodedImage | null> {
	const comma = dataUrl.indexOf(',')
	if (comma < 0 || !dataUrl.startsWith('data:image/png;base64,')) return null
	if (typeof Buffer === 'undefined') return null
	const bytes = new Uint8Array(Buffer.from(dataUrl.slice(comma + 1), 'base64'))
	if (bytes.length < 33 || bytes[0] !== 137 || bytes[1] !== 80) return null
	const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	let off = 8
	let width = 0
	let height = 0
	const idatParts: Uint8Array[] = []
	while (off + 12 <= bytes.length) {
		const len = dv.getUint32(off, false)
		const type = String.fromCharCode(
			bytes[off + 4]!,
			bytes[off + 5]!,
			bytes[off + 6]!,
			bytes[off + 7]!
		)
		const payload = bytes.subarray(off + 8, off + 8 + len)
		if (type === 'IHDR' && len >= 13) {
			width = dv.getUint32(off + 8, false)
			height = dv.getUint32(off + 12, false)
		} else if (type === 'IDAT') {
			idatParts.push(payload)
		} else if (type === 'IEND') {
			break
		}
		off += 12 + len
	}
	if (width <= 0 || height <= 0 || idatParts.length === 0) return null
	const totalLen = idatParts.reduce((s, p) => s + p.length, 0)
	const merged = new Uint8Array(totalLen)
	let pOff = 0
	for (const p of idatParts) {
		merged.set(p, pOff)
		pOff += p.length
	}
	const raw = unzlibSync(merged)
	const stride = 1 + width * 4
	if (raw.length < height * stride) return null
	const out = new Uint8ClampedArray(width * height * 4)
	for (let y = 0; y < height; y++) {
		const srcRow = y * stride
		out.set(raw.subarray(srcRow + 1, srcRow + 1 + width * 4), y * width * 4)
	}
	return { width, height, data: out }
}

async function rasterizeLayerForPsd(
	layer: Layer,
	doc: StudioDocument
): Promise<{ left: number; top: number; image: DecodedImage } | null> {
	const absW = Math.max(1, Math.round(layer.width * Math.abs(layer.scaleX || 1)))
	const absH = Math.max(1, Math.round(layer.height * Math.abs(layer.scaleY || 1)))
	const left = Math.round(layer.x)
	const top = Math.round(layer.y)

	if (typeof document !== 'undefined') {
		if (layer.kind === 'text' && layer.textStyle) {
			const c = renderTextToCanvas(layer.textStyle, absW, absH)
			const id = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
			return { left, top, image: { width: c.width, height: c.height, data: id.data } }
		}
		if (layer.gradientSpec) {
			const c = renderGradientToCanvas(layer.gradientSpec, absW, absH)
			const id = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
			return { left, top, image: { width: c.width, height: c.height, data: id.data } }
		}
		if (layer.patternSpec?.tileDataUrl) {
			const img = new Image()
			img.crossOrigin = 'anonymous'
			const ok = await new Promise<boolean>((resolve) => {
				img.onload = () => resolve(true)
				img.onerror = () => resolve(false)
				img.src = layer.patternSpec!.tileDataUrl!
			})
			if (ok && img.naturalWidth > 0) {
				const c = renderPatternSpecToCanvas(layer.patternSpec, img, absW, absH)
				const id = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
				return { left, top, image: { width: c.width, height: c.height, data: id.data } }
			}
		}
		if (layer.proceduralSpec && !layer.srcDataUrl) {
			const svg = renderProceduralSvgMarkup(layer.proceduralSpec, absW, absH, doc.brandKit)
			const decoded = await decodeDataUrlToRgba(proceduralSvgToDataUrl(svg), absW, absH)
			if (decoded) return { left, top, image: decoded }
		}
		if (layer.kind === 'svg' && layer.svgMarkup && !layer.srcDataUrl) {
			const safe = sanitizeSvgMarkup(layer.svgMarkup)
			const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safe)}`
			const decoded = await decodeDataUrlToRgba(url, absW, absH)
			if (decoded) return { left, top, image: decoded }
		}
	}

	if (layer.srcDataUrl) {
		const decoded = await decodeDataUrlToRgba(layer.srcDataUrl, absW, absH)
		if (decoded) return { left, top, image: decoded }
	}
	return null
}

/**
 * Exports a `StudioDocument` into a standard layered Adobe `.psd` binary buffer
 * compatible with Photoshop, Procreate, and Photopea.
 */
export async function exportDocumentToPsd(
	doc: StudioDocument,
	options: PsdExportOptions = {}
): Promise<Uint8Array> {
	const includeComposite = options.includeComposite !== false
	const preserveText = options.preserveText !== false
	const includeMasks = options.includeMasks !== false
	const includeGroups = options.includeGroups !== false
	const includeBackground = options.includeBackground !== false
	const dpi = Math.max(1, Math.round(options.dpi ?? 72))
	const docW = Math.max(1, Math.round(doc.width))
	const docH = Math.max(1, Math.round(doc.height))

	const groupById = new Map<string, LayerGroup>()
	for (const g of doc.groups ?? []) groupById.set(g.id, g)

	const buildPsdLeaf = async (layer: Layer): Promise<PsdLayer | null> => {
		if (layer.kind === 'adjustment') {
			const adjPsdLayer: PsdLayer = {
				name: layer.name || 'Adjustment',
				left: 0,
				top: 0,
				right: 0,
				bottom: 0,
				opacity: Math.max(0, Math.min(1, layer.opacity)),
				hidden: !layer.visible,
				blendMode: imageLabBlendModeToPsd(layer.blendMode),
				clipping: Boolean(layer.clippedToBelow),
				adjustment: mapColorAdjustmentsToPsdAdjustment(layer.adjustments),
				protected: {
					position: layer.locked,
					composite: layer.locked
				}
			}
			if (includeMasks && layer.maskDataUrl && (layer.maskMode ?? 'opacity') === 'opacity') {
				const decodedMask = await decodeDataUrlToRgba(layer.maskDataUrl, docW, docH)
				if (decodedMask) {
					if (layer.maskInverted) {
						for (let i = 0; i < decodedMask.data.length; i += 4) {
							const inv = 255 - decodedMask.data[i]!
							decodedMask.data[i] = inv
							decodedMask.data[i + 1] = inv
							decodedMask.data[i + 2] = inv
						}
					}
					adjPsdLayer.mask = {
						left: 0,
						top: 0,
						right: decodedMask.width,
						bottom: decodedMask.height,
						defaultColor: 255,
						disabled: Boolean(layer.maskDisabled),
						userMaskDensity: Math.max(0, Math.min(1, layer.maskDensity ?? 1)),
						userMaskFeather: Math.max(0, layer.maskFeather || 0),
						imageData: {
							width: decodedMask.width,
							height: decodedMask.height,
							data: decodedMask.data
						}
					}
				}
			}
			return adjPsdLayer
		}

		const rendered = await rasterizeLayerForPsd(layer, doc)
		const absW = Math.max(1, Math.round(layer.width * Math.abs(layer.scaleX || 1)))
		const absH = Math.max(1, Math.round(layer.height * Math.abs(layer.scaleY || 1)))
		const left = rendered?.left ?? Math.round(layer.x)
		const top = rendered?.top ?? Math.round(layer.y)
		const width = rendered?.image.width ?? absW
		const height = rendered?.image.height ?? absH

		if (!rendered && !(preserveText && layer.kind === 'text' && layer.textStyle)) {
			return null
		}

		const psdLayer: PsdLayer = {
			name: layer.name || 'Layer',
			left,
			top,
			right: left + width,
			bottom: top + height,
			opacity: Math.max(0, Math.min(1, layer.opacity)),
			hidden: !layer.visible,
			blendMode: imageLabBlendModeToPsd(layer.blendMode),
			clipping: Boolean(layer.clippedToBelow),
			protected: {
				position: layer.locked,
				composite: layer.locked,
				transparency: Boolean(layer.alphaLock)
			}
		}

		if (rendered) {
			psdLayer.imageData = {
				width: rendered.image.width,
				height: rendered.image.height,
				data: rendered.image.data
			}
		}

		if (preserveText && layer.kind === 'text' && layer.textStyle) {
			const ts = layer.textStyle
			psdLayer.text = {
				text: ts.text.replace(/\n/g, '\r'),
				transform: [1, 0, 0, 1, left, top + ts.fontSize],
				style: {
					font: { name: ts.fontFamily },
					fontSize: ts.fontSize,
					fauxBold: ts.fontWeight >= 600,
					fauxItalic: ts.italic,
					fillColor: hexToPsdRgb(ts.color)
				},
				paragraphStyle: {
					justification: ts.align
				}
			}
		}

		if (includeMasks && layer.maskDataUrl && (layer.maskMode ?? 'opacity') === 'opacity') {
			const decodedMask = await decodeDataUrlToRgba(layer.maskDataUrl, width, height)
			if (decodedMask) {
				// Apply mask inversion into channel data so Photoshop matches ImageLab
				if (layer.maskInverted) {
					for (let i = 0; i < decodedMask.data.length; i += 4) {
						const inv = 255 - decodedMask.data[i]!
						decodedMask.data[i] = inv
						decodedMask.data[i + 1] = inv
						decodedMask.data[i + 2] = inv
					}
				}
				psdLayer.mask = {
					left,
					top,
					right: left + decodedMask.width,
					bottom: top + decodedMask.height,
					defaultColor: 255,
					disabled: Boolean(layer.maskDisabled),
					userMaskDensity: Math.max(0, Math.min(1, layer.maskDensity ?? 1)),
					userMaskFeather: Math.max(0, layer.maskFeather || 0),
					imageData: {
						width: decodedMask.width,
						height: decodedMask.height,
						data: decodedMask.data
					}
				}
			}
		}

		const psdEffects = ilEffectsToPsd(layer)
		if (psdEffects) psdLayer.effects = psdEffects
		if (layer.fillOpacity !== undefined && layer.fillOpacity < 0.999) {
			psdLayer.fillOpacity = Math.max(0, Math.min(1, layer.fillOpacity))
		}
		if (layer.blendOptions?.transparencyShapesLayer === false) {
			psdLayer.transparencyShapesLayer = false
		}
		const psdBlendingRanges = ilBlendIfToPsd(layer.blendOptions?.blendIf)
		if (psdBlendingRanges) psdLayer.blendingRanges = psdBlendingRanges

		return psdLayer
	}

	// Build bottom-to-top PSD layer tree (contiguous grouped layers fold into PSD folder nodes)
	const rootChildren: PsdLayer[] = []
	const groupFolders = new Map<string, PsdLayer>()

	for (const layer of doc.layers) {
		if (layer.isAiGuide) continue
		const leaf = await buildPsdLeaf(layer)
		if (!leaf) continue

		if (includeGroups && layer.groupId && groupById.has(layer.groupId)) {
			let folder = groupFolders.get(layer.groupId)
			if (!folder) {
				const grp = groupById.get(layer.groupId)!
				folder = {
					name: grp.name || 'Group',
					hidden: !grp.visible,
					opacity: Math.max(0, Math.min(1, grp.opacity)),
					opened: !grp.collapsed,
					blendMode: 'pass through',
					protected: {
						position: grp.locked,
						composite: grp.locked
					},
					children: []
				}
				groupFolders.set(layer.groupId, folder)
				rootChildren.push(folder)
			}
			folder.children!.push(leaf)
		} else {
			rootChildren.push(leaf)
		}
	}

	// Prepend locked bottom 'Background' raster layer when canvas backgroundColor is opaque
	// (prevents Photoshop from opening painted artboards over a transparent checkerboard)
	const bgHex =
		includeBackground &&
		doc.backgroundColor &&
		doc.backgroundColor !== 'transparent' &&
		doc.backgroundColor !== 'none'
			? parseFlexibleHex(doc.backgroundColor)
			: null

	if (bgHex) {
		const bottom = rootChildren[0]
		const alreadyHasNamedBg =
			bottom !== undefined && !bottom.children && bottom.name?.trim().toLowerCase() === 'background'
		let bottomCoversCanvasOpaquely = false
		if (
			bottom &&
			!bottom.children &&
			!bottom.hidden &&
			!bottom.mask &&
			(bottom.opacity ?? 1) >= 0.999 &&
			(bottom.blendMode ?? 'normal') === 'normal' &&
			(bottom.left ?? 0) <= 0 &&
			(bottom.top ?? 0) <= 0 &&
			(bottom.right ?? 0) >= docW &&
			(bottom.bottom ?? 0) >= docH &&
			bottom.imageData?.data
		) {
			const px = bottom.imageData.data
			bottomCoversCanvasOpaquely = true
			for (let i = 3; i < px.length; i += 4) {
				if (px[i]! < 255) {
					bottomCoversCanvasOpaquely = false
					break
				}
			}
		}

		if (!alreadyHasNamedBg && !bottomCoversCanvasOpaquely) {
			const { r, g, b } = hexToRgb(bgHex)
			const bgRgba = new Uint8ClampedArray(docW * docH * 4)
			for (let i = 0; i < bgRgba.length; i += 4) {
				bgRgba[i] = r
				bgRgba[i + 1] = g
				bgRgba[i + 2] = b
				bgRgba[i + 3] = 255
			}
			rootChildren.unshift({
				name: 'Background',
				left: 0,
				top: 0,
				right: docW,
				bottom: docH,
				opacity: 1,
				hidden: false,
				blendMode: 'normal',
				protected: {
					position: true,
					composite: true,
					transparency: true
				},
				imageData: {
					width: docW,
					height: docH,
					data: bgRgba
				}
			})
		}
	}

	const psd: Psd = {
		width: docW,
		height: docH,
		channels: 4,
		bitsPerChannel: 8,
		colorMode: 3, // RGB
		children: rootChildren,
		imageResources: {
			resolutionInfo: {
				horizontalResolution: dpi,
				horizontalResolutionUnit: 'PPI',
				widthUnit: 'Inches',
				verticalResolution: dpi,
				verticalResolutionUnit: 'PPI',
				heightUnit: 'Inches'
			},
			...(doc.guides && doc.guides.length > 0
				? {
						gridAndGuidesInformation: {
							guides: doc.guides.map((g) => ({
								location: g.pos,
								direction: g.axis === 'x' ? 'vertical' : 'horizontal'
							}))
						}
					}
				: {})
		}
	}

	if (includeComposite && options.compositeImageData) {
		psd.imageData = options.compositeImageData
	}

	const arrayBuf = writePsd(psd, {
		generateThumbnail: false,
		invalidateTextLayers: false
	})
	return new Uint8Array(arrayBuf)
}

export function formatPsdImportToast(
	fileName: string,
	doc: StudioDocument
): { message: string; tone: 'success' | 'info' } {
	const skipped =
		typeof doc.extensions?.psdImportSkippedAdjustments === 'number'
			? doc.extensions.psdImportSkippedAdjustments
			: 0
	if (skipped > 0) {
		return {
			message: `Imported ${fileName} (${doc.layers.length} layers · ${skipped} unsupported PSD adjustment${skipped === 1 ? '' : 's'} skipped)`,
			tone: 'info'
		}
	}
	return {
		message: `Imported ${fileName} (${doc.layers.length} layers)`,
		tone: 'success'
	}
}
