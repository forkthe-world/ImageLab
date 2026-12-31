// Pointer-Driven Drag-to-Dock Context & Frosted-Glass Overlay
// -----------------------------------------------------------
// Description: Manages pointer-captured panel tab dragging with silky live in-strip horizontal
// sliding (no overlay), sleek 2px insertion lines when moving between tab strips, quiet frosted
// glass drop-zone previews, and Tauri OS window tear-off past the window border.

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
import { useTr } from '../../../lib/i18n'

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
	isInsertLine?: boolean
	isTearOff?: boolean
}

interface ActiveDragState {
	panelId: DockPanelId
	mode: 'slide' | 'dock'
	sourceKey: string | null
	dragTranslateX: number
	clientX: number
	clientY: number
	preview: DropPreview | null
}

interface DockDragContextValue {
	draggingPanelId: DockPanelId | null
	dragMode: 'slide' | 'dock' | null
	dragSourceKey: string | null
	dragTranslateX: number
	startTabDrag: (panelId: DockPanelId, e: ReactPointerEvent<HTMLElement>) => void
	consumeSuppressTabClick: () => boolean
}

const DockDragContext = createContext<DockDragContextValue>({
	draggingPanelId: null,
	dragMode: null,
	dragSourceKey: null,
	dragTranslateX: 0,
	startTabDrag: () => {},
	consumeSuppressTabClick: () => false
})

export function useDockDrag(): DockDragContextValue {
	return useContext(DockDragContext)
}

