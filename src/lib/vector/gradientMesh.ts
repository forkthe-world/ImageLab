// Gradient Midpoints, Bicubic Coons-Patch Gradient Mesh & Freeform Gradients (Phase 4)
// ------------------------------------------------------------------------------------
// Description: Pure-TS zero-dependency engines for:
// 1. Midpoint-biased gradient stops & elliptical radial focal-point gradients (FT-9.4.1.1)
// 2. Bicubic Coons-patch Gradient Mesh creation, line insertion (de Casteljau), vertex/tangent
//    manipulation, and seam-free C1 clipped rendering (FT-9.4.1.2)
// 3. Freeform Gradient points & color lines with Shepard spread interpolation + Bayer dither (FT-9.4.1.3)

import { makeId } from '../id'
import { hexToRgb, oklabPixelToSrgb, rgbToHex, srgbPixelToOklab } from '../oklabPalette'
import type { GradientStop } from '../types'
import { evalCubic, splitCubic, type RectBounds, type Vec2 } from './bezierMath'
import type {
	VectorFreeformGradientPaint,
	VectorFreeformStop,
	VectorGradientMeshSpec,
	VectorMeshVertex
} from './vectorTypes'

function clamp(v: number, lo: number, hi: number): number {
	return Math.max(lo, Math.min(hi, v))
}

function parseHexRgba(hex: string, opacity = 1): [number, number, number, number] {
	const [r, g, b] = hexToRgb(hex || '#c4681e')
	return [r, g, b, clamp(opacity, 0, 1)]
}

function mixHexPerceptual(
	hexA: string,
	opA: number,
	hexB: string,
	opB: number,
	t: number
): {
	color: string
	opacity: number
} {
	const u = clamp(t, 0, 1)
	const [rA, gA, bA] = hexToRgb(hexA)
	const [rB, gB, bB] = hexToRgb(hexB)
	const labA = srgbPixelToOklab(rA, gA, bA)
	const labB = srgbPixelToOklab(rB, gB, bB)
	const [r, g, b] = oklabPixelToSrgb(
		labA[0] + (labB[0] - labA[0]) * u,
		labA[1] + (labB[1] - labA[1]) * u,
		labA[2] + (labB[2] - labA[2]) * u
	)
	return {
		color: rgbToHex(r, g, b),
		opacity: opA + (opB - opA) * u
	}
}

/**
 * Expands `GradientStop[]` honoring optional per-interval `midpoint` bias (`0.05..0.95`)
 * using the exact Adobe/SVG midpoint power curve `t^(ln(0.5)/ln(midpoint))`.
 */
export function expandGradientStopsWithMidpoints(stops: readonly GradientStop[]): GradientStop[] {
	if (stops.length <= 1) return stops.map((s) => ({ ...s }))
	const sorted = [...stops].sort((a, b) => a.offset - b.offset)
	const out: GradientStop[] = []

	for (let i = 0; i < sorted.length; i++) {
		const a = sorted[i]!
		out.push({ offset: clamp(a.offset, 0, 1), color: a.color, opacity: a.opacity })
		if (i === sorted.length - 1) break
		const b = sorted[i + 1]!
		const mid = a.midpoint ?? 0.5
		if (Math.abs(mid - 0.5) <= 0.01 || b.offset - a.offset <= 1e-4) continue

		const m = clamp(mid, 0.05, 0.95)
		const gamma = Math.log(0.5) / Math.log(m)
		const samples = 7
		const opA = a.opacity ?? 1
		const opB = b.opacity ?? 1
		for (let k = 1; k <= samples; k++) {
			const frac = k / (samples + 1)
			const eased = Math.pow(frac, gamma)
			const mixed = mixHexPerceptual(a.color, opA, b.color, opB, eased)
			out.push({
				offset: clamp(a.offset + (b.offset - a.offset) * frac, 0, 1),
				color: mixed.color,
				opacity: mixed.opacity
			})
		}
	}

	return out
}

// ============================================================================
// 2. Bicubic Coons-Patch Gradient Mesh Engine (FT-9.4.1.2)
// ============================================================================

