// Seamless Pattern & Tile Repeat Engine
// ---------------------------------------
// Description: Computes deterministic tile placements across Grid, Half-Brick, Half-Drop, Mirror,
// Hex/Diamond, and Mandala lattices with live global/tile rotation, spacing, pan offset, and jitter,
// plus pure Canvas2D pattern rendering and 50% toroidal seam-offset helpers.

import { createRng } from 'blob-creator'
import type { PatternLayerSpec, PatternRepeatMode } from './types'

export type { PatternRepeatMode }

export interface PatternTilePlacement {
	x: number
	y: number
	scaleX: number
	scaleY: number
	rotationDeg: number
}

export interface PatternLayoutOptions {
	spacingXPx?: number
	spacingYPx?: number
	offsetX?: number
	offsetY?: number
	tileRotationDeg?: number
	jitterPos?: number
	jitterRot?: number
	seed?: string
}

function wrapMod(v: number, m: number): number {
	if (m <= 0) return 0
	return ((v % m) + m) % m
}

/**
 * Computes tile placements covering `[0..canvasW, 0..canvasH]` (plus generous bleed margin when
 * rotated or jittered) for Grid, Brick Row (Half-Brick), Brick Col (Half-Drop), Mirror, Hex, and Mandala.
 */
export function computePatternTilePlacements(
	canvasW: number,
	canvasH: number,
	tileW: number,
	tileH: number,
	mode: PatternRepeatMode,
	spacingOrOpts: number | PatternLayoutOptions = 0
): PatternTilePlacement[] {
	const opts: PatternLayoutOptions =
		typeof spacingOrOpts === 'number'
			? { spacingXPx: spacingOrOpts, spacingYPx: spacingOrOpts }
			: spacingOrOpts

	const tw = Math.max(8, tileW)
	const th = Math.max(8, tileH)
	const spX = opts.spacingXPx ?? 0
	const spY = opts.spacingYPx ?? spX
	const stepX = Math.max(8, tw + spX)
	const stepY = Math.max(8, th + spY)
	const baseTileRot = opts.tileRotationDeg ?? 0
	const jitterPos = Math.max(0, Math.min(1, opts.jitterPos ?? 0))
	const jitterRot = Math.max(0, Math.min(1, opts.jitterRot ?? 0))
	const rng = jitterPos > 0 || jitterRot > 0 ? createRng(opts.seed || 'pattern-01') : null

	const out: PatternTilePlacement[] = []

	if (mode === 'mandala') {
		const cx = canvasW * (0.5 + (opts.offsetX ?? 0) * 0.5)
		const cy = canvasH * (0.5 + (opts.offsetY ?? 0) * 0.5)
		const baseR = Math.min(canvasW, canvasH) * 0.26 + Math.max(-tw * 0.3, spX * 0.6)
		const petals = Math.max(
			4,
			Math.min(24, Math.round((Math.PI * 2 * Math.max(24, baseR)) / Math.max(24, tw * 1.15)))
		)
		const count = Math.max(6, Math.min(18, petals))
		for (let i = 0; i < count; i++) {
			const deg = (i * 360) / count
			const rad = (deg * Math.PI) / 180
			const jx = rng ? (rng.next() - 0.5) * tw * 0.35 * jitterPos : 0
			const jy = rng ? (rng.next() - 0.5) * th * 0.35 * jitterPos : 0
			const jr = rng ? (rng.next() - 0.5) * 90 * jitterRot : 0
			out.push({
				x: Math.round(cx + Math.cos(rad) * baseR - tw * 0.5 + jx),
				y: Math.round(cy + Math.sin(rad) * baseR - th * 0.5 + jy),
				scaleX: 1,
				scaleY: 1,
				rotationDeg: deg + baseTileRot + jr
			})
		}
		return out
	}

	const effStepY = mode === 'hex' ? Math.max(8, stepY * 0.866) : stepY
	const panX = wrapMod((opts.offsetX ?? 0) * stepX, stepX * 2) - stepX
	const panY = wrapMod((opts.offsetY ?? 0) * effStepY, effStepY * 2) - effStepY

	const colStart = -1
	const rowStart = -1
	const colEnd = Math.ceil((canvasW - panX) / stepX) + 1
	const rowEnd = Math.ceil((canvasH - panY) / effStepY) + 1

	// Guard against runaway tile counts if user zooms tile scale down aggressively
	const maxCells = 2400
	let emitted = 0

	for (let r = rowStart; r <= rowEnd && emitted < maxCells; r++) {
		for (let c = colStart; c <= colEnd && emitted < maxCells; c++) {
			let x = panX + c * stepX
			let y = panY + r * effStepY

			if ((mode === 'brick-row' || mode === 'hex') && ((r % 2) + 2) % 2 === 1) {
				x += stepX * 0.5
			} else if (mode === 'brick-col' && ((c % 2) + 2) % 2 === 1) {
				y += effStepY * 0.5
			}

			const mirrorX = mode === 'mirror' && ((c % 2) + 2) % 2 === 1 ? -1 : 1
			const mirrorY = mode === 'mirror' && ((r % 2) + 2) % 2 === 1 ? -1 : 1

			const jx = rng ? (rng.next() - 0.5) * stepX * 0.5 * jitterPos : 0
			const jy = rng ? (rng.next() - 0.5) * effStepY * 0.5 * jitterPos : 0
			const jr = rng ? (rng.next() - 0.5) * 180 * jitterRot : 0

			const px = x + jx
			const py = y + jy
			if (
				px + tw * 1.5 < 0 ||
				py + th * 1.5 < 0 ||
				px - tw * 0.5 > canvasW ||
				py - th * 0.5 > canvasH
			) {
				continue
			}

			out.push({
				x: Math.round(px),
				y: Math.round(py),
				scaleX: mirrorX,
				scaleY: mirrorY,
				rotationDeg: baseTileRot + jr
			})
			emitted++
		}
	}

	return out
}

