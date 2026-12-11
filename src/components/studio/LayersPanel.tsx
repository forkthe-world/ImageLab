// Floating Layers Panel
// ---------------------
// Description: Resizable left-docked layer stack with top Blend/Opacity bar, collapsible search/filter,
// eye-scrubbing, dedicated mask thumbnails, drag-and-drop reordering, group rename, and compact action dock.

import { ArrowDown, ArrowUp, Copy, Plus, Search, Sparkles, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { dataUrlToBytes } from '../../lib/container'
import { useT } from '../../lib/i18n'
import { filterLayers, type LayerFilterCriteria } from '../../lib/layerFilter'
import { normalizeSelectedIds } from '../../lib/layerSelection'
import { fileToDataUrl, measureImageDataUrl, saveBytesWithPicker } from '../../lib/localFiles'
import type { BlendMode, Layer } from '../../lib/types'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { LayerContextMenu } from './layers/LayerContextMenu'
import { LayerGroupHeader } from './layers/LayerGroupHeader'
import {
	BLEND_MODES,
	clampLayerPanelWidth,
	LAYER_PANEL_DEFAULT_WIDTH,
	LAYER_PANEL_WIDTH_KEY,
	TAG_SWATCH_HEX
} from './layers/layerPanelConstants'
import { LayerRow } from './layers/LayerRow'
import { AtelierIconImg } from './StudioIcons'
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
	const leftPanelOpen = useStudioStore((s) => s.leftPanelOpen)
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
	const moveLayersOrder = useStudioStore((s) => s.moveLayersOrder)
	const reorderLayersToTarget = useStudioStore((s) => s.reorderLayersToTarget)
	const addBlankPaintLayer = useStudioStore((s) => s.addBlankPaintLayer)
	const addTextLayer = useStudioStore((s) => s.addTextLayer)
	const addRasterLayer = useStudioStore((s) => s.addRasterLayer)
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
	const rasterizeLayer = useStudioStore((s) => s.rasterizeLayer)
	const toggleLayerClip = useStudioStore((s) => s.toggleLayerClip)
	const toggleLayerAlphaLock = useStudioStore((s) => s.toggleLayerAlphaLock)
	const setLayerColorTag = useStudioStore((s) => s.setLayerColorTag)
	const groupSelectedLayers = useStudioStore((s) => s.groupSelectedLayers)
	const ungroupLayers = useStudioStore((s) => s.ungroupLayers)
	const updateGroup = useStudioStore((s) => s.updateGroup)
	const toggleGroupCollapsed = useStudioStore((s) => s.toggleGroupCollapsed)
	const clearLayerMask = useStudioStore((s) => s.clearLayerMask)
	const invertLayerMask = useStudioStore((s) => s.invertLayerMask)
	const moveLayerOrder = useStudioStore((s) => s.moveLayerOrder)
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

	const [panelWidth, setPanelWidth] = useState<number>(() => {
		if (typeof window === 'undefined') return LAYER_PANEL_DEFAULT_WIDTH
		const raw = Number(window.localStorage.getItem(LAYER_PANEL_WIDTH_KEY))
		return Number.isFinite(raw) && raw > 0 ? clampLayerPanelWidth(raw) : LAYER_PANEL_DEFAULT_WIDTH
	})
	const [filterOpen, setFilterOpen] = useState(false)
	const [renamingId, setRenamingId] = useState<string | null>(null)
	const [renameText, setRenameText] = useState('')
	const [dragDisplayIdx, setDragDisplayIdx] = useState<number | null>(null)
	const [dragLayerId, setDragLayerId] = useState<string | null>(null)
	const [dropTarget, setDropTarget] = useState<{ idx: number; pos: 'above' | 'below' } | null>(null)
	const [ctxMenu, setCtxMenu] = useState<{ layerId: string; x: number; y: number } | null>(null)
	const [filter, setFilter] = useState<LayerFilterCriteria>(EMPTY_FILTER)

	const asideRef = useRef<HTMLElement>(null)
	const importRef = useRef<HTMLInputElement>(null)
	const eyeScrubRef = useRef<{ targetVisible: boolean; visited: Set<string> } | null>(null)

	useEffect(() => {
		const finishScrub = () => {
			if (!eyeScrubRef.current) return
			const didToggle = eyeScrubRef.current.visited.size > 0
			eyeScrubRef.current = null
			if (didToggle) commitHistory('Visibility', 'layer')
		}
		window.addEventListener('pointerup', finishScrub)
		window.addEventListener('pointercancel', finishScrub)
		return () => {
			window.removeEventListener('pointerup', finishScrub)
			window.removeEventListener('pointercancel', finishScrub)
		}
	}, [commitHistory])

	if (!leftPanelOpen) return null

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

	const startPanelResize = (e: React.PointerEvent<HTMLDivElement>) => {
		e.preventDefault()
		const startX = e.clientX
		const startWidth = panelWidth
		let latest = startWidth
		const onMove = (ev: PointerEvent) => {
			latest = clampLayerPanelWidth(startWidth + (ev.clientX - startX))
			setPanelWidth(latest)
		}
		const onUp = () => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
			try {
				window.localStorage.setItem(LAYER_PANEL_WIDTH_KEY, String(latest))
			} catch {
				// Ignore storage errors
			}
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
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
		<aside
			ref={asideRef}
			aria-label={t('layersTitle')}
			style={{ width: panelWidth }}
			className="floating-panel relative flex shrink-0 flex-col overflow-hidden text-xs select-none"
		>
			{/* Compact Header */}
			<div className="border-border-subtle flex items-center justify-between border-b px-2.5 py-1.5">
				<div className="flex min-w-0 items-center gap-1.5">
					<span className="text-[11px] font-semibold tracking-wide uppercase">
						{t('layersTitle')}
					</span>
					<span className="text-ink-faint font-mono-num text-[10px]">{len}</span>
					{selectedIds.length > 1 && (
						<button
							type="button"
							onClick={() => selectLayer(activeDoc.selectedLayerId)}
							title="Click to select primary layer only"
							className="bg-accent-soft text-accent rounded px-1.5 py-0.5 text-[10px] font-medium"
						>
							{selectedIds.length} {t('selectedShort')}
						</button>
					)}
				</div>
				<button
					type="button"
					onClick={() => setFilterOpen((o) => !o)}
					aria-expanded={filterOpen || isFiltered}
					title="Search & filter layers"
					className={`hover:bg-hover relative rounded p-1 ${
						filterOpen || isFiltered ? 'bg-accent-soft text-accent' : 'text-ink-muted'
					}`}
				>
					<Search className="h-3.5 w-3.5" aria-hidden="true" />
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

			{/* Top Blend Mode & Opacity Bar */}
			{selectedLayer && (
				<div className="border-border-subtle bg-toolbar flex items-center gap-1.5 border-b px-2 py-1.5">
					<select
						aria-label={t('blendMode')}
						value={selectedLayer.blendMode}
						onChange={(e) => {
							const blendMode = e.target.value as BlendMode
							if (selectedIds.length > 1) batchPatchSelected({ blendMode }, true, 'Blend')
							else updateLayer(selectedLayer.id, { blendMode }, true, 'Blend')
						}}
						className="bg-surface border-border-subtle w-24 shrink-0 rounded border px-1.5 py-0.5 text-[11px]"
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
							readoutClassName="font-mono-num w-9 shrink-0 text-right"
						/>
					</div>
				</div>
			)}

			{/* Layer Stack */}
			<div className="flex-1 overflow-y-auto p-1.5">
				{len === 0 ? (
					<div className="text-ink-muted flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
						<p className="text-[11px]">No layers yet</p>
						<div className="flex flex-wrap justify-center gap-1">
							<button
								type="button"
								onClick={addBlankPaintLayer}
								className="ds-btn ds-btn-secondary h-7 px-2 text-[11px]"
							>
								+ Paint
							</button>
							<button
								type="button"
								onClick={() => addTextLayer('IMAGELAB')}
								className="ds-btn ds-btn-secondary h-7 px-2 text-[11px]"
							>
								+ Text
							</button>
							<button
								type="button"
								onClick={() => importRef.current?.click()}
								className="ds-btn ds-btn-secondary h-7 px-2 text-[11px]"
							>
								Import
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
											onToggleVisible={() => updateGroup(grp.id, { visible: !grp.visible })}
											onToggleLocked={() => updateGroup(grp.id, { locked: !grp.locked })}
											onRename={(name) => updateGroup(grp.id, { name })}
											onUngroup={() => ungroupLayers(grp.id)}
											ungroupLabel={t('ungroup')}
										/>
									)}
									{!hiddenByCollapse && (
										<LayerRow
											layer={layer}
											isSel={isSel}
											isInSelection={isInSelection}
											isDragging={isDragging}
											isFiltered={isFiltered}
											isRenaming={renamingId === layer.id}
											renameText={renameText}
											showTopLine={dropTarget?.idx === dIdx && dropTarget.pos === 'above'}
											showBotLine={dropTarget?.idx === dIdx && dropTarget.pos === 'below'}
											viewChannel={viewChannel}
											inGroup={Boolean(grp)}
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
												const rect = asideRef.current?.getBoundingClientRect()
												setCtxMenu({
													layerId: layer.id,
													x: e.clientX - (rect?.left ?? 0),
													y: e.clientY - (rect?.top ?? 0)
												})
											}}
											onKeyDown={(e) => {
												if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
													e.preventDefault()
													if (!selectedSet.has(layer.id)) selectLayer(layer.id)
													const rowRect = e.currentTarget.getBoundingClientRect()
													const rect = asideRef.current?.getBoundingClientRect()
													setCtxMenu({
														layerId: layer.id,
														x: 32,
														y: rowRect.bottom - (rect?.top ?? 0)
													})
												}
											}}
											onDragStart={(e) => {
												setDragDisplayIdx(dIdx)
												setDragLayerId(layer.id)
												e.dataTransfer.effectAllowed = 'move'
												e.dataTransfer.setData('application/x-imagelab-layer', layer.id)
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
											onToggleInspectChannel={(ch) => toggleInspectChannel(ch, layer.id)}
											onInvertMask={() => invertLayerMask(layer.id)}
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
													batchPatchSelected({ visible: !layer.visible }, true, 'Visibility')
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
												const rect = asideRef.current?.getBoundingClientRect()
												setCtxMenu({
													layerId: layer.id,
													x: btnRect.left - (rect?.left ?? 0) - 160,
													y: btnRect.bottom - (rect?.top ?? 0)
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
					containerWidth={asideBox?.width ?? panelWidth}
					containerHeight={asideBox?.height ?? 560}
					multiCount={multiCtx ? selectedIds.length : 1}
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
					onRasterize={() => {
						void rasterizeLayer(ctxLayer.id, true)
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
					onCopyMaps={() => {
						if (copyMapsAction) copyPerceptionMaps(copyMapsAction.fromId, copyMapsAction.toIds)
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
					onQuickExport={() => {
						if (ctxLayer.srcDataUrl) {
							const parsed = dataUrlToBytes(ctxLayer.srcDataUrl)
							const safeName =
								ctxLayer.name.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'layer'
							void saveBytesWithPicker(
								`${safeName}.${parsed.ext}`,
								parsed.bytes,
								'Layer Export',
								parsed.mime,
								[`.${parsed.ext}`]
							).then((saved) => {
								if (saved) showToast(`Exported ${safeName}.${parsed.ext}`, 'success')
							})
						}
						setCtxMenu(null)
					}}
					onDelete={() => {
						if (multiCtx) deleteLayers(selectedIds)
						else deleteLayer(ctxLayer.id)
						setCtxMenu(null)
					}}
				/>
			)}

			{/* Compact Bottom Action Dock */}
			<div className="border-border-subtle bg-toolbar flex items-center justify-between gap-1 border-t px-1.5 py-1">
				<div className="flex items-center gap-0.5">
					<button
						type="button"
						onClick={addBlankPaintLayer}
						title="New paint layer"
						aria-label="New paint layer"
						className="hover:bg-hover rounded p-1"
					>
						<Plus className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
					<button
						type="button"
						onClick={() => addTextLayer('IMAGELAB')}
						title={t('addText')}
						aria-label={t('addText')}
						className="hover:bg-hover rounded p-1"
					>
						<AtelierIconImg name="text" className="h-3.5 w-3.5" />
					</button>
					<button
						type="button"
						onClick={groupSelectedLayers}
						disabled={selectedIds.length === 0}
						title={`${t('groupSelected')} (Ctrl+G)`}
						aria-label={t('groupSelected')}
						className="hover:bg-hover rounded p-1 disabled:opacity-35"
					>
						<AtelierIconImg name="folder-plus" className="h-3.5 w-3.5" />
					</button>
					<button
						type="button"
						onClick={() => importRef.current?.click()}
						title={t('importImage')}
						aria-label={t('importImage')}
						className="hover:bg-hover rounded p-1"
					>
						<AtelierIconImg name="image-plus" className="h-3.5 w-3.5" />
					</button>
					<input
						ref={importRef}
						type="file"
						accept="image/*"
						multiple
						className="hidden"
						onChange={(e) => {
							void handleImport(e.target.files)
							e.target.value = ''
						}}
					/>
					<span className="bg-border-subtle mx-0.5 h-3.5 w-px" aria-hidden="true" />
					<button
						type="button"
						onClick={() => runQuickAction('explode')}
						title={t('explodeShort')}
						aria-label={t('explodeShort')}
						className="hover:bg-hover rounded p-1"
					>
						<AtelierIconImg name="ai-explode" className="h-3.5 w-3.5" />
					</button>
					<button
						type="button"
						onClick={() => runQuickAction('cutout')}
						title={t('cutoutShort')}
						aria-label={t('cutoutShort')}
						className="hover:bg-hover rounded p-1"
					>
						<AtelierIconImg name="cutout" className="h-3.5 w-3.5" />
					</button>
					{selectedLayer?.kind === 'raster' && !selectedLayer.perception.normalDataUrl && (
						<button
							type="button"
							title="Generate 3D Normals Map"
							aria-label="Generate 3D Normals Map"
							onClick={() => {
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
							className="hover:bg-hover text-emerald rounded p-1"
						>
							<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					)}
				</div>

				{selectedLayer && (
					<div className="flex items-center gap-0.5">
						<button
							type="button"
							aria-label="Move up"
							title="Move up"
							onClick={() =>
								selectedIds.length > 1
									? moveLayersOrder(selectedIds, 'up')
									: moveLayerOrder(selectedLayer.id, 'up')
							}
							className="hover:bg-hover rounded p-1"
						>
							<ArrowUp className="h-3 w-3" aria-hidden="true" />
						</button>
						<button
							type="button"
							aria-label="Move down"
							title="Move down"
							onClick={() =>
								selectedIds.length > 1
									? moveLayersOrder(selectedIds, 'down')
									: moveLayerOrder(selectedLayer.id, 'down')
							}
							className="hover:bg-hover rounded p-1"
						>
							<ArrowDown className="h-3 w-3" aria-hidden="true" />
						</button>
						<button
							type="button"
							aria-label={t('duplicate')}
							title={`${t('duplicate')} (Ctrl+J)`}
							onClick={() =>
								selectedIds.length > 1
									? duplicateLayers(selectedIds)
									: duplicateLayer(selectedLayer.id)
							}
							className="hover:bg-hover rounded p-1"
						>
							<Copy className="h-3 w-3" aria-hidden="true" />
						</button>
						<button
							type="button"
							aria-label={t('delete')}
							title={`${t('delete')} (Del)`}
							onClick={() =>
								selectedIds.length > 1 ? deleteLayers(selectedIds) : deleteLayer(selectedLayer.id)
							}
							className="hover:bg-hover text-danger rounded p-1"
						>
							<Trash2 className="h-3 w-3" aria-hidden="true" />
						</button>
					</div>
				)}
			</div>

			{/* Right-edge Resize Handle */}
			<div
				role="separator"
				aria-orientation="vertical"
				aria-label="Resize layers panel"
				onPointerDown={startPanelResize}
				className="hover:bg-accent/40 absolute top-0 right-0 bottom-0 z-20 w-1 cursor-col-resize transition-colors"
			/>
		</aside>
	)
}
