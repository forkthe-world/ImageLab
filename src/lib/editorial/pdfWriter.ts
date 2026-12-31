// Pure-TS Multi-Page Vector Print PDF 1.7 Writer (M4)
// ---------------------------------------------------
// Description: Zero-new-dependency commercial print PDF 1.7 generator powered by already-bundled
// `fflate` (FlateDecode zlib compression) and `opentype.js` (1-click Outline Text for Press).
// Emits exact /MediaBox, /TrimBox, /BleedBox, and /ArtBox in PDF points (72 pt/in), crisp vector
// Crop/Bleed/Registration marks, CMYK Color Bars & Page Info slugs, native cubic Bézier vector
// paths (VectorScene, Shapes, Graphs, Editorial Tables), calibrated sRGB or DeviceCMYK colors,
// selectable WinAnsi text or outlined opentype.js glyph curves, and FlateDecode RGB/CMYK images
// with lossless /SMask alpha transparency—supporting both Single Pages and Facing Reader Spreads.

import { zlibSync } from 'fflate'
import type { Font, PathCommand } from 'opentype.js'
import { getEffectiveArtboards } from '../artboards'
import type { ArtboardSpec, Layer, StudioDocument, VectorPathSpec } from '../types'
import { loadOpenTypeFont } from '../vector/fontOutlines'
import { composeMatrix, multiplyMatrix } from '../vector/matrix2d'
import { resolveLayerVectorScene } from '../vector/legacyAdapter'
import type { Matrix2D, VectorGroupNode, VectorNode, VectorScene } from '../vector/vectorTypes'
import { hexToNormalizedRgb, rgbToDeviceCmyk } from './cmykProfiles'
import { hasNonZeroInsets, safeDocDpi, type CmykProfileId } from './editorialTypes'

function mmToPt(mm: number): number {
	return (mm / 25.4) * 72
}
import { renderPictureFrameToCanvas } from './pictureFrame'
import { getEffectivePrintSettings, resolvePageMasterLayers } from './spreadEngine'
import { layoutEditorialStory } from './storyLayout'
import { buildVectorSceneFromTableSpec } from './tableEngine'

export type PdfExportMode = 'pages' | 'spreads'
export type PdfColorSpace = 'srgb' | 'cmyk'
export type PdfTextMode = 'selectable' | 'outlined'
export type PdfImageCompression = 'jpeg' | 'lossless'

export interface PdfRasterData {
	width: number
	height: number
	/** Straight RGBA8 pixel buffer (length = width * height * 4). */
	rgba: Uint8Array
	/** Optional pre-encoded JFIF/JPEG bytes for fast compact `/DCTDecode` sRGB PDF embedding. */
	jpegBytes?: Uint8Array
}

export interface PrintPdfExportOptions {
	exportMode?: PdfExportMode
	pageRange?: string
	colorSpace?: PdfColorSpace
	cmykProfile?: Exclude<CmykProfileId, 'none'>
	textMode?: PdfTextMode
	includeBleed?: boolean
	cropMarks?: boolean
	bleedMarks?: boolean
	registrationMarks?: boolean
	colorBars?: boolean
	pageInfo?: boolean
	/** Target effective DPI for raster images (`0` or omitted = native up to 4096px). */
	rasterDpi?: number
	/** Image stream compression: `'jpeg'` (`/DCTDecode` in sRGB) or `'lossless'` (`/FlateDecode`). */
	imageCompression?: PdfImageCompression
	/** JPEG quality (`0.1..1`, default `0.88`) used when `imageCompression === 'jpeg'`. */
	imageQuality?: number
	/** Optional custom raster extractor (used in headless Node tests or custom baking). */
	imageResolver?: (
		layer: Layer,
		doc: StudioDocument,
		opts?: { rasterDpi?: number; wantJpeg?: boolean; jpegQuality?: number }
	) => Promise<PdfRasterData | null>
	/** Optional custom font loader for `'outlined'` mode (defaults to `loadOpenTypeFont`). */
	fontResolver?: (family: string, weight: number, italic: boolean) => Promise<Font | null>
}

export interface PrintPdfExportResult {
	bytes: Uint8Array
	/** Number of source document pages included. */
	pageCount: number
	/** Number of physical PDF page objects written (smaller than pageCount when exporting spreads). */
	pdfPageCount: number
	vectorPathCount: number
	outlinedGlyphRuns: number
	imageCount: number
}

// --- Pure Helpers ---

function fmt(n: number): string {
	if (!Number.isFinite(n)) return '0'
	const r = Math.round(n * 1000) / 1000
	return Object.is(r, -0) ? '0' : String(r)
}

function asciiBytes(str: string): Uint8Array {
	const out = new Uint8Array(str.length)
	for (let i = 0; i < str.length; i++) {
		out[i] = str.charCodeAt(i) & 0xff
	}
	return out
}

const WINANSI_SPECIAL: Record<number, number> = {
	0x20ac: 0x80, // €
	0x201a: 0x82, // ‚
	0x0192: 0x83, // ƒ
	0x201e: 0x84, // „
	0x2026: 0x85, // …
	0x2020: 0x86, // †
	0x2021: 0x87, // ‡
	0x02c6: 0x88, // ˆ
	0x2030: 0x89, // ‰
	0x0160: 0x8a, // Š
	0x2039: 0x8b, // ‹
	0x0152: 0x8c, // Œ
	0x017d: 0x8e, // Ž
	0x2018: 0x91, // ‘
	0x2019: 0x92, // ’
	0x201c: 0x93, // “
	0x201d: 0x94, // ”
	0x2022: 0x95, // •
	0x2013: 0x96, // –
	0x2014: 0x97, // —
	0x02dc: 0x98, // ˜
	0x2122: 0x99, // ™
	0x0161: 0x9a, // š
	0x203a: 0x9b, // ›
	0x0153: 0x9c, // œ
	0x017e: 0x9e, // ž
	0x0178: 0x9f // Ÿ
}

/** Encodes a Unicode string into a PDF WinAnsi hex string `<...>` safe for all Latin & French accents. */
function encodePdfWinAnsiHex(text: string): string {
	let hex = '<'
	for (let i = 0; i < text.length; i++) {
		const cp = text.charCodeAt(i)
		let b = 0x3f // '?'
		if (cp >= 0x20 && cp <= 0xff) {
			b = cp
		} else if (WINANSI_SPECIAL[cp] !== undefined) {
			b = WINANSI_SPECIAL[cp]!
		} else if (cp === 0x09) {
			b = 0x20
		}
		hex += b.toString(16).padStart(2, '0')
	}
	hex += '>'
	return hex
}

function escapePdfLiteralAscii(text: string): string {
	return text
		.replace(/[^\x20-\x7e]/g, ' ')
		.replace(/\\/g, '\\\\')
		.replace(/\(/g, '\\(')
		.replace(/\)/g, '\\)')
}