export function createGradientMeshForBounds(
	bounds: RectBounds,
	patchRows = 2,
	patchCols = 2,
	baseColor = '#c4681e'
): VectorGradientMeshSpec {
	const rows = Math.max(2, Math.min(12, Math.round(patchRows) + 1))
	const cols = Math.max(2, Math.min(12, Math.round(patchCols) + 1))
	const w = Math.max(1, bounds.maxX - bounds.minX)
	const h = Math.max(1, bounds.maxY - bounds.minY)
	const stepX = w / (cols - 1)
	const stepY = h / (rows - 1)
	const vertices: VectorMeshVertex[] = []

	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const x = bounds.minX + c * stepX
			const y = bounds.minY + r * stepY
			vertices.push({
				id: makeId('mv'),
				x,
				y,
				color: baseColor,
				opacity: 1,
				tTopX: 0,
				tTopY: r > 0 ? -stepY / 3 : 0,
				tRightX: c < cols - 1 ? stepX / 3 : 0,
				tRightY: 0,
				tBottomX: 0,
				tBottomY: r < rows - 1 ? stepY / 3 : 0,
				tLeftX: c > 0 ? -stepX / 3 : 0,
				tLeftY: 0
			})
		}
	}
	return { rows, cols, vertices }
}

export function getMeshVertex(
	mesh: VectorGradientMeshSpec,
	row: number,
	col: number
): VectorMeshVertex {
	const r = clamp(row, 0, mesh.rows - 1)
	const c = clamp(col, 0, mesh.cols - 1)
	return mesh.vertices[r * mesh.cols + c]!
}

/** Evaluates a point `(x, y)` on a single bicubic Coons patch at `(u, v) ∈ [0..1]²`. */
export function evaluateCoonsPatchPoint(
	v00: VectorMeshVertex,
	v10: VectorMeshVertex,
	v01: VectorMeshVertex,
	v11: VectorMeshVertex,
	u: number,
	v: number
): Vec2 {
	const c0 = evalCubic(
		{ x: v00.x, y: v00.y },
		{ x: v00.x + v00.tRightX, y: v00.y + v00.tRightY },
		{ x: v10.x + v10.tLeftX, y: v10.y + v10.tLeftY },
		{ x: v10.x, y: v10.y },
		u
	)
	const c1 = evalCubic(
		{ x: v01.x, y: v01.y },
		{ x: v01.x + v01.tRightX, y: v01.y + v01.tRightY },
		{ x: v11.x + v11.tLeftX, y: v11.y + v11.tLeftY },
		{ x: v11.x, y: v11.y },
		u
	)
	const d0 = evalCubic(
		{ x: v00.x, y: v00.y },
		{ x: v00.x + v00.tBottomX, y: v00.y + v00.tBottomY },
		{ x: v01.x + v01.tTopX, y: v01.y + v01.tTopY },
		{ x: v01.x, y: v01.y },
		v
	)
	const d1 = evalCubic(
		{ x: v10.x, y: v10.y },
		{ x: v10.x + v10.tBottomX, y: v10.y + v10.tBottomY },
		{ x: v11.x + v11.tTopX, y: v11.y + v11.tTopY },
		{ x: v11.x, y: v11.y },
		v
	)
	const mu = 1 - u
	const mv = 1 - v
	const bilinX = mu * mv * v00.x + u * mv * v10.x + mu * v * v01.x + u * v * v11.x
	const bilinY = mu * mv * v00.y + u * mv * v10.y + mu * v * v01.y + u * v * v11.y
	return {
		x: mv * c0.x + v * c1.x + mu * d0.x + u * d1.x - bilinX,
		y: mv * c0.y + v * c1.y + mu * d0.y + u * d1.y - bilinY
	}
}

/** Smooth C1 Hermite color blend across the 4 corners of a Coons patch (eliminates Mach bands across mesh lines). */
export function evaluateCoonsPatchRgba(
	c00: [number, number, number, number],
	c10: [number, number, number, number],
	c01: [number, number, number, number],
	c11: [number, number, number, number],
	u: number,
	v: number
): [number, number, number, number] {
	const su = u * u * (3 - 2 * u)
	const sv = v * v * (3 - 2 * v)
	const msu = 1 - su
	const msv = 1 - sv
	const w00 = msu * msv
	const w10 = su * msv
	const w01 = msu * sv
	const w11 = su * sv
	return [
		c00[0] * w00 + c10[0] * w10 + c01[0] * w01 + c11[0] * w11,
		c00[1] * w00 + c10[1] * w10 + c01[1] * w01 + c11[1] * w11,
		c00[2] * w00 + c10[2] * w10 + c01[2] * w01 + c11[2] * w11,
		c00[3] * w00 + c10[3] * w10 + c01[3] * w01 + c11[3] * w11
	]
}

