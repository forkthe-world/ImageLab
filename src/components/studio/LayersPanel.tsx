// Floating Layers Panel
// ---------------------
// Description: Left-docked layer stack with drag-and-drop reordering, Alt+Click solo,
// quick AI Explode/Cutout, perception badges, context menu, blend modes, and undo-safe opacity.

import {
	ArrowDown,
	ArrowUp,
	ChevronDown,
	ChevronRight,
	Copy,
	Eye,
	EyeOff,
	Folder,
	GripVertical,
	Layers,
	Lock,
	MoreHorizontal,
	Sparkles,
	Trash2,
	Type,
	Unlock
} from 'lucide-react'
import { useRef, useState } from 'react'
import { dataUrlToBytes } from '../../lib/container'
import { useT } from '../../lib/i18n'
import { filterLayers, type LayerFilterCriteria } from '../../lib/layerFilter'
import { inferActiveLayerModules } from '../../lib/layerModules'
import { normalizeSelectedIds } from '../../lib/layerSelection'
import { fileToDataUrl, measureImageDataUrl, saveBytesWithPicker } from '../../lib/localFiles'
import type { BlendMode, Layer, LayerColorTag } from '../../lib/types'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { AtelierIconImg } from './StudioIcons'
import { StudioSlider } from './StudioSlider'
import { getActiveCompositor } from './Viewport'

const TAG_SWATCH_HEX: Record<LayerColorTag, string> = {
	none: 'transparent',
	copper: '#c4681e',
	amber: '#d97706',
	sage: '#3f7d58',
	slate: '#5c6b7a',
	crimson: '#b42318'
}

