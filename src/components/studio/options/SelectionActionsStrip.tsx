// Persistent Selection Actions Strip
// ----------------------------------
// Description: Compact actions rendered in ToolOptionsBar whenever a canvas selection is active.

import { Sparkles, X } from 'lucide-react'
import { useT, useTr } from '../../../lib/i18n'
import { estimateRequestCost, formatUsd } from '../../../lib/pricing'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { getActiveCompositor } from '../Viewport'

export function SelectionActionsStrip() {
	const tr = useTr()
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
	const cutSelectionToLayer = useStudioStore((s) => s.cutSelectionToLayer)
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
				<span className="text-accent text-[10px] font-semibold uppercase">{tr('Sel')}</span>
			)}
			<span className="text-ink-muted font-mono-num text-[10px] whitespace-nowrap">
				{activeSelection.width}×{activeSelection.height}
			</span>
			<button
				type="button"
				aria-pressed={selectionOverlayTint}
				onClick={() => setSelectionOverlayTint(!selectionOverlayTint)}
				title={tr('Toggle translucent copper edge preview on canvas')}
				className={`h-6 rounded border px-1.5 text-[10.5px] whitespace-nowrap ${
					selectionOverlayTint
						? 'bg-accent-soft text-accent border-transparent font-medium'
						: 'border-border-subtle hover:bg-hover'
				}`}
			>
				{tr('Tint')}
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
				{tr('Inv')}
			</button>
			<button
				type="button"
				onClick={() => void fillSelectedRegion()}
				title={
					isEditingMask
						? tr('Fill mask selection with mask ink (Alt+Del)')
						: tr('Fill selection with brush color (Alt+Del)')
				}
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				{isEditingMask ? tr('Fill Mask') : tr('Fill')}
			</button>
			<button
				type="button"
				onClick={() => void clearSelectedRegion()}
				title={
					isEditingMask
						? tr('Hide selected region in mask (Del)')
						: tr('Clear pixels inside selection (Del)')
				}
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				{isEditingMask ? tr('Hide Mask') : tr('Clear')}
			</button>
			<button
				type="button"
				onClick={() => void duplicateSelectionToLayer()}
				title={tr('Copy selection to new paintable layer (Ctrl+J)')}
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				{tr('To Layer')}
			</button>
			<button
				type="button"
				onClick={() => void cutSelectionToLayer()}
				title={tr('Cut selection to new paintable layer (Ctrl+Shift+J)')}
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				{tr('Cut Layer')}
			</button>
			<button
				type="button"
				onClick={() => void applySelectionToMask('opacity')}
				title={tr('Convert selection to layer mask')}
				className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[11px] whitespace-nowrap"
			>
				{tr('To Mask')}
			</button>
			<button
				type="button"
				disabled={Boolean(busyJob)}
				onClick={() => void runMagicObjectRemoval(getActiveCompositor())}
				title={`AI Magic Remove selected object with NB3 (~${formatUsd(magicRemoveCost)} · byte-preserves surroundings)`}
				className="bg-accent-soft text-accent hover:bg-accent/20 flex h-6 items-center gap-1 rounded border border-transparent px-2 text-[11px] font-medium whitespace-nowrap disabled:opacity-45"
			>
				<Sparkles className="h-3 w-3" aria-hidden="true" />
				<span>{tr('Magic Remove')}</span>
			</button>
			<button
				type="button"
				onClick={() => setActiveSelection(null)}
				title={tr('Deselect (Ctrl+D / Esc)')}
				aria-label={tr('Deselect')}
				className="hover:bg-hover text-ink-muted rounded p-1"
			>
				<X className="h-3 w-3" aria-hidden="true" />
			</button>
		</div>
	)
}
