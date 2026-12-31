import {
	Box,
	ChevronDown,
	ChevronRight,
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
import { getBlendModeShortLabel } from '../../../lib/blendModes'
import { getLayerTypeInfo } from '../../../lib/layerClassification'
import { hasActiveLayerEffects, inferActiveLayerModules } from '../../../lib/layerModules'
import { formatShortcut, isPrimaryClickModifier } from '../../../lib/shortcuts'
import type { Layer, LayerModuleId, ViewChannel } from '../../../lib/types'
import { serializeVectorPathD } from '../../../lib/vectorPath'
import { TAG_SWATCH_HEX } from './layerPanelConstants'
import { useTr } from '../../../lib/i18n'

interface LayerRowProps {
	layer: Layer
	isSel: boolean
	isEditingMask: boolean
	isEditingVectorMask?: boolean
	isInSelection: boolean
	isDragging: boolean
	isFiltered: boolean
	isRenaming: boolean
	displayIdx: number
	renameText: string
	showTopLine: boolean
	showBotLine: boolean
	viewChannel: ViewChannel
	inGroup: boolean
	smartLinkedCount?: number
	vectorChildCount?: number
	vectorExpanded?: boolean
	hasSelectedVectorChild?: boolean
	isAbsorbTarget?: boolean
	onToggleVectorExpand?: () => void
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
	onPointerDownRow: (e: React.PointerEvent<HTMLDivElement>) => void
	onToggleClip: () => void
	onToggleAlphaLock: () => void
	onSelectContentThumb: (e: React.MouseEvent<HTMLButtonElement>) => void
	onEnterSmartContainer?: () => void
	onSelectMaskThumb: (e: React.MouseEvent<HTMLButtonElement>) => void
	onSelectVectorMaskThumb?: (e: React.MouseEvent<HTMLButtonElement>) => void
	onToggleInspectChannel: (ch: ViewChannel) => void
	onOpenFxModule: (mod: LayerModuleId) => void
	onOpenLayerStyle: () => void
	onEyePointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void
	onEyePointerEnter: () => void
	onEyeKeyboardToggle?: () => void
	onToggleLock: () => void
	onOpenMenuFromButton: (e: React.MouseEvent<HTMLButtonElement>) => void
}

export function LayerRow({
	layer,
	isSel,
	isEditingMask,
	isEditingVectorMask = false,
	isInSelection,
	isDragging,
	isFiltered,
	isRenaming,
	displayIdx,
	renameText,
	showTopLine,
	showBotLine,
	viewChannel,
	inGroup,
	smartLinkedCount = 0,
	vectorChildCount = 0,
	vectorExpanded = false,
	hasSelectedVectorChild = false,
	isAbsorbTarget = false,
	onToggleVectorExpand,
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
	onPointerDownRow,
	onToggleClip,
	onToggleAlphaLock,
	onSelectContentThumb,
	onEnterSmartContainer,
	onSelectMaskThumb,
	onSelectVectorMaskThumb,
	onToggleInspectChannel,
	onOpenFxModule,
	onOpenLayerStyle,
	onEyePointerDown,
	onEyePointerEnter,
	onEyeKeyboardToggle,
	onToggleLock,
	onOpenMenuFromButton
}: LayerRowProps) {
	const tr = useTr()
	const fxActive = hasActiveLayerEffects(layer.effects)
	const fxMod = inferActiveLayerModules(layer).find(
		(m) =>
			m === 'filters' ||
			(!fxActive && m === 'effects') ||
			m === 'tone' ||
			m === 'darkroom' ||
			m === 'wheels' ||
			m === 'shape' ||
			m === 'procedural' ||
			m === 'pattern'
	)
	const typeInfo = getLayerTypeInfo(layer)
	const showTypeBadge = typeInfo.subtype !== 'raster' || Boolean(layer.frameSpec)
	const hasOpacityMeta = layer.opacity < 0.999
	const hasBlendMeta = layer.blendMode !== 'normal'
	const hasSubRow =
		fxActive ||
		showTypeBadge ||
		layer.pixelSampling === 'nearest' ||
		Boolean(layer.isAiGuide) ||
		hasOpacityMeta ||
		hasBlendMeta ||
		Boolean(layer.alphaLock) ||
		isEditingMask ||
		isEditingVectorMask ||
		Boolean(layer.maskDataUrl && layer.maskDisabled) ||
		Boolean(layer.vectorMask && layer.vectorMaskDisabled) ||
		Boolean(layer.vectorScene?.root.compoundOp) ||
		Boolean(layer.vectorScene?.root.isClippingGroup) ||
		Boolean(layer.perception.normalDataUrl) ||
		Boolean(layer.perception.depthDataUrl) ||
		Boolean(layer.perception.segmentationDataUrl) ||
		Boolean(fxMod)

	return (
		<>
			{showTopLine && <div className="bg-accent pointer-events-none mb-0.5 h-0.5 w-full rounded" />}
			<div className={inGroup ? 'border-border-subtle ml-2.5 border-l pl-1.5' : undefined}>
				<div
					data-layer-row-idx={displayIdx}
					data-layer-id={layer.id}
					aria-selected={isInSelection}
					tabIndex={0}
					style={
						layer.colorTag && layer.colorTag !== 'none'
							? { borderLeft: `3px solid ${TAG_SWATCH_HEX[layer.colorTag]}` }
							: undefined
					}
					onPointerDown={isFiltered || isRenaming ? undefined : onPointerDownRow}
					onClick={onSelectClick}
					onDoubleClick={(e) => {
						if (isRenaming) return
						const target = e.target as HTMLElement | null
						if (target?.closest('button, input, textarea, select')) return
						onOpenLayerStyle()
					}}
					onContextMenu={onContextMenu}
					onKeyDown={onKeyDown}
					className={`group mb-1 flex cursor-pointer items-center gap-1.5 rounded border py-1 pr-1 select-none ${
						layer.clippedToBelow ? 'pl-3.5' : 'pl-1.5'
					} ${isDragging ? 'opacity-40' : ''} ${
						isAbsorbTarget
							? 'bg-accent-soft/75 border-accent/60'
							: isSel
								? 'ds-glass-active-row'
								: isInSelection
									? 'bg-accent-soft/55 border-transparent'
									: 'bg-surface border-border-subtle/70 hover:bg-hover'
					}`}
				>
					{vectorChildCount > 0 && onToggleVectorExpand && (
						<button
							type="button"
							data-vector-expand={layer.id}
							aria-expanded={vectorExpanded}
							aria-label={vectorExpanded ? tr('Collapse vector group') : tr('Expand vector group')}
							title={
								vectorExpanded
									? tr('Collapse vector objects')
									: `Expand ${vectorChildCount} vector objects`
							}
							onPointerDown={(e) => e.stopPropagation()}
							onClick={(e) => {
								e.stopPropagation()
								onToggleVectorExpand()
							}}
							className="text-ink-faint hover:text-ink hover:bg-hover relative -ml-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded"
						>
							{vectorExpanded ? (
								<ChevronDown className="h-3 w-3" aria-hidden="true" />
							) : (
								<ChevronRight className="h-3 w-3" aria-hidden="true" />
							)}
						</button>
					)}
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

					{/* Layer Thumbnail (targets layer content; Ctrl/Cmd+Click loads transparency selection; double-click enters Smart Container) */}
					<button
						type="button"
						data-layer-thumb="content"
						title={formatShortcut(
							layer.kind === 'smart'
								? 'Double-click: Edit Smart Container · Ctrl+Click: Select · +Shift Add · +Alt Sub · +Shift+Alt Intersect'
								: layer.maskDataUrl
									? 'Click: Edit pixels · Ctrl+Click: Select · +Shift Add · +Alt Sub · +Shift+Alt Intersect'
									: `${layer.name} — Ctrl+Click: Select · +Shift Add · +Alt Sub · +Shift+Alt Intersect`
						)}
						onPointerDown={(e) => {
							if (isPrimaryClickModifier(e)) e.preventDefault()
						}}
						onClick={(e) => {
							if (isPrimaryClickModifier(e)) {
								e.stopPropagation()
								onSelectContentThumb(e)
								return
							}
							if (e.shiftKey || e.altKey) return
							e.stopPropagation()
							onSelectContentThumb(e)
						}}
						onDoubleClick={(e) => {
							if (layer.kind === 'smart' && onEnterSmartContainer) {
								e.stopPropagation()
								onEnterSmartContainer()
							}
						}}
						className={`checker-bg relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded border transition-all ${
							isSel && layer.maskDataUrl && !isEditingMask
								? 'border-border-strong ring-border-strong ring-1'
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
								className="bg-panel/90 border-border-strong text-accent pointer-events-none absolute right-0 bottom-0 flex h-3 w-3 items-center justify-center rounded-tl border-t border-l"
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
								data-layer-thumb="mask"
								aria-pressed={isEditingMask}
								title={tr(
									'Layer Mask — Click: Edit · Shift: Disable · Alt: Solo B&W · Ctrl: Select (+Shift Add · +Alt Sub · +Shift+Alt Intersect)'
								)}
								onPointerDown={(e) => {
									if (e.ctrlKey || e.metaKey) e.preventDefault()
								}}
								onClick={(e) => {
									e.stopPropagation()
									onSelectMaskThumb(e)
								}}
								className={`bg-well relative h-8 w-7 shrink-0 overflow-hidden rounded border transition-all ${
									isEditingMask
										? 'border-border-strong ring-border-strong ring-1'
										: isSel && viewChannel === 'mask'
											? 'border-border-strong'
											: 'border-border-strong hover:border-border-strong'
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

					{/* Per-Layer Vector Mask Thumbnail (Click: Edit with Direct Select A, Shift: Disable, Alt: Invert) */}
					{layer.vectorMask && onSelectVectorMaskThumb && (
						<div className="flex shrink-0 items-center gap-0.5">
							<Link2
								className="text-ink-faint h-2.5 w-2.5 shrink-0 opacity-70"
								aria-hidden="true"
							/>
							<button
								type="button"
								data-layer-thumb="vector-mask"
								aria-pressed={isEditingVectorMask}
								title={tr('Vector Mask — Click: Edit handles (A) · Shift: Disable · Alt: Invert')}
								onClick={(e) => {
									e.stopPropagation()
									onSelectVectorMaskThumb(e)
								}}
								className={`bg-well relative flex h-8 w-7 shrink-0 items-center justify-center overflow-hidden rounded border transition-all ${
									isEditingVectorMask
										? 'border-accent ring-accent ring-1'
										: 'border-border-strong hover:border-accent/70'
								}`}
							>
								<svg
									viewBox={`0 0 ${Math.max(1, layer.width)} ${Math.max(1, layer.height)}`}
									className={`h-full w-full ${layer.vectorMaskDisabled ? 'opacity-40' : ''}`}
									aria-hidden="true"
								>
									<rect
										x="0"
										y="0"
										width={Math.max(1, layer.width)}
										height={Math.max(1, layer.height)}
										fill={layer.vectorMaskInverted ? '#f4efe8' : '#201815'}
									/>
									<path
										d={serializeVectorPathD(layer.vectorMask)}
										fill={layer.vectorMaskInverted ? '#201815' : '#f4efe8'}
										fillRule={layer.vectorMask.fillRule ?? 'nonzero'}
									/>
								</svg>
								{layer.vectorMaskDisabled && (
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
								onDoubleClick={(e) => {
									e.stopPropagation()
									onStartRename()
								}}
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
												? 'bg-accent-soft text-accent border-transparent'
												: 'bg-well border-border-subtle text-ink-muted'
										}`}
									>
										{typeInfo.shortBadge}
									</span>
								)}
								{vectorChildCount > 0 && (
									<span
										title={`${vectorChildCount} vector object${vectorChildCount > 1 ? 's' : ''}`}
										className={`rounded border px-1 font-mono text-[8.5px] ${
											hasSelectedVectorChild
												? 'bg-accent-soft text-accent border-transparent font-semibold'
												: 'bg-well border-border-subtle text-ink-faint'
										}`}
									>
										{vectorChildCount}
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
										title={tr('Pixel-crisp nearest-neighbor sampling')}
										className="bg-well border-border-subtle text-ink-faint rounded border px-1 font-mono text-[8px] uppercase"
									>
										{tr('CRISP')}
									</span>
								)}
								{layer.isAiGuide && (
									<span
										title={tr(
											'Non-exporting AI Guide layer (sent to Nano Banana 3 as visual sketch guide; excluded from PNG/WebP/PSD exports)'
										)}
										className="bg-accent-soft text-accent rounded border border-transparent px-1 text-[8.5px] font-semibold uppercase"
									>
										{tr('AI Guide')}
									</span>
								)}
								{isEditingMask && (
									<span className="bg-accent text-on-accent rounded px-1 text-[9px] font-semibold uppercase">
										{tr('Mask')}
									</span>
								)}
								{isEditingVectorMask && (
									<span className="bg-accent text-on-accent rounded px-1 text-[9px] font-semibold uppercase">
										{tr('Vec Mask')}
									</span>
								)}
								{layer.vectorScene?.root.compoundOp && (
									<span
										title={`Live Compound Shape (${layer.vectorScene.root.compoundOp})`}
										className="bg-accent-soft text-accent rounded px-1 font-mono text-[8.5px] font-semibold uppercase"
									>
										{tr('CMP')}
									</span>
								)}
								{layer.vectorScene?.root.isClippingGroup && (
									<span
										title={tr('Vector Clipping Group (Ctrl+7)')}
										className="bg-accent-soft text-accent rounded px-1 font-mono text-[8.5px] font-semibold uppercase"
									>
										{tr('CLIP')}
									</span>
								)}
								{layer.maskDataUrl && layer.maskDisabled && (
									<span className="text-danger text-[9px] font-medium uppercase">
										{tr('Mask Off')}
									</span>
								)}
								{hasOpacityMeta && (
									<span className="text-ink-faint font-mono-num">
										{Math.round(layer.opacity * 100)}%
									</span>
								)}
								{hasBlendMeta && (
									<span className="text-ink-muted truncate">
										{getBlendModeShortLabel(layer.blendMode)}
									</span>
								)}
								{fxActive && (
									<button
										type="button"
										title={tr('Open Layer Style Studio (fx)')}
										onClick={(e) => {
											e.stopPropagation()
											onOpenLayerStyle()
										}}
										className="bg-accent-soft text-accent rounded px-1 font-mono text-[9px] font-semibold hover:opacity-85"
									>
										fx
									</button>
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
										title={tr('Inspect Normals (click to toggle)')}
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
										title={tr('Inspect Depth (click to toggle)')}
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
										title={tr('Inspect Segmentation (click to toggle)')}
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
										title={tr('Inspect active layer modules')}
										onClick={(e) => {
											e.stopPropagation()
											onOpenFxModule(fxMod)
										}}
										className="bg-accent-soft text-accent-ink rounded px-1 font-mono text-[9px] font-semibold hover:opacity-85"
									>
										{fxMod === 'filters' ? 'flt' : fxActive ? 'mod' : 'fx'}
									</button>
								)}
							</div>
						)}
					</div>

					{/* Right Controls */}
					<div className="flex shrink-0 items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
						<button
							type="button"
							aria-label={tr('Toggle visibility')}
							title={tr('Visibility (Drag to scrub · Alt+Click to solo)')}
							onPointerDown={onEyePointerDown}
							onPointerEnter={onEyePointerEnter}
							onClick={(e) => {
								e.stopPropagation()
								if (e.detail === 0) onEyeKeyboardToggle?.()
							}}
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
							aria-label={tr('Toggle lock')}
							title={layer.locked ? tr('Unlock layer') : tr('Lock layer')}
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
				{showBotLine && <div className="bg-accent pointer-events-none mb-1 h-0.5 w-full rounded" />}
			</div>
		</>
	)
}
