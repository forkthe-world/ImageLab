import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { createBlankDocument } from '../demoProjects'
import { createDefaultProceduralSpec, renderProceduralSvgMarkup } from '../proceduralSvg'
import { buildDocumentSvgMarkup } from '../svgParser'
import {
	applyMatrixToPoint,
	computeVectorNodeBounds,
	computeVectorSceneStats,
	cubicTightBounds,
	evalCubic,
	fitCubicSubPathToPolyline,
	flattenVectorSceneToRegions,
	importSvgMarkupToVectorScene,
	invertMatrix,
	multiplyMatrix,
	parseSvgTransformAttr,
	rotateMatrix,
	serializeVectorSceneToSvg,
	shapeSpecToVectorScene,
	translateMatrix
} from '../vector'
import { parseSvgMarkupToVectorRegions, parseSvgPathDToSubPaths } from '../vectorTrace'

describe('Core Vector Engine — Matrix2D & Bezier Kernel', () => {
	it('composes, inverts, and parses SVG transform attributes accurately', () => {
		const m = parseSvgTransformAttr('translate(100, 50) rotate(90) scale(2, 3)')
		const inv = invertMatrix(m)
		assert.ok(inv, 'matrix must be invertible')
		const p = applyMatrixToPoint(m, 10, 5)
		const back = applyMatrixToPoint(inv, p.x, p.y)
		assert.ok(Math.abs(back.x - 10) < 1e-6)
		assert.ok(Math.abs(back.y - 5) < 1e-6)

		const rotPivot = rotateMatrix(90, 50, 50)
		const rp = applyMatrixToPoint(rotPivot, 60, 50)
		assert.ok(Math.abs(rp.x - 50) < 1e-6)
		assert.ok(Math.abs(rp.y - 60) < 1e-6)

		const prod = multiplyMatrix(translateMatrix(10, 20), translateMatrix(-10, -20))
		assert.ok(Math.abs(prod[4]) < 1e-6 && Math.abs(prod[5]) < 1e-6)
	})

	it('computes exact analytic tight bounding box for overshooting cubic Béziers', () => {
		// Control points pull curve well above y=0 (endpoints both at y=100)
		const b = cubicTightBounds(
			{ x: 0, y: 100 },
			{ x: 0, y: 0 },
			{ x: 100, y: 0 },
			{ x: 100, y: 100 }
		)
		assert.equal(b.minX, 0)
		assert.equal(b.maxX, 100)
		assert.equal(b.maxY, 100)
		// Exact midpoint extrema y(0.5) = 0.125*100 + 0.375*0 + 0.375*0 + 0.125*100 = 25
		assert.ok(Math.abs(b.minY - 25) < 1e-6, `Expected tight minY=25, got ${b.minY}`)
	})

	it('fits smooth minimal cubic Béziers to a dense circle polyline via Schneider fitter', () => {
		const pts = Array.from({ length: 64 }, (_, i) => {
			const a = (i / 64) * Math.PI * 2
			return { x: 100 + Math.cos(a) * 50, y: 100 + Math.sin(a) * 50 }
		})
		const sub = fitCubicSubPathToPolyline(pts, true, 1.0)
		assert.equal(sub.closed, true)
		assert.ok(
			sub.nodes.length <= 12,
			`Expected compact Bezier fit (<=12 anchors), got ${sub.nodes.length}`
		)
		const hasHandles = sub.nodes.some((n) => Math.hypot(n.outX, n.outY) > 2)
		assert.equal(hasHandles, true)
	})
})

