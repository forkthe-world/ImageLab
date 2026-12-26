// Zero-Dependency Cubic Bézier Vectorizer & SVG-to-Path Importer
// --------------------------------------------------------------
// Description: Pure TypeScript Philip Schneider cubic Bézier curve fitting, Marching Squares
// alpha/luminance silhouette tracing, K-Means multi-color Image Trace (2–16 colors), and direct
// SVG markup -> editable VectorPathSpec conversion for Procedural/SVG layers.

import { makeId } from './id'
import { extractMarchingSquaresContours } from './selectionMask'
import type {
	SelectionPoint,
	VectorAnchorNode,
	VectorPathSpec,
	VectorSubPath,
	VectorTraceColorMode
} from './types'
import { flattenVectorSceneToRegions, importSvgMarkupToVectorScene } from './vector/svgCodec'
import { IDENTITY_MATRIX } from './vector/matrix2d'
import type { VectorNode, VectorPathNode, VectorScene } from './vector/vectorTypes'
import { createCornerNode } from './vectorPath'

export interface VectorTraceOptions {
	/** Trace source mode: auto-detect, alpha cutout, B&W luminance, grayscale shades, or full color. */
	colorMode?: VectorTraceColorMode
	/** Alpha/luminance cutoff 0..255 (default 128). */
	threshold?: number
	/** Invert luminance polarity when tracing opaque images. */
	invertThreshold?: boolean
	/** Exclude near-white background pixels/regions (classic Illustrator Ignore White). */
	ignoreWhite?: boolean
	/** Curve smoothness 0..1 (higher = fewer anchors, looser fit; default 0.45). */
	smoothness?: number
	/** Turn angle threshold in degrees below which a vertex stays a sharp corner (default 115). */
	cornerAngleDeg?: number
	/** Minimum ring area in source pixels^2 to keep (speckle filter; default 16). */
	minAreaPx?: number
	/** Number of K-Means colors/shades for multicolor or grayscale trace (2..16; default 6). */
	colorCount?: number
	/** Optional locked palette HEX colors (e.g. Brand Kit swatches) to quantize traced regions into. */
	paletteColors?: string[]
	/** When true, traces dark ink strokes into single-stroke centerlines (Zhang-Suen skeleton + cubic fit). */
	centerline?: boolean
	/** Optional explicit centerline stroke width in px (auto-estimated when omitted). */
	centerlineStrokeWidth?: number
}

export interface TracedVectorRegion {
	color: string
	strokeColor?: string
	strokeWidth?: number
	fillOpacity?: number
	path: VectorPathSpec
	area: number
}

interface Vec2 {
	x: number
	y: number
}

function add(a: Vec2, b: Vec2): Vec2 {
	return { x: a.x + b.x, y: a.y + b.y }
}

function sub(a: Vec2, b: Vec2): Vec2 {
	return { x: a.x - b.x, y: a.y - b.y }
}

function scale(v: Vec2, s: number): Vec2 {
	return { x: v.x * s, y: v.y * s }
}

function dot(a: Vec2, b: Vec2): number {
	return a.x * b.x + a.y * b.y
}

function dist(a: Vec2, b: Vec2): number {
	return Math.hypot(a.x - b.x, a.y - b.y)
}

function normalize(v: Vec2): Vec2 {
	const l = Math.hypot(v.x, v.y)
	return l > 1e-6 ? { x: v.x / l, y: v.y / l } : { x: 1, y: 0 }
}

function rgbToHex(r: number, g: number, b: number): string {
	const c = (n: number) =>
		Math.max(0, Math.min(255, Math.round(n)))
			.toString(16)
			.padStart(2, '0')
	return `#${c(r)}${c(g)}${c(b)}`
}

/** Computes unsigned polygon area via the shoelace formula. */
export function computeRingArea(pts: ReadonlyArray<Vec2>): number {
	if (pts.length < 3) return 0
	let sum = 0
	for (let i = 0; i < pts.length; i++) {
		const a = pts[i]!
		const b = pts[(i + 1) % pts.length]!
		sum += a.x * b.y - b.x * a.y
	}
	return Math.abs(sum) * 0.5
}

/** Ramer-Douglas-Peucker polyline simplification on an open point sequence. */
export function simplifyPolylineRdp(pts: ReadonlyArray<Vec2>, epsilon: number): Vec2[] {
	if (pts.length <= 2 || epsilon <= 0) return pts.map((p) => ({ x: p.x, y: p.y }))
	const first = pts[0]!
	const last = pts[pts.length - 1]!
	const dx = last.x - first.x
	const dy = last.y - first.y
	const lenSq = dx * dx + dy * dy

	let maxDist = -1
	let splitIdx = 0
	for (let i = 1; i < pts.length - 1; i++) {
		const p = pts[i]!
		let d: number
		if (lenSq < 1e-8) {
			d = dist(p, first)
		} else {
			const t = Math.max(0, Math.min(1, ((p.x - first.x) * dx + (p.y - first.y) * dy) / lenSq))
			d = Math.hypot(p.x - (first.x + dx * t), p.y - (first.y + dy * t))
		}
		if (d > maxDist) {
			maxDist = d
			splitIdx = i
		}
	}

	if (maxDist > epsilon) {
		const left = simplifyPolylineRdp(pts.slice(0, splitIdx + 1), epsilon)
		const right = simplifyPolylineRdp(pts.slice(splitIdx), epsilon)
		return [...left.slice(0, -1), ...right]
	}
	return [
		{ x: first.x, y: first.y },
		{ x: last.x, y: last.y }
	]
}

interface CubicSeg {
	p0: Vec2
	p1: Vec2
	p2: Vec2
	p3: Vec2
}

function evalCubic(c: CubicSeg, t: number): Vec2 {
	const u = 1 - t
	const u2 = u * u
	const t2 = t * t
	return {
		x: u2 * u * c.p0.x + 3 * u2 * t * c.p1.x + 3 * u * t2 * c.p2.x + t2 * t * c.p3.x,
		y: u2 * u * c.p0.y + 3 * u2 * t * c.p1.y + 3 * u * t2 * c.p2.y + t2 * t * c.p3.y
	}
}

function chordLengthParams(pts: ReadonlyArray<Vec2>): number[] {
	const u: number[] = [0]
	for (let i = 1; i < pts.length; i++) {
		u.push(u[i - 1]! + dist(pts[i]!, pts[i - 1]!))
	}
	const total = u[u.length - 1]!
	if (total > 1e-6) {
		for (let i = 1; i < u.length; i++) u[i] = u[i]! / total
	}
	return u
}

function evalCubicDeriv(c: CubicSeg, t: number): Vec2 {
	const u = 1 - t
	return {
		x:
			3 * u * u * (c.p1.x - c.p0.x) + 6 * u * t * (c.p2.x - c.p1.x) + 3 * t * t * (c.p3.x - c.p2.x),
		y: 3 * u * u * (c.p1.y - c.p0.y) + 6 * u * t * (c.p2.y - c.p1.y) + 3 * t * t * (c.p3.y - c.p2.y)
	}
}

function evalCubicSecondDeriv(c: CubicSeg, t: number): Vec2 {
	const u = 1 - t
	return {
		x: 6 * u * (c.p2.x - 2 * c.p1.x + c.p0.x) + 6 * t * (c.p3.x - 2 * c.p2.x + c.p1.x),
		y: 6 * u * (c.p2.y - 2 * c.p1.y + c.p0.y) + 6 * t * (c.p3.y - 2 * c.p2.y + c.p1.y)
	}
}

