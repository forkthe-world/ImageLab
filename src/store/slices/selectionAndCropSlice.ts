import {
	computeVisibleLayersBounds,
	fitCropRectToAspect,
	parseCropAspect
} from '../../lib/canvasCrop'
import { clearCachedContentBounds, setCachedContentBounds } from '../../lib/contentBounds'
import { dataUrlToBytes } from '../../lib/container'
import { makeId } from '../../lib/id'
import {
	type LayerClipboardPayload,
	serializeLayerClipboardPayload,
	writeLayerClipboardToStorage
} from '../../lib/layerClipboard'
import { nextDerivedLayerName } from '../../lib/layerNaming'
import { buildRasterizedLayerRecord, rasterizeLayerToDataUrl } from '../../lib/layerRasterize'
import { colorHexToMaskGray, fillMaskSelectionDataUrl } from '../../lib/maskOps'
import {
	combineCanvasSelections,
	expandContractCanvasSelection,
	invertCanvasSelection
} from '../../lib/selectionMask'
import {
	buildSelectionMaskDataUrlAsync,
	clearLayerSelectionPixels,
	extractMergedSelectionCutout,
	extractWorkspaceSelectionCutout,
	fillLayerSelectionPixels,
	maskDataUrlToWorkspaceSelection
} from '../../lib/selectionOps'
import {
	runGuidedEdgeRefineSelection,
	runLocalSelectSubject,
	runSemanticPromptSelection,
	runSmartRangeSelection
} from '../../lib/smartSelect/engine'
import { NeuralCancelledError, subscribeNeuralProgress } from '../../lib/smartSelect/neuralClient'
import type { Layer } from '../../lib/types'
import { getActiveDocument, pushDocHistory, updateActiveDoc } from '../studioHelpers'
import type { StudioSliceCreator, StudioState } from '../studioTypes'

export type SelectionAndCropSlice = Pick<
	StudioState,
	| 'setActiveSelection'
	| 'commitCanvasSelection'
	| 'setMarqueeShape'
	| 'setSelectionBooleanOp'
	| 'setLassoSmoothing'
	| 'setSelectionFeather'
	| 'setSelectionOverlayTint'
	| 'setSmartSelectOptions'
	| 'setSmartObjectPins'
	| 'setSmartSelectBusy'
	| 'invertActiveSelection'
	| 'expandContractActiveSelection'
	| 'refineActiveSelectionEdges'
	| 'selectSubjectLocal'
	| 'selectBySemanticPrompt'
	| 'applySmartRangeSelection'
	| 'setCropRect'
	| 'setCropAspect'
	| 'applyActiveCrop'
	| 'cancelActiveCrop'
	| 'trimCropToVisible'
	| 'applySelectionToMask'
	| 'clearSelectedRegion'
	| 'fillSelectedRegion'
	| 'duplicateSelectionToLayer'
	| 'cutSelectionToLayer'
	| 'copySelectionToClipboard'
	| 'cutSelectionToClipboard'
>

