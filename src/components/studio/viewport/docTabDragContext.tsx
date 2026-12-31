// Pointer-Driven Document Tab Drag-to-Split / Float / OS Tear-Off Context
// -----------------------------------------------------------------------
// Description: Drives silky live horizontal tab sliding inside AppBar/pane/floating tab strips
// (zero overlay), sleek 2px insertion lines when moving between strips, quiet frosted-glass
// drop previews for 4-way splits/float, and OS window tear-off past window bounds (Tauri desktop).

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
import { useTr } from '../../../lib/i18n'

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
	isInsertLine?: boolean
	isTearOff?: boolean
}

interface ActiveDocDrag {
	viewId: string
	docId: string
	docName: string
	mode: 'slide' | 'dock'
	sourceContainerId: string | null
	dragTranslateX: number
	clientX: number
	clientY: number
	preview: DocDropPreview | null
}

interface DocTabDragContextValue {
	draggingViewId: string | null
	dragMode: 'slide' | 'dock' | null
	dragSourceContainerId: string | null
	dragTranslateX: number
	startDocTabDrag: (
		viewId: string,
		docId: string,
		docName: string,
		e: ReactPointerEvent<HTMLElement>
	) => void
	consumeSuppressTabClick: () => boolean
}

const DocTabDragContext = createContext<DocTabDragContextValue>({
	draggingViewId: null,
	dragMode: null,
	dragSourceContainerId: null,
	dragTranslateX: 0,
	startDocTabDrag: () => {},
	consumeSuppressTabClick: () => false
})

export function useDocTabDrag(): DocTabDragContextValue {
	return useContext(DocTabDragContext)
}

function computeTabBarInsertPoint(
	el: HTMLElement,
	clientX: number
): { index: number; insertX: number } {
	const r = el.getBoundingClientRect()
	const tabBtns = Array.from(el.querySelectorAll<HTMLElement>('[data-doc-view-id]'))
	let index = tabBtns.length
	let insertX = r.left + 4
	for (let i = 0; i < tabBtns.length; i += 1) {
		const br = tabBtns[i]!.getBoundingClientRect()
		if (clientX < br.left + br.width * 0.5) {
			index = i
			insertX = br.left
			break
		}
		insertX = br.right
	}
	return { index, insertX: Math.max(r.left + 2, Math.min(r.right - 2, insertX)) }
}

