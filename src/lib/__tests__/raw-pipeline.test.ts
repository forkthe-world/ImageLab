import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { createBlankDocument } from '../demoProjects'
import { inferActiveLayerModules } from '../layerModules'
import { unpackTauriBinaryHeader } from '../raw/rawDecoder'
import {
	encodePng16,
	encodeTiff16Rgb,
	developLinearHalfBufferToRgb16,
	rgba8ToRgb16
} from '../raw/rawExportEncoders'
import {
	DEFAULT_RAW_DEVELOP,
	formatExifSummary,
	getRawFormatBadge,
	inferRawMime,
	isRawFileName,
	RAW_EXTENSIONS
} from '../raw/rawFormats'
import {
	computeRawAutoNr,
	computeRawAutoTone,
	computeRawCalibrationMatrix,
	computeRawWbGain,
	evaluateRawDevelopPixel,
	float16ToFloat32,
	float32ToFloat16,
	packLinearFloatToRgba16F,
	packRawHslUniformArray,
	RAW_PROFILE_OPTIONS,
	solveRawWbFromNeutralSample
} from '../raw/rawMath'
import {
	applyLookToDocument,
	extractLookFromDocument,
	getSidecarNameForPhoto,
	isSupportedShootImage,
	stackRawJpegEntries,
	type ScannedShootEntry
} from '../shootLibrary'

describe('Camera RAW format registry & EXIF summary', () => {
	it('recognizes all 24 supported camera RAW extensions and rejects standard raster/project formats', () => {
		assert.equal(RAW_EXTENSIONS.length, 24)
		for (const ext of RAW_EXTENSIONS) {
			assert.equal(isRawFileName(`IMG_0001.${ext}`), true)
			assert.equal(isRawFileName(`IMG_0001.${ext.toUpperCase()}`), true)
			assert.equal(isSupportedShootImage(`IMG_0001.${ext}`), true)
			assert.equal(getRawFormatBadge(`IMG_0001.${ext}`), ext.toUpperCase())
			assert.ok(inferRawMime(`IMG_0001.${ext}`).startsWith('image/'))
		}
		assert.equal(isRawFileName('photo.jpg'), false)
		assert.equal(isRawFileName('photo.png'), false)
		assert.equal(isRawFileName('project.imagelab'), false)
		assert.equal(isRawFileName('artwork.psd'), false)
	})

	it('formats compact camera EXIF summaries cleanly', () => {
		const summary = formatExifSummary({
			make: 'Canon',
			model: 'EOS R5',
			focalLengthMm: 85,
			aperture: 1.4,
			shutterSec: 1 / 250,
			iso: 400
		})
		assert.equal(summary, 'Canon EOS R5 · 85mm · f/1.4 · 1/250s · ISO 400')
		assert.equal(formatExifSummary(undefined), '')
	})
})

