// Unit Tests: Layered PSD Import/Export & Upgraded Export Pipeline
// ----------------------------------------------------------------
// Description: Verifies ag-psd binary round-trip (layers, groups, masks, clipping, blend modes,
// alpha lock, guides, DPI, editable text), PNG pHYs / JPEG JFIF DPI injectors, alpha trimming,
// custom aspect ratios, and byte/savings formatting — all offline in Node.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DEFAULT_ADJUSTMENTS, defaultDepthFx, defaultRelight } from '../demoProjects'
import {
	computeCustomAspectDim,
	computeOpaqueAlphaBounds,
	computeScaledExportDims,
	formatByteSize,
	formatExtensionForMime,
	formatSavingsDelta,
	injectJpegDpiHeader,
	injectPngDpiChunk,
	readJpegDpi,
	readPngDpi
} from '../exportUtils'
import {
	encodeRgbaToPngBytes,
	exportDocumentToPsd,
	imageLabBlendModeToPsd,
	importPsdToDocument,
	isPsdFileName,
	psdBlendModeToImageLab
} from '../psdInterop'
import {
	createDefaultFxItem,
	type BevelFxItem,
	type ColorOverlayFxItem,
	type DropShadowFxItem,
	type StrokeFxItem
} from '../layerFx/fxSchema'
import type { BlendMode, StudioDocument } from '../types'

function makeSolidPngDataUrl(
	width: number,
	height: number,
	r: number,
	g: number,
	b: number,
	a = 255
): string {
	const rgba = new Uint8ClampedArray(width * height * 4)
	for (let i = 0; i < width * height; i++) {
		rgba[i * 4] = r
		rgba[i * 4 + 1] = g
		rgba[i * 4 + 2] = b
		rgba[i * 4 + 3] = a
	}
	const bytes = encodeRgbaToPngBytes(rgba, width, height)
	return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`
}

function makeMaskPngDataUrl(width: number, height: number): string {
	const rgba = new Uint8ClampedArray(width * height * 4)
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			// Left half revealed (white / alpha 255), right half hidden (black / alpha 0)
			const val = x < width / 2 ? 255 : 0
			const idx = (y * width + x) * 4
			rgba[idx] = val
			rgba[idx + 1] = val
			rgba[idx + 2] = val
			rgba[idx + 3] = val
		}
	}
	const bytes = encodeRgbaToPngBytes(rgba, width, height)
	return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`
}

