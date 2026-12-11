import { Eye, EyeOff, Layers, Lock, MoreHorizontal, Type, Unlock } from 'lucide-react'
import type React from 'react'
import { inferActiveLayerModules } from '../../../lib/layerModules'
import type { Layer, LayerModuleId, ViewChannel } from '../../../lib/types'
import { TAG_SWATCH_HEX } from './layerPanelConstants'

interface LayerRowProps {
	layer: Layer
	isSel: boolean
	isInSelection: boolean
	isDragging: boolean
	isFiltered: boolean
	isRenaming: boolean
	renameText: string
	showTopLine: boolean
	showBotLine: boolean
	viewChannel: ViewChannel
	inGroup: boolean
	clipTitle: string
	alphaLockTitle: string
	actionsTitle: string
	onRenameChange: (val: string) => void
	onStartRename: () => void
	onCommitRename: () => void
	onCancelRename: () => void
	onSelectClick: (e: React.MouseEvent<HTMLDivElement>) => void
	onContextMenu: (e: React.MouseEvent<HTMLDivElement>) => void
	onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void
	onDragStart: (e: React.DragEvent<HTMLDivElement>) => void
	onDragOver: (e: React.DragEvent<HTMLDivElement>) => void
	onDrop: (e: React.DragEvent<HTMLDivElement>) => void
	onDragEnd: () => void
	onToggleClip: () => void
	onToggleAlphaLock: () => void
	onToggleInspectChannel: (ch: ViewChannel) => void
	onInvertMask: () => void
	onOpenFxModule: (mod: LayerModuleId) => void
	onEyePointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void
	onEyePointerEnter: () => void
	onToggleLock: () => void
	onOpenMenuFromButton: (e: React.MouseEvent<HTMLButtonElement>) => void
}

