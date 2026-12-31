// Fusion 360-Style Bottom Procedural Feature Timeline
// ---------------------------------------------------
// Description: Document-wide parametric feature bar with Edit-in-Place (no downstream
// truncation), Suppress/Mute, dependency-guarded drag-to-reorder, draggable copper
// Rollback Marker + Insert Here, collapsible Feature Groups, Play Build replay, and
// Stale AI checkpoint re-run actions.

import {
	AlertTriangle,
	Check,
	ChevronLeft,
	ChevronRight,
	ChevronsLeft,
	ChevronsRight,
	Eye,
	EyeOff,
	FolderMinus,
	FolderPlus,
	Layers,
	Pause,
	Pencil,
	Play,
	RefreshCw,
	SlidersHorizontal,
	Trash2,
	Undo2,
	X
} from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useT, useTr } from '../../../lib/i18n'
import { formatUsd } from '../../../lib/pricing'
import { canReorderFeature, ensureDocumentTimeline } from '../../../lib/proceduralTimeline'
import type { LayerColorTag, ProceduralFeature } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { HISTORY_OP_ACCENT, HistoryOpIcon } from '../StudioIcons'

const COLOR_TAG_BAR: Record<LayerColorTag, string> = {
	none: 'bg-border-strong',
	copper: 'bg-accent',
	amber: 'bg-amber',
	sage: 'bg-[#5c7c5b]',
	slate: 'bg-[#6b7680]',
	crimson: 'bg-danger'
}

interface ContextMenuState {
	kind: 'feature' | 'group'
	id: string
	idx: number
	x: number
	y: number
}