/** Single Newton-Raphson reparameterization pass (Schneider 1990). */
function reparameterizeCubic(
	pts: ReadonlyArray<Vec2>,
	u: ReadonlyArray<number>,
	c: CubicSeg
): number[] {
	const next = new Array<number>(u.length)
	next[0] = 0
	next[u.length - 1] = 1
	for (let i = 1; i < u.length - 1; i++) {
		const ui = u[i]!
		const q = evalCubic(c, ui)
		const q1 = evalCubicDeriv(c, ui)
		const q2 = evalCubicSecondDeriv(c, ui)
		const diff = sub(q, pts[i]!)
		const num = dot(diff, q1)
		const den = dot(q1, q1) + dot(diff, q2)
		const step = Math.abs(den) > 1e-8 ? num / den : 0
		next[i] = Math.max(0, Math.min(1, ui - step))
	}
	return next
}

/** Estimates a smooth unit tangent at an endpoint over a local arc-length window. */
function estimateEndTangent(pts: ReadonlyArray<Vec2>, fromStart: boolean): Vec2 {
	const n = pts.length
	if (n < 2) return { x: 1, y: 0 }
	const anchor = fromStart ? pts[0]! : pts[n - 1]!
	let accX = 0
	let accY = 0
	let arc = 0
	const maxSteps = Math.min(n - 1, 8)
	for (let s = 1; s <= maxSteps; s++) {
		const prev = fromStart ? pts[s - 1]! : pts[n - s]!
		const cur = fromStart ? pts[s]! : pts[n - 1 - s]!
		arc += dist(prev, cur)
		const d = sub(cur, anchor)
		const len = Math.hypot(d.x, d.y)
		if (len > 1e-5) {
			const w = 1 / s
			accX += (d.x / len) * w
			accY += (d.y / len) * w
		}
		if (arc >= 10 && s >= 2) break
	}
	return Math.hypot(accX, accY) > 1e-6
		? normalize({ x: accX, y: accY })
		: normalize(sub(fromStart ? pts[1]! : pts[n - 2]!, anchor))
}

/** Estimates a centered unit tangent at an interior split index (pointing backward toward start). */
function estimateCenterTangent(pts: ReadonlyArray<Vec2>, splitIdx: number): Vec2 {
	const n = pts.length
	const span = Math.min(3, splitIdx, n - 1 - splitIdx)
	const before = pts[Math.max(0, splitIdx - span)]!
	const after = pts[Math.min(n - 1, splitIdx + span)]!
	const v = sub(before, after)
	if (Math.hypot(v.x, v.y) > 1e-6) return normalize(v)
	return normalize(sub(pts[splitIdx - 1]!, pts[splitIdx]!))
}

/** Philip Schneider least-squares single cubic Bézier fit given endpoint unit tangents. */
function generateSchneiderCubic(
	pts: ReadonlyArray<Vec2>,
	u: ReadonlyArray<number>,
	tHat1: Vec2,
	tHat2: Vec2
): CubicSeg {
	const p0 = pts[0]!
	const p3 = pts[pts.length - 1]!
	let c00 = 0
	let c01 = 0
	let c11 = 0
	let x0 = 0
	let x1 = 0

	for (let i = 0; i < pts.length; i++) {
		const t = u[i]!
		const omt = 1 - t
		const b0 = omt * omt * omt
		const b1 = 3 * omt * omt * t
		const b2 = 3 * omt * t * t
		const b3 = t * t * t

		const a1 = scale(tHat1, b1)
		const a2 = scale(tHat2, b2)
		c00 += dot(a1, a1)
		c01 += dot(a1, a2)
		c11 += dot(a2, a2)

		const tmp = sub(pts[i]!, add(scale(p0, b0 + b1), scale(p3, b2 + b3)))
		x0 += dot(a1, tmp)
		x1 += dot(a2, tmp)
	}

	const detC0C1 = c00 * c11 - c01 * c01
	const detC0X = c00 * x1 - c01 * x0
	const detXC1 = x0 * c11 - x1 * c01
	let alphaL = Math.abs(detC0C1) > 1e-8 ? detXC1 / detC0C1 : 0
	let alphaR = Math.abs(detC0C1) > 1e-8 ? detC0X / detC0C1 : 0

	const segLen = dist(p0, p3)
	const eps = 1e-5 * segLen
	if (alphaL < eps || alphaR < eps || !Number.isFinite(alphaL) || !Number.isFinite(alphaR)) {
		// Safe non-bloating fallback: project onto chord so handles never balloon outward
		const chord = normalize(sub(p3, p0))
		const alignL = Math.max(0, dot(tHat1, chord))
		const alignR = Math.max(0, dot(tHat2, scale(chord, -1)))
		alphaL = (segLen / 3) * alignL * alignL
		alphaR = (segLen / 3) * alignR * alignR
	} else {
		// Clamp runaway tangent spikes so handles stay tightly bounded by chord length
		const maxAlpha = segLen * 0.65
		alphaL = Math.min(alphaL, maxAlpha)
		alphaR = Math.min(alphaR, maxAlpha)
	}

	return {
		p0,
		p1: add(p0, scale(tHat1, alphaL)),
		p2: add(p3, scale(tHat2, alphaR)),
		p3
	}
}

function computeMaxCubicError(
	pts: ReadonlyArray<Vec2>,
	u: ReadonlyArray<number>,
	cubic: CubicSeg
): { maxDist: number; splitIdx: number } {
	let maxDist = 0
	let splitIdx = Math.floor(pts.length / 2)
	for (let i = 1; i < pts.length - 1; i++) {
		const err = dist(evalCubic(cubic, u[i]!), pts[i]!)
		if (err > maxDist) {
			maxDist = err
			splitIdx = i
		}
	}
	return { maxDist, splitIdx }
}

function fitCubicChain(
	pts: ReadonlyArray<Vec2>,
	tHat1: Vec2,
	tHat2: Vec2,
	maxError: number,
	depth = 0
): CubicSeg[] {
	if (pts.length <= 2) {
		return [{ p0: pts[0]!, p1: pts[0]!, p2: pts[pts.length - 1]!, p3: pts[pts.length - 1]! }]
	}

	let u = chordLengthParams(pts)
	let cubic = generateSchneiderCubic(pts, u, tHat1, tHat2)
	let { maxDist, splitIdx } = computeMaxCubicError(pts, u, cubic)

	if (maxDist <= maxError) return [cubic]

	// Refine parameterization via Newton-Raphson when close to tolerance (Schneider 1990)
	if (maxDist < maxError * 5) {
		for (let iter = 0; iter < 3; iter++) {
			const uNext = reparameterizeCubic(pts, u, cubic)
			const cNext = generateSchneiderCubic(pts, uNext, tHat1, tHat2)
			const nextErr = computeMaxCubicError(pts, uNext, cNext)
			if (nextErr.maxDist < maxDist) {
				u = uNext
				cubic = cNext
				maxDist = nextErr.maxDist
				splitIdx = nextErr.splitIdx
				if (maxDist <= maxError) return [cubic]
			} else {
				break
			}
		}
	}

	if (depth >= 12 || pts.length <= 3) {
		return [cubic]
	}

	const leftTan = estimateCenterTangent(pts, splitIdx)
	const rightTan = scale(leftTan, -1)
	return [
		...fitCubicChain(pts.slice(0, splitIdx + 1), tHat1, leftTan, maxError, depth + 1),
		...fitCubicChain(pts.slice(splitIdx), rightTan, tHat2, maxError, depth + 1)
	]
}

