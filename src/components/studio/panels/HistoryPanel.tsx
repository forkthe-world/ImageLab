// Dockable Photoshop-Style History & Snapshots Panel
// --------------------------------------------------
// Description: Full-height dockable/detachable History panel with named Snapshots,
// 60fps GPU Split-Wipe snapshot comparison, 1-click Branch-to-New-Tab, and an 80-step
// scrollable sparse-delta Undo/Redo log.

import {
	Camera,
	ChevronDown,
	ChevronRight,
	CopyPlus,
	Redo2,
	SplitSquareHorizontal,
	Trash2,
	Undo2
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
	ensureInitialSnapshot,
	getHistoryStateAt,
	snapshotFromDoc
} from '../../../lib/historyDelta'
import { useT } from '../../../lib/i18n'
import { formatUsd } from '../../../lib/pricing'
import { formatShortcut } from '../../../lib/shortcuts'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { HISTORY_OP_ACCENT, HistoryOpIcon } from '../StudioIcons'
import { getActiveCompositor } from '../Viewport'

async function captureMiniSnapshotThumb(
	doc: ReturnType<typeof getActiveDocument>
): Promise<string | undefined> {
	try {
		const comp = getActiveCompositor()
		if (!comp || typeof document === 'undefined') return undefined
		const blob = await comp.exportCompositedBlob(doc, 'image/png', 0.82, false)
		const bmp = await createImageBitmap(blob)
		const maxEdge = 64
		const scale = Math.min(1, maxEdge / Math.max(1, bmp.width, bmp.height))
		const w = Math.max(12, Math.round(bmp.width * scale))
		const h = Math.max(12, Math.round(bmp.height * scale))
		const canvas = document.createElement('canvas')
		canvas.width = w
		canvas.height = h
		canvas.getContext('2d')?.drawImage(bmp, 0, 0, w, h)
		bmp.close()
		const webp = canvas.toDataURL('image/webp', 0.78)
		return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.8)
	} catch {
		return undefined
	}
}

