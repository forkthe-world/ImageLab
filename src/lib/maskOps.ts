// Per-Layer Mask Math & Pixel Operations
// --------------------------------------
// Description: Pure Photoshop-parity mask luminance, density/disable evaluation, contour-to-selection
// tracing, solid mask initialization, selection-scoped mask painting, and destructive Apply Mask baking.

import { renderLayerToCanvas } from './layerRasterize'
import { buildRasterSelectionFromAlpha } from './selectionMask'
import { renderSelectionAlphaCanvasAsync } from './selectionOps'
import type { CanvasSelection, Layer, SelectionPoint } from './types'

type LayerGeometryBox = Pick<
	Layer,
	'x' | 'y' | 'width' | 'height' | 'scaleX' | 'scaleY' | 'rotation'
>

function layerPxToArt(layer: LayerGeometryBox, lx: number, ly: number): { ax: number; ay: number } {
	const absSx = Math.max(0.01, Math.abs(layer.scaleX))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY))
	const cx = layer.x + layer.width * absSx * 0.5
	const cy = layer.y + layer.height * absSy * 0.5
	const rad = (layer.rotation * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const sx = (layer.scaleX < 0 ? -1 : 1) * absSx
	const sy = (layer.scaleY < 0 ? -1 : 1) * absSy
	const rx = (lx - layer.width * 0.5) * sx
	const ry = (ly - layer.height * 0.5) * sy
	return {
		ax: cx + rx * cos - ry * sin,
		ay: cy + rx * sin + ry * cos
	}
}

export function clampMaskDensity(density: number | undefined): number {
	if (typeof density !== 'number' || !Number.isFinite(density)) return 1
	return Math.max(0, Math.min(1, density))
}

/**
 * Converts any RGB hex color into its Rec. 709 grayscale equivalent (#rrggbb)
 * so painting on a layer mask uses luminance (white reveals, black hides, gray = partial).
 */
export function colorHexToMaskGray(hex: string): string {
	const raw = hex.trim().replace(/^#/, '')
	let r = 255
	let g = 255
	let b = 255
	if (raw.length === 3 && /^[0-9a-fA-F]{3}$/.test(raw)) {
		r = Number.parseInt(raw[0]! + raw[0]!, 16)
		g = Number.parseInt(raw[1]! + raw[1]!, 16)
		b = Number.parseInt(raw[2]! + raw[2]!, 16)
	} else if (raw.length >= 6 && /^[0-9a-fA-F]{6}/.test(raw)) {
		r = Number.parseInt(raw.slice(0, 2), 16)
		g = Number.parseInt(raw.slice(2, 4), 16)
		b = Number.parseInt(raw.slice(4, 6), 16)
	}
	const luma = Math.max(0, Math.min(255, Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)))
	const h = luma.toString(16).padStart(2, '0')
	return `#${h}${h}${h}`
}

/**
 * Single source of truth for effective layer-mask alpha multiplier (matches LAYER_FRAG GLSL).
 * - Disabled masks always return 1.0 (bypassed without losing mask data).
 * - Density mixes between 1.0 (unmasked) and the inverted/raw mask value: 0% density = no hiding.
 */
export function computeEffectiveMaskAlpha(
	rawMask01: number,
	opts: { inverted?: boolean; density?: number; disabled?: boolean } = {}
): number {
	if (opts.disabled) return 1
	const clamped = Math.max(0, Math.min(1, Number.isFinite(rawMask01) ? rawMask01 : 0))
	const val = opts.inverted ? 1 - clamped : clamped
	const density = clampMaskDensity(opts.density)
	return 1 - density + density * val
}

