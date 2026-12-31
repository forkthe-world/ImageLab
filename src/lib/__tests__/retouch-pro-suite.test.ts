// Pro Photo Retouching Suite Regression Tests (Milestones 1–4)
// ------------------------------------------------------------
// Covers:
// M1: Dirty-rect retouch exactness, Classic Poisson Healing Brush + Diffusion (1..7),
//     Jewelry micro-dust Blend Modes (Darken / Lighten), Clone Source Affine Transform,
//     OKLab Protect Tones Dodge/Burn, and 31-tool Clone Stamp (S) registry layout.
// M2: Multigrid Screened-Poisson solver, Guided Multi-Scale PatchMatch (stray hair + bezel line),
//     Stroke/Lasso mask rasterizers, and 45 MP High-Res ROI cropping.
// M3: Frequency Separation (Gaussian & Edge-Preserving Bilateral <= 1/255 Linear Light exactness
//     + Bilateral halo suppression) and 50%-Gray D&B buffer.
// M4: Parametric Retouch Pins non-destructive evaluation, RAW +1.0 EV live re-evaluation,
//     and .ilb v1.12 container round-trip persistence.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { IMAGELAB_SCHEMA_REVISION } from '../containerMigrations'
import { createBlankDocument } from '../demoProjects'
import {
	buildNeutralGrayRgba,
	computeFrequencySeparation,
	reconstructLinearLightRgba
} from '../frequencySeparation'
import { runGuidedPatchMatchInpaint } from '../inpaint/patchMatch'
import { solvePoissonPatch } from '../inpaint/poissonSolver'
import {
	buildShiftedDonorBuffer,
	pointInPolygon,
	rasterizePolygonToMask,
	rasterizeRetouchStrokesToMask
} from '../inpaint/retouchMaskOps'
import { computeHighResRoiCrop } from '../magicOps'
import type { RgbaBuffer } from '../pixelPipeline'
import {
	applyCloneStampDabRect,
	applyHealingBrushDab,
	applySpotHealDabRect,
	applyToneBrushDabRect,
	mapCloneDestToSource
} from '../retouchEngine'
import {
	autoSolvePinSourceOffset,
	evaluateRawDevelopWithRetouchPins,
	evaluateRetouchPinsOnBuffer,
	hitTestRetouchPins
} from '../retouchPinEvaluator'
import { ALL_TOOL_IDS, PAIRED_TOOL_SLOTS, WORKFLOW_CONFIGS } from '../toolRegistry'
import type { RetouchPinSpec } from '../types'

function makeSolidBuf(w: number, h: number, r: number, g: number, b: number, a = 255): RgbaBuffer {
	const data = new Uint8ClampedArray(w * h * 4)
	for (let i = 0; i < w * h; i++) {
		data[i * 4] = r
		data[i * 4 + 1] = g
		data[i * 4 + 2] = b
		data[i * 4 + 3] = a
	}
	return { width: w, height: h, data }
}

