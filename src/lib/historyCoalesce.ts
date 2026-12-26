// Parametric History Coalescing
// -----------------------------
// Description: Collapses consecutive cumulative parametric tweaks on the same target and property
// family (e.g., slider scrubs, arrow-key nudging, text typing, relighting sliders) into a single
// undoable tile, while keeping every discrete artistic gesture (brush strokes, mask strokes, fills,
// moves, resizes, rotates, and structural ops) strictly 1:1 undoable per step.

import type { HistoryOp, HistoryOpKind } from './types'

const STRUCTURAL_LABEL_RE =
	/^(Add|Duplicate|Delete|Remove|Flatten|Clear|Invert|Copy|Preset|Reset|Crop|Rasterize|Reorder|Center|Fit|Flip|Merge|Group|Ungroup|Stamp|Offset|Pick)\b/i

/**
 * Layer edits that represent cumulative slider scrubs or repeated keyboard nudges.
 * Discrete pixel/transform gestures (Paint Stroke, Paint Bucket Fill, Gradient Fill,
 * Move Layer, Resize Layer, Rotate Layer, Blend, Visibility) are intentionally excluded
 * so Ctrl+Z always steps back exactly one stroke or action.
 */
const COALESCING_LAYER_FAMILIES: ReadonlyArray<[RegExp, string]> = [
	[/^Nudge Layer$/i, 'nudge'],
	[/^(Layer Opacity|Opacity)$/i, 'opacity'],
	[/^Fill Opacity$/i, 'fill-opacity'],
	[/^Blending Options$/i, 'blend-options'],
	[/^Global Light$/i, 'global-light'],
	[/^Color Adjust$/i, 'color-adjust'],
	[/^Darkroom HDR$/i, 'darkroom'],
	[/^Color Wheels$/i, 'wheels'],
	[/^Gaussian Blur$/i, 'blur'],
	[/^Drop Shadow$/i, 'drop-shadow'],
	[/^Outer Glow$/i, 'outer-glow'],
	[/^(Layer FX|Show Layer FX|Hide Layer FX)$/i, 'layer-fx'],
	[/^(Show Layer|Hide Layer|Toggle Visibility)$/i, 'layer-visibility'],
	[/^(Lock Layer|Unlock Layer|Toggle Lock)$/i, 'layer-lock'],
	[/^Edit Shape$/i, 'shape'],
	[/^Edit Gradient$/i, 'gradient'],
	[/^Gradient Mesh$/i, 'gradient-mesh'],
	[/^Edit Blend$/i, 'vector-blend'],
	[/^Repeat:/i, 'vector-repeat'],
	[/^Warp:/i, 'vector-warp'],
	[/^Edit Procedural Vector$/i, 'procedural'],
	[/^Edit Pattern Layer$/i, 'pattern'],
	[/^(Edit Group|Group Opacity)$/i, 'group'],
	[
		/^(Vector Appearance|Edit Vector Appearance|Edit Width Profile|Stroke Alignment)$/i,
		'vector-appearance'
	],
	[/^Align\b/i, 'align-map']
]

const COALESCING_MASK_FAMILIES: ReadonlyArray<[RegExp, string]> = [
	[/^Mask Density$/i, 'density'],
	[/^Mask Feather$/i, 'feather']
]

const COALESCING_RELIGHT_FAMILIES: ReadonlyArray<[RegExp, string]> = [
	[/^(Relight 3D|Layer Relight|Relight\b)/i, 'scene'],
	[/^De-Light Shadows$/i, 'delight'],
	[/^Print-FX Filter$/i, 'print-fx']
]

export function computeHistoryCoalesceKey(
	kind: HistoryOpKind,
	label: string,
	selectedLayerId: string | null,
	costUsd?: number
): string | undefined {
	if (typeof costUsd === 'number' && costUsd > 0) return undefined
	if (kind === 'create' || kind === 'import' || kind.startsWith('ai-')) return undefined

	if (kind === 'text' && (label === 'Add Text Layer' || label === 'Edit Text')) {
		return `text:${selectedLayerId ?? 'doc'}`
	}
	if (STRUCTURAL_LABEL_RE.test(label)) return undefined

	const target = selectedLayerId ?? 'doc'

	switch (kind) {
		case 'relight': {
			for (const [re, family] of COALESCING_RELIGHT_FAMILIES) {
				if (re.test(label)) return `relight:${family}`
			}
			return undefined
		}
		case 'mask': {
			for (const [re, family] of COALESCING_MASK_FAMILIES) {
				if (re.test(label)) return `mask-param:${family}:${target}`
			}
			return undefined
		}
		case 'layer': {
			const styleMatch = /^Layer Style:\s*(.+)$/i.exec(label)
			if (styleMatch) {
				return `layer-style:${styleMatch[1]!.trim().toLowerCase()}:${target}`
			}
			const filterMatch = /^Filter:\s*(.+)$/i.exec(label)
			if (filterMatch) {
				return `layer-filter:${filterMatch[1]!.trim().toLowerCase()}:${target}`
			}
			for (const [re, family] of COALESCING_LAYER_FAMILIES) {
				if (re.test(label)) return `layer-param:${family}:${target}`
			}
			return undefined
		}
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
