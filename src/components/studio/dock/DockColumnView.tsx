// Dockable Left / Right Column Container
// --------------------------------------
// Description: Resizable Photoshop-style dock column supporting vertically stacked tab groups
// with split drag handles, horizontal width resizing, and collapse-to-34px-icon-rail flyouts.

import { ChevronsLeft, ChevronsRight, Maximize2, X } from 'lucide-react'
import { Fragment, useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { DOCK_ICON_RAIL_WIDTH, getAllColumnPanels, type DockSide } from '../../../lib/dockLayout'
import { useStudioStore } from '../../../store/studioStore'
import { useDockDrag } from './dockDragContext'
import { DockGroupView } from './DockGroupView'
import { DockPanelBody, DockPanelIcon, getDockPanelLabel } from './DockPanelContent'

export function DockColumnView({ side }: { side: DockSide }) {
	const locale = useStudioStore((s) => s.settings.locale)
	const dockLayout = useStudioStore((s) => s.dockLayout)
	const setDockColumnMode = useStudioStore((s) => s.setDockColumnMode)
	const setDockColumnWidth = useStudioStore((s) => s.setDockColumnWidth)
	const toggleDockIconFlyout = useStudioStore((s) => s.toggleDockIconFlyout)
	const resizeDockGroupSplit = useStudioStore((s) => s.resizeDockGroupSplit)
	const { startTabDrag } = useDockDrag()

	const colRef = useRef<HTMLElement>(null)
	const flyoutRef = useRef<HTMLDivElement>(null)

	const col = dockLayout[side]
	const hidden =
		dockLayout.zenMode || dockLayout.docksHidden || col.mode === 'hidden' || col.groups.length === 0

	// Dismiss icon-rail flyout on outside click or Escape
	useEffect(() => {
		if (col.mode !== 'icons' || !col.iconFlyoutPanelId) return
		const onPointerDown = (e: PointerEvent) => {
			const target = e.target as Node | null
			if (!target) return
			if (colRef.current?.contains(target) || flyoutRef.current?.contains(target)) return
			toggleDockIconFlyout(side, col.iconFlyoutPanelId!)
		}
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape' && col.iconFlyoutPanelId) {
				toggleDockIconFlyout(side, col.iconFlyoutPanelId)
			}
		}
		window.addEventListener('pointerdown', onPointerDown)
		window.addEventListener('keydown', onKeyDown)
		return () => {
			window.removeEventListener('pointerdown', onPointerDown)
			window.removeEventListener('keydown', onKeyDown)
		}
	}, [col.mode, col.iconFlyoutPanelId, side, toggleDockIconFlyout])

	if (hidden) return null

	// --- Collapsed 34px Atelier Icon Rail Mode ---
	if (col.mode === 'icons') {
		const flyoutId = col.iconFlyoutPanelId ?? null
		const allPanels = getAllColumnPanels(col)
		const validFlyout = flyoutId && allPanels.includes(flyoutId) ? flyoutId : null

		return (
			<aside
				ref={colRef}
				data-dock-rail={side}
				aria-label={side === 'left' ? 'Left dock icon rail' : 'Right dock icon rail'}
				style={{ width: DOCK_ICON_RAIL_WIDTH }}
				className="floating-panel relative flex shrink-0 flex-col items-center gap-1 py-1.5 select-none"
			>
				{/* Expand Back to Full Column */}
				<button
					type="button"
					title="Expand dock"
					aria-label="Expand dock"
					onClick={() => setDockColumnMode(side, 'expanded')}
					className="hover:bg-hover text-ink-muted hover:text-ink mb-0.5 flex h-6 w-6 items-center justify-center rounded"
				>
					{side === 'right' ? (
						<ChevronsLeft className="h-3.5 w-3.5" aria-hidden="true" />
					) : (
						<ChevronsRight className="h-3.5 w-3.5" aria-hidden="true" />
					)}
				</button>

				<span className="bg-border-subtle h-px w-4 shrink-0" aria-hidden="true" />

				{/* Stacked Group Icons */}
				<div className="ds-rail-scroller flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto py-0.5">
					{col.groups.map((grp, gi) => (
						<Fragment key={grp.id}>
							{gi > 0 && (
								<span className="bg-border-subtle my-0.5 h-px w-4 shrink-0" aria-hidden="true" />
							)}
							{grp.tabs.map((panelId) => {
								const isOpen = validFlyout === panelId
								return (
									<button
										key={panelId}
										type="button"
										aria-pressed={isOpen}
										title={`${getDockPanelLabel(panelId, false, locale)} — click to open, drag to dock`}
										aria-label={getDockPanelLabel(panelId, false, locale)}
										onPointerDown={(e) => startTabDrag(panelId, e)}
										onClick={() => toggleDockIconFlyout(side, panelId)}
										className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
											isOpen
												? 'bg-accent-soft text-accent border-accent/50 border'
												: 'text-ink-muted hover:bg-hover hover:text-ink'
										}`}
									>
										<DockPanelIcon panelId={panelId} className="h-3.5 w-3.5" />
									</button>
								)
							})}
						</Fragment>
					))}
				</div>

				{/* Anchored Icon-Rail Flyout Drawer */}
				{validFlyout && (
					<div
						ref={flyoutRef}
						style={{ width: col.width }}
						className={`floating-panel absolute top-0 bottom-0 z-40 flex flex-col overflow-hidden ${
							side === 'right' ? 'right-[38px]' : 'left-[38px]'
						}`}
					>
						<div className="bg-toolbar border-border-subtle flex h-[28px] shrink-0 items-center justify-between border-b px-2">
							<div className="flex items-center gap-1.5 text-[11px] font-semibold">
								<DockPanelIcon panelId={validFlyout} className="text-accent h-3.5 w-3.5" />
								<span>{getDockPanelLabel(validFlyout, false, locale)}</span>
							</div>
							<div className="flex items-center gap-0.5">
								<button
									type="button"
									title="Expand full dock"
									aria-label="Expand full dock"
									onClick={() => setDockColumnMode(side, 'expanded')}
									className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
								>
									<Maximize2 className="h-3 w-3" aria-hidden="true" />
								</button>
								<button
									type="button"
									title="Close flyout"
									aria-label="Close flyout"
									onClick={() => toggleDockIconFlyout(side, validFlyout)}
									className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
								>
									<X className="h-3 w-3" aria-hidden="true" />
								</button>
							</div>
						</div>
						<div className="bg-panel flex min-h-0 flex-1 flex-col overflow-hidden">
							<DockPanelBody panelId={validFlyout} />
						</div>
					</div>
				)}
			</aside>
		)
	}

	// --- Expanded Resizable Dock Column ---
	const startColumnResize = (e: ReactPointerEvent<HTMLDivElement>) => {
		e.preventDefault()
		const startX = e.clientX
		const startWidth = col.width
		const sign = side === 'left' ? 1 : -1

		const onMove = (ev: PointerEvent) => {
			setDockColumnWidth(side, startWidth + (ev.clientX - startX) * sign)
		}
		const onUp = () => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
	}

	const startSplitResize = (upperIndex: number, e: ReactPointerEvent<HTMLDivElement>) => {
		e.preventDefault()
		const container = colRef.current
		if (!container) return
		const totalH = Math.max(120, container.getBoundingClientRect().height - 20)
		const startY = e.clientY
		const upperOrig = col.groups[upperIndex]?.heightWeight ?? 0.5
		const lowerOrig = col.groups[upperIndex + 1]?.heightWeight ?? 0.5

		const onMove = (ev: PointerEvent) => {
			const deltaWeight = (ev.clientY - startY) / totalH
			resizeDockGroupSplit(side, upperIndex, upperOrig + deltaWeight, lowerOrig - deltaWeight)
		}
		const onUp = () => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
	}

	return (
		<aside
			ref={colRef}
			data-dock-column={side}
			aria-label={side === 'left' ? 'Left studio dock' : 'Right studio dock'}
			style={{ width: col.width }}
			className="floating-panel relative flex shrink-0 flex-col overflow-hidden select-none"
		>
			{/* Slim Dock Strip Header with Collapse-to-Icons Toggle */}
			<div
				className={`bg-appbar/80 border-border-subtle flex h-[18px] shrink-0 items-center border-b px-1 ${
					side === 'right' ? 'justify-end' : 'justify-start'
				}`}
			>
				<button
					type="button"
					title="Collapse dock to icons"
					aria-label="Collapse dock to icons"
					onClick={() => setDockColumnMode(side, 'icons')}
					className="hover:bg-hover text-ink-faint hover:text-ink flex h-3.5 w-5 items-center justify-center rounded"
				>
					{side === 'right' ? (
						<ChevronsRight className="h-3 w-3" aria-hidden="true" />
					) : (
						<ChevronsLeft className="h-3 w-3" aria-hidden="true" />
					)}
				</button>
			</div>

			{/* Vertically Stacked Tab Groups */}
			<div className="flex min-h-0 flex-1 flex-col overflow-hidden">
				{col.groups.map((grp, idx) => (
					<Fragment key={grp.id}>
						{idx > 0 && (
							<div
								role="separator"
								aria-orientation="horizontal"
								aria-label="Resize panel split"
								onPointerDown={(e) => startSplitResize(idx - 1, e)}
								className="bg-border-subtle hover:bg-accent/70 h-[4px] shrink-0 cursor-row-resize transition-colors"
							/>
						)}
						<DockGroupView
							side={side}
							group={grp}
							style={grp.collapsed ? undefined : { flexGrow: grp.heightWeight, flexBasis: 0 }}
						/>
					</Fragment>
				))}
			</div>

			{/* Inward Edge Horizontal Resize Handle */}
			<div
				role="separator"
				aria-orientation="vertical"
				aria-label={side === 'left' ? 'Resize left dock' : 'Resize right dock'}
				onPointerDown={startColumnResize}
				className={`hover:bg-accent/55 absolute top-0 bottom-0 z-20 w-[5px] cursor-col-resize transition-colors ${
					side === 'left' ? 'right-0' : 'left-0'
				}`}
			/>
		</aside>
	)
}
