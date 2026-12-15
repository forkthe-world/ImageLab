// Floating Layers Panel
// ---------------------
// Description: Resizable left-docked layer stack with top Blend/Opacity bar, collapsible search/filter,
// eye-scrubbing, dedicated mask thumbnails, drag-and-drop reordering, group rename, and compact action dock.

import {
	ChevronUp,
	Grid,
	ImagePlus,
	Layers,
	Plus,
	Scissors,
	Search,
	Shapes,
	Sparkles,
	Type,
	X
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { strToU8 } from 'fflate'
import { dataUrlToBytes } from '../../lib/container'
import { renderGradientToCanvas } from '../../lib/fillEngine'
import { useT } from '../../lib/i18n'
import { getLayerTypeInfo } from '../../lib/layerClassification'
import { filterLayers, type LayerFilterCriteria } from '../../lib/layerFilter'
import { normalizeSelectedIds } from '../../lib/layerSelection'
import { fileToDataUrl, measureImageDataUrl, saveBytesWithPicker } from '../../lib/localFiles'
import { capturePatternFromLayer } from '../../lib/patternLibrary'
import { renderProceduralSvgMarkup } from '../../lib/proceduralSvg'
import { countSmartSourceInstances } from '../../lib/smartContainer'
import { renderTextToCanvas } from '../../lib/webgl/compositor'
import type { BlendMode, Layer } from '../../lib/types'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { LayerContextMenu } from './layers/LayerContextMenu'
import { LayerGroupHeader } from './layers/LayerGroupHeader'
import { BLEND_MODES, TAG_SWATCH_HEX } from './layers/layerPanelConstants'
import { LayerRow } from './layers/LayerRow'
import { AtelierIconImg, LayerActionIcon } from './StudioIcons'
import { StudioSlider } from './StudioSlider'
import { getActiveCompositor } from './Viewport'

const EMPTY_FILTER: LayerFilterCriteria = {
	query: '',
	kind: 'all',
	mapsOnly: false,
	colorTag: 'any'
}

export function LayersPanel() {
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const settings = useStudioStore((s) => s.settings)

	const selectLayer = useStudioStore((s) => s.selectLayer)
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)
	const toggleLayerSelection = useStudioStore((s) => s.toggleLayerSelection)
	const selectLayerRange = useStudioStore((s) => s.selectLayerRange)
	const updateLayersBatch = useStudioStore((s) => s.updateLayersBatch)
	const deleteLayers = useStudioStore((s) => s.deleteLayers)
	const duplicateLayers = useStudioStore((s) => s.duplicateLayers)
	const flipLayers = useStudioStore((s) => s.flipLayers)
	const centerLayers = useStudioStore((s) => s.centerLayers)
	const reorderLayersToTarget = useStudioStore((s) => s.reorderLayersToTarget)
	const addBlankPaintLayer = useStudioStore((s) => s.addBlankPaintLayer)
	const addAdjustmentLayer = useStudioStore((s) => s.addAdjustmentLayer)
	const extractAdjustmentsToLayer = useStudioStore((s) => s.extractAdjustmentsToLayer)
	const addAiGuideLayer = useStudioStore((s) => s.addAiGuideLayer)
	const toggleLayerAiGuide = useStudioStore((s) => s.toggleLayerAiGuide)
	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const addTextLayer = useStudioStore((s) => s.addTextLayer)
	const addRasterLayer = useStudioStore((s) => s.addRasterLayer)
	const setProceduralDialogOpen = useStudioStore((s) => s.setProceduralDialogOpen)
	const setPatternDialogOpen = useStudioStore((s) => s.setPatternDialogOpen)
	const saveCustomPatternSwatch = useStudioStore((s) => s.saveCustomPatternSwatch)
	const updateLayer = useStudioStore((s) => s.updateLayer)
	const deleteLayer = useStudioStore((s) => s.deleteLayer)
	const duplicateLayer = useStudioStore((s) => s.duplicateLayer)
	const soloLayer = useStudioStore((s) => s.soloLayer)
	const flipLayer = useStudioStore((s) => s.flipLayer)
	const centerLayer = useStudioStore((s) => s.centerLayer)
	const flattenVisibleLayers = useStudioStore((s) => s.flattenVisibleLayers)
	const stampVisibleLayer = useStudioStore((s) => s.stampVisibleLayer)
	const mergeLayerDown = useStudioStore((s) => s.mergeLayerDown)
	const mergeSelectedLayers = useStudioStore((s) => s.mergeSelectedLayers)
	const convertLayerType = useStudioStore((s) => s.convertLayerType)
	const openConvertLayerDialog = useStudioStore((s) => s.openConvertLayerDialog)
	const wrapLayersInSmartContainer = useStudioStore((s) => s.wrapLayersInSmartContainer)
	const enterSmartContainer = useStudioStore((s) => s.enterSmartContainer)
	const unpackSmartContainer = useStudioStore((s) => s.unpackSmartContainer)
	const makeSmartInstanceIndependent = useStudioStore((s) => s.makeSmartInstanceIndependent)
	const setLayerSampling = useStudioStore((s) => s.setLayerSampling)
	const toggleLayerClip = useStudioStore((s) => s.toggleLayerClip)
	const toggleLayerAlphaLock = useStudioStore((s) => s.toggleLayerAlphaLock)
	const setLayerColorTag = useStudioStore((s) => s.setLayerColorTag)
	const groupSelectedLayers = useStudioStore((s) => s.groupSelectedLayers)
	const ungroupLayers = useStudioStore((s) => s.ungroupLayers)
	const updateGroup = useStudioStore((s) => s.updateGroup)
	const toggleGroupCollapsed = useStudioStore((s) => s.toggleGroupCollapsed)
	const clearLayerMask = useStudioStore((s) => s.clearLayerMask)
	const invertLayerMask = useStudioStore((s) => s.invertLayerMask)
	const addLayerMask = useStudioStore((s) => s.addLayerMask)
	const toggleLayerMaskDisabled = useStudioStore((s) => s.toggleLayerMaskDisabled)
	const fillLayerMask = useStudioStore((s) => s.fillLayerMask)
	const applyLayerMask = useStudioStore((s) => s.applyLayerMask)
	const loadMaskAsSelection = useStudioStore((s) => s.loadMaskAsSelection)
	const layerEditTarget = useStudioStore((s) => s.layerEditTarget)
	const setLayerEditTarget = useStudioStore((s) => s.setLayerEditTarget)
	const activeSelection = useStudioStore((s) => s.activeSelection)
	const reorderLayerByIndex = useStudioStore((s) => s.reorderLayerByIndex)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const addReference = useStudioStore((s) => s.addReference)
	const showToast = useStudioStore((s) => s.showToast)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const setInspectorTab = useStudioStore((s) => s.setInspectorTab)
	const setRightPanelOpen = useStudioStore((s) => s.setRightPanelOpen)
	const setFocusedLayerModule = useStudioStore((s) => s.setFocusedLayerModule)
	const setActiveOpCard = useStudioStore((s) => s.setActiveOpCard)
	const viewChannel = useStudioStore((s) => s.viewChannel)
	const toggleInspectChannel = useStudioStore((s) => s.toggleInspectChannel)
	const autoAlignLayerToReference = useStudioStore((s) => s.autoAlignLayerToReference)
	const copyPerceptionMaps = useStudioStore((s) => s.copyPerceptionMaps)

	const [filterOpen, setFilterOpen] = useState(false)
	const [renamingId, setRenamingId] = useState<string | null>(null)
	const [renameText, setRenameText] = useState('')
	const [dragDisplayIdx, setDragDisplayIdx] = useState<number | null>(null)
	const [dragLayerId, setDragLayerId] = useState<string | null>(null)
	const [dropTarget, setDropTarget] = useState<{ idx: number; pos: 'above' | 'below' } | null>(null)
	const [ctxMenu, setCtxMenu] = useState<{ layerId: string; x: number; y: number } | null>(null)
	const [footerMenu, setFooterMenu] = useState<{
		kind: 'add' | 'ai'
		left: number
		bottom: number
	} | null>(null)
	const [filter, setFilter] = useState<LayerFilterCriteria>(EMPTY_FILTER)

	const asideRef = useRef<HTMLDivElement>(null)
	const importRef = useRef<HTMLInputElement>(null)
	const footerMenuRef = useRef<HTMLDivElement>(null)
	const eyeScrubRef = useRef<{ targetVisible: boolean; visited: Set<string> } | null>(null)

	useEffect(() => {
		if (!footerMenu) return
		const onDown = (e: PointerEvent) => {
			const target = e.target as HTMLElement | null
			if (footerMenuRef.current?.contains(target)) return
			if (target?.closest?.('[data-footer-menu-trigger]')) return
			setFooterMenu(null)
		}
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') setFooterMenu(null)
		}
		window.addEventListener('pointerdown', onDown, true)
		window.addEventListener('keydown', onKey)
		return () => {
			window.removeEventListener('pointerdown', onDown, true)
			window.removeEventListener('keydown', onKey)
		}
	}, [footerMenu])

	const toggleFooterMenu = (kind: 'add' | 'ai', triggerEl: HTMLElement) => {
		setCtxMenu(null)
		setFooterMenu((prev) => {
			if (prev?.kind === kind) return null
			const rect = triggerEl.getBoundingClientRect()
			const menuW = kind === 'add' ? 184 : 176
			const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
			const vh = typeof window !== 'undefined' ? window.innerHeight : 800
			const idealLeft = kind === 'ai' ? rect.right - menuW : rect.left
			const left = Math.max(8, Math.min(idealLeft, vw - menuW - 8))
			const bottom = Math.max(8, vh - rect.top + 6)
			return { kind, left, bottom }
		})
	}

	useEffect(() => {
		const finishScrub = () => {
			if (!eyeScrubRef.current) return
			eyeScrubRef.current = null
		}
		window.addEventListener('pointerup', finishScrub)
		window.addEventListener('pointercancel', finishScrub)
		return () => {
			window.removeEventListener('pointerup', finishScrub)
			window.removeEventListener('pointercancel', finishScrub)
		}
	}, [])

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)
	const selectedSet = new Set(selectedIds)
	const isFiltered =
		filter.query.trim().length > 0 ||
		filter.kind !== 'all' ||
		filter.mapsOnly ||
		filter.colorTag !== 'any'
	const displayLayers = [...filterLayers(activeDoc.layers, filter)].reverse()
	const len = activeDoc.layers.length

	const handleImport = async (files: FileList | null) => {
		if (!files) return
		for (const file of Array.from(files)) {
			if (!file.type.startsWith('image/')) continue
			const dataUrl = await fileToDataUrl(file)
			const dims = await measureImageDataUrl(dataUrl)
			addRasterLayer({
				name: file.name,
				srcDataUrl: dataUrl,
				width: dims.width,
				height: dims.height
			})
		}
	}

	const runQuickAction = (action: 'explode' | 'cutout') => {
		void executeAiAction({
			action,
			prompt:
				action === 'explode'
					? 'Decompose this image into cleanly separated background and foreground layers.'
					: 'the main foreground subject',
			resolution: settings.defaultResolution,
			aspectRatio: activeDoc.aspectRatio,
			transparent: true,
			effort: settings.defaultEffort,
			webSearch: false,
			continueConversation: false,
			bytePreserveMask: true,
			layerCount: 3
		})
	}

	const handleDropOnRow = (targetDisplayIdx: number) => {
		if (dragDisplayIdx === null || !dropTarget) return
		const targetLayer = displayLayers[targetDisplayIdx]
		if (targetLayer && dragLayerId && selectedIds.length > 1 && selectedSet.has(dragLayerId)) {
			reorderLayersToTarget(selectedIds, targetLayer.id, dropTarget.pos)
			setDragDisplayIdx(null)
			setDragLayerId(null)
			setDropTarget(null)
			return
		}
		const fromModelIdx = len - 1 - dragDisplayIdx
		const rawInsertDisplay = dropTarget.pos === 'above' ? targetDisplayIdx : targetDisplayIdx + 1
		let toModelIdx = len - rawInsertDisplay
		if (fromModelIdx < toModelIdx) toModelIdx -= 1
		toModelIdx = Math.max(0, Math.min(len - 1, toModelIdx))
		if (fromModelIdx !== toModelIdx) {
			reorderLayerByIndex(fromModelIdx, toModelIdx)
		}
		setDragDisplayIdx(null)
		setDragLayerId(null)
		setDropTarget(null)
	}

	const batchPatchSelected = (
		patch: Partial<Layer>,
		recordHistory = false,
		label = 'Edit Layers'
	) => {
		const patches: Record<string, Partial<Layer>> = {}
		for (const id of selectedIds) patches[id] = patch
		updateLayersBatch(patches, recordHistory, label)
	}

	const ctxLayer = ctxMenu ? activeDoc.layers.find((l) => l.id === ctxMenu.layerId) : null
	const multiCtx = Boolean(ctxLayer && selectedIds.length > 1 && selectedSet.has(ctxLayer.id))
	const alignPair: { layerId: string; refLayerId: string; label: string } | null = (() => {
		if (!ctxLayer) return null
		if (multiCtx && selectedIds.length === 2) {
			const ordered = activeDoc.layers.filter((l) => selectedSet.has(l.id))
			if (ordered.length === 2 && ordered[0]?.srcDataUrl && ordered[1]?.srcDataUrl) {
				return {
					layerId: ordered[1].id,
					refLayerId: ordered[0].id,
					label: t('alignSelectedToLower')
				}
			}
		} else if (ctxLayer.srcDataUrl && !multiCtx) {
			const idx = activeDoc.layers.findIndex((l) => l.id === ctxLayer.id)
			for (let i = idx - 1; i >= 0; i--) {
				const below = activeDoc.layers[i]
				if (below?.srcDataUrl) {
					return {
						layerId: ctxLayer.id,
						refLayerId: below.id,
						label: t('alignToLayerBelow')
					}
				}
			}
		}
		return null
	})()
	const copyMapsAction: { fromId: string; toIds: string[]; label: string } | null = (() => {
		if (!ctxLayer) return null
		const hasMaps = (l: typeof ctxLayer) =>
			Boolean(
				l.perception.normalDataUrl || l.perception.depthDataUrl || l.perception.segmentationDataUrl
			)
		if (multiCtx && selectedIds.length >= 2) {
			const ordered = activeDoc.layers.filter((l) => selectedSet.has(l.id))
			const lower = ordered[0]
			const targets = ordered.slice(1).filter((l) => Boolean(l.srcDataUrl))
			if (lower && hasMaps(lower) && targets.length > 0) {
				return {
					fromId: lower.id,
					toIds: targets.map((l) => l.id),
					label: t('copyMapsFromLower')
				}
			}
		} else if (!multiCtx && hasMaps(ctxLayer)) {
			const targets = activeDoc.layers.filter(
				(l) => l.id !== ctxLayer.id && l.visible && Boolean(l.srcDataUrl)
			)
			if (targets.length > 0) {
				return {
					fromId: ctxLayer.id,
					toIds: targets.map((l) => l.id),
					label: t('copyMapsToVisible')
				}
			}
		}
		return null
	})()

	const asideBox = asideRef.current?.getBoundingClientRect()
	const groupCounts = new Map<string, number>()
	for (const l of activeDoc.layers) {
		if (l.groupId) groupCounts.set(l.groupId, (groupCounts.get(l.groupId) ?? 0) + 1)
	}

	return (
		<div
			ref={asideRef}
			aria-label={t('layersTitle')}
			className="relative flex h-full min-h-0 w-full flex-col overflow-hidden text-xs select-none"
		>
			{/* Compact Controls Header: Blend/Opacity + Search Filter */}
			<div className="ds-compact-bar border-border-subtle bg-toolbar flex h-[26px] shrink-0 items-center gap-1.5 border-b px-1.5">
				{selectedLayer ? (
					<>
						<select
							id="layers-blend-mode"
							name="layerBlendMode"
							aria-label={t('blendMode')}
							value={selectedLayer.blendMode}
							onChange={(e) => {
								const blendMode = e.target.value as BlendMode
								if (selectedIds.length > 1) batchPatchSelected({ blendMode }, true, 'Blend')
								else updateLayer(selectedLayer.id, { blendMode }, true, 'Blend')
							}}
							className="bg-surface border-border-subtle h-[20px] w-[82px] shrink-0 rounded border px-1.5 py-0 text-[10.5px]"
						>
							{BLEND_MODES.map((m) => (
								<option key={m} value={m}>
									{m}
								</option>
							))}
						</select>
						<div className="min-w-0 flex-1">
							<StudioSlider
								label=""
								ariaLabel={t('opacity')}
								value={selectedLayer.opacity}
								defaultValue={1}
								min={0}
								max={1}
								step={0.01}
								displayScale={100}
								decimals={0}
								unit="%"
								onChange={(opacity) => {
									if (selectedIds.length > 1) batchPatchSelected({ opacity })
									else updateLayer(selectedLayer.id, { opacity })
								}}
								onCommit={() => commitHistory('Layer Opacity', 'layer')}
								className="flex items-center gap-1.5 text-[10.5px]"
								readoutClassName="font-mono-num w-8 shrink-0 text-right text-[10.5px]"
							/>
						</div>
					</>
				) : (
					<span className="text-ink-faint flex-1 text-[10.5px]">
						{len} {len === 1 ? t('layersCountSingular') : t('layersCountPlural')}
					</span>
				)}
				{selectedIds.length > 1 && (
					<button
						type="button"
						onClick={() => selectLayer(activeDoc.selectedLayerId)}
						title="Click to select primary layer only"
						className="bg-accent-soft text-accent flex h-[18px] shrink-0 items-center rounded px-1.5 text-[10px] font-medium"
					>
						{selectedIds.length}
					</button>
				)}
				<button
					type="button"
					onClick={() => setFilterOpen((o) => !o)}
					aria-expanded={filterOpen || isFiltered}
					title="Search & filter layers"
					className={`hover:bg-hover relative flex h-5 w-5 shrink-0 items-center justify-center rounded ${
						filterOpen || isFiltered ? 'bg-accent-soft text-accent' : 'text-ink-muted'
					}`}
				>
					<Search className="h-3 w-3" aria-hidden="true" />
					{isFiltered && (
						<span className="bg-accent absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full" />
					)}
				</button>
			</div>

			{/* Collapsible Search & Filter Bar */}
			{(filterOpen || isFiltered) && (
				<div className="border-border-subtle space-y-1 border-b px-1.5 py-1.5">
					<div className="flex items-center gap-1">
						<input
							id="layers-search-input"
							name="layerSearch"
							type="search"
							value={filter.query}
							onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
							placeholder={t('layerSearchPlaceholder')}
							aria-label={t('layerSearchPlaceholder')}
							className="bg-well border-border-subtle min-w-0 flex-1 rounded border px-2 py-0.5 text-[11px]"
						/>
						{isFiltered && (
							<button
								type="button"
								title="Clear filters"
								onClick={() => setFilter(EMPTY_FILTER)}
								className="hover:bg-hover text-ink-muted rounded p-1"
							>
								<X className="h-3 w-3" aria-hidden="true" />
							</button>
						)}
					</div>
					<div className="flex items-center justify-between gap-1 text-[10px]">
						<div className="flex items-center gap-0.5">
							<button
								type="button"
								aria-pressed={filter.kind === 'all'}
								onClick={() => setFilter((f) => ({ ...f, kind: 'all' }))}
								className={`rounded px-1.5 py-0.5 whitespace-nowrap ${
									filter.kind === 'all'
										? 'bg-accent-soft text-accent font-medium'
										: 'text-ink-muted hover:bg-hover'
								}`}
							>
								{t('filterAll')}
							</button>
							<button
								type="button"
								title="Image layers"
								aria-label="Image layers"
								aria-pressed={filter.kind === 'raster'}
								onClick={() => setFilter((f) => ({ ...f, kind: 'raster' }))}
								className={`flex items-center justify-center rounded px-1.5 py-0.5 whitespace-nowrap ${
									filter.kind === 'raster'
										? 'bg-accent-soft text-accent font-medium'
										: 'text-ink-muted hover:bg-hover'
								}`}
							>
								<AtelierIconImg name="filter-image" className="h-3.5 w-3.5" />
							</button>
							<button
								type="button"
								title="Text layers"
								aria-label="Text layers"
								aria-pressed={filter.kind === 'text'}
								onClick={() => setFilter((f) => ({ ...f, kind: 'text' }))}
								className={`flex items-center justify-center rounded px-1.5 py-0.5 whitespace-nowrap ${
									filter.kind === 'text'
										? 'bg-accent-soft text-accent font-medium'
										: 'text-ink-muted hover:bg-hover'
								}`}
							>
								<AtelierIconImg name="text" className="h-3.5 w-3.5" />
							</button>
							<button
								type="button"
								title={t('filterMaps')}
								aria-label={t('filterMaps')}
								aria-pressed={filter.mapsOnly}
								onClick={() => setFilter((f) => ({ ...f, mapsOnly: !f.mapsOnly }))}
								className={`flex items-center justify-center rounded px-1.5 py-0.5 whitespace-nowrap ${
									filter.mapsOnly
										? 'bg-accent-soft text-accent font-medium'
										: 'text-ink-muted hover:bg-hover'
								}`}
							>
								<AtelierIconImg name="ai-perception" className="h-3.5 w-3.5" />
							</button>
						</div>
						<div className="flex items-center gap-1">
							{(['copper', 'amber', 'sage', 'slate', 'crimson'] as const).map((tag) => (
								<button
									key={tag}
									type="button"
									title={`Filter: ${tag}`}
									aria-pressed={filter.colorTag === tag}
									onClick={() =>
										setFilter((f) => ({ ...f, colorTag: f.colorTag === tag ? 'any' : tag }))
									}
									style={{ backgroundColor: TAG_SWATCH_HEX[tag] }}
									className={`h-2.5 w-2.5 rounded-full transition-transform ${
										filter.colorTag === tag
											? 'ring-ink scale-125 ring-1'
											: 'opacity-70 hover:opacity-100'
									}`}
								/>
							))}
						</div>
					</div>
				</div>
			)}

			{/* Layer Stack */}
			<div className="flex-1 overflow-y-auto p-1.5">
				{len === 0 ? (
					<div className="text-ink-muted flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
						<p className="text-[11px]">{t('layersEmpty')}</p>
						<div className="flex flex-wrap justify-center gap-1">
							<button
								type="button"
								onClick={addBlankPaintLayer}
								className="ds-btn ds-btn-secondary h-7 px-2 text-[11px]"
							>
								{`+ ${t('colorTargetBrush')}`}
							</button>
							<button
								type="button"
								onClick={() => addTextLayer('IMAGELAB')}
								className="ds-btn ds-btn-secondary h-7 px-2 text-[11px]"
							>
								{t('optAddText')}
							</button>
							<button
								type="button"
								onClick={() => importRef.current?.click()}
								className="ds-btn ds-btn-secondary h-7 px-2 text-[11px]"
							>
								{t('importImage')}
							</button>
						</div>
					</div>
				) : displayLayers.length === 0 && isFiltered ? (
					<div className="text-ink-muted flex flex-col items-center justify-center gap-2 p-4 text-center">
						<p className="text-[11px]">No matching layers</p>
						<button
							type="button"
							onClick={() => setFilter(EMPTY_FILTER)}
							className="ds-btn ds-btn-secondary h-6 px-2 text-[10px]"
						>
							Clear filters
						</button>
					</div>
				) : (
					(() => {
						const renderedGroupHeaders = new Set<string>()
						const groupById = new Map((activeDoc.groups ?? []).map((g) => [g.id, g]))
						return displayLayers.map((layer, dIdx) => {
							const grp = layer.groupId ? groupById.get(layer.groupId) : undefined
							const isFirstOfGroup = Boolean(grp && !renderedGroupHeaders.has(grp.id))
							if (grp) renderedGroupHeaders.add(grp.id)
							const hiddenByCollapse = Boolean(grp?.collapsed && !isFiltered)

							const isSel = layer.id === activeDoc.selectedLayerId
							const isInSelection = selectedSet.has(layer.id)
							const isDragging =
								dragDisplayIdx === dIdx ||
								Boolean(
									dragLayerId &&
									selectedIds.length > 1 &&
									selectedSet.has(dragLayerId) &&
									isInSelection
								)

							return (
								<div key={layer.id} className="relative">
									{isFirstOfGroup && grp && (
										<LayerGroupHeader
											group={grp}
											childCount={groupCounts.get(grp.id) ?? 0}
											onToggleCollapsed={() => toggleGroupCollapsed(grp.id)}
											onToggleVisible={() => updateGroup(grp.id, { visible: !grp.visible }, false)}
											onToggleLocked={() => updateGroup(grp.id, { locked: !grp.locked }, false)}
											onRename={(name) => updateGroup(grp.id, { name })}
											onUngroup={() => ungroupLayers(grp.id)}
											ungroupLabel={t('ungroup')}
										/>
									)}
									{!hiddenByCollapse && (
										<LayerRow
											layer={layer}
											isSel={isSel}
											isEditingMask={
												isSel && layerEditTarget === 'mask' && Boolean(layer.maskDataUrl)
											}
											isInSelection={isInSelection}
											isDragging={isDragging}
											isFiltered={isFiltered}
											isRenaming={renamingId === layer.id}
											renameText={renameText}
											showTopLine={dropTarget?.idx === dIdx && dropTarget.pos === 'above'}
											showBotLine={dropTarget?.idx === dIdx && dropTarget.pos === 'below'}
											viewChannel={viewChannel}
											inGroup={Boolean(grp)}
											smartLinkedCount={
												layer.kind === 'smart' && layer.smartSourceId
													? countSmartSourceInstances(
															activeDoc.layers,
															layer.smartSourceId,
															activeDoc.smartSources
														)
													: 0
											}
											clipTitle={`${t('unclipLayer')} (Alt+Click)`}
											alphaLockTitle={t('alphaLock')}
											actionsTitle={t('layerActions')}
											onRenameChange={setRenameText}
											onStartRename={() => {
												setRenamingId(layer.id)
												setRenameText(layer.name)
											}}
											onCommitRename={() => {
												updateLayer(layer.id, { name: renameText.trim() || layer.name })
												setRenamingId(null)
											}}
											onCancelRename={() => setRenamingId(null)}
											onSelectClick={(e) => {
												setCtxMenu(null)
												if (e.altKey) {
													toggleLayerClip(layer.id)
													return
												}
												if (e.shiftKey) selectLayerRange(layer.id)
												else if (e.ctrlKey || e.metaKey) toggleLayerSelection(layer.id)
												else selectLayer(layer.id)
											}}
											onContextMenu={(e) => {
												e.preventDefault()
												if (!selectedSet.has(layer.id)) selectLayer(layer.id)
												setCtxMenu({
													layerId: layer.id,
													x: e.clientX,
													y: e.clientY
												})
											}}
											onKeyDown={(e) => {
												if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
													e.preventDefault()
													if (!selectedSet.has(layer.id)) selectLayer(layer.id)
													const rowRect = e.currentTarget.getBoundingClientRect()
													setCtxMenu({
														layerId: layer.id,
														x: rowRect.left + 32,
														y: rowRect.bottom
													})
												}
											}}
											onDragStart={(e) => {
												setDragDisplayIdx(dIdx)
												setDragLayerId(layer.id)
												e.dataTransfer.effectAllowed = 'copyMove'
												e.dataTransfer.setData('application/x-imagelab-layer', layer.id)
												e.dataTransfer.setData('application/x-imagelab-source-doc', activeDoc.id)
												e.dataTransfer.setData('text/plain', layer.id)
											}}
											onDragOver={(e) => {
												if (dragDisplayIdx === null) return
												e.preventDefault()
												e.stopPropagation()
												e.dataTransfer.dropEffect = 'move'
												const rect = e.currentTarget.getBoundingClientRect()
												const pos = e.clientY - rect.top < rect.height * 0.5 ? 'above' : 'below'
												setDropTarget({ idx: dIdx, pos })
											}}
											onDrop={(e) => {
												if (dragDisplayIdx === null) return
												e.preventDefault()
												e.stopPropagation()
												handleDropOnRow(dIdx)
											}}
											onDragEnd={() => {
												setDragDisplayIdx(null)
												setDragLayerId(null)
												setDropTarget(null)
											}}
											onToggleClip={() => toggleLayerClip(layer.id)}
											onToggleAlphaLock={() => toggleLayerAlphaLock(layer.id)}
											onSelectContentThumb={() => {
												setCtxMenu(null)
												setLayerEditTarget('content', layer.id)
											}}
											onEnterSmartContainer={() => {
												setCtxMenu(null)
												enterSmartContainer(layer.id)
											}}
											onSelectMaskThumb={(e) => {
												setCtxMenu(null)
												if (e.shiftKey) {
													toggleLayerMaskDisabled(layer.id)
													return
												}
												if (e.altKey) {
													setLayerEditTarget('mask', layer.id)
													toggleInspectChannel('mask', layer.id)
													return
												}
												if (e.ctrlKey || e.metaKey) {
													void loadMaskAsSelection(layer.id)
													return
												}
												setLayerEditTarget('mask', layer.id)
											}}
											onToggleInspectChannel={(ch) => toggleInspectChannel(ch, layer.id)}
											onOpenFxModule={(mod) => {
												selectLayer(layer.id)
												setRightPanelOpen(true)
												setInspectorTab('layer')
												setFocusedLayerModule(mod)
												setActiveOpCard(mod)
											}}
											onEyePointerDown={(e) => {
												e.stopPropagation()
												if (e.altKey) {
													soloLayer(layer.id)
													return
												}
												if (selectedIds.length > 1 && isInSelection) {
													batchPatchSelected({ visible: !layer.visible }, false, 'Visibility')
													return
												}
												const targetVisible = !layer.visible
												eyeScrubRef.current = { targetVisible, visited: new Set([layer.id]) }
												updateLayer(layer.id, { visible: targetVisible }, false, 'Visibility')
											}}
											onEyePointerEnter={() => {
												const scrub = eyeScrubRef.current
												if (!scrub || scrub.visited.has(layer.id)) return
												scrub.visited.add(layer.id)
												if (layer.visible !== scrub.targetVisible) {
													updateLayer(
														layer.id,
														{ visible: scrub.targetVisible },
														false,
														'Visibility'
													)
												}
											}}
											onToggleLock={() => {
												if (selectedIds.length > 1 && isInSelection) {
													batchPatchSelected({ locked: !layer.locked })
												} else {
													updateLayer(layer.id, { locked: !layer.locked })
												}
											}}
											onOpenMenuFromButton={(e) => {
												if (!selectedSet.has(layer.id)) selectLayer(layer.id)
												const btnRect = e.currentTarget.getBoundingClientRect()
												setCtxMenu({
													layerId: layer.id,
													x: btnRect.right - 224,
													y: btnRect.bottom + 2
												})
											}}
										/>
									)}
								</div>
							)
						})
					})()
				)}
			</div>

			{/* Layer Context Menu */}
			{ctxMenu && ctxLayer && (
				<LayerContextMenu
					layer={ctxLayer}
					x={ctxMenu.x}
					y={ctxMenu.y}
					containerWidth={asideBox?.width ?? 280}
					containerHeight={asideBox?.height ?? 560}
					multiCount={multiCtx ? selectedIds.length : 1}
					smartLinkedCount={
						ctxLayer.kind === 'smart' && ctxLayer.smartSourceId
							? countSmartSourceInstances(
									activeDoc.layers,
									ctxLayer.smartSourceId,
									activeDoc.smartSources
								)
							: 0
					}
					canMergeDown={activeDoc.layers.findIndex((l) => l.id === ctxLayer.id) > 0}
					alignPairLabel={alignPair?.label ?? null}
					copyMapsLabel={copyMapsAction?.label ?? null}
					onClose={() => setCtxMenu(null)}
					onRename={() => {
						setRenamingId(ctxLayer.id)
						setRenameText(ctxLayer.name)
						setCtxMenu(null)
					}}
					onSolo={() => {
						soloLayer(ctxLayer.id)
						setCtxMenu(null)
					}}
					onDuplicate={() => {
						if (multiCtx) duplicateLayers(selectedIds)
						else duplicateLayer(ctxLayer.id)
						setCtxMenu(null)
					}}
					onGroup={() => {
						groupSelectedLayers()
						setCtxMenu(null)
					}}
					onQuickConvert={(target) => {
						const id = ctxLayer.id
						const info = getLayerTypeInfo(ctxLayer)
						setCtxMenu(null)
						const opensTraceStudio =
							target === 'vector' &&
							(info.subtype === 'raster' ||
								info.subtype === 'pixel-art' ||
								info.subtype === 'pattern')
						if (opensTraceStudio) {
							openConvertLayerDialog(id, 'vector')
						} else {
							void convertLayerType(id, { target, outputMode: 'replace' })
						}
					}}
					onOpenConvertDialog={() => {
						const id = ctxLayer.id
						setCtxMenu(null)
						openConvertLayerDialog(id)
					}}
					onWrapSmartContainer={() => {
						const ids = multiCtx ? selectedIds : [ctxLayer.id]
						setCtxMenu(null)
						void wrapLayersInSmartContainer(ids)
					}}
					onEnterSmartContainer={() => {
						const id = ctxLayer.id
						setCtxMenu(null)
						enterSmartContainer(id)
					}}
					onUnpackSmartContainer={() => {
						const id = ctxLayer.id
						setCtxMenu(null)
						unpackSmartContainer(id)
					}}
					onMakeSmartIndependent={() => {
						const id = ctxLayer.id
						setCtxMenu(null)
						makeSmartInstanceIndependent(id)
					}}
					onTogglePixelSampling={() => {
						const isCrisp =
							ctxLayer.pixelSampling === 'nearest' ||
							(ctxLayer.pixelSampling !== 'smooth' && Boolean(ctxLayer.pixelSpec))
						setLayerSampling(ctxLayer.id, isCrisp ? 'smooth' : 'nearest')
						setCtxMenu(null)
					}}
					onToggleLock={() => {
						const nextLocked = !ctxLayer.locked
						if (multiCtx) {
							batchPatchSelected(
								{ locked: nextLocked },
								true,
								nextLocked ? 'Lock Layers' : 'Unlock Layers'
							)
						} else {
							updateLayer(
								ctxLayer.id,
								{ locked: nextLocked },
								true,
								nextLocked ? 'Lock Layer' : 'Unlock Layer'
							)
						}
						setCtxMenu(null)
					}}
					onMerge={() => {
						if (multiCtx && selectedIds.length > 1) void mergeSelectedLayers(selectedIds)
						else void mergeLayerDown(ctxLayer.id)
						setCtxMenu(null)
					}}
					onCenter={() => {
						if (multiCtx) centerLayers(selectedIds)
						else centerLayer(ctxLayer.id)
						setCtxMenu(null)
					}}
					onFlipH={() => {
						if (multiCtx) flipLayers(selectedIds, 'h')
						else flipLayer(ctxLayer.id, 'h')
						setCtxMenu(null)
					}}
					onFlipV={() => {
						if (multiCtx) flipLayers(selectedIds, 'v')
						else flipLayer(ctxLayer.id, 'v')
						setCtxMenu(null)
					}}
					onRotate90={() => {
						if (multiCtx) {
							const patches: Record<string, Partial<Layer>> = {}
							for (const id of selectedIds) {
								const l = activeDoc.layers.find((it) => it.id === id)
								if (l && !l.locked) patches[id] = { rotation: ((l.rotation || 0) + 90) % 360 }
							}
							updateLayersBatch(patches, true, 'Rotate 90°')
						} else if (!ctxLayer.locked) {
							updateLayer(
								ctxLayer.id,
								{ rotation: ((ctxLayer.rotation || 0) + 90) % 360 },
								true,
								'Rotate 90°'
							)
						}
						setCtxMenu(null)
					}}
					onAutoAlign={() => {
						if (alignPair) void autoAlignLayerToReference(alignPair.layerId, alignPair.refLayerId)
						setCtxMenu(null)
					}}
					onToggleClip={() => {
						toggleLayerClip(ctxLayer.id)
						setCtxMenu(null)
					}}
					onToggleAlphaLock={() => {
						toggleLayerAlphaLock(ctxLayer.id)
						setCtxMenu(null)
					}}
					onToggleAiGuide={() => {
						toggleLayerAiGuide(ctxLayer.id)
						setCtxMenu(null)
					}}
					onCopyMaps={() => {
						if (copyMapsAction) copyPerceptionMaps(copyMapsAction.fromId, copyMapsAction.toIds)
						setCtxMenu(null)
					}}
					onAddMaskReveal={() => {
						addLayerMask(ctxLayer.id, activeSelection ? 'selection' : 'reveal')
						setCtxMenu(null)
					}}
					onAddMaskHide={() => {
						addLayerMask(ctxLayer.id, 'hide')
						setCtxMenu(null)
					}}
					onToggleMaskDisabled={() => {
						toggleLayerMaskDisabled(ctxLayer.id)
						setCtxMenu(null)
					}}
					onInvertMask={() => {
						invertLayerMask(ctxLayer.id)
						setCtxMenu(null)
					}}
					onFillMaskWhite={() => {
						fillLayerMask(ctxLayer.id, 'white')
						setCtxMenu(null)
					}}
					onFillMaskBlack={() => {
						fillLayerMask(ctxLayer.id, 'black')
						setCtxMenu(null)
					}}
					onLoadMaskSelection={() => {
						void loadMaskAsSelection(ctxLayer.id)
						setCtxMenu(null)
					}}
					onApplyMask={() => {
						void applyLayerMask(ctxLayer.id)
						setCtxMenu(null)
					}}
					onClearMask={() => {
						clearLayerMask(ctxLayer.id)
						setCtxMenu(null)
					}}
					onSetColorTag={(tag) => {
						setLayerColorTag(ctxLayer.id, tag)
						setCtxMenu(null)
					}}
					onStampVisible={() => {
						const comp = getActiveCompositor()
						if (comp) {
							void comp.exportCanvasDataUrl(activeDoc, true).then((url) => stampVisibleLayer(url))
						}
						setCtxMenu(null)
					}}
					onFlattenVisible={() => {
						const comp = getActiveCompositor()
						if (comp) {
							void comp
								.exportCanvasDataUrl(activeDoc, false)
								.then((url) => flattenVisibleLayers(url))
						}
						setCtxMenu(null)
					}}
					onCaptureRef={() => {
						if (ctxLayer.srcDataUrl) {
							addReference({
								label: ctxLayer.name,
								role: 'subject',
								dataUrl: ctxLayer.srcDataUrl,
								enabled: true
							})
							showToast('Captured layer as AI reference', 'success')
						}
						setCtxMenu(null)
					}}
					onDefinePattern={() => {
						const target = ctxLayer
						setCtxMenu(null)
						void capturePatternFromLayer(target, activeDoc.brandKit)
							.then(async (sw) => {
								await saveCustomPatternSwatch(sw)
								showToast(`Saved "${sw.name}" to Pattern Library`, 'success')
							})
							.catch((err) => {
								showToast(
									err instanceof Error ? err.message : 'Failed to define pattern from layer',
									'error'
								)
							})
					}}
					onQuickExport={() => {
						const target = ctxLayer
						setCtxMenu(null)
						const safeName = target.name.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'layer'
						if (target.srcDataUrl) {
							const parsed = dataUrlToBytes(target.srcDataUrl)
							void saveBytesWithPicker(
								`${safeName}.${parsed.ext}`,
								parsed.bytes,
								'Layer Export',
								parsed.mime,
								[`.${parsed.ext}`]
							).then((saved) => {
								if (saved) showToast(`Exported ${safeName}.${parsed.ext}`, 'success')
							})
							return
						}
						if (target.svgMarkup) {
							const bytes = strToU8(target.svgMarkup)
							void saveBytesWithPicker(`${safeName}.svg`, bytes, 'SVG Layer', 'image/svg+xml', [
								'.svg'
							]).then((saved) => {
								if (saved) showToast(`Exported ${safeName}.svg`, 'success')
							})
							return
						}
						if (target.proceduralSpec) {
							const svg = renderProceduralSvgMarkup(
								target.proceduralSpec,
								Math.max(64, Math.round(target.width)),
								Math.max(64, Math.round(target.height)),
								activeDoc.brandKit
							)
							const bytes = strToU8(svg)
							void saveBytesWithPicker(`${safeName}.svg`, bytes, 'SVG Layer', 'image/svg+xml', [
								'.svg'
							]).then((saved) => {
								if (saved) showToast(`Exported ${safeName}.svg`, 'success')
							})
							return
						}
						const canvas =
							target.kind === 'text' && target.textStyle
								? renderTextToCanvas(target.textStyle, target.width, target.height, 2)
								: target.gradientSpec
									? renderGradientToCanvas(
											target.gradientSpec,
											Math.max(16, Math.round(target.width)),
											Math.max(16, Math.round(target.height))
										)
									: null
						if (canvas) {
							canvas.toBlob((blob) => {
								if (!blob) return
								void blob.arrayBuffer().then((ab) =>
									saveBytesWithPicker(
										`${safeName}.png`,
										new Uint8Array(ab),
										'Layer PNG',
										'image/png',
										['.png']
									).then((saved) => {
										if (saved) showToast(`Exported ${safeName}.png`, 'success')
									})
								)
							}, 'image/png')
						}
					}}
					onExtractAdjustment={() => {
						extractAdjustmentsToLayer(ctxLayer.id)
						setCtxMenu(null)
					}}
					onDelete={() => {
						if (multiCtx) deleteLayers(selectedIds)
						else deleteLayer(ctxLayer.id)
						setCtxMenu(null)
					}}
				/>
			)}

			{/* Compact 6-Action Footer Dock (Photoshop/Affinity rhythm + progressive disclosure popovers) */}
			<div className="border-border-subtle bg-toolbar flex h-[28px] shrink-0 items-center justify-between gap-1 border-t px-1.5">
				<div className="flex items-center gap-1">
					<div className="border-border-subtle bg-well/60 inline-flex h-[22px] items-center overflow-hidden rounded border">
						<button
							type="button"
							onClick={addBlankPaintLayer}
							title="New Layer"
							aria-label="New Layer"
							className="hover:bg-hover flex h-full items-center justify-center px-1.5"
						>
							<Plus className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							data-footer-menu-trigger="add"
							aria-haspopup="menu"
							aria-expanded={footerMenu?.kind === 'add'}
							onClick={(e) => toggleFooterMenu('add', e.currentTarget)}
							title="More layer types & import…"
							aria-label="More layer types"
							className={`border-border-subtle hover:bg-hover flex h-full items-center justify-center border-l px-0.5 ${
								footerMenu?.kind === 'add' ? 'bg-accent-soft text-accent' : 'text-ink-muted'
							}`}
						>
							<ChevronUp className="h-2.5 w-2.5" aria-hidden="true" />
						</button>
					</div>

					<button
						type="button"
						onClick={(e) => addAdjustmentLayer({ clippedToBelow: e.altKey })}
						title="Adjustment Layer (Click: Global · Alt+Click: Clip to Selected)"
						aria-label="New Adjustment Layer"
						className="hover:bg-hover flex h-[22px] w-[22px] items-center justify-center rounded"
					>
						<LayerActionIcon name="extract-adj" className="h-3.5 w-3.5" />
					</button>

					<button
						type="button"
						disabled={!selectedLayer}
						aria-pressed={Boolean(selectedLayer?.maskDataUrl && layerEditTarget === 'mask')}
						onClick={(e) => {
							if (!selectedLayer) return
							if (e.altKey) {
								addLayerMask(selectedLayer.id, 'hide')
							} else if (activeSelection) {
								addLayerMask(selectedLayer.id, 'selection')
							} else if (selectedLayer.maskDataUrl) {
								setLayerEditTarget(
									layerEditTarget === 'mask' ? 'content' : 'mask',
									selectedLayer.id
								)
							} else {
								addLayerMask(selectedLayer.id, 'reveal')
							}
						}}
						title={`${t('addLayerMask')} (Click: Reveal / Selection · Alt+Click: Hide All)`}
						aria-label={t('addLayerMask')}
						className={`hover:bg-hover flex h-[22px] w-[22px] items-center justify-center rounded disabled:opacity-35 ${
							selectedLayer?.maskDataUrl && layerEditTarget === 'mask'
								? 'bg-accent-soft text-accent'
								: ''
						}`}
					>
						<LayerActionIcon
							name="mask"
							active={Boolean(selectedLayer?.maskDataUrl && layerEditTarget === 'mask')}
							className="h-3.5 w-3.5"
						/>
					</button>

					<button
						type="button"
						onClick={groupSelectedLayers}
						disabled={selectedIds.length === 0}
						title={`${t('groupSelected')} (Ctrl+G)`}
						aria-label={t('groupSelected')}
						className="hover:bg-hover flex h-[22px] w-[22px] items-center justify-center rounded disabled:opacity-35"
					>
						<LayerActionIcon name="group" className="h-3.5 w-3.5" />
					</button>

					<input
						ref={importRef}
						id="layers-import-file"
						name="layerImportFile"
						type="file"
						accept="image/*"
						multiple
						className="hidden"
						onChange={(e) => {
							void handleImport(e.target.files)
							e.target.value = ''
						}}
					/>
				</div>

				<div className="flex items-center gap-1">
					<button
						type="button"
						data-footer-menu-trigger="ai"
						aria-haspopup="menu"
						aria-expanded={footerMenu?.kind === 'ai'}
						onClick={(e) => toggleFooterMenu('ai', e.currentTarget)}
						title="AI layer actions…"
						aria-label="AI layer actions"
						className={`hover:bg-hover inline-flex h-[22px] items-center gap-0.5 rounded px-1.5 ${
							footerMenu?.kind === 'ai' ? 'bg-accent-soft text-accent' : 'text-ink-muted'
						}`}
					>
						<Sparkles className="text-accent h-3.5 w-3.5" aria-hidden="true" />
						<ChevronUp className="h-2.5 w-2.5 opacity-65" aria-hidden="true" />
					</button>

					<button
						type="button"
						disabled={!selectedLayer}
						aria-label={t('delete')}
						title={`${t('delete')} (Del)`}
						onClick={() => {
							if (!selectedLayer) return
							if (selectedIds.length > 1) deleteLayers(selectedIds)
							else deleteLayer(selectedLayer.id)
						}}
						className="hover:bg-hover text-ink-muted hover:text-danger flex h-[22px] w-[22px] items-center justify-center rounded disabled:opacity-35"
					>
						<LayerActionIcon name="delete" className="h-3.5 w-3.5" />
					</button>
				</div>
			</div>

			{/* Portaled Progressive-Disclosure Menus (+ More Layers / AI Layer Actions) */}
			{footerMenu &&
				typeof document !== 'undefined' &&
				createPortal(
					<div
						ref={footerMenuRef}
						role="menu"
						style={{ left: footerMenu.left, bottom: footerMenu.bottom }}
						className="floating-panel fixed z-[140] w-[184px] py-1 text-[11px] shadow-xl select-none"
					>
						{footerMenu.kind === 'add' ? (
							<>
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										addBlankPaintLayer()
										setFooterMenu(null)
									}}
									className="hover:bg-hover flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
								>
									<Plus className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
									<span>New Layer</span>
								</button>
								<button
									type="button"
									role="menuitem"
									onClick={(e) => {
										addAdjustmentLayer({ clippedToBelow: e.altKey })
										setFooterMenu(null)
									}}
									className="hover:bg-hover flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
								>
									<LayerActionIcon name="extract-adj" className="h-3.5 w-3.5 shrink-0" />
									<span>Adjustment Layer</span>
								</button>
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										addAiGuideLayer()
										setActiveTool('paint')
										setFooterMenu(null)
									}}
									className="hover:bg-hover flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
								>
									<LayerActionIcon name="guide" active className="h-3.5 w-3.5 shrink-0" />
									<span>{t('addAiGuide')}</span>
								</button>
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										addTextLayer('IMAGELAB')
										setFooterMenu(null)
									}}
									className="hover:bg-hover flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
								>
									<Type className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
									<span>{t('addText')}</span>
								</button>
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										setProceduralDialogOpen(true)
										setFooterMenu(null)
									}}
									className="hover:bg-hover flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
								>
									<Shapes className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />
									<span>{t('proceduralStudioTitle')}…</span>
								</button>
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										setPatternDialogOpen(true)
										setFooterMenu(null)
									}}
									className="hover:bg-hover flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
								>
									<Grid className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
									<span>{t('patternMakerTitle')}…</span>
								</button>
								<div className="border-border-subtle my-1 border-t" />
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										setFooterMenu(null)
										importRef.current?.click()
									}}
									className="hover:bg-hover flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
								>
									<ImagePlus className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
									<span>{t('importImage')}…</span>
								</button>
							</>
						) : (
							<>
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										setFooterMenu(null)
										runQuickAction('explode')
									}}
									className="hover:bg-hover flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
								>
									<Layers className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />
									<span>{t('explodeShort')}</span>
								</button>
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										setFooterMenu(null)
										runQuickAction('cutout')
									}}
									className="hover:bg-hover flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
								>
									<Scissors className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />
									<span>{t('cutoutShort')}</span>
								</button>
								{selectedLayer?.kind === 'raster' && !selectedLayer.perception.normalDataUrl && (
									<button
										type="button"
										role="menuitem"
										onClick={() => {
											setFooterMenu(null)
											setInspectorTab('relight')
											void executeAiAction({
												action: 'normals',
												prompt: '',
												resolution: '1K',
												aspectRatio: activeDoc.aspectRatio,
												transparent: true,
												effort: 'minimal',
												webSearch: false,
												continueConversation: false,
												bytePreserveMask: false
											})
										}}
										className="hover:bg-hover flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
									>
										<Sparkles className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />
										<span>3D Normals Map</span>
									</button>
								)}
							</>
						)}
					</div>,
					document.body
				)}
		</div>
	)
}
