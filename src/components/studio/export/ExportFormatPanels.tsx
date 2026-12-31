// Export Studio Format & Scope Inspector Panels (M1)
// --------------------------------------------------
// Description: Progressive, non-cluttered inspector controls for Export Scope
// (`Canvas/Page · Selected Layers · Selection`), Multi-Page range/delivery, Raster
// compression/size/DPI/matte/trim, Filename Tokens, Print PDF, PSD, 16-bit, SVG, and Packs.
// Structured with tight visual rhythm so core raster controls stay visible above the fold.

import { ChevronDown, ChevronRight, Link2, Link2Off, Sparkles } from 'lucide-react'
import { useState } from 'react'
import {
	CMYK_PROFILE_LIST,
	type CmykProfileId,
	type PdfColorSpace,
	type PdfExportMode,
	type PdfImageCompression,
	type PdfTextMode,
	type PreflightReport
} from '../../../lib/editorial'
import {
	EXPORT_FILENAME_TOKENS,
	type ExportScopeKind,
	type ExportTarget
} from '../../../lib/exportPresets'
import type {
	ExportImageFormat,
	ExportResampleMode,
	ExportScale,
	WebpEncodeSupport
} from '../../../lib/exportUtils'
import type { ExportPageScope, MultiPageDeliveryMode } from '../../../lib/multiPageExport'
import { useT, useTr } from '../../../lib/i18n'
import { estimateRequestCost, formatUsd } from '../../../lib/pricing'
import type { ArtboardSpec, StudioDocument } from '../../../lib/types'
import { StudioSlider } from '../StudioSlider'

const SCALE_PRESETS: readonly ExportScale[] = [0.25, 0.5, 1, 2, 3]
const DPI_PRESETS = [72, 150, 300] as const
const MAX_SAFE_EXPORT_PIXELS = 67_108_864

export interface ExportDocStats {
	total: number
	rasterCount: number
	vectorCount: number
	textCount: number
	maskCount: number
	mapCount: number
	groupCount: number
	guideCount: number
	historyCount: number
}

export interface ExportFormatPanelsProps {
	activeDoc: StudioDocument
	docStats: ExportDocStats
	target: ExportTarget
	isRaster: boolean
	rasterFormat: ExportImageFormat
	webpSupport: WebpEncodeSupport
	multiOutputEnabled: boolean
	// Scope
	scope: ExportScopeKind
	selectedLayerCount: number
	hasSelection: boolean
	onChangeScope: (next: ExportScopeKind) => void
	// Multi-page scope
	supportsPerPageScope: boolean
	effectiveArtboards: readonly ArtboardSpec[]
	safePreviewPageIdx: number
	pageScope: ExportPageScope
	pageRangeInput: string
	resolvedPagesCount: number
	resolvedPagesError: string | null
	isMultiPageBatch: boolean
	deliveryMode: MultiPageDeliveryMode
	canSaveToFolder: boolean
	onChangePageScope: (scope: ExportPageScope) => void
	onChangePageRangeInput: (val: string) => void
	onChangeDeliveryMode: (mode: MultiPageDeliveryMode) => void
	// Raster / Size / DPI
	quality: number
	scale: ExportScale | null
	refPageW: number
	refPageH: number
	targetWidth: number
	targetHeight: number
	aspectLocked: boolean
	dpi: number
	transparentBg: boolean
	matteColor: string
	trimTransparent: boolean
	trimNotice: string | null
	resampleMode: ExportResampleMode
	hasKey: boolean
	busy: boolean
	onChangeQuality: (v: number) => void
	onSelectScale: (sc: ExportScale) => void
	onChangeCustomWidth: (v: number) => void
	onChangeCustomHeight: (v: number) => void
	onToggleAspectLocked: () => void
	onChangeDpi: (v: number) => void
	onChangeTransparentBg: (v: boolean) => void
	onChangeMatteColor: (v: string) => void
	onChangeTrimTransparent: (v: boolean) => void
	onChangeResampleMode: (v: ExportResampleMode) => void
	onAiUpscale: (tier: '2K' | '4K' | '8K') => void
	onOpenSettings: () => void
	// Filename template
	filenameTemplate: string
	activeFileNamePreview: string
	onChangeFilenameTemplate: (v: string) => void
	// Print PDF
	pdfPreflight: PreflightReport | null
	pdfMode: PdfExportMode
	pdfRange: string
	pdfColorSpace: PdfColorSpace
	pdfCmykProfile: Exclude<CmykProfileId, 'none'>
	pdfTextMode: PdfTextMode
	pdfRasterDpi: number
	pdfImageCompression: PdfImageCompression
	pdfImageQuality: number
	pdfIncludeBleed: boolean
	pdfCropMarks: boolean
	pdfBleedMarks: boolean
	pdfRegMarks: boolean
	pdfColorBars: boolean
	pdfPageInfo: boolean
	onChangePdfMode: (v: PdfExportMode) => void
	onChangePdfRange: (v: string) => void
	onChangePdfColorSpace: (v: PdfColorSpace) => void
	onChangePdfCmykProfile: (v: Exclude<CmykProfileId, 'none'>) => void
	onChangePdfTextMode: (v: PdfTextMode) => void
	onChangePdfRasterDpi: (v: number) => void
	onChangePdfImageCompression: (v: PdfImageCompression) => void
	onChangePdfImageQuality: (v: number) => void
	onChangePdfFlag: (
		flag: 'bleed' | 'crop' | 'bleedMarks' | 'reg' | 'bars' | 'info',
		v: boolean
	) => void
	// PSD
	psdComposite: boolean
	psdIncludeBackground: boolean
	psdPreserveText: boolean
	psdIncludeMasks: boolean
	psdIncludeGroups: boolean
	onChangePsdFlag: (flag: 'composite' | 'bg' | 'text' | 'masks' | 'groups', v: boolean) => void
	// Artboards screens (legacy pack still accessible under More…)
	selectedArtboardIds: readonly string[]
	screensFormat: 'image/png' | 'image/webp' | 'image/jpeg' | 'svg'
	screensScales: ReadonlyArray<1 | 2 | 3>
	onChangeSelectedArtboardIds: (ids: string[]) => void
	onChangeScreensFormat: (fmt: 'image/png' | 'image/webp' | 'image/jpeg' | 'svg') => void
	onChangeScreensScales: (scales: Array<1 | 2 | 3>) => void
}

