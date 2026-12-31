// Adobe Illustrator (.ai) Format Sniffer & Legacy PostScript (.ai v3–v8) Parser
// -----------------------------------------------------------------------------
// Zero-DOM sniffer classifying modern PDF-compatible .ai, Illustrator CC "saved without PDF"
// stubs, and legacy PostScript-only .ai (%!PS-Adobe-) files—plus a clean pure-TS vector
// parser for legacy PostScript .ai paths, CMYK/RGB/Gray fills & strokes, and %AI5_BeginLayer.

import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { createCustomDocument, stripFileExtension } from '../documentFactory'
import { detId, makeId } from '../id'
import { pickClosestAspectRatio } from '../perceptionAlign'
import type {
	Layer,
	StudioDocument,
	VectorAnchorNode,
	VectorPathSpec,
	VectorSubPath
} from '../types'
import { IDENTITY_MATRIX } from './matrix2d'
import { reframeVectorSceneLayer, syncVectorSceneLayerFields } from './vectorSelection'
import type {
	VectorAppearance,
	VectorFillEntry,
	VectorGroupNode,
	VectorNode,
	VectorPathNode,
	VectorScene,
	VectorStrokeCap,
	VectorStrokeEntry,
	VectorStrokeJoin
} from './vectorTypes'

export const AI_FILE_ACCEPT = '.ai'

export type AiFileFormatKind = 'pdf-compatible' | 'cc-no-pdf-stub' | 'legacy-postscript' | 'unknown'

export function isAiFileName(filename: string): boolean {
	return filename.trim().toLowerCase().endsWith('.ai')
}

function bytesToLatin1Prefix(bytes: Uint8Array, maxBytes = 65536): string {
	const limit = Math.min(bytes.length, maxBytes)
	let out = ''
	const chunk = 16384
	for (let i = 0; i < limit; i += chunk) {
		out += String.fromCharCode(...bytes.subarray(i, Math.min(limit, i + chunk)))
	}
	return out
}

/**
 * Inspects magic bytes and Illustrator markers to route `.ai` files cleanly:
 * - `%PDF-` -> modern PDF-compatible Illustrator file (95%+ of `.ai` files since CS)
 * - `%PDF-` + `"saved without PDF Content"` -> modern CC file saved with PDF compat unchecked
 * - `%!PS-Adobe-` -> legacy PostScript-only Illustrator file (AI v3–v8)
 */
export function sniffAiFormat(bytes: Uint8Array): AiFileFormatKind {
	if (bytes.length < 8) return 'unknown'
	const head = bytesToLatin1Prefix(bytes, 16384)
	if (head.includes('%PDF-')) {
		// Check first & last 64KB for Adobe's explicit no-PDF-content stub text
		const tailStart = Math.max(0, bytes.length - 65536)
		const tail = bytesToLatin1Prefix(bytes.subarray(tailStart), 65536)
		const sample = `${head}\n${tail}`
		if (/saved without PDF Content/i.test(sample) || /Create PDF Compatible File/i.test(sample)) {
			return 'cc-no-pdf-stub'
		}
		return 'pdf-compatible'
	}
	if (head.startsWith('%!PS-Adobe-') || head.includes('%%Creator: Adobe Illustrator')) {
		return 'legacy-postscript'
	}
	return 'unknown'
}

function clamp255(n: number): number {
	return Math.max(0, Math.min(255, Math.round(n)))
}

function rgb01ToHex(r: number, g: number, b: number): string {
	const hr = clamp255(r * 255)
		.toString(16)
		.padStart(2, '0')
	const hg = clamp255(g * 255)
		.toString(16)
		.padStart(2, '0')
	const hb = clamp255(b * 255)
		.toString(16)
		.padStart(2, '0')
	return `#${hr}${hg}${hb}`
}

function cmyk01ToHex(c: number, m: number, y: number, k: number): string {
	const r = (1 - Math.max(0, Math.min(1, c))) * (1 - Math.max(0, Math.min(1, k)))
	const g = (1 - Math.max(0, Math.min(1, m))) * (1 - Math.max(0, Math.min(1, k)))
	const b = (1 - Math.max(0, Math.min(1, y))) * (1 - Math.max(0, Math.min(1, k)))
	return rgb01ToHex(r, g, b)
}

function parseAiLayerName(line: string): string | null {
	// Matches `%AI5_BeginLayer` followed by `1 1 1 1 0 0 0 79 128 255 Lb` then `(Layer Name) Ln`
	const m = line.match(/^\((.*)\)\s+Ln\b/)
	if (!m) return null
	return m[1]!.replace(/\\\(/g, '(').replace(/\\\)/g, ')').replace(/\\\\/g, '\\').trim() || null
}

