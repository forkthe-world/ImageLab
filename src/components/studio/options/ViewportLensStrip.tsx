// Non-Modal Viewport Lens Strip (Channel & Split Wipe)
// ----------------------------------------------------
// Description: Compact right-aligned view lens pinned inside ToolOptionsBar so artists can inspect
// RGB/Alpha/Albedo/Normals/Depth/Mask/Segmentation and Split Wipe without leaving their active tool.

import {
	BarChart3,
	BookOpen,
	Flame,
	Layers,
	LayoutGrid,
	ShieldAlert,
	Sparkles,
	SplitSquareHorizontal,
	X
} from 'lucide-react'
import {
	CMYK_PROFILE_LIST,
	CMYK_PROFILES,
	getEffectivePrintSettings,
	isEditorialDocument,
	type CmykProfileId
} from '../../../lib/editorial'
import { useT, useTr } from '../../../lib/i18n'
import type { ViewChannel, ViewportDisplayQuality } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { ChannelIcon } from '../StudioIcons'

export function ViewportLensStrip() {
	const tr = useTr()
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const viewChannel = useStudioStore((s) => s.viewChannel)
	const inspectSoloSelected = useStudioStore((s) => s.inspectSoloSelected)
	const depthColormap = useStudioStore((s) => s.depthColormap)
	const normalDiagOverlay = useStudioStore((s) => s.normalDiagOverlay)
	const wipeEnabled = useStudioStore((s) => s.wipeEnabled)
	const wipeMode = useStudioStore((s) => s.wipeMode)
	const scopesOpen = useStudioStore((s) => s.scopesOpen)
	const printPreviewMode = useStudioStore((s) => s.printPreviewMode)
	const flatplanViewOpen = useStudioStore((s) => s.flatplanViewOpen)
	const viewportDisplayQuality = useStudioStore((s) => s.viewportDisplayQuality)
	const setViewportDisplayQuality = useStudioStore((s) => s.setViewportDisplayQuality)

	const setViewChannel = useStudioStore((s) => s.setViewChannel)
	const setInspectSoloSelected = useStudioStore((s) => s.setInspectSoloSelected)
	const setDepthColormap = useStudioStore((s) => s.setDepthColormap)
	const setNormalDiagOverlay = useStudioStore((s) => s.setNormalDiagOverlay)
	const setWipeEnabled = useStudioStore((s) => s.setWipeEnabled)
	const setWipeMode = useStudioStore((s) => s.setWipeMode)
	const setScopesOpen = useStudioStore((s) => s.setScopesOpen)
	const togglePrintPreviewMode = useStudioStore((s) => s.togglePrintPreviewMode)
	const toggleFlatplanView = useStudioStore((s) => s.toggleFlatplanView)
	const toggleFlatplanOverlay = useStudioStore((s) => s.toggleFlatplanOverlay)
	const setFlatplanOverlayOpacity = useStudioStore((s) => s.setFlatplanOverlayOpacity)
	const updateCmykSoftProof = useStudioStore((s) => s.updateCmykSoftProof)

	const isEditorial = isEditorialDocument(activeDoc)
	const ps = getEffectivePrintSettings(activeDoc)
	const cmyk = ps.cmykSoftProof
	const cmykActive = Boolean(cmyk.enabled && cmyk.profile !== 'none')
	const flatplanOverlayOn = Boolean(activeDoc.printSettings?.showFlatplanOverlay)
	const flatplanOpacityPct = Math.round(
		(activeDoc.printSettings?.flatplanOverlayOpacity ?? 0.28) * 100
	)

	const channels: ReadonlyArray<{ id: ViewChannel; label: string; short: string }> = [
		{ id: 'composite', label: t('channelComposite'), short: 'RGB' },
		{ id: 'alpha', label: t('channelAlpha'), short: 'Alpha' },
		{ id: 'albedo', label: t('channelAlbedo'), short: 'Albedo' },
		{ id: 'normals', label: t('channelNormals'), short: 'Normals' },
		{ id: 'depth', label: t('channelDepth'), short: 'Depth' },
		{ id: 'mask', label: t('channelMask'), short: 'Mask' },
		{ id: 'segmentation', label: t('channelSeg'), short: 'Seg' }
	]

	const isNonComposite = viewChannel !== 'composite'

	return (
		<div
			role="group"
			aria-label={tr('Viewport lens')}
			className="border-border-subtle flex shrink-0 items-center gap-1 border-l pl-2"
		>
			{/* Diagnostic Channel Selector */}
			<div className="flex items-center gap-1">
				<ChannelIcon channel={viewChannel} className="h-3.5 w-3.5 shrink-0" />
				<select
					id="viewport-lens-channel"
					name="viewport-lens-channel"
					aria-label={tr('Viewport channel')}
					title={tr(
						'Inspect channel pass (Composite RGB, Alpha, Albedo, 3D Normals, Depth, Mask, Segmentation)'
					)}
					value={viewChannel}
					onChange={(e) => setViewChannel(e.target.value as ViewChannel)}
					className={`h-[22px] rounded border px-1.5 text-[11px] ${
						isNonComposite
							? 'bg-accent-soft text-accent border-transparent font-medium'
							: 'bg-well border-border-subtle text-ink'
					}`}
				>
					{channels.map((ch) => (
						<option key={ch.id} value={ch.id}>
							{ch.id === 'composite' ? 'RGB' : ch.label}
						</option>
					))}
				</select>
			</div>

			{/* Contextual Sub-Chips when viewing a diagnostic pass */}
			{isNonComposite && (
				<>
					<button
						type="button"
						aria-pressed={inspectSoloSelected}
						onClick={() => setInspectSoloSelected(!inspectSoloSelected)}
						title={inspectSoloSelected ? t('inspectSolo') : t('inspectAllLayers')}
						className={`rounded border px-1.5 text-[10.5px] whitespace-nowrap ${
							inspectSoloSelected
								? 'bg-accent-soft text-accent border-transparent font-medium'
								: 'border-border-subtle hover:bg-hover'
						}`}
					>
						{tr('Solo')}
					</button>
					{viewChannel === 'depth' && (
						<button
							type="button"
							aria-pressed={depthColormap === 'relief'}
							onClick={() => setDepthColormap(depthColormap === 'relief' ? 'grayscale' : 'relief')}
							title={tr('Toggle relief colormap vs grayscale depth')}
							className="border-border-subtle hover:bg-hover rounded border px-1.5 text-[10.5px] whitespace-nowrap"
						>
							{depthColormap === 'relief' ? t('depthColor') : t('depthGray')}
						</button>
					)}
					{viewChannel === 'normals' && (
						<button
							type="button"
							aria-pressed={normalDiagOverlay}
							onClick={() => setNormalDiagOverlay(!normalDiagOverlay)}
							title={t('normalDiagTitle')}
							className={`rounded border px-1.5 text-[10.5px] whitespace-nowrap ${
								normalDiagOverlay
									? 'bg-accent-soft text-accent border-transparent font-medium'
									: 'border-border-subtle hover:bg-hover'
							}`}
						>
							{t('normalDiag')}
						</button>
					)}
					<button
						type="button"
						onClick={() => setViewChannel('composite')}
						title={t('backToComposite')}
						aria-label={t('backToComposite')}
						className="hover:bg-hover text-ink-muted rounded p-0.5"
					>
						<X className="h-3 w-3" aria-hidden="true" />
					</button>
				</>
			)}

			{/* Calibrated 60 FPS WebGL2 CMYK Soft-Proof Selector & Diagnostics */}
			{!isNonComposite && (
				<div className="flex items-center gap-1">
					<select
						id="viewport-lens-cmyk"
						name="viewport-lens-cmyk"
						aria-label={t('cmykProofTitle')}
						title={t('cmykProofTitle')}
						value={cmykActive ? cmyk.profile : 'none'}
						onChange={(e) => {
							const val = e.target.value as CmykProfileId
							if (val === 'none') {
								updateCmykSoftProof({
									enabled: false,
									profile: 'none',
									showGamutWarning: false,
									showTacHeatmap: false
								})
							} else {
								updateCmykSoftProof({
									enabled: true,
									profile: val,
									tacLimitPct: CMYK_PROFILES[val].recommendedTacPct
								})
							}
						}}
						className={`h-[22px] rounded border px-1.5 text-[10.5px] ${
							cmykActive
								? 'bg-accent-soft text-accent border-transparent font-medium'
								: 'bg-well border-border-subtle text-ink-muted hover:text-ink'
						}`}
					>
						<option value="none">
							{t('cmykProofShort')}
							{tr(': Off')}
						</option>
						{CMYK_PROFILE_LIST.map((p) => (
							<option key={p.id} value={p.id}>
								{p.shortName}
							</option>
						))}
					</select>

					{cmykActive && (
						<>
							<button
								type="button"
								aria-pressed={Boolean(cmyk.simulatePaperWhite)}
								onClick={() =>
									updateCmykSoftProof({ simulatePaperWhite: !cmyk.simulatePaperWhite })
								}
								title={tr('Simulate press paper white tint')}
								className={`flex items-center gap-0.5 rounded border px-1.5 text-[10px] whitespace-nowrap ${
									cmyk.simulatePaperWhite
										? 'bg-accent-soft text-accent border-transparent font-medium'
										: 'border-border-subtle hover:bg-hover text-ink-muted'
								}`}
							>
								<Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
								<span className="hidden 2xl:inline">{tr('Paper')}</span>
							</button>
							<button
								type="button"
								aria-pressed={Boolean(cmyk.showGamutWarning)}
								onClick={() =>
									updateCmykSoftProof({
										showGamutWarning: !cmyk.showGamutWarning,
										...(!cmyk.showGamutWarning ? { showTacHeatmap: false } : {})
									})
								}
								title={tr('Out-of-Gamut warning hatch')}
								className={`flex items-center gap-0.5 rounded border px-1.5 text-[10px] whitespace-nowrap ${
									cmyk.showGamutWarning
										? 'bg-accent-soft text-accent border-transparent font-medium'
										: 'border-border-subtle hover:bg-hover text-ink-muted'
								}`}
							>
								<ShieldAlert className="h-2.5 w-2.5" aria-hidden="true" />
								<span>{tr('Gamut')}</span>
							</button>
							<button
								type="button"
								aria-pressed={Boolean(cmyk.showTacHeatmap)}
								onClick={() =>
									updateCmykSoftProof({
										showTacHeatmap: !cmyk.showTacHeatmap,
										...(!cmyk.showTacHeatmap ? { showGamutWarning: false } : {})
									})
								}
								title={`Ink Coverage TAC > ${cmyk.tacLimitPct ?? 300}% heatmap`}
								className={`flex items-center gap-0.5 rounded border px-1.5 text-[10px] whitespace-nowrap ${
									cmyk.showTacHeatmap
										? 'bg-danger/15 text-danger border-transparent font-semibold'
										: 'border-border-subtle hover:bg-hover text-ink-muted'
								}`}
							>
								<Flame className="h-2.5 w-2.5" aria-hidden="true" />
								<span>TAC</span>
							</button>
							<button
								type="button"
								onClick={() =>
									updateCmykSoftProof({
										enabled: false,
										showGamutWarning: false,
										showTacHeatmap: false
									})
								}
								title={tr('Turn off CMYK Soft-Proof')}
								aria-label={tr('Turn off CMYK Soft-Proof')}
								className="hover:bg-hover text-ink-muted rounded p-0.5"
							>
								<X className="h-3 w-3" aria-hidden="true" />
							</button>
						</>
					)}
				</div>
			)}

			{/* Non-Modal Split Wipe Toggle */}
			<button
				type="button"
				aria-pressed={wipeEnabled}
				onClick={() => setWipeEnabled(!wipeEnabled)}
				title={`${t('splitWipe')} (Before / After divider)`}
				className={`flex items-center gap-1 rounded border px-1.5 text-[10.5px] whitespace-nowrap ${
					wipeEnabled
						? 'bg-accent-soft text-accent border-transparent font-medium'
						: 'border-border-subtle hover:bg-hover text-ink-muted hover:text-ink'
				}`}
			>
				<SplitSquareHorizontal className="h-3 w-3" aria-hidden="true" />
				<span className="hidden xl:inline">{t('optWipe')}</span>
			</button>

			{wipeEnabled && (
				<button
					type="button"
					onClick={() => setWipeMode(wipeMode === 'relight' ? 'history' : 'relight')}
					title={tr('Switch Split Wipe comparison target')}
					className="border-border-subtle hover:bg-hover rounded border px-1.5 text-[10.5px] whitespace-nowrap"
				>
					{wipeMode === 'history' ? t('dockHistory') : t('optRelightToggle')}
				</button>
			)}

			{/* Chemin de Fer (Flatplan), Display Quality & Ghost Overlay for Multi-Page / Editorial Docs */}
			{(isEditorial || (activeDoc.artboards?.length ?? 0) > 1) && (
				<>
					<select
						id="viewport-display-quality"
						name="viewportDisplayQuality"
						aria-label={tr('Viewport display quality')}
						title={tr('Viewport Display Quality (High 1:1 Retina · Typical · Fast Draft)')}
						value={viewportDisplayQuality}
						onChange={(e) => setViewportDisplayQuality(e.target.value as ViewportDisplayQuality)}
						className={`h-[22px] rounded border px-1.5 text-[10.5px] ${
							viewportDisplayQuality === 'fast'
								? 'bg-accent-soft text-accent-ink border-transparent font-medium'
								: 'bg-well border-border-subtle text-ink-muted hover:text-ink'
						}`}
					>
						<option value="high">{tr('HQ')}</option>
						<option value="typical">{tr('Std')}</option>
						<option value="fast">{tr('Fast')}</option>
					</select>

					{isEditorial && (
						<>
							<button
								type="button"
								aria-pressed={flatplanViewOpen}
								onClick={() => toggleFlatplanView()}
								title={`${t('flatplanToggle')} (Alt+Shift+F)`}
								className={`flex items-center gap-1 rounded border px-1.5 text-[10.5px] whitespace-nowrap ${
									flatplanViewOpen
										? 'bg-accent-soft text-accent border-transparent font-medium'
										: 'border-border-subtle hover:bg-hover text-ink-muted hover:text-ink'
								}`}
							>
								<LayoutGrid className="h-3 w-3" aria-hidden="true" />
								<span className="hidden xl:inline">{t('flatplanShort')}</span>
							</button>

							<button
								type="button"
								aria-pressed={flatplanOverlayOn}
								onClick={() => toggleFlatplanOverlay()}
								title={t('flatplanOverlayToggle')}
								className={`flex items-center gap-1 rounded border px-1.5 text-[10.5px] whitespace-nowrap ${
									flatplanOverlayOn
										? 'bg-accent-soft text-accent border-transparent font-medium'
										: 'border-border-subtle hover:bg-hover text-ink-muted hover:text-ink'
								}`}
							>
								<Layers className="h-3 w-3" aria-hidden="true" />
								<span className="hidden 2xl:inline">{t('flatplanOverlayShort')}</span>
							</button>

							{flatplanOverlayOn && !flatplanViewOpen && (
								<input
									type="range"
									aria-label={t('flatplanOverlayToggle')}
									title={`Blueprint Ghost Opacity: ${flatplanOpacityPct}%`}
									min={5}
									max={85}
									step={1}
									value={flatplanOpacityPct}
									onChange={(e) => setFlatplanOverlayOpacity(Number(e.target.value) / 100)}
									className="accent-accent h-1 w-12 cursor-pointer"
								/>
							)}
						</>
					)}
				</>
			)}

			{/* Clean Print Preview Mode Toggle (Alt+W) */}
			<button
				type="button"
				aria-pressed={printPreviewMode}
				onClick={() => togglePrintPreviewMode()}
				title={`${t('printPreviewToggle')} (Alt+W)`}
				className={`flex items-center gap-1 rounded border px-1.5 text-[10.5px] whitespace-nowrap ${
					printPreviewMode
						? 'bg-accent-soft text-accent border-transparent font-medium'
						: 'border-border-subtle hover:bg-hover text-ink-muted hover:text-ink'
				}`}
			>
				<BookOpen className="h-3 w-3" aria-hidden="true" />
				<span className="hidden xl:inline">{t('printPreviewShort')}</span>
			</button>

			{/* RGB / Luma Scopes Quick Toggle */}
			<button
				type="button"
				aria-pressed={scopesOpen}
				onClick={() => setScopesOpen(!scopesOpen)}
				title={t('scopesTitle')}
				aria-label={t('scopesToggle')}
				className="ds-chrome-toggle"
			>
				<BarChart3 className="h-3 w-3" aria-hidden="true" />
			</button>
		</div>
	)
}