describe('Linear RAW color math & IEEE-754 float16 headroom', () => {
	it('round-trips IEEE-754 half-floats including > 1.0 HDR highlight headroom', () => {
		const samples = [0, 0.05, 0.18, 0.5, 1.0, 1.75, 2.5, 4.0]
		for (const s of samples) {
			const h = float32ToFloat16(s)
			const back = float16ToFloat32(h)
			assert.ok(Math.abs(back - s) < 0.01, `expected ${back} close to ${s}`)
		}
		assert.equal(float32ToFloat16(0), 0x0000)
		assert.equal(float32ToFloat16(1.0), 0x3c00)
		assert.equal(float32ToFloat16(2.0), 0x4000)
	})

	it('computes neutral WB gain at as-shot and shifts warm/cool with Kelvin + Tint', () => {
		const neutral = computeRawWbGain(5500, 0, 5500, 0)
		assert.ok(Math.abs(neutral[0] - 1) < 1e-4)
		assert.ok(Math.abs(neutral[1] - 1) < 1e-4)
		assert.ok(Math.abs(neutral[2] - 1) < 1e-4)

		const warmer = computeRawWbGain(7500, 0, 5500, 0)
		assert.ok(warmer[0] > warmer[2], 'higher Kelvin target warms the image (R > B)')

		const cooler = computeRawWbGain(3500, 0, 5500, 0)
		assert.ok(cooler[2] > cooler[0], 'lower Kelvin target cools the image (B > R)')

		const solvedCoolCast = solveRawWbFromNeutralSample(0.55, 0.65, 0.85, 5500, 0)
		assert.ok(solvedCoolCast.temperatureK > 5500, 'blue cast sample warms Kelvin target')
	})

	it('recovers > 1.0 linear highlights with soft-knee rolloff vs. flat clipping', () => {
		const hdrSky: [number, number, number] = [2.4, 2.0, 1.6]
		const clipped = evaluateRawDevelopPixel(
			hdrSky,
			{ ...DEFAULT_RAW_DEVELOP, highlightRecovery: 0, profile: 'camera-standard' },
			5500,
			0
		)
		const recovered = evaluateRawDevelopPixel(
			hdrSky,
			{ ...DEFAULT_RAW_DEVELOP, highlightRecovery: 0.9, profile: 'camera-standard' },
			5500,
			0
		)
		// Unrecovered clips all channels >= 1.0 to pure white (1, 1, 1)
		assert.ok(clipped[0] >= 0.999 && clipped[1] >= 0.999 && clipped[2] >= 0.999)
		// Highlight recovery preserves channel hue separation (R > G > B) below 1.0
		assert.ok(recovered[0] < 1.0 && recovered[0] > recovered[1] && recovered[1] > recovered[2])
	})
})

describe('Shoot RAW+JPEG stacking & Look Sync', () => {
	it('stacks sibling IMG_0001.CR3 + IMG_0001.JPG into one RAW shot while preserving standalone files', () => {
		const mk = (name: string, hasSidecar = false): ScannedShootEntry => ({
			id: name,
			name,
			baseName: name.replace(/\.[^.]+$/, ''),
			relativePath: name,
			lastModified: 1000,
			size: 1024,
			mime: isRawFileName(name) ? inferRawMime(name) : 'image/jpeg',
			hasSidecar,
			sidecarFileName: getSidecarNameForPhoto(name)
		})

		const stacked = stackRawJpegEntries([
			mk('IMG_0001.JPG'),
			mk('IMG_0001.CR3', true),
			mk('IMG_0002.JPG'),
			mk('IMG_0003.ARW')
		])

		assert.equal(stacked.length, 3)
		const first = stacked.find((e) => e.baseName === 'IMG_0001')
		assert.ok(first)
		assert.equal(first.name, 'IMG_0001.CR3')
		assert.equal(first.isRaw, true)
		assert.equal(first.rawFormat, 'CR3')
		assert.equal(first.hasPairedJpeg, true)
		assert.equal(first.hasSidecar, true)
		assert.equal(first.sidecarFileName, 'IMG_0001.ilb')

		const standaloneJpg = stacked.find((e) => e.baseName === 'IMG_0002')
		assert.equal(standaloneJpg?.isRaw, undefined)
		assert.equal(standaloneJpg?.hasPairedJpeg, undefined)

		const standaloneRaw = stacked.find((e) => e.baseName === 'IMG_0003')
		assert.equal(standaloneRaw?.isRaw, true)
		assert.equal(standaloneRaw?.rawFormat, 'ARW')
		assert.equal(standaloneRaw?.hasPairedJpeg, undefined)
	})

	it('persists layer.rawSpec in .imagelab ZIP containers and syncs RAW develop in ShootLookPreset', async () => {
		const doc = createBlankDocument('RAW Studio Test', '3:2')
		const rawLayer = {
			id: 'layer-raw-1',
			name: 'IMG_0001',
			kind: 'raster' as const,
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal' as const,
			x: 0,
			y: 0,
			width: 1200,
			height: 800,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.5,
			srcDataUrl:
				'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
			maskInverted: false,
			maskFeather: 0,
			adjustments: {
				exposure: 0,
				contrast: 0.1,
				saturation: 0,
				temperature: 0,
				tint: 0,
				vignette: 0
			},
			perception: {},
			rawSpec: {
				rawAssetId: 'raw-test-1',
				sourceFileName: 'IMG_0001.CR3',
				format: 'CR3',
				fullWidth: 6000,
				fullHeight: 4000,
				workingWidth: 2560,
				workingHeight: 1707,
				asShotKelvin: 5500,
				asShotTint: 0,
				exif: { model: 'EOS R5', iso: 200, aperture: 2.8, focalLengthMm: 50 },
				develop: { ...DEFAULT_RAW_DEVELOP, temperatureK: 6200, exposureEv: 0.65 }
			}
		}
		doc.layers = [rawLayer]
		doc.selectedLayerId = rawLayer.id

		// Layer modules auto-enable 'raw' first
		const modules = inferActiveLayerModules(rawLayer)
		assert.equal(modules[0], 'raw')

		// .imagelab ZIP container round-trip
		const zipBytes = await saveProjectContainer(doc)
		const restored = await loadProjectContainer(zipBytes)
		assert.equal(restored.layers[0]?.rawSpec?.format, 'CR3')
		assert.equal(restored.layers[0]?.rawSpec?.develop.temperatureK, 6200)
		assert.equal(restored.layers[0]?.rawSpec?.develop.exposureEv, 0.65)

		// Look Sync extracts and applies RAW develop settings
		const look = extractLookFromDocument(doc)
		assert.ok(look?.rawDevelop)
		assert.equal(look.rawDevelop.temperatureK, 6200)
		const targetDoc = structuredClone(doc)
		targetDoc.layers[0].rawSpec!.develop.temperatureK = 4800
		const synced = applyLookToDocument(targetDoc, look)
		assert.equal(synced.layers[0]?.rawSpec?.develop.temperatureK, 6200)
	})
})

