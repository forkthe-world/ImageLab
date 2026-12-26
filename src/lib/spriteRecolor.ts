// $0 OKLab Palette-Swap Recolor Engine
// ------------------------------------
// Description: 100% client-side TypeScript port of sprite_creator's recolor.py.
// Rotates OKLab (a, b) chroma on opaque non-outline pixels (L > 0.24), optionally biases
// toward a chosen Style Bible ramp, and snaps cleanly back to the Style Bible palette
// while leaving dark ink outlines and transparent pixels strictly untouched.

import {
	flattenStyleBiblePalette,
	hexToRgb,
	normalizeHex,
	oklabPixelToSrgb,
	quantizeToPalette,
	srgbPixelToOklab
} from './oklabPalette'
import { cloneRgbaBuffer, type RgbaBuffer } from './pixelPipeline'
import type { StyleBible } from './types'

export interface SpriteRecolorOptions {
	/** Hue rotation angle in degrees (-180..+180). */
	hueShiftDeg: number
	/** Optional target ramp colors (e.g. from Style Bible) to bias chroma toward. */
	targetRampColors?: readonly string[]
	/** Optional Style Bible for final OKLab palette snapping. */
	bible?: StyleBible | null
	/** Palette quantization strength (0..1, default 0.85). */
	paletteStrength?: number
	/** Minimum OKLab lightness protected from recoloring (protects dark 1px outlines; default 0.24). */
	outlineLightnessCutoff?: number
	/** Minimum chroma threshold so neutral grays/whites stay neutral unless hue shift is strong (default 0.025). */
	minChroma?: number
}

function medianValue(vals: number[]): number {
	if (vals.length === 0) return 0
	const s = vals.slice().sort((a, b) => a - b)
	const mid = s.length >>> 1
	return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) * 0.5
}

/**
 * Produces an instant $0 OKLab palette-swap variant of a pixel sprite while preserving
 * transparency and dark ink outlines.
 */
export function deriveOklabRecolorVariantRgba(
	src: RgbaBuffer,
	opts: SpriteRecolorOptions
): RgbaBuffer {
	const out = cloneRgbaBuffer(src)
	const rad = (opts.hueShiftDeg * Math.PI) / 180
	const cosA = Math.cos(rad)
	const sinA = Math.sin(rad)
	const outlineCutoff = opts.outlineLightnessCutoff ?? 0.24
	const minChroma = opts.minChroma ?? 0.025

	// Compute target ramp median OKLab (a, b) if a Style Bible ramp was selected
	let targetAb: [number, number] | null = null
	if (opts.targetRampColors && opts.targetRampColors.length > 0) {
		const aVals: number[] = []
		const bVals: number[] = []
		for (const hex of opts.targetRampColors) {
			const norm = normalizeHex(hex)
			if (!norm) continue
			const [r, g, b] = hexToRgb(norm)
			const [, a, bCh] = srgbPixelToOklab(r, g, b)
			aVals.push(a)
			bVals.push(bCh)
		}
		if (aVals.length > 0) {
			targetAb = [medianValue(aVals), medianValue(bVals)]
		}
	}

	const n = out.width * out.height
	const mask = new Uint8Array(n)
	let anyChanged = false

	for (let p = 0; p < n; p++) {
		const off = p * 4
		const alpha = out.data[off + 3]!
		if (alpha < 128) continue
		const r = out.data[off]!
		const g = out.data[off + 1]!
		const b = out.data[off + 2]!
		const [L, a, bCh] = srgbPixelToOklab(r, g, b)

		// Protect dark ink outlines & very low-chroma neutral shadows/whites
		if (L <= outlineCutoff) continue
		const chroma = Math.hypot(a, bCh)
		if (chroma < minChroma && !targetAb) continue

		let nextA = a * cosA - bCh * sinA
		let nextB = a * sinA + bCh * cosA
		if (targetAb && (Math.abs(opts.hueShiftDeg) > 0.5 || targetAb)) {
			// Pull shifted hue gently toward target ramp while preserving hue slider responsiveness
			nextA = nextA * 0.55 + targetAb[0] * 0.45
			nextB = nextB * 0.55 + targetAb[1] * 0.45
		}

		const [nr, ng, nb] = oklabPixelToSrgb(L, nextA, nextB)
		out.data[off] = nr
		out.data[off + 1] = ng
		out.data[off + 2] = nb
		mask[p] = 1
		anyChanged = true
	}

	if (!anyChanged) return out

	const palette = opts.bible ? flattenStyleBiblePalette(opts.bible) : []
	const strength = opts.paletteStrength ?? 0.85
	if (palette.length > 0 && strength > 0) {
		const quantized = quantizeToPalette(out.data, out.width, out.height, palette, strength, 'none')
		for (let p = 0; p < n; p++) {
			if (!mask[p]) continue
			const off = p * 4
			out.data[off] = quantized[off]!
			out.data[off + 1] = quantized[off + 1]!
			out.data[off + 2] = quantized[off + 2]!
		}
	}

	return out
}

