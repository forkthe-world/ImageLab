// Compact Non-Destructive Layer FX Inspector Summary
// ----------------------------------------------------
// Description: Quick Fill Opacity slider, master FX toggle, active style list with
// per-style eye/delete, and 'Edit FX…' launcher for the dedicated Layer Style Studio dialog.

import { Eye, EyeOff, Plus, SlidersHorizontal, Trash2 } from 'lucide-react'
import {
	FX_CATALOG,
	getFxCatalogEntry,
	getLayerFxItems,
	isLayerFxMasterEnabled,
	type FxKind
} from '../../../lib/layerFx/fxSchema'
import type { Layer } from '../../../lib/types'
import { useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'
import { useTr } from '../../../lib/i18n'

export function LayerFxControls({ layer }: { layer: Layer }) {
	const tr = useTr()
	const openLayerStyleDialog = useStudioStore((s) => s.openLayerStyleDialog)
	const updateLayerEffects = useStudioStore((s) => s.updateLayerEffects)
	const addLayerFxItem = useStudioStore((s) => s.addLayerFxItem)
	const updateLayerFxItem = useStudioStore((s) => s.updateLayerFxItem)
	const removeLayerFxItem = useStudioStore((s) => s.removeLayerFxItem)
	const setLayerFxEnabled = useStudioStore((s) => s.setLayerFxEnabled)
	const setLayerFillOpacity = useStudioStore((s) => s.setLayerFillOpacity)
	const commitHistory = useStudioStore((s) => s.commitHistory)

	const masterOn = isLayerFxMasterEnabled(layer.effects)
	const items = getLayerFxItems(layer.effects)
	const fillOpacity = layer.fillOpacity ?? 1
	const blurRadius = layer.effects?.blurRadius ?? 0

	return (
		<div className="space-y-2 text-[11px]">
			<div className="flex items-center justify-between gap-1.5">
				<button
					type="button"
					onClick={() => openLayerStyleDialog(layer.id)}
					className="ds-btn ds-btn-secondary h-6 flex-1 justify-center gap-1.5 px-2 text-[10.5px]"
				>
					<SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
					<span>{tr('Edit FX…')}</span>
				</button>
				<button
					type="button"
					aria-pressed={masterOn}
					title={masterOn ? tr('Hide all Layer FX') : tr('Show all Layer FX')}
					onClick={() => setLayerFxEnabled(layer.id, !masterOn)}
					className={`hover:bg-hover flex h-6 w-6 shrink-0 items-center justify-center rounded border ${
						masterOn
							? 'border-border-subtle text-accent bg-surface'
							: 'border-border-subtle text-ink-faint bg-well'
					}`}
				>
					{masterOn ? (
						<Eye className="h-3 w-3" aria-hidden="true" />
					) : (
						<EyeOff className="h-3 w-3" aria-hidden="true" />
					)}
				</button>
			</div>

			<StudioSlider
				label="Fill"
				value={fillOpacity}
				defaultValue={1}
				min={0}
				max={1}
				step={0.01}
				displayScale={100}
				decimals={0}
				unit="%"
				onChange={(v) => setLayerFillOpacity(layer.id, v, false)}
				onCommit={() => commitHistory('Fill Opacity', 'layer')}
			/>

			<StudioSlider
				label="Blur"
				value={blurRadius}
				defaultValue={0}
				min={0}
				max={64}
				step={0.5}
				decimals={1}
				unit="px"
				onChange={(v) => updateLayerEffects(layer.id, { blurRadius: v }, false)}
				onCommit={() => commitHistory('Gaussian Blur', 'layer')}
			/>

			{/* Active FX Items */}
			{items.length > 0 && (
				<div className="border-border-subtle space-y-1 border-t pt-1.5">
					{items.map((item) => {
						const entry = getFxCatalogEntry(item.kind)
						return (
							<div
								key={item.id}
								className={`border-border-subtle bg-surface/70 hover:bg-hover flex h-6 items-center gap-1.5 rounded border px-1.5 ${
									!item.enabled || !masterOn ? 'opacity-55' : ''
								}`}
							>
								<button
									type="button"
									aria-pressed={item.enabled}
									onClick={() =>
										updateLayerFxItem(layer.id, item.id, { enabled: !item.enabled }, true)
									}
									className={item.enabled ? 'text-accent' : 'text-ink-faint'}
								>
									{item.enabled ? (
										<Eye className="h-3 w-3" aria-hidden="true" />
									) : (
										<EyeOff className="h-3 w-3" aria-hidden="true" />
									)}
								</button>
								<button
									type="button"
									onClick={() => openLayerStyleDialog(layer.id, item.id)}
									className="min-w-0 flex-1 truncate text-left text-[10.5px] font-medium"
								>
									{tr(entry.label)}
								</button>
								<button
									type="button"
									aria-label={`Remove ${entry.label}`}
									onClick={() => removeLayerFxItem(layer.id, item.id)}
									className="text-ink-muted hover:text-danger rounded p-0.5"
								>
									<Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
								</button>
							</div>
						)
					})}
				</div>
			)}

			{/* Quick Add Picker */}
			<label className="border-border-subtle flex items-center gap-1.5 border-t pt-1.5">
				<Plus className="text-ink-muted h-3 w-3 shrink-0" aria-hidden="true" />
				<select
					aria-label={tr('Add Layer Style')}
					value=""
					onChange={(e) => {
						const kind = e.target.value as FxKind
						if (!kind) return
						const newId = addLayerFxItem(layer.id, kind)
						if (newId) openLayerStyleDialog(layer.id, newId)
					}}
					className="ds-select h-6 min-w-0 flex-1 text-[10.5px]"
				>
					<option value="">{tr('Add Layer Style…')}</option>
					<optgroup label={tr('Photoshop Core')}>
						{FX_CATALOG.filter((e) => !e.modern).map((entry) => (
							<option key={entry.kind} value={entry.kind}>
								{tr(entry.label)}
							</option>
						))}
					</optgroup>
					<optgroup label={tr('Modern & 3D')}>
						{FX_CATALOG.filter((e) => e.modern).map((entry) => (
							<option key={entry.kind} value={entry.kind}>
								{tr(entry.label)}
							</option>
						))}
					</optgroup>
				</select>
			</label>
		</div>
	)
}
