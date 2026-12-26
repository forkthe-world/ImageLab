// 8-Bit Alpha Selection Engine, Marching Squares Contours & Boolean Ops
// ----------------------------------------------------------------------
// Description: Pure pixel-buffer selection math (Marching Squares multi-island/hole contour
// extraction, soft-alpha boolean Union/Subtract/Intersect, Invert, separable Expand/Contract,
// and Canvas2D rasterization) unifying geometric and neural/smart selections.

import { traceCanvasSelectionPath } from './selectionOps'
import type { CanvasSelection, SelectionBooleanOp, SelectionPoint } from './types'

export interface AlphaMaskBuffer {
	/** Tight bounding box in artboard pixels */
	x: number
	y: number
	width: number
	height: number
	/** Resolution of `alpha` grid (<= width x height when downsampled on 8K canvases) */
	gridW: number
	gridH: number
	/** 8-bit selection weight (0..255) per pixel */
	alpha: Uint8Array
}

/**
 * Maps Photoshop-standard Ctrl/Cmd + modifier clicks on layer or mask thumbnails
 * to selection boolean ops. Returns `null` when Ctrl/Cmd is not held so plain,
 * Shift-only, and Alt-only clicks retain their layer/mask behavior.
 */
export function resolveThumbSelectionOp(ev: {
	ctrlKey: boolean
	metaKey: boolean
	shiftKey: boolean
	altKey: boolean
}): SelectionBooleanOp | null {
	if (!ev.ctrlKey && !ev.metaKey) return null
	if (ev.shiftKey && ev.altKey) return 'intersect'
	if (ev.shiftKey) return 'add'
	if (ev.altKey) return 'subtract'
	return 'replace'
}

/**
 * Pure boolean operation on two equal-sized 8-bit selection alpha buffers.
 * Matches Photoshop selection math: Add = max, Subtract = clamp(a - b), Intersect = min.
 */
export function combineAlphaBuffers(
	a: Uint8Array,
	b: Uint8Array,
	op: SelectionBooleanOp
): Uint8Array {
	const n = Math.min(a.length, b.length)
	const out = new Uint8Array(n)
	if (op === 'replace') {
		out.set(b.subarray(0, n))
		return out
	}
	if (op === 'add') {
		for (let i = 0; i < n; i++) out[i] = a[i]! > b[i]! ? a[i]! : b[i]!
		return out
	}
	if (op === 'subtract') {
		for (let i = 0; i < n; i++) {
			const d = a[i]! - b[i]!
			out[i] = d > 0 ? d : 0
		}
		return out
	}
	for (let i = 0; i < n; i++) out[i] = a[i]! < b[i]! ? a[i]! : b[i]!
	return out
}

export function invertAlphaBuffer(alpha: Uint8Array): Uint8Array {
	const out = new Uint8Array(alpha.length)
	for (let i = 0; i < alpha.length; i++) out[i] = 255 - alpha[i]!
	return out
}

/**
 * Separable 1D sliding-window dilation (radius > 0) or erosion (radius < 0) in O(W*H).
 */
export function morphAlphaBuffer(
	alpha: Uint8Array,
	w: number,
	h: number,
	deltaPx: number
): Uint8Array {
	const r = Math.min(48, Math.round(Math.abs(deltaPx)))
	if (r <= 0 || w < 1 || h < 1) return new Uint8Array(alpha)
	const dilate = deltaPx > 0
	const tmp = new Uint8Array(w * h)
	const out = new Uint8Array(w * h)

	// Horizontal pass
	for (let y = 0; y < h; y++) {
		const rowOff = y * w
		for (let x = 0; x < w; x++) {
			const x0 = Math.max(0, x - r)
			const x1 = Math.min(w - 1, x + r)
			let best = dilate ? 0 : 255
			for (let k = x0; k <= x1; k++) {
				const v = alpha[rowOff + k]!
				if (dilate ? v > best : v < best) best = v
			}
			tmp[rowOff + x] = best
		}
	}

	// Vertical pass
	for (let x = 0; x < w; x++) {
		for (let y = 0; y < h; y++) {
			const y0 = Math.max(0, y - r)
			const y1 = Math.min(h - 1, y + r)
			let best = dilate ? 0 : 255
			for (let k = y0; k <= y1; k++) {
				const v = tmp[k * w + x]!
				if (dilate ? v > best : v < best) best = v
			}
			out[y * w + x] = best
		}
	}
	return out
}

/**
 * Computes tight non-zero bounding box of an 8-bit alpha mask.
 */
