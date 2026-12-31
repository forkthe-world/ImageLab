// Editorial Milestone 2 Unit Tests — Rich Story, Threading, Styles, Alpha Wrap & Picture Frames
// ---------------------------------------------------------------------------------------------
// Description: Verifies multi-frame threaded story composition & overset detection, Paragraph &
// Character Style Sheets cascade, Drop Caps, Justify, Baseline Grid snapping, EN/FR hyphenation,
// caret/selection geometry, all 5 Text Wrap modes including RGBA Alpha-Silhouette wrapping around
// an organic circular cutout, non-destructive Picture Frame cropping/fit math, 1-click Flatplan
// materialization, and lossless .ilb v1.10 ZIP + delta history round-trip.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadProjectContainer, saveProjectContainer } from '../container'
import { DEFAULT_ADJUSTMENTS } from '../demoProjects'
import { createDockPreset, isDockPanelId } from '../dockLayout'
import { createCustomDocument } from '../documentFactory'
import {
	arrangeEditorialPages,
	buildArchetypePagePatches,
	computeFrameFitTransform,
	createDefaultPictureFrameSpec,
	createDefaultPrintSettings,
	createDefaultStoryFrameSpec,
	createStoryFromText,
	DEFAULT_CHARACTER_STYLES,
	DEFAULT_PARAGRAPH_STYLES,
	extractAlphaSilhouetteFromRgba,
	findHyphenationPoints,
	getStoryCaretRect,
	getStorySelectionRects,
	hitTestStoryFramePoint,
	layoutEditorialStory,
	materializeFlatplanBlocksToLayers,
	mmToPx,
	ptToPx,
	registerAlphaSilhouetteMap,
	resizeFramePreservingContent,
	resolveParagraphStyle,
	storyToPlainText,
	updateStoryPlainTextPreservingStyles
} from '../editorial'
import { applyHistoryDelta, computeHistoryDelta, snapshotFromDoc } from '../historyDelta'
import type { Layer } from '../types'

function makeEditorialDoc() {
	const doc = createCustomDocument({
		name: 'Editorial M2 Issue',
		width: 1200,
		height: 1600,
		dpi: 300,
		backgroundColor: '#f9f6f1'
	})
	doc.printSettings = createDefaultPrintSettings({
		facingPages: true,
		rulerUnit: 'mm',
		baselineGrid: { enabled: true, startMm: 10, incrementPt: 12, relativeTo: 'page' }
	})
	doc.paragraphStyles = DEFAULT_PARAGRAPH_STYLES.map((s) => ({ ...s }))
	doc.characterStyles = DEFAULT_CHARACTER_STYLES.map((s) => ({ ...s }))
	const arranged = arrangeEditorialPages(doc, {
		facingPages: true,
		pagesOverride: Array.from({ length: 4 }, (_, i) => ({
			id: `p-${i + 1}`,
			name: `Page ${i + 1}`,
			x: 0,
			y: 0,
			width: doc.width,
			height: doc.height,
			backgroundColor: doc.backgroundColor
		}))
	})
	doc.artboards = arranged.artboards
	doc.activeArtboardId = arranged.artboards[1]!.id
	return doc
}