/** Volume-preserving Taubin (lambda / mu) smoothing that removes pixel staircases without bloating or shrinking. */
function smoothClosedRingPreserveCorners(
	ring: ReadonlyArray<Vec2>,
	cosCornerThresh: number,
	passes: number
): Vec2[] {
	let cur = ring.map((p) => ({ x: p.x, y: p.y }))
	const n = cur.length
	if (n < 4) return cur

	// Detect corners over a 2-step stride so 1px marching-squares stairsteps aren't misread as corners
	const isCorner = new Uint8Array(n)
	const stride = Math.min(3, Math.max(1, Math.floor(n / 16)))
	for (let i = 0; i < n; i++) {
		const prev = cur[(i - stride + n) % n]!
		const pt = cur[i]!
		const nxt = cur[(i + stride) % n]!
		const v1 = normalize(sub(pt, prev))
		const v2 = normalize(sub(nxt, pt))
		if (dot(v1, v2) < cosCornerThresh) isCorner[i] = 1
	}

	const stepTaubin = (pts: Vec2[], factor: number): Vec2[] => {
		const next: Vec2[] = new Array(n)
		for (let i = 0; i < n; i++) {
			if (isCorner[i]) {
				next[i] = pts[i]!
				continue
			}
			const prev = pts[(i - 1 + n) % n]!
			const pt = pts[i]!
			const nxt = pts[(i + 1) % n]!
			const lapX = (prev.x + nxt.x) * 0.5 - pt.x
			const lapY = (prev.y + nxt.y) * 0.5 - pt.y
			next[i] = { x: pt.x + factor * lapX, y: pt.y + factor * lapY }
		}
		return next
	}

	for (let pass = 0; pass < passes; pass++) {
		cur = stepTaubin(cur, 0.45)
		cur = stepTaubin(cur, -0.47)
	}
	return cur
}

/**
 * Fits a closed contour ring into a clean cubic Bézier `VectorSubPath` using corner detection +
 * Philip Schneider least-squares cubic fitting.
 */
export function fitContourRingToSubPath(
	rawRing: ReadonlyArray<SelectionPoint>,
	options: Pick<VectorTraceOptions, 'smoothness' | 'cornerAngleDeg'> = {}
): VectorSubPath | null {
	if (rawRing.length < 3) return null
	const smoothness = Math.max(0, Math.min(1, options.smoothness ?? 0.45))
	const cornerDeg = Math.max(45, Math.min(165, options.cornerAngleDeg ?? 115))
	// Interior turn cosine: straight = 1, 90deg = 0, hairpin = -1
	const cosCorner = Math.cos(((180 - cornerDeg) * Math.PI) / 180)

	// Deduplicate closing vertex if identical to start
	let ring: Vec2[] = rawRing.map((p) => ({ x: p.x, y: p.y }))
	if (ring.length > 3 && dist(ring[0]!, ring[ring.length - 1]!) < 0.25) {
		ring.pop()
	}
	if (ring.length < 3) return null

	// Volume-preserving Taubin smoothing before corner detection + dense Schneider Bezier fit
	const smoothPasses = Math.max(1, Math.round(1 + smoothness * 2))
	ring = smoothClosedRingPreserveCorners(ring, cosCorner, smoothPasses)

	// Detect sharp corners over a local chord stride (non-maximum suppressed so adjacent pixels don't double-fire)
	const n = ring.length
	const stride = Math.min(3, Math.max(1, Math.floor(n / 18)))
	const turnDots = new Float64Array(n)
	for (let i = 0; i < n; i++) {
		const prev = ring[(i - stride + n) % n]!
		const pt = ring[i]!
		const nxt = ring[(i + stride) % n]!
		const v1 = normalize(sub(pt, prev))
		const v2 = normalize(sub(nxt, pt))
		turnDots[i] = dot(v1, v2)
	}
	const cornerIndices: number[] = []
	for (let i = 0; i < n; i++) {
		const d = turnDots[i]!
		if (d >= cosCorner) continue
		// Keep sharpest vertex in local +-stride neighborhood
		let sharpest = true
		for (let k = -stride; k <= stride; k++) {
			if (k === 0) continue
			const nb = turnDots[(i + k + n) % n]!
			if (nb < d || (nb === d && k < 0)) {
				sharpest = false
				break
			}
		}
		if (sharpest) cornerIndices.push(i)
	}

	// Fit directly against dense contour points (no destructive pre-RDP!) so cubics never bulge past real edges
	const fitErr = 0.45 + smoothness * smoothness * 2.8 + smoothness * 0.8
	const cubics: Array<{ seg: CubicSeg; startCorner: boolean }> = []

	if (cornerIndices.length === 0) {
		// Smooth closed loop without sharp corners: split at two opposite vertices with continuous tangents
		const half = Math.floor(n / 2)
		const runA = ring.slice(0, half + 1)
		const runB = [...ring.slice(half), ring[0]!]
		const tan0Fwd = normalize(sub(ring[Math.min(stride, n - 1)]!, ring[(n - stride) % n]!))
		const tanHalfFwd = normalize(sub(ring[(half + stride) % n]!, ring[(half - stride + n) % n]!))
		const fittedA = fitCubicChain(runA, tan0Fwd, scale(tanHalfFwd, -1), fitErr)
		fittedA.forEach((seg) => cubics.push({ seg, startCorner: false }))
		const fittedB = fitCubicChain(runB, tanHalfFwd, scale(tan0Fwd, -1), fitErr)
		fittedB.forEach((seg) => cubics.push({ seg, startCorner: false }))
	} else {
		for (let c = 0; c < cornerIndices.length; c++) {
			const startIdx = cornerIndices[c]!
			const endIdx = cornerIndices[(c + 1) % cornerIndices.length]!
			const run: Vec2[] = []
			let idx = startIdx
			while (true) {
				run.push(ring[idx]!)
				if (idx === endIdx && run.length > 1) break
				idx = (idx + 1) % n
				if (run.length > n + 1) break
			}
			if (run.length < 2) continue
			// Check if span is effectively a straight line within fitErr
			const pStart = run[0]!
			const pEnd = run[run.length - 1]!
			const spanDx = pEnd.x - pStart.x
			const spanDy = pEnd.y - pStart.y
			const spanLenSq = spanDx * spanDx + spanDy * spanDy
			let maxLineDev = 0
			for (let k = 1; k < run.length - 1; k++) {
				const pk = run[k]!
				const t =
					spanLenSq > 1e-8
						? Math.max(
								0,
								Math.min(1, ((pk.x - pStart.x) * spanDx + (pk.y - pStart.y) * spanDy) / spanLenSq)
							)
						: 0
				const dev = Math.hypot(pk.x - (pStart.x + spanDx * t), pk.y - (pStart.y + spanDy * t))
				if (dev > maxLineDev) maxLineDev = dev
			}
			if (run.length === 2 || maxLineDev <= Math.min(fitErr * 0.85, 1.0)) {
				cubics.push({
					seg: { p0: pStart, p1: pStart, p2: pEnd, p3: pEnd },
					startCorner: true
				})
			} else {
				const t1 = estimateEndTangent(run, true)
				const t2 = estimateEndTangent(run, false)
				const fitted = fitCubicChain(run, t1, t2, fitErr)
				fitted.forEach((seg, sIdx) => cubics.push({ seg, startCorner: sIdx === 0 }))
			}
		}
	}

	if (cubics.length < 2) return null

	const nodes: VectorAnchorNode[] = cubics.map((item, i) => {
		const prevSeg = cubics[(i - 1 + cubics.length) % cubics.length]!.seg
		const curSeg = item.seg
		const inX = prevSeg.p2.x - curSeg.p0.x
		const inY = prevSeg.p2.y - curSeg.p0.y
		const outX = curSeg.p1.x - curSeg.p0.x
		const outY = curSeg.p1.y - curSeg.p0.y
		const straightIn = Math.hypot(inX, inY) < 0.35
		const straightOut = Math.hypot(outX, outY) < 0.35
		return {
			id: makeId('pt'),
			x: Math.round(curSeg.p0.x * 100) / 100,
			y: Math.round(curSeg.p0.y * 100) / 100,
			inX: straightIn ? 0 : Math.round(inX * 100) / 100,
			inY: straightIn ? 0 : Math.round(inY * 100) / 100,
			outX: straightOut ? 0 : Math.round(outX * 100) / 100,
			outY: straightOut ? 0 : Math.round(outY * 100) / 100,
			kind: item.startCorner || (straightIn && straightOut) ? 'corner' : 'smooth'
		}
	})

	return { id: makeId('sub'), closed: true, nodes }
}

