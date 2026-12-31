// OpenType Font Loader & Exact Lossless Create Outlines Engine (MIT opentype.js)
// ------------------------------------------------------------------------------
// Description: Loads ImageLab's bundled @fontsource WOFF fonts on demand plus user-imported
// local .ttf/.otf/.woff font files, registers browser @font-face entries, and converts live
// Text layers (including Touch Type per-glyph matrices, Type on a Path, and Multi-Column Area
// Type) into exact cubic Bézier VectorScene letter contours with crisp counter-holes.

import opentype, { type Font, type PathCommand } from 'opentype.js'
import { makeId } from '../id'
import type { TextLayerStyle, VectorAnchorNode, VectorPathSpec, VectorSubPath } from '../types'
import { IDENTITY_MATRIX, composeMatrix, multiplyMatrix } from './matrix2d'
import { layoutTextGlyphs } from './touchType'
import type { VectorNode, VectorPathNode, VectorScene } from './vectorTypes'

export interface RegisteredCustomFont {
	family: string
	fileName: string
	font: Font
}

const fontCache = new Map<string, Font>()
const customFonts = new Map<string, RegisteredCustomFont>()

// Static local Atelier WOFF font paths served from public/fonts/ (100% offline, zero CDN)
const BUNDLED_WOFF_URLS: Record<string, string> = {
	'dm serif display|400|0': '/fonts/dm-serif-display-latin-400-normal.woff',
	'dm serif display|400|1': '/fonts/dm-serif-display-latin-400-italic.woff',
	'libre baskerville|400|0': '/fonts/libre-baskerville-latin-400-normal.woff',
	'libre baskerville|400|1': '/fonts/libre-baskerville-latin-400-italic.woff',
	'libre baskerville|700|0': '/fonts/libre-baskerville-latin-700-normal.woff',
	'libre baskerville|700|1': '/fonts/libre-baskerville-latin-700-italic.woff',
	'raleway|400|0': '/fonts/raleway-latin-400-normal.woff',
	'raleway|400|1': '/fonts/raleway-latin-400-italic.woff',
	'raleway|700|0': '/fonts/raleway-latin-700-normal.woff',
	'raleway|700|1': '/fonts/raleway-latin-700-italic.woff',
	'source code pro|400|0': '/fonts/source-code-pro-latin-400-normal.woff',
	'source code pro|400|1': '/fonts/source-code-pro-latin-400-italic.woff',
	'source code pro|700|0': '/fonts/source-code-pro-latin-700-normal.woff',
	'source code pro|700|1': '/fonts/source-code-pro-latin-700-italic.woff'
}

function normalizeFontKey(family: string, weight: number, italic: boolean): string {
	const fam = family.trim().toLowerCase()
	const wBucket = weight >= 600 ? 700 : 400
	const it = italic ? 1 : 0
	return `${fam}|${wBucket}|${it}`
}

/** Lists user-imported custom font family names registered in the current session. */
export function listCustomFontFamilies(): string[] {
	return [...customFonts.values()].map((f) => f.family)
}

/** Parses and registers a user-supplied .ttf / .otf / .woff font buffer for both live canvas & exact outlines. */
export async function registerCustomFontFromBytes(
	buffer: ArrayBuffer,
	fileName: string
): Promise<RegisteredCustomFont> {
	const font = opentype.parse(buffer)
	const rawName =
		font.names?.fontFamily?.en ||
		font.names?.fullName?.en ||
		fileName.replace(/\.(ttf|otf|woff2?|TTF|OTF|WOFF2?)$/, '')
	const family = rawName.trim() || 'Custom Font'
	const entry: RegisteredCustomFont = { family, fileName, font }
	customFonts.set(family.toLowerCase(), entry)
	fontCache.set(normalizeFontKey(family, 400, false), font)
	fontCache.set(normalizeFontKey(family, 700, false), font)

	// Register live browser @font-face so canvas & UI render the imported font immediately
	if (typeof FontFace !== 'undefined' && typeof document !== 'undefined' && document.fonts) {
		try {
			const face = new FontFace(family, buffer.slice(0))
			const loaded = await face.load()
			document.fonts.add(loaded)
		} catch {
			// Still keep OpenType outline font registered even if FontFace rejects
		}
	}
	return entry
}

