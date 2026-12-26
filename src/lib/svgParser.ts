// SVG Sanitizer & Layer Extractor
// -------------------------------
// Description: Strips active/unsafe SVG constructs and extracts editable text & raster layers.

import { makeId } from './id'
import type { ColorAdjustments, Layer, StudioDocument } from './types'
import {
	hasCustomTypography,
	importSvgMarkupToVectorScene,
	layoutTextGlyphs,
	resolveLayerVectorScene,
	serializeVectorSceneFragment,
	svgNeedsBrowserImageFallback
} from './vector'
import { buildVectorShapeSvg } from './vectorShapes'

const DEFAULT_ADJUSTMENTS: ColorAdjustments = {
	exposure: 0,
	contrast: 0,
	saturation: 0,
	temperature: 0,
	tint: 0,
	vignette: 0
}

const DANGEROUS_SVG_TAGS = [
	'script',
	'iframe',
	'object',
	'embed',
	'foreignObject',
	'style',
	'animate',
	'animateTransform',
	'animateMotion',
	'set'
] as const

const DANGEROUS_SVG_TAG_SET = new Set(DANGEROUS_SVG_TAGS.map((t) => t.toLowerCase()))

function decodeXmlEntitiesForCheck(val: string): string {
	return val
		.replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16) || 0))
		.replace(/&#(\d+);?/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10) || 0))
		.replace(/&colon;/gi, ':')
		.replace(/&tab;/gi, '\t')
		.replace(/&newline;/gi, '\n')
}

function isSafeSvgHref(rawVal: string, tagName?: string): boolean {
	const decoded = decodeXmlEntitiesForCheck(rawVal).replace(/[\u0000-\u0020]+/g, '')
	if (!decoded) return false
	if (decoded.startsWith('#')) return true
	const lower = decoded.toLowerCase()
	if (
		lower.startsWith('javascript:') ||
		lower.startsWith('vbscript:') ||
		lower.startsWith('data:text/html') ||
		lower.startsWith('data:image/svg+xml')
	) {
		return false
	}
	if (tagName?.toLowerCase() === 'use') {
		return false
	}
	// Only permit safe embedded raster data URLs on <image>; strip external http(s) / protocol-relative URLs
	if (/^data:image\/(?:png|jpeg|jpg|webp|gif|avif|bmp);base64,/i.test(decoded)) {
		return true
	}
	return false
}

