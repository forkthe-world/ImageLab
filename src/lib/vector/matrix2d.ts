// Pure 2D Affine Matrix Math & SVG Transform Parser
// -------------------------------------------------
// Description: Exact 2D affine matrix algebra ([a, b, c, d, tx, ty]), SVG transform="" parsing,
// point/path transformation, and decomposition with zero external dependencies.

import type { VectorAnchorNode, VectorPathSpec, VectorSubPath } from '../types'
import type { Matrix2D } from './vectorTypes'

export const IDENTITY_MATRIX: Matrix2D = [1, 0, 0, 1, 0, 0]

export function isIdentityMatrix(m: Matrix2D, eps = 1e-6): boolean {
	return (
		Math.abs(m[0] - 1) <= eps &&
		Math.abs(m[1]) <= eps &&
		Math.abs(m[2]) <= eps &&
		Math.abs(m[3] - 1) <= eps &&
		Math.abs(m[4]) <= eps &&
		Math.abs(m[5]) <= eps
	)
}

/** Multiplies two 2D affine matrices (parent * child). */
export function multiplyMatrix(m1: Matrix2D, m2: Matrix2D): Matrix2D {
	const [a1, b1, c1, d1, tx1, ty1] = m1
	const [a2, b2, c2, d2, tx2, ty2] = m2
	return [
		a1 * a2 + c1 * b2,
		b1 * a2 + d1 * b2,
		a1 * c2 + c1 * d2,
		b1 * c2 + d1 * d2,
		a1 * tx2 + c1 * ty2 + tx1,
		b1 * tx2 + d1 * ty2 + ty1
	]
}

export function invertMatrix(m: Matrix2D): Matrix2D | null {
	const [a, b, c, d, tx, ty] = m
	const det = a * d - b * c
	if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null
	const invDet = 1 / det
	return [
		d * invDet,
		-b * invDet,
		-c * invDet,
		a * invDet,
		(c * ty - d * tx) * invDet,
		(b * tx - a * ty) * invDet
	]
}

export function translateMatrix(tx: number, ty: number): Matrix2D {
	return [1, 0, 0, 1, tx, ty]
}

export function scaleMatrix(sx: number, sy = sx): Matrix2D {
	return [sx, 0, 0, sy, 0, 0]
}

