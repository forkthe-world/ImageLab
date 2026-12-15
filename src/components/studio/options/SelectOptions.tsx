// Select / Move Tool Options
// --------------------------
// Description: Alignment, distribution, flip, center, and live transform readout for Select (V).

import {
	AlignCenterHorizontal,
	AlignCenterVertical,
	AlignEndHorizontal,
	AlignEndVertical,
	AlignHorizontalSpaceAround,
	AlignStartHorizontal,
	AlignStartVertical,
	AlignVerticalSpaceAround,
	Magnet
} from 'lucide-react'
import { useT } from '../../../lib/i18n'
import { normalizeSelectedIds } from '../../../lib/layerSelection'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { LayerActionIcon } from '../StudioIcons'

export function SelectOptions() {
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)
	const snapEnabled = useStudioStore((s) => s.snapEnabled)
	const setSnapEnabled = useStudioStore((s) => s.setSnapEnabled)
	const alignSelectedLayers = useStudioStore((s) => s.alignSelectedLayers)
	const distributeSelectedLayers = useStudioStore((s) => s.distributeSelectedLayers)
	const centerLayers = useStudioStore((s) => s.centerLayers)
	const flipLayers = useStudioStore((s) => s.flipLayers)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)

	return (
		<div className="flex items-center gap-1.5">
			{selectedIds.length > 0 && (
				<>
					<div className="ds-segmented">
						<button
							type="button"
							className="ds-chrome-toggle"
							title={t('alignLeft')}
							aria-label={t('alignLeft')}
							onClick={() => alignSelectedLayers('left')}
						>
							<AlignStartVertical className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							className="ds-chrome-toggle"
							title={t('alignCenterH')}
							aria-label={t('alignCenterH')}
							onClick={() => alignSelectedLayers('center-h')}
						>
							<AlignCenterVertical className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							className="ds-chrome-toggle"
							title={t('alignRight')}
							aria-label={t('alignRight')}
							onClick={() => alignSelectedLayers('right')}
						>
							<AlignEndVertical className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							className="ds-chrome-toggle"
							title={t('alignTop')}
							aria-label={t('alignTop')}
							onClick={() => alignSelectedLayers('top')}
						>
							<AlignStartHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							className="ds-chrome-toggle"
							title={t('alignCenterV')}
							aria-label={t('alignCenterV')}
							onClick={() => alignSelectedLayers('center-v')}
						>
							<AlignCenterHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							className="ds-chrome-toggle"
							title={t('alignBottom')}
							aria-label={t('alignBottom')}
							onClick={() => alignSelectedLayers('bottom')}
						>
							<AlignEndHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							disabled={selectedIds.length < 3}
							className="ds-chrome-toggle disabled:opacity-35"
							title={t('distributeH')}
							aria-label={t('distributeH')}
							onClick={() => distributeSelectedLayers('h')}
						>
							<AlignHorizontalSpaceAround className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
						<button
							type="button"
							disabled={selectedIds.length < 3}
							className="ds-chrome-toggle disabled:opacity-35"
							title={t('distributeV')}
							aria-label={t('distributeV')}
							onClick={() => distributeSelectedLayers('v')}
						>
							<AlignVerticalSpaceAround className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					</div>
					<button
						type="button"
						onClick={() => flipLayers(selectedIds, 'h')}
						title={t('flipH')}
						aria-label={t('flipH')}
						className="hover:bg-hover border-border-subtle flex h-[22px] items-center justify-center rounded border px-1.5"
					>
						<LayerActionIcon name="flip-h" className="h-3.5 w-3.5" />
					</button>
					<button
						type="button"
						onClick={() => flipLayers(selectedIds, 'v')}
						title={t('flipV')}
						aria-label={t('flipV')}
						className="hover:bg-hover border-border-subtle flex h-[22px] items-center justify-center rounded border px-1.5"
					>
						<LayerActionIcon name="flip-v" className="h-3.5 w-3.5" />
					</button>
					<button
						type="button"
						onClick={() => centerLayers(selectedIds)}
						className="hover:bg-hover border-border-subtle flex h-[22px] items-center gap-1 rounded border px-1.5 text-[11px] whitespace-nowrap"
					>
						<LayerActionIcon name="center" className="h-3.5 w-3.5" />
						<span>Center</span>
					</button>
				</>
			)}
			<button
				type="button"
				aria-pressed={snapEnabled}
				onClick={() => setSnapEnabled(!snapEnabled)}
				title="Smart Guides & Magnetic Snapping (hold Alt while dragging to bypass)"
				className={`flex h-[22px] items-center gap-1 rounded border px-1.5 text-[11px] whitespace-nowrap ${
					snapEnabled
						? 'bg-accent-soft border-accent/60 text-accent-ink font-medium'
						: 'border-border-subtle hover:bg-hover text-ink-muted'
				}`}
			>
				<Magnet className="h-3 w-3" aria-hidden="true" />
				<span>Snap</span>
			</button>
			{selectedLayer && selectedIds.length === 1 && (
				<span className="text-ink-muted font-mono-num hidden text-[10px] whitespace-nowrap lg:inline">
					X:{Math.round(selectedLayer.x)} Y:{Math.round(selectedLayer.y)} ·{' '}
					{Math.round(selectedLayer.width * Math.abs(selectedLayer.scaleX))}×
					{Math.round(selectedLayer.height * Math.abs(selectedLayer.scaleY))} ·{' '}
					{Math.round(selectedLayer.rotation)}°
				</span>
			)}
		</div>
	)
}
