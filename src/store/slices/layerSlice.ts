import {
	arrangeArtboardsInDoc,
	createNextArtboardBeside,
	duplicateArtboardWithArtwork,
	getEffectiveArtboards,
	moveArtboardWithArtwork
} from '../../lib/artboards'
import { applyCanvasCrop, applyCanvasResize } from '../../lib/canvasCrop'
import { DEFAULT_ADJUSTMENTS, DEFAULT_POST_FX } from '../../lib/demoProjects'
import { snapshotFromDoc } from '../../lib/historyDelta'
import { makeId } from '../../lib/id'
import { computeAlignedLayerPatches, computeDistributedLayerPatches } from '../../lib/layerAlign'
import { computeLayerConversion, type LayerConversionResult } from '../../lib/layerConvert'
import { hasAnyNonDefaultAdjustments } from '../../lib/layerModules'
import {
	cleanFileLayerName,
	formatTextLayerName,
	nextCopyLayerName,
	nextDerivedLayerName,
	nextNumberedLayerName
} from '../../lib/layerNaming'
import {
	buildRasterizedLayerRecord,
	mergeLayersToRaster,
	rasterizeLayerToDataUrl,
	stampVectorShapeOntoLayer
} from '../../lib/layerRasterize'
import { bakeRasterLayerScale } from '../../lib/layerScaleBake'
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
	extractSelectionFromLayerAlpha,
	extractSelectionFromMaskDataUrl
} from '../../lib/maskOps'
import { pickClosestAspectRatio } from '../../lib/perceptionAlign'
import { DEFAULT_RAW_DEVELOP } from '../../lib/raw/rawFormats'
import { combineCanvasSelections } from '../../lib/selectionMask'
import {
	buildSelectionMaskDataUrl,
	buildSelectionMaskDataUrlAsync,
	clampSelectionToCanvas
} from '../../lib/selectionOps'
import {
	buildSmartContainerFromLayers,
	cloneSmartSourceIndependent,
	propagateSmartSourceUpdate,
	pruneUnusedSmartSources,
	renderSmartSourceToDataUrl,
	unpackSmartContainerLayers
} from '../../lib/smartContainer'
import type {
	Layer,
	SmartContainerSource,
	SmartEditFrame,
	StudioDocument,
	VectorBooleanOp,
	VectorPathSpec,
	VectorShapeBooleanOp,
	VectorShapeSpec
} from '../../lib/types'
import { computeLayersVectorBoolean } from '../../lib/vectorBoolean'
import { convertShapeSpecToPath, reframeVectorPathBounds } from '../../lib/vectorPath'
import { buildVectorShapeSvg } from '../../lib/vectorShapes'
import {
	appendShapeToVectorGroup,
	applyCornerRadiiToPath,
	applyEnvelopeToPath,
	applyEnvelopeToVectorNode,
	applySymbolSprayerStroke,
	applyTransformEachToLayer,
	applyVectorEffectsToPaths,
	ATELIER_GRAPH_PALETTE,
	breakSymbolSetLink,
	buildAutoWeaveIntertwine,
	buildDefaultArcTextPath,
	buildDefaultCircleTextPath,
	buildDefaultGraphSpec,
	buildEditableTargetCornerRadiiPatch,
	buildEditableTargetFillPaintPatch,
	buildEditableTargetMeshPatch,
	buildEditableTargetPathPatch,
	buildGraphBackdropEffects,
	buildGraphVectorScene,
	buildPathNodeFromBooleanResult,
	buildVectorGroupLayerFromArtboardNodes,
	buildVectorGroupLayerFromPieces,
	buildVectorPathFromLivePaintFace,
	cleanupVectorPath,
	collectVectorSceneLeafTargets,
	computeDocumentAdvancedPathfinder,
	computePathTightBounds,
	computeVectorNodeBounds,
	computeVectorTargetsBoolean,
	countVectorSceneLeaves,
	createCompoundShapeGroupLayer,
	createDefaultBlendSpineFromNodes,
	createDefaultPerspectiveGrid,
	createDefaultVectorMaskPath,
	createSymbolFromLayer,
	createTextOutlinesScene,
	createVectorGroupWithShape,
	DEFAULT_AREA_OPTIONS,
	dedupeVectorTargets,
	detachLiveContainerLink,
	ensureShapeSpecAppearance,
	expandCompoundShapeLayer,
	expandGraphScene,
	expandPerspectiveInScene,
	expandRepeatNodeToGroup,
	expandStrokeToPath,
	expandVectorBlendGroup,
	extractDocumentArrangementInputs,
	generateRemixBlobSymbol,
	getEffectiveSymbols,
	getLiveLinkDetachToast,
	groupNodesInScene,
	IDENTITY_MATRIX,
	invertMatrix,
	isVectorCapableLayer,
	isVectorGroupLayer,
	makeCompoundPathFromLayers,
	makeVectorClippingGroupFromLayers,
	mergeLayersIntoVectorGroup,
	multiplyMatrix,
	offsetVectorPath,
	patchGlyphTransform,
	primitiveNodeToPathSpec,
	projectVectorSceneToPerspectivePlane,
	pruneEmptyVectorGroups,
	recolorSymbolMasterScene,
	reframeVectorSceneLayer,
	releaseCompoundPathLayer,
	releasePerspectiveFromScene,
	releaseVectorClippingGroupLayer,
	remapLayerVectorColors,
	resolveActiveEditableVectorTarget,
	resolveEditableVectorTargetFromNode,
	resolveLayerVectorScene,
	reverseBlendSpine,
	sameVectorTarget,
	sceneToArtboardMatrix,
	scrubJoinOpenPaths,
	serializeVectorSceneToSvg,
	shapeSpecToVectorScene,
	sliceShapesWithKnifePolyline,
	splitBoundsIntoGridNodes,
	STARTER_GRAPHIC_STYLES,
	syncSymbolGroupScene,
	syncSymbolMasterToBrandKit,
	syncShapeSpecFromAppearance,
	syncVectorSceneLayerFields,
	toggleIntertwineByLasso,
	toggleIntertwineCrossingAtPoint,
	transformVectorPath,
	updateVectorNodeInScene,
	type VectorAppearance,
	type VectorBlendSpec,
	type VectorEnvelopeSpec,
	type VectorFillEntry,
	type VectorGradientMeshSpec,
	type VectorGraphicStyle,
	type VectorGroupNode,
	type VectorNode,
	type VectorPaint,
	type VectorPathNode,
	type VectorRepeatSpec,
	type VectorStrokeEntry,
	type VectorTargetRef
} from '../../lib/vector'
import {
	cloneClipboardLayersForDoc,
	createLayerClipboardPayload,
	readLayerClipboardFromStorage,
	serializeLayerClipboardPayload,
	writeLayerClipboardToStorage
} from '../../lib/layerClipboard'
import {
	getActiveDocument,
	getSelectedLayerIds,
	pushDocHistory,
	updateActiveDoc
} from '../studioHelpers'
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
	| 'addAdjustmentLayer'
	| 'extractAdjustmentsToLayer'
	| 'addAiGuideLayer'
	| 'addVectorGroupLayer'
	| 'toggleLayerAiGuide'
	| 'addVectorShapeLayer'
	| 'addVectorPathLayer'
	| 'updateVectorPathSpec'
	| 'convertLayerShapeToPath'
	| 'applyVectorBoolean'
	| 'expandCompoundShape'
	| 'commitShapeBuilderResult'
	| 'applyKnifeSlice'
	| 'makeCompoundPath'
	| 'releaseCompoundPath'
	| 'makeVectorClippingMask'
	| 'releaseVectorClippingMask'
	| 'updateLayerLiveCorners'
	| 'splitVectorLayerIntoGrid'
	| 'cleanupDocumentVectorPaths'
	| 'addVectorMask'
	| 'updateLayerVectorMask'
	| 'toggleLayerVectorMaskDisabled'
	| 'toggleLayerVectorMaskInverted'
	| 'setLayerVectorMaskFeather'
	| 'removeLayerVectorMask'
	| 'updateLayerVectorAppearance'
	| 'applyOffsetPathToLayer'
	| 'outlineLayerStroke'
	| 'expandLayerAppearance'
	| 'saveGraphicStyleFromLayer'
	| 'applyGraphicStyleToLayer'
	| 'deleteGraphicStyle'
	| 'recolorVectorLayers'
	| 'applyGlobalSwatchToSelectedVector'
	| 'updateLayerVectorFillPaint'
	| 'updateLayerGradientMesh'
	| 'makeVectorBlend'
	| 'updateVectorBlendSpec'
	| 'replaceVectorBlendSpine'
	| 'reverseVectorBlendSpine'
	| 'reverseVectorBlendOrder'
	| 'expandVectorBlend'
	| 'setLayerVectorRepeat'
	| 'expandLayerVectorRepeat'
	| 'setLayerVectorEnvelope'
	| 'expandLayerVectorEnvelope'
	| 'applyTransformEachToSelection'
	| 'commitLivePaintFace'
	| 'makeVectorIntertwine'
	| 'toggleIntertwineCrossing'
	| 'applyIntertwineLasso'
	| 'releaseVectorIntertwine'
	| 'applyScrubJoinAtStroke'
	| 'applyTracedVectorScene'
	| 'updateTextGlyphTransform'
	| 'resetTextGlyphTransform'
	| 'setTextLayoutMode'
	| 'updateTextPathOptions'
	| 'updateTextAreaOptions'
	| 'attachSelectedShapeAsTextPath'
	| 'createTextLayerOutlines'
	| 'saveLayerAsSymbol'
	| 'createRemixBlobSymbol'
	| 'deleteVectorSymbol'
	| 'renameVectorSymbol'
	| 'recolorVectorSymbolMaster'
	| 'syncVectorSymbolToBrandKit'
	| 'placeSymbolInstance'
	| 'applySymbolSprayerAtStroke'
	| 'breakSymbolLayerLink'
	| 'setActiveArtboardId'
	| 'addArtboard'
	| 'createArtboardRect'
	| 'updateArtboard'
	| 'moveArtboard'
	| 'duplicateArtboard'
	| 'deleteArtboard'
	| 'arrangeArtboards'
	| 'togglePerspectiveGrid'
	| 'setPerspectiveGridMode'
	| 'setPerspectiveActivePlane'
	| 'updatePerspectiveGrid'
	| 'resetPerspectiveGrid'
	| 'projectSelectedToPerspectivePlane'
	| 'releaseSelectedPerspective'
	| 'expandSelectedPerspective'
	| 'createVectorGraphLayer'
	| 'updateVectorGraphSpec'
	| 'syncVectorGraphToBrandKit'
	| 'expandVectorGraph'
	| 'stampVectorShapeOnLayer'
	| 'rasterizeLayer'
	| 'convertLayerType'
	| 'applyLayerConversionResult'
	| 'setLayerSampling'
	| 'wrapLayersInSmartContainer'
	| 'enterSmartContainer'
	| 'exitSmartContainer'
	| 'unpackSmartContainer'
	| 'makeSmartInstanceIndependent'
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
	| 'updateLayerRawDevelop'
	| 'resetLayerRawDevelop'
	| 'updateTextStyle'
	| 'deleteLayer'
	| 'deleteLayers'
	| 'duplicateLayer'
	| 'duplicateLayers'
	| 'copySelectedLayers'
	| 'cutSelectedLayers'
	| 'pasteCopiedLayers'
	| 'copyLayerToDocument'
	| 'soloLayer'
	| 'flipLayer'
	| 'flipLayers'
	| 'centerLayer'
	| 'centerLayers'
	| 'fitLayerToCanvas'
	| 'bakeLayerScale'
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
	| 'loadLayerPixelsAsSelection'
	| 'clearLayerMask'
	| 'invertLayerMask'
>

export function nextPaintLayerName(layers: ReadonlyArray<Pick<Layer, 'name'>>): string {
	return nextNumberedLayerName(layers, 'Layer')
}