/** Parses a raw OpenType/TrueType/WOFF ArrayBuffer directly (useful in tests and offline tools). */
export function parseOpenTypeFontBuffer(buffer: ArrayBuffer): Font {
	return opentype.parse(buffer)
}

/** Loads the best-matching opentype.js `Font` for `(family, weight, italic)` from custom or bundled fonts. */
export async function loadOpenTypeFont(
	family: string,
	weight = 400,
	italic = false
): Promise<Font | null> {
	const famKey = family.trim().toLowerCase()
	const custom = customFonts.get(famKey)
	if (custom) return custom.font

	const keysToTry = [
		normalizeFontKey(famKey, weight, italic),
		normalizeFontKey(famKey, 400, italic),
		normalizeFontKey(famKey, weight, false),
		normalizeFontKey(famKey, 400, false),
		'raleway|400|0'
	]

	for (const k of keysToTry) {
		const hit = fontCache.get(k)
		if (hit) return hit
		const url = BUNDLED_WOFF_URLS[k]
		if (!url || typeof fetch !== 'function') continue
		try {
			const res = await fetch(url)
			if (!res.ok) continue
			const ab = await res.arrayBuffer()
			const parsed = opentype.parse(ab)
			fontCache.set(k, parsed)
			return parsed
		} catch {
			// Fall through to next fallback key
		}
	}
	return null
}

/**
 * Converts opentype.js `PathCommand[]` (M, L, Q, C, Z) into exact ImageLab cubic Bézier
 * `VectorPathSpec` subpaths using lossless quadratic-to-cubic degree elevation (`Q -> C`).
 */
export function convertOpenTypeCommandsToVectorPath(
	commands: readonly PathCommand[]
): VectorPathSpec {
	const subPaths: VectorSubPath[] = []
	let nodes: VectorAnchorNode[] = []
	let curX = 0
	let curY = 0

	const pushSubPath = (closed: boolean) => {
		if (nodes.length < 2) {
			nodes = []
			return
		}
		// Merge closing duplicate vertex onto first node so handles remain clean
		if (closed && nodes.length >= 2) {
			const first = nodes[0]!
			const last = nodes[nodes.length - 1]!
			if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-3) {
				first.inX = last.inX
				first.inY = last.inY
				nodes.pop()
			}
		}
		if (nodes.length >= 2) {
			subPaths.push({
				id: makeId('otsp'),
				closed,
				nodes
			})
		}
		nodes = []
	}

	for (const cmd of commands) {
		if (cmd.type === 'M') {
			if (nodes.length > 0) pushSubPath(false)
			curX = cmd.x
			curY = cmd.y
			nodes = [
				{
					id: makeId('pt'),
					x: curX,
					y: curY,
					inX: 0,
					inY: 0,
					outX: 0,
					outY: 0,
					kind: 'corner'
				}
			]
		} else if (cmd.type === 'L') {
			if (nodes.length === 0) continue
			if (Math.hypot(cmd.x - curX, cmd.y - curY) < 1e-4) continue
			curX = cmd.x
			curY = cmd.y
			nodes.push({
				id: makeId('pt'),
				x: curX,
				y: curY,
				inX: 0,
				inY: 0,
				outX: 0,
				outY: 0,
				kind: 'corner'
			})
		} else if (cmd.type === 'Q') {
			// Exact degree elevation of quadratic (P0, Q1, P2) -> cubic (P0, C1, C2, P2)
			if (nodes.length === 0) continue
			const prev = nodes[nodes.length - 1]!
			const c1x = curX + (2 / 3) * (cmd.x1 - curX)
			const c1y = curY + (2 / 3) * (cmd.y1 - curY)
			const c2x = cmd.x + (2 / 3) * (cmd.x1 - cmd.x)
			const c2y = cmd.y + (2 / 3) * (cmd.y1 - cmd.y)
			prev.outX = c1x - prev.x
			prev.outY = c1y - prev.y
			curX = cmd.x
			curY = cmd.y
			nodes.push({
				id: makeId('pt'),
				x: curX,
				y: curY,
				inX: c2x - curX,
				inY: c2y - curY,
				outX: 0,
				outY: 0,
				kind: 'corner'
			})
		} else if (cmd.type === 'C') {
			if (nodes.length === 0) continue
			const prev = nodes[nodes.length - 1]!
			prev.outX = cmd.x1 - prev.x
			prev.outY = cmd.y1 - prev.y
			curX = cmd.x
			curY = cmd.y
			nodes.push({
				id: makeId('pt'),
				x: curX,
				y: curY,
				inX: cmd.x2 - curX,
				inY: cmd.y2 - curY,
				outX: 0,
				outY: 0,
				kind: 'corner'
			})
		} else if (cmd.type === 'Z') {
			pushSubPath(true)
		}
	}
	if (nodes.length > 0) pushSubPath(false)

	return {
		subPaths,
		fillRule: 'nonzero'
	}
}

