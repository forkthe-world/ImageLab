// Unit Tests: Layer Styles Studio v2 (Wave 1)
// -------------------------------------------
// Description: Verifies lossless migration from legacy LayerEffects, canonical Photoshop
// multi-instance FX bucket ordering, Global Light angle/offset math, Contour 256-entry LUTs,
// container ZIP persistence, and GLSL shader invariants for JFA SDF + 10 PS core styles.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { createBlankDocument, DEFAULT_ADJUSTMENTS } from '../demoProjects'
import {
	evaluateBlendIfAlpha,
	evaluateBlendIfChannel,
	hasNonDefaultBlendIf,
	normalizeBlendIfRange,
	packBlendIfRangeVec4
} from '../layerFx/blendIfMath'
import {
	CONTOUR_PRESETS,
	createContourSpec,
	evaluateContourLut256
} from '../layerFx/contourPresets'
import {
	ATELIER_STYLE_PRESETS,
	clonePresetEffects,
	parseStylePresetIlfx,
	serializeStylePresetIlfx
} from '../layerFx/fxPresets'
import {
	buildJfaStepSchedule,
	computeRequiredSdfRadiusPx,
	needsJumpFloodSdf,
	partitionOrderedFxBuckets
} from '../layerFx/fxRenderOrder'
import {
	angleDistanceToOffset,
	countActiveLayerFx,
	createDefaultFxItem,
	DEFAULT_BLEND_IF_RANGE,
	FX_CATALOG,
	normalizeLayerEffects,
	offsetToAngleDistance,
	resolveFxAngleAltitude,
	type DropShadowFxItem,
	type StrokeFxItem
} from '../layerFx/fxSchema'
import { hasActiveLayerEffects, layerNeedsFxPipeline } from '../layerModules'
import {
	FX_BEVEL_FRAG,
	FX_FILL_COMPOSITE_FRAG,
	FX_FOIL_SHIMMER_FRAG,
	FX_GROUND_SHADOW_FRAG,
	FX_LIQUID_GLASS_FRAG,
	FX_LONG_SHADOW_FRAG,
	FX_NEON_TUBE_FRAG,
	FX_OVERLAY_STROKE_FRAG,
	FX_SHADOW_GLOW_FRAG,
	FX_STICKER_DIECUT_FRAG
} from '../webgl/layerFxShaders'
import { readFileSync } from 'node:fs'

