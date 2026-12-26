// Color Math Utilities (HEX <-> RGB <-> HSB)
// ------------------------------------------
// Description: Pure, zero-dependency color conversions for ImageLab's native Atelier HSB
// color picker, swatches, eyedropper readouts, and mask grayscale ink controls.

export interface RgbColor {
	r: number
	g: number
	b: number
}

export interface HsbColor {
	/** Hue in degrees [0, 360) */
	h: number
	/** Saturation in percent [0, 100] */
	s: number
	/** Brightness / Value in percent [0, 100] */
	b: number
}

function clamp(v: number, min: number, max: number): number {
	if (!Number.isFinite(v)) return min
	return Math.max(min, Math.min(max, v))
}

/**
 * Parses flexible hex strings (`#rgb`, `rgb`, `#rrggbb`, `rrggbb`, with optional whitespace)
 * into normalized lowercase `#rrggbb`, or returns `null` if invalid.
 */
export function parseFlexibleHex(input: string): string | null {
	const raw = input.trim().replace(/^#/, '')
	if (/^[0-9a-fA-F]{3}$/.test(raw)) {
		const r = raw[0]!
		const g = raw[1]!
		const b = raw[2]!
		return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
	}
	if (/^[0-9a-fA-F]{6}$/.test(raw)) {
		return `#${raw.toLowerCase()}`
	}
	return null
}

export function hexToRgb(hex: string): RgbColor {
	const norm = parseFlexibleHex(hex) ?? '#000000'
	return {
		r: parseInt(norm.slice(1, 3), 16),
		g: parseInt(norm.slice(3, 5), 16),
		b: parseInt(norm.slice(5, 7), 16)
	}
}

export function rgbToHex(rgb: RgbColor): string {
	const toHex = (n: number) =>
		Math.round(clamp(n, 0, 255))
			.toString(16)
			.padStart(2, '0')
	return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`
}

export function rgbToHsb(rgb: RgbColor): HsbColor {
	const r = clamp(rgb.r, 0, 255) / 255
	const g = clamp(rgb.g, 0, 255) / 255
	const b = clamp(rgb.b, 0, 255) / 255

	const max = Math.max(r, g, b)
	const min = Math.min(r, g, b)
	const d = max - min

	let h = 0
	if (d > 1e-6) {
		if (max === r) {
			h = 60 * (((g - b) / d) % 6)
		} else if (max === g) {
			h = 60 * ((b - r) / d + 2)
		} else {
			h = 60 * ((r - g) / d + 4)
		}
		if (h < 0) h += 360
	}

	const s = max <= 1e-6 ? 0 : (d / max) * 100
	const v = max * 100

	return {
		h: Math.round(h * 10) / 10,
		s: Math.round(s * 10) / 10,
		b: Math.round(v * 10) / 10
	}
}

export function hsbToRgb(hsb: HsbColor): RgbColor {
	const h = ((hsb.h % 360) + 360) % 360
	const s = clamp(hsb.s, 0, 100) / 100
	const v = clamp(hsb.b, 0, 100) / 100

	const c = v * s
	const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
	const m = v - c

	let r1 = 0
	let g1 = 0
	let b1 = 0
	if (h < 60) {
		r1 = c
		g1 = x
	} else if (h < 120) {
		r1 = x
		g1 = c
	} else if (h < 180) {
		g1 = c
		b1 = x
	} else if (h < 240) {
		g1 = x
		b1 = c
	} else if (h < 300) {
		r1 = x
		b1 = c
	} else {
		r1 = c
		b1 = x
	}

	return {
		r: Math.round((r1 + m) * 255),
		g: Math.round((g1 + m) * 255),
		b: Math.round((b1 + m) * 255)
	}
}

export function hexToHsb(hex: string): HsbColor {
	return rgbToHsb(hexToRgb(hex))
}

export function hsbToHex(hsb: HsbColor): string {
	return rgbToHex(hsbToRgb(hsb))
}

export function getRelativeLuminance(hex: string): number {
	const { r, g, b } = hexToRgb(hex)
	return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

export type ColorHarmonyMode = 'complementary' | 'analogous' | 'triadic' | 'split-complementary'

const HARMONY_OFFSETS: Record<ColorHarmonyMode, readonly number[]> = {
	complementary: [0, 180],
	analogous: [-30, 0, 30],
	triadic: [0, 120, 240],
	'split-complementary': [0, 150, 210]
}

export function computeColorHarmony(hex: string, mode: ColorHarmonyMode): string[] {
	const base = hexToHsb(hex)
	return HARMONY_OFFSETS[mode].map((deg) =>
		hsbToHex({
			h: (base.h + deg + 360) % 360,
			s: base.s,
			b: base.b
		})
	)
}
