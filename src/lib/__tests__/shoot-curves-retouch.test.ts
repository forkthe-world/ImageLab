// Unit Tests: Shoot Darkroom 1D-LUT Tone Curves, $0 Retouch Brushes & Client Proof ZIP
// ------------------------------------------------------------------------------------
// Description: Verifies Fritsch-Carlson monotonic cubic spline LUTs, darkroom curve grading,
// Spot Heal blemish removal & byte-preservation, Clone Stamp, OKLab Dodge/Burn/Sponge,
// and offline HTML + ZIP Client Proof Sheet generation.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import { CURATED_DARKROOM_PRESETS, evaluateDarkroomRgb } from '../darkroomMath'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { srgbPixelToOklab } from '../oklabPalette'
import type { RgbaBuffer } from '../pixelPipeline'
import { applyCloneStampDab, applySpotHealDab, applyToneBrushDab } from '../retouchEngine'
import { buildClientProofHtml, buildShootProofZip } from '../shootProofExport'
import {
	buildCombinedRgbaCurveLut,
	createIdentityToneCurveSet,
	evaluateChannelCurveLut,
	isDefaultToneCurveSet,
	TONE_CURVE_PRESETS
} from '../toneCurve'

describe('toneCurve & darkroomMath — Monotonic Cubic Hermite 1D-LUT Engine', () => {
	it('produces an exact 0..255 identity LUT for default curves and zero-overshoot monotonic splines', () => {
		const idCurves = createIdentityToneCurveSet()
		assert.equal(isDefaultToneCurveSet(idCurves), true)

		const rgbaLut = buildCombinedRgbaCurveLut(idCurves)
		assert.equal(rgbaLut.length, 1024)
		for (let i = 0; i < 256; i++) {
			assert.equal(rgbaLut[i * 4], i)
			assert.equal(rgbaLut[i * 4 + 1], i)
			assert.equal(rgbaLut[i * 4 + 2], i)
			assert.equal(rgbaLut[i * 4 + 3], 255)
		}

		// Steep S-curve with flat toe/shoulder must stay monotonically non-decreasing without ringing
		const steep = evaluateChannelCurveLut([
			{ x: 0, y: 0.05 },
			{ x: 0.15, y: 0.05 },
			{ x: 0.5, y: 0.55 },
			{ x: 0.85, y: 0.96 },
			{ x: 1, y: 0.96 }
		])
		for (let i = 1; i < 256; i++) {
			assert.ok(
				steep[i]! >= steep[i - 1]! - 1e-5,
				`Expected monotonic spline at ${i}: ${steep[i]} < ${steep[i - 1]}`
			)
			assert.ok(steep[i]! >= 0 && steep[i]! <= 1)
		}

		// Single midpoint drag produces a smooth Photoshop-style bowed spline from (0,0) to (1,1)
		const bowed = evaluateChannelCurveLut([
			{ x: 0, y: 0 },
			{ x: 0.5, y: 0.25 },
			{ x: 1, y: 1 }
		])
		assert.ok(Math.abs(bowed[0]! - 0) < 1e-4)
		assert.ok(Math.abs(bowed[128]! - 0.25) < 0.01)
		assert.ok(Math.abs(bowed[255]! - 1) < 1e-4)
		// Smooth parabolic bow (not piecewise-linear 0.125 / 0.625)
		assert.ok(bowed[64]! < 0.11, `Expected smooth toe bow < 0.11, got ${bowed[64]}`)
		assert.ok(bowed[191]! < 0.59, `Expected smooth shoulder bow < 0.59, got ${bowed[191]}`)
		for (let i = 1; i < 256; i++) {
			assert.ok(bowed[i]! >= bowed[i - 1]! - 1e-5)
		}

		// Moving first & last handles clamps black/white points cleanly
		const movedEnds = evaluateChannelCurveLut([
			{ x: 0.12, y: 0.04 },
			{ x: 0.88, y: 0.94 }
		])
		assert.ok(Math.abs(movedEnds[0]! - 0.04) < 1e-4)
		assert.ok(Math.abs(movedEnds[20]! - 0.04) < 1e-4)
		assert.ok(Math.abs(movedEnds[240]! - 0.94) < 1e-4)
		assert.ok(Math.abs(movedEnds[255]! - 0.94) < 1e-4)

		// Matte Film preset lifts black point > 0 and lowers peak white < 255
		const matteLut = buildCombinedRgbaCurveLut(TONE_CURVE_PRESETS['matte-film'].curves)
		assert.equal(isDefaultToneCurveSet(TONE_CURVE_PRESETS['matte-film'].curves), false)
		assert.ok(matteLut[0]! >= 12, `Expected lifted matte black, got ${matteLut[0]}`)
		assert.ok(matteLut[255 * 4]! <= 248, `Expected rolled-off white, got ${matteLut[255 * 4]}`)
	})

	it('integrates ToneCurveSet into evaluateDarkroomRgb and ships 4 curated Darkroom Looks', () => {
		assert.equal(CURATED_DARKROOM_PRESETS.length, 4)
		const baseMid: [number, number, number] = [0.22, 0.22, 0.22]
		const ungraded = evaluateDarkroomRgb(baseMid, DEFAULT_ADJUSTMENTS)
		const contrastGraded = evaluateDarkroomRgb(baseMid, {
			...DEFAULT_ADJUSTMENTS,
			curves: TONE_CURVE_PRESETS['high-contrast'].curves
		})
		// High-contrast S-curve pulls 0.22 shadow toe darker than linear
		assert.ok(contrastGraded[0] < ungraded[0] - 0.03)
	})
})

