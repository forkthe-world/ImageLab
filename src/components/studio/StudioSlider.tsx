// Universal Studio Range Slider
// -----------------------------
// Description: Accessible studio slider with click-to-type numeric readout and double-click
// reset-to-default on either the track or the numeric readout.

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
	formatSliderReadout,
	parseSliderInput,
	sliderRatioToValue,
	sliderValueToRatio
} from '../../lib/sliderMath'
import { useTr } from '../../lib/i18n'

export interface StudioSliderProps {
	label?: string
	ariaLabel?: string
	title?: string
	value: number
	defaultValue: number
	min: number
	max: number
	step?: number
	/** Optional perceptual power curve (> 1 expands small-value precision on the slider track). */
	curve?: number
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

const CURVED_TRACK_STEPS = 1000

export function StudioSlider({
	label,
	ariaLabel,
	title,
	value,
	defaultValue,
	min,
	max,
	step = 0.01,
	curve = 1,
	displayScale = 1,
	decimals,
	unit = '',
	displayOverride,
	disabled = false,
	onChange,
	onCommit,
	className = 'flex items-center gap-2 text-[11px]',
	labelClassName = 'text-ink-muted w-20 shrink-0 truncate',
	trackClassName = 'min-w-0 w-full flex-1',
	readoutClassName = 'font-mono-num w-10 shrink-0 text-right',
	trailing
}: StudioSliderProps) {
	const tr = useTr()
	const sliderId = useId()
	const [editing, setEditing] = useState(false)
	const [draft, setDraft] = useState('')
	const inputRef = useRef<HTMLInputElement>(null)
	const editStartedAtRef = useRef(0)

	const isCurved = Number.isFinite(curve) && curve > 0 && curve !== 1
	const rangeMin = isCurved ? 0 : min
	const rangeMax = isCurved ? CURVED_TRACK_STEPS : max
	const rangeStep = isCurved ? 1 : step
	const rangeValue = isCurved
		? Math.round(sliderValueToRatio(value, min, max, curve) * CURVED_TRACK_STEPS)
		: value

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

	const displayLabel = label ? tr(label) : undefined
	const displayAriaLabel = ariaLabel ? tr(ariaLabel) : displayLabel
	const displayTitle = title ? tr(title) : undefined

	return (
		<div className={className} title={displayTitle}>
			{displayLabel && (
				<label htmlFor={sliderId} className={labelClassName}>
					{displayLabel}
				</label>
			)}
			<input
				id={sliderId}
				name={sliderId}
				type="range"
				min={rangeMin}
				max={rangeMax}
				step={rangeStep}
				aria-label={displayAriaLabel}
				aria-valuemin={min}
				aria-valuemax={max}
				aria-valuenow={value}
				aria-valuetext={readoutText}
				title={tr('Drag to adjust · Double-click to reset')}
				value={rangeValue}
				disabled={disabled}
				onChange={(e) => {
					const raw = Number(e.target.value)
					const next = isCurved
						? sliderRatioToValue(raw / CURVED_TRACK_STEPS, min, max, curve, step)
						: raw
					onChange(next)
				}}
				onPointerUp={() => onCommit?.(value)}
				onKeyUp={() => onCommit?.(value)}
				onDoubleClick={resetToDefault}
				className={trackClassName}
			/>
			{editing ? (
				<input
					ref={inputRef}
					id={`${sliderId}-num`}
					name={`${sliderId}-num`}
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
					className={`${readoutClassName} bg-surface border-border-strong h-5 rounded border px-1 text-[10.5px] outline-none`}
				/>
			) : (
				<button
					type="button"
					disabled={disabled}
					onClick={beginInlineEdit}
					onDoubleClick={resetToDefault}
					title={tr('Click to type value · Double-click to reset')}
					className={`${readoutClassName} hover:text-accent cursor-text rounded px-0.5 transition-colors`}
				>
					{readoutText}
				</button>
			)}
			{trailing}
		</div>
	)
}
