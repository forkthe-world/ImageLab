// Brush Symmetry & Stylus Pressure Geometry
// -------------------------------------------
// Description: Pure mirror/radial symmetry point expansion and PointerEvent stylus pressure curve.

import type { SymmetryMode } from './types'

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