/**
 * Pure-TS vector parser for legacy PostScript-only `.ai` files (`%!PS-Adobe-3.0`).
 * Extracts bounding box, named `%AI5_BeginLayer` layers, cubic Bézier paths (`m/l/c/v/y`),
 * CMYK/RGB/Gray fills & strokes, line width/cap/join, and builds an editable `StudioDocument`.
 */
export function parseLegacyAiPostScript(
	bytes: Uint8Array,
	sourceFileName: string,
	dpi = 150
): StudioDocument {
	const text = bytesToLatin1Prefix(bytes, Math.min(bytes.length, 16 * 1024 * 1024))
	const lines = text.split(/\r?\n/)

	// 1. Parse BoundingBox (in PDF points, bottom-left origin)
	let minX = 0
	let minY = 0
	let maxX = 595.28
	let maxY = 841.89
	for (const raw of lines) {
		const m = raw.match(
			/^%%(?:HiRes)?BoundingBox:\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/
		)
		if (m) {
			const a = Number(m[1])
			const b = Number(m[2])
			const c = Number(m[3])
			const d = Number(m[4])
			if ([a, b, c, d].every(Number.isFinite) && c > a && d > b) {
				minX = a
				minY = b
				maxX = c
				maxY = d
				if (raw.startsWith('%%HiResBoundingBox:')) break
			}
		}
	}

	const scale = Math.max(1, dpi) / 72
	const docW = Math.max(32, Math.min(8192, Math.round((maxX - minX) * scale)))
	const docH = Math.max(32, Math.min(8192, Math.round((maxY - minY) * scale)))
	const ptToArt = (px: number, py: number): [number, number] => [
		(px - minX) * scale,
		(maxY - py) * scale
	]

	let fillColor: string | null = '#000000'
	let strokeColor: string | null = '#000000'
	let lineWidth = 1
	let lineCap: VectorStrokeCap = 'butt'
	let lineJoin: VectorStrokeJoin = 'miter'

	interface LayerBucket {
		name: string
		visible: boolean
		nodes: VectorNode[]
	}
	const buckets: LayerBucket[] = []
	let activeBucket: LayerBucket | null = null
	const ensureBucket = () => {
		if (!activeBucket) {
			activeBucket = { name: 'Layer 1', visible: true, nodes: [] }
			buckets.push(activeBucket)
		}
		return activeBucket
	}

	let curNodes: VectorAnchorNode[] = []
	let curSubPaths: VectorSubPath[] = []
	let curX = 0
	let curY = 0
	let pathIdx = 0

	const flushSubPath = (closed: boolean) => {
		if (curNodes.length >= 2) {
			const nodes = curNodes.slice()
			if (closed && nodes.length >= 3) {
				const f = nodes[0]!
				const l = nodes[nodes.length - 1]!
				if (Math.hypot(f.x - l.x, f.y - l.y) < 0.25) {
					f.inX = l.inX
					f.inY = l.inY
					nodes.pop()
				}
			}
			curSubPaths.push({ id: makeId('sp'), closed, nodes })
		}
		curNodes = []
	}

	const commitPainted = (doFill: boolean, doStroke: boolean, closed: boolean) => {
		flushSubPath(closed)
		if (curSubPaths.length === 0) return
		const fills: VectorFillEntry[] = []
		const strokes: VectorStrokeEntry[] = []
		if (doFill && fillColor) {
			fills.push({
				id: makeId('fill'),
				visible: true,
				paint: { kind: 'solid', color: fillColor },
				opacity: 1,
				blendMode: 'normal'
			})
		}
		if (doStroke && strokeColor && lineWidth > 0) {
			strokes.push({
				id: makeId('str'),
				visible: true,
				paint: { kind: 'solid', color: strokeColor },
				width: Math.max(0.25, Number((lineWidth * scale).toFixed(2))),
				opacity: 1,
				blendMode: 'normal',
				align: 'center',
				cap: lineCap,
				join: lineJoin,
				miterLimit: 10
			})
		}
		if (fills.length > 0 || strokes.length > 0) {
			const appearance: VectorAppearance = { fills, strokes }
			const pathSpec: VectorPathSpec = {
				subPaths: curSubPaths,
				fillRule: 'nonzero',
				strokeLinecap: lineCap,
				strokeLinejoin: lineJoin
			}
			const node: VectorPathNode = {
				type: 'path',
				id: makeId('vpath'),
				name: `Path ${++pathIdx}`,
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				transform: IDENTITY_MATRIX,
				path: pathSpec,
				appearance
			}
			ensureBucket().nodes.push(node)
		}
		curSubPaths = []
	}

	for (const raw of lines) {
		const line = raw.trim()
		if (!line) continue
		if (line.startsWith('%AI5_BeginLayer')) {
			activeBucket = { name: `Layer ${buckets.length + 1}`, visible: true, nodes: [] }
			buckets.push(activeBucket)
			continue
		}
		if (line.startsWith('%AI5_EndLayer')) {
			activeBucket = null
			continue
		}
		if (line.startsWith('%')) continue

		const layerName = parseAiLayerName(line)
		if (layerName) {
			ensureBucket().name = layerName
			continue
		}

		// Layer visibility flags: `visible preview enabled ... Lb`
		const lbMatch = line.match(/^([01])\s+[01]\s+[01]\s+.*\bLb$/)
		if (lbMatch) {
			ensureBucket().visible = lbMatch[1] === '1'
			continue
		}

		const tokens = line.split(/\s+/)
		const op = tokens[tokens.length - 1]
		const nums = tokens.slice(0, -1).map(Number)

		if (op === 'm' && nums.length >= 2) {
			if (curNodes.length >= 2) flushSubPath(false)
			const [ax, ay] = ptToArt(nums[0]!, nums[1]!)
			curNodes = [
				{
					id: makeId('pt'),
					x: ax,
					y: ay,
					inX: 0,
					inY: 0,
					outX: 0,
					outY: 0,
					kind: 'corner'
				}
			]
			curX = ax
			curY = ay
		} else if ((op === 'l' || op === 'L') && nums.length >= 2) {
			const [ax, ay] = ptToArt(nums[0]!, nums[1]!)
			curNodes.push({
				id: makeId('pt'),
				x: ax,
				y: ay,
				inX: 0,
				inY: 0,
				outX: 0,
				outY: 0,
				kind: 'corner'
			})
			curX = ax
			curY = ay
		} else if ((op === 'c' || op === 'C') && nums.length >= 6) {
			const [p1x, p1y] = ptToArt(nums[0]!, nums[1]!)
			const [p2x, p2y] = ptToArt(nums[2]!, nums[3]!)
			const [ax, ay] = ptToArt(nums[4]!, nums[5]!)
			if (curNodes.length > 0) {
				const prev = curNodes[curNodes.length - 1]!
				prev.outX = p1x - prev.x
				prev.outY = p1y - prev.y
			}
			curNodes.push({
				id: makeId('pt'),
				x: ax,
				y: ay,
				inX: p2x - ax,
				inY: p2y - ay,
				outX: 0,
				outY: 0,
				kind: op === 'c' ? 'smooth' : 'corner'
			})
			curX = ax
			curY = ay
		} else if ((op === 'v' || op === 'V') && nums.length >= 4) {
			// Cubic curve where first control point equals current point
			const [p2x, p2y] = ptToArt(nums[0]!, nums[1]!)
			const [ax, ay] = ptToArt(nums[2]!, nums[3]!)
			curNodes.push({
				id: makeId('pt'),
				x: ax,
				y: ay,
				inX: p2x - ax,
				inY: p2y - ay,
				outX: 0,
				outY: 0,
				kind: 'corner'
			})
			curX = ax
			curY = ay
		} else if ((op === 'y' || op === 'Y') && nums.length >= 4) {
			// Cubic curve where second control point equals end point
			const [p1x, p1y] = ptToArt(nums[0]!, nums[1]!)
			const [ax, ay] = ptToArt(nums[2]!, nums[3]!)
			if (curNodes.length > 0) {
				const prev = curNodes[curNodes.length - 1]!
				prev.outX = p1x - prev.x
				prev.outY = p1y - prev.y
			}
			curNodes.push({
				id: makeId('pt'),
				x: ax,
				y: ay,
				inX: 0,
				inY: 0,
				outX: 0,
				outY: 0,
				kind: 'corner'
			})
			curX = ax
			curY = ay
		} else if (op === 'k' && nums.length >= 4) {
			fillColor = cmyk01ToHex(nums[0]!, nums[1]!, nums[2]!, nums[3]!)
		} else if (op === 'K' && nums.length >= 4) {
			strokeColor = cmyk01ToHex(nums[0]!, nums[1]!, nums[2]!, nums[3]!)
		} else if (op === 'Xa' && nums.length >= 3) {
			fillColor = rgb01ToHex(nums[0]!, nums[1]!, nums[2]!)
		} else if (op === 'XA' && nums.length >= 3) {
			strokeColor = rgb01ToHex(nums[0]!, nums[1]!, nums[2]!)
		} else if (op === 'g' && nums.length >= 1) {
			fillColor = rgb01ToHex(nums[0]!, nums[0]!, nums[0]!)
		} else if (op === 'G' && nums.length >= 1) {
			strokeColor = rgb01ToHex(nums[0]!, nums[0]!, nums[0]!)
		} else if (op === 'w' && nums.length >= 1 && Number.isFinite(nums[0])) {
			lineWidth = Math.max(0, nums[0]!)
		} else if (op === 'J' && nums.length >= 1) {
			lineCap = nums[0] === 1 ? 'round' : nums[0] === 2 ? 'square' : 'butt'
		} else if (op === 'j' && nums.length >= 1) {
			lineJoin = nums[0] === 1 ? 'round' : nums[0] === 2 ? 'bevel' : 'miter'
		} else if (op === 'f' || op === 'F') {
			commitPainted(true, false, op === 'f')
		} else if (op === 's' || op === 'S') {
			commitPainted(false, true, op === 's')
		} else if (op === 'b' || op === 'B') {
			commitPainted(true, true, op === 'b')
		} else if (op === 'n' || op === 'N') {
			curNodes = []
			curSubPaths = []
		}
		void curX
		void curY
	}

	const docName = stripFileExtension(sourceFileName)
	const baseDoc = createCustomDocument({
		name: docName,
		width: docW,
		height: docH,
		dpi,
		backgroundColor: '#ffffff'
	})

	const layers: Layer[] = []
	for (let i = 0; i < buckets.length; i++) {
		const b = buckets[i]!
		if (b.nodes.length === 0) continue
		const root: VectorGroupNode = {
			type: 'group',
			id: makeId('vroot'),
			name: b.name,
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			transform: IDENTITY_MATRIX,
			children: b.nodes
		}
		const scene: VectorScene = {
			version: 1,
			viewBox: { x: 0, y: 0, width: docW, height: docH },
			root,
			sourceKind: 'ai-svg'
		}
		const baseLayer: Layer = {
			id: makeId('vec'),
			name: b.name,
			kind: 'svg',
			visible: b.visible,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: docW,
			height: docH,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: Number((0.48 - Math.min(0.3, i * 0.02)).toFixed(3)),
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {},
			...syncVectorSceneLayerFields(scene)
		}
		layers.push(reframeVectorSceneLayer(baseLayer, scene, 4))
	}

	const selectedLayerId = layers[0]?.id ?? null
	const nextDoc: StudioDocument = {
		...baseDoc,
		id: detId('doc', `${docName}-ai-${Date.now()}`),
		aspectRatio: pickClosestAspectRatio(docW, docH).aspectRatio,
		dpi,
		layers,
		selectedLayerId,
		modifiedAt: Date.now()
	}
	nextDoc.history = [
		{
			id: makeId('op'),
			label: `Import Illustrator (${layers.length} layers)`,
			kind: 'import',
			timestamp: new Date().toISOString(),
			snapshot: {
				width: nextDoc.width,
				height: nextDoc.height,
				dpi: nextDoc.dpi,
				aspectRatio: nextDoc.aspectRatio,
				backgroundColor: nextDoc.backgroundColor,
				layers: structuredClone(layers),
				selectedLayerId,
				relight: structuredClone(nextDoc.relight),
				depthFx: structuredClone(nextDoc.depthFx)
			}
		}
	]
	nextDoc.historyIndex = 0
	return nextDoc
}

/**
 * Classifies `.ai` bytes cleanly and dispatches legacy PostScript `.ai` directly to editable
 * `VectorScene` layers while routing modern PDF-compatible / CC-stub `.ai` files into `PdfImportDialog`.
 */
export function dispatchAiImportBytes(
	name: string,
	bytes: Uint8Array,
	handlers: {
		onDocument: (doc: StudioDocument, toastMessage: string) => void
		onOpenPdfDialog: () => void
		onError: (message: string) => void
	}
): void {
	const kind = sniffAiFormat(bytes)
	if (kind === 'legacy-postscript') {
		try {
			const doc = parseLegacyAiPostScript(bytes, name)
			handlers.onDocument(
				doc,
				`Imported Illustrator ${name} (${doc.layers.length} layer${doc.layers.length > 1 ? 's' : ''})`
			)
		} catch (err) {
			handlers.onError(
				err instanceof Error ? err.message : 'Failed to parse legacy Illustrator file'
			)
		}
		return
	}
	if (kind === 'unknown') {
		handlers.onError(`Unsupported Illustrator file format: ${name}`)
		return
	}
	handlers.onOpenPdfDialog()
}