describe('psdInterop — Layered PSD Import & Export', () => {
	it('maps all 12 ImageLab blend modes bidirectionally to PSD blend modes', () => {
		const modes: BlendMode[] = [
			'normal',
			'multiply',
			'screen',
			'overlay',
			'darken',
			'lighten',
			'color-dodge',
			'color-burn',
			'hard-light',
			'soft-light',
			'difference',
			'exclusion'
		]
		for (const mode of modes) {
			const psdMode = imageLabBlendModeToPsd(mode)
			assert.equal(psdBlendModeToImageLab(psdMode), mode)
		}
		assert.equal(psdBlendModeToImageLab('pass through'), 'normal')
		assert.equal(psdBlendModeToImageLab(undefined), 'normal')
	})

	it('detects .psd file names case-insensitively and rejects invalid binary headers', () => {
		assert.equal(isPsdFileName('Poster_Final.PSD'), true)
		assert.equal(isPsdFileName('photo.psd'), true)
		assert.equal(isPsdFileName('project.imagelab'), false)
		assert.throws(() => importPsdToDocument(new Uint8Array([1, 2, 3, 4, 5]), 'bad.psd'), /Invalid/)
	})

	it('round-trips a multi-layer document with groups, masks, clipping, guides, DPI, and editable text', async () => {
		const bgDataUrl = makeSolidPngDataUrl(16, 12, 240, 232, 220, 255)
		const copperDataUrl = makeSolidPngDataUrl(8, 8, 196, 104, 30, 255)
		const maskDataUrl = makeMaskPngDataUrl(8, 8)
		const textFallbackUrl = makeSolidPngDataUrl(10, 4, 34, 27, 22, 255)

		const sourceDoc: StudioDocument = {
			id: 'doc_psd_test',
			name: 'Atelier Poster',
			formatVersion: 1,
			width: 16,
			height: 12,
			dpi: 300,
			aspectRatio: '4:3',
			backgroundColor: '#f9f6f1',
			layers: [
				{
					id: 'l_bg',
					name: 'Paper Base',
					kind: 'raster',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x: 0,
					y: 0,
					width: 16,
					height: 12,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.2,
					srcDataUrl: bgDataUrl,
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				},
				{
					id: 'l_subject',
					name: 'Copper Foil',
					kind: 'raster',
					visible: true,
					locked: false,
					opacity: 0.8,
					blendMode: 'multiply',
					x: 4,
					y: 2,
					width: 8,
					height: 8,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.6,
					srcDataUrl: copperDataUrl,
					maskDataUrl,
					maskMode: 'opacity',
					maskDisabled: false,
					maskDensity: 0.75,
					maskInverted: false,
					maskFeather: 2,
					clippedToBelow: true,
					alphaLock: true,
					groupId: 'grp_hero',
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				},
				{
					id: 'l_title',
					name: 'Headline',
					kind: 'text',
					visible: false,
					locked: false,
					opacity: 1,
					blendMode: 'screen',
					x: 2,
					y: 1,
					width: 10,
					height: 4,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.8,
					srcDataUrl: textFallbackUrl,
					textStyle: {
						text: 'OPEN LABS',
						fontFamily: 'Raleway',
						fontSize: 28,
						fontWeight: 700,
						italic: false,
						letterSpacing: 0,
						lineHeight: 1.2,
						color: '#c4681e',
						align: 'center',
						shadowBlur: 0,
						shadowColor: 'rgba(0,0,0,0.35)',
						shadowOffsetX: 0,
						shadowOffsetY: 0
					},
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
			],
			groups: [
				{
					id: 'grp_hero',
					name: 'Hero Artwork',
					visible: true,
					locked: false,
					opacity: 0.9,
					collapsed: true
				}
			],
			guides: [
				{ id: 'g1', axis: 'x', pos: 8 },
				{ id: 'g2', axis: 'y', pos: 6 }
			],
			selectedLayerId: 'l_subject',
			relight: defaultRelight(),
			depthFx: defaultDepthFx(),
			references: [],
			brandKit: { swatches: [], fonts: [] },
			conversation: [],
			history: [],
			historyIndex: -1,
			modifiedAt: Date.now()
		}

		const psdBytes = await exportDocumentToPsd(sourceDoc, {
			includeComposite: true,
			preserveText: true,
			includeMasks: true,
			includeGroups: true,
			dpi: 300
		})

		// Verify standard Adobe 8BPS magic header
		assert.equal(String.fromCharCode(...psdBytes.subarray(0, 4)), '8BPS')
		assert.ok(psdBytes.byteLength > 100)

		const imported = importPsdToDocument(psdBytes, 'Atelier_Poster.psd')
		assert.equal(imported.name, 'Atelier_Poster')
		assert.equal(imported.width, 16)
		assert.equal(imported.height, 12)
		assert.equal(imported.dpi, 300)
		assert.equal(imported.layers.length, 3)

		// Layer 0: Paper Base
		const l0 = imported.layers.find((l) => l.name === 'Paper Base')
		assert.ok(l0, 'Paper Base layer should round-trip')
		assert.equal(l0.kind, 'raster')
		assert.equal(l0.blendMode, 'normal')
		assert.ok(l0.srcDataUrl?.startsWith('data:image/png;base64,'))

		// Layer 1: Copper Foil inside Hero Artwork group with mask, clipping, alpha lock, multiply
		const l1 = imported.layers.find((l) => l.name === 'Copper Foil')
		assert.ok(l1, 'Copper Foil layer should round-trip')
		assert.equal(l1.blendMode, 'multiply')
		assert.ok(Math.abs(l1.opacity - 0.8) < 0.02)
		assert.equal(l1.x, 4)
		assert.equal(l1.y, 2)
		assert.equal(l1.clippedToBelow, true)
		assert.equal(l1.alphaLock, true)
		assert.ok(l1.maskDataUrl?.startsWith('data:image/png;base64,'))
		assert.equal(l1.maskMode, 'opacity')
		assert.ok(Math.abs((l1.maskDensity ?? 1) - 0.75) < 0.02)
		assert.equal(l1.maskFeather, 2)

		// Group check
		assert.equal(imported.groups?.length, 1)
		const grp = imported.groups![0]!
		assert.equal(grp.name, 'Hero Artwork')
		assert.equal(grp.collapsed, true)
		assert.equal(l1.groupId, grp.id)

		// Layer 2: Editable text layer
		const l2 = imported.layers.find((l) => l.name === 'Headline')
		assert.ok(l2, 'Headline text layer should round-trip')
		assert.equal(l2.kind, 'text')
		assert.equal(l2.visible, false)
		assert.equal(l2.blendMode, 'screen')
		assert.equal(l2.textStyle?.text, 'OPEN LABS')
		assert.equal(l2.textStyle?.fontSize, 28)
		assert.equal(l2.textStyle?.color, '#c4681e')
		assert.equal(l2.textStyle?.align, 'center')

		// Ruler guides check
		assert.equal(imported.guides?.length, 2)
		assert.deepEqual(
			imported.guides?.map((g) => ({ axis: g.axis, pos: g.pos })),
			[
				{ axis: 'x', pos: 8 },
				{ axis: 'y', pos: 6 }
			]
		)

		// History anchor created on open
		assert.equal(imported.history.length, 1)
		assert.equal(imported.historyIndex, 0)
	})

	it('emits a locked Background layer matching doc.backgroundColor for transparent paint layers and respects includeBackground: false', async () => {
		// Semi-transparent painted layer (alpha=0 outside a tiny stroke)
		const w = 8
		const h = 8
		const strokeRgba = new Uint8ClampedArray(w * h * 4)
		strokeRgba[0] = 196
		strokeRgba[1] = 104
		strokeRgba[2] = 30
		strokeRgba[3] = 255
		const paintUrl = `data:image/png;base64,${Buffer.from(encodeRgbaToPngBytes(strokeRgba, w, h)).toString('base64')}`

		const paintDoc: StudioDocument = {
			id: 'doc_psd_bg_test',
			name: 'Painted Sketch',
			formatVersion: 1,
			width: w,
			height: h,
			dpi: 72,
			aspectRatio: '1:1',
			backgroundColor: '#f6f3ec',
			layers: [
				{
					id: 'l_paint_1',
					name: 'Paint Layer 1',
					kind: 'raster',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x: 0,
					y: 0,
					width: w,
					height: h,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					srcDataUrl: paintUrl,
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
			],
			selectedLayerId: 'l_paint_1',
			relight: defaultRelight(),
			depthFx: defaultDepthFx(),
			references: [],
			brandKit: { swatches: [], fonts: [] },
			conversation: [],
			history: [],
			historyIndex: -1,
			modifiedAt: Date.now()
		}

		// 1. Default export emits bottom locked 'Background' + 'Paint Layer 1'
		const psdWithBg = await exportDocumentToPsd(paintDoc)
		const importedWithBg = importPsdToDocument(psdWithBg, 'Painted_Sketch.psd')
		assert.equal(importedWithBg.layers.length, 2)
		assert.equal(importedWithBg.layers[0]!.name, 'Background')
		assert.equal(importedWithBg.layers[0]!.locked, true)
		assert.equal(importedWithBg.layers[1]!.name, 'Paint Layer 1')

		// 2. Re-exporting a doc that already has 'Background' does not duplicate it
		const reExported = await exportDocumentToPsd(importedWithBg)
		const reImported = importPsdToDocument(reExported, 'ReExport.psd')
		assert.equal(reImported.layers.length, 2)
		assert.equal(reImported.layers[0]!.name, 'Background')

		// 3. Explicit includeBackground: false omits the synthetic Background layer
		const psdNoBg = await exportDocumentToPsd(paintDoc, { includeBackground: false })
		const importedNoBg = importPsdToDocument(psdNoBg, 'No_Bg.psd')
		assert.equal(importedNoBg.layers.length, 1)
		assert.equal(importedNoBg.layers[0]!.name, 'Paint Layer 1')

		// 4. Transparent document background omits Background even when includeBackground is true
		const psdTransparent = await exportDocumentToPsd({
			...paintDoc,
			backgroundColor: 'transparent'
		})
		const importedTransparent = importPsdToDocument(psdTransparent, 'Transparent.psd')
		assert.equal(importedTransparent.layers.length, 1)
		assert.equal(importedTransparent.layers[0]!.name, 'Paint Layer 1')
	})

	it('round-trips Layer Styles v2 (multi-instance shadows/strokes/overlays, bevel, satin, glows, fillOpacity, Blend If)', async () => {
		const fgUrl = makeSolidPngDataUrl(12, 12, 196, 104, 30, 255)
		const ds1 = {
			...(createDefaultFxItem('drop-shadow', 'ds-1') as DropShadowFxItem),
			color: '#1b1410',
			distance: 10,
			size: 16,
			opacity: 0.4
		}
		const ds2 = {
			...(createDefaultFxItem('drop-shadow', 'ds-2') as DropShadowFxItem),
			color: '#3a2214',
			distance: 24,
			size: 32,
			opacity: 0.25,
			useGlobalLight: false,
			angle: 60
		}
		const st1 = {
			...(createDefaultFxItem('stroke', 'st-1') as StrokeFxItem),
			color: '#f8f4ed',
			size: 6,
			position: 'outside' as const
		}
		const st2 = {
			...(createDefaultFxItem('stroke', 'st-2') as StrokeFxItem),
			color: '#c4681e',
			size: 2,
			position: 'inside' as const
		}
		const co1 = {
			...(createDefaultFxItem('color-overlay', 'co-1') as ColorOverlayFxItem),
			color: '#d49d3b',
			opacity: 0.5
		}
		const bv = {
			...(createDefaultFxItem('bevel', 'bv-1') as BevelFxItem),
			style: 'emboss' as const,
			technique: 'chisel-hard' as const,
			depth: 1.5,
			size: 8
		}
		const doc: StudioDocument = {
			id: 'doc_psd_fx',
			name: 'FX RoundTrip',
			formatVersion: 1,
			width: 12,
			height: 12,
			aspectRatio: '1:1',
			backgroundColor: '#f9f6f1',
			layers: [
				{
					id: 'l_styled',
					name: 'Styled Badge',
					kind: 'raster',
					visible: true,
					locked: false,
					opacity: 0.9,
					fillOpacity: 0.35,
					blendMode: 'normal',
					blendOptions: {
						transparencyShapesLayer: false,
						blendIf: {
							gray: {
								srcMin: 20,
								srcMinFeather: 60,
								srcMaxFeather: 210,
								srcMax: 245,
								dstMin: 10,
								dstMinFeather: 40,
								dstMaxFeather: 220,
								dstMax: 250
							},
							red: {
								srcMin: 50,
								srcMinFeather: 50,
								srcMaxFeather: 255,
								srcMax: 255,
								dstMin: 0,
								dstMinFeather: 0,
								dstMaxFeather: 255,
								dstMax: 255
							}
						}
					},
					effects: {
						enabled: true,
						items: [
							ds1,
							ds2,
							createDefaultFxItem('inner-shadow', 'is-1'),
							createDefaultFxItem('outer-glow', 'og-1'),
							createDefaultFxItem('inner-glow', 'ig-1'),
							bv,
							createDefaultFxItem('satin', 'sa-1'),
							co1,
							createDefaultFxItem('gradient-overlay', 'go-1'),
							createDefaultFxItem('pattern-overlay', 'po-1'),
							st1,
							st2
						]
					},
					x: 0,
					y: 0,
					width: 12,
					height: 12,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					srcDataUrl: fgUrl,
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
			],
			selectedLayerId: 'l_styled',
			relight: defaultRelight(),
			depthFx: defaultDepthFx(),
			references: [],
			brandKit: { swatches: [], fonts: [] },
			conversation: [],
			history: [],
			historyIndex: -1,
			modifiedAt: Date.now()
		}

		const psdBytes = await exportDocumentToPsd(doc, { includeBackground: false })
		const imported = importPsdToDocument(psdBytes, 'FX_RoundTrip.psd')
		const styled = imported.layers.find((l) => l.name === 'Styled Badge')
		assert.ok(styled)
		assert.ok(Math.abs((styled.fillOpacity ?? 1) - 0.35) < 0.02)
		assert.equal(styled.blendOptions?.transparencyShapesLayer, false)
		assert.deepEqual(styled.blendOptions?.blendIf?.gray, doc.layers[0]!.blendOptions!.blendIf!.gray)
		assert.deepEqual(styled.blendOptions?.blendIf?.red, doc.layers[0]!.blendOptions!.blendIf!.red)

		const items = styled.effects?.items ?? []
		assert.equal(items.filter((i) => i.kind === 'drop-shadow').length, 2)
		assert.equal(items.filter((i) => i.kind === 'inner-shadow').length, 1)
		assert.equal(items.filter((i) => i.kind === 'outer-glow').length, 1)
		assert.equal(items.filter((i) => i.kind === 'inner-glow').length, 1)
		assert.equal(items.filter((i) => i.kind === 'bevel').length, 1)
		assert.equal(items.filter((i) => i.kind === 'satin').length, 1)
		assert.equal(items.filter((i) => i.kind === 'color-overlay').length, 1)
		assert.equal(items.filter((i) => i.kind === 'gradient-overlay').length, 1)
		assert.equal(items.filter((i) => i.kind === 'pattern-overlay').length, 1)
		assert.equal(items.filter((i) => i.kind === 'stroke').length, 2)

		const outBevel = items.find((i) => i.kind === 'bevel') as BevelFxItem
		assert.equal(outBevel.style, 'emboss')
		assert.equal(outBevel.technique, 'chisel-hard')
	})
})

describe('exportUtils — Scaling, Alpha Trim, Savings & Binary DPI Metadata', () => {
	it('formats byte sizes, savings deltas, and extensions cleanly', () => {
		assert.equal(formatByteSize(512), '512 B')
		assert.equal(formatByteSize(2048), '2.0 KB')
		assert.equal(formatByteSize(1.5 * 1024 * 1024), '1.50 MB')
		assert.equal(formatSavingsDelta(320, 1000), '-68% vs PNG')
		assert.equal(formatSavingsDelta(1250, 1000), '+25% vs PNG')
		assert.equal(formatSavingsDelta(1000, 1000), 'Same as PNG')
		assert.equal(formatSavingsDelta(500, null), null)
		assert.equal(formatExtensionForMime('image/png'), 'png')
		assert.equal(formatExtensionForMime('image/webp'), 'webp')
		assert.equal(formatExtensionForMime('image/jpeg'), 'jpg')
		assert.equal(formatExtensionForMime('image/avif'), 'avif')
	})

	it('computes scaled dimensions and aspect-locked custom dimensions accurately', () => {
		assert.deepEqual(computeScaledExportDims(1920, 1080, 0.5), { width: 960, height: 540 })
		assert.deepEqual(computeScaledExportDims(1920, 1080, 2), { width: 3840, height: 2160 })
		assert.deepEqual(computeCustomAspectDim('width', 1280, 1920, 1080), {
			width: 1280,
			height: 720
		})
		assert.deepEqual(computeCustomAspectDim('height', 540, 1920, 1080), {
			width: 960,
			height: 540
		})
	})

	it('detects tight opaque bounding box for transparent margin trimming', () => {
		const w = 10
		const h = 8
		const rgba = new Uint8ClampedArray(w * h * 4)
		// Empty canvas returns null
		assert.equal(computeOpaqueAlphaBounds(rgba, w, h), null)

		// Paint pixels at (2, 3) and (7, 5)
		rgba[(3 * w + 2) * 4 + 3] = 255
		rgba[(5 * w + 7) * 4 + 3] = 180
		assert.deepEqual(computeOpaqueAlphaBounds(rgba, w, h), {
			x: 2,
			y: 3,
			width: 6,
			height: 3
		})
	})

	it('injects and replaces PNG pHYs DPI metadata cleanly', () => {
		const rgba = new Uint8ClampedArray(4 * 4 * 4).fill(255)
		const basePng = encodeRgbaToPngBytes(rgba, 4, 4)
		assert.equal(readPngDpi(basePng), null)

		const png300 = injectPngDpiChunk(basePng, 300)
		assert.equal(readPngDpi(png300), 300)
		assert.equal(png300.length, basePng.length + 21)

		// Replacing existing pHYs chunk should not duplicate it
		const png150 = injectPngDpiChunk(png300, 150)
		assert.equal(readPngDpi(png150), 150)
		assert.equal(png150.length, png300.length)
	})

	it('patches existing JPEG JFIF APP0 DPI or inserts APP0 on bare SOI stream', () => {
		// Minimal bare SOI + EOI stream
		const bareJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
		assert.equal(readJpegDpi(bareJpeg), null)

		const withApp0 = injectJpegDpiHeader(bareJpeg, 300)
		assert.equal(readJpegDpi(withApp0), 300)
		assert.equal(withApp0.length, bareJpeg.length + 18)

		// Patching an existing JFIF APP0 should update in-place without growing length
		const patched = injectJpegDpiHeader(withApp0, 144)
		assert.equal(readJpegDpi(patched), 144)
		assert.equal(patched.length, withApp0.length)
	})
})