export const createSelectionAndCropSlice: StudioSliceCreator<SelectionAndCropSlice> = (
	set,
	get
) => ({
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
		clearCachedContentBounds(target.id)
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
		clearCachedContentBounds(target.id)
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
		const cutout = await extractWorkspaceSelectionCutout(working, sel, doc.width, doc.height)
		if (!cutout) {
			st.showToast('Selection does not overlap layer pixels', 'info')
			return
		}
		const maskOpt = (url?: string) =>
			url
				? maskDataUrlToWorkspaceSelection(url, working, sel, doc.width, doc.height)
				: Promise.resolve(undefined)
		const [
			normalDataUrl,
			depthDataUrl,
			segmentationDataUrl,
			albedoDataUrl,
			roughnessDataUrl,
			metallicDataUrl,
			aoDataUrl,
			emissiveDataUrl
		] = await Promise.all([
			maskOpt(target.perception.normalDataUrl),
			maskOpt(target.perception.depthDataUrl),
			maskOpt(target.perception.segmentationDataUrl),
			maskOpt(target.perception.albedoDataUrl),
			maskOpt(target.perception.roughnessDataUrl),
			maskOpt(target.perception.metallicDataUrl),
			maskOpt(target.perception.aoDataUrl),
			maskOpt(target.perception.emissiveDataUrl)
		])
		const newId = makeId('layer')
		const newLayer: Layer = {
			...structuredClone(target),
			id: newId,
			kind: 'raster',
			name: nextDerivedLayerName(target.name, 'Cutout', doc.layers),
			srcDataUrl: cutout.dataUrl,
			x: 0,
			y: 0,
			width: cutout.width,
			height: cutout.height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			textStyle: undefined,
			shapeSpec: undefined,
			svgMarkup: undefined,
			vectorScene: undefined,
			storyFrame: undefined,
			frameSpec: undefined,
			tableSpec: undefined,
			maskDataUrl: undefined,
			maskMode: undefined,
			maskInverted: false,
			maskFeather: 0,
			perception: {
				...(normalDataUrl ? { normalDataUrl } : {}),
				...(depthDataUrl ? { depthDataUrl } : {}),
				...(segmentationDataUrl ? { segmentationDataUrl } : {}),
				...(albedoDataUrl ? { albedoDataUrl } : {}),
				...(roughnessDataUrl ? { roughnessDataUrl } : {}),
				...(metallicDataUrl ? { metallicDataUrl } : {}),
				...(aoDataUrl ? { aoDataUrl } : {}),
				...(emissiveDataUrl ? { emissiveDataUrl } : {})
			}
		}
		setCachedContentBounds(newId, cutout.dataUrl, cutout.width, cutout.height, cutout.contentBounds)
		const targetIdx = doc.layers.findIndex((l) => l.id === target.id)
		const insertAt = targetIdx >= 0 ? targetIdx + 1 : doc.layers.length
		set((cur) => ({
			...updateActiveDoc(cur, (d) => {
				const nextLayers = [...d.layers]
				nextLayers.splice(insertAt, 0, newLayer)
				return pushDocHistory(
					{
						...d,
						layers: nextLayers,
						selectedLayerId: newId
					},
					'Layer via Copy',
					'layer'
				)
			}),
			selectedLayerIds: [newId],
			activeSelection: null,
			toast: { id: Date.now(), message: 'Created layer via copy', tone: 'success' }
		}))
	},

	cutSelectionToLayer: async () => {
		const st = get()
		const sel = st.activeSelection
		if (!sel) return
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (!target) {
			st.showToast('Select a layer first', 'info')
			return
		}
		if (target.locked) {
			st.showToast(`"${target.name}" is locked`, 'info')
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
		const cutout = await extractWorkspaceSelectionCutout(working, sel, doc.width, doc.height)
		if (!cutout) {
			st.showToast('Selection does not overlap layer pixels', 'info')
			return
		}
		const clearedUrl = await clearLayerSelectionPixels(working, sel)
		if (!clearedUrl) return
		const maskOpt = (url?: string) =>
			url
				? maskDataUrlToWorkspaceSelection(url, working, sel, doc.width, doc.height)
				: Promise.resolve(undefined)
		const [
			normalDataUrl,
			depthDataUrl,
			segmentationDataUrl,
			albedoDataUrl,
			roughnessDataUrl,
			metallicDataUrl,
			aoDataUrl,
			emissiveDataUrl
		] = await Promise.all([
			maskOpt(target.perception.normalDataUrl),
			maskOpt(target.perception.depthDataUrl),
			maskOpt(target.perception.segmentationDataUrl),
			maskOpt(target.perception.albedoDataUrl),
			maskOpt(target.perception.roughnessDataUrl),
			maskOpt(target.perception.metallicDataUrl),
			maskOpt(target.perception.aoDataUrl),
			maskOpt(target.perception.emissiveDataUrl)
		])
		const newId = makeId('layer')
		const newLayer: Layer = {
			...structuredClone(target),
			id: newId,
			kind: 'raster',
			name: nextDerivedLayerName(target.name, 'Cut', doc.layers),
			srcDataUrl: cutout.dataUrl,
			x: 0,
			y: 0,
			width: cutout.width,
			height: cutout.height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			textStyle: undefined,
			shapeSpec: undefined,
			svgMarkup: undefined,
			vectorScene: undefined,
			storyFrame: undefined,
			frameSpec: undefined,
			tableSpec: undefined,
			maskDataUrl: undefined,
			maskMode: undefined,
			maskInverted: false,
			maskFeather: 0,
			perception: {
				...(normalDataUrl ? { normalDataUrl } : {}),
				...(depthDataUrl ? { depthDataUrl } : {}),
				...(segmentationDataUrl ? { segmentationDataUrl } : {}),
				...(albedoDataUrl ? { albedoDataUrl } : {}),
				...(roughnessDataUrl ? { roughnessDataUrl } : {}),
				...(metallicDataUrl ? { metallicDataUrl } : {}),
				...(aoDataUrl ? { aoDataUrl } : {}),
				...(emissiveDataUrl ? { emissiveDataUrl } : {})
			}
		}
		clearCachedContentBounds(target.id)
		setCachedContentBounds(newId, cutout.dataUrl, cutout.width, cutout.height, cutout.contentBounds)
		const updatedSource: Layer = { ...working, srcDataUrl: clearedUrl }
		set((cur) => ({
			...updateActiveDoc(cur, (d) => {
				const mapped = d.layers.map((l) => (l.id === target.id ? updatedSource : l))
				const idx = mapped.findIndex((l) => l.id === target.id)
				const insertAt = idx >= 0 ? idx + 1 : mapped.length
				mapped.splice(insertAt, 0, newLayer)
				return pushDocHistory(
					{
						...d,
						layers: mapped,
						selectedLayerId: newId
					},
					'Layer via Cut',
					'layer'
				)
			}),
			selectedLayerIds: [newId],
			activeSelection: null,
			toast: { id: Date.now(), message: 'Created layer via cut', tone: 'success' }
		}))
	},

	copySelectionToClipboard: async (opts) => {
		const st = get()
		const sel = st.activeSelection
		if (!sel) return null
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId)

		let cutout = null
		let sourceTemplate: Layer | null = target ?? null
		if (opts?.merged && opts.compositorDataUrl) {
			cutout = await extractMergedSelectionCutout(
				opts.compositorDataUrl,
				sel,
				doc.width,
				doc.height
			)
		} else {
			if (!target) {
				st.showToast('Select a layer first', 'info')
				return null
			}
			let working = target
			if (target.kind !== 'raster') {
				const rendered = await rasterizeLayerToDataUrl(target)
				if (!rendered) return null
				working = buildRasterizedLayerRecord(
					target,
					rendered.dataUrl,
					rendered.width,
					rendered.height
				)
			}
			if (!working.srcDataUrl) {
				st.showToast('Selection does not overlap layer pixels', 'info')
				return null
			}
			cutout = await extractWorkspaceSelectionCutout(working, sel, doc.width, doc.height)
			sourceTemplate = working
		}
		if (!cutout) {
			st.showToast('Selection does not overlap layer pixels', 'info')
			return null
		}

		const clipLayer: Layer = {
			...(sourceTemplate
				? structuredClone(sourceTemplate)
				: {
						id: makeId('layer'),
						name: 'Selection',
						kind: 'raster' as const,
						visible: true,
						locked: false,
						opacity: 1,
						blendMode: 'normal' as const,
						x: 0,
						y: 0,
						width: cutout.width,
						height: cutout.height,
						scaleX: 1,
						scaleY: 1,
						rotation: 0,
						zDepth: 0.5,
						maskInverted: false,
						maskFeather: 0,
						adjustments: {
							exposure: 0,
							contrast: 0,
							saturation: 0,
							temperature: 0,
							tint: 0,
							vignette: 0
						},
						perception: {}
					}),
			id: makeId('layer'),
			kind: 'raster',
			name: opts?.merged
				? 'Merged Selection'
				: nextDerivedLayerName(target?.name ?? 'Layer', 'Selection', doc.layers),
			srcDataUrl: cutout.dataUrl,
			x: 0,
			y: 0,
			width: cutout.width,
			height: cutout.height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			textStyle: undefined,
			shapeSpec: undefined,
			svgMarkup: undefined,
			vectorScene: undefined,
			storyFrame: undefined,
			frameSpec: undefined,
			tableSpec: undefined,
			maskDataUrl: undefined,
			maskMode: undefined,
			maskInverted: false,
			maskFeather: 0,
			...(opts?.merged ? { effects: undefined, filters: undefined, perception: {} } : {})
		}

		const payload: LayerClipboardPayload = {
			format: 'imagelab-layers',
			version: 1,
			sourceDocId: doc.id,
			copiedAt: Date.now(),
			selectionCutout: true,
			layers: [clipLayer]
		}
		writeLayerClipboardToStorage(payload)
		set({
			copiedLayers: payload,
			toast: {
				id: Date.now(),
				message: opts?.merged ? 'Copied merged selection' : 'Copied selection',
				tone: 'success'
			}
		})

		if (!opts?.skipSystemClipboard && typeof navigator !== 'undefined' && navigator.clipboard) {
			const serialized = serializeLayerClipboardPayload(payload)
			try {
				if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
					const parsed = dataUrlToBytes(cutout.tightDataUrl)
					const copy = new Uint8Array(parsed.bytes.byteLength)
					copy.set(parsed.bytes)
					const pngBlob = new Blob([copy], { type: parsed.mime || 'image/png' })
					await navigator.clipboard.write([
						new ClipboardItem({
							'image/png': pngBlob,
							'text/plain': new Blob([serialized], { type: 'text/plain' })
						})
					])
				} else if (navigator.clipboard.writeText) {
					await navigator.clipboard.writeText(serialized)
				}
			} catch {
				// Best effort system clipboard write; internal + localStorage payload already persisted
			}
		}

		return { payload, tightDataUrl: cutout.tightDataUrl }
	},

	cutSelectionToClipboard: async (opts) => {
		const st = get()
		const sel = st.activeSelection
		if (!sel) return null
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (!target) {
			st.showToast('Select a layer first', 'info')
			return null
		}
		if (target.locked) {
			st.showToast(`"${target.name}" is locked`, 'info')
			return null
		}

		const copied = await st.copySelectionToClipboard({
			skipSystemClipboard: opts?.skipSystemClipboard
		})
		if (!copied) return null

		const wasNonRaster = target.kind !== 'raster'
		let working = target
		if (wasNonRaster) {
			const rendered = await rasterizeLayerToDataUrl(target)
			if (!rendered) return copied
			working = buildRasterizedLayerRecord(
				target,
				rendered.dataUrl,
				rendered.width,
				rendered.height
			)
		}
		if (!working.srcDataUrl) return copied
		const nextUrl = await clearLayerSelectionPixels(working, sel)
		if (!nextUrl) return copied
		clearCachedContentBounds(target.id)
		const finalLayer: Layer = { ...working, srcDataUrl: nextUrl }
		set((cur) => ({
			...updateActiveDoc(cur, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) => (l.id === target.id ? finalLayer : l))
					},
					'Cut Selection',
					'layer'
				)
			),
			activeSelection: null,
			toast: { id: Date.now(), message: 'Cut selection', tone: 'success' }
		}))
		return copied
	}
})
