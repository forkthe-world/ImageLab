// Unit Tests: Viewport Split Tree, Multi-Window Sync & Cross-Document Layer Copy
// ------------------------------------------------------------------------------
// Description: Verifies hybrid AppBar/per-pane tab transitions, 4-direction binary splits,
// all 7 Arrange presets, live same-doc mirror views, safe OS window re-docking, URL role
// parsing, sync payload packing, and cross-document layer drag-copy.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { cloneLayerForDocument } from '../../store/slices/layerSlice'
import { createBlankDocument, DEFAULT_ADJUSTMENTS } from '../demoProjects'
import type { Layer } from '../types'
import {
	buildDetachedWindowUrl,
	FORWARDABLE_STUDIO_ACTIONS,
	packDocumentForSync,
	packValueForSync,
	parseStudioWindowRole,
	unpackDocumentFromSync,
	unpackValueFromSync
} from '../multiWindowSync'
import {
	arrangeDocuments,
	closeDocView,
	collectAllPanes,
	createInitialViewportLayout,
	detachViewToOsWindow,
	getDocViewCount,
	getDocViewOrdinal,
	isSinglePaneMode,
	moveDocViewTab,
	openDuplicateDocView,
	reDockDetachedView,
	resizeSplitRatio,
	syncLayoutWithDocuments
} from '../viewportLayout'

