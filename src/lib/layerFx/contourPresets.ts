// Layer Styles Contour Curve Presets & 256-Entry LUT Evaluator
// --------------------------------------------------------------
// Description: Built-in Photoshop-equivalent contour curves (Linear, Cone, Ring, Gaussian, etc.)
// with monotonic/corner interpolation into 256-byte LUTs for WebGL2 FX shaders.

export type ContourPresetId =
	| 'linear'
	| 'cone'
	| 'cone-inverted'
	| 'cove-deep'
	| 'cove-shallow'
	| 'gaussian'
	| 'half-round'
	| 'ring'
	| 'ring-double'
	| 'rolling-slope'
	| 'rounded-steps'
	| 'sawtooth'
	| 'custom'

export interface ContourPoint {
	x: number
	y: number
	corner?: boolean
}

export interface ContourSpec {
	presetId: ContourPresetId
	points: ContourPoint[]
	antiAliased?: boolean
	invert?: boolean
}

export const CONTOUR_PRESETS: Array<{
	id: Exclude<ContourPresetId, 'custom'>
	label: string
	points: ContourPoint[]
}> = [
	{
		id: 'linear',
		label: 'Linear',
		points: [
			{ x: 0, y: 0, corner: true },
			{ x: 1, y: 1, corner: true }
		]
	},
	{
		id: 'cone',
		label: 'Cone',
		points: [
			{ x: 0, y: 0, corner: true },
			{ x: 0.5, y: 1, corner: true },
			{ x: 1, y: 0, corner: true }
		]
	},
	{
		id: 'cone-inverted',
		label: 'Cone Inv',
		points: [
			{ x: 0, y: 1, corner: true },
			{ x: 0.5, y: 0, corner: true },
			{ x: 1, y: 1, corner: true }
		]
	},
	{
		id: 'cove-deep',
		label: 'Cove Deep',
		points: [
			{ x: 0, y: 0 },
			{ x: 0.28, y: 0.12 },
			{ x: 0.72, y: 0.88 },
			{ x: 1, y: 1 }
		]
	},
	{
		id: 'cove-shallow',
		label: 'Cove Soft',
		points: [
			{ x: 0, y: 0 },
			{ x: 0.35, y: 0.2 },
			{ x: 1, y: 1 }
		]
	},
	{
		id: 'gaussian',
		label: 'Gaussian',
		points: [
			{ x: 0, y: 0 },
			{ x: 0.25, y: 0.16 },
			{ x: 0.5, y: 0.5 },
			{ x: 0.75, y: 0.84 },
			{ x: 1, y: 1 }
		]
	},
	{
		id: 'half-round',
		label: 'Half Round',
		points: [
			{ x: 0, y: 0 },
			{ x: 0.14, y: 0.5 },
			{ x: 0.45, y: 0.88 },
			{ x: 1, y: 1 }
		]
	},
	{
		id: 'ring',
		label: 'Ring',
		points: [
			{ x: 0, y: 0 },
			{ x: 0.25, y: 1 },
			{ x: 0.5, y: 0 },
			{ x: 0.75, y: 1 },
			{ x: 1, y: 0 }
		]
	},
	{
		id: 'ring-double',
		label: 'Ring 2×',
		points: [
			{ x: 0, y: 0 },
			{ x: 0.17, y: 1 },
			{ x: 0.34, y: 0 },
			{ x: 0.5, y: 1 },
			{ x: 0.67, y: 0 },
			{ x: 0.84, y: 1 },
			{ x: 1, y: 0 }
		]
	},
	{
		id: 'rolling-slope',
		label: 'Rolling',
		points: [
			{ x: 0, y: 0 },
			{ x: 0.28, y: 0.78 },
			{ x: 0.62, y: 0.35 },
			{ x: 1, y: 1 }
		]
	},
	{
		id: 'rounded-steps',
		label: 'Steps',
		points: [
			{ x: 0, y: 0 },
			{ x: 0.22, y: 0.33 },
			{ x: 0.44, y: 0.35 },
			{ x: 0.66, y: 0.68 },
			{ x: 0.88, y: 0.7 },
			{ x: 1, y: 1 }
		]
	},
	{
		id: 'sawtooth',
		label: 'Sawtooth',
		points: [
			{ x: 0, y: 0, corner: true },
			{ x: 0.33, y: 1, corner: true },
			{ x: 0.34, y: 0, corner: true },
			{ x: 0.66, y: 1, corner: true },
			{ x: 0.67, y: 0, corner: true },
			{ x: 1, y: 1, corner: true }
		]
	}
]