test('M1 — Dirty-rect exactness, Classic Poisson Healing Brush luminance match & Diffusion 1 vs 7', () => {
	// Bright warm skin target (210, 175, 150) on right; darker textured donor (110, 85, 70 ± 18 grain) on left
	const w = 96
	const h = 64
	const buf = makeSolidBuf(w, h, 210, 175, 150)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < 44; x++) {
			const grain = ((x + y) & 1) === 0 ? 14 : -14
			const idx = (y * w + x) * 4
			buf.data[idx] = 110 + grain
			buf.data[idx + 1] = 85 + grain
			buf.data[idx + 2] = 70 + grain
		}
	}
	const snap: RgbaBuffer = { width: w, height: h, data: new Uint8ClampedArray(buf.data) }

	// Heal onto bright target center (70, 32) from dark textured donor (20, 32)
	const res = applyHealingBrushDab(buf, snap, 70, 32, 20, 32, 12, {
		hardness: 0.5,
		diffusion: 6,
		blendMode: 'normal'
	})
	assert.equal(res.changed, true)
	assert.ok(res.dirtyRect)

	// Every pixel strictly outside dirtyRect MUST remain bit-identical!
	const dr = res.dirtyRect!
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			if (x >= dr.x && x < dr.x + dr.w && y >= dr.y && y < dr.y + dr.h) continue
			const p = (y * w + x) * 4
			assert.equal(buf.data[p], snap.data[p])
			assert.equal(buf.data[p + 1], snap.data[p + 1])
			assert.equal(buf.data[p + 2], snap.data[p + 2])
			assert.equal(buf.data[p + 3], snap.data[p + 3])
		}
	}

	// Mean RGB inside healed interior must match bright target (210, 175, 150) within < 5/255
	// while transferring high-frequency donor texture variance!
	let sumR = 0
	let sumG = 0
	let sumB = 0
	let cnt = 0
	let hfDiff = 0
	for (let y = 27; y <= 37; y++) {
		for (let x = 65; x <= 75; x++) {
			const p = (y * w + x) * 4
			sumR += buf.data[p]!
			sumG += buf.data[p + 1]!
			sumB += buf.data[p + 2]!
			hfDiff += Math.abs(buf.data[p]! - buf.data[p + 4]!)
			cnt++
		}
	}
	assert.ok(Math.abs(sumR / cnt - 210) < 5, `Mean R should match ~210 (got ${sumR / cnt})`)
	assert.ok(Math.abs(sumG / cnt - 175) < 5, `Mean G should match ~175 (got ${sumG / cnt})`)
	assert.ok(Math.abs(sumB / cnt - 150) < 5, `Mean B should match ~150 (got ${sumB / cnt})`)
	assert.ok(hfDiff / cnt > 8, `Donor high-frequency texture must transfer (got ${hfDiff / cnt})`)

	// Diffusion 1 vs 7: asymmetric dark bezel (left 25% of patch perimeter) bleeds LESS into skin at diff=1
	const makeAsym = () => {
		const b = makeSolidBuf(64, 64, 210, 180, 160)
		// Dark bezel strip touching left side of target circle (cx=36, r=14 => left rim at x=22)
		for (let y = 0; y < 64; y++) {
			for (let x = 0; x < 26; x++) {
				const p = (y * 64 + x) * 4
				b.data[p] = 25
				b.data[p + 1] = 22
				b.data[p + 2] = 20
			}
		}
		return b
	}
	const donorFlat = makeSolidBuf(64, 64, 210, 180, 160)
	const bufDiff1 = makeAsym()
	const bufDiff7 = makeAsym()
	applyHealingBrushDab(bufDiff1, donorFlat, 36, 32, 36, 32, 14, { hardness: 0.9, diffusion: 1 })
	applyHealingBrushDab(bufDiff7, donorFlat, 36, 32, 36, 32, 14, { hardness: 0.9, diffusion: 7 })
	// Center pixel (36, 32) at diffusion=1 should stay significantly closer to bright skin (210) than diffusion=7
	const centerIdx = (32 * 64 + 36) * 4
	assert.ok(
		bufDiff1.data[centerIdx]! > bufDiff7.data[centerIdx]! + 10,
		`Diffusion=1 (${bufDiff1.data[centerIdx]}) should resist dark edge bleed better than Diffusion=7 (${bufDiff7.data[centerIdx]})`
	)
})