export function drawFallbackTile(ctx: CanvasRenderingContext2D, w: number, h: number): void {
	ctx.fillStyle = '#c4681e'
	ctx.beginPath()
	ctx.moveTo(w * 0.5, h * 0.12)
	ctx.lineTo(w * 0.88, h * 0.5)
	ctx.lineTo(w * 0.5, h * 0.88)
	ctx.lineTo(w * 0.12, h * 0.5)
	ctx.closePath()
	ctx.fill()
	ctx.strokeStyle = '#efe8de'
	ctx.lineWidth = Math.max(1.5, w * 0.05)
	ctx.stroke()
}

export function createDefaultPatternSpec(partial?: Partial<PatternLayerSpec>): PatternLayerSpec {
	return {
		sourceType: 'custom',
		repeatMode: 'grid',
		tileScale: 0.25,
		rotationDeg: 0,
		tileRotationDeg: 0,
		spacingX: 0,
		spacingY: 0,
		offsetX: 0,
		offsetY: 0,
		jitterPos: 0,
		jitterRot: 0,
		seed: 'pat-01',
		backgroundColor: null,
		...partial
	}
}

/**
 * Renders a live `PatternLayerSpec` onto an offscreen canvas at `(outW, outH)` using a preloaded tile image.
 * Supports global lattice rotation without corner clipping by oversizing the lattice plane by the bounding diagonal.
 */
export function renderPatternSpecToCanvas(
	spec: PatternLayerSpec,
	tileImg: HTMLImageElement | HTMLCanvasElement | null,
	outW: number,
	outH: number,
	targetCanvas?: HTMLCanvasElement
): HTMLCanvasElement {
	const w = Math.max(16, Math.round(outW))
	const h = Math.max(16, Math.round(outH))
	const canvas = targetCanvas ?? document.createElement('canvas')
	if (canvas.width !== w) canvas.width = w
	if (canvas.height !== h) canvas.height = h
	const ctx = canvas.getContext('2d')
	if (!ctx) return canvas

	ctx.clearRect(0, 0, w, h)
	if (spec.backgroundColor) {
		ctx.fillStyle = spec.backgroundColor
		ctx.fillRect(0, 0, w, h)
	}

	const srcW =
		tileImg instanceof HTMLImageElement
			? tileImg.naturalWidth || spec.tileWidth || 256
			: tileImg
				? tileImg.width
				: spec.tileWidth || 256
	const srcH =
		tileImg instanceof HTMLImageElement
			? tileImg.naturalHeight || spec.tileHeight || 256
			: tileImg
				? tileImg.height
				: spec.tileHeight || 256
	const aspect = srcH / Math.max(1, srcW)

	const scale = Math.max(0.05, Math.min(2, spec.tileScale || 0.25))
	const tileW = Math.max(12, Math.round(w * scale))
	const tileH = Math.max(12, Math.round(tileW * aspect))

	const rotRad = ((spec.rotationDeg || 0) * Math.PI) / 180
	const hasGlobalRot = Math.abs(rotRad) > 1e-4

	const diag = hasGlobalRot ? Math.ceil(Math.hypot(w, h)) : 0
	const fieldW = hasGlobalRot ? diag : w
	const fieldH = hasGlobalRot ? diag : h

	const placements = computePatternTilePlacements(fieldW, fieldH, tileW, tileH, spec.repeatMode, {
		spacingXPx: Math.round(tileW * (spec.spacingX ?? 0)),
		spacingYPx: Math.round(tileH * (spec.spacingY ?? 0)),
		offsetX: spec.offsetX ?? 0,
		offsetY: spec.offsetY ?? 0,
		tileRotationDeg: spec.tileRotationDeg ?? 0,
		jitterPos: spec.jitterPos ?? 0,
		jitterRot: spec.jitterRot ?? 0,
		seed: spec.seed || 'pat-01'
	})

	ctx.save()
	if (hasGlobalRot) {
		ctx.translate(w * 0.5, h * 0.5)
		ctx.rotate(rotRad)
		ctx.translate(-fieldW * 0.5, -fieldH * 0.5)
	}

	const canDrawImg = tileImg && (tileImg instanceof HTMLCanvasElement || tileImg.naturalWidth > 0)

	for (const p of placements) {
		ctx.save()
		ctx.translate(p.x + tileW * 0.5, p.y + tileH * 0.5)
		if (Math.abs(p.rotationDeg) > 1e-4) {
			ctx.rotate((p.rotationDeg * Math.PI) / 180)
		}
		if (p.scaleX !== 1 || p.scaleY !== 1) {
			ctx.scale(p.scaleX, p.scaleY)
		}
		if (canDrawImg) {
			ctx.drawImage(tileImg, -tileW * 0.5, -tileH * 0.5, tileW, tileH)
		} else {
			ctx.translate(-tileW * 0.5, -tileH * 0.5)
			drawFallbackTile(ctx, tileW, tileH)
		}
		ctx.restore()
	}

	ctx.restore()
	return canvas
}