export const createLayerSlice: StudioSliceCreator<LayerSlice> = (set, get) => ({
	addBlankPaintLayer: (opts) => {
		const id = makeId('layer')
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const layer: Layer = {
					id,
					name: opts?.name?.trim() || nextPaintLayerName(doc.layers),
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
				const nextLayers = [...doc.layers]
				if (opts?.insertAboveLayerId) {
					const idx = nextLayers.findIndex((l) => l.id === opts.insertAboveLayerId)
					if (idx >= 0) nextLayers.splice(idx + 1, 0, layer)
					else nextLayers.push(layer)
				} else {
					nextLayers.push(layer)
				}
				return pushDocHistory(
					{ ...doc, layers: nextLayers, selectedLayerId: id },
					'Add Paint Layer',
					'layer'
				)
			})
		)
		return id
	},

	addAdjustmentLayer: (opts) => {
		const id = makeId('adj')
		const st = get()
		const curDoc = getActiveDocument(st)
		const name = opts?.name?.trim() || nextNumberedLayerName(curDoc.layers, 'Adjustment')
		const baseLayer: Layer = {
			id,
			name,
			kind: 'adjustment',
			visible: true,
			locked: false,
			opacity: 1,
			blendMode: 'normal',
			x: 0,
			y: 0,
			width: curDoc.width,
			height: curDoc.height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0,
			zDepth: 0.5,
			...(opts?.clippedToBelow ? { clippedToBelow: true } : {}),
			enabledModules: ['tone', 'darkroom', 'wheels'],
			maskInverted: false,
			maskFeather: 0,
			adjustments: { ...DEFAULT_ADJUSTMENTS, ...(opts?.adjustments ?? {}) },
			perception: {}
		}

		// If an active selection exists, auto-mask the new Adjustment Layer to that selection (Photoshop parity)
		const sel = st.activeSelection
		const syncMask =
			sel && typeof document !== 'undefined' ? buildSelectionMaskDataUrl(sel, baseLayer) : undefined
		if (syncMask) {
			baseLayer.maskDataUrl = syncMask
			baseLayer.maskMode = 'opacity'
			baseLayer.maskDensity = 1
		}

		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				const selIdx = doc.selectedLayerId
					? doc.layers.findIndex((l) => l.id === doc.selectedLayerId)
					: -1
				const insertIdx = selIdx >= 0 ? selIdx + 1 : doc.layers.length
				const nextLayers = [...doc.layers]
				// Inherit parent group if inserted right above a grouped layer
				const refLayer = selIdx >= 0 ? doc.layers[selIdx] : undefined
				if (refLayer?.groupId) baseLayer.groupId = refLayer.groupId
				nextLayers.splice(insertIdx, 0, baseLayer)
				return pushDocHistory(
					{ ...doc, layers: nextLayers, selectedLayerId: id },
					`Add ${name}`,
					'layer'
				)
			}),
			selectedLayerIds: [id],
			layerEditTarget: 'content',
			inspectorTab: 'layer',
			rightPanelOpen: true,
			focusedLayerModule: 'tone'
		}))

		// Async refinement if activeSelection was a raster mask
		if (sel?.shape === 'mask' && sel.maskDataUrl && typeof document !== 'undefined') {
			void buildSelectionMaskDataUrlAsync(sel, baseLayer).then((asyncMask) => {
				if (!asyncMask) return
				set((s) =>
					updateActiveDoc(s, (doc) => ({
						...doc,
						layers: doc.layers.map((l) =>
							l.id === id
								? { ...l, maskDataUrl: asyncMask, maskMode: 'opacity', maskDensity: 1 }
								: l
						)
					}))
				)
			})
		}

		return id
	},

	extractAdjustmentsToLayer: (layerId) => {
		let createdId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const idx = doc.layers.findIndex((l) => l.id === layerId)
			if (idx < 0) return {}
			const src = doc.layers[idx]!
			if (src.kind === 'adjustment') return {}
			if (!hasAnyNonDefaultAdjustments(src.adjustments)) {
				return {
					toast: {
						id: Date.now(),
						message: 'Layer has no active adjustments to extract',
						tone: 'info'
					}
				}
			}
			const id = makeId('adj')
			createdId = id
			const adjLayer: Layer = {
				id,
				name: nextDerivedLayerName(src.name, 'Adjustment', doc.layers),
				kind: 'adjustment',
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
				zDepth: src.zDepth,
				clippedToBelow: true,
				...(src.groupId ? { groupId: src.groupId } : {}),
				enabledModules: ['tone', 'darkroom', 'wheels'],
				maskInverted: false,
				maskFeather: 0,
				adjustments: structuredClone(src.adjustments),
				perception: {}
			}
			return {
				...updateActiveDoc(s, (d) => {
					const curIdx = d.layers.findIndex((l) => l.id === layerId)
					if (curIdx < 0) return d
					const nextLayers = d.layers.map((l) =>
						l.id === layerId ? { ...l, adjustments: { ...DEFAULT_ADJUSTMENTS } } : l
					)
					nextLayers.splice(curIdx + 1, 0, adjLayer)
					return pushDocHistory(
						{ ...d, layers: nextLayers, selectedLayerId: id },
						'Extract Adjustment Layer',
						'layer'
					)
				}),
				selectedLayerIds: [id],
				inspectorTab: 'layer',
				rightPanelOpen: true,
				focusedLayerModule: 'tone',
				toast: {
					id: Date.now(),
					message: `Extracted adjustments to "${adjLayer.name}"`,
					tone: 'success'
				}
			}
		})
		return createdId
	},

	addVectorShapeLayer: (spec) => {
		let createdLayerId = makeId('layer')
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
			path: 'Path'
		}
		set((s) => {
			const curDoc = getActiveDocument(s)
			const isoLayer = s.vectorIsolation
				? curDoc.layers.find((l) => l.id === s.vectorIsolation!.layerId && !l.locked)
				: undefined
			const selLayer = curDoc.layers.find((l) => l.id === curDoc.selectedLayerId && !l.locked)
			const targetGroup =
				isoLayer ?? (selLayer && isVectorGroupLayer(selLayer) ? selLayer : undefined)

			// Choice A Adaptive Drawing:
			// 1. Focused inside an existing Vector Group (Isolation or selected Vector Group) -> append directly inside it
			if (targetGroup && !shapeSpec.patternFill) {
				const shapeName = labelMap[spec.kind]
				const targetSubGroupId =
					s.vectorIsolation?.layerId === targetGroup.id
						? s.vectorIsolation.groupPath[s.vectorIsolation.groupPath.length - 1]
						: undefined
				const appended = appendShapeToVectorGroup(
					targetGroup,
					{ ...shapeSpec, x: Math.round(spec.x), y: Math.round(spec.y) },
					shapeName,
					curDoc.brandKit,
					targetSubGroupId
				)
				if (appended) {
					createdLayerId = targetGroup.id
					return {
						...updateActiveDoc(s, (doc) =>
							pushDocHistory(
								{
									...doc,
									layers: doc.layers.map((l) => (l.id === targetGroup.id ? appended.layer : l)),
									selectedLayerId: targetGroup.id,
									modifiedAt: Date.now()
								},
								`Add ${shapeName} to ${targetGroup.name}`,
								'layer'
							)
						),
						selectedLayerIds: [targetGroup.id],
						selectedVectorTargets: [
							{ kind: 'node', layerId: targetGroup.id, nodeId: appended.nodeId }
						]
					}
				}
			}

			// 2. Explicit Group draw mode with no active Vector Group -> auto-create Vector Group N and draw inside it
			if (s.shapeDrawMode === 'group' && !shapeSpec.patternFill) {
				const shapeName = labelMap[spec.kind]
				const groupName = nextNumberedLayerName(curDoc.layers, 'Vector Group')
				const created = createVectorGroupWithShape(
					{ ...shapeSpec, x: Math.round(spec.x), y: Math.round(spec.y) },
					shapeName,
					groupName
				)
				if (created) {
					createdLayerId = created.layer.id
					return {
						...updateActiveDoc(s, (doc) =>
							pushDocHistory(
								{
									...doc,
									layers: [...doc.layers, created.layer],
									selectedLayerId: created.layer.id,
									modifiedAt: Date.now()
								},
								`Add ${shapeName}`,
								'layer'
							)
						),
						selectedLayerIds: [created.layer.id],
						selectedVectorTargets: [
							{ kind: 'node', layerId: created.layer.id, nodeId: created.nodeId }
						]
					}
				}
			}

			// 3. Default (Compose / Generate / Shoot with no Vector Group selected) -> calm standalone vector shape layer
			return {
				...updateActiveDoc(s, (doc) => {
					const layer: Layer = {
						id: createdLayerId,
						name: nextNumberedLayerName(doc.layers, labelMap[spec.kind]),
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
						srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`,
						shapeSpec,
						enabledModules: ['shape'],
						maskInverted: false,
						maskFeather: 0,
						adjustments: { ...DEFAULT_ADJUSTMENTS },
						perception: {}
					}
					return pushDocHistory(
						{ ...doc, layers: [...doc.layers, layer], selectedLayerId: createdLayerId },
						'Add Shape',
						'layer'
					)
				}),
				selectedLayerIds: [createdLayerId],
				selectedVectorTargets: [],
				focusedLayerModule: 'shape',
				activeOpCard: 'shape'
			}
		})
		return createdLayerId
	},

	addVectorGroupLayer: (name) => {
		const id = makeId('vgrp')
		set((s) => ({
			...updateActiveDoc(s, (doc) => {
				const w = Math.max(64, doc.width)
				const h = Math.max(64, doc.height)
				const scene = {
					version: 1 as const,
					viewBox: { x: 0, y: 0, width: w, height: h },
					root: {
						type: 'group' as const,
						id: makeId('vroot'),
						name: 'Vector Root',
						visible: true,
						locked: false,
						opacity: 1,
						blendMode: 'normal' as const,
						transform: IDENTITY_MATRIX,
						children: []
					},
					sourceKind: 'native' as const
				}
				const groupName = name?.trim() || nextNumberedLayerName(doc.layers, 'Vector Group')
				const layer: Layer = {
					id,
					name: groupName,
					kind: 'svg',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x: 0,
					y: 0,
					width: w,
					height: h,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					enabledModules: [],
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {},
					...syncVectorSceneLayerFields(scene)
				}
				return pushDocHistory(
					{
						...doc,
						layers: [...doc.layers, layer],
						selectedLayerId: id,
						modifiedAt: Date.now()
					},
					`Add "${groupName}"`,
					'layer'
				)
			}),
			selectedLayerIds: [id],
			selectedVectorTargets: []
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
			const name = nextNumberedLayerName(doc.layers, 'Guide')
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
		let createdLayerId = makeId('path')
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
		set((s) => {
			const curDoc = getActiveDocument(s)
			const isoLayer = s.vectorIsolation
				? curDoc.layers.find((l) => l.id === s.vectorIsolation!.layerId && !l.locked)
				: undefined
			const selLayer = curDoc.layers.find((l) => l.id === curDoc.selectedLayerId && !l.locked)
			const targetGroup =
				isoLayer ?? (selLayer && isVectorGroupLayer(selLayer) ? selLayer : undefined)

			if (targetGroup && params.name !== 'Work Path') {
				const pathName = params.name?.trim() || 'Path'
				const targetSubGroupId =
					s.vectorIsolation?.layerId === targetGroup.id
						? s.vectorIsolation.groupPath[s.vectorIsolation.groupPath.length - 1]
						: undefined
				const appended = appendShapeToVectorGroup(
					targetGroup,
					{ ...shapeSpec, x: reframed.x, y: reframed.y },
					pathName,
					curDoc.brandKit,
					targetSubGroupId
				)
				if (appended) {
					createdLayerId = targetGroup.id
					return {
						...updateActiveDoc(s, (doc) =>
							pushDocHistory(
								{
									...doc,
									layers: doc.layers.map((l) => (l.id === targetGroup.id ? appended.layer : l)),
									selectedLayerId: targetGroup.id,
									modifiedAt: Date.now()
								},
								`Draw Path in ${targetGroup.name}`,
								'layer'
							)
						),
						selectedLayerIds: [targetGroup.id],
						selectedVectorTargets: [
							{ kind: 'node', layerId: targetGroup.id, nodeId: appended.nodeId }
						]
					}
				}
			}

			if (s.shapeDrawMode === 'group' && params.name !== 'Work Path') {
				const pathName = params.name?.trim() || 'Path'
				const groupName = nextNumberedLayerName(curDoc.layers, 'Vector Group')
				const created = createVectorGroupWithShape(
					{ ...shapeSpec, x: reframed.x, y: reframed.y },
					pathName,
					groupName
				)
				if (created) {
					createdLayerId = created.layer.id
					return {
						...updateActiveDoc(s, (doc) =>
							pushDocHistory(
								{
									...doc,
									layers: [...doc.layers, created.layer],
									selectedLayerId: created.layer.id,
									modifiedAt: Date.now()
								},
								'Draw Vector Path',
								'layer'
							)
						),
						selectedLayerIds: [created.layer.id],
						selectedVectorTargets: [
							{ kind: 'node', layerId: created.layer.id, nodeId: created.nodeId }
						]
					}
				}
			}

			return {
				...updateActiveDoc(s, (doc) => {
					const layer: Layer = {
						id: createdLayerId,
						name: params.name?.trim() || nextNumberedLayerName(doc.layers, 'Path'),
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
						srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`,
						shapeSpec,
						enabledModules: ['shape'],
						maskInverted: false,
						maskFeather: 0,
						adjustments: { ...DEFAULT_ADJUSTMENTS },
						perception: {}
					}
					return pushDocHistory(
						{ ...doc, layers: [...doc.layers, layer], selectedLayerId: createdLayerId },
						'Draw Vector Path',
						'layer'
					)
				}),
				selectedLayerIds: [createdLayerId],
				selectedVectorTargets: [],
				focusedLayerModule: 'shape'
			}
		})
		return createdLayerId
	},

	updateVectorPathSpec: (layerId, path, opts) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const existing = doc.layers.find((l) => l.id === layerId)
			if (!existing || existing.locked) return {}
			if (existing.shapeSpec) {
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
			}

			if (existing.vectorScene) {
				const resolvedTarget = opts?.sceneNodeId
					? resolveEditableVectorTargetFromNode(existing, opts.sceneNodeId, doc.brandKit)
					: resolveActiveEditableVectorTarget(doc, s.selectedVectorTargets, s.vectorIsolation, {
							fallbackToFirstLeaf: true
						})
				if (
					!resolvedTarget ||
					resolvedTarget.kind !== 'scene-node' ||
					resolvedTarget.layer.id !== layerId
				) {
					return {}
				}
				const built = buildEditableTargetPathPatch(existing, resolvedTarget, path, {
					reframe: opts?.reframe !== false
				})
				if (!built) return {}
				const detachMsg = opts?.commit ? getLiveLinkDetachToast(built.detachedKind) : null
				return {
					...updateActiveDoc(s, (d) => {
						const nextDoc: StudioDocument = {
							...d,
							layers: d.layers.map((l) => (l.id === layerId ? { ...l, ...built.patch } : l)),
							modifiedAt: Date.now()
						}
						return opts?.commit
							? pushDocHistory(nextDoc, opts.label ?? 'Edit Vector Nodes', 'layer')
							: nextDoc
					}),
					...(detachMsg ? { toast: { id: Date.now(), message: detachMsg, tone: 'info' } } : {})
				}
			}

			return {}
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

	applyVectorBoolean: (op, explicitLayerIds, opts) => {
		let createdId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const opNames: Record<VectorBooleanOp, string> = {
				unite: 'Unite',
				subtract: 'Subtract',
				intersect: 'Intersect',
				exclude: 'Exclude',
				divide: 'Divide',
				trim: 'Trim',
				merge: 'Merge',
				crop: 'Crop',
				outline: 'Outline',
				'minus-back': 'Minus Back'
			}
			const isShapeModeOp = (v: VectorBooleanOp): v is VectorShapeBooleanOp =>
				v === 'unite' || v === 'subtract' || v === 'intersect' || v === 'exclude'

			const resolveTargets = (): { targets: VectorTargetRef[]; orderedLayers: Layer[] } => {
				if (!explicitLayerIds && s.selectedVectorTargets.length >= 2) {
					return { targets: s.selectedVectorTargets, orderedLayers: [] }
				}
				const targetIds = new Set(
					explicitLayerIds && explicitLayerIds.length >= 2
						? explicitLayerIds
						: normalizeSelectedIds(
								doc.layers.map((l) => l.id),
								s.selectedLayerIds,
								doc.selectedLayerId
							)
				)
				const ordered = doc.layers.filter(
					(l) => targetIds.has(l.id) && isVectorCapableLayer(l, doc.brandKit)
				)
				if (ordered.length === 1 && ordered[0]!.vectorScene) {
					const leaves = collectVectorSceneLeafTargets(ordered[0]!)
					if (leaves.length >= 2) {
						return { targets: leaves, orderedLayers: ordered }
					}
				}
				return {
					targets: ordered.map((l): VectorTargetRef => ({ kind: 'layer', layerId: l.id })),
					orderedLayers: ordered
				}
			}

			// 0A. Live Non-Destructive Compound Shape (Alt+Click on Unite/Subtract/Intersect/Exclude)
			if (opts?.compound && isShapeModeOp(op)) {
				const { orderedLayers } = resolveTargets()
				if (orderedLayers.length < 2) {
					return {
						toast: {
							id: Date.now(),
							message: 'Select at least 2 vector layers for a Compound Shape',
							tone: 'info'
						}
					}
				}
				const compoundLayer = createCompoundShapeGroupLayer(
					orderedLayers,
					doc.brandKit,
					op,
					nextNumberedLayerName(doc.layers, `${opNames[op]} (Compound)`)
				)
				if (!compoundLayer) return s
				createdId = compoundLayer.id
				const removeIds = new Set(orderedLayers.map((l) => l.id))
				const insertAt = doc.layers.findIndex(
					(l) => l.id === orderedLayers[orderedLayers.length - 1]!.id
				)
				const kept: Layer[] = []
				let inserted = false
				for (let i = 0; i < doc.layers.length; i++) {
					if (i === insertAt && !inserted) {
						kept.push(compoundLayer)
						inserted = true
					}
					if (!removeIds.has(doc.layers[i]!.id)) kept.push(doc.layers[i]!)
				}
				if (!inserted) kept.push(compoundLayer)
				return {
					...updateActiveDoc(s, (d) =>
						pushDocHistory(
							{ ...d, layers: kept, selectedLayerId: compoundLayer.id, modifiedAt: Date.now() },
							`Compound Shape: ${opNames[op]}`,
							'layer'
						)
					),
					selectedLayerIds: [compoundLayer.id],
					selectedVectorTargets: [],
					selectedNodeIds: [],
					toast: {
						id: Date.now(),
						message: `Live Compound Shape (${opNames[op]}) · Ctrl+Click children to adjust or Expand`,
						tone: 'success'
					}
				}
			}

			// 0B. Advanced Planar Pathfinder Ops (Divide / Trim / Merge / Crop / Outline / Minus Back)
			if (!isShapeModeOp(op)) {
				const { targets, orderedLayers } = resolveTargets()
				if (targets.length < 2) {
					return {
						toast: {
							id: Date.now(),
							message: 'Select at least 2 vector shapes or objects for Pathfinder',
							tone: 'info'
						}
					}
				}
				const pieces = computeDocumentAdvancedPathfinder(doc, targets, op)
				if (pieces.length === 0) {
					return {
						toast: {
							id: Date.now(),
							message: 'Pathfinder result is empty for the selected shapes',
							tone: 'info'
						}
					}
				}
				const template =
					orderedLayers[orderedLayers.length - 1] ??
					doc.layers.find((l) => l.id === targets[targets.length - 1]!.layerId)
				const resultLayer = buildVectorGroupLayerFromPieces(
					pieces,
					nextNumberedLayerName(doc.layers, opNames[op]),
					template
				)
				if (!resultLayer) return s
				createdId = resultLayer.id

				const consumedLayerIds = new Set(
					targets.filter((t) => t.kind === 'layer').map((t) => t.layerId)
				)
				const consumedNodesByLayer = new Map<string, Set<string>>()
				for (const t of targets) {
					if (t.kind === 'node') {
						const setIds = consumedNodesByLayer.get(t.layerId) ?? new Set<string>()
						setIds.add(t.nodeId)
						consumedNodesByLayer.set(t.layerId, setIds)
					}
				}
				const topTargetLayerId = targets[targets.length - 1]!.layerId
				const insertAt = doc.layers.findIndex((l) => l.id === topTargetLayerId)
				const nextLayers: Layer[] = []
				let inserted = false
				for (let i = 0; i < doc.layers.length; i++) {
					const l = doc.layers[i]!
					if (i === insertAt && !inserted) {
						nextLayers.push(resultLayer)
						inserted = true
					}
					if (consumedLayerIds.has(l.id)) continue
					const removeNids = consumedNodesByLayer.get(l.id)
					if (removeNids) {
						const baseScene = l.vectorScene ?? resolveLayerVectorScene(l, doc.brandKit)
						if (baseScene) {
							let pruned = baseScene
							for (const nid of removeNids) {
								pruned = updateVectorNodeInScene(pruned, nid, () => null)
							}
							pruned = { ...pruned, root: pruneEmptyVectorGroups(pruned.root) }
							if (countVectorSceneLeaves(pruned.root) > 0) {
								nextLayers.push(reframeVectorSceneLayer(l, pruned))
							}
							continue
						}
					}
					nextLayers.push(l)
				}
				if (!inserted) nextLayers.push(resultLayer)

				return {
					...updateActiveDoc(s, (d) =>
						pushDocHistory(
							{ ...d, layers: nextLayers, selectedLayerId: resultLayer.id, modifiedAt: Date.now() },
							`Pathfinder: ${opNames[op]}`,
							'layer'
						)
					),
					selectedLayerIds: [resultLayer.id],
					selectedVectorTargets: [],
					selectedNodeIds: [],
					toast: {
						id: Date.now(),
						message: `Pathfinder ${opNames[op]} · ${pieces.length} piece${pieces.length > 1 ? 's' : ''}`,
						tone: 'success'
					}
				}
			}

			// 1. Unified VectorTargetRef Pathfinder (supports sibling nodes inside 1 Vector Group, single VGRP leaves, AND cross-group Ctrl+Shift+Click!)
			const singleVgrpResolved =
				!explicitLayerIds && s.selectedVectorTargets.length < 2 ? resolveTargets() : null
			const nodeTargetsForBool: VectorTargetRef[] =
				!explicitLayerIds && s.selectedVectorTargets.length >= 2
					? s.selectedVectorTargets
					: singleVgrpResolved &&
						  singleVgrpResolved.targets.length >= 2 &&
						  singleVgrpResolved.targets.every((t) => t.kind === 'node')
						? singleVgrpResolved.targets
						: []
			if (nodeTargetsForBool.length >= 2) {
				const targets = nodeTargetsForBool
				const res = computeVectorTargetsBoolean(doc, targets, op)
				if (!res) {
					return {
						toast: {
							id: Date.now(),
							message: 'Boolean result is empty (shapes do not overlap for this operation)',
							tone: 'info'
						}
					}
				}

				const allNodesSameGroup =
					targets.every((t) => t.kind === 'node') &&
					new Set(targets.map((t) => t.layerId)).size === 1

				if (allNodesSameGroup) {
					const groupLayerId = targets[0]!.layerId
					const groupLayer = doc.layers.find((l) => l.id === groupLayerId)
					const baseScene = groupLayer
						? (groupLayer.vectorScene ?? resolveLayerVectorScene(groupLayer, doc.brandKit))
						: null
					if (groupLayer && baseScene && !groupLayer.locked) {
						const rootToArt = multiplyMatrix(
							sceneToArtboardMatrix(groupLayer, baseScene),
							baseScene.root.transform
						)
						const artToRoot = invertMatrix(rootToArt)
						if (artToRoot) {
							const artNode = buildPathNodeFromBooleanResult(res, opNames[op])
							const localNode = {
								...artNode,
								transform: multiplyMatrix(artToRoot, artNode.transform)
							}
							let pruned = baseScene
							for (const t of targets) {
								if (t.kind === 'node') {
									pruned = updateVectorNodeInScene(pruned, t.nodeId, () => null)
								}
							}
							const cleanedRoot = pruneEmptyVectorGroups(pruned.root)
							const nextScene = {
								...pruned,
								root: {
									...cleanedRoot,
									children: [...cleanedRoot.children, localNode]
								}
							}
							const updatedGroup = reframeVectorSceneLayer(groupLayer, nextScene)
							createdId = localNode.id
							return {
								...updateActiveDoc(s, (d) =>
									pushDocHistory(
										{
											...d,
											layers: d.layers.map((l) => (l.id === groupLayerId ? updatedGroup : l)),
											selectedLayerId: groupLayerId,
											modifiedAt: Date.now()
										},
										`Pathfinder: ${opNames[op]}`,
										'layer'
									)
								),
								selectedLayerIds: [groupLayerId],
								selectedVectorTargets: [
									{ kind: 'node', layerId: groupLayerId, nodeId: localNode.id }
								],
								selectedNodeIds: []
							}
						}
					}
				}

				// Cross-group or mixed layer + node selection -> create resulting editable path layer & prune consumed nodes/layers
				const id = makeId('bool')
				createdId = id
				const primaryFill = res.appearance.fills.find((f) => f.visible && f.paint.kind !== 'none')
				const primaryStroke = res.appearance.strokes.find(
					(st) => st.visible && st.width > 0 && st.paint.kind !== 'none'
				)
				const fillColor =
					primaryFill?.paint.kind === 'solid'
						? primaryFill.paint.color
						: primaryFill?.paint.kind === 'linear-gradient'
							? (primaryFill.paint.stops[0]?.color ?? '#c4681e')
							: 'none'
				const strokeColor =
					primaryStroke?.paint.kind === 'solid' ? primaryStroke.paint.color : '#201815'
				const shapeSpec: VectorShapeSpec = {
					kind: 'path',
					width: res.width,
					height: res.height,
					fillColor,
					fillOpacity: primaryFill ? primaryFill.opacity : 0,
					strokeColor,
					strokeWidth: primaryStroke?.width ?? 0,
					path: res.path
				}
				const svgMarkup = buildVectorShapeSvg(shapeSpec)
				const mergedLayer: Layer = {
					id,
					name: nextNumberedLayerName(doc.layers, opNames[op]),
					kind: 'svg',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x: res.x,
					y: res.y,
					width: res.width,
					height: res.height,
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					shapeSpec,
					svgMarkup,
					srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`,
					enabledModules: ['shape'],
					maskInverted: false,
					maskFeather: 0,
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}

				const consumedLayerIds = new Set(
					targets.filter((t) => t.kind === 'layer').map((t) => t.layerId)
				)
				const consumedNodesByLayer = new Map<string, Set<string>>()
				for (const t of targets) {
					if (t.kind === 'node') {
						const setIds = consumedNodesByLayer.get(t.layerId) ?? new Set<string>()
						setIds.add(t.nodeId)
						consumedNodesByLayer.set(t.layerId, setIds)
					}
				}
				const nextLayers: Layer[] = []
				for (const l of doc.layers) {
					if (consumedLayerIds.has(l.id)) continue
					const removeNids = consumedNodesByLayer.get(l.id)
					if (removeNids) {
						const baseScene = l.vectorScene ?? resolveLayerVectorScene(l, doc.brandKit)
						if (baseScene) {
							let pruned = baseScene
							for (const nid of removeNids) {
								pruned = updateVectorNodeInScene(pruned, nid, () => null)
							}
							pruned = { ...pruned, root: pruneEmptyVectorGroups(pruned.root) }
							if (countVectorSceneLeaves(pruned.root) > 0) {
								nextLayers.push(reframeVectorSceneLayer(l, pruned))
							}
							continue
						}
					}
					nextLayers.push(l)
				}
				nextLayers.push(mergedLayer)
				return {
					...updateActiveDoc(s, (d) =>
						pushDocHistory(
							{ ...d, layers: nextLayers, selectedLayerId: id, modifiedAt: Date.now() },
							`Pathfinder: ${opNames[op]}`,
							'layer'
						)
					),
					selectedLayerIds: [id],
					selectedVectorTargets: [],
					selectedNodeIds: []
				}
			}

			// 2. Standard top-level multi-layer Pathfinder (now supports both shapeSpec AND VectorScene layers!)
			const targetIds = new Set(
				explicitLayerIds && explicitLayerIds.length >= 2
					? explicitLayerIds
					: normalizeSelectedIds(
							doc.layers.map((l) => l.id),
							s.selectedLayerIds,
							doc.selectedLayerId
						)
			)
			const ordered = doc.layers.filter(
				(l) => targetIds.has(l.id) && isVectorCapableLayer(l, doc.brandKit)
			)
			if (ordered.length < 2) {
				return {
					toast: {
						id: Date.now(),
						message: 'Select at least 2 vector shapes, paths, or objects for Pathfinder booleans',
						tone: 'info'
					}
				}
			}
			const allShapeSpec = ordered.every((l) => Boolean(l.shapeSpec))
			const targetsRes = allShapeSpec
				? null
				: computeVectorTargetsBoolean(
						doc,
						ordered.map((l): VectorTargetRef => ({ kind: 'layer', layerId: l.id })),
						op
					)
			const res = allShapeSpec
				? computeLayersVectorBoolean(ordered, op, ordered[0]!.shapeSpec!.strokeWidth)
				: targetsRes
			if (!res) {
				return {
					toast: {
						id: Date.now(),
						message: 'Boolean result is empty (shapes do not overlap for this operation)',
						tone: 'info'
					}
				}
			}

			const appearanceFill = targetsRes?.appearance.fills.find(
				(f) => f.visible && f.paint.kind !== 'none'
			)
			const appearanceStroke = targetsRes?.appearance.strokes.find(
				(st) => st.visible && st.width > 0 && st.paint.kind !== 'none'
			)
			const fallbackFillColor =
				appearanceFill?.paint.kind === 'solid'
					? appearanceFill.paint.color
					: appearanceFill?.paint.kind === 'linear-gradient'
						? (appearanceFill.paint.stops[0]?.color ?? '#c4681e')
						: '#c4681e'
			const fallbackStrokeColor =
				appearanceStroke?.paint.kind === 'solid' ? appearanceStroke.paint.color : '#201815'
			const baseStyle: VectorShapeSpec = ordered[0]!.shapeSpec ?? {
				kind: 'path',
				width: res.width,
				height: res.height,
				fillColor: fallbackFillColor,
				fillOpacity: appearanceFill ? appearanceFill.opacity : 1,
				strokeColor: fallbackStrokeColor,
				strokeWidth: appearanceStroke?.width ?? 0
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
			const svgMarkup = buildVectorShapeSvg(shapeSpec)
			const mergedLayer: Layer = {
				...ordered[ordered.length - 1]!,
				id,
				name: nextNumberedLayerName(doc.layers, opNames[op]),
				kind: 'svg',
				x: res.x,
				y: res.y,
				width: res.width,
				height: res.height,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				vectorScene: undefined,
				proceduralSpec: undefined,
				shapeSpec,
				svgMarkup,
				srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`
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
				selectedVectorTargets: [],
				selectedNodeIds: []
			}
		})
		return createdId
	},

	expandCompoundShape: (layerId) => {
		let ok = false
		set((s) => {
			const doc = getActiveDocument(s)
			const layer = doc.layers.find((l) => l.id === layerId)
			if (!layer || layer.locked) return s
			const expanded = expandCompoundShapeLayer(layer, doc.brandKit)
			if (!expanded) return s
			ok = true
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) => (l.id === layerId ? expanded : l)),
							selectedLayerId: expanded.id,
							modifiedAt: Date.now()
						},
						'Expand Compound Shape',
						'layer'
					)
				),
				selectedLayerIds: [expanded.id],
				selectedVectorTargets: [],
				selectedNodeIds: [],
				toast: {
					id: Date.now(),
					message: 'Expanded Compound Shape to editable path',
					tone: 'success'
				}
			}
		})
		return ok
	},

	commitShapeBuilderResult: (targets, pieces) => {
		let createdId: string | null = null
		set((s) => {
			if (targets.length === 0) return s
			const doc = getActiveDocument(s)
			const consumedLayerIds = new Set(
				targets.filter((t) => t.kind === 'layer').map((t) => t.layerId)
			)
			const consumedNodesByLayer = new Map<string, Set<string>>()
			for (const t of targets) {
				if (t.kind === 'node') {
					const setIds = consumedNodesByLayer.get(t.layerId) ?? new Set<string>()
					setIds.add(t.nodeId)
					consumedNodesByLayer.set(t.layerId, setIds)
				}
			}
			const template = doc.layers.find((l) => l.id === targets[targets.length - 1]!.layerId)
			const builtLayer =
				pieces.length > 0
					? buildVectorGroupLayerFromPieces(
							pieces,
							nextNumberedLayerName(doc.layers, 'Shape Builder'),
							template
						)
					: null
			createdId = builtLayer?.id ?? null

			const insertAt = doc.layers.findIndex((l) => l.id === targets[targets.length - 1]!.layerId)
			const nextLayers: Layer[] = []
			let inserted = false
			for (let i = 0; i < doc.layers.length; i++) {
				const l = doc.layers[i]!
				if (i === insertAt && builtLayer && !inserted) {
					nextLayers.push(builtLayer)
					inserted = true
				}
				if (consumedLayerIds.has(l.id)) continue
				const removeNids = consumedNodesByLayer.get(l.id)
				if (removeNids) {
					const baseScene = l.vectorScene ?? resolveLayerVectorScene(l, doc.brandKit)
					if (baseScene) {
						let pruned = baseScene
						for (const nid of removeNids) {
							pruned = updateVectorNodeInScene(pruned, nid, () => null)
						}
						pruned = { ...pruned, root: pruneEmptyVectorGroups(pruned.root) }
						if (countVectorSceneLeaves(pruned.root) > 0) {
							nextLayers.push(reframeVectorSceneLayer(l, pruned))
						}
						continue
					}
				}
				nextLayers.push(l)
			}
			if (builtLayer && !inserted) nextLayers.push(builtLayer)
			const nextSel = builtLayer?.id ?? nextLayers[nextLayers.length - 1]?.id ?? null

			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, layers: nextLayers, selectedLayerId: nextSel, modifiedAt: Date.now() },
						'Shape Builder',
						'layer'
					)
				),
				selectedLayerIds: nextSel ? [nextSel] : [],
				selectedVectorTargets: [],
				selectedNodeIds: []
			}
		})
		return createdId
	},

	applyKnifeSlice: (layerIds, knifeArtPts) => {
		let createdId: string | null = null
		set((s) => {
			if (knifeArtPts.length < 2) return s
			const doc = getActiveDocument(s)
			const ids = layerIds.length > 0 ? layerIds : getSelectedLayerIds(s)
			const ordered = doc.layers.filter(
				(l) => ids.includes(l.id) && !l.locked && isVectorCapableLayer(l, doc.brandKit)
			)
			if (ordered.length === 0) return s
			const targets: VectorTargetRef[] = ordered.map((l) => ({ kind: 'layer', layerId: l.id }))
			const inputs = extractDocumentArrangementInputs(doc, targets)
			if (inputs.length === 0) return s
			const pieces = sliceShapesWithKnifePolyline(inputs, knifeArtPts)
			if (pieces.length <= inputs.length) return s
			const template = ordered[ordered.length - 1]!
			const slicedGroup = buildVectorGroupLayerFromPieces(
				pieces,
				nextNumberedLayerName(doc.layers, `${template.name} Sliced`),
				template
			)
			if (!slicedGroup) return s
			createdId = slicedGroup.id
			const removeIds = new Set(ordered.map((l) => l.id))
			const insertAt = doc.layers.findIndex((l) => l.id === template.id)
			const kept: Layer[] = []
			let inserted = false
			for (let i = 0; i < doc.layers.length; i++) {
				if (i === insertAt && !inserted) {
					kept.push(slicedGroup)
					inserted = true
				}
				if (!removeIds.has(doc.layers[i]!.id)) kept.push(doc.layers[i]!)
			}
			if (!inserted) kept.push(slicedGroup)
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, layers: kept, selectedLayerId: slicedGroup.id, modifiedAt: Date.now() },
						'Knife Slice',
						'layer'
					)
				),
				selectedLayerIds: [slicedGroup.id],
				selectedVectorTargets: [],
				selectedNodeIds: [],
				toast: {
					id: Date.now(),
					message: `Sliced into ${pieces.length} pieces · Ctrl+Click to move apart`,
					tone: 'success'
				}
			}
		})
		return createdId
	},

	makeCompoundPath: (explicitLayerIds) => {
		let createdId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const ids =
				explicitLayerIds && explicitLayerIds.length >= 2
					? explicitLayerIds
					: normalizeSelectedIds(
							doc.layers.map((l) => l.id),
							s.selectedLayerIds,
							doc.selectedLayerId
						)
			const ordered = doc.layers.filter(
				(l) => ids.includes(l.id) && !l.locked && isVectorCapableLayer(l, doc.brandKit)
			)
			if (ordered.length < 2) {
				return {
					toast: {
						id: Date.now(),
						message: 'Select at least 2 vector shapes for Compound Path (Ctrl+8)',
						tone: 'info'
					}
				}
			}
			const compound = makeCompoundPathFromLayers(
				ordered,
				doc.brandKit,
				nextNumberedLayerName(doc.layers, 'Compound Path')
			)
			if (!compound) return s
			createdId = compound.id
			const removeIds = new Set(ordered.map((l) => l.id))
			const insertAt = doc.layers.findIndex((l) => l.id === ordered[ordered.length - 1]!.id)
			const kept: Layer[] = []
			let inserted = false
			for (let i = 0; i < doc.layers.length; i++) {
				if (i === insertAt && !inserted) {
					kept.push(compound)
					inserted = true
				}
				if (!removeIds.has(doc.layers[i]!.id)) kept.push(doc.layers[i]!)
			}
			if (!inserted) kept.push(compound)
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, layers: kept, selectedLayerId: compound.id, modifiedAt: Date.now() },
						'Make Compound Path',
						'layer'
					)
				),
				selectedLayerIds: [compound.id],
				selectedVectorTargets: [],
				selectedNodeIds: [],
				toast: { id: Date.now(), message: 'Created Compound Path (Even-Odd)', tone: 'success' }
			}
		})
		return createdId
	},

	releaseCompoundPath: (layerId) => {
		let ok = false
		set((s) => {
			const doc = getActiveDocument(s)
			const id = layerId ?? doc.selectedLayerId
			const layer = id ? doc.layers.find((l) => l.id === id) : null
			if (!layer || layer.locked) return s
			const released = releaseCompoundPathLayer(layer, doc.brandKit)
			if (released.length < 2) {
				return {
					toast: {
						id: Date.now(),
						message: 'Selected layer is not a multi-subpath Compound Path',
						tone: 'info'
					}
				}
			}
			ok = true
			const idx = doc.layers.findIndex((l) => l.id === layer.id)
			const nextLayers = [...doc.layers.slice(0, idx), ...released, ...doc.layers.slice(idx + 1)]
			const newIds = released.map((l) => l.id)
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: nextLayers,
							selectedLayerId: newIds[newIds.length - 1] ?? null,
							modifiedAt: Date.now()
						},
						'Release Compound Path',
						'layer'
					)
				),
				selectedLayerIds: newIds,
				selectedVectorTargets: [],
				selectedNodeIds: [],
				toast: {
					id: Date.now(),
					message: `Released ${released.length} paths`,
					tone: 'success'
				}
			}
		})
		return ok
	},

	makeVectorClippingMask: (explicitLayerIds) => {
		let createdId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const ids =
				explicitLayerIds && explicitLayerIds.length >= 2
					? explicitLayerIds
					: normalizeSelectedIds(
							doc.layers.map((l) => l.id),
							s.selectedLayerIds,
							doc.selectedLayerId
						)
			const ordered = doc.layers.filter(
				(l) => ids.includes(l.id) && !l.locked && isVectorCapableLayer(l, doc.brandKit)
			)
			if (ordered.length < 2) {
				return {
					toast: {
						id: Date.now(),
						message: 'Select at least 2 vector shapes for Vector Clipping Mask (Ctrl+7)',
						tone: 'info'
					}
				}
			}
			const clipGroup = makeVectorClippingGroupFromLayers(
				ordered,
				doc.brandKit,
				nextNumberedLayerName(doc.layers, 'Clipping Group')
			)
			if (!clipGroup) return s
			createdId = clipGroup.id
			const removeIds = new Set(ordered.map((l) => l.id))
			const insertAt = doc.layers.findIndex((l) => l.id === ordered[ordered.length - 1]!.id)
			const kept: Layer[] = []
			let inserted = false
			for (let i = 0; i < doc.layers.length; i++) {
				if (i === insertAt && !inserted) {
					kept.push(clipGroup)
					inserted = true
				}
				if (!removeIds.has(doc.layers[i]!.id)) kept.push(doc.layers[i]!)
			}
			if (!inserted) kept.push(clipGroup)
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, layers: kept, selectedLayerId: clipGroup.id, modifiedAt: Date.now() },
						'Make Clipping Mask',
						'layer'
					)
				),
				selectedLayerIds: [clipGroup.id],
				selectedVectorTargets: [],
				selectedNodeIds: [],
				toast: {
					id: Date.now(),
					message: 'Vector Clipping Mask created · Top shape clips siblings (Ctrl+Click to move)',
					tone: 'success'
				}
			}
		})
		return createdId
	},

	releaseVectorClippingMask: (layerId) => {
		let ok = false
		set((s) => {
			const doc = getActiveDocument(s)
			const id = layerId ?? doc.selectedLayerId
			const layer = id ? doc.layers.find((l) => l.id === id) : null
			if (!layer || layer.locked) return s
			const released = releaseVectorClippingGroupLayer(layer, doc.brandKit)
			if (released.length === 0) return s
			ok = true
			const idx = doc.layers.findIndex((l) => l.id === layer.id)
			const nextLayers = [...doc.layers.slice(0, idx), ...released, ...doc.layers.slice(idx + 1)]
			const newIds = released.map((l) => l.id)
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: nextLayers,
							selectedLayerId: newIds[newIds.length - 1] ?? null,
							modifiedAt: Date.now()
						},
						'Release Clipping Mask',
						'layer'
					)
				),
				selectedLayerIds: newIds,
				selectedVectorTargets: [],
				selectedNodeIds: [],
				toast: { id: Date.now(), message: 'Released Clipping Mask', tone: 'info' }
			}
		})
		return ok
	},

	updateLayerLiveCorners: (layerId, cornerRadii, commit = false, sceneNodeId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const layer = doc.layers.find((l) => l.id === layerId)
			if (!layer || layer.locked) return s
			if (layer.shapeSpec) {
				const basePath = layer.shapeSpec.cornerBasePath ?? convertShapeSpecToPath(layer.shapeSpec)
				const filleted = applyCornerRadiiToPath(basePath, cornerRadii)
				const nextSpec: VectorShapeSpec = {
					...layer.shapeSpec,
					kind: 'path',
					path: filleted,
					cornerBasePath: basePath,
					cornerRadii
				}
				const svgMarkup = buildVectorShapeSvg(nextSpec)
				return updateActiveDoc(s, (d) => {
					const nextDoc: StudioDocument = {
						...d,
						layers: d.layers.map((l) =>
							l.id === layerId ? { ...l, shapeSpec: nextSpec, svgMarkup } : l
						),
						modifiedAt: Date.now()
					}
					return commit ? pushDocHistory(nextDoc, 'Live Corners', 'layer') : nextDoc
				})
			}

			if (layer.vectorScene) {
				const resolved = sceneNodeId
					? resolveEditableVectorTargetFromNode(layer, sceneNodeId, doc.brandKit)
					: resolveActiveEditableVectorTarget(doc, s.selectedVectorTargets, s.vectorIsolation, {
							fallbackToFirstLeaf: true
						})
				if (!resolved || resolved.kind !== 'scene-node' || resolved.layer.id !== layerId) return s
				const built = buildEditableTargetCornerRadiiPatch(layer, resolved, cornerRadii)
				if (!built) return s
				const detachMsg = commit ? getLiveLinkDetachToast(built.detachedKind) : null
				return {
					...updateActiveDoc(s, (d) => {
						const nextDoc: StudioDocument = {
							...d,
							layers: d.layers.map((l) => (l.id === layerId ? { ...l, ...built.patch } : l)),
							modifiedAt: Date.now()
						}
						return commit ? pushDocHistory(nextDoc, 'Live Corners', 'layer') : nextDoc
					}),
					...(detachMsg ? { toast: { id: Date.now(), message: detachMsg, tone: 'info' } } : {})
				}
			}

			return s
		}),

	splitVectorLayerIntoGrid: (layerId, rows, cols, gutterPx) => {
		let createdId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const layer = doc.layers.find((l) => l.id === layerId)
			if (!layer || layer.locked || !isVectorCapableLayer(layer, doc.brandKit)) return s
			const scene = resolveLayerVectorScene(layer, doc.brandKit)
			const firstChild = scene?.root.children[0]
			const appearance =
				firstChild && firstChild.type !== 'group'
					? firstChild.appearance
					: {
							fills: [
								{
									id: makeId('fill'),
									visible: true,
									opacity: 1,
									blendMode: 'normal' as const,
									paint: {
										kind: 'solid' as const,
										color: layer.shapeSpec?.fillColor ?? '#c4681e'
									}
								}
							],
							strokes:
								layer.shapeSpec && layer.shapeSpec.strokeWidth > 0
									? [
											{
												id: makeId('str'),
												visible: true,
												opacity: 1,
												blendMode: 'normal' as const,
												paint: { kind: 'solid' as const, color: layer.shapeSpec.strokeColor },
												width: layer.shapeSpec.strokeWidth,
												align: 'center' as const,
												cap: 'round' as const,
												join: 'round' as const,
												miterLimit: 4
											}
										]
									: []
						}
			const bounds = {
				minX: layer.x,
				minY: layer.y,
				maxX: layer.x + layer.width * Math.abs(layer.scaleX),
				maxY: layer.y + layer.height * Math.abs(layer.scaleY)
			}
			const gridNodes = splitBoundsIntoGridNodes(bounds, rows, cols, gutterPx, appearance)
			const groupLayer = buildVectorGroupLayerFromArtboardNodes(
				gridNodes,
				nextNumberedLayerName(doc.layers, `${layer.name} Grid ${rows}×${cols}`),
				layer
			)
			if (!groupLayer) return s
			createdId = groupLayer.id
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) => (l.id === layerId ? groupLayer : l)),
							selectedLayerId: groupLayer.id,
							modifiedAt: Date.now()
						},
						`Split Into Grid (${rows}×${cols})`,
						'layer'
					)
				),
				selectedLayerIds: [groupLayer.id],
				selectedVectorTargets: [],
				selectedNodeIds: [],
				toast: {
					id: Date.now(),
					message: `Split into ${rows}×${cols} grid (${rows * cols} cells)`,
					tone: 'success'
				}
			}
		})
		return createdId
	},

	cleanupDocumentVectorPaths: () => {
		let totalRemoved = 0
		set((s) => {
			const doc = getActiveDocument(s)
			const nextLayers: Layer[] = []
			for (const l of doc.layers) {
				if (l.locked || !l.shapeSpec?.path) {
					nextLayers.push(l)
					continue
				}
				const res = cleanupVectorPath(l.shapeSpec.path)
				const delta = res.removedStraySubPaths + res.removedDuplicateNodes
				if (delta === 0) {
					nextLayers.push(l)
					continue
				}
				totalRemoved += delta
				if (res.spec.subPaths.length === 0) {
					continue
				}
				const nextSpec: VectorShapeSpec = { ...l.shapeSpec, path: res.spec }
				nextLayers.push({
					...l,
					shapeSpec: nextSpec,
					svgMarkup: buildVectorShapeSvg(nextSpec)
				})
			}
			if (totalRemoved === 0) {
				return {
					toast: { id: Date.now(), message: 'Paths are already clean', tone: 'info' }
				}
			}
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: nextLayers,
							selectedLayerId:
								d.selectedLayerId && nextLayers.some((l) => l.id === d.selectedLayerId)
									? d.selectedLayerId
									: (nextLayers[nextLayers.length - 1]?.id ?? null),
							modifiedAt: Date.now()
						},
						'Clean Up Vector Paths',
						'layer'
					)
				),
				toast: {
					id: Date.now(),
					message: `Cleaned up ${totalRemoved} stray point${totalRemoved > 1 ? 's' : ''}/empty path${totalRemoved > 1 ? 's' : ''}`,
					tone: 'success'
				}
			}
		})
		return totalRemoved
	},

	addVectorMask: (layerId, preset = 'circle') => {
		let ok = false
		set((s) => {
			const doc = getActiveDocument(s)
			const target = doc.layers.find((l) => l.id === layerId)
			if (!target || target.locked) return s

			let maskPath: VectorPathSpec
			if (preset === 'from-layer') {
				// Use another selected vector shape layer as mask path mapped into target's local coords
				const otherVec = doc.layers.find(
					(l) => l.id !== layerId && s.selectedLayerIds.includes(l.id) && l.shapeSpec
				)
				if (otherVec?.shapeSpec) {
					const raw = convertShapeSpecToPath(otherVec.shapeSpec)
					const sx = (otherVec.scaleX || 1) / (target.scaleX || 1)
					const sy = (otherVec.scaleY || 1) / (target.scaleY || 1)
					const tx = (otherVec.x - target.x) / (target.scaleX || 1)
					const ty = (otherVec.y - target.y) / (target.scaleY || 1)
					maskPath = transformVectorPath(raw, [sx, 0, 0, sy, tx, ty])
				} else {
					maskPath = createDefaultVectorMaskPath(target.width, target.height, 'circle')
				}
			} else {
				maskPath = createDefaultVectorMaskPath(target.width, target.height, preset)
			}

			ok = true
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							selectedLayerId: layerId,
							layers: d.layers.map((l) =>
								l.id === layerId
									? {
											...l,
											vectorMask: maskPath,
											vectorMaskDisabled: false,
											vectorMaskInverted: false,
											vectorMaskFeather: l.vectorMaskFeather ?? 0
										}
									: l
							),
							modifiedAt: Date.now()
						},
						'Add Vector Mask',
						'mask'
					)
				),
				selectedLayerIds: [layerId],
				layerEditTarget: 'vector-mask',
				activeTool: 'direct-select',
				selectedNodeIds: [],
				toast: {
					id: Date.now(),
					message: 'Added Vector Mask · Drag anchor handles with Direct Select (A)',
					tone: 'success'
				}
			}
		})
		return ok
	},

	updateLayerVectorMask: (layerId, path, opts) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const target = doc.layers.find((l) => l.id === layerId)
			if (!target || target.locked) return s
			return updateActiveDoc(s, (d) => {
				const nextDoc: StudioDocument = {
					...d,
					layers: d.layers.map((l) => (l.id === layerId ? { ...l, vectorMask: path } : l)),
					modifiedAt: Date.now()
				}
				return opts?.commit
					? pushDocHistory(nextDoc, opts.label ?? 'Edit Vector Mask', 'mask')
					: nextDoc
			})
		}),

	toggleLayerVectorMaskDisabled: (layerId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const target = doc.layers.find((l) => l.id === layerId)
			if (!target?.vectorMask) return s
			const nextDisabled = !target.vectorMaskDisabled
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) =>
								l.id === layerId ? { ...l, vectorMaskDisabled: nextDisabled } : l
							),
							modifiedAt: Date.now()
						},
						nextDisabled ? 'Disable Vector Mask' : 'Enable Vector Mask',
						'mask'
					)
				),
				toast: {
					id: Date.now(),
					message: nextDisabled ? 'Vector mask disabled' : 'Vector mask enabled',
					tone: 'info'
				}
			}
		}),

	toggleLayerVectorMaskInverted: (layerId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const target = doc.layers.find((l) => l.id === layerId)
			if (!target?.vectorMask) return s
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) =>
							l.id === layerId ? { ...l, vectorMaskInverted: !l.vectorMaskInverted } : l
						),
						modifiedAt: Date.now()
					},
					'Invert Vector Mask',
					'mask'
				)
			)
		}),

	setLayerVectorMaskFeather: (layerId, featherPx, commit = false) =>
		set((s) => {
			const clamped = Math.max(0, Math.min(48, Math.round(featherPx * 10) / 10))
			return updateActiveDoc(s, (d) => {
				const nextDoc: StudioDocument = {
					...d,
					layers: d.layers.map((l) =>
						l.id === layerId ? { ...l, vectorMaskFeather: clamped } : l
					),
					modifiedAt: Date.now()
				}
				return commit ? pushDocHistory(nextDoc, 'Feather Vector Mask', 'mask') : nextDoc
			})
		}),

	removeLayerVectorMask: (layerId) =>
		set((s) => ({
			...updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) =>
							l.id === layerId
								? {
										...l,
										vectorMask: undefined,
										vectorMaskDisabled: undefined,
										vectorMaskInverted: undefined,
										vectorMaskFeather: undefined
									}
								: l
						),
						modifiedAt: Date.now()
					},
					'Remove Vector Mask',
					'mask'
				)
			),
			layerEditTarget: s.layerEditTarget === 'vector-mask' ? 'content' : s.layerEditTarget,
			selectedNodeIds: []
		})),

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
						...(mod === 'effects' ? { effects: undefined } : {}),
						...(mod === 'filters' ? { filters: undefined } : {})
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
			let nextAppearance = patch.appearance ?? cur.appearance
			if (cur.appearance && !patch.appearance) {
				// Keep rich Appearance stack in sync when quick toolbar controls edit primary fill/stroke
				const app = structuredClone(cur.appearance)
				if (
					patch.fillColor !== undefined ||
					patch.fillOpacity !== undefined ||
					patch.useGradient !== undefined ||
					patch.fillColor2 !== undefined
				) {
					const fc = patch.fillColor ?? cur.fillColor
					const fo = patch.fillOpacity ?? cur.fillOpacity ?? 1
					const useG = patch.useGradient ?? cur.useGradient
					const fc2 = patch.fillColor2 ?? cur.fillColor2 ?? '#e58e45'
					if (app.fills.length === 0 && fo > 0 && fc !== 'none' && fc !== 'transparent') {
						app.fills.push({
							id: makeId('vfill'),
							visible: true,
							opacity: fo,
							blendMode: 'normal',
							paint: useG
								? {
										kind: 'linear-gradient',
										x1: 0,
										y1: 0,
										x2: 1,
										y2: 1,
										units: 'objectBoundingBox',
										stops: [
											{ offset: 0, color: fc },
											{ offset: 1, color: fc2 }
										]
									}
								: { kind: 'solid', color: fc }
						})
					} else if (app.fills[0]) {
						const f0 = app.fills[0]
						f0.opacity = fo
						f0.visible = fo > 0.001 && fc !== 'none'
						if (useG) {
							f0.paint = {
								kind: 'linear-gradient',
								x1: 0,
								y1: 0,
								x2: 1,
								y2: 1,
								units: 'objectBoundingBox',
								stops: [
									{ offset: 0, color: fc },
									{ offset: 1, color: fc2 }
								]
							}
						} else if (patch.fillColor !== undefined || patch.useGradient === false) {
							f0.paint = { kind: 'solid', color: fc }
						}
					}
				}
				if (patch.strokeColor !== undefined || patch.strokeWidth !== undefined) {
					const sc = patch.strokeColor ?? cur.strokeColor
					const sw = patch.strokeWidth ?? cur.strokeWidth
					if (app.strokes.length === 0 && sw > 0) {
						app.strokes.push({
							id: makeId('vstrk'),
							visible: true,
							opacity: 1,
							blendMode: 'normal',
							paint: { kind: 'solid', color: sc },
							width: sw,
							align: 'center',
							cap: 'round',
							join: 'round',
							miterLimit: 4
						})
					} else if (app.strokes[0]) {
						if (patch.strokeWidth !== undefined) app.strokes[0].width = sw
						if (patch.strokeColor !== undefined) {
							app.strokes[0].paint = { kind: 'solid', color: sc }
						}
					}
				}
				nextAppearance = app
			}
			const nextSpec: VectorShapeSpec = {
				...cur,
				...patch,
				...(nextAppearance ? { appearance: nextAppearance } : {}),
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
				JSON.stringify(cur.appearance ?? null) === JSON.stringify(nextSpec.appearance ?? null) &&
				cur.strokeColor === nextSpec.strokeColor &&
				cur.strokeWidth === nextSpec.strokeWidth &&
				cur.cornerRadius === nextSpec.cornerRadius &&
				cur.sides === nextSpec.sides
			if (unchanged && !commit) return s
			return updateActiveDoc(s, (d) => {
				const svgMarkup = unchanged
					? existing.svgMarkup
					: nextSpec.appearance
						? serializeVectorSceneToSvg(shapeSpecToVectorScene(nextSpec))
						: buildVectorShapeSvg(nextSpec)
				const nextDoc: StudioDocument = {
					...d,
					layers: d.layers.map((l) =>
						l.id === layerId
							? {
									...l,
									shapeSpec: nextSpec,
									width: nextSpec.width,
									height: nextSpec.height,
									svgMarkup,
									...(svgMarkup && nextSpec.appearance
										? {
												srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`
											}
										: {})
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
			const nextTarget =
				!switchedLayer &&
				((s.layerEditTarget === 'mask' && nextLayer?.maskDataUrl) ||
					(s.layerEditTarget === 'vector-mask' && nextLayer?.vectorMask))
					? s.layerEditTarget
					: 'content'
			return {
				...updateActiveDoc(s, (doc) => ({ ...doc, selectedLayerId: id })),
				selectedLayerIds: id ? [id] : [],
				selectedVectorTargets: [],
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
			// Preserve mixed pierced-node + standalone-layer multi-selection when Ctrl+Clicking another vector layer in LayersPanel!
			let nextVectorTargets = s.selectedVectorTargets
			if (s.selectedVectorTargets.some((t) => t.kind === 'node')) {
				const clickedLayer = doc.layers.find((l) => l.id === id)
				const alreadyHasNodeInClicked = s.selectedVectorTargets.some(
					(t) => t.kind === 'node' && t.layerId === id
				)
				if (
					clickedLayer &&
					!alreadyHasNodeInClicked &&
					isVectorCapableLayer(clickedLayer, doc.brandKit)
				) {
					const ref: VectorTargetRef = { kind: 'layer', layerId: id }
					const exists = s.selectedVectorTargets.some((t) => sameVectorTarget(t, ref))
					nextVectorTargets = exists
						? s.selectedVectorTargets.filter((t) => !sameVectorTarget(t, ref))
						: dedupeVectorTargets([...s.selectedVectorTargets, ref])
				} else if (!clickedLayer || !isVectorCapableLayer(clickedLayer, doc.brandKit)) {
					nextVectorTargets = []
				}
			}
			return {
				...updateActiveDoc(s, (d) => ({ ...d, selectedLayerId: primaryId })),
				selectedLayerIds: ids,
				selectedVectorTargets: nextVectorTargets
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
				selectedLayerIds: normalized,
				selectedVectorTargets: []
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
				selectedLayerIds: allIds,
				selectedVectorTargets: []
			}
		}),

	addRasterLayer: ({ name, srcDataUrl, width, height, x = 0, y = 0, rawSpec }) =>
		set((s) => {
			const active = s.documents.find((d) => d.id === s.activeDocId)
			const adaptEmpty = Boolean(active && active.layers.length === 0 && width > 0 && height > 0)
			const layerIdCreated = makeId('layer')
			const nextDocs = updateActiveDoc(s, (doc) => {
				const cleanName = cleanFileLayerName(name, doc.layers)
				const layer: Layer = {
					id: layerIdCreated,
					name: cleanName,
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
					...(rawSpec ? { rawSpec } : {}),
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
				return pushDocHistory(nextDoc, `Add ${cleanName}`, 'import')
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
					const bg = doc.backgroundColor
					const isDarkCanvas =
						typeof bg === 'string' &&
						/^#[0-9a-f]{6}$/i.test(bg) &&
						0.2126 * parseInt(bg.slice(1, 3), 16) +
							0.7152 * parseInt(bg.slice(3, 5), 16) +
							0.0722 * parseInt(bg.slice(5, 7), 16) <
							120
					const layer: Layer = {
						id: layerId,
						name: formatTextLayerName(text, doc.layers),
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
							color: isDarkCanvas ? '#f0e7de' : '#201815',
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

	updateLayerRawDevelop: (id, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === id && l.rawSpec
							? {
									...l,
									rawSpec: {
										...l.rawSpec,
										develop: { ...DEFAULT_RAW_DEVELOP, ...l.rawSpec.develop, ...patch }
									}
								}
							: l
					),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'RAW: Develop', 'layer') : nextDoc
			})
		),

	resetLayerRawDevelop: (id) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === id && l.rawSpec
							? {
									...l,
									rawSpec: {
										...l.rawSpec,
										develop: {
											...DEFAULT_RAW_DEVELOP,
											temperatureK: l.rawSpec.asShotKelvin ?? DEFAULT_RAW_DEVELOP.temperatureK,
											tint: l.rawSpec.asShotTint ?? DEFAULT_RAW_DEVELOP.tint
										}
									}
								}
							: l
					),
					modifiedAt: Date.now()
				}
				return pushDocHistory(nextDoc, 'RAW: Reset Develop', 'layer')
			})
		),

	updateTextStyle: (id, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== id || !l.textStyle) return l
						const mergedStyle = { ...l.textStyle, ...patch }
						const clampedFontSize = Math.max(
							6,
							Math.min(2000, Number.isFinite(mergedStyle.fontSize) ? mergedStyle.fontSize : 48)
						)
						const clampedLineHeight = Math.max(
							0.5,
							Math.min(6, Number.isFinite(mergedStyle.lineHeight) ? mergedStyle.lineHeight : 1.15)
						)
						const nextStyle = {
							...mergedStyle,
							fontSize: clampedFontSize,
							lineHeight: clampedLineHeight
						}
						const lines = Math.max(1, nextStyle.text.split('\n').length)
						const neededH = Math.ceil(lines * nextStyle.fontSize * nextStyle.lineHeight + 24)
						return {
							...l,
							height: Math.max(l.height, neededH),
							textStyle: nextStyle,
							name: patch.text !== undefined ? formatTextLayerName(patch.text, doc.layers) : l.name
						}
					}),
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
		let lockedSkipped = 0
		set((s) => {
			let nextSelIds = s.selectedLayerIds
			const nextDocs = updateActiveDoc(s, (doc) => {
				const remaining = doc.layers.filter((l) => {
					if (!targetSet.has(l.id)) return true
					if (l.locked) {
						lockedSkipped++
						return true
					}
					deletedCount++
					return false
				})
				if (deletedCount === 0) return doc
				const remIds = remaining.map((l) => l.id)
				const nextPrimary =
					doc.selectedLayerId && remIds.includes(doc.selectedLayerId)
						? doc.selectedLayerId
						: (remaining[remaining.length - 1]?.id ?? null)
				nextSelIds = normalizeSelectedIds(remIds, s.selectedLayerIds, nextPrimary)
				const nextSources = pruneUnusedSmartSources(remaining, doc.smartSources, doc.smartEditStack)
				return pushDocHistory(
					{
						...doc,
						layers: remaining,
						...(nextSources ? { smartSources: nextSources } : { smartSources: undefined }),
						selectedLayerId: nextPrimary
					},
					deletedCount > 1 ? `Delete ${deletedCount} Layers` : 'Delete Layer',
					'layer'
				)
			})
			const toast =
				lockedSkipped > 0
					? {
							id: Date.now(),
							message:
								deletedCount === 0
									? lockedSkipped > 1
										? `${lockedSkipped} layers are locked — unlock to delete`
										: 'Layer is locked — unlock to delete'
									: `Deleted ${deletedCount}, skipped ${lockedSkipped} locked`,
							tone: 'info' as const
						}
					: undefined
			return { ...nextDocs, selectedLayerIds: nextSelIds, ...(toast ? { toast } : {}) }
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
				const runningExisting: Array<{ name: string }> = doc.layers.map((l) => ({ name: l.name }))
				const copies = toCopy.map((orig) => {
					const copy = structuredClone(orig)
					copy.id = makeId('layer')
					copy.name = nextCopyLayerName(orig.name, runningExisting)
					runningExisting.push({ name: copy.name })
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

	copySelectedLayers: (ids, opts) => {
		const st = get()
		const doc = getActiveDocument(st)
		const targetIds = ids && ids.length > 0 ? ids : getSelectedLayerIds(st)
		const payload = createLayerClipboardPayload(doc, targetIds)
		if (!payload) return null
		writeLayerClipboardToStorage(payload)
		if (
			!opts?.skipSystemClipboard &&
			typeof navigator !== 'undefined' &&
			navigator.clipboard?.writeText
		) {
			void navigator.clipboard.writeText(serializeLayerClipboardPayload(payload)).catch(() => {
				// System clipboard may refuse writes when tab lacks focus; in-memory + localStorage still work.
			})
		}
		set({
			copiedLayers: payload,
			...(opts?.silent
				? {}
				: {
						toast: {
							id: Date.now(),
							message:
								payload.layers.length === 1
									? `Copied "${payload.layers[0]!.name}"`
									: `Copied ${payload.layers.length} layers`,
							tone: 'success' as const
						}
					})
		})
		return payload
	},

	cutSelectedLayers: (ids, opts) => {
		const payload = get().copySelectedLayers(ids, { ...opts, silent: true })
		if (!payload) return null
		const targetIds = payload.layers.map((l) => l.id)
		const deleted = get().deleteLayers(targetIds)
		const kept = targetIds.length - deleted
		set({
			toast: {
				id: Date.now(),
				message:
					deleted === 0
						? `Copied ${targetIds.length} locked layer${targetIds.length === 1 ? '' : 's'} (not removed)`
						: kept > 0
							? `Cut ${deleted} layer${deleted === 1 ? '' : 's'} (${kept} locked kept)`
							: deleted === 1
								? `Cut "${payload.layers[0]!.name}"`
								: `Cut ${deleted} layers`,
				tone: deleted > 0 ? 'success' : 'info'
			}
		})
		return payload
	},

	pasteCopiedLayers: (payloadOverride) => {
		const st = get()
		const payload = payloadOverride ?? st.copiedLayers ?? readLayerClipboardFromStorage()
		if (!payload || payload.layers.length === 0) return 0
		let pastedCount = 0
		set((s) => {
			const doc = getActiveDocument(s)
			const { layers, smartSources } = cloneClipboardLayersForDoc(payload, doc)
			if (layers.length === 0) return {}
			pastedCount = layers.length
			const nextSmartSources =
				Object.keys(smartSources).length > 0
					? { ...(doc.smartSources ?? {}), ...smartSources }
					: doc.smartSources
			const selectedIdx = doc.selectedLayerId
				? doc.layers.findIndex((l) => l.id === doc.selectedLayerId)
				: -1
			const insertAt = selectedIdx >= 0 ? selectedIdx + 1 : doc.layers.length
			const nextLayers = [
				...doc.layers.slice(0, insertAt),
				...layers,
				...doc.layers.slice(insertAt)
			]
			const label =
				layers.length === 1 ? `Paste "${layers[0]!.name}"` : `Paste ${layers.length} Layers`
			const updated = pushDocHistory(
				{
					...doc,
					layers: nextLayers,
					...(nextSmartSources ? { smartSources: nextSmartSources } : {}),
					selectedLayerId: layers[layers.length - 1]!.id,
					modifiedAt: Date.now()
				},
				label,
				'layer'
			)
			return {
				documents: s.documents.map((d) => (d.id === doc.id ? updated : d)),
				selectedLayerIds: layers.map((l) => l.id),
				...(payload.selectionCutout ? { activeSelection: null } : {}),
				copiedLayers: payload,
				toast: {
					id: Date.now(),
					message:
						layers.length === 1 ? `Pasted "${layers[0]!.name}"` : `Pasted ${layers.length} layers`,
					tone: 'success' as const
				}
			}
		})
		return pastedCount
	},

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
				const fontSize = Math.max(24, Math.round(doc.height * 0.08))
				const lines = Math.max(1, text.split('\n').length)
				const w = Math.round(doc.width * 0.55)
				const h = Math.max(Math.round(doc.height * 0.16), Math.ceil(lines * fontSize * 1.1 + 24))
				const isDark =
					s.settings.colorScheme === 'dark' ||
					(s.settings.colorScheme === 'system' &&
						typeof window !== 'undefined' &&
						typeof window.matchMedia === 'function' &&
						window.matchMedia('(prefers-color-scheme: dark)').matches)
				const layer: Layer = {
					id,
					name: formatTextLayerName(text, doc.layers),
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
						fontSize,
						fontWeight: 400,
						italic: false,
						letterSpacing: 2,
						lineHeight: 1.1,
						color: isDark ? '#f0e7de' : '#251e18',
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
				return pushDocHistory(
					{
						...doc,
						layers: nextLayers,
						selectedLayerId: id,
						modifiedAt: Date.now()
					},
					'Solo Layer',
					'layer'
				)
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

	bakeLayerScale: async (id, recordHistory = true) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === id)
		if (!target) return null
		if (target.locked) {
			st.showToast(`"${target.name}" is locked`, 'info')
			return null
		}
		const baked = await bakeRasterLayerScale(target, Boolean(doc.pixelArtMode))
		if (!baked) return target
		set((cur) => ({
			...updateActiveDoc(cur, (d) => {
				const nextDoc: StudioDocument = {
					...d,
					layers: d.layers.map((l) => (l.id === id ? baked : l)),
					modifiedAt: Date.now()
				}
				return recordHistory
					? pushDocHistory(nextDoc, `Bake Scale · ${target.name}`, 'layer')
					: nextDoc
			})
		}))
		return baked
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
					name: 'Flattened',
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
					name: nextNumberedLayerName(doc.layers, 'Stamped'),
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

		if (outputMode === 'smart') {
			const hiddenOriginal: Layer = {
				...structuredClone(sourceLayer),
				id: makeId('layer'),
				visible: false
			}
			const convertedChildren: Layer[] = result.layers.map((l) => ({
				...structuredClone(l),
				id: makeId('layer')
			}))
			const { source, smartLayer } = buildSmartContainerFromLayers(
				[hiddenOriginal, ...convertedChildren],
				doc.groups,
				doc.layers,
				{ width: doc.width, height: doc.height },
				{
					name:
						result.layers.length === 1
							? result.layers[0]!.name
							: (result.groupName ?? nextDerivedLayerName(sourceLayer.name, 'Vector', doc.layers)),
					previewDataUrl: result.previewDataUrl || convertedChildren[0]?.srcDataUrl,
					groupId: sourceLayer.groupId,
					preserveSingleMeta: false
				}
			)
			smartLayer.opacity = sourceLayer.opacity
			smartLayer.blendMode = sourceLayer.blendMode
			if (sourceLayer.colorTag) smartLayer.colorTag = sourceLayer.colorTag
			if (sourceLayer.clippedToBelow) smartLayer.clippedToBelow = true
			if (sourceLayer.maskDataUrl) {
				smartLayer.maskDataUrl = sourceLayer.maskDataUrl
				smartLayer.maskMode = sourceLayer.maskMode
				smartLayer.maskInverted = sourceLayer.maskInverted
				smartLayer.maskFeather = sourceLayer.maskFeather
				smartLayer.maskDisabled = sourceLayer.maskDisabled
				smartLayer.maskDensity = sourceLayer.maskDensity
			}

			set((cur) => ({
				...updateActiveDoc(cur, (d) => {
					const curIdx = d.layers.findIndex((l) => l.id === layerId)
					if (curIdx < 0) return d
					const updatedLayers = [
						...d.layers.slice(0, curIdx),
						smartLayer,
						...d.layers.slice(curIdx + 1)
					]
					return pushDocHistory(
						{
							...d,
							layers: updatedLayers,
							smartSources: { ...(d.smartSources ?? {}), [source.id]: source },
							selectedLayerId: smartLayer.id
						},
						`${result.historyLabel} (Smart)`,
						'layer'
					)
				}),
				selectedLayerIds: [smartLayer.id],
				selectedNodeIds: [],
				...(result.aiCostUsd
					? { sessionSpendUsd: Number((cur.sessionSpendUsd + result.aiCostUsd).toFixed(4)) }
					: {}),
				toast: {
					id: Date.now(),
					message: `${result.summary} · Original preserved in Smart Container`,
					tone: 'success'
				}
			}))
			return true
		}

		const groupId = result.layers.length > 1 ? makeId('grp') : sourceLayer.groupId
		const existingNamesForCheck =
			outputMode === 'replace' ? doc.layers.filter((l) => l.id !== sourceLayer.id) : doc.layers
		const nextLayersToInsert: Layer[] = result.layers.map((l, i) => {
			let resolvedName = l.name
			if (
				result.layers.length === 1 &&
				existingNamesForCheck.some(
					(ex) => ex.name.trim().toLowerCase() === resolvedName.trim().toLowerCase()
				)
			) {
				if (
					outputMode === 'duplicate' &&
					resolvedName.trim().toLowerCase() === sourceLayer.name.trim().toLowerCase() &&
					l.kind === 'raster' &&
					!l.pixelSpec &&
					!l.patternSpec
				) {
					resolvedName = nextDerivedLayerName(sourceLayer.name, 'Raster', existingNamesForCheck)
				} else {
					resolvedName = nextNumberedLayerName(existingNamesForCheck, resolvedName)
				}
			}
			return {
				...l,
				name: resolvedName,
				id:
					outputMode === 'replace' && i === 0 && result.layers.length === 1
						? sourceLayer.id
						: makeId('layer'),
				...(groupId ? { groupId } : {})
			}
		})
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
									name:
										result.groupName ??
										nextDerivedLayerName(sourceLayer.name, 'Vector', d.groups ?? []),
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

	resizeDocumentCanvas: (width, height, anchor) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const resized = applyCanvasResize(doc, width, height, anchor)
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

			// 1. If 2+ VectorNodes inside the SAME Vector Group are selected -> nest them into a sub-VectorGroupNode
			const nodeTargets = s.selectedVectorTargets.filter(
				(t): t is { kind: 'node'; layerId: string; nodeId: string } => t.kind === 'node'
			)
			if (
				nodeTargets.length >= 2 &&
				nodeTargets.length === s.selectedVectorTargets.length &&
				new Set(nodeTargets.map((t) => t.layerId)).size === 1
			) {
				const layerId = nodeTargets[0]!.layerId
				const parentLayer = doc.layers.find((l) => l.id === layerId)
				const scene = parentLayer
					? (parentLayer.vectorScene ?? resolveLayerVectorScene(parentLayer, doc.brandKit))
					: null
				if (parentLayer && scene && !parentLayer.locked) {
					const grouped = groupNodesInScene(
						scene,
						nodeTargets.map((t) => t.nodeId),
						'Subgroup'
					)
					if (grouped) {
						const updatedLayer = reframeVectorSceneLayer(parentLayer, grouped.scene)
						return {
							...updateActiveDoc(s, (d) =>
								pushDocHistory(
									{
										...d,
										layers: d.layers.map((l) => (l.id === layerId ? updatedLayer : l)),
										modifiedAt: Date.now()
									},
									'Group Vector Objects',
									'layer'
								)
							),
							selectedVectorTargets: [{ kind: 'node', layerId, nodeId: grouped.groupId }]
						}
					}
				}
			}

			// 2. If 2+ top-level layers are selected and ALL are unlocked vector-capable -> Absorb into 1 clean Vector Group!
			const ids = normalizeSelectedIds(
				doc.layers.map((l) => l.id),
				s.selectedLayerIds,
				doc.selectedLayerId
			)
			if (ids.length === 0) return s
			const idSet = new Set(ids)
			const orderedSelected = doc.layers.filter((l) => idSet.has(l.id))
			if (
				orderedSelected.length >= 2 &&
				orderedSelected.every((l) => !l.locked && isVectorCapableLayer(l, doc.brandKit))
			) {
				const groupName = nextNumberedLayerName(doc.layers, 'Vector Group')
				const mergedGroup = mergeLayersIntoVectorGroup(orderedSelected, doc.brandKit, groupName)
				if (mergedGroup) {
					const topIdx = doc.layers.findIndex(
						(l) => l.id === orderedSelected[orderedSelected.length - 1]!.id
					)
					const nextLayers: Layer[] = []
					let inserted = false
					for (let i = 0; i < doc.layers.length; i++) {
						if (i === topIdx && !inserted) {
							nextLayers.push(mergedGroup)
							inserted = true
						}
						if (!idSet.has(doc.layers[i]!.id)) {
							nextLayers.push(doc.layers[i]!)
						}
					}
					if (!inserted) nextLayers.push(mergedGroup)
					return {
						...updateActiveDoc(s, (d) =>
							pushDocHistory(
								{
									...d,
									layers: nextLayers,
									selectedLayerId: mergedGroup.id,
									modifiedAt: Date.now()
								},
								`Group into "${groupName}"`,
								'layer'
							)
						),
						selectedLayerIds: [mergedGroup.id],
						selectedVectorTargets: [],
						toast: {
							id: Date.now(),
							message: `Grouped ${orderedSelected.length} vector layers into "${groupName}"`,
							tone: 'success'
						}
					}
				}
			}

			// 3. Mixed raster / photo / single-layer selection -> classic LayerGroup folder
			const newGroup = {
				id: makeId('grp'),
				name: nextNumberedLayerName(doc.groups ?? [], 'Group'),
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

	updateGroup: (groupId, patch, recordHistory = true, label = 'Edit Group') =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const next: StudioDocument = {
					...doc,
					groups: (doc.groups ?? []).map((g) => (g.id === groupId ? { ...g, ...patch } : g)),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(next, label, 'layer') : next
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

	loadMaskAsSelection: async (id, op = 'replace') => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === id)
		if (!target?.maskDataUrl) return
		if ((op === 'subtract' || op === 'intersect') && !st.activeSelection) {
			st.showToast('No active selection to combine with', 'info')
			return
		}
		const rawSel = await extractSelectionFromMaskDataUrl(target, doc.width, doc.height)
		const clamped = rawSel ? clampSelectionToCanvas(rawSel, doc.width, doc.height) : null
		if (!clamped) {
			st.showToast('Mask has no revealed area to select', 'info')
			return
		}
		const currentSel = get().activeSelection
		const next =
			op === 'replace' || !currentSel
				? clamped
				: await combineCanvasSelections(currentSel, clamped, op, doc.width, doc.height)
		if (!next) {
			set({
				activeSelection: null,
				smartObjectPins: [],
				toast: {
					id: Date.now(),
					message:
						op === 'intersect' ? 'No overlapping pixels — selection cleared' : 'Selection cleared',
					tone: 'info'
				}
			})
			return
		}
		const verb =
			op === 'add'
				? `Added mask from "${target.name}" to selection`
				: op === 'subtract'
					? `Subtracted mask from "${target.name}"`
					: op === 'intersect'
						? `Intersected selection with mask from "${target.name}"`
						: `Loaded mask from "${target.name}" as selection`
		set({
			activeSelection: next,
			smartObjectPins: [],
			toast: { id: Date.now(), message: verb, tone: 'info' }
		})
	},

	loadLayerPixelsAsSelection: async (id, op = 'replace') => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === id)
		if (!target) return
		if ((op === 'subtract' || op === 'intersect') && !st.activeSelection) {
			st.showToast('No active selection to combine with', 'info')
			return
		}
		const rawSel = await extractSelectionFromLayerAlpha(target, doc.width, doc.height)
		const clamped = rawSel ? clampSelectionToCanvas(rawSel, doc.width, doc.height) : null
		if (!clamped) {
			st.showToast(`"${target.name}" has no pixels to select`, 'info')
			return
		}
		const currentSel = get().activeSelection
		const next =
			op === 'replace' || !currentSel
				? clamped
				: await combineCanvasSelections(currentSel, clamped, op, doc.width, doc.height)
		if (!next) {
			set({
				activeSelection: null,
				smartObjectPins: [],
				toast: {
					id: Date.now(),
					message:
						op === 'intersect' ? 'No overlapping pixels — selection cleared' : 'Selection cleared',
					tone: 'info'
				}
			})
			return
		}
		const verb =
			op === 'add'
				? `Added "${target.name}" to selection`
				: op === 'subtract'
					? `Subtracted "${target.name}" from selection`
					: op === 'intersect'
						? `Intersected selection with "${target.name}"`
						: `Selected pixels of "${target.name}"`
		set({
			activeSelection: next,
			smartObjectPins: [],
			toast: { id: Date.now(), message: verb, tone: 'info' }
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
		),

	wrapLayersInSmartContainer: async (explicitIds, opts) => {
		const st = get()
		const doc = getActiveDocument(st)
		const ids =
			explicitIds && explicitIds.length > 0
				? explicitIds
				: normalizeSelectedIds(
						doc.layers.map((l) => l.id),
						st.selectedLayerIds,
						doc.selectedLayerId
					)
		const idSet = new Set(ids)
		const ordered = doc.layers.filter((l) => idSet.has(l.id))
		if (ordered.length === 0) return null

		const sharedGroupId =
			ordered.length === 1
				? ordered[0]!.groupId
				: ordered.every((l) => l.groupId && l.groupId === ordered[0]!.groupId)
					? ordered[0]!.groupId
					: undefined

		const { source, smartLayer } = buildSmartContainerFromLayers(
			ordered,
			doc.groups,
			doc.layers,
			{ width: doc.width, height: doc.height },
			{
				name: opts?.name,
				groupId: sharedGroupId,
				preserveSingleMeta: ordered.length === 1
			}
		)

		const rendered = await renderSmartSourceToDataUrl(source)
		if (rendered) {
			smartLayer.srcDataUrl = rendered.dataUrl
			smartLayer.width = rendered.width
			smartLayer.height = rendered.height
		}

		set((cur) => ({
			...updateActiveDoc(cur, (d) => {
				const removeSet = new Set(ordered.map((l) => l.id))
				let topIdx = -1
				for (let i = 0; i < d.layers.length; i++) {
					if (removeSet.has(d.layers[i]!.id)) topIdx = i
				}
				if (topIdx < 0) return d
				const kept: Layer[] = []
				let inserted = false
				for (let i = 0; i < d.layers.length; i++) {
					if (i === topIdx && !inserted) {
						kept.push(smartLayer)
						inserted = true
					}
					if (!removeSet.has(d.layers[i]!.id)) {
						kept.push(d.layers[i]!)
					}
				}
				if (!inserted) kept.push(smartLayer)
				return pushDocHistory(
					{
						...d,
						layers: kept,
						smartSources: { ...(d.smartSources ?? {}), [source.id]: source },
						selectedLayerId: smartLayer.id
					},
					'Convert to Smart Container',
					'layer'
				)
			}),
			selectedLayerIds: [smartLayer.id],
			selectedNodeIds: [],
			layerEditTarget: 'content',
			toast: {
				id: Date.now(),
				message: `Wrapped ${ordered.length} layer${ordered.length > 1 ? 's' : ''} into "${smartLayer.name}"`,
				tone: 'success'
			}
		}))
		return smartLayer.id
	},

	enterSmartContainer: (layerId) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === layerId)
		if (!target || target.kind !== 'smart' || !target.smartSourceId) return false
		const source = doc.smartSources?.[target.smartSourceId]
		if (!source) {
			st.showToast('Smart Container source data is missing', 'error')
			return false
		}

		const frame: SmartEditFrame = {
			sourceId: source.id,
			layerId: target.id,
			sourceName: target.name || source.name,
			parentName: doc.smartEditStack?.length
				? doc.smartEditStack[doc.smartEditStack.length - 1]!.sourceName
				: doc.name,
			parentWidth: doc.width,
			parentHeight: doc.height,
			parentAspectRatio: doc.aspectRatio,
			parentBackgroundColor: doc.backgroundColor,
			parentLayers: doc.layers,
			parentGroups: doc.groups,
			parentGuides: doc.guides,
			parentSelectedLayerId: doc.selectedLayerId,
			parentHistory: doc.history,
			parentHistoryIndex: doc.historyIndex,
			parentSnapshots: doc.snapshots,
			parentTimeline: doc.timeline
		}

		const subLayers = structuredClone(source.layers)
		const subGroups = source.groups ? structuredClone(source.groups) : undefined
		const subSelectedId = subLayers[subLayers.length - 1]?.id ?? null
		const subAspect = pickClosestAspectRatio(source.width, source.height).aspectRatio

		set((cur) => ({
			...updateActiveDoc(cur, (d) => {
				const enteredDoc: StudioDocument = {
					...d,
					width: source.width,
					height: source.height,
					aspectRatio: subAspect,
					backgroundColor: 'transparent',
					layers: subLayers,
					groups: subGroups,
					guides: undefined,
					selectedLayerId: subSelectedId,
					smartEditStack: [...(d.smartEditStack ?? []), frame],
					snapshots: undefined,
					timeline: undefined,
					history: [],
					historyIndex: 0
				}
				const initSnap = snapshotFromDoc(enteredDoc)
				enteredDoc.history = [
					{
						id: makeId('hist'),
						label: `Open ${frame.sourceName}`,
						kind: 'layer',
						timestamp: new Date().toISOString(),
						snapshot: initSnap
					}
				]
				return enteredDoc
			}),
			selectedLayerIds: subSelectedId ? [subSelectedId] : [],
			selectedNodeIds: [],
			activeSelection: null,
			layerEditTarget: 'content',
			fitRequestSeq: cur.fitRequestSeq + 1
		}))
		return true
	},

	exitSmartContainer: async (targetDepth) => {
		const st = get()
		const doc = getActiveDocument(st)
		const stack = doc.smartEditStack
		if (!stack || stack.length === 0) return false

		const goalDepth =
			typeof targetDepth === 'number'
				? Math.max(0, Math.min(stack.length - 1, Math.floor(targetDepth)))
				: stack.length - 1

		let curWidth = doc.width
		let curHeight = doc.height
		let curLayers = doc.layers
		let curGroups = doc.groups
		let curSources: Record<string, SmartContainerSource> = {
			...(doc.smartSources ? structuredClone(doc.smartSources) : {})
		}
		const remainingStack = [...stack]
		let lastUpdatedCount = 0
		let lastSourceName = ''
		let restoredFrame: SmartEditFrame | null = null

		while (remainingStack.length > goalDepth) {
			const frame = remainingStack.pop()!
			restoredFrame = frame
			lastSourceName = frame.sourceName
			const updatedSource: SmartContainerSource = {
				id: frame.sourceId,
				name: curSources[frame.sourceId]?.name ?? frame.sourceName,
				width: Math.max(1, Math.round(curWidth)),
				height: Math.max(1, Math.round(curHeight)),
				layers: structuredClone(curLayers),
				...(curGroups && curGroups.length > 0 ? { groups: structuredClone(curGroups) } : {})
			}
			curSources[frame.sourceId] = updatedSource

			const rendered = await renderSmartSourceToDataUrl(updatedSource)
			const prop = propagateSmartSourceUpdate(frame.parentLayers, curSources, frame.sourceId, {
				dataUrl: rendered?.dataUrl,
				width: updatedSource.width,
				height: updatedSource.height
			})
			lastUpdatedCount = prop.updatedCount
			curLayers = prop.layers
			curSources = prop.smartSources ?? curSources
			curWidth = frame.parentWidth
			curHeight = frame.parentHeight
			curGroups = frame.parentGroups
		}

		if (!restoredFrame) return false
		const finalFrame = restoredFrame
		const nextSelectedId = finalFrame.layerId || finalFrame.parentSelectedLayerId
		const finalSources = pruneUnusedSmartSources(curLayers, curSources, remainingStack)

		set((cur) => ({
			...updateActiveDoc(cur, (d) => {
				const restoredDoc: StudioDocument = {
					...d,
					width: finalFrame.parentWidth,
					height: finalFrame.parentHeight,
					aspectRatio: finalFrame.parentAspectRatio,
					backgroundColor: finalFrame.parentBackgroundColor,
					layers: curLayers,
					groups: finalFrame.parentGroups,
					guides: finalFrame.parentGuides,
					selectedLayerId: nextSelectedId,
					smartSources: finalSources,
					smartEditStack: remainingStack.length > 0 ? remainingStack : undefined,
					history: finalFrame.parentHistory,
					historyIndex: finalFrame.parentHistoryIndex,
					snapshots: finalFrame.parentSnapshots,
					timeline: finalFrame.parentTimeline
				}
				return pushDocHistory(restoredDoc, `Edit Smart: ${lastSourceName}`, 'layer')
			}),
			selectedLayerIds: nextSelectedId ? [nextSelectedId] : [],
			selectedNodeIds: [],
			activeSelection: null,
			layerEditTarget: 'content',
			fitRequestSeq: cur.fitRequestSeq + 1,
			...(lastUpdatedCount > 1
				? {
						toast: {
							id: Date.now(),
							message: `Updated ${lastUpdatedCount} linked "${lastSourceName}" instances`,
							tone: 'success' as const
						}
					}
				: {})
		}))
		return true
	},

	unpackSmartContainer: (layerId) => {
		let unpackedCount = 0
		set((cur) => {
			const doc = getActiveDocument(cur)
			const idx = doc.layers.findIndex((l) => l.id === layerId)
			if (idx < 0) return {}
			const smartLayer = doc.layers[idx]!
			if (smartLayer.kind !== 'smart' || !smartLayer.smartSourceId) return {}
			const source = doc.smartSources?.[smartLayer.smartSourceId]
			if (!source) return {}

			const { layers: unpackedLayers, groups: unpackedGroups } = unpackSmartContainerLayers(
				smartLayer,
				source
			)
			unpackedCount = unpackedLayers.length
			const unpackedIds = unpackedLayers.map((l) => l.id)
			const primaryId = unpackedIds[unpackedIds.length - 1] ?? null

			return {
				...updateActiveDoc(cur, (d) => {
					const curIdx = d.layers.findIndex((l) => l.id === layerId)
					if (curIdx < 0) return d
					const nextLayers = [
						...d.layers.slice(0, curIdx),
						...unpackedLayers,
						...d.layers.slice(curIdx + 1)
					]
					const nextGroups =
						unpackedGroups.length > 0 ? [...(d.groups ?? []), ...unpackedGroups] : d.groups
					const nextSources = pruneUnusedSmartSources(nextLayers, d.smartSources, d.smartEditStack)
					return pushDocHistory(
						{
							...d,
							layers: nextLayers,
							...(nextGroups ? { groups: nextGroups } : {}),
							smartSources: nextSources,
							selectedLayerId: primaryId
						},
						`Unpack ${smartLayer.name}`,
						'layer'
					)
				}),
				selectedLayerIds: unpackedIds,
				selectedNodeIds: [],
				toast: {
					id: Date.now(),
					message: `Unpacked ${unpackedCount} layer${unpackedCount > 1 ? 's' : ''} from "${smartLayer.name}"`,
					tone: 'success'
				}
			}
		})
		return unpackedCount > 0
	},

	makeSmartInstanceIndependent: (layerId) => {
		let ok = false
		set((cur) => {
			const doc = getActiveDocument(cur)
			const target = doc.layers.find((l) => l.id === layerId)
			if (!target || target.kind !== 'smart' || !target.smartSourceId) return {}
			const source = doc.smartSources?.[target.smartSourceId]
			if (!source) return {}
			const cloned = cloneSmartSourceIndependent(source)
			ok = true
			return {
				...updateActiveDoc(cur, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) =>
								l.id === layerId ? { ...l, smartSourceId: cloned.id } : l
							),
							smartSources: { ...(d.smartSources ?? {}), [cloned.id]: cloned }
						},
						'Make Smart Instance Independent',
						'layer'
					)
				),
				toast: {
					id: Date.now(),
					message: `"${target.name}" is now an independent Smart Container`,
					tone: 'success'
				}
			}
		})
		return ok
	},

	// -------------------------------------------------------------------------
	// Phase 3 Vector Engine: Appearance Stack, Offset, Outline, Expand, Styles & Recolor
	// -------------------------------------------------------------------------

	updateLayerVectorAppearance: (
		layerId,
		appearance,
		commit = true,
		label = 'Edit Appearance',
		sceneNodeId
	) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const target = doc.layers.find((l) => l.id === layerId)
			if (!target || target.locked) return s

			if (target.shapeSpec) {
				const nextSpec = syncShapeSpecFromAppearance(target.shapeSpec, structuredClone(appearance))
				const svgMarkup = serializeVectorSceneToSvg(shapeSpecToVectorScene(nextSpec))
				const srcDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`
				return updateActiveDoc(s, (d) => {
					const nextDoc: StudioDocument = {
						...d,
						layers: d.layers.map((l) =>
							l.id === layerId ? { ...l, shapeSpec: nextSpec, svgMarkup, srcDataUrl } : l
						),
						modifiedAt: Date.now()
					}
					return commit ? pushDocHistory(nextDoc, label, 'layer') : nextDoc
				})
			}

			if (target.vectorScene) {
				const targetNodeIds = sceneNodeId
					? [sceneNodeId]
					: s.vectorIsolation?.layerId === layerId && s.vectorIsolation.selectedNodeIds.length > 0
						? s.vectorIsolation.selectedNodeIds
						: s.selectedVectorTargets
								.filter(
									(t): t is Extract<VectorTargetRef, { kind: 'node' }> =>
										t.kind === 'node' && t.layerId === layerId
								)
								.map((t) => t.nodeId)
				let nextScene = target.vectorScene
				const clonedApp = structuredClone(appearance)
				const applyAllLeaf = (n: VectorNode): VectorNode => {
					if (n.type === 'group') return { ...n, children: n.children.map(applyAllLeaf) }
					return { ...n, appearance: structuredClone(clonedApp) }
				}
				if (targetNodeIds.length > 0) {
					for (const nid of targetNodeIds) {
						nextScene = updateVectorNodeInScene(nextScene, nid, (n) =>
							n.type === 'group'
								? applyAllLeaf(n)
								: { ...n, appearance: structuredClone(clonedApp) }
						)
					}
				} else {
					nextScene = { ...nextScene, root: applyAllLeaf(nextScene.root) as typeof nextScene.root }
				}
				const detached = detachLiveContainerLink(nextScene)
				nextScene = detached.scene
				const detachMsg = commit ? getLiveLinkDetachToast(detached.detachedKind) : null
				const svgMarkup = serializeVectorSceneToSvg(nextScene)
				const srcDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`
				return {
					...updateActiveDoc(s, (d) => {
						const nextDoc: StudioDocument = {
							...d,
							layers: d.layers.map((l) =>
								l.id === layerId ? { ...l, vectorScene: nextScene, svgMarkup, srcDataUrl } : l
							),
							modifiedAt: Date.now()
						}
						return commit ? pushDocHistory(nextDoc, label, 'layer') : nextDoc
					}),
					...(detachMsg ? { toast: { id: Date.now(), message: detachMsg, tone: 'info' } } : {})
				}
			}

			return s
		}),

	applyOffsetPathToLayer: (
		layerId,
		offsetPx,
		join = 'round',
		miterLimit = 4,
		mode = 'new-layer'
	) => {
		let createdId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const target = doc.layers.find((l) => l.id === layerId)
			if (!target || target.locked) return s

			if (!target.shapeSpec && target.vectorScene) {
				const scene = target.vectorScene
				const sceneToArt = sceneToArtboardMatrix(target, scene)
				const activeTarget = resolveActiveEditableVectorTarget(
					doc,
					s.selectedVectorTargets,
					s.vectorIsolation
				)
				const singleNodeId =
					activeTarget?.kind === 'scene-node' && activeTarget.layer.id === layerId
						? activeTarget.nodeId
						: undefined

				const artNodes: VectorPathNode[] = []
				const walk = (n: VectorNode, parentMat: typeof IDENTITY_MATRIX) => {
					if (!n.visible) return
					const m = multiplyMatrix(parentMat, n.transform)
					if (n.type === 'group') {
						for (const ch of n.children) walk(ch, m)
						return
					}
					if (n.type !== 'path' && n.type !== 'primitive') return
					if (singleNodeId && n.id !== singleNodeId) return
					const worldMat = multiplyMatrix(sceneToArt, m)
					const rawPath = n.type === 'path' ? n.path : primitiveNodeToPathSpec(n)
					const worldPath = transformVectorPath(rawPath, worldMat)
					const offPath = offsetVectorPath(worldPath, offsetPx, join, miterLimit)
					if (offPath.subPaths.length === 0) return
					artNodes.push({
						type: 'path',
						id: makeId('vnode'),
						name: `${n.name} · Offset`,
						visible: true,
						locked: false,
						opacity: n.opacity,
						blendMode: n.blendMode,
						transform: IDENTITY_MATRIX,
						path: offPath,
						appearance: structuredClone(n.appearance)
					})
				}
				walk(scene.root, IDENTITY_MATRIX)
				if (artNodes.length === 0) {
					return {
						toast: {
							id: Date.now(),
							message: 'Offset collapsed the shape to empty geometry',
							tone: 'info'
						}
					}
				}
				const builtGroup = buildVectorGroupLayerFromArtboardNodes(
					artNodes,
					nextDerivedLayerName(
						target.name,
						`Offset ${offsetPx > 0 ? '+' : ''}${offsetPx}px`,
						doc.layers
					)
				)
				if (!builtGroup) return s

				if (mode === 'replace' && !singleNodeId) {
					createdId = layerId
					return {
						...updateActiveDoc(s, (d) =>
							pushDocHistory(
								{
									...d,
									layers: d.layers.map((l) =>
										l.id === layerId ? { ...builtGroup, id: layerId, name: l.name } : l
									)
								},
								`Offset Path (${offsetPx > 0 ? '+' : ''}${offsetPx}px)`,
								'layer'
							)
						),
						toast: {
							id: Date.now(),
							message: `Offset Path (${offsetPx > 0 ? '+' : ''}${offsetPx} px) applied`,
							tone: 'success'
						}
					}
				}
				const newId = builtGroup.id
				createdId = newId
				const idx = doc.layers.findIndex((l) => l.id === layerId)
				const insertAt = offsetPx > 0 ? Math.max(0, idx) : idx + 1
				return {
					...updateActiveDoc(s, (d) => {
						const nextLayers = [...d.layers]
						nextLayers.splice(insertAt, 0, builtGroup)
						return pushDocHistory(
							{ ...d, layers: nextLayers, selectedLayerId: newId },
							`Offset Path (${offsetPx > 0 ? '+' : ''}${offsetPx}px)`,
							'layer'
						)
					}),
					selectedLayerIds: [newId],
					selectedVectorTargets: [],
					selectedNodeIds: [],
					toast: {
						id: Date.now(),
						message: `Offset Path (${offsetPx > 0 ? '+' : ''}${offsetPx} px) created`,
						tone: 'success'
					}
				}
			}

			if (!target.shapeSpec) return s
			const basePath = target.shapeSpec.path ?? convertShapeSpecToPath(target.shapeSpec)
			const offsetLocal = offsetVectorPath(basePath, offsetPx, join, miterLimit)
			if (offsetLocal.subPaths.length === 0) {
				return {
					toast: {
						id: Date.now(),
						message: 'Offset collapsed the shape to empty geometry',
						tone: 'info'
					}
				}
			}
			const reframed = reframeVectorPathBounds(offsetLocal, 0, 0, target.shapeSpec.strokeWidth ?? 2)
			const sx = target.scaleX || 1
			const sy = target.scaleY || 1
			const nextX = Math.round(target.x + reframed.x * sx)
			const nextY = Math.round(target.y + reframed.y * sy)
			const nextSpec: VectorShapeSpec = {
				...structuredClone(target.shapeSpec),
				kind: 'path',
				width: reframed.width,
				height: reframed.height,
				path: reframed.path,
				cornerRadii: undefined,
				cornerBasePath: undefined
			}
			const svgMarkup = nextSpec.appearance
				? serializeVectorSceneToSvg(shapeSpecToVectorScene(nextSpec))
				: buildVectorShapeSvg(nextSpec)
			const srcDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`

			if (mode === 'replace') {
				createdId = layerId
				return updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) =>
								l.id === layerId
									? {
											...l,
											x: nextX,
											y: nextY,
											width: reframed.width,
											height: reframed.height,
											shapeSpec: nextSpec,
											svgMarkup,
											srcDataUrl
										}
									: l
							)
						},
						`Offset Path (${offsetPx > 0 ? '+' : ''}${offsetPx}px)`,
						'layer'
					)
				)
			}

			const newId = makeId('layer')
			createdId = newId
			const newLayer: Layer = {
				...structuredClone(target),
				id: newId,
				name: nextDerivedLayerName(
					target.name,
					`Offset ${offsetPx > 0 ? '+' : ''}${offsetPx}px`,
					doc.layers
				),
				x: nextX,
				y: nextY,
				width: reframed.width,
				height: reframed.height,
				shapeSpec: nextSpec,
				vectorScene: undefined,
				svgMarkup,
				srcDataUrl
			}
			const idx = doc.layers.findIndex((l) => l.id === layerId)
			const insertAt = offsetPx > 0 ? Math.max(0, idx) : idx + 1
			return {
				...updateActiveDoc(s, (d) => {
					const nextLayers = [...d.layers]
					nextLayers.splice(insertAt, 0, newLayer)
					return pushDocHistory(
						{ ...d, layers: nextLayers, selectedLayerId: newId },
						`Offset Path (${offsetPx > 0 ? '+' : ''}${offsetPx}px)`,
						'layer'
					)
				}),
				selectedLayerIds: [newId],
				selectedNodeIds: [],
				toast: {
					id: Date.now(),
					message: `Offset Path (${offsetPx > 0 ? '+' : ''}${offsetPx} px) created`,
					tone: 'success'
				}
			}
		})
		return createdId
	},

	outlineLayerStroke: (layerId, sceneNodeId) => {
		let ok = false
		set((s) => {
			const doc = getActiveDocument(s)
			const target = doc.layers.find((l) => l.id === layerId)
			if (!target || target.locked) return s

			if (!target.shapeSpec && target.vectorScene) {
				const explicitTarget = sceneNodeId
					? resolveEditableVectorTargetFromNode(target, sceneNodeId, doc.brandKit)
					: resolveActiveEditableVectorTarget(doc, s.selectedVectorTargets, s.vectorIsolation)
				const singleNodeId =
					explicitTarget?.kind === 'scene-node' && explicitTarget.layer.id === layerId
						? explicitTarget.nodeId
						: undefined

				let outlinedCount = 0
				const outlineNode = (n: VectorNode): VectorNode => {
					if (!n.visible || n.locked) return n
					if (n.type === 'group') {
						let changedChild = false
						const nextChildren = n.children.map((ch) => {
							const nextCh = outlineNode(ch)
							if (nextCh !== ch) changedChild = true
							return nextCh
						})
						return changedChild ? { ...n, children: nextChildren } : n
					}
					if (n.type !== 'path' && n.type !== 'primitive') return n
					if (singleNodeId && n.id !== singleNodeId) return n
					const activeStrokes = n.appearance.strokes.filter(
						(st) => st.visible && st.width > 0.05 && st.paint.kind !== 'none'
					)
					if (activeStrokes.length === 0) return n
					const rawPath = n.type === 'path' ? n.path : primitiveNodeToPathSpec(n)
					const effectiveBase = n.appearance.effects?.some((fx) => fx.enabled)
						? (applyVectorEffectsToPaths(rawPath, n.appearance.effects)[0] ?? rawPath)
						: rawPath
					const primaryStroke = activeStrokes[0]!
					const expanded = expandStrokeToPath(effectiveBase, primaryStroke)
					if (expanded.subPaths.length === 0) return n
					outlinedCount++
					const outlinedApp: VectorAppearance = {
						fills: [
							{
								id: makeId('vfill'),
								visible: true,
								opacity: primaryStroke.opacity,
								blendMode: primaryStroke.blendMode,
								paint: structuredClone(primaryStroke.paint)
							}
						],
						strokes: []
					}
					return {
						id: n.id,
						name: `${n.name} · Outlined`,
						visible: n.visible,
						locked: n.locked,
						opacity: n.opacity,
						blendMode: n.blendMode,
						transform: n.transform,
						type: 'path',
						path: expanded,
						appearance: outlinedApp
					}
				}
				const nextRoot = outlineNode(target.vectorScene.root) as VectorGroupNode
				if (outlinedCount === 0) {
					return {
						toast: {
							id: Date.now(),
							message: 'Selected shape has no visible stroke to outline',
							tone: 'info'
						}
					}
				}
				const updatedScene = { ...target.vectorScene, root: nextRoot }
				const { scene: detachedScene, detachedKind } = detachLiveContainerLink(updatedScene)
				const reframed = reframeVectorSceneLayer(target, detachedScene)
				ok = true
				const detachMsg = getLiveLinkDetachToast(detachedKind)
				return {
					...updateActiveDoc(s, (d) =>
						pushDocHistory(
							{
								...d,
								layers: d.layers.map((l) => (l.id === layerId ? reframed : l)),
								modifiedAt: Date.now()
							},
							'Outline Stroke',
							'layer'
						)
					),
					selectedNodeIds: [],
					widthToolActive: false,
					toast: {
						id: Date.now(),
						message:
							detachMsg ??
							(outlinedCount > 1
								? `Converted ${outlinedCount} strokes to editable filled paths`
								: 'Stroke converted to editable filled path'),
						tone: 'success'
					}
				}
			}

			if (!target.shapeSpec) return s
			const app = ensureShapeSpecAppearance(target.shapeSpec)
			const activeStrokes = app.strokes.filter(
				(st) => st.visible && st.width > 0.05 && st.paint.kind !== 'none'
			)
			if (activeStrokes.length === 0) {
				return {
					toast: {
						id: Date.now(),
						message: 'Selected shape has no visible stroke to outline',
						tone: 'info'
					}
				}
			}
			const basePath = target.shapeSpec.path ?? convertShapeSpecToPath(target.shapeSpec)
			const effectiveBase = app.effects?.some((fx) => fx.enabled)
				? (applyVectorEffectsToPaths(basePath, app.effects)[0] ?? basePath)
				: basePath
			const primaryStroke = activeStrokes[0]!
			const expanded = expandStrokeToPath(effectiveBase, primaryStroke)
			if (expanded.subPaths.length === 0) return s

			const reframed = reframeVectorPathBounds(expanded, 0, 0, 0)
			const fillColor =
				primaryStroke.paint.kind === 'solid'
					? primaryStroke.paint.color
					: primaryStroke.paint.kind === 'linear-gradient' ||
						  primaryStroke.paint.kind === 'radial-gradient' ||
						  primaryStroke.paint.kind === 'conic-gradient'
						? (primaryStroke.paint.stops[0]?.color ?? '#201815')
						: '#201815'
			const outlinedApp: VectorAppearance = {
				fills: [
					{
						id: makeId('vfill'),
						visible: true,
						opacity: primaryStroke.opacity,
						blendMode: primaryStroke.blendMode,
						paint: structuredClone(primaryStroke.paint)
					}
				],
				strokes: []
			}
			const nextSpec: VectorShapeSpec = {
				kind: 'path',
				width: reframed.width,
				height: reframed.height,
				fillColor,
				fillOpacity: primaryStroke.opacity,
				strokeColor: 'none',
				strokeWidth: 0,
				path: reframed.path,
				appearance: outlinedApp
			}
			const svgMarkup = serializeVectorSceneToSvg(shapeSpecToVectorScene(nextSpec))
			const srcDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`
			const sx = target.scaleX || 1
			const sy = target.scaleY || 1
			ok = true
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) =>
								l.id === layerId
									? {
											...l,
											name: `${l.name} · Outlined`,
											x: Math.round(l.x + reframed.x * sx),
											y: Math.round(l.y + reframed.y * sy),
											width: reframed.width,
											height: reframed.height,
											shapeSpec: nextSpec,
											svgMarkup,
											srcDataUrl
										}
									: l
							)
						},
						'Outline Stroke',
						'layer'
					)
				),
				selectedNodeIds: [],
				widthToolActive: false,
				toast: {
					id: Date.now(),
					message: 'Stroke converted to editable filled path',
					tone: 'success'
				}
			}
		})
		return ok
	},

	expandLayerAppearance: (layerId) => {
		let ok = false
		set((s) => {
			const doc = getActiveDocument(s)
			const target = doc.layers.find((l) => l.id === layerId)
			if (!target || target.locked) return s

			if (!target.shapeSpec && target.vectorScene) {
				const scene = target.vectorScene
				const sceneToArt = sceneToArtboardMatrix(target, scene)
				const artNodes: VectorPathNode[] = []
				const walkExpand = (n: VectorNode, parentMat: typeof IDENTITY_MATRIX) => {
					if (!n.visible) return
					const m = multiplyMatrix(parentMat, n.transform)
					if (n.type === 'group') {
						for (const ch of n.children) walkExpand(ch, m)
						return
					}
					if (n.type !== 'path' && n.type !== 'primitive') return
					const worldMat = multiplyMatrix(sceneToArt, m)
					const basePath = n.type === 'path' ? n.path : primitiveNodeToPathSpec(n)
					const effPaths = n.appearance.effects?.some((fx) => fx.enabled)
						? applyVectorEffectsToPaths(basePath, n.appearance.effects)
						: [basePath]
					for (const pSpec of effPaths) {
						for (const fl of n.appearance.fills) {
							if (!fl.visible || fl.paint.kind === 'none' || fl.opacity <= 0.001) continue
							artNodes.push({
								type: 'path',
								id: makeId('vnode'),
								name: `${n.name} Fill`,
								visible: true,
								locked: false,
								opacity: fl.opacity * n.opacity,
								blendMode: fl.blendMode,
								transform: IDENTITY_MATRIX,
								path: transformVectorPath(pSpec, worldMat),
								appearance: {
									fills: [
										{ ...structuredClone(fl), id: makeId('vfill'), opacity: 1, blendMode: 'normal' }
									],
									strokes: []
								}
							})
						}
						for (const stEntry of n.appearance.strokes) {
							if (!stEntry.visible || stEntry.width <= 0.05 || stEntry.paint.kind === 'none')
								continue
							const expStroke = expandStrokeToPath(pSpec, stEntry)
							if (expStroke.subPaths.length === 0) continue
							artNodes.push({
								type: 'path',
								id: makeId('vnode'),
								name: `${n.name} Stroke`,
								visible: true,
								locked: false,
								opacity: stEntry.opacity * n.opacity,
								blendMode: stEntry.blendMode,
								transform: IDENTITY_MATRIX,
								path: transformVectorPath(expStroke, worldMat),
								appearance: {
									fills: [
										{
											id: makeId('vfill'),
											visible: true,
											opacity: 1,
											blendMode: 'normal',
											paint: structuredClone(stEntry.paint)
										}
									],
									strokes: []
								}
							})
						}
					}
				}
				walkExpand(scene.root, IDENTITY_MATRIX)
				if (artNodes.length === 0) return s
				const groupLayer = buildVectorGroupLayerFromArtboardNodes(
					artNodes,
					`${target.name} · Expanded`
				)
				if (!groupLayer) return s
				ok = true
				return {
					...updateActiveDoc(s, (d) =>
						pushDocHistory(
							{
								...d,
								layers: d.layers.map((l) => (l.id === layerId ? { ...groupLayer, id: layerId } : l))
							},
							'Expand Appearance',
							'layer'
						)
					),
					selectedNodeIds: [],
					selectedVectorTargets: [],
					widthToolActive: false,
					toast: {
						id: Date.now(),
						message: `Expanded Appearance into ${artNodes.length} editable path${artNodes.length > 1 ? 's' : ''}`,
						tone: 'success'
					}
				}
			}

			if (!target.shapeSpec) return s
			const app = ensureShapeSpecAppearance(target.shapeSpec)
			const basePath = target.shapeSpec.path ?? convertShapeSpecToPath(target.shapeSpec)
			const effectivePaths = app.effects?.some((fx) => fx.enabled)
				? applyVectorEffectsToPaths(basePath, app.effects)
				: [basePath]
			if (effectivePaths.length === 0) return s

			// Resolve bottom-to-top fill & stroke order and bake every visible pass into editable PathNodes!
			const orderedIds = app.order && app.order.length > 0 ? app.order : []
			const ordered: Array<
				{ kind: 'fill'; entry: VectorFillEntry } | { kind: 'stroke'; entry: VectorStrokeEntry }
			> = []
			if (orderedIds.length > 0) {
				const fm = new Map(app.fills.map((f) => [f.id, f]))
				const sm = new Map(app.strokes.map((st) => [st.id, st]))
				const seen = new Set<string>()
				for (const id of orderedIds) {
					if (fm.has(id)) {
						ordered.push({ kind: 'fill', entry: fm.get(id)! })
						seen.add(id)
					} else if (sm.has(id)) {
						ordered.push({ kind: 'stroke', entry: sm.get(id)! })
						seen.add(id)
					}
				}
				for (const f of app.fills) if (!seen.has(f.id)) ordered.push({ kind: 'fill', entry: f })
				for (const st of app.strokes)
					if (!seen.has(st.id)) ordered.push({ kind: 'stroke', entry: st })
			} else {
				for (const f of app.fills) ordered.push({ kind: 'fill', entry: f })
				for (const st of app.strokes) ordered.push({ kind: 'stroke', entry: st })
			}

			const artNodes: VectorPathNode[] = []
			const sx = target.scaleX || 1
			const sy = target.scaleY || 1
			const toArtPath = (spec: VectorPathSpec): VectorPathSpec => ({
				...spec,
				subPaths: spec.subPaths.map((sp) => ({
					...sp,
					id: makeId('sub'),
					nodes: sp.nodes.map((nd) => ({
						...nd,
						id: makeId('nd'),
						x: target.x + nd.x * sx,
						y: target.y + nd.y * sy,
						inX: nd.inX * sx,
						inY: nd.inY * sy,
						outX: nd.outX * sx,
						outY: nd.outY * sy
					}))
				}))
			})

			for (const pSpec of effectivePaths) {
				for (const it of ordered) {
					if (it.kind === 'fill') {
						if (!it.entry.visible || it.entry.paint.kind === 'none' || it.entry.opacity <= 0.001) {
							continue
						}
						artNodes.push({
							type: 'path',
							id: makeId('vnode'),
							name: 'Expanded Fill',
							visible: true,
							locked: false,
							opacity: it.entry.opacity,
							blendMode: it.entry.blendMode,
							transform: IDENTITY_MATRIX,
							path: toArtPath(pSpec),
							appearance: {
								fills: [
									{
										...structuredClone(it.entry),
										id: makeId('vfill'),
										opacity: 1,
										blendMode: 'normal'
									}
								],
								strokes: []
							}
						})
					} else {
						if (
							!it.entry.visible ||
							it.entry.width <= 0.05 ||
							it.entry.paint.kind === 'none' ||
							it.entry.opacity <= 0.001
						) {
							continue
						}
						const expStroke = expandStrokeToPath(pSpec, it.entry)
						if (expStroke.subPaths.length === 0) continue
						artNodes.push({
							type: 'path',
							id: makeId('vnode'),
							name: 'Expanded Stroke',
							visible: true,
							locked: false,
							opacity: it.entry.opacity,
							blendMode: it.entry.blendMode,
							transform: IDENTITY_MATRIX,
							path: toArtPath(expStroke),
							appearance: {
								fills: [
									{
										id: makeId('vfill'),
										visible: true,
										opacity: 1,
										blendMode: 'normal',
										paint: structuredClone(it.entry.paint)
									}
								],
								strokes: []
							}
						})
					}
				}
			}

			if (artNodes.length === 0) return s
			const groupLayer = buildVectorGroupLayerFromArtboardNodes(
				artNodes,
				`${target.name} · Expanded`
			)
			if (!groupLayer) return s
			ok = true
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) => (l.id === layerId ? { ...groupLayer, id: layerId } : l))
						},
						'Expand Appearance',
						'layer'
					)
				),
				selectedNodeIds: [],
				widthToolActive: false,
				toast: {
					id: Date.now(),
					message: `Expanded Appearance into ${artNodes.length} editable path${artNodes.length > 1 ? 's' : ''}`,
					tone: 'success'
				}
			}
		})
		return ok
	},

	saveGraphicStyleFromLayer: (layerId, name) => {
		let createdId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const target = doc.layers.find((l) => l.id === layerId)
			if (!target) return s
			let appearance: VectorAppearance | null = null
			if (target.shapeSpec) {
				appearance = ensureShapeSpecAppearance(target.shapeSpec)
			} else if (target.vectorScene) {
				const findFirstLeaf = (n: VectorNode): VectorAppearance | null => {
					if (n.type !== 'group') return n.appearance
					for (const ch of n.children) {
						const found = findFirstLeaf(ch)
						if (found) return found
					}
					return null
				}
				appearance = findFirstLeaf(target.vectorScene.root)
			}
			if (!appearance) return s
			const id = makeId('gstyle')
			createdId = id
			const existing = doc.graphicStyles ?? []
			const style: VectorGraphicStyle = {
				id,
				name: name?.trim() || `Style ${existing.length + 1}`,
				appearance: structuredClone(appearance)
			}
			return {
				...updateActiveDoc(s, (d) => ({
					...d,
					graphicStyles: [...(d.graphicStyles ?? []), style],
					modifiedAt: Date.now()
				})),
				toast: {
					id: Date.now(),
					message: `Saved Graphic Style "${style.name}"`,
					tone: 'success'
				}
			}
		})
		return createdId
	},

	applyGraphicStyleToLayer: (layerId, styleId) => {
		const doc = getActiveDocument(get())
		const allStyles = [...STARTER_GRAPHIC_STYLES, ...(doc.graphicStyles ?? [])]
		const found = allStyles.find((st) => st.id === styleId)
		if (!found) return false
		// Clone with fresh IDs while preserving order mapping
		const idMap = new Map<string, string>()
		const fills = found.appearance.fills.map((f) => {
			const nid = makeId('vfill')
			idMap.set(f.id, nid)
			return { ...structuredClone(f), id: nid }
		})
		const strokes = found.appearance.strokes.map((st) => {
			const nid = makeId('vstrk')
			idMap.set(st.id, nid)
			return { ...structuredClone(st), id: nid }
		})
		const order = found.appearance.order
			?.map((oldId) => idMap.get(oldId))
			.filter((x): x is string => Boolean(x))
		const effects = found.appearance.effects?.map((fx) => ({
			...structuredClone(fx),
			id: makeId('vfx')
		}))
		get().updateLayerVectorAppearance(
			layerId,
			{
				fills,
				strokes,
				...(order && order.length > 0 ? { order } : {}),
				...(effects && effects.length > 0 ? { effects } : {})
			},
			true,
			`Style: ${found.name}`
		)
		return true
	},

	deleteGraphicStyle: (styleId) =>
		set((s) =>
			updateActiveDoc(s, (d) => ({
				...d,
				graphicStyles: (d.graphicStyles ?? []).filter((st) => st.id !== styleId),
				modifiedAt: Date.now()
			}))
		),

	recolorVectorLayers: (layerIds, colorMap, commit = true) => {
		let changedCount = 0
		set((s) => {
			const doc = getActiveDocument(s)
			const idSet = new Set(layerIds)
			const nextLayers = doc.layers.map((l) => {
				if (!idSet.has(l.id) || l.locked) return l
				const res = remapLayerVectorColors(l, colorMap)
				if (res.changed) changedCount++
				return res.layer
			})
			if (changedCount === 0 && !commit) return s
			return updateActiveDoc(s, (d) => {
				const nextDoc: StudioDocument = {
					...d,
					layers: nextLayers,
					modifiedAt: Date.now()
				}
				return commit ? pushDocHistory(nextDoc, 'Recolor Artwork', 'layer') : nextDoc
			})
		})
		return changedCount
	},

	applyGlobalSwatchToSelectedVector: (swatchId, hex, slot) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (!target?.shapeSpec || target.locked) return false
		const app = ensureShapeSpecAppearance(target.shapeSpec)
		if (slot === 'fill') {
			if (app.fills.length === 0) {
				app.fills.push({
					id: makeId('vfill'),
					visible: true,
					opacity: 1,
					blendMode: 'normal',
					paint: { kind: 'solid', color: hex, globalSwatchId: swatchId }
				})
			} else {
				app.fills[0] = {
					...app.fills[0]!,
					visible: true,
					opacity: Math.max(0.1, app.fills[0]!.opacity),
					paint: { kind: 'solid', color: hex, globalSwatchId: swatchId }
				}
			}
		} else {
			if (app.strokes.length === 0) {
				app.strokes.push({
					id: makeId('vstrk'),
					visible: true,
					opacity: 1,
					blendMode: 'normal',
					paint: { kind: 'solid', color: hex, globalSwatchId: swatchId },
					width: Math.max(2, target.shapeSpec.strokeWidth || 2),
					align: 'center',
					cap: 'round',
					join: 'round',
					miterLimit: 4
				})
			} else {
				app.strokes[0] = {
					...app.strokes[0]!,
					visible: true,
					paint: { kind: 'solid', color: hex, globalSwatchId: swatchId }
				}
			}
		}
		st.updateLayerVectorAppearance(target.id, app, true, 'Apply Global Swatch')
		return true
	},

	// =========================================================================
	// Phase 4: Interactive Gradients, Gradient Mesh, Blend, Repeat, Warp & Live Paint
	// =========================================================================

	updateLayerVectorFillPaint: (
		layerId,
		paint: VectorPaint,
		commit = true,
		label = 'Edit Gradient',
		sceneNodeId
	) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === layerId)
		if (!target || target.locked) return
		if (target.shapeSpec) {
			const app = ensureShapeSpecAppearance(target.shapeSpec)
			if (app.fills.length === 0) {
				app.fills.push({
					id: makeId('vfill'),
					visible: true,
					opacity: 1,
					blendMode: 'normal',
					paint
				})
			} else {
				app.fills[0] = {
					...app.fills[0]!,
					visible: true,
					opacity: Math.max(0.05, app.fills[0]!.opacity),
					paint
				}
			}
			st.updateLayerVectorAppearance(layerId, app, commit, label)
			return
		}
		if (target.vectorScene) {
			const resolved = sceneNodeId
				? resolveEditableVectorTargetFromNode(target, sceneNodeId, doc.brandKit)
				: resolveActiveEditableVectorTarget(doc, st.selectedVectorTargets, st.vectorIsolation, {
						fallbackToFirstLeaf: true
					})
			if (!resolved || resolved.kind !== 'scene-node' || resolved.layer.id !== layerId) return
			const built = buildEditableTargetFillPaintPatch(target, resolved, paint)
			if (!built) return
			const detachMsg = commit ? getLiveLinkDetachToast(built.detachedKind) : null
			set((s) => ({
				...updateActiveDoc(s, (d) => {
					const nextDoc: StudioDocument = {
						...d,
						layers: d.layers.map((l) => (l.id === layerId ? { ...l, ...built.patch } : l)),
						modifiedAt: Date.now()
					}
					return commit ? pushDocHistory(nextDoc, label, 'layer') : nextDoc
				}),
				...(detachMsg ? { toast: { id: Date.now(), message: detachMsg, tone: 'info' } } : {})
			}))
		}
	},

	updateLayerGradientMesh: (
		layerId,
		mesh: VectorGradientMeshSpec | undefined,
		commit = true,
		label = 'Gradient Mesh',
		sceneNodeId
	) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const target = doc.layers.find((l) => l.id === layerId)
			if (!target || target.locked) return s
			if (target.shapeSpec) {
				return updateActiveDoc(s, (d) => {
					const t = d.layers.find((l) => l.id === layerId)
					if (!t?.shapeSpec || t.locked) return d
					const basePath = t.shapeSpec.path ?? convertShapeSpecToPath(t.shapeSpec)
					const nextSpec: VectorShapeSpec = {
						...t.shapeSpec,
						kind: 'path',
						path: basePath,
						mesh
					}
					const nextSvg = serializeVectorSceneToSvg(shapeSpecToVectorScene(nextSpec))
					const nextDoc: StudioDocument = {
						...d,
						layers: d.layers.map((l) =>
							l.id === layerId
								? {
										...l,
										shapeSpec: nextSpec,
										svgMarkup: nextSvg,
										srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(nextSvg)}`
									}
								: l
						),
						modifiedAt: Date.now()
					}
					return commit ? pushDocHistory(nextDoc, label, 'layer') : nextDoc
				})
			}
			if (target.vectorScene) {
				const resolved = sceneNodeId
					? resolveEditableVectorTargetFromNode(target, sceneNodeId, doc.brandKit)
					: resolveActiveEditableVectorTarget(doc, s.selectedVectorTargets, s.vectorIsolation, {
							fallbackToFirstLeaf: true
						})
				if (!resolved || resolved.kind !== 'scene-node' || resolved.layer.id !== layerId) return s
				const built = buildEditableTargetMeshPatch(target, resolved, mesh)
				if (!built) return s
				const detachMsg = commit ? getLiveLinkDetachToast(built.detachedKind) : null
				return {
					...updateActiveDoc(s, (d) => {
						const nextDoc: StudioDocument = {
							...d,
							layers: d.layers.map((l) => (l.id === layerId ? { ...l, ...built.patch } : l)),
							modifiedAt: Date.now()
						}
						return commit ? pushDocHistory(nextDoc, label, 'layer') : nextDoc
					}),
					...(detachMsg ? { toast: { id: Date.now(), message: detachMsg, tone: 'info' } } : {})
				}
			}
			return s
		}),

	makeVectorBlend: (layerIdsOverride, opts) => {
		const st = get()
		const doc = getActiveDocument(st)
		const rawIds = layerIdsOverride ?? getSelectedLayerIds(st)
		const targets = doc.layers.filter(
			(l) => rawIds.includes(l.id) && !l.locked && isVectorCapableLayer(l)
		)
		if (targets.length < 2) {
			set({
				toast: {
					id: Date.now(),
					message: 'Select at least 2 vector shapes to create a Blend',
					tone: 'info'
				}
			})
			return null
		}
		const merged = mergeLayersIntoVectorGroup(
			targets,
			doc.brandKit,
			nextNumberedLayerName(doc.layers, 'Blend')
		)
		if (!merged || !merged.vectorScene) return null
		const spine = createDefaultBlendSpineFromNodes(merged.vectorScene.root.children)
		const blendSpec: VectorBlendSpec = {
			spacing: opts?.spacing ?? 'steps',
			steps: opts?.steps ?? 8,
			distancePx: opts?.distancePx ?? 16,
			orientToPath: opts?.orientToPath ?? false,
			reversedStack: opts?.reversedStack ?? false,
			spine: opts?.spine ?? spine
		}
		const blendScene = {
			...merged.vectorScene,
			root: { ...merged.vectorScene.root, blendSpec }
		}
		const finalLayer = reframeVectorSceneLayer(merged, blendScene)
		const removeSet = new Set(targets.map((l) => l.id))
		const insertIdx = doc.layers.findIndex((l) => removeSet.has(l.id))
		set((s) => ({
			...updateActiveDoc(s, (d) => {
				const kept = d.layers.filter((l) => !removeSet.has(l.id))
				const idx = Math.max(0, Math.min(kept.length, insertIdx))
				kept.splice(idx, 0, finalLayer)
				return pushDocHistory(
					{ ...d, layers: kept, selectedLayerId: finalLayer.id, modifiedAt: Date.now() },
					'Make Blend',
					'layer'
				)
			}),
			selectedLayerIds: [finalLayer.id],
			selectedVectorTargets: [],
			toast: {
				id: Date.now(),
				message: `Created Blend (${blendSpec.steps} steps)`,
				tone: 'success'
			}
		}))
		return finalLayer.id
	},

	updateVectorBlendSpec: (layerId, patch, commit = true) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === layerId)
				if (!target || target.locked || !target.vectorScene?.root.blendSpec) return doc
				const nextBlend: VectorBlendSpec = { ...target.vectorScene.root.blendSpec, ...patch }
				const nextScene = {
					...target.vectorScene,
					root: { ...target.vectorScene.root, blendSpec: nextBlend }
				}
				const nextLayer: Layer = {
					...target,
					...syncVectorSceneLayerFields(nextScene)
				}
				const nextDoc: StudioDocument = {
					...doc,
					layers: doc.layers.map((l) => (l.id === layerId ? nextLayer : l)),
					modifiedAt: Date.now()
				}
				return commit ? pushDocHistory(nextDoc, 'Edit Blend', 'layer') : nextDoc
			})
		),

	replaceVectorBlendSpine: (blendLayerId, spineLayerId) => {
		const st = get()
		const doc = getActiveDocument(st)
		const blendLayer = doc.layers.find((l) => l.id === blendLayerId)
		const spineLayer = doc.layers.find((l) => l.id === spineLayerId)
		if (!blendLayer?.vectorScene?.root.blendSpec || !spineLayer?.shapeSpec || blendLayer.locked) {
			return false
		}
		const rawSpine = spineLayer.shapeSpec.path ?? convertShapeSpecToPath(spineLayer.shapeSpec)
		const spineScene = shapeSpecToVectorScene(spineLayer.shapeSpec)
		const spineToArt = sceneToArtboardMatrix(spineLayer, spineScene)
		const blendToArt = sceneToArtboardMatrix(blendLayer, blendLayer.vectorScene)
		const artToBlend = invertMatrix(blendToArt) ?? IDENTITY_MATRIX
		const spineToBlend = multiplyMatrix(artToBlend, spineToArt)
		const localSpine = transformVectorPath(rawSpine, spineToBlend)
		const nextBlend: VectorBlendSpec = {
			...blendLayer.vectorScene.root.blendSpec,
			spine: localSpine
		}
		const nextScene = {
			...blendLayer.vectorScene,
			root: { ...blendLayer.vectorScene.root, blendSpec: nextBlend }
		}
		const updatedLayer = reframeVectorSceneLayer(blendLayer, nextScene)
		set((s) => ({
			...updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers
							.filter((l) => l.id !== spineLayerId)
							.map((l) => (l.id === blendLayerId ? updatedLayer : l)),
						selectedLayerId: blendLayerId,
						modifiedAt: Date.now()
					},
					'Replace Blend Spine',
					'layer'
				)
			),
			selectedLayerIds: [blendLayerId],
			toast: { id: Date.now(), message: 'Replaced Blend Spine', tone: 'success' }
		}))
		return true
	},

	reverseVectorBlendSpine: (layerId) => {
		const doc = getActiveDocument(get())
		const target = doc.layers.find((l) => l.id === layerId)
		if (!target?.vectorScene?.root.blendSpec || target.locked) return false
		const rev = reverseBlendSpine(
			target.vectorScene.root.blendSpec,
			target.vectorScene.root.children
		)
		get().updateVectorBlendSpec(layerId, { spine: rev.spine }, true)
		return true
	},

	reverseVectorBlendOrder: (layerId) => {
		const doc = getActiveDocument(get())
		const target = doc.layers.find((l) => l.id === layerId)
		if (!target?.vectorScene?.root.blendSpec || target.locked) return false
		get().updateVectorBlendSpec(
			layerId,
			{ reversedStack: !target.vectorScene.root.blendSpec.reversedStack },
			true
		)
		return true
	},

	expandVectorBlend: (layerId) => {
		let ok = false
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === layerId)
				if (!target?.vectorScene?.root.blendSpec || target.locked) return doc
				const expandedRoot = expandVectorBlendGroup(target.vectorScene.root)
				const nextScene = { ...target.vectorScene, root: expandedRoot }
				const updated = reframeVectorSceneLayer(target, nextScene)
				ok = true
				return pushDocHistory(
					{
						...doc,
						layers: doc.layers.map((l) => (l.id === layerId ? updated : l)),
						modifiedAt: Date.now()
					},
					'Expand Blend',
					'layer'
				)
			})
		)
		if (ok) {
			set({
				toast: { id: Date.now(), message: 'Expanded Blend to editable shapes', tone: 'success' }
			})
		}
		return ok
	},

	setLayerVectorRepeat: (layerId, repeat: VectorRepeatSpec | undefined, commit = true) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === layerId)
				if (!target || target.locked) return doc
				if (target.shapeSpec) {
					const app = ensureShapeSpecAppearance(target.shapeSpec)
					const nextApp: VectorAppearance = { ...app, repeat }
					const nextSpec = syncShapeSpecFromAppearance(target.shapeSpec, nextApp)
					const nextSvg = serializeVectorSceneToSvg(shapeSpecToVectorScene(nextSpec))
					const nextDoc: StudioDocument = {
						...doc,
						layers: doc.layers.map((l) =>
							l.id === layerId
								? {
										...l,
										shapeSpec: nextSpec,
										svgMarkup: nextSvg,
										srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(nextSvg)}`
									}
								: l
						),
						modifiedAt: Date.now()
					}
					return commit
						? pushDocHistory(nextDoc, repeat ? `Repeat: ${repeat.kind}` : 'Release Repeat', 'layer')
						: nextDoc
				}
				if (target.vectorScene) {
					const nextScene = {
						...target.vectorScene,
						root: { ...target.vectorScene.root, repeat }
					}
					const nextDoc: StudioDocument = {
						...doc,
						layers: doc.layers.map((l) =>
							l.id === layerId ? { ...l, ...syncVectorSceneLayerFields(nextScene) } : l
						),
						modifiedAt: Date.now()
					}
					return commit
						? pushDocHistory(nextDoc, repeat ? `Repeat: ${repeat.kind}` : 'Release Repeat', 'layer')
						: nextDoc
				}
				return doc
			})
		),

	expandLayerVectorRepeat: (layerId) => {
		let ok = false
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === layerId)
				if (!target || target.locked) return doc
				if (target.shapeSpec?.appearance?.repeat) {
					const sc = shapeSpecToVectorScene(target.shapeSpec)
					const pathNode = sc.root.children[0]
					if (!pathNode) return doc
					const expandedRoot = expandRepeatNodeToGroup(pathNode, target.shapeSpec.appearance.repeat)
					const nextScene = { ...sc, root: expandedRoot }
					const baseLayer: Layer = {
						...target,
						shapeSpec: undefined,
						vectorScene: nextScene
					}
					const reframed = reframeVectorSceneLayer(baseLayer, nextScene)
					ok = true
					return pushDocHistory(
						{
							...doc,
							layers: doc.layers.map((l) => (l.id === layerId ? reframed : l)),
							modifiedAt: Date.now()
						},
						'Expand Repeat',
						'layer'
					)
				}
				if (target.vectorScene?.root.repeat) {
					const expandedRoot = expandRepeatNodeToGroup(
						target.vectorScene.root,
						target.vectorScene.root.repeat
					)
					const nextScene = { ...target.vectorScene, root: expandedRoot }
					const reframed = reframeVectorSceneLayer(target, nextScene)
					ok = true
					return pushDocHistory(
						{
							...doc,
							layers: doc.layers.map((l) => (l.id === layerId ? reframed : l)),
							modifiedAt: Date.now()
						},
						'Expand Repeat',
						'layer'
					)
				}
				return doc
			})
		)
		if (ok) {
			set({
				toast: { id: Date.now(), message: 'Expanded Repeat to Vector Group', tone: 'success' }
			})
		}
		return ok
	},

	setLayerVectorEnvelope: (layerId, envelope: VectorEnvelopeSpec | undefined, commit = true) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === layerId)
				if (!target || target.locked) return doc
				if (target.shapeSpec) {
					const app = ensureShapeSpecAppearance(target.shapeSpec)
					const nextApp: VectorAppearance = { ...app, envelope }
					const nextSpec = syncShapeSpecFromAppearance(target.shapeSpec, nextApp)
					const nextSvg = serializeVectorSceneToSvg(shapeSpecToVectorScene(nextSpec))
					const nextDoc: StudioDocument = {
						...doc,
						layers: doc.layers.map((l) =>
							l.id === layerId
								? {
										...l,
										shapeSpec: nextSpec,
										svgMarkup: nextSvg,
										srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(nextSvg)}`
									}
								: l
						),
						modifiedAt: Date.now()
					}
					return commit
						? pushDocHistory(
								nextDoc,
								envelope ? `Warp: ${envelope.preset}` : 'Release Envelope',
								'layer'
							)
						: nextDoc
				}
				if (target.vectorScene) {
					const nextScene = {
						...target.vectorScene,
						root: { ...target.vectorScene.root, envelope }
					}
					const nextDoc: StudioDocument = {
						...doc,
						layers: doc.layers.map((l) =>
							l.id === layerId ? { ...l, ...syncVectorSceneLayerFields(nextScene) } : l
						),
						modifiedAt: Date.now()
					}
					return commit
						? pushDocHistory(
								nextDoc,
								envelope ? `Warp: ${envelope.preset}` : 'Release Envelope',
								'layer'
							)
						: nextDoc
				}
				return doc
			})
		),

	expandLayerVectorEnvelope: (layerId) => {
		let ok = false
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === layerId)
				if (!target || target.locked) return doc
				if (target.shapeSpec?.appearance?.envelope?.enabled) {
					const basePath = target.shapeSpec.path ?? convertShapeSpecToPath(target.shapeSpec)
					const b = computePathTightBounds(basePath)
					if (!b) return doc
					const warped = applyEnvelopeToPath(basePath, b, target.shapeSpec.appearance.envelope)
					const nextApp: VectorAppearance = { ...target.shapeSpec.appearance, envelope: undefined }
					const nextSpec: VectorShapeSpec = {
						...syncShapeSpecFromAppearance(target.shapeSpec, nextApp),
						kind: 'path',
						path: warped
					}
					const reframed = reframeVectorPathBounds(warped, target.x, target.y, nextSpec.strokeWidth)
					const finalSpec: VectorShapeSpec = {
						...nextSpec,
						width: reframed.width,
						height: reframed.height,
						path: reframed.path
					}
					const svg = serializeVectorSceneToSvg(shapeSpecToVectorScene(finalSpec))
					ok = true
					return pushDocHistory(
						{
							...doc,
							layers: doc.layers.map((l) =>
								l.id === layerId
									? {
											...l,
											x: reframed.x,
											y: reframed.y,
											width: reframed.width,
											height: reframed.height,
											shapeSpec: finalSpec,
											svgMarkup: svg,
											srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
										}
									: l
							),
							modifiedAt: Date.now()
						},
						'Expand Envelope Warp',
						'layer'
					)
				}
				if (target.vectorScene?.root.envelope?.enabled) {
					const gb = computeVectorNodeBounds({
						...target.vectorScene.root,
						envelope: undefined,
						transform: IDENTITY_MATRIX
					})
					if (!gb) return doc
					const warped = applyEnvelopeToVectorNode(
						{ ...target.vectorScene.root, envelope: undefined, transform: IDENTITY_MATRIX },
						gb,
						target.vectorScene.root.envelope
					)
					if (warped.type !== 'group') return doc
					const nextScene = { ...target.vectorScene, root: warped }
					const reframed = reframeVectorSceneLayer(target, nextScene)
					ok = true
					return pushDocHistory(
						{
							...doc,
							layers: doc.layers.map((l) => (l.id === layerId ? reframed : l)),
							modifiedAt: Date.now()
						},
						'Expand Envelope Warp',
						'layer'
					)
				}
				return doc
			})
		)
		if (ok) {
			set({
				toast: { id: Date.now(), message: 'Expanded Envelope Warp to curves', tone: 'success' }
			})
		}
		return ok
	},

	applyTransformEachToSelection: (opts) => {
		let count = 0
		set((s) => {
			const doc = getActiveDocument(s)
			const selIds = new Set(getSelectedLayerIds(s))
			let idx = 0
			const nextLayers = doc.layers.map((l) => {
				if (!selIds.has(l.id) || l.locked) return l
				count++
				return applyTransformEachToLayer(l, opts, idx++)
			})
			if (count === 0) return s
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, layers: nextLayers, modifiedAt: Date.now() },
						'Transform Each',
						'layer'
					)
				),
				toast: {
					id: Date.now(),
					message: `Transformed ${count} layer${count === 1 ? '' : 's'}`,
					tone: 'success'
				}
			}
		})
		return count
	},

	commitLivePaintFace: (face, fillColor) => {
		const fitted = buildVectorPathFromLivePaintFace(face)
		if (!fitted) return null
		const id = makeId('layer')
		const spec: VectorShapeSpec = {
			kind: 'path',
			width: fitted.width,
			height: fitted.height,
			fillColor,
			fillOpacity: 1,
			strokeColor: 'none',
			strokeWidth: 0,
			path: fitted.path
		}
		const svgMarkup = serializeVectorSceneToSvg(shapeSpecToVectorScene(spec))
		set((s) => {
			const doc = getActiveDocument(s)
			const selIds = new Set(getSelectedLayerIds(s))
			const firstSelIdx = doc.layers.findIndex((l) => selIds.has(l.id))
			const layer: Layer = {
				id,
				name: nextNumberedLayerName(doc.layers, 'Live Paint Fill'),
				kind: 'svg',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				x: Math.round(fitted.x),
				y: Math.round(fitted.y),
				width: fitted.width,
				height: fitted.height,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: 0.5,
				svgMarkup,
				srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`,
				shapeSpec: spec,
				enabledModules: ['shape'],
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {}
			}
			// Insert directly beneath the selected strokes so ink lines remain crisp on top!
			const insertAt = firstSelIdx >= 0 ? firstSelIdx : doc.layers.length
			const nextLayers = [...doc.layers]
			nextLayers.splice(insertAt, 0, layer)
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{ ...d, layers: nextLayers, modifiedAt: Date.now() },
					'Live Paint Fill',
					'layer'
				)
			)
		})
		return id
	},

	makeVectorIntertwine: (layerIds) => {
		let createdId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const ids = layerIds && layerIds.length > 0 ? layerIds : getSelectedLayerIds(s)
			const targets = doc.layers.filter(
				(l) => ids.includes(l.id) && !l.locked && isVectorCapableLayer(l, doc.brandKit)
			)
			if (targets.length === 0) {
				return {
					...s,
					toast: {
						id: Date.now(),
						message: 'Select 2+ overlapping vector layers to Intertwine',
						tone: 'info' as const
					}
				}
			}

			// Case 1: Single Vector Group with 2+ children -> enable Auto-Alternating Basket-Weave in place
			if (targets.length === 1) {
				const grp = targets[0]!
				const scene = grp.vectorScene ?? resolveLayerVectorScene(grp, doc.brandKit)
				if (!scene || scene.root.children.length < 2) {
					return {
						...s,
						toast: {
							id: Date.now(),
							message: 'Select 2+ overlapping vector layers (or a Vector Group) to Intertwine',
							tone: 'info' as const
						}
					}
				}
				const spec = buildAutoWeaveIntertwine(scene.root)
				const nextScene = { ...scene, root: { ...scene.root, intertwine: spec } }
				createdId = grp.id
				return {
					...updateActiveDoc(s, (d) =>
						pushDocHistory(
							{
								...d,
								layers: d.layers.map((l) =>
									l.id === grp.id ? { ...l, ...syncVectorSceneLayerFields(nextScene) } : l
								),
								selectedLayerId: grp.id,
								modifiedAt: Date.now()
							},
							'Intertwine',
							'layer'
						)
					),
					activeTool: 'intertwine' as const,
					selectedLayerIds: [grp.id],
					toast: {
						id: Date.now(),
						message: `Intertwine woven (${spec.zones.length} crossing${spec.zones.length === 1 ? '' : 's'} flipped) · Click or lasso crossings to adjust`,
						tone: 'success'
					}
				}
			}

			// Case 2: 2+ separate vector layers -> merge into a live Intertwined Vector Group
			const targetSet = new Set(targets.map((l) => l.id))
			const merged = mergeLayersIntoVectorGroup(
				targets,
				doc.brandKit,
				nextNumberedLayerName(doc.layers, 'Intertwine')
			)
			if (!merged || !merged.vectorScene) return s
			const spec = buildAutoWeaveIntertwine(merged.vectorScene.root)
			const nextScene = {
				...merged.vectorScene,
				root: { ...merged.vectorScene.root, intertwine: spec }
			}
			const finalLayer: Layer = { ...merged, ...syncVectorSceneLayerFields(nextScene) }
			createdId = finalLayer.id

			let insertIdx = doc.layers.length
			for (let i = doc.layers.length - 1; i >= 0; i--) {
				if (targetSet.has(doc.layers[i]!.id)) {
					insertIdx = i
					break
				}
			}
			const remaining = doc.layers.filter((l) => !targetSet.has(l.id))
			const clampedIdx = Math.min(remaining.length, insertIdx - targets.length + 1)
			const nextLayers = [...remaining]
			nextLayers.splice(Math.max(0, clampedIdx), 0, finalLayer)

			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: nextLayers,
							selectedLayerId: finalLayer.id,
							modifiedAt: Date.now()
						},
						'Intertwine',
						'layer'
					)
				),
				activeTool: 'intertwine' as const,
				selectedLayerIds: [finalLayer.id],
				selectedVectorTargets: [],
				toast: {
					id: Date.now(),
					message: `Intertwine woven (${spec.zones.length} crossing${spec.zones.length === 1 ? '' : 's'} flipped) · Click or lasso crossings to adjust`,
					tone: 'success'
				}
			}
		})
		return createdId
	},

	toggleIntertwineCrossing: (layerId, lx, ly, reverse = false) => {
		let flipped = false
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === layerId)
				if (!target || target.locked || !target.vectorScene) return doc
				const nextSpec = toggleIntertwineCrossingAtPoint(target.vectorScene.root, lx, ly, reverse)
				if (!nextSpec) return doc
				flipped = true
				const nextScene = {
					...target.vectorScene,
					root: { ...target.vectorScene.root, intertwine: nextSpec }
				}
				return pushDocHistory(
					{
						...doc,
						layers: doc.layers.map((l) =>
							l.id === layerId ? { ...l, ...syncVectorSceneLayerFields(nextScene) } : l
						),
						modifiedAt: Date.now()
					},
					'Intertwine Weave',
					'layer'
				)
			})
		)
		return flipped
	},

	applyIntertwineLasso: (layerId, lassoPts, reverse = false) => {
		let flipped = false
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === layerId)
				if (!target || target.locked || !target.vectorScene) return doc
				const nextSpec = toggleIntertwineByLasso(target.vectorScene.root, lassoPts, reverse)
				if (!nextSpec) return doc
				flipped = true
				const nextScene = {
					...target.vectorScene,
					root: { ...target.vectorScene.root, intertwine: nextSpec }
				}
				return pushDocHistory(
					{
						...doc,
						layers: doc.layers.map((l) =>
							l.id === layerId ? { ...l, ...syncVectorSceneLayerFields(nextScene) } : l
						),
						modifiedAt: Date.now()
					},
					'Intertwine Weave',
					'layer'
				)
			})
		)
		return flipped
	},

	releaseVectorIntertwine: (layerId) => {
		let ok = false
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === layerId)
				if (!target || target.locked || !target.vectorScene?.root.intertwine) return doc
				ok = true
				const nextScene = {
					...target.vectorScene,
					root: { ...target.vectorScene.root, intertwine: undefined }
				}
				return pushDocHistory(
					{
						...doc,
						layers: doc.layers.map((l) =>
							l.id === layerId ? { ...l, ...syncVectorSceneLayerFields(nextScene) } : l
						),
						modifiedAt: Date.now()
					},
					'Release Intertwine',
					'layer'
				)
			})
		)
		if (ok) {
			set({ toast: { id: Date.now(), message: 'Released Intertwine', tone: 'info' } })
		}
		return ok
	},

	applyScrubJoinAtStroke: (artPts, brushRadius) => {
		let joined = false
		set((s) => {
			if (artPts.length === 0) return s
			const doc = getActiveDocument(s)
			const radius = brushRadius ?? s.scrubJoinRadius
			let minX = Infinity
			let minY = Infinity
			let maxX = -Infinity
			let maxY = -Infinity
			for (const p of artPts) {
				if (p.x < minX) minX = p.x
				if (p.y < minY) minY = p.y
				if (p.x > maxX) maxX = p.x
				if (p.y > maxY) maxY = p.y
			}
			const pad = radius * 2.5

			// Collect visible, unlocked open vector shape layers overlapping the scrub stroke bbox
			// (compute rotated 4-corner world bounds so rotated Line layers are never missed)
			const openCandidates = doc.layers.filter((l) => {
				if (!l.visible || l.locked || !l.shapeSpec) return false
				const path = l.shapeSpec.path ?? convertShapeSpecToPath(l.shapeSpec)
				if (!path.subPaths.some((sp) => !sp.closed && sp.nodes.length >= 2)) return false
				const lw = l.width * Math.abs(l.scaleX)
				const lh = l.height * Math.abs(l.scaleY)
				let lMinX = l.x
				let lMaxX = l.x + lw
				let lMinY = l.y
				let lMaxY = l.y + lh
				if (Math.abs(l.rotation) > 1e-4) {
					const cx = l.x + lw * 0.5
					const cy = l.y + lh * 0.5
					const rad = (l.rotation * Math.PI) / 180
					const cos = Math.abs(Math.cos(rad))
					const sin = Math.abs(Math.sin(rad))
					const halfW = (lw * cos + lh * sin) * 0.5
					const halfH = (lw * sin + lh * cos) * 0.5
					lMinX = cx - halfW
					lMaxX = cx + halfW
					lMinY = cy - halfH
					lMaxY = cy + halfH
				}
				return !(
					lMaxX + pad < minX ||
					lMinX - pad > maxX ||
					lMaxY + pad < minY ||
					lMinY - pad > maxY
				)
			})
			if (openCandidates.length === 0) {
				// Fallback: scrub-join open paths directly inside an active VectorGroup (`vectorScene`)!
				const grp = doc.layers.find(
					(l) => l.id === doc.selectedLayerId && l.visible && !l.locked && Boolean(l.vectorScene)
				)
				if (!grp?.vectorScene) return s
				const scene = grp.vectorScene
				const sceneToArt = sceneToArtboardMatrix(grp, scene)
				const invSceneToArt = invertMatrix(sceneToArt)
				if (!invSceneToArt) return s
				const openNodes: Array<{ node: VectorPathNode; worldMat: typeof IDENTITY_MATRIX }> = []
				const walkOpen = (n: VectorNode, parentMat: typeof IDENTITY_MATRIX) => {
					if (!n.visible || n.locked) return
					const m = multiplyMatrix(parentMat, n.transform)
					if (n.type === 'group') {
						for (const ch of n.children) walkOpen(ch, m)
						return
					}
					if (
						n.type === 'path' &&
						n.path.subPaths.some((sp) => !sp.closed && sp.nodes.length >= 2)
					) {
						openNodes.push({ node: n, worldMat: multiplyMatrix(sceneToArt, m) })
					}
				}
				walkOpen(scene.root, IDENTITY_MATRIX)
				if (openNodes.length === 0) return s
				const combinedSubs: VectorPathSpec['subPaths'] = []
				const ownerNodeIds: string[] = []
				for (const item of openNodes) {
					const wp = transformVectorPath(item.node.path, item.worldMat)
					for (const sp of wp.subPaths) {
						combinedSubs.push(sp)
						ownerNodeIds.push(item.node.id)
					}
				}
				const grpRes = scrubJoinOpenPaths(
					{ subPaths: combinedSubs, fillRule: 'nonzero' },
					artPts,
					radius
				)
				if (!grpRes.changed) return s
				const primaryItem = openNodes[0]!
				const invPrimaryWorld = invertMatrix(primaryItem.worldMat)
				if (!invPrimaryWorld) return s
				const keptOldIds = new Set(grpRes.path.subPaths.map((sp) => sp.id))
				const absorbedNodeIds = new Set<string>()
				for (let i = 0; i < combinedSubs.length; i++) {
					if (!keptOldIds.has(combinedSubs[i]!.id)) {
						const owner = ownerNodeIds[i]!
						if (owner !== primaryItem.node.id) absorbedNodeIds.add(owner)
					}
				}
				const weldedWorldSubs = grpRes.path.subPaths.filter((sp) => {
					const oldIdx = combinedSubs.findIndex((orig) => orig.id === sp.id)
					return (
						oldIdx === -1 ||
						ownerNodeIds[oldIdx] === primaryItem.node.id ||
						absorbedNodeIds.has(ownerNodeIds[oldIdx]!)
					)
				})
				const nextLocalPath = transformVectorPath(
					{ subPaths: weldedWorldSubs, fillRule: primaryItem.node.path.fillRule },
					invPrimaryWorld
				)
				let nextScene = updateVectorNodeInScene(scene, primaryItem.node.id, (n) =>
					n.type === 'path' ? { ...n, path: nextLocalPath } : n
				)
				for (const absId of absorbedNodeIds) {
					nextScene = updateVectorNodeInScene(nextScene, absId, () => null)
				}
				const { scene: detachedScene, detachedKind } = detachLiveContainerLink(nextScene)
				const reframedGrp = reframeVectorSceneLayer(grp, detachedScene)
				joined = true
				const detachMsg = getLiveLinkDetachToast(detachedKind)
				return {
					...updateActiveDoc(s, (d) =>
						pushDocHistory(
							{
								...d,
								layers: d.layers.map((l) => (l.id === grp.id ? reframedGrp : l)),
								modifiedAt: Date.now()
							},
							'Scrub Join',
							'layer'
						)
					),
					toast: {
						id: Date.now(),
						message: detachMsg ?? 'Trimmed & joined paths in group',
						tone: 'success'
					}
				}
			}

			// Put selected candidate first so its styling wins on cross-layer joins
			openCandidates.sort((a, b) =>
				a.id === doc.selectedLayerId ? -1 : b.id === doc.selectedLayerId ? 1 : 0
			)
			const primary = openCandidates[0]!
			const combinedSubPaths: VectorPathSpec['subPaths'] = []
			const ownerLayerIds: string[] = []

			for (const l of openCandidates) {
				const rawPath = l.shapeSpec!.path ?? convertShapeSpecToPath(l.shapeSpec!)
				const sc = shapeSpecToVectorScene(l.shapeSpec!)
				const artMat = sceneToArtboardMatrix(l, sc)
				const worldPath = transformVectorPath(rawPath, artMat)
				for (const sp of worldPath.subPaths) {
					combinedSubPaths.push(sp)
					ownerLayerIds.push(l.id)
				}
			}

			const combinedSpec: VectorPathSpec = {
				subPaths: combinedSubPaths,
				fillRule: primary.shapeSpec!.path?.fillRule ?? 'nonzero'
			}
			const res = scrubJoinOpenPaths(combinedSpec, artPts, radius)
			if (!res.changed) return s

			// Identify if a secondary layer got welded into primary (subPath count shrank)
			const primaryPath = primary.shapeSpec!.path ?? convertShapeSpecToPath(primary.shapeSpec!)
			const primarySubCount = primaryPath.subPaths.length
			const absorbedIds = new Set<string>()
			const primaryMergedSubs: VectorPathSpec['subPaths'] = []

			if (openCandidates.length === 1) {
				primaryMergedSubs.push(...res.path.subPaths)
			} else {
				// Keep subpaths belonging to primary (plus any newly welded subpath created at index 0..primarySubCount)
				// When 2 distinct layers joined, `scrubJoinOpenPaths` placed the welded chain at `spIdxA` and omitted `spIdxB`.
				const origTotal = combinedSubPaths.length
				const shrank = res.path.subPaths.length < origTotal
				if (shrank) {
					// Determine which non-primary layers were touched/welded by checking ID preservation
					const keptOldIds = new Set(res.path.subPaths.map((sp) => sp.id))
					for (let i = 0; i < combinedSubPaths.length; i++) {
						if (!keptOldIds.has(combinedSubPaths[i]!.id)) {
							const owner = ownerLayerIds[i]!
							if (owner !== primary.id) absorbedIds.add(owner)
						}
					}
					for (const sp of res.path.subPaths) {
						const oldIdx = combinedSubPaths.findIndex((orig) => orig.id === sp.id)
						if (
							oldIdx === -1 ||
							ownerLayerIds[oldIdx] === primary.id ||
							absorbedIds.has(ownerLayerIds[oldIdx]!)
						) {
							primaryMergedSubs.push(sp)
						}
					}
				} else {
					primaryMergedSubs.push(...res.path.subPaths.slice(0, primarySubCount))
				}
			}

			const strokeW = Math.max(1, primary.shapeSpec!.strokeWidth)
			const reframed = reframeVectorPathBounds(
				{ ...res.path, subPaths: primaryMergedSubs },
				0,
				0,
				strokeW
			)
			const hasOnlyOpenSubs = primaryMergedSubs.every((sp) => !sp.closed)
			const clearLineFill = primary.shapeSpec!.kind === 'line' && hasOnlyOpenSubs
			const nextShapeSpec: VectorShapeSpec = {
				...primary.shapeSpec!,
				kind: 'path',
				...(clearLineFill ? { fillColor: 'transparent', fillOpacity: 0 } : {}),
				width: reframed.width,
				height: reframed.height,
				path: reframed.path
			}
			const nextSvg = serializeVectorSceneToSvg(shapeSpecToVectorScene(nextShapeSpec))
			const nextLayers = doc.layers
				.filter((l) => !absorbedIds.has(l.id))
				.map((l) =>
					l.id === primary.id
						? {
								...l,
								x: reframed.x,
								y: reframed.y,
								width: reframed.width,
								height: reframed.height,
								scaleX: 1,
								scaleY: 1,
								rotation: 0,
								shapeSpec: nextShapeSpec,
								svgMarkup: nextSvg,
								srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(nextSvg)}`
							}
						: l
				)
			joined = true
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: nextLayers,
							selectedLayerId: primary.id,
							modifiedAt: Date.now()
						},
						'Scrub Join',
						'layer'
					)
				),
				selectedLayerIds: [primary.id],
				toast: {
					id: Date.now(),
					message:
						res.mode === 'trim-join'
							? 'Trimmed overhangs & joined paths'
							: res.mode === 'close-self'
								? 'Closed path loop'
								: 'Joined open paths',
					tone: 'success'
				}
			}
		})
		return joined
	},

	applyTracedVectorScene: (sourceLayerId, scene, opts) => {
		let createdId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const src = doc.layers.find((l) => l.id === sourceLayerId)
			if (!src || scene.root.children.length === 0) return s
			const id = makeId('layer')
			createdId = id
			const svgMarkup = serializeVectorSceneToSvg(scene)
			const w = Math.max(1, Math.round(scene.viewBox.width))
			const h = Math.max(1, Math.round(scene.viewBox.height))
			const tracedLayer: Layer = {
				id,
				name: opts?.name ?? nextDerivedLayerName(src.name, 'Traced', doc.layers),
				kind: 'svg',
				visible: true,
				locked: false,
				opacity: src.opacity,
				blendMode: src.blendMode,
				x: src.x,
				y: src.y,
				width: w,
				height: h,
				scaleX: src.scaleX,
				scaleY: src.scaleY,
				rotation: src.rotation,
				zDepth: src.zDepth,
				svgMarkup,
				srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`,
				vectorScene: scene,
				enabledModules: ['shape'],
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {}
			}
			const srcIdx = doc.layers.findIndex((l) => l.id === sourceLayerId)
			const nextLayers = doc.layers.map((l) =>
				opts?.hideSource && l.id === sourceLayerId ? { ...l, visible: false } : l
			)
			nextLayers.splice(srcIdx >= 0 ? srcIdx + 1 : nextLayers.length, 0, tracedLayer)
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: nextLayers,
							selectedLayerId: id,
							modifiedAt: Date.now()
						},
						'Image Trace',
						'layer'
					)
				),
				selectedLayerIds: [id],
				toast: {
					id: Date.now(),
					message: `Image Trace created (${scene.root.children.length} vector path${scene.root.children.length === 1 ? '' : 's'})`,
					tone: 'success'
				}
			}
		})
		return createdId
	},

	// -------------------------------------------------------------------------
	// Phase 5 (M2): Pro Typography, Universal Touch Type & OpenType Outlines
	// -------------------------------------------------------------------------
	updateTextGlyphTransform: (layerId, glyphIndex, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === layerId)
				if (!target || target.locked || target.kind !== 'text' || !target.textStyle) return doc
				const nextTransforms = patchGlyphTransform(
					target.textStyle.glyphTransforms,
					glyphIndex,
					patch
				)
				const nextDoc: StudioDocument = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === layerId
							? { ...l, textStyle: { ...l.textStyle!, glyphTransforms: nextTransforms } }
							: l
					),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Touch Type', 'text') : nextDoc
			})
		),

	resetTextGlyphTransform: (layerId, glyphIndex) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === layerId)
				if (!target || target.locked || target.kind !== 'text' || !target.textStyle) return doc
				let nextTransforms: typeof target.textStyle.glyphTransforms
				if (glyphIndex === undefined) {
					nextTransforms = undefined
				} else if (target.textStyle.glyphTransforms) {
					const copy = { ...target.textStyle.glyphTransforms }
					delete copy[glyphIndex]
					nextTransforms = Object.keys(copy).length > 0 ? copy : undefined
				}
				return pushDocHistory(
					{
						...doc,
						layers: doc.layers.map((l) =>
							l.id === layerId
								? { ...l, textStyle: { ...l.textStyle!, glyphTransforms: nextTransforms } }
								: l
						),
						modifiedAt: Date.now()
					},
					glyphIndex === undefined ? 'Reset All Glyphs' : 'Reset Glyph',
					'text'
				)
			})
		),

	setTextLayoutMode: (layerId, mode, customPath) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === layerId)
				if (!target || target.locked || target.kind !== 'text' || !target.textStyle) return doc
				const cur = target.textStyle
				let nextW = target.width
				let nextH = target.height
				let nextPathOpts = cur.pathOptions
				let nextAreaOpts = cur.areaOptions

				if (mode === 'path') {
					nextW = Math.max(nextW, 340)
					nextH = Math.max(nextH, 340)
					if (customPath) {
						nextPathOpts = {
							path: structuredClone(customPath),
							startOffsetPct: cur.pathOptions?.startOffsetPct ?? 0,
							endOffsetPct: cur.pathOptions?.endOffsetPct ?? 100,
							flipSide: cur.pathOptions?.flipSide ?? false,
							baselineShift: cur.pathOptions?.baselineShift ?? 0
						}
					} else if (!nextPathOpts) {
						nextPathOpts = buildDefaultCircleTextPath(nextW, nextH)
					}
				} else if (mode === 'area') {
					nextW = Math.max(nextW, 380)
					nextH = Math.max(nextH, 220)
					if (!nextAreaOpts) nextAreaOpts = { ...DEFAULT_AREA_OPTIONS }
				}

				return pushDocHistory(
					{
						...doc,
						layers: doc.layers.map((l) =>
							l.id === layerId
								? {
										...l,
										width: nextW,
										height: nextH,
										textStyle: {
											...cur,
											textMode: mode,
											...(nextPathOpts ? { pathOptions: nextPathOpts } : {}),
											...(nextAreaOpts ? { areaOptions: nextAreaOpts } : {})
										}
									}
								: l
						),
						modifiedAt: Date.now()
					},
					mode === 'path' ? 'Type on Path' : mode === 'area' ? 'Area Type' : 'Point Type',
					'text'
				)
			})
		),

	updateTextPathOptions: (layerId, patch, recordHistory = true) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === layerId)
				if (!target || target.locked || target.kind !== 'text' || !target.textStyle) return doc
				const base =
					target.textStyle.pathOptions ?? buildDefaultArcTextPath(target.width, target.height)
				const nextDoc: StudioDocument = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === layerId
							? {
									...l,
									textStyle: {
										...l.textStyle!,
										textMode: 'path',
										pathOptions: { ...base, ...patch }
									}
								}
							: l
					),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Edit Type on Path', 'text') : nextDoc
			})
		),

	updateTextAreaOptions: (layerId, patch, recordHistory = true) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const target = doc.layers.find((l) => l.id === layerId)
				if (!target || target.locked || target.kind !== 'text' || !target.textStyle) return doc
				const base = target.textStyle.areaOptions ?? { ...DEFAULT_AREA_OPTIONS }
				const nextDoc: StudioDocument = {
					...doc,
					layers: doc.layers.map((l) =>
						l.id === layerId
							? {
									...l,
									textStyle: {
										...l.textStyle!,
										textMode: 'area',
										areaOptions: { ...base, ...patch }
									}
								}
							: l
					),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Edit Area Type', 'text') : nextDoc
			})
		),

	attachSelectedShapeAsTextPath: () => {
		let createdId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
			if (!sel) return s
			if (sel.kind === 'text' && sel.textStyle) {
				const nextW = Math.max(sel.width, 340)
				const nextH = Math.max(sel.height, 340)
				const pathOptions = sel.textStyle.pathOptions ?? buildDefaultCircleTextPath(nextW, nextH)
				createdId = sel.id
				return {
					...updateActiveDoc(s, (d) =>
						pushDocHistory(
							{
								...d,
								layers: d.layers.map((l) =>
									l.id === sel.id
										? {
												...l,
												width: nextW,
												height: nextH,
												textStyle: { ...l.textStyle!, textMode: 'path', pathOptions }
											}
										: l
								),
								modifiedAt: Date.now()
							},
							'Type on Path',
							'text'
						)
					),
					toast: { id: Date.now(), message: 'Converted text to Type on a Path', tone: 'success' }
				}
			}
			let basePath: VectorPathSpec
			let baseX = sel.x
			let baseY = sel.y
			let baseW = sel.width
			let baseH = sel.height
			let baseScaleX = sel.scaleX
			let baseScaleY = sel.scaleY
			let baseRot = sel.rotation

			if (sel.shapeSpec) {
				basePath = sel.shapeSpec.path ?? convertShapeSpecToPath(sel.shapeSpec)
			} else if (sel.vectorScene) {
				const resolved = resolveActiveEditableVectorTarget(
					doc,
					s.selectedVectorTargets,
					s.vectorIsolation,
					{ fallbackToFirstLeaf: true }
				)
				if (!resolved || resolved.layer.id !== sel.id) {
					return {
						...s,
						toast: {
							id: Date.now(),
							message: 'Select a vector shape or path inside the group for Type on a Path',
							tone: 'info'
						}
					}
				}
				const worldPath = transformVectorPath(resolved.path, resolved.localToArt)
				const ref = reframeVectorPathBounds(worldPath, 0, 0, 0)
				basePath = ref.path
				baseX = ref.x
				baseY = ref.y
				baseW = ref.width
				baseH = ref.height
				baseScaleX = 1
				baseScaleY = 1
				baseRot = 0
			} else {
				return {
					...s,
					toast: {
						id: Date.now(),
						message: 'Select a vector shape or text layer to create Type on a Path',
						tone: 'info'
					}
				}
			}
			const pad = 42
			const shiftedPath: VectorPathSpec = {
				...basePath,
				subPaths: basePath.subPaths.map((sp) => ({
					...sp,
					nodes: sp.nodes.map((n) => ({ ...n, x: n.x + pad, y: n.y + pad }))
				}))
			}
			const id = makeId('layer')
			createdId = id
			const fontSize = Math.max(18, Math.min(48, Math.round(Math.min(baseW, baseH) * 0.12)))
			const textLayer: Layer = {
				id,
				name: `${sel.name} · Path Text`,
				kind: 'text',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				x: Math.round(baseX - pad),
				y: Math.round(baseY - pad),
				width: Math.round(baseW + pad * 2),
				height: Math.round(baseH + pad * 2),
				scaleX: baseScaleX,
				scaleY: baseScaleY,
				rotation: baseRot,
				zDepth: sel.zDepth,
				enabledModules: ['text'],
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {},
				textStyle: {
					text: 'OPEN LABS · ATELIER',
					fontFamily: 'DM Serif Display',
					fontSize,
					fontWeight: 700,
					italic: false,
					letterSpacing: 2,
					lineHeight: 1.15,
					color: '#201815',
					align: 'center',
					shadowBlur: 0,
					shadowColor: 'rgba(0,0,0,0.25)',
					shadowOffsetX: 0,
					shadowOffsetY: 0,
					textMode: 'path',
					pathOptions: {
						path: shiftedPath,
						startOffsetPct: 0,
						endOffsetPct: 100,
						flipSide: false,
						baselineShift: 8
					}
				}
			}
			const idx = doc.layers.findIndex((l) => l.id === sel.id)
			const nextLayers = [...doc.layers]
			nextLayers.splice(idx >= 0 ? idx + 1 : nextLayers.length, 0, textLayer)
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, layers: nextLayers, selectedLayerId: id, modifiedAt: Date.now() },
						'Type on Path',
						'text'
					)
				),
				selectedLayerIds: [id],
				activeTool: 'text',
				toast: {
					id: Date.now(),
					message: 'Created Type on a Path from selected shape',
					tone: 'success'
				}
			}
		})
		return createdId
	},

	createTextLayerOutlines: async (layerId) => {
		const s = get()
		const doc = getActiveDocument(s)
		const target = doc.layers.find((l) => l.id === (layerId ?? doc.selectedLayerId))
		if (!target || target.locked || target.kind !== 'text' || !target.textStyle) {
			set({
				toast: {
					id: Date.now(),
					message: 'Select a live Text layer first to Create Outlines (Ctrl+Shift+O)',
					tone: 'info'
				}
			})
			return null
		}
		const scene = await createTextOutlinesScene(target.textStyle, target.width, target.height)
		if (!scene || scene.root.children.length === 0) {
			set({
				toast: {
					id: Date.now(),
					message: 'Could not extract font outlines — load a .ttf/.otf/.woff font first',
					tone: 'error'
				}
			})
			return null
		}
		const svgMarkup = serializeVectorSceneToSvg(scene)
		const newId = makeId('layer')
		const rawOutlineLayer: Layer = {
			...target,
			id: newId,
			name: nextDerivedLayerName(target.name, 'Outlines', doc.layers),
			kind: 'svg',
			vectorScene: scene,
			svgMarkup,
			srcDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`,
			enabledModules: ['shape']
		}
		delete rawOutlineLayer.textStyle
		delete rawOutlineLayer.shapeSpec
		const outlineLayer = reframeVectorSceneLayer(rawOutlineLayer, scene)

		set((cur) => ({
			...updateActiveDoc(cur, (d) => {
				const idx = d.layers.findIndex((l) => l.id === target.id)
				if (idx < 0) return d
				const nextLayers = [...d.layers]
				nextLayers.splice(idx, 1, outlineLayer)
				return pushDocHistory(
					{ ...d, layers: nextLayers, selectedLayerId: newId, modifiedAt: Date.now() },
					'Create Outlines',
					'layer'
				)
			}),
			selectedLayerIds: [newId],
			selectedGlyphIndex: null,
			activeTool: 'direct-select' as const,
			toast: {
				id: Date.now(),
				message: `Created exact vector outlines (${scene.root.children.length} glyph paths)`,
				tone: 'success' as const
			}
		}))
		return newId
	},

	// -------------------------------------------------------------------------
	// Phase 5 (M2): Symbols Library & 6-Mode Symbol Sprayer
	// -------------------------------------------------------------------------
	saveLayerAsSymbol: (layerId, name) => {
		let createdSymId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const target = doc.layers.find((l) => l.id === (layerId ?? doc.selectedLayerId))
			if (!target) return s
			const sym = createSymbolFromLayer(target, doc.brandKit, name)
			if (!sym) {
				return {
					...s,
					toast: {
						id: Date.now(),
						message: 'Select a vector shape or group to save as a Symbol',
						tone: 'info'
					}
				}
			}
			createdSymId = sym.id
			const nextSymbols = [...(doc.vectorSymbols ?? []), sym]
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, vectorSymbols: nextSymbols, modifiedAt: Date.now() },
						`New Symbol: ${sym.name}`,
						'layer'
					)
				),
				activeSymbolId: sym.id,
				toast: { id: Date.now(), message: `Saved symbol "${sym.name}"`, tone: 'success' }
			}
		})
		return createdSymId
	},

	createRemixBlobSymbol: (category) => {
		let createdSymId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const sym = generateRemixBlobSymbol(category, undefined, doc.brandKit)
			createdSymId = sym.id
			const nextSymbols = [sym, ...(doc.vectorSymbols ?? [])]
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, vectorSymbols: nextSymbols, modifiedAt: Date.now() },
						`Remix Symbol: ${sym.name}`,
						'layer'
					)
				),
				activeSymbolId: sym.id,
				toast: { id: Date.now(), message: `Forged symbol "${sym.name}"`, tone: 'success' }
			}
		})
		return createdSymId
	},

	deleteVectorSymbol: (symbolId) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const existing = doc.vectorSymbols ?? []
				if (!existing.some((sym) => sym.id === symbolId)) return doc
				return pushDocHistory(
					{
						...doc,
						vectorSymbols: existing.filter((sym) => sym.id !== symbolId),
						modifiedAt: Date.now()
					},
					'Delete Symbol',
					'layer'
				)
			})
		),

	renameVectorSymbol: (symbolId, name) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const clean = name.trim()
				if (!clean) return doc
				const existing = doc.vectorSymbols ?? []
				const all = getEffectiveSymbols(existing)
				const hasCustom = existing.some((sym) => sym.id === symbolId)
				const nextSymbols = hasCustom
					? existing.map((sym) => (sym.id === symbolId ? { ...sym, name: clean } : sym))
					: [
							...existing,
							...all.filter((sym) => sym.id === symbolId).map((sym) => ({ ...sym, name: clean }))
						]
				return pushDocHistory(
					{ ...doc, vectorSymbols: nextSymbols, modifiedAt: Date.now() },
					'Rename Symbol',
					'layer'
				)
			})
		),

	recolorVectorSymbolMaster: (symbolId, hex) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const all = getEffectiveSymbols(doc.vectorSymbols)
			const target = all.find((sym) => sym.id === symbolId)
			if (!target) return s
			const updatedSym = {
				...target,
				scene: recolorSymbolMasterScene(target.scene, hex)
			}
			const existing = doc.vectorSymbols ?? []
			const nextDocSymbols = existing.some((sym) => sym.id === symbolId)
				? existing.map((sym) => (sym.id === symbolId ? updatedSym : sym))
				: [...existing, updatedSym]
			const mergedSymbols = getEffectiveSymbols(nextDocSymbols)

			let updatedCount = 0
			const nextLayers = doc.layers.map((l) => {
				if (!l.vectorScene?.root.symbolSet) return l
				const ss = l.vectorScene.root.symbolSet
				if (ss.symbolId !== symbolId && !ss.instances.some((i) => i.symbolId === symbolId)) {
					return l
				}
				updatedCount += ss.instances.filter((i) => i.symbolId === symbolId).length
				const synced = syncSymbolGroupScene(l.vectorScene, mergedSymbols)
				return { ...l, ...syncVectorSceneLayerFields(synced) }
			})

			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, vectorSymbols: nextDocSymbols, layers: nextLayers, modifiedAt: Date.now() },
						`Edit Symbol Master: ${target.name}`,
						'layer'
					)
				),
				toast: {
					id: Date.now(),
					message:
						updatedCount > 0
							? `Updated master "${target.name}" (${updatedCount} linked instances synced)`
							: `Updated master "${target.name}"`,
					tone: 'success'
				}
			}
		}),

	syncVectorSymbolToBrandKit: (symbolId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const all = getEffectiveSymbols(doc.vectorSymbols)
			const target = all.find((sym) => sym.id === symbolId)
			if (!target) return s
			const updatedSym = {
				...target,
				scene: syncSymbolMasterToBrandKit(target.scene, doc.brandKit)
			}
			const existing = doc.vectorSymbols ?? []
			const nextDocSymbols = existing.some((sym) => sym.id === symbolId)
				? existing.map((sym) => (sym.id === symbolId ? updatedSym : sym))
				: [...existing, updatedSym]
			const mergedSymbols = getEffectiveSymbols(nextDocSymbols)

			let updatedCount = 0
			const nextLayers = doc.layers.map((l) => {
				if (!l.vectorScene?.root.symbolSet) return l
				const ss = l.vectorScene.root.symbolSet
				if (ss.symbolId !== symbolId && !ss.instances.some((i) => i.symbolId === symbolId)) {
					return l
				}
				updatedCount += ss.instances.filter((i) => i.symbolId === symbolId).length
				const synced = syncSymbolGroupScene(l.vectorScene, mergedSymbols)
				return { ...l, ...syncVectorSceneLayerFields(synced) }
			})

			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, vectorSymbols: nextDocSymbols, layers: nextLayers, modifiedAt: Date.now() },
						`Sync Symbol to Brand Kit: ${target.name}`,
						'layer'
					)
				),
				toast: {
					id: Date.now(),
					message:
						updatedCount > 0
							? `Synced "${target.name}" to Brand Kit (${updatedCount} linked instances)`
							: `Synced "${target.name}" to Brand Kit`,
					tone: 'success'
				}
			}
		}),

	placeSymbolInstance: (symbolId, x, y) => {
		const s = get()
		const doc = getActiveDocument(s)
		const px = x ?? doc.width * 0.5
		const py = y ?? doc.height * 0.5
		set({ activeSymbolId: symbolId, symbolSprayerMode: 'spray' })
		return get().applySymbolSprayerAtStroke([{ x: px, y: py }], { commit: true })
	},

	applySymbolSprayerAtStroke: (strokePts, opts) => {
		let targetLayerId: string | null = null
		set((s) => {
			if (strokePts.length === 0) return s
			const doc = getActiveDocument(s)
			const symbols = getEffectiveSymbols(doc.vectorSymbols)
			const activeSym = symbols.find((sym) => sym.id === s.activeSymbolId) ?? symbols[0]
			if (!activeSym) return s

			const sel = doc.layers.find((l) => l.id === doc.selectedLayerId)
			const existingSetLayer =
				sel && !sel.locked && sel.vectorScene?.root.symbolSet
					? sel
					: [...doc.layers]
							.reverse()
							.find((l) => l.visible && !l.locked && Boolean(l.vectorScene?.root.symbolSet))

			const sprayerOpts = {
				mode: s.symbolSprayerMode,
				radiusPx: s.symbolSprayerRadius,
				density: s.symbolSprayerDensity,
				intensity: s.symbolSprayerIntensity,
				tintColor: s.brushColor,
				scaleJitter: s.symbolSprayerScaleJitter,
				rotationJitterDeg: s.symbolSprayerRotJitter,
				altReverse: Boolean(opts?.altReverse)
			}

			if (existingSetLayer && existingSetLayer.vectorScene?.root.symbolSet) {
				const localPts = strokePts.map((p) => ({
					x: (p.x - existingSetLayer.x) / (existingSetLayer.scaleX || 1),
					y: (p.y - existingSetLayer.y) / (existingSetLayer.scaleY || 1)
				}))
				const res = applySymbolSprayerStroke(
					existingSetLayer.vectorScene.root.symbolSet,
					activeSym.id,
					localPts,
					sprayerOpts
				)
				if (!res.changed) return s
				targetLayerId = existingSetLayer.id
				const updatedScene = syncSymbolGroupScene(
					{
						...existingSetLayer.vectorScene,
						root: { ...existingSetLayer.vectorScene.root, symbolSet: res.spec }
					},
					symbols
				)
				const nextLayers = doc.layers.map((l) =>
					l.id === existingSetLayer.id ? { ...l, ...syncVectorSceneLayerFields(updatedScene) } : l
				)
				return updateActiveDoc(s, (d) => {
					const nextDoc: StudioDocument = { ...d, layers: nextLayers, modifiedAt: Date.now() }
					return opts?.commit !== false
						? pushDocHistory(nextDoc, `Symbol ${s.symbolSprayerMode}`, 'layer')
						: nextDoc
				})
			}

			// No existing Symbol Set layer yet -> create one on Spray mode
			if (s.symbolSprayerMode !== 'spray' || opts?.altReverse) return s
			const res = applySymbolSprayerStroke(
				{ symbolId: activeSym.id, instances: [] },
				activeSym.id,
				strokePts,
				sprayerOpts
			)
			if (!res.changed) return s

			const baseScene = syncSymbolGroupScene(
				{
					version: 1,
					viewBox: { x: 0, y: 0, width: doc.width, height: doc.height },
					sourceKind: 'native',
					root: {
						id: makeId('vroot'),
						name: `${activeSym.name} Set`,
						type: 'group',
						visible: true,
						locked: false,
						opacity: 1,
						blendMode: 'normal',
						transform: IDENTITY_MATRIX,
						symbolSet: res.spec,
						children: []
					}
				},
				symbols
			)
			const id = makeId('layer')
			targetLayerId = id
			const newLayer: Layer = {
				id,
				name: nextNumberedLayerName(doc.layers, `${activeSym.name} Set`),
				kind: 'svg',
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
				enabledModules: ['shape'],
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {},
				...syncVectorSceneLayerFields(baseScene)
			}
			return {
				...updateActiveDoc(s, (d) => {
					const nextDoc: StudioDocument = {
						...d,
						layers: [...d.layers, newLayer],
						selectedLayerId: id,
						modifiedAt: Date.now()
					}
					return opts?.commit !== false
						? pushDocHistory(nextDoc, `Spray Symbol: ${activeSym.name}`, 'layer')
						: nextDoc
				}),
				selectedLayerIds: [id]
			}
		})
		return targetLayerId
	},

	breakSymbolLayerLink: (layerId) => {
		let ok = false
		set((s) => {
			const doc = getActiveDocument(s)
			const target = doc.layers.find((l) => l.id === (layerId ?? doc.selectedLayerId))
			if (!target || target.locked || !target.vectorScene?.root.symbolSet) return s
			const symbols = getEffectiveSymbols(doc.vectorSymbols)
			const broken = breakSymbolSetLink(target.vectorScene, symbols)
			ok = true
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) =>
								l.id === target.id ? { ...l, ...syncVectorSceneLayerFields(broken) } : l
							),
							modifiedAt: Date.now()
						},
						'Break Symbol Link',
						'layer'
					)
				),
				toast: {
					id: Date.now(),
					message: 'Broke link to Symbol — instances are now editable vectors',
					tone: 'info'
				}
			}
		})
		return ok
	},

	// -------------------------------------------------------------------------
	// Phase 5 (M2): Multi-Artboard Infinite Desk
	// -------------------------------------------------------------------------
	setActiveArtboardId: (artboardId) =>
		set((s) =>
			updateActiveDoc(s, (doc) => ({
				...doc,
				activeArtboardId: artboardId
			}))
		),

	addArtboard: (opts) => {
		let createdId = ''
		set((s) => {
			const doc = getActiveDocument(s)
			const { artboards, created } = createNextArtboardBeside(doc, opts)
			createdId = created.id
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, artboards, activeArtboardId: created.id, modifiedAt: Date.now() },
						`Add Artboard: ${created.name}`,
						'layer'
					)
				),
				toast: {
					id: Date.now(),
					message: `Added ${created.name} (${created.width}×${created.height})`,
					tone: 'success'
				}
			}
		})
		return createdId
	},

	createArtboardRect: (x, y, width, height, name) => {
		let createdId = ''
		set((s) => {
			const doc = getActiveDocument(s)
			const existing = getEffectiveArtboards(doc).map((a) => ({ ...a }))
			const created = {
				id: makeId('ab'),
				name: name?.trim() || `Artboard ${existing.length + 1}`,
				x: Math.round(x),
				y: Math.round(y),
				width: Math.max(64, Math.round(width)),
				height: Math.max(64, Math.round(height)),
				backgroundColor: doc.backgroundColor
			}
			createdId = created.id
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						artboards: [...existing, created],
						activeArtboardId: created.id,
						modifiedAt: Date.now()
					},
					`Add Artboard: ${created.name}`,
					'layer'
				)
			)
		})
		return createdId
	},

	updateArtboard: (artboardId, patch, recordHistory = true) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const existing = getEffectiveArtboards(doc)
				if (!existing.some((a) => a.id === artboardId)) return doc
				const nextArtboards = existing.map((a) =>
					a.id === artboardId
						? {
								...a,
								...patch,
								width: Math.max(64, Math.round(patch.width ?? a.width)),
								height: Math.max(64, Math.round(patch.height ?? a.height)),
								x: Math.round(patch.x ?? a.x),
								y: Math.round(patch.y ?? a.y)
							}
						: a
				)
				const nextDoc: StudioDocument = { ...doc, artboards: nextArtboards, modifiedAt: Date.now() }
				return recordHistory ? pushDocHistory(nextDoc, 'Edit Artboard', 'layer') : nextDoc
			})
		),

	moveArtboard: (artboardId, dx, dy, moveArtwork, recordHistory = true) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const withArt = moveArtwork ?? s.moveArtworkWithArtboard
				const { artboards, layers } = moveArtboardWithArtwork(doc, artboardId, dx, dy, withArt)
				const nextDoc: StudioDocument = { ...doc, artboards, layers, modifiedAt: Date.now() }
				return recordHistory ? pushDocHistory(nextDoc, 'Move Artboard', 'layer') : nextDoc
			})
		),

	duplicateArtboard: (artboardId, opts) => {
		let createdId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const { artboards, layers, created } = duplicateArtboardWithArtwork(doc, artboardId, {
				...opts,
				duplicateArtwork: opts?.duplicateArtwork ?? s.moveArtworkWithArtboard
			})
			if (!created) return s
			createdId = created.id
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, artboards, layers, activeArtboardId: created.id, modifiedAt: Date.now() },
						`Duplicate Artboard: ${created.name}`,
						'layer'
					)
				),
				toast: { id: Date.now(), message: `Duplicated "${created.name}"`, tone: 'success' }
			}
		})
		return createdId
	},

	deleteArtboard: (artboardId) => {
		let deleted = false
		set((s) => {
			const doc = getActiveDocument(s)
			const existing = getEffectiveArtboards(doc)
			if (existing.length <= 1) {
				return {
					...s,
					toast: {
						id: Date.now(),
						message: 'Cannot delete the last remaining Artboard',
						tone: 'info'
					}
				}
			}
			const next = existing.filter((a) => a.id !== artboardId)
			if (next.length === existing.length) return s
			deleted = true
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						artboards: next,
						activeArtboardId: next[0]?.id ?? null,
						modifiedAt: Date.now()
					},
					'Delete Artboard',
					'layer'
				)
			)
		})
		return deleted
	},

	arrangeArtboards: (layout, gapPx = 120) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const { artboards, layers } = arrangeArtboardsInDoc(doc, layout, gapPx, 2)
				return pushDocHistory(
					{ ...doc, artboards, layers, modifiedAt: Date.now() },
					`Arrange Artboards (${layout})`,
					'layer'
				)
			})
		),

	// ---------------------------------------------------------------------------
	// Phase 5B (M3) — Interactive 1/2/3-Point Perspective Grid & Live Vector Graphs
	// ---------------------------------------------------------------------------

	togglePerspectiveGrid: (visible) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const cur =
					doc.perspectiveGrid ?? createDefaultPerspectiveGrid(doc.width, doc.height, '2-point')
				const nextVisible = visible !== undefined ? visible : !cur.visible
				const nextGrid = { ...cur, visible: nextVisible }
				return pushDocHistory(
					{ ...doc, perspectiveGrid: nextGrid, modifiedAt: Date.now() },
					nextVisible ? 'Show Perspective Grid' : 'Hide Perspective Grid',
					'layer'
				)
			})
		),

	setPerspectiveGridMode: (mode) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const cur = doc.perspectiveGrid
				const fresh = createDefaultPerspectiveGrid(doc.width, doc.height, mode)
				const nextGrid = cur
					? {
							...fresh,
							visible: true,
							activePlane: cur.activePlane,
							snapEnabled: cur.snapEnabled,
							gridCells: cur.gridCells,
							opacity: cur.opacity
						}
					: fresh
				return pushDocHistory(
					{ ...doc, perspectiveGrid: nextGrid, modifiedAt: Date.now() },
					`Perspective Grid (${mode})`,
					'layer'
				)
			})
		),

	setPerspectiveActivePlane: (plane) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const cur =
					doc.perspectiveGrid ?? createDefaultPerspectiveGrid(doc.width, doc.height, '2-point')
				return {
					...doc,
					perspectiveGrid: { ...cur, visible: true, activePlane: plane },
					modifiedAt: Date.now()
				}
			})
		),

	updatePerspectiveGrid: (patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const cur =
					doc.perspectiveGrid ?? createDefaultPerspectiveGrid(doc.width, doc.height, '2-point')
				const nextHorizon = patch.horizonY ?? cur.horizonY
				const nextGrid = {
					...cur,
					...patch,
					horizonY: nextHorizon,
					vpLeft: {
						x: patch.vpLeft?.x ?? cur.vpLeft.x,
						y: patch.horizonY !== undefined ? nextHorizon : (patch.vpLeft?.y ?? cur.vpLeft.y)
					},
					vpRight: {
						x: patch.vpRight?.x ?? cur.vpRight.x,
						y: patch.horizonY !== undefined ? nextHorizon : (patch.vpRight?.y ?? cur.vpRight.y)
					},
					vpVertical: patch.vpVertical ? { ...patch.vpVertical } : cur.vpVertical,
					gridCells: Math.max(2, Math.min(24, Math.round(patch.gridCells ?? cur.gridCells))),
					opacity: Math.max(0.15, Math.min(1, patch.opacity ?? cur.opacity))
				}
				const nextDoc: StudioDocument = {
					...doc,
					perspectiveGrid: nextGrid,
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Adjust Perspective Grid', 'layer') : nextDoc
			})
		),

	resetPerspectiveGrid: () =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const mode = doc.perspectiveGrid?.mode ?? '2-point'
				const fresh = createDefaultPerspectiveGrid(doc.width, doc.height, mode)
				return pushDocHistory(
					{ ...doc, perspectiveGrid: fresh, modifiedAt: Date.now() },
					'Reset Perspective Grid',
					'layer'
				)
			})
		),

	projectSelectedToPerspectivePlane: (plane, uvRect) => {
		let projectedId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const layer = doc.layers.find((l) => l.id === doc.selectedLayerId)
			if (!layer || layer.locked) {
				return {
					toast: {
						id: Date.now(),
						message: 'Select an unlocked vector layer to project',
						tone: 'info'
					}
				}
			}
			const baseScene = layer.vectorScene ?? resolveLayerVectorScene(layer, doc.brandKit)
			if (!baseScene) {
				return {
					toast: {
						id: Date.now(),
						message:
							layer.kind === 'text'
								? 'Convert text to outlines (Ctrl+Shift+O) first to project in perspective'
								: 'Select a vector shape or path to project onto the perspective plane',
						tone: 'info'
					}
				}
			}
			const grid =
				doc.perspectiveGrid ?? createDefaultPerspectiveGrid(doc.width, doc.height, '2-point')
			const targetPlane: 'left' | 'right' | 'floor' =
				plane && plane !== 'none' ? plane : grid.activePlane !== 'none' ? grid.activePlane : 'left'
			const existingUv = baseScene.root.perspective
				? {
						u0: baseScene.root.perspective.u0,
						v0: baseScene.root.perspective.v0,
						u1: baseScene.root.perspective.u1,
						v1: baseScene.root.perspective.v1
					}
				: undefined
			const res = projectVectorSceneToPerspectivePlane(
				baseScene,
				grid,
				targetPlane,
				uvRect ?? existingUv
			)
			if (!res) return {}
			projectedId = layer.id
			const nextW = Math.max(16, Math.round(res.artBounds.maxX - res.artBounds.minX))
			const nextH = Math.max(16, Math.round(res.artBounds.maxY - res.artBounds.minY))
			const updatedLayer: Layer = {
				...layer,
				kind: 'svg',
				x: Math.round(res.artBounds.minX),
				y: Math.round(res.artBounds.minY),
				width: nextW,
				height: nextH,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				shapeSpec: undefined,
				...syncVectorSceneLayerFields(res.scene)
			}
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							perspectiveGrid: { ...grid, visible: true, activePlane: targetPlane },
							layers: d.layers.map((l) => (l.id === layer.id ? updatedLayer : l)),
							modifiedAt: Date.now()
						},
						`Project to ${targetPlane[0]!.toUpperCase() + targetPlane.slice(1)} Plane`,
						'layer'
					)
				),
				toast: {
					id: Date.now(),
					message: `Projected "${layer.name}" onto ${targetPlane} perspective plane`,
					tone: 'success'
				}
			}
		})
		return projectedId
	},

	releaseSelectedPerspective: (layerId) => {
		let released = false
		set((s) => {
			const doc = getActiveDocument(s)
			const targetId = layerId ?? doc.selectedLayerId
			const layer = doc.layers.find((l) => l.id === targetId)
			if (!layer?.vectorScene?.root.perspective) return {}
			const flat = releasePerspectiveFromScene(layer.vectorScene)
			if (!flat) return {}
			released = true
			const cx = layer.x + layer.width * 0.5
			const cy = layer.y + layer.height * 0.5
			const nextW = Math.max(16, Math.round(flat.viewBox.width))
			const nextH = Math.max(16, Math.round(flat.viewBox.height))
			const updatedLayer: Layer = {
				...layer,
				x: Math.round(cx - nextW * 0.5),
				y: Math.round(cy - nextH * 0.5),
				width: nextW,
				height: nextH,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				...syncVectorSceneLayerFields(flat)
			}
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) => (l.id === layer.id ? updatedLayer : l)),
							modifiedAt: Date.now()
						},
						'Release Perspective',
						'layer'
					)
				),
				toast: { id: Date.now(), message: 'Released perspective back to flat vector', tone: 'info' }
			}
		})
		return released
	},

	expandSelectedPerspective: (layerId) => {
		let expanded = false
		set((s) => {
			const doc = getActiveDocument(s)
			const targetId = layerId ?? doc.selectedLayerId
			const layer = doc.layers.find((l) => l.id === targetId)
			if (!layer?.vectorScene?.root.perspective) return {}
			const baked = expandPerspectiveInScene(layer.vectorScene)
			if (!baked) return {}
			expanded = true
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) =>
								l.id === layer.id ? { ...l, ...syncVectorSceneLayerFields(baked) } : l
							),
							modifiedAt: Date.now()
						},
						'Expand Perspective',
						'layer'
					)
				),
				toast: {
					id: Date.now(),
					message: 'Expanded perspective to editable paths',
					tone: 'success'
				}
			}
		})
		return expanded
	},

	createVectorGraphLayer: (x, y, width, height, kind) => {
		const id = makeId('graph')
		set((s) => {
			const doc = getActiveDocument(s)
			const graphKind = kind ?? s.activeGraphKind
			const w = Math.max(220, Math.round(width))
			const h = Math.max(160, Math.round(height))
			const isStudioDark =
				s.settings.colorScheme === 'dark' ||
				(s.settings.colorScheme === 'system' &&
					typeof window !== 'undefined' &&
					typeof window.matchMedia === 'function' &&
					window.matchMedia('(prefers-color-scheme: dark)').matches)
			const defaultTheme = isStudioDark ? 'dark-glass-espresso' : 'ecru-glass-satin'
			const spec = buildDefaultGraphSpec(graphKind, doc.brandKit, defaultTheme)
			const scene = buildGraphVectorScene(spec, w, h, doc.brandKit)
			const titleMap = {
				column: 'Column Graph',
				line: 'Line Graph',
				area: 'Area Graph',
				pie: 'Pie Graph',
				radar: 'Radar Graph',
				scatter: 'Scatter Graph'
			} as const
			const layer: Layer = {
				id,
				name: nextNumberedLayerName(doc.layers, titleMap[graphKind]),
				kind: 'svg',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				x: Math.round(x),
				y: Math.round(y),
				width: w,
				height: h,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: 0.5,
				enabledModules: [],
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {},
				...syncVectorSceneLayerFields(scene)
			}
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, layers: [...d.layers, layer], selectedLayerId: id, modifiedAt: Date.now() },
						`Insert ${titleMap[graphKind]}`,
						'layer'
					)
				),
				selectedLayerIds: [id],
				selectedVectorTargets: [],
				activeGraphKind: graphKind,
				graphDataPanelOpen: true
			}
		})
		return id
	},

	updateVectorGraphSpec: (layerId, patch, recordHistory = true) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const layer = doc.layers.find((l) => l.id === layerId)
			const curSpec = layer?.vectorScene?.root.graphSpec
			if (!layer || !curSpec || layer.locked) return {}
			const nextSpec = { ...curSpec, ...patch }
			const scene = buildGraphVectorScene(nextSpec, layer.width, layer.height, doc.brandKit)
			const backdropToggled =
				'backdropGlass' in patch || (nextSpec.backdropGlass && 'themeId' in patch)
			const nextDoc: StudioDocument = {
				...doc,
				layers: doc.layers.map((l) => {
					if (l.id !== layerId) return l
					const nextLayer: Layer = { ...l, ...syncVectorSceneLayerFields(scene) }
					if (backdropToggled) {
						if (nextSpec.backdropGlass) {
							nextLayer.effects = buildGraphBackdropEffects(nextSpec.themeId)
							const mods = new Set(nextLayer.enabledModules ?? [])
							mods.add('effects')
							nextLayer.enabledModules = Array.from(mods)
						} else {
							nextLayer.effects = undefined
						}
					}
					return nextLayer
				}),
				modifiedAt: Date.now()
			}
			return {
				documents: s.documents.map((d) =>
					d.id === doc.id
						? recordHistory
							? pushDocHistory(nextDoc, 'Edit Vector Graph', 'layer')
							: nextDoc
						: d
				),
				activeGraphKind: nextSpec.kind
			}
		}),

	syncVectorGraphToBrandKit: (layerId) => {
		let synced = false
		set((s) => {
			const doc = getActiveDocument(s)
			const targetId = layerId ?? doc.selectedLayerId
			const layer = doc.layers.find((l) => l.id === targetId)
			const curSpec = layer?.vectorScene?.root.graphSpec
			if (!layer || !curSpec || layer.locked) return {}
			const swatches = doc.brandKit.swatches
				.map((sw) => sw.hex)
				.filter((h) => /^#[0-9a-f]{6}$/i.test(h))
			const nextPalette = swatches.length > 0 ? swatches : [...ATELIER_GRAPH_PALETTE]
			const nextSpec = { ...curSpec, useBrandKit: swatches.length > 0, paletteColors: nextPalette }
			const scene = buildGraphVectorScene(nextSpec, layer.width, layer.height, doc.brandKit)
			synced = true
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) =>
								l.id === layer.id ? { ...l, ...syncVectorSceneLayerFields(scene) } : l
							),
							modifiedAt: Date.now()
						},
						'Sync Graph to Brand Kit',
						'layer'
					)
				),
				toast: {
					id: Date.now(),
					message:
						swatches.length > 0
							? `Synced graph to ${swatches.length} Brand Kit swatches`
							: 'Applied Atelier editorial palette (add swatches in Refs → Brand Kit to customize)',
					tone: 'success'
				}
			}
		})
		return synced
	},

	expandVectorGraph: (layerId) => {
		let expanded = false
		set((s) => {
			const doc = getActiveDocument(s)
			const targetId = layerId ?? doc.selectedLayerId
			const layer = doc.layers.find((l) => l.id === targetId)
			if (!layer?.vectorScene?.root.graphSpec) return {}
			const nextScene = expandGraphScene(layer.vectorScene)
			if (!nextScene) return {}
			expanded = true
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) =>
								l.id === layer.id ? { ...l, ...syncVectorSceneLayerFields(nextScene) } : l
							),
							modifiedAt: Date.now()
						},
						'Expand Graph to Vectors',
						'layer'
					)
				),
				graphDataPanelOpen: false,
				toast: {
					id: Date.now(),
					message: 'Expanded live graph to editable vector paths & labels',
					tone: 'success'
				}
			}
		})
		return expanded
	}
})