describe('retouchEngine — $0 Spot Heal, Clone Stamp & OKLab Dodge/Burn/Sponge', () => {
	it('Spot Heal removes a dark blemish inside a gradient background while byte-preserving outside pixels', () => {
		const w = 48
		const h = 48
		const data = new Uint8ClampedArray(w * h * 4)
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				const idx = (y * w + x) * 4
				data[idx] = 200 + Math.round((x / w) * 30)
				data[idx + 1] = 185
				data[idx + 2] = 170
				data[idx + 3] = 255
			}
		}
		const untouchedRef = new Uint8ClampedArray(data)

		// Stamp a dark dust blemish at (24, 24) radius 2
		for (let y = 22; y <= 26; y++) {
			for (let x = 22; x <= 26; x++) {
				const idx = (y * w + x) * 4
				data[idx] = 25
				data[idx + 1] = 20
				data[idx + 2] = 18
			}
		}

		const buf: RgbaBuffer = { width: w, height: h, data }
		const changed = applySpotHealDab(buf, 24, 24, 6, 0.55)
		assert.equal(changed, true)

		// Center of blemish (24, 24) healed back near surrounding ~215 R value!
		const centerIdx = (24 * w + 24) * 4
		assert.ok(
			buf.data[centerIdx]! > 180,
			`Expected healed center R > 180, got ${buf.data[centerIdx]}`
		)

		// Every pixel outside radius 7 must remain strictly bit-identical!
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				if (Math.hypot(x - 24, y - 24) > 7) {
					const idx = (y * w + x) * 4
					assert.equal(buf.data[idx], untouchedRef[idx])
					assert.equal(buf.data[idx + 1], untouchedRef[idx + 1])
					assert.equal(buf.data[idx + 2], untouchedRef[idx + 2])
					assert.equal(buf.data[idx + 3], untouchedRef[idx + 3])
				}
			}
		}
	})

	it('Spot Heal preserves transparent RGBA exterior pixels without injecting opaque noise', () => {
		const w = 48
		const h = 48
		const data = new Uint8ClampedArray(w * h * 4)
		// Left half opaque warm stone, right half transparent (alpha=0)
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < 24; x++) {
				const idx = (y * w + x) * 4
				data[idx] = 190
				data[idx + 1] = 150
				data[idx + 2] = 120
				data[idx + 3] = 255
			}
		}
		// Blemish right inside the opaque edge
		const bIdx = (24 * w + 21) * 4
		data[bIdx] = 20
		data[bIdx + 1] = 15
		data[bIdx + 2] = 12
		data[bIdx + 3] = 255

		const buf: RgbaBuffer = { width: w, height: h, data }
		applySpotHealDab(buf, 22, 24, 6, 0.5)

		// All transparent pixels on the right side stay alpha=0 and RGB=0
		for (let y = 0; y < h; y++) {
			for (let x = 24; x < w; x++) {
				const idx = (y * w + x) * 4
				assert.equal(buf.data[idx + 3], 0)
				assert.equal(buf.data[idx], 0)
				assert.equal(buf.data[idx + 1], 0)
				assert.equal(buf.data[idx + 2], 0)
			}
		}
		// Opaque blemish recovers warm tone rather than darkening toward transparent black
		assert.ok(buf.data[bIdx]! > 130, `Expected healed edge pixel R > 130, got ${buf.data[bIdx]}`)
	})

	it('Clone Stamp copies donor pixels accurately and Dodge / Burn / Sponge modulate OKLab L & chroma', () => {
		const w = 32
		const h = 32
		const srcData = new Uint8ClampedArray(w * h * 4)
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				const idx = (y * w + x) * 4
				const isDonorSpot = Math.hypot(x - 8, y - 8) <= 4
				srcData[idx] = isDonorSpot ? 196 : 80
				srcData[idx + 1] = isDonorSpot ? 104 : 80
				srcData[idx + 2] = isDonorSpot ? 30 : 80
				srcData[idx + 3] = 255
			}
		}
		const dstBuf: RgbaBuffer = { width: w, height: h, data: new Uint8ClampedArray(srcData) }
		const snapshot: RgbaBuffer = { width: w, height: h, data: new Uint8ClampedArray(srcData) }

		applyCloneStampDab(dstBuf, snapshot, 22, 22, 8, 8, 4, 0.9, 1.0)
		const clonedIdx = (22 * w + 22) * 4
		assert.equal(dstBuf.data[clonedIdx], 196)
		assert.equal(dstBuf.data[clonedIdx + 1], 104)
		assert.equal(dstBuf.data[clonedIdx + 2], 30)

		// Dodge lifts lightness, Burn lowers lightness, Sponge desaturates chroma
		const beforeL = srgbPixelToOklab(196, 104, 30)[0]
		applyToneBrushDab(dstBuf, 22, 22, 4, 'dodge', 'midtones', 0.6, 0.9)
		const dodgedL = srgbPixelToOklab(
			dstBuf.data[clonedIdx]!,
			dstBuf.data[clonedIdx + 1]!,
			dstBuf.data[clonedIdx + 2]!
		)[0]
		assert.ok(dodgedL > beforeL + 0.02)

		applyToneBrushDab(dstBuf, 22, 22, 4, 'burn', 'midtones', 0.85, 0.9)
		const burnedL = srgbPixelToOklab(
			dstBuf.data[clonedIdx]!,
			dstBuf.data[clonedIdx + 1]!,
			dstBuf.data[clonedIdx + 2]!
		)[0]
		assert.ok(burnedL < dodgedL - 0.03)

		const [, ca0, cb0] = srgbPixelToOklab(
			dstBuf.data[clonedIdx]!,
			dstBuf.data[clonedIdx + 1]!,
			dstBuf.data[clonedIdx + 2]!
		)
		applyToneBrushDab(dstBuf, 22, 22, 4, 'sponge', 'midtones', 0.9, 0.9, false)
		const [, ca1, cb1] = srgbPixelToOklab(
			dstBuf.data[clonedIdx]!,
			dstBuf.data[clonedIdx + 1]!,
			dstBuf.data[clonedIdx + 2]!
		)
		assert.ok(Math.hypot(ca1, cb1) < Math.hypot(ca0, cb0))
	})
})

