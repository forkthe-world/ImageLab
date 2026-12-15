// Parametric Vector Shape SVG Generator
// -------------------------------------
// Description: Generates crisp, sanitized vector shape SVG markup with optional linear gradients.

import type { VectorShapeSpec } from './types'
import { serializeVectorPathD } from './vectorPath'

export type { VectorShapeSpec }

function escapeXmlAttr(v: string): string {
	return v.replace(/[^#a-zA-Z0-9(),.\s%-]/g, '')
}

function regularPolygonPoints(
	cx: number,
	cy: number,
	rx: number,
	ry: number,
	sides: number
): string {
	const pts: string[] = []
	for (let i = 0; i < sides; i++) {
		const ang = -Math.PI * 0.5 + (i * Math.PI * 2) / sides
		pts.push(`${(cx + Math.cos(ang) * rx).toFixed(1)},${(cy + Math.sin(ang) * ry).toFixed(1)}`)
	}
	return pts.join(' ')
}

function starPoints(cx: number, cy: number, rx: number, ry: number, points = 5): string {
	const pts: string[] = []
	const total = points * 2
	for (let i = 0; i < total; i++) {
		const ang = -Math.PI * 0.5 + (i * Math.PI) / points
		const scale = i % 2 === 0 ? 1 : 0.44
		pts.push(
			`${(cx + Math.cos(ang) * rx * scale).toFixed(1)},${(cy + Math.sin(ang) * ry * scale).toFixed(1)}`
		)
	}
	return pts.join(' ')
}

export function buildVectorShapeSvg(spec: VectorShapeSpec): string {
	const w = Math.max(8, Math.round(spec.width))
	const h = Math.max(8, Math.round(spec.height))
	const sw = Math.max(0, spec.strokeWidth)
	const pad = sw * 0.5 + 1
	const iw = Math.max(2, w - pad * 2)
	const ih = Math.max(2, h - pad * 2)
	const cx = w * 0.5
	const cy = h * 0.5

	const fill1 = escapeXmlAttr(spec.fillColor)
	const fill2 = escapeXmlAttr(spec.fillColor2 ?? '#e58e45')
	const stroke = escapeXmlAttr(spec.strokeColor)

	let fillRef = fill1
	let defs = ''
	if (spec.patternFill?.tileDataUrl) {
		const pf = spec.patternFill
		const safeHref = pf.tileDataUrl.replace(/"/g, '&quot;').replace(/</g, '%3C')
		const tilePx = Math.max(12, Math.round(Math.min(w, h) * Math.max(0.08, Math.min(2, pf.scale))))
		const rotAttr =
			pf.rotationDeg && Math.abs(pf.rotationDeg) > 1e-3
				? ` patternTransform="rotate(${pf.rotationDeg.toFixed(1)})"`
				: ''
		fillRef = 'url(#il-shape-pat)'
		defs = `<defs><pattern id="il-shape-pat" patternUnits="userSpaceOnUse" width="${tilePx}" height="${tilePx}"${rotAttr}><image href="${safeHref}" width="${tilePx}" height="${tilePx}" preserveAspectRatio="xMidYMid slice" /></pattern></defs>`
	} else if (spec.useGradient) {
		fillRef = 'url(#il-shape-grad)'
		defs = `<defs><linearGradient id="il-shape-grad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${fill1}" /><stop offset="100%" stop-color="${fill2}" /></linearGradient></defs>`
	}

	let geom = ''
	switch (spec.kind) {
		case 'rect':
			geom = `<rect x="${pad}" y="${pad}" width="${iw}" height="${ih}" fill="${fillRef}" stroke="${stroke}" stroke-width="${sw}" />`
			break
		case 'rounded-rect': {
			const r = Math.min(Math.min(iw, ih) * 0.35, spec.cornerRadius ?? Math.min(iw, ih) * 0.18)
			geom = `<rect x="${pad}" y="${pad}" width="${iw}" height="${ih}" rx="${r.toFixed(1)}" fill="${fillRef}" stroke="${stroke}" stroke-width="${sw}" />`
			break
		}
		case 'ellipse':
			geom = `<ellipse cx="${cx}" cy="${cy}" rx="${(iw * 0.5).toFixed(1)}" ry="${(ih * 0.5).toFixed(1)}" fill="${fillRef}" stroke="${stroke}" stroke-width="${sw}" />`
			break
		case 'polygon':
			geom = `<polygon points="${regularPolygonPoints(cx, cy, iw * 0.5, ih * 0.5, Math.max(3, spec.sides ?? 6))}" fill="${fillRef}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />`
			break
		case 'star':
			geom = `<polygon points="${starPoints(cx, cy, iw * 0.5, ih * 0.5, Math.max(4, spec.sides ?? 5))}" fill="${fillRef}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />`
			break
		case 'line': {
			const lsw = Math.max(2, sw)
			geom = `<line x1="${pad}" y1="${h - pad}" x2="${w - pad}" y2="${pad}" stroke="${stroke}" stroke-width="${lsw}" stroke-linecap="round" />`
			break
		}
		case 'arrow': {
			const lsw = Math.max(2, sw)
			const head = Math.max(8, Math.min(iw, ih) * 0.28)
			const x2 = w - pad
			const y2 = pad
			const x1 = pad
			const y1 = h - pad
			const ang = Math.atan2(y2 - y1, x2 - x1)
			const hx1 = x2 - head * Math.cos(ang - 0.5)
			const hy1 = y2 - head * Math.sin(ang - 0.5)
			const hx2 = x2 - head * Math.cos(ang + 0.5)
			const hy2 = y2 - head * Math.sin(ang + 0.5)
			geom = `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${lsw}" stroke-linecap="round" /><polyline points="${hx1.toFixed(1)},${hy1.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)} ${hx2.toFixed(1)},${hy2.toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="${lsw}" stroke-linecap="round" stroke-linejoin="round" />`
			break
		}
		case 'path': {
			const p = spec.path
			const d = p ? serializeVectorPathD(p) : ''
			if (d) {
				const fillAttr =
					fill1 === 'none' || fill1 === 'transparent' || spec.fillOpacity === 0 ? 'none' : fillRef
				const fillOpAttr =
					spec.fillOpacity !== undefined && spec.fillOpacity < 1 && fillAttr !== 'none'
						? ` fill-opacity="${Math.max(0, Math.min(1, spec.fillOpacity)).toFixed(2)}"`
						: ''
				const ruleAttr = p?.fillRule === 'evenodd' ? ' fill-rule="evenodd"' : ''
				const capAttr = ` stroke-linecap="${escapeXmlAttr(p?.strokeLinecap ?? 'round')}"`
				const joinAttr = ` stroke-linejoin="${escapeXmlAttr(p?.strokeLinejoin ?? 'round')}"`
				const dashAttr = p?.strokeDasharray
					? ` stroke-dasharray="${escapeXmlAttr(p.strokeDasharray)}"`
					: ''
				const strokeAttr = sw <= 0 || stroke === 'none' ? 'none' : stroke
				geom = `<path d="${d}" fill="${fillAttr}"${fillOpAttr}${ruleAttr} stroke="${strokeAttr}" stroke-width="${sw}"${capAttr}${joinAttr}${dashAttr} />`
			}
			break
		}
	}

	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${defs}${geom}</svg>`
}

export function buildVectorShapeSvgDataUrl(spec: VectorShapeSpec): string {
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildVectorShapeSvg(spec))}`
}
