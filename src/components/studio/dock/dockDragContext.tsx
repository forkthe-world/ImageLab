// Pointer-Driven Drag-to-Dock Context & Overlay
// ---------------------------------------------
// Description: Manages pointer-captured panel tab dragging (zero conflict with HTML5 layer
// reorder or external file drops) and renders Burnished Copper drop-zone previews.

import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useRef,
	useState,
	type PointerEvent as ReactPointerEvent,
	type ReactNode
} from 'react'
import {
	DOCK_PANEL_META,
	type DockDropTarget,
	type DockPanelId,
	type DockSide
} from '../../../lib/dockLayout'
import { isTauriRuntime } from '../../../lib/platform'
import { useStudioStore } from '../../../store/studioStore'
import { getDockPanelLabel } from './DockPanelContent'

type PanelDragOutcome =
	| { kind: 'dock'; target: DockDropTarget }
	| {
			kind: 'tear-off'
			screenX: number
			screenY: number
			preferSide: 'left' | 'right' | 'top' | 'bottom'
	  }

interface DropPreview {
	outcome: PanelDragOutcome
	rect: { left: number; top: number; width: number; height: number }
	hint: string
}

interface ActiveDragState {
	panelId: DockPanelId
	clientX: number
	clientY: number
	preview: DropPreview | null
}

interface DockDragContextValue {
	draggingPanelId: DockPanelId | null
	startTabDrag: (panelId: DockPanelId, e: ReactPointerEvent<HTMLElement>) => void
}

const DockDragContext = createContext<DockDragContextValue>({
	draggingPanelId: null,
	startTabDrag: () => {}
})

export function useDockDrag(): DockDragContextValue {
	return useContext(DockDragContext)
}

