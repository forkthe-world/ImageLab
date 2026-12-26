import assert from 'node:assert/strict'
import test from 'node:test'
import { buildDerivedAiFilterLayer, collectInheritedArtboardPerception } from '../aiLayerStack'
import { DEFAULT_ADJUSTMENTS, defaultDepthFx, defaultRelight } from '../demoProjects'
import { buildRelightPolishPrompt, summarizeRelightScene } from '../prompts'
import {
	createCustomLightingPreset,
	removeCustomLightingPreset,
	upsertCustomLightingPreset
} from '../relightPresets'
import type { Layer } from '../types'

test('relightPresets: creates, strips doc layer links, overwrites built-ins, and restores cleanly', () => {
	const rig = defaultRelight(true)
	rig.lights[0]!.affectedLayerIds = ['layer-temp-1']
	rig.lights[0]!.color = '#ff9a3c'

	const custom = createCustomLightingPreset('Warm Key', rig)
	assert.equal(custom.name, 'Warm Key')
	assert.equal(custom.swatchPrimary, '#ff9a3c')
	assert.equal(custom.relight.lights[0]!.affectedLayerIds, undefined)
	// Original rig must remain untouched
	assert.deepEqual(rig.lights[0]!.affectedLayerIds, ['layer-temp-1'])

	let list = upsertCustomLightingPreset([], custom)
	assert.equal(list.length, 1)

	const override = createCustomLightingPreset('Studio', rig, {
		id: 'builtin-studio',
		builtInId: 'studio'
	})
	list = upsertCustomLightingPreset(list, override)
	assert.equal(list.length, 2)

	// Re-overwriting same builtInId replaces in place rather than duplicating
	const override2 = createCustomLightingPreset(
		'Studio',
		{ ...rig, roughness: 0.12 },
		{
			id: 'builtin-studio-2',
			builtInId: 'studio'
		}
	)
	list = upsertCustomLightingPreset(list, override2)
	assert.equal(list.length, 2)
	assert.equal(list.find((p) => p.builtInId === 'studio')?.relight.roughness, 0.12)

	// Restoring built-in removes only that slot
	list = removeCustomLightingPreset(list, 'studio')
	assert.equal(list.length, 1)
	assert.equal(list[0]!.id, custom.id)
})

test('collectInheritedArtboardPerception: Render Polish preserves normal, depth, and PBR maps', () => {
	const baseLayer: Layer = {
		id: 'layer-1',
		name: 'Subject',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 0,
		y: 0,
		width: 1024,
		height: 1024,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.3,
		srcDataUrl: 'data:image/png;base64,AAA',
		maskInverted: false,
		maskFeather: 0,
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {
			normalDataUrl: 'data:image/png;base64,NORM',
			depthDataUrl: 'data:image/png;base64,DEPTH',
			roughnessDataUrl: 'data:image/png;base64,ROUGH'
		}
	}

	const inherited = collectInheritedArtboardPerception([baseLayer], baseLayer.id, 1024, 1024)
	const polishLayer = buildDerivedAiFilterLayer(undefined, {
		id: 'layer-polish',
		name: 'NB3 Render Polish',
		srcDataUrl: 'data:image/png;base64,POLISH',
		width: 1024,
		height: 1024,
		perceptionOverride: inherited,
		relightOverride: { enabled: false }
	})

	assert.equal(polishLayer.perception.normalDataUrl, 'data:image/png;base64,NORM')
	assert.equal(polishLayer.perception.depthDataUrl, 'data:image/png;base64,DEPTH')
	assert.equal(polishLayer.perception.roughnessDataUrl, 'data:image/png;base64,ROUGH')
	assert.equal(polishLayer.relight?.enabled, false)
})

test('defaultRelight: uses natural zero-specular matte studio defaults with PBR Neutral', () => {
	const rig = defaultRelight(true)
	assert.equal(rig.toneMapper, 'pbr-neutral')
	assert.ok(rig.roughness >= 0.75)
	for (const l of rig.lights) {
		assert.equal(l.specular, 0)
	}
})

test('buildRelightPolishPrompt & summarizeRelightScene: encodes full PBR/SSAO/SSS/DoF params and preserves GPU shadow contrast', () => {
	const rig = defaultRelight(true)
	rig.ambientIntensity = 0.14
	rig.subsurface = 0.72
	rig.microBump = 0.3
	rig.selfShadowStrength = 0.2
	rig.ssaoStrength = 1.0
	rig.clearcoat = 0.35

	const summary = summarizeRelightScene(rig, {
		...defaultDepthFx(),
		dofEnabled: true,
		focusDepth: 0.42,
		maxBlurPx: 14
	})
	assert.match(summary, /low-key shadows/i)
	assert.match(summary, /subsurface translucency 0\.72/i)
	assert.match(summary, /micro-texture detail 0\.30/i)
	assert.match(summary, /self-shadowing.*0\.20/i)
	assert.match(summary, /SSAO 1\.00/i)
	assert.match(summary, /clearcoat glaze 0\.35/i)
	assert.match(summary, /bokeh blur \(14px\)/i)

	const locked = buildRelightPolishPrompt(summary, {
		hasUnlitReference: true,
		userPrompt: 'Keep wall cool neutral grey, warm glow on cheek only'
	})
	assert.match(locked, /NEVER copy Reference 1/i)
	assert.match(locked, /unlit wall hue faithful/i)
	assert.match(locked, /Keep wall cool neutral grey, warm glow on cheek only/)
	assert.match(locked, /without artificial plastic shine/i)

	const unlocked = buildRelightPolishPrompt('Soft Key', { lockBackground: false })
	assert.ok(!/unlit wall hue faithful/i.test(unlocked))
})
