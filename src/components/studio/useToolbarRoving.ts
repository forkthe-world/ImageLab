// Toolbar Roving Tabindex Fallback
// --------------------------------
// Description: Installs arrow-key / Home / End navigation on role="toolbar" when native focusgroup is unavailable.

import { useEffect, type RefObject } from 'react'

export function useToolbarRoving(barRef: RefObject<HTMLDivElement | null>): void {
	useEffect(() => {
		const bar = barRef.current
		if (!bar || 'focusGroup' in HTMLElement.prototype) return

		const getItems = () =>
			Array.from(bar.querySelectorAll<HTMLButtonElement>('button:not([hidden])'))

		const items = getItems()
		items.forEach((b, i) => {
			b.tabIndex = i === 0 ? 0 : -1
		})

		const onFocusIn = (e: FocusEvent) => {
			const target = e.target as HTMLButtonElement | null
			if (!target) return
			const cur = getItems()
			if (cur.includes(target)) {
				cur.forEach((b) => {
					b.tabIndex = b === target ? 0 : -1
				})
			}
		}

		const onKeyDown = (e: KeyboardEvent) => {
			const vertical = bar.getAttribute('aria-orientation') === 'vertical'
			const rtl = getComputedStyle(bar).direction === 'rtl'
			const stepMap: Record<string, number> = vertical
				? { ArrowDown: 1, ArrowUp: -1 }
				: { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }

			const cur = getItems()
			if (cur.length === 0) return
			const activeIdx = Math.max(
				0,
				cur.indexOf(document.activeElement as HTMLButtonElement)
			)

			let nextIdx = -1
			if (e.key in stepMap) {
				nextIdx = (activeIdx + stepMap[e.key] + cur.length) % cur.length
			} else if (e.key === 'Home') {
				nextIdx = 0
			} else if (e.key === 'End') {
				nextIdx = cur.length - 1
			}

			if (nextIdx >= 0) {
				e.preventDefault()
				cur[nextIdx]?.focus()
			}
		}

		bar.addEventListener('focusin', onFocusIn)
		bar.addEventListener('keydown', onKeyDown)
		return () => {
			bar.removeEventListener('focusin', onFocusIn)
			bar.removeEventListener('keydown', onKeyDown)
		}
	}, [barRef])
}