export function ExportFormatPanels(props: ExportFormatPanelsProps) {
	const tr = useTr()
	const t = useT()
	const [namingOpen, setNamingOpen] = useState(Boolean(props.filenameTemplate.trim()))

	const showScopeBar =
		props.target !== 'imagelab' &&
		props.target !== 'print-pdf' &&
		props.target !== 'layers-zip' &&
		props.target !== 'aov-zip' &&
		props.target !== 'artboards-zip'

	const showMatteControl = props.rasterFormat === 'image/jpeg' || !props.transparentBg

	return (
		<div className="space-y-2.5 text-xs">
			{/* Export Scope Selector (Document / Selected Layers / Active Selection) */}
			{showScopeBar && (
				<div className="flex items-center justify-between gap-2 text-[11px]">
					<span className="text-ink-muted shrink-0 font-medium">{tr('Scope')}</span>
					<div role="group" aria-label={tr('Export scope')} className="ds-segmented flex-1">
						<button
							type="button"
							aria-pressed={props.scope === 'document'}
							data-export-scope="document"
							onClick={() => props.onChangeScope('document')}
							className="ds-segmented-btn flex-1 px-1.5 text-[10.5px]"
						>
							{props.effectiveArtboards.length > 1 ? tr('Page') : tr('Canvas')}
						</button>
						<button
							type="button"
							disabled={props.selectedLayerCount === 0}
							aria-pressed={props.scope === 'selected-layers'}
							data-export-scope="selected-layers"
							onClick={() => props.onChangeScope('selected-layers')}
							className="ds-segmented-btn flex-1 px-1.5 text-[10.5px] disabled:opacity-40"
						>
							{tr('Layer')}
							{props.selectedLayerCount > 1 ? `s (${props.selectedLayerCount})` : ''}
						</button>
						<button
							type="button"
							disabled={!props.hasSelection}
							aria-pressed={props.scope === 'selection'}
							data-export-scope="selection"
							onClick={() => props.onChangeScope('selection')}
							className="ds-segmented-btn flex-1 px-1.5 text-[10.5px] disabled:opacity-40"
						>
							{tr('Selection')}
						</button>
					</div>
				</div>
			)}

			{/* Unified Multi-Page Scope (Current / All / Range) & Output Delivery */}
			{props.supportsPerPageScope && props.scope === 'document' && (
				<div className="bg-panel border-border-subtle space-y-2 rounded border p-2.5 text-[11px]">
					<div className="flex items-center justify-between">
						<span className="text-ink-muted font-medium">{tr('Pages')}</span>
						<span className="font-mono-num text-ink-faint text-[10px]">
							{props.resolvedPagesCount} / {props.effectiveArtboards.length}
						</span>
					</div>
					<div role="group" aria-label={tr('Export page scope')} className="ds-segmented w-full">
						<button
							type="button"
							aria-pressed={props.pageScope === 'current'}
							onClick={() => props.onChangePageScope('current')}
							className="ds-segmented-btn flex-1 px-1.5 text-[10.5px]"
						>
							{tr('Page')} {props.safePreviewPageIdx + 1}
						</button>
						<button
							type="button"
							aria-pressed={props.pageScope === 'all'}
							onClick={() => props.onChangePageScope('all')}
							className="ds-segmented-btn flex-1 px-1.5 text-[10.5px]"
						>
							{tr('All (')}
							{props.effectiveArtboards.length})
						</button>
						<button
							type="button"
							aria-pressed={props.pageScope === 'range'}
							onClick={() => props.onChangePageScope('range')}
							className="ds-segmented-btn flex-1 px-1.5 text-[10.5px]"
						>
							{tr('Range')}
						</button>
					</div>

					{props.pageScope === 'range' && (
						<div className="space-y-1">
							<input
								id="export-multi-page-range"
								name="exportMultiPageRange"
								type="text"
								aria-label={tr('Export page range')}
								value={props.pageRangeInput}
								onChange={(e) => props.onChangePageRangeInput(e.target.value)}
								placeholder="1, 3-5, 8-"
								className="bg-surface border-border-strong font-mono-num h-6.5 w-full rounded border px-2 text-[11px]"
							/>
							{props.resolvedPagesError && (
								<p className="text-danger text-[10px]">{props.resolvedPagesError}</p>
							)}
						</div>
					)}

					{props.isMultiPageBatch && !props.multiOutputEnabled && (
						<div className="border-border-subtle flex items-center justify-between gap-2 border-t pt-1.5">
							<span className="text-ink-muted font-medium">{tr('Output')}</span>
							{props.canSaveToFolder ? (
								<div
									role="group"
									aria-label={tr('Multi-page output delivery')}
									className="ds-segmented"
								>
									<button
										type="button"
										aria-pressed={props.deliveryMode === 'zip'}
										onClick={() => props.onChangeDeliveryMode('zip')}
										className="ds-segmented-btn px-2 text-[10.5px]"
									>
										ZIP
									</button>
									<button
										type="button"
										aria-pressed={props.deliveryMode === 'folder'}
										onClick={() => props.onChangeDeliveryMode('folder')}
										className="ds-segmented-btn px-2 text-[10.5px]"
									>
										{tr('Folder')}
									</button>
								</div>
							) : (
								<span className="font-mono-num text-ink-muted text-[10.5px]">
									{tr('ZIP Archive')}
								</span>
							)}
						</div>
					)}
				</div>
			)}

			{/* Raster Options (compact so Quality, Size, DPI, Matte, Trim & Resampling fit above fold) */}
			{props.isRaster && !props.multiOutputEnabled && (
				<>
					{props.rasterFormat !== 'image/png' &&
						!(props.rasterFormat === 'image/webp' && props.webpSupport === 'native-lossless') && (
							<div className="space-y-1">
								<StudioSlider
									label={t('exportQuality')}
									ariaLabel={t('exportQuality')}
									value={props.quality}
									defaultValue={0.9}
									min={0.1}
									max={1}
									step={0.01}
									displayScale={100}
									decimals={0}
									unit="%"
									onChange={props.onChangeQuality}
									className="flex items-center gap-2 text-[11px]"
									readoutClassName="font-mono-num w-9 text-right"
								/>
							</div>
						)}
					{props.rasterFormat === 'image/webp' && props.webpSupport === 'native-lossless' && (
						<div className="bg-panel border-border-subtle flex items-center justify-between rounded border px-2.5 py-1.5 text-[11px]">
							<span className="text-ink-muted font-medium">{tr('WebP Mode')}</span>
							<span className="font-mono-num text-ink text-[10.5px] font-medium">
								{tr('Lossless (Native)')}
							</span>
						</div>
					)}

					{/* Scale, Dimensions & Inline AI Upscale */}
					<div className="bg-panel border-border-subtle space-y-2 rounded border p-2.5">
						<div className="flex items-center justify-between text-[11px]">
							<span className="text-ink-muted font-medium">{t('exportScaleAndSize')}</span>
							<span className="font-mono-num text-ink-faint text-[10px]">
								{props.refPageW}×{props.refPageH}
							</span>
						</div>

						<div role="group" aria-label={t('exportScale')} className="ds-segmented w-full">
							{SCALE_PRESETS.map((sc) => (
								<button
									key={sc}
									type="button"
									aria-pressed={props.scale === sc}
									onClick={() => props.onSelectScale(sc)}
									className="ds-segmented-btn flex-1 px-1 text-[10.5px]"
								>
									{sc}×
								</button>
							))}
						</div>

						<div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
							<div className="relative">
								<input
									id="export-width"
									name="exportWidth"
									type="number"
									aria-label={t('exportWidth')}
									min={1}
									max={16384}
									value={props.targetWidth}
									onChange={(e) => props.onChangeCustomWidth(Number(e.target.value))}
									className="bg-surface border-border-strong text-ink font-mono-num h-6.5 w-full rounded border pr-6 pl-2 text-[11px] focus:outline-none"
								/>
								<span className="text-ink-faint pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[9.5px]">
									W
								</span>
							</div>
							<button
								type="button"
								aria-pressed={props.aspectLocked}
								title={props.aspectLocked ? tr('Unlock aspect ratio') : tr('Lock aspect ratio')}
								onClick={props.onToggleAspectLocked}
								className={`flex h-6.5 w-6.5 items-center justify-center rounded border ${
									props.aspectLocked
										? 'bg-accent-soft text-accent border-transparent'
										: 'border-border-subtle bg-surface text-ink-muted hover:bg-hover'
								}`}
							>
								{props.aspectLocked ? (
									<Link2 className="h-3 w-3" aria-hidden="true" />
								) : (
									<Link2Off className="h-3 w-3" aria-hidden="true" />
								)}
							</button>
							<div className="relative">
								<input
									id="export-height"
									name="exportHeight"
									type="number"
									aria-label={t('exportHeight')}
									min={1}
									max={16384}
									value={props.targetHeight}
									onChange={(e) => props.onChangeCustomHeight(Number(e.target.value))}
									className="bg-surface border-border-strong text-ink font-mono-num h-6.5 w-full rounded border pr-6 pl-2 text-[11px] focus:outline-none"
								/>
								<span className="text-ink-faint pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[9.5px]">
									H
								</span>
							</div>
						</div>

						{props.targetWidth * props.targetHeight > MAX_SAFE_EXPORT_PIXELS && (
							<p className="text-danger text-[10px] font-medium">
								{`${((props.targetWidth * props.targetHeight) / 1_000_000).toFixed(1)} MP > 67 MP limit`}
							</p>
						)}

						<div className="border-border-subtle flex items-center justify-between gap-2 border-t pt-1.5">
							<span className="text-ink-muted flex items-center gap-1 text-[10.5px] font-medium">
								<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
								<span>{tr('AI Upscale')}</span>
							</span>
							{props.hasKey ? (
								<div className="flex items-center gap-1">
									{(['2K', '4K', '8K'] as const).map((tier) => {
										const cost = estimateRequestCost({
											resolution: tier,
											layerCount: 1,
											effort: 'minimal',
											webSearch: false
										})
										return (
											<button
												key={tier}
												type="button"
												disabled={props.busy}
												title={`Upscale artwork to ${tier} (~${formatUsd(cost)})`}
												onClick={() => props.onAiUpscale(tier)}
												className="bg-surface border-border-strong hover:bg-hover font-mono-num rounded border px-1.5 py-0.5 text-[10px] font-semibold"
											>
												{tier}
											</button>
										)
									})}
								</div>
							) : (
								<button
									type="button"
									onClick={props.onOpenSettings}
									className="text-accent text-[10.5px] underline"
								>
									{tr('API Key')}
								</button>
							)}
						</div>
					</div>

					{/* Compact DPI + Background + Trim + Resampling */}
					<div className="bg-panel border-border-subtle space-y-2 rounded border p-2.5 text-[11px]">
						<div className="flex items-center justify-between gap-2">
							<span className="text-ink-muted font-medium">DPI</span>
							<div className="flex items-center gap-1.5">
								<div role="group" aria-label={tr('DPI Presets')} className="ds-segmented">
									{DPI_PRESETS.map((preset) => (
										<button
											key={preset}
											type="button"
											aria-pressed={props.dpi === preset}
											onClick={() => props.onChangeDpi(preset)}
											className="ds-segmented-btn px-2 text-[10px]"
										>
											{preset}
										</button>
									))}
								</div>
								<input
									id="export-raster-dpi"
									name="exportRasterDpi"
									type="number"
									min={1}
									max={2400}
									aria-label={tr('Custom DPI')}
									value={props.dpi}
									onChange={(e) => {
										const val = Number(e.target.value)
										if (Number.isFinite(val) && val > 0) {
											props.onChangeDpi(Math.max(1, Math.min(2400, Math.round(val))))
										}
									}}
									className="bg-surface border-border-strong text-ink font-mono-num h-6 w-14 rounded border px-1.5 text-[10.5px] focus:outline-none"
								/>
							</div>
						</div>

						<div className="flex items-center justify-between gap-2">
							{props.rasterFormat !== 'image/jpeg' ? (
								<label
									htmlFor="export-transparent-bg"
									className="flex cursor-pointer items-center gap-1.5"
								>
									<input
										id="export-transparent-bg"
										name="exportTransparentBg"
										type="checkbox"
										checked={props.transparentBg}
										onChange={(e) => props.onChangeTransparentBg(e.target.checked)}
									/>
									<span>{t('transparentRgba')}</span>
								</label>
							) : (
								<span className="text-ink-muted">{t('exportMatte')}</span>
							)}

							{showMatteControl && (
								<label
									htmlFor="export-matte-color"
									className="flex cursor-pointer items-center gap-1.5"
								>
									<span
										className="border-border-strong relative inline-block h-4 w-5 shrink-0 overflow-hidden rounded border shadow-xs"
										style={{ backgroundColor: props.matteColor }}
									>
										<input
											id="export-matte-color"
											name="exportMatteColor"
											type="color"
											aria-label={tr('Matte Background Color')}
											value={props.matteColor}
											onChange={(e) => props.onChangeMatteColor(e.target.value)}
											className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
										/>
									</span>
									<span className="font-mono-num text-ink-muted text-[10px] uppercase">
										{props.matteColor}
									</span>
								</label>
							)}
						</div>

						<div className="flex items-center justify-between gap-2">
							<label
								htmlFor="export-trim-transparent"
								className="flex cursor-pointer items-center gap-1.5"
								title={props.trimNotice ?? tr('Crop transparent outer margins')}
							>
								<input
									id="export-trim-transparent"
									name="exportTrimTransparent"
									type="checkbox"
									checked={props.trimTransparent}
									onChange={(e) => props.onChangeTrimTransparent(e.target.checked)}
								/>
								<span>{t('exportTrimMargins')}</span>
							</label>

							<div role="group" aria-label={tr('Resampling Filter')} className="ds-segmented">
								<button
									type="button"
									aria-pressed={props.resampleMode === 'high'}
									onClick={() => props.onChangeResampleMode('high')}
									className="ds-segmented-btn px-2 text-[10px]"
								>
									{t('exportResampleSmooth')}
								</button>
								<button
									type="button"
									aria-pressed={props.resampleMode === 'pixelated'}
									onClick={() => props.onChangeResampleMode('pixelated')}
									className="ds-segmented-btn px-2 text-[10px]"
								>
									{t('exportResamplePixel')}
								</button>
							</div>
						</div>
					</div>
				</>
			)}

			{/* 16-bit PNG / TIFF Options */}
			{(props.target === 'png-16' || props.target === 'tiff-16') && !props.multiOutputEnabled && (
				<div className="bg-panel border-border-subtle flex items-center justify-between gap-2 rounded border p-2.5 text-[11px]">
					<span className="text-ink-muted font-medium">
						{props.target === 'png-16' ? tr('16-bit PNG · DPI') : tr('16-bit TIFF · DPI')}
					</span>
					<div className="flex items-center gap-1.5">
						<div role="group" aria-label={tr('16-bit DPI Presets')} className="ds-segmented">
							{DPI_PRESETS.map((preset) => (
								<button
									key={preset}
									type="button"
									aria-pressed={props.dpi === preset}
									onClick={() => props.onChangeDpi(preset)}
									className="ds-segmented-btn px-2 text-[10px]"
								>
									{preset}
								</button>
							))}
						</div>
						<input
							id="export-16bit-dpi"
							name="export16BitDpi"
							type="number"
							min={1}
							max={2400}
							aria-label={tr('Custom DPI')}
							value={props.dpi}
							onChange={(e) => {
								const val = Number(e.target.value)
								if (Number.isFinite(val) && val > 0) {
									props.onChangeDpi(Math.max(1, Math.min(2400, Math.round(val))))
								}
							}}
							className="bg-surface border-border-strong text-ink font-mono-num h-6 w-14 rounded border px-1.5 text-[10.5px]"
						/>
					</div>
				</div>
			)}

			{/* Commercial Print PDF 1.7 Options */}
			{props.target === 'print-pdf' && !props.multiOutputEnabled && (
				<div className="space-y-2.5 text-[11px]">
					{props.pdfPreflight && (
						<div
							className={`flex items-center justify-between rounded border px-2.5 py-1.5 font-medium ${
								props.pdfPreflight.errorCount > 0
									? 'border-danger/40 bg-danger/10 text-danger'
									: props.pdfPreflight.warningCount > 0
										? 'border-border-subtle bg-accent-soft text-accent-ink'
										: 'border-border-subtle bg-panel text-ink'
							}`}
						>
							<span className="flex items-center gap-1.5">
								<span
									className={`inline-block h-2 w-2 rounded-full ${
										props.pdfPreflight.errorCount > 0
											? 'bg-danger'
											: props.pdfPreflight.warningCount > 0
												? 'bg-accent'
												: 'bg-[#2f7d4d]'
									}`}
								/>
								<span>
									{props.pdfPreflight.status === 'clean'
										? tr('Preflight Clean')
										: `${props.pdfPreflight.errorCount} err · ${props.pdfPreflight.warningCount} warn`}
								</span>
							</span>
							<span className="font-mono-num text-[10px] opacity-80">
								{props.effectiveArtboards.length}P · {props.activeDoc.dpi ?? 300} DPI
							</span>
						</div>
					)}

					<div className="bg-panel border-border-subtle space-y-2 rounded border p-2.5">
						<div className="flex items-center justify-between gap-2">
							<span className="text-ink-muted font-medium">{tr('Layout')}</span>
							<div role="group" aria-label={tr('PDF page mode')} className="ds-segmented">
								{(
									[
										['pages', 'Pages'],
										['spreads', 'Spreads']
									] as const
								).map(([id, lbl]) => (
									<button
										key={id}
										type="button"
										aria-pressed={props.pdfMode === id}
										onClick={() => props.onChangePdfMode(id)}
										className="ds-segmented-btn px-2.5 text-[10.5px]"
									>
										{lbl}
									</button>
								))}
							</div>
						</div>

						<label htmlFor="export-pdf-range" className="flex items-center justify-between gap-2">
							<span className="text-ink-muted font-medium">{tr('Pages')}</span>
							<input
								id="export-pdf-range"
								name="exportPdfRange"
								type="text"
								value={props.pdfRange}
								onChange={(e) => props.onChangePdfRange(e.target.value)}
								placeholder={tr('all or 1-4')}
								className="bg-surface border-border-strong font-mono-num h-6.5 w-32 rounded border px-2 text-[11px]"
							/>
						</label>
					</div>

					<div className="bg-panel border-border-subtle space-y-2 rounded border p-2.5">
						<div className="flex items-center justify-between gap-2">
							<span className="text-ink-muted font-medium">{tr('Color')}</span>
							<div role="group" aria-label={tr('PDF color space')} className="ds-segmented">
								{(
									[
										['cmyk', 'DeviceCMYK'],
										['srgb', 'sRGB']
									] as const
								).map(([id, lbl]) => (
									<button
										key={id}
										type="button"
										aria-pressed={props.pdfColorSpace === id}
										onClick={() => props.onChangePdfColorSpace(id)}
										className="ds-segmented-btn px-2 text-[10.5px]"
									>
										{lbl}
									</button>
								))}
							</div>
						</div>

						{props.pdfColorSpace === 'cmyk' && (
							<select
								aria-label={tr('PDF CMYK press profile')}
								value={props.pdfCmykProfile}
								onChange={(e) =>
									props.onChangePdfCmykProfile(e.target.value as Exclude<CmykProfileId, 'none'>)
								}
								className="bg-surface border-border-subtle h-6.5 w-full rounded border px-2 text-[10.5px]"
							>
								{CMYK_PROFILE_LIST.map((p) => (
									<option key={p.id} value={p.id}>
										{p.name} {tr('(TAC')} {p.recommendedTacPct}%)
									</option>
								))}
							</select>
						)}

						<div className="flex items-center justify-between gap-2">
							<span className="text-ink-muted font-medium">{tr('Text')}</span>
							<div role="group" aria-label={tr('PDF text mode')} className="ds-segmented">
								{(
									[
										['selectable', 'Selectable'],
										['outlined', 'Outlined']
									] as const
								).map(([id, lbl]) => (
									<button
										key={id}
										type="button"
										aria-pressed={props.pdfTextMode === id}
										onClick={() => props.onChangePdfTextMode(id)}
										className="ds-segmented-btn px-2 text-[10.5px]"
									>
										{lbl}
									</button>
								))}
							</div>
						</div>

						<div className="border-border-subtle flex items-center justify-between gap-2 border-t pt-2">
							<span className="text-ink-muted font-medium">{tr('Image DPI')}</span>
							<div role="group" aria-label={tr('PDF raster DPI')} className="ds-segmented">
								{(
									[
										[72, '72'],
										[150, '150'],
										[300, '300'],
										[0, 'Max']
									] as const
								).map(([val, lbl]) => (
									<button
										key={val}
										type="button"
										aria-pressed={props.pdfRasterDpi === val}
										onClick={() => props.onChangePdfRasterDpi(val)}
										className="ds-segmented-btn px-2 text-[10px]"
									>
										{lbl}
									</button>
								))}
							</div>
						</div>

						<div className="flex items-center justify-between gap-2">
							<span className="text-ink-muted font-medium">{tr('Images')}</span>
							<div role="group" aria-label={tr('PDF image compression')} className="ds-segmented">
								<button
									type="button"
									aria-pressed={props.pdfImageCompression === 'lossless'}
									onClick={() => props.onChangePdfImageCompression('lossless')}
									className="ds-segmented-btn px-2 text-[10.5px]"
								>
									{tr('Lossless')}
								</button>
								<button
									type="button"
									aria-pressed={props.pdfImageCompression === 'jpeg'}
									title={tr('Compact JPEG (/DCTDecode) image streams in sRGB PDF')}
									onClick={() => props.onChangePdfImageCompression('jpeg')}
									className="ds-segmented-btn px-2 text-[10.5px]"
								>
									JPEG
								</button>
							</div>
						</div>

						{props.pdfImageCompression === 'jpeg' && (
							<StudioSlider
								label={t('exportQuality')}
								ariaLabel="PDF JPEG image quality"
								value={props.pdfImageQuality}
								defaultValue={0.88}
								min={0.1}
								max={1}
								step={0.01}
								displayScale={100}
								decimals={0}
								unit="%"
								onChange={props.onChangePdfImageQuality}
								className="flex items-center gap-2 text-[11px]"
								readoutClassName="font-mono-num w-9 text-right"
							/>
						)}
					</div>

					<div className="bg-panel border-border-subtle grid grid-cols-2 gap-1.5 rounded border p-2.5 text-[10.5px]">
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								type="checkbox"
								checked={props.pdfIncludeBleed}
								onChange={(e) => props.onChangePdfFlag('bleed', e.target.checked)}
							/>
							<span>{tr('Include Bleed')}</span>
						</label>
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								type="checkbox"
								checked={props.pdfCropMarks}
								onChange={(e) => props.onChangePdfFlag('crop', e.target.checked)}
							/>
							<span>{tr('Crop Marks')}</span>
						</label>
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								type="checkbox"
								checked={props.pdfBleedMarks}
								onChange={(e) => props.onChangePdfFlag('bleedMarks', e.target.checked)}
							/>
							<span>{tr('Bleed Marks')}</span>
						</label>
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								type="checkbox"
								checked={props.pdfRegMarks}
								onChange={(e) => props.onChangePdfFlag('reg', e.target.checked)}
							/>
							<span>{tr('Registration')}</span>
						</label>
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								type="checkbox"
								checked={props.pdfColorBars}
								onChange={(e) => props.onChangePdfFlag('bars', e.target.checked)}
							/>
							<span>{tr('Color Bars')}</span>
						</label>
						<label className="flex cursor-pointer items-center gap-1.5">
							<input
								type="checkbox"
								checked={props.pdfPageInfo}
								onChange={(e) => props.onChangePdfFlag('info', e.target.checked)}
							/>
							<span>{tr('Page Info')}</span>
						</label>
					</div>
				</div>
			)}

			{/* Photoshop (.psd) Options */}
			{props.target === 'psd' && !props.multiOutputEnabled && (
				<div className="bg-panel border-border-subtle space-y-2 rounded border p-2.5 text-[11px]">
					<label
						htmlFor="export-psd-bg"
						className="flex cursor-pointer items-center justify-between gap-2"
					>
						<span className="flex items-center gap-2">
							<input
								id="export-psd-bg"
								type="checkbox"
								checked={
									props.psdIncludeBackground && props.activeDoc.backgroundColor !== 'transparent'
								}
								disabled={props.activeDoc.backgroundColor === 'transparent'}
								onChange={(e) => props.onChangePsdFlag('bg', e.target.checked)}
							/>
							<span
								className={props.activeDoc.backgroundColor === 'transparent' ? 'opacity-50' : ''}
							>
								{t('exportPsdBgLayer')}
							</span>
						</span>
						{props.activeDoc.backgroundColor !== 'transparent' && (
							<span
								style={{ backgroundColor: props.activeDoc.backgroundColor }}
								className="border-border-strong inline-block h-3 w-3 rounded-[2px] border"
							/>
						)}
					</label>
					<label className="flex cursor-pointer items-center gap-2">
						<input
							type="checkbox"
							checked={props.psdComposite}
							onChange={(e) => props.onChangePsdFlag('composite', e.target.checked)}
						/>
						<span>{t('exportPsdFlatPreview')}</span>
					</label>
					<label className="flex cursor-pointer items-center gap-2">
						<input
							type="checkbox"
							checked={props.psdPreserveText}
							onChange={(e) => props.onChangePsdFlag('text', e.target.checked)}
						/>
						<span>
							{t('exportPsdEditableText')} ({props.docStats.textCount})
						</span>
					</label>
					<label className="flex cursor-pointer items-center gap-2">
						<input
							type="checkbox"
							checked={props.psdIncludeMasks}
							onChange={(e) => props.onChangePsdFlag('masks', e.target.checked)}
						/>
						<span>
							{t('exportPsdOpacityMasks')} ({props.docStats.maskCount})
						</span>
					</label>
					<label className="flex cursor-pointer items-center gap-2">
						<input
							type="checkbox"
							checked={props.psdIncludeGroups}
							onChange={(e) => props.onChangePsdFlag('groups', e.target.checked)}
						/>
						<span>
							{t('exportPsdGroups')} ({props.docStats.groupCount})
						</span>
					</label>
				</div>
			)}

			{/* Compact Summaries for .ilb / SVG / Layers ZIP / AOV Pack */}
			{props.target === 'imagelab' && !props.multiOutputEnabled && (
				<div className="bg-panel border-border-subtle grid grid-cols-2 gap-1.5 rounded border p-2.5 text-[11px]">
					<div className="flex justify-between">
						<span className="text-ink-muted">{t('dockLayers')}</span>
						<span className="font-mono-num font-semibold">{props.docStats.total}</span>
					</div>
					<div className="flex justify-between">
						<span className="text-ink-muted">{t('exportGroups')}</span>
						<span className="font-mono-num font-semibold">{props.docStats.groupCount}</span>
					</div>
					<div className="flex justify-between">
						<span className="text-ink-muted">{t('exportMasks')}</span>
						<span className="font-mono-num font-semibold">{props.docStats.maskCount}</span>
					</div>
					<div className="flex justify-between">
						<span className="text-ink-muted">{t('exportMaps3d')}</span>
						<span className="font-mono-num font-semibold">{props.docStats.mapCount}</span>
					</div>
				</div>
			)}

			{props.target === 'svg' && !props.multiOutputEnabled && (
				<div className="bg-panel border-border-subtle divide-border-subtle grid grid-cols-3 divide-x rounded border p-2 text-[11px]">
					<div className="flex items-center justify-between pr-2">
						<span className="text-ink-muted">{t('exportVectorLayers')}</span>
						<span className="font-mono-num font-semibold">{props.docStats.vectorCount}</span>
					</div>
					<div className="flex items-center justify-between px-2">
						<span className="text-ink-muted">{t('exportTextLayers')}</span>
						<span className="font-mono-num font-semibold">{props.docStats.textCount}</span>
					</div>
					<div className="flex items-center justify-between pl-2">
						<span className="text-ink-muted">{t('exportRasterLayers')}</span>
						<span className="font-mono-num font-semibold">{props.docStats.rasterCount}</span>
					</div>
				</div>
			)}

			{props.target === 'layers-zip' && !props.multiOutputEnabled && (
				<div className="bg-panel border-border-subtle grid grid-cols-3 gap-2 rounded border p-2.5 text-[11px]">
					<div className="flex justify-between">
						<span className="text-ink-muted">{t('dockLayers')}</span>
						<span className="font-mono-num font-semibold">{props.docStats.total}</span>
					</div>
					<div className="flex justify-between">
						<span className="text-ink-muted">{t('exportMasks')}</span>
						<span className="font-mono-num font-semibold">{props.docStats.maskCount}</span>
					</div>
					<div className="flex justify-between">
						<span className="text-ink-muted">{t('exportMaps3d')}</span>
						<span className="font-mono-num font-semibold">{props.docStats.mapCount}</span>
					</div>
				</div>
			)}

			{props.target === 'aov-zip' && !props.multiOutputEnabled && (
				<div className="bg-panel border-border-subtle space-y-2 rounded border p-2.5 text-[11px]">
					<label className="flex cursor-pointer items-center gap-2">
						<input
							type="checkbox"
							checked={props.transparentBg}
							onChange={(e) => props.onChangeTransparentBg(e.target.checked)}
						/>
						<span>{t('transparentRgba')}</span>
					</label>
					<div className="text-ink-muted font-mono-num text-[10.5px]">
						{tr('beauty · unlit · normals · depth · layers (')}
						{props.docStats.total})
					</div>
				</div>
			)}

			{/* Legacy Artboards · Export for Screens */}
			{props.target === 'artboards-zip' && !props.multiOutputEnabled && (
				<div className="bg-panel border-border-subtle space-y-2.5 rounded border p-2.5 text-[11px]">
					<div className="flex items-center justify-between">
						<span className="text-ink-muted font-medium">
							{tr('Artboards (')}
							{props.selectedArtboardIds.length}/{props.effectiveArtboards.length})
						</span>
						<button
							type="button"
							onClick={() =>
								props.onChangeSelectedArtboardIds(
									props.selectedArtboardIds.length === props.effectiveArtboards.length
										? []
										: props.effectiveArtboards.map((a) => a.id)
								)
							}
							className="text-accent text-[10.5px] hover:underline"
						>
							{props.selectedArtboardIds.length === props.effectiveArtboards.length
								? tr('Clear')
								: tr('Select All')}
						</button>
					</div>
					<div className="max-h-28 space-y-1 overflow-y-auto pr-1">
						{props.effectiveArtboards.map((ab, idx) => {
							const checked = props.selectedArtboardIds.includes(ab.id)
							return (
								<label
									key={ab.id}
									className="hover:bg-hover flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-0.5"
								>
									<span className="flex min-w-0 items-center gap-1.5">
										<input
											type="checkbox"
											checked={checked}
											onChange={(e) =>
												props.onChangeSelectedArtboardIds(
													e.target.checked
														? [...props.selectedArtboardIds, ab.id]
														: props.selectedArtboardIds.filter((id) => id !== ab.id)
												)
											}
										/>
										<span className="truncate font-medium">
											{String(idx + 1).padStart(2, '0')} · {ab.name}
										</span>
									</span>
									<span className="font-mono-num text-ink-faint shrink-0 text-[10px]">
										{ab.width}×{ab.height}
									</span>
								</label>
							)
						})}
					</div>
					<div role="group" aria-label={tr('Screens format')} className="ds-segmented w-full">
						{(
							[
								['image/png', 'PNG'],
								['image/webp', 'WebP'],
								['image/jpeg', 'JPEG'],
								['svg', 'SVG']
							] as const
						).map(([fmt, lbl]) => (
							<button
								key={fmt}
								type="button"
								aria-pressed={props.screensFormat === fmt}
								onClick={() => props.onChangeScreensFormat(fmt)}
								className="ds-segmented-btn flex-1 px-2 text-[10.5px]"
							>
								{lbl}
							</button>
						))}
					</div>
					{props.screensFormat !== 'svg' && (
						<div className="flex items-center justify-between gap-2">
							<span className="text-ink-muted">{tr('Scales')}</span>
							<div className="flex items-center gap-2">
								{([1, 2, 3] as const).map((sc) => {
									const on = props.screensScales.includes(sc)
									return (
										<label
											key={sc}
											className="flex cursor-pointer items-center gap-1 font-mono text-[10.5px]"
										>
											<input
												type="checkbox"
												checked={on}
												onChange={(e) =>
													props.onChangeScreensScales(
														e.target.checked
															? ([...props.screensScales, sc].sort() as Array<1 | 2 | 3>)
															: props.screensScales.filter((v) => v !== sc)
													)
												}
											/>
											<span>@{sc}x</span>
										</label>
									)
								})}
							</div>
						</div>
					)}
				</div>
			)}

			{/* Collapsible Filename Pattern & Token Chips */}
			<div className="border-border-subtle bg-panel/45 rounded border text-[11px]">
				<button
					type="button"
					onClick={() => setNamingOpen((v) => !v)}
					data-export-filename-toggle
					className="flex w-full items-center justify-between px-2.5 py-1.5 text-left"
				>
					<span className="text-ink-muted flex items-center gap-1 font-medium">
						{namingOpen ? (
							<ChevronDown className="h-3 w-3" aria-hidden="true" />
						) : (
							<ChevronRight className="h-3 w-3" aria-hidden="true" />
						)}
						<span>{tr('Filename')}</span>
					</span>
					<span className="font-mono-num text-ink-faint max-w-[190px] truncate text-[10px]">
						{props.activeFileNamePreview}
					</span>
				</button>
				{namingOpen && (
					<div className="border-border-subtle space-y-1.5 border-t px-2.5 py-2">
						<input
							id="export-filename-template"
							name="exportFilenameTemplate"
							type="text"
							data-export-filename-input
							value={props.filenameTemplate}
							onChange={(e) => props.onChangeFilenameTemplate(e.target.value)}
							placeholder={tr('{doc}-p{page2}{scale}')}
							className="bg-surface border-border-strong text-ink font-mono-num h-6.5 w-full rounded border px-2 text-[10.5px] focus:outline-none"
						/>
						<div className="flex flex-wrap gap-1">
							{EXPORT_FILENAME_TOKENS.map((tok) => (
								<button
									key={tok}
									type="button"
									onClick={() =>
										props.onChangeFilenameTemplate(
											props.filenameTemplate ? `${props.filenameTemplate}-${tok}` : tok
										)
									}
									className="bg-surface border-border-subtle hover:bg-hover font-mono-num text-ink-muted hover:text-ink rounded border px-1.5 py-0.5 text-[9.5px]"
								>
									{tok}
								</button>
							))}
						</div>
					</div>
				)}
			</div>
		</div>
	)
}
