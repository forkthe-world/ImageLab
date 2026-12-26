// Pure Blend If Evaluator & Uniform Packer (Gray + R/G/B Split Ranges)
// -----------------------------------------------------------------------
// Description: Exact Photoshop Blend If math (This Layer / Underlying Layer) with
// hard cutoffs or Alt-split linear feather ramps across composite Gray and RGB channels.

import {
	DEFAULT_BLEND_IF_RANGE,
	isDefaultBlendIfRange,
	type BlendIfRange,
	type LayerBlendOptions
} from './fxSchema'

function rampLow(v: number, lo: number, loFeather: number): number {
	if (loFeather <= lo) return v >= lo ? 1 : 0
	if (v <= lo) return 0
	if (v >= loFeather) return 1
	return (v - lo) / Math.max(1e-4, loFeather - lo)
}

function rampHigh(v: number, hiFeather: number, hi: number): number {
	if (hi <= hiFeather) return v <= hi ? 1 : 0
	if (v >= hi) return 0
	if (v <= hiFeather) return 1
	return (hi - v) / Math.max(1e-4, hi - hiFeather)
}

/** Evaluates one channel's Blend If multiplier (`0..1`) given source & underlying values (`0..255`). */
export function evaluateBlendIfChannel(
	src255: number,
	dst255: number,
	range: BlendIfRange
): number {
	const s =
		rampLow(src255, range.srcMin, range.srcMinFeather) *
		rampHigh(src255, range.srcMaxFeather, range.srcMax)
	const d =
		rampLow(dst255, range.dstMin, range.dstMinFeather) *
		rampHigh(dst255, range.dstMaxFeather, range.dstMax)
	return Math.max(0, Math.min(1, s * d))
}

/** Evaluates combined Gray + R/G/B Blend If visibility (`0..1`) for normalized sRGB `[0..1]` pixels. */
export function evaluateBlendIfAlpha(
	srcRgb: [number, number, number],
	dstRgb: [number, number, number],
	blendIf?: LayerBlendOptions['blendIf']
): number {
	if (!blendIf) return 1
	const srcG = (srcRgb[0] * 0.2126 + srcRgb[1] * 0.7152 + srcRgb[2] * 0.0722) * 255
	const dstG = (dstRgb[0] * 0.2126 + dstRgb[1] * 0.7152 + dstRgb[2] * 0.0722) * 255
	let w = evaluateBlendIfChannel(srcG, dstG, blendIf.gray)
	if (blendIf.red && !isDefaultBlendIfRange(blendIf.red)) {
		w *= evaluateBlendIfChannel(srcRgb[0] * 255, dstRgb[0] * 255, blendIf.red)
	}
	if (blendIf.green && !isDefaultBlendIfRange(blendIf.green)) {
		w *= evaluateBlendIfChannel(srcRgb[1] * 255, dstRgb[1] * 255, blendIf.green)
	}
	if (blendIf.blue && !isDefaultBlendIfRange(blendIf.blue)) {
		w *= evaluateBlendIfChannel(srcRgb[2] * 255, dstRgb[2] * 255, blendIf.blue)
	}
	return Math.max(0, Math.min(1, w))
}

export function normalizeBlendIfRange(raw?: Partial<BlendIfRange>): BlendIfRange {
	const r = { ...DEFAULT_BLEND_IF_RANGE, ...(raw ?? {}) }
	const c = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
	const srcMin = c(r.srcMin)
	const srcMinFeather = Math.max(srcMin, c(r.srcMinFeather))
	const srcMax = c(r.srcMax)
	const srcMaxFeather = Math.min(srcMax, c(r.srcMaxFeather))
	const dstMin = c(r.dstMin)
	const dstMinFeather = Math.max(dstMin, c(r.dstMinFeather))
	const dstMax = c(r.dstMax)
	const dstMaxFeather = Math.min(dstMax, c(r.dstMaxFeather))
	return {
		srcMin,
		srcMinFeather: Math.min(srcMaxFeather, srcMinFeather),
		srcMaxFeather,
		srcMax,
		dstMin,
		dstMinFeather: Math.min(dstMaxFeather, dstMinFeather),
		dstMaxFeather,
		dstMax
	}
}

export function packBlendIfRangeVec4(range?: BlendIfRange): {
	src: [number, number, number, number]
	dst: [number, number, number, number]
} {
	const r = range ? normalizeBlendIfRange(range) : DEFAULT_BLEND_IF_RANGE
	return {
		src: [r.srcMin / 255, r.srcMinFeather / 255, r.srcMaxFeather / 255, r.srcMax / 255],
		dst: [r.dstMin / 255, r.dstMinFeather / 255, r.dstMaxFeather / 255, r.dstMax / 255]
	}
}

export function hasNonDefaultBlendIf(blendIf?: LayerBlendOptions['blendIf']): boolean {
	if (!blendIf) return false
	return (
		!isDefaultBlendIfRange(blendIf.gray) ||
		!isDefaultBlendIfRange(blendIf.red) ||
		!isDefaultBlendIfRange(blendIf.green) ||
		!isDefaultBlendIfRange(blendIf.blue)
	)
}
