import { create } from 'zustand'
import { computeVisibleLayersBounds, fitCropRectToAspect, parseCropAspect } from '../lib/canvasCrop'
import { parseFlexibleHex } from '../lib/colorMath'
import { nextDerivedLayerName, nextNumberedLayerName } from '../lib/layerNaming'
import { createDefaultPixelParams, DOMAIN_PROFILES } from '../lib/domainProfiles'
import { expandRampTo5HueShifted } from '../lib/oklabPalette'
import {
	createBlankDocument,
	createMugRelightDemo,
	createSolPosterDemo,
	DEFAULT_ADJUSTMENTS
} from '../lib/demoProjects'
import {
	activateDockPanel,
	bringFloatingDockToFront,
	closeFloatingDock,
	createDockPreset,
	getDefaultDockPresetForWorkflow,
	isDockPanelOpen,
	loadDockLayoutFromStorage,
	loadWorkflowDockLayouts,
	moveDockTab,
	removeDockPanel,
	resizeDockGroupSplit,
	saveDockLayoutToStorage,
	saveWorkflowDockLayouts,
	setDockColumnMode,
	setDockColumnWidth,
	setDockGroupActiveTab,
	setDockGroupCollapsed,
	toggleDockIconFlyout,
	toggleDockPanel,
	updateFloatingDock,
	type DockLayoutState
} from '../lib/dockLayout'
import {
	isToolAvailableInWorkflow,
	normalizeLegacyToolId,
	normalizeLegacyWorkspaceMode
} from '../lib/toolRegistry'
import { buildDetachedWindowUrl } from '../lib/multiWindowSync'
import {
	closeAllDetachedStudioWindows,
	closeDetachedStudioWindow,
	openDetachedStudioWindow
} from '../lib/platform'
import {
	arrangeDocuments as arrangeDocumentsLayout,
	bringFloatingDocToFront as bringFloatingDocToFrontLayout,
	closeDocView as closeDocViewLayout,
	createInitialViewportLayout,
	detachViewToOsWindow,
	findViewLocation,
	focusPaneOrView,
	getDocViewCount,
	moveDocViewTab as moveDocViewTabLayout,
	openDuplicateDocView as openDuplicateDocViewLayout,
	reDockDetachedView,
	removeDetachedWindow,
	resizeSplitRatio,
	saveDetachedPanelPrefs,
	setDocViewChannelOverride as setDocViewChannelOverrideLayout,
	syncLayoutWithDocuments,
	updateFloatingDocWindow as updateFloatingDocWindowLayout,
	upsertDetachedWindow
} from '../lib/viewportLayout'
import { clearDocFileHandle } from '../lib/fileHandles'
import {
	ATELIER_GRADIENT_PRESETS,
	computeFloodFillRgba,
	renderGradientToCanvas,
	renderGradientToDataUrl
} from '../lib/fillEngine'
import {
	createDocumentSnapshot,
	ensureInitialSnapshot,
	getHistoryStateAt,
	snapshotFromDoc
} from '../lib/historyDelta'
import {
	clearFeatureStaleFlag,
	deleteProceduralFeature as deleteTimelineFeaturePure,
	ensureDocumentTimeline,
	evaluateProceduralTimeline,
	groupProceduralFeatures as groupTimelineFeaturesPure,
	renameProceduralFeature as renameTimelineFeaturePure,
	reorderProceduralFeature as reorderTimelineFeaturePure,
	toggleFeatureSuppressed as toggleTimelineFeatureSuppressedPure,
	toggleProceduralGroupCollapsed as toggleTimelineGroupCollapsedPure,
	ungroupProceduralGroup as ungroupTimelineGroupPure
} from '../lib/proceduralTimeline'
import { detId, makeId } from '../lib/id'
import { resolveHistoryOpFeature } from '../lib/layerModules'
import { buildRasterizedLayerRecord, rasterizeLayerToDataUrl } from '../lib/layerRasterize'
import { colorHexToMaskGray, fillMaskSelectionDataUrl } from '../lib/maskOps'
import {
	buildStarterProceduralSwatches,
	capturePatternFromCanvas,
	capturePatternFromLayer,
	capturePatternFromSelection,
	deleteCustomPattern,
	loadCustomPatterns,
	saveCustomPattern
} from '../lib/patternLibrary'
import { offsetImageDataUrl50 } from '../lib/patternMaker'
import {
	generateProceduralCohesiveSet,
	getProceduralGenerator,
	proceduralSvgToDataUrl,
	renderProceduralHeightAndNormalMaps,
	renderProceduralMaskDataUrl,
	renderProceduralSvgMarkup,
	renderTiledProceduralHeightAndNormalMaps
} from '../lib/proceduralSvg'
import {
	combineCanvasSelections,
	expandContractCanvasSelection,
	invertCanvasSelection,
	rasterizeSelectionToAlpha
} from '../lib/selectionMask'
import {
	buildSelectionMaskDataUrlAsync,
	clearLayerSelectionPixels,
	extractLayerSelectionCutout,
	fillLayerSelectionPixels
} from '../lib/selectionOps'
import {
	runGuidedEdgeRefineSelection,
	runLocalSelectSubject,
	runSemanticPromptSelection,
	runSmartRangeSelection
} from '../lib/smartSelect/engine'
import { NeuralCancelledError, subscribeNeuralProgress } from '../lib/smartSelect/neuralClient'
import type {
	AiActionKind,
	ApiSettings,
	DocumentContentSnapshot,
	Layer,
	StudioDocument
} from '../lib/types'
import { createAiSlice } from './slices/aiSlice'
import { createLayerSlice } from './slices/layerSlice'
import { createRelightSlice } from './slices/relightSlice'
import {
	applyColorSchemeMeta,
	DEFAULT_SETTINGS,
	getActiveDocument,
	getSelectedLayerIds,
	loadInitialSettings,
	persistSettingsToStorage,
	pushDocHistory,
	updateActiveDoc
} from './studioHelpers'
import type {
	BusyJobState,
	InspectorTab as StoreInspectorTab,
	StudioState,
	ToastNotice
} from './studioTypes'

export { DEFAULT_SETTINGS, applyColorSchemeMeta, getActiveDocument, getSelectedLayerIds }
export type { BusyJobState, StoreInspectorTab as InspectorTab, StudioState, ToastNotice }

const MIN_VIEWPORT_ZOOM = 0.05
const MAX_VIEWPORT_ZOOM = 16

const DEFAULT_RECENT_COLORS = [
	'#c4681e',
	'#f9f6f1',
	'#221b16',
	'#d99b52',
	'#5e5248',
	'#48a86c',
	'#e05a47'
]

function syncDockDerived(layout: DockLayoutState, persist = true) {
	if (persist) saveDockLayoutToStorage(layout)
	return {
		dockLayout: layout,
		leftPanelOpen:
			!layout.zenMode &&
			!layout.docksHidden &&
			layout.left.mode !== 'hidden' &&
			layout.left.groups.length > 0,
		rightPanelOpen:
			!layout.zenMode &&
			!layout.docksHidden &&
			layout.right.mode !== 'hidden' &&
			layout.right.groups.length > 0,
		scopesOpen: isDockPanelOpen(layout, 'scopes')
	}
}

const initialDockLayout = loadDockLayoutFromStorage()
const initialWorkflowDockMap = loadWorkflowDockLayouts()
const initialBlank = createBlankDocument('ImageLab Studio', '1:1', '1K', '#0e1015')

