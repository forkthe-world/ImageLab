// Universal Studio Range Slider
// -----------------------------
// Description: Accessible studio slider with click-to-type numeric readout and double-click
// reset-to-default on either the track or the numeric readout.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { formatSliderReadout, parseSliderInput } from '../../lib/sliderMath'

export interface StudioSliderProps {
	label?: string
	ariaLabel?: string
	title?: string
	value: number
	defaultValue: number
	min: number
	max: number
	step?: number
	displayScale?: number
	decimals?: number
	unit?: string
	displayOverride?: string
	disabled?: boolean
	onChange: (value: number) => void
	onCommit?: (value: number) => void
	className?: string
	labelClassName?: string
	trackClassName?: string
	readoutClassName?: string
	trailing?: ReactNode
}

export function StudioSlider({
	label,
	ariaLabel,
	title,
	value,
	defaultValue,
	min,
	max,
	step = 0.01,
	displayScale = 1,
	decimals,
	unit = '',
	displayOverride,
	disabled = false,
	onChange,
	onCommit,
	className = 'flex items-center gap-2 text-[11px]',
	labelClassName = 'text-ink-muted w-20 truncate',
	trackClassName = 'min-w-0 flex-1',
	readoutClassName = 'font-mono-num w-10 text-right',
	trailing
}: StudioSliderProps) {
	const [editing, setEditing] = useState(false)
	const [draft, setDraft] = useState('')
	const inputRef = useRef<HTMLInputElement>(null)
	const editStartedAtRef = useRef(0)

	const resolvedDecimals = decimals ?? (displayScale === 100 ? 0 : step >= 1 ? 0 : 2)
	const readoutText = formatSliderReadout(value, {
		displayScale,
		decimals: resolvedDecimals,
		unit,
		displayOverride
	})

	useEffect(() => {
		if (editing && inputRef.current) {
			inputRef.current.focus()
			inputRef.current.select()
		}
	}, [editing])

	const resetToDefault = () => {
		setEditing(false)
		onChange(defaultValue)
		onCommit?.(defaultValue)
	}

	const beginInlineEdit = () => {
		const now = Date.now()
		if (editing && now - editStartedAtRef.current < 380) {
			resetToDefault()
			return
		}
		editStartedAtRef.current = now
		const numericInit =
			resolvedDecimals === 0
				? String(Math.round(value * displayScale))
				: (value * displayScale).toFixed(resolvedDecimals)
		setDraft(numericInit)
		setEditing(true)
	}

	const commitInlineEdit = () => {
		if (!editing) return
		const parsed = parseSliderInput(draft, { min, max, step, displayScale })
		setEditing(false)
		if (parsed !== null) {
			onChange(parsed)
			onCommit?.(parsed)
		}
	}

	return (
		<div className={className} title={title}>
			{label && <span className={labelClassName}>{label}</span>}
			<input
				type="range"
				min={min}
				max={max}
				step={step}
				aria-label={ariaLabel ?? label}
				title="Drag to adjust · Double-click to reset"
				value={value}
				disabled={disabled}
				onChange={(e) => onChange(Number(e.target.value))}
				onPointerUp={() => onCommit?.(value)}
				onKeyUp={() => onCommit?.(value)}
				onDoubleClick={resetToDefault}
				className={trackClassName}
			/>
			{editing ? (
				<input
					ref={inputRef}
					type="text"
					inputMode="decimal"
					aria-label={`${ariaLabel ?? label ?? 'Value'} numeric input`}
					value={draft}
					onChange={(e) => setDraft(e.target.value)}
					onBlur={commitInlineEdit}
					onDoubleClick={resetToDefault}
					onKeyDown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault()
							commitInlineEdit()
						} else if (e.key === 'Escape') {
							e.preventDefault()
							setEditing(false)
						}
					}}
					className={`${readoutClassName} bg-surface border-accent h-5 rounded border px-1 text-[10.5px] outline-none`}
				/>
			) : (
				<button
					type="button"
					disabled={disabled}
					onClick={beginInlineEdit}
					onDoubleClick={resetToDefault}
					title="Click to type value · Double-click to reset"
					className={`${readoutClassName} hover:text-accent cursor-text rounded px-0.5 transition-colors`}
				>
					{readoutText}
				</button>
			)}
			{trailing}
		</div>
	)
}