export function LayerRow({
	layer,
	isSel,
	isInSelection,
	isDragging,
	isFiltered,
	isRenaming,
	renameText,
	showTopLine,
	showBotLine,
	viewChannel,
	inGroup,
	clipTitle,
	alphaLockTitle,
	actionsTitle,
	onRenameChange,
	onStartRename,
	onCommitRename,
	onCancelRename,
	onSelectClick,
	onContextMenu,
	onKeyDown,
	onDragStart,
	onDragOver,
	onDrop,
	onDragEnd,
	onToggleClip,
	onToggleAlphaLock,
	onToggleInspectChannel,
	onInvertMask,
	onOpenFxModule,
	onEyePointerDown,
	onEyePointerEnter,
	onToggleLock,
	onOpenMenuFromButton
}: LayerRowProps) {
	const fxMod = inferActiveLayerModules(layer).find(
		(m) => m === 'tone' || m === 'darkroom' || m === 'wheels' || m === 'shape'
	)
	const hasOpacityMeta = layer.opacity < 0.999
	const hasBlendMeta = layer.blendMode !== 'normal'
	const hasSubRow =
		hasOpacityMeta ||
		hasBlendMeta ||
		Boolean(layer.alphaLock) ||
		Boolean(layer.perception.normalDataUrl) ||
		Boolean(layer.perception.depthDataUrl) ||
		Boolean(layer.perception.segmentationDataUrl) ||
		Boolean(fxMod)

	return (
		<>
			{showTopLine && <div className="bg-accent mb-0.5 h-0.5 w-full rounded" />}
			<div className={inGroup ? 'border-border-subtle ml-2.5 border-l pl-1.5' : undefined}>
				<div
					aria-selected={isInSelection}
					tabIndex={0}
					draggable={!isFiltered && !isRenaming}
					style={
						layer.colorTag && layer.colorTag !== 'none'
							? { borderLeft: `3px solid ${TAG_SWATCH_HEX[layer.colorTag]}` }
							: undefined
					}
					onDragStart={onDragStart}
					onDragOver={onDragOver}
					onDrop={onDrop}
					onDragEnd={onDragEnd}
					onClick={onSelectClick}
					onContextMenu={onContextMenu}
					onKeyDown={onKeyDown}
					className={`group mb-1 flex cursor-pointer items-center gap-1.5 rounded border py-1 pr-1 ${
						layer.clippedToBelow ? 'pl-3.5' : 'pl-1.5'
					} ${isDragging ? 'opacity-40' : ''} ${
						isSel
							? 'bg-accent-soft border-accent'
							: isInSelection
								? 'bg-accent-soft/60 border-accent/60'
								: 'bg-surface border-border-subtle hover:bg-hover'
					}`}
				>
					{layer.clippedToBelow && (
						<button
							type="button"
							title={clipTitle}
							onClick={(e) => {
								e.stopPropagation()
								onToggleClip()
							}}
							className="text-accent shrink-0 font-mono text-[11px] font-bold"
						>
							↳
						</button>
					)}

					{/* Layer Thumbnail */}
					<div className="checker-bg border-border-subtle flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded border">
						{layer.kind === 'text' ? (
							<Type className="h-3.5 w-3.5" aria-hidden="true" />
						) : layer.srcDataUrl ? (
							<img
								src={layer.srcDataUrl}
								alt=""
								draggable={false}
								className="pointer-events-none h-full w-full object-contain"
							/>
						) : (
							<Layers className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />
						)}
					</div>

					{/* Dedicated Mask Thumbnail */}
					{layer.maskDataUrl && (
						<button
							type="button"
							aria-pressed={isSel && viewChannel === 'mask'}
							title="Mask preview (Click to inspect · Alt+Click to invert)"
							onClick={(e) => {
								e.stopPropagation()
								if (e.altKey) onInvertMask()
								else onToggleInspectChannel('mask')
							}}
							className={`checker-bg relative h-7 w-6 shrink-0 overflow-hidden rounded border transition-all ${
								isSel && viewChannel === 'mask'
									? 'border-accent ring-accent ring-1'
									: 'border-border-strong hover:border-accent'
							}`}
						>
							<img
								src={layer.maskDataUrl}
								alt=""
								draggable={false}
								className={`pointer-events-none h-full w-full object-cover ${layer.maskInverted ? 'invert' : ''}`}
							/>
						</button>
					)}

					{/* Layer Name + Conditional Metadata Sub-row */}
					<div className="min-w-0 flex-1">
						{isRenaming ? (
							<input
								type="text"
								value={renameText}
								autoFocus
								onChange={(e) => onRenameChange(e.target.value)}
								onBlur={onCommitRename}
								onKeyDown={(e) => {
									if (e.key === 'Enter') onCommitRename()
									else if (e.key === 'Escape') onCancelRename()
								}}
								className="bg-well w-full rounded px-1 text-xs"
							/>
						) : (
							<div
								onDoubleClick={onStartRename}
								className={`truncate font-medium ${!layer.visible ? 'opacity-55' : ''}`}
							>
								{layer.name}
							</div>
						)}

						{hasSubRow && (
							<div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px]">
								{hasOpacityMeta && (
									<span className="text-ink-faint font-mono-num">
										{Math.round(layer.opacity * 100)}%
									</span>
								)}
								{hasBlendMeta && <span className="text-ink-muted truncate">{layer.blendMode}</span>}
								{layer.alphaLock && (
									<button
										type="button"
										title={alphaLockTitle}
										onClick={(e) => {
											e.stopPropagation()
											onToggleAlphaLock()
										}}
										className="bg-accent-soft text-accent rounded px-1 font-mono font-semibold"
									>
										α
									</button>
								)}
								{layer.perception.normalDataUrl && (
									<button
										type="button"
										aria-pressed={isSel && viewChannel === 'normals'}
										title="Inspect Normals (click to toggle)"
										onClick={(e) => {
											e.stopPropagation()
											onToggleInspectChannel('normals')
										}}
										className={`rounded px-1 font-mono ${
											isSel && viewChannel === 'normals'
												? 'bg-accent text-on-accent font-semibold'
												: 'bg-elevated text-ink-muted hover:text-ink'
										}`}
									>
										N
									</button>
								)}
								{layer.perception.depthDataUrl && (
									<button
										type="button"
										aria-pressed={isSel && viewChannel === 'depth'}
										title="Inspect Depth (click to toggle)"
										onClick={(e) => {
											e.stopPropagation()
											onToggleInspectChannel('depth')
										}}
										className={`rounded px-1 font-mono ${
											isSel && viewChannel === 'depth'
												? 'bg-accent text-on-accent font-semibold'
												: 'bg-elevated text-ink-muted hover:text-ink'
										}`}
									>
										D
									</button>
								)}
								{layer.perception.segmentationDataUrl && (
									<button
										type="button"
										aria-pressed={isSel && viewChannel === 'segmentation'}
										title="Inspect Segmentation (click to toggle)"
										onClick={(e) => {
											e.stopPropagation()
											onToggleInspectChannel('segmentation')
										}}
										className={`rounded px-1 font-mono ${
											isSel && viewChannel === 'segmentation'
												? 'bg-accent text-on-accent font-semibold'
												: 'bg-elevated text-ink-muted hover:text-ink'
										}`}
									>
										S
									</button>
								)}
								{fxMod && (
									<button
										type="button"
										title="Inspect active layer modules (fx)"
										onClick={(e) => {
											e.stopPropagation()
											onOpenFxModule(fxMod)
										}}
										className="bg-accent-soft text-accent-ink rounded px-1 font-mono font-semibold hover:opacity-85"
									>
										fx
									</button>
								)}
							</div>
						)}
					</div>

					{/* Right Controls */}
					<div className="flex shrink-0 items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
						<button
							type="button"
							aria-label="Toggle visibility"
							title="Visibility (Drag to scrub · Alt+Click to solo)"
							onPointerDown={onEyePointerDown}
							onPointerEnter={onEyePointerEnter}
							className="hover:bg-hover rounded p-1"
						>
							{layer.visible ? (
								<Eye className="h-3 w-3" aria-hidden="true" />
							) : (
								<EyeOff className="h-3 w-3 opacity-35" aria-hidden="true" />
							)}
						</button>
						<button
							type="button"
							aria-label="Toggle lock"
							title={layer.locked ? 'Unlock layer' : 'Lock layer'}
							onClick={onToggleLock}
							className={`hover:bg-hover rounded p-1 transition-opacity ${
								layer.locked ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
							}`}
						>
							{layer.locked ? (
								<Lock className="text-amber h-3 w-3" aria-hidden="true" />
							) : (
								<Unlock className="h-3 w-3 opacity-45" aria-hidden="true" />
							)}
						</button>
						<button
							type="button"
							aria-label={actionsTitle}
							title={actionsTitle}
							onClick={onOpenMenuFromButton}
							className="hover:bg-hover rounded p-1 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
						>
							<MoreHorizontal className="h-3 w-3 opacity-65" aria-hidden="true" />
						</button>
					</div>
				</div>
				{showBotLine && <div className="bg-accent mb-1 h-0.5 w-full rounded" />}
			</div>
		</>
	)
}
