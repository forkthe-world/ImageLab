// Dockable Left / Right Column Container
// --------------------------------------
// Description: Resizable Photoshop-style dock column supporting vertically stacked tab groups
// with split drag handles, horizontal width resizing, and collapse-to-34px-icon-rail flyouts.

import { ChevronsLeft, ChevronsRight, Maximize2, X } from 'lucide-react'
import {
	Fragment,
	useEffect,
	useRef,
	useState,
	type PointerEvent as ReactPointerEvent
} from 'react'
import {
	DOCK_ICON_RAIL_WIDTH,
	DOCK_MIN_WIDTH,
	getAllColumnPanels,
	type DockSide
} from '../../../lib/dockLayout'

const DOCK_COLLAPSE_THRESHOLD = 140
const DOCK_EXPAND_THRESHOLD = 165
const DOCK_RAIL_EXPAND_THRESHOLD = 115
import { useStudioStore } from '../../../store/studioStore'
import { useDockDrag } from './dockDragContext'
import { DockGroupView } from './DockGroupView'
import { DockPanelBody, DockPanelIcon, getDockPanelLabel } from './DockPanelContent'
import { useTr } from '../../../lib/i18n'

export function DockColumnView({ side }: { side: DockSide }) {
	const tr = useTr()
	const locale = useStudioStore((s) => s.settings.locale)
	const dockLayout = useStudioStore((s) => s.dockLayout)
	const setDockColumnMode = useStudioStore((s) => s.setDockColumnMode)
	const setDockColumnWidth = useStudioStore((s) => s.setDockColumnWidth)
	const toggleDockIconFlyout = useStudioStore((s) => s.toggleDockIconFlyout)
	const resizeDockGroupSplit = useStudioStore((s) => s.resizeDockGroupSplit)
	const { startTabDrag } = useDockDrag()

	const colRef = useRef<HTMLElement>(null)
	const flyoutRef = useRef<HTMLDivElement>(null)
	const [resizingCol, setResizingCol] = useState(false)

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

	const startColumnResize = (e: ReactPointerEvent<HTMLDivElement>, fromIconsRail = false) => {
		e.preventDefault()
		const startX = e.clientX
		const startWidth = fromIconsRail ? DOCK_ICON_RAIL_WIDTH : col.width
		const restoreWidth = Math.max(DOCK_MIN_WIDTH, col.width)
		const sign = side === 'left' ? 1 : -1
		let collapsedInDrag = fromIconsRail
		const prevCursor = document.body.style.cursor
		document.body.style.cursor = 'col-resize'
		setResizingCol(true)

		const onMove = (ev: PointerEvent) => {
			const rawWidth = startWidth + (ev.clientX - startX) * sign
			if (!collapsedInDrag) {
				if (rawWidth <= DOCK_COLLAPSE_THRESHOLD) {
					collapsedInDrag = true
					setDockColumnWidth(side, restoreWidth)
					setDockColumnMode(side, 'icons')
				} else {
					setDockColumnWidth(side, rawWidth)
				}
			} else {
				const expandAt = fromIconsRail ? DOCK_RAIL_EXPAND_THRESHOLD : DOCK_EXPAND_THRESHOLD
				if (rawWidth >= expandAt) {
					collapsedInDrag = false
					setDockColumnMode(side, 'expanded')
					setDockColumnWidth(side, Math.max(DOCK_MIN_WIDTH, rawWidth))
				}
			}
		}
		const onUp = () => {
			document.body.style.cursor = prevCursor
			setResizingCol(false)
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
			window.removeEventListener('pointercancel', onUp)
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
		window.addEventListener('pointercancel', onUp)
	}

	// --- Collapsed 34px Atelier Icon Rail Mode ---
	if (col.mode === 'icons') {
		const flyoutId = col.iconFlyoutPanelId ?? null
		const allPanels = getAllColumnPanels(col)
		const validFlyout = flyoutId && allPanels.includes(flyoutId) ? flyoutId : null

		return (
			<aside
				ref={colRef}
				data-dock-rail={side}
				aria-label={side === 'left' ? tr('Left dock icon rail') : tr('Right dock icon rail')}
				style={{ width: DOCK_ICON_RAIL_WIDTH }}
				className="ds-dock-panel relative flex shrink-0 flex-col items-center gap-1 py-1.5 select-none"
			>
				{/* Expand Back to Full Column */}
				<button
					type="button"
					title={tr('Expand dock')}
					aria-label={tr('Expand dock')}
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
												? 'bg-accent-soft text-accent-ink'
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
									title={tr('Expand full dock')}
									aria-label={tr('Expand full dock')}
									onClick={() => setDockColumnMode(side, 'expanded')}
									className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
								>
									<Maximize2 className="h-3 w-3" aria-hidden="true" />
								</button>
								<button
									type="button"
									title={tr('Close flyout')}
									aria-label={tr('Close flyout')}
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

				{/* Gutter Drag-to-Expand Handle (lives cleanly in the 8px gap between rail & viewport) */}
				<div
					role="separator"
					aria-orientation="vertical"
					aria-label={
						side === 'left' ? tr('Drag to expand left dock') : tr('Drag to expand right dock')
					}
					title={tr('Drag outward to expand dock')}
					onPointerDown={(e) => startColumnResize(e, true)}
					className={`group/colresize absolute top-0 bottom-0 z-20 flex w-2 cursor-col-resize items-stretch justify-center ${
						side === 'left' ? '-right-2' : '-left-2'
					}`}
				>
					<span
						aria-hidden="true"
						className={`my-1 w-[2px] rounded-full transition-colors ${
							resizingCol ? 'bg-accent/80' : 'group-hover/colresize:bg-accent/65 bg-transparent'
						}`}
					/>
				</div>
			</aside>
		)
	}

	// --- Expanded Resizable Dock Column ---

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
		<div className="relative flex shrink-0 items-stretch">
			<aside
				ref={colRef}
				data-dock-column={side}
				aria-label={side === 'left' ? tr('Left studio dock') : tr('Right studio dock')}
				style={{ width: col.width }}
				className="ds-dock-panel relative flex shrink-0 flex-col overflow-hidden select-none"
			>
				{/* Vertically Stacked Tab Groups (collapse-to-icons control lives cleanly in the first group's tab bar) */}
				<div className="flex min-h-0 flex-1 flex-col overflow-hidden">
					{col.groups.map((grp, idx) => (
						<Fragment key={grp.id}>
							{idx > 0 && (
								<div
									role="separator"
									aria-orientation="horizontal"
									aria-label={tr('Resize panel split')}
									onPointerDown={(e) => startSplitResize(idx - 1, e)}
									className="bg-well/90 hover:bg-accent/55 group/split flex h-[5px] shrink-0 cursor-row-resize items-center justify-center transition-colors"
								>
									<span
										className="bg-border-strong group-hover/split:bg-accent h-[2px] w-7 rounded-full opacity-55 transition-opacity group-hover/split:opacity-100"
										aria-hidden="true"
									/>
								</div>
							)}
							<DockGroupView
								side={side}
								group={grp}
								isFirstGroup={idx === 0}
								style={grp.collapsed ? undefined : { flexGrow: grp.heightWeight, flexBasis: 0 }}
							/>
						</Fragment>
					))}
				</div>
			</aside>

			{/* Gutter Horizontal Resize Handle (sits in the 8px gap between dock & viewport, never overlapping scrollbars) */}
			<div
				role="separator"
				aria-orientation="vertical"
				aria-label={side === 'left' ? tr('Resize left dock') : tr('Resize right dock')}
				title={tr('Drag to resize · drag past edge to collapse')}
				onPointerDown={(e) => startColumnResize(e, false)}
				className={`group/colresize absolute top-0 bottom-0 z-20 flex w-2 cursor-col-resize items-stretch justify-center ${
					side === 'left' ? '-right-2' : '-left-2'
				}`}
			>
				<span
					aria-hidden="true"
					className={`my-1 w-[2px] rounded-full transition-colors ${
						resizingCol ? 'bg-accent/80' : 'group-hover/colresize:bg-accent/65 bg-transparent'
					}`}
				/>
			</div>
		</div>
	)
}