export function computeAlphaBounds(
	alpha: Uint8Array,
	w: number,
	h: number,
	minAlpha = 4
): { x: number; y: number; width: number; height: number } | null {
	let minX = w
	let minY = h
	let maxX = -1
	let maxY = -1
	for (let y = 0; y < h; y++) {
		const rowOff = y * w
		for (let x = 0; x < w; x++) {
			if (alpha[rowOff + x]! >= minAlpha) {
				if (x < minX) minX = x
				if (y < minY) minY = y
				if (x > maxX) maxX = x
				if (y > maxY) maxY = y
			}
		}
	}
	if (maxX < minX || maxY < minY) return null
	return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

/**
 * Extracts multi-island and hole closed marching-ants contour rings from an 8-bit alpha grid
 * via Marching Squares (isovalue = 128), mapped into artboard coordinates.
 */
export function extractMarchingSquaresContours(
	alpha: Uint8Array,
	w: number,
	h: number,
	originX = 0,
	originY = 0,
	scaleX = 1,
	scaleY = 1,
	threshold = 128,
	maxGrid = 192
): SelectionPoint[][] {
	if (w < 2 || h < 2) return []
	// Downsample large masks so marching-ants extraction stays < 3ms even on 4K artboards
	const step = Math.max(1, Math.ceil(Math.max(w, h) / maxGrid))
	const gw = Math.max(2, Math.ceil(w / step))
	const gh = Math.max(2, Math.ceil(h / step))
	const padW = gw + 2
	const padH = gh + 2
	const grid = new Uint8Array(padW * padH)

	for (let gy = 0; gy < gh; gy++) {
		const sy = Math.min(h - 1, Math.floor((gy + 0.5) * step))
		for (let gx = 0; gx < gw; gx++) {
			const sx = Math.min(w - 1, Math.floor((gx + 0.5) * step))
			grid[(gy + 1) * padW + (gx + 1)] = alpha[sy * w + sx]! >= threshold ? 1 : 0
		}
	}

	// Edge midpoint keys (2x integer grid so shared endpoints match without float drift)
	type Seg = [number, number, number, number]
	const segs: Seg[] = []
	const addSeg = (ax: number, ay: number, bx: number, by: number) => {
		segs.push([ax, ay, bx, by])
	}

	for (let y = 0; y < padH - 1; y++) {
		for (let x = 0; x < padW - 1; x++) {
			const tl = grid[y * padW + x]!
			const tr = grid[y * padW + x + 1]!
			const br = grid[(y + 1) * padW + x + 1]!
			const bl = grid[(y + 1) * padW + x]!
			const code = (tl << 3) | (tr << 2) | (br << 1) | bl
			if (code === 0 || code === 15) continue

			// Coordinates doubled so midpoints are exact integers:
			// Top: (2x+1, 2y), Right: (2x+2, 2y+1), Bottom: (2x+1, 2y+2), Left: (2x, 2y+1)
			const tx = 2 * x + 1
			const ty = 2 * y
			const rx = 2 * x + 2
			const ry = 2 * y + 1
			const bx = 2 * x + 1
			const by = 2 * y + 2
			const lx = 2 * x
			const ly = 2 * y + 1

			switch (code) {
				case 1:
					addSeg(lx, ly, bx, by)
					break
				case 2:
					addSeg(bx, by, rx, ry)
					break
				case 3:
					addSeg(lx, ly, rx, ry)
					break
				case 4:
					addSeg(tx, ty, rx, ry)
					break
				case 5:
					addSeg(lx, ly, tx, ty)
					addSeg(bx, by, rx, ry)
					break
				case 6:
					addSeg(tx, ty, bx, by)
					break
				case 7:
					addSeg(lx, ly, tx, ty)
					break
				case 8:
					addSeg(tx, ty, lx, ly)
					break
				case 9:
					addSeg(tx, ty, bx, by)
					break
				case 10:
					addSeg(tx, ty, rx, ry)
					addSeg(lx, ly, bx, by)
					break
				case 11:
					addSeg(tx, ty, rx, ry)
					break
				case 12:
					addSeg(rx, ry, lx, ly)
					break
				case 13:
					addSeg(bx, by, rx, ry)
					break
				case 14:
					addSeg(lx, ly, bx, by)
					break
			}
		}
	}

	if (segs.length === 0) return []

	// Stitch undirected segments into closed loops
	const keyOf = (x: number, y: number) => `${x},${y}`
	const adj = new Map<string, number[]>()
	for (let i = 0; i < segs.length; i++) {
		const [ax, ay, bx, by] = segs[i]!
		const ka = keyOf(ax, ay)
		const kb = keyOf(bx, by)
		let la = adj.get(ka)
		if (!la) {
			la = []
			adj.set(ka, la)
		}
		la.push(i)
		let lb = adj.get(kb)
		if (!lb) {
			lb = []
			adj.set(kb, lb)
		}
		lb.push(i)
	}

	const used = new Uint8Array(segs.length)
	const rings: SelectionPoint[][] = []

	const toArt = (dx2: number, dy2: number): SelectionPoint => {
		const gx = dx2 * 0.5 - 0.5
		const gy = dy2 * 0.5 - 0.5
		const lx = Math.max(0, Math.min(w, gx * step))
		const ly = Math.max(0, Math.min(h, gy * step))
		return {
			x: Math.round((originX + lx * scaleX) * 10) / 10,
			y: Math.round((originY + ly * scaleY) * 10) / 10
		}
	}

	for (let i = 0; i < segs.length; i++) {
		if (used[i]) continue
		used[i] = 1
		const [sx, sy, ex, ey] = segs[i]!
		const loop: Array<[number, number]> = [
			[sx, sy],
			[ex, ey]
		]
		let curX = ex
		let curY = ey

		while (true) {
			if (curX === sx && curY === sy) break
			const candidates = adj.get(keyOf(curX, curY))
			if (!candidates) break
			let nextIdx = -1
			for (const c of candidates) {
				if (!used[c]) {
					nextIdx = c
					break
				}
			}
			if (nextIdx === -1) break
			used[nextIdx] = 1
			const [ax, ay, bx, by] = segs[nextIdx]!
			if (ax === curX && ay === curY) {
				curX = bx
				curY = by
			} else {
				curX = ax
				curY = ay
			}
			loop.push([curX, curY])
			if (loop.length > 16000) break
		}

		if (loop.length < 4) continue
		// Drop duplicate closing endpoint & simplify collinear runs
		if (loop[loop.length - 1]![0] === loop[0]![0] && loop[loop.length - 1]![1] === loop[0]![1]) {
			loop.pop()
		}
		const simplified: SelectionPoint[] = []
		const n = loop.length
		for (let j = 0; j < n; j++) {
			const prev = loop[(j - 1 + n) % n]!
			const cur = loop[j]!
			const next = loop[(j + 1) % n]!
			const cross =
				(cur[0] - prev[0]) * (next[1] - cur[1]) - (cur[1] - prev[1]) * (next[0] - cur[0])
			if (cross !== 0) {
				simplified.push(toArt(cur[0], cur[1]))
			}
		}
		if (simplified.length >= 3) {
			rings.push(simplified)
		}
	}

	// Keep up to 48 largest rings so noisy textures never bog down overlay rendering
	if (rings.length > 48) {
		rings.sort((r1, r2) => r2.length - r1.length)
		rings.length = 48
	}
	return rings
}

/**
 * Encodes an 8-bit cropped alpha buffer into a `CanvasSelection` (`shape: 'mask'`)
 * with tight bounds, grayscale PNG `maskDataUrl`, and precomputed multi-island `contourRings`.
 */
export function buildRasterSelectionFromAlpha(
	alpha: Uint8Array,
	bufW: number,
	bufH: number,
	canvasW: number,
	canvasH: number,
	opts: {
		featherPx?: number
		originX?: number
		originY?: number
		scaleX?: number
		scaleY?: number
	} = {}
): CanvasSelection | null {
	const bounds = computeAlphaBounds(alpha, bufW, bufH, 4)
	if (!bounds || bounds.width < 1 || bounds.height < 1) return null

	const originX = opts.originX ?? 0
	const originY = opts.originY ?? 0
	const scaleX = opts.scaleX ?? canvasW / Math.max(1, bufW)
	const scaleY = opts.scaleY ?? canvasH / Math.max(1, bufH)

	const cw = bounds.width
	const ch = bounds.height
	const cropped = new Uint8Array(cw * ch)
	for (let y = 0; y < ch; y++) {
		const srcOff = (bounds.y + y) * bufW + bounds.x
		cropped.set(alpha.subarray(srcOff, srcOff + cw), y * cw)
	}

	const artX = Math.max(0, Math.floor(originX + bounds.x * scaleX))
	const artY = Math.max(0, Math.floor(originY + bounds.y * scaleY))
	const artW = Math.max(1, Math.min(canvasW - artX, Math.ceil(cw * scaleX)))
	const artH = Math.max(1, Math.min(canvasH - artY, Math.ceil(ch * scaleY)))

	const contourRings = extractMarchingSquaresContours(
		cropped,
		cw,
		ch,
		artX,
		artY,
		artW / cw,
		artH / ch
	)

	let maskDataUrl: string | undefined
	if (typeof document !== 'undefined') {
		const c = document.createElement('canvas')
		c.width = cw
		c.height = ch
		const ctx = c.getContext('2d')
		if (ctx) {
			const imgData = ctx.createImageData(cw, ch)
			const d = imgData.data
			for (let i = 0; i < cropped.length; i++) {
				const v = cropped[i]!
				const o = i * 4
				d[o] = v
				d[o + 1] = v
				d[o + 2] = v
				d[o + 3] = 255
			}
			ctx.putImageData(imgData, 0, 0)
			maskDataUrl = c.toDataURL('image/png')
		}
	}

	return {
		shape: 'mask',
		x: artX,
		y: artY,
		width: artW,
		height: artH,
		...(opts.featherPx && opts.featherPx > 0 ? { featherPx: opts.featherPx } : {}),
		...(maskDataUrl ? { maskDataUrl } : {}),
		contourRings
	}
}

function loadImg(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image()
		img.onload = () => resolve(img)
		img.onerror = () => reject(new Error('Failed to load selection mask image'))
		img.src = src
	})
}

