// Native Dialog Hook
// ------------------
// Description: Manages native <dialog closedby="any"> showModal/close, returnValue reset, and light-dismiss fallback.

import { useEffect, type RefObject } from 'react'

export function useNativeDialog(
	dialogRef: RefObject<HTMLDialogElement | null>,
	open: boolean,
	onClose: () => void
): void {
	useEffect(() => {
		const el = dialogRef.current
		if (!el) return
		if (open && !el.open) {
			el.showModal()
		} else if (!open && el.open) {
			el.close()
		}
	}, [dialogRef, open])

	useEffect(() => {
		const el = dialogRef.current
		if (!el) return

		const handleClose = () => {
			el.returnValue = ''
			onClose()
		}
		el.addEventListener('close', handleClose)

		// Progressive enhancement fallback when <dialog closedby="any"> is unsupported
		let cleanupFallback: (() => void) | undefined
		if (!('closedBy' in HTMLDialogElement.prototype)) {
			let pressedOutside = false
			const isOutside = (e: PointerEvent) => {
				const r = el.getBoundingClientRect()
				return (
					e.clientX < r.left ||
					e.clientX > r.right ||
					e.clientY < r.top ||
					e.clientY > r.bottom
				)
			}
			const onDown = (e: PointerEvent) => {
				pressedOutside = isOutside(e)
			}
			const onUp = (e: PointerEvent) => {
				if (pressedOutside && isOutside(e) && el.open) el.close()
			}
			el.addEventListener('pointerdown', onDown)
			el.addEventListener('pointerup', onUp)
			cleanupFallback = () => {
				el.removeEventListener('pointerdown', onDown)
				el.removeEventListener('pointerup', onUp)
			}
		}

		return () => {
			el.removeEventListener('close', handleClose)
			cleanupFallback?.()
		}
	}, [dialogRef, onClose])
}