function hitTestDocDropTarget(
	clientX: number,
	clientY: number,
	screenX: number,
	screenY: number,
	sourceContainerId: string | null,
	sourceVariant: 'pane' | 'floating',
	sourceTabCount: number
): DocDropPreview | null {
	// 1. Smart OS Tear-Off when dragged past Main window bounds in Tauri desktop
	const outLeft = clientX < -18
	const outRight = clientX > window.innerWidth + 18
	const outTop = clientY < -18
	const outBottom = clientY > window.innerHeight + 18
	if ((outLeft || outRight || outTop || outBottom) && isTauriRuntime()) {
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
				left: Math.max(8, Math.min(window.innerWidth - 200, clientX - 96)),
				top: Math.max(8, Math.min(window.innerHeight - 44, clientY - 18)),
				width: 192,
				height: 36
			},
			isTearOff: true
		}
	}

	// 2. Floating document window tab bars (sleek 2px insertion line)
	const floatingTabEls = Array.from(
		document.querySelectorAll<HTMLElement>('[data-doc-floating-tabs]')
	)
	for (const el of floatingTabEls) {
		const r = el.getBoundingClientRect()
		if (
			clientX >= r.left &&
			clientX <= r.right &&
			clientY >= r.top - 6 &&
			clientY <= r.bottom + 6
		) {
			const floatingId = el.dataset.docFloatingTabs
			if (floatingId) {
				const { index, insertX } = computeTabBarInsertPoint(el, clientX)
				return {
					outcome: { kind: 'dock', target: { kind: 'floating-tab', floatingId, index } },
					rect: {
						left: insertX - 1,
						top: r.top + 4,
						width: 2,
						height: Math.max(14, r.height - 8)
					},
					isInsertLine: true
				}
			}
		}
	}

	// 3. Docked pane tab bars or AppBar doc tab strip (sleek 2px insertion line)
	const paneTabEls = Array.from(document.querySelectorAll<HTMLElement>('[data-doc-pane-tabs]'))
	for (const el of paneTabEls) {
		const r = el.getBoundingClientRect()
		if (
			clientX >= r.left &&
			clientX <= r.right &&
			clientY >= r.top - 6 &&
			clientY <= r.bottom + 6
		) {
			const paneId = el.dataset.docPaneTabs
			if (paneId) {
				const { index, insertX } = computeTabBarInsertPoint(el, clientX)
				return {
					outcome: { kind: 'dock', target: { kind: 'pane-tab', paneId, index } },
					rect: {
						left: insertX - 1,
						top: r.top + 4,
						width: 2,
						height: Math.max(14, r.height - 8)
					},
					isInsertLine: true
				}
			}
		}
	}

	// 4. Docked viewport panes (4-edge split or center float)
	const paneEls = Array.from(document.querySelectorAll<HTMLElement>('[data-doc-pane]'))
	for (const el of paneEls) {
		const r = el.getBoundingClientRect()
		if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
			const paneId = el.dataset.docPane!
			const isSameSolePaneTab =
				sourceVariant === 'pane' && paneId === sourceContainerId && sourceTabCount <= 1

			if (!isSameSolePaneTab) {
				const relX = (clientX - r.left) / Math.max(1, r.width)
				const relY = (clientY - r.top) / Math.max(1, r.height)
				if (relX < 0.25) {
					return {
						outcome: { kind: 'dock', target: { kind: 'pane-split', paneId, edge: 'left' } },
						rect: {
							left: r.left + 2,
							top: r.top + 2,
							width: r.width * 0.5 - 4,
							height: r.height - 4
						}
					}
				}
				if (relX > 0.75) {
					return {
						outcome: { kind: 'dock', target: { kind: 'pane-split', paneId, edge: 'right' } },
						rect: {
							left: r.left + r.width * 0.5 + 2,
							top: r.top + 2,
							width: r.width * 0.5 - 4,
							height: r.height - 4
						}
					}
				}
				if (relY < 0.24) {
					return {
						outcome: { kind: 'dock', target: { kind: 'pane-split', paneId, edge: 'top' } },
						rect: {
							left: r.left + 2,
							top: r.top + 2,
							width: r.width - 4,
							height: r.height * 0.5 - 4
						}
					}
				}
				if (relY > 0.76) {
					return {
						outcome: { kind: 'dock', target: { kind: 'pane-split', paneId, edge: 'bottom' } },
						rect: {
							left: r.left + 2,
							top: r.top + r.height * 0.5 + 2,
							width: r.width - 4,
							height: r.height * 0.5 - 4
						}
					}
				}
			}

			// Center of pane: float in window
			const fx = Math.max(24, Math.min(window.innerWidth - 580, clientX - 240))
			const fy = Math.max(72, Math.min(window.innerHeight - 360, clientY - 18))
			return {
				outcome: { kind: 'dock', target: { kind: 'float', x: fx, y: fy } },
				rect: { left: fx, top: fy, width: 540, height: 380 }
			}
		}
	}

	const fx = Math.max(24, Math.min(window.innerWidth - 580, clientX - 240))
	const fy = Math.max(72, Math.min(window.innerHeight - 360, clientY - 18))
	return {
		outcome: { kind: 'dock', target: { kind: 'float', x: fx, y: fy } },
		rect: { left: fx, top: fy, width: 540, height: 380 }
	}
}

