// Pure 3D Impasto Heightmap -> Normal & RNM Math
// ------------------------------------------------
// Description: Node-testable Scharr gradient height-to-normal generator, cavity AO
// estimator, and Reoriented Normal Mapping (RNM) blender matching IMPASTO_NORMAL_COMBINE_FRAG.

export type Vec3 = [number, number, number]

function normalize3(v: Vec3): Vec3 {
	const len = Math.hypot(v[0], v[1], v[2])
	if (len <= 1e-6) return [0, 0, 1]
	return [v[0] / len, v[1] / len, v[2] / len]
}

/**
 * Reoriented Normal Mapping (RNM) blend preserving both base surface slope and
 * fine impasto bristle ridge detail without washing out Z-orientation.
 */
export function blendNormalsRnm(baseN: Vec3, detailN: Vec3): Vec3 {
	const t: Vec3 = [baseN[0], baseN[1], baseN[2] + 1]
	const u: Vec3 = [-detailN[0], -detailN[1], detailN[2]]
	const d = t[0] * u[0] + t[1] * u[1] + t[2] * u[2]
	return normalize3([t[0] * d - u[0] * t[2], t[1] * d - u[1] * t[2], t[2] * d - u[2] * t[2]])
}

/**
 * Converts a single-channel Impasto Height RGBA buffer into a tangent-space normal
 * map (RGB) + cavity ambient occlusion (A), optionally RNM-blended onto an existing normal map.
 */
export function computeImpastoNormalBuffer(
	heightRgba: Uint8ClampedArray,
	width: number,
	height: number,
	strength = 4.2,
	baseNormalRgba?: Uint8ClampedArray
): Uint8ClampedArray {
	const out = new Uint8ClampedArray(width * height * 4)
	const sampleH = (x: number, y: number): number => {
		const cx = Math.max(0, Math.min(width - 1, x))
		const cy = Math.max(0, Math.min(height - 1, y))
		return heightRgba[(cy * width + cx) * 4]! / 255
	}

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const hTL = sampleH(x - 1, y - 1)
			const hT = sampleH(x, y - 1)
			const hTR = sampleH(x + 1, y - 1)
			const hL = sampleH(x - 1, y)
			const hC = sampleH(x, y)
			const hR = sampleH(x + 1, y)
			const hBL = sampleH(x - 1, y + 1)
			const hB = sampleH(x, y + 1)
			const hBR = sampleH(x + 1, y + 1)

			const dx = hTR + 2 * hR + hBR - (hTL + 2 * hL + hBL)
			const dy = hBL + 2 * hB + hBR - (hTL + 2 * hT + hTR)
			const impN = normalize3([-dx * strength, -dy * strength, 1])

			const avg = (hTL + hT + hTR + hL + hR + hBL + hB + hBR) * 0.125
			const ao = Math.max(0.55, Math.min(1, 1 - Math.max(0, avg - hC) * 1.4))

			let finalN = impN
			const off = (y * width + x) * 4
			if (baseNormalRgba && baseNormalRgba[off + 3]! > 12) {
				const baseN = normalize3([
					(baseNormalRgba[off]! / 255) * 2 - 1,
					(baseNormalRgba[off + 1]! / 255) * 2 - 1,
					(baseNormalRgba[off + 2]! / 255) * 2 - 1
				])
				finalN = blendNormalsRnm(baseN, impN)
			}

			out[off] = Math.max(0, Math.min(255, Math.round((finalN[0] * 0.5 + 0.5) * 255)))
			out[off + 1] = Math.max(0, Math.min(255, Math.round((finalN[1] * 0.5 + 0.5) * 255)))
			out[off + 2] = Math.max(0, Math.min(255, Math.round((finalN[2] * 0.5 + 0.5) * 255)))
			out[off + 3] = Math.max(0, Math.min(255, Math.round(ao * 255)))
		}
	}

	return out
}

