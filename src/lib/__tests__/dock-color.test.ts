// Unit Tests: Dockable Workspace Engine, Color Math & Paint Layer Naming
// ----------------------------------------------------------------------
// Description: Verifies zero-dependency dock layout presets, tab moving/splitting/floating,
// normalization on corrupt JSON, HEX<->RGB<->HSB round-trips, and incrementing paint layer names.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
	cleanFileLayerName,
	formatTextLayerName,
	nextCopyLayerName,
	nextDerivedLayerName,
	nextNumberedLayerName,
	stripDerivedLayerSuffix
} from '../layerNaming'
import { nextPaintLayerName } from '../../store/slices/layerSlice'
import {
	getRelativeLuminance,
	hexToHsb,
	hexToRgb,
	hsbToHex,
	hsbToRgb,
	parseFlexibleHex,
	rgbToHex,
	rgbToHsb
} from '../colorMath'
import {
	activateDockPanel,
	createDockPreset,
	DOCK_WORKSPACE_PRESETS,
	findDockPanelLocation,
	isDockPanelOpen,
	isDockPanelVisible,
	moveDockTab,
	normalizeDockLayout,
	removeDockPanel,
	resizeDockGroupSplit,
	setDockColumnMode,
	toggleDockPanel
} from '../dockLayout'