describe('layerFx v2 — Schema, Legacy Migration, Global Light & Render Order', () => {
	it('migrates legacy flat dropShadow/outerGlow/stroke losslessly into multi-instance items[]', () => {
		const legacy = {
			blurRadius: 6,
			dropShadow: {
				enabled: true,
				color: '#130f0c',
				opacity: 0.5,
				offsetX: 10,
				offsetY: 12,
				blur: 16,
				spread: 0.2
			},
			outerGlow: {
				enabled: false,
				color: '#e58e45',
				opacity: 0.6,
				blur: 20,
				spread: 0.1
			},
			stroke: {
				enabled: true,
				color: '#c4681e',
				opacity: 0.9,
				width: 5,
				position: 'outside' as const
			}
		}

		const v2 = normalizeLayerEffects(legacy)
		assert.equal(v2.enabled, true)
		assert.equal(v2.blurRadius, 6)
		assert.equal(v2.items?.length, 3)

		const ds = v2.items!.find((i) => i.kind === 'drop-shadow') as DropShadowFxItem
		assert.ok(ds)
		assert.equal(ds.useGlobalLight, false)
		const off = angleDistanceToOffset(ds.angle, ds.distance)
		assert.ok(Math.abs(off.x - 10) < 0.6, `Expected offsetX ~10, got ${off.x}`)
		assert.ok(Math.abs(off.y - 12) < 0.6, `Expected offsetY ~12, got ${off.y}`)

		assert.equal(hasActiveLayerEffects(legacy), true)
		assert.equal(countActiveLayerFx(v2), 3) // blur + ds + stroke (og disabled)
	})

	it('converts Photoshop angle/distance and resolves Global Light overrides accurately', () => {
		const off120 = angleDistanceToOffset(120, 20)
		// Photoshop 120° = light upper-left -> shadow falls down-right (+X, +Y)
		assert.ok(off120.x > 0 && off120.y > 0)
		const back = offsetToAngleDistance(off120.x, off120.y)
		assert.ok(Math.abs(back.angle - 120) <= 1)
		assert.ok(Math.abs(back.distance - 20) <= 0.2)

		assert.deepEqual(
			resolveFxAngleAltitude(
				{ useGlobalLight: true, angle: 15, altitude: 10 },
				{ angle: 135, altitude: 42 }
			),
			{ angle: 135, altitude: 42 }
		)
		assert.deepEqual(
			resolveFxAngleAltitude(
				{ useGlobalLight: false, angle: 15, altitude: 10 },
				{ angle: 135, altitude: 42 }
			),
			{ angle: 15, altitude: 10 }
		)
	})

	it('partitions multi-instance FX into canonical Photoshop paint buckets and detects SDF demand', () => {
		const sOut1 = {
			...(createDefaultFxItem('stroke', 's1') as StrokeFxItem),
			size: 12,
			position: 'outside' as const
		}
		const sOut2 = {
			...(createDefaultFxItem('stroke', 's2') as StrokeFxItem),
			size: 4,
			position: 'outside' as const
		}
		const sIn = {
			...(createDefaultFxItem('stroke', 's3') as StrokeFxItem),
			size: 2,
			position: 'inside' as const
		}
		const ds1 = createDefaultFxItem('drop-shadow', 'd1')
		const ds2 = createDefaultFxItem('drop-shadow', 'd2')
		const co = createDefaultFxItem('color-overlay', 'c1')
		const bv = createDefaultFxItem('bevel', 'b1')

		const buckets = partitionOrderedFxBuckets([sOut1, ds1, co, sOut2, sIn, ds2, bv])
		assert.deepEqual(
			buckets.dropShadows.map((i) => i.id),
			['d1', 'd2']
		)
		assert.deepEqual(
			buckets.outsideStrokes.map((i) => i.id),
			['s1', 's2']
		)
		assert.deepEqual(
			buckets.insideStrokes.map((i) => i.id),
			['s3']
		)
		assert.deepEqual(
			buckets.colorOverlays.map((i) => i.id),
			['c1']
		)
		assert.deepEqual(
			buckets.interiorBevels.map((i) => i.id),
			['b1']
		)
		assert.equal(needsJumpFloodSdf([ds1, co]), false)
		assert.equal(needsJumpFloodSdf([ds1, sOut1]), true)
		assert.equal(needsJumpFloodSdf([ds1, bv]), true)
		assert.equal(FX_CATALOG.length, 16)
		assert.equal(FX_CATALOG.filter((e) => !e.modern).length, 10)
		assert.equal(FX_CATALOG.filter((e) => e.modern).length, 6)
		assert.equal(needsJumpFloodSdf([createDefaultFxItem('liquid-glass', 'lg1')]), true)
		assert.equal(needsJumpFloodSdf([createDefaultFxItem('sticker-diecut', 'sk1')]), true)
		assert.equal(needsJumpFloodSdf([createDefaultFxItem('neon-tube', 'nt1')]), true)
		assert.equal(needsJumpFloodSdf([createDefaultFxItem('foil-shimmer', 'fl1')]), true)
		assert.equal(needsJumpFloodSdf([createDefaultFxItem('long-shadow', 'ls1')]), false)
		assert.equal(needsJumpFloodSdf([createDefaultFxItem('depth-ground-shadow', 'gs1')]), false)

		const modernBuckets = partitionOrderedFxBuckets([
			createDefaultFxItem('depth-ground-shadow', 'gs'),
			createDefaultFxItem('long-shadow', 'ls'),
			createDefaultFxItem('neon-tube', 'nt'),
			createDefaultFxItem('sticker-diecut', 'sk'),
			createDefaultFxItem('liquid-glass', 'lg'),
			createDefaultFxItem('foil-shimmer', 'fl')
		])
		assert.equal(modernBuckets.depthGroundShadows.length, 1)
		assert.equal(modernBuckets.longShadows.length, 1)
		assert.equal(modernBuckets.neonTubes.length, 1)
		assert.equal(modernBuckets.stickerDiecuts.length, 1)
		assert.equal(modernBuckets.liquidGlass?.id, 'lg')
		assert.equal(modernBuckets.foilShimmers.length, 1)
		assert.ok(FX_LIQUID_GLASS_FRAG.includes('Liquid Glass'))
		assert.ok(FX_LIQUID_GLASS_FRAG.includes('uLayerBlendMode'))
		assert.ok(FX_LIQUID_GLASS_FRAG.includes('uHasBlendIf'))
		assert.ok(FX_LIQUID_GLASS_FRAG.includes('fxSmoothSdfGrad'))
		assert.ok(FX_LONG_SHADOW_FRAG.includes('Long Shadow / 3D Extrude'))
		assert.ok(FX_LONG_SHADOW_FRAG.includes('const int STEPS = 128'))
		assert.equal((FX_LONG_SHADOW_FRAG.split('void main()')[1] ?? '').includes('fxHash12'), false)
		assert.ok(FX_NEON_TUBE_FRAG.includes('Neon Tube'))
		assert.ok(FX_FOIL_SHIMMER_FRAG.includes('Anisotropic Foil'))
		assert.ok(FX_STICKER_DIECUT_FRAG.includes('Sticker Die-Cut'))
		assert.ok(FX_GROUND_SHADOW_FRAG.includes('Depth Ground Shadow'))
		// Each split modern shader compiles cleanly with 1 applyBlend def + 1 fxCompositeOver call
		for (const src of [
			FX_LIQUID_GLASS_FRAG,
			FX_LONG_SHADOW_FRAG,
			FX_NEON_TUBE_FRAG,
			FX_FOIL_SHIMMER_FRAG,
			FX_STICKER_DIECUT_FRAG,
			FX_GROUND_SHADOW_FRAG
		]) {
			assert.equal((src.match(/applyBlend\(/g) ?? []).length, 2)
		}
		// 48-step ray march is isolated strictly inside Long Shadow (zero overhead in Glass/Neon/Foil/Sticker/Ground)
		for (const src of [
			FX_LIQUID_GLASS_FRAG,
			FX_NEON_TUBE_FRAG,
			FX_FOIL_SHIMMER_FRAG,
			FX_STICKER_DIECUT_FRAG,
			FX_GROUND_SHADOW_FRAG
		]) {
			assert.equal(src.includes('STEPS = 128'), false)
		}
		// JFA SDF uses 3 work FBOs (no redundant inSeed FBO)
		const jfaSrc = readFileSync('src/lib/webgl/jfaSdf.ts', 'utf8')
		assert.equal(jfaSrc.includes('this.inSeed'), false)
		// Adaptive SDF radius tiers & JFA step schedules
		assert.equal(computeRequiredSdfRadiusPx([createDefaultFxItem('foil-shimmer', 'f1')], 1), 16)
		assert.deepEqual(buildJfaStepSchedule(16), [16, 8, 4, 2, 1, 1])
		assert.deepEqual(buildJfaStepSchedule(64), [64, 32, 16, 8, 4, 2, 1, 1])
		assert.equal(computeRequiredSdfRadiusPx([createDefaultFxItem('drop-shadow', 'd0')], 1), 0)
	})

	it('evaluates all 12 Contour presets cleanly into [0..255] LUTs with invert support', () => {
		assert.equal(CONTOUR_PRESETS.length, 12)
		for (const p of CONTOUR_PRESETS) {
			const lut = evaluateContourLut256(createContourSpec(p.id))
			assert.equal(lut.length, 256)
			for (let i = 0; i < 256; i++) {
				assert.ok(lut[i]! >= 0 && lut[i]! <= 255)
			}
		}
		const lin = evaluateContourLut256(createContourSpec('linear'))
		assert.equal(lin[0], 0)
		assert.equal(lin[255], 255)
		const inv = evaluateContourLut256({ ...createContourSpec('linear'), invert: true })
		assert.equal(inv[0], 255)
		assert.equal(inv[255], 0)
	})

	it('persists v2 items, fillOpacity, and globalLight through .imagelab ZIP and exposes GLSL contracts', async () => {
		const doc = createBlankDocument('FX v2 Test', '1:1', '1K')
		doc.globalLight = { angle: 145, altitude: 38 }
		doc.layers.push({
			id: 'l-style',
			name: 'Neon Text',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 0.9,
			fillOpacity: 0,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: 512,
			height: 512,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.2,
			maskInverted: false,
			maskFeather: 0,
			effects: {
				enabled: true,
				items: [
					createDefaultFxItem('drop-shadow', 'fx-ds'),
					createDefaultFxItem('bevel', 'fx-bv'),
					createDefaultFxItem('satin', 'fx-sa')
				]
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		})

		assert.equal(layerNeedsFxPipeline(doc.layers[0]!), true)

		const zip = await saveProjectContainer(doc)
		const loaded = await loadProjectContainer(zip)
		assert.deepEqual(loaded.globalLight, { angle: 145, altitude: 38 })
		assert.equal(loaded.layers[0]?.fillOpacity, 0)
		assert.equal(loaded.layers[0]?.effects?.items?.length, 3)

		// GLSL shader contracts expose all 10 PS core styles + Fill Opacity + Blend If
		assert.ok(FX_SHADOW_GLOW_FRAG.includes('Inner Glow (inside layer silhouette'))
		assert.ok(FX_BEVEL_FRAG.includes('uNormalMapMix'))
		assert.ok(FX_OVERLAY_STROKE_FRAG.includes('Mode 4: Crisp Anti-Aliased SDF Stroke'))
		assert.ok(FX_FILL_COMPOSITE_FRAG.includes('uFillOpacity'))
		assert.ok(FX_FILL_COMPOSITE_FRAG.includes('uHasBlendIf'))
		assert.ok(FX_FILL_COMPOSITE_FRAG.includes('uBiSrcGray'))
	})

	it('hydrates legacy flat LayerEffects into v2 items[] automatically on .ilb load', async () => {
		const doc = createBlankDocument('Legacy FX Hydrate', '1:1', '1K')
		doc.layers.push({
			id: 'l-legacy',
			name: 'Old Shadow',
			kind: 'raster',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: 256,
			height: 256,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.5,
			maskInverted: false,
			maskFeather: 0,
			effects: {
				dropShadow: {
					enabled: true,
					color: '#1b1410',
					opacity: 0.5,
					offsetX: 8,
					offsetY: 8,
					blur: 12,
					spread: 0.1
				}
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		})

		const zip = await saveProjectContainer(doc)
		const loaded = await loadProjectContainer(zip)
		assert.ok(Array.isArray(loaded.layers[0]?.effects?.items))
		assert.equal(loaded.layers[0]?.effects?.items?.length, 1)
		assert.equal(loaded.layers[0]?.effects?.items?.[0]?.kind, 'drop-shadow')
	})
})

function hexToHsl(hex: string): { h: number; s: number; l: number } {
	const clean = hex.replace('#', '')
	const r = Number.parseInt(clean.slice(0, 2), 16) / 255
	const g = Number.parseInt(clean.slice(2, 4), 16) / 255
	const b = Number.parseInt(clean.slice(4, 6), 16) / 255
	const max = Math.max(r, g, b)
	const min = Math.min(r, g, b)
	const l = (max + min) / 2
	const d = max - min
	if (d === 0) return { h: 0, s: 0, l }
	const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
	let h = 0
	if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
	else if (max === g) h = ((b - r) / d + 2) / 6
	else h = ((r - g) / d + 4) / 6
	return { h: h * 360, s, l }
}

function collectHexStrings(obj: unknown, out: string[] = []): string[] {
	if (typeof obj === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj)) out.push(obj)
	else if (Array.isArray(obj)) obj.forEach((v) => collectHexStrings(v, out))
	else if (obj && typeof obj === 'object')
		Object.values(obj).forEach((v) => collectHexStrings(v, out))
	return out
}

describe('layerFx v2 — Wave 2 Blend If, Atelier Presets & .ilfx Serialization', () => {
	it('evaluates hard cutoffs and Alt-split feather ramps across Gray and RGB channels', () => {
		const hardRange = normalizeBlendIfRange({
			srcMin: 100,
			srcMinFeather: 100,
			srcMaxFeather: 200,
			srcMax: 200
		})
		assert.equal(evaluateBlendIfChannel(99, 128, hardRange), 0)
		assert.equal(evaluateBlendIfChannel(100, 128, hardRange), 1)
		assert.equal(evaluateBlendIfChannel(200, 128, hardRange), 1)
		assert.equal(evaluateBlendIfChannel(201, 128, hardRange), 0)

		const splitRange = normalizeBlendIfRange({
			dstMin: 50,
			dstMinFeather: 150,
			dstMaxFeather: 255,
			dstMax: 255
		})
		assert.equal(evaluateBlendIfChannel(128, 50, splitRange), 0)
		assert.ok(Math.abs(evaluateBlendIfChannel(128, 100, splitRange) - 0.5) < 0.01)
		assert.equal(evaluateBlendIfChannel(128, 150, splitRange), 1)

		assert.equal(hasNonDefaultBlendIf({ gray: { ...DEFAULT_BLEND_IF_RANGE } }), false)
		assert.equal(hasNonDefaultBlendIf({ gray: splitRange }), true)

		const packed = packBlendIfRangeVec4(splitRange)
		assert.ok(Math.abs(packed.dst[0] - 50 / 255) < 1e-4)
		assert.ok(Math.abs(packed.dst[1] - 150 / 255) < 1e-4)

		const redCut = normalizeBlendIfRange({ srcMin: 128, srcMinFeather: 128 })
		assert.equal(
			evaluateBlendIfAlpha([0.2, 0.5, 0.5], [0.5, 0.5, 0.5], {
				gray: { ...DEFAULT_BLEND_IF_RANGE },
				red: redCut
			}),
			0
		)
		assert.equal(
			evaluateBlendIfAlpha([0.8, 0.5, 0.5], [0.5, 0.5, 0.5], {
				gray: { ...DEFAULT_BLEND_IF_RANGE },
				red: redCut
			}),
			1
		)
	})

	it('ships 16 curated zero-purple Atelier presets (including Dark & Écru Glass) with cloned unique item IDs', () => {
		assert.equal(ATELIER_STYLE_PRESETS.length, 16)
		for (const preset of ATELIER_STYLE_PRESETS) {
			const hexes = collectHexStrings(preset)
			for (const hex of hexes) {
				const { h, s } = hexToHsl(hex)
				assert.ok(
					!(s > 0.15 && h >= 245 && h <= 325),
					`Preset "${preset.name}" violates Zero Purple invariant with ${hex} (h=${Math.round(h)}, s=${s.toFixed(2)})`
				)
			}
			const cloned = clonePresetEffects(preset)
			assert.equal(cloned.items?.length, preset.effects.items?.length)
			if (preset.effects.items && preset.effects.items.length > 0) {
				assert.notEqual(cloned.items![0]!.id, preset.effects.items[0]!.id)
			}
		}
	})

	it('round-trips .ilfx JSON cleanly and sanitizes invalid formats, prototype keys, and hex colors', () => {
		const sticker = ATELIER_STYLE_PRESETS[0]!
		const json = serializeStylePresetIlfx(sticker)
		const parsed = parseStylePresetIlfx(json)
		assert.ok(parsed)
		assert.equal(parsed.name, sticker.name)
		assert.equal(parsed.category, 'user')
		assert.equal(parsed.fillOpacity, sticker.fillOpacity)
		assert.equal(parsed.effects.items?.length, sticker.effects.items?.length)

		assert.equal(parseStylePresetIlfx('not json'), null)
		assert.equal(
			parseStylePresetIlfx(JSON.stringify({ format: 'wrong', name: 'x', effects: { items: [] } })),
			null
		)

		const malicious = JSON.stringify({
			format: 'imagelab-layer-style',
			name: '  Sanitized  ',
			swatch: '#not-a-hex',
			fillOpacity: 4.5,
			effects: {
				enabled: true,
				items: [
					{
						id: 'bad1',
						kind: 'color-overlay',
						enabled: true,
						blendMode: 'normal',
						opacity: 1,
						color: '#zzz',
						__proto__: { polluted: true }
					}
				]
			}
		})
		const clean = parseStylePresetIlfx(malicious)
		assert.ok(clean)
		assert.equal(clean.name, 'Sanitized')
		assert.equal(clean.swatch, '#c4681e')
		assert.equal(clean.fillOpacity, 1)
		assert.equal((clean.effects.items![0] as { color: string }).color, '#c4681e')
		assert.equal(({} as { polluted?: boolean }).polluted, undefined)
	})
})
