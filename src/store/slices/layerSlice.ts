import { applyCanvasCrop, applyCanvasResize } from '../../lib/canvasCrop'
import { DEFAULT_ADJUSTMENTS, DEFAULT_POST_FX } from '../../lib/demoProjects'
import { makeId } from '../../lib/id'
import { computeAlignedLayerPatches, computeDistributedLayerPatches } from '../../lib/layerAlign'
import { computeLayerConversion, type LayerConversionResult } from '../../lib/layerConvert'
import {
	buildRasterizedLayerRecord,
	mergeLayersToRaster,
	rasterizeLayerToDataUrl,
	stampVectorShapeOntoLayer
} from '../../lib/layerRasterize'
import {
	computeRangeSelection,
	normalizeSelectedIds,
	reorderLayerBlock,
	stepLayerBlockOrder,
	toggleSelectionId
} from '../../lib/layerSelection'
import {
	bakeOpacityMaskIntoImageDataUrl,
	createSolidMaskDataUrl,
	extractSelectionFromMaskDataUrl
} from '../../lib/maskOps'
import { pickClosestAspectRatio } from '../../lib/perceptionAlign'
import {
	buildSelectionMaskDataUrl,
	buildSelectionMaskDataUrlAsync,
	clampSelectionToCanvas
} from '../../lib/selectionOps'
import type { Layer, StudioDocument, VectorBooleanOp, VectorShapeSpec } from '../../lib/types'
import { computeLayersVectorBoolean } from '../../lib/vectorBoolean'
import { convertShapeSpecToPath, reframeVectorPathBounds } from '../../lib/vectorPath'
import { buildVectorShapeSvg } from '../../lib/vectorShapes'
import { getActiveDocument, pushDocHistory, updateActiveDoc } from '../studioHelpers'
import type { StudioSliceCreator, StudioState } from '../studioTypes'

export function cloneLayerForDocument(
	srcLayer: Layer,
	dstDoc: StudioDocument,
	targetX?: number,
	targetY?: number
): { clone: Layer; nextDst: StudioDocument } {
	const clone: Layer = structuredClone(srcLayer)
	clone.id = makeId('layer')
	delete clone.groupId
	const bw = clone.width * Math.abs(clone.scaleX || 1)
	const bh = clone.height * Math.abs(clone.scaleY || 1)
	if (typeof targetX === 'number' && Number.isFinite(targetX)) {
		clone.x = Math.round(targetX - bw * 0.5)
	} else {
		clone.x = Math.round((dstDoc.width - bw) * 0.5)
	}
	if (typeof targetY === 'number' && Number.isFinite(targetY)) {
		clone.y = Math.round(targetY - bh * 0.5)
	} else {
		clone.y = Math.round((dstDoc.height - bh) * 0.5)
	}
	const nextDst = pushDocHistory(
		{
			...dstDoc,
			layers: [...dstDoc.layers, clone],
			selectedLayerId: clone.id,
			modifiedAt: Date.now()
		},
		`Copy "${srcLayer.name}"`,
		'layer'
	)
	return { clone, nextDst }
}

export type LayerSlice = Pick<
	StudioState,
	| 'addBlankPaintLayer'
	| 'addAiGuideLayer'
	| 'toggleLayerAiGuide'
	| 'addVectorShapeLayer'
	| 'addVectorPathLayer'
	| 'updateVectorPathSpec'
	| 'convertLayerShapeToPath'
	| 'applyVectorBoolean'
	| 'stampVectorShapeOnLayer'
	| 'rasterizeLayer'
	| 'convertLayerType'
	| 'applyLayerConversionResult'
	| 'setLayerSampling'
	| 'addLayerModule'
	| 'removeLayerModule'
	| 'updateVectorShapeSpec'
	| 'selectLayer'
	| 'toggleLayerSelection'
	| 'selectLayerRange'
	| 'setSelectedLayerIds'
	| 'selectAllLayers'
	| 'addRasterLayer'
	| 'addTextLayer'
	| 'addTextLayerAt'
	| 'updateLayer'
	| 'updateLayerAdjustments'
	| 'updateTextStyle'
	| 'deleteLayer'
	| 'deleteLayers'
	| 'duplicateLayer'
	| 'duplicateLayers'
	| 'copyLayerToDocument'
	| 'soloLayer'
	| 'flipLayer'
	| 'flipLayers'
	| 'centerLayer'
	| 'centerLayers'
	| 'fitLayerToCanvas'
	| 'nudgeLayer'
	| 'nudgeLayers'
	| 'updateLayersBatch'
	| 'mergeLayerDown'
	| 'mergeSelectedLayers'
	| 'flattenVisibleLayers'
	| 'stampVisibleLayer'
	| 'alignSelectedLayers'
	| 'distributeSelectedLayers'
	| 'toggleLayerClip'
	| 'toggleLayerAlphaLock'
	| 'addGuide'
	| 'updateGuide'
	| 'removeGuide'
	| 'clearGuides'
	| 'cropDocumentCanvas'
	| 'resizeDocumentCanvas'
	| 'setLayerColorTag'
	| 'updatePostFx'
	| 'resetPostFx'
	| 'groupSelectedLayers'
	| 'ungroupLayers'
	| 'updateGroup'
	| 'toggleGroupCollapsed'
	| 'commitHistory'
	| 'moveLayerOrder'
	| 'moveLayersOrder'
	| 'reorderLayerByIndex'
	| 'reorderLayersToTarget'
	| 'addLayerMask'
	| 'toggleLayerMaskDisabled'
	| 'fillLayerMask'
	| 'applyLayerMask'
	| 'loadMaskAsSelection'
	| 'clearLayerMask'
	| 'invertLayerMask'
>

export function nextPaintLayerName(layers: ReadonlyArray<Pick<Layer, 'name'>>): string {
	let maxNum = 0
	for (const layer of layers) {
		const trimmed = layer.name.trim()
		if (trimmed === 'Paint Layer') {
			maxNum = Math.max(maxNum, 1)
			continue
		}
		const m = /^Paint Layer\s+(\d+)$/i.exec(trimmed)
		if (m) {
			const n = Number.parseInt(m[1]!, 10)
			if (Number.isFinite(n) && n > maxNum) maxNum = n
		}
	}
	return `Paint Layer ${maxNum + 1}`
}

