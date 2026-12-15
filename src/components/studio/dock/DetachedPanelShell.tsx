// Frameless Detached Studio Panel OS Window Shell
// -----------------------------------------------
// Description: Interactive secondary OS/Browser window hosting popped-out Studio Panels
// (Color, Layers, Properties, AI Studio, Relight 3D, Refs, Scopes) synced in real time with Main.

import { Loader2, PanelRightClose } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { DockPanelId } from '../../../lib/dockLayout'
import {
	requestSatelliteDockBack,
	startSatelliteWindowSync
} from '../../../lib/multiWindowController'
import type { StudioWindowRole } from '../../../lib/multiWindowSync'
import {
	closeDesktopWindow,
	isTauriRuntime,
	minimizeDesktopWindow,
	setDesktopWindowTitle,
	startDesktopWindowDrag
} from '../../../lib/platform'
import { useStudioStore } from '../../../store/studioStore'
import { DockPanelBody, DockPanelTabLabel, getDockPanelLabel } from './DockPanelContent'

type PanelRole = Extract<StudioWindowRole, { kind: 'panel' }>

export function DetachedPanelShell({ role }: { role: PanelRole }) {
	const locale = useStudioStore((s) => s.settings.locale)
	const [hydrated, setHydrated] = useState(false)
	const [activePanel, setActivePanel] = useState<DockPanelId>(role.activePanel)
	const [isDesktop] = useState(() => isTauriRuntime())

	useEffect(() => {
		const cleanup = startSatelliteWindowSync(role, {
			onHydrated: () => setHydrated(true)
		})
		return cleanup
	}, [role])

	useEffect(() => {
		const title = `${getDockPanelLabel(activePanel, false, locale)} — ImageLab`
		document.title = title
		void setDesktopWindowTitle(title)
	}, [activePanel, locale])

	return (
		<div className="bg-panel text-ink flex h-dvh w-screen flex-col overflow-hidden select-none">
			{/* Frameless Atelier Panel Title & Tab Bar */}
			<header
				onMouseDown={(e) => {
					if (!isDesktop || e.button !== 0) return
					if ((e.target as HTMLElement).closest('button')) return
					void startDesktopWindowDrag()
				}}
				className="bg-toolbar border-border-subtle flex h-[30px] shrink-0 items-stretch justify-between gap-1 border-b pr-1"
			>
				<div
					role="tablist"
					className="ds-rail-scroller flex min-w-0 flex-1 items-stretch overflow-x-auto overflow-y-hidden"
				>
					{role.panels.map((panelId) => {
						const active = activePanel === panelId
						return (
							<button
								key={panelId}
								type="button"
								role="tab"
								aria-selected={active}
								onClick={() => setActivePanel(panelId)}
								className={`relative flex shrink-0 items-center px-2.5 text-[11px] whitespace-nowrap ${
									active
										? 'bg-panel text-ink border-border-subtle border-r font-semibold'
										: 'text-ink-muted hover:text-ink hover:bg-hover/60 font-medium'
								}`}
							>
								{active && (
									<span
										className="bg-accent pointer-events-none absolute top-0 right-0 left-0 h-[2px]"
										aria-hidden="true"
									/>
								)}
								<DockPanelTabLabel panelId={panelId} compact={role.panels.length >= 4} />
							</button>
						)
					})}
				</div>

				<div className="flex shrink-0 items-center gap-1">
					<button
						type="button"
						onClick={() => void requestSatelliteDockBack(role)}
						title="Dock panel back into Main studio window"
						className="hover:bg-hover text-ink-muted hover:text-ink flex h-5 items-center gap-1 rounded px-1.5 text-[10.5px]"
					>
						<PanelRightClose className="h-3 w-3" aria-hidden="true" />
						<span>Dock</span>
					</button>

					{isDesktop && (
						<div className="border-border-subtle flex h-[30px] items-stretch border-l">
							<button
								type="button"
								aria-label="Minimize"
								onClick={() => void minimizeDesktopWindow()}
								className="hover:bg-hover text-ink-muted hover:text-ink flex w-7 items-center justify-center"
							>
								<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true">
									<line x1="1" y1="5.5" x2="9" y2="5.5" stroke="currentColor" strokeWidth="1" />
								</svg>
							</button>
							<button
								type="button"
								aria-label="Close panel window"
								onClick={() => void closeDesktopWindow()}
								className="hover:bg-danger text-ink-muted flex w-7 items-center justify-center hover:text-white"
							>
								<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true">
									<path
										d="M1.5 1.5L8.5 8.5M8.5 1.5L1.5 8.5"
										stroke="currentColor"
										strokeWidth="1.1"
										strokeLinecap="round"
									/>
								</svg>
							</button>
						</div>
					)}
				</div>
			</header>

			<main className="bg-panel flex min-h-0 flex-1 flex-col overflow-hidden">
				{!hydrated ? (
					<div className="text-ink-muted flex flex-1 items-center justify-center gap-2 text-xs">
						<Loader2 className="text-accent h-4 w-4 animate-spin" aria-hidden="true" />
						<span>Connecting to Main studio…</span>
					</div>
				) : (
					<DockPanelBody panelId={activePanel} />
				)}
			</main>
		</div>
	)
}