export function DocTabDragProvider({ children }: { children: ReactNode }) {
	const tr = useTr()
	const moveDocViewTab = useStudioStore((s) => s.moveDocViewTab)
	const popOutDocView = useStudioStore((s) => s.popOutDocView)
	const [activeDrag, setActiveDrag] = useState<ActiveDocDrag | null>(null)

	const suppressNextClickRef = useRef(false)
	const pendingRef = useRef<{
		viewId: string
		docId: string
		docName: string
		startX: number
		startY: number
		anchorX: number
		dragTranslateX: number
		active: boolean
		sourceStripEl: HTMLElement | null
		sourceContainerId: string | null
		sourceVariant: 'pane' | 'floating'
		pendingSwapIndex: number | null
		lastPreview: DocDropPreview | null
	} | null>(null)

	useEffect(() => {
		const onMove = (e: PointerEvent) => {
			const pending = pendingRef.current
			if (!pending) return
			if (!pending.active) {
				if (Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY) < 5) return
				pending.active = true
				suppressNextClickRef.current = true
			}
			e.preventDefault()

			// Live in-strip horizontal tab sliding when staying inside the originating tab bar (zero overlay)
			const stripEl = pending.sourceStripEl
			if (stripEl && stripEl.isConnected && pending.sourceContainerId) {
				const sr = stripEl.getBoundingClientRect()
				const inSlideCorridor =
					e.clientY >= sr.top - 22 &&
					e.clientY <= sr.bottom + 24 &&
					e.clientX >= sr.left - 16 &&
					e.clientX <= sr.right + 16

				if (inSlideCorridor) {
					const tabEls = Array.from(stripEl.querySelectorAll<HTMLElement>('[data-doc-view-id]'))
					const currentIdx = tabEls.findIndex((el) => el.dataset.docViewId === pending.viewId)
					if (pending.pendingSwapIndex !== null && currentIdx === pending.pendingSwapIndex) {
						pending.pendingSwapIndex = null
					}
					if (pending.pendingSwapIndex === null && currentIdx !== -1 && tabEls.length > 1) {
						let targetIdx = currentIdx
						for (let i = 0; i < tabEls.length; i += 1) {
							if (i === currentIdx) continue
							const br = tabEls[i]!.getBoundingClientRect()
							const mid = br.left + br.width * 0.5
							if (i < currentIdx && e.clientX < mid) {
								targetIdx = i
								break
							}
							if (i > currentIdx && e.clientX > mid) {
								targetIdx = i
							}
						}
						if (targetIdx !== currentIdx) {
							const draggedRect = tabEls[currentIdx]!.getBoundingClientRect()
							const untransformedLeft = draggedRect.left - pending.dragTranslateX
							const untransformedRight = draggedRect.right - pending.dragTranslateX
							const targetRect = tabEls[targetIdx]!.getBoundingClientRect()
							const shift =
								targetIdx > currentIdx
									? targetRect.right - untransformedRight
									: targetRect.left - untransformedLeft
							pending.anchorX += shift
							pending.pendingSwapIndex = targetIdx
							if (pending.sourceVariant === 'floating') {
								moveDocViewTab(pending.viewId, {
									kind: 'floating-tab',
									floatingId: pending.sourceContainerId,
									index: targetIdx
								})
							} else {
								moveDocViewTab(pending.viewId, {
									kind: 'pane-tab',
									paneId: pending.sourceContainerId,
									index: targetIdx
								})
							}
						}
					}
					const clampedDelta = Math.max(-42, Math.min(42, e.clientX - pending.anchorX))
					pending.dragTranslateX = clampedDelta
					pending.lastPreview = null
					setActiveDrag({
						viewId: pending.viewId,
						docId: pending.docId,
						docName: pending.docName,
						mode: 'slide',
						sourceContainerId: pending.sourceContainerId,
						dragTranslateX: clampedDelta,
						clientX: e.clientX,
						clientY: e.clientY,
						preview: null
					})
					return
				}
			}

			pending.pendingSwapIndex = null
			pending.dragTranslateX = 0
			const sourceTabCount = pending.sourceStripEl
				? pending.sourceStripEl.querySelectorAll('[data-doc-view-id]').length
				: 1
			const preview = hitTestDocDropTarget(
				e.clientX,
				e.clientY,
				e.screenX,
				e.screenY,
				pending.sourceContainerId,
				pending.sourceVariant,
				sourceTabCount
			)
			pending.lastPreview = preview
			setActiveDrag({
				viewId: pending.viewId,
				docId: pending.docId,
				docName: pending.docName,
				mode: 'dock',
				sourceContainerId: pending.sourceContainerId,
				dragTranslateX: 0,
				clientX: e.clientX,
				clientY: e.clientY,
				preview
			})
		}

		const finish = (commit: boolean) => {
			const pending = pendingRef.current
			if (!pending) return
			const didDrag = pending.active
			pendingRef.current = null
			setActiveDrag(null)
			if (didDrag) {
				setTimeout(() => {
					suppressNextClickRef.current = false
				}, 0)
			}
			if (!commit || !didDrag || !pending.lastPreview) return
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

		window.addEventListener('pointermove', onMove, { passive: false })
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

	useEffect(() => {
		if (!activeDrag) return
		document.body.style.userSelect = 'none'
		if (activeDrag.mode === 'slide') {
			document.body.style.cursor = 'grabbing'
		}
		return () => {
			document.body.style.userSelect = ''
			document.body.style.cursor = ''
		}
	}, [activeDrag])

	const consumeSuppressTabClick = useCallback(() => {
		if (!suppressNextClickRef.current) return false
		suppressNextClickRef.current = false
		return true
	}, [])

	const startDocTabDrag = useCallback(
		(viewId: string, docId: string, docName: string, e: ReactPointerEvent<HTMLElement>) => {
			if (e.button !== 0) return
			suppressNextClickRef.current = false
			const targetEl = e.currentTarget as HTMLElement
			const paneStrip = targetEl.closest<HTMLElement>('[data-doc-pane-tabs]')
			const floatStrip = targetEl.closest<HTMLElement>('[data-doc-floating-tabs]')
			pendingRef.current = {
				viewId,
				docId,
				docName,
				startX: e.clientX,
				startY: e.clientY,
				anchorX: e.clientX,
				dragTranslateX: 0,
				active: false,
				sourceStripEl: paneStrip ?? floatStrip ?? null,
				sourceContainerId:
					paneStrip?.dataset.docPaneTabs ?? floatStrip?.dataset.docFloatingTabs ?? null,
				sourceVariant: floatStrip ? 'floating' : 'pane',
				pendingSwapIndex: null,
				lastPreview: null
			}
		},
		[]
	)

	return (
		<DocTabDragContext.Provider
			value={{
				draggingViewId: activeDrag?.viewId ?? null,
				dragMode: activeDrag?.mode ?? null,
				dragSourceContainerId: activeDrag?.sourceContainerId ?? null,
				dragTranslateX: activeDrag?.dragTranslateX ?? 0,
				startDocTabDrag,
				consumeSuppressTabClick
			}}
		>
			{children}

			{/* Quiet Frosted-Glass Drop-Zone Overlay (only shown when dragging OUT of a tab strip) */}
			{activeDrag && activeDrag.mode === 'dock' && (
				<div className="pointer-events-none fixed inset-0 z-[95] select-none">
					{activeDrag.preview &&
						(activeDrag.preview.isInsertLine ? (
							<div
								style={{
									left: activeDrag.preview.rect.left,
									top: activeDrag.preview.rect.top,
									width: activeDrag.preview.rect.width,
									height: activeDrag.preview.rect.height
								}}
								className="ds-dock-insert-line fixed rounded-full"
							/>
						) : (
							<div
								style={{
									left: activeDrag.preview.rect.left,
									top: activeDrag.preview.rect.top,
									width: activeDrag.preview.rect.width,
									height: activeDrag.preview.rect.height
								}}
								className={`ds-dock-drop-preview fixed rounded-[6px] border transition-[left,top,width,height] duration-75 ${
									activeDrag.preview.outcome.kind === 'dock' &&
									activeDrag.preview.outcome.target.kind === 'float'
										? 'ds-dock-drop-preview-float border-dashed'
										: 'shadow-sm'
								}`}
							/>
						))}

					<div
						style={{ left: activeDrag.clientX + 12, top: activeDrag.clientY + 12 }}
						className="floating-panel text-ink fixed flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium shadow-lg"
					>
						<span className="max-w-[180px] truncate">{activeDrag.docName}</span>
						{activeDrag.preview?.isTearOff && (
							<span className="text-ink-muted text-[10px]">{tr('· New window')}</span>
						)}
					</div>
				</div>
			)}
		</DocTabDragContext.Provider>
	)
}