export function sanitizeSvgMarkup(rawSvg: string): string {
	let out = rawSvg.trim()
	// 1. Regex defense-in-depth (also runs in SSR / Node where DOMParser is unavailable)
	for (const tag of DANGEROUS_SVG_TAGS) {
		const pairRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi')
		const selfRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi')
		out = out.replace(pairRe, '').replace(selfRe, '')
	}
	// Strip inline event handlers including slash-separated forms (<svg/onload=...>)
	out = out.replace(/(?:[\s/])+on[a-z0-9_-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s/>]+)/gi, ' ')
	// Strip CSS url(...) and expression(...) inside inline style attributes
	out = out.replace(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (full, d?: string, s?: string) => {
		const val = d ?? s ?? ''
		if (/(?:url|expression|@import)\s*\(/i.test(decodeXmlEntitiesForCheck(val))) {
			return ''
		}
		return full
	})
	// Sanitize href / xlink:href / src attributes
	out = out.replace(
		/(<([a-z0-9:_-]+)\b[^>]*?)(\b(?:xlink:)?(?:href|src)\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi,
		(_full, lead: string, tag: string, attrPrefix: string, d?: string, s?: string) => {
			const val = d ?? s ?? ''
			return isSafeSvgHref(val, tag) ? `${lead}${attrPrefix}"${val}"` : `${lead}${attrPrefix}"#"`
		}
	)
	// Strip any remaining unsafe href/xlink:href/src attributes that appear later in the same tag
	out = out.replace(
		/(\b(?:xlink:)?(?:href|src)\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi,
		(_full, attrPrefix: string, d?: string, s?: string) => {
			const val = d ?? s ?? ''
			return isSafeSvgHref(val) ? `${attrPrefix}"${val}"` : `${attrPrefix}"#"`
		}
	)

	// 2. Real XML DOM sanitization pass in browsers (eliminates parser-differential bypasses)
	if (typeof DOMParser !== 'undefined' && typeof XMLSerializer !== 'undefined') {
		try {
			const parser = new DOMParser()
			const doc = parser.parseFromString(out, 'image/svg+xml')
			const hasParseErr = doc.getElementsByTagName('parsererror').length > 0
			if (!hasParseErr && doc.documentElement) {
				const walk = (el: Element) => {
					const children = Array.from(el.children)
					for (const child of children) {
						const local = (child.localName || child.tagName).toLowerCase()
						if (DANGEROUS_SVG_TAG_SET.has(local)) {
							child.remove()
							continue
						}
						for (const attr of Array.from(child.attributes)) {
							const name = attr.name.toLowerCase()
							if (name.startsWith('on')) {
								child.removeAttribute(attr.name)
							} else if (
								name === 'style' &&
								/(?:url|expression|@import)\s*\(/i.test(decodeXmlEntitiesForCheck(attr.value))
							) {
								child.removeAttribute(attr.name)
							} else if (name === 'href' || name === 'xlink:href' || name === 'src') {
								if (!isSafeSvgHref(attr.value, local)) {
									child.removeAttribute(attr.name)
								}
							}
						}
						walk(child)
					}
				}
				for (const attr of Array.from(doc.documentElement.attributes)) {
					if (attr.name.toLowerCase().startsWith('on')) {
						doc.documentElement.removeAttribute(attr.name)
					}
				}
				walk(doc.documentElement)
				return new XMLSerializer().serializeToString(doc.documentElement)
			}
		} catch {
			// Fall back to hardened regex result
		}
	}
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
		const nums = vbMatch[1]
			.trim()
			.split(/[\s,]+/)
			.map(Number)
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

	// Keep remaining vector geometry as a canonical editable VectorScene layer
	const hasShapes = /<(path|rect|circle|ellipse|polygon|polyline|line)\b/i.test(residual)
	if (hasShapes || layers.length === 0) {
		const scene = !svgNeedsBrowserImageFallback(residual)
			? importSvgMarkupToVectorScene(residual, canvasW, canvasH, 'ai-svg')
			: undefined
		layers.unshift({
			id: makeId('layer'),
			name: 'Vector Artwork',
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
			vectorScene: scene,
			svgMarkup: residual,
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		})
	}

	return layers
}

function escapeXml(val: string): string {
	return val
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;')
}

function buildLayerSvgTransform(layer: Layer): {
	transformAttr: string
	drawX: number
	drawY: number
	drawW: number
	drawH: number
} {
	const sx = layer.scaleX || 1
	const sy = layer.scaleY || 1
	const absW = Math.max(1, Math.abs(layer.width * sx))
	const absH = Math.max(1, Math.abs(layer.height * sy))
	const rot = layer.rotation || 0
	const flipX = sx < 0 ? -1 : 1
	const flipY = sy < 0 ? -1 : 1

	if (rot === 0 && flipX === 1 && flipY === 1) {
		return {
			transformAttr: '',
			drawX: layer.x,
			drawY: layer.y,
			drawW: absW,
			drawH: absH
		}
	}

	const cx = layer.x + layer.width * sx * 0.5
	const cy = layer.y + layer.height * sy * 0.5
	const parts: string[] = [`translate(${cx.toFixed(2)} ${cy.toFixed(2)})`]
	if (rot !== 0) parts.push(`rotate(${rot.toFixed(2)})`)
	if (flipX !== 1 || flipY !== 1) parts.push(`scale(${flipX} ${flipY})`)
	parts.push(`translate(${(-absW * 0.5).toFixed(2)} ${(-absH * 0.5).toFixed(2)})`)
	return {
		transformAttr: ` transform="${parts.join(' ')}"`,
		drawX: 0,
		drawY: 0,
		drawW: absW,
		drawH: absH
	}
}

export function buildDocumentSvgMarkup(
	doc: StudioDocument,
	opts?: {
		renderProceduralSvg?: (layer: Layer) => string | null
	}
): string {
	const parts: string[] = [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${doc.width} ${doc.height}" width="${doc.width}" height="${doc.height}">`
	]
	const defs: string[] = []
	if (doc.backgroundColor && doc.backgroundColor !== 'transparent') {
		parts.push(
			`\t<rect width="${doc.width}" height="${doc.height}" fill="${escapeXml(doc.backgroundColor)}" />`
		)
	}
	let gradSeq = 0
	for (const layer of doc.layers) {
		if (!layer.visible || layer.isAiGuide) continue
		const opacity = Math.max(0, Math.min(1, layer.opacity))
		const { transformAttr, drawX, drawY, drawW, drawH } = buildLayerSvgTransform(layer)

		if (layer.kind === 'text' && layer.textStyle) {
			const ts = layer.textStyle
			const italicAttr = ts.italic ? ' font-style="italic"' : ''
			const spacingAttr = ts.letterSpacing ? ` letter-spacing="${ts.letterSpacing}"` : ''
			if (hasCustomTypography(ts)) {
				const glyphs = layoutTextGlyphs(ts, layer.width, layer.height)
				const sx = drawW / Math.max(1, layer.width)
				const sy = drawH / Math.max(1, layer.height)
				const gParts = glyphs
					.filter((g) => !g.clipped && g.char !== ' ' && g.char !== '\t' && g.char !== '\n')
					.map((g) => {
						const gx = drawX + g.cx * sx
						const gy = drawY + g.cy * sy
						const tfParts = [`translate(${gx.toFixed(2)} ${gy.toFixed(2)})`]
						if (Math.abs(g.rotationDeg) > 0.05) tfParts.push(`rotate(${g.rotationDeg.toFixed(2)})`)
						if (
							Math.abs(g.scaleX * sx - 1) > 0.005 ||
							Math.abs(g.scaleY * sy - 1) > 0.005
						) {
							tfParts.push(`scale(${(g.scaleX * sx).toFixed(3)} ${(g.scaleY * sy).toFixed(3)})`)
						}
						return `\t\t<text transform="${tfParts.join(' ')}" x="0" y="0" text-anchor="middle" dominant-baseline="central" font-family="${escapeXml(ts.fontFamily)}" font-size="${ts.fontSize}" font-weight="${ts.fontWeight}"${italicAttr} fill="${escapeXml(ts.color)}">${escapeXml(g.char)}</text>`
					})
				parts.push(`\t<g${transformAttr} opacity="${opacity}">\n${gParts.join('\n')}\n\t</g>`)
				continue
			}
			const anchor = ts.align === 'center' ? 'middle' : ts.align === 'right' ? 'end' : 'start'
			const tx =
				ts.align === 'center' ? drawX + drawW * 0.5 : ts.align === 'right' ? drawX + drawW : drawX
			const lines = (ts.text || '').split(/\r?\n/)
			const lineStep = Math.max(ts.fontSize, Math.round(ts.fontSize * (ts.lineHeight || 1.15)))
			const inner =
				lines.length <= 1
					? escapeXml(lines[0] ?? '')
					: lines
							.map(
								(line, idx) =>
									`<tspan x="${tx.toFixed(2)}" dy="${idx === 0 ? 0 : lineStep}">${escapeXml(line || ' ')}</tspan>`
							)
							.join('')
			parts.push(
				`\t<text${transformAttr} x="${tx.toFixed(2)}" y="${(drawY + ts.fontSize).toFixed(2)}" font-family="${escapeXml(ts.fontFamily)}" font-size="${ts.fontSize}" font-weight="${ts.fontWeight}"${italicAttr}${spacingAttr} fill="${escapeXml(ts.color)}" text-anchor="${anchor}" opacity="${opacity}">${inner}</text>`
			)
			continue
		}

		if (layer.gradientSpec) {
			const g = layer.gradientSpec
			const gId = `il-grad-${++gradSeq}`
			const stops = g.stops
				.map(
					(s) =>
						`<stop offset="${Math.round(Math.max(0, Math.min(1, s.offset)) * 100)}%" stop-color="${escapeXml(s.color)}" stop-opacity="${Math.max(0, Math.min(1, s.opacity ?? 1))}" />`
				)
				.join('')
			if (g.kind === 'radial') {
				const r = Math.max(0.01, Math.hypot(g.endX - g.startX, g.endY - g.startY))
				defs.push(
					`\t\t<radialGradient id="${gId}" cx="${(g.startX * 100).toFixed(1)}%" cy="${(g.startY * 100).toFixed(1)}%" r="${(r * 100).toFixed(1)}%">${stops}</radialGradient>`
				)
			} else {
				defs.push(
					`\t\t<linearGradient id="${gId}" x1="${(g.startX * 100).toFixed(1)}%" y1="${(g.startY * 100).toFixed(1)}%" x2="${(g.endX * 100).toFixed(1)}%" y2="${(g.endY * 100).toFixed(1)}%">${stops}</linearGradient>`
				)
			}
			parts.push(
				`\t<rect${transformAttr} x="${drawX.toFixed(2)}" y="${drawY.toFixed(2)}" width="${drawW.toFixed(2)}" height="${drawH.toFixed(2)}" fill="url(#${gId})" opacity="${opacity}" />`
			)
			continue
		}

		// True inline SVG export for VectorScene / Shapes / Procedural / SVG layers (zero <image data:image/svg+xml> wrapping!)
		const resolvedScene =
			layer.vectorScene ??
			resolveLayerVectorScene(layer, doc.brandKit) ??
			(layer.proceduralSpec && opts?.renderProceduralSvg
				? (() => {
						const raw = opts.renderProceduralSvg!(layer)
						return raw ? importSvgMarkupToVectorScene(raw, layer.width, layer.height, 'procedural') : null
					})()
				: null)

		if (resolvedScene) {
			const frag = serializeVectorSceneFragment(resolvedScene, `ilv-${++gradSeq}`)
			for (const def of frag.defs) defs.push(`\t\t${def}`)
			const vb = resolvedScene.viewBox
			const sxScale = drawW / Math.max(1e-4, vb.width)
			const syScale = drawH / Math.max(1e-4, vb.height)
			const placeParts: string[] = []
			if (transformAttr) {
				const rawTf = transformAttr.replace(/^\s*transform="/, '').replace(/"$/, '')
				if (rawTf) placeParts.push(rawTf)
			}
			if (drawX !== 0 || drawY !== 0) {
				placeParts.push(`translate(${drawX.toFixed(2)} ${drawY.toFixed(2)})`)
			}
			if (Math.abs(sxScale - 1) > 1e-4 || Math.abs(syScale - 1) > 1e-4) {
				placeParts.push(`scale(${sxScale.toFixed(4)} ${syScale.toFixed(4)})`)
			}
			if (vb.x !== 0 || vb.y !== 0) {
				placeParts.push(`translate(${(-vb.x).toFixed(2)} ${(-vb.y).toFixed(2)})`)
			}
			const grpTf = placeParts.length > 0 ? ` transform="${placeParts.join(' ')}"` : ''
			const grpOp = opacity < 0.999 ? ` opacity="${opacity}"` : ''
			parts.push(
				`\t<g id="${escapeXml(layer.id)}" data-name="${escapeXml(layer.name)}"${grpTf}${grpOp}>\n${frag.markup}\n\t</g>`
			)
			continue
		}

		const vectorSvg =
			layer.kind === 'svg' && layer.svgMarkup
				? sanitizeSvgMarkup(layer.svgMarkup)
				: layer.shapeSpec
					? sanitizeSvgMarkup(buildVectorShapeSvg(layer.shapeSpec))
					: layer.proceduralSpec && opts?.renderProceduralSvg
						? opts.renderProceduralSvg(layer)
						: null

		if (vectorSvg) {
			const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(vectorSvg)}`
			parts.push(
				`\t<image${transformAttr} href="${escapeXml(encoded)}" x="${drawX.toFixed(2)}" y="${drawY.toFixed(2)}" width="${drawW.toFixed(2)}" height="${drawH.toFixed(2)}" opacity="${opacity}" />`
			)
			continue
		}

		if (layer.srcDataUrl) {
			parts.push(
				`\t<image${transformAttr} href="${escapeXml(layer.srcDataUrl)}" x="${drawX.toFixed(2)}" y="${drawY.toFixed(2)}" width="${drawW.toFixed(2)}" height="${drawH.toFixed(2)}" opacity="${opacity}" />`
			)
		}
	}
	if (defs.length > 0) {
		parts.splice(1, 0, '\t<defs>', ...defs, '\t</defs>')
	}
	parts.push('</svg>')
	return parts.join('\n')
}
