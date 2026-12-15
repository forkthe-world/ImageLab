// Brush Symmetry & Stylus Pressure Geometry
// -------------------------------------------
// Description: Pure mirror/radial symmetry point expansion and PointerEvent stylus pressure curve.

import type { CanvasWrapMode, SymmetryMode } from './types'

export function computeWrappedDabPoints(
	x: number,
	y: number,
	radius: number,
	width: number,
	height: number,
	wrapMode: CanvasWrapMode
): Array<{ x: number; y: number }> {
	if (wrapMode === 'off' || width <= 0 || height <= 0) {
		return [{ x, y }]
	}
	const wx = ((x % width) + width) % width
	const wy = ((y % height) + height) % height
	const r = Math.max(1, radius)
	const out: Array<{ x: number; y: number }> = [{ x: wx, y: wy }]
	const pad = r + 1

	const nearL = wx < pad
	const nearR = wx > width - pad
	const nearT = wy < pad
	const nearB = wy > height - pad

	const pushUnique = (px: number, py: number) => {
		for (const p of out) {
			if (Math.abs(p.x - px) < 0.01 && Math.abs(p.y - py) < 0.01) return
		}
		out.push({ x: px, y: py })
	}

	if (wrapMode === 'grid') {
		const dxList = [0, ...(nearL ? [width] : []), ...(nearR ? [-width] : [])]
		const dyList = [0, ...(nearT ? [height] : []), ...(nearB ? [-height] : [])]
		for (const dx of dxList) {
			for (const dy of dyList) {
				if (dx === 0 && dy === 0) continue
				pushUnique(wx + dx, wy + dy)
			}
		}
		return out
	}

	if (wrapMode === 'brick-row') {
		if (nearL) pushUnique(wx + width, wy)
		if (nearR) pushUnique(wx - width, wy)
		const halfX = width * 0.5
		const shiftedX = (((wx + halfX) % width) + width) % width
		if (nearT) {
			pushUnique(shiftedX, wy + height)
			if (shiftedX < pad) pushUnique(shiftedX + width, wy + height)
			if (shiftedX > width - pad) pushUnique(shiftedX - width, wy + height)
		}
		if (nearB) {
			pushUnique(shiftedX, wy - height)
			if (shiftedX < pad) pushUnique(shiftedX + width, wy - height)
			if (shiftedX > width - pad) pushUnique(shiftedX - width, wy - height)
		}
		return out
	}

	// brick-col (half-drop)
	if (nearT) pushUnique(wx, wy + height)
	if (nearB) pushUnique(wx, wy - height)
	const halfY = height * 0.5
	const shiftedY = (((wy + halfY) % height) + height) % height
	if (nearL) {
		pushUnique(wx + width, shiftedY)
		if (shiftedY < pad) pushUnique(wx + width, shiftedY + height)
		if (shiftedY > height - pad) pushUnique(wx + width, shiftedY - height)
	}
	if (nearR) {
		pushUnique(wx - width, shiftedY)
		if (shiftedY < pad) pushUnique(wx - width, shiftedY + height)
		if (shiftedY > height - pad) pushUnique(wx - width, shiftedY - height)
	}
	return out
}

export function computeSymmetryPoints(
	x: number,
	y: number,
	width: number,
	height: number,
	mode: SymmetryMode
): Array<{ x: number; y: number }> {
	if (mode === 'vertical') {
		return [
			{ x, y },
			{ x: width - x, y }
		]
	}
	if (mode === 'horizontal') {
		return [
			{ x, y },
			{ x, y: height - y }
		]
	}
	if (mode === 'quad') {
		return [
			{ x, y },
			{ x: width - x, y },
			{ x, y: height - y },
			{ x: width - x, y: height - y }
		]
	}
	if (mode === 'radial-6') {
		const cx = width * 0.5
		const cy = height * 0.5
		const dx = x - cx
		const dy = y - cy
		const pts: Array<{ x: number; y: number }> = []
		for (let i = 0; i < 6; i++) {
			const ang = (i * Math.PI * 2) / 6
			const c = Math.cos(ang)
			const s = Math.sin(ang)
			pts.push({ x: cx + dx * c - dy * s, y: cy + dx * s + dy * c })
		}
		return pts
	}
	return [{ x, y }]
}

export function resolvePressureScale(
	pressure: number | undefined,
	pointerType: string | undefined
): number {
	if (pointerType !== 'pen' || typeof pressure !== 'number' || pressure <= 0) {
		return 1
	}
	const p = Math.max(0, Math.min(1, pressure))
	return 0.2 + Math.pow(p, 0.85) * 0.95
}

