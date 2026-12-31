// Smart Guides & Magnetic Snapping Engine
// ---------------------------------------
// Description: Pure, zoom-aware magnetic snapping against artboard bounds/center,
// user ruler guides, sibling layer edges/centers, and Figma-style equal-spacing
// distribution gaps during both layer Move and 8-handle Resize.

import { getLayerContentArtboardAabb } from './contentBounds'
import type { CanvasGuide, Layer } from './types'

export interface SnapBox {
	x: number
	y: number
	width: number
	height: number
}

export interface SmartAlignGuide {
	axis: 'x' | 'y'
	pos: number
	start: number
	end: number
	kind: 'artboard' | 'guide' | 'layer'
}

export interface SmartSpacingGuide {
	axis: 'x' | 'y'
	start: number
	end: number
	crossPos: number
	gapPx: number
}

export interface MoveSnapResult {
	x: number
	y: number
	dx: number
	dy: number
	alignGuides: SmartAlignGuide[]
	spacingGuides: SmartSpacingGuide[]
}

export interface ResizeSnapResult {
	box: SnapBox
	alignGuides: SmartAlignGuide[]
}

interface AxisTarget {
	pos: number
	spanStart: number
	spanEnd: number
	kind: 'artboard' | 'guide' | 'layer'
}

export function getLayerContentSnapBox(layer: Layer): SnapBox | null {
	const aabb = getLayerContentArtboardAabb(layer)
	if (!aabb) return null
	return { x: aabb.x, y: aabb.y, width: aabb.width, height: aabb.height }
}

export function getLayerSnapBox(layer: Layer): SnapBox {
	const tight = getLayerContentSnapBox(layer)
	if (tight) return tight
	const w = Math.abs(layer.width * layer.scaleX)
	const h = Math.abs(layer.height * layer.scaleY)
	return { x: layer.x, y: layer.y, width: w, height: h }
}

function collectAxisTargets(
	axis: 'x' | 'y',
	siblings: SnapBox[],
	guides: CanvasGuide[],
	docW: number,
	docH: number
): AxisTarget[] {
	const targets: AxisTarget[] = []
	const spanMax = axis === 'x' ? docH : docW
	const dim = axis === 'x' ? docW : docH

	// Artboard edges + center
	targets.push({ pos: 0, spanStart: 0, spanEnd: spanMax, kind: 'artboard' })
	targets.push({ pos: dim * 0.5, spanStart: 0, spanEnd: spanMax, kind: 'artboard' })
	targets.push({ pos: dim, spanStart: 0, spanEnd: spanMax, kind: 'artboard' })

	// User ruler guides
	for (const g of guides) {
		if (g.axis === axis) {
			targets.push({ pos: g.pos, spanStart: 0, spanEnd: spanMax, kind: 'guide' })
		}
	}

	// Visible sibling layers (edges + center)
	for (const s of siblings) {
		if (axis === 'x') {
			const s0 = s.y
			const s1 = s.y + s.height
			targets.push({ pos: s.x, spanStart: s0, spanEnd: s1, kind: 'layer' })
			targets.push({ pos: s.x + s.width * 0.5, spanStart: s0, spanEnd: s1, kind: 'layer' })
			targets.push({ pos: s.x + s.width, spanStart: s0, spanEnd: s1, kind: 'layer' })
		} else {
			const s0 = s.x
			const s1 = s.x + s.width
			targets.push({ pos: s.y, spanStart: s0, spanEnd: s1, kind: 'layer' })
			targets.push({ pos: s.y + s.height * 0.5, spanStart: s0, spanEnd: s1, kind: 'layer' })
			targets.push({ pos: s.y + s.height, spanStart: s0, spanEnd: s1, kind: 'layer' })
		}
	}

	return targets
}

function overlapsCross(a0: number, a1: number, b0: number, b1: number): boolean {
	return Math.min(a1, b1) > Math.max(a0, b0) - 24
}

function crossMidpoint(a0: number, a1: number, b0: number, b1: number): number {
	const lo = Math.max(a0, b0)
	const hi = Math.min(a1, b1)
	if (hi > lo) return (lo + hi) * 0.5
	return ((a0 + a1) * 0.5 + (b0 + b1) * 0.5) * 0.5
}