function simplifyClosedPolygon(pts: SelectionPoint[], epsilon: number): SelectionPoint[] {
	if (pts.length <= 4) return pts
	const sqEps = epsilon * epsilon
	const perpDistSq = (p: SelectionPoint, a: SelectionPoint, b: SelectionPoint): number => {
		const dx = b.x - a.x
		const dy = b.y - a.y
		const lenSq = dx * dx + dy * dy
		if (lenSq < 1e-6) return (p.x - a.x) ** 2 + (p.y - a.y) ** 2
		const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq))
		const px = a.x + t * dx
		const py = a.y + t * dy
		return (p.x - px) ** 2 + (p.y - py) ** 2
	}
	const rdp = (slice: SelectionPoint[]): SelectionPoint[] => {
		if (slice.length <= 2) return slice
		let maxDist = 0
		let idx = 0
		const a = slice[0]!
		const b = slice[slice.length - 1]!
		for (let i = 1; i < slice.length - 1; i++) {
			const d = perpDistSq(slice[i]!, a, b)
			if (d > maxDist) {
				maxDist = d
				idx = i
			}
		}
		if (maxDist > sqEps) {
			const left = rdp(slice.slice(0, idx + 1))
			const right = rdp(slice.slice(idx))
			return left.slice(0, -1).concat(right)
		}
		return [a, b]
	}
	const closed = [...pts, pts[0]!]
	const out = rdp(closed)
	if (out.length > 1) out.pop()
	return out.length >= 3 ? out : pts
}

/**
 * Traces the outer boundary of revealed pixels in an RGBA mask buffer into a CanvasSelection
 * (fast 'rect' when the revealed area is axis-aligned rectangular, or simplified 'lasso' contour
 * via Moore-neighbor tracing for circles, brushstrokes, and cutouts).
 */
export function traceMaskBoundsToSelection(
	rgba: Uint8ClampedArray,
	sampleW: number,
	sampleH: number,
	layer: Pick<Layer, 'x' | 'y' | 'width' | 'height' | 'scaleX' | 'scaleY' | 'rotation'>,
	opts: { inverted?: boolean; threshold?: number } = {}
): CanvasSelection | null {
	if (sampleW < 1 || sampleH < 1 || rgba.length < sampleW * sampleH * 4) return null
	const thresh = opts.threshold ?? 0.5
	const grid = new Uint8Array(sampleW * sampleH)
	let minX = sampleW
	let minY = sampleH
	let maxX = -1
	let maxY = -1
	let revealedCount = 0
	let startX = -1
	let startY = -1

	for (let y = 0; y < sampleH; y++) {
		for (let x = 0; x < sampleW; x++) {
			const off = (y * sampleW + x) * 4
			const raw = (rgba[off]! / 255) * (rgba[off + 3]! / 255)
			const eff = opts.inverted ? 1 - raw : raw
			if (eff >= thresh) {
				grid[y * sampleW + x] = 1
				revealedCount++
				if (startX === -1) {
					startX = x
					startY = y
				}
				if (x < minX) minX = x
				if (y < minY) minY = y
				if (x > maxX) maxX = x
				if (y > maxY) maxY = y
			}
		}
	}

	if (revealedCount === 0 || maxX < minX || maxY < minY) return null

	const scaleToLocalX = layer.width / sampleW
	const scaleToLocalY = layer.height / sampleH
	const boxW = maxX - minX + 1
	const boxH = maxY - minY + 1
	const fillRatio = revealedCount / (boxW * boxH)
	const unrotated = Math.abs(layer.rotation % 360) < 0.01

	if (fillRatio >= 0.97 && unrotated) {
		const p0 = layerPxToArt(layer, minX * scaleToLocalX, minY * scaleToLocalY)
		const p1 = layerPxToArt(layer, (maxX + 1) * scaleToLocalX, (maxY + 1) * scaleToLocalY)
		const x = Math.round(Math.min(p0.ax, p1.ax))
		const y = Math.round(Math.min(p0.ay, p1.ay))
		const width = Math.max(2, Math.round(Math.abs(p1.ax - p0.ax)))
		const height = Math.max(2, Math.round(Math.abs(p1.ay - p0.ay)))
		return { shape: 'rect', x, y, width, height }
	}

	// Moore-neighbor clockwise contour walk around the top-most revealed silhouette
	const dirs: ReadonlyArray<[number, number]> = [
		[-1, 0],
		[-1, -1],
		[0, -1],
		[1, -1],
		[1, 0],
		[1, 1],
		[0, 1],
		[-1, 1]
	]
	const isSet = (gx: number, gy: number) =>
		gx >= 0 && gx < sampleW && gy >= 0 && gy < sampleH && grid[gy * sampleW + gx] === 1

	const contour: SelectionPoint[] = []
	let cx = startX
	let cy = startY
	let backDir = 0 // entered from left (-1, 0)
	const maxSteps = Math.min(20000, sampleW * sampleH * 4)

	for (let step = 0; step < maxSteps; step++) {
		contour.push({ x: (cx + 0.5) * scaleToLocalX, y: (cy + 0.5) * scaleToLocalY })
		let found = false
		for (let i = 1; i <= 8; i++) {
			const dIdx = (backDir + i) % 8
			const [dx, dy] = dirs[dIdx]!
			const nx = cx + dx
			const ny = cy + dy
			if (isSet(nx, ny)) {
				cx = nx
				cy = ny
				backDir = (dIdx + 4) % 8
				found = true
				break
			}
		}
		if (!found || (cx === startX && cy === startY && step > 0)) break
	}

	if (contour.length < 3) {
		const corners = [
			layerPxToArt(layer, minX * scaleToLocalX, minY * scaleToLocalY),
			layerPxToArt(layer, (maxX + 1) * scaleToLocalX, minY * scaleToLocalY),
			layerPxToArt(layer, (maxX + 1) * scaleToLocalX, (maxY + 1) * scaleToLocalY),
			layerPxToArt(layer, minX * scaleToLocalX, (maxY + 1) * scaleToLocalY)
		]
		const xs = corners.map((c) => c.ax)
		const ys = corners.map((c) => c.ay)
		const x0 = Math.floor(Math.min(...xs))
		const y0 = Math.floor(Math.min(...ys))
		return {
			shape: 'rect',
			x: x0,
			y: y0,
			width: Math.max(2, Math.ceil(Math.max(...xs)) - x0),
			height: Math.max(2, Math.ceil(Math.max(...ys)) - y0)
		}
	}

	const artPts = contour.map((pt) => {
		const a = layerPxToArt(layer, pt.x, pt.y)
		return { x: Math.round(a.ax * 10) / 10, y: Math.round(a.ay * 10) / 10 }
	})
	const simplified = simplifyClosedPolygon(
		artPts,
		Math.max(1.2, Math.max(scaleToLocalX, scaleToLocalY) * 0.9)
	)

	let aMinX = Infinity
	let aMinY = Infinity
	let aMaxX = -Infinity
	let aMaxY = -Infinity
	for (const p of simplified) {
		if (p.x < aMinX) aMinX = p.x
		if (p.y < aMinY) aMinY = p.y
		if (p.x > aMaxX) aMaxX = p.x
		if (p.y > aMaxY) aMaxY = p.y
	}
	const x0 = Math.floor(aMinX)
	const y0 = Math.floor(aMinY)
	const width = Math.max(2, Math.ceil(aMaxX) - x0)
	const height = Math.max(2, Math.ceil(aMaxY) - y0)
	return {
		shape: 'lasso',
		x: x0,
		y: y0,
		width,
		height,
		points: simplified,
		smoothed: true
	}
}