/**
 * Rasterizes any CanvasSelection (rect, ellipse, lasso, poly-lasso, or existing soft 8-bit mask)
 * into a full-artboard 8-bit Uint8Array (capped at maxDim for speed on 8K artboards).
 */
export async function rasterizeSelectionToAlpha(
	sel: CanvasSelection,
	canvasW: number,
	canvasH: number,
	maxDim = 1536
): Promise<{ alpha: Uint8Array; bufW: number; bufH: number } | null> {
	if (typeof document === 'undefined') return null
	const scale = Math.min(1, maxDim / Math.max(1, canvasW, canvasH))
	const bufW = Math.max(1, Math.round(canvasW * scale))
	const bufH = Math.max(1, Math.round(canvasH * scale))
	const c = document.createElement('canvas')
	c.width = bufW
	c.height = bufH
	const ctx = c.getContext('2d')
	if (!ctx) return null
	ctx.fillStyle = '#000000'
	ctx.fillRect(0, 0, bufW, bufH)

	const sx = bufW / Math.max(1, canvasW)
	const sy = bufH / Math.max(1, canvasH)

	if (sel.maskDataUrl) {
		const img = await loadImg(sel.maskDataUrl)
		if (sel.featherPx && sel.featherPx > 0.1) {
			ctx.filter = `blur(${(sel.featherPx * Math.min(sx, sy)).toFixed(2)}px)`
		}
		ctx.drawImage(img, sel.x * sx, sel.y * sy, sel.width * sx, sel.height * sy)
		ctx.filter = 'none'
	} else {
		if (sel.featherPx && sel.featherPx > 0.1) {
			ctx.filter = `blur(${(sel.featherPx * Math.min(sx, sy)).toFixed(2)}px)`
		}
		ctx.fillStyle = '#ffffff'
		traceCanvasSelectionPath(ctx, sel, (ax, ay) => ({ x: ax * sx, y: ay * sy }))
		ctx.fill()
		ctx.filter = 'none'
	}

	const data = ctx.getImageData(0, 0, bufW, bufH).data
	const alpha = new Uint8Array(bufW * bufH)
	for (let i = 0; i < alpha.length; i++) {
		alpha[i] = data[i * 4]!
	}
	return { alpha, bufW, bufH }
}

