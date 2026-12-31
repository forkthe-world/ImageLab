// Cross-Platform Frameless Window Resize Grips & macOS Traffic Lights
// -------------------------------------------------------------------
// Description: Provides native 8-edge OS resize handles (`startResizeDragging`) for frameless
// Tauri v2 windows on Linux (Wayland/X11), macOS, and Windows, plus authentic left-aligned
// macOS traffic-light window controls (`Close · Minimize · Zoom`) for AppBar & detached shells.

import { useEffect, useState } from 'react'
import {
	isTauriRuntime,
	startDesktopWindowResize,
	type WindowResizeDirection
} from '../../lib/platform'
import { useTr } from '../../lib/i18n'

const RESIZE_ZONES: ReadonlyArray<{
	dir: WindowResizeDirection
	className: string
}> = [
	{ dir: 'North', className: 'top-0 right-2.5 left-2.5 h-[4px] cursor-n-resize' },
	{ dir: 'South', className: 'right-2.5 bottom-0 left-2.5 h-[4px] cursor-s-resize' },
	{ dir: 'West', className: 'top-2.5 bottom-2.5 left-0 w-[4px] cursor-w-resize' },
	{ dir: 'East', className: 'top-2.5 right-0 bottom-2.5 w-[4px] cursor-e-resize' },
	{ dir: 'NorthWest', className: 'top-0 left-0 h-2.5 w-2.5 cursor-nw-resize' },
	{ dir: 'NorthEast', className: 'top-0 right-0 h-2.5 w-2.5 cursor-ne-resize' },
	{ dir: 'SouthWest', className: 'bottom-0 left-0 h-2.5 w-2.5 cursor-sw-resize' },
	{ dir: 'SouthEast', className: 'right-0 bottom-0 h-2.5 w-2.5 cursor-se-resize' }
]

export function FramelessResizeHandles({ disabled = false }: { disabled?: boolean }) {
	const [isDesktop] = useState(() => isTauriRuntime())
	if (!isDesktop || disabled) return null

	return (
		<div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[75]">
			{RESIZE_ZONES.map((zone) => (
				<div
					key={zone.dir}
					onMouseDown={(e) => {
						if (e.button !== 0) return
						e.preventDefault()
						e.stopPropagation()
						void startDesktopWindowResize(zone.dir)
					}}
					className={`pointer-events-auto fixed ${zone.className}`}
				/>
			))}
		</div>
	)
}

export interface MacTrafficLightsProps {
	onClose: () => void
	onMinimize: () => void
	onMaximize?: () => void
	showMaximize?: boolean
	compact?: boolean
	maximized?: boolean
}

export function MacTrafficLights({
	onClose,
	onMinimize,
	onMaximize,
	showMaximize = true,
	compact = false,
	maximized = false
}: MacTrafficLightsProps) {
	const tr = useTr()
	const [windowFocused, setWindowFocused] = useState(() =>
		typeof document !== 'undefined' ? document.hasFocus() : true
	)

	useEffect(() => {
		const onFocus = () => setWindowFocused(true)
		const onBlur = () => setWindowFocused(false)
		window.addEventListener('focus', onFocus)
		window.addEventListener('blur', onBlur)
		return () => {
			window.removeEventListener('focus', onFocus)
			window.removeEventListener('blur', onBlur)
		}
	}, [])

	const sizeClass = compact ? 'h-2.5 w-2.5' : 'h-3 w-3'
	const gapClass = compact ? 'gap-1.5 px-1.5' : 'gap-[7px] pr-2 pl-1'
	const mutedClass = windowFocused ? '' : 'opacity-45 grayscale'

	return (
		<div
			data-macos-traffic-lights="true"
			className={`group flex shrink-0 items-center ${gapClass}`}
		>
			<button
				type="button"
				aria-label={tr('Close window')}
				title={tr('Close')}
				onClick={onClose}
				className={`flex ${sizeClass} items-center justify-center rounded-full border border-black/15 bg-[#ff5f57] text-[#4d0000] transition-opacity ${mutedClass}`}
			>
				<svg
					width="6"
					height="6"
					viewBox="0 0 6 6"
					aria-hidden="true"
					className="opacity-0 transition-opacity group-hover:opacity-100"
				>
					<path
						d="M1 1L5 5M5 1L1 5"
						stroke="currentColor"
						strokeWidth="1.2"
						strokeLinecap="round"
					/>
				</svg>
			</button>
			<button
				type="button"
				aria-label={tr('Minimize window')}
				title={tr('Minimize')}
				onClick={onMinimize}
				className={`flex ${sizeClass} items-center justify-center rounded-full border border-black/15 bg-[#febc2e] text-[#6d4500] transition-opacity ${mutedClass}`}
			>
				<svg
					width="6"
					height="6"
					viewBox="0 0 6 6"
					aria-hidden="true"
					className="opacity-0 transition-opacity group-hover:opacity-100"
				>
					<line
						x1="1"
						y1="3"
						x2="5"
						y2="3"
						stroke="currentColor"
						strokeWidth="1.2"
						strokeLinecap="round"
					/>
				</svg>
			</button>
			{showMaximize && onMaximize && (
				<button
					type="button"
					aria-label={maximized ? tr('Restore window') : tr('Maximize window')}
					title={maximized ? tr('Restore') : tr('Zoom')}
					onClick={onMaximize}
					className={`flex ${sizeClass} items-center justify-center rounded-full border border-black/15 bg-[#28c840] text-[#004d0c] transition-opacity ${mutedClass}`}
				>
					<svg
						width="6"
						height="6"
						viewBox="0 0 6 6"
						aria-hidden="true"
						className="opacity-0 transition-opacity group-hover:opacity-100"
					>
						<path
							d="M1.2 4.8L4.8 1.2M2.5 1.2H4.8V3.5M3.5 4.8H1.2V2.5"
							stroke="currentColor"
							strokeWidth="1.05"
							strokeLinecap="round"
							strokeLinejoin="round"
							fill="none"
						/>
					</svg>
				</button>
			)}
		</div>
	)
}