function loadBrowserImg(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image()
		img.onload = () => resolve(img)
		img.onerror = () => reject(new Error('Failed to load mask image'))
		img.src = src
	})
}

export function createSolidMaskDataUrl(
	width: number,
	height: number,
	fill: 'white' | 'black'
): string | null {
	if (typeof document === 'undefined') return null
	const w = Math.max(1, Math.round(width))
	const h = Math.max(1, Math.round(height))
	const canvas = document.createElement('canvas')
	canvas.width = w
	canvas.height = h
	const ctx = canvas.getContext('2d')
	if (!ctx) return null
	ctx.fillStyle = fill === 'white' ? '#ffffff' : '#000000'
	ctx.fillRect(0, 0, w, h)
	return canvas.toDataURL('image/png')
}

export async function fillMaskSelectionDataUrl(
	layer: Layer,
	sel: CanvasSelection,
	hexColor: string,
	opacity = 1
): Promise<string | null> {
	if (typeof document === 'undefined') return null
	const w = Math.max(1, Math.round(layer.width))
	const h = Math.max(1, Math.round(layer.height))
	const canvas = document.createElement('canvas')
	canvas.width = w
	canvas.height = h
	const ctx = canvas.getContext('2d')
	if (!ctx) return null
	ctx.fillStyle = layer.maskMode === 'ai-edit' ? '#000000' : '#ffffff'
	ctx.fillRect(0, 0, w, h)
	if (layer.maskDataUrl) {
		const img = await loadBrowserImg(layer.maskDataUrl)
		ctx.drawImage(img, 0, 0, w, h)
	}

	const shapeCanvas = await renderSelectionAlphaCanvasAsync(
		w,
		h,
		sel,
		layer,
		0,
		0,
		colorHexToMaskGray(hexColor)
	)
	if (!shapeCanvas) return null

	ctx.save()
	ctx.globalAlpha = Math.max(0, Math.min(1, opacity))
	ctx.drawImage(shapeCanvas, 0, 0)
	ctx.restore()
	return canvas.toDataURL('image/png')
}

