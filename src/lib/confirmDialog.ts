// Studio Confirmation Dialog Coordinator
// --------------------------------------
// Description: Promise-based modal confirmation queue replacing browser window.confirm() and
// native OS popups with an Atelier-styled native <dialog closedby="any">.

import { create } from 'zustand'

export type ConfirmActionId = 'save' | 'discard' | 'confirm' | 'cancel'

export interface ConfirmDialogRequest {
	title: string
	message: string
	items?: string[]
	confirmId?: 'discard' | 'confirm'
	confirmLabel: string
	confirmTone?: 'primary' | 'danger'
	saveLabel?: string
	cancelLabel?: string
}

interface ActiveConfirmEntry {
	id: number
	request: ConfirmDialogRequest
	resolve: (action: ConfirmActionId) => void
}

interface ConfirmDialogState {
	active: ActiveConfirmEntry | null
	openConfirm: (request: ConfirmDialogRequest) => Promise<ConfirmActionId>
	resolveConfirm: (action: ConfirmActionId) => void
}

let nextConfirmId = 1

export const useConfirmStore = create<ConfirmDialogState>((set, get) => ({
	active: null,
	openConfirm: (request) => {
		const prev = get().active
		if (prev) {
			prev.resolve('cancel')
		}
		return new Promise<ConfirmActionId>((resolve) => {
			set({
				active: {
					id: nextConfirmId++,
					request,
					resolve
				}
			})
		})
	},
	resolveConfirm: (action) => {
		const cur = get().active
		if (!cur) return
		set({ active: null })
		cur.resolve(action)
	}
}))

export function requestStudioConfirm(request: ConfirmDialogRequest): Promise<ConfirmActionId> {
	if (typeof window === 'undefined') return Promise.resolve('cancel')
	return useConfirmStore.getState().openConfirm(request)
}