/** Projects a local `(lx, ly)` point onto the nearest patch `(patchRow, patchCol, u, v)` of a Gradient Mesh. */
export function projectPointOntoGradientMesh(
	mesh: VectorGradientMeshSpec,
	lx: number,
	ly: number
): { patchRow: number; patchCol: number; u: number; v: number; dist: number } {
	let best = { patchRow: 0, patchCol: 0, u: 0.5, v: 0.5, dist: Infinity }
	const coarse = 8
	for (let pr = 0; pr < mesh.rows - 1; pr++) {
		for (let pc = 0; pc < mesh.cols - 1; pc++) {
			const v00 = getMeshVertex(mesh, pr, pc)
			const v10 = getMeshVertex(mesh, pr, pc + 1)
			const v01 = getMeshVertex(mesh, pr + 1, pc)
			const v11 = getMeshVertex(mesh, pr + 1, pc + 1)
			for (let iy = 0; iy <= coarse; iy++) {
				const v = iy / coarse
				for (let ix = 0; ix <= coarse; ix++) {
					const u = ix / coarse
					const pt = evaluateCoonsPatchPoint(v00, v10, v01, v11, u, v)
					const d = Math.hypot(pt.x - lx, pt.y - ly)
					if (d < best.dist) {
						best = { patchRow: pr, patchCol: pc, u, v, dist: d }
					}
				}
			}
		}
	}
	// Refine (u, v) via coordinate descent
	const v00 = getMeshVertex(mesh, best.patchRow, best.patchCol)
	const v10 = getMeshVertex(mesh, best.patchRow, best.patchCol + 1)
	const v01 = getMeshVertex(mesh, best.patchRow + 1, best.patchCol)
	const v11 = getMeshVertex(mesh, best.patchRow + 1, best.patchCol + 1)
	let step = 0.06
	for (let iter = 0; iter < 6; iter++) {
		for (const [du, dv] of [
			[step, 0],
			[-step, 0],
			[0, step],
			[0, -step]
		]) {
			const cu = clamp(best.u + du, 0.05, 0.95)
			const cv = clamp(best.v + dv, 0.05, 0.95)
			const pt = evaluateCoonsPatchPoint(v00, v10, v01, v11, cu, cv)
			const d = Math.hypot(pt.x - lx, pt.y - ly)
			if (d < best.dist) {
				best = { ...best, u: cu, v: cv, dist: d }
			}
		}
		step *= 0.5
	}
	return best
}

function splitMeshColumn(
	mesh: VectorGradientMeshSpec,
	patchCol: number,
	u: number
): VectorGradientMeshSpec {
	const t = clamp(u, 0.06, 0.94)
	const nextCols = mesh.cols + 1
	const nextVerts: VectorMeshVertex[] = []

	for (let r = 0; r < mesh.rows; r++) {
		for (let c = 0; c < mesh.cols; c++) {
			const cur = { ...getMeshVertex(mesh, r, c) }
			if (c === patchCol) {
				const right = getMeshVertex(mesh, r, c + 1)
				const sp = splitCubic(
					{ x: cur.x, y: cur.y },
					{ x: cur.x + cur.tRightX, y: cur.y + cur.tRightY },
					{ x: right.x + right.tLeftX, y: right.y + right.tLeftY },
					{ x: right.x, y: right.y },
					t
				)
				const mid = sp.left[3]
				const cLeft = parseHexRgba(cur.color, cur.opacity ?? 1)
				const cRight = parseHexRgba(right.color, right.opacity ?? 1)
				const mix = mixHexPerceptual(cur.color, cLeft[3], right.color, cRight[3], t)
				const updatedCur: VectorMeshVertex = {
					...cur,
					tRightX: sp.left[1].x - cur.x,
					tRightY: sp.left[1].y - cur.y
				}
				const inserted: VectorMeshVertex = {
					id: makeId('mv'),
					x: mid.x,
					y: mid.y,
					color: mix.color,
					opacity: mix.opacity,
					tLeftX: sp.left[2].x - mid.x,
					tLeftY: sp.left[2].y - mid.y,
					tRightX: sp.right[1].x - mid.x,
					tRightY: sp.right[1].y - mid.y,
					tTopX: cur.tTopX * (1 - t) + right.tTopX * t,
					tTopY: cur.tTopY * (1 - t) + right.tTopY * t,
					tBottomX: cur.tBottomX * (1 - t) + right.tBottomX * t,
					tBottomY: cur.tBottomY * (1 - t) + right.tBottomY * t
				}
				nextVerts.push(updatedCur, inserted)
			} else if (c === patchCol + 1) {
				const left = getMeshVertex(mesh, r, c - 1)
				const sp = splitCubic(
					{ x: left.x, y: left.y },
					{ x: left.x + left.tRightX, y: left.y + left.tRightY },
					{ x: cur.x + cur.tLeftX, y: cur.y + cur.tLeftY },
					{ x: cur.x, y: cur.y },
					t
				)
				nextVerts.push({
					...cur,
					tLeftX: sp.right[2].x - cur.x,
					tLeftY: sp.right[2].y - cur.y
				})
			} else {
				nextVerts.push(cur)
			}
		}
	}

	return { rows: mesh.rows, cols: nextCols, vertices: nextVerts }
}

