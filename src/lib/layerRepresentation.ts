// Canonical Layer Representation Taxonomy & SVG Path Parser
// ---------------------------------------------------------
// Description: Classifies any ImageLab layer into its semantic pixel-generating representation
// (separate from orthogonal traits like Guide, Clip, Alpha Lock, Mask, 3D PBR) and parses standard
// SVG path `d` strings into live editable cubic Bézier `VectorPathSpec` geometry.

import { makeId } from './id'
import type { Layer, VectorAnchorNode, VectorPathSpec, VectorSubPath } from './types'

export type LayerRepresentationKind =
	| 'raster'
	| 'vector-path'
	| 'work-path'
	| 'vector-shape'
	| 'text'
	| 'pixel-art'
	| 'procedural'
	| 'pattern'
	| 'gradient'

export interface LayerRepresentationMeta {
	id: LayerRepresentationKind
	label: string
	short: string
	isVector: boolean
}

export const LAYER_REPRESENTATION_META: Record<LayerRepresentationKind, LayerRepresentationMeta> = {
	raster: { id: 'raster', label: 'Raster', short: 'Raster', isVector: false },
	'vector-path': { id: 'vector-path', label: 'Vector Path', short: 'Vector', isVector: true },
	'work-path': { id: 'work-path', label: 'Work Path', short: 'Path', isVector: true },
	'vector-shape': { id: 'vector-shape', label: 'Vector Shape', short: 'Shape', isVector: true },
	text: { id: 'text', label: 'Text', short: 'Text', isVector: true },
	'pixel-art': { id: 'pixel-art', label: 'Pixel Art', short: 'Pixel', isVector: false },
	procedural: { id: 'procedural', label: 'Procedural SVG', short: 'Proc', isVector: true },
	pattern: { id: 'pattern', label: 'Pattern Fill', short: 'Pattern', isVector: false },
	gradient: { id: 'gradient', label: 'Gradient Fill', short: 'Grad', isVector: false }
}

/** Classifies a layer into its canonical pixel-generating representation. */
export function getLayerRepresentation(layer: Layer): LayerRepresentationKind {
	if (layer.kind === 'text' && layer.textStyle) return 'text'
	if (layer.proceduralSpec) return 'procedural'
	if (layer.patternSpec) return 'pattern'
	if (layer.gradientSpec) return 'gradient'
	if (layer.pixelSpec) return 'pixel-art'
	if (layer.kind === 'svg' && layer.shapeSpec) {
		if (layer.shapeSpec.kind === 'path') {
			const noFill =
				(layer.shapeSpec.fillOpacity ?? 1) <= 0.001 || layer.shapeSpec.fillColor === 'none'
			const noStroke = (layer.shapeSpec.strokeWidth ?? 0) <= 0
			return noFill && noStroke ? 'work-path' : 'vector-path'
		}
		return 'vector-shape'
	}
	return 'raster'
}

export type LayerConversionTarget =
	'raster' | 'vector-path' | 'work-path' | 'pixel-art' | 'pattern' | 'mask-below'

/** Returns recommended conversion targets for a given source representation. */
export function getAvailableConversionTargets(
	from: LayerRepresentationKind
): LayerConversionTarget[] {
	const all: LayerConversionTarget[] = [
		'vector-path',
		'work-path',
		'raster',
		'pixel-art',
		'pattern',
		'mask-below'
	]
	return all.filter((target) => {
		if (target === 'raster' && from === 'raster') return true // allows Bake FX / Mask / 2x
		if (target === 'vector-path' && from === 'vector-path') return false
		if (target === 'work-path' && from === 'work-path') return false
		if (target === 'pattern' && from === 'pattern') return false
		return true
	})
}

/**
 * Parses an SVG `<path d="...">` command string (supporting M/m, L/l, H/h, V/v, C/c, S/s, Q/q, T/t,
 * Z/z) into a lossless editable cubic Bézier `VectorPathSpec`.
 */
