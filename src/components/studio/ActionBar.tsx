// Workspace Mode ActionBar
// ------------------------
// Description: Compact horizontal toolbar switching workspace modes (Compose / Generate / Relight 3D / Inspect),
// mode-level lighting presets & diagnostic channel toggles, shoot folder library, and side panel toggles.

import { BarChart3, Eye, FolderOpen, SplitSquareHorizontal, X } from 'lucide-react'
import { useRef } from 'react'
import { useT } from '../../lib/i18n'
import { isDirectoryPickerSupported } from '../../lib/shootLibrary'
import type { ViewChannel, WorkspaceMode } from '../../lib/types'
import { useShootStore } from '../../store/shootStore'
import { useStudioStore } from '../../store/studioStore'
import { AtelierIconImg, ChannelIcon, ModeIcon, PresetSphereIcon } from './StudioIcons'
import { useToolbarRoving } from './useToolbarRoving'

export function ActionBar() {
	const t = useT()
	const barRef = useRef<HTMLDivElement>(null)
	const folderInputRef = useRef<HTMLInputElement>(null)
	useToolbarRoving(barRef)
	const shootFolderName = useShootStore((s) => s.folderName)
	const shootViewMode = useShootStore((s) => s.viewMode)
	const setShootViewMode = useShootStore((s) => s.setViewMode)
	const openFolderWithPicker = useShootStore((s) => s.openFolderWithPicker)
	const openFolderFromFileList = useShootStore((s) => s.openFolderFromFileList)

	const workspaceMode = useStudioStore((s) => s.workspaceMode)
	const viewChannel = useStudioStore((s) => s.viewChannel)
	const inspectSoloSelected = useStudioStore((s) => s.inspectSoloSelected)
	const depthColormap = useStudioStore((s) => s.depthColormap)
	const normalDiagOverlay = useStudioStore((s) => s.normalDiagOverlay)
	const wipeEnabled = useStudioStore((s) => s.wipeEnabled)
	const wipeMode = useStudioStore((s) => s.wipeMode)
	const leftPanelOpen = useStudioStore((s) => s.leftPanelOpen)
	const rightPanelOpen = useStudioStore((s) => s.rightPanelOpen)
	const scopesOpen = useStudioStore((s) => s.scopesOpen)

	const setWorkspaceMode = useStudioStore((s) => s.setWorkspaceMode)
	const setViewChannel = useStudioStore((s) => s.setViewChannel)
	const setInspectSoloSelected = useStudioStore((s) => s.setInspectSoloSelected)
	const setDepthColormap = useStudioStore((s) => s.setDepthColormap)
	const setNormalDiagOverlay = useStudioStore((s) => s.setNormalDiagOverlay)
	const setWipeEnabled = useStudioStore((s) => s.setWipeEnabled)
	const setWipeMode = useStudioStore((s) => s.setWipeMode)
	const applyLightingPreset = useStudioStore((s) => s.applyLightingPreset)
	const setLeftPanelOpen = useStudioStore((s) => s.setLeftPanelOpen)
	const setRightPanelOpen = useStudioStore((s) => s.setRightPanelOpen)
	const setScopesOpen = useStudioStore((s) => s.setScopesOpen)

	const modes: Array<{ id: WorkspaceMode; label: string }> = [
		{ id: 'compose', label: t('modeCompose') },
		{ id: 'generate', label: t('modeGenerate') },
		{ id: 'relight', label: t('modeRelight') },
		{ id: 'inspect', label: t('modeInspect') }
	]

	const channels: Array<{ id: ViewChannel; label: string }> = [
		{ id: 'composite', label: t('channelComposite') },
		{ id: 'alpha', label: t('channelAlpha') },
		{ id: 'normals', label: t('channelNormals') },
		{ id: 'depth', label: t('channelDepth') },
		{ id: 'mask', label: t('channelMask') },
		{ id: 'segmentation', label: t('channelSeg') }
	]

	return (
		<div
			ref={barRef}
			role="toolbar"
			aria-label="Workspace controls"
			{...({ focusgroup: 'toolbar wrap' } as Record<string, string>)}
			className="bg-toolbar border-border-subtle flex h-8 shrink-0 items-center justify-between border-b px-2 text-xs select-none"
		>
			{/* Mode tabs */}
			<div role="group" aria-label="Workspace modes" className="ds-segmented">
				{modes.map((m) => (
					<button
						key={m.id}
						type="button"
						aria-pressed={workspaceMode === m.id}
						onClick={() => setWorkspaceMode(m.id)}
						className="ds-segmented-btn"
					>
						<ModeIcon mode={m.id} className="h-3.5 w-3.5" />
						<span>{m.label}</span>
					</button>
				))}
			</div>

			<span
				role="separator"
				aria-orientation="vertical"
				className="bg-border-subtle mx-2 h-4 w-px"
			/>

			{/* Mode-level middle controls */}
			<div className="flex min-w-0 flex-1 items-center gap-3 overflow-x-auto">
				{workspaceMode === 'relight' && (
					<div role="group" aria-label="Lighting presets" className="flex items-center gap-1.5">
						<span className="text-ink-muted mr-0.5 text-[11px]">{t('presets')}:</span>
						<div className="ds-segmented">
							{(['studio', 'golden', 'cyber', 'noir', 'flat'] as const).map((preset) => (
								<button
									key={preset}
									type="button"
									onClick={() => applyLightingPreset(preset)}
									className="ds-segmented-btn capitalize"
								>
									<PresetSphereIcon preset={preset} className="h-3.5 w-3.5" />
									<span>{preset}</span>
								</button>
							))}
						</div>
					</div>
				)}

				{workspaceMode === 'inspect' && (
					<div role="group" aria-label="Channel view" className="flex items-center gap-1">
						<div className="ds-segmented">
							{channels.map((ch) => (
								<button
									key={ch.id}
									type="button"
									aria-pressed={viewChannel === ch.id}
									onClick={() => setViewChannel(ch.id)}
									className="ds-segmented-btn"
								>
									<ChannelIcon channel={ch.id} className="h-3 w-3" />
									<span>{ch.label}</span>
								</button>
							))}
						</div>
						{viewChannel !== 'composite' && (
							<>
								<button
									type="button"
									aria-pressed={inspectSoloSelected}
									onClick={() => setInspectSoloSelected(!inspectSoloSelected)}
									className="border-border-subtle ml-1 border px-2 py-0.5 text-[11px]"
								>
									{inspectSoloSelected ? t('inspectSolo') : t('inspectAllLayers')}
								</button>
								{viewChannel === 'depth' && (
									<button
										type="button"
										aria-pressed={depthColormap === 'relief'}
										onClick={() =>
											setDepthColormap(depthColormap === 'relief' ? 'grayscale' : 'relief')
										}
										className="border-border-subtle border px-2 py-0.5 text-[11px]"
									>
										{depthColormap === 'relief' ? t('depthColor') : t('depthGray')}
									</button>
								)}
								{viewChannel === 'normals' && (
									<button
										type="button"
										aria-pressed={normalDiagOverlay}
										title={t('normalDiagTitle')}
										onClick={() => setNormalDiagOverlay(!normalDiagOverlay)}
										className="border-border-subtle border px-2 py-0.5 text-[11px]"
									>
										{t('normalDiag')}
									</button>
								)}
							</>
						)}
						<button
							type="button"
							aria-pressed={wipeEnabled}
							onClick={() => setWipeEnabled(!wipeEnabled)}
							className="ml-1 flex items-center gap-1 px-2 py-0.5 text-[11px]"
						>
							<SplitSquareHorizontal className="h-3 w-3" aria-hidden="true" />
							<span>{t('splitWipe')}</span>
						</button>
						{wipeEnabled && (
							<button
								type="button"
								onClick={() => setWipeMode(wipeMode === 'relight' ? 'history' : 'relight')}
								className="border-border-subtle border px-2 py-0.5 text-[11px]"
							>
								{wipeMode === 'history' ? t('wipeModeHistory') : t('wipeModeRelight')}
							</button>
						)}
						<button
							type="button"
							aria-pressed={scopesOpen}
							onClick={() => setScopesOpen(!scopesOpen)}
							className="ml-1 flex items-center gap-1 px-2 py-0.5 text-[11px]"
						>
							<BarChart3 className="h-3 w-3" aria-hidden="true" />
							<span>{t('scopesToggle')}</span>
						</button>
					</div>
				)}

				{workspaceMode !== 'inspect' && viewChannel !== 'composite' && (
					<button
						type="button"
						onClick={() => setViewChannel('composite')}
						className="bg-accent-soft text-accent border-accent/40 flex items-center gap-1 border px-2 py-0.5 text-[11px] font-medium"
						title={t('backToComposite')}
					>
						<Eye className="h-3 w-3" aria-hidden="true" />
						<span>
							{t('viewing')}: {channels.find((c) => c.id === viewChannel)?.label ?? viewChannel}
						</span>
						<X className="h-3 w-3" aria-hidden="true" />
					</button>
				)}
			</div>

			{/* Panel visibility toggles */}
			<div role="group" aria-label="Panel toggles" className="flex items-center gap-1">
				<button
					type="button"
					aria-pressed={Boolean(shootFolderName && shootViewMode !== 'closed')}
					aria-label={t('shootLibrary')}
					title={
						shootFolderName ? `${t('shootLibrary')}: ${shootFolderName}` : t('openShootFolder')
					}
					onClick={() => {
						if (shootFolderName) {
							setShootViewMode(shootViewMode === 'closed' ? 'strip' : 'closed')
						} else if (isDirectoryPickerSupported()) {
							void openFolderWithPicker()
						} else {
							folderInputRef.current?.click()
						}
					}}
					className="ds-chrome-toggle"
				>
					<FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
				</button>
				<input
					ref={folderInputRef}
					type="file"
					multiple
					{...({ webkitdirectory: '' } as Record<string, string>)}
					className="hidden"
					onChange={(e) => {
						if (e.target.files?.length) void openFolderFromFileList(e.target.files)
						e.target.value = ''
					}}
				/>
				<button
					type="button"
					aria-pressed={leftPanelOpen}
					aria-label={t('layersTitle')}
					title={t('layersTitle')}
					onClick={() => setLeftPanelOpen(!leftPanelOpen)}
					className="ds-chrome-toggle"
				>
					<AtelierIconImg name="panel-left" className="h-4 w-4" />
				</button>
				<button
					type="button"
					aria-pressed={rightPanelOpen}
					aria-label="Inspector"
					title="Inspector"
					onClick={() => setRightPanelOpen(!rightPanelOpen)}
					className="ds-chrome-toggle"
				>
					<AtelierIconImg name="panel-right" className="h-4 w-4" />
				</button>
			</div>
		</div>
	)
}
