// Unified Coherent Layer Naming System
// ------------------------------------
// Description: Consistent "<Noun> <N>" sequential naming, non-chaining Copy numbering
// ("Name Copy" -> "Name Copy 2"), clean suffix replacement on type conversion, clean text
// titles, and extension-stripped import names across the entire ImageLab studio.

import type { Layer } from './types'

type NamedItem = Pick<Layer, 'name'>

function escapeRegExp(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Produces the next sequential name for a base noun (`"Layer 1"`, `"Path 1"`, `"Rectangle 2"`).
 * Always starts at `1` and takes `max(existing) + 1` so deleting earlier layers never collides.
 */
export function nextNumberedLayerName(
	existing: ReadonlyArray<NamedItem>,
	baseName: string
): string {
	const base = baseName.trim() || 'Layer'
	const re = new RegExp(`^${escapeRegExp(base)}(?:\\s+(\\d+))?$`, 'i')
	let maxNum = 0
	for (const item of existing) {
		const m = re.exec(item.name.trim())
		if (!m) continue
		const n = m[1] ? Number.parseInt(m[1], 10) : 1
		if (Number.isFinite(n) && n > maxNum) maxNum = n
	}
	return `${base} ${maxNum + 1}`
}

/**
 * Produces a clean duplicate name without ever chaining `"Copy Copy"`:
 * `"Mug"` -> `"Mug Copy"` -> `"Mug Copy 2"` -> `"Mug Copy 3"`.
 */
export function nextCopyLayerName(sourceName: string, existing: ReadonlyArray<NamedItem>): string {
	const root = sourceName.trim().replace(/\s+Copy(?:\s+\d+)?$/i, '') || 'Layer'
	const copyBase = `${root} Copy`
	const re = new RegExp(`^${escapeRegExp(copyBase)}(?:\\s+(\\d+))?$`, 'i')
	let maxNum = 0
	let hasBareCopy = false
	for (const item of existing) {
		const m = re.exec(item.name.trim())
		if (!m) continue
		if (!m[1]) {
			hasBareCopy = true
			maxNum = Math.max(maxNum, 1)
		} else {
			const n = Number.parseInt(m[1], 10)
			if (Number.isFinite(n) && n > maxNum) maxNum = n
		}
	}
	if (!hasBareCopy && maxNum === 0) return copyBase
	return `${copyBase} ${maxNum + 1}`
}

const DERIVED_SUFFIX_RE =
	/(?:\s+·\s+(?:Vector|AI Vector|Outlines|Paths?|Pixel Art|Pattern|Raster|Adjustment|Cutout|Selection|AI Edit|AI Upscale(?:\s+\w+)?|Upscale(?:\s+\w+)?|Clean Plate|Expand|De-Light|Seg|Color|Idle(?:\s+\w+)?)(?:\s+\d+)?|\s+\((?:Vector|AI Vector|Outlines|Path|Pixel Art|Pattern|Converted)\))+$/i

/** Strips previous conversion/derived suffixes so repeated conversions never pile up. */
export function stripDerivedLayerSuffix(name: string): string {
	return name.trim().replace(DERIVED_SUFFIX_RE, '').trim() || 'Layer'
}

/**
 * Builds a clean derived layer name (`"Path 1 · Vector"`, `"Mug · Pixel Art"`, `"Mug · Adjustment"`),
 * replacing any prior derived suffix and auto-incrementing only if the exact name already exists.
 */
export function nextDerivedLayerName(
	sourceName: string,
	suffix: string,
	existing?: ReadonlyArray<NamedItem>
): string {
	const root = stripDerivedLayerSuffix(sourceName)
	const cleanSuffix = suffix.trim()
	const base = cleanSuffix ? `${root} · ${cleanSuffix}` : root
	if (!existing || existing.length === 0) return base

	const lowerSet = new Set(existing.map((it) => it.name.trim().toLowerCase()))
	if (!lowerSet.has(base.toLowerCase())) return base

	const re = new RegExp(`^${escapeRegExp(base)}(?:\\s+(\\d+))?$`, 'i')
	let maxNum = 1
	for (const item of existing) {
		const m = re.exec(item.name.trim())
		if (!m) continue
		const n = m[1] ? Number.parseInt(m[1], 10) : 1
		if (Number.isFinite(n) && n > maxNum) maxNum = n
	}
	return `${base} ${maxNum + 1}`
}

/** Formats a live text layer's display name directly from its content (no redundant "Text:" prefix). */
export function formatTextLayerName(text: string, existing?: ReadonlyArray<NamedItem>): string {
	const firstLine = text
		.replace(/\r/g, '\n')
		.split('\n')
		.map((s) => s.trim())
		.find((s) => s.length > 0)
	if (firstLine) {
		return firstLine.length > 24 ? `${firstLine.slice(0, 23).trimEnd()}…` : firstLine
	}
	return existing ? nextNumberedLayerName(existing, 'Text') : 'Text 1'
}

/**
 * Cleans an imported filename into a crisp layer name (strips common image extensions,
 * maps generic clipboard names like `image.png` to sequential `Image 1`, and deduplicates
 * repeated imports cleanly as `photo` -> `photo 2`).
 */
export function cleanFileLayerName(fileName: string, existing?: ReadonlyArray<NamedItem>): string {
	const stripped = fileName
		.trim()
		.replace(/\.(png|jpe?g|webp|avif|gif|bmp|svg|tiff?|psd)$/i, '')
		.trim()
	if (!stripped || /^image$/i.test(stripped) || /^pasted image$/i.test(stripped)) {
		return existing ? nextNumberedLayerName(existing, 'Image') : 'Image 1'
	}
	if (/^pasted svg$/i.test(stripped)) {
		return existing ? nextNumberedLayerName(existing, 'SVG') : 'SVG 1'
	}
	if (!existing || existing.length === 0) return stripped

	const lowerSet = new Set(existing.map((it) => it.name.trim().toLowerCase()))
	if (!lowerSet.has(stripped.toLowerCase())) return stripped
	return nextNumberedLayerName(existing, stripped)
}