export function parseSvgPathDToVectorSpec(d: string): VectorPathSpec | null {
	const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g)
	if (!tokens || tokens.length === 0) return null

	const subPaths: VectorSubPath[] = []
	let curNodes: VectorAnchorNode[] = []
	let curX = 0
	let curY = 0
	let startX = 0
	let startY = 0
	let prevCmd = ''
	let prevCtrlX = 0
	let prevCtrlY = 0
	let i = 0

	const isNum = (tok: string | undefined): boolean => tok !== undefined && !/^[a-zA-Z]$/.test(tok)
	const readNum = (): number => {
		const v = Number(tokens[i++])
		return Number.isFinite(v) ? v : 0
	}

	const flushSubPath = (closed: boolean) => {
		if (curNodes.length >= 2) {
			// If closed and last point duplicates first point, merge its incoming handle onto node 0
			if (closed && curNodes.length >= 3) {
				const first = curNodes[0]!
				const last = curNodes[curNodes.length - 1]!
				if (Math.hypot(first.x - last.x, first.y - last.y) < 0.75) {
					first.inX = last.inX
					first.inY = last.inY
					curNodes.pop()
				}
			}
			subPaths.push({ id: makeId('sub'), closed, nodes: curNodes })
		}
		curNodes = []
	}

	const ensureStartNode = () => {
		if (curNodes.length === 0) {
			curNodes.push({
				id: makeId('pt'),
				x: curX,
				y: curY,
				inX: 0,
				inY: 0,
				outX: 0,
				outY: 0,
				kind: 'corner'
			})
		}
	}

	const pushLineTo = (nx: number, ny: number) => {
		ensureStartNode()
		curX = nx
		curY = ny
		curNodes.push({
			id: makeId('pt'),
			x: nx,
			y: ny,
			inX: 0,
			inY: 0,
			outX: 0,
			outY: 0,
			kind: 'corner'
		})
	}

	const pushCubicTo = (
		c1x: number,
		c1y: number,
		c2x: number,
		c2y: number,
		nx: number,
		ny: number
	) => {
		ensureStartNode()
		const prev = curNodes[curNodes.length - 1]!
		prev.outX = c1x - prev.x
		prev.outY = c1y - prev.y
		const inX = c2x - nx
		const inY = c2y - ny
		curX = nx
		curY = ny
		prevCtrlX = c2x
		prevCtrlY = c2y
		curNodes.push({
			id: makeId('pt'),
			x: nx,
			y: ny,
			inX,
			inY,
			outX: 0,
			outY: 0,
			kind: 'corner'
		})
	}

	let cmd = ''
	while (i < tokens.length) {
		const tok = tokens[i]!
		if (/^[a-zA-Z]$/.test(tok)) {
			cmd = tok
			i++
		} else if (!cmd) {
			i++
			continue
		}

		const rel = cmd === cmd.toLowerCase()
		const upper = cmd.toUpperCase()

		if (upper === 'Z') {
			flushSubPath(true)
			curX = startX
			curY = startY
			prevCmd = 'Z'
			cmd = ''
			continue
		}

		if (upper === 'M') {
			if (!isNum(tokens[i])) break
			flushSubPath(false)
			const x = readNum() + (rel ? curX : 0)
			const y = readNum() + (rel ? curY : 0)
			curX = x
			curY = y
			startX = x
			startY = y
			curNodes = [
				{
					id: makeId('pt'),
					x,
					y,
					inX: 0,
					inY: 0,
					outX: 0,
					outY: 0,
					kind: 'corner'
				}
			]
			prevCmd = 'M'
			// Subsequent coordinate pairs after M/m are implicit L/l
			cmd = rel ? 'l' : 'L'
			continue
		}

		if (upper === 'L') {
			if (!isNum(tokens[i])) break
			const x = readNum() + (rel ? curX : 0)
			const y = readNum() + (rel ? curY : 0)
			pushLineTo(x, y)
			prevCmd = 'L'
			continue
		}

		if (upper === 'H') {
			if (!isNum(tokens[i])) break
			const x = readNum() + (rel ? curX : 0)
			pushLineTo(x, curY)
			prevCmd = 'H'
			continue
		}

		if (upper === 'V') {
			if (!isNum(tokens[i])) break
			const y = readNum() + (rel ? curY : 0)
			pushLineTo(curX, y)
			prevCmd = 'V'
			continue
		}

		if (upper === 'C') {
			if (!isNum(tokens[i])) break
			const c1x = readNum() + (rel ? curX : 0)
			const c1y = readNum() + (rel ? curY : 0)
			const c2x = readNum() + (rel ? curX : 0)
			const c2y = readNum() + (rel ? curY : 0)
			const x = readNum() + (rel ? curX : 0)
			const y = readNum() + (rel ? curY : 0)
			pushCubicTo(c1x, c1y, c2x, c2y, x, y)
			prevCmd = 'C'
			continue
		}

		if (upper === 'S') {
			if (!isNum(tokens[i])) break
			const c1x = prevCmd === 'C' || prevCmd === 'S' ? 2 * curX - prevCtrlX : curX
			const c1y = prevCmd === 'C' || prevCmd === 'S' ? 2 * curY - prevCtrlY : curY
			const c2x = readNum() + (rel ? curX : 0)
			const c2y = readNum() + (rel ? curY : 0)
			const x = readNum() + (rel ? curX : 0)
			const y = readNum() + (rel ? curY : 0)
			pushCubicTo(c1x, c1y, c2x, c2y, x, y)
			prevCmd = 'S'
			continue
		}

		if (upper === 'Q') {
			if (!isNum(tokens[i])) break
			const qx = readNum() + (rel ? curX : 0)
			const qy = readNum() + (rel ? curY : 0)
			const x = readNum() + (rel ? curX : 0)
			const y = readNum() + (rel ? curY : 0)
			// Exact degree elevation from quadratic to cubic Bézier
			const c1x = curX + (2 / 3) * (qx - curX)
			const c1y = curY + (2 / 3) * (qy - curY)
			const c2x = x + (2 / 3) * (qx - x)
			const c2y = y + (2 / 3) * (qy - y)
			pushCubicTo(c1x, c1y, c2x, c2y, x, y)
			prevCtrlX = qx
			prevCtrlY = qy
			prevCmd = 'Q'
			continue
		}

		if (upper === 'T') {
			if (!isNum(tokens[i])) break
			const qx = prevCmd === 'Q' || prevCmd === 'T' ? 2 * curX - prevCtrlX : curX
			const qy = prevCmd === 'Q' || prevCmd === 'T' ? 2 * curY - prevCtrlY : curY
			const x = readNum() + (rel ? curX : 0)
			const y = readNum() + (rel ? curY : 0)
			const c1x = curX + (2 / 3) * (qx - curX)
			const c1y = curY + (2 / 3) * (qy - curY)
			const c2x = x + (2 / 3) * (qx - x)
			const c2y = y + (2 / 3) * (qy - y)
			pushCubicTo(c1x, c1y, c2x, c2y, x, y)
			prevCtrlX = qx
			prevCtrlY = qy
			prevCmd = 'T'
			continue
		}

		if (upper === 'A') {
			// Consume elliptical arc parameters and approximate endpoint with straight segment
			if (!isNum(tokens[i])) break
			readNum() // rx
			readNum() // ry
			readNum() // rotation
			readNum() // largeArc
			readNum() // sweep
			const x = readNum() + (rel ? curX : 0)
			const y = readNum() + (rel ? curY : 0)
			pushLineTo(x, y)
			prevCmd = 'A'
			continue
		}

		// Unknown command: skip one token safely
		i++
	}

	flushSubPath(false)
	if (subPaths.length === 0) return null

	// Infer smooth vs symmetric anchor kinds from collinear tangents
	for (const sub of subPaths) {
		for (const node of sub.nodes) {
			const inL = Math.hypot(node.inX, node.inY)
			const outL = Math.hypot(node.outX, node.outY)
			if (inL > 0.5 && outL > 0.5) {
				const dot = (node.inX * node.outX + node.inY * node.outY) / (inL * outL)
				if (dot < -0.985) {
					node.kind = Math.abs(inL - outL) <= 1.5 ? 'symmetric' : 'smooth'
				}
			}
		}
	}

	return { subPaths, fillRule: 'evenodd' }
}

