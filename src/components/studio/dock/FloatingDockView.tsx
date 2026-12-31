// Floating Undocked Panel Windows
// -------------------------------
// Description: Renders undocked FloatingDockGroups with drag-to-move header, pointer drag-to-dock
// tabs, corner resize handle, collapse toggle, and click-to-front z-order management.

import {
	AppWindow,
	ChevronDown,
	ChevronRight,
	GripVertical,
	PanelRightClose,
	X
} from 'lucide-react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { FloatingDockGroup } from '../../../lib/dockLayout'
import { useStudioStore } from '../../../store/studioStore'
import { useDockDrag } from './dockDragContext'
import { DockPanelBody, DockPanelTabLabel, getDockPanelLabel } from './DockPanelContent'
import { useTr } from '../../../lib/i18n'

function FloatingDockCard({ group }: { group: FloatingDockGroup }) {
	const tr = useTr()
	const locale = useStudioStore((s) => s.settings.locale)
	const updateFloatingDock = useStudioStore((s) => s.updateFloatingDock)
	const bringFloatingDockToFront = useStudioStore((s) => s.bringFloatingDockToFront)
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

	const isCollapsed = Boolean(group.collapsed)
	const compactLabels = group.tabs.length >= 4

	const startWindowMove = (e: ReactPointerEvent<HTMLElement>) => {
		if (e.button !== 0) return
		e.preventDefault()
		bringFloatingDockToFront(group.id)
		const startX = e.clientX
		const startY = e.clientY
		const origX = group.x
		const origY = group.y

		const onMove = (ev: PointerEvent) => {
			updateFloatingDock(group.id, {
				x: Math.max(8, Math.min(window.innerWidth - 120, origX + (ev.clientX - startX))),
				y: Math.max(40, Math.min(window.innerHeight - 64, origY + (ev.clientY - startY)))
			})
		}
		const onUp = () => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
	}

	const startWindowResize = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (e.button !== 0) return
		e.preventDefault()
		e.stopPropagation()
		bringFloatingDockToFront(group.id)
		const startX = e.clientX
		const startY = e.clientY
		const origW = group.width
		const origH = group.height

		const onMove = (ev: PointerEvent) => {
			updateFloatingDock(group.id, {
				width: origW + (ev.clientX - startX),
				height: origH + (ev.clientY - startY)
			})
		}
		const onUp = () => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
	}

	return (
		<section
			aria-label={getDockPanelLabel(group.activeTab, false, locale)}
			onPointerDown={() => bringFloatingDockToFront(group.id)}
			style={{
				left: group.x,
				top: group.y,
				width: group.width,
				height: isCollapsed ? undefined : group.height,
				zIndex: group.zIndex
			}}
			className="floating-panel fixed flex flex-col overflow-hidden shadow-xl select-none"
		>
			{/* Draggable Floating Title & Tab Bar */}
			<div
				data-dock-floating-tabs={group.id}
				className="bg-well/85 border-border-subtle flex h-[30px] shrink-0 items-end justify-between gap-1 border-b pt-[3px] pr-1.5 pl-1"
			>
				{/* Window Move Grip */}
				<div
					title={tr('Drag to move floating window')}
					onPointerDown={startWindowMove}
					className="text-ink-faint hover:text-ink mb-[3px] flex h-5 w-4 shrink-0 cursor-move items-center justify-center"
				>
					<GripVertical className="h-3 w-3" aria-hidden="true" />
				</div>

				{/* Tab Strip (drag a tab to dock back to Left/Right column) */}
				<div
					role="tablist"
					onDoubleClick={(e) => {
						if ((e.target as HTMLElement).closest('button')) return
						updateFloatingDock(group.id, { collapsed: !isCollapsed })
					}}
					className="ds-rail-scroller relative z-10 -mb-px flex min-w-0 flex-1 items-end gap-0.5 overflow-x-auto overflow-y-hidden"
				>
					{group.tabs.map((panelId) => {
						const active = group.activeTab === panelId
						const isSliding =
							draggingPanelId === panelId && dragMode === 'slide' && dragSourceKey === group.id
						const isDetaching = draggingPanelId === panelId && dragMode === 'dock'
						return (
							<button
								key={panelId}
								type="button"
								role="tab"
								aria-selected={active}
								data-dock-tab-id={panelId}
								title={`${getDockPanelLabel(panelId, false, locale)} — drag tab to re-dock`}
								style={
									isSliding
										? { transform: `translateX(${dragTranslateX}px)`, zIndex: 20 }
										: undefined
								}
								onPointerDown={(e) => startTabDrag(panelId, e)}
								onClick={() => {
									if (consumeSuppressTabClick()) return
									updateFloatingDock(group.id, {
										activeTab: panelId,
										collapsed: active ? !isCollapsed : false
									})
								}}
								className={`focus-visible:ring-ink-faint/55 relative flex shrink-0 items-center px-2.5 text-[10.5px] tracking-[0.01em] whitespace-nowrap transition-colors focus-visible:ring-1 focus-visible:outline-none focus-visible:ring-inset ${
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

				{/* Micro Controls: Collapse, Pop Out, Re-dock Right, Close */}
				<div className="mb-[3px] flex shrink-0 items-center gap-0.5">
					<button
						type="button"
						title={isCollapsed ? tr('Expand floating panel') : tr('Collapse floating panel')}
						aria-label={isCollapsed ? tr('Expand floating panel') : tr('Collapse floating panel')}
						onClick={() => updateFloatingDock(group.id, { collapsed: !isCollapsed })}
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
						title={tr('Pop out panel group to OS window')}
						aria-label={tr('Pop out panel group to OS window')}
						onClick={() =>
							void popOutPanelGroup(group.tabs, group.activeTab, {
								width: group.width,
								height: group.height
							})
						}
						className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
					>
						<AppWindow className="h-3 w-3" aria-hidden="true" />
					</button>
					<button
						type="button"
						title={tr('Dock back to Right')}
						aria-label={tr('Dock back to Right')}
						onClick={() => moveDockTab(group.activeTab, { kind: 'column', side: 'right' })}
						className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
					>
						<PanelRightClose className="h-3 w-3" aria-hidden="true" />
					</button>
					<button
						type="button"
						title={`Close ${getDockPanelLabel(group.activeTab, false, locale)}`}
						aria-label={`Close ${getDockPanelLabel(group.activeTab, false, locale)}`}
						onClick={() => closeDockPanel(group.activeTab)}
						className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
					>
						<X className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>
			</div>

			{!isCollapsed && (
				<div className="bg-panel relative flex min-h-0 flex-1 flex-col overflow-hidden">
					<DockPanelBody panelId={group.activeTab} />

					{/* Bottom-right Corner Resize Grip */}
					<div
						role="separator"
						aria-label={tr('Resize floating panel')}
						onPointerDown={startWindowResize}
						className="absolute right-0 bottom-0 z-20 h-3.5 w-3.5 cursor-nwse-resize"
					>
						<svg viewBox="0 0 12 12" className="text-ink-faint/60 h-3.5 w-3.5" aria-hidden="true">
							<path d="M10 4L4 10M10 8L8 10" stroke="currentColor" strokeWidth="1.2" />
						</svg>
					</div>
				</div>
			)}
		</section>
	)
}

export function FloatingDockView() {
	const dockLayout = useStudioStore((s) => s.dockLayout)
	if (dockLayout.zenMode || dockLayout.docksHidden || dockLayout.floating.length === 0) {
		return null
	}
	return (
		<>
			{dockLayout.floating.map((grp) => (
				<FloatingDockCard key={grp.id} group={grp} />
			))}
		</>
	)
}
