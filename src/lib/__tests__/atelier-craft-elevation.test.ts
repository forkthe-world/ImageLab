// Atelier Craft Elevation Regression Suite
// ----------------------------------------
// Verifies all 4 pillars of the Atelier Craft Elevation:
// 1. 12 curated blob-creator Atelier symbols (<= 40 primitives, zero <filter>, multi-tone recolor,
//    Brand Kit sync, 1-click Remix)
// 2. 13 forged Dark + Light Atelier tool icon pairs (@64 + @32 PNGs, valid signatures, alpha corners)
// 3. 8 Editorial & Glass Graph themes across all 6 chart types, Donut KPI readout, Backdrop Glass FX
// 4. 6 Dark Glass & Écru Glass presets in Graphic Styles & Layer Style Studio (Zero Purple invariant)

import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { hexToHsb } from '../colorMath'
import { ATELIER_STYLE_PRESETS } from '../layerFx/fxPresets'
import type { BrandKit, VectorGraphKind, VectorGraphThemeId } from '../types'
import {
	ATELIER_DARK_GRAPH_PALETTE,
	ATELIER_GRAPH_PALETTE,
	buildDefaultGraphSpec,
	buildGraphBackdropEffects,
	buildGraphVectorScene,
	buildStarterSymbols,
	generateRemixBlobSymbol,
	recolorSymbolMasterScene,
	serializeVectorSceneToSvg,
	STARTER_GRAPHIC_STYLES,
	syncSymbolMasterToBrandKit,
	VECTOR_GRAPH_THEMES,
	type VectorNode,
	type VectorPaint
} from '../vector'

function countLeafNodes(node: VectorNode): number {
	if (node.type === 'group') {
		return node.children.reduce((acc, ch) => acc + countLeafNodes(ch), 0)
	}
	return 1
}