test('M1 — Jewelry micro-dust Darken/Lighten blend modes, Clone Source affine transform & OKLab Protect Tones', () => {
	// Dark velvet (28, 24, 22) with bright white dust speck (245, 245, 245) at (30, 30)
	const velvet = makeSolidBuf(64, 64, 28, 24, 22)
	for (let dy = -2; dy <= 2; dy++) {
		for (let dx = -2; dx <= 2; dx++) {
			const p = ((30 + dy) * 64 + (30 + dx)) * 4
			velvet.data[p] = 245
			velvet.data[p + 1] = 245
			velvet.data[p + 2] = 245
		}
	}
	// Donor is slightly lighter velvet (34, 30, 28) at (10, 30)
	const donorVelvet = makeSolidBuf(64, 64, 34, 30, 28)
	applyCloneStampDabRect(velvet, donorVelvet, 30, 30, 10, 30, 10, {
		hardness: 0.9,
		opacity: 1,
		blendMode: 'darken'
	})
	const dustPx = (30 * 64 + 30) * 4
	const cleanVelvetPx = (30 * 64 + 35) * 4
	assert.equal(velvet.data[dustPx], 34, 'White dust speck should be removed to donor dark value')
	assert.equal(
		velvet.data[cleanVelvetPx],
		28,
		'Darken mode must NOT brighten darker untouched velvet pixels'
	)

	// Bright skin (220, 185, 160) with dark hair speck (20, 18, 15) -> Lighten removes speck cleanly
	const skin = makeSolidBuf(64, 64, 220, 185, 160)
	const speckP = (30 * 64 + 30) * 4
	skin.data[speckP] = 20
	skin.data[speckP + 1] = 18
	skin.data[speckP + 2] = 15
	const donorSkin = makeSolidBuf(64, 64, 210, 175, 150)
	applyCloneStampDabRect(skin, donorSkin, 30, 30, 10, 30, 8, {
		hardness: 0.9,
		opacity: 1,
		blendMode: 'lighten'
	})
	assert.equal(skin.data[speckP], 210, 'Dark speck should be lifted to donor skin value')
	assert.equal(
		skin.data[(30 * 64 + 34) * 4],
		220,
		'Lighten mode must NOT darken brighter untouched skin highlights'
	)

	// Clone Source 90° rotation + flipX coordinate mapping exactness
	const rotMap = mapCloneDestToSource(50, 60, 50, 50, 20, 20, { rotationDeg: 90, scale: 1 })
	assert.ok(Math.abs(rotMap.sx - 30) < 1e-6 && Math.abs(rotMap.sy - 20) < 1e-6)
	const flipMap = mapCloneDestToSource(60, 50, 50, 50, 20, 20, { flipX: true, scale: 2 })
	assert.ok(Math.abs(flipMap.sx - 15) < 1e-6 && Math.abs(flipMap.sy - 20) < 1e-6)

	// Spot heal zero-allocation dirtyRect check + OKLab Protect Tones Dodge
	const spotBuf = makeSolidBuf(64, 64, 180, 150, 130)
	spotBuf.data[(32 * 64 + 32) * 4] = 15
	const spotRes = applySpotHealDabRect(spotBuf, 32, 32, 6, { hardness: 0.5 })
	assert.equal(spotRes.changed, true)
	assert.ok(spotRes.dirtyRect && spotRes.dirtyRect.w <= 15 && spotRes.dirtyRect.h <= 15)

	const toneBuf = makeSolidBuf(32, 32, 180, 120, 90)
	const toneRes = applyToneBrushDabRect(
		toneBuf,
		16,
		16,
		6,
		'dodge',
		'midtones',
		0.6,
		0.8,
		false,
		true
	)
	assert.equal(toneRes.changed, true)
	assert.ok(toneBuf.data[(16 * 32 + 16) * 4]! > 180)
})

