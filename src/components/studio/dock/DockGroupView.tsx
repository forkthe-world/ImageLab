// Dockable Panel Tab Group
// ------------------------
// Description: Renders one tabbed group inside a Left/Right dock column with pointer-draggable
// Atelier tabs, double-click collapse, undock-to-float, close button, and live panel content.

import { AppWindow, ChevronDown, ChevronRight, ExternalLink, X } from 'lucide-react'
import { DOCK_PANEL_META, type DockGroup, type DockSide } from '../../../lib/dockLayout'
import { useStudioStore } from '../../../store/studioStore'
import { useDockDrag } from './dockDragContext'
import { DockPanelBody, DockPanelTabLabel, getDockPanelLabel } from './DockPanelContent'

interface DockGroupViewProps {
	side: DockSide
	group: DockGroup
	style?: React.CSSProperties
}

export function DockGroupView({ side, group, style }: DockGroupViewProps) {
	const locale = useStudioStore((s) => s.settings.locale)
	const setDockGroupActiveTab = useStudioStore((s) => s.setDockGroupActiveTab)
	const setDockGroupCollapsed = useStudioStore((s) => s.setDockGroupCollapsed)
	const closeDockPanel = useStudioStore((s) => s.closeDockPanel)
	const moveDockTab = useStudioStore((s) => s.moveDockTab)
	const popOutPanelGroup = useStudioStore((s) => s.popOutPanelGroup)
	const { draggingPanelId, startTabDrag } = useDockDrag()

	const compactLabels = group.tabs.length >= 4
	const tightTabs = group.tabs.length >= 5
	const isCollapsed = Boolean(group.collapsed)
	const activeLabel = getDockPanelLabel(group.activeTab, false, locale)

	return (
		<section
			data-dock-group={`${side}:${group.id}`}
			aria-label={activeLabel}
			style={style}
			className={`flex min-h-0 flex-col overflow-hidden ${isCollapsed ? 'shrink-0' : 'flex-1'}`}
		>
			{/* Atelier Tab Strip */}
			<div
				data-dock-group-tabs={`${side}:${group.id}`}
				onDoubleClick={(e) => {
					if ((e.target as HTMLElement).closest('button')) return
					setDockGroupCollapsed(side, group.id, !isCollapsed)
				}}
				className="bg-toolbar border-border-subtle group/tabbar flex h-[28px] shrink-0 items-stretch justify-between gap-1 border-b pr-1 select-none"
			>
				<div
					role="tablist"
					className="ds-rail-scroller flex min-w-0 flex-1 items-stretch overflow-x-auto overflow-y-hidden"
				>
					{group.tabs.map((panelId) => {
						const active = group.activeTab === panelId
						const isDragging = draggingPanelId === panelId
						return (
							<button
								key={panelId}
								type="button"
								role="tab"
								aria-selected={active}
								data-dock-tab-id={panelId}
								title={`${getDockPanelLabel(panelId, false, locale)} — drag to move, dock, or float`}
								onPointerDown={(e) => startTabDrag(panelId, e)}
								onClick={() => {
									if (active && isCollapsed) {
										setDockGroupCollapsed(side, group.id, false)
									} else {
										setDockGroupActiveTab(side, group.id, panelId)
									}
								}}
								className={`relative flex shrink-0 cursor-grab items-center whitespace-nowrap transition-colors active:cursor-grabbing ${
									tightTabs ? 'px-1.5 text-[10.5px]' : 'px-2 text-[11px]'
								} ${
									active && !isCollapsed
										? 'bg-panel text-ink border-border-subtle border-r font-semibold'
										: 'text-ink-muted hover:text-ink hover:bg-hover/70 font-medium'
								} ${isDragging ? 'opacity-40' : ''}`}
							>
								{active && !isCollapsed && (
									<span
										className="bg-accent pointer-events-none absolute top-0 right-0 left-0 h-[2px]"
										aria-hidden="true"
									/>
								)}
								<DockPanelTabLabel panelId={panelId} compact={compactLabels} />
							</button>
						)
					})}
				</div>

				{/* Subtle Group Controls (Collapse, Float, Close Active Tab) */}
				<div className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover/tabbar:opacity-100">
					<button
						type="button"
						title={isCollapsed ? 'Expand panel group' : 'Collapse panel group'}
						aria-label={isCollapsed ? 'Expand panel group' : 'Collapse panel group'}
						onClick={() => setDockGroupCollapsed(side, group.id, !isCollapsed)}
						className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
					>
						{isCollapsed ? (
							<ChevronRight className="h-3 w-3" aria-hidden="true" />
						) : (
							<ChevronDown className="h-3 w-3" aria-hidden="true" />
						)}
					</button>
					<button
						type="button"
						title={`Pop out ${activeLabel} to OS window`}
						aria-label={`Pop out ${activeLabel} to OS window`}
						onClick={() => {
							const meta = DOCK_PANEL_META[group.activeTab]
							void popOutPanelGroup([group.activeTab], group.activeTab, {
								width: meta.defaultFloatingWidth,
								height: meta.defaultFloatingHeight,
								preferSide: side
							})
						}}
						className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
					>
						<AppWindow className="h-2.5 w-2.5" aria-hidden="true" />
					</button>
					<button
						type="button"
						title={`Float ${activeLabel}`}
						aria-label={`Float ${activeLabel}`}
						onClick={(e) => {
							const rect = e.currentTarget.getBoundingClientRect()
							const fx =
								side === 'right'
									? Math.max(24, rect.left - 310)
									: Math.min(window.innerWidth - 310, rect.right + 20)
							moveDockTab(group.activeTab, {
								kind: 'float',
								x: fx,
								y: Math.max(88, rect.top)
							})
						}}
						className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
					>
						<ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
					</button>
					<button
						type="button"
						title={`Close ${activeLabel}`}
						aria-label={`Close ${activeLabel}`}
						onClick={() => closeDockPanel(group.activeTab)}
						className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
					>
						<X className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>
			</div>

			{/* Active Panel Body */}
			{!isCollapsed && (
				<div className="bg-panel flex min-h-0 flex-1 flex-col overflow-hidden">
					<DockPanelBody panelId={group.activeTab} />
				</div>
			)}
		</section>
	)
}