export function rotateMatrix(angleDeg: number, cx = 0, cy = 0): Matrix2D {
	const rad = (angleDeg * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	if (cx === 0 && cy === 0) return [cos, sin, -sin, cos, 0, 0]
	return multiplyMatrix(
		multiplyMatrix(translateMatrix(cx, cy), [cos, sin, -sin, cos, 0, 0]),
		translateMatrix(-cx, -cy)
	)
}

export function skewXMatrix(angleDeg: number): Matrix2D {
	const t = Math.tan((angleDeg * Math.PI) / 180)
	return [1, 0, t, 1, 0, 0]
}

export function skewYMatrix(angleDeg: number): Matrix2D {
	const t = Math.tan((angleDeg * Math.PI) / 180)
	return [1, t, 0, 1, 0, 0]
}

export function composeMatrix(
	tx: number,
	ty: number,
	sx = 1,
	sy = sx,
	angleDeg = 0
): Matrix2D {
	const t = translateMatrix(tx, ty)
	const rs =
		Math.abs(angleDeg) > 1e-6
			? multiplyMatrix(rotateMatrix(angleDeg), scaleMatrix(sx, sy))
			: scaleMatrix(sx, sy)
	return multiplyMatrix(t, rs)
}

export function applyMatrixToPoint(m: Matrix2D, x: number, y: number): { x: number; y: number } {
	return {
		x: m[0] * x + m[2] * y + m[4],
		y: m[1] * x + m[3] * y + m[5]
	}
}

/** Transforms a relative tangent/handle delta vector without translation. */
export function applyMatrixToVector(m: Matrix2D, dx: number, dy: number): { x: number; y: number } {
	return {
		x: m[0] * dx + m[2] * dy,
		y: m[1] * dx + m[3] * dy
	}
}

/** Returns approximate isotropic linear scale factor of a matrix (for stroke width scaling). */
export function computeMatrixScaleFactor(m: Matrix2D): number {
	const sx = Math.hypot(m[0], m[1])
	const sy = Math.hypot(m[2], m[3])
	return Math.sqrt(Math.max(1e-8, sx * sy))
}

/** Transforms every anchor point and control handle of a `VectorPathSpec` by `m`. */
export function transformVectorPath(spec: VectorPathSpec, m: Matrix2D): VectorPathSpec {
	if (isIdentityMatrix(m)) return spec
	const subPaths: VectorSubPath[] = spec.subPaths.map((sp) => ({
		...sp,
		nodes: sp.nodes.map((n): VectorAnchorNode => {
			const p = applyMatrixToPoint(m, n.x, n.y)
			const inV = applyMatrixToVector(m, n.inX, n.inY)
			const outV = applyMatrixToVector(m, n.outX, n.outY)
			return {
				...n,
				x: p.x,
				y: p.y,
				inX: inV.x,
				inY: inV.y,
				outX: outV.x,
				outY: outV.y
			}
		})
	}))
	return { ...spec, subPaths }
}

/**
 * Parses an SVG `transform="..."` attribute supporting `matrix`, `translate`, `scale`,
 * `rotate(a [cx cy])`, `skewX`, and `skewY` in exact SVG left-to-right composition order.
 */
export function parseSvgTransformAttr(raw?: string | null): Matrix2D {
	if (!raw || !raw.trim()) return IDENTITY_MATRIX
	let cur: Matrix2D = IDENTITY_MATRIX
	const fnRe = /([a-zA-Z]+)\s*\(([^)]*)\)/g
	let match: RegExpExecArray | null
	while ((match = fnRe.exec(raw)) !== null) {
		const name = match[1]!.toLowerCase()
		const nums = (match[2]!.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? [])
			.map(Number)
			.filter(Number.isFinite)
		let next: Matrix2D | null = null
		if (name === 'matrix' && nums.length >= 6) {
			next = [nums[0]!, nums[1]!, nums[2]!, nums[3]!, nums[4]!, nums[5]!]
		} else if (name === 'translate' && nums.length >= 1) {
			next = translateMatrix(nums[0]!, nums[1] ?? 0)
		} else if (name === 'scale' && nums.length >= 1) {
			next = scaleMatrix(nums[0]!, nums[1] ?? nums[0]!)
		} else if (name === 'rotate' && nums.length >= 1) {
			next = rotateMatrix(nums[0]!, nums[1] ?? 0, nums[2] ?? 0)
		} else if (name === 'skewx' && nums.length >= 1) {
			next = skewXMatrix(nums[0]!)
		} else if (name === 'skewy' && nums.length >= 1) {
			next = skewYMatrix(nums[0]!)
		}
		if (next) {
			cur = multiplyMatrix(cur, next)
		}
	}
	return cur
}

export function formatSvgTransformAttr(m: Matrix2D): string {
	if (isIdentityMatrix(m)) return ''
	const fmt = (v: number) => Number(v.toFixed(4)).toString()
	// Emit compact translate() when only translated
	if (
		Math.abs(m[0] - 1) <= 1e-5 &&
		Math.abs(m[1]) <= 1e-5 &&
		Math.abs(m[2]) <= 1e-5 &&
		Math.abs(m[3] - 1) <= 1e-5
	) {
		return `translate(${fmt(m[4])} ${fmt(m[5])})`
	}
	return `matrix(${fmt(m[0])} ${fmt(m[1])} ${fmt(m[2])} ${fmt(m[3])} ${fmt(m[4])} ${fmt(m[5])})`
}