describe('viewportLayout — Binary Split Tree, Hybrid Tabs & Arrange Presets', () => {
	it('tracks hybrid single-pane mode across splits, floats, and consolidate', () => {
		let layout = createInitialViewportLayout(['doc-a', 'doc-b'], 'doc-a')
		assert.equal(isSinglePaneMode(layout), true)
		assert.equal(collectAllPanes(layout.root).length, 1)

		const rootPane = collectAllPanes(layout.root)[0]!
		const viewB = rootPane.tabs[1]!.viewId

		// Split doc-b to right edge -> transitions out of single-pane hybrid mode
		layout = moveDocViewTab(layout, viewB, {
			kind: 'pane-split',
			paneId: rootPane.id,
			edge: 'right'
		})
		assert.equal(isSinglePaneMode(layout), false)
		assert.equal(collectAllPanes(layout.root).length, 2)
		assert.equal(layout.root.kind, 'split')
		if (layout.root.kind === 'split') {
			assert.equal(layout.root.direction, 'row')
			// Clamp split ratio cleanly
			const resized = resizeSplitRatio(layout, layout.root.id, 0.98)
			assert.equal(resized.root.kind === 'split' ? resized.root.ratio : 0, 0.82)
		}

		// Consolidate returns cleanly to single-pane mode (tabs back in AppBar)
		layout = arrangeDocuments(layout, 'consolidate', ['doc-a', 'doc-b'], 'doc-a')
		assert.equal(isSinglePaneMode(layout), true)
		assert.equal(collectAllPanes(layout.root)[0]!.tabs.length, 2)
	})

	it('creates live same-document mirror views with ordinals and handles all 7 Arrange presets', () => {
		let layout = createInitialViewportLayout(['doc-a'], 'doc-a')
		const dup = openDuplicateDocView(layout, 'doc-a', 'split-right')
		layout = dup.layout
		assert.equal(getDocViewCount(layout, 'doc-a'), 2)
		const panes = collectAllPanes(layout.root)
		assert.equal(panes.length, 2)
		assert.equal(getDocViewOrdinal(layout, panes[0]!.tabs[0]!.viewId), 1)
		assert.equal(getDocViewOrdinal(layout, dup.createdViewId), 2)

		// Closing the mirror view collapses the split and preserves the original view
		layout = closeDocView(layout, dup.createdViewId)
		assert.equal(isSinglePaneMode(layout), true)
		assert.equal(getDocViewCount(layout, 'doc-a'), 1)

		// 2-Up Vertical on a single open doc automatically creates a live mirror view
		const twoUpV = arrangeDocuments(layout, '2up-vertical', ['doc-a'], 'doc-a')
		assert.equal(collectAllPanes(twoUpV.root).length, 2)
		assert.equal(getDocViewCount(twoUpV, 'doc-a'), 2)

		// 2-Up Horizontal, 3-Up, 2x2 Grid, Float Active, Float All
		const twoUpH = arrangeDocuments(layout, '2up-horizontal', ['doc-a', 'doc-b'], 'doc-a')
		assert.equal(twoUpH.root.kind === 'split' ? twoUpH.root.direction : '', 'col')

		const threeUp = arrangeDocuments(layout, '3up', ['doc-a', 'doc-b', 'doc-c'], 'doc-a')
		assert.equal(collectAllPanes(threeUp.root).length, 3)

		const grid = arrangeDocuments(layout, 'grid-2x2', ['doc-a', 'doc-b', 'doc-c', 'doc-d'], 'doc-a')
		assert.equal(collectAllPanes(grid.root).length, 4)

		const floatOne = arrangeDocuments(layout, 'float-active', ['doc-a', 'doc-b'], 'doc-a')
		assert.equal(floatOne.floating.length, 1)
		assert.equal(isSinglePaneMode(floatOne), false)

		const floatAll = arrangeDocuments(layout, 'float-all', ['doc-a', 'doc-b'], 'doc-a')
		assert.equal(floatAll.floating.length, 2)
	})

	it('prunes closed documents cleanly and safely re-docks closed OS document windows', () => {
		let layout = createInitialViewportLayout(['doc-a', 'doc-b'], 'doc-a')
		layout = arrangeDocuments(layout, '2up-vertical', ['doc-a', 'doc-b'], 'doc-a')
		assert.equal(collectAllPanes(layout.root).length, 2)

		// Closing doc-b collapses the 2-Up split cleanly back to single-pane mode
		layout = syncLayoutWithDocuments(layout, ['doc-a'], 'doc-a')
		assert.equal(isSinglePaneMode(layout), true)
		assert.equal(collectAllPanes(layout.root)[0]!.tabs.length, 1)

		// Popping out the sole view of doc-a detaches it; closing the OS window safely re-docks doc-a
		const viewA = collectAllPanes(layout.root)[0]!.tabs[0]!.viewId
		const det = detachViewToOsWindow(layout, viewA, {
			label: 'imagelab-view-doca',
			width: 900,
			height: 640
		})
		layout = det.layout
		assert.equal(layout.detached.length, 1)
		assert.equal(collectAllPanes(layout.root)[0]!.tabs.length, 0)

		layout = reDockDetachedView(layout, 'imagelab-view-doca')
		assert.equal(layout.detached.length, 0)
		assert.equal(collectAllPanes(layout.root)[0]!.tabs.length, 1)
		assert.equal(collectAllPanes(layout.root)[0]!.tabs[0]!.docId, 'doc-a')

		// If a duplicate mirror is popped out and closed, Main does NOT duplicate its existing tab
		const dup = openDuplicateDocView(layout, 'doc-a', 'split-right')
		const detMirror = detachViewToOsWindow(dup.layout, dup.createdViewId, {
			label: 'imagelab-view-mirror'
		})
		const afterClose = reDockDetachedView(detMirror.layout, 'imagelab-view-mirror')
		assert.equal(afterClose.detached.length, 0)
		assert.equal(getDocViewCount(afterClose, 'doc-a'), 1)
	})
})