export const useStudioStore = create<StudioState>((set, get, store) => ({
	documents: [initialBlank],
	activeDocId: initialBlank.id,
	settings: loadInitialSettings(),
	workspaceMode: 'compose',
	activeTool: 'select',
	viewChannel: 'composite',
	inspectSoloSelected: true,
	depthColormap: 'relief',
	normalDiagOverlay: false,
	inspectOverlayOpacity: 1,
	wipeEnabled: false,
	wipeX: 0.5,
	wipeMode: 'relight',
	aiAction: 'generate',
	aiInputSource: 'layer',
	inspectorTab: 'relight',
	activeOpCard: null,
	focusedLayerModule: null,
	...syncDockDerived(initialDockLayout, false),
	dockLayoutsByWorkflow: { compose: initialDockLayout, ...initialWorkflowDockMap },
	viewportLayout: createInitialViewportLayout([initialBlank.id], initialBlank.id),
	recentColors: [...DEFAULT_RECENT_COLORS],
	settingsOpen: false,
	exportOpen: false,
	cropDialogOpen: false,
	newDocOpen: false,
	shortcutsOpen: false,
	aboutOpen: false,
	toast: null,
	selectedLightId: 'light-key',
	pickingFocus: false,
	segPickAction: null,
	brushSize: 42,
	brushHardness: 0.72,
	brushOpacity: 1,
	brushFlow: 1,
	brushSmoothing: 0.15,
	brushSpacing: 0.15,
	brushColor: '#c4681e',
	brushSecondaryColor: '#f9f6f1',
	maskBrushColor: '#000000',
	maskBrushSecondaryColor: '#ffffff',
	layerEditTarget: 'content',
	maskRubylithOverlay: false,
	brushPreset: 'round',
	brushTargetMode: 'auto',
	eraserMode: 'pixel',
	penMode: 'pen',
	penOutputMode: 'shape',
	marqueeKind: 'rect',
	lassoKind: 'lasso',
	smartSelectKind: 'smart-object',
	magneticSnapRadius: 12,
	selectedNodeIds: [],
	symmetryMode: 'none',
	activeSelection: null,
	marqueeShape: 'rect',
	selectionBooleanOp: 'replace',
	lassoSmoothing: 0.3,
	selectionFeather: 0,
	selectionOverlayTint: false,
	smartTolerance: 24,
	smartContiguous: true,
	smartSampleAllLayers: false,
	smartBrushSize: 28,
	smartRangeKind: 'luminosity',
	smartRangeMin: 0.62,
	smartRangeMax: 1,
	smartRangeSoftness: 0.12,
	smartObjectPins: [],
	smartSelectBusy: null,
	cropRect: null,
	cropAspect: 'free',
	shapeKind: 'rounded-rect',
	shapeDrawMode: 'layer',
	shapeFill: '#c4681e',
	shapeFill2: '#e58e45',
	shapeUseGradient: false,
	shapePatternFill: null,
	shapeStroke: '#201815',
	shapeStrokeWidth: 2,
	fillToolMode: 'linear',
	fillDrawMode: 'layer',
	fillBucketSource: 'color',
	fillBucketPatternId: null,
	fillBucketTolerance: 28,
	fillBucketContiguous: true,
	fillBucketOpacity: 1,
	gradientStops: ATELIER_GRADIENT_PRESETS[0]!.stops.map((s) => ({ ...s })),
	gradientReverse: false,
	gradientDither: true,
	patternDialogOpen: false,
	proceduralDialogOpen: false,
	convertDialogState: null,
	customPatterns: [],
	canvasWrapMode: 'off',
	snapEnabled: true,
	doodleColor: '#f59e0b',
	hasDoodleOverlay: false,
	doodleClearSeq: 0,
	zoom: 0.65,
	fitRequestSeq: 1,
	compositorBackend: 'webgl2',
	cursorPos: { x: 0, y: 0 },
	eyedropperHex: null,
	busyJob: null,
	lastError: null,
	statusMessage: 'Ready',
	usageLedger: [],
	sessionSpendUsd: 0,
	openRouterBudget: null,
	abortController: null,
	workspaceHydrated: false,
	autosaveState: { status: 'idle', savedAt: null },
	cleanSyncSeq: 0,
	selectedLayerIds: [],

	generateStageMode: 'canvas',
	batchCount: 1,
	batchSweepMode: 'seed',
	pinnedShootoutModels: [
		'google/gemini-nano-banana-3',
		'google/gemini-nano-banana-2.1',
		'black-forest-labs/flux.2-pro',
		'openai/gpt-5-image'
	],
	batchCandidates: [],
	batchShowRaw: false,
	pixelParamsDraft: createDefaultPixelParams('pixel-16-cozy'),
	pixelPencilSize: 1,
	pixelPerfectMode: true,
	pixelMirrorX: false,
	pixelGridVisible: true,

	shootStageMode: 'loupe',
	shootCompareItemId: null,
	showClippingZebras: false,
	pickingWhiteBalance: false,
	healMode: 'spot-heal',
	cloneSourcePt: null,
	cloneAligned: true,
	toneBrushMode: 'dodge',
	toneBrushRange: 'midtones',
	toneBrushStrength: 0.28,
	spongeSaturate: false,

	compareSnapshotId: null,
	timelineScopeFilter: 'all',
	timelineSelectedFeatureIds: [],
	timelinePlaying: false,
	hoveredTimelineFeatureId: null,

	setWorkspaceHydrated: (workspaceHydrated) => set({ workspaceHydrated }),
	setSnapEnabled: (snapEnabled) => set({ snapEnabled }),

	setFillOptions: (patch) =>
		set((s) => ({
			...(patch.mode !== undefined ? { fillToolMode: patch.mode } : {}),
			...(patch.drawMode !== undefined ? { fillDrawMode: patch.drawMode } : {}),
			...(patch.bucketSource !== undefined ? { fillBucketSource: patch.bucketSource } : {}),
			...(patch.bucketPatternId !== undefined
				? { fillBucketPatternId: patch.bucketPatternId }
				: {}),
			...(patch.tolerance !== undefined ? { fillBucketTolerance: patch.tolerance } : {}),
			...(patch.contiguous !== undefined ? { fillBucketContiguous: patch.contiguous } : {}),
			...(patch.opacity !== undefined ? { fillBucketOpacity: patch.opacity } : {}),
			...(patch.stops !== undefined ? { gradientStops: patch.stops } : {}),
			...(patch.reverse !== undefined ? { gradientReverse: patch.reverse } : {}),
			...(patch.dither !== undefined ? { gradientDither: patch.dither } : {}),
			activeOpCard: s.activeOpCard
		})),

	applyGradientDrag: async (startAx, startAy, endAx, endAy) => {
		const st = get()
		const doc = getActiveDocument(st)
		const kind = st.fillToolMode === 'bucket' ? 'linear' : st.fillToolMode
		const selLayer = doc.layers.find((l) => l.id === doc.selectedLayerId)

		const toNormSpec = (bx: number, by: number, bw: number, bh: number) => ({
			kind,
			startX: (startAx - bx) / Math.max(1, bw),
			startY: (startAy - by) / Math.max(1, bh),
			endX: (endAx - bx) / Math.max(1, bw),
			endY: (endAy - by) / Math.max(1, bh),
			stops: st.gradientStops.map((s) => ({ ...s })),
			reverse: st.gradientReverse,
			dither: st.gradientDither
		})

		// Mode 1: Non-destructive live Gradient Layer (default, or when editing an existing gradient layer)
		if (st.fillDrawMode === 'layer' && !st.activeSelection) {
			if (selLayer?.gradientSpec && !selLayer.locked) {
				const lw = Math.max(1, Math.round(selLayer.width * Math.abs(selLayer.scaleX)))
				const lh = Math.max(1, Math.round(selLayer.height * Math.abs(selLayer.scaleY)))
				const nextSpec = toNormSpec(selLayer.x, selLayer.y, lw, lh)
				const dataUrl = renderGradientToDataUrl(nextSpec, selLayer.width, selLayer.height)
				set((s) =>
					updateActiveDoc(s, (d) => {
						const nextDoc = {
							...d,
							layers: d.layers.map((l) =>
								l.id === selLayer.id ? { ...l, gradientSpec: nextSpec, srcDataUrl: dataUrl } : l
							)
						}
						return pushDocHistory(nextDoc, 'Edit Gradient', 'layer')
					})
				)
				return
			}

			const spec = toNormSpec(0, 0, doc.width, doc.height)
			const dataUrl = renderGradientToDataUrl(spec, doc.width, doc.height)
			const id = makeId('layer')
			set((s) => ({
				...updateActiveDoc(s, (d) => {
					const layer: Layer = {
						id,
						name: nextNumberedLayerName(d.layers, 'Gradient'),
						kind: 'raster',
						visible: true,
						locked: false,
						opacity: 1,
						blendMode: 'normal',
						x: 0,
						y: 0,
						width: d.width,
						height: d.height,
						scaleX: 1,
						scaleY: 1,
						rotation: 0,
						zDepth: 0.5,
						srcDataUrl: dataUrl,
						gradientSpec: spec,
						maskInverted: false,
						maskFeather: 0,
						adjustments: { ...DEFAULT_ADJUSTMENTS },
						perception: {}
					}
					const nextDoc = {
						...d,
						layers: [...d.layers, layer],
						selectedLayerId: id
					}
					return pushDocHistory(nextDoc, 'Add Gradient Layer', 'layer')
				}),
				selectedLayerIds: [id],
				activeOpCard: 'gradient',
				focusedLayerModule: 'gradient'
			}))
			return
		}

		// Mode 2: Pixel stamp onto selected raster layer (or new raster layer), honoring activeSelection & alphaLock
		const target =
			selLayer && selLayer.kind === 'raster' && !selLayer.locked && !selLayer.gradientSpec
				? selLayer
				: null
		const bw = target ? target.width : doc.width
		const bh = target ? target.height : doc.height
		const bx = target ? target.x : 0
		const by = target ? target.y : 0
		const scaleX = target ? Math.abs(target.scaleX) : 1
		const scaleY = target ? Math.abs(target.scaleY) : 1
		const spec = toNormSpec(bx, by, bw * scaleX, bh * scaleY)

		const gradCanvas = renderGradientToCanvas(spec, bw, bh)
		const outCanvas = document.createElement('canvas')
		outCanvas.width = bw
		outCanvas.height = bh
		const octx = outCanvas.getContext('2d')!

		if (target?.srcDataUrl) {
			const img = new Image()
			await new Promise<void>((resolve) => {
				img.onload = () => resolve()
				img.onerror = () => resolve()
				img.src = target.srcDataUrl!
			})
			if (img.naturalWidth > 0) octx.drawImage(img, 0, 0, bw, bh)
		}

		let selMask: { alpha: Uint8Array; bufW: number; bufH: number } | null = null
		if (st.activeSelection) {
			selMask = await rasterizeSelectionToAlpha(st.activeSelection, doc.width, doc.height)
		}

		const dstImg = octx.getImageData(0, 0, bw, bh)
		const srcImg = gradCanvas.getContext('2d')!.getImageData(0, 0, bw, bh)
		const dd = dstImg.data
		const sd = srcImg.data
		const alphaLock = Boolean(target?.alphaLock)

		for (let py = 0; py < bh; py++) {
			for (let px = 0; px < bw; px++) {
				let weight = 1
				if (selMask) {
					const ax = Math.floor(bx + px * scaleX)
					const ay = Math.floor(by + py * scaleY)
					if (ax < 0 || ay < 0 || ax >= doc.width || ay >= doc.height) {
						weight = 0
					} else {
						const mx = Math.min(
							selMask.bufW - 1,
							Math.max(0, Math.floor((ax / doc.width) * selMask.bufW))
						)
						const my = Math.min(
							selMask.bufH - 1,
							Math.max(0, Math.floor((ay / doc.height) * selMask.bufH))
						)
						weight = (selMask.alpha[my * selMask.bufW + mx] ?? 0) / 255
					}
				}
				if (weight <= 0) continue
				const o = (py * bw + px) * 4
				const sa = (sd[o + 3]! / 255) * weight
				if (sa <= 0) continue
				const da = dd[o + 3]! / 255
				if (alphaLock) {
					if (da <= 0) continue
					dd[o] = Math.round(dd[o]! * (1 - sa) + sd[o]! * sa)
					dd[o + 1] = Math.round(dd[o + 1]! * (1 - sa) + sd[o + 1]! * sa)
					dd[o + 2] = Math.round(dd[o + 2]! * (1 - sa) + sd[o + 2]! * sa)
				} else {
					const outA = sa + da * (1 - sa)
					if (outA > 1e-5) {
						dd[o] = Math.round((sd[o]! * sa + dd[o]! * da * (1 - sa)) / outA)
						dd[o + 1] = Math.round((sd[o + 1]! * sa + dd[o + 1]! * da * (1 - sa)) / outA)
						dd[o + 2] = Math.round((sd[o + 2]! * sa + dd[o + 2]! * da * (1 - sa)) / outA)
						dd[o + 3] = Math.round(outA * 255)
					}
				}
			}
		}
		octx.putImageData(dstImg, 0, 0)
		const outUrl = outCanvas.toDataURL('image/png')

		if (target) {
			set((s) =>
				updateActiveDoc(s, (d) => {
					const nextDoc = {
						...d,
						layers: d.layers.map((l) => (l.id === target.id ? { ...l, srcDataUrl: outUrl } : l))
					}
					return pushDocHistory(nextDoc, 'Gradient Fill', 'layer')
				})
			)
		} else {
			const id = makeId('layer')
			set((s) => ({
				...updateActiveDoc(s, (d) => {
					const layer: Layer = {
						id,
						name: nextNumberedLayerName(d.layers, 'Gradient'),
						kind: 'raster',
						visible: true,
						locked: false,
						opacity: 1,
						blendMode: 'normal',
						x: 0,
						y: 0,
						width: d.width,
						height: d.height,
						scaleX: 1,
						scaleY: 1,
						rotation: 0,
						zDepth: 0.5,
						srcDataUrl: outUrl,
						maskInverted: false,
						maskFeather: 0,
						adjustments: { ...DEFAULT_ADJUSTMENTS },
						perception: {}
					}
					const nextDoc = {
						...d,
						layers: [...d.layers, layer],
						selectedLayerId: id
					}
					return pushDocHistory(nextDoc, 'Gradient Fill', 'layer')
				}),
				selectedLayerIds: [id]
			}))
		}
	},

	updateLayerGradientSpec: (id, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === id)
				if (!target?.gradientSpec) return doc
				const nextSpec = { ...target.gradientSpec, ...patch }
				const nextUrl =
					typeof document !== 'undefined'
						? renderGradientToDataUrl(nextSpec, target.width, target.height)
						: target.srcDataUrl
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === id ? { ...l, gradientSpec: nextSpec, srcDataUrl: nextUrl } : l
					),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Edit Gradient', 'layer') : nextDoc
			})
		),

	applyFloodFillAt: async (ax, ay) => {
		const st = get()
		const doc = getActiveDocument(st)
		const selLayer = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (selLayer?.locked) {
			st.showToast('Selected layer is locked.', 'info')
			return
		}

		const target =
			selLayer && selLayer.kind === 'raster' && !selLayer.gradientSpec ? selLayer : null
		const bw = target ? target.width : doc.width
		const bh = target ? target.height : doc.height
		const bx = target ? target.x : 0
		const by = target ? target.y : 0
		const scaleX = target ? Math.abs(target.scaleX) : 1
		const scaleY = target ? Math.abs(target.scaleY) : 1

		const seedX = Math.floor((ax - bx) / Math.max(0.01, scaleX))
		const seedY = Math.floor((ay - by) / Math.max(0.01, scaleY))
		if (seedX < 0 || seedY < 0 || seedX >= bw || seedY >= bh) {
			st.showToast('Click inside the target layer to flood fill.', 'info')
			return
		}

		const canvas = document.createElement('canvas')
		canvas.width = bw
		canvas.height = bh
		const ctx = canvas.getContext('2d')!
		if (target?.srcDataUrl) {
			const img = new Image()
			await new Promise<void>((resolve) => {
				img.onload = () => resolve()
				img.onerror = () => resolve()
				img.src = target.srcDataUrl!
			})
			if (img.naturalWidth > 0) ctx.drawImage(img, 0, 0, bw, bh)
		}
		const srcData = ctx.getImageData(0, 0, bw, bh)

		// Optional Custom Pattern tile rasterization
		let patternTile: { rgba: Uint8ClampedArray; width: number; height: number } | undefined
		if (st.fillBucketSource === 'pattern') {
			const allPats = [...st.customPatterns, ...buildStarterProceduralSwatches()]
			const picked = allPats.find((p) => p.id === st.fillBucketPatternId) ?? allPats[0]
			if (picked) {
				const pImg = new Image()
				await new Promise<void>((resolve) => {
					pImg.onload = () => resolve()
					pImg.onerror = () => resolve()
					pImg.src = picked.tileDataUrl
				})
				if (pImg.naturalWidth > 0) {
					const pw = Math.min(256, Math.max(32, pImg.naturalWidth))
					const ph = Math.min(256, Math.max(32, pImg.naturalHeight))
					const pc = document.createElement('canvas')
					pc.width = pw
					pc.height = ph
					pc.getContext('2d')!.drawImage(pImg, 0, 0, pw, ph)
					patternTile = {
						rgba: pc.getContext('2d')!.getImageData(0, 0, pw, ph).data,
						width: pw,
						height: ph
					}
				}
			}
		}

		// Optional active selection mask mapped to layer pixels
		let selectionAlpha: Uint8Array | null = null
		if (st.activeSelection) {
			const sel = await rasterizeSelectionToAlpha(st.activeSelection, doc.width, doc.height)
			if (sel) {
				selectionAlpha = new Uint8Array(bw * bh)
				for (let py = 0; py < bh; py++) {
					for (let px = 0; px < bw; px++) {
						const artX = Math.floor(bx + px * scaleX)
						const artY = Math.floor(by + py * scaleY)
						if (artX < 0 || artY < 0 || artX >= doc.width || artY >= doc.height) continue
						const mx = Math.min(
							sel.bufW - 1,
							Math.max(0, Math.floor((artX / doc.width) * sel.bufW))
						)
						const my = Math.min(
							sel.bufH - 1,
							Math.max(0, Math.floor((artY / doc.height) * sel.bufH))
						)
						selectionAlpha[py * bw + px] = sel.alpha[my * sel.bufW + mx] ?? 0
					}
				}
			}
		}

		const filled = computeFloodFillRgba(srcData.data, bw, bh, seedX, seedY, {
			tolerance: st.fillBucketTolerance,
			contiguous: st.fillBucketContiguous,
			opacity: st.fillBucketOpacity,
			fillColorHex: st.brushColor,
			patternTile,
			selectionAlpha,
			alphaLock: Boolean(target?.alphaLock)
		})
		ctx.putImageData(new ImageData(new Uint8ClampedArray(filled), bw, bh), 0, 0)
		const outUrl = canvas.toDataURL('image/png')

		if (target) {
			set((s) =>
				updateActiveDoc(s, (d) => {
					const nextDoc = {
						...d,
						layers: d.layers.map((l) => (l.id === target.id ? { ...l, srcDataUrl: outUrl } : l))
					}
					return pushDocHistory(nextDoc, 'Paint Bucket Fill', 'layer')
				})
			)
		} else {
			const id = makeId('layer')
			set((s) => ({
				...updateActiveDoc(s, (d) => {
					const layer: Layer = {
						id,
						name: nextNumberedLayerName(d.layers, 'Fill'),
						kind: 'raster',
						visible: true,
						locked: false,
						opacity: 1,
						blendMode: 'normal',
						x: 0,
						y: 0,
						width: d.width,
						height: d.height,
						scaleX: 1,
						scaleY: 1,
						rotation: 0,
						zDepth: 0.5,
						srcDataUrl: outUrl,
						maskInverted: false,
						maskFeather: 0,
						adjustments: { ...DEFAULT_ADJUSTMENTS },
						perception: {}
					}
					const nextDoc = {
						...d,
						layers: [...d.layers, layer],
						selectedLayerId: id
					}
					return pushDocHistory(nextDoc, 'Paint Bucket Fill', 'layer')
				}),
				selectedLayerIds: [id]
			}))
		}
	},

	updateLayerEffects: (id, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== id) return l
						const nextEffects = patch ? { ...(l.effects ?? {}), ...patch } : undefined
						return { ...l, effects: nextEffects }
					}),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Layer FX', 'layer') : nextDoc
			})
		),
	setAutosaveState: (autosaveState) => set({ autosaveState }),

	hydrateWorkspace: (slice, savedAt) =>
		set((s) => {
			const activeDoc =
				slice.documents.find((d) => d.id === slice.activeDocId) ?? slice.documents[0]
			const lights = activeDoc?.relight.lights ?? []
			const selectedLightId = lights.some((l) => l.id === slice.selectedLightId)
				? slice.selectedLightId
				: (lights[0]?.id ?? null)
			return {
				...slice,
				...syncDockDerived(s.dockLayout, false),
				viewportLayout: syncLayoutWithDocuments(
					s.viewportLayout,
					slice.documents.map((d) => d.id),
					activeDoc?.id ?? slice.activeDocId
				),
				activeDocId: activeDoc?.id ?? slice.activeDocId,
				workspaceMode: normalizeLegacyWorkspaceMode(slice.workspaceMode),
				activeTool: (() => {
					const norm = normalizeLegacyToolId(slice.activeTool)
					return norm === 'crop' ? 'select' : norm
				})(),
				selectedLayerIds: activeDoc?.selectedLayerId ? [activeDoc.selectedLayerId] : [],
				selectedLightId,
				cropRect: null,
				workspaceHydrated: true,
				busyJob: null,
				abortController: null,
				lastError: null,
				fitRequestSeq: s.fitRequestSeq + 1,
				autosaveState: savedAt ? { status: 'saved', savedAt } : { status: 'idle', savedAt: null },
				statusMessage: `Restored ${activeDoc?.name ?? 'workspace'}`
			}
		}),

	replaceWithDemo: async (kind) => {
		try {
			const rawDoc =
				kind === 'mug'
					? await createMugRelightDemo()
					: kind === 'sol'
						? await createSolPosterDemo()
						: createBlankDocument('Untitled Canvas', '1:1', '1K', '#f6f3ec')
			const doc: StudioDocument = {
				...rawDoc,
				timeline: ensureDocumentTimeline(rawDoc),
				snapshots: ensureInitialSnapshot(rawDoc.snapshots, snapshotFromDoc(rawDoc))
			}

			set((s) => {
				const targetPanel = kind === 'mug' ? 'relight' : kind === 'sol' ? 'layer' : 'color'
				const nextDock = activateDockPanel(s.dockLayout, targetPanel, { unhideColumn: false })
				return {
					documents: [doc],
					activeDocId: doc.id,
					selectedLayerIds: doc.selectedLayerId ? [doc.selectedLayerId] : [],
					workspaceMode: 'compose',
					activeTool: kind === 'mug' ? 'light' : 'select',
					cropRect: null,
					compareSnapshotId: null,
					timelinePlaying: false,
					inspectorTab: kind === 'mug' ? 'relight' : 'ai',
					...syncDockDerived(nextDock),
					viewportLayout: syncLayoutWithDocuments(s.viewportLayout, [doc.id], doc.id),
					viewChannel: 'composite',
					selectedLightId: doc.relight.lights[0]?.id ?? null,
					usageLedger: [],
					sessionSpendUsd: 0,
					workspaceHydrated: true,
					autosaveState: { status: 'idle', savedAt: null },
					cleanSyncSeq: s.cleanSyncSeq + 1,
					fitRequestSeq: s.fitRequestSeq + 1,
					statusMessage: `Reset workspace to ${doc.name}`
				}
			})
		} catch (err) {
			set({
				lastError: err instanceof Error ? err.message : 'Failed to reset workspace'
			})
		}
	},

	initDemo: async (kind) => {
		try {
			const rawDoc =
				kind === 'mug'
					? await createMugRelightDemo()
					: kind === 'sol'
						? await createSolPosterDemo()
						: createBlankDocument('Untitled Canvas', '1:1', '1K', '#f6f3ec')
			const doc: StudioDocument = {
				...rawDoc,
				timeline: ensureDocumentTimeline(rawDoc),
				snapshots: ensureInitialSnapshot(rawDoc.snapshots, snapshotFromDoc(rawDoc))
			}

			set((s) => {
				const existing = s.documents.find((d) => d.id === doc.id)
				const nextDocs = existing
					? s.documents.map((d) => (d.id === doc.id ? doc : d))
					: [...s.documents.filter((d) => d.layers.length > 0 || d.id !== initialBlank.id), doc]
				const targetPanel = kind === 'mug' ? 'relight' : kind === 'sol' ? 'layer' : 'color'
				const nextDock = activateDockPanel(s.dockLayout, targetPanel, { unhideColumn: false })
				return {
					documents: nextDocs,
					activeDocId: doc.id,
					selectedLayerIds: doc.selectedLayerId ? [doc.selectedLayerId] : [],
					workspaceMode: 'compose',
					activeTool: kind === 'mug' ? 'light' : 'select',
					cropRect: null,
					inspectorTab: kind === 'mug' ? 'relight' : 'ai',
					...syncDockDerived(nextDock),
					viewportLayout: syncLayoutWithDocuments(
						s.viewportLayout,
						nextDocs.map((d) => d.id),
						doc.id
					),
					selectedLightId: doc.relight.lights[0]?.id ?? null,
					fitRequestSeq: s.fitRequestSeq + 1,
					statusMessage: `Loaded ${doc.name}`
				}
			})
		} catch (err) {
			set({
				lastError: err instanceof Error ? err.message : 'Failed to load demo project'
			})
		}
	},

	addDocument: (doc) =>
		set((s) => {
			const sole = s.documents.length === 1 ? s.documents[0] : null
			const replaceUntouchedBlank =
				sole !== null &&
				sole.layers.length === 0 &&
				sole.history.length <= 1 &&
				!sole.sourceFileName &&
				(sole.name === 'Untitled Canvas' || sole.name === 'ImageLab Studio')
			const nextDocs = replaceUntouchedBlank ? [doc] : [...s.documents, doc]
			return {
				documents: nextDocs,
				activeDocId: doc.id,
				viewportLayout: syncLayoutWithDocuments(
					s.viewportLayout,
					nextDocs.map((d) => d.id),
					doc.id
				),
				selectedLayerIds: doc.selectedLayerId ? [doc.selectedLayerId] : [],
				selectedLightId: doc.relight.lights[0]?.id ?? null,
				cropRect: null,
				fitRequestSeq: s.fitRequestSeq + 1,
				statusMessage: `Opened ${doc.name}`
			}
		}),

	replaceDocument: (doc) =>
		set((s) => ({
			documents: s.documents.map((d) => (d.id === doc.id ? doc : d)),
			selectedLayerIds:
				s.activeDocId === doc.id && doc.selectedLayerId ? [doc.selectedLayerId] : s.selectedLayerIds
		})),

	switchDocument: (docId) =>
		set((s) => {
			const target = s.documents.find((d) => d.id === docId)
			if (!target) return {}
			return {
				activeDocId: docId,
				viewportLayout: syncLayoutWithDocuments(
					s.viewportLayout,
					s.documents.map((d) => d.id),
					docId
				),
				selectedLayerIds: target.selectedLayerId ? [target.selectedLayerId] : [],
				selectedLightId: target.relight.lights[0]?.id ?? null,
				cropRect: null,
				compareSnapshotId: null,
				timelinePlaying: false,
				fitRequestSeq: s.fitRequestSeq + 1
			}
		}),

	closeDocument: (docId) => {
		clearDocFileHandle(docId)
		set((s) => {
			if (s.documents.length <= 1) {
				const blank = createBlankDocument('Untitled Canvas', '1:1', '1K', '#f6f3ec')
				return {
					documents: [blank],
					activeDocId: blank.id,
					viewportLayout: syncLayoutWithDocuments(s.viewportLayout, [blank.id], blank.id),
					selectedLayerIds: [],
					selectedLightId: null,
					cropRect: null,
					fitRequestSeq: s.fitRequestSeq + 1
				}
			}
			const remaining = s.documents.filter((d) => d.id !== docId)
			const nextActive =
				s.activeDocId === docId ? remaining[remaining.length - 1].id : s.activeDocId
			const activeTarget = remaining.find((d) => d.id === nextActive) ?? remaining[0]
			return {
				documents: remaining,
				activeDocId: nextActive,
				viewportLayout: syncLayoutWithDocuments(
					s.viewportLayout,
					remaining.map((d) => d.id),
					nextActive
				),
				selectedLayerIds: activeTarget?.selectedLayerId ? [activeTarget.selectedLayerId] : [],
				selectedLightId: activeTarget?.relight.lights[0]?.id ?? null,
				cropRect: null,
				fitRequestSeq: s.fitRequestSeq + 1
			}
		})
	},

	closeDocuments: (docIds) => {
		if (docIds.length === 0) return
		const closeSet = new Set(docIds)
		for (const id of docIds) clearDocFileHandle(id)
		set((s) => {
			const remaining = s.documents.filter((d) => !closeSet.has(d.id))
			if (remaining.length === 0) {
				const blank = createBlankDocument('Untitled Canvas', '1:1', '1K', '#f6f3ec')
				return {
					documents: [blank],
					activeDocId: blank.id,
					viewportLayout: syncLayoutWithDocuments(s.viewportLayout, [blank.id], blank.id),
					selectedLayerIds: [],
					selectedLightId: null,
					cropRect: null,
					fitRequestSeq: s.fitRequestSeq + 1
				}
			}
			const activeKept = remaining.some((d) => d.id === s.activeDocId)
			const nextActive = activeKept ? s.activeDocId : remaining[remaining.length - 1]!.id
			const activeTarget = remaining.find((d) => d.id === nextActive) ?? remaining[0]
			return {
				documents: remaining,
				activeDocId: nextActive,
				viewportLayout: syncLayoutWithDocuments(
					s.viewportLayout,
					remaining.map((d) => d.id),
					nextActive
				),
				selectedLayerIds: activeTarget?.selectedLayerId ? [activeTarget.selectedLayerId] : [],
				selectedLightId: activeTarget?.relight.lights[0]?.id ?? null,
				cropRect: activeKept ? s.cropRect : null,
				fitRequestSeq: s.fitRequestSeq + 1
			}
		})
	},

	duplicateDocument: (docId) =>
		set((s) => {
			const idx = s.documents.findIndex((d) => d.id === docId)
			if (idx === -1) return {}
			const source = s.documents[idx]!
			const copy = structuredClone(source)
			copy.id = detId('doc', `${source.name}-copy-${Date.now()}`)
			copy.name = `${source.name} Copy`
			delete copy.sourceFileName
			delete copy.lastSavedAt
			copy.modifiedAt = Date.now()
			const nextDocs = [...s.documents.slice(0, idx + 1), copy, ...s.documents.slice(idx + 1)]
			return {
				documents: nextDocs,
				activeDocId: copy.id,
				viewportLayout: syncLayoutWithDocuments(
					s.viewportLayout,
					nextDocs.map((d) => d.id),
					copy.id
				),
				selectedLayerIds: copy.selectedLayerId ? [copy.selectedLayerId] : [],
				selectedLightId: copy.relight.lights[0]?.id ?? null,
				cropRect: null,
				fitRequestSeq: s.fitRequestSeq + 1,
				statusMessage: `Duplicated ${source.name}`
			}
		}),

	markDocumentSaved: (docId, fileName) =>
		set((s) => ({
			documents: s.documents.map((d) =>
				d.id === docId
					? { ...d, lastSavedAt: d.modifiedAt, sourceFileName: fileName ?? d.sourceFileName }
					: d
			)
		})),

	renameDocument: (docId, name) =>
		set((s) => ({
			documents: s.documents.map((d) =>
				d.id === docId ? { ...d, name: name.trim() || d.name, modifiedAt: Date.now() } : d
			)
		})),

	setWorkspaceMode: (rawMode) =>
		set((s) => {
			const mode = normalizeLegacyWorkspaceMode(rawMode)
			const savedMap = {
				...s.dockLayoutsByWorkflow,
				[s.workspaceMode]: s.dockLayout
			}
			const restoredForTarget =
				savedMap[mode] ?? createDockPreset(getDefaultDockPresetForWorkflow(mode))
			const targetPanel = mode === 'generate' ? 'ai' : mode === 'shoot' ? 'grading' : null
			const nextDock = targetPanel
				? activateDockPanel(restoredForTarget, targetPanel, { unhideColumn: false })
				: restoredForTarget
			const nextMap = { ...savedMap, [mode]: nextDock }
			saveWorkflowDockLayouts(nextMap)

			const nextTool = isToolAvailableInWorkflow(s.activeTool, mode) ? s.activeTool : 'select'
			return {
				workspaceMode: mode,
				inspectorTab: mode === 'generate' ? 'ai' : s.inspectorTab,
				dockLayoutsByWorkflow: nextMap,
				...syncDockDerived(nextDock),
				activeTool: nextTool,
				cropRect: nextTool === 'crop' ? s.cropRect : null,
				pickingWhiteBalance: false
			}
		}),

	setActiveTool: (rawTool) =>
		set((s) => {
			const tool = normalizeLegacyToolId(rawTool)
			const doc = getActiveDocument(s)
			const ratio = parseCropAspect(s.cropAspect)
			const nextCropRect =
				tool === 'crop'
					? (s.cropRect ??
						(ratio
							? fitCropRectToAspect(doc.width, doc.height, ratio)
							: { x: 0, y: 0, width: doc.width, height: doc.height }))
					: null
			const syncedShape =
				tool === 'marquee'
					? s.marqueeKind
					: tool === 'lasso'
						? s.lassoKind
						: tool === 'smart-select'
							? s.smartSelectKind
							: s.marqueeShape
			return {
				activeTool: tool,
				marqueeShape: syncedShape,
				cropRect: nextCropRect,
				...(tool !== 'direct-select' && tool !== 'pen' ? { selectedNodeIds: [] } : {})
			}
		}),

	setViewChannel: (ch) => set({ viewChannel: ch }),
	toggleInspectChannel: (ch, layerId) =>
		set((s) => {
			const doc = s.documents.find((d) => d.id === s.activeDocId)
			if (layerId && doc && doc.selectedLayerId !== layerId) {
				const nextDocs = updateActiveDoc(s, (d) => ({ ...d, selectedLayerId: layerId }))
				return { ...nextDocs, viewChannel: ch }
			}
			return { viewChannel: s.viewChannel === ch ? 'composite' : ch }
		}),
	setInspectSoloSelected: (inspectSoloSelected) => set({ inspectSoloSelected }),
	setDepthColormap: (depthColormap) => set({ depthColormap }),
	setNormalDiagOverlay: (normalDiagOverlay) => set({ normalDiagOverlay }),
	setInspectOverlayOpacity: (opacity) =>
		set({ inspectOverlayOpacity: Math.min(1, Math.max(0.1, opacity)) }),
	setWipeEnabled: (enabled) => set({ wipeEnabled: enabled }),
	setWipeX: (x) => set({ wipeX: Math.min(0.98, Math.max(0.02, x)) }),
	setWipeMode: (mode) => set({ wipeMode: mode }),
	setAiAction: (aiAction) => set({ aiAction }),
	setAiInputSource: (aiInputSource) => set({ aiInputSource }),
	setInspectorTab: (tab) =>
		set((s) => ({
			inspectorTab: tab,
			...syncDockDerived(activateDockPanel(s.dockLayout, tab, { unhideColumn: true }))
		})),
	setActiveOpCard: (activeOpCard) => set({ activeOpCard }),
	setFocusedLayerModule: (focusedLayerModule) => set({ focusedLayerModule }),
	setLeftPanelOpen: (open) =>
		set((s) => ({
			...syncDockDerived(setDockColumnMode(s.dockLayout, 'left', open ? 'expanded' : 'hidden'))
		})),
	setRightPanelOpen: (open) =>
		set((s) => ({
			...syncDockDerived(setDockColumnMode(s.dockLayout, 'right', open ? 'expanded' : 'hidden'))
		})),
	moveDockTab: (panelId, target) =>
		set((s) => ({ ...syncDockDerived(moveDockTab(s.dockLayout, panelId, target)) })),
	activateDockPanel: (panelId, opts) =>
		set((s) => ({
			...syncDockDerived(activateDockPanel(s.dockLayout, panelId, opts)),
			...(panelId === 'ai' || panelId === 'layer' || panelId === 'relight' || panelId === 'refs'
				? { inspectorTab: panelId }
				: {})
		})),
	toggleDockPanel: (panelId) =>
		set((s) => ({ ...syncDockDerived(toggleDockPanel(s.dockLayout, panelId)) })),
	closeDockPanel: (panelId) =>
		set((s) => ({ ...syncDockDerived(removeDockPanel(s.dockLayout, panelId)) })),
	setDockColumnMode: (side, mode) =>
		set((s) => ({ ...syncDockDerived(setDockColumnMode(s.dockLayout, side, mode)) })),
	toggleDockIconFlyout: (side, panelId) =>
		set((s) => ({
			...syncDockDerived(toggleDockIconFlyout(s.dockLayout, side, panelId), false)
		})),
	setDockColumnWidth: (side, width) =>
		set((s) => ({ ...syncDockDerived(setDockColumnWidth(s.dockLayout, side, width)) })),
	setDockGroupActiveTab: (side, groupId, panelId) =>
		set((s) => ({
			...syncDockDerived(setDockGroupActiveTab(s.dockLayout, side, groupId, panelId)),
			...(panelId === 'ai' || panelId === 'layer' || panelId === 'relight' || panelId === 'refs'
				? { inspectorTab: panelId }
				: {})
		})),
	setDockGroupCollapsed: (side, groupId, collapsed) =>
		set((s) => ({
			...syncDockDerived(setDockGroupCollapsed(s.dockLayout, side, groupId, collapsed))
		})),
	resizeDockGroupSplit: (side, upperIndex, upperWeight, lowerWeight) =>
		set((s) => ({
			...syncDockDerived(
				resizeDockGroupSplit(s.dockLayout, side, upperIndex, upperWeight, lowerWeight)
			)
		})),
	updateFloatingDock: (floatingId, patch) =>
		set((s) => ({
			...syncDockDerived(updateFloatingDock(s.dockLayout, floatingId, patch)),
			...(patch.activeTab &&
			(patch.activeTab === 'ai' ||
				patch.activeTab === 'layer' ||
				patch.activeTab === 'relight' ||
				patch.activeTab === 'refs')
				? { inspectorTab: patch.activeTab }
				: {})
		})),
	bringFloatingDockToFront: (floatingId) =>
		set((s) => ({
			...syncDockDerived(bringFloatingDockToFront(s.dockLayout, floatingId), false)
		})),
	closeFloatingDock: (floatingId) =>
		set((s) => ({ ...syncDockDerived(closeFloatingDock(s.dockLayout, floatingId)) })),
	applyDockWorkspacePreset: (preset) =>
		set(() => ({
			...syncDockDerived(createDockPreset(preset))
		})),
	resetDockLayout: () => {
		void closeAllDetachedStudioWindows()
		saveDetachedPanelPrefs([])
		set((s) => ({
			...syncDockDerived(createDockPreset('essentials')),
			viewportLayout: arrangeDocumentsLayout(
				s.viewportLayout,
				'consolidate',
				s.documents.map((d) => d.id),
				s.activeDocId
			)
		}))
	},
	toggleZenMode: () =>
		set((s) => {
			const next: DockLayoutState = { ...s.dockLayout, zenMode: !s.dockLayout.zenMode }
			return { ...syncDockDerived(next, false) }
		}),
	toggleSideDocks: () =>
		set((s) => {
			const next: DockLayoutState = {
				...s.dockLayout,
				zenMode: false,
				docksHidden: !s.dockLayout.docksHidden
			}
			return { ...syncDockDerived(next) }
		}),
	setTimelineVisible: (visible) =>
		set((s) => {
			const next: DockLayoutState = { ...s.dockLayout, timelineVisible: visible }
			return { ...syncDockDerived(next) }
		}),
	focusViewportPane: (paneId, viewId) =>
		set((s) => {
			const res = focusPaneOrView(s.viewportLayout, paneId, viewId)
			const nextDocId = res.activeDocId
			if (nextDocId && nextDocId !== s.activeDocId) {
				const target = s.documents.find((d) => d.id === nextDocId)
				return {
					viewportLayout: res.layout,
					activeDocId: nextDocId,
					selectedLayerIds: target?.selectedLayerId ? [target.selectedLayerId] : [],
					selectedLightId: target?.relight.lights[0]?.id ?? null,
					cropRect: null
				}
			}
			return { viewportLayout: res.layout }
		}),
	setDocViewChannelOverride: (viewId, channel) =>
		set((s) => ({
			viewportLayout: setDocViewChannelOverrideLayout(s.viewportLayout, viewId, channel)
		})),
	moveDocViewTab: (viewId, target) =>
		set((s) => {
			const loc = findViewLocation(s.viewportLayout, viewId)
			const movedDocId = loc && loc.where !== 'detached' ? loc.tab.docId : s.activeDocId
			const nextLayout = moveDocViewTabLayout(s.viewportLayout, viewId, target)
			const docTarget = s.documents.find((d) => d.id === movedDocId)
			return {
				viewportLayout: nextLayout,
				activeDocId: movedDocId,
				...(docTarget && movedDocId !== s.activeDocId
					? {
							selectedLayerIds: docTarget.selectedLayerId ? [docTarget.selectedLayerId] : [],
							selectedLightId: docTarget.relight.lights[0]?.id ?? null
						}
					: {})
			}
		}),
	closeDocView: (viewId) => {
		const st = get()
		const loc = findViewLocation(st.viewportLayout, viewId)
		if (!loc) return
		const docId = loc.where === 'detached' ? loc.record.docId : loc.tab.docId
		if (!docId) return
		const totalViews = getDocViewCount(st.viewportLayout, docId)
		if (totalViews > 1) {
			// Duplicate mirror view — close only this view without closing the underlying document
			set((s) => ({ viewportLayout: closeDocViewLayout(s.viewportLayout, viewId) }))
			return
		}
		st.closeDocument(docId)
	},
	openDuplicateDocView: (docId, placement = 'split-right') =>
		set((s) => {
			if (!s.documents.some((d) => d.id === docId)) return {}
			const res = openDuplicateDocViewLayout(s.viewportLayout, docId, placement)
			return {
				viewportLayout: res.layout,
				activeDocId: docId,
				toast: { id: Date.now(), message: 'Opened live mirror view', tone: 'info' }
			}
		}),
	arrangeDocuments: (preset) =>
		set((s) => ({
			viewportLayout: arrangeDocumentsLayout(
				s.viewportLayout,
				preset,
				s.documents.map((d) => d.id),
				s.activeDocId
			)
		})),
	resizeViewportSplit: (splitId, ratio) =>
		set((s) => ({ viewportLayout: resizeSplitRatio(s.viewportLayout, splitId, ratio) })),
	updateFloatingDocWindow: (floatingId, patch) =>
		set((s) => ({
			viewportLayout: updateFloatingDocWindowLayout(s.viewportLayout, floatingId, patch)
		})),
	bringFloatingDocToFront: (floatingId) =>
		set((s) => ({
			viewportLayout: bringFloatingDocToFrontLayout(s.viewportLayout, floatingId)
		})),
	popOutDocView: async (viewId, bounds) => {
		const st = get()
		const loc = findViewLocation(st.viewportLayout, viewId)
		if (!loc || loc.where === 'detached') return
		const doc = st.documents.find((d) => d.id === loc.tab.docId)
		if (!doc) return
		const safeId = viewId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) || `v${Date.now()}`
		const label = `imagelab-view-${safeId}`
		const width = Math.max(480, Math.round(bounds?.width ?? 920))
		const height = Math.max(360, Math.round(bounds?.height ?? 680))
		const urlPath = buildDetachedWindowUrl({
			kind: 'view',
			label,
			docId: doc.id,
			viewId,
			colorScheme: st.settings.colorScheme
		})
		const ok = await openDetachedStudioWindow({
			label,
			urlPath,
			title: `${doc.name} — ImageLab`,
			x: bounds?.x,
			y: bounds?.y,
			width,
			height,
			preferSide: bounds?.preferSide,
			autoMaximize: bounds?.autoMaximize ?? true
		})
		if (!ok) {
			st.showToast('Pop-out window was blocked by browser popup settings', 'error')
			return
		}
		set((s) => {
			const res = detachViewToOsWindow(s.viewportLayout, viewId, {
				label,
				x: bounds?.x,
				y: bounds?.y,
				width,
				height
			})
			return { viewportLayout: res.layout }
		})
	},
	popOutPanelGroup: async (panels, activePanel, bounds) => {
		const st = get()
		if (panels.length === 0) return
		const safeId = `${activePanel}-${Date.now().toString(36).slice(-5)}`
		const label = `imagelab-panel-${safeId}`
		const width = Math.max(280, Math.round(bounds?.width ?? 320))
		const height = Math.max(320, Math.round(bounds?.height ?? 560))
		const urlPath = buildDetachedWindowUrl({
			kind: 'panel',
			label,
			panels,
			activePanel,
			colorScheme: st.settings.colorScheme
		})
		const ok = await openDetachedStudioWindow({
			label,
			urlPath,
			title: `ImageLab — ${activePanel.toUpperCase()}`,
			x: bounds?.x,
			y: bounds?.y,
			width,
			height,
			preferSide: bounds?.preferSide,
			autoMaximize: bounds?.autoMaximize ?? false
		})
		if (!ok) {
			st.showToast('Pop-out window was blocked by browser popup settings', 'error')
			return
		}
		set((s) => {
			let nextDock = s.dockLayout
			for (const p of panels) nextDock = removeDockPanel(nextDock, p)
			const nextViewport = upsertDetachedWindow(s.viewportLayout, {
				label,
				kind: 'panel',
				panels: [...panels],
				activePanel,
				x: bounds?.x,
				y: bounds?.y,
				width,
				height
			})
			saveDetachedPanelPrefs(nextViewport.detached)
			return {
				...syncDockDerived(nextDock),
				viewportLayout: nextViewport
			}
		})
	},
	reDockDetachedWindow: async (label, kind, opts) => {
		await closeDetachedStudioWindow(label)
		set((s) => {
			if (kind === 'view') {
				const nextVp = reDockDetachedView(s.viewportLayout, label, true)
				return { viewportLayout: nextVp }
			}
			const existing = s.viewportLayout.detached.find((d) => d.label === label)
			const panels = opts?.panels ?? existing?.panels ?? []
			let nextDock = s.dockLayout
			for (const p of panels) {
				nextDock = activateDockPanel(nextDock, p, { unhideColumn: true })
			}
			const nextVp = removeDetachedWindow(s.viewportLayout, label)
			saveDetachedPanelPrefs(nextVp.detached)
			return {
				...syncDockDerived(nextDock),
				viewportLayout: nextVp
			}
		})
	},
	handleDetachedWindowClosed: (label, kind, bounds) =>
		set((s) => {
			if (kind === 'view') {
				return { viewportLayout: reDockDetachedView(s.viewportLayout, label, false) }
			}
			// Panel window closed via OS X — remove from active detached list (and update saved prefs)
			const nextVp = removeDetachedWindow(s.viewportLayout, label)
			if (bounds) {
				saveDetachedPanelPrefs(nextVp.detached)
			}
			return { viewportLayout: nextVp }
		}),
	bringAllDetachedWindowsHome: async () => {
		await closeAllDetachedStudioWindows()
		set((s) => {
			let nextVp = s.viewportLayout
			let nextDock = s.dockLayout
			for (const rec of s.viewportLayout.detached) {
				if (rec.kind === 'view') {
					nextVp = reDockDetachedView(nextVp, rec.label, false)
				} else if (rec.panels) {
					for (const p of rec.panels) {
						nextDock = activateDockPanel(nextDock, p, { unhideColumn: true })
					}
					nextVp = removeDetachedWindow(nextVp, rec.label)
				}
			}
			saveDetachedPanelPrefs([])
			return {
				...syncDockDerived(nextDock),
				viewportLayout: nextVp
			}
		})
	},
	recordRecentColor: (hex) =>
		set((s) => {
			const norm = parseFlexibleHex(hex)
			if (!norm) return {}
			const filtered = s.recentColors.filter((c) => c.toLowerCase() !== norm)
			return { recentColors: [norm, ...filtered].slice(0, 12) }
		}),
	setSettingsOpen: (open) => set({ settingsOpen: open }),
	setExportOpen: (open) => set({ exportOpen: open }),
	setCropDialogOpen: (open) => set({ cropDialogOpen: open }),
	setScopesOpen: (open) =>
		set((s) => ({
			...syncDockDerived(
				open
					? activateDockPanel(s.dockLayout, 'scopes', { unhideColumn: true })
					: removeDockPanel(s.dockLayout, 'scopes')
			)
		})),
	setNewDocOpen: (open) => set({ newDocOpen: open }),
	setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
	setAboutOpen: (open) => set({ aboutOpen: open }),
	showToast: (message, tone = 'info') =>
		set({ toast: { id: Date.now(), message, tone }, statusMessage: message }),
	clearToast: () => set({ toast: null }),
	setSelectedLightId: (id) => set({ selectedLightId: id }),
	setPickingFocus: (v) => set({ pickingFocus: v, segPickAction: v ? null : get().segPickAction }),
	setSegPickAction: (mode) =>
		set({ segPickAction: mode, pickingFocus: mode ? false : get().pickingFocus }),
	setBrush: (patch) =>
		set((s) => ({
			brushSize:
				patch.size !== undefined
					? Math.max(1, Math.min(4000, Math.round(patch.size)))
					: s.brushSize,
			brushHardness:
				patch.hardness !== undefined
					? Math.max(0, Math.min(1, Number(patch.hardness.toFixed(2))))
					: s.brushHardness,
			brushOpacity:
				patch.opacity !== undefined
					? Math.max(0.01, Math.min(1, Number(patch.opacity.toFixed(2))))
					: s.brushOpacity,
			brushFlow:
				patch.flow !== undefined
					? Math.max(0.05, Math.min(1, Number(patch.flow.toFixed(2))))
					: s.brushFlow,
			brushSmoothing:
				patch.smoothing !== undefined
					? Math.max(0, Math.min(0.9, Number(patch.smoothing.toFixed(2))))
					: s.brushSmoothing,
			brushSpacing:
				patch.spacing !== undefined
					? Math.max(0.05, Math.min(1.5, Number(patch.spacing.toFixed(2))))
					: s.brushSpacing,
			brushColor: patch.color ?? s.brushColor,
			brushSecondaryColor: patch.secondaryColor ?? s.brushSecondaryColor,
			maskBrushColor: patch.maskColor ? colorHexToMaskGray(patch.maskColor) : s.maskBrushColor,
			maskBrushSecondaryColor: patch.maskSecondaryColor
				? colorHexToMaskGray(patch.maskSecondaryColor)
				: s.maskBrushSecondaryColor,
			brushPreset: patch.preset ?? s.brushPreset,
			symmetryMode: patch.symmetry ?? s.symmetryMode,
			doodleColor: patch.doodleColor ?? s.doodleColor
		})),
	swapBrushColors: () =>
		set((s) => {
			const doc = getActiveDocument(s)
			const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
			if (s.layerEditTarget === 'mask' && sel?.maskDataUrl) {
				return {
					maskBrushColor: s.maskBrushSecondaryColor,
					maskBrushSecondaryColor: s.maskBrushColor
				}
			}
			return {
				brushColor: s.brushSecondaryColor,
				brushSecondaryColor: s.brushColor
			}
		}),
	resetBrushColors: () =>
		set((s) => {
			const doc = getActiveDocument(s)
			const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
			if (s.layerEditTarget === 'mask' && sel?.maskDataUrl) {
				return {
					maskBrushColor: '#ffffff',
					maskBrushSecondaryColor: '#000000'
				}
			}
			return {
				brushColor: '#c4681e',
				brushSecondaryColor: '#f9f6f1'
			}
		}),
	resetMaskBrushColors: () =>
		set({
			maskBrushColor: '#ffffff',
			maskBrushSecondaryColor: '#000000'
		}),
	setBrushTargetMode: (brushTargetMode) =>
		set((s) => ({
			brushTargetMode,
			...(brushTargetMode === 'ai-mask'
				? { aiAction: 'edit' as AiActionKind }
				: { aiAction: s.aiAction })
		})),
	setEraserMode: (eraserMode) => set({ eraserMode }),
	setPenMode: (penMode) => set({ penMode }),
	setPenOutputMode: (penOutputMode) => set({ penOutputMode }),
	setMarqueeKind: (marqueeKind) =>
		set((s) => ({
			marqueeKind,
			marqueeShape: marqueeKind,
			activeSelection:
				s.activeSelection &&
				(s.activeSelection.shape === 'rect' || s.activeSelection.shape === 'ellipse')
					? { ...s.activeSelection, shape: marqueeKind }
					: s.activeSelection
		})),
	setLassoKind: (lassoKind) => set({ lassoKind, marqueeShape: lassoKind }),
	setSmartSelectKind: (smartSelectKind) =>
		set((s) => ({
			smartSelectKind,
			marqueeShape: smartSelectKind,
			smartObjectPins: smartSelectKind === 'smart-object' ? s.smartObjectPins : []
		})),
	setMagneticSnapRadius: (r) =>
		set({ magneticSnapRadius: Math.max(4, Math.min(32, Math.round(r))) }),
	setSelectedNodeIds: (selectedNodeIds) => set({ selectedNodeIds }),
	setLayerEditTarget: (target, layerId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const id = layerId ?? doc.selectedLayerId
			const layer = id ? doc.layers.find((l) => l.id === id) : null
			const resolvedTarget = target === 'mask' && layer?.maskDataUrl ? 'mask' : 'content'
			return {
				...(layerId && layerId !== doc.selectedLayerId
					? {
							...updateActiveDoc(s, (d) => ({ ...d, selectedLayerId: layerId })),
							selectedLayerIds: [layerId]
						}
					: {}),
				layerEditTarget: resolvedTarget,
				...(resolvedTarget === 'mask' ? { focusedLayerModule: 'mask' as const } : {})
			}
		}),
	setMaskRubylithOverlay: (maskRubylithOverlay) => set({ maskRubylithOverlay }),
	toggleMaskRubylithOverlay: () =>
		set((s) => {
			const doc = getActiveDocument(s)
			const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
			if (!sel?.maskDataUrl) {
				return {
					maskRubylithOverlay: false,
					toast: { id: Date.now(), message: 'Selected layer has no mask', tone: 'info' }
				}
			}
			const next = !s.maskRubylithOverlay
			return {
				maskRubylithOverlay: next,
				...(next && s.viewChannel === 'mask' ? { viewChannel: 'composite' as const } : {})
			}
		}),
	setActiveSelection: (activeSelection) =>
		set((s) => ({
			activeSelection,
			smartObjectPins: activeSelection ? s.smartObjectPins : []
		})),
	commitCanvasSelection: async (incoming, overrideOp) => {
		const st = get()
		const doc = getActiveDocument(st)
		const op = overrideOp ?? st.selectionBooleanOp
		const next = await combineCanvasSelections(
			st.activeSelection,
			incoming,
			op,
			doc.width,
			doc.height
		)
		set({
			activeSelection: next,
			...(next === null ? { smartObjectPins: [] } : {})
		})
	},
	setMarqueeShape: (marqueeShape) =>
		set((s) => ({
			marqueeShape,
			...(marqueeShape === 'rect' || marqueeShape === 'ellipse'
				? { marqueeKind: marqueeShape }
				: {}),
			...(marqueeShape === 'lasso' ||
			marqueeShape === 'poly-lasso' ||
			marqueeShape === 'magnetic-lasso'
				? { lassoKind: marqueeShape }
				: {}),
			...(marqueeShape === 'smart-object' ||
			marqueeShape === 'smart-brush' ||
			marqueeShape === 'smart-wand' ||
			marqueeShape === 'smart-range'
				? { smartSelectKind: marqueeShape }
				: {}),
			smartObjectPins: marqueeShape === 'smart-object' ? s.smartObjectPins : [],
			activeSelection:
				s.activeSelection &&
				(s.activeSelection.shape === 'rect' || s.activeSelection.shape === 'ellipse') &&
				(marqueeShape === 'rect' || marqueeShape === 'ellipse')
					? { ...s.activeSelection, shape: marqueeShape }
					: s.activeSelection
		})),
	setSelectionBooleanOp: (selectionBooleanOp) => set({ selectionBooleanOp }),
	setLassoSmoothing: (smoothing) =>
		set({ lassoSmoothing: Math.max(0, Math.min(1, Number(smoothing) || 0)) }),
	setSelectionFeather: (featherPx) =>
		set((s) => {
			const next = Math.max(0, Math.min(40, Math.round(Number(featherPx) || 0)))
			return {
				selectionFeather: next,
				activeSelection: s.activeSelection
					? { ...s.activeSelection, featherPx: next > 0 ? next : undefined }
					: null
			}
		}),
	setSelectionOverlayTint: (selectionOverlayTint) => set({ selectionOverlayTint }),
	setSmartSelectOptions: (patch) =>
		set((s) => ({
			smartTolerance:
				patch.tolerance !== undefined
					? Math.max(1, Math.min(100, Math.round(patch.tolerance)))
					: s.smartTolerance,
			smartContiguous: patch.contiguous ?? s.smartContiguous,
			smartSampleAllLayers: patch.sampleAllLayers ?? s.smartSampleAllLayers,
			smartBrushSize:
				patch.brushSize !== undefined
					? Math.max(4, Math.min(1200, Math.round(patch.brushSize)))
					: s.smartBrushSize,
			smartRangeKind: patch.rangeKind ?? s.smartRangeKind,
			smartRangeMin:
				patch.rangeMin !== undefined ? Math.max(0, Math.min(1, patch.rangeMin)) : s.smartRangeMin,
			smartRangeMax:
				patch.rangeMax !== undefined ? Math.max(0, Math.min(1, patch.rangeMax)) : s.smartRangeMax,
			smartRangeSoftness:
				patch.rangeSoftness !== undefined
					? Math.max(0.01, Math.min(0.4, patch.rangeSoftness))
					: s.smartRangeSoftness
		})),
	setSmartObjectPins: (smartObjectPins) => set({ smartObjectPins }),
	setSmartSelectBusy: (smartSelectBusy) => set({ smartSelectBusy }),
	invertActiveSelection: async () => {
		const st = get()
		if (!st.activeSelection) return
		const doc = getActiveDocument(st)
		const inverted = await invertCanvasSelection(st.activeSelection, doc.width, doc.height)
		set({
			activeSelection: inverted,
			smartObjectPins: [],
			toast: { id: Date.now(), message: 'Inverted selection', tone: 'info' }
		})
	},
	expandContractActiveSelection: async (deltaPx) => {
		const st = get()
		if (!st.activeSelection) return
		const doc = getActiveDocument(st)
		const next = await expandContractCanvasSelection(
			st.activeSelection,
			deltaPx,
			doc.width,
			doc.height
		)
		set({
			activeSelection: next,
			toast: {
				id: Date.now(),
				message:
					deltaPx > 0
						? `Expanded selection by +${Math.round(deltaPx)} px`
						: `Contracted selection by ${Math.round(deltaPx)} px`,
				tone: 'info'
			}
		})
	},
	refineActiveSelectionEdges: async (compositor, radius = 6, shiftPx = 0) => {
		const st = get()
		if (!st.activeSelection) return
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId) ?? null
		const refined = await runGuidedEdgeRefineSelection(doc, target, st.activeSelection, {
			radius,
			shiftPx,
			sampleAllLayers: st.smartSampleAllLayers,
			compositor
		})
		if (!refined) {
			st.showToast('No image pixels found to refine selection edges', 'info')
			return
		}
		set({
			activeSelection: refined,
			toast: { id: Date.now(), message: 'Refined selection edges (Guided Filter)', tone: 'success' }
		})
	},
	selectSubjectLocal: async (compositor) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId) ?? null
		if (!target && !st.smartSampleAllLayers) {
			st.showToast('Select a layer first (or enable Sample All Layers)', 'info')
			return
		}
		set({ smartSelectBusy: { label: 'Loading BiRefNet-Lite ($0 Local)…', progress: 0 } })
		const unsub = subscribeNeuralProgress((ev) => {
			if (ev.role === 'select-subject') {
				set({
					smartSelectBusy: {
						label:
							ev.stageLabel ??
							(ev.progress > 0 && ev.progress < 100
								? `Downloading BiRefNet-Lite (${Math.round(ev.progress)}%)…`
								: 'Selecting subject…'),
						progress: Math.round(ev.progress)
					}
				})
			}
		})
		try {
			const res = await runLocalSelectSubject(doc, target, {
				sampleAllLayers: st.smartSampleAllLayers,
				featherPx: st.selectionFeather,
				compositor
			})
			if (!res.selection) {
				st.showToast('No distinct foreground subject detected', 'info')
				return
			}
			await get().commitCanvasSelection(res.selection)
			set({
				toast: {
					id: Date.now(),
					message: `Selected subject locally ($0 · ${res.backend.toUpperCase()} BiRefNet-Lite)`,
					tone: 'success'
				}
			})
		} catch (err) {
			if (err instanceof NeuralCancelledError) {
				st.showToast('Select Subject cancelled', 'info')
				return
			}
			st.showToast(err instanceof Error ? err.message : 'Local Select Subject failed', 'error')
		} finally {
			unsub()
			set({ smartSelectBusy: null })
		}
	},
	selectBySemanticPrompt: async (prompt, compositor) => {
		const st = get()
		const q = prompt.trim()
		if (!q) return
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId) ?? null
		if (!target && !st.smartSampleAllLayers) {
			st.showToast('Select a layer first', 'info')
			return
		}
		set({ smartSelectBusy: { label: `AI Select: "${q}"…` } })
		try {
			const res = await runSemanticPromptSelection(doc, target, q, st.settings, {
				sampleAllLayers: st.smartSampleAllLayers,
				featherPx: st.selectionFeather,
				compositor
			})
			set((cur) => ({
				sessionSpendUsd: cur.sessionSpendUsd + res.costUsd,
				usageLedger: [
					{
						id: makeId('usage'),
						timestamp: new Date().toISOString(),
						provider: res.providerUsed,
						model: res.modelUsed,
						action: 'cutout' as const,
						resolution: '1K' as const,
						imageCount: 1,
						promptTokens: res.promptTokens,
						reasoningTokens: res.reasoningTokens,
						imageTokens: res.imageTokens,
						costUsd: res.costUsd,
						durationMs: res.durationMs
					},
					...cur.usageLedger
				].slice(0, 60)
			}))
			if (!res.selection) {
				st.showToast(`Could not isolate "${q}" in this image`, 'info')
				return
			}
			await get().commitCanvasSelection(res.selection)
			set({
				toast: {
					id: Date.now(),
					message: `AI Selected "${q}"`,
					tone: 'success'
				}
			})
		} catch (err) {
			st.showToast(err instanceof Error ? err.message : 'Semantic AI selection failed', 'error')
		} finally {
			set({ smartSelectBusy: null })
		}
	},
	applySmartRangeSelection: async (compositor, override) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId) ?? null
		const kind = override?.kind ?? st.smartRangeKind
		const minVal = override?.min ?? st.smartRangeMin
		const maxVal = override?.max ?? st.smartRangeMax
		const softness = override?.softness ?? st.smartRangeSoftness
		const res = await runSmartRangeSelection(doc, target, kind, {
			minVal,
			maxVal,
			softness,
			fuzziness: st.smartTolerance,
			seedArtX: override?.seedArtX,
			seedArtY: override?.seedArtY,
			sampleAllLayers: st.smartSampleAllLayers,
			featherPx: st.selectionFeather,
			compositor
		})
		if (res.notice) {
			st.showToast(res.notice, 'info')
			return
		}
		if (!res.selection) {
			st.showToast('No pixels matched the selected range', 'info')
			return
		}
		await get().commitCanvasSelection(res.selection, override?.booleanOp)
	},
	setCropRect: (cropRect) => set({ cropRect }),
	setCropAspect: (cropAspect) =>
		set((s) => {
			if (s.activeTool !== 'crop') return { cropAspect }
			const doc = getActiveDocument(s)
			const ratio = parseCropAspect(cropAspect)
			return {
				cropAspect,
				cropRect: ratio
					? fitCropRectToAspect(doc.width, doc.height, ratio)
					: { x: 0, y: 0, width: doc.width, height: doc.height }
			}
		}),
	applyActiveCrop: () => {
		const st = get()
		if (!st.cropRect) return
		st.cropDocumentCanvas(st.cropRect)
		const updated = getActiveDocument(get())
		set((cur) => ({
			cropRect: null,
			activeTool: 'select',
			fitRequestSeq: cur.fitRequestSeq + 1,
			toast: {
				id: Date.now(),
				message: `Cropped canvas to ${updated.width} × ${updated.height} px`,
				tone: 'success'
			},
			statusMessage: `Cropped canvas to ${updated.width} × ${updated.height} px`
		}))
	},
	cancelActiveCrop: () => set({ cropRect: null, activeTool: 'select' }),
	trimCropToVisible: () => {
		const st = get()
		const doc = getActiveDocument(st)
		const bounds = computeVisibleLayersBounds(doc.layers)
		if (!bounds) {
			st.showToast('No visible layers to trim to', 'info')
			return
		}
		set({ cropRect: bounds, cropAspect: 'free' })
	},
	applySelectionToMask: async (mode = 'opacity') => {
		const st = get()
		const sel = st.activeSelection
		if (!sel) return
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (!target) {
			st.showToast('Select a layer first', 'info')
			return
		}
		const maskDataUrl = await buildSelectionMaskDataUrlAsync(sel, target)
		if (!maskDataUrl) return
		set((cur) => ({
			...updateActiveDoc(cur, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) =>
							l.id === target.id
								? {
										...l,
										maskDataUrl,
										maskMode: mode,
										maskInverted: false,
										maskDisabled: false,
										maskDensity: 1
									}
								: l
						)
					},
					'Selection -> Mask',
					'mask'
				)
			),
			layerEditTarget: 'mask',
			focusedLayerModule: 'mask',
			maskBrushColor: '#000000',
			maskBrushSecondaryColor: '#ffffff',
			activeSelection: null,
			smartObjectPins: [],
			toast: { id: Date.now(), message: 'Selection converted to mask', tone: 'success' }
		}))
	},
	clearSelectedRegion: async () => {
		const st = get()
		const sel = st.activeSelection
		if (!sel) return
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (!target || target.locked) {
			st.showToast(target?.locked ? `"${target.name}" is locked` : 'Select a layer first', 'info')
			return
		}
		if (st.layerEditTarget === 'mask' && target.maskDataUrl) {
			const nextMaskUrl = await fillMaskSelectionDataUrl(target, sel, '#000000', 1)
			if (!nextMaskUrl) return
			set((cur) => ({
				...updateActiveDoc(cur, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) =>
								l.id === target.id ? { ...l, maskDataUrl: nextMaskUrl } : l
							)
						},
						'Hide Selection in Mask',
						'mask'
					)
				),
				toast: { id: Date.now(), message: 'Hidden selected region in layer mask', tone: 'info' }
			}))
			return
		}
		const wasNonRaster = target.kind !== 'raster'
		let working = target
		if (wasNonRaster) {
			const rendered = await rasterizeLayerToDataUrl(target)
			if (!rendered) return
			working = buildRasterizedLayerRecord(
				target,
				rendered.dataUrl,
				rendered.width,
				rendered.height
			)
		}
		if (!working.srcDataUrl) return
		const nextUrl = await clearLayerSelectionPixels(working, sel)
		if (!nextUrl) return
		const finalLayer: Layer = { ...working, srcDataUrl: nextUrl }
		set((cur) => ({
			...updateActiveDoc(cur, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) => (l.id === target.id ? finalLayer : l))
					},
					'Clear Selection',
					'layer'
				)
			),
			toast: {
				id: Date.now(),
				message: wasNonRaster
					? `Rasterized "${target.name}" & cleared selection · Ctrl+Z to undo`
					: 'Cleared selection',
				tone: 'info'
			}
		}))
	},
	fillSelectedRegion: async (hex) => {
		const st = get()
		const sel = st.activeSelection
		if (!sel) return
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (!target || target.locked) {
			st.showToast(target?.locked ? `"${target.name}" is locked` : 'Select a layer first', 'info')
			return
		}
		if (st.layerEditTarget === 'mask' && target.maskDataUrl) {
			const grayHex = colorHexToMaskGray(hex ?? st.maskBrushColor)
			const nextMaskUrl = await fillMaskSelectionDataUrl(target, sel, grayHex, st.brushOpacity)
			if (!nextMaskUrl) return
			set((cur) => ({
				...updateActiveDoc(cur, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) =>
								l.id === target.id ? { ...l, maskDataUrl: nextMaskUrl } : l
							)
						},
						'Fill Mask Selection',
						'mask'
					)
				),
				toast: {
					id: Date.now(),
					message: `Filled mask selection (${grayHex === '#ffffff' ? 'Reveal' : grayHex === '#000000' ? 'Hide' : grayHex})`,
					tone: 'success'
				}
			}))
			return
		}
		const wasNonRaster = target.kind !== 'raster'
		let working = target
		if (wasNonRaster) {
			const rendered = await rasterizeLayerToDataUrl(target)
			if (!rendered) return
			working = buildRasterizedLayerRecord(
				target,
				rendered.dataUrl,
				rendered.width,
				rendered.height
			)
		}
		const fillHex = hex ?? st.brushColor
		const nextUrl = await fillLayerSelectionPixels(working, sel, fillHex, st.brushOpacity)
		if (!nextUrl) return
		const finalLayer: Layer = { ...working, srcDataUrl: nextUrl }
		set((cur) => ({
			...updateActiveDoc(cur, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) => (l.id === target.id ? finalLayer : l))
					},
					'Fill Selection',
					'layer'
				)
			),
			toast: {
				id: Date.now(),
				message: wasNonRaster
					? `Rasterized "${target.name}" & filled (${fillHex}) · Ctrl+Z to undo`
					: `Filled selection (${fillHex})`,
				tone: 'success'
			}
		}))
	},
	duplicateSelectionToLayer: async () => {
		const st = get()
		const sel = st.activeSelection
		if (!sel) return
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (!target) {
			st.showToast('Select a layer first', 'info')
			return
		}
		let working = target
		if (target.kind !== 'raster') {
			const rendered = await rasterizeLayerToDataUrl(target)
			if (!rendered) return
			working = buildRasterizedLayerRecord(
				target,
				rendered.dataUrl,
				rendered.width,
				rendered.height
			)
		}
		if (!working.srcDataUrl) return
		const cutout = await extractLayerSelectionCutout(working, sel)
		if (!cutout) {
			st.showToast('Selection does not overlap layer pixels', 'info')
			return
		}
		const newId = makeId('layer')
		const newLayer: Layer = {
			...structuredClone(target),
			id: newId,
			name: nextDerivedLayerName(target.name, 'Cutout', doc.layers),
			srcDataUrl: cutout.dataUrl,
			x: cutout.x,
			y: cutout.y,
			width: cutout.width,
			height: cutout.height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			maskDataUrl: undefined,
			maskMode: undefined,
			maskInverted: false,
			maskFeather: 0
		}
		set((cur) => ({
			...updateActiveDoc(cur, (d) =>
				pushDocHistory(
					{
						...d,
						layers: [...d.layers, newLayer],
						selectedLayerId: newId
					},
					'Layer via Copy',
					'layer'
				)
			),
			selectedLayerIds: [newId],
			activeSelection: null,
			toast: { id: Date.now(), message: 'Created layer from selection', tone: 'success' }
		}))
	},
	setShapeOptions: (patch) =>
		set((s) => ({
			shapeKind: patch.kind ?? s.shapeKind,
			shapeDrawMode: patch.drawMode ?? s.shapeDrawMode,
			shapeFill: patch.fill ?? s.shapeFill,
			shapeFill2: patch.fill2 ?? s.shapeFill2,
			shapeUseGradient: patch.useGradient ?? s.shapeUseGradient,
			shapePatternFill: patch.patternFill !== undefined ? patch.patternFill : s.shapePatternFill,
			shapeStroke: patch.stroke ?? s.shapeStroke,
			shapeStrokeWidth: patch.strokeWidth ?? s.shapeStrokeWidth
		})),
	setPatternDialogOpen: (open) => set({ patternDialogOpen: open }),
	setProceduralDialogOpen: (open) => set({ proceduralDialogOpen: open }),
	openConvertLayerDialog: (layerId, initialTarget) =>
		set({ convertDialogState: { layerId, initialTarget } }),
	closeConvertLayerDialog: () => set({ convertDialogState: null }),
	setCanvasWrapMode: (canvasWrapMode) =>
		set({
			canvasWrapMode,
			statusMessage:
				canvasWrapMode === 'off'
					? 'Seamless Wrap Off'
					: `Seamless Wrap: ${canvasWrapMode === 'brick-row' ? 'Half-Brick' : canvasWrapMode === 'brick-col' ? 'Half-Drop' : 'Grid'}`
		}),
	hydrateCustomPatterns: async () => {
		const list = await loadCustomPatterns()
		set({ customPatterns: list })
	},
	saveCustomPatternSwatch: async (swatch) => {
		await saveCustomPattern(swatch)
		set((cur) => ({
			customPatterns: [swatch, ...cur.customPatterns.filter((p) => p.id !== swatch.id)]
		}))
	},
	savePatternFromActiveLayer: async () => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (!target) {
			st.showToast('Select a layer first', 'info')
			return null
		}
		try {
			const swatch = await capturePatternFromLayer(target, doc.brandKit)
			await get().saveCustomPatternSwatch(swatch)
			st.showToast(`Saved "${swatch.name}" to Pattern Library`, 'success')
			return swatch
		} catch (err) {
			st.showToast(err instanceof Error ? err.message : 'Could not capture pattern', 'error')
			return null
		}
	},
	savePatternFromSelection: async () => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (!st.activeSelection || !target) {
			st.showToast('Create a selection on a layer first', 'info')
			return null
		}
		try {
			const swatch = await capturePatternFromSelection(doc, target, st.activeSelection)
			await get().saveCustomPatternSwatch(swatch)
			st.showToast(`Saved "${swatch.name}" to Pattern Library`, 'success')
			return swatch
		} catch (err) {
			st.showToast(
				err instanceof Error ? err.message : 'Could not capture selection pattern',
				'error'
			)
			return null
		}
	},
	savePatternFromCanvas: async (compositor) => {
		const st = get()
		const doc = getActiveDocument(st)
		try {
			const swatch = await capturePatternFromCanvas(doc, compositor)
			await get().saveCustomPatternSwatch(swatch)
			st.showToast(`Saved "${swatch.name}" to Pattern Library`, 'success')
			return swatch
		} catch (err) {
			st.showToast(err instanceof Error ? err.message : 'Could not capture canvas tile', 'error')
			return null
		}
	},
	removeCustomPattern: async (id) => {
		await deleteCustomPattern(id)
		set((cur) => ({
			customPatterns: cur.customPatterns.filter((p) => p.id !== id)
		}))
	},
	addProceduralLayer: (spec, opts) => {
		const id = makeId('layer')
		set((s) => {
			const doc = getActiveDocument(s)
			const gen = getProceduralGenerator(spec.generatorId)
			const w = Math.max(
				64,
				Math.round(opts?.width ?? Math.min(doc.width, Math.round(doc.width * 0.65)))
			)
			const h = Math.max(
				64,
				Math.round(
					opts?.height ??
						Math.round(w * (gen.defaultSize.height / Math.max(1, gen.defaultSize.width)))
				)
			)
			const clampedH = Math.min(doc.height, h)
			const svgMarkup = renderProceduralSvgMarkup(spec, w, clampedH, doc.brandKit)
			const layer: Layer = {
				id,
				name: opts?.name?.trim() || nextNumberedLayerName(doc.layers, gen.shortName),
				kind: 'svg',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				x: Math.round(opts?.x ?? (doc.width - w) * 0.5),
				y: Math.round(opts?.y ?? (doc.height - clampedH) * 0.5),
				width: w,
				height: clampedH,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: 0.35,
				srcDataUrl: proceduralSvgToDataUrl(svgMarkup),
				svgMarkup,
				proceduralSpec: structuredClone(spec),
				enabledModules: ['procedural'],
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {}
			}
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, layers: [...d.layers, layer], selectedLayerId: id },
						`Add Procedural ${gen.shortName}`,
						'layer'
					)
				),
				selectedLayerIds: [id],
				activeTool: 'select',
				inspectorTab: 'layer',
				focusedLayerModule: 'procedural',
				activeOpCard: 'procedural',
				layerEditTarget: 'content'
			}
		})
		return id
	},
	updateProceduralLayerSpec: (layerId, patch, commit = false) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const existing = doc.layers.find((l) => l.id === layerId)
			if (!existing?.proceduralSpec) return s
			const cur = existing.proceduralSpec
			const nextSpec = {
				...cur,
				...patch,
				params: patch.params ? { ...cur.params, ...patch.params } : cur.params,
				polish: patch.polish ? { ...cur.polish, ...patch.polish } : cur.polish
			}
			const svgMarkup = renderProceduralSvgMarkup(
				nextSpec,
				existing.width,
				existing.height,
				doc.brandKit
			)
			return updateActiveDoc(s, (d) => {
				const nextDoc = {
					...d,
					layers: d.layers.map((l) =>
						l.id === layerId
							? {
									...l,
									proceduralSpec: nextSpec,
									svgMarkup,
									srcDataUrl: proceduralSvgToDataUrl(svgMarkup)
								}
							: l
					),
					modifiedAt: Date.now()
				}
				return commit ? pushDocHistory(nextDoc, 'Edit Procedural Vector', 'layer') : nextDoc
			})
		}),
	addProceduralSetLayers: (spec, count, cohesion) => {
		set((s) => {
			const doc = getActiveDocument(s)
			const gen = getProceduralGenerator(spec.generatorId)
			const cols = Math.ceil(Math.sqrt(count))
			const rows = Math.ceil(count / cols)
			const cellW = Math.max(96, Math.round((doc.width * 0.84) / cols))
			const cellH = Math.max(96, Math.round((doc.height * 0.84) / rows))
			const itemSize = Math.max(72, Math.min(cellW, cellH) - 16)
			const items = generateProceduralCohesiveSet(
				spec,
				count,
				cohesion,
				itemSize,
				itemSize,
				doc.brandKit
			)
			const groupId = makeId('grp')
			const newGroup = {
				id: groupId,
				name: nextNumberedLayerName(doc.groups ?? [], `${gen.shortName} Set`),
				visible: true,
				locked: false,
				opacity: 1,
				collapsed: false
			}
			const startX = (doc.width - cols * cellW) * 0.5
			const startY = (doc.height - rows * cellH) * 0.5
			const created: Layer[] = items.map((it, idx) => {
				const c = idx % cols
				const r = Math.floor(idx / cols)
				return {
					id: makeId('layer'),
					name: it.label,
					kind: 'svg',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x: Math.round(startX + c * cellW + (cellW - itemSize) * 0.5),
					y: Math.round(startY + r * cellH + (cellH - itemSize) * 0.5),
					width: itemSize,
					height: itemSize,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.35,
					groupId,
					srcDataUrl: proceduralSvgToDataUrl(it.svgMarkup),
					svgMarkup: it.svgMarkup,
					proceduralSpec: it.spec,
					enabledModules: ['procedural'],
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
			})
			const lastId = created[created.length - 1]?.id ?? doc.selectedLayerId
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							groups: [...(d.groups ?? []), newGroup],
							layers: [...d.layers, ...created],
							selectedLayerId: lastId
						},
						`Add Procedural Set (${created.length})`,
						'layer'
					)
				),
				selectedLayerIds: created.map((l) => l.id),
				activeTool: 'select',
				toast: {
					id: Date.now(),
					message: `Inserted ${created.length} cohesive ${gen.shortName} layers`,
					tone: 'success'
				}
			}
		})
	},
	applyProceduralMaskToLayer: async (layerId, spec) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === layerId)
		if (!target) {
			st.showToast('Select a layer to mask first', 'info')
			return
		}
		try {
			const maskDataUrl = await renderProceduralMaskDataUrl(spec, target.width, target.height)
			set((cur) => ({
				...updateActiveDoc(cur, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) =>
								l.id === layerId
									? {
											...l,
											maskDataUrl,
											maskMode: 'opacity' as const,
											maskInverted: false,
											maskDisabled: false
										}
									: l
							)
						},
						'Apply Procedural Mask',
						'mask'
					)
				),
				layerEditTarget: 'mask',
				toast: {
					id: Date.now(),
					message: 'Applied procedural shape as layer mask',
					tone: 'success'
				}
			}))
		} catch (err) {
			st.showToast(
				err instanceof Error ? err.message : 'Failed to rasterize procedural mask',
				'error'
			)
		}
	},
	generateProceduralRelightMaps: async (layerId) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === layerId)
		if (!target) {
			st.showToast('Select a procedural or pattern layer first', 'info')
			return
		}
		try {
			let maps: { depthDataUrl: string; normalDataUrl: string }
			if (target.patternSpec?.proceduralSpec) {
				maps = await renderTiledProceduralHeightAndNormalMaps(
					target.patternSpec,
					target.width,
					target.height,
					{ brandKit: doc.brandKit }
				)
			} else if (target.proceduralSpec) {
				maps = await renderProceduralHeightAndNormalMaps(
					target.proceduralSpec,
					target.width,
					target.height,
					{ brandKit: doc.brandKit }
				)
			} else {
				st.showToast('Layer has no procedural height-map source', 'info')
				return
			}
			set((cur) => ({
				...updateActiveDoc(cur, (d) =>
					pushDocHistory(
						{
							...d,
							relight: { ...d.relight, enabled: true },
							layers: d.layers.map((l) =>
								l.id === layerId
									? {
											...l,
											perception: {
												...l.perception,
												normalDataUrl: maps.normalDataUrl,
												depthDataUrl: maps.depthDataUrl
											}
										}
									: l
							)
						},
						'Generate $0 Procedural 3D Maps',
						'relight'
					)
				),
				toast: {
					id: Date.now(),
					message:
						'Generated $0 pixel-aligned 3D Normals & Depth maps — drag lights in Relight 3D!',
					tone: 'success'
				}
			}))
		} catch (err) {
			st.showToast(
				err instanceof Error ? err.message : 'Failed to build $0 procedural 3D maps',
				'error'
			)
		}
	},
	addPatternLayer: (spec, name) => {
		const id = makeId('layer')
		set((s) => {
			const doc = getActiveDocument(s)
			const layer: Layer = {
				id,
				name: name?.trim() || nextNumberedLayerName(doc.layers, 'Pattern'),
				kind: 'raster',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				x: 0,
				y: 0,
				width: doc.width,
				height: doc.height,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: 0.7,
				patternSpec: structuredClone(spec),
				enabledModules: ['pattern'],
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {}
			}
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, layers: [...d.layers, layer], selectedLayerId: id },
						'Add Pattern Layer',
						'layer'
					)
				),
				selectedLayerIds: [id],
				activeTool: 'select',
				inspectorTab: 'layer',
				focusedLayerModule: 'pattern',
				activeOpCard: 'pattern',
				layerEditTarget: 'content'
			}
		})
		return id
	},
	updatePatternLayerSpec: (layerId, patch, commit = false) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const existing = doc.layers.find((l) => l.id === layerId)
			if (!existing?.patternSpec) return s
			const nextSpec = {
				...existing.patternSpec,
				...patch
			}
			return updateActiveDoc(s, (d) => {
				const nextDoc = {
					...d,
					layers: d.layers.map((l) => (l.id === layerId ? { ...l, patternSpec: nextSpec } : l)),
					modifiedAt: Date.now()
				}
				return commit ? pushDocHistory(nextDoc, 'Edit Pattern Layer', 'layer') : nextDoc
			})
		}),
	offsetActiveLayer50: async () => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (!target) {
			st.showToast('Select a layer to offset first', 'info')
			return
		}
		if (target.locked) {
			st.showToast(`"${target.name}" is locked`, 'info')
			return
		}
		try {
			let srcUrl = target.srcDataUrl
			if (!srcUrl) {
				const rendered = await rasterizeLayerToDataUrl(target)
				srcUrl = rendered?.dataUrl
			}
			if (!srcUrl) {
				st.showToast('Selected layer has no pixels to offset', 'info')
				return
			}
			const shifted = await offsetImageDataUrl50(srcUrl, false)
			set((cur) => ({
				...updateActiveDoc(cur, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) =>
								l.id === target.id
									? buildRasterizedLayerRecord(l, shifted.dataUrl, shifted.width, shifted.height)
									: l
							)
						},
						'Offset 50% Wrap',
						'layer'
					)
				),
				toast: {
					id: Date.now(),
					message: 'Shifted layer +50% X/Y — touch up center seams then run again to restore',
					tone: 'success'
				}
			}))
		} catch (err) {
			st.showToast(err instanceof Error ? err.message : 'Offset 50% failed', 'error')
		}
	},
	setHasDoodleOverlay: (has) => set({ hasDoodleOverlay: has }),
	clearDoodle: () =>
		set((s) => ({ hasDoodleOverlay: false, doodleClearSeq: s.doodleClearSeq + 1 })),
	setZoom: (zoom) => set({ zoom: Math.min(MAX_VIEWPORT_ZOOM, Math.max(MIN_VIEWPORT_ZOOM, zoom)) }),
	requestFitView: () => set((s) => ({ fitRequestSeq: s.fitRequestSeq + 1 })),
	setCompositorBackend: (b) => set({ compositorBackend: b }),
	setCursorPos: (x, y) => set({ cursorPos: { x, y } }),
	setEyedropperHex: (hex) =>
		set((s) => {
			const norm = hex ? parseFlexibleHex(hex) : null
			if (!norm) return { eyedropperHex: hex }
			const filtered = s.recentColors.filter((c) => c.toLowerCase() !== norm)
			return { eyedropperHex: hex, recentColors: [norm, ...filtered].slice(0, 12) }
		}),
	setStatusMessage: (msg) => set({ statusMessage: msg }),
	clearError: () => set({ lastError: null }),

	updateSettings: (patch) =>
		set((s) => {
			const next = { ...s.settings, ...patch }
			if (patch.colorScheme) applyColorSchemeMeta(patch.colorScheme)
			persistSettingsToStorage(next)
			return { settings: next }
		}),

	wipeApiKeys: () =>
		set((s) => {
			const next: ApiSettings = { ...s.settings, openRouterKey: '', geminiKey: '' }
			persistSettingsToStorage(next)
			return { settings: next, openRouterBudget: null }
		}),

	setOpenRouterBudget: (b) => set({ openRouterBudget: b }),

	undo: () =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				if (doc.historyIndex <= 0) return doc
				const nextIdx = doc.historyIndex - 1
				const snap = getHistoryStateAt(doc, nextIdx)
				return {
					...doc,
					...snap,
					historyIndex: nextIdx,
					modifiedAt: Date.now()
				}
			})
		),

	redo: () =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				if (doc.historyIndex >= doc.history.length - 1) return doc
				const nextIdx = doc.historyIndex + 1
				const snap = getHistoryStateAt(doc, nextIdx)
				return {
					...doc,
					...snap,
					historyIndex: nextIdx,
					modifiedAt: Date.now()
				}
			})
		),

	jumpToHistory: (index) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				if (index < 0 || index >= doc.history.length) return doc
				const snap = getHistoryStateAt(doc, index)
				return {
					...doc,
					...snap,
					historyIndex: index,
					modifiedAt: Date.now()
				}
			})
		),

	openHistoryFeature: (index) =>
		set((s) => {
			const curDoc = getActiveDocument(s)
			if (index < 0 || index >= curDoc.history.length) return {}
			const op = curDoc.history[index]
			const target = resolveHistoryOpFeature(op)
			const snap = getHistoryStateAt(curDoc, index)
			const nextDock = activateDockPanel(s.dockLayout, target.inspectorTab, { unhideColumn: true })
			return {
				...updateActiveDoc(s, (doc) => ({
					...doc,
					...snap,
					historyIndex: index,
					modifiedAt: Date.now()
				})),
				selectedLayerIds: snap.selectedLayerId ? [snap.selectedLayerId] : [],
				...syncDockDerived(nextDock),
				inspectorTab: target.inspectorTab,
				focusedLayerModule: target.moduleId ?? null,
				activeOpCard: target.opCard ?? null,
				...(target.aiAction ? { aiAction: target.aiAction } : {})
			}
		}),

	addReference: (slot) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				if (doc.references.length >= 14) return doc
				return {
					...doc,
					references: [...doc.references, { ...slot, id: makeId('ref') }],
					modifiedAt: Date.now()
				}
			})
		),

	removeReference: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				references: doc.references.filter((r) => r.id !== id),
				modifiedAt: Date.now()
			}))
		),

	toggleReference: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				references: doc.references.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
				modifiedAt: Date.now()
			}))
		),

	updateReferenceRole: (id, role) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				references: doc.references.map((r) => (r.id === id ? { ...r, role } : r)),
				modifiedAt: Date.now()
			}))
		),

	addSwatch: (name, hex) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				brandKit: {
					...doc.brandKit,
					swatches: [...doc.brandKit.swatches, { id: makeId('sw'), name, hex }]
				},
				modifiedAt: Date.now()
			}))
		),

	removeSwatch: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				brandKit: {
					...doc.brandKit,
					swatches: doc.brandKit.swatches.filter((sw) => sw.id !== id)
				},
				modifiedAt: Date.now()
			}))
		),

	addBrandFont: (font) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				brandKit: {
					...doc.brandKit,
					fonts: doc.brandKit.fonts.includes(font)
						? doc.brandKit.fonts
						: [...doc.brandKit.fonts, font]
				},
				modifiedAt: Date.now()
			}))
		),

	removeBrandFont: (font) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				brandKit: {
					...doc.brandKit,
					fonts: doc.brandKit.fonts.filter((f) => f !== font)
				},
				modifiedAt: Date.now()
			}))
		),

	setGenerateStageMode: (generateStageMode) =>
		set((s) => ({
			generateStageMode,
			...(generateStageMode === 'batch' && s.batchCount === 1 ? { batchCount: 4 } : {}),
			...(generateStageMode === 'pixel'
				? updateActiveDoc(s, (d) =>
						d.pixelArtMode
							? d
							: pushDocHistory(
									{ ...d, pixelArtMode: true, modifiedAt: Date.now() },
									'Pixel Art Mode',
									'layer'
								)
					)
				: {})
		})),

	setBatchOptions: (patch) =>
		set((s) => ({
			...(patch.count !== undefined ? { batchCount: patch.count } : {}),
			...(patch.sweepMode !== undefined ? { batchSweepMode: patch.sweepMode } : {}),
			...(patch.showRaw !== undefined ? { batchShowRaw: patch.showRaw } : {}),
			...(patch.pinnedModels !== undefined ? { pinnedShootoutModels: patch.pinnedModels } : {}),
			...(patch.count && patch.count > 1 && s.workspaceMode === 'generate'
				? { generateStageMode: 'batch' as const }
				: {})
		})),

	togglePinnedShootoutModel: (modelId) =>
		set((s) => {
			const exists = s.pinnedShootoutModels.includes(modelId)
			if (exists) {
				const remaining = s.pinnedShootoutModels.filter((m) => m !== modelId)
				return { pinnedShootoutModels: remaining.length > 0 ? remaining : [modelId] }
			}
			return { pinnedShootoutModels: [...s.pinnedShootoutModels, modelId].slice(-6) }
		}),

	setPixelParamsDraft: (patch) =>
		set((s) => ({
			pixelParamsDraft: { ...s.pixelParamsDraft, ...patch }
		})),

	setPixelPencilOptions: (patch) =>
		set(() => ({
			...(patch.size !== undefined ? { pixelPencilSize: patch.size } : {}),
			...(patch.pixelPerfect !== undefined ? { pixelPerfectMode: patch.pixelPerfect } : {}),
			...(patch.mirrorX !== undefined ? { pixelMirrorX: patch.mirrorX } : {}),
			...(patch.gridVisible !== undefined ? { pixelGridVisible: patch.gridVisible } : {})
		})),

	setDocumentDomainProfile: (profileId) =>
		set((s) => {
			const def = DOMAIN_PROFILES[profileId] ?? DOMAIN_PROFILES.freeform
			return {
				pixelParamsDraft: { ...def.defaultPixelParams },
				...(def.usesPixelPipeline && s.generateStageMode === 'canvas'
					? { generateStageMode: 'pixel' as const }
					: {}),
				...updateActiveDoc(s, (doc) => {
					const nextBible =
						doc.styleBible ??
						(def.defaultStyleBible ? structuredClone(def.defaultStyleBible) : undefined)
					const nextDoc = {
						...doc,
						domainProfile: profileId,
						pixelArtMode: def.nearestNeighborCanvas,
						...(nextBible ? { styleBible: nextBible } : {}),
						modifiedAt: Date.now()
					}
					return pushDocHistory(nextDoc, `Domain: ${def.shortLabel}`, 'layer')
				})
			}
		}),

	setDocumentPixelArtMode: (enabled) =>
		set((s) =>
			updateActiveDoc(s, (doc) =>
				pushDocHistory(
					{ ...doc, pixelArtMode: enabled, modifiedAt: Date.now() },
					enabled ? 'Pixel Art Mode ON' : 'Pixel Art Mode OFF',
					'layer'
				)
			)
		),

	updateDocumentStyleBible: (patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const base =
					doc.styleBible ??
					structuredClone(
						DOMAIN_PROFILES[doc.domainProfile ?? 'pixel-16-cozy'].defaultStyleBible ??
							DOMAIN_PROFILES['pixel-16-cozy'].defaultStyleBible!
					)
				const merged = { ...base, ...patch }
				merged.flatPalette = merged.paletteRamps.flatMap((r) => r.colors)
				const nextDoc = {
					...doc,
					styleBible: merged,
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Edit Style Bible', 'layer') : nextDoc
			})
		),

	expandDocumentStyleBibleRamps: () =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const base =
					doc.styleBible ?? structuredClone(DOMAIN_PROFILES['pixel-16-cozy'].defaultStyleBible!)
				const expandedRamps = base.paletteRamps.map((ramp) => ({
					...ramp,
					colors: expandRampTo5HueShifted(ramp.colors)
				}))
				const nextBible = {
					...base,
					paletteRamps: expandedRamps,
					flatPalette: expandedRamps.flatMap((r) => r.colors)
				}
				return pushDocHistory(
					{ ...doc, styleBible: nextBible, modifiedAt: Date.now() },
					'Expand 5-Tone OKLab Ramps',
					'layer'
				)
			})
		),

	setShootStageMode: (shootStageMode) => set({ shootStageMode }),
	setShootCompareItemId: (shootCompareItemId) => set({ shootCompareItemId }),
	setShowClippingZebras: (showClippingZebras) => set({ showClippingZebras }),
	setPickingWhiteBalance: (pickingWhiteBalance) => set({ pickingWhiteBalance }),

	applyNeutralWhiteBalanceSample: (layerId, hex) =>
		set((s) => {
			const clean = parseFlexibleHex(hex)
			if (!clean) return { pickingWhiteBalance: false }
			const r = parseInt(clean.slice(1, 3), 16) / 255
			const g = parseInt(clean.slice(3, 5), 16) / 255
			const b = parseInt(clean.slice(5, 7), 16) / 255
			// Neutralize chromaticity delta relative to neutral gray (R == G == B)
			const dTemp = Math.max(-1, Math.min(1, Number(((b - r) * 1.65).toFixed(3))))
			const dTint = Math.max(-1, Math.min(1, Number((((r + b) * 0.5 - g) * 1.85).toFixed(3))))
			return {
				pickingWhiteBalance: false,
				...updateActiveDoc(s, (doc) => {
					const target = doc.layers.find((l) => l.id === layerId)
					if (!target) return doc
					const nextTemp = Math.max(
						-1,
						Math.min(1, Number((target.adjustments.temperature + dTemp).toFixed(3)))
					)
					const nextTint = Math.max(
						-1,
						Math.min(1, Number((target.adjustments.tint + dTint).toFixed(3)))
					)
					const nextDoc = {
						...doc,
						layers: doc.layers.map((l) =>
							l.id === layerId
								? {
										...l,
										adjustments: { ...l.adjustments, temperature: nextTemp, tint: nextTint }
									}
								: l
						),
						modifiedAt: Date.now()
					}
					return pushDocHistory(nextDoc, 'White Balance Pick', 'layer')
				}),
				toast: {
					id: Date.now(),
					message: `Neutralized White Balance from ${clean.toUpperCase()}`,
					tone: 'success'
				}
			}
		}),

	setRetouchOptions: (patch) =>
		set(() => ({
			...(patch.healMode !== undefined ? { healMode: patch.healMode } : {}),
			...(patch.cloneSourcePt !== undefined ? { cloneSourcePt: patch.cloneSourcePt } : {}),
			...(patch.cloneAligned !== undefined ? { cloneAligned: patch.cloneAligned } : {}),
			...(patch.toneBrushMode !== undefined ? { toneBrushMode: patch.toneBrushMode } : {}),
			...(patch.toneBrushRange !== undefined ? { toneBrushRange: patch.toneBrushRange } : {}),
			...(patch.toneBrushStrength !== undefined
				? { toneBrushStrength: patch.toneBrushStrength }
				: {}),
			...(patch.spongeSaturate !== undefined ? { spongeSaturate: patch.spongeSaturate } : {})
		})),

	// Dual History: Dockable History Panel Actions
	captureSnapshot: (name, thumbDataUrl) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const baseSnap = snapshotFromDoc(doc)
			const initialSnaps = ensureInitialSnapshot(
				doc.snapshots,
				doc.history.length > 0 ? getHistoryStateAt(doc, 0) : baseSnap
			)
			const nextNum = initialSnaps.filter((sn) => !sn.isInitial).length + 1
			const label = name?.trim() || `Snapshot ${nextNum}`
			const created = createDocumentSnapshot(baseSnap, label, thumbDataUrl, false)
			return {
				...updateActiveDoc(s, (d) => ({
					...d,
					snapshots: [...initialSnaps, created]
				})),
				toast: { id: Date.now(), message: `Saved "${label}"`, tone: 'success' }
			}
		}),

	renameSnapshot: (snapshotId, name) =>
		set((s) => {
			const trimmed = name.trim()
			if (!trimmed) return {}
			return updateActiveDoc(s, (d) => ({
				...d,
				snapshots: (d.snapshots ?? []).map((sn) =>
					sn.id === snapshotId ? { ...sn, name: trimmed } : sn
				)
			}))
		}),

	deleteSnapshot: (snapshotId) =>
		set((s) => ({
			...(s.compareSnapshotId === snapshotId
				? { compareSnapshotId: null, wipeEnabled: false }
				: {}),
			...updateActiveDoc(s, (d) => ({
				...d,
				snapshots: (d.snapshots ?? []).filter((sn) => sn.id !== snapshotId || sn.isInitial)
			}))
		})),

	restoreSnapshot: (snapshotId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const snaps = ensureInitialSnapshot(
				doc.snapshots,
				doc.history.length > 0 ? getHistoryStateAt(doc, 0) : snapshotFromDoc(doc)
			)
			const target = snaps.find((sn) => sn.id === snapshotId)
			if (!target) return {}
			const snap = target.snapshot
			return {
				...updateActiveDoc(s, (d) => {
					const restoredDoc: StudioDocument = {
						...d,
						...snap,
						snapshots: snaps,
						timeline:
							snap.timeline ?? ensureDocumentTimeline({ ...d, ...snap, timeline: undefined })
					}
					return pushDocHistory(restoredDoc, `Restore: ${target.name}`, 'layer', undefined, {
						skipTimelineCapture: true
					})
				}),
				selectedLayerIds: snap.selectedLayerId ? [snap.selectedLayerId] : [],
				toast: { id: Date.now(), message: `Restored "${target.name}"`, tone: 'info' }
			}
		}),

	setCompareSnapshot: (snapshotId) =>
		set((s) => {
			if (!snapshotId || s.compareSnapshotId === snapshotId) {
				return {
					compareSnapshotId: null,
					wipeEnabled: s.wipeMode === 'history' ? false : s.wipeEnabled
				}
			}
			return {
				compareSnapshotId: snapshotId,
				wipeMode: 'history',
				wipeEnabled: true
			}
		}),

	branchHistoryStateToNewDoc: (target) =>
		set((s) => {
			const doc = getActiveDocument(s)
			let snap: DocumentContentSnapshot | null = null
			let suffix = 'Branch'
			if (target.kind === 'history') {
				if (target.index < 0 || target.index >= doc.history.length) return {}
				snap = getHistoryStateAt(doc, target.index)
				suffix = doc.history[target.index]?.label ?? `Step ${target.index + 1}`
			} else {
				const snaps = ensureInitialSnapshot(
					doc.snapshots,
					doc.history.length > 0 ? getHistoryStateAt(doc, 0) : snapshotFromDoc(doc)
				)
				const found = snaps.find((sn) => sn.id === target.snapshotId)
				if (!found) return {}
				snap = found.snapshot
				suffix = found.name
			}
			if (!snap) return {}

			const branchId = detId('doc', `${doc.name}-branch-${Date.now()}`)
			const branchName = `${doc.name} · ${suffix}`.slice(0, 48)
			const cleanSnap = structuredClone(snap)
			const branchTimeline =
				cleanSnap.timeline ?? ensureDocumentTimeline({ ...doc, ...cleanSnap, timeline: undefined })
			const branchDoc: StudioDocument = {
				...structuredClone(doc),
				...cleanSnap,
				id: branchId,
				name: branchName,
				sourceFileName: undefined,
				lastSavedAt: undefined,
				timeline: { ...branchTimeline, editingFeatureId: null, ephemeralRollback: false },
				snapshots: [createDocumentSnapshot(cleanSnap, 'Initial State', undefined, true)],
				history: [
					{
						id: makeId('op'),
						label: `Branched (${suffix})`,
						kind: 'create',
						timestamp: new Date().toISOString(),
						snapshot: { ...cleanSnap, timeline: branchTimeline }
					}
				],
				historyIndex: 0,
				modifiedAt: Date.now()
			}

			const idx = s.documents.findIndex((d) => d.id === doc.id)
			const nextDocs =
				idx >= 0
					? [...s.documents.slice(0, idx + 1), branchDoc, ...s.documents.slice(idx + 1)]
					: [...s.documents, branchDoc]
			return {
				documents: nextDocs,
				activeDocId: branchId,
				viewportLayout: syncLayoutWithDocuments(
					s.viewportLayout,
					nextDocs.map((d) => d.id),
					branchId
				),
				selectedLayerIds: branchDoc.selectedLayerId ? [branchDoc.selectedLayerId] : [],
				selectedLightId: branchDoc.relight.lights[0]?.id ?? null,
				compareSnapshotId: null,
				timelinePlaying: false,
				fitRequestSeq: s.fitRequestSeq + 1,
				toast: { id: Date.now(), message: `Branched into "${branchName}"`, tone: 'success' }
			}
		}),

	clearUndoHistory: () =>
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				const curSnap = snapshotFromDoc(doc)
				const snaps = ensureInitialSnapshot(doc.snapshots, curSnap)
				return {
					...doc,
					snapshots: snaps,
					history: [
						{
							id: makeId('op'),
							label: 'History Checkpoint',
							kind: 'create',
							timestamp: new Date().toISOString(),
							snapshot: curSnap
						}
					],
					historyIndex: 0
				}
			}),
			toast: { id: Date.now(), message: 'Cleared undo history (timeline preserved)', tone: 'info' }
		})),

	// Dual History: Fusion 360 Procedural Feature Timeline Actions
	setTimelineScopeFilter: (timelineScopeFilter) => set({ timelineScopeFilter }),
	setTimelineSelectedFeatureIds: (timelineSelectedFeatureIds) =>
		set({ timelineSelectedFeatureIds }),
	setTimelinePlaying: (timelinePlaying) => set({ timelinePlaying }),
	setHoveredTimelineFeatureId: (hoveredTimelineFeatureId) => set({ hoveredTimelineFeatureId }),

	setTimelineRollbackIndex: (index) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const tl = ensureDocumentTimeline(doc)
				const clamped = Math.max(0, Math.min(tl.features.length, Math.round(index)))
				if (clamped === tl.rollbackIndex && doc.timeline) return doc
				const nextTl = {
					...tl,
					rollbackIndex: clamped,
					editingFeatureId: null,
					ephemeralRollback: true
				}
				const evaluated = evaluateProceduralTimeline(nextTl)
				return {
					...doc,
					...evaluated,
					timeline: nextTl
				}
			})
		),

	beginEditTimelineFeature: (featureId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const tl = ensureDocumentTimeline(doc)
			const idx = tl.features.findIndex((f) => f.id === featureId)
			if (idx < 0) return {}
			const feat = tl.features[idx]!
			const target = resolveHistoryOpFeature({ kind: feat.iconKind, label: feat.label })
			const nextDock = activateDockPanel(s.dockLayout, target.inspectorTab, {
				unhideColumn: true
			})
			const nextTl = { ...tl, editingFeatureId: featureId }
			const nextSelId =
				feat.targetLayerId && doc.layers.some((l) => l.id === feat.targetLayerId)
					? feat.targetLayerId
					: doc.selectedLayerId
			return {
				...updateActiveDoc(s, (d) => ({
					...d,
					selectedLayerId: nextSelId,
					timeline: nextTl
				})),
				selectedLayerIds: nextSelId ? [nextSelId] : s.selectedLayerIds,
				...syncDockDerived(nextDock),
				inspectorTab: target.inspectorTab,
				focusedLayerModule: target.moduleId ?? null,
				activeOpCard: target.opCard ?? null,
				...(target.aiAction ? { aiAction: target.aiAction } : {}),
				timelineSelectedFeatureIds: [featureId]
			}
		}),

	endEditTimelineFeature: () =>
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				if (!doc.timeline?.editingFeatureId) return doc
				return {
					...doc,
					timeline: { ...doc.timeline, editingFeatureId: null }
				}
			}),
			activeOpCard: null
		})),

	toggleTimelineFeatureSuppressed: (featureId) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const tl = ensureDocumentTimeline(doc)
				const feat = tl.features.find((f) => f.id === featureId)
				if (!feat) return doc
				const nextTl = toggleTimelineFeatureSuppressedPure(tl, featureId)
				const evaluated = evaluateProceduralTimeline(nextTl)
				return pushDocHistory(
					{ ...doc, ...evaluated, timeline: nextTl },
					`${feat.suppressed ? 'Unsuppress' : 'Suppress'}: ${feat.label}`,
					'layer',
					undefined,
					{ skipTimelineCapture: true }
				)
			})
		),

	reorderTimelineFeature: (fromIdx, toIdx) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const tl = ensureDocumentTimeline(doc)
			const res = reorderTimelineFeaturePure(tl, fromIdx, toIdx)
			if (!res.ok) {
				return {
					toast: {
						id: Date.now(),
						message: res.reason ?? 'Cannot reorder across layer dependency',
						tone: 'error'
					}
				}
			}
			const moved = res.timeline.features[toIdx]
			const evaluated = evaluateProceduralTimeline(res.timeline)
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, ...evaluated, timeline: res.timeline },
						`Reorder Feature: ${moved?.label ?? 'Feature'}`,
						'layer',
						undefined,
						{ skipTimelineCapture: true }
					)
				)
			}
		}),

	deleteTimelineFeature: (featureId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const tl = ensureDocumentTimeline(doc)
			const target = tl.features.find((f) => f.id === featureId)
			if (!target) return {}
			const { timeline: nextTl, removedCount } = deleteTimelineFeaturePure(tl, featureId)
			const evaluated = evaluateProceduralTimeline(nextTl)
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, ...evaluated, timeline: nextTl },
						`Delete Feature: ${target.label}`,
						'layer',
						undefined,
						{ skipTimelineCapture: true }
					)
				),
				selectedLayerIds: evaluated.selectedLayerId ? [evaluated.selectedLayerId] : [],
				timelineSelectedFeatureIds: [],
				toast: {
					id: Date.now(),
					message:
						removedCount > 1
							? `Deleted "${target.label}" and ${removedCount - 1} dependent feature${removedCount - 1 === 1 ? '' : 's'}`
							: `Deleted feature "${target.label}"`,
					tone: 'info'
				}
			}
		}),

	renameTimelineFeature: (featureId, label) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const tl = ensureDocumentTimeline(doc)
				const nextTl = renameTimelineFeaturePure(tl, featureId, label)
				return { ...doc, timeline: nextTl }
			})
		),

	groupTimelineFeatures: (featureIds, name) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const tl = ensureDocumentTimeline(doc)
				const nextTl = groupTimelineFeaturesPure(tl, featureIds, name)
				return pushDocHistory(
					{ ...doc, timeline: nextTl },
					`Group ${featureIds.length} Features`,
					'layer',
					undefined,
					{ skipTimelineCapture: true }
				)
			})
		),

	ungroupTimelineGroup: (groupId) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const tl = ensureDocumentTimeline(doc)
				const nextTl = ungroupTimelineGroupPure(tl, groupId)
				return pushDocHistory(
					{ ...doc, timeline: nextTl },
					'Ungroup Features',
					'layer',
					undefined,
					{ skipTimelineCapture: true }
				)
			})
		),

	toggleTimelineGroupCollapsed: (groupId) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const tl = ensureDocumentTimeline(doc)
				return { ...doc, timeline: toggleTimelineGroupCollapsedPure(tl, groupId) }
			})
		),

	rerunStaleAiFeature: async (featureId) => {
		const st = get()
		const doc = getActiveDocument(st)
		const tl = ensureDocumentTimeline(doc)
		const feat = tl.features.find((f) => f.id === featureId)
		if (!feat || feat.kind !== 'ai-checkpoint' || !feat.aiMeta) return

		// Explicitly re-run via executeAiAction only when user triggers it
		const meta = feat.aiMeta
		const action = meta.action
		if (
			action === 'albedo' ||
			action === 'roughness' ||
			action === 'metallic' ||
			action === 'ao' ||
			action === 'emissive'
		) {
			const targetId = feat.dependsOnLayerIds?.[0] ?? feat.targetLayerId ?? doc.selectedLayerId
			if (targetId) {
				await st.generatePbrMap(targetId, action, meta.resolution ?? st.settings.defaultResolution)
			}
		} else {
			await st.executeAiAction({
				action: action === 'relight-polish' ? 'edit' : action,
				prompt: meta.prompt,
				resolution: meta.resolution ?? st.settings.defaultResolution,
				aspectRatio: doc.aspectRatio,
				transparent: true,
				effort: st.settings.defaultEffort,
				webSearch: false,
				continueConversation: false,
				bytePreserveMask: true
			})
		}

		// Clear stale indicator on the original checkpoint if still present
		set((cur) =>
			updateActiveDoc(cur, (d) => {
				if (!d.timeline) return d
				return { ...d, timeline: clearFeatureStaleFlag(d.timeline, featureId) }
			})
		)
	},

	...createLayerSlice(set, get, store),
	...createRelightSlice(set, get, store),
	...createAiSlice(set, get, store)
}))
