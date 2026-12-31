// Frameless Detached Document View OS Window Shell
// ------------------------------------------------
// Description: Full editable secondary OS/Browser window synced with Main via BroadcastChannel +
// content-addressed blobs, providing independent pan/zoom, per-window channel override, shared
// tool/color/history editing, Dock Back to Main, and native frameless Tauri window controls.

import { Loader2, PanelLeftClose } from 'lucide-react'
import { useEffect, useState } from 'react'
import { computeAdaptiveBrushMax, stepBrushSize } from '../../../lib/brushGeometry'
import { useT, useTr } from '../../../lib/i18n'
import { isDocumentDirty } from '../../../lib/documentTabs'
import {
	requestSatelliteDockBack,
	startSatelliteWindowSync
} from '../../../lib/multiWindowController'
import type { StudioWindowRole } from '../../../lib/multiWindowSync'
import {
	closeDesktopWindow,
	getCachedDesktopOs,
	getDesktopEnv,
	isTauriRuntime,
	minimizeDesktopWindow,
	setDesktopWindowTitle,
	startDesktopWindowDrag,
	subscribeDesktopWindowMaximized,
	toggleDesktopWindowMaximize,
	type DesktopOsKind
} from '../../../lib/platform'
import type { ViewChannel } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { FramelessResizeHandles, MacTrafficLights } from '../FramelessResizeHandles'
import { stepActiveViewportZoom, Viewport } from '../Viewport'

type ViewRole = Extract<StudioWindowRole, { kind: 'view' }>

const VIEW_CHANNELS: ReadonlyArray<{ id: ViewChannel; label: string }> = [
	{ id: 'composite', label: 'Composite' },
	{ id: 'alpha', label: 'Alpha' },
	{ id: 'normals', label: 'Normals' },
	{ id: 'depth', label: 'Depth' },
	{ id: 'mask', label: 'Mask' }
]