function splitMeshRow(
	mesh: VectorGradientMeshSpec,
	patchRow: number,
	v: number
): VectorGradientMeshSpec {
	const t = clamp(v, 0.06, 0.94)
	const nextRows = mesh.rows + 1
	const grid: VectorMeshVertex[][] = []

	for (let r = 0; r < mesh.rows; r++) {
		const rowArr: VectorMeshVertex[] = []
		for (let c = 0; c < mesh.cols; c++) {
			rowArr.push({ ...getMeshVertex(mesh, r, c) })
		}
		grid.push(rowArr)
		if (r === patchRow) {
			const insertedRow: VectorMeshVertex[] = []
			for (let c = 0; c < mesh.cols; c++) {
				const top = rowArr[c]!
				const bot = getMeshVertex(mesh, r + 1, c)
				const sp = splitCubic(
					{ x: top.x, y: top.y },
					{ x: top.x + top.tBottomX, y: top.y + top.tBottomY },
					{ x: bot.x + bot.tTopX, y: bot.y + bot.tTopY },
					{ x: bot.x, y: bot.y },
					t
				)
				const mid = sp.left[3]
				const mix = mixHexPerceptual(top.color, top.opacity ?? 1, bot.color, bot.opacity ?? 1, t)
				top.tBottomX = sp.left[1].x - top.x
				top.tBottomY = sp.left[1].y - top.y
				insertedRow.push({
					id: makeId('mv'),
					x: mid.x,
					y: mid.y,
					color: mix.color,
					opacity: mix.opacity,
					tTopX: sp.left[2].x - mid.x,
					tTopY: sp.left[2].y - mid.y,
					tBottomX: sp.right[1].x - mid.x,
					tBottomY: sp.right[1].y - mid.y,
					tLeftX: top.tLeftX * (1 - t) + bot.tLeftX * t,
					tLeftY: top.tLeftY * (1 - t) + bot.tLeftY * t,
					tRightX: top.tRightX * (1 - t) + bot.tRightX * t,
					tRightY: top.tRightY * (1 - t) + bot.tRightY * t
				})
			}
			grid.push(insertedRow)
		} else if (r === patchRow + 1) {
			for (let c = 0; c < mesh.cols; c++) {
				const top = getMeshVertex(mesh, patchRow, c)
				const cur = rowArr[c]!
				const sp = splitCubic(
					{ x: top.x, y: top.y },
					{ x: top.x + top.tBottomX, y: top.y + top.tBottomY },
					{ x: cur.x + cur.tTopX, y: cur.y + cur.tTopY },
					{ x: cur.x, y: cur.y },
					t
				)
				cur.tTopX = sp.right[2].x - cur.x
				cur.tTopY = sp.right[2].y - cur.y
			}
		}
	}

	return { rows: nextRows, cols: mesh.cols, vertices: grid.flat() }
}

/**
 * Inserts a new intersecting row and column into a Gradient Mesh at local `(lx, ly)`
 * via exact de Casteljau splitting (Illustrator Mesh Tool click behavior).
 * Returns the updated mesh and the newly created intersection vertex ID.
 */
export function insertMeshIntersectionAt(
	mesh: VectorGradientMeshSpec,
	lx: number,
	ly: number
): { mesh: VectorGradientMeshSpec; vertexId: string } {
	if (mesh.rows >= 14 || mesh.cols >= 14) {
		const proj = projectPointOntoGradientMesh(mesh, lx, ly)
		const nearest = getMeshVertex(mesh, proj.patchRow, proj.patchCol)
		return { mesh, vertexId: nearest.id }
	}
	const proj = projectPointOntoGradientMesh(mesh, lx, ly)
	const withCol = splitMeshColumn(mesh, proj.patchCol, proj.u)
	const withBoth = splitMeshRow(withCol, proj.patchRow, proj.v)
	const created = getMeshVertex(withBoth, proj.patchRow + 1, proj.patchCol + 1)
	return { mesh: withBoth, vertexId: created.id }
}

export function moveMeshVertex(
	mesh: VectorGradientMeshSpec,
	vertexId: string,
	nextX: number,
	nextY: number
): VectorGradientMeshSpec {
	return {
		...mesh,
		vertices: mesh.vertices.map((v) => (v.id === vertexId ? { ...v, x: nextX, y: nextY } : v))
	}
}

export type MeshTangentArm = 'top' | 'right' | 'bottom' | 'left'