function hitTestDropTarget(
	clientX: number,
	clientY: number,
	screenX: number,
	screenY: number,
	panelId: DockPanelId
): DropPreview | null {
	// 0. Smart Tear-Off to separate OS window when dragged outside Main bounds in Tauri desktop
	const outLeft = clientX < -18
	const outRight = clientX > window.innerWidth + 18
	const outTop = clientY < -18
	const outBottom = clientY > window.innerHeight + 18
	const outOfWindow = outLeft || outRight || outTop || outBottom
	if (outOfWindow && isTauriRuntime()) {
		const preferSide: 'left' | 'right' | 'top' | 'bottom' = outRight
			? 'right'
			: outLeft
				? 'left'
				: outTop
					? 'top'
					: 'bottom'
		return {
			outcome: {
				kind: 'tear-off',
				screenX: Math.round(screenX - 150),
				screenY: Math.round(screenY - 20),
				preferSide
			},
			rect: {
				left: Math.max(8, Math.min(window.innerWidth - 236, clientX - 114)),
				top: Math.max(8, Math.min(window.innerHeight - 52, clientY - 20)),
				width: 228,
				height: 44
			},
			hint: 'Release to Pop Out to OS Window'
		}
	}

	const stageEl = document.querySelector<HTMLElement>('[data-dock-stage="true"]')
	const stageRect = stageEl?.getBoundingClientRect()

	// 1. Floating tab strips (merge into an existing floating window)
	const floatingTabEls = Array.from(
		document.querySelectorAll<HTMLElement>('[data-dock-floating-tabs]')
	)
	for (const el of floatingTabEls) {
		const r = el.getBoundingClientRect()
		if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
			const floatingId = el.dataset.dockFloatingTabs!
			return {
				outcome: { kind: 'dock', target: { kind: 'floating-tab', floatingId } },
				rect: { left: r.left, top: r.top, width: r.width, height: r.height },
				hint: 'Add tab to floating panel'
			}
		}
	}

	// 2. Docked group tab bars (merge or reorder tab inside group)
	const groupTabEls = Array.from(document.querySelectorAll<HTMLElement>('[data-dock-group-tabs]'))
	for (const el of groupTabEls) {
		const r = el.getBoundingClientRect()
		if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
			const [side, groupId] = (el.dataset.dockGroupTabs ?? '').split(':') as [DockSide, string]
			if (side && groupId) {
				// Compute insertion index by comparing pointer X against existing tab buttons
				const tabBtns = Array.from(el.querySelectorAll<HTMLElement>('[data-dock-tab-id]'))
				let index = tabBtns.length
				for (let i = 0; i < tabBtns.length; i++) {
					const br = tabBtns[i]!.getBoundingClientRect()
					if (clientX < br.left + br.width * 0.5) {
						index = i
						break
					}
				}
				return {
					outcome: { kind: 'dock', target: { kind: 'group-tab', side, groupId, index } },
					rect: { left: r.left, top: r.top, width: r.width, height: r.height },
					hint: 'Dock as tab'
				}
			}
		}
	}

	// 3. Docked group bodies (split above / merge center / split below)
	const groupEls = Array.from(document.querySelectorAll<HTMLElement>('[data-dock-group]'))
	for (const el of groupEls) {
		const r = el.getBoundingClientRect()
		if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
			const [side, groupId] = (el.dataset.dockGroup ?? '').split(':') as [DockSide, string]
			if (!side || !groupId) continue
			const relY = (clientY - r.top) / Math.max(1, r.height)
			if (relY < 0.28) {
				return {
					outcome: {
						kind: 'dock',
						target: { kind: 'group-split', side, groupId, position: 'above' }
					},
					rect: { left: r.left, top: r.top, width: r.width, height: Math.max(48, r.height * 0.45) },
					hint: 'Split above'
				}
			}
			if (relY > 0.72) {
				const h = Math.max(48, r.height * 0.45)
				return {
					outcome: {
						kind: 'dock',
						target: { kind: 'group-split', side, groupId, position: 'below' }
					},
					rect: { left: r.left, top: r.bottom - h, width: r.width, height: h },
					hint: 'Split below'
				}
			}
			return {
				outcome: { kind: 'dock', target: { kind: 'group-tab', side, groupId } },
				rect: { left: r.left, top: r.top, width: r.width, height: r.height },
				hint: 'Merge into group'
			}
		}
	}

	// 4. Dock icon rails (drop onto collapsed 34px rail expands & docks on that side)
	const railEls = Array.from(document.querySelectorAll<HTMLElement>('[data-dock-rail]'))
	for (const el of railEls) {
		const r = el.getBoundingClientRect()
		if (
			clientX >= r.left - 12 &&
			clientX <= r.right + 12 &&
			clientY >= r.top &&
			clientY <= r.bottom
		) {
			const side = el.dataset.dockRail as DockSide
			return {
				outcome: { kind: 'dock', target: { kind: 'column', side } },
				rect: {
					left: side === 'left' ? r.left : r.right - 220,
					top: r.top,
					width: 220,
					height: r.height
				},
				hint: side === 'left' ? 'Dock to Left' : 'Dock to Right'
			}
		}
	}

	// 5. Left / Right outer edges of the studio stage (creates/expands side dock column)
	if (stageRect) {
		const edgeBand = 64
		if (
			clientY >= stageRect.top &&
			clientY <= stageRect.bottom &&
			clientX >= stageRect.left &&
			clientX <= stageRect.left + edgeBand
		) {
			return {
				outcome: { kind: 'dock', target: { kind: 'column', side: 'left' } },
				rect: {
					left: stageRect.left + 8,
					top: stageRect.top + 8,
					width: 236,
					height: Math.max(120, stageRect.height - 16)
				},
				hint: 'Dock to Left'
			}
		}
		if (
			clientY >= stageRect.top &&
			clientY <= stageRect.bottom &&
			clientX <= stageRect.right &&
			clientX >= stageRect.right - edgeBand
		) {
			return {
				outcome: { kind: 'dock', target: { kind: 'column', side: 'right' } },
				rect: {
					left: stageRect.right - 252,
					top: stageRect.top + 8,
					width: 244,
					height: Math.max(120, stageRect.height - 16)
				},
				hint: 'Dock to Right'
			}
		}
	}

	// 6. Float at pointer coordinates
	const meta = DOCK_PANEL_META[panelId]
	const fx = Math.max(
		16,
		Math.min(window.innerWidth - meta.defaultFloatingWidth - 16, clientX - 110)
	)
	const fy = Math.max(48, Math.min(window.innerHeight - 160, clientY - 14))
	return {
		outcome: { kind: 'dock', target: { kind: 'float', x: fx, y: fy } },
		rect: {
			left: fx,
			top: fy,
			width: meta.defaultFloatingWidth,
			height: Math.min(meta.defaultFloatingHeight, 320)
		},
		hint: 'Float panel'
	}
}

