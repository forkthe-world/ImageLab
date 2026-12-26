// Persistent Selection Actions Strip
// ----------------------------------
// Description: Compact actions rendered in ToolOptionsBar whenever a canvas selection is active.

import { Sparkles, X } from 'lucide-react'
import { useT } from '../../../lib/i18n'
import { estimateRequestCost, formatUsd } from '../../../lib/pricing'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { getActiveCompositor } from '../Viewport'

export function SelectionActionsStrip() {
	const t = useT()
	const activeTool = useStudioStore((s) => s.activeTool)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const activeSelection = useStudioStore((s) => s.activeSelection)
	const selectionOverlayTint = useStudioStore((s) => s.selectionOverlayTint)
	const layerEditTarget = useStudioStore((s) => s.layerEditTarget)
	const settings = useStudioStore((s) => s.settings)
	const busyJob = useStudioStore((s) => s.busyJob)

	const setSelectionOverlayTint = useStudioStore((s) => s.setSelectionOverlayTint)
	const refineActiveSelectionEdges = useStudioStore((s) => s.refineActiveSelectionEdges)
	const expandContractActiveSelection = useStudioStore((s) => s.expandContractActiveSelection)
	const invertActiveSelection = useStudioStore((s) => s.invertActiveSelection)
	const fillSelectedRegion = useStudioStore((s) => s.fillSelectedRegion)
	const clearSelectedRegion = useStudioStore((s) => s.clearSelectedRegion)
	const duplicateSelectionToLayer = useStudioStore((s) => s.duplicateSelectionToLayer)
	const applySelectionToMask = useStudioStore((s) => s.applySelectionToMask)
	const setActiveSelection = useStudioStore((s) => s.setActiveSelection)
	const runMagicObjectRemoval = useStudioStore((s) => s.runMagicObjectRemoval)

	if (!activeSelection) return null

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const isEditingMask = Boolean(layerEditTarget === 'mask' && selectedLayer?.maskDataUrl)
	const magicRemoveCost = estimateRequestCost({
		resolution: settings.defaultResolution,
		layerCount: 1,
		effort: settings.defaultEffort,
		webSearch: false,
		promptChars: 340
	})

	return (
		<div className="border-border-subtle flex shrink-0 items-center gap-1.5 border-l pl-2">
			{activeTool !== 'marquee' && activeTool !== 'lasso' && activeTool !== 'smart-select' && (
				<span className="text-accent text-[10px] font-semibold uppercase">Sel</span>
			)}
			<span className="text-ink-muted font-mono-num text-[10px] whitespace-nowrap">
				{activeSelection.width}×{activeSelection.height}
			</span>
			<button
				type="button"
				aria-pressed={selectionOverlayTint}
				onClick={() => setSelectionOverlayTint(!selectionOverlayTint)}
				title="Toggle translucent copper edge preview on canvas"
				className={`h-6 rounded border px-1.5 text-[10.5px] whitespace-nowrap ${
					selectionOverlayTint
						? 'bg-accent-soft border-transparent text-accent font-medium'
						: 'border-border-subtle hover:bg-hover'
				}`}
			>
				Tint
			</button>
			<button
				type="button"
				onClick={() => void refineActiveSelectionEdges(getActiveCompositor())}
				title={`${t('refineEdges')} (Guided Filter hair/edge matte)`}
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				{t('refineEdges')}
			</button>
			<div className="ds-segmented">
				<button
					type="button"
					onClick={() => void expandContractActiveSelection(-2)}
					title={t('contractSelection')}
					className="ds-segmented-btn h-5 px-1.5 font-mono text-[10px]"
				>
					-2
				</button>
				<button
					type="button"
					onClick={() => void expandContractActiveSelection(2)}
					title={t('expandSelection')}
					className="ds-segmented-btn h-5 px-1.5 font-mono text-[10px]"
				>
					+2
				</button>
			</div>
			<button
				type="button"
				onClick={() => void invertActiveSelection()}
				title={`${t('invertSelection')} (Ctrl+Shift+I)`}
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				Inv
			</button>
			<button
				type="button"
				onClick={() => void fillSelectedRegion()}
				title={
					isEditingMask
						? 'Fill mask selection with mask ink (Alt+Del)'
						: 'Fill selection with brush color (Alt+Del)'
				}
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				{isEditingMask ? 'Fill Mask' : 'Fill'}
			</button>
			<button
				type="button"
				onClick={() => void clearSelectedRegion()}
				title={
					isEditingMask
						? 'Hide selected region in mask (Del)'
						: 'Clear pixels inside selection (Del)'
				}
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				{isEditingMask ? 'Hide Mask' : 'Clear'}
			</button>
			<button
				type="button"
				onClick={() => void duplicateSelectionToLayer()}
				title="Copy selection to new layer (Ctrl+J)"
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				To Layer
			</button>
			<button
				type="button"
				onClick={() => void applySelectionToMask('opacity')}
				title="Convert selection to layer mask"
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				To Mask
			</button>
			<button
				type="button"
				disabled={Boolean(busyJob)}
				onClick={() => void runMagicObjectRemoval(getActiveCompositor())}
				title={`AI Magic Remove selected object with NB3 (~${formatUsd(magicRemoveCost)} · byte-preserves surroundings)`}
				className="bg-accent-soft border-transparent text-accent hover:bg-accent/20 flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-medium whitespace-nowrap disabled:opacity-45"
			>
				<Sparkles className="h-3 w-3" aria-hidden="true" />
				<span>Magic Remove</span>
			</button>
			<button
				type="button"
				onClick={() => setActiveSelection(null)}
				title="Deselect (Ctrl+D / Esc)"
				aria-label="Deselect"
				className="hover:bg-hover text-ink-muted rounded p-1"
			>
				<X className="h-3 w-3" aria-hidden="true" />
			</button>
		</div>
	)
}