/**
 * Combines two CanvasSelections using Photoshop boolean operations (replace/add/subtract/intersect).
 */
export async function combineCanvasSelections(
	base: CanvasSelection | null,
	incoming: CanvasSelection | null,
	op: SelectionBooleanOp,
	canvasW: number,
	canvasH: number
): Promise<CanvasSelection | null> {
	if (!incoming) return op === 'replace' ? null : base
	if (!base || op === 'replace') return incoming
	const [rA, rB] = await Promise.all([
		rasterizeSelectionToAlpha(base, canvasW, canvasH),
		rasterizeSelectionToAlpha(incoming, canvasW, canvasH)
	])
	if (!rA || !rB) return incoming
	const combined = combineAlphaBuffers(rA.alpha, rB.alpha, op)
	return buildRasterSelectionFromAlpha(combined, rA.bufW, rA.bufH, canvasW, canvasH, {
		featherPx: incoming.featherPx ?? base.featherPx
	})
}

export async function invertCanvasSelection(
	sel: CanvasSelection,
	canvasW: number,
	canvasH: number
): Promise<CanvasSelection | null> {
	const r = await rasterizeSelectionToAlpha(sel, canvasW, canvasH)
	if (!r) return null
	const inv = invertAlphaBuffer(r.alpha)
	return buildRasterSelectionFromAlpha(inv, r.bufW, r.bufH, canvasW, canvasH)
}

export async function expandContractCanvasSelection(
	sel: CanvasSelection,
	deltaPx: number,
	canvasW: number,
	canvasH: number
): Promise<CanvasSelection | null> {
	if (Math.abs(deltaPx) < 0.5) return sel
	const r = await rasterizeSelectionToAlpha(sel, canvasW, canvasH)
	if (!r) return null
	const scaledDelta = deltaPx * (r.bufW / Math.max(1, canvasW))
	const morphed = morphAlphaBuffer(r.alpha, r.bufW, r.bufH, scaledDelta)
	return buildRasterSelectionFromAlpha(morphed, r.bufW, r.bufH, canvasW, canvasH, {
		featherPx: sel.featherPx
	})
}