describe('shootProofExport — Self-Contained Offline Client Proof HTML + ZIP', () => {
	it('packs a zero-CDN offline HTML gallery and graded image files into a valid ZIP archive', () => {
		const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
		const items = [
			{
				fileName: 'DSC_0042.jpg',
				title: 'DSC_0042.JPG',
				imageBytes: fakeJpeg,
				rating: 5 as const,
				flag: 'pick' as const,
				width: 1600,
				height: 1067
			},
			{
				fileName: 'Studio_Test.jpg',
				title: 'Studio <Test> & "Quote".JPG',
				imageBytes: fakeJpeg,
				rating: 3 as const,
				flag: 'none' as const,
				width: 1200,
				height: 1600
			}
		]

		const html = buildClientProofHtml({
			sessionTitle: 'Autumn Editorial',
			exportedAtIso: '2026-12-13T18:30:00Z',
			items: items.map(({ imageBytes: _b, ...rest }) => ({
				...rest,
				relPath: `images/${rest.fileName}`
			}))
		})
		assert.ok(html.includes('Autumn Editorial'))
		assert.ok(html.includes('Studio &lt;Test&gt; &amp; &quot;Quote&quot;.JPG'))
		// Strict offline privacy invariant: zero external CDN/http requests inside proof HTML
		assert.equal(/https?:\/\//i.test(html), false)

		const zipBytes = buildShootProofZip({
			sessionTitle: 'Autumn Editorial',
			items,
			includeHtmlProof: true,
			exportedAtIso: '2026-12-13T18:30:00Z'
		})
		const unzipped = unzipSync(zipBytes)
		assert.ok(unzipped['index.html'])
		assert.ok(unzipped['images/DSC_0042.jpg'])
		assert.ok(unzipped['images/Studio_Test.jpg'])
		assert.ok(strFromU8(unzipped['index.html']!).includes('images/DSC_0042.jpg'))
	})
})