/**
 * Destructively bakes a layer's opacity mask (including invert, feather, and density)
 * directly into the layer's RGBA alpha channel for Photoshop's "Apply Layer Mask".
 */
export async function bakeOpacityMaskIntoImageDataUrl(
	srcDataUrl: string,
	maskDataUrl: string,
	width: number,
	height: number,
	opts: { inverted?: boolean; featherPx?: number; density?: number } = {}
): Promise<string | null> {
	if (typeof document === 'undefined') return null
	const w = Math.max(1, Math.round(width))
	const h = Math.max(1, Math.round(height))
	const [srcImg, maskImg] = await Promise.all([
		loadBrowserImg(srcDataUrl),
		loadBrowserImg(maskDataUrl)
	])

	const srcCanvas = document.createElement('canvas')
	srcCanvas.width = w
	srcCanvas.height = h
	const sctx = srcCanvas.getContext('2d')
	if (!sctx) return null
	sctx.drawImage(srcImg, 0, 0, w, h)
	const srcData = sctx.getImageData(0, 0, w, h)

	const maskCanvas = document.createElement('canvas')
	maskCanvas.width = w
	maskCanvas.height = h
	const mctx = maskCanvas.getContext('2d')
	if (!mctx) return null
	const feather = Math.max(0, Number(opts.featherPx) || 0)
	if (feather > 0.1) {
		mctx.filter = `blur(${feather.toFixed(2)}px)`
	}
	mctx.drawImage(maskImg, 0, 0, w, h)
	mctx.filter = 'none'
	const maskData = mctx.getImageData(0, 0, w, h)

	const sp = srcData.data
	const mp = maskData.data
	const inverted = Boolean(opts.inverted)
	const density = clampMaskDensity(opts.density)

	for (let i = 0; i < sp.length; i += 4) {
		const raw = (mp[i]! / 255) * (mp[i + 3]! / 255)
		const eff = computeEffectiveMaskAlpha(raw, { inverted, density, disabled: false })
		sp[i + 3] = Math.round(sp[i + 3]! * eff)
	}
	sctx.putImageData(srcData, 0, 0)
	return srcCanvas.toDataURL('image/png')
}

function drawTransformedSourceToArtboard(
	source: CanvasImageSource,
	layer: LayerGeometryBox,
	canvasW: number,
	canvasH: number,
	maxDim = 1536
): { ctx: CanvasRenderingContext2D; bufW: number; bufH: number } | null {
	if (typeof document === 'undefined') return null
	const scale = Math.min(1, maxDim / Math.max(1, canvasW, canvasH))
	const bufW = Math.max(1, Math.round(canvasW * scale))
	const bufH = Math.max(1, Math.round(canvasH * scale))
	const canvas = document.createElement('canvas')
	canvas.width = bufW
	canvas.height = bufH
	const ctx = canvas.getContext('2d')
	if (!ctx) return null
	ctx.clearRect(0, 0, bufW, bufH)

	const sx = layer.scaleX || 1
	const sy = layer.scaleY || 1
	const drawW = Math.max(1, layer.width * Math.abs(sx))
	const drawH = Math.max(1, layer.height * Math.abs(sy))
	const cx = layer.x + drawW * 0.5
	const cy = layer.y + drawH * 0.5

	ctx.save()
	ctx.translate(cx * scale, cy * scale)
	if (layer.rotation) ctx.rotate((layer.rotation * Math.PI) / 180)
	ctx.scale(sx < 0 ? -1 : 1, sy < 0 ? -1 : 1)
	ctx.drawImage(source, -drawW * 0.5 * scale, -drawH * 0.5 * scale, drawW * scale, drawH * scale)
	ctx.restore()
	return { ctx, bufW, bufH }
}

