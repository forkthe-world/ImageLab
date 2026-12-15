// Layered Adobe PSD Import & Export Engine (ag-psd, MIT)
// ------------------------------------------------------
// Description: Bidirectional .psd interoperability preserving raster layers, groups,
// opacity masks, clipping masks, blend modes, opacity, visibility, guides, and editable text
// layers — works in both Browser (Canvas2D) and Node unit tests (pure PNG codec via fflate).

import {
	initializeCanvas,
	readPsd,
	writePsd,
	type Layer as PsdLayer,
	type PixelArray,
	type Psd
} from 'ag-psd'
import { unzlibSync, zlibSync } from 'fflate'
import { hexToRgb, parseFlexibleHex } from './colorMath'
import { DEFAULT_ADJUSTMENTS, defaultDepthFx, defaultRelight } from './demoProjects'
import { renderGradientToCanvas } from './fillEngine'
import { snapshotFromDoc } from './historyDelta'
import { makeId } from './id'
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
	multiply: 'multiply',
	screen: 'screen',
	overlay: 'overlay',
	darken: 'darken',
	'darker color': 'darken',
	lighten: 'lighten',
	'lighter color': 'lighten',
	'color dodge': 'color-dodge',
	'linear dodge': 'screen',
	'color burn': 'color-burn',
	'linear burn': 'multiply',
	'hard light': 'hard-light',
	'vivid light': 'hard-light',
	'linear light': 'hard-light',
	'pin light': 'hard-light',
	'soft light': 'soft-light',
	difference: 'difference',
	exclusion: 'exclusion',
	subtract: 'difference'
}

const IL_TO_PSD_BLEND: Record<BlendMode, NonNullable<PsdLayer['blendMode']>> = {
	normal: 'normal',
	multiply: 'multiply',
	screen: 'screen',
	overlay: 'overlay',
	darken: 'darken',
	lighten: 'lighten',
	'color-dodge': 'color dodge',
	'color-burn': 'color burn',
	'hard-light': 'hard light',
	'soft-light': 'soft light',
	difference: 'difference',
	exclusion: 'exclusion'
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

			layers.push({
				id: makeId('layer'),
				name: node.name?.trim() || (isTextLayer ? textStyle!.text.slice(0, 24) : 'Layer'),
				kind: isTextLayer ? 'text' : 'raster',
				visible: nodeVisible,
				locked: Boolean(node.protected?.position || node.protected?.composite),
				opacity: nodeOpacity,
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