describe('multiWindowSync — URL Role Routing & Sync Packing', () => {
	it('builds and parses main, view, and panel window role URLs accurately', () => {
		assert.deepEqual(parseStudioWindowRole(''), { kind: 'main' })

		const viewUrl = buildDetachedWindowUrl({
			kind: 'view',
			label: 'imagelab-view-v42',
			docId: 'doc_123',
			viewId: 'view-42',
			colorScheme: 'dark'
		})
		const parsedView = parseStudioWindowRole(viewUrl.slice(1))
		assert.deepEqual(parsedView, {
			kind: 'view',
			label: 'imagelab-view-v42',
			viewId: 'view-42',
			docId: 'doc_123'
		})

		const panelUrl = buildDetachedWindowUrl({
			kind: 'panel',
			label: 'imagelab-panel-layers',
			panels: ['layers', 'color'],
			activePanel: 'color'
		})
		const parsedPanel = parseStudioWindowRole(panelUrl.slice(1))
		assert.deepEqual(parsedPanel, {
			kind: 'panel',
			label: 'imagelab-panel-layers',
			panels: ['layers', 'color'],
			activePanel: 'color'
		})

		assert.equal(FORWARDABLE_STUDIO_ACTIONS.has('updateLayer'), true)
		assert.equal(FORWARDABLE_STUDIO_ACTIONS.has('copyLayerToDocument'), true)
	})

	it('strips heavy history snapshots during packDocumentForSync and preserves payload values', async () => {
		const doc = createBlankDocument('Sync Doc', '1:1', '1K', '#f6f3ec')
		const packed = await packDocumentForSync(doc)
		assert.equal(packed.history.length, doc.history.length)
		assert.equal(packed.history[0]!.snapshot, undefined)

		const unpacked = await unpackDocumentFromSync(packed)
		assert.equal(unpacked.id, doc.id)
		assert.equal(unpacked.name, 'Sync Doc')

		const sampleArgs = ['layer-1', { opacity: 0.75, label: 'ok' }]
		const packedArgs = await packValueForSync(sampleArgs)
		const unpackedArgs = await unpackValueFromSync(packedArgs)
		assert.deepEqual(unpackedArgs, sampleArgs)
	})
})

describe('layerSlice.cloneLayerForDocument — Cross-Document Layer Transfer', () => {
	it('deep-clones a layer from source document into target document with fresh ID, stripped groupId, and undo entry', () => {
		const dstDoc = createBlankDocument('Doc B', '1:1', '1K', '#f6f3ec')
		const srcLayer: Layer = {
			id: 'layer_src_1',
			name: 'Hero Text',
			kind: 'text',
			groupId: 'grp_old',
			visible: true,
			locked: false,
			opacity: 0.9,
			blendMode: 'normal',
			x: 10,
			y: 20,
			width: 400,
			height: 120,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.2,
			maskInverted: false,
			maskFeather: 0,
			textStyle: {
				text: 'CROSS DOC',
				fontFamily: 'DM Serif Display',
				fontSize: 64,
				fontWeight: 400,
				italic: false,
				letterSpacing: 2,
				lineHeight: 1.1,
				color: '#c4681e',
				align: 'center',
				shadowBlur: 0,
				shadowColor: '#000000',
				shadowOffsetX: 0,
				shadowOffsetY: 0
			},
			adjustments: { ...DEFAULT_ADJUSTMENTS },
			perception: {}
		}

		// Explicit drop coordinates center the cloned layer at (300, 400)
		const { clone, nextDst } = cloneLayerForDocument(srcLayer, dstDoc, 300, 400)
		assert.ok(clone.id && clone.id !== srcLayer.id)
		assert.equal(clone.groupId, undefined)
		assert.equal(clone.x, 100)
		assert.equal(clone.y, 340)
		assert.equal(clone.textStyle?.text, 'CROSS DOC')
		assert.equal(nextDst.layers.length, 1)
		assert.equal(nextDst.selectedLayerId, clone.id)
		assert.equal(nextDst.history.length, 2)

		// Deep-clone immutability check
		clone.textStyle!.text = 'MUTATED'
		assert.equal(srcLayer.textStyle?.text, 'CROSS DOC')

		// Default centered placement when targetX/targetY omitted
		const { clone: centered } = cloneLayerForDocument(srcLayer, dstDoc)
		assert.equal(centered.x, Math.round((dstDoc.width - 400) * 0.5))
		assert.equal(centered.y, Math.round((dstDoc.height - 120) * 0.5))
	})
})