/**
 * Losslessly converts a live `TextLayerStyle` (Point Text, Multi-Column Area Type, Type on a Path,
 * and universal Touch Type per-glyph transforms) into a `VectorScene` containing 1 editable
 * `VectorPathNode` per glyph, preserving all counter-holes and exact cubic Bézier curves!
 */
export async function createTextOutlinesScene(
	style: TextLayerStyle,
	width: number,
	height: number,
	fontOverride?: Font | null
): Promise<VectorScene | null> {
	const font =
		fontOverride ?? (await loadOpenTypeFont(style.fontFamily, style.fontWeight, style.italic))
	if (!font) return null

	const fontSize = Math.max(6, style.fontSize)
	const scale = fontSize / Math.max(1, font.unitsPerEm || 1000)
	const measureWithFont = (ch: string) => {
		const g = font.charToGlyph(ch)
		return Math.max(1, (g.advanceWidth || font.unitsPerEm * 0.5) * scale)
	}

	const glyphs = layoutTextGlyphs(style, width, height, measureWithFont)
	const children: VectorNode[] = []
	const ascentPx = (font.ascender || font.unitsPerEm * 0.8) * scale
	const descentPx = (font.descender || -font.unitsPerEm * 0.2) * scale
	const midYFromBaseline = (ascentPx + descentPx) * 0.5

	for (const lg of glyphs) {
		if (lg.clipped || lg.char === ' ' || lg.char === '\t' || lg.char === '\n') continue
		const otGlyph = font.charToGlyph(lg.char)
		const advPx = Math.max(1, (otGlyph.advanceWidth || font.unitsPerEm * 0.5) * scale)
		// Generate outline centered at (0, 0) around glyph visual center so Touch Type rotate/scale match 1:1
		const otPath = otGlyph.getPath(-advPx * 0.5, midYFromBaseline, fontSize)
		const pathSpec = convertOpenTypeCommandsToVectorPath(otPath.commands)
		if (pathSpec.subPaths.length === 0) continue

		const mat = multiplyMatrix(
			IDENTITY_MATRIX,
			composeMatrix(lg.cx, lg.cy, lg.scaleX, lg.scaleY, lg.rotationDeg)
		)

		const node: VectorPathNode = {
			id: makeId('vglyph'),
			name: `Glyph "${lg.char}"`,
			type: 'path',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			transform: mat,
			path: pathSpec,
			appearance: {
				fills: [
					{
						id: makeId('fill'),
						visible: true,
						opacity: 1,
						blendMode: 'normal',
						paint: { kind: 'solid', color: style.color }
					}
				],
				strokes: []
			}
		}
		children.push(node)
	}

	if (children.length === 0) return null

	return {
		version: 1,
		viewBox: {
			x: 0,
			y: 0,
			width: Math.max(16, Math.round(width)),
			height: Math.max(16, Math.round(height))
		},
		sourceKind: 'native',
		root: {
			id: makeId('vroot'),
			name: style.text.trim().slice(0, 24) || 'Text Outlines',
			type: 'group',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			transform: IDENTITY_MATRIX,
			children
		}
	}
}
