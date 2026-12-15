import {
	Box,
	Contrast,
	Eye,
	EyeOff,
	Grid,
	Layers,
	Link2,
	Lock,
	MoreHorizontal,
	Type,
	Unlock
} from 'lucide-react'
import type React from 'react'
import { getLayerTypeInfo } from '../../../lib/layerClassification'
import { hasActiveLayerEffects, inferActiveLayerModules } from '../../../lib/layerModules'
import type { Layer, LayerModuleId, ViewChannel } from '../../../lib/types'
import { TAG_SWATCH_HEX } from './layerPanelConstants'

interface LayerRowProps {
	layer: Layer
	isSel: boolean
	isEditingMask: boolean
	isInSelection: boolean
	isDragging: boolean
	isFiltered: boolean
	isRenaming: boolean
	renameText: string
	showTopLine: boolean
	showBotLine: boolean
	viewChannel: ViewChannel
	inGroup: boolean
	smartLinkedCount?: number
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
	onSelectContentThumb: () => void
	onEnterSmartContainer?: () => void
	onSelectMaskThumb: (e: React.MouseEvent<HTMLButtonElement>) => void
	onToggleInspectChannel: (ch: ViewChannel) => void
	onOpenFxModule: (mod: LayerModuleId) => void
	onEyePointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void
	onEyePointerEnter: () => void
	onToggleLock: () => void
	onOpenMenuFromButton: (e: React.MouseEvent<HTMLButtonElement>) => void
}

