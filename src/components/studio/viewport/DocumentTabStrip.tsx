// Reusable Document Tab Strip (AppBar Hybrid & Per-Pane / Floating Headers)
// -------------------------------------------------------------------------
// Description: Shared document tab bar supporting drag-to-split/float/tear-off, inline rename,
// mirror-view badges (#2), live zoom readout, per-pane channel switcher, pop-out to OS window,
// and full Photoshop-style tab context menu with unsaved-changes confirmation.

import {
	AppWindow,
	Check,
	ChevronDown,
	ChevronLeft,
	ChevronRight,
	Columns2,
	CopyPlus,
	Plus,
	X
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { requestStudioConfirm } from '../../../lib/confirmDialog'
import { defaultProjectFileName } from '../../../lib/container'
import { saveProjectContainerAsync } from '../../../lib/containerClient'
import {
	computeDocumentIdsToClose,
	isDocumentDirty,
	type CloseTabMode
} from '../../../lib/documentTabs'
import { saveBytesToDocHandle } from '../../../lib/fileHandles'
import { useT, useTr } from '../../../lib/i18n'
import type { ViewChannel } from '../../../lib/types'
import { getDocViewCount, getDocViewOrdinal, type DocViewTab } from '../../../lib/viewportLayout'
import { useStudioStore } from '../../../store/studioStore'
import { useDocTabDrag } from './docTabDragContext'

export interface DocumentTabStripProps {
	variant: 'appbar' | 'pane' | 'floating'
	paneId: string
	tabs: DocViewTab[]
	activeViewId: string
	isActivePane: boolean
	paneZoom?: number
	showNewButton?: boolean
	onActivateView: (viewId: string) => void
}

const CHANNEL_OPTIONS: ReadonlyArray<{ id: ViewChannel | 'global'; label: string }> = [
	{ id: 'global', label: 'Global' },
	{ id: 'composite', label: 'RGB' },
	{ id: 'alpha', label: 'Alpha' },
	{ id: 'normals', label: 'Normals' },
	{ id: 'depth', label: 'Depth' },
	{ id: 'mask', label: 'Mask' }
]

export function DocumentTabStrip({
	variant,
	paneId,
	tabs,
	activeViewId,
	isActivePane,
	paneZoom,
	showNewButton = true,
	onActivateView
}: DocumentTabStripProps) {
	const tr = useTr()
	const t = useT()
	const documents = useStudioStore((s) => s.documents)
	const viewportLayout = useStudioStore((s) => s.viewportLayout)
	const closeDocuments = useStudioStore((s) => s.closeDocuments)
	const closeDocView = useStudioStore((s) => s.closeDocView)
	const duplicateDocument = useStudioStore((s) => s.duplicateDocument)
	const renameDocument = useStudioStore((s) => s.renameDocument)
	const markDocumentSaved = useStudioStore((s) => s.markDocumentSaved)
	const setNewDocOpen = useStudioStore((s) => s.setNewDocOpen)
	const openDuplicateDocView = useStudioStore((s) => s.openDuplicateDocView)
	const moveDocViewTab = useStudioStore((s) => s.moveDocViewTab)
	const setDocViewChannelOverride = useStudioStore((s) => s.setDocViewChannelOverride)
	const popOutDocView = useStudioStore((s) => s.popOutDocView)
	const showToast = useStudioStore((s) => s.showToast)

	const {
		draggingViewId,
		dragMode,
		dragSourceContainerId,
		dragTranslateX,
		startDocTabDrag,
		consumeSuppressTabClick
	} = useDocTabDrag()

	const [editingViewId, setEditingViewId] = useState<string | null>(null)
	const [editingName, setEditingName] = useState('')
	const [tabMenu, setTabMenu] = useState<{
		viewId: string
		docId: string
		x: number
		y: number
	} | null>(null)
	const [overflowMenuPos, setOverflowMenuPos] = useState<{ top: number; left: number } | null>(null)
	const [scrollState, setScrollState] = useState({
		canLeft: false,
		canRight: false,
		hiddenCount: 0
	})
	const tabMenuRef = useRef<HTMLDivElement>(null)
	const scrollerRef = useRef<HTMLDivElement>(null)
	const overflowBtnRef = useRef<HTMLButtonElement>(null)
	const overflowMenuRef = useRef<HTMLDivElement>(null)

	const measureScrollOverflow = useCallback(() => {
		const el = scrollerRef.current
		if (!el) return
		const canLeft = el.scrollLeft > 4
		const canRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
		let hiddenCount = 0
		if (canLeft || canRight) {
			const elRect = el.getBoundingClientRect()
			const children = el.querySelectorAll<HTMLElement>('[data-doc-view-id]')
			for (const child of children) {
				const r = child.getBoundingClientRect()
				if (r.right < elRect.left + 16 || r.left > elRect.right - 16) {
					hiddenCount += 1
				}
			}
			if (hiddenCount === 0) hiddenCount = 1
		}
		setScrollState((prev) =>
			prev.canLeft === canLeft && prev.canRight === canRight && prev.hiddenCount === hiddenCount
				? prev
				: { canLeft, canRight, hiddenCount }
		)
	}, [])

	useEffect(() => {
		const el = scrollerRef.current
		if (!el) return
		measureScrollOverflow()
		const ro =
			typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureScrollOverflow) : null
		ro?.observe(el)
		el.addEventListener('scroll', measureScrollOverflow, { passive: true })
		return () => {
			ro?.disconnect()
			el.removeEventListener('scroll', measureScrollOverflow)
		}
	}, [measureScrollOverflow, tabs.length, activeViewId])

	useEffect(() => {
		if (draggingViewId) return
		const el = scrollerRef.current
		if (!el) return
		const activeEl = el.querySelector<HTMLElement>(
			`[data-doc-view-id="${CSS.escape(activeViewId)}"]`
		)
		activeEl?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
		const raf = requestAnimationFrame(measureScrollOverflow)
		return () => cancelAnimationFrame(raf)
	}, [activeViewId, tabs.length, draggingViewId, measureScrollOverflow])

	useEffect(() => {
		if (!overflowMenuPos) return
		const onPointerDown = (e: PointerEvent) => {
			const target = e.target as Node | null
			if (overflowMenuRef.current?.contains(target) || overflowBtnRef.current?.contains(target)) {
				return
			}
			setOverflowMenuPos(null)
		}
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') setOverflowMenuPos(null)
		}
		window.addEventListener('pointerdown', onPointerDown)
		window.addEventListener('keydown', onKeyDown)
		return () => {
			window.removeEventListener('pointerdown', onPointerDown)
			window.removeEventListener('keydown', onKeyDown)
		}
	}, [overflowMenuPos])

	useEffect(() => {
		if (!tabMenu) return
		const onPointerDown = (e: PointerEvent) => {
			if (tabMenuRef.current?.contains(e.target as Node)) return
			setTabMenu(null)
		}
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') setTabMenu(null)
		}
		window.addEventListener('pointerdown', onPointerDown)
		window.addEventListener('keydown', onKeyDown)
		return () => {
			window.removeEventListener('pointerdown', onPointerDown)
			window.removeEventListener('keydown', onKeyDown)
		}
	}, [tabMenu])

	const quickSaveDoc = async (docId: string): Promise<boolean> => {
		const targetDoc = documents.find((d) => d.id === docId)
		if (!targetDoc) return false
		try {
			const bytes = await saveProjectContainerAsync(targetDoc)
			const safeName = targetDoc.sourceFileName || defaultProjectFileName(targetDoc.name)
			const res = await saveBytesToDocHandle(targetDoc.id, safeName, bytes, false)
			if (res.saved) {
				markDocumentSaved(targetDoc.id, res.fileName ?? safeName)
				showToast(`Saved ${res.fileName ?? safeName}`, 'success')
				return true
			}
			return false
		} catch (err) {
			showToast(err instanceof Error ? err.message : 'Save failed', 'error')
			return false
		}
	}

	const handleCloseViewOrDocs = async (viewId: string, docId: string, mode: CloseTabMode) => {
		if (mode === 'single' && getDocViewCount(viewportLayout, docId) > 1) {
			// Closing a duplicate mirror view never discards the underlying document
			closeDocView(viewId)
			return
		}
		const ids = computeDocumentIdsToClose(documents, docId, mode)
		if (ids.length === 0) return
		const idSet = new Set(ids)
		const dirtyDocs = documents.filter((d) => idSet.has(d.id) && isDocumentDirty(d))
		if (dirtyDocs.length === 1) {
			const dirtyDoc = dirtyDocs[0]!
			const action = await requestStudioConfirm({
				title: t('unsavedChangesTitle'),
				message: t('unsavedCloseConfirm'),
				items: [dirtyDoc.name],
				confirmId: 'discard',
				confirmLabel: t('discardAndClose'),
				confirmTone: 'danger',
				saveLabel: t('saveAndClose'),
				cancelLabel: t('cancel')
			})
			if (action === 'cancel') return
			if (action === 'save') {
				const saved = await quickSaveDoc(dirtyDoc.id)
				if (!saved) return
			}
		} else if (dirtyDocs.length > 1) {
			const action = await requestStudioConfirm({
				title: t('unsavedChangesTitle'),
				message: t('unsavedCloseMultipleConfirm'),
				items: dirtyDocs.map((d) => d.name),
				confirmId: 'discard',
				confirmLabel: t('discardAndClose'),
				confirmTone: 'danger',
				cancelLabel: t('cancel')
			})
			if (action === 'cancel') return
		}
		closeDocuments(ids)
	}

	const activeTab = tabs.find((tb) => tb.viewId === activeViewId) ?? tabs[0] ?? null
	const dataAttr =
		variant === 'floating' ? { 'data-doc-floating-tabs': paneId } : { 'data-doc-pane-tabs': paneId }
	const isOverflowing = scrollState.canLeft || scrollState.canRight
	const fadeFromCls =
		variant === 'appbar' ? 'from-appbar via-appbar/90' : 'from-toolbar via-toolbar/90'

	const nudgeScroll = (dx: number) => {
		scrollerRef.current?.scrollBy({ left: dx, behavior: 'smooth' })
	}

	const toggleOverflowMenu = () => {
		if (overflowMenuPos) {
			setOverflowMenuPos(null)
			return
		}
		const rect = overflowBtnRef.current?.getBoundingClientRect()
		if (rect) {
			const menuW = 240
			const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.right - menuW))
			const top = Math.min(window.innerHeight - 160, rect.bottom + 4)
			setOverflowMenuPos({ top, left })
		}
	}

	return (
		<>
			<div
				className={`flex min-w-0 flex-1 items-end gap-0.5 overflow-hidden ${
					variant === 'appbar' ? 'h-full pt-[5px]' : 'relative z-10 -mb-px h-full px-1 pt-[3px]'
				}`}
			>
				<div className="relative flex h-full min-w-0 flex-1 items-end overflow-hidden">
					{scrollState.canLeft && (
						<button
							type="button"
							aria-label={tr('Scroll open files left')}
							title={tr('Scroll left')}
							onClick={() => nudgeScroll(-180)}
							className={`${fadeFromCls} text-ink-muted hover:text-ink absolute top-0 bottom-0 left-0 z-10 flex w-6 items-center justify-start bg-gradient-to-r to-transparent pl-0.5`}
						>
							<ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					)}
					<div
						ref={scrollerRef}
						{...dataAttr}
						onWheel={(e) => {
							const el = scrollerRef.current
							if (!el || el.scrollWidth <= el.clientWidth) return
							if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
								el.scrollLeft += e.deltaY
							}
						}}
						className="ds-rail-scroller ds-tab-scroll-fade flex h-full min-w-0 flex-1 items-end gap-1 overflow-x-auto overflow-y-hidden"
					>
						{tabs.map((tab) => {
							const doc = documents.find((d) => d.id === tab.docId)
							if (!doc) return null
							const isActiveTab = tab.viewId === activeViewId
							const isDirty = isDocumentDirty(doc)
							const viewCount = getDocViewCount(viewportLayout, doc.id)
							const ordinal = viewCount > 1 ? getDocViewOrdinal(viewportLayout, tab.viewId) : 0
							const isSliding =
								draggingViewId === tab.viewId &&
								dragMode === 'slide' &&
								dragSourceContainerId === paneId
							const isDetaching = draggingViewId === tab.viewId && dragMode === 'dock'

							return (
								<div
									key={tab.viewId}
									data-doc-view-id={tab.viewId}
									style={
										isSliding
											? { transform: `translateX(${dragTranslateX}px)`, zIndex: 20 }
											: undefined
									}
									onPointerDown={(e) => {
										if ((e.target as HTMLElement).closest('button[data-close-tab], input')) return
										startDocTabDrag(tab.viewId, doc.id, doc.name, e)
									}}
									onDragStart={(e) => e.preventDefault()}
									onContextMenu={(e) => {
										e.preventDefault()
										setTabMenu({
											viewId: tab.viewId,
											docId: doc.id,
											x: Math.min(window.innerWidth - 220, e.clientX),
											y: Math.max(36, e.clientY)
										})
									}}
									onAuxClick={(e) => {
										if (e.button === 1) {
											e.preventDefault()
											void handleCloseViewOrDocs(tab.viewId, doc.id, 'single')
										}
									}}
									className={`relative flex max-w-[220px] shrink-0 items-center gap-1.5 rounded-t-[6px] px-2.5 text-xs transition-colors select-none ${
										isSliding
											? `ds-glass-tab z-20 cursor-grabbing font-semibold shadow-md ${variant === 'appbar' ? 'h-[30px]' : 'h-[25px]'}`
											: isActiveTab
												? isActivePane
													? `ds-glass-tab z-10 cursor-grab font-semibold active:cursor-grabbing ${variant === 'appbar' ? 'h-[30px]' : 'h-[25px]'}`
													: `ds-glass-tab-muted z-10 cursor-grab font-medium active:cursor-grabbing ${variant === 'appbar' ? 'h-[30px]' : 'h-[25px]'}`
												: `text-ink-muted hover:bg-surface/45 hover:text-ink cursor-grab rounded-[5px] border border-transparent active:cursor-grabbing ${variant === 'appbar' ? 'mb-[3px] h-[24px]' : 'mb-[3px] h-[21px]'}`
									} ${isDetaching ? 'opacity-40' : ''}`}
								>
									{editingViewId === tab.viewId ? (
										<input
											id={`doc-tab-rename-${tab.viewId}`}
											name="documentTabName"
											type="text"
											value={editingName}
											autoFocus
											onChange={(e) => setEditingName(e.target.value)}
											onBlur={() => {
												renameDocument(doc.id, editingName)
												setEditingViewId(null)
											}}
											onKeyDown={(e) => {
												if (e.key === 'Enter') {
													renameDocument(doc.id, editingName)
													setEditingViewId(null)
												} else if (e.key === 'Escape') {
													setEditingViewId(null)
												}
											}}
											className="bg-well w-28 rounded px-1 text-xs"
										/>
									) : (
										<button
											type="button"
											onClick={() => {
												if (consumeSuppressTabClick()) return
												onActivateView(tab.viewId)
											}}
											onDoubleClick={() => {
												setEditingViewId(tab.viewId)
												setEditingName(doc.name)
											}}
											title={`${doc.name} — drag tab to split, float, or pop out`}
											className="flex min-w-0 items-center gap-1 truncate text-left"
										>
											{isDirty && (
												<span
													className="bg-accent inline-block h-1.5 w-1.5 shrink-0 rounded-full"
													title={tr('Unsaved changes')}
													aria-label={tr('Unsaved changes')}
												/>
											)}
											<span className="truncate">{doc.name}</span>
											{ordinal > 0 && (
												<span className="bg-accent-soft text-accent font-mono-num shrink-0 rounded px-1 text-[9.5px] font-semibold">
													:{ordinal}
												</span>
											)}
											{variant !== 'appbar' && isActiveTab && paneZoom !== undefined && (
												<span className="text-ink-faint font-mono-num shrink-0 text-[10px]">
													{Math.round(paneZoom * 100)}%
												</span>
											)}
										</button>
									)}
									<button
										type="button"
										data-close-tab="true"
										aria-label={`Close ${doc.name}`}
										onClick={() => void handleCloseViewOrDocs(tab.viewId, doc.id, 'single')}
										className="hover:text-ink text-ink-faint shrink-0 rounded p-0.5"
									>
										<X className="h-3 w-3" aria-hidden="true" />
									</button>
								</div>
							)
						})}

						{showNewButton && !isOverflowing && (
							<button
								type="button"
								aria-label={t('newProject')}
								title={t('newProject')}
								onClick={() => setNewDocOpen(true)}
								className="hover:bg-hover text-ink-muted mb-[3px] shrink-0 rounded p-1"
							>
								<Plus className="h-3.5 w-3.5" aria-hidden="true" />
							</button>
						)}
					</div>
					{scrollState.canRight && (
						<button
							type="button"
							aria-label={tr('Scroll open files right')}
							title={tr('Scroll right')}
							onClick={() => nudgeScroll(180)}
							className={`${fadeFromCls} text-ink-muted hover:text-ink absolute top-0 right-0 bottom-0 z-10 flex w-6 items-center justify-end bg-gradient-to-l to-transparent pr-0.5`}
						>
							<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					)}
				</div>

				{/* Pinned Overflow Indicator (+N hidden files) & New Project Button */}
				{isOverflowing && (
					<div className="border-border-subtle mb-[3px] ml-0.5 flex shrink-0 items-center gap-0.5 border-l pl-1">
						<button
							ref={overflowBtnRef}
							type="button"
							aria-haspopup="menu"
							aria-expanded={Boolean(overflowMenuPos)}
							aria-label={`${tabs.length} open files (${scrollState.hiddenCount} more)`}
							title={`${tabs.length} open files (${scrollState.hiddenCount} off-screen) — click to switch`}
							onClick={toggleOverflowMenu}
							className={`font-mono-num flex h-6 items-center gap-0.5 rounded border px-1.5 text-[10.5px] font-semibold transition-colors ${
								overflowMenuPos
									? 'bg-accent text-on-accent border-transparent'
									: 'bg-accent-soft text-accent-ink hover:border-border-strong border-transparent'
							}`}
						>
							<span>+{scrollState.hiddenCount}</span>
							<ChevronDown className="h-3 w-3" aria-hidden="true" />
						</button>
						{showNewButton && (
							<button
								type="button"
								aria-label={t('newProject')}
								title={t('newProject')}
								onClick={() => setNewDocOpen(true)}
								className="hover:bg-hover text-ink-muted hover:text-ink flex h-6 w-6 shrink-0 items-center justify-center rounded"
							>
								<Plus className="h-3.5 w-3.5" aria-hidden="true" />
							</button>
						)}
					</div>
				)}
			</div>

			{/* Right-side Per-Pane Micro Controls (Channel Override + Pop-Out to OS Window) */}
			{variant !== 'appbar' && activeTab && (
				<div className="flex shrink-0 items-center gap-0.5 pr-1">
					<select
						id={`pane-channel-${paneId}`}
						name="paneViewChannel"
						aria-label={tr('Pane view channel')}
						title={tr('Per-pane view channel override')}
						value={activeTab.channelOverride ?? 'global'}
						onChange={(e) => {
							const val = e.target.value
							setDocViewChannelOverride(
								activeTab.viewId,
								val === 'global' ? null : (val as ViewChannel)
							)
						}}
						className="bg-surface border-border-subtle h-5 rounded border px-1 text-[10px]"
					>
						{CHANNEL_OPTIONS.map((ch) => (
							<option key={ch.id} value={ch.id}>
								{ch.label}
							</option>
						))}
					</select>
					<button
						type="button"
						title={tr('Open live mirror view of this document')}
						aria-label={tr('Open live mirror view')}
						onClick={() => openDuplicateDocView(activeTab.docId, 'split-right')}
						className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
					>
						<CopyPlus className="h-3 w-3" aria-hidden="true" />
					</button>
					<button
						type="button"
						title={tr('Pop out view to separate OS window')}
						aria-label={tr('Pop out view to OS window')}
						onClick={(e) => {
							const paneEl = e.currentTarget.closest<HTMLElement>('[data-doc-pane]')
							const rect = paneEl?.getBoundingClientRect()
							const centerFrac = rect
								? (rect.left + rect.width * 0.5) / Math.max(1, window.innerWidth)
								: 0.5
							const preferSide =
								centerFrac < 0.42 ? 'left' : centerFrac > 0.58 ? 'right' : undefined
							void popOutDocView(activeTab.viewId, { preferSide, autoMaximize: true })
						}}
						className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
					>
						<AppWindow className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>
			)}

			{/* Document Tab Context Menu */}
			{tabMenu &&
				(() => {
					const targetDoc = documents.find((d) => d.id === tabMenu.docId)
					if (!targetDoc) return null
					const targetIdx = documents.findIndex((d) => d.id === targetDoc.id)
					const hasRight = targetIdx !== -1 && targetIdx < documents.length - 1
					const hasSaved = documents.some((d) => !isDocumentDirty(d))
					return (
						<div
							ref={tabMenuRef}
							role="menu"
							aria-label={tr('Document tab actions')}
							style={{ left: tabMenu.x, top: tabMenu.y }}
							className="floating-panel fixed z-[80] w-56 p-1 text-xs shadow-xl"
						>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setTabMenu(null)
									openDuplicateDocView(targetDoc.id, 'split-right')
								}}
								className="hover:bg-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left"
							>
								<CopyPlus className="text-accent h-3.5 w-3.5" aria-hidden="true" />
								<span>
									{tr('New Window for')} {targetDoc.name}
								</span>
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setTabMenu(null)
									moveDocViewTab(tabMenu.viewId, { kind: 'pane-split', paneId, edge: 'right' })
								}}
								className="hover:bg-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left"
							>
								<Columns2 className="text-ink-muted h-3.5 w-3.5" aria-hidden="true" />
								<span>{tr('Move to Split Right')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setTabMenu(null)
									moveDocViewTab(tabMenu.viewId, { kind: 'float', x: 140, y: 108 })
								}}
								className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1.5 text-left"
							>
								<span>{tr('Float in Window')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setTabMenu(null)
									void popOutDocView(tabMenu.viewId)
								}}
								className="hover:bg-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left"
							>
								<AppWindow className="text-accent h-3.5 w-3.5" aria-hidden="true" />
								<span>{tr('Pop Out to OS Window')}</span>
							</button>
							<div className="border-border-subtle my-1 border-t" role="separator" />
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setTabMenu(null)
									duplicateDocument(targetDoc.id)
								}}
								className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1.5 text-left"
							>
								<span>{t('tabDuplicate')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setTabMenu(null)
									setEditingViewId(tabMenu.viewId)
									setEditingName(targetDoc.name)
								}}
								className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1.5 text-left"
							>
								<span>{t('tabRename')}</span>
							</button>
							<div className="border-border-subtle my-1 border-t" role="separator" />
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									setTabMenu(null)
									void handleCloseViewOrDocs(tabMenu.viewId, targetDoc.id, 'single')
								}}
								className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1.5 text-left"
							>
								<span>{t('tabClose')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								disabled={documents.length <= 1}
								onClick={() => {
									setTabMenu(null)
									void handleCloseViewOrDocs(tabMenu.viewId, targetDoc.id, 'others')
								}}
								className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1.5 text-left disabled:opacity-40"
							>
								<span>{t('tabCloseOthers')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								disabled={!hasRight}
								onClick={() => {
									setTabMenu(null)
									void handleCloseViewOrDocs(tabMenu.viewId, targetDoc.id, 'right')
								}}
								className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1.5 text-left disabled:opacity-40"
							>
								<span>{t('tabCloseRight')}</span>
							</button>
							<button
								type="button"
								role="menuitem"
								disabled={!hasSaved}
								onClick={() => {
									setTabMenu(null)
									void handleCloseViewOrDocs(tabMenu.viewId, targetDoc.id, 'saved')
								}}
								className="hover:bg-hover flex w-full items-center justify-between rounded px-2 py-1.5 text-left disabled:opacity-40"
							>
								<span>{t('tabCloseSaved')}</span>
							</button>
						</div>
					)
				})()}

			{/* Portaled Open-Files Overflow Popover */}
			{overflowMenuPos &&
				typeof document !== 'undefined' &&
				createPortal(
					<div
						ref={overflowMenuRef}
						role="menu"
						aria-label={tr('All open files')}
						style={{ top: overflowMenuPos.top, left: overflowMenuPos.left }}
						className="floating-panel fixed z-[85] max-h-72 w-60 overflow-y-auto p-1 text-xs"
					>
						<div className="border-border-subtle text-ink-faint mb-1 flex items-center justify-between border-b px-2 py-1 text-[10px] font-semibold tracking-wide uppercase">
							<span>{tr('Open Files')}</span>
							<span className="font-mono-num">{tabs.length}</span>
						</div>
						{tabs.map((tab) => {
							const doc = documents.find((d) => d.id === tab.docId)
							if (!doc) return null
							const isActiveTab = tab.viewId === activeViewId
							const isDirty = isDocumentDirty(doc)
							const viewCount = getDocViewCount(viewportLayout, doc.id)
							const ordinal = viewCount > 1 ? getDocViewOrdinal(viewportLayout, tab.viewId) : 0
							return (
								<div
									key={tab.viewId}
									className={`group flex items-center gap-1 rounded px-1.5 py-1 ${
										isActiveTab ? 'bg-accent-soft text-accent-ink font-medium' : 'hover:bg-hover'
									}`}
								>
									<button
										type="button"
										role="menuitem"
										onClick={() => {
											setOverflowMenuPos(null)
											onActivateView(tab.viewId)
										}}
										className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
									>
										<span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
											{isActiveTab ? (
												<Check className="text-accent h-3 w-3" aria-hidden="true" />
											) : isDirty ? (
												<span
													className="bg-accent inline-block h-1.5 w-1.5 rounded-full"
													title={tr('Unsaved changes')}
												/>
											) : null}
										</span>
										<span className="truncate">{doc.name}</span>
										{isActiveTab && isDirty && (
											<span
												className="bg-accent inline-block h-1.5 w-1.5 shrink-0 rounded-full"
												title={tr('Unsaved changes')}
											/>
										)}
										{ordinal > 0 && (
											<span className="bg-accent-soft text-accent font-mono-num shrink-0 rounded px-1 text-[9.5px] font-semibold">
												:{ordinal}
											</span>
										)}
									</button>
									<button
										type="button"
										aria-label={`Close ${doc.name}`}
										title={`Close ${doc.name}`}
										onClick={(e) => {
											e.stopPropagation()
											void handleCloseViewOrDocs(tab.viewId, doc.id, 'single')
										}}
										className="text-ink-faint hover:text-ink hover:bg-elevated shrink-0 rounded p-0.5 opacity-60 group-hover:opacity-100"
									>
										<X className="h-3 w-3" aria-hidden="true" />
									</button>
								</div>
							)
						})}
					</div>,
					document.body
				)}
		</>
	)
}