test('M2 — Multigrid Poisson smooth gradient recovery & bit-identical exterior', () => {
	const w = 64
	const h = 64
	const target = new Uint8ClampedArray(w * h * 4)
	const donor = new Uint8ClampedArray(w * h * 4)
	const mask = new Uint8Array(w * h)
	// True linear horizontal illumination ramp 40..220
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const val = Math.round(40 + (x / (w - 1)) * 180)
			const p = (y * w + x) * 4
			target[p] = val
			target[p + 1] = val
			target[p + 2] = val
			target[p + 3] = 255
			// Constant donor => Laplace equation must exactly recover the linear ramp inside the hole!
			donor[p] = 128
			donor[p + 1] = 128
			donor[p + 2] = 128
			donor[p + 3] = 255
			if (x >= 18 && x <= 45 && y >= 18 && y <= 45) {
				mask[y * w + x] = 255
			}
		}
	}
	const solved = solvePoissonPatch(target, donor, mask, w, h, { diffusion: 7, vCycles: 3 })

	let sqErr = 0
	let insideCnt = 0
	for (let i = 0; i < w * h; i++) {
		const p = i * 4
		if (mask[i] === 0) {
			assert.equal(solved[p], target[p], 'mask===0 pixel must remain bit-identical')
			assert.equal(solved[p + 1], target[p + 1])
			assert.equal(solved[p + 2], target[p + 2])
			assert.equal(solved[p + 3], target[p + 3])
		} else {
			const d = solved[p]! - target[p]!
			sqErr += d * d
			insideCnt++
		}
	}
	const rms = Math.sqrt(sqErr / Math.max(1, insideCnt))
	assert.ok(
		rms < 2.0,
		`Multigrid Poisson linear-ramp RMS error must be < 2.0 (got ${rms.toFixed(2)})`
	)
})

test('M2 — Guided Multi-Scale PatchMatch removes stray hair & continues straight jewelry bezel edge', () => {
	// Test A: dark stray hair across warm textured skin
	const w = 96
	const h = 96
	const skin = new Uint8ClampedArray(w * h * 4)
	const mask = new Uint8Array(w * h)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const p = (y * w + x) * 4
			skin[p] = 212
			skin[p + 1] = 174
			skin[p + 2] = 148
			skin[p + 3] = 255
			// Diagonal dark stray hair along y == x from 30..65
			if (x >= 30 && x <= 65 && Math.abs(y - x) <= 2) {
				skin[p] = 18
				skin[p + 1] = 15
				skin[p + 2] = 14
				mask[y * w + x] = 255
			}
		}
	}
	const resHair = runGuidedPatchMatchInpaint(skin, mask, w, h, {
		quality: 'fast',
		diffusion: 5,
		seed: 42
	})
	assert.ok(resHair.dirtyRect)
	for (let i = 0; i < w * h; i++) {
		if (mask[i] === 0) {
			assert.equal(resHair.rgba[i * 4], skin[i * 4], 'Exterior pixels must stay bit-identical')
		}
	}
	const midHairP = (48 * w + 48) * 4
	assert.ok(
		resHair.rgba[midHairP]! > 195 && resHair.rgba[midHairP + 1]! > 158,
		`Stray hair pixel should heal back to skin tone (~212,174), got (${resHair.rgba[midHairP]}, ${resHair.rgba[midHairP + 1]})`
	)

	// Test B: horizontal bright gold bezel bar across dark velvet with a masked gap in the middle
	const bezel = new Uint8ClampedArray(w * h * 4)
	const gapMask = new Uint8Array(w * h)
	for (let y = 0; y < h; y++) {
		const isGold = y >= 42 && y <= 54
		for (let x = 0; x < w; x++) {
			const p = (y * w + x) * 4
			bezel[p] = isGold ? 225 : 26
			bezel[p + 1] = isGold ? 185 : 22
			bezel[p + 2] = isGold ? 96 : 20
			bezel[p + 3] = 255
			if (x >= 44 && x <= 52 && y >= 38 && y <= 58) {
				// Corrupt gap with magenta dust
				bezel[p] = 240
				bezel[p + 1] = 30
				bezel[p + 2] = 30
				gapMask[y * w + x] = 255
			}
		}
	}
	const resBezel = runGuidedPatchMatchInpaint(bezel, gapMask, w, h, {
		quality: 'high',
		structureWeight: 0.9,
		diffusion: 2,
		seed: 7
	})
	const goldCenter = (48 * w + 48) * 4
	const velvetAbove = (39 * w + 48) * 4
	assert.ok(
		resBezel.rgba[goldCenter]! > 180 && resBezel.rgba[goldCenter + 1]! > 140,
		`Gold bezel must continue across gap (got R=${resBezel.rgba[goldCenter]}, G=${resBezel.rgba[goldCenter + 1]})`
	)
	assert.ok(
		resBezel.rgba[velvetAbove]! < 65,
		`Velvet above bezel must stay dark (got R=${resBezel.rgba[velvetAbove]})`
	)
})