export function moveMeshVertexTangent(
	mesh: VectorGradientMeshSpec,
	vertexId: string,
	arm: MeshTangentArm,
	tx: number,
	ty: number,
	breakOpposite = false
): VectorGradientMeshSpec {
	return {
		...mesh,
		vertices: mesh.vertices.map((v) => {
			if (v.id !== vertexId) return v
			const next = { ...v }
			if (arm === 'top') {
				next.tTopX = tx
				next.tTopY = ty
				if (!breakOpposite && (next.tBottomX !== 0 || next.tBottomY !== 0)) {
					const len = Math.hypot(next.tBottomX, next.tBottomY)
					const nLen = Math.hypot(tx, ty)
					if (nLen > 1e-4) {
						next.tBottomX = (-tx / nLen) * len
						next.tBottomY = (-ty / nLen) * len
					}
				}
			} else if (arm === 'bottom') {
				next.tBottomX = tx
				next.tBottomY = ty
				if (!breakOpposite && (next.tTopX !== 0 || next.tTopY !== 0)) {
					const len = Math.hypot(next.tTopX, next.tTopY)
					const nLen = Math.hypot(tx, ty)
					if (nLen > 1e-4) {
						next.tTopX = (-tx / nLen) * len
						next.tTopY = (-ty / nLen) * len
					}
				}
			} else if (arm === 'left') {
				next.tLeftX = tx
				next.tLeftY = ty
				if (!breakOpposite && (next.tRightX !== 0 || next.tRightY !== 0)) {
					const len = Math.hypot(next.tRightX, next.tRightY)
					const nLen = Math.hypot(tx, ty)
					if (nLen > 1e-4) {
						next.tRightX = (-tx / nLen) * len
						next.tRightY = (-ty / nLen) * len
					}
				}
			} else {
				next.tRightX = tx
				next.tRightY = ty
				if (!breakOpposite && (next.tLeftX !== 0 || next.tLeftY !== 0)) {
					const len = Math.hypot(next.tLeftX, next.tLeftY)
					const nLen = Math.hypot(tx, ty)
					if (nLen > 1e-4) {
						next.tLeftX = (-tx / nLen) * len
						next.tLeftY = (-ty / nLen) * len
					}
				}
			}
			return next
		})
	}
}

export function setMeshVertexColor(
	mesh: VectorGradientMeshSpec,
	vertexId: string,
	color: string,
	opacity?: number
): VectorGradientMeshSpec {
	return {
		...mesh,
		vertices: mesh.vertices.map((v) =>
			v.id === vertexId ? { ...v, color, ...(opacity !== undefined ? { opacity } : {}) } : v
		)
	}
}

/** Computes exact pixel bounding box spanning all mesh patches (including bent tangents). */
export function computeGradientMeshBounds(mesh: VectorGradientMeshSpec): RectBounds {
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const v of mesh.vertices) {
		minX = Math.min(minX, v.x, v.x + v.tLeftX, v.x + v.tRightX, v.x + v.tTopX, v.x + v.tBottomX)
		maxX = Math.max(maxX, v.x, v.x + v.tLeftX, v.x + v.tRightX, v.x + v.tTopX, v.x + v.tBottomX)
		minY = Math.min(minY, v.y, v.y + v.tLeftY, v.y + v.tRightY, v.y + v.tTopY, v.y + v.tBottomY)
		maxY = Math.max(maxY, v.y, v.y + v.tLeftY, v.y + v.tRightY, v.y + v.tTopY, v.y + v.tBottomY)
	}
	if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 100, maxY: 100 }
	return { minX, minY, maxX, maxY }
}

const meshRasterCache = new WeakMap<
	VectorGradientMeshSpec,
	{ key: string; canvas: HTMLCanvasElement; bounds: RectBounds }
>()

