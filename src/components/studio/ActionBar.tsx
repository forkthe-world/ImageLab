// Contextual ActionBar
// --------------------
// Description: Accessible horizontal toolbar switching workspace modes and showing active tool controls.

import {
	AlignCenterHorizontal,
	AlignCenterVertical,
	AlignEndHorizontal,
	AlignEndVertical,
	AlignHorizontalSpaceAround,
	AlignStartHorizontal,
	AlignStartVertical,
	AlignVerticalSpaceAround,
	BarChart3,
	Crop,
	Eye,
	FolderOpen,
	Grid,
	SplitSquareHorizontal,
	X
} from 'lucide-react'
import { useRef } from 'react'
import { useT } from '../../lib/i18n'
import { normalizeSelectedIds } from '../../lib/layerSelection'
import { isDirectoryPickerSupported } from '../../lib/shootLibrary'
import type {
	BrushPresetId,
	SymmetryMode,
	VectorShapeKind,
	ViewChannel,
	WorkspaceMode
} from '../../lib/types'
import { useShootStore } from '../../store/shootStore'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { AtelierIconImg, ChannelIcon, ModeIcon, PresetSphereIcon } from './StudioIcons'
import { StudioSlider } from './StudioSlider'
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
	const activeTool = useStudioStore((s) => s.activeTool)
	const viewChannel = useStudioStore((s) => s.viewChannel)
	const inspectSoloSelected = useStudioStore((s) => s.inspectSoloSelected)
	const depthColormap = useStudioStore((s) => s.depthColormap)
	const normalDiagOverlay = useStudioStore((s) => s.normalDiagOverlay)
	const wipeEnabled = useStudioStore((s) => s.wipeEnabled)
	const wipeMode = useStudioStore((s) => s.wipeMode)
	const brushSize = useStudioStore((s) => s.brushSize)
	const brushHardness = useStudioStore((s) => s.brushHardness)
	const brushOpacity = useStudioStore((s) => s.brushOpacity)
	const brushColor = useStudioStore((s) => s.brushColor)
	const brushPreset = useStudioStore((s) => s.brushPreset)
	const symmetryMode = useStudioStore((s) => s.symmetryMode)
	const shapeKind = useStudioStore((s) => s.shapeKind)
	const shapeFill = useStudioStore((s) => s.shapeFill)
	const shapeFill2 = useStudioStore((s) => s.shapeFill2)
	const shapeUseGradient = useStudioStore((s) => s.shapeUseGradient)
	const shapeStroke = useStudioStore((s) => s.shapeStroke)
	const shapeStrokeWidth = useStudioStore((s) => s.shapeStrokeWidth)
	const leftPanelOpen = useStudioStore((s) => s.leftPanelOpen)
	const rightPanelOpen = useStudioStore((s) => s.rightPanelOpen)
	const scopesOpen = useStudioStore((s) => s.scopesOpen)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)

	const setWorkspaceMode = useStudioStore((s) => s.setWorkspaceMode)
	const setViewChannel = useStudioStore((s) => s.setViewChannel)
	const setInspectSoloSelected = useStudioStore((s) => s.setInspectSoloSelected)
	const setDepthColormap = useStudioStore((s) => s.setDepthColormap)
	const setNormalDiagOverlay = useStudioStore((s) => s.setNormalDiagOverlay)
	const setWipeEnabled = useStudioStore((s) => s.setWipeEnabled)
	const setWipeMode = useStudioStore((s) => s.setWipeMode)
	const updateLayer = useStudioStore((s) => s.updateLayer)
	const setBrush = useStudioStore((s) => s.setBrush)
	const clearLayerMask = useStudioStore((s) => s.clearLayerMask)
	const invertLayerMask = useStudioStore((s) => s.invertLayerMask)
	const clearDoodle = useStudioStore((s) => s.clearDoodle)
	const applyLightingPreset = useStudioStore((s) => s.applyLightingPreset)
	const alignSelectedLayers = useStudioStore((s) => s.alignSelectedLayers)
	const distributeSelectedLayers = useStudioStore((s) => s.distributeSelectedLayers)
	const setLeftPanelOpen = useStudioStore((s) => s.setLeftPanelOpen)
	const setRightPanelOpen = useStudioStore((s) => s.setRightPanelOpen)
	const setCropDialogOpen = useStudioStore((s) => s.setCropDialogOpen)
	const setScopesOpen = useStudioStore((s) => s.setScopesOpen)
	const setShapeOptions = useStudioStore((s) => s.setShapeOptions)
	const setPatternDialogOpen = useStudioStore((s) => s.setPatternDialogOpen)
	const addBlankPaintLayer = useStudioStore((s) => s.addBlankPaintLayer)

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

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)

	return (
		<div
			ref={barRef}
			role="toolbar"
			aria-label="Workspace controls"
			{...({ focusgroup: 'toolbar wrap' } as Record<string, string>)}
			className="bg-toolbar border-border-subtle flex h-9 shrink-0 items-center justify-between border-b px-2 text-xs select-none"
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

			{/* Contextual middle controls */}
			<div className="flex min-w-0 flex-1 items-center gap-3 overflow-x-auto">
				{(activeTool === 'paint' ||
					activeTool === 'mask-brush' ||
					activeTool === 'mask-eraser' ||
					activeTool === 'doodle') && (
					<div role="group" aria-label="Brush controls" className="flex items-center gap-2">
						{activeTool === 'paint' && (
							<>
								<input
									type="color"
									aria-label={t('brushColor')}
									title={t('brushColor')}
									value={brushColor}
									onChange={(e) => setBrush({ color: e.target.value })}
									className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent"
								/>
								<select
									value={brushPreset}
									aria-label={t('brushPreset')}
									onChange={(e) => setBrush({ preset: e.target.value as BrushPresetId })}
									className="bg-surface border-border-subtle h-6 rounded border px-1.5 text-[11px]"
								>
									<option value="round">Round</option>
									<option value="calligraphy">Calligraphy</option>
									<option value="bristle">Bristle</option>
									<option value="spray">Spray</option>
									<option value="charcoal">Charcoal</option>
								</select>
							</>
						)}
						<StudioSlider
							label={t('brushSize')}
							value={brushSize}
							defaultValue={42}
							min={4}
							max={180}
							step={1}
							decimals={0}
							unit="px"
							onChange={(v) => setBrush({ size: v })}
							className="flex items-center gap-1.5 text-[11px]"
							labelClassName="text-ink-muted shrink-0"
							trackClassName="w-20"
							readoutClassName="font-mono-num w-9 text-right"
						/>
						<StudioSlider
							label={t('hardness')}
							value={brushHardness}
							defaultValue={0.72}
							min={0.05}
							max={1}
							step={0.05}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(v) => setBrush({ hardness: v })}
							className="flex items-center gap-1.5 text-[11px]"
							labelClassName="text-ink-muted shrink-0"
							trackClassName="w-14"
							readoutClassName="font-mono-num w-8 text-right"
						/>
						<StudioSlider
							label={t('opacity')}
							value={brushOpacity}
							defaultValue={1}
							min={0.1}
							max={1}
							step={0.05}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(v) => setBrush({ opacity: v })}
							className="flex items-center gap-1.5 text-[11px]"
							labelClassName="text-ink-muted shrink-0"
							trackClassName="w-14"
							readoutClassName="font-mono-num w-8 text-right"
						/>
						{activeTool === 'paint' ? (
							<>
								<label className="flex items-center gap-1">
									<span className="text-ink-muted">{t('symmetryLabel')}</span>
									<select
										value={symmetryMode}
										onChange={(e) => setBrush({ symmetry: e.target.value as SymmetryMode })}
										className="bg-surface border-border-subtle h-6 rounded border px-1.5 text-[11px]"
									>
										<option value="none">Off</option>
										<option value="vertical">Vert</option>
										<option value="horizontal">Horiz</option>
										<option value="quad">Quad</option>
										<option value="radial-6">6-Fold</option>
									</select>
								</label>
								<button
									type="button"
									onClick={addBlankPaintLayer}
									className="border-border-subtle h-6 rounded border px-2 text-[11px]"
								>
									{t('newPaintLayer')}
								</button>
							</>
						) : activeTool === 'doodle' ? (
							<button
								type="button"
								onClick={clearDoodle}
								className="border-border-subtle border px-2 py-0.5 text-[11px]"
							>
								{t('clearDoodle')}
							</button>
						) : (
							selectedLayer && (
								<>
									<button
										type="button"
										onClick={() =>
											updateLayer(selectedLayer.id, {
												maskMode: selectedLayer.maskMode === 'opacity' ? 'ai-edit' : 'opacity'
											})
										}
										className="border-border-subtle border px-2 py-0.5 text-[11px]"
									>
										{selectedLayer.maskMode === 'opacity' ? t('maskModeOpacity') : t('maskModeAi')}
									</button>
									<button
										type="button"
										onClick={() => invertLayerMask(selectedLayer.id)}
										className="border-border-subtle border px-2 py-0.5 text-[11px]"
									>
										{t('invertMask')}
									</button>
									<button
										type="button"
										onClick={() => clearLayerMask(selectedLayer.id)}
										className="border-border-subtle border px-2 py-0.5 text-[11px]"
									>
										{t('clearMask')}
									</button>
								</>
							)
						)}
					</div>
				)}

				{activeTool === 'shape' && (
					<div role="group" aria-label="Vector shape controls" className="flex items-center gap-2">
						<select
							value={shapeKind}
							aria-label={t('shapeKind')}
							onChange={(e) => setShapeOptions({ kind: e.target.value as VectorShapeKind })}
							className="bg-surface border-border-subtle h-6 rounded border px-1.5 text-[11px]"
						>
							<option value="rounded-rect">Rounded Rect</option>
							<option value="rect">Rectangle</option>
							<option value="ellipse">Ellipse</option>
							<option value="polygon">Polygon</option>
							<option value="star">Star</option>
							<option value="line">Line</option>
							<option value="arrow">Arrow</option>
						</select>
						<label className="flex items-center gap-1">
							<span className="text-ink-muted">{t('shapeFill')}</span>
							<input
								type="color"
								value={shapeFill}
								onChange={(e) => setShapeOptions({ fill: e.target.value })}
								className="h-6 w-6 cursor-pointer border-0 bg-transparent"
							/>
						</label>
						<label className="flex items-center gap-1 text-[11px]">
							<input
								type="checkbox"
								checked={shapeUseGradient}
								onChange={(e) => setShapeOptions({ useGradient: e.target.checked })}
							/>
							<span>{t('shapeGradient')}</span>
						</label>
						{shapeUseGradient && (
							<input
								type="color"
								value={shapeFill2}
								onChange={(e) => setShapeOptions({ fill2: e.target.value })}
								className="h-6 w-6 cursor-pointer border-0 bg-transparent"
							/>
						)}
						<label className="flex items-center gap-1">
							<span className="text-ink-muted">{t('shapeStroke')}</span>
							<input
								type="color"
								value={shapeStroke}
								onChange={(e) => setShapeOptions({ stroke: e.target.value })}
								className="h-6 w-6 cursor-pointer border-0 bg-transparent"
							/>
							<input
								type="number"
								min={0}
								max={24}
								value={shapeStrokeWidth}
								onChange={(e) => setShapeOptions({ strokeWidth: Number(e.target.value) })}
								className="bg-surface border-border-subtle font-mono-num h-6 w-11 rounded border px-1 text-[11px]"
							/>
						</label>
					</div>
				)}

				{workspaceMode === 'compose' &&
					activeTool !== 'paint' &&
					activeTool !== 'shape' &&
					activeTool !== 'mask-brush' &&
					activeTool !== 'mask-eraser' &&
					activeTool !== 'doodle' && (
						<div role="group" aria-label="Layer alignment" className="flex items-center gap-1">
							{selectedIds.length > 0 && (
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
							)}
							<button
								type="button"
								className="ds-chrome-toggle border-border-subtle flex items-center gap-1 border px-2 text-[11px]"
								title={t('cropResizeTitle')}
								onClick={() => setCropDialogOpen(true)}
							>
								<Crop className="h-3.5 w-3.5" aria-hidden="true" />
								<span>{t('cropTab')}</span>
							</button>
							<button
								type="button"
								className="ds-chrome-toggle border-border-subtle flex items-center gap-1 border px-2 text-[11px]"
								title={t('patternMakerTitle')}
								onClick={() => setPatternDialogOpen(true)}
							>
								<Grid className="h-3.5 w-3.5" aria-hidden="true" />
								<span>Pattern</span>
							</button>
						</div>
					)}

				{workspaceMode === 'relight' && activeTool !== 'mask-brush' && activeTool !== 'doodle' && (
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
