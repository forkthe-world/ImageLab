// Editorial & Print Publishing Store Slice (M1)
// ---------------------------------------------
// Description: Dedicated Zustand slice managing Facing Spreads, Master (Parent) Pages,
// Bleed/Slug/Margins/Baseline Grids, physical ruler units, Ctrl+Shift+Click local master
// overrides, and Alt+W Print Preview Mode without bloating layerSlice.ts.

import { getEffectiveArtboards } from '../../lib/artboards'
import { DEFAULT_ADJUSTMENTS } from '../../lib/demoProjects'
import {
	arrangeEditorialPages,
	buildArchetypePagePatches,
	buildVectorSceneFromTableSpec,
	computeFrameFitTransform,
	computeTableDimensions,
	createDefaultMasterPage,
	createDefaultPictureFrameSpec,
	createDefaultPrintSettings,
	createDefaultStoryFrameSpec,
	createDefaultTableSpec,
	createStoryFromText,
	DEFAULT_TEXT_WRAP_SPEC,
	deleteEditorialPage as deleteEditorialPagePure,
	generateMergedMultiPageDocument,
	getEffectiveCharacterStyles,
	getEffectiveParagraphStyles,
	getEffectivePrintSettings,
	insertEditorialPages,
	materializeFlatplanBlocksToLayers,
	mmToPx,
	overrideMasterLayerOnPage as overrideMasterLayerPure,
	padDocumentToSignatureMultiple,
	reorderEditorialPage as reorderEditorialPagePure,
	reorderFlatplanSpreadInDoc,
	safeDocDpi,
	storyToPlainText,
	updateStoryPlainTextPreservingStyles,
	type MasterLayer
} from '../../lib/editorial'
import { serializeVectorSceneToSvg } from '../../lib/vector'
import { ensureInitialSnapshot, snapshotFromDoc } from '../../lib/historyDelta'
import { makeId } from '../../lib/id'
import { ensureDocumentTimeline } from '../../lib/proceduralTimeline'
import type { Layer, StudioDocument } from '../../lib/types'
import { syncLayoutWithDocuments } from '../../lib/viewportLayout'
import { getActiveDocument, pushDocHistory, updateActiveDoc } from '../studioHelpers'
import type { StudioSliceCreator, StudioState } from '../studioTypes'

export type EditorialSlice = Pick<
	StudioState,
	| 'editingMasterPageId'
	| 'printPreviewMode'
	| 'updatePrintSettings'
	| 'setRulerUnit'
	| 'togglePrintPreviewMode'
	| 'setFacingPages'
	| 'insertEditorialPage'
	| 'deleteEditorialPage'
	| 'reorderEditorialPage'
	| 'updatePageEditorialProps'
	| 'createMasterPage'
	| 'deleteMasterPage'
	| 'assignMasterPage'
	| 'enterMasterPageEdit'
	| 'exitMasterPageEdit'
	| 'addMasterPageLayer'
	| 'updateMasterPageLayer'
	| 'deleteMasterPageLayer'
	| 'toggleMasterLayerPlacement'
	| 'overrideMasterLayerOnPage'
	| 'resetPageMasterOverrides'
	| 'flatplanViewOpen'
	| 'focusSpreadSeq'
	| 'toggleFlatplanView'
	| 'setFlatplanViewOpen'
	| 'toggleFlatplanOverlay'
	| 'setFlatplanOverlayOpacity'
	| 'updatePageFlatplan'
	| 'applyFlatplanArchetype'
	| 'addFlatplanBlock'
	| 'updateFlatplanBlock'
	| 'deleteFlatplanBlock'
	| 'reorderFlatplanSpread'
	| 'padDocumentToSignature'
	| 'jumpToSpreadOnCanvas'
	| 'editingStoryState'
	| 'threadingStoryState'
	| 'editingPictureFrameLayerId'
	| 'setEditingStoryState'
	| 'setThreadingStoryState'
	| 'setEditingPictureFrameLayerId'
	| 'createStoryFrame'
	| 'threadStoryFrames'
	| 'unthreadStoryFrame'
	| 'updateStoryPlainText'
	| 'applyParagraphStyleToStory'
	| 'applyCharacterStyleToStory'
	| 'upsertParagraphStyle'
	| 'deleteParagraphStyle'
	| 'upsertCharacterStyle'
	| 'deleteCharacterStyle'
	| 'updateStoryFrameSpec'
	| 'updateLayerTextWrap'
	| 'createPictureFrame'
	| 'toggleLayerPictureFrame'
	| 'updatePictureFrameSpec'
	| 'fitPictureFrameContent'
	| 'materializeFlatplanToLiveFrames'
	| 'tableEditorPanelOpen'
	| 'setTableEditorPanelOpen'
	| 'createEditorialTableLayer'
	| 'updateEditorialTableSpec'
	| 'updateCmykSoftProof'
	| 'applyPreflightQuickFix'
	| 'dataMergePanelOpen'
	| 'setDataMergePanelOpen'
	| 'setDocumentDataMerge'
	| 'stepDataMergePreviewIndex'
	| 'toggleDataMergePreview'
	| 'generateMergedDocumentFromRecords'
>

const DEFAULT_STORY_STARTER_COPY =
	'Craft lives in the quiet geometry between light, paper, and intent. When typography breathes across facing columns and hugs the organic silhouette of a photograph, the page ceases to feel assembled and begins to feel authored.\n\nDouble-click any story frame to type directly on canvas, drag the bottom-right out-port to thread overflowing text onto another column or page, or refine a Paragraph Style once to update the entire publication.'