function rasterizeTriangleBarycentric(
	buf: Uint8ClampedArray,
	w: number,
	h: number,
	p0: Vec2,
	c0: [number, number, number, number],
	p1: Vec2,
	c1: [number, number, number, number],
	p2: Vec2,
	c2: [number, number, number, number]
): void {
	const minX = Math.max(0, Math.floor(Math.min(p0.x, p1.x, p2.x)))
	const maxX = Math.min(w - 1, Math.ceil(Math.max(p0.x, p1.x, p2.x)))
	const minY = Math.max(0, Math.floor(Math.min(p0.y, p1.y, p2.y)))
	const maxY = Math.min(h - 1, Math.ceil(Math.max(p0.y, p1.y, p2.y)))
	const denom = (p1.y - p2.y) * (p0.x - p2.x) + (p2.x - p1.x) * (p0.y - p2.y)
	if (Math.abs(denom) < 1e-6) return
	const invD = 1 / denom

	for (let y = minY; y <= maxY; y++) {
		const py = y + 0.5
		const rowOff = y * w
		for (let x = minX; x <= maxX; x++) {
			const px = x + 0.5
			const w0 = ((p1.y - p2.y) * (px - p2.x) + (p2.x - p1.x) * (py - p2.y)) * invD
			const w1 = ((p2.y - p0.y) * (px - p2.x) + (p0.x - p2.x) * (py - p2.y)) * invD
			const w2 = 1 - w0 - w1
			if (w0 < -0.002 || w1 < -0.002 || w2 < -0.002) continue
			const cw0 = Math.max(0, w0)
			const cw1 = Math.max(0, w1)
			const cw2 = Math.max(0, w2)
			const sum = cw0 + cw1 + cw2 || 1
			const a0 = cw0 / sum
			const a1 = cw1 / sum
			const a2 = cw2 / sum
			const idx = (rowOff + x) * 4
			buf[idx] = Math.round(c0[0] * a0 + c1[0] * a1 + c2[0] * a2)
			buf[idx + 1] = Math.round(c0[1] * a0 + c1[1] * a1 + c2[1] * a2)
			buf[idx + 2] = Math.round(c0[2] * a0 + c1[2] * a1 + c2[2] * a2)
			buf[idx + 3] = Math.round((c0[3] * a0 + c1[3] * a1 + c2[3] * a2) * 255)
		}
	}
}

/**
 * Renders a bicubic Coons-patch `VectorGradientMeshSpec` seamlessly clipped to `clipPath`.
 * Uses barycentric micro-tessellation into a cached offscreen buffer drawn smoothly inside
 * the infinite-resolution vector clip path — zero internal seams, C1 smooth shading.
 */
export function renderGradientMeshToCanvas(
	ctx: CanvasRenderingContext2D,
	mesh: VectorGradientMeshSpec,
	clipPath: Path2D,
	fillRule: CanvasFillRule = 'nonzero',
	fallbackBounds?: RectBounds | null
): void {
	if (typeof document === 'undefined' || mesh.rows < 2 || mesh.cols < 2) return
	const mb = computeGradientMeshBounds(mesh)
	const bounds: RectBounds = fallbackBounds
		? {
				minX: Math.min(mb.minX, fallbackBounds.minX) - 2,
				minY: Math.min(mb.minY, fallbackBounds.minY) - 2,
				maxX: Math.max(mb.maxX, fallbackBounds.maxX) + 2,
				maxY: Math.max(mb.maxY, fallbackBounds.maxY) + 2
			}
		: { minX: mb.minX - 2, minY: mb.minY - 2, maxX: mb.maxX + 2, maxY: mb.maxY + 2 }

	const spanW = Math.max(1, bounds.maxX - bounds.minX)
	const spanH = Math.max(1, bounds.maxY - bounds.minY)
	const maxBuf = 320
	const scale = Math.min(1, maxBuf / Math.max(spanW, spanH))
	const bw = Math.max(16, Math.round(spanW * scale))
	const bh = Math.max(16, Math.round(spanH * scale))
	const key = `${bw}x${bh}:${bounds.minX.toFixed(1)},${bounds.minY.toFixed(1)}`

	let cached = meshRasterCache.get(mesh)
	if (!cached || cached.key !== key) {
		const off = document.createElement('canvas')
		off.width = bw
		off.height = bh
		const octx = off.getContext('2d')
		if (!octx) return
		const img = octx.createImageData(bw, bh)
		const buf = img.data
		const sx = bw / spanW
		const sy = bh / spanH
		const sub = 10

		const rgbaGrid = mesh.vertices.map((v) => parseHexRgba(v.color, v.opacity ?? 1))

		for (let pr = 0; pr < mesh.rows - 1; pr++) {
			for (let pc = 0; pc < mesh.cols - 1; pc++) {
				const i00 = pr * mesh.cols + pc
				const i10 = pr * mesh.cols + (pc + 1)
				const i01 = (pr + 1) * mesh.cols + pc
				const i11 = (pr + 1) * mesh.cols + (pc + 1)
				const v00 = mesh.vertices[i00]!
				const v10 = mesh.vertices[i10]!
				const v01 = mesh.vertices[i01]!
				const v11 = mesh.vertices[i11]!
				const c00 = rgbaGrid[i00]!
				const c10 = rgbaGrid[i10]!
				const c01 = rgbaGrid[i01]!
				const c11 = rgbaGrid[i11]!

				const pts: Vec2[][] = []
				const cols: [number, number, number, number][][] = []
				for (let iy = 0; iy <= sub; iy++) {
					const v = iy / sub
					const pRow: Vec2[] = []
					const cRow: [number, number, number, number][] = []
					for (let ix = 0; ix <= sub; ix++) {
						const u = ix / sub
						const p = evaluateCoonsPatchPoint(v00, v10, v01, v11, u, v)
						pRow.push({ x: (p.x - bounds.minX) * sx, y: (p.y - bounds.minY) * sy })
						cRow.push(evaluateCoonsPatchRgba(c00, c10, c01, c11, u, v))
					}
					pts.push(pRow)
					cols.push(cRow)
				}

				for (let iy = 0; iy < sub; iy++) {
					for (let ix = 0; ix < sub; ix++) {
						const a = pts[iy]![ix]!
						const b = pts[iy]![ix + 1]!
						const c = pts[iy + 1]![ix + 1]!
						const d = pts[iy + 1]![ix]!
						const ca = cols[iy]![ix]!
						const cb = cols[iy]![ix + 1]!
						const cc = cols[iy + 1]![ix + 1]!
						const cd = cols[iy + 1]![ix]!
						rasterizeTriangleBarycentric(buf, bw, bh, a, ca, b, cb, c, cc)
						rasterizeTriangleBarycentric(buf, bw, bh, a, ca, c, cc, d, cd)
					}
				}
			}
		}

		octx.putImageData(img, 0, 0)
		cached = { key, canvas: off, bounds }
		meshRasterCache.set(mesh, cached)
	}

	ctx.save()
	ctx.clip(clipPath, fillRule)
	ctx.imageSmoothingEnabled = true
	ctx.imageSmoothingQuality = 'high'
	ctx.drawImage(cached.canvas, bounds.minX, bounds.minY, spanW, spanH)
	ctx.restore()
}