describe('dockLayout — Dockable Panel Workspace Engine', () => {
	it('builds all 5 workspace presets with valid non-duplicate panels', () => {
		for (const presetId of DOCK_WORKSPACE_PRESETS) {
			const layout = createDockPreset(presetId)
			assert.equal(layout.preset, presetId)
			const normalized = normalizeDockLayout(layout)
			assert.equal(normalized.preset, presetId)
		}

		// Essentials default reclaims left canvas real estate and stacks Color/Props/AI/History over Layers
		const ess = createDockPreset('essentials')
		assert.equal(ess.left.mode, 'hidden')
		assert.equal(ess.left.groups.length, 0)
		assert.equal(ess.right.mode, 'expanded')
		assert.equal(ess.right.groups.length, 2)
		assert.equal(ess.right.groups[0]!.activeTab, 'color')
		assert.ok(ess.right.groups[0]!.tabs.includes('history'))
		assert.deepEqual(ess.right.groups[1]!.tabs, ['layers'])
	})

	it('moves tabs between columns, splits vertically, merges tabs, and floats cleanly', () => {
		let layout = createDockPreset('essentials')

		// Drag Layers from Right Dock to Left Dock column
		layout = moveDockTab(layout, 'layers', { kind: 'column', side: 'left' })
		assert.equal(layout.left.mode, 'expanded')
		assert.equal(layout.left.groups.length, 1)
		assert.deepEqual(layout.left.groups[0]!.tabs, ['layers'])
		assert.equal(layout.right.groups.length, 1)

		// Split Color below the top Right Dock group
		const rightTopId = layout.right.groups[0]!.id
		layout = moveDockTab(layout, 'color', {
			kind: 'group-split',
			side: 'right',
			groupId: rightTopId,
			position: 'below'
		})
		assert.equal(layout.right.groups.length, 2)
		assert.deepEqual(layout.right.groups[1]!.tabs, ['color'])
		const weightSum = layout.right.groups.reduce((s, g) => s + g.heightWeight, 0)
		assert.ok(Math.abs(weightSum - 1) < 1e-6)

		// Undock Color to a floating window
		layout = moveDockTab(layout, 'color', { kind: 'float', x: 240, y: 140 })
		assert.equal(layout.floating.length, 1)
		assert.equal(layout.floating[0]!.activeTab, 'color')
		assert.equal(layout.right.groups.length, 1)

		// Merge Scopes as a tab inside the floating window
		layout = moveDockTab(layout, 'scopes', {
			kind: 'floating-tab',
			floatingId: layout.floating[0]!.id
		})
		assert.deepEqual(layout.floating[0]!.tabs, ['color', 'scopes'])
		assert.equal(layout.floating[0]!.activeTab, 'scopes')

		// Resize vertical split respects minimum weights
		layout = moveDockTab(layout, 'scopes', {
			kind: 'group-split',
			side: 'right',
			groupId: layout.right.groups[0]!.id,
			position: 'below'
		})
		const resized = resizeDockGroupSplit(layout, 'right', 0, 0.99, 0.01)
		assert.ok(resized.right.groups[1]!.heightWeight >= 0.13)
	})

	it('activates, toggles, collapses to icon rail, and restores empty docks', () => {
		let layout = createDockPreset('essentials')
		assert.equal(isDockPanelVisible(layout, 'color'), true)
		assert.equal(isDockPanelVisible(layout, 'ai'), false)

		// Toggle inactive tab 'ai' activates it instead of closing it
		layout = toggleDockPanel(layout, 'ai')
		assert.equal(isDockPanelVisible(layout, 'ai'), true)

		// Toggle active visible tab 'ai' closes it cleanly
		layout = toggleDockPanel(layout, 'ai')
		assert.equal(findDockPanelLocation(layout, 'ai'), null)
		assert.equal(isDockPanelOpen(layout, 'ai'), false)

		// Activating a closed panel re-docks it cleanly
		layout = activateDockPanel(layout, 'ai')
		assert.equal(isDockPanelVisible(layout, 'ai'), true)

		// Collapsing right dock to icon rail keeps panels accessible
		layout = setDockColumnMode(layout, 'right', 'icons')
		assert.equal(layout.right.mode, 'icons')
		assert.equal(isDockPanelOpen(layout, 'color'), true)

		// Expanding empty left dock populates Layers automatically
		layout = setDockColumnMode(layout, 'left', 'expanded')
		assert.equal(layout.left.mode, 'expanded')
		assert.equal(layout.left.groups[0]!.activeTab, 'layers')

		// Removing sole panel from left dock hides left column
		layout = removeDockPanel(layout, 'layers')
		assert.equal(layout.left.mode, 'hidden')
	})

	it('recovers gracefully from corrupt or duplicate stored JSON via normalizeDockLayout', () => {
		const fallback = normalizeDockLayout(null)
		assert.equal(fallback.preset, 'essentials')

		const deduped = normalizeDockLayout({
			version: 1,
			preset: 'custom',
			left: {
				width: 9999,
				mode: 'expanded',
				groups: [
					{ id: 'g1', tabs: ['layers', 'bogus', 'layers'], activeTab: 'bogus', heightWeight: -5 }
				]
			},
			right: {
				width: 50,
				mode: 'expanded',
				groups: [{ id: 'g2', tabs: ['layers', 'color'], activeTab: 'layers', heightWeight: 1 }]
			},
			floating: []
		})

		assert.equal(deduped.left.width, 420)
		assert.equal(deduped.right.width, 220)
		assert.deepEqual(deduped.left.groups[0]!.tabs, ['layers'])
		assert.equal(deduped.left.groups[0]!.activeTab, 'layers')
		// Duplicate 'layers' stripped from right dock, leaving only 'color'
		assert.deepEqual(deduped.right.groups[0]!.tabs, ['color'])
		assert.equal(deduped.right.groups[0]!.activeTab, 'color')
	})
})

describe('colorMath — HEX / RGB / HSB Conversions', () => {
	it('parses flexible 3-digit and 6-digit hex inputs', () => {
		assert.equal(parseFlexibleHex('#C4681E'), '#c4681e')
		assert.equal(parseFlexibleHex('c4681e'), '#c4681e')
		assert.equal(parseFlexibleHex('#f0a'), '#ff00aa')
		assert.equal(parseFlexibleHex('  0f8 '), '#00ff88')
		assert.equal(parseFlexibleHex('not-a-color'), null)
		assert.equal(parseFlexibleHex('#12345'), null)
	})

	it('round-trips primaries, grayscale, and Burnished Copper accurately', () => {
		const samples = [
			'#000000',
			'#ffffff',
			'#808080',
			'#ff0000',
			'#00ff00',
			'#0000ff',
			'#c4681e',
			'#f9f6f1'
		]
		for (const hex of samples) {
			const rgb = hexToRgb(hex)
			assert.equal(rgbToHex(rgb), hex)
			const hsb = hexToHsb(hex)
			const back = hsbToRgb(hsb)
			assert.ok(Math.abs(back.r - rgb.r) <= 1, `R mismatch for ${hex}`)
			assert.ok(Math.abs(back.g - rgb.g) <= 1, `G mismatch for ${hex}`)
			assert.ok(Math.abs(back.b - rgb.b) <= 1, `B mismatch for ${hex}`)
			assert.equal(parseFlexibleHex(hsbToHex(hsb))?.length, 7)
		}

		// Known pure Hue checks
		assert.equal(rgbToHsb({ r: 255, g: 0, b: 0 }).h, 0)
		assert.equal(rgbToHsb({ r: 0, g: 255, b: 0 }).h, 120)
		assert.equal(rgbToHsb({ r: 0, g: 0, b: 255 }).h, 240)
		assert.ok(getRelativeLuminance('#ffffff') > 0.99)
		assert.ok(getRelativeLuminance('#000000') < 0.01)
	})
})

