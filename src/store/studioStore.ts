import { create } from 'zustand'
import {
	computeVisibleLayersBounds,
	fitCropRectToAspect,
	parseCropAspect
} from '../lib/canvasCrop'
import { createBlankDocument, createMugRelightDemo, createSolPosterDemo } from '../lib/demoProjects'
import { clearDocFileHandle } from '../lib/fileHandles'
import { detId, makeId } from '../lib/id'
import { resolveHistoryOpFeature } from '../lib/layerModules'
import { buildRasterizedLayerRecord, rasterizeLayerToDataUrl } from '../lib/layerRasterize'
import {
	buildSelectionMaskDataUrl,
	clearLayerSelectionPixels,
	extractLayerSelectionCutout,
	fillLayerSelectionPixels
} from '../lib/selectionOps'
import type { AiActionKind, ApiSettings, InspectorTab, Layer } from '../lib/types'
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

const initialBlank = createBlankDocument('ImageLab Studio', '1:1', '1K', '#0e1015')

export const useStudioStore = create<StudioState>((set, get, store) => ({
	documents: [initialBlank],
	activeDocId: initialBlank.id,
	settings: loadInitialSettings(),
	workspaceMode: 'relight',
	activeTool: 'light',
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
	leftPanelOpen: true,
	rightPanelOpen: true,
	settingsOpen: false,
	exportOpen: false,
	cropDialogOpen: false,
	scopesOpen: false,
	newDocOpen: false,
	shortcutsOpen: false,
	toast: null,
	selectedLightId: 'light-key',
	pickingFocus: false,
	segPickAction: null,
	brushSize: 42,
	brushHardness: 0.72,
	brushOpacity: 1,
	brushColor: '#c4681e',
	brushSecondaryColor: '#f9f6f1',
	brushPreset: 'round',
	symmetryMode: 'none',
	activeSelection: null,
	marqueeShape: 'rect',
	cropRect: null,
	cropAspect: 'free',
	shapeKind: 'rounded-rect',
	shapeDrawMode: 'layer',
	shapeFill: '#c4681e',
	shapeFill2: '#e58e45',
	shapeUseGradient: false,
	shapeStroke: '#201815',
	shapeStrokeWidth: 2,
	patternDialogOpen: false,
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

	setWorkspaceHydrated: (workspaceHydrated) => set({ workspaceHydrated }),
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
				activeDocId: activeDoc?.id ?? slice.activeDocId,
				activeTool: slice.activeTool === 'crop' ? 'select' : slice.activeTool,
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
			const doc =
				kind === 'mug'
					? await createMugRelightDemo()
					: kind === 'sol'
						? await createSolPosterDemo()
						: createBlankDocument('Untitled Canvas', '1:1', '1K', '#f6f3ec')

			set((s) => ({
				documents: [doc],
				activeDocId: doc.id,
				selectedLayerIds: doc.selectedLayerId ? [doc.selectedLayerId] : [],
				workspaceMode: kind === 'mug' ? 'relight' : 'compose',
				activeTool: kind === 'mug' ? 'light' : 'select',
				cropRect: null,
				inspectorTab: kind === 'mug' ? 'relight' : 'ai',
				viewChannel: 'composite',
				selectedLightId: doc.relight.lights[0]?.id ?? null,
				usageLedger: [],
				sessionSpendUsd: 0,
				workspaceHydrated: true,
				autosaveState: { status: 'idle', savedAt: null },
				cleanSyncSeq: s.cleanSyncSeq + 1,
				fitRequestSeq: s.fitRequestSeq + 1,
				statusMessage: `Reset workspace to ${doc.name}`
			}))
		} catch (err) {
			set({
				lastError: err instanceof Error ? err.message : 'Failed to reset workspace'
			})
		}
	},

	initDemo: async (kind) => {
		try {
			const doc =
				kind === 'mug'
					? await createMugRelightDemo()
					: kind === 'sol'
						? await createSolPosterDemo()
						: createBlankDocument('Untitled Canvas', '1:1', '1K', '#f6f3ec')

			set((s) => {
				const existing = s.documents.find((d) => d.id === doc.id)
				const nextDocs = existing
					? s.documents.map((d) => (d.id === doc.id ? doc : d))
					: [...s.documents.filter((d) => d.layers.length > 0 || d.id !== initialBlank.id), doc]
				return {
					documents: nextDocs,
					activeDocId: doc.id,
					selectedLayerIds: doc.selectedLayerId ? [doc.selectedLayerId] : [],
					workspaceMode: kind === 'mug' ? 'relight' : 'compose',
					activeTool: kind === 'mug' ? 'light' : 'select',
					cropRect: null,
					inspectorTab: kind === 'mug' ? 'relight' : 'ai',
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
		set((s) => ({
			documents: [...s.documents, doc],
			activeDocId: doc.id,
			selectedLayerIds: doc.selectedLayerId ? [doc.selectedLayerId] : [],
			selectedLightId: doc.relight.lights[0]?.id ?? null,
			cropRect: null,
			fitRequestSeq: s.fitRequestSeq + 1,
			statusMessage: `Opened ${doc.name}`
		})),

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
				selectedLayerIds: target.selectedLayerId ? [target.selectedLayerId] : [],
				selectedLightId: target.relight.lights[0]?.id ?? null,
				cropRect: null,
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

	setWorkspaceMode: (mode) =>
		set(() => ({
			workspaceMode: mode,
			inspectorTab:
				mode === 'generate'
					? 'ai'
					: mode === 'relight'
						? 'relight'
						: mode === 'inspect'
							? 'layer'
							: 'ai',
			activeTool: mode === 'relight' ? 'light' : mode === 'inspect' ? 'wipe' : 'select',
			cropRect: null,
			wipeEnabled: mode === 'inspect' ? get().wipeEnabled : false
		})),

	setActiveTool: (tool) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const ratio = parseCropAspect(s.cropAspect)
			const nextCropRect =
				tool === 'crop'
					? (s.cropRect ??
						(ratio
							? fitCropRectToAspect(doc.width, doc.height, ratio)
							: { x: 0, y: 0, width: doc.width, height: doc.height }))
					: null
			return {
				activeTool: tool,
				cropRect: nextCropRect,
				wipeEnabled: tool === 'wipe' ? !s.wipeEnabled : s.wipeEnabled,
				...(tool === 'cutout'
					? { aiAction: 'cutout' as AiActionKind, inspectorTab: 'ai' as InspectorTab }
					: {}),
				...(tool === 'mask-brush' ? { aiAction: 'edit' as AiActionKind } : {})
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
	setInspectorTab: (tab) => set({ inspectorTab: tab }),
	setActiveOpCard: (activeOpCard) => set({ activeOpCard }),
	setFocusedLayerModule: (focusedLayerModule) => set({ focusedLayerModule }),
	setLeftPanelOpen: (open) => set({ leftPanelOpen: open }),
	setRightPanelOpen: (open) => set({ rightPanelOpen: open }),
	setSettingsOpen: (open) => set({ settingsOpen: open }),
	setExportOpen: (open) => set({ exportOpen: open }),
	setCropDialogOpen: (open) => set({ cropDialogOpen: open }),
	setScopesOpen: (open) => set({ scopesOpen: open }),
	setNewDocOpen: (open) => set({ newDocOpen: open }),
	setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
	showToast: (message, tone = 'info') =>
		set({ toast: { id: Date.now(), message, tone }, statusMessage: message }),
	clearToast: () => set({ toast: null }),
	setSelectedLightId: (id) => set({ selectedLightId: id }),
	setPickingFocus: (v) => set({ pickingFocus: v, segPickAction: v ? null : get().segPickAction }),
	setSegPickAction: (mode) =>
		set({ segPickAction: mode, pickingFocus: mode ? false : get().pickingFocus }),
	setBrush: (patch) =>
		set((s) => ({
			brushSize: patch.size ?? s.brushSize,
			brushHardness: patch.hardness ?? s.brushHardness,
			brushOpacity: patch.opacity ?? s.brushOpacity,
			brushColor: patch.color ?? s.brushColor,
			brushSecondaryColor: patch.secondaryColor ?? s.brushSecondaryColor,
			brushPreset: patch.preset ?? s.brushPreset,
			symmetryMode: patch.symmetry ?? s.symmetryMode,
			doodleColor: patch.doodleColor ?? s.doodleColor
		})),
	swapBrushColors: () =>
		set((s) => ({
			brushColor: s.brushSecondaryColor,
			brushSecondaryColor: s.brushColor
		})),
	setActiveSelection: (activeSelection) => set({ activeSelection }),
	setMarqueeShape: (marqueeShape) =>
		set((s) => ({
			marqueeShape,
			activeSelection:
				s.activeSelection && s.activeSelection.shape !== 'lasso' && marqueeShape !== 'lasso'
					? { ...s.activeSelection, shape: marqueeShape }
					: s.activeSelection
		})),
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
	applySelectionToMask: (mode = 'opacity') => {
		const st = get()
		const sel = st.activeSelection
		if (!sel) return
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (!target) {
			st.showToast('Select a layer first', 'info')
			return
		}
		const maskDataUrl = buildSelectionMaskDataUrl(sel, target)
		if (!maskDataUrl) return
		set((cur) => ({
			...updateActiveDoc(cur, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) =>
							l.id === target.id ? { ...l, maskDataUrl, maskMode: mode, maskInverted: false } : l
						)
					},
					'Selection -> Mask',
					'mask'
				)
			),
			activeSelection: null,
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
			name: `${target.name} · Selection`,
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
			shapeStroke: patch.stroke ?? s.shapeStroke,
			shapeStrokeWidth: patch.strokeWidth ?? s.shapeStrokeWidth
		})),
	setPatternDialogOpen: (open) => set({ patternDialogOpen: open }),
	setHasDoodleOverlay: (has) => set({ hasDoodleOverlay: has }),
	clearDoodle: () =>
		set((s) => ({ hasDoodleOverlay: false, doodleClearSeq: s.doodleClearSeq + 1 })),
	setZoom: (zoom) => set({ zoom: Math.min(MAX_VIEWPORT_ZOOM, Math.max(MIN_VIEWPORT_ZOOM, zoom)) }),
	requestFitView: () => set((s) => ({ fitRequestSeq: s.fitRequestSeq + 1 })),
	setCompositorBackend: (b) => set({ compositorBackend: b }),
	setCursorPos: (x, y) => set({ cursorPos: { x, y } }),
	setEyedropperHex: (hex) => set({ eyedropperHex: hex }),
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
				const snap = structuredClone(doc.history[nextIdx].snapshot)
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
				const snap = structuredClone(doc.history[nextIdx].snapshot)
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
				const snap = structuredClone(doc.history[index].snapshot)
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
			const snap = structuredClone(op.snapshot)
			return {
				...updateActiveDoc(s, (doc) => ({
					...doc,
					...snap,
					historyIndex: index,
					modifiedAt: Date.now()
				})),
				selectedLayerIds: snap.selectedLayerId ? [snap.selectedLayerId] : [],
				rightPanelOpen: true,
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
				}
			}))
		),

	removeSwatch: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				brandKit: {
					...doc.brandKit,
					swatches: doc.brandKit.swatches.filter((sw) => sw.id !== id)
				}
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
				}
			}))
		),

	removeBrandFont: (font) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				brandKit: {
					...doc.brandKit,
					fonts: doc.brandKit.fonts.filter((f) => f !== font)
				}
			}))
		),

	...createLayerSlice(set, get, store),
	...createRelightSlice(set, get, store),
	...createAiSlice(set, get, store)
}))
