// Normal Map Orientation & Decoding Helpers
// -----------------------------------------
// Description: Shared DOM-free normal math matching LAYER_FRAG for layer transforms and pixel inspection.

export function smoothstep(edge0: number, edge1: number, x: number): number {
	const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
	return t * t * (3 - 2 * t)
}

/**
 * Column-major 2x2 matrix transforming layer-local (nx, ny) into artboard screen-space (nx', ny').
 * Matches forward affine transform: scale(signX, signY) -> rotate(rotationDeg).
 */
export function computeNormalRotMat2(
	scaleX: number,
	scaleY: number,
	rotationDeg: number
): Float32Array {
	const signX = scaleX < 0 ? -1 : 1
	const signY = scaleY < 0 ? -1 : 1
	const rad = (rotationDeg * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	return new Float32Array([cos * signX, sin * signX, -sin * signY, cos * signY])
}

export function transformNormalXY(nx: number, ny: number, mat: Float32Array): [number, number] {
	return [mat[0] * nx + mat[2] * ny, mat[1] * nx + mat[3] * ny]
}

export interface DecodedNormal {
	nx: number
	ny: number
	nz: number
	rawLen: number
	validity: number
}

export function decodeNormalSample(
	r255: number,
	g255: number,
	b255: number,
	a255: number,
	opts: {
		flipX?: boolean
		flipY?: boolean
		strength?: number
		rotMat?: Float32Array
	} = {}
): DecodedNormal {
	const rawX = (r255 / 255) * 2 - 1
	const rawY = (g255 / 255) * 2 - 1
	const rawZ = (b255 / 255) * 2 - 1
	const a = a255 / 255
	const rawLen = Math.hypot(rawX, rawY, rawZ)

	const alphaValid = smoothstep(0.25, 0.96, a)
	const lenValid = smoothstep(0.15, 0.55, rawLen)
	const zValid = smoothstep(-0.2, 0.12, rawZ)
	const validity = alphaValid * lenValid * zValid

	const sxRaw = rawLen > 0.001 ? rawX / rawLen : 0
	const syRaw = rawLen > 0.001 ? rawY / rawLen : 0
	const szRaw = rawLen > 0.001 ? rawZ / rawLen : 1

	const strength = opts.strength ?? 1
	const lx = sxRaw * (opts.flipX ? -1 : 1) * strength
	const ly = -syRaw * (opts.flipY ? -1 : 1) * strength
	const lz = Math.max(0.08, szRaw)
	const lLen = Math.hypot(lx, ly, lz) || 1
	let nx = lx / lLen
	let ny = ly / lLen
	let nz = lz / lLen

	// Blend invalid/fringe normals smoothly toward neutral camera-facing +Z
	nx *= validity
	ny *= validity
	nz = 1 * (1 - validity) + nz * validity
	const bLen = Math.hypot(nx, ny, nz) || 1
	nx /= bLen
	ny /= bLen
	nz /= bLen

	if (opts.rotMat) {
		const [rx, ry] = transformNormalXY(nx, ny, opts.rotMat)
		nx = rx
		ny = ry
		const rLen = Math.hypot(nx, ny, nz) || 1
		nx /= rLen
		ny /= rLen
		nz /= rLen
	}

	return { nx: nx || 0, ny: ny || 0, nz: nz || 0, rawLen, validity }
}