function detectEqualSpacingOnAxis(
	axis: 'x' | 'y',
	box: SnapBox,
	siblings: SnapBox[],
	thresholdPx: number,
	allowSnap: boolean
): { snapDelta: number | null; guides: SmartSpacingGuide[] } {
	const mStart = axis === 'x' ? box.x : box.y
	const mSize = axis === 'x' ? box.width : box.height
	const mEnd = mStart + mSize
	const mCross0 = axis === 'x' ? box.y : box.x
	const mCross1 = mCross0 + (axis === 'x' ? box.height : box.width)

	const relevant = siblings
		.filter((s) => {
			const sCross0 = axis === 'x' ? s.y : s.x
			const sCross1 = sCross0 + (axis === 'x' ? s.height : s.width)
			return overlapsCross(mCross0, mCross1, sCross0, sCross1)
		})
		.map((s) => ({
			start: axis === 'x' ? s.x : s.y,
			end: (axis === 'x' ? s.x : s.y) + (axis === 'x' ? s.width : s.height),
			c0: axis === 'x' ? s.y : s.x,
			c1: (axis === 'x' ? s.y : s.x) + (axis === 'x' ? s.height : s.width)
		}))

	if (relevant.length < 2) return { snapDelta: null, guides: [] }

	// 1. Centered between nearest left/top neighbor and nearest right/bottom neighbor
	let nearestBefore: (typeof relevant)[number] | null = null
	let nearestAfter: (typeof relevant)[number] | null = null
	for (const s of relevant) {
		if (s.end <= mStart + thresholdPx) {
			if (!nearestBefore || s.end > nearestBefore.end) nearestBefore = s
		}
		if (s.start >= mEnd - thresholdPx) {
			if (!nearestAfter || s.start < nearestAfter.start) nearestAfter = s
		}
	}

	if (nearestBefore && nearestAfter) {
		const avail = nearestAfter.start - nearestBefore.end - mSize
		if (avail > 2) {
			const idealStart = nearestBefore.end + avail * 0.5
			const delta = idealStart - mStart
			if (Math.abs(delta) <= thresholdPx && (allowSnap || Math.abs(delta) <= 0.75)) {
				const finalStart = allowSnap ? Math.round(idealStart) : mStart
				const finalEnd = finalStart + mSize
				const gapL = Math.round(finalStart - nearestBefore.end)
				const gapR = Math.round(nearestAfter.start - finalEnd)
				if (gapL > 1 && gapR > 1 && Math.abs(gapL - gapR) <= 1) {
					const crossL = crossMidpoint(mCross0, mCross1, nearestBefore.c0, nearestBefore.c1)
					const crossR = crossMidpoint(mCross0, mCross1, nearestAfter.c0, nearestAfter.c1)
					return {
						snapDelta: allowSnap ? finalStart - mStart : null,
						guides: [
							{
								axis,
								start: nearestBefore.end,
								end: finalStart,
								crossPos: crossL,
								gapPx: gapL
							},
							{
								axis,
								start: finalEnd,
								end: nearestAfter.start,
								crossPos: crossR,
								gapPx: gapR
							}
						]
					}
				}
			}
		}
	}

	// 2. Match existing adjacent sibling-to-sibling gap (A <-> B == B <-> Moving, or Moving <-> A == A <-> B)
	const sorted = relevant.slice().sort((a, b) => a.start - b.start)
	for (let i = 0; i < sorted.length - 1; i++) {
		const a = sorted[i]!
		const b = sorted[i + 1]!
		const refGap = b.start - a.end
		if (refGap <= 2) continue

		// Moving is immediately after B
		if (mStart >= b.end - thresholdPx) {
			const idealStart = b.end + refGap
			const delta = idealStart - mStart
			if (Math.abs(delta) <= thresholdPx && (allowSnap || Math.abs(delta) <= 0.75)) {
				const finalStart = allowSnap ? Math.round(idealStart) : mStart
				const gapPx = Math.round(refGap)
				return {
					snapDelta: allowSnap ? finalStart - mStart : null,
					guides: [
						{
							axis,
							start: a.end,
							end: b.start,
							crossPos: crossMidpoint(a.c0, a.c1, b.c0, b.c1),
							gapPx
						},
						{
							axis,
							start: b.end,
							end: finalStart,
							crossPos: crossMidpoint(mCross0, mCross1, b.c0, b.c1),
							gapPx
						}
					]
				}
			}
		}

		// Moving is immediately before A
		if (mEnd <= a.start + thresholdPx) {
			const idealStart = a.start - refGap - mSize
			const delta = idealStart - mStart
			if (Math.abs(delta) <= thresholdPx && (allowSnap || Math.abs(delta) <= 0.75)) {
				const finalStart = allowSnap ? Math.round(idealStart) : mStart
				const gapPx = Math.round(refGap)
				return {
					snapDelta: allowSnap ? finalStart - mStart : null,
					guides: [
						{
							axis,
							start: finalStart + mSize,
							end: a.start,
							crossPos: crossMidpoint(mCross0, mCross1, a.c0, a.c1),
							gapPx
						},
						{
							axis,
							start: a.end,
							end: b.start,
							crossPos: crossMidpoint(a.c0, a.c1, b.c0, b.c1),
							gapPx
						}
					]
				}
			}
		}
	}

	return { snapDelta: null, guides: [] }
}