// ============================================================================
// 3. Freeform Gradient Engine (Points & Color Lines) (FT-9.4.1.3)
// ============================================================================

export function createDefaultFreeformGradient(
	primaryColor = '#c4681e',
	accentColor = '#f4efe8'
): VectorFreeformGradientPaint {
	return {
		kind: 'freeform-gradient',
		points: [
			{ id: makeId('ffp'), x: 0.22, y: 0.24, color: primaryColor, opacity: 1, spread: 1.0 },
			{ id: makeId('ffp'), x: 0.78, y: 0.25, color: '#e2a354', opacity: 1, spread: 1.0 },
			{ id: makeId('ffp'), x: 0.26, y: 0.78, color: '#2b4c59', opacity: 1, spread: 1.0 },
			{ id: makeId('ffp'), x: 0.78, y: 0.76, color: accentColor, opacity: 1, spread: 1.0 }
		]
	}
}

interface SampledFreeformNode {
	x: number
	y: number
	spread: number
	r: number
	g: number
	b: number
	a: number
}

function collectFreeformSamples(paint: VectorFreeformGradientPaint): SampledFreeformNode[] {
	const out: SampledFreeformNode[] = []
	for (const pt of paint.points) {
		const [r, g, b, a] = parseHexRgba(pt.color, pt.opacity ?? 1)
		out.push({
			x: pt.x,
			y: pt.y,
			spread: clamp(pt.spread ?? 1, 0.2, 3.0),
			r,
			g,
			b,
			a
		})
	}
	for (const line of paint.lines ?? []) {
		const pts = line.points
		if (pts.length === 0) continue
		if (pts.length === 1) {
			const p = pts[0]!
			const [r, g, b, a] = parseHexRgba(p.color, p.opacity ?? 1)
			out.push({ x: p.x, y: p.y, spread: clamp(p.spread ?? 1, 0.2, 3.0), r, g, b, a })
			continue
		}
		for (let i = 0; i < pts.length - 1; i++) {
			const aPt = pts[i]!
			const bPt = pts[i + 1]!
			const ca = parseHexRgba(aPt.color, aPt.opacity ?? 1)
			const cb = parseHexRgba(bPt.color, bPt.opacity ?? 1)
			const steps = 6
			for (let k = 0; k <= steps; k++) {
				if (i > 0 && k === 0) continue
				const t = k / steps
				out.push({
					x: aPt.x + (bPt.x - aPt.x) * t,
					y: aPt.y + (bPt.y - aPt.y) * t,
					spread: clamp((aPt.spread ?? 1) * (1 - t) + (bPt.spread ?? 1) * t, 0.2, 3.0),
					r: ca[0] + (cb[0] - ca[0]) * t,
					g: ca[1] + (cb[1] - ca[1]) * t,
					b: ca[2] + (cb[2] - ca[2]) * t,
					a: ca[3] + (cb[3] - ca[3]) * t
				})
			}
		}
	}
	return out
}

