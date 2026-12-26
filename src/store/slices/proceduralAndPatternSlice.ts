import { DEFAULT_ADJUSTMENTS } from '../../lib/demoProjects'
import { makeId } from '../../lib/id'
import { nextNumberedLayerName } from '../../lib/layerNaming'
import { buildRasterizedLayerRecord, rasterizeLayerToDataUrl } from '../../lib/layerRasterize'
import {
	capturePatternFromCanvas,
	capturePatternFromLayer,
	capturePatternFromSelection,
	deleteCustomPattern,
	loadCustomPatterns,
	saveCustomPattern
} from '../../lib/patternLibrary'
import { offsetImageDataUrl50 } from '../../lib/patternMaker'
import {
	generateProceduralCohesiveSet,
	getProceduralGenerator,
	proceduralSvgToDataUrl,
	renderProceduralHeightAndNormalMaps,
	renderProceduralMaskDataUrl,
	renderProceduralSvgMarkup,
	renderTiledProceduralHeightAndNormalMaps
} from '../../lib/proceduralSvg'
import type { Layer } from '../../lib/types'
import { getActiveDocument, pushDocHistory, updateActiveDoc } from '../studioHelpers'
import type { StudioSliceCreator, StudioState } from '../studioTypes'

export type ProceduralAndPatternSlice = Pick<
	StudioState,
	| 'hydrateCustomPatterns'
	| 'saveCustomPatternSwatch'
	| 'savePatternFromActiveLayer'
	| 'savePatternFromSelection'
	| 'savePatternFromCanvas'
	| 'removeCustomPattern'
	| 'addProceduralLayer'
	| 'updateProceduralLayerSpec'
	| 'addProceduralSetLayers'
	| 'applyProceduralMaskToLayer'
	| 'generateProceduralRelightMaps'
	| 'addPatternLayer'
	| 'updatePatternLayerSpec'
	| 'offsetActiveLayer50'
>

export const createProceduralAndPatternSlice: StudioSliceCreator<ProceduralAndPatternSlice> = (
	set,
	get
) => ({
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
	}
})