describe('layerNaming — Coherent Default Layer Naming', () => {
	it('numbers fresh blank/paint layers as Layer 1, Layer 2, skipping gaps', () => {
		assert.equal(nextPaintLayerName([]), 'Layer 1')
		assert.equal(nextPaintLayerName([{ name: 'Layer 1' }]), 'Layer 2')
		assert.equal(nextPaintLayerName([{ name: 'Layer' }]), 'Layer 2')
		assert.equal(
			nextPaintLayerName([{ name: 'Background' }, { name: 'Layer 1' }, { name: 'Layer 4' }]),
			'Layer 5'
		)
	})

	it('produces sequential <Noun> <N> names for every fresh layer type', () => {
		assert.equal(nextNumberedLayerName([], 'Adjustment'), 'Adjustment 1')
		assert.equal(nextNumberedLayerName([{ name: 'Adjustment 1' }], 'Adjustment'), 'Adjustment 2')
		assert.equal(nextNumberedLayerName([], 'Rectangle'), 'Rectangle 1')
		assert.equal(nextNumberedLayerName([{ name: 'Path 2' }], 'Path'), 'Path 3')
	})

	it('increments duplicate copies cleanly without chaining Copy Copy', () => {
		assert.equal(nextCopyLayerName('Layer 1', [{ name: 'Layer 1' }]), 'Layer 1 Copy')
		assert.equal(
			nextCopyLayerName('Layer 1 Copy', [{ name: 'Layer 1' }, { name: 'Layer 1 Copy' }]),
			'Layer 1 Copy 2'
		)
		assert.equal(
			nextCopyLayerName('Layer 1 Copy 2', [
				{ name: 'Layer 1' },
				{ name: 'Layer 1 Copy' },
				{ name: 'Layer 1 Copy 2' }
			]),
			'Layer 1 Copy 3'
		)
	})

	it('replaces prior conversion tags instead of stacking suffixes', () => {
		assert.equal(stripDerivedLayerSuffix('cute3 · Pixel Art'), 'cute3')
		assert.equal(stripDerivedLayerSuffix('Path 1 (Vector) (Pattern)'), 'Path 1')
		assert.equal(nextDerivedLayerName('cute3 · Pixel Art', 'Vector'), 'cute3 · Vector')
		assert.equal(
			nextDerivedLayerName('cute3 · Vector', 'Pattern', [{ name: 'cute3 · Pattern' }]),
			'cute3 · Pattern 2'
		)
	})

	it('formats text layer names directly and cleans imported filenames', () => {
		assert.equal(formatTextLayerName('IMAGELAB'), 'IMAGELAB')
		assert.equal(formatTextLayerName('  Hello World\nSecond line  '), 'Hello World')
		assert.equal(formatTextLayerName('   ', [{ name: 'Text 1' }]), 'Text 2')

		assert.equal(cleanFileLayerName('cute3.jpg', []), 'cute3')
		assert.equal(cleanFileLayerName('cute3.jpg', [{ name: 'cute3' }]), 'cute3 2')
		assert.equal(cleanFileLayerName('image.png', []), 'Image 1')
		assert.equal(cleanFileLayerName('Pasted SVG', [{ name: 'SVG 1' }]), 'SVG 2')
	})
})