/**
 * Traces an RGBA pixel buffer into a single silhouette `VectorPathSpec` (auto-selecting alpha
 * contour for transparent cutouts or luminance threshold for opaque images).
 */
export function traceRgbaSilhouetteToVectorPath(
	rgba: Uint8ClampedArray,
	width: number,
	height: number,
	options: VectorTraceOptions = {}
): { path: VectorPathSpec; fillColor: string; area: number } | null {
	if (width < 2 || height < 2) return null
	const thresh = Math.max(1, Math.min(254, Math.round(options.threshold ?? 128)))
	const minArea = Math.max(4, options.minAreaPx ?? 16)
	const totalPx = width * height

	// Detect if buffer uses transparency (cutout / sprite / text) unless explicitly forced
	let transparentCount = 0
	for (let i = 3; i < rgba.length; i += 4) {
		if (rgba[i]! < 245) transparentCount++
	}
	const useAlpha =
		options.colorMode === 'alpha'
			? true
			: options.colorMode === 'bw'
				? false
				: transparentCount > totalPx * 0.02

	const mask = new Uint8Array(totalPx)
	let sumR = 0
	let sumG = 0
	let sumB = 0
	let fgCount = 0

	let minX = width
	let minY = height
	let maxX = -1
	let maxY = -1

	for (let y = 0; y < height; y++) {
		const row = y * width
		for (let x = 0; x < width; x++) {
			const i = row + x
			const o = i * 4
			const r = rgba[o]!
			const g = rgba[o + 1]!
			const b = rgba[o + 2]!
			const a = rgba[o + 3]!
			if (options.ignoreWhite && a >= 16 && r >= 242 && g >= 242 && b >= 242) {
				continue
			}
			let inside = false
			if (useAlpha) {
				inside = a >= thresh
			} else if (a >= 16) {
				const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
				inside = options.invertThreshold ? lum >= thresh : lum <= thresh
			}
			if (inside) {
				mask[i] = 255
				sumR += r
				sumG += g
				sumB += b
				fgCount++
				if (x < minX) minX = x
				if (x > maxX) maxX = x
				if (y < minY) minY = y
				if (y > maxY) maxY = y
			}
		}
	}

	if (fgCount === 0 || maxX < minX || maxY < minY) return null
	const fillColor = rgbToHex(sumR / fgCount, sumG / fgCount, sumB / fgCount)

	// Crop to tight non-empty bbox before Marching Squares so small shapes on huge layers trace at 1:1 resolution
	const cropX = Math.max(0, minX - 1)
	const cropY = Math.max(0, minY - 1)
	const cropW = Math.min(width - cropX, maxX - cropX + 2)
	const cropH = Math.min(height - cropY, maxY - cropY + 2)
	const croppedMask = new Uint8Array(cropW * cropH)
	for (let y = 0; y < cropH; y++) {
		const srcOff = (cropY + y) * width + cropX
		croppedMask.set(mask.subarray(srcOff, srcOff + cropW), y * cropW)
	}

	const rings = extractMarchingSquaresContours(
		croppedMask,
		cropW,
		cropH,
		cropX,
		cropY,
		1,
		1,
		128,
		768
	)
	const subPaths: VectorSubPath[] = []
	let totalArea = 0
	for (const ring of rings) {
		const area = computeRingArea(ring)
		if (area < minArea) continue
		const sp = fitContourRingToSubPath(ring, options)
		if (sp) {
			subPaths.push(sp)
			totalArea += area
		}
	}
	if (subPaths.length === 0) return null
	return {
		path: { subPaths, fillRule: 'evenodd', strokeLinecap: 'round', strokeLinejoin: 'round' },
		fillColor,
		area: totalArea
	}
}

/**
 * Multi-color Illustrator-style Image Trace: runs deterministic K-Means color quantization (2–16
 * colors) and traces each quantized color region into its own editable cubic Bézier `VectorPathSpec`.
 */
