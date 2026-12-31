// Multi-Output Export Recipe Queue (M1)
// -------------------------------------
// Description: Compact optional Figma/Affinity-style multi-output recipe builder (`+ Add Output`)
// letting users stack multiple formats & scales (e.g. `@1x WebP + @2x PNG + SVG`) and deliver
// all outputs into a single ZIP or native local folder (Browser & Tauri v2).

import { Layers, Plus, Trash2 } from 'lucide-react'
import type { ExportOutputRow, MultiOutputRowFormat } from '../../../lib/exportPresets'
import type { ExportScale, WebpEncodeSupport } from '../../../lib/exportUtils'
import type { MultiPageDeliveryMode } from '../../../lib/multiPageExport'
import { useTr } from '../../../lib/i18n'

const ROW_FORMATS: ReadonlyArray<{ id: MultiOutputRowFormat; label: string }> = [
	{ id: 'image/png', label: 'PNG' },
	{ id: 'image/webp', label: 'WebP' },
	{ id: 'image/jpeg', label: 'JPG' },
	{ id: 'image/avif', label: 'AVIF' },
	{ id: 'svg', label: 'SVG' }
]

const ROW_SCALES: readonly ExportScale[] = [0.5, 1, 2, 3]

export interface ExportMultiOutputQueueProps {
	enabled: boolean
	rows: readonly ExportOutputRow[]
	avifSupported: boolean
	webpSupport: WebpEncodeSupport
	deliveryMode: MultiPageDeliveryMode
	canSaveToFolder: boolean
	onToggleEnabled: (enabled: boolean) => void
	onAddRow: () => void
	onUpdateRow: (id: string, patch: Partial<ExportOutputRow>) => void
	onRemoveRow: (id: string) => void
	onChangeDeliveryMode: (mode: MultiPageDeliveryMode) => void
}

