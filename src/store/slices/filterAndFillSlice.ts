import { updateCachedContentBoundsFromCanvas } from '../../lib/contentBounds'
import { DEFAULT_ADJUSTMENTS } from '../../lib/demoProjects'
import {
	createLayerFilterNode,
	extractLayerFilterIntoCopy,
	getFilterCatalogEntry
} from '../../lib/filterCatalog'
import {
	computeFloodFillRgba,
	renderGradientToCanvas,
	renderGradientToDataUrl
} from '../../lib/fillEngine'
import {
	createDefaultFxItem,
	DEFAULT_GLOBAL_LIGHT,
	getFxCatalogEntry,
	normalizeLayerEffects,
	type FxKind,
	type LayerFxItem
} from '../../lib/layerFx/fxSchema'
import { makeId } from '../../lib/id'
import { nextNumberedLayerName } from '../../lib/layerNaming'
import { buildStarterProceduralSwatches } from '../../lib/patternLibrary'
import { expandRasterLayerForPainting } from '../../lib/rasterBounds'
import { rasterizeSelectionToAlpha } from '../../lib/selectionMask'
import type { Layer } from '../../lib/types'
import { getActiveDocument, pushDocHistory, updateActiveDoc } from '../studioHelpers'
import type { StudioSliceCreator, StudioState } from '../studioTypes'

export type FilterAndFillSlice = Pick<
	StudioState,
	| 'setFillOptions'
	| 'applyGradientDrag'
	| 'updateLayerGradientSpec'
	| 'applyFloodFillAt'
	| 'updateLayerEffects'
	| 'openLayerStyleDialog'
	| 'closeLayerStyleDialog'
	| 'addLayerFxItem'
	| 'updateLayerFxItem'
	| 'removeLayerFxItem'
	| 'duplicateLayerFxItem'
	| 'reorderLayerFxItem'
	| 'setLayerFxEnabled'
	| 'setLayerFillOpacity'
	| 'updateLayerBlendOptions'
	| 'setGlobalLight'
	| 'copyLayerStyle'
	| 'pasteLayerStyle'
	| 'clearLayerStyle'
	| 'addLayerFilter'
	| 'updateLayerFilter'
	| 'removeLayerFilter'
	| 'duplicateLayerFilter'
	| 'extractFilterToLayer'
	| 'reorderLayerFilter'
	| 'clearLayerFilters'
	| 'bakeLayerFilters'
	| 'repeatLastFilter'
>