/**
 * Extracts a crisp soft-alpha selection from a layer's unmasked pixel transparency
 * (raster, text, SVG/vector, pattern, or smart container), matching Photoshop Ctrl+Click
 * on a layer thumbnail (ignores layer mask & opacity slider).
 */
export async function extractSelectionFromLayerAlpha(
	layer: Layer,
	canvasW: number,
	canvasH: number
): Promise<CanvasSelection | null> {
	if (typeof document === 'undefined' || layer.kind === 'adjustment') return null
	const srcCanvas = await renderLayerToCanvas(layer)
	if (!srcCanvas) return null
	const drawn = drawTransformedSourceToArtboard(srcCanvas, layer, canvasW, canvasH)
	if (!drawn) return null
	const data = drawn.ctx.getImageData(0, 0, drawn.bufW, drawn.bufH).data
	const alpha = new Uint8Array(drawn.bufW * drawn.bufH)
	for (let i = 0; i < alpha.length; i++) {
		alpha[i] = data[i * 4 + 3]!
	}
	return buildRasterSelectionFromAlpha(alpha, drawn.bufW, drawn.bufH, canvasW, canvasH)
}

export async function extractSelectionFromMaskDataUrl(
	layer: Layer,
	canvasW?: number,
	canvasH?: number
): Promise<CanvasSelection | null> {
	if (typeof document === 'undefined' || !layer.maskDataUrl) return null
	const img = await loadBrowserImg(layer.maskDataUrl)

	if (typeof canvasW === 'number' && typeof canvasH === 'number' && canvasW > 0 && canvasH > 0) {
		const maxDim = 1536
		const lw = Math.max(1, Math.round(layer.width || img.naturalWidth))
		const lh = Math.max(1, Math.round(layer.height || img.naturalHeight))
		const mScale = Math.min(1, maxDim / Math.max(lw, lh))
		const mw = Math.max(1, Math.round(lw * mScale))
		const mh = Math.max(1, Math.round(lh * mScale))
		const maskCanvas = document.createElement('canvas')
		maskCanvas.width = mw
		maskCanvas.height = mh
		const mctx = maskCanvas.getContext('2d')
		if (!mctx) return null
		mctx.drawImage(img, 0, 0, mw, mh)
		const mData = mctx.getImageData(0, 0, mw, mh)
		const md = mData.data
		for (let i = 0; i < md.length; i += 4) {
			const luma = Math.round(md[i]! * 0.299 + md[i + 1]! * 0.587 + md[i + 2]! * 0.114)
			const eff = Math.round(luma * ((md[i + 3] ?? 255) / 255))
			const v = layer.maskInverted ? 255 - eff : eff
			md[i] = v
			md[i + 1] = v
			md[i + 2] = v
			md[i + 3] = 255
		}
		mctx.putImageData(mData, 0, 0)

		const drawn = drawTransformedSourceToArtboard(maskCanvas, layer, canvasW, canvasH, maxDim)
		if (!drawn) return null
		const data = drawn.ctx.getImageData(0, 0, drawn.bufW, drawn.bufH).data
		const alpha = new Uint8Array(drawn.bufW * drawn.bufH)
		for (let i = 0; i < alpha.length; i++) {
			const o = i * 4
			alpha[i] = Math.round(data[o]! * (data[o + 3]! / 255))
		}
		return buildRasterSelectionFromAlpha(alpha, drawn.bufW, drawn.bufH, canvasW, canvasH)
	}

	const maxDim = 160
	const lw = Math.max(1, Math.round(layer.width || img.naturalWidth))
	const lh = Math.max(1, Math.round(layer.height || img.naturalHeight))
	const scale = Math.min(1, maxDim / Math.max(lw, lh))
	const sw = Math.max(2, Math.round(lw * scale))
	const sh = Math.max(2, Math.round(lh * scale))

	const canvas = document.createElement('canvas')
	canvas.width = sw
	canvas.height = sh
	const ctx = canvas.getContext('2d')
	if (!ctx) return null
	ctx.drawImage(img, 0, 0, sw, sh)
	const data = ctx.getImageData(0, 0, sw, sh).data
	return traceMaskBoundsToSelection(data, sw, sh, layer, { inverted: layer.maskInverted })
}