describe('Binary IPC framing & 16-bit PNG / TIFF encoders', () => {
	it('unpacks Tauri binary IPC packets cleanly', () => {
		const metaBytes = new TextEncoder().encode(JSON.stringify({ width: 4, height: 2 }))
		const payload = new Uint8Array([10, 20, 30, 40])
		const packet = new Uint8Array(4 + metaBytes.length + payload.length)
		new DataView(packet.buffer).setUint32(0, metaBytes.length, true)
		packet.set(metaBytes, 4)
		packet.set(payload, 4 + metaBytes.length)

		const unpacked = unpackTauriBinaryHeader<{ width: number; height: number }>(packet.buffer)
		assert.equal(unpacked.meta.width, 4)
		assert.equal(unpacked.meta.height, 2)
		assert.deepEqual(Array.from(unpacked.payload), [10, 20, 30, 40])
	})

	it('encodes valid 16-bit PNG and 16-bit Baseline TIFF from linear RGBA16F buffers', () => {
		const linearF32 = new Float32Array([
			0.18, 0.25, 0.5, 1.5, 1.2, 0.9, 0.02, 0.04, 0.08, 0.8, 0.6, 0.4
		])
		const halfRgba = packLinearFloatToRgba16F(linearF32, 4, 3)
		const rgb16 = developLinearHalfBufferToRgb16(halfRgba, 2, 2, {
			rawAssetId: 'test-raw',
			sourceFileName: 'IMG_0001.CR3',
			format: 'CR3',
			fullWidth: 2,
			fullHeight: 2,
			workingWidth: 2,
			workingHeight: 2,
			asShotKelvin: 5500,
			asShotTint: 0,
			exif: { format: 'CR3', rawWidth: 2, rawHeight: 2 },
			develop: DEFAULT_RAW_DEVELOP
		})
		assert.equal(rgb16.length, 2 * 2 * 3)
		assert.ok(rgb16[3]! > rgb16[6]!, 'bright pixel stays brighter than dark pixel')

		// 16-bit PNG signature + IHDR bit depth = 16 + colorType = 2 (RGB)
		const png = encodePng16(2, 2, rgb16, 3, 300)
		assert.deepEqual(Array.from(png.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10])
		const ihdrTag = new TextDecoder().decode(png.subarray(12, 16))
		assert.equal(ihdrTag, 'IHDR')
		const ihdrView = new DataView(png.buffer, png.byteOffset + 16, 13)
		assert.equal(ihdrView.getUint32(0, false), 2)
		assert.equal(ihdrView.getUint32(4, false), 2)
		assert.equal(ihdrView.getUint8(8), 16) // 16-bit depth!
		assert.equal(ihdrView.getUint8(9), 2) // Truecolor RGB

		// 16-bit TIFF little-endian magic 'II' 42 + 16-bit SamplesPerPixel / BitsPerSample
		const tiff = encodeTiff16Rgb(2, 2, rgb16, 300)
		const tiffView = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
		assert.equal(tiff[0], 0x49)
		assert.equal(tiff[1], 0x49)
		assert.equal(tiffView.getUint16(2, true), 42)
		assert.equal(tiffView.getUint32(4, true), 8) // IFD offset
		assert.equal(tiffView.getUint16(8, true), 12) // 12 baseline tags

		// Verify 8-bit -> 16-bit expansion maps 0->0 and 255->65535
		const expanded = rgba8ToRgb16(new Uint8ClampedArray([0, 128, 255, 255]), 1, 1)
		assert.deepEqual(Array.from(expanded), [0, 128 * 257, 65535])
	})
})