test('M2 — High-Res 45 MP ROI crop preserves 1:1 native resolution + Patch/Stroke mask helpers', () => {
	// 45 MP photo (6000x4000) with small 180x160 blemish mask -> native 1:1 ROI crop!
	const mW = 600
	const mH = 400
	const smallMask = new Uint8Array(mW * mH)
	for (let y = 180; y < 196; y++) {
		for (let x = 280; x < 298; x++) {
			smallMask[y * mW + x] = 255
		}
	}
	const roi = computeHighResRoiCrop(6000, 4000, smallMask, mW, mH, 1536)
	assert.ok(roi, '45 MP photo with small selection must yield a native 1:1 ROI crop')
	assert.ok(roi!.width <= 1536 && roi!.height <= 1536)
	assert.ok(roi!.x <= roi!.maskX && roi!.x + roi!.width >= roi!.maskX + roi!.maskWidth)
	assert.ok(roi!.y <= roi!.maskY && roi!.y + roi!.height >= roi!.maskY + roi!.maskHeight)

	// Huge mask covering > 50% -> returns null (use full frame)
	const hugeMask = new Uint8Array(mW * mH).fill(255)
	assert.equal(computeHighResRoiCrop(6000, 4000, hugeMask, mW, mH, 1536), null)

	// Polygon + Stroke mask helpers
	const square = [
		{ x: 10, y: 10 },
		{ x: 30, y: 10 },
		{ x: 30, y: 30 },
		{ x: 10, y: 30 }
	]
	assert.equal(pointInPolygon(20, 20, square), true)
	assert.equal(pointInPolygon(5, 5, square), false)
	const polyMask = rasterizePolygonToMask(square, 40, 40, 1)
	assert.equal(polyMask.hasPixels, true)
	assert.ok(polyMask.mask[20 * 40 + 20]! > 200)
	assert.equal(polyMask.mask[2 * 40 + 2], 0)

	const blankDoc = createBlankDocument('MaskTest', '1:1', '1K')
	const proxyLayer = {
		id: 'l1',
		name: 'L',
		kind: 'raster' as const,
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal' as const,
		x: 0,
		y: 0,
		width: 64,
		height: 64,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskInverted: false,
		maskFeather: 0,
		adjustments: blankDoc.layers[0]?.adjustments ?? {
			exposure: 0,
			contrast: 0,
			saturation: 0,
			temperature: 0,
			tint: 0,
			vignette: 0
		},
		perception: {}
	}
	const strokeRes = rasterizeRetouchStrokesToMask(
		[
			{
				points: [
					{ x: 10, y: 32 },
					{ x: 50, y: 32 }
				],
				radiusArt: 5
			}
		],
		proxyLayer,
		64,
		64,
		0.6
	)
	assert.equal(strokeRes.hasPixels, true)
	assert.ok(strokeRes.mask[32 * 64 + 30]! > 200)

	const shifted = buildShiftedDonorBuffer(makeSolidBuf(16, 16, 90, 80, 70).data, 16, 16, 4, -2)
	assert.equal(shifted[0], 90)
})