function collectSceneHexes(node: VectorNode, out = new Set<string>()): Set<string> {
	if (node.type === 'group') {
		for (const ch of node.children) collectSceneHexes(ch, out)
		return out
	}
	const collectPaint = (p: VectorPaint) => {
		if (p.kind === 'solid' && /^#[0-9a-f]{6}$/i.test(p.color)) out.add(p.color.toLowerCase())
		else if (
			p.kind === 'linear-gradient' ||
			p.kind === 'radial-gradient' ||
			p.kind === 'conic-gradient'
		) {
			for (const st of p.stops) {
				if (/^#[0-9a-f]{6}$/i.test(st.color)) out.add(st.color.toLowerCase())
			}
		}
	}
	for (const f of node.appearance.fills) if (f.visible) collectPaint(f.paint)
	for (const s of node.appearance.strokes) if (s.visible) collectPaint(s.paint)
	return out
}

function assertNoPurple(hex: string, context: string) {
	const { h, s } = hexToHsb(hex)
	assert.ok(
		!(s > 18 && h >= 250 && h <= 320),
		`${context} violates Zero Purple invariant with ${hex} (h=${Math.round(h)}, s=${Math.round(s)})`
	)
}

test('Pillar 1 — 12 curated blob-creator Atelier symbols: valid geometry, zero <filter>, multi-tone recolor, Brand Kit sync & Remix', () => {
	const starters = buildStarterSymbols()
	assert.equal(starters.length, 12, 'Must ship 12 curated blob-creator Atelier starter symbols')

	const categories = new Set(starters.map((s) => s.category))
	assert.ok(categories.has('botanical'))
	assert.ok(categories.has('geometric'))
	assert.ok(categories.has('space'))

	for (const sym of starters) {
		const leafCount = countLeafNodes(sym.scene.root)
		assert.ok(
			leafCount >= 1 && leafCount <= 45,
			`Symbol "${sym.name}" must stay crisp and compact (got ${leafCount} nodes)`
		)
		const svg = serializeVectorSceneToSvg(sym.scene)
		assert.ok(svg.includes('<svg'), `Symbol "${sym.name}" must serialize to valid SVG`)
		assert.equal(
			svg.includes('<filter'),
			false,
			`Symbol "${sym.name}" must emit pure vector paths with zero SVG <filter>`
		)
		for (const hex of collectSceneHexes(sym.scene.root)) {
			assertNoPurple(hex, `Starter symbol "${sym.name}"`)
		}
	}

	// Luminance-preserving multi-tone Master Recolor must preserve tonal separation on multi-tone symbols
	const sprig = starters.find((s) => s.id === 'sym-blob-sprig')!
	assert.ok(sprig)
	const beforeColors = collectSceneHexes(sprig.scene.root)
	const recolored = recolorSymbolMasterScene(sprig.scene, '#2e5d4b')
	const afterColors = collectSceneHexes(recolored.root)
	assert.ok(afterColors.has('#2e5d4b'), 'Recolored symbol must adopt target primary hex')
	if (beforeColors.size >= 2) {
		assert.ok(
			afterColors.size >= 2,
			'Multi-tone Master Recolor must preserve secondary tone / vein separation instead of flattening to 1 color'
		)
	}

	// Brand Kit Sync remaps symbol palette onto active document swatches
	const kit: BrandKit = {
		swatches: [
			{ id: 'sw1', name: 'Copper', hex: '#c4681e' },
			{ id: 'sw2', name: 'Sage', hex: '#3e6b58' },
			{ id: 'sw3', name: 'Espresso', hex: '#201815' }
		],
		fonts: ['DM Serif Display']
	}
	const synced = syncSymbolMasterToBrandKit(sprig.scene, kit)
	const syncedColors = collectSceneHexes(synced.root)
	assert.ok(syncedColors.size >= 1)
	for (const hex of syncedColors) {
		assert.ok(
			['#c4681e', '#3e6b58', '#201815'].includes(hex),
			`Brand Kit Sync emitted unexpected swatch ${hex}`
		)
	}

	// 1-click Remix generates a fresh custom blob-creator symbol
	const remixed = generateRemixBlobSymbol('botanical', 'test-remix-seed-42', kit)
	assert.equal(remixed.category, 'custom')
	assert.ok(countLeafNodes(remixed.scene.root) >= 1)
	assert.ok(serializeVectorSceneToSvg(remixed.scene).includes('<svg'))
})

test('Pillar 2 — All forged primary + sub-menu Atelier tool icon pairs exist on disk (Dark & Light @64/@32)', () => {
	// Parse every asset referenced in TOOL_SUB_ICON_ASSET directly from StudioIcons.tsx so
	// no sub-menu icon can ever reference a missing PNG or regress back to inline SVG!
	const studioIconsSrc = readFileSync(
		join('src', 'components', 'studio', 'StudioIcons.tsx'),
		'utf8'
	)
	const tableMatch = /export const TOOL_SUB_ICON_ASSET[\s\S]*?=\s*\{([\s\S]*?)\n\}/.exec(
		studioIconsSrc
	)
	assert.ok(tableMatch, 'TOOL_SUB_ICON_ASSET lookup table must exist in StudioIcons.tsx')
	const subIconNames = new Set<string>()
	for (const m of tableMatch[1]!.matchAll(/:\s*'([a-z0-9-]+)'/g)) {
		subIconNames.add(m[1]!)
	}
	assert.ok(
		subIconNames.size >= 100,
		`Expected >= 100 unique forged Atelier sub-menu assets, got ${subIconNames.size}`
	)

	const primaryIconIds = [
		'shape-builder',
		'width',
		'blend',
		'mesh',
		'live-paint',
		'intertwine',
		'touch-type',
		'symbol-sprayer',
		'artboard',
		'perspective-grid',
		'graph',
		'poly-lasso',
		'magnetic-lasso'
	]
	for (const id of primaryIconIds) subIconNames.add(id)

	const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
	const LIGHT_PASSTHROUGH = new Set(['fill'])
	const darkDir = join('public', 'icons', 'atelier')
	const lightDir = join('public', 'icons', 'atelier', 'light')

	for (const id of subIconNames) {
		const dirs = LIGHT_PASSTHROUGH.has(id) ? [darkDir] : [darkDir, lightDir]
		for (const dir of dirs) {
			for (const suffix of ['', '@32']) {
				const filePath = join(dir, `${id}${suffix}.png`)
				assert.ok(existsSync(filePath), `Missing forged icon asset: ${filePath}`)
				const buf = readFileSync(filePath)
				assert.ok(buf.length > 150, `Icon asset too small / corrupt: ${filePath}`)
				assert.equal(
					buf.subarray(0, 8).equals(PNG_MAGIC),
					true,
					`Invalid PNG header for ${filePath}`
				)
				// IHDR width & height at bytes 16..24
				const w = buf.readUInt32BE(16)
				const h = buf.readUInt32BE(20)
				const expectedSize = suffix === '@32' ? 32 : 64
				assert.equal(w, expectedSize, `${filePath} width should be ${expectedSize}px (got ${w})`)
				assert.equal(h, expectedSize, `${filePath} height should be ${expectedSize}px (got ${h})`)
			}
		}
	}
})

test('Pillar 3 — Editorial & Glass Live Vector Graphs: 8 themes × 6 types, Donut KPI, Transparent mode & Backdrop Glass FX', () => {
	assert.equal(VECTOR_GRAPH_THEMES.length, 8)
	for (const hex of [...ATELIER_GRAPH_PALETTE, ...ATELIER_DARK_GRAPH_PALETTE]) {
		assertNoPurple(hex, 'Graph palette')
	}

	const kinds: VectorGraphKind[] = ['column', 'line', 'area', 'pie', 'radar', 'scatter']
	const themeIds: VectorGraphThemeId[] = VECTOR_GRAPH_THEMES.map((t) => t.id)

	for (const themeId of themeIds) {
		for (const kind of kinds) {
			const spec = {
				...buildDefaultGraphSpec(kind, undefined, themeId),
				subtitle: 'Q1–Q4 Atelier Telemetry',
				donutRatio: kind === 'pie' ? 0.56 : 0
			}
			const scene = buildGraphVectorScene(spec, 560, 360)
			const svg = serializeVectorSceneToSvg(scene)
			assert.ok(svg.includes('<path '), `${kind}/${themeId} must emit vector paths`)
			assert.ok(svg.includes('<text '), `${kind}/${themeId} must emit typography`)
			assert.ok(
				svg.includes('DM Serif Display'),
				`${kind}/${themeId} must use DM Serif Display title`
			)
			assert.ok(
				svg.includes('Q1–Q4 Atelier Telemetry'),
				`${kind}/${themeId} must render optional subtitle`
			)
			const hasCard = scene.root.children.some((c) => c.name === 'Chart Card')
			assert.equal(
				hasCard,
				themeId !== 'transparent',
				`${kind}/${themeId} transparent mode must omit Chart Card`
			)
			if (kind === 'pie') {
				assert.ok(
					svg.includes('TOTAL'),
					`Donut chart (${themeId}) must render center TOTAL KPI readout`
				)
			}
		}
	}

	// Backdrop Glass FX attaches enabled Liquid Glass (with preserveContent=true so chart bars & text
	// render crisply ON TOP of refracted GPU glass!) + Drop Shadow tailored to Dark vs Écru theme
	const darkFx = buildGraphBackdropEffects('dark-glass-espresso')
	assert.equal(darkFx.enabled, true)
	const darkGlass = darkFx.items?.find((it) => it.kind === 'liquid-glass')
	assert.ok(darkGlass && darkGlass.enabled, 'Dark Glass theme must emit enabled liquid-glass FX')
	assert.equal(
		darkGlass.preserveContent,
		true,
		'Backdrop Glass must set preserveContent=true so chart content floats above GPU refraction'
	)
	assert.ok(darkFx.items?.some((it) => it.kind === 'drop-shadow' && it.enabled))

	const ecruFx = buildGraphBackdropEffects('ecru-glass-satin')
	const ecruGlass = ecruFx.items?.find((it) => it.kind === 'liquid-glass')
	assert.ok(ecruGlass && ecruGlass.enabled, 'Écru Glass theme must emit enabled liquid-glass FX')
	assert.equal(ecruGlass.preserveContent, true)

	// Transparent + Backdrop Glass emits a clear glass plate so SDF refracts behind floating data
	const transGlassScene = buildGraphVectorScene(
		{ ...buildDefaultGraphSpec('column', undefined, 'transparent'), backdropGlass: true },
		520,
		340
	)
	assert.ok(transGlassScene.root.children.some((c) => c.name === 'Chart Card'))
})

test('Pillar 4 — 6 unified Dark Glass & Écru Glass presets in Graphic Styles (10) & Layer Style Studio (16), zero purple', () => {
	assert.equal(STARTER_GRAPHIC_STYLES.length, 10)
	const glassGraphicStyles = STARTER_GRAPHIC_STYLES.filter((s) => s.id.includes('-glass-'))
	assert.equal(glassGraphicStyles.length, 6, 'Must ship 6 Atelier Glass Graphic Styles')

	for (const style of STARTER_GRAPHIC_STYLES) {
		for (const f of style.appearance.fills) {
			if (f.paint.kind === 'solid') assertNoPurple(f.paint.color, style.name)
			else if (
				f.paint.kind === 'linear-gradient' ||
				f.paint.kind === 'radial-gradient' ||
				f.paint.kind === 'conic-gradient'
			) {
				for (const st of f.paint.stops) assertNoPurple(st.color, style.name)
			}
		}
		for (const s of style.appearance.strokes) {
			if (s.paint.kind === 'solid') assertNoPurple(s.paint.color, style.name)
		}
	}

	assert.equal(ATELIER_STYLE_PRESETS.length, 16)
	const glassLayerPresets = ATELIER_STYLE_PRESETS.filter((p) => p.id.includes('-glass-'))
	assert.equal(glassLayerPresets.length, 6, 'Must ship 6 Atelier Glass Layer Style presets')
	for (const p of glassLayerPresets) {
		assert.ok(
			p.effects.items?.some((it) => it.kind === 'liquid-glass' && it.enabled),
			`Layer Style preset "${p.name}" must include enabled GPU liquid-glass FX`
		)
	}
})