export function traceRgbaMulticolorToVectorRegions(
	rgba: Uint8ClampedArray,
	width: number,
	height: number,
	options: VectorTraceOptions = {}
): TracedVectorRegion[] {
	if (width < 2 || height < 2) return []
	const k = Math.max(2, Math.min(16, Math.round(options.colorCount ?? 6)))
	const minArea = Math.max(4, options.minAreaPx ?? 24)

	const isGrayscale = options.colorMode === 'grayscale'
	const ignoreWhite = Boolean(options.ignoreWhite)

	// Find tight opaque bounding box so multicolor tracing preserves full resolution on sparse layers
	let minX = width
	let minY = height
	let maxX = -1
	let maxY = -1
	for (let y = 0; y < height; y++) {
		const row = y * width
		for (let x = 0; x < width; x++) {
			const o = (row + x) * 4
			if (rgba[o + 3]! < 48) continue
			if (ignoreWhite && rgba[o]! >= 242 && rgba[o + 1]! >= 242 && rgba[o + 2]! >= 242) continue
			if (x < minX) minX = x
			if (x > maxX) maxX = x
			if (y < minY) minY = y
			if (y > maxY) maxY = y
		}
	}
	if (maxX < minX || maxY < minY) return []

	const cropX = Math.max(0, minX - 1)
	const cropY = Math.max(0, minY - 1)
	const cropW = Math.min(width - cropX, maxX - cropX + 2)
	const cropH = Math.min(height - cropY, maxY - cropY + 2)

	// Downsample tight bbox to <= 440px max dimension for sharp sub-pixel accuracy & snappy <90ms K-Means
	const maxWorkDim = 440
	const scaleDown = Math.min(1, maxWorkDim / Math.max(cropW, cropH))
	const gw = Math.max(2, Math.round(cropW * scaleDown))
	const gh = Math.max(2, Math.round(cropH * scaleDown))

	const samplesR = new Uint8Array(gw * gh)
	const samplesG = new Uint8Array(gw * gh)
	const samplesB = new Uint8Array(gw * gh)
	const opaqueMask = new Uint8Array(gw * gh)
	const opaqueIndices: number[] = []

	for (let gy = 0; gy < gh; gy++) {
		const sy = Math.min(height - 1, cropY + Math.floor(((gy + 0.5) * cropH) / gh))
		for (let gx = 0; gx < gw; gx++) {
			const sx = Math.min(width - 1, cropX + Math.floor(((gx + 0.5) * cropW) / gw))
			const o = (sy * width + sx) * 4
			const gi = gy * gw + gx
			const rawR = rgba[o]!
			const rawG = rgba[o + 1]!
			const rawB = rgba[o + 2]!
			if (isGrayscale) {
				const l = Math.round(0.2126 * rawR + 0.7152 * rawG + 0.0722 * rawB)
				samplesR[gi] = l
				samplesG[gi] = l
				samplesB[gi] = l
			} else {
				samplesR[gi] = rawR
				samplesG[gi] = rawG
				samplesB[gi] = rawB
			}
			const isNearWhite = ignoreWhite && rawR >= 242 && rawG >= 242 && rawB >= 242
			if (rgba[o + 3]! >= 48 && !isNearWhite) {
				opaqueMask[gi] = 1
				opaqueIndices.push(gi)
			}
		}
	}

	if (opaqueIndices.length === 0) return []

	// Optional locked Brand Kit / custom HEX palette (skips K-Means drift and preserves exact swatch HEX)
	const parsedPalette: Array<[number, number, number, string]> = []
	if (options.paletteColors && options.paletteColors.length > 0) {
		for (const raw of options.paletteColors) {
			const m = raw.trim().match(/^#([0-9a-f]{6})$/i)
			if (!m) continue
			const h = m[1]!
			parsedPalette.push([
				parseInt(h.slice(0, 2), 16),
				parseInt(h.slice(2, 4), 16),
				parseInt(h.slice(4, 6), 16),
				`#${h.toLowerCase()}`
			])
		}
	}

	const centroids: Array<[number, number, number]> = []
	if (parsedPalette.length > 0) {
		for (const p of parsedPalette) centroids.push([p[0], p[1], p[2]])
	} else {
		// Deterministic farthest-point K-Means++ initialization
		const firstIdx = opaqueIndices[Math.floor(opaqueIndices.length / 2)]!
		centroids.push([samplesR[firstIdx]!, samplesG[firstIdx]!, samplesB[firstIdx]!])

		const stride = Math.max(1, Math.floor(opaqueIndices.length / 2500))
		while (centroids.length < k) {
			let bestIdx = -1
			let bestDist = -1
			for (let p = 0; p < opaqueIndices.length; p += stride) {
				const idx = opaqueIndices[p]!
				const r = samplesR[idx]!
				const g = samplesG[idx]!
				const b = samplesB[idx]!
				let minD = Infinity
				for (const c of centroids) {
					const dr = r - c[0]
					const dg = g - c[1]
					const db = b - c[2]
					const d = dr * dr + dg * dg + db * db
					if (d < minD) minD = d
				}
				if (minD > bestDist) {
					bestDist = minD
					bestIdx = idx
				}
			}
			if (bestIdx === -1 || bestDist < 12) break
			centroids.push([samplesR[bestIdx]!, samplesG[bestIdx]!, samplesB[bestIdx]!])
		}
	}

	const numC = centroids.length
	const labels = new Int16Array(gw * gh).fill(-1)

	// Run 8 K-Means refinement iterations (1 assignment pass when locked to explicit palette)
	const iters = parsedPalette.length > 0 ? 1 : 8
	for (let iter = 0; iter < iters; iter++) {
		const sumR = new Float64Array(numC)
		const sumG = new Float64Array(numC)
		const sumB = new Float64Array(numC)
		const counts = new Uint32Array(numC)

		for (let p = 0; p < opaqueIndices.length; p++) {
			const idx = opaqueIndices[p]!
			const r = samplesR[idx]!
			const g = samplesG[idx]!
			const b = samplesB[idx]!
			let bestC = 0
			let bestD = Infinity
			for (let c = 0; c < numC; c++) {
				const cen = centroids[c]!
				const dr = r - cen[0]
				const dg = g - cen[1]
				const db = b - cen[2]
				const d = dr * dr + dg * dg + db * db
				if (d < bestD) {
					bestD = d
					bestC = c
				}
			}
			labels[idx] = bestC
			sumR[bestC] += r
			sumG[bestC] += g
			sumB[bestC] += b
			counts[bestC]++
		}

		if (parsedPalette.length === 0) {
			for (let c = 0; c < numC; c++) {
				if (counts[c]! > 0) {
					centroids[c] = [sumR[c]! / counts[c]!, sumG[c]! / counts[c]!, sumB[c]! / counts[c]!]
				}
			}
		}
	}

	// Single 3x3 majority-filter pass to suppress single-pixel salt-and-pepper noise
	const smoothedLabels = new Int16Array(labels)
	for (let y = 1; y < gh - 1; y++) {
		for (let x = 1; x < gw - 1; x++) {
			const gi = y * gw + x
			if (labels[gi] === -1) continue
			const cur = labels[gi]!
			let sameNeighbors = 0
			let alt = cur
			for (let dy = -1; dy <= 1; dy++) {
				for (let dx = -1; dx <= 1; dx++) {
					if (dx === 0 && dy === 0) continue
					const nb = labels[(y + dy) * gw + (x + dx)]!
					if (nb === cur) sameNeighbors++
					else if (nb >= 0) alt = nb
				}
			}
			if (sameNeighbors <= 1) smoothedLabels[gi] = alt
		}
	}

	// Extract cubic Bézier contours for each color cluster mapped back to full (width x height) space
	const regions: TracedVectorRegion[] = []
	for (let c = 0; c < numC; c++) {
		const bin = new Uint8Array(gw * gh)
		let pxCount = 0
		for (let i = 0; i < gw * gh; i++) {
			if (smoothedLabels[i] === c) {
				bin[i] = 255
				pxCount++
			}
		}
		if (pxCount < 4) continue
		const rings = extractMarchingSquaresContours(
			bin,
			gw,
			gh,
			cropX,
			cropY,
			cropW / gw,
			cropH / gh,
			128,
			440
		)
		const subPaths: VectorSubPath[] = []
		let totalArea = 0
		for (const ring of rings) {
			const area = computeRingArea(ring)
			if (area < minArea) continue
			const sp = fitContourRingToSubPath(ring, options)
			if (sp) {
				subPaths.push(sp)
				totalArea += area
			}
		}
		if (subPaths.length === 0) continue
		const cen = centroids[c]!
		regions.push({
			color: rgbToHex(cen[0], cen[1], cen[2]),
			path: { subPaths, fillRule: 'evenodd', strokeLinecap: 'round', strokeLinejoin: 'round' },
			area: totalArea
		})
	}

	// Order largest background shapes first so details render cleanly on top
	regions.sort((a, b) => b.area - a.area)
	return regions
}

/** Parses an SVG `<path d="...">` command string into cubic Bézier `VectorSubPath[]`. */
export function parseSvgPathDToSubPaths(
	d: string,
	sx = 1,
	sy = 1,
	ox = 0,
	oy = 0
): VectorSubPath[] {
	const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g)
	if (!tokens || tokens.length === 0) return []

	const mapX = (x: number) => (x - ox) * sx
	const mapY = (y: number) => (y - oy) * sy
	const subPaths: VectorSubPath[] = []
	let curNodes: VectorAnchorNode[] = []
	let curX = 0
	let curY = 0
	let startX = 0
	let startY = 0
	let prevCtrlX = 0
	let prevCtrlY = 0
	let lastCmd = ''
	let idx = 0

	const nextNum = () => {
		const raw = tokens[idx++]
		const n = Number(raw)
		return Number.isFinite(n) ? n : 0
	}
	// SVG arc syntax permits glued single-digit flags like "A 50 50 0 01 100 100" or "01100"
	const nextFlag = (): number => {
		const raw = tokens[idx]
		if (!raw) return 0
		if (raw === '0' || raw === '1') {
			idx++
			return raw === '1' ? 1 : 0
		}
		if (/^[01]/.test(raw) && raw.length > 1) {
			const flag = raw[0] === '1' ? 1 : 0
			tokens[idx] = raw.slice(1)
			return flag
		}
		idx++
		return Number(raw) ? 1 : 0
	}
	const isCmd = (tok?: string) => Boolean(tok && /^[a-zA-Z]$/.test(tok))

	// Exact W3C SVG 1.1 F.6.5 / F.6.6 endpoint-to-center elliptical arc -> cubic Bézier segments
	const appendSvgArcToCurNodes = (
		x1: number,
		y1: number,
		rxIn: number,
		ryIn: number,
		phiDeg: number,
		largeArcFlag: number,
		sweepFlag: number,
		x2: number,
		y2: number
	) => {
		let rx = Math.abs(rxIn)
		let ry = Math.abs(ryIn)
		if (Math.hypot(x2 - x1, y2 - y1) < 1e-6) return
		if (rx < 1e-6 || ry < 1e-6) {
			curNodes.push(createCornerNode(mapX(x2), mapY(y2)))
			return
		}
		const phi = (phiDeg * Math.PI) / 180
		const cosPhi = Math.cos(phi)
		const sinPhi = Math.sin(phi)
		const dx2 = (x1 - x2) * 0.5
		const dy2 = (y1 - y2) * 0.5
		const x1p = cosPhi * dx2 + sinPhi * dy2
		const y1p = -sinPhi * dx2 + cosPhi * dy2

		let rxSq = rx * rx
		let rySq = ry * ry
		const x1pSq = x1p * x1p
		const y1pSq = y1p * y1p

		// Scale up radii if too small (F.6.6.2)
		const lambda = x1pSq / rxSq + y1pSq / rySq
		if (lambda > 1) {
			const s = Math.sqrt(lambda)
			rx *= s
			ry *= s
			rxSq = rx * rx
			rySq = ry * ry
		}

		const sign = largeArcFlag === sweepFlag ? -1 : 1
		const num = Math.max(0, rxSq * rySq - rxSq * y1pSq - rySq * x1pSq)
		const den = Math.max(1e-12, rxSq * y1pSq + rySq * x1pSq)
		const coef = sign * Math.sqrt(num / den)
		const cxp = (coef * rx * y1p) / ry
		const cyp = (-coef * ry * x1p) / rx

		const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) * 0.5
		const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) * 0.5

		const vecAngle = (ux: number, uy: number, vx: number, vy: number): number => {
			const dot = ux * vx + uy * vy
			const len = Math.max(1e-12, Math.hypot(ux, uy) * Math.hypot(vx, vy))
			let ang = Math.acos(Math.max(-1, Math.min(1, dot / len)))
			if (ux * vy - uy * vx < 0) ang = -ang
			return ang
		}

		const ux = (x1p - cxp) / rx
		const uy = (y1p - cyp) / ry
		const vx = (-x1p - cxp) / rx
		const vy = (-y1p - cyp) / ry
		const theta1 = vecAngle(1, 0, ux, uy)
		let dTheta = vecAngle(ux, uy, vx, vy)
		if (sweepFlag === 0 && dTheta > 0) dTheta -= Math.PI * 2
		else if (sweepFlag === 1 && dTheta < 0) dTheta += Math.PI * 2

		const segs = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI * 0.5)))
		const delta = dTheta / segs
		const alpha = (4 / 3) * Math.tan(delta * 0.25)

		const evalEllipse = (t: number) => {
			const ct = Math.cos(t)
			const st = Math.sin(t)
			return {
				x: cx + rx * ct * cosPhi - ry * st * sinPhi,
				y: cy + rx * ct * sinPhi + ry * st * cosPhi
			}
		}
		const evalEllipseDeriv = (t: number) => {
			const ct = Math.cos(t)
			const st = Math.sin(t)
			return {
				x: -rx * st * cosPhi - ry * ct * sinPhi,
				y: -rx * st * sinPhi + ry * ct * cosPhi
			}
		}

		for (let i = 0; i < segs; i++) {
			const t1 = theta1 + i * delta
			const t2 = t1 + delta
			const p1 = evalEllipse(t1)
			const d1 = evalEllipseDeriv(t1)
			const p2 = evalEllipse(t2)
			const d2 = evalEllipseDeriv(t2)
			const c1x = p1.x + alpha * d1.x
			const c1y = p1.y + alpha * d1.y
			const c2x = p2.x - alpha * d2.x
			const c2y = p2.y - alpha * d2.y
			const endX = i === segs - 1 ? x2 : p2.x
			const endY = i === segs - 1 ? y2 : p2.y

			const prevNode = curNodes[curNodes.length - 1]
			if (prevNode) {
				prevNode.outX = mapX(c1x) - prevNode.x
				prevNode.outY = mapY(c1y) - prevNode.y
				if (Math.hypot(prevNode.inX, prevNode.inY) > 0.25) prevNode.kind = 'smooth'
			}
			const node = createCornerNode(mapX(endX), mapY(endY))
			node.inX = mapX(c2x) - node.x
			node.inY = mapY(c2y) - node.y
			curNodes.push(node)
		}
	}

	const flushSub = (closed: boolean) => {
		if (curNodes.length >= 2) {
			if (closed && curNodes.length > 2) {
				const first = curNodes[0]!
				const last = curNodes[curNodes.length - 1]!
				if (Math.hypot(first.x - last.x, first.y - last.y) < 0.25) {
					first.inX = last.inX
					first.inY = last.inY
					curNodes.pop()
				}
			}
			subPaths.push({ id: makeId('sub'), closed, nodes: curNodes })
		}
		curNodes = []
	}

	let cmd = ''
	while (idx < tokens.length) {
		if (isCmd(tokens[idx])) {
			cmd = tokens[idx++]!
		}
		if (!cmd) break

		if (cmd === 'Z' || cmd === 'z') {
			flushSub(true)
			curX = startX
			curY = startY
			lastCmd = cmd
			cmd = ''
			continue
		}

		const rel = cmd === cmd.toLowerCase()
		const upper = cmd.toUpperCase()

		if (upper === 'M') {
			flushSub(false)
			const x = (rel ? curX : 0) + nextNum()
			const y = (rel ? curY : 0) + nextNum()
			curX = x
			curY = y
			startX = x
			startY = y
			curNodes.push(createCornerNode(mapX(x), mapY(y)))
			lastCmd = cmd
			// Subsequent coordinate pairs after M are implicit L commands
			cmd = rel ? 'l' : 'L'
			continue
		}

		if (upper === 'L' || upper === 'H' || upper === 'V') {
			const x = upper === 'V' ? curX : (rel ? curX : 0) + nextNum()
			const y = upper === 'H' ? curY : (rel ? curY : 0) + nextNum()
			curX = x
			curY = y
			curNodes.push(createCornerNode(mapX(x), mapY(y)))
			lastCmd = cmd
			continue
		}

		if (upper === 'C' || upper === 'S') {
			let x1: number
			let y1: number
			if (upper === 'S') {
				const prevUpper = lastCmd.toUpperCase()
				if (prevUpper === 'C' || prevUpper === 'S') {
					x1 = 2 * curX - prevCtrlX
					y1 = 2 * curY - prevCtrlY
				} else {
					x1 = curX
					y1 = curY
				}
			} else {
				x1 = (rel ? curX : 0) + nextNum()
				y1 = (rel ? curY : 0) + nextNum()
			}
			const x2 = (rel ? curX : 0) + nextNum()
			const y2 = (rel ? curY : 0) + nextNum()
			const x = (rel ? curX : 0) + nextNum()
			const y = (rel ? curY : 0) + nextNum()

			const prevNode = curNodes[curNodes.length - 1]
			if (prevNode) {
				prevNode.outX = mapX(x1) - prevNode.x
				prevNode.outY = mapY(y1) - prevNode.y
				if (Math.hypot(prevNode.inX, prevNode.inY) > 0.25) prevNode.kind = 'smooth'
			}
			const node = createCornerNode(mapX(x), mapY(y))
			node.inX = mapX(x2) - node.x
			node.inY = mapY(y2) - node.y
			curNodes.push(node)

			prevCtrlX = x2
			prevCtrlY = y2
			curX = x
			curY = y
			lastCmd = cmd
			continue
		}

		if (upper === 'Q' || upper === 'T') {
			let qx: number
			let qy: number
			if (upper === 'T') {
				const prevUpper = lastCmd.toUpperCase()
				if (prevUpper === 'Q' || prevUpper === 'T') {
					qx = 2 * curX - prevCtrlX
					qy = 2 * curY - prevCtrlY
				} else {
					qx = curX
					qy = curY
				}
			} else {
				qx = (rel ? curX : 0) + nextNum()
				qy = (rel ? curY : 0) + nextNum()
			}
			const x = (rel ? curX : 0) + nextNum()
			const y = (rel ? curY : 0) + nextNum()
			// Degree-elevate quadratic Bézier (P0, Q, P2) into exact cubic control points
			const c1x = curX + (2 / 3) * (qx - curX)
			const c1y = curY + (2 / 3) * (qy - curY)
			const c2x = x + (2 / 3) * (qx - x)
			const c2y = y + (2 / 3) * (qy - y)
			const prevNode = curNodes[curNodes.length - 1]
			if (prevNode) {
				prevNode.outX = mapX(c1x) - prevNode.x
				prevNode.outY = mapY(c1y) - prevNode.y
			}
			const node = createCornerNode(mapX(x), mapY(y))
			node.inX = mapX(c2x) - node.x
			node.inY = mapY(c2y) - node.y
			curNodes.push(node)
			prevCtrlX = qx
			prevCtrlY = qy
			curX = x
			curY = y
			lastCmd = cmd
			continue
		}

		if (upper === 'A') {
			const rx = nextNum()
			const ry = nextNum()
			const xRot = nextNum()
			const largeArc = nextFlag()
			const sweep = nextFlag()
			const x = (rel ? curX : 0) + nextNum()
			const y = (rel ? curY : 0) + nextNum()
			appendSvgArcToCurNodes(curX, curY, rx, ry, xRot, largeArc, sweep, x, y)
			curX = x
			curY = y
			lastCmd = cmd
			continue
		}

		// Unknown command token: bail safely
		break
	}

	flushSub(false)
	return subPaths
}