export const createLayerSlice: StudioSliceCreator<LayerSlice> = (set, get) => ({
	addBlankPaintLayer: () => {
		const id = makeId('layer')
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const layer: Layer = {
					id,
					name: nextPaintLayerName(doc.layers),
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
					zDepth: 0.5,
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				return pushDocHistory(
					{ ...doc, layers: [...doc.layers, layer], selectedLayerId: id },
					'Add Paint Layer',
					'layer'
				)
			})
		)
		return id
	},

	addVectorShapeLayer: (spec) => {
		const id = makeId('layer')
		const shapeSpec: VectorShapeSpec = {
			kind: spec.kind,
			width: Math.max(8, Math.round(spec.width)),
			height: Math.max(8, Math.round(spec.height)),
			fillColor: spec.fillColor,
			fillColor2: spec.fillColor2,
			useGradient: spec.useGradient,
			gradientAngle: spec.gradientAngle,
			strokeColor: spec.strokeColor,
			strokeWidth: spec.strokeWidth,
			cornerRadius: spec.cornerRadius ?? (spec.kind === 'rounded-rect' ? 24 : undefined),
			sides: spec.sides ?? (spec.kind === 'star' ? 5 : spec.kind === 'polygon' ? 6 : undefined)
		}
		const svgMarkup = buildVectorShapeSvg(shapeSpec)
		const labelMap: Record<VectorShapeSpec['kind'], string> = {
			rect: 'Rectangle',
			'rounded-rect': 'Rounded Rect',
			ellipse: 'Ellipse',
			polygon: 'Polygon',
			star: 'Star',
			line: 'Line',
			arrow: 'Arrow',
			path: 'Vector Path'
		}
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				const layer: Layer = {
					id,
					name: labelMap[spec.kind],
					kind: 'svg',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x: Math.round(spec.x),
					y: Math.round(spec.y),
					width: shapeSpec.width,
					height: shapeSpec.height,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					svgMarkup,
					shapeSpec,
					enabledModules: ['shape'],
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				return pushDocHistory(
					{ ...doc, layers: [...doc.layers, layer], selectedLayerId: id },
					'Add Shape',
					'layer'
				)
			}),
			selectedLayerIds: [id],
			focusedLayerModule: 'shape',
			activeOpCard: 'shape'
		}))
		return id
	},

	addAiGuideLayer: () => {
		let targetId = ''
		set((s) => {
			const doc = getActiveDocument(s)
			const existing = doc.layers.find((l) => l.isAiGuide)
			if (existing) {
				targetId = existing.id
				return {
					...updateActiveDoc(s, (d) => ({
						...d,
						selectedLayerId: existing.id,
						layers: d.layers.map((l) =>
							l.id === existing.id ? { ...l, visible: true, locked: false } : l
						),
						modifiedAt: Date.now()
					})),
					selectedLayerIds: [existing.id],
					layerEditTarget: 'content',
					activeTool: 'paint',
					brushColor: '#e58e45',
					toast: {
						id: Date.now(),
						message: `Active on "${existing.name}" (excluded from exports, guides AI)`,
						tone: 'info'
					}
				}
			}
			targetId = makeId('guide')
			const guideCount = doc.layers.filter((l) => l.isAiGuide).length
			const name = guideCount === 0 ? 'AI Guide' : `AI Guide ${guideCount + 1}`
			return {
				...updateActiveDoc(s, (d) => {
					const layer: Layer = {
						id: targetId,
						name,
						kind: 'raster',
						visible: true,
						locked: false,
						opacity: 0.92,
						blendMode: 'normal',
						x: 0,
						y: 0,
						width: d.width,
						height: d.height,
						scaleX: 1,
						scaleY: 1,
						rotation: 0,
						zDepth: 0.95,
						isAiGuide: true,
						colorTag: 'amber',
						maskInverted: false,
						maskFeather: 0,
						adjustments: { ...DEFAULT_ADJUSTMENTS },
						perception: {}
					}
					return pushDocHistory(
						{ ...d, layers: [...d.layers, layer], selectedLayerId: targetId },
						'Add AI Guide Layer',
						'layer'
					)
				}),
				selectedLayerIds: [targetId],
				layerEditTarget: 'content',
				activeTool: 'paint',
				brushColor: '#e58e45',
				toast: {
					id: Date.now(),
					message: 'Created AI Guide layer (draw arrows, shapes, or text — excluded from exports)',
					tone: 'info'
				}
			}
		})
		return targetId
	},

	toggleLayerAiGuide: (layerId) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === layerId)
				if (!target) return doc
				const nextGuide = !target.isAiGuide
				const nextDoc: StudioDocument = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === layerId
							? {
									...l,
									isAiGuide: nextGuide || undefined,
									colorTag:
										nextGuide && (!l.colorTag || l.colorTag === 'none') ? 'amber' : l.colorTag
								}
							: l
					),
					modifiedAt: Date.now()
				}
				return pushDocHistory(nextDoc, nextGuide ? 'Mark as AI Guide' : 'Unmark AI Guide', 'layer')
			})
		),

	addVectorPathLayer: (params) => {
		const id = makeId('path')
		const reframed = reframeVectorPathBounds(params.path, params.x, params.y, params.strokeWidth)
		const shapeSpec: VectorShapeSpec = {
			kind: 'path',
			width: reframed.width,
			height: reframed.height,
			fillColor: params.fillColor,
			fillOpacity: params.fillOpacity,
			strokeColor: params.strokeColor,
			strokeWidth: params.strokeWidth,
			path: reframed.path
		}
		const svgMarkup = buildVectorShapeSvg(shapeSpec)
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				const pathNum = doc.layers.filter((l) => l.shapeSpec?.kind === 'path').length + 1
				const layer: Layer = {
					id,
					name: params.name ?? `Path ${pathNum}`,
					kind: 'svg',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x: reframed.x,
					y: reframed.y,
					width: reframed.width,
					height: reframed.height,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					svgMarkup,
					shapeSpec,
					enabledModules: ['shape'],
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				return pushDocHistory(
					{ ...doc, layers: [...doc.layers, layer], selectedLayerId: id },
					'Draw Vector Path',
					'layer'
				)
			}),
			selectedLayerIds: [id],
			focusedLayerModule: 'shape'
		}))
		return id
	},

	updateVectorPathSpec: (layerId, path, opts) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const existing = doc.layers.find((l) => l.id === layerId)
			if (!existing?.shapeSpec) return {}
			const cur = existing.shapeSpec
			const shouldReframe = opts?.reframe !== false
			const reframed = shouldReframe
				? reframeVectorPathBounds(path, existing.x, existing.y, cur.strokeWidth)
				: {
						path,
						x: existing.x,
						y: existing.y,
						width: cur.width,
						height: cur.height
					}
			const nextSpec: VectorShapeSpec = {
				...cur,
				kind: 'path',
				width: reframed.width,
				height: reframed.height,
				path: reframed.path
			}
			const svgMarkup = buildVectorShapeSvg(nextSpec)
			return updateActiveDoc(s, (d) => {
				const nextDoc: StudioDocument = {
					...d,
					layers: d.layers.map((l) =>
						l.id === layerId
							? {
									...l,
									x: reframed.x,
									y: reframed.y,
									width: reframed.width,
									height: reframed.height,
									shapeSpec: nextSpec,
									svgMarkup
								}
							: l
					),
					modifiedAt: Date.now()
				}
				return opts?.commit
					? pushDocHistory(nextDoc, opts.label ?? 'Edit Vector Nodes', 'layer')
					: nextDoc
			})
		}),

	convertLayerShapeToPath: (layerId) => {
		let converted = false
		set((s) => {
			const doc = getActiveDocument(s)
			const existing = doc.layers.find((l) => l.id === layerId)
			if (!existing?.shapeSpec) return {}
			if (existing.shapeSpec.kind === 'path' && existing.shapeSpec.path) {
				converted = true
				return {}
			}
			const path = convertShapeSpecToPath(existing.shapeSpec)
			const nextSpec: VectorShapeSpec = {
				...existing.shapeSpec,
				kind: 'path',
				path
			}
			converted = true
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) =>
							l.id === layerId
								? { ...l, shapeSpec: nextSpec, svgMarkup: buildVectorShapeSvg(nextSpec) }
								: l
						),
						modifiedAt: Date.now()
					},
					'Convert to Vector Path',
					'layer'
				)
			)
		})
		return converted
	},

	applyVectorBoolean: (op, explicitLayerIds) => {
		let createdId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const targetIds = new Set(
				explicitLayerIds && explicitLayerIds.length >= 2
					? explicitLayerIds
					: normalizeSelectedIds(
							doc.layers.map((l) => l.id),
							s.selectedLayerIds,
							doc.selectedLayerId
						)
			)
			const ordered = doc.layers.filter((l) => targetIds.has(l.id) && Boolean(l.shapeSpec))
			if (ordered.length < 2) {
				return {
					toast: {
						id: Date.now(),
						message: 'Select at least 2 vector shape/path layers for Pathfinder booleans',
						tone: 'info'
					}
				}
			}
			const baseStyle = ordered[0]!.shapeSpec!
			const res = computeLayersVectorBoolean(ordered, op, baseStyle.strokeWidth)
			if (!res) {
				return {
					toast: {
						id: Date.now(),
						message: 'Boolean result is empty (shapes do not overlap for this operation)',
						tone: 'info'
					}
				}
			}

			const id = makeId('bool')
			createdId = id
			const shapeSpec: VectorShapeSpec = {
				...baseStyle,
				kind: 'path',
				width: res.width,
				height: res.height,
				path: res.path
			}
			const opNames: Record<VectorBooleanOp, string> = {
				unite: 'Unite',
				subtract: 'Subtract',
				intersect: 'Intersect',
				exclude: 'Exclude'
			}
			const mergedLayer: Layer = {
				...ordered[ordered.length - 1]!,
				id,
				name: `${opNames[op]} Path`,
				kind: 'svg',
				x: res.x,
				y: res.y,
				width: res.width,
				height: res.height,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				shapeSpec,
				svgMarkup: buildVectorShapeSvg(shapeSpec)
			}

			const removeIds = new Set(ordered.map((l) => l.id))
			const insertAt = doc.layers.findIndex((l) => l.id === ordered[ordered.length - 1]!.id)
			const kept: Layer[] = []
			let inserted = false
			for (let i = 0; i < doc.layers.length; i++) {
				if (i === insertAt && !inserted) {
					kept.push(mergedLayer)
					inserted = true
				}
				if (!removeIds.has(doc.layers[i]!.id)) {
					kept.push(doc.layers[i]!)
				}
			}
			if (!inserted) kept.push(mergedLayer)

			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: kept,
							selectedLayerId: id,
							modifiedAt: Date.now()
						},
						`Pathfinder: ${opNames[op]}`,
						'layer'
					)
				),
				selectedLayerIds: [id],
				selectedNodeIds: []
			}
		})
		return createdId
	},

	addLayerModule: (layerId, mod) =>
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				let changed = false
				const layers = doc.layers.map((l) => {
					if (l.id !== layerId) return l
					const cur = l.enabledModules ?? []
					if (cur.includes(mod)) return l
					changed = true
					return { ...l, enabledModules: [...cur, mod] }
				})
				const nextDoc = {
					...doc,
					selectedLayerId: layerId,
					layers,
					modifiedAt: Date.now()
				}
				return changed ? pushDocHistory(nextDoc, `Enable ${mod}`, 'layer') : nextDoc
			}),
			rightPanelOpen: true,
			inspectorTab: 'layer',
			focusedLayerModule: mod
		})),

	removeLayerModule: (layerId, mod) =>
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				const nextLayers = doc.layers.map((l) => {
					if (l.id !== layerId) return l
					const nextModules = (l.enabledModules ?? []).filter((m) => m !== mod)
					let nextAdj = l.adjustments
					if (mod === 'tone') {
						nextAdj = {
							...l.adjustments,
							exposure: 0,
							contrast: 0,
							saturation: 0,
							temperature: 0,
							tint: 0,
							vignette: 0
						}
					} else if (mod === 'darkroom') {
						nextAdj = {
							...l.adjustments,
							highlights: 0,
							shadows: 0,
							whites: 0,
							blacks: 0,
							clarity: 0,
							dehaze: 0
						}
					} else if (mod === 'wheels') {
						nextAdj = {
							...l.adjustments,
							shadowTint: [0, 0],
							midtoneTint: [0, 0],
							highlightTint: [0, 0]
						}
					}
					return {
						...l,
						enabledModules: nextModules,
						adjustments: nextAdj,
						...(mod === 'mask' ? { maskDataUrl: undefined, maskFeather: 0 } : {}),
						...(mod === 'effects' ? { effects: undefined } : {})
					}
				})
				const nextDoc: StudioDocument = {
					...doc,
					layers: nextLayers,
					...(mod === 'print-fx' ? { postFx: { ...DEFAULT_POST_FX } } : {})
				}
				return pushDocHistory(nextDoc, `Remove ${mod}`, 'layer')
			}),
			activeOpCard: s.activeOpCard === mod ? null : s.activeOpCard,
			focusedLayerModule: s.focusedLayerModule === mod ? null : s.focusedLayerModule
		})),

	updateVectorShapeSpec: (layerId, patch, commit) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const existing = doc.layers.find((l) => l.id === layerId)
			if (!existing?.shapeSpec) return s
			const cur = existing.shapeSpec
			const nextSpec: VectorShapeSpec = {
				...cur,
				...patch,
				width: Math.max(8, Math.round(patch.width ?? cur.width)),
				height: Math.max(8, Math.round(patch.height ?? cur.height))
			}
			const unchanged =
				cur.kind === nextSpec.kind &&
				cur.width === nextSpec.width &&
				cur.height === nextSpec.height &&
				cur.fillColor === nextSpec.fillColor &&
				cur.fillOpacity === nextSpec.fillOpacity &&
				cur.fillColor2 === nextSpec.fillColor2 &&
				cur.useGradient === nextSpec.useGradient &&
				cur.gradientAngle === nextSpec.gradientAngle &&
				JSON.stringify(cur.patternFill ?? null) === JSON.stringify(nextSpec.patternFill ?? null) &&
				JSON.stringify(cur.path ?? null) === JSON.stringify(nextSpec.path ?? null) &&
				cur.strokeColor === nextSpec.strokeColor &&
				cur.strokeWidth === nextSpec.strokeWidth &&
				cur.cornerRadius === nextSpec.cornerRadius &&
				cur.sides === nextSpec.sides
			if (unchanged && !commit) return s
			return updateActiveDoc(s, (d) => {
				const nextDoc: StudioDocument = {
					...d,
					layers: d.layers.map((l) =>
						l.id === layerId
							? {
									...l,
									shapeSpec: nextSpec,
									width: nextSpec.width,
									height: nextSpec.height,
									svgMarkup: unchanged ? l.svgMarkup : buildVectorShapeSvg(nextSpec)
								}
							: l
					),
					modifiedAt: Date.now()
				}
				return commit ? pushDocHistory(nextDoc, 'Edit Shape', 'layer') : nextDoc
			})
		}),

	selectLayer: (id) =>
		set((s) => {
			const curDoc = getActiveDocument(s)
			const switchedLayer = curDoc.selectedLayerId !== id
			const nextLayer = id ? curDoc.layers.find((l) => l.id === id) : null
			const nextTarget = !switchedLayer && nextLayer?.maskDataUrl ? s.layerEditTarget : 'content'
			return {
				...updateActiveDoc(s, (doc) => ({ ...doc, selectedLayerId: id })),
				selectedLayerIds: id ? [id] : [],
				layerEditTarget: nextTarget,
				...(s.viewChannel === 'mask' && !nextLayer?.maskDataUrl
					? { viewChannel: 'composite' as const }
					: {})
			}
		}),

	toggleLayerSelection: (id) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const allIds = doc.layers.map((l) => l.id)
			const { ids, primaryId } = toggleSelectionId(
				allIds,
				s.selectedLayerIds,
				doc.selectedLayerId,
				id
			)
			return {
				...updateActiveDoc(s, (d) => ({ ...d, selectedLayerId: primaryId })),
				selectedLayerIds: ids
			}
		}),

	selectLayerRange: (targetId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const allIds = doc.layers.map((l) => l.id)
			const { ids, primaryId } = computeRangeSelection(allIds, doc.selectedLayerId, targetId)
			if (ids.length === 0) return {}
			return {
				...updateActiveDoc(s, (d) => ({ ...d, selectedLayerId: primaryId })),
				selectedLayerIds: ids
			}
		}),

	setSelectedLayerIds: (ids, primaryId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const allIds = doc.layers.map((l) => l.id)
			const normalized = normalizeSelectedIds(allIds, ids, null)
			const nextPrimary =
				primaryId && normalized.includes(primaryId)
					? primaryId
					: (normalized[normalized.length - 1] ?? null)
			return {
				...updateActiveDoc(s, (d) => ({ ...d, selectedLayerId: nextPrimary })),
				selectedLayerIds: normalized
			}
		}),

	selectAllLayers: () =>
		set((s) => {
			const doc = getActiveDocument(s)
			const allIds = doc.layers.map((l) => l.id)
			const nextPrimary =
				doc.selectedLayerId && allIds.includes(doc.selectedLayerId)
					? doc.selectedLayerId
					: (allIds[allIds.length - 1] ?? null)
			return {
				...updateActiveDoc(s, (d) => ({ ...d, selectedLayerId: nextPrimary })),
				selectedLayerIds: allIds
			}
		}),

	addRasterLayer: ({ name, srcDataUrl, width, height, x = 0, y = 0 }) =>
		set((s) => {
			const active = s.documents.find((d) => d.id === s.activeDocId)
			const adaptEmpty = Boolean(active && active.layers.length === 0 && width > 0 && height > 0)
			const layerIdCreated = makeId('layer')
			const nextDocs = updateActiveDoc(s, (doc) => {
				const layer: Layer = {
					id: layerIdCreated,
					name,
					kind: 'raster',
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
					zDepth: 0.3,
					srcDataUrl,
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				const nextDoc: StudioDocument = {
					...doc,
					...(adaptEmpty
						? {
								width,
								height,
								aspectRatio: pickClosestAspectRatio(width, height).aspectRatio
							}
						: {}),
					layers: [...doc.layers, layer],
					selectedLayerId: layer.id
				}
				return pushDocHistory(nextDoc, `Add ${name}`, 'import')
			})
			return adaptEmpty
				? { ...nextDocs, selectedLayerIds: [layerIdCreated], fitRequestSeq: s.fitRequestSeq + 1 }
				: { ...nextDocs, selectedLayerIds: [layerIdCreated] }
		}),

	addTextLayer: (text = 'IMAGELAB') =>
		set((s) => {
			const layerId = makeId('text')
			return {
				...updateActiveDoc(s, (doc) => {
					const w = Math.round(doc.width * 0.7)
					const h = Math.round(doc.height * 0.2)
					const layer: Layer = {
						id: layerId,
						name: `Text: ${text.slice(0, 14)}`,
						kind: 'text',
						visible: true,
						locked: false,
						opacity: 1,
						blendMode: 'normal',
						x: Math.round((doc.width - w) * 0.5),
						y: Math.round((doc.height - h) * 0.5),
						width: w,
						height: h,
						scaleX: 1,
						scaleY: 1,
						rotation: 0,
						zDepth: 0.15,
						maskInverted: false,
						maskFeather: 0,
						textStyle: {
							text,
							fontFamily: 'DM Serif Display',
							fontSize: Math.round(doc.height * 0.09),
							fontWeight: 400,
							italic: false,
							letterSpacing: 2,
							lineHeight: 1.1,
							color: '#eaecef',
							align: 'center',
							shadowBlur: 0,
							shadowColor: '#000000',
							shadowOffsetX: 0,
							shadowOffsetY: 0
						},
						adjustments: { ...DEFAULT_ADJUSTMENTS },
						perception: {}
					}
					const nextDoc = {
						...doc,
						layers: [...doc.layers, layer],
						selectedLayerId: layer.id
					}
					return pushDocHistory(nextDoc, 'Add Text Layer', 'text')
				}),
				selectedLayerIds: [layerId]
			}
		}),

	updateLayer: (id, patch, recordHistory = false, label = 'Edit Layer') =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, label, 'layer') : nextDoc
			})
		),

	updateLayerAdjustments: (id, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === id ? { ...l, adjustments: { ...l.adjustments, ...patch } } : l
					),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Color Adjust', 'layer') : nextDoc
			})
		),

	updateTextStyle: (id, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === id && l.textStyle
							? {
									...l,
									textStyle: { ...l.textStyle, ...patch },
									name: patch.text ? `Text: ${patch.text.slice(0, 14)}` : l.name
								}
							: l
					),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Edit Text', 'text') : nextDoc
			})
		),

	deleteLayer: (id) => {
		get().deleteLayers([id])
	},

	deleteLayers: (ids) => {
		const targetSet = new Set(ids)
		let deletedCount = 0
		set((s) => {
			let nextSelIds = s.selectedLayerIds
			const nextDocs = updateActiveDoc(s, (doc) => {
				const remaining = doc.layers.filter((l) => {
					if (targetSet.has(l.id) && !l.locked) {
						deletedCount++
						return false
					}
					return true
				})
				if (deletedCount === 0) return doc
				const remIds = remaining.map((l) => l.id)
				const nextPrimary =
					doc.selectedLayerId && remIds.includes(doc.selectedLayerId)
						? doc.selectedLayerId
						: (remaining[remaining.length - 1]?.id ?? null)
				nextSelIds = normalizeSelectedIds(remIds, s.selectedLayerIds, nextPrimary)
				return pushDocHistory(
					{ ...doc, layers: remaining, selectedLayerId: nextPrimary },
					deletedCount > 1 ? `Delete ${deletedCount} Layers` : 'Delete Layer',
					'layer'
				)
			})
			return { ...nextDocs, selectedLayerIds: nextSelIds }
		})
		return deletedCount
	},

	duplicateLayer: (id) => {
		get().duplicateLayers([id])
	},

	duplicateLayers: (ids) =>
		set((s) => {
			const selSet = new Set(ids)
			let copiedIds: string[] = []
			let nextPrimary: string | null = null
			const nextDocs = updateActiveDoc(s, (doc) => {
				const toCopy = doc.layers.filter((l) => selSet.has(l.id))
				if (toCopy.length === 0) return doc
				let maxIdx = -1
				for (let i = 0; i < doc.layers.length; i++) {
					if (selSet.has(doc.layers[i].id)) maxIdx = i
				}
				const copies = toCopy.map((orig) => {
					const copy = structuredClone(orig)
					copy.id = makeId('layer')
					copy.name = `${copy.name} Copy`
					copy.x += 16
					copy.y += 16
					return copy
				})
				copiedIds = copies.map((c) => c.id)
				nextPrimary = copiedIds[copiedIds.length - 1] ?? null
				const nextLayers = [...doc.layers]
				nextLayers.splice(maxIdx + 1, 0, ...copies)
				return pushDocHistory(
					{ ...doc, layers: nextLayers, selectedLayerId: nextPrimary },
					copies.length > 1 ? `Duplicate ${copies.length} Layers` : `Duplicate ${copies[0].name}`,
					'layer'
				)
			})
			return copiedIds.length > 0 ? { ...nextDocs, selectedLayerIds: copiedIds } : nextDocs
		}),

	copyLayerToDocument: (sourceDocId, layerId, targetDocId, targetX, targetY) => {
		let createdId: string | null = null
		set((s) => {
			if (sourceDocId === targetDocId) return {}
			const srcDoc = s.documents.find((d) => d.id === sourceDocId)
			const dstDoc = s.documents.find((d) => d.id === targetDocId)
			if (!srcDoc || !dstDoc) return {}
			const srcLayer = srcDoc.layers.find((l) => l.id === layerId)
			if (!srcLayer) return {}

			const { clone, nextDst } = cloneLayerForDocument(srcLayer, dstDoc, targetX, targetY)
			createdId = clone.id
			return {
				documents: s.documents.map((d) => (d.id === targetDocId ? nextDst : d)),
				activeDocId: targetDocId,
				selectedLayerIds: [clone.id],
				toast: {
					id: Date.now(),
					message: `Copied "${srcLayer.name}" to ${dstDoc.name}`,
					tone: 'success'
				}
			}
		})
		return createdId
	},

	addTextLayerAt: (x, y, text = 'IMAGELAB') => {
		const id = makeId('text')
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const w = Math.round(doc.width * 0.55)
				const h = Math.round(doc.height * 0.16)
				const layer: Layer = {
					id,
					name: `Text: ${text.slice(0, 14)}`,
					kind: 'text',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x: Math.round(x - w * 0.5),
					y: Math.round(y - h * 0.5),
					width: w,
					height: h,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.15,
					maskInverted: false,
					maskFeather: 0,
					textStyle: {
						text,
						fontFamily: 'DM Serif Display',
						fontSize: Math.max(24, Math.round(doc.height * 0.08)),
						fontWeight: 400,
						italic: false,
						letterSpacing: 2,
						lineHeight: 1.1,
						color: '#eaecef',
						align: 'center',
						shadowBlur: 0,
						shadowColor: '#000000',
						shadowOffsetX: 0,
						shadowOffsetY: 0
					},
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				return pushDocHistory(
					{ ...doc, layers: [...doc.layers, layer], selectedLayerId: layer.id },
					'Add Text Layer',
					'text'
				)
			})
		)
		return id
	},

	soloLayer: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const othersVisible = doc.layers.some((l) => l.id !== id && l.visible)
				const nextLayers = doc.layers.map((l) => ({
					...l,
					visible: othersVisible ? l.id === id : true
				}))
				return {
					...doc,
					layers: nextLayers,
					selectedLayerId: id,
					modifiedAt: Date.now()
				}
			})
		),

	flipLayer: (id, axis) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextLayers = doc.layers.map((l) =>
					l.id === id
						? {
								...l,
								scaleX: axis === 'h' ? -l.scaleX : l.scaleX,
								scaleY: axis === 'v' ? -l.scaleY : l.scaleY
							}
						: l
				)
				return pushDocHistory(
					{ ...doc, layers: nextLayers },
					axis === 'h' ? 'Flip Horizontal' : 'Flip Vertical',
					'layer'
				)
			})
		),

	flipLayers: (ids, axis) =>
		set((s) => {
			const selSet = new Set(ids)
			return updateActiveDoc(s, (doc) => {
				let changed = false
				const nextLayers = doc.layers.map((l) => {
					if (!selSet.has(l.id) || l.locked) return l
					changed = true
					return {
						...l,
						scaleX: axis === 'h' ? -l.scaleX : l.scaleX,
						scaleY: axis === 'v' ? -l.scaleY : l.scaleY
					}
				})
				if (!changed) return doc
				return pushDocHistory(
					{ ...doc, layers: nextLayers },
					axis === 'h' ? 'Flip Horizontal' : 'Flip Vertical',
					'layer'
				)
			})
		}),

	centerLayer: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextLayers = doc.layers.map((l) => {
					if (l.id !== id) return l
					const w = l.width * Math.abs(l.scaleX)
					const h = l.height * Math.abs(l.scaleY)
					return {
						...l,
						x: Math.round((doc.width - w) * 0.5),
						y: Math.round((doc.height - h) * 0.5)
					}
				})
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Center Layer', 'layer')
			})
		),

	centerLayers: (ids) =>
		set((s) => {
			const selSet = new Set(ids)
			return updateActiveDoc(s, (doc) => {
				const targets = doc.layers.filter((l) => selSet.has(l.id) && !l.locked)
				if (targets.length === 0) return doc
				if (targets.length === 1) {
					const t = targets[0]
					const w = t.width * Math.abs(t.scaleX)
					const h = t.height * Math.abs(t.scaleY)
					const nextLayers = doc.layers.map((l) =>
						l.id === t.id
							? {
									...l,
									x: Math.round((doc.width - w) * 0.5),
									y: Math.round((doc.height - h) * 0.5)
								}
							: l
					)
					return pushDocHistory({ ...doc, layers: nextLayers }, 'Center Layer', 'layer')
				}
				let minX = Infinity
				let minY = Infinity
				let maxX = -Infinity
				let maxY = -Infinity
				for (const t of targets) {
					const w = t.width * Math.abs(t.scaleX)
					const h = t.height * Math.abs(t.scaleY)
					minX = Math.min(minX, t.x)
					minY = Math.min(minY, t.y)
					maxX = Math.max(maxX, t.x + w)
					maxY = Math.max(maxY, t.y + h)
				}
				const dx = Math.round(doc.width * 0.5 - (minX + maxX) * 0.5)
				const dy = Math.round(doc.height * 0.5 - (minY + maxY) * 0.5)
				const nextLayers = doc.layers.map((l) =>
					selSet.has(l.id) && !l.locked ? { ...l, x: l.x + dx, y: l.y + dy } : l
				)
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Center Layers', 'layer')
			})
		}),

	fitLayerToCanvas: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextLayers = doc.layers.map((l) => {
					if (l.id !== id) return l
					const scale = Math.min(doc.width / l.width, doc.height / l.height)
					const sgnX = l.scaleX < 0 ? -1 : 1
					const sgnY = l.scaleY < 0 ? -1 : 1
					const w = l.width * scale
					const h = l.height * scale
					return {
						...l,
						scaleX: sgnX * scale,
						scaleY: sgnY * scale,
						rotation: 0,
						x: Math.round((doc.width - w) * 0.5),
						y: Math.round((doc.height - h) * 0.5)
					}
				})
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Fit to Canvas', 'layer')
			})
		),

	nudgeLayer: (id, dx, dy) => {
		get().nudgeLayers([id], dx, dy)
	},

	nudgeLayers: (ids, dx, dy) =>
		set((s) => {
			const selSet = new Set(ids)
			return updateActiveDoc(s, (doc) => {
				let changed = false
				const nextLayers = doc.layers.map((l) => {
					if (!selSet.has(l.id) || l.locked) return l
					changed = true
					return { ...l, x: Math.round(l.x + dx), y: Math.round(l.y + dy) }
				})
				if (!changed) return doc
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Nudge Layer', 'layer')
			})
		}),

	updateLayersBatch: (patches, recordHistory = false, label = 'Edit Layers') =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				let changed = false
				const nextLayers = doc.layers.map((l) => {
					const p = patches[l.id]
					if (!p) return l
					changed = true
					return { ...l, ...p }
				})
				if (!changed) return doc
				const nextDoc = { ...doc, layers: nextLayers, modifiedAt: Date.now() }
				return recordHistory ? pushDocHistory(nextDoc, label, 'layer') : nextDoc
			})
		),

	rasterizeLayer: async (id, recordHistory = true) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === id)
		if (!target) return null
		if (target.kind === 'raster') return target
		if (target.locked) {
			st.showToast(`"${target.name}" is locked`, 'info')
			return null
		}
		const rendered = await rasterizeLayerToDataUrl(target)
		if (!rendered) return null
		const rasterized = buildRasterizedLayerRecord(
			target,
			rendered.dataUrl,
			rendered.width,
			rendered.height
		)
		set((cur) => ({
			...updateActiveDoc(cur, (d) => {
				const nextDoc: StudioDocument = {
					...d,
					layers: d.layers.map((l) => (l.id === id ? rasterized : l)),
					modifiedAt: Date.now()
				}
				return recordHistory
					? pushDocHistory(nextDoc, `Rasterize ${target.name}`, 'layer')
					: nextDoc
			})
		}))
		return rasterized
	},

	stampVectorShapeOnLayer: async (layerId, spec) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === layerId)
		if (!target || target.locked) {
			if (target?.locked) st.showToast(`"${target.name}" is locked`, 'info')
			return
		}
		const wasNonRaster = target.kind !== 'raster'
		const stamped = await stampVectorShapeOntoLayer(target, spec)
		if (!stamped) return
		const updated: Layer = {
			...buildRasterizedLayerRecord(target, stamped.dataUrl, stamped.width, stamped.height),
			x: stamped.x,
			y: stamped.y,
			scaleX: 1,
			scaleY: 1,
			rotation: 0
		}
		set((cur) => ({
			...updateActiveDoc(cur, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) => (l.id === layerId ? updated : l))
					},
					'Stamp Shape',
					'layer'
				)
			),
			...(wasNonRaster
				? {
						toast: {
							id: Date.now(),
							message: `Rasterized "${target.name}" & stamped shape · Ctrl+Z to undo`,
							tone: 'info'
						}
					}
				: {})
		}))
	},

	mergeLayerDown: async (id) => {
		const st = get()
		const doc = getActiveDocument(st)
		const idx = doc.layers.findIndex((l) => l.id === id)
		if (idx <= 0) {
			st.showToast('No layer below to merge into', 'info')
			return
		}
		const upper = doc.layers[idx]!
		const lower = doc.layers[idx - 1]!
		if (upper.locked || lower.locked) {
			st.showToast('Unlock both layers before merging', 'info')
			return
		}
		const merged = await mergeLayersToRaster([lower, upper])
		if (!merged) return
		set((cur) => ({
			...updateActiveDoc(cur, (d) => {
				const curIdx = d.layers.findIndex((l) => l.id === id)
				if (curIdx <= 0) return d
				const nextLayers = [...d.layers]
				nextLayers.splice(curIdx - 1, 2, merged)
				return pushDocHistory(
					{ ...d, layers: nextLayers, selectedLayerId: merged.id },
					'Merge Down',
					'layer'
				)
			}),
			selectedLayerIds: [merged.id],
			toast: { id: Date.now(), message: `Merged "${upper.name}" down`, tone: 'success' }
		}))
	},

	mergeSelectedLayers: async (ids) => {
		if (ids.length < 2) {
			if (ids.length === 1) await get().mergeLayerDown(ids[0]!)
			return
		}
		const st = get()
		const doc = getActiveDocument(st)
		const idSet = new Set(ids)
		const ordered = doc.layers.filter((l) => idSet.has(l.id))
		if (ordered.length < 2) return
		if (ordered.some((l) => l.locked)) {
			st.showToast('Unlock selected layers before merging', 'info')
			return
		}
		const merged = await mergeLayersToRaster(ordered)
		if (!merged) return
		set((cur) => ({
			...updateActiveDoc(cur, (d) => {
				let insertAt = -1
				const remaining: Layer[] = []
				for (const l of d.layers) {
					if (idSet.has(l.id)) {
						insertAt = remaining.length
					} else {
						remaining.push(l)
					}
				}
				if (insertAt < 0) return d
				remaining.splice(insertAt, 0, merged)
				return pushDocHistory(
					{ ...d, layers: remaining, selectedLayerId: merged.id },
					`Merge ${ordered.length} Layers`,
					'layer'
				)
			}),
			selectedLayerIds: [merged.id],
			toast: { id: Date.now(), message: `Merged ${ordered.length} layers`, tone: 'success' }
		}))
	},

	flattenVisibleLayers: (compositedDataUrl) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const hidden = doc.layers.filter((l) => !l.visible)
				const flat: Layer = {
					id: makeId('layer'),
					name: 'Flattened Composite',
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
					zDepth: 0.5,
					srcDataUrl: compositedDataUrl,
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				const nextLayers = [...hidden, flat]
				return pushDocHistory(
					{ ...doc, layers: nextLayers, selectedLayerId: flat.id },
					'Flatten Visible',
					'layer'
				)
			})
		),

	stampVisibleLayer: (compositedDataUrl) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const stamped: Layer = {
					id: makeId('layer'),
					name: 'Stamped Visible',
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
					zDepth: 0.5,
					srcDataUrl: compositedDataUrl,
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				return pushDocHistory(
					{ ...doc, layers: [...doc.layers, stamped], selectedLayerId: stamped.id },
					'Stamp Visible',
					'layer'
				)
			})
		),

	alignSelectedLayers: (op) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const ids = normalizeSelectedIds(
				doc.layers.map((l) => l.id),
				s.selectedLayerIds,
				doc.selectedLayerId
			)
			const patches = computeAlignedLayerPatches(doc.layers, ids, doc.width, doc.height, op)
			if (Object.keys(patches).length === 0) return s
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) => (patches[l.id] ? { ...l, ...patches[l.id] } : l))
					},
					'Align Layers',
					'layer'
				)
			)
		}),

	distributeSelectedLayers: (axis) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const ids = normalizeSelectedIds(
				doc.layers.map((l) => l.id),
				s.selectedLayerIds,
				doc.selectedLayerId
			)
			const patches = computeDistributedLayerPatches(doc.layers, ids, axis)
			if (Object.keys(patches).length === 0) return s
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) => (patches[l.id] ? { ...l, ...patches[l.id] } : l))
					},
					'Distribute Layers',
					'layer'
				)
			)
		}),

	setLayerSampling: (layerId, sampling) =>
		set((s) =>
			updateActiveDoc(s, (doc) =>
				pushDocHistory(
					{
						...doc,
						layers: doc.layers.map((l) =>
							l.id === layerId ? { ...l, pixelSampling: sampling } : l
						)
					},
					sampling === 'nearest' ? 'Pixel-Crisp Sampling' : 'Smooth Sampling',
					'layer'
				)
			)
		),

	applyLayerConversionResult: (layerId, result, outputMode = 'replace') => {
		const st = get()
		const doc = getActiveDocument(st)
		const idx = doc.layers.findIndex((l) => l.id === layerId)
		if (idx < 0 || result.layers.length === 0) return false
		const sourceLayer = doc.layers[idx]!
		const groupId = result.layers.length > 1 ? makeId('grp') : sourceLayer.groupId
		const nextLayersToInsert: Layer[] = result.layers.map((l, i) => ({
			...l,
			id:
				outputMode === 'replace' && i === 0 && result.layers.length === 1
					? sourceLayer.id
					: makeId('layer'),
			...(groupId ? { groupId } : {})
		}))
		const primaryId = nextLayersToInsert[nextLayersToInsert.length - 1]!.id
		const insertedIds = nextLayersToInsert.map((l) => l.id)

		set((cur) => ({
			...updateActiveDoc(cur, (d) => {
				const curIdx = d.layers.findIndex((l) => l.id === layerId)
				if (curIdx < 0) return d
				const updatedLayers =
					outputMode === 'replace'
						? [...d.layers.slice(0, curIdx), ...nextLayersToInsert, ...d.layers.slice(curIdx + 1)]
						: [
								...d.layers.slice(0, curIdx + 1),
								...nextLayersToInsert,
								...d.layers.slice(curIdx + 1)
							]
				const nextGroups =
					result.layers.length > 1 && groupId
						? [
								...(d.groups ?? []),
								{
									id: groupId,
									name: result.groupName ?? `${sourceLayer.name} (Converted)`,
									visible: true,
									locked: false,
									opacity: 1,
									collapsed: false
								}
							]
						: d.groups
				return pushDocHistory(
					{
						...d,
						layers: updatedLayers,
						...(nextGroups ? { groups: nextGroups } : {}),
						selectedLayerId: primaryId
					},
					result.historyLabel,
					'layer'
				)
			}),
			selectedLayerIds: insertedIds,
			selectedNodeIds: [],
			...(result.aiCostUsd
				? { sessionSpendUsd: Number((cur.sessionSpendUsd + result.aiCostUsd).toFixed(4)) }
				: {}),
			toast: { id: Date.now(), message: result.summary, tone: 'success' }
		}))
		return true
	},

	convertLayerType: async (layerId, options) => {
		const st = get()
		const doc = getActiveDocument(st)
		const layer = doc.layers.find((l) => l.id === layerId)
		if (!layer) return false
		if (layer.locked) {
			st.showToast(`"${layer.name}" is locked`, 'info')
			return false
		}
		try {
			const res: LayerConversionResult = await computeLayerConversion(
				layer,
				options,
				{ width: doc.width, height: doc.height },
				st.settings
			)
			return get().applyLayerConversionResult(layerId, res, options.outputMode ?? 'replace')
		} catch (err) {
			get().showToast(err instanceof Error ? err.message : 'Layer conversion failed', 'error')
			return false
		}
	},

	toggleLayerClip: (layerId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const idx = doc.layers.findIndex((l) => l.id === layerId)
			if (idx <= 0) {
				return {
					...s,
					toast: {
						id: Date.now(),
						message: 'Bottom layer cannot be clipped below',
						tone: 'info'
					}
				}
			}
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) =>
							l.id === layerId ? { ...l, clippedToBelow: !l.clippedToBelow } : l
						)
					},
					'Toggle Clipping Mask',
					'layer'
				)
			)
		}),

	toggleLayerAlphaLock: (layerId) =>
		set((s) =>
			updateActiveDoc(s, (doc) =>
				pushDocHistory(
					{
						...doc,
						layers: doc.layers.map((l) =>
							l.id === layerId ? { ...l, alphaLock: !l.alphaLock } : l
						)
					},
					'Toggle Alpha Lock',
					'layer'
				)
			)
		),

	addGuide: (axis, pos) => {
		const id = makeId('guide')
		set((s) =>
			updateActiveDoc(s, (doc) =>
				pushDocHistory(
					{
						...doc,
						guides: [...(doc.guides ?? []), { id, axis, pos: Math.round(pos) }],
						modifiedAt: Date.now()
					},
					'Add Guide',
					'layer'
				)
			)
		)
		return id
	},

	updateGuide: (id, pos) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				guides: (doc.guides ?? []).map((g) => (g.id === id ? { ...g, pos: Math.round(pos) } : g)),
				modifiedAt: Date.now()
			}))
		),

	removeGuide: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) =>
				pushDocHistory(
					{
						...doc,
						guides: (doc.guides ?? []).filter((g) => g.id !== id),
						modifiedAt: Date.now()
					},
					'Remove Guide',
					'layer'
				)
			)
		),

	clearGuides: () =>
		set((s) =>
			updateActiveDoc(s, (doc) =>
				(doc.guides?.length ?? 0) === 0
					? doc
					: pushDocHistory(
							{
								...doc,
								guides: [],
								modifiedAt: Date.now()
							},
							'Clear Guides',
							'layer'
						)
			)
		),

	cropDocumentCanvas: (rect) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const cropped = applyCanvasCrop(doc, rect)
				return pushDocHistory({ ...doc, ...cropped }, 'Crop Canvas', 'layer')
			})
		),

	resizeDocumentCanvas: (width, height) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const resized = applyCanvasResize(doc, width, height)
				return pushDocHistory({ ...doc, ...resized }, 'Resize Canvas', 'layer')
			})
		),

	setLayerColorTag: (layerId, tag) =>
		set((s) =>
			updateActiveDoc(s, (doc) =>
				pushDocHistory(
					{
						...doc,
						layers: doc.layers.map((l) => (l.id === layerId ? { ...l, colorTag: tag } : l))
					},
					'Tag Layer',
					'layer'
				)
			)
		),

	updatePostFx: (patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const next: StudioDocument = {
					...doc,
					postFx: { ...DEFAULT_POST_FX, ...(doc.postFx ?? {}), ...patch },
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(next, 'Print-FX Filter', 'relight') : next
			})
		),

	resetPostFx: () =>
		set((s) =>
			updateActiveDoc(s, (doc) =>
				pushDocHistory({ ...doc, postFx: { ...DEFAULT_POST_FX } }, 'Reset Print-FX', 'relight')
			)
		),

	groupSelectedLayers: () =>
		set((s) => {
			const doc = getActiveDocument(s)
			const ids = normalizeSelectedIds(
				doc.layers.map((l) => l.id),
				s.selectedLayerIds,
				doc.selectedLayerId
			)
			if (ids.length === 0) return s
			const idSet = new Set(ids)
			const existingCount = doc.groups?.length ?? 0
			const newGroup = {
				id: makeId('grp'),
				name: `Group ${existingCount + 1}`,
				visible: true,
				locked: false,
				opacity: 1,
				collapsed: false
			}
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						groups: [...(d.groups ?? []), newGroup],
						layers: d.layers.map((l) => (idSet.has(l.id) ? { ...l, groupId: newGroup.id } : l))
					},
					'Group Layers',
					'layer'
				)
			)
		}),

	ungroupLayers: (groupId) =>
		set((s) =>
			updateActiveDoc(s, (doc) =>
				pushDocHistory(
					{
						...doc,
						groups: (doc.groups ?? []).filter((g) => g.id !== groupId),
						layers: doc.layers.map((l) =>
							l.groupId === groupId ? { ...l, groupId: undefined } : l
						)
					},
					'Ungroup Layers',
					'layer'
				)
			)
		),

	updateGroup: (groupId, patch, recordHistory = true) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const next: StudioDocument = {
					...doc,
					groups: (doc.groups ?? []).map((g) => (g.id === groupId ? { ...g, ...patch } : g)),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(next, 'Edit Group', 'layer') : next
			})
		),

	toggleGroupCollapsed: (groupId) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				groups: (doc.groups ?? []).map((g) =>
					g.id === groupId ? { ...g, collapsed: !g.collapsed } : g
				)
			}))
		),

	commitHistory: (label, kind) =>
		set((s) => updateActiveDoc(s, (doc) => pushDocHistory(doc, label, kind))),

	moveLayerOrder: (id, direction) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const idx = doc.layers.findIndex((l) => l.id === id)
				if (idx < 0) return doc
				const target = direction === 'up' ? idx + 1 : idx - 1
				if (target < 0 || target >= doc.layers.length) return doc
				const nextLayers = [...doc.layers]
				const [item] = nextLayers.splice(idx, 1)
				nextLayers.splice(target, 0, item)
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Reorder Layer', 'layer')
			})
		),

	moveLayersOrder: (ids, direction) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextLayers = stepLayerBlockOrder(doc.layers, ids, direction)
				if (nextLayers === doc.layers) return doc
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Reorder Layers', 'layer')
			})
		),

	reorderLayerByIndex: (fromIdx, toIdx) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				if (
					fromIdx === toIdx ||
					fromIdx < 0 ||
					toIdx < 0 ||
					fromIdx >= doc.layers.length ||
					toIdx >= doc.layers.length
				) {
					return doc
				}
				const nextLayers = [...doc.layers]
				const [item] = nextLayers.splice(fromIdx, 1)
				nextLayers.splice(toIdx, 0, item)
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Reorder Layer', 'layer')
			})
		),

	reorderLayersToTarget: (ids, targetLayerId, pos) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextLayers = reorderLayerBlock(doc.layers, ids, targetLayerId, pos)
				if (nextLayers === doc.layers) return doc
				return pushDocHistory({ ...doc, layers: nextLayers }, 'Reorder Layers', 'layer')
			})
		),

	addLayerMask: (id, init = 'reveal') => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === id)
		if (!target) return
		if (target.locked) {
			st.showToast(`"${target.name}" is locked`, 'info')
			return
		}
		const useSelection = init === 'selection' && Boolean(st.activeSelection)
		const applyCreatedMask = (maskDataUrl: string | null) => {
			if (!maskDataUrl) return
			const isHideAll = init === 'hide'
			set((s) => ({
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							selectedLayerId: id,
							layers: d.layers.map((l) =>
								l.id === id
									? {
											...l,
											maskDataUrl,
											maskMode: 'opacity' as const,
											maskInverted: false,
											maskDisabled: false,
											maskDensity: 1,
											maskFeather: 0
										}
									: l
							)
						},
						useSelection
							? 'Selection → Layer Mask'
							: isHideAll
								? 'Add Mask (Hide All)'
								: 'Add Layer Mask',
						'mask'
					)
				),
				selectedLayerIds: [id],
				layerEditTarget: 'mask',
				focusedLayerModule: 'mask',
				maskBrushColor: isHideAll ? '#ffffff' : '#000000',
				maskBrushSecondaryColor: isHideAll ? '#000000' : '#ffffff',
				...(useSelection ? { activeSelection: null, smartObjectPins: [] } : {}),
				toast: {
					id: Date.now(),
					message: useSelection
						? 'Created layer mask from selection · Paint black to hide, white to reveal (X swaps)'
						: isHideAll
							? 'Added black layer mask (Hide All) · Paint white to reveal'
							: 'Added layer mask (Reveal All) · Paint black to hide, X swaps B/W',
					tone: 'success'
				}
			}))
		}

		if (useSelection && st.activeSelection?.maskDataUrl) {
			void buildSelectionMaskDataUrlAsync(st.activeSelection, target).then(applyCreatedMask)
			return
		}
		const maskDataUrl =
			useSelection && st.activeSelection
				? buildSelectionMaskDataUrl(st.activeSelection, target)
				: createSolidMaskDataUrl(target.width, target.height, init === 'hide' ? 'black' : 'white')
		applyCreatedMask(maskDataUrl)
	},

	toggleLayerMaskDisabled: (id) =>
		set((s) => {
			const curDoc = getActiveDocument(s)
			const target = curDoc.layers.find((l) => l.id === id)
			if (!target?.maskDataUrl) return s
			const nextDisabled = !target.maskDisabled
			return {
				...updateActiveDoc(s, (doc) =>
					pushDocHistory(
						{
							...doc,
							layers: doc.layers.map((l) =>
								l.id === id ? { ...l, maskDisabled: nextDisabled } : l
							)
						},
						nextDisabled ? 'Disable Layer Mask' : 'Enable Layer Mask',
						'mask'
					)
				),
				toast: {
					id: Date.now(),
					message: nextDisabled
						? 'Layer mask disabled (Shift+Click to re-enable)'
						: 'Layer mask enabled',
					tone: 'info'
				}
			}
		}),

	fillLayerMask: (id, fill) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === id)
		if (!target) return
		if (target.locked) {
			st.showToast(`"${target.name}" is locked`, 'info')
			return
		}
		const maskDataUrl = createSolidMaskDataUrl(target.width, target.height, fill)
		if (!maskDataUrl) return
		set((s) => ({
			...updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) =>
							l.id === id
								? {
										...l,
										maskDataUrl,
										maskMode: l.maskMode ?? 'opacity',
										maskInverted: false,
										maskDisabled: false
									}
								: l
						)
					},
					fill === 'white' ? 'Mask Reveal All' : 'Mask Hide All',
					'mask'
				)
			),
			toast: {
				id: Date.now(),
				message:
					fill === 'white' ? 'Mask filled white (Reveal All)' : 'Mask filled black (Hide All)',
				tone: 'info'
			}
		}))
	},

	applyLayerMask: async (id) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === id)
		if (!target?.maskDataUrl) return
		if (target.locked) {
			st.showToast(`"${target.name}" is locked`, 'info')
			return
		}
		if (target.maskMode === 'ai-edit') {
			st.showToast('Switch mask to Opacity Mask before applying to layer alpha', 'info')
			return
		}
		if (target.maskDisabled) {
			st.showToast('Enable layer mask before applying it', 'info')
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
		const bakedUrl = await bakeOpacityMaskIntoImageDataUrl(
			working.srcDataUrl,
			target.maskDataUrl,
			working.width,
			working.height,
			{
				inverted: target.maskInverted,
				featherPx: target.maskFeather,
				density: target.maskDensity
			}
		)
		if (!bakedUrl) return
		const finalLayer: Layer = {
			...working,
			srcDataUrl: bakedUrl,
			maskDataUrl: undefined,
			maskMode: undefined,
			maskInverted: false,
			maskFeather: 0,
			maskDisabled: undefined,
			maskDensity: undefined
		}
		set((s) => ({
			...updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) => (l.id === id ? finalLayer : l))
					},
					'Apply Layer Mask',
					'mask'
				)
			),
			layerEditTarget: 'content',
			maskRubylithOverlay: false,
			...(s.viewChannel === 'mask' ? { viewChannel: 'composite' as const } : {}),
			toast: {
				id: Date.now(),
				message: `Applied mask to "${target.name}" · Ctrl+Z to undo`,
				tone: 'success'
			}
		}))
	},

	loadMaskAsSelection: async (id) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === id)
		if (!target?.maskDataUrl) return
		const rawSel = await extractSelectionFromMaskDataUrl(target)
		const clamped = rawSel ? clampSelectionToCanvas(rawSel, doc.width, doc.height) : null
		if (!clamped) {
			st.showToast('Mask has no revealed area to select', 'info')
			return
		}
		set({
			activeSelection: clamped,
			toast: {
				id: Date.now(),
				message: `Loaded mask from "${target.name}" as selection`,
				tone: 'info'
			}
		})
	},

	clearLayerMask: (id) =>
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === id
							? {
									...l,
									maskDataUrl: undefined,
									maskMode: undefined,
									maskInverted: false,
									maskFeather: 0,
									maskDisabled: undefined,
									maskDensity: undefined
								}
							: l
					)
				}
				return pushDocHistory(nextDoc, 'Delete Mask', 'mask')
			}),
			layerEditTarget: 'content',
			maskRubylithOverlay: false,
			...(s.viewChannel === 'mask' ? { viewChannel: 'composite' as const } : {})
		})),

	invertLayerMask: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => (l.id === id ? { ...l, maskInverted: !l.maskInverted } : l))
				}
				return pushDocHistory(nextDoc, 'Invert Mask', 'mask')
			})
		)
})