/** Pure-TS point evaluation of a Freeform Gradient at normalized `(u, v) ∈ [0..1]²` (also unit-tested in Node). */
export function evaluateFreeformGradientAt(
	paint: VectorFreeformGradientPaint,
	u: number,
	v: number
): [number, number, number, number] {
	const samples = collectFreeformSamples(paint)
	if (samples.length === 0) return [196, 104, 30, 1]
	if (samples.length === 1) {
		const s = samples[0]!
		return [s.r, s.g, s.b, s.a]
	}
	let sumW = 0
	let sr = 0
	let sg = 0
	let sb = 0
	let sa = 0
	for (let i = 0; i < samples.length; i++) {
		const s = samples[i]!
		const dx = (u - s.x) / s.spread
		const dy = (v - s.y) / s.spread
		const d2 = dx * dx + dy * dy
		// Smooth Shepard power kernel (p = 2.4 -> soft organic falloff with zero harsh spots)
		const w = 1 / (Math.pow(d2, 1.2) + 0.0008)
		sumW += w
		sr += s.r * w
		sg += s.g * w
		sb += s.b * w
		sa += s.a * w
	}
	const inv = 1 / (sumW || 1)
	return [sr * inv, sg * inv, sb * inv, sa * inv]
}

const freeformRasterCache = new WeakMap<
	VectorFreeformGradientPaint,
	{ key: string; canvas: HTMLCanvasElement }
>()

const BAYER_4X4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]

export function renderFreeformGradientToCanvas(
	ctx: CanvasRenderingContext2D,
	paint: VectorFreeformGradientPaint,
	bounds: RectBounds,
	clipPath: Path2D,
	fillRule: CanvasFillRule = 'nonzero'
): void {
	if (typeof document === 'undefined') return
	const samples = collectFreeformSamples(paint)
	if (samples.length === 0) return

	const bw = Math.max(1, bounds.maxX - bounds.minX)
	const bh = Math.max(1, bounds.maxY - bounds.minY)
	const resMax = 160
	const rw = Math.max(24, Math.round(bw >= bh ? resMax : resMax * (bw / bh)))
	const rh = Math.max(24, Math.round(bh >= bw ? resMax : resMax * (bh / bw)))
	const key = `${rw}x${rh}`

	let cached = freeformRasterCache.get(paint)
	if (!cached || cached.key !== key) {
		const off = document.createElement('canvas')
		off.width = rw
		off.height = rh
		const octx = off.getContext('2d')
		if (!octx) return
		const img = octx.createImageData(rw, rh)
		const buf = img.data
		const n = samples.length

		for (let y = 0; y < rh; y++) {
			const v = (y + 0.5) / rh
			const rowOff = y * rw
			for (let x = 0; x < rw; x++) {
				const u = (x + 0.5) / rw
				let sumW = 0
				let sr = 0
				let sg = 0
				let sb = 0
				let sa = 0
				for (let i = 0; i < n; i++) {
					const s = samples[i]!
					const dx = (u - s.x) / s.spread
					const dy = (v - s.y) / s.spread
					const d2 = dx * dx + dy * dy
					const w = 1 / (Math.pow(d2, 1.2) + 0.0008)
					sumW += w
					sr += s.r * w
					sg += s.g * w
					sb += s.b * w
					sa += s.a * w
				}
				const inv = 1 / (sumW || 1)
				const dith = (BAYER_4X4[(y & 3) * 4 + (x & 3)]! / 16 - 0.5) * 1.1
				const idx = (rowOff + x) * 4
				buf[idx] = clamp(Math.round(sr * inv + dith), 0, 255)
				buf[idx + 1] = clamp(Math.round(sg * inv + dith), 0, 255)
				buf[idx + 2] = clamp(Math.round(sb * inv + dith), 0, 255)
				buf[idx + 3] = clamp(Math.round(sa * inv * 255), 0, 255)
			}
		}
		octx.putImageData(img, 0, 0)
		cached = { key, canvas: off }
		freeformRasterCache.set(paint, cached)
	}

	ctx.save()
	ctx.clip(clipPath, fillRule)
	ctx.imageSmoothingEnabled = true
	ctx.imageSmoothingQuality = 'high'
	ctx.drawImage(cached.canvas, bounds.minX, bounds.minY, bw, bh)
	ctx.restore()
}

/** Convenience helper to add/update/remove a Freeform stop cleanly. */
export function addFreeformStop(
	paint: VectorFreeformGradientPaint,
	u: number,
	v: number,
	color: string,
	spread = 1
): { paint: VectorFreeformGradientPaint; stopId: string } {
	const stopId = makeId('ffp')
	const stop: VectorFreeformStop = {
		id: stopId,
		x: clamp(u, 0, 1),
		y: clamp(v, 0, 1),
		color,
		opacity: 1,
		spread: clamp(spread, 0.25, 3)
	}
	return {
		paint: { ...paint, points: [...paint.points, stop] },
		stopId
	}
}
