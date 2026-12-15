// Pointer-Driven Document Tab Drag-to-Split / Float / OS Tear-Off Context
// -----------------------------------------------------------------------
// Description: Drives Photoshop-style dragging of document tabs out of AppBar (hybrid mode),
// per-pane tab strips, or floating document windows to split 2-Up/3-Up/Grid, merge, float,
// or tear off past the main window border into a separate OS window (Tauri desktop).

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
import { isTauriRuntime } from '../../../lib/platform'
import type { DocDropTarget } from '../../../lib/viewportLayout'
import { useStudioStore } from '../../../store/studioStore'

type DocDragOutcome =
	| { kind: 'dock'; target: DocDropTarget }
	| {
			kind: 'tear-off'
			screenX: number
			screenY: number
			preferSide: 'left' | 'right' | 'top' | 'bottom'
	  }

interface DocDropPreview {
	outcome: DocDragOutcome
	rect: { left: number; top: number; width: number; height: number }
	hint: string
}

interface ActiveDocDrag {
	viewId: string
	docId: string
	docName: string
	clientX: number
	clientY: number
	preview: DocDropPreview | null
}

interface DocTabDragContextValue {
	draggingViewId: string | null
	startDocTabDrag: (
		viewId: string,
		docId: string,
		docName: string,
		e: ReactPointerEvent<HTMLElement>
	) => void
}

const DocTabDragContext = createContext<DocTabDragContextValue>({
	draggingViewId: null,
	startDocTabDrag: () => {}
})

export function useDocTabDrag(): DocTabDragContextValue {
	return useContext(DocTabDragContext)
}

function hitTestDocDropTarget(
	clientX: number,
	clientY: number,
	screenX: number,
	screenY: number
): DocDropPreview | null {
	// 1. Smart OS Tear-Off when dragged past Main window bounds in Tauri desktop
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
				screenX: Math.round(screenX),
				screenY: Math.round(screenY),
				preferSide
			},
			rect: {
				left: Math.max(8, Math.min(window.innerWidth - 248, clientX - 120)),
				top: Math.max(8, Math.min(window.innerHeight - 52, clientY - 20)),
				width: 240,
				height: 44
			},
			hint: 'Release to Pop Out Fullscreen'
		}
	}

	// 2. Floating document window tab bars
	const floatingTabEls = Array.from(
		document.querySelectorAll<HTMLElement>('[data-doc-floating-tabs]')
	)
	for (const el of floatingTabEls) {
		const r = el.getBoundingClientRect()
		if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
			const floatingId = el.dataset.docFloatingTabs!
			return {
				outcome: { kind: 'dock', target: { kind: 'floating-tab', floatingId } },
				rect: { left: r.left, top: r.top, width: r.width, height: r.height },
				hint: 'Merge into floating view'
			}
		}
	}

	// 3. Docked pane tab bars (or AppBar doc tab strip)
	const paneTabEls = Array.from(document.querySelectorAll<HTMLElement>('[data-doc-pane-tabs]'))
	for (const el of paneTabEls) {
		const r = el.getBoundingClientRect()
		if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
			const paneId = el.dataset.docPaneTabs!
			const tabBtns = Array.from(el.querySelectorAll<HTMLElement>('[data-doc-view-id]'))
			let index = tabBtns.length
			for (let i = 0; i < tabBtns.length; i++) {
				const br = tabBtns[i]!.getBoundingClientRect()
				if (clientX < br.left + br.width * 0.5) {
					index = i
					break
				}
			}
			return {
				outcome: { kind: 'dock', target: { kind: 'pane-tab', paneId, index } },
				rect: { left: r.left, top: r.top, width: r.width, height: r.height },
				hint: 'Dock tab here'
			}
		}
	}

	// 4. Docked viewport panes (4-edge split or center float/merge)
	const paneEls = Array.from(document.querySelectorAll<HTMLElement>('[data-doc-pane]'))
	for (const el of paneEls) {
		const r = el.getBoundingClientRect()
		if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
			const paneId = el.dataset.docPane!
			const relX = (clientX - r.left) / Math.max(1, r.width)
			const relY = (clientY - r.top) / Math.max(1, r.height)
			if (relX < 0.25) {
				return {
					outcome: { kind: 'dock', target: { kind: 'pane-split', paneId, edge: 'left' } },
					rect: { left: r.left, top: r.top, width: r.width * 0.5, height: r.height },
					hint: 'Split Left (2-Up)'
				}
			}
			if (relX > 0.75) {
				return {
					outcome: { kind: 'dock', target: { kind: 'pane-split', paneId, edge: 'right' } },
					rect: {
						left: r.left + r.width * 0.5,
						top: r.top,
						width: r.width * 0.5,
						height: r.height
					},
					hint: 'Split Right (2-Up)'
				}
			}
			if (relY < 0.24) {
				return {
					outcome: { kind: 'dock', target: { kind: 'pane-split', paneId, edge: 'top' } },
					rect: { left: r.left, top: r.top, width: r.width, height: r.height * 0.5 },
					hint: 'Split Top'
				}
			}
			if (relY > 0.76) {
				return {
					outcome: { kind: 'dock', target: { kind: 'pane-split', paneId, edge: 'bottom' } },
					rect: {
						left: r.left,
						top: r.top + r.height * 0.5,
						width: r.width,
						height: r.height * 0.5
					},
					hint: 'Split Bottom'
				}
			}
			// Center of pane: float in window
			const fx = Math.max(24, Math.min(window.innerWidth - 580, clientX - 240))
			const fy = Math.max(72, Math.min(window.innerHeight - 360, clientY - 18))
			return {
				outcome: { kind: 'dock', target: { kind: 'float', x: fx, y: fy } },
				rect: { left: fx, top: fy, width: 540, height: 380 },
				hint: 'Float Document Window'
			}
		}
	}

	const fx = Math.max(24, Math.min(window.innerWidth - 580, clientX - 240))
	const fy = Math.max(72, Math.min(window.innerHeight - 360, clientY - 18))
	return {
		outcome: { kind: 'dock', target: { kind: 'float', x: fx, y: fy } },
		rect: { left: fx, top: fy, width: 540, height: 380 },
		hint: 'Float Document Window'
	}
}