describe('Camera RAW Develop Studio v2 — Profiles, Tone, HSL, Calibration & Auto Analyzers', () => {
	it('evaluates all 8 camera/cinema profiles cleanly and supports B&W optical filter hues', () => {
		assert.equal(RAW_PROFILE_OPTIONS.length, 8)
		for (const opt of RAW_PROFILE_OPTIONS) {
			const out = evaluateRawDevelopPixel(
				[0.42, 0.25, 0.14],
				{ ...DEFAULT_RAW_DEVELOP, profile: opt.id },
				5500,
				0
			)
			assert.ok(
				out[0] >= 0 && out[0] <= 1 && out[1] >= 0 && out[1] <= 1 && out[2] >= 0 && out[2] <= 1
			)
		}
		// Optical Red filter (0°) vs Blue filter (240°) shifts red sky/flower brightness in Silver Tri-X Mono
		const redFilter = evaluateRawDevelopPixel(
			[0.7, 0.12, 0.12],
			{ ...DEFAULT_RAW_DEVELOP, profile: 'monochrome', monoFilterHue: 0 },
			5500,
			0
		)
		const blueFilter = evaluateRawDevelopPixel(
			[0.7, 0.12, 0.12],
			{ ...DEFAULT_RAW_DEVELOP, profile: 'monochrome', monoFilterHue: 240 },
			5500,
			0
		)
		assert.ok(Math.abs(redFilter[0] - redFilter[1]) < 1e-6)
		assert.ok(redFilter[0] > blueFilter[0], 'Red filter brightens red subject in B&W')
	})

	it('preserves neutral white point in RGB Calibration matrix and targets isolated HSL bands', () => {
		const { mat3, isIdentity } = computeRawCalibrationMatrix({
			redHue: 0.75,
			redSat: 0.5,
			greenHue: -0.6,
			greenSat: 0.35,
			blueHue: -0.8,
			blueSat: 0.65
		})
		assert.equal(isIdentity, false)
		// Neutral grey (0.5, 0.5, 0.5) must stay strictly neutral (row sums == 1)
		const nr = (mat3[0]! + mat3[3]! + mat3[6]!) * 0.5
		const ng = (mat3[1]! + mat3[4]! + mat3[7]!) * 0.5
		const nb = (mat3[2]! + mat3[5]! + mat3[8]!) * 0.5
		assert.ok(Math.abs(nr - 0.5) < 1e-4 && Math.abs(ng - 0.5) < 1e-4 && Math.abs(nb - 0.5) < 1e-4)

		// HSL Blue band luminance boost lifts blue sky without moving pure red
		const hsl = { blue: { h: 0, s: 0, l: 0.9 } }
		assert.equal(packRawHslUniformArray(hsl).active, true)
		const blueBase = evaluateRawDevelopPixel(
			[0.08, 0.16, 0.45],
			{ ...DEFAULT_RAW_DEVELOP, profile: 'camera-standard' },
			5500,
			0
		)
		const blueBoosted = evaluateRawDevelopPixel(
			[0.08, 0.16, 0.45],
			{ ...DEFAULT_RAW_DEVELOP, profile: 'camera-standard', hsl },
			5500,
			0
		)
		const redBase = evaluateRawDevelopPixel(
			[0.45, 0.08, 0.08],
			{ ...DEFAULT_RAW_DEVELOP, profile: 'camera-standard' },
			5500,
			0
		)
		const redAfter = evaluateRawDevelopPixel(
			[0.45, 0.08, 0.08],
			{ ...DEFAULT_RAW_DEVELOP, profile: 'camera-standard', hsl },
			5500,
			0
		)
		assert.ok(blueBoosted[2] > blueBase[2] + 0.08, 'Blue HSL luminance lifts blue pixel')
		assert.ok(Math.abs(redAfter[0] - redBase[0]) < 1e-4, 'Blue HSL band leaves pure red untouched')
	})

	it('computes sensible linear Auto Tone and ISO-scaled Auto NR recipes', () => {
		// Underexposed linear buffer (~0.04 linear) -> positive exposure EV
		const darkF32 = new Float32Array(16 * 16 * 3).fill(0.04)
		const darkHalf = packLinearFloatToRgba16F(darkF32, 16 * 16, 3)
		const autoDark = computeRawAutoTone(darkHalf, 16, 16)
		assert.ok((autoDark.exposureEv ?? 0) > 1.0, 'underexposed RAW gets positive Auto Exposure EV')

		// Overexposed linear buffer (~1.6 linear) -> negative exposure EV + high recovery
		const brightF32 = new Float32Array(16 * 16 * 3).fill(1.6)
		const brightHalf = packLinearFloatToRgba16F(brightF32, 16 * 16, 3)
		const autoBright = computeRawAutoTone(brightHalf, 16, 16)
		assert.ok((autoBright.exposureEv ?? 0) < -1.0, 'overexposed RAW pulls Exposure EV down')

		// Auto NR scales monotonically with EXIF ISO
		const nr100 = computeRawAutoNr(100)
		const nr1600 = computeRawAutoNr(1600)
		const nr12800 = computeRawAutoNr(12800)
		assert.ok(nr100.lumaDenoise < nr1600.lumaDenoise && nr1600.lumaDenoise < nr12800.lumaDenoise)
		assert.ok(
			nr100.chromaDenoise < nr1600.chromaDenoise && nr1600.chromaDenoise < nr12800.chromaDenoise
		)
		assert.ok(nr100.sharpenMask < nr12800.sharpenMask)
	})

	it('round-trips full RAW v2 develop recipe (HSL + Calibration + Optics) through .imagelab ZIP', async () => {
		const doc = createBlankDocument('RAW v2 Container', '3:2', '1K')
		doc.layers = [
			{
				id: 'raw-v2-layer',
				name: 'IMG_8842.CR3',
				kind: 'raster',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				x: 0,
				y: 0,
				width: 1500,
				height: 1000,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: 0.5,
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
				perception: {},
				rawSpec: {
					rawAssetId: 'raw-v2-id',
					sourceFileName: 'IMG_8842.CR3',
					format: 'CR3',
					fullWidth: 6000,
					fullHeight: 4000,
					workingWidth: 1500,
					workingHeight: 1000,
					asShotKelvin: 5400,
					asShotTint: 2,
					exif: { make: 'Canon', model: 'EOS R5', iso: 1600, format: 'CR3' },
					develop: {
						...DEFAULT_RAW_DEVELOP,
						profile: 'filmic-agx',
						contrast: 0.25,
						highlights: -0.4,
						whites: 0.2,
						blacks: -0.15,
						dehaze: 0.3,
						lensDistortion: -0.22,
						caRedCyan: 0.35,
						hsl: { blue: { h: -0.2, s: 0.4, l: -0.3 } },
						calibration: { blueHue: -0.35, redSat: 0.25 }
					}
				}
			}
		]
		const zip = await saveProjectContainer(doc)
		const loaded = await loadProjectContainer(zip)
		const dev = loaded.layers[0]?.rawSpec?.develop
		assert.equal(dev?.profile, 'filmic-agx')
		assert.equal(dev?.dehaze, 0.3)
		assert.equal(dev?.lensDistortion, -0.22)
		assert.equal(dev?.hsl?.blue?.s, 0.4)
		assert.equal(dev?.calibration?.blueHue, -0.35)
	})
})