const BLEND_MODES: BlendMode[] = [
	'normal',
	'multiply',
	'screen',
	'overlay',
	'darken',
	'lighten',
	'color-dodge',
	'color-burn',
	'hard-light',
	'soft-light',
	'difference',
	'exclusion'
]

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
	const toggleLayerClip = useStudioStore((s) => s.toggleLayerClip)
	const toggleLayerAlphaLock = useStudioStore((s) => s.toggleLayerAlphaLock)
	const setLayerColorTag = useStudioStore((s) => s.setLayerColorTag)
	const groupSelectedLayers = useStudioStore((s) => s.groupSelectedLayers)
	const ungroupLayers = useStudioStore((s) => s.ungroupLayers)
	const updateGroup = useStudioStore((s) => s.updateGroup)
	const toggleGroupCollapsed = useStudioStore((s) => s.toggleGroupCollapsed)
	const clearLayerMask = useStudioStore((s) => s.clearLayerMask)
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

	const [renamingId, setRenamingId] = useState<string | null>(null)
	const [renameText, setRenameText] = useState('')
	const [dragDisplayIdx, setDragDisplayIdx] = useState<number | null>(null)
	const [dragLayerId, setDragLayerId] = useState<string | null>(null)
	const [dropTarget, setDropTarget] = useState<{ idx: number; pos: 'above' | 'below' } | null>(null)
	const [ctxMenu, setCtxMenu] = useState<{ layerId: string; x: number; y: number } | null>(null)
	const [filter, setFilter] = useState<LayerFilterCriteria>({
		query: '',
		kind: 'all',
		mapsOnly: false,
		colorTag: 'any'
	})
	const importRef = useRef<HTMLInputElement>(null)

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
		// Map insertion slot in reversed list back to model array index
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
	const batchPatchSelected = (
		patch: Partial<Layer>,
		recordHistory = false,
		label = 'Edit Layers'
	) => {
		const patches: Record<string, Partial<Layer>> = {}
		for (const id of selectedIds) patches[id] = patch
		updateLayersBatch(patches, recordHistory, label)
	}

	return (
		<aside
			aria-label={t('layersTitle')}
			className="floating-panel relative flex w-60 shrink-0 flex-col overflow-hidden text-xs select-none"
		>
			<div className="border-border-subtle flex items-center justify-between border-b px-2.5 py-2">
				<div className="flex items-center gap-1.5">
					<span className="text-[11px] font-semibold tracking-wide uppercase">
						{t('layersTitle')}
					</span>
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
				<div className="flex items-center gap-1">
					<button
						type="button"
						onClick={groupSelectedLayers}
						disabled={selectedIds.length === 0}
						className="hover:bg-hover rounded px-1 py-0.5 text-[11px] disabled:opacity-35"
						title={`${t('groupSelected')} (Ctrl+G)`}
						aria-label={t('groupSelected')}
					>
						<AtelierIconImg name="folder-plus" className="h-4 w-4" />
					</button>
					<button
						type="button"
						onClick={() => addTextLayer('IMAGELAB')}
						className="hover:bg-hover flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px]"
						title={t('addText')}
					>
						<AtelierIconImg name="text" className="h-3.5 w-3.5" />
						<span>Text</span>
					</button>
					<button
						type="button"
						onClick={() => importRef.current?.click()}
						className="hover:bg-hover flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px]"
						title={t('importImage')}
					>
						<AtelierIconImg name="image-plus" className="h-4 w-4" />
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
				</div>
			</div>

			{/* Quick NB3 actions */}
			<div className="border-border-subtle grid grid-cols-2 gap-1.5 border-b p-1.5">
				<button
					type="button"
					onClick={() => runQuickAction('explode')}
					className="ds-btn ds-btn-secondary h-7 text-[11px]"
				>
					<AtelierIconImg name="ai-explode" className="h-4 w-4" />
					<span>{t('explodeShort')}</span>
				</button>
				<button
					type="button"
					onClick={() => runQuickAction('cutout')}
					className="ds-btn ds-btn-secondary h-7 text-[11px]"
				>
					<AtelierIconImg name="cutout" className="h-4 w-4" />
					<span>{t('cutoutShort')}</span>
				</button>
			</div>

			{/* Search & Filter Bar */}
			<div className="border-border-subtle space-y-1 border-b px-1.5 py-1.5">
				<input
					type="search"
					value={filter.query}
					onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
					placeholder={t('layerSearchPlaceholder')}
					aria-label={t('layerSearchPlaceholder')}
					className="bg-well border-border-subtle w-full rounded border px-2 py-0.5 text-[11px]"
				/>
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

			{/* Drag-and-drop layer list */}
			<div className="flex-1 overflow-y-auto p-1.5">
				{(() => {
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
						const showTopLine = dropTarget?.idx === dIdx && dropTarget.pos === 'above'
						const showBotLine = dropTarget?.idx === dIdx && dropTarget.pos === 'below'

						return (
							<div key={layer.id} className="relative">
								{isFirstOfGroup && grp && (
									<div className="bg-elevated border-border-subtle mb-1 flex items-center gap-1 rounded border px-1.5 py-1 text-[11px]">
										<button
											type="button"
											onClick={() => toggleGroupCollapsed(grp.id)}
											aria-label={grp.collapsed ? 'Expand folder' : 'Collapse folder'}
											className="hover:bg-hover rounded p-0.5"
										>
											{grp.collapsed ? (
												<ChevronRight className="h-3 w-3" aria-hidden="true" />
											) : (
												<ChevronDown className="h-3 w-3" aria-hidden="true" />
											)}
										</button>
										<Folder className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />
										<span className="min-w-0 flex-1 truncate font-semibold">{grp.name}</span>
										<button
											type="button"
											title="Toggle group visibility"
											onClick={() => updateGroup(grp.id, { visible: !grp.visible })}
											className="hover:bg-hover rounded p-0.5"
										>
											{grp.visible ? (
												<Eye className="h-3 w-3 opacity-70" aria-hidden="true" />
											) : (
												<EyeOff className="h-3 w-3 opacity-35" aria-hidden="true" />
											)}
										</button>
										<button
											type="button"
											title="Toggle group lock"
											onClick={() => updateGroup(grp.id, { locked: !grp.locked })}
											className="hover:bg-hover rounded p-0.5"
										>
											{grp.locked ? (
												<Lock className="text-amber h-3 w-3" aria-hidden="true" />
											) : (
												<Unlock className="h-3 w-3 opacity-40" aria-hidden="true" />
											)}
										</button>
										<button
											type="button"
											title={t('ungroup')}
											onClick={() => ungroupLayers(grp.id)}
											className="text-ink-muted hover:text-ink rounded px-1 text-[10px]"
										>
											×
										</button>
									</div>
								)}
								{!hiddenByCollapse && (
									<>
										{showTopLine && <div className="bg-accent mb-0.5 h-0.5 w-full rounded" />}
										<div
											className={grp ? 'border-border-subtle ml-2.5 border-l pl-1.5' : undefined}
										>
											<div
												aria-selected={isInSelection}
												tabIndex={0}
												draggable={!isFiltered && renamingId !== layer.id}
												style={
													layer.colorTag && layer.colorTag !== 'none'
														? { borderLeft: `3px solid ${TAG_SWATCH_HEX[layer.colorTag]}` }
														: undefined
												}
												onDragStart={(e) => {
													setDragDisplayIdx(dIdx)
													setDragLayerId(layer.id)
													e.dataTransfer.effectAllowed = 'move'
													e.dataTransfer.setData('text/plain', layer.id)
												}}
												onDragOver={(e) => {
													e.preventDefault()
													const rect = e.currentTarget.getBoundingClientRect()
													const pos = e.clientY - rect.top < rect.height * 0.5 ? 'above' : 'below'
													setDropTarget({ idx: dIdx, pos })
												}}
												onDrop={(e) => {
													e.preventDefault()
													handleDropOnRow(dIdx)
												}}
												onDragEnd={() => {
													setDragDisplayIdx(null)
													setDragLayerId(null)
													setDropTarget(null)
												}}
												onClick={(e) => {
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
													const asideRect = e.currentTarget
														.closest('aside')
														?.getBoundingClientRect()
													setCtxMenu({
														layerId: layer.id,
														x: Math.min(80, e.clientX - (asideRect?.left ?? 0)),
														y: Math.max(40, e.clientY - (asideRect?.top ?? 0))
													})
												}}
												onKeyDown={(e) => {
													if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
														e.preventDefault()
														if (!selectedSet.has(layer.id)) selectLayer(layer.id)
														const rowRect = e.currentTarget.getBoundingClientRect()
														const asideRect = e.currentTarget
															.closest('aside')
															?.getBoundingClientRect()
														setCtxMenu({
															layerId: layer.id,
															x: 56,
															y: Math.max(40, rowRect.bottom - (asideRect?.top ?? 0))
														})
													}
												}}
												className={`mb-1 flex cursor-pointer items-center gap-1.5 rounded border py-1.5 pr-1.5 ${
													layer.clippedToBelow ? 'pl-4' : 'pl-1.5'
												} ${isDragging ? 'opacity-40' : ''} ${
													isSel
														? 'bg-accent-soft border-accent'
														: isInSelection
															? 'bg-accent-soft/60 border-accent/60'
															: 'bg-surface border-border-subtle hover:bg-hover'
												}`}
											>
												{layer.clippedToBelow && (
													<button
														type="button"
														title={`${t('unclipLayer')} (Alt+Click)`}
														onClick={(e) => {
															e.stopPropagation()
															toggleLayerClip(layer.id)
														}}
														className="text-accent shrink-0 font-mono text-[11px] font-bold"
													>
														↳
													</button>
												)}
												<GripVertical
													className="text-ink-faint h-3.5 w-3.5 shrink-0 cursor-grab active:cursor-grabbing"
													aria-hidden="true"
												/>

												{/* Thumbnail */}
												<div className="checker-bg border-border-subtle flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded border">
													{layer.kind === 'text' ? (
														<Type className="h-3.5 w-3.5" aria-hidden="true" />
													) : layer.srcDataUrl ? (
														<img
															src={layer.srcDataUrl}
															alt=""
															className="h-full w-full object-contain"
														/>
													) : (
														<Layers className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />
													)}
												</div>

												<div className="min-w-0 flex-1">
													{renamingId === layer.id ? (
														<input
															type="text"
															value={renameText}
															autoFocus
															onChange={(e) => setRenameText(e.target.value)}
															onBlur={() => {
																updateLayer(layer.id, { name: renameText.trim() || layer.name })
																setRenamingId(null)
															}}
															onKeyDown={(e) => {
																if (e.key === 'Enter') {
																	updateLayer(layer.id, { name: renameText.trim() || layer.name })
																	setRenamingId(null)
																} else if (e.key === 'Escape') {
																	setRenamingId(null)
																}
															}}
															className="bg-well w-full rounded px-1 text-xs"
														/>
													) : (
														<div
															onDoubleClick={() => {
																setRenamingId(layer.id)
																setRenameText(layer.name)
															}}
															className="truncate font-medium"
														>
															{layer.name}
														</div>
													)}
													<div className="mt-0.5 flex items-center gap-1 text-[10px]">
														<span className="text-ink-faint">
															{Math.round(layer.opacity * 100)}%
														</span>
														{layer.alphaLock && (
															<button
																type="button"
																title={t('alphaLock')}
																onClick={(e) => {
																	e.stopPropagation()
																	toggleLayerAlphaLock(layer.id)
																}}
																className="bg-accent-soft text-accent rounded px-1 font-mono font-semibold"
															>
																α
															</button>
														)}
														{layer.perception.normalDataUrl && (
															<button
																type="button"
																aria-pressed={isSel && viewChannel === 'normals'}
																title="Inspect Normals (click to toggle)"
																onClick={(e) => {
																	e.stopPropagation()
																	toggleInspectChannel('normals', layer.id)
																}}
																className={`rounded px-1 font-mono ${
																	isSel && viewChannel === 'normals'
																		? 'bg-accent text-on-accent font-semibold'
																		: 'bg-elevated text-ink-muted hover:text-ink'
																}`}
															>
																N
															</button>
														)}
														{layer.perception.depthDataUrl && (
															<button
																type="button"
																aria-pressed={isSel && viewChannel === 'depth'}
																title="Inspect Depth (click to toggle)"
																onClick={(e) => {
																	e.stopPropagation()
																	toggleInspectChannel('depth', layer.id)
																}}
																className={`rounded px-1 font-mono ${
																	isSel && viewChannel === 'depth'
																		? 'bg-accent text-on-accent font-semibold'
																		: 'bg-elevated text-ink-muted hover:text-ink'
																}`}
															>
																D
															</button>
														)}
														{layer.perception.segmentationDataUrl && (
															<button
																type="button"
																aria-pressed={isSel && viewChannel === 'segmentation'}
																title="Inspect Segmentation (click to toggle)"
																onClick={(e) => {
																	e.stopPropagation()
																	toggleInspectChannel('segmentation', layer.id)
																}}
																className={`rounded px-1 font-mono ${
																	isSel && viewChannel === 'segmentation'
																		? 'bg-accent text-on-accent font-semibold'
																		: 'bg-elevated text-ink-muted hover:text-ink'
																}`}
															>
																S
															</button>
														)}
														{layer.maskDataUrl && (
															<button
																type="button"
																aria-pressed={isSel && viewChannel === 'mask'}
																title="Inspect Mask (click to toggle)"
																onClick={(e) => {
																	e.stopPropagation()
																	toggleInspectChannel('mask', layer.id)
																}}
																className={`rounded px-1 font-mono ${
																	isSel && viewChannel === 'mask'
																		? 'bg-accent text-on-accent font-semibold'
																		: 'bg-elevated text-ink-muted hover:text-ink'
																}`}
															>
																M
															</button>
														)}
														{(() => {
															const fxMod = inferActiveLayerModules(layer).find(
																(m) =>
																	m === 'tone' ||
																	m === 'darkroom' ||
																	m === 'wheels' ||
																	m === 'shape'
															)
															if (!fxMod) return null
															return (
																<button
																	type="button"
																	title="Inspect active layer modules (fx)"
																	onClick={(e) => {
																		e.stopPropagation()
																		selectLayer(layer.id)
																		setRightPanelOpen(true)
																		setInspectorTab('layer')
																		setFocusedLayerModule(fxMod)
																		setActiveOpCard(fxMod)
																	}}
																	className="bg-accent-soft text-accent-ink rounded px-1 font-mono font-semibold hover:opacity-85"
																>
																	fx
																</button>
															)
														})()}
													</div>
												</div>

												<div
													className="flex items-center gap-0.5"
													onClick={(e) => e.stopPropagation()}
												>
													<button
														type="button"
														aria-label="Toggle visibility"
														title="Visibility (Alt+Click to solo)"
														onClick={(e) => {
															if (e.altKey) soloLayer(layer.id)
															else if (selectedIds.length > 1 && isInSelection) {
																batchPatchSelected({ visible: !layer.visible }, true, 'Visibility')
															} else {
																updateLayer(
																	layer.id,
																	{ visible: !layer.visible },
																	true,
																	'Visibility'
																)
															}
														}}
														className="hover:bg-hover rounded p-1"
													>
														{layer.visible ? (
															<Eye className="h-3 w-3" aria-hidden="true" />
														) : (
															<EyeOff className="h-3 w-3 opacity-45" aria-hidden="true" />
														)}
													</button>
													<button
														type="button"
														aria-label="Toggle lock"
														onClick={() => {
															if (selectedIds.length > 1 && isInSelection) {
																batchPatchSelected({ locked: !layer.locked })
															} else {
																updateLayer(layer.id, { locked: !layer.locked })
															}
														}}
														className="hover:bg-hover rounded p-1"
													>
														{layer.locked ? (
															<Lock className="text-amber h-3 w-3" aria-hidden="true" />
														) : (
															<Unlock className="h-3 w-3 opacity-40" aria-hidden="true" />
														)}
													</button>
													<button
														type="button"
														aria-label={t('layerActions')}
														title={t('layerActions')}
														onClick={(e) => {
															if (!selectedSet.has(layer.id)) selectLayer(layer.id)
															const btnRect = e.currentTarget.getBoundingClientRect()
															const asideRect = e.currentTarget
																.closest('aside')
																?.getBoundingClientRect()
															setCtxMenu({
																layerId: layer.id,
																x: 56,
																y: Math.max(40, btnRect.bottom - (asideRect?.top ?? 0))
															})
														}}
														className="hover:bg-hover rounded p-1"
													>
														<MoreHorizontal className="h-3 w-3 opacity-65" aria-hidden="true" />
													</button>
												</div>
											</div>
											{showBotLine && <div className="bg-accent mb-1 h-0.5 w-full rounded" />}
										</div>
									</>
								)}
							</div>
						)
					})
				})()}
			</div>

			{/* Layer Context Menu */}
			{ctxMenu && ctxLayer && (
				<div
					style={{ left: ctxMenu.x, top: Math.min(ctxMenu.y, 240) }}
					className="floating-panel absolute z-30 w-48 p-1 text-xs"
					onMouseLeave={() => setCtxMenu(null)}
				>
					<button
						type="button"
						onClick={() => {
							setRenamingId(ctxLayer.id)
							setRenameText(ctxLayer.name)
							setCtxMenu(null)
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						Rename
					</button>
					<button
						type="button"
						onClick={() => {
							soloLayer(ctxLayer.id)
							setCtxMenu(null)
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						{t('soloLayer')}
					</button>
					<button
						type="button"
						onClick={() => {
							if (multiCtx) duplicateLayers(selectedIds)
							else duplicateLayer(ctxLayer.id)
							setCtxMenu(null)
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						{multiCtx ? `${t('duplicate')} (${selectedIds.length})` : t('duplicate')}
					</button>
					<button
						type="button"
						onClick={() => {
							if (multiCtx) centerLayers(selectedIds)
							else centerLayer(ctxLayer.id)
							setCtxMenu(null)
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						{multiCtx ? `${t('centerLayer')} (${selectedIds.length})` : t('centerLayer')}
					</button>
					<button
						type="button"
						onClick={() => {
							if (multiCtx) flipLayers(selectedIds, 'h')
							else flipLayer(ctxLayer.id, 'h')
							setCtxMenu(null)
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						{t('flipH')}
					</button>
					<button
						type="button"
						onClick={() => {
							if (multiCtx) flipLayers(selectedIds, 'v')
							else flipLayer(ctxLayer.id, 'v')
							setCtxMenu(null)
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						{t('flipV')}
					</button>
					{alignPair && (
						<button
							type="button"
							onClick={() => {
								void autoAlignLayerToReference(alignPair.layerId, alignPair.refLayerId)
								setCtxMenu(null)
							}}
							className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
						>
							{alignPair.label}
						</button>
					)}
					{copyMapsAction && (
						<button
							type="button"
							onClick={() => {
								copyPerceptionMaps(copyMapsAction.fromId, copyMapsAction.toIds)
								setCtxMenu(null)
							}}
							className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
						>
							{copyMapsAction.label}
						</button>
					)}
					<button
						type="button"
						onClick={() => {
							toggleLayerClip(ctxLayer.id)
							setCtxMenu(null)
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						{ctxLayer.clippedToBelow ? t('unclipLayer') : t('clipToBelow')}
					</button>
					<button
						type="button"
						onClick={() => {
							toggleLayerAlphaLock(ctxLayer.id)
							setCtxMenu(null)
						}}
						className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1 text-left"
					>
						<span>{t('alphaLock')}</span>
						{ctxLayer.alphaLock && <span className="text-accent font-mono">α</span>}
					</button>
					<div className="flex items-center justify-between px-2 py-1">
						<span className="text-ink-muted text-[10px]">{t('colorTag')}</span>
						<div className="flex items-center gap-1">
							{(['none', 'copper', 'amber', 'sage', 'slate', 'crimson'] as const).map((tag) => (
								<button
									key={tag}
									type="button"
									title={tag}
									onClick={() => {
										setLayerColorTag(ctxLayer.id, tag)
										setCtxMenu(null)
									}}
									style={{
										backgroundColor: tag === 'none' ? 'transparent' : TAG_SWATCH_HEX[tag]
									}}
									className={`h-3 w-3 rounded-full border ${
										(ctxLayer.colorTag ?? 'none') === tag
											? 'border-ink scale-110'
											: 'border-border-strong'
									}`}
								/>
							))}
						</div>
					</div>
					<button
						type="button"
						onClick={() => {
							const comp = getActiveCompositor()
							if (comp) {
								void comp.exportCanvasDataUrl(activeDoc, true).then((url) => stampVisibleLayer(url))
							}
							setCtxMenu(null)
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						{t('stampVisible')}
					</button>
					<button
						type="button"
						onClick={() => {
							const comp = getActiveCompositor()
							if (comp) {
								void comp
									.exportCanvasDataUrl(activeDoc, false)
									.then((url) => flattenVisibleLayers(url))
							}
							setCtxMenu(null)
						}}
						className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
					>
						{t('flattenVisible')}
					</button>
					{ctxLayer.srcDataUrl && (
						<button
							type="button"
							onClick={() => {
								addReference({
									label: ctxLayer.name,
									role: 'subject',
									dataUrl: ctxLayer.srcDataUrl!,
									enabled: true
								})
								showToast('Captured layer as AI reference', 'success')
								setCtxMenu(null)
							}}
							className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
						>
							{t('captureRef')}
						</button>
					)}
					{ctxLayer.srcDataUrl && (
						<button
							type="button"
							onClick={() => {
								const parsed = dataUrlToBytes(ctxLayer.srcDataUrl!)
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
								setCtxMenu(null)
							}}
							className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
						>
							{t('quickExportLayer')}
						</button>
					)}
					{ctxLayer.maskDataUrl && (
						<button
							type="button"
							onClick={() => {
								clearLayerMask(ctxLayer.id)
								setCtxMenu(null)
							}}
							className="hover:bg-hover block w-full rounded px-2 py-1 text-left"
						>
							{t('clearMask')}
						</button>
					)}
					<button
						type="button"
						onClick={() => {
							if (multiCtx) deleteLayers(selectedIds)
							else deleteLayer(ctxLayer.id)
							setCtxMenu(null)
						}}
						className="hover:bg-hover text-danger block w-full rounded px-2 py-1 text-left"
					>
						{multiCtx ? `${t('delete')} (${selectedIds.length})` : t('delete')}
					</button>
				</div>
			)}

			{/* Selected layer footer */}
			{selectedLayer && (
				<div className="border-border-subtle bg-toolbar space-y-2 border-t p-2">
					<div className="flex items-center gap-2">
						<label className="text-ink-muted text-[11px]">{t('blendMode')}</label>
						<select
							value={selectedLayer.blendMode}
							onChange={(e) => {
								const blendMode = e.target.value as BlendMode
								if (selectedIds.length > 1) batchPatchSelected({ blendMode }, true, 'Blend')
								else updateLayer(selectedLayer.id, { blendMode }, true, 'Blend')
							}}
							className="bg-surface border-border-subtle flex-1 rounded border px-1.5 py-0.5 text-[11px]"
						>
							{BLEND_MODES.map((m) => (
								<option key={m} value={m}>
									{m}
								</option>
							))}
						</select>
					</div>

					<StudioSlider
						label={t('opacity')}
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
						labelClassName="text-ink-muted shrink-0"
						readoutClassName="font-mono-num w-9 shrink-0 text-right"
					/>

					<div className="flex items-center justify-between pt-0.5">
						<div className="flex items-center gap-0.5">
							<button
								type="button"
								aria-label="Move up"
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
								onClick={() =>
									selectedIds.length > 1 ? deleteLayers(selectedIds) : deleteLayer(selectedLayer.id)
								}
								className="hover:bg-hover text-danger rounded p-1"
							>
								<Trash2 className="h-3 w-3" aria-hidden="true" />
							</button>
						</div>
						{selectedLayer.kind === 'raster' && !selectedLayer.perception.normalDataUrl && (
							<button
								type="button"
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
								className="bg-emerald/15 text-emerald flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium"
							>
								<Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
								<span>3D Map</span>
							</button>
						)}
					</div>
				</div>
			)}
		</aside>
	)
}
