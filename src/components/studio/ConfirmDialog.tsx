// Atelier Native Confirmation <dialog>
// ------------------------------------
// Description: Unified Light/Dark confirmation modal replacing browser window.confirm() and
// OS quit dialogs using native <dialog closedby="any"> + <form method="dialog">.

import { AlertTriangle, X } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'
import { useConfirmStore, type ConfirmActionId } from '../../lib/confirmDialog'
import { useT } from '../../lib/i18n'

const MAX_LISTED_ITEMS = 4

function parseConfirmReturnValue(raw: string): ConfirmActionId {
	if (raw === 'save' || raw === 'discard' || raw === 'confirm' || raw === 'cancel') {
		return raw
	}
	return 'cancel'
}

export function ConfirmDialog() {
	const t = useT()
	const active = useConfirmStore((s) => s.active)
	const resolveConfirm = useConfirmStore((s) => s.resolveConfirm)

	const dialogRef = useRef<HTMLDialogElement>(null)
	const titleId = useId()
	const descId = useId()

	const open = Boolean(active)

	useEffect(() => {
		const el = dialogRef.current
		if (!el) return
		if (open) {
			el.returnValue = ''
			if (!el.open) el.showModal()
			el.focus({ preventScroll: true })
		} else if (el.open) {
			el.close()
		}
	}, [open, active?.id])

	useEffect(() => {
		const el = dialogRef.current
		if (!el) return

		const handleClose = () => {
			const action = parseConfirmReturnValue(el.returnValue)
			el.returnValue = ''
			resolveConfirm(action)
		}
		el.addEventListener('close', handleClose)

		// Progressive enhancement light-dismiss fallback where <dialog closedby="any"> is unsupported
		let cleanupFallback: (() => void) | undefined
		if (!('closedBy' in HTMLDialogElement.prototype)) {
			let pressedOutside = false
			const isOutside = (e: PointerEvent) => {
				const r = el.getBoundingClientRect()
				return (
					e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
				)
			}
			const onDown = (e: PointerEvent) => {
				pressedOutside = isOutside(e)
			}
			const onUp = (e: PointerEvent) => {
				if (pressedOutside && isOutside(e) && el.open) el.close('cancel')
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
	}, [resolveConfirm])

	const req = active?.request
	const isDanger = (req?.confirmTone ?? 'danger') === 'danger'
	const confirmValue = req?.confirmId ?? (isDanger ? 'discard' : 'confirm')
	const listedItems = req?.items?.slice(0, MAX_LISTED_ITEMS) ?? []
	const extraCount = Math.max(0, (req?.items?.length ?? 0) - listedItems.length)

	return (
		<dialog
			ref={dialogRef}
			tabIndex={-1}
			closedby="any"
			aria-labelledby={titleId}
			aria-describedby={descId}
			className="w-[min(92vw,410px)] flex-col overflow-hidden outline-none open:flex"
		>
			{req && (
				<form method="dialog" className="flex flex-col">
					<div className="border-border-subtle flex items-center justify-between gap-2 border-b px-4 py-2.5">
						<div className="flex min-w-0 items-center gap-2">
							<AlertTriangle
								className={`h-3.5 w-3.5 shrink-0 ${isDanger ? 'text-danger' : 'text-accent'}`}
								aria-hidden="true"
							/>
							<h1 id={titleId} className="truncate text-[13.5px] font-semibold tracking-tight">
								{req.title}
							</h1>
						</div>
						<button
							type="submit"
							value="cancel"
							aria-label={t('close')}
							className="hover:bg-hover text-ink-muted hover:text-ink rounded p-1"
						>
							<X className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					</div>

					<div className="space-y-2.5 px-4 py-3 text-xs">
						<p id={descId} className="text-ink-muted leading-relaxed">
							{req.message}
						</p>

						{listedItems.length > 0 && (
							<ul className="bg-panel border-border-subtle space-y-1 rounded border px-2.5 py-2">
								{listedItems.map((name, idx) => (
									<li
										key={`${name}-${idx}`}
										className="text-ink flex items-center gap-2 truncate text-[11px]"
									>
										<span
											className="bg-accent inline-block h-1.5 w-1.5 shrink-0 rounded-full"
											aria-hidden="true"
										/>
										<span className="font-mono-num truncate">{name}</span>
									</li>
								))}
								{extraCount > 0 && (
									<li className="text-ink-faint pl-3.5 text-[10.5px]">+{extraCount} more</li>
								)}
							</ul>
						)}
					</div>

					<div className="border-border-subtle flex items-center justify-between gap-2 border-t px-4 py-2.5">
						{req.saveLabel ? (
							<>
								<button
									type="submit"
									value={confirmValue}
									className={`h-7 rounded border px-2.5 text-[11px] font-medium transition-colors ${
										isDanger
											? 'border-danger/35 text-danger hover:bg-danger/10 bg-transparent'
											: 'border-border-strong bg-panel hover:bg-hover text-ink'
									}`}
								>
									{req.confirmLabel}
								</button>
								<div className="flex items-center gap-1.5">
									<button
										type="submit"
										value="cancel"
										className="border-border-strong bg-panel hover:bg-hover text-ink h-7 rounded border px-3 text-[11px] font-medium transition-colors"
									>
										{req.cancelLabel ?? t('cancel')}
									</button>
									<button
										type="submit"
										value="save"
										className="ds-btn-primary h-7 rounded px-3 text-[11px] font-medium"
									>
										{req.saveLabel}
									</button>
								</div>
							</>
						) : (
							<div className="ml-auto flex items-center gap-1.5">
								<button
									type="submit"
									value="cancel"
									className="border-border-strong bg-panel hover:bg-hover text-ink h-7 rounded border px-3 text-[11px] font-medium transition-colors"
								>
									{req.cancelLabel ?? t('cancel')}
								</button>
								<button
									type="submit"
									value={confirmValue}
									className={`h-7 rounded px-3 text-[11px] font-medium ${
										isDanger ? 'bg-danger text-white hover:opacity-90' : 'ds-btn-primary'
									}`}
								>
									{req.confirmLabel}
								</button>
							</div>
						)}
					</div>
				</form>
			)}
		</dialog>
	)
}