export function DockDragProvider({ children }: { children: ReactNode }) {
	const moveDockTab = useStudioStore((s) => s.moveDockTab)
	const popOutPanelGroup = useStudioStore((s) => s.popOutPanelGroup)
	const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null)
	const pendingRef = useRef<{
		panelId: DockPanelId
		startX: number
		startY: number
		active: boolean
		lastPreview: DropPreview | null
	} | null>(null)

	useEffect(() => {
		const onMove = (e: PointerEvent) => {
			const pending = pendingRef.current
			if (!pending) return
			const dx = e.clientX - pending.startX
			const dy = e.clientY - pending.startY
			if (!pending.active) {
				if (Math.hypot(dx, dy) < 7) return
				pending.active = true
			}
			const preview = hitTestDropTarget(e.clientX, e.clientY, e.screenX, e.screenY, pending.panelId)
			pending.lastPreview = preview
			setActiveDrag({
				panelId: pending.panelId,
				clientX: e.clientX,
				clientY: e.clientY,
				preview
			})
		}

		const finishDrag = (commit: boolean) => {
			const pending = pendingRef.current
			if (!pending) return
			pendingRef.current = null
			setActiveDrag(null)
			if (commit && pending.active && pending.lastPreview) {
				const { outcome } = pending.lastPreview
				if (outcome.kind === 'tear-off') {
					const meta = DOCK_PANEL_META[pending.panelId]
					void popOutPanelGroup([pending.panelId], pending.panelId, {
						x: outcome.screenX,
						y: outcome.screenY,
						width: meta.defaultFloatingWidth,
						height: meta.defaultFloatingHeight,
						preferSide: outcome.preferSide
					})
				} else {
					moveDockTab(pending.panelId, outcome.target)
				}
			}
		}

		const onUp = () => finishDrag(true)
		const onCancel = () => finishDrag(false)
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape' && pendingRef.current?.active) {
				e.preventDefault()
				finishDrag(false)
			}
		}

		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
		window.addEventListener('pointercancel', onCancel)
		window.addEventListener('keydown', onKeyDown)
		return () => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
			window.removeEventListener('pointercancel', onCancel)
			window.removeEventListener('keydown', onKeyDown)
		}
	}, [moveDockTab, popOutPanelGroup])

	const startTabDrag = useCallback((panelId: DockPanelId, e: ReactPointerEvent<HTMLElement>) => {
		if (e.button !== 0) return
		pendingRef.current = {
			panelId,
			startX: e.clientX,
			startY: e.clientY,
			active: false,
			lastPreview: null
		}
	}, [])

	return (
		<DockDragContext.Provider
			value={{ draggingPanelId: activeDrag?.panelId ?? null, startTabDrag }}
		>
			{children}

			{/* Imperative Drop-Zone Highlight Overlay */}
			{activeDrag && (
				<div className="pointer-events-none fixed inset-0 z-[90] select-none">
					{activeDrag.preview && (
						<div
							style={{
								left: activeDrag.preview.rect.left,
								top: activeDrag.preview.rect.top,
								width: activeDrag.preview.rect.width,
								height: activeDrag.preview.rect.height
							}}
							className={`fixed rounded-md border-2 transition-[left,top,width,height] duration-75 ${
								activeDrag.preview.outcome.kind === 'tear-off'
									? 'border-accent bg-accent/25 shadow-lg'
									: activeDrag.preview.outcome.target.kind === 'float'
										? 'border-accent/70 bg-accent/10 border-dashed'
										: 'border-accent bg-accent/18 shadow-md'
							}`}
						>
							<span className="bg-accent text-on-accent absolute top-2 left-2 rounded px-1.5 py-0.5 text-[10px] font-semibold shadow-sm">
								{activeDrag.preview.hint}
							</span>
						</div>
					)}

					{/* Cursor-attached panel pill */}
					<div
						style={{
							left: activeDrag.clientX + 12,
							top: activeDrag.clientY + 12
						}}
						className="floating-panel border-accent text-ink fixed flex items-center gap-1.5 border px-2 py-1 text-[11px] font-semibold shadow-lg"
					>
						<span>{getDockPanelLabel(activeDrag.panelId)}</span>
					</div>
				</div>
			)}
		</DockDragContext.Provider>
	)
}