export function LayerRow({
	layer,
	isSel,
	isEditingMask,
	isInSelection,
	isDragging,
	isFiltered,
	isRenaming,
	renameText,
	showTopLine,
	showBotLine,
	viewChannel,
	inGroup,
	smartLinkedCount = 0,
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
	onSelectContentThumb,
	onEnterSmartContainer,
	onSelectMaskThumb,
	onToggleInspectChannel,
	onOpenFxModule,
	onEyePointerDown,
	onEyePointerEnter,
	onToggleLock,
	onOpenMenuFromButton
}: LayerRowProps) {
	const fxMod = inferActiveLayerModules(layer).find(
		(m) =>
			m === 'tone' ||
			m === 'darkroom' ||
			m === 'wheels' ||
			m === 'shape' ||
			m === 'procedural' ||
			m === 'pattern'
	)
	const typeInfo = getLayerTypeInfo(layer)
	const showTypeBadge = typeInfo.subtype !== 'raster'
	const hasOpacityMeta = layer.opacity < 0.999
	const hasBlendMeta = layer.blendMode !== 'normal'
	const hasSubRow =
		showTypeBadge ||
		layer.pixelSampling === 'nearest' ||
		Boolean(layer.isAiGuide) ||
		hasOpacityMeta ||
		hasBlendMeta ||
		Boolean(layer.alphaLock) ||
		isEditingMask ||
		Boolean(layer.maskDataUrl && layer.maskDisabled) ||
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

					{/* Layer Thumbnail (targets layer content; double-click enters Smart Container) */}
					<button
						type="button"
						title={
							layer.kind === 'smart'
								? 'Double-click to edit Smart Container contents'
								: layer.maskDataUrl
									? 'Click to edit layer pixels'
									: layer.name
						}
						onClick={(e) => {
							if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
							e.stopPropagation()
							onSelectContentThumb()
						}}
						onDoubleClick={(e) => {
							if (layer.kind === 'smart' && onEnterSmartContainer) {
								e.stopPropagation()
								onEnterSmartContainer()
							}
						}}
						className={`checker-bg relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded border transition-all ${
							isSel && layer.maskDataUrl && !isEditingMask
								? 'border-accent ring-accent ring-1'
								: 'border-border-subtle'
						}`}
					>
						{layer.kind === 'adjustment' ? (
							<Contrast className="text-accent h-4 w-4" aria-hidden="true" />
						) : layer.kind === 'text' ? (
							<Type className="h-3.5 w-3.5" aria-hidden="true" />
						) : layer.patternSpec?.tileDataUrl ? (
							<img
								src={layer.patternSpec.tileDataUrl}
								alt=""
								draggable={false}
								className="pointer-events-none h-full w-full object-cover"
							/>
						) : layer.patternSpec ? (
							<Grid className="text-accent h-3.5 w-3.5" aria-hidden="true" />
						) : layer.srcDataUrl ? (
							<img
								src={layer.srcDataUrl}
								alt=""
								draggable={false}
								className="pointer-events-none h-full w-full object-contain"
							/>
						) : layer.kind === 'smart' ? (
							<Box className="text-accent h-3.5 w-3.5" aria-hidden="true" />
						) : (
							<Layers className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />
						)}
						{layer.kind === 'smart' && (
							<span
								className="bg-panel/90 border-accent/60 text-accent pointer-events-none absolute right-0 bottom-0 flex h-3 w-3 items-center justify-center rounded-tl border-t border-l"
								aria-hidden="true"
							>
								<Box className="h-2 w-2" />
							</span>
						)}
					</button>

					{/* Linked Chain + Photoshop Layer Mask Thumbnail */}
					{layer.maskDataUrl && (
						<div className="flex shrink-0 items-center gap-0.5">
							<Link2
								className="text-ink-faint h-2.5 w-2.5 shrink-0 opacity-70"
								aria-hidden="true"
							/>
							<button
								type="button"
								aria-pressed={isEditingMask}
								title={
									'Layer Mask — Click: Edit Mask · Shift+Click: Disable/Enable · Alt+Click: Solo B&W View · Ctrl+Click: Load Selection'
								}
								onClick={(e) => {
									e.stopPropagation()
									onSelectMaskThumb(e)
								}}
								className={`bg-well relative h-8 w-7 shrink-0 overflow-hidden rounded border transition-all ${
									isEditingMask
										? 'border-accent ring-accent ring-1'
										: isSel && viewChannel === 'mask'
											? 'border-accent'
											: 'border-border-strong hover:border-accent'
								}`}
							>
								<img
									src={layer.maskDataUrl}
									alt=""
									draggable={false}
									className={`pointer-events-none h-full w-full object-cover ${layer.maskInverted ? 'invert' : ''} ${layer.maskDisabled ? 'opacity-45' : ''}`}
								/>
								{layer.maskMode === 'ai-edit' && (
									<span className="bg-accent text-on-accent pointer-events-none absolute right-0 bottom-0 rounded-tl px-0.5 text-[7px] leading-tight font-bold">
										AI
									</span>
								)}
								{isSel && viewChannel === 'mask' && (
									<span className="bg-accent pointer-events-none absolute top-0.5 left-0.5 h-1.5 w-1.5 rounded-full" />
								)}
								{layer.maskDisabled && (
									<svg
										viewBox="0 0 24 24"
										aria-hidden="true"
										className="pointer-events-none absolute inset-0 h-full w-full"
									>
										<line
											x1="3"
											y1="3"
											x2="21"
											y2="21"
											stroke="var(--ds-danger)"
											strokeWidth="2.8"
											strokeLinecap="round"
										/>
										<line
											x1="21"
											y1="3"
											x2="3"
											y2="21"
											stroke="var(--ds-danger)"
											strokeWidth="2.8"
											strokeLinecap="round"
										/>
									</svg>
								)}
							</button>
						</div>
					)}

					{/* Layer Name + Conditional Metadata Sub-row */}
					<div className="min-w-0 flex-1">
						{isRenaming ? (
							<input
								id={`layer-rename-${layer.id}`}
								name="layerName"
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
								{showTypeBadge && (
									<span
										title={typeInfo.label}
										className={`rounded border px-1 font-mono text-[8.5px] font-semibold uppercase ${
											layer.kind === 'smart'
												? 'bg-accent-soft border-accent/45 text-accent'
												: 'bg-well border-border-subtle text-ink-muted'
										}`}
									>
										{typeInfo.shortBadge}
									</span>
								)}
								{layer.kind === 'smart' && smartLinkedCount > 1 && (
									<span
										title={`${smartLinkedCount} linked instances share this Smart Container`}
										className="bg-well border-border-subtle text-ink-faint rounded border px-1 font-mono text-[8.5px]"
									>
										×{smartLinkedCount}
									</span>
								)}
								{layer.pixelSampling === 'nearest' && typeInfo.subtype !== 'pixel-art' && (
									<span
										title="Pixel-crisp nearest-neighbor sampling"
										className="bg-well border-border-subtle text-ink-faint rounded border px-1 font-mono text-[8px] uppercase"
									>
										CRISP
									</span>
								)}
								{layer.isAiGuide && (
									<span
										title="Non-exporting AI Guide layer (sent to Nano Banana 3 as visual sketch guide; excluded from PNG/WebP/PSD exports)"
										className="bg-accent-soft border-accent/40 text-accent rounded border px-1 text-[8.5px] font-semibold uppercase"
									>
										AI Guide
									</span>
								)}
								{isEditingMask && (
									<span className="bg-accent text-on-accent rounded px-1 text-[9px] font-semibold uppercase">
										Mask
									</span>
								)}
								{layer.maskDataUrl && layer.maskDisabled && (
									<span className="text-danger text-[9px] font-medium uppercase">Mask Off</span>
								)}
								{hasOpacityMeta && (
									<span className="text-ink-faint font-mono-num">
										{Math.round(layer.opacity * 100)}%
									</span>
								)}
								{hasBlendMeta && <span className="text-ink-muted truncate">{layer.blendMode}</span>}
								{hasActiveLayerEffects(layer.effects) && (
									<span
										title="Non-destructive Layer FX active (Blur / Shadow / Glow / Stroke)"
										className="bg-accent-soft text-accent rounded px-1 font-mono text-[9px] font-semibold"
									>
										fx
									</span>
								)}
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