/** Parses user page range strings like `'all'`, `'1-4'`, `'1, 3-5'` into sorted 1-based page indices. */
export function parsePageRange(rangeStr: string | undefined, totalPages: number): number[] {
	const count = Math.max(1, Math.floor(totalPages))
	const raw = (rangeStr ?? '').trim().toLowerCase()
	if (!raw || raw === 'all') {
		return Array.from({ length: count }, (_, i) => i + 1)
	}
	const picked = new Set<number>()
	for (const part of raw.split(',')) {
		const tok = part.trim()
		if (!tok) continue
		const dash = tok.match(/^(\d+)\s*-\s*(\d+)$/)
		if (dash) {
			const a = Math.max(1, Math.min(count, Number(dash[1])))
			const b = Math.max(1, Math.min(count, Number(dash[2])))
			const lo = Math.min(a, b)
			const hi = Math.max(a, b)
			for (let p = lo; p <= hi; p++) picked.add(p)
		} else if (/^\d+$/.test(tok)) {
			const p = Number(tok)
			if (p >= 1 && p <= count) picked.add(p)
		}
	}
	if (picked.size === 0) {
		return Array.from({ length: count }, (_, i) => i + 1)
	}
	return [...picked].sort((a, b) => a - b)
}

// --- Low-level Binary PDF 1.7 Object & XRef Builder ---

class PdfBinaryBuilder {
	private objects: Array<{ id: number; chunks: Uint8Array[] }> = []

	public reserveId(): number {
		const id = this.objects.length + 1
		this.objects.push({ id, chunks: [] })
		return id
	}

	public setObject(id: number, body: string | Uint8Array): void {
		const slot = this.objects[id - 1]!
		slot.chunks = [typeof body === 'string' ? asciiBytes(body) : body]
	}

	public addObject(body: string | Uint8Array): number {
		const id = this.reserveId()
		this.setObject(id, body)
		return id
	}

	public addStreamObject(dictInterior: string, rawData: Uint8Array, compress = true): number {
		const payload = compress ? zlibSync(rawData, { level: 6 }) : rawData
		const filterPart = compress ? ' /Filter /FlateDecode' : ''
		const id = this.reserveId()
		const header = asciiBytes(
			`<< ${dictInterior}${filterPart} /Length ${payload.byteLength} >>\nstream\n`
		)
		const footer = asciiBytes('\nendstream')
		this.objects[id - 1]!.chunks = [header, payload, footer]
		return id
	}