export function ExportMultiOutputQueue({
	enabled,
	rows,
	avifSupported,
	webpSupport,
	deliveryMode,
	canSaveToFolder,
	onToggleEnabled,
	onAddRow,
	onUpdateRow,
	onRemoveRow,
	onChangeDeliveryMode
}: ExportMultiOutputQueueProps) {
	const tr = useTr()
	if (!enabled) {
		return (
			<button
				type="button"
				onClick={() => onToggleEnabled(true)}
				data-export-enable-multi-output
				className="border-border-subtle bg-panel/60 hover:bg-hover text-ink-muted hover:text-ink flex w-full items-center justify-between rounded border px-2.5 py-1.5 text-[11px] font-medium transition-colors"
			>
				<span className="flex items-center gap-1.5">
					<Layers className="h-3.5 w-3.5" aria-hidden="true" />
					<span>{tr('Multi-Output Pack')}</span>
				</span>
				<span className="text-accent-ink flex items-center gap-0.5 text-[10.5px]">
					<Plus className="h-3 w-3" aria-hidden="true" />
					{tr('Add Output')}
				</span>
			</button>
		)
	}

	return (
		<div
			data-export-multi-output-panel
			className="bg-panel border-border-subtle space-y-2 rounded border p-2.5 text-[11px]"
		>
			<div className="flex items-center justify-between gap-2">
				<span className="text-ink flex items-center gap-1.5 font-semibold">
					<Layers className="text-accent-ink h-3.5 w-3.5" aria-hidden="true" />
					<span>
						{tr('Multi-Output (')}
						{rows.length})
					</span>
				</span>
				<div className="flex items-center gap-1.5">
					<button
						type="button"
						onClick={onAddRow}
						data-export-add-output-row
						className="border-border-subtle bg-surface hover:bg-hover text-ink flex h-6 items-center gap-0.5 rounded border px-1.5 text-[10.5px] font-medium"
					>
						<Plus className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Add')}</span>
					</button>
					<button
						type="button"
						onClick={() => onToggleEnabled(false)}
						className="text-ink-muted hover:text-ink px-1 text-[10.5px]"
						title={tr('Return to single output')}
					>
						{tr('Single')}
					</button>
				</div>
			</div>

			<div className="space-y-1.5">
				{rows.map((row) => (
					<div
						key={row.id}
						data-export-output-row
						className="bg-surface border-border-subtle flex items-center gap-1 rounded border p-1"
					>
						<select
							aria-label={tr('Output row format')}
							value={row.format}
							onChange={(e) => {
								const fmt = e.target.value as MultiOutputRowFormat
								onUpdateRow(row.id, {
									format: fmt,
									...(fmt === 'svg' ? { scale: 1, suffix: '' } : {})
								})
							}}
							className="ds-select h-6 w-[62px] shrink-0 px-1 text-[10.5px] font-medium"
						>
							{ROW_FORMATS.map((f) => (
								<option
									key={f.id}
									value={f.id}
									disabled={
										(f.id === 'image/avif' && !avifSupported) ||
										(f.id === 'image/webp' && webpSupport === 'none')
									}
								>
									{f.id === 'image/webp' && webpSupport === 'none' ? tr('WebP (N/A)') : f.label}
								</option>
							))}
						</select>

						{row.format !== 'svg' ? (
							<select
								aria-label={tr('Output row scale')}
								value={row.scale}
								onChange={(e) => {
									const sc = Number(e.target.value) as ExportScale
									onUpdateRow(row.id, {
										scale: sc,
										suffix: sc === 1 ? '' : `@${sc}x`
									})
								}}
								className="ds-select font-mono-num h-6 w-[52px] shrink-0 px-1 text-[10.5px]"
							>
								{ROW_SCALES.map((sc) => (
									<option key={sc} value={sc}>
										{sc}×
									</option>
								))}
							</select>
						) : (
							<span className="font-mono-num text-ink-faint w-[52px] shrink-0 text-center text-[10px]">
								vec
							</span>
						)}

						{row.format === 'image/jpeg' ||
						row.format === 'image/avif' ||
						(row.format === 'image/webp' && webpSupport === 'canvas') ? (
							<input
								type="number"
								aria-label={tr('Output row quality percent')}
								min={10}
								max={100}
								value={Math.round(row.quality * 100)}
								onChange={(e) => {
									const q = Math.max(10, Math.min(100, Number(e.target.value) || 85)) / 100
									onUpdateRow(row.id, { quality: q })
								}}
								title={tr('Quality %')}
								className="bg-panel border-border-subtle font-mono-num h-6 w-10 shrink-0 [appearance:textfield] rounded border px-1 text-center text-[10.5px] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
							/>
						) : (
							<span className="font-mono-num text-ink-faint w-11 shrink-0 text-center text-[10px]">
								100%
							</span>
						)}

						<input
							type="text"
							aria-label={tr('Output row suffix')}
							value={row.suffix}
							onChange={(e) => onUpdateRow(row.id, { suffix: e.target.value })}
							placeholder={tr('suffix')}
							className="bg-panel border-border-subtle font-mono-num h-6 min-w-0 flex-1 rounded border px-1.5 text-[10.5px]"
						/>

						<button
							type="button"
							disabled={rows.length <= 1}
							onClick={() => onRemoveRow(row.id)}
							aria-label={tr('Remove output row')}
							className="hover:bg-hover text-ink-muted hover:text-danger flex h-6 w-6 shrink-0 items-center justify-center rounded disabled:opacity-30"
						>
							<Trash2 className="h-3 w-3" aria-hidden="true" />
						</button>
					</div>
				))}
			</div>

			<div className="border-border-subtle flex items-center justify-between gap-2 border-t pt-1.5">
				<span className="text-ink-muted font-medium">{tr('Deliver')}</span>
				{canSaveToFolder ? (
					<div role="group" aria-label={tr('Multi-output delivery')} className="ds-segmented">
						<button
							type="button"
							aria-pressed={deliveryMode === 'zip'}
							onClick={() => onChangeDeliveryMode('zip')}
							className="ds-segmented-btn px-2 text-[10.5px]"
						>
							ZIP
						</button>
						<button
							type="button"
							aria-pressed={deliveryMode === 'folder'}
							onClick={() => onChangeDeliveryMode('folder')}
							className="ds-segmented-btn px-2 text-[10.5px]"
						>
							{tr('Folder')}
						</button>
					</div>
				) : (
					<span className="font-mono-num text-ink-muted text-[10.5px]">{tr('ZIP Archive')}</span>
				)}
			</div>
		</div>
	)
}
