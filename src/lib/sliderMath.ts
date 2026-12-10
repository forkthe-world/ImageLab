// Studio Slider Math & Parsing Helpers
// ------------------------------------
// Description: Pure clamping, readout formatting, and numeric parsing for StudioSlider.

export function clampSliderValue(val: number, min: number, max: number, step?: number): number {
	const clamped = Math.min(max, Math.max(min, val))
	if (!step || step <= 0) return clamped
	const precision = Math.max(0, (step.toString().split('.')[1] ?? '').length)
	const snapped = Math.round((clamped - min) / step) * step + min
	return Number(Math.min(max, Math.max(min, snapped)).toFixed(precision))
}

export function formatSliderReadout(
	value: number,
	options: {
		displayScale?: number
		decimals?: number
		unit?: string
		displayOverride?: string
	} = {}
): string {
	if (options.displayOverride !== undefined) return options.displayOverride
	const scale = options.displayScale ?? 1
	const decimals = options.decimals ?? (scale === 100 ? 0 : 2)
	const scaled = value * scale
	const numStr = decimals === 0 ? String(Math.round(scaled)) : scaled.toFixed(decimals)
	return `${numStr}${options.unit ?? ''}`
}

export function parseSliderInput(
	raw: string,
	options: {
		min: number
		max: number
		step?: number
		displayScale?: number
	}
): number | null {
	const cleaned = raw
		.trim()
		.replace(/,/g, '.')
		.replace(/(px|%|°)$/i, '')
		.trim()
	if (!cleaned) return null
	const parsed = Number(cleaned)
	if (!Number.isFinite(parsed)) return null
	const scale = options.displayScale ?? 1
	const unscaled = scale !== 0 ? parsed / scale : parsed
	return clampSliderValue(unscaled, options.min, options.max, options.step)
}