/**
 * Extracts all `<path d="...">` elements from an SVG markup string (e.g. procedural blob-creator
 * output) and combines them into a single editable `VectorPathSpec` scaled to `targetW x targetH`.
 */
export function extractVectorPathFromSvgMarkup(
	svgMarkup: string,
	targetW: number,
	targetH: number
): VectorPathSpec | null {
	const dMatches = Array.from(svgMarkup.matchAll(/<path\b[^>]*\bd=["']([^"']+)["']/gi))
	if (dMatches.length === 0) return null

	const vbMatch = svgMarkup.match(
		/viewBox=["']\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*["']/i
	)
	const vbX = vbMatch ? Number(vbMatch[1]) || 0 : 0
	const vbY = vbMatch ? Number(vbMatch[2]) || 0 : 0
	const vbW = vbMatch && Number(vbMatch[3]) > 0 ? Number(vbMatch[3]) : targetW
	const vbH = vbMatch && Number(vbMatch[4]) > 0 ? Number(vbMatch[4]) : targetH
	const sx = targetW / Math.max(1e-4, vbW)
	const sy = targetH / Math.max(1e-4, vbH)

	const allSubPaths: VectorSubPath[] = []
	for (const m of dMatches) {
		const parsed = parseSvgPathDToVectorSpec(m[1]!)
		if (!parsed) continue
		for (const sub of parsed.subPaths) {
			allSubPaths.push({
				...sub,
				nodes: sub.nodes.map((node) => ({
					...node,
					x: (node.x - vbX) * sx,
					y: (node.y - vbY) * sy,
					inX: node.inX * sx,
					inY: node.inY * sy,
					outX: node.outX * sx,
					outY: node.outY * sy
				}))
			})
		}
	}

	if (allSubPaths.length === 0) return null
	return { subPaths: allSubPaths, fillRule: 'evenodd' }
}