export function ProceduralTimelineBar() {
	const tr = useTr()
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const scopeFilter = useStudioStore((s) => s.timelineScopeFilter)
	const selectedFeatureIds = useStudioStore((s) => s.timelineSelectedFeatureIds)
	const playing = useStudioStore((s) => s.timelinePlaying)
	const hoveredTimelineFeatureId = useStudioStore((s) => s.hoveredTimelineFeatureId)
	const setHoveredTimelineFeatureId = useStudioStore((s) => s.setHoveredTimelineFeatureId)

	const setScopeFilter = useStudioStore((s) => s.setTimelineScopeFilter)
	const setSelectedFeatureIds = useStudioStore((s) => s.setTimelineSelectedFeatureIds)
	const setPlaying = useStudioStore((s) => s.setTimelinePlaying)
	const setRollbackIndex = useStudioStore((s) => s.setTimelineRollbackIndex)
	const beginEditFeature = useStudioStore((s) => s.beginEditTimelineFeature)
	const endEditFeature = useStudioStore((s) => s.endEditTimelineFeature)
	const toggleSuppressed = useStudioStore((s) => s.toggleTimelineFeatureSuppressed)
	const reorderFeature = useStudioStore((s) => s.reorderTimelineFeature)
	const deleteFeature = useStudioStore((s) => s.deleteTimelineFeature)
	const renameFeature = useStudioStore((s) => s.renameTimelineFeature)
	const groupFeatures = useStudioStore((s) => s.groupTimelineFeatures)
	const ungroupGroup = useStudioStore((s) => s.ungroupTimelineGroup)
	const toggleGroupCollapsed = useStudioStore((s) => s.toggleTimelineGroupCollapsed)
	const rerunStaleAi = useStudioStore((s) => s.rerunStaleAiFeature)

	const timeline = useMemo(() => ensureDocumentTimeline(activeDoc), [activeDoc])
	const { features, groups, rollbackIndex, editingFeatureId } = timeline

	const layerColorMap = useMemo(() => {
		const map = new Map<string, LayerColorTag>()
		for (const l of activeDoc.layers) {
			if (l.colorTag && l.colorTag !== 'none') map.set(l.id, l.colorTag)
		}
		return map
	}, [activeDoc.layers])

	const groupById = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups])

	const barRef = useRef<HTMLDivElement>(null)
	const trackRef = useRef<HTMLDivElement>(null)

	const [hoveredFeat, setHoveredFeat] = useState<{
		feat: ProceduralFeature
		idx: number
		leftPx: number
	} | null>(null)
	const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null)
	const [renamingFeat, setRenamingFeat] = useState<{ id: string; draft: string } | null>(null)
	const [dragFromIdx, setDragFromIdx] = useState<number | null>(null)
	const [dropTarget, setDropTarget] = useState<{
		idx: number
		ok: boolean
		reason?: string
	} | null>(null)
	const [scrubbingPin, setScrubbingPin] = useState(false)

	const canStepBack = rollbackIndex > 0
	const canStepForward = rollbackIndex < features.length
	const isRolledBack = rollbackIndex < features.length
	const editingFeat = editingFeatureId ? features.find((f) => f.id === editingFeatureId) : null
	const activeHeadFeat = rollbackIndex > 0 ? features[rollbackIndex - 1] : null

	// Escape exits in-place feature edit mode or context menu
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				if (ctxMenu) setCtxMenu(null)
				else if (renamingFeat) setRenamingFeat(null)
				else if (editingFeatureId) endEditFeature()
			}
		}
		const onDown = (e: MouseEvent) => {
			if (ctxMenu && !(e.target as HTMLElement | null)?.closest('[data-timeline-menu]')) {
				setCtxMenu(null)
			}
		}
		window.addEventListener('keydown', onKey)
		window.addEventListener('mousedown', onDown)
		return () => {
			window.removeEventListener('keydown', onKey)
			window.removeEventListener('mousedown', onDown)
		}
	}, [ctxMenu, renamingFeat, editingFeatureId, endEditFeature])

	// Play Build Replay interval (0 -> features.length)
	useEffect(() => {
		if (!playing) return
		if (features.length === 0) {
			setPlaying(false)
			return
		}
		const timer = window.setInterval(() => {
			const st = useStudioStore.getState()
			const curDoc = getActiveDocument(st)
			const curTl = ensureDocumentTimeline(curDoc)
			if (curTl.rollbackIndex >= curTl.features.length) {
				st.setTimelinePlaying(false)
				return
			}
			st.setTimelineRollbackIndex(curTl.rollbackIndex + 1)
		}, 480)
		return () => window.clearInterval(timer)
	}, [playing, features.length, setPlaying])

	// Draggable Rollback Pin pointer scrub
	useEffect(() => {
		if (!scrubbingPin) return
		const onMove = (e: PointerEvent) => {
			const track = trackRef.current
			if (!track) return
			const tiles = Array.from(track.querySelectorAll<HTMLElement>('[data-feat-idx]'))
			if (tiles.length === 0) return
			let nextSlot = 0
			for (const el of tiles) {
				const idx = Number(el.dataset.featIdx)
				const rect = el.getBoundingClientRect()
				const mid = rect.left + rect.width * 0.5
				if (e.clientX >= mid) {
					nextSlot = Math.max(nextSlot, idx + 1)
				}
			}
			setRollbackIndex(nextSlot)
		}
		const onUp = () => setScrubbingPin(false)
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
		return () => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
		}
	}, [scrubbingPin, setRollbackIndex])

	const handleTogglePlay = () => {
		if (playing) {
			setPlaying(false)
			return
		}
		if (features.length === 0) return
		if (rollbackIndex >= features.length) {
			setRollbackIndex(0)
		}
		setPlaying(true)
	}

	const showTooltip = (feat: ProceduralFeature, idx: number, el: HTMLElement) => {
		const bRect = barRef.current?.getBoundingClientRect()
		const eRect = el.getBoundingClientRect()
		const relLeft = bRect ? eRect.left - bRect.left : eRect.left
		const maxLeft = (bRect?.width ?? 800) - 240
		setHoveredFeat({ feat, idx, leftPx: Math.max(8, Math.min(maxLeft, relLeft)) })
	}

	const handleFeatureClick = (feat: ProceduralFeature, idx: number, e: React.MouseEvent) => {
		if (e.shiftKey && selectedFeatureIds.length > 0) {
			const anchorId = selectedFeatureIds[selectedFeatureIds.length - 1]
			const anchorIdx = features.findIndex((f) => f.id === anchorId)
			if (anchorIdx >= 0) {
				const lo = Math.min(anchorIdx, idx)
				const hi = Math.max(anchorIdx, idx)
				setSelectedFeatureIds(features.slice(lo, hi + 1).map((f) => f.id))
				return
			}
		}
		if (e.ctrlKey || e.metaKey) {
			const next = selectedFeatureIds.includes(feat.id)
				? selectedFeatureIds.filter((id) => id !== feat.id)
				: [...selectedFeatureIds, feat.id]
			setSelectedFeatureIds(next)
			return
		}
		setPlaying(false)
		setRollbackIndex(idx + 1)
	}

	const handleFeatureDoubleClick = (feat: ProceduralFeature) => {
		if (editingFeatureId === feat.id) {
			endEditFeature()
		} else {
			beginEditFeature(feat.id)
		}
	}

	const openContextMenu = (
		e: React.MouseEvent,
		kind: 'feature' | 'group',
		id: string,
		idx: number
	) => {
		e.preventDefault()
		e.stopPropagation()
		const winW = typeof window !== 'undefined' ? window.innerWidth : 1280
		const x = Math.max(8, Math.min(winW - 220, e.clientX))
		const y = Math.max(48, e.clientY)
		setCtxMenu({ kind, id, idx, x, y })
		setHoveredFeat(null)
	}

	// Build rendered track segments (expanding or collapsing Feature Groups cleanly)
	const renderedEntries = useMemo(() => {
		const entries: Array<
			| { kind: 'feature'; feat: ProceduralFeature; idx: number }
			| {
					kind: 'collapsed-group'
					groupId: string
					memberIndices: number[]
					members: ProceduralFeature[]
			  }
		> = []
		const seenCollapsed = new Set<string>()

		for (let i = 0; i < features.length; i++) {
			const feat = features[i]!
			const grp = feat.groupId ? groupById.get(feat.groupId) : undefined
			if (grp && grp.collapsed) {
				if (seenCollapsed.has(grp.id)) continue
				seenCollapsed.add(grp.id)
				const memberIndices: number[] = []
				const members: ProceduralFeature[] = []
				for (let j = 0; j < features.length; j++) {
					if (features[j]!.groupId === grp.id) {
						memberIndices.push(j)
						members.push(features[j]!)
					}
				}
				entries.push({ kind: 'collapsed-group', groupId: grp.id, memberIndices, members })
			} else {
				entries.push({ kind: 'feature', feat, idx: i })
			}
		}
		return entries
	}, [features, groupById])

	const ctxFeature =
		ctxMenu?.kind === 'feature' ? (features.find((f) => f.id === ctxMenu.id) ?? null) : null
	const ctxGroup = ctxMenu?.kind === 'group' ? (groupById.get(ctxMenu.id) ?? null) : null

	const renderRollbackPin = (slot: number) => {
		if (rollbackIndex !== slot) return null
		return (
			<button
				key={`rb-${slot}`}
				type="button"
				aria-label={tr('Rollback Marker (drag to scrub, double-click for end)')}
				title={tr('Rollback Marker · Drag to rewind & insert features here · Double-click for End')}
				onPointerDown={(e) => {
					e.preventDefault()
					e.stopPropagation()
					setPlaying(false)
					setScrubbingPin(true)
				}}
				onDoubleClick={() => setRollbackIndex(features.length)}
				className={`ds-rollback-pin ${scrubbingPin ? 'is-dragging' : ''}`}
			/>
		)
	}

	return (
		<div
			ref={barRef}
			className="border-border-subtle relative flex h-8 items-center gap-1.5 border-b px-2"
		>
			{/* Hover Tooltip */}
			{hoveredFeat && !ctxMenu && (
				<div
					style={{ left: hoveredFeat.leftPx }}
					className="ds-tooltip pointer-events-none absolute bottom-[36px] z-50 flex items-center gap-2 whitespace-nowrap"
				>
					<span className="font-semibold">
						{hoveredFeat.feat.label}
						{(hoveredFeat.feat.mergeCount ?? 1) > 1 && (
							<span className="font-mono-num text-accent ml-1">×{hoveredFeat.feat.mergeCount}</span>
						)}
					</span>
					{hoveredFeat.feat.targetName &&
						!hoveredFeat.feat.label.includes(hoveredFeat.feat.targetName) && (
							<span className="text-ink-muted text-[10.5px]">{hoveredFeat.feat.targetName}</span>
						)}
					{hoveredFeat.feat.detail && (
						<span className="font-mono-num text-ink-faint text-[10px]">
							{hoveredFeat.feat.detail}
						</span>
					)}
					<span className="font-mono-num text-ink-faint text-[10px]">
						#{hoveredFeat.idx + 1}/{features.length}
					</span>
					{hoveredFeat.feat.suppressed && (
						<span className="text-ink-muted text-[9.5px] uppercase">{t('timelineSuppressed')}</span>
					)}
					{hoveredFeat.feat.stale && (
						<span className="text-accent flex items-center gap-0.5 text-[9.5px] font-semibold">
							<AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
							<span>{t('timelineStaleHint')}</span>
						</span>
					)}
					{hoveredFeat.feat.aiMeta && hoveredFeat.feat.aiMeta.costUsd > 0 && (
						<span className="font-mono-num text-accent text-[10px] font-semibold">
							{formatUsd(hoveredFeat.feat.aiMeta.costUsd)}
						</span>
					)}
					<span className="text-ink-faint text-[9.5px]">· {t('timelineTooltipHint')}</span>
				</div>
			)}

			{/* Fusion 360 Rollback Transport & Play Build Replay */}
			<div className="flex shrink-0 items-center gap-0.5">
				<button
					type="button"
					aria-label={t('timelineRollStart')}
					title={t('timelineRollStart')}
					disabled={!canStepBack}
					onClick={() => {
						setPlaying(false)
						setRollbackIndex(0)
					}}
					className="ds-btn ds-btn-ghost h-5 w-5 rounded p-0 disabled:opacity-35"
				>
					<ChevronsLeft className="h-3 w-3" aria-hidden="true" />
				</button>
				<button
					type="button"
					aria-label={t('timelineStepBack')}
					title={t('timelineStepBack')}
					disabled={!canStepBack}
					onClick={() => {
						setPlaying(false)
						setRollbackIndex(rollbackIndex - 1)
					}}
					className="ds-btn ds-btn-ghost h-5 w-5 rounded p-0 disabled:opacity-35"
				>
					<ChevronLeft className="h-3 w-3" aria-hidden="true" />
				</button>
				<button
					type="button"
					aria-label={playing ? t('timelinePauseReplay') : t('timelinePlayReplay')}
					title={playing ? t('timelinePauseReplay') : t('timelinePlayReplay')}
					disabled={features.length === 0}
					onClick={handleTogglePlay}
					className={`ds-btn h-5 w-5 rounded p-0 disabled:opacity-35 ${
						playing ? 'bg-accent text-white' : 'ds-btn-ghost'
					}`}
				>
					{playing ? (
						<Pause className="h-2.5 w-2.5" aria-hidden="true" />
					) : (
						<Play className="h-2.5 w-2.5" aria-hidden="true" />
					)}
				</button>
				<button
					type="button"
					aria-label={t('timelineStepForward')}
					title={t('timelineStepForward')}
					disabled={!canStepForward}
					onClick={() => {
						setPlaying(false)
						setRollbackIndex(rollbackIndex + 1)
					}}
					className="ds-btn ds-btn-ghost h-5 w-5 rounded p-0 disabled:opacity-35"
				>
					<ChevronRight className="h-3 w-3" aria-hidden="true" />
				</button>
				<button
					type="button"
					aria-label={t('timelineRollEnd')}
					title={t('timelineRollEnd')}
					disabled={!canStepForward}
					onClick={() => {
						setPlaying(false)
						setRollbackIndex(features.length)
					}}
					className="ds-btn ds-btn-ghost h-5 w-5 rounded p-0 disabled:opacity-35"
				>
					<ChevronsRight className="h-3 w-3" aria-hidden="true" />
				</button>
				<span
					className="font-mono-num text-ink-muted px-1 text-[10px]"
					title={t('menuPanelTimeline')}
				>
					{rollbackIndex}/{features.length}
				</span>
			</div>

			{/* 1-Click All | Layer Scope Filter */}
			<button
				type="button"
				onClick={() => setScopeFilter(scopeFilter === 'all' ? 'layer' : 'all')}
				aria-pressed={scopeFilter === 'layer'}
				title={
					scopeFilter === 'layer'
						? `${t('timelineScopeLayer')} → ${t('timelineScopeAll')}`
						: `${t('timelineScopeAll')} → ${t('timelineScopeLayer')}`
				}
				className={`flex h-5 shrink-0 items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition-colors ${
					scopeFilter === 'layer'
						? 'bg-accent-soft text-accent border-transparent'
						: 'border-border-subtle bg-surface text-ink-muted hover:text-ink'
				}`}
			>
				<Layers className="h-2.5 w-2.5" aria-hidden="true" />
				<span>{scopeFilter === 'layer' ? t('timelineScopeLayer') : t('timelineScopeAll')}</span>
			</button>

			<span className="bg-border-subtle h-4 w-px shrink-0" aria-hidden="true" />

			{/* Procedural Feature Icon Track */}
			<div
				ref={trackRef}
				className="flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-x-auto overflow-y-hidden py-0.5"
				onMouseLeave={() => setHoveredFeat(null)}
			>
				{renderRollbackPin(0)}

				{renderedEntries.map((entry) => {
					if (entry.kind === 'collapsed-group') {
						const grp = groupById.get(entry.groupId)
						if (!grp) return null
						const lastMemberIdx = entry.memberIndices[entry.memberIndices.length - 1] ?? 0
						const allFuture = entry.memberIndices.every((idx) => idx >= rollbackIndex)
						const anyStale = entry.members.some((m) => m.stale)
						return (
							<Fragment key={grp.id}>
								<button
									type="button"
									data-feat-idx={lastMemberIdx}
									onClick={() => toggleGroupCollapsed(grp.id)}
									onContextMenu={(e) => openContextMenu(e, 'group', grp.id, lastMemberIdx)}
									title={`${grp.name} (${entry.members.length} features) · Click to expand`}
									className={`border-border-strong bg-surface hover:bg-hover relative inline-flex h-6 shrink-0 items-center gap-1 rounded border px-1.5 text-[10px] font-medium ${
										allFuture ? 'opacity-40' : ''
									}`}
								>
									<span className="text-accent font-mono text-[10px]">+</span>
									<span className="max-w-[72px] truncate">{grp.name}</span>
									<span className="font-mono-num text-ink-faint text-[9.5px]">
										{entry.members.length}
									</span>
									{anyStale && (
										<span className="bg-accent h-1.5 w-1.5 rounded-full" aria-hidden="true" />
									)}
								</button>
								{renderRollbackPin(lastMemberIdx + 1)}
							</Fragment>
						)
					}

					const { feat, idx } = entry
					const isRolledOut = idx >= rollbackIndex
					const isEditing = editingFeatureId === feat.id
					const isSelected = selectedFeatureIds.includes(feat.id)
					const isLayerMatch =
						Boolean(activeDoc.selectedLayerId) &&
						(feat.targetLayerId === activeDoc.selectedLayerId ||
							Boolean(feat.createdLayerIds?.includes(activeDoc.selectedLayerId!)))
					const isDimmedByFilter = scopeFilter === 'layer' && !isLayerMatch
					const hasCost = Boolean(feat.aiMeta && feat.aiMeta.costUsd > 0)
					const tagColor = feat.targetLayerId ? layerColorMap.get(feat.targetLayerId) : undefined
					const bottomBarCls = tagColor
						? COLOR_TAG_BAR[tagColor]
						: HISTORY_OP_ACCENT[feat.iconKind] === 'accent'
							? 'bg-accent'
							: 'bg-border-strong'
					const isDropHere = dropTarget?.idx === idx
					const inGroup = Boolean(feat.groupId && groupById.has(feat.groupId))
					const isCrossHovered = hoveredTimelineFeatureId === feat.id

					return (
						<Fragment key={feat.id}>
							<button
								type="button"
								draggable
								data-feat-idx={idx}
								aria-label={`${feat.label}${feat.targetName ? ` (${feat.targetName})` : ''}${feat.suppressed ? ' (suppressed)' : ''}${feat.stale ? ' (stale AI)' : ''}`}
								aria-current={isEditing ? 'step' : undefined}
								onClick={(e) => handleFeatureClick(feat, idx, e)}
								onDoubleClick={() => handleFeatureDoubleClick(feat)}
								onContextMenu={(e) => openContextMenu(e, 'feature', feat.id, idx)}
								onMouseEnter={(e) => {
									showTooltip(feat, idx, e.currentTarget)
									setHoveredTimelineFeatureId(feat.id)
								}}
								onMouseLeave={() => {
									if (hoveredTimelineFeatureId === feat.id) setHoveredTimelineFeatureId(null)
								}}
								onFocus={(e) => showTooltip(feat, idx, e.currentTarget)}
								onBlur={() => setHoveredFeat(null)}
								onDragStart={(e) => {
									e.stopPropagation()
									e.dataTransfer.effectAllowed = 'move'
									e.dataTransfer.setData('application/x-imagelab-feature-idx', String(idx))
									setDragFromIdx(idx)
								}}
								onDragOver={(e) => {
									if (dragFromIdx === null) return
									e.preventDefault()
									e.stopPropagation()
									const check = canReorderFeature(features, dragFromIdx, idx)
									setDropTarget({ idx, ok: check.ok, reason: check.reason })
								}}
								onDrop={(e) => {
									if (dragFromIdx === null) return
									e.preventDefault()
									e.stopPropagation()
									if (dragFromIdx !== idx) {
										reorderFeature(dragFromIdx, idx)
									}
									setDragFromIdx(null)
									setDropTarget(null)
								}}
								onDragEnd={() => {
									setDragFromIdx(null)
									setDropTarget(null)
								}}
								className={`ds-timeline-tile ${isEditing ? 'is-editing' : ''} ${
									isRolledOut ? 'is-future' : ''
								} ${feat.suppressed ? 'is-suppressed' : ''} ${
									isSelected ? 'is-selected' : ''
								} ${isLayerMatch && !isRolledOut ? 'is-layer-match' : ''} ${
									isDimmedByFilter ? 'opacity-25' : ''
								} ${inGroup ? 'ring-border-strong/60 ring-1 ring-inset' : ''} ${
									isCrossHovered && !isEditing ? 'ring-border-strong bg-accent-soft/50 ring-1' : ''
								} ${
									isDropHere ? (dropTarget.ok ? 'ring-accent ring-2' : 'ring-danger ring-2') : ''
								}`}
							>
								<HistoryOpIcon
									kind={feat.iconKind}
									label={feat.label}
									featureKind={feat.kind}
									className="h-3.5 w-3.5"
								/>
								{(feat.mergeCount ?? 1) > 1 && (
									<span
										className="bg-panel/90 text-accent font-mono-num pointer-events-none absolute -top-1 -right-1 rounded px-0.5 text-[8px] leading-tight font-semibold"
										aria-hidden="true"
									>
										{feat.mergeCount}
									</span>
								)}
								<span
									className={`absolute right-0.5 bottom-0 left-0.5 h-[2px] rounded-full ${bottomBarCls}`}
									aria-hidden="true"
								/>
								{feat.stale ? (
									<span
										className="bg-amber border-surface absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full border"
										aria-hidden="true"
									/>
								) : hasCost ? (
									<span
										className="bg-accent absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full"
										aria-hidden="true"
									/>
								) : null}
							</button>
							{renderRollbackPin(idx + 1)}
						</Fragment>
					)
				})}

				{features.length === 0 && (
					<span className="text-ink-faint px-1 text-[10.5px]">{t('timelineRecipeEmpty')}</span>
				)}
			</div>

			{/* Right Status / In-Place Edit / Rollback Readout */}
			{editingFeat ? (
				<div className="bg-accent-soft flex h-6 shrink-0 items-center gap-1.5 rounded border border-transparent px-2 text-[10.5px]">
					<SlidersHorizontal className="text-accent h-3 w-3 shrink-0" aria-hidden="true" />
					<span className="text-accent max-w-[140px] truncate font-semibold">
						{t('timelineEditBadge')} · {editingFeat.label}
					</span>
					<button
						type="button"
						onClick={endEditFeature}
						title={`${t('timelineDone')} (Esc)`}
						className="bg-accent hover:bg-accent-hover flex h-4 items-center gap-0.5 rounded px-1.5 text-[9.5px] font-semibold text-white"
					>
						<Check className="h-2.5 w-2.5" aria-hidden="true" />
						<span>{t('timelineDone')}</span>
					</button>
				</div>
			) : isRolledBack ? (
				<div className="bg-amber/10 flex h-6 shrink-0 items-center gap-1.5 rounded border border-transparent px-2 text-[10.5px]">
					<Undo2 className="text-accent h-3 w-3 shrink-0" aria-hidden="true" />
					<span className="text-ink font-medium">{t('timelineInsertHere')}</span>
					<button
						type="button"
						onClick={() => setRollbackIndex(features.length)}
						className="border-border-strong bg-surface hover:bg-hover h-4 rounded border px-1.5 text-[9.5px] font-medium"
					>
						{t('timelineEnd')}
					</button>
				</div>
			) : activeHeadFeat ? (
				<div className="ds-badge max-w-[230px] shrink-0">
					<span className="text-ink truncate">
						{activeHeadFeat.label}
						{activeHeadFeat.targetName &&
							!activeHeadFeat.label.includes(activeHeadFeat.targetName) && (
								<span className="text-ink-muted ml-1 font-normal">{activeHeadFeat.targetName}</span>
							)}
						{(activeHeadFeat.mergeCount ?? 1) > 1 && (
							<span className="font-mono-num text-accent ml-1">×{activeHeadFeat.mergeCount}</span>
						)}
					</span>
					{activeHeadFeat.aiMeta && activeHeadFeat.aiMeta.costUsd > 0 && (
						<span className="font-mono-num text-accent shrink-0">
							{formatUsd(activeHeadFeat.aiMeta.costUsd)}
						</span>
					)}
				</div>
			) : null}

			{/* Inline Feature Rename Popover */}
			{renamingFeat && (
				<div
					data-timeline-menu
					className="floating-panel border-border-strong absolute right-3 bottom-9 z-50 flex items-center gap-1.5 border px-2 py-1"
				>
					<input
						id="timeline-feature-rename"
						name="featureName"
						type="text"
						autoFocus
						value={renamingFeat.draft}
						onChange={(e) => setRenamingFeat({ ...renamingFeat, draft: e.target.value })}
						onKeyDown={(e) => {
							if (e.key === 'Enter') {
								renameFeature(renamingFeat.id, renamingFeat.draft)
								setRenamingFeat(null)
							} else if (e.key === 'Escape') {
								setRenamingFeat(null)
							}
						}}
						className="bg-surface border-border-subtle w-44 rounded border px-1.5 py-0.5 text-xs outline-none"
					/>
					<button
						type="button"
						onClick={() => {
							renameFeature(renamingFeat.id, renamingFeat.draft)
							setRenamingFeat(null)
						}}
						className="ds-btn ds-btn-primary h-5 px-2 text-[10px]"
					>
						{t('save')}
					</button>
					<button
						type="button"
						onClick={() => setRenamingFeat(null)}
						aria-label={t('cancel')}
						className="ds-btn ds-btn-ghost h-5 w-5 p-0"
					>
						<X className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>
			)}

			{/* Fusion 360 Right-Click Feature Context Menu */}
			{ctxMenu && (ctxFeature || ctxGroup) && (
				<div
					data-timeline-menu
					role="menu"
					style={{
						position: 'fixed',
						left: ctxMenu.x,
						bottom: Math.max(
							68,
							(typeof window !== 'undefined' ? window.innerHeight : 800) - ctxMenu.y + 8
						)
					}}
					className="bg-surface border-border-strong z-50 flex min-w-48 flex-col rounded-[6px] border p-1 text-xs shadow-[var(--ds-panel-shadow)]"
				>
					{ctxFeature && (
						<>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									beginEditFeature(ctxFeature.id)
									setCtxMenu(null)
								}}
								className="hover:bg-hover flex items-center gap-2 rounded px-2 py-1.5 text-left"
							>
								<SlidersHorizontal className="text-accent h-3.5 w-3.5" aria-hidden="true" />
								<span>{t('timelineEditFeature')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									toggleSuppressed(ctxFeature.id)
									setCtxMenu(null)
								}}
								className="hover:bg-hover flex items-center gap-2 rounded px-2 py-1.5 text-left"
							>
								{ctxFeature.suppressed ? (
									<Eye className="h-3.5 w-3.5" aria-hidden="true" />
								) : (
									<EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
								)}
								<span>
									{ctxFeature.suppressed
										? t('timelineUnsuppressFeature')
										: t('timelineSuppressFeature')}
								</span>
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setRollbackIndex(ctxMenu.idx + 1)
									setCtxMenu(null)
								}}
								className="hover:bg-hover flex items-center gap-2 rounded px-2 py-1.5 text-left"
							>
								<Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
								<span>{t('timelineRollHere')}</span>
							</button>

							{ctxFeature.kind === 'ai-checkpoint' && (
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										setCtxMenu(null)
										void rerunStaleAi(ctxFeature.id)
									}}
									className="hover:bg-hover text-accent flex items-center justify-between gap-2 rounded px-2 py-1.5 text-left font-medium"
								>
									<span className="flex items-center gap-2">
										<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
										<span>{t('timelineRerunAi')}</span>
									</span>
									{ctxFeature.aiMeta && ctxFeature.aiMeta.costUsd > 0 && (
										<span className="font-mono-num text-[10px]">
											{formatUsd(ctxFeature.aiMeta.costUsd)}
										</span>
									)}
								</button>
							)}

							<div role="separator" className="border-border-subtle my-1 border-t" />

							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setRenamingFeat({ id: ctxFeature.id, draft: ctxFeature.label })
									setCtxMenu(null)
								}}
								className="hover:bg-hover flex items-center gap-2 rounded px-2 py-1.5 text-left"
							>
								<Pencil className="h-3.5 w-3.5" aria-hidden="true" />
								<span>{t('timelineRenameFeature')}</span>
							</button>

							{selectedFeatureIds.length >= 2 && (
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										groupFeatures(selectedFeatureIds)
										setSelectedFeatureIds([])
										setCtxMenu(null)
									}}
									className="hover:bg-hover flex items-center gap-2 rounded px-2 py-1.5 text-left"
								>
									<FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
									<span>
										{t('timelineGroupSelected')} ({selectedFeatureIds.length})
									</span>
								</button>
							)}

							{ctxFeature.groupId && (
								<button
									type="button"
									role="menuitem"
									onClick={() => {
										ungroupGroup(ctxFeature.groupId!)
										setCtxMenu(null)
									}}
									className="hover:bg-hover flex items-center gap-2 rounded px-2 py-1.5 text-left"
								>
									<FolderMinus className="h-3.5 w-3.5" aria-hidden="true" />
									<span>{t('timelineUngroup')}</span>
								</button>
							)}

							<div role="separator" className="border-border-subtle my-1 border-t" />

							<button
								type="button"
								role="menuitem"
								onClick={() => {
									deleteFeature(ctxFeature.id)
									setCtxMenu(null)
								}}
								className="hover:bg-hover text-danger flex items-center gap-2 rounded px-2 py-1.5 text-left"
							>
								<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
								<span>{t('timelineDeleteFeature')}</span>
							</button>
						</>
					)}

					{ctxGroup && (
						<>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									toggleGroupCollapsed(ctxGroup.id)
									setCtxMenu(null)
								}}
								className="hover:bg-hover flex items-center gap-2 rounded px-2 py-1.5 text-left"
							>
								<FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
								<span>
									{ctxGroup.collapsed ? t('timelineExpandGroup') : t('timelineCollapseGroup')}
								</span>
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									ungroupGroup(ctxGroup.id)
									setCtxMenu(null)
								}}
								className="hover:bg-hover flex items-center gap-2 rounded px-2 py-1.5 text-left"
							>
								<FolderMinus className="h-3.5 w-3.5" aria-hidden="true" />
								<span>{t('timelineUngroup')}</span>
							</button>
						</>
					)}
				</div>
			)}
		</div>
	)
}