export function DocTabDragProvider({ children }: { children: ReactNode }) {
	const moveDocViewTab = useStudioStore((s) => s.moveDocViewTab)
	const popOutDocView = useStudioStore((s) => s.popOutDocView)
	const [activeDrag, setActiveDrag] = useState<ActiveDocDrag | null>(null)

	const pendingRef = useRef<{
		viewId: string
		docId: string
		docName: string
		startX: number
		startY: number
		active: boolean
		lastPreview: DocDropPreview | null
	} | null>(null)

	useEffect(() => {
		const onMove = (e: PointerEvent) => {
			const pending = pendingRef.current
			if (!pending) return
			if (!pending.active) {
				if (Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY) < 8) return
				pending.active = true
			}
			const preview = hitTestDocDropTarget(e.clientX, e.clientY, e.screenX, e.screenY)
			pending.lastPreview = preview
			setActiveDrag({
				viewId: pending.viewId,
				docId: pending.docId,
				docName: pending.docName,
				clientX: e.clientX,
				clientY: e.clientY,
				preview
			})
		}

		const finish = (commit: boolean) => {
			const pending = pendingRef.current
			if (!pending) return
			pendingRef.current = null
			setActiveDrag(null)
			if (!commit || !pending.active || !pending.lastPreview) return
			const { outcome } = pending.lastPreview
			if (outcome.kind === 'tear-off') {
				void popOutDocView(pending.viewId, {
					x: outcome.screenX,
					y: outcome.screenY,
					preferSide: outcome.preferSide,
					autoMaximize: true
				})
			} else {
				moveDocViewTab(pending.viewId, outcome.target)
			}
		}

		const onUp = () => finish(true)
		const onCancel = () => finish(false)
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape' && pendingRef.current?.active) {
				e.preventDefault()
				finish(false)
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
	}, [moveDocViewTab, popOutDocView])

	const startDocTabDrag = useCallback(
		(viewId: string, docId: string, docName: string, e: ReactPointerEvent<HTMLElement>) => {
			if (e.button !== 0) return
			pendingRef.current = {
				viewId,
				docId,
				docName,
				startX: e.clientX,
				startY: e.clientY,
				active: false,
				lastPreview: null
			}
		},
		[]
	)

	return (
		<DocTabDragContext.Provider
			value={{ draggingViewId: activeDrag?.viewId ?? null, startDocTabDrag }}
		>
			{children}

			{activeDrag && (
				<div className="pointer-events-none fixed inset-0 z-[95] select-none">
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
							<span className="bg-accent text-on-accent absolute top-2 left-2 rounded px-2 py-0.5 text-[10.5px] font-semibold shadow-sm">
								{activeDrag.preview.hint}
							</span>
						</div>
					)}

					<div
						style={{ left: activeDrag.clientX + 12, top: activeDrag.clientY + 12 }}
						className="floating-panel border-accent text-ink fixed flex items-center gap-1.5 border px-2 py-1 text-[11px] font-semibold shadow-lg"
					>
						<span>{activeDrag.docName}</span>
					</div>
				</div>
			)}
		</DocTabDragContext.Provider>
	)
}