function computeTabBarInsertPoint(
	el: HTMLElement,
	clientX: number
): { index: number; insertX: number } {
	const r = el.getBoundingClientRect()
	const tabBtns = Array.from(el.querySelectorAll<HTMLElement>('[data-dock-tab-id]'))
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

function hitTestDropTarget(
	clientX: number,
	clientY: number,
	screenX: number,
	screenY: number,
	panelId: DockPanelId,
	sourceGroupKey: string | null,
	sourceTabCount: number
): DropPreview | null {
	// 0. Smart Tear-Off to separate OS window when dragged outside Main bounds in Tauri desktop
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
				screenX: Math.round(screenX - 150),
				screenY: Math.round(screenY - 20),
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

	const stageEl = document.querySelector<HTMLElement>('[data-dock-stage="true"]')
	const stageRect = stageEl?.getBoundingClientRect()

	// 1. Floating tab strips (merge at exact index — sleek 2px insertion line)
	const floatingTabEls = Array.from(
		document.querySelectorAll<HTMLElement>('[data-dock-floating-tabs]')
	)
	for (const el of floatingTabEls) {
		const r = el.getBoundingClientRect()
		if (
			clientX >= r.left &&
			clientX <= r.right &&
			clientY >= r.top - 6 &&
			clientY <= r.bottom + 6
		) {
			const floatingId = el.dataset.dockFloatingTabs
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

	// 2. Docked group tab bars (merge or reorder at exact index — sleek 2px insertion line)
	const groupTabEls = Array.from(document.querySelectorAll<HTMLElement>('[data-dock-group-tabs]'))
	for (const el of groupTabEls) {
		const r = el.getBoundingClientRect()
		if (
			clientX >= r.left &&
			clientX <= r.right &&
			clientY >= r.top - 6 &&
			clientY <= r.bottom + 6
		) {
			const [side, groupId] = (el.dataset.dockGroupTabs ?? '').split(':') as [DockSide, string]
			if (side && groupId) {
				const { index, insertX } = computeTabBarInsertPoint(el, clientX)
				return {
					outcome: { kind: 'dock', target: { kind: 'group-tab', side, groupId, index } },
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

	// 3. Docked group bodies (split above / merge center / split below)
	const groupEls = Array.from(document.querySelectorAll<HTMLElement>('[data-dock-group]'))
	for (const el of groupEls) {
		const r = el.getBoundingClientRect()
		if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
			const key = el.dataset.dockGroup ?? ''
			const [side, groupId] = key.split(':') as [DockSide, string]
			if (!side || !groupId) continue
			const isSameSoleGroupTab = sourceGroupKey === key && sourceTabCount <= 1
			if (!isSameSoleGroupTab) {
				const relY = (clientY - r.top) / Math.max(1, r.height)
				if (relY < 0.28) {
					return {
						outcome: {
							kind: 'dock',
							target: { kind: 'group-split', side, groupId, position: 'above' }
						},
						rect: {
							left: r.left,
							top: r.top,
							width: r.width,
							height: Math.max(48, r.height * 0.45)
						}
					}
				}
				if (relY > 0.72) {
					const h = Math.max(48, r.height * 0.45)
					return {
						outcome: {
							kind: 'dock',
							target: { kind: 'group-split', side, groupId, position: 'below' }
						},
						rect: { left: r.left, top: r.bottom - h, width: r.width, height: h }
					}
				}
			}
			return {
				outcome: { kind: 'dock', target: { kind: 'group-tab', side, groupId } },
				rect: { left: r.left, top: r.top, width: r.width, height: r.height }
			}
		}
	}

	// 4. Dock icon rails (drop onto collapsed 34px rail expands & docks on that side)
	const railEls = Array.from(document.querySelectorAll<HTMLElement>('[data-dock-rail]'))
	for (const el of railEls) {
		const r = el.getBoundingClientRect()
		if (
			clientX >= r.left - 14 &&
			clientX <= r.right + 14 &&
			clientY >= r.top &&
			clientY <= r.bottom
		) {
			const side = el.dataset.dockRail as DockSide
			return {
				outcome: { kind: 'dock', target: { kind: 'column', side } },
				rect: {
					left: side === 'left' ? r.left : r.right - 236,
					top: r.top,
					width: 236,
					height: r.height
				}
			}
		}
	}

	// 5. Left / Right outer edges of the studio stage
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
					left: stageRect.left + 6,
					top: stageRect.top + 6,
					width: 244,
					height: Math.max(120, stageRect.height - 12)
				}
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
					left: stageRect.right - 250,
					top: stageRect.top + 6,
					width: 244,
					height: Math.max(120, stageRect.height - 12)
				}
			}
		}
	}

	// 6. Float at pointer coordinates
	const meta = DOCK_PANEL_META[panelId]
	const fx = Math.max(
		16,
		Math.min(window.innerWidth - meta.defaultFloatingWidth - 16, clientX - 110)
	)
	const fy = Math.max(44, Math.min(window.innerHeight - 160, clientY - 14))
	return {
		outcome: { kind: 'dock', target: { kind: 'float', x: fx, y: fy } },
		rect: {
			left: fx,
			top: fy,
			width: meta.defaultFloatingWidth,
			height: Math.min(meta.defaultFloatingHeight, 320)
		}
	}
}

export function DockDragProvider({ children }: { children: ReactNode }) {
	const tr = useTr()
	const moveDockTab = useStudioStore((s) => s.moveDockTab)
	const popOutPanelGroup = useStudioStore((s) => s.popOutPanelGroup)
	const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null)
	const suppressNextClickRef = useRef(false)
	const pendingRef = useRef<{
		panelId: DockPanelId
		startX: number
		startY: number
		anchorX: number
		dragTranslateX: number
		active: boolean
		sourceStripEl: HTMLElement | null
		sourceGroupKey: string | null
		sourceFloatingId: string | null
		pendingSwapIndex: number | null
		lastPreview: DropPreview | null
	} | null>(null)

	useEffect(() => {
		const onMove = (e: PointerEvent) => {
			const pending = pendingRef.current
			if (!pending) return
			const dx = e.clientX - pending.startX
			const dy = e.clientY - pending.startY
			if (!pending.active) {
				if (Math.hypot(dx, dy) < 6) return
				pending.active = true
				suppressNextClickRef.current = true
			}

			// Live in-strip tab sliding when staying inside the originating tab bar corridor (zero overlay)
			const stripEl = pending.sourceStripEl
			if (stripEl && stripEl.isConnected) {
				const sr = stripEl.getBoundingClientRect()
				const inSlideCorridor =
					e.clientY >= sr.top - 20 &&
					e.clientY <= sr.bottom + 22 &&
					e.clientX >= sr.left - 12 &&
					e.clientX <= sr.right + 12

				if (inSlideCorridor) {
					const tabBtns = Array.from(stripEl.querySelectorAll<HTMLElement>('[data-dock-tab-id]'))
					const currentIdx = tabBtns.findIndex((b) => b.dataset.dockTabId === pending.panelId)
					if (pending.pendingSwapIndex !== null && currentIdx === pending.pendingSwapIndex) {
						pending.pendingSwapIndex = null
					}
					if (pending.pendingSwapIndex === null && currentIdx !== -1 && tabBtns.length > 1) {
						let targetIdx = currentIdx
						for (let i = 0; i < tabBtns.length; i += 1) {
							if (i === currentIdx) continue
							const br = tabBtns[i]!.getBoundingClientRect()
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
							const draggedRect = tabBtns[currentIdx]!.getBoundingClientRect()
							const untransformedLeft = draggedRect.left - pending.dragTranslateX
							const untransformedRight = draggedRect.right - pending.dragTranslateX
							const targetRect = tabBtns[targetIdx]!.getBoundingClientRect()
							const shift =
								targetIdx > currentIdx
									? targetRect.right - untransformedRight
									: targetRect.left - untransformedLeft
							pending.anchorX += shift
							pending.pendingSwapIndex = targetIdx
							if (pending.sourceGroupKey) {
								const [side, groupId] = pending.sourceGroupKey.split(':') as [DockSide, string]
								if (side && groupId) {
									moveDockTab(pending.panelId, {
										kind: 'group-tab',
										side,
										groupId,
										index: targetIdx
									})
								}
							} else if (pending.sourceFloatingId) {
								moveDockTab(pending.panelId, {
									kind: 'floating-tab',
									floatingId: pending.sourceFloatingId,
									index: targetIdx
								})
							}
						}
					}
					const clampedDelta = Math.max(-42, Math.min(42, e.clientX - pending.anchorX))
					pending.dragTranslateX = clampedDelta
					pending.lastPreview = null
					setActiveDrag({
						panelId: pending.panelId,
						mode: 'slide',
						sourceKey: pending.sourceGroupKey ?? pending.sourceFloatingId,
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
				? pending.sourceStripEl.querySelectorAll('[data-dock-tab-id]').length
				: 1
			const preview = hitTestDropTarget(
				e.clientX,
				e.clientY,
				e.screenX,
				e.screenY,
				pending.panelId,
				pending.sourceGroupKey,
				sourceTabCount
			)
			pending.lastPreview = preview
			setActiveDrag({
				panelId: pending.panelId,
				mode: 'dock',
				sourceKey: pending.sourceGroupKey ?? pending.sourceFloatingId,
				dragTranslateX: 0,
				clientX: e.clientX,
				clientY: e.clientY,
				preview
			})
		}

		const finishDrag = (commit: boolean) => {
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
			if (commit && didDrag && pending.lastPreview) {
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

	const startTabDrag = useCallback((panelId: DockPanelId, e: ReactPointerEvent<HTMLElement>) => {
		if (e.button !== 0) return
		suppressNextClickRef.current = false
		const targetEl = e.currentTarget as HTMLElement
		const groupStrip = targetEl.closest<HTMLElement>('[data-dock-group-tabs]')
		const floatStrip = targetEl.closest<HTMLElement>('[data-dock-floating-tabs]')
		pendingRef.current = {
			panelId,
			startX: e.clientX,
			startY: e.clientY,
			anchorX: e.clientX,
			dragTranslateX: 0,
			active: false,
			sourceStripEl: groupStrip ?? floatStrip ?? null,
			sourceGroupKey: groupStrip?.dataset.dockGroupTabs ?? null,
			sourceFloatingId: floatStrip?.dataset.dockFloatingTabs ?? null,
			pendingSwapIndex: null,
			lastPreview: null
		}
	}, [])

	return (
		<DockDragContext.Provider
			value={{
				draggingPanelId: activeDrag?.panelId ?? null,
				dragMode: activeDrag?.mode ?? null,
				dragSourceKey: activeDrag?.sourceKey ?? null,
				dragTranslateX: activeDrag?.dragTranslateX ?? 0,
				startTabDrag,
				consumeSuppressTabClick
			}}
		>
			{children}

			{/* Quiet Frosted-Glass Drop-Zone Overlay (only shown when dragging OUT of a tab strip) */}
			{activeDrag && activeDrag.mode === 'dock' && (
				<div className="pointer-events-none fixed inset-0 z-[90] select-none">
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
						style={{
							left: activeDrag.clientX + 12,
							top: activeDrag.clientY + 12
						}}
						className="floating-panel text-ink fixed flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium shadow-lg"
					>
						<span>{getDockPanelLabel(activeDrag.panelId)}</span>
						{activeDrag.preview?.isTearOff && (
							<span className="text-ink-muted text-[10px]">{tr('· New window')}</span>
						)}
					</div>
				</div>
			)}
		</DockDragContext.Provider>
	)
}