/**
 * Pure toroidal shift of an RGBA buffer by `(dx, dy)` pixels (default `(+W/2, +H/2)`).
 * Applying `offsetRgbaBuffer` with `(-dx, -dy)` (or applying `(+W/2, +H/2)` twice on even dims)
 * is mathematically bit-identical to the original image.
 */
export function offsetRgbaBuffer(
	rgba: Uint8ClampedArray,
	width: number,
	height: number,
	dx = Math.floor(width / 2),
	dy = Math.floor(height / 2)
): Uint8ClampedArray {
	const out = new Uint8ClampedArray(rgba.length)
	if (width <= 0 || height <= 0) return out
	const sx = ((dx % width) + width) % width
	const sy = ((dy % height) + height) % height
	for (let y = 0; y < height; y++) {
		const dstY = (y + sy) % height
		const srcRow = y * width * 4
		const dstRow = dstY * width * 4
		for (let x = 0; x < width; x++) {
			const dstX = (x + sx) % width
			const sOff = srcRow + x * 4
			const dOff = dstRow + dstX * 4
			out[dOff] = rgba[sOff]!
			out[dOff + 1] = rgba[sOff + 1]!
			out[dOff + 2] = rgba[sOff + 2]!
			out[dOff + 3] = rgba[sOff + 3]!
		}
	}
	return out
}

/**
 * Toroidally shifts an image dataUrl by `(dx, dy)` (default `+50% X, +50% Y`) for seamless
 * edge inspection and AI cross-seam inpaint healing.
 */
export async function offsetImageDataUrl50(
	dataUrl: string,
	reverse = false
): Promise<{ dataUrl: string; width: number; height: number }> {
	if (typeof document === 'undefined') {
		throw new Error('Image offset requires a browser DOM environment')
	}
	const img = new Image()
	img.crossOrigin = 'anonymous'
	await new Promise<void>((resolve, reject) => {
		img.onload = () => resolve()
		img.onerror = () => reject(new Error('Failed to decode tile image for 50% offset'))
		img.src = dataUrl
	})
	const w = Math.max(1, img.naturalWidth)
	const h = Math.max(1, img.naturalHeight)
	const c = document.createElement('canvas')
	c.width = w
	c.height = h
	const ctx = c.getContext('2d')!
	ctx.drawImage(img, 0, 0, w, h)
	const src = ctx.getImageData(0, 0, w, h)
	const halfX = Math.floor(w / 2)
	const halfY = Math.floor(h / 2)
	const shifted = offsetRgbaBuffer(
		src.data,
		w,
		h,
		reverse ? -halfX : halfX,
		reverse ? -halfY : halfY
	)
	ctx.putImageData(new ImageData(new Uint8ClampedArray(shifted), w, h), 0, 0)
	return { dataUrl: c.toDataURL('image/png'), width: w, height: h }
}
