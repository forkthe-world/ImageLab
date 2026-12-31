// Grouped Live-Preview Blend Mode Picker
// --------------------------------------
// Description: Accessible 7-category blend mode picker with portal dropdown (never clipped by
// dock overflow), 60 FPS live hover / arrow-key canvas preview, scroll-wheel scrubbing, and
// native grouped <select> variant for top-layer <dialog> modals.

import { Check, ChevronDown } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
	BLEND_MODE_CATALOG,
	BLEND_MODE_CATEGORIES,
	getBlendModeLabel,
	getBlendModeShortLabel,
	type BlendModeMeta
} from '../../lib/blendModes'
import { useTr } from '../../lib/i18n'
import type { BlendMode } from '../../lib/types'

export function BlendModePicker({
	id,
	ariaLabel,
	value,
	onChange,
	onPreview,
	filterOnly = false,
	className = 'h-[20px] w-[104px] shrink-0'
}: {
	id?: string
	ariaLabel: string
	value: BlendMode
	onChange: (mode: BlendMode) => void
	onPreview?: (mode: BlendMode | null) => void
	filterOnly?: boolean
	className?: string
}) {
	const tr = useTr()
	const [open, setOpen] = useState(false)
	const [menuPos, setMenuPos] = useState<{ top: number; left: number; maxH: number } | null>(null)
	const [highlighted, setHighlighted] = useState<BlendMode>(value)
	const triggerRef = useRef<HTMLButtonElement>(null)
	const menuRef = useRef<HTMLDivElement>(null)

	const visibleModes = useMemo(
		() => (filterOnly ? BLEND_MODE_CATALOG.filter((m) => m.filterCompatible) : BLEND_MODE_CATALOG),
		[filterOnly]
	)

	const grouped = useMemo(() => {
		const byCat = new Map<string, BlendModeMeta[]>()
		for (const item of visibleModes) {
			const list = byCat.get(item.category) ?? []
			list.push(item)
			byCat.set(item.category, list)
		}
		return BLEND_MODE_CATEGORIES.map((c) => ({
			...c,
			items: byCat.get(c.id) ?? []
		})).filter((g) => g.items.length > 0)
	}, [visibleModes])

	const closeMenu = () => {
		setOpen(false)
		onPreview?.(null)
	}

	const openMenu = () => {
		const rect = triggerRef.current?.getBoundingClientRect()
		if (!rect) return
		const menuW = 216
		const spaceBelow = window.innerHeight - rect.bottom - 10
		const spaceAbove = rect.top - 10
		const preferAbove = spaceBelow < 240 && spaceAbove > spaceBelow
		const maxH = Math.max(180, Math.min(440, preferAbove ? spaceAbove : spaceBelow))
		const top = preferAbove ? Math.max(8, rect.top - maxH - 4) : rect.bottom + 4
		const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.left))
		setMenuPos({ top, left, maxH })
		setHighlighted(value)
		setOpen(true)
	}

	useEffect(() => {
		if (!open) return
		const onDown = (e: MouseEvent) => {
			const target = e.target as Node | null
			if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return
			closeMenu()
		}
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.preventDefault()
				closeMenu()
				triggerRef.current?.focus()
				return
			}
			if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
				e.preventDefault()
				const idx = visibleModes.findIndex((m) => m.id === highlighted)
				const delta = e.key === 'ArrowDown' ? 1 : -1
				const nextIdx = (idx + delta + visibleModes.length) % visibleModes.length
				const nextMode = visibleModes[nextIdx]?.id
				if (nextMode) {
					setHighlighted(nextMode)
					onPreview?.(nextMode)
					menuRef.current
						?.querySelector<HTMLElement>(`[data-blend-id="${nextMode}"]`)
						?.scrollIntoView({ block: 'nearest' })
				}
				return
			}
			if (e.key === 'Enter') {
				e.preventDefault()
				onChange(highlighted)
				closeMenu()
				triggerRef.current?.focus()
			}
		}
		window.addEventListener('mousedown', onDown)
		window.addEventListener('keydown', onKey)
		return () => {
			window.removeEventListener('mousedown', onDown)
			window.removeEventListener('keydown', onKey)
		}
	}, [open, highlighted, visibleModes])

	useEffect(() => {
		return () => {
			onPreview?.(null)
		}
	}, [])

	const handleWheel = (e: React.WheelEvent<HTMLButtonElement>) => {
		if (open) return
		e.preventDefault()
		const idx = visibleModes.findIndex((m) => m.id === value)
		const delta = e.deltaY > 0 ? 1 : -1
		const nextIdx = Math.max(0, Math.min(visibleModes.length - 1, idx + delta))
		const nextMode = visibleModes[nextIdx]?.id
		if (nextMode && nextMode !== value) {
			onChange(nextMode)
		}
	}

	return (
		<>
			<button
				ref={triggerRef}
				id={id}
				type="button"
				aria-label={ariaLabel}
				aria-haspopup="listbox"
				aria-expanded={open}
				title={`${tr(getBlendModeLabel(value))} — ${tr('click for 35 blend modes or scroll wheel to cycle')}`}
				onClick={() => (open ? closeMenu() : openMenu())}
				onWheel={handleWheel}
				className={`bg-surface border-border-subtle hover:border-border-strong text-ink flex items-center justify-between gap-1 rounded border px-1.5 text-left text-[10.5px] transition-colors ${className}`}
			>
				<span className="min-w-0 truncate">{tr(getBlendModeShortLabel(value))}</span>
				<ChevronDown className="text-ink-muted h-3 w-3 shrink-0" aria-hidden="true" />
			</button>

			{open &&
				menuPos &&
				typeof document !== 'undefined' &&
				createPortal(
					<div
						ref={menuRef}
						role="listbox"
						aria-label={ariaLabel}
						onMouseLeave={() => onPreview?.(null)}
						style={{
							position: 'fixed',
							top: menuPos.top,
							left: menuPos.left,
							maxHeight: menuPos.maxH,
							width: 216,
							zIndex: 9999
						}}
						className="border-border-strong bg-panel text-ink overflow-y-auto rounded-md border p-1 shadow-xl"
					>
						{grouped.map((group, gIdx) => (
							<div
								key={group.id}
								className={gIdx > 0 ? 'border-border-subtle/70 mt-1 border-t pt-1' : ''}
							>
								<div className="text-ink-faint px-2 py-0.5 text-[9.5px] font-semibold tracking-wider uppercase">
									{tr(group.label)}
								</div>
								{group.items.map((item) => {
									const active = item.id === value
									const isHi = item.id === highlighted
									return (
										<button
											key={item.id}
											type="button"
											role="option"
											aria-selected={active}
											data-blend-id={item.id}
											onMouseEnter={() => {
												setHighlighted(item.id)
												onPreview?.(item.id)
											}}
											onClick={() => {
												onChange(item.id)
												closeMenu()
											}}
											className={`flex w-full items-center justify-between gap-1.5 rounded px-1.5 py-1 text-left text-[11px] transition-colors ${
												active
													? 'bg-accent-soft text-accent-ink font-medium'
													: isHi
														? 'bg-hover text-ink'
														: 'text-ink hover:bg-hover'
											}`}
										>
											<span className="flex min-w-0 items-center gap-1.5">
												<span className="flex h-3 w-3 shrink-0 items-center justify-center">
													{active && <Check className="text-accent h-3 w-3" aria-hidden="true" />}
												</span>
												<span className="truncate">{tr(item.label)}</span>
											</span>
											{item.badge && (
												<span className="bg-well text-ink-muted shrink-0 rounded px-1 py-px text-[9px] font-medium">
													{tr(item.badge)}
												</span>
											)}
										</button>
									)
								})}
							</div>
						))}
					</div>,
					document.body
				)}
		</>
	)
}

/**
 * Grouped native <select> with <optgroup> categories — safe inside top-layer <dialog> modals.
 */
export function GroupedBlendSelect({
	ariaLabel,
	value,
	onChange,
	filterOnly = true,
	className = 'ds-select h-6 min-w-0 flex-1 text-[10px]'
}: {
	ariaLabel: string
	value: BlendMode
	onChange: (mode: BlendMode) => void
	filterOnly?: boolean
	className?: string
}) {
	const tr = useTr()
	const visibleModes = filterOnly
		? BLEND_MODE_CATALOG.filter((m) => m.filterCompatible)
		: BLEND_MODE_CATALOG
	return (
		<select
			aria-label={tr(ariaLabel)}
			value={value}
			onChange={(e) => onChange(e.target.value as BlendMode)}
			className={className}
		>
			{BLEND_MODE_CATEGORIES.map((cat) => {
				const items = visibleModes.filter((m) => m.category === cat.id)
				if (items.length === 0) return null
				return (
					<optgroup key={cat.id} label={tr(cat.label)}>
						{items.map((item) => (
							<option key={item.id} value={item.id}>
								{tr(item.label)}
							</option>
						))}
					</optgroup>
				)
			})}
		</select>
	)
}