test('M3 — Frequency Separation (Gaussian & Edge-Preserving Bilateral <= 1/255 Linear Light exactness & halo guard)', () => {
	// Simulated sharp gold bezel (left half = 230, 190, 110) beside dark velvet (right half = 30, 26, 24) + micro-texture
	const w = 64
	const h = 48
	const src = new Uint8ClampedArray(w * h * 4)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const tex = ((x * 3 + y * 5) % 7) - 3
			const p = (y * w + x) * 4
			if (x < 32) {
				src[p] = 230 + tex
				src[p + 1] = 190 + tex
				src[p + 2] = 110 + tex
			} else {
				src[p] = 30 + tex
				src[p + 1] = 26 + tex
				src[p + 2] = 24 + tex
			}
			src[p + 3] = 255
		}
	}

	for (const method of ['gaussian', 'bilateral'] as const) {
		const sep = computeFrequencySeparation(src, w, h, { method, radius: 6, edgeThreshold: 25 })
		const recon = reconstructLinearLightRgba(sep.lowRgba, sep.highRgba, w, h)
		let maxErr = 0
		for (let i = 0; i < w * h * 4; i++) {
			if ((i & 3) === 3) continue
			maxErr = Math.max(maxErr, Math.abs(recon[i]! - src[i]!))
		}
		assert.ok(
			maxErr <= 1,
			`Frequency Separation (${method}) Linear Light reconstruction error must be <= 1/255 (got ${maxErr})`
		)
	}

	// Edge-Preserving Bilateral MUST keep sharp bezel edge with far less halo bleed than Gaussian!
	const gauss = computeFrequencySeparation(src, w, h, { method: 'gaussian', radius: 6 })
	const bilat = computeFrequencySeparation(src, w, h, {
		method: 'bilateral',
		radius: 6,
		edgeThreshold: 22
	})
	const justLeftOfEdge = (24 * w + 30) * 4 // gold side (true ~230)
	const justRightOfEdge = (24 * w + 33) * 4 // velvet side (true ~30)
	const gaussContrast = gauss.lowRgba[justLeftOfEdge]! - gauss.lowRgba[justRightOfEdge]!
	const bilatContrast = bilat.lowRgba[justLeftOfEdge]! - bilat.lowRgba[justRightOfEdge]!
	assert.ok(
		bilatContrast > gaussContrast + 60,
		`Edge-Preserving Bilateral edge contrast (${bilatContrast}) must far exceed Gaussian (${gaussContrast})`
	)

	// 50% Gray Dodge & Burn buffer
	const gray = buildNeutralGrayRgba(16, 16)
	assert.equal(gray[0], 128)
	assert.equal(gray[1], 128)
	assert.equal(gray[2], 128)
	assert.equal(gray[3], 255)
})