export function DetachedViewShell({ role }: { role: ViewRole }) {
	const tr = useTr()
	const t = useT()
	const [hydrated, setHydrated] = useState(false)
	const [paneZoom, setPaneZoom] = useState(0.65)
	const [channelOverride, setChannelOverride] = useState<ViewChannel | null>(null)
	const [isDesktop] = useState(() => isTauriRuntime())
	const [desktopOs, setDesktopOs] = useState<DesktopOsKind>(() => getCachedDesktopOs())
	const [windowMaximized, setWindowMaximized] = useState(false)

	const exactDoc = useStudioStore((s) => s.documents.find((d) => d.id === role.docId) ?? null)
	const fallbackDoc = useStudioStore((s) => getActiveDocument(s))
	const targetDoc = exactDoc ?? fallbackDoc
	const docClosed = hydrated && !exactDoc
	const activeTool = useStudioStore((s) => s.activeTool)

	useEffect(() => {
		const cleanup = startSatelliteWindowSync(role, {
			onHydrated: () => setHydrated(true)
		})
		return cleanup
	}, [role])

	useEffect(() => {
		const dirty = isDocumentDirty(targetDoc)
		const title = `${dirty ? '● ' : ''}${targetDoc.name} — ImageLab`
		document.title = title
		void setDesktopWindowTitle(title)
	}, [targetDoc])

	useEffect(() => {
		if (!isDesktop) return
		let unsub: (() => void) | undefined
		void subscribeDesktopWindowMaximized(setWindowMaximized).then((fn) => {
			unsub = fn
		})
		return () => unsub?.()
	}, [isDesktop])

	// Forward standard studio editing shortcuts directly inside the Monitor 2 view window
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			const tag = (document.activeElement as HTMLElement | null)?.tagName
			if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
			const mod = e.ctrlKey || e.metaKey
			const st = useStudioStore.getState()

			if (mod && e.key.toLowerCase() === 'z') {
				e.preventDefault()
				if (e.shiftKey) st.redo()
				else st.undo()
				return
			}
			if (mod && e.key.toLowerCase() === 'y') {
				e.preventDefault()
				st.redo()
				return
			}
			if (mod && (e.key === '+' || e.key === '=')) {
				e.preventDefault()
				stepActiveViewportZoom(1.25)
				return
			}
			if (mod && (e.key === '-' || e.key === '_')) {
				e.preventDefault()
				stepActiveViewportZoom(0.8)
				return
			}
			if (mod && e.key === '1') {
				e.preventDefault()
				stepActiveViewportZoom(1, true)
				return
			}
			if (e.key === '[') {
				const maxBrush = computeAdaptiveBrushMax(targetDoc.width, targetDoc.height)
				st.setBrush({ size: stepBrushSize(st.brushSize, -1, maxBrush, 1) })
				return
			}
			if (e.key === ']') {
				const maxBrush = computeAdaptiveBrushMax(targetDoc.width, targetDoc.height)
				st.setBrush({ size: stepBrushSize(st.brushSize, 1, maxBrush, 1) })
				return
			}
			if (e.key.toLowerCase() === 'x' && !mod && !e.altKey) {
				st.swapBrushColors()
				return
			}
			if (e.key.toLowerCase() === 'd' && !mod && !e.altKey && !e.shiftKey) {
				st.resetBrushColors()
				return
			}
			const toolMap: Record<string, Parameters<typeof st.setActiveTool>[0]> = {
				v: 'select',
				a: 'direct-select',
				m: 'marquee',
				l: 'lasso',
				w: 'smart-select',
				c: 'crop',
				b: 'paint',
				e: 'eraser',
				g: 'fill',
				p: 'pen',
				u: 'shape',
				t: 'text',
				k: 'light',
				i: 'eyedropper',
				h: 'hand',
				z: 'zoom'
			}
			const k = e.key.toLowerCase()
			if (!mod && !e.altKey && k in toolMap) {
				st.setActiveTool(toolMap[k]!)
			}
		}
		window.addEventListener('keydown', onKeyDown)
		return () => window.removeEventListener('keydown', onKeyDown)
	}, [targetDoc.width, targetDoc.height])

	useEffect(() => {
		if (!isDesktop) return
		let active = true
		void getDesktopEnv().then((info) => {
			if (active) setDesktopOs(info.os)
		})
		return () => {
			active = false
		}
	}, [isDesktop])

	const isMacDesktop = isDesktop && desktopOs === 'macos'

	return (
		<div className="bg-well text-ink flex h-dvh w-screen flex-col overflow-hidden select-none">
			<FramelessResizeHandles disabled={windowMaximized} />
			{/* Frameless Atelier Secondary Titlebar */}
			<header
				onMouseDown={(e) => {
					if (!isDesktop || e.button !== 0) return
					if ((e.target as HTMLElement).closest('button, select, input')) return
					if (e.detail === 2) void toggleDesktopWindowMaximize()
					else void startDesktopWindowDrag()
				}}
				className="bg-appbar border-border-subtle flex h-[32px] shrink-0 items-center justify-between gap-2 border-b pr-1 pl-2 text-xs"
			>
				<div className="flex min-w-0 items-center gap-2">
					{isMacDesktop && (
						<MacTrafficLights
							compact
							onClose={() => void closeDesktopWindow()}
							onMinimize={() => void minimizeDesktopWindow()}
							onMaximize={() => void toggleDesktopWindowMaximize()}
							maximized={windowMaximized}
						/>
					)}
					<img
						src="/icons/logo-app@64.png"
						srcSet="/icons/logo-app@32.png 1x, /icons/logo-app@64.png 2x"
						alt="ImageLab"
						className="h-4 w-4 shrink-0 rounded-[4px] object-contain"
					/>
					<span className="truncate font-semibold">{targetDoc.name}</span>
					<span className="font-mono-num text-ink-muted text-[10.5px]">
						{Math.round(paneZoom * 100)}%
					</span>
					<span className="ds-badge text-[10px] capitalize">{activeTool}</span>
				</div>

				<div className="flex shrink-0 items-center gap-1.5">
					<select
						id={`detached-channel-${role.viewId}`}
						name="windowViewChannel"
						aria-label={tr('Window view channel')}
						value={channelOverride ?? 'composite'}
						onChange={(e) => {
							const v = e.target.value as ViewChannel
							setChannelOverride(v === 'composite' ? null : v)
						}}
						className="bg-surface border-border-subtle h-5 rounded border px-1.5 text-[10.5px]"
					>
						{VIEW_CHANNELS.map((ch) => (
							<option key={ch.id} value={ch.id}>
								{ch.label}
							</option>
						))}
					</select>

					<button
						type="button"
						onClick={() => void requestSatelliteDockBack(role)}
						title={tr('Dock this view back into the Main studio window')}
						className="ds-btn ds-btn-secondary h-5 gap-1 px-2 text-[10.5px]"
					>
						<PanelLeftClose className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Dock Back')}</span>
					</button>

					{isDesktop && !isMacDesktop && (
						<div className="border-border-subtle ml-1 flex h-[32px] items-stretch border-l">
							<button
								type="button"
								aria-label={tr('Minimize')}
								onClick={() => void minimizeDesktopWindow()}
								className="hover:bg-hover text-ink-muted hover:text-ink flex w-8 items-center justify-center"
							>
								<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true">
									<line x1="1" y1="5.5" x2="9" y2="5.5" stroke="currentColor" strokeWidth="1" />
								</svg>
							</button>
							<button
								type="button"
								aria-label={windowMaximized ? tr('Restore') : tr('Maximize')}
								onClick={() => void toggleDesktopWindowMaximize()}
								className="hover:bg-hover text-ink-muted hover:text-ink flex w-8 items-center justify-center"
							>
								<svg width="9" height="9" viewBox="0 0 10 10" fill="none" aria-hidden="true">
									<rect
										x="1.5"
										y="1.5"
										width="7"
										height="7"
										stroke="currentColor"
										strokeWidth="1"
									/>
								</svg>
							</button>
							<button
								type="button"
								aria-label={tr('Close and return view to Main')}
								onClick={() => void closeDesktopWindow()}
								className="hover:bg-danger text-ink-muted flex w-8 items-center justify-center hover:text-white"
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

			<main className="relative flex min-h-0 flex-1 overflow-hidden">
				{!hydrated ? (
					<div className="text-ink-muted flex flex-1 items-center justify-center gap-2 text-xs">
						<Loader2 className="text-accent h-4 w-4 animate-spin" aria-hidden="true" />
						<span>{tr('Syncing live canvas from Main studio…')}</span>
					</div>
				) : docClosed ? (
					<div className="text-ink-muted flex flex-1 flex-col items-center justify-center gap-3 text-xs">
						<span>{t('detachedDocClosedTitle')}</span>
						<button
							type="button"
							onClick={() => void closeDesktopWindow()}
							className="ds-btn ds-btn-secondary px-3 py-1 text-xs"
						>
							{t('closeWindow')}
						</button>
					</div>
				) : (
					<Viewport
						paneId={role.viewId}
						docId={role.docId}
						isActivePane
						channelOverride={channelOverride}
						onZoomChange={setPaneZoom}
					/>
				)}
			</main>
		</div>
	)
}
