// Contextual Right Inspector Panel
// --------------------------------
// Description: Four-tab studio inspector shell delegating to AiStudioTab, LayerInspectorTab,
// RelightInspectorTab, and RefsBrandTab.

import { useT } from '../../lib/i18n'
import { getActiveDocument, useStudioStore, type InspectorTab } from '../../store/studioStore'
import { AiStudioTab } from './inspector/AiStudioTab'
import { LayerInspectorTab } from './inspector/LayerInspectorTab'
import { RefsBrandTab } from './inspector/RefsBrandTab'
import { RelightInspectorTab } from './inspector/RelightInspectorTab'

export function InspectorPanel() {
	const t = useT()
	const rightPanelOpen = useStudioStore((s) => s.rightPanelOpen)
	const inspectorTab = useStudioStore((s) => s.inspectorTab)
	const refCount = useStudioStore((s) => getActiveDocument(s).references.length)
	const lastError = useStudioStore((s) => s.lastError)
	const setInspectorTab = useStudioStore((s) => s.setInspectorTab)
	const clearError = useStudioStore((s) => s.clearError)

	if (!rightPanelOpen) return null

	const tabs: Array<{ id: InspectorTab; label: string }> = [
		{ id: 'ai', label: t('tabAi') },
		{ id: 'layer', label: t('tabLayer') },
		{ id: 'relight', label: t('tabRelight') },
		{ id: 'refs', label: `${t('tabRefs')} (${refCount}/14)` }
	]

	return (
		<aside
			aria-label="Studio Inspector"
			className="floating-panel flex w-[308px] shrink-0 flex-col overflow-hidden text-xs select-none"
		>
			<div className="border-border-subtle bg-toolbar border-b p-1 text-[11px]">
				<div className="ds-segmented grid w-full grid-cols-4">
					{tabs.map((tb) => (
						<button
							key={tb.id}
							type="button"
							aria-selected={inspectorTab === tb.id}
							onClick={() => setInspectorTab(tb.id)}
							className="ds-segmented-btn truncate px-1 text-center"
						>
							{tb.label}
						</button>
					))}
				</div>
			</div>

			<div className="flex-1 space-y-3 overflow-y-auto p-3">
				{lastError && (
					<div className="border-danger/50 bg-danger/10 text-danger flex items-start justify-between gap-2 rounded border p-2 text-[11px]">
						<span>{lastError}</span>
						<button type="button" onClick={clearError} className="underline">
							×
						</button>
					</div>
				)}

				{inspectorTab === 'ai' && <AiStudioTab />}
				{inspectorTab === 'layer' && <LayerInspectorTab />}
				{inspectorTab === 'relight' && <RelightInspectorTab />}
				{inspectorTab === 'refs' && <RefsBrandTab />}
			</div>
		</aside>
	)
}