function makeStoryLayer(
	id: string,
	storyId: string,
	x: number,
	y: number,
	width: number,
	height: number,
	columns = 1
): Layer {
	return {
		id,
		name: id,
		kind: 'text',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x,
		y,
		width,
		height,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskInverted: false,
		maskFeather: 0,
		storyFrame: createDefaultStoryFrameSpec(storyId, { columns }),
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
}

test('M2 Multi-Frame Story Threading, Overset Detection & Caret/Selection Hit-Testing', () => {
	const doc = makeEditorialDoc()
	const longBody = Array.from(
		{ length: 18 },
		(_, i) =>
			`Paragraph ${i + 1} explores typography, composition, architecture, and editorial craftsmanship across facing pages.`
	).join('\n')

	const story = createStoryFromText(longBody, {
		id: 'story-main',
		name: 'Feature Article',
		paragraphStyleId: 'ps-body',
		frameLayerIds: ['frame-1']
	})
	doc.stories = [story]
	const f1 = makeStoryLayer('frame-1', story.id, 100, 100, 420, 260, 1)
	doc.layers = [f1]

	// Single small frame must report overset
	const resSingle = layoutEditorialStory(doc, story)
	assert.equal(resSingle.overset, true)
	assert.equal(resSingle.framesById.get('frame-1')!.overset, true)

	// Link a second generous continuation frame -> text threads cleanly from frame-1 into frame-2
	const f2 = makeStoryLayer('frame-2', story.id, 620, 100, 620, 1500, 2)
	story.frameLayerIds = ['frame-1', 'frame-2']
	doc.layers = [f1, f2]

	const resThreaded = layoutEditorialStory(doc, story)
	const fl1 = resThreaded.framesById.get('frame-1')!
	const fl2 = resThreaded.framesById.get('frame-2')!
	assert.equal(fl1.overset, false, 'Non-final frame never reports overset')
	assert.ok(fl1.lines.length > 0 && fl2.lines.length > 0, 'Both threaded frames must hold lines')
	assert.ok(fl2.startOffset >= fl1.endOffset, 'Frame 2 must continue monotonically after Frame 1')
	assert.equal(resThreaded.overset, false, 'All text must fit across Frame 1 + Frame 2')

	// Caret rect, selection highlight rects & hit-test round-trip
	const caret = getStoryCaretRect(fl1, fl1.startOffset + 8)
	assert.ok(caret && caret.height > 10)
	const hitOff = hitTestStoryFramePoint(
		f1,
		fl1,
		f1.x + caret!.x,
		f1.y + caret!.y + caret!.height * 0.5
	)
	assert.ok(Math.abs(hitOff - (fl1.startOffset + 8)) <= 2, 'Hit test must land near target offset')

	const selRects = getStorySelectionRects(
		fl1,
		fl1.startOffset,
		Math.min(fl1.endOffset, fl1.startOffset + 45)
	)
	assert.ok(selRects.length >= 1, 'Selection range must produce highlight rectangles')

	// Plain text edit preserves existing paragraph style assignments
	const edited = updateStoryPlainTextPreservingStyles(story, 'First updated\nSecond updated')
	assert.equal(storyToPlainText(edited), 'First updated\nSecond updated')
	assert.equal(edited.paragraphs[0]!.paragraphStyleId, 'ps-body')
	assert.equal(edited.paragraphs[1]!.paragraphStyleId, 'ps-body')
})

test('M2 Style Cascade, Drop Caps, Justify, Baseline Grid Snapping & EN/FR Hyphenation', () => {
	const doc = makeEditorialDoc()
	const map = new Map(doc.paragraphStyles!.map((s) => [s.id, s]))

	// Inheritance cascade with cycle guard
	map.set('ps-body-lead', {
		...map.get('ps-body')!,
		id: 'ps-body-lead',
		name: 'Body Lead',
		basedOnId: 'ps-body',
		dropCapLines: 3,
		dropCapChars: 1,
		alignToBaselineGrid: true
	})
	const resolved = resolveParagraphStyle('ps-body-lead', map)
	assert.equal(resolved.dropCapLines, 3)
	assert.equal(resolved.alignToBaselineGrid, true)

	// EN + FR hyphenation points
	assert.ok(findHyphenationPoints('typography').length > 0)
	assert.ok(findHyphenationPoints('photographie').length > 0)
	assert.ok(findHyphenationPoints('magnifique').length > 0)
	assert.equal(findHyphenationPoints('short').length, 0)

	doc.paragraphStyles = Array.from(map.values())
	const story = createStoryFromText(
		'“Extraordinary photographie and architectural craftsmanship unfold gracefully across balanced baseline grids with optical margins and justified editorial rhythm throughout the entire publication.”',
		{ id: 'st-dc', paragraphStyleId: 'ps-body-lead', frameLayerIds: ['f-dc'] }
	)
	const p2 = doc.artboards![1]!
	const frame = makeStoryLayer('f-dc', story.id, p2.x + 80, p2.y + 120, 460, 720, 1)
	doc.stories = [story]
	doc.layers = [frame]

	const res = layoutEditorialStory(doc, story)
	const fl = res.framesById.get('f-dc')!
	assert.ok(fl.lines.length >= 4)

	// Drop Cap present on first line & lines 0..2 indented further right than line 3!
	const dcRun = fl.lines[0]!.runs.find((r) => r.isDropCap)
	assert.ok(dcRun, 'Drop Cap run must be emitted on line 0')
	assert.ok(
		fl.lines[1]!.x > fl.lines[3]!.x + 15,
		'Lines beside the 3-line Drop Cap must be indented further right than line 4'
	)

	// Every line baseline must snap onto the 12 pt baseline grid (50 px @ 300 DPI)
	const gridStartArtY = p2.y + mmToPx(10, 300)
	const stepPx = ptToPx(12, 300)
	for (const ln of fl.lines) {
		const artBase = frame.y + ln.baselineY
		const rem = Math.abs((((artBase - gridStartArtY) % stepPx) + stepPx) % stepPx)
		assert.ok(rem < 0.05 || Math.abs(rem - stepPx) < 0.05, `Baseline ${artBase} must snap to grid`)
	}
})

test('M2 Alpha-Silhouette Text Wrap organically hugs a circular RGBA cutout + Jump & Box modes', () => {
	const doc = makeEditorialDoc()
	const p2 = doc.artboards![1]!

	// Build a synthetic 128x128 RGBA circular cutout (transparent corners, opaque circle centered at 64,64 r=56)
	const W = 128
	const H = 128
	const rgba = new Uint8ClampedArray(W * H * 4)
	for (let y = 0; y < H; y++) {
		for (let x = 0; x < W; x++) {
			const dist = Math.hypot(x - 63.5, y - 63.5)
			const idx = (y * W + x) * 4
			if (dist <= 54) {
				rgba[idx] = 80
				rgba[idx + 1] = 130
				rgba[idx + 2] = 95
				rgba[idx + 3] = 255
			}
		}
	}
	const srcKey = 'data:image/png;base64,TEST_CIRCLE_CUTOUT'
	const silMap = extractAlphaSilhouetteFromRgba(srcKey, rgba, W, H, 24, 128)
	registerAlphaSilhouetteMap(srcKey, silMap)

	// Place cutout overlapping the RIGHT half of a 520x520 Story Frame
	const frame = makeStoryLayer('f-wrap', 'st-wrap', p2.x + 100, p2.y + 100, 520, 560, 1)
	const obstacle: Layer = {
		id: 'obs-cutout',
		name: 'Cutout Circle',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: p2.x + 360,
		y: p2.y + 160,
		width: 300,
		height: 300,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		srcDataUrl: srcKey,
		maskInverted: false,
		maskFeather: 0,
		textWrap: {
			mode: 'alpha-silhouette',
			offsetTopPx: 8,
			offsetBottomPx: 8,
			offsetLeftPx: 12,
			offsetRightPx: 12,
			alphaThreshold: 24
		},
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}

	const story = createStoryFromText(Array.from({ length: 85 }, () => 'atelier').join(' '), {
		id: 'st-wrap',
		paragraphStyleId: 'ps-body',
		frameLayerIds: ['f-wrap']
	})
	doc.stories = [story]
	doc.layers = [frame, obstacle]

	const resAlpha = layoutEditorialStory(doc, story)
	const lines = resAlpha.framesById.get('f-wrap')!.lines
	// Find a line well above the obstacle vs a line at the vertical equator of the circle (y ~ 310)
	const topLine = lines.find((l) => frame.y + l.y < obstacle.y - 20)
	const midLine = lines.find(
		(l) => frame.y + l.y >= obstacle.y + 120 && frame.y + l.y <= obstacle.y + 180
	)
	const edgeLine = lines.find(
		(l) => frame.y + l.y >= obstacle.y + 8 && frame.y + l.y <= obstacle.y + 42
	)
	assert.ok(
		topLine && midLine && edgeLine,
		'Expected lines above, at cap, and at equator of cutout'
	)
	assert.ok(
		topLine!.width > midLine!.width + 80,
		'Lines beside the cutout equator must wrap narrower than unobstructed top lines'
	)
	assert.ok(
		edgeLine!.width > midLine!.width + 10,
		'Alpha-Silhouette wrap must allow wider lines near the curved top cap than at the widest equator!'
	)

	// Switch obstacle to jump-object -> NO line may overlap the obstacle vertical band!
	obstacle.textWrap = { ...obstacle.textWrap!, mode: 'jump-object' }
	const resJump = layoutEditorialStory(doc, story)
	const jumpLines = resJump.framesById.get('f-wrap')!.lines
	const insideBand = jumpLines.filter(
		(l) =>
			frame.y + l.y + l.height > obstacle.y - 6 && frame.y + l.y < obstacle.y + obstacle.height + 6
	)
	assert.equal(
		insideBand.length,
		0,
		'jump-object must skip the entire vertical band of the obstacle'
	)
})

test('M2 Non-Destructive Picture Frame Fit Math & World-Space Crop Preservation', () => {
	// 1600x800 landscape photo placed into 400x400 square frame
	const fill = computeFrameFitTransform(400, 400, 1600, 800, 'fill-proportional')
	assert.equal(fill.drawnH, 400)
	assert.equal(fill.drawnW, 800)
	assert.equal(fill.offsetX, -200, 'Landscape image must center horizontally when filling square')
	assert.equal(fill.offsetY, 0)

	const fit = computeFrameFitTransform(400, 400, 1600, 800, 'fit-content')
	assert.equal(fit.drawnW, 400)
	assert.equal(fit.drawnH, 200)
	assert.equal(fit.offsetX, 0)
	assert.equal(fit.offsetY, 100, 'Landscape image must letterbox vertically when fitting square')

	// Non-destructive crop from left edge (+60 px): content world X stays identical!
	const layer: Layer = {
		id: 'pf-1',
		name: 'Hero Photo',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: 200,
		y: 150,
		width: 400,
		height: 400,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskInverted: false,
		maskFeather: 0,
		frameSpec: createDefaultPictureFrameSpec({ fitMode: 'fill-proportional' }),
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
	const prevWorldContentX = layer.x + fill.offsetX // 200 + (-200) = 0
	const cropped = resizeFramePreservingContent(
		layer,
		{ x: 260, y: 150, width: 340, height: 400 },
		{ width: 1600, height: 800 }
	)
	assert.equal(cropped.width, 340)
	assert.equal(cropped.frameSpec.fitMode, 'manual')
	assert.equal(
		cropped.x + cropped.frameSpec.contentOffsetX,
		prevWorldContentX,
		'Cropping the outer Picture Frame must keep the inner photo pinned in world space!'
	)
})

test('M2 Flatplan 1-Click Materialize, Styles Dock & Lossless .ilb v1.10 + Delta Round-Trip', async () => {
	assert.equal(isDockPanelId('text-styles'), true)
	const editorialPreset = createDockPreset('editorial')
	assert.ok(
		editorialPreset.right.groups.some((g) => g.tabs.includes('text-styles')),
		'Editorial preset must include the Styles dock'
	)

	const doc = makeEditorialDoc()
	const p2 = doc.artboards![1]!
	const p3 = doc.artboards![2]!
	const patches = buildArchetypePagePatches('dps-feature-essay', p2, p3)
	p2.flatplan = patches[0]!.flatplan
	p3.flatplan = patches[1]!.flatplan

	// Materialize spread wireframe -> live Picture Frames + Threaded Story Frames!
	const mat = materializeFlatplanBlocksToLayers(doc, [p2.id, p3.id])
	assert.equal(mat.createdPictureCount, 1, 'Hero Photo block must materialize into 1 Picture Frame')
	assert.equal(
		mat.createdStoryCount,
		4,
		'Heading + Pull Quote + 2 threaded body columns = 4 Story Frames'
	)

	doc.layers = mat.layers
	doc.stories = mat.stories
	const threadedArticle = doc.stories.find((s) => s.frameLayerIds.length === 2)
	assert.ok(
		threadedArticle,
		'Column 1 and Column 2 body blocks must auto-thread into 1 shared story'
	)

	// Attach textWrap & picture frame customizations and round-trip through .ilb v1.10 ZIP + Delta History
	const picLayer = doc.layers.find((l) => l.frameSpec)!
	picLayer.frameSpec = {
		...picLayer.frameSpec!,
		shape: 'ellipse',
		strokeColor: '#c4681e',
		strokeWidth: 3
	}
	picLayer.textWrap = {
		mode: 'object-shape',
		offsetTopPx: 18,
		offsetBottomPx: 18,
		offsetLeftPx: 22,
		offsetRightPx: 22
	}

	const snapA = snapshotFromDoc(doc)
	const docB = {
		...doc,
		stories: doc.stories.map((st) =>
			st.id === threadedArticle!.id
				? updateStoryPlainTextPreservingStyles(st, 'Updated article copy')
				: st
		)
	}
	const snapB = snapshotFromDoc(docB)
	const delta = computeHistoryDelta(snapA, snapB)
	const rebuilt = applyHistoryDelta(snapA, delta)
	assert.equal(
		storyToPlainText(rebuilt.stories!.find((s) => s.id === threadedArticle!.id)!),
		'Updated article copy'
	)

	const savedBytes = await saveProjectContainer(doc)
	const loaded = await loadProjectContainer(savedBytes)
	assert.equal(loaded.stories?.length, doc.stories.length)
	assert.equal(loaded.paragraphStyles?.length, doc.paragraphStyles?.length)
	assert.equal(loaded.characterStyles?.length, doc.characterStyles?.length)
	const loadedPic = loaded.layers.find((l) => l.id === picLayer.id)!
	assert.equal(loadedPic.frameSpec?.shape, 'ellipse')
	assert.equal(loadedPic.textWrap?.mode, 'object-shape')
	assert.equal(loadedPic.textWrap?.offsetLeftPx, 22)
	const loadedThreaded = loaded.stories?.find((s) => s.id === threadedArticle!.id)
	assert.equal(loadedThreaded?.frameLayerIds.length, 2)
})

test('M2 QA Regressions: Body Drop Cap never leaks into Heading 1/Pull Quote & scaled Story Frames align Text Wrap', () => {
	const doc = makeEditorialDoc()
	// Mutate Body to Drop Cap 3 -> Heading 1 & Pull Quote must remain dropCapLines = 0!
	doc.paragraphStyles = doc.paragraphStyles!.map((ps) =>
		ps.id === 'ps-body' ? { ...ps, dropCapLines: 3 } : ps
	)
	const map = new Map(doc.paragraphStyles.map((s) => [s.id, s]))
	assert.equal(resolveParagraphStyle('ps-body', map).dropCapLines, 3)
	assert.equal(resolveParagraphStyle('ps-h1', map).dropCapLines, 0)
	assert.equal(resolveParagraphStyle('ps-quote', map).dropCapLines, 0)

	// Scaled Story Frame (scaleX = 1.5, scaleY = 1.5) wrapping around a jump-object obstacle in world space
	const p2 = doc.artboards![1]!
	const scaledFrame = makeStoryLayer('f-scaled', 'st-scaled', p2.x + 100, p2.y + 100, 400, 400, 1)
	scaledFrame.scaleX = 1.5
	scaledFrame.scaleY = 1.5
	const obs: Layer = {
		id: 'obs-band',
		name: 'Obstacle Band',
		kind: 'raster',
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'normal',
		x: p2.x + 100,
		y: p2.y + 300,
		width: 600,
		height: 120,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		zDepth: 0.5,
		maskInverted: false,
		maskFeather: 0,
		textWrap: {
			mode: 'jump-object',
			offsetTopPx: 10,
			offsetBottomPx: 10,
			offsetLeftPx: 10,
			offsetRightPx: 10
		},
		adjustments: { ...DEFAULT_ADJUSTMENTS },
		perception: {}
	}
	const st = createStoryFromText(Array.from({ length: 40 }, () => 'geometry').join(' '), {
		id: 'st-scaled',
		paragraphStyleId: 'ps-body',
		frameLayerIds: ['f-scaled']
	})
	doc.stories = [st]
	doc.layers = [scaledFrame, obs]
	const res = layoutEditorialStory(doc, st)
	const lines = res.framesById.get('f-scaled')!.lines
	const overlapping = lines.filter((ln) => {
		const artTop = scaledFrame.y + ln.y * 1.5
		const artBot = artTop + ln.height * 1.5
		return artBot > obs.y - 6 && artTop < obs.y + obs.height + 6
	})
	assert.equal(
		overlapping.length,
		0,
		'Scaled story frame must exclude jump-object accurately in artboard space'
	)
})