export function computeMoveSnap(
	movingBox: SnapBox,
	siblings: SnapBox[],
	guides: CanvasGuide[],
	docW: number,
	docH: number,
	thresholdPx: number
): MoveSnapResult {
	const xTargets = collectAxisTargets('x', siblings, guides, docW, docH)
	const yTargets = collectAxisTargets('y', siblings, guides, docW, docH)

	const xAnchors = [movingBox.x, movingBox.x + movingBox.width * 0.5, movingBox.x + movingBox.width]
	const yAnchors = [
		movingBox.y,
		movingBox.y + movingBox.height * 0.5,
		movingBox.y + movingBox.height
	]

	let bestDx: number | null = null
	let bestXDist = thresholdPx + 1e-4
	for (const anchor of xAnchors) {
		for (const t of xTargets) {
			const d = Math.abs(t.pos - anchor)
			if (d < bestXDist) {
				bestXDist = d
				bestDx = t.pos - anchor
			}
		}
	}

	let bestDy: number | null = null
	let bestYDist = thresholdPx + 1e-4
	for (const anchor of yAnchors) {
		for (const t of yTargets) {
			const d = Math.abs(t.pos - anchor)
			if (d < bestYDist) {
				bestYDist = d
				bestDy = t.pos - anchor
			}
		}
	}

	let nextX = bestDx !== null ? Math.round(movingBox.x + bestDx) : movingBox.x
	let nextY = bestDy !== null ? Math.round(movingBox.y + bestDy) : movingBox.y

	// Equal-spacing detection on X and Y (snaps if axis wasn't already locked by edge/center)
	const snappedBoxForSpacing: SnapBox = {
		x: nextX,
		y: nextY,
		width: movingBox.width,
		height: movingBox.height
	}
	const spacingGuides: SmartSpacingGuide[] = []
	const eqX = detectEqualSpacingOnAxis(
		'x',
		snappedBoxForSpacing,
		siblings,
		thresholdPx,
		bestDx === null
	)
	if (eqX.snapDelta !== null) {
		nextX = Math.round(nextX + eqX.snapDelta)
	}
	spacingGuides.push(...eqX.guides)

	const eqY = detectEqualSpacingOnAxis(
		'y',
		{ ...snappedBoxForSpacing, x: nextX },
		siblings,
		thresholdPx,
		bestDy === null
	)
	if (eqY.snapDelta !== null) {
		nextY = Math.round(nextY + eqY.snapDelta)
	}
	spacingGuides.push(...eqY.guides)

	// Collect all visual alignment guides matching the final snapped box
	const alignGuides: SmartAlignGuide[] = []
	const finalXAnchors = [nextX, nextX + movingBox.width * 0.5, nextX + movingBox.width]
	const finalYAnchors = [nextY, nextY + movingBox.height * 0.5, nextY + movingBox.height]

	const seenX = new Set<string>()
	for (const anchor of finalXAnchors) {
		for (const t of xTargets) {
			if (Math.abs(t.pos - anchor) <= 0.75) {
				const key = `${Math.round(t.pos)}:${t.kind}`
				if (seenX.has(key)) continue
				seenX.add(key)
				alignGuides.push({
					axis: 'x',
					pos: t.pos,
					start: t.kind === 'layer' ? Math.min(nextY, t.spanStart) : 0,
					end: t.kind === 'layer' ? Math.max(nextY + movingBox.height, t.spanEnd) : docH,
					kind: t.kind
				})
			}
		}
	}

	const seenY = new Set<string>()
	for (const anchor of finalYAnchors) {
		for (const t of yTargets) {
			if (Math.abs(t.pos - anchor) <= 0.75) {
				const key = `${Math.round(t.pos)}:${t.kind}`
				if (seenY.has(key)) continue
				seenY.add(key)
				alignGuides.push({
					axis: 'y',
					pos: t.pos,
					start: t.kind === 'layer' ? Math.min(nextX, t.spanStart) : 0,
					end: t.kind === 'layer' ? Math.max(nextX + movingBox.width, t.spanEnd) : docW,
					kind: t.kind
				})
			}
		}
	}

	return {
		x: nextX,
		y: nextY,
		dx: nextX - movingBox.x,
		dy: nextY - movingBox.y,
		alignGuides,
		spacingGuides
	}
}