/**
 * Extracts editable cubic Bézier vector regions directly from SVG markup (`blob-creator`
 * Procedural SVGs, vector icons, etc.) via the true DOM/Tree SVG codec (honoring `<defs>`,
 * `<g transform>`, `<clipPath>`, `<linearGradient>`, `<radialGradient>`, `<use>`, and `<rect rx>`).
 */
export function parseSvgMarkupToVectorRegions(
	svgMarkup: string,
	targetWidth: number,
	targetHeight: number
): TracedVectorRegion[] {
	const scene = importSvgMarkupToVectorScene(svgMarkup, targetWidth, targetHeight)
	return flattenVectorSceneToRegions(scene)
}

/**
 * Traces raster lineart or sketches into clean single-stroke cubic Bézier centerlines using
 * Zhang-Suen morphological thinning -> 8-connected chain tracing -> Schneider cubic fitting.
 */
export function traceCenterlinePaths(
	rgba: Uint8ClampedArray,
	width: number,
	height: number,
	options: VectorTraceOptions = {}
): TracedVectorRegion[] {
	if (width < 2 || height < 2 || rgba.length < width * height * 4) return []
	const threshold = options.threshold ?? 145
	const invert = Boolean(options.invertThreshold)
	const smoothness = Math.max(0, Math.min(1, options.smoothness ?? 0.45))

	// Downsample cleanly to <= 280px max dim for fast deterministic thinning
	const maxDim = 280
	const scaleF = Math.min(1, maxDim / Math.max(width, height))
	const gw = Math.max(4, Math.round(width * scaleF))
	const gh = Math.max(4, Math.round(height * scaleF))
	const sx = width / gw
	const sy = height / gh

	const bin = new Uint8Array(gw * gh)
	let fgPixels = 0
	let inkR = 0
	let inkG = 0
	let inkB = 0

	for (let y = 0; y < gh; y++) {
		const py = Math.min(height - 1, Math.floor((y + 0.5) * sy))
		for (let x = 0; x < gw; x++) {
			const px = Math.min(width - 1, Math.floor((x + 0.5) * sx))
			const o = (py * width + px) * 4
			const a = rgba[o + 3]!
			if (a < 64) continue
			const r = rgba[o]!
			const g = rgba[o + 1]!
			const b = rgba[o + 2]!
			const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
			const isInk = invert ? luma >= threshold : luma <= threshold
			if (isInk) {
				bin[y * gw + x] = 1
				fgPixels++
				inkR += r
				inkG += g
				inkB += b
			}
		}
	}
	if (fgPixels < 4) return []

	// Zhang-Suen 2-subiteration thinning -> 1px skeleton
	const toRemove = new Uint8Array(gw * gh)
	for (let iter = 0; iter < 64; iter++) {
		let changed = false
		for (let step = 0; step < 2; step++) {
			toRemove.fill(0)
			for (let y = 1; y < gh - 1; y++) {
				for (let x = 1; x < gw - 1; x++) {
					const idx = y * gw + x
					if (!bin[idx]) continue
					const p2 = bin[(y - 1) * gw + x]!
					const p3 = bin[(y - 1) * gw + x + 1]!
					const p4 = bin[y * gw + x + 1]!
					const p5 = bin[(y + 1) * gw + x + 1]!
					const p6 = bin[(y + 1) * gw + x]!
					const p7 = bin[(y + 1) * gw + x - 1]!
					const p8 = bin[y * gw + x - 1]!
					const p9 = bin[(y - 1) * gw + x - 1]!
					const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9
					if (B < 2 || B > 6) continue
					const A =
						(p2 === 0 && p3 === 1 ? 1 : 0) +
						(p3 === 0 && p4 === 1 ? 1 : 0) +
						(p4 === 0 && p5 === 1 ? 1 : 0) +
						(p5 === 0 && p6 === 1 ? 1 : 0) +
						(p6 === 0 && p7 === 1 ? 1 : 0) +
						(p7 === 0 && p8 === 1 ? 1 : 0) +
						(p8 === 0 && p9 === 1 ? 1 : 0) +
						(p9 === 0 && p2 === 1 ? 1 : 0)
					if (A !== 1) continue
					const cond =
						step === 0
							? p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0
							: p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0
					if (cond) {
						toRemove[idx] = 1
						changed = true
					}
				}
			}
			for (let i = 0; i < gw * gh; i++) {
				if (toRemove[i]) bin[i] = 0
			}
		}
		if (!changed) break
	}

	// Build 8-neighbor adjacency for skeleton pixels
	const nbrOffsets: ReadonlyArray<[number, number]> = [
		[1, 0],
		[0, 1],
		[-1, 0],
		[0, -1],
		[1, 1],
		[-1, 1],
		[-1, -1],
		[1, -1]
	]
	const getNeighbors = (idx: number): number[] => {
		const x = idx % gw
		const y = Math.floor(idx / gw)
		const out: number[] = []
		for (const [dx, dy] of nbrOffsets) {
			const nx = x + dx
			const ny = y + dy
			if (nx >= 0 && nx < gw && ny >= 0 && ny < gh && bin[ny * gw + nx]) {
				out.push(ny * gw + nx)
			}
		}
		return out
	}

	let skelPixels = 0
	const deg = new Uint8Array(gw * gh)
	const nodes: number[] = []
	for (let i = 0; i < gw * gh; i++) {
		if (!bin[i]) continue
		skelPixels++
		const nbs = getNeighbors(i)
		deg[i] = nbs.length
		if (nbs.length !== 2) nodes.push(i)
	}
	if (skelPixels < 2) return []

	const visitedEdges = new Set<string>()
	const edgeKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`)
	const chains: Array<{ pts: Vec2[]; closed: boolean }> = []

	const traceFrom = (start: number, next: number) => {
		const key0 = edgeKey(start, next)
		if (visitedEdges.has(key0)) return
		const chainIdx: number[] = [start, next]
		visitedEdges.add(key0)
		let prev = start
		let cur = next
		while (deg[cur] === 2) {
			const nbs = getNeighbors(cur)
			const candidate = nbs.find((nb) => nb !== prev && !visitedEdges.has(edgeKey(cur, nb)))
			if (candidate === undefined) break
			visitedEdges.add(edgeKey(cur, candidate))
			chainIdx.push(candidate)
			prev = cur
			cur = candidate
			if (cur === start) break
		}
		const closed = chainIdx.length >= 4 && cur === start
		if (chainIdx.length >= 3) {
			const pts = chainIdx.map((ci) => ({
				x: ((ci % gw) + 0.5) * sx,
				y: (Math.floor(ci / gw) + 0.5) * sy
			}))
			chains.push({ pts, closed })
		}
	}

	// Trace all endpoint/junction-anchored chains first
	for (const s of nodes) {
		for (const nb of getNeighbors(s)) traceFrom(s, nb)
	}
	// Trace remaining closed deg-2 loops (e.g. circles)
	for (let i = 0; i < gw * gh; i++) {
		if (deg[i] !== 2) continue
		for (const nb of getNeighbors(i)) {
			if (!visitedEdges.has(edgeKey(i, nb))) traceFrom(i, nb)
		}
	}

	const maxErr = Math.max(0.9, 0.75 + smoothness * 3.8) * Math.max(sx, sy)
	const subPaths: VectorSubPath[] = []
	for (const ch of chains) {
		const simp = simplifyPolylineRdp(ch.pts, Math.max(0.6, smoothness * 2.2) * Math.max(sx, sy))
		if (simp.length < 2) continue
		const tHat1 = estimateEndTangent(simp, true)
		const tHat2 = estimateEndTangent(simp, false)
		const cubics = fitCubicChain(simp, tHat1, tHat2, maxErr)
		if (cubics.length === 0) continue

		const anchorNodes: VectorAnchorNode[] = []
		for (let i = 0; i <= cubics.length; i++) {
			const prevC = i > 0 ? cubics[i - 1]! : null
			const nextC = i < cubics.length ? cubics[i]! : null
			const p = nextC ? nextC.p0 : prevC!.p3
			anchorNodes.push({
				id: makeId('nd'),
				x: p.x,
				y: p.y,
				inX: prevC ? prevC.p2.x - p.x : 0,
				inY: prevC ? prevC.p2.y - p.y : 0,
				outX: nextC ? nextC.p1.x - p.x : 0,
				outY: nextC ? nextC.p1.y - p.y : 0,
				kind: prevC && nextC ? 'smooth' : 'corner'
			})
		}
		if (ch.closed && anchorNodes.length >= 4) {
			const first = anchorNodes[0]!
			const last = anchorNodes[anchorNodes.length - 1]!
			first.inX = last.inX
			first.inY = last.inY
			anchorNodes.pop()
		}
		subPaths.push({
			id: makeId('clsp'),
			closed: ch.closed && anchorNodes.length >= 3,
			nodes: anchorNodes
		})
	}

	if (subPaths.length === 0) return []
	const estStrokeW =
		options.centerlineStrokeWidth ??
		Math.max(
			1.5,
			Math.min(28, Number(((fgPixels / Math.max(1, skelPixels)) * Math.max(sx, sy)).toFixed(1)))
		)
	const strokeHex =
		options.paletteColors?.[0] && /^#[0-9a-f]{6}$/i.test(options.paletteColors[0])
			? options.paletteColors[0]
			: rgbToHex(inkR / fgPixels, inkG / fgPixels, inkB / fgPixels)

	return [
		{
			color: 'none',
			strokeColor: strokeHex,
			strokeWidth: estStrokeW,
			path: {
				subPaths,
				fillRule: 'nonzero',
				strokeLinecap: 'round',
				strokeLinejoin: 'round'
			},
			area: fgPixels * sx * sy
		}
	]
}

/** Converts traced regions (filled or centerline stroked) into a single editable `VectorScene`. */
export function tracedRegionsToVectorScene(
	regions: ReadonlyArray<TracedVectorRegion>,
	width: number,
	height: number
): VectorScene {
	const children: VectorNode[] = regions.map((r, idx): VectorPathNode => {
		const isFill = r.color !== 'none'
		const hasStroke = Boolean(r.strokeColor && r.strokeColor !== 'none' && (r.strokeWidth ?? 0) > 0)
		return {
			type: 'path',
			id: makeId('trp'),
			name: hasStroke && !isFill ? `Centerline ${idx + 1}` : `Region ${idx + 1}`,
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			transform: IDENTITY_MATRIX,
			path: r.path,
			appearance: {
				fills: isFill
					? [
							{
								id: makeId('vfill'),
								visible: true,
								opacity: r.fillOpacity ?? 1,
								blendMode: 'normal',
								paint: { kind: 'solid', color: r.color }
							}
						]
					: [],
				strokes: hasStroke
					? [
							{
								id: makeId('vstrk'),
								visible: true,
								opacity: 1,
								blendMode: 'normal',
								paint: { kind: 'solid', color: r.strokeColor! },
								width: r.strokeWidth ?? 2,
								align: 'center',
								cap: 'round',
								join: 'round',
								miterLimit: 4
							}
						]
					: []
			}
		}
	})
	return {
		version: 1,
		viewBox: { x: 0, y: 0, width: Math.max(1, width), height: Math.max(1, height) },
		sourceKind: 'trace',
		root: {
			type: 'group',
			id: makeId('trgrp'),
			name: 'Image Trace',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			transform: IDENTITY_MATRIX,
			children
		}
	}
}