export const createEditorialSlice: StudioSliceCreator<EditorialSlice> = (set) => ({
	editingMasterPageId: null,
	printPreviewMode: false,
	flatplanViewOpen: false,
	focusSpreadSeq: 0,

	updatePrintSettings: (patch, commit = true) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const prev = getEffectivePrintSettings(doc)
			const nextSettings = createDefaultPrintSettings({
				...prev,
				...patch,
				...(patch.bleedMm ? { bleedMm: { ...prev.bleedMm, ...patch.bleedMm } } : {}),
				...(patch.slugMm ? { slugMm: { ...prev.slugMm, ...patch.slugMm } } : {}),
				...(patch.defaultMarginsMm
					? { defaultMarginsMm: { ...prev.defaultMarginsMm, ...patch.defaultMarginsMm } }
					: {}),
				...(patch.baselineGrid
					? { baselineGrid: { ...prev.baselineGrid, ...patch.baselineGrid } }
					: {}),
				...(patch.cmykSoftProof
					? { cmykSoftProof: { ...prev.cmykSoftProof, ...patch.cmykSoftProof } }
					: {})
			})
			const facingChanged =
				patch.facingPages !== undefined && patch.facingPages !== prev.facingPages
			const startChanged =
				patch.startPageNumber !== undefined && patch.startPageNumber !== prev.startPageNumber
			const bleedChanged =
				patch.bleedMm !== undefined &&
				JSON.stringify(prev.bleedMm) !== JSON.stringify(nextSettings.bleedMm)
			const shouldReflow =
				(facingChanged || startChanged || bleedChanged) &&
				((doc.artboards && doc.artboards.length > 1) || nextSettings.facingPages)

			return {
				...(patch.printPreviewMode !== undefined
					? { printPreviewMode: Boolean(patch.printPreviewMode) }
					: {}),
				...updateActiveDoc(s, (d) => {
					const withSettings = {
						...d,
						printSettings: nextSettings,
						modifiedAt: Date.now()
					}
					if (shouldReflow) {
						const arranged = arrangeEditorialPages(withSettings, {
							facingPages: nextSettings.facingPages,
							startPageNumber: nextSettings.startPageNumber
						})
						const nextDoc = {
							...withSettings,
							artboards: arranged.artboards,
							layers: arranged.layers,
							activeArtboardId: d.activeArtboardId ?? arranged.artboards[0]?.id ?? null
						}
						return commit ? pushDocHistory(nextDoc, 'Document Print Setup', 'layer') : nextDoc
					}
					return commit
						? pushDocHistory(withSettings, 'Document Print Setup', 'layer')
						: withSettings
				})
			}
		}),

	setRulerUnit: (unit) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const prev = getEffectivePrintSettings(d)
				return {
					...d,
					printSettings: { ...prev, rulerUnit: unit },
					modifiedAt: Date.now()
				}
			})
		),

	togglePrintPreviewMode: (next) =>
		set((s) => {
			const val = next !== undefined ? next : !s.printPreviewMode
			return {
				printPreviewMode: val,
				toast: {
					id: Date.now(),
					message: val ? 'Print Preview ON (Alt+W to exit)' : 'Normal Editing View',
					tone: 'info'
				}
			}
		}),

	setFacingPages: (enabled) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const prev = getEffectivePrintSettings(doc)
			const nextSettings = { ...prev, facingPages: enabled }
			// Ensure an initial A-Master exists when enabling Facing Pages on a fresh editorial document
			const hasMasters = Boolean(doc.masterPages && doc.masterPages.length > 0)
			const masterPages = hasMasters
				? doc.masterPages
				: enabled
					? [createDefaultMasterPage({ ...doc, printSettings: nextSettings }, { facing: true })]
					: doc.masterPages
			const defaultMasterId = masterPages?.[0]?.id
			const basePages = getEffectiveArtboards(doc).map((p, idx) =>
				!hasMasters && enabled && defaultMasterId && idx > 0 && !p.masterPageId
					? { ...p, masterPageId: defaultMasterId }
					: p
			)
			const arranged = arrangeEditorialPages(
				{ ...doc, printSettings: nextSettings, artboards: basePages },
				{ facingPages: enabled }
			)
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						printSettings: nextSettings,
						...(masterPages ? { masterPages } : {}),
						artboards: arranged.artboards,
						layers: arranged.layers,
						activeArtboardId: d.activeArtboardId ?? arranged.artboards[0]?.id ?? null,
						modifiedAt: Date.now()
					},
					enabled ? 'Enable Facing Spreads' : 'Switch to Single Pages',
					'layer'
				)
			)
		}),

	insertEditorialPage: (opts) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const res = insertEditorialPages(doc, opts)
			if (res.created.length === 0) {
				return {
					toast: {
						id: Date.now(),
						message: 'Maximum of 128 pages reached',
						tone: 'info'
					}
				}
			}
			const createdFirst = res.created[0]!
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							artboards: res.artboards,
							layers: res.layers,
							activeArtboardId: createdFirst.id,
							modifiedAt: Date.now()
						},
						res.created.length === 2 ? 'Add Facing Spread' : `Add ${createdFirst.name}`,
						'layer'
					)
				),
				fitRequestSeq: s.fitRequestSeq + 1
			}
		}),

	deleteEditorialPage: (pageId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const current = getEffectiveArtboards(doc)
			if (current.length <= 1) {
				return {
					toast: { id: Date.now(), message: 'Cannot delete the last page', tone: 'info' }
				}
			}
			const res = deleteEditorialPagePure(doc, pageId, true)
			const nextActive =
				doc.activeArtboardId === pageId
					? (res.artboards[0]?.id ?? null)
					: (doc.activeArtboardId ?? res.artboards[0]?.id ?? null)
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						artboards: res.artboards,
						layers: res.layers,
						activeArtboardId: nextActive,
						modifiedAt: Date.now()
					},
					'Delete Page',
					'layer'
				)
			)
		}),

	reorderEditorialPage: (pageId, targetIndex) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const res = reorderEditorialPagePure(doc, pageId, targetIndex)
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{
						...d,
						artboards: res.artboards,
						layers: res.layers,
						modifiedAt: Date.now()
					},
					'Reorder Pages',
					'layer'
				)
			)
		}),

	updatePageEditorialProps: (pageId, patch, commit = true) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const pages = getEffectiveArtboards(d).map((p) =>
					p.id === pageId ? { ...p, ...patch } : p
				)
				const nextDoc = {
					...d,
					artboards: pages,
					modifiedAt: Date.now()
				}
				return commit ? pushDocHistory(nextDoc, 'Update Page Settings', 'layer') : nextDoc
			})
		),

	createMasterPage: (opts) => {
		let createdId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const master = createDefaultMasterPage(doc, opts)
			createdId = master.id
			const nextMasters = [...(doc.masterPages ?? []), master]
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							masterPages: nextMasters,
							modifiedAt: Date.now()
						},
						`Create ${master.name}`,
						'layer'
					)
				),
				toast: { id: Date.now(), message: `Created ${master.name}`, tone: 'success' }
			}
		})
		return createdId
	},

	deleteMasterPage: (masterId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const nextMasters = (doc.masterPages ?? []).filter((m) => m.id !== masterId)
			const nextPages = doc.artboards?.map((p) =>
				p.masterPageId === masterId ? { ...p, masterPageId: null } : p
			)
			return {
				...(s.editingMasterPageId === masterId ? { editingMasterPageId: null } : {}),
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							masterPages: nextMasters,
							...(nextPages ? { artboards: nextPages } : {}),
							modifiedAt: Date.now()
						},
						'Delete Master Page',
						'layer'
					)
				)
			}
		}),

	assignMasterPage: (pageId, masterId) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const pages = getEffectiveArtboards(d).map((p) =>
					p.id === pageId ? { ...p, masterPageId: masterId, overriddenMasterLayerIds: [] } : p
				)
				return pushDocHistory(
					{
						...d,
						artboards: pages,
						modifiedAt: Date.now()
					},
					masterId ? 'Assign Master Page' : 'Clear Page Master',
					'layer'
				)
			})
		),

	enterMasterPageEdit: (masterId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const master = doc.masterPages?.find((m) => m.id === masterId)
			if (!master) return {}
			return {
				editingMasterPageId: masterId,
				fitRequestSeq: s.fitRequestSeq + 1,
				toast: {
					id: Date.now(),
					message: `Editing ${master.name} · Changes propagate to assigned pages`,
					tone: 'info'
				}
			}
		}),

	exitMasterPageEdit: () =>
		set((s) => ({
			editingMasterPageId: null,
			fitRequestSeq: s.fitRequestSeq + 1
		})),

	addMasterPageLayer: (masterId, layer) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const masters = (d.masterPages ?? []).map((m) =>
					m.id === masterId ? { ...m, layers: [...m.layers, layer] } : m
				)
				return pushDocHistory(
					{ ...d, masterPages: masters, modifiedAt: Date.now() },
					`Add Master Item (${layer.name})`,
					'layer'
				)
			})
		),

	updateMasterPageLayer: (masterId, layerId, patch, commit = true) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const masters = (d.masterPages ?? []).map((m) =>
					m.id === masterId
						? {
								...m,
								layers: m.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l))
							}
						: m
				)
				const nextDoc = { ...d, masterPages: masters, modifiedAt: Date.now() }
				return commit ? pushDocHistory(nextDoc, 'Edit Master Item', 'layer') : nextDoc
			})
		),

	deleteMasterPageLayer: (masterId, layerId) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const masters = (d.masterPages ?? []).map((m) =>
					m.id === masterId ? { ...m, layers: m.layers.filter((l) => l.id !== layerId) } : m
				)
				return pushDocHistory(
					{ ...d, masterPages: masters, modifiedAt: Date.now() },
					'Delete Master Item',
					'layer'
				)
			})
		),

	toggleMasterLayerPlacement: (masterId, layerId) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const masters = (d.masterPages ?? []).map((m) =>
					m.id === masterId
						? {
								...m,
								layers: m.layers.map((l): MasterLayer =>
									l.id === layerId
										? { ...l, masterPlacement: l.masterPlacement === 'above' ? 'behind' : 'above' }
										: l
								)
							}
						: m
				)
				return pushDocHistory(
					{ ...d, masterPages: masters, modifiedAt: Date.now() },
					'Toggle Master Layer Depth',
					'layer'
				)
			})
		),

	overrideMasterLayerOnPage: (pageId, masterLayerId) => {
		let createdId: string | null = null
		set((s) => {
			const doc = getActiveDocument(s)
			const res = overrideMasterLayerPure(doc, pageId, masterLayerId)
			if (!res.createdLayer) return {}
			createdId = res.createdLayer.id
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							artboards: res.artboards,
							layers: res.layers,
							selectedLayerId: res.createdLayer!.id,
							modifiedAt: Date.now()
						},
						`Override Master Item (${res.createdLayer!.name})`,
						'layer'
					)
				),
				selectedLayerIds: [res.createdLayer.id],
				toast: {
					id: Date.now(),
					message: `Detached "${res.createdLayer.name}" onto this page · Ctrl+Z to restore`,
					tone: 'info'
				}
			}
		})
		return createdId
	},

	resetPageMasterOverrides: (pageId) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const pages = getEffectiveArtboards(d).map((p) =>
					p.id === pageId ? { ...p, overriddenMasterLayerIds: [] } : p
				)
				return pushDocHistory(
					{ ...d, artboards: pages, modifiedAt: Date.now() },
					'Restore Master Overrides',
					'layer'
				)
			})
		),

	// --- M1.5 Chemin de Fer (Flatplan) Studio & Live Blueprint Overlay ---

	toggleFlatplanView: (next) =>
		set((s) => {
			const val = next !== undefined ? next : !s.flatplanViewOpen
			return {
				flatplanViewOpen: val,
				...(val ? { editingMasterPageId: null } : {})
			}
		}),

	setFlatplanViewOpen: (open) =>
		set(() => ({
			flatplanViewOpen: open,
			...(open ? { editingMasterPageId: null } : {})
		})),

	toggleFlatplanOverlay: (next) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const prev = getEffectivePrintSettings(doc)
			const val = next !== undefined ? next : !prev.showFlatplanOverlay
			return {
				...updateActiveDoc(s, (d) => ({
					...d,
					printSettings: { ...prev, showFlatplanOverlay: val },
					modifiedAt: Date.now()
				})),
				toast: {
					id: Date.now(),
					message: val
						? 'Flatplan Blueprint Overlay ON (non-exporting)'
						: 'Flatplan Blueprint Overlay OFF',
					tone: 'info'
				}
			}
		}),

	setFlatplanOverlayOpacity: (opacity) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const prev = getEffectivePrintSettings(d)
				const clamped = Math.max(0.05, Math.min(0.85, Number(opacity) || 0.28))
				return {
					...d,
					printSettings: { ...prev, flatplanOverlayOpacity: clamped },
					modifiedAt: Date.now()
				}
			})
		),

	updatePageFlatplan: (pageId, patch, commit = true) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const pages = getEffectiveArtboards(d).map((p) =>
					p.id === pageId ? { ...p, flatplan: { ...(p.flatplan ?? {}), ...patch } } : p
				)
				const nextDoc = { ...d, artboards: pages, modifiedAt: Date.now() }
				return commit ? pushDocHistory(nextDoc, 'Edit Flatplan Page', 'layer') : nextDoc
			})
		),

	applyFlatplanArchetype: (pageId, archetypeId, partnerRightPageId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const pages = getEffectiveArtboards(doc)
			const target = pages.find((p) => p.id === pageId)
			if (!target) return {}
			const partner = partnerRightPageId
				? (pages.find((p) => p.id === partnerRightPageId) ?? null)
				: null
			const patches = buildArchetypePagePatches(archetypeId, target, partner)
			if (patches.length === 0) return {}
			const patchMap = new Map(patches.map((pt) => [pt.pageId, pt.flatplan]))
			return {
				...updateActiveDoc(s, (d) => {
					const nextPages = getEffectiveArtboards(d).map((p) => {
						const fp = patchMap.get(p.id)
						return fp ? { ...p, flatplan: fp } : p
					})
					return pushDocHistory(
						{ ...d, artboards: nextPages, modifiedAt: Date.now() },
						`Stamp Flatplan Layout`,
						'layer'
					)
				}),
				toast: { id: Date.now(), message: 'Applied flatplan layout stamp', tone: 'success' }
			}
		}),

	addFlatplanBlock: (pageId, block) => {
		const id = makeId('fpb')
		set((s) =>
			updateActiveDoc(s, (d) => {
				const pages = getEffectiveArtboards(d).map((p) => {
					if (p.id !== pageId) return p
					const prevFp = p.flatplan ?? {}
					const blocks = [...(prevFp.blocks ?? []), { ...block, id }]
					return { ...p, flatplan: { ...prevFp, blocks } }
				})
				return pushDocHistory(
					{ ...d, artboards: pages, modifiedAt: Date.now() },
					'Add Blueprint Block',
					'layer'
				)
			})
		)
		return id
	},

	updateFlatplanBlock: (pageId, blockId, patch, commit = true) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const pages = getEffectiveArtboards(d).map((p) => {
					if (p.id !== pageId) return p
					const prevFp = p.flatplan ?? {}
					const blocks = (prevFp.blocks ?? []).map((b) =>
						b.id === blockId ? { ...b, ...patch } : b
					)
					return { ...p, flatplan: { ...prevFp, blocks } }
				})
				const nextDoc = { ...d, artboards: pages, modifiedAt: Date.now() }
				return commit ? pushDocHistory(nextDoc, 'Edit Blueprint Block', 'layer') : nextDoc
			})
		),

	deleteFlatplanBlock: (pageId, blockId) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const pages = getEffectiveArtboards(d).map((p) => {
					if (p.id !== pageId) return p
					const prevFp = p.flatplan ?? {}
					const blocks = (prevFp.blocks ?? []).filter((b) => b.id !== blockId)
					return { ...p, flatplan: { ...prevFp, blocks } }
				})
				return pushDocHistory(
					{ ...d, artboards: pages, modifiedAt: Date.now() },
					'Delete Blueprint Block',
					'layer'
				)
			})
		),

	reorderFlatplanSpread: (fromSpreadIndex, toSpreadIndex) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const res = reorderFlatplanSpreadInDoc(doc, fromSpreadIndex, toSpreadIndex)
			return updateActiveDoc(s, (d) =>
				pushDocHistory(
					{ ...d, artboards: res.artboards, layers: res.layers, modifiedAt: Date.now() },
					'Reorder Spread',
					'layer'
				)
			)
		}),

	padDocumentToSignature: () =>
		set((s) => {
			const doc = getActiveDocument(s)
			const res = padDocumentToSignatureMultiple(doc)
			if (res.addedCount === 0) {
				return {
					toast: {
						id: Date.now(),
						message: 'Page count already matches print signature',
						tone: 'info'
					}
				}
			}
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{ ...d, artboards: res.artboards, layers: res.layers, modifiedAt: Date.now() },
						`Pad +${res.addedCount} Pages to Signature`,
						'layer'
					)
				),
				toast: {
					id: Date.now(),
					message: `Added ${res.addedCount} blank page${res.addedCount > 1 ? 's' : ''} to complete signature`,
					tone: 'success'
				}
			}
		}),

	jumpToSpreadOnCanvas: (pageId) =>
		set((s) => ({
			...updateActiveDoc(s, (d) => ({
				...d,
				activeArtboardId: pageId,
				modifiedAt: Date.now()
			})),
			flatplanViewOpen: false,
			editingMasterPageId: null,
			focusSpreadSeq: s.focusSpreadSeq + 1
		})),

	// --- M2 Rich Story, Multi-Frame Threading, Style Sheets, Text Wrap & Picture Frames ---

	editingStoryState: null,
	threadingStoryState: null,
	editingPictureFrameLayerId: null,

	setEditingStoryState: (editingStoryState) =>
		set(() => ({
			editingStoryState,
			...(editingStoryState ? { threadingStoryState: null, editingPictureFrameLayerId: null } : {})
		})),

	setThreadingStoryState: (threadingStoryState) =>
		set(() => ({
			threadingStoryState,
			...(threadingStoryState ? { editingStoryState: null } : {})
		})),

	setEditingPictureFrameLayerId: (editingPictureFrameLayerId) =>
		set(() => ({
			editingPictureFrameLayerId,
			...(editingPictureFrameLayerId ? { editingStoryState: null, threadingStoryState: null } : {})
		})),

	createStoryFrame: (opts) => {
		const layerId = makeId('layer')
		set((s) => {
			const doc = getActiveDocument(s)
			const pages = getEffectiveArtboards(doc)
			const activePage = pages.find((p) => p.id === doc.activeArtboardId) ?? pages[0]
			const w = Math.max(
				80,
				Math.round(opts?.width ?? Math.min(760, (activePage?.width ?? doc.width) * 0.72))
			)
			const h = Math.max(
				60,
				Math.round(opts?.height ?? Math.min(640, (activePage?.height ?? doc.height) * 0.45))
			)
			const x = Math.round(
				opts?.x ??
					(activePage ? activePage.x + (activePage.width - w) * 0.5 : (doc.width - w) * 0.5)
			)
			const y = Math.round(
				opts?.y ??
					(activePage ? activePage.y + (activePage.height - h) * 0.35 : (doc.height - h) * 0.35)
			)

			const sourceLayer = opts?.threadFromLayerId
				? doc.layers.find((l) => l.id === opts.threadFromLayerId)
				: null
			const existingStoryId = sourceLayer?.storyFrame?.storyId ?? null
			const existingStories = doc.stories ?? []
			let storyId = existingStoryId ?? makeId('story')
			let nextStories = existingStories

			if (existingStoryId && existingStories.some((st) => st.id === existingStoryId)) {
				nextStories = existingStories.map((st) => {
					if (st.id !== existingStoryId) return st
					const idx = st.frameLayerIds.indexOf(sourceLayer!.id)
					const nextIds = [...st.frameLayerIds]
					if (idx >= 0) nextIds.splice(idx + 1, 0, layerId)
					else nextIds.push(layerId)
					return { ...st, frameLayerIds: nextIds }
				})
			} else {
				storyId = makeId('story')
				const newStory = createStoryFromText(opts?.text ?? DEFAULT_STORY_STARTER_COPY, {
					id: storyId,
					name: opts?.name ?? `Story ${existingStories.length + 1}`,
					paragraphStyleId: opts?.paragraphStyleId ?? 'ps-body',
					frameLayerIds: [layerId]
				})
				nextStories = [...existingStories, newStory]
			}

			const newLayer: Layer = {
				id: layerId,
				name:
					opts?.name ??
					(existingStoryId ? 'Threaded Story Frame' : `Story Frame ${existingStories.length + 1}`),
				kind: 'text',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				x,
				y,
				width: w,
				height: h,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: 0.5,
				maskInverted: false,
				maskFeather: 0,
				storyFrame: createDefaultStoryFrameSpec(storyId, {
					columns: opts?.columns ?? (w > 640 ? 2 : 1)
				}),
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {}
			}

			const pStyles = doc.paragraphStyles?.length
				? doc.paragraphStyles
				: getEffectiveParagraphStyles(doc)
			const cStyles = doc.characterStyles?.length
				? doc.characterStyles
				: getEffectiveCharacterStyles(doc)

			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: [...d.layers, newLayer],
							stories: nextStories,
							paragraphStyles: pStyles,
							characterStyles: cStyles,
							selectedLayerId: layerId,
							modifiedAt: Date.now()
						},
						existingStoryId ? 'Thread New Story Frame' : 'New Story Frame',
						'text'
					)
				),
				selectedLayerIds: [layerId],
				threadingStoryState: null
			}
		})
		return layerId
	},

	threadStoryFrames: (sourceLayerId, targetLayerId) => {
		if (sourceLayerId === targetLayerId) return false
		let linked = false
		set((s) => {
			const doc = getActiveDocument(s)
			const src = doc.layers.find((l) => l.id === sourceLayerId)
			const dst = doc.layers.find((l) => l.id === targetLayerId)
			if (!src?.storyFrame || !dst?.storyFrame) return {}
			const srcStoryId = src.storyFrame.storyId
			const dstStoryId = dst.storyFrame.storyId
			const stories = doc.stories ?? []
			const srcStory = stories.find((st) => st.id === srcStoryId)
			if (!srcStory) return {}

			let nextStories = stories
			if (srcStoryId === dstStoryId) {
				// Reorder target directly after source inside the same story
				const filtered = srcStory.frameLayerIds.filter((id) => id !== targetLayerId)
				const srcIdx = filtered.indexOf(sourceLayerId)
				filtered.splice(srcIdx >= 0 ? srcIdx + 1 : filtered.length, 0, targetLayerId)
				nextStories = stories.map((st) =>
					st.id === srcStoryId ? { ...st, frameLayerIds: filtered } : st
				)
			} else {
				const dstStory = stories.find((st) => st.id === dstStoryId)
				const dstHasMoreFrames = (dstStory?.frameLayerIds.length ?? 0) > 1
				const mergedParas =
					dstStory && !dstHasMoreFrames && storyToPlainText(dstStory).trim().length > 0
						? [...srcStory.paragraphs, ...dstStory.paragraphs]
						: srcStory.paragraphs

				nextStories = stories
					.map((st) => {
						if (st.id === srcStoryId) {
							const ids = st.frameLayerIds.filter((id) => id !== targetLayerId)
							const idx = ids.indexOf(sourceLayerId)
							ids.splice(idx >= 0 ? idx + 1 : ids.length, 0, targetLayerId)
							return { ...st, paragraphs: mergedParas, frameLayerIds: ids }
						}
						if (st.id === dstStoryId) {
							return { ...st, frameLayerIds: st.frameLayerIds.filter((id) => id !== targetLayerId) }
						}
						return st
					})
					.filter((st) => st.frameLayerIds.length > 0)
			}

			linked = true
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							stories: nextStories,
							layers: d.layers.map((l) =>
								l.id === targetLayerId && l.storyFrame
									? { ...l, storyFrame: { ...l.storyFrame, storyId: srcStoryId } }
									: l
							),
							modifiedAt: Date.now()
						},
						'Thread Story Frames',
						'text'
					)
				),
				threadingStoryState: null,
				toast: { id: Date.now(), message: 'Linked story frames', tone: 'success' }
			}
		})
		return linked
	},

	unthreadStoryFrame: (layerId) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const layer = doc.layers.find((l) => l.id === layerId)
			if (!layer?.storyFrame) return {}
			const storyId = layer.storyFrame.storyId
			const story = doc.stories?.find((st) => st.id === storyId)
			if (!story || story.frameLayerIds.length <= 1) return {}

			const newStoryId = makeId('story')
			const detachedStory = createStoryFromText('', {
				id: newStoryId,
				name: `${layer.name} Story`,
				paragraphStyleId: story.paragraphs[0]?.paragraphStyleId ?? 'ps-body',
				frameLayerIds: [layerId]
			})
			const nextStories = [
				...(doc.stories ?? []).map((st) =>
					st.id === storyId
						? { ...st, frameLayerIds: st.frameLayerIds.filter((id) => id !== layerId) }
						: st
				),
				detachedStory
			]
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							stories: nextStories,
							layers: d.layers.map((l) =>
								l.id === layerId && l.storyFrame
									? { ...l, storyFrame: { ...l.storyFrame, storyId: newStoryId } }
									: l
							),
							modifiedAt: Date.now()
						},
						'Unthread Story Frame',
						'text'
					)
				),
				toast: { id: Date.now(), message: 'Detached frame from thread', tone: 'info' }
			}
		}),

	updateStoryPlainText: (storyId, nextText, commit = true) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const stories = (d.stories ?? []).map((st) =>
					st.id === storyId ? updateStoryPlainTextPreservingStyles(st, nextText) : st
				)
				const nextDoc = { ...d, stories, modifiedAt: Date.now() }
				return commit ? pushDocHistory(nextDoc, 'Edit Story Text', 'text') : nextDoc
			})
		),

	applyParagraphStyleToStory: (storyId, styleId, paragraphIndex = null) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const pStyles = d.paragraphStyles?.length
					? d.paragraphStyles
					: getEffectiveParagraphStyles(d)
				const stories = (d.stories ?? []).map((st) => {
					if (st.id !== storyId) return st
					return {
						...st,
						paragraphs: st.paragraphs.map((p, idx) =>
							paragraphIndex === null || idx === paragraphIndex
								? { ...p, paragraphStyleId: styleId, overrides: undefined }
								: p
						)
					}
				})
				return pushDocHistory(
					{ ...d, stories, paragraphStyles: pStyles, modifiedAt: Date.now() },
					'Apply Paragraph Style',
					'text'
				)
			})
		),

	applyCharacterStyleToStory: (storyId, charStyleId, range = null) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const cStyles = d.characterStyles?.length
					? d.characterStyles
					: getEffectiveCharacterStyles(d)
				const stories = (d.stories ?? []).map((st) => {
					if (st.id !== storyId) return st
					if (!range || range.start === range.end) {
						return {
							...st,
							paragraphs: st.paragraphs.map((p) => ({
								...p,
								runs: p.runs.map((r) => ({ ...r, charStyleId }))
							}))
						}
					}
					const lo = Math.min(range.start, range.end)
					const hi = Math.max(range.start, range.end)
					let cursor = 0
					const nextParas = st.paragraphs.map((p, pIdx) => {
						const nextRuns: typeof p.runs = []
						for (const r of p.runs) {
							const rStart = cursor
							const rEnd = cursor + r.text.length
							cursor = rEnd
							if (rEnd <= lo || rStart >= hi) {
								nextRuns.push(r)
								continue
							}
							const localLo = Math.max(0, lo - rStart)
							const localHi = Math.min(r.text.length, hi - rStart)
							if (localLo > 0) nextRuns.push({ ...r, text: r.text.slice(0, localLo) })
							if (localHi > localLo) {
								nextRuns.push({
									...r,
									text: r.text.slice(localLo, localHi),
									charStyleId
								})
							}
							if (localHi < r.text.length) {
								nextRuns.push({ ...r, text: r.text.slice(localHi) })
							}
						}
						if (pIdx < st.paragraphs.length - 1) cursor += 1
						return { ...p, runs: nextRuns.length > 0 ? nextRuns : p.runs }
					})
					return { ...st, paragraphs: nextParas }
				})
				return pushDocHistory(
					{ ...d, stories, characterStyles: cStyles, modifiedAt: Date.now() },
					'Apply Character Style',
					'text'
				)
			})
		),

	upsertParagraphStyle: (style, commit = true) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const base = getEffectiveParagraphStyles(d)
				const exists = base.some((p) => p.id === style.id)
				const next = exists ? base.map((p) => (p.id === style.id ? style : p)) : [...base, style]
				const nextDoc = { ...d, paragraphStyles: next, modifiedAt: Date.now() }
				return commit ? pushDocHistory(nextDoc, `Update Style: ${style.name}`, 'text') : nextDoc
			})
		),

	deleteParagraphStyle: (styleId) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const base = getEffectiveParagraphStyles(d)
				if (base.length <= 1) return d
				const next = base.filter((p) => p.id !== styleId)
				const fallbackId = next[0]!.id
				const stories = (d.stories ?? []).map((st) => ({
					...st,
					paragraphs: st.paragraphs.map((p) =>
						p.paragraphStyleId === styleId ? { ...p, paragraphStyleId: fallbackId } : p
					)
				}))
				return pushDocHistory(
					{ ...d, paragraphStyles: next, stories, modifiedAt: Date.now() },
					'Delete Paragraph Style',
					'text'
				)
			})
		),

	upsertCharacterStyle: (style, commit = true) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const base = getEffectiveCharacterStyles(d)
				const exists = base.some((c) => c.id === style.id)
				const next = exists ? base.map((c) => (c.id === style.id ? style : c)) : [...base, style]
				const nextDoc = { ...d, characterStyles: next, modifiedAt: Date.now() }
				return commit
					? pushDocHistory(nextDoc, `Update Char Style: ${style.name}`, 'text')
					: nextDoc
			})
		),

	deleteCharacterStyle: (styleId) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const base = getEffectiveCharacterStyles(d)
				const next = base.filter((c) => c.id !== styleId)
				const stories = (d.stories ?? []).map((st) => ({
					...st,
					paragraphs: st.paragraphs.map((p) => ({
						...p,
						runs: p.runs.map((r) =>
							r.charStyleId === styleId ? { ...r, charStyleId: undefined } : r
						)
					}))
				}))
				return pushDocHistory(
					{ ...d, characterStyles: next, stories, modifiedAt: Date.now() },
					'Delete Character Style',
					'text'
				)
			})
		),

	updateStoryFrameSpec: (layerId, patch, commit = true) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const layers = d.layers.map((l) =>
					l.id === layerId && l.storyFrame ? { ...l, storyFrame: { ...l.storyFrame, ...patch } } : l
				)
				const nextDoc = { ...d, layers, modifiedAt: Date.now() }
				return commit ? pushDocHistory(nextDoc, 'Edit Story Frame', 'text') : nextDoc
			})
		),

	updateLayerTextWrap: (layerId, patch, commit = true) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const layers = d.layers.map((l) => {
					if (l.id !== layerId) return l
					const nextWrap = { ...DEFAULT_TEXT_WRAP_SPEC, ...(l.textWrap ?? {}), ...patch }
					return { ...l, textWrap: nextWrap }
				})
				const nextDoc = { ...d, layers, modifiedAt: Date.now() }
				return commit ? pushDocHistory(nextDoc, 'Update Text Wrap', 'layer') : nextDoc
			})
		),

	createPictureFrame: (opts) => {
		const layerId = makeId('layer')
		set((s) => {
			const doc = getActiveDocument(s)
			const pages = getEffectiveArtboards(doc)
			const activePage = pages.find((p) => p.id === doc.activeArtboardId) ?? pages[0]
			const w = Math.max(
				64,
				Math.round(opts?.width ?? Math.min(640, (activePage?.width ?? doc.width) * 0.48))
			)
			const h = Math.max(
				64,
				Math.round(opts?.height ?? Math.min(480, (activePage?.height ?? doc.height) * 0.36))
			)
			const x = Math.round(
				opts?.x ??
					(activePage ? activePage.x + (activePage.width - w) * 0.5 : (doc.width - w) * 0.5)
			)
			const y = Math.round(
				opts?.y ??
					(activePage ? activePage.y + (activePage.height - h) * 0.32 : (doc.height - h) * 0.32)
			)
			const hasImg = Boolean(opts?.srcDataUrl)
			const newLayer: Layer = {
				id: layerId,
				name: opts?.name ?? 'Picture Frame',
				kind: 'raster',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				x,
				y,
				width: w,
				height: h,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: 0.5,
				...(opts?.srcDataUrl ? { srcDataUrl: opts.srcDataUrl } : {}),
				maskInverted: false,
				maskFeather: 0,
				frameSpec: createDefaultPictureFrameSpec({
					shape: opts?.shape ?? 'rect',
					emptyPlaceholder: !hasImg
				}),
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {}
			}
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: [...d.layers, newLayer],
							selectedLayerId: layerId,
							modifiedAt: Date.now()
						},
						'New Picture Frame',
						'layer'
					)
				),
				selectedLayerIds: [layerId]
			}
		})
		return layerId
	},

	toggleLayerPictureFrame: (layerId, shape = 'rect') =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const target = d.layers.find((l) => l.id === layerId)
				if (!target) return d
				const enabling = !target.frameSpec
				const layers = d.layers.map((l) => {
					if (l.id !== layerId) return l
					if (enabling) {
						return {
							...l,
							frameSpec: createDefaultPictureFrameSpec({
								shape,
								emptyPlaceholder: !l.srcDataUrl
							})
						}
					}
					const next = { ...l }
					delete next.frameSpec
					return next
				})
				return pushDocHistory(
					{ ...d, layers, modifiedAt: Date.now() },
					enabling ? 'Enable Picture Frame' : 'Release Picture Frame',
					'layer'
				)
			})
		),

	updatePictureFrameSpec: (layerId, patch, commit = true) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const layers = d.layers.map((l) =>
					l.id === layerId && l.frameSpec ? { ...l, frameSpec: { ...l.frameSpec, ...patch } } : l
				)
				const nextDoc = { ...d, layers, modifiedAt: Date.now() }
				return commit ? pushDocHistory(nextDoc, 'Edit Picture Frame', 'layer') : nextDoc
			})
		),

	fitPictureFrameContent: (layerId, mode, contentSize) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const layers = d.layers.map((l) => {
					if (l.id !== layerId || !l.frameSpec) return l
					const natW = contentSize?.width ?? l.width
					const natH = contentSize?.height ?? l.height
					if (mode === 'reset') {
						return {
							...l,
							frameSpec: {
								...l.frameSpec,
								fitMode: 'fill-proportional' as const,
								contentOffsetX: 0,
								contentOffsetY: 0,
								contentScaleX: 1,
								contentScaleY: 1,
								contentRotation: 0
							}
						}
					}
					if (mode === 'fit-frame-to-content') {
						const sx = Math.max(0.01, Math.abs(l.frameSpec.contentScaleX || 1))
						const sy = Math.max(0.01, Math.abs(l.frameSpec.contentScaleY || 1))
						const nextW = Math.max(24, Math.round(natW * sx))
						const nextH = Math.max(24, Math.round(natH * sy))
						return {
							...l,
							width: nextW,
							height: nextH,
							scaleX: l.scaleX < 0 ? -1 : 1,
							scaleY: l.scaleY < 0 ? -1 : 1,
							frameSpec: {
								...l.frameSpec,
								fitMode: 'manual' as const,
								contentOffsetX: 0,
								contentOffsetY: 0,
								contentScaleX: sx,
								contentScaleY: sy
							}
						}
					}
					const placed = computeFrameFitTransform(l.width, l.height, natW, natH, mode)
					return {
						...l,
						frameSpec: {
							...l.frameSpec,
							fitMode: mode === 'center' ? ('manual' as const) : mode,
							contentOffsetX: placed.offsetX,
							contentOffsetY: placed.offsetY,
							contentScaleX: placed.scaleX,
							contentScaleY: placed.scaleY,
							contentRotation: 0
						}
					}
				})
				return pushDocHistory(
					{ ...d, layers, modifiedAt: Date.now() },
					`Frame Fit (${mode})`,
					'layer'
				)
			})
		),

	materializeFlatplanToLiveFrames: (pageIds) => {
		let createdCount = 0
		set((s) => {
			const doc = getActiveDocument(s)
			const res = materializeFlatplanBlocksToLayers(doc, pageIds)
			createdCount = res.createdLayerIds.length
			if (createdCount === 0) {
				return {
					toast: {
						id: Date.now(),
						message: 'No wireframe blocks on selected page/spread to materialize',
						tone: 'info'
					}
				}
			}
			const pStyles = doc.paragraphStyles?.length
				? doc.paragraphStyles
				: getEffectiveParagraphStyles(doc)
			const cStyles = doc.characterStyles?.length
				? doc.characterStyles
				: getEffectiveCharacterStyles(doc)
			const firstPageId = pageIds[0] ?? doc.activeArtboardId
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: res.layers,
							stories: res.stories,
							paragraphStyles: pStyles,
							characterStyles: cStyles,
							selectedLayerId:
								res.createdLayerIds[res.createdLayerIds.length - 1] ?? d.selectedLayerId,
							activeArtboardId: firstPageId,
							modifiedAt: Date.now()
						},
						`Materialize Flatplan (${createdCount} frames)`,
						'layer'
					)
				),
				selectedLayerIds: res.createdLayerIds.slice(-1),
				flatplanViewOpen: false,
				focusSpreadSeq: s.focusSpreadSeq + 1,
				toast: {
					id: Date.now(),
					message: `Materialized ${res.createdPictureCount} picture & ${res.createdStoryCount} story frames`,
					tone: 'success'
				}
			}
		})
		return createdCount
	},

	// --- M3 Native Editorial Tables, Live Preflight & CMYK Soft-Proofing ---

	tableEditorPanelOpen: false,

	setTableEditorPanelOpen: (tableEditorPanelOpen) => set(() => ({ tableEditorPanelOpen })),

	createEditorialTableLayer: (opts) => {
		const layerId = makeId('layer')
		set((s) => {
			const doc = getActiveDocument(s)
			const pages = getEffectiveArtboards(doc)
			const activePage = pages.find((p) => p.id === doc.activeArtboardId) ?? pages[0]
			const spec = createDefaultTableSpec(opts?.spec)
			const dims = computeTableDimensions(spec)
			const scene = buildVectorSceneFromTableSpec(spec)
			const svgMarkup = serializeVectorSceneToSvg(scene)
			const x = Math.round(
				opts?.x ??
					(activePage
						? activePage.x + (activePage.width - dims.width) * 0.5
						: (doc.width - dims.width) * 0.5)
			)
			const y = Math.round(
				opts?.y ??
					(activePage
						? activePage.y + (activePage.height - dims.height) * 0.42
						: (doc.height - dims.height) * 0.42)
			)
			const newLayer: Layer = {
				id: layerId,
				name: opts?.name ?? 'Editorial Table',
				kind: 'svg',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				x,
				y,
				width: dims.width,
				height: dims.height,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: 0.5,
				svgMarkup,
				vectorScene: scene,
				tableSpec: spec,
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {}
			}
			return {
				...updateActiveDoc(s, (d) =>
					pushDocHistory(
						{
							...d,
							layers: [...d.layers, newLayer],
							selectedLayerId: layerId,
							modifiedAt: Date.now()
						},
						'New Editorial Table',
						'layer'
					)
				),
				selectedLayerIds: [layerId],
				tableEditorPanelOpen: true
			}
		})
		return layerId
	},

	updateEditorialTableSpec: (layerId, nextSpec, commit = true) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const dims = computeTableDimensions(nextSpec)
				const scene = buildVectorSceneFromTableSpec(nextSpec)
				const svgMarkup = serializeVectorSceneToSvg(scene)
				const layers = d.layers.map((l) =>
					l.id === layerId
						? {
								...l,
								width: dims.width,
								height: dims.height,
								tableSpec: nextSpec,
								vectorScene: scene,
								svgMarkup
							}
						: l
				)
				const nextDoc = { ...d, layers, modifiedAt: Date.now() }
				return commit ? pushDocHistory(nextDoc, 'Edit Editorial Table', 'layer') : nextDoc
			})
		),

	updateCmykSoftProof: (patch) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				const prev = getEffectivePrintSettings(d)
				const nextCmyk = { ...prev.cmykSoftProof, ...patch }
				return {
					...d,
					printSettings: { ...prev, cmykSoftProof: nextCmyk },
					modifiedAt: Date.now()
				}
			})
		),

	applyPreflightQuickFix: (issue) =>
		set((s) => {
			const doc = getActiveDocument(s)
			const fix = issue.quickFix
			if (!fix) return {}

			if (fix.kind === 'spawn-story-continuation' && issue.layerId) {
				const src = doc.layers.find((l) => l.id === issue.layerId)
				if (!src?.storyFrame) return {}
				const newId = makeId('layer')
				const nextStories = (doc.stories ?? []).map((st) =>
					st.id === src.storyFrame!.storyId
						? { ...st, frameLayerIds: [...st.frameLayerIds, newId] }
						: st
				)
				const nextLayer: Layer = {
					id: newId,
					name: `${src.name} (Cont.)`,
					kind: 'text',
					visible: true,
					locked: false,
					opacity: 1,
					blendMode: 'normal',
					x: Math.round(src.x + src.width * Math.abs(src.scaleX || 1) + 48),
					y: src.y,
					width: Math.max(src.width, 320),
					height: Math.max(src.height, 260),
					scaleX: 1,
					scaleY: 1,
					rotation: 0,
					zDepth: 0.5,
					maskInverted: false,
					maskFeather: 0,
					storyFrame: { ...src.storyFrame },
					adjustments: { ...DEFAULT_ADJUSTMENTS },
					perception: {}
				}
				return {
					...updateActiveDoc(s, (d) =>
						pushDocHistory(
							{
								...d,
								layers: [...d.layers, nextLayer],
								stories: nextStories,
								selectedLayerId: newId,
								modifiedAt: Date.now()
							},
							'Preflight Fix: Add Linked Story Frame',
							'text'
						)
					),
					selectedLayerIds: [newId],
					toast: { id: Date.now(), message: 'Added linked continuation frame', tone: 'success' }
				}
			}

			if (fix.kind === 'extend-to-bleed' && issue.layerId) {
				const target = doc.layers.find((l) => l.id === issue.layerId)
				const pages = getEffectiveArtboards(doc)
				const page = pages.find((p) => p.id === issue.pageId) ?? pages[0]
				if (!target || !page) return {}
				const ps = getEffectivePrintSettings(doc)
				const dpi = safeDocDpi(doc.dpi)
				const bT = Math.ceil(mmToPx(ps.bleedMm.top, dpi))
				const bB = Math.ceil(mmToPx(ps.bleedMm.bottom, dpi))
				const bIn = Math.ceil(mmToPx(ps.bleedMm.inside, dpi))
				const bOut = Math.ceil(mmToPx(ps.bleedMm.outside, dpi))
				const isLeft = ps.facingPages && page.pageSide === 'left'
				const reqL = isLeft ? bOut : ps.facingPages ? 0 : bIn
				const reqR = isLeft ? 0 : bOut
				const safePx = mmToPx(2, dpi)

				const absSx = Math.max(0.01, Math.abs(target.scaleX || 1))
				const absSy = Math.max(0.01, Math.abs(target.scaleY || 1))
				let x0 = target.x
				let y0 = target.y
				let x1 = target.x + target.width * absSx
				let y1 = target.y + target.height * absSy

				if (reqL > 1 && x0 > page.x - reqL && x0 <= page.x + safePx) x0 = page.x - reqL
				if (reqR > 1 && x1 < page.x + page.width + reqR && x1 >= page.x + page.width - safePx) {
					x1 = page.x + page.width + reqR
				}
				if (bT > 1 && y0 > page.y - bT && y0 <= page.y + safePx) y0 = page.y - bT
				if (bB > 1 && y1 < page.y + page.height + bB && y1 >= page.y + page.height - safePx) {
					y1 = page.y + page.height + bB
				}

				const nextW = Math.max(16, Math.round(x1 - x0))
				const nextH = Math.max(16, Math.round(y1 - y0))
				const patch: Partial<Layer> = target.frameSpec
					? {
							x: Math.round(x0),
							y: Math.round(y0),
							width: nextW,
							height: nextH,
							scaleX: 1,
							scaleY: 1
						}
					: {
							x: Math.round(x0),
							y: Math.round(y0),
							scaleX: (target.scaleX < 0 ? -1 : 1) * (nextW / Math.max(1, target.width)),
							scaleY: (target.scaleY < 0 ? -1 : 1) * (nextH / Math.max(1, target.height))
						}
				return {
					...updateActiveDoc(s, (d) =>
						pushDocHistory(
							{
								...d,
								layers: d.layers.map((l) => (l.id === target.id ? { ...l, ...patch } : l)),
								modifiedAt: Date.now()
							},
							'Preflight Fix: Extend to Bleed',
							'layer'
						)
					),
					toast: { id: Date.now(), message: `Extended "${target.name}" to bleed`, tone: 'success' }
				}
			}

			if (fix.kind === 'snap-swatch-gamut' && issue.swatchId && issue.suggestedHex) {
				const nextHex = issue.suggestedHex
				return {
					...updateActiveDoc(s, (d) =>
						pushDocHistory(
							{
								...d,
								brandKit: {
									...d.brandKit,
									swatches: d.brandKit.swatches.map((sw) =>
										sw.id === issue.swatchId ? { ...sw, hex: nextHex } : sw
									)
								},
								modifiedAt: Date.now()
							},
							'Preflight Fix: Snap Swatch to CMYK Gamut',
							'layer'
						)
					),
					toast: {
						id: Date.now(),
						message: `Snapped swatch to ${nextHex.toUpperCase()}`,
						tone: 'success'
					}
				}
			}

			return {}
		}),

	// --- M4 CSV/JSON Data Merge ---

	dataMergePanelOpen: false,

	setDataMergePanelOpen: (dataMergePanelOpen) => set({ dataMergePanelOpen }),

	setDocumentDataMerge: (spec) =>
		set((s) =>
			updateActiveDoc(s, (d) => ({
				...d,
				dataMerge: spec,
				modifiedAt: Date.now()
			}))
		),

	stepDataMergePreviewIndex: (index) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				if (!d.dataMerge || d.dataMerge.records.length === 0) return d
				const clamped = Math.max(0, Math.min(d.dataMerge.records.length - 1, Math.floor(index)))
				return {
					...d,
					dataMerge: { ...d.dataMerge, previewRecordIndex: clamped, previewEnabled: true },
					modifiedAt: Date.now()
				}
			})
		),

	toggleDataMergePreview: (enabled) =>
		set((s) =>
			updateActiveDoc(s, (d) => {
				if (!d.dataMerge) return d
				return {
					...d,
					dataMerge: { ...d.dataMerge, previewEnabled: enabled },
					modifiedAt: Date.now()
				}
			})
		),

	generateMergedDocumentFromRecords: (layout, imageAssets) =>
		set((s) => {
			const doc = getActiveDocument(s)
			if (!doc.dataMerge || doc.dataMerge.records.length === 0) return {}
			const rawMerged = generateMergedMultiPageDocument(doc, { layout, imageAssets })
			const merged: StudioDocument = {
				...rawMerged,
				timeline: ensureDocumentTimeline(rawMerged),
				snapshots: ensureInitialSnapshot(rawMerged.snapshots, snapshotFromDoc(rawMerged))
			}
			const nextDocs = [...s.documents, merged]
			return {
				documents: nextDocs,
				activeDocId: merged.id,
				selectedLayerIds: merged.selectedLayerId ? [merged.selectedLayerId] : [],
				viewportLayout: syncLayoutWithDocuments(
					s.viewportLayout,
					nextDocs.map((d) => d.id),
					merged.id
				),
				fitRequestSeq: s.fitRequestSeq + 1,
				dataMergePanelOpen: false,
				toast: {
					id: Date.now(),
					message: `Generated ${merged.artboards?.length ?? 1}-page merged document`,
					tone: 'success'
				}
			}
		})
})