	public finalize(catalogId: number, infoId: number): Uint8Array {
		const parts: Uint8Array[] = []
		let offset = 0
		const push = (buf: Uint8Array) => {
			parts.push(buf)
			offset += buf.byteLength
		}

		// PDF 1.7 header + binary magic comment (>127 bytes)
		push(
			new Uint8Array([
				0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a
			])
		)

		const offsets: number[] = [0]
		for (const obj of this.objects) {
			offsets.push(offset)
			push(asciiBytes(`${obj.id} 0 obj\n`))
			for (const c of obj.chunks) push(c)
			push(asciiBytes('\nendobj\n'))
		}

		const xrefOffset = offset
		const totalEntries = this.objects.length + 1
		let xref = `xref\n0 ${totalEntries}\n0000000000 65535 f \n`
		for (let i = 1; i <= this.objects.length; i++) {
			xref += `${String(offsets[i]!).padStart(10, '0')} 00000 n \n`
		}
		xref += `trailer\n<< /Size ${totalEntries} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
		push(asciiBytes(xref))

		const out = new Uint8Array(offset)
		let cursor = 0
		for (const p of parts) {
			out.set(p, cursor)
			cursor += p.byteLength
		}
		return out
	}
}

// --- Standard Type1 Base Font Map (Selectable WinAnsi Mode) ---

type StdFontKey =
	| 'F1' // Helvetica
	| 'F2' // Helvetica-Bold
	| 'F3' // Helvetica-Oblique
	| 'F4' // Helvetica-BoldOblique
	| 'F5' // Times-Roman
	| 'F6' // Times-Bold
	| 'F7' // Times-Italic
	| 'F8' // Courier
	| 'F9' // Courier-Bold

const STD_FONT_NAMES: Record<StdFontKey, string> = {
	F1: 'Helvetica',
	F2: 'Helvetica-Bold',
	F3: 'Helvetica-Oblique',
	F4: 'Helvetica-BoldOblique',
	F5: 'Times-Roman',
	F6: 'Times-Bold',
	F7: 'Times-Italic',
	F8: 'Courier',
	F9: 'Courier-Bold'
}

function pickStdFontKey(family: string, weight: number, italic: boolean): StdFontKey {
	const f = family.toLowerCase()
	const bold = weight >= 600
	if (f.includes('mono') || f.includes('courier') || f.includes('source code')) {
		return bold ? 'F9' : 'F8'
	}
	if (
		f.includes('serif') ||
		f.includes('baskerville') ||
		f.includes('georgia') ||
		f.includes('times')
	) {
		if (italic) return 'F7'
		return bold ? 'F6' : 'F5'
	}
	if (bold && italic) return 'F4'
	if (bold) return 'F2'
	if (italic) return 'F3'
	return 'F1'
}

// --- Color & Opacity Emission ---

function emitColorOp(
	hex: string,
	isStroke: boolean,
	colorSpace: PdfColorSpace,
	cmykProfile: Exclude<CmykProfileId, 'none'>
): string {
	const [r, g, b] = hexToNormalizedRgb(hex)
	if (colorSpace === 'cmyk') {
		const cmyk = rgbToDeviceCmyk(r, g, b, cmykProfile, true)
		return `${fmt(cmyk.c)} ${fmt(cmyk.m)} ${fmt(cmyk.y)} ${fmt(cmyk.k)} ${isStroke ? 'K' : 'k'}`
	}
	return `${fmt(r)} ${fmt(g)} ${fmt(b)} ${isStroke ? 'RG' : 'rg'}`
}

function emitRegistrationColorOp(isStroke: boolean, colorSpace: PdfColorSpace): string {
	if (colorSpace === 'cmyk') return isStroke ? '1 1 1 1 K' : '1 1 1 1 k'
	return isStroke ? '0 0 0 RG' : '0 0 0 rg'
}

// --- Geometry & Path Emission ---

function applyMat(m: Matrix2D, x: number, y: number): [number, number] {
	return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

function emitVectorPathOps(
	path: VectorPathSpec,
	toPdf: (lx: number, ly: number) => [number, number]
): string {
	const lines: string[] = []
	for (const sub of path.subPaths) {
		if (sub.nodes.length < 2) continue
		const n0 = sub.nodes[0]!
		const [x0, y0] = toPdf(n0.x, n0.y)
		lines.push(`${fmt(x0)} ${fmt(y0)} m`)
		const segCount = sub.closed ? sub.nodes.length : sub.nodes.length - 1
		for (let i = 0; i < segCount; i++) {
			const a = sub.nodes[i]!
			const b = sub.nodes[(i + 1) % sub.nodes.length]!
			const hasCurves =
				Math.abs(a.outX) > 1e-4 ||
				Math.abs(a.outY) > 1e-4 ||
				Math.abs(b.inX) > 1e-4 ||
				Math.abs(b.inY) > 1e-4
			if (hasCurves) {
				const [c1x, c1y] = toPdf(a.x + a.outX, a.y + a.outY)
				const [c2x, c2y] = toPdf(b.x + b.inX, b.y + b.inY)
				const [ex, ey] = toPdf(b.x, b.y)
				lines.push(`${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(ex)} ${fmt(ey)} c`)
			} else {
				const [ex, ey] = toPdf(b.x, b.y)
				lines.push(`${fmt(ex)} ${fmt(ey)} l`)
			}
		}
		if (sub.closed) lines.push('h')
	}
	return lines.join('\n')
}

function emitOpenTypeCommandsPdf(
	commands: readonly PathCommand[],
	toPdf: (ax: number, ay: number) => [number, number]
): string {
	const lines: string[] = []
	let curX = 0
	let curY = 0
	for (const cmd of commands) {
		if (cmd.type === 'M') {
			curX = cmd.x
			curY = cmd.y
			const [px, py] = toPdf(curX, curY)
			lines.push(`${fmt(px)} ${fmt(py)} m`)
		} else if (cmd.type === 'L') {
			curX = cmd.x
			curY = cmd.y
			const [px, py] = toPdf(curX, curY)
			lines.push(`${fmt(px)} ${fmt(py)} l`)
		} else if (cmd.type === 'Q') {
			const c1x = curX + (2 / 3) * (cmd.x1 - curX)
			const c1y = curY + (2 / 3) * (cmd.y1 - curY)
			const c2x = cmd.x + (2 / 3) * (cmd.x1 - cmd.x)
			const c2y = cmd.y + (2 / 3) * (cmd.y1 - cmd.y)
			const [p1x, p1y] = toPdf(c1x, c1y)
			const [p2x, p2y] = toPdf(c2x, c2y)
			const [pex, pey] = toPdf(cmd.x, cmd.y)
			lines.push(`${fmt(p1x)} ${fmt(p1y)} ${fmt(p2x)} ${fmt(p2y)} ${fmt(pex)} ${fmt(pey)} c`)
			curX = cmd.x
			curY = cmd.y
		} else if (cmd.type === 'C') {
			const [p1x, p1y] = toPdf(cmd.x1, cmd.y1)
			const [p2x, p2y] = toPdf(cmd.x2, cmd.y2)
			const [pex, pey] = toPdf(cmd.x, cmd.y)
			lines.push(`${fmt(p1x)} ${fmt(p1y)} ${fmt(p2x)} ${fmt(p2y)} ${fmt(pex)} ${fmt(pey)} c`)
			curX = cmd.x
			curY = cmd.y
		} else if (cmd.type === 'Z') {
			lines.push('h')
		}
	}
	return lines.join('\n')
}

function getLayerAffineMatrix(layer: Layer): Matrix2D {
	const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
	const w = layer.width * absSx
	const h = layer.height * absSy
	const cx = layer.x + w * 0.5
	const cy = layer.y + h * 0.5
	const rad = ((layer.rotation || 0) * Math.PI) / 180
	const sx = (layer.scaleX < 0 ? -1 : 1) * absSx
	const sy = (layer.scaleY < 0 ? -1 : 1) * absSy
	const toCenter = composeMatrix(cx, cy, 1, 1, rad)
	const fromOrigin = composeMatrix(-layer.width * 0.5 * sx, -layer.height * 0.5 * sy, sx, sy, 0)
	return multiplyMatrix(toCenter, fromOrigin)
}

function resolvePaintHex(paint: {
	kind: string
	color?: string
	stops?: Array<{ color: string }>
}): string | null {
	if (paint.kind === 'solid' && paint.color) return paint.color
	if (
		(paint.kind === 'linear-gradient' || paint.kind === 'radial-gradient') &&
		paint.stops?.length
	) {
		return paint.stops[0]!.color
	}
	if (paint.kind === 'freeform-gradient' && paint.stops?.length) {
		return paint.stops[0]!.color
	}
	return null
}

// --- Browser Raster Layer Extractor (Supports Picture Frame Clipping & Alpha Cutouts) ---

async function defaultBrowserImageResolver(
	layer: Layer,
	doc: StudioDocument,
	opts?: { rasterDpi?: number; wantJpeg?: boolean; jpegQuality?: number }
): Promise<PdfRasterData | null> {
	if (typeof document === 'undefined' || typeof Image === 'undefined') return null
	if (!layer.srcDataUrl || layer.frameSpec?.emptyPlaceholder) return null
	const img = await new Promise<HTMLImageElement | null>((resolve) => {
		const el = new Image()
		el.crossOrigin = 'anonymous'
		el.onload = () => resolve(el)
		el.onerror = () => resolve(null)
		el.src = layer.srcDataUrl!
	})
	if (!img || !img.naturalWidth || !img.naturalHeight) return null

	const docDpi = safeDocDpi(doc.dpi)
	const reqDpi = opts?.rasterDpi && opts.rasterDpi > 0 ? opts.rasterDpi : 0
	const drawnW = Math.max(1, Math.abs(layer.width * layer.scaleX))
	const drawnH = Math.max(1, Math.abs(layer.height * layer.scaleY))
	const maxDim = 4096

	let canvas: HTMLCanvasElement
	if (layer.frameSpec) {
		const baseCanvas = renderPictureFrameToCanvas(
			layer.frameSpec,
			layer.width,
			layer.height,
			img,
			1,
			{
				printPreviewMode: true,
				exportMode: true
			}
		)
		const targetW =
			reqDpi > 0
				? Math.min(baseCanvas.width, Math.max(1, Math.round((drawnW / docDpi) * reqDpi)))
				: baseCanvas.width
		const targetH =
			reqDpi > 0
				? Math.min(baseCanvas.height, Math.max(1, Math.round((drawnH / docDpi) * reqDpi)))
				: baseCanvas.height
		const cap = Math.min(1, maxDim / Math.max(targetW, targetH))
		const outW = Math.max(1, Math.round(targetW * cap))
		const outH = Math.max(1, Math.round(targetH * cap))
		if (outW !== baseCanvas.width || outH !== baseCanvas.height) {
			canvas = document.createElement('canvas')
			canvas.width = outW
			canvas.height = outH
			const rctx = canvas.getContext('2d')
			if (!rctx) return null
			rctx.imageSmoothingEnabled = true
			rctx.imageSmoothingQuality = 'high'
			rctx.drawImage(baseCanvas, 0, 0, outW, outH)
		} else {
			canvas = baseCanvas
		}
	} else {
		const dpiTargetW =
			reqDpi > 0 ? Math.max(1, Math.round((drawnW / docDpi) * reqDpi)) : img.naturalWidth
		const dpiTargetH =
			reqDpi > 0 ? Math.max(1, Math.round((drawnH / docDpi) * reqDpi)) : img.naturalHeight
		const desiredW = Math.min(img.naturalWidth, dpiTargetW)
		const desiredH = Math.min(img.naturalHeight, dpiTargetH)
		const cap = Math.min(1, maxDim / Math.max(desiredW, desiredH))
		canvas = document.createElement('canvas')
		canvas.width = Math.max(1, Math.round(desiredW * cap))
		canvas.height = Math.max(1, Math.round(desiredH * cap))
		const ctx = canvas.getContext('2d')
		if (!ctx) return null
		ctx.imageSmoothingEnabled = true
		ctx.imageSmoothingQuality = 'high'
		ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
	}

	const ctx = canvas.getContext('2d')
	if (!ctx) return null
	const idata = ctx.getImageData(0, 0, canvas.width, canvas.height)
	const rgba = new Uint8Array(idata.data.buffer, idata.data.byteOffset, idata.data.byteLength)

	let jpegBytes: Uint8Array | undefined
	if (opts?.wantJpeg) {
		const q = Math.max(0.1, Math.min(1, opts.jpegQuality ?? 0.88))
		const jpegCanvas = document.createElement('canvas')
		jpegCanvas.width = canvas.width
		jpegCanvas.height = canvas.height
		const jctx = jpegCanvas.getContext('2d')
		if (jctx) {
			jctx.fillStyle = '#ffffff'
			jctx.fillRect(0, 0, jpegCanvas.width, jpegCanvas.height)
			jctx.drawImage(canvas, 0, 0)
			const blob = await new Promise<Blob | null>((resolve) =>
				jpegCanvas.toBlob(resolve, 'image/jpeg', q)
			)
			if (blob) jpegBytes = new Uint8Array(await blob.arrayBuffer())
		}
	}

	return {
		width: canvas.width,
		height: canvas.height,
		rgba,
		jpegBytes
	}
}

// --- Press Marks Drawing (Crop, Bleed, Registration, CMYK Color Bars, Page Info) ---

function buildPressMarksStream(params: {
	trimX0: number
	trimY0: number
	trimX1: number
	trimY1: number
	bleedX0: number
	bleedY0: number
	bleedX1: number
	bleedY1: number
	spineX?: number
	colorSpace: PdfColorSpace
	cropMarks: boolean
	bleedMarks: boolean
	registrationMarks: boolean
	colorBars: boolean
	pageInfo: boolean
	infoText: string
}): string {
	const {
		trimX0,
		trimY0,
		trimX1,
		trimY1,
		bleedX0,
		bleedY0,
		bleedX1,
		bleedY1,
		spineX,
		colorSpace,
		cropMarks,
		bleedMarks,
		registrationMarks,
		colorBars,
		pageInfo,
		infoText
	} = params
	const ops: string[] = ['q']
	const regStroke = emitRegistrationColorOp(true, colorSpace)
	const regFill = emitRegistrationColorOp(false, colorSpace)

	// 1. Crop Marks (0.25 pt Registration black hairlines outside TrimBox)
	if (cropMarks) {
		ops.push(regStroke, '0.25 w', '[] 0 d')
		const off = Math.max(6, trimX0 - bleedX0 + 3)
		const len = 12
		const corners: Array<[number, number, number, number]> = [
			[trimX0, trimY1, -1, 1],
			[trimX1, trimY1, 1, 1],
			[trimX0, trimY0, -1, -1],
			[trimX1, trimY0, 1, -1]
		]
		for (const [cx, cy, dx, dy] of corners) {
			ops.push(`${fmt(cx + dx * off)} ${fmt(cy)} m ${fmt(cx + dx * (off + len))} ${fmt(cy)} l S`)
			ops.push(`${fmt(cx)} ${fmt(cy + dy * off)} m ${fmt(cx)} ${fmt(cy + dy * (off + len))} l S`)
		}
		if (spineX !== undefined) {
			ops.push(
				`${fmt(spineX)} ${fmt(trimY1 + off)} m ${fmt(spineX)} ${fmt(trimY1 + off + len)} l S`
			)
			ops.push(
				`${fmt(spineX)} ${fmt(trimY0 - off)} m ${fmt(spineX)} ${fmt(trimY0 - off - len)} l S`
			)
		}
	}

	// 2. Bleed Marks (subtle dashed hairlines at BleedBox corners)
	if (bleedMarks && (bleedX0 < trimX0 - 0.5 || bleedY0 < trimY0 - 0.5)) {
		ops.push(regStroke, '0.25 w', '[2 2] 0 d')
		const len = 8
		const corners: Array<[number, number, number, number]> = [
			[bleedX0, bleedY1, -1, 1],
			[bleedX1, bleedY1, 1, 1],
			[bleedX0, bleedY0, -1, -1],
			[bleedX1, bleedY0, 1, -1]
		]
		for (const [cx, cy, dx, dy] of corners) {
			ops.push(`${fmt(cx + dx * 2)} ${fmt(cy)} m ${fmt(cx + dx * (2 + len))} ${fmt(cy)} l S`)
			ops.push(`${fmt(cx)} ${fmt(cy + dy * 2)} m ${fmt(cx)} ${fmt(cy + dy * (2 + len))} l S`)
		}
		ops.push('[] 0 d')
	}

	// 3. Registration Targets (4 edge midpoint crosshairs + circles)
	if (registrationMarks) {
		ops.push(regStroke, '0.25 w')
		const midX = (trimX0 + trimX1) * 0.5
		const midY = (trimY0 + trimY1) * 0.5
		const targets: Array<[number, number]> = [
			[midX, bleedY1 + 12],
			[midX, bleedY0 - 12],
			[bleedX0 - 12, midY],
			[bleedX1 + 12, midY]
		]
		const r = 3.2
		const k = r * 0.5522847
		for (const [tx, ty] of targets) {
			ops.push(`${fmt(tx - 6)} ${fmt(ty)} m ${fmt(tx + 6)} ${fmt(ty)} l S`)
			ops.push(`${fmt(tx)} ${fmt(ty - 6)} m ${fmt(tx)} ${fmt(ty + 6)} l S`)
			ops.push(
				`${fmt(tx + r)} ${fmt(ty)} m ` +
					`${fmt(tx + r)} ${fmt(ty + k)} ${fmt(tx + k)} ${fmt(ty + r)} ${fmt(tx)} ${fmt(ty + r)} c ` +
					`${fmt(tx - k)} ${fmt(ty + r)} ${fmt(tx - r)} ${fmt(ty + k)} ${fmt(tx - r)} ${fmt(ty)} c ` +
					`${fmt(tx - r)} ${fmt(ty - k)} ${fmt(tx - k)} ${fmt(ty - r)} ${fmt(tx)} ${fmt(ty - r)} c ` +
					`${fmt(tx + k)} ${fmt(ty - r)} ${fmt(tx + r)} ${fmt(ty - k)} ${fmt(tx + r)} ${fmt(ty)} c h S`
			)
		}
	}

	// 4. CMYK Calibration Color Bars along top margin
	if (colorBars) {
		const swatches: Array<[number, number, number, number, string]> = [
			[1, 0, 0, 0, '#00aeef'],
			[0.5, 0, 0, 0, '#6dcff6'],
			[0, 1, 0, 0, '#ec008c'],
			[0, 0.5, 0, 0, '#f49ac1'],
			[0, 0, 1, 0, '#fff200'],
			[0, 0, 0.5, 0, '#fff799'],
			[0, 0, 0, 1, '#000000'],
			[0, 0, 0, 0.75, '#404040'],
			[0, 0, 0, 0.5, '#808080'],
			[0, 0, 0, 0.25, '#bfbfbf']
		]
		const sw = 10
		const sh = 7
		let sx = trimX0 + 6
		const sy = bleedY1 + 8
		for (const [c, m, y, k, rgbHex] of swatches) {
			if (sx + sw > trimX1 - 6) break
			if (colorSpace === 'cmyk') {
				ops.push(`${fmt(c)} ${fmt(m)} ${fmt(y)} ${fmt(k)} k`)
			} else {
				const [rr, gg, bb] = hexToNormalizedRgb(rgbHex)
				ops.push(`${fmt(rr)} ${fmt(gg)} ${fmt(bb)} rg`)
			}
			ops.push(`${fmt(sx)} ${fmt(sy)} ${fmt(sw)} ${fmt(sh)} re f`)
			ops.push(regStroke, '0.2 w', `${fmt(sx)} ${fmt(sy)} ${fmt(sw)} ${fmt(sh)} re S`)
			sx += sw + 1.5
		}
	}

	// 5. Page Info Slug Line at bottom-left margin
	if (pageInfo) {
		ops.push(
			regFill,
			'BT',
			'/F1 6.5 Tf',
			`1 0 0 1 ${fmt(trimX0)} ${fmt(bleedY0 - 14)} Tm`,
			`(${escapePdfLiteralAscii(infoText)}) Tj`,
			'ET'
		)
	}

	ops.push('Q')
	return ops.join('\n')
}

// --- Main Multi-Page Print PDF 1.7 Generator ---

interface ExportSheet {
	pages: Array<{ page: ArtboardSpec; pageIndex: number }>
	originX: number
	originY: number
	trimWidthPx: number
	trimHeightPx: number
	bleedLeftPt: number
	bleedRightPt: number
	bleedTopPt: number
	bleedBottomPt: number
	spineArtX?: number
	label: string
}

function buildExportSheets(
	doc: StudioDocument,
	exportMode: PdfExportMode,
	selectedOneBasedPages: number[],
	includeBleed: boolean
): ExportSheet[] {
	const allPages = getEffectiveArtboards(doc)
	const ps = getEffectivePrintSettings(doc)
	const hasBleed = includeBleed && hasNonZeroInsets(ps.bleedMm)
	const bTop = hasBleed ? mmToPt(ps.bleedMm.top) : 0
	const bBot = hasBleed ? mmToPt(ps.bleedMm.bottom) : 0
	const bIn = hasBleed ? mmToPt(ps.bleedMm.inside) : 0
	const bOut = hasBleed ? mmToPt(ps.bleedMm.outside) : 0

	const selectedSet = new Set(selectedOneBasedPages)
	const sheets: ExportSheet[] = []

	if (exportMode === 'spreads' && ps.facingPages) {
		const consumed = new Set<number>()
		for (let i = 0; i < allPages.length; i++) {
			const pageNum = i + 1
			if (!selectedSet.has(pageNum) || consumed.has(i)) continue
			const p = allPages[i]!
			const next = allPages[i + 1]
			const canPair =
				p.pageSide === 'left' &&
				next &&
				next.pageSide === 'right' &&
				next.spreadId === p.spreadId &&
				selectedSet.has(pageNum + 1)
			if (canPair) {
				consumed.add(i)
				consumed.add(i + 1)
				const minX = Math.min(p.x, next.x)
				const minY = Math.min(p.y, next.y)
				const maxX = Math.max(p.x + p.width, next.x + next.width)
				const maxY = Math.max(p.y + p.height, next.y + next.height)
				sheets.push({
					pages: [
						{ page: p, pageIndex: i },
						{ page: next, pageIndex: i + 1 }
					],
					originX: minX,
					originY: minY,
					trimWidthPx: maxX - minX,
					trimHeightPx: maxY - minY,
					bleedLeftPt: bOut,
					bleedRightPt: bOut,
					bleedTopPt: bTop,
					bleedBottomPt: bBot,
					spineArtX: next.x,
					label: `${pageNum}-${pageNum + 1}`
				})
			} else {
				consumed.add(i)
				const isLeft = p.pageSide === 'left'
				sheets.push({
					pages: [{ page: p, pageIndex: i }],
					originX: p.x,
					originY: p.y,
					trimWidthPx: p.width,
					trimHeightPx: p.height,
					bleedLeftPt: isLeft ? bOut : bIn,
					bleedRightPt: isLeft ? bIn : bOut,
					bleedTopPt: bTop,
					bleedBottomPt: bBot,
					label: String(pageNum)
				})
			}
		}
		return sheets
	}

	for (const pageNum of selectedOneBasedPages) {
		const idx = pageNum - 1
		const p = allPages[idx]
		if (!p) continue
		const isLeft = ps.facingPages && p.pageSide === 'left'
		sheets.push({
			pages: [{ page: p, pageIndex: idx }],
			originX: p.x,
			originY: p.y,
			trimWidthPx: p.width,
			trimHeightPx: p.height,
			bleedLeftPt: ps.facingPages ? (isLeft ? bOut : bIn) : bIn,
			bleedRightPt: ps.facingPages ? (isLeft ? bIn : bOut) : bOut,
			bleedTopPt: bTop,
			bleedBottomPt: bBot,
			label: String(pageNum)
		})
	}
	return sheets
}

/**
 * Generates a commercial print-ready multi-page **PDF 1.7** binary (`Uint8Array`) directly in
 * TypeScript using `fflate` (FlateDecode) and `opentype.js` (optional 1-click Outlined Text).
 */
export async function exportDocumentToPrintPdf(
	doc: StudioDocument,
	options: PrintPdfExportOptions = {}
): Promise<PrintPdfExportResult> {
	const ps = getEffectivePrintSettings(doc)
	const dpi = safeDocDpi(doc.dpi)
	const pxToPt = 72 / dpi
	const exportMode: PdfExportMode = options.exportMode ?? 'pages'
	const colorSpace: PdfColorSpace = options.colorSpace ?? 'cmyk'
	const cmykProfile: Exclude<CmykProfileId, 'none'> =
		options.cmykProfile ??
		(ps.cmykSoftProof.profile !== 'none' ? ps.cmykSoftProof.profile : 'fogra39')
	const textMode: PdfTextMode = options.textMode ?? 'selectable'
	const includeBleed = options.includeBleed !== false
	const cropMarks = options.cropMarks !== false
	const bleedMarks = Boolean(options.bleedMarks)
	const registrationMarks = Boolean(options.registrationMarks)
	const colorBars = Boolean(options.colorBars)
	const pageInfo = options.pageInfo !== false
	const rasterDpi = options.rasterDpi && options.rasterDpi > 0 ? options.rasterDpi : undefined
	const imageCompression: PdfImageCompression = options.imageCompression ?? 'lossless'
	const imageQuality = Math.max(0.1, Math.min(1, options.imageQuality ?? 0.88))
	const useJpegStream = imageCompression === 'jpeg' && colorSpace === 'srgb'
	const resolveImage = options.imageResolver ?? defaultBrowserImageResolver
	const resolveFont = options.fontResolver ?? loadOpenTypeFont

	const allPages = getEffectiveArtboards(doc)
	const selectedPageNums = parsePageRange(options.pageRange, allPages.length)
	const sheets = buildExportSheets(doc, exportMode, selectedPageNums, includeBleed)

	const pdf = new PdfBinaryBuilder()
	const catalogId = pdf.reserveId()
	const pagesId = pdf.reserveId()
	const infoId = pdf.addObject(
		`<< /Title (${escapePdfLiteralAscii(doc.name)}) /Creator (ImageLab Studio) /Producer (ImageLab Pure-TS PDF 1.7) >>`
	)

	// Shared Standard Type1 Fonts (WinAnsiEncoding for full Latin + French support)
	const fontObjIds = new Map<StdFontKey, number>()
	for (const key of Object.keys(STD_FONT_NAMES) as StdFontKey[]) {
		const baseFont = STD_FONT_NAMES[key]
		const id = pdf.addObject(
			`<< /Type /Font /Subtype /Type1 /BaseFont /${baseFont} /Encoding /WinAnsiEncoding >>`
		)
		fontObjIds.set(key, id)
	}

	// Shared ExtGState opacity registry
	const gsObjIds = new Map<string, { name: string; id: number }>()
	const getOpacityGs = (opacity: number): string | null => {
		const clamped = Math.max(0, Math.min(1, opacity))
		if (clamped >= 0.995) return null
		const key = clamped.toFixed(2)
		let entry = gsObjIds.get(key)
		if (!entry) {
			const name = `GS${gsObjIds.size + 1}`
			const id = pdf.addObject(`<< /Type /ExtGState /ca ${key} /CA ${key} >>`)
			entry = { name, id }
			gsObjIds.set(key, entry)
		}
		return entry.name
	}

	// Cache embedded raster XObjects across pages/masters
	const imageObjCache = new Map<string, { name: string; objId: number }>()
	let imageCounter = 0
	const embedRasterXObject = (
		cacheKey: string,
		raster: PdfRasterData
	): { name: string; objId: number } => {
		const hit = imageObjCache.get(cacheKey)
		if (hit) return hit
		const { width, height, rgba } = raster
		const pxCount = width * height
		let hasTransparency = false
		for (let i = 3; i < rgba.length; i += 4) {
			if (rgba[i]! < 252) {
				hasTransparency = true
				break
			}
		}

		let smaskObjId: number | null = null
		if (hasTransparency) {
			const alphaBytes = new Uint8Array(pxCount)
			for (let p = 0; p < pxCount; p++) {
				alphaBytes[p] = rgba[p * 4 + 3]!
			}
			smaskObjId = pdf.addStreamObject(
				`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8`,
				alphaBytes,
				true
			)
		}

		const smaskEntry = smaskObjId ? ` /SMask ${smaskObjId} 0 R` : ''
		let objId: number
		if (useJpegStream && raster.jpegBytes && raster.jpegBytes.byteLength > 0) {
			objId = pdf.addStreamObject(
				`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode${smaskEntry}`,
				raster.jpegBytes,
				false
			)
		} else {
			let colorBytes: Uint8Array
			let csPdf: string
			if (colorSpace === 'cmyk') {
				colorBytes = new Uint8Array(pxCount * 4)
				for (let p = 0; p < pxCount; p++) {
					const off = p * 4
					const cmyk = rgbToDeviceCmyk(
						rgba[off]! / 255,
						rgba[off + 1]! / 255,
						rgba[off + 2]! / 255,
						cmykProfile,
						true
					)
					colorBytes[off] = Math.round(cmyk.c * 255)
					colorBytes[off + 1] = Math.round(cmyk.m * 255)
					colorBytes[off + 2] = Math.round(cmyk.y * 255)
					colorBytes[off + 3] = Math.round(cmyk.k * 255)
				}
				csPdf = '/DeviceCMYK'
			} else {
				colorBytes = new Uint8Array(pxCount * 3)
				for (let p = 0; p < pxCount; p++) {
					const s = p * 4
					const d = p * 3
					colorBytes[d] = rgba[s]!
					colorBytes[d + 1] = rgba[s + 1]!
					colorBytes[d + 2] = rgba[s + 2]!
				}
				csPdf = '/DeviceRGB'
			}
			objId = pdf.addStreamObject(
				`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace ${csPdf} /BitsPerComponent 8${smaskEntry}`,
				colorBytes,
				true
			)
		}
		const name = `Im${++imageCounter}`
		const res = { name, objId }
		imageObjCache.set(cacheKey, res)
		return res
	}

	// Precompute Editorial Story layouts once
	const storyLayouts = new Map(
		(doc.stories ?? []).map((st) => [st.id, layoutEditorialStory(doc, st)])
	)

	let vectorPathCount = 0
	let outlinedGlyphRuns = 0
	const pageObjIds: number[] = []
	const anyMarks = cropMarks || bleedMarks || registrationMarks || colorBars || pageInfo
	const marksPad = anyMarks ? 28 : 0
	const isoDate = new Date().toISOString().slice(0, 10)

	for (const sheet of sheets) {
		const trimW = sheet.trimWidthPx * pxToPt
		const trimH = sheet.trimHeightPx * pxToPt
		const mediaW = marksPad * 2 + sheet.bleedLeftPt + trimW + sheet.bleedRightPt
		const mediaH = marksPad * 2 + sheet.bleedBottomPt + trimH + sheet.bleedTopPt

		const bleedX0 = marksPad
		const bleedY0 = marksPad
		const bleedX1 = mediaW - marksPad
		const bleedY1 = mediaH - marksPad
		const trimX0 = marksPad + sheet.bleedLeftPt
		const trimY0 = marksPad + sheet.bleedBottomPt
		const trimX1 = trimX0 + trimW
		const trimY1 = trimY0 + trimH

		const artToPdf = (ax: number, ay: number): [number, number] => [
			trimX0 + (ax - sheet.originX) * pxToPt,
			trimY1 - (ay - sheet.originY) * pxToPt
		]

		const sheetOps: string[] = []
		const usedImages = new Map<string, number>()

		// Clip all page artwork cleanly to BleedBox (or TrimBox if bleed excluded)
		sheetOps.push(
			'q',
			`${fmt(bleedX0)} ${fmt(bleedY0)} ${fmt(bleedX1 - bleedX0)} ${fmt(bleedY1 - bleedY0)} re W n`
		)

		// Page background fill
		const bgHex =
			sheet.pages[0]?.page.backgroundColor && sheet.pages[0].page.backgroundColor !== 'transparent'
				? sheet.pages[0].page.backgroundColor
				: doc.backgroundColor !== 'transparent'
					? doc.backgroundColor
					: '#ffffff'
		sheetOps.push(
			emitColorOp(bgHex, false, colorSpace, cmykProfile),
			`${fmt(bleedX0)} ${fmt(bleedY0)} ${fmt(bleedX1 - bleedX0)} ${fmt(bleedY1 - bleedY0)} re f`
		)

		// Helper to emit a single text string at artboard coordinates (Selectable OR Outlined!)
		const emitTextRun = async (params: {
			text: string
			ax: number
			baselineAy: number
			fontFamily: string
			fontSizePx: number
			fontWeight: number
			italic: boolean
			color: string
			align?: 'left' | 'center' | 'right'
			opacity?: number
		}) => {
			if (!params.text) return
			const sizePt = Math.max(1, params.fontSizePx * pxToPt)
			const gs = params.opacity !== undefined ? getOpacityGs(params.opacity) : null
			sheetOps.push('q')
			if (gs) sheetOps.push(`/${gs} gs`)
			sheetOps.push(emitColorOp(params.color, false, colorSpace, cmykProfile))

			if (textMode === 'outlined') {
				const font = await resolveFont(params.fontFamily, params.fontWeight, params.italic)
				if (font) {
					let drawAx = params.ax
					if (params.align === 'center' || params.align === 'right') {
						const adv = font.getAdvanceWidth(params.text, params.fontSizePx)
						drawAx = params.align === 'center' ? params.ax - adv * 0.5 : params.ax - adv
					}
					const otPath = font.getPath(params.text, drawAx, params.baselineAy, params.fontSizePx)
					const pathOps = emitOpenTypeCommandsPdf(otPath.commands, artToPdf)
					if (pathOps) {
						sheetOps.push(pathOps, 'f')
						outlinedGlyphRuns++
						vectorPathCount++
						sheetOps.push('Q')
						return
					}
				}
			}

			// Selectable WinAnsi Type1 text fallback/default
			const fk = pickStdFontKey(params.fontFamily, params.fontWeight, params.italic)
			let drawAx = params.ax
			if (params.align === 'center' || params.align === 'right') {
				const estW = params.text.length * params.fontSizePx * 0.54
				drawAx = params.align === 'center' ? params.ax - estW * 0.5 : params.ax - estW
			}
			const [px, py] = artToPdf(drawAx, params.baselineAy)
			sheetOps.push(
				'BT',
				`/${fk} ${fmt(sizePt)} Tf`,
				`1 0 0 1 ${fmt(px)} ${fmt(py)} Tm`,
				`${encodePdfWinAnsiHex(params.text)} Tj`,
				'ET',
				'Q'
			)
		}

		// Recursive VectorScene walker (exact Bézier paths, clipping groups & text nodes)
		const emitVectorNode = async (
			node: VectorNode,
			parentMat: Matrix2D,
			parentOpacity: number
		): Promise<void> => {
			if (!node.visible) return
			const op = parentOpacity * (node.opacity ?? 1)
			if (op <= 0.005) return
			const curMat = multiplyMatrix(parentMat, node.transform)

			if (node.type === 'group') {
				const grp = node as VectorGroupNode
				sheetOps.push('q')
				let children = grp.children
				if (grp.isClippingGroup && children.length >= 2) {
					const clipNode = children[children.length - 1]!
					if (clipNode.type === 'path') {
						const clipMat = multiplyMatrix(curMat, clipNode.transform)
						const clipOps = emitVectorPathOps(clipNode.path, (lx, ly) => {
							const [ax, ay] = applyMat(clipMat, lx, ly)
							return artToPdf(ax, ay)
						})
						if (clipOps) sheetOps.push(clipOps, 'W n')
					}
					children = children.slice(0, -1)
				}
				for (const child of children) {
					await emitVectorNode(child, curMat, op)
				}
				sheetOps.push('Q')
				return
			}

			if (node.type === 'path') {
				const pathOps = emitVectorPathOps(node.path, (lx, ly) => {
					const [ax, ay] = applyMat(curMat, lx, ly)
					return artToPdf(ax, ay)
				})
				if (!pathOps) return
				const fillRuleOp = node.path.fillRule === 'evenodd' ? 'f*' : 'f'

				for (const f of node.appearance.fills) {
					if (!f.visible || f.opacity <= 0.005) continue
					const hex = resolvePaintHex(
						f.paint as { kind: string; color?: string; stops?: Array<{ color: string }> }
					)
					if (!hex) continue
					const gs = getOpacityGs(op * f.opacity)
					sheetOps.push('q')
					if (gs) sheetOps.push(`/${gs} gs`)
					sheetOps.push(emitColorOp(hex, false, colorSpace, cmykProfile), pathOps, fillRuleOp, 'Q')
					vectorPathCount++
				}
				for (const s of node.appearance.strokes) {
					if (!s.visible || s.opacity <= 0.005 || s.width <= 0) continue
					const hex = resolvePaintHex(
						s.paint as { kind: string; color?: string; stops?: Array<{ color: string }> }
					)
					if (!hex) continue
					const scaleAvg =
						(Math.hypot(curMat[0], curMat[1]) + Math.hypot(curMat[2], curMat[3])) * 0.5
					const strokePt = Math.max(0.15, s.width * scaleAvg * pxToPt)
					const cap = s.cap === 'round' ? 1 : s.cap === 'square' ? 2 : 0
					const join = s.join === 'round' ? 1 : s.join === 'bevel' ? 2 : 0
					const gs = getOpacityGs(op * s.opacity)
					sheetOps.push('q')
					if (gs) sheetOps.push(`/${gs} gs`)
					sheetOps.push(
						emitColorOp(hex, true, colorSpace, cmykProfile),
						`${fmt(strokePt)} w`,
						`${cap} J`,
						`${join} j`
					)
					if (s.dashArray && s.dashArray.length > 0) {
						const ds = s.dashArray.map((d) => fmt(Math.max(0.5, d * scaleAvg * pxToPt))).join(' ')
						sheetOps.push(`[${ds}] 0 d`)
					}
					sheetOps.push(pathOps, 'S', 'Q')
					vectorPathCount++
				}
				return
			}

			if (node.type === 'text') {
				const fill0 = node.appearance.fills.find((f) => f.visible)
				const hex =
					(fill0 ? resolvePaintHex(fill0.paint as { kind: string; color?: string }) : null) ??
					'#221b16'
				const [ax, ay] = applyMat(curMat, node.x, node.y)
				const scaleY = Math.hypot(curMat[2], curMat[3]) || 1
				await emitTextRun({
					text: node.text,
					ax,
					baselineAy: ay,
					fontFamily: node.fontFamily,
					fontSizePx: node.fontSize * scaleY,
					fontWeight: node.fontWeight,
					italic: node.italic,
					color: hex,
					align: node.align,
					opacity: op
				})
			}
		}

		// Render a single Studio Layer onto the current PDF sheet
		const emitLayer = async (layer: Layer): Promise<void> => {
			if (!layer.visible || layer.isAiGuide || layer.opacity <= 0.005) return
			const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
			const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
			const lw = layer.width * absSx
			const lh = layer.height * absSy
			// Quick bounding-box cull against sheet BleedBox in artboard pixels
			const padArtX = (sheet.bleedLeftPt + sheet.bleedRightPt) / pxToPt + 64
			const padArtY = (sheet.bleedTopPt + sheet.bleedBottomPt) / pxToPt + 64
			if (
				layer.x + lw < sheet.originX - padArtX ||
				layer.x > sheet.originX + sheet.trimWidthPx + padArtX ||
				layer.y + lh < sheet.originY - padArtY ||
				layer.y > sheet.originY + sheet.trimHeightPx + padArtY
			) {
				return
			}

			// 1. Threaded Editorial Story Frame
			if (layer.storyFrame) {
				const layout = storyLayouts.get(layer.storyFrame.storyId)
				const frameRes = layout?.framesById.get(layer.id)
				if (!frameRes) return
				for (const line of frameRes.lines) {
					for (const run of line.runs) {
						const sz = run.fontSizeOverride ?? run.style.fontSize
						const ax = layer.x + run.x * absSx
						const baselineAy = layer.y + run.baselineY * absSy
						await emitTextRun({
							text: run.text,
							ax,
							baselineAy,
							fontFamily: run.style.fontFamily,
							fontSizePx: sz * absSy,
							fontWeight: run.style.fontWeight,
							italic: run.style.italic,
							color: run.style.color,
							align: 'left',
							opacity: layer.opacity
						})
					}
				}
				return
			}

			// 2. Point / Area Text Layer
			if (layer.kind === 'text' && layer.textStyle) {
				const ts = layer.textStyle
				const lines = ts.text.split('\n')
				const linePx = ts.fontSize * ts.lineHeight
				const anchorLocalX =
					ts.align === 'center' ? layer.width * 0.5 : ts.align === 'right' ? layer.width - 8 : 8
				let ly = 8 + ts.fontSize * 0.85
				for (const ln of lines) {
					await emitTextRun({
						text: ln,
						ax: layer.x + anchorLocalX * absSx,
						baselineAy: layer.y + ly * absSy,
						fontFamily: ts.fontFamily,
						fontSizePx: ts.fontSize * absSy,
						fontWeight: ts.fontWeight,
						italic: ts.italic,
						color: ts.color,
						align: ts.align,
						opacity: layer.opacity
					})
					ly += linePx
				}
				return
			}

			// 3. Native Editorial Table OR Vector Scene (Shapes, Graphs, Icons, Symbols)
			const vecScene: VectorScene | null = layer.tableSpec
				? buildVectorSceneFromTableSpec(layer.tableSpec)
				: resolveLayerVectorScene(layer, doc.brandKit)
			if (vecScene) {
				const vb = vecScene.viewBox
				const vbToLayer = composeMatrix(
					-vb.x * (layer.width / Math.max(1, vb.width)),
					-vb.y * (layer.height / Math.max(1, vb.height)),
					layer.width / Math.max(1, vb.width),
					layer.height / Math.max(1, vb.height),
					0
				)
				const rootMat = multiplyMatrix(getLayerAffineMatrix(layer), vbToLayer)
				await emitVectorNode(vecScene.root, rootMat, layer.opacity)
				return
			}

			// 4. Raster Photo / RGBA Cutout / Non-Destructive Picture Frame
			if (layer.kind === 'raster' && layer.srcDataUrl && !layer.frameSpec?.emptyPlaceholder) {
				const raster = await resolveImage(layer, doc, {
					rasterDpi,
					wantJpeg: useJpegStream,
					jpegQuality: imageQuality
				})
				if (!raster) return
				const cacheKey = `${layer.id}:${layer.srcDataUrl.length}:${raster.width}x${raster.height}:${colorSpace}:${cmykProfile}:${useJpegStream ? imageQuality : 'flate'}`
				const xobj = embedRasterXObject(cacheKey, raster)
				usedImages.set(xobj.name, xobj.objId)

				const [blX, blY] = artToPdf(layer.x, layer.y + lh)
				const wPt = lw * pxToPt
				const hPt = lh * pxToPt
				const gs = getOpacityGs(layer.opacity)
				sheetOps.push('q')
				if (gs) sheetOps.push(`/${gs} gs`)
				sheetOps.push(
					`${fmt(wPt)} 0 0 ${fmt(hPt)} ${fmt(blX)} ${fmt(blY)} cm`,
					`/${xobj.name} Do`,
					'Q'
				)
			}
		}

		// Collect Master Page behind & above layers for every page on this sheet
		const masterBehind: Layer[] = []
		const masterAbove: Layer[] = []
		for (const sp of sheet.pages) {
			const res = resolvePageMasterLayers(doc, sp.page, sp.pageIndex)
			masterBehind.push(...res.behind)
			masterAbove.push(...res.above)
		}

		for (const ml of masterBehind) await emitLayer(ml)
		for (const dl of doc.layers) await emitLayer(dl)
		for (const ml of masterAbove) await emitLayer(ml)

		// End BleedBox clip
		sheetOps.push('Q')

		// Press Marks outside BleedBox
		if (anyMarks) {
			const spinePdfX =
				sheet.spineArtX !== undefined
					? trimX0 + (sheet.spineArtX - sheet.originX) * pxToPt
					: undefined
			sheetOps.push(
				buildPressMarksStream({
					trimX0,
					trimY0,
					trimX1,
					trimY1,
					bleedX0,
					bleedY0,
					bleedX1,
					bleedY1,
					spineX: spinePdfX,
					colorSpace,
					cropMarks,
					bleedMarks,
					registrationMarks,
					colorBars,
					pageInfo,
					infoText: `${doc.name} · P${sheet.label} · ${colorSpace === 'cmyk' ? cmykProfile.toUpperCase() : 'sRGB'} · ${isoDate}`
				})
			)
		}

		const contentStreamId = pdf.addStreamObject('', asciiBytes(sheetOps.join('\n')), true)

		// Page Resource dictionary
		const fontEntries = [...fontObjIds.entries()].map(([k, id]) => `/${k} ${id} 0 R`).join(' ')
		const gsEntries = [...gsObjIds.values()].map((g) => `/${g.name} ${g.id} 0 R`).join(' ')
		const xobjEntries = [...usedImages.entries()].map(([n, id]) => `/${n} ${id} 0 R`).join(' ')
		const resParts = [`/Font << ${fontEntries} >>`]
		if (gsEntries) resParts.push(`/ExtGState << ${gsEntries} >>`)
		if (xobjEntries) resParts.push(`/XObject << ${xobjEntries} >>`)

		const pageObjId = pdf.addObject(
			`<< /Type /Page /Parent ${pagesId} 0 R ` +
				`/MediaBox [0 0 ${fmt(mediaW)} ${fmt(mediaH)}] ` +
				`/BleedBox [${fmt(bleedX0)} ${fmt(bleedY0)} ${fmt(bleedX1)} ${fmt(bleedY1)}] ` +
				`/TrimBox [${fmt(trimX0)} ${fmt(trimY0)} ${fmt(trimX1)} ${fmt(trimY1)}] ` +
				`/ArtBox [${fmt(trimX0)} ${fmt(trimY0)} ${fmt(trimX1)} ${fmt(trimY1)}] ` +
				`/Resources << ${resParts.join(' ')} >> ` +
				`/Contents ${contentStreamId} 0 R >>`
		)
		pageObjIds.push(pageObjId)
	}

	pdf.setObject(
		pagesId,
		`<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>`
	)
	pdf.setObject(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`)

	return {
		bytes: pdf.finalize(catalogId, infoId),
		pageCount: selectedPageNums.length,
		pdfPageCount: pageObjIds.length,
		vectorPathCount,
		outlinedGlyphRuns,
		imageCount: imageObjCache.size
	}
}