describe('Core Vector Engine — True DOM SVG Codec & TC-P4-035 Regression', () => {
	it('ignores <defs>/<clipPath> geometry and honors nested <g transform> on Bauhaus procedural SVG', () => {
		const spec = createDefaultProceduralSpec('bauhaus', { seed: 'qa-bauhaus-1' })
		const rawSvg = renderProceduralSvgMarkup(spec, 666, 666)
		const scene = importSvgMarkupToVectorScene(rawSvg, 666, 666, 'procedural')
		const stats = computeVectorSceneStats(scene)
		assert.ok(stats.nodeCount >= 8, `Expected multiple Bauhaus shapes, got ${stats.nodeCount}`)

		const bounds = computeVectorNodeBounds(scene.root)
		assert.ok(bounds, 'Scene must have valid bounding box')
		const spanW = bounds.maxX - bounds.minX
		const spanH = bounds.maxY - bounds.minY
		// Regression guard for TC-P4-035 (previously collapsed into 127x127 top-left corner!)
		assert.ok(
			spanW > 450 && spanH > 450,
			`Expected Bauhaus shapes distributed across 666x666 frame, got ${spanW.toFixed(1)}x${spanH.toFixed(1)}`
		)

		// Also verify legacy region helper preserves exact transformed layout
		const regions = parseSvgMarkupToVectorRegions(rawSvg, 666, 666)
		assert.ok(regions.length >= 8)
		const maxX = Math.max(
			...regions.flatMap((r) => r.path.subPaths.flatMap((s) => s.nodes.map((n) => n.x)))
		)
		assert.ok(maxX > 450, `Flattened regions must not collapse to top-left corner (maxX=${maxX})`)
	})

	it('converts SVG elliptical arcs (A/a, quarter-circles, semicircles & glued flags) to exact cubic Béziers', () => {
		// Quarter circle radius 100 from (100, 0) -> (0, 100) centered at (0, 0)
		const quarter = parseSvgPathDToSubPaths('M 0 0 L 100 0 A 100 100 0 0 1 0 100 Z')
		assert.equal(quarter.length, 1)
		const qNodes = quarter[0]!.nodes
		// Node 1 is (100, 0) with outgoing handle curving downward; Node 2 is (0, 100) with incoming handle
		const n1 = qNodes[1]!
		const n2 = qNodes[2]!
		assert.ok(Math.hypot(n1.outX, n1.outY) > 40, 'Quarter circle arc must emit real cubic handle')
		const mid = evalCubic(
			{ x: n1.x, y: n1.y },
			{ x: n1.x + n1.outX, y: n1.y + n1.outY },
			{ x: n2.x + n2.inX, y: n2.y + n2.inY },
			{ x: n2.x, y: n2.y },
			0.5
		)
		const radiusAtMid = Math.hypot(mid.x, mid.y)
		assert.ok(
			Math.abs(radiusAtMid - 100) < 0.25,
			`Expected midpoint on r=100 circle, got r=${radiusAtMid.toFixed(3)}`
		)

		// Semicircle arch with glued flags "a50 50 0 01100 0" (180 deg => split into two 90 deg cubics!)
		const semi = parseSvgPathDToSubPaths('M 0 50 a50 50 0 01100 0 Z')
		assert.equal(semi.length, 1)
		assert.ok(
			semi[0]!.nodes.length >= 3,
			'180° semicircle must emit apex node and two cubic segments'
		)
		const minY = Math.min(...semi[0]!.nodes.map((n) => n.y))
		assert.ok(Math.abs(minY - 0) < 0.5, `Expected semicircle apex at y=0, got ${minY}`)
	})

	it('never leaks <clipPath> rects from <defs> as visible shapes and preserves gradients + <use>', () => {
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
			<defs>
				<clipPath id="clip1"><rect x="0" y="0" width="200" height="200"/></clipPath>
				<linearGradient id="g1" x1="0%" y1="0%" x2="100%" y2="0%">
					<stop offset="0%" stop-color="#c4681e"/>
					<stop offset="100%" stop-color="#201815"/>
				</linearGradient>
				<circle id="dot" cx="10" cy="10" r="8" fill="#1e7ac4"/>
			</defs>
			<g clip-path="url(#clip1)" transform="translate(40 30)">
				<rect x="0" y="0" width="80" height="60" rx="8" fill="url(#g1)"/>
				<use href="#dot" x="100" y="50"/>
			</g>
		</svg>`

		const scene = importSvgMarkupToVectorScene(svg, 200, 200)
		const stats = computeVectorSceneStats(scene)
		assert.equal(
			stats.nodeCount,
			2,
			'Only rect + <use> circle should be visible (not clipPath rect!)'
		)

		const regions = flattenVectorSceneToRegions(scene)
		assert.equal(regions.length, 2)
		// First rect translated by (40, 30)
		const rectXs = regions[0]!.path.subPaths[0]!.nodes.map((n) => n.x)
		assert.ok(Math.abs(Math.min(...rectXs) - 40) < 1e-3)
		assert.ok(Math.abs(Math.max(...rectXs) - 120) < 1e-3)
		// <use href="#dot" x="100" y="50"/> inside translate(40,30) => center at (150, 90)
		const dotXs = regions[1]!.path.subPaths[0]!.nodes.map((n) => n.x)
		assert.ok(Math.abs((Math.min(...dotXs) + Math.max(...dotXs)) * 0.5 - 150) < 1e-2)
	})

	it('exports true inline SVG markup (zero <image data:image/svg+xml> wrapping) and round-trips cleanly', () => {
		const doc = createBlankDocument('Vector Export Test', '4:3', '1K')
		const scene = shapeSpecToVectorScene({
			kind: 'star',
			width: 240,
			height: 240,
			fillColor: '#c4681e',
			fillColor2: '#201815',
			useGradient: true,
			gradientAngle: 45,
			strokeColor: '#201815',
			strokeWidth: 4,
			sides: 5
		})
		doc.layers.push({
			id: 'vec-star',
			name: 'Copper Star',
			kind: 'svg',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 120,
			y: 80,
			width: 240,
			height: 240,
			scaleX: 1,
			scaleY: 1,
			rotation: 15,
			zDepth: 0.2,
			vectorScene: scene,
			svgMarkup: serializeVectorSceneToSvg(scene),
			maskInverted: false,
			maskFeather: 0,
			adjustments: {
				exposure: 0,
				contrast: 0,
				saturation: 0,
				temperature: 0,
				tint: 0,
				vignette: 0
			},
			perception: {}
		})

		const exported = buildDocumentSvgMarkup(doc)
		assert.equal(
			exported.includes('data:image/svg+xml'),
			false,
			'Exported SVG must emit real inline <path>/<g>, never embedded <image data:image/svg+xml>'
		)
		assert.ok(exported.includes('<path '), 'Exported SVG must contain inline <path> geometry')
		assert.ok(exported.includes('<linearGradient '), 'Exported SVG must emit inline gradient defs')

		const reimported = importSvgMarkupToVectorScene(exported, 800, 600)
		assert.ok(computeVectorSceneStats(reimported).pathCount >= 1)
	})

	it('persists Layer.vectorScene losslessly through .imagelab ZIP save/load with SHA-256 verification', async () => {
		const doc = createBlankDocument('Vector ILB Test', '1:1', '1K')
		const scene = shapeSpecToVectorScene({
			kind: 'ellipse',
			width: 180,
			height: 180,
			fillColor: '#c4681e',
			strokeColor: '#201815',
			strokeWidth: 3
		})
		doc.layers.push({
			id: 'vec-circle',
			name: 'Circle',
			kind: 'svg',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 100,
			y: 100,
			width: 180,
			height: 180,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.2,
			vectorScene: scene,
			maskInverted: false,
			maskFeather: 0,
			adjustments: {
				exposure: 0,
				contrast: 0,
				saturation: 0,
				temperature: 0,
				tint: 0,
				vignette: 0
			},
			perception: {}
		})

		const zipBytes = await saveProjectContainer(doc)
		const loaded = await loadProjectContainer(zipBytes)
		const loadedLayer = loaded.layers.find((l) => l.id === 'vec-circle')
		assert.ok(loadedLayer?.vectorScene, 'vectorScene must survive .imagelab ZIP round-trip')
		assert.equal(loadedLayer.vectorScene.version, 1)
		assert.equal(computeVectorSceneStats(loadedLayer.vectorScene).pathCount, 1)
	})
})