export function createContourSpec(
	presetId: Exclude<ContourPresetId, 'custom'> = 'linear'
): ContourSpec {
	const found = CONTOUR_PRESETS.find((p) => p.id === presetId) ?? CONTOUR_PRESETS[0]!
	return {
		presetId: found.id,
		points: found.points.map((pt) => ({ ...pt })),
		antiAliased: true,
		invert: false
	}
}

export function computeContourKey(spec?: ContourSpec): string {
	if (!spec) return 'linear:0'
	const pts = spec.points
		.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.corner ? 1 : 0}`)
		.join('|')
	return `${spec.presetId}:${spec.invert ? 1 : 0}:${pts}`
}

/** Evaluates a contour curve into a 256-entry `[0..255]` LUT with smooth Catmull-Rom or corner linear segments. */
export function evaluateContourLut256(spec?: ContourSpec): Uint8Array {
	const out = new Uint8Array(256)
	const invert = Boolean(spec?.invert)
	const rawPts = spec?.points?.length
		? spec.points
		: [
				{ x: 0, y: 0, corner: true },
				{ x: 1, y: 1, corner: true }
			]
	const pts = [...rawPts]
		.map((p) => ({
			x: Math.max(0, Math.min(1, p.x)),
			y: Math.max(0, Math.min(1, p.y)),
			corner: Boolean(p.corner)
		}))
		.sort((a, b) => a.x - b.x)

	const evalAt = (t: number): number => {
		if (t <= pts[0]!.x) return pts[0]!.y
		const last = pts[pts.length - 1]!
		if (t >= last.x) return last.y
		let seg = 0
		for (let i = 0; i < pts.length - 1; i++) {
			if (t >= pts[i]!.x && t <= pts[i + 1]!.x) {
				seg = i
				break
			}
		}
		const p1 = pts[seg]!
		const p2 = pts[seg + 1]!
		const dx = p2.x - p1.x
		if (dx < 1e-5) return p2.y
		const u = (t - p1.x) / dx
		if (p1.corner || p2.corner || pts.length < 3) {
			return p1.y + (p2.y - p1.y) * u
		}
		// Smooth cubic Hermite tangents clamped so curves never violently overshoot
		const p0 = pts[Math.max(0, seg - 1)]!
		const p3 = pts[Math.min(pts.length - 1, seg + 2)]!
		const m1 = ((p2.y - p0.y) / Math.max(1e-4, p2.x - p0.x)) * dx * 0.65
		const m2 = ((p3.y - p1.y) / Math.max(1e-4, p3.x - p1.x)) * dx * 0.65
		const u2 = u * u
		const u3 = u2 * u
		const h00 = 2 * u3 - 3 * u2 + 1
		const h10 = u3 - 2 * u2 + u
		const h01 = -2 * u3 + 3 * u2
		const h11 = u3 - u2
		return Math.max(0, Math.min(1, h00 * p1.y + h10 * m1 + h01 * p2.y + h11 * m2))
	}

	for (let i = 0; i < 256; i++) {
		const x = i / 255
		const y = evalAt(x)
		const finalY = invert ? 1 - y : y
		out[i] = Math.max(0, Math.min(255, Math.round(finalY * 255)))
	}
	return out
}
