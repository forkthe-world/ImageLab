// Non-Modal Viewport Lens Strip (Channel & Split Wipe)
// ----------------------------------------------------
// Description: Compact right-aligned view lens pinned inside ToolOptionsBar so artists can inspect
// RGB/Alpha/Albedo/Normals/Depth/Mask/Segmentation and Split Wipe without leaving their active tool.

import { BarChart3, SplitSquareHorizontal, X } from 'lucide-react'
import { useT } from '../../../lib/i18n'
import type { ViewChannel } from '../../../lib/types'
import { useStudioStore } from '../../../store/studioStore'
import { ChannelIcon } from '../StudioIcons'

export function ViewportLensStrip() {
	const t = useT()
	const viewChannel = useStudioStore((s) => s.viewChannel)
	const inspectSoloSelected = useStudioStore((s) => s.inspectSoloSelected)
	const depthColormap = useStudioStore((s) => s.depthColormap)
	const normalDiagOverlay = useStudioStore((s) => s.normalDiagOverlay)
	const wipeEnabled = useStudioStore((s) => s.wipeEnabled)
	const wipeMode = useStudioStore((s) => s.wipeMode)
	const scopesOpen = useStudioStore((s) => s.scopesOpen)

	const setViewChannel = useStudioStore((s) => s.setViewChannel)
	const setInspectSoloSelected = useStudioStore((s) => s.setInspectSoloSelected)
	const setDepthColormap = useStudioStore((s) => s.setDepthColormap)
	const setNormalDiagOverlay = useStudioStore((s) => s.setNormalDiagOverlay)
	const setWipeEnabled = useStudioStore((s) => s.setWipeEnabled)
	const setWipeMode = useStudioStore((s) => s.setWipeMode)
	const setScopesOpen = useStudioStore((s) => s.setScopesOpen)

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
			aria-label="Viewport lens"
			className="border-border-subtle flex shrink-0 items-center gap-1 border-l pl-2"
		>
			{/* Diagnostic Channel Selector */}
			<div className="flex items-center gap-1">
				<ChannelIcon channel={viewChannel} className="h-3.5 w-3.5 shrink-0" />
				<select
					id="viewport-lens-channel"
					name="viewport-lens-channel"
					aria-label="Viewport channel"
					title="Inspect channel pass (Composite RGB, Alpha, Albedo, 3D Normals, Depth, Mask, Segmentation)"
					value={viewChannel}
					onChange={(e) => setViewChannel(e.target.value as ViewChannel)}
					className={`h-[22px] rounded border px-1.5 text-[11px] ${
						isNonComposite
							? 'bg-accent-soft border-transparent text-accent font-medium'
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
								? 'bg-accent-soft border-transparent text-accent font-medium'
								: 'border-border-subtle hover:bg-hover'
						}`}
					>
						Solo
					</button>
					{viewChannel === 'depth' && (
						<button
							type="button"
							aria-pressed={depthColormap === 'relief'}
							onClick={() => setDepthColormap(depthColormap === 'relief' ? 'grayscale' : 'relief')}
							title="Toggle relief colormap vs grayscale depth"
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
									? 'bg-accent-soft border-transparent text-accent font-medium'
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

			{/* Non-Modal Split Wipe Toggle */}
			<button
				type="button"
				aria-pressed={wipeEnabled}
				onClick={() => setWipeEnabled(!wipeEnabled)}
				title={`${t('splitWipe')} (Before / After divider)`}
				className={`flex items-center gap-1 rounded border px-1.5 text-[10.5px] whitespace-nowrap ${
					wipeEnabled
						? 'bg-accent-soft border-transparent text-accent font-medium'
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
					title="Switch Split Wipe comparison target"
					className="border-border-subtle hover:bg-hover rounded border px-1.5 text-[10.5px] whitespace-nowrap"
				>
					{wipeMode === 'history' ? t('dockHistory') : t('optRelightToggle')}
				</button>
			)}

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