export const createFilterAndFillSlice: StudioSliceCreator<FilterAndFillSlice> = (set, get) => ({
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

		let target = selLayer && selLayer.kind === 'raster' && !selLayer.gradientSpec ? selLayer : null
		let expandedPatch: Partial<Layer> | null = null
		if (target && !target.frameSpec) {
			const expanded = await expandRasterLayerForPainting(target, doc.width, doc.height, {
				ax,
				ay,
				marginPx: 8
			})
			if (expanded) {
				expandedPatch = expanded.patch
				target = { ...target, ...expanded.patch }
			}
		}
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
			updateCachedContentBoundsFromCanvas(target.id, outUrl, canvas, bw, bh)
			const targetId = target.id
			const patch: Partial<Layer> = { ...(expandedPatch ?? {}), srcDataUrl: outUrl }
			set((s) =>
				updateActiveDoc(s, (d) => {
					const nextDoc = {
						...d,
						layers: d.layers.map((l) => (l.id === targetId ? { ...l, ...patch } : l))
					}
					return pushDocHistory(nextDoc, 'Paint Bucket Fill', 'layer')
				})
			)
		} else {
			const id = makeId('layer')
			updateCachedContentBoundsFromCanvas(id, outUrl, canvas, bw, bh)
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
						const hasFx =
							nextEffects &&
							((nextEffects.items?.length ?? 0) > 0 || (nextEffects.blurRadius ?? 0) > 0.05)
						const nextMods = hasFx
							? l.enabledModules
							: l.enabledModules?.filter((m) => m !== 'effects')
						return { ...l, effects: nextEffects, enabledModules: nextMods }
					}),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Layer FX', 'layer') : nextDoc
			})
		),

	openLayerStyleDialog: (layerId, focusItemId) =>
		set({ layerStyleDialogState: { layerId, focusItemId } }),

	closeLayerStyleDialog: () => set({ layerStyleDialogState: null }),

	addLayerFxItem: (layerId, kind: FxKind, recordHistory = true) => {
		const id = makeId('fx')
		const item = createDefaultFxItem(kind, id)
		const entry = getFxCatalogEntry(kind)
		let created: string | null = null
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== layerId) return l
						const norm = normalizeLayerEffects(l.effects)
						if (!entry.multiInstance) {
							const existing = (norm.items ?? []).find((it) => it.kind === kind)
							if (existing) {
								created = existing.id
								return {
									...l,
									effects: {
										...norm,
										enabled: true,
										items: (norm.items ?? []).map((it) =>
											it.id === existing.id ? { ...it, enabled: true } : it
										)
									}
								}
							}
						}
						created = id
						const mods = new Set(l.enabledModules ?? [])
						mods.add('effects')
						return {
							...l,
							effects: { ...norm, enabled: true, items: [...(norm.items ?? []), item] },
							enabledModules: Array.from(mods)
						}
					}),
					modifiedAt: Date.now()
				}
				return recordHistory
					? pushDocHistory(nextDoc, `Add Layer Style: ${entry.label}`, 'layer')
					: nextDoc
			})
		)
		return created
	},

	updateLayerFxItem: (layerId, itemId, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				let label = 'Layer Style'
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== layerId) return l
						const norm = normalizeLayerEffects(l.effects)
						const nextItems = (norm.items ?? []).map((it) => {
							if (it.id !== itemId) return it
							label = `Layer Style: ${getFxCatalogEntry(it.kind).label}`
							return { ...it, ...patch } as LayerFxItem
						})
						return { ...l, effects: { ...norm, items: nextItems } }
					}),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, label, 'layer') : nextDoc
			})
		),

	removeLayerFxItem: (layerId, itemId, recordHistory = true) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== layerId) return l
						const norm = normalizeLayerEffects(l.effects)
						const nextItems = (norm.items ?? []).filter((it) => it.id !== itemId)
						const hasFx = nextItems.length > 0 || (norm.blurRadius ?? 0) > 0.05
						const nextMods = hasFx
							? l.enabledModules
							: l.enabledModules?.filter((m) => m !== 'effects')
						return {
							...l,
							effects: { ...norm, items: nextItems },
							enabledModules: nextMods
						}
					}),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Remove Layer Style', 'layer') : nextDoc
			})
		),

	duplicateLayerFxItem: (layerId, itemId, recordHistory = true) => {
		let newId: string | null = null
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== layerId) return l
						const norm = normalizeLayerEffects(l.effects)
						const items = norm.items ?? []
						const idx = items.findIndex((it) => it.id === itemId)
						if (idx < 0) return l
						const orig = items[idx]!
						if (!getFxCatalogEntry(orig.kind).multiInstance) return l
						newId = makeId('fx')
						const copy = { ...structuredClone(orig), id: newId }
						const nextItems = [...items]
						nextItems.splice(idx + 1, 0, copy)
						return { ...l, effects: { ...norm, items: nextItems } }
					}),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Duplicate Layer Style', 'layer') : nextDoc
			})
		)
		return newId
	},

	reorderLayerFxItem: (layerId, fromIdx, toIdx, recordHistory = true) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== layerId) return l
						const norm = normalizeLayerEffects(l.effects)
						const items = [...(norm.items ?? [])]
						if (fromIdx < 0 || toIdx < 0 || fromIdx >= items.length || toIdx >= items.length) {
							return l
						}
						const [moved] = items.splice(fromIdx, 1)
						items.splice(toIdx, 0, moved!)
						return { ...l, effects: { ...norm, items } }
					}),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Reorder Layer Style', 'layer') : nextDoc
			})
		),

	setLayerFxEnabled: (layerId, enabled, recordHistory = true) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== layerId) return l
						const norm = normalizeLayerEffects(l.effects)
						return { ...l, effects: { ...norm, enabled } }
					}),
					modifiedAt: Date.now()
				}
				return recordHistory
					? pushDocHistory(nextDoc, enabled ? 'Show Layer FX' : 'Hide Layer FX', 'layer')
					: nextDoc
			})
		),

	setLayerFillOpacity: (layerId, fillOpacity, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const clamped = Math.max(0, Math.min(1, fillOpacity))
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => (l.id === layerId ? { ...l, fillOpacity: clamped } : l)),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Fill Opacity', 'layer') : nextDoc
			})
		),

	updateLayerBlendOptions: (layerId, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== layerId) return l
						const nextOpts = patch ? { ...(l.blendOptions ?? {}), ...patch } : undefined
						return { ...l, blendOptions: nextOpts }
					}),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Blending Options', 'layer') : nextDoc
			})
		),

	setGlobalLight: (patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const cur = doc.globalLight ?? DEFAULT_GLOBAL_LIGHT
				const nextGl = {
					angle: patch.angle !== undefined ? ((patch.angle % 360) + 360) % 360 : cur.angle,
					altitude:
						patch.altitude !== undefined ? Math.max(0, Math.min(90, patch.altitude)) : cur.altitude
				}
				const nextDoc = { ...doc, globalLight: nextGl, modifiedAt: Date.now() }
				return recordHistory ? pushDocHistory(nextDoc, 'Global Light', 'layer') : nextDoc
			})
		),

	copyLayerStyle: (layerId) => {
		const doc = getActiveDocument(get())
		const layer = doc.layers.find((l) => l.id === layerId)
		if (!layer) return
		const norm = normalizeLayerEffects(layer.effects)
		set({
			copiedLayerStyle: {
				effects: norm,
				fillOpacity: layer.fillOpacity ?? 1,
				blendOptions: layer.blendOptions ? structuredClone(layer.blendOptions) : undefined,
				baseOpacity: layer.opacity,
				baseBlendMode: layer.blendMode
			},
			toast: { id: Date.now(), message: `Copied style from "${layer.name}"`, tone: 'info' }
		})
	},

	pasteLayerStyle: (targetLayerIds, includeBaseBlend = false, recordHistory = true) => {
		const copied = get().copiedLayerStyle
		if (!copied || targetLayerIds.length === 0) return
		const targetSet = new Set(targetLayerIds)
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (!targetSet.has(l.id)) return l
						const clonedEffects = structuredClone(copied.effects)
						clonedEffects.items = (clonedEffects.items ?? []).map((it) => ({
							...it,
							id: makeId('fx')
						}))
						const mods = new Set(l.enabledModules ?? [])
						mods.add('effects')
						return {
							...l,
							effects: clonedEffects,
							fillOpacity: copied.fillOpacity,
							blendOptions: copied.blendOptions ? structuredClone(copied.blendOptions) : undefined,
							...(includeBaseBlend
								? { opacity: copied.baseOpacity, blendMode: copied.baseBlendMode }
								: {}),
							enabledModules: Array.from(mods)
						}
					}),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Paste Layer Style', 'layer') : nextDoc
			}),
			toast: {
				id: Date.now(),
				message:
					targetLayerIds.length > 1
						? `Pasted style to ${targetLayerIds.length} layers`
						: 'Pasted Layer Style',
				tone: 'success'
			}
		}))
	},

	clearLayerStyle: (layerId, recordHistory = true) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === layerId
							? {
									...l,
									effects: undefined,
									fillOpacity: undefined,
									blendOptions: undefined,
									enabledModules: l.enabledModules?.filter((m) => m !== 'effects')
								}
							: l
					),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Clear Layer Style', 'layer') : nextDoc
			})
		),

	addLayerFilter: (layerId, filterType, initialParams) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === layerId)
		if (!target) return null
		const nodeId = makeId('flt')
		const node = createLayerFilterNode(filterType, nodeId, initialParams)
		const entry = getFilterCatalogEntry(filterType)
		set((s) => ({
			...updateActiveDoc(s, (d) => {
				const nextDoc = {
					...d,
					layers: d.layers.map((l) => {
						if (l.id !== layerId) return l
						const mods = new Set(l.enabledModules ?? [])
						mods.add('filters')
						return {
							...l,
							filters: [...(l.filters ?? []), node],
							enabledModules: Array.from(mods)
						}
					}),
					modifiedAt: Date.now()
				}
				return pushDocHistory(nextDoc, `Add Filter: ${entry.shortName}`, 'layer')
			}),
			lastUsedFilterType: filterType,
			focusedFilterId: nodeId,
			focusedLayerModule: 'filters'
		}))
		return nodeId
	},

	updateLayerFilter: (layerId, filterId, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				let filterLabel = 'Filter'
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== layerId || !l.filters) return l
						return {
							...l,
							filters: l.filters.map((f) => {
								if (f.id !== filterId) return f
								filterLabel = `Filter: ${getFilterCatalogEntry(f.type).shortName}`
								return {
									...f,
									...patch,
									params: patch.params ? { ...f.params, ...patch.params } : f.params
								}
							})
						}
					}),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, filterLabel, 'layer') : nextDoc
			})
		),

	removeLayerFilter: (layerId, filterId) =>
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== layerId || !l.filters) return l
						const next = l.filters.filter((f) => f.id !== filterId)
						return { ...l, filters: next.length > 0 ? next : undefined }
					}),
					modifiedAt: Date.now()
				}
				return pushDocHistory(nextDoc, 'Remove Filter', 'layer')
			}),
			focusedFilterId: s.focusedFilterId === filterId ? null : s.focusedFilterId
		})),

	duplicateLayerFilter: (layerId, filterId) =>
		set((s) => {
			const newId = makeId('flt')
			return {
				...updateActiveDoc(s, (doc) => {
					const nextDoc = {
						...doc,
						layers: doc.layers.map((l) => {
							if (l.id !== layerId || !l.filters) return l
							const idx = l.filters.findIndex((f) => f.id === filterId)
							if (idx === -1) return l
							const src = l.filters[idx]!
							const clone = { ...src, id: newId, params: { ...src.params } }
							const next = [...l.filters]
							next.splice(idx + 1, 0, clone)
							return { ...l, filters: next }
						}),
						modifiedAt: Date.now()
					}
					return pushDocHistory(nextDoc, 'Duplicate Filter', 'layer')
				}),
				focusedFilterId: newId
			}
		}),

	extractFilterToLayer: (layerId, filterId, opts) => {
		const st = get()
		const doc = getActiveDocument(st)
		const clipped = Boolean(opts?.clippedToBelow)
		const result = extractLayerFilterIntoCopy(doc.layers, layerId, filterId, opts)
		if (!result) return null
		set((s) => ({
			...updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: result.layers,
						selectedLayerId: result.newLayerId,
						modifiedAt: Date.now()
					},
					`${clipped ? 'Clip' : 'Split'} Filter: ${result.shortName}`,
					'layer'
				)
			),
			selectedLayerIds: [result.newLayerId],
			layerEditTarget: 'content',
			focusedFilterId: result.newFilterId,
			focusedLayerModule: 'filters',
			toast: {
				id: Date.now(),
				message: clipped
					? `Extracted "${result.shortName}" as clipping layer`
					: `Split "${result.shortName}" to new layer`,
				tone: 'success'
			}
		}))
		return result.newLayerId
	},

	reorderLayerFilter: (layerId, fromIndex, toIndex) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== layerId || !l.filters) return l
						if (
							fromIndex < 0 ||
							toIndex < 0 ||
							fromIndex >= l.filters.length ||
							toIndex >= l.filters.length ||
							fromIndex === toIndex
						) {
							return l
						}
						const next = [...l.filters]
						const [moved] = next.splice(fromIndex, 1)
						if (!moved) return l
						next.splice(toIndex, 0, moved)
						return { ...l, filters: next }
					}),
					modifiedAt: Date.now()
				}
				return pushDocHistory(nextDoc, 'Reorder Filter', 'layer')
			})
		),

	clearLayerFilters: (layerId) =>
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => (l.id === layerId ? { ...l, filters: undefined } : l)),
					modifiedAt: Date.now()
				}
				return pushDocHistory(nextDoc, 'Clear Filters', 'layer')
			}),
			focusedFilterId: null
		})),

	bakeLayerFilters: (layerId, bakedDataUrl) =>
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== layerId) return l
						return {
							...l,
							kind: 'raster' as const,
							srcDataUrl: bakedDataUrl,
							x: 0,
							y: 0,
							width: doc.width,
							height: doc.height,
							scaleX: 1,
							scaleY: 1,
							rotation: 0,
							filters: undefined,
							shapeSpec: undefined,
							proceduralSpec: undefined,
							patternSpec: undefined,
							gradientSpec: undefined,
							svgMarkup: undefined,
							textStyle: undefined
						}
					}),
					modifiedAt: Date.now()
				}
				return pushDocHistory(nextDoc, 'Bake Filters', 'layer')
			}),
			focusedFilterId: null
		})),

	repeatLastFilter: () => {
		const st = get()
		const doc = getActiveDocument(st)
		if (!st.lastUsedFilterType || !doc.selectedLayerId) return
		st.addLayerFilter(doc.selectedLayerId, st.lastUsedFilterType)
		st.activateDockPanel('layer')
		st.setActiveOpCard('filters')
	}
})