export const BRUSH_MIN_PX = 1
export const BRUSH_MIN_CEILING_PX = 1000
export const BRUSH_MAX_CEILING_PX = 4000
export const BRUSH_SLIDER_CURVE = 2.6

/**
 * Computes a canvas-adaptive maximum brush diameter so small canvases stay easy to dial
 * while 2K/4K photos unlock massive soft washes and mask sweeps up to 4000px.
 */
export function computeAdaptiveBrushMax(docWidth: number, docHeight: number): number {
	const longest = Math.max(1, Math.round(Math.max(docWidth || 0, docHeight || 0)))
	const raw = Math.round(longest * 1.25)
	const rounded = Math.ceil(raw / 50) * 50
	return Math.max(BRUSH_MIN_CEILING_PX, Math.min(BRUSH_MAX_CEILING_PX, rounded))
}

/**
 * Adaptive ceiling for Quick Select Smart Brush diameter based on active document dimensions.
 */
export function computeAdaptiveSmartBrushMax(docWidth: number, docHeight: number): number {
	const longest = Math.max(1, Math.round(Math.max(docWidth || 0, docHeight || 0)))
	const raw = Math.round(longest * 0.4)
	const rounded = Math.ceil(raw / 20) * 20
	return Math.max(240, Math.min(1200, rounded))
}

/**
 * Proportional bracket-key ([ / ]) stepping: 1px precision at detail sizes, smooth ~16%
 * multiplicative leaps at medium/large sizes so sweeping from 40px to 1200px feels instant.
 */
export function stepBrushSize(
	currentPx: number,
	direction: -1 | 1,
	maxPx: number,
	minPx = BRUSH_MIN_PX
): number {
	const cur = Math.max(minPx, Math.min(maxPx, Math.round(currentPx)))
	let delta: number
	if (direction > 0) {
		if (cur < 10) delta = 1
		else if (cur < 24) delta = 2
		else if (cur < 60) delta = 5
		else delta = Math.max(8, Math.round(cur * 0.16))
	} else {
		if (cur <= 10) delta = 1
		else if (cur <= 26) delta = 2
		else if (cur <= 65) delta = 5
		else delta = Math.max(8, Math.round(cur * 0.14))
	}
	return Math.max(minPx, Math.min(maxPx, cur + direction * delta))
}

/**
 * Maps Photoshop-style Alt + Right-Drag (or Ctrl+Alt+Drag) screen deltas to proportional
 * brush diameter (horizontal) and hardness 0..1 (vertical, drag up = harder, down = softer).
 */
export function computeAltDragBrushPatch(
	startSize: number,
	startHardness: number,
	dxScreen: number,
	dyScreen: number,
	maxSize: number,
	minSize = BRUSH_MIN_PX
): { size: number; hardness: number } {
	const safeStart = Math.max(minSize, Math.min(maxSize, startSize))
	let nextSize: number
	if (dxScreen === 0) {
		nextSize = safeStart
	} else if (dxScreen > 0) {
		nextSize = safeStart + Math.max(safeStart, 10) * (Math.exp(dxScreen / 150) - 1)
	} else {
		nextSize = safeStart * Math.exp(dxScreen / 140) + dxScreen * 0.06
	}
	const clampedSize = Math.max(minSize, Math.min(maxSize, Math.round(nextSize)))
	const nextHardness = Math.max(0, Math.min(1, Number((startHardness - dyScreen / 200).toFixed(2))))
	return { size: clampedSize, hardness: nextHardness }
}

/**
 * Compensates artboard-space brush diameter into layer-local pixel coordinates so strokes
 * painted onto scaled layers visually match the artboard cursor preview ring 1:1.
 */
export function compensateLayerBrushSize(
	artBrushSize: number,
	layerScaleX: number,
	layerScaleY: number
): number {
	const sx = Math.abs(layerScaleX || 1)
	const sy = Math.abs(layerScaleY || 1)
	const avgScale = Math.max(0.05, (sx + sy) * 0.5)
	return Math.max(0.5, artBrushSize / avgScale)
}

/**
 * Compact 1-click quick-size presets tailored to the active document's adaptive max diameter.
 */
export function buildQuickBrushSizes(maxPx: number): number[] {
	const base = [4, 16, 48, 120, 300, 700, 1400, 2400]
	const out = base.filter((n) => n <= maxPx)
	if (out.length === 0) return [Math.max(1, Math.round(maxPx))]
	if (maxPx >= 1000 && out[out.length - 1]! < maxPx * 0.65) {
		out.push(Math.round(maxPx * 0.75))
	}
	return out.slice(0, 7)
}
