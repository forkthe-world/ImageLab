// Parametric History Coalescing
// -----------------------------
// Description: Collapses consecutive cumulative edits on the same target (e.g., dragging, nudging,
// typing text, tweaking relighting/color sliders) into a single undoable history tile.

import type { HistoryOp, HistoryOpKind } from './types'

const STRUCTURAL_LABEL_RE = /^(Add|Duplicate|Delete|Remove|Flatten|Clear|Invert|Copy|Preset)\b/i

export function computeHistoryCoalesceKey(
	kind: HistoryOpKind,
	label: string,
	selectedLayerId: string | null,
	costUsd?: number
): string | undefined {
	if (typeof costUsd === 'number' && costUsd > 0) return undefined
	if (kind === 'create' || kind === 'import' || kind.startsWith('ai-')) return undefined

	if (kind === 'text' && label === 'Add Text Layer') {
		return `text:${selectedLayerId ?? 'doc'}`
	}
	if (STRUCTURAL_LABEL_RE.test(label)) return undefined

	switch (kind) {
		case 'text':
			return `text:${selectedLayerId ?? 'doc'}`
		case 'relight':
			return 'relight:scene'
		case 'mask':
			return `mask:${selectedLayerId ?? 'doc'}`
		case 'layer':
			return `layer-edit:${selectedLayerId ?? 'doc'}`
		default:
			return undefined
	}
}

export function pushCoalescedHistory(
	history: HistoryOp[],
	historyIndex: number,
	nextOp: HistoryOp,
	maxHistory: number
): { history: HistoryOp[]; historyIndex: number } {
	const trimmed = history.slice(0, historyIndex + 1)
	const prev = trimmed[trimmed.length - 1]

	const canCoalesce =
		trimmed.length > 1 &&
		Boolean(prev?.coalesceKey && nextOp.coalesceKey && prev.coalesceKey === nextOp.coalesceKey) &&
		!(typeof prev?.costUsd === 'number' && prev.costUsd > 0) &&
		!(typeof nextOp.costUsd === 'number' && nextOp.costUsd > 0) &&
		!nextOp.label.startsWith('Add ')

	if (canCoalesce && prev) {
		const mergedLabel =
			prev.label === 'Add Text Layer' && nextOp.label === 'Edit Text' ? prev.label : nextOp.label
		const merged: HistoryOp = {
			...nextOp,
			id: prev.id,
			label: mergedLabel,
			mergeCount: (prev.mergeCount ?? 1) + 1
		}
		const nextHistory = [...trimmed.slice(0, -1), merged]
		return {
			history: nextHistory,
			historyIndex: nextHistory.length - 1
		}
	}

	const nextHistory = [...trimmed, nextOp].slice(-maxHistory)
	return {
		history: nextHistory,
		historyIndex: nextHistory.length - 1
	}
}