export function HistoryPanel() {
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const compareSnapshotId = useStudioStore((s) => s.compareSnapshotId)
	const wipeEnabled = useStudioStore((s) => s.wipeEnabled)
	const wipeMode = useStudioStore((s) => s.wipeMode)
	const hoveredTimelineFeatureId = useStudioStore((s) => s.hoveredTimelineFeatureId)
	const setHoveredTimelineFeatureId = useStudioStore((s) => s.setHoveredTimelineFeatureId)

	const undo = useStudioStore((s) => s.undo)
	const redo = useStudioStore((s) => s.redo)
	const jumpToHistory = useStudioStore((s) => s.jumpToHistory)
	const captureSnapshot = useStudioStore((s) => s.captureSnapshot)
	const renameSnapshot = useStudioStore((s) => s.renameSnapshot)
	const deleteSnapshot = useStudioStore((s) => s.deleteSnapshot)
	const restoreSnapshot = useStudioStore((s) => s.restoreSnapshot)
	const setCompareSnapshot = useStudioStore((s) => s.setCompareSnapshot)
	const branchHistoryStateToNewDoc = useStudioStore((s) => s.branchHistoryStateToNewDoc)
	const clearUndoHistory = useStudioStore((s) => s.clearUndoHistory)

	const [snapshotsOpen, setSnapshotsOpen] = useState(() => (activeDoc.snapshots?.length ?? 0) > 1)
	const [renamingSnapId, setRenamingSnapId] = useState<string | null>(null)
	const [renameDraft, setRenameDraft] = useState('')
	const activeRowRef = useRef<HTMLDivElement>(null)

	const canUndo = activeDoc.historyIndex > 0
	const canRedo = activeDoc.historyIndex < activeDoc.history.length - 1
	const isSnapshotWipeActive = wipeEnabled && wipeMode === 'history'

	const snapshots = useMemo(() => {
		if (activeDoc.snapshots && activeDoc.snapshots.length > 0) return activeDoc.snapshots
		const initialSnap =
			activeDoc.history.length > 0 ? getHistoryStateAt(activeDoc, 0) : snapshotFromDoc(activeDoc)
		return ensureInitialSnapshot(undefined, initialSnap)
	}, [activeDoc])

	useEffect(() => {
		activeRowRef.current?.scrollIntoView({ block: 'nearest' })
	}, [activeDoc.historyIndex, activeDoc.id])

	const handleCaptureSnapshot = async () => {
		const thumb = await captureMiniSnapshotThumb(activeDoc)
		captureSnapshot(undefined, thumb)
		setSnapshotsOpen(true)
	}

	const startRename = (id: string, currentName: string) => {
		setRenamingSnapId(id)
		setRenameDraft(currentName)
	}

	const commitRename = () => {
		if (renamingSnapId && renameDraft.trim()) {
			renameSnapshot(renamingSnapId, renameDraft)
		}
		setRenamingSnapId(null)
	}

	return (
		<div className="flex min-h-0 flex-1 flex-col overflow-hidden text-xs select-none">
			{/* Top Collapsible Snapshots Shelf */}
			<div className="border-border-subtle shrink-0 border-b">
				<div className="bg-toolbar/60 flex h-7 items-center justify-between gap-1 px-2">
					<button
						type="button"
						onClick={() => setSnapshotsOpen((v) => !v)}
						aria-expanded={snapshotsOpen}
						className="text-ink-muted hover:text-ink flex items-center gap-1 text-[10px] font-semibold tracking-wider uppercase"
					>
						{snapshotsOpen ? (
							<ChevronDown className="h-3 w-3" aria-hidden="true" />
						) : (
							<ChevronRight className="h-3 w-3" aria-hidden="true" />
						)}
						<span>{t('historySnapshots')}</span>
						<span className="font-mono-num text-ink-faint">{snapshots.length}</span>
					</button>

					<button
						type="button"
						onClick={() => void handleCaptureSnapshot()}
						title={t('historyCaptureTooltip')}
						className="ds-btn ds-btn-ghost h-5 gap-1 rounded px-1.5 text-[10px]"
					>
						<Camera className="text-accent h-3 w-3" aria-hidden="true" />
						<span>{t('historySnapshotBtn')}</span>
					</button>
				</div>

				{snapshotsOpen && (
					<div className="max-h-36 space-y-0.5 overflow-y-auto p-1.5">
						{snapshots.map((snap) => {
							const isComparing = isSnapshotWipeActive && compareSnapshotId === snap.id
							const thumbSrc =
								snap.thumbDataUrl ??
								[...snap.snapshot.layers].reverse().find((l) => l.visible && l.srcDataUrl)
									?.srcDataUrl ??
								snap.snapshot.layers.find((l) => l.srcDataUrl)?.srcDataUrl
							return (
								<div
									key={snap.id}
									className={`group flex items-center gap-1.5 rounded px-1.5 py-1 transition-colors ${
										isComparing
											? 'bg-accent-soft/80 border border-transparent'
											: 'hover:bg-hover border border-transparent'
									}`}
								>
									{/* Mini Snapshot Thumbnail */}
									<button
										type="button"
										onClick={() => restoreSnapshot(snap.id)}
										title={`Restore "${snap.name}"`}
										className="checker-bg border-border-subtle flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-[3px] border"
									>
										{thumbSrc ? (
											<img
												src={thumbSrc}
												alt=""
												className="h-full w-full object-contain"
												draggable={false}
											/>
										) : (
											<Camera className="text-ink-faint h-3 w-3" aria-hidden="true" />
										)}
									</button>

									{/* Name / Inline Rename */}
									<div className="min-w-0 flex-1">
										{renamingSnapId === snap.id ? (
											<input
												id={`history-snap-rename-${snap.id}`}
												name="snapshotName"
												type="text"
												autoFocus
												value={renameDraft}
												onChange={(e) => setRenameDraft(e.target.value)}
												onBlur={commitRename}
												onKeyDown={(e) => {
													if (e.key === 'Enter') commitRename()
													else if (e.key === 'Escape') setRenamingSnapId(null)
												}}
												className="bg-surface border-border-strong w-full rounded border px-1 py-0.5 text-[11px] outline-none"
											/>
										) : (
											<button
												type="button"
												onClick={() => restoreSnapshot(snap.id)}
												onDoubleClick={() => startRename(snap.id, snap.name)}
												title={t('historyRestoreHint')}
												className="text-ink block w-full truncate text-left text-[11px] font-medium"
											>
												{snap.name}
											</button>
										)}
									</div>

									{/* Snapshot Micro Actions: Split-Wipe Compare, Branch, Delete */}
									<div className="flex shrink-0 items-center gap-0.5">
										<button
											type="button"
											onClick={() => setCompareSnapshot(snap.id)}
											aria-pressed={isComparing}
											title={
												isComparing ? t('historyStopCompare') : `${t('splitWipe')} · ${snap.name}`
											}
											className={`flex h-5 w-5 items-center justify-center rounded ${
												isComparing
													? 'bg-accent text-white'
													: 'text-ink-muted hover:bg-surface hover:text-ink'
											}`}
										>
											<SplitSquareHorizontal className="h-3 w-3" aria-hidden="true" />
										</button>
										<button
											type="button"
											onClick={() =>
												branchHistoryStateToNewDoc({ kind: 'snapshot', snapshotId: snap.id })
											}
											title={`${t('historyBranchToTab')} · ${snap.name}`}
											className="text-ink-muted hover:bg-surface hover:text-ink flex h-5 w-5 items-center justify-center rounded opacity-70 group-hover:opacity-100"
										>
											<CopyPlus className="h-3 w-3" aria-hidden="true" />
										</button>
										{!snap.isInitial && (
											<button
												type="button"
												onClick={() => deleteSnapshot(snap.id)}
												title={`${t('delete')} · ${snap.name}`}
												className="text-ink-muted hover:text-danger flex h-5 w-5 items-center justify-center rounded opacity-0 group-hover:opacity-100 focus:opacity-100"
											>
												<Trash2 className="h-3 w-3" aria-hidden="true" />
											</button>
										)}
									</div>
								</div>
							)
						})}
					</div>
				)}
			</div>

			{/* Scrollable 80-Step Linear Undo/Redo Action Stack */}
			<div
				role="list"
				aria-label={t('historySessionLabel')}
				className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-1.5"
			>
				{activeDoc.history.map((op, idx) => {
					const isCurrent = idx === activeDoc.historyIndex
					const isFuture = idx > activeDoc.historyIndex
					const hasCost = typeof op.costUsd === 'number' && op.costUsd > 0
					const isAccent = HISTORY_OP_ACCENT[op.kind] === 'accent'
					const isCrossHovered = Boolean(
						hoveredTimelineFeatureId && op.featureId === hoveredTimelineFeatureId
					)
					return (
						<div
							key={op.id}
							ref={isCurrent ? activeRowRef : undefined}
							role="listitem"
							onMouseEnter={() => {
								if (op.featureId) setHoveredTimelineFeatureId(op.featureId)
							}}
							onMouseLeave={() => {
								if (op.featureId && hoveredTimelineFeatureId === op.featureId) {
									setHoveredTimelineFeatureId(null)
								}
							}}
							className={`group flex items-center gap-1.5 rounded-r border-l-2 pr-1 pl-1.5 transition-colors ${
								isCurrent
									? 'bg-accent-soft/85 text-ink border-transparent font-semibold'
									: isCrossHovered
										? 'bg-accent-soft/45 text-ink border-transparent'
										: isFuture
											? 'hover:bg-hover/60 border-transparent opacity-45 hover:opacity-75'
											: 'hover:bg-hover text-ink border-transparent'
							}`}
						>
							<button
								type="button"
								aria-current={isCurrent ? 'step' : undefined}
								onClick={() => jumpToHistory(idx)}
								title={
									[op.label, op.targetName, op.detail].filter(Boolean).join(' · ') +
									` (#${idx + 1})`
								}
								className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
							>
								<HistoryOpIcon
									kind={op.kind}
									label={op.label}
									featureKind={op.featureKind}
									className="h-3.5 w-3.5 shrink-0"
								/>
								<span className="flex min-w-0 flex-1 items-baseline gap-1 truncate text-[11px]">
									<span className="truncate">{op.label}</span>
									{op.targetName && !op.label.includes(op.targetName) && (
										<span className="text-ink-muted truncate text-[10px] font-normal">
											{op.targetName}
										</span>
									)}
									{(op.mergeCount ?? 1) > 1 && (
										<span className="font-mono-num text-accent shrink-0 text-[9.5px]">
											×{op.mergeCount}
										</span>
									)}
								</span>
								{hasCost && (
									<span className="font-mono-num text-accent shrink-0 text-[10px] font-semibold">
										{formatUsd(op.costUsd!)}
									</span>
								)}
								{!hasCost && op.detail && (
									<span className="font-mono-num text-ink-faint shrink-0 text-[9.5px] font-normal">
										{op.detail}
									</span>
								)}
								{!hasCost && !op.detail && isAccent && (
									<span
										className="bg-accent/70 h-1.5 w-1.5 shrink-0 rounded-full"
										aria-hidden="true"
									/>
								)}
								{!op.detail && (
									<span className="font-mono-num text-ink-faint shrink-0 text-[9.5px]">
										#{idx + 1}
									</span>
								)}
							</button>

							<button
								type="button"
								onClick={() => branchHistoryStateToNewDoc({ kind: 'history', index: idx })}
								title={`${t('historyBranchToTab')} (#${idx + 1})`}
								aria-label={`${t('historyBranchToTab')} (#${idx + 1})`}
								className="text-ink-muted hover:bg-surface hover:text-ink flex h-5 w-5 shrink-0 items-center justify-center rounded opacity-0 group-hover:opacity-100 focus:opacity-100"
							>
								<CopyPlus className="h-3 w-3" aria-hidden="true" />
							</button>
						</div>
					)
				})}
			</div>

			{/* Compact Bottom Action Dock */}
			<div className="border-border-subtle bg-toolbar/70 flex h-7 shrink-0 items-center justify-between gap-1 border-t px-1.5">
				<div className="flex items-center gap-0.5">
					<button
						type="button"
						onClick={undo}
						disabled={!canUndo}
						title={`${t('undo')} (${formatShortcut('Ctrl+Z')})`}
						aria-label={t('undo')}
						className="ds-btn ds-btn-ghost h-5 w-5 rounded p-0 disabled:opacity-35"
					>
						<Undo2 className="h-3 w-3" aria-hidden="true" />
					</button>
					<button
						type="button"
						onClick={redo}
						disabled={!canRedo}
						title={`${t('redo')} (${formatShortcut('Ctrl+Shift+Z')})`}
						aria-label={t('redo')}
						className="ds-btn ds-btn-ghost h-5 w-5 rounded p-0 disabled:opacity-35"
					>
						<Redo2 className="h-3 w-3" aria-hidden="true" />
					</button>
					<span className="bg-border-subtle mx-0.5 h-3.5 w-px" aria-hidden="true" />
					<button
						type="button"
						onClick={() => void handleCaptureSnapshot()}
						title={t('historyCaptureTooltip')}
						aria-label={t('historySnapshotBtn')}
						className="ds-btn ds-btn-ghost h-5 w-5 rounded p-0"
					>
						<Camera className="h-3 w-3" aria-hidden="true" />
					</button>
					<button
						type="button"
						onClick={() =>
							branchHistoryStateToNewDoc({ kind: 'history', index: activeDoc.historyIndex })
						}
						title={t('historyBranchToTab')}
						aria-label={t('historyBranchToTab')}
						className="ds-btn ds-btn-ghost h-5 w-5 rounded p-0"
					>
						<CopyPlus className="h-3 w-3" aria-hidden="true" />
					</button>
					<button
						type="button"
						onClick={clearUndoHistory}
						disabled={activeDoc.history.length <= 1}
						title={t('historyClearUndoTitle')}
						aria-label={t('historyClearUndo')}
						className="ds-btn ds-btn-ghost hover:text-danger h-5 w-5 rounded p-0 disabled:opacity-35"
					>
						<Trash2 className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>

				<span className="font-mono-num text-ink-muted text-[10px]">
					{activeDoc.historyIndex + 1}/{activeDoc.history.length}
				</span>
			</div>
		</div>
	)
}
