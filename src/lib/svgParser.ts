// SVG Sanitizer & Layer Extractor
// -------------------------------
// Description: Strips active/unsafe SVG constructs and extracts editable text & raster layers.

import { makeId } from './id'
import type { ColorAdjustments, Layer } from './types'

const DEFAULT_ADJUSTMENTS: ColorAdjustments = {
	exposure: 0,
	contrast: 0,
	saturation: 0,
	temperature: 0,
	tint: 0,
	vignette: 0
}

export function sanitizeSvgMarkup(rawSvg: string): string {
	let out = rawSvg.trim()
	// Strip dangerous container tags and their contents
	const dangerousTags = ['script', 'iframe', 'object', 'embed', 'foreignObject']
	for (const tag of dangerousTags) {
		const pairRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi')
		const selfRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi')
		out = out.replace(pairRe, '').replace(selfRe, '')
	}
	// Strip inline event handlers (onload=, onclick=, etc.)
	out = out.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
	// Strip javascript: or vbscript: URIs in href / xlink:href / src
	out = out.replace(
		/(\b(?:xlink:)?(?:href|src)\s*=\s*)(?:"\s*(?:javascript|vbscript):[^"]*"|'\s*(?:javascript|vbscript):[^']*')/gi,
		'$1"#"'
	)
	return out
}

function parseAttr(attrs: string, name: string): string | undefined {
	const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i')
	const m = re.exec(attrs)
	return m ? (m[1] ?? m[2]) : undefined
}

export function extractEditableSvgLayers(
	rawSvg: string,
	canvasW: number,
	canvasH: number
): Layer[] {
	const safe = sanitizeSvgMarkup(rawSvg)
	const vbMatch = /viewBox\s*=\s*["']([^"']+)["']/i.exec(safe)
	let vbW = canvasW
	let vbH = canvasH
	if (vbMatch) {
		const nums = vbMatch[1].trim().split(/[\s,]+/).map(Number)
		if (nums.length === 4 && nums[2] > 0 && nums[3] > 0) {
			vbW = nums[2]
			vbH = nums[3]
		}
	}
	const sx = canvasW / vbW
	const sy = canvasH / vbH

	const layers: Layer[] = []
	let residual = safe

	// Extract embedded raster <image href="data:..."> nodes
	const imgRe = /<image\b([^>]*?)(?:\/>|>[\s\S]*?<\/image>)/gi
	let imgIndex = 0
	residual = residual.replace(imgRe, (_full, attrs: string) => {
		const href = parseAttr(attrs, 'href') ?? parseAttr(attrs, 'xlink:href')
		if (!href || !href.startsWith('data:image/')) return ''
		imgIndex += 1
		const x = (Number(parseAttr(attrs, 'x')) || 0) * sx
		const y = (Number(parseAttr(attrs, 'y')) || 0) * sy
		const w = (Number(parseAttr(attrs, 'width')) || vbW) * sx
		const h = (Number(parseAttr(attrs, 'height')) || vbH) * sy
		layers.push({
			id: makeId('layer'),
			name: `SVG Image ${imgIndex}`,
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x,
			y,
			width: Math.max(16, Math.round(w)),
			height: Math.max(16, Math.round(h)),
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.4,
			srcDataUrl: href,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		})
		return ''
	})

	// Extract live <text> elements into native editable text layers
	const textRe = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi
	let textIndex = 0
	residual = residual.replace(textRe, (_full, attrs: string, inner: string) => {
		const cleanText = inner.replace(/<[^>]+>/g, '').trim()
		if (!cleanText) return ''
		textIndex += 1
		const x = (Number(parseAttr(attrs, 'x')) || vbW * 0.5) * sx
		const y = (Number(parseAttr(attrs, 'y')) || vbH * 0.5) * sy
		const fontSize = Math.max(12, Math.round((Number(parseAttr(attrs, 'font-size')) || 48) * sy))
		const fill = parseAttr(attrs, 'fill') ?? '#1a1816'
		const fontFamily = parseAttr(attrs, 'font-family') ?? 'DM Serif Display'
		const anchor = parseAttr(attrs, 'text-anchor')
		const align = anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left'
		const estW = Math.max(180, Math.min(canvasW, Math.round(cleanText.length * fontSize * 0.65)))
		const estH = Math.max(48, Math.round(fontSize * 1.4))

		layers.push({
			id: makeId('layer'),
			name: `Text: ${cleanText.slice(0, 18)}`,
			kind: 'text',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: align === 'center' ? Math.round(x - estW * 0.5) : Math.round(x),
			y: Math.round(y - fontSize),
			width: estW,
			height: estH,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.2,
			maskInverted: false,
			maskFeather: 0,
			textStyle: {
				text: cleanText,
				fontFamily,
				fontSize,
				fontWeight: 700,
				italic: false,
				letterSpacing: 0,
				lineHeight: 1.15,
				color: fill,
				align,
				shadowBlur: 0,
				shadowColor: '#000000',
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		})
		return ''
	})

	// Keep remaining vector geometry as backdrop SVG layer if any shapes remain
	const hasShapes = /<(path|rect|circle|ellipse|polygon|polyline|line)\b/i.test(residual)
	if (hasShapes || layers.length === 0) {
		layers.unshift({
			id: makeId('layer'),
			name: 'Vector Backdrop',
			kind: 'svg',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: canvasW,
			height: canvasH,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.85,
			svgMarkup: residual,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		})
	}

	return layers
}

