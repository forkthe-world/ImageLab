// Export Studio Preset Bar & Quick Format Pill Strip (M1)
// -------------------------------------------------------
// Description: Compact preset switcher (6 built-in craft presets + custom saved presets +
// optional `.ilb` embedded document recipe pin) paired with 1-click quick format pills
// (`PNG · WebP · JPG · PDF · SVG · PSD · More…`) replacing the buried 13-option dropdown.

import { Bookmark, BookmarkCheck, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { ExportPreset, ExportTarget } from '../../../lib/exportPresets'
import type { WebpEncodeSupport } from '../../../lib/exportUtils'
import { useTr } from '../../../lib/i18n'

const PRIMARY_FORMAT_PILLS: ReadonlyArray<{ id: ExportTarget; label: string }> = [
	{ id: 'image/png', label: 'PNG' },
	{ id: 'image/webp', label: 'WebP' },
	{ id: 'image/jpeg', label: 'JPG' },
	{ id: 'print-pdf', label: 'PDF' },
	{ id: 'svg', label: 'SVG' },
	{ id: 'psd', label: 'PSD' }
]

const SECONDARY_TARGETS: ReadonlyArray<{ id: ExportTarget; label: string; group: string }> = [
	{ id: 'png-16', label: 'PNG (16-bit)', group: 'Image' },
	{ id: 'tiff-16', label: 'TIFF (16-bit)', group: 'Image' },
	{ id: 'image/avif', label: 'AVIF', group: 'Image' },
	{ id: 'imagelab', label: 'ImageLab (.ilb)', group: 'Project' },
	{ id: 'artboards-zip', label: 'Artboards Screens (.zip)', group: 'Packs' },
	{ id: 'layers-zip', label: 'Layers + Maps (.zip)', group: 'Packs' },
	{ id: 'aov-zip', label: '3D AOV Pack (.zip)', group: 'Packs' }
]

export interface ExportPresetBarProps {
	target: ExportTarget
	multiOutputEnabled: boolean
	avifSupported: boolean
	webpSupport: WebpEncodeSupport
	presets: readonly ExportPreset[]
	activePresetId: string | null
	hasDocRecipe: boolean
	onSelectTarget: (target: ExportTarget) => void
	onApplyPreset: (preset: ExportPreset) => void
	onSaveCustomPreset: (name: string) => void
	onDeleteCustomPreset: (presetId: string) => void
	onToggleDocRecipe: () => void
}

export function ExportPresetBar({
	target,
	multiOutputEnabled,
	avifSupported,
	webpSupport,
	presets,
	activePresetId,
	hasDocRecipe,
	onSelectTarget,
	onApplyPreset,
	onSaveCustomPreset,
	onDeleteCustomPreset,
	onToggleDocRecipe
}: ExportPresetBarProps) {
	const tr = useTr()
	const [savingName, setSavingName] = useState(false)
	const [draftName, setDraftName] = useState('')

	const builtIns = presets.filter((p) => p.builtIn)
	const customs = presets.filter((p) => !p.builtIn)
	const activeCustom = customs.find((p) => p.id === activePresetId)
	const isSecondaryTarget = !multiOutputEnabled && SECONDARY_TARGETS.some((t) => t.id === target)

	const commitSave = () => {
		const clean = draftName.trim()
		if (clean) onSaveCustomPreset(clean)
		setDraftName('')
		setSavingName(false)
	}

	return (
		<div className="border-border-subtle bg-panel/45 shrink-0 space-y-2 border-b px-3.5 py-2.5 text-[11px]">
			{/* Row 1: Preset selector + Save Custom + Pin Recipe into .ilb */}
			<div className="flex items-center gap-1.5">
				{savingName ? (
					<form
						onSubmit={(e) => {
							e.preventDefault()
							commitSave()
						}}
						className="flex min-w-0 flex-1 items-center gap-1"
					>
						<input
							type="text"
							autoFocus
							value={draftName}
							onChange={(e) => setDraftName(e.target.value)}
							placeholder={tr('Preset name…')}
							aria-label={tr('Custom preset name')}
							data-export-preset-name-input
							className="bg-surface border-border-strong text-ink h-6.5 min-w-0 flex-1 rounded border px-2 text-[11px] focus:outline-none"
						/>
						<button
							type="submit"
							data-export-preset-save-confirm
							className="ds-btn ds-btn-primary h-6.5 px-2 text-[10.5px]"
						>
							{tr('Save')}
						</button>
						<button
							type="button"
							onClick={() => {
								setSavingName(false)
								setDraftName('')
							}}
							className="ds-btn ds-btn-secondary h-6.5 px-1.5 text-[10.5px]"
						>
							×
						</button>
					</form>
				) : (
					<>
						<select
							id="export-preset-select"
							name="exportPreset"
							aria-label={tr('Export Preset')}
							data-export-preset-select
							value={activePresetId ?? ''}
							onChange={(e) => {
								const picked = presets.find((p) => p.id === e.target.value)
								if (picked) onApplyPreset(picked)
							}}
							className="ds-select h-6.5 min-w-0 flex-1 px-2 text-[11px] font-medium"
						>
							<option value="">{tr('Custom settings…')}</option>
							<optgroup label={tr('Craft Presets')}>
								{builtIns.map((p) => (
									<option key={p.id} value={p.id}>
										{tr(p.name)}
									</option>
								))}
							</optgroup>
							{customs.length > 0 && (
								<optgroup label={tr('Saved Presets')}>
									{customs.map((p) => (
										<option key={p.id} value={p.id}>
											{p.name}
										</option>
									))}
								</optgroup>
							)}
						</select>

						<button
							type="button"
							onClick={() => setSavingName(true)}
							data-export-preset-add
							title={tr('Save current settings as custom preset')}
							className="border-border-subtle bg-surface hover:bg-hover text-ink-muted hover:text-ink flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded border"
						>
							<Plus className="h-3.5 w-3.5" aria-hidden="true" />
						</button>

						{activeCustom && (
							<button
								type="button"
								onClick={() => onDeleteCustomPreset(activeCustom.id)}
								data-export-preset-delete
								title={`Delete preset "${activeCustom.name}"`}
								className="border-border-subtle bg-surface hover:bg-hover text-danger flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded border"
							>
								<Trash2 className="h-3 w-3" aria-hidden="true" />
							</button>
						)}

						<button
							type="button"
							aria-pressed={hasDocRecipe}
							onClick={onToggleDocRecipe}
							data-export-doc-recipe
							title={
								hasDocRecipe
									? tr('Export recipe pinned in this .ilb document (click to clear)')
									: tr('Pin current export recipe inside this .ilb document')
							}
							className={`flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded border transition-colors ${
								hasDocRecipe
									? 'bg-accent-soft text-accent-ink border-border-strong'
									: 'border-border-subtle bg-surface text-ink-muted hover:bg-hover hover:text-ink'
							}`}
						>
							{hasDocRecipe ? (
								<BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
							) : (
								<Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
							)}
						</button>
					</>
				)}
			</div>

			{/* Row 2: 1-Click Quick Format Pills + Secondary Formats Picker */}
			<div className="flex items-center gap-1.5">
				<div role="group" aria-label={tr('Primary export formats')} className="ds-segmented flex-1">
					{PRIMARY_FORMAT_PILLS.map((pill) => {
						const webpDisabled = pill.id === 'image/webp' && webpSupport === 'none'
						return (
							<button
								key={pill.id}
								type="button"
								disabled={webpDisabled}
								title={
									webpDisabled
										? tr('WebP encoding is not supported by this browser engine')
										: pill.id === 'image/webp' && webpSupport === 'native-lossless'
											? tr('Lossless WebP (Native Rust encoder)')
											: undefined
								}
								aria-pressed={!multiOutputEnabled && target === pill.id}
								data-export-format-pill={pill.id}
								onClick={() => onSelectTarget(pill.id)}
								className="ds-segmented-btn flex-1 px-1 text-[10.5px] font-medium disabled:opacity-40"
							>
								{pill.label}
							</button>
						)
					})}
				</div>

				<select
					id="export-more-format-select"
					name="exportMoreFormat"
					aria-label={tr('More export formats')}
					data-export-more-format
					value={isSecondaryTarget ? target : ''}
					onChange={(e) => {
						if (e.target.value) onSelectTarget(e.target.value as ExportTarget)
					}}
					className={`ds-select h-6.5 w-[92px] shrink-0 px-1.5 text-[10.5px] ${
						isSecondaryTarget ? 'text-accent-ink font-semibold' : 'text-ink-muted'
					}`}
				>
					<option value="">{tr('More…')}</option>
					{SECONDARY_TARGETS.map((item) => (
						<option
							key={item.id}
							value={item.id}
							disabled={item.id === 'image/avif' && !avifSupported}
						>
							{item.id === 'image/avif' && !avifSupported ? tr('AVIF (N/A)') : tr(item.label)}
						</option>
					))}
				</select>
			</div>
		</div>
	)
}
