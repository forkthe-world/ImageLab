// Unit Tests: Layer Clipboard & OS File Paste Helpers
// -----------------------------------------------------
// Description: Verifies same-doc offset cloning, cross-doc centering with preserved relative
// offsets, Smart Container source transfer, FX/mask preservation, prototype-pollution rejection,
// oversized pasted image auto-fit, and empty-MIME image extension fallback.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createBlankDocument, DEFAULT_ADJUSTMENTS } from '../demoProjects'
import {
	cloneClipboardLayersForDoc,
	createLayerClipboardPayload,
	fitPastedImageToCanvas,
	IMAGELAB_LAYER_CLIPBOARD_PREFIX,
	parseLayerClipboardPayload,
	serializeLayerClipboardPayload
} from '../layerClipboard'
import { createDefaultFxItem } from '../layerFx/fxSchema'
import { extractClipboardImageFiles } from '../platform'
import type { Layer, SmartContainerSource } from '../types'

function makeLayer(id: string, name: string, overrides: Partial<Layer> = {}): Layer {
	return {
		id,
		name,
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 0.85,
		fillOpacity: 0.5,
		blendMode: 'screen',
		x: 100,
		y: 120,
		width: 200,
		height: 150,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.4,
		maskDataUrl: 'data:image/png;base64,AAAA',
		maskInverted: false,
		maskFeather: 4,
		effects: {
			enabled: true,
			items: [createDefaultFxItem('drop-shadow', 'ds-1')]
		},
		adjustments: { ...DEFAULT_ADJUSTMENTS, exposure: 0.3 },
		perception: { depthDataUrl: 'data:image/png;base64,BBBB' },
		...overrides
	}
}

describe('layerClipboard — Serialization, Cross-Doc Clone & Security', () => {
	it('serializes selected layers in stack order with nested smartSources and rejects unsafe payloads', () => {
		const doc = createBlankDocument('Src', '1:1', '1K')
		const nestedSrc: SmartContainerSource = {
			id: 'smart-inner',
			name: 'Inner',
			width: 128,
			height: 128,
			layers: [makeLayer('li', 'Inner Pixel')]
		}
		const outerSrc: SmartContainerSource = {
			id: 'smart-outer',
			name: 'Outer',
			width: 256,
			height: 256,
			layers: [makeLayer('lo', 'Outer Smart', { kind: 'smart', smartSourceId: 'smart-inner' })]
		}
		doc.smartSources = { 'smart-inner': nestedSrc, 'smart-outer': outerSrc }
		const bottom = makeLayer('l1', 'Bottom')
		const top = makeLayer('l2', 'Top Smart', { kind: 'smart', smartSourceId: 'smart-outer' })
		doc.layers = [bottom, top]

		const payload = createLayerClipboardPayload(doc, ['l2', 'l1'])
		assert.ok(payload)
		assert.deepEqual(
			payload.layers.map((l) => l.id),
			['l1', 'l2']
		)
		assert.ok(payload.smartSources?.['smart-outer'])
		assert.ok(payload.smartSources?.['smart-inner'])

		const encoded = serializeLayerClipboardPayload(payload)
		assert.ok(encoded.startsWith(IMAGELAB_LAYER_CLIPBOARD_PREFIX))
		const parsed = parseLayerClipboardPayload(encoded)
		assert.ok(parsed)
		assert.equal(parsed.layers.length, 2)
		assert.equal(parsed.layers[0]?.fillOpacity, 0.5)
		assert.equal(parsed.layers[0]?.effects?.items?.length, 1)

		assert.equal(parseLayerClipboardPayload('plain text'), null)
		assert.equal(
			parseLayerClipboardPayload(
				JSON.stringify({
					format: 'wrong-format',
					version: 1,
					sourceDocId: 'a',
					layers: [{ id: '1', name: 'x', kind: 'raster', width: 10, height: 10 }]
				})
			),
			null
		)
		assert.equal(
			parseLayerClipboardPayload(
				'{"format":"imagelab-layers","version":1,"sourceDocId":"a","layers":[{"id":"1","name":"x","kind":"raster","width":10,"height":10,"__proto__":{"polluted":true}}]}'
			),
			null
		)
		assert.equal(({} as { polluted?: boolean }).polluted, undefined)
	})

	it('offsets same-doc pastes by (+16, +16) and preserves existing groupId', () => {
		const doc = createBlankDocument('Same', '1:1', '1K')
		doc.groups = [
			{ id: 'g1', name: 'Group 1', visible: true, locked: false, collapsed: false, opacity: 1 }
		]
		doc.layers = [makeLayer('l1', 'Card', { groupId: 'g1', x: 50, y: 80 })]
		const payload = createLayerClipboardPayload(doc, ['l1'])!

		const { layers } = cloneClipboardLayersForDoc(payload, doc)
		assert.equal(layers.length, 1)
		assert.notEqual(layers[0]!.id, 'l1')
		assert.equal(layers[0]!.x, 66)
		assert.equal(layers[0]!.y, 96)
		assert.equal(layers[0]!.groupId, 'g1')
		assert.equal(layers[0]!.maskDataUrl, 'data:image/png;base64,AAAA')
		assert.equal(layers[0]!.perception.depthDataUrl, 'data:image/png;base64,BBBB')
	})

	it('centers cross-doc pastes while keeping relative spacing and stripping missing groupId', () => {
		const src = createBlankDocument('Src', '1:1', '1K')
		const dst = createBlankDocument('Dst', '16:9', '1K')
		src.layers = [
			makeLayer('a', 'A', { groupId: 'missing', x: 10, y: 20, width: 100, height: 100 }),
			makeLayer('b', 'B', { groupId: 'missing', x: 110, y: 70, width: 100, height: 100 })
		]
		const payload = createLayerClipboardPayload(src, ['a', 'b'])!
		const { layers } = cloneClipboardLayersForDoc(payload, dst)

		assert.equal(layers[0]!.groupId, undefined)
		assert.equal(layers[1]!.groupId, undefined)
		assert.equal(layers[1]!.x - layers[0]!.x, 100)
		assert.equal(layers[1]!.y - layers[0]!.y, 50)
		// Combined bbox is 200x150 centered inside dst
		assert.equal(layers[0]!.x, Math.round((dst.width - 200) * 0.5))
		assert.equal(layers[0]!.y, Math.round((dst.height - 150) * 0.5))
	})

	it('auto-fits oversized pasted OS images proportionally and keeps small images 1:1', () => {
		assert.deepEqual(fitPastedImageToCanvas(400, 300, 1000, 1000), {
			width: 400,
			height: 300,
			x: 300,
			y: 350
		})
		const fitted = fitPastedImageToCanvas(4000, 2000, 1000, 1000)
		assert.equal(fitted.width, 1000)
		assert.equal(fitted.height, 500)
		assert.equal(fitted.x, 0)
		assert.equal(fitted.y, 250)
	})

	it('accepts copied OS image/SVG files even when clipboard File.type is empty', () => {
		const fakePng = new File(['abc'], 'photo.PNG', { type: '' })
		const fakeSvg = new File(['<svg/>'], 'icon.svg', { type: '' })
		const fakeTxt = new File(['hi'], 'notes.txt', { type: '' })
		const dt = {
			items: [fakePng, fakeSvg, fakeTxt].map((f) => ({
				kind: 'file',
				type: f.type,
				getAsFile: () => f
			})),
			files: [fakePng, fakeSvg, fakeTxt]
		} as unknown as DataTransfer

		const out = extractClipboardImageFiles(dt)
		assert.deepEqual(
			out.map((f) => f.name),
			['photo.PNG', 'icon.svg']
		)
	})
})