test('M4 — Parametric Retouch Pins non-destructive replay, RAW +1.0 EV live re-evaluation & .ilb v1.12 round-trip', async () => {
	// Linear RAW sensor buffer: uniform mid-tone skin (0.20, 0.14, 0.10) with dark dust at (24, 24)
	const w = 48
	const h = 48
	const rawLin = new Float32Array(w * h * 3)
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const isDust = Math.hypot(x - 24, y - 24) <= 3
			const idx = (y * w + x) * 3
			rawLin[idx] = isDust ? 0.01 : 0.2
			rawLin[idx + 1] = isDust ? 0.01 : 0.14
			rawLin[idx + 2] = isDust ? 0.01 : 0.1
		}
	}

	const pin: RetouchPinSpec = {
		id: 'rpin-test-1',
		kind: 'heal-brush',
		enabled: true,
		points: [{ x: 24, y: 24 }],
		radius: 6,
		hardness: 0.7,
		opacity: 1,
		diffusion: 4,
		blendMode: 'normal',
		sourceOffset: { dx: -14, dy: 0 }
	}

	// Evaluate at 0 EV and then shift RAW Exposure to +1.0 EV -> healed dust must auto-match lifted skin!
	const ev0 = evaluateRawDevelopWithRetouchPins(rawLin, 3, w, h, { exposureEv: 0 }, [pin])
	const ev1 = evaluateRawDevelopWithRetouchPins(rawLin, 3, w, h, { exposureEv: 1.0 }, [pin])
	const dustIdx = (24 * w + 24) * 4
	const cleanIdx = (24 * w + 10) * 4

	assert.ok(
		Math.abs(ev0.data[dustIdx]! - ev0.data[cleanIdx]!) <= 6,
		`At 0 EV healed pin (${ev0.data[dustIdx]}) must match clean skin (${ev0.data[cleanIdx]})`
	)
	assert.ok(
		ev1.data[dustIdx]! > ev0.data[dustIdx]! + 30,
		`After +1.0 EV shift, healed pin (${ev1.data[dustIdx]}) must lift automatically above 0 EV (${ev0.data[dustIdx]})`
	)
	assert.ok(
		Math.abs(ev1.data[dustIdx]! - ev1.data[cleanIdx]!) <= 6,
		`At +1.0 EV healed pin (${ev1.data[dustIdx]}) must stay seamlessly matched to lifted skin (${ev1.data[cleanIdx]})`
	)

	// Hit test + auto-solve source offset + buffer immutability
	const base = makeSolidBuf(48, 48, 180, 150, 130)
	base.data[dustIdx] = 10
	const solvedOff = autoSolvePinSourceOffset(base, 24, 24, 5)
	assert.ok(Math.hypot(solvedOff.dx, solvedOff.dy) >= 8)
	const evaluated = evaluateRetouchPinsOnBuffer(base, [pin])
	assert.equal(base.data[dustIdx], 10, 'Base buffer must remain untouched (non-destructive)')
	assert.ok(evaluated.data[dustIdx]! > 165, 'Evaluated output must heal dust spot')
	assert.deepEqual(hitTestRetouchPins([pin], 24, 24), { pinId: 'rpin-test-1', part: 'target' })
	assert.deepEqual(hitTestRetouchPins([pin], 10, 24), { pinId: 'rpin-test-1', part: 'source' })

	// .ilb v1.12 container round-trip preserves Layer.retouchPins cleanly
	assert.equal(IMAGELAB_SCHEMA_REVISION, '1.12')
	const doc = createBlankDocument('PinRoundTrip', '1:1', '1K')
	doc.layers = [
		{
			id: 'layer-raw-1',
			name: 'Portrait RAW',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: 128,
			height: 128,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.5,
			maskInverted: false,
			maskFeather: 0,
			retouchPins: [pin],
			adjustments: {
				exposure: 0,
				contrast: 0,
				saturation: 0,
				temperature: 0,
				tint: 0,
				vignette: 0
			},
			perception: {}
		}
	]
	const bytes = await saveProjectContainer(doc)
	const restored = await loadProjectContainer(bytes)
	assert.equal(restored.schemaRevision, '1.12')
	assert.equal(restored.layers[0]?.retouchPins?.length, 1)
	assert.deepEqual(restored.layers[0]?.retouchPins?.[0], pin)
})

test('ToolRegistry — 31 canonical tools with dedicated Clone Stamp (S) & balanced 20/12 rails', () => {
	assert.equal(ALL_TOOL_IDS.length, 31)
	assert.ok(ALL_TOOL_IDS.includes('clone'))
	assert.deepEqual(PAIRED_TOOL_SLOTS.clone, {
		photo: 'clone',
		vector: 'symbol-sprayer',
		hotkey: 'S'
	})
	const composeCount = WORKFLOW_CONFIGS.compose.toolGroups.reduce((s, g) => s + g.length, 0)
	const shootCount = WORKFLOW_CONFIGS.shoot.toolGroups.reduce((s, g) => s + g.length, 0)
	assert.equal(composeCount, 20, 'Compose rail should have 20 balanced slots (6/6/6/2)')
	assert.equal(shootCount, 12, 'Shoot rail should have 12 balanced slots (2/6/4)')
	for (const grp of WORKFLOW_CONFIGS.compose.toolGroups) {
		assert.equal(grp.length % 2, 0, 'Every Compose 2-column group must have zero orphan slots')
	}
	for (const grp of WORKFLOW_CONFIGS.shoot.toolGroups) {
		assert.equal(grp.length % 2, 0, 'Every Shoot 2-column group must have zero orphan slots')
	}
})
