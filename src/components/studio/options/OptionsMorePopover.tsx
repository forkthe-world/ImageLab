// Progressive Disclosure Overflow Popover for ToolOptionsBar
// ----------------------------------------------------------
// Description: Compact Atelier trigger button + viewport-clamped fixed portal popover
// that tucks secondary tool options cleanly out of the 32px top bar so it never overflows.

import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTr } from '../../../lib/i18n'

interface OptionsMorePopoverProps {
	label: string
	title?: string
	activeCount?: number
	widthClassName?: string
	children: ReactNode
}

export function OptionsMorePopover({
	label,
	title,
	activeCount = 0,
	widthClassName = 'w-[256px]',
	children
}: OptionsMorePopoverProps) {
	const tr = useTr()
	const displayLabel = tr(label)
	const displayTitle = title ? tr(title) : displayLabel
	const [open, setOpen] = useState(false)
	const [pos, setPos] = useState<{ top: number; left: number }>({ top: 72, left: 16 })
	const triggerRef = useRef<HTMLButtonElement>(null)
	const panelRef = useRef<HTMLDivElement>(null)

	useLayoutEffect(() => {
		if (!open) return
		const btn = triggerRef.current
		if (!btn) return
		const r = btn.getBoundingClientRect()
		const panelW = panelRef.current?.offsetWidth || 260
		const vw = window.innerWidth
		const left = Math.max(8, Math.min(vw - panelW - 8, r.left))
		setPos({ top: Math.round(r.bottom + 6), left: Math.round(left) })
	}, [open])

	useEffect(() => {
		if (!open) return
		const onPointerDown = (e: PointerEvent) => {
			const target = e.target as Node | null
			if (!target) return
			if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return
			setOpen(false)
		}
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				setOpen(false)
				triggerRef.current?.focus()
			}
		}
		const onResize = () => setOpen(false)
		window.addEventListener('pointerdown', onPointerDown)
		window.addEventListener('keydown', onKeyDown)
		window.addEventListener('resize', onResize)
		return () => {
			window.removeEventListener('pointerdown', onPointerDown)
			window.removeEventListener('keydown', onKeyDown)
			window.removeEventListener('resize', onResize)
		}
	}, [open])

	return (
		<>
			<button
				ref={triggerRef}
				type="button"
				aria-expanded={open}
				aria-haspopup="dialog"
				title={displayTitle}
				onClick={() => setOpen((v) => !v)}
				className={`flex h-[22px] shrink-0 items-center gap-1 rounded border px-1.5 text-[10.5px] font-medium whitespace-nowrap transition-colors ${
					open || activeCount > 0
						? 'bg-accent-soft text-accent border-transparent'
						: 'border-border-subtle bg-panel hover:bg-hover text-ink-muted hover:text-ink'
				}`}
			>
				<SlidersHorizontal className="h-3 w-3 shrink-0" aria-hidden="true" />
				<span>{displayLabel}</span>
				{activeCount > 0 && (
					<span className="bg-accent text-on-accent font-mono-num flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-1 text-[9px] leading-none font-semibold">
						{activeCount}
					</span>
				)}
				<ChevronDown
					className={`h-2.5 w-2.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
					aria-hidden="true"
				/>
			</button>

			{open &&
				typeof document !== 'undefined' &&
				createPortal(
					<div
						ref={panelRef}
						role="dialog"
						aria-label={displayLabel}
						style={{ top: pos.top, left: pos.left }}
						className={`floating-panel border-border-strong fixed z-[70] space-y-2.5 border p-3 text-xs shadow-xl select-none ${widthClassName}`}
					>
						{children}
					</div>,
					document.body
				)}
		</>
	)
}
