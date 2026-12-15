// Zero-Dependency Cubic Bézier Vectorizer & SVG-to-Path Importer
// --------------------------------------------------------------
// Description: Pure TypeScript Philip Schneider cubic Bézier curve fitting, Marching Squares
// alpha/luminance silhouette tracing, K-Means multi-color Image Trace (2–16 colors), and direct
// SVG markup -> editable VectorPathSpec conversion for Procedural/SVG layers.

import { makeId } from './id'
import { extractMarchingSquaresContours } from './selectionMask'
import type { SelectionPoint, VectorAnchorNode, VectorPathSpec, VectorSubPath } from './types'
import { BEZIER_CIRCLE_KAPPA, createCornerNode } from './vectorPath'

export interface VectorTraceOptions {
	/** Alpha/luminance cutoff 0..255 (default 128). */
	threshold?: number
	/** Invert luminance polarity when tracing opaque images. */
	invertThreshold?: boolean
	/** Curve smoothness 0..1 (higher = fewer anchors, looser fit; default 0.45). */
	smoothness?: number
	/** Turn angle threshold in degrees below which a vertex stays a sharp corner (default 115). */
	cornerAngleDeg?: number
	/** Minimum ring area in source pixels^2 to keep (speckle filter; default 16). */
	minAreaPx?: number
	/** Number of K-Means colors for multicolor trace (2..16; default 6). */
	colorCount?: number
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
	const eps = 1e-4 * segLen
	if (alphaL < eps || alphaR < eps || !Number.isFinite(alphaL) || !Number.isFinite(alphaR)) {
		alphaL = segLen / 3
		alphaR = segLen / 3
	} else {
		// Clamp runaway tangent spikes on noisy pixel edges
		const maxAlpha = segLen * 0.9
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

function fitCubicChain(
	pts: ReadonlyArray<Vec2>,
	tHat1: Vec2,
	tHat2: Vec2,
	maxError: number,
	depth = 0
): CubicSeg[] {
	if (pts.length === 2) {
		const d = dist(pts[0]!, pts[1]!) / 3
		return [
			{
				p0: pts[0]!,
				p1: add(pts[0]!, scale(tHat1, d)),
				p2: add(pts[1]!, scale(tHat2, d)),
				p3: pts[1]!
			}
		]
	}

	const u = chordLengthParams(pts)
	const cubic = generateSchneiderCubic(pts, u, tHat1, tHat2)

	let maxDist = 0
	let splitIdx = Math.floor(pts.length / 2)
	for (let i = 1; i < pts.length - 1; i++) {
		const err = dist(evalCubic(cubic, u[i]!), pts[i]!)
		if (err > maxDist) {
			maxDist = err
			splitIdx = i
		}
	}

	if (maxDist <= maxError || depth >= 10 || pts.length <= 3) {
		return [cubic]
	}

	const leftTan = normalize(sub(pts[splitIdx - 1]!, pts[splitIdx + 1]!))
	const rightTan = scale(leftTan, -1)
	return [
		...fitCubicChain(pts.slice(0, splitIdx + 1), tHat1, leftTan, maxError, depth + 1),
		...fitCubicChain(pts.slice(splitIdx), rightTan, tHat2, maxError, depth + 1)
	]
}

/** Lightly de-staircases grid contours while locking sharp vertices in place. */
function smoothClosedRingPreserveCorners(
	ring: ReadonlyArray<Vec2>,
	cosCornerThresh: number,
	passes: number
): Vec2[] {
	let cur = ring.map((p) => ({ x: p.x, y: p.y }))
	for (let pass = 0; pass < passes; pass++) {
		const n = cur.length
		if (n < 4) break
		const next: Vec2[] = new Array(n)
		for (let i = 0; i < n; i++) {
			const prev = cur[(i - 1 + n) % n]!
			const pt = cur[i]!
			const nxt = cur[(i + 1) % n]!
			const v1 = normalize(sub(pt, prev))
			const v2 = normalize(sub(nxt, pt))
			if (dot(v1, v2) < cosCornerThresh) {
				next[i] = pt
			} else {
				next[i] = {
					x: prev.x * 0.25 + pt.x * 0.5 + nxt.x * 0.25,
					y: prev.y * 0.25 + pt.y * 0.5 + nxt.y * 0.25
				}
			}
		}
		cur = next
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

	// Smooth staircase pixels before RDP + Bezier fit
	const smoothPasses = Math.round(1 + smoothness * 3)
	ring = smoothClosedRingPreserveCorners(ring, cosCorner, smoothPasses)

	// Detect sharp corners in the closed ring
	const n = ring.length
	const cornerIndices: number[] = []
	for (let i = 0; i < n; i++) {
		const prev = ring[(i - 1 + n) % n]!
		const pt = ring[i]!
		const nxt = ring[(i + 1) % n]!
		const v1 = normalize(sub(pt, prev))
		const v2 = normalize(sub(nxt, pt))
		if (dot(v1, v2) < cosCorner) {
			cornerIndices.push(i)
		}
	}

	const rdpEps = 0.35 + smoothness * 1.35
	const fitErr = 0.75 + smoothness * 2.8
	const cubics: Array<{ seg: CubicSeg; startCorner: boolean }> = []

	if (cornerIndices.length === 0) {
		// Smooth closed loop without sharp corners: split into 2 halves so closed Bezier fits cleanly
		const half = Math.floor(n / 2)
		const runA = simplifyPolylineRdp([...ring.slice(0, half + 1)], rdpEps)
		const runB = simplifyPolylineRdp([...ring.slice(half), ring[0]!], rdpEps)
		for (const run of [runA, runB]) {
			if (run.length < 2) continue
			const t1 = normalize(sub(run[1]!, run[0]!))
			const t2 = normalize(sub(run[run.length - 2]!, run[run.length - 1]!))
			const fitted = fitCubicChain(run, t1, t2, fitErr)
			fitted.forEach((seg) => cubics.push({ seg, startCorner: false }))
		}
	} else {
		for (let c = 0; c < cornerIndices.length; c++) {
			const startIdx = cornerIndices[c]!
			const endIdx = cornerIndices[(c + 1) % cornerIndices.length]!
			const runRaw: Vec2[] = []
			let idx = startIdx
			while (true) {
				runRaw.push(ring[idx]!)
				if (idx === endIdx && runRaw.length > 1) break
				idx = (idx + 1) % n
				if (runRaw.length > n + 1) break
			}
			const run = simplifyPolylineRdp(runRaw, rdpEps)
			if (run.length < 2) continue
			if (run.length === 2) {
				cubics.push({
					seg: { p0: run[0]!, p1: run[0]!, p2: run[1]!, p3: run[1]! },
					startCorner: true
				})
			} else {
				const t1 = normalize(sub(run[1]!, run[0]!))
				const t2 = normalize(sub(run[run.length - 2]!, run[run.length - 1]!))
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

	// Detect if buffer uses transparency (cutout / sprite / text)
	let transparentCount = 0
	for (let i = 3; i < rgba.length; i += 4) {
		if (rgba[i]! < 245) transparentCount++
	}
	const useAlpha = transparentCount > totalPx * 0.02

	const mask = new Uint8Array(totalPx)
	let sumR = 0
	let sumG = 0
	let sumB = 0
	let fgCount = 0

	for (let i = 0; i < totalPx; i++) {
		const o = i * 4
		const a = rgba[o + 3]!
		let inside = false
		if (useAlpha) {
			inside = a >= thresh
		} else if (a >= 16) {
			const lum = 0.2126 * rgba[o]! + 0.7152 * rgba[o + 1]! + 0.0722 * rgba[o + 2]!
			inside = options.invertThreshold ? lum >= thresh : lum <= thresh
		}
		if (inside) {
			mask[i] = 255
			sumR += rgba[o]!
			sumG += rgba[o + 1]!
			sumB += rgba[o + 2]!
			fgCount++
		}
	}

	if (fgCount === 0) return null
	const fillColor = rgbToHex(sumR / fgCount, sumG / fgCount, sumB / fgCount)

	const rings = extractMarchingSquaresContours(mask, width, height, 0, 0, 1, 1, 128, 320)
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

	// Downsample to <= 280px max dimension for snappy <80ms client-side K-Means + Marching Squares
	const maxWorkDim = 280
	const scaleDown = Math.min(1, maxWorkDim / Math.max(width, height))
	const gw = Math.max(2, Math.round(width * scaleDown))
	const gh = Math.max(2, Math.round(height * scaleDown))

	const samplesR = new Uint8Array(gw * gh)
	const samplesG = new Uint8Array(gw * gh)
	const samplesB = new Uint8Array(gw * gh)
	const opaqueMask = new Uint8Array(gw * gh)
	const opaqueIndices: number[] = []

	for (let gy = 0; gy < gh; gy++) {
		const sy = Math.min(height - 1, Math.floor((gy + 0.5) / scaleDown))
		for (let gx = 0; gx < gw; gx++) {
			const sx = Math.min(width - 1, Math.floor((gx + 0.5) / scaleDown))
			const o = (sy * width + sx) * 4
			const gi = gy * gw + gx
			samplesR[gi] = rgba[o]!
			samplesG[gi] = rgba[o + 1]!
			samplesB[gi] = rgba[o + 2]!
			if (rgba[o + 3]! >= 48) {
				opaqueMask[gi] = 1
				opaqueIndices.push(gi)
			}
		}
	}

	if (opaqueIndices.length === 0) return []

	// Deterministic farthest-point K-Means++ initialization
	const centroids: Array<[number, number, number]> = []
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

	const numC = centroids.length
	const labels = new Int16Array(gw * gh).fill(-1)

	// Run 8 K-Means refinement iterations
	for (let iter = 0; iter < 8; iter++) {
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

		for (let c = 0; c < numC; c++) {
			if (counts[c]! > 0) {
				centroids[c] = [sumR[c]! / counts[c]!, sumG[c]! / counts[c]!, sumB[c]! / counts[c]!]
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
			0,
			0,
			width / gw,
			height / gh,
			128,
			280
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
	const isCmd = (tok?: string) => Boolean(tok && /^[a-zA-Z]$/.test(tok))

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
			// Consume arc params (rx, ry, xRot, largeArc, sweep, x, y) and connect cleanly
			nextNum()
			nextNum()
			nextNum()
			nextNum()
			nextNum()
			const x = (rel ? curX : 0) + nextNum()
			const y = (rel ? curY : 0) + nextNum()
			curX = x
			curY = y
			curNodes.push(createCornerNode(mapX(x), mapY(y)))
			lastCmd = cmd
			continue
		}

		// Unknown command token: bail safely
		break
	}

	flushSub(false)
	return subPaths
}

function readAttr(tag: string, name: string): string | undefined {
	const re = new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, 'i')
	const m = tag.match(re)
	return m?.[1]?.trim()
}

/**
 * Extracts editable cubic Bézier vector regions directly from SVG markup (`blob-creator`
 * Procedural SVGs, vector icons, etc.) without rasterization loss.
 */
export function parseSvgMarkupToVectorRegions(
	svgMarkup: string,
	targetWidth: number,
	targetHeight: number
): TracedVectorRegion[] {
	// Parse viewBox to map SVG coordinates into layer pixel space
	let ox = 0
	let oy = 0
	let vbW = targetWidth
	let vbH = targetHeight
	const vbMatch = svgMarkup.match(/\bviewBox\s*=\s*["']([^"']+)["']/i)
	if (vbMatch?.[1]) {
		const nums = vbMatch[1]
			.trim()
			.split(/[\s,]+/)
			.map(Number)
		if (nums.length === 4 && nums.every(Number.isFinite) && nums[2]! > 0 && nums[3]! > 0) {
			ox = nums[0]!
			oy = nums[1]!
			vbW = nums[2]!
			vbH = nums[3]!
		}
	}
	const sx = targetWidth / Math.max(1e-4, vbW)
	const sy = targetHeight / Math.max(1e-4, vbH)
	const mapX = (x: number) => (x - ox) * sx
	const mapY = (y: number) => (y - oy) * sy

	const regions: TracedVectorRegion[] = []
	const elemRe = /<(path|rect|circle|ellipse|polygon|polyline)\b[^>]*>/gi
	let match: RegExpExecArray | null

	while ((match = elemRe.exec(svgMarkup)) !== null) {
		const tag = match[0]!
		const kind = match[1]!.toLowerCase()
		const fillRaw = readAttr(tag, 'fill') ?? '#c4681e'
		const strokeRaw = readAttr(tag, 'stroke')
		const strokeW = Number(
			readAttr(tag, 'stroke-width') ?? (strokeRaw && strokeRaw !== 'none' ? 2 : 0)
		)
		const fillOp = Number(readAttr(tag, 'fill-opacity') ?? 1)
		const isFillNone = fillRaw === 'none' || fillRaw === 'transparent' || fillRaw.startsWith('url(')
		const resolvedFill = isFillNone ? '#c4681e' : fillRaw

		let subPaths: VectorSubPath[] = []

		if (kind === 'path') {
			const d = readAttr(tag, 'd')
			if (d) subPaths = parseSvgPathDToSubPaths(d, sx, sy, ox, oy)
		} else if (kind === 'rect') {
			const x = Number(readAttr(tag, 'x') ?? 0)
			const y = Number(readAttr(tag, 'y') ?? 0)
			const w = Number(readAttr(tag, 'width') ?? 0)
			const h = Number(readAttr(tag, 'height') ?? 0)
			if (w > 0 && h > 0) {
				subPaths = [
					{
						id: makeId('sub'),
						closed: true,
						nodes: [
							createCornerNode(mapX(x), mapY(y)),
							createCornerNode(mapX(x + w), mapY(y)),
							createCornerNode(mapX(x + w), mapY(y + h)),
							createCornerNode(mapX(x), mapY(y + h))
						]
					}
				]
			}
		} else if (kind === 'circle' || kind === 'ellipse') {
			const cx = mapX(Number(readAttr(tag, 'cx') ?? 0))
			const cy = mapY(Number(readAttr(tag, 'cy') ?? 0))
			const rx =
				kind === 'circle'
					? Number(readAttr(tag, 'r') ?? 0) * sx
					: Number(readAttr(tag, 'rx') ?? 0) * sx
			const ry =
				kind === 'circle'
					? Number(readAttr(tag, 'r') ?? 0) * sy
					: Number(readAttr(tag, 'ry') ?? 0) * sy
			if (rx > 0 && ry > 0) {
				const kx = rx * BEZIER_CIRCLE_KAPPA
				const ky = ry * BEZIER_CIRCLE_KAPPA
				subPaths = [
					{
						id: makeId('sub'),
						closed: true,
						nodes: [
							{
								id: makeId('pt'),
								x: cx,
								y: cy - ry,
								inX: -kx,
								inY: 0,
								outX: kx,
								outY: 0,
								kind: 'symmetric'
							},
							{
								id: makeId('pt'),
								x: cx + rx,
								y: cy,
								inX: 0,
								inY: -ky,
								outX: 0,
								outY: ky,
								kind: 'symmetric'
							},
							{
								id: makeId('pt'),
								x: cx,
								y: cy + ry,
								inX: kx,
								inY: 0,
								outX: -kx,
								outY: 0,
								kind: 'symmetric'
							},
							{
								id: makeId('pt'),
								x: cx - rx,
								y: cy,
								inX: 0,
								inY: ky,
								outX: 0,
								outY: -ky,
								kind: 'symmetric'
							}
						]
					}
				]
			}
		} else if (kind === 'polygon' || kind === 'polyline') {
			const ptsStr = readAttr(tag, 'points')
			if (ptsStr) {
				const nums = ptsStr
					.trim()
					.split(/[\s,]+/)
					.map(Number)
				const nodes: VectorAnchorNode[] = []
				for (let i = 0; i + 1 < nums.length; i += 2) {
					if (Number.isFinite(nums[i]) && Number.isFinite(nums[i + 1])) {
						nodes.push(createCornerNode(mapX(nums[i]!), mapY(nums[i + 1]!)))
					}
				}
				if (nodes.length >= 2) {
					subPaths = [{ id: makeId('sub'), closed: kind === 'polygon', nodes }]
				}
			}
		}

		if (subPaths.length > 0) {
			const area = subPaths.reduce(
				(acc, sp) => acc + computeRingArea(sp.nodes.map((n) => ({ x: n.x, y: n.y }))),
				0
			)
			regions.push({
				color: resolvedFill,
				fillOpacity: isFillNone
					? 0
					: Math.max(0, Math.min(1, Number.isFinite(fillOp) ? fillOp : 1)),
				strokeColor: strokeRaw && strokeRaw !== 'none' ? strokeRaw : resolvedFill,
				strokeWidth: Number.isFinite(strokeW) ? Math.max(0, strokeW * Math.min(sx, sy)) : 0,
				path: { subPaths, fillRule: 'evenodd', strokeLinecap: 'round', strokeLinejoin: 'round' },
				area
			})
		}
	}

	return regions
}