export function computeResizeSnap(
	rect: SnapBox,
	handle: string,
	siblings: SnapBox[],
	guides: CanvasGuide[],
	docW: number,
	docH: number,
	thresholdPx: number
): ResizeSnapResult {
	let left = rect.x
	let right = rect.x + rect.width
	let top = rect.y
	let bottom = rect.y + rect.height
	const alignGuides: SmartAlignGuide[] = []

	const xTargets = collectAxisTargets('x', siblings, guides, docW, docH)
	const yTargets = collectAxisTargets('y', siblings, guides, docW, docH)

	if (handle.includes('e')) {
		let best: AxisTarget | null = null
		let bestDist = thresholdPx + 1e-4
		for (const t of xTargets) {
			const d = Math.abs(t.pos - right)
			if (d < bestDist && t.pos - left >= 16) {
				bestDist = d
				best = t
			}
		}
		if (best) {
			right = best.pos
			alignGuides.push({
				axis: 'x',
				pos: best.pos,
				start: best.kind === 'layer' ? Math.min(top, best.spanStart) : 0,
				end: best.kind === 'layer' ? Math.max(bottom, best.spanEnd) : docH,
				kind: best.kind
			})
		}
	}

	if (handle.includes('w')) {
		let best: AxisTarget | null = null
		let bestDist = thresholdPx + 1e-4
		for (const t of xTargets) {
			const d = Math.abs(t.pos - left)
			if (d < bestDist && right - t.pos >= 16) {
				bestDist = d
				best = t
			}
		}
		if (best) {
			left = best.pos
			alignGuides.push({
				axis: 'x',
				pos: best.pos,
				start: best.kind === 'layer' ? Math.min(top, best.spanStart) : 0,
				end: best.kind === 'layer' ? Math.max(bottom, best.spanEnd) : docH,
				kind: best.kind
			})
		}
	}

	if (handle.includes('s')) {
		let best: AxisTarget | null = null
		let bestDist = thresholdPx + 1e-4
		for (const t of yTargets) {
			const d = Math.abs(t.pos - bottom)
			if (d < bestDist && t.pos - top >= 16) {
				bestDist = d
				best = t
			}
		}
		if (best) {
			bottom = best.pos
			alignGuides.push({
				axis: 'y',
				pos: best.pos,
				start: best.kind === 'layer' ? Math.min(left, best.spanStart) : 0,
				end: best.kind === 'layer' ? Math.max(right, best.spanEnd) : docW,
				kind: best.kind
			})
		}
	}

	if (handle.includes('n')) {
		let best: AxisTarget | null = null
		let bestDist = thresholdPx + 1e-4
		for (const t of yTargets) {
			const d = Math.abs(t.pos - top)
			if (d < bestDist && bottom - t.pos >= 16) {
				bestDist = d
				best = t
			}
		}
		if (best) {
			top = best.pos
			alignGuides.push({
				axis: 'y',
				pos: best.pos,
				start: best.kind === 'layer' ? Math.min(left, best.spanStart) : 0,
				end: best.kind === 'layer' ? Math.max(right, best.spanEnd) : docW,
				kind: best.kind
			})
		}
	}

	return {
		box: {
			x: Math.round(left),
			y: Math.round(top),
			width: Math.max(16, Math.round(right - left)),
			height: Math.max(16, Math.round(bottom - top))
		},
		alignGuides
	}
}
