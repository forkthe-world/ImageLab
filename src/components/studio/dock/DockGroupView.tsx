// Dockable Panel Tab Group
// ------------------------
// Description: Renders one tabbed group inside a Left/Right dock column with soft-rounded
// raised Atelier folder tabs, pointer drag-to-dock, double-click collapse, and a compact '⋯' panel menu.

import {
	AppWindow,
	ChevronDown,
	ChevronRight,
	ChevronsLeft,
	ChevronsRight,
	ExternalLink,
	MoreHorizontal,
	X
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DOCK_PANEL_META, type DockGroup, type DockSide } from '../../../lib/dockLayout'
import { useStudioStore } from '../../../store/studioStore'
import { useDockDrag } from './dockDragContext'
import { DockPanelBody, DockPanelTabLabel, getDockPanelLabel } from './DockPanelContent'
import { useTr } from '../../../lib/i18n'

interface DockGroupViewProps {
	side: DockSide
	group: DockGroup
	isFirstGroup?: boolean
	style?: React.CSSProperties
}

export function DockGroupView({ side, group, isFirstGroup = false, style }: DockGroupViewProps) {
	const tr = useTr()
	const locale = useStudioStore((s) => s.settings.locale)
	const setDockGroupActiveTab = useStudioStore((s) => s.setDockGroupActiveTab)
	const setDockGroupCollapsed = useStudioStore((s) => s.setDockGroupCollapsed)
	const setDockColumnMode = useStudioStore((s) => s.setDockColumnMode)
	const closeDockPanel = useStudioStore((s) => s.closeDockPanel)
	const moveDockTab = useStudioStore((s) => s.moveDockTab)
	const popOutPanelGroup = useStudioStore((s) => s.popOutPanelGroup)
	const {
		draggingPanelId,
		dragMode,
		dragSourceKey,
		dragTranslateX,
		startTabDrag,
		consumeSuppressTabClick
	} = useDockDrag()

	const [menuOpen, setMenuOpen] = useState(false)
	const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null)
	const menuBtnRef = useRef<HTMLButtonElement>(null)
	const menuRef = useRef<HTMLDivElement>(null)

	useEffect(() => {
		if (!menuOpen) return
		const onPointerDown = (e: PointerEvent) => {
			const target = e.target as Node | null
			if (menuRef.current?.contains(target) || menuBtnRef.current?.contains(target)) return
			setMenuOpen(false)
		}
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') setMenuOpen(false)
		}
		window.addEventListener('pointerdown', onPointerDown)
		window.addEventListener('keydown', onKeyDown)
		return () => {
			window.removeEventListener('pointerdown', onPointerDown)
			window.removeEventListener('keydown', onKeyDown)
		}
	}, [menuOpen])

	const compactLabels = group.tabs.length >= 4
	const tightTabs = group.tabs.length >= 5
	const isCollapsed = Boolean(group.collapsed)
	const activeLabel = getDockPanelLabel(group.activeTab, false, locale)

	const openPanelMenu = () => {
		if (menuOpen) {
			setMenuOpen(false)
			return
		}
		const rect = menuBtnRef.current?.getBoundingClientRect()
		if (rect) {
			const menuW = 176
			const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.right - menuW))
			const top = Math.min(window.innerHeight - 160, rect.bottom + 4)
			setMenuPos({ top, left })
		}
		setMenuOpen(true)
	}

	return (
		<section
			data-dock-group={`${side}:${group.id}`}
			aria-label={activeLabel}
			style={style}
			className={`flex min-h-0 flex-col overflow-hidden ${isCollapsed ? 'shrink-0' : 'flex-1'}`}
		>
			{/* Modern Atelier Folder Tab Strip */}
			<div
				data-dock-group-tabs={`${side}:${group.id}`}
				onDoubleClick={(e) => {
					if ((e.target as HTMLElement).closest('button')) return
					setDockGroupCollapsed(side, group.id, !isCollapsed)
				}}
				className="bg-well/85 border-border-subtle group/tabbar flex h-[30px] shrink-0 items-end justify-between gap-1 border-b px-1.5 pt-[3px] select-none"
			>
				<div
					role="tablist"
					className="ds-rail-scroller ds-tab-scroll-fade relative z-10 -mb-px flex min-w-0 flex-1 items-end gap-0.5 overflow-x-auto overflow-y-hidden"
				>
					{group.tabs.map((panelId) => {
						const active = group.activeTab === panelId
						const isSliding =
							draggingPanelId === panelId &&
							dragMode === 'slide' &&
							dragSourceKey === `${side}:${group.id}`
						const isDetaching = draggingPanelId === panelId && dragMode === 'dock'
						return (
							<button
								key={panelId}
								type="button"
								role="tab"
								aria-selected={active}
								data-dock-tab-id={panelId}
								title={`${getDockPanelLabel(panelId, false, locale)} — drag to move, dock, or float`}
								style={
									isSliding
										? { transform: `translateX(${dragTranslateX}px)`, zIndex: 20 }
										: undefined
								}
								onPointerDown={(e) => startTabDrag(panelId, e)}
								onClick={() => {
									if (consumeSuppressTabClick()) return
									if (active && isCollapsed) {
										setDockGroupCollapsed(side, group.id, false)
									} else {
										setDockGroupActiveTab(side, group.id, panelId)
									}
								}}
								className={`focus-visible:ring-ink-faint/55 relative flex shrink-0 items-center tracking-[0.01em] whitespace-nowrap transition-colors focus-visible:ring-1 focus-visible:outline-none focus-visible:ring-inset ${
									tightTabs ? 'px-1.5 text-[10.5px]' : 'px-2.5 text-[10.5px]'
								} ${
									isSliding
										? 'ds-glass-tab h-[27px] cursor-grabbing rounded-t-[6px] font-semibold shadow-md'
										: active && !isCollapsed
											? 'ds-glass-tab h-[27px] cursor-grab rounded-t-[6px] font-semibold active:cursor-grabbing'
											: 'text-ink-faint hover:text-ink hover:bg-surface/45 mb-[3px] h-[23px] cursor-grab rounded-[5px] border border-transparent font-medium active:cursor-grabbing'
								} ${isDetaching ? 'opacity-40' : ''}`}
							>
								<DockPanelTabLabel panelId={panelId} compact={compactLabels} />
							</button>
						)
					})}
				</div>

				{/* Compact Group Controls: Panel Actions '⋯' (+ Collapse Dock '»' on top group) */}
				<div className="mb-[3px] flex shrink-0 items-center gap-0.5">
					<button
						ref={menuBtnRef}
						type="button"
						aria-haspopup="menu"
						aria-expanded={menuOpen}
						title={`${activeLabel} panel options`}
						aria-label={`${activeLabel} panel options`}
						onClick={openPanelMenu}
						className={`flex h-5 w-5 items-center justify-center rounded transition-colors ${
							menuOpen
								? 'bg-hover text-ink'
								: 'text-ink-faint hover:bg-hover hover:text-ink opacity-70 group-hover/tabbar:opacity-100'
						}`}
					>
						<MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
					{isFirstGroup && (
						<button
							type="button"
							title={tr('Collapse dock to icons')}
							aria-label={tr('Collapse dock to icons')}
							onClick={() => setDockColumnMode(side, 'icons')}
							className="text-ink-faint hover:bg-hover hover:text-ink flex h-5 w-5 items-center justify-center rounded opacity-70 transition-colors group-hover/tabbar:opacity-100"
						>
							{side === 'right' ? (
								<ChevronsRight className="h-3.5 w-3.5" aria-hidden="true" />
							) : (
								<ChevronsLeft className="h-3.5 w-3.5" aria-hidden="true" />
							)}
						</button>
					)}
				</div>
			</div>

			{/* Portaled Panel Action Menu */}
			{menuOpen &&
				menuPos &&
				typeof document !== 'undefined' &&
				createPortal(
					<div
						ref={menuRef}
						role="menu"
						style={{ top: menuPos.top, left: menuPos.left }}
						className="bg-panel border-border-strong fixed z-50 w-[176px] rounded-md border py-1 text-[11px] shadow-xl select-none"
					>
						<button
							type="button"
							role="menuitem"
							onClick={() => {
								setDockGroupCollapsed(side, group.id, !isCollapsed)
								setMenuOpen(false)
							}}
							className="hover:bg-hover flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
						>
							{isCollapsed ? (
								<ChevronRight className="text-ink-muted h-3.5 w-3.5" aria-hidden="true" />
							) : (
								<ChevronDown className="text-ink-muted h-3.5 w-3.5" aria-hidden="true" />
							)}
							<span>{isCollapsed ? tr('Expand Group') : tr('Collapse Group')}</span>
						</button>
						<button
							type="button"
							role="menuitem"
							onClick={() => {
								const rect = menuBtnRef.current?.getBoundingClientRect()
								const fx = rect
									? side === 'right'
										? Math.max(24, rect.left - 310)
										: Math.min(window.innerWidth - 310, rect.right + 20)
									: 120
								const fy = rect ? Math.max(88, rect.top) : 96
								moveDockTab(group.activeTab, { kind: 'float', x: fx, y: fy })
								setMenuOpen(false)
							}}
							className="hover:bg-hover flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
						>
							<ExternalLink className="text-ink-muted h-3.5 w-3.5" aria-hidden="true" />
							<span>{tr('Float Panel')}</span>
						</button>
						<button
							type="button"
							role="menuitem"
							onClick={() => {
								const meta = DOCK_PANEL_META[group.activeTab]
								void popOutPanelGroup([group.activeTab], group.activeTab, {
									width: meta.defaultFloatingWidth,
									height: meta.defaultFloatingHeight,
									preferSide: side
								})
								setMenuOpen(false)
							}}
							className="hover:bg-hover flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
						>
							<AppWindow className="text-ink-muted h-3.5 w-3.5" aria-hidden="true" />
							<span>{tr('Pop Out Window')}</span>
						</button>
						<div className="bg-border-subtle my-1 h-px" />
						<button
							type="button"
							role="menuitem"
							onClick={() => {
								closeDockPanel(group.activeTab)
								setMenuOpen(false)
							}}
							className="hover:bg-hover text-ink-muted hover:text-danger flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
						>
							<X className="h-3.5 w-3.5" aria-hidden="true" />
							<span className="truncate">
								{tr('Close')} {activeLabel}
							</span>
						</button>
					</div>,
					document.body
				)}

			{/* Active Panel Body */}
			{!isCollapsed && (
				<div className="bg-panel flex min-h-0 flex-1 flex-col overflow-hidden">
					<DockPanelBody panelId={group.activeTab} />
				</div>
			)}
		</section>
	)
}
